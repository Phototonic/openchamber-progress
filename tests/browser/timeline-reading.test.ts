// The read behind a plan's timeline: when it is asked and when it is dropped, and, against the real service, what a refresh
// asks for and what it does when the reports it brings cannot be joined to the ones on screen.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { TimelinePage } from '../../shared/plan-timeline.ts';
import { planTimeline as serve, parseTimelineRequest } from '../../service/plan-timeline.ts';
import { parsePlansPage } from '../../ui/shared/adapter.ts';
import type { ReadingState } from '../../ui/shared/model.ts';
import type { TimelineVisit } from '../../ui/shared/timeline-model.ts';
import type * as timeline from '../../ui/shared/timeline-reading.ts';
import type { ViewContext } from '../../ui/shared/view-context.ts';
import { timelineFixture } from '../fixtures/plan-timeline.ts';
import { createPage } from './fake-page.ts';
import { P1, plansPage } from './fixtures.ts';
import { viewContext } from './guest.ts';
import { loadUi } from './ui-modules.ts';

const plan = { ...parsePlansPage(JSON.stringify(plansPage([P1]))).data[0], revision: 2 };
const settle = async () => { for (let i = 0; i < 40; i++) await Promise.resolve(); };

/** The timeline of one plan whose every change repaints at once, also while hidden: harsher than the frame, which skips hidden background paints. */
function frame() {
  const ui = loadUi('ui/shared/timeline-reading.ts'), { page } = ui, view = ui.exports as typeof timeline;
  const binding = { sourceId: plan.sourceId, verified: true };
  let state = {} as ReadingState, paints = 0, shown = true;
  const f = {
    page, asked: [] as Record<string, string>[], hold: null as Promise<void> | null,
    get paints() { return paints; }, get state() { return state.timeline!; },
    /** Another view of the plan is on screen. */
    leave() { shown = false; f.paint(); }, back() { shown = true; f.paint(); },
    paint() {
      if (++paints > 50) throw Error('The timeline repaints without end');
      page.body.replaceChildren();
      if (!shown) return;
      const reading = { ...state, current: () => state, remember: (p: object) => { state = { ...state, ...p }; }, set: (p: object) => { state = { ...state, ...p }; f.paint(); } };
      const got = view.planTimeline(viewContext({
        reading, read: { storeId: 'store', binding }, health: { planTimeline: 1 }, invalidate: () => f.paint(),
        service: (current: () => boolean) => ({ serviceRequest: async (request: { query: Record<string, string> }) => {
          if (!current()) throw Error('Retired read');
          f.asked.push(request.query); await f.hold;
          const reply: TimelinePage = { protocolVersion: 2, schemaVersion: 2, planTimeline: 1, storeId: 'store', sourceBinding: binding, source: plan.sourceId, plan: plan.id, cleanupRev: plan.cleanup?.revision ?? 0, revision: 2, from: 2, oldest: 1, next: null,
            reports: [2, 1].map(revision => ({ revision, reportedAt: new Date(revision * 60_000).toISOString(), lifecycle: 'active' as const })), tasks: [], rewired: [], runs: null };
          return { status: 200, body: JSON.stringify(reply) };
        } }),
      }), plan, null)!;
      const block = page.el('section'); block.dataset.testid = 'timeline'; block.dataset.timeline = ''; block.dataset.loading = String(got.loading);
      page.body.append(block);
    },
  };
  return f;
}

test('showing the timeline reads it once and later repaints read nothing', async () => {
  const f = frame(); f.paint(); await settle();
  assert.equal(f.asked.length, 1); assert.equal(f.state.data?.revision, 2);
  f.paint(); await settle();
  assert.equal(f.asked.length, 1);
});

test('a hidden frame never repeats its read, however often it is repainted, and reads once when it is visible again', async () => {
  const f = frame();
  f.page.show(false);
  f.paint(); await settle();
  const paints = f.paints;
  await settle();
  assert.equal(f.paints, paints, 'a dropped read asks for no repaint while hidden');
  for (let i = 0; i < 5; i++) { f.paint(); await settle(); }
  assert.deepEqual([f.asked.length, f.paints], [0, paints + 5]);
  f.page.show(true); await settle();
  assert.equal(f.asked.length, 1); assert.equal(f.state.data?.revision, 2);
  assert.equal(f.paints, paints + 7, 'one repaint starts the read and one shows it');
});

