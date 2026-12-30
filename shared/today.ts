/** Today, additive read revision 1: what one calendar day finished in the bound source, and what is in progress now.
 * What is blocked or waits for the person stays with the Needs you read; this one never defines it a second time.
 * The reader's page decides what a day is and sends its exact instants. Protocol and schema stay 2; nothing is stored. */
import { identifier, type Envelope, type Lifecycle } from './progress.ts';

export const PLAN_TODAY = 1;
export const TODAY_ROUTE = '/v1/today';
export const TODAY_LIMITS = Object.freeze({
  rangeMs: 48 * 3_600_000, queryBytes: 16 * 1024, cursorBytes: 4096, responseBytes: 256 * 1024,
  /** Plans of the source looked at in all. */
  plans: 20_000,
  /** Per window: plan slots, snapshot bytes parsed, and the time after which a window that got somewhere ends. */
  planSlots: 5000, inputBytes: 16 * 1024 * 1024, milliseconds: 250,
  /** Per plan: recorded snapshots read for one day, reports after the day looked at, reports searched for a task in progress, rows sent and their size. */
  snapshots: 512, later: 5000, reports: 200, finished: 100, working: 50, planBytes: 96 * 1024,
});
/** Health capability: absent, malformed and unknown revisions mean unavailable, not an empty day. */
export function supportsToday(value: unknown): value is 1 { return value === PLAN_TODAY; }

/** What the task is now: `open` was reopened, `removed` is no longer in the plan. Only `done` counts as finished. */
export type TodayNow = 'done' | 'open' | 'skipped' | 'removed';
/** `at` is null when the day's reports could not all be read, so the time is not known. */
export interface TodayFinished { id: string; title: string; at: string | null; now: TodayNow }
/** `at` and `agent` are null when no report that names the task can be proved to be its last one. */
export interface TodayWorking { id: string; title: string; at: string | null; sessionId: string | null; agent: string | null }
export interface TodayPlan {
  plan: string; revision: number; cleanup: { state: 'visible' | 'archived'; revision: number };
  title: string; sessionId: string; directory: string; lifecycle: Lifecycle; reportedAt: string;
  /** The plan closed inside the day and is still closed. */
  closed: { at: string } | null;
  finished: TodayFinished[];
  /** Tasks recorded as done inside the day that are still done, including the rows that were not sent. */
  finishedCount: number; finishedMore: number;
  working: TodayWorking[]; workingMore: number;
  /** An active plan with a blocked task: sent so that a Needs you row can name its project. Never a count or a rule of its own. */
  blocked: boolean;
  /** The day's reports of this plan were not all read: times or tasks may be missing. */
  partial: boolean;
}
export const TODAY_GAPS = ['invalid-snapshot', 'oversized-snapshot', 'missing-revision', 'revision-bound', 'plan-bound'] as const;
export type TodayGap = typeof TODAY_GAPS[number];
export interface TodayRequest { storeId: string; binding: Envelope['sourceBinding']; source: string; start: string; end: string; cursor?: string; known?: string }
export interface TodayIdentity {
  protocolVersion: 2; schemaVersion: 2; planToday: 1; storeId: string; sourceBinding: { sourceId: string; verified: true };
  start: string; end: string; readAt: string;
  /** Changes when any plan of the source does. Sent back as `known`, it saves reading an unchanged day again. */
  stamp: string;
}
export interface TodayWindow extends TodayIdentity {
  unchanged?: never;
  plans: TodayPlan[]; nextCursor: string | null;
  /** Plans recorded by another OpenCode setup exist and are left out. */
  otherSources: boolean;
  coverage: { complete: boolean; exhausted: boolean; skippedRecords: number; reasons: TodayGap[] };
  work: { planSlots: number; snapshots: number; inputBytes: number };
}
export interface TodayUnchanged extends TodayIdentity { unchanged: true }

const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const integer = (v: unknown, min = 0): v is number => Number.isSafeInteger(v) && Number(v) >= min;
export const todayInstant = (v: unknown): v is string => typeof v === 'string' && v.length === 24 && Number.isFinite(Date.parse(v)) && new Date(v).toISOString() === v;
export const validTodayRange = (start: unknown, end: unknown) => todayInstant(start) && todayInstant(end)
  && Date.parse(end) > Date.parse(start) && Date.parse(end) - Date.parse(start) <= TODAY_LIMITS.rangeMs;
export const todayStamp = (v: unknown): v is string => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v);
const title = (v: unknown, max: number): v is string => typeof v === 'string' && v.length > 0 && v.length <= max;

