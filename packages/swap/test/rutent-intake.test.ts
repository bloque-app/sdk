import { describe, expect, it } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:https';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BloqueConfigError } from '@bloque/sdk-core';
import type { RutentQuoteRequest } from '../src/route/types';
import type { RutentCorridorConfig, RutentTransport } from '../src/rutent';
import {
  placementKey,
  RutentIntakeClient,
  RutentMalformedRequestError,
  RutentNotToldError,
  RutentProtocolError,
  RutentRefusedError,
  RutentSessionRefusedError,
  RutentTransportError,
  RutentUnavailableError,
} from '../src/rutent';

const F = join(import.meta.dir, 'fixtures/rutent-intake/valid');
const FI = join(import.meta.dir, 'fixtures/rutent-intake/invalid');
// biome-ignore lint/suspicious/noExplicitAny: fixtures are plain JSON
const fx = (name: string): any =>
  JSON.parse(readFileSync(join(F, `${name}.json`), 'utf8'));

const FROM = { medium: 'co-ach', asset: 'COP/2' };
const TO = { medium: 'polygon', asset: 'USDC/6' };
const CORRIDOR: RutentCorridorConfig = {
  from: FROM,
  to: TO,
  fromNode: { network: 'co-ach' },
  toNode: { network: 'polygon' },
  originReserve: 'bank-co',
  destinationReserve: 'chain-reserve',
  parties: {
    requester: 'party-12',
    beneficiary: 'party-34',
    payer: 'party-12',
  },
};
const REQUEST: RutentQuoteRequest = {
  from: FROM,
  to: TO,
  amount: '100000000',
  fromAccount: 'acct-1',
  toAccount: '0x52908400098527886E0F7030069857D2E4169EE7',
};
const DIGEST = fx('accept-request-of-the-quote-shown').quote;

type Reply = [number, unknown];
// biome-ignore lint/suspicious/noExplicitAny: request bodies are plain JSON
type Call = { path: string; body: any };

function fake(replies: Record<string, Reply[]>) {
  const calls: Call[] = [];
  const transport: RutentTransport = async (path, body) => {
    calls.push({ path, body: JSON.parse(body) });
    const next = replies[path]?.shift();
    if (!next) throw new Error(`no reply for ${path}`);
    return { status: next[0], body: JSON.stringify(next[1]) };
  };
  const client = new RutentIntakeClient({
    baseUrl: 'https://intake.invalid',
    corridors: [CORRIDOR],
    transport,
    newKey: () => 'integrator-order-0001',
    now: () => new Date('2026-12-03T15:00:00Z'),
  });
  return { client, calls };
}

const happy = (): Record<string, Reply[]> => ({
  '/v1/open_session': [[200, fx('session-told-opened')]],
  '/v1/open': [
    [
      200,
      {
        told: 'exists',
        order: 'ord-26',
        status: { status: 'outcome_to_come' },
      },
    ],
  ],
  '/v1/quote': [[200, fx('told-exists-quoted')]],
});

