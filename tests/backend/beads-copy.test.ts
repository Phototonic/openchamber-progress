import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  appendFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, symlinkSync, utimesSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createBeadsCopies, nodeBeadsCopyFs, type BeadsCommandFolder, type BeadsCopiesOptions, type BeadsCopy, type BeadsCopyEvent, type BeadsCopyFs, type BeadsRunFolder } from '../../service/beads-copy.ts';
import { createBeadsStores, type BeadsStoreRequest, type FoundBeadsStore } from '../../service/beads-store.ts';
import { STOP_LIMITS, createProcessRunner } from '../../service/command-process.ts';
import type { FsDialect } from '../../service/openspec-root.ts';
import { BEADS_LIMITS, BEADS_RUN_FOLDER } from '../../shared/beads.ts';
import { RUNTIME_FOLDER, isRunFolderName, type RuntimeEnvironment } from '../../shared/openspec.ts';
import { DATA_FILES, JOURNAL, METADATA, TABLE, WindowsFs, fault, nomsOf, plantStore, snapshot, watchedDialect } from './beads-fixture.ts';

// The private copy of a Beads store. It holds private data and is made and removed beside the person's own files, so
// every rule has a case here. All folders are synthetic and `bd` is never started (see beads-copy-real.test.ts).

const skipWindows = process.platform === 'win32' ? 'the case needs a POSIX file system' : false;
const scratch = mkdtempSync(path.join(realpathSync(tmpdir()), 'beads-copy-'));
after(() => rmSync(scratch, { recursive: true, force: true }));
let counter = 0;
const folder = (name: string): string => { const dir = path.join(scratch, `${name}-${++counter}`); mkdirSync(dir, { mode: 0o700 }); return dir; };
const project = (): string => { const dir = folder('project'); plantStore(dir); return dir; };
const posixEnv = (base: string, extra: Partial<RuntimeEnvironment> = {}): RuntimeEnvironment => ({ platform: 'posix', xdgStateHome: base, protectedFolders: [], ...extra });
const runsOf = (base: string): string => path.join(base, RUNTIME_FOLDER.name, BEADS_RUN_FOLDER.parentName);
const runNames = (base: string): string[] => existsSync(runsOf(base)) ? readdirSync(runsOf(base)) : [];

async function find(request: BeadsStoreRequest, dialect?: FsDialect): Promise<FoundBeadsStore> {
  const found = await createBeadsStores({ dialect }).find(request);
  assert.equal(found.state, 'ready', JSON.stringify(found));
  return (found as { store: FoundBeadsStore }).store;
}
function setup(options: Partial<BeadsCopiesOptions> = {}, base = folder('state')) {
  const events: BeadsCopyEvent[] = [];
  const copies = createBeadsCopies({ environment: posixEnv(base), sleep: () => new Promise(resolve => setImmediate(resolve)), observe: event => events.push(event), ...options });
  return { base, copies, events, left: () => events.flatMap(event => event.kind === 'left' ? [event.diagnostic] : []) };
}
async function copied(copies: ReturnType<typeof createBeadsCopies>, store: FoundBeadsStore): Promise<BeadsCopy> {
  const result = await copies.copy(store);
  assert.equal(result.ok, true, JSON.stringify(result));
  return (result as { copy: BeadsCopy }).copy;
}
async function used(shared: BeadsRunFolder): Promise<BeadsCommandFolder> {
  const use = await shared.acquire();
  assert.equal(use.ok, true);
  return (use as { run: BeadsCommandFolder }).run;
}
/** The system's file system with a hook before each call. */
function hooked(before: (op: keyof BeadsCopyFs | 'write' | 'close', file: string) => void | Promise<void>): BeadsCopyFs {
  const real = nodeBeadsCopyFs();
  const wrap = (op: keyof BeadsCopyFs) => async (...args: unknown[]) => { await before(op, String(args[0])); return (real[op] as (...a: unknown[]) => unknown)(...args); };
  return {
    ...real,
    ...Object.fromEntries((['lstat', 'realpath', 'realpathPlain', 'mkdir', 'unlink', 'rmdir', 'readdir'] as const).map(op => [op, wrap(op)])),
    async create(file) {
      await before('create', file);
      const out = await real.create(file);
      return { async write(bytes) { await before('write', file); await out.write(bytes); }, async close() { await out.close(); await before('close', file); } };
    },
  } as BeadsCopyFs;
}
const OLD_MS = BEADS_RUN_FOLDER.clearAfterMs + 60_000;
const age = (file: string, ms = OLD_MS): void => { const t = new Date(Date.now() - ms); utimesSync(file, t, t); };

// ---------------------------------------------------------------------------------------------
// What a copy is
// ---------------------------------------------------------------------------------------------

