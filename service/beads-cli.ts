// The Beads command route: which `bd` may be used, its five fixed commands, their environment and the strict reading of
// their replies. The rules in words are in docs/contracts.md, "Beads issue reading"; the vocabulary is in shared/beads.ts.
//
// It starts nothing itself: `command-process.ts` runs each command. It makes no folder either: the caller hands over a
// private folder (an empty one for the version, a copy of the store for the reads), and `bd` is never pointed at a store
// of a project.
//
// Rules in order of importance:
//   * The arguments are the lists of `BEADS_COMMANDS`, unchanged. Nothing from a project, a request or a reply is added.
//   * Only a native `bd` of a tested release with the tested store schema reads, checked before a copy is made.
//   * The environment is the fixed switches and what the private folder names (its store, home, temporary files).
//   * One bad reply is a failure with a fixed reason. bd's own words are never returned, logged or put in an event.
//   * After a read that failed or was cancelled nothing further starts.
import {
  BEADS_COMMANDS, BEADS_ENVIRONMENT, BEADS_LIMITS, BEADS_SCHEMA_MIGRATION, checkBdVersion, isBeadsRelease, parseBdBlocked, parseBdList, parseBdReady, parseBdStatuses, parseBdVersion,
  type BdReads, type BdReply, type BeadsCommand, type BeadsCommandReason, type BeadsReadReason, type BeadsReason, type BeadsRelease, type BeadsStoreReason,
} from '../shared/beads.ts';
import {
  STOP_LIMITS, createProcessRunner,
  type CommandFolder, type CommandOutcome, type Prepared, type ProcessEvent, type ProcessRunner, type ProcessRunnerOptions, type RunnerLimits,
} from './command-process.ts';
import { createToolResolver, type CommandTool, type ResolverOptions, type ToolResolver } from './command-resolve.ts';
import type { BeadsReading } from './beads-model.ts';

// ---------------------------------------------------------------------------------------------
// The tool, its environment and limits
// ---------------------------------------------------------------------------------------------

/** The npm package's entry script only starts the program beside it, so that program is the one used. */
const BD: CommandTool = { name: 'bd', packageName: '@beads/bd', isTested: isBeadsRelease, nativeFile: platform => (platform === 'windows' ? 'bin/bd.exe' : 'bin/bd') };
export const createBeadsResolver = (options: ResolverOptions = {}): ToolResolver<BeadsCommandReason> => createToolResolver(BD, options);

/** What Windows itself needs to run a program. Nothing is passed on elsewhere: no locale, proxy, token or `BEADS_*` value of the user. */
export const BEADS_WINDOWS_PASSED = ['SystemRoot', 'SystemDrive', 'windir'] as const;
export const BEADS_RUNNER_LIMITS: RunnerLimits = {
  // Two commands at once over all requests. Those of one request follow each other, see `read`.
  deadlineMs: BEADS_LIMITS.commandDeadlineMs, outputBytes: BEADS_LIMITS.commandOutputBytes, concurrent: 2, ...STOP_LIMITS,
};
/** What bd 1.4.x says on its error output, and nowhere else, about a store of another schema. */
export const SCHEMA_MISMATCH_TEXT = 'schema version mismatch: database is at v';
const FAILED_VERSION_MS = 30_000;
const VERSION_CACHE = 32;

// ---------------------------------------------------------------------------------------------
// Interface
// ---------------------------------------------------------------------------------------------

/** What one command starts in: a neutral working folder, and the variables that name its private store, home and temporary folder. */
export interface BeadsCommandFolder extends CommandFolder { readonly environment: Readonly<Record<string, string>> }
/**
 * One private folder. `acquire` is called once per started command and matched by one `release` of what it gave, after that
 * command's exit, which may come after the read has returned. Between two commands nothing is held, so whoever asked for the
 * folder keeps a hold of their own until `read` has settled.
 */
export interface BeadsFolderSource {
  acquire(): Promise<{ ok: true; run: BeadsCommandFolder } | { ok: false; reason: BeadsStoreReason }>;
}
/** Makes a folder without any store data, for a version check. The check releases it. */
export type MakeBlankFolder = () => Promise<{ ok: true; folder: BeadsFolderSource & { release(): Promise<unknown> } } | { ok: false; reason: BeadsStoreReason | 'request-timed-out' | 'conflict' }>;

/** A `bd` that passed the check. It is for `read` of the same object only. */
export interface CheckedBd { readonly version: BeadsRelease; readonly prepared: Prepared }
export type BeadsCheck =
  | { kind: 'ok'; bd: CheckedBd }
  /** `version` is the plain version that was found, with `version-not-tested` only. */
  | { kind: 'refused'; reason: BeadsCommandReason | BeadsStoreReason; version: string | null }
  | { kind: 'conflict' }
  /** The request or the service ended before the check did. It says nothing about `bd`. */
  | { kind: 'ended' };
