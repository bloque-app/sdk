import { BloqueError, type ErrorNext } from '@bloque/sdk-core';

/** Base of every error the rutent intake client throws. */
export class RutentError extends BloqueError {
  override readonly name: string = 'RutentError';
}

/** rutent answered 400: the request is malformed and nothing was recorded. */
export class RutentMalformedRequestError extends RutentError {
  override readonly name = 'RutentMalformedRequestError';
  readonly status = 400;
  readonly detail: string;
  constructor(call: string, detail: string) {
    super(`rutent refused the ${call} call as malformed`, {
      next: 'fix',
      response: detail,
    });
    this.detail = detail;
  }
}

/**
 * `told` only reads. After any other call whether it was carried out is not
 * known. `any` is a setup fault: nothing was sent.
 */
function transportNext(call: string, status?: number): ErrorNext {
  if (call === 'any') return 'fix';
  if (call !== 'told') return 'look';
  return status !== undefined && status >= 400 && status < 500 && status !== 429
    ? 'fix'
    : 'retry';
}

/** The call did not reach rutent's answer: network failure, 5xx, bad body. */
export class RutentTransportError extends RutentError {
  override readonly name = 'RutentTransportError';
  readonly status?: number;
  constructor(call: string, message: string, status?: number) {
    super(`rutent ${call} call failed: ${message}`, {
      next: transportNext(call, status),
    });
    this.status = status;
  }
}

/** rutent said `unavailable` on every attempt. Sending the call again is safe. */
export class RutentUnavailableError extends RutentError {
  override readonly name = 'RutentUnavailableError';
  constructor(call: string) {
    super(`rutent was unavailable for the ${call} call; send it again`, {
      next: 'retry',
    });
  }
}

/** Policy opened no session. `why` is the stable class it told. */
export class RutentSessionRefusedError extends RutentError {
  override readonly name = 'RutentSessionRefusedError';
  readonly why: string;
  constructor(why: string) {
    super(`rutent opened no session: ${why}`, { next: 'fix', code: why });
    this.why = why;
  }
}

/** rutent refused the request, or the order can't proceed, for this class. */
export class RutentRefusedError extends RutentError {
  override readonly name = 'RutentRefusedError';
  readonly refusal: string;
  constructor(refusal: string) {
    super(`rutent refused: ${refusal}`, { next: 'fix', code: refusal });
    this.refusal = refusal;
  }
}

/** The order waits (`destination_not_yet_resolved`, `owner_changed`, ...). */
export class RutentOrderWaitingError extends RutentError {
  override readonly name = 'RutentOrderWaitingError';
  readonly wait: string;
  constructor(wait: string) {
    super(`rutent order is waiting: ${wait}`, { code: wait });
    this.wait = wait;
  }
}

/** rutent told nothing for this reason (`conflicting`, `not_now`, ...). */
export class RutentNotToldError extends RutentError {
  override readonly name = 'RutentNotToldError';
  readonly reason: string;
  /** The order the key opened, on `conflicting` */
  readonly order?: string;
  /** The class, on `refused` */
  readonly refusal?: string;
  constructor(
    call: string,
    reason: string,
    extra?: { order?: string; refusal?: string },
  ) {
    super(`rutent told nothing for the ${call} call: ${reason}`, {
      code: reason,
    });
    this.reason = reason;
    this.order = extra?.order;
    this.refusal = extra?.refusal;
  }
}

/** An answer, or an id, that doesn't follow the intake contract. */
export class RutentProtocolError extends RutentError {
  override readonly name = 'RutentProtocolError';
}
