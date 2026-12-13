// The OpenSpec command runner and mapping: the one module that refers to a process-starting interface.
//
// It starts only what the resolver returned (the exact program plus its leading arguments) followed by a fixed
// subcommand, never through a shell, with closed input, an explicit environment and a run folder of its own as
// the working directory (never a worktree or a store). Every command has a hard deadline, its output is capped,
// and a command that is stopped is stopped together with what it started. What comes back is untrusted: it is
// parsed strictly, error text inside a JSON reply is a failure, and every file the reply names is reduced to a
// path below the `openspec` folder by prefix against spellings the service itself knows; a reported file is never
// opened, resolved or inspected as reported (only the reported root is resolved, once, for comparison).
//
// Rules in order of importance:
//   * Start only the resolved program and its leading arguments; refuse a `.cmd` or `.bat` program even if given.
//   * The child's environment equals an allowlist built here; nothing else is inherited.
//   * Stop on Linux and macOS by signalling the child's own process group; on Windows with the system's own
//     `taskkill`, by full path, only for the integer id of a child that has not reported its exit, never after exit
//     and never from the search path. If it is unusable the command process alone is ended and nothing claims more.
//   * A run folder is released only after the command's exit is reported, and a slot is freed only then too (a
//     backstop frees the slot, never the folder, for a process that cannot be ended).
//   * The request ends on its own timer: a stopped command settles at once and is cleaned up in the background.
//   * Only an exact tested release of a plain version is used, and the package manifest's version must equal the
//     reported one. A version, store list, list, status or apply reply that is incomplete, mistyped or carries an
//     error is a failure, never a partial reading.
//   * After a command returns the root is identified again (`unchanged()`); a changed root is a conflict.
//
// On POSIX only, the `node` match may resolve to a native executable named `nodejs` for the verified OpenSpec
// entry script. The resolver still searches for `node`, never for `nodejs`.
import { spawn as nodeSpawn } from 'node:child_process';
import { realpath as realpathCallback } from 'node:fs';
import path from 'node:path';
import {
  OPENSPEC_LIMITS, TEXT_CAPS, blockedTaskCounts, capText, cleanReadingText, isEntryName, isOpenSpecName, isRelativePath, isTestedRelease, isVersionCheckFailure, parsePlainVersion,
  type ApplyState, type CommandApply, type CommandArtifact, type CommandListRow, type CommandResolver, type CommandResult,
  type CommandRoute, type CommandStatus, type ConfinedReader, type ConfinedRoot, type IncompleteReason, type OpenRoot, type ReadScope,
  type ResolvedCommand, type RouteReason, type RunFolderClearResult, type RunFolderDiagnostic, type ServiceOnlyStore, type TaskCounts, type VersionCheckFailure,
} from '../shared/openspec.ts';
import { commandResolver, localForm } from './openspec-resolve.ts';
import { confinedReader, isSupportedDirectory, nodeDialect } from './openspec-root.ts';
import type { RunAcquireCause, ServiceRunAcquire, ServiceRunFolder, ServiceRunFolders } from './openspec-runfolder.ts';

// ---------------------------------------------------------------------------------------------
// Fixed vocabulary
// ---------------------------------------------------------------------------------------------

type Flavor = 'posix' | 'win32';
const pathOf = (flavor: Flavor) => (flavor === 'win32' ? path.win32 : path.posix);

function storeArguments(store: string | null): string[] { return store === null ? [] : ['--store', store]; }
/** The fixed argument lists. Only a change name and a store id vary, each matching the name pattern. */
export const COMMANDS = {
  version: (): string[] => ['version', '--json'],
  storeList: (): string[] => ['store', 'list', '--json'],
  list: (archived: boolean, store: string | null): string[] => ['list', ...(archived ? ['--archived'] : []), '--json', ...storeArguments(store)],
  statusAll: (store: string | null): string[] => ['status', '--all', '--json', ...storeArguments(store)],
  status: (name: string, store: string | null): string[] => ['status', '--change', name, '--json', ...storeArguments(store)],
  apply: (name: string, store: string | null): string[] => ['instructions', 'apply', '--change', name, '--json', ...storeArguments(store)],
};

/** Switches that turn telemetry, update checks, completions and colour off. Always set, whatever the service's environment holds. */
export const ENVIRONMENT_SWITCHES: Readonly<Record<string, string>> = {
  OPENSPEC_TELEMETRY: '0', DO_NOT_TRACK: '1', OPENSPEC_NO_UPDATE_CHECK: '1', OPENSPEC_NO_COMPLETIONS: '1', NO_COLOR: '1',
};
/** Variables copied from the service's environment when set: folders, locale, and the configuration and data home overrides. */
export const POSIX_PASSED = ['HOME', 'TMPDIR', 'LANG', 'LANGUAGE', 'LC_ALL', 'LC_CTYPE', 'LC_MESSAGES', 'LC_COLLATE', 'LC_NUMERIC', 'LC_TIME', 'XDG_CONFIG_HOME', 'XDG_DATA_HOME'] as const;
export const WINDOWS_PASSED = ['USERPROFILE', 'HOMEDRIVE', 'HOMEPATH', 'APPDATA', 'LOCALAPPDATA', 'TEMP', 'TMP', 'SystemRoot', 'SystemDrive', 'windir', 'LANG', 'XDG_CONFIG_HOME', 'XDG_DATA_HOME'] as const;
export const DEFAULT_WINDOWS_EXTENSIONS = ['.com', '.exe', '.bat', '.cmd'] as const;

export interface RunnerLimits {
  /** Per command. */
  deadlineMs: number;
  outputBytes: number;
  /** Commands that run at once, across all roots. */
  concurrent: number;
  /** Between asking a process group to end and forcing it. */
  graceMs: number;
  /** For `taskkill` itself. */
  taskkillDeadlineMs: number;
  /** A process that cannot be ended frees its slot (never its folder) after this long. */
  slotBackstopMs: number;
  /** A command that exits with an error no later than this after it started, with no JSON on stdout, is started once more. */
  quickFailMs: number;
  /** The pause before that second start. */
  retryDelayMs: number;
}
export const DEFAULT_LIMITS: RunnerLimits = {
  deadlineMs: OPENSPEC_LIMITS.commandDeadlineMs, outputBytes: OPENSPEC_LIMITS.commandOutputBytes, concurrent: OPENSPEC_LIMITS.concurrentCommands,
  graceMs: 1000, taskkillDeadlineMs: 3000, slotBackstopMs: 10_000, quickFailMs: 2000, retryDelayMs: 100,
};
const MAX_STORES = 64;
const GIT_FILE_BYTES = 4096;
const CACHE_LIMIT = 32;
const FAILED_VERSION_MS = 30_000;

// ---------------------------------------------------------------------------------------------
// Injected interfaces
// ---------------------------------------------------------------------------------------------

