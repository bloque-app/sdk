/**
 * Every tool that writes money or creates something billable takes a key from
 * the caller, and repeating the call with it does not send a second operation.
 * Real SDK clients over a mocked `fetch`; a "restart" is a new server, new
 * clients and a new store reading the same folder.
 */
import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { BloqueAPIError, BloqueApprovalRequiredError } from '@bloque/sdk';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import {
  approvalReady,
  approvalRequired,
  type Call,
  json,
  testClients,
  transferOk,
} from '../approvals/test-support.ts';
import { OperationStore } from '../session/operations.ts';
import { registerApprovalTools } from './approvals.ts';
import { registerAccountTools } from './tools/primitives/accounts.ts';
import { registerCardTools } from './tools/primitives/card.ts';
import { registerPolygonTools } from './tools/primitives/polygon.ts';
import { registerSwapTools } from './tools/primitives/swap.ts';
import { registerTransferTools } from './tools/primitives/transfers.ts';
import { registerUsTools } from './tools/primitives/us.ts';
import { registerVirtualTools } from './tools/primitives/virtual.ts';
import { registerAccountWorkflows } from './tools/workflows/account.ts';
import { registerCardWorkflows } from './tools/workflows/card.ts';
import { registerFundCardWorkflows } from './tools/workflows/fund-card.ts';
import { registerSpendingRulesWorkflows } from './tools/workflows/spending-rules.ts';
import { registerTopupWorkflows } from './tools/workflows/topup.ts';

const originalFetch = globalThis.fetch;
let dir: string;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bloque-ops-'));
});

afterEach(() => {
  globalThis.fetch = originalFetch;
  fs.rmSync(dir, { recursive: true, force: true });
});

const ACC = 'did:bloque:account:virtual:acc-1';
const DEST = 'did:bloque:account:virtual:acc-2';
const CARD = 'did:bloque:account:card:usr-1:crd-1';

/** A backend that answers by route and hands out a new quote every time. */
function backend(): Call[] {
  const calls: Call[] = [];
  let quotes = 0;
  let cards = 0;
  globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
    const { pathname, search } = new URL(String(url));
    if (pathname === '/api/identities/me') {
      return json(200, { urn: 'did:bloque:test:holder', origin: 'o' });
    }
    const method = init?.method ?? 'GET';
    calls.push({
      method,
      url: pathname + search,
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
      headers: new Headers(init?.headers),
    });
    if (pathname.endsWith('/transfer')) return transferOk();
    if (pathname.includes('rate')) {
      quotes++;
      return json(200, {
        rates: [
          {
            sig: `quote-${quotes}`,
            swap_sig: 's',
            maker: 'm',
            edge: ['COP/2', 'DUSD/6'],
            fee: { at: 0, value: 0, formula: '', components: [] },
            at: '0',
            until: '0',
            from_medium: [],
            to_medium: [],
            rate: [1, 1],
            ratio: 1,
            from_limits: ['0', '1'],
            to_limits: ['0', '1'],
            created_at: '',
            updated_at: '',
          },
        ],
      });
    }
    if (pathname.endsWith('/resolve-key')) {
      return json(200, {
        result: {
          resolution: {
            resolution_id: `res-${calls.length}`,
            owner: {},
            participant: {},
            account: {},
          },
          id: `res-${calls.length}`,
          resolution_id: `res-${calls.length}`,
          owner: {},
          participant: {},
          account: {},
        },
      });
    }
    if (pathname === '/api/order') {
      return json(200, {
        result: { order: { id: 'ord-1', status: 'pending' } },
        req_id: 'r',
      });
    }
    const account = (urn: string) => ({
      urn,
      medium: urn.split(':')[3],
      id: 'id',
      status: 'active',
      owner_urn: 'did:bloque:test:holder',
      ledger_account_id: 'ledger-1',
      details: { key: { key_type: 'BCODE', key_value: '001' } },
      metadata: {},
      created_at: '',
      updated_at: '',
    });
    if (pathname === '/api/accounts') {
      const urn = new URLSearchParams(search).get('urn');
      return json(200, {
        accounts: [
          urn ? account(urn) : { ...account(ACC), medium: 'virtual', urn: ACC },
        ],
      });
    }
    if (pathname.startsWith('/api/accounts/')) {
      const urn = decodeURIComponent(pathname.split('/')[3] ?? '');
      return json(200, {
        result: { account: account(urn) },
        account: account(urn),
        balance: {},
      });
    }
    if (pathname.startsWith('/api/mediums/')) {
      const medium = pathname.split('/')[3];
      return json(200, {
        result: {
          account: account(`did:bloque:account:${medium}:new-${++cards}`),
        },
        req_id: 'r',
      });
    }
    if (pathname.includes('kyc') || pathname.includes('compliance')) {
      return json(200, { status: 'approved' });
    }
    return json(404, { message: `no route ${pathname}` });
  }) as typeof fetch;
  return calls;
}

/** One run of `bloque mcp`: nothing is shared with another but the folder. */
async function start(
  store = new OperationStore(dir),
  retry?: Parameters<typeof testClients>[0],
) {
  const clients = await testClients(retry);
  const server = new McpServer({ name: 'bloque-test', version: '0.0.0' });
  registerTransferTools(server, clients, store);
  registerSwapTools(server, clients, store);
  registerTopupWorkflows(server, clients, store);
  registerFundCardWorkflows(server, clients, store);
  registerCardWorkflows(server, clients, store);
  registerAccountWorkflows(server, clients, store);
  registerSpendingRulesWorkflows(server, clients, store);
  registerAccountTools(server, clients, store);
  registerCardTools(server, clients, store);
  registerPolygonTools(server, clients, store);
  registerVirtualTools(server, clients, store);
  registerUsTools(server, clients, store);
  registerApprovalTools(server);
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(b);
  const client = new Client({ name: 'test-client', version: '0.0.0' });
  await client.connect(a);
  return client;
}

async function call(name: string, args: Record<string, unknown>) {
  const client = await start();
  const result = (await client.callTool({ name, arguments: args })) as {
    isError?: boolean;
    content: Array<{ text: string }>;
  };
  return { isError: result.isError, text: result.content[0]?.text ?? '' };
}

const writes = (calls: Call[], suffix: string) =>
  calls.filter((c) => c.method !== 'GET' && c.url.endsWith(suffix));
const keys = (calls: Call[], suffix: string) =>
  writes(calls, suffix).map((c) => c.headers.get('Idempotency-Key'));

const transfer = {
  sourceUrn: ACC,
  destinationUrn: DEST,
  amount: '1',
  idempotencyKey: 'transfer-key-1',
};
const topup = {
  accountUrn: ACC,
  amount: '50000',
  bankCode: '1007',
  userType: 0,
  customerEmail: 'owner@example.com',
  userLegalIdType: 'CC',
  userLegalId: '123',
  fullName: 'Account Owner',
  redirectUrl: 'https://example.com/back',
  idempotencyKey: 'order-key-1',
};
const pseOrder = {
  ...topup,
  accountUrn: undefined,
  amount: undefined,
  rateSig: 'quote-a',
  toMedium: 'kusama',
  amountSrc: '5000000',
  depositUrn: ACC,
};

/** Every tool that moves money or creates something billable. */
const KEYED_TOOLS = [
  'transfer',
  'batch_transfer',
  'fund_card',
  'create_pse_order',
  'create_bank_transfer_order',
  'create_breb_order',
  'topup_via_pse',
  'cashout_to_bank',
  'send_to_breb_key',
  'create_card',
  'create_disposable_card',
  'create_account',
  'create_raw_card',
  'create_virtual_account',
  'create_polygon_account',
  'create_us_account',
  'create_breb_key',
  'add_spending_category',
];

