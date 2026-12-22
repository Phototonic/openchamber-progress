import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pruneUploads, UPLOAD_EXPIRY_MS, UPLOAD_SWEEP } from '../../shared/staged-uploads.ts';
import type { Actor } from '../../shared/progress.ts';
import { productionFixture } from '../fixtures/production.ts';

const task = (id: string) => ({ id, title: 'Task', kind: 'task' });
const hour = 60 * 60 * 1000;
function fixture() {
  const f = productionFixture(), { db } = f.store;
  let sequence = 0;
  return { ...f, db,
    apply(plan: string, request: Record<string, unknown>, actor: Actor = f.actor) {
      return f.store.apply({ plan, oid: `op-${++sequence}`, rev: f.store.get(actor.sourceId, plan)?.revision ?? 0, ...request }, actor);
    },
    start(plan: string) { return this.apply(plan, { op: 'start', title: plan, items: [task('a')] }); },
    touch(plan: string) { return this.apply(plan, { op: 'change', changes: [{ id: 'a', status: 'working' }] }); },
    stage(plan: string, upload: string, chunk = 0, actor?: Actor) { return this.apply(plan, { op: 'stage', upload, chunk, items: [task(`${upload}-${chunk}`)] }, actor); },
    /** A chunk as an earlier version left it, with no receipt of its own. */
    leave(plan: string, upload: string, expected: number, chunk = 0) { db.prepare('INSERT INTO chunks VALUES(?,?,?,?,?,?,?)').run(f.source.id, plan, 'M', upload, chunk, expected, '[]'); },
    chunks: () => db.prepare('SELECT plan,upload,chunk FROM chunks ORDER BY plan,upload,chunk').all().map(r => `${r.plan}/${r.upload}/${r.chunk}`),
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

test('a commit removes its chunks, a refused one keeps them, and identical retries return the original receipts', () => {
  const f = fixture();
  try {
    const stage = { op: 'stage', plan: 'P', oid: 'stage', rev: 0, upload: 'one', chunk: 0, items: [task('a')] };
    const staged = f.store.apply(stage, f.actor);
    f.stage('P', 'two', 0, { ...f.actor, sessionId: 'other-owner' }); f.stage('Q', 'one');
    const short = { op: 'commit', plan: 'P', oid: 'short', rev: 0, title: 'Plan', upload: 'one', chunks: 2 };
    assert.throws(() => f.store.apply(short, f.actor), { code: 'stage-incomplete' });
    assert.throws(() => f.store.apply({ op: 'commit', plan: 'P', oid: 'untitled', rev: 0, upload: 'one', chunks: 1 }, f.actor), { code: 'not-found' });
    assert.deepEqual(f.chunks(), ['P/one/0', 'P/two/0', 'Q/one/0']);
    const commit = { ...short, oid: 'commit', chunks: 1 };
    const receipt = f.store.apply(commit, f.actor);
    assert.deepEqual(receipt, { plan: 'P', rev: 1, structuralRev: 1, title: 'Plan', done: '0/1' });
    // The other session staged at the revision this commit replaced.
    assert.deepEqual(f.chunks(), ['Q/one/0']);
    assert.throws(() => f.store.apply({ ...commit, oid: 'late' }, { ...f.actor, sessionId: 'other-owner' }), { code: 'conflict' });
    assert.deepEqual(f.store.apply(commit, f.actor), receipt);
    assert.deepEqual(f.store.apply(stage, f.actor), staged);
    assert.deepEqual(f.chunks(), ['Q/one/0'], 'a replayed stage stores nothing');
    assert.throws(() => f.store.apply({ ...commit, title: 'Different' }, f.actor), { code: 'operation-reused' });
    assert.equal(f.store.get(f.source.id, 'P')!.items[0]!.id, 'a');
  } finally { f.cleanup(); }
});

test('a revision change between chunks still ends in conflict or stage-incomplete, then a whole new upload commits', () => {
  const f = fixture();
  try {
    f.start('P');
    const first = { op: 'stage', plan: 'P', oid: 'first', rev: 1, upload: 'u', chunk: 0, items: [task('a')] };
    const receipt = f.store.apply(first, f.actor);
    f.stage('P', 'u', 1); f.stage('P', 'kept', 0);
    assert.deepEqual(f.chunks(), ['P/kept/0', 'P/u/0', 'P/u/1'], 'staging changes no revision');
    f.touch('P');
    assert.deepEqual(f.chunks(), []);
    const commit = (rev: number, upload: string, chunks: number) => f.apply('P', { op: 'commit', rev, upload, chunks });
    assert.throws(() => commit(1, 'u', 2), { code: 'conflict' });
    assert.throws(() => commit(2, 'u', 2), { code: 'stage-incomplete' });
    f.stage('P', 'u', 2);
    for (const chunks of [1, 2, 3]) assert.throws(() => commit(2, 'u', chunks), { code: 'stage-incomplete' });
    assert.deepEqual(f.store.apply(first, f.actor), receipt);
    assert.deepEqual(f.chunks(), ['P/u/2'], 'the replay stored nothing');
    f.stage('P', 'fresh', 0); f.stage('P', 'fresh', 1);
    assert.equal(commit(2, 'fresh', 2).rev, 3);
    assert.deepEqual(f.chunks(), []);
  } finally { f.cleanup(); }
});

test('leftovers of finished plans go without dating; chunks at the current revision stay', () => {
  const f = fixture();
  try {
    f.start('Done'); f.apply('Done', { op: 'finish', outcome: 'cancelled' });
    f.start('Active'); f.start('Other');
    f.leave('Done', 'committed', 0); f.leave('Done', 'committed', 0, 1); f.leave('Done', 'between', 1); f.leave('Done', 'reopening', 2);
    f.leave('Active', 'committed', 0); f.leave('Active', 'current', 1);
    f.touch('Other');
    assert.deepEqual(f.chunks(), ['Active/current/0', 'Done/reopening/0']);
    f.store.list(); f.store.detail(f.source.id, 'Done');
    f.age(10 * UPLOAD_EXPIRY_MS); f.touch('Other');
    assert.deepEqual(f.chunks(), ['Active/current/0', 'Done/reopening/0'], 'they could still be committed at any age');
  } finally { f.cleanup(); }
});

test('chunks that must stay cannot keep the sweep from any other chunk', () => {
  const f = fixture();
  try {
    f.start('Kept'); f.start('Done'); f.touch('Done');
    // Dead chunks in the middle of far more live ones than one report examines.
    const live = UPLOAD_SWEEP.chunks * 3, dead = 5;
    f.db.exec('BEGIN');
    for (let i = 0; i < live; i++) f.leave('Kept', `before-${i}`, 1);
    for (let i = 0; i < dead; i++) f.leave('Done', `dead-${i}`, 0);
    for (let i = 0; i < live; i++) f.leave('Kept', `after-${i}`, 1);
    f.db.exec('COMMIT');
    const count = () => f.db.prepare('SELECT count(*) AS n FROM chunks').get()!.n;
    const prune = (position: number) => pruneUploads(f.db, f.source.id, 'Kept', 1, Date.now(), position);
    prune(0); prune(0);
    assert.equal(count(), 2 * live + dead, 'the first window alone never gets there');
    prune(0.45);
    assert.equal(count(), 2 * live);
    // A start near the end wraps to the beginning.
    f.leave('Done', 'last', 0); f.db.prepare('UPDATE chunks SET rowid=0 WHERE upload=?').run('last');
    prune(0.999999);
    assert.equal(count(), 2 * live);
    // Reports pick the place themselves: any one chunk is reached in time.
    f.leave('Done', 'any', 0);
    for (let i = 0; i < 2000 && f.chunks().includes('Done/any/0'); i++) prune(Math.random());
    assert.equal(count(), 2 * live);
  } finally { f.cleanup(); }
});

test('an upload for a plan never created expires once a report after it is old enough', () => {
  const f = fixture();
  try {
    f.start('Before');
    f.stage('Never', 'abandoned'); f.stage('Never', 'abandoned', 1);
    f.age(10 * UPLOAD_EXPIRY_MS);
    // The only old time belongs to a report stored before the chunks: it proves nothing.
    f.start('After');
    assert.equal(f.chunks().length, 2);
    f.age(UPLOAD_EXPIRY_MS - hour); f.touch('After');
    assert.equal(f.chunks().length, 2);
    f.age(2 * hour); f.touch('After');
    assert.deepEqual(f.chunks(), []);
    // A new chunk keeps an old upload whole, and it can still be committed.
    f.stage('Slow', 'slow'); f.touch('After'); f.age(2 * UPLOAD_EXPIRY_MS);
    f.stage('Slow', 'slow', 1); f.touch('After');
    assert.equal(f.chunks().length, 2);
    f.apply('Slow', { op: 'commit', title: 'Slow', upload: 'slow', chunks: 2 });
    assert.equal(f.store.get(f.source.id, 'Slow')!.items.length, 2);
  } finally { f.cleanup(); }
});

test('stage and delegation receipts carry an old revision and are not evidence of age', () => {
  const f = fixture();
  try {
    f.store.installSubagentRuns(); f.store.installDelegationControl(); f.store.bindReads(f.source.id, true);
    f.start('Old');
    f.age(10 * UPLOAD_EXPIRY_MS);
    f.stage('Never', 'fresh');
    f.stage('Old', 'later');
    f.store.declareDelegation({ op: 'delegate', plan: 'Old', oid: 'declare', rev: 1, assign: ['a'] }, f.actor);
    f.stage('Old', 'later', 1);
    assert.deepEqual(f.chunks(), ['Never/fresh/0', 'Old/later/0', 'Old/later/1']);
  } finally { f.cleanup(); }
});

test('the work of one report is bounded, whatever the history', t => {
  const f = fixture();
  try {
    f.start('Long'); f.stage('Never', 'u'); f.touch('Long'); f.age(2 * UPLOAD_EXPIRY_MS);
    const receipt = f.db.prepare('INSERT INTO receipts VALUES(?,?,?,?,?)');
    f.db.exec('BEGIN');
    for (let i = 0; i < UPLOAD_SWEEP.staged; i++) receipt.run(f.source.id, 'Endless', `stage-${i}`, 'h', JSON.stringify({ plan: 'Endless', rev: 0, structuralRev: 0, staged: 0 }));
    f.leave('Endless', 'u', 0); f.leave('Long', 'current', 2);
    f.db.exec('COMMIT');
    const statements: string[] = [], prepare = f.db.prepare.bind(f.db);
    t.mock.method(f.db, 'prepare', (sql: string) => { statements.push(sql); return prepare(sql); });
    pruneUploads(f.db, f.source.id, 'Long', 2, Date.now(), 0);
    t.mock.restoreAll();
    assert.deepEqual(f.chunks(), ['Endless/u/0', 'Long/current/0']);
    assert(statements.some(sql => sql.includes('contributions')));
    for (const sql of new Set(statements)) {
      const steps = f.db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all().map(r => String(r.detail));
      // r and the unnamed subquery are the LIMITed windows; every stored table is searched by key.
      for (const step of steps.filter(value => value.startsWith('SCAN'))) assert.match(step, /^SCAN (r|\(subquery-\d+\)|CONSTANT ROW)$/, `${sql}\n${steps.join('\n')}`);
      for (const step of steps.filter(value => / receipts /.test(value))) assert.match(step, /USING COVERING INDEX \S+ \(source=\? AND plan=\?\)|USING INTEGER PRIMARY KEY \(rowid>\?\)/);
      if (/FROM receipts/.test(sql)) assert.match(sql, /LIMIT \?\)/);
    }
    // One more stage receipt than the bound: no answer, so the upload stays however old.
    receipt.run(f.source.id, 'Endless', 'stage-more', 'h', '{"rev":0,"structuralRev":0,"staged":0}');
    f.touch('Long'); f.age(2 * UPLOAD_EXPIRY_MS);
    pruneUploads(f.db, f.source.id, 'Long', 3, Date.now(), 0);
    assert.deepEqual(f.chunks(), ['Endless/u/0']);
    f.db.prepare("DELETE FROM receipts WHERE plan='Endless' AND oid='stage-0'").run();
    pruneUploads(f.db, f.source.id, 'Long', 3, Date.now(), 0);
    assert.deepEqual(f.chunks(), [], 'at the bound it can be dated');
  } finally { f.cleanup(); }
});
