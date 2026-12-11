import type { HttpClient } from '@bloque/sdk-core';
import { BaseClient, BloqueConfigError } from '@bloque/sdk-core';
import { BankTransferClient } from './bank-transfer/bank-transfer-client';
import type { SwapOrder } from './bank-transfer/types';
import { BrebClient } from './breb/breb-client';
import { C2pClient } from './c2p/c2p-client';
import { ExternalUsBankSwapClient } from './external-us-bank/external-us-bank-client';
import type {
  CancelSubscriptionResponse,
  FindRatesResponse,
  ListOrdersResponse,
  OrderResponse,
  Rate,
} from './internal/wire-types';
import { PixClient } from './pix/pix-client';
import { PolygonClient } from './polygon/polygon-client';
import { PseClient } from './pse/pse-client';
import { RtpClient } from './rtp/rtp-client';
import { RutentPayoutClient } from './rutent-payout/payout-client';
import { SpeiClient } from './spei/spei-client';
import type {
  CancelSubscriptionParams,
  CancelSubscriptionResult,
  FindRatesParams,
  FindRatesResult,
  ListOrdersParams,
  ListOrdersResult,
  SwapRate,
} from './types';

/**
 * Swap client for finding exchange rates
 *
 * Provides access to exchange rate discovery and swapping functionality.
 * - pse: PSE utilities (bank listing, etc.)
 * - bankTransfer: Generic bank transfer cash-out (supports all Colombian banks)
 * - breb: BRE-B cash-out via a resolved recipient key, and BRE-B on-ramp deposit
 * - rtp: US instant bank payout (Kusama → US bank via RTP)
 * - externalUsBank: US bank ACH on-ramp (external US bank → Kusama)
 * - spei: MXN pay-ins and payouts via SPEI
 * - pix: BRL pay-ins and payouts via PIX
 * - polygon: withdraw a USDC balance to a Polygon address (approved with the owner's passkey)
 * - c2p: hand over a payer's C2P authorization for a VES pay-in
 * - rutentPayout: pay a Bloque→Venezuela order from your own bUSDC
 */
export class SwapClient extends BaseClient {
  readonly pse: PseClient;
  readonly bankTransfer: BankTransferClient;
  readonly breb: BrebClient;
  readonly rtp: RtpClient;
  readonly externalUsBank: ExternalUsBankSwapClient;
  readonly spei: SpeiClient;
  readonly pix: PixClient;
  readonly polygon: PolygonClient;
  readonly c2p: C2pClient;
  readonly rutentPayout: RutentPayoutClient;

  constructor(httpClient: HttpClient) {
    super(httpClient);
    this.pse = new PseClient(this.httpClient);
    this.bankTransfer = new BankTransferClient(this.httpClient);
    this.breb = new BrebClient(this.httpClient);
    this.rtp = new RtpClient(this.httpClient);
    this.externalUsBank = new ExternalUsBankSwapClient(this.httpClient);
    this.spei = new SpeiClient(this.httpClient);
    this.pix = new PixClient(this.httpClient);
    this.polygon = new PolygonClient(this.httpClient);
    this.c2p = new C2pClient(this.httpClient);
    this.rutentPayout = new RutentPayoutClient(this.httpClient);
  }
  /**
   * Find available exchange rates
   *
   * Retrieves exchange rates for a given asset pair and optional filters.
   *
   * @param params - Rate search parameters
   * @returns Promise resolving to available rates
   *
   * @example
   * ```typescript
   * const result = await bloque.swap.findRates({
   *   fromAsset: 'COP/2',
   *   toAsset: 'DUSD/6',
   *   fromMediums: ['bancolombia'],
   *   toMediums: ['kusama'],
   *   amountSrc: '50000000' // 500000.00 COP (scaled by 2 decimals)
   * });
   *
   * console.log(result.rates[0].ratio);
   * ```
   */
  async findRates(params: FindRatesParams): Promise<FindRatesResult> {
    const queryParams = new URLSearchParams();

    // Build edge parameter as JSON array [from_asset, to_asset]
    const edge = JSON.stringify([params.fromAsset, params.toAsset]);
    queryParams.append('edge', edge);

    // Add required from_medium as JSON array
    queryParams.append('from_medium', JSON.stringify(params.fromMediums));

    // Add required to_medium as JSON array
    queryParams.append('to_medium', JSON.stringify(params.toMediums));

    // Add optional amount parameters (provide one or the other, not both)
    if (params.amountSrc !== undefined) {
      queryParams.append('amount_src', params.amountSrc);
    }

    if (params.amountDst !== undefined) {
      queryParams.append('amount_dst', params.amountDst);
    }

    // Add optional sorting parameters
    if (params.sort) {
      queryParams.append('sort', params.sort);
    }

    if (params.sortBy) {
      queryParams.append('sort_by', params.sortBy);
    }

    const queryString = queryParams.toString();
    const path = `/api/rates?${queryString}`;

    const response = await this.httpClient.request<FindRatesResponse>({
      method: 'GET',
      path,
    });

    return {
      rates: response.rates.map((rate) => this._mapRateResponse(rate)),
    };
  }

