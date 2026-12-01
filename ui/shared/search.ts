// Board-only plan/task search (docs/ui.md "Search"). DOM-free, so the browser-logic tests drive it
// directly. One controller per board frame; at most one search traversal ("run") is current.
// - explicit actions only: Search, Load more, Continue searching, Retry, Refresh search; each issues
//   at most SEARCH_WINDOWS sequential bounded windows and stops at page fill, exhaustion or failure
// - the board's project/worktree choice is applied with membership frozen at submit, to each
//   window's per-plan candidates BEFORE counting or filling a page; a rejected plan never takes a slot
// - counts accumulate only accepted windows' per-plan deltas (found so far); full-plan totals stay
// - at most SEARCH_PAGES presentation pages of SEARCH_PAGE hits plus one bounded unconsumed buffer
// - freshness: displayed keys + selection, revalidated on the frame's existing poll; a change retires
//   continuation and count authority, missing/archive-moved hits disappear
// - retirement: new criteria, identity reset, cleanup, membership change, hidden frame, disposal; the
//   proxy cannot abort a request, so a retired action can neither paint nor issue another window
import type { ItemStatus, Lifecycle, PlanView, SearchGap, SearchHitView, SearchKeyView, SearchPlanView, SearchRequest } from './model.ts';
import { findSession, type LiveSnapshot } from './live.ts';
import { directoryKey } from './path.ts';
import { directoryWithin } from './model.ts';
import { ALL, placeOf, trustedPlan } from './scope.ts';
import { RefreshGate } from './refresh.ts';
import { readSearchState, readSearchWindow, type InboxDemand, type InboxFirst, type ReadFailure, type FreshnessResult, type RelationFreshness, type ServiceHost } from './source.ts';
import { resolveLanguage, type InterfaceLanguage } from './i18n.ts';
import { formatCount } from './format.ts';
import { admitsQuiet } from './quiet-plans.ts';
import { sameTurnObservation, type TurnObservationView } from './turn-observation.ts';

export type SearchStatus = { kind: 'identity' | 'retired' | 'membership' | 'changed' | 'conflict' | 'failed' }
  | { kind: 'blocked'; reason: Exclude<ScopeState, 'ok'> }
  | { kind: 'removed'; count: number }
  | { kind: 'outcome'; matchedPlans: number; matchingTasks: number; exhausted: boolean; shown: number }
  | { kind: 'message'; en: string; ru: string; 'zh-CN'?: string };
const STATUS_EN = { identity: 'The progress store changed, so these results were retired. Search again.', retired: 'Plans changed here, so these results were retired. Refresh search to search again.', membership: 'Project or worktree locations changed in this window. Refresh search to use them.', changed: 'Some results changed since they were found. Refresh search for current results.', conflict: 'Reports changed while searching, so this search can’t continue. Refresh search to start again.', failed: 'Searching stopped because the progress service didn’t answer. Results found so far are shown; Retry continues.' };
const STATUS_COPY = {
  en: STATUS_EN,
  ru: { identity: 'Хранилище прогресса изменилось, поэтому результаты устарели. Выполните поиск заново.', retired: 'Планы изменились, поэтому результаты устарели. Обновите поиск.', membership: 'Расположения проектов или рабочих деревьев в этом окне изменились. Обновите поиск.', changed: 'Некоторые результаты изменились после поиска. Обновите поиск для актуальных результатов.', conflict: 'Отчёты изменились во время поиска, поэтому продолжить его нельзя. Обновите поиск.', failed: 'Поиск остановлен: сервис прогресса не ответил. Найденные результаты показаны; повторная попытка продолжит поиск.' },
  'zh-CN': { identity: '进度存储已更改，这些结果已失效。请重新搜索。', retired: '此处的计划已更改，这些结果已失效。请刷新搜索。', membership: '此窗口中的项目或工作树位置已更改。请刷新搜索以使用新位置。', changed: '部分结果在找到后发生了变化。请刷新搜索以获取当前结果。', conflict: '搜索期间报告已更改，因此无法继续。请刷新搜索以重新开始。', failed: '进度服务未响应，搜索已停止。已显示目前找到的结果；重试可继续。' },
} satisfies Record<InterfaceLanguage, typeof STATUS_EN>;
const MESSAGES_EN = {
  removed: (count: number) => `${count === 1 ? 'A result was' : `${count} results were`} archived, restored or deleted, so ${count === 1 ? 'it was' : 'they were'} removed. Refresh search for current results.`,
  found: (plans: number, tasks: number) => `${plans === 1 ? '1 plan' : `${plans} plans`}, ${tasks === 1 ? '1 matching task' : `${tasks} matching tasks`}`,
  finished: (found: string) => `Found ${found}.`,
  empty: 'No matches found.',
  noneYet: 'No matches found yet; more recorded plans remain unchecked.',
  partial: (found: string) => `${found} found so far; more recorded plans may match.`,
  character: 'Remove the unsupported character from the search text.',
  characters: (limit: number) => `Use at most ${limit} characters.`,
  words: (limit: number) => `Use at most ${limit} words.`,
};
const MESSAGES = { en: MESSAGES_EN, ru: {
  removed: (count: number) => `Результатов удалено из выдачи из-за архивации, восстановления или удаления планов: ${formatCount(count, 'ru')}. Обновите поиск для актуальных результатов.`,
  found: (plans: number, tasks: number) => `планов: ${formatCount(plans, 'ru')}, подходящих задач: ${formatCount(tasks, 'ru')}`,
  finished: (found: string) => `Найдено ${found}.`,
  empty: 'Совпадений нет.',
  noneYet: 'Совпадений пока нет; ещё не все записанные планы проверены.',
  partial: (found: string) => `Пока найдено ${found}; другие записанные планы тоже могут подойти.`,
  character: 'Удалите неподдерживаемый символ из поискового текста.',
  characters: (limit: number) => `Используйте не более ${limit} символов.`,
  words: (limit: number) => `Используйте не более ${limit} слов.`,
}, 'zh-CN': {
  removed: (count: number) => `${formatCount(count, 'zh-CN')} 条结果所属的计划已归档、恢复或删除，因此结果已移除。请刷新搜索以获取当前结果。`,
  found: (plans: number, tasks: number) => `${formatCount(plans, 'zh-CN')} 个计划和 ${formatCount(tasks, 'zh-CN')} 个匹配任务`,
  finished: (found: string) => `找到 ${found}。`,
  empty: '未找到匹配结果。',
  noneYet: '尚未找到匹配项；仍有记录的计划尚未检查。',
  partial: (found: string) => `目前找到 ${found}；更多记录的计划可能匹配。`,
  character: '请从搜索文本中移除不支持的字符。',
  characters: (limit: number) => `最多输入 ${limit} 个字符。`,
  words: (limit: number) => `最多输入 ${limit} 个词。`,
} } satisfies Record<InterfaceLanguage, typeof MESSAGES_EN>;
export function searchStatusText(message: SearchStatus, language: InterfaceLanguage = 'en'): string {
  const copy = MESSAGES[language];
  switch (message.kind) {
    case 'message': return message[language] ?? message.en;
    case 'blocked': return blockedText(message.reason, language);
    case 'removed': return copy.removed(message.count);
    case 'outcome': {
      const found = copy.found(message.matchedPlans, message.matchingTasks);
      if (message.exhausted) return message.matchedPlans ? copy.finished(found) : copy.empty;
      if (!message.shown) return copy.noneYet;
      return copy.partial(found);
    }
    default: return STATUS_COPY[language][message.kind];
  }
}

