// The private copy of a Beads store: the only code that writes and removes the folders `bd` works in. `bd` locks and
// rewrites a store even with `--readonly`, so it is given a copy of known files and never the store. Starts no process.
//
// Two rules matter most:
//   * The source is only listed and opened for reading, through `beads-store.ts`. No path of it ever reaches a call here.
//   * Everything created or removed lies in a folder this module made below `beads-runs`. Removal enters only the folders
//     of the fixed layout, each checked to be a real folder, unlinks what is in them entry by entry and removes the
//     emptied folders. A link is removed as a link. No tree-removing call exists here (a source scan asserts it), and a
//     folder that is not part of the layout is left and reported.
//
// One copy serves several commands. Who asked for it holds it, every command holds it while it runs, and the last one
// to let go removes it. The rules in words are in docs/contracts.md ("The private copy").
import { constants, promises as fsp } from 'node:fs';
import {
  BEADS_LIMITS, BEADS_RUN_FOLDER, isBeadsDatabaseName, type BeadsStoreReason,
} from '../shared/beads.ts';
import { isRunFolderName, type RuntimeEnvironment } from '../shared/openspec.ts';
import { BEADS_SETTLE_MS, type BeadsSourceFile, type FoundBeadsStore } from './beads-store.ts';
import type { CommandFolder } from './command-process.ts';
import { busyCodes, codeOf, createRuntimePlace, nodeRunFs, pathOf, sameEntry, type PreparedRuns, type RunFs, type RunStat } from './openspec-runfolder.ts';

// ---------------------------------------------------------------------------------------------
// Public shapes
// ---------------------------------------------------------------------------------------------

/** The run folder's file system with the one way to make a file: new, for the owner only, never through a link. */
export interface BeadsCopyFs extends RunFs {
  create(file: string): Promise<{ write(bytes: Uint8Array): Promise<void>; close(): Promise<void> }>;
}

/** Fixed codes for what a removal left behind. Never a path or a system message. */
export const BEADS_COPY_DIAGNOSTICS = ['unexpected-folder', 'not-a-run-folder', 'entry-busy', 'entry-not-removed', 'name-not-pattern', 'not-exited'] as const;
export type BeadsCopyDiagnostic = typeof BEADS_COPY_DIAGNOSTICS[number];
/** `removed` false without a diagnostic: another user still holds the copy. */
export interface BeadsRemoval { removed: boolean; diagnostic: BeadsCopyDiagnostic | null }
export interface BeadsClearResult { state: 'absent' | 'unexamined' | 'examined' | 'capped'; cleared: number; left: { name: string; diagnostic: BeadsCopyDiagnostic }[] }
export type BeadsCopyEvent = { kind: 'cleared'; result: BeadsClearResult } | { kind: 'left'; diagnostic: BeadsCopyDiagnostic };

/** What one command starts in. */
export interface BeadsCommandFolder extends CommandFolder {
  /** HOME, the temporary folder and BEADS_DIR, all inside the copy. For `CommandSpec.environment`. */
  readonly environment: Readonly<Record<string, string>>;
}
export interface BeadsRunFolder {
  /** One use for one start of a command: give it to `CommandSpec.acquire`. Each call is a new use, so a second start after a failed one works. */
  acquire(): Promise<{ ok: true; run: BeadsCommandFolder } | { ok: false; reason: 'copy-failed' }>;
  /** Ends the hold of who asked for the folder. Call it once no further command will be started; commands still running keep the folder until they exit. */
  release(): Promise<BeadsRemoval>;
}
export interface BeadsCopy extends BeadsRunFolder {
  /** The freshness mark of exactly what was copied. */
  readonly mark: string;
}
/** `conflict`: the store was replaced since it was found. `request-timed-out`: the signal ended the copy. */
export type BeadsCopyRefusal = BeadsStoreReason | 'request-timed-out' | 'conflict';
export type BeadsCopyResult = { ok: true; copy: BeadsCopy } | { ok: false; reason: BeadsCopyRefusal };
export type BeadsBlankResult = { ok: true; folder: BeadsRunFolder } | { ok: false; reason: BeadsCopyRefusal };

