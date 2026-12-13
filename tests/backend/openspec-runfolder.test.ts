import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  chmodSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, realpathSync, renameSync, rmSync,
  symlinkSync, unlinkSync, lutimesSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createConfinedReader } from '../../service/openspec-root.ts';
import {
  createRunFolders, nodeRunFs, runtimeEnvironmentFromProcess, type RunFs, type RunFoldersOptions, type RunStat, type ServiceRunFolder,
} from '../../service/openspec-runfolder.ts';
import {
  RUNTIME_FOLDER, RUN_FOLDER_CLEAR_AFTER_MS, isRunFolderName, type ConfinedRoot, type RunFolderClearResult, type RuntimeEnvironment,
} from '../../shared/openspec.ts';

// Run folders are the one place where this design could alter a worktree, so every rule has a case here that
// fails without it. Real-folder cases run on POSIX systems; the Windows rules run everywhere against an
// in-memory dialect. Nothing here touches the real state folder: every service gets a temporary state base.

const posix = process.platform !== 'win32';
const skipWindows = posix ? false : 'the case needs a POSIX file system';
const scratch = mkdtempSync(path.join(realpathSync(tmpdir()), 'openspec-runfolder-'));
after(() => rmSync(scratch, { recursive: true, force: true }));
let counter = 0;
const unique = (prefix: string): string => path.join(scratch, `${prefix}-${++counter}`);

// ---------------------------------------------------------------------------------------------
// Real-folder helpers
// ---------------------------------------------------------------------------------------------

/** A project folder with an `openspec` folder of synthetic files. */
function project(): string {
  const dir = unique('project');
  mkdirSync(path.join(dir, 'openspec', 'changes', 'add-export'), { recursive: true });
  writeFileSync(path.join(dir, 'openspec', 'config.yaml'), 'schema: spec-driven\n');
  writeFileSync(path.join(dir, 'openspec', 'changes', 'add-export', 'proposal.md'), '# Add export\n');
  writeFileSync(path.join(dir, 'openspec', 'changes', 'add-export', 'tasks.md'), '- [ ] 1.1 Write it\n');
  writeFileSync(path.join(dir, 'package.json'), '{}\n');
  return dir;
}
const reader = createConfinedReader();
async function openRoot(dir: string): Promise<ConfinedRoot> {
  const opened = await reader.open(dir);
  assert.equal(opened.state, 'ready');
  return (opened as { root: ConfinedRoot }).root;
}
const stateBase = (): string => { const dir = unique('state'); mkdirSync(dir, { mode: 0o700 }); return dir; };
const posixEnv = (base: string, extra: Partial<RuntimeEnvironment> = {}): RuntimeEnvironment => ({ platform: 'posix', xdgStateHome: base, protectedFolders: [], ...extra });

/** Names, kinds, sizes, modification times (to the nanosecond) and content hashes of everything below `dir`, and of `dir`. */
function snapshot(dir: string): string[] {
  const out: string[] = [];
  const visit = (file: string, relative: string): void => {
    const s = lstatSync(file, { bigint: true });
    const kind = s.isSymbolicLink() ? 'link' : s.isDirectory() ? 'directory' : 'file';
    const content = kind === 'file' ? createHash('sha256').update(readFileSync(file)).digest('hex') : kind === 'link' ? readlinkSync(file) : '';
    out.push(`${relative}|${kind}|${s.size}|${s.mtimeNs}|${content}`);
    if (kind === 'directory') for (const name of readdirSync(file).sort()) visit(path.join(file, name), `${relative}/${name}`);
  };
  visit(dir, '.');
  return out;
}

/** The system's file system with every call recorded and optional faults per operation. */
interface Spied extends RunFs { ops: string[]; calls(op: string): string[] }
function spied(hooks: Partial<Record<keyof RunFs, (...args: any[]) => unknown>> = {}, over: Partial<{ uid: number | null }> = {}): Spied {
  const real = nodeRunFs();
  const ops: string[] = [];
  const wrap = (name: keyof RunFs) => async (...args: any[]) => {
    ops.push(`${name}:${String(args[0])}`);
    const hook = hooks[name];
    if (hook) return hook(...args, () => (real as any)[name](...args));
    return (real as any)[name](...args);
  };
  return {
    flavor: real.flavor, uid: over.uid === undefined ? real.uid : over.uid,
    lstat: wrap('lstat'), realpath: wrap('realpath'), realpathPlain: wrap('realpathPlain'), mkdir: wrap('mkdir'),
    makeLink: wrap('makeLink'), readlink: wrap('readlink'), unlink: wrap('unlink'), rmdir: wrap('rmdir'), readdir: wrap('readdir'),
    ops, calls: op => ops.filter(o => o.startsWith(`${op}:`)).map(o => o.slice(op.length + 1)),
  };
}
const fault = (code: string): Error => Object.assign(new Error(code), { code });

/** Waits no time but lets timers run, so a loop that never ends can still be stopped. */
const instant = (): Promise<void> => new Promise(resolve => setImmediate(resolve));
function service(env: RuntimeEnvironment, extra: Partial<RunFoldersOptions> = {}) {
  return createRunFolders({ environment: env, sleep: instant, ...extra });
}
async function acquired(folders: ReturnType<typeof service>, link: ConfinedRoot | null, readFor: ConfinedRoot): Promise<ServiceRunFolder> {
  const result = await folders.acquire({ link, readFor });
  assert.equal(result.ok, true, JSON.stringify(result));
  return (result as { run: ServiceRunFolder }).run;
}
const runsOf = (base: string): string => path.join(base, RUNTIME_FOLDER.name, RUNTIME_FOLDER.runsName);
const modeOf = (file: string): number => lstatSync(file).mode & 0o777;
const OLD_MS = RUN_FOLDER_CLEAR_AFTER_MS + 3_600_000;
const age = (file: string, ms: number): void => { const t = new Date(Date.now() - ms); lutimesSync(file, t, t); };
const hex = (n: number): string => n.toString(16).padStart(32, '0');

/** A leftover run folder of an earlier service run: `entries` maps names to a link target, 'dir', or file text. */
function plant(runs: string, name: string, entries: Record<string, { link: string } | { dir: string } | { file: string }>, ageMs = OLD_MS): string {
  mkdirSync(runs, { recursive: true, mode: 0o700 });
  const dir = path.join(runs, name);
  mkdirSync(dir, { mode: 0o700 });
  for (const [entry, what] of Object.entries(entries)) {
    const file = path.join(dir, entry);
    if ('link' in what) symlinkSync(what.link, file, 'dir');
    else if ('dir' in what) { mkdirSync(file); writeFileSync(path.join(file, 'precious.md'), what.dir); }
    else writeFileSync(file, what.file);
  }
  age(dir, ageMs);
  return dir;
}

// ---------------------------------------------------------------------------------------------
// Location, lazy creation, modes
// ---------------------------------------------------------------------------------------------

test('nothing is created until the first command read asks for a run folder', { skip: skipWindows }, async () => {
  const base = stateBase();
  const folders = service(posixEnv(base));
  assert.deepEqual(await folders.clearLeftovers(), { state: 'absent', cleared: 0, left: [] });
  assert.deepEqual(readdirSync(base), [], 'constructing and clearing create nothing');
  const root = await openRoot(project());
  await acquired(folders, null, root);
  assert.deepEqual(readdirSync(runsOf(base)).length, 1);

  // The default place under the home folder is also made only then.
  const home = unique('home');
  mkdirSync(home);
  const byHome = service({ platform: 'posix', home, protectedFolders: [] });
  await byHome.clearLeftovers();
  assert.deepEqual(readdirSync(home), []);
  await acquired(byHome, null, root);
  assert.equal(readdirSync(runsOf(path.join(home, '.local', 'state'))).length, 1);
});

test('the runtime folder, its parent and every run folder are for the owner only, whatever the umask', { skip: skipWindows }, async () => {
  const home = unique('home');
  mkdirSync(home);
  const root = await openRoot(project());
  const previous = process.umask(0);
  try {
    const run = await acquired(service({ platform: 'posix', home, protectedFolders: [] }), root, root);
    const state = path.join(home, '.local', 'state');
    for (const folder of [path.join(home, '.local'), state, path.join(state, RUNTIME_FOLDER.name), runsOf(state), run.directory]) {
      assert.equal(modeOf(folder), 0o700, folder);
    }
  } finally { process.umask(previous); }
});

