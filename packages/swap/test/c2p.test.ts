import { afterEach, describe, expect, it, mock } from 'bun:test';
import { BloqueConfigError, HttpClient } from '@bloque/sdk-core';
import { C2pClient } from '../src/c2p/c2p-client';

// Fake values only.
const AUTH = {
  authKey: 'A0000000',
  documentId: 'V00000000',
  bankId: '0000',
  phone: '00000000000',
};

const originalFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = originalFetch;
});

function client(urn: string | undefined = 'did:bloque:test:payer') {
  const http = new HttpClient({
    origin: 'test-origin',
    auth: { type: 'originKey', originKey: 'sk_dev_origin' },
    mode: 'sandbox',
    retry: { enabled: false },
  });
  http.setAccessToken('test_access_token');
  if (urn) http.setUrn(urn);
  return new C2pClient(http);
}

function mockFetch() {
  const calls: { url: string; method?: string; body: unknown }[] = [];
  globalThis.fetch = mock((url: string | URL | Request, init?: RequestInit) => {
    calls.push({
      url: String(url),
      method: init?.method,
      body: JSON.parse(String(init?.body)),
    });
    return Promise.resolve(
      new Response(
        JSON.stringify({
          handle: 'h'.repeat(32),
          quote_id: 'quote-0001',
          expires_at: '2026-12-11T20:02:00.000Z',
        }),
        { status: 201, headers: { 'Content-Type': 'application/json' } },
      ),
    );
  }) as unknown as typeof fetch;
  return calls;
}

describe('C2pClient.authorize', () => {
  it('posts the quote, the method (c2p by default) and the four fields, and maps the handle', async () => {
    const calls = mockFetch();
    const out = await client().authorize({
      quoteId: 'quote-0001',
      authorization: AUTH,
    });
    expect(out).toEqual({
      handle: 'h'.repeat(32),
      quoteId: 'quote-0001',
      expiresAt: '2026-12-11T20:02:00.000Z',
    });
    expect(calls).toHaveLength(1);
    expect(calls[0].method).toBe('POST');
    expect(calls[0].url).toEndWith('/api/swap/payin/authorizations');
    expect(calls[0].body).toEqual({
      quote_id: 'quote-0001',
      method: 'c2p',
      authorization: AUTH,
    });
  });

  it('sends only the four fields', async () => {
    const calls = mockFetch();
    await client().authorize({
      quoteId: 'quote-0001',
      authorization: { ...AUTH, extra: 'x' } as typeof AUTH,
    });
    expect(
      Object.keys((calls[0].body as { authorization: object }).authorization),
    ).toEqual(['authKey', 'documentId', 'bankId', 'phone']);
  });

  it('refuses without a session, a bad quote or a bad field, before any request, never echoing a value', async () => {
    const calls = mockFetch();
    await expect(
      client('').authorize({ quoteId: 'q', authorization: AUTH }),
    ).rejects.toBeInstanceOf(BloqueConfigError);
    for (const params of [
      { quoteId: 'bad quote', authorization: AUTH },
      { quoteId: 'q', authorization: { ...AUTH, authKey: 'A000 000' } },
      { quoteId: 'q', authorization: { ...AUTH, authKey: 'A0000' } },
      { quoteId: 'q', authorization: { ...AUTH, documentId: 'X00000000' } },
      { quoteId: 'q', authorization: { ...AUTH, bankId: '00' } },
      { quoteId: 'q', authorization: { ...AUTH, phone: '000000000' } },
      { quoteId: 'q', method: 'C2P!', authorization: AUTH },
      { quoteId: 'q', authorization: { ...AUTH, phone: '' } },
      { quoteId: 'q', authorization: { ...AUTH, bankId: undefined } },
    ]) {
      try {
        await client().authorize(params as never);
        throw new Error('expected a refusal');
      } catch (e) {
        expect(e).toBeInstanceOf(BloqueConfigError);
        for (const v of [
          AUTH.authKey,
          AUTH.documentId,
          AUTH.phone,
          'A000 000',
        ]) {
          expect((e as Error).message).not.toContain(v);
        }
      }
    }
    expect(calls).toHaveLength(0);
  });
});