describe('RutentIntakeClient', () => {
  it('opens a session, opens an order and quotes it', async () => {
    const { client, calls } = fake(happy());
    const quotes = await client.quote(REQUEST);

    expect(calls.map((c) => c.path)).toEqual([
      '/v1/open_session',
      '/v1/open',
      '/v1/quote',
    ]);
    // A session id new on every attempt, under the order's key.
    const session = calls[0].body.session;
    expect(session).toMatch(/^s\.integrator-order-0001\.[0-9a-f]{32}$/);
    expect(session.length).toBeLessThanOrEqual(128);
    expect(calls[0].body).toEqual({
      session,
      account: 'acct-1',
      until: '2026-12-03T15:14:00.000Z',
    });
    // The body matches the contract's own fixture, save the session id.
    expect(calls[1].body).toEqual({
      ...fx('open-request-without-needs-or-inputs'),
      session,
    });
    expect(calls[2].body).toEqual({ order: 'ord-26' });

    expect(quotes).toHaveLength(1);
    expect(quotes[0]).toMatchObject({
      amountIn: '100000000',
      amountOut: '24775400',
      feesOnTop: '224600',
      validUntil: '2026-12-03T15:05:00Z',
    });
  });

  it('sends the digest back exactly as told, never recomputed', async () => {
    const { client, calls } = fake({
      ...happy(),
      '/v1/accept': [[200, fx('told-exists-accepted')]],
    });
    const [quote] = await client.quote(REQUEST);
    const placed = await client.accept(quote.quoteId, {
      idempotencyKey: 'swap-1',
    });

    expect(calls[3].path).toBe('/v1/accept');
    expect(calls[3].body).toEqual(fx('accept-request-of-the-quote-shown'));
    expect(JSON.stringify(calls[3].body.quote)).toBe(JSON.stringify(DIGEST));
    expect(placed.quoteId).toBe(quote.quoteId);
    expect(placed.orderId).toBe('integrator-order-0001|ord-26');
    // the key lives only in open
    expect(JSON.stringify(calls[3].body)).not.toContain(
      'integrator-order-0001',
    );
  });

  it('a repeat accept after a lost answer returns the same order', async () => {
    const { client } = fake({
      ...happy(),
      '/v1/accept': [
        [200, fx('told-exists-accepted')],
        [200, fx('told-exists-accepted')],
      ],
    });
    const [quote] = await client.quote(REQUEST);
    const a = await client.accept(quote.quoteId, { idempotencyKey: 'k' });
    const b = await client.accept(quote.quoteId, { idempotencyKey: 'k' });
    expect(b).toEqual(a);
  });

  it('a repeat open under the same key returns the first order, already quoted', async () => {
    const replies = happy();
    replies['/v1/open'] = [[200, fx('told-exists-quoted')]];
    const { client } = fake(replies);
    const [quote] = await client.quote(REQUEST);
    expect(
      quote.quoteId.startsWith(
        'integrator-order-0001|ord-26|2026-12-03T15:05:00Z|sha-256|',
      ),
    ).toBe(true);
  });

  it('maps conflicting to a typed error carrying the first order', async () => {
    const replies = happy();
    replies['/v1/open'] = [
      [200, fx('not-told-conflicting-with-the-order-the-key-opened')],
    ];
    const { client } = fake(replies);
    const err = await client.quote(REQUEST).catch((e) => e);
    expect(err).toBeInstanceOf(RutentNotToldError);
    expect(err.reason).toBe('conflicting');
    expect(err.order).toBe('ord-26');
  });

  it('resends the same call on unavailable', async () => {
    const replies = happy();
    replies['/v1/quote'] = [
      [200, fx('not-told-unavailable')],
      [200, fx('told-exists-quoted')],
    ];
    const { client, calls } = fake(replies);
    const quotes = await client.quote(REQUEST);
    expect(quotes).toHaveLength(1);
    const quoteCalls = calls.filter((c) => c.path === '/v1/quote');
    expect(quoteCalls).toHaveLength(2);
    expect(quoteCalls[1].body).toEqual(quoteCalls[0].body);
  });

  it('gives up after the retries with an unavailable error', async () => {
    const replies = happy();
    replies['/v1/quote'] = Array.from(
      { length: 3 },
      () => [200, fx('not-told-unavailable')] as Reply,
    );
    const { client } = fake(replies);
    await expect(client.quote(REQUEST)).rejects.toBeInstanceOf(
      RutentUnavailableError,
    );
  });

  it('reads the order by its key after a lost accept answer', async () => {
    const { client, calls } = fake({
      ...happy(),
      '/v1/accept': [[200, fx('told-exists-accepted')]],
      '/v1/told': [[200, fx('told-exists-accepted')]],
    });
    const [quote] = await client.quote(REQUEST);
    const { orderId } = await client.accept(quote.quoteId, {
      idempotencyKey: 'k',
    });
    const status = await client.status(orderId);
    expect(calls.at(-1)).toEqual({
      path: '/v1/told',
      body: { key: 'integrator-order-0001' },
    });
    expect(status).toEqual({ orderId, state: 'accepted' });
  });

  it('reports every status, with its wait or class as the reason', async () => {
    const waiting = {
      told: 'exists',
      order: 'o',
      status: { status: 'waiting', wait: 'owner_changed' },
    };
    const { client } = fake({
      '/v1/told': [
        [200, waiting],
        [200, fx('told-exists-that-cant-proceed')],
        [200, fx('told-exists-with-its-outcome-to-come')],
      ],
    });
    expect(await client.status('k|o')).toEqual({
      orderId: 'k|o',
      state: 'waiting_for_customer',
      reason: 'owner_changed',
    });
    const stuck = await client.status('k|o');
    expect(stuck.state).toBe('cant_proceed');
    expect(stuck.reason).toBe(fx('told-exists-that-cant-proceed').status.class);
    expect(await client.status('k|o')).toEqual({
      orderId: 'k|o',
      state: 'opened',
    });
  });

  it("reads intake 2.0.0's delivered, stuck and settled-back statuses", async () => {
    const delivered = fx('told-exists-delivered');
    const stuck = fx('told-exists-stuck');
    const settled = fx('told-exists-stuck-settled');
    const { client } = fake({
      '/v1/told': [
        [200, delivered],
        [200, stuck],
        [200, settled],
        [200, { told: 'exists', order: 'o', status: { status: 'teleported' } }],
      ],
    });
    expect(await client.status('k|ord-27')).toEqual({
      orderId: 'k|ord-27',
      state: 'completed',
      evidence: delivered.status.evidence,
      at: delivered.status.at,
    });
    expect(await client.status('k|ord-28')).toEqual({
      orderId: 'k|ord-28',
      state: 'stuck',
      reason: stuck.status.class,
    });
    expect(await client.status('k|ord-28')).toEqual({
      orderId: 'k|ord-28',
      state: 'returned_to_origin',
      reason: settled.status.class,
      evidence: settled.status.resolution.evidence,
      at: settled.status.resolution.at,
    });
    // 2.0.0's list is closed: an unknown tag is rutent's breaking change.
    await expect(client.status('k|o')).rejects.toBeInstanceOf(
      RutentProtocolError,
    );
  });

  it('refuses an outcome without its evidence or time, or settled elsewhere', async () => {
    const settled = fx('told-exists-stuck-settled');
    const resolved = (resolution: Record<string, unknown>) => ({
      ...settled,
      status: {
        ...settled.status,
        resolution: { ...settled.status.resolution, ...resolution },
      },
    });
    const { client } = fake({
      '/v1/told': [
        [
          200,
          JSON.parse(
            readFileSync(
              join(FI, 'told-exists-delivered-without-its-evidence.json'),
              'utf8',
            ),
          ),
        ],
        [200, resolved({ at: '' })],
        [200, resolved({ to: 'destination' })],
      ],
    });
    for (let i = 0; i < 3; i++) {
      await expect(client.status('k|ord-28')).rejects.toBeInstanceOf(
        RutentProtocolError,
      );
    }
  });

  it('a repeat accept on an order that has started reads as placed', async () => {
    const started = (status: Record<string, unknown>) => [
      200,
      { told: 'exists', order: 'ord-26', status },
    ];
    const { client } = fake({
      '/v1/accept': [
        started(fx('told-exists-delivered').status) as Reply,
        started(fx('told-exists-stuck').status) as Reply,
        started(fx('told-exists-stuck-settled').status) as Reply,
      ],
    });
    const quoteId = `k|ord-26|2026-12-03T15:05:00Z|${DIGEST.algorithm}|${DIGEST.value}`;
    for (let i = 0; i < 3; i++) {
      expect(
        await client.accept(quoteId, { idempotencyKey: 'swaps-1' }),
      ).toEqual({ orderId: 'k|ord-26', quoteId });
    }
  });

  it('reports an order handed on as its own state, with its linked orders', async () => {
    const handed = fx('told-exists-handed-on');
    const part = fx('told-exists-stuck-with-a-part-handed-on');
    const settled = fx('told-exists-stuck-settled');
    const { client } = fake({
      '/v1/told': [
        [200, handed],
        [200, part],
        [
          200,
          {
            ...settled,
            status: { ...settled.status, linked_orders: ['ord-29'] },
          },
        ],
      ],
    });
    expect(await client.status('k|ord-28')).toEqual({
      orderId: 'k|ord-28',
      state: 'handed_on',
      linkedOrders: handed.status.linked_orders,
    });
    expect(await client.status('k|ord-28')).toEqual({
      orderId: 'k|ord-28',
      state: 'stuck',
      reason: part.status.class,
      linkedOrders: part.status.linked_orders,
    });
    expect(await client.status('k|ord-28')).toMatchObject({
      state: 'returned_to_origin',
      linkedOrders: ['ord-29'],
    });
  });

  it('refuses a handed-on or linked order list that names no order', async () => {
    const handed = (linked_orders: unknown) => [
      200,
      {
        told: 'exists',
        order: 'ord-28',
        status: { status: 'handed_on', linked_orders },
      },
    ];
    const stuck = fx('told-exists-stuck');
    const { client } = fake({
      '/v1/told': [
        handed(undefined) as Reply,
        handed([]) as Reply,
        handed('ord-29') as Reply,
        handed(['']) as Reply,
        handed([29]) as Reply,
        [200, { ...stuck, status: { ...stuck.status, linked_orders: [] } }],
      ],
    });
    for (let i = 0; i < 6; i++) {
      await expect(client.status('k|ord-28')).rejects.toThrow('linked orders');
    }
  });

  it('an order handed on has started: it reads as placed and is not opened again', async () => {
    const handed = fx('told-exists-handed-on');
    const quoteId = `k|ord-28|2026-12-03T15:05:00Z|${DIGEST.algorithm}|${DIGEST.value}`;
    const { client, calls } = fake({
      '/v1/accept': [[200, handed]],
      '/v1/told': [
        [200, handed],
        [200, handed],
      ],
    });
    expect(await client.accept(quoteId, { idempotencyKey: 's-1' })).toEqual({
      orderId: 'k|ord-28',
      quoteId,
    });
    const orderId = `${placementKey('s-1')}|ord-28`;
    expect(
      await client.placed({ idempotencyKey: 's-1', quoteIds: [] }),
    ).toEqual({ orderId, quoteId: orderId });
    await expect(
      client.quote({ ...REQUEST, placementKey: 's-1' }),
    ).rejects.toThrow('already placed');
    expect(calls.map((c) => c.path)).toEqual([
      '/v1/accept',
      '/v1/told',
      '/v1/told',
    ]);
  });

  it('a state it does not know is an error that names it', async () => {
    const { client } = fake({
      '/v1/told': [
        [200, { told: 'exists', order: 'o', status: { status: 'teleported' } }],
      ],
    });
    await expect(client.status('k|o')).rejects.toThrow('teleported');
  });

  it('reads past optional fields it does not know', async () => {
    const extra = {
      payer_instructions: [{ part: 0, instruction: {} }],
      a_later_field: 'x',
    };
    const a = happy();
    const quoted = fx('told-exists-quoted');
    const accepted = fx('told-exists-accepted');
    a['/v1/quote'] = [
      [200, { ...quoted, status: { ...quoted.status, ...extra } }],
    ];
    a['/v1/told'] = [
      [200, { ...accepted, status: { ...accepted.status, ...extra } }],
    ];
    const { client } = fake(a);
    expect(await client.quote(REQUEST)).toHaveLength(1);
    expect(await client.status('k|ord-26')).toEqual({
      orderId: 'k|ord-26',
      state: 'accepted',
    });
  });

  it('a placement opens its own order once; a retry quotes that order, no second session', async () => {
    const a = happy();
    a['/v1/told'] = [
      [200, { not_told: 'no_such_order' }],
      [200, fx('told-exists-quoted')],
    ];
    a['/v1/quote'].push([200, fx('told-exists-quoted')]);
    const { client, calls } = fake(a);
    const placing = { ...REQUEST, placementKey: 'swaps-order-7' };
    await client.quote(placing);
    await client.quote(placing);
    expect(calls.map((c) => c.path)).toEqual([
      '/v1/told',
      '/v1/open_session',
      '/v1/open',
      '/v1/quote',
      '/v1/told',
      '/v1/quote',
    ]);
    const key = placementKey('swaps-order-7');
    expect(calls[0].body).toEqual({ key });
    expect(calls[2].body.key).toBe(key);
    expect(calls[4].body).toEqual({ key });
    // The key is the placement's id hashed, inside intake's grammar
    expect(key).toMatch(/^p-[0-9a-f]{64}$/);
    expect(key).not.toContain('swaps-order-7');
    expect(placementKey('swaps-order-8')).not.toBe(key);
  });

  it("reports open's cant_proceed with its class and never quotes that order", async () => {
    const refused = (cls: string) => ({
      told: 'exists',
      order: 'ord-26',
      status: { status: 'cant_proceed', class: cls },
    });
    const { client, calls } = fake({
      '/v1/open_session': [
        [200, fx('session-told-opened')],
        [200, fx('session-told-opened')],
      ],
      '/v1/open': [
        [200, refused('destination_refused')],
        [200, fx('told-exists-that-cant-proceed')],
      ],
    });
    const refusal = await client.quote(REQUEST).catch((e) => e);
    expect(refusal).toBeInstanceOf(RutentRefusedError);
    expect(refusal.refusal).toBe('destination_refused');
    // A no-route class is no quotes, not an error.
    expect(await client.quote(REQUEST)).toEqual([]);
    expect(calls.map((c) => c.path)).toEqual([
      '/v1/open_session',
      '/v1/open',
      '/v1/open_session',
      '/v1/open',
    ]);
  });

  it("a placement whose order can't proceed reports it and never quotes it", async () => {
    const told = (cls: string) => ({
      told: 'exists',
      order: 'ord-26',
      status: { status: 'cant_proceed', class: cls },
    });
    const { client, calls } = fake({
      '/v1/told': [
        [200, told('destination_refused')],
        [200, fx('told-exists-that-cant-proceed')],
      ],
    });
    const placing = { ...REQUEST, placementKey: 'swaps-order-7' };
    const refusal = await client.quote(placing).catch((e) => e);
    expect(refusal).toBeInstanceOf(RutentRefusedError);
    expect(refusal.refusal).toBe('destination_refused');
    expect(await client.quote(placing)).toEqual([]);
    expect(calls.map((c) => c.path)).toEqual(['/v1/told', '/v1/told']);
  });

  it('never quotes again an order its placement key already started', async () => {
    const { client, calls } = fake({
      '/v1/told': [
        [
          200,
          {
            told: 'exists',
            order: 'ord-26',
            status: { status: 'accepted', acceptance: 'acc-1' },
          },
        ],
      ],
    });
    await expect(
      client.quote({ ...REQUEST, placementKey: 'swaps-order-7' }),
    ).rejects.toBeInstanceOf(RutentProtocolError);
    expect(calls.map((c) => c.path)).toEqual(['/v1/told']);
  });

  it('opens nothing when the placement read answers any refusal but no_such_order', async () => {
    const { client, calls } = fake({
      '/v1/told': [[200, { not_told: 'not_permitted' }]],
    });
    await expect(
      client.quote({ ...REQUEST, placementKey: 'swaps-order-7' }),
    ).rejects.toBeInstanceOf(RutentNotToldError);
    expect(calls.map((c) => c.path)).toEqual(['/v1/told']);
  });

  it('a quote with no stated validity holds 60 s from when it was told', async () => {
    const unbounded = fx('told-exists-quoted');
    delete unbounded.status.valid_until;
    const { client } = fake({
      '/v1/quote': [
        [200, unbounded],
        [200, unbounded],
      ],
    });
    const quoteId = `k|ord-26|2026-12-03T14:00:00Z|${DIGEST.algorithm}|${DIGEST.value}`;
    const [q] = await client.requote(quoteId);
    // From now (15:00), not from the bound the old quote carried (14:00)
    expect(q.validUntil).toBe('2026-12-03T15:01:00.000Z');
    expect(q.quoteId.split('|')[2]).toBe('2026-12-03T15:01:00.000Z');
  });

  it('requote() prices the same order again, with no session or open', async () => {
    const { client, calls } = fake({
      '/v1/quote': [[200, fx('told-exists-quoted')]],
    });
    const quoteId = `k|ord-26|2026-12-03T15:05:00Z|${DIGEST.algorithm}|${DIGEST.value}`;
    const [q] = await client.requote(quoteId);
    expect(calls.map((c) => c.path)).toEqual(['/v1/quote']);
    expect(calls[0].body).toEqual({ order: 'ord-26' });
    expect(q.quoteId.startsWith('k|ord-26|')).toBe(true);
  });

  it("keeps sessions within rutent's 15 minutes", () => {
    const make = (sessionTtlSeconds?: number) => () =>
      new RutentIntakeClient({
        baseUrl: 'https://intake.invalid',
        corridors: [CORRIDOR],
        transport: async () => ({ status: 200, body: '{}' }),
        ...(sessionTtlSeconds === undefined ? {} : { sessionTtlSeconds }),
      });
    expect(make()).not.toThrow();
    expect(make(900)).not.toThrow();
    expect(make(1800)).toThrow(BloqueConfigError);
    expect(make(0)).toThrow(BloqueConfigError);
  });

  it('placed() finds a started order under the placement key or a quote key', async () => {
    const accepted = {
      told: 'exists',
      order: 'ord-26',
      status: { status: 'accepted', acceptance: 'acc-1' },
    };
    const quoteId = `shown-1|ord-25|2026-12-03T15:05:00Z|${DIGEST.algorithm}|${DIGEST.value}`;

    // Nothing under the placement key; the shown quote's order was accepted.
    const one = fake({
      '/v1/told': [
        [200, { not_told: 'no_such_order' }],
        [200, { ...accepted, order: 'ord-25' }],
      ],
    });
    expect(
      await one.client.placed({
        idempotencyKey: 'swaps-1',
        quoteIds: [quoteId],
      }),
    ).toEqual({ orderId: 'shown-1|ord-25', quoteId });
    expect(one.calls.map((c) => c.body.key)).toEqual([
      placementKey('swaps-1'),
      'shown-1',
    ]);

    // A re-quote's order, under the placement key, was accepted.
    const two = fake({ '/v1/told': [[200, accepted]] });
    const key = placementKey('swaps-1');
    expect(
      await two.client.placed({
        idempotencyKey: 'swaps-1',
        quoteIds: [quoteId],
      }),
    ).toEqual({ orderId: `${key}|ord-26`, quoteId: `${key}|ord-26` });

    // Only shown or quoted orders: nothing is placed yet.
    const three = fake({
      '/v1/told': [
        [200, { not_told: 'no_such_order' }],
        [200, fx('told-exists-quoted')],
      ],
    });
    expect(
      await three.client.placed({
        idempotencyKey: 'swaps-1',
        quoteIds: [quoteId],
      }),
    ).toBeUndefined();
  });

  it('names its errors so a minified build keeps them', () => {
    for (const E of [
      RutentMalformedRequestError,
      RutentNotToldError,
      RutentProtocolError,
      RutentRefusedError,
      RutentSessionRefusedError,
      RutentTransportError,
      RutentUnavailableError,
    ]) {
      // biome-ignore lint/suspicious/noExplicitAny: each takes its own arguments
      const e = new (E as any)('x', 'y');
      expect(e.name).toBe(E.name);
      expect(Object.hasOwn(e, 'name')).toBe(true);
    }
  });

  it('answers no quotes when the route has none, an error for other refusals', async () => {
    const a = happy();
    a['/v1/open'] = [[200, { told: 'refused', class: 'no_route_for_amount' }]];
    expect(await fake(a).client.quote(REQUEST)).toEqual([]);

    const b = happy();
    b['/v1/open'] = [[200, { told: 'refused', class: 'over_bound' }]];
    await expect(fake(b).client.quote(REQUEST)).rejects.toBeInstanceOf(
      RutentRefusedError,
    );
  });

  it('maps each not_told to a typed error and a session refusal', async () => {
    const { client } = fake({
      ...happy(),
      '/v1/accept': [
        [200, fx('not-told-not-the-quote-shown')],
        [200, fx('not-told-refused')],
      ],
    });
    const [quote] = await client.quote(REQUEST);
    const a = await client
      .accept(quote.quoteId, { idempotencyKey: 'k' })
      .catch((e) => e);
    expect(a).toBeInstanceOf(RutentNotToldError);
    expect(a.reason).toBe('not_the_quote_shown');
    const b = await client
      .accept(quote.quoteId, { idempotencyKey: 'k' })
      .catch((e) => e);
    expect(b.reason).toBe('refused');
    expect(typeof b.refusal).toBe('string');

    const s = happy();
    s['/v1/open_session'] = [[200, fx('session-told-refused-not-known')]];
    await expect(fake(s).client.quote(REQUEST)).rejects.toBeInstanceOf(
      RutentSessionRefusedError,
    );
  });

  it('keeps 400 and other failures apart', async () => {
    const a = happy();
    a['/v1/open'] = [[400, { error: 'bad' }]];
    await expect(fake(a).client.quote(REQUEST)).rejects.toBeInstanceOf(
      RutentMalformedRequestError,
    );
    const b = happy();
    b['/v1/open'] = [[503, {}]];
    await expect(fake(b).client.quote(REQUEST)).rejects.toBeInstanceOf(
      RutentTransportError,
    );
  });

  it('refuses a corridor it has no ids for, and ids it did not issue', async () => {
    const { client } = fake({});
    await expect(
      client.quote({ ...REQUEST, to: { medium: 'polygon', asset: 'USDT/6' } }),
    ).rejects.toBeInstanceOf(BloqueConfigError);
    await expect(
      client.accept('nonsense', { idempotencyKey: 'k' }),
    ).rejects.toBeInstanceOf(BloqueConfigError);
  });

  it('sends inputs, needs and the holder only when configured', async () => {
    const withNeeds = fx('open-request-with-needs-and-inputs');
    const calls: Call[] = [];
    const transport: RutentTransport = async (path, body) => {
      calls.push({ path, body: JSON.parse(body) });
      const reply = happy()[path]?.[0] as Reply;
      return { status: 200, body: JSON.stringify(reply[1]) };
    };
    const client = new RutentIntakeClient({
      baseUrl: 'https://intake.invalid',
      transport,
      newKey: () => 'integrator-order-0002',
      corridors: [
        {
          ...CORRIDOR,
          holder: 'party-9',
          parties: {
            ...CORRIDOR.parties,
            settlementAccountAt: 'chain-reserve',
          },
          inputs: withNeeds.inputs,
          needs: withNeeds.needs,
        },
      ],
    });
    await client.quote({ ...REQUEST, floor: '24000000' });
    expect(calls[0].body.holder).toBe('party-9');
    expect(calls[1].body).toEqual({
      ...withNeeds,
      session: calls[0].body.session,
    });
  });
});

