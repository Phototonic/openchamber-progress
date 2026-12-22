// The command runner: the one module that refers to a process-starting interface.
//
// It starts only what a resolver returned (the exact program plus its leading arguments) followed by the caller's
// arguments, never through a shell, with closed input, an explicit environment and a folder supplied by the caller as
// the working directory (never a worktree or a store). Every command has a hard deadline, its output is capped, and a
// command that is stopped is stopped together with what it started. What comes back is untrusted: it must be one JSON
// document, and its meaning is the caller's to check. Error output is discarded; a caller may ask whether it held one
// fixed text, and gets that yes or no and nothing of the output. The caller also owns the arguments, the version rules and the
// folder a command starts in; this module knows no tool's commands or replies.
//
// Rules in order of importance:
//   * Start only the resolved program and its leading arguments; refuse a `.cmd` or `.bat` program even if given.
//   * Start only a program named in `STARTABLE_PROGRAMS`, and only through `prepare`, which checks it.
//   * The child's environment equals an allowlist built here; nothing else is inherited.
//   * Stop on Linux and macOS by signalling the child's own process group; on Windows with the system's own
//     `taskkill`, by full path, only for the integer id of a child that has not reported its exit, never after exit
//     and never from the search path. If it is unusable the command process alone is ended and nothing claims more.
//   * A run folder is released only after the command's exit is reported, and a slot is freed only then too (a
//     backstop frees the slot, never the folder, for a process that cannot be ended).
//   * The request ends on its own timer: a stopped command settles at once and is cleaned up in the background.
import { spawn as nodeSpawn } from 'node:child_process';
import { realpath as realpathCallback } from 'node:fs';
import path from 'node:path';
import { localForm, type ResolvedProgram, type ToolResolver } from './command-resolve.ts';
import { isSupportedDirectory, nodeDialect } from './openspec-root.ts';

/**
 * Every program name this service may start. `taskkill` is not here: it is started by full path, only to stop a command. A new
 * name also needs the manifest's `permissions.exec` before anything uses it (`bd` is declared when Beads is switched on); a static
 * check holds this list to its exact text.
 */
export const STARTABLE_PROGRAMS = ['openspec', 'node', 'bd'] as const;
export type StartableProgram = typeof STARTABLE_PROGRAMS[number];

export type Flavor = 'posix' | 'win32';
export const pathOf = (flavor: Flavor) => (flavor === 'win32' ? path.win32 : path.posix);
/** The form two spellings are compared in: on Windows one separator and no case. Only for comparing; the text is never altered. */
export const comparable = (flavor: Flavor, value: string): string => (flavor === 'win32' ? value.replaceAll('/', '\\').toLowerCase() : value);

export const DEFAULT_WINDOWS_EXTENSIONS = ['.com', '.exe', '.bat', '.cmd'] as const;

export interface RunnerLimits {
  /** Per command, unless the command names its own. */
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
export const STOP_LIMITS = { graceMs: 1000, taskkillDeadlineMs: 3000, slotBackstopMs: 10_000, quickFailMs: 2000, retryDelayMs: 100 } as const;
/** How much of the error output is searched for a caller's text. The rest is read and dropped, so the command never waits for a reader. */
export const ERROR_TEXT_BYTES = 64 * 1024;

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
  /** Present only when the command's error output is searched. */
  readonly stderr?: ChildLike['stdout'];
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
  stdio: ['ignore', 'pipe', 'ignore' | 'pipe'] | 'ignore';
}
/** The only place a process is started. Tests supply their own. */
export type SpawnFunction = (program: string, args: readonly string[], options: SpawnOptions) => ChildLike;
const systemSpawn: SpawnFunction = (program, args, options) => nodeSpawn(program, [...args], options) as unknown as ChildLike;

/** What the `taskkill` guards ask of the file system: the entry itself, never through a link. */
export interface StopFileSystem {
  lstat(file: string): Promise<{ kind: 'file' | 'directory' | 'link' | 'other'; reparse: boolean } | null>;
}

export type ProcessEvent =
  | { kind: 'stop'; how: 'group' | 'tree' | 'process'; cause: 'deadline' | 'output' | 'request' }
  | { kind: 'release'; removed: boolean; diagnostic: string | null }
  /** A command that could not be ended before the slot backstop; its folder stays until the exit is reported. */
  | { kind: 'stuck' }
  /** Why a command ended in `command-failed`: for logs and tests only, never part of a reply. Carries no output text. */
  | { kind: 'failed'; detail: 'exit' | 'error' | 'start' | 'error-reply'; exitCode: number | null; elapsedMs: number; stdoutBytes: number }
  /** The one second start of a read-only command that failed fast with no usable reply. */
  | { kind: 'retry' };

