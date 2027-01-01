// What a plan's Timeline may draw (docs/ui/document-history.md, Timeline): reading and joining the service's replies, and the
// stretches, silences and sub-agent runs they record. Nothing here estimates: work lasts only while reports
// follow each other, and a blocked task stays blocked until a report changes it, as its blocked time elsewhere does.
import { PLAN_TIMELINE, TIMELINE_LIMITS, type TimelinePage, type TimelineReport, type TimelineRequest, type TimelineRun, type TimelineRuns, type TimelineSpan, type TimelineTask } from '../../shared/plan-timeline.ts';
import { identifier, type Status } from '../../shared/progress.ts';
import { ContractError } from './adapter.ts';
import type { ReadFailure } from './source.ts';

/** Revisions one timeline covers, newest first, and the replies it may take. Beyond either it says that it is cut. */
export const TIMELINE_WINDOW = 250;
export const TIMELINE_PAGES = 40;
/** Display rule: reports further apart than this leave open whether work went on between them. */
export const SILENCE_MS = 3_600_000;

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);
const int = (v: unknown, min = 0): v is number => Number.isSafeInteger(v) && Number(v) >= min;
const textOrNull = (v: unknown, max: number) => v === null || typeof v === 'string' && v.length <= max;
function check(ok: unknown): asserts ok { if (!ok) throw new ContractError('The progress service sent an unreadable timeline.'); }
const STATUSES: unknown[] = ['pending', 'working', 'blocked', 'done', 'skipped'];
const LIFECYCLES: unknown[] = ['active', 'finished', 'cancelled', 'failed'];
const RUN_STATES: unknown[] = ['unknown', 'running', 'succeeded', 'failed', 'interrupted'];

/** A reply is used only when it echoes exactly what was asked and is in order; anything else is refused whole. */
export function parseTimelinePage(body: string, r: TimelineRequest): TimelinePage {
  const v: unknown = JSON.parse(body);
  check(isRec(v) && v.protocolVersion === 2 && v.schemaVersion === 2 && v.planTimeline === PLAN_TIMELINE);
  check(v.storeId === r.storeId && isRec(v.sourceBinding) && v.sourceBinding.sourceId === r.binding.sourceId && v.sourceBinding.verified === r.binding.verified);
  check(v.source === r.source && v.plan === r.plan && v.cleanupRev === r.cleanupRev && v.revision === r.revision && v.from === r.from);
  const { oldest, next } = v;
  check(int(oldest, r.after) && oldest <= r.from && (next === null ? oldest === r.after : oldest > r.after && int(next, r.after) && next < r.from && next >= oldest));
  check(Array.isArray(v.reports) && Array.isArray(v.tasks) && v.tasks.length <= 100_000);
  let before = r.from + 1, time = Infinity;
  for (const report of v.reports) {
    check(isRec(report) && int(report.revision, oldest) && report.revision < before && typeof report.reportedAt === 'string' && LIFECYCLES.includes(report.lifecycle) && (report.user === undefined || report.user === true));
    const at = Date.parse(report.reportedAt);
    check(Number.isFinite(at) && at <= time && (report.assignedAt === undefined || typeof report.assignedAt === 'string' && Number.isFinite(Date.parse(report.assignedAt))));
    before = report.revision; time = at;
  }
  const ids = new Set<unknown>();
  for (const task of v.tasks) {
    check(isRec(task) && identifier(task.id) && !ids.has(task.id) && typeof task.title === 'string' && task.title.length <= 512 && Array.isArray(task.spans));
    ids.add(task.id);
    let last = r.from + 1;
    for (const span of task.spans) {
      check(Array.isArray(span) && (span.length === 4 || span.length === 5 && typeof span[4] === 'string' || span.length === 6 && textOrNull(span[4], Infinity) && span[5] === true && span[2] === 'blocked'));
      check(int(span[0], oldest) && int(span[1], span[0]) && span[1] < last && STATUSES.includes(span[2]) && (span[3] === null || identifier(span[3])));
      last = span[0];
    }
  }
  check(Array.isArray(v.rewired) && v.rewired.length <= 100_000 && v.rewired.every(at => Array.isArray(at) && at.length === 2 && identifier(at[0]) && int(at[1], oldest) && at[1] < r.from));
  if (v.runs !== null) {
    check(isRec(v.runs) && int(v.runs.revision) && typeof v.runs.partial === 'boolean' && Array.isArray(v.runs.rows) && v.runs.rows.length <= TIMELINE_LIMITS.runs);
    for (const run of v.runs.rows) {
      check(isRec(run) && typeof run.id === 'string' && textOrNull(run.child, 80) && textOrNull(run.agent, 1000) && textOrNull(run.description, 4096) && RUN_STATES.includes(run.state) && typeof run.replaced === 'boolean');
      check(int(run.updatedAt) && [run.requestedAt, run.startedAt, run.endedAt].every(at => at === null || int(at)));
    }
  }
  return v as unknown as TimelinePage;
}

