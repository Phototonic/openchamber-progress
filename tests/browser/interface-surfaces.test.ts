import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as scope from '../../ui/shared/scope.ts';
import * as live from '../../ui/shared/live.ts';
import { parsePlansPage } from '../../ui/shared/adapter.ts';
import { chipLabel } from '../../ui/shared/search-view.ts';
import { criteriaKey } from '../../ui/shared/search.ts';
import type { FakeElement } from './fake-page.ts';
import { loadSurface, surfacePage, viewContext, type Surface } from './guest.ts';
import type { LoadOptions } from './ui-modules.ts';
import { plansPage, summary } from './fixtures.ts';
import type { CompactInbox } from '../../ui/shared/inbox-view.ts';

/** One surface's own view, painted on a fresh root as the frame does. */
function surfaceHarness(surface: Surface, options: LoadOptions & { state?: Record<string, unknown> } = {}) {
  const loaded = loadSurface(surface, { page: surfacePage(), ...options }), { page, hooks, internals } = loaded;
  const view = {
    ...loaded, root: page.el('main'),
    paint(vc: any) {
      view.root = page.el('main');
      page.body.replaceChildren(view.root);
      hooks.paint(view.root, vc);
      return view.root;
    },
    /** Opens a panel as the Settings menu does. */
    openPanel(kind: string, vc: any = shellContext().vc, plan: unknown = null) {
      internals.shell.reconcile(vc, plan, { board: surface === 'page' });
      internals.shell.panelOpener(vc, kind)();
      assert.equal(internals.shell.activePanel, kind);
    },
  };
  return view;
}

/** A frame with a session selected and nothing read yet. */
const emptyContext = (surface: Surface, context: Record<string, any> = {}) => viewContext({
  ui: loadSurface(surface).hooks.initialUi(), ...context,
});

const EMPTY_INBOX = { availability: 'ready', needsYou: [], alsoBlocked: [], counts: { needsYou: 0, alsoBlocked: 0 }, complete: true };
function shellContext() {
  const items = [{ id: 'A', title: 'First', kind: 'task' as const, status: 'done' as const }, { id: 'B', title: 'Second', kind: 'task' as const, status: 'pending' as const, dependencies: ['A'] }];
  const plan = parsePlansPage(JSON.stringify(plansPage([summary('P-shell', items)]))).data[0]!;
  const vc = viewContext({
    ctx: { features: {}, connection: { account: 'fixture' } }, identity: 'fixture', session: { id: plan.ownerSessionId },
    ui: { filters: scope.NO_FILTERS, draft: { lifecycle: scope.ALL, status: scope.ALL, source: scope.ALL }, selected: plan.key, tab: 'progress', presentation: 'list', archived: false, search: null, problem: null, setup: {} },
    read: { plans: [plan], sources: [], diagnostics: [], binding: { verified: true }, captureEnabled: true }, health: { ready: true, planGraph: 1 },
    quiet: { hide: true, supported: true, error: null, saving: false }, env: { boundSource: plan.sourceId },
    detailResult: () => ({ current: () => true, result: { ok: true, plan, detail: { items } } }),
  });
  return { vc, plan };
}

test('board bar without a selected plan keeps the held source-wide inbox reachable', () => {
  let inbox: { inbox: unknown; options: any } | null = null;
  const h = surfaceHarness('page', { state: { inboxSection: (value: unknown, _env: unknown, options: unknown) => { inbox = { inbox: value, options }; return h.page.el('section'); } } }), { vc } = shellContext();
  vc.read.plans = []; vc.ui.selected = null; vc.ui.archived = true;
  vc.inbox = { marker: 'source-wide' };
  h.internals.boardTop(vc, null, h.page.el('div'), null, false);
  assert.equal(inbox!.inbox, vc.inbox);
  assert.equal(inbox!.options.keys.size, 0, 'no This plan scope without a selection');
  assert.ok(inbox!.options.triggerMount, 'the library bar owns the only opener');
});

for (const surface of ['panel', 'page'] as const) test(`${surface}: a settled automatic Map survives resizing below 320px`, () => {
  const h = surfaceHarness(surface), { vc } = shellContext();
  Object.assign(vc.ui, h.hooks.prepareUi(vc));
  assert.equal(surface === 'page' ? vc.ui.tab : vc.ui.presentation, 'map');
  h.page.window.innerWidth = 280;
  Object.assign(vc.ui, h.hooks.prepareUi(vc));
  assert.equal(surface === 'page' ? vc.ui.tab : vc.ui.presentation, 'map');
  const fresh = surfaceHarness(surface);
  fresh.page.window.innerWidth = 280;
  vc.ui.tab = 'progress'; vc.ui.presentation = 'list';
  Object.assign(vc.ui, fresh.hooks.prepareUi(vc));
  assert.equal(surface === 'page' ? vc.ui.tab : vc.ui.presentation, surface === 'page' ? 'progress' : 'list', 'a new narrow reading still starts on List');
});

