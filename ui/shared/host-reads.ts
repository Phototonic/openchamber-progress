// OpenChamber's own project knowledge (plans and to-dos) and workflow runs, read for one project or session at a time.
// Read-only. The host checks both permissions on every call. A project ID encodes the project's folder path, so nothing
// here returns or reports one, and callers must keep it out of handoffs, exports, logs and stored state.
import type { HostClient } from '@openchamber/sdk';

type KnowledgeSnapshot = Awaited<ReturnType<HostClient['listKnowledge']>>;
type RunsSnapshot = Awaited<ReturnType<HostClient['listWorkflowRuns']>>;
export type KnowledgePlan = KnowledgeSnapshot['plans'][number];
export type KnowledgeTodo = KnowledgeSnapshot['todos'][number];
export type WorkflowRun = Omit<RunsSnapshot['runs'][number], 'sessionId'>;
export type WorkflowAgent = WorkflowRun['agents'][number];

/** The host's page sizes and field limits, and our own for the fields it does not limit. Longer values are cut. */
export const HOST_READ_LIMITS = { knowledgePage: 200, runsPage: 100, agents: 100, phases: 100, id: 1024, title: 300, text: 2000, name: 64, description: 500, phase: 120, planBody: 800_000 } as const;
/** Pages one full read asks for. Every knowledge page makes the host read the whole project again. */
export const HOST_READ_PAGES = 5;

/**
 * - `complete`: the host vouches that this is everything. Only then does an empty list mean "none".
 * - `partial`: entries are known to be missing.
 * - `unproven`: every counted entry is here, but something may be missing that nobody can count: an unreadable shared
 *   plans folder, shortened run details, or a list read over several pages.
 */
export type Coverage = 'complete' | 'partial' | 'unproven';
export interface KnowledgeData { plans: KnowledgePlan[]; todos: KnowledgeTodo[]; plansTotal: number; todosTotal: number; coverage: Coverage }
/** Runs in creation order, oldest first. */
export interface RunsData { runs: WorkflowRun[]; runsTotal: number; coverage: Coverage }

/** Why a call gave nothing. `missing`: the project, session, plan or run is not known to the host (any more). */
export type HostReadProblem = 'not-approved' | 'unsupported' | 'missing' | 'failed';
/**
 * `ready` always has data. `loading` and `failed` may keep the last data for the same project or session, which is then
 * not current. `off`: nothing is followed. `unavailable`: workflows are switched off in the host. The others have none.
 */
export interface HostReading<D> { readonly status: 'off' | 'loading' | 'ready' | 'unavailable' | HostReadProblem; readonly data: D | null }

const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object';
const count = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
const time = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;
const ident = (v: unknown): v is string => typeof v === 'string' && !!v.trim() && v.length <= HOST_READ_LIMITS.id;
const cut = (v: string, max: number) => v.length > max ? `${v.slice(0, max - 1)}…` : v;
const RUN_STATES: readonly unknown[] = ['awaiting-approval', 'running', 'waiting', 'completed', 'failed', 'stopped', 'declined'] satisfies WorkflowRun['state'][];
const AGENT_STATES: readonly unknown[] = ['queued', 'running', 'completed', 'failed', 'stopped'] satisfies WorkflowAgent['state'][];

/** At most `max` well-formed entries. A malformed one is left out, and the totals then show it as missing. */
const rows = <T>(value: unknown, max: number, read: (v: Record<string, unknown>) => T | null): T[] =>
  Array.isArray(value) ? value.slice(0, max).flatMap((v: unknown) => { const row = record(v) ? read(v) : null; return row === null ? [] : [row]; }) : [];

