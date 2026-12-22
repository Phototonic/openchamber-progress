// The OpenSpec command route: its fixed commands, environment values, version rules and reply mapping.
//
// It starts nothing itself: `command-process.ts` runs each command, in a run folder of its own as the working directory
// (never a worktree or a store). What comes back is untrusted: it is parsed strictly, error text inside a JSON reply is a
// failure, and every file the reply names is reduced to a path below the `openspec` folder by prefix against spellings the
// service itself knows; a reported file is never opened, resolved or inspected as reported (only the reported root is
// resolved, once, for comparison).
//
// Rules in order of importance:
//   * Only an exact tested release of a plain version is used, and the package manifest's version must equal the
//     reported one. A version, store list, list, status or apply reply that is incomplete, mistyped or carries an
//     error is a failure, never a partial reading.
//   * After a command returns the root is identified again (`unchanged()`); a changed root is a conflict.
//
// On POSIX only, the `node` match may resolve to a native executable named `nodejs` for the verified OpenSpec
// entry script. The resolver still searches for `node`, never for `nodejs`.
import {
  OPENSPEC_LIMITS, TEXT_CAPS, blockedTaskCounts, capText, cleanReadingText, isEntryName, isOpenSpecName, isPlainVersion, isRelativePath, isTestedRelease, isVersionCheckFailure,
  type ApplyState, type CommandApply, type CommandArtifact, type CommandListRow, type CommandResolver, type CommandResult,
  type CommandRefusal, type CommandRoute, type CommandStatus, type ConfinedReader, type ConfinedRoot, type IncompleteReason, type OpenRoot, type ReadScope,
  type RouteReason, type RunFolderClearResult, type RunFolderDiagnostic, type ServiceOnlyStore, type TaskCounts, type VersionCheckFailure,
} from '../shared/openspec.ts';
import {
  STOP_LIMITS, comparable, createProcessRunner, pathOf, systemResolvePath,
  type CommandOutcome, type Flavor, type Prepared, type ProcessEvent, type ProcessRunner, type RunnerLimits, type SpawnFunction, type StopFileSystem,
} from './command-process.ts';
import { commandResolver, localForm } from './openspec-resolve.ts';
import { confinedReader, isSupportedDirectory } from './openspec-root.ts';
import type { RunAcquireCause, ServiceRunAcquire, ServiceRunFolder, ServiceRunFolders } from './openspec-runfolder.ts';

export type { ChildLike, RunnerLimits, SpawnFunction, SpawnOptions, StopFileSystem } from './command-process.ts';

// ---------------------------------------------------------------------------------------------
// Fixed vocabulary
// ---------------------------------------------------------------------------------------------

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

export const DEFAULT_LIMITS: RunnerLimits = {
  deadlineMs: OPENSPEC_LIMITS.commandDeadlineMs, outputBytes: OPENSPEC_LIMITS.commandOutputBytes, concurrent: OPENSPEC_LIMITS.concurrentCommands,
  ...STOP_LIMITS,
};
const MAX_STORES = 64;
const GIT_FILE_BYTES = 4096;
const CACHE_LIMIT = 32;
const FAILED_VERSION_MS = 30_000;

// ---------------------------------------------------------------------------------------------
// Injected interfaces
// ---------------------------------------------------------------------------------------------

export type RunnerEvent =
  | ProcessEvent
  | { kind: 'version-check-failed'; reason: VersionCheckFailure }
  | { kind: 'run-folder-clear'; state: RunFolderClearResult['state']; cleared: number; retained: Partial<Record<RunFolderDiagnostic, number>> }
  | { kind: 'run-folder-acquire-refused'; reason: Extract<ServiceRunAcquire, { ok: false }>['reason']; cause?: RunAcquireCause };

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

export type CommandRunner = CommandRoute & Pick<ProcessRunner<RouteReason>, 'drain' | 'shutdown'>;

// ---------------------------------------------------------------------------------------------
// Pure helpers: reported paths
// ---------------------------------------------------------------------------------------------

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
// The runner
// ---------------------------------------------------------------------------------------------

type RunFacts = { directory: string; linkSpellings: readonly string[] };
type Outcome = CommandOutcome<unknown, RouteReason, IncompleteReason>;

type VersionVerdict = { state: 'ok'; version: string } | ({ state: 'unsupported' } & CommandRefusal);
type Cached = VersionVerdict | { state: 'failed'; reason: VersionCheckFailure; expires: number };

