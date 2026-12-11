import { describe, expect, test } from 'bun:test';
import { createPayinCommand, type PayinDeps, runAuthorize } from './payin.ts';

// Fake values only.
const KEY = 'A1B2C3D4';
const DOC = 'V00000000';
const PHONE = '00000000000';
const BANK = '0000';

function fakes(over: Partial<PayinDeps> = {}) {
  const printed: string[] = [];
  const sent: unknown[] = [];
  const answers = [DOC, PHONE, BANK];
  const passwordCalls: unknown[] = [];
  const deps: PayinDeps = {
    input: (async () => answers.shift() as string) as PayinDeps['input'],
    password: (async (config: unknown) => {
      passwordCalls.push(config);
      return KEY;
    }) as PayinDeps['password'],
    authorize: async (params) => {
      sent.push(params);
      return {
        handle: 'h'.repeat(32),
        quoteId: 'quote-0001',
        expiresAt: '2026-12-11T20:05:00.000Z',
      };
    },
    out: (line) => printed.push(line),
    err: (line) => printed.push(line),
    exit: ((code: number) => {
      throw new Error(`exit ${code}`);
    }) as PayinDeps['exit'],
    ...over,
  };
  return { deps, printed, sent, passwordCalls };
}

function noSecret(lines: string[]) {
  for (const v of [KEY, DOC, PHONE]) {
    for (const line of lines) expect(line).not.toContain(v);
  }
}

describe('bloque payin authorize', () => {
  test('sends the four fields once and prints only the handle and its expiry', async () => {
    const f = fakes();
    await runAuthorize({ quote: 'quote-0001', method: 'c2p' }, f.deps);
    expect(f.sent).toEqual([
      {
        quoteId: 'quote-0001',
        method: 'c2p',
        authorization: {
          authKey: KEY,
          documentId: DOC,
          bankId: BANK,
          phone: PHONE,
        },
      },
    ]);
    expect(f.printed).toEqual([
      `Handle:  ${'h'.repeat(32)}`,
      'Expires: 2026-12-11T20:05:00.000Z',
    ]);
  });

  test('the C2P key comes only from a hidden prompt that echoes nothing, not even a mask', async () => {
    const f = fakes();
    await runAuthorize({ quote: 'q', method: 'c2p' }, f.deps);
    expect(f.passwordCalls).toHaveLength(1);
    expect((f.passwordCalls[0] as { mask?: unknown }).mask).toBeUndefined();
  });

  test('there is no flag for the key: --otp, --auth-key and a positional value are refused', async () => {
    for (const argv of [
      ['authorize', '--quote', 'q', '--otp', KEY],
      ['authorize', '--quote', 'q', '--auth-key', KEY],
      ['authorize', '--quote', 'q', KEY],
    ]) {
      const f = fakes();
      const cmd = createPayinCommand(f.deps);
      cmd.exitOverride();
      for (const c of cmd.commands) {
        c.exitOverride();
        c.configureOutput({ writeErr: () => {}, writeOut: () => {} });
      }
      await expect(cmd.parseAsync(argv, { from: 'user' })).rejects.toThrow();
      expect(f.sent).toHaveLength(0);
    }
  });

  test('with debug on, a failure prints only the error code, never a value', async () => {
    const before = process.env.BLOQUE_MCP_DEBUG;
    process.env.BLOQUE_MCP_DEBUG = '1';
    const logged: string[] = [];
    const orig = {
      log: console.log,
      error: console.error,
      debug: console.debug,
    };
    console.log = (...a: unknown[]) => logged.push(a.join(' '));
    console.error = (...a: unknown[]) => logged.push(a.join(' '));
    console.debug = (...a: unknown[]) => logged.push(a.join(' '));
    try {
      const f = fakes({
        authorize: async () => {
          throw Object.assign(new Error(`refused ${KEY} ${DOC} ${PHONE}`), {
            code: 'E_PAYIN_NOT_AVAILABLE',
          });
        },
      });
      await expect(
        runAuthorize({ quote: 'q', method: 'c2p' }, f.deps),
      ).rejects.toThrow('exit 1');
      expect(f.printed).toEqual([
        'The pay-in could not be authorized (E_PAYIN_NOT_AVAILABLE). Nothing was charged.',
      ]);
      noSecret(f.printed);
      noSecret(logged);
    } finally {
      Object.assign(console, orig);
      if (before === undefined) delete process.env.BLOQUE_MCP_DEBUG;
      else process.env.BLOQUE_MCP_DEBUG = before;
    }
  });
});
