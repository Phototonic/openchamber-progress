// OpenSpec's changes as a section of Project plans, the header of an open change and its route line, rendered on the fake page
// from synthetic slots: stage order, the stage not known, the closed Archived group, the empty and failed states, cleaned
// labels, every route reason and the plain-words rule in three languages. The list itself: project-plans-list.test.ts.
// Synthetic names only: add-export, trim-notes, shared-specs, root /workspace/sample.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as shared from '../../shared/openspec.ts';
import type { FakeElement } from './fake-page.ts';
import { internalCopy } from './interface-copy.ts';
import { loadUi } from './ui-modules.ts';

const read = (file: string) => readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8');
const LANGUAGES = ['en', 'ru', 'zh-CN'] as const;
type Language = typeof LANGUAGES[number];

const { page: { el }, internalsOf } = loadUi('ui/shared/project-plans-shell.ts');
const exports = internalsOf('ui/shared/openspec-board-view.ts');
const { boardView, boardViewStrings, routeSentence, ROUTE_REASON_WORDS, uncheckedText } = exports;
const { toolPlanList } = internalsOf('ui/shared/project-plans-list.ts');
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
const FAILURE = { kind: 'unavailable', code: 'X', message: 'x' };
const plain = (value: unknown) => JSON.parse(JSON.stringify(value));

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
    openPlan: (p: unknown) => log.push(['openPlan', p]), backToPlan: () => log.push(['backToPlan']), refresh: () => log.push(['refresh']), composeDraft: async () => 'added',
    announce: (text: string) => log.push(['announce', text]), openUrl: () => {}, sessionLabel: (id: string) => id,
  } };
}
type Held = { active: any; archived: any };
function changesSlot(o: { locale?: Language; active?: any; archived?: any; returned?: any; drafts?: boolean; held?: Partial<Held> } = {}) {
  const more: boolean[] = [];
  const drafts = o.drafts === false ? null : el('div'); if (drafts) drafts.dataset.testid = 'openspec-drafts';
  return { more, slot: {
    locale: o.locale ?? 'en', drafts: () => drafts,
    stage: { active: o.active ?? ready(page(CHANGES)), archived: o.archived ?? null, returned: o.returned ?? null, held: { active: null, archived: null, ...o.held }, more: (a: boolean) => more.push(a) },
  } };
}
const sectionOf = (slot: unknown): any => boardView.changesSection(slot);
/** The section as the list shows it, alone in its folder. */
function render(slot: any, o: { open?: string | null; fold?: boolean } = {}): FakeElement {
  const section = sectionOf(slot);
  return toolPlanList({
    placement: 'rail', scope: { problem: null, label: 'sample', kind: 'worktree', value: null, options: null }, sections: [section], pending: false, busy: section.busy, asked: false, notes: [],
    open: o.open ? { tool: 'openspec', key: o.open } : null, folds: new Map([['openspec', o.fold ?? false]]),
  }, { back() {}, refresh() {}, scope() {}, pick() {}, fold() {} }, slot.locale);
}
const rows = (board: FakeElement) => board.hooks('tool-plans-row');
const titles = (board: FakeElement) => rows(board).map(r => r.querySelector('.ap-trow-title')!.textContent);

function headerSlot(o: { locale?: Language; placement?: string; chooser?: boolean; identity?: any; reply?: any; loading?: boolean; store?: string | null; fromPlan?: boolean } = {}) {
  const c = calls();
  const identity = o.identity ?? wt('trim-notes'), placement = o.placement ?? 'rail';
  const reading = { ...change(identity, 'in-progress'), taskCounts: tracked(5, 12), artifactCounts: arts(4, 4), schema: { name: 'spec-driven', resolved: true }, artifacts: [], applyRequires: [], applyMissing: [], taskFiles: [], tasks: [], documents: [] };
  const chooser = placement === 'board' ? null : el('div'), all = placement === 'board' ? null : el('button', '', 'All plans');
  if (chooser) chooser.dataset.testid = 'tool-plans-chooser';
  if (all) all.dataset.testid = 'tool-plans-all';
  const slot = {
    locale: o.locale ?? 'en', placement, calls: c.calls, scope: { directory: DIRECTORY, store: o.store ?? null }, stage: changesSlot().slot.stage,
    frame: { placement, chooser, all, listAt: 0 }, fromPlan: o.fromPlan ?? false, actions: null,
    change: {
      identity, change: o.loading ? { state: 'loading' } : ready(o.reply ?? { route: COMMAND, reading, completeness: { complete: true, reasons: [] } }),
      evidence: { state: 'loading' }, view: 'map', setView() {}, documents: {},
    },
  };
  return { slot, log: c.log, header: () => boardView.renderChangeHeader(slot) as FakeElement };
}

