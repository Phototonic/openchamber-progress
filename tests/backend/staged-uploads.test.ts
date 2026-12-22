import { test } from 'node:test';
import assert from 'node:assert/strict';
import { UPLOAD_EXPIRY_BATCH, UPLOAD_EXPIRY_MS } from '../../shared/staged-uploads.ts';
import type { Actor } from '../../shared/progress.ts';
import { productionFixture } from '../fixtures/production.ts';

const task = (id: string) => ({ id, title: 'Task', kind: 'task' });
function fixture() {
  const f = productionFixture(), { db } = f.store;
  let sequence = 0;
  return { ...f, db,
    apply(plan: string, request: Record<string, unknown>, actor: Actor = f.actor) {
      return f.store.apply({ plan, oid: `op-${++sequence}`, rev: f.store.get(actor.sourceId, plan)?.revision ?? 0, ...request }, actor);
    },
    stage(plan: string, upload: string, chunk = 0, actor?: Actor) { return this.apply(plan, { op: 'stage', upload, chunk, items: [task(`${upload}-${chunk}`)] }, actor); },
    uploads: () => db.prepare('SELECT DISTINCT plan,upload FROM chunks ORDER BY rowid').all().map(r => `${r.plan}/${r.upload}`),
    /** Move every stored report time back; nothing else in the store records one for a chunk. */
    age(ms: number) {
      for (const row of db.prepare('SELECT rowid,payload FROM contributions').all()) {
        const payload = JSON.parse(String(row.payload));
        payload.reportedAt = new Date(Date.parse(payload.reportedAt) - ms).toISOString();
        db.prepare('UPDATE contributions SET payload=? WHERE rowid=?').run(JSON.stringify(payload), row.rowid!);
      }
    },
  };
}
const hour = 60 * 60 * 1000;

test('a commit removes only its own chunks, and identical retries still return the original receipts', () => {
  const f = fixture();
  try {
    const stage = { op: 'stage', plan: 'P', oid: 'stage', rev: 0, upload: 'one', chunk: 0, items: [task('a')] };
    const staged = f.store.apply(stage, f.actor);
    f.stage('P', 'two'); f.stage('P', 'one', 0, { ...f.actor, sessionId: 'other-owner' }); f.stage('Q', 'one');
    const incomplete = { op: 'commit', plan: 'P', oid: 'short', rev: 0, title: 'Plan', upload: 'one', chunks: 2 };
    assert.throws(() => f.store.apply(incomplete, f.actor), { code: 'stage-incomplete' });
    // A later failure in the same transaction puts the chunks back.
    assert.throws(() => f.store.apply({ op: 'commit', plan: 'P', oid: 'untitled', rev: 0, upload: 'one', chunks: 1 }, f.actor), { code: 'not-found' });
    const count = () => f.db.prepare('SELECT count(*) AS n FROM chunks').get()!.n;
    assert.equal(count(), 4);
    const commit = { ...incomplete, oid: 'commit', chunks: 1 };
    const receipt = f.store.apply(commit, f.actor);
    assert.deepEqual(receipt, { plan: 'P', rev: 1, structuralRev: 1 });
    assert.deepEqual(f.db.prepare('SELECT plan,owner,upload FROM chunks ORDER BY plan,owner,upload').all().map(r => ({ ...r })), [
      { plan: 'P', owner: 'M', upload: 'two' }, { plan: 'P', owner: 'other-owner', upload: 'one' }, { plan: 'Q', owner: 'M', upload: 'one' }]);
    assert.deepEqual(f.store.apply(commit, f.actor), receipt);
    assert.deepEqual(f.store.apply(stage, f.actor), staged);
    assert.equal(count(), 3, 'a replayed stage stores nothing');
    assert.throws(() => f.store.apply({ ...commit, title: 'Different' }, f.actor), { code: 'operation-reused' });
    assert.equal(f.store.get('source-fixture', 'P')!.items[0]!.id, 'a');
  } finally { f.cleanup(); }
});