export interface BeadsCopies {
  /** Waits while `BEADS_COPIES_AT_ONCE` copies exist, no longer than the signal allows. */
  copy(store: FoundBeadsStore, signal?: AbortSignal): Promise<BeadsCopyResult>;
  /** The same folder without any data, for the version command: nothing is copied before the version is known. */
  blank(store: FoundBeadsStore, signal?: AbortSignal): Promise<BeadsBlankResult>;
  /** The clean-up pass on its own. Creates nothing. */
  clearLeftovers(): Promise<BeadsClearResult>;
  /** For the end of the service: ends copies in progress, starts no new one and resolves once every copy is removed. A copy whose command cannot be ended keeps it waiting, so the caller bounds the wait. */
  shutdown(): Promise<void>;
}

export interface BeadsCopiesOptions {
  environment: RuntimeEnvironment;
  /** The system's own when omitted. */
  fs?: BeadsCopyFs;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  random?: (bytes: number) => Uint8Array;
  /** The longest a request waits for the first clean-up pass, which then goes on by itself. */
  clearBudgetMs?: number;
  observe?: (event: BeadsCopyEvent) => void;
}

/** Copies that exist at once over all requests. Each may take 256 MiB. */
export const BEADS_COPIES_AT_ONCE = 2;

export function nodeBeadsCopyFs(): BeadsCopyFs {
  return {
    ...nodeRunFs(),
    async create(file) {
      const handle = await fsp.open(file, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | (constants.O_NOFOLLOW ?? 0), 0o600);
      return {
        async write(bytes) { for (let at = 0; at < bytes.length;) at += (await handle.write(bytes, at)).bytesWritten; },
        close: () => handle.close(),
      };
    },
  };
}

// ---------------------------------------------------------------------------------------------
// The layout
// ---------------------------------------------------------------------------------------------

/** The folders that may be entered, and what may be below them. */
type Layout = (name: string) => Layout | null;
const nothing: Layout = () => null;
const folders = (known: Record<string, Layout>): Layout => name => Object.hasOwn(known, name) ? known[name]! : null;
const database = folders({ '.dolt': folders({ noms: folders({ oldgen: nothing }), temptf: nothing }) });
/** A leftover does not say which database it holds, so any usable name counts. */
const databases: Layout = name => isBeadsDatabaseName(name) ? database : null;
const RUN_LAYOUT = folders({
  [BEADS_RUN_FOLDER.storeName]: folders({ embeddeddolt: databases }),
  // `bd` keeps its settings folder there. The other two are made on Windows, where programs ask for them by variable.
  [BEADS_RUN_FOLDER.homeName]: folders({ '.dolt': nothing, AppData: folders({ Roaming: nothing, Local: nothing }) }),
  [BEADS_RUN_FOLDER.workName]: nothing,
  [BEADS_RUN_FOLDER.temporaryName]: nothing,
});

const CHUNK_BYTES = 1024 * 1024;
const REMOVAL_ATTEMPTS = 4;
const CLEAR_BUDGET_MS = 2000;
const MAX_LEFTOVERS_EXAMINED = 1000;
const NEUTRAL_REPO_STATE = '{"head":"refs/heads/main","remotes":{},"backups":{},"branches":{}}\n';

/** The reason a copy ended with, thrown inside this module only. */
class Ended extends Error {
  readonly reason: BeadsCopyRefusal;
  constructor(reason: BeadsCopyRefusal) { super(reason); this.reason = reason; }
}

interface Made { directory: string; created: RunStat }