export function createCommandRunner(options: RunnerOptions): CommandRunner {
  const platform = options.platform ?? (process.platform === 'win32' ? 'windows' : 'posix');
  const flavor: Flavor = platform === 'windows' ? 'win32' : 'posix';
  const P = pathOf(flavor);
  const resolver = options.resolver ?? commandResolver;
  const reader = options.reader ?? confinedReader;
  const env = options.env ?? process.env;
  // An observer that throws can never take a slot or a folder with it.
  const observe = (event: RunnerEvent): void => { try { options.observe?.(event); } catch { /* ignored */ } };
  type AcquireRefusalEvent = Extract<RunnerEvent, { kind: 'run-folder-acquire-refused' }>;
  let lastAcquireRefusal: AcquireRefusalEvent | null = null;
  function observeAcquireRefusal(reason: AcquireRefusalEvent['reason'], cause?: RunAcquireCause): void {
    if (lastAcquireRefusal?.reason === reason && lastAcquireRefusal.cause === cause) return;
    lastAcquireRefusal = { kind: 'run-folder-acquire-refused', reason, ...(cause === undefined ? {} : { cause }) };
    observe(lastAcquireRefusal);
  }
  const resolvePath = options.resolvePath ?? systemResolvePath;
  const runner = createProcessRunner({
    platform, env, resolver, programs: ['openspec', 'node'],
    passed: flavor === 'win32' ? WINDOWS_PASSED : POSIX_PASSED,
    switches: ENVIRONMENT_SWITCHES,
    reportsError: reply => isObject(reply) && reportsError(reply),
    limits: { ...DEFAULT_LIMITS, ...options.limits },
    spawn: options.spawn, killGroup: options.killGroup, stopFs: options.stopFs, resolvePath, observe,
  });
  const cache = new Map<string, Cached>();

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
    return runner.prepare(excluded);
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

  /** The run folder of one command. A refusal is reported once per change of its reason. */
  async function acquire(spec: Spec): Promise<ServiceRunAcquire> {
    try {
      const acquired = await options.runFolders.acquire({
        link: spec.link, readFor: spec.readFor,
        onClear: ({ state, cleared, left }) => {
          const retained: Partial<Record<RunFolderDiagnostic, number>> = {};
          for (const { diagnostic } of left) retained[diagnostic] = (retained[diagnostic] ?? 0) + 1;
          observe({ kind: 'run-folder-clear', state, cleared, retained });
        },
      });
      if (acquired.ok) lastAcquireRefusal = null;
      else observeAcquireRefusal(acquired.reason, acquired.cause);
      return acquired;
    } catch {
      observeAcquireRefusal('runtime-folder-unusable');
      return { ok: false, reason: 'runtime-folder-unusable' };
    }
  }

  const execute = (spec: Spec): Promise<Outcome> => runner.execute<ServiceRunFolder, unknown, IncompleteReason>({
    prepared: spec.prepared, args: spec.args, signal: spec.signal,
    acquire: () => acquire(spec),
    map: async (reply, run) => {
      try { return { ok: true, value: await spec.map(reply, run) }; }
      catch (error) { return { ok: false, reason: error instanceof Unusable ? error.reason : 'reply-unusable' }; }
    },
  });

  // ---- Version and the form of the command -----------------------------------------------------

  /** Judge a reported version against the rules; the result is remembered per executable file. */
  function judge(version: unknown, manifestVersion: string | null): VersionVerdict {
    if (!isPlainVersion(version)) return { state: 'unsupported', reason: 'version-not-plain' };
    if (!isTestedRelease(version)) return { state: 'unsupported', reason: 'version-not-tested', version };
    if (manifestVersion !== null && manifestVersion !== version) return { state: 'unsupported', reason: 'version-mismatch' };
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
        if (runner.closing()) return timedOut;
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

  type Ensured = { ok: true; prepared: Prepared; version: string } | { ok: false; outcome: Outcome };
  async function ensure(root: ConfinedRoot, signal?: AbortSignal): Promise<Ensured> {
    const prepared = await prepare(root);
    if (!prepared.ok) return prepared;
    const { value } = prepared;
    const result = await versionOf(value, root, signal);
    if (!result.ok) return { ok: false, outcome: result.outcome };
    const known = result.known;
    if (known.state === 'unsupported') {
      const { reason, version } = known;
      return { ok: false, outcome: { kind: 'unsupported', reason, ...(version === undefined ? {} : { version }) } };
    }
    return { ok: true, prepared: value, version: known.version };
  }

  // ---- The route -------------------------------------------------------------------------------

  function toResult<T>(outcome: Outcome): CommandResult<T> {
    switch (outcome.kind) {
      case 'ok': return { ok: true, value: outcome.value as T };
      case 'unsupported': return { ok: false, outcome: 'unsupported', reason: outcome.reason, ...(outcome.version === undefined ? {} : { version: outcome.version }) };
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
  async function read<T>(scope: ReadScope, args: string[], map: (reply: unknown, context: MappingContext) => Promise<T>): Promise<CommandResult<T>> {
    if (scope.store !== null && !isOpenSpecName(scope.store)) return { ok: false, outcome: 'failed', reason: 'path-refused' };
    const checked = await ensure(scope.root, scope.signal);
    if (!checked.ok) return toResult<T>(checked.outcome);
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
      return checked.ok ? { ok: true, value: { version: checked.version } } : toResult<{ version: string }>(checked.outcome);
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

    drain: () => runner.drain(),
    shutdown: () => runner.shutdown(),
  };
}
