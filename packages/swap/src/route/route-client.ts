import { BloqueConfigError } from '@bloque/sdk-core';
import { calculateRateQuote } from '../quote';
import type { RateQuote, SwapRate } from '../types';
import type {
  RouteContinuation,
  RouteCorridor,
  RouteEndpoint,
  RouteQuote,
  RouteQuoteParams,
  RutentOrderStatus,
  RutentPort,
  RutentQuote,
  RutentRoutePart,
  SwapsRates,
  SwapsRoutePart,
} from './types';

export interface RouteClientOptions {
  /** Swaps' live rates, usually `bloque.swap` */
  swap: SwapsRates;
  /** rutent's order calls */
  rutent: RutentPort;
  /** Which pairs rutent serves alone, and which start on Swaps */
  corridors: RouteCorridor[];
}

/** What placing rutent's part needs. */
export interface PlaceRutentPartOptions {
  /**
   * What rutent's part spends, in atoms. Fix it once per placement, from your
   * own records (for a Swaps-then-rutent route, what the Swaps order settled;
   * for a `rutent` corridor, the quoted `amountSrc`), and never from a live
   * balance read. **Every call for one `idempotencyKey` must carry the same
   * `amountIn`**: the amount decides which rutent order a re-quote prices, so
   * two amounts under one key can start two orders. A different amount is a
   * different placement and needs a different key.
   */
  amountIn: string;
  /**
   * Makes the placement safe to retry: one id per placement, issued by your
   * server (the Swaps order's id), never by an end user. Before it places,
   * the client asks rutent whether this key, or a quote it was shown, already
   * started an order, and returns that order if so. Retrying after an error
   * is safe as long as `amountIn` is the same. This client never retries
   * `accept` by itself.
   */
  idempotencyKey: string;
  /** The time to judge a quote's validity by */
  now?: Date;
}

const same = (a: RouteEndpoint, b: RouteEndpoint) =>
  a.medium === b.medium && a.asset === b.asset;

const atoms = (value: string) => BigInt(value);

function positiveAtoms(name: string, value: string): bigint {
  if (!/^\d+$/.test(value) || BigInt(value) === 0n) {
    throw new BloqueConfigError(`${name} must be a positive integer of atoms`);
  }
  return BigInt(value);
}

/**
 * The quote that delivers most among those spending no more than `available`.
 * A quote asking for more (a gross-up, a minimum lot, rounding) would spend
 * the user's other balance in the same account, so it never counts.
 */
function best(
  quotes: RutentQuote[],
  available: bigint,
): RutentQuote | undefined {
  let top: RutentQuote | undefined;
  for (const q of quotes) {
    if (atoms(q.amountIn) > available) continue;
    if (!top || atoms(q.amountOut) > atoms(top.amountOut)) top = q;
  }
  return top;
}

function holds(quote: RutentQuote, now: Date): boolean {
  return Date.parse(quote.validUntil) > now.getTime();
}

/**
 * Routes a transfer while rutent takes over provider by provider.
 *
 * A pair rutent serves alone goes straight to rutent. A pair it doesn't serve
 * yet starts on Swaps, which takes the value to a public node (the user's
 * Kreivo account), and rutent takes it the rest of the way with an ordinary
 * order from there.
 *
 * Each part keeps its own records: Swaps' order is Swaps', rutent's order and
 * its guarantees cover only rutent's part. Link them by their order ids.
 *
 * The flow:
 * 1. `quote()` gives one combined price. Swaps' part is firm while its rate
 *    holds; rutent's part, when it follows Swaps, is an estimate.
 * 2. Take `parts[0].rate` with the corridor's own Swaps client (`spei`, `pse`,
 *    `breb`, ...), so the value reaches `fromAccount`.
 * 3. When the Swaps order completes, call `placeRutentPart()` with what
 *    arrived and the Swaps order's id as `idempotencyKey`. It accepts rutent's
 *    quote while it still holds for that amount, or quotes again. A new price
 *    at or above the one shown is placed; a worse one waits for the user
 *    (`needs_acceptance`, then `acceptRequote()`), and the value stays in
 *    their account.
 *
 * No rutent order ever spends more than `amountIn`.
 *
 * Keep `RouteQuote` and `RutentQuote` on your server: they carry rutent's
 * order ids, and the client trusts them as it issued them. Never take one
 * back from an end user.
 *
 * A rutent order lives in a session of at most 15 minutes from `quote()`.
 * Placing or accepting later than about 14 minutes after it fails closed:
 * rutent can't route the order any more and the call answers `no_route`,
 * with nothing placed. Start again with a new `quote()` and a new key.
 *
 * @example
 * ```typescript
 * const route = new RouteClient({ swap: bloque.swap, rutent, corridors });
 * const quote = await route.quote({
 *   from: { medium: 'bancolombia', asset: 'COP/2' },
 *   to: { medium: 'polygon', asset: 'USDC/6' },
 *   amountSrc: '10000000',
 *   fromAccount: kreivoAccount,
 *   toAccount: polygonAddress,
 * });
 * // ...take quote.parts[0] with bloque.swap.pse, then, once it completes:
 * const next = await route.placeRutentPart(quote, {
 *   amountIn: arrived,
 *   idempotencyKey: swapsOrderId,
 * });
 * ```
 */
