import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import { today } from '../../service/today.ts';
import { createProgressServer } from '../../service/server.ts';
import { parseToday, supportsToday, TODAY_LIMITS, TODAY_ROUTE, validTodayRange, type TodayWindow } from '../../shared/today.ts';
import { tasks, todayFixture } from '../fixtures/today.ts';

const DAY = ['2026-05-12T04:00:00.000Z', '2026-05-13T04:00:00.000Z'] as const;
const BEFORE = ['2026-05-11T04:00:00.000Z', '2026-05-12T04:00:00.000Z'] as const;
/** A time on 12 May, inside DAY from 04:00 on. */
const at = (time: string, day = 12) => `2026-05-${String(day).padStart(2, '0')}T${time}:00.000Z`;
const rows = (w: TodayWindow) => w.plans.map(p => [p.plan, p.finished.map(t => `${t.id}@${t.at?.slice(8, 16) ?? '?'}${t.now === 'done' ? '' : ` ${t.now}`}`), p.closed?.at.slice(8, 16) ?? null]);

test('a day holds exactly the tasks recorded as done between its two instants', () => {
  const f = todayFixture();
  try {
    f.start(at('10:00', 10), 'P-a', 'Alpha', tasks(5));
    f.change(at('03:59'), 'P-a', { T1: 'done' });
    f.change(at('04:00'), 'P-a', { T2: 'done' });
    f.change(at('09:30'), 'P-a', { T3: 'working' });
    f.change(at('10:00'), 'P-a', { T3: 'done' });
    f.change(at('04:00', 13), 'P-a', { T4: 'done' });
    f.start(at('08:00', 10), 'P-old', 'Untouched', tasks(2, 'done'));
    // Tasks a plan starts with as done were recorded as done then.
    f.start(at('11:00'), 'P-new', 'Imported', [...tasks(1, 'done'), { id: 'G', title: 'Group', kind: 'group', status: 'done' }]);
    const w = f.read(...DAY);
    assert.deepEqual(rows(w), [['P-a', ['T3@12T10:00', 'T2@12T04:00'], null], ['P-new', ['T1@12T11:00'], null]]);
    assert.deepEqual(rows(f.read(...BEFORE)), [['P-a', ['T1@12T03:59'], null]]);
    assert.deepEqual([w.coverage.complete, w.nextCursor, w.otherSources], [true, null, false]);
    assert.equal(w.plans[0].finishedCount, 2);
    assert.deepEqual([w.plans[0].title, w.plans[0].directory, w.plans[0].sessionId], ['Alpha', '/fixture/Alpha', 'M']);
  } finally { f.cleanup(); }
});

test('finished twice counts once at the last finish, and reopened, skipped or removed work is named but not counted', () => {
  const f = todayFixture();
  try {
    f.start(at('10:00', 10), 'P', 'Plan', tasks(6));
    f.change(at('11:00', 10), 'P', { T5: 'done' });
    for (const [time, state] of [['05:00', 'done'], ['06:00', 'working'], ['07:00', 'done'], ['08:00', 'done']]) f.change(at(time), 'P', { T1: state });
    f.change(at('09:00'), 'P', { T2: 'done', T3: 'done', T4: 'done' });
    f.change(at('10:00'), 'P', { T2: 'pending' });
    f.change(at('11:00'), 'P', { T3: 'skipped' });
    // Done before the day, reopened and finished again inside it.
    f.change(at('12:00'), 'P', { T5: 'working' });
    f.change(at('13:00'), 'P', { T5: 'done' });
    f.report(at('14:00'), 'P', { op: 'revise', items: tasks(6).filter(t => t.id !== 'T4') });
    const [p] = f.read(...DAY).plans;
    assert.deepEqual(rows({ plans: [p] } as TodayWindow)[0][1], ['T5@12T13:00', 'T2@12T09:00 open', 'T3@12T09:00 skipped', 'T4@12T09:00 removed', 'T1@12T07:00']);
    assert.equal(p.finishedCount, 2);
    // Reopened on a later day: yesterday says so as well.
    f.change(at('05:00', 13), 'P', { T1: 'working' });
    assert.equal(f.read(...DAY).plans[0].finished.find(t => t.id === 'T1')!.now, 'open');
  } finally { f.cleanup(); }
});

