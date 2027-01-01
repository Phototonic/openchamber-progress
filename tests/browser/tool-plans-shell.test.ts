// The shell of Project plans with its real readers, list and details, on the fake page: which tools are read, what the one list
// holds and in which order, what its cards draw and what that may read, the plan that opens by itself, one plan open at a time, one
// Refresh, the folder, and the way to a plan's OpenSpec change. Every reply comes from the
// synthetic projects and passes the contracts' own parsers. The map is a stand-in: Work Status has none either.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PROJECT_PLAN_LIMITS, PROJECT_PLAN_ROUTES } from '../../shared/project-plans.ts';
import { beadsWorld, RELEASE_CUSTOM, releaseRows } from './beads-fixture.ts';
import { FakeEvent, type FakeElement } from './fake-page.ts';
import { surfacePage } from './guest.ts';
import { deepworkPlans, filePlanOf, filePlansWorld, item, openspecWorld, samplePlans, sampleWorld } from './tool-plans-fixture.ts';
import { loadUi } from './ui-modules.ts';

const DIR = '/fixture/alpha', OTHER = '/fixture/beta', ALL = ['beads', 'gsd', 'omo', 'slim', 'openspec', 'speckit', 'superpowers'];
type Held = { path: string; body: any; release: (reply?: { status: number; body: string }) => void; live: () => boolean };
const beads = () => beadsWorld(releaseRows(), { custom: RELEASE_CUSTOM });

function fixture(options: { surface?: 'panel' | 'page'; choices?: Record<string, string>; uses?: Record<string, boolean | null>; health?: Record<string, number>; hold?: boolean; stores?: string[]; single?: boolean; /** What the device holds, shared by the frames that are given it. */ device?: Map<string, unknown> } = {}) {
  const surface = options.surface ?? 'panel', page = surfacePage();
  const state = {
    account: 'a' as string | null, session: 's1' as string | null, directory: DIR as string | null, folders: [DIR, OTHER], wide: true, hold: options.hold ?? false,
    health: options.health ?? { openspecChanges: 1, beadsIssues: 1, projectPlans: 1 } as Record<string, number>, choices: { ...options.choices } as Record<string, string>, uses: { ...options.uses } as Record<string, boolean | null>,
    listing: false, changed: 0, announced: [] as string[], asked: [] as { path: string; body: any }[], held: [] as Held[], composed: [] as string[], rechecked: 0, now: 1_000_000,
    openspec: openspecWorld({ stores: options.stores ?? [], single: options.single ?? false }) as { answer(path: string, body: string): { status: number; body: string } }, beads: beads() as { answer(path: string, body: string): { status: number; body: string } | null }, files: sampleWorld() as { answer(path: string, body: string): { status: number; body: string } },
    listeners: new Set<() => void>(),
    /** Where the painted pictures stand: without it none has a size, so none is in view. */
    layout: null as ((pictures: FakeElement[]) => void) | null,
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
    context: () => ({ account: state.account, session: state.session, directory: state.directory, workspace: state.listing ? null : state.folders.map(directory => ({ directory, name: directory.split('/').pop()!, kind: 'project' })) }),
    compose: async (text: string) => { state.composed.push(text); }, openUrl: () => {}, changed: () => { state.changed++; }, announce: (text: string) => { state.announced.push(text); }, language: () => 'en', now: () => state.now,
    ...(options.device ? { device: { supported: () => true, storage: { get: async (key: string) => structuredClone(options.device!.get(key)), set: async (key: string, value: unknown) => { options.device!.set(key, structuredClone(value)); } } } } : {}),
    ...(surface === 'page' ? { wide: { matches: () => state.wide, subscribe: (listener: () => void) => { state.listeners.add(listener); return () => state.listeners.delete(listener); } } } : {}),
  });
  const settle = async () => { for (let i = 0; i < 40; i++) await new Promise<void>(resolve => setImmediate(resolve)); };
  const root = page.el('main'); page.body.append(root);
  /** One paint of the frame, as app.ts does it. */
  const paint = () => {
    plans.observe();
    const parts = plans.render('en') as { column: FakeElement | null; detail: FakeElement; corner: FakeElement | null } | null;
    root.replaceChildren(...parts ? [parts.corner, parts.column, parts.detail].filter((part): part is FakeElement => part !== null) : []);
    state.layout?.(root.querySelectorAll('.ap-tp-thumb'));
    plans.afterPaint(root);
    return parts;
  };
  /** Paint as often as something was read: until every card that gets a drawing has one. */
  const drawn = async () => { for (let asked = -1; asked !== state.asked.length && !state.hold;) { asked = state.asked.length; paint(); await settle(); } return paint(); };
  const open = async (directory: string | null = DIR) => { plans.show(directory); await settle(); return drawn(); };
  const refresh = async () => { root.hook('tool-plans-refresh')!.click(); await settle(); return drawn(); };
  const cards = () => root.hooks('tool-plans-row'), titleOf = (card: FakeElement) => card.querySelector('.ap-tp-card-title')!.textContent;
  const row = (title: string) => cards().find(at => titleOf(at) === title);
  const pick = async (title: string) => { const found = row(title); assert.ok(found, `a card for ${title}`); found.click(); paint(); await settle(); return drawn(); };
  /** The unfinished plans in their order, and the tools whose plans are shown at all. */
  const titles = () => (root.hook('tool-plans-cards')?.hooks('tool-plans-row') ?? []).map(titleOf), tools = () => [...new Set(cards().map(at => at.dataset.tool))].sort();
  const release = async (path: string) => { for (const held of state.held.splice(0)) if (held.path.startsWith(path)) held.release(); else state.held.push(held); await settle(); };
  const reads = (from = 0) => state.asked.slice(from).filter(at => LISTS.includes(at.path)).map(at => at.path).sort();
  return { page, state, plans, root, paint, drawn, open, refresh, pick, row, cards, titles, tools, settle, release, reads, paths: () => state.asked.map(at => at.path) };
}
const LISTS: readonly string[] = ['/v1/beads/roots', '/v1/openspec/changes', PROJECT_PLAN_ROUTES.list], SORTED = [...ALL].sort();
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

test('opened before the host has listed its folders, it waits for them and then reads: it does not say that a folder is unknown', async () => {
  for (const surface of ['panel', 'page'] as const) {
    const f = fixture({ surface });
    f.state.listing = true;
    if (surface === 'page') f.state.directory = null;
    await f.open();
    assert.equal(f.state.asked.length, 0, 'nothing is read of a folder the host did not list');
    assert.equal(f.root.hook('tool-plans-unavailable'), null, `${surface}: nothing is known about the folder yet`);
    assert.equal(f.titles().length, 0);
    f.state.listing = false;
    f.paint(); await f.settle(); await f.drawn();
    assert.equal(f.titles().length, 10, `${surface}: read once the host has listed them`);
    // The host lists them again: nothing is read again and nothing is taken away.
    const before = f.state.asked.length;
    f.state.listing = true; await f.drawn(); f.state.listing = false; await f.drawn();
    assert.deepEqual([f.titles().length, f.state.asked.length], [10, before]);
  }
  const f = fixture();
  f.state.listing = true;
  await f.open('/fixture/unlisted');
  f.state.directory = '/fixture/unlisted'; f.state.listing = false; f.paint();
  assert.match(text(f.root.hook('tool-plans-unavailable')), /does not list this folder/, 'an answer without it is an answer');
});

test('every plan is the same card in one grid, in the order of what is open, and with several tools each names its own quietly', async () => {
  const f = fixture();
  await f.open();
  assert.deepEqual(f.titles(), ['Offline mode', 'Phase 2: Accounts', 'Billing', 'add-export', 'Share an album', 'Search', 'Phase 1: Base', 'Faster search', 'Sync', 'trim-notes']);
  assert.equal(f.root.querySelector('h3'), null, 'no headings of tools');
  assert.deepEqual(f.cards().map(card => text(card.querySelector('.ap-tp-card-tool'))).filter(name => !name), []);
  assert.equal(f.row('Billing')!.getAttribute('aria-label'), 'Billing. 1 of 4 done, Paused. Oh My OpenAgent.');
  assert.equal(f.row('Share an album')!.getAttribute('aria-label'), 'Share an album. 2 of 6 done, Current. Spec Kit.');
  const said = Object.fromEntries(f.cards().map(card => [text(card.querySelector('.ap-tp-card-title')), [text(card.querySelector('.ap-tp-count')), text(card.querySelector('.ap-tp-card-line'))]]));
  assert.deepEqual(said['Offline mode'], ['1/13', '']);
  assert.deepEqual(said['trim-notes'], ['', 'Still being written'], 'no count of tasks nobody wrote yet');
  assert.deepEqual(said['Phase 1: Base'], ['2/2', 'Verification found gaps'], 'every task is done, and still it is not finished');
  assert.deepEqual(said.Billing, ['1/4', 'Paused']);
  assert.deepEqual(said.Sync, ['', 'Progress not tracked'], 'no count where the file does not track progress');
  assert.ok(f.cards().every(card => card.tagName === 'BUTTON'));
  assert.equal(f.root.hooks('tool-plans-refresh').length, 1, 'one Refresh');
  assert.equal(f.root.querySelectorAll('time').length, 1, 'one reading time');
  assert.match(text(f.root.hook('tool-plans-corner-about')), /3 issues outside any epic/, 'what is not listed on purpose is behind the ⓘ');
});

