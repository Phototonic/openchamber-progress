// What OpenChamber itself shows as waiting for the person, for the Needs you list (docs/ui/needs-you.md): sub-agents that
// ask for a permission or an answer, and workflow runs that ask for an approval or an answer. Derived from what the frame
// already holds. An observed wait never changes a task, a plan, a badge, a mark or a stored record.
import { isComplete, type Census } from './census.ts';
import type { WorkflowRun } from './host-reads.ts';
import type { InterfaceLanguage } from './i18n.ts';
import { rosterFor, waitsNow, type Roster, type RosterInput } from './subagents.ts';
import { waitsForUser, type WorkflowRunsPanel } from './workflow-runs.ts';

export interface WaitingAgent {
  sessionId: string;
  title: string;
  /** Set only when the title was generated from the session ID. */
  titleSuffix?: string;
  asks: 'permission' | 'question' | null;
  /** Unfinished tasks the plan records for this sub-agent; those without a loaded title are left out. */
  tasks: string[];
  /** The workflow run it belongs to, by exact session ID. */
  run: WorkflowRun | null;
  openable: boolean;
}
export interface ObservedWaits {
  /** In the order OpenChamber lists the sessions: a parent before its children, older ones first. */
  agents: WaitingAgent[];
  /** Oldest first, as OpenChamber lists them. */
  runs: WorkflowRun[];
  count: number;
  /** A source that was read may lack a wait: a count that includes this one is a lower bound. */
  partial: boolean;
}

/** Whether waiting sub-agents may be missing. A stream the host refused, or a session it does not list, is no source at all. */
export function agentsMayMiss(census: Census, roster: Roster | null) {
  if (census.state === 'none' || (census.state === 'unavailable' && census.reason !== 'not-watched')) return false;
  if (census.state === 'not-seen') return !!census.unsure;
  return roster ? roster.livePartial : !isComplete(census);
}

/** The sub-agents that wait, from the roster the sub-agent section shows and counts. */
export function waitingAgents(census: Census, roster: Roster | null, runOf: (sessionId: string) => WorkflowRun | null = () => null): WaitingAgent[] {
  if (!roster || census.state !== 'ready') return [];
  const at = new Map(census.rows.map((row, i) => [row.id, { i, activity: row.activity }]));
  return [...roster.featured, ...roster.earlier]
    .flatMap(e => e.sessionId && waitsNow(e) ? [{ e, id: e.sessionId, row: at.get(e.sessionId) }] : [])
    .sort((a, b) => (a.row?.i ?? Infinity) - (b.row?.i ?? Infinity))
    .map(({ e, id, row }) => ({
      sessionId: id, title: e.title, titleSuffix: e.titleSuffix, openable: e.openable, run: runOf(id),
      asks: row?.activity === 'waiting-permission' ? 'permission' : row?.activity === 'waiting-question' ? 'question' : null,
      tasks: (e.accepted?.tasks ?? []).flatMap(t => t.title && t.status !== 'done' && t.status !== 'skipped' ? [t.title] : []),
    }));
}

/**
 * Both sources together. `roster` is null without a plan of this installation in scope. A run whose own agents wait is
 * told by those agents: the host does not say whether the run waits for anything else, so it is not counted again.
 */
export function observedWaits(roster: RosterInput | null, workflows: { panel: WorkflowRunsPanel | null; mayMiss: boolean }, language: InterfaceLanguage): ObservedWaits {
  const r = roster && rosterFor(roster, language), { panel } = workflows;
  const agents = roster ? waitingAgents(roster.census, r, panel?.runOf) : [];
  const waiting = new Set(agents.map(a => a.sessionId));
  const runs = (panel?.data.runs ?? []).filter(run => waitsForUser(run.state) && !run.agents.some(a => a.sessionId !== null && waiting.has(a.sessionId)));
  return { agents, runs, count: agents.length + runs.length, partial: workflows.mayMiss || (!!roster && agentsMayMiss(roster.census, r)) };
}