test('board search never offers the browse-only plan picker', () => {
  const h = surfaceHarness('page', { stubs: { 'ui/shared/search.ts': real => ({ SearchController: class extends real.SearchController { key = 'run'; view() { return { run: 1 }; } selectedTurn() { return null; } } }) } });
  const { vc, plan } = shellContext();
  vc.read.plans.push({ ...plan, id: 'another', key: `${plan.sourceId}/another` });
  vc.health.planTaskSearch = 1;
  vc.ui.search = { key: 'run', owner: JSON.stringify(['fixture', 'fixture']) };
  h.internals.surface(h.root, vc, plan);
  assert.ok(h.root.hook('surface-header'), 'the plan itself is painted');
  assert.equal(h.root.hook('plan-selector'), null);
});

test('rail reconciles a previous plan panel before choosing the cached plan Map mount', () => {
  const h = surfaceHarness('panel'), { vc, plan } = shellContext();
  const { railMap } = h.internals, sync = railMap.sync, active: boolean[] = [];
  railMap.sync = (...args: unknown[]) => { active.push(args[3] as boolean); sync(...args); };
  h.openPanel('sessions', vc, { ...plan, key: `${plan.sourceId}/previous` });
  vc.ui.presentation = 'map';
  h.paint(vc);
  assert.equal(active.at(-1), true, 'selected Map is active for the new plan on its first paint');
  assert.ok(h.root.hook('dependency-map') ?? h.root.hook('map-state'), 'the Map is painted');
  assert.equal(h.root.querySelector('article.ap-plan ul.ap-items'), null, 'must not render List under a pressed Map switch');
});

test('rail: the footer bar ends every plan view after the reading, and a surface panel paints none', async () => {
  let alerts: string[] = [];
  const paint = (presentation: string, panel: string | null = null, close = () => false) => {
    const h = surfaceHarness('panel'), { vc, plan } = shellContext();
    const named = (id: string) => { const n = h.page.el('div'); n.dataset.testid = id; return n; };
    const part = (id: string) => { const group = named(`${id}-group`); group.append(named(`${id}-entry`)); return { id, group, alerts: alerts.filter(a => a === id).map(a => named(`${a}-alert`)) }; };
    Object.assign(h.internals, { railSubagents: () => part('subagents'), railInbox: () => part('needs-you') });
    vc.ui.presentation = presentation; vc.inbox = { model: EMPTY_INBOX };
    if (panel) h.openPanel(panel, vc, plan);
    vc.overlay = { ...vc.overlay, reading: 'reading', setReading() {}, commit() {}, current: () => (panel ? { id: 'subagents', kind: 'sheet' } : null), close };
    return h.paint(vc);
  };
  const ids = (n: FakeElement) => n.children.map(c => c.dataset.testid);
  for (const presentation of ['list', 'map', 'document', 'history']) {
    const root = paint(presentation), bar = root.lastElementChild!;
    assert.equal(bar.dataset.testid, 'rail-footer', `${presentation}: the bar is the last node the rail paints`);
    assert.equal(root.hooks('rail-footer').length, 1);
    assert.deepEqual(ids(bar.lastElementChild!), ['subagents-group', 'needs-you-group'], 'sub-agents first, then Needs you');
  }
  // Failed and stale lines with their retries sit at the bar, above the entries, in part order.
  alerts = ['needs-you', 'subagents'];
  const withAlerts = paint('list').lastElementChild!;
  const box = withAlerts.children[0]!;
  assert.equal(box.dataset.testid, 'rail-footer-alerts', 'the alerts lead the bar');
  assert.deepEqual(ids(box), ['subagents-alert', 'needs-you-alert']);
  assert.deepEqual(ids(withAlerts.lastElementChild!), ['subagents-group', 'needs-you-group']);
  alerts = [];
  for (const panel of ['sessions', 'setup', 'troubleshooting']) {
    let closed = 0;
    const root = paint('list', panel, () => { closed++; return true; });
    assert.equal(root.hook('rail-footer'), null, `${panel}: no bar under a surface panel`);
    await Promise.resolve();
    assert.equal(closed, 1, `${panel}: an open sheet whose entry is gone closes`);
  }
});