test('a copy holds the known data files and neutral settings, for the owner only, and the source is untouched', { skip: skipWindows }, async () => {
  const dir = project();
  const before = snapshot(dir);
  const { base, copies } = setup();
  const umask = process.umask(0);
  let copy: BeadsCopy;
  try { copy = await copied(copies, await find({ directory: dir })); } finally { process.umask(umask); }
  const run = await used(copy);
  const root = path.dirname(run.directory);
  assert.equal(path.dirname(root), runsOf(base));
  assert.equal(isRunFolderName(path.basename(root)), true);
  const { store: beads, home, work, tmp } = Object.fromEntries(['store', 'home', 'work', 'tmp'].map(name => [name, path.join(root, name)])) as Record<string, string>;
  assert.equal(run.directory, work);
  assert.deepEqual(run.environment, { HOME: home, BEADS_DIR: beads, TMPDIR: tmp });
  const data = path.join('store', 'embeddeddolt', 'demo', '.dolt');
  const files = readdirSync(root, { recursive: true, withFileTypes: true }).filter(e => e.isFile()).map(e => path.relative(root, path.join(e.parentPath, e.name)));
  assert.deepEqual(files.sort(), [...Object.keys(DATA_FILES).map(name => path.join(data, 'noms', name)), path.join(data, 'repo_state.json'), path.join('store', 'metadata.json'), path.join('store', 'config.yaml')].sort());
  for (const [name, text] of Object.entries(DATA_FILES)) assert.equal(readFileSync(path.join(root, data, 'noms', name), 'utf8'), text);
  assert.deepEqual(JSON.parse(readFileSync(path.join(beads!, 'metadata.json'), 'utf8')), METADATA);
  assert.equal(readFileSync(path.join(beads!, 'config.yaml'), 'utf8'), '');
  assert.deepEqual(JSON.parse(readFileSync(path.join(root, data, 'repo_state.json'), 'utf8')), { head: 'refs/heads/main', remotes: {}, backups: {}, branches: {} });
  for (const entry of readdirSync(runsOf(base), { recursive: true, withFileTypes: true })) assert.equal(lstatSync(path.join(entry.parentPath, entry.name)).mode & 0o777, entry.isDirectory() ? 0o700 : 0o600, entry.name);
  assert.deepEqual(await (await find({ directory: dir })).mark().then(mark => mark.ok && mark.mark), copy.mark);
  assert.deepEqual(await run.release(true), { removed: false, diagnostic: null });
  assert.deepEqual(await copy.release(), { removed: true, diagnostic: null });
  assert.deepEqual(runNames(base), []);
  assert.deepEqual(snapshot(dir), before);
});

test('the version command gets the same folder without any data', { skip: skipWindows }, async () => {
  const dialect = watchedDialect();
  const store = await find({ directory: project() }, dialect);
  dialect.touched.length = 0;
  const { base, copies } = setup();
  const result = await copies.blank(store);
  assert.ok(result.ok);
  const run = await used(result.folder);
  assert.deepEqual(readdirSync(path.dirname(run.directory), { recursive: true }).sort(), ['home', 'store', 'tmp', 'work']);
  assert.equal(await run.unchanged(), true);
  assert.deepEqual(dialect.touched, []);
  await run.release(true);
  await result.folder.release();
  assert.deepEqual(runNames(base), []);
});

test('a runtime folder in the project, its main checkout or a protected folder is refused before anything is made', { skip: skipWindows }, async () => {
  const dir = project();
  const store = await find({ directory: dir });
  const base = path.join(dir, 'state');
  mkdirSync(base);
  const before = snapshot(dir);
  assert.deepEqual(await setup({}, base).copies.copy(store), { ok: false, reason: 'runtime-folder-in-root' });
  const listed = folder('project');
  mkdirSync(path.join(listed, '.beads'));
  writeFileSync(path.join(listed, '.beads', 'redirect'), path.join(dir, '.beads'));
  assert.deepEqual(await setup({}, base).copies.copy(await find({ directory: listed, listed: [dir] })), { ok: false, reason: 'runtime-folder-in-root' });
  assert.deepEqual(snapshot(dir), before);
  const state = folder('state');
  assert.deepEqual(await setup({ environment: posixEnv(state, { protectedFolders: [state] }) }).copies.copy(store), { ok: false, reason: 'runtime-folder-unusable' });
  assert.deepEqual(readdirSync(state), []);
});

// ---------------------------------------------------------------------------------------------
// One moment
// ---------------------------------------------------------------------------------------------

/** A store whose files change right after the `nth` open of a table, and how often that happened. */
function restless(dir: string, change: (n: number) => void): FsDialect {
  let n = 0;
  return watchedDialect({ open: async (file, real) => { const handle = await real(); if (file.endsWith(TABLE)) change(++n); return handle; } });
}

