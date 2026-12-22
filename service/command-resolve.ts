// Command resolution. It decides which program file would be started for a tool the caller describes
// and returns its full path and form, or a fixed refusal. It starts nothing and opens a file
// only through the confined reader's bounded, no-link read; resolving a path and looking at an entry
// (`realpath`, `lstat`) open nothing and are made through the same file-system dialect as the reader.
//
// The rules, in order of importance:
//   - only absolute local search-path entries outside every excluded root are searched; the first match
//     decides, for the tool and for `node`, and a match in an unsupported form is a refusal, never a skip;
//   - a program is native when its leading bytes say so (the system's executable format), never by its name;
//   - the only other form is the Node entry script of the tool's npm package, found through the package
//     manifest. It is started through a native `node` resolved by the same rules, unless the tool says that
//     its package holds a native program: then that file is the program, and the script is never started;
//   - the manifest is read through the bounded no-link read and must name the tool's package, a plain
//     tested version and an entry that stays inside the package.
// Every refusal is a fixed reason code of the shared contract, never a message of the system.
import { createHash } from 'node:crypto';
import { constants, promises as fsp } from 'node:fs';
import path from 'node:path';
import {
  OPENSPEC_LIMITS, isPlainVersion, isRelativePath,
  type BoundedRead, type ConfinedReader, type ResolveInput, type ResolvedCommand, type RouteReason,
} from '../shared/openspec.ts';
import { confinedReader, nodeDialect, type DialectStat, type FsDialect } from './openspec-root.ts';

/** The first line of a package's entry script on Linux and macOS (trailing blanks and a carriage return are ignored). */
export const NODE_SHEBANG = '#!/usr/bin/env node';
/** Search-path entries looked at. Later ones are never needed for a first match; fewer is the safe direction. */
export const MAX_SEARCH_ENTRIES = 256;
/** A folder with this name holds version-manager shims, never the program itself. */
const SHIM_FOLDER = 'shims';

/** What the resolver knows about one tool. */
export interface CommandTool {
  /** The name looked up on the search path, which is also the name of the manifest's `bin` entry and of a native program. */
  readonly name: string;
  readonly packageName: string;
  /** Whether a plain version from the manifest is a tested release. */
  isTested(version: string): boolean;
  /**
   * For a package whose entry script only starts a native program it ships: where that program lies, relative to the
   * package folder with `/` between parts. When omitted the entry script itself is the program, run through `node`.
   */
  nativeFile?(platform: 'posix' | 'windows'): string;
}
/** The refusals of this module. Each is a code of the shared contract. */
export type ResolveRefusal = Extract<RouteReason, 'command-not-found' | 'form-not-supported' | 'version-not-plain' | 'version-not-tested'>;
export type ResolvedProgram = Extract<ResolvedCommand, { ok: true }>;
/** Resolves one tool. `Refusal` holds that tool's own reason codes. */
export interface ToolResolver<Refusal extends string> {
  resolve(input: ResolveInput): Promise<ResolvedProgram | { ok: false; reason: Refusal; version?: string }>;
}

// ---------------------------------------------------------------------------------------------
// Leading bytes
// ---------------------------------------------------------------------------------------------

export type NativeFormat = 'pe' | 'elf' | 'macho';

/**
 * The executable format a file's leading bytes name, or null. `platform` selects the system's own formats:
 * a PE file (`MZ`) on Windows, an ELF or Mach-O file (thin or universal) on Linux and macOS. The name of the
 * file is never an input.
 */
