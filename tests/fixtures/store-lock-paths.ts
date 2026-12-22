import { closeSync, openSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { isMainThread, parentPort, workerData } from 'node:worker_threads';
import { captureDocument } from '../../plugin/document.ts';
import { compactStore, storeSize } from '../../service/compact-store.ts';
import { confinedReader } from '../../service/openspec-root.ts';
import { SessionPlanMarkSource } from '../../service/session-plan-mark-source.ts';
import { SetupController } from '../../service/setup-controller.ts';
import { observeManagedSetup } from '../../setup/managed-observation.ts';
import { admitStoreFilesystem, Store } from '../../shared/store.ts';

type Run = { env: NodeJS.ProcessEnv; database: string };
const noPayload = () => { throw new Error('a status read needs no payload'); };

/** Every way this product's code reaches an existing Store file. Each must leave the locks of its process alone. */
export const STORE_PATHS: Record<string, (run: Run) => unknown> = {
  'filesystem admission': ({ database }) => admitStoreFilesystem(database),
  'read-only open': ({ database }) => new Store(database, { readOnly: true }).close(),
  'writable open': ({ database }) => new Store(database).close(),
  'refused open': ({ database }) => {
    const copy = `${path.dirname(database)}/refused.sqlite`;
    writeFileSync(copy, 'not a database. '.repeat(64), { mode: 0o600 });
    try { new Store(copy).close(); } catch { return; } finally { rmSync(copy); }
    throw new Error('a file that is not a database was opened');
  },
  'cached mark connection': ({ env }) => {
    const setup = new SetupController({ env }, noPayload), source = new SessionPlanMarkSource(() => setup.readManagedSelection());
    try { source.read(); source.read(); if (!source.isCurrent()) throw new Error('unexpected change'); } finally { source.close(); setup.close(); }
  },
  'service data request': ({ env }) => {
    const setup = new SetupController({ env }, noPayload);
    try { if (!setup.current().store) throw new Error('store refused'); } finally { setup.close(); }
  },
  'Setup status request': ({ env }) => {
    if (observeManagedSetup(env).status.verified !== true) throw new Error('status refused');
  },
  'space reading': ({ database }) => {
    const store = new Store(database, { readOnly: true });
    try { if (!(storeSize(store.db, database).bytes > 0)) throw new Error('no size'); } finally { store.close(); }
  },
  'refused compaction': ({ database }) => {
    const store = new Store(database, { readOnly: true }), { storeId } = store.list({ limit: 1 }); store.close();
    try { compactStore(database, storeId); } catch (error) { if ((error as { code?: string }).code === 'busy') return; throw error; }
    throw new Error('compacted under a lock');
  },
  'document capture of the store': async ({ database }) => {
    const { state } = await captureDocument(database, path.dirname(database), async () => {});
    if (state === 'captured') throw new Error('store captured as a document');
  },
  'confined read of the store': async ({ database }) => {
    const read = await confinedReader.readBounded({ base: path.dirname(database), relative: path.basename(database), limitBytes: 1024, mode: 'head' });
    if (read.state === 'read') throw new Error('store read as a project file');
  },
};

/** The mistake the rule exists for. It proves that the check below can see a dropped lock. */
export const RAW_OPEN = ({ database }: Run) => closeSync(openSync(database, 'r'));

/** Tries to take the lock another process must not get. Prints `taken` or `refused`. */
function contend(file: string, sql: string) {
  const db = new DatabaseSync(file);
  db.exec('PRAGMA busy_timeout=0');
  try { db.exec(sql); console.log('taken'); }
  catch (error) { console.log((error as { errcode?: number }).errcode === 5 ? 'refused' : String(error)); }
  finally { db.close(); }
}

if (!isMainThread && workerData?.kind === 'store-lock-path') {
  await (workerData.name === 'raw open' ? RAW_OPEN : STORE_PATHS[workerData.name]!)(workerData.run);
  parentPort!.postMessage('done');
} else if (process.argv[2] === 'store-lock-contend') contend(process.argv[3]!, process.argv[4]!);
