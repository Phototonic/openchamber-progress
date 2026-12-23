// The OpenSpec view model: keys, retirement, labels, counts, stage groups, the artifact projection, grouped
// tasks, document choices and evidence per task. Synthetic names only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  ReadingGate, artifactProgress, changeKey, documentChoices, evidenceByTask, groupByStage, groupTasks, labelFor, listKey, mergeChangePage, normaliseTaskText, projectArtifacts,
  retirementReason, storeKey, taskKey, taskProgress, uncheckedTasks, worktreeKey, type ReadingContext,
} from '../../ui/shared/openspec.ts';
import { TEXT_CAPS, type Artifact, type ChangeIdentity, type Completeness, type ChangeSummary, type DocumentEntry, type TaskCounts, type TaskRow } from '../../shared/openspec.ts';
import { normaliseTaskText as serviceNormalise } from '../../service/openspec-evidence.ts';
import { deriveDependencies } from '../../shared/dependency-derivation.ts';

const scope = { account: 'account-a', directory: '/workspace/sample' };
const wt = (name: string, archive: string | null = null): ChangeIdentity => ({ origin: { kind: 'worktree' }, name, archive });
const st = (storeId: string, name: string): ChangeIdentity => ({ origin: { kind: 'store', storeId }, name, archive: null });

// --- keys -------------------------------------------------------------------------------------

test('a change is keyed by account, directory, origin, name and archive entry; a name never keys alone', () => {
  const base = changeKey(scope, wt('add-export'));
  assert.equal(base, changeKey({ ...scope }, wt('add-export')), 'stable');
  const others = [
    changeKey({ ...scope, account: 'account-b' }, wt('add-export')),
    changeKey({ ...scope, directory: '/workspace/other' }, wt('add-export')),
    changeKey(scope, st('shared-specs', 'add-export')),
    changeKey(scope, wt('trim-notes')),
    changeKey(scope, wt('add-export', '2026-01-01-add-export')),
  ];
  assert.equal(new Set([base, ...others]).size, others.length + 1);
  assert.notEqual(changeKey(scope, st('shared-specs', 'add-export')), changeKey(scope, st('other-store', 'add-export')));
});

test('keys do not run components together', () => {
  assert.notEqual(worktreeKey({ account: 'a|b', directory: 'c' }), worktreeKey({ account: 'a', directory: 'b|c' }));
  assert.notEqual(worktreeKey({ account: 'a', directory: '"b' }), worktreeKey({ account: 'a"', directory: 'b' }));
  assert.notEqual(worktreeKey({ account: 'a', directory: '/workspace/one' }), worktreeKey({ account: 'a', directory: '/workspace/two' }));
  assert.notEqual(changeKey({ account: 'a', directory: 'b/c' }, wt('d')), changeKey({ account: 'a', directory: 'b' }, wt('c/d')));
});

test('worktree, store and list keys differ by what they name', () => {
  const keys = [
    worktreeKey(scope), storeKey(scope, 'shared-specs'), storeKey(scope, 'other-store'), storeKey({ ...scope, directory: '/workspace/other' }, 'shared-specs'),
    listKey(scope, null, false), listKey(scope, null, true), listKey(scope, 'shared-specs', false), listKey(scope, 'shared-specs', true), listKey({ ...scope, account: 'account-b' }, null, false),
  ];
  assert.equal(new Set(keys).size, keys.length);
  assert.notEqual(taskKey('tasks.md', 4), taskKey('tasks.md', 5));
  assert.notEqual(taskKey('a.md', 14), taskKey('a.md1', 4));
});

// --- retirement -------------------------------------------------------------------------------

const held = (over: Partial<ReadingContext> = {}): ReadingContext => ({
  account: 'account-a', session: 'session-1', directory: '/workspace/sample', store: null,
  workspace: ['/workspace/sample', '/workspace/sample-feature'], ...over,
});

test('each trigger retires the reading, with its own reason', () => {
  assert.equal(retirementReason(held(), held()), null);
  assert.equal(retirementReason(held(), held({ account: 'account-b' })), 'account');
  assert.equal(retirementReason(held(), held({ session: 'session-2' })), 'session');
  assert.equal(retirementReason(held(), held({ directory: '/workspace/sample-feature' })), 'worktree');
  assert.equal(retirementReason(held(), held({ store: 'shared-specs' })), 'store');
  assert.equal(retirementReason(held({ store: 'shared-specs' }), held({ store: null })), 'store');
  assert.equal(retirementReason(held(), held({ workspace: ['/workspace/sample-feature'] })), 'worktree-removed');
  // A directory that was never in the list is not "removed": the list simply changed.
  assert.equal(retirementReason(held({ workspace: ['/workspace/sample-feature'] }), held({ workspace: ['/workspace/other'] })), 'workspace');
  assert.equal(retirementReason(held(), held({ workspace: ['/workspace/sample', '/workspace/sample-feature', '/workspace/new'] })), 'workspace');
  assert.equal(retirementReason(held(), held({ workspace: ['/workspace/sample'] })), 'workspace');
});