function plan(v: Record<string, unknown>): KnowledgePlan | null {
  if (!ident(v.id) || typeof v.title !== 'string' || (v.source !== 'personal' && v.source !== 'shared')) return null;
  const p = record(v.progress) ? v.progress : null;
  return {
    id: v.id, title: cut(v.title, HOST_READ_LIMITS.title), source: v.source, createdAt: time(v.createdAt) ? v.createdAt : 0,
    progress: p && count(p.done) && count(p.total) && p.done <= p.total ? { done: p.done, total: p.total } : null,
    sessionId: ident(v.sessionId) ? v.sessionId : null,
  };
}
function todo(v: Record<string, unknown>): KnowledgeTodo | null {
  if (!ident(v.id) || typeof v.text !== 'string' || typeof v.completed !== 'boolean') return null;
  return {
    id: v.id, text: cut(v.text, HOST_READ_LIMITS.text), completed: v.completed, createdAt: time(v.createdAt) ? v.createdAt : 0,
    planId: ident(v.planId) ? v.planId : null, dependsOn: Array.isArray(v.dependsOn) ? v.dependsOn.slice(0, HOST_READ_LIMITS.knowledgePage).filter(ident) : [],
  };
}
const phase = (v: unknown) => typeof v === 'string' ? cut(v, HOST_READ_LIMITS.phase) : null;
function agent(v: Record<string, unknown>): WorkflowAgent | null {
  if (!count(v.index) || !AGENT_STATES.includes(v.state)) return null;
  return {
    index: v.index, phase: phase(v.phase), state: v.state as WorkflowAgent['state'], sessionId: ident(v.sessionId) ? v.sessionId : null,
    startedAt: time(v.startedAt) ? v.startedAt : null, endedAt: time(v.endedAt) ? v.endedAt : null,
  };
}
function run(v: Record<string, unknown>): WorkflowRun | null {
  if (!ident(v.id) || typeof v.name !== 'string' || !RUN_STATES.includes(v.state)) return null;
  const agents = rows(v.agents, HOST_READ_LIMITS.agents, agent);
  return {
    id: v.id, name: cut(v.name, HOST_READ_LIMITS.name), description: typeof v.description === 'string' ? cut(v.description, HOST_READ_LIMITS.description) : '',
    state: v.state as WorkflowRun['state'], attempt: count(v.attempt) ? v.attempt : 0, createdAt: time(v.createdAt) ? v.createdAt : 0,
    startedAt: time(v.startedAt) ? v.startedAt : null, endedAt: time(v.endedAt) ? v.endedAt : null, currentPhase: phase(v.currentPhase),
    phases: Array.isArray(v.phases) ? v.phases.slice(0, HOST_READ_LIMITS.phases).flatMap((p: unknown) => phase(p) ?? []) : [],
    agents, agentsTotal: count(v.agentsTotal) ? Math.max(v.agentsTotal, agents.length) : agents.length,
  };
}

/** Counted against the host's totals, so that a dropped entry can never look complete. */
const covered = (missing: boolean, vouched: boolean): Coverage => missing ? 'partial' : vouched ? 'complete' : 'unproven';
function knowledgeData(s: KnowledgeSnapshot): KnowledgeData {
  const plans = rows(s.plans, HOST_READ_LIMITS.knowledgePage, plan), todos = rows(s.todos, HOST_READ_LIMITS.knowledgePage, todo);
  return { plans, todos, plansTotal: s.plansTotal, todosTotal: s.todosTotal, coverage: covered(plans.length < s.plansTotal || todos.length < s.todosTotal, s.complete) };
}
function runsData(s: RunsSnapshot): RunsData {
  const runs = rows(s.runs, HOST_READ_LIMITS.runsPage, run);
  return { runs, runsTotal: s.runsTotal, coverage: covered(runs.length < s.runsTotal, s.complete && runs.every(r => r.agents.length === r.agentsTotal)) };
}

