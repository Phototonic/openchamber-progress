// Run folders: the only code that creates or removes the folders an OpenSpec command is started in.
// Starts no process. A run folder holds nothing but a link named `openspec` to the root's real `openspec`
// folder (a junction on Windows), or nothing, so that start-up configuration in a worktree is never loaded.
//
// Removal is the one place where this design could alter a worktree, so it is narrow:
//   * only after the command is reported to have exited;
//   * the entry itself is inspected with `lstat` and must be the link this run created;
//   * the link is removed as a link (`unlink` on Linux and macOS, directory-entry removal on Windows), then the
//     emptied folder is removed without descending into anything;
//   * no tree-removing call exists in this module or in its file-system interface (a source scan asserts it);
//   * anything unexpected is left exactly as found, with a fixed diagnostic.
//
// Every file-system decision goes through an injected `RunFs` so that the Windows rules run on any system in
// tests. `nodeRunFs()` is the real one.
import { randomBytes } from 'node:crypto';
import { homedir } from 'node:os';
import { promises as fsp, realpath as realpathCallback } from 'node:fs';
import path from 'node:path';
import {
  RUNTIME_FOLDER, RUN_FOLDER_CLEAR_AFTER_MS, isRunFolderName,
  type ConfinedRoot, type RouteReason, type RunFolder, type RunFolderAcquire, type RunFolderClearResult,
  type RunFolderDiagnostic, type RunFolders, type RuntimeEnvironment,
} from '../shared/openspec.ts';
import { isSupportedDirectory, type EntryKind } from './openspec-root.ts';

// ---------------------------------------------------------------------------------------------
// File-system dialect
// ---------------------------------------------------------------------------------------------

export interface RunStat {
  kind: EntryKind;
  /** Owner and mode are read on Linux and macOS only; on Windows no owner or ACL is ever asked for. */
  readonly uid: number | null;
  readonly mode: number;
  dev: bigint;
  ino: bigint;
  mtimeMs: number;
  /** Nanoseconds; 0n where the system cannot tell. With the inode it tells a link from one made in its place. */
  birthtimeNs: bigint;
  /** A reparse point that is not a link or junction, where the dialect can see one. Always false on POSIX. */
  reparse: boolean;
}

/**
 * The operations this module may use. Every one acts on exactly the entry named: there is deliberately no
 * operation that removes a tree, and `rmdir` and `unlink` take no options. Failures carry a `code`, as Node's do.
 */
export interface RunFs {
  readonly flavor: 'posix' | 'win32';
  /** The service's user id on Linux and macOS; null where the system has none. */
  readonly uid: number | null;
  /** The entry itself, never through a final link. Null when there is no such entry (ENOENT, ENOTDIR). */
  lstat(file: string): Promise<RunStat | null>;
  /** The canonical path by the system's native resolution. */
  realpath(file: string): Promise<string>;
  /** The canonical path by the runtime's own resolution (on Windows it can spell a folder differently). */
  realpathPlain(file: string): Promise<string>;
  /** Where the link at `file` points, as the system reports it. */
  readlink(file: string): Promise<string>;
  /** Create one folder; the parent must exist. Fails with EEXIST when the entry exists. */
  mkdir(file: string, mode: number): Promise<void>;
  /** Create a link at `file` to the folder `target`: a symbolic link, or a junction on Windows. */
  makeLink(target: string, file: string): Promise<void>;
  /** Remove the entry itself when it is a file or a link; fails on a folder. */
  unlink(file: string): Promise<void>;
  /** Remove one empty folder; on Windows also the way a junction is removed (the entry, never its target). */
  rmdir(file: string): Promise<void>;
  /** Names only. */
  readdir(directory: string): Promise<string[]>;
}

export const codeOf = (error: unknown): string =>
  typeof error === 'object' && error !== null && typeof (error as { code?: unknown }).code === 'string' ? (error as { code: string }).code : '';