describe('mutual TLS transport', () => {
  const openssl = (() => {
    try {
      execFileSync('openssl', ['version']);
      return true;
    } catch {
      return false;
    }
  })();

  (openssl ? it : it.skip)(
    'presents the client certificate to a real https server',
    async () => {
      const dir = mkdtempSync(join(tmpdir(), 'rutent-mtls-'));
      try {
        const sh = (...a: string[]) =>
          execFileSync('openssl', a, { cwd: dir, stdio: 'pipe' });
        sh(
          'req',
          '-x509',
          '-newkey',
          'rsa:2048',
          '-nodes',
          '-keyout',
          'ca.key',
          '-out',
          'ca.pem',
          '-subj',
          '/CN=test-ca',
          '-days',
          '1',
        );
        const leaf = (name: string, ext: string) => {
          sh(
            'req',
            '-newkey',
            'rsa:2048',
            '-nodes',
            '-keyout',
            `${name}.key`,
            '-out',
            `${name}.csr`,
            '-subj',
            `/CN=${name}`,
          );
          execFileSync('sh', ['-c', `printf '${ext}' > ${name}.ext`], {
            cwd: dir,
          });
          sh(
            'x509',
            '-req',
            '-in',
            `${name}.csr`,
            '-CA',
            'ca.pem',
            '-CAkey',
            'ca.key',
            '-CAcreateserial',
            '-out',
            `${name}.pem`,
            '-days',
            '1',
            '-extfile',
            `${name}.ext`,
          );
        };
        leaf('server', 'subjectAltName=DNS:localhost,IP:127.0.0.1');
        leaf('client', 'extendedKeyUsage=clientAuth');
        const read = (f: string) => readFileSync(join(dir, f), 'utf8');

        const seen: (string | undefined)[] = [];
        const server = createServer(
          {
            cert: read('server.pem'),
            key: read('server.key'),
            ca: read('ca.pem'),
            requestCert: true,
            rejectUnauthorized: true,
          },
          (req, res) => {
            seen.push(req.url);
            req.resume();
            res.setHeader('content-type', 'application/json');
            res.end(JSON.stringify(fx('session-told-opened')));
          },
        );
        await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
        const port = (server.address() as AddressInfo).port;
        try {
          const options = {
            baseUrl: `https://localhost:${port}`,
            ca: read('ca.pem'),
            corridors: [CORRIDOR],
            retries: 0,
          };
          // The server demands a certificate its CA signed.
          const client = new RutentIntakeClient({
            ...options,
            cert: read('client.pem'),
            key: read('client.key'),
          });
          // Only open_session is served; the next answer fails the shape.
          await client.quote(REQUEST).catch(() => undefined);
          expect(seen[0]).toBe('/v1/open_session');

          // It checks the server too: trusting another CA, it sends nothing.
          sh(
            'req',
            '-x509',
            '-newkey',
            'rsa:2048',
            '-nodes',
            '-keyout',
            'other.key',
            '-out',
            'other.pem',
            '-subj',
            '/CN=other-ca',
            '-days',
            '1',
          );
          const before = seen.length;
          const wary = new RutentIntakeClient({
            ...options,
            ca: read('other.pem'),
            cert: read('client.pem'),
            key: read('client.key'),
          });
          await expect(wary.quote(REQUEST)).rejects.toBeInstanceOf(
            RutentTransportError,
          );
          expect(seen).toHaveLength(before);
        } finally {
          server.close();
        }
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    },
  );
});