test('rail: an open sheet closes on the no-read and action-context paints, which have no footer bar', async () => {
  for (const state of ['no-read', 'action-context'] as const) {
    const h = surfaceHarness('panel'), { vc } = shellContext();
    let closed = 0;
    vc.overlay = { ...vc.overlay, reading: 'reading', setReading() {}, current: () => ({ id: 'needs-you', kind: 'sheet' }), close: () => { closed++; return true; } };
    if (state === 'no-read') vc.read = null;
    else { vc.progressContext = 'invalid'; vc.progressAction = false; }
    assert.equal(h.paint(vc).hook('rail-footer'), null, `${state}: no bar`);
    await Promise.resolve();
    assert.equal(closed, 1, `${state}: the open sheet closes after the paint`);
  }
});

test('rail: an open sheet stays while its entry only waits for a first read, and closes when the entry is gone', async () => {
  const h = surfaceHarness('panel');
  for (const [pending, expected] of [[['subagents'], 0], [[], 1]] as const) {
    let closed = 0;
    const { vc } = shellContext();
    vc.overlay = { ...vc.overlay, reading: 'reading', current: () => ({ id: 'subagents', kind: 'sheet' }), close: () => { closed++; return true; } };
    // Needs you is painted, the sub-agent part is not (a new run visit has not read yet, or nothing to show).
    const needsYou = { id: 'needs-you', group: h.page.el('div'), alerts: [] };
    h.internals.railFooter(vc, [needsYou], pending);
    await Promise.resolve();
    assert.equal(closed, expected, pending.length ? 'a pending sub-agent sheet stays open' : 'a sheet whose entry is gone closes');
  }
});

test('rail: explicit retries suppress duplicate activation and cancel failed or retired recovery handoffs', async () => {
  let resolve!: (ok: boolean) => void;
  let reject!: (error: Error) => void;
  let requests = 0;
  const handoffs: any[] = [], announcements: string[] = [];
  const page = surfacePage(), control = page.el('button'), holder = page.el('div');
  holder.dataset.testid = 'needs-you-device-retry';
  holder.append(control);
  const h = surfaceHarness('panel', { page, state: { railInbox: (_: unknown, __: unknown, options: any) => {
    options.retryFeedback(control, page.el('p', '', 'Unable to read choices.'), () => {
      requests++;
      return new Promise<boolean>((finish, fail) => { resolve = finish; reject = fail; });
    });
    return { id: 'needs-you', group: page.el('div'), alerts: [holder] };
  } } });
  const { vc } = shellContext();
  Object.assign(vc, { inbox: { model: EMPTY_INBOX }, handoff: (x: any) => handoffs.push(x), currentContext: () => true, setUi() {},
    announce: (text: (locale: string) => string) => announcements.push(text('en')) });
  const paint = () => { h.paint(vc); control.focus(); };
  paint(); control.click(); paint(); control.click();
  assert.equal(control.getAttribute('aria-busy'), 'true');
  assert.equal(control.getAttribute('aria-disabled'), 'true');
  assert.equal(requests, 1);
  resolve(false); await Promise.resolve();
  assert.equal(handoffs[0].current(), false);
  assert.deepEqual(announcements, ['Retry failed. Unable to read choices.']);
  paint(); control.click();
  h.hooks.retire('reset'); paint();
  assert.equal(handoffs[1].current(), true, 'a same-reading reset keeps the pending retry handoff');
  resolve(true); await Promise.resolve();
  const root = h.page.el('main'), entry = h.page.el('button');
  entry.dataset.testid = 'needs-you-toggle'; root.append(entry);
  assert.equal(handoffs[1].heading(root), entry);
  assert.equal(announcements[1], 'Choices on this device are available again');
  control.click();
  vc.identity = 'another store'; paint();
  resolve(true); await Promise.resolve();
  assert.equal(handoffs[2].current(), false);
  assert.equal(announcements.length, 2);
  control.click();
  reject(new Error('Synthetic read rejection')); await Promise.resolve();
  paint(); control.click();
  assert.equal(requests, 5, 'a rejected read does not leave Retry stuck busy');
  resolve(false); await Promise.resolve();
});

test('rail: a cache reset in the same reading does not retire a pending inbox Hide', () => {
  const sheet = { id: 'needs-you', generation: 1 };
  let compact!: CompactInbox;
  let hideCurrent!: () => boolean;
  const h = surfaceHarness('panel', { state: { railInbox: (_: unknown, __: unknown, options: any) => {
    compact = options.state;
    hideCurrent = options.hideFeedback.current;
    return null;
  } } });
  const { vc } = shellContext();
  Object.assign(vc, { inbox: { model: EMPTY_INBOX }, currentContext: () => true, setUi() {} });
  const paint = () => h.paint(vc);
  paint();
  const current = hideCurrent;
  const pending = { key: 'fixture-item', sheet, failed: false };
  compact.hideAttempt = pending;
  h.hooks.retire('reset'); paint();
  assert.equal(current(), true, 'the completion is still owned by the same reading');
  assert.equal(compact.hideAttempt, pending, 'the pending action survives for the in-sheet outcome');
  h.hooks.retire('hidden');
  assert.equal(current(), false, 'hiding the guest still retires the old completion');
  assert.equal(compact.hideAttempt, null);
});

