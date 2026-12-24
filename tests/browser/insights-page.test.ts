import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers/promises';
import { test } from 'node:test';
import { loadSurface, surfacePage, viewContext } from './guest.ts';

test('Insights coalesces page changes, including a hidden visit, while measurements are in flight', async () => {
  const plans = Array.from({ length: 18 }, (_, index) => ({ id: String(index), lifecycle: 'finished', revision: 1, sourceId: 'source' }));
  const pending: (() => void)[] = [];
  const requested: string[] = [];
  const page = surfacePage(), { hooks, internals } = loadSurface('page', { page, state: {
    derivedBoard: () => ({ plans }),
    readPlanInsights: (_: unknown, request: { plan: string }) => {
      requested.push(request.plan);
      return new Promise<null>(resolve => pending.push(() => resolve(null)));
    },
  } });
  const paint = () => page.root.replaceChildren(internals.insightsPage(vc, () => null, () => {}, () => { left++; }));
  let left = 0;
  const vc = viewContext({
    ui: { insightsPage: 0 }, read: { storeId: 'store', binding: {} }, invalidate: paint,
    setUi(patch: { insightsPage: number }) { Object.assign(vc.ui, patch); paint(); },
  });
  const press = (id: string) => page.root.querySelector(`[data-testid="${id}"] button`)!.click();
  paint();
  press('insights-back');
  assert.equal(left, 1, 'the page says how it is left');
  for (let i = 0; i < 4; i++) {
    press('insights-next');
    press('insights-previous');
  }
  hooks.retire('hidden');
  vc.setUi({ insightsPage: 12 });
  assert.deepEqual(requested, plans.slice(0, 6).map(p => p.id));
  pending.splice(0).forEach(resolve => resolve());
  await setImmediate();
  assert.deepEqual(requested.slice(6), plans.slice(12).map(p => p.id), 'only the latest page is admitted');
  press('insights-previous');
  hooks.retire('hidden');
  pending.splice(0).forEach(resolve => resolve());
  await setImmediate();
  assert.equal(requested.length, 12, 'a hidden page cannot issue queued reads');
});

// The Insights page paints neither the selectable rows nor the Tidy panel, so the two Plans menu entries that
// need them leave Insights first; otherwise the panel and its focus request would surface only later.
for (const entry of ['plans-select', 'tidy-open'] as const) test(`${entry} leaves the Insights page before it acts`, () => {
  const events: string[] = [];
  const vc = viewContext({
    health: { planCleanup: 1, planInsights: 1 }, read: {}, ui: { insightsPage: 0, search: null },
    setUi(patch: { insightsPage: number | null }) { Object.assign(vc.ui, patch); events.push(`ui:${vc.ui.insightsPage}`); },
    requestTidy() { events.push(`tidy:${vc.ui.insightsPage}`); },
  });
  const page = surfacePage(), { internals } = loadSurface('page', { page, state: {
    selectionChanged: () => { events.push(`select:${vc.ui.insightsPage}:${internals.selection.mode}`); },
  } });
  assert.equal(internals.plansMenuMount(vc, page.root), true);
  page.root.hook('plans-trigger')!.click();
  page.root.hook(entry)!.click();
  assert.equal(vc.ui.insightsPage, null, 'the Insights page is left');
  assert.deepEqual(events, entry === 'tidy-open' ? ['ui:null', 'tidy:null'] : ['ui:null', 'select:null:true']);
});

// A selection kept while Insights opens still shows its bar in the shared header; Archive, Restore and Delete
// open a confirmation that only the board list paints, so they leave Insights first too.
for (const action of ['archive', 'restore', 'delete'] as const) test(`selection ${action} leaves the Insights page before it acts`, () => {
  const events: string[] = [];
  const vc = viewContext({
    health: { planCleanup: 1, planInsights: 1 }, read: {}, ui: { insightsPage: 0, search: null, archived: action !== 'archive' },
    setUi(patch: { insightsPage: number | null }) { Object.assign(vc.ui, patch); events.push(`ui:${vc.ui.insightsPage}`); },
    requestSelection(a: string) { events.push(`${a}:${vc.ui.insightsPage}`); },
  });
  const { internals } = loadSurface('page', { state: { selectionChanged() {}, selectionScope: () => 'scope' } }), { selection } = internals;
  selection.reconcile('scope', [{ key: 'plan', lifecycle: 'finished' }], false); selection.mode = true; selection.selectAll();
  const bar = internals.selectionControl(vc);
  assert.ok(bar);
  bar.querySelector(`[data-testid="selection-${action}"] button`).click();
  assert.deepEqual(events, ['ui:null', `${action}:null`]);
});
