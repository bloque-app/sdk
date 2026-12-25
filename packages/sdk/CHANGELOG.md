# @bloque/sdk

## 0.31.0

### Patch Changes

- Updated dependencies [a98dd48]
- Updated dependencies [5f73cc5]
- Updated dependencies [7450335]
- Updated dependencies [b82847e]
- Updated dependencies [f86e316]
- Updated dependencies [d23b056]
- Updated dependencies [a2eabfe]
- Updated dependencies [150557f]
  - @bloque/sdk-accounts@0.31.0
  - @bloque/sdk-swap@0.31.0
  - @bloque/sdk-core@0.31.0
  - @bloque/sdk-compliance@0.31.0
  - @bloque/sdk-identity@0.31.0
  - @bloque/sdk-orgs@0.31.0
  - @bloque/sdk-agents@0.31.0

## 0.30.0

### Minor Changes

- Ready onboarding walkthroughs no longer include `chat` on `comentarios` or `web`. Instagram still has `chat`, `post`, and optional designed `posts`.

### Patch Changes

- Updated dependencies
  - @bloque/sdk-agents@0.30.0
  - @bloque/sdk-core@0.30.0
  - @bloque/sdk-accounts@0.30.0
  - @bloque/sdk-compliance@0.30.0
  - @bloque/sdk-identity@0.30.0
  - @bloque/sdk-orgs@0.30.0
  - @bloque/sdk-swap@0.30.0

## 0.29.0

### Minor Changes

- 8bfe3b2: `agents.apps.recommend()` now admits an onboarding job (`pending` + `id`). Poll `agents.onboarding.get(id)` until `ready` or `unavailable`.

### Patch Changes

- Updated dependencies [8bfe3b2]
  - @bloque/sdk-agents@0.29.0
  - @bloque/sdk-core@0.29.0
  - @bloque/sdk-accounts@0.29.0
  - @bloque/sdk-compliance@0.29.0
  - @bloque/sdk-identity@0.29.0
  - @bloque/sdk-orgs@0.29.0
  - @bloque/sdk-swap@0.29.0

## 0.28.0

### Minor Changes

- e0df369: `agents.apps.recommend()` returns Bloque-native `included` cards and `source` `scored` | `failed` (ranking miss leaves `data` empty).
- 9d5c86f: Withdraw a USDC balance to a Polygon address (`kusama` → `polygon`, `BUSDC/6` → `USDC/6`) with one passkey approval:

  - New `bloque.swap.polygon.withdraw()` moves the amount to the operator account. Its approval covers the account, the amount and the Polygon address, so wrap it in `withApproval`. It returns `withdrawalOp`.
  - New `bloque.swap.polygon.create()` creates the order with that `withdrawalOp` as `args.withdrawalOp`. An order that matches the withdrawal (same account, amount and address, within 24 hours) needs no second approval. One withdrawal backs one order.

  Both check the wallet address, the account and the amount before sending.

### Patch Changes

- Updated dependencies [e0df369]
- Updated dependencies [6527d36]
- Updated dependencies [9d5c86f]
  - @bloque/sdk-agents@0.28.0
  - @bloque/sdk-core@0.28.0
  - @bloque/sdk-swap@0.28.0
  - @bloque/sdk-accounts@0.28.0
  - @bloque/sdk-compliance@0.28.0
  - @bloque/sdk-identity@0.28.0
  - @bloque/sdk-orgs@0.28.0

## 0.27.0

### Minor Changes

- c0a1ae6: `accounts.movements()` and `accounts.transactions()` return `fee` (the total the customer paid on the order, in the asset the order delivers) on the movements of the operation that charged it, and `orderSig` (the order that produced the movement, also on its refund). Count `fee` once per `orderSig`; ignore it on a movement with direction `failed` or status `cancelled`, `failed` or `ignored`, or when the order has a refund (a separate movement with the same `orderSig` and no `fee`). `card.movements()` passes the API's `fee` and `details.order_sig` through. The CLI's MCP history tools show the fee in human units.

  `direction` on movements and transactions now includes `'failed'`, which the API already returns with `collapsed_view`: a `switch` that is exhaustive over `'in' | 'out'` no longer type-checks.

### Patch Changes

- Updated dependencies [c0a1ae6]
  - @bloque/sdk-accounts@0.27.0
  - @bloque/sdk-core@0.27.0
  - @bloque/sdk-compliance@0.27.0
  - @bloque/sdk-identity@0.27.0
  - @bloque/sdk-orgs@0.27.0
  - @bloque/sdk-agents@0.27.0
  - @bloque/sdk-swap@0.27.0

## 0.26.0

### Minor Changes

- 9b52a2b: `calculateRateQuote(rate, amountSrc)` returns what a rate delivers for a specific amount: the amount received, the total fee and one line per percentage or fixed component, all in destination atoms, with the server's exact arithmetic and rounding. `ratio` only holds for the reference amount when the fee has a fixed part, such as SPEI's 5 MXN. Fee components now expose `role` and `roleExpression`, and `percentage`, `amount` and `Fee.value` are typed `number | string`, matching what the API returns.

### Patch Changes

- Updated dependencies [9b52a2b]
  - @bloque/sdk-swap@0.26.0
  - @bloque/sdk-core@0.26.0
  - @bloque/sdk-accounts@0.26.0
  - @bloque/sdk-compliance@0.26.0
  - @bloque/sdk-identity@0.26.0
  - @bloque/sdk-orgs@0.26.0
  - @bloque/sdk-agents@0.26.0

## 0.25.0

### Minor Changes

- 431159c: `agents.apps.recommend()` returns integer fit `score` (0–4), `source` (`scored` | `heuristic`), and `stories` (`model` | `template`).

### Patch Changes

- Updated dependencies [431159c]
  - @bloque/sdk-agents@0.25.0
  - @bloque/sdk-core@0.25.0
  - @bloque/sdk-accounts@0.25.0
  - @bloque/sdk-compliance@0.25.0
  - @bloque/sdk-identity@0.25.0
  - @bloque/sdk-orgs@0.25.0
  - @bloque/sdk-swap@0.25.0

## 0.24.0

### Minor Changes

