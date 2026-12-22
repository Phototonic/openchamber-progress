import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { spawnSync } from 'node:child_process';
import fs, {
  cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { mock } from 'node:test';
import { syncBuiltinESMExports } from 'node:module';
import {
  COMMANDS, createCommandRunner, mapApplyReply, relativeBelowOpenSpec, taskCountsOf,
  type ChildLike, type CommandRunner, type RunnerEvent, type RunnerLimits, type SpawnFunction, type SpawnOptions,
} from '../../service/openspec-cli.ts';
import { formatOpenSpecDiagnostic } from '../../service/openspec-diagnostics.ts';
import { createConfinedReader } from '../../service/openspec-root.ts';
import { createRunFolders, nodeRunFs, type ServiceRunFolders } from '../../service/openspec-runfolder.ts';
import {
  OPENSPEC_LIMITS, TESTED_RELEASES, TEXT_CAPS, type CommandApply, type CommandListRow, type CommandResolver, type CommandResult, type CommandStatus,
  type ConfinedReader, type ConfinedRoot, type ReadScope, type ResolvedCommand, type RouteReason, type ServiceOnlyStore,
} from '../../shared/openspec.ts';
import {
  PINS_DIR, STORES_DIR, STORE_ID, STANDIN_WORKDIR_FILE, copyRoot, installStandin, isAlive, killIfAlive, readRecords, rootPinSets,
  snapshotTree, canMakeUnreadable, testedReleases, type RootCopy, type StandinInstall, type StandinVariant,
} from './openspec-fixture.ts';

// Rules of the command runner and mapping. Real child processes are the recording stand-in (the Node-script form
// of the command) started through the real resolver and the real run folders; reply-shaped rules and the Windows
// guards use a fake spawn function, which sees exactly what would be started. Every service gets a temporary
// state base, so nothing here touches the real state folder.

const posix = process.platform !== 'win32';
const skipWindows = posix ? false : 'the case needs a POSIX file system';
const scratch = mkdtempSync(path.join(realpathSync(tmpdir()), 'openspec-cli-'));
after(() => rmSync(scratch, { recursive: true, force: true }));
let counter = 0;
const unique = (prefix: string): string => path.join(scratch, `${prefix}-${++counter}`);
const sleep = (ms: number): Promise<void> => new Promise(resolve => setTimeout(resolve, ms));

async function until(check: () => boolean, ms = 8000): Promise<boolean> {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (check()) return true; await sleep(25); }
  return check();
}

// ---------------------------------------------------------------------------------------------
// Fakes
// ---------------------------------------------------------------------------------------------

class FakeStream extends EventEmitter {
  destroyed = false;
  destroy(): this { this.destroyed = true; return this; }
}
/** A child process that says and does only what the test tells it. */
class FakeChild extends EventEmitter {
  stdout = new FakeStream();
  killed: (NodeJS.Signals | undefined)[] = [];
  exited = false;
  pid: number | undefined;
  constructor(pid: number | undefined = 4242) { super(); this.pid = pid; }
  kill(signal?: NodeJS.Signals): boolean { this.killed.push(signal); return true; }
  /** The whole reply, then a normal exit. */
  reply(text: string, code = 0, delayMs = 0): void {
    setTimeout(() => { this.stdout.emit('data', Buffer.from(text)); this.stdout.emit('end'); this.finish(code); }, delayMs);
  }
  finish(code = 0): void { this.exited = true; this.emit('exit', code, null); this.emit('close'); }
  /** The leader exits but a member still holds the output pipe. */
  exitOnly(code = 0): void { this.exited = true; this.emit('exit', code, null); }
}
const asChild = (child: FakeChild): ChildLike => child as unknown as ChildLike;

interface Call { program: string; args: string[]; options: SpawnOptions; cwdEntries: string[]; linkTarget: string | null }

function noteCall(calls: Call[], program: string, args: readonly string[], options: SpawnOptions): void {
  let cwdEntries: string[] = [], linkTarget: string | null = null;
  try { cwdEntries = readdirSync(options.cwd).sort(); linkTarget = readlinkSync(path.join(options.cwd, 'openspec')); } catch { /* not a real folder */ }
  calls.push({ program, args: [...args], options, cwdEntries, linkTarget });
}

/**
 * A spawn function that runs the real stand-in to completion at once and then plays its reply back through a fake
 * child, optionally altered (`mutate`) or held back (`delayMs`) so that hostile and slow replies need no other process.
 */
function delegating(calls: Call[], mutate?: (args: string[], reply: any, options: SpawnOptions) => any, delayMs = 0, track?: { active: number; peak: number }): SpawnFunction {
  return (program, args, options) => {
    noteCall(calls, program, args, options);
    const result = spawnSync(program, [...args], { cwd: options.cwd, env: options.env, input: '', encoding: 'utf8', shell: false, stdio: ['pipe', 'pipe', 'ignore'] });
    let text = result.stdout;
    if (mutate) { try { text = JSON.stringify(mutate(args.slice(1), JSON.parse(text), options)); } catch { /* not JSON: keep */ } }
    const child = new FakeChild(10_000 + calls.length);
    if (track) { track.active++; track.peak = Math.max(track.peak, track.active); child.once('close', () => { track.active--; }); }
    child.reply(text, result.status ?? 1, delayMs);
    return asChild(child);
  };
}

// ---------------------------------------------------------------------------------------------
// The real-process harness
// ---------------------------------------------------------------------------------------------

interface HarnessOptions {
  release?: string; variant?: StandinVariant; reportedVersion?: string; packageVersion?: string;
  limits?: Partial<RunnerLimits>; spawn?: (calls: Call[]) => SpawnFunction; childStdio?: 'inherit' | 'ignore';
  overflowBytes?: number; errorExit?: number; stateAlias?: boolean; extraPath?: (dir: string) => string[];
  runFolders?: (real: ServiceRunFolders) => ServiceRunFolders; observe?: (event: RunnerEvent) => void; envExtra?: Record<string, string>;
}
interface Harness {
  dir: string; install: StandinInstall; record: string; state: string; runsDir: string; runner: CommandRunner; calls: Call[]; events: RunnerEvent[];
  env: Record<string, string>; reader: ConfinedReader; release: string;
  addRoot(set: string, conditions?: Parameters<typeof copyRoot>[2]): Promise<{ copy: RootCopy; root: ConfinedRoot }>;
  openRoot(copy: RootCopy): Promise<ConfinedRoot>;
  register(root: string, set: string): void;
  registerStore(id: string, root: string): void;
  setVariant(variant: StandinVariant): void;
  scope(root: ConfinedRoot, store?: string | null, signal?: AbortSignal): ReadScope;
}

function harness(options: HarnessOptions = {}): Harness {
  const dir = unique('h');
  const release = options.release ?? testedReleases()[0]!;
  const record = path.join(dir, 'record.jsonl');
  mkdirSync(dir, { recursive: true });
  const install = installStandin({ prefix: path.join(dir, 'prefix'), record, release, variant: options.variant, reportedVersion: options.reportedVersion, packageVersion: options.packageVersion, childStdio: options.childStdio, overflowBytes: options.overflowBytes, errorExit: options.errorExit });
  const state = path.join(dir, 'state');
  mkdirSync(state, { mode: 0o700 });
  let stateSpelling = state;
  if (options.stateAlias) { stateSpelling = path.join(dir, 'state-alias'); symlinkSync(state, stateSpelling); }
  const home = path.join(dir, 'home');
  for (const sub of ['home', 'config', 'data']) mkdirSync(path.join(dir, sub));
  const env: Record<string, string> = {
    PATH: [install.searchDir, path.dirname(process.execPath), 'relative-bin', ...(options.extraPath?.(dir) ?? [])].join(':'),
    HOME: home, XDG_CONFIG_HOME: path.join(dir, 'config'), XDG_DATA_HOME: path.join(dir, 'data'), XDG_STATE_HOME: stateSpelling, LANG: 'C.UTF-8', TMPDIR: path.join(dir, 'tmp'),
    NODE_OPTIONS: '--no-warnings', SECRET_TOKEN: 'not-for-children', OPENSPEC_TELEMETRY: '1', LD_LIBRARY_PATH: '/nonexistent-libs',
    ...options.envExtra,
  };
  const reader = createConfinedReader();
  const realFolders = createRunFolders({ environment: { platform: 'posix', xdgStateHome: stateSpelling, home, protectedFolders: [] } });
  const calls: Call[] = [];
  const events: RunnerEvent[] = [];
  const runner = createCommandRunner({
    runFolders: options.runFolders ? options.runFolders(realFolders) : realFolders, env, reader, limits: options.limits,
    spawn: options.spawn ? options.spawn(calls) : undefined, observe: event => { events.push(event); options.observe?.(event); },
  });
  const config = (): any => JSON.parse(readFileSync(install.configPath, 'utf8'));
  const write = (value: unknown): void => writeFileSync(install.configPath, `${JSON.stringify(value)}\n`);
  const self: Harness = {
    dir, install, record, state, runsDir: path.join(state, 'agent-progress-runtime', 'runs'), runner, calls, events, env, reader, release,
    register(root, set) { const c = config(); c.roots[root] = set; write(c); },
    registerStore(id, root) { const c = config(); c.stores[id] = { root }; write(c); },
    setVariant(variant) { const c = config(); c.variant = variant; write(c); },
    async openRoot(copy) {
      const opened = await reader.open(copy.root);
      assert.equal(opened.state, 'ready');
      return (opened as { root: ConfinedRoot }).root;
    },
    async addRoot(set, conditions) {
      const known = rootPinSets().find(candidate => candidate.name === set);
      const copy = copyRoot(known?.root ?? set, path.join(dir, 'roots'), conditions ?? known?.conditions ?? [], set);
      self.register(copy.realRoot, set);
      return { copy, root: await self.openRoot(copy) };
    },
    scope: (root, store = null, signal) => ({ root, store, signal: signal ?? new AbortController().signal }),
  };
  return self;
}

function storeRoot(h: Harness): { copy: RootCopy; real: string } {
  const copy = copyRoot(path.join(STORES_DIR, STORE_ID), path.join(h.dir, 'stores'));
  h.registerStore(STORE_ID, copy.realRoot);
  return { copy, real: copy.realRoot };
}

function ok<T>(result: CommandResult<T>): T {
  assert.equal(result.ok, true, JSON.stringify(result));
  return (result as { ok: true; value: T }).value;
}
const failedWith = (result: CommandResult<unknown>, reason: string): void => assert.deepEqual(result, { ok: false, outcome: 'failed', reason });
const unsupportedWith = (result: unknown, reason: RouteReason): void => {
  const r = result as { ok: boolean; outcome?: string; reason?: string };
  assert.equal(r.ok, false); assert.equal(r.outcome, 'unsupported'); assert.equal(r.reason, reason);
};

// ---------------------------------------------------------------------------------------------
// Oracle: what each pinned reply must map to (written from the pins, not from the module)
// ---------------------------------------------------------------------------------------------

const readPin = (release: string, set: string, file: string): { exitCode: number; stdout: any } => JSON.parse(readFileSync(path.join(PINS_DIR, release, set, file), 'utf8'));
const underChange = (reported: string, name: string): string => {
  const marker = `/workspace/sample/openspec/changes/${name}/`;
  assert.ok(reported.startsWith(marker), reported);
  return reported.slice(marker.length);
};
const byName = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

function expectedList(stdout: any): CommandListRow[] {
  return stdout.changes.map((c: any) => ({ name: c.name, tasks: { checked: c.completedTasks, total: c.totalTasks } })).sort((a: CommandListRow, b: CommandListRow) => byName(a.name, b.name));
}
function expectedStatus(entry: any): CommandStatus {
  return {
    name: entry.changeName, schema: entry.schemaName ?? null, applyRequires: entry.applyRequires,
    artifacts: entry.artifacts.map((a: any) => ({
      id: a.id, requires: a.requires, status: a.status, missing: a.missingDeps ?? [], outputPattern: a.outputPath,
      files: (entry.artifactPaths?.[a.id]?.existingOutputPaths ?? []).map((p: string) => underChange(p, entry.changeName)).sort(byName),
    })),
  };
}
function expectedApply(stdout: any): CommandApply {
  const name = stdout.changeName as string;
  const tasks = stdout.tasks.map((t: any, index: number) => ({ number: Number(t.id) || index + 1, text: t.description, checked: t.done, file: underChange(t.sourcePath, name), line: t.line }));
  const unavailable = (stdout.unavailableTrackingFiles ?? []).map((u: any) => underChange(u.path, name)).sort(byName);
  const tracked = new Set<string>([...tasks.map((t: any) => t.file), ...unavailable]);
  for (const group of Object.values<string[]>(stdout.contextFiles ?? {})) {
    const files = group.map(p => underChange(p, name));
    if (files.some(f => tracked.has(f))) files.forEach(f => tracked.add(f));
  }
  return { name, taskTrackingConfigured: stdout.taskTrackingConfigured, state: stdout.state, progress: { total: stdout.progress.total, complete: stdout.progress.complete }, trackedFiles: [...tracked].sort(byName), unavailableFiles: unavailable, tasks };
}

/** Every invocation the route may make, as exact argument lists. */
function allowedArguments(names: string[], store: string | null): string[][] {
  const tail = store === null ? [] : ['--store', store];
  return [
    ['version', '--json'], ['store', 'list', '--json'],
    ['list', '--json', ...tail], ['list', '--archived', '--json', ...tail], ['status', '--all', '--json', ...tail],
    ...names.flatMap(name => [['status', '--change', name, '--json', ...tail], ['instructions', 'apply', '--change', name, '--json', ...tail]]),
  ];
}
const argsAllowed = (args: string[], names: string[]): boolean => allowedArguments(names, null).concat(allowedArguments(names, STORE_ID)).some(allowed => JSON.stringify(allowed) === JSON.stringify(args));

const ALLOWED_ENV = new Set(['PATH', 'HOME', 'XDG_CONFIG_HOME', 'XDG_DATA_HOME', 'LANG', 'TMPDIR', 'OPENSPEC_TELEMETRY', 'DO_NOT_TRACK', 'OPENSPEC_NO_UPDATE_CHECK', 'OPENSPEC_NO_COMPLETIONS', 'NO_COLOR']);

// ---------------------------------------------------------------------------------------------
// Corpus: both tested releases, every root, both spellings of reported files
// ---------------------------------------------------------------------------------------------

