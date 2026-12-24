import type { SupportedBank } from '@bloque/sdk';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod/v4';
import {
  type OperationStore,
  operationStore,
} from '../../../session/operations.ts';
import {
  APPROVAL_TOOL_NOTE,
  describeOutcome,
  runWithApproval,
} from '../../approvals.ts';
import { toRaw } from '../../currency.ts';
import { idempotencyKeyInput, ORDER_KEY_NOTE } from '../../idempotency.ts';
import type { BloqueClients } from '../../types.ts';

export function registerTopupWorkflows(
  server: McpServer,
  clients: BloqueClients,
  operations: OperationStore = operationStore,
) {
  server.registerTool(
    'topup_via_pse',
    {
      description: `Top up an account with Colombian pesos (COP) via PSE bank transfer. Finds the best exchange rate, creates the PSE order, and returns a checkout URL for the user to complete payment at their bank. ${ORDER_KEY_NOTE} ${APPROVAL_TOOL_NOTE}`,
      inputSchema: {
        accountUrn: z.string(),
        amount: z.string(),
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
        accountUrn,
        amount,
        bankCode,
        userType,
        customerEmail,
        userLegalIdType,
        userLegalId,
        fullName,
        phoneNumber,
        redirectUrl,
        webhookUrl,
        idempotencyKey,
      },
      extra,
    ) => {
      const { amount: rawAmount } = toRaw(amount, 'COP');
      // A repeat with the same key orders with the quote saved the first time.
      const rate = await operations.claim(
        idempotencyKey,
        'topup_via_pse',
        {
          accountUrn,
          amount: rawAmount,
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
        async () => {
          const found = await clients.swap.findRates({
            fromAsset: 'COP/2',
            toAsset: 'DUSD/6',
            fromMediums: ['pse'],
            toMediums: ['kusama'],
            amountSrc: rawAmount,
          });
          const first = found.rates[0];
          return (
            first && { sig: first.sig, ratio: first.ratio, fee: first.fee }
          );
        },
      );
      if (!rate) {
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(
                { error: 'No exchange rates available for COP → USD via PSE' },
                null,
                2,
              ),
            },
          ],
        };
      }

      const outcome = await runWithApproval(
        extra,
        `PSE top-up of ${amount} COP into ${accountUrn}`,
        (approval) =>
          operations.send('order', idempotencyKey, null, async () => {
            const orderResult = await clients.swap.pse.create(
              {
                rateSig: rate.sig,
                toMedium: 'kusama',
                amountSrc: rawAmount,
                webhookUrl,
                depositInformation: { urn: accountUrn },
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
            );
            const how = orderResult.execution?.result?.how;
            const checkoutUrl = how && 'url' in how ? how.url : undefined;
            return {
              order: {
                id: orderResult.order.id,
                fromAmount: orderResult.order.fromAmount,
                toAmount: orderResult.order.toAmount,
                status: orderResult.order.status,
              },
              checkoutUrl,
              rate: { ratio: rate.ratio, fee: rate.fee },
            };
          }),
      );
      const result =
        outcome.status === 'completed'
          ? outcome.result
          : {
              ...describeOutcome(outcome),
              rate: { ratio: rate.ratio, fee: rate.fee },
            };
      return {
        content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
      };
    },
  );

  server.registerTool(
    'cashout_to_bank',
    {
      description: `Cash out USD to Colombian pesos via bank transfer. Converts from a Bloque account and deposits COP into any Colombian bank account. Handles rate lookup and order creation. ${ORDER_KEY_NOTE} ${APPROVAL_TOOL_NOTE}`,
      inputSchema: {
        sourceAccountUrn: z.string(),
        amount: z.string(),
        currency: z.string().optional().default('USD'),
        bankName: z.string(),
        bankAccountType: z.enum(['savings', 'checkings']),
        bankAccountNumber: z.string(),
        bankAccountHolderName: z.string(),
        idType: z.enum(['CC', 'CE', 'NIT', 'PASSPORT']),
        idNumber: z.string(),
        webhookUrl: z.string().optional(),
        idempotencyKey: idempotencyKeyInput,
      },
    },
    async (
      {
        sourceAccountUrn,
        amount,
        currency,
        bankName,
        bankAccountType,
        bankAccountNumber,
        bankAccountHolderName,
        idType,
        idNumber,
        webhookUrl,
        idempotencyKey,
      },
      extra,
    ) => {
      const { amount: rawAmount, asset } = toRaw(amount, currency);
      const rate = await operations.claim(
        idempotencyKey,
        'cashout_to_bank',
        {
          sourceAccountUrn,
          amount: rawAmount,
          asset,
          bankName,
          bankAccountType,
          bankAccountNumber,
          bankAccountHolderName,
          idType,
          idNumber,
          webhookUrl,
        },
        async () => {
          const found = await clients.swap.findRates({
            fromAsset: 'DUSD/6',
            toAsset: 'COP/2',
            fromMediums: ['kusama'],
            toMediums: [bankName],
            amountSrc: rawAmount,
          });
          const first = found.rates[0];
          return (
            first && { sig: first.sig, ratio: first.ratio, fee: first.fee }
          );
        },
      );
      if (!rate) {
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(
                {
                  error: `No exchange rates available for USD → COP via ${bankName}`,
                },
                null,
                2,
              ),
            },
          ],
        };
      }

      const outcome = await runWithApproval(
        extra,
        `Cash out ${amount} ${currency} from ${sourceAccountUrn} to ${bankName} account ${bankAccountNumber}`,
        (approval) =>
          operations.send('order', idempotencyKey, null, async () => {
            const orderResult = await clients.swap.bankTransfer.create(
              {
                rateSig: rate.sig,
                toMedium: bankName as SupportedBank,
                amountSrc: rawAmount,
                webhookUrl,
                depositInformation: {
                  bankAccountType,
                  bankAccountNumber,
                  bankAccountHolderName,
                  bankAccountHolderIdentificationType: idType,
                  bankAccountHolderIdentificationValue: idNumber,
                },
                args: { sourceAccountUrn },
              },
              { idempotencyKey, approval },
            );
            return {
              order: {
                id: orderResult.order.id,
                fromAmount: orderResult.order.fromAmount,
                toAmount: orderResult.order.toAmount,
                status: orderResult.order.status,
              },
              rate: { ratio: rate.ratio, fee: rate.fee },
            };
          }),
      );
      const result =
        outcome.status === 'completed'
          ? outcome.result
          : {
              ...describeOutcome(outcome),
              rate: { ratio: rate.ratio, fee: rate.fee },
            };
      return {
        content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
      };
    },
  );

  server.registerTool(
    'send_to_breb_key',
    {
      description: `Send money to a BRE-B key in one step. Resolves the key, finds exchange rates, and creates the BRE-B payout order. ${ORDER_KEY_NOTE} ${APPROVAL_TOOL_NOTE}`,
      inputSchema: {
        sourceAccountUrn: z.string(),
        amount: z.string(),
        sourceCurrency: z.string().default('COPM'),
        targetCurrency: z.string().default('COP'),
        sourceMedium: z.string().default('kusama'),
        keyType: z
          .enum(['ID', 'PHONE', 'MOBILE', 'EMAIL', 'ALPHA', 'BCODE'])
          .optional(),
        key: z.string(),
        webhookUrl: z.string().optional(),
        idempotencyKey: idempotencyKeyInput,
      },
    },
    async (
      {
        sourceAccountUrn,
        amount,
        sourceCurrency,
        targetCurrency,
        sourceMedium,
        keyType,
        key,
        webhookUrl,
        idempotencyKey,
      },
      extra,
    ) => {
      const { amount: rawAmount, asset: fromAsset } = toRaw(
        amount,
        sourceCurrency,
      );
      const { asset: toAsset } = toRaw('1', targetCurrency);

      let resolutionView: Record<string, unknown> | undefined;
      let problem: string | undefined;
      // The quote and the resolution of the first attempt are sent again.
      const saved = await operations.claim(
        idempotencyKey,
        'send_to_breb_key',
        {
          sourceAccountUrn,
          amount: rawAmount,
          fromAsset,
          toAsset,
          sourceMedium,
          keyType,
          key,
          webhookUrl,
        },
        async () => {
          const resolution = await clients.accounts.breb.resolveKey({
            key,
            ...(keyType && { keyType }),
          });
          if (resolution.error || !resolution.data) {
            problem =
              resolution.error?.message ?? 'Failed to resolve BRE-B key';
            return undefined;
          }
          const found = await clients.swap.findRates({
            fromAsset,
            toAsset,
            fromMediums: [sourceMedium],
            toMediums: ['breb'],
            amountSrc: rawAmount,
          });
          const first = found.rates[0];
          if (!first) {
            problem = `No exchange rates available for ${fromAsset} → ${toAsset} via ${sourceMedium} -> breb`;
            return undefined;
          }
          const { resolutionId, owner, participant, account } = resolution.data;
          resolutionView = { resolutionId, owner, participant, account };
          return {
            resolutionId,
            sig: first.sig,
            ratio: first.ratio,
            fee: first.fee,
          };
        },
      );
      if (!saved) {
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify({ error: problem }, null, 2),
            },
          ],
        };
      }
      const rate = saved;
      const { resolutionId } = saved;
      resolutionView ??= { resolutionId };
      const outcome = await runWithApproval(
        extra,
        `BRE-B payout of ${amount} ${sourceCurrency} from ${sourceAccountUrn} to key ${key}`,
        (approval) =>
          operations.send('order', idempotencyKey, null, async () => {
            const orderResult = await clients.swap.breb.create(
              {
                rateSig: rate.sig,
                amountSrc: rawAmount,
                webhookUrl,
                depositInformation: {
                  resolutionId,
                  destinationKey: {
                    keyValue: key,
                    ...(keyType && { keyType }),
                  },
                },
                args: { sourceAccountUrn },
              },
              { idempotencyKey, approval },
            );
            return {
              resolution: resolutionView,
              order: {
                id: orderResult.order.id,
                fromAmount: orderResult.order.fromAmount,
                toAmount: orderResult.order.toAmount,
                status: orderResult.order.status,
              },
              execution: orderResult.execution,
              rate: { ratio: rate.ratio, fee: rate.fee },
            };
          }),
      );
      const result =
        outcome.status === 'completed'
          ? outcome.result
          : {
              ...describeOutcome(outcome),
              resolution: resolutionView,
              rate: { ratio: rate.ratio, fee: rate.fee },
            };
      return {
        content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
      };
    },
  );
}
