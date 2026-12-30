import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Status } from '../../shared/progress.ts';
import type { PlanDetail } from '../../ui/shared/model.ts';
import type * as header from '../../ui/shared/plan-header.ts';
import type * as replay from '../../ui/shared/plan-replay.ts';
import type { TimelineData } from '../../ui/shared/timeline-model.ts';
import type { TimelineReading } from '../../ui/shared/timeline-reading.ts';
import { createPage, type FakeElement } from './fake-page.ts';
import { loadUi } from './ui-modules.ts';

const START = Date.parse('2026-03-02T08:00:00.000Z'), MIN = 60_000;
type Spans = [number, number, Status][];
const data = (minutes: number[], tasks: Record<string, Spans>): TimelineData => ({
  revision: minutes.length, oldest: 1, rewired: new Map(), runs: null, reports: minutes.map((m, i) => ({ revision: i + 1, reportedAt: new Date(START + m * MIN).toISOString(), lifecycle: 'active' as const })).reverse(),
  tasks: new Map(Object.entries(tasks).map(([id, spans]) => [id, { id, title: id, spans: spans.map(([a, b, s]) => [a, b, s, null] as [number, number, Status, null]) }])),
});
const detail = (revision: number, items: Record<string, Status>): PlanDetail => ({ key: 'k', revision, contributions: [], links: [], items: Object.entries(items).map(([id, status]) => ({ id, title: id, kind: 'task', status })) }) as PlanDetail;
/** Four reports, ten minutes apart: a is done in the third, b begins there, c only waits, d joins in the second. */
const FIRST = data([0, 10, 20, 40], { a: [[3, 4, 'done'], [1, 2, 'working']], b: [[3, 4, 'working'], [1, 2, 'pending']], d: [[2, 4, 'pending']] });
const NOW = detail(4, { a: 'done', b: 'working', c: 'pending', d: 'pending' });

function strip(reduced = false) {
  const page = createPage(), matchMedia = () => ({ matches: reduced, addEventListener() {}, removeEventListener() {} });
  Object.assign(page.window, { matchMedia });
  const ui = loadUi('ui/shared/plan-replay.ts', { page, globals: { matchMedia } });
  const { PlanReplay } = ui.exports as typeof replay, { progressLine } = loadUi('ui/shared/plan-header.ts', { page }).exports as typeof header;
  const r = new PlanReplay(), shown: (string | null)[] = [], states: (Record<string, string | undefined> | null)[] = [], picked: string[] = [];
  let reading: TimelineReading | null = { scope: 's', data: FIRST, loading: false, failure: null, rows: 60, retry() {}, more() {} }, current: PlanDetail | null = NOW, lifecycle = 'active';
  const f = {
    asks: true, spoken: [] as string[], camera: [] as string[], /** The tasks out of view. */ away: [] as string[], pills: [] as (string | null)[], changes: (_: unknown) => {},
    page, r, shown, states, picked, moment: null as { statusOf(id: string): string | undefined; label: string } | null,
    set(over: { reading?: Partial<TimelineReading> | null; detail?: PlanDetail | null; lifecycle?: string }) {
      if (over.reading !== undefined) reading = over.reading && { ...reading!, ...over.reading };
      if (over.detail !== undefined) current = over.detail;
      if (over.lifecycle) lifecycle = over.lifecycle;
      return f.paint();
    },
    paint(map = true) {
      r.beginPaint(); page.body.replaceChildren();
      const facts = { summary: { done: 1, total: 4, remaining: 3, skipped: 0, working: 1, blocked: 0, percent: 25 }, pending: 2, tasks: null }, line = progressLine(facts, 'en');
      page.body.append(line.root as unknown as FakeElement);
      if (map) {
        const got = r.paint({ timeline: reading, plan: { lifecycle: lifecycle as 'active', revision: 4 }, detail: current, locale: 'en', pick: id => { picked.push(id); }, history() {}, progress: { line, facts }, pill: s => { f.pills.push(s); }, asks: f.asks, say: text => { f.spoken.push(text); },
          show: m => { if (m?.changed) f.changes(m.changed); shown.push(m?.label ?? null); states.push(m && Object.fromEntries(['a', 'b', 'c', 'd'].map(id => [id, m.statusOf(id)]))); return true; },
          camera: {
            begin: () => { f.camera.push('begin'); }, release: () => { f.camera.push('release'); }, home: ms => { f.camera.push(`home ${ms}`); }, moves: groups => groups.map(ids => ids.some(id => f.away.includes(id))),
            show: (ids, ms) => { f.camera.push(`show ${ids} ${ms > 0 ? 'gently' : 'at once'}`); },
          } });
        f.moment = got.moment;
        if (got.strip) page.body.append(got.strip as unknown as FakeElement);
      }
      r.endPaint();
      return f;
    },
    at: (id: string) => page.document.querySelector(`[data-testid="${id}"]`) as FakeElement,
    range(value?: number) { const n = f.at('replay-range') as FakeElement & { value: string }; if (value !== undefined) { n.value = String(value); n.fire('input', {}); } return n; },
    frame(ms: number) { page.advance(ms); page.flushFrames(); },
    /** The change named beside the time, and the report's place as the range says it. */
    said: () => f.at('replay-count').textContent, place: () => /update \d of \d/.exec(f.range().getAttribute('aria-valuetext')!)?.[0] ?? '',
    done: () => f.at('counts').querySelector('strong')!.textContent,
  };
  return f.paint();
}

