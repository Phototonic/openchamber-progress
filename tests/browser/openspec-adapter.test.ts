// The wire adapter and the source functions for OpenSpec change reading, over synthetic service replies.
// Synthetic names only: add-export, trim-notes, shared-specs, root /workspace/sample.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { GuestRequest, GuestRequestResult } from '@openchamber/sdk';
import { createConfinedReader } from '../../service/openspec-root.ts';
import { createFileRoute } from '../../service/openspec-files.ts';
import { ROOTS_DIR, copyRoot } from '../backend/openspec-fixture.ts';
import { ContractError, openSpecChangeBody, openSpecChangesBody, openSpecDocumentBody, openSpecEnabled, openSpecEvidenceBody, parseHealth, parseOpenSpecChange, parseOpenSpecChanges, parseOpenSpecDocument, parseOpenSpecEvidence } from '../../ui/shared/adapter.ts';
import {
  MAX_OPENSPEC_DOCUMENT_PAGES, readOpenSpecChange, readOpenSpecChanges, readOpenSpecDocumentPage, readOpenSpecDocumentText, readOpenSpecEvidence, type ServiceHost,
} from '../../ui/shared/source.ts';
import { OPENSPEC_LIMITS, OPENSPEC_ROUTES, type ChangeIdentity, type ChangeReply, type ChangeRequest, type ChangesReply, type ChangesRequest, type DocumentReply, type DocumentRequest, type EvidenceReply, type EvidenceRequest } from '../../shared/openspec.ts';

const DIRECTORY = '/workspace/sample';
const TOKEN = 'sample-root-token-0001';
const worktree = (name: string, archive: string | null = null): ChangeIdentity => ({ origin: { kind: 'worktree' }, name, archive });
const store = (id: string, name: string): ChangeIdentity => ({ origin: { kind: 'store', storeId: id }, name, archive: null });

const route = { kind: 'command', reason: null, version: '2.2.0', limitedToDefaultSchema: false } as const;
const done = { complete: true, reasons: [] };
const counted = { tracking: 'tracked', checked: 1, total: 3, exact: true } as const;

const summary = (identity: ChangeIdentity, over: Record<string, unknown> = {}) => ({
  identity, nameValid: true, stage: 'in-progress', artifacts: { done: 4, total: 4, skipped: 0, exact: true }, tasks: counted, gaps: [], ...over,
});
const changesReply = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  route, root: { state: 'ready', token: TOKEN }, stores: { state: 'listed', stores: [{ id: 'shared-specs' }] },
  changes: [summary(worktree('add-export')), summary(worktree('trim-notes'), { stage: 'planning', artifacts: { done: 1, total: 4, skipped: 0, exact: true }, tasks: { tracking: 'not-written', checked: 0, total: null, exact: true } })],
  next: null, completeness: done, ...over,
});
const art = (id: string, requires: string[], status: string, missing: string[] = []) => ({ id, requires, status, missing });
const changeReading = (identity: ChangeIdentity, over: Record<string, unknown> = {}) => ({
  identity, nameValid: true, stage: 'in-progress', gaps: [], taskCounts: counted,
  schema: { name: 'default', resolved: true },
  artifacts: [art('proposal', [], 'done'), art('specs', ['proposal'], 'done'), art('design', ['proposal'], 'done'), art('tasks', ['specs', 'design'], 'done')],
  artifactCounts: { done: 4, total: 4, skipped: 0, exact: true }, applyRequires: ['tasks'], applyMissing: [],
  taskFiles: [{ file: 'tasks.md', state: 'read' }],
  tasks: [
    { number: 1, text: 'Write the exporter', textTruncated: false, checked: true, file: 'tasks.md', line: 3, heading: 'Build' },
    { number: 2, text: 'Add a test', textTruncated: false, checked: false, file: 'tasks.md', line: 4, heading: 'Build' },
    { number: 3, text: 'Document it', textTruncated: false, checked: false, file: 'tasks.md', line: 7, heading: 'Wrap up' },
  ],
  documents: [
    { id: 'doc-proposal', path: 'proposal.md', kind: 'proposal', capability: null, artifact: null, state: 'listed' },
    { id: 'doc-tasks', path: 'tasks.md', kind: 'tasks', capability: null, artifact: null, state: 'listed' },
  ],
  ...over,
});
const changeReply = (identity: ChangeIdentity, over: Record<string, unknown> = {}): Record<string, unknown> => ({ route, reading: changeReading(identity, over), completeness: done });

const changesRequest: ChangesRequest = { directory: DIRECTORY };
const changeRequest = (identity: ChangeIdentity = worktree('add-export')): ChangeRequest => ({ directory: DIRECTORY, token: TOKEN, identity });
const documentRequest = (extra: Partial<DocumentRequest> = {}): DocumentRequest => ({ ...changeRequest(), document: 'doc-proposal', ...extra });
const evidenceRequest = (): EvidenceRequest => ({ ...changeRequest(), storeId: 'store-sample', binding: { sourceId: 'source-sample', verified: true } });
const evidenceReply = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  available: true, reason: null,
  plans: [{ plan: { source: 'source-sample', plan: 'plan-1' }, title: 'Export work', lifecycle: 'active', reportedAt: '2026-01-02T03:04:05.000Z', archived: false, movedWithArchive: false }],
  matched: [{ task: { file: 'tasks.md', line: 4, text: 'Add a test' }, plan: { source: 'source-sample', plan: 'plan-1' }, status: 'working', reporter: 'session-1', since: { at: '2026-01-02T03:04:05.000Z', exact: false }, assignee: null, blocker: null }],
  unmatched: [{ plan: { source: 'source-sample', plan: 'plan-1' }, title: 'Something else', status: 'pending' }],
  unattached: [], completeness: done, ...over,
});
const text = (v: unknown) => JSON.stringify(v);
const refuses = (fn: () => unknown, label: string) => assert.throws(fn, ContractError, label);

// --- health -----------------------------------------------------------------------------------

test('the health flag is read only from a ready service and only as revision 1', () => {
  const base = { ok: true, protocolVersion: 2, schemaVersion: 2, sqlite: true, diagnostics: [] };
  assert.equal(parseHealth(text({ ...base, ready: true, openspecChanges: 1 })).openspecChanges, 1);
  assert.equal(parseHealth(text({ ...base, ready: false, openspecChanges: 1 })).openspecChanges, undefined);
  assert.equal(parseHealth(text({ ...base, ready: true })).openspecChanges, undefined);
  assert.equal(parseHealth(text({ ...base, ready: true, openspecChanges: 2 })).openspecChanges, undefined);
  assert.equal(openSpecEnabled({ openspecChanges: 1 }), true);
  assert.equal(openSpecEnabled({}), false);
  assert.equal(openSpecEnabled(null), false);
});

// --- request bodies ---------------------------------------------------------------------------

test('request bodies hold exactly the contract keys, omit optionals, and are rebuilt rather than passed on', () => {
  assert.deepEqual(JSON.parse(openSpecChangesBody({ directory: DIRECTORY })), { directory: DIRECTORY });
  assert.deepEqual(JSON.parse(openSpecChangesBody({ directory: DIRECTORY, store: 'shared-specs', archived: true, cursor: 'c1' })), { directory: DIRECTORY, store: 'shared-specs', archived: true, cursor: 'c1' });
  const sloppy = { ...changeRequest(store('shared-specs', 'add-export')), extra: 'nope', identity: { ...store('shared-specs', 'add-export'), extra: 1 } } as ChangeRequest;
  assert.deepEqual(JSON.parse(openSpecChangeBody(sloppy)), { directory: DIRECTORY, token: TOKEN, identity: { origin: { kind: 'store', storeId: 'shared-specs' }, name: 'add-export', archive: null } });
  assert.deepEqual(Object.keys(JSON.parse(openSpecDocumentBody(documentRequest({ cursor: 'p2' })))), ['directory', 'token', 'identity', 'document', 'cursor']);
  assert.deepEqual(JSON.parse(openSpecEvidenceBody(evidenceRequest())).binding, { sourceId: 'source-sample', verified: true });
});

