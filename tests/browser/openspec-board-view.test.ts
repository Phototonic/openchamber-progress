// The stage board, the scope choice, the change header and the route line, rendered into a small document from
// synthetic slots: grouping, the stage not known, the closed Archived group, the empty, failed and unavailable states,
// the scope choice over the host's listed folders and registered repositories, cleaned labels, every route reason, the
// header chooser and the plain-words rule in three languages. Fit and coarse targets are measured in Chromium.
// Synthetic names only: add-export, trim-notes, shared-specs, root /workspace/sample.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import * as shared from '../../shared/openspec.ts';
import * as openspec from '../../ui/shared/openspec.ts';
import * as format from '../../ui/shared/format.ts';
import { internalCopy } from './interface-copy.ts';

const read = (file: string) => readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8');
const transpile = (file: string) => ts.transpileModule(read(file), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const LANGUAGES = ['en', 'ru', 'zh-CN'] as const;
type Language = typeof LANGUAGES[number];

// --- a small document ------------------------------------------------------------------------------

class Node {
  tagName: string; className = ''; dataset: Record<string, string> = {}; attributes: Record<string, string> = {};
  children: Node[] = []; parent: Node | null = null; ownText = ''; title = ''; type = ''; tabIndex = 0; open = false; dateTime = '';
  listeners: Record<string, ((event: unknown) => void)[]> = {};
  classList = { add: (...names: string[]) => { this.className = [...this.className.split(' ').filter(Boolean), ...names].join(' '); }, contains: (name: string) => this.className.split(' ').includes(name) };
  constructor(tagName: string) { this.tagName = tagName.toUpperCase(); }
  get textContent(): string { return this.ownText + this.children.map(c => c.textContent).join(''); }
  set textContent(text: string) { this.ownText = text; this.children = []; }
  get isConnected(): boolean { return this.parent ? this.parent.isConnected : this === body; }
  append(...nodes: (Node | string)[]) { for (const n of nodes) { const node = typeof n === 'string' ? Object.assign(new Node('#text'), { ownText: n }) : n; node.parent = this; this.children.push(node); } }
  setAttribute(key: string, value: string) { this.attributes[key] = value; }
  getAttribute(key: string) { return this.attributes[key] ?? null; }
  removeAttribute(key: string) { delete this.attributes[key]; }
  toggleAttribute(key: string, on: boolean) { if (on) this.attributes[key] = ''; else delete this.attributes[key]; }
  addEventListener(name: string, fn: (event: unknown) => void) { (this.listeners[name] ??= []).push(fn); }
  fire(name: string) { for (const fn of this.listeners[name] ?? []) fn({}); }
  click() { this.fire('click'); }
  matches(selector: string): boolean {
    const id = /^\[data-testid="([^"]+)"\]$/.exec(selector);
    if (id) return this.dataset.testid === id[1];
    if (selector.startsWith('.')) return this.classList.contains(selector.slice(1));
    return this.tagName === selector.toUpperCase();
  }
  all(selector: string): Node[] { return this.children.flatMap(c => [...(c.matches(selector) ? [c] : []), ...c.all(selector)]); }
  querySelector(selector: string): Node | null { return this.all(selector)[0] ?? null; }
  querySelectorAll(selector: string): Node[] { return this.all(selector); }
  hook(id: string) { return this.querySelector(`[data-testid="${id}"]`); }
  hooks(id: string) { return this.querySelectorAll(`[data-testid="${id}"]`); }
  /** Direct children by their hook, in order: what is above the rows. */
  get order() { return this.children.map(c => c.dataset.testid ?? c.className); }
}
const body = new Node('body');
const documentStub = { createElement: (tag: string) => new Node(tag), body, querySelectorAll: (s: string) => body.all(s) };

// --- the module, with the frame's parts as stand-ins -------------------------------------------------

const selects: { holder: Node; props: any }[] = [];
const components = {
  el: (tag: string, className = '', text = '') => { const n = new Node(tag); n.className = className; if (text) n.textContent = text; return n; },
  testid: (node: Node, id: string) => { node.dataset.testid = id; return node; },
  button: (parent: Node, id: string, label: string, onClick: () => void) => {
    const holder = new Node('span'); holder.dataset.testid = id;
    const b = new Node('button'); b.className = 'oc-sdk-btn'; b.textContent = label; b.addEventListener('click', onClick);
    holder.append(b); parent.append(holder); return holder;
  },
  loadingBlock: () => { const n = new Node('div'); n.dataset.testid = 'state-loading'; n.setAttribute('role', 'status'); return n; },
  PHONE_LAYOUT_HOOKS: { pointer: 'data-device-pointer' },
};
const sdk = {
  mountSelect: (root: Node, props: any) => {
    selects.push({ holder: root, props });
    const caption = new Node('span'); caption.className = 'oc-sdk-field-label'; caption.textContent = props.label ?? '';
    const trigger = new Node('button'); trigger.className = 'oc-sdk-trigger'; trigger.setAttribute('aria-labelledby', 'caption');
    trigger.textContent = props.options.find((o: any) => o.id === props.value)?.label ?? props.placeholder ?? 'Select';
    root.append(caption, trigger);
  },
};
const exports: any = {};
runInNewContext(transpile('ui/shared/openspec-board-view.ts'), {
  exports, document: documentStub, Date, JSON,
  require: (name: string) => ({
    '@openchamber/sdk/ui': sdk, '../../shared/openspec.ts': shared, './openspec.ts': openspec, './format.ts': format,
    './components.ts': components, './primitives.ts': { icon: () => new Node('span') },
    // The shell's key, as the shell defines it; the shell itself is not loaded here.
    './openspec-shell.ts': { identityKey: (identity: unknown) => JSON.stringify(identity) },
  } as Record<string, unknown>)[name] ?? {},
});
const { boardView, boardViewStrings, routeSentence, ROUTE_REASON_WORDS, chooserOptions, uncheckedText } = exports;
const S = boardViewStrings as Record<string, Record<Language, string>>;

// --- synthetic slots --------------------------------------------------------------------------------

const DIRECTORY = '/workspace/sample';
const wt = (name: string, archive: string | null = null) => ({ origin: { kind: 'worktree' }, name, archive });
const repo = (name: string) => ({ origin: { kind: 'store', storeId: 'shared-specs' }, name, archive: null });
const tracked = (checked: number, total: number) => ({ tracking: 'tracked', checked, total, exact: true });
const arts = (done: number, total: number, exact = true) => ({ done, total, skipped: 0, exact });
const change = (identity: any, stage: string, over: Record<string, unknown> = {}) => ({ identity, nameValid: true, stage, artifacts: arts(4, 4), tasks: tracked(5, 12), gaps: [], ...over });
const COMMAND = { kind: 'command', reason: null, version: '2.3.0', limitedToDefaultSchema: false };
const NOW = Date.now() - 120_000;