test('the handle shows the last report at or before it: map, count and lanes', () => {
  const f = strip();
  assert.equal(f.at('replay-title').textContent, 'How it’s going');
  assert.deepEqual([f.at('strip-lane-a').dataset.state, f.at('strip-lane-b').dataset.state], ['done', 'working']);
  f.range(300);
  assert.equal(f.said(), '1 task added');
  assert.deepEqual(f.states.at(-1), { a: 'working', b: 'pending', c: 'pending', d: 'pending' });
  assert.match(f.at('replay-title').textContent, /^As of /);
  assert.equal(f.place(), 'update 2 of 4');
  assert.equal(f.done(), '0');
  assert.deepEqual([f.at('strip-lane-a').dataset.state, f.at('strip-lane-b').dataset.state], ['working', 'pending']);
  assert.match(f.range().getAttribute('aria-valuetext')!, /As of .*update 2 of 4.*0 of 4 done/);
  f.range(100);
  assert.equal(f.states.at(-1)!.d, undefined, 'a task the plan did not hold yet');
  assert.equal(f.states.at(-1)!.c, 'pending', 'a task the timeline leaves out kept its one state');
  const patches = f.shown.length; f.range(110);
  assert.equal(f.shown.length, patches, 'the same report is not drawn again');
  f.at('replay-now').click();
  assert.deepEqual([f.shown.at(-1), f.done(), f.r.rewound], [null, '1', false]);
});

test('playing winds back, gives every change its time, holds the last one and offers itself again', () => {
  const f = strip(), told: string[] = [], pulses: unknown[] = [];
  f.changes = c => pulses.push(c);
  f.at('replay-play').click();
  assert.equal(f.at('replay-play').getAttribute('aria-label'), 'Pause');
  f.frame(0); f.frame(375);
  assert.deepEqual([f.said(), f.range().value, f.r.rewound], ['', '500', true], 'half way back: nothing is said yet');
  const before = f.range().getAttribute('aria-valuetext'), spent = new Map<string, number>();
  let handle = -1, ms = 375;
  for (f.frame(375); f.r.rewound && ms < 20_000; ms += 50) {
    f.frame(50);
    if (!f.r.rewound) break;
    assert.ok(Number(f.range().value) >= handle, 'the handle never goes back'); handle = Number(f.range().value);
    if (told.at(-1) !== f.said()) told.push(f.said());
    spent.set(f.said(), (spent.get(f.said()) ?? 0) + 50);
  }
  assert.deepEqual(told, ['Plan started with 3 tasks', '1 task added', 'a Done +1'], 'the report that changed nothing leaves the last change standing');
  for (const [words, time] of spent) assert.ok(time >= 500, `${words}: ${time}`);
  assert.ok(spent.get('a Done +1')! >= 1000 && ms > 5500 && ms < 12_500, `${ms}`);
  assert.equal(f.range().getAttribute('aria-valuetext'), before === null ? null : 'Now', 'it is told when it is over, not while it plays');
  assert.deepEqual(pulses, [{ ids: ['d'], done: [] }, { ids: ['a', 'b'], done: ['a'] }], 'a change is pointed at once, and only once');
  assert.deepEqual([f.r.rewound, f.page.pendingFrames, f.page.pendingTimers(), f.shown.at(-1)], [false, 0, 0, null]);
  assert.deepEqual([f.at('replay-play').getAttribute('aria-label'), f.at('replay-play').textContent], ['Play again', 'Play again']);
  f.range(300);
  assert.deepEqual([f.at('replay-play').getAttribute('aria-label'), f.at('replay-play').textContent], ['Replay', '']);
});

