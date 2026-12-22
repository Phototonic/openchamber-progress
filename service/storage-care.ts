/** The space the Store uses, its compaction and its clean-up backups, for Setup. */
import { lstatSync, readdirSync, unlinkSync } from 'node:fs';
import path from 'node:path';
import { setImmediate as turn, setTimeout as delay } from 'node:timers/promises';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import { requirePlatformStoreFence, windows, withPlatformWriterTargets } from '../shared/platform.ts';
import { ProgressError, requireProgress as need, type Code } from '../shared/progress.ts';
import { BACKUP_LIST, BACKUP_NAME, type CleanupBackup, type CompactionState, type StorageRead } from '../shared/storage-care.ts';
import { storageError, type Store } from '../shared/store.ts';
import { compactionRefusal, CompactionUnknown, compactStore, storeSize } from './compact-store.ts';
import { acquireWriterSlots, withSetupWriter } from './writer-fence.ts';

const KIND = 'agent-progress-compaction';
type Input = { kind: typeof KIND; file: string; storeId: string; targets: string[] };
type Message = { compacting: true } | { result: CompactionState };

export const isCompactionWorker = () => !isMainThread && workerData?.kind === KIND;
/** The service supervises it and keeps the writer slots until it has exited. */
export function runCompactionWorker(): void {
  const { file, storeId, targets } = workerData as Input, send = (message: Message) => parentPort!.postMessage(message);
  let result: CompactionState;
  try {
    result = { state: 'done', ...withPlatformWriterTargets(targets, () => {
      requirePlatformStoreFence(file);
      return compactStore(file, storeId, () => send({ compacting: true }));
    }) };
  } catch (e) {
    const { code, neededBytes } = compactionRefusal(e);
    result = e instanceof CompactionUnknown ? { state: 'unknown' } : { state: 'refused', code, ...(neededBytes === undefined ? {} : { neededBytes }) };
  }
  send({ result });
}

type Found = CleanupBackup & { identity: string };
/** Only names the clean-up itself gives, and only this account's ordinary files with one name. */
function findBackups(directory: string): Found[] {
  return readdirSync(directory).filter(name => BACKUP_NAME.test(name)).flatMap(name => {
    const s = lstatSync(path.join(directory, name), { bigint: true, throwIfNoEntry: false });
    if (!s?.isFile() || s.nlink !== 1n || !windows && s.uid !== BigInt(process.getuid!())) return [];
    return [{ name, bytes: Number(s.size), createdAt: new Date(Number(s.mtimeMs)).toISOString(), identity: [s.dev, s.ino, s.size, s.mtimeNs].join(':') }];
  }).sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.name.localeCompare(b.name)).slice(0, BACKUP_LIST);
}

interface Owner {
  currentForRequest(): Promise<{ store?: Store; error: Code | string }>;
  writerTargets(): string[];
}
/** How long the reply to Compact waits for the result. After that the guest reads the state again. */
const REPLY_MS = 8000;
const READ_WAIT_MS = 1000, SETUP_WAIT_MS = 5000;

export class StorageCare {
  private readonly owner: Owner;
  private readonly entry: URL;
  private compaction: CompactionState = { state: 'idle' };
  private running?: Promise<void>;
  private last?: Omit<StorageRead, 'compaction'>;
  /** What this service has listed, by name. A removal may name nothing else. */
  private readonly listed = new Map<string, string>();
  constructor(owner: Owner, entry: URL) { this.owner = owner; this.entry = entry; }

  async read(): Promise<StorageRead> {
    if (this.running && this.last) return { ...this.last, compaction: this.compaction };
    try { return this.observe(await this.store()); }
    catch (e) {
      // A Store that is only locked just now is still as last read.
      if (e instanceof ProgressError && e.code === 'busy' && this.last) return { ...this.last, compaction: this.compaction };
      throw e;
    }
  }
  /** The reply once something was done. It must not fail any more: a failure would read as "nothing was changed". */
  private async afterwards(): Promise<StorageRead> {
    try { return await this.read(); } catch { return { ...this.last!, compaction: this.compaction }; }
  }
  /** Synchronous: the next request of the service replaces the connection. */
  private observe(store: Store): StorageRead {
    let size, found;
    try { size = storeSize(store.db, store.file); found = findBackups(path.dirname(store.file)); }
    catch (e) { throw storageError(e); }
    this.listed.clear();
    for (const { name, identity } of found) this.listed.set(name, identity);
    this.last = { storeId: this.storeId(store), bytes: size.bytes, reclaimableBytes: size.reclaimable,
      backups: found.map(({ identity: _, ...backup }) => backup) };
    return { ...this.last, compaction: this.compaction };
  }