test('a run folder is new, random, resolved and holds only the link, or nothing', { skip: skipWindows }, async () => {
  const real = stateBase();
  const alias = unique('alias');
  symlinkSync(real, alias, 'dir');
  const dir = project();
  const root = await openRoot(dir);
  const folders = service(posixEnv(alias));
  const a = await acquired(folders, root, root);
  const b = await acquired(folders, root, root);
  const empty = await acquired(folders, null, root);
  assert.notEqual(a.directory, b.directory);
  for (const run of [a, b, empty]) {
    assert.equal(isRunFolderName(path.basename(run.directory)), true);
    assert.equal(run.directory, realpathSync(run.directory), 'the working directory is the resolved folder');
    assert.equal(path.dirname(run.directory), runsOf(real));
  }
  assert.deepEqual(readdirSync(a.directory), ['openspec']);
  assert.equal(lstatSync(path.join(a.directory, 'openspec')).isSymbolicLink(), true);
  assert.equal(readlinkSync(path.join(a.directory, 'openspec')), root.facts.confinementBase);
  assert.equal(realpathSync(path.join(a.directory, 'openspec')), path.join(realpathSync(dir), 'openspec'));
  assert.deepEqual(readdirSync(empty.directory), []);
  assert.deepEqual(empty.linkSpellings, []);
  // The link is known in the spelling it was created under (through the alias) and as resolved.
  assert.deepEqual([...a.linkSpellings].sort(), [path.join(alias, RUNTIME_FOLDER.name, RUNTIME_FOLDER.runsName, path.basename(a.directory), 'openspec'), path.join(a.directory, 'openspec')].sort());
  // Names are random: a collision with an existing folder is never reused.
  const taken = path.join(runsOf(real), hex(7));
  mkdirSync(taken, { mode: 0o700 });
  writeFileSync(path.join(taken, 'mine.txt'), 'kept');
  const draws = [hex(7), hex(7), hex(8)].map(text => Buffer.from(text, 'hex'));
  const forced = await acquired(service(posixEnv(alias), { random: () => draws.shift()! }), null, root);
  assert.equal(path.basename(forced.directory), hex(8));
  assert.equal(readFileSync(path.join(taken, 'mine.txt'), 'utf8'), 'kept');
});

test('a parent or runtime folder that is a link is refused and its target is left alone', { skip: skipWindows }, async () => {
  const root = await openRoot(project());
  for (const which of ['runs', 'runtime'] as const) {
    const base = stateBase();
    const decoy = unique('decoy');
    mkdirSync(decoy, { mode: 0o700 });
    if (which === 'runs') {
      mkdirSync(path.join(base, RUNTIME_FOLDER.name), { mode: 0o700 });
      symlinkSync(decoy, runsOf(base), 'dir');
    } else symlinkSync(decoy, path.join(base, RUNTIME_FOLDER.name), 'dir');
    const result = await service(posixEnv(base)).acquire({ link: null, readFor: root });
    assert.deepEqual(result, { ok: false, reason: 'runtime-folder-unusable' }, which);
    assert.deepEqual(readdirSync(decoy), [], 'nothing is created behind the link');
  }
});

test('on Linux and macOS a parent or runtime folder of another owner is refused', { skip: skipWindows }, async () => {
  const root = await openRoot(project());
  for (const which of ['runs', 'runtime'] as const) {
    const base = stateBase();
    const first = service(posixEnv(base));
    await acquired(first, null, root);
    const target = which === 'runs' ? runsOf(base) : path.join(base, RUNTIME_FOLDER.name);
    const stranger = spied({ lstat: async (file: string, real: () => Promise<RunStat | null>) => {
      const s = await real();
      return s !== null && file === target ? { ...s, uid: (s.uid ?? 0) + 1 } : s;
    } });
    assert.deepEqual(await service(posixEnv(base), { fs: stranger }).acquire({ link: null, readFor: root }), { ok: false, reason: 'runtime-folder-unusable' }, which);
    assert.equal((await service(posixEnv(base)).acquire({ link: null, readFor: root })).ok, true, 'the same folder is fine for its owner');
  }
  // Without a user id nothing can be proved: closed.
  const base = stateBase();
  assert.deepEqual(await service(posixEnv(base), { fs: spied({}, { uid: null }) }).acquire({ link: null, readFor: root }), { ok: false, reason: 'runtime-folder-unusable' });
});

test('on Linux and macOS a parent or runtime folder with a group or other write bit is refused', { skip: skipWindows }, async () => {
  const root = await openRoot(project());
  for (const which of ['runs', 'runtime'] as const) {
    for (const mode of [0o770, 0o707, 0o720, 0o702]) {
      const base = stateBase();
      await acquired(service(posixEnv(base)), null, root);
      const target = which === 'runs' ? runsOf(base) : path.join(base, RUNTIME_FOLDER.name);
      chmodSync(target, mode);
      assert.deepEqual(await service(posixEnv(base)).acquire({ link: null, readFor: root }), { ok: false, reason: 'runtime-folder-unusable' }, `${which} ${mode.toString(8)}`);
    }
    const base = stateBase();
    await acquired(service(posixEnv(base)), null, root);
    chmodSync(which === 'runs' ? runsOf(base) : path.join(base, RUNTIME_FOLDER.name), 0o755);
    assert.equal((await service(posixEnv(base)).acquire({ link: null, readFor: root })).ok, true, 'read and search for others is not a write bit');
  }
});

test('an unusable explicit state folder is an error, never a reason to fall back', { skip: skipWindows }, async () => {
  const root = await openRoot(project());
  const home = unique('home');
  mkdirSync(home);
  const refuse = async (env: RuntimeEnvironment, why: string) => {
    assert.deepEqual(await service(env).acquire({ link: null, readFor: root }), { ok: false, reason: 'runtime-folder-unusable' }, why);
    assert.deepEqual(readdirSync(home), [], `${why}: nothing under the home folder`);
  };
  await refuse({ platform: 'posix', home, xdgStateHome: 'relative/state', protectedFolders: [] }, 'relative value');
  const file = unique('file');
  writeFileSync(file, 'not a folder');
  await refuse({ platform: 'posix', home, xdgStateHome: file, protectedFolders: [] }, 'value that is a file');
  await refuse({ platform: 'posix', home, xdgStateHome: path.join(unique('missing'), 'state'), protectedFolders: [] }, 'value whose parent is missing');
  await refuse({ platform: 'posix', home, xdgStateHome: `${scratch}/a/../b`, protectedFolders: [] }, 'value with a dot segment');
  assert.deepEqual(await service({ platform: 'posix', protectedFolders: [] }).acquire({ link: null, readFor: root }), { ok: false, reason: 'runtime-folder-unusable' }, 'no home');
  assert.deepEqual(await service({ platform: 'posix', home: 'relative-home', protectedFolders: [] }).acquire({ link: null, readFor: root }), { ok: false, reason: 'runtime-folder-unusable' });

  // An empty value is not set: the default place under the home folder is used. A missing explicit folder is made when its parent exists.
  assert.equal((await service({ platform: 'posix', home, xdgStateHome: '', protectedFolders: [] }).acquire({ link: null, readFor: root })).ok, true);
  assert.equal(readdirSync(runsOf(path.join(home, '.local', 'state'))).length, 1);
  const parent = unique('parent');
  mkdirSync(parent);
  assert.equal((await service(posixEnv(path.join(parent, 'new-state') + '/')).acquire({ link: null, readFor: root })).ok, true);
  assert.equal(modeOf(path.join(parent, 'new-state')), 0o700);
});

test('the environment is taken from the running service', () => {
  assert.deepEqual(runtimeEnvironmentFromProcess(['/x'], { HOME: '/home/sample', XDG_STATE_HOME: '/s', LOCALAPPDATA: 'C:\\L' }, 'linux'),
    { platform: 'posix', protectedFolders: ['/x'], xdgStateHome: '/s', home: '/home/sample', localAppData: 'C:\\L' });
  assert.equal(runtimeEnvironmentFromProcess([], {}, 'win32').platform, 'windows');
});