test('the reports after a day are looked at only up to a limit, and the plan says so', () => {
  const f = todayFixture(), db = f.store.db;
  try {
    f.start(at('10:00', 10), 'P', 'Plan', tasks(3));
    f.change(at('05:00'), 'P', { T1: 'done' });
    f.change(at('05:00', 13), 'P', { T2: 'done' });
    // The last report again and again, as a plan that is worked on for months has them.
    const repeat = (from: number, to: number) => {
      const count = `WITH RECURSIVE n(r) AS (SELECT ${from} UNION ALL SELECT r+1 FROM n WHERE r<${to})`;
      db.exec(`INSERT INTO revisions ${count} SELECT source,plan,n.r,json_set(snapshot,'$.revision',n.r),actor FROM revisions,n WHERE revision=3`);
      db.exec(`INSERT INTO contributions ${count} SELECT source,plan,n.r,json_set(payload,'$.revision',n.r) FROM contributions,n WHERE revision=3`);
      db.exec(`UPDATE plans SET revision=${to},snapshot=json_set(snapshot,'$.revision',${to})`);
    };
    const day = () => { const w = f.read(...DAY); return [rows(w), w.coverage.complete, w.coverage.reasons]; };
    repeat(4, TODAY_LIMITS.later);
    assert.deepEqual(day(), [[['P', ['T1@12T05:00'], null]], true, []]);
    repeat(TODAY_LIMITS.later + 1, TODAY_LIMITS.later + 10);
    assert.deepEqual(day(), [[['P', ['T1@12T05:00'], null]], false, ['revision-bound']]);
  } finally { f.cleanup(); }
});

test('a task finished again on a later day belongs to that day alone', () => {
  const f = todayFixture(), AFTER = [at('04:00', 13), at('04:00', 14)] as const;
  try {
    f.start(at('10:00', 10), 'P', 'Plan', tasks(4));
    f.change(at('05:00'), 'P', { T1: 'done', T2: 'done', T3: 'done' });
    f.change(at('05:00', 13), 'P', { T1: 'working', T3: 'pending' });
    f.change(at('06:00', 13), 'P', { T1: 'done' });
    f.change(at('07:00', 13), 'P', { T4: 'done' });
    const [day, after] = [f.read(...DAY), f.read(...AFTER)];
    assert.deepEqual(rows(day)[0]![1], ['T2@12T05:00', 'T3@12T05:00 open']);
    assert.deepEqual([day.plans[0]!.finishedCount, day.plans[0]!.partial], [1, false]);
    assert.deepEqual(rows(after)[0]![1], ['T4@13T07:00', 'T1@13T06:00']);
    // Reopened on the day itself, or open again after the later finish: the later day has it all the same.
    f.start(at('10:00', 10), 'Q', 'Other', tasks(3));
    f.change(at('05:00'), 'Q', { T1: 'done', T2: 'done' });
    f.change(at('06:00'), 'Q', { T1: 'working' });
    f.change(at('05:00', 13), 'Q', { T1: 'done', T2: 'pending' });
    f.change(at('06:00', 13), 'Q', { T2: 'done' });
    f.change(at('07:00', 13), 'Q', { T2: 'working' });
    assert.deepEqual(rows(f.read(...DAY))[1], ['Q', [], null], 'it is here for the work under way');
    assert.deepEqual(rows(f.read(...AFTER))[1]![1], ['T2@13T06:00 open', 'T1@13T05:00']);
    // A restructuring names no task: it can reopen one as well.
    f.report(at('08:00', 13), 'P', { op: 'revise', items: tasks(4).map(t => ({ ...t, status: t.id === 'T2' ? 'working' : 'done' })) });
    f.change(at('09:00', 13), 'P', { T2: 'done' });
    assert.deepEqual(rows(f.read(...DAY)), [['Q', [], null]]);
  } finally { f.cleanup(); }
});

