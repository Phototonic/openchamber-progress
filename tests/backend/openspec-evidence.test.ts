import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { digest, Store } from '../../shared/store.ts';
import { ProgressError, type Actor, type Capture, type Envelope, type ItemInput, type Source } from '../../shared/progress.ts';
import { findForbiddenKeys, jsonBytes, type ChangeIdentity, type ConfinedRoot, type EvidenceReply, type FacadeResult } from '../../shared/openspec.ts';
import { classifyTarget, createEvidenceLookup, EVIDENCE_LIMITS, normaliseTaskText, recordedTarget, type EvidenceLimits } from '../../service/openspec-evidence.ts';

// Synthetic names and roots only.
const ROOT = '/workspace/sample';
const alpha: Source = { id: 'source-alpha', configRoot: '/fixture/alpha/config', dataRoot: '/fixture/alpha/data', verified: true };
const beta: Source = { id: 'source-beta', configRoot: '/fixture/beta/config', dataRoot: '/fixture/beta/data', verified: false };
const path = (root: string, ...rest: string[]) => [root, 'openspec', 'changes', ...rest].join('/');
const tasksOf = (root: string, name: string) => path(root, name, 'tasks.md');
const active = (name: string): ChangeIdentity => ({ origin: { kind: 'worktree' }, name, archive: null });
const archived = (entry: string, name: string): ChangeIdentity => ({ origin: { kind: 'worktree' }, name, archive: entry });
const item = (id: string, title: string, status: ItemInput['status'] = 'pending'): ItemInput => ({ id, title, kind: 'task', status });
const src = (...rows: [text: string, line: number][]) => rows.map(([text, line]) => ({ file: 'tasks.md', line, text }));

/** A root that proves the lookup never touches the file system: every method counts. */
function spyRoot(canonicalPath: string) {
  const counts = { read: 0, list: 0, walk: 0, stillCurrent: 0, matches: 0 };
  const root = {
    token: 'sample-root-token-0001', facts: { canonicalPath, confinementBase: `${canonicalPath}/openspec` },
    matches() { counts.matches++; return true; }, async stillCurrent() { counts.stillCurrent++; return true; },
    async read() { counts.read++; return { state: 'missing' }; }, async list() { counts.list++; return { state: 'missing' }; }, async walk() { counts.walk++; return { files: [], skipped: [], complete: true }; },
  } as unknown as ConfinedRoot;
  return { root, counts };
}

function fixture(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'openspec-evidence-'));
  const store = new Store(join(dir, 'progress.sqlite'), { create: true });
  store.registerSource(alpha); store.registerSource(beta); store.bindReads(alpha.id, true);
  const storeId = store.search().storeId;
  const plans = new Map<string, { actor: Actor; capture?: Capture }>(); let oid = 0;
  t.after(() => { try { store.close(); } catch { /* already closed */ } rmSync(dir, { recursive: true, force: true }); });

  const actorFor = (plan: string, directory: string, source: Source): Actor => ({ sourceId: source.id, sessionId: `session-${plan}`, agent: 'build', directory, projectId: 'project-sample', parentId: null, ancestry: [], verifiedSource: source.verified });
  function report(plan: string, opts: { path?: string; directory?: string; items: ItemInput[]; source?: Source; title?: string }) {
    const actor = actorFor(plan, opts.directory ?? ROOT, opts.source ?? alpha);
    const capture: Capture | undefined = opts.path ? { state: 'captured', path: opts.path, canonicalPath: opts.path, text: 'plan', hash: digest('plan'), checkedAt: '2026-01-01T00:00:00.000Z' } : undefined;
    plans.set(`${actor.sourceId}/${plan}`, { actor, capture });
    store.apply({ op: 'start', plan, oid: `o${++oid}`, rev: 0, title: opts.title ?? plan, items: opts.items, ...(opts.path ? { source: opts.path } : {}) }, actor, capture);
    return actor;
  }
  const act = (plan: string, request: Record<string, unknown>, source = alpha, child?: Actor) => {
    const known = plans.get(`${source.id}/${plan}`)!;
    return store.apply({ plan, oid: `o${++oid}`, rev: store.get(source.id, plan)!.revision, ...request } as never, known.actor, known.capture, child);
  };
  const finish = (plan: string) => act(plan, { op: 'finish', outcome: 'finished' });

  const binding = { sourceId: alpha.id, verified: true };
  const lookupWith = (limits: Partial<EvidenceLimits> = {}) => createEvidenceLookup({ store: () => store, limits });
  async function ask(over: { root?: string; worktreeDirectory?: string; identity?: ChangeIdentity; tasks?: ReturnType<typeof src>; tasksComplete?: boolean; activeNames?: string[]; archivedNames?: string[]; limits?: Partial<EvidenceLimits>; binding?: Envelope['sourceBinding']; storeId?: string } = {}) {
    const spy = spyRoot(over.root ?? ROOT);
    const identity = over.identity ?? active('add-export');
    const result = await lookupWith(over.limits).lookup({
      root: spy.root, worktreeDirectory: over.worktreeDirectory, identity, storeId: over.storeId ?? storeId, binding: over.binding ?? binding, tasks: over.tasks ?? [], tasksComplete: over.tasksComplete ?? true,
      activeNames: over.activeNames ?? (identity.archive === null ? [identity.name] : []), archivedNames: over.archivedNames ?? (identity.archive === null ? [] : [identity.archive]),
    });
    assert.deepEqual(spy.counts, { read: 0, list: 0, walk: 0, stillCurrent: 0, matches: 0 }, 'the lookup never touches the root');
    return result;
  }
  const reply = (result: FacadeResult<EvidenceReply>) => { assert.equal(result.ok, true, JSON.stringify(result)); return (result as { reply: EvidenceReply }).reply; };
  const ids = (r: EvidenceReply) => r.plans.map(p => p.plan.plan).sort();
  const tables = () => Object.fromEntries((store.db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as { name: string }[]).map(({ name }) => [name, Number(store.db.prepare(`SELECT count(*) AS n FROM "${name}"`).get()!.n)]));
  return { dir, store, storeId, binding, report, act, finish, ask, reply, ids, tables, plans };
}

// ---------------------------------------------------------------------------------------------
// Pure rules
// ---------------------------------------------------------------------------------------------