for (const release of testedReleases()) {
  for (const variant of release === testedReleases()[0] ? ['normal', 'link-form'] as const : ['normal'] as const) {
    test(`corpus ${release} (${variant}): every pinned reply maps to what the pins say, with fixed arguments, environment and folders`, { skip: skipWindows }, async () => {
      const h = harness({ release, variant, spawn: list => delegating(list) });
      const everyCall = h.calls;
      const names = new Set<string>();
      let readings = 0;
      for (const set of rootPinSets()) {
        if (set.conditions.some(c => c.kind === 'unreadable') && !canMakeUnreadable()) continue;
        const { copy, root } = await h.addRoot(set.name);
        const before = snapshotTree(copy.root);
        const scope = h.scope(root);
        const version = ok(await h.runner.probe(root));
        assert.equal(version.version, release);

        const list = readPin(release, set.name, 'list.json');
        assert.deepEqual(ok(await h.runner.list(scope, false)), expectedList(list.stdout));
        assert.deepEqual(ok(await h.runner.list(scope, true)), expectedList(readPin(release, set.name, 'list-archived.json').stdout));
        const all = readPin(release, set.name, 'status-all.json').stdout;
        assert.deepEqual(ok(await h.runner.statusAll(scope)), all.changes.map(expectedStatus).sort((a: CommandStatus, b: CommandStatus) => byName(a.name, b.name)));
        for (const row of list.stdout.changes as { name: string }[]) {
          names.add(row.name);
          if (!/^[a-z0-9][a-z0-9._-]{0,63}$/.test(row.name)) continue;
          assert.deepEqual(ok(await h.runner.status(scope, row.name)), expectedStatus(readPin(release, set.name, `status-change-${row.name}.json`).stdout), `${set.name} status ${row.name}`);
          assert.deepEqual(ok(await h.runner.apply(scope, row.name)), expectedApply(readPin(release, set.name, `instructions-apply-change-${row.name}.json`).stdout), `${set.name} apply ${row.name}`);
          readings++;
        }
        // Reading never writes: bytes, names and times of the root are unchanged.
        assert.deepEqual([...snapshotTree(copy.root)], [...before]);
      }
      assert.ok(readings >= 10, `read ${readings} changes`);
      await h.runner.drain();

      // Recorded invocations equal the allowlist; every environment equals the allowed set; every working directory is a
      // run folder that held only the link (to the root's own openspec folder) or nothing; the arguments are fixed and in order.
      const records = readRecords(h.record);
      assert.ok(records.length > 40);
      assert.equal(records.length, everyCall.length, 'every started process is accounted for');
      for (const record of records) {
        assert.ok(argsAllowed(record.argv, [...names]), `unexpected invocation ${JSON.stringify(record.argv)}`);
        assert.deepEqual(Object.keys(record.env).sort(), Object.keys(record.env).filter(k => ALLOWED_ENV.has(k)).sort(), `environment ${Object.keys(record.env)}`);
        assert.equal(record.env.OPENSPEC_TELEMETRY, '0');
        assert.equal(record.env.SECRET_TOKEN, undefined);
        assert.equal(record.env.NODE_OPTIONS, undefined);
        assert.equal(record.env.LD_LIBRARY_PATH, undefined);
        assert.ok(record.cwd.startsWith(path.join(realpathSync(h.state), 'agent-progress-runtime', 'runs') + path.sep), record.cwd);
        assert.match(path.basename(record.cwd), /^[0-9a-f]{32}$/);
        assert.equal(record.workdirFileLoaded, undefined);
      }
      assert.equal(readdirSync(h.runsDir).length, 0, 'every run folder was removed');
    });
  }
}

test('recorded working directories hold only the link or nothing, and never a worktree or a store', { skip: skipWindows }, async () => {
  const h = harness({ spawn: calls => delegating(calls) });
  const { copy, root } = await h.addRoot('basic');
  const store = storeRoot(h);
  const scope = h.scope(root);
  ok(await h.runner.probe(root));
  const stores = ok(await h.runner.stores(root));
  assert.deepEqual(stores.map(s => s.id), [STORE_ID]);
  ok(await h.runner.list(scope, false));
  ok(await h.runner.statusAll(scope));
  ok(await h.runner.status(scope, 'add-export'));
  ok(await h.runner.apply(scope, 'add-export'));
  const storeRead = stores[0]!.root;
  assert.equal(storeRead.state, 'ready');
  const storeScope = h.scope((storeRead as { root: ConfinedRoot }).root, STORE_ID);
  ok(await h.runner.list(storeScope, false));
  ok(await h.runner.statusAll(storeScope));
  ok(await h.runner.status(storeScope, 'add-export'));
  ok(await h.runner.apply(storeScope, 'add-export'));
  await h.runner.drain();
  const withLink = (args: string[]): boolean => !args.includes('--store') && !['version', 'store'].includes(args[1]!);
  assert.equal(h.calls.length, 10);
  for (const call of h.calls) {
    assert.deepEqual(call.cwdEntries, withLink(call.args) ? ['openspec'] : [], `working directory of ${call.args.join(' ')}`);
    if (withLink(call.args)) assert.equal(call.linkTarget, path.join(copy.realRoot, 'openspec'));
    for (const forbidden of [copy.realRoot, store.real]) assert.ok(!(call.options.cwd + path.sep).startsWith(forbidden + path.sep), call.options.cwd);
  }
  // Reads that need no root (the version report, the store list, every store read) got an empty folder of their own.
  assert.equal(h.calls.filter(call => call.cwdEntries.length === 0).length, 6);
});

test('the program and arguments are exactly the resolved ones followed by the fixed list, started without a shell', { skip: skipWindows }, async () => {
  const h = harness({ spawn: calls => delegating(calls) });
  const { root } = await h.addRoot('basic');
  ok(await h.runner.list(h.scope(root), false));
  await h.runner.drain();
  assert.equal(h.calls.length, 2);
  for (const call of h.calls) {
    assert.equal(call.program, realpathSync(process.execPath));
    assert.equal(call.args[0], realpathSync(h.install.scriptPath));
    assert.equal(call.options.shell, false);
    assert.equal(call.options.detached, true);
    assert.equal(call.options.windowsHide, true);
    assert.deepEqual(call.options.stdio, ['ignore', 'pipe', 'ignore']);
    assert.equal('windowsVerbatimArguments' in call.options, false);
  }
  assert.deepEqual(h.calls.map(call => call.args.slice(1)), [COMMANDS.version(), COMMANDS.list(false, null)]);
  assert.deepEqual(COMMANDS.list(true, 'shared-specs'), ['list', '--archived', '--json', '--store', 'shared-specs']);
  assert.deepEqual(COMMANDS.status('add-export', 'shared-specs'), ['status', '--change', 'add-export', '--json', '--store', 'shared-specs']);
  assert.deepEqual(COMMANDS.apply('add-export', null), ['instructions', 'apply', '--change', 'add-export', '--json']);
});

test('the child environment equals the allowlist: planted variables and a worktree search-path entry never reach it', { skip: skipWindows }, async () => {
  let rootDir = '';
  const h = harness({ extraPath: () => [path.join(rootDir, 'node_modules', '.bin')], spawn: calls => delegating(calls) });
  // The root is created first, so its dependency folder can be named on the search path (a real folder inside the root).
  const copy = copyRoot('basic', path.join(h.dir, 'roots'));
  rootDir = copy.realRoot;
  mkdirSync(path.join(rootDir, 'node_modules', '.bin'), { recursive: true });
  h.register(copy.realRoot, 'basic');
  const runner = createCommandRunner({ runFolders: createRunFolders({ environment: { platform: 'posix', xdgStateHome: h.env.XDG_STATE_HOME, protectedFolders: [] } }), env: { ...h.env, PATH: `${h.env.PATH}:${path.join(rootDir, 'node_modules', '.bin')}:${path.join(rootDir, '..', path.basename(rootDir))}` }, reader: h.reader, spawn: delegating(h.calls) });
  ok(await runner.list(h.scope(await h.openRoot(copy)), false));
  await runner.drain();
  assert.equal(h.calls.length, 2);
  for (const call of h.calls) {
    assert.deepEqual(Object.keys(call.options.env).sort(), ['DO_NOT_TRACK', 'HOME', 'LANG', 'NO_COLOR', 'OPENSPEC_NO_COMPLETIONS', 'OPENSPEC_NO_UPDATE_CHECK', 'OPENSPEC_TELEMETRY', 'PATH', 'TMPDIR', 'XDG_CONFIG_HOME', 'XDG_DATA_HOME']);
    assert.equal(call.options.env.OPENSPEC_TELEMETRY, '0');
    assert.equal(call.options.env.HOME, h.env.HOME);
    // Only absolute, local entries outside the root survive: the relative entry and the root's own folders are gone.
    assert.deepEqual(call.options.env.PATH.split(':'), [h.install.searchDir, path.dirname(process.execPath)]);
  }
});

test('the variant that loads a file from its working directory never finds the worktree\'s', { skip: skipWindows }, async () => {
  const h = harness({ variant: 'loads-workdir-file' });
  const { copy, root } = await h.addRoot('workdir-file');
  assert.ok(existsSync(path.join(copy.root, STANDIN_WORKDIR_FILE)), 'the worktree holds the marker file');
  const scope = h.scope(root);
  ok(await h.runner.probe(root));
  ok(await h.runner.list(scope, false));
  ok(await h.runner.apply(scope, 'add-export'));
  await h.runner.drain();
  const records = readRecords(h.record);
  assert.ok(records.length >= 3);
  for (const record of records) assert.equal(record.workdirFileLoaded, null, `${record.argv.join(' ')} ran in ${record.cwd}`);
  // Control: started in the worktree itself, the same stand-in does find it, so the file is live.
  fs.writeFileSync(h.record, '');
  const control = spawnSync(process.execPath, [h.install.scriptPath, 'list', '--json'], { cwd: copy.root, env: { PATH: h.env.PATH! }, input: '', stdio: ['pipe', 'pipe', 'ignore'] });
  assert.equal(control.status, 0);
  assert.notEqual(readRecords(h.record)[0]!.workdirFileLoaded, null);
});

// ---------------------------------------------------------------------------------------------
// Stopping, bounds and output
// ---------------------------------------------------------------------------------------------

test('a command that hangs is stopped at its deadline, the request ends on its own timer and the folder goes after the exit', { skip: skipWindows }, async () => {
  const h = harness({ limits: { deadlineMs: 700, graceMs: 200 } });
  const { root } = await h.addRoot('basic');
  ok(await h.runner.probe(root));
  h.setVariant('hang');
  const started = Date.now();
  failedWith(await h.runner.list(h.scope(root), false), 'command-timed-out');
  const elapsed = Date.now() - started;
  assert.ok(elapsed < 3000, `settled after ${elapsed} ms`);
  await h.runner.drain();
  const hung = readRecords(h.record).at(-1)!;
  assert.deepEqual(hung.argv, ['list', '--json']);
  assert.equal(isAlive(hung.pid), false, 'the command process is gone');
  assert.equal(readdirSync(h.runsDir).length, 0);
  assert.deepEqual(h.events.filter(e => e.kind === 'stop').map(e => (e as { how: string }).how), ['group']);
});

test('a command that started a child is stopped with it, whether or not the child holds the output pipe', { skip: skipWindows }, async () => {
  for (const childStdio of ['ignore', 'inherit'] as const) {
    const h = harness({ limits: { deadlineMs: 700, graceMs: 200 }, childStdio });
    const { root } = await h.addRoot('basic');
    ok(await h.runner.probe(root));
    h.setVariant('child');
    const started = Date.now();
    failedWith(await h.runner.list(h.scope(root), false), 'command-timed-out');
    assert.ok(Date.now() - started < 3000);
    await h.runner.drain();
    const records = readRecords(h.record).filter(r => r.argv[0] === 'list');
    const parent = records[0]!, child = records.find(r => r.childPid !== undefined)!;
    assert.ok(child.childPid, 'the stand-in forked a child');
    assert.equal(isAlive(parent.pid), false, `parent (${childStdio})`);
    assert.equal(await until(() => !isAlive(child.childPid!)), true, `child (${childStdio}) is gone`);
    killIfAlive(child.childPid);
  }
});

test('the request ends on its own timer: an aborted scope stops the command and says timed out, a spent one starts nothing', { skip: skipWindows }, async () => {
  const h = harness({ limits: { deadlineMs: 20_000, graceMs: 200 } });
  const { root } = await h.addRoot('basic');
  ok(await h.runner.probe(root));
  h.setVariant('hang');
  const controller = new AbortController();
  setTimeout(() => controller.abort(), 300);
  const started = Date.now();
  failedWith(await h.runner.list(h.scope(root, null, controller.signal), false), 'command-timed-out');
  assert.ok(Date.now() - started < 4000);
  await h.runner.drain();
  assert.equal(readdirSync(h.runsDir).length, 0);
  const before = readRecords(h.record).length;
  failedWith(await h.runner.list(h.scope(root, null, controller.signal), false), 'request-timed-out');
  assert.equal(readRecords(h.record).length, before);
});

test('the store list ends on the request\'s timer too: the command is stopped, its slot and run folder are freed', { skip: skipWindows }, async () => {
  const h = harness({ limits: { deadlineMs: 20_000, graceMs: 200, concurrent: 1 } });
  const { root } = await h.addRoot('basic');
  ok(await h.runner.probe(root));
  h.setVariant('hang');
  const controller = new AbortController();
  setTimeout(() => controller.abort(), 300);
  const started = Date.now();
  failedWith(await h.runner.stores(root, controller.signal), 'command-timed-out');
  assert.ok(Date.now() - started < 4000, 'it did not wait for the command deadline');
  await h.runner.drain();
  assert.equal(readdirSync(h.runsDir).length, 0);
  // The slot is free again, and a spent signal starts nothing.
  h.setVariant('normal');
  ok(await h.runner.stores(root, new AbortController().signal));
  const before = readRecords(h.record).length;
  failedWith(await h.runner.stores(root, controller.signal), 'request-timed-out');
  assert.equal(readRecords(h.record).length, before);
});

test('oversized output is a fixed failure, never a partial parse, and the command is stopped', { skip: skipWindows }, async () => {
  const h = harness({ limits: { outputBytes: 256 * 1024, graceMs: 200 }, overflowBytes: 8 * 1024 * 1024 });
  const { root } = await h.addRoot('basic');
  ok(await h.runner.probe(root));
  h.setVariant('overflow');
  failedWith(await h.runner.list(h.scope(root), false), 'output-too-large');
  await h.runner.drain();
  assert.equal(readdirSync(h.runsDir).length, 0);
  assert.equal(isAlive(readRecords(h.record).at(-1)!.pid), false);
  assert.deepEqual(h.events.filter(e => e.kind === 'stop').map(e => (e as { cause: string }).cause), ['output']);
});

test('half a reply and then silence is a timeout, not a parse of what arrived', { skip: skipWindows }, async () => {
  const h = harness({ limits: { deadlineMs: 700, graceMs: 200 } });
  const { root } = await h.addRoot('basic');
  ok(await h.runner.probe(root));
  h.setVariant('partial-then-hang');
  failedWith(await h.runner.list(h.scope(root), false), 'command-timed-out');
  await h.runner.drain();
});