export type BeadsRead =
  /** Whole, or with the reasons why not. */
  | { kind: 'read'; reading: BeadsReading }
  /** The folder source gave no folder. */
  | { kind: 'refused'; reason: BeadsStoreReason }
  | { kind: 'conflict' };

/** For logs and tests. No event carries a path or anything bd said. */
export type BeadsEvent = ProcessEvent | { kind: 'version-check-failed' };

export interface BeadsCommandsOptions extends Partial<Pick<ProcessRunnerOptions<BeadsCommandReason>, 'platform' | 'env' | 'spawn' | 'killGroup' | 'stopFs' | 'resolvePath'>> {
  resolver?: ToolResolver<BeadsCommandReason>;
  limits?: Partial<RunnerLimits>;
  /** For the four reads together. */
  requestDeadlineMs?: number;
  observe?: (event: BeadsEvent) => void;
}
export interface BeadsCommands extends Pick<ProcessRunner<never>, 'drain' | 'shutdown'> {
  /**
   * Finds `bd` outside the excluded folders (the project, its main checkout, the folder of the store) and checks its version in
   * a blank folder. The answer is kept per program file, a failure for 30 s only, so `blank` is mostly not called. It gets no
   * signal, because requests share one check and the first may end before the others.
   */
  check(input: { excluded: readonly string[]; blank: MakeBlankFolder; signal: AbortSignal }): Promise<BeadsCheck>;
  /** The four reads of one copy. No command is waiting for the copy any more once this settles. `signal` is the request's own end; the reads also end by themselves after the request limit. */
  read(input: { bd: CheckedBd; copy: BeadsFolderSource; signal: AbortSignal }): Promise<BeadsRead>;
}

// ---------------------------------------------------------------------------------------------
// The commands
// ---------------------------------------------------------------------------------------------

type Refusal = BeadsCommandReason | BeadsStoreReason;
type Verdict = ReturnType<typeof checkBdVersion>;
type NoVerdict = Exclude<BeadsCheck, { kind: 'ok' }>;

/**
 * The verdict on a version reply. bd names its store schema since 1.4.1 only. A reply that lacks nothing else is judged by its
 * version: 1.4.0 is known to use the tested schema, and an older release is named as not tested rather than as a failed check.
 */
export function judgeBdVersion(text: string): Verdict {
  const verdict = checkBdVersion(parseBdVersion(text));
  if (verdict.ok || verdict.reason !== 'version-check-failed') return verdict;
  let data: unknown;
  try { const reply = JSON.parse(text) as { schema_version?: unknown; data?: unknown } | null; data = reply?.schema_version === 1 ? reply.data : null; } catch { return verdict; }
  if (typeof data !== 'object' || data === null || Object.hasOwn(data, 'latest_schema_migration') || Object.hasOwn(data, 'error')) return verdict;
  const { version } = data as { version?: unknown };
  if (typeof version !== 'string') return verdict;
  const byVersion = checkBdVersion({ ok: true, value: { version, schemaMigration: BEADS_SCHEMA_MIGRATION } });
  return byVersion.ok && byVersion.version !== '1.4.0' ? verdict : byVersion;
}