/** Hits per presentation page and per backend window. */
export const SEARCH_PAGE = 50;
/** Backend windows one explicit action may issue. */
export const SEARCH_WINDOWS = 10;
/** Presentation pages kept for Back/Next; older ones are revisited by searching again. */
export const SEARCH_PAGES = 2;
export const SEARCH_POINTS = 256;
export const SEARCH_TOKENS = 16;
/** Distinct keys per freshness read (frozen contract), at most two reads per poll. */
export const STATE_KEYS = 50;

export interface SearchCriteria {
  quiet?: { hide: boolean; now: number };
  q: string;
  source: string;
  lifecycle: Lifecycle | typeof ALL;
  status: ItemStatus | typeof ALL;
  project: string;
  worktree: string;
  session: string;
  archived: boolean;
  /** Names of the chosen project/worktree/session when chosen, so an unavailable choice keeps its name. */
  /** Local presentation only: retain user names and identify generated session labels without text matching. */
  labels: { project?: string; worktree?: string; session?: string; sessionId?: string; sessionGenerated?: boolean };
}

export const tokens = (q: string) => q.trim().split(/\s+/u).filter(Boolean);
/** Refused rather than truncated (frozen bounds); null when the text can be searched. */
export function queryProblem(q: string, locale = 'en'): string | null {
  const copy = MESSAGES[resolveLanguage('auto', locale)];
  if (q.includes('\0')) return copy.character;
  if ([...q.trim()].length > SEARCH_POINTS) return copy.characters(SEARCH_POINTS);
  if (tokens(q).length > SEARCH_TOKENS) return copy.words(SEARCH_TOKENS);
  return null;
}
/** A search needs words or a narrowing constraint; board filters alone are ordinary browsing. */
export const searchable = (c: Pick<SearchCriteria, 'q' | 'source' | 'lifecycle' | 'status'>) => tokens(c.q).length > 0 || c.source !== ALL || c.lifecycle !== ALL || c.status !== ALL;
export const narrowed = (c: Pick<SearchCriteria, 'project' | 'worktree'>) => c.project !== ALL || c.worktree !== ALL;
/** Criteria identity (names are presentation only). */
export const criteriaKey = (c: SearchCriteria) => JSON.stringify([c.q.trim(), c.source, c.lifecycle, c.status, c.project, c.worktree, c.session, c.archived, c.quiet?.hide]);

/** Detached copy: the live workspace mutates its maps in place. */
export function freezeLive(live: LiveSnapshot): LiveSnapshot {
  const copy = <V extends { state: unknown; records: unknown[] }>(m: Map<string, V>) => new Map([...m].map(([k, v]) => [k, { ...v, records: [...v.records] }]));
  return { projectsState: live.projectsState, projects: [...live.projects], worktrees: copy(live.worktrees), sessions: copy(live.sessions), capped: [...live.capped] };
}
/** Distinct candidate owners a run tracks; beyond this every live session record is compared instead. */
export const OWNER_LIMIT = 1000;
/**
 * Facts that can change how a plan this run has seen is classified (no titles or activity): projects,
 * worktree discovery and the subscription cap classify every plan; a live session classifies only the
 * plans it owns, so sessions are compared just for the run's candidate owners (`'all'`: every record,
 * after OWNER_LIMIT). A new unrelated session in the chosen project is therefore not a change. Null
 * while any discovery is still loading.
 */
