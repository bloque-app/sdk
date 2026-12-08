---
"@bloque/sdk-swap": patch
---

`RutentIntakeClient.quote()` stops at an order that can't proceed. When `open` (or the placement's `told`) already answers `cant_proceed`, the client throws `RutentRefusedError` with rutent's class (for example `destination_refused`) and never quotes that order. It used to quote it anyway and surface rutent's `not_now`, which lost the reason. A no-route class still reads as no quotes.