test('a store that changes while it is copied is copied again, and the copy is the last moment only', { skip: skipWindows }, async () => {
  const dir = project();
  const noms = nomsOf(dir);
  const store = await find({ directory: dir }, restless(dir, n => {
    if (n === 1) { writeFileSync(path.join(noms, '1'.repeat(32)), 'short lived'); appendFileSync(path.join(noms, JOURNAL), ' one'); }
    if (n === 2) { rmSync(path.join(noms, '1'.repeat(32))); writeFileSync(path.join(noms, 'x'), 'new manifest text'); renameSync(path.join(noms, 'x'), path.join(noms, 'manifest')); }
  }));
  const { base, copies } = setup();
  const copy = await copied(copies, store);
  const target = path.join((await used(copy)).environment.BEADS_DIR!, 'embeddeddolt', 'demo', '.dolt', 'noms');
  for (const name of ['manifest', JOURNAL, TABLE]) assert.equal(readFileSync(path.join(target, name), 'utf8'), readFileSync(path.join(noms, name), 'utf8'));
  assert.equal(existsSync(path.join(target, '1'.repeat(32))), false, 'nothing of an earlier attempt is left');
  assert.equal(runNames(base).length, 1);
});

test('a store that never rests is given up after five attempts and nothing is left', { skip: skipWindows }, async () => {
  for (const [what, change] of [['a growing journal', (noms: string) => appendFileSync(path.join(noms, JOURNAL), 'x')], ['a growing table', (noms: string) => appendFileSync(path.join(noms, TABLE), 'x')],
    ['a rewrite of the same size', (noms: string) => writeFileSync(path.join(noms, 'manifest'), 'x'.repeat(DATA_FILES.manifest!.length))]] as const) {
    const dir = project();
    let attempts = 0;
    const { base, copies } = setup();
    assert.deepEqual(await copies.copy(await find({ directory: dir }, restless(dir, n => { attempts = n; change(nomsOf(dir)); }))), { ok: false, reason: 'store-changing' }, what);
    assert.equal(attempts, BEADS_LIMITS.copyAttempts);
    assert.deepEqual(runNames(base), []);
  }
});

test('a store that turns out to be refused, replaced or unreadable leaves no partial copy', { skip: skipWindows }, async () => {
  const cases: [string, (dir: string) => void, string][] = [
    ['a new unknown name', dir => writeFileSync(path.join(nomsOf(dir), 'odd'), ''), 'store-layout-unknown'],
    ['a planted link', dir => symlinkSync('/etc/hostname', path.join(nomsOf(dir), '2'.repeat(32))), 'store-linked'],
    ['another store in its place', dir => { renameSync(path.join(dir, '.beads'), path.join(dir, 'old')); plantStore(dir); }, 'conflict'],
  ];
  for (const [what, change, reason] of cases) {
    const dir = project();
    const { base, copies } = setup();
    assert.deepEqual(await copies.copy(await find({ directory: dir }, restless(dir, n => { if (n === 1) change(dir); }))), { ok: false, reason }, what);
    assert.deepEqual(runNames(base), [], what);
  }
  const failing = watchedDialect({ open: async (file, real) => { const handle = await real(); return file.endsWith(TABLE) ? { ...handle, read: async () => { throw fault('EIO'); } } : handle; } });
  const { base, copies } = setup();
  assert.deepEqual(await copies.copy(await find({ directory: project() }, failing)), { ok: false, reason: 'store-unreadable' });
  assert.deepEqual(runNames(base), []);
});

test('a full disk or any other failure of our own folder is `copy-failed` and leaves nothing', { skip: skipWindows }, async () => {
  const store = await find({ directory: project() });
  for (const [op, match] of [['mkdir', /home$/], ['mkdir', /oldgen$/], ['create', new RegExp(TABLE)], ['write', new RegExp(JOURNAL)], ['close', /manifest$/], ['write', /metadata\.json$/], ['create', /repo_state/]] as const) {
    const { base, copies } = setup({ fs: hooked((at, file) => { if (at === op && match.test(file)) throw fault('ENOSPC'); }) });
    assert.deepEqual(await copies.copy(store), { ok: false, reason: 'copy-failed' }, `${op} ${match}`);
    assert.deepEqual(runNames(base), [], `${op} ${match}`);
  }
});

// ---------------------------------------------------------------------------------------------
// Several users of one copy
// ---------------------------------------------------------------------------------------------

test('the copy goes with its last user, whoever that is, and only after the command exited', { skip: skipWindows }, async () => {
  const { base, copies } = setup();
  const copy = await copied(copies, await find({ directory: project() }));
  const [a, b] = [await used(copy), await used(copy)];
  assert.equal(a.directory, b.directory);
  assert.deepEqual(await copy.release(), { removed: false, diagnostic: null });
  assert.deepEqual(await copy.release(), { removed: false, diagnostic: null });
  assert.deepEqual(await a.release(true), { removed: false, diagnostic: null });
  await a.release(true); // a second call is not a second user
  assert.deepEqual(await b.release(false), { removed: false, diagnostic: 'not-exited' });
  assert.equal(runNames(base).length, 1);
  const late = await used(copy);
  assert.deepEqual(await b.release(true), { removed: false, diagnostic: null });
  assert.deepEqual(await late.release(true), { removed: true, diagnostic: null });
  assert.deepEqual(runNames(base), []);
  assert.deepEqual(await copy.acquire(), { ok: false, reason: 'copy-failed' });
});