test('a request that cannot be valid is refused before anything is sent', () => {
  refuses(() => openSpecChangesBody({ directory: 'relative/dir' }), 'relative directory');
  refuses(() => openSpecChangesBody({ directory: '/a\0b' }), 'NUL');
  refuses(() => openSpecChangesBody({ directory: '' }), 'empty');
  refuses(() => openSpecChangesBody({ directory: DIRECTORY, store: 'Not A Name' }), 'store');
  assert.deepEqual(JSON.parse(openSpecChangesBody({ directory: DIRECTORY, store: 'shared-specs', named: 'Add Export' })), { directory: DIRECTORY, store: 'shared-specs', named: 'Add Export' });
  for (const extra of [{ named: 'a/b' }, { named: '' }, { named: 'add-export', archived: false }, { named: 'add-export', cursor: 'c1' }]) refuses(() => openSpecChangesBody({ directory: DIRECTORY, ...extra }), JSON.stringify(extra));
  refuses(() => openSpecChangeBody({ ...changeRequest(), token: 'short' }), 'token');
  refuses(() => openSpecChangeBody({ ...changeRequest(), identity: worktree('../escape', null) }), 'identity');
  refuses(() => openSpecDocumentBody(documentRequest({ document: 'has space' })), 'document id');
  refuses(() => openSpecChangesBody({ directory: `/${'x'.repeat(20_000)}` }), 'request size and path limit');
  refuses(() => openSpecEvidenceBody({ ...evidenceRequest(), storeId: 'bad id' }), 'store id');
});

// --- changes ----------------------------------------------------------------------------------

test('a changes reply is rebuilt field by field; unknown fields are ignored at every level', () => {
  const clean = changesReply();
  const noisy = JSON.parse(text(clean));
  noisy.extra = 1; noisy.route.extra = 1; noisy.root.extra = 1; noisy.stores.extra = 1; noisy.stores.stores[0].extra = 1;
  noisy.changes[0].extra = 1; noisy.changes[0].identity.extra = 1; noisy.changes[0].identity.origin.extra = 1; noisy.changes[0].tasks.extra = 1; noisy.changes[0].artifacts.extra = 1; noisy.completeness.extra = 1;
  const parsed = parseOpenSpecChanges(text(noisy), changesRequest);
  assert.deepEqual(parsed, parseOpenSpecChanges(text(clean), changesRequest));
  assert.equal(text(parsed).includes('extra'), false);
  assert.equal(parsed.changes.length, 2);
  assert.equal(parsed.root.token, TOKEN);
});

test('incomplete marks, gaps, lower bounds and continuations are kept as sent', () => {
  const lower = { tracking: 'tracked', checked: 5, total: null, exact: false };
  const reply = changesReply({
    route: { kind: 'file', reason: 'version-not-tested', version: '2.2.1', limitedToDefaultSchema: true },
    stores: { state: 'unavailable', reason: 'stores-need-command' },
    changes: [summary(worktree('add-export'), { stage: 'unknown', tasks: lower, gaps: [{ reason: 'file-unreadable', file: 'changes/add-export/tasks.md' }, { reason: 'bound-reached' }] })],
    next: 'page-2', completeness: { complete: false, reasons: ['budget-reached', 'file-unreadable'] },
  });
  const parsed = parseOpenSpecChanges(text(reply), changesRequest);
  assert.deepEqual(parsed.changes[0]!.tasks, lower);
  assert.deepEqual(parsed.changes[0]!.gaps, [{ reason: 'file-unreadable', file: 'changes/add-export/tasks.md' }, { reason: 'bound-reached' }]);
  assert.equal(parsed.next, 'page-2');
  assert.deepEqual(parsed.completeness, { complete: false, reasons: ['budget-reached', 'file-unreadable'] });
  assert.deepEqual(parsed.stores, { state: 'unavailable', reason: 'stores-need-command' });
  assert.deepEqual(parsed.route, { kind: 'file', reason: 'version-not-tested', version: '2.2.1', limitedToDefaultSchema: true });
  // The three honest task shapes survive untouched.
  for (const tasks of [{ tracking: 'not-written', checked: 0, total: null, exact: true }, { tracking: 'unknown', checked: 0, total: null, exact: false }, { tracking: 'none', checked: 0, total: null, exact: true }]) {
    const one = changesReply({ changes: [summary(worktree('add-export'), { stage: 'unknown', tasks })] });
    assert.deepEqual(parseOpenSpecChanges(text(one), changesRequest).changes[0]!.tasks, tasks);
  }
  // An incomplete reply with no stated reason still says it is incomplete.
  assert.equal(parseOpenSpecChanges(text(changesReply({ completeness: { complete: false, reasons: [] } })), changesRequest).completeness.complete, false);
  // A state reason may ride with a complete reply.
  assert.equal(parseOpenSpecChanges(text(changesReply({ completeness: { complete: true, reasons: ['archived-from-files'] } })), changesRequest).completeness.complete, true);
});

test('a failed version check is a limited worktree reading only when its specific cause is present', () => {
  const fallback = { kind: 'file', reason: 'version-check-failed', version: null, limitedToDefaultSchema: true };
  const completeness = { complete: false, reasons: ['command-timed-out'] };
  const list = changesReply({ route: fallback, stores: { state: 'unavailable', reason: 'command-timed-out' }, completeness });
  const detail = { ...changeReply(worktree('add-export')), route: fallback, completeness };
  assert.deepEqual(parseOpenSpecChanges(text(list), changesRequest).route, fallback);
  assert.deepEqual(parseOpenSpecChange(text(detail), changeRequest()).completeness, completeness);
  for (const invalid of [{ ...completeness, reasons: ['request-timed-out'] }, done]) {
    refuses(() => parseOpenSpecChanges(text({ ...list, completeness: invalid }), changesRequest), 'list without a version failure cause');
    refuses(() => parseOpenSpecChange(text({ ...detail, completeness: invalid }), changeRequest()), 'detail without a version failure cause');
  }
  refuses(() => parseOpenSpecChanges(text({ ...list, stores: { state: 'listed', stores: [] } }), changesRequest), 'failed version with enumerated stores');
});

test('a root without a usable OpenSpec folder is its own state, with no token and no changes', () => {
  for (const state of ['no-openspec-folder', 'openspec-folder-unusable'] as const) {
    const parsed = parseOpenSpecChanges(text(changesReply({ root: { state, token: null }, changes: [] })), changesRequest);
    assert.deepEqual(parsed.root, { state, token: null });
    assert.deepEqual(parsed.changes, []);
  }
});

test('a store that cannot be read answers a ready root with no token and no changes, and says why', () => {
  const asked: ChangesRequest = { directory: DIRECTORY, store: 'shared-specs' };
  for (const reason of ['store-not-registered', 'store-unavailable', 'stores-need-command'] as const) {
    const reply = changesReply({ root: { state: 'ready', token: null }, changes: [], completeness: { complete: false, reasons: [reason] } });
    const parsed = parseOpenSpecChanges(text(reply), asked);
    assert.deepEqual(parsed.root, { state: 'ready', token: null }, reason);
    assert.deepEqual(parsed.changes, []);
    assert.deepEqual(parsed.completeness, { complete: false, reasons: [reason] }, 'the reason is kept, the store is not shown as empty');
  }
  refuses(() => parseOpenSpecChanges(text(changesReply({ root: { state: 'ready', token: null } })), asked), 'changes without a token');
  refuses(() => parseOpenSpecChanges(text(changesReply({ root: { state: 'ready', token: 'short' }, changes: [] })), asked), 'a token that is not a token');
});