export function membershipSig(live: LiveSnapshot, owners: ReadonlySet<string> | 'all' = 'all'): string | null {
  if (live.projectsState === 'loading') return null;
  for (const m of [live.worktrees, live.sessions]) for (const v of m.values()) if (v.state === 'loading') return null;
  const sorted = <T>(m: Map<string, T>) => [...m].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const sessions = owners === 'all'
    ? sorted(live.sessions).map(([id, s]) => [id, s.state, s.records.map((r) => [r.id, r.projectId, r.directory, r.worktree?.directory ?? null])])
    : [...owners].sort().map((id) => { const s = findSession(id, live); return [id, s ? [s.projectId, directoryKey(s.directory)] : null]; });
  return JSON.stringify([
    live.projectsState, live.projects.map((p) => [p.id, p.directory]),
    sorted(live.worktrees).map(([id, w]) => [id, w.state, w.records.map((r) => [r.directory, r.status])]),
    [...live.capped].sort(), sessions,
  ]);
}
/** Whether this window's discovery is partial (pending, failed or capped): it qualifies locations, not record coverage. */
export function discoveryIncomplete(live: LiveSnapshot) {
  if (live.projectsState !== 'ready' || live.capped.length) return true;
  for (const m of [live.worktrees, live.sessions]) for (const v of m.values()) if (v.state !== 'ready') return true;
  return false;
}
/**
 * Whether a chosen location can be classified in this window. `missing` is proven absence (settled
 * discovery without it); `loading` is discovery still running; `unknown` is discovery that failed or
 * never ran for the candidate project. Only `ok` lets a narrowed search run; nothing widens to All.
 */
export type ScopeState = 'ok' | 'loading' | 'unknown' | 'missing';
export type LocationPart = 'project' | 'worktree';
const SEVERITY: ScopeState[] = ['ok', 'loading', 'unknown', 'missing'];
const projectState = (id: string, live: LiveSnapshot): ScopeState =>
  live.projects.some((p) => p.id === id) ? 'ok' : live.projectsState === 'loading' ? 'loading' : live.projectsState === 'error' ? 'unknown' : 'missing';
/**
 * A worktree choice (`w:<directory>`) stays classifiable while its directory is a subfolder of the
 * candidate project's checkout, inside one of its ready SDK worktrees, or a ready live session's
 * location there. Ready discovery without any of them proves it removed.
 */
function worktreeState(dir: string, projectChoice: string, live: LiveSnapshot): ScopeState {
  if (live.projectsState === 'loading') return 'loading';
  if (live.projectsState === 'error') return 'unknown';
  const candidates = projectChoice.startsWith('p:') ? live.projects.filter((p) => p.id === projectChoice.slice(2)) : live.projects;
  let pending: ScopeState = 'missing';
  const worse = (s: ScopeState) => { if (s === 'loading' || (s === 'unknown' && pending === 'missing')) pending = s; };
  for (const p of candidates) {
    if (directoryWithin(dir, p.directory)) return 'ok';
    const trees = live.worktrees.get(p.id);
    if (trees?.state === 'ready' && trees.records.some((w) => w.status === 'ready' && directoryWithin(dir, w.directory))) return 'ok';
    const sessions = live.sessions.get(p.id);
    if (sessions?.state === 'ready' && sessions.records.some((r) => directoryKey(r.directory) === dir || (r.worktree && directoryWithin(dir, r.worktree.directory)))) return 'ok';
    worse(!trees ? 'unknown' : trees.state === 'loading' || sessions?.state === 'loading' ? 'loading' : trees.state === 'error' ? 'unknown' : 'missing');
  }
  return pending;
}
/** Per chosen part; recorded-directory (`d:`) choices are always definable. */
export function locationAvailability(c: Pick<SearchCriteria, 'project' | 'worktree'>, live: LiveSnapshot): Record<LocationPart, ScopeState> {
  const project: ScopeState = c.project.startsWith('p:') ? projectState(c.project.slice(2), live) : 'ok';
  const worktree: ScopeState = c.worktree.startsWith('root:') ? projectState(c.worktree.slice(5), live)
    : c.worktree.startsWith('w:') ? (project === 'ok' ? worktreeState(directoryKey(c.worktree.slice(2)), c.project, live) : project) : 'ok';
  return { project, worktree };
}
/** The narrowed search's overall state: the most severe of its chosen parts. */
export function scopeAvailability(c: Pick<SearchCriteria, 'project' | 'worktree'>, live: LiveSnapshot): ScopeState {
  const a = locationAvailability(c, live);
  return SEVERITY[Math.max(SEVERITY.indexOf(a.project), SEVERITY.indexOf(a.worktree))];
}
export const inPlace = (c: Pick<SearchCriteria, 'project' | 'worktree'>, plan: Pick<SearchPlanView, 'ownerSessionId' | 'directory' | 'sourceId'>, live: LiveSnapshot, bound: string | null) => {
  if (!narrowed(c)) return true;
  const place = placeOf(plan, live, bound);
  return (c.project === ALL || place.projectKey === c.project) && (c.worktree === ALL || place.worktreeKey === c.worktree);
};

