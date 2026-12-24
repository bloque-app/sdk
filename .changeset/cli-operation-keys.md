---
'@bloque/cli': minor
---

Repeating a write with the same key no longer does it twice. Every MCP tool that moves money or creates something billable now requires an `idempotencyKey`: the same value to retry an operation, a new one for a new operation. The CLI saves each key in `~/.bloque/operations` before sending, so a retry after a restart sends the same key and, for orders, the same quote; the same key with other values is refused. Tools with several steps derive one key per step. A repeated transfer returns the first result; if that result was lost, it is sent again only during the first 50 minutes, and refused after that.
