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
import type { SetupAction } from './adapter.ts';
import type { SelectionRequest, CleanupPlan, CleanupScan, CleanupState, CleanupTarget } from './cleanup.ts';
import { beginInfoPaint, commitInfoPaint, el, refreshLabels, type Env } from './components.ts';
import { LiveWorkspace, projectFor, sessionLabel, type LiveSnapshot } from './live.ts';
import { progressItem, progressTargetState, progressTargetRead, type MentionItem, type ProgressItem, type ProgressContextState } from './session-context.ts';
import type { DocumentBody, HealthView, HistoryEntry, PlanActivityState, PlanActivityView, PlanDetail, PlanView, ReadingState, SetupTargets, SetupView, StoreRead } from './model.ts';
import { LIMITS, type PlanActivityRequest } from '../../shared/progress.ts';
import { RecentMemory, RefreshGate } from './refresh.ts';
import { DigestController, type DigestPanel } from './change-digest.ts';
import { ReturnSummaryController } from './return-summary.ts';
import { returnSummaryOutcome } from './return-summary-view.ts';
import type { ReturnSummaryPanel } from './return-summary-contract.ts';
import { RunsController, type RunsClaim, type RunsPanel } from './runs.ts';
import { CheckpointStore, type CheckpointIdentity } from './change-digest-checkpoint.ts';
import { userCancelCall, MAX_LIST_PAGES, readDetail, readPlanHead, readPlanActivity, readList, setupCall, type DetailResult, type InboxDemand, type ListScope, type PlanHeadResult, type ReadFailure, type FreshnessResult, type ServiceHost, type SetupResult } from './source.ts';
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
import { CSS } from './style.ts';
import { directoryKey } from './path.ts';
import { LanguageController, type LanguageSnapshot } from './language.ts';
import type { InterfaceLanguage, LanguagePreference } from './i18n.ts';
import { retireSetupSteps } from './setup.ts';
import { preserveFocusedTaskRow } from './focus-targets.ts';
import { incompleteZeroShown, OPENSPEC_CSS, OPENSPEC_ENTRY, OpenSpecReading, settledWorkspaceEntries } from './openspec-shell.ts';
import { createPlanDocuments } from './plan-documents.ts';
import { createPlanDetails, withFreshRelations } from './plan-details.ts';
import { createSummaryPreview, type PreviewBinding } from './summary-preview.ts';
import { createPlanCleanup } from './plan-cleanup.ts';
import { createPaintHold } from './paint-hold.ts';
import { createReadingContinuity } from './reading-continuity.ts';
import { createFocusHandoff } from './focus-handoff.ts';

const APP_EN = {
  sessionFailed: 'That session could not be opened here.',
  linkFailed: 'Could not open this link.',
};
const APP_RU: typeof APP_EN = {
  sessionFailed: 'Не удалось открыть эту сессию здесь.',
  linkFailed: 'Не удалось открыть ссылку.',
};
const APP_ZH: typeof APP_EN = {
  sessionFailed: '无法在此处打开该会话。',
  linkFailed: '无法打开此链接。',
};
const APP_COPY: Record<InterfaceLanguage, typeof APP_EN> = { en: APP_EN, ru: APP_RU, 'zh-CN': APP_ZH };

export const REFRESH_MS = 3000;
const withoutTurnObservations = (r: StoreRead): StoreRead => r.plans.some(p => p.turnObservation)
  ? { ...r, plans: r.plans.map(({ turnObservation: _turn, ...p }) => p) } : r;
export const RETRY_MS = 8000;
export const RECENT_SCOPES = 8;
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

const scopeKey = (s: ListScope | null) => (s ? `s:${s.session ?? ''}|d:${s.session ? '' : directoryKey(s.directory ?? '')}|a:${s.archived ?? 'exclude'}` : 'none');

/** What the activity log needs to know of the frame, and what it tells it. */
interface PlanActivityDeps {
  service: (current: () => boolean) => ServiceHost;
  /** The reader's action, or its reply, changed what is shown. */
  repaint: () => void;
}