test('a command knows when the store it was made from was replaced, not when it was written to', { skip: skipWindows }, async () => {
  const dir = project();
  const { copies } = setup();
  const copy = await copied(copies, await find({ directory: dir }));
  const run = await used(copy);
  appendFileSync(path.join(nomsOf(dir), JOURNAL), 'x');
  assert.equal(await run.unchanged(), true);
  renameSync(path.join(dir, '.beads'), path.join(dir, 'old'));
  plantStore(dir);
  assert.equal(await run.unchanged(), false);
  await run.release(true);
  await copy.release();
});

test('the shared runner starts several commands in one copy and a failed first start once more', { skip: skipWindows, timeout: 30_000 }, async () => {
  const { base, copies } = setup();
  const copy = await copied(copies, await find({ directory: project() }));
  const events: string[] = [];
  const runner = createProcessRunner<'copy-failed'>({
    platform: 'posix', env: { PATH: '/usr/bin:/bin' }, programs: ['node'], passed: [], switches: {}, reportsError: () => false,
    resolver: { resolve: async () => ({ ok: true, program: process.execPath, leadingArguments: [] }) } as never,
    limits: { deadlineMs: 20_000, outputBytes: 65_536, concurrent: 2, ...STOP_LIMITS, quickFailMs: 20_000 }, observe: event => events.push(event.kind),
  });
  const prepared = await runner.prepare([]);
  assert.ok(prepared.ok);
  // Fails with no reply the first time it runs in this copy.
  const script = "const fs=require('fs');const mark=process.argv[1];if(!fs.existsSync(mark)){fs.writeFileSync(mark,'');process.exit(1)}console.log(JSON.stringify({cwd:process.cwd(),home:process.env.HOME,store:fs.existsSync(process.env.BEADS_DIR+'/metadata.json')}))";
  const start = (name: string) => runner.execute<BeadsCommandFolder, unknown>({
    prepared: prepared.value, args: ['-e', script, name], acquire: () => copy.acquire(), environment: run => run.environment, map: async reply => ({ ok: true, value: reply }),
  });
  const outcomes = await Promise.all(['a', 'b', 'c'].map(start));
  await runner.drain();
  const root = path.join(runsOf(base), runNames(base)[0]!);
  for (const outcome of outcomes) assert.deepEqual(outcome, { kind: 'ok', value: { cwd: path.join(root, 'work'), home: path.join(root, 'home'), store: true } });
  assert.equal(events.filter(kind => kind === 'retry').length, 3);
  assert.deepEqual(await copy.release(), { removed: true, diagnostic: null });
  assert.deepEqual(runNames(base), []);
});

test('two requests at once get two copies and one clean-up pass', { skip: skipWindows }, async () => {
  const { base, copies, events } = setup();
  const store = await find({ directory: project() });
  const [a, b] = await Promise.all([copied(copies, store), copied(copies, store)]);
  assert.equal(runNames(base).length, 2);
  assert.equal(a.mark, b.mark);
  assert.deepEqual(await a.release(), { removed: true, diagnostic: null });
  assert.equal(existsSync(path.join((await used(b)).environment.BEADS_DIR!, 'metadata.json')), true);
  assert.equal(events.filter(event => event.kind === 'cleared').length, 1);
});

// ---------------------------------------------------------------------------------------------
// Cancelled requests and the end of the service
// ---------------------------------------------------------------------------------------------

/** A dialect whose table read waits until `go` is called; `reached` resolves when it waits. */
function hanging() {
  let go: () => void = () => undefined, arrived: () => void = () => undefined;
  const gate = new Promise<void>(resolve => { go = resolve; });
  const reached = new Promise<void>(resolve => { arrived = resolve; });
  const dialect = watchedDialect({ open: async (file, real) => { const handle = await real(); return file.endsWith(TABLE) ? { ...handle, read: async (buffer, position) => { arrived(); await gate; return handle.read(buffer, position); } } : handle; } });
  return { dialect, reached, go: () => go() };
}

test('a cancelled request is answered at once and its copy is removed even when the file system answers late', { skip: skipWindows, timeout: 20_000 }, async () => {
  const slow = hanging();
  const { base, copies } = setup();
  const request = new AbortController();
  const pending = copies.copy(await find({ directory: project() }, slow.dialect), request.signal);
  await slow.reached;
  request.abort();
  assert.deepEqual(await pending, { ok: false, reason: 'request-timed-out' });
  const down = copies.shutdown();
  slow.go();
  await down;
  assert.deepEqual(runNames(base), []);
  const fresh = setup();
  assert.deepEqual(await fresh.copies.copy(await find({ directory: project() }), AbortSignal.abort()), { ok: false, reason: 'request-timed-out' });
  assert.deepEqual(await fresh.copies.blank(await find({ directory: project() }), AbortSignal.abort()), { ok: false, reason: 'request-timed-out' });
  assert.deepEqual(readdirSync(fresh.base), []);
});

