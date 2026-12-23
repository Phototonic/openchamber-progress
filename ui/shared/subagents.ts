// Sub-agent roster: what each child ran (host facts), what it claimed (its own optional handoff) and
// what the plan accepted (explicitly reported task status), kept apart. Pure functions over the run
// read (runs.ts), the host census (census.ts) and the plan detail in scope.
// - a plan in scope is required: without one there is no roster, count or prompt at all
// - only running/waiting and task-linked children are featured; the rest is counted and paged
// - times are real host times (event, end, idle, last update); never when this window received them
// - Running never decays with time: only a host terminal event or a different host activity changes it
// - a finished run is not a finished task, and a claim is not acceptance
import type { RunRow } from '../../shared/subagent-runs.ts';
import { currentFor, isComplete, observe, type Census, type ObservedRow, type PlanFacts } from './census.ts';
import type { ItemStatus, PlanView } from './model.ts';
import type { RunsPanel } from './runs.ts';
import type { InterfaceLanguage } from './i18n.ts';
import { formatCount } from './format.ts';
import { sessionFallback, type SessionSource } from './live.ts';

const russianCountWord = (count: number, partial: boolean, one: string, few: string, many: string) => {
  const form = partial ? 'many' : new Intl.PluralRules('ru').select(count);
  return form === 'one' ? one : form === 'few' ? few : many;
};
const COPY = {
  en: {
    reasons: { user: 'stopped by the user', shutdown: 'the host shut down', superseded: 'replaced by a newer run', inactivity: 'inactive too long', unknown: 'reason not recorded' },
    activity: { running: 'Running', retrying: 'Retrying', 'waiting-permission': 'Waiting for permission', 'waiting-question': 'Waiting for an answer', idle: 'Idle', unknown: 'State unknown' },
    turnFailed: 'Turn failed', turnEnded: 'Turn ended', finished: 'Finished', failed: 'Failed',
    failure: (code: string) => `Failed: ${code}`, interrupted: (reason: string) => `Interrupted: ${reason}`,
    updated: 'last updated ', started: 'started ', dispatched: 'request sent ', idle: 'Idle now; outcome unknown', running: 'Running', outcome: 'Outcome unknown',
    replaced: 'Replaced by a newer record', pending: 'Launch requested; not confirmed yet', dispatchFailed: 'Launch request failed before a run was confirmed', unconfirmed: 'Not confirmed by the host', noOutcome: 'Outcome unknown',
    unavailable: 'Current activity unavailable', subagent: 'Sub-agent',
    summary: { waiting: n => `${n} waiting for you`, running: n => `${n} running`, finished: n => `${n} finished`, failed: n => `${n} failed`, interrupted: n => `${n} interrupted`, unknown: n => `${n} unknown` },
  },
  ru: {
    reasons: { user: 'остановлен пользователем', shutdown: 'хост завершил работу', superseded: 'заменён новым запуском', inactivity: 'слишком долгая неактивность', unknown: 'причина не записана' },
    activity: { running: 'Выполняется', retrying: 'Повторная попытка', 'waiting-permission': 'Ожидает разрешения', 'waiting-question': 'Ожидает ответа', idle: 'Бездействует', unknown: 'Состояние неизвестно' },
    turnFailed: 'Ход завершился с ошибкой', turnEnded: 'Ход завершён', finished: 'Завершён', failed: 'Ошибка',
    failure: (code: string) => `Ошибка: ${code}`, interrupted: (reason: string) => `Прерван: ${reason}`,
    updated: 'обновлён ', started: 'начат ', dispatched: 'запрос отправлен ', idle: 'Сейчас бездействует; результат неизвестен', running: 'Выполняется', outcome: 'Результат неизвестен',
    replaced: 'Заменён более новой записью', pending: 'Запуск запрошен; ещё не подтверждён', dispatchFailed: 'Ошибка запроса до подтверждения запуска', unconfirmed: 'Не подтверждён хостом', noOutcome: 'Результат неизвестен',
    unavailable: 'Текущая активность недоступна', subagent: 'Субагент',
    summary: {
      waiting: (n, count, partial) => `${n} ${russianCountWord(count, partial, 'ждёт вас', 'ждут вас', 'ждут вас')}`,
      running: (n, count, partial) => `${n} ${russianCountWord(count, partial, 'выполняется', 'выполняются', 'выполняются')}`,
      finished: (n, count, partial) => `${n} ${russianCountWord(count, partial, 'завершён', 'завершены', 'завершено')}`,
      failed: n => `${n} с ошибкой`,
      interrupted: (n, count, partial) => `${n} ${russianCountWord(count, partial, 'прерван', 'прерваны', 'прервано')}`,
      unknown: n => `${n} с неизвестным результатом`,
    },
  },
  'zh-CN': {
    reasons: { user: '由用户停止', shutdown: '宿主关闭', superseded: '被较新的运行取代', inactivity: '长时间无活动', unknown: '未记录原因' },
    activity: { running: '运行中', retrying: '正在重试', 'waiting-permission': '等待授权', 'waiting-question': '等待回答', idle: '空闲', unknown: '状态未知' },
    turnFailed: '轮次失败', turnEnded: '轮次结束', finished: '已结束', failed: '失败',
    failure: (code: string) => `失败：${code}`, interrupted: (reason: string) => `已中断：${reason}`,
    updated: '上次更新于 ', started: '开始于 ', dispatched: '请求发送于 ', idle: '当前空闲，结果未知', running: '运行中', outcome: '结果未知',
    replaced: '已由较新的记录取代', pending: '已请求启动，尚未确认', dispatchFailed: '运行确认前启动请求失败', unconfirmed: '宿主尚未确认', noOutcome: '结果未知',
    unavailable: '当前活动不可用', subagent: '子智能体',
    summary: { waiting: n => `${n} 个等待你处理`, running: n => `${n} 个运行中`, finished: n => `${n} 个已结束`, failed: n => `${n} 个失败`, interrupted: n => `${n} 个已中断`, unknown: n => `${n} 个结果未知` },
  },
} satisfies Record<InterfaceLanguage, {
  reasons: Record<NonNullable<RunRow['ran']['interruptionReason']>, string>; activity: Record<ObservedRow['activity'], string>;
  turnFailed: string; turnEnded: string; finished: string; failed: string; failure: (code: string) => string; interrupted: (reason: string) => string;
  updated: string; started: string; dispatched: string; idle: string; running: string; outcome: string;
  replaced: string; pending: string; dispatchFailed: string; unconfirmed: string; noOutcome: string; unavailable: string; subagent: string;
  summary: Record<SummaryPart['kind'], (number: string, count: number, partial: boolean) => string>;
}>;