export function createBeadsCopies(options: BeadsCopiesOptions): BeadsCopies {
  const fs = options.fs ?? nodeBeadsCopyFs();
  const place = createRuntimePlace(fs, options.environment, BEADS_RUN_FOLDER.parentName, options.random);
  const P = pathOf(fs.flavor);
  const now = options.now ?? Date.now;
  const sleep = options.sleep ?? (ms => new Promise<void>(resolve => setTimeout(resolve, ms)));
  const budget = options.clearBudgetMs ?? CLEAR_BUDGET_MS;
  const observe = (event: BeadsCopyEvent): void => { try { options.observe?.(event); } catch { /* an observer cannot keep a copy */ } };

  const ending = new AbortController();
  /** Copies being made, and copies in use: the end of the service waits for both. */
  const working = new Set<Promise<unknown>>();
  const held = new Set<Promise<unknown>>();
  /** Copies whose removal did not finish (an entry was busy). They are tried again before the next copy and at the end. */
  const unfinished = new Set<Made>();

  // ---- Places ---------------------------------------------------------------------------------

  let places = BEADS_COPIES_AT_ONCE;
  const queue: (() => void)[] = [];
  const givePlace = (): void => { const next = queue.shift(); if (next === undefined) places++; else next(); };
  /** Settles with a place, to be given back once when the folder is gone, or with none when `stop` comes first. */
  function takePlace(stop: AbortSignal): Promise<boolean> {
    if (stop.aborted) return Promise.resolve(false);
    if (places > 0) { places--; return Promise.resolve(true); }
    return new Promise(resolve => {
      const enter = (): void => { stop.removeEventListener('abort', leave); resolve(true); };
      const leave = (): void => { queue.splice(queue.indexOf(enter), 1); resolve(false); };
      queue.push(enter);
      stop.addEventListener('abort', leave, { once: true });
    });
  }

  // ---- Removal --------------------------------------------------------------------------------

  /** One removal step, retried while the entry is busy. Null on success. */
  async function step(act: () => Promise<void>): Promise<BeadsCopyDiagnostic | null> {
    for (let n = 1; ; n++) {
      try { await act(); return null; } catch (error) {
        const code = codeOf(error);
        if (code === 'ENOENT') return null;
        if (!busyCodes(fs.flavor).includes(code)) return 'entry-not-removed';
        if (n >= REMOVAL_ATTEMPTS) return 'entry-busy';
        await sleep(25 * n);
      }
    }
  }

  /** A file or link by its own name. On Windows a link to a folder is a folder entry; removing that never reaches its target. */
  async function unlinkEntry(file: string, kind: RunStat['kind']): Promise<void> {
    try { await fs.unlink(file); } catch (error) {
      if (fs.flavor !== 'win32' || kind !== 'link' || codeOf(error) === 'ENOENT') throw error;
      await fs.rmdir(file);
    }
  }

  /** Remove what is in a real folder of the layout. The first thing that had to stay is returned; the rest is removed all the same, because it is private data. */
  async function empty(directory: string, before: RunStat, layout: Layout): Promise<BeadsCopyDiagnostic | null> {
    const names = await fs.readdir(directory);
    const after = await fs.lstat(directory);
    if (after === null) return null;
    if (after.kind !== 'directory' || !sameEntry(after, before)) return 'not-a-run-folder';
    let left: BeadsCopyDiagnostic | null = null;
    for (const name of names) {
      const file = P.join(directory, name);
      const entry = await fs.lstat(file);
      if (entry === null) continue;
      let problem: BeadsCopyDiagnostic | null;
      if (entry.kind !== 'directory') problem = await step(() => unlinkEntry(file, entry.kind));
      else {
        const inner = entry.reparse ? null : layout(name);
        problem = inner === null ? 'unexpected-folder' : await empty(file, entry, inner) ?? await step(() => fs.rmdir(file));
      }
      left ??= problem;
    }
    return left;
  }

  /** Remove a run folder. `created` is set for one this service made; a leftover is judged by name and age before. */
  async function dismantle(directory: string, created: RunStat | null): Promise<BeadsRemoval> {
    const left = (diagnostic: BeadsCopyDiagnostic): BeadsRemoval => ({ removed: false, diagnostic });
    try {
      const folder = await fs.lstat(directory);
      if (folder === null) return { removed: true, diagnostic: null };
      if (folder.kind !== 'directory' || folder.reparse || (created !== null && !sameEntry(folder, created))) return left('not-a-run-folder');
      const problem = await empty(directory, folder, RUN_LAYOUT) ?? await step(() => fs.rmdir(directory));
      return problem === null ? { removed: true, diagnostic: null } : left(problem);
    } catch { return left('entry-not-removed'); }
  }

  /** Remove a folder this service made, and remember it when something was only busy. */
  async function discard(made: Made): Promise<BeadsRemoval> {
    const removal = await dismantle(made.directory, made.created);
    // An unexpected folder stays whatever is tried, and something else in the folder's place is not ours.
    if (removal.diagnostic === 'entry-busy' || removal.diagnostic === 'entry-not-removed') unfinished.add(made); else unfinished.delete(made);
    if (removal.diagnostic !== null) observe({ kind: 'left', diagnostic: removal.diagnostic });
    return removal;
  }
  const discardUnfinished = async (): Promise<void> => { for (const made of [...unfinished]) await discard(made); };

  // ---- Leftovers of an earlier service --------------------------------------------------------

  let clearedOnce: Promise<void> | null = null;
  let clearWaitSpent = false;

  async function clearPass(runs: string): Promise<BeadsClearResult> {
    let names: string[];
    try { names = (await fs.readdir(runs)).sort(); } catch { return { state: 'unexamined', cleared: 0, left: [] }; }
    const result: BeadsClearResult = { state: names.length > MAX_LEFTOVERS_EXAMINED ? 'capped' : 'examined', cleared: 0, left: [] };
    for (const name of names.slice(0, MAX_LEFTOVERS_EXAMINED)) {
      try {
        const directory = P.join(runs, name);
        const s = await fs.lstat(directory);
        // A newer one may be in use by another service.
        if (s === null || !(now() - s.mtimeMs > BEADS_RUN_FOLDER.clearAfterMs)) continue;
        if (!isRunFolderName(name)) { result.left.push({ name, diagnostic: 'name-not-pattern' }); continue; }
        const removal = await dismantle(directory, s);
        if (removal.removed) result.cleared++; else result.left.push({ name, diagnostic: removal.diagnostic ?? 'entry-not-removed' });
      } catch { result.left.push({ name, diagnostic: 'entry-not-removed' }); }
    }
    return result;
  }

  /** Before the first copy of a service run. Requests that come at once wait for the same pass, none of them longer than the budget. */
  async function clearFirst(runs: string): Promise<void> {
    clearedOnce ??= clearPass(runs).then(result => {
      if (result.state === 'unexamined') clearedOnce = null;
      observe({ kind: 'cleared', result });
    });
    if (clearWaitSpent) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<true>(resolve => { timer = setTimeout(() => resolve(true), budget); });
    clearWaitSpent = await Promise.race([clearedOnce.then(() => false), late]);
    clearTimeout(timer);
  }

  // ---- Making a folder ------------------------------------------------------------------------

  async function makeFolder(store: FoundBeadsStore): Promise<Made & { inner: Record<'store' | 'home' | 'work' | 'tmp', string> }> {
    let prepared: PreparedRuns;
    try { prepared = await place.prepare(true, store.folders); } catch { throw new Ended('runtime-folder-unusable'); }
    if (prepared.state !== 'ready') throw new Ended(prepared.state === 'refused' ? prepared.reason : 'runtime-folder-unusable');
    await clearFirst(prepared.runs);
    await discardUnfinished();
    const run = await place.makeRun(prepared.runs);
    if (!run.ok) {
      if (run.created !== null) await dismantle(run.created.directory, run.created.folder);
      throw new Ended('runtime-folder-unusable');
    }
    const made: Made = { directory: run.resolved, created: run.folder };
    const at = (name: string): string => P.join(run.resolved, name);
    const inner = { store: at(BEADS_RUN_FOLDER.storeName), home: at(BEADS_RUN_FOLDER.homeName), work: at(BEADS_RUN_FOLDER.workName), tmp: at(BEADS_RUN_FOLDER.temporaryName) };
    const appData = P.join(inner.home, 'AppData');
    const more = fs.flavor === 'win32' ? [appData, P.join(appData, 'Roaming'), P.join(appData, 'Local')] : [];
    try { for (const folder of [...Object.values(inner), ...more]) await fs.mkdir(folder, 0o700); }
    catch { await discard(made); throw new Ended('copy-failed'); }
    return { ...made, inner };
  }

  /** Every write goes through here: a full disk or any other failure of our own folder is `copy-failed`, never a reason about the store. */
  const ours = async <T>(act: () => Promise<T>): Promise<T> => { try { return await act(); } catch { throw new Ended('copy-failed'); } };
  const writeText = (file: string, text: string): Promise<void> => ours(async () => {
    const out = await fs.create(file);
    try { await out.write(Buffer.from(text)); } finally { await out.close(); }
  });

  /** Copy one listed file. The reason to try the whole store again when it is no longer what was listed, otherwise null. */
  async function copyFile(store: FoundBeadsStore, file: BeadsSourceFile, target: string, buffer: Uint8Array, check: () => void): Promise<BeadsStoreReason | null> {
    const source = await store.open(file);
    if (source.state === 'changed') return source.otherwise;
    if (source.state !== 'open') throw new Ended(source.state === 'conflict' ? 'conflict' : source.reason);
    try {
      const out = await ours(() => fs.create(target));
      let at = 0;
      try {
        // One byte more than was listed is asked for, so a file that grew is noticed and the listed total stays the limit.
        while (at <= file.size) {
          check();
          let got: number;
          try { got = await source.handle.read(buffer.subarray(0, Math.min(buffer.length, file.size + 1 - at)), at); }
          catch (error) { if (fs.flavor === 'win32' && busyCodes('win32').includes(codeOf(error))) return 'store-unreadable'; throw new Ended('store-unreadable'); }
          if (got <= 0) break;
          at += got;
          if (at > file.size) return 'store-changing';
          await ours(() => out.write(buffer.subarray(0, got)));
        }
      } finally { await ours(() => out.close()); }
      return at === file.size ? null : 'store-changing';
    } finally { await source.handle.close(); }
  }

  /** Fill `data` (the copy's `.dolt` folder) with the store of one moment and return its mark. */
  async function fill(store: FoundBeadsStore, data: string, check: () => void): Promise<string> {
    const buffer = new Uint8Array(CHUNK_BYTES);
    const noms = P.join(data, 'noms'), oldgen = P.join(noms, 'oldgen');
    let last: BeadsStoreReason = 'store-changing';
    for (let n = 1; n <= BEADS_LIMITS.copyAttempts; n++) {
      if (n > 1) await sleep(BEADS_SETTLE_MS * (n - 1));
      check();
      const before = await store.contents();
      if (before.state === 'conflict') throw new Ended('conflict');
      if (before.state === 'refused') throw new Ended(before.reason);
      if (before.state === 'changed') { last = before.otherwise; continue; }
      // What an attempt that failed left behind goes first.
      const partial = await ours(() => fs.lstat(noms));
      if (partial !== null && (partial.kind !== 'directory' || await ours(() => empty(noms, partial, folders({ oldgen: nothing }))) !== null)) throw new Ended('copy-failed');
      await ours(async () => { if (partial === null) await fs.mkdir(noms, 0o700); await fs.mkdir(oldgen, 0o700); });
      let problem: BeadsStoreReason | null = null;
      for (const file of before.files) {
        problem = await copyFile(store, file, P.join(file.folder === 'oldgen' ? oldgen : noms, file.name), buffer, check);
        if (problem !== null) break;
      }
      if (problem === null) {
        const after = await store.contents();
        if (after.state === 'conflict') throw new Ended('conflict');
        if (after.state === 'refused') throw new Ended(after.reason);
        // The mark covers every name, size, file id and change time, so equal marks are one moment.
        if (after.state === 'listed' && after.mark === before.mark) return before.mark;
        problem = after.state === 'changed' ? after.otherwise : 'store-changing';
      }
      last = problem;
    }
    throw new Ended(last);
  }

  async function writeCopy(store: FoundBeadsStore, beads: string, check: () => void): Promise<string> {
    const { database: name, projectId } = store.id;
    let data = beads;
    for (const part of ['embeddeddolt', name, '.dolt']) { data = P.join(data, part); await ours(() => fs.mkdir(data, 0o700)); }
    const mark = await fill(store, data, check);
    // Rebuilt from the checked values. Nothing of the project's own settings is ever copied.
    await writeText(P.join(beads, 'metadata.json'), `${JSON.stringify({ database: 'dolt', backend: 'dolt', dolt_mode: 'embedded', dolt_database: name, project_id: projectId })}\n`);
    await writeText(P.join(beads, 'config.yaml'), '');
    await writeText(P.join(data, 'repo_state.json'), NEUTRAL_REPO_STATE);
    check();
    return mark;
  }

  // ---- Sharing one folder ---------------------------------------------------------------------

  function share(made: Awaited<ReturnType<typeof makeFolder>>, unchanged: () => Promise<boolean>, removed: () => void = () => undefined): BeadsRunFolder {
    const { inner } = made;
    const environment = Object.freeze({
      HOME: inner.home, BEADS_DIR: inner.store,
      ...(fs.flavor === 'win32' ? {
        USERPROFILE: inner.home, APPDATA: P.join(inner.home, 'AppData', 'Roaming'), LOCALAPPDATA: P.join(inner.home, 'AppData', 'Local'), TEMP: inner.tmp, TMP: inner.tmp,
      } : { TMPDIR: inner.tmp }),
    });
    let users = 0;
    let gone: () => void = () => undefined;
    const life = new Promise<void>(resolve => { gone = resolve; });
    held.add(life);
    /** A new user, as the function that ends its hold. The last one removes the folder; calling it again changes nothing. */
    const hold = (): (() => Promise<BeadsRemoval>) => {
      users++;
      let ended: Promise<BeadsRemoval> | null = null;
      return () => ended ??= (async () => {
        if (--users > 0) return { removed: false, diagnostic: null };
        try { return await discard(made); } finally { held.delete(life); gone(); removed(); }
      })();
    };
    const release = hold();
    return {
      release,
      async acquire() {
        if (users === 0 || ending.signal.aborted) return { ok: false, reason: 'copy-failed' };
        const end = hold();
        return { ok: true, run: {
          directory: inner.work, environment, unchanged,
          // The folder is never touched while a command may still be using it.
          release: async commandExited => commandExited === true ? end() : { removed: false, diagnostic: 'not-exited' },
        } };
      },
    };
  }

  /**
   * Run `work` with the request's signal. The request gets its answer as soon as it ends, even when a file system does not
   * answer; what was made by then is removed in the background, and the end of the service waits for that.
   */
  async function bounded<T extends BeadsRunFolder>(signal: AbortSignal | undefined, work: (check: () => void, stop: AbortSignal) => Promise<T>): Promise<{ ok: true; value: T } | { ok: false; reason: BeadsCopyRefusal }> {
    const stop = signal === undefined ? ending.signal : AbortSignal.any([signal, ending.signal]);
    const why = (): BeadsCopyRefusal => signal?.aborted ? 'request-timed-out' : 'copy-failed';
    if (stop.aborted) return { ok: false, reason: why() };
    const check = (): void => { if (stop.aborted) throw new Ended(why()); };
    const task = work(check, stop).then(
      value => ({ ok: true as const, value }),
      (error: unknown) => ({ ok: false as const, reason: error instanceof Ended ? error.reason : 'copy-failed' as const }),
    );
    const track = (promise: Promise<unknown>): void => { working.add(promise); void promise.finally(() => working.delete(promise)); };
    track(task);
    let onStop: () => void = () => undefined;
    const stopped = new Promise<null>(resolve => { onStop = () => resolve(null); });
    stop.addEventListener('abort', onStop, { once: true });
    const outcome = await Promise.race([task, stopped]);
    stop.removeEventListener('abort', onStop);
    if (outcome !== null) return outcome;
    // Nobody will ever hold what still comes out of it.
    track(task.then(late => late.ok ? late.value.release() : undefined));
    return { ok: false, reason: why() };
  }

  // ---- Public ---------------------------------------------------------------------------------

  return {
    async copy(store, signal) {
      const result = await bounded(signal, async (check, stop): Promise<BeadsCopy> => {
        if (!await takePlace(stop)) { check(); throw new Ended('copy-failed'); }
        let made: Awaited<ReturnType<typeof makeFolder>> | null = null;
        try {
          made = await makeFolder(store);
          check();
          const mark = await writeCopy(store, made.inner.store, check);
          return { ...share(made, () => store.stillCurrent(), givePlace), mark };
        } catch (error) {
          try { if (made !== null) await discard(made); } finally { givePlace(); }
          throw error;
        }
      });
      return result.ok ? { ok: true, copy: result.value } : result;
    },
    async blank(store, signal) {
      const result = await bounded(signal, async () => share(await makeFolder(store), async () => true));
      return result.ok ? { ok: true, folder: result.value } : result;
    },
    async clearLeftovers() {
      let prepared: PreparedRuns;
      try { prepared = await place.prepare(false, []); } catch { return { state: 'unexamined', cleared: 0, left: [] }; }
      return prepared.state === 'ready' ? clearPass(prepared.runs) : { state: prepared.state === 'absent' ? 'absent' : 'unexamined', cleared: 0, left: [] };
    },
    async shutdown() {
      ending.abort();
      await Promise.allSettled([...working]);
      await Promise.all([...held]);
      await discardUnfinished();
    },
  };
}
