import type { SupportedBank } from '@bloque/sdk';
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
import { idempotencyKeyInput, ORDER_KEY_NOTE } from '../../idempotency.ts';
import type { BloqueClients } from '../../types.ts';

/** How many orders `list_orders` shows. */
const MAX_ORDERS = 50;

export function registerSwapTools(
  server: McpServer,
  clients: BloqueClients,
  operations: OperationStore = operationStore,
) {
  server.registerTool(
    'find_rates',
    {
      description:
        'Find exchange rates between two assets. Returns rates with fees, limits, and a rateSig needed to create swap orders. Use this before topup_via_pse or cashout_to_bank.',
      inputSchema: {
        fromAsset: z.string(),
        toAsset: z.string(),
        fromMediums: z.array(z.string()),
        toMediums: z.array(z.string()),
        amountSrc: z.string().optional(),
        amountDst: z.string().optional(),
      },
    },
    async (params) => {
      const result = await clients.swap.findRates(params);
      return {
        content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
      };
    },
  );

  server.registerTool(
    'list_orders',
    {
      description:
        'List your swap orders (PSE top-ups, bank cash-outs, BRE-B payouts) newest first and at most 50, with their status and amounts in smallest units. Use it to check whether an order exists before creating another one.',
    },
    async () => {
      const { orders } = await clients.swap.listOrders();
      // Newest first; an order without a date goes last.
      const time = (at: string) => Date.parse(at) || 0;
      const newest = [...orders].sort(
        (a, b) => time(b.createdAt) - time(a.createdAt),
      );
      const left = newest.length - MAX_ORDERS;
      const result = newest.slice(0, MAX_ORDERS).map((order) => ({
        id: order.id,
        status: order.status,
        fromAsset: order.fromAsset,
        toAsset: order.toAsset,
        fromMedium: order.fromMedium,
        toMedium: order.toMedium,
        fromAmount: order.fromAmount,
        toAmount: order.toAmount,
        createdAt: order.createdAt,
      }));
      const content = [
        { type: 'text' as const, text: JSON.stringify(result, null, 2) },
      ];
      if (left > 0) {
        content.push({
          type: 'text',
          text: `${left} more orders, older than these, were left out.`,
        });
      }
      return { content };
    },
  );

  server.registerTool(
    'list_pse_banks',
    {
      description:
        'List Colombian banks available for PSE payments. Returns bank code and name.',
    },
    async () => {
      const result = await clients.swap.pse.banks();
      return {
        content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
      };
    },
  );

  server.registerTool(
    'create_pse_order',
    {
      description: `Low-level: create a PSE swap order to convert COP into DUSD. For a simpler flow, use 'topup_via_pse' workflow. ${ORDER_KEY_NOTE} ${APPROVAL_TOOL_NOTE}`,
      inputSchema: {
        rateSig: z.string(),
        toMedium: z.string(),
        amountSrc: z.string().optional(),
        amountDst: z.string().optional(),
        depositUrn: z.string(),
        bankCode: z.string(),
        userType: z.union([z.literal(0), z.literal(1)]),
        customerEmail: z.string(),
        userLegalIdType: z.enum(['CC', 'NIT', 'CE']),
        userLegalId: z.string(),
        fullName: z.string(),
        phoneNumber: z.string().optional(),
        // Required for every PSE payment — the order
        // is rejected up front without it.
        redirectUrl: z.string(),
        webhookUrl: z.string().optional(),
        idempotencyKey: idempotencyKeyInput,
      },
    },
    async (
      {
        idempotencyKey,
        rateSig,
        toMedium,
        amountSrc,
        amountDst,
        depositUrn,
        bankCode,
        userType,
        customerEmail,
        userLegalIdType,
        userLegalId,
        fullName,
        phoneNumber,
        redirectUrl,
        webhookUrl,
      },
      extra,
    ) => {
      const saved = await operations.claim(
        idempotencyKey,
        'create_pse_order',
        {
          toMedium,
          amountSrc,
          amountDst,
          depositUrn,
          bankCode,
          userType,
          customerEmail,
          userLegalIdType,
          userLegalId,
          fullName,
          phoneNumber,
          redirectUrl,
          webhookUrl,
        },
        async () => ({ rateSig }),
      );
      const outcome = await runWithApproval(
        extra,
        `PSE order: ${amountSrc ?? amountDst} into ${depositUrn}`,
        (approval) =>
          operations.order(idempotencyKey, () =>
            clients.swap.pse.create(
              {
                rateSig: saved?.rateSig ?? rateSig,
                toMedium,
                webhookUrl,
                amountSrc,
                amountDst,
                depositInformation: { urn: depositUrn },
                args: {
                  bankCode,
                  userType,
                  customerEmail,
                  userLegalIdType,
                  userLegalId,
                  customerData: { fullName, phoneNumber: phoneNumber ?? '' },
                  redirectUrl,
                },
              },
              { idempotencyKey, approval },
            ),
          ),
      );
      return approvalToolResult(outcome);
    },
  );

  server.registerTool(
    'create_bank_transfer_order',
    {
      description: `Low-level: create a bank transfer order to cash out DUSD to COP. For a simpler flow, use 'cashout_to_bank' workflow. ${ORDER_KEY_NOTE} ${APPROVAL_TOOL_NOTE}`,
      inputSchema: {
        rateSig: z.string(),
        toMedium: z.string(),
        amountSrc: z.string().optional(),
        amountDst: z.string().optional(),
        sourceAccountUrn: z.string(),
        bankAccountType: z.enum(['savings', 'checkings']),
        bankAccountNumber: z.string(),
        bankAccountHolderName: z.string(),
        bankAccountHolderIdentificationType: z.enum([
          'CC',
          'CE',
          'NIT',
          'PASSPORT',
        ]),
        bankAccountHolderIdentificationValue: z.string(),
        webhookUrl: z.string().optional(),
        idempotencyKey: idempotencyKeyInput,
      },
    },
    async (
      {
        idempotencyKey,
        rateSig,
        toMedium,
        amountSrc,
        amountDst,
        sourceAccountUrn,
        bankAccountType,
        bankAccountNumber,
        bankAccountHolderName,
        bankAccountHolderIdentificationType,
        bankAccountHolderIdentificationValue,
        webhookUrl,
      },
      extra,
    ) => {
      const saved = await operations.claim(
        idempotencyKey,
        'create_bank_transfer_order',
        {
          toMedium,
          amountSrc,
          amountDst,
          sourceAccountUrn,
          bankAccountType,
          bankAccountNumber,
          bankAccountHolderName,
          bankAccountHolderIdentificationType,
          bankAccountHolderIdentificationValue,
          webhookUrl,
        },
        async () => ({ rateSig }),
      );
      const outcome = await runWithApproval(
        extra,
        `Bank transfer order: ${amountSrc ?? amountDst} from ${sourceAccountUrn} to ${toMedium} account ${bankAccountNumber}`,
        (approval) =>
          operations.order(idempotencyKey, () =>
            clients.swap.bankTransfer.create(
              {
                rateSig: saved?.rateSig ?? rateSig,
                toMedium: toMedium as SupportedBank,
                webhookUrl,
                amountSrc,
                amountDst,
                depositInformation: {
                  bankAccountType,
                  bankAccountNumber,
                  bankAccountHolderName,
                  bankAccountHolderIdentificationType,
                  bankAccountHolderIdentificationValue,
                },
                args: { sourceAccountUrn },
              },
              { idempotencyKey, approval },
            ),
          ),
      );
      return approvalToolResult(outcome);
    },
  );

  server.registerTool(
    'create_breb_order',
    {
      description: `Low-level: create a BRE-B payout order to a recipient key (keyValue, optional keyType) with a unique resolutionId. Use 'send_to_breb_key' workflow for a simpler flow. ${ORDER_KEY_NOTE} ${APPROVAL_TOOL_NOTE}`,
      inputSchema: {
        rateSig: z.string(),
        amountSrc: z.string().optional(),
        amountDst: z.string().optional(),
        type: z.enum(['src', 'dst']).optional(),
        resolutionId: z.string(),
        keyValue: z.string(),
        keyType: z
          .enum(['ID', 'PHONE', 'MOBILE', 'EMAIL', 'ALPHA', 'BCODE'])
          .optional(),
        sourceAccountUrn: z.string(),
        webhookUrl: z.string().optional(),
        nodeId: z.string().optional(),
        metadata: z.record(z.string(), z.unknown()).optional(),
        idempotencyKey: idempotencyKeyInput,
      },
    },
    async (
      {
        idempotencyKey,
        rateSig,
        amountSrc,
        amountDst,
        type,
        resolutionId,
        keyValue,
        keyType,
        sourceAccountUrn,
        webhookUrl,
        nodeId,
        metadata,
      },
      extra,
    ) => {
      const saved = await operations.claim(
        idempotencyKey,
        'create_breb_order',
        {
          amountSrc,
          amountDst,
          type,
          keyValue,
          keyType,
          sourceAccountUrn,
          webhookUrl,
          nodeId,
          metadata,
        },
        async () => ({ rateSig, resolutionId }),
      );
      const outcome = await runWithApproval(
        extra,
        `BRE-B payout: ${amountSrc ?? amountDst} from ${sourceAccountUrn} to key ${keyValue}`,
        (approval) =>
          operations.order(idempotencyKey, () =>
            clients.swap.breb.create(
              {
                rateSig: saved?.rateSig ?? rateSig,
                amountSrc,
                amountDst,
                type,
                webhookUrl,
                nodeId,
                metadata,
                depositInformation: {
                  resolutionId: saved?.resolutionId ?? resolutionId,
                  destinationKey: { keyValue, ...(keyType && { keyType }) },
                },
                args: { sourceAccountUrn },
              },
              { idempotencyKey, approval },
            ),
          ),
      );
      return approvalToolResult(outcome);
    },
  );
}