test('the same workspace list in another order does not retire; an absent account or session is a value too', () => {
  assert.equal(retirementReason(held(), held({ workspace: ['/workspace/sample-feature', '/workspace/sample'] })), null);
  assert.equal(retirementReason(held({ account: null }), held({ account: 'account-a' })), 'account');
  assert.equal(retirementReason(held({ session: null }), held({ session: 'session-1' })), 'session');
});

test('the gate retires every ticket on a trigger and drops the older read of a key', () => {
  const gate = new ReadingGate(held());
  const a = gate.begin('list'), b = gate.begin('change');
  assert.ok(a.live() && b.live());
  assert.equal(gate.observe(held()), null);
  assert.ok(a.live() && b.live(), 'an unchanged context keeps its reads');
  const refreshed = gate.begin('list');
  assert.equal(a.live(), false, 'a newer read of the same key supersedes the older one');
  assert.ok(refreshed.live() && b.live());
  assert.equal(gate.observe(held({ session: 'session-2' })), 'session');
  assert.equal(refreshed.live() || b.live(), false);
  const later = gate.begin('list');
  assert.ok(later.live());
  assert.equal(gate.observe(held({ session: 'session-2', workspace: ['/workspace/sample-feature'] })), 'worktree-removed');
  assert.equal(later.live(), false);
  gate.retire();
  assert.equal(gate.begin('x').live(), true);
});

test('the gate keeps only the latest context, and a first observation retires nothing', () => {
  const gate = new ReadingGate(null);
  const t = gate.begin('list');
  assert.equal(gate.observe(held()), null);
  assert.ok(t.live());
  const copy = held();
  gate.observe(copy);
  (copy.workspace as string[]).push('/workspace/mutated');
  assert.equal(gate.observe(held()), null, 'the gate holds its own snapshot');
});

// --- labels -----------------------------------------------------------------------------------

test('a hostile name gets a clean, short label and stays marked as altered', () => {
  assert.deepEqual(labelFor('add-export'), { text: 'add-export', shortened: false, altered: false });
  const hostile = 'add‮export⁦‏\n\r\tnotes x\u0000y\u007f﻿';
  const label = labelFor(hostile);
  assert.equal(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(label.text), false);
  assert.equal(label.altered, true);
  assert.equal(label.text, 'add export notes x y');
  for (const c of ['‪', '‫', '‬', '‭', '‮', '⁦', '⁧', '⁨', '⁩', '‎', '‏', '؜', '​', '‍']) {
    assert.equal(labelFor(`a${c}b`).text, 'a b', `U+${c.codePointAt(0)!.toString(16)}`);
  }
  assert.equal(labelFor('ab').text, 'a b', 'private use');
  assert.equal(labelFor('a\ud800b').text, 'a b', 'lone surrogate');
  assert.equal(labelFor('‮‏').text, '?', 'nothing visible left');
  assert.equal(labelFor('  \n ').text, '?');
});

test('a long name is cut to the cap without splitting a surrogate pair, and says so', () => {
  const long = labelFor('n'.repeat(500));
  assert.equal(long.text.length, TEXT_CAPS.label);
  assert.equal(long.shortened, true);
  assert.equal(long.altered, false);
  const pairs = labelFor('\u{1F600}'.repeat(200));
  assert.equal(pairs.shortened, true);
  assert.equal(/[\ud800-\udbff]$/.test(pairs.text.slice(0, -1)), false);
  assert.ok(pairs.text.length <= TEXT_CAPS.label);
});

// --- counts -----------------------------------------------------------------------------------

