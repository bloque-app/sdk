import type { RouteEndpoint } from '../route/types';

/** A router-api node: an outer node (`{ network }`) or an inner one by name. */
export type RutentNode = { network: string } | string;

/** The three parties of an order, recorded apart. */
export interface RutentParties {
  requester: string;
  beneficiary: string;
  payer: string;
  /** The reserve holding the beneficiary where it is a settlement account */
  settlementAccountAt?: string;
}

/** A judgement a route's tuple needs of a person (intake's `need`). */
export interface RutentNeed {
  tuple: unknown;
  person: string;
  verifier: string;
  subject: string;
  class: string;
}

/**
 * What `open` needs and `RutentQuoteRequest` doesn't carry, per corridor.
 * The ids come from rutent for each route.
 */
export interface RutentCorridorConfig {
  from: RouteEndpoint;
  to: RouteEndpoint;
  /** Node of the origin endpoint (router-api) */
  fromNode: RutentNode;
  /** Node of the destination endpoint: an outer node */
  toNode: { network: string };
  /** The reserve the value leaves from */
  originReserve: string;
  /** The reserve of the route's last deposit */
  destinationReserve: string;
  parties: RutentParties;
  /** The account's holder, where it isn't the caller's own party (delegates) */
  holder?: string;
  /** What the router optimises for. Default `{ kind: 'lowest_total_cost' }` */
  objective?: { kind: string; [k: string]: unknown };
  /** Inputs the route's tuples require, by name. Left out when empty */
  inputs?: Record<string, string>;
  /** Judgements the route needs of a person. Left out when empty */
  needs?: RutentNeed[];
}

export interface HttpsAnswer {
  status: number;
  body: string;
}

/** Sends one JSON body as `POST <path>`. Replaceable for tests. */
export type RutentTransport = (
  path: string,
  body: string,
) => Promise<HttpsAnswer>;

export interface RutentIntakeOptions {
  /** rutent's intake host, e.g. `https://...`; configuration, never hardcoded */
  baseUrl: string;
  /** Client certificate (PEM): it names the caller */
  cert?: string | Buffer;
  /** Its private key (PEM) */
  key?: string | Buffer;
  /** CA that signed rutent's server certificate (PEM) */
  ca?: string | Buffer;
  /**
   * The server name to check rutent's certificate against, when `baseUrl`
   * names another host (a local port-forward, for one)
   */
  servername?: string;
  corridors: RutentCorridorConfig[];
  /** How long a session may live, at most 900 (rutent's bound). Default 840 */
  sessionTtlSeconds?: number;
  /** Extra attempts after `unavailable`. Default 2 */
  retries?: number;
  /** Request timeout. Default 30000 */
  timeoutMs?: number;
  /** Replaces the HTTPS transport (tests) */
  transport?: RutentTransport;
  /** Replaces the key generator (tests) */
  newKey?: () => string;
  now?: () => Date;
}