  /** A second request while one runs joins it. */
  async compact(storeId: string): Promise<StorageRead> {
    if (!this.running) {
      const store = await this.store(), { file } = store;
      need(this.observe(store).storeId === storeId, 'conflict');
      if (!this.running) this.running = this.run(file, storeId).finally(() => { this.running = undefined; });
    } else need(this.last?.storeId === storeId, 'conflict');
    await this.settled(REPLY_MS);
    return this.afterwards();
  }

  /** Every name is checked against the last list before the first file goes. If the system stops half-way, the reply
   * lists what is left; an error means that nothing was removed. */
  async removeBackups(storeId: string, names: string[]): Promise<StorageRead> {
    need(!this.running, 'busy');
    const store = await this.store(), directory = path.dirname(store.file);
    need(this.storeId(store) === storeId, 'conflict');
    let removed = 0;
    try { await withSetupWriter(() => {
      const found = new Map(findBackups(directory).map(b => [b.name, b.identity]));
      need(names.every(name => found.has(name) && found.get(name) === this.listed.get(name)), 'conflict');
      for (const name of names) {
        try { unlinkSync(path.join(directory, name)); } catch (e) { throw compactionRefusal(e); }
        removed++; this.listed.delete(name);
        if (this.last) this.last.backups = this.last.backups.filter(b => b.name !== name);
      }
    }, this.owner.writerTargets()); } catch (e) { if (!removed) throw e; }
    return this.afterwards();
  }

  /** True when the Store is still being rewritten after a short wait. The main thread must not wait inside SQLite. */
  async rewriting(): Promise<boolean> {
    if (this.compacting) await this.settled(READ_WAIT_MS);
    return this.compacting;
  }
  get compacting(): boolean { return this.compaction.state === 'running' && this.compaction.phase === 'compacting'; }
  /** Setup reads need the writer slots a compaction holds. Most compactions end within this wait; false if not. */
  async setupTurn(): Promise<boolean> { await this.settled(SETUP_WAIT_MS); return !this.running; }

  private async settled(ms: number) {
    if (!this.running) return;
    const wait = new AbortController();
    try { await Promise.race([this.running, delay(ms, undefined, { signal: wait.signal, ref: false }).catch(() => {})]); }
    finally { wait.abort(); }
    // Everyone who waited resumes together, and each request replaces the service's connection. One at a time.
    await turn();
  }
  private async store(): Promise<Store> {
    const { store, error } = await this.owner.currentForRequest();
    if (!store) throw new ProgressError(error as Code);
    return store;
  }
  private storeId(store: Store): string { return String(store.db.prepare('SELECT store_id FROM meta WHERE singleton=1').get()!.store_id); }

  private async run(file: string, storeId: string): Promise<void> {
    this.compaction = { state: 'running', phase: 'checking' };
    let result = { state: 'refused', code: 'storage' } as CompactionState;
    try {
      const targets = this.owner.writerTargets();
      let release: () => Promise<void>;
      try { release = await acquireWriterSlots(targets); } catch { result = { state: 'refused', code: 'busy' }; return; }
      try {
        await new Promise<void>(resolve => {
          const worker = new Worker(this.entry, { workerData: { kind: KIND, file, storeId, targets } satisfies Input });
          worker.on('message', (message: Message) => {
            if ('result' in message) result = message.result;
            else { this.compaction = { state: 'running', phase: 'compacting' }; result = { state: 'unknown' }; }
          });
          worker.once('error', () => {});
          worker.once('exit', () => resolve());
        });
      } finally { await release(); }
    } catch { /* The worker never started, or only its slots could not be released. `result` says which. */ }
    finally {
      this.compaction = result;
      if (result.state === 'done' && this.last) {
        const freed = result.before - result.after;
        this.last = { ...this.last, bytes: result.after, reclaimableBytes: Math.max(0, this.last.reclaimableBytes - freed) };
      }
    }
  }
}
