import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LIMITS } from '../../shared/progress.ts';
import {
  FORBIDDEN_REPLY_KEYS, FORBIDDEN_WIRE_KEYS, INCOMPLETE_REASONS, NAME_PATTERN, OPENSPEC_LIMITS, REASON_CODES, REFUSAL_CODES,
  ROUTE_REASONS, RUN_FOLDER_CLEAR_AFTER_MS, RUNTIME_FOLDER, STAGES, STATE_REASONS, TESTED_RELEASES, TRUNCATION_MARK, VERSION_CHECK_FAILURES,
  archiveChangeName, blockedTaskCounts, capText, cleanLabel, cleanReadingText, findForbiddenKeys, identityKey, isAbsolutePathText, isChangeIdentity, isEntryName,
  isOpenSpecName, isReasonCode, isRelativePath, isRootToken, isRunFolderName, isTestedRelease, isValidRouteInfo, jsonBytes, parsePlainVersion,
  hasValidRouteCoverage, sameIdentity, stageOf, takeWithinBudget, toRegisteredStore,
  type ApplyState, type CommandApply, type CommandStatus, type ChangeIdentity, type ServiceOnlyStore, type ChangeReply, type ChangesReply, type DocumentReply, type EvidenceReply, type OpenSpecReplies,
  type OpenSpecRequest, type ServiceOnlyRootFacts, type StageFacts, type WireHasNoCanonicalPath,
} from '../../shared/openspec.ts';
import type { DocumentRead, FileRoute } from '../../shared/openspec.ts';

const facts = (over: Partial<StageFacts> = {}): StageFacts => ({ archived: false, known: true, requiredArtifactMissing: false, tasksTotal: 0, tasksChecked: 0, ...over });

test('task text cleaning and length cuts are independent', () => {
  assert.deepEqual(cleanReadingText('api\u200bdeploy', 12), { text: 'api deploy', truncated: false, altered: true });
  assert.deepEqual(cleanReadingText('api\u0007deploy', 5), { text: 'api …', truncated: true, altered: true });
  assert.deepEqual(cleanReadingText('api deploy', 5), { text: 'api …', truncated: true, altered: false });
});

test('blocked apply without tracked files needs evidence of no required outputs to be not written', () => {
  const apply = { state: 'blocked', trackedFiles: [] } as const;
  const files = (files: string[]): Pick<CommandStatus, 'applyRequires' | 'artifacts'> => ({
    applyRequires: ['tasks'], artifacts: [{ id: 'tasks', files, outputPattern: 'tasks.md', requires: [], status: 'ready', missing: [] }],
  });
  assert.equal(blockedTaskCounts({ ...apply, trackedFiles: ['tasks.md'] }, files([])), null);
  assert.equal(blockedTaskCounts({ ...apply, trackedFiles: [] }, files([]))?.tracking, 'not-written');
  for (const status of [files(['tasks.md']), { ...files([]), artifacts: [] }, undefined]) {
    assert.deepEqual(blockedTaskCounts({ ...apply, trackedFiles: [] }, status), { tracking: 'tracked', checked: 0, total: null, exact: false });
  }
});

test('stage rule: every row of the table, in order', () => {
  // Row 1: archived wins over everything, including unknown facts and unchecked tasks.
  assert.equal(stageOf(facts({ archived: true, known: false, requiredArtifactMissing: true, tasksTotal: 3, tasksChecked: 0 })), 'archived');
  assert.equal(stageOf(facts({ archived: true, tasksTotal: 3, tasksChecked: 0 })), 'archived');
  // Row 2: an unknown fact beats planning, complete, in progress and ready.
  assert.equal(stageOf(facts({ known: false })), 'unknown');
  assert.equal(stageOf(facts({ known: false, requiredArtifactMissing: true })), 'unknown');
  assert.equal(stageOf(facts({ known: false, tasksTotal: 2, tasksChecked: 2 })), 'unknown');
  // Row 3: a missing required artifact is planning, whatever the tasks say.
  assert.equal(stageOf(facts({ requiredArtifactMissing: true })), 'planning');
  assert.equal(stageOf(facts({ requiredArtifactMissing: true, tasksTotal: 2, tasksChecked: 2 })), 'planning');
  // Row 4: tracked tasks exist and all are checked.
  assert.equal(stageOf(facts({ tasksTotal: 4, tasksChecked: 4 })), 'complete');
  // Row 5: some task is checked.
  assert.equal(stageOf(facts({ tasksTotal: 4, tasksChecked: 1 })), 'in-progress');
  assert.equal(stageOf(facts({ tasksTotal: 4, tasksChecked: 3 })), 'in-progress');
  // Row 6: otherwise, including no tracking or an empty task file, never complete.
  assert.equal(stageOf(facts({ tasksTotal: 4, tasksChecked: 0 })), 'ready');
  assert.equal(stageOf(facts()), 'ready');
});