/** The one reading of the wire format, for the page. A reply for another store, source or day is refused whole. */
export function parseToday(value: unknown, r: TodayRequest): TodayWindow | TodayUnchanged {
  const need: (ok: unknown) => asserts ok = ok => { if (!ok) throw new Error('Invalid Today reply.'); };
  need(record(value) && value.protocolVersion === 2 && value.schemaVersion === 2 && value.planToday === PLAN_TODAY && value.storeId === r.storeId
    && record(value.sourceBinding) && value.sourceBinding.sourceId === r.source && value.sourceBinding.verified === true
    && value.start === r.start && value.end === r.end && todayInstant(value.readAt) && todayStamp(value.stamp));
  const identity: TodayIdentity = { protocolVersion: 2, schemaVersion: 2, planToday: 1, storeId: r.storeId, sourceBinding: { sourceId: r.source, verified: true }, start: r.start, end: r.end, readAt: value.readAt, stamp: value.stamp };
  if (value.unchanged === true) { need(r.known !== undefined && value.stamp === r.known); return { ...identity, unchanged: true }; }
  const { coverage, plans, work, nextCursor } = value;
  need(Array.isArray(plans) && plans.length <= TODAY_LIMITS.planSlots && typeof value.otherSources === 'boolean'
    && (nextCursor === null || typeof nextCursor === 'string' && nextCursor.length > 0 && nextCursor.length <= TODAY_LIMITS.cursorBytes)
    && record(coverage) && typeof coverage.complete === 'boolean' && typeof coverage.exhausted === 'boolean' && integer(coverage.skippedRecords)
    && Array.isArray(coverage.reasons) && coverage.reasons.every(x => (TODAY_GAPS as readonly unknown[]).includes(x)) && coverage.exhausted === (nextCursor === null)
    && (!coverage.complete || coverage.exhausted && !coverage.reasons.length) && record(work));
  const seen = new Set<string>();
  const parsed = plans.map((p): TodayPlan => {
    need(record(p) && identifier(p.plan) && !seen.has(p.plan) && integer(p.revision, 1) && record(p.cleanup) && (p.cleanup.state === 'visible' || p.cleanup.state === 'archived') && integer(p.cleanup.revision)
      && title(p.title, 256) && identifier(p.sessionId) && typeof p.directory === 'string' && ['active', 'finished', 'cancelled', 'failed'].includes(String(p.lifecycle)) && todayInstant(p.reportedAt)
      && (p.closed === null || record(p.closed) && todayInstant(p.closed.at) && p.lifecycle !== 'active') && typeof p.partial === 'boolean' && typeof p.blocked === 'boolean'
      && Array.isArray(p.finished) && Array.isArray(p.working) && integer(p.finishedCount) && integer(p.finishedMore) && integer(p.workingMore)
      && (p.lifecycle === 'active' && p.cleanup.state === 'visible' || !p.working.length && !p.workingMore && !p.blocked));
    seen.add(p.plan);
    const finished = p.finished.map((t): TodayFinished => {
      need(record(t) && identifier(t.id) && title(t.title, 512) && (t.at === null || todayInstant(t.at) && t.at >= r.start && t.at < r.end) && ['done', 'open', 'skipped', 'removed'].includes(String(t.now)));
      return { id: t.id, title: t.title, at: t.at, now: t.now as TodayNow };
    });
    const working = p.working.map((t): TodayWorking => {
      need(record(t) && identifier(t.id) && title(t.title, 512) && (t.at === null || todayInstant(t.at)) && (t.sessionId === null || identifier(t.sessionId)) && (t.agent === null || typeof t.agent === 'string' && t.agent.length <= 256));
      return { id: t.id, title: t.title, at: t.at, sessionId: t.sessionId, agent: t.agent };
    });
    need(new Set(finished.map(t => t.id)).size === finished.length && new Set(working.map(t => t.id)).size === working.length
      && p.finishedCount >= finished.filter(t => t.now === 'done').length && p.finishedCount <= finished.length + p.finishedMore);
    return { plan: p.plan, revision: p.revision, cleanup: { state: p.cleanup.state, revision: p.cleanup.revision }, title: p.title, sessionId: p.sessionId, directory: p.directory, lifecycle: p.lifecycle as Lifecycle, reportedAt: p.reportedAt,
      closed: p.closed && { at: String((p.closed as Record<string, unknown>).at) }, finished, finishedCount: p.finishedCount, finishedMore: p.finishedMore, working, workingMore: p.workingMore, blocked: p.blocked, partial: p.partial };
  });
  return { ...identity, plans: parsed, nextCursor, otherSources: value.otherSources,
    coverage: { complete: coverage.complete, exhausted: coverage.exhausted, skippedRecords: coverage.skippedRecords, reasons: coverage.reasons as TodayGap[] },
    work: { planSlots: Number(work.planSlots), snapshots: Number(work.snapshots), inputBytes: Number(work.inputBytes) } };
}
