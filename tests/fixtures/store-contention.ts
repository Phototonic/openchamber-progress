import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';

/** Hold the rollback-journal writer's exclusive lock independently of the reader.
 * Release in response to the first observed refusal, not a wall-clock guess.
 */
export function holdStoreCommit(file: string) {
  const writer = new DatabaseSync(file);
  try {
    assert.equal(writer.prepare('PRAGMA journal_mode').get()?.journal_mode, 'delete');
    writer.exec('BEGIN EXCLUSIVE; UPDATE meta SET enabled=enabled WHERE singleton=1');
  } catch (error) {
    writer.close();
    throw error;
  }
  let held = true;
  return () => {
    if (!held) return;
    held = false;
    try { writer.exec('ROLLBACK'); } finally { writer.close(); }
  };
}

export function progressRows(db: DatabaseSync) {
  return {
    plans: db.prepare('SELECT source,id,revision FROM plans ORDER BY source,id').all(),
    revisions: db.prepare('SELECT source,plan,revision FROM revisions ORDER BY source,plan,revision').all(),
    receipts: db.prepare('SELECT source,plan,oid,receipt FROM receipts ORDER BY source,plan,oid').all(),
    captures: db.prepare('SELECT count(*) AS count FROM captures').get(),
    journal: db.prepare('PRAGMA journal_mode').get(),
  };
}
