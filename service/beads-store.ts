// Finding a Beads store: which `.beads` folder belongs to a directory, whether it may be read, who it is and whether
// it changed. Everything here only looks: files are opened for reading, never through a link, and nothing is locked,
// written or started. The copy that `bd` works on is made by `beads-copy.ts` from what this module lists and opens.
//
// The rules in words are in docs/contracts.md ("Finding the store", "Beads identity"). They run on the confined reader's
// dialect, so the Windows rules can be exercised on any system. No path leaves this module except in the fields marked
// service only.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import {
  BEADS_LIMITS, isBeadsDatabaseName, isBeadsProjectId, isBeadsSkippedFileName, isBeadsStoreFileName, isMacStrayFileName,
  type BeadsLocation, type BeadsStoreId, type BeadsStoreReason,
} from '../shared/beads.ts';
import { trimTail, type RootToken } from '../shared/openspec.ts';
import {
  codeOf, decodeText, identityOf, isRelativeFor, isSupportedDirectory, keyedToken, localCanonical, locate, nodeDialect, openLocated, pathOf,
  readConfined, sameFile, samePath, type DialectHandle, type DialectStat, type FsDialect,
} from './openspec-root.ts';
import { isInside } from './openspec-runfolder.ts';

// ---------------------------------------------------------------------------------------------
// Public shapes
// ---------------------------------------------------------------------------------------------

/** One file that is copied, as it was when the store was listed. */
export interface BeadsSourceFile { folder: 'noms' | 'oldgen'; name: string; size: number; stat: DialectStat }
export type BeadsContents =
  | { state: 'listed'; files: BeadsSourceFile[]; bytes: number; mark: string }
  | { state: 'refused'; reason: BeadsStoreReason }
  /** The store moved while it was looked at; `otherwise` is the reason when it never settles. */
  | { state: 'changed'; otherwise: BeadsStoreReason }
  /** The `.beads` folder is no longer the one that was found. */
  | { state: 'conflict' };
export type BeadsSourceOpen =
  | { state: 'open'; handle: DialectHandle }
  | Exclude<BeadsContents, { state: 'listed' }>;

/** A store that passed every check of the folder and its metadata. Its data was not looked at yet. */
export interface FoundBeadsStore {
  readonly id: BeadsStoreId;
  readonly location: BeadsLocation;
  /** Service only: the requested directory, the main checkout and the folder that holds `.beads`. The runtime folder must lie outside of them, and no program in them is used. */
  readonly folders: readonly string[];
  /** Whether a request names this store. */
  matches(id: BeadsStoreId): boolean;
  /** Finds the store again: whether the directory still leads to this very store. */
  stillCurrent(): Promise<boolean>;
  /** The freshness mark, without starting anything. Equal marks mean that nothing `bd` answers from has changed. */
  mark(): Promise<{ ok: true; mark: string } | { ok: false; reason: BeadsStoreReason | 'conflict' }>;
  /** One look at the files that would be copied. */
  contents(): Promise<BeadsContents>;
  /** Opens a listed file for reading and proves that it is that file. The caller closes the handle. */
  open(file: BeadsSourceFile): Promise<BeadsSourceOpen>;
}

export type BeadsStoreSearch =
  | { state: 'ready'; store: FoundBeadsStore }
  /** No `.beads` folder. */
  | { state: 'none' }
  | { state: 'refused'; reason: BeadsStoreReason }
  /** The directory is not a usable path; decided before the file system is touched. */
  | { state: 'invalid' };

export interface BeadsStoreRequest { directory: string; listed?: readonly string[] }
export interface BeadsStores { find(request: BeadsStoreRequest): Promise<BeadsStoreSearch> }
export interface BeadsStoresOptions {
  /** The system's own when omitted. */
  dialect?: FsDialect;
  /** The secret that keys store tokens; random for the life of this object when omitted. */
  key?: Uint8Array;
}

// ---------------------------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------------------------

