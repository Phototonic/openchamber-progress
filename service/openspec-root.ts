// The confined reader: the only code that opens a file for reading when the service follows OpenSpec
// changes. It validates a named directory, requires a real `openspec` folder directly inside it and reads
// regular text files below that folder only: no link is followed, nothing blocks, nothing is written, and no
// canonical path leaves this module except inside `ConfinedRoot.facts` (service only).
//
// Every file-system and path decision goes through an injected dialect (`FsDialect`) so that the Windows
// rules (path shape, reparse-point inspection of every component, handle comparison) run on any system in
// tests. `nodeDialect()` is the real one.
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { constants, promises as fsp, realpath as realpathCallback } from 'node:fs';
import path from 'node:path';
import {
  OPENSPEC_LIMITS, isRelativePath, isRootToken,
  type BoundedRead, type BoundedReadRequest, type ConfinedReader, type ConfinedRoot, type FileRead, type FolderEntry,
  type IncompleteReason, type Inspected, type OpenRoot, type RootToken, type Walk, type WalkBounds,
} from '../shared/openspec.ts';
import { isStoreFile } from '../shared/platform.ts';

// ---------------------------------------------------------------------------------------------
// File-system dialect
// ---------------------------------------------------------------------------------------------

export type EntryKind = 'file' | 'directory' | 'link' | 'other';

export interface DialectStat {
  kind: EntryKind;
  dev: bigint;
  ino: bigint;
  /** Hard links to the file. A file with more than one is not read: its other name may lie anywhere. */
  nlink: bigint;
  size: number;
  /** Nanoseconds; 0n when the system cannot tell. */
  birthtimeNs: bigint;
  ctimeNs: bigint;
  changedMs: number;
  /** When the content last changed (a folder: when an entry was added, removed or renamed). It only orders lists; it proves nothing. */
  modifiedMs: number;
  /**
   * A reparse point that is not a symbolic link or junction (Windows). Node's `lstat` reports only symbolic
   * links and junctions (as `link`); a dialect that can see further sets this. Always false on POSIX.
   */
  reparse: boolean;
}

export interface DialectHandle {
  stat(): Promise<DialectStat>;
  /** Positional read; returns the bytes read (0 at the end). */
  read(buffer: Uint8Array, position: number): Promise<number>;
  /** The real path the open handle names, where the system can say (Linux `/proc/self/fd`); null where it cannot. */
  path(): Promise<string | null>;
  close(): Promise<void>;
}

export interface DialectEntry { name: string; kind: EntryKind | 'unknown' }

/** Every operation fails with an error that carries a `code`, as Node's do; messages are never used. */
export interface FsDialect {
  readonly flavor: 'posix' | 'win32';
  /** The entry itself, never through a final link. Null when there is no such entry (ENOENT, ENOTDIR). */
  lstat(file: string): Promise<DialectStat | null>;
  /** The canonical path (the system's native resolution). */
  realpath(file: string): Promise<string>;
  /** Open for reading without following a final link and without blocking, where the system can. */
  open(file: string): Promise<DialectHandle>;
  /**
   * Iterate a folder's entries (names and kinds only), never following links. `before` is what the caller's
   * lookup saw of the folder; where the system can, the listing is made through a handle that is checked to be
   * that very folder (Linux), so a folder swapped for a link after the lookup is never listed.
   */
  entries(directory: string, before: DialectStat): AsyncIterable<DialectEntry>;
}

export const codeOf = (error: unknown): string =>
  typeof error === 'object' && error !== null && typeof (error as { code?: unknown }).code === 'string' ? (error as { code: string }).code : '';

function toStat(s: import('node:fs').BigIntStats): DialectStat {
  return {
    kind: s.isSymbolicLink() ? 'link' : s.isFile() ? 'file' : s.isDirectory() ? 'directory' : 'other',
    dev: s.dev, ino: s.ino, nlink: s.nlink, size: Number(s.size), birthtimeNs: s.birthtimeNs, ctimeNs: s.ctimeNs, changedMs: Number(s.ctimeMs), modifiedMs: Number(s.mtimeMs),
    reparse: false,
  };
}