describe('operation keys', () => {
  it('are a required input of every tool that writes money or an account', async () => {
    backend();
    const { tools } = await (await start()).listTools();
    for (const name of KEYED_TOOLS) {
      const tool = tools.find((t) => t.name === name);
      expect([name, tool?.inputSchema.required]).toEqual([
        name,
        expect.arrayContaining(['idempotencyKey']),
      ]);
      const field = tool?.inputSchema.properties?.idempotencyKey as {
        description?: string;
      };
      expect(field.description).toContain('retry');
      expect(field.description).toContain('new operation');
    }
  });

  it('a transfer repeated after a restart is sent once, with the first result', async () => {
    const calls = backend();
    const first = await call('transfer', transfer);
    const again = await call('transfer', transfer);
    expect(keys(calls, '/transfer')).toEqual(['transfer-key-1']);
    expect(again).toEqual(first);
  });

  it('the same key with another amount or destination sends nothing', async () => {
    const calls = backend();
    await call('transfer', transfer);
    for (const change of [{ amount: '2' }, { destinationUrn: CARD }]) {
      const refused = await call('transfer', { ...transfer, ...change });
      expect(refused.isError).toBe(true);
      expect(refused.text).toContain('already used');
    }
    expect(writes(calls, '/transfer')).toHaveLength(1);
  });

  it('two keys send two operations', async () => {
    const calls = backend();
    await call('transfer', transfer);
    await call('transfer', { ...transfer, idempotencyKey: 'transfer-key-2' });
    expect(keys(calls, '/transfer')).toEqual([
      'transfer-key-1',
      'transfer-key-2',
    ]);
  });

  it('an order with a lost answer sends the same key and quote again', async () => {
    const calls = backend();
    failWrites('/api/order');
    await call('topup_via_pse', topup);
    await call('topup_via_pse', topup);
    const orders = writes(calls, '/api/order');
    expect(keys(calls, '/api/order')).toEqual(['order-key-1', 'order-key-1']);
    expect(orders.map((c) => c.body?.rate_sig)).toEqual(['quote-1', 'quote-1']);
    expect(orders[1]?.body).toEqual(orders[0]?.body);
  });

  it('the same order key with another amount or account sends nothing', async () => {
    const calls = backend();
    await call('topup_via_pse', topup);
    const sent = calls.length;
    for (const change of [{ amount: '60000' }, { accountUrn: DEST }]) {
      const refused = await call('topup_via_pse', { ...topup, ...change });
      expect(refused.isError).toBe(true);
      expect(refused.text).toContain('already used');
    }
    expect(calls).toHaveLength(sent);
  });

  it('two order keys send two orders, each with its own quote', async () => {
    const calls = backend();
    await call('topup_via_pse', topup);
    await call('topup_via_pse', { ...topup, idempotencyKey: 'order-key-2' });
    expect(writes(calls, '/api/order').map((c) => c.body?.rate_sig)).toEqual([
      'quote-1',
      'quote-2',
    ]);
  });

  it('an order given a new quote under an old key sends the first quote', async () => {
    const calls = backend();
    failWrites('/api/order');
    await call('create_pse_order', pseOrder);
    await call('create_pse_order', { ...pseOrder, rateSig: 'quote-b' });
    expect(writes(calls, '/api/order').map((c) => c.body?.rate_sig)).toEqual([
      'quote-a',
      'quote-a',
    ]);
    const refused = await call('create_pse_order', {
      ...pseOrder,
      amountSrc: '1',
    });
    expect(refused.isError).toBe(true);
    expect(writes(calls, '/api/order')).toHaveLength(2);
  });

  it('a key used by one tool is refused by another', async () => {
    const calls = backend();
    await call('transfer', { ...transfer, idempotencyKey: 'order-key-1' });
    const refused = await call('topup_via_pse', topup);
    expect(refused.isError).toBe(true);
    expect(writes(calls, '/api/order')).toHaveLength(0);
  });

  it('a key used under another login is refused', async () => {
    const calls = backend();
    const mine = new OperationStore(dir);
    mine.scope = 'sandbox:user-1';
    await (await start(mine)).callTool({
      name: 'transfer',
      arguments: transfer,
    });
    const theirs = new OperationStore(dir);
    theirs.scope = 'sandbox:user-2';
    const refused = await (await start(theirs)).callTool({
      name: 'transfer',
      arguments: transfer,
    });
    expect(refused.isError).toBe(true);
    expect(writes(calls, '/transfer')).toHaveLength(1);
  });

  it('sends nothing when the key cannot be saved', async () => {
    const calls = backend();
    const file = path.join(dir, 'not-a-folder');
    fs.writeFileSync(file, '');
    const client = await start(new OperationStore(file));
    for (const [name, args] of [
      ['transfer', transfer],
      ['topup_via_pse', topup],
    ] as const) {
      const result = await client.callTool({ name, arguments: args });
      expect(result.isError).toBe(true);
    }
    expect(calls.filter((c) => c.method !== 'GET')).toEqual(
      calls.filter((c) => c.url.includes('rate')),
    );
    expect(writes(calls, '/api/order')).toHaveLength(0);
    expect(writes(calls, '/transfer')).toHaveLength(0);
  });

  it('sends nothing when what was saved cannot be read', async () => {
    const calls = backend();
    await call('transfer', transfer);
    const folder = path.join(dir, 'operations');
    for (const name of fs.readdirSync(folder)) {
      fs.writeFileSync(path.join(folder, name), '{');
    }
    const refused = await call('transfer', transfer);
    expect(refused.isError).toBe(true);
    expect(writes(calls, '/transfer')).toHaveLength(1);
  });

  it('keeps the folder and its files private to the user', async () => {
    backend();
    await call('transfer', transfer);
    const folder = path.join(dir, 'operations');
    expect(fs.statSync(folder).mode & 0o777).toBe(0o700);
    const [name] = fs.readdirSync(folder);
    expect(fs.statSync(path.join(folder, name as string)).mode & 0o777).toBe(
      0o600,
    );
  });

  it('derives one key per step, and does not create a card twice', async () => {
    const calls = backend();
    const args = {
      sourceUrn: ACC,
      amount: '5',
      idempotencyKey: 'card-key-1',
    };
    await call('create_disposable_card', args);
    await call('create_disposable_card', args);
    expect(keys(calls, '/api/mediums/virtual')).toEqual(['card-key-1:account']);
    expect(keys(calls, '/api/mediums/polygon')).toEqual(['card-key-1:polygon']);
    expect(keys(calls, '/api/mediums/card')).toEqual(['card-key-1:card']);
    expect(keys(calls, '/transfer')).toEqual(['card-key-1:fund']);
  });
});

describe('a transfer whose result was lost', () => {
  const MINUTE = 60_000;
  const lost = () =>
    Promise.reject(new BloqueAPIError('gateway', { status: 502 }));
  const request = { sourceUrn: ACC, destinationUrn: DEST, amount: '1' };

  it('is sent again within the hour, and not after', async () => {
    let now = 0;
    const store = () => new OperationStore(dir, () => now);
    let sent = 0;
    const send = () => {
      sent++;
      return lost();
    };
    await expect(store().transfer('key-1', request, send)).rejects.toThrow();
    now = 49 * MINUTE;
    await expect(store().transfer('key-1', request, send)).rejects.toThrow();
    expect(sent).toBe(2);
    // Counted from the first time it was sent, not from the last.
    now = 51 * MINUTE;
    await expect(store().transfer('key-1', request, send)).rejects.toThrow(
      'list_account_movements',
    );
    expect(sent).toBe(2);
  });

  it('keeps the result for good once it is known', async () => {
    let now = 0;
    const store = () => new OperationStore(dir, () => now);
    await store().transfer('key-1', request, async () => 'first');
    now = 30 * 24 * 60 * MINUTE;
    const send = async () => 'second';
    expect(await store().transfer('key-1', request, send)).toBe('first');
  });

  it('can be sent at any time if the server had refused it', async () => {
    let now = 0;
    const store = () => new OperationStore(dir, () => now);
    const refuse = () =>
      Promise.reject(
        new BloqueApprovalRequiredError('approval', { status: 428 }),
      );
    await expect(store().transfer('key-1', request, refuse)).rejects.toThrow();
    now = 120 * MINUTE;
    const send = async () => 'sent';
    expect(await store().transfer('key-1', request, send)).toBe('sent');
  });

  it.each([408, 409, 429])('a %d does not count as refused', async (status) => {
    let now = 0;
    const store = () => new OperationStore(dir, () => now);
    const unsure = () => Promise.reject(new BloqueAPIError('x', { status }));
    await expect(store().transfer('key-1', request, unsure)).rejects.toThrow();
    now = 120 * MINUTE;
    await expect(
      store().transfer('key-1', request, async () => 'sent'),
    ).rejects.toThrow('was not sent again');
  });

  it('a refusal of the repeat does not clear the first one', async () => {
    let now = 0;
    const store = () => new OperationStore(dir, () => now);
    await expect(store().transfer('key-1', request, lost)).rejects.toThrow();
    const refuse = () =>
      Promise.reject(
        new BloqueApprovalRequiredError('approval', { status: 428 }),
      );
    await expect(store().transfer('key-1', request, refuse)).rejects.toThrow();
    now = 120 * MINUTE;
    await expect(
      store().transfer('key-1', request, async () => 'sent'),
    ).rejects.toThrow('was not sent again');
  });

  it('the same funding key with another amount sends nothing', async () => {
    const calls = backend();
    await call('create_disposable_card', {
      sourceUrn: ACC,
      amount: '5',
      idempotencyKey: 'card-key-1',
    });
    const repeat = await call('transfer', {
      ...transfer,
      idempotencyKey: 'card-key-1:fund',
    });
    expect(repeat.isError).toBe(true);
    expect(repeat.text).toContain('already used');
    expect(writes(calls, '/transfer')).toHaveLength(1);
  });
});