test('a request that ends at any step of a copy leaves nothing', { skip: skipWindows, timeout: 30_000 }, async () => {
  const store = await find({ directory: project() });
  // Without data nothing looks at the signal on the way, so a folder that is finished too late must be let go by itself.
  const makers = { copy: (copies: ReturnType<typeof createBeadsCopies>, signal?: AbortSignal) => copies.copy(store, signal), blank: (copies: ReturnType<typeof createBeadsCopies>, signal?: AbortSignal) => copies.blank(store, signal) };
  const letGo = async (result: Awaited<ReturnType<typeof makers.copy>> | Awaited<ReturnType<typeof makers.blank>>): Promise<void> => { if (result.ok) await ('copy' in result ? result.copy : result.folder).release(); };
  for (const [what, make] of Object.entries(makers)) {
    let steps = 0;
    await letGo(await make(setup({ fs: hooked(() => { steps++; }) }).copies));
    assert.ok(steps > 10);
    for (let stopAt = 1; stopAt <= steps; stopAt++) {
      let step = 0;
      const request = new AbortController();
      const { base, copies } = setup({ fs: hooked(() => { if (++step === stopAt) request.abort(); }) });
      const result = await make(copies, request.signal);
      if (!result.ok) assert.equal(result.reason, 'request-timed-out', `${what} ${stopAt}`);
      await letGo(result);
      await copies.shutdown();
      assert.deepEqual(runNames(base), [], `${what}: step ${stopAt} of ${steps}`);
    }
  }
});

test('the end of the service stops copies in progress, waits for copies in use and starts no new one', { skip: skipWindows, timeout: 20_000 }, async () => {
  const slow = hanging();
  const { base, copies } = setup();
  const inUse = await copied(copies, await find({ directory: project() }));
  const run = await used(inUse);
  const pending = copies.copy(await find({ directory: project() }, slow.dialect));
  await slow.reached;
  let ended = false;
  const down = copies.shutdown().then(() => { ended = true; });
  assert.deepEqual(await pending, { ok: false, reason: 'copy-failed' });
  slow.go();
  assert.deepEqual(await inUse.acquire(), { ok: false, reason: 'copy-failed' });
  assert.deepEqual(await copies.copy(await find({ directory: project() })), { ok: false, reason: 'copy-failed' });
  await inUse.release();
  await new Promise(resolve => setTimeout(resolve, 50));
  assert.equal(ended, false, 'a command still has it');
  await run.release(true);
  await down;
  assert.deepEqual(runNames(base), []);
});

test('no more than two copies exist at once; the next one waits until a folder is gone, or until its request ends', { skip: skipWindows, timeout: 20_000 }, async () => {
  const { base, copies } = setup();
  const stores = await Promise.all([1, 2, 3, 4].map(() => find({ directory: project() })));
  const first = await copied(copies, stores[0]!), second = await copied(copies, stores[1]!);
  const run = await used(first);
  const request = new AbortController();
  let third: BeadsCopy | null = null;
  const leaving = copies.copy(stores[2]!, request.signal), waiting = copied(copies, stores[3]!).then(copy => { third = copy; return copy; });
  // The version check needs no place: its folder holds no data.
  const blank = await copies.blank(stores[2]!);
  assert.ok(blank.ok);
  await blank.folder.release();
  await first.release();
  await new Promise(resolve => setTimeout(resolve, 50));
  assert.deepEqual([third, runNames(base).length], [null, 2], 'a command still uses the first one');
  request.abort();
  assert.deepEqual(await leaving, { ok: false, reason: 'request-timed-out' });
  await run.release(true);
  await (await waiting).release();
  await second.release();
  // Every place came back, also after copies that failed.
  const full = setup({ fs: hooked(op => { if (op === 'write') throw fault('ENOSPC'); }) });
  for (let n = 0; n < 4; n++) assert.deepEqual(await full.copies.copy(stores[0]!), { ok: false, reason: 'copy-failed' });
  const last = await Promise.all([copied(copies, stores[0]!), copied(copies, stores[1]!)]);
  const late = copies.copy(stores[2]!);
  const down = copies.shutdown();
  assert.deepEqual(await late, { ok: false, reason: 'copy-failed' }, 'the end of the service ends the wait');
  for (const copy of last) await copy.release();
  await down;
  assert.deepEqual(runNames(base), []);
});

// ---------------------------------------------------------------------------------------------
// Removal
// ---------------------------------------------------------------------------------------------

