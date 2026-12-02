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

test('a removed task or intervening group ends a lifetime even when the task ID is reused', () => {
  for (const asGroup of [false, true]) {
    const f = productionFixture();
    try {
      const plan = 'lifetimes', source = f.source.id;
      const task = { id: 'a', kind: 'task' as const, title: 'First task', status: 'blocked' as const };
      const other = { id: 'b', kind: 'task' as const, title: 'Other task' };
      f.store.apply({ op: 'start', plan, rev: 0, oid: 'start', title: 'Review', items: [task, other] }, f.actor);
      f.store.apply({ op: 'revise', plan, rev: 1, oid: 'remove', items: asGroup ? [{ id: 'a', kind: 'group', title: 'Group' }, other] : [other] }, f.actor);
      assert.throws(() => f.store.taskReportHistory(source, plan, 'a', 2), { code: 'not-found' });
      f.store.apply({ op: 'revise', plan, rev: 2, oid: 'reuse', items: [{ ...task, title: 'Replacement', status: 'pending' }, other] }, f.actor);
      const history = f.store.taskReportHistory(source, plan, 'a', 3);
      assert.deepEqual(history.rows.map(row => [row.revision, row.added, row.before, row.status]), [[3, true, null, 'pending']]);
      assert.equal(history.complete, true);
      assert.equal(history.nextCursor, null);
    } finally { f.cleanup(); }
  }
});

test('large adjacent snapshots page within the byte budget and retain missing attribution', () => {
  const f = productionFixture();
  try {
    const plan = 'large', source = f.source.id;
    f.store.apply({ op: 'start', plan, rev: 0, oid: 'start', title: 'Review', items: [{ id: 'x', kind: 'task', title: 'Fix' }] }, f.actor);
    for (let rev = 1; rev < 5; rev++) {
      f.store.apply({ op: 'change', plan, rev, oid: 'change-' + rev, changes: [{ id: 'x', status: rev === 4 ? 'working' : 'blocked' }] }, f.actor);
    }
    // An individually readable snapshot may not fit alongside its neighbour in one request.
    f.store.db.prepare("UPDATE revisions SET snapshot=json_set(snapshot,'$.padding',?) WHERE plan=?").run('x'.repeat(5 * 1024 * 1024), plan);
    const badBlocker = JSON.stringify({ reason: 'Invalid annotation', reportedRevision: 4, validAtRevision: 4,
      reportedAt: new Date(0).toISOString(), reporterSessionId: f.actor.sessionId, attributedSessionId: f.actor.sessionId, mode: 'direct' });
    f.store.db.prepare("UPDATE revisions SET snapshot=json_set(snapshot,'$.items[0].blocker',?) WHERE plan=? AND revision=4").run(badBlocker, plan);
    f.store.db.prepare('DELETE FROM contributions WHERE plan=? AND revision=3').run(plan);
    let cursor: string | undefined;
    const seen: number[] = [], req = { storeId: '', binding: { sourceId: source, verified: true }, source, plan, through: 5, cleanupRev: 0 };
    f.store.bindReads(source, true);
    for (let from = 5; from >= 1; from--) {
      let result = f.store.taskReportHistory(source, plan, 'x', 5, cursor);
      req.storeId = result.storeId;
      if ('resume' in result && result.resume) {
        assert.equal(parseTaskHistory(JSON.stringify(result), req, 'x', from).resume, result.resume);
        result = f.store.taskReportHistory(source, plan, 'x', 5, result.resume);
      }
      const page = parseTaskHistory(JSON.stringify(result), req, 'x', from);
      assert.equal(page.resume, undefined);
      seen.push(...page.rows.map(row => row.revision));
      if (from === 5) assert.deepEqual([page.rows[0].before, page.rows[0].status], ['blocked', 'working']);
      if (from === 4) assert.equal(page.rows[0].reason, undefined, 'a string containing JSON is not a blocker annotation');
      if (from === 3) { assert.equal(page.missingAttribution, true); assert.deepEqual(page.rows, []); }
      if (page.complete) break;
      assert.ok(page.nextCursor);
      cursor = page.nextCursor;
    }
    assert.deepEqual(seen, [5, 4, 2, 1]);
  } finally { f.cleanup(); }
});