export function nativeFormat(head: Uint8Array, platform: 'posix' | 'windows'): NativeFormat | null {
  if (platform === 'windows') return head.length >= 2 && head[0] === 0x4d && head[1] === 0x5a ? 'pe' : null;
  if (head.length < 4) return null;
  const word = ((head[0]! << 24) | (head[1]! << 16) | (head[2]! << 8) | head[3]!) >>> 0;
  if (word === 0x7f454c46) return 'elf';
  // Thin Mach-O, 32 and 64 bit, either byte order.
  if ([0xfeedface, 0xfeedfacf, 0xcefaedfe, 0xcffaedfe].includes(word)) return 'macho';
  // Universal Mach-O shares its magic with Java class files; the architecture count that follows tells them apart
  // (a class file's version number there is 45 or more).
  if (word === 0xcafebabe || word === 0xcafebabf) {
    if (head.length < 8) return null;
    const count = ((head[4]! << 24) | (head[5]! << 16) | (head[6]! << 8) | head[7]!) >>> 0;
    return count >= 1 && count <= 30 ? 'macho' : null;
  }
  return null;
}

// ---------------------------------------------------------------------------------------------
// Paths (pure)
// ---------------------------------------------------------------------------------------------

type Flavor = 'posix' | 'win32';
const pathOf = (flavor: Flavor) => (flavor === 'win32' ? path.win32 : path.posix);

/**
 * A resolved path reduced to a local form: absolute on POSIX; on Windows a drive-qualified path with a native
 * `\\?\` prefix removed. Network and device results (`\\server\share`, `\\?\UNC\...`) give null.
 */
export function localForm(flavor: Flavor, resolved: string): string | null {
  if (typeof resolved !== 'string' || resolved.length === 0 || resolved.length > OPENSPEC_LIMITS.directoryChars || resolved.includes('\0')) return null;
  if (flavor === 'posix') return resolved.startsWith('/') && !resolved.startsWith('//') ? resolved : null;
  const plain = resolved.startsWith('\\\\?\\') ? resolved.slice(4) : resolved;
  return /^[A-Za-z]:[\\/]/.test(plain) ? plain : null;
}

/** The text of a search-path entry that may be looked at: absolute, and on Windows drive-qualified (no network or device form, no drive-relative text). */
function absoluteEntry(flavor: Flavor, entry: string): boolean {
  if (entry.length === 0 || entry.length > OPENSPEC_LIMITS.directoryChars || entry.includes('\0')) return false;
  return flavor === 'win32' ? /^[A-Za-z]:[\\/]/.test(entry) : entry.startsWith('/') && !entry.startsWith('//');
}

/** The form paths are compared in: one separator, no trailing one, and on Windows lower case. */
function comparable(flavor: Flavor, value: string): string {
  if (flavor === 'win32') {
    const s = value.replaceAll('/', '\\').toLowerCase();
    return /^[a-z]:\\$/.test(s) ? s : s.replace(/\\+$/, '');
  }
  return value === '/' ? value : value.replace(/\/+$/, '');
}

const separatorOf = (flavor: Flavor) => (flavor === 'win32' ? '\\' : '/');
/** `value` is `root` or lies below it. A folder that merely shares a name prefix is not inside. */
function isInside(flavor: Flavor, value: string, root: string): boolean {
  const v = comparable(flavor, value);
  const r = comparable(flavor, root);
  return v === r || v.startsWith(r.endsWith(separatorOf(flavor)) ? r : r + separatorOf(flavor));
}

const sameText = (flavor: Flavor, a: string, b: string): boolean => comparable(flavor, a) === comparable(flavor, b);

/** The entry a manifest's `bin` names: relative, no `..`, a JavaScript file. (Names a Windows file cannot have are refused by the reader.) */
function packageEntry(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const entry = value.startsWith('./') ? value.slice(2) : value;
  if (!isRelativePath(entry)) return null;
  if (!/\.(?:js|mjs|cjs)$/.test(entry)) return null;
  return entry;
}

// ---------------------------------------------------------------------------------------------
// The resolver
// ---------------------------------------------------------------------------------------------

/** The reader's file-system dialect, and the one question the resolver adds: may this process execute that file (POSIX only; never asked on Windows). */
export interface ResolverDialect extends FsDialect {
  /** Whether the file, links followed, is one this process may execute: the system's `access(X_OK)`. False for anything it cannot tell. */
  executable(file: string): Promise<boolean>;
}