test('the two counts keep their marks: counted, lower bound, none, not written, unknown', () => {
  const t = (tracking: TaskCounts['tracking'], checked: number, total: number | null, exact: boolean): TaskCounts => ({ tracking, checked, total, exact });
  assert.deepEqual(taskProgress(t('tracked', 12, 59, true)), { kind: 'counted', checked: 12, total: 59 });
  assert.deepEqual(taskProgress(t('tracked', 5, null, false)), { kind: 'lower-bound', checked: 5 });
  assert.deepEqual(taskProgress(t('tracked', 5, 9, false)), { kind: 'lower-bound', checked: 5 }, 'an inexact total is never shown as counted');
  assert.deepEqual(taskProgress(t('none', 0, null, true)), { kind: 'none' });
  assert.deepEqual(taskProgress(t('not-written', 0, null, true)), { kind: 'not-written' });
  assert.deepEqual(taskProgress(t('unknown', 0, null, false)), { kind: 'unknown' });
  assert.deepEqual(artifactProgress({ done: 3, total: 3, skipped: 1, exact: true }), { kind: 'counted', done: 3, total: 3, skipped: 1, lowerBound: false });
  assert.deepEqual(artifactProgress({ done: 1, total: 4, skipped: 0, exact: false }), { kind: 'counted', done: 1, total: 4, skipped: 0, lowerBound: true });
  assert.deepEqual(artifactProgress(null), { kind: 'unknown' });
  assert.equal(uncheckedTasks(t('tracked', 1, 4, true)), 3);
  assert.equal(uncheckedTasks(t('tracked', 1, null, false)), null);
  assert.equal(uncheckedTasks(t('not-written', 0, null, true)), null);
});

// --- the stage board --------------------------------------------------------------------------

const summary = (identity: ChangeIdentity, stage: ChangeSummary['stage']): ChangeSummary => ({
  identity, nameValid: true, stage, artifacts: null, tasks: { tracking: 'unknown', checked: 0, total: null, exact: false }, gaps: [],
});

test('stage groups come in the fixed order, the unknown group last and only when used', () => {
  const rows = [summary(wt('c-one'), 'complete'), summary(wt('a-one'), 'planning'), summary(wt('b-one'), 'planning'), summary(wt('u-one'), 'unknown')];
  const groups = groupByStage(rows, false);
  assert.deepEqual(groups.map(g => g.stage), ['planning', 'ready', 'in-progress', 'complete', 'archived', 'unknown']);
  assert.deepEqual(groups[0]!.changes.map(c => c.identity.name), ['a-one', 'b-one'], 'service order kept');
  assert.deepEqual(groups.map(g => g.count), [2, 0, 0, 1, null, 1], 'archived has no count before it was read');
  assert.deepEqual(groupByStage([], true).map(g => [g.stage, g.count]), [['planning', 0], ['ready', 0], ['in-progress', 0], ['complete', 0], ['archived', 0]]);
});

test('a continuation page joins the list by full identity', () => {
  const first = [summary(wt('a-one'), 'planning'), summary(st('shared-specs', 'a-one'), 'planning')];
  const merged = mergeChangePage(first, [summary(wt('a-one'), 'ready'), summary(wt('b-one'), 'ready'), summary(wt('a-one', '2026-01-01-a-one'), 'archived')]);
  assert.equal(merged.length, 4, 'same name in a store and in the archive are other changes');
  assert.equal(merged[0]!.stage, 'ready', 'a change seen again keeps its place with the newer reading');
  assert.equal(first[0]!.stage, 'planning', 'the held list is not mutated');
});

// --- the artifact projection ------------------------------------------------------------------

const art = (id: string, requires: string[], status: Artifact['status'], missing: string[] = []): Artifact => ({ id, requires, status, missing });
const reading = (artifacts: Artifact[] | null, applyRequires: string[] = ['tasks'], applyMissing: string[] = []) => ({
  artifacts, applyRequires, applyMissing, gaps: [], taskCounts: { tracking: 'not-written', checked: 0, total: null, exact: true } as TaskCounts,
});
const proposalOnly = () => reading(
  [art('proposal', [], 'done'), art('specs', ['proposal'], 'ready'), art('design', ['proposal'], 'ready'), art('tasks', ['specs', 'design'], 'blocked', ['specs', 'design'])], ['tasks'], ['tasks']);

test('upstream blocked becomes waiting on earlier artifacts, never the product Blocked state', () => {
  const p = projectArtifacts(proposalOnly());
  assert.ok(p.known);
  assert.deepEqual(p.cards.map(c => [c.id, c.state]), [['proposal', 'done'], ['specs', 'ready'], ['design', 'ready'], ['tasks', 'waiting']]);
  assert.deepEqual(p.cards[3]!.waitingOn, ['specs', 'design']);
  assert.deepEqual(p.cards[0]!.waitingOn, []);
  assert.equal(p.apply.state, 'waiting');
  assert.deepEqual(p.apply.waitingOn, ['tasks']);
  // Nothing the projection emits can read as Blocked.
  const everything = JSON.stringify(p);
  assert.equal(everything.includes('blocked'), false);
  assert.deepEqual([...new Set(p.items.map(i => i.status))].sort(), ['done', 'pending']);
});