test('finished plans are one fold; only what is a listing of its own is read when it is opened', async () => {
  const f = fixture();
  await f.open();
  assert.equal(f.root.hooks('tool-plans-fold').length, 1);
  assert.equal(text(f.root.hook('tool-plans-fold-toggle')), 'Finished', 'no count before all of them were read');
  const before = f.state.asked.length, fold = f.root.hook('tool-plans-fold')!;
  assert.equal(fold.open, false);
  fold.open = true; fold.fire('toggle'); await f.settle(); f.paint();
  assert.deepEqual(f.state.asked.slice(before).map(at => [at.path, at.body.archived ?? at.body.closed]), [['/v1/beads/roots', true], ['/v1/openspec/changes', true]]);
  assert.equal(f.root.hook('tool-plans-fold')!.open, true, 'and stays open');
  const over = f.root.hook('tool-plans-fold')!.hooks('tool-plans-row');
  assert.ok(over.some(card => card.textContent.includes('tidy-settings')) && over.some(card => card.textContent.includes('Albums')));
  assert.equal(text(f.root.hook('tool-plans-fold-toggle')), `Finished · ${over.length}`);
  assert.ok(over.every(card => card.dataset.small === '' && !card.querySelector('.ap-tp-thumb')), 'small, and never read for a drawing');
});

/** Plans beside texts of two tools. */
const withTexts = () => filePlansWorld([filePlanOf('slim', '.slim/plans/store.md', 'Store', [item('U1', 'Schema', { state: 'done' }), item('U2', 'Queue')]), filePlanOf('slim', '.slim/plans/empty.md', 'Not begun', []),
  filePlanOf('slim', '.slim/plans/brief.md', 'Brief', [], { note: true }), filePlanOf('omo', '.omo/plans/handover.md', 'Handover', [], { note: true }), filePlanOf('slim', '.slim/plans/old.md', 'Old', [item('U1', 'Gone', { state: 'done' })])]);
test('texts without tasks, of whichever tool, are one closed fold with their number, and each opens as its document', async () => {
  for (const surface of ['panel', 'page'] as const) {
    const f = fixture({ surface, health: ONLY_FILES });
    f.state.files = withTexts();
    await f.open();
    assert.deepEqual(f.titles(), ['Store', 'Not begun'], 'a plan that may still get tasks, or was not read whole, stays among the others');
    const fold = () => f.root.hook('tool-plans-texts')!, inside = () => fold().hooks('tool-plans-row').map(card => text(card.querySelector('.ap-tp-card-title')));
    assert.deepEqual([text(f.root.hook('tool-plans-texts-toggle')), fold().open, inside()], ['Notes without tasks · 2', false, ['Handover', 'Brief']]);
    assert.equal(text(f.root.hook('tool-plans-fold-toggle')), 'Finished · 1', 'the other fold has its own number');
    const before = f.state.asked.length;
    fold().open = true; fold().fire('toggle'); await f.drawn();
    assert.deepEqual([fold().open, f.root.hook('tool-plans-fold')!.open, f.state.asked.length], [true, false, before], 'it opens alone, and nothing is read for it');
    assert.equal(f.row('Brief')!.getAttribute('aria-label'), 'Brief. OmO-Slim.');
    assert.ok(fold().hooks('tool-plans-row').every(card => card.dataset.small === '' && !card.querySelector('.ap-tp-thumb,.ap-tp-card-line')));
    await f.refresh();
    assert.equal(fold().open, true, 'and stays open');
    await f.pick('Brief');
    assert.ok(f.root.hook('tool-plans-plan'));
    assert.match(f.root.textContent, /brief\.md/, 'its document is shown');
    f.plans.showList(); f.paint();
    assert.equal(fold().open, true);
    assert.equal(f.page.document.activeElement, f.row('Brief'), 'the way back leads to its card');
  }
});

test('texts are no other plans to choose from: the only plan opens by itself, and a text alone does', async () => {
  const f = fixture({ health: ONLY_FILES }), text1 = filePlanOf('slim', '.slim/plans/brief.md', 'Brief', [], { note: true }), text2 = filePlanOf('slim', '.slim/plans/ideas.md', 'Ideas', [], { note: true });
  f.state.files = filePlansWorld([filePlanOf('slim', '.slim/plans/store.md', 'Store', [item('U1', 'Schema')]), text1, text2]);
  await f.open();
  assert.match(text(f.root.hook('tool-plans-plan')), /Store/);
  const alone = fixture({ health: ONLY_FILES });
  alone.state.files = filePlansWorld([text1]);
  await alone.open();
  assert.match(text(alone.root.hook('tool-plans-plan')), /Brief/);
  alone.plans.showList(); await alone.drawn();
  assert.equal(alone.root.hook('tool-plans-texts')!.open, true, 'its card is there when the reader comes back');
  // Left and entered again: the place is as it was.
  await alone.pick('Brief'); alone.plans.close(); await alone.open();
  assert.match(text(alone.root.hook('tool-plans-plan')), /Brief/);
  const several = fixture({ health: ONLY_FILES });
  several.state.files = filePlansWorld([text1, text2]);
  await several.open();
  assert.deepEqual([text(several.root.hook('tool-plans-empty')), several.root.hook('tool-plans-none'), several.root.hook('tool-plans-texts')!.open], ['No unfinished plans.', null, false]);
  // Once it has a task it is a plan like any other, and its card leaves the fold.
  several.state.files = filePlansWorld([filePlanOf('slim', '.slim/plans/brief.md', 'Brief', [item('U1', 'Begin')]), text2]);
  await several.refresh();
  assert.deepEqual([several.titles(), text(several.root.hook('tool-plans-texts-toggle'))], [['Brief'], 'Notes without tasks · 1']);
});

test('one tool alone is not named anywhere, and nothing is asked of a tool that is hidden or not used here', async () => {
  const f = fixture({ choices: { openspec: 'hide' }, uses: { beads: true, gsd: false, omo: false, slim: false, speckit: false, superpowers: false } });
  await f.open();
  assert.deepEqual(f.tools(), ['beads']);
  assert.equal(f.root.querySelector('.ap-tp-card-tool'), null);
  assert.doesNotMatch(f.cards().map(card => card.getAttribute('aria-label')).join(' '), /Beads/);
  assert.deepEqual(f.reads(), ['/v1/beads/roots']);
  assert.ok(f.paths().every(path => path.startsWith('/v1/beads/')));
  // Always shown but not used: the list says so.
  const g = fixture({ choices: { gsd: 'show' }, uses: Object.fromEntries(ALL.map(tool => [tool, false])) });
  g.state.files = filePlansWorld([]);
  await g.open();
  assert.deepEqual(g.paths(), [PROJECT_PLAN_ROUTES.list]);
  assert.equal(text(g.root.hook('tool-plans-empty')), 'No GSD plans in this folder.');
  const none = fixture({ health: { projectPlans: 1 } });
  none.state.files = filePlansWorld([]);
  await none.open();
  assert.equal(text(none.root.hook('tool-plans-none')), 'No project plans in this folder.');
  // Beads that could not be read may hold plans: the reason stands alone.
  const refused = fixture({ choices: Object.fromEntries(ALL.map(tool => [tool, tool === 'beads' ? 'show' : 'hide'])) });
  refused.state.beads = beadsWorld(releaseRows(), { store: { state: 'refused', reason: 'command-not-found', version: null } });
  await refused.open();
  assert.match(text(refused.root.hook('beads-problem')), /^The bd command was not found\./);
  assert.equal(refused.root.hook('tool-plans-none'), null);
});

test('of the tools that keep files only the wanted ones are asked for, and one that is wanted later is read then', async () => {
  const f = fixture({ choices: { slim: 'hide', openspec: 'hide', beads: 'hide' }, uses: { gsd: false } }), lists = () => f.state.asked.filter(at => at.path === PROJECT_PLAN_ROUTES.list).map(at => at.body.tools);
  await f.open();
  assert.deepEqual([lists(), f.tools()], [[['speckit', 'superpowers', 'omo']], ['omo', 'speckit', 'superpowers']]);
  await f.drawn();
  assert.equal(lists().length, 1, 'a paint asks for nothing');
  // Shown again while the list is open: until its plans were read nothing is said of it, and the others stay.
  f.state.choices.slim = 'show'; f.state.hold = true; f.paint();
  assert.deepEqual([lists().at(-1), f.tools()], [['speckit', 'superpowers', 'omo', 'slim'], ['omo', 'speckit', 'superpowers']]);
  assert.doesNotMatch(text(f.root), /No OmO-Slim plans/);
  f.state.hold = false; await f.release(PROJECT_PLAN_ROUTES.list); await f.drawn();
  assert.deepEqual([lists().length, f.tools()], [2, ['omo', 'slim', 'speckit', 'superpowers']]);
  // Hidden again: gone at once, without a read, and a Refresh leaves it out.
  f.state.choices.slim = 'hide'; f.paint();
  assert.deepEqual([lists().length, f.tools()], [2, ['omo', 'speckit', 'superpowers']]);
  await f.refresh();
  assert.deepEqual(lists().at(-1), ['speckit', 'superpowers', 'omo']);
});

