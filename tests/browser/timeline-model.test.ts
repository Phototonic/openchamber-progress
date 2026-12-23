import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { TimelinePage, TimelineRequest, TimelineRun, TimelineSpan } from '../../shared/plan-timeline.ts';
import { joinTimeline, parseTimelinePage, SILENCE_MS, timelineView, trimTimeline, TIMELINE_WINDOW, type TimelineData } from '../../ui/shared/timeline-model.ts';

const START = Date.parse('2026-03-02T08:00:00.000Z'), MIN = 60_000;
const iso = (minutes: number) => new Date(START + minutes * MIN).toISOString();
type Tasks = Record<string, TimelineSpan[]>;
/** `reports`: minutes of revision 1, 2, …; null leaves the revision out. Spans newest first. */
const data = (reports: (number | null)[], tasks: Tasks, more: { closed?: number[]; runs?: TimelineRun[]; oldest?: number } = {}): TimelineData => ({
  revision: reports.length, oldest: more.oldest ?? 1,
  reports: reports.flatMap((m, i) => m === null ? [] : [{ revision: i + 1, reportedAt: iso(m), lifecycle: more.closed?.includes(i + 1) ? 'finished' as const : 'active' as const }]).reverse(),
  tasks: new Map(Object.entries(tasks).map(([id, spans]) => [id, { id, title: `Task ${id}`, spans }])),
  runs: more.runs ? { revision: 1, partial: false, rows: more.runs } : null,
});
const run = (id: string, child: string | null, from: number, to: number | null, seen = to ?? from): TimelineRun => ({
  id, child, agent: 'general', description: null, state: to === null ? 'running' : 'succeeded', replaced: false, requestedAt: START + from * MIN, startedAt: START + from * MIN, endedAt: to === null ? null : START + to * MIN, updatedAt: START + seen * MIN,
});
const lines = (d: TimelineData, id = 'a') => timelineView(d)!.rows.find(r => r.id === id)?.stretches.map(s => [s.kind, (s.from - START) / MIN, (s.to - START) / MIN, s.end]);

test('a stretch lasts until the report that changes it, and an unfinished one ends at the last report', () => {
  const d = data([0, 10, 30, 45], { a: [[4, 4, 'done', null], [3, 3, 'blocked', null, 'Waiting'], [1, 2, 'working', null]], b: [[2, 4, 'working', null], [1, 1, 'pending', null]] });
  assert.deepEqual(lines(d), [['working', 0, 30, 'blocked'], ['blocked', 30, 45, 'done']]);
  assert.deepEqual(lines(d, 'b'), [['working', 10, 45, 'last']]);
  const v = timelineView(d)!;
  assert.deepEqual(v.rows[0].stretches[1].reasons, ['Waiting']);
  assert.deepEqual(v.totals, { working: 45 * MIN, blocked: 0, unknown: 0 }, 'the plan is in progress while any task is');
  assert.equal(v.to, START + 45 * MIN, 'nothing is drawn after the last report');
});

test('a silence, an unreadable revision and a closed plan are never drawn as work', () => {
  const quiet = SILENCE_MS / MIN;
  assert.deepEqual(lines(data([0, quiet], { a: [[1, 2, 'working', null]] })), [['working', 0, quiet, 'last']]);
  assert.deepEqual(lines(data([0, 10, 11 + quiet, 90], { a: [[1, 4, 'working', null]] })), [['working', 0, 10, 'silence'], ['working', 11 + quiet, 90, 'last']]);
  // Reported done only after the silence: how long it took is unknown.
  assert.deepEqual(lines(data([0, 300], { a: [[2, 2, 'done', null], [1, 1, 'working', null]] })), [['working', 0, 0, 'silence']]);
  assert.deepEqual(lines(data([0, null, 10], { a: [[3, 3, 'working', null], [1, 1, 'working', null]] })), [['working', 0, 0, 'gap'], ['working', 10, 10, 'last']]);
  const closed = data([0, 10, 20, 30], { a: [[1, 4, 'working', null]] }, { closed: [2] });
  assert.deepEqual(lines(closed), [['working', 0, 10, 'closed'], ['working', 20, 30, 'last']]);
  assert.deepEqual(timelineView(closed)!.totals, { working: 20 * MIN, blocked: 0, unknown: 0 }, 'closed time is neither work nor silence');
  assert.deepEqual(lines(data([0, 10], { a: [[1, 1, 'working', null]] })), [['working', 0, 10, 'removed']]);
  assert.equal(timelineView(data([null], {})), null);
});

