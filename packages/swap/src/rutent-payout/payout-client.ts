import {
  BaseClient,
  BloqueConfigError,
  type OperationApprovalOptions,
  operationApprovalHeaders,
} from '@bloque/sdk-core';
import type {
  CreateRutentPayoutParams,
  RutentPayout,
  RutentPayoutBeneficiary,
} from './types';

/** rutent's payout reference: a lowercase UUIDv4 (Swaps' own pattern). */
const PAYOUT_REF =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const AMOUNT = /^[1-9][0-9]{0,30}$/;
const DESTINATION = /^0x[0-9a-fA-F]{64}$/;
/** Swaps' beneficiary formats (payment-rails payout-beneficiary.ts). */
const NAME = /^[^\p{C}]{1,255}$/u;
const ID_TYPE = /^[VE]$/;
const ID_NUMBER = /^[0-9]{5,9}$/;
const BANK_CODE = /^[0-9]{4}$/;
const PHONE = /^04[0-9]{9}$/;

interface BeneficiaryBody {
  name: string;
  id_type: 'V' | 'E';
  id_number: string;
  bank_code: string;
  phone: string;
}

/**
 * The beneficiary as Swaps reads it (trimmed, the name's spaces collapsed,
 * the id type upper-case). A refusal names the field, never its value.
 */
function beneficiaryBody(value: unknown): BeneficiaryBody {
  const invalid = (field: string) =>
    new BloqueConfigError(`beneficiary.${field} is missing or malformed`);
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new BloqueConfigError('beneficiary is missing or malformed');
  }
  const b = value as Partial<Record<keyof RutentPayoutBeneficiary, unknown>>;
  const text = (k: keyof RutentPayoutBeneficiary) =>
    typeof b[k] === 'string' ? (b[k] as string).trim() : '';
  const name = text('name').replace(/\s+/g, ' ');
  const idType = text('idType').toUpperCase();
  const idNumber = text('idNumber');
  const bankCode = text('bankCode');
  const phone = text('phone');
  if (!NAME.test(name)) throw invalid('name');
  if (!ID_TYPE.test(idType)) throw invalid('idType');
  if (!ID_NUMBER.test(idNumber)) throw invalid('idNumber');
  if (!BANK_CODE.test(bankCode)) throw invalid('bankCode');
  if (!PHONE.test(phone)) throw invalid('phone');
  return {
    name,
    id_type: idType as 'V' | 'E',
    id_number: idNumber,
    bank_code: bankCode,
    phone,
  };
}

interface PayoutResponse {
  payout_ref: string;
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
   * Creates the withdrawal that pays `payoutRef`, with your own session. It
   * needs your passkey approval of the payout, the account, the exact amount,
   * the reserve and the person paid: the first call throws
   * `BloqueApprovalRequiredError`; wrap it in `withApproval` (or repeat with
   * `{ approval }`, the same parameters). The beneficiary travels only in the
   * request body. The withdrawal is held, not sent: the order filer attaches
   * it to the order and only then is it sent, within `attachBy`. One
   * withdrawal per payout reference.
   *
   * @throws {BloqueConfigError} If an argument is invalid or there is no session
   * @throws {BloqueApprovalRequiredError} Until you approve it with your passkey
   *
   * @example
   * ```typescript
   * const payout = await withApproval(
   *   (approval) =>
   *     bloque.swap.rutentPayout.createPayout(
   *       { payoutRef, accountUrn, amount, destination, beneficiary },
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
    const payoutRef = params?.payoutRef?.trim();
    if (!payoutRef || !PAYOUT_REF.test(payoutRef)) {
      throw new BloqueConfigError(
        'payoutRef must be a lowercase UUIDv4 (rutent mints it)',
      );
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
    const beneficiary = beneficiaryBody(params?.beneficiary);
    const r = await this.httpClient.request<PayoutResponse>({
      method: 'POST',
      path: '/api/swap/rutent/payouts',
      body: {
        payout_ref: payoutRef,
        account_urn: accountUrn,
        amount,
        destination: destination.toLowerCase(),
        beneficiary,
      },
      headers: operationApprovalHeaders(options),
    });
    // The server must answer for exactly the payout that was sent: never
    // show the holder a different payout, amount or destination.
    if (
      r?.payout_ref !== payoutRef ||
      r.amount !== amount ||
      r.destination?.toLowerCase() !== destination.toLowerCase()
    ) {
      // The request was sent: the payout may exist.
      throw new BloqueConfigError(
        'The payout the server returned does not match the one requested',
        { next: 'look' },
      );
    }
    return {
      payoutRef: r.payout_ref,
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
