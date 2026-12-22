// The frame's Beads reading without a browser: what is read and when, what is kept, what is dropped, and what is said.
// Replies come from a synthetic project through the contract's own parsers; the views are stand-ins that record their slot.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import type { BeadsStore } from '../../shared/beads.ts';
import { beadsWorld, RELEASE_CUSTOM, releaseRows, row, STORE_ID, type BeadsWorld } from './beads-fixture.ts';
import type { FakeElement } from './fake-page.ts';
import { surfacePage } from './guest.ts';
import { loadUi } from './ui-modules.ts';

type Pending = { kind: 'roots' | 'graph'; request: any; live: () => boolean; resolve: (value: unknown) => void };
const ok = (reply: unknown) => ({ ok: true, reply }), failed = (reason: string) => ({ ok: false, reason });
const DIR = '/fixture/alpha', OTHER = '/fixture/beta', TREE = '/fixture/alpha-tree', EPIC = 'app-10';
const entries = (...dirs: string[]) => dirs.map(directory => ({ directory, name: directory.split('/').pop()!, kind: 'project' as const }));
const world = (rows = releaseRows(), options: Parameters<typeof beadsWorld>[1] = {}) => beadsWorld(rows, { custom: RELEASE_CUSTOM, ...options });
const refused = (reason: string, version: string | null = null) => ({ store: { state: 'refused', reason, version } as BeadsStore });

function fixture(options: { surface?: 'panel' | 'page'; wide?: boolean } = {}) {
  const page = surfacePage(), pending: Pending[] = [], slots: any[] = [], heads: any[] = [], lifecycle: string[] = [], switches: any[] = [];
  const request = (kind: Pending['kind']) => (host: { isReadCurrent: () => boolean }, _health: unknown, req: unknown) =>
    new Promise(resolve => pending.push({ kind, request: JSON.parse(JSON.stringify(req)), live: host.isReadCurrent, resolve }));
  const node = (id: string) => { const n = page.el('section'); n.dataset.testid = id; return n; };
  const view = (name: string) => ({
    render: (slot: any) => { slots.push({ name, slot }); return node(`slot-${name}`); },
    sync: (epic: any) => { lifecycle.push(`${name}:sync:${epic ? epic.id : 'none'}`); }, refreshed: () => { lifecycle.push(`${name}:refreshed`); }, retire: () => { lifecycle.push(`${name}:retire`); },
  });
  const { exports } = loadUi('ui/shared/beads-shell.ts', { page, stubs: {
    'ui/shared/plan-header.ts': () => ({ surfaceViewSwitch: (...args: any[]) => { switches.push(args); return node('plan-view'); } }),
    'ui/shared/source.ts': () => ({ readBeadsRoots: request('roots'), readBeadsGraph: request('graph') }),
    'ui/shared/beads-epics-view.ts': { epicsView: { renderEpics: (slot: any) => { heads.push(slot); return node('slot-epics'); }, renderHeader: (slot: any) => { heads.push(slot); return node('slot-header'); }, renderEmpty: () => node('slot-empty') }, EPICS_VIEW_CSS: '' },
    'ui/shared/beads-list-view.ts': { listView: view('list'), LIST_VIEW_CSS: '' },
    'ui/shared/beads-map-view.ts': { mapView: view('map'), BEADS_MAP_CSS: '' },
  } });
  const surface = options.surface ?? 'panel';
  const state = {
    account: 'account-a' as string | null, session: 's1' as string | null, directory: DIR as string | null, workspace: entries(DIR, OTHER) as ReturnType<typeof entries> | null,
    health: { beadsIssues: 1 } as { beadsIssues?: number } | null, changed: 0, announced: [] as string[], now: 1_000, wide: options.wide ?? true, back: 0,
  };
  const reading = new exports.BeadsReading({
    surface, service: (current: () => boolean) => ({ isReadCurrent: current }), health: () => state.health,
    context: () => ({ account: state.account, session: state.session, directory: state.directory, workspace: state.workspace }),
    changed: () => { state.changed++; }, announce: (text: string) => { state.announced.push(text); }, language: () => 'en', now: () => state.now,
    ...(surface === 'page' ? { wide: { matches: () => state.wide, subscribe: () => () => {} } } : {}),
  });
  reading.attach({ back: () => { state.back++; } });
  const settle = async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); };
  const take = (kind: Pending['kind']) => pending.filter(p => p.kind === kind);
  /** What the views were given on a fresh paint. */
  const slot = () => { heads.length = slots.length = 0; reading.render('en'); return heads.at(-1)!; };
  return {
    page, reading, state, pending, slots, lifecycle, switches, take, settle, slot,
    async answer(kind: Pending['kind'], result: unknown) { take(kind).at(-1)!.resolve(result); await settle(); },
    /** The list and one epic, read from `from`. */
    async open(from: BeadsWorld = world(), id = EPIC) {
      reading.show(surface === 'panel' ? DIR : reading.defaultDirectory(null));
      take('roots').at(-1)!.resolve(ok(from.roots())); await settle();
      slot().calls.choose(id, 'Offline mode');
      take('graph').at(-1)!.resolve(ok(from.graph(id))); await settle();
      return slot();
    },
  };
}

