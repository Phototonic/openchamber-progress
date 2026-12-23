// List, Document and History for a change (ui/shared/openspec-reading-views.ts), drawn on the fake page
// from synthetic readings: groups that open in place, read-only marks, the unfinished-only choice, unread files in place, the pages of
// the documents, a task document as sections,
// inert documents and active web links only, the evidence lists and their states, and the plain-language rule in three
// languages. The real reader's Find, fit and keyboard path are checked in a rendered browser, not here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { FakeElement } from './fake-page.ts';
import { internalCopy } from './interface-copy.ts';
import { loadUi } from './ui-modules.ts';
import type { ChangeReading, DocumentEntry, EvidenceReply, TaskEvidence, TaskRow } from '../../shared/openspec.ts';

const { page, exports: mod } = loadUi('ui/shared/openspec-reading-views.ts');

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
function slot(o: { locale?: Locale; change?: ChangeReading | 'loading' | 'failed'; changeBudgetCut?: boolean; evidence?: EvidenceReply | 'loading' | { failed: string }; selected?: string | null; mode?: 'sections' | 'text'; groups?: Map<string, boolean>; docs?: Record<string, Doc>; unfinished?: boolean } = {}) {
  const calls = { opened: [] as unknown[], refreshed: 0, views: [] as string[], selected: [] as string[], requested: [] as string[], urls: [] as string[], announced: [] as string[], unfinished: [] as boolean[], modes: [] as string[] };
  const change: any = {
    // Each slot is its own reading, so what one test said is never remembered by the next.
    scopeKey: `scope-${++scopes}`, identity,
    change: o.change === 'loading' ? { state: 'loading' } : o.change === 'failed' ? { state: 'failed', reason: 'unavailable', failure: { kind: 'unavailable', code: 'X', message: 'x' } } : { state: 'ready', value: { route: {}, reading: o.change ?? reading(), completeness: o.changeBudgetCut ? { complete: false, reasons: ['budget-reached'] } : { complete: true, reasons: [] } }, at: 1 },
    evidence: o.evidence === 'loading' ? { state: 'loading' } : o.evidence && 'failed' in o.evidence ? { state: 'failed', reason: o.evidence.failed, failure: { kind: 'unavailable', code: o.evidence.failed.toUpperCase(), message: 'private message' } } : { state: 'ready', value: o.evidence ?? evidence(), at: 1 },
    view: 'list', setView: (v: string) => calls.views.push(v),
    unfinished: o.unfinished ?? false, setUnfinished: (v: boolean) => calls.unfinished.push(v),
    // Every group stands open unless a test is about that.
    groups: o.groups ?? { get: () => true, set() {} },
    documents: { mode: o.mode ?? 'sections', setMode: (mode: string) => calls.modes.push(mode), folds: new Map<string, boolean>(), selected: o.selected ?? null, select: (id: string) => calls.selected.push(id), text: (id: string) => o.docs?.[id] ?? null, request: (id: string) => calls.requested.push(id) },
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
const paint = (root: FakeElement) => { page.body.replaceChildren(root); return root; };
const list = (s: ReturnType<typeof slot>['slot']) => paint(mod.readingViews.renderList(s));
const doc = (s: ReturnType<typeof slot>['slot']) => paint(mod.readingViews.renderDocument(s));
const history = (s: ReturnType<typeof slot>['slot']) => paint(mod.readingViews.renderHistory(s));
/** The elements whose hook starts with this. */
const hooksFrom = (root: FakeElement, prefix: string) => root.descendants().filter(n => n.dataset.testid?.startsWith(prefix));
const text = (n: FakeElement | null | undefined) => (n?.textContent ?? '').replace(/\s+/g, ' ').trim();
/** The tasks shown with the box each has in the file. */
const boxes = (root: FakeElement) => root.querySelectorAll('.ap-tick-line').map(line => line.dataset.done === 'true');
const pages = (root: FakeElement) => root.hooks('tool-document-page');

// --- List ---------------------------------------------------------------------------------------------

test('List is one row for each group with how many of its tasks are ticked; opened, its tasks stand below with read-only marks that mirror the file', () => {
  const groups = new Map<string, boolean>(), s = slot({ groups }), rows = (root: FakeElement) => root.hooks('openspec-group'), closed = list(s.slot);
  assert.deepEqual(closed.querySelectorAll('h3').map(text), ['tasks/backend.md', 'tasks/ui.md'], 'two files: each is named');
  assert.deepEqual(rows(closed).map(r => [text(r.querySelector('.ap-tp-name')), text(r.querySelector('.ap-tp-count')), r.getAttribute('aria-expanded')]),
    [['1. Export service', '1/2', 'true'], ['2. Storage', '0/1', 'false'], ['3. Export dialog', '1/2', 'false']], 'the first one that is not done is open');
  assert.equal(rows(closed)[0]!.getAttribute('aria-label'), '1. Export service. 1 of 2 done.');
  rows(closed)[2]!.click(); rows(closed)[0]!.click();
  assert.deepEqual(rows(list(s.slot)).map(r => r.getAttribute('aria-expanded')), ['false', 'false', 'true'], 'what the reader opened or folded stays so');
  const root = list(slot().slot);
  assert.equal(root.querySelectorAll('input').length, 0, 'a mark is a picture, never a control');
  assert.deepEqual(boxes(root), [true, false, false, true, false]);
  assert.deepEqual(root.querySelectorAll('.ap-tick-line').map(line => text(line.querySelector('.ap-sr'))), ['Done:', 'Not done:', 'Not done:', 'Done:', 'Not done:'], 'and is said');
  assert.equal(text(root.hook('openspec-task-2')?.querySelector('.ap-tick-text')), 'Limit one export per workspace at a time');
  const one = list(slot({ change: reading({ taskFiles: [{ file: 'tasks.md', state: 'read' }], tasks: [row('tasks.md', 2, 1, 'Only task', null)] }) }).slot);
  assert.equal(one.querySelectorAll('h3').length, 0, 'a single file without a heading is not named');
  assert.equal(rows(one).length, 0, 'and one group is nothing to open');
  assert.deepEqual(boxes(one), [false]);
});

test('an unread file is said in its place with its reason, and the other file keeps its tasks', () => {
  const files = (reason: 'file-oversized' | 'file-linked') => reading({ taskFiles: [{ file: 'tasks/backend.md', state: 'read' }, { file: 'tasks/ui.md', state: 'not-read', reason }], tasks: TASKS.slice(0, 3) });
  const root = list(slot({ change: files('file-oversized') }).slot);
  const holders = hooksFrom(root, 'openspec-file-');
  assert.deepEqual(holders.map(h => h.dataset.testid), ['openspec-file-tasks/backend.md', 'openspec-file-tasks/ui.md'], 'the unread file keeps its place');
  assert.equal(text(holders[1]!.hook('openspec-unread-file')), 'tasks/ui.md could not be read: it is larger than 256 KB.');
  assert.equal(boxes(holders[0]!).length, 3);
  assert.equal(root.querySelector('.ap-tp-count'), null, 'no count of a group that may have more tasks');
  assert.equal(text(list(slot({ change: files('file-linked') }).slot).hook('openspec-unread-file')), 'tasks/ui.md could not be read.', 'the size is claimed only for an oversized file');
  const written = list(slot({ change: reading({ taskFiles: [{ file: 'tasks/backend.md', state: 'read' }, { file: 'tasks/ui.md', state: 'not-written' }], tasks: TASKS.slice(0, 3) }) }).slot);
  assert.equal(text(written.hook('openspec-unwritten-file')), 'tasks/ui.md is not written yet.');
});

test('both no-task states and an unknown task list each say so in one line', () => {
  const none = (tracking: 'none' | 'not-written' | 'unknown') => list(slot({ change: reading({ taskCounts: { tracking, checked: 0, total: null, exact: tracking !== 'unknown' }, taskFiles: [], tasks: [] }) }).slot);
  assert.equal(text(none('none').hook('openspec-no-tasks-no-tracking')), 'This change’s schema has no task list.');
  assert.equal(text(none('not-written').hook('openspec-no-tasks-not-written')), 'No task file is written yet.');
  assert.equal(text(none('unknown').hook('openspec-no-tasks-unknown')), 'The tasks of this change are not known.');
  for (const tracking of ['none', 'not-written', 'unknown'] as const) assert.equal(boxes(none(tracking)).length, 0);
});

test('the reading holds the unfinished-only choice, and List draws no toggle of its own', () => {
  const all = list(slot().slot);
  assert.equal(all.hook('list-filter-unfinished'), null, 'the toggle is in the view row the shell draws');
  assert.deepEqual(boxes(all), [true, false, false, true, false]);
  const s = slot({ unfinished: true });
  const root = list(s.slot);
  assert.deepEqual(boxes(root), [false, false, false], 'checked tasks are hidden');
  assert.deepEqual(root.hooks('openspec-group').map(r => text(r.querySelector('.ap-tp-count'))), ['1/2', '0/1', '1/2'], 'a group still counts all of its tasks');
  assert.deepEqual(s.calls.unfinished, [], 'a paint never changes the choice');
  const allChecked = reading({ tasks: TASKS.map(t => ({ ...t, checked: true })) });
  const done = list(slot({ change: allChecked, unfinished: true }).slot);
  assert.equal(text(done.hook('openspec-all-checked')), 'Every task is checked.');
  assert.equal(hooksFrom(done, 'openspec-file-').length, 2, 'the file groups stay');
  assert.equal(list(slot({ change: allChecked }).slot).hook('openspec-all-checked'), null, 'only the filter says every task is checked');
});

test('with tasks left unread, the filter says only that the tasks it read are checked', () => {
  const read = TASKS.slice(0, 3).map(t => ({ ...t, checked: true }));
  const unread = reading({ taskCounts: { tracking: 'tracked', checked: 3, total: null, exact: false }, taskFiles: [{ file: 'tasks/backend.md', state: 'read' }, { file: 'tasks/ui.md', state: 'not-read', reason: 'file-oversized' }], tasks: read });
  const shorter = reading({ taskCounts: { tracking: 'tracked', checked: 3, total: 9, exact: true }, tasks: read });
  const words = { en: 'Every task that was read is checked.', ru: 'Все прочитанные задачи отмечены.', 'zh-CN': '所有已读取的任务均已勾选。' } as const;
  for (const change of [unread, shorter]) {
    for (const locale of ['en', 'ru', 'zh-CN'] as const) {
      const root = list(slot({ change, unfinished: true, locale }).slot);
      assert.equal(text(root.hook('openspec-all-checked')), words[locale], `${locale}: no claim about tasks that were not read`);
    }
  }
});

test('a lower-bound time keeps its qualifier when the age has no number', () => {
  const words = { en: 'yesterday or earlier', ru: 'вчера или раньше', 'zh-CN': '昨天或更早' } as const;
  for (const locale of ['en', 'ru', 'zh-CN'] as const) {
    const s = slot({ locale, evidence: evidence({ matched: [match(TASKS[4]!, { since: { at: ago(26 * 60), exact: false } })] }) });
    const time = list(s.slot).hook('openspec-agent-line')!.querySelector('time')!;
    assert.equal(text(time), words[locale], `${locale}: a named day is not shown as exact`);
    assert.equal(time.dataset.age, undefined, 'a lower bound does not tick');
  }
});

test('evidence attaches only where the data layer attached it, as a separate line from agents', () => {
  const edited = { ...match(TASKS[2]!), task: { file: TASKS[2]!.file, line: TASKS[2]!.line, text: 'Remove old exports nightly' } };
  const moved = { ...match(TASKS[0]!), task: { file: 'tasks/backend.md', line: 99, text: TASKS[0]!.text } };
  const s = slot({ evidence: evidence({ matched: [match(TASKS[1]!, { assignee: 'ses_helper_ffeedd', blocker: { reason: 'Waiting for the <b>schema</b>', reportedAt: ago(5) } }), edited, moved, match(TASKS[4]!, { since: { at: ago(30), exact: false }, reporter: null })] }) });
  const root = list(s.slot);
  const lines = hooksFrom(root, 'openspec-agent-line');
  assert.equal(lines.length, 2, 'the edited and the moved match are not shown on a task');
  assert.ok(root.hook('openspec-task-2')!.hook('openspec-agent-line'));
  assert.equal(root.hook('openspec-task-3')!.hook('openspec-agent-line'), null);
  assert.equal(root.hook('openspec-task-1')!.hook('openspec-agent-line'), null);
  assert.equal(text(lines[0]), 'Agents: In progress · Session …a1b2c3 · 12 minutes ago · assigned to Session …ffeedd · Waiting for the <b>schema</b>');
  assert.equal(lines[0]!.querySelectorAll('b').length, 0, 'an agent\'s text stays text');
  assert.equal(text(lines[1]), 'Agents: In progress · 30 minutes ago or earlier', 'a lower-bound time says so; a missing sender drops its part');
  assert.equal(root.hook('openspec-task-2')!.dataset.done, 'false', 'evidence never changes a mark');
  const named = slot({ evidence: evidence() });
  named.slot.calls.sessionLabel = (id: string) => `Named ${id.length}`;
  assert.match(text(list(named.slot).hook('openspec-agent-line')), /· Named 19 ·/, 'a session is named by the shell');
  for (const unavailable of [evidence({ available: false, reason: 'source-unverified' }), 'loading' as const, { failed: 'failed' }]) {
    assert.equal(hooksFrom(list(slot({ evidence: unavailable }).slot), 'openspec-agent-line').length, 0);
  }
  const twice = reading({ tasks: [...TASKS, row('tasks/ui.md', 9, 6, TASKS[1]!.text, '3. Export dialog')] });
  assert.equal(hooksFrom(list(slot({ change: twice }).slot), 'openspec-agent-line').length, 0, 'text that is not unique attaches nothing');
});

// --- Document ------------------------------------------------------------------------------------------

test('the pages are the documents in order, by capability, and an unwritten or unread one says so', () => {
  const said = (documents: DocumentEntry[]) => pages(doc(slot({ change: reading({ documents }) }).slot)).map(p => p.getAttribute('aria-label'));
  assert.deepEqual(said(DOCUMENTS), [
    'Proposal, written', 'Spec change: note-formats, not read', 'Spec change: workspace-export, written', 'Design, not written yet',
    'Tasks: tasks/ui.md, 1 of 2 done', 'Tasks: tasks/backend.md, 1 of 3 done',
  ]);
  const root = doc(slot().slot);
  assert.deepEqual(pages(root).map(p => text(p.querySelector('.ap-tp-page-name'))), ['Proposal', 'note-formats', 'workspace-export', 'Design', 'tasks/ui.md 1/2', 'tasks/backend.md 1/3']);
  assert.deepEqual(pages(root).map(p => p.title), ['Proposal', 'Spec change: note-formats', 'Spec change: workspace-export', 'Design', 'Tasks: tasks/ui.md', 'Tasks: tasks/backend.md'], 'the short name keeps the whole one at hand');
  assert.deepEqual(said([
    { id: 'a1', path: 'adr/one.md', kind: 'artifact', capability: null, artifact: 'decision-record', state: 'listed' },
    { id: 'a2', path: 'adr/two.md', kind: 'artifact', capability: null, artifact: 'decision-record', state: 'listed' },
    { id: 'a3', path: 'checklist.md', kind: 'artifact', capability: null, artifact: 'checklist', state: 'listed' },
  ]), ['checklist, written', 'decision-record · adr/one.md, written', 'decision-record · adr/two.md, written'], 'a custom schema names files by artifact');
});

test('Document opens the tasks as sections, which reads nothing; its text and the other documents are read when they are shown', () => {
  const s = slot(), root = doc(s.slot);
  assert.deepEqual(s.calls.requested, [], 'the sections are part of the change as read');
  assert.equal(pages(root).find(p => p.getAttribute('aria-current') === 'page')!.dataset.focusKey, 'd-tasks-ui', 'the first document that holds tasks');
  const sheet = root.hook('tool-document-sheet')!;
  assert.deepEqual(sheet.hooks('tool-document-section').map(part => [text(part.querySelector('.ap-tp-part-title')), part.open]), [['3. Export dialog', true]]);
  assert.deepEqual(boxes(sheet), [true, false]);
  assert.equal(sheet.querySelectorAll('input').length, 0);
  assert.match(text(sheet), /They cannot be changed here\./, 'and it is said that the boxes are no controls');
  pages(root).find(p => p.dataset.focusKey === 'd-spec-b')!.click();
  assert.deepEqual(s.calls.selected, ['d-spec-b']);
  root.hook('tool-document-mode-text')!.querySelector('button')!.click();
  assert.deepEqual(s.calls.modes, ['text']);
  root.fire('keydown', { key: 'Escape' });
  assert.deepEqual(s.calls.views, ['map']);
  const asText = slot({ mode: 'text' });
  assert.ok(doc(asText.slot).hook('openspec-document-loading'));
  assert.deepEqual(asText.calls.requested, ['d-tasks-ui'], 'requested once');
  // Where not every task is known no box is shown as the whole: the document is its text.
  const cut = slot({ change: reading({ taskCounts: { tracking: 'tracked', checked: 2, total: null, exact: false } }) }), cutRoot = doc(cut.slot);
  assert.equal(cutRoot.hook('tool-document-sheet'), null);
  assert.equal(cutRoot.hook('tool-document-mode'), null);
  assert.deepEqual(cut.calls.requested, ['d-proposal']);

  const missing = slot({ selected: 'd-design' });
  assert.equal(text(doc(missing.slot).hook('openspec-document-state')), 'Design · not written yet');
  assert.equal(text(doc(slot({ selected: 'd-spec-a' }).slot).hook('openspec-document-state')), 'Spec change: note-formats · not read, larger than 256 KB');
  assert.deepEqual(missing.calls.requested, [], 'a document that is not written is not asked for');
  const failed = slot({ selected: 'd-proposal', docs: { 'd-proposal': { state: 'failed', reason: 'refused', failure: { kind: 'unavailable', code: 'X', message: 'private' } } } });
  const failedRoot = doc(failed.slot);
  assert.deepEqual(failed.calls.requested, [], 'a failed read is not asked for again by a paint');
  assert.equal(text(failedRoot.hook('openspec-document-failed')?.querySelector('p')), 'This document could not be read.');
  failedRoot.hook('openspec-document-failed-retry')!.querySelector('button')!.fire('click');
  assert.deepEqual(failed.calls.requested, ['d-proposal']);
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
  const s = slot({ selected: 'd-proposal', docs: { 'd-proposal': ready(SAMPLE) } });
  const root = doc(s.slot);
  const body = root.hook('document-text')!;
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
  assert.equal(root.hook('openspec-document-body')!.dataset.findKey, JSON.stringify([identity, 'd-proposal', 5]), 'Find has a key for this document');
});

test('a plain document, a shortened one and one listed but not read', () => {
  const plain = doc(slot({ selected: 'd-proposal', docs: { 'd-proposal': ready('<b>raw</b>', { path: 'notes.txt' }) } }).slot);
  assert.equal(plain.hook('document-text')!.tagName, 'PRE');
  assert.equal(text(plain.hook('document-text')), '<b>raw</b>');
  const cut = doc(slot({ selected: 'd-proposal', docs: { 'd-proposal': ready('# Part', { complete: false }) } }).slot);
  assert.equal(text(cut.hook('openspec-document-partial')), 'Only the first part of this document is shown.');
  const notRead = doc(slot({ selected: 'd-proposal', docs: { 'd-proposal': ready('', { notRead: { complete: false, reasons: ['file-oversized'] } }) } }).slot);
  assert.equal(text(notRead.hook('openspec-document-state')), 'Proposal · not read, larger than 256 KB');
  assert.equal(notRead.hook('document-text'), null);
});

// --- History ---------------------------------------------------------------------------------------------

test('History lists the plans, the updates that match no task and the plans that may belong here', () => {
  const s = slot({ evidence: evidence({ plans: [{ plan: plan('p-1'), title: 'Export for large workspaces', lifecycle: 'finished', reportedAt: ago(12), archived: true, movedWithArchive: true }] }) });
  const root = history(s.slot);
  assert.equal(text(root.hook('openspec-history-files')), 'This view does not show the history of the files themselves.');
  assert.deepEqual(root.querySelectorAll('h4').map(text), ['Plans for this change', 'Agent updates that match no task', 'Plans that may belong here']);
  assert.equal(text(root.hook('openspec-linked-0')?.querySelector('.ap-note')), 'Finished · updated 12 minutes ago · Moved with the archive');
  root.hook('openspec-linked-0-open')!.fire('click');
  root.hook('openspec-unattached-0-open')!.fire('click');
  assert.deepEqual(JSON.parse(JSON.stringify(s.calls.opened)), [plan('p-1'), plan('p-2')]);
  assert.equal(root.hook('openspec-linked-0-open')!.getAttribute('aria-label'), 'Open plan: Export for large workspaces');
  assert.equal(text(root.hook('openspec-unmatched-0')), 'Check the export on a slow networkPending');
  assert.match(text(root.hook('openspec-unattached-0')), /An archived change has the same name, so this plan is shown under both\./);
  assert.equal(root.hook('openspec-evidence-incomplete'), null);
});

test('a match whose task text changed is listed as matching no task, never on one', () => {
  const edited = { ...match(TASKS[2]!), task: { file: TASKS[2]!.file, line: TASKS[2]!.line, text: 'Remove old exports nightly' } };
  const root = history(slot({ evidence: evidence({ matched: [edited], unmatched: [] }) }).slot);
  assert.equal(text(root.hook('openspec-unmatched-0')?.querySelector('.ap-trow-title')), 'Remove old exports nightly');
});

test('History distinguishes a budget-cut task list from a mismatched reported task', () => {
  for (const omittedLists of [['tasks'] as const, undefined]) {
    const change = reading({ tasks: TASKS.slice(0, 1), omittedLists: omittedLists ? [...omittedLists] : undefined });
    const matched = [match(TASKS[0]!), match(TASKS[3]!)];
    const s = slot({ change, changeBudgetCut: true, evidence: evidence({ matched }) }).slot;
    const root = history(s);
    assert.equal(text(root.hook('openspec-unmatched-0')), 'Check the export on a slow networkPending', 'the genuinely unmatched update stays');
    assert.equal(root.hook('openspec-unmatched-1'), null, 'neither service match is relabelled unmatched');
    assert.match(text(root.hook('openspec-evidence-tasks-incomplete')), /too large to show every task/);
    assert.equal(root.hook('openspec-evidence-incomplete'), null, 'the evidence reply itself was complete');
    assert.equal(list(s).hook('openspec-agent-line'), null, 'the guest cannot re-check uniqueness from the partial task list');
  }
});

test('nothing linked, unavailable, failed, loading and possibly incomplete each say so', () => {
  const none = history(slot({ evidence: evidence({ plans: [], unmatched: [], unattached: [] }) }).slot);
  assert.equal(text(none.hook('openspec-no-linked-plans')), 'No plan from agents names the documents of this change.');
  assert.doesNotMatch(text(none), /no work|nothing was/i);
  const unverified = slot({ evidence: evidence({ available: false, reason: 'source-unverified', plans: [], matched: [], unmatched: [], unattached: [] }) });
  const unverifiedRoot = history(unverified.slot);
  assert.equal(text(unverifiedRoot.hook('openspec-evidence-unavailable')?.querySelector('p')), 'Updates from agents could not be read.');
  assert.equal(text(unverifiedRoot.hook('openspec-evidence-why')), 'This progress service is not connected to a verified OpenCode setup.');
  unverifiedRoot.hook('openspec-evidence-retry')!.querySelector('button')!.fire('click');
  assert.equal(unverified.calls.refreshed, 1);
  const failed = history(slot({ evidence: { failed: 'failed' } }).slot);
  assert.ok(failed.hook('openspec-evidence-unavailable'));
  assert.equal(failed.hook('openspec-evidence-why'), null, 'no reason is invented, and no code is shown');
  assert.doesNotMatch(text(failed), /FAILED|private/);
  for (const reason of ['source-unverified', 'binding']) {
    const refused = history(slot({ evidence: { failed: reason } }).slot);
    assert.equal(text(refused.hook('openspec-evidence-why')), 'This progress service is not connected to a verified OpenCode setup.', `refused: ${reason}`);
    assert.doesNotMatch(text(refused), /unverified|binding/i);
  }
  assert.ok(history(slot({ evidence: 'loading' }).slot).hook('openspec-evidence-loading'));
  const partial = history(slot({ evidence: evidence({ completeness: { complete: false, reasons: ['bound-reached'] } }) }).slot);
  assert.equal(text(partial.hook('openspec-evidence-incomplete')), 'Some plans may be missing here.');
});

test('every view says when the change is being read again or could not be read', () => {
  for (const render of [list, doc]) {
    assert.ok(render(slot({ change: 'loading' }).slot).hook('openspec-change-loading'));
    const s = slot({ change: 'failed' });
    render(s.slot).hook('openspec-change-failed-retry')!.querySelector('button')!.fire('click');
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

  const document = slot({ selected: 'd-proposal', docs: { 'd-proposal': { state: 'failed', reason: 'refused', failure: { kind: 'unavailable', code: 'X', message: 'private' } } } });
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
      const roles = render(s.slot).descendants().filter(n => n.getAttribute('role') === 'status' || n.getAttribute('aria-live'));
      assert.deepEqual(roles.map(n => n.className), roles.map(() => 'oc-sdk oc-sdk-spinner'), 'only the kit spinner is a status');
    }
  }
});

// --- Words -------------------------------------------------------------------------------------------------

/** Every painted text, accessible name and tooltip of a tree. */
const words = (root: FakeElement) => [text(root), ...root.descendants().flatMap(n => [n.getAttribute('aria-label') ?? '', n.title])].filter(Boolean);
const LITERALS = ['OpenSpec', 'OpenCode', ...TASKS.map(t => t.text), 'Export for large workspaces', 'Check the export on a slow network', 'Notes export follow-up'];

test('no view in any language uses the internal words or "at least"', () => {
  for (const locale of ['en', 'ru', 'zh-CN'] as const) {
    const trees = [
      list(slot({ locale, unfinished: true, change: reading({ taskCounts: { tracking: 'tracked', checked: 5, total: 9, exact: true }, tasks: TASKS.map(t => ({ ...t, checked: true })) }) }).slot),
      list(slot({ locale }).slot), list(slot({ locale, change: reading({ taskFiles: [{ file: 'tasks/backend.md', state: 'read' }, { file: 'tasks/ui.md', state: 'not-read', reason: 'file-linked' }] }) }).slot),
      ...(['none', 'not-written', 'unknown'] as const).map(tracking => list(slot({ locale, change: reading({ taskCounts: { tracking, checked: 0, total: null, exact: false }, taskFiles: [], tasks: [] }) }).slot)),
      list(slot({ locale, evidence: evidence({ matched: [match(TASKS[1]!, { assignee: 'ses_x', since: { at: ago(40), exact: false } })] }) }).slot),
      doc(slot({ locale }).slot), doc(slot({ locale, selected: 'd-design' }).slot), doc(slot({ locale, selected: 'd-proposal', docs: { 'd-proposal': ready('# Why', { complete: false }) } }).slot),
      doc(slot({ locale, selected: 'd-proposal', docs: { 'd-proposal': { state: 'failed', reason: 'refused', failure: { kind: 'unavailable', code: 'X', message: 'x' } } } }).slot),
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