/** The activity log of the plan shown as a list: one visit, which ends once a paint no longer claims it. */
function createPlanActivity(deps: PlanActivityDeps) {
  let disposed = false;
  type ActivityVisit = { key: string; revision: number; value: PlanActivityState };
  let activity: ActivityVisit | null = null;
  let activityClaimed = false;
  /** `owner`: the account, store and view scope the plan is read under. */
  function claim(p: PlanView, r: Pick<StoreRead, 'storeId' | 'binding'>, owner: string): PlanActivityView {
    const request = { storeId: r.storeId, binding: r.binding, source: p.sourceId, plan: p.id, cleanupRev: p.cleanup?.revision ?? 0 };
    const key = JSON.stringify([owner, p.key, request.cleanupRev]);
    if (activity?.key !== key) activity = { key, revision: p.revision, value: { state: 'closed' } };
    const visit = activity;
    visit.revision = p.revision;
    activityClaimed = true;
    const live = () => !disposed && activity === visit && document.visibilityState !== 'hidden';
    return { value: visit.value, act: action => {
      if (!live()) return;
      const state = visit.value;
      if (action === 'close') { visit.value = { state: 'closed' }; deps.repaint(); return; }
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
      deps.repaint();
      void readPlanActivity(deps.service(current), { ...request, through } satisfies PlanActivityRequest).then(result => {
        if (!current()) return;
        visit.value = result.ok ? { state: 'ready', pin, through, rows: result.rows, nextThrough: result.nextThrough }
          : { state: 'failure', pin, through };
        deps.repaint();
      });
    } };
  }

  return {
    claim,
    beginPaint() { activityClaimed = false; },
    endPaint() { if (!activityClaimed) activity = null; },
    /** Ends the visit; true when there was one. */
    retire() { const had = !!activity; activity = null; return had; },
    dispose() { disposed = true; activity = null; },
  };
}

/** What the setup status needs to know of the frame, and what it tells it. */
interface SetupStatusDeps {
  host: ServiceHost;
  /** The account, store, scope and visit a reply must still belong to. */
  context: () => string;
  changed: () => void;
  /** The service carried out a setup action: everything read before it is out of date. */
  acted: () => void;
}

/** What the service last said about its setup, when to ask again, and the setup actions of one frame. */
function createSetupStatus(deps: SetupStatusDeps) {
  let setup: Loadable<SetupView> | null = null;
  let setupSerial = 0;
  let disposed = false;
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
  function refreshDue() {
    return setupNeedsRefresh || !setup || setup.state === 'ready' && (setup.value.activation === 'reload-required' ||
      setup.value.delivery?.kind === 'managed' && setup.value.delivery.configuration === 'configured');
  }
  function load() {
    if (disposed) return;
    if (document.visibilityState === 'hidden' || setupActions.size) { setupNeedsRefresh=true; return; }
    setupNeedsRefresh=false;
    const serial = ++setupSerial;
    const context = deps.context();
    setup = setup && setup.state === 'ready' ? setup : { state: 'loading' };
    void trackSetup(setupReads, setupActions, () => setupCall(deps.host, null)).then((r) => {
      if (disposed || serial !== setupSerial || context !== deps.context()) return;
      if (document.visibilityState === 'hidden') { setupNeedsRefresh=true; return; }
      const next: Loadable<SetupView> = r.ok ? { state: 'ready', value: r.setup } : { state: 'error', failure: r.failure ?? { kind: 'unavailable', code: r.code, message: r.code } };
      const changed = JSON.stringify(next) !== JSON.stringify(setup);
      setup = next;
      if (changed) deps.changed();
    });
  }
  async function run(action: SetupAction, targets: SetupTargets | null, confirmed: boolean, expected?: string, currentVisit: () => boolean = () => true): Promise<SetupResult> {
    ++setupSerial;
    const context = deps.context();
    // Either negotiated step family also provides the bodyless, freshly validated capture controls.
    const delivery = setup?.state === 'ready' ? setup.value.delivery : undefined;
    const capability = delivery?.managedMigrationSteps === 1 || delivery?.managedFreshSteps === 1 ? 1 : undefined;
    const active = () => !disposed && context === deps.context() && document.visibilityState !== 'hidden';
    const retired = { ok: false, code: 'context-changed' } as const;
    const r = await trackSetup(setupActions, setupReads, () => active() && currentVisit()
      ? setupCall(deps.host, action, targets, confirmed, expected, capability)
      : Promise.resolve(retired));
    if (!active() || r === retired) {
      if (!disposed) { setupNeedsRefresh=true; if(document.visibilityState !== 'hidden') load(); }
      return retired;
    }
    if (r.ok && action !== 'inspect' && action !== 'managed-inspect') { ++setupSerial; setup = { state: 'ready', value: r.setup }; deps.acted(); }
    // A refused action may mean the installation changed: re-read setup once, so the update
    // notice reflects the service again rather than the read the action started from.
    if (!r.ok) load();
    deps.changed();
    return r;
  }

  return {
    get value() { return setup; },
    load, run,
    /** Asks again with a successful refresh, when an answer is missing, was put off or can change by itself. */
    refresh() { if (refreshDue()) load(); },
    /** Forgets the answer; a read in flight may still replace it. */
    clear() { setup = null; },
    /** The service or store changed: neither the answer nor a read in flight holds. */
    retire() { setup = null; setupSerial++; },
    /** While not set up, the read-only reply (folder hints) is refreshed on navigation; the form keeps every field the user touched. */
    navigated() { if (!setup || setup.state !== 'ready' || !setup.value.configured) load(); },
    hidden() { setupNeedsRefresh = true; },
    visible() { if (setupNeedsRefresh) load(); },
    /** A setup read, or a step of an action, sent by another part of the frame: the two never overlap. */
    trackRead: <T>(send: () => Promise<T>) => trackSetup(setupReads, setupActions, send),
    trackAction: <T>(send: () => Promise<T>) => trackSetup(setupActions, setupReads, send),
    dispose() { disposed = true; },
  };
}

