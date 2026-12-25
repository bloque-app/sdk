import {
  type OperationApprovalOptions,
  operationApprovalHeaders,
  requireOperationKey,
} from '@bloque/sdk-core';
import type { SwapOrder } from '../bank-transfer/types';
import type { OrderResponse } from './wire-types';

/** Options every function that creates an order takes. */
export interface CreateOrderOptions extends OperationApprovalOptions {
  /**
   * Your own key for this order, sent as the `Idempotency-Key` header. Use
   * the same one if you send the order again.
   */
  idempotencyKey?: string;

  /**
   * One key, one order, with no end date. `idempotencyKey` is then required.
   *
   * Sending the same order again with the same key, even with another rate,
   * returns the first one, with its first price and `order.existing: true`.
   * A different order with that key is refused with `E_ORDER_KEY_REUSED`, and
   * nothing is created. An order that failed is returned too: to try again,
   * use a new key.
   *
   * The same order means the same user, assets, mediums, amount and
   * `depositInformation`, exactly as sent the first time. A new BRE-B
   * `resolutionId`, for example, makes it a different one. The source account,
   * metadata and webhook address aren't compared: you get the first order as
   * it was made.
   *
   * `E_ORDER_KEY_REUSED` means the key already made an order. If you were
   * repeating one whose answer you lost, that order exists: find it with
   * `listOrders` before you use a new key, or you may pay twice.
   *
   * After an error whose `next` is `look`, send the same order again with the
   * same key: if it was created, you get that one. `execution` comes only in
   * the answer of the call that started the order's first step.
   */
  oneOrderPerKey?: boolean;
}

/**
 * Headers for `PUT /api/order`.
 *
 * @throws {BloqueConfigError} `oneOrderPerKey` without a valid key
 * @internal
 */
export function orderHeaders(
  options?: CreateOrderOptions,
): Record<string, string> {
  if (!options?.oneOrderPerKey) return operationApprovalHeaders(options);
  const idempotencyKey = requireOperationKey(options.idempotencyKey);
  return {
    ...operationApprovalHeaders({ ...options, idempotencyKey }),
    'Bloque-Order-Key': 'v1',
  };
}

/** @internal */
export function mapOrder(order: OrderResponse): SwapOrder {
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
    ...(order.existing ? { existing: true } : {}),
    metadata: order.metadata,
    webhookUrl: order.webhook_url,
    failureReason: order.failure_reason,
    failureDetails: order.failure_details,
    createdAt: order.created_at,
    updatedAt: order.updated_at,
  };
}