test('a runtime folder that would lie inside the root is refused before anything is created', { skip: skipWindows }, async () => {
  const dir = project();
  const root = await openRoot(dir);
  const make = async (env: RuntimeEnvironment, why: string, expected: string, created: string[]) => {
    const before = snapshot(dir);
    assert.deepEqual(await service(env).acquire({ link: root, readFor: root }), { ok: false, reason: expected }, why);
    assert.deepEqual(snapshot(dir), before, `${why}: the root is unchanged`);
    for (const absent of created) assert.throws(() => lstatSync(absent), { code: 'ENOENT' }, `${why}: ${absent} was not created`);
  };
  // The state folder exists inside the root.
  mkdirSync(path.join(dir, 'state'));
  await make(posixEnv(path.join(dir, 'state')), 'state folder in the root', 'runtime-folder-in-root', [path.join(dir, 'state', RUNTIME_FOLDER.name)]);
  // The state folder does not exist yet: nothing may be made on the way.
  await make(posixEnv(path.join(dir, 'later-state')), 'state folder to be made in the root', 'runtime-folder-in-root', [path.join(dir, 'later-state')]);
  // Through an aliased parent.
  const alias = unique('alias');
  symlinkSync(path.join(dir, 'state'), alias, 'dir');
  await make(posixEnv(alias), 'alias of a folder in the root', 'runtime-folder-in-root', [path.join(dir, 'state', RUNTIME_FOLDER.name)]);
  await make(posixEnv(path.join(alias, 'deeper')), 'alias with a folder to be made below it', 'runtime-folder-in-root', [path.join(dir, 'state', 'deeper')]);
  // The default place under a home folder that is the root.
  await make({ platform: 'posix', home: dir, protectedFolders: [] }, 'home folder that is the root', 'runtime-folder-in-root', [path.join(dir, '.local')]);
  // A folder next to the root is fine, and so is a root that is not an ancestor.
  const base = stateBase();
  assert.equal((await service(posixEnv(base)).acquire({ link: root, readFor: root })).ok, true);
});

test('the linked root and the root read for are both checked', { skip: skipWindows }, async () => {
  const worktree = project();
  const store = project();
  const base = path.join(store, 'state');
  mkdirSync(base);
  const worktreeRoot = await openRoot(worktree);
  const storeRoot = await openRoot(store);
  // The store read is for `storeRoot` with no link; the link, when there is one, is a different root that holds the state folder.
  assert.deepEqual(await service(posixEnv(base)).acquire({ link: worktreeRoot, readFor: storeRoot }), { ok: false, reason: 'runtime-folder-in-root' });
  assert.deepEqual(await service(posixEnv(base)).acquire({ link: storeRoot, readFor: worktreeRoot }), { ok: false, reason: 'runtime-folder-in-root' });
});

test('a runtime folder inside a protected folder is refused before anything is created', { skip: skipWindows }, async () => {
  const root = await openRoot(project());
  const protectedFolder = unique('binding');
  mkdirSync(path.join(protectedFolder, 'state'), { recursive: true });
  const alias = unique('binding-alias');
  symlinkSync(protectedFolder, alias, 'dir');
  for (const [folder, base] of [[protectedFolder, path.join(protectedFolder, 'state')], [alias, path.join(protectedFolder, 'state')], [protectedFolder, path.join(protectedFolder, 'not-yet')]] as const) {
    const before = snapshot(protectedFolder);
    assert.deepEqual(await service(posixEnv(base, { protectedFolders: [folder] })).acquire({ link: null, readFor: root }), { ok: false, reason: 'runtime-folder-unusable' });
    assert.deepEqual(snapshot(protectedFolder), before);
  }
  assert.equal((await service(posixEnv(stateBase(), { protectedFolders: [protectedFolder] })).acquire({ link: null, readFor: root })).ok, true);
});

// ---------------------------------------------------------------------------------------------
// Link creation
// ---------------------------------------------------------------------------------------------

test('when the link cannot be created the reason is fixed and no directory or copy takes its place', { skip: skipWindows }, async () => {
  const dir = project();
  const root = await openRoot(dir);
  const base = stateBase();
  const before = snapshot(dir);
  const refusing = spied({ makeLink: async () => { throw fault('EPERM'); } });
  assert.deepEqual(await service(posixEnv(base), { fs: refusing }).acquire({ link: root, readFor: root }), { ok: false, reason: 'link-not-created', cause: 'EPERM' });
  assert.deepEqual(readdirSync(runsOf(base)), [], 'the run folder made for it is gone, and nothing named openspec exists');
  assert.deepEqual(refusing.calls('mkdir').filter(file => path.basename(file) === 'openspec'), []);
  assert.deepEqual(snapshot(dir), before);
  // A failure that leaves some entry behind leaves it as found: only an empty folder is removed.
  const strange = spied({ makeLink: async (_target: string, file: string) => { writeFileSync(file, 'half-made'); throw fault('EIO'); } });
  assert.deepEqual(await service(posixEnv(base), { fs: strange }).acquire({ link: root, readFor: root }), { ok: false, reason: 'link-not-created' });
  const [left] = readdirSync(runsOf(base));
  assert.deepEqual(readdirSync(path.join(runsOf(base), left!)), ['openspec']);
  assert.deepEqual(snapshot(dir), before);
});

// ---------------------------------------------------------------------------------------------
// Removal
// ---------------------------------------------------------------------------------------------

test('removal takes the link as a link, then the folder, and the root keeps its bytes, names and times', { skip: skipWindows }, async () => {
  const dir = project();
  const root = await openRoot(dir);
  const before = snapshot(dir);
  const fs = spied();
  const folders = service(posixEnv(stateBase()), { fs });
  const run = await acquired(folders, root, root);
  const link = path.join(run.directory, 'openspec');
  assert.deepEqual(await run.release(true), { removed: true, diagnostic: null });
  assert.throws(() => lstatSync(run.directory), { code: 'ENOENT' });
  assert.deepEqual(snapshot(dir), before);
  assert.deepEqual(fs.calls('unlink'), [link], 'the link is unlinked');
  assert.equal(fs.calls('rmdir').includes(link), false, 'and is not removed as a folder on this system');
  assert.deepEqual(fs.calls('rmdir'), [run.directory], 'only the emptied run folder is removed as a folder');
  assert.ok(fs.ops.indexOf(`unlink:${link}`) < fs.ops.indexOf(`rmdir:${run.directory}`));
  // Releasing again changes nothing.
  assert.deepEqual(await run.release(true), { removed: true, diagnostic: null });
  // An empty run folder (version report, store list) is removed the same way.
  const empty = await acquired(folders, null, root);
  assert.deepEqual(await empty.release(true), { removed: true, diagnostic: null });
  assert.deepEqual(snapshot(dir), before);
});

test('removal is refused until the command is reported to have exited', { skip: skipWindows }, async () => {
  const dir = project();
  const root = await openRoot(dir);
  const before = snapshot(dir);
  const fs = spied();
  const run = await acquired(service(posixEnv(stateBase()), { fs }), root, root);
  const mark = fs.ops.length;
  for (const flag of [false, undefined as unknown as boolean, 0 as unknown as boolean]) {
    assert.deepEqual(await run.release(flag), { removed: false, diagnostic: 'not-exited' });
  }
  assert.deepEqual(fs.ops.slice(mark), [], 'not a single file-system call before the exit is reported');
  assert.equal(lstatSync(path.join(run.directory, 'openspec')).isSymbolicLink(), true);
  assert.deepEqual(await run.release(true), { removed: true, diagnostic: null });
  assert.deepEqual(snapshot(dir), before);
});

test('an entry that is not the link this run created is left as found, with its contents', { skip: skipWindows }, async () => {
  const dir = project();
  const root = await openRoot(dir);
  const before = snapshot(dir);
  const other = unique('other');
  mkdirSync(path.join(other, 'inner'), { recursive: true });
  writeFileSync(path.join(other, 'inner', 'precious.md'), 'other');
  const swaps: Array<[string, (entry: string) => void, 'entry-not-run-link' | 'extra-entries']> = [
    ['a real directory', entry => { unlinkSync(entry); mkdirSync(entry); writeFileSync(path.join(entry, 'precious.md'), 'dir'); }, 'entry-not-run-link'],
    ['another link', entry => { unlinkSync(entry); symlinkSync(other, entry, 'dir'); }, 'entry-not-run-link'],
    ['a file', entry => { unlinkSync(entry); writeFileSync(entry, 'file'); }, 'entry-not-run-link'],
    ['a link to the same folder made later', entry => { unlinkSync(entry); symlinkSync(root.facts.confinementBase, entry, 'dir'); }, 'entry-not-run-link'],
    ['the link with another file beside it', entry => { writeFileSync(path.join(path.dirname(entry), 'note.txt'), 'extra'); }, 'extra-entries'],
    ['the link with another folder beside it', entry => { mkdirSync(path.join(path.dirname(entry), 'more')); }, 'extra-entries'],
  ];
  for (const [what, swap, diagnostic] of swaps) {
    const run = await acquired(service(posixEnv(stateBase())), root, root);
    const entry = path.join(run.directory, 'openspec');
    swap(entry);
    const found = snapshot(run.directory);
    assert.deepEqual(await run.release(true), { removed: false, diagnostic }, what);
    assert.deepEqual(snapshot(run.directory), found, `${what}: left exactly as found`);
    assert.deepEqual(snapshot(dir), before, `${what}: the root is unchanged`);
    assert.deepEqual(snapshot(other), snapshot(other));
    assert.equal(readFileSync(path.join(other, 'inner', 'precious.md'), 'utf8'), 'other');
  }
  // An entry named `openspec` in a folder this run made empty was not created by it.
  const empty = await acquired(service(posixEnv(stateBase())), null, root);
  symlinkSync(root.facts.confinementBase, path.join(empty.directory, 'openspec'), 'dir');
  assert.deepEqual(await empty.release(true), { removed: false, diagnostic: 'entry-not-run-link' });
  assert.deepEqual(snapshot(dir), before);
});

