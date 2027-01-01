// Today (shared/today.ts): what one day finished in the verified bound source and what is in progress now. Read only.
import { createHash } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { identifier, requireProgress as need, type Contribution, type Item, type Lifecycle, type PlanState } from '../shared/progress.ts';
import { validateDigestSnapshot } from '../shared/change-digest.ts';
import { cleanupInstalled } from '../shared/cleanup.ts';
import { recordedStructure } from '../shared/open-plan-scan.ts';
import type { Store } from '../shared/store.ts';
import { PLAN_TODAY, TODAY_GAPS, TODAY_LIMITS as L, todayInstant, todayStamp, validTodayRange, type TodayFinished, type TodayGap, type TodayPlan, type TodayRequest, type TodayUnchanged, type TodayWindow, type TodayWorking } from '../shared/today.ts';

const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const count = (v: unknown, min = 0): v is number => Number.isSafeInteger(v) && Number(v) >= min;

interface Cursor { v: 1; identity: string; after: string; skipped: number; reasons: TodayGap[] }
function cursor(text: string, identity: string): Cursor {
  need(text.length <= L.cursorBytes && /^[A-Za-z0-9_-]+$/.test(text));
  let c: Cursor | undefined;
  try { c = JSON.parse(Buffer.from(text, 'base64url').toString('utf8')); } catch { need(false); }
  need(c && typeof c === 'object' && Object.keys(c).length === 5 && c.v === 1 && identifier(c.after) && count(c.skipped) && Array.isArray(c.reasons) && c.reasons.length <= TODAY_GAPS.length
    && new Set(c.reasons).size === c.reasons.length && c.reasons.every(r => TODAY_GAPS.includes(r)));
  need(c!.identity === identity, 'conflict');
  return c!;
}

/** One plan as the scan sees it. A plan with the same pin has the same day, because recorded revisions never change. */
interface Slot { id: string; revision: number; generation: number; archived: boolean; at: string | null }
const pinOf = (s: Slot) => `${s.revision}.${s.generation}.${s.archived ? 1 : 0}.${s.at}`;
type Outcome = { value: TodayPlan | null; gap?: TodayGap };
/**
 * Finished plans of the days asked for last, so that a refresh works out only the plans that changed. In memory only and never
 * evidence by itself: every use is checked against the pin read in the same transaction.
 */
const KEPT_DAYS = 4, KEPT_BYTES = 8 * 1024 * 1024;
type Kept = Outcome & { pin: string; bytes: number };
class DayMemory {
  private bytes = 0;
  private readonly plans = new Map<string, Kept>();
  get(id: string, pin: string) { const known = this.plans.get(id); return known?.pin === pin ? known : undefined; }
  set(id: string, pin: string, outcome: Outcome) {
    const bytes = 200 + (outcome.value ? JSON.stringify(outcome.value).length * 2 : 0);
    this.bytes += bytes - (this.plans.get(id)?.bytes ?? 0);
    if (this.bytes > KEPT_BYTES) { this.plans.clear(); this.bytes = bytes; }
    this.plans.set(id, { ...outcome, pin, bytes });
  }
}
const kept = new Map<string, DayMemory>();
function dayMemory(key: string) {
  const day = kept.get(key) ?? new DayMemory();
  kept.delete(key); kept.set(key, day);
  for (const old of kept.keys()) { if (kept.size <= KEPT_DAYS) break; kept.delete(old); }
  return day;
}

/**
 * Whether a plan's recorded times only go forward, and the latest of them. The computer's clock can be set back, so the time of the
 * last report alone does not say that nothing was reported later than that. Reports never change, so each is looked at once.
 */