test('the map is led to each change before it comes, and home at the end; a reader who scrolls has taken over', () => {
  const play = (f: ReturnType<typeof strip>, until = 20_000) => { let ms = 0; for (; ms < until && (f.r.rewound || ms < 100); ms += 50) f.frame(50); return ms; };
  const f = strip();
  f.camera.length = 0;
  f.at('replay-play').click(); f.frame(0);
  play(f);
  assert.deepEqual(f.camera, ['begin', 'show a gently', 'show d gently', 'show a,b gently', 'home 500'], 'first what is under way, then the added task, then the one the words name');
  // Scrubbing never moves it; back at now it is put back.
  f.camera.length = 0; f.range(300); f.range(100);
  assert.deepEqual(f.camera, []);
  f.range(1000);
  assert.deepEqual(f.camera, ['home 500'], 'without a replay this finds nothing to put back');
  f.camera.length = 0;
  f.at('replay-play').click(); f.frame(0); play(f, 1000);
  f.page.window.fire('wheel', {});
  assert.equal(f.camera.at(-1), 'release');
});

test('a repaint keeps playing, a pause stays, and leaving the map ends it', () => {
  const f = strip();
  f.at('replay-play').click(); f.frame(0); f.frame(750);
  while (f.said() !== '1 task added') f.frame(50);
  const at = Number(f.range().value);
  f.paint(); f.frame(50); f.frame(50);
  assert.ok(Number(f.range().value) >= at, 'on from where it was');
  while (f.said() !== 'a Done +1') f.frame(50);
  f.at('replay-play').click(); f.frame(5000);
  assert.deepEqual([f.said(), f.place(), f.page.pendingFrames], ['a Done +1', 'update 3 of 4', 0]);
  f.at('replay-play').click(); f.frame(0); f.frame(50);
  assert.equal(f.said(), 'a Done +1', 'it goes on from the handle, without winding back');
  f.paint(false);
  assert.deepEqual([f.r.rewound, f.page.pendingFrames, f.page.pendingTimers()], [false, 0, 0]);
  f.paint(); assert.equal(f.moment, null, 'coming back shows the plan as it is');
});

test('a hidden frame ends the replay in place', () => {
  const f = strip();
  f.at('replay-play').click(); f.frame(0); f.frame(2100);
  f.page.show(false); f.r.retire();
  assert.deepEqual([f.r.rewound, f.page.pendingFrames, f.shown.at(-1)], [false, 0, null]);
});