const bank = {
  bankAccountType: 'savings',
  bankAccountNumber: '000123',
  bankAccountHolderName: 'Account Owner',
};
const bankOrder = {
  ...bank,
  rateSig: 'quote-a',
  toMedium: 'bancolombia',
  amountSrc: '5000000',
  sourceAccountUrn: ACC,
  bankAccountHolderIdentificationType: 'CC',
  bankAccountHolderIdentificationValue: '123',
};
const brebOrder = {
  rateSig: 'quote-a',
  amountSrc: '5000000',
  resolutionId: 'res-a',
  keyValue: '3001234567',
  sourceAccountUrn: ACC,
};

/** Each keyed tool, arguments it accepts, and one value that changes. */
const TOOL_CALLS: Array<
  [string, Record<string, unknown>, Record<string, unknown>]
> = [
  ['transfer', transfer, { amount: '2' }],
  [
    'batch_transfer',
    {
      reference: 'payroll',
      operations: [
        { fromUrn: ACC, toUrn: DEST, reference: 'op-1', amount: '1' },
      ],
    },
    { reference: 'payroll-2' },
  ],
  [
    'fund_card',
    { cardUrn: CARD, sourceUrn: ACC, amount: '5' },
    { amount: '6' },
  ],
  ['create_pse_order', pseOrder, { amountSrc: '1' }],
  ['create_bank_transfer_order', bankOrder, { bankAccountNumber: '999' }],
  ['create_breb_order', brebOrder, { keyValue: '3009999999' }],
  ['topup_via_pse', topup, { amount: '60000' }],
  [
    'cashout_to_bank',
    {
      ...bank,
      sourceAccountUrn: ACC,
      amount: '10',
      bankName: 'bancolombia',
      idType: 'CC',
      idNumber: '123',
    },
    { bankAccountNumber: '999' },
  ],
  [
    'send_to_breb_key',
    { sourceAccountUrn: ACC, amount: '10', key: '3001234567' },
    { key: '3009999999' },
  ],
  ['create_card', { name: 'a' }, { name: 'b' }],
  ['create_disposable_card', { sourceUrn: ACC, amount: '5' }, { amount: '6' }],
  ['create_account', { name: 'a' }, { name: 'b' }],
  ['create_raw_card', { ledgerId: 'ledger-1' }, { ledgerId: 'ledger-2' }],
  ['create_virtual_account', { name: 'a' }, { name: 'b' }],
  [
    'create_polygon_account',
    { ledgerId: 'ledger-1' },
    { ledgerId: 'ledger-2' },
  ],
  [
    'create_us_account',
    {
      type: 'individual',
      firstName: 'A',
      lastName: 'B',
      email: 'a@example.com',
      phone: '+10000000000',
      address: {
        streetLine1: '1',
        city: 'c',
        state: 's',
        postalCode: '1',
        country: 'US',
      },
      birthDate: '2000-01-01',
      taxIdentificationNumber: '1',
      govIdCountry: 'US',
      govIdImageFront: 'x',
      signedAgreementId: 'y',
    },
    { lastName: 'C' },
  ],
  ['create_breb_key', { keyType: 'BCODE', key: '001' }, { key: '002' }],
  [
    'add_spending_category',
    { cardUrn: CARD, categoryName: 'food' },
    { categoryName: 'ads' },
  ],
];

describe('every keyed tool', () => {
  it('is in the table below', () => {
    expect(TOOL_CALLS.map(([tool]) => tool).sort()).toEqual(
      [...KEYED_TOOLS].sort(),
    );
  });

  it.each(TOOL_CALLS)(
    '%s repeats the same writes, and refuses the key for anything else',
    async (tool, args, change) => {
      const calls = backend();
      const keyed = { ...args, idempotencyKey: 'operation-1' };
      await call(tool, keyed);
      // PATCHes set a card's metadata: repeating one changes nothing.
      const sent = () =>
        calls
          .filter(
            (c) =>
              (c.method === 'POST' || c.method === 'PUT') &&
              !/rate|resolve/.test(c.url),
          )
          .map((c) => ({
            url: c.url,
            body: c.body,
            key: c.headers.get('Idempotency-Key'),
          }));
      const first = sent();
      expect(first.length).toBeGreaterThan(0);
      expect(first.every((w) => w.key?.startsWith('operation-1'))).toBe(true);

      // A repeat sends nothing that was not sent before.
      await call(tool, keyed);
      for (const write of sent().slice(first.length)) {
        expect(first).toContainEqual(write);
      }

      const before = calls.length;
      const refused = await call(tool, { ...keyed, ...change });
      expect(refused.isError).toBe(true);
      expect(refused.text).toContain('already used');
      expect(calls.slice(before).filter((c) => c.method !== 'GET')).toEqual([]);
    },
  );

  it('two calls at once with one key send one quote', async () => {
    const calls = backend();
    const client = await start();
    await Promise.all(
      [1, 2].map(() =>
        client.callTool({ name: 'topup_via_pse', arguments: topup }),
      ),
    );
    const sigs = writes(calls, '/api/order').map((c) => c.body?.rate_sig);
    expect(sigs).toHaveLength(2);
    expect(new Set(sigs).size).toBe(1);
  });
});

describe('what is derived from a key and saved with it', () => {
  it.each([
    ['create_pse_order', pseOrder],
    ['create_bank_transfer_order', bankOrder],
    ['create_breb_order', brebOrder],
  ] as Array<[string, Record<string, unknown>]>)(
    '%s keeps the first quote when given a new one',
    async (tool, args) => {
      const calls = backend();
      failWrites('/api/order');
      const keyed = { ...args, idempotencyKey: 'operation-1' };
      await call(tool, keyed);
      await call(tool, {
        ...keyed,
        rateSig: 'quote-b',
        ...(args.resolutionId ? { resolutionId: 'res-b' } : {}),
      });
      const [first, second] = writes(calls, '/api/order');
      expect(second?.body).toEqual(first?.body);
    },
  );

  it('the same key and values under another tool are refused', async () => {
    const calls = backend();
    const args = { ledgerId: 'ledger-1', idempotencyKey: 'operation-1' };
    await call('create_raw_card', args);
    const before = calls.length;
    const refused = await call('create_polygon_account', args);
    expect(refused.isError).toBe(true);
    expect(refused.text).toContain('already used');
    expect(calls).toHaveLength(before);
  });

  it('a resource already created is read back, not created again', async () => {
    const calls = backend();
    const args = {
      keyType: 'BCODE',
      key: '001',
      idempotencyKey: 'operation-1',
    };
    await call('create_breb_key', args);
    await call('create_breb_key', args);
    expect(writes(calls, '/api/mediums/breb')).toHaveLength(1);
  });

  it.each([
    ['create_card', { fundFromUrn: ACC, fundAmount: '5' }],
    ['create_disposable_card', { sourceUrn: ACC, amount: '5' }],
    ['create_account', { fundFromUrn: ACC, fundAmount: '5' }],
    [
      'add_spending_category',
      {
        cardUrn: CARD,
        categoryName: 'food',
        fundFromUrn: ACC,
        fundAmount: '5',
      },
    ],
  ] as Array<[string, Record<string, unknown>]>)(
    '%s funds with the key <key>:fund',
    async (tool, args) => {
      const calls = backend();
      await call(tool, { ...args, idempotencyKey: 'operation-1' });
      expect(keys(calls, '/transfer')).toEqual(['operation-1:fund']);
    },
  );
});