/** The system's dialect with the system's own execute-permission check. */
export function systemResolverDialect(): ResolverDialect {
  return {
    ...nodeDialect(),
    async executable(file) {
      try { await fsp.access(file, constants.X_OK); return true; } catch { return false; }
    },
  };
}

export interface ResolverOptions {
  /** The file-system dialect; the system's own when omitted. It must be the dialect `reader` uses. */
  dialect?: ResolverDialect;
  /** The confined reader; the system's own, over `dialect`, when omitted. */
  reader?: ConfinedReader;
}

/** A refusal that carries its fixed reason up to `resolve`. */
class Refused extends Error {
  readonly reason: ResolveRefusal;
  readonly version: string | undefined;
  constructor(reason: ResolveRefusal, version?: string) { super(reason); this.reason = reason; this.version = version; }
}
const refuse = (reason: ResolveRefusal = 'form-not-supported', version?: string): never => { throw new Refused(reason, version); };

interface Match {
  /** The canonical search-path folder the match was found in. */
  dir: string;
  /** `dir` and the candidate's name. */
  file: string;
  /** Lower-case extension of the candidate (Windows), else ''. */
  extension: string;
  stat: DialectStat;
}

interface Program {
  /** Canonical full path. */
  file: string;
  stat: DialectStat;
}

export function createToolResolver(tool: CommandTool, options: ResolverOptions = {}): ToolResolver<ResolveRefusal> {
  const dialect = options.dialect ?? systemResolverDialect();
  const reader = options.reader ?? (options.dialect === undefined ? confinedReader : undefined);
  if (reader === undefined) throw new TypeError('a custom dialect needs the reader that uses it');
  return {
    async resolve(input) {
      try {
        return await resolveWith(tool, dialect, reader, input);
      } catch (error) {
        if (!(error instanceof Refused)) return { ok: false, reason: 'form-not-supported' };
        return { ok: false, reason: error.reason, ...(error.version === undefined ? {} : { version: error.version }) };
      }
    },
  };
}