test('recorded paths are compared as text: separators, dot segments, the folder itself, siblings and the archive', () => {
  assert.deepEqual(recordedTarget(tasksOf(ROOT, 'add-export'), ROOT), { kind: 'active', name: 'add-export' });
  assert.deepEqual(recordedTarget(path(ROOT, 'add-export', 'specs', 'a', 'spec.md'), ROOT), { kind: 'active', name: 'add-export' });
  assert.deepEqual(recordedTarget(path(ROOT, 'archive', '2026-01-02-add-export', 'tasks.md'), ROOT), { kind: 'archive', entry: '2026-01-02-add-export' });
  assert.equal(recordedTarget(path(ROOT, 'add-export'), ROOT), null, 'the folder itself is not a file inside it');
  assert.equal(recordedTarget(path(ROOT, 'archive', 'tasks.md'), ROOT), null, 'a file directly in the archive names no entry');
  assert.equal(recordedTarget(path(ROOT, 'archive', '2026-01-02-add-export'), ROOT), null);
  assert.equal(recordedTarget(path(ROOT, 'add-export', '..', 'other', 'tasks.md'), ROOT), null);
  assert.equal(recordedTarget(`${path(ROOT, 'add-export')}/./tasks.md`, ROOT), null);
  assert.equal(recordedTarget(`${path(ROOT, 'add-export')}//tasks.md`, ROOT), null);
  assert.equal(recordedTarget(tasksOf('/workspace/sample-two', 'add-export'), ROOT), null, 'a longer sibling root is not inside');
  assert.equal(recordedTarget(tasksOf(`${ROOT}/nested`, 'add-export'), ROOT), null, 'a nested root is not this root');
  assert.equal(recordedTarget(`${ROOT}/docs/openspec/changes/add-export/tasks.md`, ROOT), null);
  assert.equal(recordedTarget('openspec/changes/add-export/tasks.md', ROOT), null, 'relative text names nothing');
  assert.equal(recordedTarget(`${tasksOf(ROOT, 'add-export')}\0`, ROOT), null);
  // Windows spelling: separators and the drive letter are spelled alike, directory case is never folded.
  assert.deepEqual(recordedTarget('c:\\Work\\sample\\openspec\\changes\\add-export\\tasks.md', 'C:/Work/sample'), { kind: 'active', name: 'add-export' });
  assert.equal(recordedTarget('C:\\work\\sample\\openspec\\changes\\add-export\\tasks.md', 'C:\\Work\\sample'), null);
  assert.equal(recordedTarget('C:\\Work\\sample\\openspec\\changes\\add-export\\tasks.md', ROOT), null, 'a Windows path is not inside a POSIX root');
  assert.equal(recordedTarget('\\\\host\\share\\sample\\openspec\\changes\\add-export\\tasks.md', '\\\\host\\share\\sample')?.kind, 'active');
  // On a POSIX root a backslash is an ordinary name character.
  assert.deepEqual(recordedTarget(`${ROOT}/openspec/changes/odd\\name/tasks.md`, ROOT), { kind: 'active', name: 'odd\\name' });
});

test('classification: a recorded active path names an active change, follows one archive entry, and is ambiguous with twins', () => {
  const entry = '2026-01-02-add-export'; const other = '2026-02-03-add-export';
  const here = (name: string) => ({ kind: 'active', name }) as const;
  // Active name, no twin.
  assert.equal(classifyTarget(here('add-export'), active('add-export'), ['add-export'], []), 'linked');
  assert.equal(classifyTarget(here('add-export'), active('trim-notes'), ['add-export', 'trim-notes'], []), 'none');
  // Active name with an archive twin: ambiguous under both, and under neither unrelated change.
  assert.equal(classifyTarget(here('add-export'), active('add-export'), ['add-export'], [entry]), 'ambiguous');
  assert.equal(classifyTarget(here('add-export'), archived(entry, 'add-export'), ['add-export'], [entry]), 'ambiguous');
  assert.equal(classifyTarget(here('add-export'), active('trim-notes'), ['add-export', 'trim-notes'], [entry]), 'none');
  // Gone name: exactly one entry is followed; two are ambiguous; none is nothing.
  assert.equal(classifyTarget(here('add-export'), archived(entry, 'add-export'), [], [entry]), 'moved');
  assert.equal(classifyTarget(here('add-export'), active('trim-notes'), ['trim-notes'], [entry]), 'none');
  assert.equal(classifyTarget(here('add-export'), archived(entry, 'add-export'), [], [entry, other]), 'ambiguous');
  assert.equal(classifyTarget(here('add-export'), archived(other, 'add-export'), [], [entry, other]), 'ambiguous');
  assert.equal(classifyTarget(here('add-export'), active('trim-notes'), ['trim-notes'], [entry, other]), 'none');
  assert.equal(classifyTarget(here('add-export'), active('trim-notes'), ['trim-notes'], []), 'none');
  // A recorded archive path names that entry only.
  assert.equal(classifyTarget({ kind: 'archive', entry }, archived(entry, 'add-export'), [], [entry]), 'linked');
  assert.equal(classifyTarget({ kind: 'archive', entry }, archived(other, 'add-export'), [], [entry, other]), 'none');
  assert.equal(classifyTarget({ kind: 'archive', entry }, active('add-export'), ['add-export'], [entry]), 'none');
});

test('task text: normal form, case, white space and one leading outline number; empty never matches', () => {
  assert.equal(normaliseTaskText('  1.2  Trim\u00a0 NOTES '), 'trim notes');
  assert.equal(normaliseTaskText('3) Trim notes'), 'trim notes');
  assert.equal(normaliseTaskText('Ｔrim notes'), 'trim notes');
  assert.equal(normaliseTaskText('2fa setup'), '2fa setup');
  assert.equal(normaliseTaskText('1.2.3. Trim notes'), 'trim notes');
  assert.equal(normaliseTaskText('3 retries'), '3 retries', 'a bare count is not an outline number');
  assert.notEqual(normaliseTaskText('3 retries'), normaliseTaskText('5 retries'));
  assert.equal(normaliseTaskText('1.2'), '1.2');
  assert.equal(normaliseTaskText('   '), '');
  assert.equal(normaliseTaskText('4. '), '4.');
});

// ---------------------------------------------------------------------------------------------
// Linking plans to changes
// ---------------------------------------------------------------------------------------------

test('the same change name in two worktrees links each plan to its own worktree only', async t => {
  const f = fixture(t);
  const sibling = '/workspace/sample-two'; const nested = `${ROOT}/worktrees/sample-three`;
  f.report('P-one', { path: tasksOf(ROOT, 'add-export'), items: [item('a', 'Trim notes', 'done')] });
  f.report('P-two', { path: tasksOf(sibling, 'add-export'), directory: sibling, items: [item('a', 'Trim notes', 'done')] });
  f.report('P-three', { path: tasksOf(nested, 'add-export'), directory: nested, items: [item('a', 'Trim notes', 'done')] });
  assert.deepEqual(f.ids(f.reply(await f.ask({ root: ROOT }))), ['P-one']);
  assert.deepEqual(f.ids(f.reply(await f.ask({ root: sibling }))), ['P-two']);
  assert.deepEqual(f.ids(f.reply(await f.ask({ root: nested }))), ['P-three']);
  // Another change in the first worktree sees none of them.
  const none = f.reply(await f.ask({ root: ROOT, identity: active('trim-notes') }));
  assert.deepEqual([none.plans, none.unattached], [[], []]);
});

test('a plan links by its recorded document only: not by name, title, session or directory', async t => {
  const f = fixture(t);
  f.report('P-named', { path: tasksOf(ROOT, 'add-export'), title: 'Something else', items: [item('a', 'Trim notes')] });
  f.report('P-titled', { path: `${ROOT}/docs/plan.md`, title: 'add-export', items: [item('a', 'Trim notes')] });
  f.report('P-no-document', { title: 'add-export', items: [item('a', 'Trim notes')] });
  f.report('P-folder', { path: path(ROOT, 'add-export'), items: [item('a', 'Trim notes')] });
  const r = f.reply(await f.ask());
  assert.deepEqual(f.ids(r), ['P-named']);
  assert.deepEqual(r.unattached, []);
});

