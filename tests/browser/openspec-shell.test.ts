// The OpenSpec shell seam, driven with the entry switched on: the reading's lifecycle (keyed reads, retirement, late
// replies, Back, nothing stored), the slots and their fixed callbacks, the menus, the board's list controls and the
// switch itself. Synthetic names only. The real stage board, Map and reading views are separate units; their
// placeholders here only prove the seam.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import * as openspec from '../../ui/shared/openspec.ts';
import { parsePlansPage } from '../../ui/shared/adapter.ts';
import { NO_FILTERS } from '../../ui/shared/scope.ts';
import { P1, plansPage } from './fixtures.ts';
import type { FakeElement } from './fake-page.ts';
import { loadSurface, recordMenus, surfacePage, viewContext } from './guest.ts';
import { loadUi } from './ui-modules.ts';

/** Compares what JSON keeps: an absent and an undefined field are the same here. */
const same = (actual: unknown, expected: unknown, message?: string) => assert.deepEqual(JSON.parse(JSON.stringify(actual)), JSON.parse(JSON.stringify(expected)), message);
const read = (file: string) => readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8');

// --- the shell module, with the switch on and scripted reads ---------------------------------------

type Pending = { kind: 'changes' | 'change' | 'evidence' | 'document'; request: any; live: () => boolean; resolve: (value: unknown) => void };
const ok = (reply: unknown) => ({ ok: true, reply });
const failed = (reason: string) => ({ ok: false, reason, failure: { kind: 'unavailable', code: reason.toUpperCase(), message: reason }, status: null });
const wt = (name: string, archive: string | null = null) => ({ origin: { kind: 'worktree' }, name, archive });
const summary = (name: string) => ({ identity: wt(name), nameValid: true, stage: 'planning', artifacts: null, tasks: { kind: 'none' }, gaps: [] });
const listReply = (names: string[], token = 'root-1', next: string | null = null) => ({
  route: { kind: 'files' }, root: { state: 'ready', token }, stores: { state: 'listed', stores: [{ id: 'shared-specs' }] },
  changes: names.map(summary), next, completeness: { state: 'complete' },
});
const changeReply = (name: string) => ({ route: { kind: 'files' }, reading: { identity: wt(name) }, completeness: { state: 'complete' } });

const DIR = '/fixture/alpha', OTHER = '/fixture/beta', TREE = '/fixture/alpha-tree';
const entries = (...dirs: string[]) => dirs.map(directory => ({ directory, name: directory.split('/').pop()!, kind: 'project' as const }));

function shellFixture(options: { entry?: boolean; surface?: 'panel' | 'page'; wide?: boolean } = {}) {
  const page = surfacePage(), pending: Pending[] = [];
  const switches: Array<{ view: string; newHistory: boolean; filter: any }> = [];
  const request = (kind: Pending['kind']) => (host: { isReadCurrent: () => boolean }, _health: unknown, req: unknown) =>
    new Promise(resolve => pending.push({ kind, request: req, live: host.isReadCurrent, resolve }));
  const source = {
    readOpenSpecChanges: request('changes'), readOpenSpecChange: request('change'),
    readOpenSpecEvidence: request('evidence'), readOpenSpecDocumentText: request('document'),
  };
  const lifecycle: string[] = [];
  const spy = (name: string) => ({
    sync: (change: any) => { lifecycle.push(`${name}:sync:${change ? change.identity.name : 'none'}`); },
    afterPaint: (root: FakeElement) => { lifecycle.push(`${name}:afterPaint:${root.id}`); },
    refreshed: () => { lifecycle.push(`${name}:refreshed`); },
    retire: (reason: string) => { lifecycle.push(`${name}:retire:${reason}`); },
  });
  const slots: Record<string, any[]> = { stage: [], header: [], map: [], list: [], document: [], history: [], drafts: [] };
  const view = (name: string, tag = 'section') => (slot: unknown) => { slots[name]!.push(slot); const node = page.el(tag); node.dataset.testid = `slot-${name}`; return node; };
  const { exports } = loadUi('ui/shared/openspec-shell.ts', { page, stubs: {
    'ui/shared/plan-header.ts': () => ({ surfaceViewSwitch: (view: string, _change: unknown, _locale: string, newHistory: boolean, filter: unknown) => {
      switches.push({ view, newHistory, filter });
      const n = page.el('div'); n.dataset.testid = 'plan-view'; n.dataset.view = view; return n;
    } }),
    'ui/shared/source.ts': () => source,
    'ui/shared/openspec-board-view.ts': { boardView: { ...spy('board'), renderStageBoard: view('stage'), renderChangeHeader: view('header') }, BOARD_VIEW_CSS: '' },
    'ui/shared/openspec-map-view.ts': { mapView: { ...spy('map'), renderMap: view('map') }, MAP_VIEW_CSS: '' },
    'ui/shared/openspec-reading-views.ts': { readingViews: { ...spy('reading'), renderList: view('list'), renderDocument: view('document'), renderHistory: view('history') }, READING_VIEWS_CSS: '' },
    'ui/shared/openspec-drafts.ts': { drafts: { ...spy('drafts'), renderDrafts: (slot: unknown) => { slots.drafts!.push(slot); return null; } }, DRAFTS_CSS: '' },
  }, edits: options.entry === false ? { 'agent-progress-openspec-entry=on': 'agent-progress-openspec-entry=off' } : {} });

  const state = {
    account: 'account-a' as string | null, session: 's1' as string | null, directory: DIR as string | null, workspace: entries(DIR, OTHER),
    health: { openspecChanges: 1 } as { openspecChanges?: number } | null, changed: 0, composed: [] as string[], wide: options.wide ?? true,
    evidenceSource: { storeId: 'store-1', binding: { sourceId: 'src', verified: true } } as unknown,
    compose: async (_text: string) => {}, urls: [] as string[], announced: [] as string[], notified: [] as string[], opened: [] as unknown[], wideListeners: new Set<() => void>(),
    // What the surface answers when a plan is opened from a change.
    openOutcome: 'opened' as unknown, language: 'en',
  };
  const surface = options.surface ?? 'panel';
  const hooks = {
    surface,
    service: (current: () => boolean) => ({ isReadCurrent: current, serviceRequest: () => Promise.reject(new Error('unused')) }),
    health: () => state.health,
    context: () => ({ account: state.account, session: state.session, directory: state.directory, workspace: state.workspace }),
    evidenceSource: () => state.evidenceSource,
    compose: (text: string) => { state.composed.push(text); return state.compose(text); },
    openUrl: (url: string) => { state.urls.push(url); },
    sessionLabel: (id: string) => `label:${id}`,
    announce: (text: string) => { state.announced.push(text); },
    notify: (text: string) => { state.notified.push(text); },
    language: () => state.language,
    changed: () => { state.changed++; },
    now: () => 1_000,
    ...(surface === 'page' ? { wide: { matches: () => state.wide, subscribe: (l: () => void) => { state.wideListeners.add(l); return () => state.wideListeners.delete(l); } } } : {}),
  };
  const reading = new exports.OpenSpecReading(hooks);
  reading.attach({ openPlan: (plan: unknown) => { state.opened.push(plan); return state.openOutcome; } });
  const take = (kind: Pending['kind']) => pending.filter(p => p.kind === kind);
  const settle = async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); };
  return { exports, reading, state, pending, slots, switches, lifecycle, take, settle };
}

// --- from a plan ----------------------------------------------------------------------------------

test('the change a plan follows is told by its document path and the folders the host lists alone', () => {
  const f = shellFixture();
  same(f.reading.changeOf(`${DIR}/openspec/changes/add-search/tasks.md`), { directory: DIR, name: 'add-search', target: { kind: 'active', name: 'add-search' } });
  same(f.reading.changeOf(`${OTHER}/openspec/changes/archive/2026-01-02-add-search/tasks.md`), { directory: OTHER, name: '2026-01-02-add-search', target: { kind: 'archive', entry: '2026-01-02-add-search' } });
  for (const path of [undefined, '', `${DIR}/docs/plan.md`, `${DIR}/openspec/changes/tasks.md`, `${DIR}/openspec/changes/../x/tasks.md`, '/fixture/unlisted/openspec/changes/a/tasks.md', 'openspec/changes/a/tasks.md'])
    assert.equal(f.reading.changeOf(path), null, String(path));
  f.state.workspace = [{ directory: 'C:\\work\\alpha', name: 'alpha', kind: 'project' as const }];
  same(f.reading.changeOf('c:\\work\\alpha\\openspec\\changes\\add-search\\tasks.md')?.name, 'add-search');
});

const follow = (f: ReturnType<typeof shellFixture>, path = `${DIR}/openspec/changes/two/tasks.md`) => {
  let still = true, opened = 0;
  const open = () => f.reading.openPlanChange('src/p', f.reading.changeOf(path), () => still, () => { opened++; });
  open();
  return { open, leave: () => { still = false; }, opened: () => opened };
};

test('a plan\'s change is found by name before anything moves, then opened with its list beside it, and Back to the plan closes it', async () => {
  const f = shellFixture({ surface: 'page' }), g = follow(f);
  assert.equal(f.reading.shown, 'none');
  assert.equal(f.reading.seekingFor('src/p'), true);
  g.open();
  assert.equal(f.take('changes').length, 1, 'a second press asks nothing');
  same(f.take('changes')[0]!.request, { directory: DIR, named: 'two' });
  f.take('changes')[0]!.resolve(ok(listReply(['two'], 'root-9')));
  await f.settle();
  assert.equal(g.opened(), 1);
  assert.equal(f.reading.shown, 'change');
  assert.equal(f.reading.seekingFor('src/p'), false);
  assert.equal(f.reading.openFor('src/p'), true);
  same(f.take('change')[0]!.request, { directory: DIR, token: 'root-9', identity: wt('two') });
  assert.equal(f.take('changes').length, 1, 'the service reads one thing of a root at a time: the list waits');
  f.reading.render('en');
  assert.equal(f.slots.header!.at(-1).fromPlan, true);
  assert.equal(f.slots.header!.at(-1).stage.active.state, 'loading');
  f.take('change')[0]!.resolve(ok(changeReply('two')));
  await f.settle();
  same(f.take('changes')[1]!.request, { directory: DIR });
  // Another change opened from the list is not this plan's.
  f.take('changes')[1]!.resolve(ok(listReply(['one', 'two'], 'root-9')));
  await f.settle();
  f.reading.chooseChange(wt('one'));
  f.reading.render('en');
  assert.equal(f.slots.header!.at(-1).fromPlan, false);
  assert.equal(f.reading.openFor('src/p'), false);
  f.slots.header!.at(-1).calls.backToPlan();
  assert.equal(f.reading.shown, 'none');
});

test('a list that waited for the change is read whatever becomes of the change', async () => {
  for (const [end, settles] of [['not-found', true], ['busy', true], ['left', false]] as const) {
    const f = shellFixture(); follow(f);
    f.take('changes')[0]!.resolve(ok(listReply(['two'])));
    await f.settle();
    if (settles) f.take('change')[0]!.resolve(failed(end)); else f.reading.show(DIR);
    await f.settle();
    same(f.take('changes').map(p => p.request), [{ directory: DIR, named: 'two' }, { directory: DIR }], end);
    assert.equal(f.reading.shown, end === 'busy' ? 'change' : 'stage', end);
  }
});

test('on the rail the plan\'s header stays, so the change\'s own offers no way back', async () => {
  const f = shellFixture(); follow(f);
  f.take('changes')[0]!.resolve(ok(listReply(['two'])));
  await f.settle();
  f.reading.render('en');
  assert.equal(f.slots.header!.at(-1).fromPlan, false);
});

test('an archived change is found again: the one the path names, else the active one, else the one archived last', async () => {
  const pick = async (path: string, rows: ReturnType<typeof wt>[]) => {
    const f = shellFixture(); follow(f, path);
    same((f.take('changes')[0]!.request as any).named, 'two');
    f.take('changes')[0]!.resolve(ok({ ...listReply([]), changes: rows.map(identity => ({ ...summary(identity.name), identity })) }));
    await f.settle();
    return (f.take('change')[0]?.request as any)?.identity ?? null;
  };
  const old = wt('two', '2026-01-01-two'), late = wt('two', '2026-03-01-two'), undated = wt('two', 'two');
  const active = `${DIR}/openspec/changes/two/tasks.md`, archived = `${DIR}/openspec/changes/archive/2026-01-01-two/tasks.md`;
  // In the service's order: the active one, then the newest archive date, an entry without a date last.
  same(await pick(active, [wt('two'), old]), wt('two'));
  same(await pick(active, [late, old, undated]), late);
  same(await pick(archived, [wt('two'), late, old]), old);
  assert.equal(await pick(archived, [wt('two'), late]), null);
});

