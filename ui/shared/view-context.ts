// What a surface gives the frame controller (ViewSpec) and what each paint gets back (ViewContext), with the parts both name.
import type { HostClient, HostReadyContext, SessionSnapshot } from '@openchamber/sdk';
import type { SetupAction } from './adapter.ts';
import type { SelectionRequest, CleanupPlan, CleanupScan, CleanupState, CleanupTarget } from './cleanup.ts';
import type { CopyResult } from './clipboard.ts';
import type { Env } from './components.ts';
import type { LiveSnapshot } from './live.ts';
import type { Replies, ReplyDeps } from './needs-you-reply.ts';
import type { ProgressContextState } from './session-context.ts';
import type { DocumentBody, HealthView, HistoryEntry, PlanActivityView, PlanDetail, PlanView, ReadingState, SetupTargets, SetupView, StoreRead } from './model.ts';
import type { DigestPanel } from './change-digest.ts';
import type { ReturnSummaryPanel } from './return-summary-contract.ts';
import type { RunsClaim, RunsPanel } from './runs.ts';
import type { DetailResult, InboxDemand, ListScope, ReadFailure, FreshnessResult, ServiceHost, SetupResult } from './source.ts';
import type { InboxPanel } from './inbox.ts';
import type { DeviceViewState } from './device-view-state.ts';
import type { PlanUserCancel } from './plan-user-cancel.ts';
import type { CountFacts } from './incomplete-counts.ts';
import type { Census } from './census.ts';
import type { OverlayOwner } from './overlay.ts';
import type { LanguageSnapshot } from './language.ts';
import type { InterfaceLanguage, LanguagePreference } from './i18n.ts';
import type { BeadsReading } from './beads-shell.ts';
import type { PlanningTools } from './planning-tools.ts';
import type { OpenSpecReading } from './openspec-shell.ts';
import type { ProjectKnowledge } from './project-knowledge.ts';
import type { WorkflowRunsPanel } from './workflow-runs.ts';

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
  /** That plan was opened from a report card in the chat, not from a mention. */
  fromCard?: boolean;
  /**
   * Panel only, while an item pins the scope: return to the chat on screen, by asking the host when its own
   * session is the pinned one. A pending hand-off requested just before it survives the transition. After a
   * local reset, replays of the same item are ignored until the host delivers a different or cleared one.
   */
  progressReset?: () => void;
  /** The host kept the pin when asked to end it: only closing and reopening the panel follows the visible chat again. */
  progressHeld?: boolean;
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
  /** Runs Setup work outside `runSetup`; this frame's status reads wait until it has settled. */
  holdSetup: <T>(run: () => Promise<T>) => Promise<T>;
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
   * (docs/ui/shared.md, Repainting). Captured from the current focus: `to` once it is painted (a
   * confirmation's Cancel or opener), otherwise, once that control is gone and focus was lost, the
   * owning section heading with a short notice. Focus moved elsewhere, another frame owning focus or
   * a context change cancels it; it never applies twice.
   */
  handoff: (h: Handoff) => void;
  summary: (plan: PlanView) => SummaryView | null;
  /** Copies exactly this text through the host, or says why not. */
  copyText: (text: string) => Promise<CopyResult>;
  /** Rail only: starts a new session with this plan's handoff, or a closed plan's steps, as an unsent draft; null when it cannot be offered. */
  continueSession?: (plan: PlanView) => { disabled: boolean; run: () => void } | null;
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
  /** The Beads reading of the rail and the board, under the same rules; null on Work Status. */
  beads: BeadsReading | null;
  /** Which of the two the menus offer, and the reader's choice about it. Null on Work Status. */
  planningTools: PlanningTools | null;
  /** OpenChamber's own plans and to-dos of the project `wantKnowledge` names; null on Work Status. Never task evidence. */
  knowledge: ProjectKnowledge | null;
  /** OpenChamber's own workflow runs of `spec.workflowSession`; null while there is none to show, whatever the reason. */
  workflows: WorkflowRunsPanel | null;
  /** That list was read but may lack runs, also when it holds none. */
  workflowsMayMiss: boolean;
}

/** See ViewContext.handoff. `notice` is the outcome; ", so focus moved to <heading>." is appended. */
export interface Handoff {
  to?: string;
  heading?: (root: HTMLElement) => HTMLElement | null;
  notice?: string | ((heading: HTMLElement, locale?: InterfaceLanguage) => string);
  /** Where focus rests while `heading` is not there yet, e.g. the loading line of the part being read again. */
  waiting?: (root: HTMLElement) => HTMLElement | null;
  /** Outcome-owned actions cancel the handoff when the attempt fails or its reading is retired. */
  current?: () => boolean;
  /** When the action already uses the frame's stable announcer, the handoff note is visual only. */
  quiet?: boolean;
}

/** One poll's bounded freshness read in place of the list read; `identity` asks for the list read instead. */
export type Freshness = (service: ServiceHost) => Promise<FreshnessResult>;

export type SummaryMode = 'progress' | 'handoff' | 'steps';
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
  /** Session stream budget; live.ts gives the remaining unreserved host slots to worktree discovery. */
  maxSessionSubscriptions: number;
  initialUi: () => U;
  /** Server-side list scope for the current context; null reads health only. */
  scope: (ctx: { session: SessionSnapshot | null; directory: string | null }, ui: U) => ListScope | null;
  wantProjects: (vc: ViewContext<U>) => string[];
  /** The one project whose OpenChamber plans this view shows right now, asked after each paint. */
  wantKnowledge?: (vc: ViewContext<U>) => string | null;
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
  /** A refresh failed. Unlike a paint, this never waits for an open popup or a text selection. */
  readFailed?: (vc: ViewContext<U>) => void;
  /** The account, store or binding changed: what was read under the previous one ends now, before the next read or paint. */
  hostReadsReset?: (vc: ViewContext<U>) => void;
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
  /** Rail only: how to select the plan a chat card names, when this session's list shows it; null otherwise. */
  cardPlan?: (vc: ViewContext<U>, plan: string) => (() => void) | null;
  /** Rail only: the selected plan is no longer in the list, so another one is shown without the reader choosing it. */
  choiceLeft?: (vc: ViewContext<U>) => boolean;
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
  /** Rail and board only: the answers typed in Needs you. A factory, so that Work Status does not carry them. */
  reply?: (deps: ReplyDeps) => Replies;
  /** The one session on screen whose native workflow runs are followed; null follows none. */
  workflowSession?: (vc: ViewContext<U>) => string | null;
}
