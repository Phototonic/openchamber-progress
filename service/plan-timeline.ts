/** One plan's recorded task states over time (docs/contracts.md, Plan timeline). Bounded, revision-pinned, never cached. */
import { cleanupInstalled, cleanupState } from '../shared/cleanup.ts';
import { parseCaptureBinding } from '../shared/document-captures.ts';
import { isNeedsYou } from '../shared/needs-you.ts';
import { PLAN_TIMELINE, TIMELINE_LIMITS, waitsOf, type WaitMarks, type TimelinePage, type TimelineReport, type TimelineRequest, type TimelineSpan } from '../shared/plan-timeline.ts';
import { identifier, LIMITS, requireProgress as need, validBlockerAnnotation, type Item, type Lifecycle, type Status } from '../shared/progress.ts';
import type { Store } from '../shared/store.ts';
import { timelineRuns } from '../shared/subagent-runs.ts';
import { USER_CANCEL_ACTOR } from '../shared/user-cancel.ts';

const userCancelActor = JSON.stringify(USER_CANCEL_ACTOR);
const STATUSES: readonly Status[] = ['pending', 'working', 'blocked', 'done', 'skipped'];
const LIFECYCLES: readonly Lifecycle[] = ['active', 'finished', 'cancelled', 'failed'];
interface Snapshot { time: number; /** When the sub-agent was called, if this revision is the automatic assignment that followed the call. */ called: number | null; report: TimelineReport; tasks: Item[]; waits: Map<string, string>; links: string[]; owner: string | null }

const plain = (text: string) => text.replace(/[\x00-\x1f\x7f]/g, ' ');
const cut = (text: string, most: number = TIMELINE_LIMITS.title) => text.length > most ? `${[...text].slice(0, most - 1).join('')}…` : text;
/** A reply above what the service may send has shorter words, never fewer facts. A control character takes six bytes there and shows nothing. */
function fit(page: TimelinePage): TimelinePage {
  for (const most of [80, 24]) {
    if (Buffer.byteLength(JSON.stringify(page)) <= LIMITS.responseBytes) break;
    for (const task of page.tasks) {
      task.title = cut(plain(task.title), most);
      for (const span of task.spans) if (typeof span[4] === 'string') span[4] = cut(plain(span[4]), most);
    }
    for (const run of page.runs?.rows ?? []) if (run.description) run.description = cut(plain(run.description), most);
  }
  return page;
}
const cost = (span: TimelineSpan) => 40 + (span[3]?.length ?? 0) + Buffer.byteLength(span[4] ?? '');
const idle = (spans: readonly TimelineSpan[]) => spans.every(([, , status, assignee]) => status === spans[0][2] && status !== 'working' && status !== 'blocked' && !(status === 'pending' && assignee));

/** The facts a timeline draws, or null when this revision cannot be trusted for them. */
function snapshot(text: string, r: TimelineRequest, revision: number, user: boolean, marks: WaitMarks): Snapshot | null {
  try {
    const p = JSON.parse(text);
    if (p?.id !== r.plan || p.sourceId !== r.source || p.revision !== revision || !LIFECYCLES.includes(p.lifecycle) || !Array.isArray(p.items) || p.items.length > LIMITS.planItems) return null;
    const time = typeof p.reportedAt === 'string' ? Date.parse(p.reportedAt) : NaN;
    if (!Number.isFinite(time) || new Date(time).toISOString() !== p.reportedAt) return null;
    const ids = new Set<string>(), tasks: Item[] = [];
    for (const i of p.items) {
      if (!identifier(i?.id) || ids.has(i.id) || typeof i.title !== 'string' || i.title.length > 512 || !STATUSES.includes(i.status) || i.assigneeSessionId !== undefined && !identifier(i.assigneeSessionId)) return null;
      ids.add(i.id);
      if (i.kind === 'task') tasks.push(i); else if (i.kind !== 'group') return null;
    }
    const own = tasks.find(i => i.assignmentBinding?.boundRevision === revision)?.assignmentBinding?.observedAt, called = typeof own === 'string' ? Date.parse(own) : NaN;
    const links = Array.isArray(p.links) ? p.links.map((l: { sessionId?: unknown }) => l?.sessionId).filter(identifier) : [];
    return { time, called: Number.isFinite(called) ? called : null, tasks, waits: waitsOf(p.items, marks), links, owner: identifier(p.sessionId) ? p.sessionId : null, report: { revision, reportedAt: p.reportedAt, lifecycle: p.lifecycle, ...(user ? { user: true as const } : {}) } };
  } catch { return null; }
}

export function parseTimelineRequest(params: URLSearchParams): TimelineRequest {
  const text = (key: string) => { const v = params.get(key); need(identifier(v)); return v; };
  const number = (key: string, min: number, fallback?: number) => {
    const v = params.get(key);
    if (v === null && fallback !== undefined) return fallback;
    need(v !== null && /^\d{1,16}$/.test(v) && Number.isSafeInteger(Number(v)) && Number(v) >= min);
    return Number(v);
  };
  const revision = number('revision', 1), from = number('from', 1, revision), after = number('after', 1, 1);
  need(from <= revision && after <= from);
  return { storeId: text('storeId'), binding: parseCaptureBinding(params.get('binding')), source: text('source'), plan: text('plan'), cleanupRev: number('cleanupRev', 0), revision, from, after };
}

