import {
  BaseClient,
  BloqueConfigError,
  type OperationApprovalOptions,
  operationApprovalHeaders,
} from '@bloque/sdk-core';
import type {
  AccountWithBalance,
  CreateAccountRequest,
  CreateAccountResponse,
  ExternalUsBankBankAddressWire,
  ExternalUsBankDetails,
  UpdateAccountRequest,
  UpdateAccountResponse,
} from '../internal/wire-types';
import type { CreateAccountOptions } from '../types';
import type {
  CreateExternalUsBankAccountParams,
  ExchangeExternalUsBankPublicTokenParams,
  ExternalUsBankAccount,
  ExternalUsBankBankAddress,
  PullExternalUsBankParams,
  PullExternalUsBankResult,
} from './types';

function mapBankAddressFromWire(
  raw: ExternalUsBankBankAddressWire | null | undefined,
): ExternalUsBankBankAddress | undefined {
  if (!raw) return undefined;
  return {
    streetLine1: raw.street_line_1,
    ...(raw.street_line_2 !== undefined
      ? { streetLine2: raw.street_line_2 }
      : {}),
    city: raw.city,
    state: raw.state,
    zip: raw.zip,
    ...(raw.country !== undefined ? { country: raw.country } : {}),
  };
}

type CreateExternalUsBankInput = {
  label?: string;
  return_url?: string;
  state?: string;
};

type ExchangeExternalUsBankInput = {
  public_token: string;
};

type PullExternalUsBankRequest = {
  amount: string;
  chain?: 'kusama' | 'base';
  wallet_address?: string;
  idempotency_key?: string;
};

type PullExternalUsBankResponse = {
  result: {
    order_sig?: string;
    graph_id?: string;
    status?: string;
    execution?: unknown;
  };
  req_id?: string;
};

export function mapExternalUsBankAccountFromWire(
  account: AccountWithBalance<ExternalUsBankDetails>,
): ExternalUsBankAccount {
  return {
    urn: account.urn,
    id: account.id,
    status: account.status,
    ownerUrn: account.owner_urn,
    ledgerId: account.ledger_account_id,
    webhookUrl: account.webhook_url,
    metadata: account.metadata,
    createdAt: account.created_at,
    updatedAt: account.updated_at,
    balance: account.balance,
    details: {
      id: account.details.id,
      linkStatus: account.details.link_status,
      braleAccountId: account.details.brale_account_id,
      braleAddressId: account.details.brale_address_id,
      linkToken: account.details.link_token,
      linkTokenExpiration: account.details.link_token_expiration,
      linkUrl: account.details.link_url,
      jwt: account.details.jwt,
      bankAccountLast4: account.details.bank_account_last4,
      bankName: account.details.bank_name,
      failureReason: account.details.failure_reason,
      owner: account.details.owner,
      routingNumber: account.details.routing_number,
      accountNumber: account.details.account_number,
      accountType: account.details.account_type,
      bankAddress: mapBankAddressFromWire(account.details.bank_address),
      beneficiaryAddress: mapBankAddressFromWire(
        account.details.beneficiary_address,
      ),
      transferTypes: account.details.transfer_types,
      needsUpdate: account.details.needs_update,
      lastUpdated: account.details.last_updated,
    },
  };
}

export class ExternalUsBankClient extends BaseClient {
  /**
   * Start the bank-linking flow.
   *
   * Two ways to finish linking:
   * - **Hosted page** — pass `returnUrl` (and optionally `state`). The
   *   response includes `details.linkUrl`; open it in a browser and the
   *   page exchanges the `public_token` on behalf of the user, then
   *   redirects to `returnUrl?status=…&state=…`. Zero frontend code.
   * - **Embedded** — omit `returnUrl`. Use `details.linkToken` to drive the
   *   bank-linking widget in your own frontend, then call
   *   {@link ExternalUsBankClient.exchangePublicToken} from your backend.
   */
  async create(
    params: CreateExternalUsBankAccountParams,
    options?: CreateAccountOptions,
  ): Promise<ExternalUsBankAccount> {
    const request: CreateAccountRequest<CreateExternalUsBankInput> = {
      holder_urn: params.holderUrn || this.httpClient.urn || '',
      webhook_url: params.webhookUrl,
      ledger_account_id: params.ledgerId,
      input: {
        label: params.label,
        ...(params.returnUrl !== undefined
          ? { return_url: params.returnUrl }
          : {}),
        ...(params.state !== undefined ? { state: params.state } : {}),
      },
      metadata: {
        source: 'sdk-typescript',
        ...params.metadata,
      },
    };

    const response = await this.httpClient.request<
      CreateAccountResponse<ExternalUsBankDetails>,
      CreateAccountRequest<CreateExternalUsBankInput>
    >({
      method: 'POST',
      path: '/api/mediums/external-us-bank',
      headers: operationApprovalHeaders(options),
      body: request,
    });

    // list/get responses include balance; creation response may not.
    const account = response.result
      .account as unknown as AccountWithBalance<ExternalUsBankDetails>;
    return mapExternalUsBankAccountFromWire(account);
  }