/** The part of a child process this module uses. The real one is Node's `ChildProcess`. */
export interface ChildLike {
  readonly pid: number | undefined;
  readonly stdout: {
    on(event: 'data', listener: (chunk: Uint8Array) => void): unknown;
    on(event: 'end' | 'error', listener: () => void): unknown;
    destroy(): unknown;
  } | null;
  on(event: 'exit', listener: (code: number | null, signal: string | null) => void): unknown;
  on(event: 'close', listener: () => void): unknown;
  on(event: 'error', listener: (error: Error) => void): unknown;
  kill(signal?: NodeJS.Signals): boolean;
}
export interface SpawnOptions {
  cwd: string;
  env: Record<string, string>;
  shell: false;
  detached: boolean;
  windowsHide: true;
  stdio: ['ignore', 'pipe', 'ignore'] | 'ignore';
}
/** The only place a process is started. Tests supply their own. */
export type SpawnFunction = (program: string, args: readonly string[], options: SpawnOptions) => ChildLike;
const systemSpawn: SpawnFunction = (program, args, options) => nodeSpawn(program, [...args], options) as unknown as ChildLike;

/** What the `taskkill` guards ask of the file system: the entry itself, never through a link. */
export interface StopFileSystem {
  lstat(file: string): Promise<{ kind: 'file' | 'directory' | 'link' | 'other'; reparse: boolean } | null>;
}

export type RunnerEvent =
  | { kind: 'version-check-failed'; reason: VersionCheckFailure }
  | { kind: 'stop'; how: 'group' | 'tree' | 'process'; cause: 'deadline' | 'output' | 'request' }
  | { kind: 'release'; removed: boolean; diagnostic: string | null }
  | { kind: 'run-folder-clear'; state: RunFolderClearResult['state']; cleared: number; retained: Partial<Record<RunFolderDiagnostic, number>> }
  | { kind: 'run-folder-acquire-refused'; reason: Extract<ServiceRunAcquire, { ok: false }>['reason']; cause?: RunAcquireCause }
  /** A command that could not be ended before the slot backstop; its folder stays until the exit is reported. */
  | { kind: 'stuck' }
  /** Why a command ended in `command-failed`: for logs and tests only, never part of a reply. Carries no output text. */
  | { kind: 'failed'; detail: 'exit' | 'error' | 'start' | 'error-reply'; exitCode: number | null; elapsedMs: number; stdoutBytes: number }
  /** The one second start of a read-only command that failed fast with no usable reply. */
  | { kind: 'retry' };

export interface RunnerOptions {
  /** Creates and removes the folders commands start in. */
  runFolders: ServiceRunFolders;
  resolver?: CommandResolver;
  reader?: ConfinedReader;
  platform?: 'posix' | 'windows';
  /** The service's own environment: the source of the allowlisted variables and of the search path. */
  env?: NodeJS.ProcessEnv;
  spawn?: SpawnFunction;
  /** Signals the process group of a child (POSIX). */
  killGroup?: (pid: number, signal: NodeJS.Signals) => void;
  stopFs?: StopFileSystem;
  /** Resolves a folder: the reported root and the search-path entries. A reported file is never given to it. */
  resolvePath?: (file: string) => Promise<string>;
  limits?: Partial<RunnerLimits>;
  observe?: (event: RunnerEvent) => void;
}

/** An unsupported result that names the plain version found, when the reason is about the version. */
export type VersionedUnsupported = { ok: false; outcome: 'unsupported'; reason: RouteReason; version?: string };
export type ProbeResult = CommandResult<{ version: string }> | VersionedUnsupported;

export interface CommandRunner extends CommandRoute {
  probe(root: ConfinedRoot, signal?: AbortSignal): Promise<ProbeResult>;
  /** Resolves when every background clean-up (stopping, waiting for exit, run-folder removal) has finished. */
  drain(): Promise<void>;
  /**
   * For the end of the service: starts nothing more, stops every command still running (the process group on POSIX, `taskkill` on
   * Windows, by the rules of any other stop), and resolves once their run folders are removed. A command that cannot be ended keeps
   * its folder and this does not wait for it, so the caller bounds the wait.
   */
  shutdown(): Promise<void>;
}

// ---------------------------------------------------------------------------------------------
// Pure helpers: reported paths
// ---------------------------------------------------------------------------------------------

/** The form two spellings are compared in: on Windows one separator and no case. Only for comparing; the text is never altered. */
const comparable = (flavor: Flavor, value: string): string => (flavor === 'win32' ? value.replaceAll('/', '\\').toLowerCase() : value);
const isSeparator = (flavor: Flavor, ch: string | undefined): boolean => ch === '/' || (flavor === 'win32' && ch === '\\');

/** The folders a reported file may lie under, in spellings the service itself knows. */
export interface ReportedFolders {
  flavor: Flavor;
  /** The link inside the run folder as created and as resolved (empty for a store read or the version report). */
  linkSpellings: readonly string[];
  /** The confinement base: the root's own `openspec` folder. */
  confinementBase: string;
}

/**
 * The part of a reported file below `openspec`, as a relative path, or null. Matching is by prefix of the raw text
 * against a known spelling with a separator after it (so `.../openspec-x` is not `.../openspec`); the text is never
 * normalised, resolved or opened. Backslashes become `/` only on Windows, and the rest must be a plain relative
 * path: no `..`, no `.`, no empty segment, nothing absolute.
 */
export function relativeBelowOpenSpec(folders: ReportedFolders, reported: unknown): string | null {
  if (typeof reported !== 'string' || reported.length === 0 || reported.length > OPENSPEC_LIMITS.directoryChars + OPENSPEC_LIMITS.relativePathChars) return null;
  for (const known of [...folders.linkSpellings, folders.confinementBase]) {
    if (known.length === 0 || reported.length <= known.length) continue;
    // The head is cut by the raw length of the known spelling before folding, so a fold that changes a length cannot shift the cut.
    if (comparable(folders.flavor, reported.slice(0, known.length)) !== comparable(folders.flavor, known) || !isSeparator(folders.flavor, reported[known.length])) continue;
    const rest = reported.slice(known.length + 1);
    const relative = folders.flavor === 'win32' ? rest.replaceAll('\\', '/') : rest;
    return isRelativePath(relative) ? relative : null;
  }
  return null;
}

/** The path inside change `name` (`changes/<name>/...`), as a change-relative path; null when outside that change. */
export function insideChange(relative: string | null, name: string): string | null {
  if (relative === null) return null;
  const prefix = `changes/${name}/`;
  return relative.startsWith(prefix) && relative.length > prefix.length ? relative.slice(prefix.length) : null;
}

/** Whether the reported change folder is exactly `changes/<name>`. */
const isChangeFolder = (relative: string | null, name: string): boolean => relative === `changes/${name}`;

