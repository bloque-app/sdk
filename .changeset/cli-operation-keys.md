---
'@bloque/cli': minor
---

Repeating a write with the same key no longer does it twice. Every MCP tool that moves money or creates something billable now requires an `idempotencyKey`: the same value to retry an operation, a new one for a new operation. The CLI saves each key in `~/.bloque/operations` before sending, so it also holds after a restart; the same key with other values is refused. A repeat does not send again a transfer, an order or a creation that returned a result (an order returns a saved summary), nor apply again card settings already applied. If no result came back, it is sent again only during the first 50 minutes (an order with the same quote); after that the tool stops and says what to check, and a workflow names what it already created. Card settings are applied before funding. The saved files hold no names, ID numbers or account numbers. Tools with several steps derive one key per step. New read-only tool: `list_orders`.
