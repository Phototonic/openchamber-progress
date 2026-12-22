import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn as nodeSpawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import {
  existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, readlinkSync, realpathSync, rmdirSync, rmSync, statSync, writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  ENVIRONMENT_SWITCHES, WINDOWS_PASSED, createCommandRunner,
  type ChildLike, type CommandRunner, type RunnerEvent, type RunnerLimits, type SpawnFunction, type SpawnOptions,
} from '../../service/openspec-cli.ts';
import { createConfinedReader } from '../../service/openspec-root.ts';
import { createRunFolders, type ServiceRunFolder } from '../../service/openspec-runfolder.ts';
import type { CommandResult, ConfinedRoot, ReadScope } from '../../shared/openspec.ts';
import {
  copyRoot, disposableEnv, installStandin, isAlive, killIfAlive, readRecords, snapshotTree, testedReleases,
  type RootCopy, type StandinInstall, type StandinVariant,
} from './openspec-fixture.ts';
import { startedProcesses } from '../fixtures/windows-started-processes.ts';

// Native Windows proof of the OpenSpec command runner. It drives the runner directly (not the wired service) with the
// recording stand-in in its Node-script form, laid out as a global npm installation, through the real resolver, the
// real confined reader, the real run folders and the real `node.exe`, `taskkill.exe` and junctions of the machine.
// It runs on the native Windows job as an unprivileged user and needs no administrator right.
//
// What it proves on a real system:
//   * the Node-script form starts through a real `node.exe` by full path, with an argument list and no shell;
//   * the run folder holds one junction to the root's `openspec` folder, which is created and then removed by the
//     removal rules (the entry only, never what it points to), with the root unchanged in bytes, names and times;
//   * files reported under the junction and under the real folder read alike, also when the run folder is spelled by
//     its 8.3 short name;
//   * a command that started a child is stopped as a tree by the system's own `taskkill`, and no `taskkill` is
//     started for a command that has already exited;
//   * a `.bat`, a foreign `.cmd`, a `node.cmd`, an `.exe` that is not a program, and network and device forms are
//     refused, and nothing is started for them.
// Developed without a local Windows machine: it has been iterated through the native job only.
//
// The separate real-release suite exercises standalone `openspec.exe`.
// Stays unverified (the compatibility guide records it):
// other package managers' layouts, and the reader's race on Windows (a link swapped in between its inspection of a
// path and the opening of the file).

const onWindows = process.platform === 'win32';
const full = process.env.AP_WINDOWS_FULL === '1';
const SKIP_REASON = 'needs native Windows (junctions, a real node.exe and taskkill.exe); the Windows decision logic runs portably in openspec-cli.test.ts and openspec-resolve.test.ts';
// Off Windows the file skips with its reason, except in a full run, where a skip would hide a missing proof: there it fails.
const native = { skip: onWindows || full ? false : SKIP_REASON, timeout: 180_000 };
const requireWindows = (): void => assert.equal(process.platform, 'win32', 'AP_WINDOWS_FULL=1 requires this file to run on native Windows; it must not skip');

const win = path.win32;
const lower = (value: string): string => value.toLowerCase();
const sameFile = (a: string, b: string): boolean => lower(win.normalize(a)) === lower(win.normalize(b));
const sleep = (ms: number): Promise<void> => new Promise(resolve => setTimeout(resolve, ms));
async function until(check: () => boolean, ms = 20_000): Promise<boolean> {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (check()) return true; await sleep(50); }
  return check();
}

// ---------------------------------------------------------------------------------------------
// Scratch space, created lazily so that nothing happens off Windows
// ---------------------------------------------------------------------------------------------