export function nodeRunFs(): RunFs {
  const win = process.platform === 'win32';
  return {
    flavor: win ? 'win32' : 'posix',
    uid: typeof process.getuid === 'function' ? process.getuid() : null,
    async lstat(file) {
      try {
        const s = await fsp.lstat(file, { bigint: true });
        return {
          kind: s.isSymbolicLink() ? 'link' : s.isFile() ? 'file' : s.isDirectory() ? 'directory' : 'other',
          uid: Number(s.uid), mode: Number(s.mode), dev: s.dev, ino: s.ino, mtimeMs: Number(s.mtimeMs), birthtimeNs: s.birthtimeNs, reparse: false,
        };
      } catch (error) { if (['ENOENT', 'ENOTDIR'].includes(codeOf(error))) return null; throw error; }
    },
    realpath: file => new Promise<string>((resolve, reject) => realpathCallback.native(file, (error, resolved) => error ? reject(error) : resolve(resolved))),
    realpathPlain: file => fsp.realpath(file),
    readlink: file => fsp.readlink(file),
    mkdir: async (file, mode) => { await fsp.mkdir(file, { mode }); },
    makeLink: (target, file) => fsp.symlink(target, file, win ? 'junction' : 'dir'),
    unlink: file => fsp.unlink(file),
    rmdir: file => fsp.rmdir(file),
    readdir: directory => fsp.readdir(directory),
  };
}

// ---------------------------------------------------------------------------------------------
// Public shapes
// ---------------------------------------------------------------------------------------------

/** A run folder plus the re-check the command route makes after the command returned. */
export interface ServiceRunFolder extends RunFolder {
  /**
   * Whether the root's `openspec` folder (and the linked root's, when different) is still the folder the read
   * started with. False means the reply must be discarded as a conflict. Call it after the command returned.
   */
  unchanged(): Promise<boolean>;
}
export type RunAcquireCause = 'EACCES' | 'EPERM' | 'ELOOP';
type AcquireRefusal = Extract<RunFolderAcquire, { ok: false }> & { cause?: RunAcquireCause };
export type ServiceRunAcquire =
  | { ok: true; run: ServiceRunFolder }
  | AcquireRefusal;
type AcquireTarget = {
  link: ConfinedRoot | null;
  readFor: ConfinedRoot;
  /** Called by the owner of the first-command clearing pass, even if it finishes after the command stops waiting. */
  onClear?: (result: RunFolderClearResult) => void;
};
export interface ServiceRunFolders extends RunFolders {
  acquire(target: AcquireTarget): Promise<ServiceRunAcquire>;
}

function acquireRefusal(reason: AcquireRefusal['reason'], error?: unknown): AcquireRefusal {
  const code = codeOf(error);
  return code === 'EACCES' || code === 'EPERM' || code === 'ELOOP'
    ? { ok: false, reason, cause: code }
    : { ok: false, reason };
}

export interface RunFoldersOptions {
  environment: RuntimeEnvironment;
  /** The system's file system when omitted. Its flavor must agree with `environment.platform`. */
  fs?: RunFs;
  /** Milliseconds since the epoch; the system clock when omitted. */
  now?: () => number;
  /** Waits between attempts at a busy entry. */
  sleep?: (ms: number) => Promise<void>;
  /** Random bytes for run-folder names. */
  random?: (bytes: number) => Uint8Array;
  /** Attempts at one removal step before an entry that stays busy is left. */
  removalAttempts?: number;
  /** The longest a command waits for the first-command clearing pass; the pass then goes on unawaited. */
  clearBudgetMs?: number;
}

const CLEAR_BUDGET_MS = 2000;

/** The environment run folders are placed from, taken from the running service. */
export function runtimeEnvironmentFromProcess(protectedFolders: readonly string[], env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform): RuntimeEnvironment {
  const result: RuntimeEnvironment = { platform: platform === 'win32' ? 'windows' : 'posix', protectedFolders };
  if (env.XDG_STATE_HOME !== undefined) result.xdgStateHome = env.XDG_STATE_HOME;
  const home = env.HOME ?? (platform === 'win32' ? undefined : homedir());
  if (home !== undefined) result.home = home;
  if (env.LOCALAPPDATA !== undefined) result.localAppData = env.LOCALAPPDATA;
  return result;
}

// ---------------------------------------------------------------------------------------------
// Path rules
// ---------------------------------------------------------------------------------------------