test('without the advertised capability nothing is shown and nothing is requested', async () => {
  for (const health of [null, {}, { beadsIssues: 0 }, { beadsIssues: 2 }]) {
    const f = fixture();
    f.state.health = health;
    assert.equal(f.reading.available, false);
    f.reading.show(DIR); await f.settle();
    assert.equal(f.reading.checked, false);
    assert.equal(f.reading.render('en'), null);
    assert.deepEqual([f.pending.length, f.state.changed], [0, 0]);
  }
  const app = readFileSync(new URL('../../ui/shared/app.ts', import.meta.url), 'utf8');
  assert.match(app, /const beads: BeadsReading \| null = spec\.surface !== 'status' \?/, 'Work Status has no Beads reading');
});

test('a capability that goes away closes the reading', async () => {
  const f = fixture(); await f.open();
  f.state.health = {};
  f.reading.observe();
  assert.equal(f.reading.checked, false);
});

test('opening reads the list once, and an epic only when it is chosen; finished epics only when opened', async () => {
  const f = fixture();
  f.reading.show(`${DIR}/`);
  assert.deepEqual(f.pending.map(p => [p.kind, p.request]), [['roots', { directory: DIR, listed: [DIR, OTHER] }]]);
  await f.answer('roots', ok(world().roots()));
  const slot = f.slot();
  assert.deepEqual(slot.epics.reply.roots.map((root: any) => root.issue.id), [EPIC, 'app-30']);
  assert.equal(slot.epic, null);
  assert.equal(f.pending.length, 1, 'nothing else is read by itself');
  slot.calls.openFinished();
  assert.deepEqual(f.pending[1]!.request, { directory: DIR, listed: [DIR, OTHER], closed: true });
  slot.calls.openFinished();
  assert.equal(f.pending.length, 2, 'a second opening reads nothing more');
  await f.answer('roots', ok(world().roots(true)));
  slot.calls.choose('app-40', 'New settings page');
  assert.deepEqual(f.take('graph')[0]!.request, { directory: DIR, listed: [DIR, OTHER], store: STORE_ID, root: 'app-40' });
});

test('only a folder the host lists is read', () => {
  for (const directory of [`${DIR}/packages`, '/fixture/unlisted', null]) {
    const f = fixture();
    f.state.directory = directory;
    f.reading.show(directory);
    assert.equal(f.slot().scope.unavailable, 'not-known');
    f.reading.refresh();
    assert.equal(f.pending.length, 0);
  }
});

test('Map opens first; the chosen view and the selection are shared by both views', async () => {
  const f = fixture(), slot = await f.open();
  assert.equal(f.slots.at(-1)!.name, 'map');
  assert.deepEqual(f.switches.at(-1)!.slice(-1), [{ modes: ['map', 'list'], label: 'Epic view' }]);
  slot.calls.select('app-14', { quiet: true });
  slot.calls.setView('list');
  assert.equal(f.slot().epic.selected, 'app-14');
  assert.equal(f.slots.at(-1)!.name, 'list');
  assert.ok(f.lifecycle.includes('map:sync:none'), 'the map is told it is not shown');
  f.slot().calls.select('not-an-issue');
  assert.equal(f.slot().epic.selected, 'app-14', 'only an issue of this reading can be selected');
});