test('removal unlinks whatever `bd` left, follows no link and leaves an unexpected folder with a fixed code', { skip: skipWindows }, async () => {
  const precious = folder('precious');
  writeFileSync(path.join(precious, 'keep.txt'), 'keep');
  const before = snapshot(precious);
  const { base, copies, left } = setup();
  const dress = (run: BeadsCommandFolder): string => {
    const { BEADS_DIR: beads, HOME: home, TMPDIR: tmp } = run.environment as Record<string, string>;
    const data = path.join(beads!, 'embeddeddolt', 'demo', '.dolt');
    mkdirSync(path.join(data, 'temptf'));
    mkdirSync(path.join(home!, '.dolt'));
    for (const file of [path.join(data, 'temptf', 'x'), path.join(home!, '.dolt', 'config_global.json'), path.join(tmp!, 'odd name'), path.join(data, 'noms', 'nbs_manifest_1'), path.join(beads!, 'embeddeddolt', '.lock'), path.join(run.directory, 'x')]) writeFileSync(file, '');
    symlinkSync(precious, path.join(run.directory, 'link'));
    symlinkSync(path.join(precious, 'keep.txt'), path.join(tmp!, 'link'));
    // A folder of the layout replaced by a link is an entry like any other.
    rmSync(path.join(data, 'noms', 'oldgen'), { recursive: true });
    symlinkSync(precious, path.join(data, 'noms', 'oldgen'));
    return data;
  };
  const plain = await copied(copies, await find({ directory: project() }));
  const first = await used(plain);
  dress(first);
  await first.release(true);
  assert.deepEqual(await plain.release(), { removed: true, diagnostic: null });
  assert.deepEqual(runNames(base), []);

  const odd = await copied(copies, await find({ directory: project() }));
  const second = await used(odd);
  const data = dress(second);
  mkdirSync(path.join(data, 'unexpected'));
  writeFileSync(path.join(data, 'unexpected', 'file'), 'left');
  await second.release(true);
  assert.deepEqual(await odd.release(), { removed: false, diagnostic: 'unexpected-folder' });
  assert.deepEqual(left(), ['unexpected-folder']);
  const root = path.dirname(second.directory);
  assert.deepEqual(readdirSync(root, { recursive: true, withFileTypes: true }).filter(e => !e.isDirectory()).map(e => path.join(e.parentPath, e.name)), [path.join(data, 'unexpected', 'file')], 'all other data is gone');
  assert.deepEqual(snapshot(precious), before);
});

test('something else in the place of the run folder is not touched', { skip: skipWindows }, async () => {
  const precious = folder('precious');
  mkdirSync(path.join(precious, 'store'));
  writeFileSync(path.join(precious, 'store', 'metadata.json'), 'keep');
  const before = snapshot(precious);
  for (const swap of ['link', 'folder'] as const) {
    const { copies } = setup();
    const copy = await copied(copies, await find({ directory: project() }));
    const run = await used(copy);
    const root = path.dirname(run.directory);
    renameSync(root, `${root}-moved`);
    if (swap === 'link') symlinkSync(precious, root); else { mkdirSync(path.join(root, 'store'), { recursive: true }); writeFileSync(path.join(root, 'store', 'x'), 'keep'); }
    await run.release(true);
    assert.deepEqual(await copy.release(), { removed: false, diagnostic: 'not-a-run-folder' });
    assert.equal(existsSync(`${root}-moved`), true);
    if (swap === 'folder') assert.equal(readFileSync(path.join(root, 'store', 'x'), 'utf8'), 'keep');
  }
  assert.deepEqual(snapshot(precious), before);
});

test('an entry that stays busy is tried a few times, then before the next copy and at the end', { skip: skipWindows }, async () => {
  let held = true, tries = 0;
  const { base, copies, left } = setup({ fs: hooked((op, file) => { if (held && op === 'unlink' && file.endsWith(TABLE)) { tries++; throw fault('EBUSY'); } }) });
  const store = await find({ directory: project() });
  assert.deepEqual(await (await copied(copies, store)).release(), { removed: false, diagnostic: 'entry-busy' });
  assert.deepEqual([tries, left(), runNames(base).length], [4, ['entry-busy'], 1]);
  held = false;
  const next = await copied(copies, store);
  assert.equal(runNames(base).length, 1);
  held = true;
  await next.release();
  held = false;
  await copies.shutdown();
  assert.deepEqual(runNames(base), []);
});

// ---------------------------------------------------------------------------------------------
// After a crash
// ---------------------------------------------------------------------------------------------

const hex = (n: number): string => n.toString(16).padStart(32, '0');
function leftover(base: string, name: string, ms = OLD_MS): string {
  const dir = path.join(runsOf(base), name);
  mkdirSync(path.join(dir, 'store', 'embeddeddolt', 'other-db', '.dolt', 'noms', 'oldgen'), { recursive: true, mode: 0o700 });
  mkdirSync(path.join(dir, 'home', '.dolt'), { recursive: true });
  for (const file of ['store/metadata.json', `store/embeddeddolt/other-db/.dolt/noms/${TABLE}`, 'home/.dolt/x']) writeFileSync(path.join(dir, file), 'x');
  age(dir, ms);
  return dir;
}

