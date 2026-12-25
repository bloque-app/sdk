import { afterEach, describe, expect, it, mock } from 'bun:test';
import {
  BloqueApprovalRequiredError,
  BloqueConfigError,
  HttpClient,
} from '@bloque/sdk-core';
import { RutentPayoutClient } from '../src/rutent-payout/payout-client';

const RESERVE = `0x${'ab'.repeat(32)}`;
const REF = '3f0c6b1e-8a2d-4c5e-9b7f-1a2b3c4d5e6f';
const BENEFICIARY = {
  name: 'Ana Perez',
  idType: 'V' as const,
  idNumber: '12345678',
  bankCode: '0102',
  phone: '04141234567',
};
const PARAMS = {
  payoutRef: REF,
  accountUrn: 'did:bloque:account:virtual:acc-1',
  amount: '2000000',
  destination: RESERVE,
  beneficiary: BENEFICIARY,
};
const VIEW = {
  payout_ref: REF,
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
  it('posts the payout reference, account, amount, reserve and beneficiary in the body, and maps the held withdrawal', async () => {
    const calls = mockFetch([[201, VIEW]]);
    const out = await client().createPayout(PARAMS);
    expect(calls[0].url).toContain('/api/swap/rutent/payouts');
    expect(calls[0].url).not.toContain(BENEFICIARY.idNumber);
    expect(calls[0].url).not.toContain(BENEFICIARY.phone);
    expect(calls[0].body).toEqual({
      payout_ref: REF,
      account_urn: PARAMS.accountUrn,
      amount: '2000000',
      destination: RESERVE,
      beneficiary: {
        name: 'Ana Perez',
        id_type: 'V',
        id_number: '12345678',
        bank_code: '0102',
        phone: '04141234567',
      },
    });
    expect(out.payoutRef).toBe(REF);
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

  it('refuses a malformed reserve, amount, payout reference or account before sending', async () => {
    const calls = mockFetch([[201, VIEW]]);
    const c = client();
    for (const bad of [
      { destination: `0x${'ab'.repeat(31)}` },
      { destination: '5GrwvaEF5zXb26Fz9rcQpDWS57CtERHpNehXCPcNoHGKutQY' },
      { amount: '0' },
      { amount: '1.5' },
      { payoutRef: 'ord_01JFAKEORDER0000000001' },
      { payoutRef: REF.toUpperCase() },
      { payoutRef: '3f0c6b1e-8a2d-1c5e-9b7f-1a2b3c4d5e6f' },
      { accountUrn: 'acc-1' },
    ]) {
      await expect(
        c.createPayout({ ...PARAMS, ...bad }),
      ).rejects.toBeInstanceOf(BloqueConfigError);
    }
    expect(calls).toHaveLength(0);
  });

  it('refuses a malformed beneficiary before sending, naming the field and never its value', async () => {
    const calls = mockFetch([[201, VIEW]]);
    const c = client();
    const cases: Array<[Record<string, unknown> | undefined, string]> = [
      [undefined, 'beneficiary'],
      [{ ...BENEFICIARY, name: '' }, 'beneficiary.name'],
      [{ ...BENEFICIARY, name: 'Ana\u0000Perez' }, 'beneficiary.name'],
      [{ ...BENEFICIARY, idType: 'J' }, 'beneficiary.idType'],
      [{ ...BENEFICIARY, idNumber: '1234' }, 'beneficiary.idNumber'],
      [{ ...BENEFICIARY, idNumber: '12.345.678' }, 'beneficiary.idNumber'],
      [{ ...BENEFICIARY, bankCode: '102' }, 'beneficiary.bankCode'],
      [{ ...BENEFICIARY, phone: '4141234567' }, 'beneficiary.phone'],
      [{ ...BENEFICIARY, phone: '02121234567' }, 'beneficiary.phone'],
    ];
    for (const [beneficiary, field] of cases) {
      const e = await c
        .createPayout({ ...PARAMS, beneficiary } as never)
        .catch((x) => x);
      expect(e).toBeInstanceOf(BloqueConfigError);
      expect((e as Error).message).toContain(field);
      for (const v of ['12345678', '04141234567', '4141234567', '1234']) {
        expect((e as Error).message).not.toContain(v);
      }
    }
    expect(calls).toHaveLength(0);
  });

  it('normalizes the beneficiary as the server does (trimmed, single spaces, upper-case id type)', async () => {
    const calls = mockFetch([[201, VIEW]]);
    await client().createPayout({
      ...PARAMS,
      beneficiary: {
        name: '  Ana   Perez ',
        idType: 'v' as never,
        idNumber: ' 12345678 ',
        bankCode: '0102',
        phone: '04141234567 ',
      },
    });
    expect((calls[0].body as { beneficiary: unknown }).beneficiary).toEqual({
      name: 'Ana Perez',
      id_type: 'V',
      id_number: '12345678',
      bank_code: '0102',
      phone: '04141234567',
    });
  });

  it('refuses a response for another payout reference, amount or destination', async () => {
    for (const over of [
      { payout_ref: '00000000-0000-4000-8000-000000000000' },
      { amount: '1' },
      { destination: `0x${'cd'.repeat(32)}` },
    ]) {
      mockFetch([[201, { ...VIEW, ...over }]]);
      const error = await client()
        .createPayout(PARAMS)
        .catch((e) => e);
      expect(error).toBeInstanceOf(BloqueConfigError);
      // It was sent, so the payout may exist.
      expect(error.next).toBe('look');
    }
  });

  it('needs a session', async () => {
    mockFetch([[201, VIEW]]);
    await expect(client('').createPayout(PARAMS)).rejects.toBeInstanceOf(
      BloqueConfigError,
    );
  });
});
