import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import * as format from '../../ui/shared/format.ts';
import * as model from '../../ui/shared/model.ts';
import * as interaction from '../../ui/shared/dependency-map-interaction.ts';
import { DependencyMapLayout } from '../../ui/shared/dependency-map-layout.ts';
import { deriveDependencies } from '../../ui/shared/dependency-derivation.ts';
import { graphItems } from '../../shared/plan-graph.ts';
import { resolveLanguage } from '../../ui/shared/i18n.ts';
import { childPlanProgressModules } from './child-plan-progress-modules.ts';

// Execute the production renderer without SDK widgets or a browser. The element
// model exercises attribute writes and node reuse, not browser focus or AX events.
function harness() {
  const nodes: Element[] = [], speech: string[] = [], timers: (() => void)[] = [];
  class Element {
    dataset = {} as Record<string, string>;
    style = { setProperty() {} };
    childNodes: (Element | string)[] = [];
    parentElement: Element | null = null;
    attributes = Object.assign({} as Record<string, string>, {
      *[Symbol.iterator](): IterableIterator<{ name: string; value: string }> {
        for (const [name, value] of Object.entries(this)) yield { name, value: String(value) };
      },
    });
    ownerDocument = document;
    isConnected = true;
    clientWidth = 0;
    clientHeight = 0;
    constructor(tag: string, className = '', text = '') { this.tag = tag; this.className = className; this.text = text; }
    tag: string;
    className: string;
    private text: string;
    private listeners = new Map<string, () => void>();
    get innerHTML(): string { return this.childNodes.map(n => typeof n === 'string' ? n : `${n.className}|${n.textContent}|${n.innerHTML}`).join(); }
    get textContent(): string { return this.text; }
    set textContent(value: string) { this.text = value; if (this.dataset.testid === 'map-announcer') speech.push(value); }
    append(...children: (Element | string)[]) { for (const n of children) { if (n instanceof Element) { n.remove(); n.parentElement = this; } this.childNodes.push(n); } }
    prepend(...children: Element[]) { for (const n of children.reverse()) this.moveBefore(n, this.firstChild as Element); }
    replaceChildren(...children: Element[]) { this.childNodes = []; this.append(...children); }
    get firstChild() { return this.childNodes[0]; }
    insertBefore(child: Element, before: Element) { this.moveBefore(child, before); }
    moveBefore(child: Element, before: Element | undefined) {
      child.remove(); child.parentElement = this;
      this.childNodes.splice(before ? this.childNodes.indexOf(before) : this.childNodes.length, 0, child);
    }
    remove() {
      if (this.parentElement) this.parentElement.childNodes.splice(this.parentElement.childNodes.indexOf(this), 1);
      this.parentElement = null;
    }
    contains(n: Element): boolean { return this === n || this.childNodes.some(c => c instanceof Element && c.contains(n)); }
    setAttribute(key: string, value: string) { this.attributes[key] = value; }
    getAttribute(key: string) { return this.attributes[key] ?? null; }
    hasAttribute(key: string) { return this.getAttribute(key) !== null; }
    removeAttribute(key: string) { delete this.attributes[key]; }
    toggleAttribute() {}
    addEventListener(type: string, listener: () => void) { this.listeners.set(type, listener); }
    removeEventListener() {}
    blur() { document.activeElement = null; this.listeners.get('blur')?.(); this.listeners.delete('blur'); }
    getBoundingClientRect() { return { top: 0 }; }
    matches(q: string) {
      if (q === '.ap-map-card') return this.className === 'ap-map-card';
      if (q === '.ap-map-card[aria-current="true"]') return this.className === 'ap-map-card' && this.getAttribute('aria-current') === 'true';
      if (q === '[data-map-identity]') return !!this.dataset.mapIdentity;
      const attr = q.match(/^\.(ap-map-card)\[data-task="([^"]+)"\]$|^\[data-testid="([^"]+)"\]$/);
      return !!attr && (attr[1] ? this.className === attr[1] && this.dataset.task === attr[2] : this.dataset.testid === attr[3]);
    }
    closest(q: string): Element | null { return this.matches(q) ? this : this.parentElement?.closest(q) ?? null; }
    querySelector(q: string): Element | null {
      for (const n of this.childNodes) if (n instanceof Element) { const found = n.matches(q) ? n : n.querySelector(q); if (found) return found; }
      return null;
    }
    querySelectorAll(q: string): Element[] {
      return this.childNodes.flatMap(n => n instanceof Element ? [...(n.matches(q) ? [n] : []), ...n.querySelectorAll(q)] : []);
    }
  }
  const el = (tag: string, className = '', text = '') => { const node = new Element(tag, className, text); nodes.push(node); return node; };
  const document = {
    head: { querySelector: () => ({}) }, addEventListener() {}, removeEventListener() {}, hasFocus: () => true,
    createElement: el, createElementNS: (_: string, tag: string) => el(tag), activeElement: null as Element | null,
    body: null as unknown as Element, querySelector(q: string) { return this.body.querySelector(q); },
  };
  document.body = el('body');
  const exports: any = {};
  const js = ts.transpileModule(readFileSync(new URL('../../ui/shared/dependency-map-view.ts', import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  runInNewContext(`${js}\nexports.mapCount = mapCount;`, {
    exports, document, queueMicrotask: () => {}, HTMLButtonElement: Element, CSS: { escape: (s: string) => s },
    setTimeout(fn: () => void) { timers.push(fn); return timers.length; }, clearTimeout() {}, requestAnimationFrame: () => 1,
    require: (path: string) => {
      if (path === './format.ts') return format;
      if (path === './model.ts') return model;
      if (path === './dependency-map-interaction.ts') return interaction;
      if (path === './i18n.ts') return { resolveLanguage };
      if (path === './components.ts') return {
        el, testid: (node: any, id: string) => { node.dataset.testid = id; return node; },
        lifecycleBadge: () => el('span'), button: (parent: any) => { const node = el('span'); parent.append(node); return node; },
      };
      return childPlanProgressModules[path] ?? {};
    },
  });
  return { exports, nodes, el, document, speech, flushSpeech: () => { for (const fn of timers.splice(0)) fn(); }, host: el('main') };
}

for (const language of ['ru', 'en'] as const)
  for (const [n, kind, ru, en] of [[1000, 'task', 'задач', 'tasks'], [11000, 'arrow', 'стрелок', 'arrows']] as const)
    test(`${language}: actual map count formats ${n} ${kind} without changing English`, () => {
      const { exports } = harness();
      const number = language === 'ru' ? new Intl.NumberFormat('ru').format(n) : String(n);
      assert.equal(exports.mapCount(n, kind, language), `${number} ${language === 'ru' ? ru : en}`);
    });

for (const language of ['ru', 'en'] as const) for (const status of ['working', 'pending', 'blocked'] as const)
  test(`${language}: map region localizes 1000 without a redundant visible stat row; revision stays raw`, () => {
    const { exports, nodes, host } = harness();
    const items = Array.from({ length: 1000 }, (_, n) => ({ id: `task-${n}`, title: `Task ${n}`, kind: 'task', status, dependencies: [] }));
    const tasks = new Map(items.map(item => [item.id, { group: status === 'pending' ? 'ready' : status, unlocksNext: [] }]));
    const plan = { key: 'plan', title: 'Recorded title', lifecycle: 'active', counts: { total: 1000, [status]: 1000 } };
    exports.createDependencyMapView().render(host, {
      language, state: 'ready', current: true, frame: 'board', layout: null, facts: { tasks },
      picture: { detail: { plan, detail: { items } }, graph: { revision: 11000 } },
      status: 'all', group: null, selected: null,
    });
    assert.equal(nodes.some(node => node.dataset.testid === 'map-summary'), false);
    const region = nodes.find(node => node.dataset.testid === 'map-region');
    assert.ok(region);
    assert.ok(region.attributes['aria-label'].includes(language === 'ru' ? '1\u00a0000' : '1000'));
    assert.equal(region.dataset.revision, '11000');
    const hidden = nodes.find(node => node.dataset.testid === 'map-hidden');
    assert.ok(hidden);
    assert.equal(hidden.textContent, language === 'ru' ? 'Показаны все: 1\u00a0000 задач.' : 'Showing all 1000 tasks.');
  });

for (const release of ['blur', 'select', 'inactive'] as const)
test(`a focused plan card keeps its name and node through a quiet revision; description released by ${release}`, () => {
  const { exports, el, document, speech, flushSpeech } = harness();
  const view = exports.createDependencyMapView();
  const c = new interaction.DependencyMapInteraction(command => view.command(command));
  const items: model.ItemView[] = [
    { id: 'B', title: 'Write release notes', kind: 'task', status: 'working', dependencies: [] },
    { id: 'C', title: 'Check screenshots', kind: 'task', status: 'pending', dependencies: [] },
    { id: 'D', title: 'Publish release notes', kind: 'task', status: 'pending', dependencies: ['B'] },
    { id: 'E', title: 'Publish screenshots', kind: 'task', status: 'pending', dependencies: ['B', 'C'] },
  ];
  const layout = new DependencyMapLayout().compute(graphItems(items), { width: 220, height: 100, columnGap: 70, rowGap: 25 }, 600);
  const binding = { state: () => c.value };
  const identity = 'same-reading';
  const reconcile = (items: model.ItemView[], current: boolean) => c.reconcile({
    identity, items, layout, current, guidance: current, working: [], ready: [], viewport: { width: 600, height: 400 }, status: 'all',
  });
  c.identify(identity); c.enter(false); reconcile(items, true);
  function paint(items: model.ItemView[], revision: number, current: boolean) {
    const root = el('main'), facts = deriveDependencies(graphItems(items));
    assert.equal(facts.state, 'valid');
    view.render(root, {
      state: current ? 'ready' : 'updating', current, frame: 'board', layout, facts, interaction: binding,
      picture: { detail: { plan: { key: 'plan', title: 'Release', lifecycle: 'active' }, detail: { items } }, graph: { revision } },
      status: 'all', group: null, selected: c.value.selected,
    });
    return root;
  }
  const old = paint(items, 1, true);
  const focused = old.querySelector('[data-testid="map-card-B"]')!;
  document.activeElement = focused;
  c.focusOwner(true); c.dispatch({ type: 'canvas-focus', id: 'B' });
  c.dispatch({ type: 'select', id: 'B' });
  let before = paint(items, 1, true);
  exports.preserveMapFocus(old, before);
  flushSpeech();
  assert.match(speech.at(-1) ?? '', /^Write release notes\..*Unlocks 1 task\./, 'selection without a focus move includes unlocks');
  speech.length = 0;
  const name = focused.getAttribute('aria-label');
  assert.match(name ?? '', /Write release notes\. In progress\./);
  assert.equal(focused.getAttribute('aria-description'), 'Unlocks 1 task.');
  // The element model only matches test IDs, so walk the Dependents section for its unlock row.
  const walk = (n: any): any[] => n.childNodes.flatMap((c: any) => typeof c === 'string' ? [] : [c, ...walk(c)]);
  const unlockRow = (root: any) => { const s = root.querySelector('[data-testid="map-dependents"]'); return s ? walk(s).find(n => n.tag === 'li' && 'unlocks' in n.dataset) : undefined; };
  const row = unlockRow(before);
  assert.ok(row, 'the unlocked dependent is marked on its own row');
  assert.ok(walk(row).some(n => n.childNodes.includes('Ready after this')), 'its short line says it is ready after this task');
  const revised = items.map(item => item.id === 'C' ? { ...item, status: 'working' as const } : item);
  for (const [rows, revision, current] of [[items, 1, false], [revised, 2, true], [revised, 2, true]] as const) {
    reconcile(rows, current);
    const next = paint(rows, revision, current);
    exports.preserveMapFocus(before, next);
    assert.equal(next.querySelector('[data-testid="map-card-B"]'), focused);
    assert.equal(document.activeElement, focused);
    assert.equal(focused.getAttribute('aria-label'), name, 'the name must not flicker even on the Updating paint');
    assert.equal(focused.getAttribute('aria-description'), null, 'remove stale guidance and defer its return while focus stays put');
    assert.equal(!!unlockRow(next), current, 'the inspector must not show stale unlocks');
    flushSpeech();
    assert.deepEqual(speech, []);
    before = next;
  }
  const changed = revised.map(item => item.id === 'C' ? { ...item, status: 'done' as const } : item);
  reconcile(changed, true);
  if (release === 'inactive') document.hasFocus = () => false;
  const current = paint(changed, 3, true);
  exports.preserveMapFocus(before, current);
  if (release !== 'inactive') assert.equal(focused.getAttribute('aria-description'), null);
  if (release === 'blur') focused.blur();
  if (release === 'select') {
    c.dispatch({ type: 'select', id: 'C' });
    assert.equal(focused.getAttribute('aria-description'), null, 'selecting another card must not restore the description while the old card is focused');
    flushSpeech();
    speech.length = 0;
    c.dispatch({ type: 'select', id: 'B' });
    flushSpeech();
    assert.equal(speech.length, 1);
    assert.equal(speech[0].match(/Unlocks 2 tasks\./g)?.length, 1, 'an explicit selection includes the latest unlock count exactly once');
  }
  assert.equal(focused.getAttribute('aria-description'), 'Unlocks 2 tasks.', 'release applies the latest count, not the first deferred count');
  assert.equal(current.querySelector('[data-testid="map-card-C"]')?.getAttribute('aria-description'), null, 'the description belongs to B only');
});

for (const [status, word, staleWord] of [['pending', 'Ready', 'Not started'], ['blocked', 'Needs you', 'Blocked']] as const)
test(`an Updating paint does not rename the focused ${word} card`, () => {
  const { exports, el, document } = harness();
  const view = exports.createDependencyMapView();
  const c = new interaction.DependencyMapInteraction(() => {});
  const item: model.ItemView = {
    id: 'A', title: 'Review the release', kind: 'task', status, dependencies: [],
    reportedBlocker: { state: 'reported', category: 'decision', reporterSessionId: 'main', attributedSessionId: 'main',
      reason: null, nextAction: null, mode: 'direct', reportedRevision: 1, reportedAt: '2026-01-01T00:00:00Z' },
  };
  const plan = { key: 'plan', title: 'Release', lifecycle: 'active', sourceId: 'alpha', ownerSessionId: 'main', mainSessionKind: 'top-level' };
  const layout = new DependencyMapLayout().compute(graphItems([item]), { width: 220, height: 100, columnGap: 70, rowGap: 25 }, 600);
  c.identify('reading');
  function paint(current: boolean, row = item) {
    const root = el('main');
    view.render(root, {
      state: current ? 'ready' : 'updating', current, frame: 'board', layout, facts: deriveDependencies(graphItems([row])), interaction: { state: () => c.value },
      picture: { detail: { plan, detail: { items: [row] }, snapshot: { identity: { binding: { sourceId: 'alpha', verified: true } } } }, graph: { revision: 1 } },
      status: 'all', group: null, selected: null,
    });
    return root;
  }
  const hook = '[data-testid="map-card-A"]';
  const before = paint(true), card = before.querySelector(hook)!;
  const name = card.getAttribute('aria-label')!;
  assert.ok(name.includes(`. ${word}.`), name);
  document.activeElement = card;
  const updating = paint(false);
  assert.ok(updating.querySelector(hook)?.getAttribute('aria-label')?.includes(`. ${staleWord}.`));
  exports.preserveMapFocus(before, updating);
  assert.equal(updating.querySelector(hook), card);
  assert.equal(card.getAttribute('aria-label'), name);
  const current = paint(true);
  exports.preserveMapFocus(updating, current);
  card.blur();
  assert.equal(card.getAttribute('aria-label'), name, 'blur cannot restore a retired Updating name after a current paint');
  document.activeElement = card;
  const secondUpdate = paint(false);
  exports.preserveMapFocus(current, secondUpdate);
  card.blur();
  assert.ok(card.getAttribute('aria-label')?.includes(`. ${staleWord}.`), 'the named fallback is available once focus leaves');
  document.activeElement = card;
  const settled = paint(true, { ...item, status: 'done' });
  exports.preserveMapFocus(secondUpdate, settled);
  assert.ok(card.getAttribute('aria-label')?.includes('. Done.'), 'a real change in a current picture replaces the old name');
});