const CHANGES = [
  change(wt('add-export'), 'planning', { artifacts: arts(1, 4), tasks: { tracking: 'not-written', checked: 0, total: null, exact: true } }),
  change(wt('split-reports'), 'unknown', { tasks: { tracking: 'tracked', checked: 0, total: null, exact: false }, gaps: [{ reason: 'file-unreadable', file: 'changes/split-reports/tasks/ui.md' }] }),
  change(wt('tidy-settings'), 'ready', { artifacts: arts(3, 3), tasks: tracked(0, 6) }),
  change(wt('trim-notes'), 'in-progress'),
  change(wt('rename-labels'), 'complete', { tasks: tracked(8, 8) }),
  change(wt('no-list'), 'ready', { tasks: { tracking: 'none', checked: 0, total: null, exact: true } }),
];
const ARCHIVED = [change(wt('old-export', '2026-11-30-old-export'), 'archived', { tasks: tracked(6, 8) })];

const page = (changes: unknown[], over: Record<string, unknown> = {}) => ({
  reply: { route: COMMAND, root: { state: 'ready', token: 'sample-root-token-0001' }, stores: { state: 'listed', stores: [{ id: 'shared-specs' }] }, changes, next: null, completeness: { complete: true, reasons: [] }, ...over },
  changes, next: null, more: 'idle', token: 'sample-root-token-0001', stores: { state: 'listed', stores: [{ id: 'shared-specs' }] }, ...over,
});
const ready = (value: unknown, at = NOW) => ({ state: 'ready', value, at });

function calls() {
  const log: unknown[][] = [];
  return { log, calls: {
    openPlan: (p: unknown) => log.push(['openPlan', p]), back: () => log.push(['back']), refresh: () => log.push(['refresh']), refreshList: () => log.push(['refreshList']),
    chooseChange: (id: unknown) => log.push(['chooseChange', id]), composeDraft: async () => 'added',
    announce: (text: string) => log.push(['announce', text]), openUrl: () => {}, sessionLabel: (id: string) => id,
  } };
}
const OPTIONS = [
  { id: 'dir-sample', kind: 'project', label: 'sample', directory: DIRECTORY, store: null },
  { id: 'dir-tree', kind: 'worktree', label: 'sample-export', directory: '/workspace/sample-export', store: null },
  { id: 'repo-shared', kind: 'repository', label: 'shared-specs', directory: DIRECTORY, store: 'shared-specs' },
];
function stageSlot(o: { locale?: Language; placement?: string; active?: any; archived?: any; store?: string | null; unavailable?: string | null; returned?: any; drafts?: boolean; options?: unknown[] | null; label?: string; openChange?: string | null } = {}) {
  const c = calls();
  const chosen: unknown[] = [], opened: number[] = [], more: boolean[] = [];
  const placement = o.placement ?? 'rail';
  const drafts = o.drafts === false ? null : Object.assign(new Node('div'), { dataset: { testid: 'openspec-drafts' } });
  const slot = {
    locale: o.locale ?? 'en', placement, calls: c.calls, drafts, openChange: o.openChange ?? null,
    scope: { directory: DIRECTORY, store: o.store ?? null, label: o.label ?? o.store ?? 'sample', unavailable: o.unavailable ?? null,
      options: placement === 'rail' ? null : (o.options ?? OPTIONS), choose: (option: unknown) => chosen.push(option) },
    stage: { active: o.active ?? ready(page(CHANGES)), archived: o.archived ?? null, returned: o.returned ?? null, openArchived: () => opened.push(1), more: (a: boolean) => more.push(a) },
  };
  return { slot, log: c.log, chosen, opened, more };
}
const render = (slot: unknown): Node => boardView.renderStageBoard(slot);

function headerSlot(o: { locale?: Language; placement?: string; chooser?: boolean; identity?: any; reply?: any; loading?: boolean; store?: string | null } = {}) {
  const c = calls();
  const identity = o.identity ?? wt('trim-notes');
  const reading = { ...change(identity, 'in-progress'), taskCounts: tracked(5, 12), artifactCounts: arts(4, 4), schema: { name: 'spec-driven', resolved: true }, artifacts: [], applyRequires: [], applyMissing: [], taskFiles: [], tasks: [], documents: [] };
  const base = stageSlot({ placement: o.placement, store: o.store });
  const slot = {
    locale: o.locale ?? 'en', placement: o.placement ?? 'rail', calls: c.calls, scope: base.slot.scope, stage: base.slot.stage,
    chooser: o.chooser ?? (o.placement !== 'board'), actions: null,
    change: {
      identity, change: o.loading ? { state: 'loading' } : ready(o.reply ?? { route: COMMAND, reading, completeness: { complete: true, reasons: [] } }),
      evidence: { state: 'loading' }, view: 'map', setView() {}, documents: {},
    },
  };
  return { slot, log: c.log, header: () => boardView.renderChangeHeader(slot) as Node };
}

/** All words a reader can meet: text, accessible names and tooltips. */
function words(node: Node): string[] {
  const own = [node.ownText, node.attributes['aria-label'] ?? '', node.title].filter(Boolean);
  return [...own, ...node.children.flatMap(words)];
}
const LITERALS = ['openspec', 'OpenSpec', 'OpenChamber', 'add-export', 'split-reports', 'tidy-settings', 'trim-notes', 'rename-labels', 'no-list', 'shared-specs', 'sample', 'tasks/ui.md'];

// --- tests ------------------------------------------------------------------------------------------

test('every string has English, Russian and Chinese, and the lines added beside the approved table are present', () => {
  for (const [key, value] of Object.entries(S)) for (const l of LANGUAGES) assert.ok(value[l]?.trim(), `${key} ${l}`);
  // The table's own keys, kept in the module for the approved wording; anything else must be named in the hand-back.
  const added = ['showMore', 'returnedConflict', 'returnedFailed', 'byFilesArchived'];
  for (const key of added) assert.ok(key in S, key);
  assert.equal(S.byFiles!.en, 'Files read directly, standard layout only');
});