test('a change that is gone or cannot be read is said once and moves nothing', async () => {
  for (const [answer, word] of [[ok({ ...listReply([]), completeness: { complete: true, reasons: [] } }), 'no longer'], [ok({ ...listReply([]), completeness: { complete: false, reasons: ['timed-out'] } }), 'Try again'], [failed('busy'), 'Try again']] as const) {
    const f = shellFixture(), g = follow(f);
    f.take('changes')[0]!.resolve(answer);
    await f.settle();
    assert.equal(f.reading.shown, 'none');
    assert.equal(g.opened(), 0);
    assert.equal(f.state.notified.length, 1);
    assert.ok(f.state.notified[0]!.includes(word), f.state.notified[0]);
    assert.equal(f.reading.seekingFor('src/p'), false);
    g.open();
    assert.equal(f.take('changes').length, 2, 'it can be tried again');
  }
});

test('an answer the reader no longer waits for opens nothing: another plan, another session, or OpenSpec opened by hand', async () => {
  const cases: ((f: ReturnType<typeof shellFixture>, g: ReturnType<typeof follow>) => void)[] = [
    (_f, g) => g.leave(), f => { f.state.session = 's2'; }, f => { f.state.account = 'account-b'; }, f => { f.reading.show(DIR); f.reading.close(); }, f => f.reading.dispose(),
  ];
  for (const change of cases) {
    const f = shellFixture(), g = follow(f), asked = f.take('changes')[0]!;
    change(f, g);
    assert.equal(asked.live(), false);
    asked.resolve(ok(listReply(['two'])));
    await f.settle();
    assert.equal(g.opened(), 0);
    assert.equal(f.reading.shown, 'none');
    assert.equal(f.state.notified.length, 0);
  }
});

test('opening OpenSpec or a change by hand drops the plan\'s change still being looked for', async () => {
  for (const by of ['menu', 'menu again', 'row'] as const) {
    const f = shellFixture();
    if (by !== 'menu') { f.reading.show(DIR); f.take('changes')[0]!.resolve(ok(listReply(['one', 'two']))); await f.settle(); }
    const g = follow(f), asked = f.take('changes').at(-1)!;
    assert.equal((asked.request as any).named, 'two');
    assert.equal(f.reading.seekingFor('src/p'), true);
    if (by === 'row') { f.reading.render('en'); f.slots.stage!.at(-1).calls.chooseChange(wt('one')); } else f.reading.show(DIR);
    assert.equal(asked.live(), false, by);
    assert.equal(f.reading.seekingFor('src/p'), false, by);
    asked.resolve(ok(listReply(['two'])));
    await f.settle();
    assert.equal(g.opened(), 0, by);
    assert.equal(f.reading.shown, by === 'row' ? 'change' : 'stage', by);
  }
});

// --- the switch -----------------------------------------------------------------------------------

test('the shipped switch is on and the marker, the boolean and the frame agree', () => {
  const source = read('ui/shared/openspec-shell.ts');
  assert.match(source, /export const OPENSPEC_ENTRY_MARKER: string = 'agent-progress-openspec-entry=on';/);
  assert.match(source, /OPENSPEC_ENTRY: boolean = OPENSPEC_ENTRY_MARKER\.endsWith\('=on'\)/);
  const app = read('ui/shared/app.ts');
  assert.match(app, /OPENSPEC_ENTRY && spec\.surface !== 'status' \? new OpenSpecReading\(/, 'the frame builds a reading only behind the switch');
  assert.match(app, /\(openspec \? OPENSPEC_CSS : ''\)/, 'the stylesheet is unchanged with the switch off');
  for (const on of [false, true]) {
    const f = shellFixture({ entry: on });
    assert.equal(f.exports.OPENSPEC_ENTRY, on);
    assert.ok(f.exports.OPENSPEC_ENTRY_MARKER.endsWith(on ? '=on' : '=off'));
  }
});

test('the built rail and board bundles carry the marker of the switch they were built with', { skip: !existsSync(new URL('../../ui/panel/main.js', import.meta.url)) && 'bundles are not built' }, () => {
  for (const file of ['ui/panel/main.js', 'ui/page/main.js']) {
    const built = read(file);
    assert.equal(built.includes('agent-progress-openspec-entry=on'), true, `${file} carries the on marker`);
    assert.equal(built.includes('agent-progress-openspec-entry=off'), false, file);
  }
});

test('the views never import each other and the shell holds no storage handle', () => {
  const views = ['ui/shared/openspec-board-view.ts', 'ui/shared/openspec-map-view.ts', 'ui/shared/openspec-reading-views.ts', 'ui/shared/openspec-drafts.ts'];
  for (const file of views) {
    const imports = [...read(file).matchAll(/^import .* from '([^']+)'/gm)].map(m => m[1]!);
    for (const from of imports) assert.doesNotMatch(from, /openspec-(board|map|reading|drafts)/, `${file} imports ${from}`);
    assert.ok(imports.every(from => !/(^|\/)(app|source|storage)\.ts$/.test(from)), `${file} reaches only the shell's slots and the shared parts`);
  }
  assert.doesNotMatch(read('ui/shared/openspec-shell.ts').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, ''), /storage|indexedDB/i);
});

// --- availability and requests ----------------------------------------------------------------

test('without the advertised capability nothing is shown and nothing is requested', async () => {
  for (const health of [null, {}, { openspecChanges: 0 }] as const) {
    const f = shellFixture();
    f.state.health = health as any;
    assert.equal(f.reading.available, false);
    f.reading.show(DIR);
    await f.settle();
    assert.equal(f.reading.shown, 'none');
    assert.equal(f.pending.length, 0);
    assert.equal(f.state.changed, 0);
  }
});

test('opening reads the stage board once for a folder the host lists, under its own spelling', async () => {
  const f = shellFixture();
  f.reading.show(`${DIR}/`);
  assert.equal(f.reading.shown, 'stage');
  assert.equal(f.pending.length, 1);
  same(f.take('changes')[0]!.request, { directory: DIR });
  f.take('changes')[0]!.resolve(ok(listReply(['add-export', 'trim-notes'])));
  await f.settle();
  const parts = f.reading.render('en');
  assert.equal(parts.column, null, 'the rail has no list column');
  assert.equal(f.slots.stage!.length, 1);
  same(f.slots.stage![0].stage.active.value.changes.map((c: any) => c.identity.name), ['add-export', 'trim-notes']);
});

test('only a folder the host lists, exactly, is read: a subfolder, an unlisted folder or no folder is not known and sends nothing', async () => {
  for (const directory of [`${DIR}/packages/app`, '/fixture/unlisted', null]) {
    const f = shellFixture();
    f.state.directory = directory;
    f.reading.show(directory);
    assert.equal(f.pending.length, 0, `nothing is requested for ${directory}`);
    assert.equal(f.reading.shown, 'stage');
    f.reading.render('en');
    assert.equal(f.slots.stage![0].scope.unavailable, 'not-known');
    f.reading.refresh();
    assert.equal(f.pending.length, 0, 'Refresh does not guess either');
  }
  const f = shellFixture();
  assert.equal(f.exports.listedFolder(entries('/a', '/a/b'), '/a/b/c'), undefined, 'a containing folder is not the folder');
  assert.equal(f.exports.listedFolder(entries('/a/b'), '/a/b/')!.directory, '/a/b', 'the frame\'s own comparison of spellings');
  assert.equal(f.exports.listedFolder(entries('C:\\Work\\Repo'), 'C:/Work/Repo')!.directory, 'C:\\Work\\Repo');
  assert.equal(f.reading.defaultDirectory(OTHER), OTHER, 'the session\'s own folder when the host lists it');
  assert.equal(f.reading.defaultDirectory(`${OTHER}/sub`), DIR, 'else the first folder the host lists');
  assert.equal(f.reading.defaultDirectory(null), DIR);
  f.state.workspace = [];
  assert.equal(f.reading.defaultDirectory(OTHER), null, 'with nothing listed there is no default');
});

// --- retirement -----------------------------------------------------------------------------------

test('a reply that arrives after the reading was retired is dropped and paints nothing', async () => {
  const f = shellFixture();
  f.reading.show(DIR);
  const late = f.take('changes')[0]!;
  f.state.session = 's2';
  assert.equal(f.reading.observe(), 'session');
  const before = f.state.changed;
  late.resolve(ok(listReply(['old-name'])));
  await f.settle();
  assert.equal(f.reading.shown, 'none');
  assert.equal(f.state.changed, before, 'a dropped reply does not repaint');
  assert.equal(late.live(), false);
});

test('a reply is checked against the context as it is when it arrives, not only at the next paint', async () => {
  const f = shellFixture();
  f.reading.show(DIR);
  const late = f.take('changes')[0]!;
  f.state.account = 'account-b';
  late.resolve(ok(listReply(['old-name'])));
  await f.settle();
  assert.equal(f.reading.shown, 'none', 'an account change closes the reading');
  same(f.reading.retired, ['account']);
});

for (const [what, change, reason] of [
  ['session', (f: ReturnType<typeof shellFixture>) => { f.state.session = null; }, 'session'],
  ['account', (f: ReturnType<typeof shellFixture>) => { f.state.account = 'account-b'; }, 'account'],
] as const) test(`a changed ${what} closes the reading and retires what is in flight`, () => {
  const f = shellFixture();
  f.reading.show(DIR);
  const read = f.take('changes')[0]!;
  change(f);
  assert.equal(f.reading.observe(), reason);
  assert.equal(f.reading.shown, 'none');
  assert.equal(read.live(), false);
  assert.equal(f.reading.available, true);
});

test('a change of the host workspace list retires the reading and reads the stage board again', async () => {
  const f = shellFixture();
  f.reading.show(DIR);
  const first = f.take('changes')[0]!;
  first.resolve(ok(listReply(['add-export'])));
  await f.settle();
  f.reading.chooseChange(wt('add-export'));
  assert.equal(f.reading.shown, 'change');
  const inFlight = f.take('change')[0]!;
  f.state.workspace = entries(DIR, OTHER, TREE);
  assert.equal(f.reading.observe(), 'workspace');
  assert.equal(inFlight.live(), false);
  assert.equal(f.reading.shown, 'stage', 'the reader is back on the stage board of the same folder');
  assert.equal(f.take('changes').length, 2, 'the stage board is read again');
  inFlight.resolve(ok(changeReply('add-export')));
  await f.settle();
  assert.equal(f.reading.shown, 'stage', 'the late change reply changed nothing');
  f.reading.render('en');
  assert.equal(f.slots.stage!.at(-1).stage.active.state, 'loading');
});

test('a host reload that clears its list is not a removal: the reading, its change and its requests stay as they were', async () => {
  for (const surface of ['page', 'panel'] as const) {
    const f = await withChange(shellFixture({ surface }));
    f.take('change')[0]!.resolve(ok(changeReply('add-export')));
    await f.settle();
    const requests = f.pending.length;
    f.state.workspace = null as any; // the host restarts: projects and worktrees are loading
    assert.equal(f.reading.observe(), null);
    f.state.workspace = entries(DIR, OTHER); // settled again with the same folders
    assert.equal(f.reading.observe(), null);
    assert.equal(f.reading.shown, 'change', 'the open change is kept');
    assert.equal(f.reading.retired.length, 0);
    assert.equal(f.pending.length, requests, 'no new request');
    f.reading.refresh();
    assert.equal(f.pending.length, requests + 2, 'only the Refresh itself read (the change and its evidence)');
    f.reading.render('en');
    assert.equal(f.slots.header!.at(-1).scope.unavailable, null);
  }
});