test('old leftovers are cleared before the first copy of a service run, and only what is certainly ours', { skip: skipWindows }, async () => {
  const precious = folder('precious');
  writeFileSync(path.join(precious, 'keep'), 'keep');
  const base = folder('state');
  mkdirSync(runsOf(base), { recursive: true, mode: 0o700 });
  leftover(base, hex(1));
  const partial = path.join(runsOf(base), hex(2));
  mkdirSync(partial);
  age(partial);
  const kept = [leftover(base, hex(3), BEADS_RUN_FOLDER.clearAfterMs - 5000), leftover(base, 'notes'), leftover(base, hex(4).toUpperCase().replace('4', 'F'))];
  const odd = leftover(base, hex(5));
  mkdirSync(path.join(odd, 'mine'));
  age(odd);
  symlinkSync(precious, path.join(runsOf(base), hex(6)));
  writeFileSync(path.join(runsOf(base), hex(7)), 'file');
  age(path.join(runsOf(base), hex(7)));
  const openspecRuns = path.join(base, RUNTIME_FOLDER.name, RUNTIME_FOLDER.runsName, hex(8));
  mkdirSync(openspecRuns, { recursive: true });
  age(openspecRuns);
  const later = Date.now() + OLD_MS;

  const { copies, events } = setup({}, base);
  const store = await find({ directory: project() });
  const copy = await copied(copies, store);
  const result = events.flatMap(event => event.kind === 'cleared' ? [event.result] : []);
  assert.equal(result.length, 1);
  assert.equal(result[0]!.cleared, 2);
  assert.deepEqual(Object.fromEntries(result[0]!.left.map(e => [e.name, e.diagnostic])), { notes: 'name-not-pattern', [path.basename(kept[2]!)]: 'name-not-pattern', [hex(5)]: 'unexpected-folder', [hex(7)]: 'not-a-run-folder' });
  for (const dir of [...kept, path.join(odd, 'mine'), openspecRuns, path.join(runsOf(base), hex(6))]) assert.equal(existsSync(dir), true, dir);
  assert.equal(existsSync(path.join(odd, 'store')), false);
  assert.equal(readFileSync(path.join(precious, 'keep'), 'utf8'), 'keep');

  // Only once, and a link is never entered however old it is.
  leftover(base, hex(9));
  await copied(copies, store);
  assert.equal(existsSync(path.join(runsOf(base), hex(9))), true);
  await copy.release();
  const again = await setup({ now: () => later + OLD_MS }, base).copies.clearLeftovers();
  assert.equal(again.left.find(e => e.name === hex(6))?.diagnostic, 'not-a-run-folder');
  assert.equal(readFileSync(path.join(precious, 'keep'), 'utf8'), 'keep');
});

test('the clean-up alone creates nothing, a slow one holds no request and one that failed is tried again', { skip: skipWindows, timeout: 20_000 }, async () => {
  const idle = setup();
  assert.deepEqual(await idle.copies.clearLeftovers(), { state: 'absent', cleared: 0, left: [] });
  assert.deepEqual(readdirSync(idle.base), []);

  const store = await find({ directory: project() });
  const never = setup({ clearBudgetMs: 20, fs: hooked((op, file) => op === 'readdir' && file.endsWith(BEADS_RUN_FOLDER.parentName) ? new Promise<void>(() => undefined) : undefined) });
  await (await copied(never.copies, store)).release();
  assert.deepEqual(never.events, []);

  let failures = 1;
  const flaky = setup({ fs: hooked((op, file) => { if (op === 'readdir' && file.endsWith(BEADS_RUN_FOLDER.parentName) && failures-- > 0) throw fault('EIO'); }) });
  for (let n = 0; n < 3; n++) await (await copied(flaky.copies, store)).release();
  assert.deepEqual(flaky.events.map(event => event.kind === 'cleared' && event.result.state), ['unexamined', 'examined']);
});

// ---------------------------------------------------------------------------------------------
// Static rules
// ---------------------------------------------------------------------------------------------

