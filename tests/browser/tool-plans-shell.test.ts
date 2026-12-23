// The shell of Project plans with its real readers, list and details, on the fake page: which tools are read, what the one list
// holds, one plan open at a time, one Refresh, the folder, and the way to a plan's OpenSpec change. Every reply comes from the
// synthetic projects and passes the contracts' own parsers. The map is a stand-in: Work Status has none either.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PROJECT_PLAN_ROUTES } from '../../shared/project-plans.ts';
import { beadsWorld, RELEASE_CUSTOM, releaseRows } from './beads-fixture.ts';
import type { FakeElement } from './fake-page.ts';
import { surfacePage } from './guest.ts';
import { filePlanOf, filePlansWorld, item, openspecWorld, samplePlans, sampleWorld } from './tool-plans-fixture.ts';
import { loadUi } from './ui-modules.ts';

const DIR = '/fixture/alpha', OTHER = '/fixture/beta', ALL = ['beads', 'gsd', 'omo', 'slim', 'openspec', 'speckit', 'superpowers'];
type Held = { path: string; body: any; release: (reply?: { status: number; body: string }) => void; live: () => boolean };
const beads = () => beadsWorld(releaseRows(), { custom: RELEASE_CUSTOM });

function fixture(options: { surface?: 'panel' | 'page'; choices?: Record<string, string>; uses?: Record<string, boolean | null>; health?: Record<string, number>; hold?: boolean; stores?: string[] } = {}) {
  const surface = options.surface ?? 'panel', page = surfacePage();
  const state = {
    account: 'a' as string | null, session: 's1' as string | null, directory: DIR as string | null, folders: [DIR, OTHER], wide: true, hold: options.hold ?? false,
    health: options.health ?? { openspecChanges: 1, beadsIssues: 1, projectPlans: 1 } as Record<string, number>, choices: { ...options.choices } as Record<string, string>, uses: { ...options.uses } as Record<string, boolean | null>,
    changed: 0, announced: [] as string[], asked: [] as { path: string; body: any }[], held: [] as Held[], composed: [] as string[], rechecked: 0, now: 1_000_000,
    openspec: openspecWorld({ stores: options.stores ?? [] }) as { answer(path: string, body: string): { status: number; body: string } }, beads: beads() as { answer(path: string, body: string): { status: number; body: string } | null }, files: sampleWorld() as { answer(path: string, body: string): { status: number; body: string } },
    listeners: new Set<() => void>(),
  };
  const { exports } = loadUi('ui/shared/project-plans-shell.ts', { page });
  const answer = (path: string, body: string) => (path.startsWith('/v1/beads/') ? state.beads : path.startsWith('/v1/openspec/') ? state.openspec : state.files).answer(path, body)!;
  const plans = new exports.ToolPlans({
    surface,
    tools: {
      choice: (tool: string) => ({ value: state.choices[tool] ?? 'auto', supported: true, pending: false }), offered: (tool: string) => (state.choices[tool] ?? 'auto') === 'show' || ((state.choices[tool] ?? 'auto') === 'auto' && state.uses[tool] !== false),
      uses: (tool: string) => state.uses[tool] ?? null, startingFolder: (_tools: string[], folder: string | null) => folder, recheck: () => { state.rechecked++; },
    },
    service: (current: () => boolean) => ({ isReadCurrent: current, serviceRequest: async (q: { path: string; body: string }) => {
      const body = JSON.parse(q.body);
      state.asked.push({ path: q.path, body });
      if (!state.hold) return answer(q.path, q.body);
      return new Promise(resolve => state.held.push({ path: q.path, body, live: current, release: reply => resolve(reply ?? answer(q.path, q.body)) }));
    } }),
    health: () => state.health, evidenceSource: () => null, sessionLabel: (id: string) => id, notify: (text: string) => { state.announced.push(text); },
    context: () => ({ account: state.account, session: state.session, directory: state.directory, workspace: state.folders.map(directory => ({ directory, name: directory.split('/').pop()!, kind: 'project' })) }),
    compose: async (text: string) => { state.composed.push(text); }, openUrl: () => {}, changed: () => { state.changed++; }, announce: (text: string) => { state.announced.push(text); }, language: () => 'en', now: () => state.now,
    ...(surface === 'page' ? { wide: { matches: () => state.wide, subscribe: (listener: () => void) => { state.listeners.add(listener); return () => state.listeners.delete(listener); } } } : {}),
  });
  const settle = async () => { for (let i = 0; i < 40; i++) await new Promise<void>(resolve => setImmediate(resolve)); };
  const root = page.el('main'); page.body.append(root);
  /** One paint of the frame, as app.ts does it. */
  const paint = () => {
    plans.observe();
    const parts = plans.render('en') as { column: FakeElement | null; detail: FakeElement } | null;
    root.replaceChildren(...parts ? [parts.column, parts.detail].filter((part): part is FakeElement => part !== null) : []);
    plans.afterPaint(root);
    return parts;
  };
  const open = async (directory: string | null = DIR) => { plans.show(directory); await settle(); return paint(); };
  const row = (title: string) => root.hooks('tool-plans-row').find(at => at.querySelector('.ap-trow-title')!.textContent === title);
  const pick = async (title: string) => { const found = row(title); assert.ok(found, `a row for ${title}`); found.click(); paint(); await settle(); return paint(); };
  const sections = () => root.hook('tool-plans-list')!.children.find(at => at.className === 'ap-tp-sections')?.children.map(at => at.dataset.testid!.replace('tool-plans-', '')) ?? [];
  const release = async (path: string) => { for (const held of state.held.splice(0)) if (held.path.startsWith(path)) held.release(); else state.held.push(held); await settle(); };
  return { page, state, plans, root, paint, open, pick, row, sections, settle, release, paths: () => state.asked.map(at => at.path) };
}
const text = (node: FakeElement | null | undefined) => node?.textContent ?? '';