/** One plan's joined replies. Reports and spans are newest first, as sent. */
export interface TimelineData {
  revision: number;
  /** Oldest revision looked at; above 1 the timeline is cut. */
  oldest: number;
  reports: TimelineReport[];
  tasks: Map<string, TimelineTask>;
  /** Per task, the newest revision whose prerequisites need not be those of the revision this timeline was read for. */
  rewired: ReadonlyMap<string, number>;
  runs: TimelineRuns | null;
}

/** What was read for the timeline of one plan's reading (timeline-reading.ts): the map's strip and History share it. */
export interface TimelineVisit {
  scope: string;
  data: TimelineData | null;
  /** The one read under way; a reply under any other claim is dropped. */
  loading: object | null;
  /** The read of this revision failed. It is asked again by the reader or once the plan has moved on, never by a repaint. */
  failed: { revision: number; failure: ReadFailure } | null;
  rows: number;
}

const joinSpans = (newer: readonly TimelineSpan[], older: readonly TimelineSpan[]): TimelineSpan[] => {
  const last = newer.at(-1), first = older[0];
  // The shared revision was read twice; its span continues.
  return last && first && last[0] <= first[1]
    ? [...newer.slice(0, -1), [Math.min(first[0], last[0]), last[1], last[2], last[3], ...last.slice(4)] as TimelineSpan, ...older.slice(1)]
    : [...newer, ...older];
};

/**
 * A reply leaves out a task that kept one state in all of it. The report both sides list says which state that was, so the task
 * is not mistaken for one the plan did not hold.
 */
function steadySide(tasks: Map<string, TimelineTask>, has: ReadonlySet<string>, shared: number, from: number, to: number, side: 'newer' | 'older') {
  if (to < from) return;
  for (const [id, task] of tasks) {
    if (has.has(id)) continue;
    const at = task.spans.find(s => s[0] <= shared && shared <= s[1]);
    if (!at) continue;
    const span: TimelineSpan = [from, to, at[2], null];
    tasks.set(id, { ...task, spans: side === 'newer' ? [span, ...task.spans] : [...task.spans, span] });
  }
}

/**
 * Adds the reply below what is known. `newer` null starts a timeline. Null: they list no report together. A skipped revision is
 * `oldest` too, but says nothing about what the other side left out, so the two cannot be joined.
 */
export function joinTimeline(newer: TimelineData | null, older: Pick<TimelineData, 'revision' | 'oldest' | 'reports' | 'tasks' | 'rewired' | 'runs'>): TimelineData | null {
  if (!newer) return older;
  const last = newer.reports.at(-1);
  if (!last || older.reports[0]?.revision !== last.revision) return null;
  const shared = last.revision, tasks = new Map(newer.tasks);
  for (const [id, task] of older.tasks) {
    const known = tasks.get(id);
    tasks.set(id, known ? { ...known, spans: joinSpans(known.spans, task.spans) } : task);
  }
  steadySide(tasks, new Set(newer.tasks.keys()), shared, shared + 1, newer.reports[0].revision, 'newer');
  steadySide(tasks, new Set(older.tasks.keys()), shared, older.oldest, shared - 1, 'older');
  return { revision: newer.revision, oldest: older.oldest, reports: [...newer.reports, ...older.reports.slice(1)], tasks, rewired: new Map([...older.rewired, ...newer.rewired]), runs: newer.runs };
}
export const pageData = (p: TimelinePage): TimelineData => ({ revision: p.revision, oldest: p.oldest, reports: p.reports, tasks: new Map(p.tasks.map(t => [t.id, t])), rewired: new Map(p.rewired), runs: p.runs });