/** Why a run stopped short of exhaustion. Only `paused`, `failed` and `hidden` can continue the same traversal. */
export type SearchStop = 'paused' | 'failed' | 'hidden' | 'conflict' | 'identity' | 'changed' | 'membership' | 'retired';
export type SearchPhase = 'loading' | 'ready' | 'blocked';
export interface SearchGroup { plan: SearchPlanView; continued: boolean; planOnly: boolean; changed: boolean; hits: SearchHitView[] }
export interface SearchViewState {
  quietExcluded?: true;
  /** Bumps when the run (traversal) is replaced: retained DOM state belongs to one run. */
  run: number;
  criteria: SearchCriteria;
  phase: SearchPhase;
  /** Chosen project/worktree unknown to this window: the narrowed search does not run. */
  blocked: Exclude<ScopeState, 'ok'> | null;
  /** Which chosen parts are not available (their chips are marked; recovery removes them). */
  blockedParts: LocationPart[];
  busy: boolean;
  stop: SearchStop | null;
  failure: ReadFailure | null;
  exhausted: boolean;
  /** Accumulated over accepted windows, after the frozen location choice. */
  counts: { matchedPlans: number; matchingTasks: number };
  /** False once a freshness change retired the traversal's count authority. */
  countsCurrent: boolean;
  coverage: { gapped: boolean; skippedRecords: number; reasons: SearchGap[] };
  windows: number;
  page: { number: number; hits: SearchHitView[]; groups: SearchGroup[]; contextRows: number; checked: boolean };
  hasPrevious: boolean;
  hasNext: boolean;
  /** More matches may exist beyond the shown page (buffered or unchecked). */
  more: boolean;
  removed: number;
  changedKeys: number;
  discoveryIncomplete: boolean;
  status: { id: number; text: string; message?: SearchStatus };
}

interface Run {
  quietRefreshRequired?: true;
  quietExcluded?: true;
  id: number;
  key: string;
  criteria: SearchCriteria;
  frozen: LiveSnapshot;
  /** Owners of every candidate this narrowed run has seen (classified or rejected); `'all'` past OWNER_LIMIT. */
  owners: Set<string> | 'all';
  identity: { storeId: string; binding: { sourceId: string | null; verified: boolean } };
  blocked: Exclude<ScopeState, 'ok'> | null;
  blockedParts: LocationPart[];
  fingerprint: string | null;
  cursor: string | null;
  exhausted: boolean;
  matchedPlans: number;
  matchingTasks: number;
  countsCurrent: boolean;
  gapped: boolean;
  skippedRecords: number;
  reasons: Set<SearchGap>;
  /** Accepted hits beyond the frontier page (bounded by one window). */
  buffer: SearchHitView[];
  pages: SearchHitView[][];
  firstPage: number;
  view: number;
  checked: boolean;
  busy: boolean;
  pending: boolean;
  stop: SearchStop | null;
  failure: ReadFailure | null;
  windows: number;
  changed: Set<string>;
  removed: number;
  /**
   * `turn`: the selection's turn observation from its latest successful freshness row (null when that
   * row had none); undefined until a freshness read answered for this selection.
   */
  selected: Selection | null;
  status: { id: number; message: SearchStatus | null };
}

/**
 * One explicit selection. `epoch` identifies it: every `select()` issues a new one, also for the same
 * plan, so a freshness reply asked for an earlier selection never writes into a later one.
 */
interface Selection { key: string; plan: SearchPlanView; epoch: number; turn?: TurnObservationView | null }

/**
 * Plans a freshness reply showed gone (missing, deleted or across the archive boundary), each with the cleanup
 * generation of the row that showed it; null when the reply holds no such generation (the plan no longer exists).
 */
export type GonePlans = ReadonlyMap<string, number | null>;
export interface SearchHost {
  /** Guarded proxy: a retired caller can no longer send requests. */
  service: (current: () => boolean) => ServiceHost;
  /** A frame-wide selection follows these plans out, whichever result page is shown. Called before `changed`. */
  gone?: (plans: GonePlans) => void;
  /** Repaint request after a state change. */
  changed: () => void;
  visible: () => boolean;
}

/** Plain outcome of a narrowed search that did not run; never widened to All. */
export const BLOCKED_TEXT: Record<Exclude<ScopeState, 'ok'>, string> = {
  loading: 'Project or worktree locations are still loading here, so this narrowed search has not run yet.',
  unknown: 'This window couldn’t discover the chosen project’s or worktree’s locations, so this narrowed search can’t run. It was not widened.',
  missing: 'The chosen project or worktree isn’t available in this window, so this narrowed search can’t run. It was not widened.',
};
const RU_BLOCKED_TEXT: typeof BLOCKED_TEXT = {
  loading: 'Расположения проектов или рабочих деревьев ещё загружаются, поэтому суженный поиск пока не выполнен.',
  unknown: 'Это окно не смогло найти расположения выбранного проекта или рабочего дерева, поэтому суженный поиск невозможен. Область поиска не расширена.',
  missing: 'Выбранный проект или рабочее дерево недоступны в этом окне, поэтому суженный поиск невозможен. Область поиска не расширена.',
};
const ZH_BLOCKED_TEXT: typeof BLOCKED_TEXT = {
  loading: '此窗口仍在加载项目或工作树位置，因此尚未执行此受限搜索。',
  unknown: '此窗口无法发现所选项目或工作树的位置，因此无法执行此受限搜索。搜索范围未被扩大。',
  missing: '所选项目或工作树在此窗口中不可用，因此无法执行此受限搜索。搜索范围未被扩大。',
};
export const blockedText = (reason: Exclude<ScopeState, 'ok'>, language: InterfaceLanguage = 'en') => (language === 'ru' ? RU_BLOCKED_TEXT : language === 'zh-CN' ? ZH_BLOCKED_TEXT : BLOCKED_TEXT)[reason];