- 6611b58: Accept optional `skills` URLs on `agents.create()` and add `agents.apps.recommend()`. Catalog and connect work while the agent is still provisioning.

### Patch Changes

- Updated dependencies [6611b58]
  - @bloque/sdk-agents@0.24.0
  - @bloque/sdk-core@0.24.0
  - @bloque/sdk-accounts@0.24.0
  - @bloque/sdk-compliance@0.24.0
  - @bloque/sdk-identity@0.24.0
  - @bloque/sdk-orgs@0.24.0
  - @bloque/sdk-swap@0.24.0

## 0.23.0

### Minor Changes

- fd8dd66: `identity.passkeys.createLink()` returns `verification` (`'otp' | null`): `'otp'` when the link was created with a session obtained with the origin's API key, so the identity portal asks the person for a code sent to their email or phone before registering the passkey.
- c889852: `accounts.transactions()` returns `partial` (and `partialAccounts` when it is `true`): some accounts' history from before the ledger re-founding could not be read for a moment, so the page lists only what was read for them. Retry from the first page for the full list.

### Patch Changes

- Updated dependencies [fd8dd66]
- Updated dependencies [c889852]
  - @bloque/sdk-identity@0.23.0
  - @bloque/sdk-accounts@0.23.0
  - @bloque/sdk-core@0.23.0
  - @bloque/sdk-compliance@0.23.0
  - @bloque/sdk-orgs@0.23.0
  - @bloque/sdk-agents@0.23.0
  - @bloque/sdk-swap@0.23.0

## 0.22.0

### Minor Changes

- 32509cd: Accept optional `environment` extras on `agents.create()`. Provision-owned `BLOQUE_*` keys are rejected with `E_AGENT_ENV_RESERVED`.

### Patch Changes

- Updated dependencies [32509cd]
  - @bloque/sdk-agents@0.22.0
  - @bloque/sdk-core@0.22.0
  - @bloque/sdk-accounts@0.22.0
  - @bloque/sdk-compliance@0.22.0
  - @bloque/sdk-identity@0.22.0
  - @bloque/sdk-orgs@0.22.0
  - @bloque/sdk-swap@0.22.0

## 0.21.1

### Patch Changes

- c411500: Document that a BRE-B payout's `sourceAccountUrn` can be any funded account the user owns (e.g. virtual); a BRE-B account is no longer required.
- 7c6c113: Fix BRE-B key deletion to call the supported account DELETE endpoint while preserving passkey approval headers.
- Updated dependencies [c411500]
- Updated dependencies [7c6c113]
  - @bloque/sdk-swap@0.21.1
  - @bloque/sdk-accounts@0.21.1
  - @bloque/sdk-core@0.21.1
  - @bloque/sdk-compliance@0.21.1
  - @bloque/sdk-identity@0.21.1
  - @bloque/sdk-orgs@0.21.1
  - @bloque/sdk-agents@0.21.1

## 0.21.0

### Minor Changes

- aa3277c: Add `agents.apps` to list the catalog of connectable apps, list an agent's connections, and start an app connect.

### Patch Changes

- Updated dependencies [aa3277c]
  - @bloque/sdk-agents@0.21.0
  - @bloque/sdk-core@0.21.0
  - @bloque/sdk-accounts@0.21.0
  - @bloque/sdk-compliance@0.21.0
  - @bloque/sdk-identity@0.21.0
  - @bloque/sdk-orgs@0.21.0
  - @bloque/sdk-swap@0.21.0

## 0.20.0

### Minor Changes

- a6e06e5: Add an `agents` client for the hosted personal agent API: create, list, get, and WhatsApp link.

### Patch Changes

- Updated dependencies [a6e06e5]
  - @bloque/sdk-agents@0.20.0
  - @bloque/sdk-core@0.20.0
  - @bloque/sdk-accounts@0.20.0
  - @bloque/sdk-compliance@0.20.0
  - @bloque/sdk-identity@0.20.0
  - @bloque/sdk-orgs@0.20.0
  - @bloque/sdk-swap@0.20.0

## 0.19.0

### Minor Changes

- 29f7bee: Flow links for Bloque's identity portal (id.bloque.sh) and passkey approvals
  over a full-page redirect:

  - `identity.passkeys.createLink({ returnUrl })` returns a link where the
    signed-in person registers a passkey again (`POST /api/origins/passkeys/links`).
  - Every method that takes `approval` also takes `approvalReturnUrl`, sent as
    `x-bloque-approval-return-url`, so the approval page sends the owner back.
  - `BloqueApprovalRequiredError.toPendingApproval()` and
    `bloque.approvals.collect(pending)` finish an approved operation, once,
    after the owner comes back from a redirect.
  - New errors: `BloqueApprovalPendingError`, `BloqueReturnUrlNotAllowedError`
    (also thrown by the BRE-B key methods) and
    `BloquePasskeyRegistrationUnavailableError` (`retryable`).
  - A 503 whose body says `retryable: false` is no longer retried.
  - `SDK_VERSION` reports the real package version again.

### Patch Changes

- Updated dependencies [29f7bee]
  - @bloque/sdk-core@0.19.0
  - @bloque/sdk-identity@0.19.0
  - @bloque/sdk-accounts@0.19.0
  - @bloque/sdk-compliance@0.19.0
  - @bloque/sdk-orgs@0.19.0
  - @bloque/sdk-swap@0.19.0

## 0.18.0

### Minor Changes

