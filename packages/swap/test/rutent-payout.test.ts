import { afterEach, describe, expect, it, mock } from 'bun:test';
import {
  BloqueApprovalRequiredError,
  BloqueConfigError,
  HttpClient,
} from '@bloque/sdk-core';
import { RutentPayoutClient } from '../src/rutent-payout/payout-client';

const RESERVE = `0x${'ab'.repeat(32)}`;
const PARAMS = {
  orderId: 'ord_01JFAKEORDER0000000001',
  accountUrn: 'did:bloque:account:virtual:acc-1',
  amount: '2000000',
  destination: RESERVE,
};
const VIEW = {
  order_id: PARAMS.orderId,
  withdrawal_op: 'did:aledgent:op:OP1',
  account_urn: PARAMS.accountUrn,
  amount: '2000000',
  asset: 'BUSDC/6',
  destination: RESERVE,
  attach_by: '2026-12-12T06:15:00.000Z',
  status: 'created',
};

const originalFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = originalFetch;
});

function client(urn = 'did:bloque:test:holder') {
  const http = new HttpClient({
    origin: 'test-origin',
    auth: { type: 'originKey', originKey: 'sk_dev_origin' },
    mode: 'sandbox',
    retry: { enabled: false },
  });
  http.setAccessToken('test_access_token');
  if (urn) http.setUrn(urn);
  return new RutentPayoutClient(http);
}

type Call = { url: string; body: unknown; headers: Record<string, string> };
function mockFetch(responses: Array<[number, unknown]>) {
  const calls: Call[] = [];
  globalThis.fetch = mock((url: string | URL | Request, init?: RequestInit) => {
    calls.push({
      url: String(url),
      body: JSON.parse(String(init?.body)),
      headers: Object.fromEntries(
        new Headers(init?.headers as HeadersInit).entries(),
      ),
    });
    const [status, body] =
      responses[Math.min(calls.length, responses.length) - 1];
    return Promise.resolve(
      new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
  }) as unknown as typeof fetch;
  return calls;
}

describe('RutentPayoutClient.createPayout', () => {
  it('posts the order, account, amount and reserve, and maps the held withdrawal', async () => {
    const calls = mockFetch([[201, VIEW]]);
    const out = await client().createPayout(PARAMS);
    expect(calls[0].url).toContain('/api/swap/rutent/payouts');
    expect(calls[0].body).toEqual({
      order_id: PARAMS.orderId,
      account_urn: PARAMS.accountUrn,
      amount: '2000000',
      destination: RESERVE,
    });
    expect(out.withdrawalOp).toBe('did:aledgent:op:OP1');
    expect(out.status).toBe('created');
    expect(out.attachBy).toBe(VIEW.attach_by);
  });

  it('a 428 surfaces as the approval error with its link; the repeat carries the approval header', async () => {
    const calls = mockFetch([
      [
        428,
        {
          code: 'E_APPROVAL_REQUIRED',
          message: 'E_APPROVAL_REQUIRED',
          extra_details: {
            approval_url: 'https://approve.test/#t',
            approval_token: 't',
            expires_at: Date.now() + 60_000,
          },
        },
      ],
      [201, VIEW],
    ]);
    const c = client();
    const e = await c.createPayout(PARAMS).catch((x) => x);
    expect(e).toBeInstanceOf(BloqueApprovalRequiredError);
    expect((e as BloqueApprovalRequiredError).approvalUrl).toBe(
      'https://approve.test/#t',
    );
    expect(calls[0].headers['x-bloque-operation-approval']).toBeUndefined();
    const out = await c.createPayout(PARAMS, { approval: 'APPROVED' });
    expect(calls[1].headers['x-bloque-operation-approval']).toBe('APPROVED');
    expect(out.status).toBe('created');
  });

  it('refuses a malformed reserve, amount or order id before sending', async () => {
    const calls = mockFetch([[201, VIEW]]);
    const c = client();
    for (const bad of [
      { destination: `0x${'ab'.repeat(31)}` },
      { destination: '5GrwvaEF5zXb26Fz9rcQpDWS57CtERHpNehXCPcNoHGKutQY' },
      { amount: '0' },
      { amount: '1.5' },
      { orderId: 'has space' },
      { accountUrn: 'acc-1' },
    ]) {
      await expect(
        c.createPayout({ ...PARAMS, ...bad }),
      ).rejects.toBeInstanceOf(BloqueConfigError);
    }
    expect(calls).toHaveLength(0);
  });

  it('refuses a response for another order, amount or destination', async () => {
    for (const over of [
      { order_id: 'ord_other' },
      { amount: '1' },
      { destination: `0x${'cd'.repeat(32)}` },
    ]) {
      mockFetch([[201, { ...VIEW, ...over }]]);
      await expect(client().createPayout(PARAMS)).rejects.toBeInstanceOf(
        BloqueConfigError,
      );
    }
  });

  it('needs a session', async () => {
    mockFetch([[201, VIEW]]);
    await expect(client('').createPayout(PARAMS)).rejects.toBeInstanceOf(
      BloqueConfigError,
    );
  });
});
