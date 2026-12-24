---
'@bloque/cli': minor
---

Repeating a write with the same key no longer does it twice. Every MCP tool that moves money or creates something billable now requires an `idempotencyKey`: the same value to retry an operation, a new one for a new operation. The CLI saves each key in `~/.bloque/operations` before sending, so it also holds after a restart; the same key with other values is refused. A repeat returns the first result of a transfer, an order or a creation without sending it again, and does not apply again the card settings already applied. If the answer was lost, it is sent again only during the first 50 minutes (an order with the same quote); after that the tool stops and says what to look for, and a workflow whose funding was lost names what it already created. Tools with several steps derive one key per step.