const placeholderDocument: PlanView['document'] = { state: 'unavailable', checklistSynchronized: false, currentFile: 'not-rechecked' };

export class SearchController {
  private host: SearchHost;
  private run: Run | null = null;
  private runs = 0;
  private statuses = 0;
  private disposed = false;
  /** Freshness generation: hiding and disposal retire an in-flight freshness read, scanning or not. */
  private freshness = 0;
  /** Selection identities (see Selection); never reused within this controller. */
  private selections = 0;
  private readonly gate: RefreshGate;
  constructor(host: SearchHost) {
    this.host = host;
    this.gate = new RefreshGate((generation) => this.action(generation));
  }

  /** Identity of the current run, or null without one. */
  get key() { return this.run?.key ?? null; }
  get active() { return this.run !== null; }
  get quietRefreshRequired() { return this.run?.quietRefreshRequired === true; }
  /** Read-transport overlap is bounded by the gate (one retired plus one current window). */
  get inFlight() { return this.gate.inFlight; }

  /**
   * Starts a new traversal for these criteria (Search, chip removal, filter change, Refresh search).
   * `key` must include every identity part (account, store/binding, criteria) so equal IDs under
   * another identity never share results.
   */
  submit(key: string, criteria: SearchCriteria, identity: Run['identity'], live: LiveSnapshot) {
    if (this.disposed) return;
    this.gate.retire();
    const frozen = freezeLive(live);
    const parts = locationAvailability(criteria, frozen);
    const overall = narrowed(criteria) ? scopeAvailability(criteria, frozen) : 'ok';
    const blocked = overall === 'ok' ? null : overall;
    const blockedParts = (['project', 'worktree'] as const).filter((k) => parts[k] !== 'ok');
    this.run = {
      id: ++this.runs, key, criteria, frozen, owners: new Set(), identity, blocked, blockedParts,
      fingerprint: null, cursor: null, exhausted: false, matchedPlans: 0, matchingTasks: 0, countsCurrent: true,
      gapped: false, skippedRecords: 0, reasons: new Set(), buffer: [], pages: [[]], firstPage: 1, view: 0, checked: true,
      busy: false, pending: false, stop: null, failure: null, windows: 0, changed: new Set(), removed: 0, selected: null,
      status: { id: 0, message: null },
    };
    if (blocked) { this.say(this.run, { kind: 'blocked', reason: blocked }); this.host.changed(); return; }
    this.start(this.run);
  }

  /** Back to ordinary browsing (Clear all, mode switch, identity reset): nothing of the run survives. */
  clear() { this.gate.retire(); this.run = null; this.host.changed(); }

  /** Keep the submitted terms and explicit Refresh search, but discard the old scope's hits. */
  quietChanged(hide: boolean) {
    const r = this.run;
    if (!r || r.criteria.quiet?.hide === hide) return;
    r.quietRefreshRequired = true;
    this.retire();
    r.blocked = null; r.blockedParts = [];
    r.pages = [[]]; r.view = 0; r.firstPage = 1; r.buffer = []; r.selected = null;
    r.quietExcluded = undefined;
    r.matchedPlans = 0; r.matchingTasks = 0; r.checked = false;
    this.host.changed();
  }

  /**
   * Retires the run's async work and continuation authority, keeping what is shown as explicitly
   * out of date with Refresh search (cleanup, list eviction). A held reply can no longer act.
   */
  retire(reason: 'retired' | 'identity' = 'retired') {
    // A freshness read already sent belongs to what was retired, also when the run was retired before.
    this.freshness++;
    const r = this.run;
    if (!r) return;
    this.gate.retire();
    if (r.stop === reason) return;
    r.busy = false; r.pending = false; r.stop = reason; r.countsCurrent = false;
    this.say(r, { kind: reason });
    this.host.changed();
  }

  /** Leaving view retires an in-flight action; an explicit Continue resumes from the last accepted window. */
  hidden() {
    this.freshness++;
    const r = this.run;
    if (!r || !r.busy) return;
    this.gate.retire();
    r.busy = false; r.pending = false; r.stop = 'hidden';
    this.host.changed();
  }

  dispose() { this.disposed = true; this.freshness++; this.gate.stop(); this.run = null; }

  /** Load more (a new page), Continue searching (fill this page), Retry (same accepted cursor). */
  more() {
    const r = this.run;
    if (!r || r.busy || r.blocked || !this.continuable(r)) return;
    if (r.view !== r.pages.length - 1) { r.view = r.pages.length - 1; r.checked = false; }
    if (r.pages[r.view].length >= SEARCH_PAGE) {
      // A new page is certified by a reply that covered its own plans, whatever the page before it was.
      r.checked = false;
      r.pages.push([]);
      if (r.pages.length > SEARCH_PAGES) { r.pages.shift(); r.firstPage++; }
      r.view = r.pages.length - 1;
    }
    r.stop = null; r.failure = null;
    this.start(r);
  }

  /** Back/Next within the retained pages; reused pages are revalidated before they count as checked. */
  showPage(delta: -1 | 1) {
    const r = this.run;
    if (!r || r.busy) return;
    const next = r.view + delta;
    if (next < 0 || next >= r.pages.length) return;
    r.view = next; r.checked = false;
    this.host.changed();
  }