test('stage rule: contradictory or malformed counts are unknown, and the five stages are fixed', () => {
  assert.equal(stageOf(facts({ tasksTotal: 2, tasksChecked: 3 })), 'unknown');
  assert.equal(stageOf(facts({ tasksTotal: -1 })), 'unknown');
  assert.equal(stageOf(facts({ tasksTotal: Number.NaN })), 'unknown');
  assert.equal(stageOf(facts({ tasksTotal: 1.5, tasksChecked: 0 })), 'unknown');
  assert.deepEqual([...STAGES], ['planning', 'ready', 'in-progress', 'complete', 'archived']);
});

test('name pattern accepts the documented shape and refuses everything else', () => {
  assert.equal(NAME_PATTERN.source, '^[a-z0-9][a-z0-9._-]{0,63}$');
  for (const good of ['add-export', 'trim-notes', 'shared-specs', 'a', '0', 'v1.2_x-y', 'a'.repeat(64)]) assert.equal(isOpenSpecName(good), true, good);
  const bad = ['', '-lead', '.hidden', '_x', 'Upper', 'with space', 'a/b', 'a\\b', '..', 'ünï', 'a'.repeat(65), 'tab\tname'];
  for (const name of bad) assert.equal(isOpenSpecName(name), false, JSON.stringify(name));
  for (const value of [undefined, null, 5, {}, ['add-export']]) assert.equal(isOpenSpecName(value), false);
});

test('name pattern refuses a line break, even a trailing one, and a direction override', () => {
  for (const name of ['add-export\n', '\nadd-export', 'add\nexport', 'add-export\r', 'add-export\r\n', 'add\u2028export', 'add\u2029export']) {
    assert.equal(isOpenSpecName(name), false, JSON.stringify(name));
  }
  for (const name of ['add\u202eexport', '\u202eadd-export', 'add-export\u202e', 'add\u202dexport', 'add\u2066export', 'add\u200fexport', 'add\u200eexport']) {
    assert.equal(isOpenSpecName(name), false, JSON.stringify(name));
  }
  // Such names are still folder entries: listed and read through files, never a command argument.
  assert.equal(isEntryName('add\u202eexport'), true);
  assert.equal(isEntryName('add\nexport'), true);
  for (const entry of ['', '.', '..', 'a/b', 'a\\b', 'a\0b', 'x'.repeat(256)]) assert.equal(isEntryName(entry), false, JSON.stringify(entry));
});

test('cleaned labels drop control and direction characters and are shortened with the mark', () => {
  assert.deepEqual(cleanLabel('add\u202eexport'), { text: 'add export', truncated: false });
  assert.deepEqual(cleanLabel('add\n\texport\u2028now'), { text: 'add export now', truncated: false });
  assert.deepEqual(cleanLabel('\u202e\n'), { text: '?', truncated: false });
  const long = cleanLabel('x'.repeat(500));
  assert.equal(long.truncated, true);
  assert.equal(long.text.length, 80);
  assert.equal(long.text.endsWith(TRUNCATION_MARK), true);
  for (const char of cleanLabel('a\u202eb\u0007c\u200bd').text) assert.doesNotMatch(char, /[\p{Cc}\p{Cf}]/u);
});

