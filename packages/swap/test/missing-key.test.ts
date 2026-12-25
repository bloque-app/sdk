import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  mock,
  spyOn,
} from 'bun:test';
import { HttpClient } from '@bloque/sdk-core';
import { AccountsClient } from '../../accounts/src/accounts-client';
import { SwapClient } from '../src/swap-client';

const originalFetch = globalThis.fetch;
const WARNED = Symbol.for('@bloque/sdk:missing-key-warned');
let warn: ReturnType<typeof spyOn>;

const reset = () => {
  delete (globalThis as { [WARNED]?: boolean })[WARNED];
  warn?.mockClear();
};

beforeEach(() => {
  warn = spyOn(console, 'warn').mockImplementation(() => {});
  reset();
  // Every call is refused: the warning comes before the answer.
  globalThis.fetch = mock(() =>
    Promise.resolve(new Response('{}', { status: 400 })),
  ) as unknown as typeof fetch;
});

afterEach(() => {
  warn.mockRestore();
  globalThis.fetch = originalFetch;
});

function clients() {
  const http = new HttpClient({
    origin: 'test-origin',
    auth: { type: 'originKey', originKey: 'sk_dev_origin' },
    mode: 'sandbox',
  });
  http.setAccessToken('t');
  http.setUrn('did:bloque:test:taker');
  return { swap: new SwapClient(http), accounts: new AccountsClient(http) };
}

// biome-ignore lint/suspicious/noExplicitAny: only the request matters here
type Any = any;

const account = 'did:bloque:account:virtual:acc-1';
const transfer = {
  sourceUrn: account,
  destinationUrn: account,
  amount: '1',
  asset: 'DUSD/6',
} as const;
const bank = {
  bankAccountType: 'savings',
  bankAccountNumber: '1',
  bankAccountHolderName: 'A',
  bankAccountHolderIdentificationType: 'CC',
  bankAccountHolderIdentificationValue: '1',
};

const calls: Record<string, (options?: Any) => Promise<unknown>> = {
  transfer: (o) => clients().accounts.transfer(transfer, o),
  batchTransfer: (o) =>
    clients().accounts.batchTransfer(
      {
        reference: 'b',
        operations: [
          {
            fromUrn: account,
            toUrn: account,
            reference: 'r',
            amount: '1',
            asset: 'DUSD/6',
          },
        ],
      },
      o,
    ),
  pull: (o) =>
    clients().accounts.externalUsBank.pull({
      urn: account,
      amount: '1.00',
      ...o,
    }),
  bankTransfer: (o) =>
    clients().swap.bankTransfer.create(
      {
        rateSig: 's',
        toMedium: 'bancolombia',
        amountSrc: '1',
        depositInformation: bank,
      } as Any,
      o,
    ),
  breb: (o) =>
    clients().swap.breb.create(
      {
        rateSig: 's',
        amountSrc: '1',
        depositInformation: {
          resolutionId: 'r',
          destinationKey: { keyValue: '3000000000' },
        },
        args: { sourceAccountUrn: account },
      } as Any,
      o,
    ),
  brebDeposit: (o) =>
    clients().swap.breb.createDeposit(
      {
        rateSig: 's',
        amountSrc: '1',
        depositInformation: { ledgerAccountId: 'l' },
      } as Any,
      o,
    ),
  pix: (o) =>
    clients().swap.pix.createDeposit(
      {
        rateSig: 's',
        amountSrc: '1',
        depositInformation: {
          urn: account,
          payerName: 'Ana',
          payerDocumentNumber: '12345678909',
        },
      } as Any,
      o,
    ),
  spei: (o) =>
    clients().swap.spei.createDeposit(
      {
        rateSig: 's',
        amountSrc: '1',
        depositInformation: { urn: account, payerName: 'Ana' },
      } as Any,
      o,
    ),
  pse: (o) =>
    clients().swap.pse.create(
      {
        rateSig: 's',
        toMedium: 'kusama',
        amountSrc: '1',
        depositInformation: { urn: account },
      } as Any,
      o,
    ),
  rtp: (o) =>
    clients().swap.rtp.create(
      {
        rateSig: 's',
        fromMedium: 'kusama',
        toMedium: 'rtp',
        amountSrc: '1',
        depositInformation: {},
        args: { sourceAccountUrn: account },
      } as Any,
      o,
    ),
  externalUsBank: (o) =>
    clients().swap.externalUsBank.create(
      {
        rateSig: 's',
        toMedium: 'kusama',
        amountSrc: '1',
        depositInformation: { ledgerAccountId: 'l' },
        args: { sourceAccountUrn: account },
      } as Any,
      o,
    ),
  polygonWithdraw: (o) =>
    clients().swap.polygon.withdraw(
      {
        sourceAccountUrn: account,
        amount: '1',
        walletAddress: `0x${'ab'.repeat(20)}`,
      },
      o,
    ),
  polygonOrder: (o) =>
    clients().swap.polygon.create(
      {
        rateSig: 's',
        amountSrc: '1',
        depositInformation: { walletAddress: `0x${'ab'.repeat(20)}` },
        args: { sourceAccountUrn: account, withdrawalOp: 'op' },
      } as Any,
      o,
    ),
};

describe('calls that move money warn when no key is given', () => {
  for (const [name, call] of Object.entries(calls)) {
    it(name, async () => {
      // The request must have been sent, not refused on its arguments.
      const sent = globalThis.fetch as unknown as {
        mock: { calls: unknown[] };
      };
      await call().catch(() => {});
      expect(sent.mock.calls).toHaveLength(1);
      expect(warn).toHaveBeenCalledTimes(1);

      reset();
      await call({ idempotencyKey: 'k-1' }).catch(() => {});
      expect(warn).not.toHaveBeenCalled();
    });
  }
});