test('a plan that closed in the day is named, also one the person cancelled, and not once it was reopened', () => {
  const f = todayFixture();
  try {
    for (const plan of ['P-done', 'P-reopened', 'P-cancelled', 'P-earlier']) f.start(at('10:00', 10), plan, plan, tasks(1));
    f.report(at('05:00'), 'P-done', { op: 'finish', outcome: 'finished', changes: [{ id: 'T1', status: 'done' }] });
    f.report(at('05:00'), 'P-reopened', { op: 'finish', outcome: 'finished', changes: [{ id: 'T1', status: 'done' }] });
    f.report(at('06:00'), 'P-reopened', { op: 'revise', title: 'P-reopened', reopen: true });
    f.cancel(at('07:00'), 'P-cancelled');
    f.report(at('07:00', 11), 'P-earlier', { op: 'finish', outcome: 'failed' });
    const w = f.read(...DAY);
    assert.deepEqual(rows(w), [['P-cancelled', [], '12T07:00'], ['P-done', ['T1@12T05:00'], '12T05:00'], ['P-reopened', ['T1@12T05:00'], null]]);
    assert.deepEqual(w.plans.map(p => p.lifecycle), ['cancelled', 'finished', 'active']);
    assert.deepEqual(rows(f.read(...BEFORE)), [['P-earlier', [], '11T07:00']]);
  } finally { f.cleanup(); }
});

test('an archived plan is left out unless it closed that day, and a deleted plan is gone', () => {
  const f = todayFixture();
  try {
    for (const plan of ['P-a', 'P-b', 'P-c']) f.start(at('10:00', 10), plan, plan, tasks(2));
    f.change(at('05:00', 11), 'P-b', { T1: 'done', T2: 'working' });
    for (const plan of ['P-a', 'P-c']) f.report(at('05:00'), plan, { op: 'finish', outcome: 'cancelled', changes: [{ id: 'T1', status: 'done' }] });
    f.report(at('06:00', 11), 'P-b', { op: 'finish', outcome: 'cancelled' });
    f.report(at('07:00'), 'P-b', { op: 'revise', title: 'P-b', reopen: true });
    f.change(at('08:00'), 'P-b', { T2: 'done' });
    assert.deepEqual(f.read(...DAY).plans.map(p => p.plan), ['P-a', 'P-b', 'P-c']);
    f.clean('archive', 'P-a'); f.clean('delete', 'P-c');
    f.clean('archive', 'P-b', { active: true });
    const w = f.read(...DAY);
    assert.deepEqual(rows(w), [['P-a', ['T1@12T05:00'], '12T05:00']]);
    assert.deepEqual(w.plans[0].cleanup, { state: 'archived', revision: 1 });
    // The day before it had closed too, but it was reopened since.
    assert.deepEqual(f.read(...BEFORE).plans, []);
  } finally { f.cleanup(); }
});

test('work in progress names its own last report, and only the plan’s when that cannot be proved', () => {
  const f = todayFixture();
  try {
    f.start(at('10:00', 1), 'P', 'Plan', [...tasks(4), { id: 'G', title: 'Group', kind: 'group', status: 'working' }]);
    f.report(at('11:00', 1), 'P', { op: 'link', child: 'C1', assign: ['T2', 'T3'] }, f.actor, f.child);
    f.change(at('12:00', 2), 'P', { T1: 'working' });
    f.change(at('13:00', 2), 'P', { T2: 'working' }, f.child);
    f.change(at('14:00', 2), 'P', { T3: 'working' }, f.actor, f.child, { attributed: 'C1' });
    f.change(at('15:00', 2), 'P', { T4: { status: 'blocked', blocker: { category: 'decision' } } });
    const [p] = f.read(...DAY).plans;
    assert.deepEqual(p.working, [
      { id: 'T1', title: 'Task 1', at: at('12:00', 2), sessionId: 'M', agent: 'build' },
      { id: 'T2', title: 'Task 2', at: at('13:00', 2), sessionId: 'C1', agent: 'general' },
      { id: 'T3', title: 'Task 3', at: at('14:00', 2), sessionId: 'C1', agent: null },
    ]);
    assert.deepEqual([p.blocked, p.finished, p.reportedAt], [true, [], at('15:00', 2)]);
    f.report(at('16:00', 2), 'P', { op: 'revise', items: tasks(4).map(t => ({ ...t, status: 'working' })) });
    assert.deepEqual(f.read(...DAY).plans[0].working.map(t => [t.id, t.at, t.agent]), ['T1', 'T2', 'T3', 'T4'].map(id => [id, null, null]));
    f.report(at('17:00', 2), 'P', { op: 'finish', outcome: 'failed' });
    assert.deepEqual(f.read(...DAY).plans, [], 'a closed plan has nothing in progress');
  } finally { f.cleanup(); }
});