test('an abandoned upload expires only once a report after it is older than the period', () => {
  const f = fixture();
  try {
    f.apply('Before', { op: 'start', title: 'Before', items: [task('a')] });
    f.stage('Never', 'abandoned'); f.stage('Never', 'abandoned', 1); f.stage('Before', 'unfinished');
    f.age(10 * UPLOAD_EXPIRY_MS);
    // The only old times belong to reports stored before the chunks: they prove nothing.
    f.apply('After', { op: 'start', title: 'After', items: [task('a')] });
    assert.deepEqual(f.uploads(), ['Never/abandoned', 'Before/unfinished']);
    f.age(UPLOAD_EXPIRY_MS - hour);
    f.apply('After', { op: 'change', changes: [{ id: 'a', status: 'working' }] });
    assert.deepEqual(f.uploads(), ['Never/abandoned', 'Before/unfinished']);
    f.age(2 * hour);
    f.store.list(); f.store.detail(f.source.id, 'After');
    assert.equal(f.uploads().length, 2, 'reads never expire anything');
    f.apply('After', { op: 'change', changes: [{ id: 'a', status: 'done' }] });
    assert.deepEqual(f.uploads(), []);
  } finally { f.cleanup(); }
});

test('stage and delegation receipts carry an old revision and are not evidence of age', () => {
  const f = fixture();
  try {
    f.store.installSubagentRuns(); f.store.installDelegationControl(); f.store.bindReads(f.source.id, true);
    f.apply('Old', { op: 'start', title: 'Old', items: [task('a')] });
    f.age(10 * UPLOAD_EXPIRY_MS);
    f.stage('Never', 'fresh');
    f.stage('Old', 'later');
    f.store.declareDelegation({ op: 'delegate', plan: 'Old', oid: 'declare', rev: 1, assign: ['a'] }, f.actor);
    f.stage('Old', 'later', 1);
    assert.deepEqual(f.uploads(), ['Never/fresh', 'Old/later']);
  } finally { f.cleanup(); }
});

test('a new chunk keeps an old upload whole, and it can still be committed', () => {
  const f = fixture();
  try {
    f.stage('Slow', 'slow');
    f.apply('Other', { op: 'start', title: 'Other', items: [task('a')] });
    f.age(2 * UPLOAD_EXPIRY_MS);
    f.stage('Slow', 'slow', 1);
    f.apply('Other', { op: 'change', changes: [{ id: 'a', status: 'done' }] });
    assert.deepEqual(f.uploads(), ['Slow/slow']);
    f.apply('Slow', { op: 'commit', title: 'Slow', upload: 'slow', chunks: 2 });
    assert.equal(f.store.get(f.source.id, 'Slow')!.items.length, 2);
    assert.deepEqual(f.uploads(), []);
  } finally { f.cleanup(); }
});

test('leftovers of already committed uploads go a few per report, oldest first', () => {
  const f = fixture();
  try {
    const names = Array.from({ length: UPLOAD_EXPIRY_BATCH * 2 + 1 }, (_, i) => `plan-${i}`);
    for (const plan of names) {
      f.stage(plan, 'u');
      const kept = f.db.prepare('SELECT * FROM chunks WHERE plan=?').get(plan)!;
      f.apply(plan, { op: 'commit', title: plan, upload: 'u', chunks: 1 });
      // Earlier versions kept the chunks of a committed upload.
      f.db.prepare('INSERT INTO chunks VALUES(?,?,?,?,?,?,?)').run(...Object.values(kept));
    }
    const plans = f.db.prepare('SELECT source,id,revision,snapshot FROM plans WHERE id!=?').all('plan-0');
    f.age(2 * UPLOAD_EXPIRY_MS);
    for (const left of [UPLOAD_EXPIRY_BATCH + 1, 1, 0]) {
      f.apply('plan-0', { op: 'change', changes: [{ id: 'u-0', status: 'working' }] });
      assert.deepEqual(f.uploads(), names.slice(names.length - left).map(plan => `${plan}/u`));
    }
    assert.deepEqual(f.db.prepare('SELECT source,id,revision,snapshot FROM plans WHERE id!=?').all('plan-0'), plans);
  } finally { f.cleanup(); }
});