let scratchRoot: string | null = null;
let counter = 0;
const processes = startedProcesses();
function scratch(): string {
  if (scratchRoot === null) {
    // A fresh folder under the drive root, as the other native files do: never an existing shared temporary folder.
    const parent = path.join(path.parse(os.tmpdir()).root, `agent-progress-openspec-${randomUUID()}`);
    mkdirSync(parent);
    scratchRoot = realpathSync.native(parent);
  }
  return scratchRoot;
}
after(() => {
  processes.endAll();
  // Counts only. Ending those ids instead of the handles would have hit another native file's processes.
  if (onWindows) console.log(`OPENSPEC_NATIVE_TRACE ${JSON.stringify({ exitedIdsInUse: processes.reusedIds() })}`);
  if (scratchRoot !== null) rmSync(scratchRoot, { recursive: true, force: true });
});

/** The 8.3 spelling of an existing folder, from the system's own `%~s` expansion. */
function shortSpelling(folder: string): string {
  const shell = process.env.ComSpec ?? win.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'cmd.exe');
  const result = spawnSync(shell, ['/d', '/s', '/c', `"for %I in ("${folder}") do @echo %~sI"`], { windowsVerbatimArguments: true, encoding: 'utf8', windowsHide: true });
  const text = (result.stdout ?? '').trim();
  assert.ok(text.includes('~') && !sameFile(text, folder), `no 8.3 short name for ${folder} (the volume may not generate them): got ${JSON.stringify(text)}, status ${result.status}`);
  assert.ok(sameFile(realpathSync.native(text), folder), `the short spelling ${text} does not name ${folder}`);
  return text;
}

/** A link target as the system spells it, reduced so that two spellings of one folder compare equal. */
function targetKey(value: string): string {
  const plain = value.replace(/^\\\\[?]\\|^\\[?][?]\\/, '').replaceAll('/', '\\');
  return lower(plain.length > 3 ? plain.replace(/[\\/]+$/, '') : plain);
}

// ---------------------------------------------------------------------------------------------
// The rig: the real runner over real folders, with a recorder around the real process start
// ---------------------------------------------------------------------------------------------

interface Started {
  program: string;
  args: string[];
  options: SpawnOptions;
  pid: number | undefined;
  /** The working directory as it was started with (the recorder may spell it differently than the runner did). */
  startedIn: string;
  /** What the run folder held at the moment of the start, and what its `openspec` entry was. */
  entries: string[] | null;
  link: { isLink: boolean; target: string; reachable: string[] } | null;
}

interface RigOptions {
  variant?: StandinVariant;
  childStdio?: 'inherit' | 'ignore';
  /** The search path folders, given the installation; default the installation's launcher folder and the real `node.exe` folder. */
  searchDirs?: (install: StandinInstall) => string[];
  /** Give the run folders' parent in its 8.3 spelling, and start every command in that spelling of its folder. */
  shortState?: boolean;
  limits?: Partial<RunnerLimits>;
}

interface Rig {
  dir: string; install: StandinInstall; record: string; state: string; runsDir: string; env: Record<string, string>;
  runner: CommandRunner; started: Started[]; events: RunnerEvent[];
  addRoot(set: string): Promise<{ copy: RootCopy; root: ConfinedRoot }>;
  setVariant(variant: StandinVariant): void;
  scope(root: ConfinedRoot, signal?: AbortSignal): ReadScope;
  taskkills(): Started[];
}

const isNodeProgram = (program: string): boolean => lower(win.basename(program)) === 'node.exe';

