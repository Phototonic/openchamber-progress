import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { childPlanProgressModules } from './child-plan-progress-modules.ts';
import * as i18n from '../../ui/shared/i18n.ts';
import * as format from '../../ui/shared/format.ts';
import * as model from '../../ui/shared/model.ts';
import * as live from '../../ui/shared/live.ts';
import * as scope from '../../ui/shared/scope.ts';
import { parsePlansPage } from '../../ui/shared/adapter.ts';
import { P1, P1_ITEMS, plansPage } from './fixtures.ts';
import * as quiet from '../../ui/shared/quiet-plans.ts';
import * as planStatus from '../../ui/shared/plan-status.ts';
import * as readinessModule from '../../ui/shared/readiness.ts';
import * as derivation from '../../ui/shared/dependency-derivation.ts';
import * as completion from '../../ui/shared/completion-preview.ts';
import * as overlayModule from '../../ui/shared/overlay.ts';
import * as cancellation from '../../ui/shared/plan-user-cancel.ts';
import * as turnObservation from '../../ui/shared/turn-observation.ts';
import { pageFunction, pageHook } from './page-hooks.ts';

class Element {
  dataset: Record<string, string> = {}; attributes: Record<string, string> = {};
  children: Element[] = []; textContent = ''; className = ''; tabIndex = 0;
  classList = { add: (...names: string[]) => { this.className = [...this.className.split(' ').filter(Boolean), ...names].join(' '); } }; listeners: Record<string, (...args: any[]) => void> = {};
  focused = false;
  tagName: string;
  constructor(tagName: string) { this.tagName = tagName; }
  append(...children: Element[]) { this.children.push(...children); }
  get childElementCount() { return this.children.length; }
  prepend(...children: Element[]) { this.children.unshift(...children); }
  replaceChildren(...children: Element[]) { this.children = children; }
  setAttribute(key: string, value: string) { this.attributes[key] = value; }
  addEventListener(key: string, value: (...args: any[]) => void) { this.listeners[key] = value; }
  focus() { this.focused = true; }
  querySelector(selector: string): Element | null {
    for (const n of this.children) {
      if (n.tagName === selector || (selector[0] === '.' && n.className.split(' ').includes(selector.slice(1)))) return n;
      const found = n.querySelector(selector); if (found) return found;
    }
    return null;
  }
}
function fixture(locale = 'en', saved: number | null = null) {
  const window = { innerWidth: 390, frameElement: null as { getBoundingClientRect(): { width: number } } | null };
  const menus: any[] = [], buttons: any[] = [], checkpointReads: unknown[] = [], dialogs: any[] = [];
  const exports: any = {};
  const code = ts.transpileModule(readFileSync(new URL('../../ui/shared/components.ts', import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  runInNewContext(code, {
    exports, Date, Intl, window, document: { createElement: (tag: string) => new Element(tag) },
    require: (path: string) => ({
      ...childPlanProgressModules,
      './i18n.ts': i18n, './format.ts': format, './model.ts': model, './live.ts': live, './scope.ts': scope,
      './quiet-plans.ts': quiet, './overlay.ts': { ...overlayModule, dialogPanel: (owner: unknown, options: any) => { dialogs.push({ owner, options }); const node = new Element('section'); node.dataset.testid = options.testIds.root; return node; } }, './readiness.ts': readinessModule, './dependency-derivation.ts': derivation, './completion-preview.ts': completion, './plan-user-cancel.ts': cancellation, './plan-status.ts': planStatus, './turn-observation.ts': turnObservation, './reported-durations-view.ts': { planSpanLabel: () => null, doneSpanLabel: () => null },
      './change-digest-checkpoint.ts': { CheckpointStore: class { async read(identity: unknown) { checkpointReads.push(identity); return saved === null ? { state: 'absent' } : { state: 'saved', revision: saved }; } } },
      './primitives.ts': {
        moreMenu(options: any) {
          menus.push(options);
          const root = new Element('div');
          return {
            root, trigger: new Element('button'), setOptions(next: object) { Object.assign(options, next); },
            mount(holder: Element) { holder.append(root); }, refresh() {}, dispose() { options.open = false; },
          };
        },
        segmentedBar: (_counts: unknown, label: string) => { const bar = new Element('div'); bar.dataset.testid = 'progress-bar'; bar.setAttribute('aria-label', label); return bar; }, warningBadge: () => new Element('span'), icon: () => new Element('span'),
      },
      '@openchamber/sdk/ui': { mountButton(root: Element, o: any) { const b = new Element('button'); b.textContent = o.label; b.listeners.click = o.onClick; root.append(b); buttons.push(b); } },
    } as Record<string, unknown>)[path] ?? {},
  });
  const plan = parsePlansPage(JSON.stringify(plansPage([P1]))).data[0]!;
  const vc: any = { ctx: { features: { deviceStorage: true }, connection: { account: 'fixture' } }, identity: 'fixture', session: null, refreshSerial: 1,
    env: { locale, now: Date.now(), live: live.EMPTY_LIVE, boundSource: plan.sourceId, unverifiedSources: new Set(), view: { fresh: true, captureEnabled: true } }, live: live.EMPTY_LIVE,
    read: { storeId: 'store', binding: { sourceId: plan.sourceId, verified: true } },
    detail: () => null, detailPlan: () => null, summary: () => null, storage: {}, language: { preference: 'auto', supported: true }, reading: {}, setUi() {},
    quiet: { hide: true, supported: true, error: null, saving: false }, cancelPlan: () => null,
    overlay: overlayModule.createOverlayOwner({ repaint() {} }),
  };
  const shell = new exports.ProgressShell();
  const panel = new Element('div');
  const closed: string[] = [], opened: string[] = [];
  const options = {
    board: true, renderPanel: () => panel, closePanel: (kind: string) => closed.push(kind),
  };
  const paint = (p: any = null) => {
    const root = new Element('div');
    shell.reconcile(vc, p, options);
    root.append(shell.settingsButton(vc));
    const opened = shell.paint(root, vc, p, options);
    return { root, opened };
  };
  return { shell, vc, plan, menus, buttons, paint, options, panel, closed, checkpointReads, exports, window, dialogs, opened };
}
test('a panel opener opens its panel for its reading and does nothing after the reading changes', () => {
  const f = fixture();
  f.paint();
  const calls: string[] = [];
  f.shell.panelOpener(f.vc, 'setup', (kind: string) => calls.push(kind))();
  assert.equal(f.shell.activePanel, 'setup');
  assert.deepEqual(calls, ['setup']);
  f.shell.showView(f.vc);
  const stale = f.shell.panelOpener(f.vc, 'setup', (kind: string) => calls.push(kind));
  f.vc.identity = 'another-store';
  f.paint();
  stale();
  assert.equal(f.shell.activePanel, null, 'a stale opener must not open its panel');
  assert.deepEqual(calls, ['setup'], 'a stale opener must not call its open action');
});
for (const board of [false, true]) test(`${board ? 'board' : 'rail'} keeps More open through a shell repaint`, () => {
  const f = fixture();
  f.options.board = board;
  let eligible = true;
  f.vc.cancelPlan = () => ({ eligible, open() {} });
  f.paint(f.plan);
  const menu = f.menus.at(-1);
  menu.open = true;
  eligible = false;
  f.paint(f.plan);
  assert.equal(f.menus.at(-1), menu);
  assert.equal(menu.open, true, 'the current menu was not dismissed');
  assert.equal(menu.items.some((item: { id?: string }) => item.id === 'finish-cancelled'), false);
  f.vc.identity = 'another-store';
  f.paint(f.plan);
  assert.equal(menu.open, false);
  assert.notEqual(f.menus.at(-1), menu);
});
for (const exit of ['Back', 'Escape', 'showView', 'reset', 'reconcile', 'another panel']) test(`Setup panel retires once on ${exit}, not on repaint`, () => {
  const f = fixture(); f.paint(); f.menus.at(-1).onSelect('setup');
  f.paint(); const { root } = f.paint();
  assert.deepEqual(f.closed, [], 'a same-panel repaint keeps its presentation');
  if (exit === 'Back') f.buttons.at(-1).listeners.click();
  if (exit === 'Escape') {
    const box = root.children.find(n => n.dataset.testid === 'surface-panel-setup')!;
    let prevented = false;
    box.listeners.keydown({ key: 'Escape', defaultPrevented: false, target: { closest: () => null }, preventDefault() { prevented = true; } });
    assert.equal(prevented, true);
  }
  if (exit === 'showView') f.shell.showView(f.vc);
  if (exit === 'reset') f.shell.reset();
  if (exit === 'reconcile') { f.vc.identity = 'new-store'; f.shell.reconcile(f.vc, null, f.options); }
  if (exit === 'another panel') f.menus.at(-1).onSelect('troubleshooting');
  assert.deepEqual(f.closed, ['setup']);
  f.paint();
  assert.deepEqual(f.closed, ['setup'], 'painting the next view does not retire twice');
  f.menus.at(-1).onSelect('setup');
  assert.equal(f.paint().opened, true, 'Setup can reopen after retirement');
});
for (const locale of ['en', 'ru', 'zh-CN']) test(`settings menu remains available without readable plans (${locale})`, () => {
  const f = fixture(locale);
  for (const state of ['empty', 'not-set-up', 'failed']) {
    f.vc.read = null; f.vc.failure = state === 'failed' ? {} : null;
    f.paint();
    const menu = f.menus.at(-1);
    assert.deepEqual(Array.from(menu.items, (i: any) => i.id), ['language', 'setup', 'troubleshooting']);
    assert.notEqual(menu.label, '');
    menu.onSelect('setup');
    assert.equal(f.paint().opened, true, 'panel replaces the reading mount');
    f.buttons.at(-1).listeners.click();
    assert.equal(f.paint().opened, false, 'Back restores the reading');
  }
});
test('same-reading reset retires Setup presentation but keeps the panel, not other panels', () => {
  const f = fixture(); f.paint(); f.menus.at(-1).onSelect('setup'); f.paint();
  f.shell.reset(true);
  assert.deepEqual(f.closed, ['setup'], 'step presentation is retired on the data reset');
  assert.equal(f.paint().opened, true);
  assert.equal(f.shell.activePanel, 'setup');
  f.vc.identity = 'new-authority';
  assert.equal(f.paint().opened, false, 'preservation never crosses authority changes');
  f.menus.at(-1).onSelect('troubleshooting'); f.paint();
  f.shell.reset(true);
  assert.equal(f.paint().opened, false, 'other panels still close on data reset');
});
const walk = (n: Element, out: Element[] = []): Element[] => { out.push(n); n.children.forEach(child => walk(child, out)); return out; };
const linkedSnapshot = (ownerLinks: live.LiveSessionLink[]) => {
  const session = (id: string, parentId: string | null, links: live.LiveSessionLink[]) => ({ id, title: id, projectId: 'alpha', directory: '/fixture/Alpha', parentId, archivedAt: null, worktree: null, activity: 'idle', outcome: null, ...(links.length ? { links } : {}) });
  return { ...live.EMPTY_LIVE, projectsState: 'ready', projects: [{ id: 'alpha', name: 'Alpha', directory: '/fixture/Alpha' }],
    sessions: new Map([['alpha', { state: 'ready', records: [session(P1.sessionId, null, ownerLinks), session('ses_fixture_child_C1', P1.sessionId, [{ title: 'Child-only change', kind: 'change', url: 'https://example.invalid/child' }])] }]]) };
};
for (const board of [false, true]) test(`${board ? 'board' : 'rail'} header shows only the main session's addressable links and drops them on a link-only update`, () => {
  const f = fixture();
  f.options.board = board;
  const opened: string[] = [];
  f.vc.env.openLinkedWorkUrl = (url: string) => opened.push(url);
  f.vc.env.live = linkedSnapshot([
    { title: 'PR #95', kind: 'change', url: 'https://example.invalid/change/95' },
    { title: 'Issue #12', kind: 'issue', url: 'https://example.invalid/issue/12' },
    { title: 'Text-only issue', kind: 'issue' },
  ]);
  const header = () => walk(f.paint(f.plan).root).find(n => n.dataset.testid === 'surface-header')!;
  const chips = (head: Element) => walk(head).filter(n => n.dataset.testid === 'linked-work-link');
  const first = chips(header());
  assert.deepEqual(first.map(b => walk(b).find(n => n.className === 'ap-work-link-title')?.textContent), ['PR #95', 'Issue #12']);
  assert.deepEqual(first.map(b => b.dataset.kind), ['change', 'issue']);
  assert.deepEqual(first.map(b => b.dataset.focusKey), ['https://example.invalid/change/95', 'https://example.invalid/issue/12'], 'each chip has its own focus identity');
  assert.deepEqual(opened, [], 'rendering opens nothing');
  first[1]!.listeners.click();
  assert.deepEqual(opened, ['https://example.invalid/issue/12'], 'one activation, one open');
  f.vc.env.live = linkedSnapshot([]);
  const head = header();
  assert.equal(chips(head).length, 0);
  assert.equal(walk(head).some(n => n.dataset.testid === 'linked-work'), false, 'no empty group or placeholder');
  assert.ok(walk(head).some(n => n.dataset.testid === 'plan-title'), 'the title remains');
});

test('plan and settings menus do not duplicate the four views, summary or cleanup actions', () => {
  const f = fixture();
  f.paint(f.plan);
  const [settings, more] = f.menus;
  assert.deepEqual(Array.from(settings.items, (i: any) => i.id), ['language', 'setup', 'troubleshooting']);
  assert.deepEqual(Array.from(more.items, (i: any) => i.id), ['sessions']);
});

test('rail can mount the checked quiet filter without a selected plan or a menu', () => {
  const f = fixture();
  f.options.board = false;
  let choice: boolean | null = null;
  f.vc.quiet.choose = (hide: boolean) => { choice = hide; };
  f.paint();
  const quiet = f.exports.quietCheck(f.vc);
  const control = quiet.children[0];
  assert.equal(control.checked, true);
  control.checked = false;
  control.listeners.change();
  assert.equal(choice, false);
});

test('More opens an inline confirmation; Escape and Keep do not dispatch', () => {
  const f = fixture('zh-CN');
  f.plan.title = '<Example plan>';
  let open = false, keeps = 0, confirms = 0;
  f.vc.cancelPlan = () => ({
    eligible: true, open: () => { open = true; },
    confirmation: open ? { title: f.plan.title, pending: false,
      keep: () => { keeps++; open = false; }, confirm: () => { confirms++; } } : null,
  });
  f.paint(f.plan);
  assert.ok(f.menus.at(-1).items.some((item: { id?: string }) => item.id === 'finish-cancelled'));
  f.menus.at(-1).onSelect('finish-cancelled');
  let box = f.paint(f.plan).root.children.find(node => node.dataset.testid === 'plan-cancel-confirmation')!;
  assert.ok(box.children[0].textContent.includes('<Example plan>'));
  let stopped = false;
  box.listeners.keydown({ key: 'Escape', preventDefault() {}, stopPropagation() { stopped = true; } });
  assert.equal(stopped, true);
  assert.equal(keeps, 1);
  assert.equal(confirms, 0);
  f.paint(f.plan); f.menus.at(-1).onSelect('finish-cancelled');
  box = f.paint(f.plan).root.children.find(node => node.dataset.testid === 'plan-cancel-confirmation')!;
  const actions = box.children[2].children;
  assert.equal(actions[0].dataset.testid, 'plan-cancel-keep');
  actions[0].children[0].listeners.click();
  assert.equal(keeps, 2);
  assert.equal(confirms, 0);
  f.paint(f.plan); f.menus.at(-1).onSelect('finish-cancelled');
  box = f.paint(f.plan).root.children.find(node => node.dataset.testid === 'plan-cancel-confirmation')!;
  box.children[2].children[1].children[0].listeners.click();
  assert.equal(confirms, 1);
});
test('history dot uses only an existing older device review point, never a digest read', async () => {
  for (const saved of [null, 1, P1.revision]) {
    const f = fixture('en', saved);
    f.paint(f.plan); await Promise.resolve(); f.paint(f.plan);
    assert.equal(f.checkpointReads.length, 1);
    const historyName = () => f.shell.switchView('list', () => {}, 'en').children[3].querySelector('button').attributes['aria-label'];
    assert.equal(historyName(), saved === 1 ? 'History, new revisions' : undefined);
    f.vc.ctx.features.deviceStorage = false; f.paint(f.plan);
    assert.equal(historyName(), undefined);
    assert.equal(f.checkpointReads.length, 1);
  }
});
test('View current task in History schedules a paint and reveals only after current detail', () => {
  const { shell, vc, plan } = fixture();
  let activate: ((item: string, title: string) => void) | undefined;
  let notice = '', needsPaint = false;
  const revealed: string[] = [];
  const task = P1_ITEMS.find(item => item.kind === 'task')!;
  vc.ctx.features.deviceStorage = false;
  vc.ui = { tab: 'history' };
  vc.setUi = (patch: object) => { Object.assign(vc.ui, patch); needsPaint = true; };
  vc.retry = () => {}; // An unchanged service refresh doesn't invalidate the paint.
  vc.requestHistory = () => {};
  vc.history = () => null;
  vc.digest = () => ({ announce: (text: string) => { notice = text; needsPaint = true; } });
  const copy = { opening: (title: string) => `Opening ${title}`, historyTask: (title: string) => title };
  const globals = {
    shell, pendingTask: null, shownDigest: null, copy: () => copy,
    messages: { en: copy, ru: copy, 'zh-CN': copy }, said: (en: string) => en,
    el: (tag: string) => new Element(tag), testid: (n: Element, id: string) => { n.dataset.testid = id; return n; },
    historyMapReading: () => ({ historyNotice: () => null, map() {}, cancel() {} }),
    taskHistoryReading: () => ({ taskPicker: () => null, revisions: () => new Element('div') }),
    revisionHistory: () => new Element('div'), listFilterFor: () => undefined, viewChoice: { current: { pending: false } },
    surface: () => false, trusted: () => false, cleanupBlock: () => new Element('div'),
    visiblePlans: () => [plan], readingScope: () => 'fixture', isSearching: () => false, selectedPlan: () => plan,
    compactInbox: null, hiddenInboxAction: () => [], historyBlock: () => new Element('div'),
    digestBlock: (_panel: unknown, _env: unknown, action: typeof activate) => { activate = action; return new Element('div'); },
    chooseTab: (_vc: unknown, tab: string) => vc.setUi({ tab }),
    revealCurrentTask: (_article: unknown, _plan: unknown, item: string) => revealed.push(item),
  };
  pageFunction('detailPane', globals);
  pageFunction('currentTask', globals);
  const { detailPane, currentTask } = globals as typeof globals & {
    detailPane: (root: Element, context: unknown, plan: unknown, session: null) => void;
    currentTask: (root: unknown, context: unknown) => void;
  };
  const wantDetails = pageHook('wantDetails', globals);
  detailPane(new Element('div'), vc, plan, null);
  needsPaint = false;
  activate!(task.id, task.title);
  assert.ok(needsPaint, 'the action must not depend on a changed plan list to request current detail');
  assert.equal(notice, `Opening ${task.title}`);
  assert.equal(wantDetails(vc)[0], plan);
  currentTask(null, vc);
  assert.equal(vc.ui.tab, 'history', 'keep History open until detail is ready');
  vc.detail = () => ({ state: 'ready', value: { revision: plan.revision, items: P1_ITEMS } });
  currentTask(null, vc);
  assert.equal(shell.activePanel, null);
  assert.equal(vc.ui.tab, 'progress');
  const article = { dataset: { testid: `plan-${plan.id}`, source: plan.sourceId }, querySelector: () => ({}) };
  currentTask({ querySelectorAll: () => [article] }, vc);
  assert.deepEqual(revealed, [task.id]);
});
test('panel state is frame-local and resets on plan or authority changes', () => {
  const f = fixture(); f.paint(f.plan); f.menus.at(-1).onSelect('sessions');
  assert.equal(f.paint(f.plan).opened, true);
  f.vc.identity = 'another-store';
  assert.equal(f.paint(f.plan).opened, false);
});
test('shell reconciliation retires another plan panel before view visibility is computed', () => {
  const f = fixture('ru'); f.paint(f.plan);
  const controls = f.shell.switchView('list', () => {}, f.vc.env.locale);
  assert.deepEqual(Array.from(controls.children, (node: Element) => node.querySelector('button')?.textContent), ['Карта', 'Список', 'Документ', 'История']);
  f.menus.at(-1).onSelect('sessions');
  f.shell.reconcile(f.vc, f.plan, f.options);
  assert.equal(f.shell.activePanel, 'sessions', 'a repaint of the same reading keeps its panel');
  f.shell.reconcile(f.vc, { ...f.plan, key: 'source/another-plan' }, f.options);
  assert.equal(f.shell.activePanel, null, 'the new reading is usable before paint');
});
test('narrow default uses an allocated viewport, not a hidden frame provisional width', () => {
  const f = fixture();
  f.window.innerWidth = 280;
  assert.equal(f.exports.narrowSurface(), true);
  f.window.frameElement = { getBoundingClientRect: () => ({ width: 0 }) };
  assert.equal(f.exports.narrowSurface(), false);
  f.window.frameElement = { getBoundingClientRect: () => ({ width: 280 }) };
  assert.equal(f.exports.narrowSurface(), true);
  f.window.innerWidth = 390;
  assert.equal(f.exports.narrowSurface(), false);
});
const barOf = (root: Element) => walk(root).find(n => n.dataset.testid === 'progress-bar')!;
for (const locale of ['en', 'ru', 'zh-CN'] as const) test(`no counts line: the bar's name states every per-state count once detail is known (${locale})`, () => {
  const f = fixture(locale);
  const words = { en: ['1 not started', '1 skipped', '1 in progress'], ru: ['1 не начато', 'Пропущено: 1', '1 в работе'], 'zh-CN': ['1 项未开始', '已跳过 1', '1 项进行中'] }[locale];
  const pending = f.paint(f.plan).root;
  assert.equal(walk(pending).some(n => n.dataset.testid === 'progress-legend' || n.className === 'ap-progress-legend'), false, 'no legend line');
  assert.doesNotMatch(barOf(pending).attributes['aria-label']!, new RegExp(words[0]!), 'no placeholder not-started count before detail');
  f.vc.detail = () => ({ state: 'ready', value: { key: f.plan.key, revision: f.plan.revision, items: P1_ITEMS, contributions: [], links: [] } });
  const { root } = f.paint(f.plan);
  const label = barOf(root).attributes['aria-label']!;
  // Skipped tasks are subtracted once: P1 has one pending, one skipped and one working task.
  for (const word of words) assert.ok(label.includes(word), `${locale}: ${word} in "${label}"`);
  assert.equal(walk(root).filter(n => n.dataset.testid === 'counts').length, 1, 'one fraction: the header count');
  assert.equal(walk(root).some(n => n.dataset.testid === 'progress-legend'), false);
});
test('rail header: the title moves to the chooser line, hidden beside a chooser and visible alone; label, count, chips in reading order', () => {
  for (const picker of [true, false]) {
    const f = fixture();
    f.options.board = false;
    f.vc.env.openLinkedWorkUrl = () => {};
    f.vc.env.live = linkedSnapshot([{ title: 'PR #95', kind: 'change', url: 'https://example.invalid/change/95' }]);
    const chooser = new Element('div');
    if (picker) { const holder = new Element('div'); holder.className = 'ap-picker ap-title-picker'; chooser.append(holder); }
    const root = new Element('div');
    f.shell.paint(root, f.vc, f.plan, { ...f.options, railActions: chooser });
    const title = chooser.children[0]!;
    assert.equal(title.dataset.testid, 'plan-title', 'the heading leads the chooser line');
    assert.equal(title.tabIndex, -1, 'a focus target, never a Tab stop');
    assert.equal(title.textContent, f.plan.title);
    assert.ok(title.className.split(' ').includes(picker ? 'ap-sr' : 'ap-plan-title-line'), `${picker ? 'visually hidden beside the chooser' : 'the visible title'}: ${title.className}`);
    const head = walk(root).find(n => n.dataset.testid === 'surface-header')!;
    assert.equal(walk(head).some(n => n.dataset.testid === 'plan-title'), false, 'no separate title line in the header');
    const line = walk(head).find(n => n.dataset.testid === 'plan-status-line')!;
    assert.equal(line.tagName, 'div');
    assert.deepEqual(line.children.map(n => n.dataset.testid ?? n.className), ['state-word', 'ap-sr', 'counts', 'linked-work'], 'label, spoken separator, count, chips');
    const meta = head.querySelector('.ap-meta')!;
    assert.equal(walk(meta).some(n => n.dataset.testid === 'linked-work'), false, 'the rail meta line keeps facts, not chips');
  }
});
test('a closed plan holds its meta line while detail loads and releases it when the read fails or completes', () => {
  for (const board of [true, false]) {
    const f = fixture();
    f.options.board = board;
    const closed = { ...f.plan, lifecycle: 'finished' };
    const reserved = () => {
      const root = new Element('div');
      f.shell.paint(root, f.vc, closed, board ? f.options : { ...f.options, railActions: new Element('div') });
      const meta = walk(root).find(n => n.dataset.testid === 'surface-header')!.querySelector('.ap-meta')!;
      return 'reserve' in meta.dataset;
    };
    assert.equal(reserved(), true, 'no detail yet: the line is held');
    f.vc.detail = () => ({ state: 'loading' });
    assert.equal(reserved(), true, 'loading: the line is held');
    f.vc.detail = () => ({ state: 'error', failure: { kind: 'unavailable', message: 'Fixture read failed' } });
    assert.equal(reserved(), false, 'a failed read releases the line');
    f.vc.detail = () => ({ state: 'ready', value: { key: closed.key, revision: closed.revision, items: P1_ITEMS, contributions: [], links: [] } });
    assert.equal(reserved(), false, 'ready detail: the span (or nothing) takes the line');
    const active = { ...f.plan, lifecycle: 'active' };
    f.vc.detail = () => null;
    const root = new Element('div');
    f.shell.paint(root, f.vc, active, board ? f.options : { ...f.options, railActions: new Element('div') });
    assert.equal('reserve' in walk(root).find(n => n.dataset.testid === 'surface-header')!.querySelector('.ap-meta')!.dataset, false, 'an active plan never reserves');
  }
});
test('board header: title, state pill and count, then More on one line; chips stay on the meta line', () => {
  const f = fixture();
  f.vc.env.openLinkedWorkUrl = () => {};
  f.vc.env.live = linkedSnapshot([{ title: 'PR #95', kind: 'change', url: 'https://example.invalid/change/95' }]);
  const { root } = f.paint(f.plan);
  const head = walk(root).find(n => n.dataset.testid === 'surface-header')!;
  const top = head.querySelector('.ap-plan-top')!;
  assert.deepEqual(top.children.map(n => n.dataset.testid ?? n.className), ['ap-plan-lead', 'plan-status-line', 'surface-more']);
  assert.equal(top.children[0]!.children[0]!.dataset.testid, 'plan-title');
  assert.ok(walk(head.querySelector('.ap-meta')!).some(n => n.dataset.testid === 'linked-work'));
});

// One More menu: plan actions, the quiet choice and Settings on the rail; plan actions only on the board.
const ids = (menu: any) => Array.from(menu.items, (i: any) => 'separator' in i ? '|' : i.id);
const moreOf = (f: ReturnType<typeof fixture>) => f.menus.filter(m => !m.settings).at(-1);
const railPaint = (f: ReturnType<typeof fixture>, plan: any = null) => {
  f.options.board = false;
  const root = new Element('div'), chooser = new Element('div');
  const opened = f.shell.paint(root, f.vc, plan, { ...f.options, railActions: chooser, openPanel: (kind: string) => f.opened.push(kind) } as any);
  return { root, chooser, opened };
};
const boardPaint = (f: ReturnType<typeof fixture>, plan: any = null) => { f.options.board = true; return f.paint(plan); };
const summaryOf = (log: string[], accepts = () => true) => ({
  preview: null as any, open: (mode: string, opener?: string) => { log.push(`open:${mode}:${opener}`); return accepts(); }, close: () => log.push('close'), retire: () => log.push('retire'),
  copy() {}, retry() {}, summaryOnly() {},
});
const focusRoot = (log: { focused: string }): any => ({ contains: () => true, querySelector: (selector: string) => ({ focus: () => { log.focused = selector; } }) });
const backButton = (f: ReturnType<typeof fixture>) => f.buttons.filter(b => b.textContent === 'Back').at(-1);
for (const locale of ['en', 'ru', 'zh-CN']) test(`rail More holds the quiet choice and Settings without a plan (${locale})`, () => {
  const f = fixture(locale);
  f.vc.read = null;
  const { chooser } = railPaint(f);
  assert.equal(chooser.children.length, 1, 'More is mounted with no plan');
  const menu = moreOf(f);
  assert.deepEqual(ids(menu), ['quiet-plan-filter', 'settings']);
  const [quiet, settings] = menu.items;
  assert.equal(quiet.checked, true);
  assert.equal(quiet.disabled, false);
  assert.deepEqual(Array.from(settings.items, (i: any) => i.id), ['language', 'setup', 'troubleshooting']);
  assert.notEqual(menu.label, '');
  assert.equal(f.menus.length, 1, 'no separate Settings menu on the rail');
});
test('rail More lists plan actions, then the quiet choice and Settings, then Finish as cancelled', () => {
  const f = fixture();
  f.vc.summary = () => summaryOf([]);
  f.vc.cancelPlan = () => ({ eligible: true, open() {} });
  railPaint(f, f.plan);
  const menu = moreOf(f);
  assert.deepEqual(ids(menu), ['summary-progress', 'summary-handoff', 'sessions', '|', 'quiet-plan-filter', 'settings', '|', 'finish-cancelled']);
  assert.deepEqual(Array.from(menu.items.slice(0, 2), (i: any) => i.label), ['Copy update', 'Handoff note']);
});
test('board More holds plan actions only, and the Settings gear stays separate', () => {
  const f = fixture();
  f.vc.summary = () => summaryOf([]);
  f.vc.cancelPlan = () => ({ eligible: true, open() {} });
  boardPaint(f, f.plan);
  assert.deepEqual(ids(moreOf(f)), ['summary-progress', 'summary-handoff', 'sessions', 'finish-cancelled']);
  assert.equal(f.menus.filter(m => m.settings).length, 1, 'the gear is a menu of its own');
});
test('Sessions carries its participant count as a trailing value, not in its label', () => {
  const f = fixture();
  const value = { key: f.plan.key, revision: f.plan.revision, items: P1_ITEMS, contributions: [], links: [{ sessionId: 'ses_other_a', itemIds: ['x'] }, { sessionId: 'ses_other_b', itemIds: ['y'] }] };
  f.vc.detail = () => ({ state: 'ready', value });
  railPaint(f, f.plan);
  const row = moreOf(f).items.find((i: any) => i.id === 'sessions');
  const count = model.participants(f.plan, value as any).length;
  assert.ok(count > 1);
  assert.equal(row.label, 'Sessions');
  assert.equal(row.value, String(count));
});
test('the quiet entry is the quiet switch: checked state, caveat as description, choice on selection', () => {
  const f = fixture();
  const chosen: boolean[] = [];
  f.vc.quiet.choose = (hide: boolean) => { chosen.push(hide); return Promise.resolve(true); };
  railPaint(f, f.plan);
  let row = moreOf(f).items.find((i: any) => i.id === 'quiet-plan-filter');
  assert.equal(row.checked, true);
  assert.equal(row.description, 'Hide plans with no reports for 7 days');
  moreOf(f).onSelect('quiet-plan-filter');
  assert.deepEqual(chosen, [false], 'selecting flips the current choice');
  f.vc.quiet = { ...f.vc.quiet, hide: false, supported: false };
  railPaint(f, f.plan);
  row = moreOf(f).items.find((i: any) => i.id === 'quiet-plan-filter');
  assert.equal(row.checked, false);
  assert.equal(row.description, 'Hide plans with no reports for 7 days. This choice lasts only while this view is open.', 'without device storage the caveat is the one explanation');
  f.vc.quiet = { ...f.vc.quiet, saving: true };
  railPaint(f, f.plan);
  assert.equal(moreOf(f).items.find((i: any) => i.id === 'quiet-plan-filter').disabled, true, 'a pending save cannot be started twice');
});
test('Setup and Troubleshooting return to their actual opener: More on the rail, the gear on the board', () => {
  for (const kind of ['setup', 'troubleshooting'] as const) for (const rail of [true, false]) {
    const f = fixture();
    const log = { focused: '' };
    const paint = () => rail ? railPaint(f, f.plan) : boardPaint(f, f.plan);
    paint();
    (rail ? moreOf(f) : f.menus.find(m => m.settings)).onSelect(kind);
    if (rail) assert.deepEqual(f.opened, [kind], 'the rail is told which panel opened');
    assert.equal(paint().opened, true);
    backButton(f).listeners.click();
    f.shell.afterPaint(focusRoot(log));
    assert.equal(log.focused, rail ? '[data-testid="more-trigger"]' : '[data-testid="settings-trigger"]', `${kind} on the ${rail ? 'rail' : 'board'}`);
  }
});
test('Sessions returns to More on both surfaces', () => {
  for (const rail of [true, false]) {
    const f = fixture();
    const log = { focused: '' };
    const paint = () => rail ? railPaint(f, f.plan) : boardPaint(f, f.plan);
    paint();
    moreOf(f).onSelect('sessions');
    paint();
    backButton(f).listeners.click();
    f.shell.afterPaint(focusRoot(log));
    assert.equal(log.focused, '[data-testid="more-trigger"]');
  }
});
test('the Set up action on the rail returns to More, not to a Settings gear the rail no longer has', () => {
  const f = fixture();
  const log = { focused: '' };
  railPaint(f);
  f.shell.panelOpener(f.vc, 'setup')();
  assert.equal(railPaint(f).opened, true);
  backButton(f).listeners.click();
  f.shell.afterPaint(focusRoot(log));
  assert.equal(log.focused, '[data-testid="more-trigger"]');
});
test('Copy update opens the controller preview and the dialog together, from More', () => {
  const f = fixture();
  const log: string[] = [];
  f.vc.summary = () => summaryOf(log);
  railPaint(f, f.plan);
  moreOf(f).onSelect('summary-handoff');
  assert.deepEqual(log, ['open:handoff:more-trigger']);
  const open = f.vc.overlay.current();
  assert.deepEqual({ id: open.id, kind: open.kind, opener: open.opener }, { id: 'summary', kind: 'dialog', opener: 'more-trigger' });
});
test('the summary dialog is drawn only while controller and owner agree, titled by its mode, and closes both together', () => {
  const f = fixture('ru');
  const log: string[] = [];
  const view = summaryOf(log);
  view.preview = { generation: 1, mode: 'progress', text: 'x', message: '', canRetry: false, canSummaryOnly: false, copying: false, status: '' };
  f.vc.summary = () => view;
  // The controller holds a preview but the owner has no dialog open: the preview is retired silently.
  railPaint(f, f.plan);
  assert.deepEqual(log, ['retire']);
  assert.equal(f.dialogs.length, 0);
  // Both open: the dialog is drawn, named for its mode.
  log.length = 0;
  f.vc.overlay.open({ id: 'summary', kind: 'dialog', opener: 'more-trigger' });
  railPaint(f, f.plan);
  assert.equal(f.dialogs.length, 1);
  assert.equal(f.dialogs[0].options.title, 'Обновление прогресса');
  assert.deepEqual({ ...f.dialogs[0].options.testIds }, { root: 'summary-preview', heading: 'summary-heading', close: 'summary-close', body: 'summary-body' });
  view.preview.mode = 'handoff';
  railPaint(f, f.plan);
  assert.equal(f.dialogs[1].options.title, 'Заметка для передачи');
  // Close and Escape reach the owner through the dialog: the controller's preview retires with it,
  // and the owner alone decides about focus.
  f.dialogs[1].owner.close('summary', true);
  assert.deepEqual(log, ['retire']);
  assert.equal(f.vc.overlay.isOpen('summary'), false);
  // A preview the controller no longer holds closes the dialog.
  f.vc.overlay.open({ id: 'summary', kind: 'dialog', opener: 'more-trigger' });
  view.preview = null;
  railPaint(f, f.plan);
  assert.equal(f.vc.overlay.isOpen('summary'), false);
});
test('a change of reading closes the summary dialog and retires the late reply', () => {
  const f = fixture();
  f.vc.summary = () => summaryOf([]);
  railPaint(f, f.plan);
  const token = f.vc.overlay.open({ id: 'summary', kind: 'dialog', opener: 'more-trigger' });
  f.vc.identity = 'another-store';
  railPaint(f, f.plan);
  assert.equal(f.vc.overlay.isOpen('summary'), false);
  assert.equal(f.vc.overlay.live(token), false);
});

// Preview completions: a More row that shows List with the preview open; incomplete coverage keeps the note.
const previewDetail = (f: ReturnType<typeof fixture>, coverage: 'complete' | 'partial') => {
  const items = [
    { id: 'B', kind: 'task', title: 'Code review', status: 'working' },
    { id: 'C', kind: 'task', title: 'Migration test', status: 'pending' },
    { id: 'D', kind: 'task', title: 'Deploy', status: 'pending', dependencies: ['B', 'C'] },
  ];
  const relations = { version: 1, source: f.plan.sourceId, plan: f.plan.id, revision: f.plan.revision, cleanupRev: 0, coverage, token: 'relations-token', requires: [], requiredBy: [] };
  f.vc.detail = () => ({ state: 'ready', value: { key: f.plan.key, revision: f.plan.revision, items, contributions: [], links: [], relations } });
  f.vc.detailPlan = () => f.plan;
};
const previewReading = (f: ReturnType<typeof fixture>) => {
  const sets: any[] = [];
  f.vc.reading = { current: () => ({ preview: null }), set: (patch: any) => sets.push(patch), preview: null };
  return sets;
};
test('Preview completions in More shows List through the view change and opens the preview', () => {
  const f = fixture();
  previewDetail(f, 'complete');
  const sets = previewReading(f);
  const views: string[] = [];
  railPaint(f, f.plan);
  f.shell.switchView('map', (view: string) => views.push(view), 'en');
  const row = moreOf(f).items.find((i: any) => i.id === 'preview-completions');
  assert.ok(row, 'the row is offered when coverage is complete');
  assert.equal(row.label, 'Preview completions');
  moreOf(f).onSelect('preview-completions');
  assert.deepEqual(views, ['list']);
  assert.equal(sets.length, 1);
  assert.deepEqual({ ...sets[0].preview, selected: Array.from(sets[0].preview.selected) }, { revision: f.plan.revision, token: 'relations-token', selected: [] });
});
test('Preview completions with incomplete coverage still shows List, opens no preview and writes no reading', () => {
  const f = fixture();
  previewDetail(f, 'partial');
  const sets = previewReading(f);
  const views: string[] = [];
  railPaint(f, f.plan);
  f.shell.switchView('map', (view: string) => views.push(view), 'en');
  assert.ok(moreOf(f).items.some((i: any) => i.id === 'preview-completions'), 'More still offers it');
  moreOf(f).onSelect('preview-completions');
  assert.deepEqual(views, ['list']);
  assert.deepEqual(sets, [], 'nothing is previewed');
});
test('no Preview completions row without a reading or without two assumable tasks', () => {
  const f = fixture();
  previewDetail(f, 'complete');
  f.vc.reading = null;
  railPaint(f, f.plan);
  assert.equal(moreOf(f).items.some((i: any) => i.id === 'preview-completions'), false);
});

// The controller can refuse an open (its reading moved on since this paint); the dialog is never opened blank.
test('Copy update refused by the controller retries once against fresh state, then opens nothing', () => {
  const f = fixture();
  const log: string[] = [];
  const stale = summaryOf(log, () => false), fresh = summaryOf(log, () => true);
  let next: any = stale;
  f.vc.summary = () => next;
  railPaint(f, f.plan);
  next = fresh;
  moreOf(f).onSelect('summary-progress');
  assert.deepEqual(log, ['open:progress:more-trigger', 'open:progress:more-trigger'], 'retried once on the fresh view');
  assert.equal(f.vc.overlay.isOpen('summary'), true, 'the fresh open is shown');
  f.vc.overlay.close('summary', false);
  log.length = 0;
  next = summaryOf(log, () => false);
  moreOf(f).onSelect('summary-handoff');
  assert.equal(f.vc.overlay.isOpen('summary'), false, 'a refused open draws no blank dialog');
  assert.equal(log.length, 2, 'one retry, no loop');
});
// One overlay at a time: a temporary panel replaces the summary dialog.
test('opening Sessions, Setup or Troubleshooting closes the summary dialog', () => {
  for (const [rail, kind] of [[true, 'sessions'], [true, 'setup'], [true, 'troubleshooting'], [false, 'sessions'], [false, 'setup']] as const) {
    const f = fixture();
    const log: string[] = [];
    f.vc.summary = () => summaryOf(log);
    const paint = () => rail ? railPaint(f, f.plan) : boardPaint(f, f.plan);
    paint();
    f.vc.overlay.open({ id: 'summary', kind: 'dialog', opener: 'more-trigger' });
    assert.equal(f.vc.overlay.isOpen('summary'), true);
    (kind === 'sessions' || rail ? moreOf(f) : f.menus.find(m => m.settings)).onSelect(kind);
    assert.equal(f.vc.overlay.isOpen('summary'), false, `${rail ? 'rail' : 'board'} ${kind}`);
    assert.equal(f.shell.activePanel, kind);
  }
});
// One overlay at a time, in both directions: Copy update or Handoff note replaces an open temporary panel.
test('choosing Copy update or Handoff note closes an open panel, shows the dialog and restores the plan view', () => {
  for (const [rail, kind, mode] of [[true, 'sessions', 'progress'], [true, 'setup', 'handoff'], [false, 'sessions', 'progress'], [false, 'setup', 'handoff']] as const) {
    const f = fixture();
    const log: string[] = [];
    const view = summaryOf(log);
    f.vc.summary = () => view;
    const paint = () => rail ? railPaint(f, f.plan) : boardPaint(f, f.plan);
    paint();
    (kind === 'sessions' || rail ? moreOf(f) : f.menus.find(m => m.settings)).onSelect(kind);
    assert.equal(f.shell.activePanel, kind, 'the panel is open');
    const withPanel = paint();
    assert.equal(withPanel.opened, true, 'the panel suppresses the plan view');
    moreOf(f).onSelect(`summary-${mode}`);
    assert.deepEqual(log, [`open:${mode}:more-trigger`]);
    assert.equal(f.shell.activePanel, null, `${rail ? 'rail' : 'board'} ${kind}: the panel is closed`);
    assert.equal(f.vc.overlay.isOpen('summary'), true);
    view.preview = { generation: 1, mode, text: 'x', message: '', canRetry: false, canSummaryOnly: false, copying: false, status: '' };
    const dialogs = f.dialogs.length;
    const shown = paint();
    assert.equal(shown.opened, false, 'the plan view is drawn with the dialog');
    assert.equal(f.dialogs.length, dialogs + 1, 'the dialog is drawn');
    f.dialogs.at(-1).owner.close('summary', true);
    assert.equal(f.vc.overlay.isOpen('summary'), false);
    const after = paint();
    assert.equal(after.opened, false, 'the plan view stays after the dialog closes');
  }
});
// The result of Preview completions is never a silent no-op.
test('Preview completions moves focus to the unavailable note when that is the result', () => {
  const f = fixture();
  previewDetail(f, 'partial');
  previewReading(f);
  railPaint(f, f.plan);
  f.shell.switchView('list', () => {}, 'en');
  moreOf(f).onSelect('preview-completions');
  const log = { focused: '' };
  f.shell.afterPaint({ contains: () => true, querySelector: (selector: string) => selector.includes('preview-unavailable') ? { focus: () => { log.focused = selector; } } : null } as any);
  assert.equal(log.focused, '[data-testid="preview-unavailable"]');
});
test('Preview completions leaves focus alone when the preview itself opens', () => {
  const f = fixture();
  previewDetail(f, 'complete');
  previewReading(f);
  railPaint(f, f.plan);
  f.shell.switchView('map', () => {}, 'en');
  moreOf(f).onSelect('preview-completions');
  const log = { focused: '' };
  f.shell.afterPaint({ contains: () => true, querySelector: () => null } as any);
  assert.equal(log.focused, '');
});
// A temporary panel open after a Map switch: Preview completions closes it and shows List.
test('Preview completions closes an open temporary panel and shows List', () => {
  const f = fixture();
  previewDetail(f, 'complete');
  previewReading(f);
  const views: string[] = [];
  railPaint(f, f.plan);
  f.shell.switchView('map', (view: string) => views.push(view), 'en');
  moreOf(f).onSelect('sessions');
  assert.equal(f.shell.activePanel, 'sessions');
  railPaint(f, f.plan);
  moreOf(f).onSelect('preview-completions');
  assert.equal(f.shell.activePanel, null, 'the panel is closed');
  assert.deepEqual(views, ['list']);
});
