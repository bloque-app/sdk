import type { SupportedAsset } from '@bloque/sdk';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod/v4';
import {
  type OperationStore,
  operationStore,
} from '../../../session/operations.ts';
import {
  APPROVAL_TOOL_NOTE,
  approvalToolResult,
  runWithApproval,
} from '../../approvals.ts';
import { toHuman, toRaw } from '../../currency.ts';
import {
  fundingKeyInput,
  idempotencyKeyInput,
  TRANSFER_KEY_NOTE,
} from '../../idempotency.ts';
import type { BloqueClients } from '../../types.ts';

export function registerTransferTools(
  server: McpServer,
  clients: BloqueClients,
  operations: OperationStore = operationStore,
) {
  server.registerTool(
    'transfer',
    {
      description: `Transfer funds between two accounts. Specify source/destination URN, amount in human-readable format (e.g. '100' for $100), and currency ('USD' or 'COP'). The transfer is queued asynchronously. Returns a queueId to track. ${TRANSFER_KEY_NOTE} ${APPROVAL_TOOL_NOTE}`,
      inputSchema: {
        sourceUrn: z.string(),
        destinationUrn: z.string(),
        amount: z.string(),
        currency: z.string().default('USD'),
        metadata: z.record(z.string(), z.unknown()).optional(),
        idempotencyKey: fundingKeyInput,
      },
    },
    async (
      { sourceUrn, destinationUrn, amount, currency, metadata, idempotencyKey },
      extra,
    ) => {
      const { amount: rawAmount, asset } = toRaw(amount, currency);
      await operations.claim(idempotencyKey, 'transfer', {
        sourceUrn,
        destinationUrn,
        amount: rawAmount,
        asset,
        metadata,
      });
      const outcome = await runWithApproval(
        extra,
        `Transfer ${amount} ${currency} from ${sourceUrn} to ${destinationUrn}`,
        async (approval) => {
          const result = await operations.transfer(
            idempotencyKey,
            {
              sourceUrn,
              destinationUrn,
              amount: rawAmount,
              asset: asset as SupportedAsset,
              metadata,
            },
            () =>
              clients.accounts.transfer(
                {
                  sourceUrn,
                  destinationUrn,
                  amount: rawAmount,
                  asset: asset as SupportedAsset,
                  metadata,
                },
                { idempotencyKey, approval },
              ),
          );
          const human = toHuman(rawAmount, asset);
          return { ...result, amount: human.amount, currency: human.currency };
        },
      );
      return approvalToolResult(outcome);
    },
  );

  server.registerTool(
    'batch_transfer',
    {
      description: `Execute multiple transfers in a single batch. Useful for payroll, distributions. Operations are auto-chunked into groups of 80. ${TRANSFER_KEY_NOTE} ${APPROVAL_TOOL_NOTE}`,
      inputSchema: {
        reference: z.string(),
        operations: z.array(
          z.object({
            fromUrn: z.string(),
            toUrn: z.string(),
            reference: z.string(),
            amount: z.string(),
            currency: z.string().default('USD'),
            metadata: z.record(z.string(), z.unknown()).optional(),
          }),
        ),
        metadata: z.record(z.string(), z.unknown()).optional(),
        webhookUrl: z.string().optional(),
        idempotencyKey: idempotencyKeyInput,
      },
    },
    async (
      { reference, operations: items, metadata, webhookUrl, idempotencyKey },
      extra,
    ) => {
      const mappedOps = items.map((op) => {
        const { amount, asset } = toRaw(op.amount, op.currency);
        return {
          fromUrn: op.fromUrn,
          toUrn: op.toUrn,
          reference: op.reference,
          amount,
          asset: asset as SupportedAsset,
          metadata: op.metadata,
        };
      });
      await operations.claim(idempotencyKey, 'batch_transfer', {
        reference,
        operations: mappedOps,
        metadata,
        webhookUrl,
      });
      const outcome = await runWithApproval(
        extra,
        `Batch transfer "${reference}" (${items.length} operations)`,
        (approval) =>
          operations.transfer(
            idempotencyKey,
            { reference, operations: mappedOps, metadata, webhookUrl },
            () =>
              clients.accounts.batchTransfer(
                { reference, operations: mappedOps, metadata, webhookUrl },
                { idempotencyKey, approval },
              ),
          ),
      );
      return approvalToolResult(outcome);
    },
  );
}