function rig(options: RigOptions = {}): Rig {
  const dir = path.join(scratch(), `r${++counter}`);
  mkdirSync(dir, { recursive: true });
  const record = path.join(dir, 'record.jsonl');
  const install = installStandin({ prefix: path.join(dir, 'prefix'), record, release: testedReleases()[0], variant: options.variant, childStdio: options.childStdio });
  const state = path.join(dir, 'state-with-a-long-folder-name');
  mkdirSync(state);
  const stateSpelling = options.shortState ? shortSpelling(state) : state;
  const searchDirs = options.searchDirs ? options.searchDirs(install) : [install.searchDir, path.dirname(process.execPath)];
  const env = disposableEnv(path.join(dir, 'home'), searchDirs);
  const reader = createConfinedReader();
  const runFolders = createRunFolders({ environment: { platform: 'windows', localAppData: stateSpelling, protectedFolders: [] } });
  const started: Started[] = [];
  const events: RunnerEvent[] = [];

  const spawn: SpawnFunction = (program, args, spawnOptions) => {
    const entry: Started = { program, args: [...args], options: spawnOptions, pid: undefined, startedIn: spawnOptions.cwd, entries: null, link: null };
    try {
      entry.entries = readdirSync(spawnOptions.cwd).sort();
      if (entry.entries.includes('openspec')) {
        const link = path.join(spawnOptions.cwd, 'openspec');
        entry.link = { isLink: lstatSync(link).isSymbolicLink(), target: readlinkSync(link), reachable: readdirSync(link).sort() };
      }
    } catch { /* not a run folder (the system folder of taskkill) */ }
    // The run folder is spelled by its short name for the command, when asked: the same folder, another spelling.
    if (options.shortState && isNodeProgram(program)) entry.startedIn = win.join(stateSpelling, win.relative(state, spawnOptions.cwd));
    const child = nodeSpawn(program, [...args], { ...spawnOptions, cwd: entry.startedIn });
    entry.pid = child.pid;
    processes.add(child);
    started.push(entry);
    return child as unknown as ChildLike;
  };

  const runner = createCommandRunner({
    runFolders, reader, env: env as NodeJS.ProcessEnv, spawn, limits: options.limits, observe: event => { events.push(event); },
  });
  const config = (): any => JSON.parse(readFileSync(install.configPath, 'utf8'));
  const write = (value: unknown): void => writeFileSync(install.configPath, `${JSON.stringify(value)}\n`);
  return {
    dir, install, record, state, runsDir: path.join(state, 'agent-progress-runtime', 'runs'), env, runner, started, events,
    async addRoot(set) {
      const copy = copyRoot(set, path.join(dir, 'roots'), [], set);
      const opened = await reader.open(copy.root);
      assert.equal(opened.state, 'ready', `the root copy did not open: ${JSON.stringify(opened)}`);
      const root = (opened as { root: ConfinedRoot }).root;
      // The stand-in finds its pinned reply by the root the junction resolves to: the root's canonical form.
      const c = config();
      c.roots[root.facts.canonicalPath] = set;
      c.roots[copy.realRoot] = set;
      write(c);
      return { copy, root };
    },
    setVariant(variant) { const c = config(); c.variant = variant; write(c); },
    scope: (root, signal) => ({ root, store: null, signal: signal ?? new AbortController().signal }),
    taskkills: () => started.filter(entry => lower(win.basename(entry.program)) === 'taskkill.exe'),
  };
}

function ok<T>(result: CommandResult<T> | { ok: boolean }): T {
  assert.equal(result.ok, true, JSON.stringify(result));
  return (result as { ok: true; value: T }).value;
}
const refusedWith = (result: unknown, reason: string, label: string): void => {
  const r = result as { ok: boolean; outcome?: string; reason?: string };
  assert.deepEqual({ ok: r.ok, outcome: r.outcome, reason: r.reason }, { ok: false, outcome: 'unsupported', reason }, label);
};

// ---------------------------------------------------------------------------------------------
// The Node-script form through a real node.exe
// ---------------------------------------------------------------------------------------------