- efc3e7d: Card, account, BRE-B key and API-key methods now take the account owner's
  passkey `approval`, sent as `x-bloque-operation-approval` the same way
  `transfer` does, so a call the API refuses with `BloqueApprovalRequiredError`
  (428 `E_APPROVAL_REQUIRED`) can be repeated with it (`withApproval` works for
  all of them):

  - `card.create`, `activate`, `updateStatus`, `update`, `updateMetadata`,
    `tokenizeApple`, `tokenizeGoogle`, `delete`;
  - `create` (via `CreateAccountOptions`), `updateMetadata`, `activate` and
    `delete` on the other account clients, `us2.create`,
    `externalUsBank.create` and `exchangePublicToken`. `us2.create` and
    `externalUsBank.create` ignored their options before; they now also send
    `idempotencyKey` as the `Idempotency-Key` header;
  - `breb.createKey`, `activateKey`, `deleteKey`. These still return other
    errors as `{ error }`, but now throw the passkey-approval errors
    (`BloqueApprovalRequiredError`, `…InvalidError`, `…ExpiredError`,
    `…UnavailableError`) so the caller can wait for the approval;
  - `identity.apiKeys.create` and `rotate`.

  Freezing, disabling, suspending and renaming take no approval. New docs page:
  Features → Passkey approvals (en, es).

  MCP: `create_breb_key`, `activate_breb_key`, `delete_breb_key`,
  `create_raw_card`, `activate_card`, `update_card_metadata`,
  `create_polygon_account`, `create_virtual_account` and `rotate_api_key` go
  through the same approval gate as the money-moving tools: a 428 returns
  `approval_required` with the owner's `approvalUrl`, and `check_approval`
  repeats the same request once approved.

### Patch Changes

- Updated dependencies [efc3e7d]
  - @bloque/sdk-accounts@0.18.0
  - @bloque/sdk-identity@0.18.0
  - @bloque/sdk-core@0.18.0
  - @bloque/sdk-compliance@0.18.0
  - @bloque/sdk-orgs@0.18.0
  - @bloque/sdk-swap@0.18.0

## 0.17.2

### Patch Changes

- Updated dependencies [0fb3110]
  - @bloque/sdk-accounts@0.17.2
  - @bloque/sdk-core@0.17.2
  - @bloque/sdk-compliance@0.17.2
  - @bloque/sdk-identity@0.17.2
  - @bloque/sdk-orgs@0.17.2
  - @bloque/sdk-swap@0.17.2

## 0.17.1

### Patch Changes

- 3e577b9: Support `MXNB/2` and `BRLB/2` in typed account transfers and movement queries while keeping card settlement configuration on its existing asset set.
- Updated dependencies [3e577b9]
  - @bloque/sdk-core@0.17.1
  - @bloque/sdk-accounts@0.17.1
  - @bloque/sdk-compliance@0.17.1
  - @bloque/sdk-identity@0.17.1
  - @bloque/sdk-orgs@0.17.1
  - @bloque/sdk-swap@0.17.1

## 0.17.0

### Patch Changes

- 6451a8d: Require and serialize the source Bloque account for SPEI and PIX payouts.
- Updated dependencies [6451a8d]
  - @bloque/sdk-swap@0.17.0
  - @bloque/sdk-core@0.17.0
  - @bloque/sdk-accounts@0.17.0
  - @bloque/sdk-compliance@0.17.0
  - @bloque/sdk-identity@0.17.0
  - @bloque/sdk-orgs@0.17.0

## 0.16.0

### Minor Changes

- 3c07050: Add typed SPEI and PIX pay-in and payout clients, including deposit execution instructions.

### Patch Changes

- Updated dependencies [3c07050]
  - @bloque/sdk-swap@0.16.0
  - @bloque/sdk-core@0.16.0
  - @bloque/sdk-accounts@0.16.0
  - @bloque/sdk-compliance@0.16.0
  - @bloque/sdk-identity@0.16.0
  - @bloque/sdk-orgs@0.16.0

## 0.15.1

### Patch Changes

- Updated dependencies [742eb3a]
  - @bloque/sdk-swap@0.15.1
  - @bloque/sdk-accounts@0.15.1
  - @bloque/sdk-core@0.15.1
  - @bloque/sdk-compliance@0.15.1
  - @bloque/sdk-identity@0.15.1
  - @bloque/sdk-orgs@0.15.1

## 0.15.0

### Minor Changes

- 7bab7eb: Passkey operation approvals. When a money-moving operation needs the account
  owner's passkey approval, the SDK now throws `BloqueApprovalRequiredError`
  (428) with `approvalUrl`, `summary` and `expiresAt`. `waitForApproval()` polls
  for the owner's signature until `expiresAt`, and the operation is repeated
  with the new `approval` option (`x-bloque-operation-approval` header) on
  `accounts.transfer`, `accounts.batchTransfer`, `accounts.externalUsBank.pull`
  and every swap order `create` / `createDeposit`. `withApproval()` wraps the
  whole flow with a single repeat. The approval token never reaches logs:
  `approvalUrl` is non-enumerable and `toJSON()` / `error.response` drop it.

  The other approval errors are typed too: `BloqueApprovalInvalidError`
  (`reason`, e.g. `passkey_rejected`, `passkey_not_registered`),
  `BloqueApprovalExpiredError`, `BloqueApprovalUnavailableError`,
  `BloqueApprovalArgsRequiredError` (`args`),
  `BloqueApprovalMultipleOwnersError` and `BloqueApprovalAccountsNotReadyError`.

  A 429 or 503 that is still failing after the SDK's automatic retries now
  reaches the caller with its own type (e.g. `BloqueRateLimitError`,
  `BloqueTierLimitExceededError`, `BloqueApprovalUnavailableError`) instead of
  being wrapped in `BloqueNetworkError`.

### Patch Changes

- Updated dependencies [7bab7eb]
  - @bloque/sdk-core@0.15.0
  - @bloque/sdk-accounts@0.15.0
  - @bloque/sdk-swap@0.15.0
  - @bloque/sdk-compliance@0.15.0
  - @bloque/sdk-identity@0.15.0
  - @bloque/sdk-orgs@0.15.0

## 0.14.0

### Minor Changes

- 70dae18: The TOS gate's passkey step now speaks both backends. `tosGate.challenge()`
  returns a `passkey` discriminated by `scheme`: `kreivo` (the legacy shape,
  unchanged on the wire: `context`, `expiresAtBlock`, `publicAddress`, ...) or
  `aledgent` (`challenge`, `expiresAt`, `rpId`, `userId`, `userName`). The
  backend picks the scheme per deployment; answer `accept()` in the same one.

  `accept()`'s `passkey` takes either a Kreivo registration (the existing parts;
  `scheme` optional, so current code keeps compiling and sends the same body)
  or `{ scheme: 'aledgent', clientDataJson, attestationObject }`, sent as
  `{ client_data_json, attestation_object }` for aledgent ingress to verify.
  On aledgent, `accept()` returns `passkeyRegistered`.

  New browser helpers, also exported from `@bloque/sdk`:
  `buildTosGatePasskeyCreationOptions(challenge)` builds the
  `navigator.credentials.create()` options (ES256, discoverable, user
  verification required, since the backend rejects registrations without it), and
  `toTosGatePasskeyRegistration(credential, challenge)` turns the resulting
  `PublicKeyCredential` into `accept()`'s `passkey` in the challenge's scheme
  (`toAledgentPasskeyRegistration` / `toKreivoPasskeyRegistration` for one
  scheme each).

  Type note: code that reads Kreivo-only fields (`context`, `expiresAtBlock`,
  `publicAddress`) off `challenge()`'s `passkey` must now narrow on
  `passkey.scheme === 'kreivo'` first. Runtime behaviour against the legacy
  backend is unchanged.

