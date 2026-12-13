// List, Document and History for a change (ui/shared/openspec-reading-views.ts), drawn into a small stand-in document
// from synthetic readings: read-only marks, the unfinished-only choice, unread files in place, the document chooser,
// inert documents and active web links only, the evidence lists and their states, and the plain-language rule in three
// languages. The real reader's Find, fit and keyboard path are checked in a rendered browser, not here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import * as i18n from '../../ui/shared/i18n.ts';
import * as format from '../../ui/shared/format.ts';
import * as model from '../../ui/shared/model.ts';
import * as live from '../../ui/shared/live.ts';
import * as scope from '../../ui/shared/scope.ts';
import * as readiness from '../../ui/shared/readiness.ts';
import * as openspec from '../../ui/shared/openspec.ts';
import { childPlanProgressModules } from './child-plan-progress-modules.ts';
import { internalCopy } from './interface-copy.ts';
import type { ChangeReading, DocumentEntry, EvidenceReply, TaskEvidence, TaskRow } from '../../shared/openspec.ts';

// --- a small document ---------------------------------------------------------------------------

type Child = Node | string;
class Node {
  tagName: string; parent: Node | null = null; children: Child[] = [];
  attributes: Record<string, string> = {}; dataset: Record<string, string> = {};
  className = ''; title = ''; type = ''; id = ''; dateTime = ''; tabIndex = 0;
  disabled = false; checked = false; focused = 0;
  listeners: Record<string, ((event: any) => void)[]> = {};
  classList = { add: (...names: string[]) => { this.className = [...new Set([...this.className.split(' ').filter(Boolean), ...names])].join(' '); }, contains: (name: string) => this.className.split(' ').includes(name) };
  constructor(tag: string) { this.tagName = tag.toUpperCase(); }
  private adopt(nodes: Child[]) { for (const n of nodes) if (n instanceof Node) { n.parent?.removeChild(n); n.parent = this; } return nodes; }
  removeChild(n: Node) { this.children = this.children.filter(c => c !== n); n.parent = null; }
  append(...nodes: Child[]) { this.children.push(...this.adopt(nodes)); }
  prepend(...nodes: Child[]) { this.children.unshift(...this.adopt(nodes)); }
  replaceChildren(...nodes: Child[]) { for (const c of this.children) if (c instanceof Node) c.parent = null; this.children = []; this.append(...nodes); }
  after(...nodes: Child[]) { const p = this.parent!; const at = p.children.indexOf(this); p.adopt(nodes); p.children.splice(at + 1, 0, ...nodes); }
  get childElementCount() { return this.children.filter(c => c instanceof Node).length; }
  get textContent(): string { return this.children.map(c => typeof c === 'string' ? c : c.textContent).join(''); }
  set textContent(text: string) { this.replaceChildren(text); }
  setAttribute(k: string, v: string) { this.attributes[k] = String(v); }
  getAttribute(k: string) { return this.attributes[k] ?? null; }
  removeAttribute(k: string) { delete this.attributes[k]; }
  addEventListener(k: string, run: (event: any) => void) { (this.listeners[k] ??= []).push(run); }
  fire(k: string, event: Record<string, unknown> = {}) { for (const run of this.listeners[k] ?? []) run({ isTrusted: true, button: 0, key: 'Enter', preventDefault() {}, target: this, ...event }); }
  focus() { this.focused++; }
  closest(selector: string): Node | null { for (let n: Node | null = this; n; n = n.parent) if (n.matches(selector)) return n; return null; }
  matches(selector: string): boolean {
    const attr = /^\[([\w-]+)="([^"]*)"\]$/.exec(selector);
    if (attr) return (attr[1] === 'data-testid' ? this.dataset.testid : this.attributes[attr[1]!]) === attr[2];
    if (selector.startsWith('.')) return this.classList.contains(selector.slice(1));
    return this.tagName === selector.toUpperCase();
  }
  all(): Node[] { return this.children.flatMap(c => c instanceof Node ? [c, ...c.all()] : []); }
  querySelectorAll(selector: string) { return this.all().filter(n => n.matches(selector)); }
  querySelector(selector: string) { return this.querySelectorAll(selector)[0] ?? null; }
  find(id: string) { return this.querySelector(`[data-testid="${id}"]`); }
  findAll(prefix: string) { return this.all().filter(n => n.dataset.testid?.startsWith(prefix)); }
}
const document = { createElement: (tag: string) => new Node(tag), createElementNS: (_: string, tag: string) => new Node(tag) };
(globalThis as any).document = document;

// --- the module, with the real shared parts and a stand-in host kit ---------------------------------

