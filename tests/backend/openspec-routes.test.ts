import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import childProcess from 'node:child_process';
import fs from 'node:fs';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createProgressServer } from '../../service/server.ts';
import { SetupController } from '../../service/setup-controller.ts';
import { createConfinedReader } from '../../service/openspec-root.ts';
import { createFileRoute, isListCursor } from '../../service/openspec-files.ts';
import { PINS_DIR, applyCondition, copyRoot, setFixedTimes } from './openspec-fixture.ts';
import { mapApplyReply, mapStatusReply, type MappingContext } from '../../service/openspec-cli.ts';
import { createEvidenceLookup } from '../../service/openspec-evidence.ts';
import { digest, Store } from '../../shared/store.ts';
import type { Capture } from '../../shared/progress.ts';
import { parseOpenSpecChange, parseOpenSpecChanges } from '../../ui/shared/adapter.ts';
import {
  OPENSPEC_HEALTH_FLAG, OPENSPEC_LIMITS, OPENSPEC_ROUTES, REFUSAL_CODES, TEXT_CAPS, findForbiddenKeys, jsonBytes,
  type ApplyState, type ChangeIdentity, type ChangeReading, type ChangeSummary, type CommandApply, type DocumentEntry, type Gap, type CommandListRow, type CommandRoute,
  type CommandStatus, type ConfinedReader, type ConfinedRoot, type EvidenceLookup, type EvidenceReply, type FileRoute, type OpenSpecDependencies,
  type ServiceOnlyStore, type TaskRow,
} from '../../shared/openspec.ts';
import type { FacadeOptions } from '../../service/openspec-read.ts';

// The four authenticated OpenSpec reads and the reading facade behind them, over real HTTP, with the real confined reader on
// temporary roots and injected fakes for the file route, the command route and the evidence lookup. Synthetic names only.

const posix = process.platform !== 'win32';
const skipWindows = posix ? false : 'the case needs a POSIX file system';
const TOKEN = 'synthetic-openspec-routes-token';
const scratch = realpathSync(mkdtempSync(path.join(tmpdir(), 'openspec-routes-')));
after(() => rmSync(scratch, { recursive: true, force: true }));
let counter = 0;

/** A project folder with an `openspec` folder holding `files` (paths below `openspec`), all last changed at one past time: lists then go by name. */
function project(files: Record<string, string> = {}): string {
  const dir = path.join(scratch, `project-${++counter}`);
  mkdirSync(path.join(dir, 'openspec'), { recursive: true });
  for (const [name, content] of Object.entries(files)) {
    const file = path.join(dir, 'openspec', name);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, content);
  }
  setFixedTimes(dir);
  return dir;
}
const changesRoot = (names: string[], archived: string[] = []): string => project({
  ...Object.fromEntries(names.map(name => [`changes/${name}/proposal.md`, `# ${name}\n`])),
  ...Object.fromEntries(names.map(name => [`changes/${name}/tasks.md`, '## Build\n- [x] first\n- [ ] second\n'])),
  ...Object.fromEntries(archived.map(entry => [`changes/archive/${entry}/proposal.md`, `# ${entry}\n`])),
});

// ---------------------------------------------------------------------------------------------
// Fakes
// ---------------------------------------------------------------------------------------------

function deferred() { let resolve!: () => void; const promise = new Promise<void>(r => { resolve = r; }); return { promise, resolve }; }
const ok = <T>(value: T) => ({ ok: true as const, value });
const worktree = (name: string, archive: string | null = null): ChangeIdentity => ({ origin: { kind: 'worktree' }, name, archive });
const complete = { complete: true, reasons: [] };
/** The file route's own continuation form: `c:`, when the first page was read, the minute the last row was sorted by, and its name in base64url. */
const placeAfter = (name: string): string => `1767225600~29453760~${Buffer.from(name, 'utf8').toString('base64url')}`;
const CURSOR_AFTER_ADD_EXPORT = `c:${placeAfter('add-export')}`;
const emptyReading = (identity: ChangeIdentity, over: Partial<ChangeReading> = {}): ChangeReading => ({
  identity, nameValid: true, stage: 'ready', taskCounts: { tracking: 'tracked', checked: 0, total: 0, exact: true },
  schema: { name: 'spec-driven', resolved: true }, artifacts: [], artifactCounts: { done: 0, total: 0, skipped: 0, exact: true },
  applyRequires: [], applyMissing: [], taskFiles: [], tasks: [], documents: [], gaps: [], ...over,
});
const summaryFor = (identity: ChangeIdentity): ChangeSummary => ({
  identity, nameValid: true, stage: 'ready', artifacts: { done: 4, total: 4, skipped: 0, exact: true },
  tasks: { tracking: 'tracked', checked: 0, total: 2, exact: true }, gaps: [],
});