/** Drops what lies below the window after newer reports were added on top. */
export function trimTimeline(d: TimelineData): TimelineData {
  const floor = d.revision - TIMELINE_WINDOW + 1;
  if (d.oldest >= floor) return d;
  const tasks = new Map<string, TimelineTask>();
  for (const [id, task] of d.tasks) {
    const spans = task.spans.filter(s => s[1] >= floor).map(s => [Math.max(s[0], floor), ...s.slice(1)] as TimelineSpan);
    if (spans.length) tasks.set(id, { ...task, spans });
  }
  return { ...d, oldest: floor, reports: d.reports.filter(r => r.revision >= floor), tasks };
}

export type StretchKind = 'working' | 'blocked';
/**
 * Why a stretch stops where it does. A status or `removed`: the next report said so. `last`: no later report. `silence`: work
 * was reported and the next report came too late. `gap`: the next revision could not be read. `closed`: this report closed the plan.
 */
export type StretchEnd = Status | 'removed' | 'last' | 'silence' | 'gap' | 'closed';
export interface Stretch { kind: StretchKind; from: number; to: number; end: StretchEnd; /** Already so in the oldest report shown. */ earlier: boolean; reasons: string[] }
/** Time no report covers, or a closed plan. `folded` parts are drawn at a fixed small width. */
export interface Silence { from: number; to: number; why: 'silence' | 'gap' | 'closed'; /** The whole plan counts as blocked meanwhile. */ blocked: boolean }
export interface RunBar { run: TimelineRun; from: number; to: number; /** Its end was not recorded, so it stops at its last record. */ open: boolean; lane: number }
export interface TimelineRow {
  id: string; title: string; stretches: Stretch[]; working: number; blocked: number; runs: RunBar[];
  /** The report that made the task done, where these reports say so and none changed it later. */
  done: number | null;
  first: number;
}
export interface TimelineView {
  from: number; to: number;
  reports: { at: number; user: boolean }[];
  plan: Pick<Stretch, 'kind' | 'from' | 'to'>[];
  totals: { working: number; blocked: number; unknown: number };
  silences: Silence[];
  folds: { from: number; to: number }[];
  rows: TimelineRow[];
  loose: RunBar[];
  /** Position of a time on the axis, 0 to 1. */
  at(time: number): number;
  /** The time at a position, or null inside a folded part. */
  time(position: number): number | null;
}

const runStart = (r: TimelineRun) => r.startedAt ?? r.requestedAt ?? r.updatedAt;
const runEnd = (r: TimelineRun) => Math.max(runStart(r), r.endedAt ?? r.updatedAt);

