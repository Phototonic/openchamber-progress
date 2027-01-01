import assert from 'node:assert/strict';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import { createProgressServer } from '../../service/server.ts';
import { blockedTiming } from '../../service/blocked-timing.ts';
import { planTimeline } from '../../service/plan-timeline.ts';
import { TIMELINE_LIMITS, waitsOf, type TimelineRequest, type WaitMarks } from '../../shared/plan-timeline.ts';
import { LIMITS } from '../../shared/progress.ts';
import { USER_CANCEL_ACTOR } from '../../shared/user-cancel.ts';
import { joinTimeline, pageData, parseTimelinePage, timelineView, type TimelineData } from '../../ui/shared/timeline-model.ts';
import { timelineFixture, timelineStory } from '../fixtures/plan-timeline.ts';

type Fixture = ReturnType<typeof timelineFixture>;
const request = (f: Fixture, over: Partial<TimelineRequest> = {}): TimelineRequest => {
  const revision = over.revision ?? f.revision();
  return { storeId: f.store.list().storeId, binding: { sourceId: f.source.id, verified: true }, source: f.source.id, plan: f.plan, cleanupRev: 0, revision, from: revision, after: 1, ...over };
};
const read = (f: Fixture, over: Partial<TimelineRequest> = {}) => { const r = request(f, over); return parseTimelinePage(JSON.stringify(planTimeline(f.store, r)), r); };
/** Every page, as the guest reads them. */
const all = (f: Fixture) => {
  let joined: TimelineData | null = null, from: number | null = f.revision(), pages = 0;
  while (from !== null) { const page = read(f, { from }); joined = joinTimeline(joined, pageData(page)); from = page.next; pages++; }
  return { data: joined!, pages };
};
const fails = (code: string, run: () => unknown) => assert.throws(run, (e: { code?: string }) => e.code === code, code);

