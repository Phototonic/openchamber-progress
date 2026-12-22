import { DatabaseSync } from 'node:sqlite';
import { Store } from '../../shared/store.ts';
import { holdStoreCommit } from './store-contention.ts';

/** One real second process on a synthetic Store: either an unrelated writer that
 * holds its commit lock, or another companion's recovery producer. */
const [file, mode, source, directory, producer] = process.argv.slice(2);
if (mode === 'hold') {
  const release = holdStoreCommit(file!);
  process.once('message', () => { release(); process.disconnect(); });
  process.send!('locked');
} else if (mode === 'hold-reserved') {
  // The state of a writer before its commit: readers continue, writers wait.
  const writer = new DatabaseSync(file!);
  writer.exec('BEGIN IMMEDIATE');
  process.once('message', () => { writer.close(); process.disconnect(); });
  process.send!('locked');
} else {
  const store = new Store(file!, { busyMs: 5000 });
  const lease = store.db.prepare('SELECT producer,at FROM runs_recovery_lease WHERE source=?');
  process.on('message', (now: number | 'stop') => {
    if (now === 'stop') { store.close(); process.disconnect(); return; }
    store.maintainRunRecovery(source!, directory!, producer!, now);
    process.send!({ ...lease.get(source!) });
  });
  process.send!('ready');
}