test('a blocked stretch runs through a silence, whatever the next report says; a gap or a closed plan ends it', () => {
  for (const next of ['working', 'done', 'pending'] as const)
    assert.deepEqual(lines(data([0, 465, 470], { a: [[2, 3, next, null], [1, 1, 'blocked', null, 'Waiting']] }))![0], ['blocked', 0, 465, next]);
  assert.deepEqual(lines(data([0, 465, 1200], { a: [[1, 3, 'blocked', null]] })), [['blocked', 0, 1200, 'last']]);
  assert.deepEqual(lines(data([0, 465], { a: [[1, 1, 'blocked', null]] })), [['blocked', 0, 465, 'removed']]);
  assert.deepEqual(lines(data([0, null, 465], { a: [[3, 3, 'blocked', null], [1, 1, 'blocked', null]] })), [['blocked', 0, 0, 'gap'], ['blocked', 465, 465, 'last']]);
  assert.deepEqual(lines(data([0, 465, 900], { a: [[1, 3, 'blocked', null]] }, { closed: [2] })), [['blocked', 0, 465, 'closed'], ['blocked', 900, 900, 'last']]);
});

test('across a silence the whole plan is blocked only when nothing was in progress', () => {
  const blocked = timelineView(data([0, 10, 475, 480], { a: [[4, 4, 'done', null], [2, 3, 'blocked', null], [1, 1, 'working', null]], b: [[1, 4, 'pending', null]] }))!;
  assert.deepEqual(blocked.totals, { working: 10 * MIN, blocked: 470 * MIN, unknown: 0 });
  assert.deepEqual(blocked.plan.map(p => [p.kind, (p.from - START) / MIN, (p.to - START) / MIN]), [['working', 0, 10], ['blocked', 10, 480]]);
  assert.deepEqual(blocked.silences.map(s => s.blocked), [true]);
  assert.equal(blocked.folds.length, 1, 'a long blocked part is still drawn short');
  const mixed = timelineView(data([0, 10, 475, 480], { a: [[2, 4, 'blocked', null], [1, 1, 'pending', null]], b: [[4, 4, 'done', null], [1, 3, 'working', null]] }))!;
  assert.deepEqual(mixed.totals, { working: 15 * MIN, blocked: 0, unknown: 465 * MIN });
  assert.deepEqual(mixed.rows.map(r => [r.id, r.working / MIN, r.blocked / MIN]), [['b', 15, 0], ['a', 0, 470]]);
  assert.deepEqual(mixed.silences.map(s => s.blocked), [false]);
});

test('a cut timeline says that its first stretch began earlier', () => {
  const d = data([null, null, 0, 10], { a: [[3, 4, 'working', null]] }, { oldest: 3 });
  assert.equal(timelineView(d)!.rows[0].stretches[0].earlier, true);
  assert.equal(timelineView(data([0, 10], { a: [[1, 2, 'working', null]] }))!.rows[0].stretches[0].earlier, false);
});

test('a run stands under the task its session was assigned to, else apart', () => {
  const d = data([0, 10, 20, 50], {
    a: [[4, 4, 'done', 'S'], [2, 3, 'working', 'S'], [1, 1, 'pending', null]],
    b: [[4, 4, 'done', 'T'], [1, 3, 'pending', null]],
  }, { runs: [run('one', 'S', 12, 18), run('open', 'S', 15, null, 40), run('late', 'T', 5, 45), run('other', 'U', 30, 60), run('before', 'S', -20, -5)] });
  const v = timelineView(d)!, of = (id: string) => v.rows.find(r => r.id === id)!.runs.map(b => [b.run.id, b.lane, b.open]);
  assert.deepEqual(of('a'), [['one', 0, false], ['open', 1, true]]);
  assert.deepEqual(of('b'), [['late', 0, false]], 'named only with the result: the latest run before it');
  assert.deepEqual(v.loose.map(b => b.run.id), ['other']);
  assert.equal(v.to, START + 60 * MIN, 'a recorded run may outlast the last report');
  assert.equal(v.rows.find(r => r.id === 'a')!.runs[1].to, START + 40 * MIN, 'a run without an end stops at its last record');
});