test('rows are grouped under the five stages in order, empty stages take no room, and the stage not known comes after them', () => {
  const { slot, log } = stageSlot();
  const board = render(slot);
  const groups = board.hook('openspec-stages')!.children.map(c => c.dataset.testid);
  assert.deepEqual(groups, ['openspec-stage-planning', 'openspec-stage-ready', 'openspec-stage-in-progress', 'openspec-stage-complete', 'openspec-stage-archived', 'openspec-stage-unknown']);
  assert.equal(board.hook('openspec-stage-ready')!.querySelector('h3')!.textContent, 'Ready · 2');
  assert.deepEqual(board.hook('openspec-stage-ready')!.hooks('openspec-change-row').map(r => r.querySelector('.ap-trow-title')!.textContent), ['tidy-settings', 'no-list'], 'rows keep the service order');
  const progress = board.hook('openspec-stage-in-progress')!.hook('openspec-change-row')!;
  assert.deepEqual(progress.querySelectorAll('.ap-os-count').map(n => n.textContent), ['4/4 artifacts', '5/12 tasks']);
  assert.equal(progress.getAttribute('aria-label'), 'trim-notes. 4/4 artifacts, 5/12 tasks');
  assert.deepEqual(board.hook('openspec-stage-ready')!.hooks('openspec-change-row')[1]!.querySelectorAll('.ap-os-count').map(n => n.textContent), ['4/4 artifacts', 'no task list']);
  assert.deepEqual(board.hook('openspec-stage-planning')!.hook('openspec-change-row')!.querySelectorAll('.ap-os-count').map(n => n.textContent), ['1/4 artifacts', 'no tasks yet']);
  // The stage not known names the file that was not read, inside its change, and stays selectable.
  const unknown = board.hook('openspec-stage-unknown')!;
  assert.equal(unknown.querySelector('h3')!.textContent, 'Stage not known · 1');
  const row = unknown.hook('openspec-change-row')!;
  // A count keeps to one line; the description of a file that was not read may wrap, as a path can be long.
  assert.deepEqual(row.querySelectorAll('.ap-os-count').map(n => n.textContent), ['4/4 artifacts']);
  assert.deepEqual(row.querySelectorAll('.ap-os-count-file').map(n => n.textContent), ['tasks/ui.md not read']);
  assert.equal(row.getAttribute('aria-label'), 'split-reports. 4/4 artifacts, tasks/ui.md not read');
  const css = exports.BOARD_VIEW_CSS as string;
  assert.match(css, /\.ap-meta>\.ap-os-count\{white-space:nowrap\}/);
  assert.match(css, /\.ap-meta>\.ap-os-count-file\{[^}]*white-space:normal[^}]*overflow-wrap:anywhere/);
  row.click();
  assert.deepEqual(JSON.parse(JSON.stringify(log.at(-1))), ['chooseChange', wt('split-reports')]);
  // Rows are keyed by full identity for focus.
  assert.equal(row.dataset.focusKey, JSON.stringify([null, 'split-reports', null]));
});

test('an opened Archived group qualifies its count when its own listing is incomplete or a file was not read', () => {
  const archivedPage = (reasons: string[], changes: unknown[] = ARCHIVED) => page(changes, { reply: { ...page(changes).reply, completeness: { complete: reasons.length === 0, reasons } } });
  const note = (archived: unknown) => render(stageSlot({ archived: ready(archived) }).slot).hook('openspec-stage-archived')!.hook('openspec-archived-note');
  // Linked archive folders were skipped: the active list is complete, the archive is not.
  const skipped = render(stageSlot({ archived: ready(archivedPage(['file-linked'])) }).slot);
  assert.equal(skipped.hook('openspec-stage-route')!.children.some(c => c.textContent === 'the list may be incomplete'), false, 'the active list is complete');
  const group = skipped.hook('openspec-stage-archived')!;
  assert.equal(group.hook('openspec-archived-toggle')!.textContent, 'Archived · 1');
  const qualified = group.hook('openspec-archived-note')!;
  assert.deepEqual(qualified.children.map(c => c.textContent), ['the list may be incomplete']);
  assert.ok(group.children[0]!.children.indexOf(qualified) < group.children[0]!.children.indexOf(group.querySelector('ul')!), 'before its rows');
  // A file not read in an archived change is counted, and the list stays whole.
  const unread = [change(wt('old-export', '2026-11-30-old-export'), 'archived', { tasks: { tracking: 'tracked', checked: 0, total: null, exact: false }, gaps: [{ reason: 'file-unreadable', file: 'changes/archive/2026-11-30-old-export/tasks.md' }] })];
  assert.deepEqual(note(archivedPage(['file-unreadable'], unread))!.children.map(c => c.textContent), ['files not read: 1']);
  // A fact beside the reading is not a gap: an archive read from files, as on the command route, stays unqualified.
  assert.equal(note(archivedPage(['archived-from-files'])), null);
  assert.equal(note(archivedPage([])), null);
  for (const l of LANGUAGES) {
    const text = render(stageSlot({ locale: l, archived: ready(archivedPage(['path-refused'])) }).slot).hook('openspec-archived-note')!.textContent;
    assert.equal(text, S.mayBeIncomplete![l]);
  }
});

test('Archived is closed and unread until opened; opened, it lists its rows and states unchecked tasks', () => {
  const closed = stageSlot();
  const board = render(closed.slot);
  const archived = board.hook('openspec-stage-archived')!;
  const fold = archived.querySelector('details')!;
  assert.equal(fold.open, false);
  assert.equal(archived.hook('openspec-archived-toggle')!.textContent, 'Archived', 'no count is claimed before it is read');
  assert.equal(archived.hooks('openspec-change-row').length, 0);
  fold.open = true; fold.fire('toggle');
  assert.equal(closed.opened.length, 1, 'opening reads it');

  const loading = render(stageSlot({ archived: { state: 'loading' } }).slot).hook('openspec-stage-archived')!;
  assert.equal(loading.querySelector('details')!.open, true);
  assert.ok(loading.hook('state-loading'));

  const opened = stageSlot({ archived: ready(page(ARCHIVED)) });
  const group = render(opened.slot).hook('openspec-stage-archived')!;
  assert.equal(group.querySelector('details')!.open, true);
  assert.equal(group.hook('openspec-archived-toggle')!.textContent, 'Archived · 1');
  const row = group.hook('openspec-change-row')!;
  assert.equal(row.querySelector('.ap-trow-title')!.textContent, '2026-11-30-old-export', 'an archived change is named by its archive entry');
  assert.deepEqual(row.querySelectorAll('.ap-os-count').map(n => n.textContent), ['4/4 artifacts', '6/8 tasks', '2 tasks unchecked']);
  // Closing it again holds across a repaint, without reading again.
  group.querySelector('details')!.open = false; group.querySelector('details')!.fire('toggle');
  assert.equal(render(opened.slot).hook('openspec-stage-archived')!.querySelector('details')!.open, false);
  assert.equal(opened.opened.length, 0);

  const failed = stageSlot({ archived: { state: 'failed', reason: 'failed', failure: { kind: 'unavailable', code: 'X', message: 'x' } } });
  const failedGroup = render(failed.slot).hook('openspec-stage-archived')!;
  assert.equal(failedGroup.hook('openspec-archived-failed')!.getAttribute('role'), 'alert');
  failedGroup.hook('openspec-archived-retry')!.querySelector('button')!.click();
  assert.deepEqual(failed.log.at(-1), ['refreshList']);
});

test('unchecked tasks take the Russian plural forms', () => {
  assert.equal(uncheckedText(1, 'ru'), 'не отмечена 1 задача');
  assert.equal(uncheckedText(3, 'ru'), 'не отмечены 3 задачи');
  assert.equal(uncheckedText(5, 'ru'), 'не отмечено 5 задач');
  assert.equal(uncheckedText(21, 'ru'), 'не отмечена 21 задача');
  assert.equal(uncheckedText(1, 'en'), '1 task unchecked');
  assert.equal(uncheckedText(2, 'zh-CN'), '2 项任务未勾选');
});

