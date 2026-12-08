// RouteClient over RutentIntakeClient over a stateful fake of rutent intake
// 1.0.0 (Bezent's review of #114, modelled on rutent's source at 880e0b5c /
// m4): open is idempotent per key+body; quote re-routes and shows a
// new digest; accept is per order (a repeat on an accepted order is told
// accepted) and does not check valid_until; open_session refuses a repeat id
// with another `until` (reissues) and a session longer than 900 s (bounded).
import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { RouteClient } from '../src/route/route-client';
import type {
  RouteContinuation,
  RouteCorridor,
  RutentQuote,
} from '../src/route/types';
import type { RutentTransport } from '../src/rutent';
import { RutentIntakeClient } from '../src/rutent';

function shownQuote(c: RouteContinuation): RutentQuote {
  if (c.status !== 'needs_acceptance') throw new Error(`got ${c.status}`);
  return c.quote;
}

function orderOf(c: RouteContinuation): string {
  if (c.status !== 'placed') throw new Error(`got ${c.status}`);
  return c.rutentOrderId;
}

function must<T>(v: T | undefined, what: string): T {
  if (v === undefined) throw new Error(`fake rutent: no ${what}`);
  return v;
}

const F = join(import.meta.dir, 'fixtures/rutent-intake/valid');
// biome-ignore lint/suspicious/noExplicitAny: fixtures
const fx = (n: string): any =>
  JSON.parse(readFileSync(join(F, `${n}.json`), 'utf8'));

const FROM = { medium: 'kusama', asset: 'BUSDC/6' };
const TO = { medium: 'polygon', asset: 'USDC/6' };
const CORRIDORS: RouteCorridor[] = [{ kind: 'rutent', from: FROM, to: TO }];

type Clock = { t: number };

function rutent(
  clock: Clock,
  opts: {
    quoteTtlMs?: number;
    shownOut?: () => string;
    /** rutent states no validity on its quotes (its contract allows it) */
    noValidity?: boolean;
  } = {},
) {
  const sessions = new Map<string, { account: string; until: string }>();
  const byKey = new Map<
    string,
    {
      order: string;
      body: string;
      // biome-ignore lint/suspicious/noExplicitAny: fixture JSON, reshaped per call
      status: any;
      digest?: string;
      amount: string;
    }
  >();
  const byOrder = new Map<string, string>();
  const acceptedOrders: string[] = [];
  let n = 0;
  let digestN = 0;
  const hooks: {
    beforeAccept?: (order: string) => Promise<void>;
    loseAccept?: (order: string) => 'before' | 'after' | undefined;
    /** answer `open` with an HTTP failure, after its session opened */
    failOpen?: () => boolean;
  } = {};
  const answer = (o: unknown) => ({ status: 200, body: JSON.stringify(o) });
  const exists = (k: string) => {
    const e = must(byKey.get(k), k);
    return { told: 'exists', order: e.order, status: e.status };
  };
  const transport: RutentTransport = async (path, raw) => {
    const b = JSON.parse(raw);
    switch (path) {
      case '/v1/open_session': {
        const s = sessions.get(b.session);
        const until = Date.parse(b.until);
        if (s && (s.account !== b.account || s.until !== b.until))
          return answer({ answer: 'refused', why: 'not_permitted' });
        if (!(until > clock.t && until - clock.t <= 900_000))
          return answer({ answer: 'refused', why: 'not_permitted' });
        sessions.set(b.session, { account: b.account, until: b.until });
        return answer({
          answer: 'opened',
          session: b.session,
          expires_at: b.until,
        });
      }
      case '/v1/open': {
        if (hooks.failOpen?.()) return { status: 503, body: 'down' };
        const { key, ...rest } = b;
        const body = JSON.stringify(rest);
        const e = byKey.get(key);
        if (e)
          return e.body === body
            ? answer(exists(key))
            : answer({ not_told: 'conflicting', order: e.order });
        const order = `ord-${++n}`;
        byKey.set(key, {
          order,
          body,
          status: { status: 'outcome_to_come' },
          amount: b.route.amount,
        });
        byOrder.set(order, key);
        return answer(exists(key));
      }
      case '/v1/quote': {
        const key = must(byOrder.get(b.order), b.order);
        const e = must(byKey.get(key), key);
        if (e.status.status === 'accepted') return answer(exists(key));
        const q = fx('told-exists-quoted').status;
        const digest = (++digestN).toString(16).padStart(64, '0');
        q.quote.order = e.order;
        q.quote.amount = e.amount;
        q.quote.price.amount_in = e.amount;
        if (opts.shownOut) q.quote.price.shown_out = opts.shownOut();
        q.digest = { algorithm: 'sha-256', value: digest };
        if (opts.noValidity) delete q.valid_until;
        else
          q.valid_until = new Date(
            clock.t + (opts.quoteTtlMs ?? 60_000),
          ).toISOString();
        e.status = q;
        e.digest = digest;
        return answer(exists(key));
      }
      case '/v1/accept': {
        const key = must(byOrder.get(b.order), b.order);
        const e = must(byKey.get(key), key);
        const lose = hooks.loseAccept?.(b.order);
        if (lose === 'before') throw new Error('socket hang up');
        if (hooks.beforeAccept) await hooks.beforeAccept(b.order);
        if (e.status.status !== 'accepted') {
          if (e.status.status !== 'quoted')
            return answer({ not_told: 'not_now' });
          if (e.digest !== b.quote.value)
            return answer({ not_told: 'not_the_quote_shown' });
          // rutent 1.0.0: no check of valid_until here (only a hold's)
          e.status = { status: 'accepted', acceptance: `acc-${e.order}` };
          acceptedOrders.push(e.order);
        }
        if (lose === 'after') throw new Error('socket hang up');
        return answer(exists(key));
      }
      case '/v1/told': {
        if (!byKey.has(b.key)) return answer({ not_told: 'no_such_order' });
        return answer(exists(b.key));
      }
    }
    throw new Error(`no ${path}`);
  };
  return { transport, acceptedOrders, hooks, byKey, sessions };
}