  /**
   * List orders for the authenticated user (taker)
   *
   * @param params - Optional filter parameters
   * @returns Promise resolving to list of orders
   *
   * @example
   * ```typescript
   * const { orders } = await bloque.swap.listOrders();
   *
   * // With filters
   * const { orders } = await bloque.swap.listOrders({
   *   status: 'completed',
   *   after: Date.now() - 86400000,
   * });
   * ```
   */
  async listOrders(params: ListOrdersParams = {}): Promise<ListOrdersResult> {
    const takerUrn = this.httpClient.urn;
    if (!takerUrn) {
      throw new BloqueConfigError(
        'User URN is not available. Please connect to a session first.',
      );
    }

    const queryParams = new URLSearchParams();

    if (params.orderSig) queryParams.set('order_sig', params.orderSig);
    if (params.swapSig) queryParams.set('swap_sig', params.swapSig);
    if (params.rateSig) queryParams.set('rate_sig', params.rateSig);
    if (params.makerUrn) queryParams.set('maker_urn', params.makerUrn);
    if (params.status) queryParams.set('status', params.status);
    if (params.graphId) queryParams.set('graph_id', params.graphId);
    if (params.after !== undefined)
      queryParams.set('after', params.after.toString());
    if (params.before !== undefined)
      queryParams.set('before', params.before.toString());

    const qs = queryParams.toString();
    const path = `/api/order/taker/${takerUrn}${qs ? `?${qs}` : ''}`;

    const response = await this.httpClient.request<ListOrdersResponse>({
      method: 'GET',
      path,
    });

    return {
      orders: response.orders.map((order) => this._mapOrderResponse(order)),
    };
  }

  /**
   * Cancel a recurring subscription created via recurring-card graphs.
   *
   * This sets a cancellation flag on the underlying instruction graph so future
   * occurrences stop. In-flight occurrences are not interrupted.
   */
  async cancelSubscription(
    params: CancelSubscriptionParams,
  ): Promise<CancelSubscriptionResult> {
    const response = await this.httpClient.request<CancelSubscriptionResponse>({
      method: 'POST',
      path: `/api/order/${params.orderId}/cancel-subscription`,
    });

    return {
      status: response.result.status,
      cursor: response.result.cursor,
      orderId: response.result.order_id,
      graphId: response.result.graph_id,
    };
  }

  /**
   * Maps API order response to SDK format
   * @internal
   */
  private _mapOrderResponse(order: OrderResponse): SwapOrder {
    return {
      id: order.id,
      orderSig: order.order_sig,
      rateSig: order.rate_sig,
      swapSig: order.swap_sig,
      taker: order.taker,
      maker: order.maker,
      fromAsset: order.from_asset,
      toAsset: order.to_asset,
      fromMedium: order.from_medium,
      toMedium: order.to_medium,
      fromAmount: order.from_amount,
      toAmount: order.to_amount,
      at: order.at,
      graphId: order.graph_id,
      status: order.status,
      metadata: order.metadata,
      webhookUrl: order.webhook_url,
      failureReason: order.failure_reason,
      failureDetails: order.failure_details,
      createdAt: order.created_at,
      updatedAt: order.updated_at,
    };
  }

  /**
   * Maps API rate response to SDK format
   * @internal
   */
  private _mapRateResponse(rate: Rate): SwapRate {
    return {
      id: rate.id,
      sig: rate.sig,
      swapSig: rate.swap_sig,
      maker: rate.maker,
      edge: rate.edge,
      fee: {
        at: rate.fee.at,
        value: rate.fee.value,
        formula: rate.fee.formula,
        components: rate.fee.components.map((component) => ({
          at: component.at,
          name: component.name,
          type: component.type,
          value: component.value,
          percentage: component.percentage,
          pair: component.pair,
          amount: component.amount,
          ...(component.role ? { role: component.role } : {}),
          ...(component.role_expression
            ? { roleExpression: component.role_expression }
            : {}),
        })),
      },
      at: rate.at,
      until: rate.until,
      fromMediums: rate.from_medium,
      toMediums: rate.to_medium,
      rate: rate.rate,
      ratio: rate.ratio,
      fromLimits: rate.from_limits,
      toLimits: rate.to_limits,
      createdAt: rate.created_at,
      updatedAt: rate.updated_at,
    };
  }
}