test('leaving History cancels a delayed current-task reveal before it can read or navigate', () => {
  const h = surfaceHarness('page');
  const plan = parsePlansPage(JSON.stringify(plansPage([summary('P-history', [])]))).data[0]!;
  h.internals.pendingTask = { key: plan.key, item: 'I1', title: 'Fixture task', stage: 'detail', origin: 'history' };
  h.internals.currentTask(h.root, viewContext({
    ui: { search: null, filters: scope.NO_FILTERS, selected: plan.key, tab: 'progress' }, env: { boundSource: plan.sourceId }, read: { plans: [plan] },
    detail() { throw Error('A closed History panel must not resume its task reveal'); },
    setUi() { throw Error('A closed History panel must not navigate'); },
  }));
  assert.equal(h.internals.pendingTask, null);
});
test('opening a replacement panel cancels pending search and list reveals', () => {
  const h = surfaceHarness('page');
  for (const stage of ['search', 'reveal']) {
    h.openPanel('setup');
    h.internals.pendingTask = { key: 'fixture-plan', item: 'I1', title: 'Fixture task', stage, origin: 'search' };
    h.internals.currentTask(h.root, shellContext().vc);
    assert.equal(h.internals.pendingTask, null);
  }
});

for (const surface of ['panel', 'status', 'page'] as const) test(`QA-R ${surface}: current source render has no update notice in pending, setup and failed views`, () => {
  const h = surfaceHarness(surface);
  for (const locale of ['en', 'ru']) for (const state of ['pending', 'unconfigured', 'failed']) {
    const vc = emptyContext(surface, { env: { locale }, health: state === 'pending' ? null : { ready: false }, failure: state === 'failed' ? { kind: 'unavailable' } : null });
    // A stale old availability cannot supply presentation authority to a new entry.
    Object.defineProperty(vc, 'officialMain', { get() { throw Error('Retired metadata consumed'); } });
    const root = h.paint(vc);
    assert.equal(root.querySelector('[data-testid*="extension-update"]'), null);
    assert.doesNotMatch(root.textContent, /Official main|официальной main/);
  }
});

for (const surface of ['panel', 'status', 'page'] as const) test(`${surface}: actual empty render follows language without changing state`, () => {
  const h = surfaceHarness(surface), rendered = () => h.root.textContent;
  const vc = emptyContext(surface, { env: { locale: 'ru' }, health: { ready: false } }), { ui } = vc, before = JSON.stringify(ui);
  // Setup itself belongs to the shared setup renderer; this test covers entry-owned content.
  h.paint(vc);
  assert.match(rendered(), surface === 'page' ? /Текущие планы/ : surface === 'panel' ? /ещё не настроен/ : /Сессия не выбрана/);
  vc.env.locale = 'en';
  h.paint(vc);
  assert.match(rendered(), surface === 'page' ? /Current plans/ : surface === 'panel' ? /is not set up yet/ : /No session selected/);
  // On the rail setup comes before choosing a session.
  if (surface === 'panel') assert.doesNotMatch(rendered(), /No session selected/);
  assert.doesNotMatch(rendered(), /Сессия не выбрана|Текущие планы|ещё не настроен/);
  assert.equal(JSON.stringify(ui), before);
  assert.equal(vc.ui, ui);
});

// Setup not done: the rail and the board each say so and offer one Set up action that opens Setup.
// The shell's own opener is the Settings menu's: same frame key, and Setup's status is requested (a read).
for (const surface of ['panel', 'page'] as const) for (const [locale, words] of Object.entries({
  en: { title: 'Agent Progress is not set up yet', help: 'Connect it to OpenCode to start showing plans.', action: 'Set up' },
  ru: { title: 'Agent Progress ещё не настроен', help: 'Подключите его к OpenCode, чтобы видеть планы.', action: 'Настроить' },
  'zh-CN': { title: '尚未设置 Agent Progress', help: '连接 OpenCode 即可显示计划。', action: '开始设置' },
})) test(`${surface}/${locale}: setup not done offers one Set up action that opens Setup and requests its status`, () => {
  const h = surfaceHarness(surface);
  let statusReads = 0;
  const vc = emptyContext(surface, { env: { locale }, session: { id: 'A' }, health: { ready: false }, requestSetup: () => { statusReads++; } });
  const notices = h.paint(vc).hooks('setup-needed');
  assert.equal(notices.length, 1);
  assert.deepEqual(notices[0]!.querySelectorAll('h1, h2, h3, p').map(n => n.textContent), [words.title, words.help], 'says setup is needed, with help about setup (never the plan-picker help)');
  const actions = notices[0]!.querySelectorAll('button');
  assert.deepEqual(actions.map(n => n.textContent), [words.action]);
  assert.equal(h.internals.shell.activePanel, null, 'painting opens nothing');
  actions[0]!.click();
  assert.equal(h.internals.shell.activePanel, 'setup');
  assert.equal(statusReads, 1, 'Setup status is requested: a read, no setup mutation');
  // Setup open: it says the same itself, so the notice is not painted a second time.
  const open = h.paint(vc);
  assert.equal(open.hook('setup-needed'), null);
  assert.ok(open.hook('surface-panel-setup'));
});