test('text caps count the mark inside the cap and never split a surrogate pair', () => {
  assert.deepEqual(capText('short', 10), { text: 'short', truncated: false });
  assert.deepEqual(capText('abcdef', 6), { text: 'abcdef', truncated: false });
  assert.deepEqual(capText('abcdefg', 6), { text: `abcde${TRUNCATION_MARK}`, truncated: true });
  const pairs = '\u{1F600}'.repeat(10);
  const capped = capText(pairs, 6);
  assert.equal(capped.truncated, true);
  assert.ok(capped.text.length <= 6);
  assert.doesNotMatch(capped.text, /[\ud800-\udbff](?![\udc00-\udfff])/);
  assert.throws(() => capText('x', 0), RangeError);
});

test('relative paths: only below the base, never absolute, never climbing', () => {
  for (const good of ['changes/add-export/tasks.md', 'config.yaml', 'a/b/c.md']) assert.equal(isRelativePath(good), true, good);
  const bad = ['', '/etc/x', '\\x', 'C:\\x', 'C:/x', 'a:b', '../x', 'a/../x', 'a/..', './x', 'a/./x', 'a//b', 'a/', 'a\\b', 'a\0b', '//server/share', 'x'.repeat(1025)];
  for (const path of bad) assert.equal(isRelativePath(path), false, JSON.stringify(path));
  assert.equal(isRelativePath(5), false);
  assert.equal(isAbsolutePathText('/workspace/sample'), true);
  assert.equal(isAbsolutePathText('C:\\workspace'), true);
  assert.equal(isAbsolutePathText('\\\\server\\share'), true);
  assert.equal(isAbsolutePathText('changes/add-export'), false);
});

test('plain versions are exactly three numbers', () => {
  assert.deepEqual(parsePlainVersion('2.2.0'), { major: 2, minor: 2, patch: 0 });
  for (const text of ['2.2', '2', '2.2.0.1', 'v2.2.0', '2.2.0-rc.1', '2.2.0+build.5', '2.2.0-0', ' 2.2.0', '2.2.0 ', '2.2.0\n', '2.x.0', '', 'latest', '².2.0', '٢.٢.٠', 5, null, undefined]) {
    assert.equal(parsePlainVersion(text), null, JSON.stringify(text));
  }
});

test('tested releases are an exact list: 2.2.0 and 2.3.0 in, everything else out', () => {
  assert.deepEqual([...TESTED_RELEASES], ['2.2.0', '2.3.0']);
  assert.equal(isTestedRelease('2.2.0'), true);
  assert.equal(isTestedRelease('2.3.0'), true);
  // Untested patch releases of a tested minor are out.
  for (const v of ['2.2.1', '2.3.1', '2.2.10', '2.3.9']) assert.equal(isTestedRelease(v), false, v);
  // Other minors and majors.
  for (const v of ['2.1.0', '2.1.1', '2.1.9', '2.0.0', '2.4.0', '2.4.1', '2.10.0', '3.0.0', '1.2.0', '0.2.0']) assert.equal(isTestedRelease(v), false, v);
  // A different spelling of a tested release is not the release.
  for (const v of ['02.2.0', '2.02.0', '2.2.00', '2.3.0 ']) assert.equal(isTestedRelease(v), false, v);
  // Prerelease and build suffixes.
  for (const v of ['2.2.0-rc.1', '2.2.0-beta', '2.3.0-0', '2.3.0+build.1', '2.2.0+sha', '2.3.0-rc.1+build']) assert.equal(isTestedRelease(v), false, v);
  // Text that is not a version.
  for (const v of ['', 'latest', 'openspec 2.2.0', '2.2', '2', 'v2.2.0', '2.2.0\n', '2.2.0\n2.3.0', '>=2.2.0 <2.4.0', '2.x', null, undefined, 2.2, {}, ['2.2.0']]) {
    assert.equal(isTestedRelease(v), false, JSON.stringify(v));
  }
});

const worktree = (name: string, archive: string | null = null): ChangeIdentity => ({ origin: { kind: 'worktree' }, name, archive });
const store = (storeId: string, name: string, archive: string | null = null): ChangeIdentity => ({ origin: { kind: 'store', storeId }, name, archive });
const scope = (directory: string, account = 'account-a') => ({ account, directory });