test('empty, failed and unavailable states say which, in one line, with a retry only for a failure', () => {
  const noFolder = render(stageSlot({ active: ready(page([], { reply: { ...page([]).reply, root: { state: 'no-openspec-folder', token: null } } })) }).slot);
  assert.equal(noFolder.hook('openspec-empty')!.textContent, S.noFolder!.en);
  assert.equal(noFolder.hook('openspec-stages'), null);

  const noChanges = render(stageSlot({ active: ready(page([])) }).slot);
  assert.equal(noChanges.hook('openspec-empty')!.textContent, S.noChanges!.en);

  const failing = stageSlot({ active: { state: 'failed', reason: 'failed', failure: { kind: 'unavailable', code: 'X', message: 'x' } } });
  const failed = render(failing.slot);
  assert.equal(failed.hook('openspec-failed')!.getAttribute('role'), 'alert');
  assert.match(failed.hook('openspec-failed')!.textContent, /OpenSpec changes could not be read\./);
  assert.equal(failed.hook('openspec-empty'), null, 'a failed read never says there is nothing');
  failed.hook('openspec-retry')!.querySelector('button')!.click();
  assert.deepEqual(failing.log.at(-1), ['refreshList']);

  const unusable = render(stageSlot({ active: ready(page([], { reply: { ...page([]).reply, root: { state: 'openspec-folder-unusable', token: null } } })) }).slot);
  assert.ok(unusable.hook('openspec-failed'));

  assert.ok(render(stageSlot({ active: { state: 'loading' } }).slot).hook('state-loading'));

  for (const [unavailable, key] of [['not-known', 'notKnownWorktree'], ['removed', 'worktreeGone']] as const) {
    for (const placement of ['rail', 'board']) {
      const box = render(stageSlot({ unavailable, placement }).slot);
      assert.equal(box.hook('openspec-unavailable')!.textContent, S[key]!.en);
      for (const absent of ['openspec-drafts', 'openspec-stage-route', 'openspec-stages', 'state-loading']) assert.equal(box.hook(absent), null, `${unavailable} ${placement}: ${absent}`);
    }
  }

  const conflict = render(stageSlot({ returned: { reason: 'conflict' } }).slot);
  assert.equal(conflict.hook('openspec-returned')!.textContent, S.returnedConflict!.en);
  assert.equal(render(stageSlot({ returned: { reason: 'not-found' } }).slot).hook('openspec-returned')!.textContent, S.returnedFailed!.en);
});

test('above the rows: return, heading, scope, the drafts row and the route line, in that order', () => {
  const board = render(stageSlot({ placement: 'board' }).slot);
  assert.deepEqual(board.order, ['openspec-back', 'openspec-stage-heading', 'openspec-scope', 'openspec-drafts', 'openspec-stage-route', 'openspec-stages']);
  assert.equal(board.hook('openspec-back')!.textContent, 'Back to plans');
  assert.equal(board.hook('openspec-stage-heading')!.tagName, 'H2');
  const narrow = render(stageSlot({ placement: 'board-narrow' }).slot);
  assert.deepEqual(narrow.order.slice(0, 5), ['openspec-back', 'openspec-stage-heading', 'openspec-scope', 'openspec-drafts', 'openspec-stage-route']);
  // On the rail the temporary panel paints Back and the heading above the slot.
  const rail = render(stageSlot({ placement: 'rail' }).slot);
  assert.deepEqual(rail.order, ['openspec-scope-line', 'openspec-drafts', 'openspec-stage-route', 'openspec-stages']);
  assert.equal(rail.hook('openspec-scope-line')!.textContent, 'Worktree sample');
  assert.equal(rail.hook('openspec-scope'), null, 'the rail reads the session worktree and offers no choice');
  // No drafts row: the route line still follows the scope.
  assert.deepEqual(render(stageSlot({ drafts: false }).slot).order.slice(0, 2), ['openspec-scope-line', 'openspec-stage-route']);
});

test('the board scope choice offers only what the slot lists, labels each by kind, and names a repository apart', () => {
  selects.length = 0;
  const { slot, chosen } = stageSlot({ placement: 'board' });
  const board = render(slot);
  const select = selects.at(-1)!;
  assert.equal(select.holder, board.hook('openspec-scope'));
  assert.deepEqual(select.props.options.map((o: any) => o.label), ['sample · project folder', 'sample-export · worktree', 'shared-specs · registered OpenSpec repository']);
  assert.deepEqual(select.props.options.map((o: any) => o.id), OPTIONS.map(o => o.id), 'nothing but the host-listed folders and the listed repositories');
  assert.equal(select.props.value, 'dir-sample');
  assert.equal(select.props.label, 'Show changes of');
  const trigger = board.hook('openspec-scope')!.querySelector('.oc-sdk-trigger')!;
  assert.equal(trigger.getAttribute('aria-label'), 'Show changes of: sample · project folder');
  assert.equal(trigger.getAttribute('aria-labelledby'), null);
  select.props.onChange('repo-shared');
  assert.equal((chosen[0] as any).store, 'shared-specs');
  select.props.onChange('typed-in-elsewhere');
  assert.equal(chosen.length, 1, 'an id the slot did not list chooses nothing');

  // A registered repository is named by its id as a registered OpenSpec repository, not as a worktree.
  const repoBoard = render(stageSlot({ placement: 'board', store: 'shared-specs', active: ready(page([change(repo('add-export'), 'in-progress')])) }).slot);
  assert.equal(selects.at(-1)!.props.value, 'repo-shared');
  assert.equal(repoBoard.hook('openspec-scope-line')!.textContent, 'Registered OpenSpec repository shared-specs');
  assert.deepEqual(repoBoard.order.slice(0, 5), ['openspec-back', 'openspec-stage-heading', 'openspec-scope', 'openspec-scope-line', 'openspec-drafts']);
  // Chosen while its list is read again: not yet among the options, so its own name stands in.
  render(stageSlot({ placement: 'board', store: 'shared-specs', options: OPTIONS.slice(0, 2), active: { state: 'loading' } }).slot);
  assert.equal(selects.at(-1)!.props.value, null);
  assert.equal(selects.at(-1)!.props.placeholder, 'shared-specs · registered OpenSpec repository');
  for (const l of LANGUAGES) {
    render(stageSlot({ placement: 'board', locale: l }).slot);
    assert.deepEqual(selects.at(-1)!.props.options.map((o: any) => o.label.split(' · ')[1]), [S.scopeProject![l], S.scopeWorktree![l], S.scopeRepo![l]]);
  }
});

test('unusual names get a cleaned, shortened label; the full cleaned wording stays in the accessible name', () => {
  const hostile = 'Draft‮ Notes\n(copy)\u0007';
  const long = `improve-${'export-formats-'.repeat(12)}end`;
  const board = render(stageSlot({ active: ready(page([change(wt(hostile), 'planning', { nameValid: false }), change(wt(long), 'planning')])) }).slot);
  const [bad, longRow] = board.hooks('openspec-change-row');
  const shown = bad!.querySelector('.ap-trow-title')!.textContent;
  assert.equal(shown, 'Draft Notes (copy)');
  assert.doesNotMatch(bad!.getAttribute('aria-label')!, /[\u0000-\u001f‪-‮⁦-⁩]/u);
  const title = longRow!.querySelector('.ap-trow-title')!;
  assert.ok(title.textContent.length < long.length && title.textContent.endsWith('…'), 'a long label is shortened');
  assert.equal(title.title, long);
  assert.ok(longRow!.getAttribute('aria-label')!.startsWith(`${long}.`));
});