export function planTimeline(store: Store, r: TimelineRequest): TimelinePage {
  return store.read(() => {
    const { db } = store;
    need(store.matchesReadBinding(r.binding) && db.prepare('SELECT store_id FROM meta WHERE singleton=1').get()?.store_id === r.storeId, 'conflict');
    const live = db.prepare('SELECT revision FROM plans WHERE source=? AND id=?').get(r.source, r.plan);
    const cleanup = cleanupInstalled(db) ? cleanupState(db, r.source, r.plan) : undefined;
    need(live && cleanup?.state !== 'deleted', 'not-found');
    need((cleanup?.generation ?? 0) === r.cleanupRev && r.revision <= Number(live.revision), 'conflict');

    // SQLite measures before returning text; an oversized snapshot never reaches JSON.parse.
    const load = db.prepare(`SELECT actor=? AS user_cancel,length(CAST(snapshot AS BLOB)) AS bytes,
      CASE WHEN length(CAST(snapshot AS BLOB))<=? THEN snapshot END AS snapshot FROM revisions WHERE source=? AND plan=? AND revision=?`);
    const reports: TimelineReport[] = [];
    const tasks = new Map<string, { title: string; spans: TimelineSpan[]; seen: number; sent: boolean }>();
    const kinds = new Map<string, ReturnType<Store['mainSessionKind']>>();
    const kindOf = (session: string) => { let kind = kinds.get(session); if (!kind) kinds.set(session, kind = store.mainSessionKind(r.source, session)); return kind; };
    /** What each task waited for in the last revision looked at that holds it. */
    const rewired = new Map<string, number>(), waits: Snapshot['waits'] = new Map(), marks: WaitMarks = new Map();
    /** Spans of tasks that the reply leaves out so far, beyond their first: one that is sent after all brings them along. */
    let held = 0;
    let head: Snapshot | null = null, newer = Infinity, followed = Infinity, last = 0, oldest = r.from, bytes = 0, output = 0;
    for (let revision = r.from; revision >= r.after && r.from - revision < TIMELINE_LIMITS.snapshots; revision--) {
      if (output + held > TIMELINE_LIMITS.outputBytes && r.from - oldest > 0) break;
      const remaining = TIMELINE_LIMITS.bytes - bytes;
      const row = load.get(userCancelActor, Math.min(remaining, TIMELINE_LIMITS.snapshotBytes), r.source, r.plan, revision);
      // This one fits a reply of its own: the next reply starts at the neighbour already read.
      if (row && Number(row.bytes) <= TIMELINE_LIMITS.snapshotBytes && Number(row.bytes) > remaining) break;
      oldest = revision;
      if (typeof row?.snapshot !== 'string') continue;
      bytes += Number(row.bytes);
      const p = snapshot(row.snapshot, r, revision, row.user_cancel === 1, marks);
      // A report dated after the one that followed it has no place on a time axis.
      if (!p || p.time > newer) continue;
      if (revision === r.revision) head = p;
      const joined = last === revision + 1;
      // Like a report, a call dated after the report that followed has no place on a time axis. Calls side by side may return in any order.
      if (p.called === null) followed = p.time;
      else if (p.called > p.time && p.called <= followed) p.report.assignedAt = new Date(p.called).toISOString();
      newer = p.time; last = revision; reports.push(p.report);
      for (const [id, now] of p.waits) {
        // One that joins the reply later was not in its newest revision: the reply before may know it by other prerequisites.
        if (!rewired.has(id) && reports.length > 1 && waits.get(id) !== now) { rewired.set(id, revision); output += id.length + 12; }
        waits.set(id, now);
      }
      for (const item of p.tasks) {
        let task = tasks.get(item.id);
        if (!task) tasks.set(item.id, task = { title: cut(item.title), spans: [], seen: 0, sent: false });
        task.seen++;
        const span = task.spans.at(-1), assignee = item.assigneeSessionId ?? null;
        const blocker = item.status === 'blocked' && validBlockerAnnotation(item.blocker, revision) ? item.blocker : null, reason = blocker?.reason;
        const asks = !!blocker && !!p.owner && isNeedsYou(blocker.category, blocker.reporterSessionId, p.owner, kindOf(p.owner));
        if (joined && span && span[0] === revision + 1 && span[2] === item.status && span[3] === assignee && (span[4] ?? undefined) === reason && !!span[5] === asks) span[0] = revision;
        else {
          task.spans.push([revision, revision, item.status, assignee, ...(asks ? [reason ?? null, true] : reason === undefined ? [] : [reason])] as TimelineSpan);
          if (task.sent) output += cost(task.spans.at(-1)!); else if (task.spans.length > 1) held += cost(task.spans.at(-1)!);
        }
      }
      // What the reply below sends: also a task that kept one state but was not in the plan all the time.
      for (const [id, task] of tasks) if (!task.sent && (task.seen < reports.length || !idle(task.spans))) {
        task.sent = true; output += Buffer.byteLength(task.title) + id.length + 40;
        task.spans.forEach((span, n) => { output += cost(span); if (n) held -= cost(span); });
      }
    }
    return fit({
      protocolVersion: 2, schemaVersion: 2, planTimeline: PLAN_TIMELINE, storeId: r.storeId, sourceBinding: { ...r.binding }, source: r.source, plan: r.plan,
      cleanupRev: r.cleanupRev, revision: r.revision, from: r.from, oldest, next: oldest > r.after ? last && last < r.from ? last : oldest : null, reports,
      // Constant and idle through the whole reply: nothing to draw, and leaving it out says exactly that.
      tasks: [...tasks].filter(([, t]) => t.seen < reports.length || !idle(t.spans)).map(([id, t]) => ({ id, title: t.title, spans: t.spans })),
      rewired: [...rewired],
      runs: r.from === r.revision && head && r.binding.verified && r.binding.sourceId === r.source
        ? timelineRuns(db, { source: r.source, plan: r.plan, owner: head.owner, children: head.links }, TIMELINE_LIMITS.runs) : null,
    });
  });
}
