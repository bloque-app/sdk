import type { CreateOrderOptions } from '../internal/order';

/**
 * Generic bank transfer types for @bloque/sdk-swap
 *
 * Supports any Colombian bank as the destination medium for cash-out swaps.
 */

/**
 * Supported Colombian banks for cash-out transfers
 *
 * @example Transfer to Bancolombia
 * ```typescript
 * await bloque.swap.bankTransfer.create(
 *   {
 *     rateSig: rate.sig,
 *     toMedium: 'bancolombia',
 *     amountSrc: '5000000',
 *     depositInformation: {
 *       bankAccountType: 'savings',
 *       bankAccountNumber: '5740088718',
 *       bankAccountHolderName: 'Juan Pérez',
 *       bankAccountHolderIdentificationType: 'CC',
 *       bankAccountHolderIdentificationValue: '1234567890',
 *     },
 *     args: { sourceAccountUrn: 'did:bloque:card:abc123' },
 *   },
 *   { idempotencyKey: 'bank-transfer-bancolombia-5000000' }
 * );
 * ```
 *
 * @example Transfer to Banco de Bogotá
 * ```typescript
 * await bloque.swap.bankTransfer.create(
 *   {
 *     rateSig: rate.sig,
 *     toMedium: 'banco_de_bogota',
 *     amountSrc: '2000000',
 *     depositInformation: {
 *       bankAccountType: 'checkings',
 *       bankAccountNumber: '987654321',
 *       bankAccountHolderName: 'María López',
 *       bankAccountHolderIdentificationType: 'CE',
 *       bankAccountHolderIdentificationValue: '456789',
 *     },
 *     args: { sourceAccountUrn: 'did:bloque:card:xyz789' },
 *   },
 *   { idempotencyKey: 'bank-transfer-bogota-2000000' }
 * );
 * ```
 *
 * @example Transfer to BBVA Colombia
 * ```typescript
 * await bloque.swap.bankTransfer.create(
 *   {
 *     rateSig: rate.sig,
 *     toMedium: 'banco_bbva_colombia',
 *     amountSrc: '10000000',
 *     depositInformation: {
 *       bankAccountType: 'savings',
 *       bankAccountNumber: '1122334455',
 *       bankAccountHolderName: 'Carlos Ruiz',
 *       bankAccountHolderIdentificationType: 'NIT',
 *       bankAccountHolderIdentificationValue: '900123456',
 *     },
 *     args: { sourceAccountUrn: 'did:bloque:card:def456' },
 *   },
 *   { idempotencyKey: 'bank-transfer-bbva-10000000' }
 * );
 * ```
 */
export type SupportedBank =
  | 'banco_agrario_de_colombia'
  | 'banco_av_villas'
  | 'banco_bancamia'
  | 'banco_bbva_colombia'
  | 'banco_btg_pactual_colombia'
  | 'citibank_colombia'
  | 'banco_caja_social_bcsc'
  | 'davibank'
  | 'banco_cooperativo_coopcentral'
  | 'ban100'
  | 'banco_davivienda'
  | 'banco_de_bogota'
  | 'banco_de_occidente'
  | 'banco_gnb_sudameris'
  | 'banco_jp_morgan_colombia'
  | 'banco_popular'
  | 'banco_itau'
  | 'bancolombia'
  | 'banco_w'
  | 'banco_coomeva'
  | 'banco_finandina_bic'
  | 'banco_falabella'
  | 'banco_pichincha'
  | 'banco_santander_de_negocios_colombia'
  | 'banco_mundo_mujer'
  | 'banco_serfinanza'
  | 'mibanco'
  | 'lulo_bank'
  | 'banco_union'
  | 'daviplata'
  | 'nubank'
  | 'rappipay'
  | 'nequi'
  | 'bancoldex'
  | 'dale'
  | 'financiera_juriscoop'
  | 'cooperativa_financiera_de_antioquia'
  | 'jfk_cooperativa_financiera'
  | 'cootrafa'
  | 'confiar'
  | 'coltefinanciera'
  | 'pibank'
  | 'iris'
  | 'movii'
  | 'ding_tecnipagos'
  | 'powwi'
  | 'uala'
  | 'bold_cf'
  | 'coink'
  | 'global66'
  | 'alianza_fiduciaria'
  | 'crezcamos';

/**
 * Bank account type
 */
export type BankAccountType = 'savings' | 'checkings';

