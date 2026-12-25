# @bloque/sdk-accounts

## 0.31.0

### Patch Changes

- a98dd48: `accounts.breb.createKey` accepts an `idempotencyKey` option.
- 5f73cc5: Doc comments now describe bank linking, ACH debits and PSE payments by what they do. The transfer docs now say that a retry with the same reference is safe within the hour. Types and behaviour are unchanged.
  - @bloque/sdk-core@0.31.0

## 0.30.0

### Patch Changes

- @bloque/sdk-core@0.30.0

## 0.29.0

### Patch Changes

- @bloque/sdk-core@0.29.0

## 0.28.0

### Patch Changes

- Updated dependencies [6527d36]
  - @bloque/sdk-core@0.28.0

## 0.27.0

### Minor Changes

- c0a1ae6: `accounts.movements()` and `accounts.transactions()` return `fee` (the total the customer paid on the order, in the asset the order delivers) on the movements of the operation that charged it, and `orderSig` (the order that produced the movement, also on its refund). Count `fee` once per `orderSig`; ignore it on a movement with direction `failed` or status `cancelled`, `failed` or `ignored`, or when the order has a refund (a separate movement with the same `orderSig` and no `fee`). `card.movements()` passes the API's `fee` and `details.order_sig` through. The CLI's MCP history tools show the fee in human units.

  `direction` on movements and transactions now includes `'failed'`, which the API already returns with `collapsed_view`: a `switch` that is exhaustive over `'in' | 'out'` no longer type-checks.

### Patch Changes

- @bloque/sdk-core@0.27.0

## 0.26.0

### Patch Changes

- @bloque/sdk-core@0.26.0

## 0.25.0

### Patch Changes

- @bloque/sdk-core@0.25.0

## 0.24.0

### Patch Changes

- @bloque/sdk-core@0.24.0

## 0.23.0

### Minor Changes

- c889852: `accounts.transactions()` returns `partial` (and `partialAccounts` when it is `true`): some accounts' history from before the ledger re-founding could not be read for a moment, so the page lists only what was read for them. Retry from the first page for the full list.

### Patch Changes

- @bloque/sdk-core@0.23.0

## 0.22.0

### Patch Changes

- @bloque/sdk-core@0.22.0

## 0.21.1

### Patch Changes

- 7c6c113: Fix BRE-B key deletion to call the supported account DELETE endpoint while preserving passkey approval headers.
  - @bloque/sdk-core@0.21.1

## 0.21.0

### Patch Changes

- @bloque/sdk-core@0.21.0

## 0.20.0

### Patch Changes

- @bloque/sdk-core@0.20.0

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

- @bloque/sdk-core@0.18.0

## 0.17.2

### Patch Changes

- 0fb3110: Allow `BrebResolvedKey.customerId` to be `null` when a key resolution has no customer identifier.
  - @bloque/sdk-core@0.17.2

## 0.17.1

### Patch Changes

- 3e577b9: Support `MXNB/2` and `BRLB/2` in typed account transfers and movement queries while keeping card settlement configuration on its existing asset set.
- Updated dependencies [3e577b9]
  - @bloque/sdk-core@0.17.1

## 0.17.0

### Patch Changes

- @bloque/sdk-core@0.17.0

## 0.16.0

### Patch Changes

- @bloque/sdk-core@0.16.0

## 0.15.1

### Patch Changes

- 742eb3a: BRE-B payouts no longer require a key type. `BrebDestinationKey.keyType` is optional (and accepts `null`) and `key_type` is omitted from the request when absent; only `keyValue` is required. The resolved key's `keyType` from `resolveKey()` is typed as nullable — it can be passed straight into `destinationKey`. The CLI BRE-B tools accept every key type, optionally.
  - @bloque/sdk-core@0.15.1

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

## 0.14.0

### Patch Changes

- @bloque/sdk-core@0.14.0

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

  - @bloque/sdk-core@0.13.4

## 0.13.3

### Patch Changes

- @bloque/sdk-core@0.13.3

## 0.13.2

### Patch Changes

- @bloque/sdk-core@0.13.2

## 0.13.1

### Patch Changes

- @bloque/sdk-core@0.13.1

## 0.13.0

### Minor Changes

- a6c6895: Add Base destinations for US bank ACH on-ramp and Base as a source for RTP payout.

  Kusama remains the default on every existing call. Opt in with `chain: 'base'` /
  `toMedium: 'base'` / `fromMedium: 'base'`:

  - `accounts.externalUsBank.pull()` — optional `chain` and `walletAddress` land USDC on Base at that 0x.
  - `swap.externalUsBank.create()` — `toMedium: 'base'` with `depositInformation.walletAddress` (optional `walletName`).
  - `swap.rtp.create()` — `fromMedium: 'base'` with `args.txHash` of the incoming USDC transfer; `args.sourceAccountUrn` is the EVM/Polygon account.

### Patch Changes

- @bloque/sdk-core@0.13.0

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

## 0.11.1

### Patch Changes

- @bloque/sdk-core@0.11.1

## 0.11.0

### Minor Changes

