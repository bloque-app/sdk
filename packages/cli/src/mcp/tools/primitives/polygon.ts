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
import { humanizeBalance } from '../../currency.ts';
import { CREATE_KEY_NOTE, idempotencyKeyInput } from '../../idempotency.ts';
import type { BloqueClients } from '../../types.ts';

export function registerPolygonTools(
  server: McpServer,
  clients: BloqueClients,
  operations: OperationStore = operationStore,
) {
  server.registerTool(
    'create_polygon_account',
    {
      description: `Low-level: create a Polygon blockchain account. If ledgerId is provided, shares that ledger's balance — this is the usual way to use it, taking the ledgerId from a virtual account. Omitted, a ledger account is provisioned for it, but its id is not returned here and arrives later. For most cases, use the 'create_card' workflow which creates it automatically. ${CREATE_KEY_NOTE} ${APPROVAL_TOOL_NOTE}`,
      inputSchema: {
        ledgerId: z.string().optional(),
        name: z.string().optional(),
        metadata: z.record(z.string(), z.string()).optional(),
        idempotencyKey: idempotencyKeyInput,
      },
    },
    async ({ ledgerId, name, metadata, idempotencyKey }, extra) => {
      await operations.claim(idempotencyKey, 'create_polygon_account', {
        ledgerId,
        name,
        metadata,
      });
      return approvalToolResult(
        await runWithApproval(extra, 'Create a Polygon account', (approval) =>
          operations.once(
            idempotencyKey,
            'account',
            () =>
              clients.accounts.polygon.create(
                { ledgerId, name, metadata },
                { idempotencyKey, approval },
              ),
            (urn) => clients.accounts.get(urn),
          ),
        ),
      );
    },
  );

  server.registerTool(
    'list_polygon_accounts',
    {
      description:
        'List all Polygon blockchain accounts. Shows wallet address, network, URN, ledgerId, and balances.',
    },
    async () => {
      const result = await clients.accounts.polygon.list();
      const accounts = result.accounts.map((account: any) => ({
        ...account,
        balance: account.balance ? humanizeBalance(account.balance) : undefined,
      }));
      return {
        content: [{ type: 'text', text: JSON.stringify(accounts, null, 2) }],
      };
    },
  );
}