test('identity: equal only for the same origin, root, name and archive entry', () => {
  const a = identityKey(scope('/workspace/sample'), worktree('add-export'));
  // Equality: the same facts in a fresh object.
  assert.equal(identityKey(scope('/workspace/sample'), worktree('add-export')), a);
  assert.equal(sameIdentity(worktree('add-export'), worktree('add-export')), true);
  // Two worktrees of one project holding the same name.
  assert.notEqual(identityKey(scope('/workspace/sample-copy'), worktree('add-export')), a);
  // A name alone never identifies a change.
  assert.notEqual(identityKey(scope('/workspace/sample'), worktree('trim-notes')), a);
  // Another account.
  assert.notEqual(identityKey(scope('/workspace/sample', 'account-b'), worktree('add-export')), a);
  // Worktree and store with the same name, and two stores.
  const inStore = identityKey(scope('/workspace/sample'), store('shared-specs', 'add-export'));
  assert.notEqual(inStore, a);
  assert.notEqual(identityKey(scope('/workspace/sample'), store('other-specs', 'add-export')), inStore);
  assert.equal(sameIdentity(worktree('add-export'), store('shared-specs', 'add-export')), false);
  // Active and archived with the same name once the date is removed.
  const archived = identityKey(scope('/workspace/sample'), worktree('add-export', '2026-03-01-add-export'));
  assert.notEqual(archived, a);
  assert.equal(sameIdentity(worktree('add-export'), worktree('add-export', '2026-03-01-add-export')), false);
  assert.equal(sameIdentity(worktree('add-export', '2026-03-01-add-export'), worktree('add-export', '2026-04-02-add-export')), false);
  assert.equal(sameIdentity(worktree('add-export', '2026-03-01-add-export'), worktree('add-export', '2026-03-01-add-export')), true);
  // Archive in a store differs from the same archive entry in the worktree.
  assert.equal(sameIdentity(store('shared-specs', 'add-export', '2026-03-01-add-export'), worktree('add-export', '2026-03-01-add-export')), false);
  // Key parts cannot be shifted into one another.
  assert.notEqual(identityKey({ account: 'a', directory: 'b' }, worktree('c')), identityKey({ account: 'a"', directory: ',"b' }, worktree('c')));
  assert.notEqual(identityKey({ account: 'a,b', directory: 'c' }, worktree('x')), identityKey({ account: 'a', directory: 'b,c' }, worktree('x')));
});

test('identity validation: archive entries carry their leading date and their name', () => {
  assert.equal(archiveChangeName('2026-03-01-add-export'), 'add-export');
  assert.equal(archiveChangeName('2026-03-01-'), null);
  assert.equal(archiveChangeName('add-export'), 'add-export');
  assert.equal(isChangeIdentity(worktree('add-export')), true);
  assert.equal(isChangeIdentity(worktree('add-export', '2026-03-01-add-export')), true);
  assert.equal(isChangeIdentity(worktree('add-export', '2026-03-01-trim-notes')), false);
  assert.equal(isChangeIdentity(store('shared-specs', 'add-export')), true);
  assert.equal(isChangeIdentity(store('Shared Specs', 'add-export')), false);
  assert.equal(isChangeIdentity({ origin: { kind: 'registry' }, name: 'add-export', archive: null }), false);
  assert.equal(isChangeIdentity({ origin: { kind: 'worktree' }, name: '../x', archive: null }), false);
  assert.equal(isChangeIdentity({ origin: { kind: 'worktree' }, name: 'add-export' }), false);
  assert.equal(isChangeIdentity(null), false);
  // A name outside the pattern can still be a member of the service's own listing.
  assert.equal(isChangeIdentity(worktree('Odd Name\u202e')), true);
  assert.equal(isRootToken('Zm9vYmFyYmF6cXV4MTIzNA'), true);
  for (const token of ['', 'short', '/workspace/sample', 'a'.repeat(129), 'abc def ghi jkl mno']) assert.equal(isRootToken(token), false);
});

// --- No wire type carries a canonical path ------------------------------------------------------