test('every route reason maps as designed, in three languages', () => {
  const files = (reason: string, version: string | null = null) => ({ kind: 'file', reason, version, limitedToDefaultSchema: true });
  const expected: Record<string, string | null> = {
    'command-not-found': 'whyNotFound', 'command-disabled': null, 'form-not-supported': 'whyForm', 'version-not-plain': 'whyForm',
    'version-not-tested': 'whyVersion', 'version-mismatch': 'whyVersionMismatchUnknown', 'version-check-failed': 'whyVersionFailed', 'link-not-created': 'whyFolder', 'runtime-folder-unusable': 'whyFolder', 'runtime-folder-in-root': 'whyFolder',
  };
  assert.deepEqual([...shared.ROUTE_REASONS].sort(), Object.keys(expected).sort(), 'every code the contract has is covered');
  assert.deepEqual(JSON.parse(JSON.stringify(ROUTE_REASON_WORDS)), expected);
  for (const l of LANGUAGES) {
    const join = l === 'zh-CN' ? '：' : ': ';
    for (const reason of shared.ROUTE_REASONS) {
      const versioned = reason === 'version-not-tested';
      const text = routeSentence(files(reason, versioned ? '2.4.0' : null), l);
      const word = expected[reason];
      assert.equal(text, word === null ? S.byFiles![l] : `${S.byFiles![l]}${join}${S[word]![l]!.replace('{v}', '2.4.0')}`, `${reason} ${l}`);
      if (versioned) assert.ok(text.includes('2.4.0'), 'the version found is named');
      assert.doesNotMatch(text, /\{|\}/);
    }
    // Older replies retain the reason without a number. Unsafe version text is never interpolated.
    assert.equal(routeSentence(files('version-not-tested', null), l), `${S.byFiles![l]}${join}${S.whyVersionUnknown![l]}`);
    assert.equal(routeSentence(files('version-mismatch', null), l), `${S.byFiles![l]}${join}${S.whyVersionMismatchUnknown![l]}`);
    assert.equal(routeSentence(files('version-not-tested', '/synthetic/install'), l), `${S.byFiles![l]}${join}${S.whyVersionUnknown![l]}`);
    assert.equal(routeSentence(files('version-mismatch', '2.2.0'), l), `${S.byFiles![l]}${join}${S.whyVersionMismatchUnknown![l]}`);
    assert.equal(routeSentence(COMMAND, l), S.byCommand![l]!.replace('{v}', '2.3.0'));
    // A command that was used and failed: the files sentence and the error, beside what the files gave.
    assert.equal(routeSentence({ kind: 'command', reason: null, version: '2.3.0', limitedToDefaultSchema: true }, l), `${S.byFiles![l]}${join}${S.whyFailed![l]}`);
    const failedCheck = files('version-check-failed');
    for (const [cause, word] of [['command-failed', 'whyVersionFailed'], ['command-timed-out', 'whyVersionTimedOut'], ['output-too-large', 'whyVersionOverflow'], ['reply-unusable', 'whyVersionReply']] as const) {
      assert.equal(routeSentence(failedCheck, l, ['schema-unresolved', cause]), `${S.byFiles![l]}${join}${S[word]![l]}`);
    }
  }
  assert.equal(routeSentence(files('version-not-tested', '2.3.1'), 'en'), 'Files read directly, standard layout only: openspec 2.3.1 is not supported yet');
  assert.equal(routeSentence(files('form-not-supported'), 'en'), 'Files read directly, standard layout only: this way of installing openspec is not supported');
  assert.equal(routeSentence(files('command-disabled'), 'en'), 'Files read directly, standard layout only', 'no reason, no permission state, no trailing colon');
});

test('an archived change read from its files by design says so, with no failure wording', () => {
  const archivedRoute = { kind: 'command', reason: null, version: '2.3.0', limitedToDefaultSchema: true };
  for (const l of LANGUAGES) {
    const text = routeSentence(archivedRoute, l, ['archived-from-files']);
    assert.equal(text, S.byFilesArchived![l]);
    assert.ok(!text.includes(S.whyFailed![l]!), `${l}: no failure`);
    assert.deepEqual(internalCopy(text, LITERALS), []);
  }
  // Without the reason, the same route is a command that failed.
  assert.equal(routeSentence(archivedRoute, 'en'), 'Files read directly, standard layout only: openspec stopped with an error');
  // In the header of an archived change, from the reply's completeness.
  const identity = wt('old-export', '2026-11-30-old-export');
  const reading = { ...change(identity, 'archived'), taskCounts: tracked(6, 8), artifactCounts: arts(4, 4), schema: { name: 'spec-driven', resolved: true }, artifacts: [], applyRequires: [], applyMissing: [], taskFiles: [], tasks: [], documents: [] };
  const head = headerSlot({ identity, reply: { route: archivedRoute, reading, completeness: { complete: false, reasons: ['archived-from-files'] } } }).header();
  assert.equal(head.hook('openspec-change-route-text')!.textContent, 'Archived change: its files read directly, standard layout only');
  assert.doesNotMatch(head.hook('openspec-change-route')!.textContent, /stopped with an error/);
});

test('the route line has the reading time, files not read, a list that may be incomplete, and Refresh; it never says default schema or asks for approval', () => {
  const gaps = [{ reason: 'file-unreadable', file: 'changes/split-reports/tasks/ui.md' }];
  const active = ready(page([change(wt('split-reports'), 'unknown', { gaps })], { reply: { ...page([]).reply, route: { kind: 'file', reason: 'command-not-found', version: null, limitedToDefaultSchema: true }, completeness: { complete: false, reasons: ['budget-reached', 'file-unreadable'] } } }));
  const s = stageSlot({ active });
  const line = render(s.slot).hook('openspec-stage-route')!;
  assert.deepEqual(line.children.map(c => c.textContent), ['Files read directly, standard layout only: openspec was not found', 'files not read: 1', 'the list may be incomplete', '2 min ago', 'Refresh']);
  const time = line.querySelector('time')!;
  assert.ok(time.dateTime && time.title, 'the time has its date and a tooltip');
  line.hook('openspec-stage-refresh')!.click();
  assert.deepEqual(s.log.at(-1), ['refreshList']);
  const ok = render(stageSlot({ active: ready(page(CHANGES.filter(c => !c.gaps.length)), Date.now()) }).slot).hook('openspec-stage-route')!;
  assert.deepEqual(ok.children.map(c => c.textContent), ['Read by openspec 2.3.0', 'just now', 'Refresh']);
  for (const l of LANGUAGES) for (const reason of shared.ROUTE_REASONS) {
    const all = words(render(stageSlot({ locale: l, placement: 'board', active: ready(page(CHANGES, { reply: { ...page(CHANGES).reply, route: { kind: 'file', reason, version: reason === 'version-not-tested' ? '2.4.0' : null, limitedToDefaultSchema: true } } })) }).slot)).join(' ');
    assert.doesNotMatch(all, /default schema|схем[аы] по умолчанию|默认架构/i);
    assert.doesNotMatch(all, /approv|permission|разреш|одобр|批准|许可|授权/i);
  }
});