test('one entry stands for every tool the service can read and the settings offer', () => {
  const offered = (options: Parameters<typeof fixture>[0]) => fixture(options).plans.offered;
  assert.equal(offered({}), true);
  assert.equal(offered({ health: {} }), false, 'a service that reads none');
  for (const health of ['openspecChanges', 'beadsIssues', 'projectPlans'].map(name => ({ [name]: 1 }))) assert.equal(offered({ health }), true, JSON.stringify(health));
  assert.equal(offered({ choices: Object.fromEntries(ALL.map(tool => [tool, 'hide'])) }), false, 'all hidden');
  assert.equal(offered({ uses: Object.fromEntries(ALL.map(tool => [tool, false])) }), false, 'none used here');
  assert.equal(offered({ uses: Object.fromEntries(ALL.map(tool => [tool, false])), choices: { gsd: 'show' } }), true, 'one is always shown');
  assert.equal(offered({ health: { beadsIssues: 1 }, uses: { beads: false }, choices: { gsd: 'show' } }), false, 'a tool the service cannot read offers nothing');
});

test('the list has one section for each tool the folder uses, by name, with the same row for every plan', async () => {
  const f = fixture();
  await f.open();
  assert.deepEqual(f.sections(), ALL);
  assert.deepEqual(f.root.querySelectorAll('h3').map(h => h.textContent), ['Beads · 2', 'GSD · 2', 'Oh My OpenAgent · 1', 'OmO-Slim · 1', 'OpenSpec · 2', 'Spec Kit · 1', 'Superpowers · 1']);
  const said = Object.fromEntries(f.root.hooks('tool-plans-row').map(row => [row.querySelector('.ap-trow-title')!.textContent, [text(row.querySelector('.ap-tp-word')), text(row.querySelector('.ap-tp-count'))]]));
  assert.deepEqual(said['Offline mode'], ['2 ready', '1/13']);
  assert.deepEqual(said['trim-notes'], ['Planning', '0/2']);
  assert.deepEqual(said['Phase 1: Base'], ['Verification found gaps', '2/2']);
  assert.deepEqual(said.Billing, ['Paused', '1/4']);
  assert.deepEqual(said.Sync, ['Progress not tracked', ''], 'no count where the file does not track progress');
  assert.deepEqual(said['Share an album'], ['Current', '2/6']);
  assert.ok(f.root.hooks('tool-plans-row').every(row => row.className === 'ap-tp-row' && row.tagName === 'BUTTON'));
  assert.equal(f.root.hooks('tool-plans-refresh').length, 1, 'one Refresh');
  assert.equal(f.root.querySelectorAll('time').length, 1, 'one reading time');
  assert.match(text(f.root.hook('beads-loose')), /^3 issues outside any epic/);
  // Finished plans are folded; only what is a listing of its own is read when it is opened.
  assert.equal(text(f.root.hook('tool-plans-fold-toggle-speckit')), 'Finished · 1');
  assert.equal(text(f.root.hook('tool-plans-fold-toggle-openspec')), 'Archived');
  const before = f.state.asked.length, fold = f.root.hook('tool-plans-fold-openspec')!;
  assert.equal(fold.open, false);
  fold.open = true; fold.fire('toggle'); await f.settle(); f.paint();
  assert.deepEqual(f.state.asked.slice(before).map(at => [at.path, at.body.archived]), [['/v1/openspec/changes', true]]);
  assert.equal(text(f.root.hook('tool-plans-fold-toggle-openspec')), 'Archived · 1');
  assert.equal(f.root.hook('tool-plans-fold-openspec')!.open, true, 'and stays open');
});