test('error output is discarded: a flood on the error stream does not disturb the reply', { skip: skipWindows }, async () => {
  const h = harness({ variant: 'stderr-flood' });
  const { root } = await h.addRoot('basic');
  assert.equal(ok(await h.runner.list(h.scope(root), false)).length, 3);
  await h.runner.drain();
});

test('an error reported inside a JSON reply is a failure, whatever the exit code', { skip: skipWindows }, async () => {
  for (const errorExit of [1, 0]) {
    const h = harness({ variant: 'error-json', errorExit });
    const { root } = await h.addRoot('basic');
    // The version report itself carries the error here: the command route is never reached.
    failedWith(await h.runner.probe(root), 'command-failed');
    failedWith(await h.runner.list(h.scope(root), false), 'command-failed');
    await h.runner.drain();
  }
  const h = harness({ variant: 'fail' });
  const { root } = await h.addRoot('basic');
  failedWith(await h.runner.list(h.scope(root), false), 'command-failed');
  await h.runner.drain();
});

test('an error entry inside an otherwise normal reply is a failure; a status that is only text on a row is not', { skip: skipWindows }, async () => {
  const h = harness({ spawn: calls => delegating(calls, (args, reply) => {
    if (args[0] === 'list' && !args.includes('--archived')) return { ...reply, status: [{ severity: 'error', code: 'x', message: 'boom' }] };
    if (args[0] === 'list') return { ...reply, status: [{ severity: 'warning', code: 'x', message: 'careful' }] };
    return reply;
  }) });
  const { root } = await h.addRoot('basic');
  failedWith(await h.runner.list(h.scope(root), false), 'command-failed');
  assert.ok(ok(await h.runner.list(h.scope(root), true)).length > 0);
  // `status` is a string on every row of an unfiltered list: not an error entry.
  assert.ok(ok(await h.runner.statusAll(h.scope(root))).length > 0);
  await h.runner.drain();
});

test('lists and statuses are by name whatever order the command gives them', { skip: skipWindows }, async () => {
  const { h, scope } = await hostile((args, reply) => ({ ...reply, changes: [...reply.changes].reverse() }));
  assert.deepEqual(ok(await h.runner.list(scope, false)).map(row => row.name), ['add-export', 'outline-only', 'trim-notes']);
  assert.deepEqual(ok(await h.runner.statusAll(scope)).map(status => status.name), ['add-export', 'outline-only', 'trim-notes']);
});

test('five roots at once: all are read and no more than two commands ever run together', { skip: skipWindows }, async () => {
  const track = { active: 0, peak: 0 };
  const h = harness({ spawn: calls => delegating(calls, undefined, 80, track) });
  const roots = [];
  for (const set of ['basic', 'custom-schema', 'no-tracking', 'skipped-specs', 'tasks-edge']) roots.push((await h.addRoot(set)).root);
  const results = await Promise.all(roots.map(async root => ok(await h.runner.list(h.scope(root), false)).length));
  assert.deepEqual(results, [3, 1, 1, 1, 1].map((n, i) => results[i]!));
  assert.ok(results.every(n => n >= 1));
  assert.equal(track.peak, 2);
  await h.runner.drain();
  assert.equal(readdirSync(h.runsDir).length, 0);

  // The same through real processes.
  const real = harness();
  const realRoots = [];
  for (const set of ['basic', 'custom-schema', 'no-tracking', 'skipped-specs', 'tasks-edge']) realRoots.push((await real.addRoot(set)).root);
  const counts = await Promise.all(realRoots.map(async root => ok(await real.runner.statusAll(real.scope(root))).length));
  assert.ok(counts.every(n => n >= 1));
  await real.runner.drain();
  assert.equal(new Set(readRecords(real.record).map(r => r.cwd)).size, readRecords(real.record).length, 'every command had a run folder of its own');
});

test('a request that waits for a slot ends on its own timer without starting anything', { skip: skipWindows }, async () => {
  const track = { active: 0, peak: 0 };
  const h = harness({ spawn: calls => delegating(calls, undefined, 600, track), limits: { concurrent: 1 } });
  const { root } = await h.addRoot('basic');
  const first = h.runner.probe(root);
  await sleep(50);
  const controller = new AbortController();
  setTimeout(() => controller.abort(), 100);
  const queued = Date.now();
  const waiter = await h.runner.list(h.scope(root, null, controller.signal), false);
  failedWith(waiter, 'request-timed-out');
  assert.ok(Date.now() - queued < 400, 'the waiter ended on its own timer, not when the slot became free');
  ok(await first);
  await h.runner.drain();
  assert.equal(h.calls.filter(call => call.args.includes('list')).length, 0);
});

// ---------------------------------------------------------------------------------------------
// Names, versions and forms
// ---------------------------------------------------------------------------------------------

test('a hostile change name or store id never becomes an argument', { skip: skipWindows }, async () => {
  const h = harness({ spawn: calls => delegating(calls) });
  const { root } = await h.addRoot('basic');
  const scope = h.scope(root);
  for (const name of ['-x', '--all', '../x', 'a/b', 'a\\b', 'Add-Export', '', ' x', 'x\n', 'x'.repeat(65), '\0']) {
    failedWith(await h.runner.status(scope, name), 'path-refused');
    failedWith(await h.runner.apply(scope, name), 'path-refused');
  }
  for (const store of ['-s', '../x', 'A', 'a b']) failedWith(await h.runner.list(h.scope(root, store), false), 'path-refused');
  assert.equal(h.calls.length, 0, 'nothing was started');
  assert.equal(existsSync(h.runsDir), false, 'nothing was created');
});

test('a status reply for another change than the one asked for is unusable', { skip: skipWindows }, async () => {
  const { h, scope } = await hostile((args, reply) => (args[0] === 'status' ? JSON.parse(JSON.stringify(reply).replaceAll('add-export', 'trim-notes')) : reply));
  failedWith(await h.runner.status(scope, 'add-export'), 'reply-unusable');
  const { h: h2, scope: scope2 } = await hostile((args, reply) => reply);
  assert.equal(ok(await h2.runner.status(scope2, 'add-export')).name, 'add-export');
});

test('only an exact tested release is used: other patches, minors, majors and non-versions fall back with the reason', { skip: skipWindows }, async () => {
  const cases: [string, RouteReason, string | undefined][] = [
    ['2.2.1', 'version-not-tested', '2.2.1'], ['2.3.1', 'version-not-tested', '2.3.1'], ['2.4.0', 'version-not-tested', '2.4.0'],
    ['2.1.0', 'version-not-tested', '2.1.0'], ['3.0.0', 'version-not-tested', '3.0.0'], ['1.9.9', 'version-not-tested', '1.9.9'],
    ['2.2.0-beta.1', 'version-not-plain', undefined], ['2.3.0+build.5', 'version-not-plain', undefined], ['2.2', 'version-not-plain', undefined],
    ['v2.2.0', 'version-not-plain', undefined], ['2.2.0 ', 'version-not-plain', undefined], ['banana', 'version-not-plain', undefined], ['02.2.0x', 'version-not-plain', undefined],
  ];
  assert.deepEqual([...TESTED_RELEASES], ['2.2.0', '2.3.0']);
  for (const [reported, reason, version] of cases) {
    const h = harness({ reportedVersion: reported });
    const { root } = await h.addRoot('basic');
    const probed = await h.runner.probe(root) as { ok: boolean; outcome?: string; reason?: string; version?: string };
    assert.deepEqual(probed, { ok: false, outcome: 'unsupported', reason, ...(version === undefined ? {} : { version }) }, reported);
    // Nothing but the version report ran: no read of the change list follows a refused version.
    assert.deepEqual(await h.runner.list(h.scope(root), false), probed);
    assert.deepEqual(await h.runner.statusAll(h.scope(root)), probed);
    await h.runner.drain();
    assert.deepEqual(readRecords(h.record).map(r => r.argv), [['version', '--json']], `${reported}: remembered, asked once`);
  }
});

test('a manifest version that differs from the reported one is unsupported, even when both are tested', { skip: skipWindows }, async () => {
  const h = harness({ packageVersion: '2.3.0', reportedVersion: '2.2.0' });
  const { root } = await h.addRoot('basic');
  assert.deepEqual(await h.runner.probe(root), { ok: false, outcome: 'unsupported', reason: 'version-mismatch' });
  assert.deepEqual(await h.runner.list(h.scope(root), false), { ok: false, outcome: 'unsupported', reason: 'version-mismatch' });
  const matching = harness({ packageVersion: '2.3.0', reportedVersion: '2.3.0', release: '2.3.0' });
  const { root: other } = await matching.addRoot('basic');
  assert.deepEqual(ok(await matching.runner.probe(other)), { version: '2.3.0' });
});

test('a shared version timeout is cached briefly and logged once, but a changed installation is checked immediately', { skip: skipWindows }, async t => {
  const now = performance.now.bind(performance);
  let elapsed = 0;
  t.mock.method(performance, 'now', () => now() + elapsed);
  const h = harness({ limits: { deadlineMs: 600, graceMs: 200 } });
  const { root } = await h.addRoot('basic');
  const { root: other } = await h.addRoot('no-tracking');
  h.setVariant('hang');
  const [first, joined] = await Promise.all([h.runner.probe(root), h.runner.probe(other)]);
  failedWith(first, 'command-timed-out');
  failedWith(joined, 'command-timed-out');
  await h.runner.drain();
  failedWith(await h.runner.probe(root), 'command-timed-out');
  assert.deepEqual(readRecords(h.record).map(r => r.argv[0]), ['version']);

  elapsed = 31_000;
  failedWith(await h.runner.probe(root), 'command-timed-out');
  await h.runner.drain();
  assert.deepEqual(readRecords(h.record).map(r => r.argv[0]), ['version', 'version']);
  assert.deepEqual(h.events.filter(e => e.kind === 'version-check-failed').map(formatOpenSpecDiagnostic),
    ['{"kind":"version-check-failed","reason":"command-timed-out"}']);

  h.setVariant('normal');
  const script = h.install.scriptPath;
  const content = readFileSync(script);
  rmSync(script); writeFileSync(script, content, { mode: 0o755 });
  assert.deepEqual(ok(await h.runner.probe(root)), { version: '2.2.0' });
  assert.deepEqual(ok(await h.runner.probe(root)), { version: '2.2.0' });
  ok(await h.runner.list(h.scope(root), false));
  await h.runner.drain();
  assert.deepEqual(readRecords(h.record).map(r => r.argv[0]), ['version', 'version', 'version', 'list']);
});

test('the common checkout of a linked worktree is excluded from the search', { skip: skipWindows }, async () => {
  const dir = unique('linked');
  const main = path.join(dir, 'main');
  mkdirSync(path.join(main, '.git', 'worktrees', 'wt'), { recursive: true });
  const record = path.join(dir, 'record.jsonl');
  const install = installStandin({ prefix: path.join(main, 'tools'), record });
  const wt = copyRoot('basic', path.join(dir, 'trees'), [], 'wt');
  const state = path.join(dir, 'state'); mkdirSync(state, { mode: 0o700 });
  const env = { PATH: `${install.searchDir}:${path.dirname(process.execPath)}`, HOME: dir };
  const runner = () => createCommandRunner({ runFolders: createRunFolders({ environment: { platform: 'posix', xdgStateHome: state, protectedFolders: [] } }), env });
  const open = async (): Promise<ConfinedRoot> => ((await createConfinedReader().open(wt.root)) as { root: ConfinedRoot }).root;
  // Control: an ordinary checkout that is not inside the install's folder.
  const control = await runner().probe(await open());
  assert.equal(control.ok, true);
  writeFileSync(path.join(wt.root, '.git'), `gitdir: ${path.join(main, '.git', 'worktrees', 'wt')}\n`);
  assert.deepEqual(await runner().probe(await open()), { ok: false, outcome: 'unsupported', reason: 'command-not-found' });
  // Only the text before `.git/worktrees` counts, and nothing in `.git` is opened.
  writeFileSync(path.join(wt.root, '.git'), `gitdir: ${path.join(dir, 'elsewhere', '.git', 'worktrees', 'wt')}\n`);
  assert.equal((await runner().probe(await open())).ok, true);
});

test('a runtime folder that cannot be used or a link that cannot be made falls back with the fixed reason', { skip: skipWindows }, async () => {
  const h = harness({ runFolders: real => ({ ...real, acquire: async () => ({ ok: false, reason: 'link-not-created' }) }), spawn: calls => delegating(calls) });
  const { root } = await h.addRoot('basic');
  unsupportedWith(await h.runner.probe(root), 'link-not-created');
  assert.equal(h.calls.length, 0);
  const inRoot = harness({ runFolders: real => ({ ...real, acquire: async () => ({ ok: false, reason: 'runtime-folder-in-root' }) }) });
  unsupportedWith(await inRoot.runner.list(inRoot.scope((await inRoot.addRoot('basic')).root), false), 'runtime-folder-in-root');
});

test('acquisition errors reach the observer only as fixed reasons and allowlisted codes', { skip: skipWindows }, async () => {
  let code = 'EACCES';
  const h: Harness = harness({ runFolders: real => {
    const actual = nodeRunFs();
    // Build the injected folder owner lazily, after the harness has made its state folder.
    let injected: ServiceRunFolders | undefined;
    return {
      ...real,
      clearLeftovers: async () => assert.fail('must not run a second pass'),
      acquire: target => (injected ??= createRunFolders({
        environment: { platform: 'posix', xdgStateHome: h.state, protectedFolders: [] },
        fs: { ...actual, async realpath(file) {
          if (file === h.state && code) throw Object.assign(new Error('private error text'), { code });
          return actual.realpath(file);
        } },
      })).acquire(target),
    };
  } });
  const { root } = await h.addRoot('basic');
  for (code of ['EACCES', 'EACCES', 'ELOOP', 'private-cause']) {
    assert.deepEqual(await h.runner.probe(root), { ok: false, outcome: 'unsupported', reason: 'runtime-folder-unusable' });
  }
  assert.deepEqual(h.events, [
    { kind: 'run-folder-clear', state: 'unexamined', cleared: 0, retained: {} },
    { kind: 'run-folder-acquire-refused', reason: 'runtime-folder-unusable', cause: 'EACCES' },
    { kind: 'run-folder-acquire-refused', reason: 'runtime-folder-unusable', cause: 'ELOOP' },
    { kind: 'run-folder-acquire-refused', reason: 'runtime-folder-unusable' },
  ]);
  assert.equal(readRecords(h.record).length, 0);
  code = '';
  ok(await h.runner.probe(root));
  code = 'private-cause';
  unsupportedWith(await h.runner.list(h.scope(root), false), 'runtime-folder-unusable');
  assert.deepEqual(h.events.at(-1), { kind: 'run-folder-acquire-refused', reason: 'runtime-folder-unusable' });
  assert.equal(h.events.filter(event => event.kind === 'run-folder-acquire-refused').length, 4, 'acquisition recovery resets refusal suppression');
});