export const pathOf = (flavor: 'posix' | 'win32') => flavor === 'win32' ? path.win32 : path.posix;
const foldCase = (flavor: 'posix' | 'win32', value: string): string => flavor === 'win32' ? value.toLowerCase() : value;
const samePath = (flavor: 'posix' | 'win32', a: string, b: string): boolean => foldCase(flavor, a) === foldCase(flavor, b);

/** The canonical path the system reports, reduced to a local drive form on Windows; null for a network or device form. */
function localForm(flavor: 'posix' | 'win32', resolved: string): string | null {
  if (flavor === 'posix') return resolved.startsWith('/') ? resolved : null;
  const plain = resolved.startsWith('\\\\?\\') ? resolved.slice(4) : resolved;
  return /^[A-Za-z]:[\\/]/.test(plain) ? plain : null;
}

/** `child` is `parent` or lies below it. Both are resolved, absolute paths. */
export function isInside(flavor: 'posix' | 'win32', child: string, parent: string): boolean {
  const sep = pathOf(flavor).sep;
  const c = foldCase(flavor, child), p = foldCase(flavor, parent);
  const base = p.endsWith(sep) ? p : p + sep;
  return c === p || c.startsWith(base);
}

export const busyCodes = (flavor: 'posix' | 'win32'): readonly string[] => flavor === 'win32' ? ['EBUSY', 'EPERM', 'EACCES'] : ['EBUSY'];
export const sameEntry = (a: RunStat, b: RunStat): boolean => a.dev === b.dev && a.ino === b.ino && a.birthtimeNs === b.birthtimeNs;
/** A link target as spelled by the system, reduced so that the spelling it was made with compares equal. */
function targetKey(flavor: 'posix' | 'win32', value: string): string {
  const plain = flavor === 'win32' ? value.replace(/^\\\\[?]\\|^\\[?][?]\\/, '').replace(/\//g, '\\') : value;
  return foldCase(flavor, plain.length > 3 ? plain.replace(/[\\/]+$/, '') : plain);
}

// ---------------------------------------------------------------------------------------------
// The place of run folders. Shared with the private copies of Beads stores, which have a parent of their own.
// ---------------------------------------------------------------------------------------------

type Refusal = Extract<RouteReason, 'runtime-folder-unusable' | 'runtime-folder-in-root'>;
export type PreparedRuns =
  | { state: 'ready'; runs: string; spelledRuns: string }
  | { state: 'absent' }
  | { state: 'refused'; reason: Refusal };
export type MadeRun =
  | { ok: true; name: string; directory: string; folder: RunStat; resolved: string; plain: string | null }
  /** `created`: a folder was made but cannot be used; the caller removes it by its own rules. */
  | { ok: false; created: { directory: string; folder: RunStat } | null; error?: unknown };
export interface RuntimePlace {
  /** `roots`: canonical folders the runs folder must not lie in. */
  prepare(create: boolean, roots: readonly string[]): Promise<PreparedRuns>;
  makeRun(runs: string): Promise<MadeRun>;
}

export function createRuntimePlace(fs: RunFs, env: RuntimeEnvironment, parentName: string, random: (bytes: number) => Uint8Array = randomBytes): RuntimePlace {
  if ((env.platform === 'windows') !== (fs.flavor === 'win32')) throw new RangeError('platform');
  const flavor = fs.flavor;
  const P = pathOf(flavor);

  const trimmed = (value: string): string => value.length > 3 ? value.replace(/[\\/]+$/, '') : value;

  /** The state folder as a chain of folders: the first must exist, later ones are created when absent. Null when unusable. */
  function baseChain(): string[] | null {
    if (env.platform === 'windows') {
      const local = env.localAppData;
      return local !== undefined && isSupportedDirectory(local, 'win32') ? [trimmed(local)] : null;
    }
    const xdg = env.xdgStateHome;
    // An explicit value that cannot be used is an error, never a reason to fall back; an empty one is not set.
    if (xdg !== undefined && xdg !== '') {
      if (!isSupportedDirectory(xdg, 'posix')) return null;
      const explicit = trimmed(xdg);
      return [P.dirname(explicit), explicit];
    }
    const home = env.home;
    if (home === undefined || !isSupportedDirectory(home, 'posix')) return null;
    const h = trimmed(home);
    return [h, P.join(h, '.local'), P.join(h, '.local', 'state')];
  }

  /** `file` resolved through its deepest existing ancestor, so a location can be judged before anything is created. */
  async function resolveProspective(file: string): Promise<string> {
    const tail: string[] = [];
    let current = file;
    for (let depth = 0; depth < 64; depth++) {
      try {
        const real = await fs.realpath(current);
        return tail.length === 0 ? real : P.join(real, ...tail.reverse());
      } catch (error) {
        if (!['ENOENT', 'ENOTDIR'].includes(codeOf(error))) throw error;
        const parent = P.dirname(current);
        if (parent === current) throw error;
        tail.push(P.basename(current));
        current = parent;
      }
    }
    throw new RangeError('depth');
  }

  async function protectedForms(): Promise<string[]> {
    const forms: string[] = [];
    let folders: readonly string[];
    try { folders = env.protectedFolders; } catch {
      // Protected-folder discovery reports its own failure. Its filesystem code does not describe the runtime folder.
      throw new Error('protected-folders-unavailable');
    }
    for (const folder of folders) {
      forms.push(folder);
      try { forms.push(await resolveProspective(folder)); } catch { /* the form as given still counts */ }
    }
    return forms;
  }

  /** Why a runs folder at this resolved place may not be used, if it may not. */
  async function locationRefusal(runs: string, roots: readonly string[]): Promise<Refusal | null> {
    for (const root of roots) if (isInside(flavor, runs, root)) return 'runtime-folder-in-root';
    for (const folder of await protectedForms()) if (isInside(flavor, runs, folder)) return 'runtime-folder-unusable';
    return null;
  }

  /** A real directory of the service's user, with no group or other write bit; on Windows only a real, non-link directory on a local drive path. */
  async function usableDirectory(directory: string): Promise<boolean> {
    const s = await fs.lstat(directory);
    if (s === null || s.kind !== 'directory' || s.reparse) return false;
    if (flavor === 'posix') {
      if (fs.uid === null || s.uid !== fs.uid || (s.mode & 0o022) !== 0) return false;
    } else if (!isSupportedDirectory(directory, 'win32')) return false;
    const real = localForm(flavor, await fs.realpath(directory));
    return real !== null && samePath(flavor, real, directory);
  }

  /** True when this call made the folder; false when it already existed. */
  async function makeFolder(directory: string): Promise<boolean> {
    try { await fs.mkdir(directory, 0o700); return true; }
    catch (error) { if (codeOf(error) === 'EEXIST') return false; throw error; }
  }

  /**
   * The runs folder, validated. With `create` false nothing is ever created: a missing folder is `absent`. The
   * location is judged on the path as it will resolve before the first folder is made, then again on the real one.
   */
  async function prepare(create: boolean, roots: readonly string[]): Promise<PreparedRuns> {
    const unusable: PreparedRuns = { state: 'refused', reason: 'runtime-folder-unusable' };
    const chain = baseChain();
    if (chain === null) return unusable;
    const last = chain[chain.length - 1]!;
    const prospectiveBase = localForm(flavor, await resolveProspective(last));
    if (prospectiveBase === null) return unusable;
    const prospectiveRuns = P.join(prospectiveBase, RUNTIME_FOLDER.name, parentName);
    const early = await locationRefusal(prospectiveRuns, roots);
    if (early !== null) return { state: 'refused', reason: early };

    // The state folder itself: the first element must exist; the rest are made when absent (never on Windows,
    // where the chain has one element).
    if (await fs.lstat(chain[0]!) === null) return unusable;
    for (const element of chain.slice(1)) {
      if (await fs.lstat(element) !== null) continue;
      if (!create) return { state: 'absent' };
      await makeFolder(element);
    }
    const baseReal = localForm(flavor, await fs.realpath(last));
    if (baseReal === null) return unusable;
    const baseStat = await fs.lstat(baseReal);
    if (baseStat === null || baseStat.kind !== 'directory' || baseStat.reparse) return unusable;
    if (flavor === 'win32' && !isSupportedDirectory(baseReal, 'win32')) return unusable;

    const runtime = P.join(baseReal, RUNTIME_FOLDER.name);
    const runs = P.join(runtime, parentName);
    for (const folder of [runtime, runs]) {
      if (await fs.lstat(folder) === null) {
        if (!create) return { state: 'absent' };
        await makeFolder(folder);
      }
      if (!await usableDirectory(folder)) return unusable;
    }
    const late = await locationRefusal(runs, roots);
    if (late !== null) return { state: 'refused', reason: late };
    return { state: 'ready', runs, spelledRuns: P.join(last, RUNTIME_FOLDER.name, parentName) };
  }

  /** Make one run folder with a new random name below the validated runs folder, and prove that it is the folder just made. */
  async function makeRun(runs: string): Promise<MadeRun> {
    let name = '';
    let directory = '';
    let folder: RunStat | null = null;
    try {
      for (let tries = 0; tries < 8 && folder === null; tries++) {
        name = Buffer.from(random(RUNTIME_FOLDER.nameBytes)).toString('hex');
        if (!isRunFolderName(name)) return { ok: false, created: null };
        directory = P.join(runs, name);
        if (await makeFolder(directory)) folder = await fs.lstat(directory);
      }
    } catch (error) { return { ok: false, created: null, error }; }
    if (folder === null) return { ok: false, created: null };
    const created = { directory, folder };
    if (folder.kind !== 'directory' || (flavor === 'posix' && (fs.uid === null || folder.uid !== fs.uid || (folder.mode & 0o022) !== 0))) return { ok: false, created };
    // The command's working directory is the resolved folder, and must be the folder just made.
    let resolved: string | null = null;
    let plain: string | null = null;
    let error: unknown;
    try {
      resolved = localForm(flavor, await fs.realpath(directory));
      try { plain = localForm(flavor, await fs.realpathPlain(directory)); } catch { /* optional alternate spelling */ }
    } catch (caught) { error = caught; }
    if (resolved === null || !samePath(flavor, resolved, directory)) return { ok: false, created, error };
    return { ok: true, name, directory, folder, resolved, plain };
  }

  return { prepare, makeRun };
}

// ---------------------------------------------------------------------------------------------
// The module
// ---------------------------------------------------------------------------------------------

type Removal = { removed: boolean; diagnostic: RunFolderDiagnostic | null };

const MAX_LEFTOVERS_EXAMINED = 1000;
const emptyClear = (state: RunFolderClearResult['state']): RunFolderClearResult => ({ state, cleared: 0, left: [] });

export function createRunFolders(options: RunFoldersOptions): ServiceRunFolders {
  const fs = options.fs ?? nodeRunFs();
  const env = options.environment;
  const place = createRuntimePlace(fs, env, RUNTIME_FOLDER.runsName, options.random);
  const flavor = fs.flavor;
  const P = pathOf(flavor);
  const now = options.now ?? Date.now;
  const sleep = options.sleep ?? (ms => new Promise<void>(resolve => setTimeout(resolve, ms)));
  const requested = options.removalAttempts ?? 4;
  const attempts = Number.isFinite(requested) ? Math.max(1, Math.min(10, Math.floor(requested))) : 4;
  const budget = options.clearBudgetMs !== undefined && Number.isFinite(options.clearBudgetMs) ? Math.max(0, options.clearBudgetMs) : CLEAR_BUDGET_MS;
  const linkName = RUNTIME_FOLDER.linkName;
  let clearedOnce: Promise<void> | null = null;
  let clearWaitSpent = false;
  let reportedUnexamined = false;

  // ---- Removal -------------------------------------------------------------------------------

  /** One removal step, retried a bounded number of times while the entry is busy. Null on success. */
  async function attempt(step: () => Promise<void>, otherwise: RunFolderDiagnostic): Promise<RunFolderDiagnostic | null> {
    const busy = busyCodes(flavor);
    for (let n = 1; ; n++) {
      try { await step(); return null; }
      catch (error) {
        const code = codeOf(error);
        if (code === 'ENOENT') return null;
        if (busy.includes(code)) {
          if (n >= attempts) return 'entry-busy';
          await sleep(25 * n);
          continue;
        }
        return ['ENOTEMPTY', 'EEXIST'].includes(code) ? 'extra-entries' : otherwise;
      }
    }
  }

  /**
   * Remove a run folder: its link (as a link) and then the emptied folder, or leave everything as found.
   * `own` is set for the folder this run created (identity of the folder and of its link); a leftover has no
   * such record and is judged by the criterion alone.
   */
  async function dismantle(directory: string, own: { folder: RunStat; link: RunStat | null; target: string | null } | null): Promise<Removal> {
    const left = (diagnostic: RunFolderDiagnostic): Removal => ({ removed: false, diagnostic });
    const folder = await fs.lstat(directory);
    if (folder === null) return { removed: true, diagnostic: null };
    // A link or any other entry in the folder's place is never listed: listing would follow it.
    if (folder.kind !== 'directory' || folder.reparse) return left('entry-not-run-link');
    if (own !== null && !sameEntry(folder, own.folder)) return left('entry-not-run-link');
    let names: string[];
    try { names = await fs.readdir(directory); } catch { return left('link-not-removed'); }
    // Everything is judged before anything is removed: an extra entry means the link stays too.
    if (names.some(name => name !== linkName)) return left('extra-entries');
    const hasEntry = names.includes(linkName);
    // A leftover is cleared when it holds nothing or only the link (an empty one is removed by `rmdir` alone). A
    // folder this run made holds the link only if the run created it.
    if (own !== null && !own.link && hasEntry) return left('entry-not-run-link');
    if (hasEntry) {
      const entryPath = P.join(directory, linkName);
      const entry = await fs.lstat(entryPath);
      if (entry !== null) {
        if (entry.kind !== 'link' || entry.reparse) return left('entry-not-run-link');
        if (own?.link && !sameEntry(entry, own.link)) return left('entry-not-run-link');
        // The identity can be reused by a link made in its place; where it points cannot.
        if (own?.target != null) {
          let pointsTo: string;
          try { pointsTo = await fs.readlink(entryPath); } catch { return left('entry-not-run-link'); }
          if (targetKey(flavor, pointsTo) !== targetKey(flavor, own.target)) return left('entry-not-run-link');
        }
        // The link itself, never its target: unlink on Linux and macOS, the directory entry on Windows.
        const failed = await attempt(() => flavor === 'win32' ? fs.rmdir(entryPath) : fs.unlink(entryPath), 'link-not-removed');
        if (failed !== null) return left(failed);
      }
    }
    const failed = await attempt(() => fs.rmdir(directory), 'link-not-removed');
    return failed === null ? { removed: true, diagnostic: null } : left(failed);
  }

  async function clearPass(runs: string): Promise<RunFolderClearResult> {
    let names: string[];
    try { names = (await fs.readdir(runs)).sort(); } catch { return emptyClear('unexamined'); }
    const result = emptyClear(names.length > MAX_LEFTOVERS_EXAMINED ? 'capped' : 'examined');
    for (const name of names.slice(0, MAX_LEFTOVERS_EXAMINED)) {
      try {
        const directory = P.join(runs, name);
        const s = await fs.lstat(directory);
        if (s === null) continue;
        // Only entries older than the longest request plus the margin are touched: a newer one may be in use by another service.
        if (!(now() - s.mtimeMs > RUN_FOLDER_CLEAR_AFTER_MS)) continue;
        if (!isRunFolderName(name)) { result.left.push({ name, diagnostic: 'name-not-pattern' }); continue; }
        const removal = await dismantle(directory, null);
        if (removal.removed) result.cleared++;
        else if (removal.diagnostic !== null) result.left.push({ name, diagnostic: removal.diagnostic });
      } catch { result.left.push({ name, diagnostic: 'link-not-removed' }); }
    }
    return result;
  }

  // ---- Public --------------------------------------------------------------------------------

  async function acquire(target: AcquireTarget): Promise<ServiceRunAcquire> {
    const watched = target.link !== null && target.link !== target.readFor ? [target.readFor, target.link] : [target.readFor];
    const reportClear = (result: RunFolderClearResult): void => {
      if (target.onClear === undefined) return;
      if (result.state === 'unexamined' && reportedUnexamined) return;
      reportedUnexamined = result.state === 'unexamined';
      try { target.onClear(result); } catch { /* diagnostics must not affect acquisition */ }
    };
    const refusePreparation = (reason: Refusal, error?: unknown): AcquireRefusal => {
      if (clearedOnce === null) reportClear(emptyClear('unexamined'));
      return acquireRefusal(reason, error);
    };
    let prepared: PreparedRuns;
    try { prepared = await place.prepare(true, watched.map(root => root.facts.canonicalPath)); } catch (error) { return refusePreparation('runtime-folder-unusable', error); }
    if (prepared.state === 'refused') return refusePreparation(prepared.reason);
    if (prepared.state === 'absent') return refusePreparation('runtime-folder-unusable');
    // The first command of a service run clears old leftovers; concurrent first commands wait for the same pass.
    // A pass that could not list the parent is not remembered, so the next command tries again. No command waits
    // longer than the budget for it: a slow or hung file system must not hold every command, and a pass that
    // goes on after the budget runs unawaited and still reports when it finishes.
    if (clearedOnce === null) {
      const pass = clearPass(prepared.runs).catch(() => emptyClear('unexamined')).then(result => {
        if (result.state === 'unexamined') clearedOnce = null;
        reportClear(result);
      });
      clearedOnce = pass;
    }
    if (!clearWaitSpent) {
      const pass = clearedOnce;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const outOfTime = new Promise<'late'>(resolve => { timer = setTimeout(() => resolve('late'), budget); });
      const outcome = await Promise.race([pass.then(() => 'done' as const), outOfTime]);
      clearTimeout(timer);
      if (outcome === 'late') clearWaitSpent = true;
    }

    const made = await place.makeRun(prepared.runs);
    if (!made.ok) {
      if (made.created !== null) await dismantle(made.created.directory, { folder: made.created.folder, link: null, target: null }).catch(() => undefined);
      return acquireRefusal('runtime-folder-unusable', made.error);
    }
    const { name, directory, folder: created, resolved, plain } = made;

    let linkStat: RunStat | null = null;
    const spellings: string[] = [];
    if (target.link !== null) {
      const linkPath = P.join(directory, linkName);
      let linkError: unknown;
      try {
        // The only thing ever created in a run folder. If this fails nothing stands in its place.
        await fs.makeLink(target.link.facts.confinementBase, linkPath);
        linkStat = await fs.lstat(linkPath);
      } catch (error) { linkError = error; }
      if (linkStat === null || linkStat.kind !== 'link') {
        // Whatever stands there is not removed; the folder this call made goes only when it is empty.
        await dismantle(directory, { folder: created, link: null, target: null }).catch(() => undefined);
        return acquireRefusal('link-not-created', linkError);
      }
      for (const candidate of [P.join(prepared.spelledRuns, name, linkName), P.join(resolved, linkName), ...(plain === null ? [] : [P.join(plain, linkName)])]) {
        if (!spellings.some(known => samePath(flavor, known, candidate))) spellings.push(candidate);
      }
    }

    let outcome: Removal | null = null;
    let releasing: Promise<Removal> | null = null;
    const run: ServiceRunFolder = {
      directory: resolved,
      linkSpellings: spellings,
      async release(commandExited) {
        if (outcome !== null) return outcome;
        // Removal never starts before the command is known to have exited.
        if (commandExited !== true) return { removed: false, diagnostic: 'not-exited' };
        releasing ??= dismantle(directory, { folder: created, link: linkStat, target: target.link?.facts.confinementBase ?? null }).catch((): Removal => ({ removed: false, diagnostic: 'link-not-removed' }));
        const result = await releasing;
        if (result.removed) outcome = result; else releasing = null;
        return result;
      },
      async unchanged() {
        for (const root of watched) if (!await root.stillCurrent()) return false;
        return true;
      },
    };
    return { ok: true, run };
  }

  async function clearLeftovers(): Promise<RunFolderClearResult> {
    // Never creates anything: with no runtime folder there is nothing to clear.
    let prepared: PreparedRuns;
    try { prepared = await place.prepare(false, []); } catch { return emptyClear('unexamined'); }
    return prepared.state === 'ready' ? clearPass(prepared.runs) : emptyClear(prepared.state === 'absent' ? 'absent' : 'unexamined');
  }

  return { acquire, clearLeftovers };
}