  /** The location snapshot changed: a narrowed run cannot mix membership generations. */
  membership(live: LiveSnapshot) {
    const r = this.run;
    if (!r || !narrowed(r.criteria) || r.blocked) return;
    // Only a change that could classify a seen candidate differently counts; unsettled discovery waits.
    const sig = membershipSig(live, r.owners);
    if (sig === null || r.stop === 'membership' || sig === membershipSig(r.frozen, r.owners)) return;
    this.gate.retire();
    r.busy = false; r.pending = false; r.stop = 'membership'; r.countsCurrent = false;
    this.say(r, { kind: 'membership' });
    this.host.changed();
  }

  /** An explicit outcome of this run (e.g. opening a task that is gone), spoken once. */
  note(run: number, text: string | SearchStatus) {
    const r = this.run;
    if (!r || r.id !== run) return;
    this.say(r, typeof text === 'string' ? { kind: 'message', en: text, ru: text, 'zh-CN': text } : text);
    this.host.changed();
  }

  /** Explicit task or plan selection of a hit in the current run. */
  select(key: string | null) {
    const r = this.run;
    if (!r) return;
    if (key === null) { r.selected = null; return; }
    const plan = this.planOf(r, key);
    if (plan) r.selected = { key, plan, epoch: ++this.selections };
  }
  /** The selection's current turn observation (search-state only: hits and detail pages never supply it). */
  selectedTurn(key: string): TurnObservationView | null {
    const s = this.run?.selected;
    return s?.key === key ? s.turn ?? null : null;
  }
  /** Current-metadata request plan for the selected hit (detail read only; never painted as detail). */
  selectedPlan(): PlanView | null {
    const s = this.run?.selected;
    return s ? { ...s.plan, working: [], document: placeholderDocument } : null;
  }

  /** Displayed distinct plan keys plus the selection: what a poll revalidates (≤ 2 × 50). */
  freshKeys(): SearchKeyView[] {
    const r = this.run;
    if (!r || r.blocked) return [];
    const keys = new Map<string, SearchKeyView>();
    if (r.selected) keys.set(r.selected.key, { source: r.selected.plan.sourceId, plan: r.selected.plan.id });
    for (const h of r.pages[r.view]) keys.set(h.plan.key, { source: h.plan.sourceId, plan: h.plan.id });
    return [...keys.values()].slice(0, STATE_KEYS * 2);
  }

  /**
   * One poll's freshness: authoritative point lookups only. Missing/deleted/archive-moved keys leave
   * every retained page; changed revisions/cleanup generations stay visibly qualified. Either retires
   * continuation and count authority. A failure is stale, never "missing".
   */
  async revalidate(service: ServiceHost, inbox?: { demand: InboxDemand; mono: () => number }, relations = false): Promise<FreshnessResult> {
    const r = this.run;
    const keys = this.freshKeys();
    const generation = this.freshness;
    // The selection this read asks about. Its reply may update only that selection, never a later one.
    const asked = r?.selected?.epoch ?? null;
    // Same run, same freshness generation, visible frame: checked before each batch and each reply.
    const current = () => !this.disposed && this.run === r && generation === this.freshness && this.host.visible();
    if (!r || !keys.length || !current()) return { state: 'retired' };
    const rows = [];
    // The keys above belong to the page shown now; a reply is evidence for that page only, identified by its
    // number in the run: retained pages shift when Load more drops the oldest, so a position is not an identity.
    const askedPage = r.firstPage + r.view;
    let captureEnabled = true;
    let firstInbox: InboxFirst | undefined;
    let firstRelations: RelationFreshness | undefined;
    for (let i = 0; i < keys.length; i += STATE_KEYS) {
      if (!current()) return { state: 'retired' };
      const relationBatch = i === 0 && relations && asked !== null;
      const result = await readSearchState(service, r.identity.storeId, keys.slice(i, i + STATE_KEYS), i === 0 ? inbox : undefined, relationBatch);
      if (!current()) return { state: 'retired' }; // retired meanwhile: its answer owns nothing
      if (!result.ok) return { state: 'failed', failure: result.failure, identity: result.status === 409 };
      const b = result.state.binding;
      if (b.sourceId !== r.identity.binding.sourceId || b.verified !== r.identity.binding.verified) return { state: 'failed', failure: { kind: 'invalid', code: 'CONTRACT', message: 'The source binding changed.' }, identity: true };
      if (i > 0 && captureEnabled !== result.state.captureEnabled) return { state: 'failed', failure: { kind: 'busy', code: 'CAPTURE_CHANGED', message: 'Capture state changed during the freshness read. Try again.' }, identity: false };
      captureEnabled = result.state.captureEnabled;
      if (i === 0) firstInbox = result.inbox;
      if (relationBatch) {
        const [first] = result.state.data;
        if (first.exists && first.revision !== null) firstRelations = { key: `${first.source}/${first.plan}`, revision: first.revision,
          cleanupRev: first.cleanup.revision, value: result.state.planRelations ?? null };
      }
      rows.push(...result.state.data);
    }
    let gone = 0, moved = 0, reselect = false, turned = false;
    const departures = new Map<string, number | null>();
    for (const row of rows) {
      const key = `${row.source}/${row.plan}`;
      const known = this.planOf(r, key);
      if (!known) continue;
      if (!row.exists || row.cleanup.state === 'deleted' || (row.cleanup.state === 'archived') !== r.criteria.archived) {
        // The generation of the row that showed it gone; none when the plan no longer exists.
        departures.set(key, row.exists && row.cleanup.state !== 'deleted' ? row.cleanup.revision : null);
        this.drop(r, key); gone++; continue;
      }
      if (row.revision !== known.revision || row.cleanup.revision !== known.cleanup.revision) {
        if (!r.changed.has(key)) moved++;
        r.changed.add(key);
        // The opened plan follows its current metadata, so its detail is re-read once at the new revision.
        const s = r.selected;
        if (s?.key === key && s.epoch === asked && (s.plan.revision !== row.revision || s.plan.cleanup.revision !== row.cleanup.revision)) { r.selected = { key, plan: { ...s.plan, revision: row.revision!, cleanup: { state: row.cleanup.state, revision: row.cleanup.revision } }, epoch: s.epoch, turn: s.turn }; reselect = true; }
      }
      // The selection's turn observation follows this successful row, absence included, even at an
      // unchanged revision (docs/contracts.md); only an active selection at the row's pin can hold one.
      const held = r.selected;
      if (held?.key === key && held.epoch === asked) {
        const turn = held.plan.lifecycle === 'active' && row.revision === held.plan.revision && row.cleanup.revision === held.plan.cleanup.revision ? row.turnObservation ?? null : null;
        if (held.turn === undefined ? turn !== null : !sameTurnObservation(held.turn, turn)) turned = true;
        held.turn = turn;
      }
    }
    // A selection held by the frame follows a plan out whichever page is shown, so it hears of every one.
    // A selection that fails to follow must not leave the search half updated: the state below is still applied.
    if (departures.size) { try { this.host.gone?.(departures); } catch (error) { console.error('The selection could not follow plans a freshness reply showed gone.', error); } }
    // Repaint only on a change: an unchanged poll leaves the DOM (focus, scroll, selection) alone.
    // The page shown now is certified only when it is the page asked about and every plan it shows was covered:
    // a search still running can append hits the reply could not have seen.
    const covered = new Set(rows.map((row) => `${row.source}/${row.plan}`));
    const covers = r.firstPage + r.view === askedPage && r.pages[r.view].every((h) => covered.has(h.plan.key));
    const checked = covers && !r.checked && rows.length > 0;
    if (covers && rows.length) r.checked = true;
    const fresh = (): FreshnessResult => ({ state: 'fresh', captureEnabled, ...(inbox ? { inbox: firstInbox } : {}),
      ...(firstRelations && r.selected?.epoch === asked && r.selected.key === firstRelations.key ? { relations: firstRelations } : {}) });
    if (!gone && !moved) { if (checked || reselect || turned) this.host.changed(); return fresh(); }
    this.gate.retire();
    r.busy = false; r.pending = false; r.countsCurrent = false;
    if (r.stop !== 'retired' && r.stop !== 'identity' && r.stop !== 'membership') r.stop = 'changed';
    this.say(r, gone ? { kind: 'removed', count: gone } : { kind: 'changed' });
    this.host.changed();
    return fresh();
  }

