/**
 * What `bloque mcp` remembers about each operation key, so that repeating a
 * call, even after a restart, is the same operation and never a new one.
 */
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { BloqueAPIError, BloqueApprovalRequiredError } from '@bloque/sdk';

import { SessionStore } from './store.ts';

interface OperationRecord {
  tool: string;
  /** Digest of what was asked, and of who asked it. */
  request: string;
  /** What the CLI looked up for this operation and must send again. */
  saved?: unknown;
}

/** The same JSON whatever the order of the keys. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.entries(value)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`)
      .join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

/** What was sent under a key, and its result once known. */
interface Sent {
  request: string;
  /** When it was first sent (ms). */
  sentAt: number;
  result?: unknown;
}

/** How long something whose result is unknown can be sent again. */
const RESEND_WINDOW_MS = 50 * 60 * 1000;
/** A clock can be this far behind the time saved and still be trusted. */
const CLOCK_SKEW_MS = 60 * 1000;

const NEW_KEY = 'Only if it is not there, send it with a new idempotencyKey.';

/**
 * What can be sent under a key, how to check whether it happened, and what to
 * do once checked.
 */
const STEPS = {
  transfer: {
    name: 'transfer',
    look: 'Look for it with list_account_movements',
    next: NEW_KEY,
  },
  order: {
    name: 'order',
    look: 'This order may exist: check with list_orders (an unpaid order does not show in the account movements)',
    next: "Ask the account's owner before creating another one, and never pay two checkout links. For a payout, also check the pending balance with get_balance.",
  },
  card: {
    name: 'card',
    look: 'List your cards first with list_cards',
    next: NEW_KEY,
  },
  account: {
    name: 'account',
    look: 'List your accounts first with list_accounts',
    next: NEW_KEY,
  },
  polygon: {
    name: 'Polygon account',
    look: 'List your accounts first with list_accounts',
    next: NEW_KEY,
  },
  key: {
    name: 'BRE-B key',
    look: 'List your keys first with list_accounts',
    next: NEW_KEY,
  },
  settings: {
    name: 'card setting',
    look: 'Check the card with get_account',
    next: 'If the settings are missing, set them with update_card_metadata.',
  },
};

export type Step = keyof typeof STEPS;

/** What an order returns that is kept: nothing about who is in it. */
interface Placed {
  order: {
    id: string;
    status: string;
    fromAmount: string;
    toAmount: string;
  };
  /** The workflows give it directly; the other tools inside `execution`. */
  checkoutUrl?: string;
  execution?: { result?: { how?: object } };
  rate?: unknown;
}

function summaryOf({ order, checkoutUrl, execution, rate }: Placed) {
  const how = execution?.result?.how;
  const { id, status, fromAmount, toAmount } = order;
  return {
    order: { id, status, fromAmount, toAmount },
    checkoutUrl:
      checkoutUrl ??
      (how && 'url' in how ? (how.url as string | undefined) : undefined),
    rate,
  };
}

/**
 * The request is waiting for the owner's approval, so nothing happened. Any
 * other error may follow a try that did go through.
 */
const nothingHappened = (err: unknown): boolean =>
  err instanceof BloqueApprovalRequiredError;

const sha256 = (text: string) =>
  createHash('sha256').update(text).digest('hex');

export class OperationStore {
  /**
   * Until when (ms) the owner can still approve what was asked for under a
   * name. In memory: a pending approval does not outlive the process.
   */
  private readonly asked = new Map<string, number>();

  /** Which login the operations belong to (environment and identity). */
  scope = '';

  /** @param root Folder of the CLI's state; the session's by default. */
  constructor(
    private readonly root?: string,
    private readonly now: () => number = Date.now,
  ) {}

  private get dir(): string {
    return path.join(this.root ?? SessionStore.SESSION_DIR, 'operations');
  }

  private file(key: string): string {
    return path.join(this.dir, `${sha256(key)}.json`);
  }

  private read<R extends { request: string } = OperationRecord>(
    key: string,
  ): R | undefined {
    let text: string;
    try {
      text = fs.readFileSync(this.file(key), 'utf-8');
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
      throw err;
    }
    try {
      const record = JSON.parse(text) as R;
      if (typeof record.request === 'string') return record;
    } catch {
      // reported below
    }
    throw new Error(
      `What was saved for this idempotencyKey cannot be read (${this.file(key)}), so nothing was sent. Check whether the operation already happened before using a new key.`,
    );
  }

  private write(file: string, record: OperationRecord | Sent): string {
    fs.mkdirSync(this.dir, { recursive: true, mode: 0o700 });
    const temp = `${file}.${randomUUID()}.tmp`;
    fs.writeFileSync(temp, JSON.stringify(record), { mode: 0o600 });
    return temp;
  }