interface FileFake extends FileRoute { calls: string[] }
function fakeFiles(over: Partial<FileRoute> = {}): FileFake {
  const calls: string[] = [];
  const base: FileRoute = {
    async listChanges(root, options) { calls.push(`list:${options.archived}:${options.cursor}`); return { changes: [], next: null, completeness: complete }; },
    async readChange(root, identity) { calls.push(`read:${identity.name}`); return { reading: emptyReading(identity), completeness: complete }; },
    async readDocument(root, identity, id, cursor) { calls.push(`document:${id}:${cursor}`); return { id, path: 'proposal.md', text: '# text\n', next: null, shortened: false }; },
    async readDocumentDetailed() { return { state: 'unknown' }; },
    parseTasks: () => ({ tasks: [], complete: true }),
    headingsAt(text, lines) {
      const rows = text.split('\n');
      return lines.map(line => { for (let i = Math.min(line, rows.length) - 1; i >= 0; i--) if (rows[i]!.startsWith('#')) return rows[i]!.replace(/^#+\s*/, ''); return null; });
    },
  };
  const wrapped: FileRoute = { ...base, ...over };
  // The detailed read follows the plain one unless a test gives its own, so a fake needs to state a document once.
  if (over.readDocumentDetailed === undefined) {
    wrapped.readDocumentDetailed = async (root, identity, id, cursor) => {
      const page = await wrapped.readDocument(root, identity, id, cursor);
      return page === null ? { state: 'unknown' } : { state: 'page', page };
    };
  }
  return Object.assign(wrapped, { calls });
}

interface CommandFake extends CommandRoute { log: string[]; names: string[] }
const statusFor = (name: string, over: Partial<CommandStatus> = {}): CommandStatus => ({
  name, schema: 'spec-driven', applyRequires: ['tasks'], artifacts: [
    { id: 'proposal', requires: [], status: 'done', missing: [], outputPattern: 'proposal.md', files: ['proposal.md'] },
    { id: 'tasks', requires: ['proposal'], status: 'done', missing: [], outputPattern: 'tasks.md', files: ['tasks.md'] },
  ], ...over,
});
const applyFor = (name: string, over: Partial<CommandApply> = {}): CommandApply => ({
  name, taskTrackingConfigured: true, state: 'ready' as ApplyState, progress: { total: 2, complete: 1 }, trackedFiles: ['tasks.md'], unavailableFiles: [],
  tasks: [{ number: 1, text: 'first', checked: true, file: 'tasks.md', line: 2 }, { number: 2, text: 'second', checked: false, file: 'tasks.md', line: 3 }], ...over,
});
function fakeCommand(names: string[], over: Partial<CommandRoute> = {}): CommandFake {
  const log: string[] = []; const seen: string[] = [];
  const base: CommandRoute = {
    async probe() { log.push('probe'); return ok({ version: '2.2.0' }); },
    async stores() { log.push('stores'); return ok([] as ServiceOnlyStore[]); },
    async list(scope, archived) { log.push(`list:${scope.store}:${archived}`); return ok(names.map((name): CommandListRow => ({ name, tasks: null }))); },
    async statusAll(scope) { log.push(`statusAll:${scope.store}`); return ok(names.map(name => statusFor(name))); },
    async status(scope, name) { log.push(`status:${name}`); seen.push(name); return ok(statusFor(name)); },
    async apply(scope, name) { log.push(`apply:${name}`); seen.push(name); return ok(applyFor(name)); },
  };
  return Object.assign({ ...base, ...over }, { log, names: seen });
}

function fakeEvidence(over: Partial<EvidenceReply> = {}): EvidenceLookup & { requests: Parameters<EvidenceLookup['lookup']>[0][] } {
  const requests: Parameters<EvidenceLookup['lookup']>[0][] = [];
  return {
    requests,
    async lookup(request) {
      requests.push(request);
      return { ok: true, reply: { available: true, reason: null, plans: [], matched: [], unmatched: [], unattached: [], completeness: complete, ...over } };
    },
  };
}

// ---------------------------------------------------------------------------------------------
// HTTP harness
// ---------------------------------------------------------------------------------------------

const seen: string[] = [];
const roots: string[] = [];
interface Harness {
  base: string;
  post(route: keyof typeof OPENSPEC_ROUTES, body: unknown, headers?: Record<string, string>): Promise<{ status: number; body: any; headers: Headers }>;
  raw(route: string, init: { method?: string; body?: string | Uint8Array; headers?: Record<string, string> }): Promise<{ status: number; body: any; headers: Headers }>;
  get(route: string): Promise<{ status: number; body: any }>;
}
async function withService(
  deps: OpenSpecDependencies | undefined, run: (h: Harness) => Promise<void>, options: { facade?: FacadeOptions; store?: Store; setup?: SetupController } = {},
): Promise<void> {
  const store = options.store ?? new Store(path.join(scratch, `store-${++counter}.sqlite`), { create: true });
  const server = createProgressServer(store, TOKEN, undefined, options.setup, undefined, undefined, deps, options.facade);
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const decode = async (response: Response) => {
    const text = await response.text(); seen.push(text);
    let body: unknown = null; try { body = JSON.parse(text); } catch { /* not json */ }
    return { status: response.status, body, headers: response.headers };
  };
  const raw: Harness['raw'] = async (route, init) => decode(await fetch(base + route, {
    method: init.method ?? 'POST', body: init.body as BodyInit | undefined, headers: { authorization: `Bearer ${TOKEN}`, ...init.headers },
  }));
  try {
    await run({
      base, raw,
      post: (route, body, headers) => raw(OPENSPEC_ROUTES[route], { body: JSON.stringify(body), headers: { 'content-type': 'application/json', ...headers } }),
      // Replies of the other routes (Setup names its own folders) are not part of the OpenSpec path scan.
      get: async route => { const r = await raw(route, { method: 'GET' }); seen.pop(); return { status: r.status, body: r.body }; },
    });
  } finally {
    server.close(); await once(server, 'close');
    if (!options.store) store.close();
  }
}
const depsOf = (over: Partial<OpenSpecDependencies> = {}): OpenSpecDependencies =>
  ({ reader: createConfinedReader(), files: fakeFiles(), command: null, evidence: null, ...over });

/** Every reply text seen so far holds no path of the scratch folder, and no forbidden key. */
function assertNoPaths(): void {
  for (const text of seen) {
    assert.ok(!text.includes(scratch), `a reply names the scratch folder: ${text.slice(0, 120)}`);
    assert.ok(!text.includes(path.basename(scratch)), 'a reply holds the scratch folder name');
    for (const dir of roots) assert.ok(!text.includes(dir) && !text.includes(Buffer.from(dir).toString('base64url')), 'a reply names a root');
    try { assert.deepEqual(findForbiddenKeys(JSON.parse(text)), []); } catch (error) { if (error instanceof SyntaxError) continue; throw error; }
  }
}

/** The root token of a changes read of `dir`. */
async function tokenOf(h: Harness, dir: string, extra: object = {}): Promise<string> {
  roots.push(dir);
  const reply = await h.post('changes', { directory: dir, ...extra });
  assert.equal(reply.status, 200);
  assert.ok(reply.body.root.token, 'a ready root has a token');
  return reply.body.root.token;
}
const changeBody = (dir: string, token: string, identity: ChangeIdentity) => ({ directory: dir, token, identity });

// ---------------------------------------------------------------------------------------------
// Wire: authentication, methods, strict bodies, health
// ---------------------------------------------------------------------------------------------

test('all four routes require the bearer token and answer only fixed codes', async () => {
  await withService(depsOf(), async h => {
    for (const route of Object.values(OPENSPEC_ROUTES)) {
      const none = await fetch(h.base + route, { method: 'POST', body: '{}' });
      assert.equal(none.status, 401); assert.deepEqual(await none.json(), { error: 'unauthorized' });
      const wrong = await fetch(h.base + route, { method: 'POST', body: '{}', headers: { authorization: 'Bearer wrong' } });
      assert.equal(wrong.status, 401);
      for (const method of ['GET', 'PUT', 'DELETE']) {
        const reply = await h.raw(route, { method });
        assert.equal(reply.status, 405, `${method} ${route}`); assert.deepEqual(reply.body, { error: 'wrong-method' });
      }
      const query = await h.raw(`${route}?directory=/x`, { body: '{}' });
      assert.equal(query.status, 400); assert.deepEqual(query.body, { error: 'invalid' });
    }
  });
});

test('replies are no-store JSON and bodies are strict', async () => {
  const dir = changesRoot(['add-export']);
  await withService(depsOf(), async h => {
    const good = await h.post('changes', { directory: dir });
    assert.equal(good.status, 200);
    assert.equal(good.headers.get('cache-control'), 'no-store');
    assert.equal(good.headers.get('x-content-type-options'), 'nosniff');
    assert.match(good.headers.get('content-type') ?? '', /^application\/json/);
    const token = good.body.root.token;
    const identity = worktree('add-export');
    const invalid: [keyof typeof OPENSPEC_ROUTES, unknown][] = [
      ['changes', {}], ['changes', []], ['changes', 'text'], ['changes', null], ['changes', { directory: 5 }], ['changes', { directory: dir, extra: 1 }],
      ['changes', { directory: dir, archived: 'yes' }], ['changes', { directory: dir, store: 'Bad Store' }], ['changes', { directory: dir, cursor: 7 }],
      ['changes', { directory: dir, cursor: 'a\nb' }], ['changes', { directory: '' }], ['changes', { directory: 'x'.repeat(5000) }],
      ['change', { directory: dir, identity }], ['change', { directory: dir, token: 'short', identity }],
      ['change', { ...changeBody(dir, token, identity), extra: true }],
      ['change', changeBody(dir, token, { ...identity, extra: 1 } as unknown as ChangeIdentity)],
      ['change', changeBody(dir, token, { origin: { kind: 'worktree', path: '/x' }, name: 'add-export', archive: null } as unknown as ChangeIdentity)],
      ['change', changeBody(dir, token, { origin: { kind: 'store' }, name: 'add-export', archive: null } as unknown as ChangeIdentity)],
      ['change', changeBody(dir, token, { origin: { kind: 'worktree' }, name: 'a\u202eb', archive: null })],
      ['change', changeBody(dir, token, { origin: { kind: 'worktree' }, name: 'x'.repeat(300), archive: null })],
      ['change', changeBody(dir, token, { origin: { kind: 'worktree' }, name: 'add-export', archive: 'other' })],
      ['document', { ...changeBody(dir, token, identity) }], ['document', { ...changeBody(dir, token, identity), document: '' }],
      ['document', { ...changeBody(dir, token, identity), document: 'd1', cursor: 5 }],
      ['evidence', changeBody(dir, token, identity)],
      ['evidence', { ...changeBody(dir, token, identity), storeId: 'store-1', binding: { sourceId: 'x' } }],
      ['evidence', { ...changeBody(dir, token, identity), storeId: 'store-1', binding: { sourceId: 'x', verified: true, extra: 1 } }],
      ['evidence', { ...changeBody(dir, token, identity), storeId: 'bad id', binding: { sourceId: null, verified: false } }],
    ];
    for (const [route, body] of invalid) {
      const reply = await h.post(route, body);
      assert.equal(reply.status, 400, `${route} ${JSON.stringify(body).slice(0, 80)}`);
      assert.deepEqual(reply.body, { error: 'invalid' });
    }
    // Not JSON, bad UTF-8, and a body over the 16 KiB request limit: fixed code, nothing echoed.
    for (const body of ['{', '', 'null', new Uint8Array([0x7b, 0xff, 0x7d]), JSON.stringify({ directory: dir, cursor: 'x'.repeat(20_000) })]) {
      const reply = await h.raw(OPENSPEC_ROUTES.changes, { body });
      assert.equal(reply.status, 400); assert.deepEqual(reply.body, { error: 'invalid' });
    }
  });
  assertNoPaths();
});

test('health advertises the flag only when the OpenSpec dependencies are supplied, and the routes then exist only with it', async () => {
  await withService(undefined, async h => {
    const health = await h.get('/health');
    assert.equal(health.status, 200);
    assert.equal(OPENSPEC_HEALTH_FLAG in health.body, false);
    assert.equal(health.body.protocolVersion, 2); assert.equal(health.body.schemaVersion, 2);
    const reply = await h.post('changes', { directory: scratch });
    assert.notEqual(reply.status, 200);
  });
  await withService(depsOf(), async h => {
    const health = await h.get('/health');
    assert.equal(health.body[OPENSPEC_HEALTH_FLAG], 1);
    assert.equal(health.body.protocolVersion, 2); assert.equal(health.body.schemaVersion, 2);
  });
  // Evidence and the command route may be absent: the flag follows the dependency, not them.
  await withService(depsOf({ command: fakeCommand([]), evidence: fakeEvidence() }), async h => assert.equal((await h.get('/health')).body[OPENSPEC_HEALTH_FLAG], 1));
});

// ---------------------------------------------------------------------------------------------
// Directories and roots
// ---------------------------------------------------------------------------------------------

test('a malformed directory is invalid without touching the files and without an echo', async () => {
  const files = fakeFiles();
  await withService(depsOf({ files }), async h => {
    for (const directory of ['relative/dir', './here', '/a/../b', '//server/share', '/nul\0byte', '/' + 'x'.repeat(OPENSPEC_LIMITS.directoryChars), 'C:\\Work\\Sample']) {
      const reply = await h.post('changes', { directory });
      assert.equal(reply.status, 400, directory.slice(0, 20)); assert.deepEqual(reply.body, { error: 'invalid' });
      const other = await h.post('change', changeBody(directory, 'A'.repeat(43), worktree('add-export')));
      assert.equal(other.status, 400);
    }
    assert.deepEqual(files.calls, []);
  });
  assertNoPaths();
});

test('no OpenSpec folder, an unusable one and an empty one are three different answers', { skip: skipWindows }, async () => {
  const none = path.join(scratch, `plain-${++counter}`); mkdirSync(none);
  const linked = path.join(scratch, `linked-${++counter}`); mkdirSync(linked);
  const target = changesRoot(['add-export']);
  symlinkSync(path.join(target, 'openspec'), path.join(linked, 'openspec'));
  const empty = project();
  const files = fakeFiles();
  await withService(depsOf({ files }), async h => {
    const a = await h.post('changes', { directory: none });
    assert.equal(a.status, 200);
    assert.deepEqual(a.body.root, { state: 'no-openspec-folder', token: null });
    assert.deepEqual(a.body.changes, []); assert.equal(a.body.completeness.complete, false);
    const b = await h.post('changes', { directory: linked });
    assert.equal(b.status, 200);
    assert.deepEqual(b.body.root, { state: 'openspec-folder-unusable', token: null });
    assert.deepEqual(b.body.changes, []);
    assert.deepEqual(files.calls, [], 'nothing behind the link was read');
    const c = await h.post('changes', { directory: empty });
    assert.equal(c.body.root.state, 'ready'); assert.deepEqual(c.body.changes, []);
    assert.equal(c.body.completeness.complete, true);
    // A token request for a root that is not usable is a conflict, never a reading.
    const d = await h.post('change', changeBody(linked, 'A'.repeat(43), worktree('add-export')));
    assert.equal(d.status, 409); assert.deepEqual(d.body, { error: 'conflict' });
  });
  assertNoPaths();
});

test('a stale token, a replaced root and a deleted root are conflicts', { skip: skipWindows }, async () => {
  const dir = changesRoot(['add-export']);
  const files = fakeFiles();
  await withService(depsOf({ files }), async h => {
    const token = await tokenOf(h, dir);
    const identity = worktree('add-export');
    assert.equal((await h.post('change', changeBody(dir, token, identity))).status, 200);
    // Another token (well formed) and another root's token.
    const other = await tokenOf(h, changesRoot(['add-export']));
    for (const stale of ['A'.repeat(43), other]) {
      const reply = await h.post('change', changeBody(dir, stale, identity));
      assert.equal(reply.status, 409); assert.deepEqual(reply.body, { error: 'conflict' });
      for (const route of ['document', 'evidence'] as const) {
        const extra = route === 'document' ? { document: 'd1' } : { storeId: 'store-1', binding: { sourceId: null, verified: false } };
        assert.equal((await h.post(route, { ...changeBody(dir, stale, identity), ...extra })).status, 409, route);
      }
    }
    // The directory is replaced by another folder after the list was read.
    renameSync(dir, `${dir}-moved`);
    mkdirSync(path.join(dir, 'openspec/changes/add-export'), { recursive: true });
    const replaced = await h.post('change', changeBody(dir, token, identity));
    assert.equal(replaced.status, 409); assert.deepEqual(replaced.body, { error: 'conflict' });
    rmSync(dir, { recursive: true, force: true });
    assert.equal((await h.post('change', changeBody(dir, token, identity))).status, 409);
  });
  assertNoPaths();
});

test('a root that changes during a read is a conflict and nothing is returned', { skip: skipWindows }, async () => {
  const dir = changesRoot(['add-export']);
  let swap = false;
  const files = fakeFiles({
    async readChange(root, identity) {
      if (swap) { renameSync(path.join(dir, 'openspec'), path.join(dir, 'openspec-old')); mkdirSync(path.join(dir, 'openspec/changes/add-export'), { recursive: true }); }
      return { reading: emptyReading(identity), completeness: complete };
    },
  });
  await withService(depsOf({ files }), async h => {
    const token = await tokenOf(h, dir);
    swap = true;
    const reply = await h.post('change', changeBody(dir, token, worktree('add-export')));
    assert.equal(reply.status, 409); assert.deepEqual(reply.body, { error: 'conflict' });
  });
});

test('a change the service does not list is not found, whatever its name', { skip: skipWindows }, async () => {
  const dir = changesRoot(['add-export']);
  writeFileSync(path.join(dir, 'openspec/changes/a-file'), 'x');
  const files = fakeFiles();
  await withService(depsOf({ files }), async h => {
    const token = await tokenOf(h, dir);
    files.calls.length = 0;
    for (const name of ['missing-one', 'a-file', 'archive']) {
      const reply = await h.post('change', changeBody(dir, token, worktree(name)));
      assert.equal(reply.status, 404, name); assert.deepEqual(reply.body, { error: 'not-found' });
    }
    assert.equal((await h.post('change', changeBody(dir, token, worktree('add-export', '2026-01-05-add-export')))).status, 404);
    assert.equal((await h.post('document', { ...changeBody(dir, token, worktree('missing-one')), document: 'd1' })).status, 404);
    assert.deepEqual(files.calls, []);
  });
});

// ---------------------------------------------------------------------------------------------
// The file route through the facade
// ---------------------------------------------------------------------------------------------

test('the file route answers with its reason, pages through and states every fact in the reading', { skip: skipWindows }, async () => {
  const dir = changesRoot(['add-export', 'trim-notes']);
  const pages = new Map<string | null, { names: string[]; next: string | null }>([[null, { names: ['add-export'], next: CURSOR_AFTER_ADD_EXPORT }], [CURSOR_AFTER_ADD_EXPORT, { names: ['trim-notes'], next: null }]]);
  const files = fakeFiles({
    async listChanges(root, options) {
      const page = pages.get(options.cursor)!;
      return { changes: page.names.map(name => summaryFor(worktree(name))), next: page.next, completeness: complete };
    },
  });
  await withService(depsOf({ files }), async h => {
    const first = await h.post('changes', { directory: dir });
    assert.equal(first.status, 200);
    assert.deepEqual(first.body.route, { kind: 'file', reason: 'command-disabled', version: null, limitedToDefaultSchema: true });
    assert.deepEqual(first.body.stores, { state: 'unavailable', reason: 'stores-need-command' });
    assert.equal(first.body.next, CURSOR_AFTER_ADD_EXPORT); assert.equal(first.body.changes.length, 1);
    const second = await h.post('changes', { directory: dir, cursor: first.body.next });
    assert.deepEqual(second.body.changes.map((c: ChangeSummary) => c.identity.name), ['trim-notes']); assert.equal(second.body.next, null);
    assert.equal((await h.post('changes', { directory: dir, store: 'shared-specs' })).body.completeness.reasons[0], 'stores-need-command');
    // A command-format continuation is not a file-route one.
    assert.equal((await h.post('changes', { directory: dir, cursor: 'c1.YWJj' })).status, 409);
    // A text the file route never gives, or one for the other listing, is invalid before the route is asked.
    const asked = files.calls.length;
    for (const cursor of ['p2', 'c:', 'c:***', 'c:YWRk', `c:0${placeAfter('add-export')}`, `c:${placeAfter('')}`, `a:${CURSOR_AFTER_ADD_EXPORT.slice(2)}`, `a:${Buffer.from('add-export').toString('base64url')}`]) assert.equal((await h.post('changes', { directory: dir, cursor })).status, 400, cursor);
    assert.equal((await h.post('changes', { directory: dir, archived: true, cursor: CURSOR_AFTER_ADD_EXPORT })).status, 400);
    assert.equal(files.calls.length, asked);
  });
  assertNoPaths();
});

test('a page never holds more than the contract allows, and the surplus is stated', { skip: skipWindows }, async () => {
  const dir = changesRoot(['add-export']);
  const entries = (count: number, archived: boolean) => Array.from({ length: count }, (_, i) => summaryFor(archived ? worktree(`entry-${i}`, `2026-01-01-entry-${i}`) : worktree(`change-${i}`)));
  const files = fakeFiles({ async listChanges(root, options) { return { changes: entries(options.archived ? 60 : 12, options.archived), next: 'beyond', completeness: complete }; } });
  await withService(depsOf({ files }), async h => {
    const active = await h.post('changes', { directory: dir });
    assert.equal(active.body.changes.length, OPENSPEC_LIMITS.activeChangesPerPage); assert.equal(active.body.next, null);
    assert.deepEqual(active.body.completeness, { complete: false, reasons: ['bound-reached'] });
    const archived = await h.post('changes', { directory: dir, archived: true });
    assert.equal(archived.body.changes.length, OPENSPEC_LIMITS.archivedChangesPerPage); assert.equal(archived.body.completeness.complete, false);
  });
});

test('names with control, direction or too many characters never become an identity', { skip: skipWindows }, async () => {
  const dir = changesRoot(['add-export']);
  const bad = ['evil\u202ename', 'line\nbreak', 'x'.repeat(300), 'zero\u200bwidth'];
  const files = fakeFiles({
    async listChanges() {
      return { changes: [...bad, 'add-export'].map(name => summaryFor(worktree(name))), next: null, completeness: complete };
    },
  });
  await withService(depsOf({ files }), async h => {
    const reply = await h.post('changes', { directory: dir });
    assert.deepEqual(reply.body.changes.map((c: ChangeSummary) => c.identity.name), ['add-export']);
    assert.equal(reply.body.completeness.complete, false);
    assert.ok(reply.body.completeness.reasons.includes('path-refused'));
    for (const name of bad) assert.ok(!JSON.stringify(reply.body).includes(name));
  });
});

test('a change larger than one reply is assembled up to the budget and marked incomplete, never refused', { skip: skipWindows }, async () => {
  const dir = changesRoot(['add-export']);
  const identity = worktree('add-export');
  const long = 'x'.repeat(5000);
  const tasks: TaskRow[] = Array.from({ length: 1000 }, (_, i) => ({ number: i + 1, text: `${long}${i}`, textTruncated: false, checked: false, file: 'tasks.md', line: i + 2, heading: null }));
  const files = fakeFiles({ async readChange(root, id) { return { reading: emptyReading(id, { tasks, taskCounts: { tracking: 'tracked', checked: 0, total: 1000, exact: true } }), completeness: complete }; } });
  await withService(depsOf({ files }), async h => {
    const token = await tokenOf(h, dir);
    const reply = await h.post('change', changeBody(dir, token, identity));
    assert.equal(reply.status, 200);
    assert.equal(reply.body.completeness.complete, false);
    assert.ok(reply.body.completeness.reasons.includes('budget-reached'));
    const bytes = Buffer.byteLength(JSON.stringify(reply.body));
    assert.ok(bytes <= OPENSPEC_LIMITS.replyBytes, `${bytes} bytes`);
    assert.ok(reply.body.reading.tasks.length > 0 && reply.body.reading.tasks.length < 1000);
    assert.deepEqual(reply.body.reading.omittedLists, ['tasks']);
    // Text over its cap is cut and marked.
    assert.ok(reply.body.reading.tasks.every((t: TaskRow) => t.text.length <= 1024 && t.textTruncated));
    assert.equal(reply.body.reading.taskCounts.total, 1000, 'counts are the reading\'s, not the listed rows');
  });
  // A page of summaries with gaps is trimmed inside each summary first, and a small budget drops whole summaries and offers no continuation.
  const many = Array.from({ length: 50 }, (_, i) => ({ ...summaryFor(worktree(`change-${i}`, `2026-01-01-change-${i}`)), gaps: Array.from({ length: 20 }, (_, j) => ({ reason: 'file-unreadable' as const, file: `changes/change-${i}/file-${j}.md` })) }));
  const listing = fakeFiles({ async listChanges() { return { changes: many, next: 'more', completeness: complete }; } });
  await withService(depsOf({ files: listing }), async h => {
    const reply = await h.post('changes', { directory: dir, archived: true });
    assert.equal(reply.status, 200); assert.equal(reply.body.changes.length, 50);
    assert.ok(reply.body.changes.every((c: ChangeSummary) => c.gaps.length <= 4));
    assert.equal(reply.body.next, 'more');
  });
  await withService(depsOf({ files: listing }), async h => {
    const reply = await h.post('changes', { directory: dir, archived: true });
    assert.equal(reply.status, 200);
    assert.ok(reply.body.changes.length < 50); assert.equal(reply.body.next, null);
    assert.ok(reply.body.completeness.reasons.includes('budget-reached'));
    assert.ok(Buffer.byteLength(JSON.stringify(reply.body)) <= 8 * 1024);
  }, { facade: { replyBytes: 8 * 1024 } });
});

test('documents: unknown ids are not found, long text is shortened, the continuation passes through', { skip: skipWindows }, async () => {
  const dir = changesRoot(['add-export']);
  const files = fakeFiles({
    async readDocument(root, identity, id, cursor) {
      if (id === 'gone') return null;
      if (id === 'bad-path') return { id, path: '/etc/passwd', text: 'x', next: null, shortened: false };
      return { id, path: 'proposal.md', text: 'y'.repeat(100_000), next: cursor === null ? 'next-page' : null, shortened: false };
    },
  });
  await withService(depsOf({ files }), async h => {
    const token = await tokenOf(h, dir);
    const base = changeBody(dir, token, worktree('add-export'));
    assert.equal((await h.post('document', { ...base, document: 'gone' })).status, 404);
    assert.equal((await h.post('document', { ...base, document: 'bad-path' })).status, 503);
    const page = await h.post('document', { ...base, document: 'doc-1' });
    assert.equal(page.status, 200);
    assert.equal(page.body.next, 'next-page'); assert.equal(page.body.shortened, true); assert.ok(page.body.text.length <= 32 * 1024);
    assert.equal((await h.post('document', { ...base, document: 'doc-1', cursor: 'next-page' })).body.next, null);
    // An archived change is detail from the file route, never the command.
  });
  assertNoPaths();
});

test('a dependency that throws becomes the fixed unavailable code and its message is never echoed', { skip: skipWindows }, async () => {
  const dir = changesRoot(['add-export']);
  const files = fakeFiles({ async listChanges() { throw new Error(`failed at ${dir} SECRET`); }, async readChange() { throw new Error(`failed at ${dir} SECRET`); } });
  await withService(depsOf({ files }), async h => {
    const reply = await h.post('changes', { directory: dir });
    assert.equal(reply.status, 503); assert.deepEqual(reply.body, { error: 'unavailable' });
    const token = (await h.post('changes', { directory: dir, archived: false }).then(r => r.status === 503 ? null : r.body.root.token)) ?? 'A'.repeat(43);
    assert.equal((await h.post('change', changeBody(dir, token, worktree('add-export')))).status, 409);
  });
  for (const text of seen) assert.ok(!text.includes('SECRET'));
});

test('every refusal code of the contract is answered with its fixed status', async () => {
  const dir = changesRoot(['add-export']);
  const evidence: EvidenceLookup = { async lookup(request) { return { ok: false, code: request.storeId === 'store-bind' ? 'binding' : 'source-unverified' }; } };
  const command = fakeCommand(['add-export']);
  const held = deferred();
  command.list = async () => { await held.promise; return ok([]); };
  await withService(depsOf({ evidence, command }), async h => {
    const token = await tokenOf(h, dir, { archived: true });
    const identity = worktree('add-export');
    const answers = new Map<string, number>();
    answers.set('invalid', (await h.post('changes', {})).status);
    answers.set('unauthorized', (await fetch(h.base + OPENSPEC_ROUTES.changes, { method: 'POST', body: '{}' })).status);
    answers.set('not-found', (await h.post('change', changeBody(dir, token, worktree('nope')))).status);
    answers.set('wrong-method', (await h.raw(OPENSPEC_ROUTES.changes, { method: 'GET' })).status);
    answers.set('conflict', (await h.post('change', changeBody(dir, 'A'.repeat(43), identity))).status);
    answers.set('binding', (await h.post('evidence', { ...changeBody(dir, token, identity), storeId: 'store-bind', binding: { sourceId: 's', verified: true } })).status);
    answers.set('source-unverified', (await h.post('evidence', { ...changeBody(dir, token, identity), storeId: 'store-other', binding: { sourceId: 's', verified: true } })).status);
    // busy: a list read holds the root while a different request for it arrives.
    const running = h.post('changes', { directory: dir });
    await new Promise(resolve => setTimeout(resolve, 50));
    const busy = await h.post('changes', { directory: dir, archived: true });
    answers.set('busy', busy.status); assert.deepEqual(busy.body, { error: 'busy' });
    held.resolve(); await running;
    const expected = { invalid: 400, unauthorized: 401, 'not-found': 404, 'wrong-method': 405, conflict: 409, binding: 409, 'source-unverified': 409, busy: 503 };
    assert.deepEqual(Object.fromEntries(answers), expected);
    // `unavailable` is the dependency failure of the previous test.
    assert.deepEqual([...REFUSAL_CODES].sort(), [...Object.keys(expected), 'unavailable'].sort());
  });
});

// ---------------------------------------------------------------------------------------------
// The command route through the facade
// ---------------------------------------------------------------------------------------------

test('command route: a page of eight, a continuation, counts from the apply reply and headings through the confined reader', { skip: skipWindows }, async () => {
  const names = Array.from({ length: 10 }, (_, i) => `change-${String(i).padStart(2, '0')}`);
  const dir = changesRoot(names);
  const command = fakeCommand(names);
  await withService(depsOf({ command }), async h => {
    const first = await h.post('changes', { directory: dir });
    assert.equal(first.status, 200);
    assert.deepEqual(first.body.route, { kind: 'command', reason: null, version: '2.2.0', limitedToDefaultSchema: false });
    assert.deepEqual(first.body.stores, { state: 'listed', stores: [] });
    assert.equal(first.body.changes.length, OPENSPEC_LIMITS.activeChangesPerPage);
    assert.ok(first.body.next); assert.equal(first.body.completeness.complete, true);
    const row = first.body.changes[0];
    assert.deepEqual(row.tasks, { tracking: 'tracked', checked: 1, total: 2, exact: true });
    assert.deepEqual(row.artifacts, { done: 2, total: 2, skipped: 0, exact: true });
    assert.equal(row.stage, 'in-progress'); assert.equal(row.nameValid, true);
    const second = await h.post('changes', { directory: dir, cursor: first.body.next });
    assert.deepEqual(second.body.changes.map((c: ChangeSummary) => c.identity.name), names.slice(8)); assert.equal(second.body.next, null);
    // A continuation the service did not issue is refused, not guessed.
    for (const cursor of ['c1.', 'c1.***', 'c1.YWRk', `c1.${placeAfter('a\nb')}`]) assert.equal((await h.post('changes', { directory: dir, cursor })).status, 409, cursor);
    assert.equal((await h.post('changes', { directory: dir, cursor: 'file-cursor' })).status, 409);

    const token = first.body.root.token;
    const detail = await h.post('change', changeBody(dir, token, worktree('change-01')));
    assert.equal(detail.status, 200);
    assert.equal(detail.body.route.kind, 'command');
    const reading = detail.body.reading;
    assert.deepEqual(reading.tasks.map((t: TaskRow) => [t.number, t.checked, t.heading, t.file, t.line]), [[1, true, 'Build', 'tasks.md', 2], [2, false, 'Build', 'tasks.md', 3]]);
    assert.deepEqual(reading.taskFiles, [{ file: 'tasks.md', state: 'read' }]);
    assert.equal(reading.stage, 'in-progress');
  });
  assertNoPaths();
});

test('command route: a tracked file that is not written yet differs from one that cannot be read', { skip: skipWindows }, async () => {
  const dir = project({ 'changes/add-export/proposal.md': '# x\n', 'changes/trim-notes/proposal.md': '# y\n' });
  const command = fakeCommand(['add-export', 'trim-notes'], {
    async apply(scope, name) {
      return ok(applyFor(name, { progress: { total: 0, complete: 0 }, tasks: [], unavailableFiles: ['tasks.md'] }));
    },
    async status(scope, name) { return ok(statusFor(name, { artifacts: [{ id: 'proposal', requires: [], status: 'done', missing: [], outputPattern: 'proposal.md', files: ['proposal.md'] }, { id: 'tasks', requires: ['proposal'], status: 'ready', missing: [], outputPattern: 'tasks.md', files: [] }] })); },
  });
  // trim-notes has an unreadable tasks.md (a directory), add-export has none.
  mkdirSync(path.join(dir, 'openspec/changes/trim-notes/tasks.md'));
  await withService(depsOf({ command }), async h => {
    const token = await tokenOf(h, dir);
    const missing = (await h.post('change', changeBody(dir, token, worktree('add-export')))).body;
    assert.deepEqual(missing.reading.taskFiles, [{ file: 'tasks.md', state: 'not-written' }]);
    assert.equal(missing.reading.taskCounts.tracking, 'not-written');
    assert.equal(missing.reading.stage, 'planning');
    const unreadable = (await h.post('change', changeBody(dir, token, worktree('trim-notes')))).body;
    assert.equal(unreadable.reading.taskFiles[0].state, 'not-read');
    assert.equal(unreadable.reading.taskCounts.exact, false); assert.equal(unreadable.reading.taskCounts.total, null);
    assert.equal(unreadable.reading.stage, 'unknown');
    assert.equal(unreadable.completeness.complete, false);
  });
});

test('command route: files outside the default layout are documents even when the command names the default schema (an override it sees and the file route does not)', { skip: skipWindows }, async () => {
  const dir = project({ 'changes/add-export/background.md': '# why\n', 'changes/add-export/tasks.md': '## 1\n\n- [x] one\n- [ ] two\n' });
  const command = fakeCommand(['add-export'], {
    async status(scope, name) {
      return ok(statusFor(name, { artifacts: [
        { id: 'brief', requires: [], status: 'done', missing: [], outputPattern: 'background.md', files: ['background.md'] },
        { id: 'tasks', requires: ['brief'], status: 'done', missing: [], outputPattern: 'tasks.md', files: ['tasks.md'] },
      ] }));
    },
  });
  await withService(depsOf({ command, files: createFileRoute() }), async h => {
    const token = await tokenOf(h, dir);
    const read = (await h.post('change', changeBody(dir, token, worktree('add-export')))).body;
    assert.deepEqual(read.reading.documents.map((d: DocumentEntry) => [d.path, d.kind, d.artifact, d.state]), [['tasks.md', 'tasks', null, 'listed'], ['background.md', 'artifact', 'brief', 'listed']]);
    assert.deepEqual(read.completeness, { complete: true, reasons: [] });
    const brief = read.reading.documents.find((d: DocumentEntry) => d.path === 'background.md');
    const page = (await h.post('document', { ...changeBody(dir, token, worktree('add-export')), document: brief.id })).body;
    assert.deepEqual([page.path, page.text], ['background.md', '# why\n']);
  });
});

test('command route: a file the command reports that the change folder does not hold is a gap, with the file named', { skip: skipWindows }, async () => {
  // The command reports background.md and tasks.md; only tasks.md is there.
  const dir = project({ 'changes/add-export/tasks.md': '## 1\n\n- [x] one\n- [ ] two\n' });
  const command = fakeCommand(['add-export'], {
    async status(scope, name) {
      return ok(statusFor(name, { schema: 'notes-flow', artifacts: [
        { id: 'brief', requires: [], status: 'done', missing: [], outputPattern: 'background.md', files: ['background.md'] },
        { id: 'tasks', requires: ['brief'], status: 'done', missing: [], outputPattern: 'tasks.md', files: ['tasks.md'] },
      ] }));
    },
  });
  await withService(depsOf({ command, files: createFileRoute() }), async h => {
    const token = await tokenOf(h, dir);
    const read = (await h.post('change', changeBody(dir, token, worktree('add-export')))).body;
    assert.equal(read.completeness.complete, false);
    assert.ok(read.reading.gaps.some((gap: Gap) => gap.file === 'changes/add-export/background.md'), JSON.stringify(read.reading.gaps));
  });
});

test('command route: only names of the service\'s own listing that fit the pattern reach the command, and archived names never do', { skip: skipWindows }, async () => {
  const dir = changesRoot(['add-export', 'Odd Name'], ['2026-01-05-fix-typo']);
  const command = fakeCommand(['add-export', 'Odd Name', 'ghost-change', 'evil\u202ename']);
  const files = fakeFiles({
    async readChange(root, identity) { return { reading: emptyReading(identity, { nameValid: false }), completeness: complete }; },
    async listChanges(root, options) { return { changes: [summaryFor(worktree(options.archived ? 'fix-typo' : '2026-01-05-fix-typo', options.archived ? '2026-01-05-fix-typo' : null))].slice(0, options.archived ? 1 : 0), next: null, completeness: complete }; },
  });
  await withService(depsOf({ command, files }), async h => {
    const list = await h.post('changes', { directory: dir });
    const names = list.body.changes.map((c: ChangeSummary) => c.identity.name);
    assert.deepEqual(names, ['Odd Name', 'add-export']);
    assert.equal(list.body.changes.find((c: ChangeSummary) => c.identity.name === 'Odd Name').nameValid, false);
    assert.ok(!JSON.stringify(list.body).includes('ghost-change') && !JSON.stringify(list.body).includes('evil'));
    assert.equal(list.body.completeness.complete, false);
    assert.deepEqual(command.names, ['add-export'], 'only the listed, pattern-matching name was asked about');
    const token = list.body.root.token;
    command.names.length = 0;
    const odd = await h.post('change', changeBody(dir, token, worktree('Odd Name')));
    assert.equal(odd.status, 200); assert.equal(odd.body.route.kind, 'command'); assert.equal(odd.body.route.limitedToDefaultSchema, true);
    assert.deepEqual(command.names, []);
    // Archived: listing and detail come from the files, the command is not asked, and the reading says so.
    const log = command.log.length;
    const archived = await h.post('changes', { directory: dir, archived: true });
    assert.equal(archived.status, 200); assert.equal(archived.body.route.kind, 'command');
    assert.ok(archived.body.completeness.reasons.includes('archived-from-files')); assert.equal(archived.body.completeness.complete, true);
    const detail = await h.post('change', changeBody(dir, token, worktree('fix-typo', '2026-01-05-fix-typo')));
    assert.equal(detail.status, 200); assert.ok(detail.body.completeness.reasons.includes('archived-from-files'));
    assert.deepEqual(command.names, [], 'no archived name reached status or apply');
    assert.ok(!command.log.slice(log).some(entry => entry.startsWith('list:null:true')));
  });
});

test('command route: stores are listed, chosen by id and read under their own root and token', { skip: skipWindows }, async () => {
  const dir = changesRoot(['add-export']);
  const storeDir = changesRoot(['trim-notes']);
  const reader = createConfinedReader();
  const opened = await reader.open(storeDir);
  const stores = [{ id: 'shared-specs', root: opened }] as ServiceOnlyStore[];
  const scopes: (string | null)[] = [];
  const command = fakeCommand(['add-export'], {
    async stores() { return ok(stores); },
    async list(scope) { scopes.push(scope.store); return ok([{ name: scope.store === null ? 'add-export' : 'trim-notes', tasks: null }]); },
    async statusAll(scope) { return ok([statusFor(scope.store === null ? 'add-export' : 'trim-notes')]); },
    async apply(scope, name) { return ok(applyFor(name)); },
  });
  await withService(depsOf({ reader, command }), async h => {
    const main = await h.post('changes', { directory: dir });
    assert.deepEqual(main.body.stores, { state: 'listed', stores: [{ id: 'shared-specs' }] });
    const chosen = await h.post('changes', { directory: dir, store: 'shared-specs' });
    assert.equal(chosen.status, 200);
    assert.deepEqual(chosen.body.changes.map((c: ChangeSummary) => c.identity), [{ origin: { kind: 'store', storeId: 'shared-specs' }, name: 'trim-notes', archive: null }]);
    assert.notEqual(chosen.body.root.token, main.body.root.token, 'the store root has its own token');
    assert.ok(scopes.includes('shared-specs'));
    // The store's token opens the store's change, the worktree's token does not.
    const identity: ChangeIdentity = { origin: { kind: 'store', storeId: 'shared-specs' }, name: 'trim-notes', archive: null };
    assert.equal((await h.post('change', changeBody(dir, chosen.body.root.token, identity))).status, 200);
    assert.equal((await h.post('change', changeBody(dir, main.body.root.token, identity))).status, 409);
    // No longer registered: the reading ends with that reason and is not an empty store.
    stores.length = 0;
    const gone = await h.post('changes', { directory: dir, store: 'shared-specs' });
    assert.deepEqual(gone.body.changes, []); assert.deepEqual(gone.body.completeness, { complete: false, reasons: ['store-not-registered'] });
    assert.equal((await h.post('change', changeBody(dir, chosen.body.root.token, identity))).status, 409);
  });
});

test('command route: a failed command keeps the command route and marks the reading incomplete; an unsupported one switches to files', { skip: skipWindows }, async () => {
  const dir = changesRoot(['add-export']);
  let mode: 'failed' | 'unsupported' | 'conflict' | 'probe-failed' = 'failed';
  const files = fakeFiles({ async listChanges() { return { changes: [summaryFor(worktree('add-export'))], next: null, completeness: complete }; } });
  const command = fakeCommand(['add-export'], {
    async probe() { return mode === 'probe-failed' ? { ok: false, outcome: 'failed', reason: 'command-failed' } : ok({ version: '2.2.0' }); },
    async statusAll() {
      if (mode === 'conflict') return { ok: false, outcome: 'conflict' };
      return mode === 'unsupported' ? { ok: false, outcome: 'unsupported', reason: 'version-mismatch' } : { ok: false, outcome: 'failed', reason: 'command-timed-out' };
    },
    async status() {
      return mode === 'unsupported' ? { ok: false, outcome: 'unsupported', reason: 'version-mismatch', version: '2.3.0' }
        : { ok: false, outcome: 'failed', reason: 'output-too-large' };
    },
  });
  await withService(depsOf({ command, files }), async h => {
    const failed = await h.post('changes', { directory: dir });
    assert.equal(failed.status, 200);
    assert.deepEqual(failed.body.route, { kind: 'command', reason: null, version: '2.2.0', limitedToDefaultSchema: true });
    assert.equal(failed.body.completeness.complete, false); assert.ok(failed.body.completeness.reasons.includes('command-timed-out'));
    const token = failed.body.root.token;
    const change = await h.post('change', changeBody(dir, token, worktree('add-export')));
    assert.equal(change.status, 200); assert.equal(change.body.route.kind, 'command'); assert.equal(change.body.route.limitedToDefaultSchema, true);
    assert.ok(change.body.completeness.reasons.includes('output-too-large')); assert.equal(change.body.completeness.complete, false);
    mode = 'unsupported';
    const unsupported = await h.post('changes', { directory: dir });
    assert.deepEqual(unsupported.body.route, { kind: 'file', reason: 'version-mismatch', version: null, limitedToDefaultSchema: true });
    const refusedChange = await h.post('change', changeBody(dir, token, worktree('add-export')));
    assert.equal(refusedChange.status, 200);
    assert.deepEqual(refusedChange.body.route, unsupported.body.route, 'a mismatch never puts a number on the wire');
    mode = 'conflict';
    assert.equal((await h.post('changes', { directory: dir })).status, 409);
    mode = 'probe-failed';
    const fallback = await h.post('changes', { directory: dir });
    assert.equal(fallback.status, 200);
    assert.deepEqual(fallback.body.route, { kind: 'file', reason: 'version-check-failed', version: null, limitedToDefaultSchema: true });
    assert.equal(fallback.body.changes[0]?.identity.name, 'add-export');
    assert.deepEqual(fallback.body.completeness, { complete: false, reasons: ['command-failed'] });
  });
});

test('command route: after a failed command every change is still listed from files, page by page, and the command takes over again when it works', { skip: skipWindows }, async () => {
  const names = Array.from({ length: 20 }, (_, i) => `change-${String(i).padStart(2, '0')}`);
  const dir = changesRoot(names);
  let failing: 'list' | 'statusAll' | 'unsupported' | null = 'list';
  const works = fakeCommand(names), failed = { ok: false, outcome: 'failed', reason: 'command-failed' } as const;
  const command = fakeCommand(names, {
    async list(scope, archived) { return failing === 'list' ? failed : failing === 'unsupported' ? { ok: false, outcome: 'unsupported', reason: 'version-mismatch' } : works.list(scope, archived); },
    async statusAll(scope) { return failing === 'statusAll' ? failed : works.statusAll(scope); },
  });
  await withService(depsOf({ command, files: createFileRoute() }), async h => {
    const page = async (cursor: string | null) => {
      const reply = await h.post('changes', { directory: dir, ...(cursor === null ? {} : { cursor }) });
      assert.equal(reply.status, 200);
      assert.deepEqual(parseOpenSpecChanges(JSON.stringify(reply.body), { directory: dir }), reply.body, 'the guest accepts the reply');
      return reply.body;
    };
    const fromFiles = (body: Record<string, any>) => {
      assert.deepEqual(body.route, { kind: 'command', reason: null, version: '2.2.0', limitedToDefaultSchema: true });
      assert.deepEqual(body.completeness, { complete: false, reasons: ['command-failed'] });
    };
    for (const kind of ['list', 'statusAll'] as const) {
      failing = kind;
      const first = await page(null), second = await page(first.next), third = await page(second.next);
      for (const body of [first, second, third]) fromFiles(body);
      assert.deepEqual([first, second, third].map(namesIn), [names.slice(0, 8), names.slice(8, 16), names.slice(16)]);
      assert.equal(third.next, null);
    }
    // It fails between two pages, then works again: no page starts over.
    failing = null;
    const first = await page(null);
    failing = 'list';
    const second = await page(first.next); fromFiles(second);
    failing = null;
    const third = await page(second.next);
    assert.equal(third.route.limitedToDefaultSchema, false); assert.ok(!third.completeness.reasons.includes('command-failed'));
    assert.deepEqual([first, second, third].map(namesIn), [names.slice(0, 8), names.slice(8, 16), names.slice(16)]);
    failing = 'unsupported';
    const refused = await page(first.next);
    assert.equal(refused.route.kind, 'file'); assert.deepEqual(namesIn(refused), names.slice(8, 16)); assert.match(refused.next, /^f1\.version-mismatch\./);
  });
  assertNoPaths();
});

test('command route: an unsupported probe keeps its reason and safe version on the board and change', { skip: skipWindows }, async () => {
  const dir = changesRoot(['add-export']);
  const probes: string[] = [];
  let version: string | undefined = '2.3.1';
  const command = fakeCommand(['add-export'], { async probe() {
    probes.push('probe');
    return { ok: false, outcome: 'unsupported', reason: 'version-not-tested', ...(version === undefined ? {} : { version }) };
  } });
  await withService(depsOf({ command, files: createFileRoute() }), async h => {
    const reply = await h.post('changes', { directory: dir });
    assert.deepEqual(reply.body.route, { kind: 'file', reason: 'version-not-tested', version: '2.3.1', limitedToDefaultSchema: true });
    assert.deepEqual(reply.body.stores, { state: 'unavailable', reason: 'stores-need-command' });
    const change = await h.post('change', { directory: dir, token: reply.body.root.token, identity: reply.body.changes[0].identity });
    assert.equal(change.status, 200);
    assert.deepEqual(change.body.route, reply.body.route);
    for (version of [undefined, '/synthetic/install', '0'.repeat(100) + '.2.3']) {
      const older = await h.post('changes', { directory: dir });
      assert.deepEqual(older.body.route, { ...reply.body.route, version: null });
    }
    assert.equal(probes.length, 5);
    assert.deepEqual(command.log, [], 'nothing else was run');
  });
});

test('a failed version check limits the worktree, preserves file continuations and never supplies a store', { skip: skipWindows }, async () => {
  const names = Array.from({ length: OPENSPEC_LIMITS.activeChangesPerPage + 1 }, (_, i) => `change-${i}`);
  const dir = changesRoot(names);
  let failed = true;
  let probes = 0;
  const command = fakeCommand(names, {
    async probe() {
      probes++;
      return failed ? { ok: false, outcome: 'failed', reason: 'reply-unusable' } : ok({ version: '2.2.0' });
    },
  });
  await withService(depsOf({ command, files: createFileRoute() }), async h => {
    const first = await h.post('changes', { directory: dir });
    assert.equal(first.status, 200);
    assert.equal(first.body.route.reason, 'version-check-failed');
    assert.ok(first.body.next);
    assert.deepEqual(first.body.stores, { state: 'unavailable', reason: 'reply-unusable' });
    const identity = first.body.changes[0].identity;
    const body = changeBody(dir, first.body.root.token, identity);
    const detail = await h.post('change', body);
    assert.equal(detail.status, 200);
    assert.deepEqual(detail.body.route, first.body.route);
    assert.equal(detail.body.completeness.complete, false);
    assert.ok(detail.body.completeness.reasons.includes('reply-unusable'));
    assert.equal((await h.post('change', { ...body, token: 'incorrect-root-token-0001' })).status, 409);
    const store = await h.post('changes', { directory: dir, store: 'shared-specs' });
    assert.equal(store.status, 200);
    assert.equal(store.body.root.token, null);
    assert.deepEqual(store.body.changes, []);
    assert.deepEqual(store.body.stores, first.body.stores);
    assert.deepEqual(command.log, []);

    failed = false;
    const before = probes;
    const next = await h.post('changes', { directory: dir, cursor: first.body.next });
    assert.equal(next.status, 200);
    assert.deepEqual(next.body.route, first.body.route);
    assert.deepEqual(next.body.changes.map((c: ChangeSummary) => c.identity.name), names.slice(-1));
    assert.ok(next.body.completeness.reasons.includes('reply-unusable'));
    assert.equal(probes, before, 'a file continuation does not start a probe');
    const mixed = await h.post('changes', { directory: dir, store: 'shared-specs', cursor: first.body.next });
    assert.equal(mixed.status, 409);
    const doc = detail.body.reading.documents.find((entry: DocumentEntry) => entry.path === 'proposal.md');
    const document = await h.post('document', { ...body, document: doc.id });
    assert.equal(document.status, 200);
    assert.match(document.body.text, /# change-/);
    assert.equal((await h.post('document', { ...body, identity: worktree('missing'), document: doc.id })).status, 404);
    const refreshed = await h.post('changes', { directory: dir });
    assert.equal(refreshed.status, 200);
    assert.equal(refreshed.body.route.kind, 'command');
    assert.ok(refreshed.body.next);
    failed = true;
    assert.equal((await h.post('changes', { directory: dir, cursor: refreshed.body.next })).status, 409);
  });
});

// ---------------------------------------------------------------------------------------------
// Concurrency and the request timer
// ---------------------------------------------------------------------------------------------

test('identical reads of one root share one command read; a different read is busy; the slot is freed after', { skip: skipWindows }, async () => {
  const dir = changesRoot(['add-export']);
  const held = deferred();
  const command = fakeCommand(['add-export']);
  const list = command.list.bind(command);
  command.list = async (scope, archived) => { await held.promise; return list(scope, archived); };
  await withService(depsOf({ command }), async h => {
    const a = h.post('changes', { directory: dir }); const b = h.post('changes', { directory: dir });
    await new Promise(resolve => setTimeout(resolve, 50));
    const other = await h.post('changes', { directory: dir, store: 'shared-specs' });
    assert.equal(other.status, 503); assert.deepEqual(other.body, { error: 'busy' });
    held.resolve();
    const [x, y] = await Promise.all([a, b]);
    assert.equal(x.status, 200); assert.equal(y.status, 200); assert.deepEqual(x.body, y.body);
    assert.equal(command.log.filter(entry => entry.startsWith('list:')).length, 1, 'the command was started once for both');
    assert.equal(command.log.filter(entry => entry === 'probe').length, 1);
    assert.equal((await h.post('changes', { directory: dir, store: 'shared-specs' })).status, 200, 'the slot is free again');
    // Another root is never held back by this one.
  });
});

test('a request ends on its own timer, returns what it has and frees the root', { skip: skipWindows }, async () => {
  const dir = changesRoot(['add-export']);
  let hang = true; let aborted = false; let stall = false;
  const command = fakeCommand(['add-export'], {
    async status(scope, name) { if (stall) { await new Promise<void>(resolve => scope.signal.addEventListener('abort', () => resolve())); } return ok(statusFor(name)); },
    async statusAll(scope) { if (hang) { await new Promise<void>(resolve => scope.signal.addEventListener('abort', () => { aborted = true; resolve(); })); } return ok([statusFor('add-export')]); },
  });
  await withService(depsOf({ command }), async h => {
    const started = Date.now();
    const reply = await h.post('changes', { directory: dir });
    assert.ok(Date.now() - started < 2000);
    assert.equal(reply.status, 200); assert.equal(reply.body.completeness.complete, false);
    assert.ok(reply.body.completeness.reasons.includes('request-timed-out'));
    assert.equal(reply.body.route.kind, 'command'); assert.ok(aborted, 'the command was told to stop');
    hang = false;
    assert.equal((await h.post('changes', { directory: dir })).body.completeness.complete, true);
    // The same for a change: the reading is unknown, says why, and is not an error.
    const token = reply.body.root.token;
    stall = true;
    const change = await h.post('change', changeBody(dir, token, worktree('add-export')));
    assert.equal(change.status, 200);
    assert.equal(change.body.reading.stage, 'unknown'); assert.deepEqual(change.body.completeness, { complete: false, reasons: ['request-timed-out'] });
    stall = false;
    assert.equal((await h.post('change', changeBody(dir, token, worktree('add-export')))).body.reading.stage, 'in-progress');
  }, { facade: { requestDeadlineMs: 100 } });
});

// ---------------------------------------------------------------------------------------------
// Evidence: the link table the lookup is given
// ---------------------------------------------------------------------------------------------

const evidenceBody = (dir: string, token: string, identity: ChangeIdentity) => ({ ...changeBody(dir, token, identity), storeId: 'store-1', binding: { sourceId: 'source-1', verified: true } });
const link = { plan: { source: 'source-1', plan: 'p1' }, title: 'Plan', lifecycle: 'active' as const, reportedAt: '2026-01-01T00:00:00.000Z', archived: false, movedWithArchive: true };

test('real evidence links an alias within the priority budget, withholds partial task matches, and rejects a retained capture after rebind', { skip: skipWindows }, async t => {
  const rows = '- [ ] 1.2 Trim notes\n- [ ] 5 retries\n- [ ] retries\n';
  const dir = project({ 'changes/add-export/tasks.md': rows, 'changes/trim-notes/tasks.md': rows });
  const alias = path.join(scratch, `alias-${++counter}`);
  symlinkSync(dir, alias, 'dir');
  const store = new Store(path.join(scratch, `store-${++counter}.sqlite`), { create: true });
  t.after(() => store.close());
  const sourceId = 'source-1';
  store.registerSource({ id: sourceId, configRoot: path.join(scratch, 'config'), dataRoot: path.join(scratch, 'data'), verified: true });
  store.bindReads(sourceId, true);
  const storeId = store.list().storeId;
  const doc = (name: string) => path.join(dir, 'openspec', 'changes', name, 'tasks.md');
  const saved = (file: string): Capture => ({ state: 'captured', path: file, canonicalPath: file, checkedAt: '2026-01-01T00:00:00.000Z', text: rows, hash: digest(rows) });
  const report = (plan: string, directory: string, file: string) => {
    const actor = { sourceId, sessionId: `session-${plan}`, agent: 'build', directory, projectId: 'project-fixture', parentId: null, ancestry: [], verifiedSource: true };
    store.apply({ op: 'start', plan, oid: 'start', rev: 0, title: plan, source: file, items: [
      { id: 'trim', kind: 'task', title: 'Trim notes' },
      { id: 'count', kind: 'task', title: '3 retries' },
    ] }, actor, saved(file));
    return actor;
  };
  report('a-outside-priority', path.join(scratch, 'other'), path.join(dir, 'plan.md'));
  report('b-directory-alone', alias, path.join(dir, 'unrelated.md'));
  const actor = report('z-real-plan', alias, doc('add-export'));
  const evidence = createEvidenceLookup({ store: () => store, limits: { pageSize: 1, firstPassPages: 2, secondPassPages: 1 } });
  await withService(depsOf({ files: createFileRoute(), evidence }), async h => {
    const token = await tokenOf(h, alias);
    const change = async (name: string) => {
      const identity = worktree(name);
      const reply = await h.post('change', changeBody(alias, token, identity));
      assert.equal(reply.status, 200);
      return identity;
    };
    const old = await change('add-export');
    const next = await change('trim-notes');
    const ask = async (identity: ChangeIdentity) => {
      const response = await h.post('evidence', { ...evidenceBody(alias, token, identity), storeId });
      assert.equal(response.status, 200);
      return response.body as EvidenceReply;
    };
    let result = await ask(old);
    assert.deepEqual(result.plans.map(p => p.plan.plan), ['z-real-plan']);
    assert.equal(result.matched.length, 1);
    assert.match(result.matched[0]!.task.text, /Trim notes/);
    assert.deepEqual(result.unmatched.map(u => u.title), ['3 retries']);
    assert.ok(result.completeness.reasons.includes('bound-reached'), 'the wider sweep cannot reach the alias candidate');

    writeFileSync(doc('add-export'), `${rows}- [ ] Clean\u202Eed\n`);
    result = await ask(old);
    assert.deepEqual([result.plans.map(p => p.plan.plan), result.matched, result.unmatched], [['z-real-plan'], [], []]);
    writeFileSync(doc('add-export'), rows);

    store.apply({ op: 'bind', plan: 'z-real-plan', oid: 'failed-rebind', rev: 1, source: doc('trim-notes') }, actor,
      { state: 'denied', path: doc('trim-notes'), checkedAt: '2026-01-02T00:00:00.000Z' });
    assert.equal(store.document(sourceId, 'z-real-plan').text, rows);
    for (const identity of [old, next]) assert.deepEqual((await ask(identity)).plans, []);
    store.apply({ op: 'bind', plan: 'z-real-plan', oid: 'good-rebind', rev: 2, source: doc('trim-notes') }, actor, saved(doc('trim-notes')));
    assert.deepEqual((await ask(old)).plans, []);
    assert.deepEqual((await ask(next)).plans.map(p => p.plan.plan), ['z-real-plan']);

    const writer = new Store(store.file);
    try {
      const candidates = store.openSpecCandidates.bind(store);
      const interleaved = t.mock.method(store, 'openSpecCandidates', (query: Parameters<Store['openSpecCandidates']>[0]) => {
        const result = candidates(query);
        writer.cleanup('archive', { storeId, source: sourceId, plan: 'z-real-plan', rev: 3, cleanupRev: 0, oid: 'archive-during-evidence', active: true });
        return result;
      });
      const suppressed = await ask(next);
      assert.deepEqual([suppressed.plans, suppressed.matched, suppressed.unmatched], [[], [], []]);
      assert.ok(suppressed.completeness.reasons.includes('conflict'));
      interleaved.mock.restore();
      const fresh = await ask(next);
      assert.deepEqual(fresh.plans.map(p => [p.plan.plan, p.archived]), [['z-real-plan', true]]);
    } finally { writer.close(); }
  }, { store });
  assertNoPaths();
});

test('evidence is given complete active names, dated archived names and the full task list', { skip: skipWindows }, async () => {
  const dir = changesRoot(['add-export', 'trim-notes'], ['2026-01-05-fix-typo', 'undated-entry']);
  const files = fakeFiles({
    async readChange(root, identity) {
      return { reading: emptyReading(identity, { tasks: [{ number: 1, text: 'first', textTruncated: false, checked: false, file: 'tasks.md', line: 2, heading: null }], taskFiles: [{ file: 'tasks.md', state: 'read' }] }), completeness: complete };
    },
  });
  const evidence = fakeEvidence({ plans: [link] });
  await withService(depsOf({ files, evidence }), async h => {
    const token = await tokenOf(h, dir);
    const reply = await h.post('evidence', evidenceBody(dir, token, worktree('add-export')));
    assert.equal(reply.status, 200);
    const request = evidence.requests[0]!;
    assert.deepEqual([...request.activeNames].sort(), ['add-export', 'trim-notes']);
    assert.deepEqual(request.archivedNames, ['2026-01-05-fix-typo']);
    assert.deepEqual(request.tasks, [{ file: 'tasks.md', line: 2, text: 'first' }]);
    assert.equal(request.storeId, 'store-1'); assert.equal(request.root.facts.canonicalPath, realpathSync(dir));
    assert.equal(reply.body.completeness.complete, true); assert.equal(reply.body.plans.length, 1);
  });
  assertNoPaths();
});

test('evidence downgrades when a listing or a task read is incomplete, even if the lookup claims completeness', { skip: skipWindows }, async () => {
  const dir = changesRoot(['add-export'], ['2026-01-05-add-export']);
  const task: TaskRow = { number: 1, text: 'first', textTruncated: false, checked: false, file: 'tasks.md', line: 2, heading: null };
  let reading: Partial<ChangeReading> = { tasks: [task], taskFiles: [{ file: 'tasks.md', state: 'read' }] };
  const files = fakeFiles({ async readChange(root, identity) { return { reading: emptyReading(identity, reading), completeness: complete }; } });
  // The reader reports a listing cut at a bound for one folder.
  let cut: string | null = null;
  const real = createConfinedReader();
  const reader: ConfinedReader = {
    ...real,
    async open(directory) {
      const opened = await real.open(directory);
      if (opened.state !== 'ready') return opened;
      const root: ConfinedRoot = {
        ...opened.root, matches: t => opened.root.matches(t), stillCurrent: () => opened.root.stillCurrent(),
        read: (p, l) => opened.root.read(p, l), walk: (p, b) => opened.root.walk(p, b), modifiedAt: (p, f) => opened.root.modifiedAt(p, f),
        async list(relative) {
          const listed = await opened.root.list(relative);
          return cut === relative && listed.state === 'listed' ? { ...listed, complete: false } : listed;
        },
      };
      return { state: 'ready', root };
    },
  };
  const dishonest = fakeEvidence({ plans: [link, { ...link, plan: { source: 'source-1', plan: 'p2' }, movedWithArchive: false }], matched: [{ task: { file: 'tasks.md', line: 2, text: 'first' }, plan: link.plan, status: 'done', reporter: null, since: null, assignee: null, blocker: null }], completeness: complete });
  await withService(depsOf({ reader, files, evidence: dishonest }), async h => {
    const token = await tokenOf(h, dir);
    const identity = worktree('add-export');
    // Baseline: everything complete, nothing dropped.
    let reply = await h.post('evidence', evidenceBody(dir, token, identity));
    assert.equal(reply.body.completeness.complete, true); assert.equal(reply.body.plans.length, 2);
    assert.deepEqual(dishonest.requests.at(-1)!.tasks.length, 1);

    // An active listing that is cut: a link inferred from the listings (a move) is not kept and the reply is incomplete.
    cut = 'changes';
    reply = await h.post('evidence', evidenceBody(dir, token, identity));
    assert.equal(reply.status, 200); assert.equal(reply.body.completeness.complete, false);
    assert.ok(reply.body.completeness.reasons.includes('bound-reached'));
    assert.deepEqual(reply.body.plans.map((p: { plan: { plan: string } }) => p.plan.plan), ['p2'], 'the inferred move was dropped');
    assert.deepEqual(reply.body.matched, [], 'matches of a dropped link are dropped');

    // An archive listing that is cut: an active change's links cannot rule out a second owner, so none is kept.
    cut = 'changes/archive';
    reply = await h.post('evidence', evidenceBody(dir, token, identity));
    assert.equal(reply.body.completeness.complete, false); assert.deepEqual(reply.body.plans, []);

    // A task file that was not read: no task text is offered for matching, and the reply is incomplete.
    cut = null;
    reading = { tasks: [task], taskFiles: [{ file: 'tasks.md', state: 'not-read', reason: 'file-unreadable' }], taskCounts: { tracking: 'tracked', checked: 0, total: null, exact: false } };
    reply = await h.post('evidence', evidenceBody(dir, token, identity));
    assert.deepEqual(dishonest.requests.at(-1)!.tasks, []);
    assert.equal(reply.body.completeness.complete, false); assert.ok(reply.body.completeness.reasons.includes('file-unreadable'));

    // Task text that was shortened cannot be matched.
    reading = { tasks: [{ ...task, textTruncated: true }], taskFiles: [{ file: 'tasks.md', state: 'read' }] };
    reply = await h.post('evidence', evidenceBody(dir, token, identity));
    assert.deepEqual(dishonest.requests.at(-1)!.tasks, []); assert.equal(reply.body.completeness.complete, false);
  });
});

test('evidence: refusals of the lookup pass through, an absent lookup is its own answer', { skip: skipWindows }, async () => {
  const dir = changesRoot(['add-export']);
  await withService(depsOf({ evidence: null }), async h => {
    const token = await tokenOf(h, dir);
    const reply = await h.post('evidence', evidenceBody(dir, token, worktree('add-export')));
    assert.equal(reply.status, 200);
    assert.equal(reply.body.available, false); assert.equal(reply.body.reason, 'store-unavailable'); assert.equal(reply.body.completeness.complete, false);
  });
});

// ---------------------------------------------------------------------------------------------
// Nothing is started and no folder is created
// ---------------------------------------------------------------------------------------------

const PROCESS_ENTRY_POINTS = ['spawn', 'spawnSync', 'exec', 'execSync', 'execFile', 'execFileSync', 'fork'] as const;
const FOLDER_ENTRY_POINTS = ['mkdirSync', 'mkdtempSync', 'mkdir', 'mkdtemp'] as const;

/** Observe every child-process entry point and every folder-creating call (the callback, sync and promise forms) while `run` runs. */
async function observed(t: { mock: { method: (...args: any[]) => any } }, run: () => Promise<void>): Promise<string[]> {
  const calls: string[] = [];
  const mocks: { mock: { restore(): void } }[] = [];
  for (const name of PROCESS_ENTRY_POINTS) mocks.push(t.mock.method(childProcess, name, (() => { calls.push(`process:${name}`); throw new Error('observed'); }) as never));
  for (const name of FOLDER_ENTRY_POINTS) mocks.push(t.mock.method(fs, name, (() => { calls.push(`folder:${name}`); throw new Error('observed'); }) as never));
  for (const name of ['mkdir', 'mkdtemp'] as const) mocks.push(t.mock.method(fs.promises, name, (async () => { calls.push(`folder:promises.${name}`); throw new Error('observed'); }) as never));
  syncBuiltinESMExports();
  try { await run(); } finally { for (const m of mocks) m.mock.restore(); syncBuiltinESMExports(); }
  return calls;
}

test('health, Setup, a plan list, a plan detail and the routes with non-starting readers start nothing and create no folder', { skip: skipWindows }, async t => {
  const dir = changesRoot(['add-export'], ['2026-01-05-fix-typo']);
  const root = path.join(scratch, `side-effects-${++counter}`); mkdirSync(root, { mode: 0o700 });
  const store = new Store(path.join(root, 'progress.sqlite'), { create: true });
  const source = { id: 'source-1', configRoot: root, dataRoot: root, verified: true };
  store.registerSource(source); store.bindReads(source.id, true);
  store.apply({ op: 'start', plan: 'plan-1', oid: 'start', rev: 0, title: 'Synthetic plan', items: [{ id: 'task-1', title: 'First', kind: 'task' }] },
    { sourceId: source.id, sessionId: 'S', agent: 'synthetic', directory: '/synthetic/alpha', projectId: 'alpha', parentId: null, ancestry: [], verifiedSource: true });
  const payload = { plugin: 'export default {id:"fixture",setup(){}}', guidance: 'Synthetic fixture', removal: '// unused', version: '0.2.2' };
  const setup = new SetupController(path.join(root, 'binding.json'), () => payload, undefined, { platform: 'linux', env: { HOME: path.join(root, 'home') }, uid: process.getuid?.() });
  const files = fakeFiles({ async listChanges() { return { changes: [summaryFor(worktree('add-export'))], next: null, completeness: complete }; } });
  const command = fakeCommand(['add-export']);
  const evidence = fakeEvidence();
  try {
    await withService(depsOf({ files, command, evidence }), async h => {
      const token = await tokenOf(h, dir);
      const identity = worktree('add-export');
      await withService(depsOf({ files, command, evidence }), async plans => {
        const calls = await observed(t, async () => {
          assert.equal((await h.get('/health')).status, 200);
          assert.equal((await h.get('/v1/setup')).status, 200);
          assert.equal((await plans.get('/health')).status, 200);
          assert.equal((await plans.get('/v1/plans?source=source-1')).status, 200);
          assert.equal((await plans.get('/v1/plan?source=source-1&plan=plan-1')).status, 200);
          assert.equal((await h.post('changes', { directory: dir })).status, 200);
          assert.equal((await h.post('changes', { directory: dir, archived: true })).status, 200);
          assert.equal((await h.post('change', changeBody(dir, token, identity))).status, 200);
          assert.equal((await h.post('document', { ...changeBody(dir, token, identity), document: 'd1' })).status, 200);
          assert.equal((await h.post('evidence', evidenceBody(dir, token, identity))).status, 200);
          assert.equal((await h.post('changes', { directory: path.join(dir, 'missing') })).status, 200);
        });
        assert.deepEqual(calls, []);
      }, { store });

      // Control: the observation does see a fake that starts a process or creates a folder.
      const spawning = fakeFiles({ async listChanges() { childProcess.spawnSync('true'); return { changes: [], next: null, completeness: complete }; } });
      const creating = fakeFiles({ async listChanges() { fs.mkdirSync(path.join(scratch, 'created-by-a-fake')); return { changes: [], next: null, completeness: complete }; } });
      for (const [fake, expected] of [[spawning, 'process:spawnSync'], [creating, 'folder:mkdirSync']] as const) {
        await withService(depsOf({ files: fake }), async inner => {
          const seenCalls = await observed(t, async () => { await inner.post('changes', { directory: dir }); });
          assert.ok(seenCalls.includes(expected), `${expected} observed`);
        });
      }
    }, { setup, store });
  } finally { setup.close(); store.close(); }
});

test('the facade module names no file-system, path or process module and imports no process API', () => {
  const source = readFileSync(new URL('../../service/openspec-read.ts', import.meta.url), 'utf8');
  const imports = [...source.matchAll(/from\s+['"]([^'"]+)['"]/g)].map(match => match[1]!);
  for (const name of imports) assert.ok(!/^(?:node:)?(?:fs|fs\/promises|path|child_process|worker_threads|os)$/.test(name), name);
  assert.ok(!/\b(?:spawn|execFile|fork|Worker)\b/.test(source.replace(/\/\/.*$/gm, '')), 'no process or worker API is named');
  assert.ok(jsonBytes(imports) > 0);
});

test('no reply of this file named a path', () => {
  assert.ok(seen.length > 20);
  assertNoPaths();
});

// ---------------------------------------------------------------------------------------------
// Review fixes: partial pages, document-walk gaps, flight keys, membership, versions, timers
// ---------------------------------------------------------------------------------------------

/** The real reader, with the listing of one folder replaced. */
function readerWithListing(override: (relative: string, listed: Awaited<ReturnType<ConfinedRoot['list']>>) => Awaited<ReturnType<ConfinedRoot['list']>>): ConfinedReader {
  const real = createConfinedReader();
  return {
    ...real,
    async open(directory) {
      const opened = await real.open(directory);
      if (opened.state !== 'ready') return opened;
      const inner = opened.root;
      const root: ConfinedRoot = {
        token: inner.token, facts: inner.facts, matches: t => inner.matches(t), stillCurrent: () => inner.stillCurrent(),
        read: (p, l) => inner.read(p, l), walk: (p, b) => inner.walk(p, b), modifiedAt: (p, f) => inner.modifiedAt(p, f), list: async relative => override(relative, await inner.list(relative)),
      };
      return { state: 'ready', root };
    },
  };
}

test('one failed apply, or a partial summary, makes the whole page incomplete', { skip: skipWindows }, async () => {
  const dir = changesRoot(['add-export', 'trim-notes']);
  const command = fakeCommand(['add-export', 'trim-notes'], {
    async apply(scope, name) { return name === 'trim-notes' ? { ok: false, outcome: 'failed', reason: 'command-failed' } : ok(applyFor(name)); },
  });
  await withService(depsOf({ command }), async h => {
    const reply = await h.post('changes', { directory: dir });
    assert.equal(reply.status, 200);
    assert.equal(reply.body.completeness.complete, false); assert.ok(reply.body.completeness.reasons.includes('command-failed'));
    const row = reply.body.changes.find((c: ChangeSummary) => c.identity.name === 'trim-notes');
    assert.equal(row.stage, 'unknown'); assert.deepEqual(row.gaps.map((g: { reason: string }) => g.reason), ['command-failed']);
  });
  const partial = fakeFiles({ async listChanges() { return { changes: [{ ...summaryFor(worktree('add-export')), gaps: [{ reason: 'file-unreadable', file: 'changes/add-export/tasks.md' }] }], next: null, completeness: complete }; } });
  await withService(depsOf({ files: partial }), async h => {
    const reply = await h.post('changes', { directory: dir });
    assert.deepEqual(reply.body.completeness, { complete: false, reasons: ['file-unreadable'] });
  });
});

test('a command reading carries the gaps of the document walk, and a change that vanished is not an empty walk', { skip: skipWindows }, async () => {
  const dir = changesRoot(['add-export']);
  let mode: 'linked' | 'gone' | 'schema' = 'linked';
  const files = fakeFiles({
    async readChange(root, identity) {
      if (mode === 'gone') return null;
      const gaps = mode === 'linked'
        ? [{ reason: 'file-linked' as const, file: 'changes/add-export/specs/link.md' }, { reason: 'path-refused' as const }]
        : [{ reason: 'schema-not-default' as const }];
      return { reading: emptyReading(identity, { gaps, documents: [{ id: 'd1', path: 'proposal.md', kind: 'proposal', capability: null, artifact: null, state: 'listed' }] }), completeness: { complete: false, reasons: gaps.map(g => g.reason) } };
    },
  });
  await withService(depsOf({ files, command: fakeCommand(['add-export']) }), async h => {
    const token = await tokenOf(h, dir);
    const id = changeBody(dir, token, worktree('add-export'));
    const linked = await h.post('change', id);
    assert.equal(linked.status, 200); assert.equal(linked.body.route.kind, 'command');
    assert.equal(linked.body.completeness.complete, false);
    assert.ok(linked.body.completeness.reasons.includes('file-linked') && linked.body.completeness.reasons.includes('path-refused'));
    assert.deepEqual(linked.body.reading.documents.map((d: { id: string }) => d.id), ['d1']);
    mode = 'gone';
    const gone = await h.post('change', id);
    assert.equal(gone.status, 200); assert.equal(gone.body.completeness.complete, false); assert.ok(gone.body.completeness.reasons.includes('file-unreadable'));
    // The file route's schema facts do not apply to a reading the command made.
    mode = 'schema';
    const schema = await h.post('change', id);
    assert.equal(schema.body.completeness.complete, true); assert.deepEqual(schema.body.reading.gaps, []);
  });
});

test('a stale token never joins or waits on a read that holds a valid one; a replaced root never joins the old read', { skip: skipWindows }, async () => {
  const dir = changesRoot(['add-export']);
  const held = deferred();
  const command = fakeCommand(['add-export']);
  const status = command.status.bind(command);
  let hold = false;
  command.status = async (scope, name) => { if (hold) await held.promise; return status(scope, name); };
  await withService(depsOf({ command }), async h => {
    const token = await tokenOf(h, dir);
    const body = changeBody(dir, token, worktree('add-export'));
    hold = true;
    const valid = h.post('change', body);
    await new Promise(resolve => setTimeout(resolve, 50));
    const joined = h.post('change', body);
    const stale = await h.post('change', changeBody(dir, 'A'.repeat(43), worktree('add-export')));
    assert.equal(stale.status, 409, 'conflict at once, not busy and not the valid read');
    const staleDocument = await h.post('document', { ...changeBody(dir, 'A'.repeat(43), worktree('add-export')), document: 'd1' });
    assert.equal(staleDocument.status, 409);
    held.resolve();
    const [a, b] = await Promise.all([valid, joined]);
    assert.equal(a.status, 200); assert.deepEqual(a.body, b.body);
    assert.equal(command.log.filter(entry => entry === 'status:add-export').length, 1);
  });
  // A list read of one folder, then the folder is replaced while the read still runs: the same request is a different read.
  const hold2 = deferred();
  const slow = fakeCommand(['add-export']);
  const list = slow.list.bind(slow);
  let block = false;
  slow.list = async (scope, archived) => { if (block) await hold2.promise; return list(scope, archived); };
  await withService(depsOf({ command: slow }), async h => {
    await tokenOf(h, dir);
    block = true;
    const first = h.post('changes', { directory: dir });
    await new Promise(resolve => setTimeout(resolve, 50));
    renameSync(dir, `${dir}-old`); mkdirSync(path.join(dir, 'openspec/changes/add-export'), { recursive: true });
    const second = await h.post('changes', { directory: dir });
    assert.equal(second.status, 503); assert.deepEqual(second.body, { error: 'busy' });
    hold2.resolve(); await first;
  });
});

test('a store document read is keyed by its token', { skip: skipWindows }, async () => {
  const dir = changesRoot(['add-export']);
  const storeDir = changesRoot(['trim-notes']);
  const reader = createConfinedReader();
  const stores = [{ id: 'shared-specs', root: await reader.open(storeDir) }] as ServiceOnlyStore[];
  const held = deferred(); let hold = false;
  const command = fakeCommand(['add-export'], { async stores() { if (hold) await held.promise; return ok(stores); } });
  await withService(depsOf({ reader, command }), async h => {
    const chosen = await h.post('changes', { directory: dir, store: 'shared-specs' });
    const identity: ChangeIdentity = { origin: { kind: 'store', storeId: 'shared-specs' }, name: 'trim-notes', archive: null };
    hold = true;
    const valid = h.post('document', { ...changeBody(dir, chosen.body.root.token, identity), document: 'd1' });
    await new Promise(resolve => setTimeout(resolve, 50));
    const other = await h.post('document', { ...changeBody(dir, 'A'.repeat(43), identity), document: 'd1' });
    assert.equal(other.status, 503); assert.deepEqual(other.body, { error: 'busy' });
    held.resolve();
    assert.equal((await valid).status, 200);
  });
});

test('without the service\'s own listing no name of the command goes any further', { skip: skipWindows }, async () => {
  const dir = changesRoot(['add-export']);
  const reader = readerWithListing((relative, listed) => (relative === 'changes' ? { state: 'not-read', reason: 'file-unreadable' } : listed));
  const command = fakeCommand(['add-export']);
  await withService(depsOf({ reader, command }), async h => {
    const reply = await h.post('changes', { directory: dir });
    assert.equal(reply.status, 200); assert.deepEqual(reply.body.changes, []);
    assert.deepEqual(reply.body.completeness, { complete: false, reasons: ['file-unreadable'] });
    assert.deepEqual(command.names, []); assert.deepEqual(command.log, ['probe', 'stores'], 'no command that reads the root was started');
    // A change read states the route the read really had, even when it ends early.
    const token = reply.body.root.token;
    const early = await h.post('change', changeBody(dir, token, worktree('add-export')));
    assert.equal(early.status, 200);
    assert.deepEqual(early.body.route, { kind: 'command', reason: null, version: '2.2.0', limitedToDefaultSchema: false });
    assert.deepEqual(early.body.completeness, { complete: false, reasons: ['file-unreadable'] });
  });
});

test('a version that is not a plain tested release is never put in a reply as the command route', { skip: skipWindows }, async () => {
  const dir = changesRoot(['add-export']);
  let version = '9.9.9';
  const command = fakeCommand(['add-export'], { async probe() { return ok({ version }); } });
  await withService(depsOf({ command }), async h => {
    assert.deepEqual((await h.post('changes', { directory: dir })).body.route, { kind: 'file', reason: 'version-not-tested', version: '9.9.9', limitedToDefaultSchema: true });
    for (const odd of ['2.2.0-beta', '2.2.0\nx', '/home/someone/openspec', '2.2']) {
      version = odd;
      const reply = await h.post('changes', { directory: dir });
      assert.deepEqual(reply.body.route, { kind: 'file', reason: 'version-not-plain', version: null, limitedToDefaultSchema: true }, odd);
    }
    assert.deepEqual(command.log, [], 'nothing was run after an unusable version');
  });
  assertNoPaths();
});

test('no command is started once the request\'s timer has ended', { skip: skipWindows }, async () => {
  const dir = changesRoot(['add-export']);
  const command = fakeCommand(['add-export'], {
    async list(scope) { await new Promise<void>(resolve => scope.signal.addEventListener('abort', () => resolve())); return ok([{ name: 'add-export', tasks: null }]); },
  });
  await withService(depsOf({ command }), async h => {
    const reply = await h.post('changes', { directory: dir });
    assert.ok(reply.body.completeness.reasons.includes('request-timed-out'));
    await new Promise(resolve => setTimeout(resolve, 100));
    assert.ok(!command.log.some(entry => entry.startsWith('statusAll')), 'the work after the abort was not started');
    assert.ok(!command.log.some(entry => entry.startsWith('apply')));
  }, { facade: { requestDeadlineMs: 60 } });
});

test('the request deadline wins over a late version failure without starting a file fallback', { skip: skipWindows }, async () => {
  const dir = changesRoot(['add-export']);
  const finished = deferred();
  const files = fakeFiles();
  const command = fakeCommand([], {
    async probe(_root, signal) {
      await new Promise<void>(resolve => signal!.addEventListener('abort', () => resolve(), { once: true }));
      finished.resolve();
      return { ok: false, outcome: 'failed', reason: 'command-timed-out' };
    },
  });
  await withService(depsOf({ files, command }), async h => {
    const reply = await h.post('changes', { directory: dir });
    await finished.promise;
    assert.equal(reply.status, 200);
    assert.notEqual(reply.body.route.reason, 'version-check-failed');
    assert.deepEqual(reply.body.completeness, { complete: false, reasons: ['request-timed-out'] });
    assert.deepEqual(files.calls, []);
  }, { facade: { requestDeadlineMs: 80 } });
});

test('a timed-out store read states the store root\'s token', { skip: skipWindows }, async () => {
  const dir = changesRoot(['add-export']);
  const storeDir = changesRoot(['trim-notes']);
  const reader = createConfinedReader();
  const stores = [{ id: 'shared-specs', root: await reader.open(storeDir) }] as ServiceOnlyStore[];
  let hang = false;
  const command = fakeCommand(['add-export'], {
    async stores() { return ok(stores); },
    async list(scope) { if (hang) await new Promise<void>(resolve => scope.signal.addEventListener('abort', () => resolve())); return ok([{ name: 'trim-notes', tasks: null }]); },
    async statusAll() { return ok([statusFor('trim-notes')]); },
  });
  await withService(depsOf({ reader, command }), async h => {
    const first = await h.post('changes', { directory: dir, store: 'shared-specs' });
    const storeToken = first.body.root.token;
    assert.notEqual(storeToken, (await h.post('changes', { directory: dir })).body.root.token);
    hang = true;
    const timed = await h.post('changes', { directory: dir, store: 'shared-specs' });
    assert.ok(timed.body.completeness.reasons.includes('request-timed-out'));
    assert.equal(timed.body.root.token, storeToken);
  }, { facade: { requestDeadlineMs: 80 } });
});

test('a page trimmed to the budget continues after the last summary kept', { skip: skipWindows }, async () => {
  const names = Array.from({ length: 8 }, (_, i) => `change-${i}`);
  const dir = changesRoot(names);
  const command = fakeCommand(names);
  await withService(depsOf({ command }), async h => {
    const first = await h.post('changes', { directory: dir });
    assert.ok(first.body.changes.length > 0 && first.body.changes.length < 8);
    assert.equal(first.body.completeness.complete, false); assert.ok(first.body.completeness.reasons.includes('budget-reached'));
    assert.ok(first.body.next && first.body.next.startsWith('c1.'));
    const second = await h.post('changes', { directory: dir, cursor: first.body.next });
    assert.equal(second.body.changes[0].identity.name, names[first.body.changes.length]);
    const seenNames = [...first.body.changes, ...second.body.changes].map((c: ChangeSummary) => c.identity.name);
    assert.deepEqual(seenNames, names.slice(0, seenNames.length), 'nothing was skipped between the pages');
  }, { facade: { replyBytes: 1500 } });
});

test('evidence: an absent lookup runs no command; any gap of the reading withholds the tasks and keeps its cause', { skip: skipWindows }, async () => {
  const dir = changesRoot(['add-export']);
  const command = fakeCommand(['add-export']);
  await withService(depsOf({ command, evidence: null }), async h => {
    const token = await tokenOf(h, dir);
    const before = command.log.length;
    const reply = await h.post('evidence', evidenceBody(dir, token, worktree('add-export')));
    assert.equal(reply.body.available, false);
    assert.equal(command.log.length, before, 'no command ran for an evidence read that cannot be answered');
    assert.equal((await h.post('evidence', evidenceBody(dir, 'A'.repeat(43), worktree('add-export')))).status, 409);
  });
  const task: TaskRow = { number: 1, text: 'first', textTruncated: false, checked: false, file: 'tasks.md', line: 2, heading: null };
  const files = fakeFiles({ async readChange(root, identity) { return { reading: emptyReading(identity, { tasks: [task], taskFiles: [{ file: 'tasks.md', state: 'read' }], gaps: [{ reason: 'schema-unresolved' }] }), completeness: { complete: false, reasons: ['schema-unresolved'] } }; } });
  const lookup = fakeEvidence();
  await withService(depsOf({ files, evidence: lookup }), async h => {
    const token = await tokenOf(h, dir);
    const reply = await h.post('evidence', evidenceBody(dir, token, worktree('add-export')));
    assert.deepEqual(lookup.requests[0]!.tasks, []);
    assert.equal(reply.body.completeness.complete, false); assert.ok(reply.body.completeness.reasons.includes('schema-unresolved'));
  });
});

// ---------------------------------------------------------------------------------------------
// The facade over the file route that ships (service/openspec-files.ts), on corpus roots and no fakes
// ---------------------------------------------------------------------------------------------

test('a document the file route lists and cannot read is an incomplete reply with its reason, never a page or a miss', { skip: skipWindows }, async () => {
  const dir = changesRoot(['add-export']);
  const listed: ChangeReading['documents'] = [{ id: 'doc-design', path: 'design.md', kind: 'design', capability: null, artifact: null, state: 'not-read', reason: 'file-oversized' }];
  const files = fakeFiles({
    async readChange(root, identity) { return { reading: emptyReading(identity, { documents: listed }), completeness: complete }; },
    async readDocumentDetailed(root, identity, id) {
      if (id === 'doc-design') return { state: 'not-read', reason: 'file-oversized' };
      if (id === 'doc-odd') return { state: 'not-read', reason: 'a-reason-nobody-defined' as 'file-oversized' };
      return { state: 'unknown' };
    },
  });
  await withService(depsOf({ files }), async h => {
    const token = await tokenOf(h, dir);
    const base = changeBody(dir, token, worktree('add-export'));
    const reply = await h.post('document', { ...base, document: 'doc-design' });
    assert.equal(reply.status, 200);
    assert.deepEqual(reply.body, { id: 'doc-design', path: 'design.md', text: '', next: null, shortened: false, completeness: { complete: false, reasons: ['file-oversized'] } });
    assert.equal((await h.post('document', { ...base, document: 'doc-missing' })).status, 404);
    // A reason outside the contract is not passed on.
    assert.equal((await h.post('document', { ...base, document: 'doc-odd' })).status, 503);
  });
  assertNoPaths();
});

test('task counts of the file route keep their three shapes and never claim an exact total they do not have', { skip: skipWindows }, async () => {
  const dir = changesRoot(['add-export']);
  const shapes: ChangeSummary['tasks'][] = [
    { tracking: 'not-written', checked: 0, total: null, exact: true },
    { tracking: 'tracked', checked: 0, total: null, exact: false },
    { tracking: 'unknown', checked: 0, total: null, exact: false },
    { tracking: 'tracked', checked: 1, total: 2, exact: true },
    // Not a shape of either route: a lower bound that says it is exact.
    { tracking: 'tracked', checked: 0, total: null, exact: true },
  ];
  const files = fakeFiles({ async listChanges() { return { changes: shapes.map((tasks, i) => ({ ...summaryFor(worktree(`change-${i}`)), tasks })), next: null, completeness: complete }; } });
  await withService(depsOf({ files }), async h => {
    const reply = await h.post('changes', { directory: dir });
    assert.deepEqual(reply.body.changes.map((c: ChangeSummary) => c.tasks), [...shapes.slice(0, 4), { tracking: 'tracked', checked: 0, total: null, exact: false }]);
  });
});

test('over the real file route: list, change, archived change, documents, a document that cannot be read', { skip: skipWindows }, async () => {
  const copy = copyRoot('basic', scratch, [], `integration-${++counter}`);
  // A listed document that is too large to open (its state in the change stays listed until it is opened), and a task file too large to count.
  applyCondition(copy, { kind: 'oversized', file: 'openspec/changes/add-export/design.md' });
  applyCondition(copy, { kind: 'oversized', file: 'openspec/changes/trim-notes/tasks.md' });
  roots.push(copy.root);
  await withService(depsOf({ files: createFileRoute() }), async h => {
    const list = await h.post('changes', { directory: copy.root });
    assert.equal(list.status, 200);
    assert.deepEqual(list.body.changes.map((c: ChangeSummary) => [c.identity.name, c.identity.archive]), [['add-export', null], ['outline-only', null], ['trim-notes', null]]);
    assert.equal(list.body.route.kind, 'file');
    const byName = new Map<string, ChangeSummary>(list.body.changes.map((c: ChangeSummary) => [c.identity.name, c]));
    assert.deepEqual(byName.get('add-export')!.tasks, { tracking: 'tracked', checked: 2, total: 4, exact: true });
    assert.deepEqual(byName.get('outline-only')!.tasks, { tracking: 'not-written', checked: 0, total: null, exact: true });
    // The task file that could not be read is a lower bound with that change's gap, and makes the page incomplete with the reason.
    assert.deepEqual(byName.get('trim-notes')!.tasks, { tracking: 'tracked', checked: 0, total: null, exact: false });
    assert.ok(byName.get('trim-notes')!.gaps.some(g => g.reason === 'file-oversized'));
    assert.notEqual(byName.get('trim-notes')!.stage, 'complete');
    assert.equal(list.body.completeness.complete, false); assert.ok(list.body.completeness.reasons.includes('file-oversized'));
    const token = list.body.root.token;

    // Archived entries: the change name without its date, and the entry as the archive.
    const archived = await h.post('changes', { directory: copy.root, archived: true });
    assert.deepEqual(archived.body.changes.map((c: ChangeSummary) => [c.identity.name, c.identity.archive]), [['retire-old-format', '2026-01-10-retire-old-format'], ['fix-typo', '2026-01-05-fix-typo']], 'the newest archive date first');
    assert.equal(archived.body.next, null);

    const change = await h.post('change', changeBody(copy.root, token, worktree('add-export')));
    assert.equal(change.status, 200);
    assert.equal(change.body.reading.tasks.length, 4);
    assert.deepEqual(change.body.reading.taskCounts, { tracking: 'tracked', checked: 2, total: 4, exact: true });
    const documents: ChangeReading['documents'] = change.body.reading.documents;
    const design = documents.find(d => d.path === 'design.md')!;
    assert.equal(design.state, 'listed', 'the size is found out when the document is opened');

    const old = await h.post('change', changeBody(copy.root, token, worktree('fix-typo', '2026-01-05-fix-typo')));
    assert.equal(old.status, 200); assert.equal(old.body.reading.stage, 'archived'); assert.equal(old.body.reading.identity.archive, '2026-01-05-fix-typo');
    assert.equal((await h.post('change', changeBody(copy.root, token, worktree('fix-typo', '2026-01-99-fix-typo')))).status, 404);

    const base = changeBody(copy.root, token, worktree('add-export'));
    const proposal = documents.find(d => d.path === 'proposal.md')!;
    const page = await h.post('document', { ...base, document: proposal.id });
    assert.equal(page.status, 200); assert.ok(page.body.text.length > 0); assert.equal(page.body.completeness, undefined);
    const notRead = await h.post('document', { ...base, document: design.id });
    assert.equal(notRead.status, 200);
    assert.deepEqual(notRead.body, { id: design.id, path: 'design.md', text: '', next: null, shortened: false, completeness: { complete: false, reasons: ['file-oversized'] } });
    assert.equal((await h.post('document', { ...base, document: 'no-such-document' })).status, 404);
    assert.equal((await h.post('document', { ...base, document: proposal.id, cursor: 'not-a-cursor' })).status, 404);
    const archivedDoc = old.body.reading.documents.find((d: { path: string }) => d.path === 'proposal.md');
    assert.equal((await h.post('document', { ...changeBody(copy.root, token, worktree('fix-typo', '2026-01-05-fix-typo')), document: archivedDoc.id })).status, 200);
  });
  assertNoPaths();
});

test('over the real file route: a listing cut at the bound says so, and its continuation is the route\'s own', { skip: skipWindows }, async () => {
  const dir = project();
  const count = OPENSPEC_LIMITS.walkEntries + 5;
  for (let i = 0; i < count; i++) mkdirSync(path.join(dir, 'openspec', 'changes', `change-${String(i).padStart(4, '0')}`), { recursive: true });
  setFixedTimes(dir);
  await withService(depsOf({ files: createFileRoute() }), async h => {
    roots.push(dir);
    const first = await h.post('changes', { directory: dir });
    assert.equal(first.status, 200);
    assert.equal(first.body.changes.length, OPENSPEC_LIMITS.activeChangesPerPage);
    assert.equal(first.body.completeness.complete, false); assert.ok(first.body.completeness.reasons.includes('bound-reached'));
    assert.ok(isListCursor(first.body.next), 'the route\'s own continuation');
    const second = await h.post('changes', { directory: dir, cursor: first.body.next });
    assert.equal(second.status, 200);
    const names = [...first.body.changes, ...second.body.changes].map((c: ChangeSummary) => c.identity.name);
    assert.equal(new Set(names).size, names.length, 'no change is listed twice');
    assert.equal(names.length, 2 * OPENSPEC_LIMITS.activeChangesPerPage);
    assert.deepEqual(names, [...names].sort());
    // A continuation that is not the route's own is refused before the route is asked.
    assert.equal((await h.post('changes', { directory: dir, cursor: 'garbage' })).status, 400);
  });
});

// ---------------------------------------------------------------------------------------------
// Review fixes: files past the read limit, an oversized shell, a fallback continuation, one timer for evidence
// ---------------------------------------------------------------------------------------------

test('task files past the read limit are a stated bound, and an unavailable one beyond it keeps the counts from being exact', { skip: skipWindows }, async () => {
  const count = OPENSPEC_LIMITS.filesPerChange + 1;
  const names = Array.from({ length: count }, (_, i) => `tasks-${String(i).padStart(3, '0')}.md`);
  const tree: Record<string, string> = { 'changes/add-export/proposal.md': '# add-export\n' };
  for (const name of names.slice(0, OPENSPEC_LIMITS.filesPerChange)) tree[`changes/add-export/${name}`] = '- [x] one\n';
  const dir = project(tree);
  const unavailable = names[count - 1]!;
  const command = fakeCommand(['add-export'], {
    async apply(scope, name) { return ok(applyFor(name, { progress: { total: 2, complete: 1 }, trackedFiles: names, unavailableFiles: [unavailable], tasks: [{ number: 1, text: 'one', checked: true, file: names[0]!, line: 1 }] })); },
  });
  const lookup = fakeEvidence({ completeness: complete });
  await withService(depsOf({ command, evidence: lookup }), async h => {
    const token = await tokenOf(h, dir);
    const change = await h.post('change', changeBody(dir, token, worktree('add-export')));
    assert.equal(change.status, 200);
    assert.equal(change.body.reading.taskCounts.exact, false, 'the file beyond the cut that could not be read is not forgotten');
    assert.equal(change.body.reading.taskCounts.total, null);
    assert.equal(change.body.completeness.complete, false); assert.ok(change.body.completeness.reasons.includes('bound-reached'));
    assert.equal(change.body.reading.stage, 'unknown');
    const reply = await h.post('evidence', evidenceBody(dir, token, worktree('add-export')));
    assert.equal(reply.status, 200);
    assert.deepEqual(lookup.requests.at(-1)!.tasks, [], 'no task is matched by text from a reading that did not see every file');
    assert.equal(reply.body.completeness.complete, false);
  });
});

test('a change whose lists alone exceed the reply budget is trimmed, marked incomplete and never refused as too large', { skip: skipWindows }, async () => {
  const dir = changesRoot(['add-export']);
  const ids = Array.from({ length: 5000 }, (_, i) => `${String(i).padStart(5, '0')}-${'x'.repeat(120)}`);
  const command = fakeCommand(['add-export'], { async status(scope, name) { return ok(statusFor(name, { applyRequires: ids, artifacts: [] })); } });
  await withService(depsOf({ command }), async h => {
    const token = await tokenOf(h, dir);
    const reply = await h.post('change', changeBody(dir, token, worktree('add-export')));
    assert.equal(reply.status, 200);
    assert.ok(Buffer.byteLength(JSON.stringify(reply.body)) <= OPENSPEC_LIMITS.replyBytes, 'the serialised reply fits');
    assert.equal(reply.body.completeness.complete, false); assert.ok(reply.body.completeness.reasons.includes('budget-reached'));
    assert.ok(reply.body.reading.applyRequires.length < ids.length);
    assert.ok(reply.body.reading.applyMissing.length < ids.length);
  });
  // A budget smaller than the shell of the reading can hold leaves a minimal incomplete reading, still not an error.
  await withService(depsOf({ command }), async h => {
    const token = await tokenOf(h, dir);
    const reply = await h.post('change', changeBody(dir, token, worktree('add-export')));
    assert.equal(reply.status, 200);
    assert.ok(Buffer.byteLength(JSON.stringify(reply.body)) <= 4 * 1024);
    assert.equal(reply.body.completeness.complete, false);
  }, { facade: { replyBytes: 4 * 1024 } });
});

test('budgeted apply and file lists keep consistent facts, and a row can outlive its task file entry', { skip: skipWindows }, async () => {
  const dir = changesRoot(['add-export']);
  const ids = Array.from({ length: 96 }, (_, i) => `a${i}-${'x'.repeat(100)}`);
  const taskFiles = Array.from({ length: 50 }, (_, i) => ({ file: `${'a'.repeat(180)}-${i}.md`, state: 'read' as const }));
  const row: TaskRow = { number: 1, file: taskFiles.at(-1)!.file, line: 1, text: 'Do the work', textTruncated: false, checked: false, heading: null };
  const files = fakeFiles({ async readChange(root, identity) {
    return { completeness: complete, reading: emptyReading(identity, {
      stage: 'planning', artifacts: ids.map((id, i) => ({ id, status: i < 20 ? 'done' : 'ready', requires: [], missing: [] })),
      artifactCounts: { done: 20, total: ids.length, skipped: 0, exact: true }, applyRequires: ids, applyMissing: ids.slice(20),
      taskFiles, tasks: [row], taskCounts: { tracking: 'tracked', checked: 0, total: 1, exact: true },
    }) };
  } });
  await withService(depsOf({ files }), async h => {
    const token = await tokenOf(h, dir);
    const request = changeBody(dir, token, worktree('add-export'));
    const reply = await h.post('change', request);
    assert.equal(reply.status, 200);
    assert.ok(jsonBytes(reply.body) <= 4096);
    const { reading, completeness } = reply.body;
    assert.deepEqual(completeness, { complete: false, reasons: ['budget-reached'] });
    assert.deepEqual(new Set(reading.omittedLists), new Set(['applyRequires', 'applyMissing', 'taskFiles', 'artifacts']));
    assert.deepEqual(reading.applyRequires, ids.slice(0, reading.applyRequires.length));
    assert.ok(reading.applyMissing.every((id: string) => reading.applyRequires.includes(id)));
    assert.equal(reading.stage, 'planning');
    assert.equal(reading.artifactCounts.total, ids.length);
    assert.deepEqual(reading.tasks, [row]);
    assert.ok(!reading.taskFiles.some((file: { file: string }) => file.file === row.file));
    const parsed = parseOpenSpecChange(JSON.stringify(reply.body), request);
    assert.deepEqual(parsed, reply.body, 'the guest accepts the actual budgeted wire reply and keeps its facts');
  }, { facade: { replyBytes: 4096 } });
});

test('a file listing that stood in for the command goes on from its continuation under the same route line', { skip: skipWindows }, async () => {
  const dir = changesRoot(['add-export', 'trim-notes']);
  const pages = new Map<string | null, { names: string[]; next: string | null }>([[null, { names: ['add-export'], next: CURSOR_AFTER_ADD_EXPORT }], [CURSOR_AFTER_ADD_EXPORT, { names: ['trim-notes'], next: null }]]);
  const files = fakeFiles({ async listChanges(root, options) { const page = pages.get(options.cursor)!; return { changes: page.names.map(name => summaryFor(worktree(name))), next: page.next, completeness: complete }; } });
  const command = fakeCommand(['add-export', 'trim-notes'], { async list() {
    return { ok: false, outcome: 'unsupported', reason: 'version-not-tested', version: '2.3.1' };
  } });
  await withService(depsOf({ files, command }), async h => {
    const first = await h.post('changes', { directory: dir });
    assert.equal(first.status, 200);
    assert.deepEqual(first.body.route, { kind: 'file', reason: 'version-not-tested', version: '2.3.1', limitedToDefaultSchema: true });
    assert.deepEqual(first.body.changes.map((c: ChangeSummary) => c.identity.name), ['add-export']);
    assert.ok(typeof first.body.next === 'string');
    const listed = command.log.filter(entry => entry.startsWith('list:')).length;
    const second = await h.post('changes', { directory: dir, cursor: first.body.next });
    assert.equal(second.status, 200);
    assert.deepEqual(second.body.changes.map((c: ChangeSummary) => c.identity.name), ['trim-notes']);
    assert.equal(second.body.next, null);
    assert.deepEqual(second.body.route, first.body.route);
    assert.equal(command.log.filter(entry => entry.startsWith('list:')).length, listed, 'the command was not asked to list again');
    // A continuation that names no route reason, or holds no file-route text, or belongs to the archive, is invalid.
    const older = await h.post('changes', { directory: dir, cursor: `f1.version-mismatch.${CURSOR_AFTER_ADD_EXPORT}` });
    assert.equal(older.status, 200);
    assert.deepEqual(older.body.route, { ...first.body.route, reason: 'version-mismatch', version: null });
    for (const cursor of [`f1.nonsense.${CURSOR_AFTER_ADD_EXPORT}`, 'f1.version-mismatch.garbage', 'f1.version-mismatch', 'f1.',
      `f1.version-check-failed.${CURSOR_AFTER_ADD_EXPORT}`, `f1.command-timed-out.2.2.0.${CURSOR_AFTER_ADD_EXPORT}`,
      `f1.form-not-supported.2.2.0.${CURSOR_AFTER_ADD_EXPORT}`, `f1.version-mismatch.2.2.0.${CURSOR_AFTER_ADD_EXPORT}`,
      `f1.version-not-tested.2.2.0-rc.1.${CURSOR_AFTER_ADD_EXPORT}`]) {
      assert.equal((await h.post('changes', { directory: dir, cursor })).status, 400, cursor);
    }
    assert.equal((await h.post('changes', { directory: dir, archived: true, cursor: first.body.next })).status, 400);
  });
});

test('evidence has one timer for the change read, the listings and the lookup: a slow lookup is a timed-out incomplete reply', { skip: skipWindows }, async () => {
  const dir = changesRoot(['add-export']);
  let calls = 0;
  const slow: EvidenceLookup = {
    async lookup() { calls++; await new Promise(resolve => setTimeout(resolve, 300)); return { ok: true, reply: { available: true, reason: null, plans: [], matched: [], unmatched: [], unattached: [], completeness: complete } }; },
  };
  await withService(depsOf({ evidence: slow }), async h => {
    const token = await tokenOf(h, dir);
    const started = Date.now();
    const reply = await h.post('evidence', evidenceBody(dir, token, worktree('add-export')));
    assert.ok(Date.now() - started < 250, 'the reply did not wait for the lookup');
    assert.equal(reply.status, 200);
    assert.equal(reply.body.available, false); assert.equal(reply.body.reason, 'request-timed-out');
    assert.deepEqual(reply.body.completeness, { complete: false, reasons: ['request-timed-out'] });
    assert.ok(calls <= 1);
  }, { facade: { requestDeadlineMs: 40 } });
});

test('exact command counts never sit beside a task file the service itself could not read', { skip: skipWindows }, async () => {
  const dir = changesRoot(['add-export']);
  // The command says the counts of the file its schema tracks are exact; the confined read of the same file refuses a link.
  const target = path.join(scratch, `outside-${++counter}.md`);
  writeFileSync(target, '- [x] first\n- [ ] second\n');
  mkdirSync(path.join(dir, 'openspec', 'changes', 'add-export', 'tasks'));
  symlinkSync(target, path.join(dir, 'openspec', 'changes', 'add-export', 'tasks', 'core.md'));
  const command = fakeCommand(['add-export'], { async apply(scope, name) { return ok(applyFor(name, { trackedFiles: ['tasks/core.md'], tasks: [] })); } });
  await withService(depsOf({ command }), async h => {
    const token = await tokenOf(h, dir);
    const change = await h.post('change', changeBody(dir, token, worktree('add-export')));
    assert.equal(change.status, 200);
    assert.deepEqual(change.body.reading.taskFiles, [{ file: 'tasks/core.md', state: 'not-read', reason: 'file-linked' }]);
    assert.deepEqual(change.body.reading.taskCounts, { tracking: 'tracked', checked: 1, total: null, exact: false });
    assert.equal(change.body.reading.stage, 'unknown');
    assert.equal(change.body.completeness.complete, false);
  });
});

test('a listing row never shows counts as exact or a change as complete beside a task file the service could not read', { skip: skipWindows }, async () => {
  const dir = changesRoot(['add-export', 'trim-notes']);
  const target = path.join(scratch, `outside-${++counter}.md`);
  writeFileSync(target, '- [x] first\n- [x] second\n');
  mkdirSync(path.join(dir, 'openspec', 'changes', 'add-export', 'tasks'));
  symlinkSync(target, path.join(dir, 'openspec', 'changes', 'add-export', 'tasks', 'core.md'));
  // The command follows the link and says everything is done.
  const command = fakeCommand(['add-export', 'trim-notes'], {
    async apply(scope, name) { return ok(applyFor(name, { state: 'all_done', progress: { total: 2, complete: 2 }, ...(name === 'add-export' ? { trackedFiles: ['tasks/core.md'], tasks: [] } : {}) })); },
  });
  await withService(depsOf({ command }), async h => {
    const reply = await h.post('changes', { directory: dir });
    assert.equal(reply.status, 200);
    const rows = Object.fromEntries(reply.body.changes.map((c: ChangeSummary) => [c.identity.name, c]));
    assert.deepEqual(rows['add-export'].tasks, { tracking: 'tracked', checked: 2, total: null, exact: false });
    assert.equal(rows['add-export'].stage, 'unknown');
    assert.deepEqual(rows['add-export'].gaps.map((g: { reason: string }) => g.reason), ['file-linked']);
    // The change beside it is read normally.
    assert.deepEqual(rows['trim-notes'].tasks, { tracking: 'tracked', checked: 2, total: 2, exact: true });
    assert.equal(rows['trim-notes'].stage, 'complete');
    assert.deepEqual(reply.body.completeness, { complete: false, reasons: ['file-linked'] });
  });
});

test('a matched task carries its source text, copied by field, capped and cleaned',{ skip: skipWindows }, async () => {
  const dir = changesRoot(['add-export']);
  const match = (line: number, text: string) => ({ task: { file: 'tasks.md', line, text, extra: 'dropped' }, plan: link.plan, status: 'done' as const, reporter: null, since: null, assignee: null, blocker: null });
  const lookup = fakeEvidence({ matched: [match(2, 'first'), match(3, `long\u0007${'y'.repeat(3000)}`)] as never });
  await withService(depsOf({ evidence: lookup }), async h => {
    const token = await tokenOf(h, dir);
    const reply = await h.post('evidence', evidenceBody(dir, token, worktree('add-export')));
    assert.equal(reply.status, 200);
    assert.deepEqual(reply.body.matched[0].task, { file: 'tasks.md', line: 2, text: 'first' });
    assert.ok(reply.body.matched[1].task.text.length <= TEXT_CAPS.taskText);
    assert.ok(!reply.body.matched[1].task.text.includes('\u0007'));
    assert.deepEqual(Object.keys(reply.body.matched[1].task).sort(), ['file', 'line', 'text']);
  });
});

// ---------------------------------------------------------------------------------------------
// Review fixes: an unresolved schema, a long store list, joined store reads, long continuations
// ---------------------------------------------------------------------------------------------

test('a command that names no schema leaves the stage unknown and says why, in a summary and in a reading', { skip: skipWindows }, async () => {
  const dir = changesRoot(['add-export']);
  const command = fakeCommand(['add-export'], {
    async statusAll() { return ok([statusFor('add-export', { schema: null })]); },
    async status(scope, name) { return ok(statusFor(name, { schema: null })); },
  });
  await withService(depsOf({ command }), async h => {
    const list = await h.post('changes', { directory: dir });
    assert.equal(list.status, 200);
    const summary: ChangeSummary = list.body.changes[0];
    assert.equal(summary.stage, 'unknown');
    assert.ok(summary.gaps.some(gap => gap.reason === 'schema-unresolved'));
    assert.equal(list.body.completeness.complete, false); assert.ok(list.body.completeness.reasons.includes('schema-unresolved'));
    const change = await h.post('change', changeBody(dir, list.body.root.token, worktree('add-export')));
    assert.equal(change.body.reading.stage, 'unknown');
    assert.deepEqual(change.body.reading.schema, { name: null, resolved: false });
    assert.ok(change.body.reading.gaps.some((gap: { reason: string }) => gap.reason === 'schema-unresolved'));
    assert.equal(change.body.completeness.complete, false);
  });
});

test('a very long store list is trimmed with the changes, marked incomplete, and the reply is never refused as too large', { skip: skipWindows }, async () => {
  const dir = changesRoot(['add-export']);
  const stores = Array.from({ length: 15_000 }, (_, i) => ({ id: `${String(i).padStart(5, '0')}-${'s'.repeat(58)}`, root: { state: 'invalid' } })) as ServiceOnlyStore[];
  const command = fakeCommand(['add-export'], { async stores() { return ok(stores); } });
  for (const replyBytes of [OPENSPEC_LIMITS.replyBytes, 8 * 1024]) {
    await withService(depsOf({ command }), async h => {
      const reply = await h.post('changes', { directory: dir });
      assert.equal(reply.status, 200);
      assert.ok(Buffer.byteLength(JSON.stringify(reply.body)) <= replyBytes, `${replyBytes}`);
      assert.equal(reply.body.stores.state, 'listed'); assert.ok(reply.body.stores.stores.length > 0 && reply.body.stores.stores.length < stores.length, 'trimmed, not emptied');
      assert.equal(reply.body.changes.length, 1, 'the changes keep their room');
      assert.equal(reply.body.completeness.complete, false); assert.ok(reply.body.completeness.reasons.includes('budget-reached'));
    }, { facade: { replyBytes } });
  }
});

test('a request that joins a shared store read checks the same store root and gets the same conflict', { skip: skipWindows }, async () => {
  const dir = changesRoot(['add-export']);
  const storeDir = changesRoot(['trim-notes']);
  const reader = createConfinedReader();
  const stores = [{ id: 'shared-specs', root: await reader.open(storeDir) }] as ServiceOnlyStore[];
  const held = deferred(); let hold = false;
  const command = fakeCommand(['trim-notes'], { async stores() { if (hold) await held.promise; return ok(stores); } });
  await withService(depsOf({ reader, command }), async h => {
    hold = true;
    const first = h.post('changes', { directory: dir, store: 'shared-specs' });
    await new Promise(resolve => setTimeout(resolve, 50));
    const joined = h.post('changes', { directory: dir, store: 'shared-specs' });
    await new Promise(resolve => setTimeout(resolve, 50));
    // The store's folder is replaced while the shared read waits.
    renameSync(storeDir, `${storeDir}-moved`);
    mkdirSync(path.join(storeDir, 'openspec', 'changes', 'trim-notes'), { recursive: true });
    held.resolve();
    const [a, b] = await Promise.all([first, joined]);
    assert.equal(a.status, 409);
    assert.equal(b.status, 409, 'the joined request did not skip the store root check');
  });
});

test('continuations made from the longest entry names are accepted: command, file and fallback forms', { skip: skipWindows }, async () => {
  const dir = changesRoot(['add-export']);
  const encode = placeAfter;
  const listing = fakeFiles({ async listChanges() { return { changes: [], next: null, completeness: complete }; } });
  await withService(depsOf({ command: fakeCommand(['add-export']), files: listing }), async h => {
    for (const length of [200, OPENSPEC_LIMITS.entryNameChars]) {
      const cursor = `c1.${encode('漢'.repeat(length))}`;
      assert.ok(cursor.length > 600);
      const reply = await h.post('changes', { directory: dir, cursor });
      assert.equal(reply.status, 200, `${length} characters`);
    }
    // One character more than a name can have is not a continuation.
    assert.equal((await h.post('changes', { directory: dir, cursor: `c1.${encode('漢'.repeat(OPENSPEC_LIMITS.entryNameChars + 1))}` })).status, 409);
  });
  const failing = fakeCommand(['add-export'], { async list() { return { ok: false, outcome: 'unsupported', reason: 'runtime-folder-in-root' }; } });
  await withService(depsOf({ command: failing, files: listing }), async h => {
    const inner = `c:${encode('漢'.repeat(OPENSPEC_LIMITS.entryNameChars))}`;
    // A plain file continuation is not the command's (the route changed between pages); the wrapped one resumes the file listing.
    assert.equal((await h.post('changes', { directory: dir, cursor: inner })).status, 409);
    const wrapped = `f1.runtime-folder-in-root.${inner}`;
    assert.ok(wrapped.length > 1024, 'longer than the old field limit');
    const reply = await h.post('changes', { directory: dir, cursor: wrapped });
    assert.equal(reply.status, 200);
    assert.equal(reply.body.route.reason, 'runtime-folder-in-root');
  });
});

// ---------------------------------------------------------------------------------------------
// Review fixes: the command route against the runner's own mapping and the pinned 2.2.0 replies
// ---------------------------------------------------------------------------------------------

/** The runner's own mapping of a pinned reply, as the service would hand it over (the pins name the run folder as `<run>`). */
const mapping: MappingContext = {
  flavor: 'posix', expectedRoot: '/workspace/sample', resolvePath: async file => file,
  folders: { flavor: 'posix', linkSpellings: [], confinementBase: '/workspace/sample/openspec' },
};
const pinned = (file: string): any => {
  const body = JSON.parse(readFileSync(path.join(PINS_DIR, '2.2.0', 'basic', file), 'utf8')).stdout;
  if (body.root !== undefined) body.root.path = '/workspace/sample';
  return body;
};

test('a blocked apply with no tracked file is not-written only when no needed artifact has an output; a summary and a reading say the same', { skip: skipWindows }, async () => {
  const dir = project({ 'changes/outline-only/proposal.md': '# outline-only\n' });
  const apply = await mapApplyReply(mapping, pinned('instructions-apply-change-outline-only.json'), 'outline-only');
  const status = await mapStatusReply(mapping, pinned('status-change-outline-only.json'), 'outline-only');
  assert.equal(apply.state, 'blocked'); assert.deepEqual(apply.trackedFiles, []);
  const notWritten = { tracking: 'not-written', checked: 0, total: null, exact: true };
  const lowerBound = { tracking: 'tracked', checked: 0, total: null, exact: false };
  for (const [shown, expected] of [[status, notWritten], [{ ...status, artifacts: status.artifacts.map(a => (a.id === status.applyRequires[0] ? { ...a, files: ['tasks.md'] } : a)) }, lowerBound]] as const) {
    const command = fakeCommand(['outline-only'], {
      async statusAll() { return ok([shown]); }, async status() { return ok(shown); }, async apply() { return ok(apply); },
    });
    await withService(depsOf({ command }), async h => {
      const list = await h.post('changes', { directory: dir });
      assert.deepEqual(list.body.changes[0].tasks, expected);
      const change = await h.post('change', changeBody(dir, list.body.root.token, worktree('outline-only')));
      assert.deepEqual(change.body.reading.taskCounts, expected);
      if (expected.exact) assert.notEqual(change.body.reading.stage, 'unknown');
      else assert.equal(change.body.reading.stage, 'unknown');
    });
  }
  // With no status reply to say which artifacts have an output, nothing is claimed.
  const bare = fakeCommand(['outline-only'], { async statusAll() { return ok([{ ...status, applyRequires: [] }]); }, async apply() { return ok(apply); } });
  await withService(depsOf({ command: bare }), async h => {
    const list = await h.post('changes', { directory: dir });
    assert.deepEqual(list.body.changes[0].tasks, lowerBound);
  });
});

test('a task description the runner cut is truncated in the reading, and no task of such a reading is matched by text', { skip: skipWindows }, async () => {
  const dir = changesRoot(['add-export']);
  const raw = pinned('instructions-apply-change-add-export.json');
  raw.tasks[0].description = 'z'.repeat(1100);
  const apply = await mapApplyReply(mapping, raw, 'add-export');
  assert.equal(apply.tasks[0]!.text.length, TEXT_CAPS.taskText); assert.equal(apply.tasks[0]!.textTruncated, true);
  assert.equal(apply.tasks[1]!.textTruncated, undefined, 'only a task that was cut is flagged');
  const command = fakeCommand(['add-export'], { async apply() { return ok(apply); } });
  const lookup = fakeEvidence({ completeness: complete });
  await withService(depsOf({ command, evidence: lookup }), async h => {
    const token = await tokenOf(h, dir);
    const change = await h.post('change', changeBody(dir, token, worktree('add-export')));
    assert.equal(change.status, 200);
    assert.deepEqual(change.body.reading.tasks.map((t: TaskRow) => t.textTruncated), [true, ...apply.tasks.slice(1).map(() => false)]);
    const reply = await h.post('evidence', evidenceBody(dir, token, worktree('add-export')));
    assert.equal(reply.status, 200);
    assert.deepEqual(lookup.requests.at(-1)!.tasks, [], 'a cut text makes no match');
  });
});

test('a command page whose directory listing was cut at the reader bound says so', { skip: skipWindows }, async () => {
  const dir = changesRoot(['add-export']);
  const reader = readerWithListing((relative, listed) => (relative === 'changes' && listed.state === 'listed' ? { ...listed, complete: false } : listed));
  await withService(depsOf({ reader, command: fakeCommand(['add-export']) }), async h => {
    const reply = await h.post('changes', { directory: dir });
    assert.equal(reply.status, 200);
    assert.equal(reply.body.route.kind, 'command');
    assert.equal(reply.body.changes.length, 1);
    assert.equal(reply.body.completeness.complete, false); assert.ok(reply.body.completeness.reasons.includes('bound-reached'));
  });
});

test('a task text whose characters were replaced is lossy, not cut, and never matched by text', { skip: skipWindows }, async () => {
  const dir = changesRoot(['add-export']);
  // The source holds a zero-width character; displayed with a space it would equal the reported title `api deploy`.
  const written = 'api\u200bdeploy';
  const raw = pinned('instructions-apply-change-add-export.json');
  raw.tasks[0].description = written;
  raw.tasks[1].description = `${'z'.repeat(1100)}\u0007`;
  const mapped = await mapApplyReply(mapping, raw, 'add-export');
  assert.equal(mapped.tasks[0]!.lossy, true);
  assert.equal(mapped.tasks[0]!.textTruncated, undefined);
  assert.equal(mapped.tasks[1]!.lossy, true, 'cleaning before the boundary cut preserves both facts');
  assert.equal(mapped.tasks[1]!.textTruncated, true);
  const command = fakeCommand(['add-export'], {
    async apply(scope, name) { return ok(applyFor(name, { progress: { total: 1, complete: 0 }, tasks: [{ number: 1, text: written, checked: false, file: 'tasks.md', line: 2 }] })); },
  });
  const lookup = fakeEvidence({ completeness: complete });
  await withService(depsOf({ command, evidence: lookup }), async h => {
    const token = await tokenOf(h, dir);
    const change = await h.post('change', changeBody(dir, token, worktree('add-export')));
    assert.equal(change.body.reading.tasks[0].text, 'api deploy');
    assert.equal(change.body.reading.tasks[0].textTruncated, false);
    assert.equal(change.body.reading.tasks[0].lossy, true);
    const reply = await h.post('evidence', evidenceBody(dir, token, worktree('add-export')));
    assert.equal(reply.status, 200);
    assert.deepEqual(lookup.requests.at(-1)!.tasks, [], 'nothing is offered for matching');
    assert.deepEqual(reply.body.matched, []);
    assert.equal(reply.body.completeness.complete, false);
  });
  // A clean text, on the same route, is offered as before.
  const clean = fakeCommand(['add-export']);
  const offered = fakeEvidence({ completeness: complete });
  await withService(depsOf({ command: clean, evidence: offered }), async h => {
    const token = await tokenOf(h, dir);
    const reply = await h.post('evidence', evidenceBody(dir, token, worktree('add-export')));
    assert.equal(offered.requests.at(-1)!.tasks.length, 2);
    assert.equal(reply.body.completeness.complete, true);
  });
});

test('the file route preserves cleaning separately from a cut and offers neither for evidence', { skip: skipWindows }, async () => {
  const dir = project({
    'changes/add-export/proposal.md': '# Sample\n',
    'changes/add-export/tasks.md': `- [ ] api\u200bdeploy\n- [ ] ${'z'.repeat(1100)}\u0007tail\n`,
  });
  const lookup = fakeEvidence();
  await withService(depsOf({ files: createFileRoute(), evidence: lookup }), async h => {
    const token = await tokenOf(h, dir);
    const identity = worktree('add-export');
    const reply = await h.post('change', changeBody(dir, token, identity));
    assert.equal(reply.status, 200);
    const [cleaned, cut] = reply.body.reading.tasks;
    assert.deepEqual([cleaned.text, cleaned.lossy, cleaned.textTruncated], ['api deploy', true, false]);
    assert.equal(cut.lossy, true);
    assert.equal(cut.textTruncated, true);
    assert.equal((await h.post('evidence', evidenceBody(dir, token, identity))).status, 200);
    assert.deepEqual(lookup.requests.at(-1)!.tasks, []);
  });
});

test('store discovery runs under the request\'s timer: a timeout aborts the store command it started', { skip: skipWindows }, async () => {
  const dir = changesRoot(['add-export']);
  let received: AbortSignal | undefined; let aborted = false;
  const command = fakeCommand(['add-export'], {
    async stores(root, signal) {
      received = signal;
      await new Promise<void>(resolve => signal?.addEventListener('abort', () => { aborted = true; resolve(); }));
      return { ok: false, outcome: 'failed', reason: 'request-timed-out' };
    },
  });
  await withService(depsOf({ command }), async h => {
    const started = Date.now();
    const reply = await h.post('changes', { directory: dir });
    assert.ok(Date.now() - started < 2000);
    assert.equal(reply.status, 200);
    assert.ok(received !== undefined, 'the facade passed the request\'s signal to the store list');
    assert.ok(aborted, 'the store command was told to stop when the request ended');
    assert.equal(reply.body.completeness.complete, false);
  }, { facade: { requestDeadlineMs: 100 } });
});

// ---------------------------------------------------------------------------------------------
// The files a command reads by itself are checked before one is started
// ---------------------------------------------------------------------------------------------

/** What of the log is a command that reads a root: everything but the version and the store list. */
const rootCommands = (command: CommandFake): string[] => command.log.filter(entry => entry !== 'probe' && entry !== 'stores');
const tenNames = Array.from({ length: 10 }, (_, i) => `change-${String(i).padStart(2, '0')}`);

test('a root whose configuration the service would not read is shown from files, and no command is started for it', { skip: skipWindows }, async () => {
  const outside = path.join(scratch, `settings-${++counter}.yaml`);
  writeFileSync(outside, 'schema: spec-driven\n');
  const cases: [string, string, (dir: string) => void][] = [
    ['file-linked', 'config.yaml', dir => symlinkSync(outside, path.join(dir, 'openspec/config.yaml'))],
    ['file-linked', 'config.yml', dir => symlinkSync(outside, path.join(dir, 'openspec/config.yml'))],
    ['file-oversized', 'config.yaml', dir => writeFileSync(path.join(dir, 'openspec/config.yaml'), '#'.repeat(OPENSPEC_LIMITS.documentBytes + 1))],
    ['file-linked', 'schemas/notes-flow', dir => { mkdirSync(path.join(dir, 'openspec/schemas')); symlinkSync(scratch, path.join(dir, 'openspec/schemas/notes-flow')); }],
  ];
  for (const [reason, file, prepare] of cases) {
    const dir = changesRoot(tenNames);
    prepare(dir);
    const command = fakeCommand(tenNames);
    await withService(depsOf({ command, files: createFileRoute() }), async h => {
      const first = await h.post('changes', { directory: dir });
      assert.equal(first.status, 200);
      assert.deepEqual(first.body.route, { kind: 'command', reason: null, version: '2.2.0', limitedToDefaultSchema: true });
      assert.equal(first.body.completeness.complete, false); assert.ok(first.body.completeness.reasons.includes(reason), file);
      // Every change stays reachable: the page goes on where it ended, and makes the check again.
      const second = await h.post('changes', { directory: dir, cursor: first.body.next });
      assert.deepEqual([...first.body.changes, ...second.body.changes].map((c: ChangeSummary) => c.identity.name), tenNames);
      assert.equal(second.body.next, null); assert.ok(second.body.completeness.reasons.includes(reason));
      assert.deepEqual(parseOpenSpecChanges(JSON.stringify(first.body), { directory: dir }), first.body, 'the guest accepts the reply');
      const change = await h.post('change', changeBody(dir, first.body.root.token, worktree('change-03')));
      assert.equal(change.status, 200);
      assert.equal(change.body.route.limitedToDefaultSchema, true);
      assert.ok(change.body.reading.gaps.some((gap: Gap) => gap.reason === reason && gap.file === file), JSON.stringify(change.body.reading.gaps));
      assert.equal(change.body.completeness.complete, false);
      assert.deepEqual(parseOpenSpecChange(JSON.stringify(change.body), changeBody(dir, first.body.root.token, worktree('change-03'))), change.body);
      assert.deepEqual(rootCommands(command), [], file);
    });
  }
  assertNoPaths();
});

test('a changes folder that is a link is not read by a command', { skip: skipWindows }, async () => {
  const dir = project({ 'config.yaml': 'schema: spec-driven\n' });
  symlinkSync(path.join(changesRoot(['add-export']), 'openspec/changes'), path.join(dir, 'openspec/changes'));
  const command = fakeCommand(['add-export']);
  await withService(depsOf({ command, files: createFileRoute() }), async h => {
    const reply = await h.post('changes', { directory: dir });
    assert.deepEqual(reply.body.changes, []);
    assert.deepEqual(reply.body.completeness, { complete: false, reasons: ['file-linked'] });
    assert.deepEqual(rootCommands(command), []);
  });
});

test('a change whose files the service would not read is shown from files, and the others keep the command', { skip: skipWindows }, async () => {
  const names = ['add-export', 'share-templates', 'trim-notes'];
  for (const [file, target] of [['.openspec.yaml', 'proposal.md'], ['tasks.md', '../../../outside.md'], ['specs', '../trim-notes']] as const) {
    const dir = changesRoot(names);
    writeFileSync(path.join(dir, 'outside.md'), '- [x] elsewhere\n');
    const entry = path.join(dir, 'openspec/changes/share-templates', file);
    rmSync(entry, { force: true }); symlinkSync(target, entry);
    const command = fakeCommand(names);
    await withService(depsOf({ command, files: createFileRoute() }), async h => {
      const list = await h.post('changes', { directory: dir });
      assert.equal(list.status, 200);
      const rows = Object.fromEntries(list.body.changes.map((c: ChangeSummary) => [c.identity.name, c]));
      // The change that was just given a link is the one last worked on.
      assert.deepEqual(Object.keys(rows), ['share-templates', 'add-export', 'trim-notes']);
      assert.deepEqual(parseOpenSpecChanges(JSON.stringify(list.body), { directory: dir }), list.body, 'the guest accepts the reply');
      assert.ok(rows['share-templates'].gaps.some((gap: Gap) => gap.reason === 'file-linked' && gap.file === `changes/share-templates/${file}`), JSON.stringify(rows['share-templates'].gaps));
      for (const name of ['add-export', 'trim-notes']) {
        assert.equal(rows[name].stage, 'in-progress', name); assert.deepEqual(rows[name].gaps, [], name);
      }
      assert.deepEqual(list.body.route, { kind: 'command', reason: null, version: '2.2.0', limitedToDefaultSchema: false });
      assert.equal(list.body.completeness.complete, false);
      // Neither command that reads every change was started, and none names the refused one.
      assert.deepEqual(rootCommands(command).sort(), ['apply:add-export', 'apply:trim-notes', 'status:add-export', 'status:trim-notes'], file);
      const detail = await h.post('change', changeBody(dir, list.body.root.token, worktree('share-templates')));
      assert.equal(detail.status, 200); assert.equal(detail.body.route.limitedToDefaultSchema, true);
      assert.ok(detail.body.completeness.reasons.includes('file-linked'));
      assert.ok(!command.names.includes('share-templates'));
      const other = await h.post('change', changeBody(dir, list.body.root.token, worktree('trim-notes')));
      assert.equal(other.body.route.limitedToDefaultSchema, false, 'another change is read through the command');
    });
  }
});

test('a link the command may refuse costs only its own change the command', { skip: skipWindows }, async () => {
  const names = ['add-export', 'trim-notes'];
  const dir = changesRoot(names);
  writeFileSync(path.join(dir, 'outside.md'), '# elsewhere\n');
  symlinkSync('../../../outside.md', path.join(dir, 'openspec/changes/add-export/design.md'));
  const command = fakeCommand(names, { async status(scope, name) { return name === 'add-export' ? { ok: false, outcome: 'failed', reason: 'command-failed' } : ok(statusFor(name)); } });
  await withService(depsOf({ command }), async h => {
    const list = await h.post('changes', { directory: dir });
    assert.deepEqual(list.body.changes.map((c: ChangeSummary) => [c.identity.name, c.stage, c.gaps.map(gap => gap.reason)]), [['add-export', 'unknown', ['command-failed']], ['trim-notes', 'in-progress', []]]);
    assert.ok(!command.log.some(entry => entry.startsWith('list:') || entry.startsWith('statusAll:')));
  });
});

test('a folder whose name the service never passes on keeps a page of the command route incomplete', { skip: skipWindows }, async () => {
  for (const [name, files] of [['two\u2028lines', fakeFiles()], ['two\u2028lines', createFileRoute()], ['two\\lines', createFileRoute()]] as const) {
    const dir = changesRoot(['add-export']);
    const folder = path.join(dir, 'openspec/changes', name);
    mkdirSync(folder); writeFileSync(path.join(folder, 'tasks.md'), 'x'.repeat(64));
    const command = fakeCommand(['add-export']);
    await withService(depsOf({ command, files }), async h => {
      const list = await h.post('changes', { directory: dir });
      assert.deepEqual(list.body.changes.map((c: ChangeSummary) => c.identity.name), ['add-export']);
      assert.deepEqual(list.body.completeness, { complete: false, reasons: ['bound-reached'] });
      assert.ok(!JSON.stringify(list.body).includes('lines'));
      assert.deepEqual(rootCommands(command), ['status:add-export', 'apply:add-export']);
    });
  }
});

test('a store is checked like a worktree, with its identity file', { skip: skipWindows }, async () => {
  const dir = changesRoot(['add-export']);
  for (const file of ['openspec/config.yaml', '.openspec-store/store.yaml', '.openspec-store']) {
    const storeDir = changesRoot(['trim-notes']);
    mkdirSync(path.dirname(path.join(storeDir, file)), { recursive: true });
    symlinkSync(file === '.openspec-store' ? scratch : path.join(scratch, 'elsewhere.yaml'), path.join(storeDir, file));
    const reader = createConfinedReader();
    const stores = [{ id: 'shared-specs', root: await reader.open(storeDir) }] as ServiceOnlyStore[];
    const command = fakeCommand(['add-export'], { async stores() { return ok(stores); } });
    await withService(depsOf({ reader, command, files: createFileRoute() }), async h => {
      const chosen = await h.post('changes', { directory: dir, store: 'shared-specs' });
      assert.equal(chosen.status, 200);
      assert.deepEqual(chosen.body.changes.map((c: ChangeSummary) => c.identity), [{ origin: { kind: 'store', storeId: 'shared-specs' }, name: 'trim-notes', archive: null }]);
      assert.ok(chosen.body.completeness.reasons.includes('file-linked'), file);
      const identity: ChangeIdentity = { origin: { kind: 'store', storeId: 'shared-specs' }, name: 'trim-notes', archive: null };
      const change = await h.post('change', changeBody(dir, chosen.body.root.token, identity));
      assert.ok(change.body.completeness.reasons.includes('file-linked'), file);
      assert.deepEqual(rootCommands(command), [], file);
      // The worktree beside it is not held back.
      assert.equal((await h.post('changes', { directory: dir })).body.completeness.complete, true);
    });
  }
  assertNoPaths();
});

test('a page the timer cut goes on after the last change it dealt with, until every change was shown', { skip: skipWindows }, async () => {
  const dir = changesRoot(tenNames);
  const slow = new Set(['change-02', 'change-05', 'change-09']);
  const command = fakeCommand(tenNames, {
    async apply(scope, name) {
      if (slow.delete(name)) await new Promise<void>(resolve => scope.signal.addEventListener('abort', () => resolve(), { once: true }));
      return scope.signal.aborted ? { ok: false, outcome: 'failed', reason: 'command-timed-out' } : ok(applyFor(name));
    },
  });
  await withService(depsOf({ command }), async h => {
    const shown: string[] = []; const cursors: string[] = [];
    let cursor: string | null = null;
    do {
      const reply = await h.post('changes', { directory: dir, ...(cursor === null ? {} : { cursor }) });
      assert.equal(reply.status, 200);
      shown.push(...reply.body.changes.map((c: ChangeSummary) => c.identity.name));
      cursor = reply.body.next;
      if (cursor !== null) { assert.ok(!cursors.includes(cursor), 'no continuation is given twice'); cursors.push(cursor); }
      assert.ok(cursors.length <= tenNames.length);
      if (reply.body.completeness.complete === false) assert.deepEqual(reply.body.completeness.reasons, ['request-timed-out']);
    } while (cursor !== null);
    assert.deepEqual(shown, tenNames);
    assert.equal(cursors.length, 3, 'each slow change cost one page');
  }, { facade: { requestDeadlineMs: 400 } });
});

test('a timed-out page that kept nothing says so and offers no continuation', { skip: skipWindows }, async () => {
  const dir = changesRoot(tenNames);
  const command = fakeCommand(tenNames, {
    async apply(scope) { await new Promise<void>(resolve => scope.signal.addEventListener('abort', () => resolve(), { once: true })); return { ok: false, outcome: 'failed', reason: 'command-timed-out' }; },
  });
  await withService(depsOf({ command }), async h => {
    for (const cursor of [undefined, `c1.${placeAfter('change-04')}`]) {
      const reply = await h.post('changes', { directory: dir, cursor });
      assert.equal(reply.status, 200);
      assert.deepEqual([reply.body.changes, reply.body.next], [[], null]);
      assert.deepEqual(reply.body.completeness, { complete: false, reasons: ['request-timed-out'] });
    }
  }, { facade: { requestDeadlineMs: 150 } });
});

test('a page reads two changes at a time, keeps their order and answers a conflict of either', { skip: skipWindows }, async () => {
  const names = tenNames.slice(0, 5);
  const dir = changesRoot(names);
  let running = 0; let most = 0; let conflict: string | null = null;
  const command = fakeCommand(names, {
    async apply(scope, name) {
      most = Math.max(most, ++running);
      await new Promise(resolve => setTimeout(resolve, Number(name.slice(-1)) % 2 ? 2 : 15));
      running--;
      return name === conflict ? { ok: false, outcome: 'conflict' } : ok(applyFor(name));
    },
  });
  await withService(depsOf({ command }), async h => {
    const reply = await h.post('changes', { directory: dir });
    assert.deepEqual(reply.body.changes.map((c: ChangeSummary) => c.identity.name), names);
    assert.equal(most, OPENSPEC_LIMITS.concurrentCommands);
    for (conflict of ['change-02', 'change-03']) {
      assert.equal((await h.post('changes', { directory: dir })).status, 409, conflict);
      assert.equal(running, 0, 'the other read of the pair has ended before the reply');
    }
  });
});

// ---------------------------------------------------------------------------------------------
// The order of a list, and the changes of one name
// ---------------------------------------------------------------------------------------------

const namesIn = (body: any): string[] => body.changes.map((c: ChangeSummary) => c.identity.name);
/** Give each change its own past time, the first name the newest. */
function workedInOrder(dir: string, names: readonly string[]): void {
  names.forEach((name, i) => {
    const at = 1_790_000_000 - i * 60;
    for (const entry of ['proposal.md', 'tasks.md', '']) utimesSync(path.join(dir, 'openspec/changes', name, entry), at, at);
  });
}

test('the change last worked on is first on both routes, whatever order the command lists them in, and an edit between two pages loses none', { skip: skipWindows }, async () => {
  const names = Array.from({ length: 20 }, (_, i) => `change-${String(i).padStart(2, '0')}`);
  const newest = [...names.slice(10), ...names.slice(0, 10)];
  for (const command of [fakeCommand([...names].reverse()), null]) {
    const dir = changesRoot(names);
    workedInOrder(dir, newest);
    await withService(depsOf({ command, files: createFileRoute() }), async h => {
      const pages: string[][] = [];
      let cursor: string | null = null;
      do {
        const reply = await h.post('changes', { directory: dir, ...(cursor === null ? {} : { cursor }) });
        assert.equal(reply.status, 200); assert.equal(reply.body.route.kind, command === null ? 'file' : 'command');
        pages.push(namesIn(reply.body)); cursor = reply.body.next;
        // One not shown yet and one already shown.
        if (pages.length === 1) for (const name of [newest[15]!, newest[0]!]) writeFileSync(path.join(dir, 'openspec/changes', name, 'tasks.md'), '- [x] first\n');
      } while (cursor !== null);
      assert.deepEqual(pages, [newest.slice(0, 8), [...newest.slice(8, 15), newest[16]], [...newest.slice(17), newest[15], newest[0]]]);
    });
  }
});

test('a page the timer cut goes on in the order of work, with the changes edited meanwhile at the end', { skip: skipWindows }, async () => {
  const dir = changesRoot(tenNames);
  const newest = [...tenNames].reverse();
  workedInOrder(dir, newest);
  const slow = new Set([newest[2]!]);
  const command = fakeCommand(tenNames, {
    async apply(scope, name) {
      if (slow.delete(name)) await new Promise<void>(resolve => scope.signal.addEventListener('abort', () => resolve(), { once: true }));
      return scope.signal.aborted ? { ok: false, outcome: 'failed', reason: 'command-timed-out' } : ok(applyFor(name));
    },
  });
  await withService(depsOf({ command }), async h => {
    const first = await h.post('changes', { directory: dir });
    assert.deepEqual(namesIn(first.body), newest.slice(0, 2)); assert.deepEqual(first.body.completeness.reasons, ['request-timed-out']);
    writeFileSync(path.join(dir, 'openspec/changes', newest[5]!, 'tasks.md'), '- [x] first\n');
    const second = await h.post('changes', { directory: dir, cursor: first.body.next });
    assert.deepEqual(namesIn(second.body), [...newest.slice(2, 5), ...newest.slice(6), newest[5]]);
    assert.equal(second.body.next, null);
  }, { facade: { requestDeadlineMs: 400 } });
});

test('a file listing shown for refused settings and cut to the budget goes on after the last summary kept', { skip: skipWindows }, async () => {
  const dir = changesRoot(tenNames);
  symlinkSync(path.join(scratch, 'elsewhere.yaml'), path.join(dir, 'openspec/config.yaml'));
  await withService(depsOf({ command: fakeCommand(tenNames), files: createFileRoute() }), async h => {
    const shown: string[] = [];
    let cursor: string | null = null;
    do {
      const reply = await h.post('changes', { directory: dir, ...(cursor === null ? {} : { cursor }) });
      assert.ok(reply.body.changes.length > 0 && shown.length < tenNames.length);
      shown.push(...namesIn(reply.body)); cursor = reply.body.next;
    } while (cursor !== null);
    assert.deepEqual(shown, tenNames);
  }, { facade: { replyBytes: 1800 } });
});

test('named: the active change of that name, then its archived ones, newest first, for the price of that change alone', { skip: skipWindows }, async () => {
  const names = ['add-export', 'other-one', 'trim-notes'];
  const archive = ['2026-01-05-add-export', '2026-03-01-add-export', '2026-02-01-add-export-later', '2025-12-01-trim-notes', 'only-old', '2026-02-02-only-old'];
  for (const command of [fakeCommand(names), null]) {
    const dir = changesRoot(names, archive);
    await withService(depsOf({ command, files: createFileRoute() }), async h => {
      const ask = async (named: string) => {
        if (command) command.log.length = 0;
        const reply = await h.post('changes', { directory: dir, named });
        assert.equal(reply.status, 200, named); assert.equal(reply.body.next, null); assert.ok(reply.body.root.token);
        assert.deepEqual(parseOpenSpecChanges(JSON.stringify(reply.body), { directory: dir, named }), reply.body, 'the guest accepts the reply');
        return { reply: reply.body, found: reply.body.changes.map((c: ChangeSummary) => [c.identity.name, c.identity.archive]), commands: command ? rootCommands(command) : [] };
      };
      const both = await ask('add-export');
      assert.deepEqual(both.found, [['add-export', null], ['add-export', '2026-03-01-add-export'], ['add-export', '2026-01-05-add-export']]);
      assert.deepEqual(both.commands, command ? ['status:add-export', 'apply:add-export'] : []);
      assert.equal(both.reply.changes[0].stage, 'in-progress'); assert.equal(both.reply.changes[1].stage, 'archived');
      const active = await ask('other-one');
      assert.deepEqual(active.found, [['other-one', null]]);
      if (command) {
        assert.deepEqual(active.reply.route, { kind: 'command', reason: null, version: '2.2.0', limitedToDefaultSchema: false });
        assert.equal(active.reply.completeness.complete, true);
        // The row is the one the list shows.
        const list = await h.post('changes', { directory: dir });
        assert.deepEqual(active.reply.changes[0], list.body.changes.find((c: ChangeSummary) => c.identity.name === 'other-one'));
        // An archived change is read from files, which the route line and the reasons say.
        assert.equal(both.reply.route.limitedToDefaultSchema, true); assert.ok(both.reply.completeness.reasons.includes('archived-from-files'));
      }
      const archived = await ask('only-old');
      assert.deepEqual(archived.found, [['only-old', '2026-02-02-only-old'], ['only-old', 'only-old']]); assert.deepEqual(archived.commands, []);
      for (const none of ['missing', 'archive', 'add', '2026-01-05-add-export']) {
        const nothing = await ask(none);
        assert.deepEqual([nothing.found, nothing.commands, nothing.reply.completeness], [[], [], { complete: true, reasons: [] }], none);
      }
    });
  }
  assertNoPaths();
});

test('named: an unusable name, and a name beside a continuation or the archive, are invalid', { skip: skipWindows }, async () => {
  const dir = changesRoot(['add-export']);
  await withService(depsOf({ command: fakeCommand(['add-export']), files: createFileRoute() }), async h => {
    for (const named of ['', '.', '..', 'a/b', 'a\\b', 'a\nb', 'a\u202eb', 'x'.repeat(OPENSPEC_LIMITS.entryNameChars + 1), 7, null, ['add-export']]) {
      assert.equal((await h.post('changes', { directory: dir, named })).status, 400, JSON.stringify(named));
    }
    for (const extra of [{ archived: true }, { archived: false }, { cursor: `c1.${placeAfter('add-export')}` }]) {
      assert.equal((await h.post('changes', { directory: dir, named: 'add-export', ...extra })).status, 400, JSON.stringify(extra));
    }
  });
});

test('named: the files are checked before a command, a link is not followed, and a failed command keeps its reason', { skip: skipWindows }, async () => {
  const names = ['add-export', 'trim-notes'];
  const ask = async (dir: string, command: CommandFake, named: string) => {
    let reply: any;
    await withService(depsOf({ command, files: createFileRoute() }), async h => { reply = await h.post('changes', { directory: dir, named }); });
    assert.equal(reply.status, 200);
    return reply.body;
  };
  // The change's own files, the root's settings, and another change's files, which are nothing to this one.
  for (const [file, held] of [['changes/add-export/.openspec.yaml', true], ['config.yaml', true], ['changes/trim-notes/.openspec.yaml', false]] as const) {
    const dir = changesRoot(names);
    symlinkSync(path.join(scratch, 'elsewhere.yaml'), path.join(dir, 'openspec', file));
    const command = fakeCommand(names);
    const body = await ask(dir, command, 'add-export');
    assert.deepEqual(namesIn(body), ['add-export']);
    assert.deepEqual(rootCommands(command), held ? [] : ['status:add-export', 'apply:add-export'], file);
    assert.equal(body.completeness.reasons.includes('file-linked'), held); assert.equal(body.route.limitedToDefaultSchema, held);
  }
  const linked = changesRoot(['trim-notes'], ['2026-01-05-trim-notes']);
  symlinkSync('trim-notes', path.join(linked, 'openspec/changes/add-export'));
  symlinkSync('2026-01-05-trim-notes', path.join(linked, 'openspec/changes/archive/2026-01-06-add-export'));
  const none = fakeCommand(['add-export', 'trim-notes']);
  const nothing = await ask(linked, none, 'add-export');
  assert.deepEqual(nothing.changes, []); assert.deepEqual(nothing.completeness, { complete: false, reasons: ['file-linked'] }); assert.deepEqual(rootCommands(none), []);

  const dir = changesRoot(names);
  const failed = await ask(dir, fakeCommand(names, { async status() { return { ok: false, outcome: 'failed', reason: 'command-failed' }; } }), 'add-export');
  assert.equal(failed.route.kind, 'command'); assert.deepEqual(namesIn(failed), ['add-export']); assert.ok(failed.completeness.reasons.includes('command-failed'));
  const unsupported = await ask(dir, fakeCommand(names, { async status() { return { ok: false, outcome: 'unsupported', reason: 'runtime-folder-in-root' }; } }), 'add-export');
  assert.equal(unsupported.route.reason, 'runtime-folder-in-root'); assert.deepEqual(namesIn(unsupported), ['add-export']);
  const unprobed = await ask(dir, fakeCommand(names, { async probe() { return { ok: false, outcome: 'failed', reason: 'reply-unusable' }; } }), 'add-export');
  assert.equal(unprobed.route.reason, 'version-check-failed'); assert.ok(unprobed.completeness.reasons.includes('reply-unusable')); assert.deepEqual(namesIn(unprobed), ['add-export']);
});

test('named: a change archived during the read is found in the archive, more than a page is a stated bound, and a slow read is only incomplete', { skip: skipWindows }, async () => {
  const dir = changesRoot(['add-export']);
  const real = createFileRoute();
  const moving = { ...real, async readChange(...args: Parameters<FileRoute['readChange']>) {
    if (args[1].archive !== null) return real.readChange(...args);
    mkdirSync(path.join(dir, 'openspec/changes/archive'), { recursive: true });
    renameSync(path.join(dir, 'openspec/changes/add-export'), path.join(dir, 'openspec/changes/archive/2026-01-05-add-export'));
    return null;
  } };
  await withService(depsOf({ files: moving }), async h => {
    const reply = await h.post('changes', { directory: dir, named: 'add-export' });
    assert.deepEqual(reply.body.changes.map((c: ChangeSummary) => c.identity.archive), ['2026-01-05-add-export']);
  });
  const many = changesRoot(['add-export'], Array.from({ length: 9 }, (_, i) => `2026-01-0${i + 1}-add-export`));
  await withService(depsOf({ files: real }), async h => {
    const reply = await h.post('changes', { directory: many, named: 'add-export' });
    assert.equal(reply.body.changes.length, OPENSPEC_LIMITS.activeChangesPerPage); assert.equal(reply.body.next, null);
    assert.equal(reply.body.changes[1].identity.archive, '2026-01-09-add-export');
    assert.ok(reply.body.completeness.reasons.includes('bound-reached'));
  });
  const slow = fakeCommand(['add-export'], { async status(scope) { await new Promise<void>(resolve => scope.signal.addEventListener('abort', () => resolve(), { once: true })); return { ok: false, outcome: 'failed', reason: 'command-timed-out' }; } });
  await withService(depsOf({ command: slow, files: real }), async h => {
    const reply = await h.post('changes', { directory: many, named: 'add-export' });
    assert.deepEqual([reply.body.changes, reply.body.next, reply.body.completeness], [[], null, { complete: false, reasons: ['request-timed-out'] }]);
  }, { facade: { requestDeadlineMs: 150 } });
});

test('named: a store is asked under its own root and token', { skip: skipWindows }, async () => {
  const dir = changesRoot(['add-export']);
  const reader = createConfinedReader();
  const stores = [{ id: 'shared-specs', root: await reader.open(changesRoot(['trim-notes'], ['2026-01-05-trim-notes'])) }] as ServiceOnlyStore[];
  const command = fakeCommand(['trim-notes'], { async stores() { return ok(stores); } });
  await withService(depsOf({ reader, command, files: createFileRoute() }), async h => {
    const origin = { kind: 'store', storeId: 'shared-specs' };
    const reply = await h.post('changes', { directory: dir, store: 'shared-specs', named: 'trim-notes' });
    assert.deepEqual(reply.body.changes.map((c: ChangeSummary) => c.identity), [{ origin, name: 'trim-notes', archive: null }, { origin, name: 'trim-notes', archive: '2026-01-05-trim-notes' }]);
    assert.deepEqual((await h.post('changes', { directory: dir, named: 'trim-notes' })).body.changes, []);
  });
});