test('no tool waits for another: what was read is shown while the rest is read', async () => {
  const f = fixture({ hold: true });
  await f.open();
  assert.deepEqual(f.reads(), [...LISTS].sort(), 'all are asked at once');
  assert.ok(f.root.hook('state-loading'));
  await f.release('/v1/beads/'); f.paint(); await f.settle();
  assert.deepEqual(f.tools(), ['beads']);
  assert.ok(f.row('Offline mode'), 'its plans can be opened already');
  assert.ok(f.root.hook('state-loading'));
  assert.equal(f.state.asked.length, 3, 'and no card is read before the list is');
  await f.release('/v1/'); f.paint();
  assert.deepEqual(f.tools(), SORTED);
  assert.equal(f.root.hook('state-loading'), null);
});

test('the first six cards are drawn: read once each, one after another, and never again by a paint', async () => {
  const f = fixture({ hold: true }), plans = () => f.state.asked.filter(at => !LISTS.includes(at.path) && at.path !== '/v1/openspec/evidence');
  await f.open();
  assert.equal(plans().length, 0, 'the list comes first');
  await f.release('/v1/'); f.paint(); await f.settle();
  for (let i = 1; i <= 6; i++) {
    for (let again = 0; again < 3; again++) { f.paint(); await f.settle(); }
    assert.equal(plans().length, i, 'one at a time');
    await f.release('/v1/');
  }
  for (let again = 0; again < 3; again++) { f.paint(); await f.settle(); }
  assert.equal(plans().length, 6);
  assert.equal(f.state.asked.some(at => at.path === '/v1/openspec/evidence'), false, 'a drawing asks nothing about agents');
  const grid = f.root.hook('tool-plans-cards')!.hooks('tool-plans-row'), places = grid.map(card => !!card.querySelector('.ap-tp-thumb'));
  assert.deepEqual(places, [true, true, true, true, true, true, true, true, false, false], 'a card without tasks keeps no place for a drawing');
  assert.deepEqual(grid.map(card => card.querySelector('.ap-tp-thumb')?.dataset.counted === ''), [false, false, false, false, false, false, true, true, false, false], 'past the first six the picture is what the list counted');
  assert.deepEqual(f.row('Phase 1: Base')!.querySelectorAll('.ap-wall > i').map(block => block.dataset.k), ['done', 'done']);
  assert.ok(f.cards().slice(0, 6).every(card => card.querySelector('.ap-tp-thumb')!.getAttribute('aria-hidden') === 'true'));
  // Opening a plan and coming back reads the plan, and no card again.
  f.state.hold = false;
  await f.pick('Billing');
  const asked = f.state.asked.length;
  f.plans.showList(); await f.drawn();
  assert.equal(f.state.asked.length, asked);
  // A Refresh drops the drawings with the list they belong to.
  const before = plans().length;
  await f.refresh();
  assert.equal(plans().length - before, 6);
});

/** `count` plans with two tasks each, in a grid of four beside each other; `scroll` moves it in a frame of 768 px. */
function manyCards(count: number, options: Parameters<typeof fixture>[0] = {}) {
  const f = fixture({ surface: 'page', health: { projectPlans: 1 }, ...options }), at = { top: 0 };
  f.state.files = filePlansWorld(Array.from({ length: count }, (_, n) => filePlanOf('speckit', `specs/${String(n + 1).padStart(3, '0')}-plan`, `Plan ${n + 1}`, [item('T001', 'Write it', { state: 'done' }), item('T002', 'Check it', { waits: ['T001'] })])));
  const layout = (pictures: FakeElement[]) => pictures.forEach((picture, n) => { picture.box = { left: 0, top: 100 + Math.floor(n / 4) * 300 - at.top, width: 280, height: 148 }; });
  f.state.layout = layout;
  /** As the browser has it: the pictures move, the page hears of it more than once, and the frame follows. */
  const scroll = async (top: number) => { at.top = top; layout(f.root.querySelectorAll('.ap-tp-thumb')); for (let i = 0; i < 3; i++) f.page.document.dispatchEvent(new FakeEvent('scroll')); assert.ok(f.page.pendingFrames <= 1, 'one look for each frame'); f.page.flushFrames(); await f.settle(); };
  const read = () => f.state.asked.filter(q => q.path === PROJECT_PLAN_ROUTES.plan).map(q => Number(q.body.id.path.slice(6, 9)));
  const numbers = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, n) => from + n);
  return { ...f, scroll, read, numbers };
}

test('cards past the sixth are read as they come into view, once each and in turn; until then their picture is what the list counted', async () => {
  const f = manyCards(24), counted = () => f.root.querySelectorAll('.ap-tp-thumb').map(picture => picture.dataset.counted === '');
  await f.open();
  // Four rows begin in the frame or in the half frame below it; the fifth begins at 1300 px.
  assert.deepEqual(f.read(), f.numbers(1, 16));
  assert.deepEqual(counted(), f.numbers(1, 24).map(n => n > 16));
  assert.ok(f.root.querySelectorAll('.ap-tp-thumb').every((picture, n) => (picture.dataset.further === '') === n >= 6), 'the first six keep their place in one column too');
  for (let i = 0; i < 3; i++) { f.paint(); await f.settle(); }
  assert.equal(f.read().length, 16, 'a paint reads nothing');
  f.state.hold = true;
  await f.scroll(700);
  assert.deepEqual(f.read().slice(16), [17], 'one at a time');
  await f.scroll(720); f.paint(); await f.settle();
  assert.equal(f.read().length, 17, 'and none beside a read that is not over');
  f.state.hold = false; await f.release('/v1/'); await f.drawn();
  assert.deepEqual(f.read(), f.numbers(1, 24));
  await f.scroll(0); await f.scroll(720); await f.drawn();
  assert.equal(f.read().length, 24, 'never twice');
  // What a card far down needs is read before what the reader has passed.
  const far = manyCards(60);
  await far.open(); await far.scroll(4000); await far.drawn();
  assert.deepEqual([far.read().slice(0, 16), far.read()[16]], [far.numbers(1, 16), 53]);
});

test('no card is read while the frame is hidden, where its picture is, beside a read of the reader\'s, or past the bound', async () => {
  const f = manyCards(24);
  await f.open();
  f.page.show(false);
  await f.scroll(700); await f.drawn();
  assert.equal(f.read().length, 16, 'hidden');
  f.page.show(true); f.page.flushFrames(); await f.settle();
  assert.equal(f.read().length, 17, 'seen again, without a paint or a scroll');
  await f.drawn();
  assert.equal(f.read().length, 24, 'and the rest in turn');
  // The first cards wait for a frame that is seen, and need no paint then either.
  const unseen = manyCards(4);
  unseen.page.show(false);
  await unseen.open(); await unseen.drawn();
  assert.deepEqual(unseen.read(), []);
  unseen.page.show(true); unseen.page.flushFrames(); await unseen.settle();
  assert.deepEqual(unseen.read(), [1]);
  const hidden = manyCards(24);
  hidden.state.layout = pictures => pictures.forEach(picture => { picture.hidden = picture.dataset.further === ''; });
  await hidden.open(); await hidden.drawn();
  assert.deepEqual(hidden.read(), hidden.numbers(1, 6), 'in one column the others have no picture');
  // Made wider, the cards stand side by side: their pictures are there without a scroll.
  hidden.state.layout = null; hidden.root.querySelectorAll('.ap-tp-thumb').forEach((picture, n) => { picture.hidden = false; picture.box = { left: 0, top: 100 + n * 300, width: 280, height: 148 }; });
  hidden.page.window.dispatchEvent(new FakeEvent('resize')); hidden.page.flushFrames(); await hidden.settle();
  assert.deepEqual(hidden.read(), hidden.numbers(1, 6), 'none of them is near the frame');
  hidden.root.querySelectorAll('.ap-tp-thumb')[6]!.box = { left: 0, top: 1100, width: 280, height: 148 };
  hidden.page.window.dispatchEvent(new FakeEvent('resize')); hidden.page.flushFrames(); await hidden.settle();
  assert.deepEqual(hidden.read(), hidden.numbers(1, 7));
  const beside = manyCards(24);
  await beside.open();
  beside.state.hold = true;
  beside.root.hook('tool-plans-refresh')!.click(); beside.paint(); await beside.settle();
  await beside.scroll(700);
  assert.equal(beside.read().length, 16, 'the list is read again');
  // The bound counts the reads of one reading of the list, whichever cards they were for.
  const many = manyCards(90);
  await many.open();
  for (let top = 0; top < 7000; top += 300) { await many.scroll(top); await many.drawn(); }
  assert.deepEqual(many.read(), many.numbers(1, 48));
  await many.refresh();
  assert.deepEqual(many.read().slice(48, 54), many.numbers(1, 6), 'the list was read again');
  await many.scroll(4800); await many.drawn();
  assert.equal(many.read()[54], 65, 'and with it cards that the bound had left out');
});

test('the list listens for scrolling, another size of the frame and being seen again only while it is open', async () => {
  const f = manyCards(24), waiting = () => f.page.document.listenerCount('scroll') + f.page.window.listenerCount('resize') + f.page.document.listenerCount('visibilitychange');
  await f.open();
  // The host kit has listeners of its own on the page.
  const open = waiting(); f.paint(); await f.drawn();
  assert.equal(waiting(), open, 'one of each, however often it was painted');
  f.page.document.dispatchEvent(new FakeEvent('scroll')); f.page.window.dispatchEvent(new FakeEvent('resize'));
  assert.equal(f.page.pendingFrames, 1);
  f.plans.close(); f.paint();
  assert.deepEqual([waiting(), f.page.pendingFrames], [open - 3, 0]);
  await f.open();
  assert.equal(waiting(), open);
  f.plans.dispose();
  assert.equal(waiting(), open - 3);
});