### Patch Changes

- Updated dependencies [70dae18]
  - @bloque/sdk-compliance@0.14.0
  - @bloque/sdk-core@0.14.0
  - @bloque/sdk-accounts@0.14.0
  - @bloque/sdk-identity@0.14.0
  - @bloque/sdk-orgs@0.14.0
  - @bloque/sdk-swap@0.14.0

## 0.13.4

### Patch Changes

- 6ec8342: `accounts.transfer()` now always sends a `metadata.reference`, the key that
  makes a retried transfer land on the same operation instead of moving funds
  twice. A caller-given `metadata.reference` is sent as-is; otherwise
  `options.idempotencyKey` is used, and failing both the SDK generates one per
  call and reuses it across its own automatic retries. The reference must be
  unique per logical transfer and at most 128 bytes is safe; an `idempotencyKey`
  used as the reference is subject to the same limit.

  `ledgerId` on `accounts.virtual.create()` is deprecated: a virtual account
  opens its own balance and can no longer be attached to an existing one.
  Attach products (cards, Polygon accounts, …) to the virtual account by passing
  its `ledgerId` instead. The parameter still exists; nothing breaks.

  CLI: the `create_virtual_account` MCP tool's input schema no longer has
  `ledgerId`, so MCP clients can no longer attach a new virtual account to an
  existing balance through it.

- Updated dependencies [6ec8342]
  - @bloque/sdk-accounts@0.13.4
  - @bloque/sdk-core@0.13.4
  - @bloque/sdk-compliance@0.13.4
  - @bloque/sdk-identity@0.13.4
  - @bloque/sdk-orgs@0.13.4
  - @bloque/sdk-swap@0.13.4

## 0.13.3

### Patch Changes

- 9621d2d: `identity.aliases.get()` now may return one additional optional field
  on the alias record:

  - `display_name?: string` — the recipient's display name, derived
    server-side from their KYC/KYB profile, when available. Use this to
    show who a transfer is actually going to before confirming.

  Additive; existing consumers that ignore it are unaffected. Requires
  compatible backend support.

- Updated dependencies [9621d2d]
  - @bloque/sdk-identity@0.13.3
  - @bloque/sdk-core@0.13.3
  - @bloque/sdk-accounts@0.13.3
  - @bloque/sdk-compliance@0.13.3
  - @bloque/sdk-orgs@0.13.3
  - @bloque/sdk-swap@0.13.3

## 0.13.2

### Patch Changes

- 1c30aa5: `identity.aliases.get()` now may return two additional optional fields
  on the alias record:

  - `account_urn?: string` — the destination account URN resolved
    server-side for that identity, when one could be determined. Pass
    this directly as the transfer destination instead of the identity
    URN.
  - `account_resolution_error?: "NO_ACCOUNT" | "RESOLUTION_UNAVAILABLE"` —
    distinguishes an identity without a receiving account from a temporary
    resolution failure.

  `identity.myAliases()` and `identity.getAliases()` now expose the alias fields
  returned by the API, including `status`, `is_primary`, `is_public`, `urn`, and
  `origin`. The legacy `verified` and `primary` fields remain optional and
  deprecated.

  Both fields are additive; existing consumers that ignore them are
  unaffected. The account fields require compatible backend support.

- Updated dependencies [1c30aa5]
  - @bloque/sdk-identity@0.13.2
  - @bloque/sdk-core@0.13.2
  - @bloque/sdk-accounts@0.13.2
  - @bloque/sdk-compliance@0.13.2
  - @bloque/sdk-orgs@0.13.2
  - @bloque/sdk-swap@0.13.2

## 0.13.1

### Patch Changes

- Updated dependencies
  - @bloque/sdk-swap@0.13.1
  - @bloque/sdk-core@0.13.1
  - @bloque/sdk-accounts@0.13.1
  - @bloque/sdk-compliance@0.13.1
  - @bloque/sdk-identity@0.13.1
  - @bloque/sdk-orgs@0.13.1

## 0.13.0

### Patch Changes

- Updated dependencies [a6c6895]
  - @bloque/sdk-accounts@0.13.0
  - @bloque/sdk-swap@0.13.0
  - @bloque/sdk-core@0.13.0
  - @bloque/sdk-compliance@0.13.0
  - @bloque/sdk-identity@0.13.0
  - @bloque/sdk-orgs@0.13.0

## 0.12.0

### Minor Changes

- aec7365: Add `delete()` to `CardClient`, `VirtualClient`, and `PolygonClient` — sends
  `DELETE /api/accounts/:urn`, mirroring `BrebClient.deleteKey()`. A "secondary"
  account (another account of the same owner shares the same underlying
  balance) is deleted immediately; a "primary" one still holding funds fails
  closed with `E_ACCOUNT_HAS_BALANCE` (409).

  `updateStatus()` on `CardClient`/`VirtualClient`/`PolygonClient` no longer
  types-accepts `'deleted'` as a status value — use the new `delete()` instead.

  Every request now also sends `X-Bloque-SDK: <name>@<version>` so the backend
  can tell an official-SDK caller from a direct API call (metadata only, not a
  trust boundary — a caller-supplied header of the same name wins, same as
  every other default header).

### Patch Changes

- Updated dependencies [aec7365]
  - @bloque/sdk-core@0.12.0
  - @bloque/sdk-accounts@0.12.0
  - @bloque/sdk-compliance@0.12.0
  - @bloque/sdk-identity@0.12.0
  - @bloque/sdk-orgs@0.12.0
  - @bloque/sdk-swap@0.12.0