/**
 * Identification type for account holder
 */
export type IdentificationType = 'CC' | 'CE' | 'NIT' | 'PASSPORT';

/**
 * Bank deposit information for direct bank transfers
 *
 * This is the same shape for all Colombian banks — the specific bank
 * is selected via the `toMedium` parameter in the order.
 */
export interface BankDepositInformation {
  /**
   * Bank account type
   * @example "savings"
   */
  bankAccountType: BankAccountType;

  /**
   * Bank account number
   * @example "5740088718"
   */
  bankAccountNumber: string;

  /**
   * Account holder full name
   * @example "david barinas"
   */
  bankAccountHolderName: string;

  /**
   * Account holder identification type
   * @example "CC"
   */
  bankAccountHolderIdentificationType: IdentificationType;

  /**
   * Account holder identification number
   * @example "123456789"
   */
  bankAccountHolderIdentificationValue: string;
}

/**
 * Kusama account arguments for swap execution
 */
export interface KusamaAccountArgs {
  /**
   * Account URN where funds will be debited from
   * @example "did:bloque:card:1231231"
   */
  sourceAccountUrn: string;
}

/**
 * Order type for swap
 * - 'src': Taker specifies exact source amount to pay
 * - 'dst': Taker specifies exact destination amount to receive
 */
export type OrderType = 'src' | 'dst';

/**
 * Parameters for creating a bank transfer swap order
 */
export interface CreateBankTransferOrderParams {
  /**
   * Rate signature from findRates
   */
  rateSig: string;

  /**
   * Destination bank medium (e.g., "bancolombia", "banco_de_bogota", "banco_davivienda")
   * @example "banco_bbva_colombia"
   */
  toMedium: SupportedBank;

  /**
   * Optional webhook URL for order status notifications
   */
  webhookUrl?: string;

  /**
   * Source amount as bigint string (required if type is 'src')
   * @example "100000000"
   */
  amountSrc?: string;

  /**
   * Destination amount as bigint string (required if type is 'dst')
   * @example "50000000" represents 500000.00 COP
   */
  amountDst?: string;

  /**
   * Order type (default: 'src')
   */
  type?: OrderType;

  /**
   * Bank account information for fund delivery
   */
  depositInformation: BankDepositInformation;

  /**
   * Kusama account arguments for swap execution
   */
  args: KusamaAccountArgs;

  /**
   * Specific node ID to execute (defaults to first node)
   */
  nodeId?: string;

  /**
   * Additional metadata for the order
   */
  metadata?: Record<string, unknown>;
}

export type CreateBankTransferOrderOptions = CreateOrderOptions;

/**
 * Swap order details
 */
export interface SwapOrder {
  /** Unique order identifier */
  id: string;
  /** Order signature */
  orderSig: string;
  /** Rate signature used for this order */
  rateSig: string;
  /** Swap signature */
  swapSig: string;
  /** Taker URN */
  taker: string;
  /** Maker URN */
  maker: string;
  /** Source asset */
  fromAsset: string;
  /** Destination asset */
  toAsset: string;
  /** Source medium */
  fromMedium: string;
  /** Destination medium (bank name) */
  toMedium: string;
  /** Source amount */
  fromAmount: string;
  /** Destination amount */
  toAmount: string;
  /** Timestamp when the order was created */
  at: string;
  /** Instruction graph ID for tracking execution */
  graphId: string;
  /** Order status */
  status: string;
  /**
   * `true` when this order was already there and no new one was created.
   * It can be the one you just asked for: when an answer is lost, the SDK
   * sends the order again with the same key.
   */
  existing?: true;
  /** Additional metadata */
  metadata?: Record<string, unknown>;
  /** Webhook URL for status notifications */
  webhookUrl?: string;
  /** Failure reason (when status is 'failed') */
  failureReason?: string;
  /** Failure details (when status is 'failed') */
  failureDetails?: Record<string, unknown>;
  /** Creation timestamp */
  createdAt: string;
  /** Last update timestamp */
  updatedAt: string;
}

/**
 * Redirect instructions for completing the payment (PSE, card, etc.)
 */
export interface ExecutionHowRedirect {
  /** Type of action required (e.g., "REDIRECT") */
  type: string;
  /** URL to redirect the user to complete the payment */
  url: string;
}

/**
 * A single argument the caller must supply to resume this paused execution
 * via a follow-up call using `callbackToken`.
 */