test('malformed changes replies are refused whole', () => {
  const mutations: [string, (r: any) => void][] = [
    ['not an object route', r => { r.route = 'file'; }],
    ['unknown route reason', r => { r.route = { kind: 'file', reason: 'because', version: null, limitedToDefaultSchema: true }; }],
    ['route contradicting itself', r => { r.route = { kind: 'command', reason: null, version: null, limitedToDefaultSchema: false }; }],
    ['version that is not plain', r => { r.route.version = '2.2.0-beta'; }],
    ['token missing for a ready root that lists changes', r => { r.root.token = null; }],
    ['token on a root that is not ready', r => { r.root = { state: 'no-openspec-folder', token: TOKEN }; r.changes = []; }],
    ['changes of a root that is not ready', r => { r.root = { state: 'no-openspec-folder', token: null }; }],
    ['token not opaque text', r => { r.root.token = '/workspace/sample'; }],
    ['unknown root state', r => { r.root.state = 'gone'; }],
    ['store id outside the pattern', r => { r.stores.stores[0].id = 'Not A Name'; }],
    ['repeated store', r => { r.stores.stores.push({ id: 'shared-specs' }); }],
    ['unknown stage', r => { r.changes[0].stage = 'blocked'; }],
    ['name validity misjudged', r => { r.changes[0].nameValid = false; }],
    ['repeated change', r => { r.changes[1] = r.changes[0]; }],
    ['change of another origin', r => { r.changes[0].identity = store('shared-specs', 'add-export'); }],
    ['archived change in an active list', r => { r.changes[0].identity = worktree('add-export', '2026-01-01-add-export'); r.changes[0].stage = 'archived'; }],
    ['archived stage on an active change', r => { r.changes[0].stage = 'archived'; }],
    ['stage complete with tasks open', r => { r.changes[0].stage = 'complete'; }],
    ['stage ready with a checked task', r => { r.changes[0].stage = 'ready'; }],
    ['stage claimed from a lower bound', r => { r.changes[0].tasks = { tracking: 'tracked', checked: 1, total: null, exact: false }; }],
    ['stage claimed without artifacts', r => { r.changes[0].artifacts = null; }],
    ['total beside an inexact mark', r => { r.changes[0].tasks = { tracking: 'tracked', checked: 1, total: 3, exact: false }; r.changes[0].stage = 'unknown'; }],
    ['lower bound claiming exactness', r => { r.changes[0].tasks = { tracking: 'tracked', checked: 1, total: null, exact: true }; r.changes[0].stage = 'unknown'; }],
    ['checked above total', r => { r.changes[0].tasks = { tracking: 'tracked', checked: 4, total: 3, exact: true }; }],
    ['negative count', r => { r.changes[0].tasks.checked = -1; }],
    ['not-written that is inexact', r => { r.changes[1].tasks = { tracking: 'not-written', checked: 0, total: null, exact: false }; }],
    ['artifacts done above total', r => { r.changes[0].artifacts.done = 5; }],
    ['unknown reason in completeness', r => { r.completeness = { complete: false, reasons: ['mystery'] }; }],
    ['complete beside a missing part', r => { r.completeness = { complete: true, reasons: ['file-unreadable'] }; }],
    ['gap file that is a path', r => { r.changes[0].gaps = [{ reason: 'file-unreadable', file: '/workspace/sample/tasks.md' }]; }],
    ['empty continuation', r => { r.next = ''; }],
    ['continuation that does not advance', r => { r.next = 'same'; }],
    ['changes not a list', r => { r.changes = {}; }],
    ['more than one page', r => { r.changes = Array.from({ length: OPENSPEC_LIMITS.activeChangesPerPage + 1 }, (_, i) => summary(worktree(`change-${i}`))); }],
  ];
  for (const [label, mutate] of mutations) {
    const reply = JSON.parse(text(changesReply()));
    mutate(reply);
    refuses(() => parseOpenSpecChanges(text(reply), { directory: DIRECTORY, cursor: 'same' }), label);
  }
  refuses(() => parseOpenSpecChanges('[]', changesRequest), 'array');
  assert.throws(() => parseOpenSpecChanges('not json', changesRequest), SyntaxError);
});

test('a list answers the store and the archive flag it was asked for', () => {
  const asked: ChangesRequest = { directory: DIRECTORY, store: 'shared-specs' };
  const inStore = changesReply({ changes: [summary(store('shared-specs', 'add-export'))] });
  assert.equal(parseOpenSpecChanges(text(inStore), asked).changes[0]!.identity.origin.kind, 'store');
  refuses(() => parseOpenSpecChanges(text(inStore), changesRequest), 'store change in a worktree list');
  refuses(() => parseOpenSpecChanges(text(changesReply()), asked), 'worktree change in a store list');
  refuses(() => parseOpenSpecChanges(text(changesReply({ changes: [summary(store('other-store', 'add-export'))] })), asked), 'another store');
  const archived = changesReply({ changes: [summary(worktree('add-export', '2026-01-01-add-export'), { stage: 'archived', tasks: { tracking: 'tracked', checked: 1, total: 4, exact: true } })] });
  assert.equal(parseOpenSpecChanges(text(archived), { directory: DIRECTORY, archived: true }).changes[0]!.stage, 'archived');
  refuses(() => parseOpenSpecChanges(text(archived), changesRequest), 'archived change in an active list');
});

test('a reply for one name holds that name only, active first, and no continuation', () => {
  const asked: ChangesRequest = { directory: DIRECTORY, named: 'add-export' };
  const active = summary(worktree('add-export'));
  const archived = (entry: string) => summary(worktree('add-export', entry), { stage: 'archived' });
  for (const changes of [[], [active], [archived('2026-01-01-add-export')], [active, archived('2026-02-01-add-export'), archived('2026-01-01-add-export')]]) {
    assert.equal(parseOpenSpecChanges(text(changesReply({ changes })), asked).changes.length, changes.length);
  }
  refuses(() => parseOpenSpecChanges(text(changesReply()), asked), 'another name beside it');
  refuses(() => parseOpenSpecChanges(text(changesReply({ changes: [archived('2026-01-01-add-export'), active] })), asked), 'the active change after an archived one');
  refuses(() => parseOpenSpecChanges(text(changesReply({ changes: [active], next: 'c1' })), asked), 'a continuation');
});

test('a reply over the reply budget is refused, never parsed', () => {
  const big = changesReply({ completeness: { complete: true, reasons: [] }, padding: 'x'.repeat(OPENSPEC_LIMITS.replyBytes) });
  refuses(() => parseOpenSpecChanges(text(big), changesRequest), 'budget');
});

// --- one change -------------------------------------------------------------------------------

test('a change reading keeps artifacts, tasks, files, documents and its marks; unknown fields are ignored', () => {
  const reply = changeReply(worktree('add-export'));
  const noisy = JSON.parse(text(reply));
  noisy.reading.extra = 1; noisy.reading.artifacts[0].extra = 1; noisy.reading.tasks[0].extra = 1; noisy.reading.documents[0].extra = 1; noisy.reading.schema.extra = 1; noisy.reading.taskFiles[0].extra = 1;
  const parsed = parseOpenSpecChange(text(noisy), changeRequest());
  assert.deepEqual(parsed, parseOpenSpecChange(text(reply), changeRequest()));
  assert.equal(text(parsed).includes('extra'), false);
  assert.equal(parsed.reading.tasks.length, 3);
  assert.equal(parsed.reading.tasks[1]!.number, 2);
});

test('a reading with an unread task file keeps its lower bound, its reason and the other files tasks', () => {
  const lower = { tracking: 'tracked', checked: 1, total: null, exact: false };
  const reading = {
    stage: 'unknown', taskCounts: lower,
    taskFiles: [{ file: 'tasks/a.md', state: 'read' }, { file: 'tasks/b.md', state: 'not-read', reason: 'file-oversized' }],
    tasks: [{ number: 1, text: 'One', textTruncated: true, checked: true, file: 'tasks/a.md', line: 2, heading: null }],
    documents: [{ id: 'doc-b', path: 'tasks/b.md', kind: 'tasks', capability: null, artifact: null, state: 'not-read', reason: 'file-oversized' }],
  };
  const parsed = parseOpenSpecChange(text({ ...changeReply(worktree('add-export'), reading), completeness: { complete: false, reasons: ['file-oversized'] } }), changeRequest());
  assert.deepEqual(parsed.reading.taskCounts, lower);
  assert.deepEqual(parsed.reading.taskFiles[1], { file: 'tasks/b.md', state: 'not-read', reason: 'file-oversized' });
  assert.equal(parsed.reading.tasks[0]!.textTruncated, true);
  assert.deepEqual(parsed.reading.documents[0], { id: 'doc-b', path: 'tasks/b.md', kind: 'tasks', capability: null, artifact: null, state: 'not-read', reason: 'file-oversized' });
  assert.deepEqual(parsed.completeness, { complete: false, reasons: ['file-oversized'] });
});

test('artifacts null stays null: no graph is invented for an unresolved schema', () => {
  const reading = { stage: 'unknown', schema: { name: null, resolved: false }, artifacts: null, artifactCounts: null, applyRequires: [], applyMissing: [], taskCounts: { tracking: 'unknown', checked: 0, total: null, exact: false }, taskFiles: [], tasks: [], gaps: [{ reason: 'schema-unresolved' }] };
  const parsed = parseOpenSpecChange(text(changeReply(worktree('add-export'), reading)), changeRequest());
  assert.equal(parsed.reading.artifacts, null);
  assert.equal(parsed.reading.artifactCounts, null);
  assert.deepEqual(parsed.reading.gaps, [{ reason: 'schema-unresolved' }]);
});