/** Null without one readable report. */
export function timelineView(d: TimelineData): TimelineView | null {
  const reports = [...d.reports].reverse(), last = reports.length - 1;
  if (last < 0) return null;
  const at = reports.map(r => Date.parse(r.reportedAt)), index = new Map(reports.map((r, i) => [r.revision, i]));
  /**
   * Since when what report i says about assignments holds: an automatic one since its own call, not since the report before it. A call
   * dated before the one or after the report that followed has no place on a time axis. Calls side by side may return in any order.
   */
  const since = [...at];
  for (let i = last, followed = Infinity; i >= 0; i--) {
    const called = reports[i].assignedAt ? Date.parse(reports[i].assignedAt!) : null;
    if (called === null) followed = at[i]; else if (called > at[i] && called <= followed) since[i] = called;
  }
  /** What lies between report i and the next: null when the reports follow each other. */
  const between = (i: number): Silence['why'] | null => reports[i].lifecycle !== 'active' ? 'closed'
    : reports[i + 1].revision !== reports[i].revision + 1 ? 'gap' : at[i + 1] - at[i] > SILENCE_MS ? 'silence' : null;
  const breaks = reports.slice(0, -1).map((_, i) => between(i));
  const busy = { working: new Array<boolean>(last + 1).fill(false), blocked: new Array<boolean>(last + 1).fill(false) };

  const rows: TimelineRow[] = [];
  /** Per session: when each task was assigned to it, `to` null while it still is. */
  const assigned = new Map<string, { row: TimelineRow; from: number; to: number; open: boolean }[]>();
  for (const task of d.tasks.values()) {
    const states = new Array<TimelineSpan | null>(last + 1).fill(null);
    for (const span of task.spans) for (let revision = span[0]; revision <= span[1]; revision++) { const i = index.get(revision); if (i !== undefined) states[i] = span; }
    const row: TimelineRow = { id: task.id, title: task.title, stretches: [], working: 0, blocked: 0, runs: [], done: null, first: Infinity };
    let open: Stretch | null = null;
    const close = (to: number, end: StretchEnd) => {
      if (!open) return;
      open.to = to; open.end = end; row[open.kind] += to - open.from;
      row.stretches.push(open); open = null;
    };
    for (let i = 0; i <= last; i++) {
      const state = states[i], kind = state?.[2] === 'working' || state?.[2] === 'blocked' ? state[2] : null;
      if (open && (open as Stretch).kind !== kind) close(at[i], state ? state[2] : 'removed');
      const shut = reports[i].lifecycle !== 'active';
      // A closing report ends what was open; it does not start anything.
      if (kind && !open && !shut) open = { kind, from: at[i], to: at[i], end: 'last', earlier: i === 0 && reports[0].revision > 1, reasons: [] };
      if (!open) continue;
      if (kind) busy[kind][i] = true;
      if (state?.[4] && !(open as Stretch).reasons.includes(state[4])) (open as Stretch).reasons.push(state[4]);
      if (shut) close(at[i], 'closed');
      else if (i === last) close(at[i], 'last');
      else if (breaks[i] && !(kind === 'blocked' && breaks[i] === 'silence')) close(at[i], breaks[i]!);
    }
    const spans = [...task.spans].reverse().filter(s => s[3]);
    for (const [oldest, newest, status, session] of spans) {
      const from = index.get(oldest), to = index.get(newest);
      if (from === undefined || to === undefined) continue;
      const list = assigned.get(session!) ?? [];
      list.push({ row, from: since[from], to: to === last ? Infinity : since[to + 1], open: status !== 'done' && status !== 'skipped' });
      assigned.set(session!, list);
    }
    let finished = last;
    while (finished >= 0 && states[finished]?.[2] === 'done') finished--;
    // Behind a report that could not be read, only the state is known, not when it came to be.
    if (finished < last && finished >= 0 && reports[finished + 1].revision === reports[finished].revision + 1) row.done = at[finished + 1];
    row.first = Math.min(row.stretches[0]?.from ?? Infinity, row.done ?? Infinity);
    rows.push(row);
  }

  const from = at[0], closed = reports[last].lifecycle !== 'active', runs = d.runs?.rows ?? [];
  // A run that ended before the first report shown, or began after the plan closed, has no place here.
  const shown = runs.filter(r => runEnd(r) >= from && (!closed || runStart(r) <= at[last])).sort((a, b) => runStart(a) - runStart(b));
  const to = closed ? at[last] : Math.max(at[last], ...shown.map(runEnd));
  const bar = (run: TimelineRun): RunBar => ({ run, from: Math.min(to, Math.max(from, runStart(run))), to: Math.min(to, runEnd(run)), open: run.endedAt === null, lane: 0 });
  const tied = new Set<TimelineRun>();
  const tie = (row: TimelineRow, run: TimelineRun) => { tied.add(run); if (!row.runs.some(b => b.run === run)) row.runs.push(bar(run)); };
  for (const [session, list] of assigned) {
    const own = shown.filter(r => r.child === session);
    for (const a of list) {
      const during = a.open ? own.filter(r => runStart(r) < a.to && runEnd(r) >= a.from) : [];
      for (const run of during) tie(a.row, run);
    }
    // The coordinator often names the session only with the result: then its latest run before that report.
    for (const a of list) if (!a.row.runs.some(b => b.run.child === session)) {
      const before = own.filter(r => runStart(r) <= a.from).at(-1);
      if (before) tie(a.row, before);
    }
  }
  const loose = shown.filter(r => !tied.has(r)).map(bar);
  const lanes = (bars: RunBar[]) => {
    const ends: number[] = [];
    bars.sort((a, b) => a.from - b.from);
    for (const b of bars) { let lane = ends.findIndex(end => end < b.from); if (lane < 0) lane = ends.length; ends[lane] = b.to; b.lane = lane; }
  };
  for (const row of rows) { lanes(row.runs); row.first = Math.min(row.first, row.runs[0]?.from ?? Infinity); }
  lanes(loose);

  const silences: Silence[] = [], plan: TimelineView['plan'] = [], totals = { working: 0, blocked: 0, unknown: 0 };
  for (let i = 0; i < last; i++) {
    const why = breaks[i], state = busy.working[i] ? 'working' : busy.blocked[i] ? 'blocked' : null;
    const kind = !why || why === 'silence' && state === 'blocked' ? state : null;
    if (why && at[i + 1] > at[i]) silences.push({ from: at[i], to: at[i + 1], why, blocked: kind === 'blocked' });
    if (!kind) { if (why && why !== 'closed') totals.unknown += at[i + 1] - at[i]; continue; }
    totals[kind] += at[i + 1] - at[i];
    const previous = plan.at(-1);
    if (previous && previous.kind === kind && previous.to === at[i]) previous.to = at[i + 1];
    else plan.push({ kind, from: at[i], to: at[i + 1] });
  }

  // Long parts of a silence without a recorded run in them are folded, so that days of nothing do not flatten the work.
  const covered = shown.map(bar);
  const folds = silences.flatMap(s => {
    const parts: { from: number; to: number }[] = [];
    let start = s.from;
    for (const b of covered.filter(b => b.to > s.from && b.from < s.to).sort((a, b) => a.from - b.from)) { if (b.from > start) parts.push({ from: start, to: b.from }); start = Math.max(start, b.to); }
    if (start < s.to) parts.push({ from: start, to: s.to });
    return parts.filter(p => p.to - p.from > SILENCE_MS);
  });
  return { from, to, reports: at.map((time, i) => ({ at: time, user: reports[i].user === true })), plan, totals, silences, folds,
    rows: rows.filter(r => r.stretches.length || r.runs.length || r.done !== null).sort((a, b) => a.first - b.first), loose, ...scale(from, to, folds) };
}