export const subagentQuantity = (count: number, partial: boolean, language: InterfaceLanguage) =>
  `${language === 'en' ? String(count) : formatCount(count, language)}${partial ? '+' : ''}`;
function observationLabel(r: ObservedRow, language: InterfaceLanguage): string {
  const c = COPY[language];
  return r.activity === 'idle' && r.outcome === 'failed' ? c.turnFailed : r.activity === 'idle' && r.outcome === 'completed' ? c.turnEnded : c.activity[r.activity];
}

export type RosterSurface = 'panel' | 'status' | 'page';
export type RanKind = 'active' | 'waiting' | 'idle' | 'finished' | 'failed' | 'interrupted' | 'unknown';
/**
 * The one state chip a sub-agent card shows (presentation only; never a count, rank or selection
 * input). Language-neutral: the view words it. A pending, unconfirmed or failed launch shares the
 * `unknown` kind with an unknown outcome, and so does a replaced run, so only the chip tells them apart.
 */
export type SubagentChip = 'waiting' | 'running' | 'failed' | 'interrupted' | 'finished' | 'idle' | 'unconfirmed' | 'replaced' | 'unknown';
/** What a Ran time is: a proven start, a launch request, a recorded end or a last update. */
export type RanTimeKind = 'start' | 'request' | 'end' | 'update';
export interface Ran {
  kind: RanKind;
  /** The card's chip for this recorded or host-listed run; the host's `now` word overrides it (`entryChip`). */
  chip: SubagentChip;
  label: string;
  /** Present only for a recorded Running run absent from a complete current host census. */
  notSeen?: boolean;
  /** Real host time this label refers to (ms), with how to say it and what it is; null when none is known. */
  time: { at: number; prefix: string; kind: RanTimeKind } | null;
  /** Proven execution duration (start → end), or dispatch → end when only that is known. */
  duration: { ms: number; fromDispatch: boolean } | null;
  /** Where the fact comes from, for the label's tooltip. */
  source: 'event' | 'dispatch' | 'history' | 'host';
}
export interface AcceptedTask { id: string; title: string | null; status: ItemStatus }
export interface SubagentEntry {
  key: string;
  runId: string | null;
  sessionId: string | null;
  title: string;
  /** Set only when the title was generated from the session ID, never for literal titles. */
  titleSuffix?: string;
  agent: string | null;
  depth: number;
  parentTitle: string | null;
  parentTitleSuffix?: string;
  ran: Ran;
  /**
   * The host's current activity when it contradicts a finished latest run: the child is working again
   * (resumed outside a recorded dispatch). The recorded run is never rewritten by it.
   */
  now: { kind: 'active' | 'waiting'; label: string } | null;
  claimed: RunRow['claimed'];
  accepted: { tasks: AcceptedTask[]; omitted: number } | null;
  /** Dispatched while this plan was the parent's only open plan: context, never assignment. */
  duringPlan: boolean;
  historical: boolean;
  /** Presentation only: this run row does not carry the child's task facts (they belong to its
   * latest run), so its link to the plan is not known from this row. */
  tasksElsewhere?: boolean;
  openable: boolean;
  /** Set only while this card shows its child running and the host says so now: whose latest tool call it may show. */
  running?: SessionSource | null;
}
export interface SummaryPart { kind: 'waiting' | 'running' | 'finished' | 'failed' | 'interrupted' | 'unknown'; count: number; partial: boolean; text: string }
export type RosterNote =
  | { kind: 'runs-unavailable' } | { kind: 'runs-error' } | { kind: 'capture-off' }
  | { kind: 'capture-loss'; lastLossAt: number | null; dateKind: 'known' | 'migrated-unknown' | 'legacy-unknown'; attention: boolean; canDismiss: boolean }
  | { kind: 'history-loading' } | { kind: 'history-partial'; token: string | null } | { kind: 'history-failed'; token: string | null }
  | { kind: 'history-off' } | { kind: 'history-unavailable' } | { kind: 'history-request-failed' } | { kind: 'traversal-limit' } | { kind: 'host-gaps' } | { kind: 'host-truncated' } | { kind: 'host-activity-unavailable' };