test('the projected items feed the existing readiness derivation without any blocked task', () => {
  const p = projectArtifacts(proposalOnly());
  assert.ok(p.known);
  const derived = deriveDependencies(p.items);
  assert.equal(derived.state, 'valid');
  if (derived.state !== 'valid') return;
  assert.equal(derived.tasks.get('tasks')!.group, 'waiting');
  assert.equal(derived.tasks.get('specs')!.group, 'ready');
  assert.equal([...derived.tasks.values()].some(t => t.group === 'blocked'), false);
});

test('a skipped prerequisite does not make its dependent skipped in the readiness derivation', () => {
  const p = projectArtifacts(reading(
    [art('proposal', [], 'done'), art('specs', ['proposal'], 'skipped'), art('design', ['proposal'], 'done'), art('tasks', ['specs', 'design'], 'ready')], ['tasks'], ['tasks']));
  assert.ok(p.known);
  assert.deepEqual(p.items.find(i => i.id === 'tasks')!.dependencies, ['design']);
  const derived = deriveDependencies(p.items);
  assert.equal(derived.state, 'valid');
  if (derived.state !== 'valid') return;
  assert.equal(derived.tasks.get('tasks')!.group, 'ready');
  assert.equal(derived.tasks.get('specs')!.status, 'skipped');
  // The same schema with the other prerequisite still open waits only for that one.
  const waiting = projectArtifacts(reading(
    [art('proposal', [], 'done'), art('specs', ['proposal'], 'skipped'), art('design', ['proposal'], 'ready'), art('tasks', ['specs', 'design'], 'blocked', ['design'])], ['tasks'], ['tasks']));
  assert.ok(waiting.known);
  const again = deriveDependencies(waiting.items);
  assert.equal(again.state === 'valid' && again.tasks.get('tasks')!.group, 'waiting');
  // The edges still draw the arrow from the skipped artifact, met.
  assert.deepEqual(waiting.edges.filter(e => e.from === 'specs'), [{ from: 'specs', to: 'tasks', met: true }]);
});

test('writable now and what writing it unlocks are sets, not single prerequisites', () => {
  const p = projectArtifacts(proposalOnly());
  assert.ok(p.known);
  assert.deepEqual(p.writableNow, ['specs', 'design']);
  assert.deepEqual(p.unlockedByWriting, ['tasks'], 'tasks needs both, and both are writable now');
  assert.equal(p.applyUnlocked, false, 'apply waits for tasks, which is not writable yet');
  const one = projectArtifacts(reading([art('proposal', [], 'done'), art('specs', ['proposal'], 'done'), art('design', ['proposal'], 'ready'), art('tasks', ['specs', 'design'], 'blocked', ['design'])], ['tasks'], ['tasks']));
  assert.ok(one.known);
  assert.deepEqual(one.writableNow, ['design']);
  assert.deepEqual(one.unlockedByWriting, ['tasks']);
  const chain = projectArtifacts(reading([art('a', [], 'ready'), art('b', ['a'], 'blocked', ['a']), art('c', ['b'], 'blocked', ['b'])], ['c'], ['c']));
  assert.ok(chain.known);
  assert.deepEqual(chain.unlockedByWriting, ['b'], 'one step ahead only: c still waits for b');
  const mixed = projectArtifacts(reading([art('a', [], 'ready'), art('b', [], 'ready'), art('c', ['a'], 'blocked', ['a']), art('d', ['b', 'c'], 'blocked', ['b', 'c'])], ['d'], ['d']));
  assert.ok(mixed.known);
  assert.deepEqual(mixed.unlockedByWriting, ['c'], 'd needs c as well, which is not writable yet');
  assert.equal(mixed.applyUnlocked, false, 'apply needs d, which is not writable yet');
  const apply = projectArtifacts(reading([art('proposal', [], 'done'), art('tasks', ['proposal'], 'ready')], ['tasks'], ['tasks']));
  assert.ok(apply.known);
  assert.equal(apply.applyUnlocked, true);
});

test('a skipped artifact is drawn skipped and does not make its dependents wait', () => {
  const p = projectArtifacts(reading(
    [art('proposal', [], 'done'), art('specs', ['proposal'], 'skipped'), art('design', ['proposal'], 'done'), art('tasks', ['specs', 'design'], 'ready')], ['tasks'], ['tasks']));
  assert.ok(p.known);
  assert.equal(p.cards[1]!.state, 'skipped');
  assert.deepEqual(p.cards[3]!.waitingOn, []);
  assert.deepEqual(p.edges.filter(e => e.from === 'specs'), [{ from: 'specs', to: 'tasks', met: true }]);
  assert.equal(p.items.find(i => i.id === 'specs')!.status, 'skipped');
  assert.deepEqual(p.edges.filter(e => e.to === 'tasks').map(e => e.met), [true, true]);
});