test('the Node-script stand-in is started through the real node.exe by full path, with an argument list, no shell and nothing else', native, async () => {
  requireWindows();
  const r = rig();
  const { copy, root } = await r.addRoot('custom-schema');
  const probed = ok<{ version: string }>(await r.runner.probe(root));
  assert.equal(probed.version, testedReleases()[0]);
  const list = ok<{ name: string }[]>(await r.runner.list(r.scope(root), false));
  assert.deepEqual(list.map(row => row.name), ['add-export'], 'the stand-in answered with the pinned list of the root');
  await r.runner.drain();

  const nodeExe = realpathSync.native(process.execPath);
  assert.equal(r.started.length, 2, `exactly the version report and the list were started: ${JSON.stringify(r.started.map(s => [s.program, s.args]))}`);
  for (const call of r.started) {
    assert.ok(sameFile(call.program, nodeExe), `started ${call.program}, not the node.exe ${nodeExe}`);
    assert.equal(lower(win.basename(call.program)), 'node.exe');
    assert.ok(sameFile(call.args[0]!, r.install.scriptPath), `the first argument is ${call.args[0]}, not the installation's script ${r.install.scriptPath}`);
    assert.equal(call.options.shell, false);
    assert.equal(call.options.windowsHide, true);
    assert.equal('windowsVerbatimArguments' in call.options, false);
    assert.deepEqual(call.options.stdio, ['ignore', 'pipe', 'ignore']);
    assert.ok(call.pid !== undefined && call.pid > 0, 'the process started');
  }
  assert.deepEqual(r.started.map(call => call.args.slice(1)), [['version', '--json'], ['list', '--json']]);

  // The stand-in itself ran, as a Node script started by that process, with the arguments it was given.
  const records = readRecords(r.record);
  assert.deepEqual(records.map(item => item.argv), [['version', '--json'], ['list', '--json']]);
  assert.deepEqual(records.map(item => item.pid), r.started.map(call => call.pid), 'the process that ran the script is the one that was started (no shell in between)');

  // The environment the runner gave is the allowlist and nothing else. The system adds a few session variables of its own
  // to a process of another logon, so those are the only ones the command may see beyond what it was given.
  const allowed = new Set([...WINDOWS_PASSED, 'Path', ...Object.keys(ENVIRONMENT_SWITCHES)].map(lower));
  const addedBySystem = new Set(['logonserver', 'userdomain', 'username']);
  for (const call of r.started) assert.deepEqual(Object.keys(call.options.env).filter(name => !allowed.has(lower(name))), [], 'the runner gave variables outside the allowlist');
  for (const item of records) {
    const seen = Object.keys(item.env).filter(name => !name.startsWith('=') && !allowed.has(lower(name)));
    assert.deepEqual(seen.filter(name => !addedBySystem.has(lower(name))), [], 'variables outside the allowlist reached the command');
    assert.equal(item.env.OPENSPEC_TELEMETRY, '0');
  }
  copy.remove();
});

// ---------------------------------------------------------------------------------------------
// The junction and its removal
// ---------------------------------------------------------------------------------------------

test('the run folder holds one junction to the root\'s openspec folder, removed by the removal rules, and the root is unchanged', native, async () => {
  requireWindows();
  const r = rig();
  const { copy, root } = await r.addRoot('custom-schema');
  const base = root.facts.confinementBase;
  const before = snapshotTree(copy.root);
  const rootTimes = [statSync(copy.root).mtimeMs, statSync(base).mtimeMs];

  ok(await r.runner.probe(root));
  const list = ok<unknown[]>(await r.runner.list(r.scope(root), false));
  assert.equal(list.length, 1);
  await r.runner.drain();

  // At the moment of each start: the version report in a folder holding nothing, the list in one holding only the junction.
  const [version, listing] = r.started;
  assert.deepEqual(version!.entries, [], 'the version report starts in an empty run folder');
  assert.equal(version!.link, null);
  assert.deepEqual(listing!.entries, ['openspec'], 'the list starts in a run folder holding only the link');
  assert.equal(listing!.link!.isLink, true, 'lstat says the entry is a link (a junction)');
  assert.equal(targetKey(listing!.link!.target), targetKey(base), `the junction points to ${listing!.link!.target}, not ${base}`);
  assert.deepEqual(listing!.link!.reachable, readdirSync(base).sort(), 'the junction leads to the root\'s openspec folder');
  assert.equal(lower(win.dirname(listing!.options.cwd)), lower(r.runsDir), 'the run folder lies in the dedicated parent');

  // Afterwards: released with the link removed, no run folder left, the target and the root untouched.
  const releases = r.events.filter(event => event.kind === 'release');
  assert.deepEqual(releases, [{ kind: 'release', removed: true, diagnostic: null }, { kind: 'release', removed: true, diagnostic: null }]);
  assert.deepEqual(readdirSync(r.runsDir), []);
  assert.equal(existsSync(base), true, 'the removal did not follow the junction');
  assert.deepEqual([...snapshotTree(copy.root)], [...before], 'the root changed in bytes, names or times');
  assert.deepEqual([statSync(copy.root).mtimeMs, statSync(base).mtimeMs], rootTimes);
  copy.remove();
});

