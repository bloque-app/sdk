import { describe, expect, it } from 'bun:test';
import { createHmac } from 'node:crypto';
import { BloqueConfigError, BloqueError } from '../src/errors';
import { BloqueNoticeError, verifyNotice } from '../src/notice';

// Made-up values, in the forms the API sends.
const SECRET = 'whsec_current_1234';
const OLD = 'whsec_old_5678';
const NOW = new Date('2026-12-20T12:00:00.000Z');
const HOUR = 3_600_000;
const MINUTE = 60_000;

const at = (msAgo: number) => new Date(NOW.getTime() - msAgo).toISOString();

const order = (over: Record<string, unknown> = {}, msAgo = 0) => ({
  event: 'order.status.updated',
  order: {
    order_sig: '0xorder1',
    status: 'completed',
    metadata: { note: 'Señor Ñandú pagó café ☕' },
  },
  timestamp: at(msAgo),
  previous_status: 'in_progress',
  ...over,
});

const sign = (body: string | Uint8Array, secret = SECRET) =>
  createHmac('sha256', secret).update(body).digest('hex');

const headers = (signature: string) => ({ 'x-bloque-signature': signature });

function verify(
  notice: unknown,
  options: { secret?: string | string[]; maxAgeMs?: number } = {},
) {
  const body = JSON.stringify(notice);
  return verifyNotice(body, headers(sign(body)), options.secret ?? SECRET, {
    now: NOW,
    maxAgeMs: options.maxAgeMs,
  });
}

const code = (promise: Promise<unknown>) =>
  promise.then(
    () => 'accepted',
    (error) => error.code,
  );