class Refused extends Error {
  readonly reason: BeadsStoreReason;
  constructor(reason: BeadsStoreReason) { super(reason); this.reason = reason; }
}
const missing = (error: unknown): boolean => ['ENOENT', 'ENOTDIR'].includes(codeOf(error));
/** On Windows a file that another program holds or replaces right now answers with one of these. */
const busy = (d: FsDialect, error: unknown): boolean => d.flavor === 'win32' && ['EBUSY', 'EPERM', 'EACCES'].includes(codeOf(error));
/** `.git`, a worktree's back reference: one line with a path. */
const GIT_FILE_BYTES = 16 * 1024;
/** A manifest is a line of table names: far below this for every number of files that is copied. A larger one is read in parts. */
const MANIFEST_BYTES = 1024 * 1024;
/** Entries looked at in one listing, skipped ones included, so that a folder full of leftovers stays bounded. */
const LISTED_ENTRIES = BEADS_LIMITS.copyFiles * 4;

/** The pause before a store that moved is looked at again, times the number of looks so far. */
export const BEADS_SETTLE_MS = 25;

const statKey = (s: DialectStat | null): string => s === null ? '-' : `${s.size}:${s.dev}:${s.ino}:${s.ctimeNs}`;

type SmallFile = { state: 'read'; text: string; key: string } | { state: 'missing' } | { state: 'refused'; linked: boolean };
async function readSmall(d: FsDialect, base: string, parts: readonly string[], limit: number): Promise<SmallFile> {
  let stat: DialectStat | null = null;
  const got = await readConfined(d, base, parts, limit, 'whole', s => { stat = s; });
  if (got.state === 'missing') return got;
  if (got.state === 'refused') return { state: 'refused', linked: got.reason === 'file-linked' };
  const text = decodeText(got.bytes);
  return text === null ? { state: 'refused', linked: false } : { state: 'read', text, key: statKey(stat) };
}

/** The canonical form of a local folder, or null when there is no such folder or it cannot be reached. */
export async function canonicalFolder(d: FsDialect, folder: unknown): Promise<string | null> {
  if (!isSupportedDirectory(folder, d.flavor)) return null;
  try {
    const real = localCanonical(d.flavor, await d.realpath(folder));
    return real !== null && (await d.lstat(real))?.kind === 'directory' ? real : null;
  } catch { return null; }
}

/** A path read from a file: absolute, or relative to `from`. Null for a network, device or otherwise unusable form, which is never touched. */
function namedPath(d: FsDialect, from: string, text: string): string | null {
  const P = pathOf(d.flavor);
  const full = P.isAbsolute(text) ? P.normalize(text) : P.join(from, text);
  const trimmed = full.length > 3 ? trimTail(full, '\\/') : full;
  return isSupportedDirectory(trimmed, d.flavor) ? trimmed : null;
}

// ---------------------------------------------------------------------------------------------
// Which folder
// ---------------------------------------------------------------------------------------------

/**
 * The main checkout of a linked worktree, or null. The worktree's `.git` file names it and Git's own record there names
 * the worktree back; without that second half any folder could point at a project that is not its own.
 */
async function mainCheckout(d: FsDialect, directory: string): Promise<string | null> {
  const P = pathOf(d.flavor);
  const git = await readSmall(d, directory, ['.git'], GIT_FILE_BYTES);
  const pointer = git.state === 'read' ? /^gitdir:[ \t]*(\S.*)$/m.exec(git.text) : null;
  if (pointer === null) return null;
  const record = namedPath(d, directory, pointer[1]!.trimEnd());
  if (record === null) return null;
  const name = P.basename(record), worktrees = P.dirname(record), common = P.dirname(worktrees);
  if (P.basename(worktrees) !== 'worktrees' || P.basename(common) !== '.git' || !isRelativeFor(d.flavor, name)) return null;
  const main = await canonicalFolder(d, P.dirname(common));
  if (main === null || samePath(d.flavor, main, directory)) return null;
  const back = await readSmall(d, main, ['.git', 'worktrees', name, 'gitdir'], GIT_FILE_BYTES);
  if (back.state !== 'read') return null;
  const named = namedPath(d, P.join(main, '.git', 'worktrees', name), back.text.trim());
  if (named === null || P.basename(named) !== '.git') return null;
  const worktree = await canonicalFolder(d, P.dirname(named));
  return worktree !== null && samePath(d.flavor, worktree, directory) ? main : null;
}