test('new reports leave the reader at the report they wound back to', () => {
  const f = strip(); f.range(300);
  // The list moves on first; the timeline follows.
  f.set({ detail: detail(5, { a: 'done', b: 'done', c: 'pending', d: 'pending' }) });
  assert.equal(f.moment!.statusOf('a'), 'working');
  // While the tasks of the new revision are read, the ones that never changed are still counted, and named in the same order.
  const count = () => /\d of \d done/.exec(f.range().getAttribute('aria-valuetext')!)?.[0];
  f.set({ detail: null });
  assert.equal(count(), '0 of 4 done');
  f.set({ detail: detail(5, { a: 'done', b: 'done', d: 'pending' }) });
  assert.equal(count(), '0 of 4 done', 'also one the newest report removed');
  f.set({ reading: { data: data([0, 10, 20, 40, 80], { a: [[3, 5, 'done'], [1, 2, 'working']], b: [[5, 5, 'done'], [3, 4, 'working'], [1, 2, 'pending']], d: [[2, 5, 'pending']] }) } });
  assert.equal(f.place(), 'update 2 of 5');
  assert.equal(f.moment!.statusOf('a'), 'working');
  assert.equal(f.range().value, '125', 'the handle stands at the same report on the longer scale');
  f.set({ reading: { scope: 'another plan' } });
  assert.equal(f.moment, null);
});

test('reduced motion goes from change to change and never animates', () => {
  const f = strip(true), pulses: unknown[] = []; f.changes = c => pulses.push(c);
  const name = () => f.at('replay-play').getAttribute('aria-label');
  assert.equal(name(), 'First update', 'from now the button goes to the first report');
  for (const words of ['Plan started with 3 tasks', '1 task added', 'a Done +1', '']) {
    f.spoken.length = 0; f.at('replay-play').click();
    assert.deepEqual([f.said(), f.page.pendingFrames, name(), f.at('replay-play').title], [words, 0, words ? 'Next update' : 'First update', words ? 'Next update' : 'First update']);
    assert.equal(f.spoken.length, 1, 'each press says once where it went');
    assert.ok(words ? f.spoken[0].startsWith('As of ') && f.spoken[0].includes(words) : f.spoken[0] === 'Now', f.spoken[0]);
  }
  assert.deepEqual([f.r.rewound, pulses], [false, []], 'after the last change comes the plan as it is');
});

test('going back to now is said once; the slider and a replay that plays say nothing', () => {
  const f = strip();
  f.range(300); f.at('replay-play').click(); f.frame(0); f.frame(700); f.at('replay-play').click();
  assert.deepEqual(f.spoken, []);
  f.at('replay-now').click();
  assert.deepEqual(f.spoken, ['Now']);
});

test('a replay keeps up with reports that arrive while it winds back', () => {
  const f = strip(), told: string[] = [];
  f.at('replay-play').click(); f.frame(0); f.frame(300);
  f.set({ detail: detail(6, { a: 'done', b: 'done', c: 'pending', d: 'working' }), reading: { data: data([0, 10, 20, 40, 80, 95], { a: [[3, 6, 'done'], [1, 2, 'working']], b: [[5, 6, 'done'], [3, 4, 'working'], [1, 2, 'pending']], d: [[6, 6, 'working'], [2, 5, 'pending']] }) } });
  let first = 0;
  for (let ms = 300; f.r.rewound && ms < 30_000; ms += 50) {
    f.frame(50);
    if (f.said() && told.at(-1) !== f.said()) { told.push(f.said()); if (f.said().startsWith('a Done')) first = Number(f.range().value); }
  }
  assert.deepEqual(told, ['Plan started with 3 tasks', '1 task added', 'a Done +1', 'b Done', 'd In progress']);
  assert.ok(Math.abs(first - 211) < 15, `on the longer scale: ${first}`);
});

test('a key that stops a replay leaves nothing of it standing, also at the report it showed', () => {
  for (const key of ['Home', 'PageDown', 'PageUp']) {
    const f = strip();
    f.at('replay-play').click(); f.frame(0); f.frame(750); f.frame(50);
    assert.equal(f.said(), 'Plan started with 3 tasks');
    f.range().fire('keydown', { key });
    assert.deepEqual([f.at('replay-now').hidden, f.place(), f.page.pendingFrames], [false, 'update 1 of 4', 0], key);
  }
});

test('lanes the reader scrolled during a replay stay where they are when it ends', () => {
  const f = strip(), homes: unknown[] = [], lanes = f.page.document.querySelector('.ap-strip-lanes') as FakeElement & { scrollTo(o: unknown): void; scrollTop: number };
  lanes.scrollTo = o => { homes.push(o); };
  const play = (scroll: number) => { f.at('replay-play').click(); f.frame(0); for (let ms = 0; f.r.rewound && ms < 20_000; ms += 50) { f.frame(50); if (ms === scroll) { f.page.window.fire('wheel', {}); lanes.scrollTop = 7; } } };
  play(-1); assert.equal(homes.length, 1);
  play(200); assert.deepEqual([homes.length, lanes.scrollTop], [1, 7]);
});