test('a skipped artifact satisfies what depends on it', () => {
  const reading = {
    stage: 'planning',
    artifacts: [art('proposal', [], 'done'), art('specs', ['proposal'], 'skipped'), art('design', ['proposal'], 'ready'), art('tasks', ['specs', 'design'], 'blocked', ['design'])],
    artifactCounts: { done: 1, total: 3, skipped: 1, exact: true }, applyRequires: ['tasks'], applyMissing: ['tasks'],
    taskCounts: { tracking: 'not-written', checked: 0, total: null, exact: true }, taskFiles: [], tasks: [], documents: [],
  };
  const parsed = parseOpenSpecChange(text(changeReply(worktree('add-export'), reading)), changeRequest());
  assert.deepEqual(parsed.reading.artifacts![3]!.missing, ['design']);
});

test('the last-resort shortened reading is accepted as incomplete, and not without its mark', () => {
  const shortened = {
    stage: 'planning', artifacts: [], artifactCounts: { done: 2, total: 4, skipped: 0, exact: true }, applyRequires: ['tasks'], applyMissing: ['tasks'],
    taskCounts: { tracking: 'not-written', checked: 0, total: null, exact: true }, taskFiles: [], tasks: [], documents: [], gaps: [{ reason: 'bound-reached' }],
  };
  const marked = { ...changeReply(worktree('add-export'), shortened), completeness: { complete: false, reasons: ['budget-reached'] } };
  const parsed = parseOpenSpecChange(text(marked), changeRequest());
  assert.deepEqual(parsed.reading.artifacts, []);
  assert.deepEqual(parsed.reading.artifactCounts, { done: 2, total: 4, skipped: 0, exact: true }, 'the counts are kept');
  assert.deepEqual(parsed.reading.applyMissing, ['tasks']);
  assert.deepEqual(parsed.completeness, { complete: false, reasons: ['budget-reached'] });
  refuses(() => parseOpenSpecChange(text(changeReply(worktree('add-export'), shortened)), changeRequest()), 'an empty graph that is not marked shortened');
  refuses(() => parseOpenSpecChange(text({ ...marked, completeness: { complete: false, reasons: ['file-unreadable'] } }), changeRequest()), 'another reason');
});

test('a graph the service halved to fit is accepted as trimmed, only when the reply says it was cut', () => {
  // 200 artifacts, cut to the first 50 with the original counts: the 50th waits on one that was dropped.
  const whole = Array.from({ length: 200 }, (_, i) => art(`a${i}`, i === 0 ? [] : [`a${i - 1}`], i < 40 ? 'done' : 'blocked', i < 40 ? [] : i === 40 ? [] : [`a${i - 1}`]));
  const kept = whole.slice(0, 50).map((a, i) => (i === 40 ? { ...a, status: 'ready' } : i === 49 ? { ...a, requires: ['a60'], missing: ['a60'] } : a));
  const trimmed = {
    stage: 'planning', artifacts: kept, artifactCounts: { done: 40, total: 200, skipped: 0, exact: true }, applyRequires: ['a199'], applyMissing: ['a199'],
    taskCounts: { tracking: 'not-written', checked: 0, total: null, exact: true }, taskFiles: [], tasks: [], documents: [],
  };
  const marked = { ...changeReply(worktree('add-export'), trimmed), completeness: { complete: false, reasons: ['budget-reached'] } };
  const parsed = parseOpenSpecChange(text(marked), changeRequest());
  assert.equal(parsed.reading.artifacts!.length, 50, 'the kept artifacts are kept');
  assert.deepEqual(parsed.reading.artifactCounts, { done: 40, total: 200, skipped: 0, exact: true }, 'the counts stay those of the whole graph');
  assert.deepEqual(parsed.reading.applyRequires, ['a199'], 'an apply requirement may name an artifact that was dropped');
  assert.deepEqual(parsed.completeness, { complete: false, reasons: ['budget-reached'] });
  // Without the mark the same list is a contradiction, and so is a mark with another reason.
  refuses(() => parseOpenSpecChange(text(changeReply(worktree('add-export'), trimmed)), changeRequest()), 'a trimmed graph that is not marked');
  refuses(() => parseOpenSpecChange(text({ ...marked, completeness: { complete: false, reasons: ['file-unreadable'] } }), changeRequest()), 'a trimmed graph with another reason');
  // The mark does not excuse a trimmed list that still contradicts itself: a self-prerequisite, a circle, a blocked one with nothing missing.
  const withFirst = (first: Record<string, unknown>) => ({ ...marked, reading: { ...changeReading(worktree('add-export'), trimmed), artifacts: [first, ...kept.slice(1)] } });
  refuses(() => parseOpenSpecChange(text(withFirst(art('a0', ['a0'], 'done'))), changeRequest()), 'a self-prerequisite');
  refuses(() => parseOpenSpecChange(text(withFirst(art('a0', ['a1'], 'done'))), changeRequest()), 'a circle among the kept');
  refuses(() => parseOpenSpecChange(text(withFirst(art('a0', [], 'blocked'))), changeRequest()), 'a blocked artifact that waits on nothing');
  // A mark for something else (tasks cut) does not loosen a graph that is whole: its dangling prerequisite is still refused.
  const wholeGraph = { ...trimmed, artifacts: [art('proposal', [], 'done'), art('tasks', ['specs'], 'blocked', ['specs'])], artifactCounts: { done: 1, total: 2, skipped: 0, exact: true }, applyRequires: ['tasks'], applyMissing: ['tasks'] };
  refuses(() => parseOpenSpecChange(text({ ...changeReply(worktree('add-export'), wholeGraph), completeness: { complete: false, reasons: ['budget-reached'] } }), changeRequest()), 'a whole graph with a dangling prerequisite');
});

test('long lists are bounded by the reply budget, not by a small count; a task numbered 0 is accepted', () => {
  const rows = Array.from({ length: 1000 }, (_, i) => ({ number: i, text: `Task ${i}`, textTruncated: false, checked: false, file: 'tasks.md', line: i + 1, heading: null }));
  const counts = { tracking: 'tracked', checked: 0, total: 1000, exact: true };
  const parsed = parseOpenSpecChange(text({ route, reading: changeReading(worktree('add-export'), { stage: 'ready', taskCounts: counts, tasks: rows }), completeness: done }), changeRequest());
  assert.equal(parsed.reading.tasks.length, 1000, 'a reading at the per-change task bound is read, not refused');
  assert.equal(parsed.reading.tasks[0]!.number, 0);
  const artifacts = Array.from({ length: 100 }, (_, i) => art(`artifact-${i}`, [], 'done'));
  const many = changeReading(worktree('add-export'), { stage: 'ready', artifacts, artifactCounts: { done: 100, total: 100, skipped: 0, exact: true }, applyRequires: ['artifact-0'], applyMissing: [], taskCounts: counts });
  assert.equal(parseOpenSpecChange(text({ route, reading: many, completeness: done }), changeRequest()).reading.artifacts!.length, 100);
  const matched = Array.from({ length: 1500 }, (_, i) => ({ task: { file: 'tasks.md', line: i + 1, text: `Task ${i}` }, plan: { source: 'source-sample', plan: 'plan-1' }, status: 'pending', reporter: null, since: null, assignee: null, blocker: null }));
  const unmatched = Array.from({ length: 1500 }, (_, i) => ({ plan: { source: 'source-sample', plan: 'plan-1' }, title: `Reported ${i}`, status: 'pending' }));
  const evidence = parseOpenSpecEvidence(text(evidenceReply({ matched, unmatched })), evidenceRequest());
  assert.deepEqual([evidence.matched.length, evidence.unmatched.length], [1500, 1500]);
});