interface Order { through: number; generation: number; latest: string; forward: boolean }
const orders = new Map<string, Map<string, Order>>();
function orderOf(db: DatabaseSync, storeId: string, source: string, slot: Slot): Order {
  const store = JSON.stringify([storeId, source]);
  let known = orders.get(store);
  if (!known || known.size >= L.plans && !known.has(slot.id)) { orders.clear(); orders.set(store, known = new Map()); }
  const old = known.get(slot.id);
  const order: Order = old && old.generation === slot.generation && old.through <= slot.revision ? { ...old } : { through: 0, generation: slot.generation, latest: '', forward: true };
  const next = (at: unknown) => { if (!todayInstant(at)) return; if (at < order.latest) order.forward = false; else order.latest = at; };
  if (order.through < slot.revision) {
    // A revision by which the person cancelled the plan has no report, only its snapshot. Such gaps are few.
    const recorded = db.prepare("SELECT json_extract(snapshot,'$.reportedAt') AS at FROM revisions WHERE source=? AND plan=? AND revision=?");
    let expected = order.through + 1;
    const until = (revision: number) => { for (; expected < revision; expected++) next(recorded.get(source, slot.id, expected)?.at); };
    for (const row of db.prepare("SELECT revision, json_extract(payload,'$.reportedAt') AS at FROM contributions WHERE source=? AND plan=? AND revision>? ORDER BY revision").iterate(source, slot.id, order.through)) {
      until(Number(row.revision));
      next(row.at); expected++;
    }
    until(slot.revision);
    next(slot.at);
    order.through = slot.revision;
    known.set(slot.id, order);
  }
  return order;
}

/** What a window has read so far. */
interface Work { snapshots: number; bytes: number }
/** This window has no room left for the plan; the next one starts with it. */
const FULL = Symbol('full');
type Statuses = Map<string, { title: string; status: Item['status'] }>;

function planDay(db: DatabaseSync, source: string, slot: Slot, order: Order, start: string, end: string, work: Work): Outcome | typeof FULL {
  const { id, revision } = slot;
  const size = Number(db.prepare('SELECT octet_length(snapshot) AS bytes FROM plans WHERE source=? AND id=?').get(source, id)!.bytes);
  if (size > L.inputBytes / 2) return { value: null, gap: 'oversized-snapshot' };
  if (work.bytes + size > L.inputBytes) return FULL;
  work.bytes += size; work.snapshots++;
  let p: PlanState | undefined;
  try {
    const value = JSON.parse(String(db.prepare('SELECT snapshot FROM plans WHERE source=? AND id=?').get(source, id)!.snapshot)) as PlanState;
    if (validateDigestSnapshot(value, source, id, revision) && typeof value.title === 'string' && value.title.trim() && value.title.length <= 256 && identifier(value.sessionId)) p = value;
  } catch { /* the fixed reason below, never malformed text */ }
  if (!p) return { value: null, gap: 'invalid-snapshot' };
  const plan: TodayPlan = {
    plan: id, revision, cleanup: { state: slot.archived ? 'archived' : 'visible', revision: slot.generation },
    title: p.title, sessionId: p.sessionId, directory: typeof p.directory === 'string' && p.directory.length <= 4096 ? p.directory : '', lifecycle: p.lifecycle, reportedAt: p.reportedAt,
    closed: null, finished: [], finishedCount: 0, finishedMore: 0, working: [], workingMore: 0, blocked: false, partial: false,
  };
  let gap: TodayGap | undefined;
  if (slot.at === null || order.latest >= start) {
    const day = finishedIn(db, source, slot, order, p, start, end, work);
    if (day === FULL) return FULL;
    plan.closed = day.closed;
    plan.partial = !!day.gap; gap = day.gap;
    const now = statuses(p);
    const rows = day.found.map((t): TodayFinished => {
      const current = now.get(t.id);
      return { ...t, title: current?.title ?? t.title, now: !current ? 'removed' : current.status === 'done' ? 'done' : current.status === 'skipped' ? 'skipped' : 'open' };
    });
    plan.finishedCount = rows.filter(t => t.now === 'done').length;
    plan.finished = rows;
  }
  // An archived plan is shown for closing that day only, whatever else it did.
  if (slot.archived && !plan.closed) return { value: null, gap };
  if (p.lifecycle === 'active' && !slot.archived) {
    plan.blocked = p.items.some(i => i.kind === 'task' && i.status === 'blocked');
    plan.working = lastReports(db, source, p, p.items.filter(i => i.kind === 'task' && i.status === 'working'));
  }
  fit(plan);
  return { value: plan.closed || plan.finished.length || plan.working.length || plan.blocked ? plan : null, gap };
}
/** Rows beyond the limits are counted, not sent. */
function fit(plan: TodayPlan) {
  const all = { finished: plan.finished.length, working: plan.working.length };
  let bytes = 0;
  const admit = <T>(rows: T[], most: number) => rows.slice(0, most).filter(row => (bytes += Buffer.byteLength(JSON.stringify(row)) + 1) <= L.planBytes);
  plan.working = admit(plan.working, L.working);
  plan.finished = admit(plan.finished, L.finished);
  plan.workingMore = all.working - plan.working.length;
  plan.finishedMore = all.finished - plan.finished.length;
}
const statuses = (p: Pick<PlanState, 'items'>): Statuses => new Map(p.items.filter(i => i.kind === 'task').map(i => [i.id, { title: i.title, status: i.status }]));