test('panel: a pinned scope offers a localized Show current session that hands focus off before resetting', () => {
  const h = surfaceHarness('panel');
  const copy = { en: ['Progress for selected session: Session A', 'Show current session', 'Showing the current session'], ru: ['Прогресс выбранной сессии: Сессия A', 'Показать текущую сессию', 'Показана текущая сессия'] } as const;
  for (const locale of ['en', 'ru'] as const) for (const state of [null, 'checking', 'unavailable', 'invalid']) {
    const calls: string[] = []; let handoff: any = null;
    const vc = emptyContext('panel', { env: { locale }, session: state === 'invalid' ? null : { id: 'A' },
      progressAction: true, progressContext: state, progressReset: () => calls.push('reset'), handoff: (value: any) => { calls.push('handoff'); handoff = value; } });
    const line = h.paint(vc).hook('session-action-scope');
    assert.ok(line, `${locale}/${state}: labelled pinned-scope line`);
    assert.equal(h.root.descendants().some(n => n.textContent === copy[locale][0]), state !== 'invalid', `${locale}/${state}: honest scope label`);
    const reset = h.root.querySelector('[data-testid="session-action-reset"] button')!;
    assert.equal(reset.textContent, copy[locale][1], `${locale}/${state}: reset offered beside the label`);
    reset.click();
    assert.deepEqual(calls, ['handoff', 'reset'], 'hand-off is requested before the scope changes');
    assert.equal(handoff.notice(null, locale), copy[locale][2]);
    const root = h.page.el('main'), alert = h.page.el('div'), retry = h.page.el('button'), empty = h.page.el('div');
    alert.setAttribute('role', 'alert'); alert.append(retry); empty.dataset.testid = 'empty-state'; root.append(alert);
    assert.equal(handoff.heading(root), retry, 'a failed read lands on its Try again');
    root.append(empty);
    assert.equal(handoff.heading(root), empty, 'resulting state heading first');
  }
  h.paint(emptyContext('panel', { session: { id: 'B' }, progressAction: false }));
  assert.equal(h.root.querySelector('[data-testid^="session-action-"]'), null, 'ordinary opening has no pinned line or reset');
});

test('panel: a pin the host kept says how to leave it and never claims the current session', () => {
  const h = surfaceHarness('panel');
  const copy = { en: 'To follow the active chat, close and reopen this panel.', ru: 'Чтобы видеть текущий чат, закройте и снова откройте панель.', 'zh-CN': '要跟随当前聊天，请关闭并重新打开此面板。' };
  for (const locale of ['en', 'ru', 'zh-CN'] as const) {
    let handoff: any = null;
    const shared = { env: { locale }, session: { id: 'A' }, progressAction: true, progressContext: null };
    h.paint(emptyContext('panel', { ...shared, progressReset: () => {}, handoff: (value: any) => { handoff = value; } }));
    assert.equal(h.root.querySelector('[data-testid="session-action-held"]'), null, `${locale}: not before the host answered`);
    h.root.querySelector('[data-testid="session-action-reset"] button')!.click();
    h.paint(emptyContext('panel', { ...shared, progressHeld: true }));
    const held = h.root.querySelector('[data-testid="session-action-held"]')!;
    assert.equal(held.textContent, copy[locale]);
    assert.equal(h.root.querySelector('[data-testid="session-action-reset"]'), null, `${locale}: no button that changes nothing`);
    assert.equal(handoff.heading(h.root), held, `${locale}: focus lands on the way out`);
    assert.equal(handoff.notice(held, locale), '', `${locale}: nothing false is announced`);
  }
});