test('where the link points is compared too, for systems that reuse inode numbers and report no creation time', { skip: skipWindows }, async () => {
  const dir = project();
  const root = await openRoot(dir);
  const before = snapshot(dir);
  const other = unique('other');
  mkdirSync(other);
  writeFileSync(path.join(other, 'precious.md'), 'other');
  // Every link looks the same to the identity check here.
  const blind = spied({ lstat: async (file: string, real: () => Promise<RunStat | null>) => {
    const s = await real();
    return s !== null && s.kind === 'link' ? { ...s, dev: 1n, ino: 1n, birthtimeNs: 0n } : s;
  } });
  const run = await acquired(service(posixEnv(stateBase()), { fs: blind }), root, root);
  const entry = path.join(run.directory, 'openspec');
  unlinkSync(entry);
  symlinkSync(other, entry, 'dir');
  assert.deepEqual(await run.release(true), { removed: false, diagnostic: 'entry-not-run-link' });
  assert.equal(lstatSync(entry).isSymbolicLink(), true);
  assert.equal(readFileSync(path.join(other, 'precious.md'), 'utf8'), 'other');
  assert.deepEqual(snapshot(dir), before);
  // The link this run made is still removed when its target is read back with a trailing separator.
  const run2 = await acquired(service(posixEnv(stateBase()), { fs: spied({ readlink: async (file: string, real: () => Promise<string>) => `${await real()}/` }) }), root, root);
  assert.deepEqual(await run2.release(true), { removed: true, diagnostic: null });
});

test('a run folder swapped for a link is never listed or entered', { skip: skipWindows }, async () => {
  const dir = project();
  const root = await openRoot(dir);
  const before = snapshot(dir);
  const run = await acquired(service(posixEnv(stateBase())), root, root);
  const decoy = unique('decoy');
  mkdirSync(decoy);
  symlinkSync(root.facts.confinementBase, path.join(decoy, 'openspec'), 'dir');
  renameSync(run.directory, `${run.directory}-moved`);
  symlinkSync(decoy, run.directory, 'dir');
  assert.deepEqual(await run.release(true), { removed: false, diagnostic: 'entry-not-run-link' });
  assert.equal(lstatSync(path.join(decoy, 'openspec')).isSymbolicLink(), true, 'the decoy keeps its link');
  assert.deepEqual(snapshot(dir), before);
});

test('removal retries a busy entry a bounded number of times and then leaves it', { skip: skipWindows }, async () => {
  const dir = project();
  const root = await openRoot(dir);
  const before = snapshot(dir);
  let failures = 2;
  const sleeps: number[] = [];
  const flaky = spied({ unlink: async (file: string, real: () => Promise<void>) => { if (failures-- > 0) throw fault('EBUSY'); return real(); } });
  const run = await acquired(service(posixEnv(stateBase()), { fs: flaky, sleep: async ms => { sleeps.push(ms); } }), root, root);
  assert.deepEqual(await run.release(true), { removed: true, diagnostic: null });
  assert.equal(flaky.calls('unlink').length, 3);
  assert.equal(sleeps.length, 2);

  const stuck = spied({ unlink: async () => { throw fault('EBUSY'); } });
  const held = await acquired(service(posixEnv(stateBase()), { fs: stuck, removalAttempts: 3 }), root, root);
  assert.deepEqual(await held.release(true), { removed: false, diagnostic: 'entry-busy' });
  assert.equal(stuck.calls('unlink').length, 3, 'bounded');
  assert.equal(lstatSync(path.join(held.directory, 'openspec')).isSymbolicLink(), true, 'left for the later clearing');
  // A busy folder after the link is gone is retried the same way.
  const folderBusy = spied({ rmdir: async () => { throw fault('EBUSY'); } });
  const second = await acquired(service(posixEnv(stateBase()), { fs: folderBusy, removalAttempts: 2 }), null, root);
  assert.deepEqual(await second.release(true), { removed: false, diagnostic: 'entry-busy' });
  assert.equal(folderBusy.calls('rmdir').length, 2);
  // Other failures are not retried.
  const denied = spied({ unlink: async () => { throw fault('EACCES'); } });
  const third = await acquired(service(posixEnv(stateBase()), { fs: denied }), root, root);
  assert.deepEqual(await third.release(true), { removed: false, diagnostic: 'link-not-removed' });
  assert.equal(denied.calls('unlink').length, 1);
  assert.deepEqual(snapshot(dir), before);
});

test('after the command, a root whose openspec folder changed is reported as changed', { skip: skipWindows }, async () => {
  const dir = project();
  const root = await openRoot(dir);
  const folders = service(posixEnv(stateBase()));
  const run = await acquired(folders, root, root);
  assert.equal(await run.unchanged(), true);
  renameSync(path.join(dir, 'openspec'), path.join(dir, 'openspec-moved'));
  mkdirSync(path.join(dir, 'openspec'));
  assert.equal(await run.unchanged(), false);
  // A read that has no link (a store read) is checked against the root it is for.
  const storeDir = project();
  const store = await openRoot(storeDir);
  const empty = await acquired(folders, null, store);
  assert.equal(await empty.unchanged(), true);
  renameSync(path.join(storeDir, 'openspec'), path.join(storeDir, 'openspec-moved'));
  mkdirSync(path.join(storeDir, 'openspec'));
  assert.equal(await empty.unchanged(), false);
  // The link's root is checked when it is another root than the one the read is for.
  const worktreeDir = project();
  const worktree = await openRoot(worktreeDir);
  const freshStore = await openRoot(storeDir);
  const both = await acquired(folders, worktree, freshStore);
  assert.equal(await both.unchanged(), true);
  renameSync(path.join(worktreeDir, 'openspec'), path.join(worktreeDir, 'openspec-moved'));
  mkdirSync(path.join(worktreeDir, 'openspec'));
  assert.equal(await both.unchanged(), false);
});

// ---------------------------------------------------------------------------------------------
// Leftovers
// ---------------------------------------------------------------------------------------------

