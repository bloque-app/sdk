import { createHash, randomUUID } from 'node:crypto';
import { BloqueConfigError } from '@bloque/sdk-core';
import type {
  RouteEndpoint,
  RutentOrderStatus,
  RutentPort,
  RutentQuote,
  RutentQuoteRequest,
} from '../route/types';
import {
  RutentMalformedRequestError,
  RutentNotToldError,
  RutentOrderWaitingError,
  RutentProtocolError,
  RutentRefusedError,
  RutentSessionRefusedError,
  RutentTransportError,
  RutentUnavailableError,
} from './errors';
import { httpsTransport } from './https-transport';
import type {
  RutentCorridorConfig,
  RutentIntakeOptions,
  RutentTransport,
} from './types';

interface Digest {
  algorithm: string;
  value: string;
}

// biome-ignore lint/suspicious/noExplicitAny: answers are checked by tag below
type Json = any;

/** Refusal classes meaning "no route": the port answers with no quotes. */
const NO_ROUTE = new Set(['no_route_for_amount', 'no_route_right_now']);

const SEP = '|';

/**
 * How long a quote holds when rutent states no validity (its contract allows
 * that). The bound only decides when this client quotes again: intake 2.0.0's
 * `accept` doesn't read validity, and a re-quote prices the same order.
 */
const UNSTATED_VALIDITY_SECONDS = 60;

/**
 * An outcome's evidence and time. Both are required by intake 2.0.0: an
 * answer without them is never read as a finished order.
 */
function outcome(evidence: unknown, at: unknown) {
  if (typeof evidence !== 'string' || !evidence) {
    throw new RutentProtocolError('told answered an outcome without evidence');
  }
  if (typeof at !== 'string' || !at) {
    throw new RutentProtocolError('told answered an outcome without its time');
  }
  return { evidence, at };
}

/** The orders a status names: at least one id. */
function linkedOrders(ids: unknown): string[] {
  if (
    !Array.isArray(ids) ||
    ids.length === 0 ||
    !ids.every((id) => typeof id === 'string' && id)
  ) {
    throw new RutentProtocolError('told answered no usable linked orders');
  }
  return ids;
}

/** Statuses of an order that has started: accept placed it. */
const STARTED = new Set(['accepted', 'delivered', 'stuck', 'handed_on']);

/**
 * The intake key for a placement: the same for every retry of one placement,
 * inside intake's identifier grammar (1–128 of `A-Z a-z 0-9 . _ : -`).
 */
export function placementKey(idempotencyKey: string): string {
  if (!idempotencyKey) {
    throw new BloqueConfigError('idempotencyKey is required');
  }
  return `p-${createHash('sha256').update(idempotencyKey).digest('hex')}`;
}

const parseAsset = (asset: string) => {
  const [id, decimals] = asset.split('/');
  if (!id || decimals === undefined || !/^\d+$/.test(decimals)) {
    throw new BloqueConfigError(`Asset "${asset}" must look like "COP/2"`);
  }
  return { id, decimals: Number(decimals) };
};

const same = (a: RouteEndpoint, b: RouteEndpoint) =>
  a.medium === b.medium && a.asset === b.asset;

/** A quote id: `key|order|bound|algorithm|digest`, as `quoteOrder` made it. */
function parseQuoteId(quoteId: string) {
  const [key, order, bound, algorithm, value] = split(quoteId, 5, 'quoteId');
  return { key, order, bound, algorithm, value };
}

function split(id: string, parts: number, what: string): string[] {
  const out = id.split(SEP);
  if (out.length !== parts || out.some((p) => !p)) {
    throw new BloqueConfigError(`${what} "${id}" isn't one this client issued`);
  }
  return out;
}

/**
 * `RutentPort` over rutent's intake contract 2.0.0 (mutual TLS, Node only).
 *
 * - `quote()`: `open_session`, `open`, `quote`. The key is fresh for a quote
 *   shown. With `placementKey` it is the placement's own key: `told` first,
 *   and the order is opened only if it doesn't exist yet, so a retry quotes
 *   the same order again. The quote's id carries what `accept` needs:
 *   `key|order|validUntil|algorithm|digest`. Opaque; keep it server-side.
 * - `requote()`: `quote` on the order a quote id names.
 * - `accept()`: `accept` with the digest exactly as told. Safe to repeat; an
 *   order that has started (accepted, delivered, stuck, handed on) reads as
 *   placed.
 *   The id it returns is `key|order`, so `status()` can `told` by key.
 * - `placed()`: `told` under the placement's key and each quote's key; the
 *   first order that has started is the placement.
 * - `status()`: `told` by key.
 */