test('a worktree that left a settled list says so, reads nothing, and stays gone until the reader chooses again', async () => {
  const f = shellFixture({ surface: 'page' });
  f.reading.show(DIR);
  f.take('changes')[0]!.resolve(ok(listReply(['add-export'])));
  await f.settle();
  f.state.workspace = entries(OTHER);
  assert.equal(f.reading.observe(), 'worktree-removed');
  assert.equal(f.take('changes').length, 1, 'nothing further is requested');
  f.reading.render('en');
  assert.equal(f.slots.stage!.at(-1).scope.unavailable, 'removed');
  assert.equal(f.slots.stage!.at(-1).scope.label, 'alpha', 'the line still names it');
  f.state.workspace = entries(DIR, OTHER);
  f.reading.observe();
  f.reading.refresh();
  assert.equal(f.take('changes').length, 1, 'a folder that is listed again is not read silently');
  f.reading.render('en');
  assert.equal(f.slots.stage!.at(-1).scope.unavailable, 'removed');
  f.reading.chooseScope(f.slots.stage!.at(-1).scope.options[0]);
  assert.equal(f.take('changes').length, 2, 'choosing again reads');
  f.reading.render('en');
  assert.equal(f.slots.stage!.at(-1).scope.unavailable, null);
});

test('a folder the frame spells differently is read under the host\'s spelling, and the first reply is not mistaken for a move', async () => {
  const f = shellFixture({ surface: 'page' });
  f.reading.show(`${DIR}/`);
  same(f.take('changes')[0]!.request, { directory: DIR }, 'the host\'s spelling travels');
  f.take('changes')[0]!.resolve(ok(listReply(['add-export'])));
  await f.settle();
  assert.equal(f.reading.retired.length, 0, 'no retirement for the re-spelling');
  f.reading.refresh();
  assert.equal(f.reading.retired.length, 0);
  assert.equal(f.take('changes').length, 2, 'only the Refresh itself read');
});

test('choosing another folder or registered repository on the board retires and reads under its own key', async () => {
  const f = shellFixture({ surface: 'page' });
  f.reading.show(DIR);
  const first = f.take('changes')[0]!;
  first.resolve(ok(listReply(['add-export'])));
  await f.settle();
  f.reading.render('en');
  const options = f.slots.stage!.at(-1).scope.options;
  same(options.map((o: any) => [o.kind, o.label, o.store]), [['project', 'alpha', null], ['project', 'beta', null], ['repository', 'shared-specs', 'shared-specs']]);
  const slow = f.take('changes')[0]!;
  f.reading.chooseScope(options[1]);
  assert.equal(f.take('changes').length, 2);
  same(f.take('changes')[1]!.request, { directory: OTHER });
  f.reading.chooseScope(options[2]);
  same(f.take('changes')[2]!.request, { directory: OTHER, store: 'shared-specs' }.directory === OTHER ? { directory: DIR, store: 'shared-specs' } : {}, 'a registered repository is read through the folder it was listed under');
  assert.equal(f.take('changes')[1]!.live(), false, 'the earlier folder read is retired');
  assert.equal(slow.live(), false);
  f.take('changes')[1]!.resolve(ok(listReply(['stale-name'])));
  await f.settle();
  f.reading.render('en');
  assert.equal(f.slots.stage!.at(-1).stage.active.state, 'loading', 'only the newest scope may fill the board');
});

test('Refresh retires the read in flight; only the newest reply is used', async () => {
  const f = shellFixture();
  f.reading.show(DIR);
  f.reading.refresh();
  const [older, newer] = f.take('changes');
  assert.equal(older!.live(), false);
  assert.equal(newer!.live(), true);
  older!.resolve(ok(listReply(['older'])));
  newer!.resolve(ok(listReply(['newer'])));
  await f.settle();
  f.reading.render('en');
  same(f.slots.stage!.at(-1).stage.active.value.changes.map((c: any) => c.identity.name), ['newer']);
});

test('a directory-only change on the rail retires the reading and reads the new folder', async () => {
  const f = shellFixture();
  f.reading.show(DIR);
  const first = f.take('changes')[0]!;
  first.resolve(ok(listReply(['add-export'])));
  await f.settle();
  f.reading.chooseChange(wt('add-export'));
  const inFlight = f.take('change')[0]!;
  const changed = f.state.changed;
  f.state.directory = OTHER;
  assert.equal(f.reading.observe(), 'worktree');
  assert.equal(inFlight.live(), false, 'what was in flight is retired');
  assert.equal(f.reading.shown, 'stage', 'a change of folder returns to the stage board');
  assert.ok(f.state.changed > changed);
  same(f.take('changes')[1]!.request, { directory: OTHER });
  inFlight.resolve(ok(changeReply('add-export')));
  f.take('changes')[1]!.resolve(ok(listReply(['other-change'])));
  await f.settle();
  f.reading.render('en');
  same(f.slots.stage!.at(-1).stage.active.value.changes.map((c: any) => c.identity.name), ['other-change']);
  assert.equal(f.reading.observe(), null, 'the new folder is now the held one');
});

test('a directory that arrives late on the rail is read then; before it the reading says it is not known', async () => {
  const f = shellFixture();
  f.state.directory = null;
  f.reading.show(null);
  assert.equal(f.pending.length, 0, 'no folder, no request, and no guess at the first listed one');
  f.state.directory = DIR;
  assert.equal(f.reading.observe(), 'worktree');
  same(f.take('changes')[0]!.request, { directory: DIR });
  f.state.directory = OTHER;
  assert.equal(f.reading.observe(), 'worktree');
  same(f.take('changes')[1]!.request, { directory: OTHER });
  assert.equal(f.take('changes')[0]!.live(), false);
});

test('a session switch outranks a directory move on the rail', () => {
  const f = shellFixture();
  f.reading.show(DIR);
  f.state.session = 's2'; f.state.directory = OTHER;
  assert.equal(f.reading.observe(), 'session');
  assert.equal(f.reading.shown, 'none');
  assert.equal(f.take('changes').length, 1, 'the other folder was not read for the old session');
});

test('the reading closes when the service stops advertising OpenSpec reading', async () => {
  const f = shellFixture({ surface: 'page' });
  f.reading.show(DIR);
  const read = f.take('changes')[0]!;
  f.state.health = {};
  assert.equal(f.reading.observe(), null);
  assert.equal(f.reading.shown, 'none');
  assert.equal(read.live(), false);
});

test('a directory change on the board does not move the reader\'s own scope', () => {
  const f = shellFixture({ surface: 'page' });
  f.reading.show(DIR);
  f.state.directory = OTHER;
  assert.equal(f.reading.observe(), null);
  assert.equal(f.take('changes').length, 1);
});

test('Refresh drops a document reply that was in flight and the next request reads again', async () => {
  const f = await withChange(shellFixture());
  f.reading.render('en');
  const docs = f.slots.map!.at(-1).change.documents;
  docs.request('proposal');
  const old = f.take('document')[0]!;
  f.reading.refresh();
  old.resolve(ok({ id: 'proposal', path: 'proposal.md', text: 'old text', shortened: false, complete: true, notRead: null }));
  await f.settle();
  assert.equal(docs.text('proposal'), null, 'the old reply did not fill the new cache');
  docs.request('proposal');
  assert.equal(f.take('document').length, 2, 'the document is read again');
  f.take('document')[1]!.resolve(ok({ id: 'proposal', path: 'proposal.md', text: 'new text', shortened: false, complete: true, notRead: null }));
  await f.settle();
  assert.equal(docs.text('proposal').value.text, 'new text');
});

// --- a change ---------------------------------------------------------------------------------------

async function withChange(f: ReturnType<typeof shellFixture>, name = 'add-export') {
  f.reading.show(DIR);
  f.take('changes')[0]!.resolve(ok(listReply([name, 'trim-notes'])));
  await f.settle();
  f.reading.chooseChange(wt(name));
  return f;
}

test('the stage board\'s Refresh reads the list again beside an open change on the wide board, and the change stays as read', async () => {
  const f = await withChange(shellFixture({ surface: 'page', wide: true }));
  f.take('change')[0]!.resolve(ok(changeReply('add-export')));
  await f.settle();
  f.reading.render('en');
  const stage = f.slots.stage!.at(-1);
  assert.equal(stage.placement, 'board');
  assert.ok(stage.openChange, 'a change is open beside the stage board');
  const lists = f.take('changes').length, changes = f.take('change').length, evidence = f.take('evidence').length;
  stage.calls.refreshList();
  assert.equal(f.take('changes').length, lists + 1, 'the list is read again');
  assert.equal(f.take('change').length, changes, 'the open change is not read again');
  assert.equal(f.take('evidence').length, evidence);
  assert.equal(f.reading.shown, 'change', 'the change stays open');
  f.reading.render('en');
  assert.equal(f.slots.stage!.at(-1).stage.active.state, 'loading');
  assert.equal(f.slots.header!.at(-1).change.change.state, 'ready', 'its reading is kept');
  f.take('changes').at(-1)!.resolve(ok(listReply(['add-export', 'trim-notes', 'tidy-settings'])));
  await f.settle();
  f.reading.render('en');
  const read = f.slots.stage!.at(-1).stage.active;
  assert.equal(read.state, 'ready');
  assert.equal(read.value.changes.length, 3, 'the new list is shown');
  // The general Refresh still reads what is shown: the change.
  stage.calls.refresh();
  assert.equal(f.take('change').length, changes + 1);
  assert.equal(f.take('changes').length, lists + 1);
});

test('a change is two keyed reads and a refused evidence read never hides the change', async () => {
  const f = await withChange(shellFixture());
  assert.equal(f.reading.shown, 'change');
  same(f.take('change')[0]!.request, { directory: DIR, token: 'root-1', identity: wt('add-export') });
  same(f.take('evidence')[0]!.request, { directory: DIR, token: 'root-1', identity: wt('add-export'), storeId: 'store-1', binding: { sourceId: 'src', verified: true } });
  f.take('evidence')[0]!.resolve(failed('binding'));
  f.take('change')[0]!.resolve(ok(changeReply('add-export')));
  await f.settle();
  f.reading.render('en');
  const slot = f.slots.header!.at(-1);
  assert.equal(slot.change.change.state, 'ready');
  assert.equal(slot.change.evidence.state, 'failed');
  assert.equal(slot.change.evidence.reason, 'binding');
  assert.equal(f.slots.map!.at(-1).change.view, 'map');
});

test('a change the list does not hold is not read', async () => {
  const f = shellFixture();
  f.reading.show(DIR);
  f.take('changes')[0]!.resolve(ok(listReply(['add-export'])));
  await f.settle();
  f.reading.chooseChange(wt('something-else'));
  assert.equal(f.take('change').length, 0);
  assert.equal(f.reading.shown, 'stage');
});

test('a conflicting read returns the reader to the stage board with the refusal and the list read again', async () => {
  const f = await withChange(shellFixture());
  f.take('change')[0]!.resolve({ ...failed('conflict'), list: ok(listReply(['only-one'], 'root-2')) });
  await f.settle();
  assert.equal(f.reading.shown, 'stage');
  f.reading.render('en');
  const stage = f.slots.stage!.at(-1).stage;
  assert.equal(stage.returned.reason, 'conflict');
  same(stage.active.value.changes.map((c: any) => c.identity.name), ['only-one']);
  assert.equal(stage.active.value.token, 'root-2');
});

test('a document is read once per request, keyed under its change, and dropped after retirement', async () => {
  const f = await withChange(shellFixture());
  f.reading.render('en');
  const docs = f.slots.map!.at(-1).change.documents;
  docs.request('proposal');
  docs.request('proposal');
  assert.equal(f.take('document').length, 1, 'a request in flight is not repeated');
  const late = f.take('document')[0]!;
  f.state.workspace = entries(DIR);
  f.reading.observe();
  late.resolve(ok({ id: 'proposal', path: 'proposal.md', text: 'x', shortened: false, complete: true, notRead: null }));
  await f.settle();
  docs.request('proposal');
  assert.equal(f.take('document').length, 1, 'a retired reading no longer takes requests');
});

test('Back returns to plans: everything in flight is retired and only this reading changes', async () => {
  const f = await withChange(shellFixture());
  const inFlight = [...f.take('change'), ...f.take('evidence')];
  f.reading.render('en');
  const calls = f.slots.header!.at(-1).calls;
  const before = f.state.changed;
  calls.back();
  assert.equal(f.reading.shown, 'none');
  assert.equal(f.reading.checked, false);
  assert.ok(inFlight.every(p => !p.live()));
  assert.equal(f.state.changed, before + 1, 'the surface is told once, to repaint');
  assert.equal(f.reading.render('en'), null);
  same(f.state.opened, []);
  assert.equal(f.state.composed.length, 0);
});