describe('the longest key', () => {
  const KEY = 'k'.repeat(100);

  it.each([
    ['create_card', { fundFromUrn: ACC, fundAmount: '5' }, 'fund_card'],
    ['create_disposable_card', { sourceUrn: ACC, amount: '5' }, 'fund_card'],
    ['create_account', { fundFromUrn: ACC, fundAmount: '5' }, 'transfer'],
    [
      'add_spending_category',
      {
        cardUrn: CARD,
        categoryName: 'food',
        fundFromUrn: ACC,
        fundAmount: '5',
      },
      'transfer',
    ],
  ] as Array<[string, Record<string, unknown>, string]>)(
    'works in %s, and in the funding step it hands back',
    async (tool, args, next) => {
      const calls = backend();
      const answer = globalThis.fetch;
      let asked = false;
      // The funding needs an approval that has already expired.
      globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
        const response = await answer(url, init);
        if (asked || !String(url).endsWith('/transfer')) return response;
        asked = true;
        return approvalRequired(-1);
      }) as typeof fetch;

      const first = await call(tool, { ...args, idempotencyKey: KEY });
      const { fundingApproval } = JSON.parse(first.text);
      const checked = await call('check_approval', {
        approvalId: fundingApproval.approvalId,
      });
      const { nextStep } = JSON.parse(checked.text) as { nextStep: string };
      expect(nextStep).toContain(`Call ${next} with`);
      const handedBack = Object.fromEntries(
        [...nextStep.matchAll(/(\w+) "([^"]*)"/g)].map(([, name, value]) => [
          name,
          value,
        ]),
      );
      expect(handedBack.idempotencyKey).toBe(`${KEY}:fund`);

      const retry = await call(next, handedBack);
      expect(retry.isError).toBeFalsy();
      expect(keys(calls, '/transfer')).toEqual([`${KEY}:fund`, `${KEY}:fund`]);
    },
  );

  it('one character more is refused before anything is sent', async () => {
    const calls = backend();
    for (const [tool, args] of TOOL_CALLS) {
      const refused = await call(tool, { ...args, idempotencyKey: `${KEY}k` });
      expect([tool, refused.isError]).toEqual([tool, true]);
    }
    expect(calls).toHaveLength(0);
  });
});

const MINUTES = 60_000;

/** One run of `bloque mcp` whose clock the test sets. */
function clocked() {
  const clock = { now: 0 };
  const run = async (name: string, args: Record<string, unknown>) => {
    const client = await start(new OperationStore(dir, () => clock.now));
    const result = (await client.callTool({ name, arguments: args })) as {
      isError?: boolean;
      content: Array<{ text: string }>;
    };
    return { isError: result.isError, text: result.content[0]?.text ?? '' };
  };
  return { clock, run };
}

/** A write to `suffix` answers `status` instead, while `failing.on`. */
function failWrites(suffix: string, status = 502) {
  const failing = { on: true, status };
  const answer = globalThis.fetch;
  globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
    const response = await answer(url, init);
    const hit =
      failing.on &&
      (init?.method ?? 'GET') !== 'GET' &&
      new URL(String(url)).pathname.endsWith(suffix);
    return hit ? json(failing.status, { message: 'no' }) : response;
  }) as typeof fetch;
  return failing;
}

const toolCall = (tool: string) => {
  const found = TOOL_CALLS.find(([name]) => name === tool);
  return { ...found?.[1], idempotencyKey: 'operation-1' };
};

const ORDERS: Array<[string]> = [
  ['create_pse_order'],
  ['create_bank_transfer_order'],
  ['create_breb_order'],
  ['topup_via_pse'],
  ['cashout_to_bank'],
  ['send_to_breb_key'],
];

describe('an order', () => {
  it.each(ORDERS)(
    '%s is sent once, and a repeat gets the first result',
    async (tool) => {
      const calls = backend();
      const { clock, run } = clocked();
      const first = await run(tool, toolCall(tool));
      expect(first.isError).toBeFalsy();
      clock.now = 24 * 60 * MINUTES;
      const again = await run(tool, toolCall(tool));
      const summary = JSON.parse(again.text);
      expect(summary.order.id).toBe('ord-1');
      expect(summary.note).toContain('saved summary');
      expect(await run(tool, toolCall(tool))).toEqual(again);
      expect(writes(calls, '/api/order')).toHaveLength(1);
    },
  );

  it.each(ORDERS)(
    '%s with a lost answer is sent again within the window, and not after',
    async (tool) => {
      const calls = backend();
      failWrites('/api/order');
      const { clock, run } = clocked();
      await run(tool, toolCall(tool));
      clock.now = 49 * MINUTES;
      await run(tool, toolCall(tool));
      expect(writes(calls, '/api/order')).toHaveLength(2);
      clock.now = 51 * MINUTES;
      const late = await run(tool, toolCall(tool));
      expect(late.isError).toBe(true);
      expect(late.text).toContain('may exist');
      expect(writes(calls, '/api/order')).toHaveLength(2);
    },
  );
});

/** Each creation, and the request whose answer gets lost. */
const CREATIONS: Array<[string, string, string]> = [
  ['create_raw_card', '/api/mediums/card', 'list_cards'],
  ['create_virtual_account', '/api/mediums/virtual', 'list_accounts'],
  ['create_polygon_account', '/api/mediums/polygon', 'list_accounts'],
  ['create_us_account', '/api/mediums/us-account', 'list_accounts'],
  ['create_breb_key', '/api/mediums/breb', 'list_accounts'],
  ['create_card', '/api/mediums/card', 'list_cards'],
  ['create_disposable_card', '/api/mediums/card', 'list_cards'],
  ['create_account', '/api/mediums/polygon', 'list_accounts'],
  ['add_spending_category', '/api/mediums/virtual', 'list_accounts'],
];

describe('a creation with a lost answer', () => {
  it.each(CREATIONS)(
    '%s is sent again within the window, and not after',
    async (tool, url, list) => {
      const calls = backend();
      failWrites(url);
      const { clock, run } = clocked();
      await run(tool, toolCall(tool));
      clock.now = 49 * MINUTES;
      await run(tool, toolCall(tool));
      const sent = writes(calls, url).length;
      expect(sent).toBe(2);
      clock.now = 51 * MINUTES;
      const late = await run(tool, toolCall(tool));
      expect(late.isError).toBe(true);
      expect(late.text).toContain(list);
      expect(writes(calls, url)).toHaveLength(sent);
    },
  );

  it.each(CREATIONS)(
    '%s answering 409 to a repeat says to list first',
    async (tool, url, list) => {
      backend();
      const failing = failWrites(url);
      const { run } = clocked();
      await run(tool, toolCall(tool));
      failing.status = 409;
      const repeat = await run(tool, toolCall(tool));
      expect(repeat.text).toContain('may exist already');
      expect(repeat.text).toContain(list);
    },
  );
});

describe('a funding with a lost answer, after the window', () => {
  it.each([
    ['create_card', { fundFromUrn: ACC, fundAmount: '5' }, 'fund_card'],
    ['create_disposable_card', { sourceUrn: ACC, amount: '5' }, 'fund_card'],
    ['create_account', { fundFromUrn: ACC, fundAmount: '5' }, 'transfer'],
    [
      'add_spending_category',
      {
        cardUrn: CARD,
        categoryName: 'food',
        fundFromUrn: ACC,
        fundAmount: '5',
      },
      'transfer',
    ],
  ] as Array<[string, Record<string, unknown>, string]>)(
    '%s names what it created and how to fund it',
    async (tool, args, next) => {
      const calls = backend();
      failWrites('/transfer');
      const { clock, run } = clocked();
      const keyed = { ...args, idempotencyKey: 'operation-1' };
      await run(tool, keyed);
      clock.now = 51 * MINUTES;
      const late = await run(tool, keyed);
      expect(late.isError).toBe(true);
      const created =
        next === 'fund_card'
          ? 'did:bloque:account:card:new-'
          : 'did:bloque:account:virtual:new-';
      expect(late.text).toContain(created);
      expect(late.text).toContain(next);
      expect(late.text).toContain(`do not repeat ${tool}`);
      expect(writes(calls, '/transfer')).toHaveLength(1);
    },
  );
});

describe('a step that finished', () => {
  const patches = (calls: Call[]) => calls.filter((c) => c.method === 'PATCH');

  it.each([
    ['add_spending_category', { categories: ['food'] }],
    ['create_card', { allowedCategories: ['food'] }],
    ['create_disposable_card', { allowedCategories: ['food'] }],
  ] as Array<[string, Record<string, unknown>]>)(
    '%s does not set the card again on a repeat',
    async (tool, extra) => {
      const calls = backend();
      const { clock, run } = clocked();
      const args = { ...toolCall(tool), ...extra };
      await run(tool, args);
      expect(patches(calls)).toHaveLength(1);
      clock.now = 24 * 60 * MINUTES;
      const again = await run(tool, args);
      expect(again.isError).toBeFalsy();
      expect(patches(calls)).toHaveLength(1);
    },
  );
});

