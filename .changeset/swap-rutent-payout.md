---
'@bloque/sdk-swap': minor
---

`swap.rutentPayout.createPayout`: pay a Bloque→Venezuela payout from your own bUSDC, keyed by rutent's payout reference (a lowercase UUIDv4), with the person paid (`beneficiary`) carried only in the request body. It needs your passkey approval (use `withApproval`); the withdrawal is held until the order filer attaches it.