const codeOf = (error: unknown) => record(error) ? error.code : undefined;
/** A host failure in the terms a view can act on. Never carries the host's message, which may name a project. */
export function hostReadProblem(error: unknown): HostReadProblem {
  switch (codeOf(error)) {
    case 'NOT_GRANTED': return 'not-approved';
    case 'UNSUPPORTED': return 'unsupported';
    case 'NOT_FOUND': return 'missing';
    default: return 'failed';
  }
}
/** Only this proves that a project has no plans or to-dos, or a session no runs. */
export const provenEmpty = (r: HostReading<KnowledgeData | RunsData>): boolean =>
  r.status === 'ready' && r.data?.coverage === 'complete' && ('runs' in r.data ? !r.data.runs.length : !r.data.plans.length && !r.data.todos.length);

type Unsub = () => void;
interface Source<S, D> {
  subscribe: (id: string, listener: (snapshot: S) => void) => Promise<Unsub>;
  /** `ready`, `loading`, `failed` or `unavailable`, with the data the host kept. */
  read: (snapshot: S) => HostReading<D>;
  /** Asked after a snapshot that may be the host's last: is the project or session gone? Must not make the host read again. */
  ended: (id: string) => Promise<HostReadProblem | null>;
}
const OFF = { status: 'off', data: null } as const;

/**
 * Follows one project or session at a time and holds at most one host subscription, whose slot live.ts keeps free.
 * `follow` retires everything from the previous one at once, and the new subscription waits until the old slot is back.
 * The host can drop a frame's subscriptions without a word when its context changes, so call `restart` wherever
 * `LiveWorkspace.restart` is called, and also when a `missing` project or session appears again.
 */
export class HostWatch<S, D> {
  private reading: HostReading<D> = OFF;
  private id: string | null = null;
  /** Retires replies: only the newest registration may change the reading. */
  private turn = 0;
  private held: Promise<Unsub | null> | null = null;
  private released: Promise<unknown> = Promise.resolve();
  private disposed = false;
  private source: Source<S, D>;
  private onChange: () => void;

  constructor(source: Source<S, D>, onChange: () => void) { this.source = source; this.onChange = onChange; }

  get current(): HostReading<D> { return this.reading; }

  /** The project or session on screen, or null for none. The same ID again changes nothing. */
  follow(id: string | null) {
    if (this.disposed || id === this.id) return;
    this.id = id;
    this.open(id === null ? OFF : { status: 'loading', data: null });
  }

  /** Registers again for the same ID. The last data stays, marked as loading. */
  restart() {
    if (this.disposed || this.id === null) return;
    this.open({ status: 'loading', data: this.reading.data });
  }

  /** Registers again after a change of account, store or binding: what the previous one showed is gone at once. */
  reset() {
    if (this.disposed || this.id === null) return;
    this.open({ status: 'loading', data: null });
  }

  dispose() {
    this.disposed = true; this.id = null; this.reading = OFF;
    this.release();
  }

  private set(reading: HostReading<D>) { this.reading = reading; this.onChange(); }

  private release() {
    this.turn++;
    const held = this.held;
    this.held = null;
    if (held) this.released = this.released.then(() => held).then(unsubscribe => unsubscribe?.()).catch(() => {});
  }

  private open(reading: HostReading<D>) {
    this.release();
    const turn = this.turn, id = this.id;
    if (id !== null) void this.released.then(() => { if (turn === this.turn) this.register(id, turn); });
    this.set(reading);
  }

  private register(id: string, turn: number) {
    this.held = this.source.subscribe(id, snapshot => { if (turn === this.turn) this.take(id, turn, this.source.read(snapshot)); })
      .catch((error: unknown) => { if (turn === this.turn) this.end(hostReadProblem(error)); return null; });
  }

  private take(id: string, turn: number, next: HostReading<D>) {
    const notCurrent = next.status === 'loading' || next.status === 'failed';
    this.set(notCurrent && !next.data ? { status: next.status, data: this.reading.data } : next);
    if (next.data || (next.status !== 'failed' && next.status !== 'unavailable') || turn !== this.turn) return;
    // The host ends a removed project with an empty error and a removed session with "unavailable", the same words it
    // uses for a failed read and for workflows being switched off.
    const taken = this.reading;
    void this.source.ended(id).then(problem => {
      if (problem === null || problem === 'failed' || turn !== this.turn || this.reading !== taken) return;
      this.release();
      this.end(problem);
    });
  }

