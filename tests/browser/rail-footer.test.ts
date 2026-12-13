// The rail footer's two entries and their sheets, and the board's one sub-agent line, over a small
// DOM double (docs/ui.md, Surfaces › Rail footer bar). Rendered behaviour (stickiness, insets, focus in a real
// browser) is checked by the rendered drivers named there.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import * as i18n from '../../ui/shared/i18n.ts';
import * as format from '../../ui/shared/format.ts';
import { EARLIER_STEP, entryChip, subagentQuantity } from '../../ui/shared/subagents.ts';
import * as deviceView from '../../ui/shared/device-view-state.ts';
import { DEVICE_VIEW_KEY, DeviceViewState } from '../../ui/shared/device-view-state.ts';
import { scopeInbox } from '../../ui/shared/inbox.ts';
import type { LanguageStorageValue } from '../../ui/shared/language.ts';

class Node {
  dataset: Record<string, string> = {};
  attrs: Record<string, string> = {};
  children: (Node | string)[] = [];
  parent: Node | null = null;
  handlers = new Map<string, (event?: unknown) => void>();
  style = { setProperty() {} };
  classList = { add: (c: string) => { this.className += ` ${c}`; } };
  id = ''; type = ''; title = ''; hidden = false; tabIndex = 0; readOnly = false; value = ''; open = false;
  tag: string;
  className: string;
  constructor(tag = 'div', className = '', text = '') { this.tag = tag; this.className = className; if (text) this.children.push(text); }
  append(...children: (Node | string)[]) { for (const n of children) { this.children.push(n); if (n instanceof Node) n.parent = this; } }
  setAttribute(key: string, value: string) { this.attrs[key] = value; }
  getAttribute(key: string) { return this.attrs[key] ?? null; }
  addEventListener(name: string, fn: (event?: unknown) => void) { this.handlers.set(name, fn); }
  get textContent(): string { return this.children.map(n => typeof n === 'string' ? n : n.textContent).join(''); }
  set textContent(text: string) { this.children = [text]; }
  get childElementCount() { return this.children.filter(n => n instanceof Node).length; }
  matches(selector: string): boolean {
    return selector.split(',').some(s => {
      s = s.trim();
      const attr = /^\[data-([a-z-]+)="([^"]*)"\]$/.exec(s);
      if (attr) return this.dataset[attr[1].replace(/-([a-z])/g, (_, ch) => ch.toUpperCase())] === attr[2];
      return s === this.tag;
    });
  }
  querySelector(selector: string): Node | null {
    for (const child of this.children) if (child instanceof Node) {
      if (child.matches(selector)) return child;
      const found = child.querySelector(selector); if (found) return found;
    }
    return null;
  }
  querySelectorAll(selector: string): Node[] {
    const out: Node[] = [];
    for (const child of this.children) if (child instanceof Node) { if (child.matches(selector)) out.push(child); out.push(...child.querySelectorAll(selector)); }
    return out;
  }
  hook(id: string) { return this.querySelector(`[data-testid="${id}"]`); }
  click() { this.handlers.get('click')?.(); }
}
const components = {
  ATTENTION_HOOKS: { inbox: 'needs-you-inbox', count: 'needs-you-count', alsoBlocked: 'also-blocked' },
  el: (tag: string, cls = '', text = '') => new Node(tag, cls, text),
  testid: (node: Node, id: string) => { node.dataset.testid = id; return node; },
  button: (parent: Node, id: string, text: string, onClick: () => void) => {
    const wrapper = new Node(), b = new Node('button', '', text);
    wrapper.dataset.testid = id; b.addEventListener('click', onClick); wrapper.append(b); parent.append(wrapper); return wrapper;
  },
  info: () => new Node('button', 'ap-info'), age: () => new Node('time'),
  revealCurrentTask() {},
};
const primitives = { icon: () => new Node('span'), warningLine: (text: string) => new Node('p', 'ap-warn', text) };
const document = { createElement: (tag: string) => new Node(tag), body: new Node('body'), addEventListener() {}, activeElement: null };
function transpile(file: string) {
  return ts.transpileModule(readFileSync(new URL(`../../ui/shared/${file}.ts`, import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
}
function run(file: string, imports: Record<string, unknown>) {
  const exports: any = {};
  runInNewContext(transpile(file), { exports, document, HTMLElement: Node, queueMicrotask, require: (name: string) => imports[name] ?? {} });
  return exports;
}
const overlay = run('overlay', {});
const shared = {
  './components.ts': components, './primitives.ts': primitives, './i18n.ts': i18n, './overlay.ts': overlay,
  './format.ts': { ...format, absoluteTime: () => 'a known time', clockTime: () => '10:00' },
};
const inboxView = run('inbox-view', { ...shared, './inbox.ts': { scopeInbox }, './device-view-state.ts': deviceView, './live.ts': { canOpen: () => false, coverageFor: () => null }, './model.ts': { elapsedAt: () => 60_000 } });
const censusFor = (roster: unknown) => run('census-view', { ...shared, './subagents.ts': { EARLIER_STEP, entryChip, subagentQuantity, rosterFor: () => roster } });

const owner = (reading = 'reading-a') => { const o = overlay.createOverlayOwner({ focus: () => true }); o.setReading(reading); return o; };
const row = (title: string, plan = 'plan-a') => ({ rowKey: title, planKey: `source/${plan}`, plan, source: 'source', planTitle: 'Plan', coordinatorSessionId: 'S',
  task: { id: title, title }, blocker: { state: 'absent' }, revision: 1, group: 'needs-you',
  wait: { kind: 'exact', since: '2026-01-01T00:00:00Z', elapsedAtRead: 60_000, receivedAt: 0 } });
const model = (rows: any[], extra: Record<string, unknown> = {}) => ({ availability: 'ready', needsYou: rows, alsoBlocked: [], counts: { needsYou: rows.length, alsoBlocked: 0 }, complete: true, captureEnabled: true, ...extra });
function railInbox(panel: any, o: any, options: Record<string, unknown> = {}, locale = 'en') {
  return inboxView.railInbox(panel, { locale, mono: 0 }, {
    open() {}, focus() {}, changed() {}, plans: [], state: options.state ?? new inboxView.CompactInbox(), keys: new Set(['source/plan-a']), scopeComplete: true,
    identity: o.reading, stale: null, overlay: o, ...options,
  });
}

test('the rail Needs you entry follows the inbox rail rule and shows no number at zero', () => {
  const o = owner();
  assert.equal(railInbox({ model: model([]), storeId: 'store' }, o), null, 'complete empty read in scope and elsewhere: no entry');
  for (const locale of ['en', 'ru', 'zh-CN']) {
    const incomplete = railInbox({ model: model([], { complete: false }), storeId: 'store' }, o, {}, locale)!;
    assert.ok(incomplete.group.hook('needs-you-toggle'), `${locale}: an incomplete zero keeps the entry`);
    assert.equal(incomplete.group.hook('needs-you-count'), null, `${locale}: with no number or badge`);
    assert.doesNotMatch(incomplete.group.textContent, /\d/);
  }
  const other = railInbox({ model: model([row('Elsewhere', 'plan-b')]), storeId: 'store' }, o)!;
  assert.ok(other, 'items in other plans keep the entry');
  assert.equal(other.group.hook('needs-you-count'), null, 'without a number for this session');
  const stale = railInbox({ model: model([]), storeId: 'store' }, o, { stale: 1000, retry() {} })!;
  assert.ok(stale, 'a stale read keeps the entry');
  const positive = railInbox({ model: model([row('First'), row('Second')], { complete: false }), storeId: 'store' }, o)!;
  assert.equal(positive.group.hook('needs-you-count')!.textContent, '2+');
  assert.equal(positive.group.dataset.testid, 'needs-you-inbox');
});

test('the rail and board Needs you badges localize lower bounds but retain numeric attributes', () => {
  const panel = { model: model(Array.from({ length: 1000 }, (_, i) => row(`Task ${i + 1}`)), { complete: false }), storeId: 'store' };
  for (const [locale, shown] of [['ru', '1\u00a0000+'], ['en', '1000+']]) {
    const o = owner();
    const triggerMount = new Node();
    inboxView.inboxSection(panel, { locale, mono: 0 }, {
      open() {}, focus() {}, changed() {}, plans: [], state: new inboxView.CompactInbox(), keys: new Set(['source/plan-a']),
      scopeComplete: true, identity: o.reading, stale: null, triggerMount,
    });
    for (const badge of [railInbox(panel, o, {}, locale)!.group.hook('needs-you-count'), triggerMount.hook('needs-you-count')]) {
      assert.equal(badge?.textContent, shown);
      assert.equal(badge?.dataset.count, '1000');
      assert.equal(badge?.dataset.exact, 'false');
    }
  }
});

test('failed and stale reads keep their line and Retry at the bar while the sheet is closed', () => {
  const o = owner();
  let retried = 0;
  for (const [panel, stale, line] of [
    [{ model: { ...model([]), availability: 'invalid' }, storeId: 'store' }, null, 'needs-you-unavailable'],
    [{ model: model([row('First')]), storeId: 'store' }, 1000, 'needs-you-stale'],
  ] as const) {
    const part = railInbox(panel, o, { stale, retry: () => retried++ })!;
    assert.equal(o.current(), null);
    assert.equal(part.group.hook('needs-you-sheet'), null, 'the sheet is closed');
    const alert = part.alerts.find((a: Node) => a.hook(line));
    assert.ok(alert, `${line} is at the bar`);
    alert!.hook('needs-you-retry')!.querySelector('button')!.click();
  }
  assert.equal(retried, 2);
});

test('the entry opens its sheet; one overlay at a time, also against the summary dialog', () => {
  const o = owner();
  o.open({ id: 'summary', kind: 'dialog', opener: 'more-trigger' });
  const panel = { model: model([row('First')]), storeId: 'store' };
  let part = railInbox(panel, o)!;
  const entry = part.group.hook('needs-you-toggle')!;
  assert.equal(entry.getAttribute('aria-expanded'), 'false');
  assert.equal(entry.getAttribute('aria-controls'), overlay.overlayDomId('needs-you'));
  entry.click();
  assert.equal(o.isOpen('summary'), false, 'opening a sheet closes the summary dialog');
  assert.equal(o.isOpen('needs-you'), true);
  part = railInbox(panel, o)!;
  assert.equal(part.group.hook('needs-you-toggle')!.getAttribute('aria-expanded'), 'true');
  const sheet = part.group.hook('needs-you-sheet')!;
  assert.ok(sheet, 'the sheet paints inside the entry group');
  assert.equal(sheet.attrs.role, 'region');
  assert.equal(sheet.hook('needs-you-heading')!.textContent, 'Needs you');
  assert.ok(sheet.hook('needs-you-content')!.hook('needs-you-row'), 'the same list');
  assert.ok(sheet.hook('needs-you-longest'), 'the oldest known wait leads the sheet');
  assert.ok(part.group.hook('needs-you-toggle')!.querySelector('time') || part.group.hook('needs-you-toggle')!.textContent.includes('longest known wait'), 'and stays in the entry name');
  // A sub-agent entry replaces it, and the summary dialog replaces that in turn.
  const roster = { featured: [], earlier: [], earlierTotal: 0, summary: [{ kind: 'running', count: 1, partial: false, text: '1 running' }], livePartial: false, recorded: true, soFar: false, notes: [], canPage: false };
  const sub = censusFor(roster).railSubagents({ surface: 'panel', plan: { sourceId: 'source', id: 'plan-a' }, currentSession: 'S', env: { locale: 'en' }, runs: null }, o);
  sub.group.hook('subagent-entry')!.click();
  assert.equal(o.isOpen('subagents'), true);
  assert.equal(o.isOpen('needs-you'), false);
  assert.equal(railInbox(panel, o)!.group.hook('needs-you-sheet'), null);
  o.open({ id: 'summary', kind: 'dialog', opener: 'more-trigger' });
  assert.equal(o.isOpen('subagents'), false, 'the summary dialog closes an open sheet');
  // Activating the entry again closes it.
  const again = railInbox(panel, o)!.group.hook('needs-you-toggle')!;
  again.click(); assert.equal(o.isOpen('needs-you'), true);
  railInbox(panel, o)!.group.hook('needs-you-toggle')!.click(); assert.equal(o.current(), null);
});

test('a change of reading closes the sheet, resets its scope and retires a reply in flight', () => {
  const o = owner('reading-a'), state = new inboxView.CompactInbox();
  const panel = { model: model([row('First', 'plan-b')]), storeId: 'store' };
  let part = railInbox(panel, o, { state })!;
  part.group.hook('needs-you-toggle')!.click();
  part = railInbox(panel, o, { state })!;
  part.group.hook('needs-you-other-plans')!.querySelector('button')!.click();
  assert.equal(state.all, true, 'widened to All plans');
  state.opened = 'First';
  const copy = state.replyCopy('First', 'reply');
  part = railInbox(panel, o, { state })!;
  assert.ok(part.group.hook('needs-you-sheet'), 'a repaint of the same reading keeps the sheet and its scope');
  assert.equal(state.all, true);
  assert.equal(o.setReading('reading-b'), true, 'another plan, session or account closes the sheet');
  part = railInbox(panel, o, { state, identity: o.reading })!;
  assert.equal(part.group.hook('needs-you-sheet'), null);
  assert.equal(part.group.hook('needs-you-toggle')!.getAttribute('aria-expanded'), 'false');
  assert.equal(state.all, false, 'the scope choice belongs to the old reading');
  assert.equal(state.currentCopy(copy), false, 'a late copy reply cannot paint into the new reading');
});

test('reload restores no rail expansion and never writes the stored rail value', async () => {
  let stored: LanguageStorageValue | undefined = { v: 1, hidden: [], expanded: { panel: true, page: true }, dismissed: {} };
  let sets = 0;
  const storage = { get: async (key: string) => key === DEVICE_VIEW_KEY ? structuredClone(stored) : undefined, set: async (_key: string, value: LanguageStorageValue) => { sets++; stored = structuredClone(value); } };
  const device = new DeviceViewState(storage, () => {});
  await device.refresh(true);
  assert.equal(device.expanded('panel'), true, 'an earlier version saved the rail open');
  const o = owner();
  const panel = { model: model([row('First')]), storeId: 'store', device };
  let part = railInbox(panel, o)!;
  assert.equal(part.group.hook('needs-you-toggle')!.getAttribute('aria-expanded'), 'false', 'the footer starts closed');
  assert.equal(part.group.hook('needs-you-sheet'), null);
  part.group.hook('needs-you-toggle')!.click();
  part = railInbox(panel, o)!;
  assert.ok(part.group.hook('needs-you-sheet'));
  part.group.hook('needs-you-toggle')!.click();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(sets, 0, 'opening and closing the sheet writes nothing');
  // A write that shares the record (Hide) keeps the earlier rail value as found.
  assert.equal(await device.hide(JSON.stringify(['store', 'source', 'plan-a', 'First', 1])), true);
  assert.equal(sets, 1);
  assert.deepEqual((stored as any).expanded, { panel: true, page: true });
  assert.equal(DEVICE_VIEW_KEY, 'progress-view.v1');
});

test('sub-agent entry words: noun on the first part, plural forms, plus marks and never "0+"', () => {
  const { subagentEntryText } = censusFor(null);
  const part = (kind: string, count: number, partial = false) => ({ kind, count, partial, text: `${count}${partial ? '+' : ''} ${kind}` });
  const words = (summary: any[], language: string, live = false) => [...subagentEntryText(summary, live, language)].map((p: any) => p.text);
  assert.deepEqual(words([], 'en'), ['Nothing running now']);
  assert.deepEqual(words([], 'en', true), ['None seen running']);
  assert.deepEqual(words([part('finished', 4)], 'ru'), ['Сейчас ничего не выполняется'], 'history alone opens records but states nothing running');
  assert.deepEqual(words([], 'zh-CN', true), ['未见运行中的']);
  for (const language of ['en', 'ru', 'zh-CN']) for (const live of [false, true]) assert.doesNotMatch(words([], language, live).join(), /0\+/);
  assert.deepEqual(words([part('running', 1)], 'en'), ['1 sub-agent running']);
  assert.deepEqual(words([part('waiting', 1, true), part('running', 2)], 'en'), ['1+ sub-agents waiting for you', '2 running']);
  assert.deepEqual(words([part('running', 1)], 'ru'), ['1 субагент выполняется']);
  assert.deepEqual(words([part('running', 3)], 'ru'), ['3 субагента выполняются']);
  assert.deepEqual(words([part('running', 5)], 'ru'), ['5 субагентов выполняются']);
  assert.deepEqual(words([part('running', 21)], 'ru'), ['21 субагент выполняется']);
  assert.deepEqual(words([part('failed', 2, true)], 'ru'), ['2+ субагентов с ошибкой']);
  assert.deepEqual(words([part('waiting', 1)], 'ru'), ['1 субагент ждёт вас']);
  assert.deepEqual(words([part('waiting', 1, true)], 'ru'), ['1+ субагентов ждут вас']);
  assert.deepEqual(words([part('interrupted', 4)], 'ru'), ['4 субагента прерваны']);
  assert.deepEqual(words([part('running', 2)], 'zh-CN'), ['2 个子智能体运行中']);
  assert.deepEqual(words([part('failed', 1), part('interrupted', 1)], 'zh-CN'), ['1 个子智能体失败', '1 interrupted']);
});

test('an empty but recorded sub-agent entry still opens its records, and a failed run read stays at the bar', () => {
  const idle = { key: 'C1', depth: 1, sessionId: 'C1', title: 'Title C1', agent: 'general', openable: false, ran: { kind: 'idle', chip: 'idle', label: 'Idle', time: null, duration: null }, now: null };
  for (const livePartial of [false, true]) {
    const roster = { featured: [idle], earlier: [], earlierTotal: 0, summary: [], livePartial, recorded: true, soFar: false, notes: [{ kind: 'runs-error' }], canPage: false };
    const o = owner();
    const view = { surface: 'panel', plan: { sourceId: 'source', id: 'plan-a' }, currentSession: 'S', env: { locale: 'en' }, runs: { retryRead() {} } };
    let part = censusFor(roster).railSubagents(view, o);
    const entry = part.group.hook('subagent-entry');
    assert.equal(entry.textContent, `Sub-agents: ${livePartial ? 'None seen running' : 'Nothing running now'}`, 'the noun is in the name');
    assert.equal(part.group.dataset.testid, 'subagent-activity');
    assert.ok(part.alerts.some((a: Node) => a.hook('subagent-retry-read')), 'Retry at the bar');
    entry.click();
    part = censusFor(roster).railSubagents(view, o);
    const sheet = part.group.hook('subagent-sheet');
    assert.ok(sheet.hook('subagent-row-C1'), 'the records open in the sheet');
    assert.equal(sheet.hook('observed-more'), null, 'a host-listed idle child is a card, never in the finished and unknown group');
    assert.equal(sheet.hook('subagent-retry-read'), null, 'the Retry is not duplicated inside the sheet');
  }
});

test('the board sub-agent line is one line that expands in place, with failed reads outside it', () => {
  const running = { key: 'C1', depth: 1, sessionId: 'C1', title: 'Title C1', agent: 'general', openable: false, ran: { kind: 'active', chip: 'running', label: 'Running', time: null, duration: null }, now: null };
  const roster = { featured: [running], earlier: [], earlierTotal: 0, summary: [{ kind: 'running', count: 1, partial: false, text: '1 running' }], livePartial: false, recorded: true, soFar: false, notes: [{ kind: 'runs-error' }], canPage: false };
  const section = censusFor(roster).subagentLine({ surface: 'page', plan: { sourceId: 'source', id: 'plan-a' }, currentSession: null, env: { locale: 'en' }, runs: { retryRead() {} } });
  assert.equal(section.dataset.testid, 'subagent-activity');
  const line = section.hook('subagent-line');
  assert.equal(line.tag, 'details');
  assert.equal(line.open, false, 'closed until the reader expands it');
  const summary = line.children[0] as Node;
  assert.equal(summary.tag, 'summary');
  assert.equal(summary.textContent, 'Sub-agents1 running');
  assert.equal(summary.hook('subagent-count')!.tag, 'span', 'phrasing content only inside the summary');
  assert.ok(line.hook('subagent-row-C1'), 'the same cards inside the line');
  assert.equal(line.hook('subagent-retry-read'), null);
  assert.ok(section.hook('subagent-retry-read'), 'failed read and Retry visible without expanding');
});

test('retained other-blocked rows with no count-authoritative rows keep the rail entry and their access, not a zero count', () => {
  for (const locale of ['en', 'ru', 'zh-CN']) {
    const o = owner();
    o.open({ id: 'needs-you', kind: 'sheet', opener: 'needs-you-toggle' });
    const panel = { model: { availability: 'ready', needsYou: [], alsoBlocked: [{ planKey: 'other' }], counts: { needsYou: 0, alsoBlocked: 0 }, complete: false }, storeId: 'store' };
    const part = railInbox(panel, o, { keys: new Set(['other']) }, locale)!;
    assert.ok(part, `${locale}: the entry stays`);
    assert.equal(part.group.hook('needs-you-count'), null);
    assert.ok(part.group.hook('also-blocked'), 'retained blocked work stays reachable in the sheet');
    assert.doesNotMatch(part.group.textContent, /\b0\+/);
  }
});