## 0.11.1

### Patch Changes

- b345b14: Surface live money limits on `compliance.tiers.getStatus()`:

  - **`TierStatus.limits`** — the effective tier's per-transaction cap (when
    configured) and live consumed/remaining/reset for each UTC window
    (`day` / `week` / `month` / `year`). Amounts are USD decimal strings at
    scale 100 (`"6000.00"`), same as `BloqueTierLimitExceededError`. Empty
    `windows` below level 0, for ungated identities, or when the satisfied
    tier has no window rules. Additive; older backends omit the wire field
    and the SDK maps that to `{ windows: [] }`.

- Updated dependencies [b345b14]
  - @bloque/sdk-compliance@0.11.1
  - @bloque/sdk-core@0.11.1
  - @bloque/sdk-accounts@0.11.1
  - @bloque/sdk-identity@0.11.1
  - @bloque/sdk-orgs@0.11.1
  - @bloque/sdk-swap@0.11.1

## 0.11.0

### Patch Changes

- Updated dependencies [26ce11b]
- Updated dependencies [cd490a2]
  - @bloque/sdk-swap@0.11.0
  - @bloque/sdk-accounts@0.11.0
  - @bloque/sdk-core@0.11.0
  - @bloque/sdk-compliance@0.11.0
  - @bloque/sdk-identity@0.11.0
  - @bloque/sdk-orgs@0.11.0

## 0.10.0

### Minor Changes

- 760a722: Add origin-operator credentials for tenant customer-service:

  - **`orgs.createOrigin(orgUrn, { namespace })`** — user JWT + KYB-active org
    with `orgs.write`. Creates an api-key origin, binds this org, seeds
    origin-cs roles, returns `originApiKey` once.
  - **`orgs.assumeOrigin(namespace)`** — human user JWT in, 15-minute
    `kind: origin-operator` JWT out. Session switches so subsequent
    `apiKeys.create` mints origin-bound keys (`bound_origin` set). Org-admin
    scopes, `*.read.any`, pay/create/transfers, and passkey-as-user are not
    part of this token.
  - **`apiKeys.exchange({ key, scopes?, asIdentity })`** — `{ key }` stays
    unauthenticated discovery; `{ key, asIdentity }` sends `as_identity` and
    forwards the current origin-operator Bearer. Cross-origin URNs are 404;
    unbound keys reject `asIdentity` with `400 E_AS_IDENTITY_NOT_ALLOWED`.
  - **`compliance.kyc.startVerification({ urn })`** — KYC vs KYB is derived
    by the backend from the URN (`did:bloque:orgs:{id}` → KYB). Do not pass
    `type`.

### Patch Changes

- Updated dependencies [760a722]
  - @bloque/sdk-core@0.10.0
  - @bloque/sdk-identity@0.10.0
  - @bloque/sdk-orgs@0.10.0
  - @bloque/sdk-compliance@0.10.0
  - @bloque/sdk-accounts@0.10.0
  - @bloque/sdk-swap@0.10.0

## 0.9.1

### Patch Changes

- @bloque/sdk-core@0.9.1
- @bloque/sdk-accounts@0.9.1
- @bloque/sdk-compliance@0.9.1
- @bloque/sdk-identity@0.9.1
- @bloque/sdk-orgs@0.9.1
- @bloque/sdk-swap@0.9.1

## 0.9.0

### Minor Changes

- c174591: Sync the SDK's types and clients with the current payment-rails API contract across accounts, compliance, identity, orgs, and swap.

  - **swap**: `swap.breb.create()` now requires `depositInformation.destinationKey` (`{ keyValue, keyType }`) for every BRE-B payout — `ALPHA` is currently the only operationally supported `keyType`. Fixed `BankAccountType`/`IdentificationType` enum values on bank-transfer inputs, and added `ExecutionHowCallback`/`ExecutionHowIframe` to the `execution.how` union.
  - **compliance**: `tosGate.init()` now returns a passkey WebAuthn challenge separately from `tosGate.challenge()`/`accept()` when the active TOS document requires account activation. Added `developerName` to verification-gate and tiers responses, `VerificationFlowRequestBody`/`requestBody`/`transactionalRedirect` to tiers, and KYB support plus `imageS3Key`/`downloadUrl`/`type`/`level`/`provider` fields to KYC.
  - **identity**: added `origins.attest()`/`origins.connect()`, `origins.updateMetadata()`, `apiKeys.upsertOriginWebhookSecret()`, and `dao`/`proxy`/`other` registration types. Widened `IdentityMe.profile` and fixed `AliasStatus`.
  - **orgs**: fixed `OrgType`/`OrgStatus`/`Place`/`OrgProfile.incorporationState` values and `invites.list()`'s response shape.
  - **accounts**: added physical card creation (`cardType`/`cardAddress`), card status reasons and PIN updates, and full spending-control/cashback/fee metadata (`SpendingControlMode`, `MccWhitelist`, `CashbackProgram`, `SpendingFee`) plus card webhook payload types. Added Polygon `fundingTx`/`openDeposits`, extended US account creation (transliterated names, government ID, proof of address, `sofEuQuestionnaire`), full `list()`/`balances()`/`transactions()` filter params, `BatchTransferResult.status`, and BRE-B `MOBILE` key type with structured `vat`/`inc` decoded-QR fields.

  Bancolombia was left untouched — it's deprecated and out of scope for this sync.

### Patch Changes

- Updated dependencies [c174591]
  - @bloque/sdk-accounts@0.9.0
  - @bloque/sdk-compliance@0.9.0
  - @bloque/sdk-identity@0.9.0
  - @bloque/sdk-orgs@0.9.0
  - @bloque/sdk-swap@0.9.0
  - @bloque/sdk-core@0.9.0

## 0.8.1

### Patch Changes

- 87fbca3: Surface ToS rollout grace on tier status:

  - **`TierRequirementStatus.graceUntil`** — optional ISO-8601 cutoff when the
    `tos` requirement is `'satisfied'` only because of a policy
    `enforcement_starts_at` window. Lets clients prompt acceptance even while
    `missingRequirements` / `verificationFlow` stay quiet.
  - **`TierStatus.nextRecomputeAt`** — optional ISO-8601 (or `null`) for the
    earliest instant the tier answer can change with no further input.