test('status fraction and accessible whole-plan summary rerender without chips', () => {
  const h = surfaceHarness('status');
  const projection = { summary: { total: 8, done: 3, remaining: 4, skipped: 1, working: 1, blocked: 1 }, reported: { working: 1, blocked: 1, skipped: 1, pending: 3 }, ready: 2, waiting: 1, detailUnavailable: true, readiness: { state: 'invalid' } };
  const said = (n: FakeElement) => `${n.textContent} ${n.hook('progress-bar')!.getAttribute('aria-label')}`;
  let line: FakeElement = h.internals.statusProgress(projection, 'in-progress', 'ru', '');
  assert.equal(line.hook('state-word')?.dataset.status, 'in-progress', 'the featured plan\'s word joins its fraction');
  assert.match(said(line), /выполнено, осталось: 4, пропущено: 1/);
  assert.match(said(line), /1 заблокировано/);
  assert.doesNotMatch(said(line), /готово к работе/);
  assert.equal(line.hook('state-chip'), null);
  line = h.internals.statusProgress(projection, 'in-progress', 'en', '');
  assert.match(said(line), /done, 4 remaining, 1 skipped/);
  assert.match(said(line), /1 blocked/);
  assert.doesNotMatch(said(line), /2 ready/);
  assert.doesNotMatch(said(line), /needs you/);
});

test('status quantities group Russian thousands but keep English and machine counts raw', () => {
  const h = surfaceHarness('status');
  const projection = { summary: { total: 3030, done: 1000, remaining: 1030, skipped: 1000, working: 1000, blocked: 1000 }, reported: null, ready: null, waiting: null };
  for (const [locale, done, total, remaining] of [['ru', '1\u00a0000', '3\u00a0030', '1\u00a0030'], ['en', '1000', '3030', '1030']] as const) {
    const line: FakeElement = h.internals.statusProgress(projection, 'done', locale, ''), counts = line.hook('counts')!, bar = line.hook('progress-bar')!.getAttribute('aria-label')!;
    assert.ok(counts.textContent.startsWith(`${done}/${total}`));
    assert.ok(counts.textContent.includes(locale === 'ru' ? `осталось: ${remaining}, пропущено: ${done}` : `${remaining} remaining, ${done} skipped`));
    assert.ok(bar.includes(`${done} ${locale === 'ru' ? 'в работе' : 'in progress'}`));
    assert.equal(counts.dataset.total, '3030');
    assert.equal(counts.dataset.done, '1000');
    assert.equal(counts.dataset.remaining, '1030');
    const copy = h.internals.messages[locale];
    for (const text of [copy.working(1000), copy.picker('Title1000', false, 1000), copy.more(1000), copy.moreAria(1000)]) assert.ok(text.includes(done));
    assert.ok(copy.picker('Title1000', false, 1000).includes('Title1000'));
  }
});

test('board finished folds translate without changing source-qualified grouping and fold state', () => {
  const h = surfaceHarness('page');
  const plans = parsePlansPage(JSON.stringify(plansPage([summary('done-plan', [], { title: 'User title unchanged', lifecycle: 'finished' })]))).data;
  const { vc } = shellContext();
  const { env } = vc;
  vc.read.plans = plans; env.locale = 'ru'; env.boundSource = null;
  h.internals.frame = vc;
  const key = scope.placeOf(plans[0], env.live, env.boundSource).projectKey;
  const board = { key: 'reading', finished: new Map([[key, true]]) };
  let list: FakeElement = h.internals.planList(plans, plans[0], env, () => {}, false, board, () => null);
  assert.match(list.textContent, /Завершённые · 1/);
  assert.match(list.textContent, /Загружено завершённых или отменённых планов: 1/);
  assert.match(list.textContent, /User title unchanged/);
  const toggle = list.hook('board-finished-toggle')!, fold = list.descendants().find(n => n.id === toggle.getAttribute('aria-controls'))!;
  assert.equal(toggle.dataset.project, key);
  assert.equal(fold.hidden, false);
  env.locale = 'en';
  list = h.internals.planList(plans, plans[0], env, () => {}, false, board, () => null);
  assert.match(list.textContent, /Finished · 1/);
  assert.equal(board.finished.get(key), true);
});

test('held search validation reasons translate at repaint, leaving the invalid query unchanged', () => {
  const problems: string[] = [];
  const h = surfaceHarness('page');
  const { boardBar } = h.internals;
  h.internals.boardBar = (hooks: any) => { problems.push(hooks.search.problem); return boardBar(hooks); };
  const problem = { kind: 'query', q: 'user\0query' };
  const ui = { filters: scope.NO_FILTERS, draft: { lifecycle: scope.ALL, status: scope.ALL, source: scope.ALL }, archived: false, search: null, problem };
  const vc = viewContext({ ui });
  h.internals.boardTop(vc, null, h.page.el('div'), null, true);
  vc.env.locale = 'ru';
  h.internals.boardTop(vc, null, h.page.el('div'), null, true);
  assert.match(problems[0], /unsupported character/);
  assert.match(problems[1], /неподдерживаемый символ/);
  assert.equal(ui.problem, problem);
  assert.equal(problem.q, 'user\0query');
});