export class RouteClient {
  private readonly swap: SwapsRates;
  private readonly rutent: RutentPort;
  private readonly corridors: RouteCorridor[];

  constructor(options: RouteClientOptions) {
    this.swap = options.swap;
    this.rutent = options.rutent;
    this.corridors = options.corridors;
  }

  /** The corridor that serves a pair, if any. */
  corridorFor(
    from: RouteEndpoint,
    to: RouteEndpoint,
  ): RouteCorridor | undefined {
    return this.corridors.find((c) => same(c.from, from) && same(c.to, to));
  }

  /** One combined price for a transfer, across Swaps and rutent. */
  async quote(params: RouteQuoteParams): Promise<RouteQuote> {
    positiveAtoms('amountSrc', params.amountSrc);
    const corridor = this.corridorFor(params.from, params.to);
    if (!corridor) {
      throw new BloqueConfigError(
        `No route for ${params.from.asset} on ${params.from.medium} to ${params.to.asset} on ${params.to.medium}`,
      );
    }

    if (corridor.kind === 'rutent') {
      const rutent = await this.rutentPart(
        corridor.from,
        corridor.to,
        params.amountSrc,
        params,
        true,
      );
      return {
        corridor,
        amountSrc: params.amountSrc,
        amountDst: rutent.quote.amountOut,
        firm: true,
        parts: [rutent],
        fromAccount: params.fromAccount,
        toAccount: params.toAccount,
      };
    }

    const swaps = await this.swapsPart(
      corridor.from,
      corridor.handover,
      params.amountSrc,
    );
    const rutent = await this.rutentPart(
      corridor.handover,
      corridor.to,
      swaps.quote.amountDst,
      params,
      false,
    );
    return {
      corridor,
      amountSrc: params.amountSrc,
      amountDst: rutent.quote.amountOut,
      firm: false,
      parts: [swaps, rutent],
      fromAccount: params.fromAccount,
      toAccount: params.toAccount,
    };
  }

  /**
   * Places rutent's part once its value is in the user's account: after the
   * Swaps order completes, or right away for a `rutent` corridor.
   *
   * @param route - The quote shown to the user
   */
  async placeRutentPart(
    route: RouteQuote,
    options: PlaceRutentPartOptions,
  ): Promise<RouteContinuation> {
    const part = this.rutentPartOf(route);
    const available = positiveAtoms('amountIn', options.amountIn);
    const now = options.now ?? new Date();

    const prior = await this.alreadyPlaced(
      part.quote,
      [part.quote.quoteId],
      options.idempotencyKey,
    );
    if (prior) return prior;
    if (atoms(part.quote.amountIn) === available && holds(part.quote, now)) {
      return this.place(part.quote, options.idempotencyKey);
    }
    return this.requote(route, part, available, options.idempotencyKey);
  }

  /**
   * Places a new rutent quote the user accepted after `needs_acceptance`.
   * If it no longer holds, it quotes again, and a price still below the one
   * shown goes back to the user.
   *
   * @param route - The quote first shown to the user
   * @param quote - The quote the user accepted
   */
  async acceptRequote(
    route: RouteQuote,
    quote: RutentQuote,
    options: PlaceRutentPartOptions,
  ): Promise<RouteContinuation> {
    const part = this.rutentPartOf(route);
    const available = positiveAtoms('amountIn', options.amountIn);
    const now = options.now ?? new Date();
    if (atoms(quote.amountIn) > available) {
      throw new BloqueConfigError(
        'This quote spends more than is in the account for this route',
      );
    }
    const prior = await this.alreadyPlaced(
      quote,
      [part.quote.quoteId, quote.quoteId],
      options.idempotencyKey,
    );
    if (prior) return prior;
    if (holds(quote, now)) return this.place(quote, options.idempotencyKey);
    // Expired: a new price on this quote's own order, never another order.
    return this.requote(route, part, available, options.idempotencyKey, quote);
  }