test('a chip stands on the edge of any picture, so a map that arrives moves no word of the card', async () => {
  const f = manyCards(1, { health: { beadsIssues: 1, projectPlans: 1 } }), chip = (title: string) => { const at = f.row(title)!.querySelector('.ap-tp-person'); return at && at.dataset.edge === ''; };
  f.state.files = filePlansWorld(Array.from({ length: 8 }, (_, n) => filePlanOf('gsd', `.planning/phases/0${n + 1}-step`, `Phase ${n + 1}`, [item('01-01', 'Build it', { state: 'done' })], { verification: 'person' })));
  const layout = f.state.layout; f.state.layout = null;
  await f.open();
  assert.deepEqual([chip('Phase 1'), chip('Phase 8'), chip('Offline mode')], [true, true, null], 'the list does not know yet that a person is needed for the epic');
  f.state.layout = layout; await f.drawn();
  assert.equal(f.row('Phase 8')!.querySelector('.ap-tp-thumb')!.dataset.counted, undefined, 'read by now');
  assert.deepEqual([chip('Phase 1'), chip('Phase 8'), chip('Offline mode')], [true, true, true]);
});

test('a card that cannot be read keeps its bar and is not asked for again; a tool that is alone reads no other', async () => {
  const f = fixture({ health: { projectPlans: 1 } }), world = f.state.files;
  f.state.files = { answer: (path: string, body: string) => path === PROJECT_PLAN_ROUTES.plan ? { status: 503, body: '{"error":"unavailable"}' } : world.answer(path, body) };
  await f.open();
  const asked = f.state.asked.filter(at => at.path === PROJECT_PLAN_ROUTES.plan).length;
  assert.equal(asked, 6);
  for (let i = 0; i < 4; i++) { f.paint(); await f.settle(); }
  assert.equal(f.state.asked.filter(at => at.path === PROJECT_PLAN_ROUTES.plan).length, asked);
  assert.equal(text(f.row('Billing')!.querySelector('.ap-tp-count')), '1/4');
  assert.ok(f.row('Billing')!.querySelector('.ap-blocks'));
  assert.doesNotMatch(text(f.root), /could not be read/, 'a missing drawing is no failure of the list');
});

/** As many plans of one tool as a list holds: these, and finished ones. */
const fullList = (tool: 'omo' | 'slim', ...plans: ReturnType<typeof filePlanOf>[]) => [...plans, ...Array.from({ length: PROJECT_PLAN_LIMITS.plansPerTool - plans.length }, (_, n) => filePlanOf(tool, `.${tool}/plans/over-${n}.md`, `Over ${n}`, [item('1', 'Did it', { state: 'done' })]))];

test('exactly one unfinished plan opens at once, with the way back; more than one, or a list that may miss one, does not', async () => {
  const f = fixture({ health: { openspecChanges: 1 }, single: true });
  await f.open();
  assert.equal(text(f.root.hook('openspec-change-name')), 'add-export');
  assert.equal(f.state.asked.filter(at => at.path === '/v1/openspec/change').length, 1, 'read once, not for its card as well');
  f.root.hook('tool-plans-all')!.click(); await f.drawn();
  assert.deepEqual(f.titles(), ['add-export']);
  await f.refresh();
  assert.equal(f.plans.planOpen, false, 'the reader went back: nothing opens by itself again');
  // Beside the list of the wide board as well.
  const board = fixture({ surface: 'page', health: { openspecChanges: 1 }, single: true });
  await board.open();
  assert.equal(board.row('add-export')!.getAttribute('aria-current'), 'true');
  const two = fixture({ health: { openspecChanges: 1 } });
  await two.open();
  assert.equal(two.plans.planOpen, false);
  // Another tool failed, or files were not read: there may be another plan.
  const failed = fixture({ health: { openspecChanges: 1, beadsIssues: 1 }, uses: { beads: true }, single: true });
  failed.state.beads = { answer: () => ({ status: 503, body: '{"error":"unavailable"}' }) };
  await failed.open();
  assert.equal(failed.plans.planOpen, false);
  const gaps = fixture({ health: { projectPlans: 1 } });
  gaps.state.files = filePlansWorld(samplePlans().filter(plan => plan.id.tool === 'omo'), { gaps: [{ reason: 'file-unreadable', file: '.omo/plans/locked.md' }] });
  await gaps.open();
  assert.equal(gaps.plans.planOpen, false);
  // One tool has more plans than are listed: one of the others may be unfinished too.
  for (const [hidden, opens] of [[0, true], [2, false]] as const) {
    const full = fixture({ health: { projectPlans: 1 } });
    full.state.files = filePlansWorld(fullList('omo', filePlanOf('omo', '.omo/plans/open.md', 'Open', [item('1', 'Do it')])), { hidden });
    await full.open();
    assert.equal(full.plans.planOpen, opens, `${hidden} not listed`);
  }
});

test('of several unfinished plans the rail opens the only current one that its tool recorded for this session', async () => {
  type Over = Parameters<typeof filePlanOf>[4];
  const slim = (name: string, over: Over = {}, done = false) => filePlanOf('slim', `.slim/deepwork/${name}`, name, done ? [item('1', 'Do it', { state: 'done' })] : [], { documents: [`.slim/deepwork/${name}/progress.md`], work: 'active', current: true, sessions: ['ses_other'], ...over });
  const mine = { sessions: ['ses_before', 'ses_mine'] }, other = slim('Other'), here = slim('Here', mine);
  const start = async (files: ReturnType<typeof filePlanOf>[], options: Parameters<typeof fixture>[0] = {}, world: Parameters<typeof filePlansWorld>[1] = {}) => {
    const f = fixture({ health: { projectPlans: 1 }, ...options });
    f.state.session = options.surface === 'page' ? null : 'ses_mine';
    f.state.files = filePlansWorld(files, world);
    await f.open();
    return f;
  };
  const opened = (f: ReturnType<typeof fixture>) => f.plans.planOpen ? text(f.root.hook('tool-plan-name')) : null;
  const f = await start([other, here]);
  assert.equal(opened(f), 'Here');
  f.root.hook('tool-plans-all')!.click(); await f.drawn();
  assert.deepEqual([...f.titles()].sort(), ['Here', 'Other']);
  await f.refresh();
  assert.equal(opened(f), null, 'the reader went back: it does not open again');
  // Beside plans of other tools, which record no session.
  assert.equal(opened(await start([here], { health: { openspecChanges: 1, projectPlans: 1 } })), 'Here');
  for (const [why, files] of [
    ['recorded for none of them', [other, slim('Third')]],
    ['recorded for two', [here, slim('Third', mine), other]],
    ['recorded, but no longer the current plan', [slim('Here', { ...mine, current: false, work: 'other' }), other, slim('Third')]],
    ['recorded, but finished', [slim('Here', { ...mine, work: 'completed' }), slim('Done', mine, true), other, slim('Third')]],
  ] as const) assert.equal(opened(await start([...files])), null, why);
  assert.equal(opened(await start([slim('Here', { ...mine, current: false, work: 'other' }), slim('Third', mine), other])), 'Third', 'one that is no longer current does not stand in the way');
  assert.equal(opened(await start([other, here], { surface: 'page' })), null, 'the board has no session');
  // Where a list failed or may miss a plan, there may be another one.
  const failed = fixture({ health: { projectPlans: 1, beadsIssues: 1 }, uses: { beads: true } });
  failed.state.session = 'ses_mine'; failed.state.files = filePlansWorld([other, here]); failed.state.beads = { answer: () => ({ status: 503, body: '{"error":"unavailable"}' }) };
  await failed.open();
  assert.equal(opened(failed), null, 'a tool failed');
  assert.equal(opened(await start([other, here], {}, { gaps: [{ reason: 'file-unreadable', file: '.slim/deepwork/locked/progress.md' }] })), null, 'a file was not read');
  assert.equal(opened(await start(fullList('slim', other, here))), 'Here', 'a full list without others');
  assert.equal(opened(await start(fullList('slim', other, here), {}, { hidden: 1 })), null, 'a plan is not listed');
  // The place the reader left comes first: another plan, one that is gone, or the list.
  const left = await start([other, here]);
  left.plans.showList(); await left.drawn(); await left.pick('Other');
  left.plans.close(); await left.open();
  assert.equal(opened(left), 'Other', 'the plan that was left');
  left.plans.close(); left.state.files = filePlansWorld([slim('Third'), here]); await left.open();
  assert.equal(opened(left), null, 'the plan that was left is gone');
  left.plans.close(); await left.open();
  assert.equal(opened(left), null, 'the list was left');
});