/** All words a reader can meet: text, accessible names and tooltips. */
function words(node: FakeElement): string[] {
  const own = [node.ownText, node.getAttribute('aria-label') ?? '', node.title].filter(Boolean);
  return [...own, ...node.children.flatMap(words)];
}
const LITERALS = ['openspec', 'OpenSpec', 'OpenChamber', 'add-export', 'split-reports', 'tidy-settings', 'trim-notes', 'rename-labels', 'no-list', 'shared-specs', 'sample', 'tasks/ui.md'];

// --- tests ------------------------------------------------------------------------------------------

test('every string has English, Russian and Chinese', () => {
  for (const [key, value] of Object.entries(S)) for (const l of LANGUAGES) assert.ok(value[l]?.trim(), `${key} ${l}`);
  assert.equal(S.byFiles!.en, 'Files read directly, standard layout only');
});

test('changes are rows in stage order, each with its stage as the one word and its tasks as the count', () => {
  const section = sectionOf(changesSlot().slot);
  assert.deepEqual([section.tool, section.state, section.openEnded], ['openspec', 'read', false]);
  assert.deepEqual(plain(section.rows).map((r: any) => [r.title, r.word, r.count ? `${r.count.done}/${r.count.total}` : r.noCount]), [
    ['add-export', 'Planning', 'no tasks yet'], ['tidy-settings', 'Ready', '0/6'], ['no-list', 'Ready', 'no task list'], ['trim-notes', 'In progress', '5/12'],
    ['rename-labels', 'Complete', '8/8'], ['split-reports', 'Stage not known', 'tasks/ui.md not read'],
  ], 'the service order inside a stage, the stage not known last');
  const board = render(changesSlot().slot), named = rows(board).map(r => r.getAttribute('aria-label'));
  assert.equal(named[3], 'trim-notes. 5 of 12 done, In progress.');
  assert.equal(named[5], 'split-reports. tasks/ui.md not read, Stage not known.', 'a file that was not read is named inside its change');
  // Rows are keyed by full identity: the same name can be active, archived and in a registered repository at once.
  assert.equal(rows(board)[5]!.dataset.focusKey, `openspec:${JSON.stringify([null, 'split-reports', null])}`);
  assert.equal(exports.identityId(repo('trim-notes')), JSON.stringify(['shared-specs', 'trim-notes', null]));
  assert.equal(exports.identityId(wt('old', '2026-01-02-old')), JSON.stringify([null, 'old', '2026-01-02-old']));
  assert.ok(board.hook('openspec-drafts'), 'its own helpers stand below its rows');
  for (const l of LANGUAGES) assert.deepEqual(sectionOf(changesSlot({ locale: l }).slot).rows.map((r: any) => r.word), ['stagePlanning', 'stageReady', 'stageReady', 'stageProgress', 'stageComplete', 'stageUnknown'].map(k => S[k]![l]));
  const css = exports.BOARD_VIEW_CSS as string;
  assert.match(css, /\.ap-meta>\.ap-os-count\{white-space:nowrap\}/);
  assert.match(css, /\.ap-meta>\.ap-os-count-file\{[^}]*white-space:normal[^}]*overflow-wrap:anywhere/);
});