- cd490a2: Describe ledger accounts as they actually behave now

  The backend changed how a virtual account gets its ledger (BQE-2175): creating one without a
  `ledgerId` now mints the ledger account inline, so `ledgerId` comes back in the create response
  instead of arriving later with a settlement. Nothing in the SDK's surface had caught up.

  - `VirtualAccount` gains `ledgerAccountUrn` — the same ledger account under its URN rather than its
    address. `ledgerId` is the address; either can be used to look it up.
  - `CreateAccountOptions.waitLedger` said it waits for the account to become active by polling every
    second. It polls every two, and what it waits for is the on-chain registration — not the
    `ledgerId`, which is already there. Only matters when the next thing you do is spend.
  - `CreateVirtualAccountParams.ledgerId`, `VirtualAccount.ledgerId` and the `virtual.create()` docs
    now say when the account can receive versus send.
  - `CreatePolygonAccountParams.ledgerId` claimed a ledger is "created automatically" if omitted,
    without mentioning that its id is not returned — so you could not share it. Says so now.
  - MCP tool descriptions for `create_virtual_account`, `create_polygon_account`, `create_raw_card`
    and the `create_account` workflow updated to match, and the CLI README's tool counts corrected
    (14/26 → 15/37, with the missing BRE-B and API-key primitives listed).

### Patch Changes

- @bloque/sdk-core@0.11.0

## 0.10.0

### Patch Changes

- Updated dependencies [760a722]
  - @bloque/sdk-core@0.10.0

## 0.9.1

### Patch Changes

- @bloque/sdk-core@0.9.1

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

- @bloque/sdk-core@0.9.0

## 0.8.1

### Patch Changes

- @bloque/sdk-core@0.8.1

## 0.8.0

### Patch Changes

- @bloque/sdk-core@0.8.0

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

## 0.6.0

### Patch Changes

- Updated dependencies
  - @bloque/sdk-core@0.6.0

## 0.5.0

### Patch Changes

- @bloque/sdk-core@0.5.0

## 0.4.1

### Patch Changes

- @bloque/sdk-core@0.4.1

## 0.4.0

### Patch Changes

- Updated dependencies [861c7ab]
  - @bloque/sdk-core@0.4.0

## 0.3.0

### Minor Changes

- 77857ec: Add a typed `defaultAsset` param to `card.create()` and `card.updateMetadata()` for setting a card's primary settlement asset. Previously this could only be set informally via `metadata` with no canonical field name or validation (existing cards ended up with both `default_asset` and `preferredAsset` keys). `defaultAsset` is validated against `SupportedAsset` and written to `metadata.default_asset`; `CardAccount` now also exposes `defaultAsset` read back from the same field. `updateMetadata()`'s `metadata` param is now optional when `defaultAsset` is provided on its own.

### Patch Changes

- @bloque/sdk-core@0.3.0

## 0.2.7

### Patch Changes

- @bloque/sdk-core@0.2.7

## 0.2.6

### Patch Changes

- @bloque/sdk-core@0.2.6

## 0.2.2

### Patch Changes

- ea6e6a6: Require `args.sourceAccountUrn` for RTP payout swap orders. Add Polygon→RTP and treasury guide examples. Update EN/ES swap reference docs.
- Updated dependencies [ea6e6a6]
  - @bloque/sdk-core@0.2.2

## 0.1.11

### Patch Changes

- be8cbcb: Upgrade new fields for us-external accounts
- Updated dependencies [be8cbcb]
  - @bloque/sdk-core@0.1.11

## 0.1.10

### Patch Changes

- Added External US Account
- Updated dependencies
  - @bloque/sdk-core@0.1.10

## 0.1.10

### Patch Changes

- Added new feat external account
  - @bloque/sdk-core@0.1.10

## 0.1.2

### Patch Changes

- Upgrade internal versions
- Updated dependencies
  - @bloque/sdk-core@0.1.2

## 0.1.1

### Patch Changes

- Add logs and have a working version of the MCP
- 0a3b58a: new API keys security model.
- Updated dependencies
- Updated dependencies [0a3b58a]
  - @bloque/sdk-core@0.1.1

## 0.1.0

### Patch Changes

- @bloque/sdk-core@0.1.0

## 0.0.23

### Patch Changes

- docs
- Updated dependencies
  - @bloque/sdk-core@0.0.23

## 0.0.20

### Patch Changes

- dummy
- Updated dependencies
  - @bloque/sdk-core@0.0.20

## 0.0.19

### Patch Changes

- adding method to list all origins
- Updated dependencies
  - @bloque/sdk-core@0.0.19

## 0.0.18

### Patch Changes

- adding methods to update card metadata and status
- Updated dependencies
  - @bloque/sdk-core@0.0.18

## 0.0.17

### Patch Changes

- dummy
- Updated dependencies
  - @bloque/sdk-core@0.0.17

## 0.0.16

### Patch Changes

- dummy
- Updated dependencies
  - @bloque/sdk-core@0.0.16

## 0.0.15

### Patch Changes

- dummy
- Updated dependencies
  - @bloque/sdk-core@0.0.15

## 0.0.14

### Patch Changes

- dummmy
- Updated dependencies
  - @bloque/sdk-core@0.0.14

## 0.0.13

### Patch Changes

- dummy
- Updated dependencies
  - @bloque/sdk-core@0.0.13

## 0.0.12

### Patch Changes

- dummy
- Updated dependencies
  - @bloque/sdk-core@0.0.12

## 0.0.11

### Patch Changes

- dummy
- Updated dependencies
  - @bloque/sdk-core@0.0.11

## 0.0.10

### Patch Changes

- dummy
- Updated dependencies
  - @bloque/sdk-core@0.0.10

## 0.0.6

### Patch Changes

- dummy
- Updated dependencies
  - @bloque/sdk-core@0.0.6

## 0.0.4

### Patch Changes

- dummy
- Updated dependencies
  - @bloque/sdk-core@0.0.4

## 0.0.3

### Patch Changes

- implementing client version
- Updated dependencies
  - @bloque/sdk-core@0.0.3
