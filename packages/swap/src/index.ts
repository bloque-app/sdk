// Common types — exported from bank-transfer as the canonical source

export { BankTransferClient } from './bank-transfer/bank-transfer-client';
export type {
  BankAccountType,
  BankDepositInformation,
  CreateBankTransferOrderOptions,
  CreateBankTransferOrderParams,
  CreateBankTransferOrderResult,
  ExecutionCallbackArg,
  ExecutionHow,
  ExecutionHowBrebDeposit,
  ExecutionHowCallback,
  ExecutionHowIframe,
  ExecutionHowPixDeposit,
  ExecutionHowRedirect,
  ExecutionHowSpeiDeposit,
  ExecutionHowWalletTransfer,
  ExecutionResult,
  IdentificationType,
  KusamaAccountArgs,
  OrderType,
  SupportedBank,
  SwapOrder,
} from './bank-transfer/types';
export { BrebClient } from './breb/breb-client';
export type {
  BrebDepositInformation,
  BrebDepositOnRampInformation,
  BrebDestinationKey,
  BrebSwapArgs,
  CreateBrebDepositOptions,
  CreateBrebDepositParams,
  CreateBrebDepositResult,
  CreateBrebOrderOptions,
  CreateBrebOrderParams,
  CreateBrebOrderResult,
} from './breb/types';
export { C2pClient } from './c2p/c2p-client';
export type {
  AuthorizeC2pParams,
  AuthorizeC2pResult,
  C2pAuthorization,
} from './c2p/types';
export { ExternalUsBankSwapClient } from './external-us-bank/external-us-bank-client';
export type {
  CreateExternalUsBankBaseOrderParams,
  CreateExternalUsBankKusamaOrderParams,
  CreateExternalUsBankOrderOptions,
  CreateExternalUsBankOrderParams,
  CreateExternalUsBankOrderResult,
  ExternalUsBankArgs,
  ExternalUsBankBaseDepositInformation,
  ExternalUsBankDepositInformation,
  ExternalUsBankDestination,
} from './external-us-bank/types';
export { PixClient } from './pix/pix-client';
export type {
  CreatePixDepositParams,
  CreatePixOrderOptions,
  CreatePixOrderParams,
  CreatePixOrderResult,
  PixDepositInformation,
  PixDocumentType,
  PixKeyType,
  PixPayoutInformation,
} from './pix/types';
export { PolygonClient } from './polygon/polygon-client';
export type {
  CreatePolygonOrderOptions,
  CreatePolygonOrderParams,
  CreatePolygonOrderResult,
  PolygonDepositInformation,
  PolygonSwapArgs,
  WithdrawToOperatorOptions,
  WithdrawToOperatorParams,
  WithdrawToOperatorResult,
} from './polygon/types';
export { PseClient } from './pse/pse-client';
// PSE — only unique types
export type {
  Bank,
  CreatePseOrderOptions,
  CreatePseOrderParams,
  CreatePseOrderResult,
  DepositInformation,
  ListBanksResult,
  PseCustomerData,
  PsePaymentArgs,
} from './pse/types';
export { calculateRateQuote } from './quote';
export type {
  PlaceRutentPartOptions,
  RouteClientOptions,
} from './route/route-client';
export { RouteClient } from './route/route-client';
export type {
  RouteContinuation,
  RouteCorridor,
  RouteEndpoint,
  RoutePart,
  RoutePartOwner,
  RouteQuote,
  RouteQuoteParams,
  RutentOrderState,
  RutentOrderStatus,
  RutentPort,
  RutentQuote,
  RutentQuoteRequest,
  RutentRoutePart,
  SwapsRates,
  SwapsRoutePart,
} from './route/types';
export { RtpClient } from './rtp/rtp-client';
export type {
  CreateRtpBaseOrderParams,
  CreateRtpKusamaOrderParams,
  CreateRtpOrderOptions,
  CreateRtpOrderParams,
  CreateRtpOrderResult,
  RtpBaseSwapArgs,
  RtpDepositInformation,
  RtpSourceMedium,
  RtpSwapArgs,
} from './rtp/types';
export { RutentPayoutClient } from './rutent-payout/payout-client';
export type {
  CreateRutentPayoutParams,
  RutentPayout,
  RutentPayoutBeneficiary,
} from './rutent-payout/types';
export { SpeiClient } from './spei/spei-client';
export type {
  CreateSpeiDepositParams,
  CreateSpeiOrderOptions,
  CreateSpeiOrderParams,
  CreateSpeiOrderResult,
  SpeiDepositInformation,
  SpeiPayoutInformation,
} from './spei/types';

// Swap client + top-level types
export { SwapClient } from './swap-client';
export type {
  Fee,
  FeeComponent,
  FeeComponentType,
  FeeRole,
  FindRatesParams,
  FindRatesResult,
  ListOrdersParams,
  ListOrdersResult,
  OrderStatus,
  RateLimits,
  RateQuote,
  RateQuoteFee,
  RateTuple,
  SwapRate,
} from './types';