test('opening a plan hands it to the surface, and the reading closes once the surface has opened it', async () => {
  const f = await withChange(shellFixture());
  f.reading.render('en');
  f.slots.header!.at(-1).calls.openPlan({ source: 'src', plan: 'P-1' });
  assert.equal(f.reading.shown, 'none');
  same(f.state.opened, [{ source: 'src', plan: 'P-1' }]);
  same(f.state.notified, []);
});

for (const [outcome, en, ru, zh] of [
  ['gone', 'That plan is no longer recorded, so it cannot be opened.', 'Этот план больше не записан, поэтому открыть его нельзя.', '该计划已不在记录中，无法打开。'],
  ['unread', 'That plan could not be read, so it was not opened. Try again.', 'Не удалось прочитать этот план, поэтому он не открыт. Повторите попытку.', '无法读取该计划，因此未打开。请重试。'],
  ['elsewhere', 'This plan is not among this session’s current plans. Open it on the board.', 'Этого плана нет среди текущих планов этой сессии. Откройте его на доске.', '此计划不在本会话的当前计划中。请在看板中打开。'],
  ['hidden', 'This plan is hidden because it has had no reports for 7 days. Turn off “Hide plans with no reports for 7 days” to open it.', 'Этот план скрыт: по нему нет отчётов 7 дней. Выключите «Скрывать планы без отчётов 7 дней», чтобы открыть его.', '此计划已 7 天没有报告而被隐藏。关闭“隐藏 7 天没有报告的计划”后即可打开。'],
] as const) {
  test(`a plan the surface cannot open (${outcome}) keeps the reading in place and says why once, in the reader's language`, async () => {
    const f = await withChange(shellFixture());
    f.reading.render('en');
    f.state.openOutcome = outcome;
    const before = f.reading.shown;
    f.slots.header!.at(-1).calls.openPlan({ source: 'src', plan: 'P-1' });
    assert.equal(f.reading.shown, before, 'the change stays open');
    same(f.state.notified, [en]);
    f.state.language = 'ru';
    f.slots.header!.at(-1).calls.openPlan({ source: 'src', plan: 'P-1' });
    f.state.language = 'zh-CN';
    f.slots.header!.at(-1).calls.openPlan({ source: 'src', plan: 'P-1' });
    same(f.state.notified, [en, ru, zh]);
  });
}

test('a plan the surface resolves later leaves the reading in place meanwhile, and only the latest request counts', async () => {
  const f = await withChange(shellFixture());
  f.reading.render('en');
  const held: ((o: string) => void)[] = [];
  f.state.openOutcome = new Promise<string>(resolve => { held.push(resolve); });
  f.slots.header!.at(-1).calls.openPlan({ source: 'src', plan: 'P-1' });
  assert.equal(f.reading.shown, 'change', 'nothing closes while the plan is being resolved');
  // A second request supersedes the first.
  f.state.openOutcome = new Promise<string>(resolve => { held.push(resolve); });
  f.slots.header!.at(-1).calls.openPlan({ source: 'src', plan: 'P-2' });
  held[0]!('gone');
  await f.settle();
  same(f.state.notified, [], 'a superseded request says nothing');
  assert.equal(f.reading.shown, 'change');
  held[1]!('gone');
  await f.settle();
  assert.equal(f.state.notified.length, 1);
  assert.equal(f.reading.shown, 'change', 'a plan that is gone is not a reason to leave');
  // A resolved plan closes the reading.
  f.state.openOutcome = Promise.resolve('opened');
  f.slots.header!.at(-1).calls.openPlan({ source: 'src', plan: 'P-1' });
  await f.settle();
  assert.equal(f.reading.shown, 'none');
});

test('the reading has an epoch that every closing moves on, so a surface can tell the reading it began in from a later one', async () => {
  const f = await withChange(shellFixture());
  const first = f.reading.epoch;
  assert.equal(f.reading.epoch, first, 'it does not move while the reading stays');
  f.reading.close();
  assert.notEqual(f.reading.epoch, first);
  f.reading.show(DIR);
  const second = f.reading.epoch;
  f.reading.close();
  assert.notEqual(f.reading.epoch, second);
});

test('a late failure after the reader left OpenSpec, and a surface that throws, are handled without a stray word', async () => {
  const f = await withChange(shellFixture());
  f.reading.render('en');
  let late!: (o: string) => void;
  f.state.openOutcome = new Promise<string>(resolve => { late = resolve; });
  f.slots.header!.at(-1).calls.openPlan({ source: 'src', plan: 'P-1' });
  f.reading.close();
  late('gone');
  await f.settle();
  same(f.state.notified, [], 'the reading is closed: there is no one to tell');
  const g = await withChange(shellFixture());
  g.reading.render('en');
  g.state.openOutcome = Promise.reject(new Error('read failed'));
  g.slots.header!.at(-1).calls.openPlan({ source: 'src', plan: 'P-1' });
  await g.settle();
  assert.equal(g.reading.shown, 'change');
  assert.equal(g.state.notified.length, 1);
});

test('every slot gets the same callbacks and nothing else that reads or writes', async () => {
  const f = await withChange(shellFixture());
  f.reading.render('en');
  const stage = shellFixture();
  stage.reading.show(DIR);
  stage.reading.render('en');
  f.slots.stage!.push(...stage.slots.stage!);
  for (const slots of [f.slots.stage!, f.slots.header!, f.slots.map!, f.slots.drafts!]) {
    for (const slot of slots) same(Object.keys(slot.calls).sort(), ['announce', 'back', 'backToPlan', 'chooseChange', 'composeDraft', 'openPlan', 'openUrl', 'refresh', 'refreshList', 'sessionLabel']);
  }
  const keys = (slot: object) => Object.keys(slot).sort();
  same(keys(f.slots.map!.at(-1)), ['calls', 'change', 'locale', 'placement']);
  same(keys(f.slots.header!.at(-1)), ['actions', 'calls', 'change', 'chooser', 'fromPlan', 'locale', 'placement', 'scope', 'stage']);
  same(keys(f.slots.stage!.at(-1)), ['calls', 'drafts', 'locale', 'openChange', 'placement', 'scope', 'stage']);
  same(keys(f.slots.drafts!.at(-1)), ['calls', 'change', 'locale', 'placement', 'scope', 'where']);
});

test('a draft is appended once, never sent, and a refusal or an unknown answer is reported as such', async () => {
  const f = shellFixture();
  f.reading.show(DIR);
  f.reading.render('en');
  const compose = f.slots.stage!.at(-1).calls.composeDraft;
  assert.equal(await compose('Draft one'), 'added');
  f.state.compose = async () => { throw Object.assign(new Error('x'), { code: 'HOST_REFUSED' }); };
  assert.equal(await compose('Draft two'), 'refused');
  f.state.compose = async () => { throw Object.assign(new Error('x'), { code: 'HOST_TIMEOUT' }); };
  assert.equal(await compose('Draft three'), 'uncertain');
  f.state.compose = async () => { throw new Error('lost'); };
  assert.equal(await compose('Draft four'), 'uncertain');
  same(f.state.composed, ['Draft one', 'Draft two', 'Draft three', 'Draft four'], 'one call each, none retried');
});

test('the view switch carries the chosen view to the right slot and a stale setter does nothing', async () => {
  const f = await withChange(shellFixture());
  const first = f.reading.render('en');
  const setView = f.slots.header!.at(-1).change.setView;
  setView('list');
  f.reading.render('en');
  assert.equal(f.slots.list!.length, 1);
  setView('history');
  f.reading.render('en');
  assert.equal(f.slots.history!.length, 1);
  void first;
  f.reading.close();
  const changed = f.state.changed;
  setView('document');
  assert.equal(f.state.changed, changed, 'a setter of a closed reading is inert');
});

test('links and session titles go through the frame, and the list filter lives in the reading only', async () => {
  const f = await withChange(shellFixture());
  f.reading.render('en');
  const calls = f.slots.map!.at(-1).calls;
  calls.openUrl('https://example.test/issue/1');
  same(f.state.urls, ['https://example.test/issue/1']);
  assert.equal(calls.sessionLabel('ses_abc'), 'label:ses_abc');
  assert.equal(f.switches.at(-1)!.filter, undefined, 'only List offers the filter');
  f.slots.map!.at(-1).change.setView('list');
  f.reading.render('en');
  const filter = f.switches.at(-1)!;
  assert.equal(filter.view, 'list');
  assert.equal(filter.filter.unfinished, false, 'all tasks by default');
  const changed = f.state.changed;
  filter.filter.set(true);
  assert.equal(f.state.changed, changed + 1);
  f.reading.render('en');
  assert.equal(f.switches.at(-1)!.filter.unfinished, true);
  assert.equal(f.slots.list!.at(-1).change.unfinished, true);
  f.slots.list!.at(-1).change.setUnfinished(true);
  assert.equal(f.state.changed, changed + 1, 'no change, no repaint');
  f.reading.close();
  filter.filter.set(false);
  assert.equal(f.state.changed, changed + 2, 'only the close repainted; a setter of a closed reading is inert');
  await withChange(f);
  f.reading.render('en');
  assert.equal(f.slots.map!.at(-1).change.unfinished, false, 'another opening starts with all tasks, nothing was kept');
});

// --- placement ----------------------------------------------------------------------------------------

test('placement: rail and narrow board take one part; the wide board has the stage board beside the change or a neutral empty state', async () => {
  const rail = shellFixture({ surface: 'panel' });
  rail.reading.show(DIR);
  const railParts = rail.reading.render('en');
  assert.equal(railParts.column, null);
  assert.equal(rail.slots.stage!.at(-1).placement, 'rail');

  const wide = shellFixture({ surface: 'page', wide: true });
  wide.reading.show(DIR);
  const noChange = wide.reading.render('en');
  assert.equal(wide.slots.stage!.at(-1).placement, 'board');
  assert.equal(noChange.column.dataset.testid, 'openspec-stage');
  assert.equal(noChange.detail.dataset.testid, 'openspec-detail-empty', 'no plan is shown beside the stage board');
  assert.equal(noChange.detail.getAttribute('role'), 'status');
  wide.take('changes')[0]!.resolve(ok(listReply(['add-export'])));
  await wide.settle();
  wide.reading.chooseChange(wt('add-export'));
  const beside = wide.reading.render('en');
  assert.equal(beside.column.dataset.testid, 'openspec-stage', 'the stage board stays beside a change');
  assert.equal(beside.detail.dataset.testid, 'openspec-change');
  assert.equal(wide.slots.header!.at(-1).chooser, false, 'no chooser beside the stage board');

  const narrow = shellFixture({ surface: 'page', wide: false });
  narrow.reading.show(DIR);
  const stageOnly = narrow.reading.render('en');
  assert.equal(stageOnly.column, null);
  assert.equal(stageOnly.detail.dataset.testid, 'openspec-stage');
  assert.equal(narrow.slots.stage!.at(-1).placement, 'board-narrow');
  narrow.take('changes')[0]!.resolve(ok(listReply(['add-export'])));
  await narrow.settle();
  narrow.reading.chooseChange(wt('add-export'));
  const narrowChange = narrow.reading.render('en');
  assert.equal(narrowChange.column, null);
  assert.equal(narrowChange.detail.dataset.testid, 'openspec-change');
  assert.equal(narrow.slots.header!.at(-1).chooser, true);

  await withChange(rail);
  rail.reading.render('en');
  assert.equal(rail.slots.header!.at(-1).chooser, true);
});

test('crossing the browse breakpoint repaints the board, and closing stops listening', () => {
  const f = shellFixture({ surface: 'page', wide: true });
  f.reading.show(DIR);
  f.reading.render('en');
  assert.equal(f.state.wideListeners.size, 1);
  const before = f.state.changed;
  f.state.wide = false;
  f.state.wideListeners.forEach(l => l());
  assert.equal(f.state.changed, before + 1);
  f.reading.close();
  assert.equal(f.state.wideListeners.size, 0);
});