test('a cut apply-missing list can retain no blockers without contradicting a planning stage', () => {
  const reply = changeReply(worktree('add-export'), {
    stage: 'planning', artifacts: [art('tasks', [], 'ready')],
    artifactCounts: { done: 0, total: 1, skipped: 0, exact: true },
    applyRequires: ['tasks'], applyMissing: [], omittedLists: ['applyMissing'],
  });
  const marked = { ...reply, completeness: { complete: false, reasons: ['budget-reached'] } };
  const parsed = parseOpenSpecChange(text(marked), changeRequest());
  assert.deepEqual(parsed.reading.omittedLists, ['applyMissing']);
  refuses(() => parseOpenSpecChange(text(reply), changeRequest()), 'unmarked omission');
  const reading = reply.reading as ReturnType<typeof changeReading>;
  const withReading = (over: Record<string, unknown>) => ({ ...marked, reading: { ...reading, ...over } });
  refuses(() => parseOpenSpecChange(text(withReading({ omittedLists: ['documents'] })), changeRequest()), 'an unrelated budget cut');
  refuses(() => parseOpenSpecChange(text(withReading({ omittedLists: ['applyMissing', 'applyMissing'] })), changeRequest()), 'a duplicate omission');
  refuses(() => parseOpenSpecChange(text(withReading({ omittedLists: ['unknown'] })), changeRequest()), 'an unknown omission');
  refuses(() => parseOpenSpecChange(text(withReading({ applyMissing: ['tasks', 'tasks'] })), changeRequest()), 'a repeated prerequisite');
  refuses(() => parseOpenSpecChange(text(withReading({ applyRequires: [], applyMissing: ['tasks'] })), changeRequest()), 'a missing requirement outside the retained requires');
  refuses(() => parseOpenSpecChange(text(withReading({ applyRequires: [] })), changeRequest()), 'an impossible omission when every requirement is known');
  refuses(() => parseOpenSpecChange(text(withReading({ stage: 'ready' })), changeRequest()), 'readiness despite a missing prerequisite');
  const retained = { ...reading.tasks[0]!, file: 'checks/export.md' };
  const partial = withReading({ omittedLists: ['applyMissing', 'taskFiles'], taskFiles: [], tasks: [retained] });
  assert.deepEqual(parseOpenSpecChange(text(partial), changeRequest()).reading.tasks, [retained]);
  refuses(() => parseOpenSpecChange(text(withReading({ ...partial.reading, tasks: [{ ...retained, file: '../export.md' }] })), changeRequest()), 'an unsafe task path even when file metadata was omitted');
});

test('explicit artifact omission keeps a valid retained prefix, but cannot cut an unknown graph', () => {
  const reply = changeReply(worktree('add-export'), {
    artifacts: [art('proposal', [], 'done')], omittedLists: ['artifacts'],
  });
  const marked = { ...reply, completeness: { complete: false, reasons: ['budget-reached'] } };
  const parsed = parseOpenSpecChange(text(marked), changeRequest());
  assert.deepEqual(parsed.reading.omittedLists, ['artifacts']);
  assert.deepEqual(parsed.reading.artifacts, [art('proposal', [], 'done')]);
  assert.deepEqual(parsed.reading.applyRequires, ['tasks']);
  const unknown = { ...(reply.reading as Record<string, unknown>), artifacts: null, artifactCounts: null, applyRequires: [], stage: 'unknown' };
  refuses(() => parseOpenSpecChange(text({ ...marked, reading: unknown }), changeRequest()), 'an unknown graph cannot have omitted artifacts');
});

test('the matched task text is kept and the adapter preserves cleaning and length cuts independently', () => {
  const evidence = parseOpenSpecEvidence(text(evidenceReply()), evidenceRequest());
  assert.deepEqual(evidence.matched[0]!.task, { file: 'tasks.md', line: 4, text: 'Add a test' });
  const legacy = { number: 1, text: 'Write the exporter', textTruncated: true, checked: false, file: 'tasks.md', line: 3, heading: null };
  const cleaned = { ...legacy, line: 4, textTruncated: false, lossy: true };
  const both = { ...legacy, line: 5, lossy: true };
  const parse = (tasks: unknown[]) => parseOpenSpecChange(text(changeReply(worktree('add-export'), { tasks })), changeRequest());
  assert.deepEqual(parse([legacy, cleaned, both]).reading.tasks, [legacy, cleaned, both]);
  refuses(() => parse([{ ...cleaned, lossy: 'true' }]), 'a nonboolean cleaning flag');
});

test('two plans may report the same task; one plan may not report it twice', () => {
  const one = (evidenceReply().matched as any[])[0];
  const two = { ...one, plan: { source: 'source-sample', plan: 'plan-2' } };
  const both = parseOpenSpecEvidence(text(evidenceReply({ matched: [one, two] })), evidenceRequest());
  assert.deepEqual(both.matched.map(m => m.plan.plan), ['plan-1', 'plan-2']);
  refuses(() => parseOpenSpecEvidence(text(evidenceReply({ matched: [one, { ...one }] })), evidenceRequest()), 'the same plan twice');
});

// The file route's own readings, over the committed fixture corpus, as the service would send them.
test('real file-route readings of every fixture root parse, and parse unchanged', async () => {
  const reader = createConfinedReader();
  const fileRoute = createFileRoute();
  const parent = mkdtempSync(path.join(realpathSync(tmpdir()), 'openspec-ui-'));
  let changesSeen = 0;
  try {
    for (const name of readdirSync(ROOTS_DIR)) {
      const copy = copyRoot(name, path.join(parent, name), [], 'root');
      const opened = await reader.open(copy.root);
      if (opened.state !== 'ready') continue;
      const root = opened.root;
      const fileRouteInfo = { kind: 'file', reason: 'command-not-found', version: null, limitedToDefaultSchema: true };
      for (const archived of [false, true]) {
        const listing = await fileRoute.listChanges(root, { archived, cursor: null });
        const request: ChangesRequest = { directory: copy.root, archived };
        const reply = { route: fileRouteInfo, root: { state: 'ready', token: root.token }, stores: { state: 'unavailable', reason: 'stores-need-command' }, changes: listing.changes, next: listing.next, completeness: listing.completeness };
        const sent = JSON.parse(text(reply));
        const parsed = parseOpenSpecChanges(text(reply), request);
        assert.deepEqual(parsed.changes, sent.changes, `${name} list`);
        assert.deepEqual(parsed.completeness, sent.completeness, `${name} list completeness`);
        for (const change of listing.changes) {
          changesSeen++;
          const facts = (await fileRoute.readChange(root, change.identity))!;
          const wire = { route: fileRouteInfo, reading: facts.reading, completeness: facts.completeness };
          const read = parseOpenSpecChange(text(wire), { directory: copy.root, token: root.token, identity: change.identity });
          assert.deepEqual(read.reading, JSON.parse(text(facts.reading)), `${name}/${change.identity.name} reading`);
          assert.deepEqual(read.completeness, facts.completeness, `${name}/${change.identity.name} completeness`);
          for (const doc of facts.reading.documents.filter(d => d.state === 'listed')) {
            const page = await fileRoute.readDocumentDetailed(root, change.identity, doc.id, null);
            if (page.state !== 'page') continue;
            const docRequest: DocumentRequest = { directory: copy.root, token: root.token, identity: change.identity, document: doc.id };
            assert.equal(parseOpenSpecDocument(text(page.page), docRequest).text, page.page.text, `${name}/${change.identity.name}/${doc.path}`);
          }
        }
      }
    }
  } finally { rmSync(parent, { recursive: true, force: true }); }
  assert.ok(changesSeen >= 10, `the fixture corpus gave ${changesSeen} changes`);
});