type Assert<T extends true> = T;
type Replies = OpenSpecReplies;
// Type level: nothing reachable from any reply names a path. These fail to compile if one appears.
export type RepliesAreClean = Assert<WireHasNoCanonicalPath<Replies, typeof FORBIDDEN_REPLY_KEYS[number]>>;
export type RequestsAreClean = Assert<WireHasNoCanonicalPath<OpenSpecRequest>>;
// The detector itself works: a type with a canonical path, and the service-only facts, are caught.
export type DetectsNested = Assert<WireHasNoCanonicalPath<{ list: { canonicalPath: string }[] }> extends false ? true : false>;
export type DetectsFacts = Assert<WireHasNoCanonicalPath<ServiceOnlyRootFacts> extends false ? true : false>;
export type RepliesDoNotEchoDirectory = Assert<WireHasNoCanonicalPath<{ directory: string }, typeof FORBIDDEN_REPLY_KEYS[number]> extends false ? true : false>;

const completeness = { complete: true, reasons: [] };
const changesReply: ChangesReply = {
  route: { kind: 'file', reason: 'command-not-found', version: null, limitedToDefaultSchema: true },
  root: { state: 'ready', token: 'AbCdEfGhIjKlMnOpQrStUv' },
  stores: { state: 'unavailable', reason: 'stores-need-command' },
  changes: [{
    identity: worktree('add-export'), nameValid: true, stage: 'in-progress', artifacts: { done: 3, total: 4, skipped: 0, exact: true },
    tasks: { tracking: 'tracked', checked: 12, total: 59, exact: true }, gaps: [{ reason: 'file-unreadable', file: 'changes/add-export/tasks.md' }],
  }],
  next: null, completeness,
};
const changeReply: ChangeReply = {
  route: { kind: 'command', reason: null, version: '2.2.0', limitedToDefaultSchema: false },
  reading: {
    identity: store('shared-specs', 'trim-notes'), nameValid: true, stage: 'ready', taskCounts: { tracking: 'none', checked: 0, total: null, exact: true }, gaps: [],
    schema: { name: 'spec-driven', resolved: true },
    artifacts: [{ id: 'proposal', requires: [], status: 'done', missing: [] }], artifactCounts: { done: 1, total: 1, skipped: 0, exact: true },
    applyRequires: ['tasks'], applyMissing: [],
    taskFiles: [{ file: 'tasks.md', state: 'not-read', reason: 'file-linked' }],
    tasks: [{ number: 1, text: 'Trim notes', textTruncated: false, checked: false, file: 'tasks.md', line: 3, heading: 'Notes' }],
    documents: [{ id: 'doc-1', path: 'proposal.md', kind: 'proposal', capability: null, artifact: null, state: 'listed' }],
  },
  completeness,
};
const documentReply: DocumentReply = { id: 'doc-1', path: 'proposal.md', text: '# Proposal', next: null, shortened: false };
const evidenceReply: EvidenceReply = {
  available: true, reason: null,
  plans: [{ plan: { source: 'src', plan: 'p1' }, title: 'Add export', lifecycle: 'active', reportedAt: '2026-03-02T00:00:00Z', archived: false, movedWithArchive: false }],
  matched: [{ task: { file: 'tasks.md', line: 3, text: 'Report errors' }, plan: { source: 'src', plan: 'p1' }, status: 'done', reporter: 'session-1', since: { at: '2026-03-01T00:00:00Z', exact: false }, assignee: null, blocker: null }],
  unmatched: [], unattached: [{ plan: { source: 'src', plan: 'p2' }, title: 'Other', reason: 'recorded-path-ambiguous' }], completeness,
};