  /**
   * Call before sending anything. Saves the key with the request the first
   * time, and returns what was saved with it on every repeat.
   *
   * `lookUp` gets what the CLI picks itself (a quote); it runs only when the
   * key is new. Resolving to `undefined` means there is nothing to send, and
   * nothing is saved.
   *
   * @throws If the key belongs to another request, or cannot be saved.
   */
  async claim<S = null>(
    key: string,
    tool: string,
    request: unknown,
    lookUp: () => Promise<S | undefined> = async () => null as S,
  ): Promise<S | undefined> {
    const digest = sha256(canonical({ scope: this.scope, tool, request }));
    let record = this.read(key);
    if (!record) {
      const saved = await lookUp();
      if (saved === undefined) return undefined;
      const temp = this.write(this.file(key), {
        tool,
        request: digest,
        saved,
      });
      try {
        // Fails if another process saved this key first: theirs stands.
        fs.linkSync(temp, this.file(key));
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
      } finally {
        fs.rmSync(temp, { force: true });
      }
      record = this.read(key) as OperationRecord;
    }
    if (record.request !== digest) {
      throw new Error(
        `This idempotencyKey was already used for another operation (${record.tool}), so nothing was sent. Retry an operation with exactly the same values; use a new key for a new operation.`,
      );
    }
    return record.saved as S;
  }

  /**
   * Whether something was sent, and whether its result is known. `asking`:
   * an approval that would send it is still open.
   */
  sent(step: Step, key: string): 'done' | 'unknown' | 'asking' | undefined {
    const name = `${step} ${key}`;
    if (this.now() < (this.asked.get(name) ?? 0)) return 'asking';
    const record = this.read<Sent>(name);
    if (!record) return undefined;
    return record.result === undefined ? 'unknown' : 'done';
  }

  /** What was already created under a key, as `<step> <urn>`. */
  made(key: string): string[] {
    return ['account', 'polygon', 'card'].flatMap((step) => {
      const sent = this.read<Sent>(`${step} ${key}`);
      const urn = (sent?.result as { urn?: string } | undefined)?.urn;
      return urn ? [`${step} ${urn}`] : [];
    });
  }

  /**
   * Creates a resource, or applies a setting, once per key and step: a repeat
   * reads what the first one made. Only its URN is saved.
   */
  async once<T extends { urn: string }>(
    key: string,
    step: Step,
    create: () => Promise<T>,
    load: (urn: string) => Promise<unknown>,
    instead?: string,
  ): Promise<T> {
    let made: T | undefined;
    const { urn } = await this.send(
      step,
      key,
      null,
      async () => {
        made = await create();
        return { urn: made.urn };
      },
      instead,
    );
    return made ?? ((await load(urn)) as T);
  }

  /**
   * Places an order once per key. The first call returns all of it; a repeat
   * returns the summary that was saved.
   */
  async order<T extends Placed>(key: string, place: () => Promise<T>) {
    let placed: T | undefined;
    const summary = await this.send('order', key, null, async () => {
      placed = await place();
      return summaryOf(placed);
    });
    return (
      placed ?? {
        ...summary,
        note: 'This is the saved summary of the first result; nothing was sent.',
      }
    );
  }

  /**
   * Sends a transfer once per key.
   *
   * @param instead What to do about a transfer that is not there, when it is
   * not to send it again with a new key.
   */
  transfer<T>(
    key: string,
    request: unknown,
    send: () => Promise<T>,
    instead?: string,
  ): Promise<T> {
    return this.send('transfer', key, request, send, instead);
  }

  /**
   * Sends once per key and step. A repeat gets the result of the first one.
   * If that result was lost, it is sent again only inside the window.
   */
  async send<T>(
    step: Step,
    key: string,
    request: unknown,
    send: () => Promise<T>,
    instead?: string,
  ): Promise<T> {
    const name = `${step} ${key}`;
    const digest = sha256(canonical({ scope: this.scope, request }));
    const save = (record: Sent) =>
      fs.renameSync(this.write(this.file(name), record), this.file(name));
    const limit = STEPS[step];

    const before = this.read<Sent>(name);
    if (before && before.request !== digest) {
      throw new Error(
        'This idempotencyKey was already used for another operation, so nothing was sent. Use a new key for a new operation.',
      );
    }
    if (before?.result !== undefined) return before.result as T;
    const sentAt = before?.sentAt ?? this.now();
    const age = this.now() - sentAt;
    if (age > RESEND_WINDOW_MS || age < -CLOCK_SKEW_MS) {
      throw new Error(
        `This ${limit.name} was sent at ${new Date(sentAt).toISOString()} and its result is not known, so it was not sent again. ${limit.look}. ${instead ?? limit.next}`,
      );
    }

    const record: Sent = { request: digest, sentAt };
    if (!before) save(record);
    // This send answers for itself: an earlier approval no longer counts.
    this.asked.delete(name);
    let result: T;
    try {
      result = await send();
    } catch (err) {
      if (err instanceof BloqueApprovalRequiredError) {
        this.asked.set(name, err.expiresAt.getTime());
      }
      if (!before && nothingHappened(err)) {
        // Another process may have sent it too, and saved its result.
        if (this.read<Sent>(name)?.result === undefined) {
          fs.rmSync(this.file(name), { force: true });
        }
      }
      const conflict = err instanceof BloqueAPIError && err.status === 409;
      if (before && conflict && step !== 'transfer' && step !== 'settings') {
        const next =
          step === 'order'
            ? limit.next
            : 'Do not use a new idempotencyKey unless it is not there.';
        throw new Error(
          `The repeat was answered with a conflict (409): the ${limit.name} may exist already. ${limit.look}. ${next}`,
        );
      }
      throw err;
    }
    try {
      save({ ...record, result });
    } catch {
      // It was sent; failing the call now would hide it.
    }
    return result;
  }
}

export const operationStore = new OperationStore();