test('malformed or contradictory change readings are refused whole', () => {
  const planning = {
    stage: 'planning',
    artifacts: [art('proposal', [], 'done'), art('specs', ['proposal'], 'ready'), art('design', ['proposal'], 'ready'), art('tasks', ['specs', 'design'], 'blocked', ['specs', 'design'])],
    artifactCounts: { done: 1, total: 4, skipped: 0, exact: true }, applyRequires: ['tasks'], applyMissing: ['tasks'],
    taskCounts: { tracking: 'not-written', checked: 0, total: null, exact: true }, taskFiles: [{ file: 'tasks.md', state: 'not-written' }], tasks: [],
    documents: [{ id: 'doc-tasks', path: 'tasks.md', kind: 'tasks', capability: null, artifact: null, state: 'not-written' }],
  };
  assert.equal(parseOpenSpecChange(text(changeReply(worktree('add-export'), planning)), changeRequest()).reading.stage, 'planning');
  const mutations: [string, (r: any) => void][] = [
    ['reading for another change', r => { r.reading.identity = worktree('trim-notes'); }],
    ['reading for the archived twin', r => { r.reading.identity = worktree('add-export', '2026-01-01-add-export'); r.reading.stage = 'archived'; }],
    ['reading for a store change', r => { r.reading.identity = store('shared-specs', 'add-export'); }],
    ['repeated artifact id', r => { r.reading.artifacts[2].id = 'specs'; }],
    ['prerequisite that is not an artifact', r => { r.reading.artifacts[1].requires = ['nothing']; }],
    ['self prerequisite', r => { r.reading.artifacts[1].requires = ['specs']; }],
    ['circle', r => { r.reading.artifacts[0].requires = ['tasks']; r.reading.artifacts[0].status = 'blocked'; r.reading.artifacts[0].missing = ['tasks']; }],
    ['circle between two waiting artifacts', r => { r.reading.artifacts = [{ id: 'a', requires: ['b'], status: 'blocked', missing: ['b'] }, { id: 'b', requires: ['a'], status: 'blocked', missing: ['a'] }]; r.reading.artifactCounts = { done: 0, total: 2, skipped: 0, exact: true }; r.reading.applyRequires = ['a']; r.reading.applyMissing = ['a']; }],
    ['blocked without what it waits for', r => { r.reading.artifacts[3].missing = []; }],
    ['blocked naming something done', r => { r.reading.artifacts[3].missing = ['specs', 'proposal']; }],
    ['ready that still waits', r => { r.reading.artifacts[1].requires = ['tasks']; }],
    ['done with missing prerequisites', r => { r.reading.artifacts[0].missing = ['specs']; }],
    ['artifact counts that do not match', r => { r.reading.artifactCounts.done = 3; }],
    ['artifacts known, counts not', r => { r.reading.artifactCounts = null; }],
    ['apply names a non-artifact', r => { r.reading.applyRequires = ['nothing']; }],
    ['apply missing contradicting the artifacts', r => { r.reading.applyMissing = []; }],
    ['planning without a missing apply artifact', r => { r.reading.applyMissing = []; r.reading.artifacts[3].status = 'done'; r.reading.artifacts[3].missing = []; r.reading.artifactCounts.done = 2; }],
    ['task position repeated', r => { r.reading.tasks = [1, 2].map(n => ({ number: n, text: 'T', textTruncated: false, checked: false, file: 'tasks.md', line: 3, heading: null })); }],
    ['task with a path outside the change', r => { r.reading.tasks = [{ number: 1, text: 'T', textTruncated: false, checked: false, file: '../tasks.md', line: 3, heading: null }]; }],
    ['task with line 0', r => { r.reading.tasks = [{ number: 1, text: 'T', textTruncated: false, checked: false, file: 'tasks.md', line: 0, heading: null }]; }],
    ['task text over its cap', r => { r.reading.tasks = [{ number: 1, text: 'T'.repeat(5000), textTruncated: false, checked: false, file: 'tasks.md', line: 3, heading: null }]; }],
    ['reason on a read file', r => { r.reading.taskFiles[0] = { file: 'tasks.md', state: 'read', reason: 'file-unreadable' }; }],
    ['not-read file without a reason', r => { r.reading.taskFiles[0] = { file: 'tasks.md', state: 'not-read' }; }],
    ['exact counts beside an unread file', r => { r.reading.taskFiles[0] = { file: 'tasks.md', state: 'not-read', reason: 'file-unreadable' }; r.reading.taskCounts = { tracking: 'not-written', checked: 0, total: null, exact: true }; }],
    ['repeated document id', r => { r.reading.documents.push({ ...r.reading.documents[0] }); }],
    ['document id that is not opaque text', r => { r.reading.documents[0].id = 'has space'; }],
    ['document path that is absolute', r => { r.reading.documents[0].path = '/workspace/sample/tasks.md'; }],
    ['capability on a non-spec document', r => { r.reading.documents[0].capability = 'billing'; }],
    ['artifact document without its artifact', r => { r.reading.documents[0].kind = 'artifact'; }],
    ['reason on a document that was read', r => { r.reading.documents[0] = { ...r.reading.documents[0], state: 'listed', reason: 'file-unreadable' }; }],
    ['unknown schema flag', r => { r.reading.schema = { name: null, resolved: 'yes' }; }],
    ['complete with a missing part', r => { r.completeness = { complete: true, reasons: ['bound-reached'] }; }],
  ];
  for (const [label, mutate] of mutations) {
    const reply = JSON.parse(text(changeReply(worktree('add-export'), planning)));
    mutate(reply);
    refuses(() => parseOpenSpecChange(text(reply), changeRequest()), label);
  }
});

// --- documents --------------------------------------------------------------------------------

test('a document page is checked against the document that was asked for', () => {
  const page = { id: 'doc-proposal', path: 'proposal.md', text: '# Proposal\n', next: 'p2', shortened: false, extra: 1 };
  const parsed = parseOpenSpecDocument(text(page), documentRequest());
  assert.deepEqual(parsed, { id: 'doc-proposal', path: 'proposal.md', text: '# Proposal\n', next: 'p2', shortened: false });
  refuses(() => parseOpenSpecDocument(text({ ...page, id: 'doc-tasks' }), documentRequest()), 'another document');
  refuses(() => parseOpenSpecDocument(text({ ...page, next: 'p2' }), documentRequest({ cursor: 'p2' })), 'continuation that does not advance');
  refuses(() => parseOpenSpecDocument(text({ ...page, text: 'x'.repeat(40_000) }), documentRequest()), 'page over its cap');
  refuses(() => parseOpenSpecDocument(text({ ...page, path: '../proposal.md' }), documentRequest()), 'path');
  refuses(() => parseOpenSpecDocument(text({ ...page, shortened: 'no' }), documentRequest()), 'shortened mark');
  assert.equal(parseOpenSpecDocument(text({ ...page, shortened: true, next: null }), documentRequest()).shortened, true);
});

test('a listed document that was not read keeps its incomplete mark and reason, and is never an empty complete page', async () => {
  const pinned = { id: 'doc-design', path: 'design.md', text: '', next: null, shortened: false, completeness: { complete: false, reasons: ['file-oversized'] } };
  const parsed = parseOpenSpecDocument(text(pinned), documentRequest({ document: 'doc-design' }));
  assert.deepEqual(parsed.completeness, { complete: false, reasons: ['file-oversized'] });
  assert.equal(parsed.text, '');
  assert.equal(parseOpenSpecDocument(text({ ...pinned, completeness: undefined }), documentRequest({ document: 'doc-design' })).completeness, undefined, 'an ordinary page carries no mark');
  refuses(() => parseOpenSpecDocument(text({ ...pinned, text: 'some text' }), documentRequest({ document: 'doc-design' })), 'text beside a not-read mark');
  refuses(() => parseOpenSpecDocument(text({ ...pinned, next: 'p2' }), documentRequest({ document: 'doc-design' })), 'continuation beside a not-read mark');
  refuses(() => parseOpenSpecDocument(text({ ...pinned, completeness: { complete: true, reasons: [] } }), documentRequest({ document: 'doc-design' })), 'a complete mark on an empty page');
  refuses(() => parseOpenSpecDocument(text({ ...pinned, completeness: { complete: false, reasons: ['mystery'] } }), documentRequest({ document: 'doc-design' })), 'unknown reason');
  // The whole-document read reports it as not read, with the reason, not as an empty document.
  const { host } = fakeHost({ [OPENSPEC_ROUTES.document]: [{ body: pinned }] });
  const { cursor: _cursor, ...base } = documentRequest({ document: 'doc-design' });
  const whole = await readOpenSpecDocumentText(host, flag, base);
  assert.ok(whole.ok);
  assert.equal(whole.reply.complete, false);
  assert.equal(whole.reply.text, '');
  assert.deepEqual(whole.reply.notRead, { complete: false, reasons: ['file-oversized'] });
  const later = fakeHost({ [OPENSPEC_ROUTES.document]: [{ body: { id: 'doc-design', path: 'design.md', text: 'first page', next: 'p2', shortened: false } }, { body: pinned }, { body: pinned }] });
  const midway = await readOpenSpecDocumentText(later.host, flag, base);
  assert.ok(midway.ok);
  assert.equal(midway.reply.text, '', 'no partial text beside a not-read mark');
  assert.equal(midway.reply.complete, false);
  assert.deepEqual(midway.reply.notRead, { complete: false, reasons: ['file-oversized'] });
});

