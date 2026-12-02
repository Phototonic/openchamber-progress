import assert from 'node:assert/strict';
import { test } from 'node:test';
import { productionFixture } from '../fixtures/production.ts';

test('closed-plan historical observations distinguish absent revisions from zero time or zero scope', () => {
  const f = productionFixture(), { store, actor } = f, source = f.source.id, plan = 'closed';
  try {
    const task = (id: string, status: string) => ({ id, title: id, kind: 'task', status });
    store.apply({ op: 'start', plan, rev: 0, oid: 'start', title: 'Review', items: [task('a','blocked'),task('b','skipped')] }, actor);
    store.apply({ op: 'revise', plan, rev: 1, oid: 'grow', items: [task('a','working'),task('b','done')] }, actor);
    store.apply({ op: 'revise', plan, rev: 2, oid: 'shrink', items: [task('a','working')] }, actor);
    store.apply({ op: 'finish', plan, rev: 3, oid: 'finish', outcome: 'cancelled' }, actor);
    for (let rev = 1; rev <= 4; rev++) store.db.prepare("UPDATE revisions SET snapshot=json_set(snapshot,'$.reportedAt',?) WHERE source=? AND plan=? AND revision=?")
      .run(new Date(rev * 60000).toISOString(), source, plan, rev);
    const full = store.closedPlanInsights(source, plan, 4);
    assert.deepEqual([full.spanMs,full.blockedMs,full.oldest], [180000,60000,1]);
    store.db.prepare('DELETE FROM contributions WHERE source=? AND plan=? AND revision=2').run(source, plan);
    store.db.prepare('DELETE FROM revisions WHERE source=? AND plan=? AND revision=2').run(source, plan);
    const partial = store.closedPlanInsights(source, plan, 4);
    assert.deepEqual([partial.spanMs,partial.blockedMs,partial.oldest], [null,0,3]);
  } finally { f.cleanup(); }
});