test('edges and apply edges follow the schema, met only by done or skipped artifacts', () => {
  const p = projectArtifacts(proposalOnly());
  assert.ok(p.known);
  assert.deepEqual(p.edges.map(e => [e.from, e.to, e.met]), [['proposal', 'specs', true], ['proposal', 'design', true], ['specs', 'tasks', false], ['design', 'tasks', false]]);
  assert.deepEqual(p.applyEdges, [{ from: 'tasks', met: false }]);
});

test('a custom schema is drawn as given and a cleaned label names long or hostile ids', () => {
  const p = projectArtifacts(reading([art('brief', [], 'done'), art('research‮notes', ['brief'], 'ready'), art('build-plan', ['brief', 'research‮notes'], 'blocked', ['research‮notes'])], ['build-plan'], ['build-plan']));
  assert.ok(p.known);
  assert.deepEqual(p.cards.map(c => c.id), ['brief', 'research‮notes', 'build-plan']);
  assert.equal(p.cards[1]!.label.text, 'research notes');
  assert.equal(p.cards[1]!.id, 'research‮notes', 'the id stays exact for the accessible name');
});

test('an unresolved schema is not drawn: no invented graph, with its reason', () => {
  assert.deepEqual(projectArtifacts(reading(null)), { known: false, reason: 'schema-unresolved' });
  assert.deepEqual(projectArtifacts({ ...reading(null), gaps: [{ reason: 'file-unreadable' }, { reason: 'schema-not-default' }] }), { known: false, reason: 'schema-not-default' });
  assert.deepEqual(projectArtifacts(reading(null), { complete: false, reasons: ['schema-not-default'] }), { known: false, reason: 'schema-not-default' });
  // Without a schema reason, the first reason that says a part is missing explains it; a fact about a root does not.
  assert.deepEqual(projectArtifacts(reading(null), { complete: false, reasons: ['archived-from-files', 'command-failed'] }), { known: false, reason: 'command-failed' });
  assert.deepEqual(projectArtifacts({ ...reading(null), gaps: [{ reason: 'file-linked' }] }, { complete: false, reasons: ['command-timed-out'] }), { known: false, reason: 'file-linked' });
  assert.deepEqual(projectArtifacts(reading(null), { complete: true, reasons: ['archived-from-files'] }), { known: false, reason: 'schema-unresolved' });
});

test('the last-resort shortened reading (an empty list beside apply facts) is not drawn as an empty graph', () => {
  assert.deepEqual(projectArtifacts(reading([], ['tasks'], ['tasks']), { complete: false, reasons: ['budget-reached'] }), { known: false, reason: 'budget-reached' });
  const none = projectArtifacts(reading([], [], []));
  assert.ok(none.known, 'a schema with no artifacts and nothing to apply is an empty graph');
});

test('a graph cut to fit the reply is not drawn as the whole graph', () => {
  // 50 of 200 artifacts kept, with the counts of all 200: its cards, edges and ready marks would be a piece taken for the whole.
  const kept = Array.from({ length: 50 }, (_, i) => art(`a${i}`, i === 0 ? [] : [`a${i - 1}`], i < 40 ? 'done' : 'ready'));
  const cut = { ...reading(kept, ['a199'], ['a199']), artifactCounts: { done: 40, total: 200, skipped: 0, exact: true } };
  const budget: Completeness = { complete: false, reasons: ['budget-reached'] };
  assert.deepEqual(projectArtifacts(cut, budget), { known: false, reason: 'budget-reached' });
  // A reply cut elsewhere (tasks, documents) with the whole graph in it is still drawn, and so is a list that adds up to its counts.
  const whole = { ...reading(kept, ['a49'], []), artifactCounts: { done: 40, total: 50, skipped: 0, exact: true } };
  assert.ok(projectArtifacts(whole, budget).known);
  assert.ok(projectArtifacts({ ...whole, omittedLists: ['tasks'] }, budget).known);
  for (const key of ['applyRequires', 'applyMissing'] as const) {
    assert.deepEqual(projectArtifacts({ ...whole, omittedLists: [key] }, budget), { known: false, reason: 'budget-reached' });
  }
  assert.ok(projectArtifacts(cut, { complete: true, reasons: [] }).known, 'without the mark nothing is second-guessed');
});

