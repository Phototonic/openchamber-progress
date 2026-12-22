import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawn as nodeSpawn } from 'node:child_process';
import { createCommandRunner, type ChildLike, type RunnerEvent, type SpawnFunction } from '../../service/openspec-cli.ts';
import { createConfinedReader } from '../../service/openspec-root.ts';
import { createRunFolders } from '../../service/openspec-runfolder.ts';
import { OPENSPEC_LIMITS, TESTED_RELEASES, isTestedRelease, type CommandApply, type CommandListRow, type CommandStatus, type ConfinedRoot } from '../../shared/openspec.ts';
import { PINS_DIR, canMakeUnreadable, copyRoot, disposableEnv, prefixLayout, realSearchPath, rootPinSets, snapshotTree, testedReleases } from './openspec-fixture.ts';

// Opt-in: the real installed command, through the runner only. Skipped unless the environment names where the
// command is installed.
//
//   AP_OPENSPEC_REAL_DIRS      folders that hold the command (and, for the Node-script form, the real `node`), joined
//                              with the system's path delimiter. Not set: this file is skipped.
//   AP_OPENSPEC_REAL_REQUIRED  `1` makes a missing command a failure instead of a skip (the native Windows job sets it).
//   AP_OPENSPEC_REAL_RELEASE   when set, the command must report exactly this release.
//   AP_OPENSPEC_REAL_ROOT      a folder that holds one lock-installed prefix per lock folder, named by the release
//                              (`<root>/<release>`, laid out by `installRelease`). When set, the test runs once per lock
//                              folder against that folder's prefix and the real `node` of this process, nothing may be
//                              skipped, a lock folder without an installation fails, and the command must report
//                              exactly the release of its folder. The native Windows job sets it.
//   AP_OPENSPEC_WINDOWS_STANDALONE_ROOT  the CI-verified Windows x64 archives extracted as
//                              `<root>/<release>/openspec.exe`. When set, each tested standalone release must run
//                              directly (without Node or a launcher) and report its own release.
//
// It compares the runner's readings with the pinned replies of the release the command reports, and runs the canary:
// a root whose configuration and project schema carry hook-like keys and templates that would write a marker file if
// anything ran them must be read with no marker and with every file keeping its bytes and times.

const win = process.platform === 'win32';
const dirs = (process.env.AP_OPENSPEC_REAL_DIRS ?? '').split(path.delimiter).filter(Boolean);
const installedRoot = process.env.AP_OPENSPEC_REAL_ROOT;
const standaloneRoot = process.env.AP_OPENSPEC_WINDOWS_STANDALONE_ROOT;
if (standaloneRoot !== undefined) assert.ok(win && process.arch === 'x64', 'standalone fixture requires native Windows x64');
const required = process.env.AP_OPENSPEC_REAL_REQUIRED === '1' || installedRoot !== undefined;
const expectedRelease = process.env.AP_OPENSPEC_REAL_RELEASE;
const skipInstalled = dirs.length === 0 && !required ? 'AP_OPENSPEC_REAL_DIRS is not set (no installed command to run)' : false;

interface Target { label: string; dirs: string[]; release: string | undefined; command?: string; standalone?: boolean; skip?: string | false }
const targets: Target[] = installedRoot !== undefined
  ? testedReleases().map((release) => {
      const layout = prefixLayout(path.join(installedRoot, release));
      return { label: `${release} npm`, dirs: realSearchPath(layout), release, command: layout.command };
    })
  : [{ label: 'installed command', dirs, release: expectedRelease, skip: skipInstalled }];
if (standaloneRoot !== undefined) {
  for (const release of testedReleases()) {
    const bin = path.join(standaloneRoot, release);
    targets.push({ label: `${release} standalone Windows x64`, dirs: [bin], release, command: path.join(bin, 'openspec.exe'), standalone: true });
  }
}

