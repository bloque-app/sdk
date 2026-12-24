import type { AccountStatus, TokenBalance } from '../types';

export type ExternalUsBankLinkStatus =
  | 'pending_link'
  | 'active'
  | 'link_failed'
  | 'closed';

/** Type of bank account behind the linked bank. */
export type ExternalUsBankAccountType = 'checking' | 'savings';

/**
 * Postal address persisted on the linked bank address.
 *
 * Surfaced for both the bank itself (`bankAddress`) and the beneficiary
 * (`beneficiaryAddress`) on {@link ExternalUsBankAccountDetails}.
 *
 * All fields are strings; fields may be empty when the server has not yet
 * populated them server-side. Whole addresses are absent (rather than
 * present with empty fields) when there is no address data.
 */
export interface ExternalUsBankBankAddress {
  /** First line of the street address (e.g. `"123 Main St"`). */
  streetLine1: string;
  /** Optional second line (apt, suite, unit). */
  streetLine2?: string;
  /** City. */
  city: string;
  /** State / region code (e.g. `"CA"`). */
  state: string;
  /** Postal / ZIP code. */
  zip: string;
  /** Country code, when available. */
  country?: string;
}

export interface ExternalUsBankAccountDetails {
  id: string;
  linkStatus: ExternalUsBankLinkStatus;
  braleAccountId?: string;
  braleAddressId?: string;
  /**
   * Short-lived `link_token`. Start the bank-linking widget with it to drive
   * the browser-side flow yourself, or open `linkUrl` to use the Bloque-hosted
   * page instead.
   */
  linkToken?: string;
  /** ISO 8601 expiration of `linkToken`, as reported by the server. */
  linkTokenExpiration?: string;
  /**
   * Fully-qualified URL of the Bloque-hosted bank-linking page for this pending
   * account. Open it in a browser (or redirect the user to it) to complete
   * linking without embedding the widget yourself. Carries a short-lived
   * JWT bound to this account URN; only present when the server
   * issued one (typically when `returnUrl` was supplied at create time).
   */
  linkUrl?: string;
  /**
   * Short-lived JWT for the hosted bank-linking page, when the server returns it
   * alongside `linkUrl` (same TTL as the link session).
   */
  jwt?: string;
  bankAccountLast4?: string;
  bankName?: string;
  failureReason?: string;

  // ── Bank address enrichment ───────────────────────────────────────────────
  //
  // The following fields are populated after the `public_token` is
  // exchanged (either via the hosted page or
  // {@link ExternalUsBankClient.exchangePublicToken}) and refreshed on
  // `accounts.get()` calls and when the address changes.
  //
  // They are best-effort: a transient outage or a not-yet-populated
  // field leaves the previously-known value (or `undefined`) in place
  // rather than blanking the field. Treat them as optional even on
  // `linkStatus === 'active'` accounts.

  /** Beneficiary / account holder name as recorded on the bank address. */
  owner?: string;
  /** ABA routing number for the linked bank. */
  routingNumber?: string;
  /**
   * Account number of the linked bank.
   *
   * For linked banks this is **masked** (it is not the full account number). Use {@link bankAccountLast4} when you only need
   * the last four digits.
   */
  accountNumber?: string;
  /** Bank account type, when available. */
  accountType?: ExternalUsBankAccountType;
  /** Mailing address of the linked bank. */
  bankAddress?: ExternalUsBankBankAddress;
  /** Mailing address of the beneficiary (account holder). */
  beneficiaryAddress?: ExternalUsBankBankAddress;
  /**
   * Transfer rails enabled on this bank address (e.g. `"ach_debit"`,
   * `"ach_credit"`, `"rtp_credit"`). Defaults to debit + credit + RTP
   * when the medium config did not override it.
   */
  transferTypes?: string[];
  /**
   * Whether the linked bank needs re-authentication.
   *
   * When `true`, the user must link it again before this bank can be
   * debited again — create a new pending link via
   * {@link ExternalUsBankClient.create} and walk the user through it.
   */
  needsUpdate?: boolean;
  /** ISO 8601 timestamp of the last update of this address. */
  lastUpdated?: string;
}