describe('verifyNotice: the signature', () => {
  const body = JSON.stringify(order());

  it('accepts a signed notice, as text or bytes, with non-ASCII text', async () => {
    const bytes = new TextEncoder().encode(body);
    for (const input of [body, bytes, Buffer.from(body)]) {
      const notice = await verifyNotice(input, headers(sign(body)), SECRET, {
        now: NOW,
      });
      expect(notice.data).toEqual(order());
      expect(notice.event).toBe('order.status.updated');
      expect(notice.signedAt).toEqual(NOW);
    }
  });

  it('reads the header in any case, from Headers, an object or Node', async () => {
    const signature = sign(body);
    for (const input of [
      new Headers({ 'X-Bloque-Signature': signature }),
      { 'X-BLOQUE-SIGNATURE': signature },
      { 'x-bloque-signature': [signature] },
    ]) {
      expect(await code(verifyNotice(body, input, SECRET, { now: NOW }))).toBe(
        'accepted',
      );
    }
  });

  it('refuses one changed byte', async () => {
    const changed = body.replace('completed', 'completee');
    expect(
      await code(
        verifyNotice(changed, headers(sign(body)), SECRET, { now: NOW }),
      ),
    ).toBe('E_NOTICE_BAD_SIGNATURE');
  });

  it('never accepts a notice with no signature', async () => {
    for (const input of [
      {},
      new Headers(),
      headers(''),
      { 'x-bloque-signature': [] },
      { 'x-bloque-signature': undefined },
    ]) {
      expect(await code(verifyNotice(body, input, SECRET))).toBe(
        'E_NOTICE_UNSIGNED',
      );
    }
  });

  it('refuses two signatures, even if one is right', async () => {
    const good = sign(body);
    const twice = new Headers();
    twice.append('x-bloque-signature', good);
    twice.append('x-bloque-signature', good);
    for (const input of [
      twice,
      { 'x-bloque-signature': [good, good] },
      { 'x-bloque-signature': good, 'X-Bloque-Signature': good },
    ]) {
      expect(await code(verifyNotice(body, input, SECRET, { now: NOW }))).toBe(
        'E_NOTICE_BAD_SIGNATURE',
      );
    }
  });

  it('refuses a signature that is not 64 hex characters', async () => {
    for (const signature of [
      sign(body).slice(2),
      `${sign(body)}00`,
      `${sign(body)}0`,
      'zz',
    ]) {
      expect(
        await code(
          verifyNotice(body, headers(signature), SECRET, { now: NOW }),
        ),
      ).toBe('E_NOTICE_BAD_SIGNATURE');
    }
  });

  it('takes the old and the new secret at once', async () => {
    for (const secret of [SECRET, OLD]) {
      const notice = verifyNotice(
        body,
        headers(sign(body, secret)),
        [SECRET, OLD],
        { now: NOW },
      );
      expect(await code(notice)).toBe('accepted');
    }
    expect(
      await code(
        verifyNotice(body, headers(sign(body, OLD)), SECRET, { now: NOW }),
      ),
    ).toBe('E_NOTICE_BAD_SIGNATURE');
  });

  it('refuses an empty secret', async () => {
    for (const secret of ['', [], [SECRET, ''], undefined as never]) {
      await expect(
        verifyNotice(body, headers(sign(body)), secret, { now: NOW }),
      ).rejects.toBeInstanceOf(BloqueConfigError);
    }
  });

  it('refuses a body that was already parsed, and says why', async () => {
    const error = await verifyNotice(
      order() as never,
      headers(sign(body)),
      SECRET,
    ).catch((e) => e);
    expect(error).toBeInstanceOf(BloqueNoticeError);
    expect(error.code).toBe('E_NOTICE_UNREADABLE');
    expect(error.message).toContain('raw');
  });

  it('throws a BloqueError that names neither the secret nor the body', async () => {
    const error = await verifyNotice(body, headers(sign(body, OLD)), SECRET)
      .then(() => undefined)
      .catch((e) => e);
    expect(error).toBeInstanceOf(BloqueError);
    expect(error.name).toBe('BloqueNoticeError');
    expect(error.next).toBe('fix');
    const told = `${error.message} ${JSON.stringify(error)}`;
    expect(told).not.toContain(SECRET);
    expect(told).not.toContain('0xorder1');
  });

  it('refuses a signed body that is not a JSON object', async () => {
    for (const text of ['not json', '[1]', 'null', '"x"']) {
      expect(await code(verifyNotice(text, headers(sign(text)), SECRET))).toBe(
        'E_NOTICE_UNREADABLE',
      );
    }
    const bytes = Buffer.concat([
      Buffer.from('{"a":"'),
      Buffer.from([0xff]),
      Buffer.from('"}'),
    ]);
    expect(await code(verifyNotice(bytes, headers(sign(bytes)), SECRET))).toBe(
      'E_NOTICE_UNREADABLE',
    );
  });
});

describe('verifyNotice: the age', () => {
  it('accepts 23h59 and refuses 24h01', async () => {
    expect(await code(verify(order({}, 23 * HOUR + 59 * MINUTE)))).toBe(
      'accepted',
    );
    expect(await code(verify(order({}, 24 * HOUR + MINUTE)))).toBe(
      'E_NOTICE_TOO_OLD',
    );
  });

  it('takes a shorter limit', async () => {
    expect(
      await code(verify(order({}, 2 * MINUTE), { maxAgeMs: MINUTE })),
    ).toBe('E_NOTICE_TOO_OLD');
  });

  it('refuses one more than 5 minutes in the future', async () => {
    expect(await code(verify(order({}, -4 * MINUTE)))).toBe('accepted');
    expect(await code(verify(order({}, -6 * MINUTE)))).toBe('E_NOTICE_TOO_OLD');
  });

  it('refuses options that would switch the check off', async () => {
    for (const maxAgeMs of [Number.NaN, -1, Number.POSITIVE_INFINITY]) {
      await expect(verify(order(), { maxAgeMs })).rejects.toBeInstanceOf(
        BloqueConfigError,
      );
    }
    const body = JSON.stringify(order());
    await expect(
      verifyNotice(body, headers(sign(body)), SECRET, {
        now: new Date('x'),
      }),
    ).rejects.toBeInstanceOf(BloqueConfigError);
  });

  it('refuses a signed time it cannot read', async () => {
    expect(await code(verify(order({ timestamp: 'yesterday' })))).toBe(
      'E_NOTICE_UNREADABLE',
    );
  });

  it('accepts notices that carry no time, without one', async () => {
    const card = await verify({
      account_urn: 'urn:bloque:account:card:u:c',
      transaction_id: 'txn-1',
      type: 'authorization',
      direction: 'debit',
      event: 'purchase',
    });
    expect(card.signedAt).toBeUndefined();
    expect(card.event).toBe('purchase');
  });

  it('uses the time a card notification was received', async () => {
    const notice = {
      transaction_id: 'txn-1',
      event_id: 'authorization-advice',
      type: 'notification',
      received_at: at(25 * HOUR),
    };
    expect(await code(verify(notice))).toBe('E_NOTICE_TOO_OLD');
  });
});

