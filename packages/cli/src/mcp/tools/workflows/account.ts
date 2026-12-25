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
import { toRaw } from '../../currency.ts';
import {
  afterCreating,
  CREATE_KEY_NOTE,
  idempotencyKeyInput,
} from '../../idempotency.ts';
import type { BloqueClients } from '../../types.ts';

export function registerAccountWorkflows(
  server: McpServer,
  clients: BloqueClients,
  operations: OperationStore = operationStore,
) {
  server.registerTool(
    'create_account',
    {
      description: `Create a financial account — the place where money lives. Sets up a virtual pocket (holds the balance) and a Polygon blockchain address (for receiving USDC/crypto) sharing the same ledger. Use this when you need a shared balance that multiple cards will draw from. The account can receive funds immediately; sending becomes possible once its ledger account finishes registering and the pocket reports status "active". For a single-card setup, use create_card directly (it creates the account automatically). If funding needs the account owner's passkey approval, the account is still created and fundingApproval carries the approvalUrl and approvalId (see check_approval); if that approval expires or is rejected, repeat only the funding step as fundingApproval.nextStep says, never this whole call. ${CREATE_KEY_NOTE} ${APPROVAL_LINK_RULE}`,
      inputSchema: {
        name: z.string().optional().default('Account'),
        fundFromUrn: z.string().optional(),
        fundAmount: z.string().optional(),
        currency: z.string().optional().default('USD'),
        idempotencyKey: idempotencyKeyInput,
      },
    },
    async (
      { name, fundFromUrn, fundAmount, currency, idempotencyKey },
      extra,
    ) => {
      await operations.claim(idempotencyKey, 'create_account', {
        name,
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
            { name },
            { idempotencyKey: `${idempotencyKey}:account` },
          ),
        load,
      );
      const polygon = await afterCreating(
        operations,
        idempotencyKey,
        'create_account',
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

      let funding: ApprovalOutcome<TransferResult> | undefined;
      if (fundFromUrn && fundAmount) {
        const { amount: rawAmount, asset } = toRaw(fundAmount, currency);
        funding = await runWithApproval(
          extra,
          `Fund account ${pocket.urn} with ${fundAmount} ${currency} from ${fundFromUrn}`,
          (approval) =>
            afterCreating(
              operations,
              idempotencyKey,
              'create_account',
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
              `Account ${pocket.urn} was already created`,
            ),
          },
        );
      }
      const { result: transferResult, approval } = splitOutcome(funding);

      const result = {
        account: { urn: pocket.urn, ledgerId: pocket.ledgerId },
        polygon: {
          urn: polygon.urn,
          address: polygon.address,
          network: polygon.network,
        },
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