// --- evidence ---------------------------------------------------------------------------------

test('evidence keeps its marks and is separate from the change facts', () => {
  const lower = evidenceReply({ completeness: { complete: false, reasons: ['bound-reached'] }, unattached: [{ plan: { source: 'source-sample', plan: 'plan-2' }, title: 'Ambiguous', reason: 'recorded-path-ambiguous' }] });
  const parsed = parseOpenSpecEvidence(text(lower), evidenceRequest());
  assert.deepEqual(parsed.completeness, { complete: false, reasons: ['bound-reached'] });
  assert.deepEqual(parsed.matched[0]!.since, { at: '2026-01-02T03:04:05.000Z', exact: false });
  assert.equal(parsed.unattached[0]!.reason, 'recorded-path-ambiguous');
  const unavailable = parseOpenSpecEvidence(text(evidenceReply({ available: false, reason: 'store-unavailable', plans: [], matched: [], unmatched: [], unattached: [], completeness: { complete: false, reasons: ['store-unavailable'] } })), evidenceRequest());
  assert.equal(unavailable.available, false);
  assert.equal(unavailable.reason, 'store-unavailable');
  const noisy = JSON.parse(text(evidenceReply())); noisy.extra = 1; noisy.matched[0].extra = 1; noisy.plans[0].extra = 1;
  assert.equal(text(parseOpenSpecEvidence(text(noisy), evidenceRequest())).includes('extra'), false);
});

test('malformed evidence is refused whole', () => {
  const blocked = { reason: 'Waiting on review', reportedAt: '2026-01-02T03:04:05.000Z' };
  assert.deepEqual(parseOpenSpecEvidence(text(evidenceReply({ matched: [{ ...(evidenceReply().matched as any[])[0], status: 'blocked', blocker: blocked }] })), evidenceRequest()).matched[0]!.blocker, blocked);
  const mutations: [string, (r: any) => void][] = [
    ['available with a reason', r => { r.reason = 'store-unavailable'; }],
    ['unavailable without a reason', r => { r.available = false; r.plans = []; r.matched = []; r.unmatched = []; }],
    ['unavailable yet listing evidence', r => { r.available = false; r.reason = 'store-unavailable'; }],
    ['unknown status', r => { r.matched[0].status = 'paused'; }],
    ['plan reference that is not an identifier', r => { r.plans[0].plan.plan = 'has space'; }],
    ['unknown lifecycle', r => { r.plans[0].lifecycle = 'completed'; }],
    ['time that is not an instant', r => { r.plans[0].reportedAt = 'yesterday'; }],
    ['one task matched twice by one plan', r => { r.matched.push({ ...r.matched[0] }); }],
    ['match without the matched text', r => { delete r.matched[0].task.text; }],
    ['match text over its cap', r => { r.matched[0].task.text = 'x'.repeat(5000); }],
    ['match with a path outside the change', r => { r.matched[0].task.file = '/workspace/sample/tasks.md'; }],
    ['blocker with an unreadable time', r => { r.matched[0].blocker = { reason: 'x', reportedAt: 'soon' }; }],
    ['unattached for another reason', r => { r.unattached = [{ plan: { source: 's', plan: 'p' }, title: 't', reason: 'whatever' }]; }],
    ['unknown reason in completeness', r => { r.completeness = { complete: false, reasons: ['mystery'] }; }],
  ];
  for (const [label, mutate] of mutations) {
    const reply = JSON.parse(text(evidenceReply()));
    mutate(reply);
    refuses(() => parseOpenSpecEvidence(text(reply), evidenceRequest()), label);
  }
});

// --- the source functions, through a fake host ------------------------------------------------

type Answer = { status?: number; body: unknown } | ((request: GuestRequest) => { status?: number; body: unknown });
function fakeHost(answers: Record<string, Answer[]>, state: { current: boolean } = { current: true }) {
  const calls: GuestRequest[] = [];
  const host: ServiceHost = {
    isReadCurrent: () => state.current,
    async serviceRequest(request): Promise<GuestRequestResult> {
      calls.push(request);
      const queue = answers[request.path];
      const next = queue?.shift();
      if (!next) throw new Error(`unexpected request ${request.path}`);
      const answer = typeof next === 'function' ? next(request) : next;
      return { status: answer.status ?? 200, body: typeof answer.body === 'string' ? answer.body : text(answer.body) } as GuestRequestResult;
    },
  };
  return { host, calls, state };
}
const flag = { openspecChanges: 1 };
const error = (status: number, code: string) => ({ status, body: { error: code } });

test('the four reads are authenticated POSTs through the host: no query, the directory only in the body', async () => {
  const { host, calls } = fakeHost({
    [OPENSPEC_ROUTES.changes]: [{ body: changesReply() }],
    [OPENSPEC_ROUTES.change]: [{ body: changeReply(worktree('add-export')) }],
    [OPENSPEC_ROUTES.document]: [{ body: { id: 'doc-proposal', path: 'proposal.md', text: 'T', next: null, shortened: false } }],
    [OPENSPEC_ROUTES.evidence]: [{ body: evidenceReply() }],
  });
  assert.equal((await readOpenSpecChanges(host, flag, changesRequest)).ok, true);
  assert.equal((await readOpenSpecChange(host, flag, changeRequest())).ok, true);
  assert.equal((await readOpenSpecDocumentPage(host, flag, documentRequest())).ok, true);
  assert.equal((await readOpenSpecEvidence(host, flag, evidenceRequest())).ok, true);
  assert.deepEqual(calls.map(c => [c.method, c.path]), [['POST', OPENSPEC_ROUTES.changes], ['POST', OPENSPEC_ROUTES.change], ['POST', OPENSPEC_ROUTES.document], ['POST', OPENSPEC_ROUTES.evidence]]);
  for (const call of calls) {
    assert.equal(call.query, undefined, 'no query');
    assert.equal(call.path.includes('?'), false);
    assert.equal(JSON.parse(call.body!).directory, DIRECTORY);
  }
  assert.deepEqual(Object.keys(JSON.parse(calls[0]!.body!)), ['directory']);
});

test('without the flag nothing is sent and the result is not "no changes"', async () => {
  const { host, calls } = fakeHost({});
  for (const health of [null, undefined, {}, { openspecChanges: 0 }]) {
    const results = [
      await readOpenSpecChanges(host, health, changesRequest), await readOpenSpecChange(host, health, changeRequest()),
      await readOpenSpecDocumentPage(host, health, documentRequest()), await readOpenSpecEvidence(host, health, evidenceRequest()),
    ];
    for (const r of results) { assert.equal(r.ok, false); assert.equal(!r.ok && r.reason, 'unsupported'); }
  }
  assert.equal(calls.length, 0);
});

test('a conflict re-reads the list once, for the same directory and store, and returns it with the refusal', async () => {
  const { host, calls } = fakeHost({
    [OPENSPEC_ROUTES.change]: [error(409, 'conflict')],
    [OPENSPEC_ROUTES.changes]: [{ body: changesReply({ changes: [summary(store('shared-specs', 'add-export'))] }) }],
  });
  const result = await readOpenSpecChange(host, flag, changeRequest(store('shared-specs', 'add-export')));
  assert.deepEqual(calls.map(c => c.path), [OPENSPEC_ROUTES.change, OPENSPEC_ROUTES.changes]);
  assert.deepEqual(JSON.parse(calls[1]!.body!), { directory: DIRECTORY, store: 'shared-specs' });
  assert.equal(result.ok, false);
  assert.equal(!result.ok && result.reason, 'conflict');
  const list = !result.ok ? result.list : undefined;
  assert.ok(list && list.ok);
  assert.equal(list.reply.changes.length, 1);
});

test('a conflict on a document page or on evidence also re-reads the list, and a failing re-read is reported with it', async () => {
  for (const path of [OPENSPEC_ROUTES.document, OPENSPEC_ROUTES.evidence]) {
    const { host, calls } = fakeHost({ [path]: [error(409, 'conflict')], [OPENSPEC_ROUTES.changes]: [error(503, 'busy')] });
    const result = path === OPENSPEC_ROUTES.document ? await readOpenSpecDocumentPage(host, flag, documentRequest()) : await readOpenSpecEvidence(host, flag, evidenceRequest());
    assert.deepEqual(calls.map(c => c.path), [path, OPENSPEC_ROUTES.changes]);
    assert.equal(!result.ok && result.reason, 'conflict');
    const list = !result.ok ? result.list : undefined;
    assert.ok(list && !list.ok && list.reason === 'busy');
  }
});