test('the wide-board empty state and the entry words come in English, Russian and Chinese', () => {
  const f = shellFixture({ surface: 'page', wide: true });
  f.reading.show(DIR);
  const seen = new Set<string>();
  for (const locale of ['en', 'ru', 'zh-CN'] as const) {
    const text = f.exports.openspecEntryText(locale);
    for (const value of Object.values(text) as string[]) assert.ok(value.length > 0);
    seen.add(text.entry);
    const title = f.reading.render(locale).detail.children[0].textContent;
    assert.equal(title, text.choose);
  }
  assert.equal(seen.size, 3);
  assert.equal(f.exports.openspecEntryText('ru').entry, 'Изменения OpenSpec');
  assert.equal(f.exports.openspecEntryText('zh-CN').entry, 'OpenSpec 变更');
});

// --- the workspace list and the indicator rule ----------------------------------------------------------

test('the workspace list is the host project roots and ready worktrees, each once', () => {
  const f = shellFixture();
  const snapshot = {
    projects: [{ id: 'p1', name: 'alpha', directory: DIR }, { id: 'p2', name: 'beta', directory: `${OTHER}/` }],
    worktrees: new Map<string, unknown>([
      ['p1', { state: 'ready', records: [{ directory: TREE, name: 'alpha-tree', status: 'ready' }, { directory: `${DIR}/`, name: 'dup', status: 'ready' }, { directory: '/fixture/gone', name: 'gone', status: 'removing' }] }],
      ['p2', { state: 'loading', records: [{ directory: '/fixture/loading', name: 'loading', status: 'ready' }] }],
    ]),
  };
  same(f.exports.workspaceEntries(snapshot).map((e: any) => [e.directory, e.name, e.kind]),
    [[DIR, 'alpha', 'project'], [`${OTHER}/`, 'beta', 'project'], [TREE, 'alpha-tree', 'worktree']]);
});

test('the indicator is shown beside the stage board or a change only for an incomplete zero', () => {
  const page = surfacePage(), { incompleteZeroShown } = shellFixture().exports;
  const root = (count: boolean, toggle = true) => {
    const r = page.el('div'), t = page.el('button');
    t.dataset.testid = 'needs-you-toggle';
    if (count) t.append(page.el('span', 'ap-inbox-count'));
    if (toggle) r.append(t);
    return r;
  };
  const ready = (complete: boolean) => ({ model: { availability: 'ready', complete } });
  assert.equal(incompleteZeroShown(root(false), ready(false), false), true, 'an entry with no number and a count that may be low');
  assert.equal(incompleteZeroShown(root(true), ready(false), false), false, 'a counted entry keeps its own plus sign');
  assert.equal(incompleteZeroShown(root(false), ready(true), false), false, 'a complete zero needs no note');
  assert.equal(incompleteZeroShown(root(false), ready(true), true), true, 'a truncated list is not complete');
  assert.equal(incompleteZeroShown(root(false, false), ready(false), false), false, 'no entry, no zero to qualify');
  assert.equal(incompleteZeroShown(root(false), { model: { availability: 'unsupported', complete: false } }, false), false);
  assert.equal(incompleteZeroShown(root(false), null, false), false);
  const app = read('ui/shared/app.ts');
  assert.match(app, /openspec\?\.checked \|\| beads\?\.checked \? incompleteZeroShown\(root, vc\.inbox, !!vc\.read\?\.truncated\) : !root\.querySelector\('\.ap-surface-panel'\)/);
});

// --- the rail's More menu -----------------------------------------------------------------------------------

function railFixture(options: { board?: boolean; locale?: string } = {}) {
  const page = surfacePage(), { menus, stub } = recordMenus();
  const { exports } = loadUi('ui/shared/progress-shell.ts', { page, stubs: {
    'ui/shared/primitives.ts': stub,
    'ui/shared/change-digest-checkpoint.ts': () => ({ CheckpointStore: class { async read() { return { state: 'absent' }; } } }),
  } });
  const plan = parsePlansPage(JSON.stringify(plansPage([P1]))).data[0]!;
  const closed: string[] = [];
  const reading = { available: true, checked: false, changeOpen: false, shown: [] as unknown[],
    // The change the plan's document lies in, and the requests to open it.
    follows: null as unknown, seeking: false, sought: [] as any[],
    changeOf(_path: unknown) { return this.follows; }, seekingFor(_plan: string) { return this.seeking; },
    openPlanChange(plan: string, change: unknown, still: () => boolean, opened: () => void) { this.sought.push({ plan, change, still, opened }); },
    entryText: (locale: string) => ({ entry: locale === 'ru' ? 'Изменения OpenSpec' : 'OpenSpec changes', hint: 'Hint' }),
    show(directory: string | null) { this.shown.push(directory); this.checked = true; }, close() { this.checked = false; this.changeOpen = false; closed.push('closed'); },
    render: () => ({ column: null, detail: page.el('div') }) };
  const vc = viewContext({ ctx: { features: { deviceStorage: true }, connection: { account: 'fixture' } }, session: { id: 's1' }, directory: DIR,
    env: { locale: options.locale ?? 'en', now: Date.now(), boundSource: plan.sourceId }, read: { storeId: 'store', binding: { sourceId: plan.sourceId, verified: true } },
    summary: () => ({ open: () => true, preview: null }), reading: {}, setUi() {}, quiet: { hide: true, supported: true, error: null, saving: false },
    cancelPlan: () => ({ eligible: true, open() {} }), openspec: reading,
  });
  const shell = new exports.ProgressShell();
  const panelClosed: string[] = [];
  const paint = (p: any = plan) => {
    const root = page.el('main'), rail = page.el('div');
    const opts: any = options.board ? { board: true, renderPanel: () => page.el('div'), closePanel: (k: string) => panelClosed.push(k) }
      : { railActions: rail, renderPanel: (k: string) => k === 'openspec' ? vc.openspec.render().detail : page.el('div'), closePanel: (k: string) => panelClosed.push(k) };
    shell.reconcile(vc, p, opts);
    const opened = shell.paint(root, vc, p, opts);
    return { root, opened, items: menus.at(-1)?.items as any[] | undefined, menu: menus.at(-1) };
  };
  return { shell, vc, reading, plan, paint, menus, closed, panelClosed };
}
const ids = (items: any[] | undefined) => (items ?? []).map(i => ('separator' in i ? '---' : i.id));

test('rail More with a plan lists the entry directly after Sessions and before the separator', () => {
  const f = railFixture();
  const { items } = f.paint();
  same(ids(items), ['summary-progress', 'summary-handoff', 'sessions', 'openspec', '---', 'quiet-plan-filter', 'settings', '---', 'finish-cancelled']);
  assert.equal(items!.find(i => i.id === 'openspec').label, 'OpenSpec changes');
});

test('rail More without a plan lists the entry first, with a separator after it', () => {
  const f = railFixture();
  same(ids(f.paint(null).items), ['openspec', '---', 'quiet-plan-filter', 'settings']);
});

test('rail More with a change open drops the plan rows and keeps the entry, which returns to the stage board', () => {
  const f = railFixture();
  f.reading.checked = true; f.reading.changeOpen = true;
  f.shell.reconcile(f.vc, f.plan, {});
  const { items, menu } = f.paint();
  same(ids(items), ['openspec', '---', 'quiet-plan-filter', 'settings']);
  for (const gone of ['summary-progress', 'summary-handoff', 'preview-completions', 'sessions', 'finish-cancelled']) assert.equal(ids(items).includes(gone), false, gone);
  f.reading.shown.length = 0;
  menu.onSelect('openspec');
  same(f.reading.shown, [DIR], 'the entry asks for the session\'s folder');
  assert.equal(f.shell.activePanel, 'openspec');
});

test('the rail entry opens a temporary panel; Back returns to More and closes the reading', () => {
  const f = railFixture();
  const { menu } = f.paint();
  menu.onSelect('openspec');
  const again = f.paint();
  assert.equal(again.opened, true);
  const panel = again.root.hook('surface-panel-openspec')!;
  assert.equal(panel.getAttribute('aria-label'), 'OpenSpec changes');
  assert.equal(panel.hook('surface-panel-heading')!.textContent, 'OpenSpec changes');
  panel.querySelector('[data-testid="surface-panel-back"] button')!.click();
  assert.equal(f.shell.activePanel, null);
  same(f.panelClosed, ['openspec'], 'the surface is told the panel closed');
  assert.equal(f.paint().opened, false);
});

test('a panel whose reading ended is closed at the next paint', () => {
  const f = railFixture();
  f.paint().menu.onSelect('openspec');
  assert.equal(f.paint().opened, true);
  f.reading.checked = false;
  assert.equal(f.paint().opened, false);
  assert.equal(f.shell.activePanel, null);
});

const switchOf = (root: any) => root.hook('reading-switch');
const segment = (root: any, id: string) => root.hook(`reading-switch-${id}`)?.querySelector('button');

test('the rail offers OpenSpec beside every plan where More does: the list for a plan that follows no change, and Plan goes back', () => {
  const f = railFixture();
  const first = f.paint().root;
  assert.equal(segment(first, 'plan').getAttribute('aria-pressed'), 'true');
  assert.equal(segment(first, 'openspec').getAttribute('aria-label'), 'OpenSpec changes');
  segment(first, 'openspec').click();
  same(f.reading.shown, [DIR]);
  assert.equal(f.shell.activePanel, 'openspec');
  const open = f.paint().root;
  assert.equal(segment(open, 'openspec').getAttribute('aria-pressed'), 'true');
  segment(open, 'openspec').click();
  same(f.reading.shown, [DIR], 'the shown list is not opened again');
  segment(open, 'plan').click();
  assert.equal(f.shell.activePanel, null);
  same(f.panelClosed, ['openspec']);
});

test('a plan that follows a change opens that change, and the panel comes only once the change is found', () => {
  const f = railFixture();
  f.reading.follows = { directory: DIR, name: 'add-search', target: { kind: 'active', name: 'add-search' } };
  const root = f.paint().root;
  assert.equal(segment(root, 'openspec').getAttribute('aria-label'), 'OpenSpec change: add-search');
  segment(root, 'openspec').click();
  assert.equal(f.shell.activePanel, null, 'the plan stays until then');
  const [sought] = f.reading.sought;
  assert.equal(sought.plan, f.plan.key);
  assert.equal(sought.still(), true);
  f.reading.seeking = true;
  assert.equal(segment(f.paint().root, 'openspec').getAttribute('aria-busy'), 'true');
  f.reading.checked = true; f.reading.changeOpen = true;
  sought.opened();
  assert.equal(f.shell.activePanel, 'openspec');
  // Another plan in the reader's hands ends the wish.
  f.paint({ ...f.plan, key: 'src/other', id: 'other' });
  assert.equal(sought.still(), false);
});

test('under Setup, Troubleshooting, OpenSpec changes and Beads issues only the plan\'s title, its menu and the switch are left', () => {
  const f = railFixture(), plan = (root: any) => ['state-word', 'counts', 'plan-progress', 'plan-status-line'].filter(id => root.hook(id));
  same(plan(f.paint().root), ['state-word', 'counts', 'plan-progress', 'plan-status-line']);
  for (const kind of ['setup', 'troubleshooting', 'openspec']) {
    f.paint().menu.onSelect(kind);
    const { root } = f.paint();
    assert.equal(f.shell.activePanel, kind);
    same(plan(root), [], `${kind}: one reading at a time`);
    assert.equal(root.hook('surface-header')!.querySelector('.ap-meta'), null);
    same(['plan', 'openspec'].map(id => segment(root, id).getAttribute('aria-pressed')), kind === 'openspec' ? ['false', 'true'] : ['false', 'false'], `${kind}: the switch does not call the plan shown`);
    segment(root, 'plan').click();
    assert.equal(f.shell.activePanel, null, `${kind}: Plan leads back`);
    same(plan(f.paint().root).length, 4, 'the plan says its state again');
  }
  f.paint().menu.onSelect('sessions');
  same(plan(f.paint().root).length, 4, 'Sessions is the plan\'s own');
  f.vc.health = { ...f.vc.health, planCleanup: 1 };
  const closed = { ...f.plan, lifecycle: 'completed' }, rows = () => f.paint(closed).menu.items.map((i: { id?: string }) => i.id).filter((id?: string) => id?.startsWith('cleanup-'));
  same(rows(), ['cleanup-archive', 'cleanup-delete']);
  f.paint(closed).menu.onSelect('openspec');
  same(rows(), [], 'no Archive of the plan under a change');
  f.vc.cleanup = { ...f.vc.cleanup, target: { key: closed.key, title: closed.title } };
  assert.ok(f.paint(closed).root.hook('cleanup-confirm'), 'an open question stays');
});