export interface Roster {
  /** Featured rows: running/waiting first, then task-linked, bounded per surface. */
  featured: SubagentEntry[];
  /** Everything else loaded so far, in order; the disclosure pages through it. */
  earlier: SubagentEntry[];
  /** Earlier rows known to exist (loaded or not). */
  earlierTotal: number;
  summary: SummaryPart[];
  /**
   * Current activity (running, waiting) may be undercounted: the same qualification its parts carry,
   * kept for a zero, which has no part. Rail and board then say "None seen running", never "0+".
   */
  livePartial: boolean;
  /** The counts cover recorded runs; `false` when the read is unavailable and only host rows are counted. */
  recorded: boolean;
  /** History reconciliation is still running or incomplete, so counts may grow. */
  soFar: boolean;
  /**
   * The host census hit a row, record or depth limit (census.ts), so host-listed children beyond it
   * are not checked: host-only counts and current activity are not complete.
   */
  hostTruncated: boolean;
  notes: RosterNote[];
  canPage: boolean;
}

/**
 * The host transition sequence current when this window first displayed one execution (keyed by
 * run + start or end event). Only host transitions numbered after it are evidence about that
 * execution. Bounded; a forgotten key is re-taken at the current sequence (stricter, never looser).
 */
export class ExecutionBaselines {
  private readonly at = new Map<string, number>();
  baseline(key: string, current: number) {
    let v = this.at.get(key);
    if (v === undefined) { v = current; this.at.set(key, v); if (this.at.size > 2048) this.at.delete(this.at.keys().next().value!); }
    return v;
  }
}

export interface RosterInput {
  surface: RosterSurface;
  /** The plan in scope; null hides the section entirely. */
  plan: PlanView | null;
  facts: PlanFacts;
  /** Host census of the root (selected session, or the page plan's coordinator). */
  census: Census;
  runs: RunsPanel | null;
  verified: boolean;
  /** Rail/Work Status: the session already open here gets no Open button. */
  currentSession: string | null;
  /** The live workspace's current host transition sequence (LiveSnapshot.seq). */
  liveSeq?: number;
}

/** Featured rows before the rest is folded into the disclosure. */
export const FEATURED: Record<RosterSurface, number> = { panel: 6, status: 3, page: 10 };
/** Earlier rows per disclosure step. */
export const EARLIER_STEP: Record<RosterSurface, number> = { panel: 10, status: 5, page: 20 };

const shortId = (id: string) => `…${id.slice(-6)}`;

