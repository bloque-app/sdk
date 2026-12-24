import { z } from 'zod/v4';

/** The input every tool that writes money or creates something billable takes. */
export const idempotencyKeyInput = z
  .string()
  .regex(
    /^[A-Za-z0-9._:-]{8,128}$/,
    '8 to 128 letters, digits, ".", "_", ":" or "-"',
  )
  .describe(
    'Required. Names this one operation. For a new operation make up a new unique value (for example a UUID), even if every other input equals an earlier one. To retry the same operation (an error, a timeout, a lost answer, a restart) send exactly the same value and the same other inputs, so it is not done twice. Never make up a new value just to retry.',
  );

/** Added to the description of the tools that create an order. */
export const ORDER_KEY_NOTE =
  'A retry with the same idempotencyKey uses the quote of the first attempt. If that fails because the quote expired (E_RATE_EXPIRED), no order was created: start again with a new key.';
