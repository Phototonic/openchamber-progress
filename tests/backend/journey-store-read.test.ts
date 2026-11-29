import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { test } from 'node:test';
import { ProgressError } from '../../shared/progress.ts';
import { Store } from '../../shared/store.ts';
import { JOURNEY_READ_STORE, readJourneyStore } from '../fixtures/journey-store-read.ts';
import { productionFixture } from '../fixtures/production.ts';

// Two connections in the writer process: the older reader stops the writer
// acquiring EXCLUSIVE at COMMIT. After SQLITE_BUSY, the PENDING lock still
// blocks any new reader in the parent until we signal the child to commit.
const writer = `
  const assert = require('node:assert/strict');
  const { DatabaseSync } = require('node:sqlite');
  const reader = new DatabaseSync(process.argv[1]);
  const writer = new DatabaseSync(process.argv[1]);
  reader.exec('BEGIN; SELECT revision FROM plans');
  writer.exec("BEGIN IMMEDIATE; UPDATE plans SET snapshot=json_set(snapshot,'$.title','Committed')");
  assert.throws(() => writer.exec('COMMIT'), { errcode: 5 });
  process.send('commit-pending');
  process.once('message', message => {
    assert.equal(message, 'release');
    reader.exec('ROLLBACK');
    writer.exec('COMMIT');
    reader.close();
    writer.close();
    process.disconnect();
  });
`;

for (const release of [true, false]) {
  test(release ? 'journey read retries a real pending commit and sees committed data'
    : 'journey read still fails busy if the pending commit outlasts its deadline', { timeout: 8000 }, async () => {
    const f = productionFixture();
    const plan = 'fixture-plan';
    f.store.apply({ op: 'start', plan, oid: 'start', rev: 0, title: 'Original', items: [] }, f.actor);
    const reader = new Store(f.store.file, JOURNEY_READ_STORE);
    const child = spawn(process.execPath, ['--input-type=commonjs','-e',writer,f.store.file], { stdio: ['ignore','ignore','inherit','ipc'] });
    const exit = once(child, 'exit');
    let firstBusy: unknown;
    let attempts = 0;
    try {
      const [message] = await once(child, 'message', { signal: AbortSignal.timeout(4000) });
      assert.equal(message, 'commit-pending');
      const read = () => {
        attempts++;
        try { return reader.detail(f.source.id, plan).plan.title; }
        catch (error) {
          assert.ok(error instanceof ProgressError && error.code === 'busy');
          if (!firstBusy) {
            firstBusy = error;
            if (release) child.send('release');
          }
          throw error;
        }
      };
      if (release) {
        assert.equal(await readJourneyStore(read), 'Committed');
        assert.deepEqual(await exit, [0, null]);
      } else {
        await assert.rejects(readJourneyStore(read, 180), { code: 'busy' });
        // Nothing was released until the helper gave up.
        assert.equal(child.exitCode, null);
      }
      assert.ok(firstBusy);
      if (release) assert.ok(attempts > 1);
    } finally {
      if (child.exitCode === null && child.signalCode === null) child.kill();
      try { await exit; } finally { reader.close(); f.cleanup(); }
    }
  });
}

test('journey read does not retry or replace other failures', async () => {
  for (const error of [new ProgressError('not-found'), new Error('busy'), new assert.AssertionError({ message: 'fixture assertion' })]) {
    let attempts = 0;
    await assert.rejects(readJourneyStore(() => { attempts++; throw error; }), thrown => thrown === error);
    assert.equal(attempts, 1);
  }
});