  /**
   * Finish the bank-linking flow by exchanging the widget's `public_token`.
   *
   * Only needed when you drove the widget yourself. If the user completed
   * linking through the hosted page (`details.linkUrl`), the server already
   * exchanged the token on redirect — call {@link AccountsClient.get} on the
   * URN to read the final state instead.
   */
  async exchangePublicToken(
    params: ExchangeExternalUsBankPublicTokenParams,
    options?: OperationApprovalOptions,
  ): Promise<ExternalUsBankAccount> {
    const request: UpdateAccountRequest<ExchangeExternalUsBankInput> = {
      input: {
        public_token: params.publicToken,
      },
    };

    const response = await this.httpClient.request<
      UpdateAccountResponse<ExternalUsBankDetails>,
      UpdateAccountRequest<ExchangeExternalUsBankInput>
    >({
      method: 'PATCH',
      path: `/api/accounts/${params.urn}`,
      headers: operationApprovalHeaders(options),
      body: request,
    });

    return mapExternalUsBankAccountFromWire(
      response.result
        .account as unknown as AccountWithBalance<ExternalUsBankDetails>,
    );
  }

  /**
   * Pull funds from a linked US bank via ACH debit.
   *
   * Proactively initiates an ACH debit from the user's linked bank account.
   * Omit `chain` (or pass `'kusama'`) to swap the proceeds to DUSD on Kusama
   * and teleport them to the caller's Kreivo ledger account associated with
   * the linked bank URN. Pass `chain: 'base'` with `walletAddress` to receive
   * USDC on Base at that 0x instead — no ledger account is required.
   *
   * The account must already be in `linkStatus === 'active'` — i.e. linking
   * has finished and the `public_token` has been exchanged (either via
   * the hosted page redirect or {@link ExternalUsBankClient.exchangePublicToken}).
   *
   * The returned `orderSig` is the stable handle for the swap; use it to
   * correlate webhook events (`swap.order.*`) and to poll the swap service
   * for status.
   *
   * @param params - Pull parameters (URN of the linked bank, USD amount,
   *   optional Base destination)
   * @returns Snapshot of the created swap order
   *
   * @example
   * ```typescript
   * const order = await user.accounts.externalUsBank.pull({
   *   urn: linked.urn,         // active external-us-bank account
   *   amount: '100.00',        // USD as a decimal string
   * });
   *
   * console.log(order.orderSig);  // "0x…"
   * console.log(order.status);    // "pending"
   * ```
   *
   * @example
   * ```typescript
   * const order = await user.accounts.externalUsBank.pull({
   *   urn: linked.urn,
   *   amount: '100.00',
   *   chain: 'base',
   *   walletAddress: '0x1234567890abcdef1234567890abcdef12345678',
   * });
   * ```
   *
   * @throws BloqueConfigError — `chain: 'base'` without `walletAddress`, or
   *   `walletAddress` without `chain: 'base'`.
   * @throws BloqueAPIError 400 — invalid amount or `urn`, or Base destination
   *   fields are incomplete.
   * @throws BloqueAPIError 401 — unauthenticated.
   * @throws BloqueAPIError 403 — the caller does not own the linked bank account.
   * @throws BloqueAPIError 404 — the bank URN has no address mapping yet
   *   (`linkStatus !== 'active'`), or the Kusama path has no ledger.
   * @throws BloqueAPIError 503 — no swap rate available for
   *   `external-us-bank → kusama` or `external-us-bank → base`.
   * @throws BloqueApprovalRequiredError 428 — the account owner must approve
   *   the pull with their passkey; repeat it with `options.approval`.
   */
  async pull(
    params: PullExternalUsBankParams,
    options?: OperationApprovalOptions,
  ): Promise<PullExternalUsBankResult> {
    if (!params?.urn?.trim()) {
      throw new Error('Bank account URN is required');
    }
    if (typeof params.amount !== 'string' || params.amount.trim() === '') {
      throw new Error(
        'Amount is required and must be a string (e.g. "100.00")',
      );
    }

    const chain = params.chain;
    const walletAddress = params.walletAddress?.trim();
    const wantsBase = chain === 'base' || Boolean(walletAddress);
    if (wantsBase && (chain !== 'base' || !walletAddress)) {
      throw new BloqueConfigError(
        'Base destination requires chain: "base" and walletAddress (0x on Base).',
      );
    }

    const idempotencyKey =
      params.idempotencyKey ??
      (typeof globalThis.crypto !== 'undefined' &&
      typeof globalThis.crypto.randomUUID === 'function'
        ? globalThis.crypto.randomUUID()
        : `idem_${Date.now()}_${Math.random().toString(36).slice(2)}`);

    const body: PullExternalUsBankRequest = {
      amount: params.amount,
      idempotency_key: idempotencyKey,
      ...(chain ? { chain } : {}),
      ...(walletAddress ? { wallet_address: walletAddress } : {}),
    };

    const response = await this.httpClient.request<
      PullExternalUsBankResponse,
      PullExternalUsBankRequest
    >({
      method: 'POST',
      path: `/api/mediums/external-us-bank/${encodeURIComponent(params.urn)}/pull`,
      _movesMoney: true,
      body,
      headers: operationApprovalHeaders({ ...options, idempotencyKey }),
      _automaticKey: params.idempotencyKey === undefined,
    });

    return {
      orderSig: response.result?.order_sig,
      graphId: response.result?.graph_id,
      status: response.result?.status,
      execution: response.result?.execution,
      requestId: response.req_id,
    };
  }
}