describe('verifyNotice: the name of a notice', () => {
  const id = async (notice: unknown) => (await verify(notice)).id;

  it('is order, event and status, the same in every repeat', async () => {
    expect(await id(order())).toBe(
      'order:0xorder1:order.status.updated:completed',
    );
    expect(await id(order({ previous_status: 'pending' }, HOUR))).toBe(
      await id(order()),
    );
  });

  it('tells apart two payments on one order', async () => {
    const payment = (paymentId: string) =>
      order({
        event: 'order.payment_on_ach_rail',
        order: { order_sig: '0xorder1', status: 'in_progress' },
        payment: { id: paymentId },
      });
    expect(await id(payment('t1'))).toBe(
      'order:0xorder1:order.payment_on_ach_rail:t1',
    );
    expect(await id(payment('t2'))).not.toBe(await id(payment('t1')));
  });

  const settlement = (
    operation: string,
    txHash: string,
    reference: string | undefined,
    status = 'confirmed',
  ) => ({
    queue_id: 'q-1',
    status,
    message: { urn: 'did:bloque:x', rail_name: 'r' },
    settlement: {
      tx_hash: txHash,
      operation,
      output: { reference },
    },
  });

  it('is the queue, status and transaction for a settlement', async () => {
    const item = await verify(settlement('transfer', '0xab:0', 'transfer-1'));
    expect(item.id).toBe('settlement:q-1:confirmed:transfer:0xab:0:transfer-1');
    expect(item.event).toBe('settlement');
    expect(item.signedAt).toBeUndefined();
    const others = [
      settlement('transfer', '0xab:1', 'transfer-2'),
      settlement('batch', '0xab', 'batch-1'),
      settlement('transfer', '0xab:0', 'transfer-1', 'failed'),
    ];
    for (const other of others) {
      expect(await id(other)).not.toBe(item.id);
    }
  });

  it('is the digest of the body when the fields may repeat', async () => {
    const notices = [
      // no transaction hash, or nothing that tells one item from another
      settlement('transfer', '', undefined),
      settlement('transfer', '0xab', undefined),
      // a batch reference can be used again
      {
        reference: 'b-1',
        event_type: 'batch_transfer.failed',
        chunk_index: 0,
        timestamp: at(0),
      },
      // a payment can go back to a status it had
      {
        event: 'payment.status.updated',
        payment: { urn: 'did:bloque:payment:1', summary: { status: 'paid' } },
        timestamp: at(0),
      },
      {
        account_urn: 'did:bloque:account:virtual:acc-1',
        event_type: 'DEPOSIT',
        event_data: { amount: '1' },
        timestamp: at(0),
      },
    ];
    for (const notice of notices) {
      const body = JSON.stringify(notice);
      const { createHash } = await import('node:crypto');
      expect(await id(notice)).toBe(
        `sha256:${createHash('sha256').update(body).digest('hex')}`,
      );
    }
    const one = notices[4] as Record<string, unknown>;
    expect(await id({ ...one, timestamp: at(1) })).not.toBe(await id(one));
  });
});
