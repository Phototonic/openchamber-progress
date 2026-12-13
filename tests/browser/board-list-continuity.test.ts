import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createContext, runInContext } from 'node:vm';
import { mountList } from '@openchamber/sdk/ui';
import ts from 'typescript';
import { EMPTY_LIVE, coverageFor, liveLabel } from '../../ui/shared/live.ts';
import { summarize } from '../../ui/shared/model.ts';
import { quietDays } from '../../ui/shared/quiet-plans.ts';

// Exercise the production board's row cache and the pinned SDK's real keyboard
// handler, using a minimal DOM model instead of launching a browser in CI.
const file = ts.createSourceFile('page.ts', readFileSync(new URL('../../ui/page/main.ts', import.meta.url), 'utf8'), ts.ScriptTarget.Latest, true);
const code = ts.transpileModule(file.statements.filter(node => ts.isFunctionDeclaration(node)
  && /^(planRows|paintPlanMark|planOptionMeta|paintPlanOption|paintPlanMiniBar|retainBoardList|reorderBoardOptions)$/.test(node.name?.text ?? '')).map(node => node.getText(file)).join('\n'),
{ compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;

test('board selections reveal the settled narrow detail once, without taking back scroll', () => {
  // Run the board's real paint hook with only the viewport, detail read and unrelated hooks stubbed.
  const start = file.statements.find(node => ts.isExpressionStatement(node) && ts.isCallExpression(node.expression)
    && node.expression.expression.getText(file) === 'startView') as ts.ExpressionStatement & { expression: ts.CallExpression };
  const spec = start.expression.arguments[0] as ts.ObjectLiteralExpression;
  const afterPaint = spec.properties.find(node => node.name?.getText(file) === 'afterPaint')!;
  const local = file.statements.filter(node => ts.isVariableStatement(node) && node.declarationList.declarations.some(
    declaration => /^(revealed|pendingDetailReveal)$/.test(declaration.name.getText(file)),
  ) || ts.isFunctionDeclaration(node) && node.name?.text === 'revealBoardDetail');
  const script = ts.transpileModule(`${local.map(node => node.getText(file)).join('\n')}\nconst hooks = { ${afterPaint.getText(file)} };`,
    { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  const paints: string[] = [];
  const revealedPlans: string[] = [];
  const scroller = { scrollTop: 0 };
  let plan = { key: 'source/plan' };
  let loadState = 'loading';
  let mapState: string | null = null;
  const detail = {
    querySelector: (q: string) => q === `[data-testid="map-state"][data-state="${mapState}"]` ? {} : null,
    scrollIntoView: () => { paints.push(loadState); revealedPlans.push(plan.key); },
  };
  const vc = { ui: { selected: plan.key, reveal: 1, tab: 'progress' }, read: {}, detail: () => ({ state: loadState }) };
  const doc = { scrollingElement: scroller, hasFocus: () => true, activeElement: {} };
  const root = { querySelector: (q: string) => q === '[data-testid="plan-detail"]' ? detail : null,
    ownerDocument: doc };
  let wide = false;
  const globals = createContext({
    root, vc, window: { matchMedia: () => ({ matches: wide }) }, shell: { afterPaint() {} }, plansMenu: null,
    restoreHistoryMapFocus() {}, captures: { endPaint() {} }, caret: null, currentTask() {}, boardMap: { afterPaint() {} },
    selectedPlan: () => plan, progressTab() {}, boardFocus: null, ownerOf: () => 'store', viewChoice: { current: { pending: false } },
    isSearching: () => false, pendingTask: null,
  });
  runInContext(script, globals);
  const paint = (state: string, previousFocus = doc.activeElement) => {
    loadState = state;
    globals.pageScroll = scroller.scrollTop;
    globals.previousFocus = previousFocus;
    runInContext('hooks.afterPaint(root, vc, pageScroll, previousFocus)', globals);
  };
  const select = (key: string, tab = 'progress') => {
    plan = { key }; vc.ui.selected = key; vc.ui.tab = tab; vc.ui.reveal++;
  };

  paint('loading');
  assert.deepEqual(paints, [], 'the first (loading) paint does not consume the reveal');
  paint('ready');
  paint('ready');
  assert.deepEqual(paints, ['ready'], 'cold selection reveals once');

  vc.ui.reveal++;
  paint('ready');
  paint('ready');
  assert.deepEqual(paints, ['ready', 'ready'], 'warm selection reveals once');

  vc.ui.reveal++;
  paint('loading');
  scroller.scrollTop = 60;
  paint('ready');
  paint('ready');
  assert.equal(paints.length, 2, 'manual page scroll wins while the detail is loading');

  wide = true;
  vc.ui.reveal++;
  paint('loading');
  paint('ready');
  wide = false;
  paint('ready');
  assert.equal(paints.length, 2, 'a side-by-side selection never requests a stacked-layout scroll');

  select('source/map-plan', 'map');
  mapState = 'loading';
  paint('ready');
  assert.equal(paints.length, 2, 'a ready plan is not yet revealable while the Map has no picture');
  mapState = 'ready';
  // The old and newly restored nodes represent the same focused control across the ready paint.
  const mapFocus = doc.activeElement;
  doc.activeElement = {};
  paint('ready', mapFocus);
  paint('ready');
  assert.equal(paints.length, 3, 'the Map reveals once when its graph loads');

  select('source/focus-plan');
  paint('loading');
  // A background repaint replaces the focused node, but keeps the same logical focus.
  const previous = doc.activeElement;
  doc.activeElement = {};
  paint('loading', previous);
  doc.activeElement = {}; // the reader moves to a different control before the ready paint
  paint('ready');
  paint('ready');
  assert.equal(paints.length, 3, 'focus moved during the wait, so there is no late jump');

  select('source/superseded');
  paint('loading');
  select('source/replacement');
  paint('loading');
  paint('ready');
  paint('ready');
  assert.deepEqual(revealedPlans.slice(3), ['source/replacement'], 'only the replacement selection is revealed');

  select('source/failed', 'map');
  mapState = 'loading';
  paint('ready');
  mapState = 'error';
  paint('ready');
  paint('ready');
  assert.deepEqual(revealedPlans.slice(4), ['source/failed'], 'a map error settles the reveal exactly once');
  select('source/detail-error');
  paint('loading');
  paint('error');
  paint('ready');
  assert.equal(paints.at(-1), 'error', 'a detail error settles the reveal; recovery does not replay it');

  select('source/search-hit');
  globals.pendingTask = { key: plan.key, origin: 'search' };
  paint('loading');
  paint('ready');
  globals.pendingTask = null;
  paint('ready');
  assert.equal(revealedPlans.includes(plan.key), false, 'a search task hit leaves the scroll to the canonical task reveal');
});

class Element {
  dataset: Record<string, string> = {};
  private attrs = new Map<string, string>();
  children: Element[] = [];
  parent: Element | null = null;
  tagName: string;
  className: string;
  textContent: string;
  id = '';
  moves: Element[] = [];
  private keyDown: ((event: { key: string; preventDefault(): void }) => void) | undefined;
  classList = { add: (name: string) => { this.className += ` ${name}`; } };
  constructor(tag: string, cls = '', text = '') { this.tagName = tag; this.className = cls; this.textContent = text; }
  get childNodes() { return this.children; }
  get firstChild() { return this.children[0] ?? null; }
  get nextSibling(): Element | null { return this.parent?.children[this.parent.children.indexOf(this) + 1] ?? null; }
  get attributes() { return [...this.attrs].map(([name, value]) => ({ name, value })); }
  get isConnected(): boolean { return this.tagName === 'root' || !!this.parent?.isConnected; }
  hasAttribute(name: string) { return this.attrs.has(name); }
  setAttribute(name: string, value: string) { this.attrs.set(name, value); }
  getAttribute(name: string) { return this.attrs.get(name) ?? null; }
  removeAttribute(name: string) { this.attrs.delete(name); }
  append(...nodes: Element[]) { for (const node of nodes) this.insertBefore(node, null); }
  addEventListener(event: string, callback: NonNullable<Element['keyDown']>) { if (event === 'keydown') this.keyDown = callback; }
  key(key: string) { this.keyDown?.({ key, preventDefault() {} }); }
  scrollIntoView() {}
  prepend(node: Element) { this.insertBefore(node, this.firstChild); }
  insertBefore(node: Element, before: Element | null) {
    this.moves.push(node);
    node.remove(); this.children.splice(before ? this.children.indexOf(before) : this.children.length, 0, node); node.parent = this;
  }
  moveBefore(node: Element, before: Element | null) { this.insertBefore(node, before); }
  replaceChild(node: Element, old: Element) { this.insertBefore(node, old); old.remove(); }
  replaceWith(node: Element) { this.parent?.replaceChild(node, this); }
  remove() { if (this.parent) this.parent.children.splice(this.parent.children.indexOf(this), 1); this.parent = null; }
  cloneNode() { const node = new Element(this.tagName, this.className); node.dataset = { ...this.dataset }; return node; }
  querySelector(q: string) { return this.querySelectorAll(q)[0] ?? null; }
  querySelectorAll(q: string): Element[] {
    const selectors = q.split(/\s*,\s*/).map(part => /^(\.[a-z-]+)?(?:\[([a-z-]+)(?:="([^"]+)")?\])?$/.exec(part));
    const matches = (n: Element) => selectors.some(selector => {
      if (!selector) return false;
      const [, cls, attr, value] = selector;
      return (!cls || n.className.split(' ').includes(cls.slice(1))) && (!attr || (attr.startsWith('data-') ? (() => {
        const data = n.dataset[attr.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase())];
        return value === undefined ? data !== undefined : data === value;
      })() : n.getAttribute(attr) === value));
    });
    return this.children.flatMap(n => [...(matches(n) ? [n] : []), ...n.querySelectorAll(q)]);
  }
}

test('recent-first reorder retains the selected board option, updates decoration, and drives SDK keys in the new order', t => {
  const sdkGlobals = {
    document: { getElementById: () => new Element('style'), createElement: (tag: string) => new Element(tag) },
    HTMLElement: Element, HTMLStyleElement: Element,
  };
  Object.assign(globalThis, sdkGlobals);
  t.after(() => { for (const key in sdkGlobals) Reflect.deleteProperty(globalThis, key); });
  const env = { locale: 'en', now: Date.parse('2026-01-01T00:00:00Z'), boundSource: 'alpha', unverifiedSources: new Set(), live: EMPTY_LIVE };
  const p = { key: 'alpha/P', id: 'P', sourceId: 'alpha', title: 'Sample plan', directory: '/fixture',
    ownerSessionId: 'S', lifecycle: 'active', revision: 1, reportedAt: '2026-01-01T00:00:00.000Z',
    counts: { done: 1, total: 5, remaining: 4, skipped: 0 }, working: ['B'] };
  const other = { ...p, key: 'beta/P', sourceId: 'beta', title: 'Other plan' };
  let mounted = 0, quietTimes = 0;
  let options: Parameters<typeof mountList>[1]['items'] = [];
  const globals = createContext({
    HTMLElement: Element, summarize, quietDays, coverageFor, liveLabel,
    board: { key: 'reading' }, rowReading: '', rowCache: new Map(), rowPlaces: new Map(), rowPlans: new Map(),
    frame: { env }, selection: { mode: false }, env, plans: [p],
    copy: () => ({ inProgress: 'In progress', active: 'Active', other: 'Other setup' }), el: (tag: string, cls: string, text: string) => new Element(tag, cls, text),
    trusted: () => true, placeOf: (p: { directory: string }) => ({ worktreeLabel: p.directory }),
    recordedLabel: () => (id: string) => `${id} session`,
    statusMark: (kind: string, { className, label }: { className: string; label: string }) =>
      Object.assign(new Element('span', className, label), { dataset: { status: kind } }),
    quietAge: (p: { lifecycle: string; reportedAt: string }) => {
      const days = quietDays(p, env.now);
      if (days === null) return null;
      quietTimes++;
      return Object.assign(new Element('time', '', `${days} days quiet`), {
        dataset: { testid: 'quiet-plan-age' }, dateTime: p.reportedAt, title: p.reportedAt,
      });
    },
    paintRowAttention: () => {},
    segmentedBar: (s: { working: number }) => new Element('div', '', String(s.working)),
    mountList: (holder: Element, props: Parameters<typeof mountList>[1]) => {
      mounted++;
      options = props.items;
      return mountList(holder as unknown as HTMLElement, props);
    },
  });
  runInContext(code, globals);
  const paint = (plans: typeof p[], selectedPlan: typeof p | null) => {
    Object.assign(globals, { plans, selectedPlan, rowPlans: new Map(plans.map(p => [p.key, p])) });
    const root = new Element('main'), nav = new Element('nav', 'ap-plan-list');
    nav.dataset.boardReading = 'reading'; nav.dataset.retainKey = 'plan-list';
    nav.append(runInContext('planRows(plans, selectedPlan, env, () => {}, "Plans in Alpha", "project-alpha-current")', globals));
    root.append(nav);
    return root;
  };
  const mount = new Element('root'), before = paint([other, p], p);
  mount.append(before);
  const listbox = before.querySelector('[role="listbox"]')!;
  const [otherOption, option] = before.querySelectorAll('[role="option"]');
  listbox.moves.length = 0;
  const name = (node: Element): string => node.getAttribute('aria-hidden') === 'true' ? '' : [node.textContent, ...node.children.map(name)].filter(Boolean).join(' ');
  const priorName = name(option);
  const reconcile = (next: Element): Element => {
    mount.append(next);
    globals.before = before; globals.next = next;
    const settled = runInContext('retainBoardList(before, next)', globals);
    next.remove();
    return settled;
  };
  const revised = { ...p, revision: 2, working: ['B', 'C'] };
  const settled = reconcile(paint([revised, other], revised));
  assert.equal(settled.querySelector('[role="listbox"]'), listbox);
  assert.equal(settled.querySelector('[role="option"]'), option, 'the selected option remains connected');
  assert.equal(listbox.isConnected && option.isConnected, true);
  assert.deepEqual(listbox.querySelectorAll('[role="option"]'), [option, otherOption], 'recency still determines row order');
  assert.equal(option.getAttribute('aria-selected'), 'true');
  assert.equal(option.getAttribute('aria-current'), null);
  assert.equal(listbox.getAttribute('aria-activedescendant'), option.id);
  assert.equal(name(option), priorName);
  assert.equal(option.dataset.revision, '2');
  assert.equal(option.querySelector('.ap-mini-bar')?.textContent, '2');
  assert.equal(mounted, 1, 'refresh does not mount a competing selected option even temporarily');
  assert.deepEqual(listbox.moves, [otherOption], 'reordering only moves the other option, not the selected row');

  listbox.key('ArrowDown');
  assert.equal(listbox.getAttribute('aria-activedescendant'), otherOption.id, 'the existing SDK keyboard closure follows the new order');
  listbox.key('ArrowUp');
  assert.equal(listbox.getAttribute('aria-activedescendant'), option.id);

  const advanced = { ...revised, revision: 3, counts: { ...p.counts, done: 2, total: 6 }, working: [], directory: '/next', ownerSessionId: 'M' };
  const afterCounts = reconcile(paint([advanced, other], advanced));
  assert.equal(afterCounts.querySelector('[role="listbox"]'), listbox);
  assert.equal(afterCounts.querySelector('[role="option"]'), option);
  assert.equal(option.getAttribute('aria-selected'), 'true');
  assert.equal(option.querySelector('.oc-sdk-row-meta')?.textContent, '2/6');
  assert.equal(options[0].meta, '2/6');
  assert.match(name(option), /Active.*\/next.*M session/);
  assert.equal(mounted, 1);

  env.now = Date.parse('2026-01-09T00:00:00Z');
  reconcile(paint([advanced, other], advanced));
  const quiet = option.querySelector('[data-testid="quiet-plan-age"]')!;
  assert.equal(quiet.textContent, '8 days quiet');
  assert.equal(quiet.nextSibling, option.querySelector('.ap-mini-bar'), 'quiet age precedes the bar and context');
  const initialTimes = quietTimes;
  reconcile(paint([advanced, other], advanced));
  assert.equal(quietTimes, initialTimes, 'an unchanged quiet age does not rebuild time elements');
  env.now = Date.parse('2026-01-10T00:00:00Z');
  reconcile(paint([advanced, other], advanced));
  assert.equal(option.querySelector('[data-testid="quiet-plan-age"]'), quiet);
  assert.equal(quiet.textContent, '9 days quiet', 'a changed quiet day still updates the spoken text');

  const renamed = { ...advanced, title: 'Renamed plan' };
  const changed = reconcile(paint([renamed, other], other)).querySelectorAll('[role="option"]');
  assert.match(name(changed[0]), /Renamed plan/);
  assert.equal(changed[0].getAttribute('aria-selected'), 'false');
  assert.equal(changed[1].getAttribute('aria-selected'), 'true', 'a real selection change still takes effect');
});
