# @bloque/sdk-orgs

## 0.31.0

### Minor Changes

- 7450335: Add `swap.c2p.authorize`: hand over a payer's C2P authorization for a quoted VES pay-in and get a one-time handle back.
- b82847e: **Breaking change for TypeScript:** `RutentOrderState` has a new value, `handed_on`. Code that switches over every state (an exhaustive `switch`, a `Record<RutentOrderState, …>`) no longer compiles until it covers it.

  `RutentIntakeClient` reads an order whose value went on to other orders: `status()` returns the new state `handed_on` with `linkedOrders`, and `accept()` and `placed()` treat that order as placed. A `stuck` or `returned_to_origin` order carries `linkedOrders` too when a part of it was handed on. An unknown status is still an error, and the message now names it.

- f86e316: `@bloque/sdk-swap/rutent` follows rutent's intake contract 2.0.0, whose order status list is closed and now runs to the end of an order:

  - `delivered` reads as `completed`, with `evidence` (rutent's id for the last settlement into the destination) and `at`.
  - `stuck` reads as `stuck`, with `reason` `over_time` or `dispute`.
  - A stuck order that rutent's operators settled back to the origin reads as the new state `returned_to_origin`, with the class it was stuck for as `reason` and the settlement's `evidence` and `at`.
  - `RutentOrderStatus` gains the optional `evidence` and `at`. Any status tag outside 2.0.0's list is a `RutentProtocolError`.

- d23b056: Add `RutentIntakeClient`, a `RutentPort` over rutent's public intake contract 1.0.0, from the new Node-only entry `@bloque/sdk-swap/rutent`:

  - Mutual TLS: it takes `{ baseUrl, cert, key, ca }`, and the client certificate names the caller. A browser can't present one, so the main entry never imports `node:https`.
  - `quote()` runs `open_session`, `open` under a fresh key and `quote`. The quote's id carries the key, the order and the digest exactly as rutent told it. `accept()` sends that digest back unchanged and is safe to repeat. `status()` reads the order by its key.
  - The ids `open` needs and a quote request doesn't carry (parties, reserves, nodes, holder, inputs, needs) come in per corridor, as `RutentCorridorConfig`.
  - Every refusal and `not_told` answer maps to a typed error (`RutentNotToldError`, `RutentRefusedError`, `RutentSessionRefusedError`, ...). A 400 is `RutentMalformedRequestError`, other failures are `RutentTransportError`, and `unavailable` is sent again before it surfaces as `RutentUnavailableError`.
  - `RutentOrderStatus` reports every state with rutent's reason: `opened`, `waiting_for_customer`, `accepted` (in flight), `cant_proceed`, and intake 1.1.0's `delivered` (as `completed`) and `stuck`.
  - `RutentQuote.fee` is now `feesOnTop`: only the charges on top of the providers' own terms. What the customer pays is `amountIn` against `amountOut`.
  - `RutentPort.placed()`: before placing, the caller asks whether this placement (its idempotency key, or a quote it was shown) already started an order, so a lost answer or a duplicate call never places a second one. A re-quote opens under the placement's own key (`placementKey`), the same on every retry.
  - `RutentPort.requote()`: when a shown quote expires, a re-quote for the same amount prices that same order again (`quote` on its order), so there's still one order even if the late `accept` went through. A re-quote for a different amount uses the placement's own order: it reads it with `told` first and only opens it if it doesn't exist yet, so a retry never opens a second session.
  - A session id is new on every attempt to open an order, so a retry after a failed `open` isn't refused for reusing it. A quote with no stated validity holds 60 s from when it was told.
  - Placing more than about 14 minutes after `quote()` answers `no_route` (the order's session has ended): quote again under a new key.
  - Sessions last 840 s by default (`sessionTtlSeconds`), and anything over rutent's 900 s cap is refused at construction.
  - The HTTPS transport keeps its own connection pool, always checks rutent's server certificate, and takes an optional `servername` for a local port-forward.

- 150557f: `swap.rutentPayout.createPayout`: pay a Bloque→Venezuela payout from your own bUSDC, keyed by rutent's payout reference (a lowercase UUIDv4), with the person paid (`beneficiary`) carried only in the request body. It needs your passkey approval (use `withApproval`); the withdrawal is held until the order filer attaches it.

### Patch Changes

- 5f73cc5: Doc comments now describe bank linking, ACH debits and PSE payments by what they do. The transfer docs now say that a retry with the same reference is safe within the hour. Types and behaviour are unchanged.
- a2eabfe: `RutentIntakeClient.quote()` stops at an order that can't proceed. When `open` (or the placement's `told`) already answers `cant_proceed`, the client throws `RutentRefusedError` with rutent's class (for example `destination_refused`) and never quotes that order. It used to quote it anyway and surface rutent's `not_now`, which lost the reason. A no-route class still reads as no quotes.
  - @bloque/sdk-core@0.31.0

## 0.30.0

### Patch Changes

- @bloque/sdk-core@0.30.0

## 0.29.0

### Patch Changes

- @bloque/sdk-core@0.29.0

## 0.28.0

### Minor Changes

- 9d5c86f: Withdraw a USDC balance to a Polygon address (`kusama` → `polygon`, `BUSDC/6` → `USDC/6`) with one passkey approval:

  - New `bloque.swap.polygon.withdraw()` moves the amount to the operator account. Its approval covers the account, the amount and the Polygon address, so wrap it in `withApproval`. It returns `withdrawalOp`.
  - New `bloque.swap.polygon.create()` creates the order with that `withdrawalOp` as `args.withdrawalOp`. An order that matches the withdrawal (same account, amount and address, within 24 hours) needs no second approval. One withdrawal backs one order.

  Both check the wallet address, the account and the amount before sending.

### Patch Changes

- Updated dependencies [6527d36]
  - @bloque/sdk-core@0.28.0

## 0.27.0

### Patch Changes

- @bloque/sdk-core@0.27.0

## 0.26.0

### Minor Changes

- 9b52a2b: `calculateRateQuote(rate, amountSrc)` returns what a rate delivers for a specific amount: the amount received, the total fee and one line per percentage or fixed component, all in destination atoms, with the server's exact arithmetic and rounding. `ratio` only holds for the reference amount when the fee has a fixed part, such as SPEI's 5 MXN. Fee components now expose `role` and `roleExpression`, and `percentage`, `amount` and `Fee.value` are typed `number | string`, matching what the API returns.

### Patch Changes

- @bloque/sdk-core@0.26.0

## 0.25.0

### Patch Changes

- @bloque/sdk-core@0.25.0

## 0.24.0

### Patch Changes

- @bloque/sdk-core@0.24.0

## 0.23.0

### Patch Changes

- @bloque/sdk-core@0.23.0

## 0.22.0

### Patch Changes

- @bloque/sdk-core@0.22.0

## 0.21.1

### Patch Changes

- c411500: Document that a BRE-B payout's `sourceAccountUrn` can be any funded account the user owns (e.g. virtual); a BRE-B account is no longer required.
  - @bloque/sdk-core@0.21.1

## 0.21.0

### Patch Changes

- @bloque/sdk-core@0.21.0

## 0.20.0

### Patch Changes

- @bloque/sdk-core@0.20.0

## 0.19.0

### Patch Changes

- Updated dependencies [29f7bee]
  - @bloque/sdk-core@0.19.0

## 0.18.0

### Patch Changes

- @bloque/sdk-core@0.18.0

## 0.17.2

### Patch Changes

- @bloque/sdk-core@0.17.2

## 0.17.1

### Patch Changes

- Updated dependencies [3e577b9]
  - @bloque/sdk-core@0.17.1

## 0.17.0

### Patch Changes

- 6451a8d: Require and serialize the source Bloque account for SPEI and PIX payouts.
  - @bloque/sdk-core@0.17.0

## 0.16.0

### Minor Changes

- 3c07050: Add typed SPEI and PIX pay-in and payout clients, including deposit execution instructions.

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

- @bloque/sdk-core@0.13.4

## 0.13.3

### Patch Changes

- @bloque/sdk-core@0.13.3

## 0.13.2

### Patch Changes

- @bloque/sdk-core@0.13.2

## 0.13.1

### Patch Changes

- Stop requiring `args` / `txHash` / `sourceAccountUrn` for `swap.rtp.create({ fromMedium: 'base' })`. The API only needs bank `depositInformation`; omitting `txHash` pauses with `WALLET_TRANSFER` how (inbox 0x). Map that how instead of dropping it to `{ type, url }`.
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

### Patch Changes

- Updated dependencies [aec7365]
  - @bloque/sdk-core@0.12.0

## 0.11.1

### Patch Changes

- @bloque/sdk-core@0.11.1

## 0.11.0

### Minor Changes

- 26ce11b: Align `SupportedBank` with Cobre's Colombian bank catalog

  `SupportedBank` had drifted from the backend's real bank catalog — it was missing `daviplata`,
  `nubank`, `rappipay` (live on the backend for months) and `nequi` (live but never exposed here).
  The client confirmed Cobre's official bank list as canonical going forward.

  - Added the 19 banks Cobre supports that weren't in the SDK: `bancoldex`, `dale`,
    `financiera_juriscoop`, `cooperativa_financiera_de_antioquia`, `jfk_cooperativa_financiera`,
    `cootrafa`, `confiar`, `coltefinanciera`, `pibank`, `iris`, `movii`, `ding_tecnipagos`, `powwi`,
    `uala`, `bold_cf`, `coink`, `global66`, `alianza_fiduciaria`, `crezcamos`.
  - Added `daviplata`, `nubank`, `rappipay`, `nequi` — already valid backend `to_medium` values that
    the SDK never exposed.
  - Removed `banco_contactar` — not present in Cobre's catalog.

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

- Updated dependencies [be8cbcb]
  - @bloque/sdk-core@0.1.11

## 0.1.10

### Patch Changes

- Added External US Account
- Updated dependencies
  - @bloque/sdk-core@0.1.10

## 0.1.10

### Patch Changes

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
