import { describe, expect, it } from 'bun:test';
import { createPayoutCommand, type PayoutDeps, runCreate } from './payout.ts';

const REF = '3f0c6b1e-8a2d-4c5e-9b7f-1a2b3c4d5e6f';
const BENEFICIARY = {
  name: 'Ana Perez',
  idType: 'V' as const,
  idNumber: '12345678',
  bankCode: '0102',
  phone: '04141234567',
};
const OPTS = {
  payoutRef: REF,
  account: 'did:bloque:account:virtual:acc-1',
  amount: '2000000',
  destination: `0x${'ab'.repeat(32)}`,
};

function deps(over: Partial<PayoutDeps> = {}) {
  const out: string[] = [];
  const err: string[] = [];
  const sent: unknown[] = [];
  const d: PayoutDeps = {
    beneficiary: async () => BENEFICIARY,
    create: async (p, onUrl) => {
      sent.push(p);
      onUrl('https://approve.test/#t');
      return {
        payoutRef: p.payoutRef,
        withdrawalOp: 'did:aledgent:op:OP1',
        accountUrn: p.accountUrn,
        amount: p.amount,
        asset: 'BUSDC/6',
        destination: p.destination,
        attachBy: '2026-12-12T06:15:00.000Z',
        status: 'created',
      };
    },
    out: (l) => out.push(l),
    err: (l) => err.push(l),
    exit: ((c: number) => {
      throw new Error(`exit ${c}`);
    }) as never,
    ...over,
  };
  return { d, out, err, sent };
}

describe('bloque payout create', () => {
  it('shows the approval link, then the held withdrawal, and never prints the beneficiary', async () => {
    const { d, out, sent } = deps();
    await runCreate(OPTS, d);
    expect(out[1]).toBe('https://approve.test/#t');
    expect(out.join('\n')).toContain('did:aledgent:op:OP1');
    expect(out.join('\n')).toContain('created');
    expect(out.join('\n')).toContain(REF);
    for (const v of Object.values(BENEFICIARY)) {
      if (v.length > 1) expect(out.join('\n')).not.toContain(v);
    }
    expect((sent[0] as { beneficiary: unknown }).beneficiary).toEqual(
      BENEFICIARY,
    );
  });

  it('the beneficiary has no flag: it comes only from the prompts or stdin', async () => {
    const { d } = deps();
    const cmd = createPayoutCommand(d);
    const opts = cmd.commands[0]?.options.map((o) => o.long) ?? [];
    expect(opts).toContain('--beneficiary-stdin');
    for (const f of ['--name', '--id-number', '--phone', '--beneficiary']) {
      expect(opts).not.toContain(f);
    }
  });

  it('reads the beneficiary as one JSON object from stdin when asked', async () => {
    const { parseBeneficiaryJson } = await import('./payout.ts');
    expect(
      parseBeneficiaryJson(
        JSON.stringify({
          name: 'Ana Perez',
          id_type: 'V',
          id_number: '12345678',
          bank_code: '0102',
          phone: '04141234567',
        }),
      ),
    ).toEqual(BENEFICIARY);
    for (const bad of ['', 'not json', '[]', '{"name":"x","extra":1}']) {
      expect(() => parseBeneficiaryJson(bad)).toThrow();
    }
    try {
      parseBeneficiaryJson('{"name":"Ana","id_number":"99999999"}');
    } catch (e) {
      expect((e as Error).message).not.toContain('99999999');
    }
  });

  it('a beneficiary that cannot be read is a code-free failure that sends nothing', async () => {
    const { d, err, sent } = deps({
      beneficiary: async () => {
        throw new Error('bad input 99999999');
      },
    });
    await expect(runCreate(OPTS, d)).rejects.toThrow('exit 1');
    expect(sent).toHaveLength(0);
    expect(err.join('\n')).not.toContain('99999999');
  });

  it('on failure prints only the error code and exits 1', async () => {
    const { d, err } = deps({
      create: async () => {
        throw Object.assign(new Error('detail that must not print'), {
          code: 'E_PAYOUT_DESTINATION_REFUSED',
        });
      },
    });
    await expect(runCreate(OPTS, d)).rejects.toThrow('exit 1');
    expect(err).toEqual([
      'The payout could not be created (E_PAYOUT_DESTINATION_REFUSED).',
    ]);
  });

  it('requires every option and refuses extra arguments', async () => {
    const { d } = deps();
    const cmd = createPayoutCommand(d).exitOverride();
    cmd.commands[0]?.exitOverride();
    await expect(
      cmd.parseAsync(['node', 'payout', 'create', '--payout-ref', 'x'], {
        from: 'node',
      }),
    ).rejects.toThrow();
  });
});