test('the run folder module on a real file system: nothing is removed before the exit, an unexpected entry is left as found, a leftover goes', native, async () => {
  requireWindows();
  const r = rig();
  const { copy, root } = await r.addRoot('basic');
  const base = root.facts.confinementBase;
  const before = snapshotTree(copy.root);
  const environment = { platform: 'windows' as const, localAppData: r.state, protectedFolders: [] };
  const folders = createRunFolders({ environment });
  const intact = (label: string): void => {
    assert.equal(existsSync(base), true, `${label}: the target is gone`);
    assert.deepEqual([...snapshotTree(copy.root)], [...before], `${label}: the root changed`);
  };
  const acquire = async (): Promise<ServiceRunFolder> => {
    const got = await folders.acquire({ link: root, readFor: root });
    assert.equal(got.ok, true, JSON.stringify(got));
    return (got as { ok: true; run: ServiceRunFolder }).run;
  };

  // Before the exit is reported nothing is removed.
  const first = await acquire();
  const link = path.join(first.directory, 'openspec');
  assert.equal(lstatSync(link).isSymbolicLink(), true);
  assert.deepEqual(await first.release(false), { removed: false, diagnostic: 'not-exited' });
  assert.equal(lstatSync(link).isSymbolicLink(), true, 'the link stays until the exit is reported');
  assert.equal(await first.unchanged(), true);
  assert.deepEqual(await first.release(true), { removed: true, diagnostic: null });
  assert.equal(existsSync(first.directory), false);
  intact('after a normal release');

  // A real folder standing where the link was is never removed.
  const swapped = await acquire();
  rmdirSync(path.join(swapped.directory, 'openspec'));
  mkdirSync(path.join(swapped.directory, 'openspec'));
  writeFileSync(path.join(swapped.directory, 'openspec', 'note.txt'), 'kept');
  assert.deepEqual(await swapped.release(true), { removed: false, diagnostic: 'entry-not-run-link' });
  assert.equal(readFileSync(path.join(swapped.directory, 'openspec', 'note.txt'), 'utf8'), 'kept');
  rmSync(swapped.directory, { recursive: true, force: true });

  // An extra entry keeps the link too, and the link's target stays.
  const extra = await acquire();
  writeFileSync(path.join(extra.directory, 'extra.txt'), 'kept');
  assert.deepEqual(await extra.release(true), { removed: false, diagnostic: 'extra-entries' });
  assert.equal(lstatSync(path.join(extra.directory, 'openspec')).isSymbolicLink(), true);
  intact('after a release refused for an extra entry');
  rmSync(path.join(extra.directory, 'extra.txt'));
  assert.deepEqual(await extra.release(true), { removed: true, diagnostic: null });
  intact('after the extra entry was taken away');

  // A leftover of an earlier service run: the junction goes as a link, the folder after it, the target stays.
  const left = await acquire();
  const later = createRunFolders({ environment, now: () => Date.now() + 365 * 24 * 3600 * 1000 });
  assert.deepEqual(await later.clearLeftovers(), { state: 'examined', cleared: 1, left: [] });
  assert.equal(existsSync(left.directory), false);
  intact('after clearing a leftover');
  assert.deepEqual(readdirSync(r.runsDir), []);
  copy.remove();
});

