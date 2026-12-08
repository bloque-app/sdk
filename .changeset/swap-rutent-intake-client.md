---
"@bloque/sdk-swap": minor
---

Add `RutentIntakeClient`, a `RutentPort` over rutent's public intake contract 1.0.0, from the new Node-only entry `@bloque/sdk-swap/rutent`:

- Mutual TLS: it takes `{ baseUrl, cert, key, ca }`, and the client certificate names the caller. A browser can't present one, so the main entry never imports `node:https`.
- `quote()` runs `open_session`, `open` under a fresh key and `quote`. The quote's id carries the key, the order and the digest exactly as rutent told it. `accept()` sends that digest back unchanged and is safe to repeat. `status()` reads the order by its key.
- The ids `open` needs and `RouteClient` doesn't have (parties, reserves, nodes, holder, inputs, needs) come in per corridor, as `RutentCorridorConfig`.
- Every refusal and `not_told` answer maps to a typed error (`RutentNotToldError`, `RutentRefusedError`, `RutentSessionRefusedError`, ...). A 400 is `RutentMalformedRequestError`, other failures are `RutentTransportError`, and `unavailable` is sent again before it surfaces as `RutentUnavailableError`.
- `RutentOrderStatus` reports every state with rutent's reason: `opened`, `waiting_for_customer`, `accepted` (in flight), `cant_proceed`, and intake 1.1.0's `delivered` (as `completed`) and `stuck`.
- `RutentQuote.fee` is now `feesOnTop`: only the charges on top of the providers' own terms. What the customer pays is `amountIn` against `amountOut`.
- `RutentPort.placed()`: before it places, `RouteClient` asks whether this placement (its idempotency key, or a quote it was shown) already started an order, so a lost answer or a duplicate call never places a second one. A re-quote opens under the placement's own key (`placementKey`), the same on every retry.
- `RutentPort.requote()`: when a shown quote expires, a re-quote for the same amount prices that same order again (`quote` on its order), so there's still one order even if the late `accept` went through. A re-quote for a different amount uses the placement's own order: it reads it with `told` first and only opens it if it doesn't exist yet, so a retry never opens a second session.
- `PlaceRutentPartOptions.amountIn` is fixed per placement: every call for one `idempotencyKey` must carry the same amount, taken from your records and never from a live balance. A different amount is a different placement with its own key.
- A session id is new on every attempt to open an order, so a retry after a failed `open` isn't refused for reusing it. A quote with no stated validity holds 60 s from when it was told.
- Placing more than about 14 minutes after `quote()` answers `no_route` (the order's session has ended): quote again under a new key.
- Sessions last 840 s by default (`sessionTtlSeconds`), and anything over rutent's 900 s cap is refused at construction.
- The HTTPS transport keeps its own connection pool, always checks rutent's server certificate, and takes an optional `servername` for a local port-forward.