export interface ExecutionCallbackArg {
  /** Argument name */
  name: string;
  /** Expected value type */
  type: 'string' | 'number' | 'boolean' | 'object' | 'json';
  /** Default value, if any */
  default?: unknown;
  /** Whether this argument is required to resume execution */
  required: boolean;
}

/**
 * Out-of-band completion: an async step (e.g. an eligibility check) is
 * still running. Resume execution later by calling back with the listed
 * `args` and the paused step's `callbackToken`.
 */
export interface ExecutionHowCallback {
  type: 'CALLBACK';
  /** Arguments required to resume execution */
  args: ExecutionCallbackArg[];
}

/**
 * The payment must be completed inside an embedded iframe.
 */
export interface ExecutionHowIframe {
  type: 'IFRAME';
  /** URL to load in an iframe to complete the payment */
  iframe: string;
}

/**
 * BRE-B on-ramp deposit instructions returned when the graph pauses.
 * Show `keyType` / `keyValue` so the payer can send COP via their bank's BRE-B app.
 */
export interface ExecutionHowBrebDeposit {
  type: 'BREB_DEPOSIT';
  medium: 'breb';
  /** BRE-B key type (e.g. "ALPHA") */
  keyType: string;
  /** One-time BRE-B key the payer must use */
  keyValue: string;
  /** Scaled COP amount (same precision as order.fromAmount, typically COP/2) */
  amount: string;
  currency: 'COP';
  /** Order reference for reconciliation */
  reference: string;
  /** Temporary deposit account URN */
  depositAccountUrn: string;
  /** Scaled COP required for the order (same as amount on first pause). */
  expectedAmount?: string;
  /** Scaled COP received so far when multiple transfers top up the same key. */
  receivedAmount?: string;
  /** Scaled COP still required (derived: expectedAmount − receivedAmount). */
  remainingAmount?: string;
  /** `awaiting` on first pause; `partial` after an underpayment. */
  depositStatus?: 'awaiting' | 'partial';
}

/** Instructions for sending MXN to a dedicated SPEI CLABE. */
export interface ExecutionHowSpeiDeposit {
  type: 'SPEI_DEPOSIT';
  medium: 'spei';
  /** 18-digit CLABE that receives this deposit. */
  clabe: string;
  /** Amount in MXN minor units (MXN/2). */
  amount: string;
  currency: 'MXN';
  /** Order reference for reconciliation. */
  reference: string;
  /** Provider expiration timestamp, when supplied. */
  expiresAt?: string;
}

/** Instructions for paying BRL using a PIX copy-and-paste QR payload. */
export interface ExecutionHowPixDeposit {
  type: 'PIX_DEPOSIT';
  medium: 'pix';
  /** PIX copia e cola payload; it can also be rendered as a QR code. */
  qrCodePayload: string;
  /** Amount in BRL minor units (BRL/2). */
  amount: string;
  currency: 'BRL';
  /** Order reference for reconciliation. */
  reference: string;
  /** Provider expiration timestamp, when supplied. */
  expiresAt?: string;
}

/**
 * Instruct the payer to send native USDC on Base to a deposit 0x
 * (base → rtp inbox pause).
 */
export interface ExecutionHowWalletTransfer {
  type: 'WALLET_TRANSFER';
  chain: 'base';
  /** Inbox 0x that receives native USDC */
  address: string;
  tokenAddress: string;
  tokenSymbol: 'USDC';
  tokenDecimals: 6;
  /** Atomic USDC amount (same precision as order.fromAmount) */
  amount: string;
  currency: 'USDC';
  depositAccountUrn: string;
}

/**
 * Instructions for completing a paused execution step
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
 * Execution result from auto-execution
 */
export interface ExecutionResult {
  /** Node ID that was executed */
  nodeId: string;
  /** Execution result details */
  result: {
    /** Execution status (e.g., "paused") */
    status: string;
    /** Name of the current step */
    name?: string;
    /** Description of what the user needs to do */
    description?: string;
    /** Instructions for completing this step */
    how?: ExecutionHow;
    /** Callback token for tracking */
    callbackToken?: string;
  };
}

/**
 * Result of creating a bank transfer swap order
 */
export interface CreateBankTransferOrderResult {
  /** The created order */
  order: SwapOrder;
  /** Execution result (if args were provided for auto-execution) */
  execution?: ExecutionResult;
  /** Request ID for tracking */
  requestId: string;
}