test('Refresh stays in place while the reading comes back, and the result is announced once through the frame', () => {
  const s = stageSlot();
  const said = () => s.log.filter(e => e[0] === 'announce').map(e => e[1]);
  render(s.slot).hook('openspec-stage-refresh')!.click();
  const reloading = render({ ...s.slot, stage: { ...s.slot.stage, active: { state: 'loading' } } });
  const refresh = reloading.hook('openspec-stage-refresh')!;
  assert.ok(refresh, 'the same control is painted through the reload, so focus returns to it');
  assert.equal(refresh.getAttribute('aria-busy'), 'true');
  assert.deepEqual(said(), [], 'nothing is announced while it is read');
  render({ ...s.slot, stage: { ...s.slot.stage, active: ready(page(CHANGES), Date.now() + 1) } });
  assert.deepEqual(said(), ['OpenSpec changes read again']);
  render({ ...s.slot, stage: { ...s.slot.stage, active: ready(page(CHANGES), Date.now() + 2) } });
  assert.deepEqual(said(), ['OpenSpec changes read again'], 'announced once');
  assert.equal(body.hook('openspec-announce'), null, 'the view keeps no status line of its own');
  // A failed reread says so instead.
  const f = stageSlot();
  render(f.slot).hook('openspec-stage-refresh')!.click();
  render({ ...f.slot, stage: { ...f.slot.stage, active: { state: 'failed', reason: 'failed', failure: { kind: 'unavailable', code: 'X', message: 'x' } } } });
  assert.deepEqual(f.log.filter(e => e[0] === 'announce').map(e => e[1]), ['OpenSpec changes could not be read.']);
  // A Refresh left behind by a change of scope is dropped, not announced on the other reading.
  const left = stageSlot();
  render(left.slot).hook('openspec-stage-refresh')!.click();
  const elsewhere = stageSlot({ store: 'shared-specs', active: ready(page([change(repo('add-export'), 'in-progress')]), Date.now() + 5) });
  render(elsewhere.slot);
  render({ ...left.slot, stage: { ...left.slot.stage, active: ready(page(CHANGES), Date.now() + 6) } });
  assert.deepEqual([...left.log, ...elsewhere.log].filter(e => e[0] === 'announce'), [], 'not announced on another scope, nor later on its own');
  // A first opening shows no line while it is read: nothing was asked for.
  assert.equal(render(stageSlot({ active: { state: 'loading' } }).slot).hook('openspec-stage-route'), null);
});

test('the change open beside the stage board is marked current, by its full identity', () => {
  const open = render(stageSlot({ placement: 'board', openChange: JSON.stringify(wt('trim-notes')), archived: ready(page(ARCHIVED)) }).slot);
  const current = open.hooks('openspec-change-row').filter(r => r.getAttribute('aria-current') === 'true');
  assert.deepEqual(current.map(r => r.querySelector('.ap-trow-title')!.textContent), ['trim-notes']);
  // The archived change of another name, and the same name in a registered repository, are not it.
  const archivedOpen = render(stageSlot({ placement: 'board', openChange: JSON.stringify(wt('old-export', '2026-11-30-old-export')), archived: ready(page(ARCHIVED)) }).slot);
  assert.deepEqual(archivedOpen.hooks('openspec-change-row').filter(r => r.getAttribute('aria-current')).map(r => r.querySelector('.ap-trow-title')!.textContent), ['2026-11-30-old-export']);
  const repoOpen = render(stageSlot({ placement: 'board', openChange: JSON.stringify(repo('trim-notes')) }).slot);
  assert.equal(repoOpen.hooks('openspec-change-row').filter(r => r.getAttribute('aria-current')).length, 0);
  assert.equal(render(stageSlot({ placement: 'board', openChange: null }).slot).hooks('openspec-change-row').filter(r => r.getAttribute('aria-current')).length, 0);
});

test('continuation: Show more, its reading and its failure', () => {
  const s = stageSlot({ active: ready(page(CHANGES, { next: 'cursor-2' })) });
  const board = render(s.slot);
  assert.equal(board.hook('openspec-stage-ready')!.querySelector('h3')!.textContent, 'Ready · 2+', 'a group that may grow carries the plus mark');
  const stages = board.hook('openspec-stages')!.children.map(c => c.dataset.testid ?? c.className);
  assert.ok(stages.indexOf('ap-os-more') < stages.indexOf('openspec-stage-archived'), 'Show more follows the active rows');
  board.hook('openspec-more')!.querySelector('button')!.click();
  assert.deepEqual(s.more, [false]);
  assert.ok(render(stageSlot({ active: ready(page(CHANGES, { next: 'cursor-2', more: 'loading' })) }).slot).hook('openspec-stages')!.hook('state-loading'));
  const f = stageSlot({ active: ready(page(CHANGES, { next: 'cursor-2', more: { failed: { kind: 'unavailable', code: 'X', message: 'x' } } })) });
  render(f.slot).hook('openspec-more-retry')!.querySelector('button')!.click();
  assert.deepEqual(f.more, [false]);
});

test('header: name, stage chip and both counts; no chooser beside the stage board; a chooser in stage order elsewhere', () => {
  selects.length = 0;
  const wide = headerSlot({ placement: 'board', chooser: false }).header();
  assert.equal(wide.hook('openspec-chooser'), null);
  assert.equal(wide.hook('openspec-back'), null, 'the stage board beside it holds the return');
  assert.equal(wide.hook('openspec-change-name')!.tagName, 'H2');
  assert.equal(wide.hook('openspec-change-name')!.textContent, 'trim-notes');
  assert.equal(wide.hook('openspec-stage-chip')!.textContent, 'In progress');
  assert.equal(wide.hook('openspec-stage-chip')!.dataset.status, 'in-progress');
  assert.deepEqual(wide.hook('openspec-change-counts')!.children.map(c => c.textContent), ['4/4 artifacts', '5/12 tasks']);
  assert.equal(wide.hook('openspec-scope-line')!.textContent, 'Worktree sample');
  assert.equal(wide.hook('openspec-change-route-text')!.textContent, 'Read by openspec 2.3.0');

  const narrow = headerSlot({ placement: 'board-narrow' });
  const narrowHead = narrow.header();
  assert.equal(narrowHead.order[0], 'openspec-back');
  assert.ok(narrowHead.hook('openspec-chooser'));

  for (const l of LANGUAGES) {
    const rail = headerSlot({ placement: 'rail', locale: l });
    const head = rail.header();
    assert.equal(head.hook('openspec-back'), null, 'on the rail the panel holds the return');
    assert.equal(head.hook('openspec-change-name')!.tagName, 'H3');
    assert.ok(head.hook('openspec-change-name')!.classList.contains('ap-sr'), 'the heading stays for assistive technology');
    const select = selects.at(-1)!;
    assert.deepEqual(select.props.options.map((o: any) => o.label), ['add-export', 'tidy-settings', 'no-list', 'trim-notes', 'rename-labels', 'split-reports'], 'stage order, the stage not known last');
    assert.deepEqual(select.props.options.map((o: any) => o.hint), ['stagePlanning', 'stageReady', 'stageReady', 'stageProgress', 'stageComplete', 'stageUnknown'].map(k => S[k]![l]), 'each option shows its stage');
    assert.ok(select.props.options.every((o: any) => Object.keys(o).sort().join() === 'hint,id,label'), 'plain options, no group headings');
    assert.equal(select.props.value, JSON.stringify([null, 'trim-notes', null]));
    const trigger = head.hook('openspec-chooser')!.querySelector('.oc-sdk-trigger')!;
    assert.equal(trigger.getAttribute('aria-label'), S.chooserName![l]!.replace('{name}', 'trim-notes').replace('{stage}', S.stageProgress![l]!));
    select.props.onChange(JSON.stringify([null, 'add-export', null]));
    assert.deepEqual(JSON.parse(JSON.stringify(rail.log.at(-1))), ['chooseChange', wt('add-export')]);
  }
  // Archived changes join the chooser once read, between Complete and the stage not known.
  const s = stageSlot({ archived: ready(page(ARCHIVED)) });
  assert.deepEqual(chooserOptions(s.slot.stage, 'en').options.map((o: any) => o.label).slice(-2), ['2026-11-30-old-export', 'split-reports']);
});