function setup(
  clock: Clock,
  opts: Parameters<typeof rutent>[1] = {},
  ttl: number | undefined = 600,
) {
  const r = rutent(clock, opts);
  let k = 0;
  const intake = new RutentIntakeClient({
    baseUrl: 'https://intake.invalid',
    transport: r.transport,
    ...(ttl == null ? {} : { sessionTtlSeconds: ttl }),
    newKey: () => `sdk-${++k}`,
    now: () => new Date(clock.t),
    corridors: [
      {
        from: FROM,
        to: TO,
        fromNode: { network: 'kusama' },
        toNode: { network: 'polygon' },
        originReserve: 'r-o',
        destinationReserve: 'r-d',
        parties: { requester: 'p1', beneficiary: 'p2', payer: 'p1' },
      },
    ],
  });
  const route = new RouteClient({
    swap: { findRates: async () => ({ rates: [] }) },
    rutent: intake,
    corridors: CORRIDORS,
  });
  return { r, route };
}

const PARAMS = {
  from: FROM,
  to: TO,
  amountSrc: '100000000',
  fromAccount: 'acct-1',
  toAccount: '0xabc',
};

describe('RouteClient over the intake client, against a stateful rutent', () => {
  it('the default session length is one rutent accepts', async () => {
    const clock = { t: Date.parse('2026-12-08T15:00:00Z') };
    const { route } = setup(clock, {}, null as unknown as undefined);
    const quote = await route.quote(PARAMS);
    expect(quote.amountDst).toBeDefined();
  });

  it('a lost accept answer on a placement, then a retry: one order', async () => {
    const clock = { t: Date.parse('2026-12-08T15:00:00Z') };
    const { r, route } = setup(clock);
    const quote = await route.quote(PARAMS);
    let first = true;
    r.hooks.loseAccept = () => {
      if (!first) return undefined;
      first = false;
      return 'after';
    };
    const opts = {
      amountIn: '99999999',
      idempotencyKey: 'swaps-order-1',
      now: new Date(clock.t),
    };
    await expect(route.placeRutentPart(quote, opts)).rejects.toThrow(
      'socket hang up',
    );
    const again = await route.placeRutentPart(quote, opts);
    expect(again.status).toBe('placed');
    expect(r.acceptedOrders).toHaveLength(1);
  });

  it('a placement retried before rutent recorded it: same order, no second session', async () => {
    const clock = { t: Date.parse('2026-12-08T15:00:00Z') };
    const { r, route } = setup(clock);
    const quote = await route.quote(PARAMS);
    let first = true;
    r.hooks.loseAccept = () => {
      if (!first) return undefined;
      first = false;
      return 'before';
    };
    const opts = {
      amountIn: '99999999',
      idempotencyKey: 'swaps-order-2',
      now: new Date(clock.t),
    };
    await expect(route.placeRutentPart(quote, opts)).rejects.toThrow(
      'socket hang up',
    );
    clock.t += 1000;
    const again = await route.placeRutentPart(quote, {
      ...opts,
      now: new Date(clock.t),
    });
    expect(again.status).toBe('placed');
    expect(r.acceptedOrders).toHaveLength(1);
    // the shown order and the placement's own: two orders opened, one accepted
    expect(r.byKey.size).toBe(2);
  });

  it('a user who accepts a worse price after it expired gets it priced again, then placed', async () => {
    const clock = { t: Date.parse('2026-12-08T15:00:00Z') };
    let out = 24775400;
    const { r, route } = setup(clock, { shownOut: () => String(out--) });
    const quote = await route.quote(PARAMS);
    const opts = {
      amountIn: '99999999',
      idempotencyKey: 'swaps-order-3',
      now: new Date(clock.t),
    };
    const c = await route.placeRutentPart(quote, opts);
    expect(c.status).toBe('needs_acceptance');
    clock.t += 120_000; // the user takes 2 minutes; the quote held 60 s
    const later = await route.acceptRequote(quote, shownQuote(c), {
      ...opts,
      now: new Date(clock.t),
    });
    expect(later.status).toBe('needs_acceptance'); // priced again, same order
    const placed = await route.acceptRequote(quote, shownQuote(later), {
      ...opts,
      now: new Date(clock.t),
    });
    expect(placed.status).toBe('placed');
    expect(r.acceptedOrders).toHaveLength(1);
    expect(r.byKey.size).toBe(2); // the shown order and the placement's own
  });

  it('a slow accept of the shown quote and a retry after it expired: one order', async () => {
    const clock = { t: Date.parse('2026-12-08T15:00:00Z') };
    const { r, route } = setup(clock);
    const quote = await route.quote(PARAMS); // valid until +60 s
    let release!: () => void;
    const gate = new Promise<void>((res) => {
      release = res;
    });
    let held = true;
    r.hooks.beforeAccept = async () => {
      if (held) {
        held = false;
        await gate; // rutent slow: the first accept isn't recorded yet
      }
    };
    const key = 'swaps-order-4';
    clock.t += 50_000; // first try: 10 s before expiry, same amount
    const a = route.placeRutentPart(quote, {
      amountIn: '100000000',
      idempotencyKey: key,
      now: new Date(clock.t),
    });
    await new Promise((res) => setTimeout(res, 5));
    clock.t += 30_000; // the retry comes after validUntil
    const b = await route.placeRutentPart(quote, {
      amountIn: '100000000',
      idempotencyKey: key,
      now: new Date(clock.t),
    });
    release();
    const ra = await a;
    expect(r.acceptedOrders).toHaveLength(1);
    expect(r.byKey.size).toBe(1); // the shown order, priced again; no other
    expect(orderOf(ra)).toBe(orderOf(b));
  });
  it('an open that failed after its session opened: the retry opens again and places one order', async () => {
    const clock = { t: Date.parse('2026-12-08T15:00:00Z') };
    const { r, route } = setup(clock);
    const quote = await route.quote(PARAMS);
    let first = true;
    r.hooks.failOpen = () => {
      if (!first) return false;
      first = false;
      return true;
    };
    const opts = {
      amountIn: '99999999', // what arrived differs: the placement's own order
      idempotencyKey: 'swaps-order-5',
      now: new Date(clock.t),
    };
    await expect(route.placeRutentPart(quote, opts)).rejects.toThrow('503');
    for (const step of [1000, 1000]) {
      clock.t += step; // a later `until` on each try
      const again = await route.placeRutentPart(quote, {
        ...opts,
        now: new Date(clock.t),
      });
      expect(again.status).toBe('placed');
    }
    expect(r.acceptedOrders).toHaveLength(1);
  });

  it('a worse price with no stated validity can still be accepted', async () => {
    const clock = { t: Date.parse('2026-12-08T15:00:00Z') };
    let out = 24775400;
    const { r, route } = setup(clock, {
      noValidity: true,
      shownOut: () => String(out--),
    });
    const quote = await route.quote(PARAMS);
    clock.t += 61_000; // past the 60 s the shown quote holds
    const opts = {
      amountIn: '100000000',
      idempotencyKey: 'swaps-order-6',
      now: new Date(clock.t),
    };
    const c = await route.placeRutentPart(quote, opts);
    expect(c.status).toBe('needs_acceptance');
    clock.t += 1000; // the user accepts a second later
    const placed = await route.acceptRequote(quote, shownQuote(c), {
      ...opts,
      now: new Date(clock.t),
    });
    expect(placed.status).toBe('placed');
    expect(r.acceptedOrders).toHaveLength(1);
  });
});
