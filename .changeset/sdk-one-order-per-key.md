---

'@bloque/sdk-core': minor
'@bloque/sdk': minor
'@bloque/sdk-swap': minor
---

`oneOrderPerKey: true` in the functions that create an order: the same `idempotencyKey` makes one order only. Sending the same order again returns the first one, with `order.existing: true`; a different one is refused with `E_ORDER_KEY_REUSED`, whose `next` is `fix`. Without the option nothing changes.

Orders from `breb` and `pse` now carry `webhookUrl`, `failureReason` and `failureDetails`, like the others.
