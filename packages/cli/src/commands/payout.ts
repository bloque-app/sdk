import type {
  CreateRutentPayoutParams,
  RutentPayout,
  RutentPayoutBeneficiary,
} from '@bloque/sdk';
import { SDK, withApproval } from '@bloque/sdk';
import { input, select } from '@inquirer/prompts';
import { Command } from 'commander';

import { SessionStore } from '../session/store.ts';

export interface PayoutDeps {
  /**
   * The person paid: from the prompts, or (`--beneficiary-stdin`) one JSON
   * object read from stdin. Never from a flag, so it never reaches shell
   * history or `ps`.
   */
  beneficiary: (fromStdin: boolean) => Promise<RutentPayoutBeneficiary>;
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

const BENEFICIARY_KEYS = [
  'name',
  'id_type',
  'id_number',
  'bank_code',
  'phone',
] as const;

/**
 * One beneficiary as JSON, in Swaps' own field names (`name`, `id_type`,
 * `id_number`, `bank_code`, `phone`). The SDK checks the formats again. An
 * error names the problem, never a value.
 */
export function parseBeneficiaryJson(text: string): RutentPayoutBeneficiary {
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch {
    throw new PayoutCliError('The beneficiary on stdin is not JSON.');
  }
  if (!v || typeof v !== 'object' || Array.isArray(v)) {
    throw new PayoutCliError('The beneficiary on stdin must be one object.');
  }
  const o = v as Record<string, unknown>;
  for (const k of Object.keys(o)) {
    if (!(BENEFICIARY_KEYS as readonly string[]).includes(k)) {
      throw new PayoutCliError(
        `The beneficiary on stdin has an unknown field (${k.replace(/[^a-z_]/g, '').slice(0, 20)}).`,
      );
    }
  }
  const str = (k: (typeof BENEFICIARY_KEYS)[number]) => {
    if (typeof o[k] !== 'string') {
      throw new PayoutCliError(`The beneficiary on stdin lacks ${k}.`);
    }
    return o[k] as string;
  };
  return {
    name: str('name'),
    idType: str('id_type') as 'V' | 'E',
    idNumber: str('id_number'),
    bankCode: str('bank_code'),
    phone: str('phone'),
  };
}

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const c of process.stdin) chunks.push(c as Buffer);
  return Buffer.concat(chunks).toString('utf8');
}

function check(pattern: RegExp, hint: string) {
  return (value: string) => pattern.test(value.trim()) || hint;
}

async function promptBeneficiary(
  fromStdin: boolean,
): Promise<RutentPayoutBeneficiary> {
  if (fromStdin) return parseBeneficiaryJson(await readStdin());
  const name = await input({
    message: 'The person paid: first and last name:',
    validate: check(
      /^[^\p{C}]{1,255}$/u,
      'Printable text, 1 to 255 characters',
    ),
  });
  const idType = await select<'V' | 'E'>({
    message: 'Their identity document:',
    choices: [
      { name: 'V (Venezuelan)', value: 'V' },
      { name: 'E (foreign resident)', value: 'E' },
    ],
  });
  const idNumber = await input({
    message: 'Document number (5 to 9 digits):',
    validate: check(/^[0-9]{5,9}$/, '5 to 9 digits, no dots or dashes'),
  });
  const bankCode = await input({
    message: 'Their bank code (4 digits):',
    validate: check(/^[0-9]{4}$/, '4 digits, for example 0102'),
  });
  const phone = await input({
    message: 'Their phone (04 plus 9 digits):',
    validate: check(/^04[0-9]{9}$/, 'For example 04141234567'),
  });
  return {
    name: name.trim(),
    idType,
    idNumber: idNumber.trim(),
    bankCode: bankCode.trim(),
    phone: phone.trim(),
  };
}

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
  beneficiary: promptBeneficiary,
  create: sessionCreate,
  out: (line) => console.log(line),
  err: (line) => console.error(line),
  exit: (code) => process.exit(code),
};

type Opts = {
  payoutRef: string;
  account: string;
  amount: string;
  destination: string;
  beneficiaryStdin?: boolean;
};

export async function runCreate(
  opts: Opts,
  deps: PayoutDeps = defaultDeps,
): Promise<void> {
  try {
    const beneficiary = await deps.beneficiary(Boolean(opts.beneficiaryStdin));
    const out = await deps.create(
      {
        payoutRef: opts.payoutRef,
        accountUrn: opts.account,
        amount: opts.amount,
        destination: opts.destination,
        beneficiary,
      },
      (url) => {
        deps.out(
          'Approve this payment with your passkey (the amount, the reserve and the person paid are shown there):',
        );
        deps.out(url);
        deps.out('Waiting for your approval...');
      },
    );
    deps.out(`Payout:     ${out.payoutRef}`);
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
    .requiredOption(
      '--payout-ref <uuid>',
      "rutent's payout reference (a lowercase UUIDv4)",
    )
    .requiredOption('--account <urn>', 'Your account to pay from')
    .requiredOption('--amount <atoms>', 'bUSDC in 6-decimal minor units')
    .requiredOption(
      '--destination <hex>',
      "The order's reserve, 0x plus 64 hex",
    )
    .option(
      '--beneficiary-stdin',
      'Read the person paid as one JSON object from stdin (name, id_type, id_number, bank_code, phone) instead of the prompts',
    )
    .allowExcessArguments(false)
    .action((opts: Opts) => runCreate(opts, deps));
  return new Command('payout')
    .description('Bloque→Venezuela payouts')
    .addCommand(create);
}

export const payoutCommand = createPayoutCommand();