test('leftovers are cleared at the first command by the criterion, once old, inside the dedicated parent only', { skip: skipWindows }, async () => {
  const dir = project();
  const root = await openRoot(dir);
  const base = stateBase();
  const runs = runsOf(base);
  const target = unique('target');
  mkdirSync(target);
  writeFileSync(path.join(target, 'precious.md'), 'kept');
  const decoy = unique('decoy');
  mkdirSync(decoy);
  symlinkSync(target, path.join(decoy, 'openspec'), 'dir');
  const outsideRuns = path.join(base, RUNTIME_FOLDER.name, 'elsewhere');
  mkdirSync(path.join(base, RUNTIME_FOLDER.name), { mode: 0o700 });

  const removable = [plant(runs, hex(1), { openspec: { link: dir + '/openspec' } }), plant(runs, hex(2), { openspec: { link: target } })];
  const young = plant(runs, hex(3), { openspec: { link: target } }, RUN_FOLDER_CLEAR_AFTER_MS - 10_000);
  const oldOddName = plant(runs, 'run-with-another-name', { openspec: { link: target } });
  const youngOddName = plant(runs, 'young-other-name', { openspec: { link: target } }, 1000);
  const extra = plant(runs, hex(4), { openspec: { link: target }, 'note.txt': { file: 'x' } });
  const realDir = plant(runs, hex(5), { openspec: { dir: 'mine' } });
  const fileEntry = plant(runs, hex(6), { openspec: { file: 'mine' } });
  removable.push(plant(runs, hex(7), {}));
  const youngEmpty = plant(runs, hex(12), {}, 1000);
  const linkedFolder = path.join(runs, hex(8));
  symlinkSync(decoy, linkedFolder, 'dir');
  age(linkedFolder, OLD_MS);
  const plainFile = path.join(runs, hex(9));
  writeFileSync(plainFile, 'file');
  age(plainFile, OLD_MS);
  const otherName = plant(runs, hex(10), { other: { link: target } });
  const sibling = plant(outsideRuns, hex(11), { openspec: { link: target } }, OLD_MS);
  const kept = [young, oldOddName, youngOddName, extra, realDir, fileEntry, youngEmpty, otherName, sibling];
  const keptBefore = kept.map(snapshot);
  const rootBefore = snapshot(dir);

  const folders = service(posixEnv(base));
  const run = await acquired(folders, null, root);
  for (const folder of removable) assert.throws(() => lstatSync(folder), { code: 'ENOENT' }, folder);
  kept.forEach((folder, i) => assert.deepEqual(snapshot(folder), keptBefore[i], folder));
  assert.equal(lstatSync(linkedFolder).isSymbolicLink(), true, 'a link standing where a run folder should be is not entered');
  assert.equal(lstatSync(path.join(decoy, 'openspec')).isSymbolicLink(), true);
  assert.equal(readFileSync(plainFile, 'utf8'), 'file');
  assert.equal(readFileSync(path.join(target, 'precious.md'), 'utf8'), 'kept');
  assert.deepEqual(snapshot(dir), rootBefore, 'what a leftover link pointed at is untouched');

  // The diagnostics are fixed, and the same pass over the same state reports them.
  const second = await folders.clearLeftovers();
  const byName = Object.fromEntries(second.left.map(entry => [entry.name, entry.diagnostic]));
  assert.deepEqual(byName, {
    'run-with-another-name': 'name-not-pattern',
    [hex(4)]: 'extra-entries', [hex(5)]: 'entry-not-run-link', [hex(6)]: 'entry-not-run-link',
    [hex(8)]: 'entry-not-run-link', [hex(9)]: 'entry-not-run-link', [hex(10)]: 'extra-entries',
  });
  assert.equal(second.cleared, 0);
  await run.release(true);
});

test('an old, empty run folder is cleared by a plain folder removal, a young one is not', { skip: skipWindows }, async () => {
  const base = stateBase();
  const runs = runsOf(base);
  const old = plant(runs, hex(1), {});
  const young = plant(runs, hex(2), {}, 1000);
  const fs = spied();
  assert.deepEqual(await service(posixEnv(base), { fs }).clearLeftovers(), { state: 'examined', cleared: 1, left: [] });
  assert.throws(() => lstatSync(old), { code: 'ENOENT' });
  assert.equal(lstatSync(young).isDirectory(), true);
  assert.deepEqual(fs.calls('unlink'), []);
  assert.deepEqual(fs.calls('rmdir'), [old]);
});

test('only the first command of a service run clears, even when several start at once', { skip: skipWindows }, async () => {
  const root = await openRoot(project());
  const base = stateBase();
  const runs = runsOf(base);
  const target = unique('target');
  mkdirSync(target);
  const fs = spied();
  const folders = service(posixEnv(base), { fs });
  const first = plant(runs, hex(1), { openspec: { link: target } });
  const retained = plant(runs, 'unexpected-folder', {});
  const reports: RunFolderClearResult[] = [];
  const results = await Promise.all([1, 2, 3].map(() =>
    folders.acquire({ link: null, readFor: root, onClear: result => reports.push(result) })));
  assert.deepEqual(results.map(r => r.ok), [true, true, true]);
  assert.throws(() => lstatSync(first), { code: 'ENOENT' });
  assert.equal(fs.calls('readdir').filter(file => file === runs).length, 1, 'the dedicated parent is listed once');
  const later = plant(runs, hex(2), { openspec: { link: target } });
  await acquired(folders, null, root);
  assert.equal(lstatSync(later).isDirectory(), true, 'a later command does not clear again');
  assert.deepEqual(reports, [{ state: 'examined', cleared: 1, left: [{ name: path.basename(retained), diagnostic: 'name-not-pattern' }] }]);
});

test('explicit clearing distinguishes empty, refused and unlistable runs folders', { skip: skipWindows }, async () => {
  const base = stateBase();
  const runs = runsOf(base);
  mkdirSync(runs, { recursive: true, mode: 0o700 });
  const clear = (fs: RunFs) => service(posixEnv(base), { fs }).clearLeftovers();
  const unexamined = { state: 'unexamined', cleared: 0, left: [] };
  assert.deepEqual(await clear(spied()), { state: 'examined', cleared: 0, left: [] });
  assert.deepEqual(await clear(spied({ readdir: () => { throw fault('EACCES'); } })), unexamined);
  const stranger = spied({ lstat: async (file: string, stat: () => Promise<RunStat | null>) => {
    const entry = await stat();
    return entry !== null && file === runs ? { ...entry, uid: entry.uid! + 1 } : entry;
  } });
  assert.deepEqual(await clear(stranger), unexamined);
  assert.deepEqual(stranger.calls('readdir'), []);
  chmodSync(runs, 0o720);
  const writable = spied();
  assert.deepEqual(await clear(writable), unexamined);
  assert.deepEqual(writable.calls('readdir'), []);
});

test('protected-folder discovery failure cannot be attributed to the runtime folder filesystem', { skip: skipWindows }, async () => {
  const root = await openRoot(project());
  const base = stateBase();
  const folders = service({ ...posixEnv(base), get protectedFolders(): never { throw fault('EACCES'); } });
  assert.deepEqual(await folders.acquire({ link: null, readFor: root }), { ok: false, reason: 'runtime-folder-unusable' });
  assert.deepEqual(readdirSync(base), []);
});

test('the first pass still reports a capped scan after the command stops waiting', { skip: skipWindows, timeout: 5000 }, async () => {
  const base = stateBase();
  const runs = runsOf(base);
  const root = await openRoot(project());
  const old = plant(runs, hex(1), {});
  const retained = plant(runs, 'unexpected-folder', {});
  const outsideCap = plant(runs, 'z-last', {});
  let finishListing!: (names: string[]) => void;
  let onClear!: (result: RunFolderClearResult) => void;
  const listing = new Promise<string[]>(resolve => { finishListing = resolve; });
  const report = new Promise<RunFolderClearResult>(resolve => { onClear = resolve; });
  const fs = spied({ readdir: (file: string, real: () => Promise<string[]>) => file === runs ? listing : real() });
  const folders = service(posixEnv(base), { fs, clearBudgetMs: 10 });
  const run = await folders.acquire({ link: null, readFor: root, onClear });
  assert.equal(run.ok, true);
  assert.equal(lstatSync(old).isDirectory(), true, 'the pass is still waiting to list the parent');
  finishListing([path.basename(outsideCap), path.basename(retained), path.basename(old), ...Array.from({ length: 998 }, (_, i) => hex(i + 2))]);
  assert.deepEqual(await report, { state: 'capped', cleared: 1, left: [{ name: path.basename(retained), diagnostic: 'name-not-pattern' }] });
  assert.throws(() => lstatSync(old), { code: 'ENOENT' });
  assert.equal(lstatSync(outsideCap).isDirectory(), true);
  assert.ok(!fs.calls('lstat').includes(outsideCap), 'the extra entry was not examined');
  await run.run.release(true);
});

test('a clearing pass that never ends does not hold commands beyond the budget', { skip: skipWindows }, async () => {
  const base = stateBase();
  const runs = runsOf(base);
  const root = await openRoot(project());
  const hung = spied({ readdir: (file: string, real: () => Promise<string[]>) => file === runs ? new Promise<string[]>(() => undefined) : real() });
  const folders = service(posixEnv(base), { fs: hung, clearBudgetMs: 300 });
  const started = Date.now();
  const first = await acquired(folders, null, root);
  const waited = Date.now() - started;
  assert.ok(waited >= 250 && waited < 5000, `the first command waited for the budget and no longer (${waited} ms)`);
  // The budget is spent once: later commands do not wait for the same pass again.
  const again = Date.now();
  await acquired(folders, null, root);
  assert.ok(Date.now() - again < 200, 'later commands do not wait for the pass');
  assert.deepEqual(await first.release(true), { removed: true, diagnostic: null });

  // A pass that fails after the budget is swallowed: no unhandled rejection.
  let fail: (error: Error) => void = () => undefined;
  const slowBase = stateBase();
  const slow = spied({ readdir: (file: string, real: () => Promise<string[]>) => file === runsOf(slowBase) ? new Promise<string[]>((_resolve, reject) => { fail = reject; }) : real() });
  const rejections: unknown[] = [];
  const onRejection = (reason: unknown) => rejections.push(reason);
  process.on('unhandledRejection', onRejection);
  try {
    await acquired(service(posixEnv(slowBase), { fs: slow, clearBudgetMs: 20 }), null, root);
    fail(fault('EIO'));
    await new Promise(resolve => setTimeout(resolve, 30));
  } finally { process.off('unhandledRejection', onRejection); }
  assert.deepEqual(rejections, []);
});