test('a recorded path is only compared: nothing is opened, resolved or read, textually inside or not', async t => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'openspec-evidence-root-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const outside = join(root, 'outside.md'); writeFileSync(outside, 'outside');
  mkdirSync(join(root, 'openspec', 'changes', 'add-export'), { recursive: true });
  writeFileSync(join(root, 'openspec', 'changes', 'add-export', 'tasks.md'), '- [ ] 1.1 Trim notes\n');
  symlinkSync(outside, join(root, 'openspec', 'changes', 'add-export', 'linked.md'));
  symlinkSync(join(root, 'openspec', 'changes', 'add-export'), join(root, 'shortcut'));
  const f = fixture(t);
  f.report('P-inside-link', { path: path(root, 'add-export', 'linked.md'), directory: root, items: [item('a', 'Trim notes')] });
  f.report('P-gone-file', { path: path(root, 'add-export', 'gone.md'), directory: root, items: [item('a', 'Trim notes')] });
  f.report('P-via-shortcut', { path: join(root, 'shortcut', 'tasks.md'), directory: root, items: [item('a', 'Trim notes')] });
  f.report('P-real', { path: path(root, 'add-export', 'tasks.md'), directory: root, items: [item('a', 'Trim notes', 'done'), item('b', 'Add export'), item('c', 'Write guide')] });
  f.act('P-real', { op: 'change', changes: [{ id: 'b', status: 'working' }, { id: 'c', status: 'blocked', blocker: { reason: 'Choose a format' } }] });

  // Spy on every file-system entry point (named imports included) while the lookup runs.
  const seen: string[] = []; const restore: (() => void)[] = [];
  for (const host of [fs, fs.promises] as unknown as Record<string, unknown>[]) {
    for (const name of Object.getOwnPropertyNames(host)) {
      const descriptor = Object.getOwnPropertyDescriptor(host, name);
      if (!descriptor || typeof descriptor.value !== 'function' || !descriptor.writable) continue;
      const original = descriptor.value as (...args: unknown[]) => unknown;
      host[name] = function spied(this: unknown, ...args: unknown[]) { seen.push(`${name}:${args.map(a => String(a)).join(',')}`); return original.apply(this, args); };
      restore.push(() => { host[name] = original; });
    }
  }
  syncBuiltinESMExports();
  let result: FacadeResult<EvidenceReply>;
  try { readFileSync(new URL(import.meta.url)); result = await f.ask({ root, tasks: src(['1.1 Trim notes', 3], ['1.2 Add export', 4], ['1.3 Write guide', 5]) }); }
  finally { for (const undo of restore) undo(); syncBuiltinESMExports(); }
  const r = f.reply(result);
  assert.equal(seen.some(call => call.startsWith('readFileSync:')), true, 'the spy sees calls through named imports');
  assert.deepEqual(seen.filter(call => call.includes(root)), [], 'no file-system call named the root or a recorded path');
  // Textually inside links (even through a link or to a missing file); textually outside does not (even if it resolves inside).
  assert.deepEqual(f.ids(r), ['P-gone-file', 'P-inside-link', 'P-real']);
  // The done, working and blocked paths (history walk and timing) ran inside the spied window.
  assert.deepEqual(r.matched.filter(m => m.plan.plan === 'P-real').map(m => [m.task.line, m.status, m.since !== null, m.blocker?.reason ?? null]), [[3, 'done', true, null], [4, 'working', true, null], [5, 'blocked', true, 'Choose a format']]);
  // The module itself has no way to reach the file system.
  const source = readFileSync(new URL('../../service/openspec-evidence.ts', import.meta.url), 'utf8');
  assert.equal(/from ['"](?:node:)?(?:fs|fs\/promises|path|os)['"]/.test(source), false);
  assert.equal(/\b(?:realpath|lstat|readFile|statSync|existsSync|openSync|readdir|createReadStream)\w*\(/.test(source), false);
});

test('a task inserted before a checked task keeps each task\'s history by text and gives the new task none', async t => {
  const f = fixture(t);
  f.report('P-one', { path: tasksOf(ROOT, 'add-export'), items: [item('1', 'Trim notes', 'done'), item('2', 'Add export', 'pending')] });
  f.act('P-one', { op: 'change', changes: [{ id: '2', status: 'working' }] });
  const before = f.reply(await f.ask({ tasks: src(['1.1 Trim notes', 3], ['1.2 Add export', 4]) }));
  assert.deepEqual(before.matched.map(m => [m.task.line, m.status]), [[3, 'done'], [4, 'working']]);
  // A task is inserted first: every upstream number and line shifts.
  const after = f.reply(await f.ask({ tasks: src(['1.1 Write the guide', 3], ['1.2 Trim notes', 4], ['1.3 Add export', 5]) }));
  assert.deepEqual(after.matched.map(m => [m.task.line, m.status]), [[4, 'done'], [5, 'working']]);
  assert.equal(after.matched.some(m => m.task.line === 3), false, 'the inserted task shows none');
  // Each match carries the source text of the task it matched, so a reader holding another reading can check it is the same task.
  assert.deepEqual(after.matched.map(m => [m.task.line, m.task.text]), [[4, '1.2 Trim notes'], [5, '1.3 Add export']]);
  assert.deepEqual(after.unmatched, []);
});

test('an identifier equal to a position attaches nothing; edited, repeated and empty text attaches nothing', async t => {
  const f = fixture(t);
  f.report('P-one', { path: tasksOf(ROOT, 'add-export'), items: [
    item('4', 'Polish release notes', 'done'),       // identifier equals the upstream number of a different task
    item('edited', 'Trim the notes', 'done'),        // the source text was edited
    item('rep-1', 'Add export', 'done'), item('rep-2', 'add  EXPORT', 'working'), // repeated on the reported side
    item('shared', 'Write tests', 'done'),           // repeated on the source side
    { id: 'group', title: 'Trim notes', kind: 'group' },
  ] });
  const r = f.reply(await f.ask({ tasks: [
    { file: 'tasks.md', line: 3, text: '1.1 Trim notes' }, { file: 'tasks.md', line: 4, text: '1.2 Something else' },
    { file: 'tasks.md', line: 5, text: '1.3 Add export' }, { file: 'tasks.md', line: 6, text: '1.4 Write tests' }, { file: 'tasks.md', line: 7, text: '1.5 Write tests' },
    { file: 'tasks.md', line: 8, text: '' },
  ] }));
  assert.deepEqual(r.matched, []);
  assert.deepEqual(r.unmatched.map(u => u.title).sort(), ['Polish release notes', 'Trim the notes', 'Write tests', 'add  EXPORT', 'Add export'].sort());
  assert.equal(r.unmatched.some(u => u.title === 'Trim notes'), false, 'a group is not a reported task');
});

test('reported facts: status, reporter, assignee, blocker and times come from existing reads, marked by plan', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 2, 1, 0, 0) });
  const f = fixture(t);
  const at = (minute: number) => new Date(Date.UTC(2026, 2, 1, 0, minute)).toISOString();
  const child: Actor = { sourceId: alpha.id, sessionId: 'session-child', agent: 'general', directory: ROOT, projectId: 'project-sample', parentId: 'session-P-one', ancestry: ['session-P-one'], verifiedSource: true };
  f.report('P-one', { path: tasksOf(ROOT, 'add-export'), items: [item('a', 'Trim notes'), item('b', 'Add export'), item('c', 'Write guide'), item('d', 'Ship it')] });
  t.mock.timers.setTime(Date.UTC(2026, 2, 1, 0, 1)); f.act('P-one', { op: 'change', changes: [{ id: 'a', status: 'done' }, { id: 'b', status: 'working' }] });
  t.mock.timers.setTime(Date.UTC(2026, 2, 1, 0, 2)); f.act('P-one', { op: 'change', changes: [{ id: 'c', status: 'blocked', blocker: { category: 'decision', reason: 'Choose a format' } }] });
  t.mock.timers.setTime(Date.UTC(2026, 2, 1, 0, 3)); f.act('P-one', { op: 'link', child: child.sessionId, assign: ['b'] }, alpha, child);
  const r = f.reply(await f.ask({ tasks: src(['1.1 Trim notes', 3], ['1.2 Add export', 4], ['1.3 Write guide', 5], ['1.4 Ship it', 6]) }));
  const by = (line: number) => r.matched.find(m => m.task.line === line)!;
  assert.deepEqual([by(3).status, by(3).reporter, by(3).since], ['done', 'session-P-one', { at: at(1), exact: true }]);
  assert.deepEqual([by(4).status, by(4).since, by(4).assignee], ['working', { at: at(1), exact: true }, 'session-child']);
  assert.deepEqual([by(5).status, by(5).since, by(5).blocker], ['blocked', { at: at(2), exact: true }, { reason: 'Choose a format', reportedAt: at(2) }]);
  assert.deepEqual([by(6).status, by(6).since, by(6).blocker, by(6).assignee], ['pending', null, null, null]);
  assert.deepEqual(r.plans.map(p => [p.plan, p.lifecycle, p.reportedAt, p.archived, p.movedWithArchive]), [[{ source: alpha.id, plan: 'P-one' }, 'active', at(3), false, false]]);
  assert.equal(r.completeness.complete, true);
  // A finished plan keeps its facts but states no blocker.
  for (const id of ['b', 'c', 'd']) f.act('P-one', { op: 'change', changes: [{ id, status: 'done' }] });
  f.finish('P-one');
  const closed = f.reply(await f.ask({ tasks: src(['1.3 Write guide', 5]) }));
  assert.deepEqual([closed.plans[0]!.lifecycle, closed.matched[0]!.blocker], ['finished', null]);
});