test('the board offers the switch only for a plan that follows a change, and Hide takes it away everywhere', () => {
  const board = railFixture({ board: true });
  assert.equal(switchOf(board.paint().root), null);
  board.reading.follows = { directory: DIR, name: 'add-search', target: { kind: 'active', name: 'add-search' } };
  const root = board.paint().root;
  segment(root, 'openspec').click();
  assert.equal(board.reading.sought.length, 1);
  board.reading.sought[0].opened();
  assert.equal(board.shell.activePanel, null, 'the board shows the change in its own columns');
  for (const f of [board, railFixture()]) {
    f.reading.follows = board.reading.follows;
    f.vc.planningTools = { choice: () => ({ value: 'hide' }), offered: () => false, status: () => '' };
    assert.equal(switchOf(f.paint().root), null);
  }
});

test('the switch speaks the interface language', () => {
  for (const [locale, plan, name] of [['ru', 'План', 'Изменение OpenSpec: $& x'], ['zh-CN', '计划', 'OpenSpec 变更：$& x']] as const) {
    const f = railFixture({ locale });
    f.reading.follows = { directory: DIR, name: '$& x', target: { kind: 'active', name: '$& x' } };
    const root = f.paint().root;
    assert.equal(segment(root, 'plan').textContent, plan);
    assert.equal(segment(root, 'openspec').getAttribute('aria-label'), name);
  }
});

test('without the capability the rail More is as before and has no panel', () => {
  const before = ['summary-progress', 'summary-handoff', 'sessions', '---', 'quiet-plan-filter', 'settings', '---', 'finish-cancelled'];
  for (const reading of [undefined, null, { available: false, checked: false, changeOpen: false, entryText: () => { throw new Error('unused'); } }]) {
    const f = railFixture();
    f.vc.openspec = reading;
    same(ids(f.paint().items), before);
    same(ids(f.paint(null).items), ['quiet-plan-filter', 'settings']);
  }
});

test('the board More never lists the entry and is not offered for a change', () => {
  const f = railFixture({ board: true });
  same(ids(f.paint().items), ['summary-progress', 'summary-handoff', 'sessions', 'finish-cancelled']);
  f.reading.checked = true; f.reading.changeOpen = true;
  same(ids(f.paint().items), ['summary-progress', 'summary-handoff', 'sessions', 'finish-cancelled']);
});

test('the rail More names the entry in Russian and Chinese through the reading', () => {
  const f = railFixture({ locale: 'ru' });
  assert.equal(f.paint().items!.find(i => i.id === 'openspec').label, 'Изменения OpenSpec');
});

// --- the board's Plans menu ---------------------------------------------------------------------------------

function plansMenuFixture(options: { cleanup?: boolean; insights?: boolean; openspec?: unknown; search?: unknown } = {}) {
  const page = surfacePage(), { menus, stub } = recordMenus();
  const vc = viewContext({
    health: { planCleanup: options.cleanup ? 1 : 0, planInsights: options.insights ? 1 : 0 }, read: {}, ui: { insightsPage: null, search: options.search ?? null, archived: false },
    directory: DIR, openspec: options.openspec, setUi() {},
  });
  const { internals } = loadSurface('page', { page, state: { selectionChanged() {} }, stubs: { 'ui/shared/primitives.ts': stub } });
  return { mount: () => internals.plansMenuMount(vc, page.root) as boolean, get menu() { return menus.at(-1); }, get mounted() { return !!page.root.hook('plans-menu'); } };
}
const reading = (state: { checked?: boolean } = {}) => {
  const calls: string[] = [];
  return { available: true, changeOf: () => null, get checked() { return !!state.checked; }, entryText: () => ({ entry: 'OpenSpec changes', hint: 'Hint' }),
    defaultDirectory: (directory: string | null) => directory, show(directory: string | null) { calls.push(`show:${directory}`); state.checked = true; }, close() { calls.push('close'); state.checked = false; }, calls };
};

test('Plans menu: the entry is last and a checkbox; the order is Select plans, Tidy, Insights, OpenSpec changes', () => {
  const r = reading();
  const f = plansMenuFixture({ cleanup: true, insights: true, openspec: r });
  assert.equal(f.mount(), true);
  same(f.menu!.items.map((i: any) => i.testId), ['plans-select', 'tidy-open', 'board-insights', 'board-openspec']);
  const entry = f.menu!.items.at(-1);
  assert.equal(entry.label, 'OpenSpec changes');
  assert.equal(entry.checked, false);
  assert.equal(typeof entry.checked, 'boolean', 'a checked entry is a menuitemcheckbox');
  f.menu!.onSelect('openspec');
  same(r.calls, [`show:${DIR}`]);
  f.mount();
  assert.equal(f.menu!.items.at(-1).checked, true);
  f.menu!.onSelect('openspec');
  same(r.calls, [`show:${DIR}`, 'close']);
});

test('Plans menu: with the entry advertised the menu exists with the entry alone', () => {
  const f = plansMenuFixture({ openspec: reading() });
  assert.equal(f.mount(), true);
  same(f.menu!.items.map((i: any) => i.id), ['openspec']);
});

test('Plans menu: without the entry both menus are as before, and an empty Plans menu is still absent', () => {
  for (const openspec of [undefined, null, { available: false, checked: false, entryText: () => { throw new Error('unused'); } }]) {
    const empty = plansMenuFixture({ openspec });
    assert.equal(empty.mount(), false);
    assert.equal(empty.mounted, false);
    const full = plansMenuFixture({ cleanup: true, insights: true, openspec });
    assert.equal(full.mount(), true);
    same(full.menu!.items.map((i: any) => i.testId), ['plans-select', 'tidy-open', 'board-insights']);
    same(full.menu!.items.map((i: any) => i.id), ['select', 'tidy', 'insights']);
  }
});

// --- the board's list controls ----------------------------------------------------------------------------------

test('using the list controls leaves the stage board; a selection change does not', () => {
  const ui = { archived: false, filters: { project: 'all' }, search: null, selected: null, insightsPage: null };
  const run = (change: object, checked = true) => {
    const r = reading({ checked });
    loadSurface('page', { state: { frame: { openspec: r } } }).hooks.beforeUiChange(ui, { ...ui, ...change });
    return r.calls;
  };
  same(run({ selected: 'k' }), [], 'a plan chosen elsewhere does not end the reading');
  same(run({ draft: 'typing' }), [], 'typing a search is not leaving');
  same(run({ search: { key: 'q' } }), ['close'], 'a submitted search');
  same(run({ archived: true }), ['close'], 'Current and Archived');
  same(run({ filters: { project: 'p' } }), ['close'], 'a filter');
  same(run({ insightsPage: 0 }), ['close'], 'Insights');
  same(run({ archived: true }, false), [], 'a reading that is not shown is left alone');
});

// --- the Settings gear and the rail panel stay put ---------------------------------------------------------

test('the board paint reconciles its shell with no plan while the stage board or a change is shown, so one paint never flips the key twice', () => {
  const { data: [plan], envelope } = parsePlansPage(JSON.stringify(plansPage([P1])));
  for (const shown of [true, false]) {
    const plans: unknown[] = [];
    const page = surfacePage(), { hooks, internals } = loadSurface('page', { page });
    const { shell } = internals, reconcile = shell.reconcile;
    shell.reconcile = (vc: unknown, plan: unknown, options: unknown) => { plans.push(plan); reconcile.call(shell, vc, plan, options); };
    const openspec = { ...reading({ checked: shown }), attach() {}, render: () => ({ column: null, detail: page.el('div') }) };
    hooks.paint(page.root, viewContext({ read: { ...envelope, plans: [plan], captureEnabled: true }, ui: hooks.initialUi(), health: { ready: true }, openspec }));
    assert.equal(plans.length >= 1, true);
    for (const reconciled of plans) assert.equal(reconciled, shown ? null : plan, shown ? 'no plan while OpenSpec is shown' : 'the plan as before');
  }
});

test('Settings chosen on the board keeps its menu across paints that reconcile with no plan, and a plan-then-none pair would not', () => {
  const f = railFixture({ board: true });
  const paint = (plan: unknown) => { f.shell.reconcile(f.vc, plan, { board: true }); f.shell.settingsButton(f.vc); };
  paint(null);
  const settings = f.menus.at(-1);
  assert.ok(settings, 'a Settings menu is mounted');
  settings.onSelect('setup');
  assert.equal(f.shell.activePanel, 'setup');
  paint(null);
  assert.equal(f.shell.activePanel, 'setup', 'the next paint does not close it');
  assert.equal(f.menus.length, 1, 'and does not rebuild the menu');
  // The pairing the page used to make with the stage board shown: the plan first, then none in the footer.
  f.shell.reconcile(f.vc, f.plan, { board: true });
  assert.equal(f.shell.activePanel, null, 'a key flip closes what was open');
});

test('the rail OpenSpec panel survives a refresh, a plan appearing and a plan leaving; an account change closes it', () => {
  const f = railFixture();
  f.paint(null).menu.onSelect('openspec');
  assert.equal(f.paint(null).opened, true);
  assert.equal(f.paint(f.plan).opened, true, 'the session\'s first plan arrives');
  assert.equal(f.shell.activePanel, 'openspec');
  f.shell.reset(true);
  assert.equal(f.shell.activePanel, 'openspec', 'a same-reading refresh');
  assert.equal(f.paint(null).opened, true, 'the plan leaves again');
  f.vc.ctx = { ...f.vc.ctx, connection: { account: 'other' } };
  assert.equal(f.paint(null).opened, false, 'another account ends it');
  assert.equal(f.shell.activePanel, null);
});

// --- change reads that fail, the seam's additions -----------------------------------------------------------

test('a busy, failed or malformed change read is said in place; only a refused one returns to the stage board', async () => {
  for (const reason of ['busy', 'failed', 'malformed']) {
    const f = await withChange(shellFixture());
    f.take('change')[0]!.resolve(failed(reason));
    await f.settle();
    assert.equal(f.reading.shown, 'change', reason);
    f.reading.render('en');
    const change = f.slots.header!.at(-1).change;
    assert.equal(change.change.state, 'failed');
    assert.equal(change.change.reason, reason);
    f.reading.refresh();
    assert.equal(f.take('change').length, 2, 'Refresh reads it again');
  }
  for (const reason of ['not-found', 'invalid', 'conflict']) {
    const f = await withChange(shellFixture());
    f.take('change')[0]!.resolve(failed(reason));
    await f.settle();
    assert.equal(f.reading.shown, 'stage', reason);
  }
});

test('the refusal line clears once the reader opens a change again', async () => {
  const f = await withChange(shellFixture());
  f.take('change')[0]!.resolve(failed('not-found'));
  await f.settle();
  f.reading.render('en');
  assert.equal(f.slots.stage!.at(-1).stage.returned.reason, 'not-found');
  f.reading.chooseChange(wt('trim-notes'));
  f.reading.show(DIR);
  f.reading.render('en');
  assert.equal(f.slots.stage!.at(-1).stage.returned, null);
});

test('a change reading carries a key that names its folder, its repository and its identity', async () => {
  const a = await withChange(shellFixture({ surface: 'page' }));
  a.reading.render('en');
  const first = a.slots.header!.at(-1).change.scopeKey as string;
  assert.equal(typeof first, 'string');
  const b = shellFixture({ surface: 'page' });
  b.reading.show(OTHER);
  b.take('changes')[0]!.resolve(ok(listReply(['add-export'])));
  await b.settle();
  b.reading.chooseChange(wt('add-export'));
  b.reading.render('en');
  assert.notEqual(b.slots.header!.at(-1).change.scopeKey, first, 'the same change name in another worktree is another reading');
  same(Object.keys(a.slots.header!.at(-1).change).sort(), ['change', 'documents', 'evidence', 'identity', 'scopeKey', 'setUnfinished', 'setView', 'unfinished', 'view']);
});