async function resolveWith(tool: CommandTool, d: ResolverDialect, reader: ConfinedReader, input: ResolveInput): Promise<ResolvedProgram> {
  if (typeof input !== 'object' || input === null || (input.platform !== 'posix' && input.platform !== 'windows')) return refuse();
  const windows = input.platform === 'windows';
  const flavor: Flavor = windows ? 'win32' : 'posix';
  // The rules and the file system must be of the same system.
  if (d.flavor !== flavor) return refuse();
  const P = pathOf(flavor);
  const code = (error: unknown): string => (typeof error === 'object' && error !== null && typeof (error as { code?: unknown }).code === 'string' ? (error as { code: string }).code : '');

  // --- Canonical paths ------------------------------------------------------------------------

  /** The canonical local form of a path, or null when it does not exist, cannot be resolved or is not local. */
  const canonical = async (file: string): Promise<string | null> => {
    try { return localForm(flavor, await d.realpath(file)); }
    catch (error) { if (['ENOENT', 'ENOTDIR', 'EACCES', 'ELOOP', 'EPERM', 'ENAMETOOLONG'].includes(code(error))) return null; throw error; }
  };

  // The roots the command, its package and the search entries must lie outside of: as given, and resolved.
  const excluded: string[] = [];
  if (!Array.isArray(input.excludedRoots)) return refuse();
  for (const given of input.excludedRoots) {
    if (typeof given !== 'string' || !absoluteEntry(flavor, given)) return refuse();
    excluded.push(given);
    const resolved = await canonical(given);
    if (resolved !== null) excluded.push(resolved);
  }
  const insideRoot = (value: string): boolean => excluded.some(root => isInside(flavor, value, root));

  // --- Reads through the confined reader --------------------------------------------------------

  /**
   * A bounded read of `name` in the folder `dir`. The folder must already be canonical: it is resolved here, the
   * answer must be the folder as given (so the excluded-roots decisions made on that string are about the very
   * folder the reader then resolves for itself), the read is made under exactly that string, and the folder is
   * resolved again afterwards: a folder that was swapped meanwhile discards the read.
   */
  const readIn = async (dir: string, name: string, limitBytes: number, mode: 'whole' | 'head'): Promise<BoundedRead> => {
    const before = await canonical(dir);
    if (before === null || !sameText(flavor, before, dir)) return { state: 'refused', reason: 'path-refused' };
    const read = await reader.readBounded({ base: before, relative: name, limitBytes, mode });
    if (read.state !== 'read') return read;
    const after = await canonical(before);
    if (after === null || !sameText(flavor, after, before)) return { state: 'refused', reason: 'file-unreadable' };
    return read;
  };

  // --- The search path ---------------------------------------------------------------------------

  if (typeof input.searchPath !== 'string') return refuse('command-not-found');
  const extensions = windows
    ? (Array.isArray(input.extensions) ? input.extensions : []).filter((e): e is string => typeof e === 'string' && /^\.[^\\/:*?"<>|\u0000-\u001f. ]+$/.test(e)).map(e => e.toLowerCase())
    : [];
  const directories: string[] = [];
  const seen = new Set<string>();
  for (const raw of input.searchPath.split(windows ? ';' : ':').slice(0, MAX_SEARCH_ENTRIES)) {
    // Relative, empty, network and device entries are skipped; so is anything inside a root, as written or once resolved.
    if (!absoluteEntry(flavor, raw)) continue;
    if (insideRoot(P.normalize(raw))) continue;
    const resolved = await canonical(raw);
    if (resolved === null || insideRoot(resolved)) continue;
    const key = comparable(flavor, resolved);
    if (seen.has(key)) continue;
    seen.add(key);
    directories.push(resolved);
  }

  /** The first entry of the filtered search path that holds `name` (with each extension in order on Windows), or null. */
  const findFirst = async (name: string): Promise<Match | null> => {
    const candidates = windows ? extensions.map(e => ({ file: name + e, extension: e })) : [{ file: name, extension: '' }];
    for (const dir of directories) {
      for (const candidate of candidates) {
        const file = P.join(dir, candidate.file);
        let stat: DialectStat | null;
        try { stat = await d.lstat(file); } catch { continue; }
        // A folder, or anything that is not a file or a link, is not a program: the system's own lookup skips it.
        if (stat === null || (stat.kind !== 'file' && stat.kind !== 'link')) continue;
        let named = file;
        if (stat.kind === 'link') {
          // A link that leads nowhere, or to something that is not a file, is skipped as the system's lookup skips it.
          const resolved = await canonical(file);
          const leads = resolved === null ? null : await d.lstat(resolved).catch(() => null);
          if (resolved === null || leads === null || leads.kind !== 'file') continue;
          named = resolved;
        }
        // On Linux and macOS a file this process may not execute is skipped too, as a shell's lookup skips it: it
        // must not hide a usable installation later on the path. The file asked is the link's target, not the link.
        if (!windows && !(await d.executable(named).catch(() => false))) continue;
        return { dir, file, extension: candidate.extension, stat };
      }
    }
    return null;
  };

  /** Follow the match's links to the canonical file it names; it must be local and outside every root. */
  const target = async (match: Match): Promise<Program> => {
    const file = await canonical(match.file);
    if (file === null || insideRoot(file)) return refuse();
    const stat = await d.lstat(file);
    if (stat === null || stat.kind !== 'file' || stat.reparse) return refuse();
    return { file, stat };
  };

  /** Not in a version manager's shim folder, as the match was found nor as it resolves. */
  const outsideShims = (...files: string[]): void => {
    for (const file of files) if (P.dirname(file).split(/[\\/]/).some(part => part.toLowerCase() === SHIM_FOLDER)) refuse();
  };

  /** The name the resolved program must still carry once links are resolved. */
  const hasName = (file: string, name: string): boolean => comparable(flavor, P.basename(file)) === comparable(flavor, windows ? `${name}.exe` : name);

  const head = async (file: string, limit: number): Promise<Uint8Array> => {
    const read = await readIn(P.dirname(file), P.basename(file), limit, 'head');
    return read.state === 'read' ? read.bytes : refuse();
  };

  /** `node`: the first match on the filtered path, a native program outside every root. */
  const resolveNode = async (): Promise<Program> => {
    const match = await findFirst('node');
    if (match === null) return refuse('command-not-found');
    // `node.cmd`, `node.bat` and every other extension but the program's own are a launcher: refused, not skipped.
    if (windows && match.extension !== '.exe') return refuse();
    const program = await target(match);
    outsideShims(match.file, program.file);
    // Debian's `node` may point to `nodejs`. Do not look for `nodejs` on its own.
    if (!hasName(program.file, 'node') && (windows || !hasName(program.file, 'nodejs'))) return refuse();
    if (nativeFormat(await head(program.file, OPENSPEC_LIMITS.executableHeadBytes), input.platform) === null) return refuse();
    return program;
  };

  // --- The tool ------------------------------------------------------------------------------------

  const first = await findFirst(tool.name);
  if (first === null) return refuse('command-not-found');

  const fingerprintOf = async (files: readonly string[], extra: string): Promise<string> => {
    const hash = createHash('sha256');
    hash.update(extra);
    for (const file of files) {
      const s = await d.lstat(file).catch(() => null);
      hash.update(`\n${file}\n${s === null ? 'gone' : [s.kind, s.dev, s.ino, s.size, s.ctimeNs, s.birthtimeNs, s.changedMs].join(':')}`);
    }
    return hash.digest('hex');
  };

  /** The package manifest at `dir`: parsed, with the package's name, version and `bin` entry checked. */
  const checkManifest = async (dir: string): Promise<{ version: string; entry: string } | 'missing'> => {
    const read = await readIn(dir, 'package.json', OPENSPEC_LIMITS.manifestBytes, 'whole');
    if (read.state === 'missing') return 'missing';
    // A link, a file that is not regular, an oversized file: never read, never skipped past.
    if (read.state !== 'read') return refuse();
    let manifest: unknown;
    try { manifest = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(read.bytes)); } catch { return refuse(); }
    if (typeof manifest !== 'object' || manifest === null || Array.isArray(manifest)) return refuse();
    const m = manifest as Record<string, unknown>;
    if (m.name !== tool.packageName) return refuse();
    if (!isPlainVersion(m.version)) return refuse('version-not-plain');
    if (!tool.isTested(m.version)) return refuse('version-not-tested', m.version);
    const bin = m.bin;
    const named = typeof bin === 'string' ? bin
      : typeof bin === 'object' && bin !== null && !Array.isArray(bin) && Object.hasOwn(bin, tool.name) ? (bin as Record<string, unknown>)[tool.name] : undefined;
    const entry = packageEntry(named);
    if (entry === null) return refuse();
    return { version: m.version, entry };
  };

  /** The entry script, or a native program beside it, must be a regular file inside the package with no link along the way, outside every root. */
  const checkEntry = async (packageDir: string, entry: string): Promise<string> => {
    // The script lies in the package folder, so a package folder inside the root puts the script there too.
    const found = await reader.inspect(packageDir, entry);
    if (found.kind !== 'file') return refuse();
    const script = P.join(packageDir, ...entry.split('/'));
    if (insideRoot(script)) return refuse();
    return script;
  };

  /** The native program a package ships, when the tool says it does. The package's version goes with it. */
  const packagedNative = async (packageDir: string, relative: string, version: string): Promise<ResolvedProgram> => {
    if (!isRelativePath(relative)) return refuse();
    const file = await checkEntry(packageDir, relative);
    if (!hasName(file, tool.name)) return refuse();
    if (!windows && !(await d.executable(file).catch(() => false))) return refuse();
    if (nativeFormat(await head(file, OPENSPEC_LIMITS.executableHeadBytes), input.platform) === null) return refuse();
    return {
      ok: true, form: 'native', program: file, leadingArguments: [], manifestVersion: version,
      fingerprint: await fingerprintOf([file, P.join(packageDir, 'package.json')], 'native'),
    };
  };

  // Windows: a native program, or the launcher of a global npm installation.
  if (windows) {
    if (first.extension === '.exe') {
      const program = await target(first);
      outsideShims(first.file, program.file);
      if (!hasName(program.file, tool.name)) return refuse();
      if (nativeFormat(await head(program.file, OPENSPEC_LIMITS.executableHeadBytes), 'windows') === null) return refuse();
      return { ok: true, form: 'native', program: program.file, leadingArguments: [], manifestVersion: null, fingerprint: await fingerprintOf([program.file], 'native') };
    }
    // Only the `.cmd` launcher: `.bat`, `.com`, `.ps1` and every other extension are refused. The launcher is never
    // read or run: the manifest lies at one fixed place beside it. It must be the plain file `npm` leaves, not a
    // link, and not a local `.bin` launcher.
    if (first.extension !== '.cmd' || first.stat.kind !== 'file' || first.stat.reparse) return refuse();
    if (P.basename(first.dir).toLowerCase() === '.bin') return refuse();
    outsideShims(first.file);
    const packageDir = P.join(first.dir, 'node_modules', ...tool.packageName.split('/'));
    const manifest = await checkManifest(packageDir);
    if (manifest === 'missing') return refuse();
    const script = await checkEntry(packageDir, manifest.entry);
    if (tool.nativeFile !== undefined) return packagedNative(packageDir, tool.nativeFile('windows'), manifest.version);
    const node = await resolveNode();
    return {
      ok: true, form: 'node-script', program: node.file, leadingArguments: [script], manifestVersion: manifest.version,
      fingerprint: await fingerprintOf([node.file, script, P.join(packageDir, 'package.json')], 'node-script'),
    };
  }

  // Linux and macOS.
  const program = await target(first);
  outsideShims(first.file, program.file);
  const lead = await head(program.file, OPENSPEC_LIMITS.scriptHeadBytes);
  if (nativeFormat(lead, 'posix') !== null) {
    if (!hasName(program.file, tool.name)) return refuse();
    return { ok: true, form: 'native', program: program.file, leadingArguments: [], manifestVersion: null, fingerprint: await fingerprintOf([program.file], 'native') };
  }

  // A script: its first line must name `node` through `env`, and nothing else.
  const newline = lead.indexOf(0x0a);
  if (newline < 0 && lead.length >= OPENSPEC_LIMITS.scriptHeadBytes) return refuse();
  const firstLine = new TextDecoder('latin1').decode(newline < 0 ? lead : lead.subarray(0, newline)).replace(/[ \t\r]+$/, '');
  if (firstLine !== NODE_SHEBANG) return refuse();

  // The nearest manifest within a few folders above the script decides, even when it is the wrong one.
  let packageDir: string | null = null;
  let manifest: { version: string; entry: string } | null = null;
  for (let dir = P.dirname(program.file), n = 0; n < OPENSPEC_LIMITS.manifestSearchFolders; n++, dir = P.dirname(dir)) {
    const found = await checkManifest(dir);
    if (found !== 'missing') { packageDir = dir; manifest = found; break; }
    if (P.dirname(dir) === dir) break;
  }
  if (packageDir === null || manifest === null) return refuse();
  const script = await checkEntry(packageDir, manifest.entry);
  // The first match must itself be the manifest's entry: a package cannot vouch for another file.
  if (!sameText(flavor, script, program.file)) return refuse();
  if (tool.nativeFile !== undefined) return packagedNative(packageDir, tool.nativeFile('posix'), manifest.version);
  const node = await resolveNode();
  return {
    ok: true, form: 'node-script', program: node.file, leadingArguments: [program.file], manifestVersion: manifest.version,
    fingerprint: await fingerprintOf([node.file, program.file, P.join(packageDir, 'package.json')], 'node-script'),
  };
}