test('the service log formatter projects only reviewed OpenSpec event fields', () => {
  const clear = {
    kind: 'run-folder-clear', state: 'capped', cleared: 1,
    retained: { 'entry-busy': 2, 'future-field': 3 }, futureField: 'private',
  } as const;
  const refusal = { kind: 'run-folder-acquire-refused', reason: 'runtime-folder-unusable', cause: 'EACCES', futureField: 'private' } as const;
  assert.deepEqual(JSON.parse(formatOpenSpecDiagnostic(clear)!), { kind: clear.kind, state: 'capped', cleared: 1, retained: { 'entry-busy': 2 } });
  assert.deepEqual(JSON.parse(formatOpenSpecDiagnostic(refusal)!), { kind: refusal.kind, reason: refusal.reason, cause: 'EACCES' });
  assert.equal(formatOpenSpecDiagnostic({ kind: 'failed', detail: 'exit', exitCode: 1, elapsedMs: 1, stdoutBytes: 0 }), null);
});

// ---------------------------------------------------------------------------------------------
// Conflict and release
// ---------------------------------------------------------------------------------------------

test('the root is identified again after every command, and a root that changed is a conflict', { skip: skipWindows }, async () => {
  const unchangedCalls: number[] = [];
  let verdict = true;
  const h = harness({
    runFolders: real => ({
      ...real,
      acquire: async target => {
        const acquired = await real.acquire(target);
        if (!acquired.ok) return acquired;
        let calls = 0;
        unchangedCalls.push(0);
        const index = unchangedCalls.length - 1;
        return { ok: true, run: { ...acquired.run, directory: acquired.run.directory, linkSpellings: acquired.run.linkSpellings, release: c => acquired.run.release(c), unchanged: async () => { unchangedCalls[index] = ++calls; return verdict ? acquired.run.unchanged() : false; } } };
      },
    }),
  });
  const { root } = await h.addRoot('basic');
  storeRoot(h);
  const scope = h.scope(root);
  ok(await h.runner.probe(root));
  const stores = ok(await h.runner.stores(root));
  ok(await h.runner.list(scope, false));
  ok(await h.runner.statusAll(scope));
  ok(await h.runner.status(scope, 'add-export'));
  ok(await h.runner.apply(scope, 'add-export'));
  const storeScope = h.scope((stores[0]!.root as { root: ConfinedRoot }).root, STORE_ID);
  ok(await h.runner.list(storeScope, false));
  assert.deepEqual(unchangedCalls, [1, 1, 1, 1, 1, 1, 1], 'one re-identification per command, version report and store list included');
  verdict = false;
  assert.deepEqual(await h.runner.list(scope, false), { ok: false, outcome: 'conflict' });
  assert.deepEqual(await h.runner.apply(scope, 'add-export'), { ok: false, outcome: 'conflict' });
  assert.deepEqual(await h.runner.stores(root), { ok: false, outcome: 'conflict' });
  await h.runner.drain();
  assert.equal(readdirSync(h.runsDir).length, 0, 'a conflict still removes its run folder');
});

test('a root whose openspec folder is replaced while the command runs is a conflict', { skip: skipWindows }, async () => {
  let swapped = false;
  const h = harness({
    spawn: calls => {
      const inner = delegating(calls);
      return (program, args, options) => {
        const child = inner(program, args, options);
        if (args.includes('list') && !swapped) {
          swapped = true;
          const folder = path.join(rootCopy!.realRoot, 'openspec');
          renameSync(folder, `${folder}-old`);
          mkdirSync(folder);
        }
        return child;
      };
    },
  });
  const { copy, root } = await h.addRoot('basic');
  var rootCopy: RootCopy | undefined = copy;
  ok(await h.runner.probe(root));
  assert.deepEqual(await h.runner.list(h.scope(root), false), { ok: false, outcome: 'conflict' });
  await h.runner.drain();
});

test('a run folder is released only after the exit is reported, and a slot is never freed early', async () => {
  const exits: FakeChild[] = [];
  const releases: boolean[] = [];
  const killed: [number, string][] = [];
  const platformFolders = fakeFolders(releases);
  const runner = createCommandRunner({
    runFolders: platformFolders, resolver: fakeResolver(), reader: fakeReader(), platform: 'posix', env: { PATH: '/usr/local/bin:/usr/bin' }, resolvePath: async file => file,
    limits: { deadlineMs: 60, graceMs: 40, slotBackstopMs: 200, concurrent: 1 },
    killGroup: (pid, signal) => { killed.push([pid, signal]); },
    spawn: (program, args) => {
      const child = new FakeChild(5000 + exits.length);
      exits.push(child);
      if (args.includes('version')) child.reply('{"version":"2.2.0"}');
      return asChild(child);
    },
  });
  const outcome = await runner.list({ root: fakeRoot('/work/proj'), store: null, signal: new AbortController().signal }, false);
  failedWith(outcome, 'command-timed-out');
  // The group is asked to end, then forced; the child never reports an exit, so the folder is not released.
  await sleep(150);
  assert.deepEqual(killed.map(k => k[1]), ['SIGTERM', 'SIGKILL']);
  assert.ok(killed.every(([pid]) => pid === 5001 && Number.isSafeInteger(pid) && pid > 0));
  assert.deepEqual(releases, [true], 'only the version report (which exited) was released');
  // The slot is held while the process may still run: a read of another root waits for it, and starts only after the backstop.
  const other = { root: fakeRoot('/work/other'), store: null, signal: new AbortController().signal };
  const waiter = runner.list(other, false);
  await sleep(60);
  assert.equal(exits.length, 2, 'the slot was not free: nothing started for the other root');
  await sleep(350);
  assert.equal(exits.length, 3, 'after the backstop the slot is free although the process is not');
  failedWith(await waiter, 'command-timed-out');
  assert.deepEqual(releases, [true], 'the folder of a process that never exited is never released');
  // A late exit is reported: now the folder goes.
  exits[1]!.finish(0);
  exits[2]!.finish(0);
  await runner.drain();
  assert.deepEqual(releases, [true, true, true]);
});

// ---------------------------------------------------------------------------------------------
// Mapping: reported roots and files
// ---------------------------------------------------------------------------------------------

/** Rewrites every string in a reply. */
function rewrite(value: any, fn: (text: string) => string): any {
  if (typeof value === 'string') return fn(value);
  if (Array.isArray(value)) return value.map(v => rewrite(v, fn));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, rewrite(v, fn)]));
  return value;
}

async function hostile(mutate: (args: string[], reply: any, ctx: { cwd: string; real: string; openspec: string; link: string }) => any, set = 'basic') {
  let copy: RootCopy | undefined;
  const h = harness({
    spawn: calls => delegating(calls, (args, reply, options) => {
      if (args[0] === 'version') return reply;
      return mutate(args, reply, { cwd: options.cwd, real: copy!.realRoot, openspec: path.join(copy!.realRoot, 'openspec'), link: path.join(options.cwd, 'openspec') });
    }),
  });
  const added = await h.addRoot(set);
  copy = added.copy;
  return { h, ...added, scope: h.scope(added.root) };
}

test('a reported root that is another folder makes the reply unusable and nothing it names is opened', { skip: skipWindows }, async () => {
  const other = unique('other');
  mkdirSync(path.join(other, 'openspec', 'changes'), { recursive: true });
  for (const reported of [other, '/', '/definitely/not/here', 'relative/root', '', '\\\\server\\share', '//server/share', '/tmp/../tmp', null]) {
    const { h, scope } = await hostile((args, reply, ctx) => rewrite({ ...reply, root: { path: reported === null ? 7 : reported, source: 'nearest' } }, t => t));
    for (const method of ['list', 'statusAll', 'status', 'apply'] as const) {
      const result = method === 'list' ? await h.runner.list(scope, false) : method === 'statusAll' ? await h.runner.statusAll(scope) : await h.runner[method](scope, 'add-export');
      failedWith(result, 'reply-unusable');
    }
    await h.runner.drain();
  }
  // The root the worktree really has (not the run folder) is not the run folder either.
  const { h, scope } = await hostile((args, reply, ctx) => ({ ...reply, root: { path: ctx.real, source: 'nearest' } }));
  failedWith(await h.runner.list(scope, false), 'reply-unusable');
  // A missing root is unusable too.
  const { h: h2, scope: scope2 } = await hostile((args, reply) => { const { root, ...rest } = reply; return rest; });
  failedWith(await h2.runner.statusAll(scope2), 'reply-unusable');
});

test('a store read must report the store\'s own validated root, never the run folder or the worktree', { skip: skipWindows }, async () => {
  let wrong: ((ctx: { cwd: string }) => string) | null = null;
  const h = harness({ spawn: calls => delegating(calls, (args, reply, options) => (wrong && args.includes('--store') ? { ...reply, root: { ...reply.root, path: wrong({ cwd: options.cwd }) } } : reply)) });
  const { root } = await h.addRoot('basic');
  const { real } = storeRoot(h);
  const stores = ok(await h.runner.stores(root));
  const storeScope = h.scope((stores[0]!.root as { root: ConfinedRoot }).root, STORE_ID);
  const read = ok(await h.runner.list(storeScope, false));
  assert.deepEqual(read.map(row => row.name), ['add-export', 'share-templates']);
  const status = ok(await h.runner.status(storeScope, 'add-export'));
  assert.equal(status.name, 'add-export');
  for (const bad of [(ctx: { cwd: string }) => ctx.cwd, () => path.dirname(real)]) {
    wrong = bad;
    failedWith(await h.runner.list(storeScope, false), 'reply-unusable');
    failedWith(await h.runner.apply(storeScope, 'add-export'), 'reply-unusable');
  }
  await h.runner.drain();
});

test('files reported under the link and under the real folder read alike', { skip: skipWindows }, async () => {
  const results: unknown[] = [];
  for (const variant of ['normal', 'link-form'] as const) {
    const h = harness({ variant });
    const { root } = await h.addRoot('custom-schema');
    const scope = h.scope(root);
    results.push([ok(await h.runner.statusAll(scope)), ok(await h.runner.status(scope, 'add-export')), ok(await h.runner.apply(scope, 'add-export'))]);
    await h.runner.drain();
  }
  assert.deepEqual(results[0], results[1]);
  // And in one reply, both spellings together (a mixed reply from a command that reports each field its own way).
  const { h, scope } = await hostile((args, reply, ctx) => rewrite(reply, (t: string) => t.replace(ctx.real + '/openspec/changes/add-export/tasks/01', ctx.link + '/changes/add-export/tasks/01')), 'custom-schema');
  const apply = ok(await h.runner.apply(scope, 'add-export'));
  assert.deepEqual(apply.trackedFiles, ['tasks/01-core.md', 'tasks/02-interface.md', 'tasks/03-docs.md']);
});

test('a tracked task file that holds no task is still a tracked file', { skip: skipWindows }, async () => {
  const { h, scope } = await hostile((args, reply) => (args[0] === 'instructions' ? { ...reply, tasks: reply.tasks.filter((task: any) => task.sourcePath.endsWith('01-core.md')) } : reply), 'custom-schema');
  const apply = ok(await h.runner.apply(scope, 'add-export'));
  assert.deepEqual(apply.tasks.map(task => task.file), ['tasks/01-core.md', 'tasks/01-core.md']);
  assert.deepEqual(apply.trackedFiles, ['tasks/01-core.md', 'tasks/02-interface.md', 'tasks/03-docs.md']);
  assert.deepEqual(apply.unavailableFiles, []);
  // A group of context files that holds none of the tasks is not tracked.
  const plain = await hostile((args, reply) => reply);
  assert.deepEqual(ok(await plain.h.runner.apply(plain.scope, 'add-export')).trackedFiles, ['tasks.md']);
});

test('a run folder reached through an aliased parent is accepted in both spellings', { skip: skipWindows }, async () => {
  const h = harness({ stateAlias: true, variant: 'link-form', spawn: calls => delegating(calls, (args, reply, options) => {
    // The command reports the run folder under the alias of the state folder, as a system with a folder alias would.
    const realState = realpathSync(path.dirname(path.dirname(path.dirname(options.cwd))));
    const alias = path.join(path.dirname(realState), 'state-alias');
    return rewrite(reply, (t: string) => (t.startsWith(options.cwd) ? alias + t.slice(realState.length) : t));
  }) });
  const { root } = await h.addRoot('basic');
  const scope = h.scope(root);
  assert.deepEqual(ok(await h.runner.list(scope, false)).length, 3);
  const all = ok(await h.runner.statusAll(scope));
  assert.deepEqual(all.map(status => status.name), ['add-export', 'outline-only', 'trim-notes']);
  assert.deepEqual(ok(await h.runner.apply(scope, 'add-export')).trackedFiles, ['tasks.md']);
  await h.runner.drain();
  assert.equal(readdirSync(h.runsDir).length, 0);
});