describe('the clock and two processes', () => {
  const request = { sourceUrn: ACC, destinationUrn: DEST, amount: '1' };
  const lost = () =>
    Promise.reject(new BloqueAPIError('gateway', { status: 502 }));

  it('a clock set back counts as a late repeat, beyond a minute', async () => {
    let now = 60 * MINUTES;
    const store = () => new OperationStore(dir, () => now);
    await expect(store().transfer('key-1', request, lost)).rejects.toThrow();
    now -= MINUTES;
    await expect(store().transfer('key-1', request, lost)).rejects.toThrow(
      'gateway',
    );
    now -= 1;
    await expect(store().transfer('key-1', request, lost)).rejects.toThrow(
      'was not sent again',
    );
  });

  it('a refusal does not delete a result another one saved', async () => {
    const store = () => new OperationStore(dir);
    let refuse = (_: Error) => {};
    const first = store().transfer(
      'key-1',
      request,
      () =>
        new Promise<string>((_, reject) => {
          refuse = reject;
        }),
    );
    await store().transfer('key-1', request, async () => 'done');
    refuse(new BloqueApprovalRequiredError('refused', { status: 428 }));
    await expect(first).rejects.toThrow('approve');
    expect(await store().transfer('key-1', request, async () => 'again')).toBe(
      'done',
    );
  });
});

describe('another login', () => {
  const as = async (scope: string, name: string) => {
    const store = new OperationStore(dir);
    store.scope = scope;
    const client = await start(store);
    return (await client.callTool({ name, arguments: toolCall(name) })) as {
      isError?: boolean;
      content: Array<{ text: string }>;
    };
  };

  it.each([
    ['create_pse_order'],
    ['topup_via_pse'],
    ['create_raw_card'],
    ['create_card'],
  ])('%s refuses a key used under another login', async (tool) => {
    const calls = backend();
    await as('sandbox:user-1', tool);
    const sent = calls.filter((c) => c.method !== 'GET').length;
    const refused = await as('sandbox:user-2', tool);
    expect(refused.isError).toBe(true);
    expect(refused.content[0]?.text).toContain('already used');
    expect(calls.filter((c) => c.method !== 'GET')).toHaveLength(sent);
  });

  it('is told apart both by the key and by what was sent', async () => {
    const mine = new OperationStore(dir);
    mine.scope = 'sandbox:user-1';
    const theirs = new OperationStore(dir);
    theirs.scope = 'sandbox:user-2';
    await mine.claim('key-1', 'tool', {});
    await expect(theirs.claim('key-1', 'tool', {})).rejects.toThrow(
      'already used',
    );
    await mine.transfer('key-2', {}, async () => 'mine');
    await expect(
      theirs.transfer('key-2', {}, async () => 'theirs'),
    ).rejects.toThrow('already used');
  });
});

describe('the description of a keyed tool', () => {
  it('states how long a lost answer can be retried', async () => {
    backend();
    const { tools } = await (await start()).listTools();
    for (const name of KEYED_TOOLS) {
      const tool = tools.find((t) => t.name === name);
      expect([name, tool?.description?.includes('50 minutes')]).toEqual([
        name,
        true,
      ]);
    }
  });
});

describe("a refusal of the SDK's own retry, after a try that was lost", () => {
  it.each(
    (
      [
        ['transfer', '/transfer'],
        ['topup_via_pse', '/api/order'],
        ['create_raw_card', '/api/mediums/card'],
      ] as const
    ).flatMap(([tool, url]) =>
      [400, 401, 403].map((status) => [tool, url, status] as const),
    ),
  )('%s keeps the key (%s then %d)', async (tool, url, status) => {
    const calls = backend();
    const answer = globalThis.fetch;
    let tries = 0;
    globalThis.fetch = (async (to: string | URL, init?: RequestInit) => {
      const response = await answer(to, init);
      const write = (init?.method ?? 'GET') !== 'GET';
      if (!write || !new URL(String(to)).pathname.endsWith(url)) {
        return response;
      }
      if (++tries === 1) throw new TypeError('fetch failed');
      return json(status, { message: 'no' });
    }) as typeof fetch;
    let now = 0;
    const run = async () => {
      const client = await start(new OperationStore(dir, () => now), {
        enabled: true,
        initialDelay: 1,
      });
      return client.callTool({ name: tool, arguments: toolCall(tool) });
    };
    await run();
    expect(writes(calls, url)).toHaveLength(2);
    now = 24 * 60 * MINUTES;
    const late = await run();
    expect(late.isError).toBe(true);
    expect(writes(calls, url)).toHaveLength(2);
  });
});

/** Every made-up personal value below starts like this. */
const PRIVATE = 'zzprivate';

/** The backend, answering with personal data where an answer can carry it. */
function personal() {
  const calls = backend();
  const answer = globalThis.fetch;
  globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
    const response = await answer(url, init);
    const { pathname } = new URL(String(url));
    if (pathname === '/api/order') {
      return json(200, {
        result: {
          order: {
            id: 'ord-1',
            status: 'pending',
            from_amount: '10',
            to_amount: '20',
            taker: `${PRIVATE}-taker`,
            metadata: { name: `${PRIVATE} name` },
            webhook_url: `https://example.com/${PRIVATE}`,
          },
          execution: {
            node_id: `${PRIVATE}-node`,
            result: {
              status: 'paused',
              name: `${PRIVATE}-step`,
              callback_token: `${PRIVATE}-token`,
              how: { type: 'REDIRECT', url: 'https://example.com/pay/1' },
            },
          },
        },
        req_id: 'r',
      });
    }
    if (pathname.endsWith('/resolve-key')) {
      return json(200, {
        result: {
          resolutionId: 'res-1',
          owner: { name: `${PRIVATE} recipient`, id: `${PRIVATE}-id` },
          participant: { name: `${PRIVATE} bank` },
          account: { number: `${PRIVATE}-number` },
        },
      });
    }
    return response;
  }) as typeof fetch;
  return calls;
}

const saved = () => {
  const folder = path.join(dir, 'operations');
  return fs
    .readdirSync(folder)
    .map((name) => fs.readFileSync(path.join(folder, name), 'utf-8'))
    .join('\n');
};

const person = {
  customerEmail: `${PRIVATE}@example.com`,
  userLegalId: `${PRIVATE}-legal`,
  fullName: `${PRIVATE} owner`,
  phoneNumber: `${PRIVATE}-phone`,
  webhookUrl: `https://example.com/${PRIVATE}-hook`,
};
const holder = {
  bankAccountNumber: `${PRIVATE}-account`,
  bankAccountHolderName: `${PRIVATE} holder`,
};

describe('what is saved on disk', () => {
  it.each([
    ['create_pse_order', { ...pseOrder, ...person }],
    ['create_bank_transfer_order', { ...bankOrder, ...holder }],
    [
      'create_breb_order',
      {
        ...brebOrder,
        keyValue: `${PRIVATE}-key`,
        metadata: { note: `${PRIVATE} note` },
      },
    ],
    ['topup_via_pse', { ...topup, ...person }],
    [
      'cashout_to_bank',
      {
        ...holder,
        bankAccountType: 'savings',
        sourceAccountUrn: ACC,
        amount: '10',
        bankName: 'bancolombia',
        idType: 'CC',
        idNumber: `${PRIVATE}-legal`,
      },
    ],
    [
      'send_to_breb_key',
      { sourceAccountUrn: ACC, amount: '10', key: `${PRIVATE}-key` },
    ],
  ] as Array<[string, Record<string, unknown>]>)(
    '%s keeps a summary with no personal data',
    async (tool, args) => {
      personal();
      const keyed = { ...args, idempotencyKey: 'operation-1' };
      const first = await call(tool, keyed);
      expect(first.isError).toBeFalsy();
      expect(saved()).not.toContain(PRIVATE);
      const again = await call(tool, keyed);
      expect(again.text).not.toContain(PRIVATE);
      const summary = JSON.parse(again.text);
      expect(summary.order).toEqual({
        id: 'ord-1',
        status: 'pending',
        fromAmount: '10',
        toAmount: '20',
      });
      // The link is kept by every tool whose first answer carried it.
      const link = 'https://example.com/pay/1';
      expect(summary.checkoutUrl).toBe(
        first.text.includes(link) ? link : undefined,
      );
      if (tool.includes('pse')) expect(summary.checkoutUrl).toBe(link);
      expect(summary.note).toContain('saved summary');
      expect(first.text).not.toContain('saved summary');
    },
  );

  it('the first answer of an order still has everything', async () => {
    personal();
    const first = await call('create_pse_order', toolCall('create_pse_order'));
    expect(first.text).toContain(`${PRIVATE}-taker`);
  });

  it('a transfer and a batch keep nothing of what was asked', async () => {
    personal();
    const metadata = { note: `${PRIVATE} note` };
    await call('transfer', { ...transfer, metadata });
    await call('batch_transfer', {
      ...toolCall('batch_transfer'),
      metadata,
      webhookUrl: `https://example.com/${PRIVATE}`,
    });
    expect(saved()).not.toContain(PRIVATE);
  });
});

