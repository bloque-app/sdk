---
"@bloque/sdk-swap": minor
"@bloque/sdk": minor
---

Route a transfer across Swaps and rutent while rutent takes over provider by provider:

- New `RouteClient` takes a table of corridors. A pair rutent serves alone goes straight to rutent. A pair it doesn't serve yet starts on Swaps, which takes the value to the user's account on a public node (Kreivo), and rutent takes it the rest of the way with an ordinary order from there.
- `quote()` returns one combined price. Swaps' part is firm while its rate holds. rutent's part after Swaps is an estimate, since a rutent quote holds only until its `validUntil`.
- `placeRutentPart()` runs once Swaps' order completes, with what arrived and an `idempotencyKey` (the Swaps order's id). It accepts rutent's quote while it still holds for that amount, or quotes again. A price at least as good as the one shown is placed. A worse one returns `needs_acceptance`, and the value stays in the user's account until they accept it with `acceptRequote(route, quote, ...)`, which quotes again if that quote expired. With no route, it returns `no_route`. There is no refund flow.
- No rutent order ever spends more than what arrived: a quote asking for more is never taken, however good.
- rutent's calls (quote, accept, status) go through a `RutentPort` you pass in. Its `accept` must place at most one order per `idempotencyKey`: the same key and quote return the first order, and the same key with another quote is refused, so a retry never spends the account twice. rutent adds this key to its order intake in M4; until then, never retry `accept` automatically. The HTTPS transport to rutent comes later.

Each part keeps its own records: Swaps' order stays in Swaps, and rutent's order and guarantees cover only rutent's part.
