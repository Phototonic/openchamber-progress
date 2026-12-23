import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers/promises';
import { test } from 'node:test';
import type { TodayPlan } from '../../shared/today.ts';
import { TODAY_COPY, todayCopy } from '../../ui/page/today-copy.ts';
import { dayRange, TodayReading } from '../../ui/page/today-reading.ts';
import { parseHealth } from '../../ui/shared/adapter.ts';
import { HEALTH } from './fixtures.ts';
import { loadSurface, recordMenus, surfacePage, viewContext } from './guest.ts';

const HOUR = 3_600_000;
function inZone<T>(zone: string, run: () => T): T {
  const old = process.env.TZ; process.env.TZ = zone;
  try { return run(); } finally { if (old === undefined) delete process.env.TZ; else process.env.TZ = old; }
}

test('a day is the reader’s own, also when the clock changes', () => {
  const length = (day: 'today' | 'yesterday', now: string) => { const r = dayRange(day, Date.parse(now)); return [r.start, (Date.parse(r.end) - Date.parse(r.start)) / HOUR]; };
  inZone('Europe/Berlin', () => {
    assert.deepEqual(length('today', '2026-10-25T12:00:00.000Z'), ['2026-10-24T22:00:00.000Z', 25]);
    assert.deepEqual(length('yesterday', '2026-10-26T12:00:00.000Z'), ['2026-10-24T22:00:00.000Z', 25]);
    assert.deepEqual(length('today', '2026-03-29T12:00:00.000Z'), ['2026-03-28T23:00:00.000Z', 23]);
    assert.deepEqual(length('yesterday', '2026-01-01T00:30:00.000Z'), ['2025-12-30T23:00:00.000Z', 24]);
  });
  inZone('Pacific/Auckland', () => assert.deepEqual(length('today', '2026-06-01T13:00:00.000Z'), ['2026-06-01T12:00:00.000Z', 24]));
});

const STAMP = ['a', 'b', 'c'].map(c => c.repeat(64));
const scope = { owner: 'one', storeId: 'store', binding: { sourceId: 'src', verified: true }, source: 'src' };
const plan = (id: string, at: string): TodayPlan => ({ plan: id, revision: 1, cleanup: { state: 'visible', revision: 0 }, title: id, sessionId: 'S', directory: '/fixture/Alpha', lifecycle: 'active', reportedAt: at, closed: null,
  finished: [{ id: 'T1', title: 'Task', at, now: 'done' }], finishedCount: 1, finishedMore: 0, working: [], workingMore: 0, blocked: false, partial: false });
function reader(clock = { now: Date.parse('2026-05-12T12:00:00.000Z') }) {
  const calls: { query: Record<string, string>; answer: (extra: object, status?: number) => void }[] = []; let painted = 0;
  const reading = new TodayReading({ now: () => clock.now, changed: () => { painted++; }, service: () => ({ serviceRequest: q => new Promise(resolve => calls.push({ query: q.query!, answer: (extra, status = 200) => resolve({ status, body: JSON.stringify(status === 200 ? {
    protocolVersion: 2, schemaVersion: 2, planToday: 1, storeId: 'store', sourceBinding: { sourceId: 'src', verified: true }, start: q.query!.start, end: q.query!.end, readAt: '2026-05-12T12:00:00.000Z', stamp: STAMP[0],
    plans: [], nextCursor: null, otherSources: false, coverage: { complete: true, exhausted: true, skippedRecords: 0, reasons: [] }, work: {}, ...extra } : extra) }) })) }) });
  return { reading, calls, clock, get painted() { return painted; } };
}
const partial = { complete: false, exhausted: false, skippedRecords: 0, reasons: [] };

test('windows are shown together, and an unchanged day is asked for with its stamp and paints nothing', async () => {
  const f = reader();
  f.reading.read(scope, 'today'); f.reading.read(scope, 'today');
  assert.equal(f.calls.length, 1, 'one reading of a day at a time');
  const { start } = f.calls[0].query, at = new Date(Date.parse(start) + HOUR).toISOString();
  f.calls[0].answer({ plans: [plan('P-1', at)], nextCursor: 'next', coverage: partial }); await setImmediate();
  assert.deepEqual([f.calls[1].query.cursor, f.reading.of('today'), f.painted], ['next', null, 0]);
  f.calls[1].answer({ plans: [plan('P-2', at)], stamp: STAMP[1] }); await setImmediate();
  assert.deepEqual([f.reading.of('today')!.plans.map(p => p.plan), f.reading.of('today')!.complete, f.painted], [['P-1', 'P-2'], true, 1]);
  f.reading.read(scope, 'today');
  assert.equal(f.calls[2].query.known, STAMP[0], 'the stamp of the first window: anything newer is read again');
  f.calls[2].answer({ unchanged: true }); await setImmediate();
  assert.equal(f.painted, 1);
  f.reading.read(scope, 'today');
  f.calls[3].answer({ stamp: STAMP[2], plans: [plan('P-1', at), plan('P-2', at)] }); await setImmediate();
  assert.equal(f.painted, 1, 'a change elsewhere in the store repaints nothing either');
});

