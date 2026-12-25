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
import { resolveMccs } from '../../categories.ts';
import { toRaw } from '../../currency.ts';
import {
  afterCreating,
  CARD_SETTINGS_NOTE,
  CREATE_KEY_NOTE,
  idempotencyKeyInput,
} from '../../idempotency.ts';
import type { BloqueClients } from '../../types.ts';

export function registerSpendingRulesWorkflows(
  server: McpServer,
  clients: BloqueClients,
  operations: OperationStore = operationStore,
) {
  server.registerTool(
    'configure_spending_rules',
    {
      description:
        "Advanced: configure smart spending rules that route a card's transactions across MULTIPLE accounts based on merchant category. Each route maps categories/MCCs to an account. Purchases are checked in route order; first match is debited. Routes without categories act as catch-all. Use create_card with allowedCategories for simple restrictions; use this only when one card needs to draw from multiple balance pools.",
      inputSchema: {
        cardUrn: z.string(),
        routes: z.array(
          z.object({
            accountUrn: z.string(),
            categories: z.array(z.string()).optional(),
            mccs: z.array(z.string()).optional(),
          }),
        ),
      },
    },
    async ({ cardUrn, routes }) => {
      const allMccs: string[] = [];
      const priorityMcc: Record<
        string,
        { asset: string; account_urn: string }
      > = {};
      let defaultAccountUrn: string | undefined;

      for (const route of routes) {
        const resolved = resolveMccs(route.categories, route.mccs);
        if (resolved.length === 0) {
          defaultAccountUrn = route.accountUrn;
          continue;
        }
        for (const mcc of resolved) {
          allMccs.push(mcc);
          priorityMcc[mcc] = { asset: 'DUSD/6', account_urn: route.accountUrn };
        }
      }

      const metadata: Record<string, unknown> = {
        spending_control: 'smart',
        preferred_asset: 'DUSD/6',
        default_asset: 'DUSD/6',
        mcc_whitelist: [...new Set(allMccs)],
        priority_mcc: priorityMcc,
      };
      if (defaultAccountUrn) {
        metadata.default_account_urn = defaultAccountUrn;
      }

      const updatedCard = await clients.accounts.card.updateMetadata({
        urn: cardUrn,
        metadata,
      });

      const summary = routes.map((route) => {
        const resolved = resolveMccs(route.categories, route.mccs);
        return {
          accountUrn: route.accountUrn,
          categories: route.categories ?? [],
          mccs: resolved,
          isCatchAll: resolved.length === 0,
        };
      });
      const result = { updatedCard, configuredRoutes: summary };
      return {
        content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
      };
    },
  );

  server.registerTool(
    'add_spending_category',
    {
      description: `Add a new spending category to a card's smart routing. Creates a new account for the category and wires it into the routing rules. If the card doesn't have smart routing yet, it is automatically enabled. If funding needs the account owner's passkey approval, the category account is still created and fundingApproval carries the approvalUrl and approvalId (see check_approval); if that approval expires or is rejected, repeat only the funding step as fundingApproval.nextStep says, never this whole call. ${CREATE_KEY_NOTE} ${CARD_SETTINGS_NOTE} ${APPROVAL_LINK_RULE}`,
      inputSchema: {
        cardUrn: z.string(),
        categoryName: z.string(),
        categories: z.array(z.string()).optional(),
        mccs: z.array(z.string()).optional(),
        fundFromUrn: z.string().optional(),
        fundAmount: z.string().optional(),
        currency: z.string().optional().default('USD'),
        idempotencyKey: idempotencyKeyInput,
      },
    },
    async (
      {
        cardUrn,
        categoryName,
        categories,
        mccs,
        fundFromUrn,
        fundAmount,
        currency,
        idempotencyKey,
      },
      extra,
    ) => {
      await operations.claim(idempotencyKey, 'add_spending_category', {
        cardUrn,
        categoryName,
        categories,
        mccs,
        fundFromUrn,
        fundAmount,
        currency,
      });
      const load = (urn: string) => clients.accounts.get(urn);
      const pocket = await operations.once(
        idempotencyKey,
        'account',
        () =>
          clients.accounts.virtual.create(
            { name: categoryName },
            { idempotencyKey: `${idempotencyKey}:account` },
          ),
        load,
      );
      const polygon = await afterCreating(
        operations,
        idempotencyKey,
        'add_spending_category',
        'polygon',
        `finish with create_polygon_account (ledgerId "${pocket.ledgerId}"), once list_accounts does not show it`,
        (advice) =>
          operations.once(
            idempotencyKey,
            'polygon',
            () =>
              clients.accounts.polygon.create(
                { ledgerId: pocket.ledgerId, name: categoryName },
                { idempotencyKey: `${idempotencyKey}:polygon` },
              ),
            load,
            advice,
          ),
      );

      // Set once: a repeat keeps what was changed on the card since.
      const updatedCard = await afterCreating(
        operations,
        idempotencyKey,
        'add_spending_category',
        'settings',
        `finish with update_card_metadata so that card ${cardUrn} routes to it (check with get_account first), then transfer (idempotencyKey "${idempotencyKey}:fund") if it needs funds`,
        (advice) =>
          operations.once(
            idempotencyKey,
            'settings',
            async () => {
              const card: any = await clients.accounts.get(cardUrn);
              const existing = card.metadata ?? {};
              const newMccs = resolveMccs(categories, mccs);
              const existingWhitelist: string[] = existing.mcc_whitelist ?? [];
              const existingPriority: Record<string, unknown> =
                existing.priority_mcc ?? {};

              const mergedWhitelist = [
                ...new Set([...existingWhitelist, ...newMccs]),
              ];
              const mergedPriority: Record<string, unknown> = {
                ...existingPriority,
              };
              for (const mcc of newMccs) {
                mergedPriority[mcc] = {
                  asset: 'DUSD/6',
                  account_urn: pocket.urn,
                };
              }

              const mergedMetadata = {
                ...existing,
                spending_control: 'smart',
                preferred_asset: 'DUSD/6',
                default_asset: 'DUSD/6',
                mcc_whitelist: mergedWhitelist,
                priority_mcc: mergedPriority,
              };

              return clients.accounts.card.updateMetadata({
                urn: cardUrn,
                metadata: mergedMetadata,
              });
            },
            load,
            advice,
          ),
      );

      let funding: ApprovalOutcome<TransferResult> | undefined;
      if (fundFromUrn && fundAmount) {
        const { amount: rawAmount, asset } = toRaw(fundAmount, currency);
        funding = await runWithApproval(
          extra,
          `Fund "${categoryName}" account ${pocket.urn} with ${fundAmount} ${currency} from ${fundFromUrn}`,
          (approval) =>
            afterCreating(
              operations,
              idempotencyKey,
              'add_spending_category',
              'funding',
              `finish with transfer (destinationUrn "${pocket.urn}", idempotencyKey "${idempotencyKey}:fund"); if that stops too and list_account_movements does not show the transfer, with a new one`,
              (advice) =>
                operations.transfer(
                  `${idempotencyKey}:fund`,
                  {
                    sourceUrn: fundFromUrn,
                    destinationUrn: pocket.urn,
                    amount: rawAmount,
                    asset: asset as SupportedAsset,
                  },
                  () =>
                    clients.accounts.transfer(
                      {
                        sourceUrn: fundFromUrn,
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
              'transfer',
              {
                sourceUrn: fundFromUrn,
                destinationUrn: pocket.urn,
                amount: fundAmount,
                currency,
                idempotencyKey: `${idempotencyKey}:fund`,
              },
              `The "${categoryName}" account ${pocket.urn} was already created and wired into card ${cardUrn}`,
            ),
          },
        );
      }
      const { result: transferResult, approval } = splitOutcome(funding);

      const result = {
        account: { urn: pocket.urn, ledgerId: pocket.ledgerId },
        polygon: { urn: polygon.urn, address: polygon.address },
        updatedCard,
        funded: !!transferResult,
        transferResult,
        fundingApproval: approval,
      };
      return {
        content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
      };
    },
  );
}
