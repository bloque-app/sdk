import type { SupportedAsset, TransferResult } from '@bloque/sdk';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod/v4';
import type { ApprovalOutcome } from '../../../approvals/approval-gate.ts';
import {
  type OperationStore,
  operationStore,
} from '../../../session/operations.ts';
import {
  APPROVAL_LINK_RULE,
  repeatStepWith,
  runWithApproval,
  splitOutcome,
} from '../../approvals.ts';
import { logAndFormatToolError } from '../../bloque-error-mcp.ts';
import { resolveMccs } from '../../categories.ts';
import { humanizeBalance, toRaw } from '../../currency.ts';
import { mcpDebug } from '../../debug-log.ts';
import {
  afterCreating,
  CARD_SETTINGS_NOTE,
  CREATE_KEY_NOTE,
  FinalError,
  idempotencyKeyInput,
} from '../../idempotency.ts';
import type { BloqueClients } from '../../types.ts';

/**
 * Extracts a bare domain from a URL or domain string.
 * Strips protocol, path, query, port, and leading "www.".
 * Falls back to treating the raw input as a domain if URL parsing fails.
 */
export function extractDomain(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  let hostname: string;
  try {
    const withProto = /^https?:\/\//i.test(trimmed)
      ? trimmed
      : `https://${trimmed}`;
    hostname = new URL(withProto).hostname;
  } catch {
    hostname = trimmed.split('/')[0]?.split('?')[0]?.split('#')[0] ?? trimmed;
  }

  hostname = hostname.replace(/:\d+$/, '');
  if (hostname.startsWith('www.')) hostname = hostname.slice(4);
  return hostname.toLowerCase() || null;
}

/**
 * Checks whether `domain` matches any pattern in `allowedWebsites`.
 * A pattern matches if the domain equals it exactly, or the domain
 * is a subdomain (e.g. pattern "amazon.com" matches "smile.amazon.com"
 * but NOT "notamazon.com").
 */
export function matchDomain(domain: string, allowedWebsites: unknown): boolean {
  if (!Array.isArray(allowedWebsites)) return false;
  const normalized = domain.toLowerCase().replace(/^www\./, '');
  return allowedWebsites.some((pattern) => {
    if (typeof pattern !== 'string') return false;
    const p = pattern.toLowerCase().replace(/^www\./, '');
    return normalized === p || normalized.endsWith(`.${p}`);
  });
}

/**
 * Waits for a card that is still being created, and returns it in whatever
 * status it ends up.
 */
async function waitForCard(
  clients: BloqueClients,
  urn: string,
  timeoutMs = 60_000,
  intervalMs = 2_000,
) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const card: any = await clients.accounts.get(urn);
    if (card.status === 'creation_failed') {
      throw new FinalError(
        `The card ${urn} could not be created: repeating this call will not help, and it cannot be funded.`,
      );
    }
    if (card.status !== 'creation_in_progress') return card;
    if (Date.now() >= deadline) {
      throw new Error(`The card is not active yet: ${urn}`);
    }
    await new Promise((r) => setTimeout(r, intervalMs));
  }
}

/**
 * Why a card was not funded, when its status is what stopped it. `how` is the
 * call that funds it by hand under the key this tool would use.
 */
function notFunded(
  status: string,
  sent: 'unknown' | 'asking' | undefined,
  how: string,
) {
  if (sent === 'unknown') {
    return `The card is ${status}, so the funding was not sent again. Its earlier result is not known: check list_account_movements. If it is not there, fund it by hand with ${how}.`;
  }
  if (sent === 'asking') {
    return `The card is ${status}. An approval for its funding is still open, and approving it can still send the money (see check_approval). If it expires, fund it by hand with ${how}.`;
  }
  return `The card is ${status}, so it was not funded. To fund it by hand, use ${how}.`;
}

