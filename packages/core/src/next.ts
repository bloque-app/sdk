/**
 * What to do after an error.
 *
 * - `fix`: it won't work as it was sent. This call did nothing. If an earlier
 *   one with the same key ended in `look`, that one is still open: check it
 *   before using a new key.
 * - `retry`: send the same again, with the same key.
 * - `approve`: the account owner has to approve it.
 * - `look`: whether it was done is not known. Check before repeating.
 */
export type ErrorNext = 'fix' | 'retry' | 'approve' | 'look';

/** Codes that mean the account owner still has to approve. */
const APPROVAL_CODES = new Set([
  'E_APPROVAL_REQUIRED',
  'E_APPROVAL_PENDING',
  'E_APPROVAL_EXPIRED',
  'E_APPROVAL_INVALID',
]);

/**
 * Refusals the API answers before it does anything. A 4xx with a code that is
 * not listed here is `look` for a call that changes something.
 */
const REFUSAL_CODES = new Set([
  // Who is calling
  'E_INVALID_TOKEN',
  'E_LOGIN_NOT_TAKEN_HERE',
  // What was sent
  'E_RETURN_URL_NOT_ALLOWED',
  'E_APPROVAL_ARGS_REQUIRED',
  'E_APPROVAL_MULTIPLE_OWNERS',
  'E_APPROVAL_ACCOUNTS_NOT_READY',
  // Taking an order
  'E_ORDER_KEY_REUSED',
  'E_RATE_EXPIRED',
  'E_RATE_NOT_FOUND',
  'E_AMOUNT_OUT_OF_BOUNDS',
  'E_UNSUPPORTED_FROM_MEDIUM',
  'E_UNSUPPORTED_TO_MEDIUM',
  'E_KYC_REQUIRED',
  'E_KYC_REJECTED',
]);

/**
 * Verification and limit checks. They run before anything moves, except in a
 * batch, where part of it can already be on its way.
 */
const CHECK_CODES = new Set([
  'E_VERIFICATION_REQUIRED',
  'E_VERIFICATION_PENDING',
  'E_TIER_LIMIT_EXCEEDED',
]);

const BATCH_PATH = '/api/accounts/batch/transfer';

const IN_PROGRESS = /still being processed/i;

export interface NextContext {
  /** The call changes nothing: repeating it is harmless. */
  reading: boolean;
  /** The caller chose the `Idempotency-Key`. */
  callerKey: boolean;
  path: string;
  /** Absent when no answer arrived. */
  status?: number;
  code?: string;
  message?: string;
}

export function nextFor(context: NextContext): ErrorNext {
  const { reading, callerKey, path, status, code, message } = context;
  const repeat: ErrorNext = reading || callerKey ? 'retry' : 'look';

  if (status === undefined || status >= 500) return reading ? 'retry' : 'look';
  if (status < 400) return reading ? 'retry' : 'look';
  if (status === 428 || (code && APPROVAL_CODES.has(code))) return 'approve';
  if (code && REFUSAL_CODES.has(code)) return 'fix';
  if (code && CHECK_CODES.has(code)) {
    return reading || !path.startsWith(BATCH_PATH) ? 'fix' : 'look';
  }
  if (status === 429) return repeat;
  if (status === 409 && message && IN_PROGRESS.test(message)) return repeat;
  return reading ? 'fix' : 'look';
}