test('long silences are folded on the axis unless a run is recorded in them', () => {
  const d = data([0, 60, 60 + 3000, 3120], { a: [[1, 4, 'working', null]] });
  const v = timelineView(d)!;
  assert.deepEqual(v.folds, [{ from: START + 60 * MIN, to: START + 3060 * MIN }]);
  const at = [0, 60, 3060, 3120].map(m => v.at(START + m * MIN));
  assert.ok(Math.abs(at[1] - .46) < 1e-9 && Math.abs(at[2] - .54) < 1e-9 && at[0] === 0 && at[3] === 1, String(at));
  assert.equal(v.time(.5), null, 'a folded part has no scale');
  assert.equal(v.time(.23), START + 30 * MIN);
  const worked = timelineView({ ...d, runs: { revision: 1, partial: false, rows: [run('r', null, 1000, 1010)] } })!;
  assert.equal(worked.folds.length, 2);
  assert.ok(worked.at(START + 1010 * MIN) - worked.at(START + 1000 * MIN) > .05);
  const only = timelineView(data([0, 600], { a: [[1, 2, 'working', null]] }))!;
  assert.deepEqual([only.at(START), only.at(only.to)], [0, 1]);
});

test('newer reports join on top and the window drops the oldest', () => {
  const size = TIMELINE_WINDOW, old = data(Array.from({ length: size }, (_, i) => i), { a: [[1, size, 'working', null]], gone: [[2, 3, 'blocked', null], [1, 1, 'working', null]] });
  const top: TimelineData = { revision: size + 2, oldest: size, reports: [size + 2, size + 1, size].map(revision => ({ revision, reportedAt: iso(revision - 1), lifecycle: 'active' })), tasks: new Map([['a', { id: 'a', title: 'New title', spans: [[size + 2, size + 2, 'done', null], [size, size + 1, 'working', null]] }]]), runs: null };
  const joined = trimTimeline(joinTimeline(top, old));
  assert.equal(joined.reports.length, size); assert.equal(joined.oldest, 3);
  assert.deepEqual(joined.tasks.get('a'), { id: 'a', title: 'New title', spans: [[size + 2, size + 2, 'done', null], [3, size + 1, 'working', null]] });
  assert.deepEqual(joined.tasks.get('gone')!.spans, [[3, 3, 'blocked', null]]);
});

test('a reply is refused whole when it is not the one asked for or is out of order', () => {
  const r: TimelineRequest = { storeId: 'store', binding: { sourceId: 'source', verified: true }, source: 'source', plan: 'plan', cleanupRev: 0, revision: 3, from: 3, after: 1 };
  const page: TimelinePage = { protocolVersion: 2, schemaVersion: 2, planTimeline: 1, storeId: 'store', sourceBinding: r.binding, source: 'source', plan: 'plan', cleanupRev: 0, revision: 3, from: 3, oldest: 1, next: null,
    reports: [{ revision: 3, reportedAt: iso(9), lifecycle: 'active' }, { revision: 1, reportedAt: iso(0), lifecycle: 'active' }], tasks: [{ id: 'a', title: 'A', spans: [[3, 3, 'done', null], [1, 1, 'working', 'S']] }], runs: { revision: 4, partial: false, rows: [run('r', 'S', 0, 5)] } };
  assert.deepEqual(parseTimelinePage(JSON.stringify(page), r), page);
  for (const bad of [
    { storeId: 'other' }, { plan: 'other' }, { cleanupRev: 1 }, { revision: 4 }, { from: 2 }, { sourceBinding: { sourceId: 'source', verified: false } }, { planTimeline: 2 },
    { oldest: 2 }, { next: 3 }, { next: 1 }, { reports: [...page.reports].reverse() }, { reports: [{ ...page.reports[0], reportedAt: 'soon' }] },
    { tasks: [page.tasks[0], page.tasks[0]] }, { tasks: [{ id: 'a', title: 'A', spans: [[1, 3, 'paused', null]] }] }, { tasks: [{ id: 'a', title: 'A', spans: [[1, 2, 'done', null], [2, 3, 'done', null]] }] },
    { runs: { revision: 1, partial: false, rows: [{ ...run('r', null, 0, 1), state: 'sleeping' }] } },
  ]) assert.throws(() => parseTimelinePage(JSON.stringify({ ...page, ...bad }), r), { name: 'ContractError' }, JSON.stringify(bad));
});
