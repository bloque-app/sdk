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
- The HTTPS transport keeps its own connection pool, always checks rutent's server certificate, and takes an optional `servername` for a local port-forward.
