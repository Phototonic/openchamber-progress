// Shared frame lifecycle for panel, status and page.
// - latest context wins: a context notification re-reads only when the list scope changes; an
//   obsolete read never blocks the new one (bounded overlap) and its reply is dropped
// - scoped reads carry their scope key and are never shown for another context
// - the last validated read of up to 8 recent scopes is kept per frame, keyed by integration account +
//   store + source binding + scope; returning to one paints it at once and revalidates quietly
// - provisional 3 s polling (8 s after failure), paused while hidden, stopped on dispose
// - selected-plan detail, document and history load on demand and are cached by revision/capture
// - cache identity = frame (host generation) + storeId + source binding; a change resets UI state
// - repaint only on change; focus, scroll and open disclosures survive a repaint
// - task-reading state (filters, jump cursors, task disclosures, logical focus, reading anchor)
//   lives for one reading identity: integration account + store/binding + view scope + plan; never stored
// - one in-place 30 s label ticker (ages, elapsed) while visible and showing such a label; it moves
//   time text only and never expires activity or run state (census.ts). Observation currency comes
//   only from the workspace subscriptions themselves; ctx.connection is the integration link.
// - sub-agent runs (runs.ts): one visit per eligible section; the same visible list poll re-reads it
// - full-page History only: one lazy "Since you last reviewed" visit (change-digest.ts)
// - panel/status: a separate "Since you last looked" visit over the scoped plans
// - board search only (spec.freshness/retire): while results are shown, the same poll revalidates
//   them with one bounded freshness read instead of the list read; every cache reset retires them
import { connectHost, type HostClient, type HostReadyContext, type SessionSnapshot } from '@openchamber/sdk';
import { applyHostReady } from '@openchamber/sdk/ui';
import type { CleanupAction, SetupAction } from './adapter.ts';
import { cleanupClosed, cleanupEligible, cleanupMatches, cleanupTarget, initialCleanup, runTidy, tidyConfirmation, selectionConfirmation, selectionTargets, type SelectionRequest, type CleanupPlan, type CleanupScan, type CleanupState, type CleanupTarget } from './cleanup.ts';
import { el, refreshLabels, type Env } from './components.ts';
import { beginInfoPaint, commitInfoPaint, retireReadingUi } from './reading-ui.ts';
import { LiveWorkspace, projectFor, sessionLabel, type LiveSnapshot } from './live.ts';
import { progressItem, progressTargetState, progressTargetRead, type MentionItem, type ProgressItem, type ProgressContextState } from './session-context.ts';
import type { DocumentBody, HealthView, HistoryEntry, PlanActivityState, PlanActivityView, PlanDetail, PlanView, ReadingState, SetupTargets, SetupView, StoreRead } from './model.ts';
import { LIMITS, type PlanActivityRequest } from '../../shared/progress.ts';
import { PlanReadingMemory, RecentMemory, RefreshGate } from './refresh.ts';
import { DigestController, type DigestPanel } from './change-digest.ts';
import { ReturnSummaryController } from './return-summary.ts';
import { returnSummaryOutcome } from './return-summary-view.ts';
import type { ReturnSummaryPanel } from './return-summary-contract.ts';
import { RunsController, type RunsClaim, type RunsPanel } from './runs.ts';
import { CheckpointStore, type CheckpointIdentity } from './change-digest-checkpoint.ts';
import { cleanupCall, userCancelCall, MAX_LIST_PAGES, checkedRelations, readDetail, readPlanHead, readDocument, readHistory, readPlanActivity, readList, setupCall, type DetailResult, type DetailSnapshot, type InboxDemand, type ListScope, type PlanHeadResult, type ReadFailure, type FreshnessResult, type RelationFreshness, type ServiceHost, type SetupResult } from './source.ts';
import { delegationVersion } from './adapter.ts';
import { InboxController, type InboxPanel } from './inbox.ts';
import { childAttention } from './child-plan-progress.ts';
import { DeviceViewState } from './device-view-state.ts';
import { quietCopy, quietDays } from './quiet-plans.ts';
import { cancelCopy, cancelPin, PlanUserCancel } from './plan-user-cancel.ts';
import { countFacts, type CountFacts } from './incomplete-counts.ts';
import { COUNT_CSS, IncompleteCounts } from './incomplete-counts-view.ts';
import { censusFor, type Census } from './census.ts';
import { BOARD_CSS } from './board-style.ts';
import { INBOX_CSS } from './inbox-style.ts';
import { INTENT_CSS } from './intent.ts';
import { createOverlayOwner, type OverlayOwner } from './overlay.ts';
import { OVERLAY_CSS } from './overlay-style.ts';
import { applyDeviceHooks } from './phone-layout.ts';
import { describeDetailFailure, formatHandoff, formatProgressUpdate, formatSummaryOnly } from './summary.ts';
import { CSS } from './style.ts';
import { directoryKey } from './path.ts';
import { LanguageController, type LanguageSnapshot } from './language.ts';
import type { InterfaceLanguage, LanguagePreference } from './i18n.ts';
import { retireSetupSteps } from './setup.ts';
import { incompleteZeroShown, OPENSPEC_CSS, OPENSPEC_ENTRY, OpenSpecReading, settledWorkspaceEntries } from './openspec-shell.ts';

const APP_EN = {
  loading: 'Loading complete plan…', copying: 'Copying…', copied: 'Markdown copied.',
  copyFailed: 'Clipboard unavailable. Select and copy the preview text below.',
  sessionFailed: 'That session could not be opened here.',
  linkFailed: 'Could not open this link.',
  nearbyFocus: 'The row you were on is no longer shown, so focus moved to a nearby row.',
  removedFocus: (tasks: boolean) => `The task you were on was removed, so focus moved to ${tasks ? 'Tasks' : 'its group'}.`,
  focusSuffix: (notice: string, name: string) => `${notice}, so focus moved to ${name}.`,
};
const APP_RU: typeof APP_EN = {
  loading: 'Загрузка полного плана…', copying: 'Копирование…', copied: 'Markdown скопирован.',
  copyFailed: 'Буфер обмена недоступен. Выделите и скопируйте текст сводки ниже.',
  sessionFailed: 'Не удалось открыть эту сессию здесь.',
  linkFailed: 'Не удалось открыть ссылку.',
  nearbyFocus: 'Строка больше не отображается, поэтому фокус перемещён на соседнюю строку.',
  removedFocus: (tasks) => `Задача удалена, поэтому фокус перемещён ${tasks ? 'к задачам' : 'к её группе'}.`,
  focusSuffix: (notice, name) => `${notice}; фокус перемещён к разделу «${name}».`,
};
const APP_ZH: typeof APP_EN = {
  loading: '正在加载完整计划…', copying: '正在复制…', copied: '已复制 Markdown。',
  copyFailed: '剪贴板不可用，请选择并复制下方预览文本。',
  sessionFailed: '无法在此处打开该会话。',
  linkFailed: '无法打开此链接。',
  nearbyFocus: '原先所在行已不再显示，焦点已移到附近的行。',
  removedFocus: (tasks) => `原来所在的任务已移除，焦点已移至${tasks ? '任务' : '其分组'}。`,
  focusSuffix: (notice, name) => `${notice}，因此焦点已移至${name}。`,
};
const APP_COPY: Record<InterfaceLanguage, typeof APP_EN> = { en: APP_EN, ru: APP_RU, 'zh-CN': APP_ZH };

export const REFRESH_MS = 3000;
const withoutTurnObservations = (r: StoreRead): StoreRead => r.plans.some(p => p.turnObservation)
  ? { ...r, plans: r.plans.map(({ turnObservation: _turn, ...p }) => p) } : r;
export const RETRY_MS = 8000;
export const RECENT_SCOPES = 8;
/** Longest a background paint waits for one unchanged text selection (or a selecting drag) inside the frame. */
export const SELECTION_HOLD_MS = 15_000;
/** Plans whose details and confirmed tokens stay cached after the reader leaves them. */
const PART_PLANS = 8;
/** Cadence of the one in-place label ticker (ages and whole-minute elapsed times). */
const LABEL_TICK_MS = 30_000;
// A repaint replaces the root, which would restart each reported-progress animation. Starting them
// at the document timeline's origin keeps one shared phase (they share one period, style.ts), so a
// repaint or a return from hidden shows no jump. Views without motion skip the style read.
function alignMotion(root: Element | null) {
  if (!root?.querySelector('[data-motion="on"]')) return;
  for (const a of root.getAnimations({ subtree: true })) a.startTime = 0;
}
// The browser also restarts animations without a repaint, e.g. when the host shows a hidden frame
// again; those join the shared phase as they start.
document.addEventListener('animationstart', (event) => {
  if (!event.animationName.startsWith('ap-') || !(event.target instanceof Element)) return;
  for (const a of event.target.getAnimations({ subtree: true })) if (a.startTime !== 0) a.startTime = 0;
});

export type Surface = 'panel' | 'status' | 'page';
export type Loadable<T> = { state: 'loading' } | { state: 'ready'; value: T } | { state: 'error'; failure: ReadFailure };

export interface ViewContext<U> {
  host: HostClient;
  ctx: HostReadyContext;
  /** Re-delivered ready hints; presentation only. Device changes repaint, never trigger reads. */
  device?: HostReadyContext['device'];
  session: SessionSnapshot | null;
  directory: string | null;
  /** Native session action validation; null for ordinary opening or a verified target. */
  progressContext?: ProgressContextState | null;
  progressAction?: boolean;
  /** Point read of the clicked plan, independent of the active session's reading. */
  mentionReading?: Loadable<Extract<DetailResult, { ok: true }>>;
  /**
   * Panel only, while a session action pins the scope: return to the host's current session in this
   * frame. A pending hand-off requested just before it survives the transition; replays of the same
   * delivered item are then ignored until the host delivers a different or cleared item.
   */
  progressReset?: () => void;
  health: HealthView | null;
  /** Data for the current scope only (null while that scope is loading or not configured). */
  read: StoreRead | null;
  countFacts: CountFacts;
  failure: ReadFailure | null;
  lastGoodAt: number | null;
  live: LiveSnapshot;
  env: Env;
  language: LanguageSnapshot & { choose: (preference: LanguagePreference) => void };
  quiet: DeviceViewState['quiet'] & { choose: (hide: boolean) => Promise<boolean>; retry: () => void };
  cancelPlan: (plan: PlanView) => ReturnType<PlanUserCancel['view']> | null;
  ui: U;
  setUi: (patch: Partial<U>) => void;
  /**
   * The frame's one overlay owner: which painted dialog or sheet is open, keyed by the reading the
   * shell reconciles in each paint. Open state lives here, not in the nodes the frame replaces.
   */
  overlay: OverlayOwner;
  /** Background data/presentation changed; preserves open pickers and active presses. */
  invalidate: () => void;
  /** Functional update against the latest UI state (safe after an await). */
  updateUi: (fn: (ui: U) => Partial<U>) => void;
  retry: () => void;
  /** Retry the list on its existing coalesced refresh path and wait for that attempt, not a repaint. */
  retryInbox: () => Promise<boolean | null>;
  announce: (text: (locale: InterfaceLanguage) => string, current: () => boolean) => void;
  currentContext: () => boolean;
  sessionSubscriptions: number;
  detail: (plan: PlanView) => Loadable<PlanDetail> | null;
  document: (plan: PlanView) => Loadable<DocumentBody> | null;
  requestDocument: (plan: PlanView) => void;
  history: (plan: PlanView) => Loadable<{ entries: HistoryEntry[]; gap?: boolean; truncated: boolean }> | null;
  requestHistory: (plan: PlanView) => void;
  /** Claim only when painting the selected plan's List. No claim retires the visit. */
  planActivity: (plan: PlanView) => PlanActivityView | null;
  setup: Loadable<SetupView> | null;
  requestSetup: () => void;
  runSetup: (action: SetupAction, targets: SetupTargets | null, confirmed: boolean, expected?: string, current?: () => boolean) => Promise<SetupResult>;
  storage: HostClient['storage'];
  identity: string;
  cleanup: CleanupState;
  requestDelete: (plan: PlanView) => void;
  cancelCleanup: () => void;
  confirmDelete: () => void;
  runCleanup: (action: 'archive' | 'restore', plan: PlanView) => void;
  tidyPlans: () => PlanView[];
  requestTidy: () => void;
  retryTidy: () => void;
  requestSelection: (action: 'archive' | 'restore' | 'delete', selection: SelectionRequest) => void;
  cancelTidy: () => void;
  confirmTidy: () => void;
  undoTidy: () => void;
  moreTidy: () => void;
  deleteTidy: () => void;
  confirmTidyDelete: () => void;
  stopTidy: () => void;
  /** Task-reading state of the plan this view reads in detail; null without a reading identity. */
  reading: ReadingView | null;
  /**
   * One-shot focus hand-off for an action that removes or replaces the control it was activated from
   * (docs/ui.md Restoration). Captured from the current focus: `to` once it is painted (a
   * confirmation's Cancel or opener), otherwise, once that control is gone and focus was lost, the
   * owning section heading with a short notice. Focus moved elsewhere, another frame owning focus or
   * a context change cancels it; it never applies twice.
   */
  handoff: (h: Handoff) => void;
  summary: (plan: PlanView) => SummaryView | null;
  /** Full-page History digest of this plan in the current read; null elsewhere (rail, status). */
  digest: (plan: PlanView) => DigestPanel | null;
  /** Rail/Work Status only. Claim during paint with the whole admitted session list. */
  returnSummary: (plans: readonly PlanView[]) => ReturnSummaryPanel | null;
  /** Proxy whose requests are refused once `current` is false or the frame is disposed. */
  service: (current: () => boolean) => ServiceHost;
  /** Plan metadata of the last complete detail read of this key, or null (not read, loading, failed). */
  detailPlan: (plan: PlanView) => PlanView | null;
  /** Accepted cached read only; failed first-page snapshots are not complete detail. Inert without a consumer. */
  detailResult: (plan: PlanView) => { result: DetailResult; current: () => boolean } | null;
  /** Successful list/search-freshness refresh serial, not a progress revision. */
  refreshSerial: number;
  /**
   * Sub-agent runs of one root with a plan in scope (runs.ts). Call it only while painting an eligible
   * section; a paint without a call retires the visit and any held reply. Null without a store read.
   */
  runs: (claim: Omit<RunsClaim, 'owner' | 'capable'>, census?: Census) => RunsPanel | null;
  /**
   * Source-wide Needs you inbox of the current read (inbox.ts), for surfaces that ask for it
   * (spec.needsYou). Null without a current read; its controls are bound to that store/binding.
   */
  inbox: InboxPanel | null;
  /**
   * The OpenSpec reading of the rail and the board: null unless the entry is built in, the surface is the rail or the board
   * and the service advertises OpenSpec reading. It is the frame's second kind of reading beside the plan reading.
   */
  openspec: OpenSpecReading | null;
}

/** See ViewContext.handoff. `notice` is the outcome; ", so focus moved to <heading>." is appended. */
export interface Handoff {
  to?: string;
  heading?: (root: HTMLElement) => HTMLElement | null;
  notice?: string | ((heading: HTMLElement, locale?: InterfaceLanguage) => string);
  /** Outcome-owned actions cancel the handoff when the attempt fails or its reading is retired. */
  current?: () => boolean;
  /** When the action already uses the frame's stable announcer, the handoff note is visual only. */
  quiet?: boolean;
}

/** One poll's bounded freshness read in place of the list read; `identity` asks for the list read instead. */
export type Freshness = (service: ServiceHost) => Promise<FreshnessResult>;

export type SummaryMode = 'progress' | 'handoff';
export interface SummaryView {
  preview: { generation: number; mode: SummaryMode; text: string | null; message: string; canRetry: boolean; canSummaryOnly: boolean; copying: boolean; status: string } | null;
  /** False when this view is stale (its reading moved on): nothing was opened. */
  open: (mode: SummaryMode, opener?: string) => boolean;
  close: () => void;
  /** Drops the preview without moving focus or scheduling a paint; for a caller that already owns both. */
  retire: () => void;
  copy: () => void;
  retry: () => void;
  summaryOnly: () => void;
}

/** Task-reading controls of one reading identity. A view from a retired identity does nothing. */
export interface ReadingView extends ReadingState {
  /** Latest state of this identity; null once it is retired. */
  current: () => ReadingState | null;
  /** Changes the state and repaints; `then` runs once after that paint, with its root. */
  set: (patch: Partial<ReadingState>, then?: (root: HTMLElement) => void) => void;
  /** Changes the state without a repaint (a jump cursor). */
  remember: (patch: Partial<ReadingState>) => void;
}

export interface ViewSpec<U> {
  surface: Surface;
  /** Session stream budget; remaining host slots are used for worktree discovery (total ≤32). */
  maxSessionSubscriptions: number;
  initialUi: () => U;
  /** Server-side list scope for the current context; null reads health only. */
  scope: (ctx: { session: SessionSnapshot | null; directory: string | null }, ui: U) => ListScope | null;
  wantProjects: (vc: ViewContext<U>) => string[];
  /** Plans whose full detail this view shows right now. */
  wantDetails: (vc: ViewContext<U>) => PlanView[];
  /** Open readings whose head must be checked even without a fresh list row (inbox/search). */
  refreshDetails?: (vc: ViewContext<U>) => PlanView[];
  paint: (root: HTMLElement, vc: ViewContext<U>) => void;
  /** Synchronous presentation decision before paint; must not start reads or change list scope. */
  prepareUi?: (vc: ViewContext<U>) => Partial<U> | null;
  /** After attaching the new DOM, with scroll and actual in-frame focus from before replacement. */
  afterPaint?: (root: HTMLElement, vc: ViewContext<U>, previousPageScroll: number, previousFocus: Element | null) => void;
  /** Same-reading landing when a previously focused surface control disappears. */
  missingFocus?: (root: HTMLElement, id: string) => HTMLElement | null;
  /** Optional native focus continuity seam, with both old and new roots connected. */
  preserveFocus?: (previous: HTMLElement, next: HTMLElement) => void;
  /** Keep a connected region's ancestor chain without requiring state-preserving DOM moves. */
  reconcilePaint?: (previous: HTMLElement, next: HTMLElement) => HTMLElement;
  /** Optional retry notification on the existing successful refresh cadence; no additional poller. */
  refreshed?: (vc: ViewContext<U>) => void;
  quietChanged?: (vc: ViewContext<U>) => void;
  quietSamples?: (vc: ViewContext<U>) => Pick<PlanView, 'lifecycle' | 'reportedAt'>[];
  /** A surface with held previews can refuse an older projection after observing a newer pin. */
  cancelCandidate?: (vc: ViewContext<U>) => PlanView | null;
  /** Synchronous retirement of view-owned reads before UI navigation is committed or painted. */
  beforeUiChange?: (previous: U, next: U) => void;
  /** Called after a store/binding identity change and on context changes, e.g. to restore stored UI. */
  onContext?: (vc: ViewContext<U>) => void;
  /** Only rail/page expose cleanup; the selected plan, including document/history tabs. */
  actionPlan?: (vc: ViewContext<U>) => PlanView | null;
  /** Complete loaded scope; a separate panel reader covers incomplete lists/search. */
  tidyPlans?: (vc: ViewContext<U>) => PlanView[];
  /** `known`: the exact plans an explicit selection or retry names; they are validated, not searched for. */
  tidyScan?: (vc: ViewContext<U>, context: string, includes?: (plan: CleanupPlan) => boolean, allowActive?: boolean, known?: CleanupPlan[]) => CleanupScan | null;
  selectionScope?: (vc: ViewContext<U>) => string;
  tidyArchived?: (vc: ViewContext<U>) => boolean;
  tidyMatching?: (vc: ViewContext<U>) => boolean;
  tidyScope?: (vc: ViewContext<U>) => string;
  /** Whether a counted target is still in the view's scope right now; asked before each cleanup request. */
  tidyMember?: (vc: ViewContext<U>, target: CleanupTarget) => boolean;
  bulkCleanupAvailable?: (vc: ViewContext<U>) => boolean;
  /** `confirmed`: keys whose cleanup receipt succeeded, each with the cleanup generation the receipt returned; given only when a cleanup action ended. */
  forgetPlans?: (keys: Set<string>, ui: U, vc: ViewContext<U>, confirmed?: ReadonlyMap<string, number>, returned?: ReadonlySet<string>) => Partial<U>;
  /**
   * The plan this view reads in full detail and the explicit view scope it is read under (rail: the
   * selected session; board: its own list scope, never the host session). Its task-reading state
   * lives exactly as long as this identity; a plan article painted with `data-reading` uses it.
   */
  reading?: (vc: ViewContext<U>) => { plan: string; scope: string } | null;
  /**
   * Board search only: while it returns a read, each poll (same 3 s / 8 s cadence, visible frames
   * only) runs it instead of the list read, as long as the current scope's list read is shown.
   */
  freshness?: (vc: ViewContext<U>) => Freshness | null;
  /**
   * Retirement of view-owned async work: `reset` with every cache reset (store/binding/integration-account
   * change, setup action, cleanup, list eviction), `hidden` when the frame is hidden, `dispose` on pagehide.
   */
  retire?: (reason: 'reset' | 'hidden' | 'dispose') => void;
  /**
   * Board search only: identity of the part-read selection outside the ordinary reading identity
   * (search run + selection, also for plans outside the loaded list). A change retires in-flight
   * detail/document/history reads exactly like a reading change; null leaves that to the reading.
   */
  partsKey?: (vc: ViewContext<U>) => string | null;
  /** Board search only: plan keys whose detail/document/history caches are kept; others are evicted. Null: no bound. */
  retainParts?: (vc: ViewContext<U>) => ReadonlySet<string> | null;
  /**
   * Needs you inbox demand: `count` (Work Status: the compact count, no waiting times) or `rows`
   * (rail/board: displayed rows with waiting times). Its first window rides on the first list page
   * of each ordinary list read; absent asks for nothing.
   */
  needsYou?: InboxDemand;
}