test('a reply that lands while the frame is hidden is dropped and asked again once', async () => {
  const f = frame();
  let release = () => {}; f.hold = new Promise(r => { release = r; });
  f.paint(); await settle();
  assert.equal(f.asked.length, 1);
  f.page.show(false); release(); await settle();
  assert.deepEqual([f.state.data, f.asked.length], [null, 1]);
  f.page.show(true); await settle();
  assert.equal(f.asked.length, 2); assert.equal(f.state.data?.revision, 2);
});

test('leaving the timeline drops its read without a loop, and coming back reads again', async () => {
  const f = frame();
  let release = () => {}; f.hold = new Promise(r => { release = r; });
  f.paint(); await settle();
  f.leave(); release(); await settle();
  const paints = f.paints;
  await settle();
  assert.deepEqual([f.asked.length, f.paints, f.state.loading], [1, paints, null]);
  f.back(); await settle();
  assert.equal(f.asked.length, 2); assert.equal(f.state.data?.revision, 2);
});

/** The timeline of a plan in a real store. Each call reads what is due and gives what was asked and what is on screen then. */
function reader(f: ReturnType<typeof timelineFixture>) {
  const page = createPage(), { planTimeline } = loadUi('ui/shared/timeline-reading.ts', { page }).exports as typeof timeline;
  const shown = page.el('div'); shown.dataset.timeline = ''; page.body.append(shown);
  const asked: [from: number, after: number][] = [], state: { timeline?: TimelineVisit } = {};
  const reading = { get timeline() { return state.timeline; }, current: () => state, remember: (next: object) => Object.assign(state, next), set: (next: object) => Object.assign(state, next) };
  const request = async ({ query }: { query?: Record<string, string> }) => {
    const r = parseTimelineRequest(new URLSearchParams(query));
    asked.push([r.from, r.after]);
    return { status: 200, headers: {}, body: JSON.stringify(serve(f.store, r)) };
  };
  const vc = { reading, read: { storeId: f.store.list().storeId, binding: { sourceId: f.source.id, verified: true } }, env: { view: { fresh: true } }, health: { planTimeline: 1 }, invalidate() {}, service: () => ({ serviceRequest: request }) } as unknown as ViewContext<unknown>;
  return async () => {
    asked.length = 0;
    const plan = { key: 'plan', id: f.plan, sourceId: f.source.id, revision: f.revision() } as Parameters<typeof planTimeline>[1];
    planTimeline(vc, plan, null);
    for (let i = 0; i < 50 && state.timeline!.loading; i++) await new Promise(resolve => setImmediate(resolve));
    return { asked: [...asked], data: state.timeline!.data! };
  };
}

test('a refresh reads down to the newest report on screen, and the window again when the clock was set back', async () => {
  const f = timelineFixture();
  try {
    f.report(60, { op: 'start', title: 'Clock', items: [{ id: 'x', kind: 'task', title: 'X', status: 'working' }, { id: 'y', kind: 'task', title: 'Y' }] });
    f.change(50, { id: 'y', status: 'working' });
    const read = reader(f);
    assert.deepEqual((await read()).asked, [[2, 1]]);
    f.change(40, { id: 'y', status: 'done' });
    const next = await read();
    assert.deepEqual([next.asked, next.data.reports.map(r => r.revision)], [[[3, 2]], [3, 2, 1]]);
    // x is finished in a report dated before the one on screen, which the new read then skips.
    f.change(55, { id: 'x', status: 'done' });
    const back = await read();
    assert.deepEqual(back.asked, [[4, 3], [4, 1]]);
    assert.deepEqual(back.data.reports.map(r => r.revision), [4, 1]);
    assert.deepEqual(back.data.tasks.get('x')!.spans.map(s => s.slice(0, 3)), [[4, 4, 'done'], [1, 1, 'working']]);
  } finally { f.cleanup(); }
});
