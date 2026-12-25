import { describe, expect, it } from 'bun:test';
import { BloqueConfigError } from '@bloque/sdk-core';
import { RouteClient } from '../src/route/route-client';
import type {
  RouteCorridor,
  RutentPort,
  RutentQuote,
  RutentQuoteRequest,
} from '../src/route/types';
import type { Fee, SwapRate } from '../src/types';

describe('published entries', () => {
  it('do not export the route client', async () => {
    for (const entry of ['../src/index', '../src/rutent/index']) {
      expect(Object.keys(await import(entry))).not.toContain('RouteClient');
    }
  });
});

const PSE = { medium: 'pse', asset: 'COP/2' };
const KREIVO = { medium: 'kusama', asset: 'COPM/2' };
const POLYGON = { medium: 'polygon', asset: 'USDC/6' };
const KREIVO_USD = { medium: 'kusama', asset: 'BUSDC/6' };

const CORRIDORS: RouteCorridor[] = [
  { kind: 'swaps-then-rutent', from: PSE, handover: KREIVO, to: POLYGON },
  { kind: 'rutent', from: KREIVO_USD, to: POLYGON },
];

// 1% fee: 100,000.00 COP → 99,000.00 COPM
const onePct: Fee = {
  at: 0,
  value: '0',
  formula: 'amount_src * (1 - bloque_pct)',
  components: [
    {
      at: 0,
      name: 'bloque_pct',
      type: 'percentage',
      value: '1/100',
      percentage: '1',
    },
  ],
};

function rate(id: string, fee: Fee): SwapRate {
  return {
    id,
    sig: `sig-${id}`,
    swapSig: 'swap',
    maker: 'maker',
    edge: ['COP/2', 'COPM/2'],
    fee,
    at: '2026-12-01T00:00:00.000Z',
    until: '2026-12-01T00:10:00.000Z',
    fromMediums: ['pse'],
    toMediums: ['kusama'],
    rate: ['100', '99'],
    ratio: 0.99,
  } as SwapRate;
}

function rutentQuote(patch: Partial<RutentQuote>): RutentQuote {
  return {
    quoteId: 'q1',
    amountIn: '9900000',
    amountOut: '24000000',
    feesOnTop: '100000',
    validUntil: '2026-12-01T00:05:00.000Z',
    ...patch,
  };
}

function fakeRutent(answers: RutentQuote[][]) {
  const asked: RutentQuoteRequest[] = [];
  const requoted: string[] = [];
  const accepted: string[] = [];
  const keys: string[] = [];
  const port: RutentPort = {
    quote: async (request) => {
      asked.push(request);
      return answers.shift() ?? [];
    },
    // A new price on the order a quote belongs to: no new order.
    requote: async (quoteId) => {
      requoted.push(quoteId);
      return answers.shift() ?? [];
    },
    accept: async (quoteId, { idempotencyKey }) => {
      accepted.push(quoteId);
      keys.push(idempotencyKey);
      // rutent's rule (M4, T-030-02): same key and quote returns the first
      // order; the same key with another quote is refused.
      const first = keys.indexOf(idempotencyKey);
      if (first < keys.length - 1) {
        if (accepted[first] !== quoteId) {
          accepted.pop();
          keys.pop();
          throw new Error('idempotency key used with another quote');
        }
        accepted.pop();
        keys.pop();
      }
      return { orderId: `order-${quoteId}`, quoteId };
    },
    status: async (orderId) => ({ orderId, state: 'in_progress' }),
    // What rutent's told would show: an order this key already placed.
    placed: async ({ idempotencyKey }) => {
      const i = keys.indexOf(idempotencyKey);
      if (i < 0) return undefined;
      return { orderId: `order-${accepted[i]}`, quoteId: accepted[i] };
    },
  };
  return { port, asked, requoted, accepted, keys };
}

function client(answers: RutentQuote[][], rates: SwapRate[] = []) {
  const rutent = fakeRutent(answers);
  const asked: unknown[] = [];
  const route = new RouteClient({
    swap: {
      findRates: async (params) => {
        asked.push(params);
        return { rates };
      },
    },
    rutent: rutent.port,
    corridors: CORRIDORS,
  });
  return { route, rutent, swapAsked: asked };
}