describe('a card funded on creation', () => {
  const restricted = { allowedCategories: ['food'] };
  const funded = [
    ['create_card', { fundFromUrn: ACC, fundAmount: '5', ...restricted }],
    ['create_disposable_card', { sourceUrn: ACC, amount: '5', ...restricted }],
  ] as Array<[string, Record<string, unknown>]>;

  it.each(funded)('%s sets the card before funding it', async (tool, args) => {
    const calls = backend();
    await call(tool, { ...args, idempotencyKey: 'operation-1' });
    const order = calls
      .filter((c) => c.method === 'PATCH' || c.url.endsWith('/transfer'))
      .map((c) => (c.method === 'PATCH' ? 'settings' : 'funding'));
    expect(order).toEqual(['settings', 'funding']);
  });

  it.each(funded)(
    '%s does not fund when the settings got no answer',
    async (tool, args) => {
      const calls = backend();
      failPatches();
      await call(tool, { ...args, idempotencyKey: 'operation-1' });
      expect(writes(calls, '/transfer')).toHaveLength(0);
    },
  );
});

/** Every card setting answers 502. */
function failPatches() {
  const answer = globalThis.fetch;
  globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
    const response = await answer(url, init);
    return init?.method === 'PATCH' ? json(502, { message: 'no' }) : response;
  }) as typeof fetch;
}

describe('card settings with a lost answer', () => {
  it.each([
    [
      'create_card',
      { allowedCategories: ['food'] },
      'did:bloque:account:card:new-',
    ],
    [
      'create_disposable_card',
      { allowedCategories: ['food'] },
      'did:bloque:account:card:new-',
    ],
    [
      'add_spending_category',
      { categories: ['food'] },
      'did:bloque:account:virtual:new-',
    ],
  ] as Array<[string, Record<string, unknown>, string]>)(
    '%s sends them again within the window, and not after',
    async (tool, extra, created) => {
      const calls = backend();
      failPatches();
      const patches = () => calls.filter((c) => c.method === 'PATCH').length;
      const { clock, run } = clocked();
      const args = { ...toolCall(tool), ...extra };
      await run(tool, args);
      clock.now = 49 * MINUTES;
      await run(tool, args);
      expect(patches()).toBe(2);
      clock.now = 51 * MINUTES;
      const late = await run(tool, args);
      expect(late.isError).toBe(true);
      expect(late.text).toContain('get_account');
      expect(late.text).toContain(created);
      expect(late.text).toContain(`do not repeat ${tool}`);
      expect(late.text).not.toContain('send it with a new idempotencyKey');
      expect(patches()).toBe(2);
    },
  );
});

describe('an order that may exist', () => {
  it.each(ORDERS)('%s does not invite a new key', async (tool) => {
    backend();
    const failing = failWrites('/api/order');
    const { clock, run } = clocked();
    await run(tool, toolCall(tool));
    failing.status = 409;
    const conflict = await run(tool, toolCall(tool));
    clock.now = 51 * MINUTES;
    const late = await run(tool, toolCall(tool));
    for (const { text } of [conflict, late]) {
      expect(text).toContain('may exist');
      expect(text).toContain('list_orders');
      expect(text).toContain("account's owner");
      expect(text).toContain('never pay two checkout links');
      expect(text).toContain('pending balance');
      expect(text).not.toContain('new idempotencyKey');
    }
  });

  it('list_orders reads the orders, without the personal fields', async () => {
    backend();
    const answer = globalThis.fetch;
    globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
      const response = await answer(url, init);
      return new URL(String(url)).pathname.startsWith('/api/order/taker/')
        ? json(200, {
            orders: [
              {
                id: 'ord-9',
                status: 'pending',
                from_amount: '10',
                taker: `${PRIVATE}-taker`,
                metadata: { name: PRIVATE },
              },
            ],
          })
        : response;
    }) as typeof fetch;
    const { text } = await call('list_orders', {});
    expect(JSON.parse(text)).toEqual([
      { id: 'ord-9', status: 'pending', fromAmount: '10' },
    ]);
  });
});

/** Requests that answer `status` instead, while `failing.on`. */
function failWhen(
  status: number,
  matches: (method: string, url: URL) => boolean,
) {
  const failing = { on: true };
  const answer = globalThis.fetch;
  globalThis.fetch = (async (to: string | URL, init?: RequestInit) => {
    const response = await answer(to, init);
    return failing.on && matches(init?.method ?? 'GET', new URL(String(to)))
      ? json(status, { message: 'no' })
      : response;
  }) as typeof fetch;
  return failing;
}

const NEW_CARD = 'did:bloque:account:card:new-';
const NEW_ACCOUNT = 'did:bloque:account:virtual:new-';

const write = (suffix: string) => (method: string, url: URL) =>
  method !== 'GET' && url.pathname.endsWith(suffix);
const STEP_FAILS = {
  polygon: write('/api/mediums/polygon'),
  card: write('/api/mediums/card'),
  activation: (method: string, url: URL) =>
    method === 'GET' &&
    decodeURIComponent(url.pathname).startsWith(`/api/accounts/${NEW_CARD}`),
  settings: (method: string) => method === 'PATCH',
  funding: write('/transfer'),
};

const WORKFLOWS = {
  create_card: {
    args: {
      fundFromUrn: ACC,
      fundAmount: '5',
      allowedCategories: ['food'],
    },
    steps: ['polygon', 'card', 'activation', 'settings', 'funding'],
  },
  create_disposable_card: {
    args: { sourceUrn: ACC, amount: '5', allowedCategories: ['food'] },
    steps: ['polygon', 'card', 'activation', 'settings', 'funding'],
  },
  create_account: {
    args: { fundFromUrn: ACC, fundAmount: '5' },
    steps: ['polygon', 'funding'],
  },
  add_spending_category: {
    args: {
      cardUrn: CARD,
      categoryName: 'food',
      categories: ['food'],
      fundFromUrn: ACC,
      fundAmount: '5',
    },
    steps: ['polygon', 'settings', 'funding'],
  },
} as const;

describe('an error after something was created', () => {
  it.each(
    Object.entries(WORKFLOWS).flatMap(([tool, { args, steps }]) =>
      steps.flatMap((step) =>
        [400, 502].map((status) => [tool, step, status, args] as const),
      ),
    ),
  )('%s, %s step, %d: says what exists', async (tool, step, status, args) => {
    backend();
    failWhen(status, STEP_FAILS[step]);
    const { clock, run } = clocked();
    const keyed = { ...args, idempotencyKey: 'operation-1' };
    const first = await run(tool, keyed);
    clock.now = 51 * MINUTES;
    const late = await run(tool, keyed);
    for (const { isError, text } of [first, late]) {
      expect(isError).toBe(true);
      // The card once it exists; until then, the account.
      const card =
        tool.endsWith('card') && step !== 'polygon' && step !== 'card';
      expect(text).toContain(card ? NEW_CARD : NEW_ACCOUNT);
      expect(text).toContain(`The ${step} step failed`);
      expect(text).toContain(`do not repeat ${tool} with a new idempotencyKey`);
      expect(text).toContain('the same idempotencyKey');
      expect(text).not.toContain('send it with a new idempotencyKey');
      if (step === 'funding') expect(text).toContain('operation-1:fund');
    }
  });

  it.each(
    ['create_card', 'create_disposable_card'].flatMap((tool) =>
      ['virtual', 'polygon'].map((medium) => [tool, medium] as const),
    ),
  )(
    '%s names the card when a repeat cannot read the %s account',
    async (tool, medium) => {
      backend();
      const failing = failWhen(
        502,
        (method, url) =>
          method === 'GET' &&
          decodeURIComponent(url.pathname).startsWith(
            `/api/accounts/did:bloque:account:${medium}:new-`,
          ),
      );
      failing.on = false;
      const { run } = clocked();
      const args = {
        ...WORKFLOWS[tool as 'create_card'].args,
        idempotencyKey: 'operation-1',
      };
      await run(tool, args);
      failing.on = true;
      const again = await run(tool, args);
      expect(again.isError).toBe(true);
      expect(again.text).toContain(NEW_CARD);
      expect(again.text).toContain(`do not repeat ${tool} with a new`);
      expect(again.text).not.toContain('create_raw_card');
    },
  );

  it('create_card names the card when a repeat cannot read the given account', async () => {
    backend();
    const failing = failWhen(
      502,
      (method, url) =>
        method === 'GET' &&
        decodeURIComponent(url.pathname) === `/api/accounts/${ACC}`,
    );
    failing.on = false;
    const { run } = clocked();
    const args = { accountUrn: ACC, idempotencyKey: 'operation-1' };
    await run('create_card', args);
    failing.on = true;
    const again = await run('create_card', args);
    expect(again.text).toContain(NEW_CARD);
    expect(again.text).toContain('do not repeat create_card with a new');
  });

  it('a card whose activation failed is not created again', async () => {
    const calls = backend();
    const failing = failWhen(502, STEP_FAILS.activation);
    const { clock, run } = clocked();
    const args = { idempotencyKey: 'operation-1' };
    await run('create_card', args);
    failing.on = false;
    clock.now = 24 * 60 * MINUTES;
    const again = await run('create_card', args);
    expect(again.isError).toBeFalsy();
    expect(writes(calls, '/api/mediums/card')).toHaveLength(1);
  });
});