export function nodeDialect(): FsDialect {
  const win = process.platform === 'win32';
  return {
    flavor: win ? 'win32' : 'posix',
    async lstat(file) {
      try { return toStat(await fsp.lstat(file, { bigint: true })); }
      catch (error) { if (['ENOENT', 'ENOTDIR'].includes(codeOf(error))) return null; throw error; }
    },
    realpath: file => new Promise<string>((resolve, reject) => realpathCallback.native(file, (error, resolved) => error ? reject(error) : resolve(resolved))),
    async open(file) {
      let flags: number = constants.O_RDONLY;
      if (!win) {
        // Fail closed: without both flags a link or a pipe could not be refused safely.
        if (constants.O_NOFOLLOW === undefined || constants.O_NONBLOCK === undefined) throw Object.assign(new Error('unsupported'), { code: 'ENOSYS' });
        flags |= constants.O_NOFOLLOW | constants.O_NONBLOCK | (constants.O_NOCTTY ?? 0);
      }
      const handle = await fsp.open(file, flags);
      return {
        async stat() { return toStat(await handle.stat({ bigint: true })); },
        async read(buffer, position) { return (await handle.read(buffer, 0, buffer.length, position)).bytesRead; },
        async path() {
          if (process.platform !== 'linux') return null;
          try { return await fsp.readlink(`/proc/self/fd/${handle.fd}`); }
          catch (error) { if (codeOf(error) === 'ENOENT') return null; throw error; }
        },
        async close() { await handle.close().catch(() => undefined); },
      };
    },
    async *entries(directory, before) {
      let handle: import('node:fs/promises').FileHandle | undefined;
      let dir: import('node:fs').Dir;
      try {
        if (process.platform === 'linux') {
          // Open the folder itself (no final link, must be a folder), prove it is the folder that was looked up and
          // that its real path is the expected one, then list through the handle: nothing can be swapped any more.
          const flags = constants.O_RDONLY | (constants.O_DIRECTORY ?? 0) | (constants.O_NOFOLLOW ?? 0);
          if (constants.O_DIRECTORY === undefined || constants.O_NOFOLLOW === undefined) throw Object.assign(new Error('unsupported'), { code: 'ENOSYS' });
          // A link (ELOOP, or ENOTDIR with O_DIRECTORY) where the lookup saw a folder means it changed since.
          try { handle = await fsp.open(directory, flags); }
          catch (error) { throw ['ELOOP', 'ENOTDIR'].includes(codeOf(error)) ? Object.assign(new Error('changed'), { code: 'ESTALE' }) : error; }
          const opened = toStat(await handle.stat({ bigint: true }));
          const through = `/proc/self/fd/${handle.fd}`;
          let named: string | null = null;
          try { named = await fsp.readlink(through); } catch (error) { if (codeOf(error) !== 'ENOENT') throw error; }
          // Without /proc the handle cannot be listed; fall back to the path and the caller's second look.
          if (named === null) dir = await fsp.opendir(directory);
          else {
            if (opened.kind !== 'directory' || opened.dev !== before.dev || opened.ino !== before.ino || named !== directory) throw Object.assign(new Error('changed'), { code: 'ESTALE' });
            dir = await fsp.opendir(through);
          }
        } else dir = await fsp.opendir(directory);
      } catch (error) { await handle?.close().catch(() => undefined); throw error; }
      try {
        for await (const e of dir) {
          yield { name: e.name, kind: e.isSymbolicLink() ? 'link' : e.isFile() ? 'file' : e.isDirectory() ? 'directory'
            : e.isFIFO() || e.isSocket() || e.isBlockDevice() || e.isCharacterDevice() ? 'other' : 'unknown' };
        }
      } finally { await dir.close().catch(() => undefined); await handle?.close().catch(() => undefined); }
    },
  };
}

// ---------------------------------------------------------------------------------------------
// Shape rules (pure)
// ---------------------------------------------------------------------------------------------

const WINDOWS_RESERVED = /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i;
/** The component rules of `windowsPathsInner` in shared/platform.ts, which cannot be called here: it uses the
 * host's own `path` and file system, so the Windows rules could not be exercised through the dialect. */