// ---------------------------------------------------------------------------------------------
// Archive, reopening, reuse, removed worktrees
// ---------------------------------------------------------------------------------------------

test('a change archived with unfinished work keeps its plan, marked as moved; a restored change finds it again by the original path', async t => {
  const f = fixture(t);
  const entry = '2026-03-04-add-export';
  f.report('P-one', { path: tasksOf(ROOT, 'add-export'), items: [item('a', 'Trim notes', 'done'), item('b', 'Add export', 'pending')] });
  const tasks = src(['1.1 Trim notes', 3], ['1.2 Add export', 4]);
  // Archived: no active change, exactly one entry.
  const moved = f.reply(await f.ask({ identity: archived(entry, 'add-export'), tasks, activeNames: [], archivedNames: [entry] }));
  assert.deepEqual(moved.plans.map(p => [p.plan.plan, p.movedWithArchive]), [['P-one', true]]);
  assert.deepEqual(moved.matched.map(m => [m.task.line, m.status]), [[3, 'done'], [4, 'pending']], 'the unfinished work is still shown');
  assert.deepEqual(moved.unmatched, []);
  // Not shown on another change meanwhile.
  assert.deepEqual(f.reply(await f.ask({ identity: active('trim-notes'), activeNames: ['trim-notes'], archivedNames: [entry] })).plans, []);
  // Moved back: the active change is found again; the archive entry gone, so nothing is followed.
  const restored = f.reply(await f.ask({ identity: active('add-export'), tasks, activeNames: ['add-export'], archivedNames: [] }));
  assert.deepEqual(restored.plans.map(p => [p.plan.plan, p.movedWithArchive]), [['P-one', false]]);
  // Two entries with the name: not followed to either.
  const twice = f.reply(await f.ask({ identity: archived(entry, 'add-export'), activeNames: [], archivedNames: [entry, '2026-04-05-add-export'] }));
  assert.deepEqual([twice.plans, twice.unattached.map(u => u.plan.plan)], [[], ['P-one']]);
});

test('a recorded archive path links to that entry only, even when an active change has the name', async t => {
  const f = fixture(t);
  const entry = '2026-03-04-add-export'; const other = '2026-05-06-add-export';
  f.report('P-old', { path: path(ROOT, 'archive', entry, 'tasks.md'), items: [item('a', 'Trim notes')] });
  const ask = (identity: ChangeIdentity, activeNames: string[]) => f.ask({ identity, activeNames, archivedNames: [entry, other] });
  assert.deepEqual(f.ids(f.reply(await ask(archived(entry, 'add-export'), ['add-export']))), ['P-old']);
  assert.deepEqual(f.ids(f.reply(await ask(archived(other, 'add-export'), ['add-export']))), []);
  assert.deepEqual(f.ids(f.reply(await ask(active('add-export'), ['add-export']))), []);
  assert.deepEqual(f.reply(await ask(active('add-export'), ['add-export'])).unattached, []);
});

test('a new change taking an archived change\'s name lists the plan under both as not attached', async t => {
  const f = fixture(t);
  const entry = '2026-03-04-add-export';
  f.report('P-one', { path: tasksOf(ROOT, 'add-export'), items: [item('a', 'Trim notes')] });
  for (const identity of [active('add-export'), archived(entry, 'add-export')]) {
    const r = f.reply(await f.ask({ identity, activeNames: ['add-export'], archivedNames: [entry], tasks: src(['1.1 Trim notes', 3]) }));
    assert.deepEqual([r.plans, r.matched, r.unmatched], [[], [], []]);
    assert.deepEqual(r.unattached, [{ plan: { source: alpha.id, plan: 'P-one' }, title: 'P-one', reason: 'recorded-path-ambiguous' }]);
  }
});

test('a finished plan that is reopened keeps its link, on the same change and no other', async t => {
  const f = fixture(t);
  f.report('P-one', { path: tasksOf(ROOT, 'add-export'), items: [item('a', 'Trim notes', 'done')] });
  const tasks = src(['1.1 Trim notes', 3]);
  const lifecycle = async (name = 'add-export') => f.reply(await f.ask({ identity: active(name), tasks, activeNames: [name] })).plans.map(p => p.lifecycle);
  assert.deepEqual(await lifecycle(), ['active']);
  f.finish('P-one');
  assert.deepEqual(await lifecycle(), ['finished']);
  f.act('P-one', { op: 'revise', title: 'Continued', reopen: true });
  assert.deepEqual(await lifecycle(), ['active']);
  assert.deepEqual(await lifecycle('trim-notes'), []);
  const r = f.reply(await f.ask({ tasks }));
  assert.deepEqual([r.plans[0]!.plan, r.plans[0]!.title, r.matched.length], [{ source: alpha.id, plan: 'P-one' }, 'Continued', 1]);
});

test('a plan reported from a removed worktree links to nothing and claims nothing', async t => {
  const f = fixture(t);
  const gone = '/workspace/removed-worktree';
  f.report('P-gone', { path: tasksOf(gone, 'add-export'), directory: gone, items: [item('a', 'Trim notes', 'done')] });
  const r = f.reply(await f.ask({ tasks: src(['1.1 Trim notes', 3]) }));
  assert.deepEqual([r.available, r.plans, r.matched, r.unmatched, r.unattached], [true, [], [], [], []]);
  assert.deepEqual(r.completeness, { complete: true, reasons: [] });
});

test('only the verified source is read; a cleanup-archived plan is still found and says so', async t => {
  const f = fixture(t);
  f.report('P-alpha', { path: tasksOf(ROOT, 'add-export'), items: [item('a', 'Trim notes', 'done')] });
  f.report('P-beta', { path: tasksOf(ROOT, 'add-export'), items: [item('a', 'Trim notes', 'done')], source: beta });
  f.report('P-shelved', { path: tasksOf(ROOT, 'add-export'), items: [item('a', 'Trim notes', 'done')] });
  f.finish('P-shelved');
  f.store.cleanup('archive', { storeId: f.storeId, source: alpha.id, plan: 'P-shelved', rev: f.store.get(alpha.id, 'P-shelved')!.revision, cleanupRev: 0, oid: 'shelve-1' });
  const r = f.reply(await f.ask());
  assert.deepEqual(r.plans.map(p => [p.plan.source, p.plan.plan, p.archived]).sort(), [[alpha.id, 'P-alpha', false], [alpha.id, 'P-shelved', true]]);
});

// ---------------------------------------------------------------------------------------------
// The two passes and the bounds
// ---------------------------------------------------------------------------------------------