/** Ran from a recorded run, refined only by the host's current activity for a still-open run. */
/**
 * `idleAfterStart`: the host was seen going active → idle after this window first displayed this
 * execution's start (rosterFor). Without it an idle snapshot may belong to an earlier execution.
 */
export function ranOf(row: RunRow, host: ObservedRow | null, evidence: { idleAfterStart?: boolean } = {}, language: InterfaceLanguage = 'en'): Ran {
  const c = COPY[language];
  const r = row.ran;
  const historical = row.kind === 'historical-session';
  const source: Ran['source'] = r.provenance === 'native-event' ? 'event' : r.provenance === 'native-session' ? 'history' : 'dispatch';
  const updated = { at: r.updatedAt, prefix: c.updated, kind: 'update' as const };
  const end = (label: string, kind: RanKind, chip: SubagentChip): Ran => {
    const start = r.startedAt ?? (historical ? null : row.dispatch?.at ?? null);
    const duration = r.endedAt !== null && start !== null && r.endedAt >= start ? { ms: r.endedAt - start, fromDispatch: r.startedAt === null } : null;
    return { kind, chip, label, time: r.endedAt !== null ? { at: r.endedAt, prefix: '', kind: 'end' } : updated, duration, source };
  };
  if (r.state === 'succeeded') return end(c.finished, 'finished', 'finished');
  if (r.state === 'failed') return end(r.errorType && r.errorType !== 'unknown' ? c.failure(r.errorType) : c.failed, 'failed', 'failed');
  if (r.state === 'interrupted') return end(c.interrupted(c.reasons[r.interruptionReason ?? 'unknown']), 'interrupted', 'interrupted');
  // Open run (or no outcome yet): the host's current activity may say more, never less.
  const o = host ? observe(host) : null;
  const started = r.startedAt !== null ? { at: r.startedAt, prefix: c.started, kind: 'start' as const } : row.dispatch ? { at: row.dispatch.at, prefix: c.dispatched, kind: 'request' as const } : null;
  // Its end was never recorded and a later record of the same child stands for it: not live, no outcome claimed.
  if (r.state === 'running' && row.superseded) return { kind: 'unknown', chip: 'replaced', label: c.replaced, time: started, duration: null, source };
  if (o?.kind === 'waiting') return { kind: 'waiting', chip: 'waiting', label: observationLabel(host!, language), time: started, duration: null, source: 'host' };
  if (r.state === 'running') {
    // An idle/completed snapshot alone may be the cached result of the child's previous execution:
    // only an active → idle change seen after this execution's start is newer evidence. It updates
    // the word, not the outcome: no end time, no success.
    if (evidence.idleAfterStart && o && (o.kind === 'idle' || o.kind === 'ended' || o.kind === 'failed')) return { kind: 'idle', chip: 'idle', label: c.idle, time: started, duration: null, source: 'host' };
    return { kind: 'active', chip: 'running', label: c.running, time: started, duration: null, source };
  }
  if (o?.kind === 'active') return { kind: 'active', chip: 'running', label: observationLabel(host!, language), time: started, duration: null, source: 'host' };
  if (historical) return { kind: 'unknown', chip: 'unknown', label: c.outcome, time: updated, duration: null, source };
  // A launch that is requested, not confirmed by the host, or whose request failed before a run was
  // confirmed is "Not confirmed"; only an outcome nobody reported is "Unknown".
  const launch = r.dispatchState === 'pending' || r.dispatchState === 'failed-unconfirmed' || r.dispatchState === 'unconfirmed';
  const label = r.dispatchState === 'pending' ? c.pending : r.dispatchState === 'failed-unconfirmed' ? c.dispatchFailed : r.dispatchState === 'unconfirmed' ? c.unconfirmed : c.noOutcome;
  return { kind: 'unknown', chip: launch ? 'unconfirmed' : 'unknown', label, time: started, duration: null, source };
}

/** Ran for a child the host lists now but no run record covers. No time: only the host's word. */
export function hostRan(r: ObservedRow, language: InterfaceLanguage = 'en'): Ran {
  const o = observe(r);
  const kind: RanKind = o.kind === 'active' ? 'active' : o.kind === 'waiting' ? 'waiting' : o.kind === 'unknown' ? 'unknown' : 'idle';
  // A turn that ended or failed is not a recorded outcome: the chip stays Idle.
  const chip: SubagentChip = kind === 'active' ? 'running' : kind === 'waiting' ? 'waiting' : kind === 'unknown' ? 'unknown' : 'idle';
  return { kind, chip, label: observationLabel(r, language), time: null, duration: null, source: 'host' };
}

