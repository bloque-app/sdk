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

const same = (a: RouteEndpoint, b: RouteEndpoint) =>
  a.medium === b.medium && a.asset === b.asset;

const atoms = (value: string) => BigInt(value);

function best(quotes: RutentQuote[]): RutentQuote | undefined {
  let top: RutentQuote | undefined;
  for (const q of quotes) {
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
 *    arrived. It accepts rutent's quote while it still holds, or quotes again.
 *    A new price at or above the one shown is placed; a worse one waits for
 *    the user (`needs_acceptance`), and the value stays in their account.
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
 * const next = await route.placeRutentPart(quote, { amountIn: arrived });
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
    if (!/^\d+$/.test(params.amountSrc) || atoms(params.amountSrc) === 0n) {
      throw new BloqueConfigError(
        'amountSrc must be a positive integer of atoms',
      );
    }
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
   * @param options.amountIn - What is in the user's account for rutent's part, in atoms
   * @param options.now - The time to judge the quote's validity by
   */
  async placeRutentPart(
    route: RouteQuote,
    options: { amountIn: string; now?: Date },
  ): Promise<RouteContinuation> {
    const part = route.parts[route.parts.length - 1];
    if (part.owner !== 'rutent') {
      throw new BloqueConfigError('This route has no rutent part');
    }
    const now = options.now ?? new Date();

    if (part.quote.amountIn === options.amountIn && holds(part.quote, now)) {
      return this.place(part.quote);
    }

    const fresh = best(
      await this.rutent.quote({
        from: part.from,
        to: part.to,
        amount: options.amountIn,
        fromAccount: route.fromAccount,
        toAccount: route.toAccount,
      }),
    );
    if (!fresh) return { status: 'no_route' };
    if (atoms(fresh.amountOut) >= atoms(route.amountDst)) {
      return this.place(fresh);
    }
    return {
      status: 'needs_acceptance',
      quote: fresh,
      shownAmountDst: route.amountDst,
    };
  }

  /** Places a new rutent quote the user accepted after `needs_acceptance`. */
  async acceptRequote(quote: RutentQuote): Promise<RouteContinuation> {
    return this.place(quote);
  }

  /** rutent's order status. Swaps' part is read from Swaps (`listOrders`). */
  async rutentStatus(orderId: string): Promise<RutentOrderStatus> {
    return this.rutent.status(orderId);
  }

  private async place(quote: RutentQuote): Promise<RouteContinuation> {
    const { orderId } = await this.rutent.accept(quote.quoteId);
    return { status: 'placed', rutentOrderId: orderId, quote };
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
    );
    if (!quote) {
      throw new BloqueConfigError(
        `rutent has no route for ${from.asset} on ${from.medium} to ${to.asset} on ${to.medium}`,
      );
    }
    return { owner: 'rutent', from, to, quote, firm };
  }
}
