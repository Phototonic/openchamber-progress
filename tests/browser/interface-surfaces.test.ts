import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { childPlanProgressModules } from './child-plan-progress-modules.ts';
import { resolveLanguage } from '../../ui/shared/i18n.ts';
import * as model from '../../ui/shared/model.ts';
import * as scope from '../../ui/shared/scope.ts';
import * as planSelection from '../../ui/shared/plan-selection.ts';
import * as live from '../../ui/shared/live.ts';
import * as inbox from '../../ui/shared/inbox.ts';
import * as defaultView from '../../ui/shared/default-view.ts';
import * as cleanup from '../../ui/shared/cleanup.ts';
import { formatCount, plural } from '../../ui/shared/format.ts';
import { queryProblem } from '../../ui/shared/search.ts';
import { parsePlansPage } from '../../ui/shared/adapter.ts';
import { chipLabel } from '../../ui/shared/search-view.ts';
import { criteriaKey } from '../../ui/shared/search.ts';
import { plansPage, summary } from './fixtures.ts';
import { CompactInbox } from '../../ui/shared/inbox-view.ts';
import * as quiet from '../../ui/shared/quiet-plans.ts';

function surfaceHarness(surface: string, overrides: Record<string, object> = {}) {
  let spec: any;
  const nodes: any[] = [];
  const shells: any[] = [], maps: any[] = [], lists: any[] = [];
  const frameWindow = { innerWidth: 390, addEventListener() {} };
  const document = { activeElement: undefined as unknown, body: {}, addEventListener() {}, getElementById: () => null, querySelector: () => null };
  const el = (_tag: string, _class = '', text = ''): any => ({ text, dataset: {}, classList: { add() {} }, childNodes: [], append(...children: any[]) { this.childNodes.push(...children); nodes.push(...children); }, after(...children: any[]) { nodes.push(...children); }, setAttribute() {}, addEventListener() {}, querySelector: () => null, querySelectorAll: () => [] });
  const components = { el, allDone: () => {}, ProgressShell: class {
      activePanel: string | null = null; selected: string | null = null; key = 'frame-key'; opened: unknown[][] = [];
      panelOpener(_vc: any, kind: string, openPanel?: (kind: string) => void) { const key = this.key; return () => { this.opened.push([kind, key]); this.activePanel = kind; openPanel?.(kind); }; }
      constructor() { shells.push(this); }
      reconcile(_vc: any, plan: any) { const selected = plan?.key ?? null; if (selected !== this.selected) { this.selected = selected; this.activePanel = null; } }
      settingsButton() { return el('button'); }
      switchView() { return el('div'); }
      documentBack() { return () => {}; }
      paint(_root: any, vc: any, plan: any) { this.reconcile(vc, plan); return !!this.activePanel; }
      reset() { this.selected = null; this.activePanel = null; }
    },
    narrowSurface: () => frameWindow.innerWidth < 320,
    planPicker: (options: any) => { const node = el('div'); node.dataset.testid = 'plan-selector'; node.options = options; nodes.push(node); return node; },
    planDetail: (...args: any[]) => { lists.push(args); return el('article'); }, documentView: () => el('div'), documentBlock: () => el('div'), surfaceViewSwitch: () => el('div'), listFilterFor: () => undefined,
    quietAge: () => null, quietCheck: () => el('label'), quietNotice: () => null,
    planStatusWord: (status: string) => ({ text: `<${status}>`, dataset: { testid: 'state-word', status } }), statusSeparator: () => ({ text: ', ' }),
    testid: (node: any, id: string) => { node.dataset ??= {}; node.dataset.testid = id; return node; },
    emptyBlock: (id: string, title: string, text: string, _compact?: boolean, action?: { label: string; onClick: () => void }) => ({ text: `${title} ${text}`, dataset: { testid: id }, action, querySelector: () => null }), languageBlock: () => ({ text: '' }),
    button: (_p: any, id: string, text: string, click?: () => void) => nodes.push({ text, dataset: { testid: id }, click }), recoveredHeading: (root: any) => root.recovered ?? null, detailsBlock: () => ({ text: '' }), failureFacts: () => [],
    failureBlock: () => ({ text: 'Read failed' }), retryRead: () => () => {}, recoveredNotice: () => () => 'Progress loaded again', deviceRecoveredNotice: () => () => 'Choices on this device are available again', loadingBlock: () => ({ text: 'Loading' }) };
  const noopController = class { beginPaint() {} claim() { return {}; } };
  const js = ts.transpileModule(readFileSync(new URL(`../../ui/${surface}/main.ts`, import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const exports: any = {};
  const exposed = surface === 'status' ? 'statusProgress, messages' : surface === 'page' ? 'planList, labelsFor, boardTop, currentTask, surface, footer' : 'picker, railFooter';
  const historyIntent = surface === 'page' ? `exports.historyIntent = (key,stage='detail') => { pendingTask = { key, item:'I1', title:'Fixture task', stage, origin:stage==='detail'?'history':'search' }; }; exports.surfacePanel = kind => { shell.activePanel = kind; }; exports.pendingIntent = () => pendingTask; exports.boardContext = vc => { frame = vc; };` : '';
  runInNewContext(`${js}\nObject.assign(exports, { ${exposed} });\n${historyIntent}`, { exports, queueMicrotask, document, window: frameWindow, require: (path: string) => {
    if (overrides[path]) return overrides[path];
    if (childPlanProgressModules[path]) return childPlanProgressModules[path];
    // Every real context has the frame's overlay owner; these contexts open none.
    if (path.endsWith('/app.ts')) return { startView: (value: any) => { spec = { ...value, paint: (root: any, vc: any) => { vc.overlay ??= { reading: null, current: () => null, close: () => false }; return value.paint(root, vc); } }; } };
    if (path.endsWith('/i18n.ts')) return { resolveLanguage };
    if (path.endsWith('/model.ts')) return model;
    if (path.endsWith('/history-map-reading.ts')) return { restoreHistoryMapFocus() {}, historyMapReading: () => ({ historyNotice: () => null, map() {}, cancel() {} }) };
    if (path.endsWith('/task-history-reading.ts')) return { taskHistoryReading: () => ({ taskPicker: () => null }) };
    if (path.endsWith('/scope.ts')) return scope;
    if (path.endsWith('/plan-selection.ts')) return planSelection;
    if (path.endsWith('/quiet-plans.ts')) return quiet;
    if (path.endsWith('/live.ts')) return live;
    if (path.endsWith('/inbox.ts')) return inbox;
    if (path.endsWith('/format.ts')) return { formatCount, plural };
    if (path.endsWith('/primitives.ts')) return { segmentedBar: (_s: any, label: string) => ({ text: label }), stateChip: ({ count, label }: any) => count ? { text: `${count} ${label}` } : null, warningLine: (text: string) => ({ text }), icon: () => ({ text: '' }) };
    if (path === '@openchamber/sdk/ui') return { mountList(_holder: any, options: any) { nodes.push(...options.items.map((item: any) => ({ text: item.title }))); } };
    if (path.endsWith('/components.ts')) return components;
    if (path.endsWith('/dependency-map-view.ts')) return { createMapFrame: () => ({ sync(...args: any[]) { maps.push(args); }, paint() { nodes.push({ dataset: { testid: 'painted-map' } }); }, listTargets() {}, retire() {} }) };
    if (path.endsWith('/default-view.ts')) return defaultView;
    if (path.endsWith('/cleanup.ts')) return cleanup;
    if (path.endsWith('/refresh.ts')) return { RecentMemory: class {} };
    if (path.endsWith('/search.ts')) return { SearchController: noopController };
    if (path.endsWith('/search-view.ts')) return { NO_DRAFT: {}, boardBar: () => el('div'), unavailableNote: () => el('div') };
    if (path.endsWith('/capture-comparison.ts')) return { CaptureController: noopController };
    if (path.endsWith('/reporting-health.ts')) return { ReportingHealth: class extends noopController { retire() {} } };
    if (path.endsWith('/reporting-health-view.ts')) return { reportingHealthBlock: () => ({ text: '' }) };
    if (path.endsWith('/cleanup-view.ts')) return { cleanupNotice: () => null, cleanupBlock: () => el('div') };
    if (path.endsWith('/setup.ts')) return { setupBlock: () => ({ text: '' }), reloadNote: () => null };
    if (path.endsWith('/census-view.ts')) return { runClaim: () => null, subagentsBlock: () => null, subagentLine: () => null, railSubagents: () => null };
    if (path.endsWith('/subagents.ts')) return { rosterFor: () => null };
    if (path.endsWith('/census.ts')) return { censusFor: () => null, planFacts: () => null };
    if (path.endsWith('/inbox-view.ts')) return { CompactInbox, hiddenInboxAction: () => [], railInbox: () => null, inboxSection: (inbox: unknown, _env: unknown, options: unknown) => ({ dataset: { testid: 'needs-you-inbox' }, inbox, options }) };
    return {};
  } });
  return { spec, nodes, exports, shells, maps, lists, document, window: frameWindow, rendered: () => nodes.map(n => n?.text ?? '').join(' ') };
}

function shellContext() {
  const items = [{ id: 'A', title: 'First', kind: 'task' as const, status: 'done' as const }, { id: 'B', title: 'Second', kind: 'task' as const, status: 'pending' as const, dependencies: ['A'] }];
  const plan = parsePlansPage(JSON.stringify(plansPage([summary('P-shell', items)]))).data[0]!;
  const vc: any = {
    ctx: { connection: { account: 'fixture' } }, identity: 'fixture', session: { id: plan.ownerSessionId },
    ui: { filters: scope.NO_FILTERS, selected: plan.key, tab: 'progress', presentation: 'list', archived: false, search: null },
    read: { plans: [plan], binding: { verified: true }, captureEnabled: true }, health: { ready: true, planGraph: 1 },
    cleanup: { pending: false }, quiet: { hide: true }, live: live.EMPTY_LIVE, env: { locale: 'en', now: 0, live: live.EMPTY_LIVE, boundSource: plan.sourceId, unverifiedSources: new Set() },
    detailResult: () => ({ current: () => true, result: { ok: true, plan, detail: { items } } }),
    detail: () => null, detailPlan: () => null, summary: () => null, returnSummary: () => null, document: () => null,
    overlay: { reading: null, current: () => null, close: () => false },
  };
  return { vc, plan };
}

test('board bar without a selected plan keeps the held source-wide inbox reachable', () => {
  const h = surfaceHarness('page'), { vc } = shellContext();
  vc.read.plans = []; vc.ui.selected = null; vc.ui.archived = true;
  vc.inbox = { marker: 'source-wide' };
  h.exports.boardTop(vc, null, {}, null, false);
  const inbox = h.nodes.find(n => n?.dataset?.testid === 'needs-you-inbox');
  assert.equal(inbox?.inbox, vc.inbox);
  assert.equal(inbox?.options.keys.size, 0, 'no This plan scope without a selection');
  assert.ok(inbox?.options.triggerMount, 'the library bar owns the only opener');
});

for (const surface of ['panel', 'page']) test(`${surface}: a settled automatic Map survives resizing below 320px`, () => {
  const h = surfaceHarness(surface), { vc } = shellContext();
  Object.assign(vc.ui, h.spec.prepareUi(vc));
  assert.equal(surface === 'page' ? vc.ui.tab : vc.ui.presentation, 'map');
  h.window.innerWidth = 280;
  Object.assign(vc.ui, h.spec.prepareUi(vc));
  assert.equal(surface === 'page' ? vc.ui.tab : vc.ui.presentation, 'map');
  const fresh = surfaceHarness(surface);
  fresh.window.innerWidth = 280;
  vc.ui.tab = 'progress'; vc.ui.presentation = 'list';
  Object.assign(vc.ui, fresh.spec.prepareUi(vc));
  assert.equal(surface === 'page' ? vc.ui.tab : vc.ui.presentation, surface === 'page' ? 'progress' : 'list', 'a new narrow reading still starts on List');
});

test('board search never offers the browse-only plan picker', () => {
  const h = surfaceHarness('page', { '../shared/search.ts': { SearchController: class { key = 'run'; view() { return { run: 1 }; } selectedTurn() { return null; } } } });
  const { vc, plan } = shellContext();
  vc.read.plans.push({ ...plan, id: 'another', key: `${plan.sourceId}/another` });
  vc.health.planTaskSearch = 1;
  vc.ui.search = { key: 'run', owner: JSON.stringify(['fixture', 'fixture']) };
  h.exports.surface({ append() {} }, vc, plan);
  assert.equal(h.nodes.some(n => n?.dataset?.testid === 'plan-selector'), false);
});

test('rail reconciles a previous plan panel before choosing the cached plan Map mount', () => {
  const h = surfaceHarness('panel'), { vc, plan } = shellContext();
  h.shells[0].selected = `${plan.sourceId}/previous`;
  h.shells[0].activePanel = 'document';
  vc.ui.presentation = 'map';
  h.spec.paint({ dataset: {}, prepend: (...nodes: any[]) => h.nodes.push(...nodes), append: (...nodes: any[]) => h.nodes.push(...nodes) }, vc);
  assert.equal(h.maps.at(-1)[3], true, 'selected Map is active for the new plan on its first paint');
  assert.equal(h.nodes.some(n => n?.dataset?.testid === 'painted-map'), true);
  assert.equal(h.lists.length, 0, 'must not render List under a pressed Map switch');
});

test('rail: the footer bar ends every plan view after the reading, and a surface panel paints none', async () => {
  let alerts: unknown[] = [];
  const alert = (id: string) => ({ dataset: { testid: `${id}-alert` } });
  const part = (id: string) => ({ id, group: { text: id, dataset: { testid: `${id}-group` }, querySelector: () => ({ dataset: { testid: `${id}-entry` } }) }, alerts: alerts.filter((a: any) => a.dataset.testid === `${id}-alert`) });
  const overrides = {
    '../shared/census-view.ts': { runClaim: () => null, railSubagents: () => part('subagents') },
    '../shared/inbox-view.ts': { CompactInbox, revealInboxTask() {}, railInbox: () => part('needs-you') },
    '../shared/revision-history-reading.ts': { revisionHistory: () => ({ text: 'History', dataset: {} }) },
  };
  const paint = (presentation: string, panel: string | null = null, close = () => false) => {
    const h = surfaceHarness('panel', overrides), { vc, plan } = shellContext();
    vc.ui.presentation = presentation; vc.inbox = { model: {} };
    vc.history = () => null; vc.requestHistory = () => {}; vc.runs = () => null; vc.live = live.EMPTY_LIVE;
    vc.overlay = { reading: 'reading', current: () => (panel ? { id: 'subagents', kind: 'sheet' } : null), close };
    if (panel) { h.shells[0].selected = plan.key; h.shells[0].activePanel = panel; }
    const appended: any[] = [];
    h.spec.paint({ dataset: {}, prepend() {}, append: (...nodes: any[]) => { appended.push(...nodes); h.nodes.push(...nodes); }, querySelector: () => null }, vc);
    return appended;
  };
  for (const presentation of ['list', 'map', 'document', 'history']) {
    const appended = paint(presentation);
    const bar = appended.at(-1);
    assert.equal(bar?.dataset?.testid, 'rail-footer', `${presentation}: the bar is the last node the rail paints`);
    assert.equal(appended.filter(n => n?.dataset?.testid === 'rail-footer').length, 1);
    const groups = bar.childNodes.at(-1).childNodes.map((n: any) => n.dataset.testid);
    assert.deepEqual(groups, ['subagents-group', 'needs-you-group'], 'sub-agents first, then Needs you');
  }
  // Failed and stale lines with their retries sit at the bar, above the entries, in part order.
  alerts = [alert('needs-you'), alert('subagents')];
  const withAlerts = paint('list').at(-1);
  const box = withAlerts.childNodes[0];
  assert.equal(box.dataset.testid, 'rail-footer-alerts', 'the alerts lead the bar');
  assert.deepEqual(box.childNodes.map((n: any) => n.dataset.testid), ['subagents-alert', 'needs-you-alert']);
  assert.deepEqual(withAlerts.childNodes.at(-1).childNodes.map((n: any) => n.dataset.testid), ['subagents-group', 'needs-you-group']);
  alerts = [];
  for (const panel of ['sessions', 'setup', 'troubleshooting']) {
    let closed = 0;
    const appended = paint('list', panel, () => { closed++; return true; });
    assert.equal(appended.some(n => n?.dataset?.testid === 'rail-footer'), false, `${panel}: no bar under a surface panel`);
    await Promise.resolve();
    assert.equal(closed, 1, `${panel}: an open sheet whose entry is gone closes`);
  }
});

test('rail: an open sheet closes on the no-read and action-context paints, which have no footer bar', async () => {
  for (const state of ['no-read', 'action-context'] as const) {
    const h = surfaceHarness('panel'), { vc } = shellContext();
    let closed = 0;
    vc.overlay = { reading: 'reading', current: () => ({ id: 'needs-you', kind: 'sheet' }), close: () => { closed++; return true; } };
    vc.failure = null; vc.retry = () => {}; vc.handoff = () => {};
    if (state === 'no-read') vc.read = null;
    else { vc.progressContext = 'invalid'; vc.progressAction = false; }
    const appended: any[] = [];
    h.spec.paint({ dataset: {}, prepend() {}, append: (...nodes: any[]) => { appended.push(...nodes); h.nodes.push(...nodes); }, querySelector: () => null }, vc);
    assert.equal(appended.some(n => n?.dataset?.testid === 'rail-footer'), false, `${state}: no bar`);
    await Promise.resolve();
    assert.equal(closed, 1, `${state}: the open sheet closes after the paint`);
  }
});

test('rail: an open sheet stays while its entry only waits for a first read, and closes when the entry is gone', async () => {
  const h = surfaceHarness('panel');
  for (const [pending, expected] of [[['subagents'], 0], [[], 1]] as const) {
    let closed = 0;
    const vc: any = { overlay: { reading: 'reading', current: () => ({ id: 'subagents', kind: 'sheet' }), close: () => { closed++; return true; } }, handoff() {} };
    // Needs you is painted, the sub-agent part is not (a new run visit has not read yet, or nothing to show).
    const needsYou = { id: 'needs-you', group: { dataset: {}, querySelector: () => ({ dataset: { testid: 'needs-you-toggle' } }) }, alerts: [] };
    h.exports.railFooter(vc, [needsYou], pending);
    await Promise.resolve();
    assert.equal(closed, expected, pending.length ? 'a pending sub-agent sheet stays open' : 'a sheet whose entry is gone closes');
  }
});

test('rail: explicit retries suppress duplicate activation and cancel failed or retired recovery handoffs', async () => {
  let resolve!: (ok: boolean) => void;
  let reject!: (error: Error) => void;
  let requests = 0;
  const handoffs: any[] = [], announcements: string[] = [], attrs = new Map<string, string>();
  const control = {
    click: () => {},
    closest: () => ({ dataset: { testid: 'needs-you-device-retry' }, after() {} }),
    addEventListener: (_: string, click: () => void) => { control.click = click; },
    setAttribute: (key: string, value: string) => attrs.set(key, value),
  };
  const h = surfaceHarness('panel', { '../shared/inbox-view.ts': { CompactInbox, railInbox: (_: unknown, __: unknown, options: any) => {
    options.retryFeedback(control, { textContent: 'Unable to read choices.' }, () => {
      requests++;
      return new Promise<boolean>((finish, fail) => { resolve = finish; reject = fail; });
    });
    return null;
  } } });
  const { vc } = shellContext();
  Object.assign(vc, { inbox: {}, handoff: (x: any) => handoffs.push(x), currentContext: () => true, setUi() {},
    announce: (text: (locale: string) => string) => announcements.push(text('en')) });
  h.document.activeElement = control;
  const paint = () => h.spec.paint({ dataset: {}, prepend() {}, append() {} }, vc);
  paint(); control.click(); paint(); control.click();
  assert.equal(attrs.get('aria-busy'), 'true');
  assert.equal(attrs.get('aria-disabled'), 'true');
  assert.equal(requests, 1);
  resolve(false); await Promise.resolve();
  assert.equal(handoffs[0].current(), false);
  assert.deepEqual(announcements, ['Retry failed. Unable to read choices.']);
  paint(); control.click();
  h.spec.retire('reset'); paint();
  assert.equal(handoffs[1].current(), true, 'a same-reading reset keeps the pending retry handoff');
  resolve(true); await Promise.resolve();
  const root = { querySelector: (s: string) => (s === '[data-testid="needs-you-toggle"]' ? 'entry' : null) };
  assert.equal(handoffs[1].heading(root), 'entry');
  assert.equal(announcements[1], 'Choices on this device are available again');
  control.click();
  vc.overlay.reading = 'other reading'; paint();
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
  const h = surfaceHarness('panel', { '../shared/inbox-view.ts': { CompactInbox, railInbox: (_: unknown, __: unknown, options: any) => {
    compact = options.state;
    hideCurrent = options.hideFeedback.current;
    return null;
  } } });
  const { vc } = shellContext();
  Object.assign(vc, { inbox: {}, currentContext: () => true, setUi() {} });
  const paint = () => h.spec.paint({ dataset: {}, prepend() {}, append() {} }, vc);
  paint();
  const current = hideCurrent;
  const pending = { key: 'fixture-item', sheet, failed: false };
  compact.hideAttempt = pending;
  h.spec.retire('reset'); paint();
  assert.equal(current(), true, 'the completion is still owned by the same reading');
  assert.equal(compact.hideAttempt, pending, 'the pending action survives for the in-sheet outcome');
  h.spec.retire('hidden');
  assert.equal(current(), false, 'hiding the guest still retires the old completion');
  assert.equal(compact.hideAttempt, null);
});

test('leaving History cancels a delayed current-task reveal before it can read or navigate', () => {
  const h = surfaceHarness('page');
  const plan = parsePlansPage(JSON.stringify(plansPage([summary('P-history', [])]))).data[0]!;
  h.exports.historyIntent(plan.key);
  h.exports.currentTask({}, {
    ui: { search: null, filters: scope.NO_FILTERS, selected: plan.key, tab: 'progress' },
    env: { live: live.EMPTY_LIVE, boundSource: plan.sourceId }, read: { plans: [plan] },
    detail() { throw Error('A closed History panel must not resume its task reveal'); },
    setUi() { throw Error('A closed History panel must not navigate'); },
  });
  assert.equal(h.exports.pendingIntent(), null);
});
test('opening a replacement panel cancels pending search and list reveals', () => {
  const h = surfaceHarness('page');
  for (const stage of ['search', 'reveal']) {
    h.exports.historyIntent('fixture-plan', stage);
    h.exports.surfacePanel('document');
    h.exports.currentTask({}, {});
    assert.equal(h.exports.pendingIntent(), null);
  }
});

for (const surface of ['panel', 'status', 'page']) test(`QA-R ${surface}: current source render has no update notice in pending, setup and failed views`, () => {
  const h = surfaceHarness(surface);
  for (const locale of ['en', 'ru']) for (const state of ['pending', 'unconfigured', 'failed']) {
    h.nodes.length = 0;
    const vc = { ui: { presentation: 'list', tab: 'progress', archived: false, filters: {}, search: null },
      env: { locale }, quiet: { hide: true }, language: {}, session: null, health: state === 'pending' ? null : { ready: false },
      failure: state === 'failed' ? { kind: 'unavailable' } : null, setup: {}, ctx: {}, identity: 'test', sessionSubscriptions: 0 };
    // A stale old availability cannot supply presentation authority to a new entry.
    Object.defineProperty(vc, 'officialMain', { get() { throw Error('Retired metadata consumed'); } });
    h.spec.paint({ prepend: (...children: any[]) => h.nodes.push(...children), append: (...children: any[]) => h.nodes.push(...children) }, vc);
    assert.ok(!h.nodes.some(n => /extension-update/.test(n?.dataset?.testid ?? '')));
    assert.doesNotMatch(h.rendered(), /Official main|официальной main/);
  }
});

for (const surface of ['panel', 'status', 'page']) test(`${surface}: actual empty render follows language without changing state`, () => {
  const { spec, nodes, rendered } = surfaceHarness(surface);
  const ui = { presentation: 'list', tab: 'progress', archived: false, filters: {}, search: null };
  const vc = { ui, env: { locale: 'ru' }, quiet: { hide: true }, language: {}, session: null, health: { ready: false }, setup: {}, ctx: {}, identity: 'test', sessionSubscriptions: 0 };
  // Setup itself belongs to the shared setup renderer; this test covers entry-owned content.
  spec.paint({ prepend: (...children: any[]) => nodes.push(...children), append: (...children: any[]) => nodes.push(...children) }, vc);
  assert.match(rendered(), surface === 'page' ? /Текущие планы/ : /Сессия не выбрана/);
  nodes.length = 0;
  vc.env.locale = 'en';
  spec.paint({ prepend: (...children: any[]) => nodes.push(...children), append: (...children: any[]) => nodes.push(...children) }, vc);
  assert.match(rendered(), surface === 'page' ? /Current plans/ : /No session selected/);
  assert.doesNotMatch(rendered(), /Сессия не выбрана|Текущие планы/);
  assert.equal(vc.ui, ui);
});

// Setup not done: the rail and the board each say so and offer one Set up action that opens Setup.
// The shell's own opener is the Settings menu's: same frame key, and Setup's status is requested (a read).
for (const surface of ['panel', 'page']) for (const [locale, words] of Object.entries({
  en: { title: 'Agent Progress is not set up yet', help: 'Connect it to OpenCode to start showing plans.', action: 'Set up' },
  ru: { title: 'Agent Progress ещё не настроен', help: 'Подключите его к OpenCode, чтобы видеть планы.', action: 'Настроить' },
  'zh-CN': { title: '尚未设置 Agent Progress', help: '连接 OpenCode 即可显示计划。', action: '开始设置' },
})) test(`${surface}/${locale}: setup not done offers one Set up action that opens Setup and requests its status`, () => {
  const h = surfaceHarness(surface);
  let statusReads = 0;
  const vc: any = { ui: { presentation: 'list', tab: 'progress', archived: false, filters: {}, search: null }, env: { locale }, quiet: { hide: true }, language: {}, session: { id: 'A' },
    health: { ready: false }, read: null, failure: null, setup: {}, ctx: {}, identity: 'test', sessionSubscriptions: 0, requestSetup: () => { statusReads++; } };
  const root = { prepend: (...children: any[]) => h.nodes.push(...children), append: (...children: any[]) => h.nodes.push(...children) };
  h.spec.paint(root, vc);
  const notices = h.nodes.filter(n => n?.dataset?.testid === 'setup-needed');
  assert.equal(notices.length, 1);
  assert.equal(notices[0].text, `${words.title} ${words.help}`, 'says setup is needed, with help about setup (never the plan-picker help)');
  assert.equal(notices[0].action?.label, words.action);
  assert.deepEqual(h.shells[0].opened, [], 'painting opens nothing');
  notices[0].action.onClick();
  assert.deepEqual(h.shells[0].opened, [['setup', 'frame-key']]);
  assert.equal(statusReads, 1, 'Setup status is requested: a read, no setup mutation');
  // Setup open: the notice stays, without a button that would do nothing.
  h.nodes.length = 0;
  h.spec.paint(root, vc);
  assert.equal(h.nodes.find(n => n?.dataset?.testid === 'setup-needed').action, undefined);
});

test('panel: a pinned scope offers a localized Show current session that hands focus off before resetting', () => {
  const h = surfaceHarness('panel');
  const copy = { en: ['Progress for selected session: Session A', 'Show current session', 'Showing the current session'], ru: ['Прогресс выбранной сессии: Сессия A', 'Показать текущую сессию', 'Показана текущая сессия'] } as const;
  for (const locale of ['en', 'ru'] as const) for (const state of [null, 'checking', 'unavailable', 'invalid']) {
    h.nodes.length = 0;
    const calls: string[] = []; let handoff: any = null;
    const vc = { ui: { presentation: 'list', selected: null }, env: { locale }, language: {}, session: state === 'invalid' ? null : { id: 'A' }, live: live.EMPTY_LIVE,
      progressAction: true, progressContext: state, progressReset: () => calls.push('reset'), handoff: (value: any) => { calls.push('handoff'); handoff = value; },
      read: null, failure: null, health: null, setup: {}, ctx: {}, identity: 'test', sessionSubscriptions: 0 };
    h.spec.paint({ prepend: (...children: any[]) => h.nodes.push(...children), append: (...children: any[]) => h.nodes.push(...children) }, vc);
    const line = h.nodes.find(n => n?.dataset?.testid === 'session-action-scope');
    assert.ok(line, `${locale}/${state}: labelled pinned-scope line`);
    assert.equal(h.nodes.some(n => n?.text === copy[locale][0]), state !== 'invalid', `${locale}/${state}: honest scope label`);
    const reset = h.nodes.find(n => n?.dataset?.testid === 'session-action-reset');
    assert.equal(reset?.text, copy[locale][1], `${locale}/${state}: reset offered beside the label`);
    reset.click();
    assert.deepEqual(calls, ['handoff', 'reset'], 'hand-off is requested before the scope changes');
    assert.equal(handoff.notice(null, locale), copy[locale][2]);
    const heading = { testid: 'empty-state' }, retry = { testid: 'retry' };
    assert.equal(handoff.heading({ recovered: heading, querySelector: () => retry }), heading, 'resulting state heading first');
    assert.equal(handoff.heading({ querySelector: (s: string) => s === '[role="alert"] button' ? retry : null }), retry, 'a failed read lands on its Try again');
  }
  h.nodes.length = 0;
  h.spec.paint({ prepend: (...children: any[]) => h.nodes.push(...children), append: (...children: any[]) => h.nodes.push(...children) }, { ui: { presentation: 'list', selected: null }, env: { locale: 'en' }, language: {}, session: { id: 'B' }, live: live.EMPTY_LIVE, progressAction: false, read: null, failure: null, health: null, setup: {}, ctx: {}, identity: 'test', sessionSubscriptions: 0 });
  assert.equal(h.nodes.some(n => /^session-action-/.test(n?.dataset?.testid ?? '')), false, 'ordinary opening has no pinned line or reset');
});

test('status fraction and accessible whole-plan summary rerender without chips', () => {
  const h = surfaceHarness('status');
  const projection = { summary: { total: 8, done: 3, remaining: 4, skipped: 1, working: 1, blocked: 1 }, reported: { working: 1, blocked: 1, skipped: 1, pending: 3 }, ready: 2, waiting: 1, detailUnavailable: true, readiness: { state: 'invalid' } };
  h.exports.statusProgress(projection, 'in-progress', 'ru');
  assert.ok(h.nodes.some(n => n.dataset?.testid === 'state-word' && n.dataset.status === 'in-progress'), 'the featured plan\'s word joins its fraction');
  assert.match(h.rendered(), /выполнено, осталось: 4, пропущено: 1/);
  assert.match(h.rendered(), /1 заблокировано/);
  assert.doesNotMatch(h.rendered(), /готово к работе/);
  assert.equal(h.nodes.some(n => n.dataset?.testid === 'state-chip'), false);
  h.nodes.length = 0;
  h.exports.statusProgress(projection, 'in-progress', 'en');
  assert.match(h.rendered(), /done, 4 remaining, 1 skipped/);
  assert.match(h.rendered(), /1 blocked/);
  assert.doesNotMatch(h.rendered(), /2 ready/);
  assert.doesNotMatch(h.rendered(), /needs you/);
});

test('status quantities group Russian thousands but keep English and machine counts raw', () => {
  const h = surfaceHarness('status');
  const projection = { summary: { total: 3030, done: 1000, remaining: 1030, skipped: 1000, working: 1000, blocked: 1000 }, reported: null, ready: null, waiting: null };
  for (const [locale, done, total, remaining] of [['ru', '1\u00a0000', '3\u00a0030', '1\u00a0030'], ['en', '1000', '3030', '1030']]) {
    h.nodes.length = 0;
    h.exports.statusProgress(projection, 'done', locale);
    assert.ok(h.nodes.some(n => n.text === done));
    assert.ok(h.nodes.some(n => n.text === `/${total}`));
    assert.ok(h.rendered().includes(locale === 'ru' ? `осталось: ${remaining}, пропущено: ${done}` : `${remaining} remaining, ${done} skipped`));
    assert.ok(h.rendered().includes(`${done} ${locale === 'ru' ? 'в работе' : 'in progress'}`));
    const counts = h.nodes.find(n => n.dataset?.total === '3030');
    assert.equal(counts.dataset.done, '1000');
    assert.equal(counts.dataset.remaining, '1030');
    const copy = h.exports.messages[locale];
    for (const text of [copy.working(1000), copy.picker('Title1000', false, 1000), copy.more(1000), copy.moreAria(1000)]) assert.ok(text.includes(done));
    assert.ok(copy.picker('Title1000', false, 1000).includes('Title1000'));
  }
});

test('board finished folds translate without changing source-qualified grouping and fold state', () => {
  const h = surfaceHarness('page');
  const plans = parsePlansPage(JSON.stringify(plansPage([summary('done-plan', [], { title: 'User title unchanged', lifecycle: 'finished' })]))).data;
  const env = { locale: 'ru', live: live.EMPTY_LIVE, boundSource: null, unverifiedSources: new Set() };
  const { vc } = shellContext();
  vc.read.plans = plans; vc.env = env;
  h.exports.boardContext(vc);
  const key = scope.placeOf(plans[0], env.live, env.boundSource).projectKey;
  const board = { key: 'reading', finished: new Map([[key, true]]) };
  h.exports.planList(plans, plans[0], env, () => {}, false, board);
  assert.match(h.rendered(), /Завершённые · 1/);
  assert.match(h.rendered(), /Загружено завершённых или отменённых планов: 1/);
  assert.match(h.rendered(), /User title unchanged/);
  assert.equal(h.nodes.find(n => n.dataset?.project === key && 'hidden' in n)?.hidden, false);
  h.nodes.length = 0;
  env.locale = 'en';
  h.exports.planList(plans, plans[0], env, () => {}, false, board);
  assert.match(h.rendered(), /Finished · 1/);
  assert.equal(board.finished.get(key), true);
});

test('held search validation reasons translate at repaint, leaving the invalid query unchanged', () => {
  const problems: string[] = [];
  const h = surfaceHarness('page', {
    '../shared/search.ts': { SearchController: class {}, queryProblem },
    '../shared/search-view.ts': { scopeLine: () => null, boardBar: (hooks: any) => { problems.push(hooks.search.problem); return {}; } },
  });
  const problem = { kind: 'query', q: 'user\0query' };
  const ui = { filters: scope.NO_FILTERS, draft: { lifecycle: scope.ALL, status: scope.ALL, source: scope.ALL }, archived: false, search: null, problem };
  const vc = { ctx: {}, identity: 'test', env: { locale: 'en' }, ui };
  h.exports.boardTop(vc, null, {}, null, true);
  vc.env.locale = 'ru';
  h.exports.boardTop(vc, null, {}, null, true);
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
    assert.equal(h.exports.labelsFor(vc, f).project, 'Project (not available here)');
    assert.equal(h.exports.labelsFor(vc, { ...f, project: 'missing' }, { project: 'Saved project' }).project, 'Saved project');
  }
});

test('submitted built-in location labels translate, while literal session titles survive disappearance', () => {
  const h = surfaceHarness('page');
  const plans = [{ ownerSessionId: 'foo', directory: '/example', sourceId: 'source-alpha' }];
  const vc = { read: { plans }, env: { locale: 'en', boundSource: 'source-alpha', live: { ...live.EMPTY_LIVE, projects: [{ id: 'alpha', name: 'Alpha', directory: '/example' }] } } };
  const f = { project: 'p:alpha', worktree: 'root:alpha', session: 'foo' };
  const labels = h.exports.labelsFor(vc, f);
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
    const named = h.exports.labelsFor(vc, f);
    assert.equal(criteriaKey({ ...c, labels: named }), key);
    assert.equal(chipLabel('session', { ...c, labels: named }, 'ru'), `Сессия: ${title}`);
    vc.env.live = { ...vc.env.live, sessions: new Map() };
    assert.equal(chipLabel('session', { ...c, labels: h.exports.labelsFor(vc, f, named) }, 'ru'), `Сессия: ${title}`);
    vc.read.plans = [];
    const retained = h.exports.labelsFor(vc, f, named);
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
    const labels = h.exports.labelsFor(vc, f);
    const c: any = { ...f, q: 'user query', source: scope.ALL, lifecycle: scope.ALL, status: scope.ALL, archived: false, labels };
    const key = criteriaKey(c);
    assert.equal(chipLabel('session', c), `Session: ${title}`);
    assert.equal(chipLabel('session', c, 'ru'), `Сессия: ${title}`);
    assert.notEqual(labels.sessionGenerated, true);
    vc.env.live = { ...snapshot, sessions: new Map() };
    vc.read.plans = [];
    const retained = h.exports.labelsFor(vc, f, labels);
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
    const labels = h.exports.labelsFor(vc, f);
    assert.equal(chipLabel('session', { ...f, labels } as any, 'ru'), 'Сессия: Сессия parent');
    const options = scope.filterOptions(plans as any, snapshot, scope.NO_FILTERS, plans as any, boundSource);
    assert.deepEqual(options.sessions.map(o => o.id).sort(), [scope.ALL, 'parent']);
    assert.equal(h.exports.labelsFor(vc, scope.NO_FILTERS).session, undefined);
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
  const previous = h.exports.labelsFor(vc, before);
  const retained = JSON.stringify(previous);
  const result = { ownerSessionId: 'B', directory: '/example', sourceId: 'source-alpha' };
  const choices = scope.searchFilterOptions([...plans, result] as any, snapshot, before, previous, 'source-alpha', 'en');
  const selected = choices.sessions.find(o => o.id === 'B');
  assert.equal(selected?.label, 'Session B');
  const next = { ...before, session: 'B' };
  for (const option of [selected, undefined]) {
    const labels = h.exports.labelsFor(vc, next, previous, option);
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
  const labels = h.exports.labelsFor(vc, f, previous, selected);
  assert.equal(chipLabel('session', { ...f, labels } as any, 'ru'), 'Сессия: Owner B <literal>');
  const kept = h.exports.labelsFor(vc, f, labels);
  assert.equal(chipLabel('session', { ...f, labels: kept } as any, 'ru'), 'Сессия: Owner B <literal>');
  const changed = h.exports.labelsFor(vc, { ...f, session: 'C' }, labels);
  assert.equal(chipLabel('session', { ...f, session: 'C', labels: changed } as any, 'ru'), 'Сессия: Сессия C');
  assert.equal(h.exports.labelsFor(vc, scope.NO_FILTERS, labels).session, undefined);
});
