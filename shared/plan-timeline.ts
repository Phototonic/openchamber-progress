/** Plan timeline revision 1: the wire types, bounds and request shape of one plan's recorded task states over time. No storage access. */
import type { Envelope, Lifecycle, Status } from './progress.ts';

export const PLAN_TIMELINE = 1;
export const PLAN_TIMELINE_ROUTE = '/v1/plan-timeline';
/**
 * One reply visits at most `snapshots` revisions and `bytes` of snapshot text. A snapshot over half the byte bound is
 * never loaded, so every reply can compare at least two neighbours. `outputBytes` ends a reply early; it never drops a task.
 */
export const TIMELINE_LIMITS = { snapshots: 128, bytes: 8 * 1024 * 1024, snapshotBytes: 4 * 1024 * 1024, outputBytes: 256 * 1024, runs: 200, title: 200, queryBytes: 2048 } as const;

export interface TimelineRequest {
  storeId: string; binding: Envelope['sourceBinding']; source: string; plan: string; cleanupRev: number;
  /** The revision the reader shows. Later reports do not refuse it. */
  revision: number;
  /** Newest revision of this reply. `from === revision` also returns the sub-agent runs. */
  from: number;
  /** Oldest revision wanted; it is read again, so neighbouring replies share one revision. */
  after: number;
}
/** One readable revision. `user`: the reader cancelled the plan, which is not an agent's report. */
export interface TimelineReport {
  revision: number; reportedAt: string; lifecycle: Lifecycle; user?: true;
  /**
   * When the sub-agent was called, where this revision is its automatic assignment. That is recorded only once the call returns,
   * which can be after the run, and is no report of the coordinator: `reportedAt` is still the time of the report before it. A
   * clock that was set back can date the call before that or after the report that followed: then it has no place on a time axis.
   */
  assignedAt?: string;
}
/**
 * `[oldest, newest, status, assignee, reason?, needsYou?]`: consecutive readable revisions with the same facts. `needsYou` is true
 * where these reports blocked the task on a decision or review of the person (`isNeedsYou`); `reason` is then null if none was given.
 */
export type TimelineSpan = [oldest: number, newest: number, status: Status, assignee: string | null, reason?: string | null, needsYou?: true];
/** Spans newest first. `title` is the newest one read, shortened to `TIMELINE_LIMITS.title` characters. */
export interface TimelineTask { id: string; title: string; spans: TimelineSpan[] }
export interface TimelineRun {
  id: string; child: string | null; agent: string | null; description: string | null;
  state: 'unknown' | 'running' | 'succeeded' | 'failed' | 'interrupted';
  /** A later record of the same session replaced this open run: its end was never recorded. */
  replaced: boolean;
  requestedAt: number | null; startedAt: number | null; endedAt: number | null; updatedAt: number;
}
export interface TimelineRuns {
  /** Changes with any recorded run, so a reader knows when to ask again. */
  revision: number;
  /** Rows were left out, or run capture lost records. */
  partial: boolean;
  rows: TimelineRun[];
}
export interface TimelinePage {
  protocolVersion: 2; schemaVersion: 2; planTimeline: typeof PLAN_TIMELINE; storeId: string; sourceBinding: Envelope['sourceBinding'];
  source: string; plan: string; cleanupRev: number; revision: number; from: number;
  /** Oldest revision this reply looked at, readable or not. Revisions of this range missing from `reports` could not be read. */
  oldest: number;
  /** `from` of the reply before this one, normally the oldest readable revision here; null once `after` was reached. */
  next: number | null;
  /** Readable revisions only, newest first. */
  reports: TimelineReport[];
  /** A task is left out only when every readable revision here holds it in one state that is neither in progress nor blocked. */
  tasks: TimelineTask[];
  /**
   * `[task, revision]`: in this readable revision the task did not have the prerequisites (`waitsOf`) that it had in the next one
   * listed here that holds it, or this reply cannot tell. Only the newest such revision.
   */
  rewired: [id: string, revision: number][];
  /** Null on a continuation, for an unverified source, and in a store without run records. */
  runs: TimelineRuns | null;
}

interface PlanItem { id: string; kind: string; parentId?: string | null; dependencies?: readonly string[] }
/** Random numbers for the ids seen so far. Only what was read with the same marks can be compared. */
export type WaitMarks = Map<string, { a: number; b: number; around: number }>;
/**
 * What each task waits for by its own prerequisites and those of the groups around it, as a short text to compare. Which group it is
 * in does not matter. The text stands for the two sets by the sum of their marks: groups in groups would make the sets themselves
 * far longer than the plan, and a timeline reads hundreds of revisions.
 */
export function waitsOf(items: readonly PlanItem[], marks: WaitMarks): Map<string, string> {
  const known = new Set(items.map(i => i.id)), inside = new Map<string | null, PlanItem[]>(), found = new Map<string, string>();
  for (const i of items) { const place = i.parentId && known.has(i.parentId) ? i.parentId : null, held = inside.get(place); if (held) held.push(i); else inside.set(place, [i]); }
  const own = (i: PlanItem) => new Set(Array.isArray(i.dependencies) ? i.dependencies : []);
  const mark = (id: string) => { let at = marks.get(id); if (!at) marks.set(id, at = { a: Math.random() * 2 ** 32 | 0, b: Math.random() * 2 ** 32 | 0, around: 0 }); return at; };
  // The prerequisites of the groups around the item that is read now. One that several groups have counts once.
  let a = 0, b = 0, size = 0;
  const next = (inside.get(null) ?? []).map(item => ({ item, left: false }));
  for (let at = next.pop(); at; at = next.pop()) {
    const { item, left } = at, needs = own(item);
    if (item.kind === 'task') {
      let x = 0, y = 0;
      for (const id of needs) { const m = mark(id); x ^= m.a; y ^= m.b; }
      found.set(item.id, `${needs.size} ${x} ${y} ${size} ${a} ${b}`);
      continue;
    }
    for (const id of needs) {
      const m = mark(id);
      if (left ? --m.around === 0 : m.around++ === 0) { a ^= m.a; b ^= m.b; size += left ? -1 : 1; }
    }
    if (left) continue;
    next.push({ item, left: true });
    for (const child of inside.get(item.id) ?? []) next.push({ item: child, left: false });
  }
  // Groups that lie in each other are no plan: nothing about their tasks is known, so they are like no other.
  for (const i of items) if (i.kind === 'task' && !found.has(i.id)) found.set(i.id, `? ${Math.random()}`);
  return found;
}
