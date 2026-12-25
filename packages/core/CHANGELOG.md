# @bloque/sdk-core

## 0.31.0

## 0.30.0

## 0.29.0

## 0.28.0

### Patch Changes

- 6527d36: The `X-Bloque-SDK` header sends the real SDK version again. It had stayed at `0.21.0` since 0.22; `bun run version` now keeps `SDK_VERSION` in sync.

## 0.27.0

## 0.26.0

## 0.25.0

## 0.24.0

## 0.23.0

## 0.22.0

## 0.21.1

## 0.21.0

## 0.20.0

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

## 0.18.0

## 0.17.2

## 0.17.1

### Patch Changes

- 3e577b9: Support `MXNB/2` and `BRLB/2` in typed account transfers and movement queries while keeping card settlement configuration on its existing asset set.

## 0.17.0

## 0.16.0

## 0.15.1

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

## 0.14.0

## 0.13.4

## 0.13.3

## 0.13.2

## 0.13.1

## 0.13.0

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

## 0.11.1

## 0.11.0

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

## 0.9.1

## 0.9.0

## 0.8.1

## 0.8.0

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

## 0.5.0

## 0.4.1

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

## 0.3.0

## 0.2.7

## 0.2.6

## 0.2.2

### Patch Changes

- ea6e6a6: Require `args.sourceAccountUrn` for RTP payout swap orders. Add Polygon→RTP and treasury guide examples. Update EN/ES swap reference docs.

## 0.1.11

### Patch Changes

- be8cbcb: Upgrade new fields for us-external accounts

## 0.1.10

### Patch Changes

- Added External US Account

## 0.1.10

## 0.1.2

### Patch Changes

- Upgrade internal versions

## 0.1.1

### Patch Changes

- Add logs and have a working version of the MCP
- 0a3b58a: new API keys security model.

## 0.1.0

## 0.0.23

### Patch Changes

- docs

## 0.0.20

### Patch Changes

- dummy

## 0.0.19

### Patch Changes

- adding method to list all origins

## 0.0.18

### Patch Changes

- adding methods to update card metadata and status

## 0.0.17

### Patch Changes

- dummy

## 0.0.16

### Patch Changes

- dummy

## 0.0.15

### Patch Changes

- dummy

## 0.0.14

### Patch Changes

- dummmy

## 0.0.13

### Patch Changes

- dummy

## 0.0.12

### Patch Changes

- dummy

## 0.0.11

### Patch Changes

- dummy

## 0.0.10

### Patch Changes

- dummy

## 0.0.6

### Patch Changes

- dummy

## 0.0.4

### Patch Changes

- dummy

## 0.0.3

### Patch Changes

- implementing client version