test('Refresh keeps the epic, the selection and what is shown until the reply is there', async () => {
  const f = fixture(), slot = await f.open();
  slot.calls.select('app-14');
  const before = f.slot().epic.tree;
  f.state.now = 9_000;
  f.reading.refresh();
  assert.equal(f.slot().epic.tree, before);
  assert.deepEqual([f.slot().epic.read.busy, f.slot().epic.treeAt], [true, 1_000]);
  await f.answer('graph', ok(world().graph(EPIC)));
  const after = f.slot().epic;
  assert.deepEqual([after.selected, after.treeAt, after.read.busy], ['app-14', 9_000, false]);
  assert.equal(after.tree.byId.get('app-14').key, before.byId.get('app-14').key, 'an issue keeps its key, and with it focus and scroll');
  assert.deepEqual(f.state.announced, ['Beads issues read again']);
});

test('a renamed or removed selected issue is said and no longer selected', async () => {
  const f = fixture(); (await f.open()).calls.select('app-17');
  f.reading.refresh();
  await f.answer('graph', ok(world(releaseRows().map(at => at.id === 'app-17' ? row('app-99', at.title, { parent: EPIC }) : at)).graph(EPIC)));
  const { epic, calls } = f.slot();
  assert.deepEqual([epic.selected, epic.lost], [null, true]);
  assert.equal(f.state.announced.length, 1);
  assert.notEqual(f.state.announced[0], 'Beads issues read again');
  calls.select('app-12');
  assert.equal(f.slot().epic.lost, false, 'the next selection ends the notice');
});

test('a selected issue whose id only a link still names is gone too', async () => {
  const f = fixture(); (await f.open()).calls.select('app-12');
  f.reading.refresh();
  await f.answer('graph', ok(world(releaseRows().map(at => at.id === 'app-12' ? row('app-92', at.title, { parent: EPIC }) : at)).graph(EPIC)));
  const { epic, calls } = f.slot();
  assert.deepEqual([epic.tree.byId.get('app-12').missing !== null, epic.selected, epic.lost], [true, null, true]);
  calls.select('app-12');
  f.reading.refresh();
  await f.answer('graph', ok(world(releaseRows().map(at => at.id === 'app-12' ? row('app-92', at.title, { parent: EPIC }) : at)).graph(EPIC)));
  assert.deepEqual([f.slot().epic.selected, f.slot().epic.lost], ['app-12', false], 'its place can still be looked at');
});

test('an epic that is gone says so and reads the list again; another store sends the reader back to the list', async () => {
  const gone = fixture(); await gone.open();
  gone.reading.refresh();
  await gone.answer('graph', ok(world([row('app-30', 'Faster search', { issue_type: 'epic' })]).graph(EPIC)));
  assert.deepEqual([gone.slot().epic.gone, gone.slot().epic.tree], [true, null]);
  assert.equal(gone.take('roots').length, 2);

  const other = fixture(); await other.open();
  other.reading.refresh();
  await other.answer('graph', failed('conflict'));
  assert.deepEqual([other.slot().epic, other.slot().replaced, other.slot().epics.reply, other.take('roots').length], [null, true, null, 2]);
  assert.equal(other.state.announced.length, 1);
});

test('a list from another store closes the epic read from the first one', async () => {
  const f = fixture({ surface: 'page' }); await f.open();
  f.reading.refreshList();
  await f.answer('roots', ok(world(releaseRows(), { id: { ...STORE_ID, database: 'other' } }).roots()));
  assert.deepEqual([f.slot().epic, f.slot().replaced], [null, true]);
});