export class RutentIntakeClient implements RutentPort {
  private readonly send: RutentTransport;
  private readonly corridors: RutentCorridorConfig[];
  private readonly ttl: number;
  private readonly retries: number;
  private readonly newKey: () => string;
  private readonly now: () => Date;

  constructor(options: RutentIntakeOptions) {
    this.send =
      options.transport ??
      (() => {
        if (!options.cert || !options.key) {
          throw new BloqueConfigError(
            'cert and key are required: the client certificate names the caller',
          );
        }
        return httpsTransport(options);
      })();
    this.corridors = options.corridors;
    // rutent's policy bounds a session to 15 minutes; keep a margin for clocks.
    this.ttl = options.sessionTtlSeconds ?? 840;
    if (!(this.ttl > 0 && this.ttl <= 900)) {
      throw new BloqueConfigError(
        'sessionTtlSeconds must be between 1 and 900 (rutent bounds a session to 15 minutes)',
      );
    }
    this.retries = options.retries ?? 2;
    this.newKey = options.newKey ?? (() => `sdk-${randomUUID()}`);
    this.now = options.now ?? (() => new Date());
  }

  async quote(request: RutentQuoteRequest): Promise<RutentQuote[]> {
    const corridor = this.corridors.find(
      (c) => same(c.from, request.from) && same(c.to, request.to),
    );
    if (!corridor) {
      throw new BloqueConfigError(
        `No rutent corridor configured for ${request.from.medium} to ${request.to.medium}`,
      );
    }
    if (request.placementKey) {
      // A placement's own order: open it once. A retry finds it and quotes it
      // again, with no second session (rutent refuses a repeated session id
      // with another `until`).
      const key = placementKey(request.placementKey);
      const prior = await this.call('told', { key });
      if (prior.not_told !== 'no_such_order') {
        const told = this.existing(prior, 'told');
        if (STARTED.has(told.status?.status)) {
          throw new RutentProtocolError(
            'an order is already placed under this placement key',
          );
        }
        if (told.status?.status === 'cant_proceed') {
          if (NO_ROUTE.has(told.status.class)) return [];
          this.notQuoted(told.status);
        }
        return this.quoteOrder(key, told.order);
      }
      return this.openAndQuote(key, corridor, request);
    }
    return this.openAndQuote(this.newKey(), corridor, request);
  }

  async requote(quoteId: string): Promise<RutentQuote[]> {
    const { key, order } = parseQuoteId(quoteId);
    return this.quoteOrder(key, order);
  }

  private async openAndQuote(
    key: string,
    corridor: RutentCorridorConfig,
    request: RutentQuoteRequest,
  ): Promise<RutentQuote[]> {
    // A new session id on every attempt: rutent refuses a known session id
    // with another `until`, so a retry after a failed `open` would otherwise
    // be refused for good. No order exists under the key yet; two first
    // attempts at once get `conflicting` on `open`, and their retry finds
    // the order with `told`.
    const session = `s.${key}.${randomUUID().replaceAll('-', '')}`;
    const until = new Date(this.now().getTime() + this.ttl * 1000);
    const opened = await this.call('open_session', {
      session,
      account: request.fromAccount,
      ...(corridor.holder ? { holder: corridor.holder } : {}),
      until: until.toISOString(),
    });
    if (opened.answer === 'refused') {
      throw new RutentSessionRefusedError(String(opened.why));
    }
    if (opened.answer !== 'opened') throw this.unexpected('open_session');

    const route = {
      from: this.endpoint(corridor.fromNode, corridor.from),
      to: this.endpoint(corridor.toNode, corridor.to),
      amount: request.amount,
      objective: corridor.objective ?? { kind: 'lowest_total_cost' },
      ...(request.floor ? { floor: request.floor } : {}),
    };
    const p = corridor.parties;
    const open = await this.call('open', {
      key,
      parties: {
        requester: p.requester,
        beneficiary: p.beneficiary,
        ...(p.settlementAccountAt
          ? { settlement_account_at: p.settlementAccountAt }
          : {}),
        payer: p.payer,
      },
      origin_reserve: corridor.originReserve,
      session,
      destination: {
        reserve: corridor.destinationReserve,
        node: corridor.toNode,
        account: request.toAccount,
      },
      route,
      ...(corridor.inputs && Object.keys(corridor.inputs).length > 0
        ? { inputs: corridor.inputs }
        : {}),
      ...(corridor.needs && corridor.needs.length > 0
        ? { needs: corridor.needs }
        : {}),
    });
    const order = this.existing(open, 'open');
    if (!order) return [];
    if (STARTED.has(order.status?.status)) {
      throw new RutentProtocolError(
        'an order is already placed under this placement key',
      );
    }
    // An order that can't proceed is told so by `open` itself: quoting it
    // would only answer `not_now` and lose the reason. (A no-route class
    // already reads as no quotes, above.)
    if (order.status?.status === 'cant_proceed') this.notQuoted(order.status);
    return this.quoteOrder(key, order.order);
  }