const FOCUSABLE = 'button,summary,[tabindex],a,input,select,textarea';
const LIST_FILTER = 'list-filter-unfinished';
/** Plan identity of a plan article: plan IDs and item IDs repeat across sources and plans. */
const planScope = (n: Element | null | undefined) => {
  const article = n?.closest<HTMLElement>('article[data-testid^="plan-"]');
  return article ? `${article.dataset.testid}|${article.dataset.source ?? ''}` : null;
};
type FocusKey = NonNullable<ReturnType<typeof focusKey>>;
const focusKey = (root: HTMLElement, active = document.activeElement as HTMLElement | null) => {
  if (!active || !root.contains(active)) return null;
  const owner = active.closest<HTMLElement>('[data-testid]');
  if (!owner) return null;
  const focusables = [...owner.querySelectorAll<HTMLElement>(FOCUSABLE)];
  const picker = owner.dataset.testid === 'plan-selector';
  // `data-focus-key` tells apart repeated controls that share one hook (for example linked-work chips):
  // restoration returns only to the control with the same key, never to its first sibling.
  return { id: owner.dataset.testid!, index: owner === active ? -1 : focusables.indexOf(active), plan: picker ? null : planScope(owner), project: owner.closest<HTMLElement>('[data-project]')?.dataset.project ?? null, reading: !picker && !!active.closest(READING), state: owner.dataset.state ?? null, info: owner.closest<HTMLElement>('[data-info]')?.dataset.info ?? null, key: owner.dataset.focusKey ?? null };
};
const focusOwner = (root: HTMLElement, f: FocusKey) => [...root.querySelectorAll<HTMLElement>(`[data-testid="${CSS_ESCAPE(f.id)}"]`)].find(n =>
  (f.id === 'plan-selector' || planScope(n) === f.plan)
  && (n.closest<HTMLElement>('[data-project]')?.dataset.project ?? null) === f.project
  && (n.dataset.state ?? null) === f.state && (n.closest<HTMLElement>('[data-info]')?.dataset.info ?? null) === f.info
  && (n.dataset.focusKey ?? null) === f.key);

/** Count controls removed by a successful read/dismissal hand focus on within the same scope only. */
const COVERAGE_CONTROL = '[data-testid="incomplete-counts-toggle"],[data-testid="incomplete-counts-more"],[data-testid="incomplete-counts-dismiss"],[data-testid="incomplete-counts-retry"],[data-testid="incomplete-counts-reopen"]';
const coverageFocus = (root: HTMLElement, active = document.activeElement as HTMLElement | null) => {
  if (!active || !root.contains(active) || !active.matches?.(COVERAGE_CONTROL)) return null;
  const scope = active.closest<HTMLElement>('main')?.dataset.countScope;
  return scope ? { scope } : null;
};
function coverageLanding(root: HTMLElement, from: NonNullable<ReturnType<typeof coverageFocus>>) {
  if (root.dataset.countScope !== from.scope) return null;
  return root.querySelector<HTMLElement>('[data-testid="incomplete-counts-toggle"]') ?? root.querySelector<HTMLElement>('[data-testid="incomplete-counts-reopen"]') ?? root.querySelector<HTMLElement>('[data-testid="more-trigger"]');
}

// Task-reading restoration inside a plan article painted with `data-reading` (its canonical task
// hierarchy `ul.ap-items`). Its Tasks section carries `data-complete` only when painted from
// complete detail, with or without task rows; a loading or failed paint has no marker. Rows are `li[data-testid]` (item-*/group-*); a branch's summary is
// its disclosure's `summary`.
const READING = 'article[data-reading]';
const TASKS_HEADING = '.ap-tasks-h';
const COMPLETE_TASKS = '.ap-tasks[data-complete]';
/** Logical focus on a canonical row or its summary, with what a fallback needs from the old paint. */
type Logical = { id: string; summary: boolean; ancestors: string[]; order: string[] };
/** A row line in view and its viewport offset, or (no row in view) the raw page scroll to keep across a loading paint. */
type Anchor = { id: string; top: number; next: string[]; facts?: true } | { scroll: number };
const rowsOf = (list: Element) => [...list.querySelectorAll<HTMLElement>('li[data-testid]')];
const summaryOf = (li: Element) => li.querySelector<HTMLElement>(':scope > details > summary');
/** Not hidden by a filter and not folded inside a closed ancestor disclosure. */
function shownRow(li: HTMLElement, list: Element) {
  if (li.closest('[hidden]')) return false;
  for (let d = li.parentElement?.closest('details'); d && list.contains(d); d = d.parentElement?.closest('details')) if (!d.open) return false;
  return true;
}
function logicalOf(active: Element, list: Element): Logical | null {
  const summary = active.tagName === 'SUMMARY' && !!active.parentElement?.matches('details.ap-group');
  const row = summary ? active.parentElement!.parentElement : active.matches('li[data-testid]') ? active : null;
  if (!(row instanceof HTMLElement) || !row.dataset.testid || !list.contains(row)) return null;
  const ancestors: string[] = [];
  for (let li = row.parentElement?.closest<HTMLElement>('li[data-testid]'); li && list.contains(li); li = li.parentElement?.closest<HTMLElement>('li[data-testid]')) ancestors.push(li.dataset.testid!);
  return { id: row.dataset.testid, summary, ancestors, order: rowsOf(list).map((n) => n.dataset.testid!) };
}
/** Row line (a task's own row or a branch summary), so a tall open branch is not the anchor itself. */
const lineOf = (li: Element) => li.querySelector<HTMLElement>(':scope > .ap-item, :scope > details > summary') ?? (li as HTMLElement);
/**
 * First row line that intersects the viewport, while the document is scrolled. None in view (e.g.
 * the reader is in Readiness above the tasks): no anchor, so plain page-scroll preservation stands.
 */
function anchorOf(list: Element): Anchor | null {
  if (!document.scrollingElement?.scrollTop) return null;
  const rows = rowsOf(list);
  const bottom = document.documentElement.clientHeight;
  for (let i = 0; i < rows.length; i++) {
    const body = rows[i].querySelector<HTMLElement>(':scope > details[open] > .ap-trow-body');
    const facts = body?.getBoundingClientRect();
    // Expanded facts now live inside canonical rows. While reading their top edge,
    // do not anchor the next row below them when these facts change height.
    if (facts && facts.height > 0 && facts.top <= 0 && facts.bottom > 0) return { id: rows[i].dataset.testid!, top: facts.top, next: rows.slice(i + 1).map(n => n.dataset.testid!), facts: true };
    const r = lineOf(rows[i]).getBoundingClientRect();
    if (r.top >= bottom) return null; // rows are in document order: the rest are below the fold too
    if (r.height > 0 && r.bottom > 0) return { id: rows[i].dataset.testid!, top: r.top, next: rows.slice(i + 1).map((n) => n.dataset.testid!) };
  }
  return null;
}
/** Keeps the anchor row (or the next surviving one) at its old viewport offset, or the raw page scroll. */
function applyAnchor(list: Element, anchor: Anchor) {
  if ('scroll' in anchor) { if (document.scrollingElement && document.scrollingElement.scrollTop !== anchor.scroll) document.scrollingElement.scrollTop = anchor.scroll; return; }
  const rows = new Map(rowsOf(list).map((n) => [n.dataset.testid!, n]));
  for (const id of [anchor.id, ...anchor.next]) {
    const li = rows.get(id);
    const target = li && anchor.facts && id === anchor.id ? li.querySelector<HTMLElement>(':scope > details[open] > .ap-trow-body') : li ? lineOf(li) : null;
    const r = li && target && shownRow(li, list) ? target.getBoundingClientRect() : null;
    if (!r?.height) continue;
    const delta = r.top - anchor.top;
    if (Math.abs(delta) >= 1 && document.scrollingElement) document.scrollingElement.scrollTop += delta;
    return;
  }
}
/**
 * Restores logical focus without scrolling: the same row if it is still shown, otherwise the
 * nearest shown ancestor summary, then the Tasks heading after complete removal. A filtered
 * (still recorded) row may use the next/previous shown task; moved focus gets a local notice.
 */
function restoreLogical(article: Element, list: Element, want: Logical, language: InterfaceLanguage, focus = (target: HTMLElement) => target.focus({ preventScroll: true })) {
  const rows = new Map(rowsOf(list).map((n) => [n.dataset.testid!, n]));
  const exact = rows.get(want.id);
  let target: HTMLElement | null = exact && shownRow(exact, list) ? (want.summary ? summaryOf(exact) : null) ?? exact : null;
  const moved = !target;
  for (const id of want.ancestors) {
    if (target) break;
    const li = rows.get(id);
    if (li && shownRow(li, list)) target = summaryOf(li);
  }
  const at = want.order.indexOf(want.id);
  const task = (id: string) => { const li = id.startsWith('item-') ? rows.get(id) : undefined; return li && shownRow(li, list) ? li : null; };
  for (let i = at + 1; exact && !target && i < want.order.length; i++) target = task(want.order[i]);
  for (let i = at - 1; exact && !target && i >= 0; i--) target = task(want.order[i]);
  target ??= article.querySelector<HTMLElement>(TASKS_HEADING);
  if (target) focus(target);
  const notice = article.querySelector('[data-testid="focus-notice"]');
  if (moved && notice) notice.textContent = exact ? APP_COPY[language].nearbyFocus : APP_COPY[language].removedFocus(!!target?.matches(TASKS_HEADING));
}

const scopeKey = (s: ListScope | null) => (s ? `s:${s.session ?? ''}|d:${s.session ? '' : directoryKey(s.directory ?? '')}|a:${s.archived ?? 'exclude'}` : 'none');

/**
 * Preserve only a natively focused canonical task row across a same-reading repaint.
 * Fresh children carry the current paint's controls/closures; no old tree is retained.
 * Called after both roots connect, before the old root is removed (native moveBefore).
 */
export function preserveFocusedTaskRow(previous: HTMLElement, next: HTMLElement) {
  const active = previous.ownerDocument.activeElement;
  if (!(active instanceof HTMLLIElement) || !previous.contains(active) || !active.dataset.testid?.startsWith('item-')) return;
  const before = active.closest<HTMLElement>('article.ap-plan[data-reading]');
  const article = next.querySelector<HTMLElement>('article.ap-plan[data-reading]');
  if (!before || !article || before.dataset.testid !== article.dataset.testid || before.dataset.source !== article.dataset.source) return;
  const list = article.querySelector('ul.ap-items');
  const fresh = list && [...list.querySelectorAll<HTMLLIElement>('li[data-testid]')].find(n => n.dataset.testid === active.dataset.testid);
  const parent = fresh?.parentElement as (HTMLElement & { moveBefore?: (node: Node, before: Node | null) => void }) | null;
  if (!fresh || !list || !shownRow(fresh, list) || !parent || typeof parent.moveBefore !== 'function') return;
  const navigated = active.hasAttribute('data-nav-target');
  for (const a of [...active.attributes]) if (!fresh.hasAttribute(a.name)) active.removeAttribute(a.name);
  for (const a of [...fresh.attributes]) if (active.getAttribute(a.name) !== a.value) active.setAttribute(a.name, a.value);
  if (navigated) active.dataset.navTarget = '';
  active.replaceChildren(...fresh.childNodes);
  parent.moveBefore(active, fresh);
  fresh.remove();
}