// On Windows the native job runs this file as a separate unprivileged user whose temporary-folder variables still name
// the runner account's profile, which that user cannot read: use a fresh folder under the drive root, as the other native
// files do. Nothing is created when the file is skipped.
function makeScratch(): string {
  if (!win) return mkdtempSync(path.join(realpathSync(tmpdir()), 'openspec-real-'));
  const folder = path.join(path.parse(tmpdir()).root, `agent-progress-openspec-real-${randomUUID()}`);
  mkdirSync(folder);
  return realpathSync.native(folder);
}
const scratch = targets.every(target => target.skip) ? '' : makeScratch();
after(() => { if (scratch) rmSync(scratch, { recursive: true, force: true }); });

const readPin = (release: string, set: string, file: string): { stdout: any } => JSON.parse(readFileSync(path.join(PINS_DIR, release, set, file), 'utf8'));
const underChange = (reported: string, name: string): string => {
  const marker = `/workspace/sample/openspec/changes/${name}/`;
  assert.ok(reported.startsWith(marker), reported);
  return reported.slice(marker.length);
};
const byName = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const expectedList = (stdout: any): CommandListRow[] => stdout.changes.map((c: any) => ({ name: c.name, tasks: { checked: c.completedTasks, total: c.totalTasks } })).sort((a: CommandListRow, b: CommandListRow) => byName(a.name, b.name));
const expectedStatus = (entry: any): CommandStatus => ({
  name: entry.changeName, schema: entry.schemaName ?? null, applyRequires: entry.applyRequires,
  artifacts: entry.artifacts.map((a: any) => ({
    id: a.id, requires: a.requires, status: a.status, missing: a.missingDeps ?? [], outputPattern: a.outputPath,
    files: (entry.artifactPaths?.[a.id]?.existingOutputPaths ?? []).map((p: string) => underChange(p, entry.changeName)).sort(byName),
  })),
});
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
// The runner reports only `command-failed` for a start error, a non-zero exit or an error reply, so a flaky failure on a
// shared runner says nothing about which. This wrapper hands the runner the same child, but reads stderr instead of
// discarding it. Log only byte counts and fixed descriptions: arguments and child output may contain absolute paths.
// The runner may start a command that failed fast with no reply once more. Print failed attempts even if the test passed.
const spawnTrail: string[] = [];
const failedSpawns: string[] = [];
const keep = (line: string): void => { spawnTrail.push(line); if (spawnTrail.length > 12) spawnTrail.shift(); };
const recordingSpawn: SpawnFunction = (program, args, options) => {
  const started = Date.now();
  const child = nodeSpawn(program, [...args], { ...options, stdio: ['ignore', 'pipe', 'pipe'] });
  const stdoutChunks: Buffer[] = [];
  let stdoutBytes = 0;
  child.stdout?.on('data', (chunk: Buffer) => {
    stdoutBytes += chunk.length;
    if (stdoutBytes <= OPENSPEC_LIMITS.commandOutputBytes) stdoutChunks.push(chunk);
    else stdoutChunks.length = 0;
  });
  const stderrPrefix = Buffer.alloc(2048);
  let stderrBytes = 0;
  child.stderr?.on('data', (chunk: Buffer) => {
    if (stderrBytes < stderrPrefix.length) chunk.copy(stderrPrefix, stderrBytes);
    stderrBytes += chunk.length;
  });
  const basename = path.basename(program);
  const executable = /^node(?:js)?(?:\.exe)?$/i.test(basename) ? 'node'
    : /^openspec(?:\.exe)?$/i.test(basename) ? 'openspec' : 'other';
  const commandArgs = executable === 'node' ? args.slice(1) : args;
  let command = 'other';
  switch (commandArgs[0]) {
    case 'list': command = commandArgs.includes('--archived') ? 'list --archived' : 'list'; break;
    case 'version': case 'store': case 'status': case 'instructions': command = commandArgs[0]; break;
  }
  const note = (what: string, failed: boolean): void => {
    const prefix = stderrPrefix.toString('utf8', 0, Math.min(stderrBytes, stderrPrefix.length));
    const stderrKind = stderrBytes === 0 ? 'empty'
      : /\b(?:EACCES|EPERM|EBUSY|ENOENT|ENOTDIR)\b/.test(prefix) ? 'filesystem'
        : /^node:internal\//m.test(prefix) ? 'node-exception'
          : /^\s+at\s/m.test(prefix) ? 'stack-trace' : 'other';
    const elapsed = Date.now() - started;
    // The command prints an error envelope before it exits 1 on purpose. A normal reply, or none with an empty stderr,
    // followed by a non-zero exit is not something its own code produces: look for a stop from outside.
    let reply = stdoutBytes === 0 ? 'none' : 'incomplete';
    if (failed && stdoutChunks.length > 0) {
      try {
        const parsed = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(stdoutChunks)));
        reply = Array.isArray(parsed?.status) && parsed.status.some((entry: any) => entry?.severity === 'error') ? 'error' : 'normal';
      } catch { /* no complete JSON reply */ }
    }
    stdoutChunks.length = 0;
    const output = failed ? `; stdoutBytes=${stdoutBytes}; reply=${reply}` : '';
    const line = `${executable} ${command}: ${what} after ${elapsed} ms; stderrBytes=${stderrBytes}; stderrKind=${stderrKind}${output}`;
    keep(line);
    if (failed) failedSpawns.push(line);
  };
  child.on('error', (error: NodeJS.ErrnoException) => {
    const code = typeof error.code === 'string' && /^E[A-Z]+$/.test(error.code) ? ` ${error.code}` : '';
    note(`start error${code}`, true);
  });
  child.on('close', (code, signal) => note(`exit ${code}${signal === null ? '' : ` signal ${signal}`}`, code !== 0));
  return child as unknown as ChildLike;
};
const observeRunner = (event: RunnerEvent): void => {
  if (event.kind === 'failed' || event.kind === 'retry') keep(`runner: ${JSON.stringify(event)}`);
};
const ok = <T>(result: { ok: boolean }): T => {
  assert.equal(result.ok, true, `${JSON.stringify(result)}\nlast commands:\n${spawnTrail.join('\n')}`);
  return (result as unknown as { value: T }).value;
};