describe('list_orders with many orders', () => {
  it('shows the 50 newest, and says how many were left out', async () => {
    backend();
    const answer = globalThis.fetch;
    const day = (n: number) => new Date(Date.UTC(2026, 0, 1 + n)).toISOString();
    // 59 dated, out of order, and one without a date.
    const orders = [
      { id: 'undated' },
      ...Array.from({ length: 59 }, (_, i) => {
        const n = (i * 7) % 59;
        return { id: `ord-${n}`, created_at: day(n) };
      }),
    ];
    let listed = orders;
    globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
      const response = await answer(url, init);
      return new URL(String(url)).pathname.startsWith('/api/order/taker/')
        ? json(200, { orders: listed })
        : response;
    }) as typeof fetch;
    const read = async () => {
      const client = await start();
      const result = (await client.callTool({
        name: 'list_orders',
        arguments: {},
      })) as { content: Array<{ text: string }> };
      return result.content.map((c) => c.text);
    };
    const [list, left] = await read();
    const ids = (JSON.parse(list as string) as Array<{ id: string }>).map(
      (o) => o.id,
    );
    expect(ids).toEqual(Array.from({ length: 50 }, (_, i) => `ord-${58 - i}`));
    expect(left).toContain('10 more orders');

    listed = orders.slice(0, 3);
    const [few, nothing] = await read();
    expect(
      (JSON.parse(few as string) as Array<{ id: string }>).map((o) => o.id),
    ).toEqual(['ord-7', 'ord-0', 'undated']);
    expect(nothing).toBeUndefined();
  });
});

const POCKET_1 = 'did:bloque:account:virtual:pocket-1';
const POCKET_2 = 'did:bloque:account:virtual:pocket-2';

/**
 * The backend, where cards report `card.status` (the last one stays) and the
 * list of pockets is `card.pockets`, or else the pockets made so far.
 */
function cardBackend() {
  const calls = backend();
  const card = {
    status: ['active'],
    pockets: undefined as string[] | undefined,
  };
  const made: string[] = [];
  const answer = globalThis.fetch;
  globalThis.fetch = (async (to: string | URL, init?: RequestInit) => {
    const response = await answer(to, init);
    const url = new URL(String(to));
    const route = decodeURIComponent(url.pathname);
    const method = init?.method ?? 'GET';
    if (method === 'POST' && route === '/api/mediums/virtual') {
      const body = (await response.clone().json()) as {
        result: { account: { urn: string } };
      };
      made.push(body.result.account.urn);
    }
    if (method !== 'GET') return response;
    if (route === '/api/accounts' && !url.searchParams.get('urn')) {
      return json(200, {
        accounts: (card.pockets ?? made).map((urn) => ({
          urn,
          medium: 'virtual',
          ledger_account_id: 'ledger-1',
          status: 'active',
          details: {},
        })),
      });
    }
    if (route.startsWith('/api/accounts/did:bloque:account:card:')) {
      const body = (await response.json()) as {
        account: { status: string };
      };
      const status =
        card.status.length > 1 ? card.status.shift() : card.status[0];
      body.account.status = status as string;
      return json(200, body);
    }
    return response;
  }) as typeof fetch;
  return { calls, card };
}

const FUNDED_CARDS = [
  ['create_card', { fundFromUrn: ACC, fundAmount: '5' }],
  ['create_disposable_card', { sourceUrn: ACC, amount: '5' }],
] as Array<[string, Record<string, unknown>]>;

const NOT_ACTIVE = ['frozen', 'disabled', 'deleted'];

const sends = (calls: Call[]) => writes(calls, '/transfer').length;

describe('a card that is not active', () => {
  it.each(
    FUNDED_CARDS.flatMap(([tool, args]) =>
      NOT_ACTIVE.map((status) => [tool, status, args] as const),
    ),
  )(
    '%s repeated after its card is %s returns it and sends nothing',
    async (tool, status, args) => {
      const { calls, card } = cardBackend();
      const { clock, run } = clocked();
      const keyed = {
        ...args,
        allowedCategories: ['food'],
        idempotencyKey: 'operation-1',
      };
      await run(tool, keyed);
      expect(sends(calls)).toBe(1);
      const sent = calls.filter((c) => c.method !== 'GET').length;
      card.status = [status];
      clock.now = 24 * 60 * MINUTES;
      const again = await run(tool, keyed);
      expect(again.isError).toBeFalsy();
      const result = JSON.parse(again.text);
      expect(result.card.status).toBe(status);
      expect(result.funded).toBe(true);
      expect(calls.filter((c) => c.method !== 'GET')).toHaveLength(sent);
    },
  );

  it.each(
    FUNDED_CARDS.flatMap(([tool, args]) =>
      NOT_ACTIVE.map((status) => [tool, status, args] as const),
    ),
  )(
    '%s does not fund a card that is %s on its first run',
    async (tool, status, args) => {
      const { calls, card } = cardBackend();
      card.status = [status];
      const { text, isError } = await call(tool, {
        ...args,
        idempotencyKey: 'operation-1',
      });
      expect(isError).toBeFalsy();
      const result = JSON.parse(text);
      expect(result.funded).toBe(false);
      expect(result.notFunded).toContain(status);
      expect(sends(calls)).toBe(0);
    },
  );

  it.each(FUNDED_CARDS)(
    '%s waits while the card is being created, then funds it',
    async (tool, args) => {
      const { calls, card } = cardBackend();
      card.status = ['creation_in_progress', 'active'];
      const { text } = await call(tool, {
        ...args,
        idempotencyKey: 'operation-1',
      });
      expect(JSON.parse(text).funded).toBe(true);
      expect(sends(calls)).toBe(1);
    },
  );

  it('does not say "not funded" when an earlier send got no answer', async () => {
    const { calls, card } = cardBackend();
    const failing = failWhen(502, STEP_FAILS.funding);
    const { run } = clocked();
    const args = {
      sourceUrn: ACC,
      amount: '5',
      idempotencyKey: 'operation-1',
    };
    await run('create_disposable_card', args);
    failing.on = false;
    card.status = ['frozen'];
    const again = await run('create_disposable_card', args);
    expect(JSON.parse(again.text).notFunded).toContain(
      'list_account_movements',
    );
    expect(handFunding(again.text, 'fund_card').idempotencyKey).toBe(
      'operation-1:fund',
    );
    expect(sends(calls)).toBe(1);
  });

  it.each(FUNDED_CARDS)(
    '%s says repeating will not help when the card could not be created',
    async (tool, args) => {
      const { calls, card } = cardBackend();
      card.status = ['creation_failed'];
      const { text, isError } = await call(tool, {
        ...args,
        idempotencyKey: 'operation-1',
      });
      expect(isError).toBe(true);
      expect(text).toContain(NEW_CARD);
      expect(text).toContain('could not be created');
      expect(text).toContain('will not help');
      expect(text).not.toContain('Repeat this call');
      expect(sends(calls)).toBe(0);
    },
  );
});

/** The tool call an advice names: `tool (name "value", ...)`. */
function advised(text: string, tool: 'fund_card' | 'transfer') {
  const message = JSON.parse(text).message ?? text;
  const found = message.match(new RegExp(`${tool} \\(([^)]*)\\)`));
  return Object.fromEntries(
    [...(found?.[1] ?? '').matchAll(/(\w+) "([^"]*)"/g)].map(
      ([, name, value]) => [name, value],
    ),
  );
}

