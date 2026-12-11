import {
  BaseClient,
  BloqueConfigError,
  type OperationApprovalOptions,
  operationApprovalHeaders,
} from '@bloque/sdk-core';
import type { CreateRutentPayoutParams, RutentPayout } from './types';

const ORDER_ID = /^[A-Za-z0-9_.:-]{1,128}$/;
const AMOUNT = /^[1-9][0-9]{0,30}$/;
const DESTINATION = /^0x[0-9a-fA-F]{64}$/;

interface PayoutResponse {
  order_id: string;
  withdrawal_op: string;
  account_urn: string;
  amount: string;
  asset: string;
  destination: string;
  attach_by: string;
  status: RutentPayout['status'];
}

/**
 * The customer leg of a Bloque→Venezuela order: your own bUSDC withdrawal to
 * the order's reserve.
 */
export class RutentPayoutClient extends BaseClient {
  /**
   * Creates the withdrawal that pays `orderId`, with your own session. It
   * needs your passkey approval of the order, the account, the exact amount
   * and the reserve: the first call throws `BloqueApprovalRequiredError`;
   * wrap it in `withApproval` (or repeat with `{ approval }`). The
   * withdrawal is held, not sent: the order filer attaches it to the order
   * and only then is it sent, within `attachBy`. One withdrawal per order.
   *
   * @throws {BloqueConfigError} If an argument is invalid or there is no session
   * @throws {BloqueApprovalRequiredError} Until you approve it with your passkey
   *
   * @example
   * ```typescript
   * const payout = await withApproval(
   *   (approval) =>
   *     bloque.swap.rutentPayout.createPayout(
   *       { orderId, accountUrn, amount, destination },
   *       { approval },
   *     ),
   *   { onApprovalRequired: (e) => show(e.approvalUrl) },
   * );
   * ```
   */
  async createPayout(
    params: CreateRutentPayoutParams,
    options?: OperationApprovalOptions,
  ): Promise<RutentPayout> {
    if (!this.httpClient.urn) {
      throw new BloqueConfigError(
        'User URN is not available. Please connect to a session first.',
      );
    }
    const orderId = params?.orderId?.trim();
    if (!orderId || !ORDER_ID.test(orderId)) {
      throw new BloqueConfigError('orderId is missing or malformed');
    }
    const accountUrn = params?.accountUrn?.trim();
    if (!accountUrn?.startsWith('did:bloque:account:')) {
      throw new BloqueConfigError('accountUrn is missing or malformed');
    }
    const amount = params?.amount?.trim();
    if (!amount || !AMOUNT.test(amount)) {
      throw new BloqueConfigError(
        'amount must be a positive integer string of minor units',
      );
    }
    const destination = params?.destination?.trim();
    if (!destination || !DESTINATION.test(destination)) {
      throw new BloqueConfigError(
        'destination must be 0x plus 64 hex characters',
      );
    }
    const r = await this.httpClient.request<PayoutResponse>({
      method: 'POST',
      path: '/api/swap/rutent/payouts',
      body: {
        order_id: orderId,
        account_urn: accountUrn,
        amount,
        destination: destination.toLowerCase(),
      },
      headers: operationApprovalHeaders(options),
    });
    // The server must answer for exactly the payout that was sent: never
    // show the holder a different order, amount or destination.
    if (
      r?.order_id !== orderId ||
      r.amount !== amount ||
      r.destination?.toLowerCase() !== destination.toLowerCase()
    ) {
      throw new BloqueConfigError(
        'The payout the server returned does not match the one requested',
      );
    }
    return {
      orderId: r.order_id,
      withdrawalOp: r.withdrawal_op,
      accountUrn: r.account_urn,
      amount: r.amount,
      asset: r.asset,
      destination: r.destination,
      attachBy: r.attach_by,
      status: r.status,
    };
  }
}