test('no tree-removing call exists, and the finder cannot write', () => {
  const read = (file: string): string => readFileSync(path.resolve(file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
  const forbidden = /\brm\s*\(|\brmSync\b|\brimraf\b|\brecursive\b|\bforce\s*:|\bemptyDir\b|\bunlinkSync\b|\brmdirSync\b|\bcopyFile\s*\(\s*(?:P|path)|\bcp\s*\(|\brename\b|\bchild_process\b/;
  const copy = read('service/beads-copy.ts'), store = read('service/beads-store.ts');
  for (const bad of ['fsp.rm(x)', 'fs.rmSync(x)', '{ recursive: true }', 'fsp.rename(a, b)']) assert.ok(forbidden.test(bad), bad);
  for (const source of [copy, store]) assert.equal(forbidden.exec(source), null);
  assert.deepEqual([...copy.matchAll(/\bfsp\.(\w+)/g)].map(m => m[1]), ['open'], 'the one way to make a file');
  assert.match(copy, /O_WRONLY \| constants\.O_CREAT \| constants\.O_EXCL/);
  assert.doesNotMatch(store, /node:fs|\.(?:write|mkdir|unlink|rmdir|create)\(/);
});

// ---------------------------------------------------------------------------------------------
// Windows rules
// ---------------------------------------------------------------------------------------------

const LOCAL = 'C:\\Users\\sample\\AppData\\Local';
const WIN_RUNS = `${LOCAL}\\${RUNTIME_FOLDER.name}\\${BEADS_RUN_FOLDER.parentName}`;
async function windowsSetup(localAppData = LOCAL) {
  const w = new WindowsFs();
  w.mkdirs(LOCAL);
  w.plantStore('C:\\Work\\Sample');
  const copies = createBeadsCopies({ environment: { platform: 'windows', localAppData, protectedFolders: [] }, fs: w.copyFs, sleep: async () => undefined });
  return { w, copies, store: await find({ directory: 'C:\\Work\\Sample' }, w.dialect) };
}

test('Windows: a copy is made and removed by drive paths, with the variables Windows programs read', async () => {
  const { w, copies, store } = await windowsSetup();
  const copy = await copied(copies, store);
  const run = await used(copy);
  const root = path.win32.dirname(run.directory);
  assert.equal(path.win32.dirname(root), WIN_RUNS);
  assert.deepEqual(run.environment, { HOME: `${root}\\home`, USERPROFILE: `${root}\\home`, APPDATA: `${root}\\home\\AppData\\Roaming`, LOCALAPPDATA: `${root}\\home\\AppData\\Local`, BEADS_DIR: `${root}\\store`, TEMP: `${root}\\tmp`, TMP: `${root}\\tmp` });
  assert.equal(Buffer.from(w.node(`${root}\\store\\embeddeddolt\\demo\\.dolt\\noms\\${TABLE}`)!.bytes).toString(), DATA_FILES[TABLE]);
  for (const folder of ['Roaming', 'Local'].map(name => `${root}\\home\\AppData\\${name}`)) { assert.equal(w.node(folder)?.kind, 'directory', folder); w.file(`${folder}\\settings.json`, '{}'); }
  // Junctions are removed as folder entries, their target is not.
  w.add(`${root}\\work\\junction`, 'link', { target: 'C:\\Work\\Sample' });
  w.add(`${root}\\tmp\\other`, 'directory', { reparse: true });
  await run.release(true);
  assert.deepEqual(await copy.release(), { removed: false, diagnostic: 'unexpected-folder' });
  for (const name of ['work', 'home', 'store']) assert.equal(w.node(`${root}\\${name}`), undefined, name);
  assert.ok(w.node(`${root}\\tmp\\other`), 'another kind of reparse point is left');
  assert.ok(w.node(`C:\\Work\\Sample\\.beads\\metadata.json`));
  const changing = w.calls.filter(call => /^(?:mkdir|create|write|unlink|rmdir) /.test(call));
  assert.ok(changing.length > 10);
  assert.deepEqual(changing.filter(call => !call.slice(call.indexOf(' ') + 1).toLowerCase().startsWith(`${LOCAL}\\${RUNTIME_FOLDER.name}`.toLowerCase())), []);
});

test('Windows: a runtime folder in the project is refused in any letter case, and network places are refused', async () => {
  const inside = await windowsSetup('c:\\WORK\\sample');
  assert.deepEqual(await inside.copies.copy(inside.store), { ok: false, reason: 'runtime-folder-in-root' });
  const network = await windowsSetup('\\\\server\\share');
  assert.deepEqual(await network.copies.copy(network.store), { ok: false, reason: 'runtime-folder-unusable' });
});

test('Windows: a source or copy held for a moment by another program is tried again', async () => {
  const { w, copies, store } = await windowsSetup();
  w.faults.push({ op: 'open', match: new RegExp(TABLE), code: 'EBUSY', times: 1 }, { op: 'read', match: /manifest$/, code: 'EPERM', times: 1 }, { op: 'unlink', match: /metadata\.json$/, code: 'EPERM', times: 2 });
  assert.deepEqual(await (await copied(copies, store)).release(), { removed: true, diagnostic: null });
  assert.deepEqual(w.names(WIN_RUNS), []);
  w.faults.push({ op: 'open', match: new RegExp(TABLE), code: 'EACCES', times: 99 });
  assert.deepEqual(await copies.copy(store), { ok: false, reason: 'store-unreadable' });
  assert.deepEqual(w.names(WIN_RUNS), []);
});