/** Whether the Beads read would look into a `.beads` for this canonical folder: its own, or for a linked worktree its main checkout's. */
export async function hasBeadsFolder(d: FsDialect, directory: string): Promise<boolean> {
  const has = async (folder: string): Promise<boolean> => await d.lstat(pathOf(d.flavor).join(folder, '.beads')) !== null;
  if (await has(directory)) return true;
  const main = await mainCheckout(d, directory);
  return main !== null && await has(main);
}

/** The first line of a redirect that is neither empty nor a comment, as `bd` reads it. Null when there is none. */
const redirectLine = (text: string): string | null => text.split('\n').map(line => line.trim()).find(line => line !== '' && !line.startsWith('#')) ?? null;

/** The database a metadata file names, for comparing only. */
function namedDatabase(text: string): unknown {
  try { return (JSON.parse(text) as { dolt_database?: unknown } | null)?.dolt_database; } catch { return undefined; }
}

interface Chosen {
  beads: string; location: BeadsLocation;
  /** Keys of the small files on the way, for the freshness mark. */
  keys: string[];
  /** `bd` keeps the database name of the folder a redirect starts in. */
  expectedDatabase: unknown;
}

async function choose(d: FsDialect, directory: string, main: string | null, listed: readonly string[]): Promise<Chosen | null> {
  const P = pathOf(d.flavor);
  const has = async (...parts: string[]): Promise<boolean> => await d.lstat(P.join(...parts)) !== null;
  const own = P.join(directory, '.beads');
  const ownEntry = await d.lstat(own);
  // A linked worktree has the tracked files of `.beads` only, and `bd` then uses the main checkout's. A redirect or data
  // of its own in the worktree comes first, also for `bd`.
  const ownIsUsed = ownEntry !== null && (ownEntry.kind !== 'directory' || await has(own, 'redirect') || await has(own, 'embeddeddolt') || await has(own, 'dolt'));
  const fromMain = main !== null && !ownIsUsed && await has(main, '.beads');
  if (!fromMain && ownEntry === null) return null;
  const project = fromMain ? main : directory;
  const start = P.join(project, '.beads');
  const location: BeadsLocation = fromMain ? 'main-checkout' : 'project';
  await requireFolder(d, start);

  const redirect = await readSmall(d, start, ['redirect'], BEADS_LIMITS.redirectBytes);
  if (redirect.state === 'refused') throw new Refused(redirect.linked ? 'store-linked' : 'redirect-unusable');
  const line = redirect.state === 'read' ? redirectLine(redirect.text) : null;
  const keys = [redirect.state === 'read' ? redirect.key : '-'];
  if (line === null) return { beads: start, location, keys, expectedDatabase: undefined };

  const target = namedPath(d, project, line);
  if (target === null) throw new Refused('redirect-unusable');
  let beads: string | null;
  try {
    const entry = await d.lstat(target);
    if (entry !== null && (entry.kind === 'link' || entry.reparse)) throw new Refused('store-linked');
    beads = entry?.kind === 'directory' ? localCanonical(d.flavor, await d.realpath(target)) : null;
  } catch (error) { if (error instanceof Refused) throw error; beads = null; }
  if (beads === null) throw new Refused('redirect-unusable');
  // Judged on the resolved place, before anything in it is opened.
  const place = await locationOf(d, beads, directory, main, listed);
  if (place === null) throw new Refused('store-outside-projects');
  await requireFolder(d, beads);
  const source = await readSmall(d, start, ['metadata.json'], BEADS_LIMITS.metadataBytes);
  if (source.state === 'refused') throw new Refused(source.linked ? 'store-linked' : 'redirect-unusable');
  return { beads, location: place, keys: [...keys, source.state === 'read' ? source.key : '-'], expectedDatabase: source.state === 'read' ? namedDatabase(source.text) : undefined };
}

async function locationOf(d: FsDialect, beads: string, directory: string, main: string | null, listed: readonly string[]): Promise<BeadsLocation | null> {
  if (isInside(d.flavor, beads, directory)) return 'project';
  if (main !== null && isInside(d.flavor, beads, main)) return 'main-checkout';
  const parent = pathOf(d.flavor).dirname(beads);
  for (const folder of listed.slice(0, BEADS_LIMITS.listedDirectories)) {
    const real = await canonicalFolder(d, folder);
    if (real !== null && samePath(d.flavor, real, parent)) return 'listed-folder';
  }
  return null;
}