for (const action of ['archive', 'restore'] as const) {
  test(`the candidate read keeps its page membership when another Store commits ${action}`, t => {
    const f = fixture(t);
    for (const id of ['P-a', 'P-b']) {
      f.report(id, { path: tasksOf(ROOT, 'add-export'), items: [item('a', 'Trim notes', 'done')] });
      f.finish(id);
      if (action === 'restore') f.store.cleanup('archive', { storeId: f.storeId, source: alpha.id, plan: id, rev: 2, cleanupRev: 0, oid: 'initial-archive' });
    }
    // WAL lets the fixture commit mid-read. In production's rollback journal,
    // the reader's shared lock instead makes the writer wait to commit.
    f.store.db.exec('PRAGMA journal_mode=WAL');
    const writer = new Store(f.store.file);
    try {
      let mutated = false;
      const prepare = f.store.db.prepare.bind(f.store.db);
      t.mock.method(f.store.db, 'prepare', (sql: string) => {
        const statement = prepare(sql);
        if (sql.startsWith('SELECT plans.id, plans.revision,') && sql.includes("cs.state='archived'") === (action === 'restore')) {
          const all = statement.all.bind(statement);
          t.mock.method(statement, 'all', (...params: Parameters<typeof all>) => {
            const rows = all(...params);
            if (!mutated) {
              const receipt = writer.cleanup(action, { storeId: f.storeId, source: alpha.id, plan: 'P-a', rev: 2, cleanupRev: action === 'archive' ? 0 : 1, oid: 'interleaved-cleanup' });
              assert.equal(receipt.cleanup.state, action === 'archive' ? 'archived' : 'visible');
              mutated = true;
            }
            return rows;
          });
        }
        return statement;
      });
      const query = { storeId: f.storeId, binding: f.binding, directories: [ROOT] as const, pageSize: 1, firstPassPages: 0, secondPassPages: 2 };
      const result = f.store.openSpecCandidates(query);
      assert.ok(mutated, 'the writer committed inside the read');
      assert.deepEqual(result.candidates.map(p => [p.id, p.cleanup?.revision ?? 0]), [['P-a', action === 'archive' ? 0 : 1], ['P-b', action === 'archive' ? 0 : 1]]);
      assert.equal(result.limited || result.failed, false);
      assert.equal(f.store.openSpecCandidates(query).candidates.find(p => p.id === 'P-a')?.cleanup?.state, action === 'archive' ? 'archived' : 'visible');
    } finally { writer.close(); }
  });
}

test('the candidate read shares one local budget for both directory spellings and prioritizes neither over the other', t => {
  const f = fixture(t);
  const alias = '/workspace/symlink-to-sample';
  const doc = tasksOf(ROOT, 'add-export');
  f.report('P-a-elsewhere', { path: doc, directory: '/workspace/elsewhere', items: [] });
  f.report('P-b-alias', { path: doc, directory: alias, items: [] });
  f.report('P-c-canonical', { path: doc, items: [] });
  f.report('P-other-source', { path: doc, directory: alias, items: [], source: beta });
  const query = { storeId: f.storeId, binding: f.binding, directories: [ROOT, alias] as const, pageSize: 1, firstPassPages: 1, secondPassPages: 0 };
  const one = f.store.openSpecCandidates(query);
  assert.deepEqual(one.candidates.map(p => p.id), ['P-b-alias']);
  assert.equal(one.limited, true);
  const both = f.store.openSpecCandidates({ ...query, firstPassPages: 2, secondPassPages: 3 });
  assert.deepEqual(both.candidates.map(p => p.id), ['P-b-alias', 'P-c-canonical', 'P-a-elsewhere']);
  assert.equal(both.limited, false);
});

test('candidate paths require proof of the current binding without removing a retained capture', t => {
  const f = fixture(t);
  const previous = tasksOf(ROOT, 'add-export');
  const next = tasksOf(ROOT, 'trim-notes');
  f.report('P-one', { path: previous, items: [item('a', 'Trim notes')] });
  const known = f.plans.get(`${alpha.id}/P-one`)!;
  const original = known.capture!;
  const paths = () => f.store.openSpecCandidates({ storeId: f.storeId, binding: f.binding, directories: [ROOT], pageSize: 1, firstPassPages: 1, secondPassPages: 1 }).candidates.map(p => p.canonicalPath);
  assert.deepEqual(paths(), [previous]);
  known.capture = { state: 'denied', path: previous, checkedAt: original.checkedAt };
  f.act('P-one', { op: 'revise', title: 'Same binding' });
  assert.deepEqual(paths(), [previous]);
  known.capture = { state: 'oversized', path: next, canonicalPath: next, checkedAt: original.checkedAt };
  f.act('P-one', { op: 'bind', source: next });
  assert.deepEqual(paths(), []);
  known.capture = { state: 'denied', path: next, checkedAt: original.checkedAt };
  f.act('P-one', { op: 'bind', source: next });
  assert.deepEqual(paths(), []);
  const saved = f.store.document(alpha.id, 'P-one');
  assert.equal(saved.document.canonicalPath, previous);
  assert.equal(saved.text, original.text);
  known.capture = { ...original, path: next, canonicalPath: next };
  f.act('P-one', { op: 'bind', source: next });
  assert.deepEqual(paths(), [next]);
});

test('a plan reported from another directory is found by the second pass only', async t => {
  const f = fixture(t);
  f.report('P-here', { path: tasksOf(ROOT, 'add-export'), items: [item('a', 'Trim notes')] });
  f.report('P-elsewhere', { path: tasksOf(ROOT, 'add-export'), directory: '/workspace/elsewhere', items: [item('a', 'Add export')] });
  const first = f.reply(await f.ask({ limits: { secondPassPages: 0 } }));
  assert.deepEqual(f.ids(first), ['P-here']);
  assert.deepEqual(first.completeness, { complete: false, reasons: ['bound-reached'] });
  const both = f.reply(await f.ask());
  assert.deepEqual(f.ids(both), ['P-elsewhere', 'P-here']);
  assert.deepEqual(both.completeness, { complete: true, reasons: [] });
});

test('a reached bound marks the result incomplete; a first-pass bound alone does not when the second pass reaches the end', async t => {
  const f = fixture(t);
  for (let n = 0; n < 5; n++) f.report(`P-filler-${n}`, { path: `${ROOT}/docs/plan-${n}.md`, directory: '/workspace/elsewhere', items: [item('a', 'Unrelated')] });
  f.report('P-zlast', { path: tasksOf(ROOT, 'add-export'), directory: '/workspace/elsewhere', items: [item('a', 'Trim notes', 'done')] });
  const tasks = src(['1.1 Trim notes', 3]);
  const cut = f.reply(await f.ask({ tasks, limits: { pageSize: 2, secondPassPages: 2 } }));
  assert.deepEqual([f.ids(cut), cut.completeness.complete, cut.completeness.reasons], [[], false, ['bound-reached']]);
  const wide = f.reply(await f.ask({ tasks, limits: { pageSize: 2, secondPassPages: 5 } }));
  assert.deepEqual([f.ids(wide), wide.completeness.complete], [['P-zlast'], true]);
  // Plans in the root's own directory beyond the first pass's pages are still found by the second pass.
  for (let n = 0; n < 5; n++) f.report(`P-own-${n}`, { path: tasksOf(ROOT, 'add-export'), items: [item('a', 'Trim notes')] });
  const own = f.reply(await f.ask({ tasks, limits: { pageSize: 2, firstPassPages: 1, secondPassPages: 10 } }));
  assert.deepEqual([own.plans.length, own.completeness.complete], [6, true]);
  // More linked plans than may be read: listed up to the bound, marked.
  const capped = f.reply(await f.ask({ tasks, limits: { linkedPlans: 3 } }));
  assert.deepEqual([capped.plans.length, capped.completeness.reasons], [3, ['bound-reached']]);
  assert.equal(EVIDENCE_LIMITS.pageSize <= 50, true);
});

