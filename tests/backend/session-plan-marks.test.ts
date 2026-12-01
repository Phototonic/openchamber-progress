import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { channel } from 'node:diagnostics_channel';
import test from 'node:test';
import { projectSessionPlanMarks } from '../../service/session-plan-marks.ts';
import { SESSION_PLAN_MARK_LIMITS as LIMITS, type SessionPlanMarksSnapshot } from '../../service/session-plan-marks-contract.ts';
import type { BlockerItemInput } from '../../shared/progress.ts';
import { Store } from '../../shared/store.ts';
import { searchFixture } from '../fixtures/plan-task-search.ts';
import { MARK_OVER_CAP, MARK_READ_LIMIT_CASES, MARK_SNAPSHOTS, MARK_TIME, MARK_WINNERS } from '../fixtures/session-plan-marks.ts';

const done = { id: 'done', title: 'Done', kind: 'task', status: 'done' } as const;
const pending = { id: 'first', title: 'First', kind: 'task', status: 'pending' } as const;
const blocked = { ...pending, status: 'blocked' } as const;
const decision = { ...blocked, blocker: { category: 'decision' } } as const;
const items = (first: BlockerItemInput): BlockerItemInput[] => [
  { id: 'group', title: 'Group', kind: 'group', status: 'blocked' },
  done, first, { ...first, id: 'second' }, { ...pending, id: 'skipped', status: 'skipped' },
];

function fixture() {
  const f = searchFixture(false), owner = { ...f.actor, sessionId: 'owner-alpha' };
  function start(plan: string, entries: BlockerItemInput[], actor = owner) {
    return f.apply(plan, { op: 'start', title: 'Example plan', items: entries }, actor);
  }
  function read(now = MARK_TIME, store = f.store) { return projectSessionPlanMarks(store, 1, now); }
  function expect(expected: SessionPlanMarksSnapshot, now = MARK_TIME) {
    assert.deepEqual(read(now), { ...expected, scope: expected.scope && { ...expected.scope, storeId: f.storeId } });
  }
  return { ...f, owner, start, read, expect };
}

test('owners get one urgent winner, with seven-day quiet expiry and a new report restoring eligibility', t => {
  t.mock.timers.enable({ apis: ['Date'], now: MARK_WINNERS.decision.reportedAtMs });
  const f = fixture(); t.after(f.cleanup);
  f.start(MARK_WINNERS.decision.planId, items(decision));
  t.mock.timers.setTime(MARK_WINNERS.blocked.reportedAtMs);
  f.start(MARK_WINNERS.blocked.planId, items(blocked));
  t.mock.timers.setTime(MARK_TIME);
  f.start(MARK_WINNERS.ordinary.planId, items(pending));
  f.expect(MARK_SNAPSHOTS.initial);
  f.expect(MARK_SNAPSHOTS.decisionIneligible, MARK_TIME + 1);
  t.mock.timers.setTime(MARK_TIME + 1);
  f.apply(MARK_WINNERS.decision.planId, { op: 'change', changes: [{ id: decision.id, status: 'blocked', blocker: decision.blocker }] }, f.owner);
  f.expect(MARK_SNAPSHOTS.recentReport, MARK_TIME + 1);
});

test('close, explicit reopen, archive, restore and delete change the current desired set', t => {
  t.mock.timers.enable({ apis: ['Date'], now: MARK_WINNERS.blocked.reportedAtMs });
  const f = fixture(); t.after(f.cleanup);
  const { planId: plan } = MARK_WINNERS.blocked;
  f.start(plan, items(blocked));
  f.expect(MARK_SNAPSHOTS.decisionIneligible);
  f.apply(plan, { op: 'finish', outcome: 'cancelled' }, f.owner);
  f.expect(MARK_SNAPSHOTS.allIneligible);
  f.apply(plan, { op: 'revise', reopen: true, title: 'Reopened plan' }, f.owner);
  f.expect(MARK_SNAPSHOTS.decisionIneligible);
  const request = { storeId: f.storeId, source: f.alpha.id, plan, rev: 3, active: true as const };
  f.store.cleanup('archive', { ...request, cleanupRev: 0, oid: 'archive' });
  f.expect(MARK_SNAPSHOTS.allIneligible);
  const { active: _, ...restore } = request;
  f.store.cleanup('restore', { ...restore, cleanupRev: 1, oid: 'restore' });
  f.expect(MARK_SNAPSHOTS.decisionIneligible);
  f.store.cleanup('delete', { ...request, cleanupRev: 2, oid: 'delete', confirmed: true });
  f.expect(MARK_SNAPSHOTS.allIneligible);
});