// ---------------------------------------------------------------------------------------------
// Reported paths: the junction, the real folder and a short name
// ---------------------------------------------------------------------------------------------

test('files reported under the junction and under the real folder read alike, with the run folder spelled by its short name too', native, async () => {
  requireWindows();
  const readings: { label: string; reading: unknown }[] = [];
  for (const variant of ['normal', 'link-form'] as const) {
    for (const shortState of [false, true]) {
      const label = `${variant}, run folder ${shortState ? 'short' : 'long'} name`;
      const r = rig({ variant, shortState });
      const { copy, root } = await r.addRoot('custom-schema');
      const scope = r.scope(root);
      const reading = [
        ok(await r.runner.list(scope, false)), ok(await r.runner.statusAll(scope)),
        ok(await r.runner.status(scope, 'add-export')), ok(await r.runner.apply(scope, 'add-export')),
      ];
      await r.runner.drain();
      // The command really saw the spelling this case is about, or the case would prove nothing.
      const cwds = readRecords(r.record).map(item => item.cwd);
      assert.equal(cwds.length, 5, `${label}: version report and four reads`);
      // The same folder the runner made, as the command saw it (the folders are gone by now, so by name).
      const made = r.started.filter(call => isNodeProgram(call.program)).map(call => call.options.cwd);
      assert.equal(made.length, cwds.length, label);
      cwds.forEach((cwd, index) => {
        assert.equal(cwd.includes('~'), shortState, `${label}: the command's working directory is ${cwd}`);
        assert.equal(lower(win.basename(cwd)), lower(win.basename(made[index]!)), `${label}: ${cwd} is not the run folder ${made[index]}`);
        assert.equal(lower(win.dirname(made[index]!)), lower(r.runsDir), `${label}: the run folder is in the dedicated parent`);
      });
      assert.deepEqual(readdirSync(r.runsDir), [], `${label}: run folders were removed`);
      readings.push({ label, reading });
      copy.remove();
    }
  }
  const [first, ...rest] = readings;
  for (const other of rest) assert.deepEqual(other.reading, first!.reading, `${other.label} reads differently from ${first!.label}`);
  // The reading is real, not empty.
  const [list, all, status, apply] = first!.reading as [any[], any[], any, any];
  assert.deepEqual(list.map(row => row.name), ['add-export']);
  assert.deepEqual(all.map(entry => entry.name), ['add-export']);
  assert.deepEqual(status.artifacts.find((artifact: any) => artifact.outputPattern === 'tasks/*.md').files, ['tasks/01-core.md', 'tasks/02-interface.md', 'tasks/03-docs.md']);
  assert.deepEqual(apply.trackedFiles, ['tasks/01-core.md', 'tasks/02-interface.md', 'tasks/03-docs.md']);
});

// ---------------------------------------------------------------------------------------------
// Stopping a tree
// ---------------------------------------------------------------------------------------------