test('what does not fit the reply budget is counted and marked, never refused', async t => {
  const f = fixture(t);
  f.report('P-one', { path: tasksOf(ROOT, 'add-export'), items: Array.from({ length: 30 }, (_, n) => item(`i${n}`, `Reported task number ${n}`)) });
  const full = f.reply(await f.ask());
  assert.deepEqual([full.plans.length, full.unmatched.length, full.completeness.complete], [1, 30, true]);
  const small = f.reply(await f.ask({ limits: { replyBytes: 1500 } }));
  assert.deepEqual([small.plans.length, small.unmatched.length < 30, small.completeness], [1, true, { complete: false, reasons: ['budget-reached'] }]);
  assert.equal(JSON.stringify(small).length <= 1500, true);
});

// ---------------------------------------------------------------------------------------------
// Refusals, an unavailable Store, read-only
// ---------------------------------------------------------------------------------------------

test('binding and unverified-source refusals are refusals, not replies', async t => {
  const f = fixture(t);
  f.report('P-one', { path: tasksOf(ROOT, 'add-export'), items: [item('a', 'Trim notes')] });
  assert.deepEqual(await f.ask({ binding: { sourceId: 'source-other', verified: true } }), { ok: false, code: 'binding' });
  assert.deepEqual(await f.ask({ binding: { sourceId: alpha.id, verified: false } }), { ok: false, code: 'binding' });
  assert.deepEqual(await f.ask({ binding: { sourceId: null, verified: false } }), { ok: false, code: 'binding' });
  assert.deepEqual(await f.ask({ storeId: 'store-other' }), { ok: false, code: 'binding' });
  // The store's own binding is unverified: a matching request still gets no evidence.
  f.store.bindReads(alpha.id, false);
  assert.deepEqual(await f.ask({ binding: { sourceId: alpha.id, verified: false } }), { ok: false, code: 'source-unverified' });
  // A source whose record is not verified binds unverified even when asked to verify.
  f.store.bindReads(beta.id, true);
  assert.deepEqual(await f.ask({ binding: { sourceId: beta.id, verified: false } }), { ok: false, code: 'source-unverified' });
});

test('an unavailable Store answers a reply that says so; a failure part-way keeps what was found', async t => {
  const f = fixture(t);
  f.report('P-one', { path: tasksOf(ROOT, 'add-export'), items: [item('a', 'Trim notes')] });
  const expected = { available: false, reason: 'store-unavailable', plans: [], matched: [], unmatched: [], unattached: [], completeness: { complete: false, reasons: ['store-unavailable'] } };
  const call = (store: () => Store | null | Promise<Store | null>) => createEvidenceLookup({ store }).lookup({ root: spyRoot(ROOT).root, identity: active('add-export'), storeId: f.storeId, binding: f.binding, tasks: [], tasksComplete: true, activeNames: ['add-export'], archivedNames: [] });
  assert.deepEqual(await call(() => null), { ok: true, reply: expected });
  assert.deepEqual(await call(() => { throw new Error('closed'); }), { ok: true, reply: expected });
  assert.deepEqual(await call(async () => { throw new Error('closed'); }), { ok: true, reply: expected });
  // A failing second pass: the first pass's plan stays, the result is marked.
  const prepare = f.store.db.prepare.bind(f.store.db);
  t.mock.method(f.store.db, 'prepare', (sql: string) => {
    if (sql.startsWith('SELECT plans.id, plans.revision,') && !sql.includes('FROM sessions s')) throw new Error('busy');
    return prepare(sql);
  });
  const partial = f.reply(await f.ask());
  assert.deepEqual([f.ids(partial), partial.available, partial.completeness], [['P-one'], true, { complete: false, reasons: ['store-unavailable'] }]);
  t.mock.restoreAll();
  // A closed Store.
  f.store.close();
  assert.deepEqual(await f.ask(), { ok: true, reply: expected });
});

test('the lookup writes nothing: every table keeps its row count, and the reply names no path', async t => {
  const f = fixture(t);
  f.report('P-one', { path: tasksOf(ROOT, 'add-export'), items: [item('a', 'Trim notes', 'done'), item('b', 'Add export', 'working')] });
  f.report('P-two', { path: tasksOf(ROOT, 'add-export'), directory: '/workspace/elsewhere', items: [item('a', 'Trim notes', 'blocked')] });
  const before = f.tables(); const file = readFileSync(f.store.file);
  const entry = '2026-03-04-add-export';
  const results: FacadeResult<EvidenceReply>[] = [];
  for (let n = 0; n < 3; n++) {
    results.push(await f.ask({ tasks: src(['1.1 Trim notes', 3], ['1.2 Add export', 4]) }));
    results.push(await f.ask({ identity: archived(entry, 'add-export'), activeNames: [], archivedNames: [entry] }));
  }
  assert.ok(Object.keys(before).length >= 8);
  assert.deepEqual(f.tables(), before);
  f.store.db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  for (const result of results) {
    const reply = f.reply(result);
    assert.deepEqual(findForbiddenKeys(reply), []);
    assert.equal(JSON.stringify(reply).includes('/workspace'), false);
  }
  assert.equal(readFileSync(f.store.file).equals(file), true, 'the database file is byte-identical');
});

// ---------------------------------------------------------------------------------------------
// Dating done tasks, failed reads, bounds
// ---------------------------------------------------------------------------------------------

const minute = (n: number) => new Date(Date.UTC(2026, 2, 1, 0, n)).toISOString();
const tick = (t: TestContext, n: number) => t.mock.timers.setTime(Date.UTC(2026, 2, 1, 0, n));

test('a done task is dated by one bounded walk: exact inside it, whether done at the start or in the middle of a long plan', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 2, 1, 0, 0) });
  const f = fixture(t);
  f.report('P-start', { path: tasksOf(ROOT, 'add-export'), items: [item('a', 'Trim notes', 'done'), item('b', 'Add export')] });
  f.report('P-middle', { path: tasksOf(ROOT, 'add-export'), items: [item('a', 'Trim notes'), item('b', 'Add export')] });
  tick(t, 1); f.act('P-middle', { op: 'change', changes: [{ id: 'a', status: 'working' }] });
  tick(t, 2); f.act('P-middle', { op: 'change', changes: [{ id: 'a', status: 'done' }] });
  // 57 later changes to the other task only: the history rows of the old per-task read would be empty here.
  for (let n = 3; n < 60; n++) { tick(t, n); f.act('P-start', { op: 'change', changes: [{ id: 'b', status: n % 2 ? 'working' : 'pending' }] }); f.act('P-middle', { op: 'change', changes: [{ id: 'b', status: n % 2 ? 'working' : 'pending' }] }); }
  const r = f.reply(await f.ask({ tasks: src(['1.1 Trim notes', 3]) }));
  const of = (plan: string) => r.matched.find(m => m.plan.plan === plan)!;
  assert.deepEqual(of('P-start').since, { at: minute(0), exact: true });
  assert.deepEqual(of('P-middle').since, { at: minute(2), exact: true });
  assert.deepEqual(r.completeness, { complete: true, reasons: [] });
});

test('a done task beyond the walk bound is a marked lower bound, never an exact time and never silently missing', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 2, 1, 0, 0) });
  const f = fixture(t);
  f.report('P-long', { path: tasksOf(ROOT, 'add-export'), items: [item('a', 'Trim notes', 'done'), item('b', 'Add export')] });
  for (let n = 1; n <= 135; n++) { tick(t, n); f.act('P-long', { op: 'change', changes: [{ id: 'b', status: n % 2 ? 'working' : 'pending' }] }); }
  const r = f.reply(await f.ask({ tasks: src(['1.1 Trim notes', 3]) }));
  // 136 revisions, 128 snapshots walked: the oldest walked is revision 9, reported at minute 8.
  assert.deepEqual(r.matched.map(m => [m.status, m.since]), [['done', { at: minute(8), exact: false }]]);
  assert.deepEqual(r.completeness, { complete: false, reasons: ['bound-reached'] }, 'the reply says the walk was cut short');
});