test('finished epics of another store never stand beside the list', async () => {
  const moved = world(releaseRows(), { id: { ...STORE_ID, database: 'other' } });
  // The list comes from the new store and the finished epics cannot be read, in either order.
  for (const listFirst of [true, false]) {
    const f = fixture();
    f.reading.show(DIR); await f.answer('roots', ok(world().roots()));
    f.slot().calls.openFinished(); await f.answer('roots', ok(world().roots(true)));
    assert.ok(f.slot().finished.reply);
    f.reading.refreshList();
    const [list, finished] = f.take('roots').slice(-2);
    for (const [read, reply] of listFirst ? [[list, ok(moved.roots())], [finished, failed('failed')]] as const : [[finished, failed('failed')], [list, ok(moved.roots())]] as const) { read!.resolve(reply); await f.settle(); }
    assert.deepEqual([f.slot().epics.reply.store.id.database, f.slot().finished.reply], ['other', null], `list first: ${listFirst}`);
    assert.deepEqual([f.take('roots').length, f.take('roots').at(-1)!.request.closed], [5, true], 'what was open is read again');
    await f.answer('roots', ok(moved.roots(true)));
    assert.equal(f.slot().finished.reply.store.id.database, 'other');
  }
  // Finished epics that come from a newer store than the list: the list is read again.
  const f = fixture();
  f.reading.show(DIR); await f.answer('roots', ok(world().roots()));
  f.slot().calls.openFinished(); await f.answer('roots', ok(moved.roots(true)));
  assert.deepEqual([f.take('roots').length, f.take('roots').at(-1)!.request.closed], [3, undefined]);
  await f.answer('roots', ok(moved.roots()));
  assert.deepEqual([f.slot().epics.reply.store.id.database, f.slot().finished.reply.store.id.database, f.take('roots').length], ['other', 'other', 3]);
  // And when that fails, the list of the store before is not shown beside them.
  const late = fixture();
  late.reading.show(DIR); await late.answer('roots', ok(world().roots()));
  late.slot().calls.openFinished(); await late.answer('roots', ok(moved.roots(true)));
  await late.answer('roots', failed('failed'));
  assert.deepEqual([late.slot().epics.reply, late.slot().epics.failed], [null, 'failed']);
  // A project without Beads any more keeps none of them.
  f.reading.refresh();
  const [list, finished] = f.take('roots').slice(-2);
  finished!.resolve(failed('failed')); list!.resolve(ok(world([], { store: { state: 'none' } as BeadsStore }).roots())); await f.settle();
  assert.equal(f.slot().finished, null);
});

test('a read that fails in passing keeps the last reading with its age; a store that can no longer be shown drops it', async () => {
  const cases: [unknown, boolean][] = [
    [failed('failed'), true], [failed('busy'), true],
    [ok(world(releaseRows(), refused('store-changing')).graph(EPIC)), true], [ok(world(releaseRows(), refused('copy-failed')).graph(EPIC)), true],
    [ok(world(releaseRows(), refused('version-not-tested', '1.9.0')).graph(EPIC)), false], [ok(world(releaseRows(), { store: { state: 'none' } as BeadsStore }).graph(EPIC)), false],
  ];
  for (const [reply, kept] of cases) {
    const f = fixture(); (await f.open()).calls.select('app-14');
    f.state.now = 9_000;
    f.reading.refresh();
    await f.answer('graph', reply);
    const { epic } = f.slot();
    assert.deepEqual([epic.tree !== null, epic.selected, epic.tree ? epic.treeAt : null], kept ? [true, 'app-14', 1_000] : [false, null, null], JSON.stringify(reply).slice(0, 160));
    assert.equal(f.state.announced.length, 1, 'a refresh the reader asked for always says what came of it');
    assert.notEqual(f.state.announced[0], 'Beads issues read again');
  }
});

test('a reply that cannot prove what is ready shows the issues without claiming a state', async () => {
  const f = fixture(), slot = await f.open(world(releaseRows(), { reasons: ['request-timed-out'] }));
  const states = [...slot.epic.tree.byId.values()].filter((node: any) => node.issue.statusName !== 'closed').map((node: any) => node.readiness.state);
  assert.ok(states.length > 5 && !states.includes('ready') && states.includes('unknown'), JSON.stringify(states));
});