const selects: any[] = [];
const kit = {
  mountButton: (root: Node, o: any) => { const b = new Node('button'); b.textContent = o.label; b.addEventListener('click', o.onClick); root.append(b); },
  mountSpinner: (root: Node, o: any) => { const s = new Node('span'); s.className = 'oc-sdk oc-sdk-spinner'; s.setAttribute('role', 'status'); s.setAttribute('aria-label', o.label); root.append(s); },
  mountSelect: (root: Node, o: any) => { selects.push(o); const b = new Node('button'); b.className = 'oc-sdk-trigger'; b.setAttribute('aria-labelledby', 'caption'); root.append(b); },
  mountBanner() {}, mountBadge() {}, mountEmpty() {},
};
const transpile = (file: string) => ts.transpileModule(readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const load = (file: string, imports: Record<string, unknown>) => {
  const exports: Record<string, any> = {};
  runInNewContext(transpile(file), { exports, document, performance: { now: () => 0 }, Date, JSON, Map, Set, Number, String, require: (name: string) => imports[name] ?? childPlanProgressModules[name] ?? {} });
  return exports;
};
const markdown = await import('../../ui/shared/document-markdown.ts');
const primitives = load('ui/shared/primitives.ts', { './i18n.ts': i18n, '@openchamber/sdk/ui': kit });
const realComponents = load('ui/shared/components.ts', { './i18n.ts': i18n, './format.ts': format, './model.ts': model, './primitives.ts': primitives, './readiness.ts': readiness, './live.ts': live, './scope.ts': scope, '@openchamber/sdk/ui': kit, './document-markdown.ts': markdown });
// The reader's frame stands in for `documentView`: its header (Back and the heading) and the document block. Find is the real reader's.
const views: { back: () => void }[] = [];
const components = {
  ...realComponents,
  documentView(_owner: Node, _locale: string, back: () => void, block: Node) {
    views.push({ back });
    const box = new Node('section'); box.dataset.testid = 'document-view';
    const head = new Node('header');
    const heading = new Node('h3'); heading.dataset.testid = 'document-heading'; heading.textContent = block.dataset.captureName ?? '';
    head.append(heading); box.append(head, block);
    return box;
  },
};
const mod = load('ui/shared/openspec-reading-views.ts', {
  '@openchamber/sdk/ui': kit, './components.ts': components, './document-markdown.ts': markdown, './format.ts': format, './live.ts': live,
  './model.ts': model, './openspec.ts': openspec, './primitives.ts': primitives,
});

// --- synthetic readings -----------------------------------------------------------------------------

type Locale = 'en' | 'ru' | 'zh-CN';
const identity = { origin: { kind: 'worktree' }, name: 'trim-notes', archive: null };
const row = (file: string, line: number, number: number, text: string, heading: string | null, checked = false): TaskRow => ({ number, text, textTruncated: false, checked, file, line, heading });
const TASKS = [
  row('tasks/backend.md', 3, 1, 'Add the export format registry', '1. Export service', true),
  row('tasks/backend.md', 4, 2, 'Limit one export per workspace at a time', '1. Export service'),
  row('tasks/backend.md', 7, 3, 'Remove expired exports nightly', '2. Storage'),
  row('tasks/ui.md', 3, 4, 'Show the format choice', '3. Export dialog', true),
  row('tasks/ui.md', 4, 5, 'Show progress while a large export runs', '3. Export dialog'),
];
function reading(over: Partial<ChangeReading> = {}): ChangeReading {
  return {
    identity: identity as never, nameValid: true, stage: 'in-progress', gaps: [],
    taskCounts: { tracking: 'tracked', checked: 2, total: 5, exact: true },
    schema: { name: 'spec-driven', resolved: true }, artifacts: [], artifactCounts: { done: 4, total: 4, skipped: 0, exact: true },
    applyRequires: [], applyMissing: [],
    taskFiles: [{ file: 'tasks/backend.md', state: 'read' }, { file: 'tasks/ui.md', state: 'read' }],
    tasks: TASKS, documents: DOCUMENTS, ...over,
  };
}
const DOCUMENTS: DocumentEntry[] = [
  { id: 'd-tasks-ui', path: 'tasks/ui.md', kind: 'tasks', capability: null, artifact: null, state: 'listed' },
  { id: 'd-spec-b', path: 'specs/workspace-export/spec.md', kind: 'spec', capability: 'workspace-export', artifact: null, state: 'listed' },
  { id: 'd-design', path: 'design.md', kind: 'design', capability: null, artifact: null, state: 'not-written' },
  { id: 'd-proposal', path: 'proposal.md', kind: 'proposal', capability: null, artifact: null, state: 'listed' },
  { id: 'd-spec-a', path: 'specs/note-formats/spec.md', kind: 'spec', capability: 'note-formats', artifact: null, state: 'not-read', reason: 'file-oversized' },
  { id: 'd-tasks-backend', path: 'tasks/backend.md', kind: 'tasks', capability: null, artifact: null, state: 'listed' },
];
const plan = (id: string) => ({ source: 'src-a', plan: id });
const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
const match = (task: TaskRow, over: Partial<TaskEvidence> = {}): TaskEvidence => ({
  task: { file: task.file, line: task.line, text: task.text }, plan: plan('p-1'), status: 'working', reporter: 'ses_reporter_a1b2c3',
  since: { at: ago(12), exact: true }, assignee: null, blocker: null, ...over,
});
function evidence(over: Partial<EvidenceReply> = {}): EvidenceReply {
  return {
    available: true, reason: null,
    plans: [{ plan: plan('p-1'), title: 'Export for large workspaces', lifecycle: 'active', reportedAt: ago(12), archived: false, movedWithArchive: false }],
    matched: [match(TASKS[1]!)],
    unmatched: [{ plan: plan('p-1'), title: 'Check the export on a slow network', status: 'pending' }],
    unattached: [{ plan: plan('p-2'), title: 'Notes export follow-up', reason: 'recorded-path-ambiguous' }],
    completeness: { complete: true, reasons: [] }, ...over,
  };
}

type Doc = { state: 'loading' } | { state: 'ready'; value: any; at: number } | { state: 'failed'; reason: string; failure: any };
let scopes = 0;
function slot(o: { locale?: Locale; change?: ChangeReading | 'loading' | 'failed'; changeBudgetCut?: boolean; evidence?: EvidenceReply | 'loading' | { failed: string }; selected?: string | null; docs?: Record<string, Doc>; unfinished?: boolean } = {}) {
  const calls = { opened: [] as unknown[], refreshed: 0, views: [] as string[], selected: [] as string[], requested: [] as string[], urls: [] as string[], announced: [] as string[], unfinished: [] as boolean[] };
  const change: any = {
    // Each slot is its own reading, so what one test said is never remembered by the next.
    scopeKey: `scope-${++scopes}`, identity,
    change: o.change === 'loading' ? { state: 'loading' } : o.change === 'failed' ? { state: 'failed', reason: 'unavailable', failure: { kind: 'unavailable', code: 'X', message: 'x' } } : { state: 'ready', value: { route: {}, reading: o.change ?? reading(), completeness: o.changeBudgetCut ? { complete: false, reasons: ['budget-reached'] } : { complete: true, reasons: [] } }, at: 1 },
    evidence: o.evidence === 'loading' ? { state: 'loading' } : o.evidence && 'failed' in o.evidence ? { state: 'failed', reason: o.evidence.failed, failure: { kind: 'unavailable', code: o.evidence.failed.toUpperCase(), message: 'private message' } } : { state: 'ready', value: o.evidence ?? evidence(), at: 1 },
    view: 'list', setView: (v: string) => calls.views.push(v),
    unfinished: o.unfinished ?? false, setUnfinished: (v: boolean) => calls.unfinished.push(v),
    documents: { selected: o.selected ?? null, select: (id: string) => calls.selected.push(id), text: (id: string) => o.docs?.[id] ?? null, request: (id: string) => calls.requested.push(id) },
  };
  const callbacks: any = {
    openPlan: (p: unknown) => calls.opened.push(p), back() {}, refresh: () => { calls.refreshed++; }, chooseChange() {}, composeDraft: async () => 'added',
    openUrl: (url: string) => calls.urls.push(url),
    // The shell's own fallback when the host has no title: the short label of the id.
    sessionLabel: (id: string) => `Session …${id.slice(-6)}`,
    announce: (said: string) => calls.announced.push(said),
  };
  return { slot: { locale: o.locale ?? 'en', placement: 'rail', calls: callbacks, change }, calls };
}
const list = (s: ReturnType<typeof slot>['slot']) => mod.readingViews.renderList(s) as Node;
const doc = (s: ReturnType<typeof slot>['slot']) => mod.readingViews.renderDocument(s) as Node;
const history = (s: ReturnType<typeof slot>['slot']) => mod.readingViews.renderHistory(s) as Node;
const text = (n: Node | null | undefined) => (n?.textContent ?? '').replace(/\s+/g, ' ').trim();

// --- List ---------------------------------------------------------------------------------------------

test('List shows files, their headings and read-only marks that mirror the files, with the upstream numbers', () => {
  const root = list(slot().slot);
  assert.deepEqual(root.querySelectorAll('h3').map(text), ['tasks/backend.md', 'tasks/ui.md'], 'two files: each is named');
  assert.deepEqual(root.querySelectorAll('h4').map(text), ['1. Export service', '2. Storage', '3. Export dialog']);
  const marks = root.querySelectorAll('input');
  assert.equal(marks.length, 5);
  assert.ok(marks.every(m => m.type === 'checkbox' && m.disabled), 'no mark can be ticked');
  assert.deepEqual(marks.map(m => m.checked), [true, false, false, true, false]);
  assert.deepEqual(marks.map(m => m.getAttribute('aria-label')), ['Checked', 'Not checked', 'Not checked', 'Checked', 'Not checked']);
  assert.deepEqual(root.querySelectorAll('.ap-os-num').map(text), ['1', '2', '3', '4', '5']);
  assert.equal(text(root.find('openspec-task-2')?.querySelector('.ap-trow-title')), 'Limit one export per workspace at a time');
  const one = list(slot({ change: reading({ taskFiles: [{ file: 'tasks.md', state: 'read' }], tasks: [row('tasks.md', 2, 1, 'Only task', null)] }) }).slot);
  assert.equal(one.querySelectorAll('h3').length, 0, 'a single file is not named');
  assert.equal(one.querySelectorAll('h4').length, 0, 'a task without a heading has none');
});

test('an unread file is said in its place with its reason, and the other file keeps its tasks', () => {
  const files = (reason: 'file-oversized' | 'file-linked') => reading({ taskFiles: [{ file: 'tasks/backend.md', state: 'read' }, { file: 'tasks/ui.md', state: 'not-read', reason }], tasks: TASKS.slice(0, 3) });
  const root = list(slot({ change: files('file-oversized') }).slot);
  const holders = root.findAll('openspec-file-');
  assert.deepEqual(holders.map(h => h.dataset.testid), ['openspec-file-tasks/backend.md', 'openspec-file-tasks/ui.md'], 'the unread file keeps its place');
  assert.equal(text(holders[1]!.find('openspec-unread-file')), 'tasks/ui.md could not be read: it is larger than 256 KB.');
  assert.equal(holders[0]!.querySelectorAll('input').length, 3);
  assert.equal(text(list(slot({ change: files('file-linked') }).slot).find('openspec-unread-file')), 'tasks/ui.md could not be read.', 'the size is claimed only for an oversized file');
  const written = list(slot({ change: reading({ taskFiles: [{ file: 'tasks/backend.md', state: 'read' }, { file: 'tasks/ui.md', state: 'not-written' }], tasks: TASKS.slice(0, 3) }) }).slot);
  assert.equal(text(written.find('openspec-unwritten-file')), 'tasks/ui.md is not written yet.');
});

test('both no-task states and an unknown task list each say so in one line', () => {
  const none = (tracking: 'none' | 'not-written' | 'unknown') => list(slot({ change: reading({ taskCounts: { tracking, checked: 0, total: null, exact: tracking !== 'unknown' }, taskFiles: [], tasks: [] }) }).slot);
  assert.equal(text(none('none').find('openspec-no-tasks-no-tracking')), 'This change’s schema has no task list.');
  assert.equal(text(none('not-written').find('openspec-no-tasks-not-written')), 'No task file is written yet.');
  assert.equal(text(none('unknown').find('openspec-no-tasks-unknown')), 'The tasks of this change are not known.');
  for (const tracking of ['none', 'not-written', 'unknown'] as const) assert.equal(none(tracking).querySelectorAll('input').length, 0);
});

test('the reading holds the unfinished-only choice, and List draws no toggle of its own', () => {
  const all = list(slot().slot);
  assert.equal(all.find('list-filter-unfinished'), null, 'the toggle is in the view row the shell draws');
  assert.deepEqual(all.querySelectorAll('input').map(m => m.checked), [true, false, false, true, false]);
  const s = slot({ unfinished: true });
  const root = list(s.slot);
  assert.deepEqual(root.querySelectorAll('input').map(m => m.checked), [false, false, false], 'checked tasks are hidden');
  assert.deepEqual(s.calls.unfinished, [], 'a paint never changes the choice');
  const allChecked = reading({ tasks: TASKS.map(t => ({ ...t, checked: true })) });
  const done = list(slot({ change: allChecked, unfinished: true }).slot);
  assert.equal(text(done.find('openspec-all-checked')), 'Every task is checked.');
  assert.equal(done.findAll('openspec-file-').length, 2, 'the file groups stay');
  assert.equal(list(slot({ change: allChecked }).slot).find('openspec-all-checked'), null, 'only the filter says every task is checked');
});

test('with tasks left unread, the filter says only that the tasks it read are checked', () => {
  const read = TASKS.slice(0, 3).map(t => ({ ...t, checked: true }));
  const unread = reading({ taskCounts: { tracking: 'tracked', checked: 3, total: null, exact: false }, taskFiles: [{ file: 'tasks/backend.md', state: 'read' }, { file: 'tasks/ui.md', state: 'not-read', reason: 'file-oversized' }], tasks: read });
  const shorter = reading({ taskCounts: { tracking: 'tracked', checked: 3, total: 9, exact: true }, tasks: read });
  const words = { en: 'Every task that was read is checked.', ru: 'Все прочитанные задачи отмечены.', 'zh-CN': '所有已读取的任务均已勾选。' } as const;
  for (const change of [unread, shorter]) {
    for (const locale of ['en', 'ru', 'zh-CN'] as const) {
      const root = list(slot({ change, unfinished: true, locale }).slot);
      assert.equal(text(root.find('openspec-all-checked')), words[locale], `${locale}: no claim about tasks that were not read`);
    }
  }
});

test('a lower-bound time keeps its qualifier when the age has no number', () => {
  const words = { en: 'yesterday or earlier', ru: 'вчера или раньше', 'zh-CN': '昨天或更早' } as const;
  for (const locale of ['en', 'ru', 'zh-CN'] as const) {
    const s = slot({ locale, evidence: evidence({ matched: [match(TASKS[4]!, { since: { at: ago(26 * 60), exact: false } })] }) });
    const time = list(s.slot).find('openspec-agent-line')!.querySelector('time')!;
    assert.equal(text(time), words[locale], `${locale}: a named day is not shown as exact`);
    assert.equal(time.dataset.age, undefined, 'a lower bound does not tick');
  }
});

test('evidence attaches only where the data layer attached it, as a separate line from agents', () => {
  const edited = { ...match(TASKS[2]!), task: { file: TASKS[2]!.file, line: TASKS[2]!.line, text: 'Remove old exports nightly' } };
  const moved = { ...match(TASKS[0]!), task: { file: 'tasks/backend.md', line: 99, text: TASKS[0]!.text } };
  const s = slot({ evidence: evidence({ matched: [match(TASKS[1]!, { assignee: 'ses_helper_ffeedd', blocker: { reason: 'Waiting for the <b>schema</b>', reportedAt: ago(5) } }), edited, moved, match(TASKS[4]!, { since: { at: ago(30), exact: false }, reporter: null })] }) });
  const root = list(s.slot);
  const lines = root.findAll('openspec-agent-line');
  assert.equal(lines.length, 2, 'the edited and the moved match are not shown on a task');
  assert.ok(root.find('openspec-task-2')!.find('openspec-agent-line'));
  assert.equal(root.find('openspec-task-3')!.find('openspec-agent-line'), null);
  assert.equal(root.find('openspec-task-1')!.find('openspec-agent-line'), null);
  assert.equal(text(lines[0]), 'Agents: In progress · Session …a1b2c3 · 12 minutes ago · assigned to Session …ffeedd · Waiting for the <b>schema</b>');
  assert.equal(lines[0]!.querySelectorAll('b').length, 0, 'an agent\'s text stays text');
  assert.equal(text(lines[1]), 'Agents: In progress · 30 minutes ago or earlier', 'a lower-bound time says so; a missing sender drops its part');
  assert.equal(root.find('openspec-task-2')!.querySelector('input')!.checked, false, 'evidence never changes a mark');
  const named = slot({ evidence: evidence() });
  named.slot.calls.sessionLabel = (id: string) => `Named ${id.length}`;
  assert.match(text(list(named.slot).find('openspec-agent-line')), /· Named 19 ·/, 'a session is named by the shell');
  for (const unavailable of [evidence({ available: false, reason: 'source-unverified' }), 'loading' as const, { failed: 'failed' }]) {
    assert.equal(list(slot({ evidence: unavailable }).slot).findAll('openspec-agent-line').length, 0);
  }
  const twice = reading({ tasks: [...TASKS, row('tasks/ui.md', 9, 6, TASKS[1]!.text, '3. Export dialog')] });
  assert.equal(list(slot({ change: twice }).slot).findAll('openspec-agent-line').length, 0, 'text that is not unique attaches nothing');
});

// --- Document ------------------------------------------------------------------------------------------

test('the chooser lists the documents in order, by capability, with not-written and not-read entries', () => {
  assert.deepEqual(mod.documentLabels(DOCUMENTS, 'en').map((d: any) => [d.label, d.selectable]), [
    ['Proposal', true], ['Design · not written yet', false],
    ['Spec change: note-formats · not read, larger than 256 KB', false], ['Spec change: workspace-export', true],
    ['Tasks: tasks/ui.md', true], ['Tasks: tasks/backend.md', true],
  ]);
  const linked = mod.documentLabels([{ ...DOCUMENTS[4]!, reason: 'file-linked' }], 'en');
  assert.equal(linked[0].label, 'Spec change: note-formats · not read');
  const custom = mod.documentLabels([
    { id: 'a1', path: 'adr/one.md', kind: 'artifact', capability: null, artifact: 'decision-record', state: 'listed' },
    { id: 'a2', path: 'adr/two.md', kind: 'artifact', capability: null, artifact: 'decision-record', state: 'listed' },
    { id: 'a3', path: 'checklist.md', kind: 'artifact', capability: null, artifact: 'checklist', state: 'listed' },
  ], 'en');
  assert.deepEqual(custom.map((d: any) => d.label), ['checklist', 'decision-record · adr/one.md', 'decision-record · adr/two.md'], 'a custom schema names files by artifact');
});

test('Document opens the first readable document once, offers the others, and goes back to Map', () => {
  selects.length = 0;
  const s = slot();
  const root = doc(s.slot);
  assert.deepEqual(s.calls.requested, ['d-proposal'], 'requested once, the default document');
  assert.ok(root.find('openspec-document-loading'));
  const chooser = selects.at(-1);
  assert.equal(chooser.value, 'd-proposal');
  assert.equal(chooser.options.length, 6);
  assert.equal(root.find('openspec-doc-chooser')!.querySelector('.oc-sdk-trigger')!.getAttribute('aria-label'), 'Document: Proposal');
  assert.equal(root.find('openspec-doc-chooser')!.querySelector('.oc-sdk-trigger')!.getAttribute('aria-labelledby'), null);
  chooser.onChange('d-spec-b');
  assert.deepEqual(s.calls.selected, ['d-spec-b']);
  views.at(-1)!.back();
  assert.deepEqual(s.calls.views, ['map']);
  const zh = doc(slot({ locale: 'zh-CN' }).slot);
  assert.equal(zh.find('openspec-doc-chooser')!.querySelector('.oc-sdk-trigger')!.getAttribute('aria-label'), '文档：提案');
  const missing = slot({ selected: 'd-design' });
  assert.equal(text(doc(missing.slot).find('openspec-document-state')), 'Design · not written yet');
  assert.deepEqual(missing.calls.requested, [], 'a document that is not written is not asked for');
  const failed = slot({ docs: { 'd-proposal': { state: 'failed', reason: 'refused', failure: { kind: 'unavailable', code: 'X', message: 'private' } } } });
  const failedRoot = doc(failed.slot);
  assert.deepEqual(failed.calls.requested, [], 'a failed read is not asked for again by a paint');
  assert.equal(text(failedRoot.find('openspec-document-failed')?.querySelector('p')), 'This document could not be read.');
  failedRoot.find('openspec-document-failed-retry')!.querySelector('button')!.fire('click');
  assert.deepEqual(failed.calls.requested, ['d-proposal']);
  assert.equal(failedRoot.find('openspec-document-failed'), null, 'Try again takes the failure away at once');
  assert.equal(failedRoot.find('openspec-document-loading')?.focused, 1, 'and shows the document being read, where focus stays');
  doc(failed.slot);
  assert.deepEqual(failed.calls.announced, ['This document could not be read.', 'This document could not be read.'], 'failing again is said again');
  assert.doesNotMatch(text(failedRoot), /private/);
});

const SAMPLE = [
  '# Why', '', 'Plain <b>bold</b> and <script>alert(1)</script> stay text.', '', '<div onclick="x()">block html</div>', '',
  '![a diagram of the flow](https://example.invalid/flow.png)', '',
  '[format notes](https://example.invalid/notes) [plain web](http://example.invalid/) [run](javascript:alert(1)) [local file](file:///workspace/sample/x.md) [mail](mailto:someone@example.invalid) [relative](notes.md)',
].join('\n');
const ready = (text: string, over: Record<string, unknown> = {}): Doc => ({ state: 'ready', at: 5, value: { id: 'd-proposal', path: 'proposal.md', text, shortened: false, complete: true, notRead: null, ...over } });

test('a document is inert, and only http and https links can be activated, through the shell', () => {
  const s = slot({ docs: { 'd-proposal': ready(SAMPLE) } });
  const root = doc(s.slot);
  const body = root.find('document-text')!;
  assert.ok(body.matches('.ap-doc-markdown'));
  for (const tag of ['script', 'b', 'div', 'img']) assert.equal(body.querySelectorAll(tag).length, 0, `${tag} is not made`);
  assert.match(text(body), /Plain <b>bold<\/b> and <script>alert\(1\)<\/script> stay text\./);
  assert.match(text(body), /a diagram of the flow/, 'an image shows only its alternative text');
  const links = body.querySelectorAll('a');
  assert.deepEqual(links.map(a => [text(a), a.getAttribute('role')]), [['format notes', 'link'], ['plain web', 'link']]);
  for (const name of ['run', 'local file', 'mail', 'relative']) assert.match(text(body), new RegExp(name), `${name} stays as text`);
  links[0]!.fire('click', { isTrusted: false });
  assert.deepEqual(s.calls.urls, [], 'only explicit activation asks the host');
  links[0]!.fire('click');
  links[1]!.fire('keydown', { key: 'Enter' });
  assert.deepEqual(s.calls.urls, ['https://example.invalid/notes', 'http://example.invalid/']);
  assert.equal(root.find('openspec-document-body')!.dataset.findKey, JSON.stringify([identity, 'd-proposal', 5]), 'Find has a key for this document');
});

test('a plain document, a shortened one and one listed but not read', () => {
  const plain = doc(slot({ docs: { 'd-proposal': ready('<b>raw</b>', { path: 'notes.txt' }) } }).slot);
  assert.equal(plain.find('document-text')!.tagName, 'PRE');
  assert.equal(text(plain.find('document-text')), '<b>raw</b>');
  const cut = doc(slot({ docs: { 'd-proposal': ready('# Part', { complete: false }) } }).slot);
  assert.equal(text(cut.find('openspec-document-partial')), 'Only the first part of this document is shown.');
  const notRead = doc(slot({ docs: { 'd-proposal': ready('', { notRead: { complete: false, reasons: ['file-oversized'] } }) } }).slot);
  assert.equal(text(notRead.find('openspec-document-state')), 'Proposal · not read, larger than 256 KB');
  assert.equal(notRead.find('document-text'), null);
});

// --- History ---------------------------------------------------------------------------------------------

test('History lists the plans, the updates that match no task and the plans that may belong here', () => {
  const s = slot({ evidence: evidence({ plans: [{ plan: plan('p-1'), title: 'Export for large workspaces', lifecycle: 'finished', reportedAt: ago(12), archived: true, movedWithArchive: true }] }) });
  const root = history(s.slot);
  assert.equal(text(root.find('openspec-history-files')), 'This view does not show the history of the files themselves.');
  assert.deepEqual(root.querySelectorAll('h4').map(text), ['Plans for this change', 'Agent updates that match no task', 'Plans that may belong here']);
  assert.equal(text(root.find('openspec-linked-0')?.querySelector('.ap-note')), 'Finished · updated 12 minutes ago · Moved with the archive');
  root.find('openspec-linked-0-open')!.fire('click');
  root.find('openspec-unattached-0-open')!.fire('click');
  assert.deepEqual(JSON.parse(JSON.stringify(s.calls.opened)), [plan('p-1'), plan('p-2')]);
  assert.equal(root.find('openspec-linked-0-open')!.getAttribute('aria-label'), 'Open plan: Export for large workspaces');
  assert.equal(text(root.find('openspec-unmatched-0')), 'Check the export on a slow networkPending');
  assert.match(text(root.find('openspec-unattached-0')), /An archived change has the same name, so this plan is shown under both\./);
  assert.equal(root.find('openspec-evidence-incomplete'), null);
});

test('a match whose task text changed is listed as matching no task, never on one', () => {
  const edited = { ...match(TASKS[2]!), task: { file: TASKS[2]!.file, line: TASKS[2]!.line, text: 'Remove old exports nightly' } };
  const root = history(slot({ evidence: evidence({ matched: [edited], unmatched: [] }) }).slot);
  assert.equal(text(root.find('openspec-unmatched-0')?.querySelector('.ap-trow-title')), 'Remove old exports nightly');
});

test('History distinguishes a budget-cut task list from a mismatched reported task', () => {
  for (const omittedLists of [['tasks'] as const, undefined]) {
    const change = reading({ tasks: TASKS.slice(0, 1), omittedLists: omittedLists ? [...omittedLists] : undefined });
    const matched = [match(TASKS[0]!), match(TASKS[3]!)];
    const s = slot({ change, changeBudgetCut: true, evidence: evidence({ matched }) }).slot;
    const root = history(s);
    assert.equal(text(root.find('openspec-unmatched-0')), 'Check the export on a slow networkPending', 'the genuinely unmatched update stays');
    assert.equal(root.find('openspec-unmatched-1'), null, 'neither service match is relabelled unmatched');
    assert.match(text(root.find('openspec-evidence-tasks-incomplete')), /too large to show every task/);
    assert.equal(root.find('openspec-evidence-incomplete'), null, 'the evidence reply itself was complete');
    assert.equal(list(s).find('openspec-agent-line'), null, 'the guest cannot re-check uniqueness from the partial task list');
  }
});

test('nothing linked, unavailable, failed, loading and possibly incomplete each say so', () => {
  const none = history(slot({ evidence: evidence({ plans: [], unmatched: [], unattached: [] }) }).slot);
  assert.equal(text(none.find('openspec-no-linked-plans')), 'No plan from agents names the documents of this change.');
  assert.doesNotMatch(text(none), /no work|nothing was/i);
  const unverified = slot({ evidence: evidence({ available: false, reason: 'source-unverified', plans: [], matched: [], unmatched: [], unattached: [] }) });
  const unverifiedRoot = history(unverified.slot);
  assert.equal(text(unverifiedRoot.find('openspec-evidence-unavailable')?.querySelector('p')), 'Updates from agents could not be read.');
  assert.equal(text(unverifiedRoot.find('openspec-evidence-why')), 'This progress service is not connected to a verified OpenCode setup.');
  unverifiedRoot.find('openspec-evidence-retry')!.querySelector('button')!.fire('click');
  assert.equal(unverified.calls.refreshed, 1);
  const failed = history(slot({ evidence: { failed: 'failed' } }).slot);
  assert.ok(failed.find('openspec-evidence-unavailable'));
  assert.equal(failed.find('openspec-evidence-why'), null, 'no reason is invented, and no code is shown');
  assert.doesNotMatch(text(failed), /FAILED|private/);
  for (const reason of ['source-unverified', 'binding']) {
    const refused = history(slot({ evidence: { failed: reason } }).slot);
    assert.equal(text(refused.find('openspec-evidence-why')), 'This progress service is not connected to a verified OpenCode setup.', `refused: ${reason}`);
    assert.doesNotMatch(text(refused), /unverified|binding/i);
  }
  assert.ok(history(slot({ evidence: 'loading' }).slot).find('openspec-evidence-loading'));
  const partial = history(slot({ evidence: evidence({ completeness: { complete: false, reasons: ['bound-reached'] } }) }).slot);
  assert.equal(text(partial.find('openspec-evidence-incomplete')), 'Some plans may be missing here.');
});

test('every view says when the change is being read again or could not be read', () => {
  for (const render of [list, doc]) {
    assert.ok(render(slot({ change: 'loading' }).slot).find('openspec-change-loading'));
    const s = slot({ change: 'failed' });
    render(s.slot).find('openspec-change-failed-retry')!.querySelector('button')!.fire('click');
    assert.equal(s.calls.refreshed, 1);
  }
});

test('outcomes are said once through the frame, and the views keep no status line of their own', () => {
  const failed = slot({ change: 'failed' });
  for (const render of [list, doc, list]) render(failed.slot);
  assert.deepEqual(failed.calls.announced, ['OpenSpec changes could not be read.'], 'a repaint, or another view of the same reading, says nothing more');
  const back = failed.slot.change as any;
  back.change = { state: 'loading' }; list(failed.slot);
  back.change = { state: 'failed', reason: 'unavailable', failure: { kind: 'unavailable', code: 'X', message: 'x' } }; list(failed.slot);
  assert.equal(failed.calls.announced.length, 2, 'failing again after Try again is said again');
  mod.readingViews.retire!('close');
  list(failed.slot);
  assert.equal(failed.calls.announced.length, 3, 'a new reading says its state afresh');

  const document = slot({ docs: { 'd-proposal': { state: 'failed', reason: 'refused', failure: { kind: 'unavailable', code: 'X', message: 'private' } } } });
  doc(document.slot); doc(document.slot);
  assert.deepEqual(document.calls.announced, ['This document could not be read.']);

  const refused = slot({ evidence: { failed: 'binding' } });
  history(refused.slot); history(refused.slot);
  assert.deepEqual(refused.calls.announced, ['Updates from agents could not be read. This progress service is not connected to a verified OpenCode setup.']);
  const plain = slot({ evidence: { failed: 'failed' } });
  history(plain.slot);
  assert.deepEqual(plain.calls.announced, ['Updates from agents could not be read.']);

  const quiet = slot({ evidence: 'loading', change: 'loading' });
  for (const render of [list, doc, history]) render(quiet.slot);
  const ready = slot();
  for (const render of [list, doc, history]) render(ready.slot);
  assert.deepEqual([...quiet.calls.announced, ...ready.calls.announced], [], 'reading and ready states say nothing; the kit spinner names what is read');

  for (const s of [failed, document, refused, slot(), quiet]) {
    for (const render of [list, doc, history]) {
      const roles = render(s.slot).all().filter(n => n.getAttribute('role') === 'status' || n.getAttribute('aria-live'));
      assert.deepEqual(roles.map(n => n.className), roles.map(() => 'oc-sdk oc-sdk-spinner'), 'only the kit spinner is a status');
    }
  }
});

// --- Words -------------------------------------------------------------------------------------------------

/** Every painted text, accessible name and tooltip of a tree. */
const words = (root: Node) => [text(root), ...root.all().flatMap(n => [n.getAttribute('aria-label') ?? '', n.title])].filter(Boolean);
const LITERALS = ['OpenSpec', 'OpenCode', ...TASKS.map(t => t.text), 'Export for large workspaces', 'Check the export on a slow network', 'Notes export follow-up'];

test('no view in any language uses the internal words or "at least"', () => {
  for (const locale of ['en', 'ru', 'zh-CN'] as const) {
    const trees = [
      list(slot({ locale, unfinished: true, change: reading({ taskCounts: { tracking: 'tracked', checked: 5, total: 9, exact: true }, tasks: TASKS.map(t => ({ ...t, checked: true })) }) }).slot),
      list(slot({ locale }).slot), list(slot({ locale, change: reading({ taskFiles: [{ file: 'tasks/backend.md', state: 'read' }, { file: 'tasks/ui.md', state: 'not-read', reason: 'file-linked' }] }) }).slot),
      ...(['none', 'not-written', 'unknown'] as const).map(tracking => list(slot({ locale, change: reading({ taskCounts: { tracking, checked: 0, total: null, exact: false }, taskFiles: [], tasks: [] }) }).slot)),
      list(slot({ locale, evidence: evidence({ matched: [match(TASKS[1]!, { assignee: 'ses_x', since: { at: ago(40), exact: false } })] }) }).slot),
      doc(slot({ locale }).slot), doc(slot({ locale, selected: 'd-design' }).slot), doc(slot({ locale, docs: { 'd-proposal': ready('# Why', { complete: false }) } }).slot),
      doc(slot({ locale, docs: { 'd-proposal': { state: 'failed', reason: 'refused', failure: { kind: 'unavailable', code: 'X', message: 'x' } } } }).slot),
      history(slot({ locale }).slot), history(slot({ locale, evidence: evidence({ plans: [], completeness: { complete: false, reasons: ['bound-reached'] } }) }).slot),
      history(slot({ locale, evidence: evidence({ available: false, reason: 'source-unverified' }) }).slot), history(slot({ locale, evidence: 'loading' }).slot),
      list(slot({ locale, change: 'loading' }).slot), list(slot({ locale, change: 'failed' }).slot),
    ];
    for (const tree of trees) for (const said of words(tree)) assert.deepEqual(internalCopy(said, LITERALS), [], `${locale}: ${said}`);
    for (const said of Object.values(mod.readingViewsStrings).map((w: any) => w[locale])) assert.deepEqual(internalCopy(said, LITERALS), [], `${locale}: ${said}`);
  }
});

test('the agreed English wording', () => {
  const w = (key: string) => mod.readingViewsStrings[key].en;
  assert.equal(w('linkedPlans'), 'Plans for this change');
  assert.equal(w('unmatched'), 'Agent updates that match no task');
  assert.equal(w('unattached'), 'Plans that may belong here');
  assert.equal(w('evidenceUnavailable'), 'Updates from agents could not be read.');
  assert.match(w('agentLine'), /^Agents: /, 'the List line is labelled as coming from agents');
  for (const [key, value] of Object.entries(mod.readingViewsStrings) as [string, Record<Locale, string>][]) {
    assert.deepEqual(Object.keys(value).sort(), ['en', 'ru', 'zh-CN'], key);
    const holes = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort();
    assert.deepEqual(holes(value.ru), holes(value.en), `${key} ru`);
    assert.deepEqual(holes(value['zh-CN']), holes(value.en), `${key} zh-CN`);
  }
});

test('the module writes no markup, stores nothing, and keeps its rules under its own class', () => {
  const source = readFileSync(new URL('../../ui/shared/openspec-reading-views.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /innerHTML|outerHTML|insertAdjacentHTML|DOMParser|localStorage|sessionStorage|indexedDB/);
  const rules = (mod.READING_VIEWS_CSS as string).split('\n').filter(Boolean);
  assert.ok(rules.length > 0);
  for (const rule of rules) {
    const selectors = rule.replace(/^@media\([^)]*\)\{/, '').split('{')[0]!.split(',');
    for (const selector of selectors) assert.match(selector, /^(?:\[data-device-pointer="coarse"\] )?\.ap-openspec-reading\b/, rule);
  }
});