for (const childStdio of ['ignore', 'inherit'] as const) {
  test(`a command that started a child is stopped as a tree by the system's taskkill (child ${childStdio === 'inherit' ? 'holds the output pipe' : 'detached from it'})`, native, async () => {
    requireWindows();
    const r = rig({ childStdio, limits: { deadlineMs: 120_000, taskkillDeadlineMs: 20_000 } });
    const { copy, root } = await r.addRoot('basic');
    ok(await r.runner.probe(root));
    r.setVariant('child');
    const controller = new AbortController();
    const pending = r.runner.list(r.scope(root, controller.signal), false);
    let parent: number | undefined, child: number | undefined;
    try {
      assert.equal(await until(() => readRecords(r.record).some(item => item.childPid !== undefined)), true, 'the stand-in started its child');
      const records = readRecords(r.record).filter(item => item.argv[0] === 'list');
      parent = records[0]!.pid;
      child = records.find(item => item.childPid !== undefined)!.childPid!;
      assert.equal(isAlive(parent), true);
      assert.equal(isAlive(child), true);

      controller.abort();
      const result = await pending;
      assert.deepEqual(result, { ok: false, outcome: 'failed', reason: 'command-timed-out' });
      await r.runner.drain();

      assert.deepEqual(r.events.filter(event => event.kind === 'stop'), [{ kind: 'stop', how: 'tree', cause: 'request' }], `events: ${JSON.stringify(r.events)}`);
      const killers = r.taskkills();
      assert.equal(killers.length, 1, 'one taskkill for the one command');
      const systemRoot = r.env.SystemRoot!;
      assert.ok(sameFile(killers[0]!.program, win.join(systemRoot, 'System32', 'taskkill.exe')), `started ${killers[0]!.program}`);
      assert.deepEqual(killers[0]!.args, ['/T', '/F', '/PID', String(parent)]);
      assert.equal(killers[0]!.options.shell, false);
      assert.ok(sameFile(killers[0]!.options.cwd, win.join(systemRoot, 'System32')));
      assert.deepEqual(Object.keys(killers[0]!.options.env), ['SystemRoot']);
      assert.equal(parent, r.started.find(call => call.args.includes('list'))!.pid, 'taskkill got the id of the process the runner started');

      assert.equal(await until(() => !isAlive(parent!)), true, 'the command process is gone');
      assert.equal(await until(() => !isAlive(child!)), true, 'the child it started is gone too');
      child = undefined; // Its id may belong to another process from here on.
      assert.deepEqual(readdirSync(r.runsDir), [], 'the run folder was removed after the exit');
    } finally {
      processes.endAll();
      killIfAlive(child);
      copy.remove();
    }
  });
}

test('no taskkill is started for a command that has exited, whether it succeeded or failed', native, async () => {
  requireWindows();
  const r = rig();
  const { copy, root } = await r.addRoot('basic');
  const scope = r.scope(root);
  ok(await r.runner.probe(root));
  ok(await r.runner.list(scope, false));
  ok(await r.runner.statusAll(scope));
  for (const variant of ['fail', 'error-json'] as const) {
    r.setVariant(variant);
    assert.deepEqual(await r.runner.list(scope, false), { ok: false, outcome: 'failed', reason: 'command-failed' }, variant);
  }
  await r.runner.drain();
  assert.ok(r.started.length >= 5, 'the commands were started');
  assert.deepEqual(r.taskkills().map(call => call.args), [], 'taskkill was started');
  assert.deepEqual(r.events.filter(event => event.kind === 'stop'), []);
  assert.deepEqual(readdirSync(r.runsDir), []);
  copy.remove();
});

// ---------------------------------------------------------------------------------------------
// Refused forms
// ---------------------------------------------------------------------------------------------

/** A launcher that would leave a trace if anything started it. */
const marking = (marker: string): string => `@ECHO off\r\nECHO started> "${marker}"\r\nEXIT /B 1\r\n`;