test('a clearing pass that could not list the parent is tried again by the next command', { skip: skipWindows }, async () => {
  const base = stateBase();
  const runs = runsOf(base);
  const root = await openRoot(project());
  const target = unique('target');
  mkdirSync(target);
  let failures = 1;
  const flaky = spied({ readdir: (file: string, real: () => Promise<string[]>) => {
    if (file === runs && failures-- > 0) return Promise.reject(fault('EIO'));
    return real();
  } });
  const folders = service(posixEnv(base), { fs: flaky });
  const states: RunFolderClearResult['state'][] = [];
  const acquire = async () => {
    const result = await folders.acquire({ link: null, readFor: root, onClear: ({ state }) => states.push(state) });
    assert.ok(result.ok);
    return result.run;
  };
  const first = await acquire();
  const leftover = plant(runs, hex(1), { openspec: { link: target } });
  assert.equal(lstatSync(leftover).isDirectory(), true, 'the first pass proved nothing');
  await acquire();
  assert.throws(() => lstatSync(leftover), { code: 'ENOENT' });
  // Once a pass has listed the parent it is not repeated.
  const later = plant(runs, hex(2), { openspec: { link: target } });
  await acquire();
  assert.equal(lstatSync(later).isDirectory(), true);
  assert.deepEqual(states, ['unexamined', 'examined']);
  await first.release(true);
});

test('a removal attempt count that is not a number cannot retry forever', { skip: skipWindows }, async () => {
  const root = await openRoot(project());
  for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
    const stuck = spied({ unlink: async () => { throw fault('EBUSY'); } });
    const run = await acquired(service(posixEnv(stateBase()), { fs: stuck, removalAttempts: bad }), root, root);
    assert.deepEqual(await run.release(true), { removed: false, diagnostic: 'entry-busy' }, String(bad));
    assert.ok(stuck.calls('unlink').length <= 10, String(bad));
  }
});

// ---------------------------------------------------------------------------------------------
// No recursive removal anywhere
// ---------------------------------------------------------------------------------------------