function scale(from: number, to: number, folds: readonly { from: number; to: number }[]): Pick<TimelineView, 'at' | 'time'> {
  const drawn = to - from - folds.reduce((sum, f) => sum + f.to - f.from, 0);
  const fold = folds.length ? (drawn > 0 ? Math.min(.08, .4 / folds.length) : 1 / folds.length) : 0;
  const rate = drawn > 0 ? (1 - fold * folds.length) / drawn : 0;
  const parts: { from: number; to: number; start: number; end: number; folded: boolean }[] = [];
  let time = from, start = 0;
  const push = (end: number, folded: boolean) => { if (end <= time) return; const width = folded ? fold : (end - time) * rate; parts.push({ from: time, to: end, start, end: start + width, folded }); time = end; start += width; };
  for (const f of folds) { push(f.from, false); push(f.to, true); }
  push(to, false);
  return {
    at: value => { const p = parts.find(p => value <= p.to); return !p ? (parts.length ? 1 : 0) : Math.min(1, p.start + Math.max(0, value - p.from) / (p.to - p.from) * (p.end - p.start)); },
    time: position => { const p = parts.find(p => position <= p.end + 1e-9); return !p || p.folded ? null : p.from + (position - p.start) / (p.end - p.start) * (p.to - p.from); },
  };
}

