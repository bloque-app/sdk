---
'@bloque/sdk-core': minor
'@bloque/sdk': minor
'@bloque/sdk-swap': minor
'@bloque/sdk-accounts': minor
---

`requireOperationKey(key)`, and one warning per process when a call that moves money is made without an idempotency key (`warnOnMissingKey: false` turns it off). Nothing else changes.
