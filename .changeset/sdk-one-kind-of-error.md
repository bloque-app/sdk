---
'@bloque/sdk-core': minor
'@bloque/sdk': minor
'@bloque/sdk-swap': minor
'@bloque/sdk-accounts': minor
---

Every error is now a `BloqueError` with `code`, `message`, `requestId`, `response` and `next` (`fix`, `retry`, `approve` or `look`). The classes there were keep their names and fields. `code` is filled from each shape of answer, and a success answer that can't be read now throws (`E_UNREADABLE_ANSWER`). The `BloqueError` interface, which described `BloqueResponse.error`, is replaced by the class.