test('an opened Archived group qualifies its count when its own listing is incomplete or a file was not read', () => {
  const archivedPage = (reasons: string[], changes: unknown[] = ARCHIVED) => page(changes, { reply: { ...page(changes).reply, completeness: { complete: reasons.length === 0, reasons } } });
  const note = (archived: unknown, locale: Language = 'en') => render(changesSlot({ locale, archived: ready(archived) }).slot, { fold: true }).hook('openspec-archived-note');
  // Linked archive folders were skipped: the active list is complete, the archive is not.
  const skipped = render(changesSlot({ archived: ready(archivedPage(['file-linked'])) }).slot, { fold: true });
  assert.ok(!skipped.hook('openspec-notes')?.textContent.includes('may be incomplete'), 'the active list is complete');
  const group = skipped.hook('tool-plans-fold-openspec')!, qualified = group.hook('openspec-archived-note')!;
  assert.equal(group.hook('tool-plans-fold-toggle-openspec')!.textContent, 'Archived · 1');
  assert.deepEqual(qualified.children.map(c => c.textContent), ['the list may be incomplete']);
  assert.ok(group.children.indexOf(qualified) < group.children.indexOf(group.querySelector('ul')!), 'before its rows');
  // A file not read in an archived change is counted, and the list stays whole.
  const unread = [change(wt('old-export', '2026-11-30-old-export'), 'archived', { tasks: { tracking: 'tracked', checked: 0, total: null, exact: false }, gaps: [{ reason: 'file-unreadable', file: 'changes/archive/2026-11-30-old-export/tasks.md' }] })];
  assert.deepEqual(note(archivedPage(['file-unreadable'], unread))!.children.map(c => c.textContent), ['files not read: 1']);
  // A fact beside the reading is not a gap: an archive read from files, as on the command route, stays unqualified.
  assert.equal(note(archivedPage(['archived-from-files'])), null);
  assert.equal(note(archivedPage([])), null);
  for (const l of LANGUAGES) assert.equal(note(archivedPage(['path-refused']), l)!.textContent, S.mayBeIncomplete![l]);
});

test('Archived claims no count before it is read; read, it lists its rows after the others', () => {
  const closed = sectionOf(changesSlot().slot).fold;
  assert.deepEqual([closed.label, closed.read, closed.rows.length, closed.empty], ['Archived', false, 0, null]);
  assert.equal(render(changesSlot().slot).hook('tool-plans-fold-toggle-openspec')!.textContent, 'Archived');
  assert.ok(render(changesSlot({ archived: { state: 'loading' } }).slot, { fold: true }).hook('tool-plans-fold-openspec')!.hook('state-loading'));

  const group = render(changesSlot({ archived: ready(page(ARCHIVED)) }).slot, { fold: true }).hook('tool-plans-fold-openspec')!;
  assert.equal(group.hook('tool-plans-fold-toggle-openspec')!.textContent, 'Archived · 1');
  assert.deepEqual(titles(group), ['2026-11-30-old-export'], 'an archived change is named by its archive entry');
  assert.equal(rows(group)[0]!.querySelector('.ap-tp-count')!.textContent, '6/8', 'archived with tasks still unchecked');

  const failed = render(changesSlot({ archived: { state: 'failed', reason: 'failed', failure: FAILURE } }).slot, { fold: true });
  assert.equal(failed.hook('openspec-archived-failed')!.textContent, 'OpenSpec changes could not be read.');
  assert.equal(titles(failed).length, CHANGES.length, 'the active changes stay');
  // Read again, the last rows stay meanwhile.
  const again = sectionOf(changesSlot({ archived: { state: 'loading' }, held: { archived: ready(page(ARCHIVED)) } }).slot).fold;
  assert.deepEqual([again.busy, again.rows.length], [true, 1]);
  // Read in full and empty: said so. An archive that may be cut short claims nothing.
  assert.equal(sectionOf(changesSlot({ archived: ready(page([])) }).slot).fold.empty, 'No archived changes.');
  assert.equal(sectionOf(changesSlot({ archived: ready(page([], { reply: { ...page([]).reply, completeness: { complete: false, reasons: ['bound-reached'] } } })) }).slot).fold.empty, null);
});

test('unchecked tasks take the Russian plural forms', () => {
  assert.equal(uncheckedText(1, 'ru'), 'не отмечена 1 задача');
  assert.equal(uncheckedText(3, 'ru'), 'не отмечены 3 задачи');
  assert.equal(uncheckedText(5, 'ru'), 'не отмечено 5 задач');
  assert.equal(uncheckedText(21, 'ru'), 'не отмечена 21 задача');
  assert.equal(uncheckedText(1, 'en'), '1 task unchecked');
  assert.equal(uncheckedText(2, 'zh-CN'), '2 项任务未勾选');
});