test('a task file outside its change, or a file outside both folders, makes the reply unusable; the mapping never opens a reported path', { skip: skipWindows }, async () => {
  const marker = `/definitely-not-a-folder-${process.pid}-${Date.now()}`;
  const seen: string[] = [];
  const spied: { restore(): void }[] = [];
  // Only what happens inside the runner's own calls is recorded, not the test's own set-up.
  let recording = false;
  const during = async <T>(work: () => Promise<T>): Promise<T> => { recording = true; try { return await work(); } finally { recording = false; } };
  const record = (name: string) => (args: unknown[]) => { if (recording && typeof args[0] === 'string') seen.push(`${name} ${args[0]}`); };
  const wrap = (target: any, key: string) => {
    const original = target[key];
    const spy = mock.method(target, key, function (this: unknown, ...args: unknown[]) { record(key)(args); return original.apply(this, args); });
    spied.push(spy.mock);
  };
  for (const key of ['open', 'readFile', 'lstat', 'stat', 'realpath', 'readdir', 'access', 'readlink', 'opendir']) wrap(fs.promises, key);
  for (const key of ['openSync', 'readFileSync', 'lstatSync', 'statSync', 'realpathSync', 'readdirSync', 'existsSync', 'accessSync']) wrap(fs, key);
  wrap(fs.realpath, 'native');
  syncBuiltinESMExports();
  try {
    const cases: [string, (ctx: { real: string; openspec: string; link: string }) => string][] = [
      ['another change', c => `${c.openspec}/changes/trim-notes/tasks.md`],
      ['the change folder itself', c => `${c.openspec}/changes/add-export`],
      ['a sibling folder that shares a prefix', c => `${c.openspec}-evil/changes/add-export/tasks.md`],
      ['outside both folders', () => `${marker}/changes/add-export/tasks.md`],
      ['the root but not openspec', c => `${c.real}/changes/add-export/tasks.md`],
      ['a climb below the real folder', c => `${c.openspec}/changes/add-export/../../../outside.md`],
      ['a climb below the link', c => `${c.link}/changes/../changes/add-export/tasks.md`],
      ['a climb out of the link', c => `${c.link}/../../${marker}/x.md`],
      ['a dot segment', c => `${c.openspec}/changes/add-export/./tasks.md`],
      ['an empty segment', c => `${c.openspec}/changes//add-export/tasks.md`],
      ['a backslash in a name', c => `${c.openspec}/changes/add-export\\tasks.md`],
      ['a file of the specs folder', c => `${c.openspec}/specs/export/spec.md`],
      ['text that is not a path', () => 'tasks.md'],
    ];
    for (const [label, spell] of cases) {
      const { h, scope } = await hostile((args, reply, ctx) => {
        if (args[0] !== 'instructions') return reply;
        return { ...reply, tasks: reply.tasks.map((task: any, index: number) => (index === 1 ? { ...task, sourcePath: spell(ctx) } : task)) };
      });
      failedWith(await during(() => h.runner.apply(scope, 'add-export')), 'reply-unusable');
      // The same hostile path as a listed output file and as an unreadable file.
      const { h: h2, scope: scope2 } = await hostile((args, reply, ctx) => {
        if (args[0] !== 'status') return reply;
        const copy = structuredClone(reply);
        copy.artifactPaths.tasks.existingOutputPaths = [spell(ctx)];
        return copy;
      });
      failedWith(await during(() => h2.runner.status(scope2, 'add-export')), 'reply-unusable');
      const { h: h3, scope: scope3 } = await hostile((args, reply, ctx) => (args[0] === 'instructions' ? { ...reply, unavailableTrackingFiles: [{ path: spell(ctx), reason: 'x' }] } : reply));
      failedWith(await during(() => h3.runner.apply(scope3, 'add-export')), 'reply-unusable');
      assert.ok(label.length > 0);
    }
    assert.ok(seen.length > 0, 'the spies are live: the run folders and the resolver do touch the file system');
    assert.equal(seen.filter(line => line.includes(marker)).length, 0, 'no reported path was opened, resolved or inspected');
    // A successful reading does not open the files it names either: only folders of the run and the install are looked at.
    seen.length = 0;
    const { h, scope } = await hostile((args, reply) => reply);
    await during(async () => { ok(await h.runner.apply(scope, 'add-export')); ok(await h.runner.statusAll(scope)); await h.runner.drain(); });
    const touched = seen.filter(line => /\/changes\/|\/tasks\.md|\/proposal\.md|\/spec\.md/.test(line));
    assert.deepEqual(touched, [], 'a file the reply names was touched');
  } finally {
    for (const spy of spied.reverse()) spy.restore();
    syncBuiltinESMExports();
  }
});

test('an apply reply with an unknown state, an unknown artifact status or a mistyped field is unusable', { skip: skipWindows }, async () => {
  const apply = (edit: (reply: any) => any) => hostile((args, reply) => (args[0] === 'instructions' ? edit(structuredClone(reply)) : reply));
  const bad: [string, (reply: any) => any][] = [
    ['unknown state', r => ({ ...r, state: 'sleeping' })], ['state missing', r => { delete r.state; return r; }], ['tracking not a boolean', r => ({ ...r, taskTrackingConfigured: 'yes' })],
    ['progress missing', r => { delete r.progress; return r; }], ['progress negative', r => ({ ...r, progress: { total: 1, complete: -1 } })], ['complete above total', r => ({ ...r, progress: { total: 1, complete: 2 } })],
    ['tasks not a list', r => ({ ...r, tasks: 'none' })], ['task without text', r => { delete r.tasks[0].description; return r; }], ['task done mistyped', r => { r.tasks[0].done = 1; return r; }],
    ['task line zero', r => { r.tasks[0].line = 0; return r; }], ['change name differs', r => ({ ...r, changeName: 'trim-notes' })], ['change folder differs', r => ({ ...r, changeDir: r.changeDir.replace('add-export', 'trim-notes') })],
  ];
  for (const [label, edit] of bad) {
    const { h, scope } = await apply(edit);
    failedWith(await h.runner.apply(scope, 'add-export'), 'reply-unusable');
    assert.ok(label);
  }
  const status = (edit: (reply: any) => any) => hostile((args, reply) => (args[0] === 'status' ? edit(structuredClone(reply)) : reply));
  const badStatus: [string, (reply: any) => any][] = [
    ['unknown artifact status', r => { r.artifacts[0].status = 'archived'; return r; }], ['artifact list missing', r => { delete r.artifacts; return r; }],
    ['artifact id mistyped', r => { r.artifacts[0].id = 7; return r; }], ['requires missing', r => { delete r.artifacts[1].requires; return r; }], ['apply requires missing', r => { delete r.applyRequires; return r; }],
    ['change folder differs', r => ({ ...r, changeRoot: r.changeRoot.replace('add-export', 'trim-notes') })], ['change name differs', r => ({ ...r, changeName: 'trim-notes' })],
  ];
  for (const [label, edit] of badStatus) {
    const { h, scope } = await status(edit);
    failedWith(await h.runner.status(scope, 'add-export'), 'reply-unusable');
    assert.ok(label);
  }
  // The same unknown value inside the all-changes reply.
  const { h, scope } = await hostile((args, reply) => { if (args.includes('--all')) reply.changes[1].artifacts[2].status = 'in-limbo'; return reply; });
  failedWith(await h.runner.statusAll(scope), 'reply-unusable');
  // Extra fields from a tested release are ignored.
  const extra = await hostile((args, reply) => ({ ...reply, brandNew: { nested: [1, 2, 3] } }));
  assert.ok(ok(await extra.h.runner.list(extra.scope, false)).length > 0);
});

test('a reply that is not JSON, or not the expected shape, is unusable', { skip: skipWindows }, async () => {
  for (const text of ['not json', '', '[]', 'null', '{"changes": "no"}', '{"changes": [{"name": 5}]}', '{"changes": [{"name": "../x"}], "root": {"path": "/x"}}']) {
    const h = harness({
      spawn: calls => (program, args, options) => {
        noteCall(calls, program, args, options);
        const child = new FakeChild();
        child.reply(args[1] === 'version' || args[0] === 'version' ? '{"version":"2.2.0"}' : text);
        return asChild(child);
      },
    });
    const { root } = await h.addRoot('basic');
    failedWith(await h.runner.list(h.scope(root), false), 'reply-unusable');
    await h.runner.drain();
  }
});

test('a version report without a version is unusable, and a store list drops hostile and repeated ids', { skip: skipWindows }, async () => {
  const noVersion = harness({ spawn: calls => (program, args, options) => { noteCall(calls, program, args, options); const child = new FakeChild(); child.reply('{"schemaVersion":1}'); return asChild(child); } });
  failedWith(await noVersion.runner.probe((await noVersion.addRoot('basic')).root), 'reply-unusable');

  const h = harness({ spawn: calls => delegating(calls, (args, reply) => (args[0] === 'store' ? { ...reply, stores: [...reply.stores, { id: '../x', root: reply.stores[0].root }, { id: 'Bad', root: reply.stores[0].root }, { id: STORE_ID, root: reply.stores[0].root }, { id: 'other', root: '/definitely/not/here' }, { id: 'relative', root: 'x/y' }] } : reply)) });
  const { root } = await h.addRoot('basic');
  storeRoot(h);
  const stores: ServiceOnlyStore[] = ok(await h.runner.stores(root));
  assert.deepEqual(stores.map(s => [s.id, s.root.state]), [[STORE_ID, 'ready'], ['other', 'no-openspec-folder']]);
  await h.runner.drain();
});

// ---------------------------------------------------------------------------------------------
// Reply shapes and task counts
// ---------------------------------------------------------------------------------------------

test('task counts follow the file route\'s shapes', () => {
  const apply = (patch: Partial<CommandApply>): CommandApply => ({ name: 'x', taskTrackingConfigured: true, state: 'ready', progress: { total: 3, complete: 1 }, trackedFiles: ['tasks.md'], unavailableFiles: [], tasks: [], ...patch });
  // Empty checkboxes count toward the total: the reported counts are used, never the listed tasks.
  assert.deepEqual(taskCountsOf(apply({ progress: { total: 12, complete: 5 }, tasks: [] })), { tracking: 'tracked', checked: 5, total: 12, exact: true });
  assert.deepEqual(taskCountsOf(apply({ taskTrackingConfigured: false, progress: { total: 0, complete: 0 }, trackedFiles: [] })), { tracking: 'none', checked: 0, total: null, exact: true });
  // Blocked with no tracked file is "not written" only when the status shows that nothing the change needs for applying has an output.
  const artifact = (id: string, files: string[]) => ({ id, requires: [], status: 'ready' as const, missing: [], outputPattern: `${id}.md`, files });
  const blocked = apply({ state: 'blocked', progress: { total: 0, complete: 0 }, trackedFiles: [] });
  const lowerBound = { tracking: 'tracked', checked: 0, total: null, exact: false };
  assert.deepEqual(taskCountsOf(blocked, { applyRequires: ['tasks'], artifacts: [artifact('proposal', ['proposal.md']), artifact('tasks', [])] }), { tracking: 'not-written', checked: 0, total: null, exact: true });
  // An existing tasks.md that lists nothing is blocked as well, and is not "not written".
  assert.deepEqual(taskCountsOf(blocked, { applyRequires: ['tasks'], artifacts: [artifact('tasks', ['tasks.md'])] }), lowerBound);
  assert.deepEqual(taskCountsOf(blocked, { applyRequires: ['specs', 'tasks'], artifacts: [artifact('specs', []), artifact('tasks', ['tasks.md'])] }), lowerBound);
  // Without the status, or with a status that does not name what it requires, nothing is claimed.
  assert.deepEqual(taskCountsOf(blocked), lowerBound);
  assert.deepEqual(taskCountsOf(blocked, { applyRequires: [], artifacts: [] }), lowerBound);
  assert.deepEqual(taskCountsOf(blocked, { applyRequires: ['tasks'], artifacts: [artifact('other', [])] }), lowerBound);
  assert.deepEqual(taskCountsOf(apply({ unavailableFiles: ['tasks/02.md'], trackedFiles: ['tasks/01.md', 'tasks/02.md'] })), { tracking: 'tracked', checked: 0, total: null, exact: false });
  assert.deepEqual(taskCountsOf(apply({ state: 'blocked', trackedFiles: ['tasks.md'] })), { tracking: 'tracked', checked: 1, total: 3, exact: true });
});

test('reported files map to a relative path by prefix with a separator boundary, and the text is never normalised', () => {
  const folders = { flavor: 'posix' as const, linkSpellings: ['/state/runs/ab/openspec'], confinementBase: '/work/proj/openspec' };
  assert.equal(relativeBelowOpenSpec(folders, '/work/proj/openspec/changes/a/tasks.md'), 'changes/a/tasks.md');
  assert.equal(relativeBelowOpenSpec(folders, '/state/runs/ab/openspec/changes/a/tasks.md'), 'changes/a/tasks.md');
  for (const bad of ['/work/proj/openspec', '/work/proj/openspec/', '/work/proj/openspec-x/changes/a', '/work/proj/openspec/../x', '/work/proj/openspec/changes/../x', '/work/proj/openspec//x', '/work/proj/openspec/./x', '/Work/proj/openspec/x', '/work/proj/openspec/x\\y', '/work/proj/openspec/c:/x', '', 5, null, undefined]) {
    assert.equal(relativeBelowOpenSpec(folders, bad), null, String(bad));
  }
  const win = { flavor: 'win32' as const, linkSpellings: ['C:\\State\\runs\\ab\\openspec', 'c:\\progra~1\\runs\\ab\\openspec'], confinementBase: 'C:\\Work\\Proj\\openspec' };
  assert.equal(relativeBelowOpenSpec(win, 'C:\\Work\\Proj\\openspec\\changes\\a\\tasks.md'), 'changes/a/tasks.md');
  assert.equal(relativeBelowOpenSpec(win, 'c:\\work\\proj\\OPENSPEC\\changes\\a\\tasks.md'), 'changes/a/tasks.md');
  assert.equal(relativeBelowOpenSpec(win, 'C:/Work/Proj/openspec/changes/a/tasks.md'), 'changes/a/tasks.md');
  assert.equal(relativeBelowOpenSpec(win, 'C:\\STATE\\runs\\ab\\openspec\\changes\\a\\tasks.md'), 'changes/a/tasks.md');
  assert.equal(relativeBelowOpenSpec(win, 'C:\\progra~1\\runs\\ab\\openspec\\changes\\a\\x.md'), 'changes/a/x.md');
  for (const bad of ['C:\\Work\\Proj\\openspec\\changes\\..\\x', 'C:\\Work\\Proj\\openspec\\..\\x', 'C:\\Work\\Proj\\openspec-x\\a', '\\\\server\\share\\openspec\\a', '\\\\?\\C:\\Work\\Proj\\openspec\\a', 'C:\\Work\\Proj\\openspec\\a:stream']) {
    assert.equal(relativeBelowOpenSpec(win, bad), null, bad);
  }
});

// ---------------------------------------------------------------------------------------------
// Windows: no launcher, no shell, and the guards on `taskkill` (a fake spawn sees what would start)
// ---------------------------------------------------------------------------------------------

function fakeRoot(canonical: string, base = path.posix.join(canonical, 'openspec')): ConfinedRoot {
  return {
    token: 'T'.repeat(24), facts: { canonicalPath: canonical, confinementBase: base },
    matches: () => true, stillCurrent: async () => true,
    read: async () => ({ state: 'missing' }), list: async () => ({ state: 'missing' }), walk: async () => ({ files: [], skipped: [], complete: true }), modifiedAt: async () => null,
  };
}
function fakeReader(): ConfinedReader {
  return { open: async () => ({ state: 'no-openspec-folder' }), readBounded: async () => ({ state: 'missing' }), inspect: async () => ({ kind: 'missing', size: null, changedMs: null }) };
}
function fakeResolver(result?: ResolvedCommand): CommandResolver {
  return { resolve: async () => result ?? { ok: true, form: 'native', program: '/opt/openspec/bin/openspec', leadingArguments: [], manifestVersion: null, fingerprint: 'fixed' } };
}
function fakeFolders(releases: boolean[] = [], directory = '/state/runs/abcdef', spellings: string[] = ['/state/runs/abcdef/openspec']): ServiceRunFolders {
  return {
    clearLeftovers: async () => ({ state: 'examined', cleared: 0, left: [] }),
    acquire: async () => ({
      ok: true,
      run: { directory, linkSpellings: spellings, release: async exited => { releases.push(exited); return { removed: true, diagnostic: null }; }, unchanged: async () => true },
    }),
  };
}