- Updated dependencies [87fbca3]
  - @bloque/sdk-compliance@0.8.1
  - @bloque/sdk-core@0.8.1
  - @bloque/sdk-accounts@0.8.1
  - @bloque/sdk-identity@0.8.1
  - @bloque/sdk-orgs@0.8.1
  - @bloque/sdk-swap@0.8.1

## 0.8.0

### Minor Changes

- afd8192: Sync three payment-rails API changes:

  - **`swap.pse.create()`**: `args.redirectUrl` is now a **required** field on
    `PsePaymentArgs` — payment-rails rejects every PSE order missing
    `args.redirect_url` up front, regardless of the underlying bank gateway
    (Wompi or Cobre). This is a breaking type change for existing callers:
    add `redirectUrl` to your `args`.
  - **`compliance.tosGate.init()`** now returns a `passkey` field — non-null
    when the active TOS document requires account activation (handing the
    identity's Kreivo PassAccount to a passkey). `compliance.tosGate.accept()`
    gained a matching `passkey` param (raw WebAuthn registration parts, as an
    alternative to `deviceAttestation`), and its result's `acceptance` now
    carries an optional `accountActivation` outcome. Both are purely additive
    — existing callers are unaffected.
  - **`register()`/`connect(alias)`** (`originKey` auth) gained an optional
    `clientIp` option, forwarded as `x-original-client-ip` so payment-rails
    can resolve the end user's real usage country and audit compliance
    decisions against them instead of your server's own IP.

### Patch Changes

- Updated dependencies [afd8192]
  - @bloque/sdk-swap@0.8.0
  - @bloque/sdk-compliance@0.8.0
  - @bloque/sdk-identity@0.8.0
  - @bloque/sdk-core@0.8.0
  - @bloque/sdk-accounts@0.8.0
  - @bloque/sdk-orgs@0.8.0

## 0.7.0

### Minor Changes

- 9cc9d84: **BREAKING:** Consolidated self-service origin metadata update onto a single root-level method.

  `identity.origins.updateMetadata()` (and its `OriginMetadataPatch`/`UpdateOriginMetadataResult` types) are removed from `@bloque/sdk-identity`. `bloque.origin.metadata()` is renamed to `bloque.origins.updateMetadata()` (plural `origins`) — same signature and behavior otherwise, still with `originName`/`apiKey` optional and defaulting to the SDK instance's own config:

  ```diff
  - await bloque.identity.origins.updateMetadata({ originName, apiKey, metadata });
  - await bloque.origin.metadata({ metadata });
  + await bloque.origins.updateMetadata({ metadata });
  ```

  `OriginMetadataPatch` and `UpdateOriginMetadataResult` are now exported from `@bloque/sdk` (root) instead of `@bloque/sdk-identity`.

  This SDK version also drops support for the legacy `PATCH /api/api-keys/origins/:origin_name/metadata` route, which has been removed server-side (payment-rails) in favor of `PATCH /api/origins/:origin_name/metadata` exclusively — there is no server-side fallback for the old path.

### Patch Changes

- Updated dependencies [9cc9d84]
  - @bloque/sdk-core@0.7.0
  - @bloque/sdk-accounts@0.7.0
  - @bloque/sdk-compliance@0.7.0
  - @bloque/sdk-identity@0.7.0
  - @bloque/sdk-orgs@0.7.0
  - @bloque/sdk-swap@0.7.0

## 0.6.0

### Minor Changes

- Add self-service origin metadata update, closing the parity gap with the
  Kotlin SDK (`ApiKeysClient.updateOriginMetadata()`, v0.0.29+):

  - `identity.origins.updateMetadata({ originName, apiKey, metadata })` —
    patches an API-key origin's own presentation metadata (`company`,
    `tosGateShowHome`, `gateAccentColor`,
    `verificationGateReturnUrlAllowlist`), authenticated purely by the
    origin's own key in the request body. No session/JWT required, and it
    works even before you've ever called `connect()`/`register()`.
  - `bloque.origin.metadata({ metadata })` — a root-level convenience over the
    same call, sibling to `connect()`/`register()`, that defaults
    `originName`/`apiKey` to the SDK instance's own config.

  Both hit the new, more idiomatic `PATCH /api/origins/:origin_name/metadata`.
  The previous `PATCH /api/api-keys/origins/:origin_name/metadata` remains
  live, unchanged, on the server — it's what the already-published Kotlin SDK
  wraps — but new TypeScript callers should use one of the two methods above
  instead of calling either path directly.

### Patch Changes

- Updated dependencies
  - @bloque/sdk-core@0.6.0
  - @bloque/sdk-identity@0.6.0
  - @bloque/sdk-accounts@0.6.0
  - @bloque/sdk-compliance@0.6.0
  - @bloque/sdk-orgs@0.6.0
  - @bloque/sdk-swap@0.6.0

## 0.5.0

### Minor Changes

