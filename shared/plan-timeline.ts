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
export interface TimelineReport { revision: number; reportedAt: string; lifecycle: Lifecycle; user?: true }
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
   * `[id, revision]`: up to this readable revision the task or group did not have the same prerequisites and the same group as in the
   * one listed after it, or was not in one of the two. Only the newest such revision here.
   */
  rewired: [id: string, revision: number][];
  /** Null on a continuation, for an unverified source, and in a store without run records. */
  runs: TimelineRuns | null;
}
