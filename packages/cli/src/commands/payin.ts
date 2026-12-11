import { SDK } from '@bloque/sdk';
import { input, password } from '@inquirer/prompts';
import { Command } from 'commander';

import { SessionStore } from '../session/store.ts';

const store = new SessionStore();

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

async function connect() {
  const session = store.load();
  if (!session) {
    console.error('Not logged in. Run `bloque login` first.');
    process.exit(1);
  }
  if (session.authType === 'apiKey' || session.authType === 'originKey') {
    console.error(
      'A pay-in is authorized with your own login. Run `bloque login` with your phone or email first.',
    );
    process.exit(1);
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
  return sdk.authenticate();
}

/**
 * `bloque payin authorize --quote <id>`: the payer's C2P authorization for a
 * quoted VES pay-in, typed here with the C2P key hidden, sent once with the
 * payer's own login. Prints only the one-time handle and when it expires;
 * nothing typed is printed, logged or saved.
 */
const authorizeCommand = new Command('authorize')
  .description(
    "Authorize a quoted VES pay-in with your bank's C2P key (prints a one-time handle)",
  )
  .requiredOption('--quote <id>', 'The quote id the pay-in executes')
  .option('--method <method>', 'The collection method', 'c2p')
  .action(async (opts: { quote: string; method: string }) => {
    const clients = await connect();
    const documentId = await input({
      message: 'Identity document (V, E, J, P or G, then 5 to 9 digits):',
      validate: check(FORMATS.documentId, 'For example V12345678'),
    });
    const phone = await input({
      message: 'Phone registered for C2P (10 or 11 digits):',
      validate: check(FORMATS.phone, '10 or 11 digits, no spaces'),
    });
    const bankId = await input({
      message: 'Bank code (3 or 4 digits):',
      validate: check(FORMATS.bankId, '3 or 4 digits'),
    });
    const authKey = await password({
      message: "Your bank's C2P key (6 to 8 letters or digits):",
      mask: '*',
      validate: check(FORMATS.authKey, '6 to 8 letters or digits'),
    });
    try {
      const out = await clients.swap.c2p.authorize({
        quoteId: opts.quote,
        method: opts.method,
        authorization: {
          authKey: authKey.trim(),
          documentId: documentId.trim(),
          bankId: bankId.trim(),
          phone: phone.trim(),
        },
      });
      console.log(`Handle:  ${out.handle}`);
      console.log(`Quote:   ${out.quoteId}`);
      console.log(`Expires: ${out.expiresAt}`);
      console.log(
        'Hand this handle and quote to the order before it expires. If it expires, ask your bank for a new C2P key and run this again.',
      );
    } catch (e) {
      const code =
        e && typeof e === 'object' && 'code' in e ? String(e.code) : '';
      console.error(
        `The pay-in could not be authorized${code ? ` (${code})` : ''}. Nothing was charged.`,
      );
      process.exit(1);
    }
  });

export const payinCommand = new Command('payin')
  .description('VES pay-ins')
  .addCommand(authorizeCommand);