const windowsNameOk = (part: string): boolean =>
  part !== '' && part !== '.' && part !== '..' && !/[<>:"|?*\x00-\x1f]/.test(part) && !/[. ]$/.test(part) && !WINDOWS_RESERVED.test(part);

/**
 * The text of a directory a caller named, judged before the file system is touched: absolute, within the
 * limit, no NUL, no `.` or `..`, no empty segment. On Windows drive-qualified only: network (`\\server\share`,
 * `//server/share`) and device (`\\?\`, `\\.\`) forms and drive-relative text are refused.
 */
export function isSupportedDirectory(value: unknown, flavor: 'posix' | 'win32'): value is string {
  if (typeof value !== 'string' || value.length === 0 || value.length > OPENSPEC_LIMITS.directoryChars || value.includes('\0')) return false;
  if (flavor === 'win32') {
    if (!/^[A-Za-z]:[\\/]/.test(value)) return false;
    const parts = value.slice(3).split(/[\\/]/);
    if (parts[parts.length - 1] === '') parts.pop();
    return parts.every(windowsNameOk);
  }
  if (!value.startsWith('/') || value.startsWith('//')) return false;
  const parts = value.slice(1).split('/');
  if (parts[parts.length - 1] === '') parts.pop();
  return parts.every(part => part !== '' && part !== '.' && part !== '..');
}

/** A path below a base. `isRelativePath` of the shared contract, and on Windows its component rules. */
export const isRelativeFor = (flavor: 'posix' | 'win32', value: unknown): value is string =>
  isRelativePath(value) && (flavor !== 'win32' || value.split('/').every(windowsNameOk));

/** The canonical path the system reports, reduced to a local drive form on Windows; null for a network or device form. */
export function localCanonical(flavor: 'posix' | 'win32', resolved: string): string | null {
  if (flavor === 'posix') return resolved.startsWith('/') ? resolved : null;
  const plain = resolved.startsWith('\\\\?\\') ? resolved.slice(4) : resolved;
  return /^[A-Za-z]:[\\/]/.test(plain) ? plain : null;
}

export const pathOf = (flavor: 'posix' | 'win32') => flavor === 'win32' ? path.win32 : path.posix;
export const samePath = (flavor: 'posix' | 'win32', a: string, b: string): boolean => flavor === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b;
const byCodeUnit = (a: string, b: string): number => a < b ? -1 : a > b ? 1 : 0;

// ---------------------------------------------------------------------------------------------
// Locating and opening below a base
// ---------------------------------------------------------------------------------------------

type Failure = { missing: true } | { reason: IncompleteReason };
const failureOf = (error: unknown): Failure => {
  const code = codeOf(error);
  return ['ENOENT', 'ENOTDIR'].includes(code) ? { missing: true } : code === 'ELOOP' ? { reason: 'file-linked' } : { reason: 'file-unreadable' };
};

export type Located = { ok: true; target: string; stats: DialectStat[] } | { ok: false; failure: Failure };

/**
 * Look at every component below `base` with `lstat`, on every system. A link, a junction or any other reparse
 * point anywhere on the way is refused; a folder component must be a folder. `finalKind` is what the last
 * component must be; null accepts any entry that is not a link (inspection).
 */
export async function locate(d: FsDialect, base: string, parts: readonly string[], finalKind: 'file' | 'directory' | null): Promise<Located> {
  const P = pathOf(d.flavor);
  const stats: DialectStat[] = [];
  let current = base;
  try {
    for (let i = 0; i < parts.length; i++) {
      current = P.join(current, parts[i]!);
      const s = await d.lstat(current);
      if (s === null) return { ok: false, failure: { missing: true } };
      if (s.kind === 'link' || s.reparse) return { ok: false, failure: { reason: 'file-linked' } };
      const last = i === parts.length - 1;
      if (!last && s.kind !== 'directory') return { ok: false, failure: { missing: true } };
      if (last && finalKind !== null && s.kind !== finalKind) return { ok: false, failure: { reason: 'file-unreadable' } };
      stats.push(s);
    }
  } catch (error) { return { ok: false, failure: failureOf(error) }; }
  return { ok: true, target: current, stats };
}

export const sameFile = (a: DialectStat, b: DialectStat): boolean => a.ino !== 0n && a.dev === b.dev && a.ino === b.ino;

type Opened = { state: 'read'; bytes: Uint8Array; truncated: boolean } | { state: 'missing' } | { state: 'refused'; reason: IncompleteReason };

/** Why a file that was looked up could not be opened as that file. `error` carries the system's code; the others were judged here. */
type OpenRefusal = 'not-a-file' | 'replaced' | 'hard-linked' | 'error';
export type ConfinedOpen = { ok: true; handle: DialectHandle; stat: DialectStat } | { ok: false; why: OpenRefusal; error?: unknown };

/**
 * Open the regular file `found` (what `locate` saw at `base`/`parts`) and confirm on the handle that it is that very
 * file. The caller closes the handle; nothing stays open after a refusal. With `take` the file is read and closed before
 * the way is looked at again, so that it is open no longer than needed; what was taken counts only when the result is ok.
 */
export async function openLocated(d: FsDialect, base: string, parts: readonly string[], found: Extract<Located, { ok: true }>, take?: (handle: DialectHandle) => Promise<void>): Promise<ConfinedOpen> {
  const looked = found.stats[found.stats.length - 1]!;
  let handle: DialectHandle;
  try { handle = await d.open(found.target); } catch (error) { return { ok: false, why: 'error', error }; }
  const refuse = async (why: OpenRefusal, error?: unknown): Promise<ConfinedOpen> => { await handle.close(); return { ok: false, why, error }; };
  try {
    const opened = await handle.stat();
    // The open handle must be a regular file, and the very file that was looked up.
    if (opened.kind !== 'file') return await refuse('not-a-file');
    if (!sameFile(opened, looked)) return await refuse('replaced');
    // A hard link is a second name for a file that may lie anywhere (outside the root, outside the user's project);
    // a name inside the confinement base proves nothing about it.
    if (opened.nlink > 1n) return await refuse('hard-linked');
    const named = await handle.path();
    if (take !== undefined) { await take(handle); await handle.close(); }
    if (named !== null) {
      // Linux: the handle's own real path must be the path that was looked up, so a folder swapped for a link
      // along the way is caught even though only the last component is protected by O_NOFOLLOW.
      if (named !== found.target) return await refuse('replaced');
    } else {
      // No handle path on this system (macOS, Windows): look at the whole way again after the open. A folder swapped
      // for a link along the way can then only lead to the file that was looked up (the identity comparison above
      // proves the handle is that file, and a file with several hard links is refused above), so the mid-path race is
      // closed here by identity. On Windows, where a file cannot be opened without following a link, a link or
      // junction swapped in between the inspection of the path and the open stays an accepted residual of the design:
      // it can lead only to the same file, but it is stated as a limit and is not tested.
      const again = await locate(d, base, parts, 'file');
      if (!again.ok || again.stats.length !== found.stats.length || again.stats.some((s, i) => !sameFile(s, found.stats[i]!))) return await refuse('replaced');
    }
    return { ok: true, handle, stat: opened };
  } catch (error) { return refuse('error', error); }
}

/** Read at most `limit + 1` bytes of the regular file at `base`/`parts`. `seen` is told what the open handle was. */
export async function readConfined(d: FsDialect, base: string, parts: readonly string[], limit: number, mode: 'whole' | 'head', seen?: (stat: DialectStat) => void): Promise<Opened> {
  const found = await locate(d, base, parts, 'file');
  if (!found.ok) return 'missing' in found.failure ? { state: 'missing' } : { state: 'refused', reason: found.failure.reason };
  if (isStoreFile(found.target)) return { state: 'refused', reason: 'file-unreadable' };
  const failed = (error: unknown): Opened => { const f = failureOf(error); return 'missing' in f ? { state: 'missing' } : { state: 'refused', reason: f.reason }; };
  const file = await openLocated(d, base, parts, found);
  if (!file.ok) return file.why === 'error' ? failed(file.error) : { state: 'refused', reason: 'file-unreadable' };
  const { handle } = file;
  try {
    seen?.(file.stat);
    // Never trust a size: read one byte past the limit.
    const buffer = new Uint8Array(limit + 1);
    let n = 0;
    while (n < buffer.length) {
      const got = await handle.read(buffer.subarray(n), n);
      if (got <= 0) break;
      n += got;
    }
    if (n > limit) return mode === 'whole' ? { state: 'refused', reason: 'file-oversized' } : { state: 'read', bytes: buffer.slice(0, limit), truncated: true };
    return { state: 'read', bytes: buffer.slice(0, n), truncated: false };
  } catch (error) { return failed(error); }
  finally { await handle.close(); }
}

const textDecoder = new TextDecoder('utf-8', { fatal: true });
/** A file is text when it is valid UTF-8 without a NUL. */
export function decodeText(bytes: Uint8Array): string | null {
  if (bytes.includes(0)) return null;
  try { return textDecoder.decode(bytes); } catch { return null; }
}

const clampLimit = (value: unknown, fallback: number): number | null => {
  if (value === undefined) return fallback;
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? Math.min(value, OPENSPEC_LIMITS.documentBytes) : null;
};

// ---------------------------------------------------------------------------------------------
// Folder listing and walking
// ---------------------------------------------------------------------------------------------

export type Listed = { ok: true; entries: FolderEntry[]; complete: boolean; unsafeNames: number } | { ok: false; failure: Failure };

/**
 * A name the service never passes on: longer than a folder entry name may be, or with a control, line-separator
 * or direction-changing character in it. Such entries are left out of listings and walks and counted.
 */
const unsafeName = (name: string): boolean =>
  name.length > OPENSPEC_LIMITS.entryNameChars || /[\u0000-\u001f\u007f-\u009f\u2028\u2029\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/.test(name);

/**
 * List one folder, at most `cap` entries. The folder was looked up (`before`); after the listing it must still be
 * that folder, otherwise what was listed is discarded (a folder swapped for a link in between would show names
 * from elsewhere). A link or another kind of entry is reported, never followed.
 */
export async function listFolder(d: FsDialect, folder: string, before: DialectStat, cap: number): Promise<Listed> {
  const P = pathOf(d.flavor);
  const raw: DialectEntry[] = [];
  let complete = true;
  try {
    for await (const entry of d.entries(folder, before)) {
      if (raw.length >= cap) { complete = false; break; }
      raw.push(entry);
    }
    const after = await d.lstat(folder);
    if (after === null || after.kind !== 'directory' || after.reparse || !sameFile(after, before)) return { ok: false, failure: { reason: 'file-unreadable' } };
    const entries: FolderEntry[] = [];
    let unsafeNames = 0;
    for (const e of raw) {
      if (unsafeName(e.name)) { unsafeNames++; continue; }
      let kind: EntryKind;
      if (e.kind !== 'unknown') kind = e.kind;
      else { const s = await d.lstat(P.join(folder, e.name)).catch(() => null); kind = s ? s.kind : 'other'; }
      // The true kind is reported. A name that cannot be written as a relative path is listed, but reads and
      // walks refuse its files as `path-refused` (see `isRelativePath`).
      entries.push({ name: e.name, kind });
    }
    entries.sort((a, b) => byCodeUnit(a.name, b.name));
    return { ok: true, entries, complete, unsafeNames };
  } catch (error) { return { ok: false, failure: failureOf(error) }; }
}

async function walkFolder(d: FsDialect, base: string, relative: string, bounds: WalkBounds | undefined): Promise<Walk> {
  const entryCap = Math.min(bounds?.entries ?? OPENSPEC_LIMITS.walkEntries, OPENSPEC_LIMITS.walkEntries);
  const depthCap = Math.min(bounds?.depth ?? OPENSPEC_LIMITS.walkDepth, OPENSPEC_LIMITS.walkDepth);
  const result: Walk = { files: [], skipped: [], complete: true };
  if (!Number.isSafeInteger(entryCap) || !Number.isSafeInteger(depthCap) || entryCap < 0 || depthCap < 0) return { files: [], skipped: [], complete: false };
  const P = pathOf(d.flavor);
  const startParts = relative === '' ? [] : relative.split('/');
  let startStat: DialectStat;
  if (startParts.length === 0) {
    const s = await d.lstat(base).catch(() => null);
    if (s === null || s.kind !== 'directory') return { files: [], skipped: [], complete: s === null };
    startStat = s;
  } else {
    const found = await locate(d, base, startParts, 'directory');
    if (!found.ok) return 'missing' in found.failure ? result : { files: [], skipped: [{ path: relative, reason: found.failure.reason }], complete: false };
    startStat = found.stats[found.stats.length - 1]!;
  }
  let visited = 0;
  const stack: { rel: string; depth: number; stat: DialectStat }[] = [{ rel: relative, depth: 0, stat: startStat }];
  while (stack.length > 0) {
    const { rel, depth, stat } = stack.pop()!;
    const listed = await listFolder(d, rel === '' ? base : P.join(base, ...rel.split('/')), stat, entryCap - visited);
    if (!listed.ok) {
      result.skipped.push({ path: rel, reason: 'missing' in listed.failure ? 'file-unreadable' : listed.failure.reason });
      result.complete = false;
      continue;
    }
    visited += listed.entries.length + listed.unsafeNames;
    if (!listed.complete) { result.complete = false; }
    // Entries with an unusable name (too long, control or direction characters) are never named in a result: the folder is reported instead.
    const refuseFolder = () => { if (!result.skipped.some(x => x.path === rel && x.reason === 'path-refused')) result.skipped.push({ path: rel, reason: 'path-refused' }); };
    if (listed.unsafeNames > 0) refuseFolder();
    const folders: { rel: string; depth: number; stat: DialectStat }[] = [];
    for (const entry of listed.entries) {
      const child = rel === '' ? entry.name : `${rel}/${entry.name}`;
      if (child.length > OPENSPEC_LIMITS.relativePathChars) {
        // Too long to be addressed as a relative path; the folder it is in is reported, not the path.
        refuseFolder();
      } else if (entry.kind === 'file') {
        if (isRelativeFor(d.flavor, entry.name)) result.files.push(child); else result.skipped.push({ path: child, reason: 'path-refused' });
      } else if (entry.kind === 'link') result.skipped.push({ path: child, reason: 'file-linked' });
      else if (entry.kind === 'other') result.skipped.push({ path: child, reason: isRelativeFor(d.flavor, entry.name) ? 'file-unreadable' : 'path-refused' });
      else if (!isRelativeFor(d.flavor, entry.name)) result.skipped.push({ path: child, reason: 'path-refused' });
      else if (depth + 1 > depthCap) { result.complete = false; result.skipped.push({ path: child, reason: 'bound-reached' }); }
      else {
        const s = await d.lstat(P.join(base, ...child.split('/'))).catch(() => null);
        if (s === null || s.kind !== 'directory' || s.reparse) result.skipped.push({ path: child, reason: s && (s.kind === 'link' || s.reparse) ? 'file-linked' : 'file-unreadable' });
        else folders.push({ rel: child, depth: depth + 1, stat: s });
      }
    }
    for (let i = folders.length - 1; i >= 0; i--) stack.push(folders[i]!);
    if (!listed.complete) break;
  }
  result.files.sort(byCodeUnit);
  return result;
}

// ---------------------------------------------------------------------------------------------
// Roots
// ---------------------------------------------------------------------------------------------

interface RootFacts { canonical: string; base: string; baseStat: DialectStat; token: RootToken }
type Resolved = { state: 'ready'; facts: RootFacts } | { state: 'invalid' | 'no-openspec-folder' | 'openspec-folder-unusable' };

export const identityOf = (s: DialectStat): string[] => [
  s.dev.toString(), s.ino.toString(),
  // Creation time where the system reports one; a folder's change time moves whenever an entry is added or
  // removed in it, so it is only the fallback (a spurious difference is a refusal, never an acceptance).
  s.birthtimeNs > 0n ? `b${s.birthtimeNs}` : `c${s.ctimeNs}`,
];

/** An opaque token over `facts`, the same only for the same facts and key. */
export const keyedToken = (key: Uint8Array, facts: readonly unknown[]): RootToken => createHmac('sha256', key).update(JSON.stringify(facts)).digest('base64url');

function tokenFor(key: Uint8Array, flavor: 'posix' | 'win32', canonical: string, root: DialectStat, base: DialectStat): RootToken {
  const text = flavor === 'win32' ? canonical.toLowerCase() : canonical;
  return keyedToken(key, ['openspec-root', 1, text, identityOf(root), identityOf(base)]);
}

async function resolveRoot(d: FsDialect, key: Uint8Array, named: unknown): Promise<Resolved> {
  // The shape is decided before the file system is touched.
  if (!isSupportedDirectory(named, d.flavor)) return { state: 'invalid' };
  const P = pathOf(d.flavor);
  let canonical: string;
  try {
    const resolved = localCanonical(d.flavor, await d.realpath(named));
    if (resolved === null) return { state: 'invalid' };
    canonical = resolved;
  } catch (error) {
    return { state: ['ENOENT', 'ENOTDIR'].includes(codeOf(error)) ? 'no-openspec-folder' : 'openspec-folder-unusable' };
  }
  try {
    const root = await d.lstat(canonical);
    if (root === null || root.kind !== 'directory') return { state: 'no-openspec-folder' };
    const base = P.join(canonical, 'openspec');
    // The entry itself: a link, a junction, another reparse point, a file or a device is not an OpenSpec folder.
    const entry = await d.lstat(base);
    if (entry === null) return { state: 'no-openspec-folder' };
    if (entry.kind !== 'directory' || entry.reparse) return { state: 'openspec-folder-unusable' };
    // Resolved, it must be exactly the resolved root plus `openspec`.
    const resolvedBase = localCanonical(d.flavor, await d.realpath(base));
    if (resolvedBase === null || !samePath(d.flavor, resolvedBase, base)) return { state: 'openspec-folder-unusable' };
    return { state: 'ready', facts: { canonical, base, baseStat: entry, token: tokenFor(key, d.flavor, canonical, root, entry) } };
  } catch (error) {
    return { state: ['ENOENT', 'ENOTDIR'].includes(codeOf(error)) ? 'no-openspec-folder' : 'openspec-folder-unusable' };
  }
}

const refusedFile: FileRead = { state: 'not-read', reason: 'path-refused' };

function makeRoot(d: FsDialect, key: Uint8Array, named: string, facts: RootFacts): ConfinedRoot {
  const confinementBase = facts.base;
  const now = async (): Promise<RootToken | null> => {
    const again = await resolveRoot(d, key, named);
    return again.state === 'ready' ? again.facts.token : null;
  };
  // The confinement base itself is inspected again before every read, list and walk: a root object outlives the
  // moment it was opened, and `openspec` (or a folder above it) may have become a link or another folder since.
  const baseFailure = async (): Promise<IncompleteReason | null> => {
    try {
      const s = await d.lstat(confinementBase);
      if (s === null) return 'file-unreadable';
      if (s.kind === 'link' || s.reparse) return 'file-linked';
      return s.kind === 'directory' && sameFile(s, facts.baseStat) ? null : 'file-unreadable';
    } catch (error) { const f = failureOf(error); return 'missing' in f ? 'file-unreadable' : f.reason; }
  };
  const root: ConfinedRoot = {
    token: facts.token,
    facts: { canonicalPath: facts.canonical, confinementBase },
    // Synchronous by contract: the facade opens the root afresh on every request, so this token is the one the
    // folder yields now; a token from an earlier request, run or folder identity differs.
    matches(token) {
      if (!isRootToken(token)) return false;
      const a = Buffer.from(facts.token), b = Buffer.from(token);
      return a.length === b.length && timingSafeEqual(a, b);
    },
    async stillCurrent() { return (await now().catch(() => null)) === facts.token; },
    async read(relative, limitBytes) {
      if (!isRelativeFor(d.flavor, relative)) return refusedFile;
      const limit = clampLimit(limitBytes, OPENSPEC_LIMITS.documentBytes);
      if (limit === null) return refusedFile;
      try {
        const stale = await baseFailure();
        if (stale !== null) return { state: 'not-read', reason: stale };
        const got = await readConfined(d, confinementBase, relative.split('/'), limit, 'whole');
        if (got.state === 'missing') return { state: 'missing' };
        if (got.state === 'refused') return { state: 'not-read', reason: got.reason };
        const text = decodeText(got.bytes);
        return text === null ? { state: 'not-read', reason: 'file-not-text' } : { state: 'read', text, bytes: got.bytes.length };
      } catch { return { state: 'not-read', reason: 'file-unreadable' }; }
    },
    async list(relative, entries = OPENSPEC_LIMITS.walkEntries) {
      if (relative !== '' && !isRelativeFor(d.flavor, relative)) return { state: 'not-read', reason: 'path-refused' };
      try {
        const stale = await baseFailure();
        if (stale !== null) return { state: 'not-read', reason: stale };
        const parts = relative === '' ? [] : relative.split('/');
        let before: DialectStat;
        if (parts.length === 0) {
          const s = await d.lstat(confinementBase);
          if (s === null) return { state: 'missing' };
          if (s.kind !== 'directory' || s.reparse) return { state: 'not-read', reason: 'file-linked' };
          before = s;
        } else {
          const found = await locate(d, confinementBase, parts, 'directory');
          if (!found.ok) return 'missing' in found.failure ? { state: 'missing' } : { state: 'not-read', reason: found.failure.reason };
          before = found.stats[found.stats.length - 1]!;
        }
        const listed = await listFolder(d, parts.length === 0 ? confinementBase : pathOf(d.flavor).join(confinementBase, ...parts), before, Math.min(entries, OPENSPEC_LIMITS.walkEntries));
        if (!listed.ok) return 'missing' in listed.failure ? { state: 'missing' } : { state: 'not-read', reason: listed.failure.reason };
        // Entries with an unusable name are left out, so a listing that left some out is not complete.
        return { state: 'listed', entries: listed.entries, complete: listed.complete && listed.unsafeNames === 0 };
      } catch { return { state: 'not-read', reason: 'file-unreadable' }; }
    },
    async walk(relative, bounds) {
      if (relative !== '' && !isRelativeFor(d.flavor, relative)) return { files: [], skipped: [{ path: '', reason: 'path-refused' }], complete: false };
      try {
        const stale = await baseFailure();
        if (stale !== null) return { files: [], skipped: [{ path: '', reason: stale }], complete: false };
        return await walkFolder(d, confinementBase, relative, bounds);
      }
      catch { return { files: [], skipped: [], complete: false }; }
    },
    async modifiedAt(folder, files = []) {
      if (!isRelativeFor(d.flavor, folder)) return null;
      try {
        if (await baseFailure() !== null) return null;
        const found = await locate(d, confinementBase, folder.split('/'), 'directory');
        if (!found.ok) return null;
        const before = found.stats[found.stats.length - 1]!;
        const listed = await listFolder(d, found.target, before, OPENSPEC_LIMITS.workedOnEntries);
        if (!listed.ok) return null;
        const names = new Set(listed.entries.filter(entry => entry.kind === 'file').map(entry => entry.name));
        if (!listed.complete) for (const name of files) names.add(name);
        let newest = before.modifiedMs;
        for (const name of names) {
          if (!isRelativeFor(d.flavor, name) || name.includes('/')) continue;
          const s = await d.lstat(pathOf(d.flavor).join(found.target, name)).catch(() => null);
          // Only a file the service would read counts: regular, no link, no second name.
          if (s !== null && s.kind === 'file' && !s.reparse && s.nlink <= 1n) newest = Math.max(newest, s.modifiedMs);
        }
        // The files were looked up by path: the folder must still be the one that was located.
        const after = await locate(d, confinementBase, folder.split('/'), 'directory');
        if (!after.ok || after.stats.some((s, i) => !sameFile(s, found.stats[i]!))) return null;
        return Number.isFinite(newest) ? newest : null;
      } catch { return null; }
    },
  };
  return root;
}

/**
 * A view of `root` in which only paths inside `folder` (a path below the `openspec` folder, such as a change's
 * folder) can be read, listed or walked; any other path is refused as `path-refused` without touching the file
 * system. Token, facts, `matches` and `stillCurrent` are the root's. A `folder` that is not a relative path
 * yields a view that refuses everything.
 */
export function confineToFolder(root: ConfinedRoot, folder: string): ConfinedRoot {
  // The folder is a relative path, so `..`, absolute and drive forms never reach the prefix test below.
  const valid = isRelativePath(folder);
  const inside = (relative: string): boolean => valid && (relative === folder || relative.startsWith(`${folder}/`));
  return {
    token: root.token,
    facts: root.facts,
    matches: token => root.matches(token),
    stillCurrent: () => root.stillCurrent(),
    read: async (relative, limitBytes) => inside(relative) ? root.read(relative, limitBytes) : refusedFile,
    list: async (relative, entries) => inside(relative) ? root.list(relative, entries) : { state: 'not-read', reason: 'path-refused' },
    walk: async (relative, bounds) => inside(relative) ? root.walk(relative, bounds) : { files: [], skipped: [{ path: '', reason: 'path-refused' }], complete: false },
    modifiedAt: async (relative, files) => inside(relative) ? root.modifiedAt(relative, files) : null,
  };
}

// ---------------------------------------------------------------------------------------------
// The reader
// ---------------------------------------------------------------------------------------------

export interface ReaderOptions {
  /** The file-system dialect; the system's own when omitted. */
  dialect?: FsDialect;
  /** The secret that keys root tokens; random for the life of the reader when omitted. */
  key?: Uint8Array;
}

/** The canonical folder a caller named for a bounded read or an inspection, or why it cannot be used. */
async function canonicalBase(d: FsDialect, base: unknown): Promise<{ ok: true; base: string } | { ok: false; failure: Failure }> {
  if (!isSupportedDirectory(base, d.flavor)) return { ok: false, failure: { reason: 'path-refused' } };
  try {
    const resolved = localCanonical(d.flavor, await d.realpath(base));
    if (resolved === null) return { ok: false, failure: { reason: 'path-refused' } };
    const s = await d.lstat(resolved);
    if (s === null || s.kind !== 'directory') return { ok: false, failure: { missing: true } };
    return { ok: true, base: resolved };
  } catch (error) { return { ok: false, failure: failureOf(error) }; }
}

export function createConfinedReader(options: ReaderOptions = {}): ConfinedReader {
  const d = options.dialect ?? nodeDialect();
  const key = options.key ?? randomBytes(32);
  if (key.length < 16) throw new RangeError('key');
  return {
    async open(directory): Promise<OpenRoot> {
      try {
        const resolved = await resolveRoot(d, key, directory);
        return resolved.state === 'ready' ? { state: 'ready', root: makeRoot(d, key, directory, resolved.facts) } : { state: resolved.state };
      } catch { return { state: 'openspec-folder-unusable' }; }
    },
    async readBounded(request: BoundedReadRequest): Promise<BoundedRead> {
      try {
        if (typeof request !== 'object' || request === null || (request.mode !== 'whole' && request.mode !== 'head')) return { state: 'refused', reason: 'path-refused' };
        if (!isRelativeFor(d.flavor, request.relative)) return { state: 'refused', reason: 'path-refused' };
        const limit = clampLimit(request.limitBytes, -1);
        if (limit === null || limit < 0) return { state: 'refused', reason: 'bound-reached' };
        const base = await canonicalBase(d, request.base);
        if (!base.ok) return 'missing' in base.failure ? { state: 'missing' } : { state: 'refused', reason: base.failure.reason };
        return await readConfined(d, base.base, request.relative.split('/'), limit, request.mode);
      } catch { return { state: 'refused', reason: 'file-unreadable' }; }
    },
    async inspect(base, relative): Promise<Inspected> {
      const missing: Inspected = { kind: 'missing', size: null, changedMs: null };
      try {
        if (relative !== '' && !isRelativeFor(d.flavor, relative)) return missing;
        const b = await canonicalBase(d, base);
        if (!b.ok) return missing;
        const found = await locate(d, b.base, relative === '' ? [] : relative.split('/'), null);
        if (!found.ok) return 'missing' in found.failure ? missing : found.failure.reason === 'file-linked' ? { kind: 'link', size: null, changedMs: null } : missing;
        const s = found.stats[found.stats.length - 1] ?? await d.lstat(b.base);
        if (s === null) return missing;
        // A file with several hard links is not a plain file here: it is never read.
        return { kind: s.kind === 'file' && s.nlink > 1n ? 'other' : s.kind, size: s.size, changedMs: s.changedMs };
      } catch { return missing; }
    },
  };
}

/** The service's reader: the system's dialect and a token key that lives for one service run. */
export const confinedReader: ConfinedReader = createConfinedReader();