/** Names that remove a tree, or reach into one, in any spelling this code base could use. */
const FORBIDDEN_CALLS = /\brm\s*\(|\brmSync\b|\brimraf\b|\brecursive\b|\bforce\s*:|\bremoveSync\b|\bemptyDir\b|\bdel\s*\(|\bunlinkSync\b|\brmdirSync\b|\bchild_process\b|\bspawn\b|\bexec(?:File|Sync)?\s*\(/;
const stripComments = (text: string): string => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');

test('the module has no recursive or tree-removing call and starts no process', () => {
  const source = stripComments(readFileSync(path.resolve('service/openspec-runfolder.ts'), 'utf8'));
  assert.deepEqual(source.match(new RegExp(FORBIDDEN_CALLS, 'g')) ?? [], []);
  // The only removal operations it has are the entry's own.
  const used = new Set([...source.matchAll(/\b(?:fsp|fs)\.([a-zA-Z]+)\(/g)].map(m => m[1]));
  const allowed = ['lstat', 'realpath', 'realpathPlain', 'readlink', 'mkdir', 'makeLink', 'unlink', 'rmdir', 'readdir', 'symlink'];
  assert.deepEqual([...used].filter(name => !allowed.includes(name!)), []);
  // The scan itself recognises what it is for.
  for (const bad of ['await fsp.rm(p, { recursive: true })', 'rmSync(x)', 'import rimraf from "rimraf"', 'fs.mkdir(p, { recursive: true })', 'rm (p)', "import { spawn } from 'node:child_process'", 'fs.rmdirSync(p)']) {
    assert.ok(FORBIDDEN_CALLS.test(stripComments(bad)), bad);
  }
  assert.equal(FORBIDDEN_CALLS.test(stripComments('// never recursive, no rm( here\nawait fs.rmdir(p);')), false);
});

test('only an entry\'s own removal operations are ever used, across every case', { skip: skipWindows }, async () => {
  const dir = project();
  const root = await openRoot(dir);
  const fs = spied();
  const base = stateBase();
  const folders = service(posixEnv(base), { fs });
  plant(runsOf(base), hex(1), { openspec: { link: dir + '/openspec' } });
  for (const link of [root, null]) await (await acquired(folders, link, root)).release(true);
  const names = new Set(fs.ops.map(op => op.slice(0, op.indexOf(':'))));
  assert.deepEqual([...names].filter(name => !['lstat', 'realpath', 'realpathPlain', 'readlink', 'mkdir', 'makeLink', 'unlink', 'rmdir', 'readdir'].includes(name)), []);
  assert.deepEqual(Object.keys(nodeRunFs()).sort(), ['flavor', 'lstat', 'makeLink', 'mkdir', 'readdir', 'readlink', 'realpath', 'realpathPlain', 'rmdir', 'uid', 'unlink']);
  assert.equal(nodeRunFs().rmdir.length, 1);
  assert.equal(nodeRunFs().unlink.length, 1);
});

// ---------------------------------------------------------------------------------------------
// The Windows dialect, run anywhere
// ---------------------------------------------------------------------------------------------

type Fault = { op: string; match: RegExp; code: string; times: number };
interface MemNode { kind: 'directory' | 'file' | 'link'; name: string; target?: string; ino: bigint; mtimeMs: number; reparse: boolean }

/** A Windows-style file system in memory: case-insensitive, junctions, no owner or mode ever answered. */
class MemFs implements RunFs {
  readonly flavor = 'win32' as const;
  readonly uid = null;
  readonly ops: string[] = [];
  readonly faults: Fault[] = [];
  /** Lets a test make the native resolution say something else (a network form). */
  realpathHook: ((file: string, real: string) => string) | null = null;
  private nodes = new Map<string, MemNode>();
  private next = 1n;
  clock = Date.now();
  constructor() { this.nodes.set('c:', { kind: 'directory', name: 'C:', ino: this.next++, mtimeMs: this.clock, reparse: false }); }

  private key(file: string): string { return path.win32.normalize(file).replace(/[\\/]+$/, '').toLowerCase(); }
  private check(op: string, file: string): void {
    this.ops.push(`${op}:${file}`);
    for (const f of this.faults) if (f.op === op && f.times > 0 && f.match.test(file)) { f.times--; throw fault(f.code); }
  }
  private resolve(file: string, followLast = true): string {
    const { root, parts } = this.splitRoot(file);
    let current = `${root}\\`;
    for (let i = 0; i < parts.length; i++) {
      const node = this.nodes.get(this.key(path.win32.join(current, parts[i]!)));
      if (!node) throw fault('ENOENT');
      if (node.kind === 'link' && (followLast || i < parts.length - 1)) current = this.resolve(node.target!);
      else current = path.win32.join(current, node.name);
      if (node.kind === 'file' && i < parts.length - 1) throw fault('ENOTDIR');
    }
    return current;
  }
  private parentOf(file: string): { parent: string; base: string } {
    const parent = this.resolve(path.win32.dirname(file));
    const p = this.nodes.get(this.key(parent));
    if (!p || p.kind !== 'directory') throw fault('ENOTDIR');
    return { parent, base: path.win32.basename(file) };
  }
  add(file: string, kind: MemNode['kind'], extra: Partial<MemNode> = {}): MemNode {
    const { parent, base } = this.parentOf(file);
    const full = path.win32.join(parent, base);
    if (this.nodes.has(this.key(full))) throw fault('EEXIST');
    const node: MemNode = { kind, name: base, ino: this.next++, mtimeMs: this.clock, reparse: false, ...extra };
    this.nodes.set(this.key(full), node);
    return node;
  }
  /** The first token is a drive, or `\\\\server\\share` is the root of a network form: any root can be made, so that only the shape rules can refuse it. */
  private splitRoot(file: string): { root: string; parts: string[] } {
    const normal = path.win32.normalize(file);
    const unc = /^\\\\([^\\]+)\\([^\\]+)/.exec(normal);
    if (unc) return { root: unc[0], parts: normal.slice(unc[0].length).split('\\').filter(Boolean) };
    const parts = normal.split('\\').filter(Boolean);
    return { root: parts.shift() ?? '', parts };
  }
  mkdirs(file: string): void { const { root, parts } = this.splitRoot(file); if (!this.nodes.has(this.key(root + '\\'))) this.nodes.set(this.key(root + '\\'), { kind: 'directory', name: root, ino: this.next++, mtimeMs: this.clock, reparse: false }); let cur = `${root}\\`; for (const p of parts) { cur = path.win32.join(cur, p); if (!this.nodes.has(this.key(cur))) this.add(cur, 'directory'); } }
  exists(file: string): boolean { try { return this.nodes.has(this.key(this.resolve(file, false))); } catch { return false; } }
  names(directory: string): string[] { const real = this.resolve(directory); const k = this.key(real) + '\\'; return [...this.nodes.entries()].filter(([key]) => key.startsWith(k) && !key.slice(k.length).includes('\\')).map(([, n]) => n.name).sort(); }
  node(file: string): MemNode | undefined { return this.nodes.get(this.key(this.resolve(file, false))); }
  calls(op: string): string[] { return this.ops.filter(o => o.startsWith(`${op}:`)).map(o => o.slice(op.length + 1)); }

  async lstat(file: string): Promise<RunStat | null> {
    this.check('lstat', file);
    let node: MemNode | undefined;
    try { const { parent, base } = this.parentOf(file); node = this.nodes.get(this.key(path.win32.join(parent, base))); } catch { return null; }
    if (!node) return null;
    const stat = { kind: node.kind, dev: 1n, ino: node.ino, mtimeMs: node.mtimeMs, birthtimeNs: node.ino * 1000n, reparse: node.reparse } as RunStat;
    for (const property of ['uid', 'mode']) Object.defineProperty(stat, property, { get() { throw new Error('the owner or mode was asked for on Windows'); } });
    return stat;
  }
  async realpath(file: string): Promise<string> { this.check('realpath', file); const real = this.resolve(file); return this.realpathHook ? this.realpathHook(file, real) : real; }
  async realpathPlain(file: string): Promise<string> { this.check('realpathPlain', file); return this.resolve(file); }
  async readlink(file: string): Promise<string> { this.check('readlink', file); const node = this.node(file); if (!node || node.kind !== 'link') throw fault('EINVAL'); return node.target!; }
  async mkdir(file: string): Promise<void> { this.check('mkdir', file); this.add(file, 'directory'); }
  async makeLink(target: string, file: string): Promise<void> { this.check('makeLink', file); this.add(file, 'link', { target, reparse: false }); }
  async unlink(file: string): Promise<void> {
    this.check('unlink', file);
    const node = this.node(file);
    if (!node) throw fault('ENOENT');
    // As on Windows: a junction and a folder are not removed by `unlink`.
    if (node.kind !== 'file') throw fault('EPERM');
    this.nodes.delete(this.key(this.resolve(file, false)));
  }
  async rmdir(file: string): Promise<void> {
    this.check('rmdir', file);
    const node = this.node(file);
    if (!node) throw fault('ENOENT');
    if (node.kind === 'file') throw fault('ENOTDIR');
    if (node.kind === 'directory' && this.names(file).length > 0) throw fault('ENOTEMPTY');
    this.nodes.delete(this.key(this.resolve(file, false)));
  }
  async readdir(directory: string): Promise<string[]> { this.check('readdir', directory); return this.names(directory); }
}

const WIN = { local: 'C:\\Users\\sample\\AppData\\Local', root: 'C:\\Work\\sample', other: 'C:\\Work\\other' };
function winRoot(canonical: string, current: () => boolean = () => true): ConfinedRoot {
  const base = path.win32.join(canonical, 'openspec');
  const refuse = async () => { throw new Error('not used'); };
  return { token: 'x'.repeat(32), facts: { canonicalPath: canonical, confinementBase: base }, matches: () => false, stillCurrent: async () => current(), read: refuse, list: refuse, walk: refuse } as unknown as ConfinedRoot;
}
function winSetup(extra: Partial<RuntimeEnvironment> = {}) {
  const mem = new MemFs();
  mem.mkdirs(WIN.local);
  mem.mkdirs(path.win32.join(WIN.root, 'openspec', 'changes'));
  mem.add(path.win32.join(WIN.root, 'openspec', 'config.yaml'), 'file');
  mem.mkdirs(path.win32.join(WIN.other, 'openspec'));
  const env: RuntimeEnvironment = { platform: 'windows', localAppData: WIN.local, protectedFolders: [], ...extra };
  return { mem, env, folders: service(env, { fs: mem }), root: winRoot(WIN.root) };
}
const winRuns = path.win32.join(WIN.local, RUNTIME_FOLDER.name, RUNTIME_FOLDER.runsName);

test('Windows: the check is a real, non-link directory on a drive path, and no owner or mode is ever asked for', async () => {
  const { mem, folders, root } = winSetup();
  const run = await acquired(folders, root, root);
  assert.equal(path.win32.dirname(run.directory), winRuns);
  assert.deepEqual(mem.names(run.directory), ['openspec']);
  assert.equal(mem.node(path.win32.join(run.directory, 'openspec'))!.kind, 'link');
  assert.equal(mem.node(path.win32.join(run.directory, 'openspec'))!.target, path.win32.join(WIN.root, 'openspec'));
  // (The stat of this dialect throws if its owner or mode is read: reaching here proves it was not.)
  assert.deepEqual(await run.release(true), { removed: true, diagnostic: null });
});

test('Windows: a link or reparse point, a network or relative form and a missing folder are refused', async () => {
  // The named state folder exists in every case but the one that says otherwise, so that only its shape can refuse it.
  const refuse = async (prepare: (s: ReturnType<typeof winSetup>) => void, why: string, extra: Partial<RuntimeEnvironment> = {}, exists = true) => {
    const s = winSetup(extra);
    if (exists && extra.localAppData !== undefined) s.mem.mkdirs(extra.localAppData);
    prepare(s);
    assert.deepEqual(await s.folders.acquire({ link: null, readFor: s.root }), { ok: false, reason: 'runtime-folder-unusable' }, why);
  };
  const runtime = path.win32.join(WIN.local, RUNTIME_FOLDER.name);
  await refuse(s => { s.mem.mkdirs('C:\\Decoy'); s.mem.add(runtime, 'link', { target: 'C:\\Decoy' }); }, 'runtime folder is a junction');
  await refuse(s => { s.mem.mkdirs(runtime); s.mem.mkdirs('C:\\Decoy'); s.mem.add(winRuns, 'link', { target: 'C:\\Decoy' }); }, 'parent is a junction');
  await refuse(s => { s.mem.mkdirs(runtime); s.mem.add(winRuns, 'directory', { reparse: true }); }, 'parent is another reparse point');
  await refuse(s => { s.mem.mkdirs(winRuns); s.mem.node(runtime)!.reparse = true; }, 'runtime folder is another reparse point');
  await refuse(() => undefined, 'network form', { localAppData: '\\\\server\\share\\Local' });
  await refuse(() => undefined, 'forward-slash network form', { localAppData: '//server/share/Local' });
  await refuse(() => undefined, 'device form', { localAppData: '\\\\?\\C:\\Users\\sample\\AppData\\Local' });
  await refuse(() => undefined, 'relative form', { localAppData: 'AppData\\Local' });
  await refuse(() => undefined, 'drive-relative form', { localAppData: 'C:Local' });
  await refuse(() => undefined, 'missing folder', { localAppData: 'C:\\Users\\sample\\Nowhere' }, false);
  await refuse(s => { s.env.localAppData = undefined; }, 'no value', { localAppData: undefined });
  // A folder that resolves onto a network share is not a local drive path, whatever its spelling.
  await refuse(s => { s.mem.realpathHook = (file, real) => /agent-progress-runtime/i.test(file) ? real.replace(/^C:/, '\\\\server\\share') : real; }, 'resolves to a network form');
  // Windows creates nothing outside the profile's folder: the local application data folder is not made.
  const s = winSetup({ localAppData: 'C:\\Users\\sample\\Nowhere' });
  await s.folders.acquire({ link: null, readFor: s.root });
  assert.equal(s.mem.exists('C:\\Users\\sample\\Nowhere'), false);
});

test('Windows: a runtime folder inside the root or a protected folder is refused, whatever the case or alias', async () => {
  const stateInRoot = path.win32.join(WIN.root, 'State');
  const cases: Array<[string, string]> = [[stateInRoot, 'in the root'], [stateInRoot.toLowerCase(), 'in another letter case'], [WIN.root, 'the root itself'], [WIN.root.toUpperCase(), 'the root in capitals']];
  for (const [local, why] of cases) {
    const s = winSetup();
    s.mem.mkdirs(stateInRoot);
    const before = s.mem.names(WIN.root).concat(s.mem.names(stateInRoot));
    const f = service({ ...s.env, localAppData: local }, { fs: s.mem });
    assert.deepEqual(await f.acquire({ link: s.root, readFor: s.root }), { ok: false, reason: 'runtime-folder-in-root' }, why);
    assert.deepEqual(s.mem.names(WIN.root).concat(s.mem.names(stateInRoot)), before, `${why}: nothing created`);
  }
  // Through a junction (an aliased parent), judged against a root spelled in another case.
  const s = winSetup();
  s.mem.mkdirs(stateInRoot);
  s.mem.mkdirs('C:\\Users\\sample\\AppData');
  s.mem.add('C:\\Users\\sample\\AppData\\Alias', 'link', { target: stateInRoot });
  const f = service({ ...s.env, localAppData: 'C:\\Users\\sample\\AppData\\Alias' }, { fs: s.mem });
  assert.deepEqual(await f.acquire({ link: s.root, readFor: winRoot('c:\\work\\SAMPLE') }), { ok: false, reason: 'runtime-folder-in-root' });
  assert.deepEqual(s.mem.names(stateInRoot), []);
  // A protected folder, spelled in another case.
  const p = winSetup({ protectedFolders: ['C:\\Users\\SAMPLE\\appdata\\local'] });
  assert.deepEqual(await p.folders.acquire({ link: null, readFor: p.root }), { ok: false, reason: 'runtime-folder-unusable' });
  assert.deepEqual(p.mem.names(WIN.local), []);
});

test('Windows: the link is a junction and is removed as a directory entry, never with unlink, and its target is untouched', async () => {
  const s = winSetup();
  const before = s.mem.names(path.win32.join(WIN.root, 'openspec')).concat(s.mem.names(WIN.root));
  const run = await acquired(s.folders, s.root, s.root);
  const link = path.win32.join(run.directory, 'openspec');
  assert.deepEqual(s.mem.calls('makeLink'), [link]);
  assert.deepEqual(await run.release(true), { removed: true, diagnostic: null });
  assert.deepEqual(s.mem.calls('unlink'), []);
  assert.deepEqual(s.mem.calls('rmdir'), [link, run.directory]);
  assert.deepEqual(s.mem.names(path.win32.join(WIN.root, 'openspec')).concat(s.mem.names(WIN.root)), before);
  assert.equal(s.mem.exists(path.win32.join(WIN.root, 'openspec', 'config.yaml')), true);
  assert.equal(s.mem.exists(run.directory), false);
});

test('Windows: a real directory, a file or another junction named openspec is left as found', async () => {
  const swaps: Array<[string, (s: ReturnType<typeof winSetup>, entry: string) => void]> = [
    ['a real directory', (s, entry) => { s.mem.add(entry, 'directory'); s.mem.add(path.win32.join(entry, 'precious.md'), 'file'); }],
    ['a file', (s, entry) => { s.mem.add(entry, 'file'); }],
    ['another junction', (s, entry) => { s.mem.add(entry, 'link', { target: WIN.other }); }],
  ];
  for (const [what, make] of swaps) {
    const s = winSetup();
    const run = await acquired(s.folders, null, s.root);
    const entry = path.win32.join(run.directory, 'openspec');
    make(s, entry);
    assert.deepEqual(await run.release(true), { removed: false, diagnostic: 'entry-not-run-link' }, what);
    assert.equal(s.mem.exists(entry), true, what);
    assert.deepEqual(s.mem.calls('rmdir').filter(file => file === entry || file === run.directory), [], what);
  }
  // A link replaced by another junction after it was made is not the link this run created.
  const s = winSetup();
  const run = await acquired(s.folders, s.root, s.root);
  const entry = path.win32.join(run.directory, 'openspec');
  await s.mem.rmdir(entry);
  s.mem.add(entry, 'link', { target: path.win32.join(WIN.root, 'openspec') });
  assert.deepEqual(await run.release(true), { removed: false, diagnostic: 'entry-not-run-link' });
  assert.equal(s.mem.exists(entry), true);
});

test('Windows: a busy entry (in use, or held by a scanner) is retried a bounded number of times', async () => {
  const s = winSetup();
  const run = await acquired(s.folders, s.root, s.root);
  const link = path.win32.join(run.directory, 'openspec');
  s.mem.faults.push({ op: 'rmdir', match: /openspec$/i, code: 'EPERM', times: 2 });
  assert.deepEqual(await run.release(true), { removed: true, diagnostic: null });
  assert.equal(s.mem.calls('rmdir').filter(file => file === link).length, 3);

  const t = winSetup();
  const held = await acquired(t.folders, t.root, t.root);
  t.mem.faults.push({ op: 'rmdir', match: /openspec$/i, code: 'EBUSY', times: 99 });
  assert.deepEqual(await held.release(true), { removed: false, diagnostic: 'entry-busy' });
  assert.equal(t.mem.calls('rmdir').filter(file => file.endsWith('openspec')).length, 4);
  assert.equal(t.mem.exists(path.win32.join(held.directory, 'openspec')), true);
  // The folder is released later, once the entry is no longer busy.
  t.mem.faults.length = 0;
  assert.deepEqual(await held.release(true), { removed: true, diagnostic: null });
});

test('Windows: leftovers meet the same criterion, with a junction as the entry', async () => {
  const s = winSetup();
  const old = s.mem.clock - OLD_MS;
  const make = (name: string, entries: Record<string, 'junction' | 'directory' | 'file'>, mtime = old) => {
    const dir = path.win32.join(winRuns, name);
    s.mem.mkdirs(dir);
    s.mem.node(dir)!.mtimeMs = mtime;
    for (const [entry, kind] of Object.entries(entries)) s.mem.add(path.win32.join(dir, entry), kind === 'junction' ? 'link' : kind, kind === 'junction' ? { target: path.win32.join(WIN.root, 'openspec') } : {});
    return dir;
  };
  const good = make(hex(1), { openspec: 'junction' });
  const young = make(hex(2), { openspec: 'junction' }, s.mem.clock);
  const odd = make('Run-One', { openspec: 'junction' });
  const real = make(hex(3), { openspec: 'directory' });
  const file = make(hex(4), { openspec: 'file' });
  const extra = make(hex(5), { openspec: 'junction', 'note.txt': 'file' });
  const empty = make(hex(6), {});
  const youngEmpty = make(hex(7), {}, s.mem.clock);
  const f = service(s.env, { fs: s.mem, now: () => s.mem.clock });
  const result = await f.clearLeftovers();
  assert.equal(result.cleared, 2);
  assert.equal(s.mem.exists(good), false);
  assert.equal(s.mem.exists(empty), false, 'an old empty run folder is cleared');
  assert.deepEqual(s.mem.calls('rmdir').filter(folder => folder === empty), [empty], 'by a plain folder removal');
  for (const kept of [young, odd, real, file, extra, youngEmpty]) assert.equal(s.mem.exists(kept), true, kept);
  assert.deepEqual(s.mem.calls('unlink'), []);
  assert.equal(s.mem.exists(path.win32.join(WIN.root, 'openspec', 'config.yaml')), true);
  assert.deepEqual(Object.fromEntries(result.left.map(e => [e.name, e.diagnostic])), {
    'Run-One': 'name-not-pattern', [hex(3)]: 'entry-not-run-link', [hex(4)]: 'entry-not-run-link', [hex(5)]: 'extra-entries',
  });
});

test('platform and file system must agree', () => {
  if (posix) assert.throws(() => createRunFolders({ environment: { platform: 'windows', localAppData: WIN.local, protectedFolders: [] }, fs: spied() }), RangeError);
  assert.throws(() => createRunFolders({ environment: { platform: 'posix', home: '/x', protectedFolders: [] }, fs: new MemFs() }), RangeError);
});