type Found = { id: string; title: string; at: string | null };
/**
 * Tasks whose last step to done lies inside the day, newest first, and whether the plan closed in it. Revision order decides;
 * the times only say where the day begins and ends, so a day is found by halving, however long the history is. Where the clock
 * was set back, every time is looked at, and a finish recorded outside the day is not the day's. A task that was reopened after
 * the day and finished again belongs to the day of that finish.
 */
function finishedIn(db: DatabaseSync, source: string, slot: Slot, order: Order, head: PlanState, start: string, end: string, work: Work): { found: Found[]; closed: { at: string } | null; gap?: TodayGap } | typeof FULL {
  const { id } = slot;
  const none = { found: [], closed: null };
  const report = db.prepare("SELECT json_extract(payload,'$.reportedAt') AS at, json_extract(payload,'$.itemIds') AS ids FROM contributions WHERE source=? AND plan=? AND revision=?");
  // A plan the person cancelled has no report for that revision, only its snapshot.
  const recorded = db.prepare("SELECT json_extract(snapshot,'$.reportedAt') AS at FROM revisions WHERE source=? AND plan=? AND revision=?");
  const timeOf = (revision: number) => {
    const at = (report.get(source, id, revision) ?? recorded.get(source, id, revision))?.at;
    return todayInstant(at) ? at : null;
  };
  /** The last revision before the instant, 0 for none, null when a needed one has no readable time. */
  const lastBefore = (instant: string, most: number) => {
    let low = 0, high = most;
    while (low < high) {
      const middle = Math.ceil((low + high) / 2), at = timeOf(middle);
      if (at === null) return null;
      if (at < instant) low = middle; else high = middle - 1;
    }
    return low;
  };
  /**
   * A report that names no task and left the structure alone, as an assignment, a document link or a closing does, changed no
   * task's state: a state is set by a report that names the task or by one that raises the structural revision. So the snapshots
   * before and after it need not be read. A revision without a report of its own is not trusted for this.
   */
  const structure = recordedStructure(db, source, id);
  const quiet = (revision: number, named: unknown) => {
    if (named !== '[]') return false;
    const own = structure(revision);
    return own !== null && own === structure(revision - 1);
  };
  const inDay = (at: string | null) => at !== null && at >= start && at < end;
  /** The revisions before the first and up to the last one of the day, for times in any order. */
  const bounds = (): [number | null, number | null] => {
    let first = 0, final = 0;
    for (let revision = 1; revision <= slot.revision; revision++) {
      const at = timeOf(revision);
      if (at === null) return [null, null];
      if (inDay(at)) { first ||= revision; final = revision; }
    }
    return first ? [first - 1, final] : [0, 0];
  };
  let before: number | null, last: number | null;
  if (order.forward) {
    last = slot.at !== null && slot.at < end ? slot.revision : lastBefore(end, slot.revision);
    before = last === null ? null : lastBefore(start, last);
  } else [before, last] = bounds();
  if (last === null || before === null) return { ...none, gap: 'missing-revision' };
  if (last === before) return none;
  const own: Work = { snapshots: 0, bytes: 0 };
  const read = (revision: number): { items: Statuses; lifecycle: Lifecycle } | TodayGap | typeof FULL => {
    if (revision === 0) return { items: new Map(), lifecycle: 'active' };
    if (revision === slot.revision) return { items: statuses(head), lifecycle: head.lifecycle };
    const row = db.prepare('SELECT octet_length(snapshot) AS bytes FROM revisions WHERE source=? AND plan=? AND revision=?').get(source, id, revision);
    if (!row) return 'missing-revision';
    const bytes = Number(row.bytes);
    if (own.snapshots >= L.snapshots || own.bytes + bytes > L.inputBytes / 2) return 'revision-bound';
    if (work.bytes + bytes > L.inputBytes) return FULL;
    for (const w of [own, work]) { w.snapshots++; w.bytes += bytes; }
    try {
      const p = JSON.parse(String(db.prepare('SELECT snapshot FROM revisions WHERE source=? AND plan=? AND revision=?').get(source, id, revision)!.snapshot)) as PlanState;
      if (p.id === id && p.sourceId === source && p.revision === revision && ['active', 'finished', 'cancelled', 'failed'].includes(p.lifecycle)
        && p.items.every(i => identifier(i.id) && typeof i.title === 'string' && i.title.length > 0 && i.title.length <= 512)) return { items: statuses(p), lifecycle: p.lifecycle };
    } catch { /* the fixed reason below */ }
    return 'invalid-snapshot';
  };
  // The state before the day first: with it, what the day finished is right even when the walk between is cut.
  const base = read(before), edge = read(last);
  if (base === FULL || edge === FULL) return FULL;
  if (typeof edge === 'string') return { ...none, gap: edge };
  // A closed plan takes no report but the one that reopens it, so the revision that closed it is its newest. An earlier closing was undone.
  const closedAt = head.lifecycle !== 'active' && last === slot.revision ? timeOf(last) : null;
  const closed = closedAt === null ? null : { at: closedAt };
  if (typeof base === 'string') return { found: [], closed, gap: base };
  const found = new Map<string, Found>(), settled = new Set<string>();
  let after = edge.items, gap: TodayGap | undefined;
  for (let revision = last; revision > before; revision--) {
    // A report that names tasks changed no other task. Nothing to learn from it once their last finish is known.
    const named = report.get(source, id, revision)?.ids;
    const ids: unknown = typeof named === 'string' ? JSON.parse(named) : [];
    if (Array.isArray(ids) && ids.length && ids.every(x => settled.has(String(x))) || quiet(revision, named)) continue;
    const earlier = revision - 1 === before ? base : read(revision - 1);
    if (earlier === FULL) return FULL;
    if (typeof earlier === 'string') { gap = earlier; break; }
    for (const [task, now] of after) {
      if (now.status !== 'done' || earlier.items.get(task)?.status === 'done' || settled.has(task)) continue;
      const at = timeOf(revision);
      settled.add(task);
      if (inDay(at)) found.set(task, { id: task, title: now.title, at });
    }
    after = earlier.items;
  }
  // Only where times go forward does everything between the two states belong to the day.
  if (gap && order.forward) for (const [task, now] of after) {
    if (now.status === 'done' && base.items.get(task)?.status !== 'done' && !settled.has(task)) found.set(task, { id: task, title: now.title, at: null });
  }
  // Reopened after its finish and finished again after the day: the last finish is the later one, and that day has it.
  const watched = new Set(found.keys()), isDone = (items: Statuses, task: string) => items.get(task)?.status === 'done';
  // One question for all reports after the day: of each, only whether it names a task that matters here.
  const later = watched.size && slot.revision > last + 1 ? new Map(db.prepare("SELECT revision, json_extract(payload,'$.itemIds') AS ids FROM contributions WHERE source=? AND plan=? AND revision>? AND revision<? ORDER BY revision DESC LIMIT ?")
    .all(source, id, last, slot.revision, L.later).map(row => [Number(row.revision), row.ids])) : new Map<number, unknown>();
  let next = statuses(head);
  for (let revision = slot.revision - 1; revision >= last && watched.size; revision--) {
    if (revision > last && slot.revision - revision > L.later) { gap ??= 'revision-bound'; break; }
    const named = revision === last ? undefined : later.get(revision), ids: unknown = typeof named === 'string' ? JSON.parse(named) : [];
    if (Array.isArray(ids) && ids.length && !ids.some(x => watched.has(String(x))) || quiet(revision, named)) continue;
    const at = revision === last ? edge : read(revision);
    if (at === FULL) return FULL;
    if (typeof at === 'string') { gap ??= at; break; }
    for (const task of watched) if (isDone(next, task) && !isDone(at.items, task)) { watched.delete(task); found.delete(task); }
    next = at.items;
  }
  return { found: [...found.values()], closed, gap };
}