test('foreign session collisions and unverified owners cannot win; linked reports never target the contributor', t => {
  t.mock.timers.enable({ apis: ['Date'], now: MARK_TIME });
  const f = fixture(); t.after(f.cleanup);
  f.start(MARK_WINNERS.ordinary.planId, items(pending));
  const foreign = { ...f.source, id: 'source-foreign', configRoot: '/fixture/foreign/config', dataRoot: '/fixture/foreign/data' };
  f.store.registerSource(foreign);
  f.start(MARK_WINNERS.ordinary.planId, items(decision), { ...f.owner, sourceId: foreign.id });
  f.start('unverified-owner-plan', items(decision), { ...f.owner, sessionId: 'unverified-owner', verifiedSource: false });
  const child = { ...f.owner, sessionId: 'child', parentId: f.owner.sessionId, ancestry: [f.owner.sessionId] };
  f.apply(MARK_WINNERS.ordinary.planId, { op: 'link', child: child.sessionId, assign: ['first'] }, f.owner, child);
  f.apply(MARK_WINNERS.ordinary.planId, { op: 'change', changes: [{ id: decision.id, status: 'blocked', blocker: decision.blocker }] }, child);
  f.expect(MARK_SNAPSHOTS.decisionAndBlockedIneligible);
  f.store.bindReads(f.alpha.id, false);
  f.expect(MARK_SNAPSHOTS.noBinding);
  assert.deepEqual(projectSessionPlanMarks(undefined, 1), MARK_SNAPSHOTS.noBinding);
});

test('equal urgency ranks by stored report time, then stable IDs, and urgent owners displace at the target cap', t => {
  t.mock.timers.enable({ apis: ['Date'], now: MARK_TIME });
  const f = fixture(); t.after(f.cleanup);
  const urgent = MARK_OVER_CAP.at(-1)!;
  for (const mark of MARK_OVER_CAP.slice(0, -1))
    f.start(`${mark.planId}-${mark.target.sessionId}`, items(pending), { ...f.owner, sessionId: mark.target.sessionId });
  f.start('aaa-old-first', items(pending), { ...f.owner, sessionId: MARK_OVER_CAP[0].target.sessionId });
  assert.equal(f.read().marks[0].planId, 'aaa-old-first');
  t.mock.timers.setTime(MARK_TIME + 1);
  f.start('zzz-newest', items(pending), { ...f.owner, sessionId: MARK_OVER_CAP[0].target.sessionId });
  f.start(urgent.planId, items(decision), { ...f.owner, sessionId: urgent.target.sessionId });
  const marks = f.read(MARK_TIME + 1).marks;
  assert.equal(marks.length, LIMITS.targets);
  assert.equal(marks[0].target.sessionId, urgent.target.sessionId);
  assert.equal(marks[1].planId, 'zzz-newest');
  assert.equal(marks.at(-1)!.target.sessionId, MARK_OVER_CAP.at(-3)!.target.sessionId);
});

