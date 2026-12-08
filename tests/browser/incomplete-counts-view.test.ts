import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import * as counts from '../../ui/shared/incomplete-counts.ts';
import * as i18n from '../../ui/shared/i18n.ts';
import * as format from '../../ui/shared/format.ts';
import { EARLIER_STEP } from '../../ui/shared/subagents.ts';
import { DeviceViewState } from '../../ui/shared/device-view-state.ts';
import { scopeInbox } from '../../ui/shared/inbox.ts';
import type { LanguageStorageValue } from '../../ui/shared/language.ts';

class Node {
  dataset: Record<string, string> = {};
  attrs: Record<string, string> = {};
  children: (Node | string)[] = [];
  parent: Node | null = null;
  handlers = new Map<string, () => void>();
  style = { setProperty() {} };
  tag: string;
  className: string;
  constructor(tag = 'div', className = '', text = '') { this.tag = tag; this.className = className; if (text) this.children.push(text); }
  append(...children: (Node | string)[]) { this.children.push(...children); for (const n of children) if (n instanceof Node) n.parent = this; }
  setAttribute(key: string, value: string) { this.attrs[key] = value; }
  addEventListener(name: string, fn: () => void) { this.handlers.set(name, fn); }
  get textContent(): string { return this.children.map(n => typeof n === 'string' ? n : n.textContent).join(''); }
  set textContent(text: string) { this.children = [text]; }
  get childElementCount() { return this.children.filter(n => n instanceof Node).length; }
  contains(n: Node): boolean { return this === n || this.children.some(c => c instanceof Node && c.contains(n)); }
  matches(selector: string): boolean { return selector.split(',').some(s => s === this.tag || (s === '[data-count-scope]' ? this.dataset.countScope !== undefined : s === `[data-testid="${this.dataset.testid}"]`)); }
  closest(selector: string): Node | null { return this.matches(selector) ? this : this.parent?.closest(selector) ?? null; }
  querySelector(selector: string): Node | null {
    for (const child of this.children) if (child instanceof Node) {
      if (child.matches(selector)) return child;
      const found = child.querySelector(selector); if (found) return found;
    }
    return null;
  }
  hook(id: string) { return this.querySelector(`[data-testid="${id}"]`); }
}
const components = {
  ATTENTION_HOOKS: { inbox: 'needs-you-inbox', count: 'needs-you-count', alsoBlocked: 'also-blocked' },
  el: (tag: string, cls = '', text = '') => new Node(tag, cls, text),
  testid: (node: Node, id: string) => { node.dataset.testid = id; return node; },
  button: (parent: Node, id: string, text: string) => {
    const wrapper = new Node(), button = new Node('button', '', text);
    wrapper.dataset.testid = id; wrapper.append(button); parent.append(wrapper); return wrapper;
  },
};
function load(file: string, extra = '', overrides: Record<string, unknown> = {}) {
  const exports: any = {};
  const imports: Record<string, unknown> = {
    './components.ts': components, './i18n.ts': i18n, './incomplete-counts.ts': counts,
    './subagents.ts': { EARLIER_STEP }, './format.ts': { ...format, absoluteTime: () => 'a known time' },
    './inbox.ts': { scopeInbox }, ...overrides,
  };
  const code = ts.transpileModule(readFileSync(new URL(`../../ui/shared/${file}.ts`, import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  runInNewContext(code + extra, { exports, require: (name: string) => imports[name] ?? {},
    document: { body: new Node('body'), addEventListener() {} }, requestAnimationFrame() {} });
  return exports;
}

test('Retry targets the failed source, independently of normal Load more priority', () => {
  const { IncompleteCounts } = load('incomplete-counts-view');
  for (const failure of ['page', 'history', 'recovery', 'inbox']) {
    const calls: string[] = [];
    const root = new Node();
    const runs = {
      read: { readAt: 1000, capture: {}, recovery: { state: failure === 'recovery' ? 'failed' : 'partial', reason: 'budget' } },
      pageError: failure === 'page', historyRequestFailed: failure === 'history', hasMore: true,
      loadMore: () => calls.push('page'), retryHistory: () => calls.push('history'),
    };
    const inbox = { model: { moreFailed: failure === 'inbox', canContinue: true },
      more: () => calls.push('inbox-more'), retry: () => calls.push('inbox-retry') };
    new IncompleteCounts(() => {}).paint(root, {
      facts: { ...counts.emptyCountFacts(), reasons: ['history-not-loaded'] }, store: 'example', surface: 'panel',
      device: null, runs, inbox, locale: 'en', lastGoodAt: null, refresh: 1,
    });
    root.hook('incomplete-counts-retry')!.handlers.get('click')!();
    assert.deepEqual(calls, [failure === 'page' ? 'page' : failure === 'inbox' ? 'inbox-retry' : 'history'], failure);
  }
});

test('Work Status keeps a failed-page explanation beside its working pagination action', () => {
  const { recordsNode } = load('census-view', '\nexports.recordsNode = recordsNode;');
  let retries = 0;
  const roster = { earlier: [], earlierTotal: 1, canPage: true, recorded: true, notes: [], featured: [] };
  const runs = { pageError: true, continuation: true, showMore: () => retries++ };
  const status = recordsNode(roster, { surface: 'status', env: { locale: 'en' }, runs }, []);
  assert.match(status.textContent, /Couldn’t load more sub-agents; try again/, 'a failed page is not silent on the indicator-free surface');
  status.hook('subagent-more').handlers.get('click')();
  assert.equal(retries, 1);
  const panel = recordsNode(roster, { surface: 'panel', env: { locale: 'en' }, runs }, []);
  assert.doesNotMatch(panel.textContent, /Couldn’t load more sub-agents; try again/, 'rail uses its separate indicator retry line');
});

test('an empty records disclosure with a continuation never labels zero with a plus', () => {
  const { recordsNode } = load('census-view', '\nexports.recordsNode = recordsNode;');
  for (const locale of ['en', 'ru', 'zh-CN']) {
    const roster = { earlier: [], earlierTotal: 0, canPage: true, recorded: true, notes: [{ kind: 'history-partial' }], featured: [] };
    const runs = { continuation: true, showMore() {} };
    const node = recordsNode(roster, { surface: 'panel', env: { locale }, runs }, []);
    assert.ok(node);
    assert.doesNotMatch(node.textContent, /\b0\+/);
  }
});

test('a section of idle-only rows still leads with the nothing-running words, on rail and board', () => {
  // Task-linked host children that are idle (complete coverage) or whose current activity is
  // unavailable (incomplete coverage), with no recorded runs: rows but no count part at all.
  const idle = { key: 'C1', depth: 1, sessionId: 'C1', title: 'Title C1', agent: 'general', openable: false,
    ran: { kind: 'idle', label: 'Idle', time: null, duration: null }, now: null };
  const unavailable = { ...idle, ran: { ...idle.ran, kind: 'unknown', label: 'Current activity unavailable' } };
  for (const [row, livePartial, words] of [[idle, false, 'Nothing running now'], [unavailable, true, 'None seen running']] as const)
    for (const surface of ['panel', 'page'] as const) {
      const roster = { featured: [row], earlier: [], earlierTotal: 0, summary: [], livePartial, recorded: false, soFar: false,
        hostTruncated: false, notes: [], canPage: false };
      const { subagentsBlock } = load('census-view', '', {
        './subagents.ts': { EARLIER_STEP, rosterFor: () => roster },
        './components.ts': { ...components, info: () => new Node('span'), age: () => new Node('time') },
        './primitives.ts': { icon: () => new Node('span') },
      });
      const section = subagentsBlock({ surface, plan: { sourceId: 'example', id: 'plan' }, currentSession: 'A', env: { locale: 'en' }, runs: null });
      const label = `${surface}, ${livePartial ? 'incomplete' : 'complete'} coverage`;
      assert.ok(section, label);
      const head = section.children.find((n: Node | string) => n instanceof Node && n.className === 'ap-census-head');
      const line = head?.hook('subagent-count');
      assert.ok(line, `${label}: the lead line exists`);
      assert.deepEqual(line.children.map((n: Node) => [n.dataset.kind, n.textContent]), [['none', words]], label);
      assert.ok(section.hook('observed-more')?.hook('subagent-row-C1'), `${label}: the idle row stays in Show more`);
      assert.equal(section.hook('subagent-count-more'), null, `${label}: no empty tucked line`);
    }
});

test('collapsed board inbox retains its count and region and rebuilds cards from the latest reading on reopen', () => {
  const { inboxSection, CompactInbox } = load('inbox-view');
  const row = (title: string) => ({ rowKey: title, planKey: 'p', plan: 'p', planTitle: 'Plan',
    task: { id: title, title }, blocker: { state: 'absent' }, revision: 1 });
  const state = new CompactInbox();
  let rows = [row('First request')], busy = false;
  const paint = () => {
    const triggerMount = new Node();
    const panel = { model: { availability: 'ready', needsYou: rows, alsoBlocked: [], counts: { needsYou: rows.length, alsoBlocked: 0 },
      complete: true, loadingMore: busy } };
    const box = inboxSection(panel, { locale: 'en' }, { surface: 'page', state, identity: 'reading', stale: null,
      keys: new Set(), scopeComplete: true, plans: [], triggerMount, changed() {} });
    const toggle = triggerMount.hook('needs-you-toggle')!;
    assert.equal(toggle.attrs['aria-controls'], box.id);
    return { box, toggle, count: triggerMount.hook('needs-you-count')!, click: toggle.handlers.get('click')! };
  };
  let view = paint();
  assert.equal(view.toggle.attrs['aria-expanded'], 'false');
  assert.ok(view.box.hidden);
  assert.equal(view.box.childElementCount, 0);
  assert.equal(view.count.textContent, '1');
  view.click();
  view = paint();
  assert.equal(view.toggle.attrs['aria-expanded'], 'true');
  assert.ok(view.box.hook('needs-you-open-First request'));
  view.click();
  rows = [row('New request'), row('Another request')]; busy = true;
  view = paint();
  assert.equal(view.box.childElementCount, 0);
  assert.equal(view.count.textContent, '2');
  assert.equal(view.count.attrs['aria-busy'], 'true');
  view.click();
  view = paint();
  assert.ok(view.box.hook('needs-you-open-New request'));
  assert.ok(view.box.hook('needs-you-open-Another request'));
  assert.equal(view.box.hook('needs-you-open-First request'), null);
});

test('retained other-blocked rows with no count-authoritative rows keep access, not a zero count', () => {
  const { inboxSection, CompactInbox } = load('inbox-view');
  for (const locale of ['en', 'ru', 'zh-CN']) {
    const state = new CompactInbox(); state.expanded = true;
    const panel = { model: { availability: 'ready', needsYou: [], alsoBlocked: [{ planKey: 'other' }],
      counts: { needsYou: 0, alsoBlocked: 0 }, complete: false }, storeId: 'example' };
    const node = inboxSection(panel, { locale }, { state, surface: 'panel', keys: new Set(['other']), scopeComplete: true,
      identity: 'example', stale: null, changed() {}, plans: [] });
    assert.equal(node.hook('needs-you-count'), null);
    assert.ok(node.hook('also-blocked'), 'retained blocked work stays reachable');
    assert.doesNotMatch(node.textContent, /\b0\+/);
  }
});

test('board Needs you entry shows no number or badge for a zero, complete or incomplete, and keeps positive states', () => {
  const { inboxSection, CompactInbox } = load('inbox-view');
  const row = (title: string) => ({ rowKey: title, planKey: 'p', plan: 'p', planTitle: 'Plan',
    task: { id: title, title }, blocker: { state: 'absent' }, revision: 1 });
  const paint = (surface: 'page' | 'panel', rows: any[], complete: boolean, locale = 'en') => {
    const triggerMount = new Node();
    const panel = { model: { availability: 'ready', needsYou: rows, alsoBlocked: [], counts: { needsYou: rows.length, alsoBlocked: 0 }, complete }, storeId: 'example' };
    const box = inboxSection(panel, { locale }, { surface, state: new CompactInbox(), identity: 'reading', stale: null,
      keys: new Set(['p']), scopeComplete: true, plans: [], triggerMount, changed() {} });
    return { box, mount: triggerMount, count: triggerMount.hook('needs-you-count') };
  };
  for (const locale of ['en', 'ru', 'zh-CN']) {
    for (const complete of [true, false]) {
      const view = paint('page', [], complete, locale);
      assert.equal(view.count, null, `board ${locale} ${complete ? 'complete' : 'incomplete'} zero has no badge`);
      assert.doesNotMatch(view.mount.textContent, /\b0\+?/);
      assert.ok(view.mount.hook('needs-you-toggle'), 'the entry itself stays reachable');
    }
  }
  assert.equal(paint('panel', [], true).count, null, 'rail complete zero has no badge');
  const exact = paint('page', [row('First request')], true).count!;
  assert.equal(exact.textContent, '1'); assert.equal(exact.dataset.exact, 'true');
  const plus = paint('page', [row('First request')], false).count!;
  assert.equal(plus.textContent, '1+'); assert.equal(plus.dataset.exact, 'false');
});

test('removed count controls capture scope from the painted main, not its mount', () => {
  const { coverageFocus, coverageLanding } = load('app', '\nexports.coverageFocus = coverageFocus; exports.coverageLanding = coverageLanding;');
  const mount = new Node(), main = new Node('main'), dismiss = new Node('button');
  main.dataset.countScope = 'same-reading'; dismiss.dataset.testid = 'incomplete-counts-dismiss';
  main.append(dismiss); mount.append(main);
  const from = coverageFocus(mount, dismiss);
  assert.equal(from?.scope, 'same-reading');
  const next = new Node('main'), menu = new Node('button');
  next.dataset.countScope = 'same-reading'; menu.dataset.testid = 'more-trigger'; next.append(menu);
  assert.equal(coverageLanding(next, from), menu);
  next.dataset.countScope = 'other-reading';
  assert.equal(coverageLanding(next, from), null);
  assert.equal(coverageFocus(mount, new Node('button')), null, 'external focus is never moved');
});

test('dismissal survives reload without removing access to the remaining inbox window', async () => {
  const { IncompleteCounts } = load('incomplete-counts-view');
  let stored: LanguageStorageValue | undefined, loaded = false;
  const storage = { get: async () => stored, set: async (_key: string, value: LanguageStorageValue) => { stored = value; } };
  const device = new DeviceViewState(storage, () => {}); await device.refresh(true);
  const facts = { ...counts.emptyCountFacts(), reasons: ['plans-not-checked'] };
  const options = { facts, store: 'example', surface: 'panel', device, runs: null, locale: 'en', lastGoodAt: null, refresh: 1,
    inbox: { model: { canContinue: true }, more: () => { loaded = true; } } };
  const view = new IncompleteCounts(() => {}), root = new Node();
  view.paint(root, options);
  root.hook('incomplete-counts-dismiss')!.handlers.get('click')!();
  for (let i = 0; i < 8; i++) await new Promise<void>(resolve => setImmediate(resolve));
  const reloadedDevice = new DeviceViewState(storage, () => {}); await reloadedDevice.refresh(true);
  const identity = counts.countReasonIdentity('example', facts as counts.CountFacts);
  assert(reloadedDevice.dismissed('panel', identity));
  const reloaded = new IncompleteCounts(() => {}), after = new Node();
  reloaded.paint(after, { ...options, device: reloadedDevice });
  assert.equal(after.hook('incomplete-counts'), null, 'the note stays dismissed');
  assert(after.hook('incomplete-counts-reopen'), 'a quiet keyboard-focusable disclosure still reaches continuation');
  after.hook('incomplete-counts-reopen')!.handlers.get('click')!();
  assert.equal(loaded, false, 'reopening the disclosure does not read a window');
  const expanded = new Node(); reloaded.paint(expanded, { ...options, device: reloadedDevice });
  assert.equal(expanded.hook('incomplete-counts-toggle')!.attrs['aria-expanded'], 'true');
  expanded.hook('incomplete-counts-more')!.handlers.get('click')!();
  assert(loaded);
  assert(reloadedDevice.dismissed('panel', identity), 'explicit reopening does not erase the saved dismissal');
});