test('the service announces the timeline and answers one plan with its reports, states and runs', async () => {
  const f = timelineStory(), server = createProgressServer(f.store, 'fixture-only');
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  try {
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`, headers = { authorization: 'Bearer fixture-only' };
    assert.equal((await (await fetch(`${base}/health`, { headers })).json()).planTimeline, 1);
    const r = request(f), params = (o: object) => new URLSearchParams(Object.entries({ ...o, binding: JSON.stringify(r.binding) }).map(([k, v]) => [k, String(v)]));
    const get = async (o: object) => { const reply = await fetch(`${base}/v1/plan-timeline?${params(o)}`, { headers }); return { status: reply.status, body: await reply.text() }; };
    const ok = await get(r);
    assert.equal(ok.status, 200, ok.body);
    const page = parseTimelinePage(ok.body, r);
    assert.equal(page.next, null);
    assert.deepEqual(page.reports.map(x => x.revision), Array.from({ length: r.revision }, (_, i) => r.revision - i));
    assert.equal(page.tasks.some(t => t.id === 'docs'), false, 'a task that never moved is left out');
    const screen = page.tasks.find(t => t.id === 'screen')!;
    assert.deepEqual(screen.spans.map(s => s[2]), ['done', 'working', 'working', 'blocked', 'working', 'pending']);
    assert.equal(screen.spans.find(s => s[2] === 'blocked')![4], 'Waiting for the icon set');
    assert.deepEqual(page.runs!.rows.map(x => [x.child, x.state, x.description]), [['ses-checker', 'failed', 'Check the export screen'], ['ses-writer', 'succeeded', 'Write the export service']]);
    assert.equal((await get({ ...r, extra: 1 })).status, 404, 'an unknown parameter is refused like on every route');
    assert.equal((await get({ ...r, from: r.revision + 1 })).status, 400);
    assert.equal((await get({ ...r, after: r.revision + 1 })).status, 400);
    assert.equal((await get({ ...r, storeId: 'another-store' })).status, 409);
    assert.equal((await get({ ...r, cleanupRev: 1 })).status, 409);
    assert.equal((await get({ ...r, revision: r.revision + 1, from: r.revision + 1 })).status, 409);
    assert.equal((await get({ ...r, plan: 'missing' })).status, 404);
  } finally { server.close(); server.closeAllConnections(); f.cleanup(); }
});

test('a session used again shows under each task only the run it had for that task', () => {
  const drawn = (between: boolean, how: 'background' | 'foreground' | 'link') => {
    const f = timelineFixture(), worker = f.session('ses-worker');
    const task = (id: string, status = 'pending') => ({ id, title: `Task ${id}`, kind: 'task', status });
    // A call in the background returns at once and one in the foreground after its run. Only then is the assignment recorded.
    const call = (start: number, end: number, id: string, name: string) => {
      const assign = () => how === 'link' ? f.report(start - 1, { op: 'link', child: worker.sessionId, assign: [...new Set(['one', id])] }, f.actor, worker) : f.bind(start, how === 'foreground' ? end - 0.5 : start - 0.5, worker, id);
      if (how === 'foreground') { f.run(worker, start, end, name); assign(); } else { assign(); f.run(worker, start, end, name); }
    };
    try {
      f.report(60, { op: 'start', title: 'Export', items: [task('one', 'working'), task('two')] });
      call(59, 45, 'one', 'First');
      if (between) f.change(44, { id: 'one', status: 'done' }, { id: 'two', status: 'working' });
      call(43, 30, 'two', 'Second');
      f.change(28, { id: 'one', status: 'done' }, { id: 'two', status: 'done' });
      const page = read(f), v = timelineView(pageData(page))!;
      return { runs: Object.fromEntries(v.rows.map(r => [r.id, r.runs.map(b => b.run.description)])), loose: v.loose.length, reports: [...page.reports].reverse().map(r => [r.reportedAt, r.assignedAt].map(at => at && (f.now - Date.parse(at)) / 60_000)) };
    } finally { f.cleanup(); }
  };
  for (const how of ['background', 'foreground', 'link'] as const) {
    assert.deepEqual(drawn(true, how).runs, { one: ['First'], two: ['Second'] }, how);
    // Without a report between them the session was still assigned to the first task too. No run is left without its task.
    const { runs, loose } = drawn(false, how);
    assert.deepEqual([runs, loose], [{ one: ['First', 'Second'], two: ['Second'] }, 0], how);
  }
  // An automatic assignment keeps the time of the report before it, and says when its call was made.
  for (const how of ['background', 'foreground'] as const) assert.deepEqual(drawn(false, how).reports, [[60, undefined], [60, 59], [60, 43], [28, undefined]], how);
  assert.deepEqual(drawn(false, 'link').reports, [[60, undefined], [58, undefined], [42, undefined], [28, undefined]]);
});

test('calls side by side that return out of order keep their own times', () => {
  const f = timelineFixture(), early = f.session('ses-early'), late = f.session('ses-late');
  try {
    f.report(60, { op: 'start', title: 'Export', items: ['one', 'two', 'three'].map(id => ({ id, title: id, kind: 'task', status: 'working' })) });
    f.run(late, 58, 50, 'Before'); f.bind(58, 49, late, 'one');
    f.run(early, 40, 20, 'Long'); f.run(late, 39, 30, 'Short');
    f.bind(39, 29, late, 'two'); f.bind(40, 19, early, 'three');
    const page = read(f), v = timelineView(pageData(page))!;
    assert.deepEqual(page.reports.map(r => r.assignedAt && (f.now - Date.parse(r.assignedAt)) / 60_000), [40, 39, 58, undefined]);
    assert.deepEqual(Object.fromEntries(v.rows.map(r => [r.id, r.runs.map(b => b.run.description)])), { one: ['Before', 'Short'], two: ['Short'], three: ['Long'] });
  } finally { f.cleanup(); }
});

test('a clock set back gives a run the same tasks wherever a page ends', () => {
  const f = timelineFixture(), worker = f.session('ses-worker'), ids = ['one', 'two', 'three'];
  try {
    f.report(60, { op: 'start', title: 'Export', items: ids.map(id => ({ id, title: id, kind: 'task', status: 'working' })) });
    f.run(worker, 55, 45, 'Before'); f.run(worker, 40, 35, 'Later');
    for (const id of ids) f.bind(20, 19, worker, id);
    f.report(30, { op: 'change', changes: [{ id: 'one', status: 'done' }] });
    const runs = (d: TimelineData) => Object.fromEntries(timelineView(d)!.rows.map(r => [r.id, r.runs.map(b => b.run.description)])), whole = runs(pageData(read(f)));
    assert.deepEqual(whole, Object.fromEntries(ids.map(id => [id, ['Before', 'Later']])), 'calls after the next report are not used');
    for (const at of [2, 3, 4]) assert.deepEqual(runs(joinTimeline(pageData(read(f, { after: at })), pageData(read(f, { from: at })))!), whole, `page ends at ${at}`);
  } finally { f.cleanup(); }
});

test('sorting tasks into a group that waits for nothing changes no prerequisite, and a task that was away is known again', () => {
  const f = timelineFixture(), task = (id: string, dependencies: string[] = [], more: object = {}) => ({ id, kind: 'task', title: id, dependencies, ...more }), group = (id: string, dependencies: string[] = [], more: object = {}) => ({ id, kind: 'group', title: id, dependencies, ...more });
  try {
    f.report(60, { op: 'start', title: 'Export', items: [task('api'), task('ship', ['api']), task('away', ['api'])] });
    f.report(50, { op: 'revise', items: [group('g'), task('api', [], { parentId: 'g' }), task('ship', ['api'], { parentId: 'g' })] });
    f.report(40, { op: 'revise', items: [group('g'), group('h', [], { parentId: 'g' }), task('api', [], { parentId: 'g' }), task('ship', ['api'], { parentId: 'h' }), task('away', ['api'])] });
    assert.deepEqual(read(f).rewired, []);
    // Here the newest revision of the reply does not hold it: nothing ties it to the reply before.
    assert.deepEqual(read(f, { from: 2 }).rewired, [['away', 1]]);
    f.report(30, { op: 'revise', items: [group('g', ['away']), group('h', [], { parentId: 'g' }), task('api', [], { parentId: 'g' }), task('ship', ['api'], { parentId: 'h' }), task('away')] });
    assert.deepEqual(read(f).rewired.sort(), [['api', 3], ['away', 3], ['ship', 3]], 'a group further out counts');
  } finally { f.cleanup(); }
});

test('the prerequisites of a task are compared as sets, however deep its groups lie', () => {
  const marks: WaitMarks = new Map(), group = (id: string, parentId: string | null, dependencies: string[]) => ({ id, kind: 'group', parentId, dependencies }), task = (parentId: string | null, dependencies: string[]) => ({ id: 'x', kind: 'task', parentId, dependencies });
  const of = (...items: Parameters<typeof waitsOf>[0]) => waitsOf(items, marks).get('x');
  const known = of(group('g', null, ['a', 'b']), task('g', ['c', 'd']));
  assert.equal(of(task('h', ['d', 'c', 'c']), group('h', 'g', ['b', 'a']), group('g', null, ['a']), group('other', null, ['z'])), known, 'order, repeats and the groups themselves do not count');
  for (const items of [[group('g', null, ['a']), task('g', ['c', 'd'])], [group('g', null, ['a', 'b']), task('g', ['c'])], [group('g', null, ['a', 'b']), task(null, ['c', 'd'])], [task(null, ['a', 'b', 'c', 'd'])], [group('g', null, ['c', 'd']), task('g', ['a', 'b'])]]) assert.notEqual(of(...items), known);
  assert.equal(of(task('gone', ['a'])), of(task(null, ['a'])));
  const circle = () => of(group('g', 'h', []), group('h', 'g', []), task('g', []));
  assert.notEqual(circle(), circle(), 'groups in each other prove nothing');
  // Written out, the prerequisites around these tasks would be two hundred times as long as the plan.
  const deep = [...Array.from({ length: 480 }, (_, n) => group(`g${n}`, n ? `g${n - 1}` : null, Array.from({ length: 16 }, (_, k) => `t${(n * 7 + k * 31) % 500}`))), ...Array.from({ length: 500 }, (_, n) => ({ id: `t${n}`, kind: 'task', parentId: `g${479 - n % 50}`, dependencies: [] }))];
  const first = waitsOf(deep, marks);
  assert.deepEqual([first.size, waitsOf(deep.toReversed(), marks).get('t7') === first.get('t7')], [500, true]);
  assert.ok([...first.values()].every(text => text.length < 80));
});

test('the timeline says until when a task or group had other prerequisites', () => {
  const f = timelineFixture(), task = (id: string, dependencies: string[] = [], more: object = {}) => ({ id, kind: 'task', title: id, dependencies, ...more }), group = (dependencies: string[] = []) => ({ id: 'g', kind: 'group', title: 'g', dependencies });
  try {
    f.report(60, { op: 'start', title: 'Export', items: [group(), task('api'), task('docs'), task('ship', ['api']), task('steady', ['api', 'ship'])] });
    f.change(50, { id: 'api', status: 'done' });
    f.report(40, { op: 'revise', items: [group(), task('api', [], { status: 'done' }), task('names'), task('docs', ['names']), task('ship'), task('steady', ['ship', 'api'], { title: 'Renamed' })] });
    f.change(30, { id: 'names', status: 'working' });
    f.report(20, { op: 'revise', items: [group(['api']), task('api', [], { status: 'done' }), task('names', [], { status: 'working' }), task('docs', ['names']), task('ship', [], { parentId: 'g' }), task('steady', ['api', 'ship'])] });
    f.change(10, { id: 'names', status: 'done' });
    const page = read(f);
    assert.deepEqual([...page.rewired].sort(), [['docs', 2], ['ship', 4]]);
    assert.equal(page.tasks.some(t => t.id === 'docs'), false, 'also for a task that kept one state');
    assert.deepEqual(read(f, { from: 4 }).rewired.sort(), [['docs', 2], ['ship', 2]]);
    assert.deepEqual(read(f, { after: 5 }).rewired, []);
  } finally { f.cleanup(); }
});

test('a reply stays below what the service may send, whatever the plan holds', () => {
  const size = (page: object) => Buffer.byteLength(JSON.stringify(page)), many = (set: number, more: object) => Array.from({ length: 1000 }, (_, n) => ({ id: `t${set}-${n}`, kind: 'task', title: `${n} ${'x'.repeat(190)}`, ...more }));
  const f = timelineFixture(), { db } = f.store;
  /** Revisions written as the store keeps them; a request of this size comes in chunks. */
  const write = (revision: number, items: object[]) => { for (const table of ['plans', 'revisions']) db.prepare(`UPDATE ${table} SET snapshot=json_set(snapshot,'$.items',json(?)) WHERE ${table === 'plans' ? 'id' : 'plan'}=? AND revision=?`).run(JSON.stringify(items), f.plan, revision); };
  try {
    f.report(60, { op: 'start', title: 'Many', items: [{ id: 'a', kind: 'task', title: 'A' }] });
    for (let n = 1; n < 6; n++) f.change(60 - n, { id: 'a', status: n % 2 ? 'working' : 'pending' });
    // Every revision has other tasks, none of which ever moves.
    for (let n = 1; n <= 6; n++) write(n, many(n, { status: 'pending', dependencies: [] }));
    const first = read(f);
    assert.ok(size(first) < LIMITS.responseBytes && first.next !== null, `${size(first)} bytes, then a next reply`);
    const { data } = all(f);
    assert.deepEqual([data.reports.length, data.tasks.size], [6, 6000]);
    // Gaps cut the one state of many tasks into spans. They come along when an older revision does not hold those tasks.
    const cut = timelineFixture();
    try {
      cut.report(100, { op: 'start', title: 'Gaps', items: [{ id: 'a', kind: 'task', title: 'A' }] });
      for (let n = 1; n < 60; n++) cut.change(100 - n, { id: 'a', status: n % 2 ? 'working' : 'pending' });
      for (let n = 2; n <= 60; n++) for (const table of n === 60 ? ['plans', 'revisions'] : ['revisions']) cut.store.db.prepare(`UPDATE ${table} SET snapshot=json_set(snapshot,'$.items',json(?)) WHERE ${table === 'plans' ? 'id' : 'plan'}=? AND revision=?`).run(n % 2 ? '[{"id":7}]' : JSON.stringify(many(0, { status: 'done', dependencies: [] })), cut.plan, n);
      let from: number | null = 60, pages = 0;
      while (from !== null) { const page = read(cut, { from }); assert.ok(size(page) <= LIMITS.responseBytes, `${size(page)} bytes from ${from}`); from = page.next; pages++; }
      assert.ok(pages > 1 && pages < 20, `${pages} replies`);
    } finally { cut.cleanup(); }
    // One revision alone is too large: its words are shorter, its facts are all there.
    const blocker = (n: number) => ({ category: 'external', reason: `${n} ${'等'.repeat(500)}`, reporterSessionId: f.actor.sessionId, attributedSessionId: f.actor.sessionId, mode: 'direct', reportedAt: new Date(0).toISOString(), reportedRevision: 6, validAtRevision: 6 });
    write(6, many(6, {}).map((item, n) => ({ ...item, status: 'blocked', blocker: blocker(n) })));
    const page = read(f), at = page.tasks.find(t => t.id === 't6-7')!;
    assert.ok(size(page) <= LIMITS.responseBytes, `${size(page)} bytes`);
    assert.equal(page.tasks.filter(t => t.spans[0]![2] === 'blocked').length, 1000);
    assert.match(at.spans[0]![4]!, /^7 等+…$/);
    // A control character is six bytes in the reply.
    write(6, many(6, {}).map((item, n) => ({ ...item, status: 'blocked', blocker: { ...blocker(n), reason: `${n} ${'\u0001'.repeat(500)}` } })));
    const odd = read(f);
    assert.ok(size(odd) <= LIMITS.responseBytes, `${size(odd)} bytes`);
    assert.match(odd.tasks.find(t => t.id === 't6-7')!.spans[0]![4]!, /^7 +…$/);
  } finally { f.cleanup(); }
});

test('replies share one revision and join into the same timeline whatever the page', () => {
  const f = timelineFixture();
  try {
    f.report(400, { op: 'start', title: 'Long', items: [{ id: 'a', kind: 'task', title: 'A' }, { id: 'b', kind: 'task', title: 'B', status: 'working' }] });
    for (let i = 1; i < 300; i++) f.change(400 - i, { id: 'a', status: i % 40 < 20 ? 'working' : 'blocked' });
    const first = read(f);
    assert.equal(first.reports.length, TIMELINE_LIMITS.snapshots);
    assert.equal(first.next, 300 - TIMELINE_LIMITS.snapshots + 1);
    assert.equal(read(f, { from: first.next! }).runs, null, 'runs come with the first reply only');
    const { data, pages } = all(f);
    assert.equal(pages, 3);
    assert.deepEqual(data.reports.map(r => r.revision), Array.from({ length: 300 }, (_, i) => 300 - i));
    assert.deepEqual(data.tasks.get('b')!.spans, [[1, 300, 'working', null]]);
    const spans = data.tasks.get('a')!.spans;
    for (let i = 1; i < spans.length; i++) assert.equal(spans[i][1], spans[i - 1][0] - 1, 'spans neither overlap nor leave a hole');
    assert.equal(spans.length, 16);
    // A refresh asks only for what is new, down to the revision it already has.
    f.change(50, { id: 'a', status: 'done' });
    const next = read(f, { after: 300 });
    assert.deepEqual([next.reports.map(r => r.revision), next.next], [[301, 300], null]);
    assert.deepEqual(joinTimeline(pageData(next), data)!.tasks, all(f).data.tasks);
  } finally { f.cleanup(); }
});

test('a revision that is missing, damaged, oversized or out of order is left out and never bridged', () => {
  const f = timelineFixture();
  try {
    f.report(60, { op: 'start', title: 'Gaps', items: [{ id: 'a', kind: 'task', title: 'A', status: 'working' }] });
    for (let i = 1; i < 12; i++) f.change(60 - i, { id: 'a', status: 'working' });
    const { db } = f.store;
    db.exec('PRAGMA foreign_keys=OFF');
    db.prepare('DELETE FROM revisions WHERE plan=? AND revision=3').run(f.plan);
    db.prepare("UPDATE revisions SET snapshot='{}' WHERE plan=? AND revision=5").run(f.plan);
    db.prepare("UPDATE revisions SET snapshot=json_set(snapshot,'$.padding',?) WHERE plan=? AND revision=7").run('x'.repeat(TIMELINE_LIMITS.snapshotBytes), f.plan);
    db.prepare("UPDATE revisions SET snapshot=json_set(snapshot,'$.reportedAt',?) WHERE plan=? AND revision=9").run(new Date(f.now + 1e9).toISOString(), f.plan);
    const page = read(f);
    assert.deepEqual(page.reports.map(r => r.revision), [12, 11, 10, 8, 6, 4, 2, 1]);
    assert.equal(page.oldest, 1); assert.equal(page.next, null);
    assert.deepEqual(page.tasks[0].spans.map(s => s.slice(0, 2)), [[10, 12], [8, 8], [6, 6], [4, 4], [1, 2]]);
    const view = timelineView(pageData(page))!;
    assert.deepEqual(view.silences.map(s => s.why), ['gap', 'gap', 'gap', 'gap']);
    assert.deepEqual(view.rows[0].stretches.map(s => s.end), ['gap', 'gap', 'gap', 'gap', 'last']);
    db.prepare('DELETE FROM revisions WHERE plan=?').run(f.plan);
    assert.deepEqual([read(f).reports, read(f).tasks, read(f).runs], [[], [], null]);
  } finally { f.cleanup(); }
});

test('large snapshots end a reply at the byte bound and every page still moves on', () => {
  const f = timelineFixture();
  try {
    f.report(60, { op: 'start', title: 'Large', items: [{ id: 'a', kind: 'task', title: 'A', status: 'working' }] });
    for (let i = 1; i < 8; i++) f.change(60 - i, { id: 'a', status: 'working' });
    f.store.db.prepare("UPDATE revisions SET snapshot=json_set(snapshot,'$.padding',?) WHERE plan=?").run('x'.repeat(3 * 1024 * 1024), f.plan);
    const { data, pages } = all(f);
    assert.equal(pages, 7);
    assert.deepEqual(data.tasks.get('a')!.spans, [[1, 8, 'working', null]]);
  } finally { f.cleanup(); }
});

test('a task blocked overnight has the same length here as its blocked time in the List', () => {
  const f = timelineFixture();
  try {
    f.report(700, { op: 'start', title: 'Overnight', items: [{ id: 'a', kind: 'task', title: 'A', status: 'working' }, { id: 'b', kind: 'task', title: 'B' }] });
    f.change(640, { id: 'a', status: 'blocked', blocker: { reason: 'Waiting for an answer' } });
    f.change(100, { id: 'b', status: 'working' });
    f.change(5, { id: 'b', status: 'done' });
    const detail = f.store.detail(f.source.id, f.plan), last = new Date(detail.plan.reportedAt);
    const { kind, since } = blockedTiming(f.store, detail, last).items.a;
    const row = timelineView(all(f).data)!.rows.find(r => r.id === 'a')!;
    assert.equal(kind, 'exact');
    assert.deepEqual(row.stretches.filter(s => s.kind === 'blocked').map(s => [s.from, s.to]), [[Date.parse(since), last.getTime()]]);
    assert.equal(row.blocked, last.getTime() - Date.parse(since));
    assert.equal(row.blocked, 635 * 60_000);
  } finally { f.cleanup(); }
});

test('a cancellation by the reader is not a report, and a deleted plan is gone', () => {
  const f = timelineFixture();
  try {
    f.report(60, { op: 'start', title: 'Cancelled', items: [{ id: 'a', kind: 'task', title: 'A', status: 'working' }] });
    f.change(50, { id: 'a', status: 'working' });
    f.store.db.prepare("UPDATE revisions SET actor=?,snapshot=json_set(snapshot,'$.lifecycle','cancelled') WHERE plan=? AND revision=2").run(JSON.stringify(USER_CANCEL_ACTOR), f.plan);
    assert.deepEqual([read(f).reports[0].lifecycle, read(f).reports[0].user, read(f).reports[1].user], ['cancelled', true, undefined]);
    f.store.db.exec('PRAGMA foreign_keys=OFF');
    f.store.db.prepare('DELETE FROM plans WHERE id=?').run(f.plan);
    fails('not-found', () => read(f, { revision: 2 }));
  } finally { f.cleanup(); }
});

test('a blocked span says when the plan’s own session waited for the person, and only then', () => {
  const f = timelineFixture();
  try {
    f.report(60, { op: 'start', title: 'Asks', items: [{ id: 'a', kind: 'task', title: 'A', status: 'working' }] });
    f.change(50, { id: 'a', status: 'blocked', blocker: { category: 'decision', reason: 'Which one?' } });
    f.change(45, { id: 'a', status: 'blocked', blocker: { category: 'decision', reason: 'Which one?' } });
    f.change(40, { id: 'a', status: 'blocked', blocker: { category: 'external', reason: 'Which one?' } });
    f.change(30, { id: 'a', status: 'blocked', blocker: { category: 'review' } });
    f.change(20, { id: 'a', status: 'blocked' }); // the service keeps the annotation
    const spans = () => all(f).data.tasks.get('a')!.spans.map(s => [...s.slice(0, 3), ...s.slice(4)]);
    assert.deepEqual(spans(), [[5, 6, 'blocked', null, true], [4, 4, 'blocked', 'Which one?'], [2, 3, 'blocked', 'Which one?', true], [1, 1, 'working']]);
    // A plan whose session is itself a sub-agent waits for its parent, not for the person.
    f.store.db.prepare("UPDATE sessions SET actor=json_set(actor,'$.parentId','ses-parent') WHERE id=?").run(f.actor.sessionId);
    assert.ok(spans().every(s => s[4] === undefined));
  } finally { f.cleanup(); }
});