/** Reported text that is a folder: shape-checked, then compared with the folder expected, resolved only when the spelling differs. */
async function reportedRootMatches(flavor: Flavor, reported: unknown, expected: string, resolvePath: (file: string) => Promise<string>): Promise<boolean> {
  if (!isSupportedDirectory(reported, flavor)) return false;
  const trim = (value: string): string => (value.length > 3 ? value.replace(/[\\/]+$/, '') : value);
  if (comparable(flavor, trim(reported)) === comparable(flavor, trim(expected))) return true;
  let resolved: string | null;
  try { resolved = localForm(flavor, await resolvePath(reported)); } catch { return false; }
  return resolved !== null && comparable(flavor, trim(resolved)) === comparable(flavor, trim(expected));
}

const byCodeUnit = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

// ---------------------------------------------------------------------------------------------
// Pure helpers: reply mapping
// ---------------------------------------------------------------------------------------------

/** A reply that cannot be used; the reason is fixed. */
class Unusable extends Error {
  readonly reason: IncompleteReason;
  constructor(reason: IncompleteReason = 'reply-unusable') { super(reason); this.reason = reason; }
}
const unusable = (reason: IncompleteReason = 'reply-unusable'): never => { throw new Unusable(reason); };

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);
const isCount = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
const asObject = (value: unknown): Json => (isObject(value) ? value : unusable());
const asArray = (value: unknown): unknown[] => (Array.isArray(value) ? value : unusable());
const asString = (value: unknown, cap: number = TEXT_CAPS.heading): string => (typeof value === 'string' && value.length > 0 && value.length <= cap ? value : unusable());
const asIds = (value: unknown): string[] => asArray(value).map(item => asString(item, TEXT_CAPS.artifactId));

/** An error reported inside a JSON reply: a top-level `status` list with an entry of severity `error`. */
function reportsError(reply: Json): boolean {
  const status = reply.status;
  return Array.isArray(status) && status.some(entry => isObject(entry) && entry.severity === 'error');
}

/** What the mapping knows about one command's folders. */
export interface MappingContext {
  flavor: Flavor;
  /** The root the reply must report: the run folder (a worktree read) or the store's validated root. */
  expectedRoot: string;
  folders: ReportedFolders;
  resolvePath: (file: string) => Promise<string>;
}

async function checkRoot(context: MappingContext, reply: Json): Promise<void> {
  const root = asObject(reply.root);
  if (!await reportedRootMatches(context.flavor, root.path, context.expectedRoot, context.resolvePath)) unusable();
}

const mapFile = (context: MappingContext, reported: unknown, name: string): string => insideChange(relativeBelowOpenSpec(context.folders, reported), name) ?? unusable();

export function mapListReply(reply: unknown): CommandListRow[] {
  const changes = asArray(asObject(reply).changes);
  if (changes.length > OPENSPEC_LIMITS.walkEntries) return unusable('bound-reached');
  return changes.map((entry): CommandListRow => {
    const row = asObject(entry);
    const name = typeof row.name === 'string' && isEntryName(row.name) ? row.name : unusable();
    const { completedTasks: checked, totalTasks: total } = row;
    return { name, tasks: isCount(checked) && isCount(total) && checked <= total ? { checked, total } : null };
    // Listed by name, as the file route lists: the command orders by modification time, which varies with the file system.
  }).sort((a, b) => byCodeUnit(a.name, b.name));
}

const ARTIFACT_STATUSES = ['done', 'ready', 'blocked', 'skipped'] as const;
function mapArtifacts(context: MappingContext, entry: Json, name: string): CommandArtifact[] {
  const paths = entry.artifactPaths === undefined ? {} : asObject(entry.artifactPaths);
  return asArray(entry.artifacts).map((value): CommandArtifact => {
    const artifact = asObject(value);
    const id = asString(artifact.id, TEXT_CAPS.artifactId);
    const status = (ARTIFACT_STATUSES as readonly unknown[]).includes(artifact.status) ? artifact.status as CommandArtifact['status'] : unusable();
    const reported = !Object.hasOwn(paths, id) || paths[id] === undefined ? null : asObject(paths[id]);
    const existing = reported === null || reported.existingOutputPaths === undefined ? [] : asArray(reported.existingOutputPaths);
    return {
      id, requires: asIds(artifact.requires), status, missing: artifact.missingDeps === undefined ? [] : asIds(artifact.missingDeps),
      outputPattern: asString(artifact.outputPath, TEXT_CAPS.filePath),
      files: existing.map(file => mapFile(context, file, name)).sort(byCodeUnit),
    };
  });
}

/** One change's status entry. The change folder it reports must be `changes/<name>`. */
export function mapStatusEntry(context: MappingContext, value: unknown, expectedName: string | null): CommandStatus {
  const entry = asObject(value);
  const name = typeof entry.changeName === 'string' && isEntryName(entry.changeName) ? entry.changeName : unusable();
  if (expectedName !== null && name !== expectedName) return unusable();
  if (!isChangeFolder(relativeBelowOpenSpec(context.folders, entry.changeRoot), name)) return unusable();
  const schema = entry.schemaName === undefined || entry.schemaName === null ? null : capText(asString(entry.schemaName, 4096), TEXT_CAPS.schemaName).text;
  return { name, schema, artifacts: mapArtifacts(context, entry, name), applyRequires: asIds(entry.applyRequires) };
}

export async function mapStatusAllReply(context: MappingContext, reply: unknown): Promise<CommandStatus[]> {
  const body = asObject(reply);
  await checkRoot(context, body);
  const changes = asArray(body.changes);
  if (changes.length > OPENSPEC_LIMITS.walkEntries) return unusable('bound-reached');
  return changes.map(entry => mapStatusEntry(context, entry, null)).sort((a, b) => byCodeUnit(a.name, b.name));
}

export async function mapStatusReply(context: MappingContext, reply: unknown, name: string): Promise<CommandStatus> {
  const body = asObject(reply);
  await checkRoot(context, body);
  return mapStatusEntry(context, body, name);
}

const APPLY_STATES: readonly ApplyState[] = ['ready', 'blocked', 'all_done'];

/**
 * The apply reply. A task or file outside its change makes the whole reply unusable (the contract has no channel to
 * say "dropped" beside a value, and a reading that silently lacks a task would look complete). Tracked files are the
 * files that hold a listed task, those reported unavailable, and every context file of the artifact group that holds
 * one of those (the group of the schema's tracked artifact); all are sorted by name.
 */