const PARAMS = {
  from: PSE,
  to: POLYGON,
  amountSrc: '10000000', // 100,000.00 COP
  fromAccount: 'did:bloque:account:kusama:user',
  toAccount: '0xabc',
};

describe('RouteClient.quote', () => {
  it('prices Swaps to the handover, then rutent from there, as one price', async () => {
    const { route, rutent, swapAsked } = client(
      [
        [
          rutentQuote({}),
          rutentQuote({ quoteId: 'q2', amountOut: '23000000' }),
        ],
      ],
      [rate('r1', onePct)],
    );
    const quote = await route.quote(PARAMS);

    expect(swapAsked).toEqual([
      {
        fromAsset: 'COP/2',
        toAsset: 'COPM/2',
        fromMediums: ['pse'],
        toMediums: ['kusama'],
        amountSrc: '10000000',
      },
    ]);
    // rutent is asked for exactly what Swaps delivers, from the user's account
    expect(rutent.asked).toEqual([
      {
        from: KREIVO,
        to: POLYGON,
        amount: '9900000',
        fromAccount: PARAMS.fromAccount,
        toAccount: '0xabc',
      },
    ]);
    expect(quote.amountDst).toBe('24000000');
    expect(quote.firm).toBe(false);
    expect(quote.parts.map((p) => p.owner)).toEqual(['swaps', 'rutent']);
    const [swaps, rutentPart] = quote.parts;
    if (swaps.owner !== 'swaps' || rutentPart.owner !== 'rutent') throw 0;
    expect(swaps.quote.amountDst).toBe('9900000');
    expect(swaps.validUntil).toBe('2026-12-01T00:10:00.000Z');
    expect(rutentPart.quote.quoteId).toBe('q1');
    expect(rutentPart.firm).toBe(false);
  });

  it('takes the Swaps rate that delivers most, skipping one fees exceed', async () => {
    const tooDear: Fee = {
      ...onePct,
      formula: 'amount_src - fixed',
      components: [{ at: 0, name: 'fixed', type: 'fixed', value: '200000' }],
    };
    const twoPct: Fee = {
      ...onePct,
      components: [{ ...onePct.components[0], value: '2/100' }],
    };
    const { route } = client(
      [[rutentQuote({})]],
      [rate('dear', tooDear), rate('two', twoPct), rate('one', onePct)],
    );
    const quote = await route.quote(PARAMS);
    const [swaps] = quote.parts;
    if (swaps.owner !== 'swaps') throw 0;
    expect(swaps.rate.id).toBe('one');
  });

  it('sends a pair rutent serves alone straight to rutent, firm', async () => {
    const { route, rutent, swapAsked } = client([
      [rutentQuote({ amountIn: '5000000', amountOut: '4990000' })],
    ]);
    const quote = await route.quote({
      ...PARAMS,
      from: KREIVO_USD,
      amountSrc: '5000000',
    });
    expect(swapAsked).toEqual([]);
    expect(rutent.asked[0].amount).toBe('5000000');
    expect(quote.firm).toBe(true);
    expect(quote.parts.map((p) => p.owner)).toEqual(['rutent']);
    expect(quote.amountDst).toBe('4990000');
  });

  it('refuses a pair no corridor serves, and a bad amount', async () => {
    const { route } = client([]);
    await expect(
      route.quote({ ...PARAMS, to: { medium: 'base', asset: 'USDC/6' } }),
    ).rejects.toBeInstanceOf(BloqueConfigError);
    await expect(route.quote({ ...PARAMS, amountSrc: '0' })).rejects.toThrow(
      'amountSrc',
    );
  });

  it('fails when Swaps or rutent has no price', async () => {
    await expect(
      client([[rutentQuote({})]], []).route.quote(PARAMS),
    ).rejects.toThrow('Swaps has no rate');
    await expect(
      client([[]], [rate('r1', onePct)]).route.quote(PARAMS),
    ).rejects.toThrow('rutent has no route');
    // A rutent quote asking for more than Swaps delivers never prices the route
    await expect(
      client(
        [[rutentQuote({ amountIn: '9900001', amountOut: '99000000' })]],
        [rate('r1', onePct)],
      ).route.quote(PARAMS),
    ).rejects.toThrow('rutent has no route');
  });
});