/** The folder a command starts in, for the length of one command. */
export interface CommandFolder {
  readonly directory: string;
  /** Whether what is being read is still what it was when the folder was made. False discards the reply as a conflict. */
  unchanged(): Promise<boolean>;
  /** Called once, only after the command's exit was reported (or when nothing was started). */
  release(commandExited: boolean): Promise<{ removed: boolean; diagnostic: string | null }>;
}
/** The failures of the run itself; a caller's mapping may add its own. */
export type ProcessFailure = 'request-timed-out' | 'command-timed-out' | 'command-failed' | 'output-too-large' | 'reply-unusable';
/** `Refusal`: why a command cannot be used. `Reason`: failures the caller's mapping adds. */
export type CommandOutcome<Value, Refusal extends string, Reason extends string = never> =
  | { kind: 'ok'; value: Value }
  | { kind: 'unsupported'; reason: Refusal | 'form-not-supported'; version?: string }
  | { kind: 'failed'; reason: ProcessFailure | Reason }
  | { kind: 'conflict' };

/** What `prepare` checked. Only the runner that made it accepts it. */
export interface Prepared { readonly program: string; readonly leading: readonly string[]; readonly env: Readonly<Record<string, string>>; readonly resolved: ResolvedProgram }

export interface CommandSpec<Folder extends CommandFolder, Value, Refusal extends string, Reason extends string = never> {
  prepared: Prepared;
  args: readonly string[];
  signal?: AbortSignal;
  /** This command's own bounds, in place of the runner's. */
  limits?: Partial<Pick<RunnerLimits, 'deadlineMs' | 'outputBytes'>>;
  /** Makes the folder the command starts in. A refusal starts nothing. */
  acquire(): Promise<{ ok: true; run: Folder } | { ok: false; reason: Refusal }>;
  /** Values that depend on the folder, such as a private home. Added to the prepared environment, over it. */
  environment?(run: Folder): Readonly<Record<string, string>>;
  /**
   * Names one failure by a fixed ASCII text on the error output: a command that exits with an error after saying it ends with
   * `reason` and is not started again. Without this the error output is not even connected.
   */
  errorText?: { text: string; reason: Reason };
  /** Reads the output, a whole and valid UTF-8 text; `JSON.parse` when omitted. A throw makes the reply unusable. */
  parse?(text: string): unknown;
  /** Maps the parsed reply while the folder still exists. A throw makes the reply unusable. */
  map(reply: unknown, run: Folder): Promise<{ ok: true; value: Value } | { ok: false; reason: ProcessFailure | Reason }>;
}

export interface ProcessRunnerOptions<Refusal extends string> {
  platform: 'posix' | 'windows';
  /** The service's own environment: the source of the allowlisted variables and of the search path. */
  env: NodeJS.ProcessEnv;
  resolver: ToolResolver<Refusal>;
  /** The programs this runner's tool may start. */
  programs: readonly StartableProgram[];
  /** Variables copied from the service's environment when set, and values that are always set. The child gets these and the search path, nothing else. */
  passed: readonly string[];
  switches: Readonly<Record<string, string>>;
  /** Whether a JSON reply reports an error although the command exited with 0. */
  reportsError: (reply: unknown) => boolean;
  limits: RunnerLimits;
  spawn?: SpawnFunction;
  /** Signals the process group of a child (POSIX). */
  killGroup?: (pid: number, signal: NodeJS.Signals) => void;
  stopFs?: StopFileSystem;
  /** Resolves a folder of the search path; the system's own when omitted. */
  resolvePath?: (file: string) => Promise<string>;
  observe?: (event: ProcessEvent) => void;
}