export function startView<U>(spec: ViewSpec<U>) {
  // SDK options select on pointerenter, including boundary events caused by layout/scroll
  // beneath a stationary pointer. Such an event must not overwrite arrow-key selection.
  let pointer: { x: number; y: number } | null = null;
  let keyboardPopup = false;
  const popupInput = new AbortController();
  let pressedTarget: Element | null = null;
  let cancelledClick: number | null = null;
  const CLICK_CONTROL = 'button,a,input,select,textarea,summary,[role="option"],[role="menuitem"]';
  /**
   * Text being selected or already selected inside the root: a repaint would wipe it. `textPress`: a press on
   * selectable text that may become a selecting drag. `textHold`: when the current selection last changed;
   * `over` once its time is up or the reader moved on to a control. A changed selection starts a new hold.
   */
  type TextHold = { since: number; over: boolean } | null;
  let textPress: object | null = null, textHold: TextHold = null, pressHold: TextHold = null;
  const textSelected = () => {
    const s = document.getSelection?.();
    return !!s && !s.isCollapsed && s.rangeCount > 0 && s.getRangeAt(0).intersectsNode(mount!);
  };
  /** Milliseconds a background paint still waits for the reader's text selection; 0 paints now. */
  function selectionWait() {
    if (!textPress && !textSelected()) { textHold = null; return 0; }
    textHold ??= { since: performance.now(), over: false };
    const left = textHold.since + SELECTION_HOLD_MS - performance.now();
    if (left <= 0) textHold.over = true;
    return textHold.over ? 0 : left;
  }
  document.addEventListener('pointerdown', e => {
    const target = e.target as Element;
    cancelledClick = null;
    const inside = e.button === 0 && !!target?.closest?.('#root'), control = inside && !!target.closest(CLICK_CONTROL);
    pressedTarget = control ? target : null;
    pressHold = textHold;
    // The map canvas and other unselectable surfaces keep painting while they are dragged.
    textPress = inside && !control && getComputedStyle(target).userSelect !== 'none' ? {} : null;
    // A release outside this iframe must still reach the press owner. If capture
    // cannot be acquired, do not leave an unbounded paint deferral behind.
    if (pressedTarget) { try { pressedTarget.setPointerCapture(e.pointerId); } catch { pressedTarget = null; } }
  }, { capture: true, signal: popupInput.signal });
  const releasePress = (event?: Event) => {
    const press = textPress;
    // pointerup precedes click: the row under it stays until its own handler has run.
    if (press) requestAnimationFrame(() => { if (textPress === press) { textPress = null; schedule(); } });
    if (!pressedTarget) return;
    const target = pressedTarget;
    if (event?.type === 'pointerup') {
      const e = event as PointerEvent;
      // Capture retargets click even after an outside release. Preserve ordinary
      // control cancellation semantics rather than activating an abandoned press.
      const hit = document.elementFromPoint(e.clientX, e.clientY);
      if (!target.closest(CLICK_CONTROL)?.contains(hit)) cancelledClick = e.pointerId;
    }
    // pointerup precedes click. Keep its target alive through native click dispatch.
    requestAnimationFrame(() => { if (pressedTarget === target) { pressedTarget = null; cancelledClick = null; schedule(); } });
  };
  document.addEventListener('click', e => {
    if (cancelledClick !== null && (e as PointerEvent).pointerId === cancelledClick) { e.preventDefault(); e.stopImmediatePropagation(); }
  }, { capture: true, signal: popupInput.signal });
  document.addEventListener('pointerup', releasePress, { capture: true, signal: popupInput.signal });
  document.addEventListener('pointercancel', releasePress, { capture: true, signal: popupInput.signal });
  document.addEventListener('lostpointercapture', releasePress, { capture: true, signal: popupInput.signal });
  window.addEventListener('blur', releasePress, { signal: popupInput.signal });
  document.addEventListener('selectionchange', () => {
    const held = textHold;
    textHold = textPress || textSelected() ? { since: performance.now(), over: false } : null;
    if (held && !textHold) schedule();
  }, { signal: popupInput.signal });
  // Using a control ends the hold, so its result is never kept waiting by text left selected elsewhere. A press that
  // itself selected the text (a drag across a row's title) is not such a use; a keyboard click (detail 0) is.
  const endTextHold = (e: Event) => {
    if (!textHold || textHold.over || !(e.target as Element | null)?.closest?.(CLICK_CONTROL) || e.type === 'click' && (e as MouseEvent).detail > 0 && textHold !== pressHold) return;
    textHold.over = true; schedule();
  };
  for (const type of ['click', 'input', 'change'] as const) document.addEventListener(type, endTextHold, { capture: true, signal: popupInput.signal });
  const pointerMoved = (e: PointerEvent) => {
    const moved = pointer !== null && (pointer.x !== e.clientX || pointer.y !== e.clientY);
    pointer = { x: e.clientX, y: e.clientY };
    if (moved) keyboardPopup = false;
  };
  document.addEventListener('pointermove', pointerMoved, { capture: true, signal: popupInput.signal });
  document.addEventListener('keydown', e => {
    if ((e.target as Element)?.closest('[role="menu"],[role="listbox"],[aria-haspopup="menu"],[aria-haspopup="listbox"]')) keyboardPopup = true;
  }, { capture: true, signal: popupInput.signal });
  document.addEventListener('pointerenter', e => {
    pointerMoved(e);
    if (keyboardPopup && (e.target as Element)?.matches?.('[role="menuitem"],[role="option"]')) e.stopImmediatePropagation();
  }, { capture: true, signal: popupInput.signal });
  const host = connectHost();
  const mount = document.getElementById('root');
  if (!mount) throw new Error('Missing #root');
  // An unfocused document can still remember its former active control. Calling
  // focus() there would take focus from the host/sibling frame, so retain only a
  // target in the current paint until this frame genuinely regains focus.
  let deferredFocus: HTMLElement | null = null;
  const emptyFocus = (active: Element | null) => !active || active === document.body || !active.isConnected;
  const returnFocus = () => {
    if (!emptyFocus(document.activeElement)) { deferredFocus = null; return; }
    // Window focus can precede focusin on the control the user actually chose.
    queueMicrotask(() => {
      if (disposed || !(document.hasFocus?.() ?? true)) return;
      const target = deferredFocus;
      deferredFocus = null;
      if (target?.isConnected && mount.contains(target) && emptyFocus(document.activeElement)) target.focus({ preventScroll: true });
    });
  };
  document.addEventListener('focusin', returnFocus, { signal: popupInput.signal });

  let ctx: HostReadyContext | null = null;
  let session: SessionSnapshot | null = null;
  let directory: string | null = null;
  let hostSession: SessionSnapshot | null = null;
  let hostDirectory: string | null = null;
  let item: ProgressItem = { kind: 'ordinary' };
  let mentionDetail: DetailResult | null = null;
  const sessionAction = () => item.kind === 'target' || item.kind === 'invalid';
  /** Delivered item the user explicitly reset away from in this frame; never stored. */
  let resetItem: string | null = null;
  let itemBeforeReady = false;
  const targetState = () => item.kind === 'invalid' ? 'invalid' as const : item.kind === 'target' ? progressTargetState(item.target, live.snapshot) : null;
  let health: HealthView | null = null;
  let read: StoreRead | null = null;
  let readScope = '';
  let readSig = '';
  let identity = '';
  let failure: ReadFailure | null = null;
  let lastGoodAt: number | null = null;
  let ui = spec.initialUi();
  const versions = { data: 0, live: 0, ui: 0, ctx: 0 };
  // Falls back to the plan heading when a dialog's opener is not painted; `commit` runs each paint.
  const overlay = createOverlayOwner({ repaint: () => { versions.ui++; schedule(); }, root: () => mount, fallback: 'plan-title' });
  let paintedKey = '';
  let paintedFocusIdentity = '';
  let paintedUi = -1;
  let contextGeneration = 0;
  let paintedContextGeneration = -1;
  let liveSig = '';
  let timer: ReturnType<typeof setTimeout> | null = null;
  let labelTimer: ReturnType<typeof setTimeout> | null = null;
  let labelDue = 0;
  let disposed = false;
  let renderQueued = false;
  let languageSignature = '';
  let localLanguageAction = false;
  let languageFocus = false;
  let paintedLanguage: InterfaceLanguage | null = null;
  let paintedLanguageSignature = '';
  let languagePaint = false;
  const language = new LanguageController({ storage: host.storage, changed: () => {
    const signature = JSON.stringify(language.snapshot());
    if (disposed || signature === languageSignature) return;
    languageSignature = signature;
    // A remote language change is a background paint: leave an independent popup alone.
    if (localLanguageAction) versions.ui++; else versions.ctx++;
    schedule();
  } });
  if (document.visibilityState === 'hidden') language.hidden();
  /**
   * `revision`: of the value (a read may return a newer one than requested). `requested`: the listed
   * revision the read was started for, so a reply ahead of a lagging list is read once, not on every
   * paint until the list catches up. `listRead`: for a failed read, the list read it failed under;
   * it is retried after a newer one. `captureEnabled`: list envelope state at read start;
   * capture toggles change this metadata without advancing either plan revision.
   * `requestedToken`: the list's waiting-delegation token when the read started. A changed token
   * alone re-reads in the background (`refreshing`) while the ready detail stays painted; its
   * overlay is gated on token equality, so a stale note is never shown. `tokenRead`: the list read
   * a failed token refresh ran under; it is retried after a newer one.
   */
  type DelegationToken = PlanView['delegationToken'];
  const details = new Map<string, { revision: number; requested: number; cleanup: number; requestedCleanup: number; captureEnabled: boolean | undefined; generation: number; value: Loadable<PlanDetail>; result?: DetailResult; historical?: DetailSnapshot; listRead?: number; requestedToken?: DelegationToken; refreshing?: { token: DelegationToken }; tokenRead?: number; fresherRelations?: RelationFreshness }>();
  /** Waiting-delegation notes are painted on task rows; Work Status has none, so it never asks. */
  const asksIntent = spec.surface !== 'status';
  // Reported durations belong to the selected rail/board reading, never Work Status.
  const asksDurations = spec.surface !== 'status';
  let listReads = 0;
  /** A shown plan whose detail or token refresh failed repaints so it is retried; one the reader left never does. */
  const wantedDetailFailed = () => {
    const vc = context();
    return !!vc.read && spec.wantDetails(vc).some(p => { const d = details.get(p.key); return d?.value.state === 'error' || d?.tokenRead !== undefined; });
  };
  /** Keeps the most recently shown plans' details and confirmed tokens; a wanted plan or a read in flight is never evicted. */
  function trimDetails(vc: ViewContext<U>) {
    const wanted = new Set([...spec.wantDetails(vc), ...spec.refreshDetails?.(vc) ?? []].map(p => p.key));
    for (const key of wanted) { const d = details.get(key); if (d) { details.delete(key); details.set(key, d); } }
    const busy = (key: string) => { const d = details.get(key); return wanted.has(key) || headReads.has(key) || d?.value.state === 'loading' || !!d?.refreshing; };
    for (const cache of [details, confirmedTokens]) for (const key of cache.keys()) {
      if (cache.size <= PART_PLANS) break;
      if (!busy(key)) cache.delete(key);
    }
  }
  /** `capture`: of a loaded body, the capture its text came from; of a read in flight, the listed one it was asked for. */
  const documents = new PlanReadingMemory<{ capture: number | undefined; value: Loadable<DocumentBody> }>();
  const histories = new PlanReadingMemory<Loadable<{ entries: HistoryEntry[]; gap?: boolean; truncated: boolean }>>();
  let setup: Loadable<SetupView> | null = null;
  let detailQueue: Promise<void> = Promise.resolve();
  let cacheGeneration = 0;
  let cleanup = initialCleanup();
  let cleanupBusy = false;
  /**
   * The request that holds the busy state; 0 when none. A cleanup request, bulk or single-plan, completes
   * only while it still holds it: an account, store or binding change the frame observed releases it (and
   * clears it for good, also after a switch away and back), so a late answer can neither release nor wipe
   * a newer request.
   */
  let cleanupToken = 0;
  let cleanupSeq = 0;
  const claimCleanup = () => { cleanupBusy = true; return cleanupToken = ++cleanupSeq; };
  /** True when `token` still held the busy state, which is released with it. */
  const releaseCleanup = (token: number) => {
    if (cleanupToken !== token) return false;
    cleanupBusy = false; cleanupToken = 0;
    return true;
  };
  /** An account change the host announced, or a store or binding change a list reply showed. */
  const observeSwitch = () => { cleanupBusy = false; cleanupToken = 0; };
  let cleanupFocus: string | null = null;
  /**
   * A deferred focus move is decided when it is applied: `from` is the cleanup control it was queued from
   * (null: no control had focus). `undefined` for an explicit move, which is never rechecked.
   */
  let cleanupFocusFrom: string | null | undefined;
  const askFocus = (id: string | null, from?: string | null) => { cleanupFocus = id; cleanupFocusFrom = id ? from : undefined; };
  const controlId = (el: Element | null) => el?.closest<HTMLElement>('[data-testid]')?.dataset.testid ?? '';
  /** The result object the last paint showed; a refresh expires only a result that was shown. */
  let paintedResult: object | null = null;
  let tidyReconcile = false;
  let handoff: (Handoff & { from: FocusKey }) | null = null;
  /** The hand-off's short notice, kept while focus stays on that heading (repaints rebuild the root). */
  let handoffNote: { hook: string; notice: NonNullable<Handoff['notice']>; quiet?: boolean } | null = null;
  let digests: DigestController | null = null;
  let returnSummary: ReturnSummaryController | null = null;
  let returnScopeFresh = false;
  let returnRefreshSerial = 0;
  let returnSave: 'saved' | 'failed' | null = null;
  let paintedReturnSave: 'saved' | 'failed' | null = null;
  let returnAnnouncement = 0;
  const retireReturnSummary = () => {
    returnSummary?.hidden();
    returnSave = null;
    returnAnnouncement++;
  };
  function refreshReturnSummary() {
    if (returnRefreshSerial === listReads) return;
    returnRefreshSerial = listReads;
    returnSummary?.refresh();
  }
  let runs: RunsController | null = null;
  // Created only for surfaces that show the inbox; continuation reads share the guarded proxy.
  let lastQuietHide = true;
  let quietClock = '';
  // The rail pre-mounts an empty status region outside the repainting root.
  // Other surfaces only need it when an action has something to announce.
  let statusAnnouncer = mount.nextElementSibling?.id === 'frame-status' ? mount.nextElementSibling : null;
  let statusAnnouncement = 0;
  function announceStatus(text: () => string, current = () => true) {
    if (!statusAnnouncer) {
      statusAnnouncer = el('p', 'ap-sr');
      statusAnnouncer.setAttribute('role', 'status');
      statusAnnouncer.setAttribute('aria-atomic', 'true');
      mount!.after(statusAnnouncer);
    }
    const node = statusAnnouncer, version = ++statusAnnouncement;
    node.textContent = '';
    requestAnimationFrame(() => { if (!disposed && version === statusAnnouncement && current() && node.isConnected) node.textContent = text(); });
  }
  const deviceView = spec.needsYou ? new DeviceViewState(host.storage, () => {
    if (deviceView!.quiet.hide !== lastQuietHide) {
      lastQuietHide = deviceView!.quiet.hide;
      if (ctx) spec.quietChanged?.(context());
    }
    versions.data++; schedule();
  }, spec.surface !== 'status') : null;
  function refreshQuietClock() {
    if (!deviceView || !ctx || spec.surface === 'status') return;
    // Compare the classifications, not the clock itself, on the existing refresh path.
    const now = Date.now();
    const dayKey = (p: Pick<PlanView, 'lifecycle' | 'reportedAt'>) => quietDays(p, now);
    const vc = context(), current = spec.actionPlan?.(vc);
    const key = JSON.stringify([read?.plans.map(dayKey), current && dayKey(current), spec.quietSamples?.(vc).map(dayKey)]);
    if (quietClock !== key) { quietClock = key; versions.data++; }
  }
  const incomplete = new IncompleteCounts(() => bump());
  let paintedRuns: RunsPanel | null = null;
  let paintedCensus: Census | null = null;
  let paintedRunScope = '';
  const inbox = spec.needsYou ? new InboxController({
    device: deviceView ?? undefined,
    service: (current) => guardedHost(current),
    visible: () => document.visibilityState !== 'hidden',
    changed: (action) => { if (action) versions.ui++; else versions.data++; schedule(); },
  }) : null;
  // connection.account is integration-link state, not an authenticated host-user boundary.
  const digestIdentity = (p: Pick<PlanView, 'sourceId' | 'id'>, r: Pick<StoreRead, 'storeId' | 'binding'>): CheckpointIdentity => ({ integrationAccount: ctx?.connection?.account || null, storeId: r.storeId, binding: { sourceId: r.binding.sourceId, verified: r.binding.verified }, source: p.sourceId, plan: p.id });
  /** Scope the current read generation is for; context changes that keep it do not re-read. */
  let requestedScope = '';
  type PreviewBinding = { selection: string; key: string; plan: PlanView };
  type Preview = Omit<NonNullable<SummaryView['preview']>, 'status'> & { binding: PreviewBinding; opener: string; language: InterfaceLanguage; copyState: 'idle' | 'copying' | 'copied' | 'failed'; result?: DetailResult; historical?: DetailSnapshot; summaryOnly?: boolean };
  let preview: Preview | null = null;
  let previewGeneration = 0;
  let previewScopeKey: string | null = null;
  let previewSelection: string | null = null;
  let previewFocus: { selection: string; hook: string; generation?: number } | null = null;
  // A disabled replacement loses focus to body. Recover only that gap, and only
  // while this frame still owns focus.
  const canReturnCopyFocus = () => (document.hasFocus?.() ?? true) &&
    (!document.activeElement || document.activeElement === document.body || (document.activeElement as HTMLElement).dataset?.testid === 'summary-copy');

  function previewBinding(vc: ViewContext<U>, p: PlanView): PreviewBinding | null {
    const target = spec.reading?.(vc);
    if (disposed || spec.surface === 'status' || !vc.read || !target || target.plan !== p.key || !vc.read.plans.includes(p)) return null;
    const selection = JSON.stringify([ctx?.connection?.account ?? '', identity, spec.surface, target.scope, p.sourceId, p.id]);
    return { selection, key: JSON.stringify([selection, p.revision, p.cleanup?.revision ?? 0, cacheGeneration, vc.read.captureEnabled]), plan: p };
  }
  function currentPreviewBinding(): PreviewBinding | null {
    if (!ctx || disposed) return null;
    const vc = context();
    const target = spec.reading?.(vc);
    const p = target && vc.read?.plans.find((p) => p.key === target.plan);
    return p ? previewBinding(vc, p) : null;
  }
  function freshPreview(binding: PreviewBinding, mode: SummaryMode, opener = 'plan-actions'): Preview {
    const locale = language.snapshot().language;
    return { binding, mode, opener, language: locale, generation: ++previewGeneration, text: null, message: APP_COPY[locale].loading, canRetry: false, canSummaryOnly: false, copying: false, copyState: 'idle' };
  }
  /** Synchronous retirement also covers two selection changes before the next paint. */
  function reconcilePreview() {
    let binding = currentPreviewBinding();
    if ((binding?.selection ?? null) !== previewSelection) {
      // An obsolete selected-plan read must not hold the next selection behind its queue,
      // nor issue more continuation pages when a held reply is released.
      if (previewSelection !== null) { retireParts(); binding = currentPreviewBinding(); }
      previewSelection = binding?.selection ?? null;
    }
    if ((binding?.key ?? null) !== previewScopeKey) { previewScopeKey = binding?.key ?? null; previewGeneration++; }
    if (!preview) return;
    if (!binding || binding.selection !== preview.binding.selection) { preview = null; previewFocus = null; previewGeneration++; }
    else if (binding.key !== preview.binding.key) preview = freshPreview(binding, preview.mode, preview.opener);
  }
  function matchesSnapshot(s: DetailSnapshot, p: PlanView) {
    return !!read && s.identity.storeId === read.storeId && s.identity.binding.sourceId === read.binding.sourceId && s.identity.binding.verified === read.binding.verified && s.identity.sourceId === p.sourceId && s.identity.planId === p.id;
  }
  function preparePreview() {
    reconcilePreview();
    let bound = preview;
    if (!bound) return;
    const locale = language.snapshot().language;
    if (bound.language !== locale) {
      const r = bound.result;
      const text = bound.summaryOnly && bound.historical && r && !r.ok ? formatSummaryOnly(bound.historical, r.cause, locale)
        : r?.ok && r.snapshot && matchesSnapshot(r.snapshot, bound.binding.plan) ? (bound.mode === 'progress' ? formatProgressUpdate(r, locale) : formatHandoff(r, locale)) : null;
      const message = !r ? APP_COPY[locale].loading : !r.ok ? describeDetailFailure(r.cause, locale) : text === null ? describeDetailFailure({ kind: 'identity-contract' }, locale) : '';
      preview = bound = { ...bound, language: locale, text, message, generation: ++previewGeneration, copying: false, copyState: 'idle' };
    }
    const p = bound.binding.plan;
    const c = details.get(p.key);
    if (!c?.result || c.captureEnabled !== read?.captureEnabled || c.result === bound.result || c.requested !== p.revision && c.revision !== p.revision) return;
    const r = c.result;
    // A complete read ahead of the list waits for the list, without another read per paint.
    if (r.ok && (r.plan.revision !== p.revision || (r.plan.cleanup?.revision ?? 0) !== (p.cleanup?.revision ?? 0))) return;
    if (currentPreviewBinding()?.key !== bound.binding.key) return;
    // An explicit historical choice stays selectable through further background failures.
    // User actions and binding changes create a fresh preview; a complete read replaces it.
    if (bound.summaryOnly && !r.ok) return;
    // Complete matching cached reads remain reusable; degraded snapshots cannot cross a
    // retired reading generation (including leaving and returning to the same selection).
    const historical = c.generation === cacheGeneration ? r.snapshot ?? c.historical : undefined;
    const valid = historical && matchesSnapshot(historical, p) ? historical : undefined;
    const text = r.ok && r.snapshot && matchesSnapshot(r.snapshot, p) ? (bound.mode === 'progress' ? formatProgressUpdate(r, locale) : formatHandoff(r, locale)) : null;
    const refreshed = { result: r, historical: valid, text, summaryOnly: false,
      message: r.ok ? (text === null ? describeDetailFailure({ kind: 'identity-contract' }, locale) : '') : describeDetailFailure(r.cause, locale), canRetry: text === null, canSummaryOnly: !r.ok && !!valid };
    // A same-binding poll may replace the detail (e.g. confirm its delegation token)
    // without changing the Markdown. Keep the copy callback and selection's generation.
    if (text !== null && text === bound.text) Object.assign(bound, refreshed);
    else preview = { ...bound, ...refreshed, generation: ++previewGeneration, copying: false, copyState: 'idle' };
  }
  function summaryView(p: PlanView): SummaryView | null {
    reconcilePreview();
    const binding = previewBinding(context(), p);
    if (!binding) return null;
    const bound = preview;
    const generation = previewGeneration;
    const current = () => !disposed && generation === previewGeneration && currentPreviewBinding()?.key === binding.key;
    const active = () => current() && !!bound && preview === bound;
    const shown = bound?.binding.key === binding.key ? bound : null;
    const text = shown?.text ?? null;
    const copy = APP_COPY[language.snapshot().language];
    const status = !shown || shown.copyState === 'idle' ? '' : shown.copyState === 'copying' ? copy.copying : shown.copyState === 'copied' ? copy.copied : copy.copyFailed;
    return {
      preview: shown ? { generation: shown.generation, mode: shown.mode, text, message: shown.message, canRetry: shown.canRetry, canSummaryOnly: shown.canSummaryOnly, copying: shown.copying, status } : null,
      open: (mode, opener) => {
        if (!current()) return false;
        preview = freshPreview(binding, mode, opener); versions.ui++; schedule();
        return true;
      },
      retire: () => {
        if (!active()) return;
        preview = null; previewGeneration++;
      },
      close: () => {
        if (!active()) return;
        previewFocus = { selection: binding.selection, hook: bound!.opener };
        preview = null; previewGeneration++; versions.ui++; schedule();
      },
      retry: () => {
        if (!active() || !bound!.canRetry) return;
        // Reuse the existing detail queue; preserve only its validated historical summary.
        preview = freshPreview(binding, bound!.mode, bound!.opener); loadDetails([p], true); versions.ui++; schedule(); retry();
      },
      summaryOnly: () => {
        if (!active() || !bound!.canSummaryOnly || !bound!.historical || !bound!.result || bound!.result.ok || !matchesSnapshot(bound!.historical, p)) return;
        preview = { ...bound!, generation: ++previewGeneration, text: formatSummaryOnly(bound!.historical, bound!.result.cause, bound!.language), summaryOnly: true, canSummaryOnly: false, copyState: 'idle' };
        versions.ui++; schedule();
      },
      copy: () => {
        // The user click authorizes exactly this immutable displayed string, never a later read.
        if (!active() || text === null || bound!.copying) return;
        bound!.copying = true; bound!.copyState = 'copying'; versions.ui++; schedule();
        const finish = (success: boolean) => {
          if (!active()) return; // an OS write cannot be revoked; its retired feedback can be discarded
          bound!.copying = false;
          bound!.copyState = success ? 'copied' : 'failed';
          announceStatus(() => success ? copy.copied : copy.copyFailed, active);
          if (canReturnCopyFocus()) previewFocus = { selection: binding.selection, hook: 'summary-copy', generation: bound!.generation };
          versions.ui++; schedule();
        };
        try {
          const clipboard = globalThis.navigator?.clipboard;
          if (!clipboard?.writeText) { finish(false); return; }
          void clipboard.writeText(text).then(() => finish(true), () => finish(false));
        } catch { finish(false); }
      },
    };
  }
  /**
   * Task-reading state of the current reading identity (spec.reading). Replaced, never carried
   * over, when the identity changes; cleared with the caches on authority resets and disposal.
   */
  /** `parked`/`parkedControl`: a task row or a task-view control whose focus waits at Tasks during a loading paint. */
  type Reading = { key: string; plan: string; state: ReadingState; open: Map<string, boolean>; anchor: Anchor | null; parked: Logical | null; parkedControl: FocusKey | null; then: ((root: HTMLElement) => void)[];
    positionId?: string; pagePositions?: Map<string, number>; documentPosition?: { key: string; top: number };
  };
  let reading: Reading | null = null;
  /** The reading the current DOM was painted under: only its own paint is harvested. */
  let paintedReading: Reading | null = null;
  const clearReading = () => { deferredFocus = null; retireReadingUi(); reading = null; paintedReading = null; };
  function readingView(): ReadingView | null {
    const bound = reading;
    if (!bound) return null;
    const live = () => !disposed && reading === bound;
    return {
      ...bound.state,
      current: () => (live() ? bound.state : null),
      set: (patch, then) => {
        if (!live()) return;
        bound.state = { ...bound.state, ...patch };
        if (then) bound.then.push(then);
        versions.ui++; schedule();
      },
      remember: (patch) => { if (live()) bound.state = { ...bound.state, ...patch }; },
    };
  }
  const memory = new RecentMemory<{ read: StoreRead; sig: string; health: HealthView; at: number }>(RECENT_SCOPES);
  // Authority of a remembered read: this frame's integration account and the service's store + binding.
  // (A frame document belongs to one host server; a runtime switch reloads the frame.)
  const memoryKey = (key: string) => `${ctx?.connection?.account ?? ''}|${identity}#${key}`;

  type ActivityVisit = { key: string; revision: number; value: PlanActivityState };
  let activity: ActivityVisit | null = null;
  let activityClaimed = false;
  function claimActivity(vc: ViewContext<U>, p: PlanView): PlanActivityView | null {
    const target = spec.reading?.(vc), r = vc.read;
    if (!r || target?.plan !== p.key || document.visibilityState === 'hidden') return null;
    const request = { storeId: r.storeId, binding: r.binding, source: p.sourceId, plan: p.id, cleanupRev: p.cleanup?.revision ?? 0 };
    const key = JSON.stringify([ctx?.connection?.account ?? '', identity, target.scope, p.key, request.cleanupRev]);
    if (activity?.key !== key) activity = { key, revision: p.revision, value: { state: 'closed' } };
    const visit = activity;
    visit.revision = p.revision;
    activityClaimed = true;
    const live = () => !disposed && activity === visit && document.visibilityState !== 'hidden';
    const repaint = () => { versions.ui++; schedule(); };
    return { value: visit.value, act: action => {
      if (!live()) return;
      const state = visit.value;
      if (action === 'close') { visit.value = { state: 'closed' }; repaint(); return; }
      let through: number, pin: number;
      if (state.state === 'closed') {
        if (action !== 'open') return;
        through = pin = visit.revision;
      } else {
        pin = state.pin;
        if (action === 'retry' && state.state === 'failure') through = state.through;
        else if (action === 'older' && state.state === 'ready' && state.nextThrough !== null) through = state.nextThrough;
        else if (action === 'newer' && state.state === 'ready' && state.through < pin) through = Math.min(pin, state.through + LIMITS.pageSize);
        else return;
      }
      const pending = visit.value = { state: 'loading', pin, through };
      const current = () => live() && visit.value === pending;
      repaint();
      void readPlanActivity(guardedHost(current), { ...request, through } satisfies PlanActivityRequest).then(result => {
        if (!current()) return;
        visit.value = result.ok ? { state: 'ready', pin, through, rows: result.rows, nextThrough: result.nextThrough }
          : { state: 'failure', pin, through };
        repaint();
      });
    } };
  }

  const bump = () => { versions.data++; schedule(); };
  const retireParts = () => {
    activity = null;
    cacheGeneration++; detailQueue = Promise.resolve();
    if (preview) preview = freshPreview(preview.binding, preview.mode, preview.opener);
    for (const [key, value] of details) if (value.value.state === 'loading') details.delete(key); else if (value.refreshing) details.set(key, { ...value, refreshing: undefined });
    documents.deleteWhere(entry => entry.value.value.state === 'loading');
    histories.deleteWhere(entry => entry.value.state === 'loading');
  };
  const resetCaches = (sameReturnVisit = false) => {
    cancellation?.retire(); retireParts(); details.clear(); confirmedTokens.clear(); documents.clear(); histories.clear(); memory.clear(); runs?.retire(); inbox?.retire('reset');
    if (!sameReturnVisit) retireReturnSummary();
    spec.retire?.('reset');
  };
  /**
   * Hide boundary: in-flight detail reads are retired, so a held reply released while hidden
   * issues no continuation page and paints nothing; becoming visible reads them again. Completed
   * details (and their timing anchors) stay cached.
   */
  let detailsDeferred = false;
  const retireHiddenDetails = () => {
    for (const [key, value] of details) {
      if (value.value.state === 'loading') { details.delete(key); detailsDeferred = true; }
      else if (value.refreshing) { details.set(key, { ...value, refreshing: undefined }); detailsDeferred = true; }
    }
    if (detailsDeferred) detailQueue = Promise.resolve();
  };
  /** Without cleanup support a count or confirmation must not return with it; a finished result stays (its actions need support). */
  const retirePendingTidy = (h: { planCleanup?: 1 }) => {
    if (h.planCleanup === 1 || !cleanup.tidy || cleanup.tidy.result || cleanupBusy) return;
    // The old callbacks die with the state; the repaint is background data, never an explicit UI action.
    cleanup.tidy.scan?.cancel(); cleanup = { ...cleanup, tidy: undefined }; versions.data++;
  };
  /**
   * `confirmed`: plans a cleanup receipt took out of view, each with the cleanup generation the receipt returned;
   * `returned`: plans a receipt put back (Undo).
   */
  /** Callers choose how the change repaints: an explicit action or refresh bumps `versions.ui`, a run's own end `versions.data`. */
  const forgetPlans = (keys: Set<string>, confirmed?: ReadonlyMap<string, number>, returned?: ReadonlySet<string>) => {
    if (reading && keys.has(reading.plan)) clearReading();
    if (keys.size && spec.forgetPlans) ui = { ...ui, ...spec.forgetPlans(keys, ui, context(), confirmed, returned) };
  };

  /**
   * Plan action support is what the service last said, whichever list is shown.
   */
  const AFTER_CLEANUP_FACTS = new Set(['planChangeDigests', 'planTaskSearch', 'documentCaptureComparison', 'subagentRuns', 'needsYouInbox', 'delegationIntent', 'reportedDurations']);
  const withCleanupFacts = (base: HealthView, latest: HealthView | null): HealthView => {
    if (!latest || base.planCleanup === latest.planCleanup && base.planCleanupActive === latest.planCleanupActive && base.planUserCancel === latest.planUserCancel) return base;
    const { planCleanup: _support, planCleanupActive: _active, planUserCancel: _cancel, ...rest } = base;
    // Same key order as a parsed reply (adapter.ts), so the signature of this health equals that of the next identical reply.
    const merged: Record<string, unknown> = {};
    let placed = false;
    const place = () => {
      if (placed) return;
      placed = true;
      if (latest.planCleanup === 1) merged.planCleanup = 1;
      if (latest.planCleanupActive === 1) merged.planCleanupActive = 1;
      if (latest.planUserCancel === 1) merged.planUserCancel = 1;
    };
    for (const [name, value] of Object.entries(rest)) { if (AFTER_CLEANUP_FACTS.has(name)) place(); merged[name] = value; }
    place();
    return merged as unknown as HealthView;
  };

  /** The list scope changed: show its remembered validated read (if any) until the new read lands. */
  function adoptScope(key: string) {
    if (key === readScope || !identity) return;
    const hit = memory.get(memoryKey(key));
    if (!hit) return; // unknown scope: loading, never another scope's data
    // The remembered list is shown; the cleanup facts stay those of the latest accepted health reply.
    const shown = withCleanupFacts(hit.health, health);
    // The remembered signature describes the remembered health. With other facts it is recomputed, so a
    // read equal to the remembered one still replaces them when the service says something else.
    read = hit.read; readScope = key; readSig = shown === hit.health ? hit.sig : JSON.stringify([key, shown, hit.read]); health = shown; lastGoodAt = hit.at;
    versions.data++;
  }

  const live = new LiveWorkspace(host, spec.maxSessionSubscriptions, () => {
    const sig = JSON.stringify([live.snapshot.projectsState, live.snapshot.projects, [...live.snapshot.worktrees], [...live.snapshot.sessions], live.snapshot.capped]);
    if (sig !== liveSig) {
      liveSig = sig; versions.live++;
      if (ctx && sessionAction() && scopeMoved()) {
        contextGeneration++; versions.ctx++; clearReading(); spec.onContext?.(context()); retry();
      }
      schedule();
    }
  });

  const currentScope = () => item.kind === 'mention' || targetState() ? null : spec.scope({ session, directory }, ui);
  // The proxy cannot abort an already sent request. Retired reads must also stop
  // issuing continuation pages after a held health/detail/document reply arrives.
  const guardedHost = (current: () => boolean): ServiceHost => {
    const isReadCurrent = () => !disposed && current();
    return {
      isReadCurrent,
      serviceRequest: request =>
        isReadCurrent() ? host.serviceRequest(request) : Promise.reject(new Error('Retired read')),
    };
  };
  /** A link the reader chose: the host opens it, and a refusal is said once in a toast. */
  const openWebUrl = (url: string) => {
    void host.openUrl(url).catch(() => host.toast({ kind: 'error', message: APP_COPY[language.snapshot().language].linkFailed }).catch(() => {}));
  };
  /**
   * The OpenSpec reading, a second kind of reading beside the plan reading: built only when the entry is switched on and the
   * surface is the rail or the board. It holds no storage handle, and it is retired with the frame's caches.
   */
  const openspec: OpenSpecReading | null = OPENSPEC_ENTRY && spec.surface !== 'status' ? new OpenSpecReading({
    surface: spec.surface === 'panel' ? 'panel' : 'page',
    service: current => guardedHost(current),
    health: () => health as { readonly openspecChanges?: unknown } | null,
    context: () => ({ account: ctx?.connection?.account ?? null, session: spec.surface === 'panel' ? session?.id ?? null : null, directory: spec.surface === 'panel' ? directory : null, workspace: settledWorkspaceEntries(live.snapshot) }),
    evidenceSource: () => read && identity ? { storeId: read.storeId, binding: read.binding } : null,
    compose: text => host.compose({ text, mode: 'append' }),
    openUrl: openWebUrl,
    sessionLabel: id => sessionLabel(id, live.snapshot, language.snapshot().language),
    changed: () => bump(),
    announce: text => announceStatus(() => text),
    // A press that could not do what it names: the status line for assistive technology and a toast for everyone else.
    notify: text => { announceStatus(() => text); void host.toast({ kind: 'error', message: text }).catch(() => {}); },
    language: () => language.snapshot().language,
    wide: spec.surface === 'page' && typeof matchMedia === 'function' ? (() => {
      const query = matchMedia('(min-width: 820px)');
      return { matches: () => query.matches, subscribe: (listener: () => void) => { query.addEventListener('change', listener); return () => query.removeEventListener('change', listener); } };
    })() : undefined,
  }) : null;
  /** Latest context wins: retire the read only when the list scope really changed. */
  function scopeMoved() {
    const key = scopeKey(currentScope());
    if (key === requestedScope) return false;
    requestedScope = key;
    gate.retire();
    retireParts();
    returnScopeFresh = false;
    retireReturnSummary();
    read = null; readScope = ''; readSig = ''; failure = null; lastGoodAt = null;
    adoptScope(key);
    return true;
  }
  function applyUi(patch: Partial<U>) {
    if (!cleanupBusy && cleanup.tidy?.result && Object.keys(patch).length) cleanup = initialCleanup();
    const next = { ...ui, ...patch }; spec.beforeUiChange?.(ui, next);
    ui = next; versions.ui++; schedule();
    cancellation?.sync();
    // Retire synchronously, including while busy: away → back before a paint or
    // receipt must never revive the captured state object used by current().
    if (cleanup.tidy && cleanup.tidy.context !== tidyContext()) cleanup = { ...initialCleanup(), pending: cleanupBusy };
    if (scopeMoved()) retry();
    reconcilePreview();
    reconcileParts();
  }
  let partsKey: string | null = null;
  /** A changed part-read selection retires in-flight part reads (no continuation, no queue behind them). */
  function reconcileParts() {
    if (!spec.partsKey || !ctx) return;
    const key = spec.partsKey(context());
    if (key === partsKey) return;
    const before = partsKey;
    partsKey = key;
    if (before !== null || key !== null) retireParts();
  }
  /** Bounded part caches (board search): entries of other plans are dropped; in-flight ones cannot return (identity guard). */
  function retainParts(keep: ReadonlySet<string>) {
    for (const k of details.keys()) if (!keep.has(k)) details.delete(k);
    for (const cache of [documents, histories]) cache.deleteWhere((_, key) => !keep.has(key));
  }

  type InboxRetry = { generation: number; finish?: (ok: boolean | null) => void };
  let activeInboxRefresh: InboxRetry | null = null, queuedInboxRetry: InboxRetry | null = null;
  const gate = new RefreshGate(async generation => {
    const attempt: InboxRetry = { generation, finish: queuedInboxRetry?.generation === generation ? queuedInboxRetry.finish : undefined };
    if (queuedInboxRetry?.generation !== generation) queuedInboxRetry?.finish?.(null);
    queuedInboxRetry = null;
    activeInboxRefresh = attempt;
    try { await refresh(generation); }
    finally {
      if (activeInboxRefresh === attempt) activeInboxRefresh = null;
      attempt.finish?.(!disposed && generation === gate.current
        ? !failure && inbox?.panel()?.model.availability === 'ready' : null);
    }
  });
  async function refresh(generation: number) {
    // Visibility can arrive before SDK ready. No consumer context or read belongs to that phase;
    // onReady requests the initial refresh once account/locale/surface authority is available.
    if (!ctx || disposed) return;
    if (item.kind === 'mention') {
      await refreshMention(item, generation);
      return;
    }
    // The sequence owns one final invalidation/re-read, never one per plan.
    if (cleanupBusy && cleanup.tidy) { plan(REFRESH_MS); return; }
    if (cleanup.tidy?.result) {
      if (tidyReconcile) tidyReconcile = false;
      // A result expires only once it has been shown: a hold that outlasts this refresh must not lose it.
      else if (cleanup.tidy.result === paintedResult) { cleanup = initialCleanup(); versions.ui++; schedule(); }
    }
    language.refresh();
    void deviceView?.refresh(ctx.features?.deviceStorage === true);
    const scope = currentScope();
    const key = scopeKey(scope);
    const fresh = read && identity && readScope === key ? spec.freshness?.(context()) ?? null : null;
    if (fresh) {
      const result = await fresh(guardedHost(() => generation === gate.current));
      if (disposed || generation !== gate.current) return;
      if (result.state === 'retired') {
        // Keep the current cadence without clearing failure or claiming a fresh read. plan()
        // starts nothing while hidden; visible replacement searches still need future polls.
        plan(failure ? RETRY_MS : REFRESH_MS);
        return;
      }
      if (result.state === 'fresh') {
        if (inbox?.adopt(JSON.stringify([ctx?.connection?.account ?? '', identity]), result.inbox)) versions.data++;
        const captureChanged = read && read.captureEnabled !== result.captureEnabled;
        if (read && captureChanged) {
          const withCapture = (value: StoreRead): StoreRead => ({ ...value, captureEnabled: result.captureEnabled,
            diagnostics: [...value.diagnostics.filter((d) => d !== 'capture-disabled'), ...(!result.captureEnabled ? ['capture-disabled'] : [])] });
          read = withCapture(read);
          readSig = JSON.stringify([key, health, read]);
          const cachedKey = memoryKey(key), cached = memory.get(cachedKey);
          if (cached) {
            const cachedRead = withCapture(cached.read);
            // Capture metadata does not establish a newly fetched plan list: retain its age.
            memory.set(cachedKey, { ...cached, read: cachedRead, sig: JSON.stringify([key, cached.health, cachedRead]) });
          }
          // Other scope snapshots cannot temporarily restore the obsolete global capture flag.
          memory.deleteWhere((value, savedKey) => savedKey !== cachedKey && value.read.captureEnabled !== result.captureEnabled);
          versions.data++;
        }
        // Counts as a successful refresh: a failed detail is retried once, as after a list read.
        listReads++;
        if (cancellation?.afterRefresh()) versions.data++;
        if (!captureChanged) {
          if (result.relations) adoptSearchRelations(result.relations);
          refreshDetails(generation, false);
        }
        if (failure || wantedDetailFailed()) versions.data++;
        // Same setup recheck as a list refresh: a pending reload notice clears once the service observes it.
        if (setupRefreshDue()) loadSetup();
        failure = null; lastGoodAt = Date.now();
        refreshQuietClock();
        if (ctx) spec.refreshed?.(context());
        runs?.poll();
        schedule(); plan(REFRESH_MS);
        return;
      }
      if (!result.identity) {
        if (!failure || failure.kind !== result.failure.kind) versions.data++;
        failure = result.failure;
        schedule(); plan(RETRY_MS);
        return;
      }
      // The store or binding moved: the list read below adopts it and resets what belonged to the old one.
    }
    const listHost = guardedHost(() => generation === gate.current);
    let result = await readList({ ...listHost, serviceRequest: (request) => request.path === '/v1/setup'
      ? trackSetup(setupReads, setupActions, () => listHost.serviceRequest(request))
      : listHost.serviceRequest(request) }, scope, MAX_LIST_PAGES, spec.needsYou ? { demand: spec.needsYou, mono: () => performance.now() } : undefined, asksIntent);
    if (disposed || generation !== gate.current) return; // a retired context owns nothing
    if (item.kind === 'target' && scope && result.ok) {
      const validated = result.read && progressTargetRead(result.read);
      result = validated ? { ...result, read: validated } : { ok: false, failure: { kind: 'invalid', code: 'ACTION_CONTEXT', message: 'The complete source-qualified session context could not be verified.' } };
    }
    // Action reads never retain old data as an alternative to denied/incomplete context.
    if (item.kind !== 'ordinary' && !result.ok) {
      resetCaches(); clearReading(); read = null; readScope = ''; readSig = ''; lastGoodAt = null;
    }
    if (result.ok && !result.health.ready && read) {
      // The service no longer finds its setup, but this frame showed data from it: keep that
      // data visibly stale instead of replacing it with a setup form.
      if (health?.ready !== false) { setup = null; loadSetup(); }
      health = result.health;
      retirePendingTidy(health);
      if (failure?.kind !== 'setup-lost') versions.data++;
      failure = { kind: 'setup-lost', code: result.health.diagnostics.join(',') || 'not-ready', message: 'The progress service reports that it is not set up.' };
      schedule();
      plan(RETRY_MS);
      return;
    }
    if (result.ok) {
      const nextHealth = result.health;
      let authorityChanged = false;
      if (health && health.ready !== nextHealth.ready) { setup = null; setupSerial++; }
      const nextRead = result.read;
      if (nextRead) {
        const nextIdentity = `${nextRead.storeId}|${nextRead.binding.sourceId ?? ''}|${nextRead.binding.verified}`;
        // Initial adoption is a context transition too: consumers must learn the identity
        // before a user choice, not discover it on the next host-session switch.
        authorityChanged = nextIdentity !== identity;
        if (authorityChanged) { setup = null; setupSerial++; }
        // A hand-off belongs to the old store/binding: it never focuses or announces in the new one.
        if (identity && authorityChanged) { ui = spec.initialUi(); versions.ui++; resetCaches(); clearReading(); openspec?.retire(); observeSwitch(); cleanup = initialCleanup(); handoff = null; handoffNote = null; live.restart(); }
        // A complete refreshed scope is authoritative about keys formerly in that scope.
        // Evict all remembered scopes/parts so another session cannot resurrect removed data.
        const previous = memory.get(memoryKey(key))?.read;
        if (previous && !nextRead.truncated && previous.storeId === nextRead.storeId) {
          const changed = new Set(previous.plans.filter((p) => {
            const next = nextRead.plans.find((n) => n.key === p.key);
            return !next || (next.cleanup?.revision ?? 0) !== (p.cleanup?.revision ?? 0);
          }).map((p) => p.key));
          if (changed.size) {
            // The replacement paint reconciles membership without minting another
            // return-summary budget for this same visible session visit.
            resetCaches(!authorityChanged);
            forgetPlans(changed);
            versions.ui++;
          }
        }
        identity = nextIdentity;
        // The source-wide inbox window of this same read; an unchanged one repaints nothing.
        if (inbox?.adopt(JSON.stringify([ctx?.connection?.account ?? '', identity]), 'inbox' in result ? result.inbox : undefined)) versions.data++;
      }
      const sig = JSON.stringify([key, nextHealth, nextRead]);
      if (sig !== readSig || failure) {
        if (spec.surface !== 'status' && health?.planRelations !== nextHealth.planRelations && details.size) {
          // The same store can reconnect through a different service version. Never
          // retain facts negotiated with the previous capability.
          retireParts(); details.clear();
        }
        readSig = sig; read = nextRead; readScope = key; health = nextHealth; versions.data++;
        retirePendingTidy(health);
      }
      // A failed detail is retried once per successful list refresh (poll or Try again), never per paint.
      listReads++;
      // A remembered or newly shown frame may get an identical list back. It still
      // needs a paint to claim a fresh visit after the old one was retired.
      const returnFresh = !!nextRead && document.visibilityState !== 'hidden';
      if (spec.surface !== 'page' && returnScopeFresh !== returnFresh) versions.data++;
      returnScopeFresh = returnFresh;
      if (cancellation?.afterRefresh()) versions.data++;
      refreshDetails(generation);
      // A failed waiting-delegation refresh is retried on the same terms.
      if (wantedDetailFailed()) versions.data++;
      // Only a complete, current-generation list read for a real scope is remembered.
      // Turn observations are evidence for this reply only: a remembered scope never repaints one.
      if (scope && nextRead && identity) { const kept = withoutTurnObservations(nextRead); memory.set(memoryKey(key), { read: kept, sig: kept === nextRead ? sig : JSON.stringify([key, nextHealth, kept]), health: nextHealth, at: Date.now() }); }
      // Setup status (reload-required, capture off) is shown on every surface. A pending reload is
      // re-read each refresh so the notice clears once the service observes the loaded companion.
      if (setupRefreshDue()) loadSetup();
      failure = null;
      lastGoodAt = Date.now();
      refreshQuietClock();
      if (ctx) spec.refreshed?.(context());
      if (authorityChanged && ctx) spec.onContext?.(context());
      // The same visible poll re-reads the eligible sub-agent section; nothing else times it.
      else runs?.poll();
    } else {
      if (!failure || failure.kind !== result.failure.kind) versions.data++;
      failure = result.failure;
      // The health reply read before the failure still says what the service offers: the page learns a loss too.
      if (result.health) {
        if (health) {
          const next = withCleanupFacts(health, result.health);
          // The signature of the list read no longer describes this health: an equal later read must still replace it.
          if (next !== health) { health = next; readSig = ''; versions.data++; }
        }
        retirePendingTidy(result.health);
      }
    }
    schedule();
    plan(failure ? RETRY_MS : REFRESH_MS);
  }

  /**
   * A mentioned plan on the frame's own cadence. A loaded one re-reads only its head and the whole detail when
   * that head moved; a failure is retried like any other read. A transient failure keeps the loaded reading, marked
   * out of date; a citation the service no longer knows withdraws it.
   */
  async function refreshMention(address: MentionItem, generation: number) {
    if (document.visibilityState === 'hidden') return; // becoming visible reads it
    const own = () => generation === gate.current && item === address && !disposed && document.visibilityState !== 'hidden';
    const shown = mentionDetail?.ok ? mentionDetail : null;
    /** `stale`: why the loaded reading could not be refreshed. */
    const settle = (next: DetailResult, stale: ReadFailure | null = null) => {
      const same = next === mentionDetail || !next.ok && mentionDetail?.ok === false && next.failure.kind === mentionDetail.failure.kind;
      if (!same || stale?.kind !== failure?.kind) versions.data++;
      mentionDetail = next; failure = stale;
      if (next.ok && !stale) lastGoodAt = Date.now();
      schedule(); plan(next.ok && !stale ? REFRESH_MS : RETRY_MS);
    };
    if (shown) {
      const head = await readPlanHead(guardedHost(own), shown.plan, false, true, true, address);
      if (!own()) return;
      if (!head.ok && head.failure.kind !== 'not-found') { settle(shown, head.failure); return; }
      if (head.ok && sameMentionHead(shown, head)) {
        settle(withFreshRelations(shown, { key: head.plan.key, revision: head.plan.revision, cleanupRev: head.plan.cleanup?.revision ?? 0, value: head.relations ?? null }));
        return;
      }
    }
    const result = await readDetail(guardedHost(own), address, undefined, undefined, false, false, true);
    if (!own()) return;
    if (!result.ok && shown && result.failure.kind !== 'not-found') settle(shown, result.failure);
    else settle(result);
  }

  function plan(ms: number) {
    if (timer) clearTimeout(timer);
    timer = null;
    if (disposed || document.visibilityState === 'hidden') return;
    timer = setTimeout(() => gate.request(), ms);
  }
  const retry = () => { if (timer) clearTimeout(timer); gate.request(); };
  const retryInbox = () => new Promise<boolean | null>(finish => {
    if (disposed || document.visibilityState === 'hidden') { finish(null); return; }
    // If the ordinary poll is already reading this scope, its observation can settle the retry.
    if (activeInboxRefresh?.generation === gate.current) {
      activeInboxRefresh.finish?.(null);
      activeInboxRefresh.finish = finish;
      return;
    }
    queuedInboxRetry?.finish?.(null);
    queuedInboxRetry = { generation: gate.current, finish };
    retry();
  });

  const cleanupContext = () => JSON.stringify([ctx?.connection?.account ?? '', identity, session?.id ?? null, directory, scopeKey(currentScope())]);
  const pinContext = (vc: ViewContext<U>) => JSON.stringify([contextGeneration, cleanupContext(), vc.quiet.hide, spec.reading?.(vc)?.scope]);
  const cancellation = spec.surface === 'status' ? null : new PlanUserCancel({
    pin: () => {
      if (disposed || !ctx || failure || document.visibilityState === 'hidden' || cleanupBusy) return null;
      const vc = context();
      const candidate = spec.cancelCandidate ? spec.cancelCandidate(vc) : spec.actionPlan?.(vc) ?? null;
      return cancelPin(pinContext(vc), vc.health, vc.read, candidate);
    },
    send: (request, structuralRev) => userCancelCall(host, request, structuralRev),
    operation: () => crypto.randomUUID(),
    refreshSerial: () => listReads,
    changed: focus => {
      if (disposed) return;
      if (focus) askFocus(focus === 'keep' ? 'plan-cancel-keep' : 'more-trigger');
      versions.ui++; schedule();
    },
    settled: result => {
      void host.toast({ kind: result === 'success' ? 'success' : 'error', message: cancelCopy(language.snapshot().language)[result] }).catch(() => {});
      if (result !== 'success') return;
      gate.retire(); resetCaches(); clearReading();
      read = null; readScope = ''; readSig = ''; failure = null;
      versions.data++; schedule(); retry();
    },
  });
  // Board bulk actions follow its own filters, not host-session notifications.
  const tidyContext = () => JSON.stringify([ctx?.connection?.account ?? '', identity, spec.surface === 'page' ? null : session?.id ?? null, scopeKey(currentScope()), spec.tidyScope?.(context())]);
  /** A captured target as a plan to re-validate: identity, revision and the placement facts the per-target check needs. */
  const remainingPlan = (t: CleanupTarget, vc: ViewContext<U>): CleanupPlan => ({
    key: t.key, title: t.title, lifecycle: t.lifecycle, sourceId: t.request.source, id: t.request.plan, revision: t.request.rev,
    ...(t.reportedAt === undefined ? {} : { reportedAt: t.reportedAt }),
    ...(t.where ? { ownerSessionId: t.where.owner, directory: t.where.directory } : {}),
    ...(spec.tidyArchived?.(vc) ? { cleanup: { state: 'archived' as const, revision: t.request.cleanupRev } } : {}),
  });
  /**
   * `remaining`: Try again after a stopped or partial run recounts only those plans (current revision and
   * eligibility, the scope displayed now), never the whole scope or plans that began matching since.
   */
  function requestTidy(remaining?: CleanupTarget[]) {
    if (cleanupBusy || failure || !read || readScope !== scopeKey(currentScope()) || health?.planCleanup !== 1) return;
    if (spec.bulkCleanupAvailable?.(context()) === false) return;
    cleanup.tidy?.scan?.cancel();
    // A shown result no longer pins the scope: this request is bound to the scope displayed now.
    if (cleanup.tidy?.result) cleanup = initialCleanup();
    const vc = context(), key = tidyContext();
    const keys = remaining && new Set(remaining.map(t => t.key));
    const scan = (keys
      ? spec.tidyScan?.(vc, key, p => keys.has(p.key), false, remaining!.map(t => remainingPlan(t, vc)))
      : spec.tidyScan?.(vc, key)) ?? undefined;
    const listed = (spec.tidyPlans?.(vc) ?? []).filter(p => !keys || keys.has(p.key));
    // A list read in several pages cannot show that no plan crossed a boundary. A recount that found every
    // plan it names is exact; one that did not cannot tell a plan that left from one that was missed.
    const unverified = !!read.multiPage && (!remaining || listed.length < remaining.length);
    const confirmation = scan ? undefined : { ...tidyConfirmation(listed, read.storeId, key, spec.tidyArchived?.(vc), unverified), matching: spec.tidyMatching?.(vc) };
    cleanup = { ...initialCleanup(), tidy: { context: key, confirmation, scan, ...(remaining ? { recount: remaining } : {}) } };
    askFocus('tidy-cancel'); versions.ui++; schedule();
    if (scan) void moreTidy();
  }
  function requestSelection(action: 'archive' | 'restore' | 'delete', selection: SelectionRequest) {
    if (spec.surface !== 'page' || cleanupBusy || failure || !read || readScope !== scopeKey(currentScope()) || health?.planCleanup !== 1) return;
    const vc = context();
    if (spec.bulkCleanupAvailable?.(vc) === false) return;
    if (selection.scope !== undefined && spec.selectionScope?.(vc) !== selection.scope) return;
    cleanup.tidy?.scan?.cancel();
    if (cleanup.tidy?.result) cleanup = initialCleanup();
    const key = tidyContext();
    // A named selection validates its own plans; only Select all walks the scope.
    const scan = spec.tidyScan?.(vc, key, selection.includes, action === 'restore' || health.planCleanupActive === 1, selection.all ? undefined : selection.plans) ?? undefined;
    const latest = new Map(read.plans.map(p => [p.key, p]));
    // A complete list is the displayed one: a plan that has since moved out of scope is not offered.
    const shown = spec.tidyPlans ? new Set(spec.tidyPlans(vc).map(p => p.key)) : null;
    const found = selection.plans.filter(p => latest.has(p.key) && (!shown || shown.has(p.key))).map(p => latest.get(p.key)!);
    // Rows chosen one by one name their plans and are exact; Select all is a census of the loaded list, and a
    // recount is exact only when it found every plan it names (see requestTidy).
    const unverified = !!read.multiPage && (selection.all || (!!selection.recount && found.length < selection.plans.length));
    const confirmation = scan ? undefined : selectionConfirmation(found, read.storeId, key,
      !!spec.tidyArchived?.(vc), action, health.planCleanupActive === 1, unverified);
    cleanup = { ...initialCleanup(), tidy: { context: key, selection: action, selectionRequest: selection, opener: `selection-${action}`, confirmation, scan } };
    askFocus('tidy-cancel'); versions.ui++; schedule();
    if (scan) void moreTidy();
  }
  async function moreTidy() {
    const state = cleanup.tidy;
    if (!state?.scan || state.counting || cleanupBusy) return;
    const current = () => !disposed && cleanup.tidy === state && state.context === tidyContext();
    state.counting = true; state.confirmation = undefined; versions.ui++; schedule();
    try {
      const confirmation = await state.scan.more(current);
      if (!current()) return;
      if (confirmation) state.confirmation = state.selection ? selectionTargets(confirmation, state.selection, health?.planCleanupActive === 1) : confirmation;
    } catch {
      if (!current()) return;
      state.scan.cancel(); state.countFailed = true;
    } finally {
      if (current()) {
        state.counting = false;
        // Cancel took focus when the panel opened; keep it only if the panel still owns focus or lost it.
        // The move belongs to the control that has focus now, and is decided again when it is applied.
        const at = document.activeElement;
        if (!at || at === document.body) askFocus('tidy-cancel', null);
        else if (at.closest('[data-testid="tidy-actions"]')) askFocus('tidy-cancel', controlId(at));
        // A count that finishes by itself is background data: it waits for a held control or an open picker.
        versions.data++; schedule();
      }
    }
  }
  function cancelTidy() {
    if (cleanupBusy) return;
    cleanup.tidy?.scan?.cancel();
    askFocus(cleanup.tidy?.opener ?? 'plans-trigger'); cleanup = initialCleanup(); versions.ui++; schedule();
  }
  let tidyStopped = false;
  function deleteTidy() {
    const state = cleanup.tidy;
    if (cleanupBusy || !state?.confirmation || state.context !== tidyContext()) return;
    state.confirmation = { ...state.confirmation, deleting: true };
    askFocus('tidy-cancel'); versions.ui++; schedule();
  }
  async function executeTidy(undo: boolean, deleting = false) {
    const state = cleanup.tidy;
    if (cleanupBusy || !state || state.context !== tidyContext() || failure || health?.planCleanup !== 1) return;
    if (undo && state.result?.action !== 'archive' && state.result?.action !== 'restore') return;
    const targets = undo ? state.result?.action === 'archive' ? state.result.succeeded : state.result?.remaining ?? [] : state.confirmation?.targets ?? [];
    if (!targets.length) return;
    if (!undo && (deleting !== !!state.confirmation?.deleting || !deleting && state.confirmation?.archived && !state.selection)) return;
    const action = undo ? 'restore' : deleting ? 'delete' : state.selection === 'restore' ? 'restore' : 'archive';
    const deleted = new Map<string, CheckpointIdentity>();
    if (action === 'delete' && read) for (const target of targets) {
      deleted.set(target.key, digestIdentity({ sourceId: target.request.source, id: target.request.plan }, { storeId: target.request.storeId, binding: read.binding }));
    }
    tidyStopped = false;
    const current = () => !tidyStopped && !disposed && cleanup.tidy === state && state.context === tidyContext() && health?.planCleanup === 1;
    state.scan?.cancel(); state.confirmation = undefined;
    state.progress = { action, done: 0, total: targets.length };
    askFocus('tidy-stop');
    const token = claimCleanup();
    cleanup = { ...cleanup, pending: true }; versions.ui++; gate.retire(); schedule();
    const result = await runTidy(guardedHost(current), action, targets, current, (done, total, confirmed) => {
      const checkpoint = confirmed && deleted.get(confirmed.key);
      if (checkpoint) { if (digests) digests.forget(checkpoint); else void new CheckpointStore(host.storage, () => ctx?.features?.deviceStorage === true).forget(checkpoint); }
      if (cleanup.tidy === state && state.context === tidyContext()) { state.progress = { action, done, total }; versions.data++; schedule(); }
    }, !!state.selection && (action === 'restore' || health?.planCleanupActive === 1) || undo,
    // Undo restores exactly the receipts; everything else must still be in the displayed scope when sent.
    undo || !spec.tidyMember ? undefined : t => spec.tidyMember!(context(), t));
    const mine = releaseCleanup(token);
    if (disposed) return;
    // An observed account, store or binding change released the busy state and dropped this run's panel:
    // what is shown now belongs to a board this run never saw, so nothing of it is touched, also after a
    // switch away and back (its Delete receipts already retired their review markers above).
    if (!mine) return;
    const same = cleanup.tidy === state && state.context === tidyContext();
    if (same && document.activeElement?.closest('[data-testid="tidy-stop"]')) askFocus('plans-trigger', 'tidy-stop');
    // Reconcile once, including uncertain requests; never retry a refused plan automatically.
    const receipts = new Map(result.succeeded.map(t => [t.key, t.request.cleanupRev] as const));
    // Undo of an archive puts plans back in view; every other successful receipt takes them out.
    const back = undo && (state.result?.action === 'archive' || !!state.result?.returned);
    gate.retire(); resetCaches(); forgetPlans(new Set(targets.map(t => t.key)), back ? undefined : receipts, back ? new Set(receipts.keys()) : undefined);
    read = null; readScope = ''; readSig = ''; failure = null;
    cleanup = { ...initialCleanup(), tidy: same ? { context: state.context, result: back ? { ...result, returned: true } : result, selection: state.selection, selectionRequest: state.selectionRequest, opener: state.opener } : undefined };
    tidyReconcile = same;
    // The end of a run is background data: the result line and the selection changes wait for a held control or an open picker.
    versions.data++; schedule(); retry();
  }
  function validTarget(target: CleanupTarget) {
    return !disposed && !failure && health?.planCleanup === 1 && cleanupMatches(target, spec.actionPlan?.(context()) ?? null, read?.storeId, cleanupContext());
  }
  function cancelCleanup() {
    if (cleanupBusy) return;
    cleanup = initialCleanup(); askFocus('cleanup-delete'); versions.ui++; schedule();
  }
  function requestDelete(plan: PlanView) {
    if (cleanupBusy || !read || !cleanupEligible('delete', plan)) return;
    if (!cleanupClosed(plan) && health?.planCleanupActive !== 1) return;
    const target = cleanupTarget(plan, read.storeId, cleanupContext());
    if (!validTarget(target)) return;
    cleanup = { ...initialCleanup(), target }; askFocus('cleanup-cancel'); versions.ui++; schedule();
  }
  async function runCleanup(action: CleanupAction, target: CleanupTarget) {
    if (cleanupBusy || !validTarget(target)) { if (!cleanupBusy) cancelCleanup(); return; }
    const selected = spec.actionPlan?.(context());
    if (!selected || !cleanupEligible(action, selected)) return;
    const deleted = action === 'delete' && read ? digestIdentity({ sourceId: target.request.source, id: target.request.plan }, { storeId: target.request.storeId, binding: read.binding }) : null;
    const token = claimCleanup();
    cleanup = { ...cleanup, pending: true, message: null }; versions.ui++; schedule();
    const result = await cleanupCall(host, action, { ...target.request,
      ...(!cleanupClosed(target) && action === 'delete' && health?.planCleanupActive === 1 ? { active: true as const } : {}) });
    const mine = releaseCleanup(token);
    // A confirmed deletion is authoritative for its captured context: retire its review markers.
    if (result.ok && deleted) { if (digests) digests.forget(deleted); else void new CheckpointStore(host.storage, () => ctx?.features?.deviceStorage === true).forget(deleted); }
    if (disposed) return;
    // An observed switch already released the busy state and reset the panel; a newer request owns both now.
    if (!mine) return;
    const sameContext = target.context === cleanupContext();
    // Also reconcile ambiguous failures. Never replay an action automatically or retain
    // pre-action data as a fresh success; every part/list reply from before this is retired.
    gate.retire(); resetCaches(); forgetPlans(new Set([target.key]), new Map(result.ok ? [[target.key, result.cleanup.revision] as const] : []));
    read = null; readScope = ''; readSig = ''; failure = null;
    cleanup = { ...initialCleanup(), error: !result.ok, message: sameContext ? (result.ok ? { kind: action } : { kind: 'error', code: result.failure.code }) : null };
    askFocus(result.ok ? 'cleanup-notice' : 'cleanup-error'); versions.ui++; versions.data++; schedule(); retry();
  }

  const headReads = new Map<string, { reading: string; queued: boolean; current: () => boolean }>();
  /**
   * The overlay token a first-page head last confirmed for an open plan (Waiting delegation notes). The service puts
   * `delegationToken` on the list only, so a full detail read stores a plan without one and the next head would
   * "adopt" the same token and repaint an unchanged frame. A detail whose overlay carries exactly the token this
   * identity's head already confirmed at the same revision matches that head, so it is stored with it. A token no head
   * has confirmed (the first read of a plan, or a new declaration) is stored without one until a head confirms it.
   */
  const confirmedTokens = new Map<string, { identity: string; revision: number; cleanup: number; token: string }>();
  const withConfirmedToken = (key: string, result: DetailResult): DetailResult => {
    const confirmed = confirmedTokens.get(key), token = result.ok ? result.detail.intent?.token : undefined;
    return result.ok && confirmed && token != null && confirmed.identity === identity && confirmed.token === token && confirmed.revision === result.detail.revision &&
      confirmed.cleanup === (result.plan.cleanup?.revision ?? 0) && result.plan.delegationToken !== token ? { ...result, plan: { ...result.plan, delegationToken: token } } : result;
  };
  const wantsRelations = () => spec.surface !== 'status' && health?.planRelations === 1;
  const headPlans = (relations: boolean) => {
    const vc = context();
    const selected = spec.refreshDetails?.(vc) ?? [];
    if (!relations) return selected;
    return [...new Map([...selected, ...spec.wantDetails(vc).filter(p => details.get(p.key)?.value.state === 'ready')].map(p => [p.key, p])).values()];
  };
  function refreshDetails(refresh: number, relations = wantsRelations()) {
    if (!read || document.visibilityState === 'hidden' || !spec.refreshDetails && !relations) return;
    const generation = cacheGeneration, id = identity;
    for (const p of headPlans(relations)) {
      // A plan key alone cannot distinguish leaving and reopening the same inbox task.
      const readingKey = () => JSON.stringify(spec.reading?.(context()) ?? null);
      const key = readingKey(), bound = reading;
      const current = () => !disposed && refresh === gate.current && generation === cacheGeneration && id === identity && readingKey() === key && (!bound || reading === bound) && document.visibilityState !== 'hidden' && headPlans(relations).some(n => n.key === p.key);
      const previous = headReads.get(p.key);
      if (previous?.reading === key && previous.current()) { previous.queued = true; continue; }
      const pending = { reading: key, queued: false, current };
      const before = details.get(p.key);
      headReads.set(p.key, pending);
      const intent = delegationVersion(asksIntent, health);
      void readPlanHead({
        ...guardedHost(current),
        // Preserve the coalesced poll. A busy head it already overtook must
        // not spend another request ahead of it. Ordinary successes still
        // use the existing result checks below.
        canRetryRead: () => !pending.queued,
      }, p, intent, true, relations).then(result => {
        if (!current() || headReads.get(p.key) !== pending || relations && pending.queued) return;
        const cached = details.get(p.key);
        const sameIdentity = result.ok && result.envelope.storeId === read?.storeId && result.envelope.binding.sourceId === read.binding.sourceId && result.envelope.binding.verified === read.binding.verified;
        if (result.ok && sameIdentity) {
          // A queued poll is demand for another read, not evidence this success is stale.
          // Never roll back newer detail (or revive a failure that overtook this head).
          if (cached && (result.plan.revision < Math.max(cached.revision, cached.requested) ||
            (cached !== before && cached.value.state === 'error') ||
            (result.plan.cleanup?.revision ?? 0) < Math.max(cached.cleanup, cached.requestedCleanup))) return;
          // Every current head that asks for the overlay is the latest word on this plan's token, whatever it
          // does to the cached detail below: remember it (or forget it when the overlay is gone) before any early return.
          if (intent) {
            const headToken = result.plan.delegationToken;
            if (headToken != null) confirmedTokens.set(p.key, { identity, revision: result.plan.revision, cleanup: result.plan.cleanup?.revision ?? 0, token: headToken });
            else confirmedTokens.delete(p.key);
          }
          // At the same revision, a head can still retire a declaration. Search polls do not
          // refresh the list token. Adopt only the overlay, never the head's partial task page;
          // keep complete detail/timing, and never overwrite a detail read that overtook us.
          if ((intent || relations) && cached?.value.state === 'ready' && cached.result?.ok &&
            result.plan.revision === cached.revision && (result.plan.cleanup?.revision ?? 0) === cached.cleanup) {
            if (cached !== before || cached.refreshing) {
              // That detail may have been stored under a token this head has since replaced (it landed after this head was
              // sent). Never leave it showing as current: drop the stored token so it reads stale until a head matches it.
              const stored = cached.result.plan.delegationToken;
              if (intent && stored != null && stored !== result.plan.delegationToken) {
                cached.result = { ...cached.result, plan: { ...cached.result.plan, delegationToken: undefined } };
                bump();
              }
              return;
            }
            const token = intent ? result.plan.delegationToken : cached.result.plan.delegationToken;
            const listed = read?.plans.find(n => n.key === p.key && n.revision === cached.revision && (n.cleanup?.revision ?? 0) === cached.cleanup);
            if (read && listed && listed.delegationToken !== token) {
              read = { ...read, plans: read.plans.map(n => n === listed ? { ...n, delegationToken: token } : n) };
            }
            const previousRelations = cached.value.value.relations;
            const nextRelations = relations ? checkedRelations(result.relations ?? null, cached.value.value.items) : previousRelations;
            const sameOverlay = !intent || JSON.stringify(cached.value.value.intent) === JSON.stringify(result.intent);
            const sameRelations = previousRelations === nextRelations || !!previousRelations?.token && previousRelations.token === nextRelations?.token;
            const sameToken = !intent || cached.result.plan.delegationToken === token;
            if (sameOverlay && sameRelations && sameToken) return;
            const detail = sameOverlay && sameRelations ? cached.value.value :
              { ...cached.value.value, ...(intent ? { intent: result.intent } : {}), ...(relations ? { relations: nextRelations } : {}) };
            details.set(p.key, { ...cached, requestedToken: cached.requestedToken === undefined ? undefined : token,
              value: { state: 'ready', value: detail }, result: { ...cached.result, plan: { ...cached.result.plan, delegationToken: token }, detail } });
            // A list-backed reading already used this token to render the same overlay.
            // Remember its confirmation without repainting; token-free readings still
            // need to paint when the head makes an overlay usable.
            if (!sameOverlay || !sameRelations || !listed || listed.delegationToken !== token || p.delegationToken !== token) bump();
            return;
          }
          // Unchanged heads leave the detail, its timing anchors and DOM untouched.
          loadDetails([result.plan]);
        } else {
          if (pending.queued || cached !== before) return;
          const failure: ReadFailure = result.ok ? { kind: 'invalid', code: 'CONTRACT', message: 'The reading identity changed.' } : result.failure;
          details.set(p.key, { revision: p.revision, requested: p.revision, cleanup: p.cleanup?.revision ?? 0, requestedCleanup: p.cleanup?.revision ?? 0, captureEnabled: read?.captureEnabled, generation, listRead: listReads, value: { state: 'error', failure } });
          bump();
        }
      }).finally(() => {
        if (headReads.get(p.key) !== pending) return;
        headReads.delete(p.key);
        // One follow-up for any number of refreshes that overtook this reply.
        // Current successes can advance detail first; queued failures never paint.
        if (pending.queued && current()) refreshDetails(refresh, relations);
      });
    }
  }

  function sameMentionHead(shown: Extract<DetailResult, { ok: true }>, head: Extract<PlanHeadResult, { ok: true }>) {
    const { envelope, plan: p } = head, at = shown.snapshot?.identity;
    return p.revision === shown.plan.revision && (p.cleanup?.revision ?? 0) === (shown.plan.cleanup?.revision ?? 0) &&
      (!at || at.storeId === envelope.storeId && at.binding.sourceId === envelope.binding.sourceId && at.binding.verified === envelope.binding.verified && shown.snapshot!.captureEnabled === envelope.captureEnabled) &&
      !!shown.sourceVerified === envelope.sources.some(s => s.id === p.sourceId && s.verified);
  }
  function withFreshRelations(result: DetailResult, observed?: RelationFreshness): DetailResult {
    if (!result.ok || !observed || result.plan.key !== observed.key || result.plan.revision !== observed.revision ||
      (result.plan.cleanup?.revision ?? 0) !== observed.cleanupRev) return result;
    const relations = checkedRelations(observed.value, result.detail.items);
    if (relations === result.detail.relations || relations && relations.token === result.detail.relations?.token) return result;
    return { ...result, detail: { ...result.detail, relations } };
  }
  function adoptSearchRelations(observed: RelationFreshness) {
    const cached = details.get(observed.key);
    if (!wantsRelations() || !cached || cached.captureEnabled !== read?.captureEnabled || cached.revision !== observed.revision ||
      cached.cleanup !== observed.cleanupRev || !spec.wantDetails(context()).some(p => p.key === observed.key)) return;
    if (cached.value.state === 'loading' || cached.refreshing) {
      cached.fresherRelations = observed;
      if (cached.value.state === 'loading') return;
    }
    if (!cached.result) return;
    const result = withFreshRelations(cached.result, observed);
    if (!result.ok || result === cached.result) return;
    const value = { state: 'ready', value: result.detail } as const;
    // Keep a pending refresh's exact entry so its late result is still fenced by this observation.
    if (cached.refreshing) { cached.result = result; cached.value = value; }
    else details.set(observed.key, { ...cached, result, value });
    bump();
  }

  function loadDetails(plans: PlanView[], force = false) {
    // A hidden frame starts no detail read; becoming visible repaints and reads (visibilitychange).
    if (document.visibilityState === 'hidden') { if (plans.length) detailsDeferred = true; return; }
    for (const p of plans) {
      const cached = details.get(p.key);
      const cleanupRev = p.cleanup?.revision ?? 0;
      const captureEnabled = read?.captureEnabled;
      const token = asksIntent ? p.delegationToken : undefined;
      if (!force && cached && cached.captureEnabled === captureEnabled && (cached.revision === p.revision || cached.requested === p.revision) && (cached.cleanup === cleanupRev || cached.requestedCleanup === cleanupRev) && cached.value.state !== 'error') {
        const shown = cached.value.state === 'ready' ? cached.value.value.intent?.token : undefined;
        if (cached.requestedToken === token || (token != null && shown === token) || cached.refreshing || cached.tokenRead === listReads) continue;
        refreshIntent(p, cached, token);
        continue;
      }
      if (cached && cached.value.state === 'loading') continue;
      if (!force && cached && cached.value.state === 'error' && cached.revision === p.revision && cached.requestedCleanup === cleanupRev && cached.listRead === listReads) continue;
      const historical = cached?.generation === cacheGeneration ? cached.result?.snapshot ?? cached.historical : undefined;
      const pending: NonNullable<ReturnType<typeof details.get>> = { revision: p.revision, requested: p.revision, cleanup: cleanupRev, requestedCleanup: cleanupRev, captureEnabled, generation: cacheGeneration, historical, value: { state: 'loading' }, requestedToken: token };
      details.set(p.key, pending);
      const id = identity;
      const generation = cacheGeneration;
      // Same generation and still this exact pending entry (an evicted read cannot repopulate the cache).
      const own = () => !disposed && id === identity && generation === cacheGeneration && details.get(p.key) === pending;
      detailQueue = detailQueue.then(async () => {
        if (!own()) return;
        let result = await readDetail(guardedHost(own), p, undefined, undefined, delegationVersion(asksIntent, health), asksDurations && health?.reportedDurations === 1, wantsRelations());
        if (!own()) return;
        // A capture toggle can overtake a queued/held detail read at the same plan revision.
        if (captureEnabled !== read?.captureEnabled) { details.delete(p.key); bump(); return; }
        if (result.snapshot && !matchesSnapshot(result.snapshot, p)) result = { ok: false, snapshot: null, cause: { kind: 'identity-contract' }, failure: { kind: 'invalid', code: 'CONTRACT', message: 'The detail reading identity was refused.' } };
        result = withConfirmedToken(p.key, withFreshRelations(result, pending.fresherRelations));
        const common = { requested: p.revision, requestedCleanup: cleanupRev, captureEnabled, generation, result, historical, requestedToken: token };
        details.set(p.key, result.ok ? { ...common, revision: result.detail.revision, cleanup: result.plan.cleanup?.revision ?? 0, value: { state: 'ready', value: result.detail } } : { ...common, revision: p.revision, cleanup: cleanupRev, value: { state: 'error', failure: result.failure }, listRead: listReads });
        bump();
      });
    }
  }

  /**
   * Only the list's waiting-delegation token changed (declaration, reservation, cancel or
   * invalidation never advance the progress revision): re-read the detail on the same queue,
   * keeping the ready detail painted. A failure keeps it too, without a note (token mismatch).
   */
  function refreshIntent(p: PlanView, cached: NonNullable<ReturnType<typeof details.get>>, token: DelegationToken) {
    const pending: typeof cached = { ...cached, refreshing: { token }, tokenRead: undefined, fresherRelations: undefined };
    details.set(p.key, pending);
    const id = identity, generation = cacheGeneration, captureEnabled = cached.captureEnabled;
    const own = () => !disposed && id === identity && generation === cacheGeneration && details.get(p.key) === pending;
    detailQueue = detailQueue.then(async () => {
      if (!own()) return;
      let result = await readDetail(guardedHost(own), p, undefined, undefined, delegationVersion(asksIntent, health), asksDurations && health?.reportedDurations === 1, wantsRelations());
      if (!own()) return;
      if (captureEnabled !== read?.captureEnabled) { details.delete(p.key); bump(); return; }
      if (result.snapshot && !matchesSnapshot(result.snapshot, p)) result = { ok: false, snapshot: null, cause: { kind: 'identity-contract' }, failure: { kind: 'invalid', code: 'CONTRACT', message: 'The detail reading identity was refused.' } };
      result = withConfirmedToken(p.key, withFreshRelations(result, pending.fresherRelations));
      if (result.ok) details.set(p.key, { requested: p.revision, requestedCleanup: pending.requestedCleanup, captureEnabled, generation, result, historical: pending.historical, requestedToken: token, revision: result.detail.revision, cleanup: result.plan.cleanup?.revision ?? 0, value: { state: 'ready', value: result.detail } });
      else details.set(p.key, { ...pending, refreshing: undefined, tokenRead: listReads });
      bump();
    });
  }

  const docPin = (p: PlanView) => `${p.document.captureId ?? 'none'}:${p.document.state}:${p.revision}`;
  /**
   * The document reading for the listed plan. Text of the listed capture, or the read fetching it, outlives a report
   * that kept the capture. Anything else (a failure, a missing text, another capture's body) belongs to its revision.
   */
  const documentOf = (p: PlanView): Loadable<DocumentBody> | null => {
    const entry = documents.get(p.key);
    if (!entry) return null;
    const { capture, value } = entry.value;
    const kept = capture !== undefined && capture === p.document.captureId && (value.state === 'loading' || value.state === 'ready' && value.value.text !== null);
    return kept || entry.pin === docPin(p) ? value : null;
  };

  let setupSerial = 0;
  let setupNeedsRefresh = false;
  const setupReads = new Set<Promise<unknown>>();
  const setupActions = new Set<Promise<unknown>>();
  // Only this frame's requests participate. Wait once for already pending work; the host
  // bounds each request. The service still decides whether its worker is available.
  function trackSetup<T>(own: Set<Promise<unknown>>, other: Set<Promise<unknown>>, send: () => Promise<T>) {
    const pending = other.size ? Promise.allSettled(other).then(send) : send();
    own.add(pending);
    return pending.finally(() => { own.delete(pending); });
  }
  // Reuse the visible list/freshness cadence. Managed activation is observational
  // (activation remains unknown), so legacy reload-required alone is insufficient.
  function setupRefreshDue() {
    return setupNeedsRefresh || !setup || setup.state === 'ready' && (setup.value.activation === 'reload-required' ||
      setup.value.delivery?.kind === 'managed' && setup.value.delivery.configuration === 'configured');
  }
  function loadSetup() {
    if (disposed) return;
    if (document.visibilityState === 'hidden' || setupActions.size) { setupNeedsRefresh=true; return; }
    setupNeedsRefresh=false;
    const serial = ++setupSerial;
    const current = cleanupContext();
    const generation = contextGeneration;
    setup = setup && setup.state === 'ready' ? setup : { state: 'loading' };
    void trackSetup(setupReads, setupActions, () => setupCall(host, null)).then((r) => {
      if (disposed || serial !== setupSerial || current !== cleanupContext() || generation !== contextGeneration) return;
      if (document.visibilityState === 'hidden') { setupNeedsRefresh=true; return; }
      const next: Loadable<SetupView> = r.ok ? { state: 'ready', value: r.setup } : { state: 'error', failure: r.failure ?? { kind: 'unavailable', code: r.code, message: r.code } };
      const changed = JSON.stringify(next) !== JSON.stringify(setup);
      setup = next;
      if (changed) bump();
    });
  }

  /**
   * One text-only ticker per frame for age and elapsed labels. It runs only while the frame is
   * visible and shows such a label, never repaints, and each tick recomputes from the labels'
   * own anchors, so a pause loses nothing.
   */
  function planLabels() {
    const wanted = !disposed && document.visibilityState !== 'hidden' && !!mount!.querySelector('time[data-age],time[data-elapsed]');
    if (!wanted) { if (labelTimer) clearTimeout(labelTimer); labelTimer = null; return; }
    const now = performance.now();
    if (!labelTimer) labelDue = now + LABEL_TICK_MS;
    labelTimer ??= setTimeout(() => {
      labelTimer = null;
      if (ctx) refreshLabels(mount!, paintedLanguage ?? language.snapshot().language);
      planLabels();
    }, labelDue - now);
  }

  function schedule() {
    if (renderQueued) return;
    renderQueued = true;
    queueMicrotask(() => { renderQueued = false; render(); });
  }

  function context(): ViewContext<U> {
    const actionContext = cleanupContext();
    const generation = contextGeneration;
    const currentContext = () => !disposed && document.visibilityState !== 'hidden' && contextGeneration === generation && actionContext === cleanupContext();
    const confirmation = cleanup.target;
    const tidyState = cleanup.tidy;
    const tidyConfirm = tidyState?.confirmation;
    const partGeneration = cacheGeneration;
    const canReadPart = () => !disposed && partGeneration === cacheGeneration && currentScope() !== null && readScope === scopeKey(currentScope());
    const pinned = item.kind !== 'ordinary' ? JSON.stringify(item) : null;
    const inboxPanel = inbox && read && identity && readScope === scopeKey(currentScope()) ? inbox.panel() : null;
    const env: Env = {
      device: ctx?.device,
      locale: language.snapshot().language, now: Date.now(), mono: performance.now(), live: live.snapshot,
      boundSource: read && read.binding.verified ? read.binding.sourceId : null,
      unverifiedSources: new Set(read ? read.sources.filter((s) => !s.verified).map((s) => s.id) : []),
      view: { fresh: !failure, captureEnabled: read?.captureEnabled ?? false },
      // A device that supports hiding must supply its choices before we reflect
      // requests. A missing/read-failed preference must not resurrect one here.
      childNeedsYou: !failure && (!ctx?.features?.deviceStorage || deviceView?.canHide) ? childAttention(inboxPanel) : undefined,
      // Components offer this only for sessions the host currently lists and the verified bound source.
      openSession: (id) => { void host.openSession(id).catch(() => host.toast({ kind: 'error', message: APP_COPY[language.snapshot().language].sessionFailed }).catch(() => {})); },
      openDocumentUrl: openWebUrl,
      openLinkedWorkUrl: openWebUrl,
    };
    const view: ViewContext<U> = {
      host, ctx: ctx!, device: ctx?.device, session, directory, progressContext: targetState(), progressAction: sessionAction(), progressReset: pinned ? () => resetProgress(pinned) : undefined,
      mentionReading: item.kind !== 'mention' ? undefined : !mentionDetail ? { state: 'loading' } :
        mentionDetail.ok ? { state: 'ready', value: mentionDetail } : { state: 'error', failure: mentionDetail.failure },
      health, read: readScope === scopeKey(currentScope()) ? read : null,
      get countFacts() { return countFacts(this.read, this.inbox, paintedRuns, paintedCensus); },
      failure, lastGoodAt, live: live.snapshot, env, ui,
      quiet: { ...(deviceView?.quiet ?? { hide: true, supported: false, error: null, saving: false }),
        choose: async (hide) => {
          if (disposed || document.visibilityState === 'hidden' || !deviceView || hide === deviceView.quiet.hide) return false;
          const saved = await deviceView.setQuiet(hide);
          if (saved && !disposed) announceStatus(() => quietCopy(language.snapshot().language).changed);
          return saved;
        },
        retry: () => { if (ctx) void deviceView?.refresh(ctx.features?.deviceStorage === true); } },
      cancelPlan: plan => {
        const pin = cancellation && cancelPin(pinContext(view), view.health, view.read, plan);
        return pin && cancellation ? cancellation.view(pin) : null;
      },
      language: { ...language.snapshot(), choose: (preference) => {
        languageFocus = !!mount!.querySelector('[data-testid="interface-language"]')?.contains(document.activeElement);
        localLanguageAction = true;
        language.choose(preference);
        localLanguageAction = false;
      } },
      setUi: (patch) => applyUi(patch),
      overlay,
      invalidate: bump,
      updateUi: (fn) => applyUi(fn(ui)),
      retry, retryInbox, currentContext, announce: (text, current) => announceStatus(() => text(language.snapshot().language), () => currentContext() && current()),
      sessionSubscriptions: live.sessionSubscriptionCount,
      handoff: (h) => { const from = focusKey(mount!); handoff = from ? { ...h, from } : null; },
      detail: (p) => { const c = details.get(p.key); return c ? c.value : null; },
      document: (p) => documentOf(p),
      requestDocument: (p) => {
        if (!canReadPart() || !read) return;
        const pin = docPin(p);
        const existing = documentOf(p);
        if (languagePaint && existing) return;
        if (existing && existing.state !== 'error') return;
        const pending: Loadable<DocumentBody> = { state: 'loading' };
        documents.remember(p.key, pin, { capture: p.document.captureId, value: pending });
        const id = identity;
        const generation = cacheGeneration;
        const own = () => !disposed && id === identity && generation === cacheGeneration && documents.get(p.key)?.value.value === pending;
        void readDocument(guardedHost(own), p, read).then((r) => {
          if (!own()) return;
          documents.remember(p.key, pin, r.ok ? { capture: r.body.captureId, value: { state: 'ready', value: r.body } } : { capture: undefined, value: { state: 'error', failure: r.failure } });
          bump();
        });
        bump();
      },
      history: (p) => histories.read(p.key, p.revision) ?? null,
      requestHistory: (p) => {
        if (!canReadPart() || !read) return;
        const existing = histories.read(p.key, p.revision);
        if (existing && existing.state !== 'error') return;
        const pending: Loadable<{ entries: HistoryEntry[]; gap?: boolean; truncated: boolean }> = { state: 'loading' };
        histories.remember(p.key, p.revision, pending);
        const id = identity;
        const generation = cacheGeneration;
        const own = () => !disposed && id === identity && generation === cacheGeneration && histories.read(p.key, p.revision) === pending;
        void readHistory(guardedHost(own), p, 5, health?.historyCounts === 1, read).then((r) => {
          if (!own()) return;
          histories.remember(p.key, p.revision, r.ok ? { state: 'ready', value: { entries: r.entries, gap: r.gap, truncated: r.truncated } } : { state: 'error', failure: r.failure });
          bump();
        });
        bump();
      },
      planActivity: (p) => claimActivity(view, p),
      setup, requestSetup: loadSetup,
      runSetup: async (action, targets, confirmed, expected, currentVisit = () => true) => {
        ++setupSerial;
        const current = cleanupContext();
        const generation = contextGeneration;
        // Either negotiated step family also provides the bodyless, freshly validated capture controls.
        const delivery = setup?.state === 'ready' ? setup.value.delivery : undefined;
        const capability = delivery?.managedMigrationSteps === 1 || delivery?.managedFreshSteps === 1 ? 1 : undefined;
        const active = () => !disposed && current === cleanupContext() && generation === contextGeneration && document.visibilityState !== 'hidden';
        const retired = { ok: false, code: 'context-changed' } as const;
        const r = await trackSetup(setupActions, setupReads, () => active() && currentVisit()
          ? setupCall(host, action, targets, confirmed, expected, capability)
          : Promise.resolve(retired));
        if (!active() || r === retired) {
          if (!disposed) { setupNeedsRefresh=true; if(document.visibilityState !== 'hidden') loadSetup(); }
          return retired;
        }
        if (r.ok && action !== 'inspect' && action !== 'managed-inspect') { ++setupSerial; setup = { state: 'ready', value: r.setup }; resetCaches(); clearReading(); retry(); }
        // A refused action may mean the installation changed: re-read setup once, so the update
        // notice reflects the service again rather than the read the action started from.
        if (!r.ok) loadSetup();
        bump();
        return r;
      },
      storage: host.storage,
      identity,
      cleanup,
      tidyPlans: () => spec.tidyPlans?.(context()) ?? [],
      requestTidy: () => { if (actionContext === cleanupContext()) requestTidy(); },
      retryTidy: () => {
        if (actionContext !== cleanupContext() || tidyState !== cleanup.tidy) return;
        if (tidyState?.selection && tidyState.selectionRequest) {
          const remaining = tidyState.result?.remaining;
          const keys = new Set(remaining?.map(t => t.key));
          // Only the captured remaining plans, under the scope displayed now (each is re-checked when sent).
          const selection = remaining ? {
            scope: spec.selectionScope?.(context()),
            all: false, recount: true, includes: (p: CleanupPlan) => keys.has(p.key),
            plans: remaining.map(t => remainingPlan(t, context())),
          } : tidyState.selectionRequest;
          requestSelection(tidyState.selection, selection);
        }
        else requestTidy(tidyState?.result?.remaining.length ? tidyState.result.remaining : tidyState?.recount);
      },
      requestSelection: (action, selection) => { if (actionContext === cleanupContext()) requestSelection(action, selection); },
      cancelTidy: () => { if (tidyState === cleanup.tidy) cancelTidy(); },
      confirmTidy: () => { if (tidyState === cleanup.tidy && tidyConfirm && tidyConfirm === cleanup.tidy?.confirmation) void executeTidy(false); },
      undoTidy: () => { if (tidyState === cleanup.tidy) void executeTidy(true); },
      moreTidy: () => { if (tidyState === cleanup.tidy) void moreTidy(); },
      deleteTidy: () => { if (tidyState === cleanup.tidy && tidyConfirm && tidyConfirm === cleanup.tidy?.confirmation) deleteTidy(); },
      confirmTidyDelete: () => { if (tidyState === cleanup.tidy && tidyConfirm && tidyConfirm === cleanup.tidy?.confirmation) void executeTidy(false, true); },
      stopTidy: () => { if (tidyState === cleanup.tidy) tidyStopped = true; },
      requestDelete: (plan) => { if (actionContext === cleanupContext()) requestDelete(plan); },
      cancelCleanup: () => { if (confirmation === cleanup.target) cancelCleanup(); },
      // A retired button must never confirm a newer dialog's target.
      confirmDelete: () => { if (confirmation && confirmation === cleanup.target) void runCleanup('delete', confirmation); },
      runCleanup: (action, plan) => { if (read && actionContext === cleanupContext()) void runCleanup(action, cleanupTarget(plan, read.storeId, actionContext)); },
      reading: readingView(),
      summary: summaryView,
      digest: (p) => {
        if (spec.surface !== 'page' || disposed || !read || !identity || readScope !== scopeKey(currentScope()) || !read.plans.includes(p)) return null;
        digests ??= new DigestController({
          service: (current) => guardedHost(current),
          storage: host.storage,
          deviceStorage: () => ctx?.features?.deviceStorage === true,
          visible: () => document.visibilityState !== 'hidden',
          changed: () => { versions.ui++; schedule(); },
        });
        return digests.claim({ identity: digestIdentity(p, read), plan: p, capable: health?.planChangeDigests === 1, fresh: !failure });
      },
      returnSummary: (plans) => {
        if (spec.surface === 'page' || disposed || !session || !view.read || !returnScopeFresh) return null;
        returnSummary ??= new ReturnSummaryController({
          service: guardedHost,
          storage: host.storage,
          deviceStorage: () => ctx?.features?.deviceStorage === true,
          visible: () => document.visibilityState !== 'hidden' && returnScopeFresh && !failure && health?.planChangeDigests === 1,
          changed: (kind) => {
            if (kind === 'data') bump();
            else { versions.ui++; schedule(); }
          },
        });
        const panel = returnSummary.claim({
          scope: session.id, integrationAccount: ctx?.connection?.account || null,
          read: view.read, plans, capable: health?.planChangeDigests === 1, fresh: !failure,
        });
        const state = panel.view;
        if (state.state === 'details' && state.save !== 'pending') {
          paintedReturnSave = state.save;
          if (returnSave !== state.save) {
            const outcome = returnSummaryOutcome(state, env.locale);
            const version = ++returnAnnouncement;
            if (outcome) announceStatus(() => outcome, () => version === returnAnnouncement && document.visibilityState !== 'hidden');
          }
        }
        return panel;
      },
      service: (current) => {
        const generation = contextGeneration, owner = cleanupContext();
        const regular = guardedHost(current);
        const setupStep = guardedHost(() => current() && generation === contextGeneration &&
          owner === cleanupContext() && document.visibilityState !== 'hidden');
        return { serviceRequest: request => request.path === '/v1/setup/managed-step'
          ? trackSetup(setupActions, setupReads, () => setupStep.serviceRequest(request))
          : regular.serviceRequest(request) };
      },
      detailPlan: (p) => { const c = details.get(p.key)?.result; return c?.ok && c.plan.key === p.key ? c.plan : null; },
      detailResult: (p) => {
        const c = details.get(p.key), generation = cacheGeneration, result = c?.result;
        return result ? { result, current: () => canReadPart() && details.get(p.key) === c && c?.result === result && generation === cacheGeneration && document.visibilityState !== 'hidden' } : null;
      },
      refreshSerial: listReads,
      runs: (claim, census) => {
        if (disposed || !read || !identity) return null;
        runs ??= new RunsController({
          service: (current) => guardedHost(current),
          visible: () => document.visibilityState !== 'hidden',
          changed: bump,
        });
        paintedCensus = census ?? censusFor(claim.request.root, directory, live.snapshot);
        paintedRunScope = JSON.stringify([claim.request.source, claim.request.root, claim.request.plan]);
        paintedRuns = runs.claim({ ...claim, owner: JSON.stringify([ctx?.connection?.account ?? '', identity]), capable: health?.subagentRuns === 1 });
        return paintedRuns;
      },
      inbox: inboxPanel,
      openspec,
    };
    return view;
  }

  // A detail refresh may paint a loading gap before rebuilding the same task preview.
  let taskSelection: { reading: Reading | null; item: string | undefined; generation: string | undefined; value: string; start: number; end: number; direction: 'forward' | 'backward' | 'none'; top: number } | null = null;
  let scrolls = new Map<string, { top: number; beforeGap: number }>();
  /** The one timer that re-checks a held background paint. */
  let holdTimer: ReturnType<typeof setTimeout> | null = null;
  function wakeAfter(ms: number) {
    if (holdTimer) clearTimeout(holdTimer);
    holdTimer = setTimeout(() => { holdTimer = null; schedule(); }, ms);
  }
  function render() {
    if (!ctx || disposed) return;
    cancellation?.sync();
    const key = `${versions.data}|${versions.live}|${versions.ui}|${versions.ctx}`;
    // An unchanged successful poll already matches the last painted claim. Otherwise
    // wait until the replacement paint claims its list; never refresh the old claim.
    if (key === paintedKey) { refreshReturnSummary(); return; }
    // Replacing a pressed control suppresses its native click. Defer only background
    // paints; navigation, authority changes and explicit UI actions still retire now.
    const background = contextGeneration === paintedContextGeneration && versions.ui === paintedUi;
    // A hidden frame shows no one its background changes: they paint once, when it is visible again.
    if (background && document.visibilityState === 'hidden') return;
    if (background && pressedTarget?.isConnected) return;
    // A background change must not close a picker the user has open; it paints once the
    // popup closes, including same-session metadata. Navigation and authority/UI
    // changes paint immediately; versions.ctx also includes non-navigation updates.
    // View-owned live popups (More and Filters) update their controls across paints. Unlike an
    // independent SDK picker, they must not stall freshness/capture/cleanup updates,
    // including while one of their nested SDK selects is expanded.
    if (background && [...mount!.querySelectorAll('[aria-haspopup][aria-expanded="true"]')].some(popup => !popup.closest('[data-live-popup]') && !popup.closest('.ap-more'))) {
      wakeAfter(300);
      return;
    }
    // Nor may it wipe text the reader is selecting or about to copy; that hold is limited in time.
    const hold = background ? selectionWait() : 0;
    if (hold > 0) { wakeAfter(hold); return; }
    if (holdTimer) { clearTimeout(holdTimer); holdTimer = null; }
    // A passive default resolution is a background paint, not an explicit UI
    // activation: honor the existing open-picker boundary before applying it.
    const presentation = spec.prepareUi?.(context());
    if (presentation) { const next = { ...ui, ...presentation }; spec.beforeUiChange?.(ui, next); ui = next; versions.ui++; }
    const retainDeferredFocus = contextGeneration === paintedContextGeneration && identity === paintedFocusIdentity;
    paintedFocusIdentity = identity;
    paintedKey = `${versions.data}|${versions.live}|${versions.ui}|${versions.ctx}`;
    paintedUi = versions.ui;
    paintedContextGeneration = contextGeneration;
    if (cleanup.target && !cleanupBusy && !validTarget(cleanup.target)) cleanup = initialCleanup();
    if (cleanup.tidy && cleanup.tidy.context !== tidyContext()) cleanup = { ...initialCleanup(), pending: cleanupBusy };
    paintedResult = cleanup.tidy?.result ?? null;
    preparePreview();
    let vc = context();
    languagePaint = paintedLanguage !== null && paintedLanguageSignature !== languageSignature;

    const ownsFocus = document.hasFocus?.() ?? true;
    const previousFocus = ownsFocus ? document.activeElement : null;
    const active = !ownsFocus && !retainDeferredFocus ? null : deferredFocus && emptyFocus(document.activeElement) ? deferredFocus : document.activeElement as HTMLElement | null;
    // What had focus is judged before the root is replaced: a rebuilt control is detached afterwards, and that must not read as "no focus".
    const activeEmpty = emptyFocus(active), activeId = cleanupFocusFrom ? controlId(active) : '';
    const focus = focusKey(mount!, active);
    const coverage = coverageFocus(mount!, active);
    deferredFocus = null;
    const restoreFocus = (target: HTMLElement) => {
      if (ownsFocus) target.focus({ preventScroll: true });
      else deferredFocus = target;
    };
    const supportText = mount!.querySelector<HTMLTextAreaElement>('[data-testid="reporting-support-preview"]');
    const supportSelection = supportText ? {value:supportText.value,observation:supportText.dataset.observation,start:supportText.selectionStart,end:supportText.selectionEnd,direction:supportText.selectionDirection,top:supportText.scrollTop} : null;
    const oldText = mount!.querySelector<HTMLTextAreaElement>('[data-testid="summary-text"]');
    const textSelection = oldText && preview && oldText.dataset.generation === String(preview.generation) ? { start: oldText.selectionStart, end: oldText.selectionEnd, direction: oldText.selectionDirection, top: oldText.scrollTop } : null;
    const taskText = mount!.querySelector<HTMLTextAreaElement>('textarea[data-task-copy-generation]');
    if (taskText) taskSelection = { reading: paintedReading, item: taskText.dataset.testid, generation: taskText.dataset.taskCopyGeneration, value: taskText.value, start: taskText.selectionStart, end: taskText.selectionEnd, direction: taskText.selectionDirection, top: taskText.scrollTop };
    // Plan-reading disclosures, logical focus and anchor belong to the reading they were painted
    // under; a loading paint without the task list keeps what an earlier paint recorded.
    let logical: Logical | null = null;
    let onFallback = false;
    /** Focus on a task-view or readiness control (outside the task list) of the plan being read. */
    let taskControl = false;
    const oldArticle = mount!.querySelector<HTMLElement>(READING);
    if (reading && paintedReading === reading && oldArticle) {
      for (const d of oldArticle.querySelectorAll<HTMLDetailsElement>('details[data-testid]')) reading.open.set(d.dataset.testid!, d.open);
      const list = oldArticle.querySelector('ul.ap-items');
      // A painted list is authoritative about what is in view; only a loading paint keeps an earlier
      // anchor. With no task row in view (reading Readiness above them), keep the page offset itself.
      if (list) { const top = document.scrollingElement?.scrollTop ?? 0; reading.anchor = anchorOf(list) ?? (top ? { scroll: top } : null); logical = active ? logicalOf(active, list) : null; }
      onFallback = !!active?.matches(TASKS_HEADING) && oldArticle.contains(active);
      // Readiness (Needs you) controls exist only with complete detail too, so they park the same way.
      taskControl = !logical && !onFallback && !!active?.closest('.ap-tasks,[data-testid="focus-controls"],[data-testid="readiness"]') && oldArticle.contains(active);
      if (active && !onFallback) { reading.parked = null; reading.parkedControl = null; }
    }
    const open = new Map([...mount!.querySelectorAll<HTMLDetailsElement>('details[data-testid]')].filter((d) => !d.closest(READING)).map((d) => [d.dataset.testid!, d.open]));
    // A shortened paint can clamp the scroll offset. Keep the last full offset only
    // while the same keyed region is still at that bottom, not after the reader moves away.
    const previousScrolls = scrolls;
    scrolls = new Map([...mount!.querySelectorAll<HTMLElement>('[data-scroll-key]')].map((n) => {
      const key = n.dataset.scrollKey!, top = n.scrollTop;
      const held = n.hasAttribute('data-scroll-transient') && top >= n.scrollHeight - n.clientHeight - 1;
      const beforeGap = held ? Math.max(top, previousScrolls.get(key)?.beforeGap ?? top) : top;
      return [key, { top, beforeGap }];
    }));
    const pageScroll = document.scrollingElement?.scrollTop ?? 0;
    const oldMode = mount!.querySelector<HTMLElement>('[data-reading-mode]')?.dataset.readingMode;
    if (reading && oldMode && oldMode !== 'history' && (oldMode !== 'progress' || oldArticle?.querySelector(COMPLETE_TASKS))) {
      (reading.pagePositions ??= new Map()).set(oldMode, pageScroll);
      const capture = mount!.querySelector<HTMLElement>('.ap-document-view [data-testid="document-text"]');
      if (oldMode === 'document' && capture?.dataset.scrollKey) reading.documentPosition = { key: capture.dataset.scrollKey, top: capture.scrollTop };
    }
    const values = new Map([...mount!.querySelectorAll<HTMLInputElement>('input[data-keep]')].map((n) => [n.dataset.keep!, n.value]));

    // Equal plan and item IDs never carry reading state into another integration account, store, binding or scope.
    const target = spec.reading?.(vc) ?? null;
    const readingKey = target ? JSON.stringify([ctx?.connection?.account ?? '', identity, target.scope, target.plan]) : null;
    const sameReading = reading !== null && reading.key === readingKey;
    if (!sameReading) {
      if (reading || readingKey) retireReadingUi();
      reading = target && readingKey ? { key: readingKey, plan: target.plan, state: { status: 'all', participant: { kind: 'all' }, cursor: { working: null, blocked: null }, state: null, order: 'attention', doneOpen: false, skippedOpen: false }, open: new Map(), anchor: null, parked: null, parkedControl: null, then: [] } : null;
      vc.reading = readingView();
    }
    const positionPlan = reading && spec.actionPlan?.(vc);
    const positionId = positionPlan ? JSON.stringify([positionPlan.cleanup?.state, positionPlan.cleanup?.revision ?? 0, positionPlan.document?.captureId]) : undefined;
    const samePosition = sameReading && reading?.positionId === positionId;
    if (reading && !samePosition) {
      reading.positionId = positionId;
      reading.anchor = null; reading.pagePositions = undefined; reading.documentPosition = undefined;
    }
    // Only take follow-ups whose state is reflected in this paint. A reveal requested
    // by afterPaint can clear filters, but its callback must wait for the next List.
    const readingFollowUps = reading?.then.splice(0) ?? [];

    let root = el('main', 'ap');
    root.dataset.surface = spec.surface;
    root.dataset.testid = 'progress-root';
    root.setAttribute('aria-busy', String(vc.mentionReading?.state === 'loading' || currentScope() !== null && !vc.read && !failure && !(health && !health.ready)));
    digests?.beginPaint(); runs?.beginPaint(); returnSummary?.beginPaint();
    paintedReturnSave = null;
    beginInfoPaint(root);
    paintedRuns = null; paintedCensus = null; paintedRunScope = '';
    activityClaimed = false;
    // A change of account, session, worktree, store or the host's workspace list retires the OpenSpec reading before it paints.
    openspec?.observe();
    spec.paint(root, vc);
    if (!activityClaimed) activity = null;
    // The indicator is absent beside the stage board and a change, except for an incomplete zero; with the existing panels it is absent too.
    if (spec.surface !== 'status' && (openspec?.checked ? incompleteZeroShown(root, vc.inbox, !!vc.read?.truncated) : !root.querySelector('.ap-surface-panel'))) {
      // The rail's footer bar is surface chrome, not reading content: the indicator stays last in
      // the content, directly above the bar (docs/ui.md, Surfaces › Rail footer bar).
      const footer = root.querySelector<HTMLElement>(':scope > [data-testid="rail-footer"]');
      footer?.remove();
      try {
        incomplete.paint(root, {
          facts: vc.countFacts, store: vc.read?.storeId ?? '',
          surface: spec.surface, device: deviceView, runs: paintedRuns, inbox: vc.inbox, locale: vc.env.locale,
          lastGoodAt: vc.lastGoodAt,
          refresh: vc.refreshSerial,
        });
      } finally {
        if (footer) root.append(footer);
      }
      root.dataset.countScope = JSON.stringify([identity, vc.session?.id, scopeKey(currentScope()), paintedRunScope]);
    }
    document.documentElement.lang = vc.env.locale;
    digests?.endPaint(); runs?.endPaint(); returnSummary?.endPaint();
    if (returnSave !== paintedReturnSave && paintedReturnSave === null) returnAnnouncement++;
    returnSave = paintedReturnSave;
    refreshReturnSummary();
    const article = reading ? root.querySelector<HTMLElement>(READING) : null;
    const list = article?.querySelector<HTMLElement>('ul.ap-items') ?? null;
    const complete = !!article?.querySelector(COMPLETE_TASKS);
    const nextMode = root.dataset.readingMode ?? root.querySelector<HTMLElement>('[data-reading-mode]')?.dataset.readingMode;
    for (const d of root.querySelectorAll<HTMLDetailsElement>('details[data-testid]')) {
      const was = d.closest(READING) ? reading?.open.get(d.dataset.testid!) : open.get(d.dataset.testid!);
      if (was !== undefined && was !== d.open) {
        if (languagePaint && d.classList.contains('ap-doc')) d.dataset.languageRestore = 'true';
        d.open = was; d.dispatchEvent(new Event('toggle'));
      }
    }
    // Complete detail (even with no task rows) is authoritative about which disclosures still exist.
    if (reading && complete) {
      const present = new Set([...article!.querySelectorAll<HTMLElement>('details[data-testid]')].map((d) => d.dataset.testid!));
      for (const id of reading.open.keys()) if (!present.has(id)) reading.open.delete(id);
      // Done and Skipped folds use reading state, not the ID-keyed disclosure cache.
      if (!list) reading.state = { ...reading.state, doneOpen: false, skippedOpen: false };
    }
    for (const n of root.querySelectorAll<HTMLInputElement>('input[data-keep]')) {
      const v = values.get(n.dataset.keep!);
      if (v !== undefined && n.value !== v && !n.dataset.fixed) n.value = v;
    }
    // Disclosure handles belong to this logical paint even if a view keeps the
    // physical root and moves the new regions into it.
    const infoRoot = root;
    const nativeMoves = 'moveBefore' in root && typeof root.moveBefore === 'function';
    if (spec.reconcilePaint || ((spec.preserveFocus || sameReading) && nativeMoves)) {
      // State-preserving moves require connected source AND destination. Connect the
      // new tree before removing the old one; no frame is displayed between these steps.
      const previous = mount!.firstElementChild as HTMLElement | null;
      mount!.append(root);
      if (previous) {
        if (nativeMoves) {
          spec.preserveFocus?.(previous, root);
          if (sameReading && complete) preserveFocusedTaskRow(previous, root);
        }
        root = spec.reconcilePaint?.(previous, root) ?? root;
      }
      for (const child of [...mount!.children]) if (child !== root) child.remove();
    } else mount!.replaceChildren(root);
    commitInfoPaint(infoRoot);
    alignMotion(root);
    for (const n of root.querySelectorAll<HTMLElement>('[data-scroll-key]')) {
      const position = samePosition ? reading?.documentPosition : undefined;
      const scroll = scrolls.get(n.dataset.scrollKey!);
      const top = n.closest('.ap-document-view') ? (position?.key === n.dataset.scrollKey ? position?.top : undefined)
        : n.hasAttribute('data-scroll-transient') ? scroll?.top : scroll?.beforeGap;
      if (top) n.scrollTop = top;
    }
    if (document.scrollingElement) {
      // Keep ordinary repaint scroll; changing views resumes only the current reading's actual positions.
      document.scrollingElement.scrollTop = nextMode && (!samePosition || oldMode !== nextMode)
        ? (samePosition ? reading?.pagePositions?.get(nextMode) ?? 0 : 0) : pageScroll;
    }
    // Logical task focus: restored without scrolling, parked at Tasks across a loading gap and
    // brought back only while focus is still parked there.
    let restored = false;
    let back = focus;
    /** Where a parked control goes when its entry is gone from the complete paint: this paint's Tasks heading. */
    let backFallback: HTMLElement | null = null;
    if (sameReading && reading && article) {
      const want = logical ?? (onFallback ? reading.parked : null);
      const toTasks = () => { restored = true; const target = article.querySelector<HTMLElement>(TASKS_HEADING); if (target) restoreFocus(target); };
      if (!complete) {
        // Loading or failed: task rows and controls are absent; the List filter is outside the article but waits at Tasks too.
        if (want) { reading.parked = want; toTasks(); }
        else if (focus && (taskControl || focus.id === LIST_FILTER)) { reading.parkedControl = focus; toTasks(); }
        else if (onFallback) toTasks();
      } else if (want && list) { reading.parked = null; restored = true; restoreLogical(article, list, want, language.snapshot().language, restoreFocus); }
      // An empty complete paint has no task list, but can still have the List filter.
      else if (onFallback && reading.parkedControl && (list || reading.parkedControl.id === LIST_FILTER)) {
        back = reading.parkedControl; reading.parkedControl = null; backFallback = article.querySelector<HTMLElement>(TASKS_HEADING);
      } else if (want || onFallback || (taskControl && !list)) {
        // Complete detail without the remembered target (e.g. no task rows): nothing stays parked;
        // focus stays at the Tasks heading, the nearby fallback.
        reading.parked = null; reading.parkedControl = null; toTasks();
      }
    }
    if (back && !restored && !(back.reading && !sameReading)) {
      // Focus inside a plan returns only to that same plan (source + ID), never a same-ID item elsewhere.
      const f = back;
      const owner = focusOwner(root, f);
      const target = f.index < 0 ? owner : owner?.querySelectorAll<HTMLElement>(FOCUSABLE)[f.index];
      if (!target && sameReading && article && (f.id.startsWith('preview-item-') || f.id === 'preview-toggle')) {
        backFallback = article.querySelector<HTMLElement>('[data-testid="preview-toggle"] button') ?? article.querySelector<HTMLElement>(TASKS_HEADING);
      }
      if (!target && !backFallback && sameReading) backFallback = spec.missingFocus?.(root, f.id) ?? null;
      const landing = target ?? backFallback ?? (coverage && back === focus ? coverageLanding(root, coverage) : null);
      if (landing) restoreFocus(landing);
    }
    const revealHeading = handoff ? resolveHandoff(root, focus) : null;
    if (handoffNote) {
      const at = document.activeElement as HTMLElement | null;
      if (at && root.contains(at) && at.dataset.testid === handoffNote.hook) {
        const note = document.createElement('p');
        note.className = 'ap-note ap-handoff-notice';
        note.dataset.testid = 'focus-handoff-notice';
        if (!handoffNote.quiet) note.setAttribute('role', 'status');
        const locale = language.snapshot().language;
        const text = typeof handoffNote.notice === 'function' ? handoffNote.notice(at, locale) : handoffNote.notice;
        const name = (at.dataset.handoffName ?? at.textContent ?? '').trim().slice(0, 120);
        note.textContent = APP_COPY[locale].focusSuffix(text, name);
        (at.parentElement?.matches('.ap-row,.ap-status-row') ? at.parentElement : at).after(note);
      } else handoffNote = null;
    }
    // After focus restoration and its notices (which change layout above the rows), never before.
    if (sameReading && reading && complete && reading.anchor) { if (list) applyAnchor(list, reading.anchor); reading.anchor = null; }
    if (revealHeading) { const r = revealHeading.getBoundingClientRect(); if (r.bottom < 0 || r.top > innerHeight) revealHeading.scrollIntoView({ block: 'nearest' }); }
    if (cleanupFocus) {
      const owner = root.querySelector<HTMLElement>(`[data-testid="${cleanupFocus}"]`);
      const target = owner?.querySelector<HTMLElement>('button') ?? owner;
      // Never pull focus out of the host or a sibling frame; that request is dropped, not kept for a later paint.
      if (!(document.hasFocus?.() ?? true)) askFocus(null);
      // A deferred move is applied only while focus is still on the control it was queued from, or on none because
      // that control was removed. Judged from the element that had focus before this paint replaced the root, at
      // every paint, also while its target is absent: a person who moved on keeps focus, whatever appears later.
      else if (cleanupFocusFrom !== undefined && !activeEmpty && !(cleanupFocusFrom && activeId === cleanupFocusFrom)) askFocus(null);
      else if (target) { if (target.tagName !== 'BUTTON') target.tabIndex = -1; target.focus({ preventScroll: true }); askFocus(null); }
      // The Plans menu trigger exists whenever the service offers cleanup; a settled read without it will not bring it back by itself.
      else if (cleanupFocus === 'plans-trigger' && vc.read && !vc.failure && !vc.cleanup.pending) askFocus(null);
    }
    const nextText = root.querySelector<HTMLTextAreaElement>('[data-testid="summary-text"]');
    const nextSupport = root.querySelector<HTMLTextAreaElement>('[data-testid="reporting-support-preview"]');
    if(nextSupport && supportSelection && nextSupport.dataset.observation===supportSelection.observation && nextSupport.value===supportSelection.value){nextSupport.setSelectionRange(supportSelection.start,supportSelection.end,supportSelection.direction);nextSupport.scrollTop=supportSelection.top;}
    if (nextText && textSelection) { nextText.setSelectionRange(textSelection.start, textSelection.end, textSelection.direction); nextText.scrollTop = textSelection.top; }
    const nextTask = root.querySelector<HTMLTextAreaElement>('textarea[data-task-copy-generation]');
    if (sameReading && taskSelection?.reading === reading && nextTask && nextTask.dataset.testid === taskSelection.item && nextTask.dataset.taskCopyGeneration === taskSelection.generation && nextTask.value === taskSelection.value) {
      nextTask.setSelectionRange(taskSelection.start, taskSelection.end, taskSelection.direction);
      nextTask.scrollTop = taskSelection.top;
    }
    if (!sameReading || complete) taskSelection = null;
    if (previewFocus) {
      const copyCurrent = previewFocus.generation === undefined || (preview?.generation === previewFocus.generation && canReturnCopyFocus());
      if (copyCurrent && currentPreviewBinding()?.selection === previewFocus.selection) {
        const owner = root.querySelector<HTMLElement>(`[data-testid="${previewFocus.hook}"]`);
        (owner?.matches(FOCUSABLE) ? owner : owner?.querySelector<HTMLElement>('button'))?.focus({ preventScroll: true });
      }
      previewFocus = null;
    }
    if (languageFocus && !vc.language.pending) {
      const active = document.activeElement;
      if ((document.hasFocus?.() ?? true) && (!active || active === document.body || active.closest('[data-testid="interface-language"]'))) {
        root.querySelector<HTMLButtonElement>('[data-testid="interface-language"] button')?.focus({ preventScroll: true });
      }
      languageFocus = false;
    }
    const targetProject = item.kind === 'target' ? projectFor(item.target.directory, live.snapshot) : undefined;
    live.want(targetProject ? [targetProject.id, ...spec.wantProjects(vc)] : spec.wantProjects(vc));
    if (vc.read) loadDetails(spec.wantDetails(vc));
    const keep = spec.retainParts?.(vc);
    if (keep) retainParts(keep);
    if (vc.read) trimDetails(vc);
    spec.afterPaint?.(root, vc, pageScroll, previousFocus);
    openspec?.afterPaint(root);
    // Last: it only fills in what the frame's own focus restoration above did not carry across.
    overlay.commit(root);
    paintedReading = reading;
    for (const then of readingFollowUps) then(root);
    planLabels();
    paintedLanguage = language.snapshot().language;
    paintedLanguageSignature = languageSignature;
    languagePaint = false;
  }

  /**
   * Applies a pending hand-off to this paint. Returns a heading that took focus (to bring into view
   * after the reading anchor), else null.
   */
  function resolveHandoff(root: HTMLElement, before: FocusKey | null): HTMLElement | null {
    const h = handoff!;
    if (h.current && !h.current()) { handoff = null; return null; }
    const owns = document.hasFocus();
    const active = document.activeElement as HTMLElement | null;
    const lost = owns && (!active || active === document.body || !active.isConnected);
    // The user moved on (another control, another frame) before the action's result painted.
    if (!owns || (before && (before.id !== h.from.id || before.plan !== h.from.plan || before.info !== h.from.info || before.key !== h.from.key))) { handoff = null; return null; }
    const hook = (id: string) => { const owner = root.querySelector<HTMLElement>(`[data-testid="${CSS_ESCAPE(id)}"]`); return owner?.matches(FOCUSABLE) ? owner : owner?.querySelector<HTMLElement>('button') ?? owner ?? null; };
    const fromPainted = focusOwner(root, h.from);
    const to = h.to ? hook(h.to) : null;
    if (to && (lost || fromPainted?.contains(active))) {
      to.focus({ preventScroll: true }); handoff = null; return null;
    }
    if (fromPainted) {
      // Not finished, or finished without removing it (e.g. a refused action): a control that was
      // disabled while busy lost focus to body; give it back once it is usable again.
      const again = (h.from.index < 0 ? fromPainted : fromPainted.querySelectorAll<HTMLElement>(FOCUSABLE)[h.from.index]) as HTMLButtonElement | undefined;
      if (lost && again && !again.disabled) again.focus({ preventScroll: true });
      return null;
    }
    if (!lost) { handoff = null; return null; }
    const heading = h.heading?.(root) ?? null;
    if (!heading) { if (!h.heading) handoff = null; return null; } // wait for the resulting state's heading
    handoff = null;
    // Owning headings carry a stable hook and tabindex=-1 in their components, so a later repaint
    // keeps focus on them; the notice is drawn by the caller's notice step.
    heading.focus({ preventScroll: true });
    const notice = typeof h.notice === 'function' ? h.notice(heading, language.snapshot().language) : h.notice;
    handoffNote = notice && heading.dataset.testid && h.notice ? { hook: heading.dataset.testid, notice: h.notice, quiet: h.quiet } : null;
    return heading;
  }

  const contextChanged = () => {
    // Session/directory events can precede ready. Retain their values, but do not
    // start consumers (notably summary reconciliation) without host authority.
    if (!ctx || disposed) return;
    deferredFocus = null;
    contextGeneration++;
    versions.ctx++;
    // Board Tidy belongs to its filtered scope, not the host's current session.
    // A genuine scope/authority transition still drops the captured state forever.
    const tidy = cleanup.tidy?.context === tidyContext() ? cleanup.tidy : undefined;
    cleanup = { ...initialCleanup(), pending: cleanupBusy, tidy }; askFocus(null); handoff = null; handoffNote = null;
    live.restart();
    // A full snapshot or incremental event can move context. Duplicate follow-up events
    // are idempotent; directory-only enrichment does not change a session list scope.
    const moved = scopeMoved();
    reconcilePreview();
    // While not set up, the read-only setup reply (folder hints) is refreshed on navigation; the
    // form keeps every field the user touched.
    if (!setup || setup.state !== 'ready' || !setup.value.configured) loadSetup();
    schedule();
    if (ctx) { spec.onContext?.(context()); if (moved || failure) retry(); }
  };

  const applyContext = (nextSession: SessionSnapshot | null, nextDirectory: string | null) => {
    const moved = nextSession?.id !== session?.id || nextDirectory !== directory;
    if (nextSession?.title !== session?.title || nextSession?.busy !== session?.busy) versions.ctx++;
    session = nextSession;
    directory = nextDirectory;
    if (moved) contextChanged(); else schedule();
  };

  const applyItem = (value: unknown) => {
    if (spec.surface !== 'panel') return;
    const next = progressItem(value);
    const key = JSON.stringify(next);
    if (resetItem !== null) {
      // The host may keep re-delivering the item the user reset away from (ready snapshots,
      // theme updates, an ordinary reopen). Only a different or cleared item ends the reset.
      if (key === resetItem) return;
      resetItem = null;
    }
    if (key === JSON.stringify(item) && !(item.kind === 'mention' && mentionDetail?.ok === false)) return;
    item = next;
    if (ctx) changeItem();
  };
  /** Explicit local return to the host's current session: frame-local, no host or store write. */
  const resetProgress = (pinned: string) => {
    if (disposed || !ctx || spec.surface !== 'panel' || item.kind === 'ordinary' || JSON.stringify(item) !== pinned) return;
    resetItem = pinned;
    item = { kind: 'ordinary' };
    // The context transition cancels hand-offs; keep the one this activation just requested.
    const requested = handoff;
    changeItem();
    handoff = requested;
  };
  const changeItem = () => {
    // Even ordinary → action for the same ID is a new authority/selection boundary.
    gate.retire(); resetCaches(); clearReading(); ui = spec.initialUi();
    read = null; readScope = ''; readSig = ''; failure = null; lastGoodAt = null; mentionDetail = null;
    contextGeneration++; versions.ctx++;
    applyEffectiveContext();
    requestedScope = scopeKey(currentScope());
    spec.onContext?.(context()); retry(); schedule();
  };
  const applyEffectiveContext = () => applyContext(
    item.kind === 'target' ? { id: item.target.id, title: '', busy: false } : item.kind === 'invalid' ? null : hostSession,
    item.kind === 'target' ? item.target.directory : item.kind === 'invalid' ? null : hostDirectory,
  );

  host.onItem((value) => {
    if (disposed) return;
    if (!ctx) itemBeforeReady = true;
    applyItem(value);
  });
  const revalidateAction = () => {
    gate.retire(); resetCaches(); clearReading(); read = null; readScope = ''; readSig = ''; failure = null; lastGoodAt = null;
    mentionDetail = null;
    contextGeneration++; versions.ctx++; live.restart(); requestedScope = scopeKey(currentScope()); retry(); schedule();
  };
  host.onConnection((next) => {
    if (!ctx || disposed || item.kind === 'ordinary' || next.account === ctx.connection?.account) return;
    ctx = { ...ctx, connection: next };
    identity = ''; ui = spec.initialUi(); health = null; observeSwitch(); cleanup = initialCleanup(); revalidateAction(); spec.onContext?.(context());
  });

  host.onReady((next) => {
    applyHostReady(next, document.documentElement);
    applyDeviceHooks(document.documentElement, next.device);
    if (!document.getElementById('ap-style')) {
      const style = el('style', '', CSS + INBOX_CSS + INTENT_CSS + COUNT_CSS + OVERLAY_CSS + BOARD_CSS + (openspec ? OPENSPEC_CSS : ''));
      style.id = 'ap-style';
      document.head.append(style);
    }
    const first = !ctx;
    const integrationAccountChanged = !!ctx && ctx.connection?.account !== next.connection?.account;
    const hostSessionChanged = !first && hostSession?.id !== next.session?.id;
    const hostContextChanged = hostSessionChanged || !first && hostDirectory !== (next.directory ?? null);
    if (!ctx || ctx.locale !== next.locale || ctx.surface !== next.surface || JSON.stringify(ctx.device) !== JSON.stringify(next.device)) versions.ctx++;
    // Ready's explicit item (including null for ordinary opening) is authoritative.
    // A pre-ready replay is retained only if an older snapshot omits the field.
    hostSession = next.session ?? null;
    hostDirectory = next.directory ?? null;
    if (first) {
      if ((!itemBeforeReady || next.item !== undefined) && spec.surface === 'panel') item = progressItem(next.item);
    } else {
      if (hostSessionChanged && item.kind === 'mention') resetProgress(JSON.stringify(item));
      applyItem(next.item);
    }
    if (returnSummary && ctx?.features?.deviceStorage !== next.features?.deviceStorage) {
      if (next.features?.deviceStorage !== true) retireReturnSummary();
      versions.ctx++;
    }
    ctx = next;
    language.ready(next.locale, next.features?.deviceStorage === true);
    void deviceView?.refresh(next.features?.deviceStorage === true);
    document.documentElement.lang = paintedLanguage ?? language.snapshot().language;
    // Ready is authoritative, not just a theme notification. Adopt both fields before
    // any refresh/onContext callback; later directory/session events repeat this state.
    const nextSession = item.kind === 'target' ? { id: item.target.id, title: '', busy: false } : item.kind === 'invalid' ? null : hostSession;
    const nextDirectory = item.kind === 'target' ? item.target.directory : item.kind === 'invalid' ? null : hostDirectory;
    if (integrationAccountChanged) {
      contextGeneration++;
      gate.retire(); resetCaches(); clearReading(); ui = spec.initialUi(); identity = ''; read = null; readScope = ''; readSig = ''; health = null;
      failure = null; lastGoodAt = null; mentionDetail = null;
      observeSwitch(); cleanup = initialCleanup(); askFocus(null); handoff = null; handoffNote = null;
      session = nextSession; directory = nextDirectory;
      requestedScope = scopeKey(currentScope());
      versions.ctx++; live.restart(); spec.onContext?.(context()); gate.request();
    }
    if (first) {
      session = nextSession;
      directory = nextDirectory;
      live.start();
      requestedScope = scopeKey(currentScope());
      spec.onContext?.(context());
      gate.request();
    } else if (!integrationAccountChanged) applyContext(nextSession, nextDirectory);
    if (hostContextChanged && !integrationAccountChanged && sessionAction()) revalidateAction();
    schedule();
  });
  host.onSession((next) => {
    const changed = hostSession?.id !== next?.id;
    hostSession = next ?? null;
    if (changed && ctx) {
      if (item.kind === 'mention') resetProgress(JSON.stringify(item));
      else if (sessionAction()) revalidateAction();
    }
    applyEffectiveContext();
  });
  host.onDirectory((next) => {
    const changed = hostDirectory !== (next ?? null);
    hostDirectory = next ?? null;
    if (changed && ctx && sessionAction()) {
      // Workspace changes require current coverage again, not the visible chat's identity.
      revalidateAction();
    }
    applyEffectiveContext();
  });

  // Motion stops while hidden or disposed (style.ts `[data-ap-hidden]`) and resumes on the shared phase.
  const html = document.documentElement;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      delete html.dataset.apHidden;
      alignMotion(mount.firstElementChild);
      language.visible();
      if (ctx) refreshLabels(mount, paintedLanguage ?? language.snapshot().language);
      planLabels();
      digests?.visible();
      if (ctx && setupNeedsRefresh) loadSetup();
      retry();
      if (detailsDeferred) { detailsDeferred = false; bump(); } else schedule();
    } else {
      retireSetupSteps();
      setupNeedsRefresh = true;
      language.hidden();
      cancellation?.retire();
      if (activity) { activity = null; versions.ui++; schedule(); }
      html.dataset.apHidden = '';
      digests?.hidden();
      returnScopeFresh = false;
      retireReturnSummary();
      runs?.hidden();
      inbox?.retire('hidden');
      spec.retire?.('hidden');
      retireHiddenDetails();
      if (timer) { clearTimeout(timer); timer = null; }
      planLabels();
    }
  });
  // Focus return re-reads only the shared review checkpoint of an open digest (coalesced).
  window.addEventListener('focus', () => { returnFocus(); language.refresh(); digests?.focus(); });
  window.addEventListener('pagehide', () => {
    popupInput.abort();
    disposed = true;
    activity = null;
    cancellation?.retire();
    retireSetupSteps();
    language.dispose();
    digests?.dispose();
    returnSummary?.dispose();
    runs?.retire();
    incomplete.dispose();
    openspec?.dispose();
    inbox?.retire('dispose');
    spec.retire?.('dispose');
    html.dataset.apHidden = '';
    gate.stop();
    if (timer) clearTimeout(timer);
    if (holdTimer) clearTimeout(holdTimer);
    planLabels();
    live.dispose();
    memory.clear();
    clearReading();
    preview = null; previewFocus = null; previewGeneration++;
    overlay.dispose();
  });
}

const CSS_ESCAPE = (s: string) => (globalThis.CSS?.escape ? globalThis.CSS.escape(s) : s.replace(/["\\]/g, '\\$&'));
