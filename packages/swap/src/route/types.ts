import type { RateQuote, SwapRate } from '../types';

/**
 * A place value sits: a medium (`kusama`, `polygon`, `bancolombia`, ...) and
 * an asset with its precision (`DUSD/6`, `COP/2`, ...).
 */
export interface RouteEndpoint {
  medium: string;
  asset: string;
}

/**
 * How one pair is served while rutent takes over provider by provider.
 *
 * - `rutent`: rutent serves the pair end to end.
 * - `swaps-then-rutent`: Swaps takes the value from `from` to `handover`, a
 *   public node such as the user's Kreivo account, and rutent takes it from
 *   there to `to`.
 */
export type RouteCorridor =
  | { kind: 'rutent'; from: RouteEndpoint; to: RouteEndpoint }
  | {
      kind: 'swaps-then-rutent';
      from: RouteEndpoint;
      handover: RouteEndpoint;
      to: RouteEndpoint;
    };

/** Who placed one part of a route. Each part keeps its own records. */
export type RoutePartOwner = 'swaps' | 'rutent';

/** What rutent is asked to quote. */
export interface RutentQuoteRequest {
  from: RouteEndpoint;
  to: RouteEndpoint;
  /** Amount that leaves `from`, in its atoms */
  amount: string;
  /** Account the value starts in: the user's, where rutent's order starts */
  fromAccount: string;
  /** Account the value must arrive at */
  toAccount: string;
  /** Least the customer accepts at `to`, in its atoms */
  floor?: string;
  /**
   * Set when a placement needs a new order (what arrived differs from the
   * quote shown): the placement's idempotency key (the Swaps order's id).
   * rutent opens at most one order under it; a retry quotes that same order.
   */
  placementKey?: string;
}

/**
 * One of rutent's quotes for an order request. Server-side only: `quoteId`
 * names a rutent order, and it is trusted as issued.
 */
export interface RutentQuote {
  quoteId: string;
  /** Amount that leaves the origin, in its atoms */
  amountIn: string;
  /** Amount that arrives at the destination, in its atoms */
  amountOut: string;
  /**
   * Charges on top of the providers' own terms, in destination atoms. This is
   * not the whole cost: the providers' prices are already inside `amountOut`.
   * What the customer pays is `amountIn` against `amountOut`.
   */
  feesOnTop: string;
  /**
   * When the quote stops holding (ISO 8601). Capped by how long the chosen
   * providers hold their price, so it isn't a fixed time. When rutent states
   * none, 60 s from when it was told.
   */
  validUntil: string;
}

export type RutentOrderState =
  /** Opened; no quote shown yet. */
  | 'opened'
  | 'accepted'
  | 'in_progress'
  | 'completed'
  | 'waiting_for_customer'
  /** It can't proceed; `reason` says why. */
  | 'cant_proceed'
  /**
   * Started but stuck; rutent's operators have it to settle. `reason` is its
   * class: `over_time` or `dispute`.
   */
  | 'stuck'
  /**
   * Was stuck, and rutent's operators settled its value back to the origin.
   * `reason` is the class it was stuck for; `evidence` and `at` are the
   * settlement's. (Settled on to the destination, it reads `completed`.)
   */
  | 'returned_to_origin'
  /**
   * Was stuck, and its value went on to other orders, named in
   * `linkedOrders`. They carry it from here; this order moves nothing more.
   */
  | 'handed_on';

export interface RutentOrderStatus {
  orderId: string;
  state: RutentOrderState;
  /**
   * rutent's class or wait, where the state has one (`cant_proceed`,
   * `waiting_for_customer`, `stuck`, `returned_to_origin`).
   */
  reason?: string;
  /**
   * What the outcome rests on, for `completed` (the last settlement into the
   * destination) and `returned_to_origin` (the settlement back): rutent's id
   * for it. Keep it with the order's record.
   */
  evidence?: string;
  /** When rutent's log recorded that outcome (ISO 8601), with `evidence`. */
  at?: string;
  /**
   * rutent's ids of the orders this order's value went on to: always on
   * `handed_on`, and on `stuck` or `returned_to_origin` when a part was handed
   * on. They aren't ids `status()` takes.
   */
  linkedOrders?: string[];
}