test('empty and failed states say which, and a failure never says there is nothing', () => {
  const none = sectionOf(changesSlot({ active: ready(page([], { reply: { ...page([]).reply, root: { state: 'no-openspec-folder', token: null } } })) }).slot);
  assert.deepEqual([none.state, none.rows.length, none.fold], ['none', 0, null], 'the folder does not use OpenSpec');

  const noChanges = render(changesSlot({ active: ready(page([])) }).slot);
  assert.equal(noChanges.hook('tool-plans-empty-openspec')!.textContent, S.noChanges!.en);
  assert.ok(noChanges.hook('openspec-drafts'), 'the drafts are how a first change is begun');
  assert.equal(sectionOf(changesSlot({ active: ready(page([])), archived: ready(page(ARCHIVED)) }).slot).empty, 'No active changes.');

  for (const active of [{ state: 'failed', reason: 'failed', failure: FAILURE }, ready(page([], { reply: { ...page([]).reply, root: { state: 'openspec-folder-unusable', token: null } } }))]) {
    const failed = render(changesSlot({ active }).slot);
    assert.equal(failed.hook('openspec-failed')!.textContent, 'OpenSpec changes could not be read.');
    assert.equal(failed.hook('tool-plans-empty-openspec'), null);
    assert.equal(failed.hook('tool-plans-fold-openspec'), null);
    assert.ok(failed.hook('tool-plans-refresh'), 'Refresh is the retry');
  }
  assert.ok(render(changesSlot({ active: { state: 'loading' } }).slot).hook('state-loading'));
  // A reread that failed keeps the last rows and says so above them.
  const held = render(changesSlot({ active: { state: 'failed', reason: 'busy', failure: FAILURE }, held: { active: ready(page(CHANGES)) } }).slot);
  assert.equal(titles(held).length, CHANGES.length);
  assert.ok(held.hook('openspec-failed'));

  assert.equal(render(changesSlot({ returned: { reason: 'conflict' } }).slot).hook('openspec-returned')!.textContent, S.returnedConflict!.en);
  assert.equal(render(changesSlot({ returned: { reason: 'not-found' } }).slot).hook('openspec-returned')!.textContent, S.returnedFailed!.en);
});