test('a plan read again from the start, in another session, begins at now', () => {
  const f = strip(); f.range(300);
  f.set({ reading: { data: null, loading: true } });
  f.set({ reading: { data: FIRST, loading: false } });
  assert.deepEqual([f.r.rewound, f.moment], [false, null]);
});

test('where earlier reports are missing the strip does not claim the plan’s first one', () => {
  const f = strip(), cut = data([0, 10, 20, 40], { a: [[3, 4, 'done'], [1, 2, 'working']] });
  assert.equal(f.at('replay-play').title, 'Watch the plan from its first report');
  cut.revision += 5; cut.oldest += 5; cut.reports = cut.reports.map(r => ({ ...r, revision: r.revision + 5 }));
  for (const span of cut.tasks.get('a')!.spans) { span[0] += 5; span[1] += 5; }
  f.set({ reading: { scope: 'cut', data: cut }, detail: detail(9, { a: 'done' }) });
  assert.equal(f.at('replay-play').title, 'Watch the plan from the oldest report shown here');
  f.range(300);
  assert.match(f.range().getAttribute('aria-valuetext')!, /update 2 of the last 4/);
});

test('the state word, the words and the live facts follow the moment as its report proves it', () => {
  const f = strip();
  const asked = data([0, 10, 20, 30, 40], { a: [[5, 5, 'done'], [4, 4, 'working'], [2, 3, 'blocked'], [1, 1, 'working']] });
  asked.tasks.get('a')!.spans[2] = [2, 3, 'blocked', null, 'Which one?', true];
  asked.reports = asked.reports.map(r => r.revision === 5 ? { ...r, lifecycle: 'finished' as const } : r);
  f.page.body.classList.add('ap');
  f.set({ reading: { scope: 'asked', data: asked }, detail: detail(5, { a: 'done' }) });
  const seen = (value: number) => { f.range(value); return [f.pills.at(-1), f.said(), f.page.body.hasAttribute('data-past')]; };
  assert.deepEqual(seen(300), ['waiting-for-you', 'a Needs you', true]);
  assert.deepEqual(seen(550), ['waiting-for-you', 'update 3 of 5', true], 'a report without a change says its place');
  assert.deepEqual(seen(800), ['in-progress', 'a In progress', true]);
  f.asks = false; f.paint();
  assert.deepEqual(seen(300), ['blocked', 'a Blocked', true], 'another OpenCode’s plan does not wait for this reader');
  f.at('replay-now').click();
  assert.deepEqual([f.pills.at(-1), f.page.body.hasAttribute('data-past')], [null, false]);
});

test('keys move by reports, by a tenth and to the ends', () => {
  const f = strip(), press = (key: string) => { f.range().fire('keydown', { key }); return f.place(); };
  assert.deepEqual(['ArrowLeft', 'ArrowLeft', 'ArrowRight', 'Home', 'PageUp', 'End'].map(press), ['update 3 of 4', 'update 2 of 4', 'update 3 of 4', 'update 1 of 4', 'update 1 of 4', '']);
});

test('lanes choose their task and hold one Tab stop', () => {
  const f = strip(), lanes = () => [f.at('strip-lane-a'), f.at('strip-lane-b')];
  assert.deepEqual(lanes().map(n => n.tabIndex), [0, -1]);
  lanes()[0].focus(); lanes()[0].fire('keydown', { key: 'ArrowDown' });
  assert.deepEqual(lanes().map(n => n.tabIndex), [-1, 0]);
  lanes()[1].click(); assert.deepEqual(f.picked, ['b']);
  f.r.select('b'); assert.deepEqual(lanes().map(n => n.getAttribute('aria-pressed')), ['false', 'true']);
});