test('going over to the agents\' plans keeps the place: the folder and the open plan, read again, and nothing of another account or session', async () => {
  for (const surface of ['panel', 'page'] as const) {
    const f = fixture({ surface });
    await f.open();
    await f.pick('Billing');
    f.plans.close();
    assert.equal(f.paint(), null);
    const asked = f.state.asked.length;
    await f.open();
    assert.ok(f.plans.planOpen, `${surface}: the plan that was left is open again`);
    assert.equal(text(f.root.hook('tool-plan-name')), 'Billing');
    assert.ok(f.reads(asked).length > 0, 'read again, not kept');
    // Left at the list, it is the list again.
    f.plans.showList(); await f.drawn(); f.plans.close(); await f.open();
    assert.equal(f.plans.planOpen, false);
    // Left before its list had it back, the wish stands.
    await f.pick('Billing'); f.plans.close(); f.plans.show(DIR); f.plans.close(); await f.open();
    assert.equal(f.plans.planOpen, true, surface);
    f.plans.close();
    f.state.account = 'b'; await f.open();
    assert.equal(f.plans.planOpen, false, 'another account starts at the list');
  }
  // A finished plan too, whichever way its tool lists those: the fold is as it was left, so what is a listing of its own is read again.
  for (const surface of ['panel', 'page'] as const) for (const title of ['Albums', '2027-01-10-tidy-settings', 'New settings page']) {
    const f = fixture({ surface });
    await f.open();
    f.root.hook('tool-plans-fold')!.open = true; f.root.hook('tool-plans-fold')!.fire('toggle'); await f.drawn();
    await f.pick(title);
    f.plans.close(); await f.open();
    assert.ok(f.plans.planOpen, `${surface}: ${title} is open again`);
    f.plans.showList(); await f.drawn();
    assert.ok(f.row(title), `${surface}: and stands among the finished plans, which are still unfolded`);
  }
  const rail = fixture();
  await rail.open(); await rail.pick('Billing'); rail.plans.close();
  rail.state.session = 's2'; await rail.open();
  assert.equal(rail.plans.planOpen, false, 'another session');
  const moved = fixture();
  await moved.open(); await moved.pick('Billing'); moved.plans.close();
  moved.state.directory = OTHER; await moved.open(OTHER);
  assert.equal(moved.plans.planOpen, false, 'another folder');
  // A plan that is gone leaves the reader at the list, also when only one other is unfinished.
  const gone = fixture({ health: { projectPlans: 1 } });
  gone.state.files = filePlansWorld(samplePlans().filter(plan => plan.id.tool === 'omo'));
  await gone.open(); if (!gone.plans.planOpen) await gone.pick('Billing'); gone.plans.close();
  gone.state.files = filePlansWorld(samplePlans().filter(plan => plan.id.tool === 'superpowers').slice(0, 1));
  await gone.open();
  assert.equal(gone.plans.planOpen, false);
});

test('the board has its switch in the list\'s own line, or above the plan where that takes the whole width; the rail has the ⓘ and Refresh for its line', async () => {
  const f = fixture({ surface: 'page' }), lead = () => { const at = f.page.el('div'); at.dataset.testid = 'lead'; return at; };
  await f.open();
  const cards = f.plans.render('en', lead())!;
  assert.equal(cards.detail.hook('lead')!.parentElement, cards.detail.querySelector('.ap-tp-list-head'));
  assert.equal(cards.corner, null);
  await f.pick('Billing');
  const beside = f.plans.render('en', lead())!;
  assert.ok(beside.column!.hook('lead'));
  assert.equal(beside.detail.hook('lead'), null, 'once');
  f.state.wide = false;
  const whole = f.plans.render('en', lead())!;
  assert.equal(whole.column, null);
  assert.equal(whole.detail.children[0].dataset.testid, 'lead');
  const rail = fixture();
  await rail.open();
  const parts = rail.plans.render('en')!;
  assert.ok(parts.corner!.hook('tool-plans-refresh') && parts.corner!.hook('tool-plans-corner'));
  assert.equal(parts.detail.hook('tool-plans-refresh'), null);
  await rail.pick('Billing');
  assert.equal(rail.plans.render('en')!.corner, null, 'an open plan has its own');
});

test('a tool that failed says so, and the plans of the others stay', async () => {
  const f = fixture(), busy = { status: 503, body: '{"error":"unavailable"}' };
  f.state.openspec = { answer: () => busy };
  await f.open();
  assert.match(text(f.root.hook('openspec-failed')), /OpenSpec/, 'by name: there are no sections to stand in');
  assert.deepEqual(f.tools(), SORTED.filter(tool => tool !== 'openspec'));
  f.state.files = { answer: () => busy };
  await f.refresh();
  assert.ok(f.row('Billing'), 'the last reading stays');
  assert.equal(f.root.hooks('tool-plans-failed').length, 1, 'one line for the files that were read together');
  assert.equal(text(f.root.hook('tool-plans-failed')), 'GSD, Oh My OpenAgent, OmO-Slim, Spec Kit, Superpowers: These plans could not be read.');
  assert.match(f.state.announced.at(-1)!, /could not be read/);
  const g = fixture(); g.state.files = { answer: () => busy };
  await g.open();
  assert.deepEqual(g.tools(), ['beads', 'openspec']);
  assert.equal(g.root.hooks('tool-plans-failed').length, 1, 'which of the five tools are used is not known, so none is named');
});

test('the list asks for the other places of Superpowers only where the service knows them, and shows a plan from one like any other', async () => {
  const asked = async (health: Record<string, number>, uses: Record<string, boolean | null> = {}) => { const f = fixture({ health: { projectPlans: 1, ...health }, uses }); await f.open(); return f.state.asked.filter(at => at.path === PROJECT_PLAN_ROUTES.list).map(at => at.body.elsewhere); };
  assert.deepEqual([await asked({}), await asked({ superpowersElsewhere: 1 }), await asked({ superpowersElsewhere: 1 }, { superpowers: false })], [[undefined], [true], [undefined]]);
  const f = fixture({ health: { projectPlans: 1, superpowersElsewhere: 1 }, uses: { superpowers: true, omo: false, gsd: false, slim: false, speckit: false } });
  f.state.files = filePlansWorld([filePlanOf('superpowers', 'docs/plan.md', 'Import notes', [item('1', 'Read a file')]), filePlanOf('superpowers', 'PLAN.md', 'Print notes', [item('1', 'Choose a page')])], { gaps: [{ reason: 'bound-reached', file: 'plans' }] });
  await f.open();
  assert.deepEqual([f.titles().toSorted(), f.tools()], [['Import notes', 'Print notes'], ['superpowers']]);
  await f.pick('Import notes');
  assert.equal(text(f.root.hook('tool-plan-name')), 'Import notes');
});

test('what was not read marks the ⓘ, in its name and first in what it holds; without a card it is said in the list', async () => {
  const options = { uses: { beads: false, openspec: false, gsd: false, slim: false, speckit: false } }, gaps = [
    { reason: 'bound-reached', file: 'docs/plans' }, { reason: 'file-linked', file: '.omo/plans/linked.md' }, { reason: 'file-unreadable', file: '.omo/plans/locked.md' }] as const;
  const f = fixture(options);
  f.state.files = filePlansWorld(samplePlans().filter(plan => plan.id.tool === 'omo'), { tools: ['superpowers', 'omo'], gaps: [...gaps] });
  await f.open();
  const about = f.root.hook('tool-plans-corner-about')!, info = f.root.querySelector('.ap-info')!;
  assert.ok(f.row('Billing'));
  assert.equal(info.dataset.unread, '');
  assert.match(info.querySelector('button')!.getAttribute('aria-label')!, /^About this list\. ./);
  assert.match(text(about), /Files not read: 2\./);
  assert.match(text(about), /The list may be incomplete\./);
  assert.match(text(about), /linked\.md/);
  assert.equal(f.root.hook('tool-plans-empty'), null);
  const g = fixture(options);
  g.state.files = filePlansWorld([], { tools: ['superpowers'], gaps: [gaps[0]] });
  await g.open();
  assert.match(g.root.hooks('tool-plans-empty').map(text).join(' '), /The list may be incomplete\./);
  assert.equal(g.root.hook('tool-plans-none'), null, 'nobody says that there is none');
  assert.doesNotMatch(text(g.root.hook('tool-plans-list')), /No Superpowers plans/);
  // A feature of Spec Kit called `plans` lies where Superpowers plans may lie too: its file is told with it, also when those are hidden.
  const h = fixture({ uses: { speckit: true, superpowers: false, beads: false, openspec: false, gsd: false, slim: false, omo: false } });
  h.state.files = filePlansWorld([filePlanOf('speckit', 'specs/plans', 'Plans', [item('T001', 'Sort by date')])], { gaps: [{ reason: 'file-not-text', file: 'specs/plans/tasks.md' }] });
  await h.open();
  assert.match(text(h.root.hook('tool-plans-corner-about')), /Files not read: 1\..*specs\/plans\/tasks\.md/);
});

test('Refresh reads every tool once, stays painted, and says once that it is done', async () => {
  const f = fixture();
  await f.open();
  f.state.hold = true;
  const before = f.state.asked.length;
  await f.refresh();
  assert.deepEqual(f.reads(before), [...LISTS].sort());
  assert.equal(f.state.rechecked, 1, 'and looks again at which tools are used');
  assert.equal(f.root.hook('tool-plans-refresh')!.getAttribute('aria-busy'), 'true');
  assert.deepEqual(f.tools(), SORTED, 'nothing leaves the page meanwhile');
  await f.release('/v1/beads/'); f.paint();
  assert.deepEqual(f.state.announced, [], 'not before the last tool has answered');
  await f.release('/v1/'); f.paint(); f.paint();
  assert.deepEqual(f.state.announced, ['Project plans read again']);
  // Refresh is the retry of a list that was never read, so it stays while that is read again.
  const g = fixture({ health: { projectPlans: 1 } });
  g.state.files = { answer: () => ({ status: 503, body: '{"error":"unavailable"}' }) };
  await g.open(); g.state.hold = true;
  await g.refresh();
  assert.equal(g.root.hook('tool-plans-refresh')?.getAttribute('aria-busy'), 'true');
});