test('an unreadable older snapshot ends the walk: a lower bound, and the reply says a read failed', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 2, 1, 0, 0) });
  const f = fixture(t);
  f.report('P-damaged', { path: tasksOf(ROOT, 'add-export'), items: [item('a', 'Trim notes', 'done'), item('b', 'Add export')] });
  for (let n = 1; n <= 7; n++) { tick(t, n); f.act('P-damaged', { op: 'change', changes: [{ id: 'b', status: n % 2 ? 'working' : 'pending' }] }); }
  const tasks = src(['1.1 Trim notes', 3]);
  assert.equal(f.reply(await f.ask({ tasks })).completeness.complete, true);
  f.store.db.prepare('UPDATE revisions SET snapshot=? WHERE source=? AND plan=? AND revision=?').run('{"damaged":true}', alpha.id, 'P-damaged', 4);
  const r = f.reply(await f.ask({ tasks }));
  // Revisions 8 down to 5 were read; revision 4 was not, so the oldest read is revision 5 (minute 4).
  assert.deepEqual(r.matched.map(m => m.since), [{ at: minute(4), exact: false }]);
  assert.deepEqual(r.completeness, { complete: false, reasons: ['store-unavailable'] });
});

test('task ids that are names on the object prototype are ordinary ids, in every lookup', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 2, 1, 0, 0) });
  const f = fixture(t);
  // The Store's id pattern starts with a letter or digit, so `__proto__` itself cannot be an id; these can.
  const ids = ['constructor', 'toString', 'valueOf'];
  const rows = (status: ItemInput['status']) => ids.map((id, n) => item(id, `Task ${n}`, status));
  f.report('P-live', { path: tasksOf(ROOT, 'add-export'), items: rows('pending') });
  f.report('P-closed', { path: tasksOf(ROOT, 'add-export'), items: rows('pending') });
  tick(t, 1);
  f.act('P-live', { op: 'change', changes: [{ id: 'constructor', status: 'working' }, { id: 'toString', status: 'blocked', blocker: { reason: 'Waiting' } }, { id: 'valueOf', status: 'done' }] });
  f.act('P-closed', { op: 'change', changes: [{ id: 'constructor', status: 'working' }, { id: 'toString', status: 'blocked' }, { id: 'valueOf', status: 'done' }] });
  tick(t, 2); f.act('P-closed', { op: 'finish', outcome: 'cancelled' });
  const r = f.reply(await f.ask({ tasks: src(['1.1 Task 0', 3], ['1.2 Task 1', 4], ['1.3 Task 2', 5]) }));
  const of = (plan: string, line: number) => r.matched.find(m => m.plan.plan === plan && m.task.line === line)!;
  // Never an inherited function: a time is an own entry or null, and its `at` is text.
  for (const m of r.matched) assert.equal(m.since === null || typeof m.since.at === 'string', true, JSON.stringify(m));
  assert.deepEqual([of('P-live', 3).status, of('P-live', 3).since], ['working', { at: minute(1), exact: true }]);
  assert.deepEqual([of('P-live', 4).status, of('P-live', 4).since, of('P-live', 4).blocker?.reason], ['blocked', { at: minute(1), exact: true }, 'Waiting']);
  assert.equal(of('P-live', 5).since?.at, minute(1));
  assert.deepEqual([of('P-closed', 3).since, of('P-closed', 4).since], [null, null], 'a closed plan states no running time');
});

test('a done task whose detail the digest dropped is a lower bound at the plan\'s last report', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 2, 1, 0, 0) });
  const f = fixture(t);
  f.report('P-wide', { path: tasksOf(ROOT, 'add-export'), items: [item('a', 'Trim notes', 'done'), item('b', 'Add export')] });
  tick(t, 1); f.act('P-wide', { op: 'change', changes: [{ id: 'b', status: 'working' }] });
  const original = f.store.changeDigest.bind(f.store);
  t.mock.method(f.store, 'changeDigest', ((request: Parameters<Store['changeDigest']>[0]) => { const digest = original(request); return { ...digest, tasks: [], details: { ...digest.details, omittedTasks: true } }; }) as Store['changeDigest']);
  const r = f.reply(await f.ask({ tasks: src(['1.1 Trim notes', 3]) }));
  assert.deepEqual(r.matched.map(m => m.since), [{ at: minute(1), exact: false }]);
});

test('a done-time read that fails is reported: conflict as conflict, any other failure as unavailable', async t => {
  const f = fixture(t);
  f.report('P-one', { path: tasksOf(ROOT, 'add-export'), items: [item('a', 'Trim notes', 'done')] });
  const tasks = src(['1.1 Trim notes', 3]);
  const digest = t.mock.method(f.store, 'changeDigest', (() => { throw new ProgressError('conflict'); }) as Store['changeDigest']);
  const lost = f.reply(await f.ask({ tasks }));
  assert.deepEqual([lost.plans, lost.matched, lost.completeness], [[], [], { complete: false, reasons: ['conflict'] }]);
  digest.mock.mockImplementation((() => { throw new Error('closed'); }) as Store['changeDigest']);
  const failed = f.reply(await f.ask({ tasks }));
  assert.deepEqual([failed.matched.map(m => m.since), failed.completeness], [[null], { complete: false, reasons: ['store-unavailable'] }]);
  digest.mock.mockImplementation((() => ({ validTarget: false, interval: {}, tasks: [], details: {} })) as unknown as Store['changeDigest']);
  assert.deepEqual(f.reply(await f.ask({ tasks })).completeness.reasons, ['store-unavailable']);
  digest.mock.restore();
  const healthy = f.reply(await f.ask({ tasks }));
  assert.deepEqual([healthy.completeness, healthy.matched.map(m => m.since !== null)], [{ complete: true, reasons: [] }, [true]]);
});

test('a plan that changes between the candidate and detail reads attaches nothing and says conflict', async t => {
  const f = fixture(t);
  f.report('P-one', { path: tasksOf(ROOT, 'add-export'), items: [item('a', 'Trim notes', 'done')] });
  const original = f.store.get.bind(f.store);
  t.mock.method(f.store, 'get', ((source: string, id: string) => { const plan = original(source, id); return plan && { ...plan, revision: plan.revision + 1 }; }) as Store['get']);
  const r = f.reply(await f.ask({ tasks: src(['1.1 Trim notes', 3]) }));
  assert.deepEqual([r.plans, r.matched, r.unmatched, r.completeness], [[], [], [], { complete: false, reasons: ['conflict'] }]);
  // A read that throws a conflict is a conflict too.
  t.mock.method(f.store, 'get', () => { throw new ProgressError('conflict'); });
  assert.deepEqual(f.reply(await f.ask({ tasks: src(['1.1 Trim notes', 3]) })).completeness.reasons, ['conflict']);
});