/** The `.beads` folder itself: a real folder that resolves to its own path. */
async function requireFolder(d: FsDialect, folder: string): Promise<DialectStat> {
  let entry: DialectStat | null, real: string | null;
  try { entry = await d.lstat(folder); real = entry === null ? null : localCanonical(d.flavor, await d.realpath(folder)); }
  catch { throw new Refused('beads-folder-unusable'); }
  if (entry !== null && (entry.kind === 'link' || entry.reparse)) throw new Refused('store-linked');
  if (entry === null || entry.kind !== 'directory' || real === null || !samePath(d.flavor, real, folder)) throw new Refused('beads-folder-unusable');
  return entry;
}

// ---------------------------------------------------------------------------------------------
// What the metadata must say
// ---------------------------------------------------------------------------------------------

async function readMetadata(d: FsDialect, beads: string): Promise<{ projectId: string; database: string; key: string }> {
  const file = await readSmall(d, beads, ['metadata.json'], BEADS_LIMITS.metadataBytes);
  if (file.state === 'refused' && file.linked) throw new Refused('store-linked');
  if (file.state !== 'read') throw new Refused('metadata-unusable');
  let value: unknown;
  try { value = JSON.parse(file.text); } catch { throw new Refused('metadata-unusable'); }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Refused('metadata-unusable');
  const { backend, dolt_mode: mode, dolt_database: database, project_id: projectId } = value as Record<string, unknown>;
  if (backend !== 'dolt' || mode !== 'embedded') throw new Refused('store-not-embedded');
  if (!isBeadsProjectId(projectId)) throw new Refused('metadata-unusable');
  if (!isBeadsDatabaseName(database)) throw new Refused('database-name-refused');
  return { projectId, database, key: file.key };
}

// ---------------------------------------------------------------------------------------------
// The data
// ---------------------------------------------------------------------------------------------

async function listContents(d: FsDialect, beads: string, beadsStat: DialectStat, database: string, keys: readonly string[]): Promise<BeadsContents> {
  const P = pathOf(d.flavor);
  const refused = (reason: BeadsStoreReason): BeadsContents => ({ state: 'refused', reason });
  const changed = (otherwise: BeadsStoreReason = 'store-changing'): BeadsContents => ({ state: 'changed', otherwise });
  try {
    const base = await d.lstat(beads);
    if (base === null || base.kind !== 'directory' || base.reparse || !sameFile(base, beadsStat)) return { state: 'conflict' };
    let folder = beads;
    let stat = base;
    for (const part of ['embeddeddolt', database, '.dolt', 'noms']) {
      folder = P.join(folder, part);
      const s = await d.lstat(folder);
      if (s === null) return refused('store-not-created');
      if (s.kind === 'link' || s.reparse) return refused('store-linked');
      if (s.kind !== 'directory') return refused('store-layout-unknown');
      stat = s;
    }
    const files: BeadsSourceFile[] = [];
    let bytes = 0;
    let entries = 0;
    const visit = async (where: 'noms' | 'oldgen', directory: string, before: DialectStat): Promise<BeadsContents | null> => {
      const names = new Set<string>();
      let older = false;
      for await (const entry of d.entries(directory, before)) {
        if (++entries > LISTED_ENTRIES) return refused('store-too-many-files');
        if (where === 'noms' && entry.name === 'oldgen') older = true;
        else if (isBeadsStoreFileName(entry.name)) {
          names.add(entry.name);
          if (files.length + names.size > BEADS_LIMITS.copyFiles) return refused('store-too-many-files');
        } else if (!isBeadsSkippedFileName(entry.name)) return refused('store-layout-unknown');
        else if (isMacStrayFileName(entry.name)) {
          // macOS makes only files of these names. One that is gone by now was one too.
          const kind = entry.kind === 'unknown' ? (await d.lstat(P.join(directory, entry.name)))?.kind ?? 'file' : entry.kind;
          if (kind !== 'file') return refused(kind === 'link' ? 'store-linked' : 'store-layout-unknown');
        }
      }
      const after = await d.lstat(directory);
      if (after === null || !sameFile(after, before)) return changed();
      for (const name of [...names].sort()) {
        const s = await d.lstat(P.join(directory, name));
        if (s === null) return changed();
        if (s.kind === 'link' || s.reparse || (s.kind === 'file' && s.nlink > 1n)) return refused('store-linked');
        if (s.kind !== 'file') return refused('store-layout-unknown');
        // Without a file id no later look could tell this file from another one.
        if (s.ino === 0n || !Number.isSafeInteger(s.size)) return refused('store-unreadable');
        bytes += s.size;
        if (bytes > BEADS_LIMITS.copyBytes) return refused('store-too-large');
        files.push({ folder: where, name, size: s.size, stat: s });
      }
      if (!older) return null;
      const inner = P.join(directory, 'oldgen');
      const s = await d.lstat(inner);
      if (s === null) return changed();
      if (s.kind === 'link' || s.reparse) return refused('store-linked');
      return s.kind === 'directory' ? visit('oldgen', inner, s) : refused('store-layout-unknown');
    };
    const problem = await visit('noms', folder, stat);
    if (problem !== null) return problem;
    const current = files.filter(file => file.folder === 'noms');
    if (files.length === 0) return refused('store-not-created');
    // Without its manifest `bd` could take the copy for a new, empty store. A listing made during a rename can miss it once.
    if (!current.some(file => file.name === 'manifest')) return changed('store-layout-unknown');
    const mark = createHash('sha256').update(JSON.stringify([...keys, ...files.map(file => `${file.folder}/${file.name}:${statKey(file.stat)}`)])).digest('hex');
    return { state: 'listed', files, bytes, mark };
  } catch (error) {
    return missing(error) || codeOf(error) === 'ESTALE' ? changed() : busy(d, error) ? changed('store-unreadable') : refused(codeOf(error) === 'ELOOP' ? 'store-linked' : 'store-unreadable');
  }
}