/**
 * The last report that names each task. A later restructuring can set a state without naming the task, so a report from
 * before one proves nothing about the task's last report; then only the plan's own last report is known.
 */
function lastReports(db: DatabaseSync, source: string, p: PlanState, tasks: Item[]): TodayWorking[] {
  const found = new Map<string, Contribution>(), wanted = new Set(tasks.map(t => t.id));
  const structure = db.prepare("SELECT json_extract(snapshot,'$.structuralRevision') AS n FROM revisions WHERE source=? AND plan=? AND revision=?");
  if (wanted.size) for (const row of db.prepare('SELECT payload FROM contributions WHERE source=? AND plan=? ORDER BY revision DESC LIMIT ?').iterate(source, p.id, L.reports)) {
    const c = JSON.parse(String(row.payload)) as Contribution;
    if (!Array.isArray(c.itemIds) || !todayInstant(c.reportedAt)) continue;
    const named = c.itemIds.filter(id => wanted.has(id));
    if (!named.length) continue;
    // Every earlier report is older than that restructuring too.
    if (structure.get(source, p.id, c.revision)?.n !== p.structuralRevision) break;
    for (const id of named) { found.set(id, c); wanted.delete(id); }
    if (!wanted.size) break;
  }
  const session = (id: unknown) => identifier(id) ? id : null;
  return tasks.map(t => {
    const c = found.get(t.id);
    return c ? { id: t.id, title: t.title, at: c.reportedAt, sessionId: session(c.attributedSessionId), agent: c.mode === 'direct' && typeof c.reporterAgent === 'string' && c.reporterAgent.length <= 256 ? c.reporterAgent : null }
      : { id: t.id, title: t.title, at: null, sessionId: session(t.assigneeSessionId ?? t.reporterSessionId), agent: null };
  });
}

