---
'@bloque/sdk-swap': patch
---

`RutentIntakeClient` reads an order whose value went on to other orders: `status()` returns the new state `handed_on` with `linkedOrders`, and `accept()` and `placed()` treat that order as placed. A `stuck` or `returned_to_origin` order carries `linkedOrders` too when a part of it was handed on. An unknown status is still an error, and the message now names it.