  /** `quote` on an order: a new quote on the same order, never a new order. */
  private async quoteOrder(key: string, order: string): Promise<RutentQuote[]> {
    const shown = this.existing(await this.call('quote', { order }), 'quote');
    if (!shown) return [];
    const status = shown.status;
    if (status.status !== 'quoted') this.notQuoted(status);
    const digest: Digest = status.digest;
    const q = status.quote;
    // Absent when rutent states no validity: a short bound from now, so the
    // price can be accepted before this client quotes again.
    const validUntil =
      status.valid_until ??
      new Date(
        this.now().getTime() +
          Math.min(this.ttl, UNSTATED_VALIDITY_SECONDS) * 1000,
      ).toISOString();
    return [
      {
        quoteId: [
          key,
          shown.order,
          validUntil,
          digest.algorithm,
          digest.value,
        ].join(SEP),
        amountIn: q.amount,
        amountOut: q.price.shown_out,
        feesOnTop: q.price.difference,
        validUntil,
      },
    ];
  }

  async accept(
    quoteId: string,
    _options: { idempotencyKey: string },
  ): Promise<{ orderId: string; quoteId: string }> {
    const { key, order, algorithm, value } = parseQuoteId(quoteId);
    const told = this.existing(
      await this.call('accept', { order, quote: { algorithm, value } }),
      'accept',
    );
    if (!told) {
      throw new RutentProtocolError('accept answered a refusal with no order');
    }
    const status = told.status;
    // A repeat on an order that has started (accepted, then delivered or
    // stuck) is the same placement, not a failed one.
    if (STARTED.has(status.status)) {
      return { orderId: [key, told.order].join(SEP), quoteId };
    }
    return this.notAccepted(status);
  }

  async placed(options: {
    idempotencyKey: string;
    quoteIds: string[];
  }): Promise<{ orderId: string; quoteId: string } | undefined> {
    const candidates = new Map<string, string | undefined>();
    candidates.set(placementKey(options.idempotencyKey), undefined);
    for (const quoteId of options.quoteIds) {
      const { key } = parseQuoteId(quoteId);
      candidates.set(key, quoteId);
    }
    for (const [key, quoteId] of candidates) {
      const answer = await this.call('told', { key });
      if (answer.not_told === 'no_such_order') continue;
      const told = this.existing(answer, 'told');
      if (!told || !STARTED.has(told.status?.status)) continue;
      const orderId = [key, told.order].join(SEP);
      // Under the placement key the quote's digest isn't known: the order's
      // own id stands for it.
      return { orderId, quoteId: quoteId ?? orderId };
    }
    return undefined;
  }