/** One bounded window over the bound source's plans, in ID order. Windows are observations, not one atomic census. */
export function today(store: Store, request: TodayRequest, clock = { now: () => new Date(), mono: () => performance.now() }): TodayWindow | TodayUnchanged {
  const { storeId, source, start, end } = request;
  need(identifier(storeId) && identifier(source) && validTodayRange(start, end) && (request.known === undefined || todayStamp(request.known) && request.cursor === undefined));
  // Reuses the Store's schema admission and its owner of the current read binding, with one bounded identity key.
  const binding = store.searchState(storeId, [{ source, plan: 'today-identity' }]).sourceBinding;
  need(binding.verified && binding.sourceId === source && request.binding.verified === true && request.binding.sourceId === source, 'conflict');
  const identity = hash([storeId, source, start, end]);
  const c: Cursor = request.cursor === undefined ? { v: 1, identity, after: '', skipped: 0, reasons: [] } : cursor(request.cursor, identity);
  const db = store.db, began = clock.mono();
  return store.read(() => {
    need(db.prepare('SELECT store_id FROM meta WHERE singleton=1').get()!.store_id === storeId && db.prepare('SELECT verified FROM sources WHERE id=?').get(source)?.verified === 1, 'conflict');
    const installed = cleanupInstalled(db);
    const slots = db.prepare(`SELECT p.id, p.revision, json_extract(c.payload,'$.reportedAt') AS at, c.revision IS NOT NULL AS reported, ${installed ? 'coalesce(s.generation,0) AS generation, s.state' : "0 AS generation, 'visible'"} AS state
      FROM plans p LEFT JOIN contributions c ON c.source=p.source AND c.plan=p.id AND c.revision=p.revision ${installed ? 'LEFT JOIN cleanup_state s ON s.source=p.source AND s.plan=p.id' : ''}
      WHERE p.source=? ORDER BY p.id LIMIT ?`).all(source, L.plans + 1).map((r): Slot => {
      const id = String(r.id), revision = Number(r.revision), generation = Number(r.generation);
      need(identifier(id) && count(revision, 1) && count(generation), 'corrupt');
      // Without a report the person cancelled the plan: the snapshot has the time.
      const at = r.reported ? r.at : db.prepare("SELECT json_extract(snapshot,'$.reportedAt') AS at FROM plans WHERE source=? AND id=?").get(source, id)!.at;
      return { id, revision, generation, archived: r.state === 'archived', at: todayInstant(at) ? at : null };
    });
    const more = slots.length > L.plans;
    if (more) slots.pop();
    const otherSources = !!db.prepare('SELECT 1 FROM plans WHERE source<>? LIMIT 1').get(source);
    const stamp = hash([identity, otherSources, more, slots.map(s => [s.id, pinOf(s)])]);
    const head = { protocolVersion: 2, schemaVersion: 2, planToday: PLAN_TODAY, storeId, sourceBinding: { sourceId: source, verified: true }, start, end, readAt: clock.now().toISOString(), stamp } as const;
    if (request.known === stamp) return { ...head, unchanged: true };
    // Only a plan with a task in progress or blocked has anything to say about now. The text is written by this store alone;
    // a match inside a title is impossible, because its quotes are escaped, and a group's status only costs one read.
    const busy = db.prepare(`SELECT instr(snapshot,'"lifecycle":"active"')>0 AND (instr(snapshot,'"status":"working"')>0 OR instr(snapshot,'"status":"blocked"')>0) AS busy FROM plans WHERE source=? AND id=?`);
    const day = dayMemory(identity);
    const plans: TodayPlan[] = [], work: Work = { snapshots: 0, bytes: 0 };
    let planSlots = 0, bytes = 0, exhausted = true;
    for (const slot of slots) {
      if (slot.id <= c.after) continue;
      if (planSlots >= L.planSlots || planSlots > 0 && clock.mono() - began > L.milliseconds) { exhausted = false; break; }
      const pin = pinOf(slot);
      let outcome: Outcome | undefined = day.get(slot.id, pin);
      if (!outcome) {
        const order = orderOf(db, storeId, source, slot);
        const relevant = slot.at === null || order.latest >= start || !slot.archived && busy.get(source, slot.id)!.busy === 1;
        const worked = relevant ? planDay(db, source, slot, order, start, end, work) : { value: null };
        if (worked === FULL) { exhausted = false; break; }
        outcome = worked;
        day.set(slot.id, pin, outcome);
      }
      if (outcome.value) {
        const size = Buffer.byteLength(JSON.stringify(outcome.value)) + 1;
        if (plans.length && bytes + size > L.responseBytes - 8 * 1024) { exhausted = false; break; }
        bytes += size; plans.push(outcome.value);
      }
      if (outcome.gap) { c.skipped++; if (!c.reasons.includes(outcome.gap)) c.reasons.push(outcome.gap); }
      planSlots++; c.after = slot.id;
    }
    if (exhausted && more && !c.reasons.includes('plan-bound')) c.reasons.push('plan-bound');
    return {
      ...head, plans, otherSources, nextCursor: exhausted ? null : Buffer.from(JSON.stringify(c)).toString('base64url'),
      coverage: { complete: exhausted && !c.reasons.length, exhausted, skippedRecords: c.skipped, reasons: c.reasons },
      work: { planSlots, snapshots: work.snapshots, inputBytes: work.bytes },
    };
  });
}
