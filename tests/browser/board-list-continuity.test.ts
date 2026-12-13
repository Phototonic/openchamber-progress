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
