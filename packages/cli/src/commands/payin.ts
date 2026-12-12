import type { AuthorizeC2pParams, AuthorizeC2pResult } from '@bloque/sdk';
import { SDK } from '@bloque/sdk';
import { input, password } from '@inquirer/prompts';
import { Command } from 'commander';

import { SessionStore } from '../session/store.ts';

/** The formats the C2P collection enforces; checked again by the SDK. */
const FORMATS = {
  authKey: /^[A-Za-z0-9]{6,8}$/,
  documentId: /^[VEJPG][0-9]{5,9}$/,
  bankId: /^[0-9]{3,4}$/,
  phone: /^[0-9]{10,11}$/,
} as const;

function check(pattern: RegExp, hint: string) {
  return (value: string) => pattern.test(value.trim()) || hint;
}

/** What the command needs from the outside; replaced in tests. */
export interface PayinDeps {
  input: typeof input;
  /** The C2P key's prompt: hidden, never echoed. */
  password: typeof password;
  authorize: (params: AuthorizeC2pParams) => Promise<AuthorizeC2pResult>;
  out: (line: string) => void;
  err: (line: string) => void;
  exit: (code: number) => never;
}

async function sessionAuthorize(
  params: AuthorizeC2pParams,
): Promise<AuthorizeC2pResult> {
  const session = new SessionStore().load();
  if (!session) {
    throw new PayinCliError('Not logged in. Run `bloque login` first.');
  }
  if (session.authType === 'apiKey' || session.authType === 'originKey') {
    throw new PayinCliError(
      'A pay-in is authorized with your own login. Run `bloque login` with your phone or email first.',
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
  return clients.swap.c2p.authorize(params);
}

class PayinCliError extends Error {}

const defaultDeps: PayinDeps = {
  input,
  password,
  authorize: sessionAuthorize,
  out: (line) => console.log(line),
  err: (line) => console.error(line),
  exit: (code) => process.exit(code),
};

/**
 * Asks for the authorization and sends it once. The C2P key comes only from
 * the hidden prompt: there is no flag, argument or environment variable for
 * it, so it never reaches shell history, `ps` or the environment. Nothing
 * typed is printed, logged or saved; on success only the handle and when it
 * expires are printed, and on failure only the error's code.
 */
export async function runAuthorize(
  opts: { quote: string; method: string },
  deps: PayinDeps = defaultDeps,
): Promise<void> {
  const documentId = await deps.input({
    message: 'Identity document (V, E, J, P or G, then 5 to 9 digits):',
    validate: check(FORMATS.documentId, 'For example V12345678'),
  });
  const phone = await deps.input({
    message: 'Phone registered for C2P (10 or 11 digits):',
    validate: check(FORMATS.phone, '10 or 11 digits, no spaces'),
  });
  const bankId = await deps.input({
    message: 'Bank code (3 or 4 digits):',
    validate: check(FORMATS.bankId, '3 or 4 digits'),
  });
  // No mask: not even the key's length is shown.
  const authKey = await deps.password({
    message: "Your bank's C2P key (hidden):",
    validate: check(FORMATS.authKey, '6 to 8 letters or digits'),
  });
  try {
    const out = await deps.authorize({
      quoteId: opts.quote,
      method: opts.method,
      authorization: {
        authKey: authKey.trim(),
        documentId: documentId.trim(),
        bankId: bankId.trim(),
        phone: phone.trim(),
      },
    });
    deps.out(`Handle:  ${out.handle}`);
    deps.out(`Expires: ${out.expiresAt}`);
  } catch (e) {
    if (e instanceof PayinCliError) {
      deps.err(e.message);
    } else {
      const code =
        e && typeof e === 'object' && 'code' in e ? String(e.code) : '';
      deps.err(
        `The pay-in could not be authorized${/^[A-Z0-9_]{1,64}$/.test(code) ? ` (${code})` : ''}. Nothing was charged.`,
      );
    }
    deps.exit(1);
  }
}

export function createPayinCommand(deps: PayinDeps = defaultDeps): Command {
  const authorize = new Command('authorize')
    .description(
      "Authorize a quoted VES pay-in with your bank's C2P key (prints a one-time handle)",
    )
    .requiredOption('--quote <id>', 'The quote id the pay-in executes')
    .option('--method <method>', 'The collection method', 'c2p')
    .allowExcessArguments(false)
    .action((opts: { quote: string; method: string }) =>
      runAuthorize(opts, deps),
    );
  return new Command('payin').description('VES pay-ins').addCommand(authorize);
}

export const payinCommand = createPayinCommand();