test('a walk that is cut keeps what the day finished, with unknown times, and says it is incomplete', () => {
  const f = todayFixture();
  try {
    f.start(at('10:00', 10), 'P', 'Plan', tasks(3));
    f.change(at('05:00'), 'P', { T1: 'done' });
    for (let n = 0; n < TODAY_LIMITS.snapshots + 5; n++) f.change(at(`06:${String(Math.floor(n / 10)).padStart(2, '0')}`), 'P', { T3: n % 2 ? 'working' : 'blocked' });
    f.change(at('07:00'), 'P', { T2: 'done' });
    const w = f.read(...DAY);
    assert.deepEqual(rows(w), [['P', ['T2@12T07:00', 'T1@?'], null]]);
    assert.deepEqual([w.plans[0].partial, w.coverage.complete, w.coverage.reasons], [true, false, ['revision-bound']]);
    // An unreadable revision in the middle does the same.
    f.start(at('10:00', 10), 'Q', 'Damaged', tasks(3));
    f.change(at('05:00'), 'Q', { T1: 'done' });
    const broken = f.change(at('06:00'), 'Q', { T3: 'working' });
    f.change(at('07:00'), 'Q', { T2: 'done' });
    f.store.db.prepare("UPDATE revisions SET snapshot='{}' WHERE plan='Q' AND revision=?").run(broken);
    const both = f.read(...DAY);
    assert.deepEqual(rows(both)[1], ['Q', ['T1@?', 'T2@?'], null]);
    assert.deepEqual([both.coverage.skippedRecords, both.coverage.reasons], [2, ['revision-bound', 'invalid-snapshot']]);
  } finally { f.cleanup(); }
});

test('assignments to sub-agents use up none of the snapshots a day may read', () => {
  const f = todayFixture(), many = TODAY_LIMITS.snapshots + 5;
  const assign = (time: string) => { for (let n = 0; n < many; n++) f.report(time, 'P', { op: 'link', child: f.child.sessionId, assign: [`T${n % 3 + 1}`] }, f.actor, f.child); };
  try {
    f.start(at('10:00', 10), 'P', 'Plan', tasks(4));
    f.change(at('05:00'), 'P', { T1: 'done' });
    assign(at('06:00'));
    f.change(at('07:00'), 'P', { T2: 'done', T3: 'done' });
    f.change(at('05:00', 13), 'P', { T4: 'working' });
    assign(at('06:00', 13));
    const w = f.read(...DAY);
    assert.deepEqual(rows(w), [['P', ['T2@12T07:00', 'T3@12T07:00', 'T1@12T05:00'], null]]);
    assert.deepEqual([w.plans[0]!.partial, w.coverage.complete, w.coverage.reasons], [false, true, []]);
    assert.ok(w.work.snapshots < 10, `${w.work.snapshots} snapshots`);
    // A restructuring names no task either, but it may set states: between assignments it still counts.
    f.report(at('07:00', 13), 'P', { op: 'revise', items: [...tasks(1, 'pending'), ...tasks(4).slice(1)] });
    assign(at('08:00', 13));
    f.report(at('09:00', 13), 'P', { op: 'revise', items: [...tasks(1, 'done'), ...tasks(4).slice(1)] });
    assign(at('10:00', 13));
    assert.deepEqual(rows(f.read(...DAY)), [['P', ['T2@12T07:00', 'T3@12T07:00'], null]]);
    const after = f.read(at('04:00', 13), at('04:00', 14));
    assert.deepEqual([rows(after), after.coverage.complete], [[['P', ['T1@13T09:00'], null]], true]);
    // Where the record does not show that the structure was kept, the report is looked at, and a gap stays a gap.
    f.change(at('11:00', 13), 'P', { T4: 'done' });
    const broken = f.report(at('11:30', 13), 'P', { op: 'link', child: f.child.sessionId, assign: ['T4'] }, f.actor, f.child);
    f.change(at('12:00', 13), 'P', { T4: 'working' });
    f.store.db.prepare("UPDATE revisions SET snapshot='{}' WHERE plan='P' AND revision=?").run(broken);
    assert.deepEqual(f.read(at('04:00', 13), at('04:00', 14)).coverage.reasons, ['invalid-snapshot']);
  } finally { f.cleanup(); }
});