export interface ProcessRunner<Refusal extends string> {
  /** Resolve the program and build its environment. Search-path entries, and the program itself, inside an excluded folder are not used. */
  prepare(excluded: readonly string[]): Promise<{ ok: true; value: Prepared } | { ok: false; outcome: Extract<CommandOutcome<never, Refusal>, { kind: 'unsupported' }> }>;
  execute<Folder extends CommandFolder, Value, Reason extends string = never>(spec: CommandSpec<Folder, Value, Refusal, Reason>): Promise<CommandOutcome<Value, Refusal, Reason>>;
  /** Whether `shutdown` was called. */
  closing(): boolean;
  /** Resolves when every background clean-up (stopping, waiting for exit, run-folder removal) has finished. */
  drain(): Promise<void>;
  /**
   * For the end of the service: starts nothing more, stops every command still running (the process group on POSIX, `taskkill` on
   * Windows, by the rules of any other stop), and resolves once their run folders are removed. A command that cannot be ended keeps
   * its folder and this does not wait for it, so the caller bounds the wait.
   */
  shutdown(): Promise<void>;
}

/** The system's own path resolution. */
export const systemResolvePath = (file: string): Promise<string> => new Promise<string>((resolve, reject) => realpathCallback.native(file, (error, resolved) => (error ? reject(error) : resolve(resolved))));

// ---------------------------------------------------------------------------------------------
// Environment
// ---------------------------------------------------------------------------------------------

export const lookup = (env: NodeJS.ProcessEnv, flavor: Flavor, name: string): string | undefined => {
  if (flavor === 'posix') return env[name];
  const key = Object.keys(env).find(candidate => candidate.toLowerCase() === name.toLowerCase());
  return key === undefined ? undefined : env[key];
};
export const plainText = (value: string | undefined): value is string => typeof value === 'string' && value.length > 0 && value.length <= 32_768 && !value.includes('\0');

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
function buildEnvironment(flavor: Flavor, source: NodeJS.ProcessEnv, searchPath: readonly string[], passed: readonly string[], switches: Readonly<Record<string, string>>): Record<string, string> {
  const env: Record<string, string> = {};
  for (const name of passed) {
    const value = lookup(source, flavor, name);
    if (plainText(value)) env[name] = value;
  }
  env[flavor === 'win32' ? 'Path' : 'PATH'] = searchPath.join(flavor === 'win32' ? ';' : ':');
  return { ...env, ...switches };
}

// ---------------------------------------------------------------------------------------------
// The runner
// ---------------------------------------------------------------------------------------------

type Verdict = { kind: 'closed'; code: number | null } | { kind: 'stop'; cause: 'deadline' | 'output' | 'request' } | { kind: 'error' };

/** Set by an attempt that ended in a failure that may be tried again. */
interface Attempt { retryable: boolean }

interface Live {
  child: ChildLike;
  exited: boolean;
  stdoutEnded: boolean;
  /** True from the start when the error output is not connected. */
  stderrEnded: boolean;
  exitWaiters: (() => void)[];
  stopping: boolean;
}

/**
 * Whether a stream of bytes holds `text`. It keeps no more than what could be the start of the text at the end of a chunk, and
 * nothing once the answer is known.
 */
function textSearch(text: string, limit: number): { add(chunk: Uint8Array): void; found(): boolean } {
  let found = false, tail = '', left = limit;
  return {
    add(chunk) {
      if (found || left <= 0) return;
      const seen = tail + Buffer.from(chunk.subarray(0, left)).toString('latin1');
      left -= chunk.length;
      found = seen.includes(text);
      tail = found || left <= 0 || text.length < 2 ? '' : seen.slice(1 - text.length);
    },
    found: () => found,
  };
}

/** Whether the collected stdout is a JSON document: a command that printed one has answered, whatever its exit code. */
function parsesAsJson(chunks: readonly Uint8Array[]): boolean {
  try { JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks))); return true; } catch { return false; }
}