- 3fa49c2: Compliance requirement fields gain help text, localized select options, an upload opt-out, and a display title.

  Backend policy authors can now enrich a requirement's form fields and
  requirement-level presentation without an SDK consumer having to
  hardcode raw key strings:

  - New `LocalizedText` (`{ en, es }`) and `RequirementFieldOption`
    (`{ value, label: LocalizedText }`) types.
  - `RequirementField` gains `description` (short help text rendered
    under the label) and `locale` (pins which language a field's own
    options display in, independent of the caller's locale detection).
    `RequirementField.options` now accepts `(string | RequirementFieldOption)[]`
    — existing plain-string options keep working unchanged.
  - `TierRequirementStatus` (`compliance.tiers.getStatus()`) and
    `VerificationRequirement`/`PendingVerificationRequirement`
    (`compliance.verificationGate.init()`) gain `title`, a human-readable
    label for a requirement's card distinct from `description`.
    `TierRequirementStatus` also gains `requiresUpload`, mirroring the
    backend's per-requirement upload opt-out (`verificationGate.init()`
    already reflects this in its existing `uploadable` boolean, so it
    isn't duplicated as a separate field there).
  - `TosGateInitResult` and `VerificationGateInitResult` gain
    `accentColor`, the calling origin's configured hosted-page brand
    color, for apps building their own UI around the gate instead of
    just opening the hosted `url`.

  Not a breaking change: `RequirementField.options`'s widened type is a
  superset of the old `string[]` — every existing caller that only reads
  `options` as strings (or doesn't read it at all) keeps compiling and
  behaving the same, since real-world policies keep emitting plain
  strings for any option that isn't explicitly localized.

### Patch Changes

- Updated dependencies [3fa49c2]
  - @bloque/sdk-compliance@0.5.0
  - @bloque/sdk-core@0.5.0
  - @bloque/sdk-accounts@0.5.0
  - @bloque/sdk-identity@0.5.0
  - @bloque/sdk-orgs@0.5.0
  - @bloque/sdk-swap@0.5.0

## 0.4.1

### Patch Changes

- f043b1b: Document two origins-service behavior changes that don't alter wire
  shapes but do change what callers should expect:

  - `compliance.verificationGate.start()`'s `returnUrl` is now validated
    fail-closed against the union of the calling origin's own
    `metadata.verification_gate_return_url_allowlist` (if configured) and
    the deployment-wide `VERIFICATION_GATE_RETURN_URL_ALLOWLIST` env var,
    rather than the env var alone. Either allowlist being satisfied is
    enough.
  - `identity.origins.list()` — a public, unauthenticated endpoint — now
    always returns `metadata: {}` regardless of what's actually stored on
    the origin, since that field has held secrets and commercially
    sensitive terms for unrelated internal purposes. Don't rely on it for
    origin presentation data.

- Updated dependencies [f043b1b]
  - @bloque/sdk-compliance@0.4.1
  - @bloque/sdk-identity@0.4.1
  - @bloque/sdk-core@0.4.1
  - @bloque/sdk-accounts@0.4.1
  - @bloque/sdk-orgs@0.4.1
  - @bloque/sdk-swap@0.4.1

## 0.4.0

### Minor Changes

- 861c7ab: Distinguish "under review" from "not submitted" in compliance gating.

  A customer who has already sent their documents or form answers used to
  get the same `BloqueVerificationRequiredError` as one who had sent
  nothing, so apps sent them back to the verification gate to submit
  what a reviewer was already holding.

  - New `BloqueVerificationPendingError` (`E_VERIFICATION_PENDING`, HTTP
    403), thrown when everything blocking the action is awaiting review.
    It deliberately has no `getVerificationLink()`: there is nothing left
    for the user to do, so retry the original action later instead.
  - `BloqueVerificationRequiredError` gains `pendingRequirements`, the
    subset of `missingRequirements` already submitted. What is actionable
    is the difference between the two.
  - `compliance.tiers.getStatus()` gains `pendingRequirements`, and each
    requirement gains the `'pending_review'` status plus `submittedAt`.
  - `compliance.verificationGate.init()` gains `pendingRequirements` and
    no longer lists an under-review requirement among the ones it asks the
    user to complete.

### Patch Changes

- Updated dependencies [861c7ab]
  - @bloque/sdk-compliance@0.4.0
  - @bloque/sdk-core@0.4.0
  - @bloque/sdk-accounts@0.4.0
  - @bloque/sdk-identity@0.4.0
  - @bloque/sdk-orgs@0.4.0
  - @bloque/sdk-swap@0.4.0

## 0.3.0

### Patch Changes

- Updated dependencies [77857ec]
  - @bloque/sdk-accounts@0.3.0
  - @bloque/sdk-core@0.3.0
  - @bloque/sdk-compliance@0.3.0
  - @bloque/sdk-identity@0.3.0
  - @bloque/sdk-orgs@0.3.0
  - @bloque/sdk-swap@0.3.0

## 0.2.7

### Patch Changes

- @bloque/sdk-core@0.2.7
- @bloque/sdk-accounts@0.2.7
- @bloque/sdk-compliance@0.2.7
- @bloque/sdk-identity@0.2.7
- @bloque/sdk-orgs@0.2.7
- @bloque/sdk-swap@0.2.7

## 0.2.6

### Patch Changes

- @bloque/sdk-core@0.2.6
- @bloque/sdk-accounts@0.2.6
- @bloque/sdk-compliance@0.2.6
- @bloque/sdk-identity@0.2.6
- @bloque/sdk-orgs@0.2.6
- @bloque/sdk-swap@0.2.6

## 0.2.2

### Patch Changes

- ea6e6a6: Require `args.sourceAccountUrn` for RTP payout swap orders. Add Polygon→RTP and treasury guide examples. Update EN/ES swap reference docs.
- Updated dependencies [ea6e6a6]
  - @bloque/sdk-core@0.2.2
  - @bloque/sdk-accounts@0.2.2
  - @bloque/sdk-compliance@0.2.2
  - @bloque/sdk-identity@0.2.2
  - @bloque/sdk-orgs@0.2.2
  - @bloque/sdk-swap@0.2.2

## 0.1.11

### Patch Changes

- be8cbcb: Upgrade new fields for us-external accounts
- Updated dependencies [be8cbcb]
  - @bloque/sdk-accounts@0.1.11
  - @bloque/sdk-core@0.1.11
  - @bloque/sdk-compliance@0.1.11
  - @bloque/sdk-identity@0.1.11
  - @bloque/sdk-orgs@0.1.11
  - @bloque/sdk-swap@0.1.11

## 0.1.10

### Patch Changes

- Added External US Account
- Updated dependencies
  - @bloque/sdk-compliance@0.1.10
  - @bloque/sdk-accounts@0.1.10
  - @bloque/sdk-identity@0.1.10
  - @bloque/sdk-core@0.1.10
  - @bloque/sdk-orgs@0.1.10
  - @bloque/sdk-swap@0.1.10

## 0.1.10

### Patch Changes

- Updated dependencies
  - @bloque/sdk-accounts@0.1.10
  - @bloque/sdk-core@0.1.10
  - @bloque/sdk-compliance@0.1.10
  - @bloque/sdk-identity@0.1.10
  - @bloque/sdk-orgs@0.1.10
  - @bloque/sdk-swap@0.1.10

## 0.1.2

### Patch Changes

- Upgrade internal versions
- Updated dependencies
  - @bloque/sdk-accounts@0.1.2
  - @bloque/sdk-compliance@0.1.2
  - @bloque/sdk-core@0.1.2
  - @bloque/sdk-identity@0.1.2
  - @bloque/sdk-orgs@0.1.2
  - @bloque/sdk-swap@0.1.2

## 0.1.1

### Patch Changes

- Add logs and have a working version of the MCP
- 0a3b58a: new API keys security model.
- Updated dependencies
- Updated dependencies [0a3b58a]
  - @bloque/sdk-accounts@0.1.1
  - @bloque/sdk-compliance@0.1.1
  - @bloque/sdk-core@0.1.1
  - @bloque/sdk-identity@0.1.1
  - @bloque/sdk-orgs@0.1.1
  - @bloque/sdk-swap@0.1.1

## 0.1.0

### Patch Changes

- @bloque/sdk-core@0.1.0
- @bloque/sdk-accounts@0.1.0
- @bloque/sdk-compliance@0.1.0
- @bloque/sdk-identity@0.1.0
- @bloque/sdk-orgs@0.1.0
- @bloque/sdk-swap@0.1.0

## 0.0.23

### Patch Changes

- docs
- Updated dependencies
  - @bloque/sdk-accounts@0.0.23
  - @bloque/sdk-compliance@0.0.23
  - @bloque/sdk-core@0.0.23
  - @bloque/sdk-identity@0.0.23
  - @bloque/sdk-orgs@0.0.23

## 0.0.20

### Patch Changes

- dummy
- Updated dependencies
  - @bloque/sdk-accounts@0.0.20
  - @bloque/sdk-compliance@0.0.20
  - @bloque/sdk-core@0.0.20
  - @bloque/sdk-identity@0.0.20
  - @bloque/sdk-orgs@0.0.20

## 0.0.19

### Patch Changes

- adding method to list all origins
- Updated dependencies
  - @bloque/sdk-accounts@0.0.19
  - @bloque/sdk-compliance@0.0.19
  - @bloque/sdk-core@0.0.19
  - @bloque/sdk-identity@0.0.19
  - @bloque/sdk-orgs@0.0.19

## 0.0.18

### Patch Changes

- adding methods to update card metadata and status
- Updated dependencies
  - @bloque/sdk-accounts@0.0.18
  - @bloque/sdk-compliance@0.0.18
  - @bloque/sdk-core@0.0.18
  - @bloque/sdk-identity@0.0.18
  - @bloque/sdk-orgs@0.0.18

## 0.0.17

### Patch Changes

- dummy
- Updated dependencies
  - @bloque/sdk-accounts@0.0.17
  - @bloque/sdk-compliance@0.0.17
  - @bloque/sdk-core@0.0.17
  - @bloque/sdk-identity@0.0.17
  - @bloque/sdk-orgs@0.0.17

## 0.0.16

### Patch Changes

- dummy
- Updated dependencies
  - @bloque/sdk-compliance@0.0.16
  - @bloque/sdk-accounts@0.0.16
  - @bloque/sdk-identity@0.0.16
  - @bloque/sdk-core@0.0.16
  - @bloque/sdk-orgs@0.0.16

## 0.0.15

### Patch Changes

- dummy
- Updated dependencies
  - @bloque/sdk-compliance@0.0.15
  - @bloque/sdk-accounts@0.0.15
  - @bloque/sdk-identity@0.0.15
  - @bloque/sdk-orgs@0.0.15
  - @bloque/sdk-core@0.0.15

## 0.0.14

### Patch Changes

- dummmy
- Updated dependencies
  - @bloque/sdk-accounts@0.0.14
  - @bloque/sdk-compliance@0.0.14
  - @bloque/sdk-core@0.0.14
  - @bloque/sdk-identity@0.0.14
  - @bloque/sdk-orgs@0.0.14

## 0.0.13

### Patch Changes

- dummy
- Updated dependencies
  - @bloque/sdk-compliance@0.0.13
  - @bloque/sdk-accounts@0.0.13
  - @bloque/sdk-identity@0.0.13
  - @bloque/sdk-core@0.0.13
  - @bloque/sdk-orgs@0.0.13

## 0.0.12

### Patch Changes

- dummy
- Updated dependencies
  - @bloque/sdk-accounts@0.0.12
  - @bloque/sdk-compliance@0.0.12
  - @bloque/sdk-core@0.0.12
  - @bloque/sdk-identity@0.0.12
  - @bloque/sdk-orgs@0.0.12

## 0.0.11

### Patch Changes

- dummy
- Updated dependencies
  - @bloque/sdk-accounts@0.0.11
  - @bloque/sdk-compliance@0.0.11
  - @bloque/sdk-core@0.0.11
  - @bloque/sdk-identity@0.0.11
  - @bloque/sdk-orgs@0.0.11

## 0.0.10

### Patch Changes

- dummy
- Updated dependencies
  - @bloque/sdk-compliance@0.0.10
  - @bloque/sdk-accounts@0.0.10
  - @bloque/sdk-identity@0.0.10
  - @bloque/sdk-core@0.0.10
  - @bloque/sdk-orgs@0.0.10

## 0.0.6

### Patch Changes

- dummy
- Updated dependencies
  - @bloque/sdk-compliance@0.0.6
  - @bloque/sdk-accounts@0.0.6
  - @bloque/sdk-identity@0.0.6
  - @bloque/sdk-core@0.0.6
  - @bloque/sdk-orgs@0.0.6

## 0.0.4

### Patch Changes

- dummy
- Updated dependencies
  - @bloque/sdk-accounts@0.0.4
  - @bloque/sdk-compliance@0.0.4
  - @bloque/sdk-core@0.0.4
  - @bloque/sdk-identity@0.0.4
  - @bloque/sdk-orgs@0.0.4

## 0.0.3

### Patch Changes

- implementing client version
- Updated dependencies
  - @bloque/sdk-accounts@0.0.3
  - @bloque/sdk-compliance@0.0.3
  - @bloque/sdk-core@0.0.3
  - @bloque/sdk-identity@0.0.3
  - @bloque/sdk-orgs@0.0.3
