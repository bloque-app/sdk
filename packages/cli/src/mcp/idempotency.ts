import { z } from 'zod/v4';
import type { OperationStore } from '../session/operations.ts';

const keyInput = (pattern: RegExp) =>
  z
    .string()
    .regex(pattern, '8 to 100 letters, digits, ".", "_", ":" or "-"')
    .describe(
      'Required. Names this one operation. For a new operation make up a new unique value (for example a UUID), even if every other input equals an earlier one. To retry the same operation (an error, a timeout, a lost answer, a restart) send exactly the same value and the same other inputs, so it is not done twice. Never make up a new value just to retry.',
    );

/** The input every tool that writes money or creates something billable takes. */
export const idempotencyKeyInput = keyInput(/^[A-Za-z0-9._:-]{8,100}$/);

/**
 * For the tools that a workflow hands its funding step back to: they also take
 * the `<key>:fund` it derived, however long the workflow's own key is.
 */
export const fundingKeyInput = keyInput(/^[A-Za-z0-9._:-]{8,100}(:fund)?$/);

/** Added to the description of the tools that send a transfer. */
export const TRANSFER_KEY_NOTE =
  'A retry with the same idempotencyKey returns the first result without sending. If no result came back (a lost answer or an error), it is sent again only during the first 50 minutes; after that the tool stops: look for the transfer with list_account_movements before using a new key.';

/** Added to the description of the tools that create an order. */
export const ORDER_KEY_NOTE =
  "A retry with the same idempotencyKey returns a saved summary of the first result without sending. If no result came back (a lost answer or an error), the order is sent again, with the quote of the first attempt, only during the first 50 minutes; after that the tool stops: the order may exist, so check list_orders and ask the account's owner before creating another one. If a retry fails because the quote expired (E_RATE_EXPIRED), do the same.";

/** Added to the description of the tools that create something billable. */
export const CREATE_KEY_NOTE =
  'A retry with the same idempotencyKey does not create again what was already created. If no result came back (a lost answer or an error), it is sent again only during the first 50 minutes; after that, or if a retry is answered with a 409, it may exist already: list your cards, accounts or keys before using a new key.';

/** Added to the tools that also set up a card. */
export const CARD_SETTINGS_NOTE =
  'Card settings with no result are sent again within the same 50 minutes; after that the tool stops: check the card with get_account.';

/** A failure that no repeat can fix, so none is advised. */
export class FinalError extends Error {}

/**
 * Runs a step of a workflow. If something was already created under its key,
 * an error says what, and how to go on without creating it again. `run` gets
 * that same advice, to end its own message with.
 */
export async function afterCreating<T>(
  operations: OperationStore,
  key: string,
  tool: string,
  step: string,
  finish: string,
  run: (advice?: string) => Promise<T>,
): Promise<T> {
  const made = operations.made(key);
  if (made.length === 0) return await run();
  // Once there is a card, nothing that would create one is offered.
  const early = step === 'account' || step === 'polygon';
  const how =
    early && made.some((m) => m.startsWith('card '))
      ? 'check what exists with get_account'
      : finish;
  const advice = `Already created: ${made.join(', ')}. The ${step} step failed: do not repeat ${tool} with a new idempotencyKey. Repeat this call with the same idempotencyKey, or ${how}.`;
  try {
    return await run(advice);
  } catch (err) {
    if (
      err instanceof Error &&
      !(err instanceof FinalError) &&
      !err.message.includes(advice)
    ) {
      err.message = `${err.message} ${advice}`;
    }
    throw err;
  }
}