test('the apply card carries the task count with its mark', () => {
  const p = projectArtifacts({ ...reading([art('tasks', [], 'done')], ['tasks'], []), taskCounts: { tracking: 'tracked', checked: 5, total: null, exact: false } });
  assert.ok(p.known);
  assert.equal(p.apply.state, 'ready');
  assert.deepEqual(p.apply.tasks, { kind: 'lower-bound', checked: 5 });
});

// --- tasks ------------------------------------------------------------------------------------

const row = (file: string, line: number, number: number, heading: string | null, checked = false): TaskRow => ({ number, text: `task ${number}`, textTruncated: false, checked, file, line, heading });
const counts = (tracking: TaskCounts['tracking'], exact = true): TaskCounts => ({ tracking, checked: 0, total: exact ? 3 : null, exact });

test('tasks group by file, then heading, in file order, keyed by line and not by number', () => {
  const list = groupTasks({
    taskCounts: counts('tracked'),
    taskFiles: [{ file: 'tasks/a.md', state: 'read' }, { file: 'tasks/b.md', state: 'read' }],
    tasks: [row('tasks/a.md', 3, 1, 'Build'), row('tasks/a.md', 4, 2, 'Build', true), row('tasks/a.md', 8, 3, 'Wrap up'), row('tasks/b.md', 2, 4, null)],
  });
  assert.equal(list.state, 'tasks');
  assert.equal(list.showFiles, true);
  assert.deepEqual(list.groups.map(g => [g.file, g.sections.map(s => [s.heading, s.tasks.map(t => t.line)])]), [
    ['tasks/a.md', [['Build', [3, 4]], ['Wrap up', [8]]]],
    ['tasks/b.md', [[null, [2]]]],
  ]);
  // An inserted task shifts every later number; positions and text still place each row.
  const shifted = groupTasks({ taskCounts: counts('tracked'), taskFiles: [{ file: 'tasks/a.md', state: 'read' }], tasks: [row('tasks/a.md', 3, 1, 'Build'), row('tasks/a.md', 4, 2, 'Build'), row('tasks/a.md', 5, 3, 'Build', true)] });
  assert.equal(shifted.showFiles, false);
  assert.deepEqual(shifted.groups[0]!.sections[0]!.tasks.map(t => [t.number, t.line]), [[1, 3], [2, 4], [3, 5]]);
});

test('an unread or unwritten file keeps its place and reason beside the others', () => {
  const list = groupTasks({
    taskCounts: counts('tracked', false),
    taskFiles: [{ file: 'tasks/a.md', state: 'read' }, { file: 'tasks/b.md', state: 'not-read', reason: 'file-oversized' }, { file: 'tasks/c.md', state: 'not-written' }],
    tasks: [row('tasks/a.md', 3, 1, null)],
  });
  assert.deepEqual(list.groups.map(g => [g.file, g.state, g.reason, g.sections.length]), [['tasks/a.md', 'read', undefined, 1], ['tasks/b.md', 'not-read', 'file-oversized', 0], ['tasks/c.md', 'not-written', undefined, 0]]);
});

test('no tracking, not written and unknown are different one-line states', () => {
  assert.equal(groupTasks({ taskCounts: { tracking: 'none', checked: 0, total: null, exact: true }, taskFiles: [], tasks: [] }).state, 'no-tracking');
  const missing = groupTasks({ taskCounts: { tracking: 'not-written', checked: 0, total: null, exact: true }, taskFiles: [{ file: 'tasks.md', state: 'not-written' }], tasks: [] });
  assert.equal(missing.state, 'not-written');
  assert.equal(missing.groups[0]!.state, 'not-written');
  assert.equal(groupTasks({ taskCounts: { tracking: 'unknown', checked: 0, total: null, exact: false }, taskFiles: [], tasks: [] }).state, 'unknown');
});

test('unfinished only drops checked tasks and empty sections but keeps the file groups', () => {
  const list = groupTasks({
    taskCounts: counts('tracked'),
    taskFiles: [{ file: 'tasks/a.md', state: 'read' }, { file: 'tasks/b.md', state: 'read' }],
    tasks: [row('tasks/a.md', 3, 1, 'Build', true), row('tasks/a.md', 8, 2, 'Wrap up'), row('tasks/b.md', 2, 3, null, true)],
  }, { unfinishedOnly: true });
  assert.deepEqual(list.groups.map(g => [g.file, g.sections.map(s => s.heading)]), [['tasks/a.md', ['Wrap up']], ['tasks/b.md', []]]);
});

// --- documents --------------------------------------------------------------------------------

