import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers/promises';
import { test } from 'node:test';
import { pageFunction, pageHook } from './page-hooks.ts';

test('Insights coalesces page changes, including a hidden visit, while measurements are in flight', async () => {
  const plans = Array.from({ length: 18 }, (_, index) => ({ id: String(index), lifecycle: 'finished', revision: 1, sourceId: 'source' }));
  const pending: (() => void)[] = [];
  const requested: string[] = [];
  const buttons = new Map<string, () => void>();
  const node = () => ({ append() {} });
  const retiring = { retire() {} };
  const globals = {
    insightLabels: { en: {} }, ownerOf: () => 'owner', derivedBoard: () => ({ plans }),
    insightPage: null, insightBatchPending: false, el: node, testid: (n: unknown) => n, loadingBlock: node,
    button: (_: unknown, id: string, _label: string, click: () => void) => buttons.set(id, click),
    readPlanInsights: (_: unknown, request: { plan: string }) => {
      requested.push(request.plan);
      return new Promise<null>(resolve => pending.push(() => resolve(null)));
    },
    libraryHead: () => null, plansMenu: null,
    captures: retiring, reporting: retiring, boardMap: retiring, search: { hidden() {} },
    insightsPage: undefined as unknown as (context: typeof vc) => void,
  };
  const vc = {
    env: { locale: 'en' }, ui: { insightsPage: 0 }, read: { storeId: 'store', binding: {} },
    service: () => ({}),
    invalidate() { globals.insightsPage(vc); },
    setUi(patch: { insightsPage: number }) { Object.assign(vc.ui, patch); globals.insightsPage(vc); },
  };
  pageFunction('insightsPage', globals);
  const retire = pageHook('retire', globals);
  globals.insightsPage(vc);
  for (let i = 0; i < 4; i++) {
    buttons.get('insights-next')!();
    buttons.get('insights-previous')!();
  }
  retire('hidden');
  vc.setUi({ insightsPage: 12 });
  assert.deepEqual(requested, plans.slice(0, 6).map(p => p.id));
  pending.splice(0).forEach(resolve => resolve());
  await setImmediate();
  assert.deepEqual(requested.slice(6), plans.slice(12).map(p => p.id), 'only the latest page is admitted');
  buttons.get('insights-previous')!();
  retire('hidden');
  pending.splice(0).forEach(resolve => resolve());
  await setImmediate();
  assert.equal(requested.length, 12, 'a hidden page cannot issue queued reads');
});

// The Insights page paints neither the selectable rows nor the Tidy panel, so the two Plans menu entries that
// need them leave Insights first; otherwise the panel and its focus request would surface only later.
for (const entry of ['plans-select', 'tidy-open'] as const) test(`${entry} leaves the Insights page before it acts`, () => {
  let options: { items: { id: string; testId?: string }[]; onSelect: (id: string) => void } | undefined;
  const events: string[] = [];
  const vc = {
    env: { locale: 'en' }, health: { planCleanup: 1, planInsights: 1 }, read: {}, ui: { insightsPage: 0 as number | null, search: null as unknown }, cleanup: { pending: false }, failure: null,
    setUi(patch: { insightsPage: number | null }) { Object.assign(vc.ui, patch); events.push(`ui:${vc.ui.insightsPage}`); },
    requestTidy() { events.push(`tidy:${vc.ui.insightsPage}`); },
  };
  const selection = { mode: false, clear() {} };
  const globals: Record<string, unknown> = {
    tidyCopy: () => ({ plansMenu: 'Plans menu', archiveClosed: 'Archive closed plans…', deleteArchived: 'Delete archived plans permanently…' }),
    selectionCopy: () => ({ select: 'Select plans' }), insightLabels: { en: { title: 'Insights' } },
    boardEpoch: 0, selection, selectionChanged: () => { events.push(`select:${vc.ui.insightsPage}:${selection.mode}`); }, bulkCleanupAvailable: () => true, plansMenu: null,
    moreMenu: (o: typeof options) => { options = o; return { setOptions: (next: typeof options) => { options = next; }, mount() {}, close() {}, dispose() {}, refresh() {}, root: {} }; },
  };
  pageFunction('showingInsights', globals);
  pageFunction('leaveInsights', globals);
  pageFunction('plansMenuMount', globals);
  assert.equal((globals.plansMenuMount as (v: unknown, p: unknown) => boolean)(vc, {}), true);
  const id = options!.items.find(i => i.testId === entry)!.id;
  options!.onSelect(id);
  assert.equal(vc.ui.insightsPage, null, 'the Insights page is left');
  assert.deepEqual(events, entry === 'tidy-open' ? ['ui:null', 'tidy:null'] : ['ui:null', 'select:null:true']);
});

// A selection kept while Insights opens still shows its bar in the shared header; Archive, Restore and Delete
// open a confirmation that only the board list paints, so they leave Insights first too.
for (const action of ['archive', 'restore', 'delete'] as const) test(`selection ${action} leaves the Insights page before it acts`, () => {
  let onAction: ((action: string) => void) | undefined;
  const events: string[] = [];
  const vc = {
    env: { locale: 'en' }, health: { planCleanup: 1, planInsights: 1 }, read: {}, ui: { insightsPage: 0 as number | null, search: null as unknown, archived: false }, cleanup: { pending: false }, failure: null,
    setUi(patch: { insightsPage: number | null }) { Object.assign(vc.ui, patch); events.push(`ui:${vc.ui.insightsPage}`); },
    requestSelection(a: string) { events.push(`${a}:${vc.ui.insightsPage}`); },
  };
  const selection = { mode: true, snapshot: () => ({}) };
  const globals: Record<string, unknown> = {
    selection, selectionChanged() {}, boardEpoch: 0, bulkCleanupAvailable: () => true, selectionScope: () => 'scope',
    selectionBar: (_s: unknown, _l: unknown, _a: unknown, _c: unknown, run: typeof onAction) => { onAction = run; return {}; },
  };
  pageFunction('showingInsights', globals);
  pageFunction('leaveInsights', globals);
  pageFunction('selectionControl', globals);
  assert.ok((globals.selectionControl as (v: unknown) => unknown)(vc));
  onAction!(action);
  assert.deepEqual(events, ['ui:null', `${action}:null`]);
});