const WIN_NODE = 'C:\\Program Files\\nodejs\\node.exe';
const WIN_SCRIPT = 'C:\\Users\\user\\AppData\\Roaming\\npm\\node_modules\\@fission-ai\\openspec\\bin\\openspec.js';
const WIN_RESOLVED: ResolvedCommand = { ok: true, form: 'node-script', program: WIN_NODE, leadingArguments: [WIN_SCRIPT], manifestVersion: '2.2.0', fingerprint: 'win' };
const WIN_RUN = 'C:\\Users\\user\\AppData\\Local\\agent-progress-runtime\\runs\\0123456789abcdef0123456789abcdef';
const WIN_ROOT = fakeRoot('C:\\Work\\Proj', 'C:\\Work\\Proj\\openspec');
const TASKKILL = 'C:\\Windows\\System32\\taskkill.exe';

interface WinSetup {
  calls: { program: string; args: string[]; options: SpawnOptions }[]; children: FakeChild[]; events: RunnerEvent[]; releases: boolean[];
  runner: CommandRunner; taskkill: FakeChild[];
}
function windows(options: {
  env?: Record<string, string | undefined>; lstat?: (file: string) => Promise<{ kind: 'file' | 'directory' | 'link' | 'other'; reparse: boolean } | null>;
  pid?: number | undefined; command?: (args: string[], child: FakeChild) => void; killer?: (child: FakeChild, calls: number) => void; resolved?: ResolvedCommand;
  limits?: Partial<RunnerLimits>; searchPath?: string; reader?: ConfinedReader;
} = {}): WinSetup {
  const calls: WinSetup['calls'] = [];
  const children: FakeChild[] = [];
  const taskkill: FakeChild[] = [];
  const events: RunnerEvent[] = [];
  const releases: boolean[] = [];
  const env = { SystemRoot: 'C:\\Windows', Path: options.searchPath ?? 'C:\\Program Files\\nodejs;C:\\Windows\\System32;relative', PATHEXT: '.COM;.EXE;.BAT;.CMD', ...options.env } as NodeJS.ProcessEnv;
  const runner = createCommandRunner({
    platform: 'windows', env, resolver: fakeResolver(options.resolved ?? WIN_RESOLVED), reader: options.reader ?? fakeReader(), runFolders: fakeFolders(releases, WIN_RUN, [`${WIN_RUN}\\openspec`]),
    resolvePath: async file => file, limits: { deadlineMs: 80, graceMs: 20, taskkillDeadlineMs: 80, slotBackstopMs: 150, ...options.limits },
    observe: event => events.push(event),
    stopFs: { lstat: options.lstat ?? (async file => (file === TASKKILL ? { kind: 'file', reparse: false } : null)) },
    spawn: (program, args, spawnOptions) => {
      calls.push({ program, args: [...args], options: spawnOptions });
      if (program === TASKKILL) {
        const killer = new FakeChild(7000 + taskkill.length);
        taskkill.push(killer);
        if (options.killer) options.killer(killer, taskkill.length);
        else setTimeout(() => { children.at(-1)?.finish(1); killer.finish(0); }, 5);
        return asChild(killer);
      }
      const child = new FakeChild();
      if ('pid' in options) child.pid = options.pid;
      children.push(child);
      if (args.includes('version')) child.reply('{"version":"2.2.0"}');
      else options.command?.([...args], child);
      return asChild(child);
    },
  });
  return { calls, children, events, releases, runner, taskkill };
}
const winScope = (): ReadScope => ({ root: WIN_ROOT, store: null, signal: new AbortController().signal });
const stops = (setup: WinSetup): string[] => setup.events.filter(e => e.kind === 'stop').map(e => (e as { how: string }).how);

test('Windows: the node program and the entry script start with an argument list, no shell, no verbatim arguments and a run folder as the working directory', async () => {
  const setup = windows({ command: (args, child) => child.reply(JSON.stringify({ changes: [], root: { path: WIN_RUN, source: 'nearest' } })) });
  assert.deepEqual(ok(await setup.runner.list(winScope(), false)), []);
  await setup.runner.drain();
  assert.equal(setup.calls.length, 2);
  for (const call of setup.calls) {
    assert.equal(call.program, WIN_NODE);
    assert.equal(call.args[0], WIN_SCRIPT);
    assert.equal(call.options.shell, false);
    assert.equal(call.options.detached, false);
    assert.equal(call.options.windowsHide, true);
    assert.equal(call.options.cwd, WIN_RUN);
    assert.equal('windowsVerbatimArguments' in call.options, false);
    assert.deepEqual(Object.keys(call.options.env).sort(), ['DO_NOT_TRACK', 'NO_COLOR', 'OPENSPEC_NO_COMPLETIONS', 'OPENSPEC_NO_UPDATE_CHECK', 'OPENSPEC_TELEMETRY', 'Path', 'SystemRoot']);
    // The relative entry is gone; local absolute ones stay.
    assert.equal(call.options.env.Path, 'C:\\Program Files\\nodejs;C:\\Windows\\System32');
  }
  assert.deepEqual(setup.calls.map(call => call.args.slice(1)), [COMMANDS.version(), COMMANDS.list(false, null)]);
  assert.deepEqual(setup.releases, [true, true]);
});

test('Windows: launchers and a resolved nodejs.exe are not started', async () => {
  for (const program of ['C:\\Users\\user\\AppData\\Roaming\\npm\\openspec.cmd', 'C:\\Tools\\openspec.BAT', 'C:\\Tools\\openspec', 'C:\\Tools\\node.cmd', 'relative\\node.exe', 'C:\\Windows\\System32\\cmd.exe\\..\\openspec.cmd']) {
    const setup = windows({ resolved: { ok: true, form: 'native', program, leadingArguments: [], manifestVersion: null, fingerprint: 'x' } });
    unsupportedWith(await setup.runner.probe(WIN_ROOT), 'form-not-supported');
    assert.equal(setup.calls.length, 0, program);
  }
  const alias = windows({ resolved: { ok: true, form: 'node-script', program: 'C:\\Tools\\nodejs.exe', leadingArguments: [WIN_SCRIPT], manifestVersion: '2.2.0', fingerprint: 'x' } });
  unsupportedWith(await alias.runner.probe(WIN_ROOT), 'form-not-supported');
  assert.equal(alias.calls.length, 0);
  for (const leading of [['C:\\x\\openspec.cmd'], ['--eval', 'x'], ['relative.js'], ['C:\\x\\a.js', 'C:\\x\\b.js'], ['/etc/hosts']]) {
    const setup = windows({ resolved: { ok: true, form: 'node-script', program: WIN_NODE, leadingArguments: leading, manifestVersion: '2.2.0', fingerprint: 'x' } });
    unsupportedWith(await setup.runner.probe(WIN_ROOT), 'form-not-supported');
    assert.equal(setup.calls.length, 0, leading.join(' '));
  }
});

test('Windows: a stopped tree goes through the system\'s taskkill by full path with the fixed arguments and the child\'s integer id', async () => {
  const setup = windows({ command: () => undefined, searchPath: 'C:\\Tools;C:\\Program Files\\nodejs' });
  failedWith(await setup.runner.list(winScope(), false), 'command-timed-out');
  await setup.runner.drain();
  const killers = setup.calls.filter(call => call.program !== WIN_NODE);
  assert.equal(killers.length, 1);
  assert.equal(killers[0]!.program, TASKKILL);
  assert.deepEqual(killers[0]!.args, ['/T', '/F', '/PID', '4242']);
  assert.equal(killers[0]!.options.shell, false);
  assert.equal(killers[0]!.options.windowsHide, true);
  assert.equal(killers[0]!.options.cwd, 'C:\\Windows\\System32');
  assert.deepEqual(Object.keys(killers[0]!.options.env), ['SystemRoot']);
  assert.deepEqual(stops(setup), ['tree']);
  assert.deepEqual(setup.children.at(-1)!.killed, [], 'the process itself was not touched');
  // The folder goes once the exit is reported (the fake taskkill ended the child).
  assert.deepEqual(setup.releases, [true, true]);
});

test('Windows: when the system folder cannot be trusted taskkill is not started and the command process alone is ended', async () => {
  const bad: (string | undefined)[] = [undefined, '', 'Windows', '\\Windows', 'C:Windows', 'C:', '\\\\server\\share\\Windows', '//server/share/Windows', '\\\\?\\C:\\Windows', '\\\\.\\C:\\Windows', 'C:\\Windows\\..\\Windows', 'C:\\Win\u0000dows'];
  for (const systemRoot of bad) {
    const setup = windows({ env: { SystemRoot: systemRoot }, command: () => undefined });
    failedWith(await setup.runner.list(winScope(), false), 'command-timed-out');
    await sleep(40);
    assert.equal(setup.calls.filter(call => call.program !== WIN_NODE).length, 0, `taskkill started for ${systemRoot}`);
    assert.deepEqual(stops(setup), ['process'], String(systemRoot));
    assert.deepEqual(setup.children.at(-1)!.killed, [undefined]);
    setup.children.at(-1)!.finish(1);
    await setup.runner.drain();
  }
});

test('Windows: no regular taskkill.exe under the system folder means it is not started', async () => {
  const entries: [string, (file: string) => Promise<{ kind: 'file' | 'directory' | 'link' | 'other'; reparse: boolean } | null>][] = [
    ['missing', async () => null], ['a folder', async () => ({ kind: 'directory', reparse: false })], ['a link', async () => ({ kind: 'link', reparse: false })],
    ['a reparse point', async () => ({ kind: 'file', reparse: true })], ['another kind', async () => ({ kind: 'other', reparse: false })], ['unreadable', async () => { throw new Error('denied'); }],
    ['the wrong place', async file => (file === 'C:\\Windows\\taskkill.exe' ? { kind: 'file', reparse: false } : null)],
  ];
  for (const [label, lstat] of entries) {
    const setup = windows({ lstat, command: () => undefined });
    failedWith(await setup.runner.list(winScope(), false), 'command-timed-out');
    await sleep(40);
    assert.equal(setup.calls.filter(call => call.program !== WIN_NODE).length, 0, label);
    assert.deepEqual(stops(setup), ['process'], label);
    setup.children.at(-1)!.finish(1);
    await setup.runner.drain();
  }
  // The file at the fixed place is the one asked about, never one found by name.
  const asked: string[] = [];
  const setup = windows({ lstat: async file => { asked.push(file); return { kind: 'file', reparse: false }; }, command: () => undefined, searchPath: 'C:\\Evil;C:\\Program Files\\nodejs' });
  await setup.runner.list(winScope(), false);
  await setup.runner.drain();
  assert.deepEqual(asked, [TASKKILL]);
});

test('Windows: only the integer id of a live child is given to taskkill', async () => {
  for (const pid of [undefined, 0, -3, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 60, '12' as unknown as number]) {
    const setup = windows({ pid, command: () => undefined });
    failedWith(await setup.runner.list(winScope(), false), 'command-timed-out');
    await sleep(40);
    assert.deepEqual(setup.calls.filter(call => call.program !== WIN_NODE).map(c => [c.program, c.args]), [], `pid ${String(pid)}`);
    setup.children.at(-1)!.finish(1);
    await setup.runner.drain();
  }
});

test('Windows: nothing is stopped after the exit was reported, because the id may belong to another program', async () => {
  const setup = windows({
    // The leader exits but a member holds the output pipe: no close, so the deadline runs out after the exit.
    command: (args, child) => { setTimeout(() => child.exitOnly(0), 10); },
  });
  failedWith(await setup.runner.list(winScope(), false), 'command-timed-out');
  await setup.runner.drain().catch(() => undefined);
  assert.equal(setup.calls.filter(call => call.program !== WIN_NODE).length, 0, 'taskkill after exit');
  assert.deepEqual(setup.children.at(-1)!.killed, [], 'a direct kill after exit');
  assert.deepEqual(stops(setup), []);
  assert.deepEqual(setup.releases, [true, true], 'the exit was reported, so the folder is released');
});

test('Windows: a failing or hanging taskkill falls back to ending the command process, claiming nothing more', async () => {
  const failing = windows({ command: () => undefined, killer: killer => setTimeout(() => killer.finish(128), 5) });
  failedWith(await failing.runner.list(winScope(), false), 'command-timed-out');
  await sleep(120);
  assert.deepEqual(stops(failing), ['process']);
  assert.deepEqual(failing.children.at(-1)!.killed, [undefined]);
  failing.children.at(-1)!.finish(1);
  await failing.runner.drain();

  const hanging = windows({ command: () => undefined, killer: () => undefined });
  failedWith(await hanging.runner.list(winScope(), false), 'command-timed-out');
  await sleep(250);
  assert.deepEqual(stops(hanging), ['process']);
  hanging.children.at(-1)!.finish(1);
  await hanging.runner.drain();
});

test('Windows: a taskkill on the search path or in the working directory is never started', async () => {
  const setup = windows({ command: () => undefined, searchPath: 'C:\\Evil;C:\\Program Files\\nodejs;C:\\Windows\\System32' });
  await setup.runner.list(winScope(), false);
  await setup.runner.drain();
  for (const call of setup.calls) assert.ok(call.program === WIN_NODE || call.program === TASKKILL, call.program);
  assert.equal(setup.calls.filter(call => call.program === TASKKILL).length, 1);
});

test('Windows: the common checkout named by a linked worktree with backslashes is left out of the child search path', async () => {
  const reader: ConfinedReader = {
    ...fakeReader(),
    readBounded: async () => ({ state: 'read', bytes: new TextEncoder().encode('gitdir: C:\\Program Files\\nodejs\\.git\\worktrees\\wt\n') }) as never,
  };
  const setup = windows({ reader, command: (args, child) => child.reply(JSON.stringify({ changes: [], root: { path: WIN_RUN, source: 'nearest' } })) });
  ok(await setup.runner.list(winScope(), false));
  await setup.runner.drain();
  assert.ok(setup.calls.length >= 1);
  for (const call of setup.calls) assert.equal(call.options.env.Path, 'C:\\Windows\\System32');
});