/** Every task's state in each report of a timeline: what the map is wound back to, and what the updates of History changed. */
export interface TimelineMoments {
  /** Readable reports, oldest first. */
  reports: readonly { revision: number; at: number; lifecycle: TimelineReport['lifecycle']; user: boolean }[];
  /** The states one report gave. A task it did not hold is absent. */
  states(index: number): ReadonlyMap<string, Status>;
  /** What else that report proves about one task. */
  task(index: number, id: string): MomentTask;
  /** The prerequisites of a task at that report need not be those of the newest revision. */
  rewired(index: number, id: string): boolean;
}
/** Everything is null or false where the reports do not say it. */
export interface MomentTask {
  /** It was blocked on the person. */
  asks: boolean;
  /** The session it was assigned to. */
  session: string | null;
  /** In progress since, or, once done, how long the attempt took with its waits: the rules of the present times (service/task-timing.ts, service/reported-durations.ts). */
  ms: number | null;
}

/**
 * `steady`: the tasks the replies left out because they kept one state in every report, with that state. Null while it is not
 * known: a moment without them would call them absent.
 */
export function timelineMoments(d: TimelineData, steady: ReadonlyMap<string, Status>): TimelineMoments {
  const reports = [...d.reports].reverse().map(r => ({ revision: r.revision, at: Date.parse(r.reportedAt), lifecycle: r.lifecycle, user: r.user === true }));
  let last: { index: number; map: ReadonlyMap<string, Status> } | null = null;
  const spanAt = (id: string, index: number) => { const revision = reports[index]?.revision; return d.tasks.get(id)?.spans.find(s => s[0] <= revision && revision <= s[1]) ?? null; };
  const times = new Map<string, (number | null)[]>();
  // Without the newest revision itself nothing ties its prerequisites to those of the reports.
  const tied = d.reports[0]?.revision === d.revision;
  return {
    reports,
    rewired: (index, id) => !tied || !reports[index] || (d.rewired.get(id) ?? 0) >= reports[index].revision,
    task(index, id) {
      const span = spanAt(id, index);
      let ms = times.get(id);
      if (!ms) times.set(id, ms = provenTimes(reports, i => spanAt(id, i)?.[2]));
      return { asks: span?.[5] === true, session: span?.[3] ?? null, ms: ms[index] ?? null };
    },
    states(index) {
      if (last?.index === index) return last.map;
      const revision = reports[index]?.revision, map = new Map(steady);
      if (revision !== undefined) for (const task of d.tasks.values()) {
        const span = task.spans.find(s => s[0] <= revision && revision <= s[1]);
        if (span) map.set(task.id, span[2]); else map.delete(task.id);
      }
      last = { index, map };
      return map;
    },
  };
}

/** One task's time in each report, or null where the reports up to it do not prove one: a missing revision may hold an earlier start. */
function provenTimes(reports: TimelineMoments['reports'], statusOf: (index: number) => Status | undefined): (number | null)[] {
  /** `known`: every report of this attempt was read. `start`: its first one in progress. `since`: the unbroken stretch in progress. */
  let known = false, start: number | null = null, since: number | null = null, took: number | null = null, before: Status | undefined;
  return reports.map((r, i) => {
    const status = statusOf(i), active = r.lifecycle === 'active', follows = i > 0 && reports[i - 1].revision === r.revision - 1;
    if (!follows) { known = r.revision === 1; start = since = null; before = undefined; }
    if (status === 'working') { if (before !== 'working') since = known || follows ? r.at : null; start ??= r.at; } else since = null;
    if (status === 'done' && before !== 'done') took = known && start !== null && r.at > start ? r.at - start : null;
    // What ends an attempt also begins the next one's known history.
    if (!active || status === undefined || status === 'done' || status === 'skipped') { known = true; start = null; }
    before = active || status === 'done' ? status : undefined;
    return status === 'done' ? took : active && since !== null ? r.at - since : null;
  });
}

