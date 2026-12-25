import { BloqueConfigError } from './errors';

const MAX_KEY_LENGTH = 128;

/**
 * For calls where the idempotency key is required: it throws before anything
 * is sent. Returns the key without surrounding spaces.
 *
 * @throws {BloqueConfigError} The key is missing, empty or too long
 */
export function requireOperationKey(key: unknown): string {
  const trimmed = typeof key === 'string' ? key.trim() : '';
  if (!trimmed) {
    throw new BloqueConfigError('idempotencyKey is required');
  }
  if (trimmed.length > MAX_KEY_LENGTH) {
    throw new BloqueConfigError(
      `idempotencyKey must be at most ${MAX_KEY_LENGTH} characters`,
    );
  }
  return trimmed;
}

/** One warning per process, however many copies of this module are loaded. */
const WARNED = Symbol.for('@bloque/sdk:missing-key-warned');

/** @internal */
export function warnMissingKey(): void {
  const scope = globalThis as { [WARNED]?: boolean };
  if (scope[WARNED]) return;
  scope[WARNED] = true;
  console.warn(
    '[bloque] A call that moves money was made without an idempotency key. Pass `idempotencyKey`, the same one if you send that operation again. Set `warnOnMissingKey: false` in the SDK config to turn this warning off.',
  );
}