describe('RouteClient.placeRutentPart', () => {
  const BEFORE = new Date('2026-12-01T00:04:00.000Z');
  const AFTER = new Date('2026-12-01T00:06:00.000Z');
  const KEY = 'swaps-order-1';

  async function quoted(later: RutentQuote[][]) {
    const c = client([[rutentQuote({})], ...later], [rate('r1', onePct)]);
    return { ...c, quote: await c.route.quote(PARAMS) };
  }

  it('accepts the shown quote while it holds and the amount is as quoted', async () => {
    const { route, rutent, quote } = await quoted([]);
    const next = await route.placeRutentPart(quote, {
      amountIn: '09900000', // same atoms, written differently
      idempotencyKey: KEY,
      now: BEFORE,
    });
    expect(next).toEqual({
      status: 'placed',
      rutentOrderId: 'order-q1',
      placedQuoteId: 'q1',
      requested: rutentQuote({}),
    });
    expect(rutent.asked).toHaveLength(1); // no second quote
    expect(rutent.keys).toEqual([KEY]);
  });

  it('re-quotes once the quote expired, and places a price at least as good', async () => {
    const { route, rutent, quote } = await quoted([
      [rutentQuote({ quoteId: 'q9', amountOut: '24000001' })],
    ]);
    const next = await route.placeRutentPart(quote, {
      amountIn: '9900000',
      idempotencyKey: KEY,
      now: AFTER,
    });
    expect(next.status).toBe('placed');
    expect(rutent.accepted).toEqual(['q9']);
    expect(rutent.keys).toEqual([KEY]);
    // Same amount: the shown quote's own order is priced again, no new order
    expect(rutent.requoted).toEqual(['q1']);
    expect(rutent.asked).toHaveLength(1);
  });

  it('re-quotes for what actually arrived, even while the quote holds', async () => {
    const { route, rutent, quote } = await quoted([
      [rutentQuote({ quoteId: 'q3', amountIn: '9800000' })],
    ]);
    await route.placeRutentPart(quote, {
      amountIn: '9800000',
      idempotencyKey: KEY,
      now: BEFORE,
    });
    expect(rutent.asked[1].amount).toBe('9800000');
    expect(rutent.asked[1].fromAccount).toBe(PARAMS.fromAccount);
    // A new order, under the placement's own key; no floor, so a worse
    // price still comes back to offer the user
    expect(rutent.asked[1].placementKey).toBe(KEY);
    expect(rutent.asked[1].floor).toBeUndefined();
    expect(rutent.requoted).toEqual([]);
  });

  it('never takes a quote that spends more than arrived, however good', async () => {
    const greedy = rutentQuote({
      quoteId: 'greedy',
      amountIn: '9900001',
      amountOut: '99000000',
    });
    const fair = rutentQuote({ quoteId: 'fair', amountOut: '24000000' });
    const { route, rutent, quote } = await quoted([[greedy, fair]]);
    const next = await route.placeRutentPart(quote, {
      amountIn: '9900000',
      idempotencyKey: KEY,
      now: AFTER,
    });
    expect(next.status).toBe('placed');
    expect(rutent.accepted).toEqual(['fair']);

    const only = await quoted([[greedy]]);
    expect(
      await only.route.placeRutentPart(only.quote, {
        amountIn: '9900000',
        idempotencyKey: KEY,
        now: AFTER,
      }),
    ).toEqual({ status: 'no_route' });
    expect(only.rutent.accepted).toEqual([]);
  });

  it('a worse price waits for the user, and nothing is placed', async () => {
    const worse = rutentQuote({
      quoteId: 'q4',
      amountOut: '23900000',
      validUntil: '2026-12-01T00:20:00.000Z',
    });
    const { route, rutent, quote } = await quoted([[worse]]);
    const next = await route.placeRutentPart(quote, {
      amountIn: '9900000',
      idempotencyKey: KEY,
      now: AFTER,
    });
    expect(next).toEqual({
      status: 'needs_acceptance',
      quote: worse,
      shownAmountDst: '24000000',
    });
    expect(rutent.accepted).toEqual([]);

    expect(
      await route.acceptRequote(quote, worse, {
        amountIn: '9900000',
        idempotencyKey: KEY,
        now: AFTER,
      }),
    ).toEqual({
      status: 'placed',
      rutentOrderId: 'order-q4',
      placedQuoteId: 'q4',
      requested: worse,
    });
    expect(rutent.keys).toEqual([KEY]);
  });

  it('an accepted requote that expired is quoted again before anything is placed', async () => {
    const worse = rutentQuote({ quoteId: 'q4', amountOut: '23900000' }); // expired at 00:05
    const worser = rutentQuote({ quoteId: 'q5', amountOut: '23800000' });
    const { route, rutent, quote } = await quoted([[worser]]);
    expect(
      await route.acceptRequote(quote, worse, {
        amountIn: '9900000',
        idempotencyKey: KEY,
        now: AFTER,
      }),
    ).toEqual({
      status: 'needs_acceptance',
      quote: worser,
      shownAmountDst: '24000000',
    });
    expect(rutent.accepted).toEqual([]);
  });

  it('refuses an accepted requote that spends more than arrived', async () => {
    const { route, rutent, quote } = await quoted([]);
    await expect(
      route.acceptRequote(quote, rutentQuote({ amountIn: '9900001' }), {
        amountIn: '9900000',
        idempotencyKey: KEY,
        now: BEFORE,
      }),
    ).rejects.toBeInstanceOf(BloqueConfigError);
    expect(rutent.accepted).toEqual([]);
  });

  it('refuses a bad amountIn or a missing key with a config error', async () => {
    const { route, rutent, quote } = await quoted([]);
    for (const amountIn of ['', 'abc', '0', '-1']) {
      await expect(
        route.placeRutentPart(quote, { amountIn, idempotencyKey: KEY }),
      ).rejects.toBeInstanceOf(BloqueConfigError);
    }
    await expect(
      route.placeRutentPart(quote, {
        amountIn: '9900000',
        idempotencyKey: '',
        now: BEFORE,
      }),
    ).rejects.toThrow('idempotencyKey');
    expect(rutent.accepted).toEqual([]);
  });

  it('a retry with the same key and quote gets the first order back', async () => {
    const { route, rutent, quote } = await quoted([]);
    const options = { amountIn: '9900000', idempotencyKey: KEY, now: BEFORE };
    const first = await route.placeRutentPart(quote, options);
    const retry = await route.placeRutentPart(quote, options);
    expect(retry).toEqual(first);
    expect(rutent.accepted).toEqual(['q1']); // one order
  });

  it('a retry after a lost answer reads the first order back, never placing twice', async () => {
    const { route, rutent, quote } = await quoted([
      [rutentQuote({ quoteId: 'q7', amountOut: '24000002' })],
    ]);
    await route.placeRutentPart(quote, {
      amountIn: '9900000',
      idempotencyKey: KEY,
      now: BEFORE,
    });
    // the caller missed the answer; on retry the first quote has expired
    expect(
      await route.placeRutentPart(quote, {
        amountIn: '9900000',
        idempotencyKey: KEY,
        now: AFTER,
      }),
    ).toMatchObject({
      status: 'placed',
      rutentOrderId: 'order-q1',
      placedQuoteId: 'q1',
    });
    expect(rutent.accepted).toEqual(['q1']); // still one order
    expect(rutent.asked).toHaveLength(1); // and no re-quote
  });

  it('no route now leaves the value where it is', async () => {
    const { route, rutent, quote } = await quoted([[]]);
    expect(
      await route.placeRutentPart(quote, {
        amountIn: '9900000',
        idempotencyKey: KEY,
        now: AFTER,
      }),
    ).toEqual({ status: 'no_route' });
    expect(rutent.accepted).toEqual([]);
  });

  it('reads rutent status through the port', async () => {
    const { route } = await quoted([]);
    expect(await route.rutentStatus('o1')).toEqual({
      orderId: 'o1',
      state: 'in_progress',
    });
  });
});
