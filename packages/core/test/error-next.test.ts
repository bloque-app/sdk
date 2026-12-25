import { afterEach, describe, expect, it, mock } from 'bun:test';
import {
  BloqueAPIError,
  BloqueApprovalRequiredError,
  BloqueConfigError,
  BloqueError,
  BloqueValidationError,
  BloqueVerificationRequiredError,
} from '../src/errors';
import { HttpClient } from '../src/http-client';
import type { RequestOptions } from '../src/types';

const originalFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = originalFetch;
});

type Answer = () => Promise<Response>;

const json =
  (status: number, body: unknown): Answer =>
  () =>
    Promise.resolve(new Response(JSON.stringify(body), { status }));
const lost: Answer = () => Promise.reject(new TypeError('socket closed'));
const timedOut: Answer = () =>
  Promise.reject(Object.assign(new Error('aborted'), { name: 'AbortError' }));

/** The three shapes the API answers with, with made-up values. */
const coded = (status: number, code: string) =>
  json(status, {
    error: true,
    code,
    message: code,
    path: '/api/order',
    extra_details: {},
  });
const inProgress = json(409, {
  error: 'Conflict',
  message: 'A request with this Idempotency-Key is still being processed',
});
const limited = json(429, {
  error: true,
  extra: {
    error: true,
    code: 'E_RATE_LIMITED',
    message: 'Too many requests',
    retry_after_ms: 60000,
  },
  message: 'Too many requests',
  path: '/api/order',
});

function serve(...answers: Answer[]) {
  let n = 0;
  globalThis.fetch = mock(() => {
    const answer = answers[Math.min(n++, answers.length - 1)];
    return (answer as Answer)();
  }) as unknown as typeof fetch;
}

function client(maxRetries = 0): HttpClient {
  return new HttpClient({
    origin: 'test-origin',
    auth: { type: 'originKey', originKey: 'sk_dev_origin' },
    mode: 'sandbox',
    retry: { maxRetries, initialDelay: 0 },
  });
}

const KEY = { 'Idempotency-Key': 'order-1' };

async function failure(
  options: Partial<RequestOptions> = {},
  maxRetries = 0,
): Promise<BloqueAPIError> {
  try {
    await client(maxRetries).request({
      method: 'POST',
      path: '/api/order',
      ...options,
    });
  } catch (error) {
    return error as BloqueAPIError;
  }
  throw new Error('the request did not fail');
}

async function next(
  answer: Answer,
  options: Partial<RequestOptions> = {},
): Promise<string> {
  serve(answer);
  return (await failure(options)).next;
}