test('structure: no reply carries a canonical path or a directory, by key or by absolute text in a path field', () => {
  const replies: OpenSpecReplies = { changes: changesReply, change: changeReply, document: documentReply, evidence: evidenceReply };
  for (const [name, reply] of Object.entries(replies)) assert.deepEqual(findForbiddenKeys(reply), [], name);
  // The root token is opaque: it is not path text.
  assert.equal(isAbsolutePathText(changesReply.root.token!), false);
  // Every path-valued field of a sample is relative.
  const paths = [changesReply.changes[0]!.gaps[0]!.file!, ...changeReply.reading.taskFiles.map(f => f.file), ...changeReply.reading.tasks.map(t => t.file), ...changeReply.reading.documents.map(d => d.path), documentReply.path];
  for (const path of paths) assert.equal(isRelativePath(path), true, path);
  // The detector finds a leak, nested or in an array, and a directory echoed in a reply.
  assert.deepEqual(findForbiddenKeys({ a: [{ b: { canonicalPath: '/workspace/sample' } }] }), ['canonicalPath']);
  assert.deepEqual(findForbiddenKeys({ directory: '/workspace/sample' }), ['directory']);
  assert.deepEqual(findForbiddenKeys({ directory: '/workspace/sample' }, FORBIDDEN_WIRE_KEYS), []);
  // The service-only facts name the paths that the wire must never reach.
  const serviceOnly: ServiceOnlyRootFacts = { canonicalPath: '/workspace/sample', confinementBase: '/workspace/sample/openspec' };
  assert.deepEqual(findForbiddenKeys(serviceOnly, FORBIDDEN_WIRE_KEYS).sort(), ['canonicalPath', 'confinementBase']);
});

test('structure: a store projects to its id only, and the reported root stays service-side', () => {
  const entry: ServiceOnlyStore = { id: 'shared-specs', root: { state: 'no-openspec-folder' } };
  assert.deepEqual(toRegisteredStore(entry), { id: 'shared-specs' });
  assert.deepEqual(findForbiddenKeys(toRegisteredStore(entry), [...FORBIDDEN_REPLY_KEYS, 'root']), []);
});