export async function mapApplyReply(context: MappingContext, reply: unknown, expectedName: string): Promise<CommandApply> {
  const body = asObject(reply);
  await checkRoot(context, body);
  if (body.changeName !== expectedName) return unusable();
  if (!isChangeFolder(relativeBelowOpenSpec(context.folders, body.changeDir), expectedName)) return unusable();
  const progress = asObject(body.progress);
  if (!isCount(progress.total) || !isCount(progress.complete) || progress.complete > progress.total) return unusable();
  if (typeof body.taskTrackingConfigured !== 'boolean') return unusable();
  const state = (APPLY_STATES as readonly unknown[]).includes(body.state) ? body.state as ApplyState : unusable();

  const kept = asArray(body.tasks);
  if (kept.length > OPENSPEC_LIMITS.tasksPerChange) return unusable('bound-reached');
  const tasks = kept.map((value, index) => {
    const task = asObject(value);
    if (typeof task.description !== 'string' || typeof task.done !== 'boolean') return unusable();
    if (typeof task.line !== 'number' || !Number.isSafeInteger(task.line) || task.line < 1) return unusable();
    const number = typeof task.id === 'string' && /^\d{1,9}$/.test(task.id) ? Number(task.id) : index + 1;
    const text = cleanReadingText(task.description, TEXT_CAPS.taskText);
    return {
      number, text: text.text, checked: task.done, file: mapFile(context, task.sourcePath, expectedName), line: task.line,
      ...(text.truncated ? { textTruncated: true } : {}), ...(text.altered ? { lossy: true } : {}),
    };
  });

  const unavailable = body.unavailableTrackingFiles === undefined ? [] : asArray(body.unavailableTrackingFiles)
    .map(value => mapFile(context, asObject(value).path, expectedName));
  const tracked = new Set<string>([...tasks.map(task => task.file), ...unavailable]);
  if (body.contextFiles !== undefined) {
    for (const group of Object.values(asObject(body.contextFiles))) {
      const files = asArray(group).map(file => mapFile(context, file, expectedName));
      if (files.some(file => tracked.has(file))) for (const file of files) tracked.add(file);
    }
  }
  return {
    name: expectedName, taskTrackingConfigured: body.taskTrackingConfigured, state,
    progress: { total: progress.total, complete: progress.complete },
    trackedFiles: [...tracked].sort(byCodeUnit), unavailableFiles: [...new Set(unavailable)].sort(byCodeUnit), tasks,
  };
}

/**
 * The task counts an apply reply gives, in the shapes the file route uses. `progress` counts every checkbox, empty ones
 * included, and is never derived from the listed tasks.
 *  - no tracking configured: `none` with no total (the file route has no such case; this shape is not confirmed against it);
 *  - a tracked file that could not be read: `{ tracking: 'tracked', checked: 0, total: null, exact: false }`, as the file route says;
 *  - tracking configured, blocked, no tracked file reported, and the status reply shows that none of the artifacts the
 *    change needs for applying has an output: the file is not written yet. An existing `tasks.md` that lists nothing is
 *    also blocked with no tracked file, so without that evidence the counts are the unread lower bound.
 * (Only the facade can say `unknown` for an unresolved schema, from the status reply's null schema.)
 */
export function taskCountsOf(apply: CommandApply, status?: Pick<CommandStatus, 'artifacts' | 'applyRequires'>): TaskCounts {
  if (!apply.taskTrackingConfigured) return { tracking: 'none', checked: 0, total: null, exact: true };
  if (apply.unavailableFiles.length > 0) return { tracking: 'tracked', checked: 0, total: null, exact: false };
  return blockedTaskCounts(apply, status) ?? { tracking: 'tracked', checked: apply.progress.complete, total: apply.progress.total, exact: true };
}

// ---------------------------------------------------------------------------------------------
// Environment
// ---------------------------------------------------------------------------------------------

const lookup = (env: NodeJS.ProcessEnv, flavor: Flavor, name: string): string | undefined => {
  if (flavor === 'posix') return env[name];
  const key = Object.keys(env).find(candidate => candidate.toLowerCase() === name.toLowerCase());
  return key === undefined ? undefined : env[key];
};
const plainText = (value: string | undefined): value is string => typeof value === 'string' && value.length > 0 && value.length <= 32_768 && !value.includes('\0');

/** Absolute search-path entries that are local and outside every excluded root (as written or resolved). */
async function filterSearchPath(flavor: Flavor, searchPath: string, excluded: readonly string[], resolvePath: (file: string) => Promise<string>): Promise<string[]> {
  const P = pathOf(flavor);
  const sep = flavor === 'win32' ? '\\' : '/';
  const strip = (value: string): string => comparable(flavor, flavor === 'win32' ? value.replaceAll('/', '\\') : value).replace(/[\\/]+$/, '');
  const inside = (value: string): boolean => excluded.some(root => { const v = strip(value); const r = strip(root); return v === r || v.startsWith(r + sep); });
  const kept: string[] = [];
  for (const entry of searchPath.split(flavor === 'win32' ? ';' : ':').slice(0, 256)) {
    if (!isSupportedDirectory(entry, flavor)) continue;
    if (inside(P.normalize(entry))) continue;
    let resolved: string | null;
    try { resolved = localForm(flavor, await resolvePath(entry)); } catch { continue; }
    if (resolved === null || inside(resolved)) continue;
    kept.push(entry);
  }
  return kept;
}

/** The child's environment: exactly the allowlist, the filtered search path and the switches. */
export function buildEnvironment(flavor: Flavor, source: NodeJS.ProcessEnv, searchPath: readonly string[]): Record<string, string> {
  const env: Record<string, string> = {};
  for (const name of flavor === 'win32' ? WINDOWS_PASSED : POSIX_PASSED) {
    const value = lookup(source, flavor, name);
    if (plainText(value)) env[name] = value;
  }
  env[flavor === 'win32' ? 'Path' : 'PATH'] = searchPath.join(flavor === 'win32' ? ';' : ':');
  return { ...env, ...ENVIRONMENT_SWITCHES };
}

// ---------------------------------------------------------------------------------------------
// The runner
// ---------------------------------------------------------------------------------------------

type RunFacts = { directory: string; linkSpellings: readonly string[] };
type Outcome =
  | { kind: 'ok'; value: unknown }
  | { kind: 'unsupported'; reason: RouteReason }
  | { kind: 'failed'; reason: IncompleteReason }
  | { kind: 'conflict' };

interface Prepared { program: string; leading: string[]; env: Record<string, string>; resolved: Extract<ResolvedCommand, { ok: true }> }
type VersionVerdict = { state: 'ok'; version: string } | { state: 'unsupported'; reason: RouteReason; version?: string };
type Cached = VersionVerdict | { state: 'failed'; reason: VersionCheckFailure; expires: number };
type Verdict = { kind: 'closed'; code: number | null } | { kind: 'stop'; cause: 'deadline' | 'output' | 'request' } | { kind: 'error' };

/** Set by an attempt that ended in a failure that may be tried again. */
interface Attempt { retryable: boolean }

interface Live {
  child: ChildLike;
  exited: boolean;
  stdoutEnded: boolean;
  exitWaiters: (() => void)[];
  stopping: boolean;
}

/** Whether the collected stdout is a JSON document: a command that printed one has answered, whatever its exit code. */
function parsesAsJson(chunks: readonly Uint8Array[]): boolean {
  try { JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks))); return true; } catch { return false; }
}

