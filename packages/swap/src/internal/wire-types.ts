/**
 * @internal
 * Wire types for API communication (snake_case format)
 * These types represent the raw API request/response format
 * and should not be used directly by SDK consumers.
 */

/**
 * @internal
 * Fee component type from API
 */
export type FeeComponentType = 'percentage' | 'rate' | 'fixed';

/**
 * @internal
 * Fee component from API
 */
export interface FeeComponent {
  at: number;
  name: string;
  type: FeeComponentType;
  value: number | string;
  percentage?: number | string;
  pair?: string;
  amount?: number | string;
  role?: 'bloque_fee' | 'provider_cost' | 'service_pool';
  role_expression?: string;
}

/**
 * @internal
 * Fee details from API
 */
export interface Fee {
  at: number;
  value: number | string;
  formula: string;
  components: FeeComponent[];
}

/**
 * @internal
 * Rate from API
 */
export interface Rate {
  id: string;
  sig: string;
  swap_sig: string;
  maker: string;
  edge: [string, string];
  fee: Fee;
  at: string;
  until: string;
  from_medium: string[];
  to_medium: string[];
  rate: [number, number];
  ratio: number;
  from_limits: [string, string];
  to_limits: [string, string];
  created_at: string;
  updated_at: string;
}

/**
 * @internal
 * Find rates response from API
 */
export interface FindRatesResponse {
  rates: Rate[];
}

export interface PseBank {
  financial_institution_code: string;
  financial_institution_name: string;
}

export interface ListPseBanksResponse {
  banks: PseBank[];
}

// Order types for PUT /api/order

/**
 * @internal
 * Order type for swap (source or destination amount specified)
 */
export type OrderType = 'src' | 'dst';

/**
 * @internal
 * Deposit information for swap orders
 */
export interface DepositInformation {
  /** PSE / BRE-B on-ramp deposit URN */
  urn?: string;
  /** SPEI / PIX payer name */
  payer_name?: string;
  /** SPEI RFC (optional) or PIX CPF/CNPJ (required by the PIX corridor) */
  payer_document_number?: string;
  /** PIX payer document type */
  payer_document_type?: 'CPF' | 'CNPJ';
  /** SPEI payout destination CLABE */
  clabe?: string;
  /** SPEI / PIX payout beneficiary name */
  beneficiary_name?: string;
  /** Optional SPEI payout beneficiary RFC */
  rfc?: string;
  /** PIX payout key type */
  pix_key_type?: 'CPF' | 'CNPJ' | 'EMAIL' | 'PHONE' | 'EVP';
  /** PIX payout key value */
  pix_key_value?: string;
  /** BRE-B payout resolution id */
  resolution_id?: string;
  /** BRE-B payout recipient, identified by their key */
  destination_key?: {
    key_value: string;
    key_type?: string;
    display_name?: string;
  };
  /** External US bank on-ramp: destination Kusama ledger account id */
  ledger_account_id?: string;
  /** External US bank on-ramp to Base: destination 0x */
  wallet_address?: string;
  /** External US bank on-ramp to Base: optional destination wallet label */
  wallet_name?: string;
  /** RTP payout: account holder name */
  owner?: string;
  /** RTP payout: bank account number */
  account_number?: string;
  /** RTP payout: ABA routing number */
  routing_number?: string;
  /** RTP payout: account type */
  account_type?: 'checking' | 'savings';
  /** RTP payout: optional bank name */
  bank_name?: string;
  /** Bancolombia deposit information */
  bancolombia?: BancolombiaDepositInformation;
}

/**
 * @internal
 * Bancolombia deposit information for bank account details
 */
export interface BancolombiaDepositInformation {
  bank_account_type: 'savings' | 'checkings';
  bank_account_number: string;
  bank_account_holder_name: string;
  bank_account_holder_identification_type: 'CC' | 'CE' | 'NIT' | 'PASSPORT';
  bank_account_holder_identification_value: string;
}

/**
 * @internal
 * Wire shape of a Polygon withdrawal destination.
 */
export interface PolygonDepositInformation {
  wallet_address: string;
}

/**
 * @internal
 * Create order input for PUT /api/order
 */
export interface CreateOrderInput {
  taker_urn: string;
  type: OrderType;
  rate_sig: string;
  from_medium: string;
  to_medium: string;
  webhook_url?: string;
  amount_src?: string;
  amount_dst?: string;
  deposit_information:
    | DepositInformation
    | BancolombiaDepositInformation
    | PolygonDepositInformation;
  args?: Record<string, unknown>;
  node_id?: string;
  metadata?: Record<string, unknown>;
}