const taskTitles = (facts: PlanFacts) => new Map(facts.kind === 'complete' ? facts.detail.items.map((i) => [i.id, i.title] as const) : []);

/** Task facts belong to the child, so only its latest run (or its host-only row) carries them. */
function acceptedOf(row: RunRow | null, sessionId: string | null, plan: PlanView, facts: PlanFacts): SubagentEntry['accepted'] {
  const titles = taskTitles(facts);
  if (row?.accepted && row.accepted.plan === plan.id) {
    if (!row.accepted.items.length && !row.accepted.omittedItems) return null;
    return { tasks: row.accepted.items.map((i) => ({ id: i.id, title: titles.get(i.id) ?? null, status: i.status })), omitted: row.accepted.omittedItems };
  }
  // Explicitly reported task facts of the plan shown, from its complete current-revision detail.
  if (!sessionId || facts.kind !== 'complete') return null;
  const tasks = facts.detail.items.filter((i) => i.kind === 'task' && i.assigneeSessionId === sessionId);
  return tasks.length ? { tasks: tasks.map((i) => ({ id: i.id, title: i.title, status: i.status })), omitted: 0 } : null;
}

const liveKind = (e: SubagentEntry) => e.now?.kind ?? (e.ran.kind === 'active' || e.ran.kind === 'waiting' ? e.ran.kind : null);
/** The host shows this sub-agent waiting for a permission or an answer now. */
export const waitsNow = (e: SubagentEntry) => liveKind(e) === 'waiting';
const featuredKind = (e: SubagentEntry) => liveKind(e) !== null || (e.ran.kind === 'idle' && e.runId !== null);
const rank = (e: SubagentEntry) => (waitsNow(e) ? 0 : featuredKind(e) ? 1 : 2);
const when = (e: SubagentEntry) => e.ran.time?.at ?? 0;

/** Loaded winners only. Missing, conflicting or unloaded global marks prove no latest child. */
export function latestChildRuns(runRows: readonly RunRow[]): Map<string, RunRow> {
  const evidence = (r: RunRow): number[] => r.dispatch ? [1, r.ran.startedAt ?? r.dispatch.at, r.dispatch.at, r.ran.sequence ?? -1] : [0, r.ran.endedAt ?? r.ran.updatedAt, 0, -1];
  const newer = (a: RunRow, b: RunRow) => { const x = evidence(a), y = evidence(b); for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i] - y[i]; return 0; };
  const byChild = new Map<string, RunRow[]>();
  for (const r of runRows) if (r.childSessionId) byChild.set(r.childSessionId, [...(byChild.get(r.childSessionId) ?? []), r]);
  const latest = new Map<string, RunRow>();
  for (const [child, rows] of byChild) {
    if (rows.some(r => typeof r.latestForChild !== 'boolean')) continue;
    const marked = rows.filter(r => r.latestForChild);
    if (marked.length !== 1 || marked[0].superseded) continue;
    // A session summary outranks dispatches only where it replaced an open one, and only those that started before its end.
    const summary = !marked[0].dispatch && rows.some(r => r.superseded) ? marked[0] : null;
    if (rows.some(r => r !== marked[0] && !r.superseded && (summary ? (r.ran.startedAt ?? r.dispatch?.at ?? 0) > (summary.ran.endedAt ?? 0) : newer(r, marked[0]) > 0))) continue;
    latest.set(child, marked[0]);
  }
  return latest;
}

/**
 * The chip a card shows: the host's current word after a recorded end (running or waiting again)
 * replaces the recorded run's chip; the recorded run itself is unchanged.
 */
export const entryChip = (e: Pick<SubagentEntry, 'ran' | 'now'>): SubagentChip => e.now ? (e.now.kind === 'waiting' ? 'waiting' : 'running') : e.ran.chip;

/** Same execution/coverage qualification for roster words and map proof; no receipt-age heuristic. */
export function runActivity(r: RunRow, h: ObservedRow | null, baselines: ExecutionBaselines | null, seq: number, language: InterfaceLanguage = 'en') {
  const ended = r.ran.state === 'succeeded' || r.ran.state === 'failed' || r.ran.state === 'interrupted';
  const execution = `${r.id}|${ended ? 'end' : 'start'}|${(ended ? r.ran.endedAt : r.ran.startedAt) ?? 'none'}|${r.ran.eventId ?? 'none'}`;
  const after = (mark: number | undefined) => !!baselines && baselines.baseline(execution, seq) < (mark ?? -1);
  const ran = ranOf(r, h, { idleAfterStart: r.ran.state === 'running' && after(h?.idleSeq) }, language);
  const resumed = ended && after(h?.activeSeq), o = h ? observe(h) : null;
  const now = resumed && o && (o.kind === 'active' || o.kind === 'waiting') ? { kind: o.kind, label: observationLabel(h!, language) } : null;
  return { ran, now };
}

