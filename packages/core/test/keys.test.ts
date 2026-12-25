import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  mock,
  spyOn,
} from 'bun:test';
import { BloqueConfigError } from '../src/errors';
import { HttpClient } from '../src/http-client';
import { requireOperationKey } from '../src/keys';

const originalFetch = globalThis.fetch;
const WARNED = Symbol.for('@bloque/sdk:missing-key-warned');
let warn: ReturnType<typeof spyOn>;

beforeEach(() => {
  delete (globalThis as { [WARNED]?: boolean })[WARNED];
  warn = spyOn(console, 'warn').mockImplementation(() => {});
  globalThis.fetch = mock(() =>
    Promise.resolve(new Response('{}')),
  ) as unknown as typeof fetch;
});

afterEach(() => {
  warn.mockRestore();
  globalThis.fetch = originalFetch;
});

const client = (warnOnMissingKey?: boolean) =>
  new HttpClient({
    origin: 'test-origin',
    auth: { type: 'originKey', originKey: 'sk_dev_origin' },
    mode: 'sandbox',
    warnOnMissingKey,
  });

const move = (http: HttpClient, headers?: Record<string, string>) =>
  http.request({
    method: 'POST',
    path: '/api/x',
    headers,
    _movesMoney: true,
  });

describe('requireOperationKey', () => {
  it('returns the key, trimmed, up to 128 characters', () => {
    expect(requireOperationKey(' order-1 ')).toBe('order-1');
    expect(requireOperationKey('a'.repeat(128))).toHaveLength(128);
  });

  it('refuses a missing, empty or long key', () => {
    for (const key of [undefined, null, 1, '', '   ', 'a'.repeat(129)]) {
      expect(() => requireOperationKey(key)).toThrow(BloqueConfigError);
    }
  });
});

describe('the warning for a call with no key', () => {
  it('is written once, by all clients together', async () => {
    const one = client();
    await move(one);
    await move(one);
    await move(client());
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('is not written with a key, or for other calls', async () => {
    await move(client(), { 'Idempotency-Key': 'k-1' });
    await client().request({ method: 'POST', path: '/api/x' });
    expect(warn).not.toHaveBeenCalled();
  });

  it('can be turned off', async () => {
    await move(client(false));
    expect(warn).not.toHaveBeenCalled();
  });
});