test('late replies, another account, a failure and midnight', async () => {
  const f = reader();
  f.reading.read(scope, 'today'); f.reading.read(scope, 'yesterday');
  f.calls[0].answer({}); await setImmediate();
  assert.equal(f.reading.of('today'), null, 'the reader had gone on to yesterday');
  f.calls[1].answer({}); await setImmediate();
  assert.ok(f.reading.of('yesterday'));
  f.reading.read(scope, 'yesterday'); f.calls[2].answer({ error: 'busy' }, 503); await setImmediate();
  assert.deepEqual([f.reading.failure?.kind, !!f.reading.of('yesterday'), f.painted], ['busy', true, 2]);
  f.reading.read(scope, 'yesterday'); f.calls[3].answer({ error: 'busy' }, 503); await setImmediate();
  assert.equal(f.painted, 2, 'the same failure is not painted again');
  f.reading.read(scope, 'yesterday'); f.calls[4].answer({ unchanged: true }); await setImmediate();
  assert.deepEqual([f.reading.failure, f.painted], [null, 3]);
  f.reading.read(scope, 'yesterday'); f.reading.retire(); f.calls[5].answer({ stamp: STAMP[2] }); await setImmediate();
  assert.equal(f.painted, 3, 'a hidden frame takes no answer');
  f.clock.now += 24 * HOUR;
  assert.equal(f.reading.of('yesterday'), null, 'after midnight yesterday is another day');
  f.clock.now -= 24 * HOUR;
  f.reading.read({ ...scope, owner: 'two' }, 'today');
  assert.equal(f.reading.of('yesterday'), null, 'nothing read for one account is held for another');
});

test('a reply for another store is refused, and a store that never ends is shown as incomplete', async () => {
  const f = reader();
  f.reading.read(scope, 'today'); f.calls[0].answer({ storeId: 'another' }); await setImmediate();
  assert.deepEqual([f.reading.failure?.kind, f.reading.of('today')], ['invalid', null]);
  f.reading.read(scope, 'today');
  for (let n = 1; n <= 64; n++) { f.calls[n].answer({ nextCursor: `c${n}`, coverage: partial }); await setImmediate(); }
  assert.deepEqual([f.calls.length, f.reading.of('today')!.complete], [65, false]);
});

test('the summary line states counts, lower bounds and what is unknown in every language', () => {
  const s = { tasks: { n: 1, exact: true }, plans: { n: 0, exact: true }, moving: { n: 3, exact: false }, quiet: 1, waiting: null, blocked: { n: 0, exact: true } };
  assert.equal(todayCopy('en').summary(s), '1 task finished. Right now: 3+ in progress (1 quiet), waiting for you unknown.');
  assert.equal(todayCopy('ru').summary(s), 'Завершено задач: 1. Сейчас: в работе 3+ (без недавних отчётов: 1), ждут вас: неизвестно.');
  assert.equal(todayCopy('zh-CN').summary(s), '已完成 1 个任务。目前：进行中 3+ 个（其中 1 个久无报告），等你处理的数量未知。');
  const keys = (o: object) => Object.keys(o).sort();
  for (const locale of ['ru', 'zh-CN'] as const) assert.deepEqual(keys(TODAY_COPY[locale]), keys(TODAY_COPY.en));
});

test('the Plans menu offers Today only with a service that announces it and a verified source', () => {
  const health = (extra: object) => parseHealth(JSON.stringify({ ...HEALTH, ...extra })).planToday;
  assert.deepEqual([health({}), health({ planToday: 2 }), health({ planToday: 1 }), health({ planToday: 1, ready: false })], [undefined, undefined, 1, undefined]);
  const rows = (flag: 1 | undefined, verified: boolean) => {
    const page = surfacePage(), { menus, stub } = recordMenus();
    const vc = viewContext({ health: { planToday: flag, planInsights: 1 }, read: { storeId: 'store', binding: { sourceId: 'src', verified }, plans: [] }, ui: { insightsPage: null, search: null, archived: false }, setUi() {} });
    loadSurface('page', { page, state: { selectionChanged() {} }, stubs: { 'ui/shared/primitives.ts': stub } }).internals.plansMenuMount(vc, page.root);
    return (menus.at(-1)?.items ?? []).map((i: { testId?: string }) => i.testId);
  };
  // The module realm has its own arrays.
  assert.equal(rows(1, true).join(), 'board-insights,board-today');
  assert.equal(rows(undefined, true).join(), 'board-insights');
  assert.equal(rows(1, false).join(), 'board-insights');
});
