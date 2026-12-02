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