/** A file that was read whole and closed. */
const inMemory = (stat: DialectStat, bytes: Uint8Array): DialectHandle => ({
  stat: async () => stat, path: async () => null, close: async () => undefined,
  async read(buffer, position) { const part = bytes.subarray(position, position + buffer.length); buffer.set(part); return part.length; },
});

async function openFile(d: FsDialect, beads: string, database: string, file: BeadsSourceFile): Promise<BeadsSourceOpen> {
  const parts = ['embeddeddolt', database, '.dolt', 'noms', ...(file.folder === 'oldgen' ? ['oldgen'] : []), file.name];
  const found = await locate(d, beads, parts, 'file');
  if (!found.ok) {
    if ('missing' in found.failure) return { state: 'changed', otherwise: 'store-changing' };
    return found.failure.reason === 'file-linked' ? { state: 'refused', reason: 'store-linked' } : { state: 'changed', otherwise: 'store-unreadable' };
  }
  // `bd` replaces its manifest by a rename, which Windows refuses while anyone has the old one open, however it is shared.
  let taken: Uint8Array | null = null;
  const take = file.name !== 'manifest' || file.size > MANIFEST_BYTES ? undefined : async (handle: DialectHandle): Promise<void> => {
    const buffer = new Uint8Array(file.size + 1);
    let n = 0;
    for (let got = 1; got > 0 && n < buffer.length; n += got) got = await handle.read(buffer.subarray(n), n);
    taken = buffer.subarray(0, n);
  };
  const opened = await openLocated(d, beads, parts, found, take);
  if (opened.ok) {
    if (sameFile(opened.stat, file.stat) && opened.stat.size === file.size) return { state: 'open', handle: taken === null ? opened.handle : inMemory(opened.stat, taken) };
    await opened.handle.close();
    return { state: 'changed', otherwise: 'store-changing' };
  }
  if (opened.why === 'hard-linked') return { state: 'refused', reason: 'store-linked' };
  if (opened.why !== 'error' || missing(opened.error)) return { state: 'changed', otherwise: 'store-changing' };
  if (codeOf(opened.error) === 'ELOOP') return { state: 'refused', reason: 'store-linked' };
  return busy(d, opened.error) ? { state: 'changed', otherwise: 'store-unreadable' } : { state: 'refused', reason: 'store-unreadable' };
}

// ---------------------------------------------------------------------------------------------
// The search
// ---------------------------------------------------------------------------------------------