export function createCommandRunner(options: RunnerOptions): CommandRunner {
  const platform = options.platform ?? (process.platform === 'win32' ? 'windows' : 'posix');
  const flavor: Flavor = platform === 'windows' ? 'win32' : 'posix';
  const P = pathOf(flavor);
  const resolver = options.resolver ?? commandResolver;
  const reader = options.reader ?? confinedReader;
  const env = options.env ?? process.env;
  const spawn = options.spawn ?? systemSpawn;
  const killGroup = options.killGroup ?? ((pid: number, signal: NodeJS.Signals) => { process.kill(-pid, signal); });
  const limits: RunnerLimits = { ...DEFAULT_LIMITS, ...options.limits };
  // An observer that throws can never take a slot or a folder with it.
  const observe = (event: RunnerEvent): void => { try { options.observe?.(event); } catch { /* ignored */ } };
  type AcquireRefusalEvent = Extract<RunnerEvent, { kind: 'run-folder-acquire-refused' }>;
  let lastAcquireRefusal: AcquireRefusalEvent | null = null;
  function observeAcquireRefusal(reason: AcquireRefusalEvent['reason'], cause?: RunAcquireCause): void {
    if (lastAcquireRefusal?.reason === reason && lastAcquireRefusal.cause === cause) return;
    lastAcquireRefusal = { kind: 'run-folder-acquire-refused', reason, ...(cause === undefined ? {} : { cause }) };
    observe(lastAcquireRefusal);
  }
  const stopFs: StopFileSystem = options.stopFs ?? nodeDialect();
  const resolvePath = options.resolvePath ?? ((file: string) => new Promise<string>((resolve, reject) => realpathCallback.native(file, (error, resolved) => (error ? reject(error) : resolve(resolved)))));
  const background = new Set<Promise<void>>();
  const cache = new Map<string, Cached>();
  /** Commands that were started and whose clean-up is not finished (a leader that exited may leave a member of its group holding the output), the reads in progress, and whether the service is ending. */
  const running = new Set<Live>();
  const inflight = new Set<Promise<Outcome>>();
  let closing = false;

  // ---- Concurrency: at most `limits.concurrent` commands at once, across all roots ------------

  let active = 0;
  const waiting: { grant: () => void; cancelled: boolean }[] = [];
  const acquireSlot = (signal: AbortSignal | undefined): Promise<(() => void) | null> => new Promise(resolve => {
    if (signal?.aborted) { resolve(null); return; }
    let released = false;
    const free = (): void => {
      if (released) return;
      released = true; active--;
      for (let next = waiting.shift(); next !== undefined; next = waiting.shift()) { if (!next.cancelled) { next.grant(); break; } }
    };
    const onAbort = (): void => { entry.cancelled = true; resolve(null); };
    const entry = { cancelled: false, grant: () => { signal?.removeEventListener('abort', onAbort); active++; resolve(free); } };
    if (active < limits.concurrent && waiting.length === 0) { entry.grant(); return; }
    signal?.addEventListener('abort', onAbort, { once: true });
    waiting.push(entry);
  });

  const track = (work: Promise<void>): void => {
    const done: Promise<void> = work.catch(() => undefined).finally(() => { background.delete(done); });
    background.add(done);
  };

  // ---- Preparing a command --------------------------------------------------------------------

  /** The common checkout of a linked worktree, from the text of its `.git` file; null for anything else. Used only as an exclusion, never opened. */
  async function commonCheckout(root: ConfinedRoot): Promise<string | null> {
    const read = await reader.readBounded({ base: root.facts.canonicalPath, relative: '.git', limitBytes: GIT_FILE_BYTES, mode: 'whole' }).catch(() => null);
    if (read === null || read.state !== 'read') return null;
    const match = /^gitdir:\s*(.+?)\s*$/m.exec(new TextDecoder().decode(read.bytes));
    if (match === null) return null;
    const text = flavor === 'win32' ? match[1]!.replaceAll('\\', '/') : match[1]!;
    const at = text.lastIndexOf('/.git/worktrees/');
    if (at < 0) return null;
    const folder = text.slice(0, at);
    const absolute = P.isAbsolute(folder) ? folder : P.resolve(root.facts.canonicalPath, folder);
    return isSupportedDirectory(absolute, flavor) ? absolute : null;
  }

  async function prepare(root: ConfinedRoot): Promise<{ ok: true; value: Prepared } | { ok: false; outcome: Outcome }> {
    const excluded = [root.facts.canonicalPath];
    const common = await commonCheckout(root);
    if (common !== null) excluded.push(common);
    const searchPath = lookup(env, flavor, 'PATH') ?? '';
    const pathext = lookup(env, flavor, 'PATHEXT');
    const extensions = flavor === 'win32' ? (plainText(pathext) ? pathext.split(';').filter(Boolean) : [...DEFAULT_WINDOWS_EXTENSIONS]) : [];
    const resolved = await resolver.resolve({ platform, searchPath, extensions, excludedRoots: excluded });
    if (!resolved.ok) return { ok: false, outcome: { kind: 'unsupported', reason: resolved.reason } };
    // Whatever the resolver found, a launcher is never started and the program must be a full path.
    const refusedForm: Outcome = { kind: 'unsupported', reason: 'form-not-supported' };
    if (!P.isAbsolute(resolved.program) || (flavor === 'win32' && !/\.exe$/i.test(resolved.program))) return { ok: false, outcome: refusedForm };
    const base = P.basename(resolved.program);
    const stem = flavor === 'win32' ? base.replace(/\.exe$/i, '').toLowerCase() : base;
    const nodeAlias = flavor === 'posix' && stem === 'nodejs' && resolved.form === 'node-script' && resolved.leadingArguments.length === 1;
    if (stem !== 'node' && stem !== 'openspec' && !nodeAlias) return { ok: false, outcome: refusedForm };
    if (resolved.leadingArguments.length > 1 || resolved.leadingArguments.some(arg => !P.isAbsolute(arg) || !/\.(?:js|mjs|cjs)$/i.test(arg))) return { ok: false, outcome: refusedForm };
    const filtered = await filterSearchPath(flavor, searchPath, excluded, resolvePath);
    return { ok: true, value: { program: resolved.program, leading: [...resolved.leadingArguments], env: buildEnvironment(flavor, env, filtered), resolved } };
  }

  // ---- Stopping -------------------------------------------------------------------------------

  /** `taskkill` by its full path, only when the system folder and the file can be trusted. Null otherwise. */
  async function taskkillPath(): Promise<{ tool: string; folder: string; systemRoot: string } | null> {
    const systemRoot = lookup(env, flavor, 'SystemRoot');
    if (!isSupportedDirectory(systemRoot, 'win32')) return null;
    const folder = path.win32.join(systemRoot, 'System32');
    const tool = path.win32.join(folder, 'taskkill.exe');
    let found: Awaited<ReturnType<StopFileSystem['lstat']>>;
    try { found = await stopFs.lstat(tool); } catch { return null; }
    return found !== null && found.kind === 'file' && !found.reparse ? { tool, folder, systemRoot } : null;
  }

  const waitForExit = (live: Live, ms: number): Promise<void> => new Promise(resolve => {
    if (live.exited) { resolve(); return; }
    const timer = setTimeout(resolve, ms);
    live.exitWaiters.push(() => { clearTimeout(timer); resolve(); });
  });

  async function stop(live: Live, cause: 'deadline' | 'output' | 'request'): Promise<void> {
    if (live.stopping) return;
    live.stopping = true;
    const { child } = live;
    const pid = child.pid;
    // A member of the group may outlive its leader while it holds the output pipe open.
    const membersMayLive = !live.exited || !live.stdoutEnded;
    try { child.stdout?.destroy(); } catch { /* already closed */ }
    if (flavor === 'posix') {
      const signal = (name: NodeJS.Signals): void => {
        try {
          if (typeof pid === 'number' && Number.isSafeInteger(pid) && pid > 0) killGroup(pid, name); else child.kill(name);
        } catch { /* the group is gone */ }
      };
      if (!membersMayLive) return;
      observe({ kind: 'stop', how: 'group', cause });
      signal('SIGTERM');
      await waitForExit(live, limits.graceMs);
      signal('SIGKILL');
      return;
    }
    // Windows: the system's `taskkill`, only for the integer id of a child that has not reported its exit.
    if (live.exited) return;
    const trusted = typeof pid === 'number' && Number.isSafeInteger(pid) && pid > 0 ? await taskkillPath() : null;
    if (trusted !== null && !live.exited) {
      const finished = await new Promise<boolean>(resolve => {
        let settled = false;
        let killer: ChildLike | undefined;
        let killerGone = false;
        let helperExited: () => void = () => undefined;
        const done = (ok: boolean): void => { if (!settled) { settled = true; clearTimeout(timer); resolve(ok); } };
        const timer = setTimeout(() => {
          // The helper missed its deadline: it is ended too, and its exit is awaited (bounded) by `drain()`.
          if (killer !== undefined && !killerGone) {
            const helper = killer;
            track(new Promise<void>(finished => {
              const backstop = setTimeout(finished, limits.slotBackstopMs);
              helperExited = () => { clearTimeout(backstop); finished(); };
              try { helper.kill(); } catch { helperExited(); }
            }));
          }
          done(false);
        }, limits.taskkillDeadlineMs);
        try {
          killer = spawn(trusted.tool, ['/T', '/F', '/PID', String(pid)], {
            cwd: trusted.folder, env: { SystemRoot: trusted.systemRoot }, shell: false, detached: false, windowsHide: true, stdio: 'ignore',
          });
          killer.on('error', () => { killerGone = true; helperExited(); done(false); });
          killer.on('exit', code => { killerGone = true; helperExited(); done(code === 0); });
        } catch { done(false); }
      });
      if (finished) { observe({ kind: 'stop', how: 'tree', cause }); return; }
    }
    // The tool is unusable or failed: end the command process itself and claim nothing about what it started.
    if (!live.exited) { observe({ kind: 'stop', how: 'process', cause }); try { child.kill(); } catch { /* gone */ } }
  }

  // ---- Running one command --------------------------------------------------------------------

  interface Spec {
    prepared: Prepared;
    args: string[];
    link: ConfinedRoot | null;
    readFor: ConfinedRoot;
    signal?: AbortSignal;
    /** Maps the parsed reply while the run folder still exists. */
    map(reply: unknown, run: RunFacts): Promise<unknown>;
  }

  /** While the service is ending nothing new starts; a read in progress is tracked so that the end can wait for it. */
  async function execute(spec: Spec): Promise<Outcome> {
    if (closing) return { kind: 'failed', reason: 'command-failed' };
    const work = attempts(spec);
    inflight.add(work);
    try { return await work; } finally { inflight.delete(work); }
  }

  /** Waits `ms`, or less when the request ends; resolves either way. */
  const pause = (ms: number, signal: AbortSignal | undefined): Promise<void> => new Promise(resolve => {
    if (signal?.aborted) { resolve(); return; }
    const done = (): void => { clearTimeout(timer); signal?.removeEventListener('abort', done); resolve(); };
    const timer = setTimeout(done, ms);
    signal?.addEventListener('abort', done, { once: true });
  });

  /**
   * Every command this runner starts only reads (`version`, `store list`, `list`, `status`, `instructions apply`), so one that
   * exits with an error soon after it started and said no JSON is started once more as a fresh process: an early failure that
   * leaves no reply cannot have changed anything and is not an answer. A stop (deadline, output limit, request), a start failure,
   * and any reply that parsed (an error reply included) are final. The second attempt is never retried. It runs inside the
   * request's own timer (an ended request starts nothing), under the same per-command deadline and output limit, and the first
   * attempt's output is already gone, so the reply budget is untouched.
   */
  async function attempts(spec: Spec): Promise<Outcome> {
    const first: Attempt = { retryable: false };
    const outcome = await start(spec, first);
    if (!first.retryable || closing || spec.signal?.aborted) return outcome;
    await pause(limits.retryDelayMs, spec.signal);
    if (closing || spec.signal?.aborted) return outcome;
    observe({ kind: 'retry' });
    return start(spec, { retryable: false });
  }

  async function start(spec: Spec, attempt: Attempt): Promise<Outcome> {
    if (spec.signal?.aborted) return { kind: 'failed', reason: 'request-timed-out' };
    const free = await acquireSlot(spec.signal);
    if (free === null) return { kind: 'failed', reason: 'request-timed-out' };
    let slotFreed = false;
    const freeOnce = (): void => { if (!slotFreed) { slotFreed = true; free(); } };

    let run: ServiceRunFolder;
    try {
      const acquired = await options.runFolders.acquire({
        link: spec.link, readFor: spec.readFor,
        onClear: ({ state, cleared, left }) => {
          const retained: Partial<Record<RunFolderDiagnostic, number>> = {};
          for (const { diagnostic } of left) retained[diagnostic] = (retained[diagnostic] ?? 0) + 1;
          observe({ kind: 'run-folder-clear', state, cleared, retained });
        },
      });
      if (!acquired.ok) {
        freeOnce();
        observeAcquireRefusal(acquired.reason, acquired.cause);
        return { kind: 'unsupported', reason: acquired.reason };
      }
      lastAcquireRefusal = null;
      run = acquired.run;
    } catch {
      freeOnce();
      observeAcquireRefusal('runtime-folder-unusable');
      return { kind: 'unsupported', reason: 'runtime-folder-unusable' };
    }

    const release = async (): Promise<void> => {
      try {
        const result = await run.release(true);
        observe({ kind: 'release', removed: result.removed, diagnostic: result.diagnostic });
      } catch { observe({ kind: 'release', removed: false, diagnostic: 'link-not-removed' }); }
    };
    let tracked: Live | null = null;
    const untrack = (): void => { if (tracked !== null) running.delete(tracked); };
    const finishWith = async (result: Outcome): Promise<Outcome> => { await release(); untrack(); freeOnce(); return result; };
    // The request may have ended while the slot or the folder was being obtained: nothing is started then.
    if (spec.signal?.aborted) return finishWith({ kind: 'failed', reason: 'request-timed-out' });
    if (closing) return finishWith({ kind: 'failed', reason: 'command-failed' });

    let child: ChildLike;
    const startedAt = Date.now();
    try {
      child = spawn(spec.prepared.program, [...spec.prepared.leading, ...spec.args], {
        cwd: run.directory, env: spec.prepared.env, shell: false, detached: flavor === 'posix', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'],
      });
    } catch {
      // Nothing was started, so nothing can still be using the folder.
      observe({ kind: 'failed', detail: 'start', exitCode: null, elapsedMs: Date.now() - startedAt, stdoutBytes: 0 });
      return finishWith({ kind: 'failed', reason: 'command-failed' });
    }
    const live: Live = { child, exited: false, stdoutEnded: false, exitWaiters: [], stopping: false };
    running.add(live);
    tracked = live;
    const markExited = (): void => { live.exited = true; for (const waiter of live.exitWaiters.splice(0)) waiter(); };
    const chunks: Uint8Array[] = [];
    let bytes = 0;

    const verdict = await new Promise<Verdict>(resolve => {
      let done = false;
      let exitCode: number | null = null;
      const finish = (value: Verdict): void => {
        if (done) return;
        done = true; clearTimeout(timer); spec.signal?.removeEventListener('abort', onAbort); resolve(value);
      };
      const onAbort = (): void => finish({ kind: 'stop', cause: 'request' });
      const timer = setTimeout(() => finish({ kind: 'stop', cause: 'deadline' }), limits.deadlineMs);
      spec.signal?.addEventListener('abort', onAbort, { once: true });
      if (spec.signal?.aborted) finish({ kind: 'stop', cause: 'request' });
      child.stdout?.on('data', chunk => {
        if (done) return;
        bytes += chunk.length;
        if (bytes > limits.outputBytes) { chunks.length = 0; finish({ kind: 'stop', cause: 'output' }); return; }
        chunks.push(chunk);
      });
      child.stdout?.on('end', () => { live.stdoutEnded = true; });
      child.stdout?.on('error', () => undefined);
      child.on('exit', code => { exitCode = code; markExited(); });
      child.on('error', () => { if (child.pid === undefined) markExited(); finish({ kind: 'error' }); });
      child.on('close', () => { markExited(); finish({ kind: 'closed', code: exitCode }); });
      if (child.stdout === null) finish({ kind: 'error' });
    });

    // Clean-up after the command: stop what is still running, wait for the exit, then release the folder and the slot.
    const settleAfter = async (stopCause: 'deadline' | 'output' | 'request' | null): Promise<void> => {
      if (stopCause !== null) await stop(live, stopCause);
      else if (!live.exited) await stop(live, 'request');
      if (!live.exited) {
        // The slot is freed after a backstop for a process that cannot be ended; the folder is not released then.
        await waitForExit(live, limits.slotBackstopMs);
        if (!live.exited) {
          // The folder stays until the exit is reported, however late that is; the slot does not wait for it.
          observe({ kind: 'stuck' });
          track(new Promise<void>(resolve => { live.exitWaiters.push(() => { release().then(resolve, resolve); untrack(); }); }));
          freeOnce();
          return;
        }
      }
      await release();
      untrack();
      freeOnce();
    };

    if (verdict.kind === 'stop') {
      track(settleAfter(verdict.cause));
      return { kind: 'failed', reason: verdict.cause === 'output' ? 'output-too-large' : 'command-timed-out' };
    }
    if (verdict.kind === 'error' || verdict.code !== 0) {
      track(settleAfter(null));
      const elapsedMs = Date.now() - startedAt;
      observe({ kind: 'failed', detail: verdict.kind === 'error' ? 'error' : 'exit', exitCode: verdict.kind === 'error' ? null : verdict.code, elapsedMs, stdoutBytes: bytes });
      // Only an exit with a number, soon after the start, with nothing on stdout that parses as JSON, may be tried once more.
      attempt.retryable = verdict.kind === 'closed' && typeof verdict.code === 'number' && elapsedMs <= limits.quickFailMs && !parsesAsJson(chunks);
      return { kind: 'failed', reason: 'command-failed' };
    }

    // The command exited and its output is complete. The root is identified again before the reply is used.
    let outcome: Outcome;
    try {
      if (!await run.unchanged()) outcome = { kind: 'conflict' };
      else {
        let reply: unknown;
        try { reply = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks))); } catch { return finishWith({ kind: 'failed', reason: 'reply-unusable' }); }
        if (isObject(reply) && reportsError(reply)) {
          observe({ kind: 'failed', detail: 'error-reply', exitCode: 0, elapsedMs: Date.now() - startedAt, stdoutBytes: bytes });
          return finishWith({ kind: 'failed', reason: 'command-failed' });
        }
        outcome = { kind: 'ok', value: await spec.map(reply, { directory: run.directory, linkSpellings: run.linkSpellings }) };
      }
    } catch (error) {
      outcome = { kind: 'failed', reason: error instanceof Unusable ? error.reason : 'reply-unusable' };
    }
    return finishWith(outcome);
  }

  // ---- Version and the form of the command -----------------------------------------------------

  /** Judge a reported version against the rules; the result is remembered per executable file. */
  function judge(version: unknown, manifestVersion: string | null): VersionVerdict {
    if (typeof version !== 'string' || parsePlainVersion(version) === null) return { state: 'unsupported', reason: 'version-not-plain' };
    if (!isTestedRelease(version)) return { state: 'unsupported', reason: 'version-not-tested', version };
    if (manifestVersion !== null && manifestVersion !== version) return { state: 'unsupported', reason: 'version-mismatch', version };
    return { state: 'ok', version };
  }

  type VersionResult = { ok: true; known: VersionVerdict } | { ok: false; outcome: Outcome };
  const versionFlights = new Map<string, Promise<VersionResult>>();
  const timedOut: VersionResult = { ok: false, outcome: { kind: 'failed', reason: 'request-timed-out' } };
  const failedVersion = (reason: VersionCheckFailure): VersionResult => ({ ok: false, outcome: { kind: 'failed', reason } });

  function rememberVersion(key: string, verdict: Cached): void {
    // Reuse the bounded installation cache; refreshing an expired entry shouldn't evict a different installation.
    cache.delete(key);
    if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value!);
    cache.set(key, verdict);
  }

  /** One version report per executable file at a time; every waiter shares it and each ends on its own request's end. */
  function versionOf(value: Prepared, root: ConfinedRoot, signal?: AbortSignal): Promise<VersionResult> {
    const key = value.resolved.fingerprint;
    if (signal?.aborted) return Promise.resolve(timedOut);
    const cached = cache.get(key);
    if (cached !== undefined) {
      if (cached.state !== 'failed') return Promise.resolve({ ok: true, known: cached });
      if (cached.expires > performance.now()) return Promise.resolve(failedVersion(cached.reason));
    }
    let flight = versionFlights.get(key);
    if (flight === undefined) {
      const started: Promise<VersionResult> = (async (): Promise<VersionResult> => {
        const outcome = await execute({
          prepared: value, args: COMMANDS.version(), link: null, readFor: root,
          map: async reply => {
            if (!isObject(reply) || typeof reply.version !== 'string') return unusable('reply-unusable');
            return reply.version;
          },
        });
        if (closing) return timedOut;
        if (outcome.kind === 'failed' && isVersionCheckFailure(outcome.reason)) {
          // Command exits and stops do not reach the successful run's identity check.
          if (!await root.stillCurrent()) return { ok: false, outcome: { kind: 'conflict' } };
          if (cache.get(key)?.state !== 'failed') observe({ kind: 'version-check-failed', reason: outcome.reason });
          rememberVersion(key, { state: 'failed', reason: outcome.reason, expires: performance.now() + FAILED_VERSION_MS });
        }
        if (outcome.kind !== 'ok') return { ok: false, outcome };
        const known = judge(outcome.value, value.resolved.manifestVersion);
        rememberVersion(key, known);
        return { ok: true, known };
      })().finally(() => { versionFlights.delete(key); });
      versionFlights.set(key, started);
      flight = started;
    }
    if (signal === undefined) return flight;
    const shared = flight;
    return new Promise<VersionResult>((resolve, reject) => {
      const onAbort = (): void => resolve(timedOut);
      signal.addEventListener('abort', onAbort, { once: true });
      void shared.then(
        result => { signal.removeEventListener('abort', onAbort); resolve(result); },
        error => { signal.removeEventListener('abort', onAbort); reject(error); },
      );
    });
  }

  type Ensured = { ok: true; prepared: Prepared; version: string } | { ok: false; outcome: Outcome; version?: string };
  async function ensure(root: ConfinedRoot, signal?: AbortSignal): Promise<Ensured> {
    const prepared = await prepare(root);
    if (!prepared.ok) return prepared;
    const { value } = prepared;
    const result = await versionOf(value, root, signal);
    if (!result.ok) return { ok: false, outcome: result.outcome };
    const known = result.known;
    if (known.state === 'unsupported') return { ok: false, outcome: { kind: 'unsupported', reason: known.reason }, ...(known.version === undefined ? {} : { version: known.version }) };
    return { ok: true, prepared: value, version: known.version };
  }

  // ---- The route -------------------------------------------------------------------------------

  function toResult<T>(outcome: Outcome, version?: string): CommandResult<T> | VersionedUnsupported {
    switch (outcome.kind) {
      case 'ok': return { ok: true, value: outcome.value as T };
      case 'unsupported': return { ok: false, outcome: 'unsupported', reason: outcome.reason, ...(version === undefined ? {} : { version }) };
      case 'failed': return { ok: false, outcome: 'failed', reason: outcome.reason };
      case 'conflict': return { ok: false, outcome: 'conflict' };
    }
  }

  function contextFor(scope: ReadScope, run: RunFacts): MappingContext {
    return {
      flavor, resolvePath,
      expectedRoot: scope.store === null ? run.directory : scope.root.facts.canonicalPath,
      folders: { flavor, linkSpellings: scope.store === null ? run.linkSpellings : [], confinementBase: scope.root.facts.confinementBase },
    };
  }

  /** A read of one root: the version first (remembered), then the one command, in a run folder of its own. */
  async function read<T>(scope: ReadScope, args: string[], map: (reply: unknown, context: MappingContext) => Promise<T>): Promise<CommandResult<T> | VersionedUnsupported> {
    if (scope.store !== null && !isOpenSpecName(scope.store)) return { ok: false, outcome: 'failed', reason: 'path-refused' };
    const checked = await ensure(scope.root, scope.signal);
    if (!checked.ok) return toResult<T>(checked.outcome, checked.version);
    const outcome = await execute({
      prepared: checked.prepared, args, link: scope.store === null ? scope.root : null, readFor: scope.root, signal: scope.signal,
      map: (reply, run) => map(reply, contextFor(scope, run)),
    });
    return toResult<T>(outcome);
  }

  const refusedName: CommandResult<never> = { ok: false, outcome: 'failed', reason: 'path-refused' };

  return {
    async probe(root, signal) {
      const checked = await ensure(root, signal);
      return checked.ok ? { ok: true, value: { version: checked.version } } : toResult<{ version: string }>(checked.outcome, checked.version);
    },

    async stores(root, signal) {
      const checked = await ensure(root, signal);
      if (!checked.ok) return toResult<ServiceOnlyStore[]>(checked.outcome);
      const outcome = await execute({
        prepared: checked.prepared, args: COMMANDS.storeList(), link: null, readFor: root, signal,
        map: async reply => {
          const seen = new Set<string>();
          const found: { id: string; root: string }[] = [];
          for (const value of asArray(asObject(reply).stores)) {
            const entry = asObject(value);
            // A store whose id does not match the name pattern is dropped; so is one named twice.
            if (typeof entry.id !== 'string' || !isOpenSpecName(entry.id) || seen.has(entry.id)) continue;
            if (!isSupportedDirectory(entry.root, flavor)) continue;
            // Another valid store past the bound is not silently left out.
            if (found.length >= MAX_STORES) return unusable('bound-reached');
            seen.add(entry.id);
            found.push({ id: entry.id, root: entry.root });
          }
          const opened: ServiceOnlyStore[] = [];
          for (const store of found) opened.push({ id: store.id, root: await reader.open(store.root).catch((): OpenRoot => ({ state: 'openspec-folder-unusable' })) });
          return opened;
        },
      });
      return toResult<ServiceOnlyStore[]>(outcome);
    },

    list: (scope, archived) => read(scope, COMMANDS.list(archived, scope.store), async (reply, context) => {
      await checkRoot(context, asObject(reply));
      return mapListReply(reply);
    }),
    statusAll: scope => read(scope, COMMANDS.statusAll(scope.store), (reply, context) => mapStatusAllReply(context, reply)),
    status: async (scope, name) => (typeof name === 'string' && isOpenSpecName(name)
      ? read(scope, COMMANDS.status(name, scope.store), (reply, context) => mapStatusReply(context, reply, name))
      : refusedName),
    apply: async (scope, name) => (typeof name === 'string' && isOpenSpecName(name)
      ? read(scope, COMMANDS.apply(name, scope.store), (reply, context) => mapApplyReply(context, reply, name))
      : refusedName),

    async drain() {
      while (background.size > 0) await Promise.all([...background]);
    },

    async shutdown() {
      closing = true;
      await Promise.all([...running].map(live => stop(live, 'request')));
      // Each read ends once its command has closed, and hands its clean-up (waiting for the exit, removing the folder) to the background.
      await Promise.allSettled([...inflight]);
      while (background.size > 0) await Promise.all([...background]);
    },
  };
}