test('a clock that was set back hides no finished task, claims none for another day and does not break the reply', () => {
  const f = todayFixture();
  try {
    // Finished just after midnight; then the clock went back across it.
    f.start(at('10:00', 10), 'P-back', 'Back', tasks(4));
    f.change(at('04:01'), 'P-back', { T1: 'done' });
    f.change(at('03:59'), 'P-back', { T2: 'done' });
    // The same in the middle of a day's reports.
    f.start(at('10:00', 10), 'P-mid', 'Mid', tasks(4));
    f.change(at('04:02'), 'P-mid', { T1: 'done' });
    f.change(at('03:58'), 'P-mid', { T2: 'done' });
    f.change(at('04:03'), 'P-mid', { T3: 'done' });
    const request = f.request(...DAY), w = parseToday(JSON.parse(JSON.stringify(f.read(...DAY))), request) as TodayWindow;
    assert.deepEqual(rows(w), [['P-back', ['T1@12T04:01'], null], ['P-mid', ['T3@12T04:03', 'T1@12T04:02'], null]]);
    assert.equal(w.coverage.complete, true);
    assert.deepEqual(rows(f.read(...BEFORE)), [['P-back', ['T2@12T03:59'], null], ['P-mid', ['T2@12T03:58'], null]]);
    // Later reports are added to what is known of the plan's times.
    f.change(at('03:57'), 'P-back', { T3: 'done' }); f.change(at('09:00'), 'P-back', { T4: 'done' });
    assert.deepEqual(rows(f.read(...DAY))[0], ['P-back', ['T4@12T09:00', 'T1@12T04:01'], null]);
  } finally { f.cleanup(); }
});

test('a clock that was set back only for a cancellation hides nothing either', () => {
  const f = todayFixture();
  try {
    f.start(at('10:00', 11), 'P', 'Plan', tasks(2));
    f.change(at('04:01'), 'P', { T1: 'done' });
    f.cancel(at('03:59'), 'P');
    f.report(at('04:02'), 'P', { op: 'revise', title: 'P', reopen: true });
    f.change(at('04:03'), 'P', { T2: 'working' });
    assert.deepEqual(rows(f.read(...DAY)), [['P', ['T1@12T04:01'], null]]);
  } finally { f.cleanup(); }
});

test('a cut walk over times that went back names only the finishes it can date', () => {
  const f = todayFixture();
  try {
    f.start(at('10:00', 10), 'P', 'Plan', tasks(4));
    f.change(at('04:01'), 'P', { T2: 'done' });
    f.change(at('03:59'), 'P', { T1: 'done' });
    for (let n = 0; n < TODAY_LIMITS.snapshots + 5; n++) f.change(at('06:00'), 'P', { T3: n % 2 ? 'working' : 'blocked' });
    f.change(at('07:00'), 'P', { T4: 'done' });
    const w = f.read(...DAY);
    assert.deepEqual(rows(w), [['P', ['T4@12T07:00'], null]]);
    assert.deepEqual([w.plans[0].finishedCount, w.plans[0].partial, w.coverage.reasons], [1, true, ['revision-bound']]);
  } finally { f.cleanup(); }
});

test('only the closing that still holds is a day’s closing', () => {
  const f = todayFixture();
  try {
    f.start(at('10:00', 10), 'P', 'Plan', tasks(1));
    f.report(at('05:00', 11), 'P', { op: 'finish', outcome: 'cancelled' });
    f.report(at('05:00'), 'P', { op: 'revise', title: 'P', reopen: true });
    f.report(at('06:00'), 'P', { op: 'finish', outcome: 'failed' });
    assert.deepEqual(rows(f.read(...BEFORE)), []);
    assert.deepEqual(rows(f.read(...DAY)), [['P', [], '12T06:00']]);
    f.clean('archive', 'P');
    assert.deepEqual([rows(f.read(...BEFORE)).length, rows(f.read(...DAY)).length], [0, 1]);
  } finally { f.cleanup(); }
});

