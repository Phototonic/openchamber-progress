import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { SetupController } from '../../service/setup-controller.ts';
import { observeManagedSetup } from '../../setup/managed-observation.ts';
import { Store } from '../../shared/store.ts';
import { createFixtureBinding } from '../fixtures/managed.ts';

/** Leaves the Store as a process killed in the middle of a commit does: pages overwritten, the journal beside it. */
function interruptCommit(database: string) {
  const work = `${database}.work`, db = new DatabaseSync(work, { open: false });
  fs.copyFileSync(database, work); db.open();
  db.exec("PRAGMA cache_size=1; BEGIN IMMEDIATE; UPDATE meta SET product=product, enabled=1-enabled; CREATE TABLE filler(v TEXT)");
  for (let i = 0; i < 50; i++) db.prepare('INSERT INTO filler VALUES(?)').run('x'.repeat(4000));
  fs.copyFileSync(work, database); fs.copyFileSync(`${work}-journal`, `${database}-journal`);
  fs.chmodSync(database, 0o600); fs.chmodSync(`${database}-journal`, 0o600);
  db.exec('ROLLBACK'); db.close(); fs.rmSync(work);
}

test('Setup recovers a Store whose last writer was killed, so a panel does not stay refused', { skip: process.platform === 'win32' }, t => {
  fs.mkdirSync('/tmp/opencode', { recursive: true });
  const root = fs.mkdtempSync('/tmp/opencode/interrupted-'); t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const { env, binding } = createFixtureBinding(root), store = new Store(binding.database), before = store.list({ limit: 1 }); store.close();
  interruptCommit(binding.database);
  assert.throws(() => new Store(binding.database, { readOnly: true }), { code: 'storage' }, 'a read-only connection cannot apply the journal');
  const { status } = observeManagedSetup(env);
  assert.deepEqual(status.diagnostics, []); assert.equal(status.verified, true); assert.equal(status.captureEnabled, before.captureEnabled);
  const setup = new SetupController({ env }, () => { throw new Error('unused'); });
  try { assert.equal(setup.current().store!.list({ limit: 1 }).storeId, before.storeId); } finally { setup.close(); }
});