  private end(problem: HostReadProblem) { this.set({ status: problem, data: problem === 'failed' ? this.reading.data : null }); }
}

const reading = <D>(state: string, data: D, empty: boolean): HostReading<D> => {
  const status = state === 'ready' || state === 'loading' || state === 'unavailable' ? state : 'failed';
  return { status, data: status === 'ready' || (status !== 'unavailable' && !empty) ? data : null };
};
const readKnowledge = (s: KnowledgeSnapshot) => reading(s.state, knowledgeData(s), !s.plansTotal && !s.todosTotal);
const readRuns = (s: RunsSnapshot) => reading(s.state, runsData(s), !s.runsTotal);

export type KnowledgeWatch = HostWatch<KnowledgeSnapshot, KnowledgeData>;
/** The first page of one project's plans and to-dos, kept current. */
export const watchKnowledge = (host: Pick<HostClient, 'onKnowledge' | 'listProjects'>, onChange: () => void): KnowledgeWatch => new HostWatch({
  subscribe: (id, listener) => host.onKnowledge(id, listener),
  read: readKnowledge,
  ended: id => host.listProjects().then(s => s.state === 'ready' && !s.projects.some(p => p.id === id) ? 'missing' : null, () => null),
}, onChange);

export type WorkflowRunsWatch = HostWatch<RunsSnapshot, RunsData>;
/** One session's latest runs, kept current. */
export const watchWorkflowRuns = (host: Pick<HostClient, 'onWorkflowRuns' | 'listWorkflowRuns'>, onChange: () => void): WorkflowRunsWatch => new HostWatch({
  subscribe: (id, listener) => host.onWorkflowRuns(id, listener),
  read: readRuns,
  // Asked only after "unavailable": the host then answers from what it knows, or refuses an unknown session.
  ended: id => host.listWorkflowRuns(id).then(() => null, hostReadProblem),
}, onChange);

interface Paged<S, D> {
  page: (n: number) => Promise<S>;
  read: (snapshot: S) => HostReading<D>;
  /** The length of the longest list, and the page size. */
  total: (data: D) => number;
  size: number;
  sameTotals: (a: D, b: D) => boolean;
  join: (all: D, next: D) => D;
}
/**
 * Every page up to HOST_READ_PAGES as one reading, or null once `isCurrent` says no. Entries can move between pages, so
 * a list of several pages is never `complete`; one whose totals moved, or that was not read to its end, is `partial`.
 */
async function readPages<S, D extends { coverage: Coverage }>(isCurrent: () => boolean, { page, read, total, size, sameTotals, join }: Paged<S, D>): Promise<HostReading<D> | null> {
  let all: D | null = null;
  for (let n = 0; n < HOST_READ_PAGES; n++) {
    if (!isCurrent()) return null;
    const next: HostReading<D> = await page(n).then(read, (error: unknown) => ({ status: hostReadProblem(error), data: null }));
    if (!isCurrent()) return null;
    if (next.status !== 'ready' || !next.data) {
      if (!all || (next.status !== 'failed' && next.status !== 'loading')) return next;
      return { status: 'failed', data: { ...all, coverage: 'partial' } };
    }
    if (all && !sameTotals(all, next.data)) return { status: 'ready', data: { ...all, coverage: 'partial' } };
    all = all ? join(all, next.data) : next.data;
    if (total(all) <= (n + 1) * size) break;
  }
  return { status: 'ready', data: all };
}
/** Entries that are not listed yet: a list that moved between two pages repeats some. */
const added = <T extends { id: string }>(have: T[], next: T[]) => { const ids = new Set(have.map(x => x.id)); return next.filter(x => !ids.has(x.id)); };