test('one plan more than are looked at ends an unchanged reading', () => {
  const f = todayFixture();
  try {
    f.start(at('08:00', 10), 'P', 'Plan', tasks(1));
    const db = f.store.db, columns = db.prepare('PRAGMA table_info(plans)').all().map(c => String(c.name)).filter(c => c !== 'id').join(',');
    const more = (from: number, to: number) => db.prepare(`WITH RECURSIVE n(i) AS (SELECT ? UNION ALL SELECT i+1 FROM n WHERE i<?) INSERT INTO plans(id,${columns}) SELECT printf('Q-%06d',i),${columns} FROM n, plans WHERE id='P'`).run(from, to);
    more(2, TODAY_LIMITS.plans);
    const full = f.read(...DAY);
    assert.equal(today(f.store, f.request(...DAY, { known: full.stamp })).unchanged, true);
    more(TODAY_LIMITS.plans + 1, TODAY_LIMITS.plans + 1);
    assert.equal(today(f.store, f.request(...DAY, { known: full.stamp })).unchanged, undefined);
  } finally { f.cleanup(); }
});

test('an unreadable plan is counted as a gap and hides no other plan', () => {
  const f = todayFixture();
  try {
    f.start(at('05:00'), 'P-a', 'Good', tasks(1, 'done')); f.start(at('05:00'), 'P-b', 'Bad', tasks(1, 'done'));
    f.store.db.prepare("UPDATE plans SET snapshot='{}' WHERE id='P-b'").run();
    const w = f.read(...DAY);
    assert.deepEqual([w.plans.map(p => p.plan), w.coverage], [['P-a'], { complete: false, exhausted: true, skippedRecords: 1, reasons: ['invalid-snapshot'] }]);
  } finally { f.cleanup(); }
});

test('more rows than one plan may send are counted', () => {
  const f = todayFixture();
  try {
    for (const plan of ['P', 'Q']) {
      f.start(at('10:00', 10), plan, plan, []);
      for (let n = 0; n < 4; n++) f.report(at('05:00'), plan, { op: 'stage', upload: 'U', chunk: n, items: tasks(200, 'done').slice(n * 50, n * 50 + 50) });
      f.report(at('05:30'), plan, { op: 'commit', upload: 'U', chunks: 4 });
    }
    const [p] = f.read(...DAY).plans;
    assert.deepEqual([p.finished.length, p.finishedMore, p.finishedCount], [TODAY_LIMITS.finished, 100, 200]);
  } finally { f.cleanup(); }
});

test('a second reading is one short reply until any plan changes, and then only the changed plan is worked out', () => {
  const f = todayFixture();
  try {
    for (let n = 0; n < 5; n++) f.start(at('05:00'), `P-${n}`, `Plan ${n}`, tasks(2, 'done'));
    const first = f.read(...DAY);
    assert.ok(first.work.snapshots >= 5);
    assert.equal(today(f.store, f.request(...DAY, { known: first.stamp })).unchanged, true);
    f.change(at('06:00'), 'P-3', { T1: 'working' });
    const next = today(f.store, f.request(...DAY, { known: first.stamp }));
    assert.ok(!next.unchanged);
    assert.notEqual(next.stamp, first.stamp);
    assert.ok(next.work.snapshots <= 2, `${next.work.snapshots} snapshots`);
    assert.deepEqual(next.plans[3].working.map(t => t.id), ['T1']);
  } finally { f.cleanup(); }
});

test('a window that runs out of time goes on in the next one without losing or repeating a plan', () => {
  const f = todayFixture();
  try {
    for (let n = 0; n < 7; n++) f.start(at('05:00'), `P-${n}`, `Plan ${n}`, tasks(1, 'done'));
    const seen: string[] = []; let cursor: string | undefined, windows = 0;
    do {
      let mono = 0;
      const w = today(f.store, f.request(...DAY, cursor ? { cursor } : {}), { now: () => new Date(at('12:00')), mono: () => (mono += 100) });
      assert.ok(!w.unchanged);
      seen.push(...w.plans.map(p => p.plan)); cursor = w.nextCursor ?? undefined; windows++;
      assert.equal(w.coverage.complete, !cursor);
      parseToday(JSON.parse(JSON.stringify(w)), f.request(...DAY));
    } while (cursor && windows < 20);
    assert.ok(windows > 1);
    assert.deepEqual(seen, Array.from({ length: 7 }, (_, n) => `P-${n}`));
  } finally { f.cleanup(); }
});