const sameToken = (a: RootToken, b: RootToken): boolean => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };

export function createBeadsStores(options: BeadsStoresOptions = {}): BeadsStores {
  const d = options.dialect ?? nodeDialect();
  const key = options.key ?? randomBytes(32);
  if (key.length < 16) throw new RangeError('key');
  const P = pathOf(d.flavor);
  const spelled = (value: string): string => d.flavor === 'win32' ? value.toLowerCase() : value;

  /** One look at the way to the store and at its small files. */
  interface Seen { id: BeadsStoreId; location: BeadsLocation; folders: readonly string[]; beads: string; beadsStat: DialectStat; keys: readonly string[] }
  async function look(request: BeadsStoreRequest): Promise<{ state: 'ready'; seen: Seen } | Exclude<BeadsStoreSearch, { state: 'ready' }>> {
    if (!isSupportedDirectory(request.directory, d.flavor)) return { state: 'invalid' };
    const listed = request.listed ?? [];
    try {
      let directory: string | null;
      try { directory = localCanonical(d.flavor, await d.realpath(request.directory)); }
      catch (error) { if (missing(error)) return { state: 'none' }; throw error; }
      if (directory === null) return { state: 'invalid' };
      const root = await d.lstat(directory);
      if (root === null || root.kind !== 'directory') return { state: 'none' };
      const main = await mainCheckout(d, directory);
      const chosen = await choose(d, directory, main, listed);
      if (chosen === null) return { state: 'none' };
      const { beads, location } = chosen;
      const beadsStat = await requireFolder(d, beads);
      const metadata = await readMetadata(d, beads);
      const { database } = metadata;
      if (typeof chosen.expectedDatabase === 'string' && chosen.expectedDatabase !== '' && chosen.expectedDatabase !== database) return { state: 'refused', reason: 'redirect-unusable' };
      const id: BeadsStoreId = {
        token: keyedToken(key, ['beads-store', 1, spelled(directory), identityOf(root), spelled(beads), identityOf(beadsStat)]),
        projectId: metadata.projectId, database,
      };
      const keys = [...chosen.keys, metadata.key];
      return { state: 'ready', seen: { id, location, beads, beadsStat, keys, folders: [...new Set([directory, ...(main === null ? [] : [main]), P.dirname(beads)])] } };
    } catch (error) {
      return { state: 'refused', reason: error instanceof Refused ? error.reason : 'beads-folder-unusable' };
    }
  }

  async function find(request: BeadsStoreRequest): Promise<BeadsStoreSearch> {
    const own: BeadsStoreRequest = { directory: request.directory, listed: [...request.listed ?? []] };
    const first = await look(own);
    if (first.state !== 'ready') return first;
    const { id, location, folders } = first.seen;
    const matches = (other: BeadsStoreId): boolean => sameToken(id.token, other.token) && id.projectId === other.projectId && id.database === other.database;
    // The metadata and the redirect are part of the mark, so they are read again each time, by the same rules.
    const contents = async (): Promise<BeadsContents> => {
      const again = await look(own);
      if (again.state === 'refused') return again;
      if (again.state !== 'ready' || !matches(again.seen.id)) return { state: 'conflict' };
      return listContents(d, again.seen.beads, again.seen.beadsStat, id.database, again.seen.keys);
    };
    return { state: 'ready', store: {
      id, location, folders, matches, contents,
      async stillCurrent() {
        const again = await look(own);
        return again.state === 'ready' && matches(again.seen.id);
      },
      async mark() {
        let last: BeadsStoreReason = 'store-changing';
        for (let n = 0; n < BEADS_LIMITS.copyAttempts; n++) {
          const seen = await contents();
          if (seen.state === 'listed') return { ok: true, mark: seen.mark };
          if (seen.state !== 'changed') return { ok: false, reason: seen.state === 'conflict' ? 'conflict' : seen.reason };
          last = seen.otherwise;
          if (n + 1 < BEADS_LIMITS.copyAttempts) await new Promise<void>(resolve => setTimeout(resolve, BEADS_SETTLE_MS * (n + 1)));
        }
        return { ok: false, reason: last };
      },
      open: file => openFile(d, first.seen.beads, id.database, file),
    } };
  }

  return { find };
}