test('a conflict re-reads the list only once, never loops, and never reads the change again', async () => {
  const { host, calls } = fakeHost({ [OPENSPEC_ROUTES.change]: [error(409, 'conflict'), error(409, 'conflict')], [OPENSPEC_ROUTES.changes]: [error(409, 'conflict')] });
  const result = await readOpenSpecChange(host, flag, changeRequest());
  assert.deepEqual(calls.map(c => c.path), [OPENSPEC_ROUTES.change, OPENSPEC_ROUTES.changes]);
  assert.equal(!result.ok && result.reason, 'conflict');
});

test('only a root conflict re-reads the list: other refusals do not', async () => {
  const cases: [number, string, string][] = [
    [409, 'binding', 'binding'], [409, 'source-unverified', 'source-unverified'], [404, 'not-found', 'not-found'], [400, 'invalid', 'invalid'],
    [503, 'busy', 'busy'], [503, 'unavailable', 'failed'], [401, 'unauthorized', 'failed'], [409, 'other', 'failed'], [500, 'conflict', 'failed'],
  ];
  for (const [status, code, reason] of cases) {
    const { host, calls } = fakeHost({ [OPENSPEC_ROUTES.evidence]: [error(status, code)], [OPENSPEC_ROUTES.changes]: [{ body: changesReply() }] });
    const result = await readOpenSpecEvidence(host, flag, evidenceRequest());
    assert.equal(!result.ok && result.reason, reason, `${status} ${code}`);
    assert.equal(calls.length, 1, `${status} ${code} sends no list read`);
    assert.equal(!result.ok && result.list, undefined);
  }
});

test('a malformed reply is reported as malformed and keeps nothing', async () => {
  const { host } = fakeHost({
    [OPENSPEC_ROUTES.changes]: [{ body: changesReply({ stores: 'none' }) }, { body: 'not json' }],
  });
  for (let i = 0; i < 2; i++) {
    const result = await readOpenSpecChanges(host, flag, changesRequest);
    assert.equal(!result.ok && result.reason, 'malformed');
    assert.equal(!result.ok && 'reply' in result, false);
  }
});

test('a reply that lands after the read was retired is dropped, and a retired read sends nothing', async () => {
  const live = { current: true };
  const { host, calls } = fakeHost({ [OPENSPEC_ROUTES.changes]: [() => { live.current = false; return { body: changesReply() }; }] }, live);
  const late = await readOpenSpecChanges(host, flag, changesRequest);
  assert.equal(!late.ok && late.reason, 'retired');
  assert.equal(calls.length, 1);
  const before = calls.length;
  assert.equal((await readOpenSpecChanges(host, flag, changesRequest) as { reason?: string }).reason, 'retired');
  assert.equal((await readOpenSpecChange(host, flag, changeRequest()) as { reason?: string }).reason, 'retired');
  assert.equal(calls.length, before);
});

test('a conflict seen after retirement does not re-read the list', async () => {
  const live = { current: true };
  const { host, calls } = fakeHost({ [OPENSPEC_ROUTES.change]: [() => { live.current = false; return error(409, 'conflict'); }] }, live);
  const result = await readOpenSpecChange(host, flag, changeRequest());
  assert.deepEqual(calls.map(c => c.path), [OPENSPEC_ROUTES.change]);
  assert.equal(!result.ok && result.reason, 'retired');
});

test('a whole document is its pages in order, bounded, and never partial on failure', async () => {
  const page = (id: string, textBody: string, next: string | null, extra: Record<string, unknown> = {}) => ({ body: { id, path: 'proposal.md', text: textBody, next, shortened: false, ...extra } });
  const { host, calls } = fakeHost({ [OPENSPEC_ROUTES.document]: [page('doc-proposal', 'one ', 'p2'), page('doc-proposal', 'two ', 'p3'), page('doc-proposal', 'three', null)] });
  const { cursor: _cursor, ...base } = documentRequest();
  const whole = await readOpenSpecDocumentText(host, flag, base);
  assert.deepEqual(whole.ok && whole.reply, { id: 'doc-proposal', path: 'proposal.md', text: 'one two three', shortened: false, complete: true, notRead: null });
  assert.deepEqual(calls.map(c => JSON.parse(c.body!).cursor), [undefined, 'p2', 'p3']);

  const repeat = fakeHost({ [OPENSPEC_ROUTES.document]: [page('doc-proposal', 'a', 'p2'), page('doc-proposal', 'b', 'p3'), page('doc-proposal', 'c', 'p2')] });
  const looped = await readOpenSpecDocumentText(repeat.host, flag, base);
  assert.equal(!looped.ok && looped.reason, 'malformed');

  const endless = fakeHost({ [OPENSPEC_ROUTES.document]: Array.from({ length: MAX_OPENSPEC_DOCUMENT_PAGES + 4 }, (_, i) => page('doc-proposal', 'x', `p${i + 2}`)) });
  const bounded = await readOpenSpecDocumentText(endless.host, flag, base);
  assert.equal(endless.calls.length, MAX_OPENSPEC_DOCUMENT_PAGES);
  assert.equal(bounded.ok && bounded.reply.complete, false);

  const broken = fakeHost({ [OPENSPEC_ROUTES.document]: [page('doc-proposal', 'a', 'p2'), error(503, 'busy')] });
  const failed = await readOpenSpecDocumentText(broken.host, flag, base);
  assert.equal(failed.ok, false);
  assert.equal(failed.ok === false && 'reply' in failed, false);

  const moved = fakeHost({ [OPENSPEC_ROUTES.document]: [page('doc-proposal', 'a', 'p2'), page('doc-proposal', 'b', null, { path: 'design.md' })] });
  assert.equal((await readOpenSpecDocumentText(moved.host, flag, base) as { reason?: string }).reason, 'malformed');
});

test('a document that changes between its pages is read again from its start, once', async () => {
  const page = (textBody: string, next: string | null) => ({ body: { id: 'doc-proposal', path: 'proposal.md', text: textBody, next, shortened: false } });
  const changed = { body: { id: 'doc-proposal', path: 'proposal.md', text: '', next: null, shortened: false, completeness: { complete: false, reasons: ['file-unreadable'] } } };
  const { cursor: _cursor, ...base } = documentRequest(), old = 'p4~0011aabb', now = 'p4~2233ccdd';
  const { host, calls } = fakeHost({ [OPENSPEC_ROUTES.document]: [page('old ', old), changed, page('new ', now), page('text', null)] });
  const whole = await readOpenSpecDocumentText(host, flag, base);
  assert.deepEqual(whole.ok && [whole.reply.text, whole.reply.complete, whole.reply.notRead], ['new text', true, null]);
  assert.deepEqual(calls.map(c => JSON.parse(c.body!).cursor), [undefined, old, undefined, now]);
  const again = fakeHost({ [OPENSPEC_ROUTES.document]: [page('old ', old), changed, page('new ', now), changed] }), given = await readOpenSpecDocumentText(again.host, flag, base);
  assert.deepEqual(given.ok && [given.reply.text, given.reply.complete, given.reply.notRead?.reasons], ['', false, ['file-unreadable']]);
});

test('a mid-document conflict re-reads the list and ends the read', async () => {
  const first = { body: { id: 'doc-proposal', path: 'proposal.md', text: 'a', next: 'p2', shortened: false } };
  const { host, calls } = fakeHost({ [OPENSPEC_ROUTES.document]: [first, error(409, 'conflict')], [OPENSPEC_ROUTES.changes]: [{ body: changesReply() }] });
  const { cursor: _cursor, ...base } = documentRequest();
  const result = await readOpenSpecDocumentText(host, flag, base);
  assert.deepEqual(calls.map(c => c.path), [OPENSPEC_ROUTES.document, OPENSPEC_ROUTES.document, OPENSPEC_ROUTES.changes]);
  assert.equal(!result.ok && result.reason, 'conflict');
});

// Type-level: replies that reach the interface are the shared wire types.
const _typed: [ChangesReply | null, ChangeReply | null, DocumentReply | null, EvidenceReply | null] = [null, null, null, null];
void _typed;