test('document choices are ordered by kind, with spec deltas by capability and cleaned names', () => {
  const d = (id: string, path: string, kind: DocumentEntry['kind'], capability: string | null, artifact: string | null, state: DocumentEntry['state'] = 'listed', reason?: DocumentEntry['reason']): DocumentEntry =>
    ({ id, path, kind, capability, artifact, state, ...(reason ? { reason } : {}) });
  const choices = documentChoices([
    d('4', 'tasks.md', 'tasks', null, null), d('3', 'specs/zeta/spec.md', 'spec', 'zeta', null), d('2', 'design.md', 'design', null, null, 'not-written'),
    d('5', 'specs/alpha‮/spec.md', 'spec', 'alpha‮', null, 'not-read', 'file-oversized'), d('1', 'proposal.md', 'proposal', null, null), d('6', 'notes.md', 'artifact', null, 'research-notes'),
  ]);
  assert.deepEqual(choices.map(c => c.id), ['1', '5', '3', '2', '4', '6']);
  assert.deepEqual(choices.map(c => c.selectable), [true, false, true, false, true, true]);
  assert.equal(choices[1]!.name.text, 'alpha');
  assert.equal(choices[1]!.reason, 'file-oversized');
  assert.equal(choices[5]!.name.text, 'research-notes');
  assert.equal(choices[0]!.name.text, 'proposal.md');
});

test('what the schema asks for and has no file is a choice at its place, as it is a card of the map', () => {
  const documents = [{ id: '1', path: 'proposal.md', kind: 'proposal', capability: null, artifact: null, state: 'listed' }, { id: '2', path: 'tasks.md', kind: 'tasks', capability: null, artifact: null, state: 'not-written' }] satisfies DocumentEntry[];
  const a = (id: string, status: 'ready' | 'done' | 'blocked' | 'skipped') => ({ id, requires: [], status, missing: [] });
  const choices = documentChoices(documents, [a('proposal', 'done'), a('design', 'ready'), a('specs', 'ready'), a('tasks', 'blocked')]);
  assert.deepEqual(choices.map(c => [c.artifact, c.state, c.selectable]), [['proposal', 'listed', true], ['specs', 'not-written', false], ['design', 'not-written', false], ['tasks', 'not-written', false]]);
  assert.deepEqual(documentChoices(documents, [a('proposal', 'done'), a('design', 'skipped'), a('specs', 'done'), a('tasks', 'blocked')]).map(c => c.artifact), ['proposal', 'tasks'], 'skipped or written: nothing is made up');
});

// --- evidence ---------------------------------------------------------------------------------

const ev = (file: string, line: number, text: string, plan = 'p') => ({ task: { file, line, text }, plan: { source: 's', plan }, status: 'working' as const, reporter: null, since: null, assignee: null, blocker: null });

test('evidence attaches only where the row at the position holds exactly the matched text', () => {
  const tasks = [row('tasks.md', 3, 1, null), row('tasks.md', 4, 2, null)];
  const view = evidenceByTask({ tasks }, { available: true, matched: [ev('tasks.md', 4, 'task 2'), ev('tasks.md', 9, 'task 2'), ev('other.md', 3, 'task 1')] });
  assert.deepEqual([...view.byTask.keys()], [taskKey('tasks.md', 4)]);
  assert.deepEqual(view.byTask.get(taskKey('tasks.md', 4))!.map(m => m.plan.plan), ['p']);
  assert.deepEqual(view.stale.map(m => m.task.line), [9, 3], 'no row at the position, or another file');
  // Two plans may report the same task: both are kept, in the order sent.
  const both = evidenceByTask({ tasks }, { available: true, matched: [ev('tasks.md', 4, 'task 2'), ev('tasks.md', 4, 'task 2', 'q')] });
  assert.deepEqual(both.byTask.get(taskKey('tasks.md', 4))!.map(m => m.plan.plan), ['p', 'q']);
  assert.equal(evidenceByTask({ tasks }, { available: false, matched: [ev('tasks.md', 4, 'task 2')] }).byTask.size, 0);
});

test('a shifted line that now holds a different task keeps the evidence off it', () => {
  // The evidence was read for "Add a test" at line 4. Since then a task was inserted above it: line 4 holds another task now.
  const after = [row('tasks.md', 3, 1, null), { ...row('tasks.md', 4, 2, null), text: 'Write the docs' }, { ...row('tasks.md', 5, 3, null), text: 'Add a test' }];
  const view = evidenceByTask({ tasks: after }, { available: true, matched: [ev('tasks.md', 4, 'Add a test')] });
  assert.equal(view.byTask.size, 0, 'not attached to the other task now at line 4');
  assert.deepEqual(view.stale.map(m => m.task.text), ['Add a test'], 'and not guessed onto line 5 either');
  // The text is compared exactly: another spelling at the same position is not the same task.
  const respelled = evidenceByTask({ tasks: [{ ...row('tasks.md', 4, 2, null), text: 'Add a Test' }] }, { available: true, matched: [ev('tasks.md', 4, 'Add a test')] });
  assert.equal(respelled.byTask.size, 0);
  assert.equal(respelled.stale.length, 1);
});

