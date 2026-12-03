import assert from 'node:assert/strict';
import { test } from 'node:test';
import { productionFixture } from '../fixtures/production.ts';

test('scope counts preserve skipped, shrinking and missing revisions', () => {
  const f = productionFixture(), { store, actor } = f, source = f.source.id, plan = 'closed';
  try {
    const task = (id: string, status: string) => ({ id, title: id, kind: 'task', status });
    store.apply({ op: 'start', plan, rev: 0, oid: 'start', title: 'Review', items: [task('a','blocked'),task('b','skipped')] }, actor);
    store.apply({ op: 'revise', plan, rev: 1, oid: 'grow', items: [task('a','working'),task('b','done')] }, actor);
    store.apply({ op: 'revise', plan, rev: 2, oid: 'shrink', items: [task('a','working')] }, actor);
    store.apply({ op: 'finish', plan, rev: 3, oid: 'finish', outcome: 'cancelled' }, actor);
    for (let rev = 1; rev <= 4; rev++) store.db.prepare("UPDATE revisions SET snapshot=json_set(snapshot,'$.reportedAt',?) WHERE source=? AND plan=? AND revision=?")
      .run(new Date(rev * 60000).toISOString(), source, plan, rev);
    const history = () => store.history(source, plan, 0, 4, true, 0).data.map(r => [r.revision,r.counts?.total,r.counts?.done]);
    assert.deepEqual(history(), [[1,1,0],[2,2,1],[3,1,0],[4,1,0]]);
    store.db.prepare('DELETE FROM contributions WHERE source=? AND plan=? AND revision=2').run(source, plan);
    store.db.prepare('DELETE FROM revisions WHERE source=? AND plan=? AND revision=2').run(source, plan);
    assert.deepEqual(history(), [[1,1,0],[3,1,0],[4,1,0]]);
  } finally { f.cleanup(); }
});

test('history separates scope growth and completions, then reflects reopened tasks', () => {
  const f = productionFixture(), plan = 'example', source = f.source.id;
  try {
    const items = (count: number, done: number) => [
      { id: 'work', title: 'Work', kind: 'group' },
      { id: 'optional', title: 'Optional', kind: 'task', status: 'skipped' },
      ...Array.from({ length: count }, (_, i) => ({ id: 'task-' + i, title: 'Task ' + i, kind: 'task', status: i < done ? 'done' : 'pending' })),
    ];
    f.store.apply({ op: 'start', plan, rev: 0, oid: 'start', title: 'Delivery', items: items(8, 6) }, f.actor);
    f.store.apply({ op: 'revise', plan, rev: 1, oid: 'grow', items: items(14, 8) }, f.actor);
    f.store.apply({ op: 'change', plan, rev: 2, oid: 'reopen', changes: [{ id: 'task-0', status: 'working' }] }, f.actor);
    const rows = f.store.history(source, plan, 0, 3, true, 0).data;
    assert.deepEqual(rows.map(r => [r.counts?.done, r.counts?.total, r.counts?.skipped]), [[6, 8, 1], [8, 14, 1], [7, 14, 1]]);
    assert.deepEqual(rows.at(-1)?.counts, f.store.detail(source, plan).plan.counts);
  } finally { f.cleanup(); }
});