test('an independent process commit is visible on the existing read-only Store connection', t => {
  const f = fixture();
  let reader: Store | undefined;
  t.after(() => { try { reader?.close(); } finally { f.cleanup(); } });
  const { planId } = MARK_WINNERS.ordinary;
  f.start(planId, items(pending));
  reader = new Store(f.store.file, { readOnly: true });
  reader.bindReads(f.alpha.id, true);
  assert.equal(f.read(Date.now(), reader).marks[0].state, 'in-progress');
  const child = spawnSync(process.execPath, ['--experimental-strip-types', '--input-type=module', '--eval', `
    import { Store } from ${JSON.stringify(new URL('../../shared/store.ts', import.meta.url).href)};
    const [file, owner, plan] = process.argv.slice(1);
    const store = new Store(file);
    try {
      store.apply({ op: 'change', plan, rev: 1, oid: 'external-report', changes: [
        { id: 'first', status: 'blocked', blocker: { category: 'review' } },
      ] }, JSON.parse(owner));
    } finally { store.close(); }
  `, f.store.file, JSON.stringify(f.owner), planId], { encoding: 'utf8', timeout: 10_000 });
  assert.ifError(child.error);
  assert.equal(child.status, 0, child.stderr);
  assert.equal(f.read(Date.now(), reader).marks[0].state, 'needs-you');
});

test('quiet and closed history does not consume candidate slots; overflow discloses uncertainty without provisional winners', t => {
  t.mock.timers.enable({ apis: ['Date'], now: MARK_TIME - LIMITS.quietMs });
  const f = fixture(); t.after(f.cleanup);
  const observed: unknown[] = [];
  const diagnostics = channel('agent-progress.session-plan-marks.coverage');
  const listener = (value: unknown) => observed.push(value);
  diagnostics.subscribe(listener); t.after(() => diagnostics.unsubscribe(listener));
  f.start('A-quiet', []);
  const quiet = f.store.get(f.alpha.id, 'A-quiet')!;
  t.mock.timers.setTime(MARK_TIME);
  f.start('B-closed', [done]); f.apply('B-closed', { op: 'finish', outcome: 'finished' }, f.owner);
  f.start(MARK_WINNERS.ordinary.planId, items(pending));
  // Bulk synthetic volume only: copy a real committed current snapshot's shape
  // in one transaction. Deliberately no synthetic history or session identity.
  const put = f.store.db.prepare('INSERT INTO plans VALUES(?,?,1,?)');
  f.store.db.exec('BEGIN IMMEDIATE');
  for (let n = 1; n < MARK_READ_LIMIT_CASES.slots.firstExcluded; n++) {
    const id = `A-quiet-${n}`;
    put.run(f.alpha.id, id, JSON.stringify({ ...quiet, id }));
  }
  for (let n = 1; n < MARK_READ_LIMIT_CASES.slots.withinBudget; n++) {
    const id = `Z-eligible-${n}`;
    put.run(f.alpha.id, id, JSON.stringify({ ...quiet, id, reportedAt: new Date(MARK_TIME).toISOString() }));
  }
  f.store.db.exec('COMMIT');
  assert.equal(f.read().marks.length, 1);
  assert.deepEqual(observed, []);
  f.start('Z-overflow', items(decision));
  f.expect(MARK_READ_LIMIT_CASES.overflowExpected);
  assert.deepEqual(observed, [{ reason: 'plan-slots' }]);
});

test('UTF-8 byte admission keeps a complete unrelated cohort and suppresses the oversized owner', t => {
  t.mock.timers.enable({ apis: ['Date'], now: MARK_TIME });
  const f = fixture(); t.after(f.cleanup);
  f.start('A-ordinary', items(pending));
  f.start('B-oversized', items(decision));
  f.start('plan-complete-cohort', items(blocked), { ...f.owner, sessionId: 'owner-complete' });
  // Fault-only size pressure: retain real stored identity/items and inject an
  // unused field whose UTF-8 size exceeds the whole budget, not its JS length.
  f.store.db.prepare("UPDATE plans SET snapshot=json_set(snapshot,'$.padding',?) WHERE source=? AND id=?")
    .run('é'.repeat(Math.ceil(MARK_READ_LIMIT_CASES.bytes.firstExcluded / 2)), f.alpha.id, 'B-oversized');
  const observed: unknown[] = [];
  const diagnostics = channel('agent-progress.session-plan-marks.coverage');
  const listener = (value: unknown) => observed.push(value);
  diagnostics.subscribe(listener); t.after(() => diagnostics.unsubscribe(listener));
  f.expect(MARK_READ_LIMIT_CASES.expected);
  assert.deepEqual(observed, [{ reason: 'snapshot-bytes' }]);
});