test('one plan is open at a time, whichever tool it belongs to; All project plans leads back to its card', async () => {
  const f = fixture();
  await f.open();
  await f.pick('Offline mode');
  assert.equal(text(f.root.hook('beads-epic-name')), 'Offline mode');
  assert.equal(f.root.hook('tool-plans-list'), null, 'on the rail the plan takes the place of the list');
  assert.equal(f.root.hook('tool-plans-all')!.getAttribute('aria-label'), 'All project plans');
  const epoch = f.plans.epoch;
  f.root.hook('tool-plans-all')!.click(); f.paint();
  assert.equal(f.root.hook('beads-epic-name'), null);
  assert.equal(f.page.document.activeElement, f.row('Offline mode'), 'focus is on the card that was opened');
  assert.equal(f.plans.epoch, epoch, 'the reading is the same');
  for (const [title, name] of [['add-export', 'openspec-change-name'], ['Billing', 'tool-plan-name'], ['Offline mode', 'beads-epic-name']] as const) {
    await f.pick(title);
    assert.deepEqual(['openspec-change-name', 'tool-plan-name', 'beads-epic-name'].filter(id => f.root.hook(id)), [name]);
    assert.equal(f.plans.planOpen, true);
    f.plans.showList(); f.paint();
  }
});

test('on the wide board the cards have all the room until a plan is open, then stand beside it; the way back reads nothing', async () => {
  const f = fixture({ surface: 'page' }), listing = () => f.root.hook('tool-plans-list')!, plans = () => f.state.asked.filter(at => !LISTS.includes(at.path)).length;
  assert.equal((await f.open())!.column, null, 'nothing is open: no column, no empty place beside it');
  assert.equal(listing().dataset.beside, undefined);
  await f.drawn();
  assert.equal(plans(), 6, 'cards out of view are not drawn');
  f.row('Billing')!.click();
  assert.notEqual(f.paint()!.column, null);
  assert.equal(listing().dataset.beside, '');
  assert.equal(f.page.document.activeElement, f.row('Billing'), 'focus goes with the chosen card');
  await f.settle(); await f.drawn();
  await f.pick('Search');
  assert.equal(text(f.root.hook('tool-plan-name')), 'Search', 'another card opens in the same place');
  const asked = f.state.asked.length;
  f.root.hook('tool-plans-all')!.click();
  assert.equal(f.paint()!.column, null);
  assert.equal(f.page.document.activeElement, f.row('Search'), 'focus is on the card that was open');
  await f.settle(); await f.drawn();
  assert.equal(f.plans.planOpen, false);
  assert.equal(f.state.asked.length, asked, 'and nothing is read');
});

test('what a tool’s next plan begins with is the last card, for OpenSpec only, also without any plan', async () => {
  const f = fixture();
  await f.open();
  const last = f.root.hook('tool-plans-cards')!.children.at(-1)!, card = last.hook('tool-plans-new')!;
  assert.equal(f.root.hooks('tool-plans-new').length, 1);
  assert.equal(card.getAttribute('aria-label'), 'OpenSpec: Start something new');
  assert.ok(card.hook('openspec-draft-explore') && card.hook('openspec-draft-propose'));
  assert.equal(text(card.querySelector('.ap-tp-card-tool')), 'OpenSpec', 'named while there are other tools');
  const alone = fixture({ health: { openspecChanges: 1 }, single: true });
  await alone.open();
  alone.plans.showList(); alone.paint();
  assert.equal(alone.root.hook('tool-plans-new')!.getAttribute('aria-label'), 'Start something new');
  assert.equal(alone.root.hook('tool-plans-new')!.querySelector('.ap-tp-card-tool'), null);
  const other = fixture({ health: { beadsIssues: 1 }, uses: { beads: true } });
  await other.open();
  assert.equal(other.root.hook('tool-plans-new'), null);
});

