/** Compacts a Store in place with SQLite's own VACUUM. Read "Storage care" in docs/backend.md before changing it. */
import type { DatabaseSync } from 'node:sqlite';
import { accessSync, constants, lstatSync, statfsSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { PlatformError, windows } from '../shared/platform.ts';
import { requireProgress as need } from '../shared/progress.ts';
import type { CompactionRefusalCode } from '../shared/storage-care.ts';
import { Store, storageError } from '../shared/store.ts';

/** The rewrite failed so late, or so badly, that nobody can tell whether it was committed. History is kept either way. */
export class CompactionUnknown extends Error {}
export class CompactionRefusal extends Error {
  readonly code: CompactionRefusalCode; readonly neededBytes?: number;
  constructor(code: CompactionRefusalCode, neededBytes?: number) { super(code); this.code = code; this.neededBytes = neededBytes; }
}
export function compactionRefusal(e: unknown): CompactionRefusal {
  if (e instanceof CompactionRefusal) return e;
  if (e instanceof PlatformError) return new CompactionRefusal('binding');
  const { errcode, code } = e as { errcode?: number; code?: string };
  // SQLITE_FULL; then SQLITE_PERM, SQLITE_READONLY and SQLITE_CANTOPEN.
  if ((errcode ?? 0) % 256 === 13 || code === 'ENOSPC') return new CompactionRefusal('space');
  if ([3, 8, 14].includes((errcode ?? 0) % 256) || ['EACCES', 'EPERM', 'EROFS'].includes(code ?? '')) return new CompactionRefusal('permission');
  const known = storageError(e).code;
  return new CompactionRefusal(known === 'busy' || known === 'corrupt' || known === 'conflict' || known === 'binding' || known === 'schema' ? known : 'storage');
}

/** `bytes` is the file; `reclaimable` is what no page in use needs. A stop just after a commit can leave the file
 * longer than SQLite's own page count, so the file size decides. */
export function storeSize(db: DatabaseSync, file: string) {
  const read = (pragma: string) => Number(Object.values(db.prepare(`PRAGMA ${pragma}`).get()!)[0]);
  const used = (read('page_count') - read('freelist_count')) * read('page_size');
  const bytes = lstatSync(file).size;
  return { bytes, used, reclaimable: Math.max(0, bytes - used) };
}

/** Where SQLite puts the temporary copy: the first usable folder of its own fixed list. */
export function sqliteTemporaryFolder(env: NodeJS.ProcessEnv = process.env): string {
  if (windows) return tmpdir();
  for (const dir of [env.SQLITE_TMPDIR, env.TMPDIR, '/var/tmp', '/usr/tmp', '/tmp']) {
    if (!dir) continue;
    try { if (statSync(dir).isDirectory()) { accessSync(dir, constants.W_OK | constants.X_OK); return dir; } } catch { /* SQLite skips it too. */ }
  }
  return '.';
}
export interface FreeSpace { bytes: number; volume: string }
/** Folders with equal totals share their space. Device numbers would miss that for btrfs subvolumes. */
function freeSpace(dir: string): FreeSpace {
  const s = statfsSync(dir);
  return { bytes: s.bavail * s.bsize, volume: `${s.type}:${s.bsize}:${s.blocks}` };
}
const SPARE_BYTES = 64 * 1024 * 1024;
/** SQLite writes one copy of the used pages to its temporary folder and up to as much again to the rollback journal
 * beside the Store. It undoes itself when the disk fills up, but other programs would feel that first. */
function requireSpace(file: string, used: number, free: (dir: string) => FreeSpace) {
  const copy = Math.ceil(used * 1.1), store = free(path.dirname(file)), temporary = free(sqliteTemporaryFolder());
  const shared = store.volume === temporary.volume, needed = (shared ? 2 * copy : copy) + SPARE_BYTES;
  if (store.bytes < needed || temporary.bytes < needed) throw new CompactionRefusal('space', needed);
}
function requireSound(db: DatabaseSync) {
  need(db.prepare('PRAGMA integrity_check(1)').get()?.integrity_check === 'ok' && db.prepare('PRAGMA foreign_key_check').all().length === 0, 'corrupt');
}

const schemaVersion = (db: DatabaseSync) => Number(db.prepare('PRAGMA schema_version').get()!.schema_version);
/** SQLite can still report an error after its commit, for example when the folder cannot be synced or the file not
 * shortened. A committed VACUUM leaves a higher schema version and no free pages; both are read by a new connection. */
function committed(file: string, version: number): boolean {
  let store: Store | undefined;
  try {
    store = new Store(file, { busyMs: 5000 });
    if (schemaVersion(store.db) === version) return false;
    if (Number(store.db.prepare('PRAGMA freelist_count').get()!.freelist_count) === 0) return true;
  } catch { /* unknown */ } finally { store?.close(); }
  throw new CompactionUnknown();
}

/** Refuses with the Store unchanged, or lets SQLite commit or undo the whole rewrite. Synchronous: for a worker. */
export function compactStore(file: string, storeId: string, compacting: () => void = () => {}, free = freeSpace): { before: number; after: number } {
  let store: Store | undefined;
  try {
    store = new Store(file, { busyMs: 5000 });
    const { db } = store;
    need(db.prepare('SELECT store_id FROM meta WHERE singleton=1').get()?.store_id === storeId, 'conflict');
    // The crash analysis is about the rollback journal. This product never sets another mode.
    if (db.prepare('PRAGMA journal_mode').get()?.journal_mode !== 'delete') throw new CompactionRefusal('journal-mode');
    requireSound(db);
    const { bytes: before, used } = storeSize(db, file);
    requireSpace(file, used, free);
    // EXTRA also syncs the folder once the journal is gone, so a power cut cannot bring the old journal back.
    db.exec('PRAGMA synchronous=EXTRA');
    compacting();
    const version = schemaVersion(db);
    try { db.exec('VACUUM'); }
    catch (e) {
      store.close(); store = undefined;
      // A lock is refused before the first page is written. After any other error, look before saying "nothing changed".
      if ((e as { errcode?: number }).errcode! % 256 === 5 || !committed(file, version)) throw e;
    }
    try { return { before, after: lstatSync(file).size }; } catch { throw new CompactionUnknown(); }
  } catch (e) { throw e instanceof CompactionUnknown ? e : compactionRefusal(e); }
  finally { store?.close(); }
}