export function registerCardWorkflows(
  server: McpServer,
  clients: BloqueClients,
  operations: OperationStore = operationStore,
) {
  server.registerTool(
    'create_card',
    {
      description: `Create a card for spending. If accountUrn is provided, the card is attached to that existing account (sharing its balance). If accountUrn is omitted, a new account (pocket + polygon) is created automatically. Optionally restrict to merchant categories using allowedCategories (e.g. 'food', 'transport', 'ads') or allowedMccs (raw MCC codes). Optionally fund the backing account on creation. If funding needs the account owner's passkey approval, the card is still created and fundingApproval carries the approvalUrl and approvalId (see check_approval); if that approval expires or is rejected, repeat only the funding step as fundingApproval.nextStep says, never this whole call. A card is funded only while it is active; otherwise notFunded says why. ${CREATE_KEY_NOTE} ${CARD_SETTINGS_NOTE} ${APPROVAL_LINK_RULE}`,
      inputSchema: {
        name: z.string().optional().default('Card'),
        accountUrn: z.string().optional(),
        allowedCategories: z.array(z.string()).optional(),
        allowedMccs: z.array(z.string()).optional(),
        websites: z
          .array(z.string())
          .optional()
          .describe(
            'Domains this card should be used for (e.g. "amazon.com", "netflix.com")',
          ),
        fundFromUrn: z.string().optional(),
        fundAmount: z.string().optional(),
        currency: z.string().optional().default('USD'),
        webhookUrl: z.string().optional(),
        idempotencyKey: idempotencyKeyInput,
      },
    },
    async (
      {
        name,
        accountUrn,
        allowedCategories,
        allowedMccs,
        websites,
        fundFromUrn,
        fundAmount,
        currency,
        webhookUrl,
        idempotencyKey,
      },
      extra,
    ) => {
      try {
        mcpDebug('tool create_card invoked', {
          name,
          accountUrn: accountUrn ?? null,
          hasWebsites: (websites?.length ?? 0) > 0,
        });
        const me = await clients.identity.me();
        let kyc: any = {};
        try {
          kyc = await clients.compliance.kyc.getVerification({ urn: me.urn });
        } catch {
          // No KYC record — treat as not approved
        }
        if (kyc.status !== 'approved') {
          mcpDebug('create_card early return: KYC not approved', {
            kycStatus: kyc.status ?? null,
          });
          return {
            content: [
              {
                type: 'text',
                text: 'KYC verification is not approved. Please run verify_identity first.',
              },
            ],
            isError: true,
          };
        }

        await operations.claim(idempotencyKey, 'create_card', {
          name,
          accountUrn,
          allowedCategories,
          allowedMccs,
          websites,
          fundFromUrn,
          fundAmount,
          currency,
          webhookUrl,
        });
        const load = (urn: string) => clients.accounts.get(urn);

        let ledgerId: string;
        let virtualAccount: { urn: string; ledgerId: string };
        let polygon: { urn: string; address: string; network: string };

        if (accountUrn) {
          // On a repeat the card may exist, so these reads can name it too.
          const [existing, polygonList] = await afterCreating(
            operations,
            idempotencyKey,
            'create_card',
            'account',
            'check what exists with get_account',
            () =>
              Promise.all([
                clients.accounts.get(accountUrn),
                clients.accounts.list({ medium: 'polygon' } as any),
              ]),
          );
          ledgerId = existing.ledgerId;
          virtualAccount = { urn: accountUrn, ledgerId };
          const match = polygonList.accounts.find(
            (a: any) => a.ledgerId === ledgerId,
          ) as { urn: string; address: string; network: string } | undefined;
          polygon = match
            ? { urn: match.urn, address: match.address, network: match.network }
            : { urn: '', address: '', network: '' };
        } else {
          const pocket = await afterCreating(
            operations,
            idempotencyKey,
            'create_card',
            'account',
            'check what exists with get_account',
            (advice) =>
              operations.once(
                idempotencyKey,
                'account',
                () =>
                  clients.accounts.virtual.create(
                    { name },
                    { idempotencyKey: `${idempotencyKey}:account` },
                  ),
                load,
                advice,
              ),
          );
          const poly = await afterCreating(
            operations,
            idempotencyKey,
            'create_card',
            'polygon',
            `finish with create_polygon_account (ledgerId "${pocket.ledgerId}"), once list_accounts does not show it`,
            (advice) =>
              operations.once(
                idempotencyKey,
                'polygon',
                () =>
                  clients.accounts.polygon.create(
                    { ledgerId: pocket.ledgerId, name },
                    { idempotencyKey: `${idempotencyKey}:polygon` },
                  ),
                load,
                advice,
              ),
          );
          ledgerId = pocket.ledgerId;
          virtualAccount = { urn: pocket.urn, ledgerId: pocket.ledgerId };
          polygon = {
            urn: poly.urn,
            address: poly.address,
            network: poly.network,
          };
        }

        const made = await afterCreating(
          operations,
          idempotencyKey,
          'create_card',
          'card',
          'check with list_cards whether the card exists',
          (advice) =>
            operations.once(
              idempotencyKey,
              'card',
              () =>
                clients.accounts.card.create(
                  { ledgerId, name, webhookUrl },
                  { idempotencyKey: `${idempotencyKey}:card` },
                ),
              // Read by the activation step.
              async (urn) => ({ urn }),
              advice,
            ),
        );
        const fundKey = `${idempotencyKey}:fund`;
        // fund_card may pick another pocket of a ledger that was given.
        const fundHow = accountUrn
          ? `transfer (destinationUrn "${virtualAccount.urn}", idempotencyKey "${fundKey}")`
          : `fund_card (cardUrn "${made.urn}", idempotencyKey "${fundKey}")`;
        const card = await afterCreating(
          operations,
          idempotencyKey,
          'create_card',
          'activation',
          `finish with update_card_metadata (check the card with get_account first), then ${fundHow} if it needs funds`,
          () => waitForCard(clients, made.urn),
        );

        const mccs = resolveMccs(allowedCategories, allowedMccs);
        const normalizedWebsites = (websites ?? [])
          .map((w) => extractDomain(w))
          .filter((d): d is string => d !== null);

        if (mccs.length > 0 || normalizedWebsites.length > 0) {
          const metadata: Record<string, unknown> = {};
          if (mccs.length > 0) {
            metadata.spending_control = 'default';
            metadata.mcc_whitelist = mccs;
            metadata.preferred_asset = 'DUSD/6';
            metadata.default_asset = 'DUSD/6';
          }
          if (normalizedWebsites.length > 0) {
            metadata.allowed_websites = normalizedWebsites;
          }
          await afterCreating(
            operations,
            idempotencyKey,
            'create_card',
            'settings',
            `finish with update_card_metadata (check the card with get_account first), then ${fundHow} if it needs funds`,
            (advice) =>
              operations.once(
                idempotencyKey,
                'settings',
                () =>
                  clients.accounts.card.updateMetadata({
                    urn: card.urn,
                    metadata,
                  }),
                load,
                advice,
              ),
          );
        }

        let funding: ApprovalOutcome<TransferResult> | undefined;
        const funds = !!(fundFromUrn && fundAmount);
        const sent = operations.sent('transfer', fundKey);
        // A result already saved is returned whatever the card's status.
        const blocked = funds && card.status !== 'active' && sent !== 'done';
        if (fundFromUrn && fundAmount && !blocked) {
          const { amount: rawAmount, asset } = toRaw(fundAmount, currency);
          funding = await runWithApproval(
            extra,
            `Fund card ${card.urn} (account ${virtualAccount.urn}) with ${fundAmount} ${currency} from ${fundFromUrn}`,
            (approval) =>
              afterCreating(
                operations,
                idempotencyKey,
                'create_card',
                'funding',
                `finish with ${fundHow}; if that stops too and list_account_movements does not show the transfer, with a new one`,
                (advice) =>
                  operations.transfer(
                    `${idempotencyKey}:fund`,
                    {
                      sourceUrn: fundFromUrn,
                      destinationUrn: virtualAccount.urn,
                      amount: rawAmount,
                      asset: asset as SupportedAsset,
                    },
                    () =>
                      clients.accounts.transfer(
                        {
                          sourceUrn: fundFromUrn,
                          destinationUrn: virtualAccount.urn,
                          amount: rawAmount,
                          asset: asset as SupportedAsset,
                        },
                        { idempotencyKey: `${idempotencyKey}:fund`, approval },
                      ),
                    advice,
                  ),
              ),
            {
              repeatWith: repeatStepWith(
                accountUrn ? 'transfer' : 'fund_card',
                {
                  ...(accountUrn
                    ? {
                        sourceUrn: fundFromUrn,
                        destinationUrn: virtualAccount.urn,
                      }
                    : { cardUrn: card.urn, sourceUrn: fundFromUrn }),
                  amount: fundAmount,
                  currency,
                  idempotencyKey: fundKey,
                },
                `Card ${card.urn} was already created`,
              ),
            },
          );
        }
        const { result: transferResult, approval } = splitOutcome(funding);

        const result = {
          card: {
            urn: card.urn,
            lastFour: card.lastFour,
            status: card.status,
            detailsUrl: card.detailsUrl,
            ledgerId: card.ledgerId,
          },
          account: { urn: virtualAccount.urn, ledgerId },
          polygon,
          funded: !!transferResult,
          transferResult,
          fundingApproval: approval,
          notFunded: blocked
            ? notFunded(card.status, sent, fundHow)
            : undefined,
        };
        mcpDebug('create_card success', {
          cardUrn: card.urn,
          lastFour: card.lastFour,
        });
        return {
          content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
        };
      } catch (err: unknown) {
        return logAndFormatToolError('create_card', err);
      }
    },
  );

  server.registerTool(
    'create_disposable_card',
    {
      description: `Create a one-time disposable card with an exact funded amount. Creates an isolated account + card, funds it with the exact amount, so the card can never be charged more. Perfect for untrusted online purchases. Call disable_card after use. If funding needs the account owner's passkey approval, the card is still created (unfunded) and fundingApproval carries the approvalUrl and approvalId (see check_approval); if that approval expires or is rejected, repeat only the funding step as fundingApproval.nextStep says, never this whole call. A card is funded only while it is active; otherwise notFunded says why. ${CREATE_KEY_NOTE} ${CARD_SETTINGS_NOTE} ${APPROVAL_LINK_RULE}`,
      inputSchema: {
        name: z.string().optional().default('Disposable Card'),
        sourceUrn: z.string(),
        amount: z.string(),
        currency: z.string().optional().default('USD'),
        allowedCategories: z.array(z.string()).optional(),
        allowedMccs: z.array(z.string()).optional(),
        websites: z
          .array(z.string())
          .optional()
          .describe('Domains this card should be used for (e.g. "amazon.com")'),
        webhookUrl: z.string().optional(),
        idempotencyKey: idempotencyKeyInput,
      },
    },
    async (
      {
        name,
        sourceUrn,
        amount,
        currency,
        allowedCategories,
        allowedMccs,
        websites,
        webhookUrl,
        idempotencyKey,
      },
      extra,
    ) => {
      try {
        mcpDebug('tool create_disposable_card invoked', { name, sourceUrn });
        const me = await clients.identity.me();
        let kyc: any = {};
        try {
          kyc = await clients.compliance.kyc.getVerification({ urn: me.urn });
        } catch {
          // No KYC record — treat as not approved
        }
        if (kyc.status !== 'approved') {
          mcpDebug('create_disposable_card early return: KYC not approved', {
            kycStatus: kyc.status ?? null,
          });
          return {
            content: [
              {
                type: 'text',
                text: 'KYC verification is not approved. Please run verify_identity first.',
              },
            ],
            isError: true,
          };
        }

        await operations.claim(idempotencyKey, 'create_disposable_card', {
          name,
          sourceUrn,
          amount,
          currency,
          allowedCategories,
          allowedMccs,
          websites,
          webhookUrl,
        });
        const load = (urn: string) => clients.accounts.get(urn);
        const pocket = await afterCreating(
          operations,
          idempotencyKey,
          'create_disposable_card',
          'account',
          'check what exists with get_account',
          (advice) =>
            operations.once(
              idempotencyKey,
              'account',
              () =>
                clients.accounts.virtual.create(
                  { name },
                  { idempotencyKey: `${idempotencyKey}:account` },
                ),
              load,
              advice,
            ),
        );
        const polygon = await afterCreating(
          operations,
          idempotencyKey,
          'create_disposable_card',
          'polygon',
          `finish with create_polygon_account (ledgerId "${pocket.ledgerId}"), once list_accounts does not show it`,
          (advice) =>
            operations.once(
              idempotencyKey,
              'polygon',
              () =>
                clients.accounts.polygon.create(
                  { ledgerId: pocket.ledgerId, name },
                  { idempotencyKey: `${idempotencyKey}:polygon` },
                ),
              load,
              advice,
            ),
        );
        const made = await afterCreating(
          operations,
          idempotencyKey,
          'create_disposable_card',
          'card',
          'check with list_cards whether the card exists',
          (advice) =>
            operations.once(
              idempotencyKey,
              'card',
              () =>
                clients.accounts.card.create(
                  { ledgerId: pocket.ledgerId, name, webhookUrl },
                  { idempotencyKey: `${idempotencyKey}:card` },
                ),
              // Read by the activation step.
              async (urn) => ({ urn }),
              advice,
            ),
        );
        const card = await afterCreating(
          operations,
          idempotencyKey,
          'create_disposable_card',
          'activation',
          `finish with update_card_metadata (check the card with get_account first), then fund_card (cardUrn "${made.urn}", idempotencyKey "${idempotencyKey}:fund") if it needs funds`,
          () => waitForCard(clients, made.urn),
        );

        const mccs = resolveMccs(allowedCategories, allowedMccs);
        const normalizedWebsites = (websites ?? [])
          .map((w) => extractDomain(w))
          .filter((d): d is string => d !== null);

        if (mccs.length > 0 || normalizedWebsites.length > 0) {
          const metadata: Record<string, unknown> = {};
          if (mccs.length > 0) {
            metadata.spending_control = 'default';
            metadata.mcc_whitelist = mccs;
            metadata.preferred_asset = 'DUSD/6';
            metadata.default_asset = 'DUSD/6';
          }
          if (normalizedWebsites.length > 0) {
            metadata.allowed_websites = normalizedWebsites;
          }
          await afterCreating(
            operations,
            idempotencyKey,
            'create_disposable_card',
            'settings',
            `finish with update_card_metadata (check the card with get_account first), then fund_card (cardUrn "${card.urn}", idempotencyKey "${idempotencyKey}:fund") if it needs funds`,
            (advice) =>
              operations.once(
                idempotencyKey,
                'settings',
                () =>
                  clients.accounts.card.updateMetadata({
                    urn: card.urn,
                    metadata,
                  }),
                load,
                advice,
              ),
          );
        }

        const { amount: rawAmount, asset } = toRaw(amount, currency);
        const sent = operations.sent('transfer', `${idempotencyKey}:fund`);
        // A result already saved is returned whatever the card's status.
        const blocked = card.status !== 'active' && sent !== 'done';
        let funding: ApprovalOutcome<TransferResult> | undefined;
        if (!blocked) {
          funding = await runWithApproval(
            extra,
            `Fund disposable card ${card.urn} (account ${pocket.urn}) with ${amount} ${currency} from ${sourceUrn}`,
            (approval) =>
              afterCreating(
                operations,
                idempotencyKey,
                'create_disposable_card',
                'funding',
                `finish with fund_card (cardUrn "${card.urn}", idempotencyKey "${idempotencyKey}:fund"); if that stops too and list_account_movements does not show the transfer, with a new one`,
                (advice) =>
                  operations.transfer(
                    `${idempotencyKey}:fund`,
                    {
                      sourceUrn,
                      destinationUrn: pocket.urn,
                      amount: rawAmount,
                      asset: asset as SupportedAsset,
                    },
                    () =>
                      clients.accounts.transfer(
                        {
                          sourceUrn,
                          destinationUrn: pocket.urn,
                          amount: rawAmount,
                          asset: asset as SupportedAsset,
                        },
                        { idempotencyKey: `${idempotencyKey}:fund`, approval },
                      ),
                    advice,
                  ),
              ),
            {
              repeatWith: repeatStepWith(
                'fund_card',
                {
                  cardUrn: card.urn,
                  sourceUrn,
                  amount,
                  currency,
                  idempotencyKey: `${idempotencyKey}:fund`,
                },
                `Disposable card ${card.urn} was already created`,
              ),
            },
          );
        }
        const { result: transferResult, approval } = splitOutcome(funding);

        const result = {
          card: {
            urn: card.urn,
            lastFour: card.lastFour,
            status: card.status,
            detailsUrl: card.detailsUrl,
            ledgerId: card.ledgerId,
          },
          account: { urn: pocket.urn, ledgerId: pocket.ledgerId },
          polygon: {
            urn: polygon.urn,
            address: polygon.address,
            network: polygon.network,
          },
          funded: !!transferResult,
          transferResult,
          fundingApproval: approval,
          notFunded: blocked
            ? notFunded(
                card.status,
                sent,
                `fund_card (cardUrn "${card.urn}", idempotencyKey "${idempotencyKey}:fund")`,
              )
            : undefined,
        };
        mcpDebug('create_disposable_card success', {
          cardUrn: card.urn,
          lastFour: card.lastFour,
        });
        return {
          content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
        };
      } catch (err: unknown) {
        return logAndFormatToolError('create_disposable_card', err);
      }
    },
  );

  server.registerTool(
    'resolve_card_for_website',
    {
      description:
        'Find which card(s) to use for a given website. Searches allowed_websites in card metadata. Returns all active matching cards with balances. If no card matches, returns all active cards so you can pick or assign one.',
      inputSchema: {
        url: z
          .string()
          .describe(
            'URL or domain name to match (e.g. "https://amazon.com/dp/123" or "amazon.com")',
          ),
      },
    },
    async ({ url }) => {
      const domain = extractDomain(url);
      if (!domain) {
        return {
          content: [
            { type: 'text', text: 'A URL or domain name is required.' },
          ],
          isError: true,
        };
      }

      const result = await clients.accounts.card.list();
      const activeCards = result.accounts.filter(
        (c: any) => c.status === 'active',
      );

      const matches = activeCards.filter((c: any) =>
        matchDomain(domain, c.metadata?.allowed_websites),
      );

      const formatCard = (card: any) => ({
        urn: card.urn,
        name: card.metadata?.name,
        lastFour: card.lastFour,
        status: card.status,
        websites: Array.isArray(card.metadata?.allowed_websites)
          ? card.metadata.allowed_websites
          : [],
        balance: card.balance ? humanizeBalance(card.balance) : undefined,
        ledgerId: card.ledgerId,
      });

      if (matches.length > 0) {
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(
                {
                  searchedDomain: domain,
                  matched: true,
                  cards: matches.map(formatCard),
                },
                null,
                2,
              ),
            },
          ],
        };
      }

      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(
              {
                searchedDomain: domain,
                matched: false,
                message: `No card is assigned to "${domain}". Here are all active cards — you can assign one using assign_card_to_website.`,
                cards: activeCards.map(formatCard),
              },
              null,
              2,
            ),
          },
        ],
      };
    },
  );

  server.registerTool(
    'assign_card_to_website',
    {
      description:
        'Associate a card with one or more websites. The agent will then be able to resolve which card to use for a given website via resolve_card_for_website. By default, websites are merged with any existing website assignments. Set merge=false to replace the list entirely.',
      inputSchema: {
        cardUrn: z.string(),
        websites: z
          .array(z.string())
          .describe(
            'Domains to assign (e.g. ["amazon.com", "aws.amazon.com"])',
          ),
        merge: z
          .boolean()
          .optional()
          .default(true)
          .describe(
            'Merge with existing websites (true) or replace them (false)',
          ),
      },
    },
    async ({ cardUrn, websites, merge }) => {
      const normalizedNew = websites
        .map((w) => extractDomain(w))
        .filter((d): d is string => d !== null);

      if (normalizedNew.length === 0) {
        return {
          content: [
            { type: 'text', text: 'At least one valid domain is required.' },
          ],
          isError: true,
        };
      }

      const card: any = await clients.accounts.get(cardUrn);
      const existing = card.metadata ?? {};

      let mergedWebsites: string[];
      if (merge && Array.isArray(existing.allowed_websites)) {
        const validExisting = existing.allowed_websites.filter(
          (w: unknown): w is string => typeof w === 'string',
        );
        mergedWebsites = [...new Set([...validExisting, ...normalizedNew])];
      } else {
        mergedWebsites = [...new Set(normalizedNew)];
      }

      const updatedCard = await clients.accounts.card.updateMetadata({
        urn: cardUrn,
        metadata: {
          ...existing,
          allowed_websites: mergedWebsites,
        },
      });

      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(
              {
                card: {
                  urn: updatedCard.urn,
                  lastFour: updatedCard.lastFour,
                  status: updatedCard.status,
                },
                allowedWebsites: mergedWebsites,
              },
              null,
              2,
            ),
          },
        ],
      };
    },
  );
}