test('unusual names get a cleaned, shortened label; the full cleaned wording stays in the accessible name', () => {
  const hostile = 'Draft\u202e Notes\n(copy)\u0007';
  const long = `improve-${'export-formats-'.repeat(12)}end`;
  const [bad, longRow] = rows(render(changesSlot({ active: ready(page([change(wt(hostile), 'planning', { nameValid: false }), change(wt(long), 'planning')])) }).slot));
  assert.equal(bad!.querySelector('.ap-trow-title')!.textContent, 'Draft Notes (copy)');
  assert.doesNotMatch(bad!.getAttribute('aria-label')!, /[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/u);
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
    const limited = { kind: 'command', reason: null, version: '2.3.0', limitedToDefaultSchema: true };
    for (const cause of [...shared.VERSION_CHECK_FAILURES, 'request-timed-out']) {
      assert.equal(routeSentence(limited, l, ['file-unreadable', cause]), `${S.byFiles![l]}${join}${S.whyFailed![l]}`, `${cause} ${l}`);
    }
    // A command that was refused its files never started, so it did not fail.
    for (const refused of ['file-linked', 'file-unreadable', 'file-oversized', 'path-refused']) {
      assert.equal(routeSentence(limited, l, [refused]), `${S.byFiles![l]}${join}${S.whyNotStarted![l]}`, `${refused} ${l}`);
    }
    // Neither is known: the sentence claims neither.
    for (const reasons of [[], ['bound-reached']]) assert.equal(routeSentence(limited, l, reasons), S.byFiles![l]);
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
  // With the reasons of another cause, the same route is a command that failed or was never started.
  assert.equal(routeSentence(archivedRoute, 'en', ['command-failed']), 'Files read directly, standard layout only: openspec stopped with an error');
  assert.equal(routeSentence(archivedRoute, 'en', ['file-linked']), 'Files read directly, standard layout only: openspec was not started because of a file it would read');
  // In the header of an archived change, from the reply's completeness.
  const identity = wt('old-export', '2026-11-30-old-export');
  const reading = { ...change(identity, 'archived'), taskCounts: tracked(6, 8), artifactCounts: arts(4, 4), schema: { name: 'spec-driven', resolved: true }, artifacts: [], applyRequires: [], applyMissing: [], taskFiles: [], tasks: [], documents: [] };
  const head = headerSlot({ identity, reply: { route: archivedRoute, reading, completeness: { complete: false, reasons: ['archived-from-files'] } } }).header();
  assert.equal(head.hook('openspec-change-route-text')!.textContent, 'Archived change: its files read directly, standard layout only');
  assert.doesNotMatch(head.hook('openspec-change-route')!.textContent, /stopped with an error/);
});

test('how the changes were read: the command goes without saying, files read in its place, and why, do not; no approval is asked for', () => {
  const FILES = { kind: 'file', reason: 'command-not-found', version: null, limitedToDefaultSchema: true };
  const active = ready(page([change(wt('split-reports'), 'unknown', { gaps: [{ reason: 'file-unreadable', file: 'changes/split-reports/tasks/ui.md' }] })], { reply: { ...page([]).reply, route: FILES, completeness: { complete: false, reasons: ['budget-reached', 'file-unreadable'] } } }));
  const byFiles = sectionOf(changesSlot({ active }).slot), why = 'Files read directly, standard layout only: openspec was not found';
  assert.equal(byFiles.how, why);
  const said = render(changesSlot({ active }).slot).hook('tool-plans-openspec')!.textContent;
  for (const text of [why, 'files not read: 1', 'the list may be incomplete']) assert.ok(said.includes(text), text);
  const command = sectionOf(changesSlot({ active: ready(page(CHANGES.filter(c => !c.gaps.length))) }).slot);
  assert.equal(command.how, 'Read by openspec 2.3.0', 'behind the reading line’s ⓘ');
  assert.equal(command.notes.length, 0);
  assert.equal(command.at, NOW);
  for (const l of LANGUAGES) for (const reason of shared.ROUTE_REASONS) {
    const route = { kind: 'file', reason, version: reason === 'version-not-tested' ? '2.4.0' : null, limitedToDefaultSchema: true };
    const all = words(render(changesSlot({ locale: l, active: ready(page(CHANGES, { reply: { ...page(CHANGES).reply, route } })) }).slot)).join(' ');
    assert.doesNotMatch(all, /default schema|схем[аы] по умолчанию|默认架构/i);
    assert.doesNotMatch(all, /approv|permission|разреш|одобр|批准|许可|授权/i);
  }
});

test('the open change is marked current, by its full identity', () => {
  const id = exports.identityId, archived = ready(page(ARCHIVED));
  const current = (open: string | null) => rows(render(changesSlot({ archived }).slot, { open, fold: true })).filter(r => r.getAttribute('aria-current') === 'true').map(r => r.querySelector('.ap-trow-title')!.textContent);
  assert.deepEqual(current(id(wt('trim-notes'))), ['trim-notes']);
  assert.deepEqual(current(id(wt('old-export', '2026-11-30-old-export'))), ['2026-11-30-old-export']);
  assert.deepEqual(current(id(repo('trim-notes'))), [], 'the same name in a registered repository is another change');
  assert.deepEqual(current(null), []);
});

test('continuation: Show more, its reading and its failure', () => {
  const s = changesSlot({ active: ready(page(CHANGES, { next: 'cursor-2' })) });
  const board = render(s.slot);
  assert.equal(sectionOf(s.slot).openEnded, true);
  const section = board.hook('tool-plans-openspec')!.children;
  assert.ok(section.indexOf(section.find(c => c.className === 'ap-os-more')!) < section.indexOf(board.hook('tool-plans-fold-openspec')!), 'Show more follows the active rows');
  board.hook('openspec-more')!.querySelector('button')!.click();
  assert.deepEqual(s.more, [false]);
  assert.ok(render(changesSlot({ active: ready(page(CHANGES, { next: 'cursor-2', more: 'loading' })) }).slot).hook('state-loading'));
  const f = changesSlot({ active: ready(page(CHANGES, { next: 'cursor-2', more: { failed: FAILURE } })) });
  render(f.slot).hook('openspec-more-retry')!.querySelector('button')!.click();
  assert.deepEqual(f.more, [false]);
  // A list that is read again starts anew, so its continuation is not offered meanwhile.
  assert.equal(render(changesSlot({ active: { state: 'loading' }, held: { active: ready(page(CHANGES, { next: 'cursor-2' })) } }).slot).hook('openspec-more'), null);
  const a = changesSlot({ archived: ready(page(ARCHIVED, { next: 'cursor-3' })) });
  render(a.slot, { fold: true }).hook('openspec-archived-more')!.querySelector('button')!.click();
  assert.deepEqual(a.more, [true]);
});

test('header: name, stage chip and both counts; the chooser and All plans only where the list is not beside it', () => {
  const wide = headerSlot({ placement: 'board' }).header();
  assert.equal(wide.hook('tool-plans-chooser'), null);
  assert.equal(wide.hook('tool-plans-all'), null);
  assert.equal(wide.hook('openspec-change-name')!.tagName, 'H2');
  assert.equal(wide.hook('openspec-change-name')!.textContent, 'trim-notes');
  assert.equal(wide.hook('openspec-stage-chip')!.textContent, 'In progress');
  assert.equal(wide.hook('openspec-stage-chip')!.dataset.status, 'in-progress');
  assert.deepEqual(wide.hook('openspec-change-counts')!.children.map(c => c.textContent), ['4/4 artifacts', '5/12 tasks']);
  assert.equal(wide.hook('openspec-change-route-text')!.textContent, 'Read by openspec 2.3.0');
  for (const placement of ['rail', 'board-narrow']) for (const l of LANGUAGES) {
    const head = headerSlot({ placement, locale: l }).header();
    assert.ok(head.hook('tool-plans-chooser'));
    assert.ok(head.hook('openspec-change-route')!.hook('tool-plans-all'), 'the way to the list is on the reading line');
    assert.equal(head.hook('openspec-change-name')!.tagName, placement === 'rail' ? 'H3' : 'H2');
    assert.ok(head.hook('openspec-change-name')!.classList.contains('ap-sr'), 'the heading stays for assistive technology');
  }
  const archived = change(wt('old-export', '2026-11-30-old-export'), 'archived', { tasks: tracked(6, 8) });
  const reading = { ...archived, taskCounts: archived.tasks, artifactCounts: archived.artifacts, taskFiles: [] };
  assert.deepEqual(headerSlot({ identity: archived.identity, reply: { route: COMMAND, reading, completeness: { complete: true, reasons: [] } } }).header().hook('openspec-change-counts')!.children.map(c => c.textContent), ['4/4 artifacts', '6/8 tasks', '2 tasks unchecked']);
});

test('header: a change opened from a plan offers the way back in the place the plan offered the way here', () => {
  assert.equal(headerSlot({ placement: 'board' }).header().hook('reading-switch'), null);
  for (const placement of ['board', 'board-narrow']) {
    const h = headerSlot({ placement, fromPlan: true }), head = h.header();
    const segment = (id: string) => head.hook(`reading-switch-${id}`)!.querySelector('button')!;
    assert.equal(segment('openspec').getAttribute('aria-pressed'), 'true');
    assert.equal(segment('openspec').getAttribute('aria-label'), 'OpenSpec change: trim-notes');
    segment('openspec').click();
    assert.equal(h.log.length, 0, 'the change is already shown');
    segment('plan').click();
    assert.deepEqual(JSON.parse(JSON.stringify(h.log)), [['backToPlan']]);
  }
});

test('the change header reads the change', () => {
  const h = headerSlot({ placement: 'board' });
  h.header().hook('openspec-change-refresh')!.click();
  assert.deepEqual(h.log.at(-1), ['refresh']);
});

test('a change header Refresh that fails keeps the route line and Refresh, says so in place, and announces it once', () => {
  for (const reason of ['busy', 'failed', 'malformed']) {
    const h = headerSlot({ placement: 'board', identity: wt(`refresh-${reason}`) });
    h.header().hook('openspec-change-refresh')!.click();
    h.slot.change.change = { state: 'loading' } as any;
    assert.ok(h.header().hook('openspec-change-refresh'));
    h.slot.change.change = { state: 'failed', reason, failure: FAILURE } as any;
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
  first.slot.change.change = { state: 'failed', reason: 'failed', failure: FAILURE } as any;
  const line = first.header().hook('openspec-change-route')!;
  assert.equal(line.hook('openspec-change-route-text'), null);
  assert.deepEqual(line.children.map(c => c.textContent), ['The change could not be read.', 'Refresh', 'All plans']);
});

test('retiring the reading drops the held route lines and Refresh, so a reading opened later shows and announces nothing old', () => {
  const h = headerSlot({ identity: wt('retired-change') });
  h.header().hook('openspec-change-refresh')!.click();
  h.slot.change.change = { state: 'failed', reason: 'failed', failure: FAILURE } as any;
  assert.ok(h.header().hook('openspec-change-route-text'), 'before retiring, the failed Refresh keeps the last reading');
  boardView.retire();
  assert.equal(h.header().hook('openspec-change-route-text'), null);
  // A Refresh asked for, then the reading is retired before it settles: not announced by the next.
  const s = headerSlot({ identity: wt('retired-later') });
  s.header().hook('openspec-change-refresh')!.click();
  boardView.retire();
  s.slot.change.change = ready({ route: COMMAND, reading: { ...change(wt('retired-later'), 'ready'), taskCounts: tracked(0, 1), artifactCounts: arts(1, 1), taskFiles: [] }, completeness: { complete: true, reasons: [] } }, Date.now() + 20) as any;
  s.header();
  assert.deepEqual(s.log.filter(e => e[0] === 'announce'), []);
});

test('the notes take the whole listing\'s completeness: a later page cut short makes the list possibly incomplete', () => {
  // The reader gathers the completeness of every page read into the held reply.
  const merged = page([...CHANGES, change(wt('later-page'), 'planning')], { next: null, reply: { ...page(CHANGES).reply, next: null, completeness: { complete: false, reasons: ['request-timed-out'] } } });
  assert.ok(render(changesSlot({ active: ready(merged) }).slot).textContent.includes('the list may be incomplete'));
});

test('the stage list may be incomplete when the reader skipped entries, not for one change\'s own unread file', () => {
  const incomplete = (reasons: string[], changes: unknown[] = CHANGES) =>
    render(changesSlot({ active: ready(page(changes, { reply: { ...page(changes).reply, completeness: { complete: false, reasons } } })) }).slot).textContent.includes('the list may be incomplete');
  assert.equal(incomplete(['file-linked']), true, 'a linked change folder was left out');
  assert.equal(incomplete(['path-refused']), true, 'a refused entry was left out');
  assert.equal(incomplete(['file-unreadable'], []), true, 'a listing that could not be read, with nothing to explain it');
  assert.equal(incomplete(['bound-reached']), true);
  assert.equal(incomplete(['file-unreadable']), false, 'split-reports explains it, and the line counts it as a file not read');
  assert.equal(render(changesSlot().slot).textContent.includes('the list may be incomplete'), false);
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
    render(changesSlot({ locale: l, archived: ready(page(ARCHIVED)) }).slot, { fold: true }), render(changesSlot({ locale: l, archived: ready(page([])) }).slot, { fold: true }),
    render(changesSlot({ locale: l, active: ready(page([change(repo('add-export'), 'in-progress')], { next: 'c', reply: { ...page([]).reply, completeness: { complete: false, reasons: ['budget-reached'] } } })) }).slot),
    render(changesSlot({ locale: l, returned: { reason: 'conflict' } }).slot), render(changesSlot({ locale: l, returned: { reason: 'failed' } }).slot),
    render(changesSlot({ locale: l, active: { state: 'failed', reason: 'failed', failure: FAILURE } }).slot),
    render(changesSlot({ locale: l, active: ready(page([])) }).slot),
    headerSlot({ locale: l, placement: 'board-narrow' }).header(), headerSlot({ locale: l, placement: 'board' }).header(),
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
  for (const from of imports) assert.doesNotMatch(from, /openspec-(map|reading|drafts)|project-plans-shell|beads|(^|\/)(app|source|storage)\.ts$/, from);
  assert.doesNotMatch(read('ui/shared/openspec-board-view.ts').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, ''), /localStorage|sessionStorage|indexedDB|\.storage\b/);
});