for (const form of ['bat', 'foreign-cmd', 'node-cmd', 'text-exe'] as const) {
  test(`a ${form} form is refused and nothing is started`, native, async () => {
    requireWindows();
    const nodeDir = path.dirname(process.execPath);
    const folder = path.join(scratch(), `form-${++counter}`);
    mkdirSync(folder, { recursive: true });
    const marker = path.join(folder, 'started.txt');
    let searchDirs: (install: StandinInstall) => string[];
    switch (form) {
      case 'bat': writeFileSync(path.join(folder, 'openspec.bat'), marking(marker)); searchDirs = () => [folder, nodeDir]; break;
      case 'foreign-cmd': writeFileSync(path.join(folder, 'openspec.cmd'), marking(marker)); searchDirs = () => [folder, nodeDir]; break;
      case 'text-exe': writeFileSync(path.join(folder, 'openspec.exe'), 'This is text, not a program.\r\n'); searchDirs = () => [folder, nodeDir]; break;
      case 'node-cmd':
        // A good installation, but the first `node` on the search path is a launcher, ahead of the real node.exe.
        writeFileSync(path.join(folder, 'node.cmd'), marking(marker));
        searchDirs = install => [install.searchDir, folder, nodeDir];
        break;
    }
    if (form === 'node-cmd') {
      // Control: the same installation with only the real node.exe on the path is used.
      const control = rig({ searchDirs: install => [install.searchDir, nodeDir] });
      const controlRoot = await control.addRoot('basic');
      ok(await control.runner.probe(controlRoot.root));
      await control.runner.drain();
      controlRoot.copy.remove();
    }
    const r = rig({ searchDirs });
    const { copy, root } = await r.addRoot('basic');
    refusedWith(await r.runner.probe(root), 'form-not-supported', form);
    refusedWith(await r.runner.list(r.scope(root), false), 'form-not-supported', `${form} list`);
    await r.runner.drain();
    assert.deepEqual(r.started.map(call => call.program), [], `${form}: something was started`);
    assert.equal(existsSync(marker), false, `${form}: the launcher ran`);
    copy.remove();
  });
}

/** The other spellings of one local folder: device and network forms. */
function foreignForms(folder: string): string[] {
  const drive = folder[0]!;
  const rest = folder.slice(2);
  return [
    `\\\\?\\${folder}`, `\\\\.\\${folder}`, `//?/${folder.replaceAll('\\', '/')}`,
    `\\\\localhost\\${drive}$${rest}`, `\\\\?\\UNC\\localhost\\${drive}$${rest}`, `//localhost/${drive}$${rest.replaceAll('\\', '/')}`,
  ];
}

test('network and device forms of the search path and of the folders are refused, and the same installation by its plain name is used', native, async () => {
  requireWindows();
  const nodeDir = path.dirname(process.execPath);
  // Control: the installation named plainly is found and used.
  const plain = rig();
  const control = await plain.addRoot('basic');
  ok(await plain.runner.probe(control.root));
  await plain.runner.drain();

  // The same kind of installation, reachable on the search path only by a device or network spelling.
  const count = foreignForms(plain.install.searchDir).length;
  for (let index = 0; index < count; index++) {
    const r = rig({ searchDirs: install => [foreignForms(install.searchDir)[index]!, nodeDir] });
    const { copy, root } = await r.addRoot('basic');
    refusedWith(await r.runner.probe(root), 'command-not-found', `search path entry ${foreignForms(r.install.searchDir)[index]}`);
    assert.deepEqual(r.started, [], `search path entry ${index}: something was started`);
    copy.remove();
  }

  // A root named in a network or device form is not opened; nor is a run folder parent in one.
  const reader = createConfinedReader();
  for (const form of foreignForms(control.copy.root)) assert.deepEqual(await reader.open(form), { state: 'invalid' }, `root ${form}`);
  const opened = await reader.open(control.copy.root);
  assert.equal(opened.state, 'ready');
  const open = (opened as { root: ConfinedRoot }).root;
  for (const form of foreignForms(plain.state)) {
    const folders = createRunFolders({ environment: { platform: 'windows', localAppData: form, protectedFolders: [] } });
    assert.deepEqual(await folders.acquire({ link: open, readFor: open }), { ok: false, reason: 'runtime-folder-unusable' }, `run folder parent ${form}`);
  }
  control.copy.remove();
});

test('not verified here: other package managers\' layouts and the reader\'s race on Windows between inspecting a path and opening the file', { todo: 'stated limits of the native proof; see the compatibility guide' });