describe('next, on a call that changes something', () => {
  const unsure: Array<[string, Answer]> = [
    ['a lost answer', lost],
    ['a timeout', timedOut],
    ['a 500', coded(500, 'E_INTERNAL_SERVER_ERROR')],
    ['a 503 that says no', coded(503, 'E_APPROVAL_UNAVAILABLE')],
    ['a 5xx with a refusal code', coded(502, 'E_RATE_EXPIRED')],
    ['a code nobody knows', coded(400, 'E_SOMETHING_NEW')],
    ['no code at all', json(400, { message: 'Bad Request Exception' })],
    ['a key used before', json(409, { error: 'Conflict', message: 'x' })],
    ['a 2xx that is not JSON', () => Promise.resolve(new Response('<html>'))],
  ];

  for (const [name, answer] of unsure) {
    it(`is look for ${name}, with and without a key`, async () => {
      expect(await next(answer)).toBe('look');
      expect(await next(answer, { headers: KEY })).toBe('look');
    });
  }

  for (const [name, answer] of [
    ['still in progress', inProgress],
    ['rate limited', limited],
  ] as const) {
    it(`is retry when ${name} only if the caller gave a key`, async () => {
      expect(await next(answer, { headers: KEY })).toBe('retry');
      expect(await next(answer)).toBe('look');
      expect(await next(answer, { headers: KEY, _automaticKey: true })).toBe(
        'look',
      );
    });
  }

  it('is fix for a known refusal', async () => {
    expect(await next(coded(400, 'E_RATE_EXPIRED'))).toBe('fix');
    expect(await next(coded(429, 'E_TIER_LIMIT_EXCEEDED'))).toBe('fix');
  });

  it('is look for a limit check on a batch', async () => {
    expect(
      await next(coded(429, 'E_TIER_LIMIT_EXCEEDED'), {
        path: '/api/accounts/batch/transfer',
      }),
    ).toBe('look');
  });

  it('is approve when the owner has to approve', async () => {
    expect(await next(coded(428, 'E_APPROVAL_REQUIRED'))).toBe('approve');
    expect(await next(coded(403, 'E_APPROVAL_EXPIRED'))).toBe('approve');
  });

  it('is look when a refusal follows an attempt that got no answer', async () => {
    serve(lost, coded(400, 'E_RATE_EXPIRED'));
    expect((await failure({}, 1)).next).toBe('look');
    serve(coded(503, 'E_BUSY'), coded(428, 'E_APPROVAL_REQUIRED'));
    expect((await failure({}, 1)).next).toBe('look');
  });

  it('stays fix when the earlier attempt was only rate limited', async () => {
    serve(limited, coded(400, 'E_RATE_EXPIRED'));
    expect((await failure({ headers: KEY }, 1)).next).toBe('fix');
  });
});

describe('next, on a call that only reads', () => {
  const read = { method: 'GET' as const };

  it('is retry for a timeout, a lost answer, 429 and 5xx', async () => {
    for (const answer of [timedOut, lost, limited, coded(500, 'E_X')]) {
      expect(await next(answer, read)).toBe('retry');
    }
  });

  it('is fix for another 4xx', async () => {
    expect(await next(coded(404, 'E_NOT_FOUND'), read)).toBe('fix');
  });
});

describe('next, when nothing was sent', () => {
  it('is fix for a bad configuration', () => {
    expect(new BloqueConfigError('x').next).toBe('fix');
  });

  it('is retry when the key exchange got no answer', async () => {
    serve(lost);
    const http = new HttpClient({
      auth: { type: 'apiKey', apiKey: 'sk_test_x' },
      mode: 'sandbox',
      retry: { enabled: false },
    });
    const error = await http
      .request({ method: 'POST', path: '/api/order' })
      .catch((e) => e);
    expect(error.next).toBe('retry');
  });
});

describe('code, in each shape the API answers with', () => {
  it('reads code, the wrapped code and the error name', async () => {
    serve(coded(400, 'E_RATE_EXPIRED'));
    expect((await failure()).code).toBe('E_RATE_EXPIRED');
    serve(limited);
    expect((await failure()).code).toBe('E_RATE_LIMITED');
    serve(inProgress);
    expect((await failure()).code).toBe('Conflict');
  });
});

describe('BloqueError', () => {
  it('is the base of the classes there were, which keep their own', async () => {
    serve(
      json(400, {
        error: true,
        code: 'E_X',
        message: 'E_X',
        extra_details: {},
      }),
    );
    const error = await failure();
    expect(error).toBeInstanceOf(BloqueValidationError);
    expect(error).toBeInstanceOf(BloqueAPIError);
    expect(error).toBeInstanceOf(BloqueError);
    expect(error.name).toBe('BloqueValidationError');
    expect(error.toJSON().next).toBe('look');
    expect(error.response).toMatchObject({ code: 'E_X' });
    expect(new BloqueConfigError('x')).toBeInstanceOf(BloqueError);
  });

  it('is look when built by hand, unless the class says otherwise', () => {
    expect(new BloqueAPIError('x').next).toBe('look');
    expect(new BloqueApprovalRequiredError('x').next).toBe('approve');
    expect(new BloqueVerificationRequiredError('x').next).toBe('fix');
  });
});
