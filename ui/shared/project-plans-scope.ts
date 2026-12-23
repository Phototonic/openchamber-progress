// The folder that project plans are read for: which folders the host lists, the one the reader is in, and when what was read of
// it can no longer be shown to be right. Shared by the readers of all planning tools; it reads nothing itself.
import type { LiveSnapshot } from './live.ts';
import { ReadingGate, type ReadingContext, type RetireReason } from './openspec.ts';
import { directoryKey } from './path.ts';
import type { PlanReadFailure } from './source.ts';

/** `rail`: a temporary panel. `board`: the plan list's column with a plan beside it. `board-narrow`: the detail column alone. */
export type Placement = 'rail' | 'board' | 'board-narrow';

/** A directory the host lists (a project root or a ready worktree), with the host's name for it. */
export interface WorkspaceEntry {
  directory: string; name: string; kind: 'project' | 'worktree';
  /** The key of the project root whose worktree this is. */
  project?: string;
}
/** Why nothing is read for a folder. `waiting`: the host still lists its folders, so nothing is known about this one yet. */
export type ScopeProblem = 'waiting' | 'not-known' | 'removed' | null;

/** The listed folder that is `directory`, compared as the frame compares folders. Nothing else is ever read: no containing folder, no recorded plan path. */
export function listedFolder(workspace: readonly WorkspaceEntry[], directory: string): WorkspaceEntry | undefined {
  const key = directoryKey(directory);
  return workspace.find(entry => directoryKey(entry.directory) === key);
}

/**
 * The directories the host lists right now: its project roots and its ready worktrees, each once, with the host's name.
 * Only a directory in this list can be read, and only the host's own spelling of it travels in a request.
 */
export function workspaceEntries(snapshot: Pick<LiveSnapshot, 'projects' | 'worktrees'>): WorkspaceEntry[] {
  const found = new Map<string, WorkspaceEntry>();
  for (const p of snapshot.projects) found.set(directoryKey(p.directory), { directory: p.directory, name: p.name, kind: 'project' });
  for (const p of snapshot.projects) {
    const trees = snapshot.worktrees.get(p.id);
    if (trees?.state !== 'ready') continue;
    for (const w of trees.records) if (w.status === 'ready' && !found.has(directoryKey(w.directory))) found.set(directoryKey(w.directory), { directory: w.directory, name: w.name, kind: 'worktree', project: directoryKey(p.directory) });
  }
  return [...found.values()];
}

/**
 * The list when the host has settled it, else null: a failed project list, or any list still loading, says nothing about what
 * is gone. A failed worktree list says nothing about that one project's worktrees: the ones the host listed before, in `held`,
 * stand, and the other projects are not held up by it.
 */
export function settledWorkspaceEntries(snapshot: Pick<LiveSnapshot, 'projectsState' | 'projects' | 'worktrees'>, held: readonly WorkspaceEntry[]): WorkspaceEntry[] | null {
  if (snapshot.projectsState === 'loading' || snapshot.projectsState === 'error') return null;
  for (const trees of snapshot.worktrees.values()) if (trees.state === 'loading') return null;
  const listed = workspaceEntries(snapshot), known = new Set(listed.map(entry => directoryKey(entry.directory)));
  const failed = new Set(snapshot.projects.filter(p => snapshot.worktrees.get(p.id)?.state === 'error').map(p => directoryKey(p.directory)));
  return [...listed, ...held.filter(entry => entry.project !== undefined && failed.has(entry.project) && !known.has(directoryKey(entry.directory)))];
}

/** What was last read of one thing, kept while it is read again and after a read that failed. */
export interface Held<T> { reply: T | null; at: number; busy: boolean; failed: PlanReadFailure | null }
export const unread = <T>(): Held<T> => ({ reply: null, at: 0, busy: true, failed: null });
export const settled = <T>(held: Held<T>, result: { ok: true; reply: T } | { ok: false; reason: PlanReadFailure }, at: number): Held<T> =>
  result.ok ? { reply: result.reply, at, busy: false, failed: null } : { ...held, busy: false, failed: result.reason };