test('the stage board reads its list again; the change header reads the change', () => {
  const s = stageSlot({ placement: 'board', openChange: JSON.stringify(wt('trim-notes')) });
  render(s.slot).hook('openspec-stage-refresh')!.click();
  assert.deepEqual(s.log.at(-1), ['refreshList'], 'even with a change open beside it');
  const h = headerSlot({ placement: 'board', chooser: false });
  h.header().hook('openspec-change-refresh')!.click();
  assert.deepEqual(h.log.at(-1), ['refresh']);
});

test('a change header Refresh that fails keeps the route line and Refresh, says so in place, and announces it once', () => {
  for (const reason of ['busy', 'failed', 'malformed']) {
    const h = headerSlot({ placement: 'board', chooser: false, identity: wt(`refresh-${reason}`) });
    h.header().hook('openspec-change-refresh')!.click();
    h.slot.change.change = { state: 'loading' } as any;
    assert.ok(h.header().hook('openspec-change-refresh'));
    h.slot.change.change = { state: 'failed', reason, failure: { kind: 'unavailable', code: 'X', message: 'x' } } as any;
    const head = h.header();
    const line = head.hook('openspec-change-route')!;
    assert.ok(line, `${reason}: the route line stays`);
    assert.equal(line.hook('openspec-change-route-text')!.textContent, 'Read by openspec 2.3.0', 'the last reading is still named');
    assert.equal(line.hook('openspec-change-route-failed')!.textContent, 'The change could not be read.');
    const refresh = line.hook('openspec-change-refresh')!;
    assert.ok(refresh, 'Refresh stays as the retry, under the same hook, so focus stays on it');
    assert.equal(refresh.getAttribute('aria-busy'), null);
    assert.deepEqual(h.log.filter(e => e[0] === 'announce').map(e => e[1]), ['The change could not be read.']);
    h.header();
    assert.equal(h.log.filter(e => e[0] === 'announce').length, 1, 'announced once');
    refresh.click();
    assert.deepEqual(h.log.at(-1), ['refresh'], 'Refresh is the retry');
  }
  // A change whose first reading failed still offers Refresh, without a reading to name.
  const first = headerSlot({ identity: wt('never-read') });
  first.slot.change.change = { state: 'failed', reason: 'failed', failure: { kind: 'unavailable', code: 'X', message: 'x' } } as any;
  const line = first.header().hook('openspec-change-route')!;
  assert.equal(line.hook('openspec-change-route-text'), null);
  assert.deepEqual(line.children.map(c => c.textContent), ['The change could not be read.', 'Refresh']);
});

test('retiring the reading drops the held route lines and Refresh, so a reading opened later shows and announces nothing old', () => {
  // A Refresh asked for, then the reading is retired (closed, or another account or session) before it settles.
  const s = stageSlot({ store: 'retired-scope', label: 'retired-scope' });
  render(s.slot).hook('openspec-stage-refresh')!.click();
  boardView.retire();
  const reopened = stageSlot({ store: 'retired-scope', label: 'retired-scope', active: { state: 'loading' } });
  assert.equal(render(reopened.slot).hook('openspec-stage-route'), null, 'no old line while the new reading is read');
  render({ ...reopened.slot, stage: { ...reopened.slot.stage, active: ready(page(CHANGES), Date.now() + 20) } });
  assert.deepEqual([...s.log, ...reopened.log].filter(e => e[0] === 'announce'), [], 'the old Refresh is not announced');
  // A change whose Refresh failed: once retired, a failed reading of it names no old route.
  const h = headerSlot({ identity: wt('retired-change') });
  h.header().hook('openspec-change-refresh')!.click();
  h.slot.change.change = { state: 'failed', reason: 'failed', failure: { kind: 'unavailable', code: 'X', message: 'x' } } as any;
  assert.ok(h.header().hook('openspec-change-route-text'), 'before retiring, the failed Refresh keeps the last reading');
  boardView.retire();
  assert.equal(h.header().hook('openspec-change-route-text'), null);
  // Archived closed by the reader opens again in a new reading.
  const a = stageSlot({ store: 'retired-scope', label: 'retired-scope', archived: ready(page(ARCHIVED)) });
  const fold = render(a.slot).hook('openspec-stage-archived')!.querySelector('details')!;
  fold.open = false; fold.fire('toggle');
  assert.equal(render(a.slot).hook('openspec-stage-archived')!.querySelector('details')!.open, false);
  boardView.retire();
  assert.equal(render(a.slot).hook('openspec-stage-archived')!.querySelector('details')!.open, true);
});

test('the route line takes the whole listing\'s completeness: a later page cut short makes the list possibly incomplete', () => {
  // The shell gathers the completeness of every page read into the held reply.
  const merged = page([...CHANGES, change(wt('later-page'), 'planning')], { next: null, reply: { ...page(CHANGES).reply, next: null, completeness: { complete: false, reasons: ['request-timed-out'] } } });
  const line = render(stageSlot({ active: ready(merged) }).slot).hook('openspec-stage-route')!;
  assert.ok(line.children.some(c => c.textContent === 'the list may be incomplete'));
});

