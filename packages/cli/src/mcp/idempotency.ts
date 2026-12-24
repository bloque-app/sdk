import { z } from 'zod/v4';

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
  'A retry with the same idempotencyKey returns the first result without sending. If the answer was lost, it is sent again only during the first 50 minutes; after that the tool stops: look for the transfer with list_account_movements before using a new key.';

/** Added to the description of the tools that create an order. */
export const ORDER_KEY_NOTE =
  'A retry with the same idempotencyKey returns the first result without sending. If the answer was lost, the order is sent again, with the quote of the first attempt, only during the first 50 minutes; after that the tool stops: look for the order before using a new key. If a retry fails because the quote expired (E_RATE_EXPIRED), no order was created: start again with a new key.';

/** Added to the description of the tools that create something billable. */
export const CREATE_KEY_NOTE =
  'A retry with the same idempotencyKey does not create again what was already created. If the answer was lost, it is sent again only during the first 50 minutes; after that, or if a retry is answered with a 409, it may exist already: list your cards, accounts or keys before using a new key.';