test('Windows: files reported under the link and under the real folder, in either letter case, read alike', async () => {
  const entry = (name: string, prefix: string, tasks: string) => ({
    changeName: name, schemaName: 'spec-driven', changeRoot: `${prefix}\\changes\\${name}`, applyRequires: ['tasks'],
    artifacts: [{ id: 'tasks', outputPath: 'tasks.md', status: 'done', requires: [] }],
    artifactPaths: { tasks: { outputPath: 'tasks.md', existingOutputPaths: [tasks] } },
  });
  const spellings = [`${WIN_RUN}\\openspec`, 'C:\\Work\\Proj\\openspec', 'c:\\work\\PROJ\\OpenSpec', `${WIN_RUN.toLowerCase()}\\OPENSPEC`];
  const readings: unknown[] = [];
  for (const prefix of spellings) {
    const reply = { changes: [entry('add-export', prefix, `${prefix}\\changes\\add-export\\tasks.md`)], root: { path: WIN_RUN, source: 'nearest' } };
    const setup = windows({ command: (args, child) => child.reply(JSON.stringify(reply)) });
    readings.push(ok(await setup.runner.statusAll(winScope())));
    await setup.runner.drain();
  }
  for (const reading of readings) assert.deepEqual(reading, readings[0]);
  assert.deepEqual((readings[0] as CommandStatus[])[0]!.artifacts[0]!.files, ['tasks.md']);
  // The root may be spelled by its case-folded form; another folder is not accepted.
  const folded = windows({ command: (args, child) => child.reply(JSON.stringify({ changes: [], root: { path: WIN_RUN.toUpperCase(), source: 'nearest' } })) });
  assert.deepEqual(ok(await folded.runner.statusAll(winScope())), []);
  const other = windows({ command: (args, child) => child.reply(JSON.stringify({ changes: [], root: { path: 'C:\\Work\\Proj', source: 'nearest' } })) });
  failedWith(await other.runner.statusAll(winScope()), 'reply-unusable');
});

// ---------------------------------------------------------------------------------------------
// POSIX stop details
// ---------------------------------------------------------------------------------------------

test('POSIX: a child without a usable process id is ended itself and no group is signalled', async () => {
  for (const pid of [undefined, 0, -5, 1.5, Number.NaN]) {
    const killed: [number, string][] = [];
    const children: FakeChild[] = [];
    const runner = createCommandRunner({
      platform: 'posix', env: { PATH: '/usr/bin' }, resolver: fakeResolver(), reader: fakeReader(), runFolders: fakeFolders(), resolvePath: async file => file,
      limits: { deadlineMs: 40, graceMs: 20, slotBackstopMs: 150 }, killGroup: (id, signal) => { killed.push([id, signal]); },
      spawn: (program, args) => {
        const child = new FakeChild();
        child.pid = pid;
        children.push(child);
        if (args.includes('version')) child.reply('{"version":"2.2.0"}');
        return asChild(child);
      },
    });
    // The version report answers at once; the list command then hangs and is stopped at its deadline.
    failedWith(await runner.list({ root: fakeRoot('/work/proj'), store: null, signal: new AbortController().signal }, false), 'command-timed-out');
    await sleep(100);
    assert.deepEqual(killed, [], `no group is signalled for the id ${String(pid)}`);
    assert.ok(children[1]!.killed.length >= 1, 'the child itself was signalled');
    for (const child of children) child.finish(1);
    await runner.drain();
  }
});

test('POSIX: the process group is asked to end and then forced; a leader that exited while a member holds the pipe is still reached', async () => {
  const killed: [number, string][] = [];
  const children: FakeChild[] = [];
  const make = (behaviour: (child: FakeChild) => void) => createCommandRunner({
    platform: 'posix', env: { PATH: '/usr/bin' }, resolver: fakeResolver(), reader: fakeReader(), runFolders: fakeFolders(), resolvePath: async file => file,
    limits: { deadlineMs: 60, graceMs: 30, slotBackstopMs: 200 }, killGroup: (pid, signal) => { killed.push([pid, signal]); },
    spawn: (program, args, options) => {
      assert.equal(options.detached, true);
      const child = new FakeChild(6000 + children.length);
      children.push(child);
      if (args.includes('version')) child.reply('{"version":"2.2.0"}'); else behaviour(child);
      return asChild(child);
    },
  });
  const scope = { root: fakeRoot('/work/proj'), store: null, signal: new AbortController().signal };
  // Leader alive: TERM, then KILL after the grace period.
  const hanging = make(() => undefined);
  failedWith(await hanging.list(scope, false), 'command-timed-out');
  await sleep(120);
  assert.deepEqual(killed, [[6001, 'SIGTERM'], [6001, 'SIGKILL']]);
  children.at(-1)!.finish(1);
  await hanging.drain();
  // Leader exited, member holds the pipe: the group is still signalled.
  killed.length = 0;
  const held = make(child => setTimeout(() => child.exitOnly(0), 10));
  failedWith(await held.list(scope, false), 'command-timed-out');
  await sleep(120);
  assert.deepEqual(killed.map(k => k[1]), ['SIGTERM', 'SIGKILL']);
  await held.drain();
  // Leader exited and the pipe closed normally: nothing is signalled after the exit.
  killed.length = 0;
  const clean = make(child => child.reply('{"changes":[],"root":{"path":"/state/runs/abcdef"}}'));
  assert.deepEqual(ok(await clean.list(scope, false)), []);
  assert.deepEqual(killed, []);
});

test('a spawn that fails is a command failure, and its folder and slot are released', async t => {
  const releases: boolean[] = [];
  let attempts = 0;
  const now = performance.now.bind(performance);
  let elapsed = 0;
  t.mock.method(performance, 'now', () => now() + elapsed);
  const runner = createCommandRunner({
    platform: 'posix', env: { PATH: '/usr/bin' }, resolver: fakeResolver(), reader: fakeReader(), runFolders: fakeFolders(releases), resolvePath: async file => file,
    limits: { concurrent: 1 },
    spawn: () => { attempts++; throw Object.assign(new Error('nope'), { code: 'ENOENT' }); },
  });
  const scope = { root: fakeRoot('/work/proj'), store: null, signal: new AbortController().signal };
  failedWith(await runner.probe(scope.root), 'command-failed');
  failedWith(await runner.list(scope, false), 'command-failed');
  assert.equal(attempts, 1);
  elapsed = 31_000;
  failedWith(await runner.probe(scope.root), 'command-failed');
  assert.equal(attempts, 2);
  assert.deepEqual(releases, [true, true]);
});

test('a resolver refusal is passed on with its fixed reason and starts nothing', async () => {
  for (const refusal of [
    { ok: false, reason: 'command-not-found' },
    { ok: false, reason: 'form-not-supported' },
    { ok: false, reason: 'version-not-tested', version: '2.3.1' },
    { ok: false, reason: 'version-not-plain' },
  ] as const) {
    const runner = createCommandRunner({
      platform: 'posix', env: { PATH: '/usr/bin' }, resolver: { resolve: async () => refusal }, reader: fakeReader(), runFolders: fakeFolders(),
      spawn: () => { throw new Error('must not start'); },
    });
    assert.deepEqual(await runner.probe(fakeRoot('/work/proj')), { ...refusal, outcome: 'unsupported' });
  }
});

test('the limits of the contract are the ones the runner uses', () => {
  assert.equal(OPENSPEC_LIMITS.concurrentCommands, 2);
  assert.equal(OPENSPEC_LIMITS.commandDeadlineMs, 10_000);
  assert.equal(OPENSPEC_LIMITS.commandOutputBytes, 4 * 1024 * 1024);
});

// ---------------------------------------------------------------------------------------------
// Bounds, ends of requests, observers and the shape of the program
// ---------------------------------------------------------------------------------------------

test('more tasks than the bound make the apply reply unusable instead of silently shortening it', { skip: skipWindows }, async () => {
  const many = (count: number) => (args: string[], reply: any, ctx: { cwd: string; real: string; openspec: string; link: string }) => (args[0] === 'instructions'
    ? { ...reply, progress: { total: count, complete: 0 }, tasks: Array.from({ length: count }, (_, i) => ({ id: String(i + 1), description: `task ${i + 1}`, done: false, sourcePath: `${ctx.real}/openspec/changes/add-export/tasks.md`, line: i + 1 })) }
    : reply);
  const over = await hostile(many(OPENSPEC_LIMITS.tasksPerChange + 1));
  failedWith(await over.h.runner.apply(over.scope, 'add-export'), 'bound-reached');
  const exact = await hostile(many(OPENSPEC_LIMITS.tasksPerChange));
  assert.equal(ok(await exact.h.runner.apply(exact.scope, 'add-export')).tasks.length, OPENSPEC_LIMITS.tasksPerChange);
});

test('task text is capped and an artifact id that only the prototype knows has no files', { skip: skipWindows }, async () => {
  const long = await hostile((args, reply) => (args[0] === 'instructions' ? { ...reply, tasks: reply.tasks.map((task: any) => ({ ...task, description: 'x'.repeat(5000) })) } : reply));
  const tasks = ok(await long.h.runner.apply(long.scope, 'add-export')).tasks;
  assert.ok(tasks.length > 0 && tasks.every(task => task.text.length <= TEXT_CAPS.taskText));
  const inherited = await hostile((args, reply) => (args[0] === 'status' ? { ...reply, artifacts: [...reply.artifacts, { id: 'toString', outputPath: 'x.md', status: 'ready', requires: [] }] } : reply));
  const status = ok(await inherited.h.runner.status(inherited.scope, 'add-export'));
  assert.deepEqual(status.artifacts.find(artifact => artifact.id === 'toString')?.files, []);
});

function fakeRun(options: { acquired?: () => void; releases?: boolean[]; events?: RunnerEvent[]; observe?: (event: RunnerEvent) => void; limits?: Partial<RunnerLimits>; spawned?: string[][]; versions?: string[]; resolver?: CommandResolver }) {
  const releases = options.releases ?? [];
  const folders = fakeFolders(releases);
  const spawned = options.spawned ?? [];
  const children: FakeChild[] = [];
  const runner = createCommandRunner({
    platform: 'posix', env: { PATH: '/usr/bin' }, resolver: options.resolver ?? fakeResolver(), reader: fakeReader(), resolvePath: async file => file,
    runFolders: { ...folders, acquire: async arg => { options.acquired?.(); return folders.acquire(arg); } },
    limits: { deadlineMs: 80, graceMs: 20, slotBackstopMs: 150, ...options.limits }, killGroup: () => undefined,
    observe: event => { options.events?.push(event); options.observe?.(event); },
    spawn: (program, args) => {
      spawned.push([...args]);
      const child = new FakeChild(8000 + children.length);
      children.push(child);
      if (args.includes('version')) child.reply(options.versions?.shift() ?? '{"version":"2.2.0"}');
      return asChild(child);
    },
  });
  return { runner, releases, spawned, children };
}

test('a request that ends while its run folder is being made starts nothing, and the folder and slot go back', async () => {
  const aborting = new AbortController();
  let armed = false;
  const run = fakeRun({ acquired: () => { if (armed) aborting.abort(); }, limits: { concurrent: 1 } });
  const root = fakeRoot('/work/proj');
  ok(await run.runner.probe(root));
  const before = run.spawned.length;
  run.releases.length = 0;
  armed = true;
  failedWith(await run.runner.list({ root, store: null, signal: aborting.signal }, false), 'request-timed-out');
  assert.equal(run.spawned.length, before, 'nothing was started after the request ended');
  assert.deepEqual(run.releases, [true], 'the folder that had been made was released');
  // The only slot is free again: the next command runs.
  armed = false;
  failedWith(await run.runner.list({ root, store: null, signal: new AbortController().signal }, false), 'command-timed-out');
  assert.equal(run.spawned.length, before + 1);
});

test('a mistyped version report is unusable, and a new valid report is accepted after expiry', async t => {
  const now = performance.now.bind(performance);
  let elapsed = 0;
  t.mock.method(performance, 'now', () => now() + elapsed);
  const run = fakeRun({ versions: ['{"version":5}', '{"version":"2.2.0"}'] });
  const root = fakeRoot('/work/proj');
  failedWith(await run.runner.probe(root), 'reply-unusable');
  failedWith(await run.runner.probe(root), 'reply-unusable');
  assert.equal(run.spawned.length, 1, 'the mistyped report suppresses a new start until expiry');
  elapsed = 31_000;
  assert.equal(ok(await run.runner.probe(root)).version, '2.2.0');
  ok(await run.runner.probe(root));
  assert.equal(run.spawned.length, 2, 'the successful verdict is remembered');
});

test('a failing version command on a replaced root is a conflict and does not leave a failure verdict', async () => {
  let starts = 0;
  const events: RunnerEvent[] = [];
  const runner = createCommandRunner({
    platform: 'posix', env: { PATH: '/usr/bin' }, resolver: fakeResolver(), reader: fakeReader(), runFolders: fakeFolders(), resolvePath: async file => file,
    observe: event => events.push(event),
    spawn: (_program, args) => {
      assert.ok(args.includes('version'));
      const child = new FakeChild();
      if (++starts === 1) child.reply('{}', 1); // A parseable reply is not retried.
      else child.reply('{"version":"2.2.0"}');
      return asChild(child);
    },
  });
  const root = fakeRoot('/work/proj');
  assert.deepEqual(await runner.probe({ ...root, stillCurrent: async () => false }), { ok: false, outcome: 'conflict' });
  assert.equal(starts, 1);
  assert.ok(!events.some(event => event.kind === 'version-check-failed'));
  assert.equal(ok(await runner.probe(root)).version, '2.2.0');
  assert.equal(starts, 2, 'a fresh root starts a new check of the same installation');
  await runner.drain();
});

test('concurrent first reads share one version report, and each ends on its own request', async () => {
  const root = fakeRoot('/work/proj');
  const run = fakeRun({});
  const results = await Promise.all([run.runner.probe(root), run.runner.probe(root), run.runner.probe(root)]);
  for (const result of results) assert.equal(ok(result).version, '2.2.0');
  assert.equal(run.spawned.length, 1, 'one version command for three readers');
  // A reader whose request ends is released at once, while the shared report goes on for the others.
  const controller = new AbortController();
  setTimeout(() => controller.abort(), 20);
  const holder = createCommandRunner({
    platform: 'posix', env: { PATH: '/usr/bin' }, resolver: fakeResolver(), reader: fakeReader(), runFolders: fakeFolders(), resolvePath: async file => file, killGroup: () => undefined,
    limits: { deadlineMs: 300, graceMs: 20, slotBackstopMs: 100 },
    spawn: (program, args) => { const child = new FakeChild(); if (args.includes('version')) child.reply('{"version":"2.2.0"}', 0, 200); return asChild(child); },
  });
  const started = Date.now();
  const other = holder.probe(root);
  const ended = await holder.list({ root, store: null, signal: controller.signal }, false);
  failedWith(ended, 'request-timed-out');
  assert.ok(Date.now() - started < 150, 'the reader whose request ended did not wait for the report');
  assert.equal(ok(await other).version, '2.2.0');
});