  /** The current state for painting, or null when not searching. */
  view(language: InterfaceLanguage = 'en'): SearchViewState | null {
    const r = this.run;
    if (!r) return null;
    const hits = r.pages[r.view];
    const groups = groupHits(hits, r.changed);
    const context = new Set<string>();
    // Context rows actually shown: the abbreviated breadcrumbs, once per plan and ancestor.
    for (const h of hits) { const b = breadcrumb(h); for (const a of [...b.head, ...b.tail]) context.add(`${h.plan.key}\u0000${a.id}`); }
    return {
      run: r.id, criteria: r.criteria, phase: r.blocked ? 'blocked' : r.busy && !r.windows ? 'loading' : 'ready', blocked: r.blocked, blockedParts: r.blockedParts,
      busy: r.busy, stop: r.stop, failure: r.failure, exhausted: r.exhausted && !r.buffer.length,
      ...(r.quietExcluded ? { quietExcluded: true as const } : {}),
      counts: { matchedPlans: r.matchedPlans, matchingTasks: r.matchingTasks }, countsCurrent: r.countsCurrent,
      coverage: { gapped: r.gapped, skippedRecords: r.skippedRecords, reasons: [...r.reasons] }, windows: r.windows,
      // A page that shows no plan has nothing to check; derived from the hits each time, never stored.
      page: { number: r.firstPage + r.view, hits, groups, contextRows: context.size, checked: r.checked || hits.length === 0 },
      hasPrevious: r.view > 0, hasNext: r.view < r.pages.length - 1,
      more: r.buffer.length > 0 || !r.exhausted,
      removed: r.removed, changedKeys: r.changed.size,
      discoveryIncomplete: narrowed(r.criteria) && discoveryIncomplete(r.frozen),
      status: { id: r.status.id, text: r.status.message ? searchStatusText(r.status.message, language) : '', ...(r.status.message ? { message: r.status.message } : {}) },
    };
  }

  /** Whether the same traversal may still continue (never after a change, conflict or retirement). */
  private continuable(r: Run) {
    if (r.stop && r.stop !== 'paused' && r.stop !== 'failed' && r.stop !== 'hidden') return false;
    return r.buffer.length > 0 || !r.exhausted;
  }

  private start(r: Run) {
    r.busy = true; r.pending = true;
    this.host.changed();
    this.gate.request();
  }

  private say(r: Run, message: SearchStatus) { r.status = { id: ++this.statuses, message }; }