test('only the verified bound source is read, and another store, source, day or cursor is refused', () => {
  const f = todayFixture();
  try {
    const other = { ...f.source, id: 'source-other', configRoot: `${f.root}/other-config`, dataRoot: `${f.root}/other-data` };
    f.store.registerSource(other);
    f.start(at('05:00'), 'P', 'Mine', tasks(1, 'done'));
    f.start(at('05:00'), 'P-foreign', 'Foreign', tasks(1, 'done'), { ...f.actor, sourceId: other.id });
    const w = f.read(...DAY);
    assert.deepEqual([w.plans.map(p => p.title), w.otherSources], [['Mine'], true]);
    const refused = (change: object, code: string) => assert.throws(() => today(f.store, { ...f.request(...DAY), ...change }), { code });
    refused({ storeId: 'another-store' }, 'conflict');
    refused({ source: other.id, binding: { sourceId: other.id, verified: true } }, 'conflict');
    refused({ binding: { sourceId: f.source.id, verified: false } }, 'conflict');
    refused({ end: '2026-05-15T04:00:00.000Z' }, 'invalid');
    refused({ start: '2026-05-12' }, 'invalid');
    refused({ cursor: Buffer.from(JSON.stringify({ v: 1, identity: 'x', after: 'P', skipped: 0, reasons: [] })).toString('base64url') }, 'conflict');
    refused({ cursor: '!!' }, 'invalid');
    f.store.bindReads(f.source.id, false);
    refused({}, 'conflict');
  } finally { f.cleanup(); }
});

test('the route is announced, authenticated and exact, and its reply passes the page’s own check', async () => {
  const f = todayFixture(), server = createProgressServer(f.store, 'fixture-only');
  try {
    f.start(at('05:00'), 'P', 'Plan', tasks(2, 'done')); f.change(at('06:00'), 'P', { T2: 'working' });
    server.listen(0, '127.0.0.1'); await once(server, 'listening');
    const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
    const get = (query: Record<string, string>, init: RequestInit = {}) => fetch(`${base}${TODAY_ROUTE}?${new URLSearchParams(query)}`, { headers: { authorization: 'Bearer fixture-only' }, ...init });
    const health = await (await fetch(`${base}/health`, { headers: { authorization: 'Bearer fixture-only' } })).json() as { planToday?: unknown };
    assert.ok(supportsToday(health.planToday));
    const r = f.request(...DAY), query = { storeId: r.storeId, binding: JSON.stringify(r.binding), source: r.source, start: r.start, end: r.end };
    const body = await (await get(query)).json();
    const w = parseToday(body, r);
    assert.ok(!w.unchanged);
    assert.deepEqual([w.plans[0].finished.map(t => t.id), w.plans[0].working.map(t => t.id)], [['T1', 'T2'], ['T2']]);
    assert.throws(() => parseToday(body, { ...r, storeId: 'another' }));
    assert.throws(() => parseToday(body, { ...r, start: BEFORE[0] }));
    const known = { ...r, known: w.stamp };
    assert.equal(parseToday(await (await get({ ...query, known: w.stamp })).json(), known).unchanged, true);
    const status = async (q: Record<string, string>, init?: RequestInit) => (await get(q, init)).status;
    assert.equal(await status({ ...query, zone: 'Europe/Berlin' }), 404);
    assert.equal(await status({ ...query, start: 'today' }), 400);
    assert.equal(await status({ ...query, storeId: 'another' }), 409);
    assert.equal(await status(query, { method: 'POST', headers: { authorization: 'Bearer fixture-only' } }), 405);
    assert.equal(await status(query, { headers: {} }), 401);
  } finally { server.close(); server.closeAllConnections(); f.cleanup(); }
});

test('a range is two exact instants at most 48 hours apart', () => {
  assert.ok(validTodayRange('2026-10-24T22:00:00.000Z', '2026-10-25T23:00:00.000Z'), 'a day of 25 hours');
  for (const [start, end] of [['2026-05-12T00:00:00Z', '2026-05-13T00:00:00.000Z'], [DAY[1], DAY[0]], [DAY[0], DAY[0]], ['2026-05-12T04:00:00.000Z', '2026-05-14T04:00:00.001Z']]) assert.equal(validTodayRange(start, end), false);
});