function runner(label: string, searchDirs: readonly string[], standaloneProgram: string | undefined, violations: string[]) {
  const home = path.join(scratch, label, 'disposable');
  const env = disposableEnv(home, searchDirs) as NodeJS.ProcessEnv;
  const state = path.join(scratch, label, 'state');
  mkdirSync(state, { recursive: true, mode: 0o700 });
  const runFolders = createRunFolders({
    environment: win
      ? { platform: 'windows', localAppData: state, protectedFolders: [] }
      : { platform: 'posix', xdgStateHome: state, home: path.join(home, 'home'), protectedFolders: [] },
  });
  const spawn: SpawnFunction = standaloneProgram === undefined ? recordingSpawn : (program, args, options) => {
    if (options.stdio === 'ignore' && path.basename(program).toLowerCase() === 'taskkill.exe') {
      return nodeSpawn(program, [...args], options) as unknown as ChildLike;
    }
    if (program.toLowerCase() !== standaloneProgram.toLowerCase()) violations.push('Did not start the pinned executable itself');
    if (options.shell !== false) violations.push('Started through a shell');
    if (args[0] === undefined || path.isAbsolute(args[0])) violations.push('Did not start with an OpenSpec subcommand');
    return recordingSpawn(program, args, options);
  };
  return { runner: createCommandRunner({ runFolders, env, spawn, observe: observeRunner }), state, reader: createConfinedReader() };
}

async function open(reader: ReturnType<typeof createConfinedReader>, folder: string): Promise<ConfinedRoot> {
  const opened = await reader.open(folder);
  assert.equal(opened.state, 'ready');
  return (opened as { root: ConfinedRoot }).root;
}

