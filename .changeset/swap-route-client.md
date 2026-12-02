---
"@bloque/sdk-swap": minor
"@bloque/sdk": minor
---

Route a transfer across Swaps and rutent while rutent takes over provider by provider:

- New `RouteClient` takes a table of corridors. A pair rutent serves alone goes straight to rutent. A pair it doesn't serve yet starts on Swaps, which takes the value to the user's account on a public node (Kreivo), and rutent takes it the rest of the way with an ordinary order from there.
- `quote()` returns one combined price. Swaps' part is firm while its rate holds. rutent's part after Swaps is an estimate, since a rutent quote holds only until its `validUntil`.
- `placeRutentPart()` runs once Swaps' order completes. It accepts rutent's quote while it still holds for the amount that arrived, or quotes again. A price at least as good as the one shown is placed. A worse one returns `needs_acceptance`, and the value stays in the user's account until they accept it with `acceptRequote()`. With no route, it returns `no_route`. There is no refund flow.
- rutent's calls (quote, accept, status) go through a `RutentPort` you pass in. The HTTPS transport to rutent comes later.

Each part keeps its own records: Swaps' order stays in Swaps, and rutent's order and guarantees cover only rutent's part.
