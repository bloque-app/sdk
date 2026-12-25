import { BloqueConfigError, BloqueError } from './errors';

const SIGNATURE_HEADER = 'x-bloque-signature';
const DEFAULT_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const MAX_AHEAD_MS = 5 * 60 * 1000;

export type BloqueNoticeErrorCode =
  | 'E_NOTICE_UNSIGNED'
  | 'E_NOTICE_BAD_SIGNATURE'
  | 'E_NOTICE_TOO_OLD'
  | 'E_NOTICE_UNREADABLE';

/** A notice that must not be acted on. */
export class BloqueNoticeError extends BloqueError {
  declare readonly code: BloqueNoticeErrorCode;

  constructor(message: string, code: BloqueNoticeErrorCode) {
    super(message, { code, next: 'fix' });
    this.name = 'BloqueNoticeError';
  }
}

/** The headers of the request: `Headers`, a plain object, or Node's. */
export type NoticeHeaders =
  | { get(name: string): string | null }
  | Record<string, string | string[] | undefined>;

export interface VerifyNoticeOptions {
  /** How old a notice may be, by its own signed time. @default 24 hours */
  maxAgeMs?: number;
  /** The current time. */
  now?: Date | number;
}

export interface VerifiedNotice {
  /**
   * The same in every repeat of one notice, and different for different
   * notices: store it, and skip a notice whose `id` you have handled.
   */
  id: string;
  /** What the notice is about, e.g. `order.status.updated` or `DEPOSIT` */
  event: string;
  /** When it was signed. `undefined` for the kinds that carry no time. */
  signedAt: Date | undefined;
  /** The notice itself, parsed */
  data: unknown;
}

type Json = Record<string, unknown>;

const object = (value: unknown): Json =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Json)
    : {};

const text = (value: unknown): string =>
  typeof value === 'string' ? value : '';

function signatureOf(headers: NoticeHeaders): string {
  let values: string[];
  if (typeof (headers as { get?: unknown }).get === 'function') {
    const value = (headers as { get(name: string): string | null }).get(
      SIGNATURE_HEADER,
    );
    // `Headers` joins repeated values with a comma.
    values = value ? value.split(',') : [];
  } else {
    values = Object.entries(headers ?? {})
      .filter(([name]) => name.toLowerCase() === SIGNATURE_HEADER)
      .flatMap(([, value]) => value ?? []);
  }
  if (values.length > 1) {
    throw new BloqueNoticeError(
      `The notice has more than one ${SIGNATURE_HEADER} header`,
      'E_NOTICE_BAD_SIGNATURE',
    );
  }
  const signature = values[0]?.trim();
  if (!signature) {
    throw new BloqueNoticeError(
      `The notice is not signed: it has no ${SIGNATURE_HEADER} header`,
      'E_NOTICE_UNSIGNED',
    );
  }
  return signature;
}

async function signedWith(
  body: Uint8Array<ArrayBuffer>,
  signature: Uint8Array<ArrayBuffer>,
  secrets: string[],
): Promise<boolean> {
  for (const secret of secrets) {
    const key = await crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(secret),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['verify'],
    );
    // Compares in constant time.
    if (await crypto.subtle.verify('HMAC', key, signature, body)) return true;
  }
  return false;
}

async function digest(body: Uint8Array<ArrayBuffer>): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', body));
  return `sha256:${Array.from(hash, (b) => b.toString(16).padStart(2, '0')).join('')}`;
}

/** A name made of the fields that identify a notice, when they do. */
function nameOf(data: Json): string | undefined {
  const event = text(data.event);
  const order = object(data.order);
  const orderSig = text(order.order_sig);
  if (orderSig && event === 'order.status.updated') {
    const status = text(order.status);
    return status ? `order:${orderSig}:${event}:${status}` : undefined;
  }
  if (orderSig && event === 'order.payment_on_ach_rail') {
    const payment = text(object(data.payment).id);
    return payment ? `order:${orderSig}:${event}:${payment}` : undefined;
  }

  const queue = text(data.queue_id);
  const status = text(data.status);
  const settlement = object(data.settlement);
  const operation = text(settlement.operation);
  const transaction = text(settlement.tx_hash);
  const reference = text(object(settlement.output).reference);
  // Without the item's reference, two transfers of one batch could match.
  if (queue && status && operation && transaction && reference) {
    return `settlement:${queue}:${status}:${operation}:${transaction}:${reference}`;
  }
  return undefined;
}