/**
 * @internal
 * Order from API response
 */
export interface OrderResponse {
  id: string;
  order_sig: string;
  rate_sig: string;
  swap_sig: string;
  taker: string;
  maker: string;
  from_asset: string;
  to_asset: string;
  from_medium: string;
  to_medium: string;
  from_amount: string;
  to_amount: string;
  at: string;
  graph_id: string;
  status: string;
  /** An earlier order was returned instead of a new one. */
  existing?: boolean;
  metadata?: Record<string, unknown>;
  webhook_url?: string;
  failure_reason?: string;
  failure_details?: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

/**
 * @internal
 * List orders by taker response
 */
export interface ListOrdersResponse {
  orders: OrderResponse[];
}

/**
 * @internal
 * Execution redirect instructions (PSE, card, etc.)
 */
export interface ExecutionHowRedirect {
  type: string;
  url?: string;
}

/**
 * @internal
 * A single argument the caller must supply to resume a paused execution
 * via a follow-up call using `callback_token`.
 */
export interface ExecutionCallbackArg {
  name: string;
  type: 'string' | 'number' | 'boolean' | 'object' | 'json';
  default?: unknown;
  required: boolean;
}

/**
 * @internal
 * Out-of-band completion: the caller must resume execution later (e.g. once
 * an async eligibility check completes) by supplying the listed args.
 */
export interface ExecutionHowCallback {
  type: 'CALLBACK';
  args: ExecutionCallbackArg[];
}

/**
 * @internal
 * The payment must be completed inside an embedded iframe.
 */
export interface ExecutionHowIframe {
  type: 'IFRAME';
  iframe: string;
}

/**
 * @internal
 * BRE-B on-ramp deposit instructions returned when the graph pauses
 */
export interface ExecutionHowBrebDeposit {
  type: 'BREB_DEPOSIT';
  medium: 'breb';
  key_type: string;
  key_value: string;
  amount: string;
  currency: 'COP';
  reference: string;
  deposit_account_urn: string;
  /** Scaled COP required for the order (same as amount on first pause). */
  expected_amount?: string;
  /** Scaled COP received so far (partial payments). */
  received_amount?: string;
  /** Scaled COP still required (derived: expected − received). */
  remaining_amount?: string;
  /** `awaiting` on first pause; `partial` after an underpayment. */
  deposit_status?: 'awaiting' | 'partial';
}

/**
 * @internal
 * SPEI deposit instructions returned when the graph pauses
 */
export interface ExecutionHowSpeiDeposit {
  type: 'SPEI_DEPOSIT';
  medium: 'spei';
  clabe: string;
  amount: string;
  currency: 'MXN';
  reference: string;
  expires_at?: string;
}

/**
 * @internal
 * PIX deposit instructions returned when the graph pauses
 */
export interface ExecutionHowPixDeposit {
  type: 'PIX_DEPOSIT';
  medium: 'pix';
  qr_code_payload: string;
  amount: string;
  currency: 'BRL';
  reference: string;
  expires_at?: string;
}

/**
 * @internal
 * Base USDC inbox transfer instructions when the graph pauses
 */
export interface ExecutionHowWalletTransfer {
  type: 'WALLET_TRANSFER';
  chain: 'base';
  address: string;
  token_address: string;
  token_symbol: 'USDC';
  token_decimals: 6;
  amount: string;
  currency: 'USDC';
  deposit_account_urn: string;
}

/**
 * @internal
 * Discriminated union of execution instructions
 */
export type ExecutionHow =
  | ExecutionHowRedirect
  | ExecutionHowCallback
  | ExecutionHowIframe
  | ExecutionHowBrebDeposit
  | ExecutionHowSpeiDeposit
  | ExecutionHowPixDeposit
  | ExecutionHowWalletTransfer;

/**
 * @internal
 * Execution result from auto-execution
 */
export interface ExecutionResult {
  node_id: string;
  result: {
    status: string;
    name?: string;
    description?: string;
    how?: ExecutionHow;
    callback_token?: string;
  };
}

/**
 * @internal
 * Create order response from PUT /api/order
 */
export interface CreateOrderResponse {
  result: {
    order: OrderResponse;
    execution?: ExecutionResult;
  };
  req_id: string;
}

/**
 * @internal
 * Cancel subscription response from API.
 */
export interface CancelSubscriptionResponse {
  result: {
    status: 'cancellation_pending' | 'already_cancelled' | 'graph_done';
    cursor: number | null;
    order_id: string;
    graph_id: string;
  };
  req_id: string;
}
