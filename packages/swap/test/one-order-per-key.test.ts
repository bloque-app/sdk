import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import {
  BloqueConfigError,
  type BloqueError,
  HttpClient,
  OPERATION_APPROVAL_HEADER,
} from '@bloque/sdk-core';
import type { CreateOrderOptions, SwapOrder } from '../src';
import { SwapClient } from '../src';

const originalFetch = globalThis.fetch;
const originalWarn = console.warn;

beforeEach(() => {
  console.warn = () => {};
});

afterEach(() => {
  globalThis.fetch = originalFetch;
  console.warn = originalWarn;
});

const TAKER = 'did:bloque:test:taker';
const ACCOUNT = 'did:bloque:account:virtual:a';

type Call = { method: string; url: string; body: string; headers: Headers };

/** Answers in order; the last one repeats. `null`: the answer is lost. */
function server(answers: Array<[number, unknown] | null>, retry = false) {
  const calls: Call[] = [];
  globalThis.fetch = mock((url: string | URL | Request, init?: RequestInit) => {
    calls.push({
      method: String(init?.method),
      url: String(url),
      body: String(init?.body),
      headers: new Headers(init?.headers),
    });
    const answer = answers[Math.min(calls.length, answers.length) - 1];
    if (!answer) return Promise.reject(new TypeError('connection lost'));
    return Promise.resolve(
      new Response(JSON.stringify(answer[1]), { status: answer[0] }),
    );
  }) as unknown as typeof fetch;
  const http = new HttpClient({
    origin: 'test-origin',
    auth: { type: 'originKey', originKey: 'sk_dev_origin' },
    mode: 'sandbox',
    retry: { enabled: retry, initialDelay: 1, maxDelay: 1 },
  });
  http.setAccessToken('test_access_token');
  http.setUrn(TAKER);
  return { calls, swap: new SwapClient(http) };
}

const ok = (order: object = {}): [number, unknown] => [
  200,
  {
    result: {
      order: {
        id: '1',
        order_sig: 'sig',
        status: 'failed',
        webhook_url: 'https://partner.example/orders',
        failure_reason: 'E_SOMETHING',
        failure_details: { step: 1 },
        ...order,
      },
    },
    req_id: 'req-1',
  },
];

const refused = (status: number, code: string): [number, unknown] => [
  status,
  { error: true, code, message: code, path: '/api/order' },
];

type Create = (
  swap: SwapClient,
  options?: CreateOrderOptions,
) => Promise<{ order: SwapOrder }>;

const base = { rateSig: 'r', amountSrc: '1000000' };
const args = { sourceAccountUrn: ACCOUNT };

const polygon: Create = (swap, options) =>
  swap.polygon.create(
    {
      ...base,
      depositInformation: { walletAddress: `0x${'1'.repeat(40)}` },
      args: { ...args, withdrawalOp: 'op-1' },
    },
    options,
  );

const CREATORS: Record<string, Create> = {
  polygon,
  bankTransfer: (swap, options) =>
    swap.bankTransfer.create(
      {
        ...base,
        toMedium: 'bancolombia',
        depositInformation: {
          bankAccountType: 'savings',
          bankAccountNumber: '1',
          bankAccountHolderName: 'n',
          bankAccountHolderIdentificationType: 'CC',
          bankAccountHolderIdentificationValue: '1',
        },
        args,
      },
      options,
    ),
  'breb.create': (swap, options) =>
    swap.breb.create(
      {
        ...base,
        depositInformation: {
          resolutionId: 'res-1',
          destinationKey: { keyValue: '+573000000000' },
        },
        args,
      },
      options,
    ),
  'breb.createDeposit': (swap, options) =>
    swap.breb.createDeposit(
      { ...base, depositInformation: { urn: ACCOUNT } },
      options,
    ),
  pse: (swap, options) =>
    swap.pse.create(
      {
        ...base,
        toMedium: 'kusama',
        depositInformation: { urn: ACCOUNT },
      },
      options,
    ),
  rtp: (swap, options) =>
    swap.rtp.create(
      {
        ...base,
        depositInformation: {
          owner: 'n',
          accountNumber: '1',
          routingNumber: '021000021',
          accountType: 'checking',
        },
        args,
      },
      options,
    ),
  externalUsBank: (swap, options) =>
    swap.externalUsBank.create(
      {
        ...base,
        depositInformation: { ledgerAccountId: '0x1' },
        args: { externalAccountUrn: ACCOUNT },
      } as never,
      options,
    ),
  'spei.create': (swap, options) =>
    swap.spei.create(
      {
        ...base,
        depositInformation: {
          clabe: '1'.repeat(18),
          beneficiaryName: 'A Name',
        },
        args,
      } as never,
      options,
    ),
  'pix.create': (swap, options) =>
    swap.pix.create(
      {
        ...base,
        depositInformation: {
          pixKeyType: 'EMAIL',
          pixKeyValue: 'a@b.co',
          beneficiaryName: 'A Name',
        },
        args,
      } as never,
      options,
    ),
};