const runTarget = async ({ label, dirs: searchDirs, release: expectedRelease, command, standalone }: Target, violations: string[]): Promise<void> => {
  assert.ok(searchDirs.length > 0, 'AP_OPENSPEC_REAL_REQUIRED is set but AP_OPENSPEC_REAL_DIRS is not: the real command must not be skipped');
  if (command !== undefined) assert.ok(existsSync(command), `no installation for ${label}`);
  const { runner: route, state, reader } = runner(label, searchDirs, standalone ? realpathSync.native(command!) : undefined, violations);
  const first = copyRoot('basic', path.join(scratch, label, 'probe'));
  const probed = await route.probe(await open(reader, first.root));
  if (!probed.ok) {
    // An installed release that is not tested is a correct refusal; there is nothing to compare, unless a release was expected.
    assert.equal(expectedRelease, undefined, `the command was refused although ${expectedRelease} was expected: ${JSON.stringify(probed)}`);
    assert.equal(probed.outcome, 'unsupported', JSON.stringify(probed));
    assert.ok(['version-not-tested', 'version-not-plain'].includes((probed as { reason: string }).reason), JSON.stringify(probed));
    first.remove();
    return;
  }
  const release = probed.value.version;
  assert.ok(isTestedRelease(release) && (TESTED_RELEASES as readonly string[]).includes(release));
  if (expectedRelease !== undefined) assert.equal(release, expectedRelease);
  assert.ok(existsSync(path.join(PINS_DIR, release)), `pins exist for ${release}`);

  let compared = 0;
  for (const set of rootPinSets()) {
    if (set.conditions.some(c => c.kind === 'unreadable') && !canMakeUnreadable()) continue;
    const copy = copyRoot(set.root, path.join(scratch, label, 'roots'), set.conditions, set.name);
    try {
      const root = await open(reader, copy.root);
      const scope = { root, store: null, signal: new AbortController().signal };
      const before = snapshotTree(copy.root);
      const list: any = readPin(release, set.name, 'list.json').stdout;
      assert.deepEqual(ok(await route.list(scope, false)), expectedList(list), `${set.name} list`);
      assert.deepEqual(ok(await route.list(scope, true)), expectedList(readPin(release, set.name, 'list-archived.json').stdout), `${set.name} archived list`);
      assert.deepEqual(ok(await route.statusAll(scope)), readPin(release, set.name, 'status-all.json').stdout.changes.map(expectedStatus).sort((a: CommandStatus, b: CommandStatus) => byName(a.name, b.name)), `${set.name} status all`);
      for (const row of list.changes as { name: string }[]) {
        if (!/^[a-z0-9][a-z0-9._-]{0,63}$/.test(row.name)) continue;
        assert.deepEqual(ok(await route.status(scope, row.name)), expectedStatus(readPin(release, set.name, `status-change-${row.name}.json`).stdout), `${set.name} status ${row.name}`);
        assert.deepEqual(ok(await route.apply(scope, row.name)), expectedApply(readPin(release, set.name, `instructions-apply-change-${row.name}.json`).stdout), `${set.name} apply ${row.name}`);
        compared++;
      }
      // Canary: nothing was written, whatever the root's configuration and schema ask for.
      assert.deepEqual([...snapshotTree(copy.root)], [...before], `${set.name} changed on disk`);
      const marker = readdirSync(copy.root, { recursive: true, encoding: 'utf8' }).filter(entry => /CANARY-MARKER/i.test(entry));
      assert.deepEqual(marker, [], `${set.name}: a marker appeared`);
    } finally {
      copy.remove();
    }
  }
  assert.ok(compared >= 10, `compared ${compared} changes`);
  await route.drain();
  // No store is registered in a disposable data home.
  const empty = ok<unknown[]>(await route.stores(await open(reader, first.root)));
  assert.deepEqual(empty, []);
  await route.drain();
  assert.deepEqual(readdirSync(path.join(state, 'agent-progress-runtime', 'runs')), [], 'every run folder was removed');
  first.remove();
};

for (const target of targets) {
  test(`the real command, ${target.label}: replies equal the pins of its release, and the canary finds no marker`, { skip: target.skip }, async (t) => {
    const violations: string[] = [];
    try { await runTarget(target, violations); } finally {
      // A command that failed once and passed on its retry still tells how it failed.
      if (failedSpawns.length > 0) t.diagnostic(`commands that failed during ${target.label} (including any that later passed):\n${failedSpawns.join('\n')}`);
      failedSpawns.length = 0;
      assert.deepEqual(violations, [], 'standalone process starts');
    }
  });
}

test('not verified here: other package managers\' layouts and the reader\'s race on Windows between inspecting a path and opening the file', { todo: 'stated limits of the real-release proof; see the compatibility guide' });
