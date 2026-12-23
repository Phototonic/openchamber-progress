import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { TimelinePage } from '../../shared/plan-timeline.ts';
import { parsePlansPage } from '../../ui/shared/adapter.ts';
import type { ReadingState } from '../../ui/shared/model.ts';
import type * as timeline from '../../ui/shared/timeline-reading.ts';
import type { FakeElement } from './fake-page.ts';
import { P1, plansPage } from './fixtures.ts';
import { viewContext } from './guest.ts';
import { loadUi } from './ui-modules.ts';

const plan = { ...parsePlansPage(JSON.stringify(plansPage([P1]))).data[0], revision: 2 };
const settle = async () => { for (let i = 0; i < 40; i++) await Promise.resolve(); };

/** History of one plan whose every change repaints at once, also while hidden: harsher than the frame, which skips hidden background paints. */
function frame() {
  const ui = loadUi('ui/shared/timeline-reading.ts'), { page } = ui, view = ui.exports as typeof timeline;
  const binding = { sourceId: plan.sourceId, verified: true };
  let state = {} as ReadingState, paints = 0, shown = true;
  const f = {
    page, asked: [] as Record<string, string>[], hold: null as Promise<void> | null,
    get paints() { return paints; }, get state() { return state.timeline!; },
    block: () => page.document.querySelector('[data-testid="history-timeline-view"]') as FakeElement | null,
    /** Another view of the plan is on screen. */
    leave() { shown = false; f.paint(); }, back() { shown = true; f.paint(); },
    paint() {
      if (++paints > 50) throw Error('The timeline repaints without end');
      page.body.replaceChildren();
      if (!shown) return;
      const reading = { ...state, current: () => state, remember: (p: object) => { state = { ...state, ...p }; }, set: (p: object) => { state = { ...state, ...p }; f.paint(); } };
      const got = view.historyTimeline(viewContext({
        reading, read: { storeId: 'store', binding }, health: { planTimeline: 1 }, invalidate: () => f.paint(),
        service: (current: () => boolean) => ({ serviceRequest: async (request: { query: Record<string, string> }) => {
          if (!current()) throw Error('Retired read');
          f.asked.push(request.query); await f.hold;
          const reply: TimelinePage = { protocolVersion: 2, schemaVersion: 2, planTimeline: 1, storeId: 'store', sourceBinding: binding, source: plan.sourceId, plan: plan.id, cleanupRev: plan.cleanup?.revision ?? 0, revision: 2, from: 2, oldest: 1, next: null,
            reports: [2, 1].map(revision => ({ revision, reportedAt: new Date(revision * 60_000).toISOString(), lifecycle: 'active' as const })), tasks: [], runs: null };
          return { status: 200, body: JSON.stringify(reply) };
        } }),
      }), plan, null)!;
      for (const part of [got.choice, got.body]) if (part) page.body.append(part as unknown as FakeElement);
    },
    choose() { (page.document.querySelector('[data-testid="history-timeline"] button') as unknown as FakeElement).click(); },
  };
  return f;
}

test('choosing the timeline reads it once and later repaints read nothing', async () => {
  const f = frame(); f.paint();
  assert.equal(f.block(), null); assert.equal(f.asked.length, 0);
  f.choose(); await settle();
  assert.equal(f.asked.length, 1); assert.equal(f.state.data?.revision, 2);
  f.paint(); await settle();
  assert.equal(f.asked.length, 1);
});

test('a hidden frame never repeats its read, however often it is repainted, and reads once when it is visible again', async () => {
  const f = frame(); f.paint();
  f.page.show(false);
  f.choose(); await settle();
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
  const f = frame(); f.paint();
  let release = () => {}; f.hold = new Promise(r => { release = r; });
  f.choose(); await settle();
  assert.equal(f.asked.length, 1);
  f.page.show(false); release(); await settle();
  assert.deepEqual([f.state.data, f.asked.length], [null, 1]);
  f.page.show(true); await settle();
  assert.equal(f.asked.length, 2); assert.equal(f.state.data?.revision, 2);
});

test('leaving the timeline drops its read without a loop, and coming back reads again', async () => {
  const f = frame(); f.paint();
  let release = () => {}; f.hold = new Promise(r => { release = r; });
  f.choose(); await settle();
  f.leave(); release(); await settle();
  const paints = f.paints;
  await settle();
  assert.deepEqual([f.asked.length, f.paints, f.state.loading], [1, paints, null]);
  f.back(); await settle();
  assert.equal(f.asked.length, 2); assert.equal(f.state.data?.revision, 2);
});