function eventOf(data: Json): string {
  if (text(data.queue_id) && text(data.status)) return 'settlement';
  if (data.type === 'notification') return 'card.notification';
  return text(data.event) || text(data.event_type) || 'unknown';
}

/**
 * Checks a notice sent to your `webhook_url` and returns what it says.
 *
 * Pass the body exactly as received, before any JSON parsing, and the
 * request's headers. It throws `BloqueNoticeError` for a notice that has no
 * signature, a wrong one, or is too old: a notice is never accepted unsigned.
 * It can't know whether it has seen a notice before; store `id` for that.
 *
 * @param secret - Your origin's webhook secret, or the new and the old one
 * while you change it
 *
 * @throws {BloqueNoticeError} The notice must not be acted on
 * @throws {BloqueConfigError} An empty secret or a bad option
 */
export async function verifyNotice(
  body: string | Uint8Array,
  headers: NoticeHeaders,
  secret: string | readonly string[],
  options: VerifyNoticeOptions = {},
): Promise<VerifiedNotice> {
  const secrets = typeof secret === 'string' ? [secret] : (secret ?? []);
  if (
    !Array.isArray(secrets) ||
    secrets.length === 0 ||
    !secrets.every((s) => typeof s === 'string' && s !== '')
  ) {
    throw new BloqueConfigError('The webhook secret is empty');
  }
  const maxAge = options.maxAgeMs ?? DEFAULT_MAX_AGE_MS;
  const now = new Date(options.now ?? Date.now()).getTime();
  if (!Number.isFinite(maxAge) || maxAge < 0 || !Number.isFinite(now)) {
    throw new BloqueConfigError('maxAgeMs or now is not a valid value');
  }
  if (typeof body !== 'string' && !(body instanceof Uint8Array)) {
    throw new BloqueNoticeError(
      'Pass the raw body, as a string or bytes, not the parsed object: the signature is over the bytes received',
      'E_NOTICE_UNREADABLE',
    );
  }

  const signature = signatureOf(headers);
  const bytes =
    typeof body === 'string'
      ? new TextEncoder().encode(body)
      : new Uint8Array(body);
  const hex = /^[0-9a-f]{64}$/i.test(signature) ? signature : '';
  const expected = new Uint8Array(
    (hex.match(/../g) ?? []).map((pair) => Number.parseInt(pair, 16)),
  );
  if (!hex || !(await signedWith(bytes, expected, secrets))) {
    throw new BloqueNoticeError(
      'The signature does not match the body',
      'E_NOTICE_BAD_SIGNATURE',
    );
  }

  let data: unknown;
  try {
    data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    // Nothing of the body goes into the error.
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new BloqueNoticeError(
      'The notice is not a JSON object',
      'E_NOTICE_UNREADABLE',
    );
  }
  const notice = data as Json;

  const time =
    notice.timestamp ??
    (notice.type === 'notification' ? notice.received_at : undefined);
  let signedAt: Date | undefined;
  if (time !== undefined) {
    signedAt = new Date(text(time));
    const age = now - signedAt.getTime();
    if (Number.isNaN(age)) {
      throw new BloqueNoticeError(
        "The notice's time can't be read",
        'E_NOTICE_UNREADABLE',
      );
    }
    if (age > maxAge || age < -MAX_AHEAD_MS) {
      throw new BloqueNoticeError(
        'The notice is too old, or dated in the future',
        'E_NOTICE_TOO_OLD',
      );
    }
  }

  return {
    id: nameOf(notice) ?? (await digest(bytes)),
    event: eventOf(notice),
    signedAt,
    data: notice,
  };
}