const RULE = { idempotencyKey: ' payout-88 ', oneOrderPerKey: true };

async function failure(promise: Promise<unknown>): Promise<BloqueError> {
  return promise.then(
    () => expect.unreachable('expected an error'),
    (error) => error,
  ) as Promise<BloqueError>;
}

describe('oneOrderPerKey', () => {
  for (const [name, create] of Object.entries(CREATORS)) {
    it(`${name} asks for the rule, with the caller's key`, async () => {
      const { calls, swap } = server([ok({ existing: true })]);
      const { order } = await create(swap, RULE);
      expect(calls).toHaveLength(1);
      expect(calls[0].method).toBe('PUT');
      expect(calls[0].url).toEndWith('/api/order');
      expect(calls[0].headers.get('bloque-order-key')).toBe('v1');
      expect(calls[0].headers.get('idempotency-key')).toBe('payout-88');
      expect(order.existing).toBe(true);
    });

    it(`${name} without the option sends what it sent before`, async () => {
      const { calls, swap } = server([ok()]);
      const { order } = await create(swap, { idempotencyKey: 'payout-88' });
      expect(calls[0].headers.has('bloque-order-key')).toBe(false);
      expect(calls[0].headers.get('idempotency-key')).toBe('payout-88');
      expect('existing' in order).toBe(false);
      expect(order.webhookUrl).toBe('https://partner.example/orders');
      expect(order.failureReason).toBe('E_SOMETHING');
      expect(order.failureDetails).toEqual({ step: 1 });
      expect(order.orderSig).toBe('sig');
    });

    it(`${name} sends nothing without a key`, async () => {
      const { calls, swap } = server([ok()]);
      for (const idempotencyKey of [undefined, '', '  ', 'a'.repeat(129)]) {
        const error = await failure(
          create(swap, { idempotencyKey, oneOrderPerKey: true }),
        );
        expect(error).toBeInstanceOf(BloqueConfigError);
        expect(error.message).toStartWith('idempotencyKey');
      }
      expect(calls).toHaveLength(0);
    });
  }

  it('keeps the approval headers', async () => {
    const { calls, swap } = server([ok()]);
    await polygon(swap, { ...RULE, approval: 'approved' });
    expect(calls[0].headers.get(OPERATION_APPROVAL_HEADER)).toBe('approved');
    expect(calls[0].headers.get('bloque-order-key')).toBe('v1');
  });

  it('says to fix a key that already made another order, and sends it once', async () => {
    const { calls, swap } = server([refused(409, 'E_ORDER_KEY_REUSED')], true);
    const error = await failure(polygon(swap, RULE));
    expect(error.code).toBe('E_ORDER_KEY_REUSED');
    expect(error.next).toBe('fix');
    expect(calls).toHaveLength(1);
  });

  it('says to look when an earlier try of that call was not answered', async () => {
    const { swap } = server([null, refused(409, 'E_ORDER_KEY_REUSED')], true);
    const error = await failure(polygon(swap, RULE));
    expect(error.code).toBe('E_ORDER_KEY_REUSED');
    expect(error.next).toBe('look');
  });

  it('repeats a lost order the same, and hands back the one that was made', async () => {
    const { calls, swap } = server([null, ok({ existing: true })], true);
    const { order } = await polygon(swap, RULE);
    expect(order.existing).toBe(true);
    expect(calls).toHaveLength(2);
    expect(calls[1].body).toBe(calls[0].body);
    for (const { headers } of calls) {
      expect(headers.get('idempotency-key')).toBe('payout-88');
      expect(headers.get('bloque-order-key')).toBe('v1');
    }
  });

  it('is still look when nothing was answered, even under the rule', async () => {
    for (const answer of [null, refused(500, 'E_INTERNAL')]) {
      const { swap } = server([answer]);
      expect((await failure(polygon(swap, RULE))).next).toBe('look');
    }
  });

  it('never goes with a withdrawal, which is not an order', async () => {
    const { calls, swap } = server([
      [200, { withdrawal_op: 'op', status: 'pending' }],
    ]);
    await swap.polygon.withdraw(
      {
        sourceAccountUrn: ACCOUNT,
        amount: '1',
        walletAddress: `0x${'1'.repeat(40)}`,
      },
      RULE as never,
    );
    expect(calls[0].headers.has('bloque-order-key')).toBe(false);
  });
});