test('one tool alone needs no heading, and nothing is asked of a tool that is hidden or not used here', async () => {
  const f = fixture({ choices: { openspec: 'hide' }, uses: { beads: true, gsd: false, omo: false, slim: false, speckit: false, superpowers: false } });
  await f.open();
  assert.deepEqual(f.sections(), ['beads']);
  assert.equal(f.root.querySelector('h3'), null);
  assert.equal(text(f.root.hook('tool-plans-only')), 'Beads', 'the reading line names it');
  assert.deepEqual(f.paths(), ['/v1/beads/roots']);
  // Always shown but not used: its section says so.
  const g = fixture({ choices: { gsd: 'show' }, uses: Object.fromEntries(ALL.map(tool => [tool, false])) });
  g.state.files = filePlansWorld([]);
  await g.open();
  assert.deepEqual(g.paths(), [PROJECT_PLAN_ROUTES.list]);
  assert.deepEqual(g.sections(), ['gsd']);
  assert.equal(text(g.root.hook('tool-plans-empty-gsd')), 'No GSD plans in this folder.');
  const none = fixture({ health: { projectPlans: 1 } });
  none.state.files = filePlansWorld([]);
  await none.open();
  assert.equal(text(none.root.hook('tool-plans-none')), 'No project plans in this folder.');
});

test('no tool waits for another: what was read is shown while the rest is read', async () => {
  const f = fixture({ hold: true });
  await f.open();
  assert.deepEqual(new Set(f.paths()), new Set(['/v1/beads/roots', '/v1/openspec/changes', PROJECT_PLAN_ROUTES.list]), 'all are asked at once');
  assert.ok(f.root.hook('state-loading'));
  await f.release('/v1/beads/'); f.paint();
  assert.deepEqual(f.sections(), ['beads']);
  assert.ok(f.row('Offline mode'), 'its plans can be opened already');
  assert.equal(text(f.root.querySelector('h3')), 'Beads · 2', 'more may follow, so it is named');
  assert.ok(f.root.hook('state-loading'));
  await f.release('/v1/'); f.paint();
  assert.equal(f.sections().length, 7);
  assert.equal(f.root.hook('state-loading'), null);
});

test('a tool that failed says so in its own section, and the others stay', async () => {
  const f = fixture(), busy = { status: 503, body: '{"error":"unavailable"}' };
  f.state.openspec = { answer: () => busy };
  await f.open();
  assert.ok(f.root.hook('tool-plans-openspec')!.hook('openspec-failed'));
  assert.equal(f.sections().length, 7);
  // The three routes of the plan files fail as one: one line where nothing was read, one in each section that keeps its last reading.
  f.state.files = { answer: () => busy };
  f.root.hook('tool-plans-refresh')!.click(); await f.settle(); f.paint();
  assert.equal(f.row('Billing') !== undefined, true, 'the last reading stays');
  assert.match(text(f.root.hook('tool-plans-failed-omo')), /could not be read/);
  assert.match(f.state.announced.at(-1)!, /could not be read/);
  const g = fixture(); g.state.files = { answer: () => busy };
  await g.open();
  assert.deepEqual(g.sections(), ['beads', 'openspec']);
  assert.equal(g.root.hooks('tool-plans-failed').length, 1, 'which of the five tools are used is not known, so none is named');
});

