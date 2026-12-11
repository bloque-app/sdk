import { describe, expect, it } from 'bun:test';
import { createPayoutCommand, type PayoutDeps, runCreate } from './payout.ts';

const OPTS = {
  order: 'ord_01JFAKEORDER0000000001',
  account: 'did:bloque:account:virtual:acc-1',
  amount: '2000000',
  destination: `0x${'ab'.repeat(32)}`,
};

function deps(over: Partial<PayoutDeps> = {}) {
  const out: string[] = [];
  const err: string[] = [];
  const d: PayoutDeps = {
    create: async (p, onUrl) => {
      onUrl('https://approve.test/#t');
      return {
        orderId: p.orderId,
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
  return { d, out, err };
}

describe('bloque payout create', () => {
  it('shows the approval link, then the held withdrawal', async () => {
    const { d, out } = deps();
    await runCreate(OPTS, d);
    expect(out[1]).toBe('https://approve.test/#t');
    expect(out.join('\n')).toContain('did:aledgent:op:OP1');
    expect(out.join('\n')).toContain('created');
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
      cmd.parseAsync(['node', 'payout', 'create', '--order', 'x'], {
        from: 'node',
      }),
    ).rejects.toThrow();
  });
});
