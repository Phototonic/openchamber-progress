import test from 'node:test';
import assert from 'node:assert/strict';
import { PlanSelection, selectionConfirmation } from '../../ui/shared/cleanup.ts';
import { NO_FILTERS, ALL } from '../../ui/shared/scope.ts';
import { EMPTY_LIVE } from '../../ui/shared/live.ts';
import { parsePlansPage } from '../../ui/shared/adapter.ts';
import { plansPage, summary, SRC } from './fixtures.ts';
import { loadSurface, surfacePage, viewContext } from './guest.ts';

const { data: plans, envelope } = parsePlansPage(JSON.stringify(plansPage([
  summary('alpha', [], { directory: '/fixture/Alpha', lifecycle: 'finished' }),
  summary('beta', [], { directory: '/fixture/Beta', lifecycle: 'finished' }),
])));
const criteria = { ...NO_FILTERS, q: 'fixture', source: ALL, lifecycle: ALL, status: ALL, archived: false, labels: {} };

/** The board's own view, painted with these plans; `results` is the shown search, whose list is not painted. */
function frame() {
  const page = surfacePage(), f = { results: null as unknown };
  const { hooks, internals } = loadSurface('page', { page, state: {
    isSearching: () => !!vc.ui.search, searching: () => f.results, searchStrip: () => page.el('div'), searchBoard() {},
  } });
  const live = { ...EMPTY_LIVE, projectsState: 'ready' as const };
  const vc = viewContext({
    health: { ready: true, planCleanup: 1, planTaskSearch: 1 }, live, env: { live, boundSource: SRC }, quiet: { hide: true },
    ui: hooks.initialUi(), read: { ...envelope, plans, truncated: false, captureEnabled: true },
  });
  vc.ui.filters = { ...NO_FILTERS };
  return Object.assign(f, { vc, internals, selection: internals.selection as PlanSelection, derivedBoard: () => internals.derivedBoard(vc),
    paint() { const root = page.el('main'); hooks.paint(root, vc); page.root.replaceChildren(root); } });
}

for (const kind of ['project', 'worktree'] as const) test(`Select all cannot widen after its effective ${kind} disappears`, () => {
  const f = frame();
  const place = f.derivedBoard().places.get(plans[0].key)!;
  f.vc.ui.filters[kind] = kind === 'project' ? place.projectKey : place.worktreeKey;
  assert.notEqual(f.derivedBoard().filters[kind], ALL);
  f.paint(); f.selection.mode = true; f.selection.selectAll();
  assert.equal(f.selection.count, 1);
  f.vc.read = { ...f.vc.read, plans: [plans[1]] };
  assert.equal(f.derivedBoard().filters[kind], ALL);
  f.paint();
  const next = selectionConfirmation(f.selection.snapshot().plans, 'store', 'reading', false, 'delete', true);
  assert.equal(next.targets.length, 0, 'another location must require a new selection gesture');
  assert.equal(f.selection.all, false);
  assert.equal(f.selection.mode, false);
});

test('Select all counts newly appended hits in the same search page array, deduplicating task hits', () => {
  const f = frame();
  const hits: { plan: typeof plans[number] }[] = [];
  f.vc.ui.search = { key: 'search', criteria };
  f.results = { page: { hits, number: 1, checked: true }, criteria };
  f.paint(); f.selection.mode = true; f.selection.selectAll();
  hits.push({ plan: plans[0] }); f.paint();
  assert.equal(f.selection.count, 1);
  hits.push({ plan: plans[0] }, { plan: plans[1] }); f.paint();
  assert.equal(f.selection.count, 2);
  assert.equal(f.selection.snapshot().plans.length, 2);
});

for (const searching of [false, true]) test(`Select mode ends when the service stops offering cleanup (${searching ? 'search results' : 'browse'})`, () => {
  const f = frame();
  if (searching) { f.vc.ui.search = { key: 'search', criteria }; f.results = { page: { hits: [], number: 1, checked: true }, criteria }; }
  f.paint(); f.selection.mode = true; f.selection.toggle(plans[0]);
  f.paint();
  assert.equal(f.selection.mode, true, 'capable service keeps the mode');
  assert.equal(f.internals.selectionEpoch, 0);
  f.vc.health = { planCleanup: undefined };
  f.paint();
  assert.equal(f.selection.mode, false);
  assert.equal(f.selection.count, 0);
  assert.equal(f.internals.selectionEpoch, 0, 'ending the mode leaves a finished result bound to its scope; the controller retires pending counts');
});
test('the production paint ends Select mode on an Archived read-less frame without cleanup support', () => {
  const page = surfacePage(), { hooks, internals } = loadSurface('page', { page }), { selection } = internals;
  selection.reconcile('archived', [], false); selection.mode = true; selection.toggle(plans[0]);
  hooks.paint(page.root, viewContext({ health: { ready: true }, ui: { ...hooks.initialUi(), archived: true } }));
  assert.equal(selection.mode, false);
  assert.equal(selection.count, 0);
  assert.equal(internals.selectionEpoch, 0);
});

test('a cached search page does not reselect a plan a receipt took out; a checked one does', () => {
  const f = frame();
  const hits: { plan: typeof plans[number] }[] = [{ plan: plans[0] }, { plan: plans[1] }];
  f.vc.ui.search = { key: 'search', criteria };
  const page = { hits, number: 1, checked: true };
  f.results = { page, criteria };
  f.paint(); f.selection.mode = true; f.selection.selectAll();
  f.selection.forget(new Map<string, number | null>([[plans[0].key, null]]));
  page.checked = false; f.results = { page: { ...page, hits: [...hits] }, criteria };
  f.paint();
  assert.equal(f.selection.has(plans[0].key), false, 'an unverified cached page is not evidence');
  f.results = { page: { ...page, hits: [...hits], checked: true }, criteria };
  f.paint();
  assert.equal(f.selection.has(plans[0].key), true);
});

// The page's own search host: a plan a freshness reply shows gone reaches the selection however the page is painted.
function searchHost(selection: PlanSelection) {
  let host: { gone?: (plans: ReadonlyMap<string, number | null>) => void } | undefined;
  loadSurface('page', { state: { selection }, stubs: { 'ui/shared/search.ts': real => ({ SearchController: class extends real.SearchController { constructor(h: typeof host) { super(h); host = h; } } }) } });
  assert.ok(host, 'the controller received its host');
  return host;
}
test('a plan a freshness reply shows gone leaves the selection with that reply\'s generation, whatever page is painted', () => {
  const rows = ['a', 'b'].map(id => ({ ...plans[0], key: id, id, cleanup: { state: 'visible' as const, revision: 1 } }));
  const selection = new PlanSelection();
  selection.reconcile('scope', rows, true); selection.mode = true; selection.selectAll();
  const host = searchHost(selection);
  assert.equal(typeof host.gone, 'function', 'the host passes departures on');
  host.gone!(new Map<string, number | null>([['a', 3]]));
  assert.equal(selection.has('a'), false);
  assert.equal(selection.count, 1);
  assert.equal(selection.snapshot().includes({ ...rows[0], cleanup: { state: 'visible', revision: 3 } }), false);
  assert.equal(selection.snapshot().includes({ ...rows[0], cleanup: { state: 'visible', revision: 4 } }), true, 'restored elsewhere since');
});
