import assert from 'node:assert/strict';
import { test } from 'node:test';
import { productionFixture } from '../fixtures/production.ts';
import { parseTaskHistory } from '../../ui/shared/adapter.ts';

test('older pages prove the boundary transition, preserve reporter roles, and stop at a lost snapshot', () => {
  const f = productionFixture(), { store, actor, child } = f, source = f.source.id, plan = 'retro';
  try {
    store.bindReads(source, true);
    store.apply({ op: 'start', plan, rev: 0, oid: 'start', title: 'Review', items: [{ id: 'x', kind: 'task', title: 'Fix' }] }, actor);
    store.apply({ op: 'link', plan, rev: 1, oid: 'assign', child: child.sessionId, assign: ['x'] }, actor, undefined, child);
    for (let rev = 2; rev < 24; rev++) {
      const relay = rev === 4;
      store.apply({ op: 'change', plan, rev, oid: 'change-' + rev, ...(relay ? { attributed: child.sessionId } : {}),
        changes: [{ id: 'x', status: relay ? 'blocked' : rev === 5 ? 'done' : 'working', ...(relay ? { blocker: { reason: 'Awaiting review' } } : {}) }] }, relay ? actor : child, undefined, relay ? child : undefined);
    }
    const head = store.taskReportHistory(source, plan, 'x', 24);
    assert.equal(head.oldest, 5);
    const edge = head.rows.at(-1)!;
    assert.deepEqual([edge.before, edge.status, edge.reason, edge.report?.mode], ['working','blocked','Awaiting review','parent-relay']);
    assert.equal(head.rows.find(r => r.revision === 7)?.before, 'done');
    assert.ok(head.nextCursor);
    const earlier = store.taskReportHistory(source, plan, 'x', 24, head.nextCursor);
    assert.equal(earlier.complete, true);
    assert.equal(earlier.rows[0].report?.mode, 'direct');
    const req = { storeId: head.storeId, binding: head.sourceBinding, source, plan, through: 24, cleanupRev: 0 };
    assert.equal(parseTaskHistory(JSON.stringify(earlier), req, 'x', 4).oldest, 1);
    assert.throws(() => store.taskReportHistory(source, plan, 'x', 24, '3.' + head.nextCursor!.split('.')[1]), { code: 'conflict' });
    store.db.prepare('DELETE FROM contributions WHERE source=? AND plan=? AND revision=3').run(source, plan);
    store.db.prepare('DELETE FROM revisions WHERE source=? AND plan=? AND revision=3').run(source, plan);
    const partial = store.taskReportHistory(source, plan, 'x', 24, head.nextCursor);
    assert.equal(partial.oldest, 4); assert.equal(partial.complete, false); assert.equal(partial.nextCursor, null);
  } finally { f.cleanup(); }
});
