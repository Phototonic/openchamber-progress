import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { TimelinePage, TimelineRequest, TimelineRun, TimelineSpan } from '../../shared/plan-timeline.ts';
import { joinTimeline, joinUpdates, parseTimelinePage, SILENCE_MS, timelineMoments, timelineUpdates, timelineView, trimTimeline, TIMELINE_WINDOW, type TimelineData } from '../../ui/shared/timeline-model.ts';

const START = Date.parse('2026-03-02T08:00:00.000Z'), MIN = 60_000;
const iso = (minutes: number) => new Date(START + minutes * MIN).toISOString();
type Tasks = Record<string, TimelineSpan[]>;
/** `reports`: minutes of revision 1, 2, …; null leaves the revision out. Spans newest first. */
const data = (reports: (number | null)[], tasks: Tasks, more: { closed?: number[]; runs?: TimelineRun[]; oldest?: number } = {}): TimelineData => ({
  revision: reports.length, oldest: more.oldest ?? 1,
  reports: reports.flatMap((m, i) => m === null ? [] : [{ revision: i + 1, reportedAt: iso(m), lifecycle: more.closed?.includes(i + 1) ? 'finished' as const : 'active' as const }]).reverse(),
  tasks: new Map(Object.entries(tasks).map(([id, spans]) => [id, { id, title: `Task ${id}`, spans }])),
  rewired: new Map(), runs: more.runs ? { revision: 1, partial: false, rows: more.runs } : null,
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

test('an assignment without a report of its own counts from its call', () => {
  const d = data([0, 0, 0, 40], { a: [[2, 4, 'working', 'S'], [1, 1, 'working', null]], b: [[3, 4, 'pending', 'S'], [1, 2, 'pending', null]] }, { runs: [run('first', 'S', 1, 15), run('second', 'S', 17, 30)] });
  const of = (x: TimelineData) => timelineView(x)!.rows.map(r => [r.id, ...r.runs.map(b => b.run.id)]);
  assert.deepEqual(of(d)[1], ['b', 'first', 'second'], 'an older service does not say when');
  const timed = { ...d, reports: d.reports.map(r => r.revision === 2 ? { ...r, assignedAt: iso(2) } : r.revision === 3 ? { ...r, assignedAt: iso(18) } : r) };
  assert.deepEqual(of(timed), [['a', 'first', 'second'], ['b', 'second']]);
  const late = { ...timed, reports: timed.reports.map(r => r.revision === 3 ? { ...r, assignedAt: iso(41) } : r) };
  assert.deepEqual(of(late)[1], ['b', 'first', 'second'], 'a call dated after the report that followed is not used');
  const back = { ...timed, reports: timed.reports.map(r => r.revision === 2 ? { ...r, assignedAt: iso(18) } : r.revision === 3 ? { ...r, assignedAt: iso(-5) } : r) };
  assert.deepEqual(of(back)[0], ['a', 'second'], 'an assignment dated before its report is still none, and ends no earlier one');
  assert.deepEqual([timelineView(timed)!.reports, timelineView(timed)!.totals, timelineView(timed)!.rows[0].stretches], [timelineView(d)!.reports, timelineView(d)!.totals, timelineView(d)!.rows[0].stretches], 'the reports and the stretches keep their times');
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
  const top: TimelineData = { revision: size + 2, oldest: size, reports: [size + 2, size + 1, size].map(revision => ({ revision, reportedAt: iso(revision - 1), lifecycle: 'active' })), tasks: new Map([['a', { id: 'a', title: 'New title', spans: [[size + 2, size + 2, 'done', null], [size, size + 1, 'working', null]] }]]), rewired: new Map(), runs: null };
  const joined = trimTimeline(joinTimeline(top, old)!);
  assert.equal(joined.reports.length, size); assert.equal(joined.oldest, 3);
  assert.deepEqual(joined.tasks.get('a'), { id: 'a', title: 'New title', spans: [[size + 2, size + 2, 'done', null], [3, size + 1, 'working', null]] });
  assert.deepEqual(joined.tasks.get('gone')!.spans, [[3, 3, 'blocked', null]]);
});

test('the prerequisites of today are those of a report only from the last change of them on', () => {
  const older: TimelineData = { ...data([0, 1, 2], {}), rewired: new Map([['a', 2], ['b', 1]]) };
  const newer: TimelineData = { ...older, revision: 5, oldest: 3, reports: [5, 4, 3].map(revision => ({ revision, reportedAt: iso(revision - 1), lifecycle: 'active' })), rewired: new Map([['a', 4]]) };
  const joined = joinTimeline(newer, older)!, at = (d: TimelineData, id: string) => { const m = timelineMoments(d, new Map()); return m.reports.map((_, i) => m.rewired(i, id)); };
  assert.deepEqual([...joined.rewired].sort(), [['a', 4], ['b', 1]], 'the newest change counts, whichever reply has it');
  assert.deepEqual(['a', 'b', 'c'].map(id => at(joined, id)), [[true, true, true, true, false], [true, false, false, false, false], [false, false, false, false, false]]);
  assert.deepEqual(at({ ...joined, revision: 6 }, 'c'), [true, true, true, true, true], 'nothing is proven when the newest revision could not be read');
});

test('a reply is refused whole when it is not the one asked for or is out of order', () => {
  const r: TimelineRequest = { storeId: 'store', binding: { sourceId: 'source', verified: true }, source: 'source', plan: 'plan', cleanupRev: 0, revision: 3, from: 3, after: 1 };
  const page: TimelinePage = { protocolVersion: 2, schemaVersion: 2, planTimeline: 1, storeId: 'store', sourceBinding: r.binding, source: 'source', plan: 'plan', cleanupRev: 0, revision: 3, from: 3, oldest: 1, next: null,
    reports: [{ revision: 3, reportedAt: iso(9), lifecycle: 'active' }, { revision: 1, reportedAt: iso(0), lifecycle: 'active' }], tasks: [{ id: 'a', title: 'A', spans: [[3, 3, 'done', null], [1, 1, 'working', 'S']] }], rewired: [['a', 1]], runs: { revision: 4, partial: false, rows: [run('r', 'S', 0, 5)] } };
  assert.deepEqual(parseTimelinePage(JSON.stringify(page), r), page);
  for (const bad of [
    { storeId: 'other' }, { plan: 'other' }, { cleanupRev: 1 }, { revision: 4 }, { from: 2 }, { sourceBinding: { sourceId: 'source', verified: false } }, { planTimeline: 2 },
    { oldest: 2 }, { next: 3 }, { next: 1 }, { reports: [...page.reports].reverse() }, { reports: [{ ...page.reports[0], reportedAt: 'soon' }] },
    { reports: [{ ...page.reports[0], assignedAt: 'soon' }] }, { reports: [{ ...page.reports[0], assignedAt: null }] },
    { tasks: [page.tasks[0], page.tasks[0]] }, { tasks: [{ id: 'a', title: 'A', spans: [[1, 3, 'paused', null]] }] }, { tasks: [{ id: 'a', title: 'A', spans: [[1, 2, 'done', null], [2, 3, 'done', null]] }] },
    { runs: { revision: 1, partial: false, rows: [{ ...run('r', null, 0, 1), state: 'sleeping' }] } },
    { rewired: undefined }, { rewired: [['a', 3]] }, { rewired: [['a', 0]] }, { rewired: [['', 1]] }, { rewired: [['a', 1, 2]] },
    ...[[1, 3, 'working', null, null, true], [1, 3, 'blocked', null, null], [1, 3, 'blocked', null, null, false], [1, 3, 'blocked', null, 'Which one?', true, 1]].map(span => ({ tasks: [{ id: 'a', title: 'A', spans: [span] }] })),
  ]) assert.throws(() => parseTimelinePage(JSON.stringify({ ...page, ...bad }), r), { name: 'ContractError' }, JSON.stringify(bad));
  for (const reason of [null, 'Which one?']) { const asks = { ...page, tasks: [{ id: 'a', title: 'A', spans: [[1, 3, 'blocked', null, reason, true]] }] }; assert.deepEqual(parseTimelinePage(JSON.stringify(asks), r), asks); }
});

test('a task a reply left out keeps the state both replies agree on when they are joined', () => {
  const reports = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => ({ revision: to - i, reportedAt: iso(to - i), lifecycle: 'active' as const }));
  const page = (from: number, to: number, tasks: Tasks): TimelineData => ({ revision: to, oldest: from, reports: reports(from, to), tasks: new Map(Object.entries(tasks).map(([id, spans]) => [id, { id, title: id, spans }])), rewired: new Map(), runs: null });
  // Revision 4 is in both. "settled" was done by then and is left out of the newer reply; "late" was still pending in the older one.
  const joined = joinTimeline(
    page(4, 6, { late: [[6, 6, 'working', null], [4, 5, 'pending', null]] }),
    page(1, 4, { settled: [[3, 4, 'done', null], [1, 2, 'working', null]] }))!;
  const m = timelineMoments(joined, new Map());
  assert.deepEqual(m.reports.map(r => r.revision), [1, 2, 3, 4, 5, 6]);
  assert.deepEqual(m.reports.map((_, i) => m.states(i).get('settled')), ['working', 'working', 'done', 'done', 'done', 'done']);
  assert.deepEqual(m.reports.map((_, i) => m.states(i).get('late')), ['pending', 'pending', 'pending', 'pending', 'pending', 'working']);
});

test('replies meet at a report both of them list, not at a revision one of them had to skip', () => {
  const page = (revision: number, oldest: number, listed: number[], tasks: Tasks): TimelineData => ({ revision, oldest, reports: listed.map(n => ({ revision: n, reportedAt: iso(n), lifecycle: 'active' as const })), tasks: new Map(Object.entries(tasks).map(([id, spans]) => [id, { id, title: id, spans }])), rewired: new Map(), runs: null });
  // The first reply skipped revision 3 and says that it ended there; the next one goes on from 4.
  const older = page(4, 1, [4, 2, 1], { settled: [[4, 4, 'done', null], [2, 2, 'done', null], [1, 1, 'working', null]] });
  const joined = joinTimeline(page(6, 3, [6, 5, 4], { late: [[6, 6, 'working', null], [4, 5, 'pending', null]] }), older)!;
  const m = timelineMoments(joined, new Map());
  assert.deepEqual(m.reports.map(r => r.revision), [1, 2, 4, 5, 6]);
  assert.deepEqual(m.reports.map((_, i) => m.states(i).get('settled')), ['working', 'done', 'done', 'done', 'done']);
  assert.deepEqual(m.reports.map((_, i) => m.states(i).get('late')), ['pending', 'pending', 'pending', 'pending', 'working']);
  assert.deepEqual(timelineUpdates(m).map(u => [u.revision, u.removed]), [[6, 0], [2, 0], [1, 0]]);
  // Revision 3, the newest report known, is dated after revision 4: what 4 left out may have changed with it.
  const known = page(3, 1, [3, 2, 1], { x: [[1, 3, 'working', null]] });
  assert.equal(joinTimeline(page(4, 3, [4], {}), known), null);
  assert.equal(joinTimeline(page(4, 3, [], {}), known), null);
});

test('a moment holds exactly the tasks and states its report gave', () => {
  const d = data([0, 10, null, 30], { a: [[4, 4, 'done', null], [1, 2, 'working', null]], gone: [[1, 1, 'pending', null]] }, { closed: [4] });
  const m = timelineMoments(d, new Map([['kept', 'skipped']]));
  assert.deepEqual(m.reports.map(r => [r.revision, r.lifecycle]), [[1, 'active'], [2, 'active'], [4, 'finished']], 'a revision that could not be read is no moment');
  assert.deepEqual([...m.states(0)].sort(), [['a', 'working'], ['gone', 'pending'], ['kept', 'skipped']]);
  assert.deepEqual([...m.states(1)].sort(), [['a', 'working'], ['kept', 'skipped']], 'a task the report did not hold is absent, not pending');
  assert.deepEqual([...m.states(2)].sort(), [['a', 'done'], ['kept', 'skipped']]);
  assert.deepEqual([...m.states(9)], [['kept', 'skipped']]);
});

test('updates name what each report changed, and claim nothing about reports they do not reach', () => {
  const spans: Tasks = { a: [[3, 4, 'done', null], [2, 2, 'working', null], [1, 1, 'pending', null]], b: [[3, 4, 'blocked', null]], gone: [[1, 2, 'pending', null]] };
  const all = timelineUpdates(timelineMoments(data([0, 10, 20, 30], spans, { closed: [4] }), new Map()));
  assert.deepEqual(all.map(u => u.revision), [4, 3, 2, 1], 'newest first');
  assert.equal(all[0].closed, 'finished'); assert.deepEqual(all[0].changes, []);
  assert.deepEqual(all[1].changes, [{ id: 'a', status: 'done', before: 'working', asks: false }, { id: 'b', status: 'blocked', before: null, asks: false }]);
  assert.deepEqual([all[1].joined.length, all[1].removed], [1, 1]);
  assert.equal(all[3].started, 2); assert.deepEqual(all[3].changes, [], 'a task that starts pending is no change');
  // The same plan read from revision 2 on: how revision 2 came to be is not known.
  const part = timelineUpdates(timelineMoments(data([null, 10, 20, 30], spans, { oldest: 2 }), new Map()));
  assert.deepEqual(part.map(u => u.revision), [3]); assert.equal(part[0].started, null);
  const reopened = timelineUpdates(timelineMoments(data([0, 10, 20], { a: [[1, 3, 'pending', null]] }, { closed: [2] }), new Map()));
  assert.deepEqual(reopened.map(u => [u.revision, u.closed, u.reopened]), [[3, null, true], [2, 'finished', false], [1, null, false]]);
});

test('what changed around a report that could not be read is credited to no report', () => {
  const spans: Tasks = { a: [[4, 5, 'done', null], [1, 2, 'working', null]], b: [[5, 5, 'done', null], [4, 4, 'working', null], [1, 2, 'working', null]], late: [[4, 5, 'pending', null]] };
  const d = data([0, 10, null, 30, 40], spans), updates = timelineUpdates(timelineMoments(d, new Map()));
  assert.deepEqual(updates.map(u => [u.revision, u.gap, u.changes.map(c => c.id), u.joined, u.removed]), [[5, false, ['b'], [], 0], [4, true, [], [], 0], [1, false, ['a', 'b'], [], 0]]);
  assert.equal(timelineView(d)!.rows.find(r => r.id === 'a')!.done, null, 'the unread report may have finished it');
  assert.equal(timelineView(d)!.rows.find(r => r.id === 'b')!.done, START + 40 * MIN);
  // Passed together, only what is proven after the gap is named.
  const joined = joinUpdates([...updates].reverse())!;
  assert.deepEqual([joined.gap, joined.changes.map(c => c.id)], [true, ['b']]);
  assert.deepEqual(joinUpdates([updates[2], updates[1]])!.changes, []);
  // Nothing is different behind the gap: nothing to say.
  assert.deepEqual(timelineUpdates(timelineMoments(data([0, null, 20], { a: [[1, 3, 'working', null]] }), new Map())).map(u => u.revision), [1]);
  // A closed plan takes no report but the one that reopens it, so the report that shows it closed closed it.
  const closed = timelineUpdates(timelineMoments(data([0, null, 20], { a: [[3, 3, 'done', null], [1, 1, 'working', null]] }, { closed: [3] }), new Map()))[0];
  assert.deepEqual([closed.closed, closed.gap, closed.changes], ['finished', true, []]);
});

test('a row says when its task became done only while nothing later changed that', () => {
  const v = timelineView(data([0, 10, 20], { a: [[2, 3, 'done', null], [1, 1, 'working', null]], again: [[3, 3, 'working', null], [2, 2, 'done', null], [1, 1, 'pending', null]], always: [[1, 3, 'done', null]] }))!;
  const done = (id: string) => { const row = v.rows.find(r => r.id === id); return row && row.done !== null ? (row.done - START) / MIN : null; };
  assert.equal(done('a'), 10); assert.equal(done('again'), null);
  assert.equal(done('always'), null, 'done in every report shown: when is not known');
});

test('a moment says for whom a task waited and its time only where the reports prove them', () => {
  const minutes = (d: TimelineData, id = 'a') => { const m = timelineMoments(d, new Map()); return m.reports.map((_, i) => { const { ms } = m.task(i, id); return ms === null ? null : ms / MIN; }); };
  const story: Tasks = { a: [[6, 6, 'done', 's2'], [5, 5, 'working', 's2'], [4, 4, 'blocked', 's1', null, true], [2, 3, 'working', 's1'], [1, 1, 'pending', null]] };
  const d = data([0, 10, 15, 20, 30, 42], story), m = timelineMoments(d, new Map());
  assert.deepEqual(m.reports.map((_, i) => [m.task(i, 'a').asks, m.task(i, 'a').session]), [[false, null], [false, 's1'], [false, 's1'], [true, 's1'], [false, 's2'], [false, 's2']]);
  assert.deepEqual(minutes(d), [null, 0, 5, null, 0, 32], 'in progress without a break; done with its waits, like the present times');
  // Read from revision 3 on: since when it was in progress, and how long it all took, is not known.
  assert.deepEqual(minutes(data([null, null, 15, 20, 30, 42], { a: story.a.slice(0, 3).concat([[3, 3, 'working', 's1']]) }, { oldest: 3 })), [null, null, 0, null]);
  assert.deepEqual(minutes(data([0, 10, null, 30, 40], { a: [[5, 5, 'done', null], [4, 4, 'working', null], [1, 2, 'working', null]] })), [0, 10, null, null], 'a revision that is missing may hold an earlier start');
  assert.deepEqual(minutes(data([0, 10, 20, 30], { a: [[4, 4, 'done', null], [3, 3, 'working', null], [2, 2, 'done', null], [1, 1, 'working', null]] })), [0, 10, 0, 10], 'a second attempt has its own time');
  assert.deepEqual(minutes(data([null, 10, 20], { a: [[2, 3, 'done', null]] }, { oldest: 2 })), [null, null]);
});