test('late replies are dropped after another session, account, folder or epic, and after closing', async () => {
  const moves: [string, (f: ReturnType<typeof fixture>) => void, boolean][] = [
    ['session', f => { f.state.session = 's2'; }, false], ['account', f => { f.state.account = 'account-b'; }, false],
    ['folder', f => { f.state.directory = OTHER; }, true], ['closed', f => { f.reading.close(); }, false],
  ];
  for (const [name, move, stays] of moves) {
    const f = fixture(); await f.open();
    f.reading.refresh();
    const late = f.take('graph').at(-1)!;
    move(f);
    late.resolve(ok(world().graph(EPIC))); await f.settle();
    assert.equal(late.live(), false, name);
    assert.equal(f.reading.checked, stays, name);
    if (stays) { assert.equal(f.slot().epic, null, name); assert.equal(f.take('roots').at(-1)!.request.directory, OTHER); }
    assert.deepEqual(f.state.announced, [], name);
  }
  const f = fixture({ surface: 'page' }); (await f.open());
  f.reading.refresh();
  const late = f.take('graph').at(-1)!;
  f.slot().calls.choose('app-30', 'Faster search');
  late.resolve(ok(world().graph(EPIC))); await f.settle();
  assert.deepEqual([f.slot().epic.id, f.slot().epic.tree], ['app-30', null], 'the reply of the epic left is not shown in the next one');
});

test('a folder the host stops listing says so and reads nothing; a list that is loading retires nothing', async () => {
  const f = fixture(); await f.open();
  const sent = f.pending.length;
  f.state.workspace = null;
  f.reading.observe();
  assert.ok(f.slot().epic, 'still open while the host reads its list');
  f.state.workspace = entries(OTHER);
  f.reading.observe();
  assert.deepEqual([f.slot().scope.unavailable, f.slot().epic], ['removed', null]);
  f.reading.refresh();
  assert.equal(f.pending.length, sent);
});

test('the board chooses its folder; the rail follows its session', async () => {
  const f = fixture({ surface: 'page' }); await f.open();
  f.state.workspace = entries(DIR, OTHER, TREE);
  f.reading.observe();
  const slot = f.slot();
  assert.deepEqual(slot.scope.options.map((entry: any) => entry.directory), [DIR, OTHER, TREE]);
  slot.scope.choose(TREE);
  assert.deepEqual([f.take('roots').at(-1)!.request.directory, f.slot().epic], [TREE, null]);
  slot.scope.choose('/fixture/unlisted');
  assert.equal(f.take('roots').at(-1)!.request.directory, TREE);
  const rail = fixture(); await rail.open();
  assert.equal(rail.slot().scope.options, null);
});

test('the wide board shows the list beside the epic; elsewhere one part at a time, and back leads to the row left', async () => {
  const wide = fixture({ surface: 'page' }); await wide.open();
  const parts = wide.reading.render('en');
  assert.ok(parts.column && parts.detail);
  const narrow = fixture({ surface: 'page', wide: false }), slot = await narrow.open();
  assert.equal(narrow.reading.render('en').column, null);
  slot.calls.epics();
  assert.equal(narrow.slot().epic, null);
  const asked: string[] = [], root = { querySelector: (selector: string) => { asked.push(selector); return null; } } as unknown as FakeElement;
  narrow.reading.afterPaint(root);
  assert.match(asked[0]!, /beads-epic-row.*app-10/);
  narrow.reading.afterPaint(root);
  assert.equal(asked.length, 3, 'focus is moved once');
  narrow.slot().calls.back();
  assert.deepEqual([narrow.reading.checked, narrow.state.back], [false, 1]);
});

test('on the wide board one Refresh reads the list and the open epic, and says once what came of it', async () => {
  const f = fixture({ surface: 'page' }); (await f.open()).calls.select('app-14');
  f.slot().calls.refreshList();
  assert.deepEqual([f.take('roots').length, f.take('graph').length], [2, 2]);
  await f.answer('roots', ok(world().roots())); await f.answer('graph', ok(world().graph(EPIC)));
  assert.deepEqual([f.slot().epic.selected, f.state.announced], ['app-14', ['Beads issues read again']]);
  const rail = fixture(); await rail.open();
  rail.slot().calls.refresh();
  assert.deepEqual([rail.take('roots').length, rail.take('graph').length], [1, 2], 'elsewhere only what is shown is read');
});

test('nothing is read on a timer, and a paint reads nothing', async () => {
  const f = fixture(); await f.open();
  const sent = f.pending.length;
  for (let i = 0; i < 5; i++) { f.reading.observe(); f.reading.render('en'); }
  assert.equal(f.pending.length, sent);
  const source = readFileSync(new URL('../../ui/shared/beads-shell.ts', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
  assert.doesNotMatch(source, /setInterval|setTimeout|storage|indexedDB/i);
});