/** The roster of one root with a plan in scope, or null: nothing to show on this surface. */
export function rosterFor(v: RosterInput, language: InterfaceLanguage = 'en'): Roster | null {
  const c = COPY[language];
  if (!v.plan || !v.verified) return null;
  const plan = v.plan;
  const runs = v.runs;
  const runRows = runs?.state === 'ready' ? [...runs.featured, ...runs.more] : [];
  const featuredIds = new Set(runs?.state === 'ready' ? runs.featured.map((r) => r.id) : []);
  const census = v.census.state === 'ready' ? v.census : null;
  // Identity (titles, depth, navigation) may come from retained rows; current activity may not.
  // While the stream reloads or its directory coverage is incomplete, every host word (waiting,
  // idle now, running again, host-only running) is withheld; recorded run facts stand as they are.
  const listed = new Map((census?.rows ?? []).map((r) => [r.id, r] as const));
  const current = currentFor(v.census);
  const host = current ? listed : new Map<string, ObservedRow>();
  const titles = new Map<string, string>([...(census ? [[census.root.id, census.root.title] as const] : []), ...(census?.rows ?? []).map((r) => [r.id, r.title] as const)]);
  for (const r of runRows) if (r.childSessionId && r.description && !titles.has(r.childSessionId)) titles.set(r.childSessionId, r.description);
  const rootId = census?.rootId ?? null;
  // Host activity, task facts and "running again" belong to the child's latest run only. The service
  // marks it (`latestForChild`) across the full retained scope, so a newer record on an unloaded page
  // still counts. Its order, mirrored here only as a consistency check: any dispatch record outranks a
  // historical session summary (whose update time is session-wide metadata, not an execution);
  // between dispatches the proven start (else the dispatch time), then the dispatch time, then the
  // native sequence. When the marked row is not loaded, the mark is missing (older service) or the
  // marks disagree, no loaded row of that child gets any per-child refinement: none is guessed.
  const byChild = new Map<string, RunRow[]>();
  for (const r of runRows) if (r.childSessionId) byChild.set(r.childSessionId, [...(byChild.get(r.childSessionId) ?? []), r]);
  const latest = latestChildRuns(runRows);
  // Only a child ID on the record correlates a run with a host session. A dispatch without one
  // and a new host child stay separate rows, however likely they look like the same work. A child
  // with any loaded record is recorded, never also a host-only row.
  const covered = new Set(byChild.keys());
  // Execution-scoped evidence: a host transition counts for an execution only if numbered after the
  // sequence current when this window first displayed that execution's start (or its end). Without
  // baselines nothing qualifies.
  const baselines = runs?.baselines ?? null, seq = v.liveSeq ?? 0;
  const openable = (id: string | null) => !!id && listed.has(id) && id !== v.currentSession;
  const parentLabel = (id: string | null) => {
    if (!id) return { parentTitle: null };
    const title = titles.get(id);
    if (title) return { parentTitle: title };
    const parentTitleSuffix = shortId(id);
    return { parentTitle: sessionFallback(parentTitleSuffix, language), parentTitleSuffix };
  };
  const runningNow = (h: ObservedRow | null, shown: string | undefined): SessionSource | null =>
    census && h?.activity === 'running' && !h.archived && shown === 'active' ? { project: census.project.id, session: h.id } : null;
  const entries: SubagentEntry[] = runRows.map((r) => {
    const sessionId = r.childSessionId;
    const isLatest = !!sessionId && latest.get(sessionId) === r;
    const h = isLatest ? host.get(sessionId!) ?? null : null;
    const nested = r.parentSessionId !== rootId && r.parentSessionId !== v.currentSession;
    // Take the baseline at first display, with or without host data yet.
    // "Again" needs an idle → active change seen after the terminal fact: a still-cached Running
    // snapshot of the same execution is not a resume and is not shown or counted.
    const { ran, now } = runActivity(r, h, baselines, seq, language);
    if (r.ran.state === 'running' && !r.superseded && sessionId && current && isComplete(v.census) && !listed.has(sessionId)) ran.notSeen = true;
    const name = r.description || (sessionId ? titles.get(sessionId) : null) || r.agent;
    const titleSuffix = !name && sessionId ? shortId(sessionId) : undefined;
    return {
      key: r.id, runId: r.id, sessionId, title: name || (titleSuffix ? sessionFallback(titleSuffix, language) : c.subagent), titleSuffix,
      agent: r.agent, depth: (sessionId ? listed.get(sessionId)?.depth : undefined) ?? (nested ? 2 : 1), ...parentLabel(nested ? r.parentSessionId : null),
      ran, now, claimed: r.claimed, accepted: isLatest || !sessionId ? acceptedOf(r, sessionId, plan, v.facts) : null, tasksElsewhere: !(isLatest || !sessionId), duringPlan: r.planContext?.plan === plan.id,
      historical: r.kind === 'historical-session', openable: v.verified && openable(sessionId), running: runningNow(h, now?.kind ?? ran.kind),
    };
  });
  // Children the host lists now without a run record: only when they are active, waiting, or hold
  // explicitly reported tasks of this plan. Idle unlinked ones are history the run read owns.
  const hostOnly: SubagentEntry[] = [];
  for (const h of listed.values()) {
    if (covered.has(h.id)) continue;
    const accepted = acceptedOf(null, h.id, plan, v.facts);
    // Without current coverage only a task-linked child keeps its row, and without a current word.
    const ran: Ran = current ? hostRan(h, language) : { kind: 'unknown', chip: 'unknown', label: c.unavailable, time: null, duration: null, source: 'host' };
    if (ran.kind !== 'active' && ran.kind !== 'waiting' && !accepted) continue;
    const name = h.title.trim();
    const titleSuffix = name ? undefined : shortId(h.id);
    hostOnly.push({ key: `host-${h.id}`, runId: null, sessionId: h.id, title: titleSuffix ? sessionFallback(titleSuffix, language) : name, titleSuffix, agent: null, depth: h.depth,
      ...parentLabel(h.depth > 1 ? h.parentId : null), ran, now: null, claimed: null, accepted, duringPlan: false, historical: false, openable: v.verified && openable(h.id), running: current ? runningNow(h, ran.kind) : null });
  }
  // Featured: from the first useful page or the host now; later pages stay in the earlier list.
  const candidates = [...entries.filter((e) => e.runId && featuredIds.has(e.runId)), ...hostOnly];
  const lead = candidates.filter((e) => featuredKind(e) || e.accepted).sort((a, b) => rank(a) - rank(b) || when(b) - when(a));
  const cap = FEATURED[v.surface];
  const featured = lead.slice(0, cap);
  const shown = new Set(featured.map((e) => e.key));
  const earlier = [...lead.slice(cap), ...entries.filter((e) => !shown.has(e.key) && !lead.includes(e))];

  const read = runs?.state === 'ready' ? runs.read : null;
  const unpagedChildren = !!read && read.counts.children > covered.size;
  const recordedRunning = new Set(runRows.filter((r) => r.ran.state === 'running' && !r.superseded).map((r) => r.id));
  const waiting = [...entries, ...hostOnly].filter(waitsNow);
  const activeHost = [...entries, ...hostOnly].filter((e) => liveKind(e) === 'active' &&
    (e.runId === null ? !unpagedChildren : !recordedRunning.has(e.runId)));
  const pendingShown = [...entries].filter((e) => (e.ran.kind === 'active' || e.ran.kind === 'waiting') && runRows.find((r) => r.id === e.runId)?.ran.state === 'unknown').length;
  const summary: SummaryPart[] = [];
  // Current activity and recorded history have independent coverage. A history gap cannot
  // hide a currently active child when the host and every recorded child are fully loaded. A
  // truncated run traversal limits the recorded counts themselves, so it still qualifies them.
  const livePartial = !isComplete(v.census) || unpagedChildren || !!read && read.coverage.reasons.includes('traversal-limit');
  const add = (kind: SummaryPart['kind'], count: number) => {
    const partial = kind === 'waiting' || kind === 'running'
      ? livePartial
      : !!read && (!read.coverage.complete || read.capture.loss || read.recovery.state !== 'complete' || !!runs?.reconciling);
    if (count > 0) summary.push({ kind, count, partial, text: c.summary[kind](subagentQuantity(count, partial, language), count, partial) });
  };
  add('waiting', waiting.length);
  // Never fewer running than the Running rows shown. A host-listed child that may be an unpaged
  // recorded child adds to no count, but if it shows as Running, the line must not say nothing is
  // running above it. This is a floor, not an addition: never counted twice, always qualified then.
  const runningShown = [...featured, ...earlier].filter((e) => liveKind(e) === 'active').length;
  if (read) {
    // Waiting takes precedence over a recorded Running fact. An unmatched waiting child may
    // already be in the unpaged running total: allow for that overlap without subtracting a
    // known, unrelated running record. The result remains a lower bound until coverage is complete.
    const waitingRecorded = waiting.filter((e) => e.runId !== null && recordedRunning.has(e.runId)).length;
    const waitingUnmatched = waiting.filter((e) => e.runId === null).length;
    const waitingUnpaged = unpagedChildren ? Math.min(waitingUnmatched, Math.max(0, read.counts.running - recordedRunning.size)) : 0;
    const running = Math.max(runningShown, read.counts.running - waitingRecorded - waitingUnpaged + activeHost.length);
    add('running', running);
    add('finished', read.counts.succeeded);
    add('failed', read.counts.failed);
    add('interrupted', read.counts.interrupted);
    const unknown = Math.max(0, read.counts.unknown - pendingShown);
    add('unknown', unknown);
  } else {
    add('running', activeHost.length);
  }

  const notes: RosterNote[] = [];
  if (!runs || runs.state === 'unavailable' || read?.availability === 'unavailable') notes.push({ kind: 'runs-unavailable' });
  else if (runs.state === 'error' || runs.failure) notes.push({ kind: 'runs-error' });
  if (read) {
    if (!read.capture.enabled) notes.push({ kind: 'capture-off' });
    if (read.capture.loss) {
      const notice = read.capture.lossNotice;
      notes.push({ kind: 'capture-loss', lastLossAt: notice?.lastLossAt ?? null,
        dateKind: notice ? notice.lastLossAt === null ? 'migrated-unknown' : 'known' : 'legacy-unknown',
        attention: notice?.attention ?? false, canDismiss: read.runFormat === 2 && !!notice?.attention });
    }
    const rec = read.recovery;
    if (rec.state === 'pending' || rec.state === 'running' || runs?.reconciling) notes.push({ kind: 'history-loading' });
    else if (rec.state === 'partial') notes.push({ kind: 'history-partial', token: rec.token });
    else if (rec.state === 'failed') notes.push(rec.reason === 'capture-disabled' ? { kind: 'history-off' } : { kind: 'history-failed', token: rec.token });
    else if (rec.state === 'not-requested' && !read.capture.enabled) notes.push({ kind: 'history-off' });
    else if (rec.state === 'not-requested' && runs?.historyRequestFailed) notes.push({ kind: 'history-request-failed' });
    else if (rec.state === 'unavailable') notes.push({ kind: 'history-unavailable' });
    if (read.coverage.reasons.includes('traversal-limit')) notes.push({ kind: 'traversal-limit' });
  }
  if (census && census.gaps.some((g) => g === 'conflict' || g === 'cycle')) notes.push({ kind: 'host-gaps' });
  // Census order is stable (creation time, then ID), so which children fall past a limit never depends
  // on activity; the truncation is disclosed instead, only when a limit is actually hit.
  const hostTruncated = !!census && census.gaps.some((g) => g === 'rows' || g === 'records' || g === 'depth');
  if (hostTruncated) notes.push({ kind: 'host-truncated' });
  // Disclosed only when the gate withheld something: retained rows that would have shown a current word.
  if (census && !current && [...listed.values()].some((r) => { const k = observe(r).kind; return k === 'active' || k === 'waiting' || r.idleSeq !== undefined; })) notes.push({ kind: 'host-activity-unavailable' });

  const total = read ? read.counts.runs + read.counts.historicalSessions : 0;
  const featuredRuns = featured.filter((e) => e.runId).length;
  const earlierTotal = read ? Math.max(earlier.length, total - featuredRuns) : earlier.length;
  // Nothing useful to show with the plan in scope: no section either. Notes alone (history still
  // loading, an unavailable read) never make one appear.
  if (!featured.length && !earlierTotal && !summary.length) return null;
  const soFar = !!read && (read.recovery.state === 'pending' || read.recovery.state === 'running' || !!runs?.reconciling);
  return { featured, earlier, earlierTotal, summary, livePartial, recorded: !!read, soFar, hostTruncated, notes, canPage: !!runs?.hasMore };
}
