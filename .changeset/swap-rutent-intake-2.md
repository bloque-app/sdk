---
"@bloque/sdk-swap": minor
---

`@bloque/sdk-swap/rutent` follows rutent's intake contract 2.0.0, whose order status list is closed and now runs to the end of an order:

- `delivered` reads as `completed`, with `evidence` (rutent's id for the last settlement into the destination) and `at`.
- `stuck` reads as `stuck`, with `reason` `over_time` or `dispute`.
- A stuck order that rutent's operators settled back to the origin reads as the new state `returned_to_origin`, with the class it was stuck for as `reason` and the settlement's `evidence` and `at`.
- `RutentOrderStatus` gains the optional `evidence` and `at`. Any status tag outside 2.0.0's list is a `RutentProtocolError`.