export interface ExternalUsBankAccount {
  urn: string;
  id: string;
  status: AccountStatus;
  ownerUrn: string;
  ledgerId: string;
  webhookUrl: string | null;
  metadata?: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
  balance: Record<string, TokenBalance>;
  details: ExternalUsBankAccountDetails;
}

export interface CreateExternalUsBankAccountParams {
  holderUrn?: string;
  webhookUrl?: string;
  ledgerId?: string;
  metadata?: Record<string, unknown>;
  label?: string;
  /**
   * URL the user is redirected to after the hosted bank-linking page finishes.
   * Origin must be allowlisted by the server.
   *
   * Supplying this opts into the hosted-page flow: the response's
   * `details.linkUrl` becomes the destination to open, and the server mints
   * a short-lived JWT bound to the returned account URN.
   *
   * @example "https://app.example.com/wallet/bank-link-return"
   */
  returnUrl?: string;
  /**
   * Opaque correlator forwarded back through `returnUrl` as `state`
   * (max 256 characters). Use it to resume your UI flow after the hosted page
   * redirects the user.
   *
   * @example "user-session-xyz"
   */
  state?: string;
}

export interface ExchangeExternalUsBankPublicTokenParams {
  urn: string;
  publicToken: string;
}

/** Destination chain for {@link ExternalUsBankClient.pull}. */
export type PullExternalUsBankChain = 'kusama' | 'base';

/**
 * Parameters for {@link ExternalUsBankClient.pull}.
 *
 * Initiates an ACH debit from the user's linked bank. By default the
 * proceeds land as DUSD on Kusama and teleport to the Kreivo ledger account
 * associated with the linked-bank URN. Pass `chain: 'base'` with
 * `walletAddress` to receive USDC on Base at that 0x instead.
 */
export interface PullExternalUsBankParams {
  /**
   * URN of the linked external US bank account to debit.
   *
   * Must be on the `external-us-bank` medium and owned by the authenticated
   * caller. The bank must be in `linkStatus === 'active'` (linking
   * finished and `public_token` exchanged).
   *
   * @example "did:bloque:account:external-us-bank:abc-123"
   */
  urn: string;

  /**
   * USD amount to pull from the linked bank, as a decimal string.
   *
   * Always pass as a string to avoid floating-point precision loss
   * (e.g. `"100.00"`, `"250.50"`). Must be positive.
   *
   * @example "100.00"
   */
  amount: string;

  /**
   * Destination chain. Omit or `'kusama'` to land DUSD on Kusama (default).
   * Pass `'base'` together with `walletAddress` to receive USDC on Base.
   */
  chain?: PullExternalUsBankChain;

  /**
   * Destination 0x on Base. Required when `chain` is `'base'`.
   * The server rejects this field unless `chain` is `'base'`.
   *
   * @example "0x1234567890abcdef1234567890abcdef12345678"
   */
  walletAddress?: string;

  /**
   * Optional caller-supplied idempotency hint. Currently informational
   * (server-side idempotency is keyed on the swap signature).
   */
  idempotencyKey?: string;
}

/**
 * Snapshot of the swap order created by {@link ExternalUsBankClient.pull}.
 *
 * Use `orderSig` to correlate webhooks (`swap.order.*`) and to fetch the
 * order from `@bloque/sdk-swap` if you need to poll for status.
 */
export interface PullExternalUsBankResult {
  /** Signature of the swap order. Stable identifier for webhook correlation. */
  orderSig?: string;
  /** Instruction graph identifier executing the swap. */
  graphId?: string;
  /** Initial status of the swap order (e.g. `"pending"`, `"running"`). */
  status?: string;
  /**
   * Raw execution payload from the swap service. Shape mirrors the
   * `swap.take` response and may evolve — treat as opaque unless you
   * specifically need to introspect the first auto-executed node.
   */
  execution?: unknown;
  /** Request id assigned by the mediums service (useful for support). */
  requestId?: string;
}