/** The frame's account, the rail's session and folder, and the host's settled workspace list (null while it loads). */
export interface FrameContext { account: string | null; session: string | null; directory: string | null; workspace: readonly WorkspaceEntry[] | null }

/**
 * One folder and the replies on their way for it. On the rail the folder is the session's and moves with it; on the board it is
 * the reader's choice. The owner offers the frame's context on every paint and before it accepts a reply (`observe`).
 */
export class ReadingScope {
  readonly gate = new ReadingGate();
  /** Why readings were retired, oldest first. Held in memory for tests and never stored. */
  readonly retired: RetireReason[] = [];
  directory: string | null = null;
  problem: ScopeProblem = null;
  private readonly surface: 'panel' | 'page';
  private readonly context: () => FrameContext;
  /** The host's name of the folder last resolved, kept for the line that says it is gone. */
  private name = '';
  private frameDirectory: string | null = null;
  private lastWorkspace: readonly WorkspaceEntry[] = [];

  constructor(surface: 'panel' | 'page', context: () => FrameContext) { this.surface = surface; this.context = context; }

  /** The host's list as it last settled: while it loads, no folder is known to be gone. */
  workspace(): readonly WorkspaceEntry[] { return this.lastWorkspace = this.context().workspace ?? this.lastWorkspace; }
  entry(): WorkspaceEntry | undefined { return this.directory === null ? undefined : listedFolder(this.workspace(), this.directory); }
  get label(): string { return this.entry()?.name ?? this.name; }
  /** Not known to be a project's own folder: a linked worktree, also one the host no longer lists. */
  get worktree(): boolean { return this.entry()?.kind !== 'project'; }
  /** The folder the board starts on: the one the host lists that is this directory, else the first it lists. */
  startOn(directory: string | null): string | null {
    const workspace = this.workspace();
    return (directory !== null ? listedFolder(workspace, directory) : undefined)?.directory ?? workspace[0]?.directory ?? null;
  }

  private now(): ReadingContext {
    const { account, session } = this.context();
    return { account, session, directory: this.directory, store: null, workspace: this.workspace().map(entry => entry.directory) };
  }
  /** Only a folder the host lists is read, in the host's own spelling. */
  settle(): void {
    const entry = this.entry();
    this.problem = entry ? null : this.context().workspace ? 'not-known' : 'waiting';
    if (entry) { this.directory = entry.directory; this.name = entry.name; }
    // Held under that spelling, so the next observation is not mistaken for a move.
    this.gate.observe(this.now());
  }
  begin(directory: string | null): void { this.gate.retire(); this.frameDirectory = this.context().directory; this.directory = directory; this.settle(); }
  end(): void { this.gate.retire(); this.directory = null; this.problem = null; }

  /**
   * Why what was read no longer stands, or null. Another account or session ends the reading: the owner closes it. Otherwise the
   * folder is resolved again and is to be read when `problem` is null; one the host stopped listing stays gone, even if it is
   * listed again, until the reader chooses again.
   */
  observe(): RetireReason | null {
    const waited = this.problem === 'waiting' && this.context().workspace !== null;
    const reason = this.gate.observe(this.now()) ?? (waited ? 'workspace' : null);
    if (reason === 'account' || reason === 'session') { this.retired.push(reason); return reason; }
    const { directory } = this.context();
    const moved = this.surface === 'panel' && directory !== this.frameDirectory;
    if (!moved && !reason) return null;
    const why = moved ? 'worktree' : reason!;
    this.retired.push(why);
    this.gate.retire();
    if (moved) { this.frameDirectory = this.directory = directory; this.settle(); }
    else if (why === 'worktree-removed') this.problem = 'removed';
    else if (this.problem !== 'removed') this.settle();
    return why;
  }
}