test('what was not read is said with its reason, and a list that was cut is not called unread files', async () => {
  const f = fixture({ uses: { beads: false, openspec: false, gsd: false, slim: false, speckit: false } });
  f.state.files = filePlansWorld(samplePlans().filter(plan => plan.id.tool === 'omo'), { tools: ['superpowers', 'omo'], gaps: [
    { reason: 'bound-reached', file: 'docs/plans' }, { reason: 'file-linked', file: '.omo/plans/linked.md' }, { reason: 'file-unreadable', file: '.omo/plans/locked.md' }] });
  await f.open();
  assert.equal(f.root.hook('tool-plans-unread-superpowers'), null);
  assert.equal(text(f.root.hook('tool-plans-incomplete-superpowers')), 'The list may be incomplete.');
  assert.equal(f.root.hook('tool-plans-empty-superpowers'), null, 'and nobody says that there is none');
  assert.match(text(f.root.hook('tool-plans-unread-omo')), /^Files not read: 2\./);
  assert.equal(f.root.hook('tool-plans-incomplete-omo'), null);
  assert.ok(f.row('Billing'));
});

test('Refresh reads every tool once, stays painted, and says once that it is done', async () => {
  const f = fixture();
  await f.open();
  f.state.hold = true;
  const before = f.state.asked.length;
  f.root.hook('tool-plans-refresh')!.click(); await f.settle(); f.paint();
  assert.deepEqual(f.paths().slice(before).sort(), ['/v1/beads/roots', '/v1/openspec/changes', PROJECT_PLAN_ROUTES.list].sort());
  assert.equal(f.state.rechecked, 1, 'and looks again at which tools are used');
  assert.equal(f.root.hook('tool-plans-refresh')!.getAttribute('aria-busy'), 'true');
  assert.equal(f.sections().length, 7, 'nothing leaves the page meanwhile');
  await f.release('/v1/beads/'); f.paint();
  assert.deepEqual(f.state.announced, [], 'not before the last tool has answered');
  await f.release('/v1/'); f.paint(); f.paint();
  assert.deepEqual(f.state.announced, ['Project plans read again']);
  // Refresh is the retry of a list that was never read, so it stays while that is read again.
  const g = fixture({ health: { projectPlans: 1 } });
  g.state.files = { answer: () => ({ status: 503, body: '{"error":"unavailable"}' }) };
  await g.open(); g.state.hold = true;
  g.root.hook('tool-plans-refresh')!.click(); await g.settle(); g.paint();
  assert.equal(g.root.hook('tool-plans-refresh')?.getAttribute('aria-busy'), 'true');
});

test('one plan is open at a time, whichever tool it belongs to; All project plans leads back to its row', async () => {
  const f = fixture();
  await f.open();
  await f.pick('Offline mode');
  assert.equal(text(f.root.hook('beads-epic-name')), 'Offline mode');
  assert.equal(f.root.hook('tool-plans-list'), null, 'on the rail the plan takes the place of the list');
  assert.ok(f.root.hook('tool-plans-chooser'));
  const epoch = f.plans.epoch;
  f.root.hook('tool-plans-all')!.click(); f.paint();
  assert.equal(f.root.hook('beads-epic-name'), null);
  assert.equal(f.page.document.activeElement, f.row('Offline mode'), 'focus is on the row that was opened');
  assert.equal(f.plans.epoch, epoch, 'the reading is the same');
  for (const [title, name] of [['add-export', 'openspec-change-name'], ['Billing', 'tool-plan-name'], ['Offline mode', 'beads-epic-name']] as const) {
    await f.pick(title);
    assert.deepEqual(['openspec-change-name', 'tool-plan-name', 'beads-epic-name'].filter(id => f.root.hook(id)), [name]);
    assert.equal(f.plans.planOpen, true);
    f.plans.showList(); f.paint();
  }
});