test('search choice names use identity, not English or Russian unavailable suffixes', () => {
  const h = surfaceHarness('page');
  for (const locale of ['en', 'ru']) {
    const vc = { read: { plans: [] }, env: { locale, live: { ...live.EMPTY_LIVE, projects: [{ id: 'known', name: 'Project (not available here)' }] }, boundSource: null } };
    const f = { project: 'p:known', worktree: scope.ALL, session: scope.ALL };
    assert.equal(h.internals.labelsFor(vc, f).project, 'Project (not available here)');
    assert.equal(h.internals.labelsFor(vc, { ...f, project: 'missing' }, { project: 'Saved project' }).project, 'Saved project');
  }
});

test('submitted built-in location labels translate, while literal session titles survive disappearance', () => {
  const h = surfaceHarness('page');
  const plans = [{ ownerSessionId: 'foo', directory: '/example', sourceId: 'source-alpha' }];
  const vc = { read: { plans }, env: { locale: 'en', boundSource: 'source-alpha', live: { ...live.EMPTY_LIVE, projects: [{ id: 'alpha', name: 'Alpha', directory: '/example' }] } } };
  const f = { project: 'p:alpha', worktree: 'root:alpha', session: 'foo' };
  const labels = h.internals.labelsFor(vc, f);
  const c: any = { ...f, q: 'user query', source: scope.ALL, lifecycle: scope.ALL, status: scope.ALL, archived: false, labels };
  const key = criteriaKey(c);
  assert.equal(key, criteriaKey({ ...c, labels: {} }), 'presentation origins do not enter the query/location key');
  assert.equal(chipLabel('worktree', c), 'Worktree: Main checkout');
  assert.equal(chipLabel('session', c), 'Session: Session foo');
  assert.equal(chipLabel('worktree', c, 'ru'), 'Рабочее дерево: Основная рабочая копия');
  assert.equal(chipLabel('session', c, 'ru'), 'Сессия: Сессия foo');
  assert.equal(criteriaKey(c), key);
  for (const title of ['Session foo', 'Main checkout', 'Сессия foo']) {
    vc.env.live = { ...vc.env.live, sessions: new Map([['alpha', { state: 'ready', records: [{ id: 'foo', title, directory: '/example' }] }]]) } as any;
    const named = h.internals.labelsFor(vc, f);
    assert.equal(criteriaKey({ ...c, labels: named }), key);
    assert.equal(chipLabel('session', { ...c, labels: named }, 'ru'), `Сессия: ${title}`);
    vc.env.live = { ...vc.env.live, sessions: new Map() };
    assert.equal(chipLabel('session', { ...c, labels: h.internals.labelsFor(vc, f, named) }, 'ru'), `Сессия: ${title}`);
    vc.read.plans = [];
    const retained = h.internals.labelsFor(vc, f, named);
    assert.equal(chipLabel('session', { ...c, labels: retained }, 'ru'), `Сессия: ${title}`);
    vc.read.plans = plans;
  }
});

test('submitted child titles come from the retained loading options, not ready-only sessions', () => {
  const h = surfaceHarness('page');
  const plans = [{ ownerSessionId: 'parent', directory: '/example', sourceId: 'source-alpha' }];
  const f = { project: 'p:alpha', worktree: 'root:alpha', session: 'child' };
  for (const title of ['Release QA', 'Session foo', 'Main checkout']) {
    const snapshot = {
      ...live.EMPTY_LIVE,
      projects: [{ id: 'alpha', name: 'Alpha', directory: '/example' }],
      sessions: new Map([['alpha', { state: 'loading', reload: { complete: true }, records: [{ id: 'child', parentId: 'parent', title, directory: '/example', projectId: 'alpha' }] }]]),
    };
    const vc = { read: { plans }, env: { locale: 'en', boundSource: 'source-alpha', live: snapshot } };
    const labels = h.internals.labelsFor(vc, f);
    const c: any = { ...f, q: 'user query', source: scope.ALL, lifecycle: scope.ALL, status: scope.ALL, archived: false, labels };
    const key = criteriaKey(c);
    assert.equal(chipLabel('session', c), `Session: ${title}`);
    assert.equal(chipLabel('session', c, 'ru'), `Сессия: ${title}`);
    assert.notEqual(labels.sessionGenerated, true);
    vc.env.live = { ...snapshot, sessions: new Map() };
    vc.read.plans = [];
    const retained = h.internals.labelsFor(vc, f, labels);
    assert.equal(chipLabel('session', { ...c, labels: retained }, 'ru'), `Сессия: ${title}`);
    assert.equal(criteriaKey({ ...c, labels: retained }), key);
  }
});