test('structure: the module is pure, so the interface can import it', () => {
  const source = readFileSync(new URL('../../shared/openspec.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /from\s+['"]node:/);
  assert.doesNotMatch(source, /\brequire\(|child_process|import\(/);
  // The service-only facts are the only place the module names a canonical path.
  const lines = source.split('\n').filter(line => /canonicalPath/.test(line) && !/FORBIDDEN_WIRE_KEYS/.test(line));
  assert.equal(lines.length, 1);
});

// --- Limits, budget and codes -------------------------------------------------------------------

test('limits: the reply budget is below the general reply limit and the documented bounds hold', () => {
  assert.equal(OPENSPEC_LIMITS.replyBytes, 512 * 1024);
  assert.ok(OPENSPEC_LIMITS.replyBytes < LIMITS.responseBytes);
  assert.equal(OPENSPEC_LIMITS.documentBytes, 262_144);
  assert.equal(OPENSPEC_LIMITS.activeChangesPerPage, 8);
  assert.equal(OPENSPEC_LIMITS.archivedChangesPerPage, 50);
  assert.equal(OPENSPEC_LIMITS.filesPerChange, 200);
  assert.equal(OPENSPEC_LIMITS.tasksPerChange, 1000);
  assert.equal(OPENSPEC_LIMITS.commandDeadlineMs, 10_000);
  assert.equal(OPENSPEC_LIMITS.requestDeadlineMs, 15_000);
  assert.equal(OPENSPEC_LIMITS.commandOutputBytes, 4 * 1024 * 1024);
  assert.equal(OPENSPEC_LIMITS.concurrentCommands, 2);
  assert.ok(OPENSPEC_LIMITS.commandDeadlineMs < OPENSPEC_LIMITS.requestDeadlineMs);
});

test('reply assembly keeps what fits and counts the rest instead of refusing', () => {
  const rows = Array.from({ length: 100 }, (_, i) => ({ n: i, text: 'x'.repeat(100) }));
  const rowBytes = jsonBytes(rows[0]);
  const all = takeWithinBudget(rows, 0, 1_000_000);
  assert.equal(all.items.length, 100);
  assert.equal(all.omitted, 0);
  // Three rows need three bodies and two commas; one byte less keeps only two.
  const exact = takeWithinBudget(rows, 100, 100 + 3 * rowBytes + 2);
  assert.equal(exact.items.length, 3);
  assert.equal(exact.omitted, 97);
  assert.equal(takeWithinBudget(rows, 100, 100 + 3 * rowBytes + 1).items.length, 2);
  assert.equal(takeWithinBudget(rows, 100, 100 + 3 * rowBytes + 2).items.length, 3);
  assert.deepEqual(takeWithinBudget(rows, 10, 10).items, []);
  assert.equal(takeWithinBudget([], 0).omitted, 0);
});

test('route line: the version is the reported plain version or nothing', () => {
  const base = { limitedToDefaultSchema: false };
  assert.equal(isValidRouteInfo({ ...base, kind: 'command', reason: null, version: '2.2.0' }), true);
  // A command that failed is still the command route; the failure is in completeness.
  assert.equal(isValidRouteInfo({ limitedToDefaultSchema: true, kind: 'command', reason: null, version: '2.3.0' }), true);
  assert.equal(isValidRouteInfo({ ...base, kind: 'command', reason: null, version: null }), false);
  assert.equal(isValidRouteInfo({ ...base, kind: 'command', reason: 'command-failed' as never, version: '2.2.0' }), false);
  // Only an untested release carries a number on the file route.
  assert.equal(isValidRouteInfo({ limitedToDefaultSchema: true, kind: 'file', reason: 'version-not-tested', version: '2.2.1' }), true);
  assert.equal(isValidRouteInfo({ limitedToDefaultSchema: true, kind: 'file', reason: 'version-not-tested', version: null }), true);
  assert.equal(isValidRouteInfo({ limitedToDefaultSchema: true, kind: 'file', reason: 'version-mismatch', version: '2.2.0' }), false);
  assert.equal(isValidRouteInfo({ limitedToDefaultSchema: true, kind: 'file', reason: 'version-mismatch', version: null }), true);
  assert.equal(isValidRouteInfo({ limitedToDefaultSchema: true, kind: 'file', reason: 'command-not-found', version: null }), true);
  assert.equal(isValidRouteInfo({ limitedToDefaultSchema: true, kind: 'file', reason: 'command-not-found', version: '2.2.0' }), false);
  assert.equal(isValidRouteInfo({ limitedToDefaultSchema: true, kind: 'file', reason: null, version: null }), false);
  // Never non-plain text, whatever the reason.
  for (const version of ['2.2.0-rc.1', 'latest', '/workspace/sample', '2.2.0\n', '0'.repeat(51) + '.2.3', '9007199254740992.0.0']) {
    assert.equal(isValidRouteInfo({ limitedToDefaultSchema: true, kind: 'file', reason: 'version-not-tested', version }), false, version);
    assert.equal(isValidRouteInfo({ ...base, kind: 'command', reason: null, version }), false, version);
  }
});

test('failed version checks name a limited file route and a fixed cause', () => {
  assert.ok(VERSION_CHECK_FAILURES.every(reason => !(ROUTE_REASONS as readonly string[]).includes(reason)), 'fallback cursor reasons are unambiguous');
  const route = { kind: 'file', reason: 'version-check-failed', version: null, limitedToDefaultSchema: true } as const;
  assert.equal(isValidRouteInfo(route), true);
  assert.equal(isValidRouteInfo({ ...route, version: '2.2.0' }), false);
  assert.equal(isValidRouteInfo({ ...route, kind: 'command' }), false);
  assert.equal(isValidRouteInfo({ ...route, limitedToDefaultSchema: false }), false);
  for (const reason of VERSION_CHECK_FAILURES) {
    assert.equal(hasValidRouteCoverage(route, { complete: false, reasons: [reason, 'schema-unresolved'] }), true);
  }
  assert.equal(hasValidRouteCoverage(route, { complete: false, reasons: ['request-timed-out'] }), false);
  assert.equal(hasValidRouteCoverage(route, { complete: true, reasons: [] }), false);
});

test('reason codes: the named codes exist once, and conflict is both a reason and a refusal', () => {
  for (const code of ['link-not-created', 'runtime-folder-unusable', 'version-not-tested', 'form-not-supported', 'conflict']) {
    assert.equal(isReasonCode(code), true, code);
  }
  assert.equal(new Set(REASON_CODES).size, REASON_CODES.length);
  assert.equal([...ROUTE_REASONS, ...INCOMPLETE_REASONS, ...STATE_REASONS].includes('conflict' as never), false);
  assert.ok(REFUSAL_CODES.includes('conflict'));
  for (const refusal of ['invalid', 'unauthorized', 'not-found', 'wrong-method', 'busy', 'unavailable']) assert.ok(REFUSAL_CODES.includes(refusal as never), refusal);
  // Codes are fixed words: none holds a path, a space or an upper-case letter.
  for (const code of [...REASON_CODES, ...REFUSAL_CODES]) assert.match(code, /^[a-z]+(?:-[a-z]+)*$/);
  assert.equal(isReasonCode('Error: ENOENT /workspace/sample'), false);
});

test('runtime folder constants: lazy product state with a random-name pattern and a clearing margin', () => {
  assert.equal(RUNTIME_FOLDER.name, 'agent-progress-runtime');
  assert.equal(RUNTIME_FOLDER.linkName, 'openspec');
  assert.equal(RUN_FOLDER_CLEAR_AFTER_MS, OPENSPEC_LIMITS.requestDeadlineMs + RUNTIME_FOLDER.clearMarginMs);
  assert.ok(RUN_FOLDER_CLEAR_AFTER_MS > OPENSPEC_LIMITS.requestDeadlineMs);
  assert.equal(isRunFolderName('0123456789abcdef0123456789abcdef'), true);
  for (const name of ['openspec', '', '0123456789ABCDEF0123456789ABCDEF', '0123456789abcdef', '0123456789abcdef0123456789abcdef0', '0123456789abcdef0123456789abcdef\n', '../0123456789abcdef0123456789abcdef']) {
    assert.equal(isRunFolderName(name), false, JSON.stringify(name));
  }
});

test('the date prefix of an archive entry is a calendar-shaped date and nothing more', () => {
  assert.equal(archiveChangeName('2026-13-45-add-export'), 'add-export');
  assert.equal(archiveChangeName('26-03-01-add-export'), '26-03-01-add-export');
});

test('command mapping types: change-relative files, reported counts apart from listed tasks', () => {
  const status: CommandStatus = {
    name: 'add-export', schema: 'notes-flow', applyRequires: ['implementation-task-lists'],
    artifacts: [
      { id: 'implementation-task-lists', requires: [], status: 'done', missing: [], outputPattern: 'tasks/*.md', files: ['tasks/01-core.md', 'tasks/02-interface.md'] },
      { id: 'release-notes-draft', requires: [], status: 'ready', missing: [], outputPattern: 'release-notes.md', files: [] },
    ],
  };
  const apply: CommandApply = {
    name: 'add-export', taskTrackingConfigured: true, state: 'ready' satisfies ApplyState,
    // Three checkboxes counted, two listed: the third is empty.
    progress: { total: 3, complete: 1 }, trackedFiles: ['tasks/01-core.md', 'tasks/02-interface.md'], unavailableFiles: ['tasks/02-interface.md'],
    tasks: [{ number: 1, text: 'Build the core', checked: true, file: 'tasks/01-core.md', line: 3 }, { number: 2, text: 'Test the core', checked: false, file: 'tasks/01-core.md', line: 4 }],
  };
  for (const file of [...status.artifacts.flatMap(a => a.files), ...apply.trackedFiles, ...apply.unavailableFiles, ...apply.tasks.map(t => t.file)]) assert.equal(isRelativePath(file), true, file);
  assert.notEqual(apply.progress.total, apply.tasks.length);
  assert.deepEqual(findForbiddenKeys([status, apply], FORBIDDEN_WIRE_KEYS), []);
});

test('opening a document gives a page, the reason it was not read, or unknown; the file route offers both forms', () => {
  const describe = (read: DocumentRead): string => {
    switch (read.state) {
      case 'page': return read.page.id;
      case 'not-read': return read.reason;
      case 'unknown': return 'unknown';
    }
  };
  assert.equal(describe({ state: 'not-read', reason: 'file-oversized' }), 'file-oversized');
  assert.equal(describe({ state: 'page', page: { id: 'd1', path: 'proposal.md', text: '', next: null, shortened: false } }), 'd1');
  const keys: (keyof FileRoute)[] = ['readDocument', 'readDocumentDetailed', 'parseTasks', 'headingsAt', 'listChanges', 'readChange'];
  assert.equal(keys.length, 6);
});
