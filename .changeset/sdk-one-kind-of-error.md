---
'@bloque/sdk-core': minor
'@bloque/sdk': minor
'@bloque/sdk-swap': minor
'@bloque/sdk-accounts': minor
---

Every error is now a `BloqueError` with `code`, `message`, `requestId`, `response` and `next` (`fix`, `retry`, `approve` or `look`). The classes there were keep their names and fields.

What you may notice:

- A successful answer that isn't JSON now throws `E_UNREADABLE_ANSWER`. Before, it came back as an empty object. An empty answer passes as before.
- `code` now has a value in answers where it used to be empty, for example `IdempotencyKeyReused`.

`fix` speaks only of the call that failed: if an earlier one with the same key ended in `look`, check that one before using a new key.

The `BloqueError` interface, which described `BloqueResponse.error`, is replaced by the class.