export function createBeadsCommands(options: BeadsCommandsOptions = {}): BeadsCommands {
  const platform = options.platform ?? (process.platform === 'win32' ? 'windows' : 'posix');
  const observe = (event: BeadsEvent): void => { try { options.observe?.(event); } catch { /* an observer never ends a read */ } };
  const runner = createProcessRunner<Refusal>({
    platform, env: options.env ?? process.env, resolver: options.resolver ?? createBeadsResolver(), programs: ['bd'],
    passed: platform === 'windows' ? BEADS_WINDOWS_PASSED : [], switches: BEADS_ENVIRONMENT,
    // The parsers of shared/beads.ts take the text and recognise an error reply themselves.
    reportsError: () => false,
    limits: { ...BEADS_RUNNER_LIMITS, ...options.limits },
    spawn: options.spawn, killGroup: options.killGroup, stopFs: options.stopFs, resolvePath: options.resolvePath, observe,
  });

  const execute = <T>(prepared: Prepared, command: BeadsCommand, folder: BeadsFolderSource, parse: (text: string) => BdReply<T>, signal?: AbortSignal): Promise<CommandOutcome<T, Refusal, BeadsReadReason>> =>
    runner.execute<BeadsCommandFolder, T, BeadsReadReason>({
      prepared, args: BEADS_COMMANDS[command], signal, environment: run => run.environment, acquire: () => folder.acquire(),
      errorText: { text: SCHEMA_MISMATCH_TEXT, reason: 'store-schema-mismatch' },
      parse: text => text, map: async text => parse(text as string),
    });

  // ---- Version --------------------------------------------------------------------------------

  const verdicts = new Map<string, { verdict: Verdict; expires: number }>();
  const flights = new Map<string, Promise<Verdict | NoVerdict>>();

  async function askVersion(prepared: Prepared, blank: MakeBlankFolder): Promise<Verdict | NoVerdict> {
    const made = await blank();
    if (!made.ok) return made.reason === 'conflict' ? { kind: 'conflict' } : made.reason === 'request-timed-out' ? { kind: 'ended' } : { kind: 'refused', reason: made.reason, version: null };
    let outcome: CommandOutcome<Verdict, Refusal, BeadsReadReason>;
    try { outcome = await execute<Verdict>(prepared, 'version', made.folder, text => ({ ok: true, value: judgeBdVersion(text) })); }
    finally { await made.folder.release(); }
    if (runner.closing()) return { kind: 'ended' };
    if (outcome.kind === 'conflict') return outcome;
    if (outcome.kind === 'unsupported') return { kind: 'refused', reason: outcome.reason, version: null };
    const verdict: Verdict = outcome.kind === 'ok' ? outcome.value : { ok: false, reason: 'version-check-failed', version: null };
    const failed = !verdict.ok && verdict.reason === 'version-check-failed';
    if (failed) observe({ kind: 'version-check-failed' });
    const key = prepared.resolved.fingerprint;
    verdicts.delete(key);
    if (verdicts.size >= VERSION_CACHE) verdicts.delete(verdicts.keys().next().value!);
    verdicts.set(key, { verdict, expires: failed ? performance.now() + FAILED_VERSION_MS : Infinity });
    return verdict;
  }

  /**
   * One version check per program file at a time. It is shared, so the end of one request does not stop it for the others. What
   * only the folder of the request that started it could not do says nothing to the others: they check again in their own.
   */
  async function verdictOf(prepared: Prepared, blank: MakeBlankFolder, signal: AbortSignal): Promise<Verdict | NoVerdict> {
    const key = prepared.resolved.fingerprint;
    for (;;) {
      if (signal.aborted || runner.closing()) return { kind: 'ended' };
      const known = verdicts.get(key);
      if (known !== undefined && known.expires > performance.now()) return known.verdict;
      const running = flights.get(key);
      const flight = running ?? askVersion(prepared, blank).finally(() => { flights.delete(key); });
      if (running === undefined) flights.set(key, flight);
      const result = await new Promise<Verdict | NoVerdict>((resolve, reject) => {
        const onAbort = (): void => resolve({ kind: 'ended' });
        signal.addEventListener('abort', onAbort, { once: true });
        void flight.then(resolve, reject).finally(() => signal.removeEventListener('abort', onAbort));
      });
      if (running === undefined || 'ok' in result) return result;
    }
  }

  // ---- The reads ------------------------------------------------------------------------------

  /**
   * One after the other: every bd takes an exclusive lock on the copy, so a second one only waits for the first and longer than
   * needed. The list comes first, because without it the others say nothing.
   */
  async function readAll(bd: CheckedBd, copy: BeadsFolderSource, signal: AbortSignal): Promise<BeadsRead> {
    const reasons: BeadsReason[] = [];
    let reads: BdReads | null = null;
    let end: Exclude<BeadsRead, { kind: 'read' }> | null = null;
    const next = async <T>(command: Exclude<BeadsCommand, 'version'>, parse: (text: string) => BdReply<T>): Promise<T | null> => {
      const outcome = await execute(bd.prepared, command, copy, parse, signal);
      if (outcome.kind === 'ok') return outcome.value;
      if (outcome.kind === 'conflict') end = outcome;
      // The runner itself refuses nothing once a command is prepared, so this is the folder source's reason.
      else if (outcome.kind === 'unsupported') end = { kind: 'refused', reason: outcome.reason as BeadsStoreReason };
      // Only names of the project's own states are missing then: every other state stands.
      else if (command === 'statuses') reasons.push('statuses-unread');
      else reasons.push(signal.aborted ? 'request-timed-out' : outcome.reason);
      return null;
    };
    const issues = await next('list', parseBdList);
    if (issues !== null) {
      const ready = await next('ready', parseBdReady);
      const blocked = ready && await next('blocked', parseBdBlocked);
      const statuses = blocked && await next('statuses', parseBdStatuses);
      reads = { issues, ready, blocked, statuses };
    }
    return end ?? { kind: 'read', reading: { reads, reasons } };
  }

  return {
    async check({ excluded, blank, signal }) {
      const prepared = await runner.prepare(excluded);
      if (signal.aborted || runner.closing()) return { kind: 'ended' };
      if (!prepared.ok) {
        const { reason, version } = prepared.outcome;
        return { kind: 'refused', reason, version: reason === 'version-not-tested' ? version ?? null : null };
      }
      const verdict = await verdictOf(prepared.value, blank, signal);
      if ('kind' in verdict) return verdict;
      if (!verdict.ok) return { kind: 'refused', reason: verdict.reason, version: verdict.version };
      return { kind: 'ok', bd: { version: verdict.version, prepared: prepared.value } };
    },

    read: ({ bd, copy, signal }) => readAll(bd, copy, AbortSignal.any([signal, AbortSignal.timeout(options.requestDeadlineMs ?? BEADS_LIMITS.requestDeadlineMs)])),

    drain: () => runner.drain(),
    shutdown: () => runner.shutdown(),
  };
}