export function createProcessRunner<Refusal extends string>(options: ProcessRunnerOptions<Refusal>): ProcessRunner<Refusal> {
  const { platform, env, resolver, limits } = options;
  const flavor: Flavor = platform === 'windows' ? 'win32' : 'posix';
  const P = pathOf(flavor);
  const spawn = options.spawn ?? systemSpawn;
  const killGroup = options.killGroup ?? ((pid: number, signal: NodeJS.Signals) => { process.kill(-pid, signal); });
  // An observer that throws can never take a slot or a folder with it.
  const observe = (event: ProcessEvent): void => { try { options.observe?.(event); } catch { /* ignored */ } };
  const stopFs: StopFileSystem = options.stopFs ?? nodeDialect();
  const resolvePath = options.resolvePath ?? systemResolvePath;
  const programs: readonly string[] = STARTABLE_PROGRAMS.filter(name => options.programs.includes(name));
  const issued = new WeakSet<Prepared>();
  const background = new Set<Promise<void>>();
  /** Commands that were started and whose clean-up is not finished (a leader that exited may leave a member of its group holding the output), the reads in progress, and whether the service is ending. */
  const running = new Set<Live>();
  const inflight = new Set<Promise<unknown>>();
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

  async function prepare(excluded: readonly string[]): ReturnType<ProcessRunner<Refusal>['prepare']> {
    const searchPath = lookup(env, flavor, 'PATH') ?? '';
    const pathext = lookup(env, flavor, 'PATHEXT');
    const extensions = flavor === 'win32' ? (plainText(pathext) ? pathext.split(';').filter(Boolean) : [...DEFAULT_WINDOWS_EXTENSIONS]) : [];
    const resolved = await resolver.resolve({ platform, searchPath, extensions, excludedRoots: excluded });
    if (!resolved.ok) {
      const { reason, version } = resolved;
      return { ok: false, outcome: { kind: 'unsupported', reason, ...(version === undefined ? {} : { version }) } };
    }
    // Whatever the resolver found, a launcher is never started and the program must be a full path.
    const refusedForm = { kind: 'unsupported', reason: 'form-not-supported' } as const;
    if (!P.isAbsolute(resolved.program) || (flavor === 'win32' && !/\.exe$/i.test(resolved.program))) return { ok: false, outcome: refusedForm };
    const base = P.basename(resolved.program);
    const stem = flavor === 'win32' ? base.replace(/\.exe$/i, '').toLowerCase() : base;
    const nodeAlias = programs.includes('node') && flavor === 'posix' && stem === 'nodejs' && resolved.form === 'node-script' && resolved.leadingArguments.length === 1;
    if (!programs.includes(stem) && !nodeAlias) return { ok: false, outcome: refusedForm };
    if (resolved.leadingArguments.length > 1 || resolved.leadingArguments.some(arg => !P.isAbsolute(arg) || !/\.(?:js|mjs|cjs)$/i.test(arg))) return { ok: false, outcome: refusedForm };
    const filtered = await filterSearchPath(flavor, searchPath, excluded, resolvePath);
    const value: Prepared = Object.freeze({
      program: resolved.program, leading: Object.freeze([...resolved.leadingArguments]),
      env: Object.freeze(buildEnvironment(flavor, env, filtered, options.passed, options.switches)), resolved,
    });
    issued.add(value);
    return { ok: true, value };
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
    const membersMayLive = !live.exited || !live.stdoutEnded || !live.stderrEnded;
    for (const stream of [child.stdout, child.stderr]) try { stream?.destroy(); } catch { /* already closed */ }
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

  /** While the service is ending nothing new starts; a read in progress is tracked so that the end can wait for it. */
  async function execute<Folder extends CommandFolder, Value, Reason extends string>(spec: CommandSpec<Folder, Value, Refusal, Reason>): Promise<CommandOutcome<Value, Refusal, Reason>> {
    if (!issued.has(spec.prepared)) throw new TypeError('a command must be prepared by this runner');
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
   * Every command this runner starts only reads, so one that
   * exits with an error soon after it started and said no JSON is started once more as a fresh process: an early failure that
   * leaves no reply cannot have changed anything and is not an answer. A stop (deadline, output limit, request), a start failure,
   * and any reply that parsed (an error reply included) are final. The second attempt is never retried. It runs inside the
   * request's own timer (an ended request starts nothing), under the same per-command deadline and output limit, and the first
   * attempt's output is already gone, so the reply budget is untouched.
   */
  async function attempts<Folder extends CommandFolder, Value, Reason extends string>(spec: CommandSpec<Folder, Value, Refusal, Reason>): Promise<CommandOutcome<Value, Refusal, Reason>> {
    const first: Attempt = { retryable: false };
    const outcome = await start(spec, first);
    if (!first.retryable || closing || spec.signal?.aborted) return outcome;
    await pause(limits.retryDelayMs, spec.signal);
    if (closing || spec.signal?.aborted) return outcome;
    observe({ kind: 'retry' });
    return start(spec, { retryable: false });
  }

  async function start<Folder extends CommandFolder, Value, Reason extends string>(spec: CommandSpec<Folder, Value, Refusal, Reason>, attempt: Attempt): Promise<CommandOutcome<Value, Refusal, Reason>> {
    type Outcome = CommandOutcome<Value, Refusal, Reason>;
    const deadlineMs = spec.limits?.deadlineMs ?? limits.deadlineMs;
    const outputBytes = spec.limits?.outputBytes ?? limits.outputBytes;
    if (spec.signal?.aborted) return { kind: 'failed', reason: 'request-timed-out' };
    const free = await acquireSlot(spec.signal);
    if (free === null) return { kind: 'failed', reason: 'request-timed-out' };
    let slotFreed = false;
    const freeOnce = (): void => { if (!slotFreed) { slotFreed = true; free(); } };

    let run: Folder;
    try {
      const acquired = await spec.acquire();
      if (!acquired.ok) {
        freeOnce();
        return { kind: 'unsupported', reason: acquired.reason };
      }
      run = acquired.run;
    } catch {
      freeOnce();
      observe({ kind: 'failed', detail: 'start', exitCode: null, elapsedMs: 0, stdoutBytes: 0 });
      return { kind: 'failed', reason: 'command-failed' };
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
        cwd: run.directory, env: { ...spec.prepared.env, ...spec.environment?.(run) }, shell: false, detached: flavor === 'posix', windowsHide: true, stdio: ['ignore', 'pipe', spec.errorText === undefined ? 'ignore' : 'pipe'],
      });
    } catch {
      // Nothing was started, so nothing can still be using the folder.
      observe({ kind: 'failed', detail: 'start', exitCode: null, elapsedMs: Date.now() - startedAt, stdoutBytes: 0 });
      return finishWith({ kind: 'failed', reason: 'command-failed' });
    }
    const live: Live = { child, exited: false, stdoutEnded: false, stderrEnded: !child.stderr, exitWaiters: [], stopping: false };
    running.add(live);
    tracked = live;
    const markExited = (): void => { live.exited = true; for (const waiter of live.exitWaiters.splice(0)) waiter(); };
    const chunks: Uint8Array[] = [];
    let bytes = 0;
    const search = spec.errorText === undefined ? null : textSearch(spec.errorText.text, ERROR_TEXT_BYTES);

    const verdict = await new Promise<Verdict>(resolve => {
      let done = false;
      let exitCode: number | null = null;
      const finish = (value: Verdict): void => {
        if (done) return;
        done = true; clearTimeout(timer); spec.signal?.removeEventListener('abort', onAbort); resolve(value);
      };
      const onAbort = (): void => finish({ kind: 'stop', cause: 'request' });
      const timer = setTimeout(() => finish({ kind: 'stop', cause: 'deadline' }), deadlineMs);
      spec.signal?.addEventListener('abort', onAbort, { once: true });
      if (spec.signal?.aborted) finish({ kind: 'stop', cause: 'request' });
      child.stdout?.on('data', chunk => {
        if (done) return;
        bytes += chunk.length;
        if (bytes > outputBytes) { chunks.length = 0; finish({ kind: 'stop', cause: 'output' }); return; }
        chunks.push(chunk);
      });
      child.stdout?.on('end', () => { live.stdoutEnded = true; });
      child.stdout?.on('error', () => undefined);
      if (search !== null) {
        child.stderr?.on('data', chunk => { if (!done) search.add(chunk); });
        child.stderr?.on('end', () => { live.stderrEnded = true; });
        child.stderr?.on('error', () => undefined);
      }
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
      if (spec.errorText !== undefined && verdict.kind === 'closed' && verdict.code !== null && search?.found()) return { kind: 'failed', reason: spec.errorText.reason };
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
        try { reply = (spec.parse ?? JSON.parse)(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks))); } catch { return finishWith({ kind: 'failed', reason: 'reply-unusable' }); }
        if (options.reportsError(reply)) {
          observe({ kind: 'failed', detail: 'error-reply', exitCode: 0, elapsedMs: Date.now() - startedAt, stdoutBytes: bytes });
          return finishWith({ kind: 'failed', reason: 'command-failed' });
        }
        const mapped = await spec.map(reply, run);
        outcome = mapped.ok ? { kind: 'ok', value: mapped.value } : { kind: 'failed', reason: mapped.reason };
      }
    } catch {
      outcome = { kind: 'failed', reason: 'reply-unusable' };
    }
    return finishWith(outcome);
  }

  return {
    prepare,
    execute,
    closing: () => closing,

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