/** A full read of one project's plans and to-dos. */
export const listKnowledge = (host: Pick<HostClient, 'listKnowledge'>, projectId: string, isCurrent: () => boolean) => readPages<KnowledgeSnapshot, KnowledgeData>(isCurrent, {
  size: HOST_READ_LIMITS.knowledgePage,
  page: n => host.listKnowledge(projectId, n ? { plansOffset: n * HOST_READ_LIMITS.knowledgePage, todosOffset: n * HOST_READ_LIMITS.knowledgePage } : {}),
  read: readKnowledge,
  total: d => Math.max(d.plansTotal, d.todosTotal),
  sameTotals: (a, b) => a.plansTotal === b.plansTotal && a.todosTotal === b.todosTotal,
  join: (all, next) => {
    const plans = [...all.plans, ...added(all.plans, next.plans)], todos = [...all.todos, ...added(all.todos, next.todos)];
    return { ...all, plans, todos, coverage: covered(plans.length < all.plansTotal || todos.length < all.todosTotal, false) };
  },
});

/** A full read of one session's runs. The host's first page holds the latest ones. */
export const listWorkflowRuns = (host: Pick<HostClient, 'listWorkflowRuns'>, sessionId: string, isCurrent: () => boolean) => readPages<RunsSnapshot, RunsData>(isCurrent, {
  size: HOST_READ_LIMITS.runsPage,
  page: n => host.listWorkflowRuns(sessionId, n ? { runsOffset: n * HOST_READ_LIMITS.runsPage } : {}),
  read: readRuns,
  total: d => d.runsTotal,
  sameTotals: (a, b) => a.runsTotal === b.runsTotal,
  join: (all, next) => {
    const runs = [...added(all.runs, next.runs), ...all.runs];
    return { ...all, runs, coverage: covered(runs.length < all.runsTotal, false) };
  },
});

export type PlanText = { status: 'ready'; title: string; body: string } | { status: HostReadProblem | 'too-large' };
/** One plan's markdown, or null once `isCurrent` says no. */
export async function readKnowledgePlan(host: Pick<HostClient, 'readKnowledgePlan'>, projectId: string, planId: string, isCurrent: () => boolean): Promise<PlanText | null> {
  const text = await host.readKnowledgePlan(projectId, planId).then(
    ({ title, body }): PlanText => body.length > HOST_READ_LIMITS.planBody ? { status: 'too-large' } : { status: 'ready', title: cut(title, HOST_READ_LIMITS.title), body },
    (error: unknown): PlanText => ({ status: codeOf(error) === 'FILE_TOO_LARGE' ? 'too-large' : hostReadProblem(error) }));
  return isCurrent() ? text : null;
}

/** `refused`: it belongs to another project than the one on screen, or the reader stayed on a page with unsaved changes. */
export type OpenResult = 'opened' | 'refused' | 'no-chat' | 'too-large' | HostReadProblem;
const opening = (call: Promise<void>): Promise<OpenResult> => call.then(() => 'opened', (error: unknown) => {
  const code = codeOf(error);
  return code === 'HOST_REJECTED' ? 'refused' : code === 'NO_DIRECTORY' ? 'no-chat' : code === 'FILE_TOO_LARGE' ? 'too-large' : hostReadProblem(error);
});
/** Shows the plan in OpenChamber's own Notes. */
export const openKnowledgePlan = (host: Pick<HostClient, 'openKnowledgePlan'>, projectId: string, planId: string) => opening(host.openKnowledgePlan(projectId, planId));
/** Shows the run in OpenChamber's own Workflows panel. With a detached side panel, `opened` only means that it was asked. */
export const openWorkflowRun = (host: Pick<HostClient, 'openWorkflowRun'>, sessionId: string, runId: string) => opening(host.openWorkflowRun(sessionId, runId));
