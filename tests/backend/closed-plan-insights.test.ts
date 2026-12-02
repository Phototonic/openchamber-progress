import assert from 'node:assert/strict';
import { test } from 'node:test';
import { productionFixture } from '../fixtures/production.ts';
import { parsePlanInsights } from '../../ui/shared/adapter.ts';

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
    const request = { source, plan, through: 4, storeId: full.storeId, binding: full.sourceBinding, cleanupRev: 0 };
    assert.equal(parsePlanInsights(JSON.stringify(full), request).spanMs, 180000);
    for (const patch of [{ protocolVersion: 1 }, { schemaVersion: 1 }, { spanMs: 0 }, { storeId: 'other' }]) {
      assert.throws(() => parsePlanInsights(JSON.stringify({ ...full, ...patch }), request));
    }
    store.db.prepare('DELETE FROM contributions WHERE source=? AND plan=? AND revision=2').run(source, plan);
    store.db.prepare('DELETE FROM revisions WHERE source=? AND plan=? AND revision=2').run(source, plan);
    const partial = store.closedPlanInsights(source, plan, 4);
    assert.deepEqual([partial.spanMs,partial.blockedMs,partial.oldest], [null,0,3]);
  } finally { f.cleanup(); }
});

test('a user cancellation ends the plan without extending its reported or blocked time', () => {
  const f = productionFixture(), { store, actor } = f, source = f.source.id, plan = 'cancelled';
  try {
    store.bindReads(source, true);
    store.apply({ op: 'start', plan, rev: 0, oid: 'start', title: 'Review',
      items: [{ id: 'x', title: 'Review', kind: 'task', status: 'blocked' }] }, actor);
    store.apply({ op: 'change', plan, rev: 1, oid: 'wait', changes: [{ id: 'x', status: 'blocked' }] }, actor);
    const { storeId, sourceBinding: binding } = store.list();
    store.cancelPlan({ source, storeId, binding, plan, rev: 2, cleanupRev: 0, oid: 'cancel', confirmed: true });
    const time = store.db.prepare("UPDATE revisions SET snapshot=json_set(snapshot,'$.reportedAt',?) WHERE plan=? AND revision=?");
    for (const [idx, minute] of [1, 2, 12].entries()) time.run(new Date(minute * 60000).toISOString(), plan, idx + 1);
    const measured = store.closedPlanInsights(source, plan, 3);
    assert.deepEqual([measured.spanMs, measured.blockedMs, measured.oldest], [60000, 60000, 1]);
    time.run(new Date(Date.now() + 86400000).toISOString(), plan, 3);
    const future = store.closedPlanInsights(source, plan, 3);
    assert.deepEqual([future.spanMs, future.blockedMs, future.oldest], [null, null, null]);
  } finally { f.cleanup(); }
});

test('only the latest 128 retained revisions contribute to the blocked figure', () => {
  const f = productionFixture(), { store, actor } = f, source = f.source.id, plan = 'long';
  try {
    store.apply({ op: 'start', plan, rev: 0, oid: 'start', title: 'Review',
      items: [{ id: 'x', kind: 'task', title: 'Work', status: 'blocked' }] }, actor);
    for (let r = 1; r < 129; r++) {
      store.apply({ op: 'change', plan, rev: r, oid: 'update-' + r, changes: [{ id: 'x', status: 'working' }] }, actor);
    }
    store.apply({ op: 'finish', plan, rev: 129, oid: 'finish', outcome: 'cancelled' }, actor);
    const time = store.db.prepare("UPDATE revisions SET snapshot=json_set(snapshot,'$.reportedAt',?) WHERE plan=? AND revision=?");
    for (let r = 1; r <= 130; r++) time.run(new Date(r * 60000).toISOString(), plan, r);
    const projection = store.closedPlanInsights(source, plan, 130);
    assert.deepEqual([projection.oldest, projection.blockedMs, projection.spanMs], [3, 0, null]);
    const request = { source, plan, through: 130, storeId: projection.storeId, binding: projection.sourceBinding, cleanupRev: 0 };
    assert.throws(() => parsePlanInsights(JSON.stringify({ ...projection, oldest: 2 }), request));
  } finally { f.cleanup(); }
});