describe('funding a card by hand, as advised', () => {
  it.each(
    FUNDED_CARDS.flatMap(([tool, args]) =>
      (['activation', 'settings'] as const).map(
        (step) => [tool, step, args] as const,
      ),
    ),
  )(
    '%s after the %s step, then repeated, sends once',
    async (tool, step, args) => {
      const { calls } = cardBackend();
      const failing = failWhen(502, STEP_FAILS[step]);
      const { run } = clocked();
      const keyed = {
        ...args,
        allowedCategories: ['food'],
        idempotencyKey: 'operation-1',
      };
      const first = await run(tool, keyed);
      failing.on = false;
      const by = advised(first.text, 'fund_card');
      expect(by.idempotencyKey).toBe('operation-1:fund');
      const hand = await run('fund_card', {
        ...by,
        sourceUrn: ACC,
        amount: '5',
      });
      expect(hand.isError).toBeFalsy();
      const again = await run(tool, keyed);
      expect(JSON.parse(again.text).funded).toBe(true);
      expect(sends(calls)).toBe(1);
    },
  );

  it('on a given account, a lost funding says to send it to that pocket', async () => {
    const { card } = cardBackend();
    card.pockets = [POCKET_1, POCKET_2];
    failWhen(502, STEP_FAILS.funding);
    const { text } = await call('create_card', {
      accountUrn: POCKET_2,
      fundFromUrn: ACC,
      fundAmount: '5',
      idempotencyKey: 'operation-1',
    });
    expect(advised(text, 'transfer')).toEqual({
      destinationUrn: POCKET_2,
      idempotencyKey: 'operation-1:fund',
    });
  });

  it.each(['activation', 'settings'] as const)(
    'on a given account, after the %s step, funds that pocket',
    async (step) => {
      const { calls, card } = cardBackend();
      card.pockets = [POCKET_1, POCKET_2];
      const failing = failWhen(502, STEP_FAILS[step]);
      const { run } = clocked();
      const args = {
        accountUrn: POCKET_2,
        fundFromUrn: ACC,
        fundAmount: '5',
        allowedCategories: ['food'],
        idempotencyKey: 'operation-1',
      };
      const first = await run('create_card', args);
      failing.on = false;
      const by = advised(first.text, 'transfer');
      expect(by).toEqual({
        destinationUrn: POCKET_2,
        idempotencyKey: 'operation-1:fund',
      });
      await run('transfer', { ...by, sourceUrn: ACC, amount: '5' });
      await run('create_card', args);
      expect(writes(calls, '/transfer').map((c) => c.url)).toEqual([
        `/api/accounts/${ACC}/transfer`,
      ]);
      expect(writes(calls, '/transfer')[0]?.body).toMatchObject({
        destination_account_urn: POCKET_2,
      });
    },
  );

  it('an expired approval on a given account hands back a transfer to it', async () => {
    const { calls, card } = cardBackend();
    card.pockets = [POCKET_1, POCKET_2];
    const answer = globalThis.fetch;
    let asked = false;
    globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
      const response = await answer(url, init);
      if (asked || !String(url).endsWith('/transfer')) return response;
      asked = true;
      return approvalRequired(-1);
    }) as typeof fetch;
    const first = await call('create_card', {
      accountUrn: POCKET_2,
      fundFromUrn: ACC,
      fundAmount: '5',
      idempotencyKey: 'operation-1',
    });
    const { fundingApproval } = JSON.parse(first.text);
    const checked = await call('check_approval', {
      approvalId: fundingApproval.approvalId,
    });
    const { nextStep } = JSON.parse(checked.text);
    expect(nextStep).toContain('Call transfer with');
    expect(nextStep).toContain(`destinationUrn "${POCKET_2}"`);
    expect(sends(calls)).toBe(1);
  });
});

describe('after a failed card step', () => {
  it.each(FUNDED_CARDS)(
    '%s offers no other way to create a card',
    async (tool, args) => {
      backend();
      const failing = failWhen(502, STEP_FAILS.card);
      const { run } = clocked();
      const keyed = { ...args, idempotencyKey: 'operation-1' };
      const first = await run(tool, keyed);
      failing.on = false;
      // The same on a repeat that fails before it gets to the card again.
      failWhen(
        502,
        (method, url) =>
          method === 'GET' &&
          decodeURIComponent(url.pathname).includes(':polygon:new-'),
      );
      const again = await run(tool, keyed);
      for (const { isError, text } of [first, again]) {
        expect(isError).toBe(true);
        expect(text).not.toContain('create_raw_card');
      }
      expect(first.text).toContain('list_cards');
    },
  );
});

/** What the \`notFunded\` answer says to call to fund by hand. */
const handFunding = (text: string, tool: 'fund_card' | 'transfer') =>
  advised(JSON.stringify({ message: JSON.parse(text).notFunded }), tool);

describe('a card that was not funded for its status', () => {
  it.each([
    ...FUNDED_CARDS.map(
      ([tool, args]) => [tool, args, 'fund_card' as const] as const,
    ),
    [
      'create_card',
      { accountUrn: POCKET_2, fundFromUrn: ACC, fundAmount: '5' },
      'transfer' as const,
    ] as const,
  ])(
    '%s, funded by hand as it says and repeated a day later, sends once',
    async (tool, args, by) => {
      const { calls, card } = cardBackend();
      if (by === 'transfer') card.pockets = [POCKET_1, POCKET_2];
      card.status = ['frozen'];
      const { clock, run } = clocked();
      const keyed = { ...args, idempotencyKey: 'operation-1' };
      const first = await run(tool, keyed);
      const how = handFunding(first.text, by);
      expect(how.idempotencyKey).toBe('operation-1:fund');
      expect(sends(calls)).toBe(0);
      card.status = ['active'];
      const hand = await run(by, { ...how, sourceUrn: ACC, amount: '5' });
      expect(hand.isError).toBeFalsy();
      clock.now = 24 * 60 * MINUTES;
      const again = await run(tool, keyed);
      expect(JSON.parse(again.text).funded).toBe(true);
      expect(sends(calls)).toBe(1);
    },
  );

  /** A funding that asks for approval, then a repeat on a frozen card. */
  async function frozenWhileAsking(
    tool: string,
    args: Record<string, unknown>,
    expiresInMs: number,
    lostFirst = false,
    approved?: 'and lost',
  ) {
    const { calls, card } = cardBackend();
    const answer = globalThis.fetch;
    let asked = false;
    globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
      const response = await answer(url, init);
      const route = String(url);
      if (route.includes('operation-approvals')) return approvalReady();
      if (!route.endsWith('/transfer')) return response;
      if (asked) {
        if (approved) throw new TypeError('connection lost');
        return response;
      }
      if (lostFirst) {
        lostFirst = false;
        throw new TypeError('connection lost');
      }
      asked = true;
      return approvalRequired(expiresInMs);
    }) as typeof fetch;
    // One process: the same store across both calls.
    const client = await start();
    const keyed = { ...args, idempotencyKey: 'operation-1' };
    const run = async () => {
      const result = (await client.callTool({
        name: tool,
        arguments: keyed,
      })) as { content: Array<{ text: string }> };
      return JSON.parse(result.content[0]?.text ?? '');
    };
    // With a lost reply first, the approval is asked for by the repeat.
    if (lostFirst) await run().catch(() => {});
    const first = await run();
    card.status = ['frozen'];
    if (approved) {
      await client.callTool({
        name: 'check_approval',
        arguments: { approvalId: first.fundingApproval.approvalId },
      });
    }
    return { calls, first, again: await run() };
  }

  it.each(FUNDED_CARDS)(
    '%s says an open approval can still send the money',
    async (tool, args) => {
      const { calls, first, again } = await frozenWhileAsking(
        tool,
        args,
        60_000,
      );
      expect(again.notFunded).toContain('still open');
      expect(again.notFunded).toContain('can still send the money');
      expect(again.notFunded).not.toContain('not funded');
      expect(again.notFunded).toContain('operation-1:fund');
      expect(sends(calls)).toBe(1);
      // And it can: approving it sends.
      await call('check_approval', {
        approvalId: first.fundingApproval.approvalId,
      });
      expect(sends(calls)).toBe(2);
    },
  );

  it.each(FUNDED_CARDS)(
    '%s says the approval is open also after a send with no answer',
    async (tool, args) => {
      const { again } = await frozenWhileAsking(tool, args, 60_000, true);
      expect(again.notFunded).toContain('still open');
    },
  );

  it.each(FUNDED_CARDS)(
    '%s no longer says open once the approved send was made',
    async (tool, args) => {
      const { again } = await frozenWhileAsking(
        tool,
        args,
        60_000,
        false,
        'and lost',
      );
      expect(again.notFunded).toContain('is not known');
      expect(again.notFunded).not.toContain('still open');
    },
  );

  it.each(FUNDED_CARDS)(
    '%s says not funded once the approval has expired',
    async (tool, args) => {
      const { again } = await frozenWhileAsking(tool, args, -1);
      expect(again.notFunded).toContain('was not funded');
    },
  );
});