test('without anything to draw there is no strip, and its place is held only while it is read', () => {
  const f = strip(), shape = () => f.at('plan-strip')?.dataset.state ?? (f.at('plan-strip') ? 'drawn' : null);
  assert.equal(shape(), 'drawn');
  f.set({ reading: { data: null, loading: true } }); assert.equal(shape(), 'loading');
  f.set({ reading: { data: null, loading: false, failure: { kind: 'unavailable', code: 'http-503', message: '' } } }); assert.equal(shape(), null);
  f.set({ reading: { data: data([0], { a: [[1, 1, 'working']] }), loading: false } }); assert.equal(shape(), null, 'one report');
  f.set({ reading: { data: data([0, 10], {}), loading: false } }); assert.equal(shape(), null, 'no work reported');
  f.set({ reading: { loading: true } }); assert.equal(shape(), 'loading', 'a newer report may bring some');
  f.set({ reading: null }); assert.equal(shape(), null, 'an older service');
});

test('replay waits until every task’s state is known, and a closed plan says so', () => {
  const h = strip(); h.set({ reading: { scope: 'fresh' }, detail: null });
  assert.equal((h.at('replay-play') as unknown as { disabled: boolean }).disabled, true);
  h.set({ detail: NOW, lifecycle: 'completed' });
  assert.equal((h.at('replay-play') as unknown as { disabled: boolean }).disabled, false);
  assert.equal(h.at('replay-title').textContent, 'How it went');
  h.range(300); assert.equal(h.at('replay-now').textContent, 'Back to the end');
});

test('a window that was read again shows no earlier report until every task it leaves out is known', () => {
  const f = strip();
  f.range(300);
  assert.equal(f.states.at(-1)!.c, 'pending');
  // The clock was set back: only the newest and the first report are left, and between them d alone changed. Its reply names neither
  // b, which it named before, nor c.
  const again = { ...data([0, 10, 20, 30, 40], { a: [[5, 5, 'done'], [1, 1, 'working']], d: [[5, 5, 'pending']] }), oldest: 1 };
  again.reports = again.reports.filter(r => r.revision === 5 || r.revision === 1);
  f.set({ reading: { data: again } });
  assert.deepEqual([f.moment, (f.range() as unknown as { disabled: boolean }).disabled], [null, true], 'b is not said to be missing from the plan');
  f.set({ detail: detail(5, { a: 'done', b: 'pending', c: 'pending', d: 'pending' }) }); f.range(100);
  assert.deepEqual(f.states.at(-1), { a: 'working', b: 'pending', c: 'pending', d: undefined });
  assert.match(f.range().getAttribute('aria-valuetext')!, /0 of 3 done/);
});

test('a state from before the window that was read again is not taken for the one in it', () => {
  const f = strip();
  // More reports than one window holds came in between; c, which only waited, is done in all that are left.
  const later = { ...data([0, 0, 0, 0, 0, 50, 60, 70], { b: [[8, 8, 'done'], [6, 7, 'working']] }), oldest: 6 };
  later.reports = later.reports.filter(r => r.revision >= 6);
  later.tasks.set('a', { id: 'a', title: 'a', spans: [[7, 8, 'done', null], [6, 6, 'working', null]] }); later.tasks.set('d', { id: 'd', title: 'd', spans: [[7, 8, 'done', null], [6, 6, 'pending', null]] });
  f.set({ reading: { data: later } }); f.range(100);
  assert.equal(f.r.rewound, false, 'what c was in these reports is not known yet');
  f.set({ detail: detail(8, { a: 'done', b: 'done', c: 'done', d: 'done' }) }); f.range(100);
  assert.deepEqual(f.states.at(-1), { a: 'working', b: 'working', c: 'done', d: 'pending' });
});

test('an update of History opens the map at that report', () => {
  const f = strip(); f.paint(false);
  f.r.goTo('s', 2); f.paint();
  assert.equal(f.place(), 'update 2 of 4');
  f.paint(false); f.r.goTo('s', 4); f.paint();
  assert.equal(f.moment, null, 'the last report is the plan as it is');
});