test('view modules may take optional lifecycle hooks: sync before painting, afterPaint, refreshed and retire', async () => {
  const { root } = surfacePage();
  const f = await withChange(shellFixture());
  f.lifecycle.length = 0;
  f.reading.render('en');
  assert.ok(f.lifecycle.includes('board:sync:add-export'));
  assert.ok(f.lifecycle.includes('reading:sync:add-export') || f.lifecycle.includes('map:sync:add-export'), 'the module of the shown view is synced');
  f.reading.afterPaint(root);
  assert.ok(['board', 'map', 'reading', 'drafts'].every(m => f.lifecycle.includes(`${m}:afterPaint:root`)));
  f.reading.refresh();
  assert.ok(['board', 'map', 'reading', 'drafts'].every(m => f.lifecycle.includes(`${m}:refreshed`)));
  f.lifecycle.length = 0;
  f.reading.close();
  assert.ok(['board', 'map', 'reading', 'drafts'].every(m => f.lifecycle.includes(`${m}:retire:close`)));
  f.reading.show(DIR);
  f.lifecycle.length = 0;
  f.state.workspace = entries(OTHER);
  f.reading.observe();
  assert.ok(f.lifecycle.includes('map:retire:retire'));
  f.reading.dispose();
  assert.ok(f.lifecycle.includes('map:retire:dispose'));
  f.reading.afterPaint(root); // after disposal: nothing throws
});

test('the host list is settled once its projects and every worktree list have answered', () => {
  const f = shellFixture();
  const project = { id: 'p1', directory: DIR, name: 'alpha' };
  const snap = (projectsState: string, trees: string) => ({ projectsState, projects: [project], worktrees: new Map([['p1', { state: trees, records: [] }]]) });
  same(f.exports.settledWorkspaceEntries(snap('ready', 'ready'), []).map((e: any) => e.directory), [DIR]);
  for (const [a, b] of [['loading', 'ready'], ['error', 'ready'], ['ready', 'loading']]) assert.equal(f.exports.settledWorkspaceEntries(snap(a!, b!), []), null, a + '/' + b);
  same(f.exports.settledWorkspaceEntries({ projectsState: 'off', projects: [], worktrees: new Map() }, []), []);
});

test('a failed worktree list costs only what that project never listed, and proves nothing gone', () => {
  const { settledWorkspaceEntries } = shellFixture().exports;
  const tree = (directory: string) => ({ directory, name: directory.split('/').pop()!, branch: '', status: 'ready' });
  const list = (state: string, ...dirs: string[]) => ({ state, records: dirs.map(tree) });
  const snap = (alpha: unknown, beta: unknown, betaRoot = OTHER) => ({ projectsState: 'ready', projects: [{ id: 'a', directory: DIR, name: 'alpha' }, { id: 'b', directory: betaRoot, name: 'beta' }], worktrees: new Map([['a', alpha], ['b', beta]]) });
  const dirs = (list: any) => list.map((e: any) => e.directory).sort();
  const betaTree = '/fixture/beta-tree';
  // Never listed: the other folders are there, and nothing is invented for the failed project.
  same(dirs(settledWorkspaceEntries(snap(list('ready', TREE), list('error')), [])), [DIR, TREE, OTHER].sort());
  // Listed before: the failure does not take it away, but the other project's own answer still does.
  const held = settledWorkspaceEntries(snap(list('ready', TREE), list('ready', betaTree)), []);
  same(dirs(settledWorkspaceEntries(snap(list('ready', TREE), list('error')), held)), [DIR, TREE, OTHER, betaTree].sort());
  same(dirs(settledWorkspaceEntries(snap(list('ready'), list('error')), held)), [DIR, OTHER, betaTree].sort());
  // The project's own later answer, or the same id with another root, ends what was held for it.
  same(dirs(settledWorkspaceEntries(snap(list('ready', TREE), list('ready')), held)), [DIR, TREE, OTHER].sort());
  same(dirs(settledWorkspaceEntries(snap(list('ready', TREE), list('error'), '/fixture/moved'), held)), [DIR, TREE, '/fixture/moved'].sort());
  // Loading is no answer at all.
  assert.equal(settledWorkspaceEntries(snap(list('error'), list('loading')), held), null);
});

// --- a conflict anywhere in the change leaves it, and an older page never overwrites the recovery ---------------

test('a root conflict on a document read returns to the stage board with the replacement list, like a conflicting change read', async () => {
  const f = await withChange(shellFixture());
  f.reading.render('en');
  f.slots.map!.at(-1).change.documents.request('proposal');
  f.take('document')[0]!.resolve({ ...failed('conflict'), list: ok(listReply(['only-one'], 'root-2')) });
  await f.settle();
  assert.equal(f.reading.shown, 'stage');
  assert.equal(f.reading.changeOpen, false, 'the old change and its token are dropped');
  f.reading.render('en');
  const stage = f.slots.stage!.at(-1).stage;
  assert.equal(stage.returned.reason, 'conflict');
  same(stage.active.value.changes.map((c: any) => c.identity.name), ['only-one']);
  assert.equal(stage.active.value.token, 'root-2');
  f.reading.chooseChange(wt('add-export'));
  assert.equal(f.reading.shown, 'stage', 'the old change is not in the new list, so it does not open on the old token');
});

test('a document that is merely not found stays in place', async () => {
  const f = await withChange(shellFixture());
  f.reading.render('en');
  f.slots.map!.at(-1).change.documents.request('proposal');
  f.take('document')[0]!.resolve(failed('not-found'));
  await f.settle();
  assert.equal(f.reading.shown, 'change');
});

for (const origin of ['change', 'document'] as const) test(`a list page still on its way when a ${origin} read conflicts cannot overwrite the recovered list or bring the old token back`, async () => {
  const f = shellFixture({ surface: 'page', wide: true });
  f.reading.show(DIR);
  f.take('changes')[0]!.resolve(ok(listReply(['add-export', 'trim-notes'], 'root-1', 'cursor-2')));
  await f.settle();
  f.reading.chooseChange(wt('add-export'));
  f.reading.render('en');
  // The wide board keeps the stage board beside the change: the reader asks for its next page while the change is open.
  f.slots.stage!.at(-1).stage.more(false);
  const page = f.take('changes')[1]!;
  same(page.request, { directory: DIR, cursor: 'cursor-2' });
  if (origin === 'document') f.slots.map!.at(-1).change.documents.request('proposal');
  const conflict = { ...failed('conflict'), list: ok(listReply(['only-one'], 'root-2')) };
  f.take(origin)[0]!.resolve(conflict);
  await f.settle();
  assert.equal(f.reading.shown, 'stage');
  // The older page answers late, from the root that moved.
  page.resolve(ok(listReply(['stale-one'], 'root-1')));
  await f.settle();
  f.reading.render('en');
  const stage = f.slots.stage!.at(-1).stage;
  same(stage.active.value.changes.map((c: any) => c.identity.name), ['only-one']);
  assert.equal(stage.active.value.token, 'root-2');
  assert.equal(page.live(), false);
});

test('a listing read page by page is incomplete when any page is, with every page\'s reasons', async () => {
  const done = { complete: true, reasons: [] };
  const f = shellFixture({ surface: 'page' });
  f.reading.show(DIR);
  f.take('changes')[0]!.resolve(ok({ ...listReply(['add-export'], 'root-1', 'cursor-2'), completeness: done }));
  await f.settle();
  f.reading.render('en');
  f.slots.stage!.at(-1).stage.more(false);
  // The later page was cut short and has nothing after it.
  f.take('changes')[1]!.resolve(ok({ ...listReply(['trim-notes'], 'root-1', null), completeness: { complete: false, reasons: ['request-timed-out'] } }));
  await f.settle();
  f.reading.render('en');
  const active = f.slots.stage!.at(-1).stage.active.value;
  same(active.changes.map((c: any) => c.identity.name), ['add-export', 'trim-notes']);
  same(active.reply.completeness, { complete: false, reasons: ['request-timed-out'] });
  assert.equal(active.next, null);
  // An incomplete first page stays incomplete after a complete one, and reasons are gathered once each.
  const g = shellFixture({ surface: 'page' });
  g.reading.show(DIR);
  g.take('changes')[0]!.resolve(ok({ ...listReply(['add-export'], 'root-1', 'cursor-2'), completeness: { complete: false, reasons: ['file-linked'] } }));
  await g.settle();
  g.reading.render('en');
  g.slots.stage!.at(-1).stage.more(false);
  g.take('changes')[1]!.resolve(ok({ ...listReply(['trim-notes'], 'root-1', 'cursor-3'), completeness: { complete: false, reasons: ['file-linked', 'bound-reached'] } }));
  await g.settle();
  g.reading.render('en');
  same(g.slots.stage!.at(-1).stage.active.value.reply.completeness, { complete: false, reasons: ['file-linked', 'bound-reached'] });
});

test('the stage board slot names the open change, and announcements go through the frame once', async () => {
  const f = await withChange(shellFixture({ surface: 'page', wide: true }));
  f.reading.render('en');
  assert.equal(f.slots.stage!.at(-1).openChange, JSON.stringify(wt('add-export')));
  assert.equal(f.slots.stage!.at(-1).openChange, f.exports.identityKey(wt('add-export')));
  f.reading.back?.();
  f.reading.close();
  f.reading.show(DIR);
  f.take('changes')[1]?.resolve(ok(listReply(['add-export'])));
  f.reading.render('en');
  assert.equal(f.slots.stage!.at(-1).openChange, null, 'none open');
  f.slots.stage!.at(-1).calls.announce('Copied');
  same(f.state.announced, ['Copied']);
  f.reading.dispose();
  f.slots.stage!.at(-1).calls.announce('Too late');
  same(f.state.announced, ['Copied'], 'a disposed reading says nothing');
});

// --- opening a plan from a change on the board ---------------------------------------------------------------

const BOARD_STORE = { storeId: 'store-1', binding: { sourceId: 'src', verified: true } };
const linkedHead = (archived: boolean) => ({
  ok: true as const,
  envelope: { ...BOARD_STORE, sources: [{ id: 'src', verified: true }] },
  plan: { key: 'src/plan-a', sourceId: 'src', id: 'plan-a', title: 'Plan A', revision: 5, cleanup: { state: archived ? 'archived' : 'visible', revision: archived ? 2 : 1 } },
});

interface LinkOptions {
  /** The plan is among the plans the board lists in its current mode. */
  listed?: boolean;
  /** The plan is a result of the search that is shown. */
  hit?: boolean;
  searching?: boolean;
  archivedMode?: boolean;
  head?: unknown | (() => Promise<unknown>);
  planCleanup?: number;
  /** The detail the frame has cached for the plan (`vc.detailPlan`). */
  cached?: unknown;
  /** The board's list holds no plan at all. */
  emptyList?: boolean;
}

/** The board's own `openPlanFromOpenSpec` and `selectedPlan`, run over scripted lists, searches and reads. */
function openPlanFixture(options: LinkOptions = {}) {
  const page = surfacePage();
  const calls: string[] = [];
  const ui: Record<string, unknown>[] = [];
  const heads: unknown[] = [];
  const pickers: any[] = [];
  const key = 'src/plan-a';
  const listed = [...(options.emptyList ? [] : [{ key: 'src/other' }]), ...(options.listed ? [{ key }] : [])];
  const hit = { plan: { key }, task: null };
  const vc = viewContext({
    read: { ...BOARD_STORE, plans: listed },
    ui: { archived: !!options.archivedMode, selected: null, filters: { project: 'p', worktree: 'all', session: 'all' } },
    health: { ready: true, planCleanup: options.planCleanup ?? 1 },
    openspec: { checked: true, epoch: 1 },
    env: { locale: 'en', now: 0 },
    setUi: (patch: Record<string, unknown>) => { ui.push(patch); Object.assign(vc.ui, patch); },
    service: () => ({ marker: 'service' }),
    detailPlan: () => options.cached ?? null,
  });
  const { hooks, internals } = loadSurface('page', { page, state: {
    frame: vc, ownerOf: () => 'owner', isSearching: () => !!options.searching,
    search: { select: (k: string | null) => { calls.push('select:' + k); }, selectedPlan: () => null, clear: () => { calls.push('clear'); }, retire() {}, hidden() {}, dispose() {} },
    searching: () => (options.searching ? { page: { hits: options.hit ? [hit] : [] }, run: 1 } : null),
    endSearch: () => { calls.push('endSearch'); options.searching = false; },
    openHit: (_vc: unknown, _v: unknown, h: any) => { calls.push('openHit:' + h.plan.key); },
    // The real derivation falls back to the first plan for a key it does not list.
    derivedBoard: () => ({ plans: listed, select: (k: string | null) => listed.find(p => p.key === k) ?? listed[0] ?? null }),
    readPlanHead: (_host: unknown, plan: unknown) => {
      heads.push(plan);
      const head = options.head ?? linkedHead(false);
      return typeof head === 'function' ? (head as () => Promise<unknown>)() : Promise.resolve(head);
    },
    planPicker: (picker: unknown) => { pickers.push(picker); return page.el('div'); },
  } });
  return {
    open: () => internals.openPlanFromOpenSpec(vc, { source: 'src', plan: 'plan-a' }) as unknown,
    selected: () => internals.selectedPlan(vc) as { key: string } | null,
    empty: () => internals.emptyBoard(vc) as boolean,
    chooser: () => { pickers.length = 0; internals.boardChooser(vc, internals.selectedPlan(vc), listed); return pickers.at(-1); },
    calls, ui, vc, heads, hooks, internals,
  };
}