test('on the wide board the list stays beside the plan, and one Refresh reads both', async () => {
  const f = fixture({ surface: 'page' });
  assert.equal((await f.open())!.column !== null, true);
  assert.equal(text(f.root.hook('tool-plans-choose')), 'Choose a plan');
  await f.pick('Billing');
  assert.equal(f.row('Billing')!.getAttribute('aria-current'), 'true');
  assert.equal(f.root.querySelectorAll('[aria-current="true"]').length, 1);
  assert.equal(f.root.hook('tool-plans-chooser'), null);
  assert.equal(f.root.querySelectorAll('[data-testid$="-refresh"]').length, 1);
  const before = f.state.asked.length;
  f.root.hook('tool-plans-refresh')!.click(); await f.settle(); f.paint();
  assert.ok(f.paths().slice(before).includes(PROJECT_PLAN_ROUTES.plan), 'the open plan is read again too');
  await f.pick('Offline mode');
  assert.equal(f.root.hook('tool-plan-name'), null, 'the other tool’s plan is left');
  assert.equal(f.root.querySelectorAll('[aria-current="true"]').length, 1);
  // Below the breakpoint it is one column, without another read.
  const asked = f.state.asked.length;
  f.state.wide = false; for (const listener of f.state.listeners) listener();
  assert.equal(f.paint()!.column, null);
  assert.ok(f.root.hook('beads-epic-name'));
  assert.equal(f.state.asked.length, asked);
  f.plans.close();
  assert.equal(f.state.listeners.size, 0, 'nothing listens once it is closed');
});

test('another folder drops every tool’s reading; another account or session closes it', async () => {
  const f = fixture();
  await f.open();
  await f.pick('Billing');
  const epoch = f.plans.epoch, before = f.state.asked.length;
  f.state.directory = OTHER; f.paint(); await f.settle(); f.paint();
  assert.ok(f.plans.epoch > epoch);
  assert.equal(f.plans.planOpen, false);
  assert.ok(f.state.asked.slice(before).every(at => at.body.directory === OTHER) && f.state.asked.length === before + 3);
  f.state.folders = [DIR]; f.paint();
  assert.equal(text(f.root.hook('tool-plans-unavailable')), 'This folder is no longer listed by OpenChamber.');
  assert.equal(f.root.hook('tool-plans-row'), null);
  f.state.session = 's2';
  assert.equal(f.paint(), null);
  assert.equal(f.plans.checked, false);
  // A folder the host does not list is never read.
  const g = fixture(); g.state.directory = '/elsewhere';
  await g.open('/elsewhere');
  assert.match(text(g.root.hook('tool-plans-unavailable')), /does not list this folder/);
  assert.equal(g.state.asked.length, 0);
});

test('a late reply of any tool paints nothing after the reading was closed', async () => {
  const f = fixture({ hold: true });
  await f.open();
  assert.equal(f.state.held.length, 3);
  f.plans.close();
  assert.ok(f.state.held.every(held => !held.live()));
  const changed = f.state.changed;
  await f.release('/v1/');
  assert.equal(f.state.changed, changed);
  assert.equal(f.paint(), null);
});

test('OpenSpec’s registered repositories are choices of the board, and hold OpenSpec’s changes alone', async () => {
  const f = fixture({ surface: 'page', stores: ['shared-specs'] });
  await f.open();
  const before = f.state.asked.length;
  f.root.hook('tool-plans-scope')!.querySelector('button')!.click();
  const option = f.page.document.body.querySelectorAll('[role="option"]').find(at => at.textContent.includes('shared-specs'));
  assert.ok(option, 'offered beside the folders');
  assert.match(option.textContent, /registered OpenSpec repository/);
  option.click(); await f.settle(); f.paint();
  assert.deepEqual(f.state.asked.slice(before).map(at => at.body.store), ['shared-specs'], 'and nothing else is read');
  assert.deepEqual(f.sections(), ['openspec']);
  assert.ok(f.row('add-export'));
  assert.equal(f.root.hook('openspec-failed'), null);
});

test('a plan leads to the OpenSpec change it names only when this folder’s list has it', async () => {
  const f = fixture();
  await f.open(); await f.pick('Share an album');
  const go = f.root.hook('tool-plan-openspec-open')!;
  assert.equal(text(go), 'add-export');
  go.click(); f.paint(); await f.settle(); f.paint();
  assert.equal(text(f.root.hook('openspec-change-name')), 'add-export');
  assert.equal(f.root.hook('tool-plan-name'), null);
  const g = fixture({ choices: { openspec: 'hide' } });
  await g.open(); await g.pick('Share an album');
  assert.equal(g.root.hook('tool-plan-openspec-open'), null, 'said, not linked');
  assert.match(text(g.root.hook('tool-plan-openspec')), /OpenSpec change: add-export/);
});