test('a row whose text was cut never takes evidence', () => {
  // The held text is only the start of the task: it cannot say that the evidence was read for this task.
  const cut = [{ ...row('tasks.md', 4, 1, null), text: 'Add a test', textTruncated: true }];
  const view = evidenceByTask({ tasks: cut }, { available: true, matched: [ev('tasks.md', 4, 'Add a test')] });
  assert.equal(view.byTask.size, 0);
  assert.deepEqual(view.unconfirmed?.matches.map(m => m.task.line), [4]);
  assert.deepEqual(view.stale, []);
  const whole = evidenceByTask({ tasks: [{ ...cut[0]!, textTruncated: false }] }, { available: true, matched: [ev('tasks.md', 4, 'Add a test')] });
  assert.equal(whole.byTask.size, 1, 'the same row with its whole text takes it');
});

test('an omitted task file keeps the row at its actual path but cannot establish a task match', () => {
  const task = { ...row('checks/test.md', 4, 1, null), text: 'Add a test' };
  const reading = { tasks: [task], taskFiles: [], taskCounts: { tracking: 'tracked' as const, checked: 0, total: 1, exact: true }, omittedLists: ['taskFiles' as const] };
  const list = groupTasks(reading);
  assert.equal(list.showFiles, true);
  assert.deepEqual(list.groups, [{ file: task.file, state: 'unknown', sections: [{ heading: null, tasks: [task] }] }]);
  const match = ev(task.file, task.line, task.text);
  const evidence = { available: true, matched: [match] };
  const partial = evidenceByTask(reading, evidence);
  assert.deepEqual(partial.unconfirmed, { reason: 'budget-reached', matches: [match] });
  assert.deepEqual(partial.stale, []);
  const cleaned = { ...row('checks/test.md', 5, 2, null), text: 'Other step', lossy: true };
  assert.deepEqual(evidenceByTask({ tasks: [task, cleaned] }, evidence).unconfirmed, { reason: 'incomplete-tasks', matches: [match] }, 'a different lossy row still makes the source set incomplete');
  assert.equal(evidenceByTask({ tasks: [task], omittedLists: ['documents'] }, evidence, { complete: false, reasons: ['budget-reached'] }).byTask.size, 1);
});

test('text that two rows share is not attached to either', () => {
  const rows = [{ ...row('tasks.md', 3, 1, null), text: 'Add a test' }, { ...row('tasks.md', 8, 2, null), text: '2. add  a TEST' }, { ...row('tasks.md', 9, 3, null), text: 'Document it' }];
  const view = evidenceByTask({ tasks: rows }, { available: true, matched: [ev('tasks.md', 3, 'Add a test'), ev('tasks.md', 9, 'Document it')] });
  assert.deepEqual([...view.byTask.keys()], [taskKey('tasks.md', 9)], 'the shared text is ambiguous in this reading, the unique one attaches');
  assert.deepEqual(view.stale.map(m => m.task.line), [3]);
  // A row whose text normalises to nothing is unmatchable.
  const empty = evidenceByTask({ tasks: [{ ...row('tasks.md', 3, 1, null), text: '  ' }] }, { available: true, matched: [ev('tasks.md', 3, '  ')] });
  assert.equal(empty.byTask.size, 0);
});

test('the interface normalises task text exactly as the service does', () => {
  for (const text of ['Add a test', '  add   A TEST ', '1. Write it', '1.2 Write it', '1.2.3. Write it', '2) Write it', '3 retries', 'Ａｄｄ ｉｔ', 'İstanbul', '\t12. Done\n', '', '1.', '1.5x faster']) {
    assert.equal(normaliseTaskText(text), serviceNormalise(text), JSON.stringify(text));
  }
});

// --- scope ------------------------------------------------------------------------------------

test('the model holds no strings, no DOM and no storage', () => {
  const source = readFileSync(new URL('../../ui/shared/openspec.ts', import.meta.url), 'utf8').replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.equal(/\b(document|window|localStorage|sessionStorage|indexedDB|navigator|HTMLElement|setTimeout|setInterval|requestAnimationFrame|fetch)\b/.test(source), false);
  assert.equal(/from '\.\/(i18n|components|language|style)\.ts'|@openchamber\/sdk/.test(source), false);
});