  private planOf(r: Run, key: string): SearchPlanView | null {
    if (r.selected?.key === key) return r.selected.plan;
    for (const page of r.pages) for (const h of page) if (h.plan.key === key) return h.plan;
    for (const h of r.buffer) if (h.plan.key === key) return h.plan;
    return null;
  }

  private drop(r: Run, key: string) {
    const before = r.pages.reduce((n, p) => n + p.length, 0) + r.buffer.length;
    r.pages = r.pages.map((p) => p.filter((h) => h.plan.key !== key));
    r.buffer = r.buffer.filter((h) => h.plan.key !== key);
    r.removed += before - (r.pages.reduce((n, p) => n + p.length, 0) + r.buffer.length);
    r.changed.delete(key);
    if (r.selected?.key === key) r.selected = null;
  }

  private request(r: Run): SearchRequest {
    const c = r.criteria;
    return {
      q: c.q.trim(), source: c.source === ALL ? null : c.source, session: c.session === ALL ? null : c.session,
      lifecycle: c.lifecycle === ALL ? null : c.lifecycle, status: c.status === ALL ? null : c.status,
      archived: c.archived ? 'only' : 'exclude', limit: SEARCH_PAGE, cursor: r.cursor,
    };
  }

  /** One explicit action: drain the buffer, then up to SEARCH_WINDOWS sequential windows. */
  private async action(generation: number) {
    const r = this.run;
    if (!r || !r.pending || this.disposed || generation !== this.gate.current) return;
    r.pending = false;
    const current = () => !this.disposed && this.run === r && generation === this.gate.current;
    const page = r.pages[r.view];
    const bound = r.identity.binding.verified ? r.identity.binding.sourceId : null;
    while (page.length < SEARCH_PAGE && r.buffer.length) page.push(r.buffer.shift()!);
    let windows = 0;
    let failed = false;
    while (page.length < SEARCH_PAGE && !r.exhausted && windows < SEARCH_WINDOWS) {
      if (!this.host.visible()) { r.stop = 'hidden'; break; }
      const result = await readSearchWindow(this.host.service(current), this.request(r), { ...r.identity, fingerprint: r.fingerprint });
      if (!current()) return; // retired: nothing of this reply is accepted
      windows++; r.windows++;
      if (!result.ok) {
        failed = true;
        if (result.status === 409) { r.stop = 'conflict'; r.countsCurrent = false; this.say(r, { kind: 'conflict' }); }
        else { r.stop = 'failed'; r.failure = result.failure; this.say(r, { kind: 'failed' }); }
        break;
      }
      const w = result.window;
      r.fingerprint = w.fingerprint;
      for (const hit of w.hits) {
        // Only verified-source plans are placed by their live owner session, so only their owners count.
        if (narrowed(r.criteria) && r.owners !== 'all' && trustedPlan(hit.plan, bound)) { r.owners.add(hit.plan.ownerSessionId); if (r.owners.size > OWNER_LIMIT) r.owners = 'all'; }
        if (!inPlace(r.criteria, hit.plan, r.frozen, bound)) continue;
        if (r.criteria.quiet && !admitsQuiet(hit.plan, r.criteria.quiet.hide, r.criteria.quiet.now)) { r.quietExcluded = true; continue; }
        if (hit.classified) { r.matchedPlans += 1; r.matchingTasks += hit.classified.matchingTasks; }
        if (page.length < SEARCH_PAGE) page.push(hit); else r.buffer.push(hit);
      }
      r.gapped ||= w.coverage.gapped;
      r.skippedRecords += w.coverage.skippedRecords;
      for (const reason of w.coverage.reasons) r.reasons.add(reason);
      r.cursor = w.nextCursor; r.exhausted = w.exhausted;
      // Results appear as they are found; the action itself keeps going (bounded) until it stops.
      if (w.hits.length) this.host.changed();
    }
    r.busy = false;
    if (!failed && r.stop !== 'hidden') {
      r.stop = page.length < SEARCH_PAGE && !r.exhausted ? 'paused' : null;
      this.say(r, { kind: 'outcome', matchedPlans: r.matchedPlans, matchingTasks: r.matchingTasks, exhausted: r.exhausted && !r.buffer.length, shown: page.length });
    }
    this.host.changed();
  }
}

/**
 * Abbreviated ancestor context of a task hit: the root, an explicit omission count, then the two
 * nearest ancestors. Nothing is invented; the full chain is in the plan itself.
 */
export function breadcrumb(hit: Pick<SearchHitView, 'ancestors' | 'omittedAncestors'>) {
  const a = hit.ancestors;
  if (a.length <= 3 && !hit.omittedAncestors) return { head: a, omitted: 0, tail: [] as SearchHitView['ancestors'] };
  const tail = a.slice(Math.max(1, a.length - 2));
  return { head: a.slice(0, 1), omitted: hit.omittedAncestors + (a.length - 1 - tail.length), tail };
}

/** Consecutive hits of one plan form one group (the backend emits plan order, then task order). */
export function groupHits(hits: SearchHitView[], changed: Set<string> = new Set()): SearchGroup[] {
  const groups: SearchGroup[] = [];
  for (const h of hits) {
    const last = groups.at(-1);
    if (last && last.plan.key === h.plan.key) { if (h.task) last.hits.push(h); continue; }
    groups.push({ plan: h.plan, continued: h.continued, planOnly: !h.task, changed: changed.has(h.plan.key), hits: h.task ? [h] : [] });
  }
  return groups;
}