test('a plan of files opens in Map when it names prerequisites, else in List with the reason; its selection survives a Refresh', async () => {
  const f = fixture({ surface: 'page' });
  await f.open(); await f.pick('Search');
  const pressed = () => f.root.hook('plan-view')!.querySelectorAll('button').filter(b => b.getAttribute('aria-pressed') === 'true').map(b => b.textContent);
  assert.deepEqual(pressed(), ['List']);
  assert.equal(text(f.root.hook('tool-plan-no-map')), 'This Superpowers plan names no prerequisites, so it has no map.');
  await f.pick('Share an album');
  assert.deepEqual(pressed(), ['Map']);
  f.root.hook('plan-view-list')!.querySelector('button')!.click(); f.paint();
  const items = () => f.root.hooks('tool-item'), named = (id: string) => items().find(at => at.dataset.focusKey === id)!;
  assert.deepEqual(named('T012').querySelectorAll('.ap-tp-line').map(at => at.textContent), ['Waits for T010, T011', 'story US1']);
  assert.deepEqual(named('T010').querySelectorAll('.ap-tp-line').map(at => at.textContent), ['story US1, parallel'], 'a prerequisite that is done is not waited for, and nothing is called ready');
  assert.doesNotMatch(text(f.root.hook('tool-plan')), /ready|in progress|running/i);
  named('T012').click(); f.paint();
  assert.equal(text(f.root.hook('tool-item-unresolved')), 'Names T099, not clearly found in this plan');
  f.root.hook('tool-plans-refresh')!.click(); await f.settle(); f.paint();
  assert.equal(named('T012').getAttribute('aria-expanded'), 'true');
  // The task leaves the plan: said, and nothing is selected.
  f.state.files = filePlansWorld(samplePlans().map(plan => plan.title === 'Share an album' ? filePlanOf('speckit', plan.id.path, plan.title, [item('T001', 'Create the sharing module')]) : plan));
  f.root.hook('tool-plans-refresh')!.click(); await f.settle(); f.paint();
  assert.ok(f.root.hook('tool-plan-selection-gone'));
  assert.equal(f.root.hook('tool-item-details'), null);
  // The plan leaves the project: said in its place, and the list no longer has it.
  f.state.files = filePlansWorld(samplePlans().filter(plan => plan.title !== 'Share an album'));
  f.root.hook('tool-plans-refresh')!.click(); await f.settle(); f.paint(); await f.settle(); f.paint();
  assert.equal(text(f.root.hook('tool-plan-gone')), 'This plan is no longer in the project.');
  assert.equal(f.row('Share an album'), undefined);
});

test('a document reply from before a Refresh is late: choosing the document again reads it again', async () => {
  const f = fixture({ surface: 'page' });
  await f.open(); await f.pick('Share an album');
  const view = (name: string) => { f.root.hook(`plan-view-${name}`)!.querySelector('button')!.click(); f.paint(); };
  const reads = () => f.paths().filter(path => path === PROJECT_PLAN_ROUTES.document).length;
  f.state.hold = true;
  view('document'); await f.settle();
  assert.equal(reads(), 1);
  const old = f.state.held.splice(0);
  assert.deepEqual(old.map(at => at.path), [PROJECT_PLAN_ROUTES.document]);
  view('list');
  f.state.hold = false;
  f.root.hook('tool-plans-refresh')!.click(); await f.settle(); f.paint();
  assert.equal(old[0]!.live(), false, 'the Refresh retired it');
  old[0]!.release(); await f.settle(); f.paint();
  view('document'); await f.settle(); f.paint();
  assert.equal(reads(), 2);
  assert.ok(f.root.hook('document-text') ?? f.root.hook('tool-document-body'));
});

test('nothing is read by a paint, nor for a frame that only observes', async () => {
  const f = fixture();
  for (let i = 0; i < 3; i++) f.paint();
  assert.equal(f.state.asked.length, 0);
  await f.open();
  const asked = f.state.asked.length;
  for (let i = 0; i < 5; i++) { f.paint(); await f.settle(); }
  assert.equal(f.state.asked.length, asked);
  f.plans.dispose();
  assert.equal(f.plans.offered, false);
});