/** One task's change in one report. `before` null: the plan did not hold the task before. */
export interface TimelineChange { id: string; status: Status; before: Status | null; /** Blocked on the person. */ asks: boolean }
/** What one report changed, for the updates of History. A report that changed nothing here has no entry. */
export interface TimelineUpdate {
  revision: number; at: number; changes: TimelineChange[]; removed: number;
  /** Tasks that joined the plan with it. Only those that did not start as pending are changes too. */
  joined: string[];
  /** Tasks of the plan's first report, where the timeline reaches it. */
  started: number | null;
  closed: Exclude<TimelineReport['lifecycle'], 'active'> | null;
  reopened: boolean; user: boolean;
  /** The report before it could not be read, and something is different since: which of the two changed it is not known, so nothing is named. */
  gap: boolean;
}
const RANK: Record<Status, number> = { done: 0, blocked: 1, working: 2, skipped: 3, pending: 4 };
const byNews = (a: TimelineChange, b: TimelineChange) => RANK[a.status] - RANK[b.status];
/** What several reports, oldest first, changed together: each task from its state before the first to the one after the last. */
export function joinUpdates(all: readonly TimelineUpdate[]): TimelineUpdate | null {
  // What was named before a report that could not be read may be out of date behind it.
  const updates = all.slice(Math.max(0, all.findLastIndex(u => u.gap))), last = updates.at(-1); if (!last) return null;
  if (updates.length === 1) return last;
  const changes = new Map<string, TimelineChange>();
  for (const u of updates) for (const c of u.changes) changes.set(c.id, { ...c, before: changes.has(c.id) ? changes.get(c.id)!.before : c.before });
  return { ...last, changes: [...changes.values()].filter(c => c.before !== c.status).sort(byNews), joined: [...new Set(updates.flatMap(u => u.joined))], removed: updates.reduce((n, u) => n + u.removed, 0),
    started: updates[0].started, closed: updates.findLast(u => u.closed)?.closed ?? null, reopened: updates.some(u => u.reopened), gap: updates[0].gap };
}
/** Newest first. Without the plan's first report nothing is said about how the oldest one shown came to be. */
export function timelineUpdates(m: TimelineMoments): TimelineUpdate[] {
  const out: TimelineUpdate[] = [];
  let before: ReadonlyMap<string, Status> = new Map(), was: TimelineReport['lifecycle'] = 'active';
  for (const [i, report] of m.reports.entries()) {
    const now = m.states(i), initial = i === 0;
    const known = !initial || report.revision === 1, gap = !initial && m.reports[i - 1].revision !== report.revision - 1;
    const update: TimelineUpdate = { revision: report.revision, at: report.at, changes: [], joined: [], removed: 0, started: initial && known ? now.size : null,
      closed: known && report.lifecycle !== 'active' && was === 'active' ? report.lifecycle : null, reopened: !initial && was !== 'active' && report.lifecycle === 'active', user: report.user, gap: false };
    if (known) {
      for (const [id, status] of now) {
        const previous = before.get(id) ?? null;
        if (previous === status) continue;
        if (previous === null && !initial) update.joined.push(id);
        if (previous !== null || status !== 'pending') update.changes.push({ id, status, before: previous, asks: status === 'blocked' && m.task(i, id).asks });
      }
      for (const id of before.keys()) if (!now.has(id)) update.removed++;
      update.changes.sort(byNews);
    }
    if (gap && (update.changes.length || update.joined.length || update.removed || update.reopened)) Object.assign(update, { changes: [], joined: [], removed: 0, reopened: false, gap: true });
    if (update.changes.length || update.joined.length || update.removed || update.started !== null || update.closed || update.reopened || update.gap) out.push(update);
    before = now; was = report.lifecycle;
  }
  return out.reverse();
}
