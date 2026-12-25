import { afterEach, describe, expect, it, mock } from 'bun:test';
import { HttpClient } from '@bloque/sdk-core';
import { AccountsClient } from '../src/accounts-client';

const originalFetch = globalThis.fetch;

function authedClient(retry = false): HttpClient {
  const http = new HttpClient({
    origin: 'test-origin',
    auth: { type: 'originKey', originKey: 'sk_dev_origin' },
    mode: 'sandbox',
    retry: retry
      ? { enabled: true, maxRetries: 1, initialDelay: 0, maxDelay: 0 }
      : { enabled: false },
  });
  http.setAccessToken('test_access_token');
  return http;
}

function okResponse() {
  return new Response(
    JSON.stringify({
      result: { queue_id: 'q_1', status: 'queued', message: 'queued' },
      req_id: 'req_1',
    }),
    { status: 200, headers: { 'Content-Type': 'application/json' } },
  );
}

function unavailableResponse() {
  return new Response(
    JSON.stringify({ code: 'E_UNAVAILABLE', message: 'unavailable' }),
    { status: 503, headers: { 'Content-Type': 'application/json' } },
  );
}

function mockFetch(responses: Array<() => Response>) {
  const calls: Array<{
    body: { asset: string; metadata: Record<string, string> };
    headers: Headers;
  }> = [];
  globalThis.fetch = mock(
    (_url: string | URL | Request, init?: RequestInit) => {
      calls.push({
        body: JSON.parse(String(init?.body)),
        headers: new Headers(init?.headers),
      });
      const next = responses[Math.min(calls.length - 1, responses.length - 1)];
      return Promise.resolve(next());
    },
  ) as unknown as typeof fetch;
  return calls;
}

const params = {
  sourceUrn: 'did:bloque:account:virtual:acc-1',
  destinationUrn: 'did:bloque:account:virtual:acc-2',
  amount: '1000000',
  asset: 'DUSD/6' as const,
};

describe('AccountsClient.transfer reference', () => {
  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('generates a reference when none is given and reuses it across retries', async () => {
    const calls = mockFetch([unavailableResponse, okResponse]);
    const accounts = new AccountsClient(authedClient(true));

    await accounts.transfer({ ...params, metadata: { note: 'hi' } });

    expect(calls).toHaveLength(2);
    const reference = calls[0].body.metadata.reference;
    expect(typeof reference).toBe('string');
    expect(reference.length).toBeGreaterThan(0);
    expect(calls[0].body.metadata.note).toBe('hi');
    expect(calls[1].body.metadata.reference).toBe(reference);
    expect(calls[0].headers.get('Idempotency-Key')).toBe(reference);
    expect(calls[1].headers.get('Idempotency-Key')).toBe(reference);
  });

  it('generates a different reference per call', async () => {
    const calls = mockFetch([okResponse]);
    const accounts = new AccountsClient(authedClient());

    await accounts.transfer(params);
    await accounts.transfer(params);

    expect(calls[0].body.metadata.reference).not.toBe(
      calls[1].body.metadata.reference,
    );
  });

  it('sends a caller-given metadata.reference as-is', async () => {
    const calls = mockFetch([okResponse]);
    const accounts = new AccountsClient(authedClient());

    await accounts.transfer(
      { ...params, metadata: { reference: 'payment-123' } },
      { idempotencyKey: 'other-key' },
    );

    expect(calls[0].body.metadata.reference).toBe('payment-123');
    expect(calls[0].headers.get('Idempotency-Key')).toBe('other-key');
  });

  it('ignores a blank metadata.reference', async () => {
    const calls = mockFetch([okResponse]);
    const accounts = new AccountsClient(authedClient());

    await accounts.transfer(
      { ...params, metadata: { reference: '   ' } },
      { idempotencyKey: 'payout-inv-2' },
    );
    await accounts.transfer({ ...params, metadata: { reference: '   ' } });

    expect(calls[0].body.metadata.reference).toBe('payout-inv-2');
    expect(calls[1].body.metadata.reference.trim()).not.toBe('');
  });

  it('uses idempotencyKey as the reference when metadata.reference is absent', async () => {
    const calls = mockFetch([okResponse]);
    const accounts = new AccountsClient(authedClient());

    await accounts.transfer(params, { idempotencyKey: 'payout-inv-1' });

    expect(calls[0].body.metadata.reference).toBe('payout-inv-1');
    expect(calls[0].headers.get('Idempotency-Key')).toBe('payout-inv-1');
  });

  it.each(['MXNB/2', 'BRLB/2'] as const)(
    'forwards the %s account asset',
    async (asset) => {
      const calls = mockFetch([okResponse]);
      const accounts = new AccountsClient(authedClient());

      await accounts.transfer({ ...params, asset });

      expect(calls[0].body.asset).toBe(asset);
    },
  );
});

describe('next, for the calls that make their own key', () => {
  const inProgress = () =>
    new Response(
      JSON.stringify({
        error: 'Conflict',
        message: 'A request with this Idempotency-Key is still being processed',
      }),
      { status: 409 },
    );
  const nextOf = (call: Promise<unknown>) =>
    call.then(
      () => 'ok',
      (error) => error.next,
    );

  it('is retry for a transfer only with a key the caller chose', async () => {
    mockFetch([inProgress]);
    const accounts = new AccountsClient(authedClient());

    expect(await nextOf(accounts.transfer(params))).toBe('look');
    expect(
      await nextOf(accounts.transfer(params, { idempotencyKey: 'k-1' })),
    ).toBe('retry');
    expect(
      await nextOf(
        accounts.transfer({ ...params, metadata: { reference: 'r-1' } }),
      ),
    ).toBe('retry');
  });

  it('is retry for a pull only with a key the caller chose', async () => {
    mockFetch([inProgress]);
    const http = authedClient();
    const bank = new AccountsClient(http).externalUsBank;
    const pull = { urn: 'did:bloque:account:virtual:acc-1', amount: '10.00' };

    expect(await nextOf(bank.pull(pull))).toBe('look');
    expect(await nextOf(bank.pull({ ...pull, idempotencyKey: 'k-1' }))).toBe(
      'retry',
    );
  });
});