export function startView<U>(spec: ViewSpec<U>) {
  const host = connectHost();
  const mount = document.getElementById('root');
  if (!mount) throw new Error('Missing #root');
  const hold = createPaintHold(mount, () => schedule());

  const locale = () => language.snapshot().language;
  const continuity = createReadingContinuity({
    root: mount, language: locale, previewShown: generation => previews.shows(generation), missingFocus: spec.missingFocus,
    repaint: () => { versions.ui++; schedule(); },
  });
  const handoffs = createFocusHandoff(mount, locale);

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
  /** Waiting-delegation notes are painted on task rows; Work Status has none, so it never asks. */
  const asksIntent = spec.surface !== 'status';
  let listReads = 0;
  const details = createPlanDetails({
    surface: spec.surface,
    service: current => guardedHost(current),
    list: () => ({ read, health, identity, serial: listReads, refresh: gate.current }),
    shown: () => spec.wantDetails(context()),
    opened: () => spec.refreshDetails?.(context()) ?? [],
    reading: () => ({ key: JSON.stringify(spec.reading?.(context()) ?? null), visit: continuity.current }),
    adoptToken: (row, delegationToken) => { if (read) read = { ...read, plans: read.plans.map(n => n === row ? { ...n, delegationToken } : n) }; },
    changed: () => bump(),
  });
  const documents = createPlanDocuments({ service: current => guardedHost(current), identity: () => identity, changed: () => bump() });
  /** A shown plan whose detail or token refresh failed repaints so it is retried; one the reader left never does. */
  const wantedDetailFailed = () => { const vc = context(); return !!vc.read && details.failed(spec.wantDetails(vc)); };
  const activity = createPlanActivity({ service: current => guardedHost(current), repaint: () => { versions.ui++; schedule(); } });
  const setup = createSetupStatus({
    host, context: () => `${contextGeneration}|${cleanupContext()}`, changed: () => bump(),
    acted: () => { resetCaches(); continuity.clear(); retry(); },
  });
  const cleanup = createPlanCleanup<U>({
    view: spec, context: () => context(), host, service: current => guardedHost(current),
    facts: () => ({ read, health, failure, current: readScope === scopeKey(currentScope()) }),
    planContext: () => cleanupContext(), tidyContext: () => tidyContext(),
    paint: kind => { if (kind === 'action') versions.ui++; else versions.data++; schedule(); },
    retireList: () => gate.retire(),
    settled: (keys, confirmed, returned) => {
      gate.retire(); resetCaches(); forgetPlans(keys, confirmed, returned);
      read = null; readScope = ''; readSig = ''; failure = null;
    },
    reload: () => retry(),
    review: (target, listed) => digestIdentity({ sourceId: target.request.source, id: target.request.plan }, { storeId: target.request.storeId, binding: listed.binding }),
    forgetReview: review => { if (digests) digests.forget(review); else void new CheckpointStore(host.storage, () => ctx?.features?.deviceStorage === true).forget(review); },
  });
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
  function previewBinding(vc: ViewContext<U>, p: PlanView): PreviewBinding | null {
    const target = spec.reading?.(vc);
    if (disposed || spec.surface === 'status' || !vc.read || !target || target.plan !== p.key || !vc.read.plans.includes(p)) return null;
    const selection = JSON.stringify([ctx?.connection?.account ?? '', identity, spec.surface, target.scope, p.sourceId, p.id]);
    return { selection, key: JSON.stringify([selection, p.revision, p.cleanup?.revision ?? 0, details.generation, vc.read.captureEnabled]), plan: p };
  }
  function currentPreviewBinding(): PreviewBinding | null {
    if (!ctx || disposed) return null;
    const vc = context();
    const target = spec.reading?.(vc);
    const p = target && vc.read?.plans.find((p) => p.key === target.plan);
    return p ? previewBinding(vc, p) : null;
  }
  const previews = createSummaryPreview({
    binding: p => p ? previewBinding(context(), p) : currentPreviewBinding(),
    read: () => read,
    language: () => language.snapshot().language,
    settled: p => details.settled(p),
    retireReads: () => retireParts(),
    reload: p => { details.load([p], true); versions.ui++; schedule(); retry(); },
    repaint: () => { versions.ui++; schedule(); },
    announce: (text, current) => announceStatus(text, current),
  });
  const memory = new RecentMemory<{ read: StoreRead; sig: string; health: HealthView; at: number }>(RECENT_SCOPES);
  // Authority of a remembered read: this frame's integration account and the service's store + binding.
  // (A frame document belongs to one host server; a runtime switch reloads the frame.)
  const memoryKey = (key: string) => `${ctx?.connection?.account ?? ''}|${identity}#${key}`;

  const bump = () => { versions.data++; schedule(); };
  /** The selection the part reads belong to changed or lost its authority: nothing in flight may land. */
  const retireParts = () => {
    activity.retire();
    details.retire(); documents.retire();
    previews.renew();
  };
  const resetCaches = (sameReturnVisit = false) => {
    cancellation?.retire(); retireParts(); details.clear(); documents.clear(); memory.clear(); runs?.retire(); inbox?.retire('reset');
    if (!sameReturnVisit) retireReturnSummary();
    spec.retire?.('reset');
  };
  /**
   * `confirmed`: plans a cleanup receipt took out of view, each with the cleanup generation the receipt returned;
   * `returned`: plans a receipt put back (Undo).
   */
  /** Callers choose how the change repaints: an explicit action or refresh bumps `versions.ui`, a run's own end `versions.data`. */
  const forgetPlans = (keys: Set<string>, confirmed?: ReadonlyMap<string, number>, returned?: ReadonlySet<string>) => {
    if (continuity.current && keys.has(continuity.current.plan)) continuity.clear();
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
        contextGeneration++; versions.ctx++; continuity.clear(); spec.onContext?.(context()); retry();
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
    if (Object.keys(patch).length) cleanup.dismissResult();
    const next = { ...ui, ...patch }; spec.beforeUiChange?.(ui, next);
    ui = next; versions.ui++; schedule();
    cancellation?.sync();
    // Retire synchronously, including while busy: away → back before a paint or
    // receipt must never revive the captured state object used by current().
    cleanup.reconcileScope();
    if (scopeMoved()) retry();
    previews.reconcile();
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
    if (cleanup.running) { plan(REFRESH_MS); return; }
    cleanup.expireResult();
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
          if (result.relations) details.adoptRelations(result.relations);
          details.refreshHeads(generation, false);
        }
        if (failure || wantedDetailFailed()) versions.data++;
        // Same setup recheck as a list refresh: a pending reload notice clears once the service observes it.
        setup.refresh();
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
      ? setup.trackRead(() => listHost.serviceRequest(request))
      : listHost.serviceRequest(request) }, scope, MAX_LIST_PAGES, spec.needsYou ? { demand: spec.needsYou, mono: () => performance.now() } : undefined, asksIntent);
    if (disposed || generation !== gate.current) return; // a retired context owns nothing
    if (item.kind === 'target' && scope && result.ok) {
      const validated = result.read && progressTargetRead(result.read);
      result = validated ? { ...result, read: validated } : { ok: false, failure: { kind: 'invalid', code: 'ACTION_CONTEXT', message: 'The complete source-qualified session context could not be verified.' } };
    }
    // Action reads never retain old data as an alternative to denied/incomplete context.
    if (item.kind !== 'ordinary' && !result.ok) {
      resetCaches(); continuity.clear(); read = null; readScope = ''; readSig = ''; lastGoodAt = null;
    }
    if (result.ok && !result.health.ready && read) {
      // The service no longer finds its setup, but this frame showed data from it: keep that
      // data visibly stale instead of replacing it with a setup form.
      if (health?.ready !== false) { setup.clear(); setup.load(); }
      health = result.health;
      if (cleanup.supportChanged(health)) versions.data++;
      if (failure?.kind !== 'setup-lost') versions.data++;
      failure = { kind: 'setup-lost', code: result.health.diagnostics.join(',') || 'not-ready', message: 'The progress service reports that it is not set up.' };
      schedule();
      plan(RETRY_MS);
      return;
    }
    if (result.ok) {
      const nextHealth = result.health;
      let authorityChanged = false;
      if (health && health.ready !== nextHealth.ready) setup.retire();
      const nextRead = result.read;
      if (nextRead) {
        const nextIdentity = `${nextRead.storeId}|${nextRead.binding.sourceId ?? ''}|${nextRead.binding.verified}`;
        // Initial adoption is a context transition too: consumers must learn the identity
        // before a user choice, not discover it on the next host-session switch.
        authorityChanged = nextIdentity !== identity;
        if (authorityChanged) setup.retire();
        // A hand-off belongs to the old store/binding: it never focuses or announces in the new one.
        if (identity && authorityChanged) { ui = spec.initialUi(); versions.ui++; resetCaches(); continuity.clear(); openspec?.retire(); cleanup.reset(); handoffs.cancel(); live.restart(); }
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
          retireParts(); details.clearDetails();
        }
        readSig = sig; read = nextRead; readScope = key; health = nextHealth; versions.data++;
        if (cleanup.supportChanged(health)) versions.data++;
      }
      // A failed detail is retried once per successful list refresh (poll or Try again), never per paint.
      listReads++;
      // A remembered or newly shown frame may get an identical list back. It still
      // needs a paint to claim a fresh visit after the old one was retired.
      const returnFresh = !!nextRead && document.visibilityState !== 'hidden';
      if (spec.surface !== 'page' && returnScopeFresh !== returnFresh) versions.data++;
      returnScopeFresh = returnFresh;
      if (cancellation?.afterRefresh()) versions.data++;
      details.refreshHeads(generation);
      // A failed waiting-delegation refresh is retried on the same terms.
      if (wantedDetailFailed()) versions.data++;
      // Only a complete, current-generation list read for a real scope is remembered.
      // Turn observations are evidence for this reply only: a remembered scope never repaints one.
      if (scope && nextRead && identity) { const kept = withoutTurnObservations(nextRead); memory.set(memoryKey(key), { read: kept, sig: kept === nextRead ? sig : JSON.stringify([key, nextHealth, kept]), health: nextHealth, at: Date.now() }); }
      // Setup status (reload-required, capture off) is shown on every surface. A pending reload is
      // re-read each refresh so the notice clears once the service observes the loaded companion.
      setup.refresh();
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
        if (cleanup.supportChanged(result.health)) versions.data++;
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
      if (disposed || !ctx || failure || document.visibilityState === 'hidden' || cleanup.busy) return null;
      const vc = context();
      const candidate = spec.cancelCandidate ? spec.cancelCandidate(vc) : spec.actionPlan?.(vc) ?? null;
      return cancelPin(pinContext(vc), vc.health, vc.read, candidate);
    },
    send: (request, structuralRev) => userCancelCall(host, request, structuralRev),
    operation: () => crypto.randomUUID(),
    refreshSerial: () => listReads,
    changed: focus => {
      if (disposed) return;
      if (focus) cleanup.askFocus(focus === 'keep' ? 'plan-cancel-keep' : 'more-trigger');
      versions.ui++; schedule();
    },
    settled: result => {
      void host.toast({ kind: result === 'success' ? 'success' : 'error', message: cancelCopy(language.snapshot().language)[result] }).catch(() => {});
      if (result !== 'success') return;
      gate.retire(); resetCaches(); continuity.clear();
      read = null; readScope = ''; readSig = ''; failure = null;
      versions.data++; schedule(); retry();
    },
  });
  // Board bulk actions follow its own filters, not host-session notifications.
  const tidyContext = () => JSON.stringify([ctx?.connection?.account ?? '', identity, spec.surface === 'page' ? null : session?.id ?? null, scopeKey(currentScope()), spec.tidyScope?.(context())]);
  function sameMentionHead(shown: Extract<DetailResult, { ok: true }>, head: Extract<PlanHeadResult, { ok: true }>) {
    const { envelope, plan: p } = head, at = shown.snapshot?.identity;
    return p.revision === shown.plan.revision && (p.cleanup?.revision ?? 0) === (shown.plan.cleanup?.revision ?? 0) &&
      (!at || at.storeId === envelope.storeId && at.binding.sourceId === envelope.binding.sourceId && at.binding.verified === envelope.binding.verified && shown.snapshot!.captureEnabled === envelope.captureEnabled) &&
      !!shown.sourceVerified === envelope.sources.some(s => s.id === p.sourceId && s.verified);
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
    const partGeneration = details.generation;
    const canReadPart = () => !disposed && partGeneration === details.generation && currentScope() !== null && readScope === scopeKey(currentScope());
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
      handoff: handoffs.request,
      detail: details.value,
      document: documents.documentOf,
      requestDocument: (p) => { if (canReadPart() && read) documents.requestDocument(p, read, languagePaint); },
      history: documents.historyOf,
      requestHistory: (p) => { if (canReadPart() && read) documents.requestHistory(p, read, health?.historyCounts === 1); },
      planActivity: (p) => {
        const target = spec.reading?.(view), r = view.read;
        if (!r || target?.plan !== p.key || document.visibilityState === 'hidden') return null;
        return activity.claim(p, r, JSON.stringify([ctx?.connection?.account ?? '', identity, target.scope]));
      },
      setup: setup.value, requestSetup: setup.load, runSetup: setup.run,
      storage: host.storage,
      identity,
      ...cleanup.controls(actionContext),
      reading: continuity.view(),
      summary: previews.view,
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
          ? setup.trackAction(() => setupStep.serviceRequest(request))
          : regular.serviceRequest(request) };
      },
      detailPlan: (p) => { const c = details.held(p)?.result; return c?.ok && c.plan.key === p.key ? c.plan : null; },
      detailResult: (p) => {
        const held = details.held(p);
        return held ? { result: held.result, current: () => canReadPart() && held.current() && document.visibilityState !== 'hidden' } : null;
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

  function render() {
    if (!ctx || disposed) return;
    cancellation?.sync();
    const key = `${versions.data}|${versions.live}|${versions.ui}|${versions.ctx}`;
    // An unchanged successful poll already matches the last painted claim. Otherwise
    // wait until the replacement paint claims its list; never refresh the old claim.
    if (key === paintedKey) { refreshReturnSummary(); return; }
    // Navigation, authority changes and explicit UI actions still retire the painted state now.
    const background = contextGeneration === paintedContextGeneration && versions.ui === paintedUi;
    // A hidden frame shows no one its background changes: they paint once, when it is visible again.
    if (background && (document.visibilityState === 'hidden' || hold.waits())) return;
    hold.clear();
    // A passive default resolution is a background paint, not an explicit UI
    // activation: honor the existing open-picker boundary before applying it.
    const presentation = spec.prepareUi?.(context());
    if (presentation) { const next = { ...ui, ...presentation }; spec.beforeUiChange?.(ui, next); ui = next; versions.ui++; }
    const sameContext = contextGeneration === paintedContextGeneration && identity === paintedFocusIdentity;
    paintedFocusIdentity = identity;
    paintedKey = `${versions.data}|${versions.live}|${versions.ui}|${versions.ctx}`;
    paintedUi = versions.ui;
    paintedContextGeneration = contextGeneration;
    cleanup.beginPaint();
    previews.prepare();
    let vc = context();
    languagePaint = paintedLanguage !== null && paintedLanguageSignature !== languageSignature;

    const place = continuity.capture(sameContext);
    // What had focus is judged before the root is replaced: a rebuilt control is detached afterwards, and that must not read as "no focus".
    const applyCleanupFocus = cleanup.captureFocus(place.active);

    // Equal plan and item IDs never carry reading state into another integration account, store, binding or scope.
    const target = spec.reading?.(vc);
    if (place.open(target ? { key: JSON.stringify([ctx?.connection?.account ?? '', identity, target.scope, target.plan]), plan: target.plan } : null)) vc.reading = continuity.view();
    const positionPlan = continuity.current && spec.actionPlan?.(vc);
    place.position(positionPlan ? JSON.stringify([positionPlan.cleanup?.state, positionPlan.cleanup?.revision ?? 0, positionPlan.document?.captureId]) : undefined);

    let root = el('main', 'ap');
    root.dataset.surface = spec.surface;
    root.dataset.testid = 'progress-root';
    root.setAttribute('aria-busy', String(vc.mentionReading?.state === 'loading' || currentScope() !== null && !vc.read && !failure && !(health && !health.ready)));
    digests?.beginPaint(); runs?.beginPaint(); returnSummary?.beginPaint();
    paintedReturnSave = null;
    beginInfoPaint(root);
    paintedRuns = null; paintedCensus = null; paintedRunScope = '';
    activity.beginPaint();
    // A change of account, session, worktree, store or the host's workspace list retires the OpenSpec reading before it paints.
    openspec?.observe();
    spec.paint(root, vc);
    activity.endPaint();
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
    place.restoreContent(root, languagePaint);
    // Disclosure handles belong to this logical paint even if a view keeps the
    // physical root and moves the new regions into it.
    const infoRoot = root;
    const nativeMoves = 'moveBefore' in root && typeof root.moveBefore === 'function';
    if (spec.reconcilePaint || ((spec.preserveFocus || place.sameReading) && nativeMoves)) {
      // State-preserving moves require connected source AND destination. Connect the
      // new tree before removing the old one; no frame is displayed between these steps.
      const previous = mount!.firstElementChild as HTMLElement | null;
      mount!.append(root);
      if (previous) {
        if (nativeMoves) {
          spec.preserveFocus?.(previous, root);
          if (place.sameReading && place.complete) preserveFocusedTaskRow(previous, root);
        }
        root = spec.reconcilePaint?.(previous, root) ?? root;
      }
      for (const child of [...mount!.children]) if (child !== root) child.remove();
    } else mount!.replaceChildren(root);
    commitInfoPaint(infoRoot);
    alignMotion(root);
    place.restoreScroll(root);
    place.restoreFocus(root);
    const revealHeading = handoffs.resolve(root, place.focus);
    handoffs.showNote(root);
    place.restoreAnchor();
    if (revealHeading) { const r = revealHeading.getBoundingClientRect(); if (r.bottom < 0 || r.top > innerHeight) revealHeading.scrollIntoView({ block: 'nearest' }); }
    applyCleanupFocus(root, !!vc.read && !vc.failure && !vc.cleanup.pending);
    place.restoreSelections(root);
    previews.applyFocus(root);
    if (languageFocus && !vc.language.pending) {
      const active = document.activeElement;
      if ((document.hasFocus?.() ?? true) && (!active || active === document.body || active.closest('[data-testid="interface-language"]'))) {
        root.querySelector<HTMLButtonElement>('[data-testid="interface-language"] button')?.focus({ preventScroll: true });
      }
      languageFocus = false;
    }
    const targetProject = item.kind === 'target' ? projectFor(item.target.directory, live.snapshot) : undefined;
    live.want(targetProject ? [targetProject.id, ...spec.wantProjects(vc)] : spec.wantProjects(vc));
    if (vc.read) details.load(spec.wantDetails(vc));
    // Bounded part caches (board search): entries of other plans are dropped.
    const keep = spec.retainParts?.(vc);
    if (keep) { details.retain(keep); documents.retain(keep); }
    if (vc.read) details.trim([...spec.wantDetails(vc), ...spec.refreshDetails?.(vc) ?? []]);
    spec.afterPaint?.(root, vc, place.pageScroll, place.previousFocus);
    openspec?.afterPaint(root);
    // Last: it only fills in what the frame's own focus restoration above did not carry across.
    overlay.commit(root);
    place.finish(root);
    planLabels();
    paintedLanguage = language.snapshot().language;
    paintedLanguageSignature = languageSignature;
    languagePaint = false;
  }

  const contextChanged = () => {
    // Session/directory events can precede ready. Retain their values, but do not
    // start consumers (notably summary reconciliation) without host authority.
    if (!ctx || disposed) return;
    continuity.dropFocus();
    contextGeneration++;
    versions.ctx++;
    cleanup.contextChanged(); handoffs.cancel();
    live.restart();
    // A full snapshot or incremental event can move context. Duplicate follow-up events
    // are idempotent; directory-only enrichment does not change a session list scope.
    const moved = scopeMoved();
    previews.reconcile();
    setup.navigated();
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
    handoffs.keepThrough(changeItem);
  };
  const changeItem = () => {
    // Even ordinary → action for the same ID is a new authority/selection boundary.
    gate.retire(); resetCaches(); continuity.clear(); ui = spec.initialUi();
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
    gate.retire(); resetCaches(); continuity.clear(); read = null; readScope = ''; readSig = ''; failure = null; lastGoodAt = null;
    mentionDetail = null;
    contextGeneration++; versions.ctx++; live.restart(); requestedScope = scopeKey(currentScope()); retry(); schedule();
  };
  host.onConnection((next) => {
    if (!ctx || disposed || item.kind === 'ordinary' || next.account === ctx.connection?.account) return;
    ctx = { ...ctx, connection: next };
    identity = ''; ui = spec.initialUi(); health = null; cleanup.reset(); revalidateAction(); spec.onContext?.(context());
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
      gate.retire(); resetCaches(); continuity.clear(); ui = spec.initialUi(); identity = ''; read = null; readScope = ''; readSig = ''; health = null;
      failure = null; lastGoodAt = null; mentionDetail = null;
      cleanup.reset(); cleanup.askFocus(null); handoffs.cancel();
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
      if (ctx) setup.visible();
      retry();
      if (details.resume()) bump(); else schedule();
    } else {
      retireSetupSteps();
      setup.hidden();
      language.hidden();
      cancellation?.retire();
      if (activity.retire()) { versions.ui++; schedule(); }
      html.dataset.apHidden = '';
      digests?.hidden();
      returnScopeFresh = false;
      retireReturnSummary();
      runs?.hidden();
      inbox?.retire('hidden');
      spec.retire?.('hidden');
      details.hide();
      if (timer) { clearTimeout(timer); timer = null; }
      planLabels();
    }
  });
  // Focus return re-reads only the shared review checkpoint of an open digest (coalesced).
  window.addEventListener('focus', () => { continuity.returnFocus(); language.refresh(); digests?.focus(); });
  window.addEventListener('pagehide', () => {
    hold.dispose();
    disposed = true;
    details.dispose(); documents.dispose(); cleanup.dispose(); activity.dispose(); setup.dispose();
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
    planLabels();
    live.dispose();
    memory.clear();
    continuity.dispose();
    previews.dispose();
    overlay.dispose();
  });
}