/**
 * rutent's order calls: open a request and get quotes, accept one, read its
 * status. The HTTPS transport behind them is rutent's (Core's authenticated
 * transport); until it ships, pass an implementation of this port.
 */
export interface RutentPort {
  quote(request: RutentQuoteRequest): Promise<RutentQuote[]>;
  /**
   * Places the order for a quote. A repeat on the same quote returns the
   * same order: rutent starts an order at most once. RouteClient calls
   * `placed()` first, so a retry after a lost answer reads the first order
   * back instead of placing another. It answers with the quote the order was
   * placed on.
   */
  accept(
    quoteId: string,
    options: { idempotencyKey: string },
  ): Promise<{ orderId: string; quoteId: string }>;
  /**
   * Quotes again the order `quoteId` belongs to: a new price on the same
   * order, never a new order. Used when a quote shown has expired, so a slow
   * accept of the old quote and the new one can only ever start one order.
   */
  requote(quoteId: string): Promise<RutentQuote[]>;
  status(orderId: string): Promise<RutentOrderStatus>;
  /**
   * The order already placed for this placement, if any: one under the
   * placement's key, or one opened for any of `quoteIds` that rutent has
   * accepted (or later delivered, or stuck). RouteClient asks this before it
   * places, so a lost answer or a duplicate call never places a second order.
   */
  placed(options: {
    idempotencyKey: string;
    quoteIds: string[];
  }): Promise<{ orderId: string; quoteId: string } | undefined>;
}

/** What the route client needs from Swaps: its live rates. */
export interface SwapsRates {
  findRates(params: {
    fromAsset: string;
    toAsset: string;
    fromMediums: string[];
    toMediums: string[];
    amountSrc?: string;
  }): Promise<{ rates: SwapRate[] }>;
}

/** Swaps' part of a quoted route. Firm while its rate holds. */
export interface SwapsRoutePart {
  owner: 'swaps';
  from: RouteEndpoint;
  to: RouteEndpoint;
  /** The rate to take with the corridor's own Swaps client */
  rate: SwapRate;
  quote: RateQuote;
  /** When the rate stops holding (ISO 8601) */
  validUntil: string;
}

/**
 * rutent's part of a quoted route. When it follows a Swaps part it is an
 * estimate: it is quoted again once the Swaps part lands, unless it still
 * holds then.
 */
export interface RutentRoutePart {
  owner: 'rutent';
  from: RouteEndpoint;
  to: RouteEndpoint;
  quote: RutentQuote;
  firm: boolean;
}

export type RoutePart = SwapsRoutePart | RutentRoutePart;

export interface RouteQuoteParams {
  from: RouteEndpoint;
  to: RouteEndpoint;
  /** Amount that leaves `from`, in its atoms */
  amountSrc: string;
  /**
   * The user's account rutent's order starts in: at the handover node for a
   * `swaps-then-rutent` corridor, at `from` for a `rutent` one
   */
  fromAccount: string;
  /** Account the value must arrive at */
  toAccount: string;
}

/** One combined price across both parts. */
export interface RouteQuote {
  corridor: RouteCorridor;
  amountSrc: string;
  /** What arrives at `to`, in its atoms: the price shown to the user */
  amountDst: string;
  /** False when a later part will be quoted again */
  firm: boolean;
  parts: RoutePart[];
  fromAccount: string;
  toAccount: string;
}

export type RouteContinuation =
  | {
      status: 'placed';
      /** rutent's order, linked to the Swaps order by the caller's records */
      rutentOrderId: string;
      /**
       * The quote the order was placed on. It matches `requested`; after a
       * repeat it names the first order's quote. Read back under the
       * placement's own key, where rutent doesn't tell the digest, it is the
       * order's id instead.
       */
      placedQuoteId: string;
      /** The quote this call asked rutent to place */
      requested: RutentQuote;
    }
  | {
      /**
       * rutent's new price is worse than the one shown. The value waits in
       * the user's account until they accept it with `acceptRequote()`.
       */
      status: 'needs_acceptance';
      quote: RutentQuote;
      shownAmountDst: string;
    }
  | {
      /** rutent offered no route now. The value waits in the user's account. */
      status: 'no_route';
    };