test('beside the plan one Refresh reads both', async () => {
  const f = fixture({ surface: 'page' });
  await f.open();
  await f.pick('Billing');
  assert.equal(f.row('Billing')!.getAttribute('aria-current'), 'true');
  assert.equal(f.root.querySelectorAll('[aria-current="true"]').length, 1);
  assert.equal(f.root.querySelectorAll('[data-testid$="-refresh"]').length, 1);
  const before = f.state.asked.length;
  await f.refresh();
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

test('the folder is a choice only where there is more than one', async () => {
  const f = fixture({ surface: 'page' });
  await f.open();
  assert.ok(f.root.hook('tool-plans-scope'));
  const one = fixture({ surface: 'page' }); one.state.folders = [DIR];
  await one.open();
  assert.equal(one.root.hook('tool-plans-scope'), null);
  assert.match(text(one.root.hook('tool-plans-corner-about')), /Project folder alpha/, 'which one it is stays behind the ⓘ');
  const rail = fixture();
  await rail.open();
  assert.equal(rail.root.hook('tool-plans-scope'), null, 'the rail shows the folder of its session');
});

test('another folder drops every tool’s reading; another account or session closes it', async () => {
  const f = fixture();
  await f.open();
  await f.pick('Billing');
  const epoch = f.plans.epoch, before = f.state.asked.length;
  f.state.directory = OTHER; f.paint(); await f.settle(); await f.drawn();
  assert.ok(f.plans.epoch > epoch);
  assert.equal(f.plans.planOpen, false);
  assert.ok(f.state.asked.slice(before).every(at => at.body.directory === OTHER));
  assert.equal(f.reads(before).length, 3);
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
  assert.deepEqual(f.reads(before), ['/v1/openspec/changes'], 'and nothing else is read');
  assert.ok(f.state.asked.slice(before).every(at => (at.body.store ?? at.body.identity?.origin.storeId) === 'shared-specs'));
  assert.deepEqual(f.tools(), ['openspec']);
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
  assert.match(text(g.root.hook('tool-plan-corner-about')), /OpenSpec change\s*add-export/);
});

test('a plan of files opens in Map; one that names no prerequisites is numbered, and says that the numbers are no order to keep', async () => {
  const f = fixture({ surface: 'page' });
  await f.open(); await f.pick('Search');
  const pressed = () => f.root.hook('plan-view')!.querySelectorAll('button').filter(b => b.getAttribute('aria-pressed') === 'true').map(b => b.textContent);
  assert.deepEqual(pressed(), ['Map']);
  await f.pick('Share an album');
  assert.deepEqual(pressed(), ['Map']);
  f.root.hook('plan-view-list')!.querySelector('button')!.click(); f.paint();
  const items = () => f.root.hooks('tool-item'), named = (id: string) => items().find(at => at.dataset.focusKey === id)!;
  assert.deepEqual(named('T012').querySelectorAll('.ap-tp-line').map(at => at.textContent), ['Waits for T010, T011']);
  assert.deepEqual(named('T010').querySelectorAll('.ap-tp-line').map(at => at.textContent), [], 'a prerequisite that is done is not waited for, and nothing is called ready');
  assert.doesNotMatch(text(f.root.hook('tool-plan')), /ready|in progress|running/i);
  named('T012').click(); f.paint();
  assert.equal(text(f.root.hook('tool-item-unresolved')), 'Names T099, not clearly found in this plan');
  assert.match(text(f.root.hook('tool-item-details')), /US1/, 'its story is in its details');
  await f.refresh();
  assert.equal(named('T012').getAttribute('aria-expanded'), 'true', 'the selection survives a Refresh');
  // The task leaves the plan: said, and nothing is selected.
  f.state.files = filePlansWorld(samplePlans().map(plan => plan.title === 'Share an album' ? filePlanOf('speckit', plan.id.path, plan.title, [item('T001', 'Create the sharing module')]) : plan));
  await f.refresh();
  assert.ok(f.root.hook('tool-plan-selection-gone'));
  assert.equal(f.root.hook('tool-item-details'), null);
  // The plan leaves the project: said in its place, and the list no longer has it.
  f.state.files = filePlansWorld(samplePlans().filter(plan => plan.title !== 'Share an album'));
  await f.refresh();
  assert.equal(text(f.root.hook('tool-plan-gone')), 'This plan is no longer in the project.');
  assert.equal(f.row('Share an album'), undefined);
});

test('Deepwork: lanes open on the Map; without them the pass and the next step stand above the progress file', async () => {
  const f = fixture({ surface: 'page' }), [albums, , , drafts] = deepworkPlans(), world = (...plans: ReturnType<typeof deepworkPlans>) => filePlansWorld([...samplePlans(), ...plans]);
  const pressed = () => f.root.hook('plan-view')!.querySelectorAll('button').filter(b => b.getAttribute('aria-pressed') === 'true').map(b => b.textContent), view = (name: string) => { f.root.hook(`plan-view-${name}`)!.querySelector('button')!.click(); f.paint(); };
  const cards = () => f.root.hook('tool-plan')!.hooks('tool-next').map(card => [text(card.querySelector('.ap-tp-next-h')), text(card.querySelector('.ap-tp-next-title'))]);
  f.state.files = world(albums!, drafts!);
  await f.open(); await f.pick('Kept drafts');
  const both = [['This pass', 'Pass 3: Polish'], ['Next step', 'Ask for a last look.']];
  assert.deepEqual([pressed(), cards()], [['Document'], both]);
  view('map');
  assert.deepEqual([text(f.root.hook('tool-plan-no-items')), cards()], ['No current lanes were found in this file.', both]);
  view('list');
  assert.deepEqual([text(f.root.hook('tool-plan-no-items')), cards()], ['No current lanes were found in this file.', []]);
  view('map');
  f.root.hook('tool-plan')!.hooks('tool-next-open')[1]!.click(); f.paint(); await f.settle(); f.paint();
  assert.deepEqual([pressed(), f.state.asked.at(-1)!.path], [['Document'], PROJECT_PLAN_ROUTES.document]);
  assert.match(text(f.root.hook('tool-plan-corner-about')), /This file is written over as work goes on, so it shows only what it says now\./);

  await f.pick('Photo albums');
  assert.deepEqual(pressed(), ['Map']);
  view('list');
  const lane = f.root.hooks('tool-item')[0]!;
  lane.click(); f.paint();
  assert.match(text(f.root.hook('tool-item-details')), /Running lanes.*src\/import, running, 3 of 5 files/);
  assert.equal(f.root.hook('tool-item-draft'), null, 'nothing to do and no reason why');
  // The lane leaves the file. That is no word about the work, in the plan as in what is read out.
  const gone = 'That entry is no longer shown here. This does not say whether it was accepted.';
  f.state.files = world(filePlanOf('slim', albums!.id.path, albums!.title, albums!.items.slice(1), { pass: albums!.pass, documents: albums!.documents.map(at => at.path) }), drafts!);
  await f.refresh();
  assert.deepEqual([text(f.root.hook('tool-plan-selection-gone')), f.root.hook('tool-item-details')], [gone, null]);
  assert.equal(f.root.hook('tool-plan-counts')?.querySelector('.ap-tp-count') ?? null, null, 'and nothing is counted');
  // The last ones leave too: the plan goes on with its document.
  f.state.files = world(filePlanOf('slim', albums!.id.path, albums!.title, [], { pass: albums!.pass, work: 'completed', documents: albums!.documents.map(at => at.path) }), drafts!);
  await f.refresh(); view('document');
  assert.deepEqual(cards(), [], 'finished: nothing comes next');
});

test('the words for an entry that is gone are announced too, and other tools keep theirs', async () => {
  for (const [title, plan, said] of [['Photo albums', deepworkPlans()[0]!, 'That entry is no longer shown here. This does not say whether it was accepted.'], ['Albums', samplePlans()[1]!, 'The task you had open is no longer in this plan.']] as const) {
    // On the rail the open plan has a Refresh of its own.
    const f = fixture(), other = filePlanOf('omo', '.omo/plans/other.md', 'Other', [item('1', 'One')]), world = (items: typeof plan.items) => filePlansWorld([{ ...plan, items: items.map(at => ({ ...at, state: 'unknown' as const })), counts: { total: items.length, done: 0, stopped: 0, unknown: items.length } }, other]);
    f.state.files = world(plan.items);
    await f.open(); await f.pick(title);
    f.root.hook('plan-view-list')!.querySelector('button')!.click(); f.paint();
    f.root.hooks('tool-item')[0]!.click(); f.paint();
    f.state.files = world(plan.items.slice(1));
    f.root.hook('tool-plan-refresh')!.click(); await f.settle(); f.paint();
    assert.deepEqual([f.state.announced.at(-1), text(f.root.hook('tool-plan-selection-gone'))], [said, said]);
  }
});

test('a task document is sections with pictures of its boxes; finished ones are folded while others are open; its text is one switch away', async () => {
  const f = fixture({ surface: 'page' });
  await f.open(); await f.pick('Search');
  const view = (name: string) => { f.root.hook(`plan-view-${name}`)!.querySelector('button')!.click(); f.paint(); }, before = f.state.asked.length;
  view('document'); await f.settle(); f.paint();
  const sections = () => f.root.hooks('tool-document-section');
  assert.equal(f.state.asked.length, before, 'the sections are part of the plan as read');
  assert.equal(sections().length, 3);
  assert.deepEqual(sections().map(at => at.open), [false, true, true]);
  assert.equal(text(sections()[0]!.querySelector('.ap-stamp')), 'DONE');
  assert.equal(sections()[1]!.querySelector('.ap-stamp'), null);
  const sheet = f.root.hook('tool-document-sheet')!;
  assert.equal(sheet.querySelectorAll('input').length, 0, 'a box is a picture, never a control');
  assert.match(text(sheet), /They cannot be changed here\./);
  assert.match(text(sections()[1]!), /1 of 3 done/, 'and its count is said');
  // A section the reader folded stays folded through a paint.
  sections()[1]!.open = false; sections()[1]!.fire('toggle'); f.paint();
  assert.deepEqual(sections().map(at => at.open), [false, false, true]);
  f.root.hook('tool-document-mode-text')!.querySelector('button')!.click(); f.paint(); await f.settle(); f.paint();
  assert.ok(f.root.hook('document-text'));
  assert.equal(f.paths().filter(path => path === PROJECT_PLAN_ROUTES.document).length, 1);
  assert.equal(f.root.hook('tool-document-sheet'), null);
  // Everything ticked: every section stands open under its stamp.
  const done = samplePlans().find(plan => plan.title === 'Search')!, all = { ...done, counts: { ...done.counts, done: 3 }, verification: 'gaps' as const, items: done.items.map(at => ({ ...at, state: 'done' as const, stepsDone: at.stepsTotal, steps: at.steps.map(step => ({ ...step, done: true })) })) };
  const g = fixture({ surface: 'page', health: { projectPlans: 1 } }); g.state.files = filePlansWorld([all, ...samplePlans().filter(plan => plan.title === 'Sync')]);
  await g.open(); await g.pick('Search');
  g.root.hook('plan-view-document')!.querySelector('button')!.click(); g.paint();
  assert.deepEqual(g.root.hooks('tool-document-section').map(at => [at.open, text(at.querySelector('.ap-stamp'))]), Array(3).fill([true, 'DONE']));
});

test('a task document whose tasks are not all known is only its text', async () => {
  const cut = samplePlans().find(plan => plan.title === 'Search')!, f = fixture({ surface: 'page', health: { projectPlans: 1 } });
  f.state.files = filePlansWorld([{ ...cut, complete: false, counts: { ...cut.counts, total: 1200 } }, ...samplePlans().filter(plan => plan.title === 'Sync')]);
  await f.open(); await f.pick('Search');
  f.root.hook('plan-view-document')!.querySelector('button')!.click(); f.paint(); await f.settle(); f.paint();
  assert.ok(f.root.hook('document-text'));
  assert.deepEqual([f.root.hook('tool-document-sheet'), f.root.hook('tool-document-mode-sections')], [null, null]);
  // Something else that could not be read, such as a linked folder, leaves out no task.
  const g = fixture({ surface: 'page', health: { projectPlans: 1 } });
  g.state.files = filePlansWorld([{ ...cut, complete: false }, ...samplePlans().filter(plan => plan.title === 'Sync')]);
  await g.open(); await g.pick('Search');
  g.root.hook('plan-view-document')!.querySelector('button')!.click(); g.paint();
  assert.ok(g.root.hook('tool-document-sheet'));
});

test('a document reply from before a Refresh is late: choosing the document again reads it again', async () => {
  const f = fixture({ surface: 'page' });
  await f.open(); await f.pick('Share an album');
  const view = (name: string) => { (f.root.hook(`plan-view-${name}`) ?? f.root.hook(`tool-document-mode-${name}`))!.querySelector('button')!.click(); f.paint(); };
  const reads = () => f.paths().filter(path => path === PROJECT_PLAN_ROUTES.document).length;
  f.state.hold = true;
  view('document'); await f.settle();
  view('text'); await f.settle();
  assert.equal(reads(), 1);
  const old = f.state.held.splice(0);
  assert.deepEqual(old.map(at => at.path), [PROJECT_PLAN_ROUTES.document]);
  view('list');
  f.state.hold = false;
  await f.refresh();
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

// ---------------------------------------------------------------------------------------------
// What was done since a plan was last read here
// ---------------------------------------------------------------------------------------------

const DAY = 86_400_000, MINUTE = 60_000, ONLY_FILES = { projectPlans: 1 };
/** Two plans of four tasks and a run whose lanes nobody tracks; the first has `one` tasks done and the second `two`. */
const counted = (one: number, two: number, over = {}) => filePlansWorld([
  ...[['specs/001-letters', 'Letters', one], ['specs/002-notes', 'Notes', two]].map(([path, title, done]) => filePlanOf('speckit', path as string, title as string, Array.from({ length: 4 }, (_, n) => item(`T00${n + 1}`, `Write part ${n + 1}`, { state: n < (done as number) ? 'done' : 'open', group: n < 2 ? 0 : 1 })), { groups: ['First', 'Second'], ...over })),
  deepworkPlans()[0]!,
]);
type Shell = ReturnType<typeof fixture>;
/** What a card says is newly done: the number, and its words in the card's name. */
const news = (f: Shell, title: string) => { const card = f.row(title)!; return [text(card.querySelector('.ap-tp-more')), /(\d+ more done since [^,.]+)/.exec(card.getAttribute('aria-label')!)?.[1]?.replace(/ since .*/, '') ?? null]; };
const head = (f: Shell) => text(f.root.hook('tool-plan-counts-fresh')?.querySelector('.ap-tp-more-brief'));
/** The tasks with a dot in the List view, and how the row is named. */
const dotted = (f: Shell) => f.root.hooks('tool-item').filter(row => row.querySelector('.ap-fresh')).map(row => row.getAttribute('aria-label')!.replace(/ since .*/, ''));
const list = (f: Shell) => { f.root.hook('plan-view-list')!.querySelector('button')!.click(); f.paint(); };

test('a card and the open plan say how much was done since the plan was last read here, and the List marks which tasks', async () => {
  const f = fixture({ health: ONLY_FILES });
  f.state.files = counted(1, 0);
  await f.open();
  assert.deepEqual([news(f, 'Letters'), news(f, 'Notes'), f.root.querySelector('.ap-fresh')], [['', null], ['', null], null], 'the first visit says nothing');
  await f.pick('Letters');
  assert.equal(head(f), '');
  f.plans.close(); f.state.now += DAY; f.state.files = counted(3, 0);
  await f.open(); f.plans.showList(); await f.drawn();
  assert.deepEqual([news(f, 'Letters'), news(f, 'Notes'), news(f, 'Photo albums')], [['+2', '2 more done'], ['', null], ['', null]]);
  assert.match(f.row('Letters')!.getAttribute('aria-label')!, /^Letters\. 3 of 4 done, 2 more done since .+\. Spec Kit\.$/);
  assert.equal(f.row('Letters')!.querySelector('.ap-tp-more')!.title.replace(/ since .*/, ''), '2 more done');
  await f.pick('Letters');
  assert.equal(head(f), '+2');
  assert.match(text(f.root.hook('tool-plan-corner-about')), /2 more done since .+\. Compared with what this device last read\./);
  list(f);
  assert.deepEqual(dotted(f), ['T002 Write part 2. Done', 'T003 Write part 3. Done']);
  // The first group is done and folded: its fold has the dot, the open one needs none.
  assert.ok(f.root.hook('tool-group-0-fold-toggle')!.querySelector('.ap-fresh'));
  assert.equal(f.root.hooks('fold-news').length, 1);
  f.plans.showList(); await f.drawn();
  assert.deepEqual(news(f, 'Letters'), ['+2', '2 more done'], 'opening it does not take the number away');
  // The next visit, with nothing new.
  f.plans.close(); f.state.now += DAY;
  await f.open(); f.plans.showList(); await f.drawn();
  assert.deepEqual([news(f, 'Letters'), f.root.querySelector('.ap-fresh')], [['', null], null]);
});

test('only an open plan moves what is compared: the list and the small maps of its cards do not', async () => {
  const f = fixture({ health: ONLY_FILES });
  f.state.files = counted(1, 1);
  await f.open();
  for (const done of [2, 3]) {
    f.state.now += DAY; f.state.files = counted(1, done);
    await f.refresh();
    assert.ok(f.state.asked.slice(-3).some(q => q.path === PROJECT_PLAN_ROUTES.plan && q.body.id.path === 'specs/002-notes'), 'its card was read for its map');
    assert.deepEqual(news(f, 'Notes'), [`+${done - 1}`, `${done - 1} more done`], 'since the list was first read');
  }
  // The list counted, and did not say which tasks: the number stands without marks.
  await f.pick('Notes'); list(f);
  assert.deepEqual([head(f), dotted(f)], ['+2', []]);
  f.plans.showList(); await f.drawn(); f.state.now += DAY;
  await f.refresh();
  assert.deepEqual(news(f, 'Notes'), ['', null], 'it was opened since');
});

test('a plan that was finished meanwhile puts a dot on the fold that hides it', async () => {
  const f = fixture({ health: ONLY_FILES });
  f.state.files = counted(3, 1);
  await f.open();
  f.state.now += DAY; f.state.files = counted(4, 1);
  await f.refresh();
  const toggle = () => f.root.hook('tool-plans-fold-toggle')!;
  assert.match(text(toggle()), /^Finished · 1, Done since .+/);
  assert.ok(toggle().querySelector('.ap-fresh'));
  assert.deepEqual(news(f, 'Letters'), ['+1', '1 more done'], 'and the card inside says how many');
  f.state.now += DAY; f.state.files = counted(1, 1); await f.refresh();
  assert.equal(f.root.hook('fold-news'), null);
});

test('leaving and another folder keep what is compared; another account and another folder have their own', async () => {
  const f = fixture({ health: ONLY_FILES });
  f.state.files = counted(1, 1);
  await f.open(); await f.pick('Letters');
  f.state.now += DAY; f.state.files = counted(3, 3);
  f.state.directory = OTHER; f.paint(); await f.settle(); await f.drawn();
  assert.deepEqual([news(f, 'Letters'), news(f, 'Notes')], [['', null], ['', null]], 'the same path in another folder is another plan');
  f.state.directory = DIR; f.paint(); await f.settle(); await f.drawn();
  assert.deepEqual([news(f, 'Letters'), news(f, 'Notes')], [['+2', '2 more done'], ['+2', '2 more done']]);
  f.state.account = 'b'; f.paint();
  assert.equal(f.plans.checked, false);
  await f.open();
  assert.deepEqual(news(f, 'Letters'), ['', null], 'another account');
  f.plans.close(); f.state.account = 'a';
  await f.open(); f.plans.showList(); await f.drawn();
  assert.deepEqual(news(f, 'Letters'), ['+2', '2 more done']);
});

test('nothing is compared with a reading that was cut, nor said of plans whose progress nobody tracks', async () => {
  const f = fixture({ health: ONLY_FILES });
  f.state.files = counted(1, 1);
  await f.open(); await f.pick('Letters');
  f.state.now += DAY; f.state.files = counted(3, 3, { complete: false });
  f.root.hook('tool-plan-refresh')!.click(); await f.settle(); await f.drawn();
  assert.equal(head(f), '', 'read again while it is open');
  f.plans.showList(); await f.drawn(); await f.refresh();
  assert.deepEqual([news(f, 'Letters'), news(f, 'Notes')], [['', null], ['', null]]);
  await f.pick('Letters');
  assert.equal(head(f), '');
  f.plans.showList(); await f.drawn(); f.state.files = counted(3, 3); await f.refresh();
  assert.deepEqual(news(f, 'Letters'), ['+2', '2 more done'], 'the whole reading is still compared with the one before');
  await f.pick('Photo albums');
  assert.equal(head(f), '');
});

test('Refresh in an open plan says once what it brought, also when the one Refresh of the wide board reads both', async () => {
  for (const surface of ['panel', 'page'] as const) {
    const f = fixture({ surface, health: ONLY_FILES }), press = async () => { f.state.announced.length = 0; f.root.hook(surface === 'panel' ? 'tool-plan-refresh' : 'tool-plans-refresh')!.click(); await f.settle(); await f.drawn(); f.paint(); return f.state.announced.map(said => said.replace(/ since .*/, ' since')); };
    const plain = surface === 'panel' ? 'Plan read again' : 'Project plans read again';
    f.state.files = counted(1, 1);
    await f.open(); await f.pick('Letters');
    assert.deepEqual(await press(), [plain]);
    f.state.now += MINUTE; f.state.files = counted(2, 1);
    assert.deepEqual(await press(), [`${plain}. 1 more done since`], surface);
    assert.deepEqual(await press(), [plain], 'not again while nothing more was done');
    f.state.now += MINUTE; f.state.files = counted(4, 1);
    assert.deepEqual(await press(), [`${plain}. 3 more done since`], 'one sitting has one starting point');
    assert.equal(head(f), '+3');
  }
});

test('the device record outlives the page and is shared by the rail and the board; it holds nothing that can be read', async () => {
  const device = new Map<string, unknown>(), rail = fixture({ health: ONLY_FILES, device });
  rail.state.files = counted(1, 1);
  await rail.open(); await rail.pick('Letters');
  assert.deepEqual([...device.keys()], ['plan-seen.v1']);
  assert.doesNotMatch(JSON.stringify([...device.values()]), /Letters|letters|Notes|specs|speckit|fixture|alpha|T00|Write/);
  const board = fixture({ surface: 'page', health: ONLY_FILES, device });
  board.state.now += DAY; board.state.files = counted(3, 2);
  await board.open();
  assert.deepEqual([news(board, 'Letters'), news(board, 'Notes')], [['+2', '2 more done'], ['+1', '1 more done']]);
  await board.pick('Letters'); list(board);
  assert.deepEqual([head(board), dotted(board).length], ['+2', 2], 'the same tasks are marked in another frame');
  const other = fixture({ health: ONLY_FILES, device });
  other.state.account = 'b'; other.state.now += DAY; other.state.files = counted(3, 2);
  await other.open();
  assert.deepEqual(news(other, 'Letters'), ['', null]);
  // A record of a version this one does not know stays as it is.
  const later = new Map<string, unknown>([['plan-seen.v1', { v: 2 }]]), f = fixture({ health: ONLY_FILES, device: later });
  f.state.files = counted(1, 1); await f.open(); await f.pick('Letters');
  assert.deepEqual(later.get('plan-seen.v1'), { v: 2 });
});