test('unverified owners keep generated labels and cannot contribute live children', () => {
  const h = surfaceHarness('page');
  const plans = [{ ownerSessionId: 'parent', directory: '/example', sourceId: 'source-alpha' }];
  const snapshot: any = {
    ...live.EMPTY_LIVE,
    sessions: new Map([['alpha', { state: 'ready', records: [
      { id: 'parent', title: 'Private host title', directory: '/example', projectId: 'alpha' },
      { id: 'child', parentId: 'parent', title: 'Release QA', directory: '/example', projectId: 'alpha' },
    ] }]]),
  };
  for (const boundSource of [null, 'source-other']) {
    const f = { ...scope.NO_FILTERS, session: 'parent' };
    const vc = { read: { plans }, env: { locale: 'en', boundSource, live: snapshot } };
    const labels = h.internals.labelsFor(vc, f);
    assert.equal(chipLabel('session', { ...f, labels } as any, 'ru'), 'Сессия: Сессия parent');
    const options = scope.filterOptions(plans as any, snapshot, scope.NO_FILTERS, plans as any, boundSource);
    assert.deepEqual(options.sessions.map(o => o.id).sort(), [scope.ALL, 'parent']);
    assert.equal(h.internals.labelsFor(vc, scope.NO_FILTERS).session, undefined);
  }
});

test('choosing a result-only session never reuses the previous session title', () => {
  const h = surfaceHarness('page');
  const plans = [{ ownerSessionId: 'A', directory: '/example', sourceId: 'source-alpha' }];
  const snapshot: any = { ...live.EMPTY_LIVE, sessions: new Map([['alpha', { state: 'ready', records: [
    { id: 'A', title: 'Owner A', directory: '/example', projectId: 'alpha' },
  ] }]]) };
  const vc = { read: { plans }, env: { locale: 'en', boundSource: 'source-alpha', live: snapshot } };
  const before = { ...scope.NO_FILTERS, session: 'A' };
  const previous = h.internals.labelsFor(vc, before);
  const retained = JSON.stringify(previous);
  const result = { ownerSessionId: 'B', directory: '/example', sourceId: 'source-alpha' };
  const choices = scope.searchFilterOptions([...plans, result] as any, snapshot, before, previous, 'source-alpha', 'en');
  const selected = choices.sessions.find(o => o.id === 'B');
  assert.equal(selected?.label, 'Session B');
  const next = { ...before, session: 'B' };
  for (const option of [selected, undefined]) {
    const labels = h.internals.labelsFor(vc, next, previous, option);
    const criteria: any = { ...next, q: 'user query', source: scope.ALL, lifecycle: scope.ALL, status: scope.ALL, archived: false, labels };
    assert.equal(labels.sessionId, 'B');
    assert.equal(chipLabel('session', criteria, 'en'), 'Session: Session B');
    assert.equal(chipLabel('session', criteria, 'ru'), 'Сессия: Сессия B');
    assert.equal(criteriaKey(criteria), criteriaKey({ ...criteria, labels: {} }));
  }
  assert.equal(JSON.stringify(previous), retained);
});

test('the selected option retains its literal title only for the matching session identity', () => {
  const h = surfaceHarness('page');
  const vc = { read: { plans: [] }, env: { locale: 'ru', boundSource: 'source-alpha', live: live.EMPTY_LIVE } };
  const f = { ...scope.NO_FILTERS, session: 'B' };
  const previous = { sessionId: 'A', session: 'Owner A', sessionGenerated: false };
  const selected = { id: 'B', label: 'Owner B <literal>', sessionGenerated: false };
  const labels = h.internals.labelsFor(vc, f, previous, selected);
  assert.equal(chipLabel('session', { ...f, labels } as any, 'ru'), 'Сессия: Owner B <literal>');
  const kept = h.internals.labelsFor(vc, f, labels);
  assert.equal(chipLabel('session', { ...f, labels: kept } as any, 'ru'), 'Сессия: Owner B <literal>');
  const changed = h.internals.labelsFor(vc, { ...f, session: 'C' }, labels);
  assert.equal(chipLabel('session', { ...f, session: 'C', labels: changed } as any, 'ru'), 'Сессия: Сессия C');
  assert.equal(h.internals.labelsFor(vc, scope.NO_FILTERS, labels).session, undefined);
});