  async status(orderId: string): Promise<RutentOrderStatus> {
    const [key, order] = split(orderId, 2, 'orderId');
    const told = this.existing(await this.call('told', { key }), 'told');
    if (!told) {
      throw new RutentProtocolError('told answered a refusal with no order');
    }
    const s = told.status;
    const id = [key, order].join(SEP);
    switch (s.status) {
      case 'accepted':
        return { orderId: id, state: 'accepted' };
      case 'quoted':
        return { orderId: id, state: 'waiting_for_customer' };
      case 'waiting':
        return {
          orderId: id,
          state: 'waiting_for_customer',
          reason: String(s.wait),
        };
      case 'cant_proceed':
        return { orderId: id, state: 'cant_proceed', reason: String(s.class) };
      case 'outcome_to_come':
        return { orderId: id, state: 'opened' };
      case 'delivered':
        return {
          orderId: id,
          state: 'completed',
          ...outcome(s.evidence, s.at),
        };
      case 'handed_on':
        return {
          orderId: id,
          state: 'handed_on',
          linkedOrders: linkedOrders(s.linked_orders),
        };
      case 'stuck': {
        // Present where part of the order's value went on to other orders.
        const linked =
          s.linked_orders === undefined
            ? {}
            : { linkedOrders: linkedOrders(s.linked_orders) };
        if (s.resolution) {
          if (s.resolution.to !== 'origin') {
            throw new RutentProtocolError(
              `told answered a stuck order settled to "${s.resolution.to}"`,
            );
          }
          return {
            orderId: id,
            state: 'returned_to_origin',
            reason: String(s.class),
            ...outcome(s.resolution.evidence, s.resolution.at),
            ...linked,
          };
        }
        return {
          orderId: id,
          state: 'stuck',
          reason: String(s.class),
          ...linked,
        };
      }
    }
    // Intake 2.0.0's status list is closed: any other tag is a breaking
    // change on rutent's side, never something to guess at.
    throw new RutentProtocolError(
      `told answered an unknown status "${s.status}"`,
    );
  }

  private endpoint(node: unknown, e: RouteEndpoint) {
    return { node, asset: parseAsset(e.asset) };
  }

  /** The `exists` answer; `undefined` for a no-route refusal; else throws. */
  private existing(answer: Json, call: string): Json | undefined {
    if (answer.not_told !== undefined) {
      throw new RutentNotToldError(call, answer.not_told, {
        order: answer.order,
        refusal: answer.class,
      });
    }
    const quoting = call === 'open' || call === 'quote';
    if (answer.told === 'refused') {
      if (quoting && NO_ROUTE.has(answer.class)) return undefined;
      throw new RutentRefusedError(String(answer.class));
    }
    if (answer.told !== 'exists') throw this.unexpected(call);
    if (
      quoting &&
      answer.status?.status === 'cant_proceed' &&
      NO_ROUTE.has(answer.status.class)
    ) {
      return undefined;
    }
    return answer;
  }

  private notQuoted(status: Json): never {
    if (status.status === 'cant_proceed') {
      throw new RutentRefusedError(String(status.class));
    }
    if (status.status === 'waiting') {
      throw new RutentOrderWaitingError(String(status.wait));
    }
    throw new RutentProtocolError(`quote answered "${status.status}"`);
  }

  private notAccepted(status: Json): never {
    if (status.status === 'quoted' || status.status === 'outcome_to_come') {
      throw new RutentProtocolError(`accept answered "${status.status}"`);
    }
    return this.notQuoted(status);
  }

  private unexpected(call: string) {
    return new RutentProtocolError(`${call} answered an unknown shape`);
  }

  private async call(call: string, body: Json): Promise<Json> {
    for (let attempt = 0; ; attempt++) {
      let res: Awaited<ReturnType<RutentTransport>>;
      try {
        res = await this.send(`/v1/${call}`, JSON.stringify(body));
      } catch (e) {
        throw new RutentTransportError(call, (e as Error).message);
      }
      if (res.status === 400) {
        throw new RutentMalformedRequestError(call, res.body);
      }
      if (res.status !== 200) {
        throw new RutentTransportError(call, `HTTP ${res.status}`, res.status);
      }
      let answer: Json;
      try {
        answer = JSON.parse(res.body);
      } catch {
        throw new RutentTransportError(call, 'the answer is not JSON', 200);
      }
      if (answer?.not_told === 'unavailable') {
        if (attempt >= this.retries) throw new RutentUnavailableError(call);
        continue;
      }
      return answer;
    }
  }
}
