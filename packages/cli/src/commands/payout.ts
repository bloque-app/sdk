import type { CreateRutentPayoutParams, RutentPayout } from '@bloque/sdk';
import { SDK, withApproval } from '@bloque/sdk';
import { Command } from 'commander';

import { SessionStore } from '../session/store.ts';

export interface PayoutDeps {
  /**
   * Creates the payout; `onApprovalUrl` is called with the passkey approval
   * link when one is needed, and the call waits for the approval.
   */
  create: (
    params: CreateRutentPayoutParams,
    onApprovalUrl: (url: string) => void,
  ) => Promise<RutentPayout>;
  out: (line: string) => void;
  err: (line: string) => void;
  exit: (code: number) => never;
}

class PayoutCliError extends Error {}

async function sessionCreate(
  params: CreateRutentPayoutParams,
  onApprovalUrl: (url: string) => void,
): Promise<RutentPayout> {
  const session = new SessionStore().load();
  if (!session) {
    throw new PayoutCliError('Not logged in. Run `bloque login` first.');
  }
  if (session.authType === 'apiKey' || session.authType === 'originKey') {
    throw new PayoutCliError(
      'A payout is approved with your own login. Run `bloque login` with your phone or email first.',
    );
  }
  const sdk = new SDK({
    auth: { type: 'jwt' },
    mode: session.mode,
    origin: session.origin,
    tokenStorage: {
      get: () => session.accessToken,
      set: () => {},
      clear: () => {},
    },
  });
  const clients = await sdk.authenticate();
  return withApproval(
    (approval) => clients.swap.rutentPayout.createPayout(params, { approval }),
    {
      onApprovalRequired: (e) =>
        onApprovalUrl(
          e.approvalUrl ??
            '(no link was returned; approve it from your Bloque app)',
        ),
    },
  );
}

const defaultDeps: PayoutDeps = {
  create: sessionCreate,
  out: (line) => console.log(line),
  err: (line) => console.error(line),
  exit: (code) => process.exit(code),
};

type Opts = {
  order: string;
  account: string;
  amount: string;
  destination: string;
};

export async function runCreate(
  opts: Opts,
  deps: PayoutDeps = defaultDeps,
): Promise<void> {
  try {
    const out = await deps.create(
      {
        orderId: opts.order,
        accountUrn: opts.account,
        amount: opts.amount,
        destination: opts.destination,
      },
      (url) => {
        deps.out(
          'Approve this payment with your passkey (amount and destination are shown there):',
        );
        deps.out(url);
        deps.out('Waiting for your approval...');
      },
    );
    deps.out(`Order:      ${out.orderId}`);
    deps.out(`Withdrawal: ${out.withdrawalOp}`);
    deps.out(`Amount:     ${out.amount} (${out.asset} minor units)`);
    deps.out(
      `Status:     ${out.status}, sent once the order filer attaches it (until ${out.attachBy})`,
    );
  } catch (e) {
    if (e instanceof PayoutCliError) {
      deps.err(e.message);
    } else {
      const code =
        e && typeof e === 'object' && 'code' in e ? String(e.code) : '';
      deps.err(
        `The payout could not be created${/^[A-Z0-9_]{1,64}$/.test(code) ? ` (${code})` : ''}.`,
      );
    }
    deps.exit(1);
  }
}

export function createPayoutCommand(deps: PayoutDeps = defaultDeps): Command {
  const create = new Command('create')
    .description(
      'Pay a Bloque→Venezuela order from your own bUSDC, approved with your passkey (held until the order filer attaches it)',
    )
    .requiredOption('--order <id>', 'The rutent order id')
    .requiredOption('--account <urn>', 'Your account to pay from')
    .requiredOption('--amount <atoms>', 'bUSDC in 6-decimal minor units')
    .requiredOption(
      '--destination <hex>',
      "The order's reserve, 0x plus 64 hex",
    )
    .allowExcessArguments(false)
    .action((opts: Opts) => runCreate(opts, deps));
  return new Command('payout')
    .description('Bloque→Venezuela payouts')
    .addCommand(create);
}

export const payoutCommand = createPayoutCommand();