test('cleanup generation changes suppress linked and ambiguous associations even without task reads', async t => {
  const f = fixture(t);
  f.report('P-one', { path: tasksOf(ROOT, 'add-export'), items: [item('a', 'Trim notes', 'done')] });
  f.finish('P-one');
  const candidates = f.store.openSpecCandidates.bind(f.store);
  let actions = 0;
  t.mock.method(f.store, 'openSpecCandidates', (query: Parameters<Store['openSpecCandidates']>[0]) => {
    const result = candidates(query);
    f.store.cleanup(actions === 0 ? 'archive' : 'restore', { storeId: f.storeId, source: alpha.id, plan: 'P-one', rev: 2, cleanupRev: actions, oid: `cleanup-${actions++}` });
    return result;
  });
  const partial = f.reply(await f.ask({ tasksComplete: false, tasks: src(['Trim notes', 3]) }));
  assert.deepEqual([partial.plans, partial.matched, partial.unmatched, partial.completeness.reasons], [[], [], [], ['conflict']]);
  const ambiguous = f.reply(await f.ask({ archivedNames: ['2026-03-04-add-export'] }));
  assert.deepEqual([ambiguous.unattached, ambiguous.completeness.reasons], [[], ['conflict']]);
});

test('the detail read rejects a different cleanup generation even at the same plan revision', async t => {
  const f = fixture(t);
  f.report('P-one', { path: tasksOf(ROOT, 'add-export'), items: [item('a', 'Trim notes', 'working')] });
  const detail = f.store.detail.bind(f.store);
  const later = t.mock.method(f.store, 'detail', (...args: Parameters<Store['detail']>) => {
    const read = detail(...args);
    return { ...read, plan: { ...read.plan, cleanup: { state: 'visible' as const, revision: 2 } } };
  });
  const result = f.reply(await f.ask({ tasks: src(['Trim notes', 3]) }));
  assert.equal(later.mock.callCount(), 1);
  assert.deepEqual([result.plans, result.matched, result.unmatched, result.completeness.reasons], [[], [], [], ['conflict']]);
});

test('the lookup never labels a report mismatched when the source task set is partial', async t => {
  const f = fixture(t);
  f.report('P-one', { path: tasksOf(ROOT, 'add-export'), items: [item('a', 'Trim notes'), item('b', 'Not in this subset')] });
  const result = f.reply(await f.ask({ tasksComplete: false, tasks: src(['Trim notes', 3]) }));
  assert.deepEqual([f.ids(result), result.matched, result.unmatched], [['P-one'], [], []]);
});

test('the unattached list is bounded and marked', async t => {
  const f = fixture(t);
  const entry = '2026-03-04-add-export';
  for (const plan of ['P-a', 'P-b', 'P-c']) f.report(plan, { path: tasksOf(ROOT, 'add-export'), items: [item('a', 'Trim notes')] });
  const ask = (limits: Partial<EvidenceLimits>) => f.ask({ activeNames: ['add-export'], archivedNames: [entry], limits });
  const cut = f.reply(await ask({ unattachedPlans: 2 }));
  assert.deepEqual([cut.unattached.map(u => u.plan.plan), cut.completeness], [['P-a', 'P-b'], { complete: false, reasons: ['bound-reached'] }]);
  assert.deepEqual(f.reply(await ask({})).unattached.length, 3);
});

test('a change of a registered store links by that store\'s root, and not by a worktree root', async t => {
  const f = fixture(t);
  const storeRoot = '/workspace/shared-store';
  const identity: ChangeIdentity = { origin: { kind: 'store', storeId: 'shared-specs' }, name: 'add-export', archive: null };
  f.report('P-store', { path: tasksOf(storeRoot, 'add-export'), directory: ROOT, items: [item('a', 'Trim notes', 'done')] });
  f.report('P-tree', { path: tasksOf(ROOT, 'add-export'), items: [item('a', 'Trim notes', 'done')] });
  assert.deepEqual(f.ids(f.reply(await f.ask({ root: storeRoot, identity }))), ['P-store']);
  assert.deepEqual(f.ids(f.reply(await f.ask({ root: storeRoot, worktreeDirectory: ROOT, identity, limits: { secondPassPages: 0 } }))), [], 'the worktree spelling cannot prioritize a store candidate');
  assert.deepEqual(f.ids(f.reply(await f.ask({ root: ROOT, identity: active('add-export') }))), ['P-tree']);
  assert.deepEqual(f.ids(f.reply(await f.ask({ root: ROOT, identity }))), ['P-tree'], 'the root decides, as the facade names it');
});

test('when the budget drops a plan, the facts that name it are dropped too', async t => {
  const f = fixture(t);
  for (const plan of ['P-a', 'P-b']) f.report(plan, { path: tasksOf(ROOT, 'add-export'), items: [item('a', 'Trim notes', 'done'), item('z', 'Unmatched work')] });
  const tasks = src(['1.1 Trim notes', 3]);
  const full = f.reply(await f.ask({ tasks }));
  assert.deepEqual([full.plans.length, full.matched.length, full.unmatched.length], [2, 2, 2]);
  const shell = jsonBytes({ available: true, reason: null, plans: [], matched: [], unmatched: [], unattached: [], completeness: { complete: false, reasons: ['budget-reached'] } });
  const replyBytes = shell + jsonBytes(full.plans[0]) + 1;
  const cut = f.reply(await f.ask({ tasks, limits: { replyBytes } }));
  assert.equal(cut.plans.length, 1);
  const listed = new Set(cut.plans.map(p => p.plan.plan));
  assert.equal([...cut.matched, ...cut.unmatched].every(entry => listed.has(entry.plan.plan)), true);
  assert.deepEqual(cut.completeness.reasons, ['budget-reached']);
});

test('a working or blocked task whose timing walk is cut short or failed says so in the reply', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 2, 1, 0, 0) });
  const f = fixture(t);
  // Working since the first report, across 136 revisions: past the walk's 128-snapshot limit.
  f.report('P-long', { path: tasksOf(ROOT, 'add-export'), items: [item('a', 'Trim notes', 'working'), item('b', 'Add export')] });
  for (let n = 1; n <= 135; n++) { tick(t, n); f.act('P-long', { op: 'change', changes: [{ id: 'b', status: n % 2 ? 'working' : 'pending' }] }); }
  const long = f.reply(await f.ask({ tasks: src(['1.1 Trim notes', 3]) }));
  assert.deepEqual(long.matched.map(m => [m.status, m.since?.exact]), [['working', false]]);
  assert.deepEqual(long.completeness, { complete: false, reasons: ['bound-reached'] });

  // Working or blocked with a damaged older snapshot: no start claim, and the reply says a read failed.
  tick(t, 0);
  const g = fixture(t);
  g.report('P-damaged', { path: tasksOf(ROOT, 'add-export'), items: [item('a', 'Trim notes'), item('b', 'Add export'), item('c', 'Other work')] });
  tick(t, 1); g.act('P-damaged', { op: 'change', changes: [{ id: 'a', status: 'working' }, { id: 'b', status: 'blocked', blocker: { reason: 'Waiting' } }] });
  for (let n = 2; n <= 6; n++) { tick(t, n); g.act('P-damaged', { op: 'change', changes: [{ id: 'c', status: n % 2 ? 'working' : 'pending' }] }); }
  const tasks = src(['1.1 Trim notes', 3], ['1.2 Add export', 4]);
  const healthy = g.reply(await g.ask({ tasks }));
  const mine = healthy.matched.filter(m => m.plan.plan === 'P-damaged');
  assert.deepEqual(mine.map(m => [m.status, m.since]), [['working', { at: minute(1), exact: true }], ['blocked', { at: minute(1), exact: true }]]);
  g.store.db.prepare('UPDATE revisions SET snapshot=? WHERE source=? AND plan=? AND revision=?').run('{"damaged":true}', alpha.id, 'P-damaged', 4);
  const broken = g.reply(await g.ask({ tasks }));
  assert.deepEqual(broken.matched.filter(m => m.plan.plan === 'P-damaged').map(m => [m.status, m.since]), [['working', null], ['blocked', null]]);
  assert.equal(broken.completeness.reasons.includes('store-unavailable'), true);
});