test('a command that cannot be ended is reported as stuck, and drain waits for its late release', async () => {
  const events: RunnerEvent[] = [];
  const run = fakeRun({ events, limits: { deadlineMs: 40, slotBackstopMs: 80 } });
  const root = fakeRoot('/work/proj');
  failedWith(await run.runner.list({ root, store: null, signal: new AbortController().signal }, false), 'command-timed-out');
  await sleep(250);
  assert.ok(events.some(event => event.kind === 'stuck'), 'the backstop was reported');
  assert.deepEqual(run.releases, [true], 'only the version report has been released so far');
  let drained = false;
  const waiting = run.runner.drain().then(() => { drained = true; });
  await sleep(50);
  assert.equal(drained, false, 'drain waits for the late release');
  run.children[1]!.finish(0);
  await waiting;
  assert.deepEqual(run.releases, [true, true]);
});

test('an observer that throws cannot leak a slot or a folder', async () => {
  const run = fakeRun({ observe: () => { throw new Error('observer failed'); }, limits: { concurrent: 1, deadlineMs: 40, slotBackstopMs: 80 } });
  const root = fakeRoot('/work/proj');
  failedWith(await run.runner.list({ root, store: null, signal: new AbortController().signal }, false), 'command-timed-out');
  run.children[1]!.finish(0);
  await run.runner.drain();
  assert.deepEqual(run.releases, [true, true], 'both folders were released');
  ok(await run.runner.probe(fakeRoot('/work/other')));
});

test('POSIX: executes the verified Node script through a node link to native nodejs', { skip: skipWindows }, async () => {
  const bin = unique('nodebin');
  mkdirSync(bin);
  const nodejs = path.join(bin, 'nodejs');
  cpSync(realpathSync(process.execPath), nodejs);
  symlinkSync('nodejs', path.join(bin, 'node'));
  const h = harness({ spawn: calls => delegating(calls) });
  h.env.PATH = `${h.install.searchDir}:${bin}`;
  const { root } = await h.addRoot('basic');
  try {
    const list = ok(await h.runner.list(h.scope(root), false));
    assert.deepEqual(list, expectedList(readPin(h.release, 'basic', 'list.json').stdout));
    assert.ok(h.calls.length > 0);
    for (const call of h.calls) {
      assert.equal(call.program, nodejs);
      assert.equal(call.args[0], realpathSync(h.install.scriptPath));
      assert.equal(call.options.shell, false);
    }
  } finally { await h.runner.drain(); }
});

test('a program that is neither node nor openspec is refused whatever the resolver says', async () => {
  const resolved = (program: string, leading: string[] = []): CommandResolver => fakeResolver({ ok: true, form: leading.length > 0 ? 'node-script' : 'native', program, leadingArguments: leading, manifestVersion: null, fingerprint: program });
  for (const program of ['/opt/tools/sh', '/usr/bin/env', '/opt/bin/openspec-helper', '/opt/bin/node.sh', '/usr/bin/nodejs']) {
    const run = fakeRun({ resolver: resolved(program, program.endsWith('node.sh') ? ['/opt/x/openspec.js'] : []) });
    unsupportedWith(await run.runner.probe(fakeRoot('/work/proj')), 'form-not-supported');
    assert.equal(run.spawned.length, 0);
  }
  for (const [program, leading] of [['/opt/bin/openspec', []], ['/usr/bin/node', ['/opt/x/bin/openspec.js']]] as [string, string[]][]) {
    const run = fakeRun({ resolver: resolved(program, leading) });
    ok(await run.runner.probe(fakeRoot('/work/proj')));
  }
});

test('more valid stores than the bound fail instead of being cut short, and exactly the bound succeeds', { skip: skipWindows }, async () => {
  const storeIds = (count: number) => Array.from({ length: count }, (_, i) => `store-${String(i).padStart(3, '0')}`);
  const withStores = (extra: (root: unknown) => unknown[], count: number) => harness({ spawn: calls => delegating(calls, (args, reply) => (args[0] === 'store'
    ? { ...reply, stores: [...storeIds(count).map(id => ({ id, root: reply.stores[0].root })), ...extra(reply.stores[0].root)] }
    : reply)) });
  const exact = withStores(() => [], 64);
  const { root } = await exact.addRoot('basic');
  storeRoot(exact);
  assert.equal(ok(await exact.runner.stores(root)).length, 64);
  await exact.runner.drain();
  const over = withStores(() => [], 65);
  const added = await over.addRoot('basic');
  storeRoot(over);
  failedWith(await over.runner.stores(added.root), 'bound-reached');
  await over.runner.drain();
  // A repeated or invalid id past the bound is dropped as before and does not count.
  const noisy = withStores(shared => [{ id: 'store-000', root: shared }, { id: '../x', root: shared }], 64);
  const again = await noisy.addRoot('basic');
  storeRoot(noisy);
  assert.equal(ok(await noisy.runner.stores(again.root)).length, 64);
  await noisy.runner.drain();
});

test('Windows: a taskkill that misses its deadline is ended too, drain waits for it, and no helper is left running unbounded', async () => {
  const setup = windows({ command: () => undefined, killer: () => undefined, limits: { taskkillDeadlineMs: 40, slotBackstopMs: 300 } });
  failedWith(await setup.runner.list(winScope(), false), 'command-timed-out');
  await sleep(120);
  assert.equal(setup.taskkill.length, 1, 'one helper for the one command');
  assert.deepEqual(setup.taskkill[0]!.killed, [undefined], 'the helper that missed its deadline was ended');
  setup.children.at(-1)!.finish(1);
  let drained = false;
  const waiting = setup.runner.drain().then(() => { drained = true; });
  await sleep(40);
  assert.equal(drained, false, 'drain waits for the helper to be gone');
  setup.taskkill[0]!.finish(1);
  await waiting;
  assert.equal(setup.taskkill.length, 1);
  // A helper that cannot be ended does not hold drain beyond the backstop.
  const stubborn = windows({ command: () => undefined, killer: () => undefined, limits: { taskkillDeadlineMs: 30, slotBackstopMs: 100 } });
  failedWith(await stubborn.runner.list(winScope(), false), 'command-timed-out');
  stubborn.children.at(-1)!.finish(1);
  const started = Date.now();
  await stubborn.runner.drain();
  assert.ok(Date.now() - started < 600);
  assert.equal(stubborn.taskkill.length, 1);
});

test('a task description cut to its cap is flagged as cut, and one that fits carries no flag', async () => {
  const context = {
    flavor: 'posix' as const, expectedRoot: '/workspace/sample', resolvePath: async (file: string) => file,
    folders: { flavor: 'posix' as const, linkSpellings: [], confinementBase: '/workspace/sample/openspec' },
  };
  const task = (id: string, description: string, line: number) => ({ id, description, done: false, line, sourcePath: '/workspace/sample/openspec/changes/add-export/tasks.md' });
  const reply = {
    changeName: 'add-export', changeDir: '/workspace/sample/openspec/changes/add-export', root: { path: '/workspace/sample' },
    progress: { total: 2, complete: 0 }, taskTrackingConfigured: true, state: 'ready',
    tasks: [task('1', 'x'.repeat(TEXT_CAPS.taskText + 76), 3), task('2', 'x'.repeat(TEXT_CAPS.taskText), 4), task('3', 'short', 5)],
  };
  const mapped = await mapApplyReply(context, reply, 'add-export');
  assert.deepEqual(mapped.tasks.map(t => [t.text.length, t.textTruncated]), [[TEXT_CAPS.taskText, true], [TEXT_CAPS.taskText, undefined], [5, undefined]]);
});

// ---------------------------------------------------------------------------------------------
// One retry of a read that failed fast with no usable reply
// ---------------------------------------------------------------------------------------------

const EMPTY_LIST = '{"changes":[],"root":{"path":"/state/runs/abcdef"}}';
type Step = { stdout?: string; code?: number; delayMs?: number; hang?: true };

/** Every command except the version report plays the next step of its script; past the script it answers normally. */
function retryRig(script: Step[], options: { limits?: Partial<RunnerLimits>; resolver?: CommandResolver; spawnThrows?: boolean } = {}) {
  const releases: boolean[] = [];
  const events: RunnerEvent[] = [];
  const launches: string[][] = [];
  const children: FakeChild[] = [];
  const runner = createCommandRunner({
    platform: 'posix', env: { PATH: '/usr/bin' }, resolver: options.resolver ?? fakeResolver(), reader: fakeReader(), runFolders: fakeFolders(releases), resolvePath: async file => file,
    limits: { deadlineMs: 400, graceMs: 20, slotBackstopMs: 200, retryDelayMs: 5, concurrent: 1, ...options.limits }, killGroup: () => undefined,
    observe: event => events.push(event),
    spawn: (program, args) => {
      launches.push([...args]);
      if (options.spawnThrows) throw Object.assign(new Error('nope'), { code: 'ENOENT' });
      const child = new FakeChild(9000 + children.length);
      children.push(child);
      if (args.includes('version')) { child.reply('{"version":"2.2.0"}'); return asChild(child); }
      const step = script.shift() ?? { stdout: EMPTY_LIST };
      if (step.hang) return asChild(child);
      child.reply(step.stdout ?? '', step.code ?? 0, step.delayMs ?? 0);
      return asChild(child);
    },
  });
  const root = fakeRoot('/work/proj');
  const scope = (signal: AbortSignal = new AbortController().signal) => ({ root, store: null, signal });
  const reads = () => launches.filter(args => args[0] === 'list').length;
  return { runner, releases, events, launches, children, scope, root, reads };
}

test('a read that exits non-zero at once with nothing on stdout is started once more, and the second answer is used', async () => {
  const rig = retryRig([{ code: 1 }]);
  assert.deepEqual(ok(await rig.runner.list(rig.scope(), false)), []);
  assert.equal(rig.reads(), 2, 'one retry');
  assert.equal(rig.launches.length, 3, 'the version report and two list launches');
  await rig.runner.drain();
  assert.deepEqual(rig.releases, [true, true, true], 'every run folder was removed');
  assert.deepEqual(rig.events.filter(event => event.kind === 'retry').length, 1);
  const failed = rig.events.filter(event => event.kind === 'failed');
  assert.equal(failed.length, 1);
  assert.deepEqual({ ...failed[0], elapsedMs: 0 }, { kind: 'failed', detail: 'exit', exitCode: 1, elapsedMs: 0, stdoutBytes: 0 });
});

test('the retry also covers the version report, and text that is not JSON counts as no usable reply', async () => {
  const flaky = retryRig([{ code: 1, stdout: 'Error: EBUSY' }]);
  let first = true;
  const probeRig = createCommandRunner({
    platform: 'posix', env: { PATH: '/usr/bin' }, resolver: fakeResolver(), reader: fakeReader(), runFolders: fakeFolders(), resolvePath: async file => file,
    limits: { retryDelayMs: 5 }, killGroup: () => undefined,
    spawn: () => {
      const child = new FakeChild();
      if (first) { first = false; child.reply('', 1); } else child.reply('{"version":"2.2.0"}');
      return asChild(child);
    },
  });
  assert.deepEqual(ok(await probeRig.probe(flaky.root)), { version: '2.2.0' });
  assert.deepEqual(ok(await flaky.runner.list(flaky.scope(), false)), []);
  assert.equal(flaky.reads(), 2);
});

test('a read that fails fast twice fails as command-failed after exactly two launches', async () => {
  const rig = retryRig([{ code: 1 }, { code: 1 }]);
  failedWith(await rig.runner.list(rig.scope(), false), 'command-failed');
  assert.equal(rig.reads(), 2, 'never a third launch');
  await rig.runner.drain();
  assert.deepEqual(rig.releases, [true, true, true]);
  assert.equal(rig.events.filter(event => event.kind === 'retry').length, 1);
  // The next read is a read of its own with its own single retry.
  assert.deepEqual(ok(await rig.runner.list(rig.scope(), false)), []);
  assert.equal(rig.reads(), 3);
});

test('no retry after a deadline stop, an output stop, a request that ended, or a start failure', async () => {
  const hung = retryRig([{ hang: true }], { limits: { deadlineMs: 40 } });
  failedWith(await hung.runner.list(hung.scope(), false), 'command-timed-out');
  assert.equal(hung.reads(), 1);
  for (const child of hung.children) child.finish(1);
  await hung.runner.drain();

  const big = retryRig([{ code: 1, stdout: 'x'.repeat(200) }], { limits: { outputBytes: 50 } });
  failedWith(await big.runner.list(big.scope(), false), 'output-too-large');
  assert.equal(big.reads(), 1);

  const ended = new AbortController();
  const aborted = retryRig([{ hang: true }]);
  const pending = aborted.runner.list(aborted.scope(ended.signal), false);
  await until(() => aborted.reads() === 1);
  ended.abort();
  failedWith(await pending, 'command-timed-out');
  assert.equal(aborted.reads(), 1);
  for (const child of aborted.children) child.finish(1);
  await aborted.runner.drain();

  const thrown = retryRig([], { spawnThrows: true });
  failedWith(await thrown.runner.list(thrown.scope(), false), 'command-failed');
  assert.equal(thrown.launches.length, 1, 'the version report could not start, and nothing was repeated');
});

test('a request that ends during the pause before the retry starts nothing more', async () => {
  const ended = new AbortController();
  const rig = retryRig([{ code: 1 }], { limits: { retryDelayMs: 200 } });
  const pending = rig.runner.list(rig.scope(ended.signal), false);
  await until(() => rig.reads() === 1);
  await sleep(40);
  ended.abort();
  const result = await pending;
  assert.equal(result.ok, false);
  assert.equal(rig.reads(), 1);
  await rig.runner.drain();
});

test('no retry for a refused form, a reply that parsed (an error reply or a plain list) or a failure that was not quick', async () => {
  for (const reason of ['form-not-supported', 'command-not-found'] as const) {
    const rig = retryRig([], { resolver: fakeResolver({ ok: false, reason }) });
    assert.equal((await rig.runner.list(rig.scope(), false)).ok, false);
    assert.deepEqual(rig.launches, [], reason);
  }
  const errorReply = retryRig([{ code: 1, stdout: '{"error":"boom"}' }]);
  failedWith(await errorReply.runner.list(errorReply.scope(), false), 'command-failed');
  assert.equal(errorReply.reads(), 1, 'an exit with a JSON reply is not retried');
  const errorEntry = retryRig([{ code: 0, stdout: '{"changes":[],"status":[{"severity":"error","code":"x","message":"boom"}]}' }]);
  failedWith(await errorEntry.runner.list(errorEntry.scope(), false), 'command-failed');
  assert.equal(errorEntry.reads(), 1, 'an error entry in a reply is not retried');
  const slow = retryRig([{ code: 1, delayMs: 80 }], { limits: { quickFailMs: 30 } });
  failedWith(await slow.runner.list(slow.scope(), false), 'command-failed');
  assert.equal(slow.reads(), 1, 'a failure that took long is not retried');
  await slow.runner.drain();
});
