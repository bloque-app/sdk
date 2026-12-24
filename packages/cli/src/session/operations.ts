/**
 * What `bloque mcp` remembers about each operation key, so that repeating a
 * call, even after a restart, is the same operation and never a new one.
 */
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { BloqueAPIError } from '@bloque/sdk';

import { SessionStore } from './store.ts';

interface OperationRecord {
  tool: string;
  /** Digest of what was asked, and of who asked it. */
  request: string;
  /** What the CLI looked up for this operation and must send again. */
  saved?: unknown;
  /** Resources already created, by step name. */
  created?: Record<string, string>;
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

/** What was sent under a transfer key, and its result once known. */
interface SentTransfer {
  request: string;
  /** When it was first sent (ms). */
  sentAt: number;
  result?: unknown;
}

/**
 * How long a transfer whose result is unknown can be sent again. The server
 * recognizes a key for one hour; this stays under it.
 */
const RESEND_WINDOW_MS = 50 * 60 * 1000;

/** The server refused the request, so nothing moved. */
const refused = (err: unknown): boolean =>
  err instanceof BloqueAPIError &&
  err.status !== undefined &&
  err.status >= 400 &&
  err.status < 500 &&
  ![408, 409, 429].includes(err.status);

const sha256 = (text: string) =>
  createHash('sha256').update(text).digest('hex');

export class OperationStore {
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

  private write(file: string, record: OperationRecord | SentTransfer): string {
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

  /** The URN of what this operation already created at `step`, if any. */
  created(key: string, step: string): string | undefined {
    return this.read(key)?.created?.[step];
  }

  remember(key: string, step: string, urn: string): void {
    try {
      const record = this.read(key);
      if (!record || !urn) return;
      record.created = { ...record.created, [step]: urn };
      fs.renameSync(this.write(this.file(key), record), this.file(key));
    } catch {
      // It exists already; failing the call now would hide it.
    }
  }

  /**
   * Creates a resource once per key and step: a repeat reads the one already
   * created. The server only remembers a creation for a limited time.
   */
  async once<T extends { urn: string }>(
    key: string,
    step: string,
    create: () => Promise<T>,
    load: (urn: string) => Promise<unknown>,
  ): Promise<T> {
    const urn = this.created(key, step);
    if (urn) return (await load(urn)) as T;
    const resource = await create();
    this.remember(key, step, resource?.urn);
    return resource;
  }

  /**
   * Sends a transfer once per key. A repeat gets the result of the first one.
   * If that result was lost, it is sent again only while the server still
   * recognizes the key; later it could move the money a second time.
   */
  async transfer<T>(
    key: string,
    request: unknown,
    send: () => Promise<T>,
  ): Promise<T> {
    const name = `transfer ${key}`;
    const digest = sha256(canonical({ scope: this.scope, request }));
    const save = (record: SentTransfer) =>
      fs.renameSync(this.write(this.file(name), record), this.file(name));

    const before = this.read<SentTransfer>(name);
    if (before && before.request !== digest) {
      throw new Error(
        'This idempotencyKey was already used for another transfer, so nothing was sent. Use a new key for a new transfer.',
      );
    }
    if (before?.result !== undefined) return before.result as T;
    const sentAt = before?.sentAt ?? this.now();
    if (this.now() - sentAt > RESEND_WINDOW_MS) {
      throw new Error(
        `This transfer was sent at ${new Date(sentAt).toISOString()} and its result is not known, so it was not sent again: that could move the money twice. Look for it with list_account_movements. Only if it is not there, send it with a new idempotencyKey.`,
      );
    }

    const record: SentTransfer = { request: digest, sentAt };
    if (!before) save(record);
    let result: T;
    try {
      result = await send();
    } catch (err) {
      if (!before && refused(err)) fs.rmSync(this.file(name), { force: true });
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
