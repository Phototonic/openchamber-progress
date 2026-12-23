// OpenChamber's own workflow runs of the one session on screen (docs/ui/workflow-runs.md). The state is the last one
// OpenChamber gave, never proof that something works right now. Nothing here changes a task, a count or a plan.
import type { HostClient } from '@openchamber/sdk';
import { openWorkflowRun, watchWorkflowRuns, type Coverage, type OpenResult, type RunsData, type WorkflowRun, type WorkflowRunsWatch } from './host-reads.ts';
import type { LiveSnapshot } from './live.ts';

export type RunState = WorkflowRun['state'];
/** The user has to approve or answer before the run goes on. */
export const waitsForUser = (state: RunState) => state === 'awaiting-approval' || state === 'waiting';
export const isActive = (state: RunState) => state === 'running' || waitsForUser(state);

export interface ArrangedRuns {
  /** Runs that wait for the user, then running ones, then the one that ended last; newest first in each group. */
  shown: WorkflowRun[];
  /** Every other run, newest first. */
  earlier: WorkflowRun[];
}
/** The host lists oldest first. A run that was resumed keeps its place, so "ended last" is read from its end time. */
export function arrangeRuns(runs: readonly WorkflowRun[]): ArrangedRuns {
  const newest = runs.toReversed();
  let last: WorkflowRun | null = null;
  for (const run of newest) if (!isActive(run.state) && (!last || (run.endedAt ?? run.createdAt) > (last.endedAt ?? last.createdAt))) last = run;
  const shown = [...newest.filter(run => waitsForUser(run.state)), ...newest.filter(run => run.state === 'running'), ...last ? [last] : []];
  return { shown, earlier: newest.filter(run => !shown.includes(run)) };
}

/** Where the run is, or was when it ended early. The number is given only when the name stands once in a complete list. */
export function phaseOf(run: Pick<WorkflowRun, 'state' | 'currentPhase' | 'phases'>): { name: string; number: number | null; of: number } | null {
  const name = run.currentPhase;
  if (!name || run.state === 'completed') return null;
  const at = run.phases.indexOf(name), of = run.phases.length;
  // A list at the host's limit may be cut.
  const known = at >= 0 && run.phases.lastIndexOf(name) === at && of > 1 && of < 100;
  return { name, number: known ? at + 1 : null, of };
}

/** The runs of the session being painted. Exists only while there is a run to show. */
export interface WorkflowRunsPanel {
  readonly sessionId: string;
  readonly data: RunsData;
  /** OpenChamber could not read the list again; these are the last runs it gave. */
  readonly outdated: boolean;
  readonly opening: string | null;
  readonly refused: { runId: string; result: OpenResult } | null;
  /** The run an agent session belongs to, by its exact ID. */
  readonly runOf: (sessionId: string) => WorkflowRun | null;
  /** Opens a run in OpenChamber's Workflows panel. `done` hears a refusal, unless the session changed meanwhile. */
  readonly open: (runId: string, done: (result: OpenResult) => void) => void;
}

const listed = (live: LiveSnapshot, id: string) => { for (const { records } of live.sessions.values()) if (records.some(r => r.id === id)) return true; return false; };

/** One frame's workflow runs. `follow` is called with every paint; reads and replies of another session are retired by the watch. */
export class WorkflowRuns {
  private watch: WorkflowRunsWatch;
  private session: string | null = null;
  private stale = false;
  /** One new try for a session the host did not know, each time the host starts to list it. */
  private triedMissing = false;
  private opening: { runId: string; result: OpenResult | null } | null = null;
  private quiet = false;
  /** The last answer was a failure; a new try alone does not make the list current. */
  private outdated = false;
  /** What was last reported to the frame, see `report`. */
  private said = '';
  private host: Pick<HostClient, 'openWorkflowRun'>;
  private changed: () => void;

  constructor(host: Pick<HostClient, 'onWorkflowRuns' | 'listWorkflowRuns' | 'openWorkflowRun'>, changed: () => void) {
    this.host = host;
    this.changed = changed;
    this.watch = watchWorkflowRuns(host, () => {
      const { status } = this.watch.current;
      if (status !== 'loading') this.outdated = status === 'failed';
      this.report();
    });
  }

  /** The host may have dropped this frame's subscriptions: the next paint registers again, for the session it shows. */
  restart() { this.stale = true; }

  /** For a new account, store or binding: the runs read before are gone at once, and the next paint starts anew. */
  reset() {
    this.session = null; this.opening = null; this.stale = this.triedMissing = this.outdated = false;
    this.watch.follow(null);
  }

  /** The frame is visible again: a read that failed is tried again. */
  visible() { if (this.watch.current.status === 'failed') this.watch.restart(); }

  follow(session: string | null, live: LiveSnapshot) {
    const same = session === this.session;
    if (!same) { this.session = session; this.opening = null; this.triedMissing = this.outdated = false; }
    const missing = same && session !== null && this.watch.current.status === 'missing';
    if (missing && !listed(live, session)) this.triedMissing = false;
    const again = missing && !this.triedMissing && listed(live, session);
    if (again) this.triedMissing = true;
    this.quiet = true;
    try {
      if (!same) this.watch.follow(session);
      else if (this.stale || again) { if (this.opening?.result) this.opening = null; this.watch.restart(); }
    } finally { this.quiet = false; }
    // The paint that called this shows the result.
    if (!same || this.stale || again) this.said = this.look();
    this.stale = false;
  }

  private look() {
    const panel = this.panel();
    return panel ? JSON.stringify([panel.data, panel.outdated, panel.opening, panel.refused]) : this.mayMiss ? 'may-miss' : '';
  }
  /** The subscription starts again on every session switch. A repaint for nothing could swallow a click made just then. */
  private report() {
    if (this.quiet) return;
    const look = this.look();
    if (look === this.said) return;
    this.said = look; this.changed();
  }

  /** The list was read, but runs may be missing from it, also when it holds none. False while nothing was read, whatever the reason. */
  get mayMiss() {
    const { data } = this.watch.current;
    return this.session !== null && !!data && (data.coverage !== 'complete' || this.outdated);
  }

  panel(): WorkflowRunsPanel | null {
    const { data } = this.watch.current, sessionId = this.session, opening = this.opening;
    if (sessionId === null || !data?.runs.length) return null;
    return {
      sessionId, data, outdated: this.outdated,
      opening: opening && !opening.result ? opening.runId : null,
      refused: opening?.result ? { runId: opening.runId, result: opening.result } : null,
      runOf: id => data.runs.findLast(run => run.agents.some(agent => agent.sessionId === id)) ?? null,
      open: (runId, done) => {
        if (this.session !== sessionId || (this.opening && !this.opening.result)) return;
        const attempt = this.opening = { runId, result: null as OpenResult | null };
        this.report();
        void openWorkflowRun(this.host, sessionId, runId).then(result => {
          if (this.opening !== attempt) return;
          if (result === 'opened') this.opening = null; else { attempt.result = result; done(result); }
          this.report();
        });
      },
    };
  }

  dispose() { this.session = null; this.opening = null; this.watch.dispose(); }
}

/** Why the list may not be all of the session's runs. */
export const missingRuns = (data: { runs: readonly unknown[]; runsTotal: number; coverage: Coverage }) =>
  data.coverage === 'partial' ? { kind: 'counted' as const, shown: data.runs.length, total: data.runsTotal } : data.coverage === 'unproven' ? { kind: 'unknown' as const } : null;