test('a plan opened from a change during a search is the selection of the search itself when it is among the results', () => {
  const f = openPlanFixture({ searching: true, hit: true });
  assert.equal(f.open(), 'opened');
  same(f.calls, ['openHit:src/plan-a']);
  same(f.ui, []);
  same(f.heads, []);
});

test('a plan opened from a change during a search that does not show it, but the board lists, leaves the search first', () => {
  const f = openPlanFixture({ searching: true, listed: true });
  assert.equal(f.open(), 'opened');
  same(f.calls, ['endSearch']);
  assert.equal(f.ui.length, 1);
  assert.equal(f.ui[0]!.search, null);
  assert.equal(f.ui[0]!.selected, 'src/plan-a');
  same(f.heads, [], 'a listed plan needs no read');
});

test('a plan the board lists is selected at once', () => {
  const f = openPlanFixture({ listed: true });
  assert.equal(f.open(), 'opened');
  same(f.ui.map(u => u.selected), ['src/plan-a']);
  assert.equal(f.ui[0]!.archived, undefined, 'the mode is not changed');
  same(f.heads, []);
});

test('a plan of the other archive state is resolved, then opened in the mode it needs with the filters cleared', async () => {
  const f = openPlanFixture({ head: linkedHead(true) });
  const answer = f.open();
  assert.ok(answer instanceof Promise, 'the answer is not known until the plan is read');
  same(f.ui, [], 'nothing moves before the plan is resolved');
  assert.equal(await answer, 'opened');
  same(f.heads, [{ sourceId: 'src', id: 'plan-a' }]);
  assert.equal(f.ui.length, 1);
  assert.equal(f.ui[0]!.archived, true);
  assert.equal(f.ui[0]!.selected, 'src/plan-a');
  same(f.ui[0]!.filters, NO_FILTERS);
  assert.equal(f.ui[0]!.search, null);
  // The archived list may never hold the plan (a longer list than the board loads): the resolved plan is shown itself,
  // not the first plan of the list the derivation falls back to.
  assert.equal(f.selected()!.key, 'src/plan-a');
});

test('an archived plan opened while Archived plans is shown, and a current one beyond the loaded plans, keep the mode', async () => {
  const archived = openPlanFixture({ archivedMode: true, head: linkedHead(true) });
  assert.equal(await archived.open(), 'opened');
  assert.equal(archived.ui[0]!.archived, undefined);
  assert.equal(archived.selected()!.key, 'src/plan-a');
  const beyond = openPlanFixture({ head: linkedHead(false) });
  assert.equal(await beyond.open(), 'opened');
  same(beyond.ui.map(u => u.selected), ['src/plan-a']);
  assert.equal(beyond.ui[0]!.archived, undefined);
  assert.equal(beyond.selected()!.key, 'src/plan-a');
});

test('a resolved plan leaves a search that does not show it, and a listed plan wins over the held one', async () => {
  const f = openPlanFixture({ searching: true, head: linkedHead(false) });
  assert.equal(await f.open(), 'opened');
  same(f.calls, ['endSearch']);
  assert.equal(f.ui[0]!.search, null);
  assert.equal(f.selected()!.key, 'src/plan-a');
  // Once the board's own list holds it, the listed row is the plan.
  const listedRow = { key: 'src/plan-a', listed: true };
  f.internals.derivedBoard = () => ({ plans: [listedRow], select: () => listedRow });
  assert.equal(f.selected(), listedRow);
});

test('the held plan is dropped when another plan is selected', async () => {
  const f = openPlanFixture({ head: linkedHead(false) });
  await f.open();
  f.vc.ui.selected = 'src/other';
  assert.equal(f.selected()!.key, 'src/other');
});

test('a plan that is gone says so and moves nothing', async () => {
  const f = openPlanFixture({ head: { ok: false, failure: { kind: 'not-found' }, status: 404 } });
  assert.equal(await f.open(), 'gone');
  same(f.ui, []);
  same(f.calls, []);
});

test('a plan that could not be read, from another store, or in a mode the service cannot show says so and moves nothing', async () => {
  const failed = openPlanFixture({ head: { ok: false, failure: { kind: 'unavailable' }, status: 503 } });
  assert.equal(await failed.open(), 'unread');
  same(failed.ui, []);
  const other = linkedHead(false);
  other.envelope.storeId = 'store-2';
  const moved = openPlanFixture({ head: other });
  assert.equal(await moved.open(), 'unread');
  same(moved.ui, []);
  const unverified = linkedHead(false);
  unverified.envelope.sources = [{ id: 'src', verified: false }];
  assert.equal(await openPlanFixture({ head: unverified }).open(), 'unread');
  const noCleanup = openPlanFixture({ head: linkedHead(true), planCleanup: 0 });
  assert.equal(await noCleanup.open(), 'unread');
  same(noCleanup.ui, []);
});

test('leaving OpenSpec while the plan is being read stops the move', async () => {
  let release!: (v: unknown) => void;
  const f = openPlanFixture({ head: () => new Promise(resolve => { release = resolve; }) });
  const answer = f.open() as Promise<string>;
  f.vc.openspec.checked = false;
  release(linkedHead(true));
  assert.equal(await answer, 'unread');
  same(f.ui, [], 'the mode, the filters and the selection stay as the reader left them');
});

test('a plan held outside the list is read again on the list\'s own cadence, and a listed one is not', async () => {
  const f = openPlanFixture({ head: linkedHead(false) });
  await f.open();
  const refresh = f.hooks.refreshDetails;
  same(refresh(f.vc).map((p: any) => p.key), ['src/plan-a']);
  const listedRow = { key: 'src/plan-a' };
  f.internals.derivedBoard = () => ({ plans: [listedRow], select: () => listedRow });
  same(refresh(f.vc), [], 'the list carries it now');
  f.vc.ui.selected = 'src/other';
  same(refresh(f.vc), [], 'another selection');
});

test('closing the reading retires the pending move for good: reopening OpenSpec before the read ends does not revive it', async () => {
  let release!: (v: unknown) => void;
  const f = openPlanFixture({ head: () => new Promise(resolve => { release = resolve; }) });
  const answer = f.open() as Promise<string>;
  // Back to plans, then OpenSpec again: the reading is shown once more, but it is another reading.
  f.vc.openspec.epoch = 2;
  f.vc.openspec.checked = true;
  release(linkedHead(true));
  assert.equal(await answer, 'unread');
  same(f.ui, [], 'the old answer changes neither the mode nor the selection, so it cannot close the new reading');
});

test('a cached detail older than the resolved head never replaces it', async () => {
  // The cache still holds the plan as it was in Current plans; the head says it has been archived since.
  const stale = { key: 'src/plan-a', sourceId: 'src', id: 'plan-a', revision: 4, cleanup: { state: 'visible', revision: 1 } };
  const f = openPlanFixture({ head: linkedHead(true), cached: stale });
  assert.equal(await f.open(), 'opened');
  const shown = f.selected() as any;
  assert.equal(shown.key, 'src/plan-a', 'the board shows the linked plan, not another one');
  assert.equal(shown.cleanup.state, 'archived');
  same(f.hooks.wantDetails(f.vc).map((p: any) => p.key), ['src/plan-a'], 'its detail is still asked for');
  // A detail at least as current wins.
  const fresh = { ...stale, revision: 6, cleanup: { state: 'archived', revision: 2 } };
  const g = openPlanFixture({ head: linkedHead(true), cached: fresh });
  await g.open();
  assert.equal(g.selected(), fresh);
});

test('with a plan held outside the list the narrow board still has its chooser, listing the held plan and the others', async () => {
  const f = openPlanFixture({ head: linkedHead(false) });
  await f.open();
  const picker = f.chooser();
  assert.ok(picker, 'a chooser is offered');
  same(picker.options.map((o: any) => o.id), ['src/plan-a', 'src/other']);
  assert.equal(picker.value, 'src/plan-a');
  assert.equal(picker.index, 1);
  assert.equal(picker.count, 2);
  picker.onChange('src/other');
  assert.equal(f.ui.at(-1)!.selected, 'src/other');
});

test('a plan held outside an empty list is shown, not the empty state, and has no one-option chooser', async () => {
  const f = openPlanFixture({ head: linkedHead(false), emptyList: true });
  assert.equal(f.empty(), true, 'nothing is held: the board says there are no plans');
  assert.equal(await f.open(), 'opened');
  assert.equal(f.empty(), false, 'the opened plan is painted although the loaded list is empty');
  assert.equal(f.selected()!.key, 'src/plan-a');
  assert.equal(f.chooser(), undefined, 'there is no other plan to choose, so no chooser');
  f.vc.ui.selected = null;
  assert.equal(f.empty(), true, 'once the held plan is not the selection the empty state returns');
});

test('a plan held outside the list survives a cache reset of the same account, store and binding, and goes with a different one', async () => {
  const f = openPlanFixture({ head: linkedHead(false) });
  await f.open();
  // Another plan was archived or deleted: the list read evicts every cache and retires the view with `reset`.
  const retire = f.hooks.retire;
  retire('reset');
  assert.equal(f.selected()!.key, 'src/plan-a', 'the selection still names the plan the reader opened');
  retire('reset');
  assert.equal(f.selected()!.key, 'src/plan-a', 'and again on the next eviction');
  // A different account, store or binding is a different reading: the held plan is not carried over.
  f.internals.ownerOf = () => 'other-owner';
  assert.equal(f.selected()!.key, 'src/other');
});

test('the plan itself being removed ends the hold', async () => {
  const f = openPlanFixture({ head: linkedHead(false) });
  await f.open();
  const forget = f.hooks.forgetPlans;
  same(Object.keys((forget(new Set(['src/other']), f.vc.ui, f.vc) as object)), [], 'another plan going leaves it alone');
  assert.equal(f.selected()!.key, 'src/plan-a');
  forget(new Set(['src/plan-a']), f.vc.ui, f.vc);
  f.vc.ui.selected = 'src/plan-a';
  assert.equal(f.selected()!.key, 'src/other', 'a removed plan is not shown from the hold if it is selected again');
});

test('a plan read that is overtaken by another request, or by a frame that moved on, changes nothing', async () => {
  let release!: (v: unknown) => void;
  const f = openPlanFixture({ head: () => new Promise(resolve => { release = resolve; }) });
  const first = f.open() as Promise<string>;
  f.internals.linkTurn++;
  release(linkedHead(true));
  assert.equal(await first, 'unread');
  same(f.ui, []);
  let later!: (v: unknown) => void;
  const g = openPlanFixture({ head: () => new Promise(resolve => { later = resolve; }) });
  const second = g.open() as Promise<string>;
  g.vc.read = { ...BOARD_STORE, storeId: 'store-2', plans: [] };
  later(linkedHead(true));
  assert.equal(await second, 'unread');
  same(g.ui, []);
});

// --- the view tabs at a narrow width in Russian ---------------------------------------------------------------

test('plan and OpenSpec view buttons share a switch that wraps between buttons, not inside labels', async () => {
  const { OPENSPEC_SHELL_CSS } = await import('../../ui/shared/openspec-style.ts');
  const { CSS } = await import('../../ui/shared/style.ts');
  assert.match(CSS, /\.ap-surface-view-switch \.oc-sdk-btn\[data-size\]\{[^}]*white-space:nowrap/);
  assert.match(CSS, /\.ap-surface-view-switch\{[^}]*flex-wrap:wrap/);
  assert.doesNotMatch(OPENSPEC_SHELL_CSS, /\.ap-surface-view-switch[^}]*white-space/, 'the shell does not replace the shared label rule');
});