test('a stage Refresh that fails keeps the route line and Refresh, says so in place, and announces it once', () => {
  const FAILED = { state: 'failed', reason: 'busy', failure: { kind: 'unavailable', code: 'X', message: 'x' } };
  // A scope of its own, so no earlier reading of the shared one stands in.
  const s = stageSlot({ placement: 'board', store: 'stage-refresh-fails', label: 'stage-refresh-fails' });
  render(s.slot).hook('openspec-stage-refresh')!.click();
  assert.deepEqual(s.log.at(-1), ['refreshList']);
  render({ ...s.slot, stage: { ...s.slot.stage, active: { state: 'loading' } } });
  const failed = { ...s.slot, stage: { ...s.slot.stage, active: FAILED } };
  const board = render(failed);
  const line = board.hook('openspec-stage-route')!;
  assert.ok(line, 'the route line stays');
  assert.equal(line.hook('openspec-stage-route-text')!.textContent, 'Read by openspec 2.3.0', 'the last reading is still named');
  assert.equal(line.hook('openspec-stage-route-failed')!.textContent, 'OpenSpec changes could not be read.');
  const refresh = line.hook('openspec-stage-refresh')!;
  assert.ok(refresh, 'Refresh stays under the same hook, so focus stays on it');
  assert.equal(refresh.getAttribute('aria-busy'), null);
  assert.equal(board.hook('openspec-failed'), null, 'no second retry beside it');
  assert.deepEqual(s.log.filter(e => e[0] === 'announce').map(e => e[1]), ['OpenSpec changes could not be read.']);
  render(failed);
  assert.equal(s.log.filter(e => e[0] === 'announce').length, 1, 'announced once');
  refresh.click();
  assert.deepEqual(s.log.at(-1), ['refreshList'], 'Refresh is the retry');
  // Read again, the line is the new reading's, with no failure.
  const back = render({ ...s.slot, stage: { ...s.slot.stage, active: ready(page(CHANGES), Date.now() + 10) } });
  assert.equal(back.hook('openspec-stage-route-failed'), null);
  // A list that failed without a Refresh shows the failure on its own, with Try again.
  const never = render(stageSlot({ placement: 'board', store: 'never-read', label: 'never-read', active: FAILED }).slot);
  assert.equal(never.hook('openspec-stage-route'), null);
  assert.ok(never.hook('openspec-retry'));
});

test('the stage list may be incomplete when the reader skipped entries, not for one change\'s own unread file', () => {
  const incomplete = (reasons: string[], changes: unknown[] = CHANGES) =>
    render(stageSlot({ active: ready(page(changes, { reply: { ...page(changes).reply, completeness: { complete: false, reasons } } })) }).slot)
      .hook('openspec-stage-route')!.children.some(c => c.textContent === 'the list may be incomplete');
  assert.equal(incomplete(['file-linked']), true, 'a linked change folder was left out');
  assert.equal(incomplete(['path-refused']), true, 'a refused entry was left out');
  assert.equal(incomplete(['file-unreadable'], []), true, 'a listing that could not be read, with nothing to explain it');
  assert.equal(incomplete(['bound-reached']), true);
  assert.equal(incomplete(['file-unreadable']), false, 'split-reports explains it, and the line counts it as a file not read');
  assert.equal(render(stageSlot().slot).hook('openspec-stage-route')!.children.some(c => c.textContent === 'the list may be incomplete'), false);
});

test('header while the change is read again keeps its row facts, and a reading not fully read gives no task number', () => {
  const loading = headerSlot({ loading: true }).header();
  assert.equal(loading.hook('openspec-stage-chip')!.textContent, 'In progress');
  assert.deepEqual(loading.hook('openspec-change-counts')!.children.map(c => c.textContent), ['4/4 artifacts', '5/12 tasks']);
  assert.ok(loading.hook('state-loading'));
  const identity = wt('split-reports');
  const reading = { ...change(identity, 'unknown'), taskCounts: { tracking: 'tracked', checked: 0, total: null, exact: false }, artifactCounts: arts(3, 4, false), gaps: [{ reason: 'file-unreadable', file: 'changes/split-reports/tasks/ui.md' }], taskFiles: [{ file: 'tasks/ui.md', state: 'not-read', reason: 'file-unreadable' }], schema: { name: null, resolved: true }, artifacts: [], applyRequires: [], applyMissing: [], tasks: [], documents: [] };
  const head = headerSlot({ identity, reply: { route: COMMAND, reading, completeness: { complete: false, reasons: ['file-unreadable'] } } }).header();
  assert.equal(head.hook('openspec-stage-chip')!.textContent, 'Stage not known');
  assert.equal(head.hook('openspec-stage-chip')!.dataset.status, 'waiting-for-you');
  assert.deepEqual(head.hook('openspec-change-counts')!.children.map(c => c.textContent), ['3+/4 artifacts', 'tasks not known'], 'a possibly low count carries the plus mark');
  assert.deepEqual(head.hook('openspec-change-route')!.children.map(c => c.textContent).slice(0, 2), ['Read by openspec 2.3.0', 'files not read: 1'], 'its reason is on the route line, the file counted once');
});

test('plain words: no internal term in any visible string or accessible name, in any language or state', () => {
  const states = (l: Language) => [
    render(stageSlot({ locale: l, placement: 'board', archived: ready(page(ARCHIVED)) }).slot),
    render(stageSlot({ locale: l, placement: 'board', store: 'shared-specs', active: ready(page([change(repo('add-export'), 'in-progress')], { next: 'c', reply: { ...page([]).reply, completeness: { complete: false, reasons: ['budget-reached'] } } })) }).slot),
    render(stageSlot({ locale: l, unavailable: 'not-known' }).slot), render(stageSlot({ locale: l, unavailable: 'removed' }).slot),
    render(stageSlot({ locale: l, returned: { reason: 'conflict' } }).slot), render(stageSlot({ locale: l, returned: { reason: 'failed' } }).slot),
    render(stageSlot({ locale: l, active: { state: 'failed', reason: 'failed', failure: { kind: 'unavailable', code: 'X', message: 'x' } } }).slot),
    render(stageSlot({ locale: l, active: ready(page([])) }).slot),
    render(stageSlot({ locale: l, active: ready(page([], { reply: { ...page([]).reply, root: { state: 'no-openspec-folder', token: null } } })) }).slot),
    headerSlot({ locale: l, placement: 'board-narrow' }).header(), headerSlot({ locale: l, placement: 'board', chooser: false }).header(),
  ];
  for (const l of LANGUAGES) {
    const all = states(l).flatMap(words);
    for (const text of all) assert.deepEqual(internalCopy(text, LITERALS), [], `${l}: ${text}`);
    for (const text of all) assert.doesNotMatch(text, /\{\w+\}|undefined|null/, `${l}: ${text}`);
  }
  for (const [key, value] of Object.entries(S)) for (const l of LANGUAGES) assert.deepEqual(internalCopy(value[l]!, LITERALS), [], `${key} ${l}`);
});

test('the view reaches only the slot, the shared parts and the host kit', () => {
  const imports = [...read('ui/shared/openspec-board-view.ts').matchAll(/^import .* from '([^']+)'/gm)].map(m => m[1]!);
  for (const from of imports) assert.doesNotMatch(from, /openspec-(map|reading|drafts)|(^|\/)(app|source|storage)\.ts$/, from);
  assert.doesNotMatch(read('ui/shared/openspec-board-view.ts').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, ''), /localStorage|sessionStorage|indexedDB|\.storage\b/);
});