  /** rutent's order status. Swaps' part is read from Swaps (`listOrders`). */
  async rutentStatus(orderId: string): Promise<RutentOrderStatus> {
    return this.rutent.status(orderId);
  }

  private rutentPartOf(route: RouteQuote): RutentRoutePart {
    const part = route.parts[route.parts.length - 1];
    if (part.owner !== 'rutent') {
      throw new BloqueConfigError('This route has no rutent part');
    }
    return part;
  }

  private async requote(
    route: RouteQuote,
    part: RutentRoutePart,
    available: bigint,
    idempotencyKey: string,
    anchor?: RutentQuote,
  ): Promise<RouteContinuation> {
    // Which order: the one shown, re-priced, while the amount is the same
    // (a slow accept of the shown quote can then never start a second
    // order); a placement's own order when what arrived differs. No floor in
    // the request: rutent drops every candidate below a floor, and a worse
    // price must still reach the user to accept or not.
    const same =
      anchor ??
      (atoms(part.quote.amountIn) === available ? part.quote : undefined);
    const quotes = same
      ? await this.rutent.requote(same.quoteId)
      : await this.rutent.quote({
          from: part.from,
          to: part.to,
          amount: available.toString(),
          fromAccount: route.fromAccount,
          toAccount: route.toAccount,
          placementKey: idempotencyKey,
        });
    const fresh = best(quotes, available);
    if (!fresh) return { status: 'no_route' };
    if (atoms(fresh.amountOut) >= atoms(route.amountDst)) {
      return this.place(fresh, idempotencyKey);
    }
    return {
      status: 'needs_acceptance',
      quote: fresh,
      shownAmountDst: route.amountDst,
    };
  }

  /** A placement this key (or these quotes) already made, read back. */
  private async alreadyPlaced(
    requested: RutentQuote,
    quoteIds: string[],
    idempotencyKey: string,
  ): Promise<RouteContinuation | undefined> {
    if (!idempotencyKey) {
      throw new BloqueConfigError('idempotencyKey is required');
    }
    const prior = await this.rutent.placed({ idempotencyKey, quoteIds });
    if (!prior) return undefined;
    return {
      status: 'placed',
      rutentOrderId: prior.orderId,
      placedQuoteId: prior.quoteId,
      requested,
    };
  }

  private async place(
    quote: RutentQuote,
    idempotencyKey: string,
  ): Promise<RouteContinuation> {
    if (!idempotencyKey) {
      throw new BloqueConfigError('idempotencyKey is required');
    }
    const placed = await this.rutent.accept(quote.quoteId, {
      idempotencyKey,
    });
    return {
      status: 'placed',
      rutentOrderId: placed.orderId,
      placedQuoteId: placed.quoteId,
      requested: quote,
    };
  }

  private async swapsPart(
    from: RouteEndpoint,
    to: RouteEndpoint,
    amountSrc: string,
  ): Promise<SwapsRoutePart> {
    const { rates } = await this.swap.findRates({
      fromAsset: from.asset,
      toAsset: to.asset,
      fromMediums: [from.medium],
      toMediums: [to.medium],
      amountSrc,
    });
    let top: { rate: SwapRate; quote: RateQuote } | undefined;
    for (const rate of rates) {
      let quote: RateQuote;
      try {
        quote = calculateRateQuote(rate, amountSrc);
      } catch {
        continue; // fees exceed this amount on this rate
      }
      if (!top || atoms(quote.amountDst) > atoms(top.quote.amountDst)) {
        top = { rate, quote };
      }
    }
    if (!top || atoms(top.quote.amountDst) === 0n) {
      throw new BloqueConfigError(
        `Swaps has no rate for ${from.asset} on ${from.medium} to ${to.asset} on ${to.medium} at this amount`,
      );
    }
    return {
      owner: 'swaps',
      from,
      to,
      rate: top.rate,
      quote: top.quote,
      validUntil: top.rate.until,
    };
  }

  private async rutentPart(
    from: RouteEndpoint,
    to: RouteEndpoint,
    amount: string,
    params: RouteQuoteParams,
    firm: boolean,
  ): Promise<RutentRoutePart> {
    const quote = best(
      await this.rutent.quote({
        from,
        to,
        amount,
        fromAccount: params.fromAccount,
        toAccount: params.toAccount,
      }),
      atoms(amount),
    );
    if (!quote) {
      throw new BloqueConfigError(
        `rutent has no route for ${from.asset} on ${from.medium} to ${to.asset} on ${to.medium}`,
      );
    }
    return { owner: 'rutent', from, to, quote, firm };
  }
}
