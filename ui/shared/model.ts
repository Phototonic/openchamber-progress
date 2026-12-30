// View model shared by all three surfaces. The wire format lives only in adapter.ts.
import { countItems } from '../../shared/progress.ts';
import type { PlanActivityRow } from '../../shared/progress.ts';
import type { ChildPlanRollup, PlanRelationsRead } from '../../shared/plan-relations.ts';
import { isNeedsYou, type MainSessionKind } from '../../shared/needs-you.ts';
import type { ChangeDigest, DigestEvents, DigestFacet, DigestFacts, DigestReason, DigestReference, DigestScope, DigestTask } from '../../shared/change-digest.ts';
import { directoryKey } from './path.ts';
import type { InterfaceLanguage } from './i18n.ts';
import type { TurnObservationView } from './turn-observation.ts';
import type { HostReadyContext } from '@openchamber/sdk';

/** Optional presentation hints only; never source, visibility or permission evidence. */
export type DeviceView = NonNullable<HostReadyContext['device']>;

/**
 * One validated Needs you inbox row (shared/needs-you.ts, read revision 1), mapped for the view.
 * `rowKey` is the (source, plan, task) identity; a row occurs once across continuation windows.
 * `blocker`: only validated current details; `absent`/`invalid` never carry text.
 * `wait`: reported-blocked interval anchored like ElapsedAnchor; null when the window carried none.
 */
export interface InboxRowView {
  rowKey: string; planKey: string; source: string; plan: string; planTitle: string; revision: number; structuralRevision: number; cleanupRev: number;
  coordinatorSessionId: string; task: { id: string; title: string }; ancestors: { id: string; title: string }[]; omittedAncestors: number;
  mainSessionKind?: MainSessionKind;
  /** Category-only compatibility wire group; use inboxGroup for presentation membership. */
  group: 'needs-you' | 'also-blocked';
  blocker: { state: 'reported'; category: BlockerCategory | 'unclassified' | null; reason: string | null; nextAction: string | null; reporterSessionId: string; reportedRevision: number } | { state: 'absent' | 'invalid' };
  wait: ElapsedAnchor | null;
}
/** One validated inbox window. Counts are cumulative through this window; exact only when complete. */
export interface InboxWindowView {
  storeId: string; sourceId: string; captureEnabled: boolean; readAt: string; timing: boolean;
  rows: InboxRowView[]; counts: { needsYou: number; alsoBlocked: number }; nextCursor: string | null;
  coverage: { complete: boolean; exhausted: boolean; gapped: boolean; skippedRecords: number };
}

export type ItemStatus = 'pending' | 'working' | 'blocked' | 'done' | 'skipped';
export type Lifecycle = 'active' | 'completed' | 'cancelled' | 'failed';
export type DocumentState = 'unbound' | 'captured' | 'denied' | 'missing' | 'moved' | 'oversized' | 'non-text' | 'unavailable' | 'changed-during-read';

export interface Counts { done: number; total: number; remaining: number; skipped: number }

export interface ItemView {
  discoveredFrom?: string;
  id: string;
  title: string;
  kind: 'group' | 'task';
  status: ItemStatus;
  parentId?: string;
  dependencies?: string[];
  assigneeSessionId?: string;
  reporterSessionId?: string;
  /**
   * Reported details of a blocked task (adapter-verified, current at this revision). Absent: none
   * are known (never reported, cleared, stale or from an older service), never "no blocker".
   */
  reportedBlocker?: BlockerView;
  /**
   * Server-authored provenance of the current assignment: bound from one verified delegation call
   * (adapter-checked, current at this revision). Absent: provenance unavailable (explicit link,
   * older writer, stale or malformed), never "unassigned". Not a report, permission or completion.
   */
  delegation?: AssignmentBindingView;
}

export interface AssignmentBindingView { childSessionId: string; coordinatorSessionId: string; boundAt: string; boundRevision: number; validAtRevision: number }

export type BlockerCategory = 'decision' | 'dependency' | 'review' | 'external' | 'other';
/**
 * `reported`: shape, bounds, provenance and revision marker checked. A missing part is null
 * (unknown); a category this version does not know is `unclassified`, never mapped to a known one.
 * `invalid`: present but unusable; shown as fixed copy, never its content.
 */
export type BlockerView =
  | {
    state: 'reported'; category: BlockerCategory | 'unclassified' | null; reason: string | null; nextAction: string | null;
    reporterSessionId: string; attributedSessionId: string; mode: 'direct' | 'parent-relay'; reportedRevision: number; reportedAt: string;
  }
  | { state: 'invalid' };

export interface ContributionView {
  revision: number;
  reporterSessionId: string;
  reporterAgent?: string;
  attributedSessionId: string;
  mode: 'direct' | 'parent-relay';
  itemIds: string[];
  reportedAt?: string;
}

export interface DocumentRefView {
  state: DocumentState;
  path?: string;
  captureId?: number;
  hash?: string;
  capturedAt?: string;
  checkedAt?: string;
  checklistSynchronized: boolean;
  currentFile: string;
}

export interface SourceView { id: string; verified: boolean; configRoot?: string; dataRoot?: string }

/** List-level plan (PlanSummary). Detail arrives separately and on demand. */
export interface PlanView {
  /** `${sourceId}/${id}`: plan IDs are unique only within a source. */
  key: string;
  id: string;
  sourceId: string;
  title: string;
  ownerSessionId: string;
  mainSessionKind?: MainSessionKind;
  revision: number;
  structuralRevision: number;
  lifecycle: Lifecycle;
  reportedAt: string;
  /** Last reported directory/project: recorded metadata, not live SDK labels. */
  directory: string;
  projectId?: string;
  /** Server counts (groups and skipped excluded from total). */
  counts: Counts | null;
  /** IDs of working items; titles need the detail read. */
  working: string[];
  document: DocumentRefView;
  /** Independent of agent progress revisions; absent on older services. */
  cleanup?: { state: 'visible' | 'archived'; revision: number };
  /** Separate, optional observations of directly linked plans; never part of these counts. */
  childPlans?: ChildPlanRollup;
  /**
   * Waiting-delegation token of this list row (shared/delegation-view.ts), independent of the
   * progress revision. Absent: not requested or not supplied; null: supplied but unreadable.
   * A detail overlay is painted only while its own token equals this one.
   */
  delegationToken?: string | null;
  /**
   * Validated turn observation of this list row (ui/shared/turn-observation.ts), independent of the
   * progress revision. List rows only; absence on a current read clears the selected-plan note.
   */
  turnObservation?: TurnObservationView;
}

/** Display reason of a refused delegation; anything this version does not know is `other`. */
export type IntentRefusal = 'changed' | 'structure' | 'closed' | 'assignment' | 'unverified' | 'other';
/**
 * Validated delegation overlay of one detail read (display only, never authority or activity).
 * `waiting`: a current eligible pending/reserved declaration for `taskIds`; `refused`: its binding
 * was refused; `clear`: none, bound, cancelled or invalidated; `unknown`: unavailable, legacy,
 * unverifiable or unreadable evidence, which shows nothing rather than a guess.
 */
export type IntentNote =
  | { token: string; state: 'waiting'; taskIds: string[] }
  | { token: string; state: 'refused'; taskIds: string[]; reason: IntentRefusal };
export type IntentView =
  | IntentNote
  | { token: string; state: 'plural'; complete: boolean; notes: Array<IntentNote & { label: string | null }> }
  | { token: string; state: 'clear' }
  | { token: string | null; state: 'unknown' };

export interface PlanDetail {
  relations?: PlanRelationsRead | null;
  key: string;
  revision: number;
  items: ItemView[];
  contributions: ContributionView[];
  links: { sessionId: string; itemIds: string[] }[];
  /**
   * Reported-working intervals by task ID, for this revision (docs/contracts.md). Absent: the
   * service gave no timing (older service or unreadable), so no elapsed claim at all. A working
   * task without an entry has an unknown start, never zero.
   */
  timing?: Record<string, ElapsedAnchor>;
  /**
   * Reported-blocked intervals by task ID, separate from working time. Absent: the service gave
   * none (older service or unreadable), so waiting time is unavailable. A blocked task without an
   * own entry has an unknown start, never zero.
   */
  blockedTiming?: Record<string, ElapsedAnchor>;
  /** Delegation overlay of the first page, when requested and supplied (see IntentView). */
  intent?: IntentView;
  /**
   * Fixed reported wall times of this complete detail (docs/contracts.md, Reported durations).
   * Absent: not requested, not supplied or unreadable. A null plan span, or a current done task
   * without an entry, is unknown, never zero. Never advanced by any clock.
   */
  reportedDurations?: ReportedDurationsView;
}

/** Validated plan span and spans of current done task IDs only, in milliseconds. */
export interface ReportedDurationsView { planMs: number | null; doneMs: ReadonlyMap<string, number> }

/**
 * One task's reported-working interval, anchored to the service clock: `readAt - since` at the
 * reply, then advanced by the local monotonic clock from `receivedAt` (never browser wall time).
 * `lower-bound`: the start is earlier than `since` and unknown.
 */
export interface ElapsedAnchor { kind: 'exact' | 'lower-bound'; since: string; elapsedAtRead: number; receivedAt: number }

/** Milliseconds since the task was reported in progress, at monotonic time `mono`. */
export const elapsedAt = (a: ElapsedAnchor, mono: number) => a.elapsedAtRead + Math.max(0, mono - a.receivedAt);

export interface DocumentBody { key: string; captureId?: number; text: string | null; historical: boolean; ref: DocumentRefView }
export interface HistoryEntry { counts?: Counts; revision: number; structuralRevision: number; lifecycle: Lifecycle; reportedAt: string; actor?: 'user' }

export type PlanActivityAction = 'open' | 'close' | 'older' | 'newer' | 'retry';
export type PlanActivityState = { state: 'closed' } | {
  pin: number; through: number;
} & (
  { state: 'loading' }
  | { state: 'ready'; rows: PlanActivityRow[]; nextThrough: number | null }
  | { state: 'failure' }
);
export interface PlanActivityView {
  value: PlanActivityState;
  act: (action: PlanActivityAction) => void;
}

export interface StoreRead {
  storeId: string;
  sources: SourceView[];
  binding: { sourceId: string | null; verified: boolean };
  captureEnabled: boolean;
  coverage: string;
  diagnostics: string[];
  plans: PlanView[];
  /** More pages exist than this frame loaded. */
  truncated: boolean;
  /**
   * A second page was available when the list was read (also when the read stopped at its page bound).
   * Offsets between pages are not a snapshot, so a count taken from such a list cannot show that no plan
   * crossed a page boundary. Absent: one page, or not recorded.
   */
  multiPage?: boolean;
}

export interface HealthView { planInsights?: 1; planToday?: 1; taskHistory?: 1; historyCounts?: 1; ready: boolean; sqlite: boolean; node?: string; diagnostics: string[]; planCleanup?: 1; planCleanupActive?: 1; planUserCancel?: 1; planChangeDigests?: 1; planTaskSearch?: 1; documentCaptureComparison?: 1; subagentRuns?: 1; planGraph?: 1; planRelations?: 1; childPlanProgress?: 1; needsYouInbox?: 1; delegationIntent?: 1; labelledDelegations?: 1; reportedDurations?: 1; storageCare?: 1; planTimeline?: 1 }
/** Canonical revision-1 graph DTO, with no presentation or detail semantics. */
export type { PlanGraphRead, PlanGraphRequest, PlanGraphItem } from '../../shared/progress.ts';

/**
 * Plan/task search revision 1 (docs/contracts.md). A search plan is a current summary without the
 * working IDs or document reference: never a complete plan detail, never painted as one.
 */
export interface SearchPlanView extends Omit<PlanView, 'working' | 'document' | 'cleanup' | 'counts' | 'turnObservation'> {
  counts: Counts;
  cleanup: { state: 'visible' | 'archived'; revision: number };
  sourceVerified: boolean;
}
export interface SearchHitView {
  plan: SearchPlanView;
  planMatched: boolean;
  task: { id: string; title: string; status: ItemStatus } | null;
  /** Context only: root first, nearest last; `omittedAncestors` intermediate ones are not sent. */
  ancestors: { id: string; title: string }[];
  omittedAncestors: number;
  continued: boolean;
  /** Per-plan count delta on the first emitted hit of a fully classified plan; null afterwards. */
  classified: { matchedPlans: 1; matchingTasks: number } | null;
}
export type SearchGap = 'invalid-snapshot' | 'oversized-snapshot' | 'invalid-membership' | 'oversized-membership';
export interface SearchWindowView {
  storeId: string;
  binding: { sourceId: string | null; verified: boolean };
  fingerprint: string;
  hits: SearchHitView[];
  nextCursor: string | null;
  exhausted: boolean;
  /** `gapped` is cumulative through continuation; `skippedRecords`/`reasons` describe this window only. */
  coverage: { gapped: boolean; skippedRecords: number; reasons: SearchGap[] };
}
/** What one search request asks; `cursor` continues the traversal that returned it, verbatim. */
export interface SearchRequest { q: string; source: string | null; session: string | null; lifecycle: Lifecycle | null; status: ItemStatus | null; archived: 'exclude' | 'only'; limit: number; cursor: string | null }
export interface SearchKeyView { source: string; plan: string }
export interface SearchStateRow { source: string; plan: string; exists: boolean; revision: number | null; cleanup: { state: 'visible' | 'archived' | 'deleted'; revision: number }; turnObservation?: TurnObservationView }
export interface SearchStateView { captureEnabled: boolean; storeId: string; binding: { sourceId: string | null; verified: boolean }; data: SearchStateRow[]; planRelations?: PlanRelationsRead | null }

/** Frozen change-digest DTO (docs/contracts.md); lifecycles use this view's labels (finished → completed). */
export type { DigestEvents, DigestFacet, DigestFacts, DigestReason, DigestReference, DigestScope, DigestTask };
export type DigestView = Omit<ChangeDigest, 'interval'> & {
  interval: Omit<ChangeDigest['interval'], 'targetLifecycle' | 'currentLifecycle'> & { targetLifecycle: Lifecycle | null; currentLifecycle: Lifecycle };
};
/** One pinned request: every field is matched against the reply. `after` null is an initial view. */
export interface DigestRequest { storeId: string; source: string; plan: string; to: number; cleanupRev: number; after: number | null }

export interface SetupTargets { configRoot: string; dataRoot: string; storeRoot: string }
/**
 * Prefill hint for one folder (unconfigured Linux service only). `resolved`: the service observed an
 * owned directory there; `candidate`: a usual default, not found or not confirmed. Neither verifies
 * the OpenCode setup. `null`: unknown.
 */
export interface SetupSuggestion { value: string; state: 'resolved' | 'candidate' }
export type SetupSuggestions = Record<keyof SetupTargets, SetupSuggestion | null>;
/**
 * Bundled companion compared with the selected installed one (configured, verified, installed only).
 * `current`: same files, not just the same version label. `available`: different files, bundled
 * version the same or higher. `newer-installed`: the installed version is higher. `rootVersion` is
 * the folder's loader/remove utility from when the companion was installed; updates keep it. Absent: no claim.
 */
export interface CompanionUpdateView { state: 'current' | 'available' | 'newer-installed'; candidateVersion: string; rootVersion: string | null }
export interface SetupView {
  lastAction?: import('../../shared/progress.ts').SetupRead['lastAction'];
  delivery?: {
    kind: 'managed'; revision: 1;
    managedMigrationSteps?: 1;
    migrationProgress?: import('../../shared/managed-steps.ts').ManagedStepProgress;
    /** Fresh setup steps (wire version 2), negotiated independently of migration steps. */
    managedFreshSteps?: 1;
    freshProgress?: import('../../shared/managed-steps.ts').ManagedFreshStepProgress;
    defaultStoreRoot?: string;
    planKind?: 'fresh';
    configuration: 'unconfigured' | 'configured' | 'invalid';
    migration: 'none' | 'available' | 'conflict' | 'unavailable' | 'pending' | 'complete';
    observation: 'unknown' | 'not-observed' | 'matching' | 'different';
    mode: 'unknown'; expectedVersion: string | null;
    review?: { expected: string; targets: SetupTargets; storeId: string | null; sourceId: string | null };
  };
  reportingIdentity?: { storeId: string; sourceId: string; verified: boolean };
  configured: boolean;
  verified: boolean;
  installed: boolean;
  captureEnabled: boolean | null;
  targets: SetupTargets | null;
  version: string | null;
  activation: string;
  historyRetained: boolean;
  diagnostics: string[];
  recovery: { stagedPackages: number; stagedActivations: number; stagedReleases: number } | null;
  action?: string;
  /** Unconfigured replies only; absent when the service has none (unsupported host, older service). */
  suggestions?: SetupSuggestions;
  /** Absent when the service makes no comparison (older service, not installed, unverified, errors). */
  update?: CompanionUpdateView;
}

export interface PlanSummary extends Counts { working: number; blocked: number; percent: number | null }

/**
 * One count rule for every surface: server counts for the plan; the shared countItems
 * (same rule) for detail subtrees. working/blocked come from detail when loaded.
 */
export function summarize(plan: Pick<PlanView, 'counts' | 'working'> | null, detail?: Pick<PlanDetail, 'items'> | null): PlanSummary {
  const c = plan?.counts ?? (detail ? countItems(detail.items) : { done: 0, total: 0, remaining: 0, skipped: 0 });
  const tasks = detail ? detail.items.filter((i) => i.kind === 'task') : [];
  return {
    ...c,
    working: detail ? tasks.filter((i) => i.status === 'working').length : plan?.working.length ?? 0,
    blocked: tasks.filter((i) => i.status === 'blocked').length,
    percent: c.total ? Math.round((c.done / c.total) * 100) : null,
  };
}

/**
 * Whether a plan's reported in-progress work may move (bar sheen, status-text and dot pulse).
 * Motion means "recorded as in progress" only: an active plan with working tasks, in a view whose
 * last read succeeded with capture on. Stale, failed and capture-off views stay static. It never
 * reads report age or live session state.
 */
export const showsLiveness = (lifecycle: Lifecycle, s: Pick<PlanSummary, 'working'>, view: { fresh: boolean; captureEnabled: boolean }) =>
  lifecycle === 'active' && s.working > 0 && view.fresh && view.captureEnabled;

const SUMMARY_TEXT = {
  en: { empty: 'No tasks yet', uncounted: 'No tasks left to count', done: (done: string, total: string) => `${done} of ${total} done`, remaining: (n: string) => `${n} remaining`, skipped: (n: string) => `${n} skipped` },
  ru: { empty: 'Задач пока нет', uncounted: 'Нет задач для подсчёта', done: (done: string, total: string) => `Выполнено: ${done} из ${total}`, remaining: (n: string) => `Осталось: ${n}`, skipped: (n: string) => `Пропущено: ${n}` },
  'zh-CN': { empty: '还没有任务', uncounted: '没有剩余可计数任务', done: (done: string, total: string) => `已完成 ${done} / ${total}`, remaining: (n: string) => `剩余 ${n}`, skipped: (n: string) => `已跳过 ${n}` },
} satisfies Record<InterfaceLanguage, { empty: string; uncounted: string; done: (done: string, total: string) => string; remaining: (n: string) => string; skipped: (n: string) => string }>;

export function summaryText(s: Counts, locale: InterfaceLanguage = 'en') {
  const text = SUMMARY_TEXT[locale];
  const number = (n: number) => locale === 'en' ? String(n) : new Intl.NumberFormat(locale).format(n);
  if (s.total === 0) return s.skipped ? `${text.uncounted} · ${text.skipped(number(s.skipped))}` : text.empty;
  const parts = [text.done(number(s.done), number(s.total)), text.remaining(number(s.remaining))];
  if (s.skipped) parts.push(text.skipped(number(s.skipped)));
  return parts.join(' · ');
}

export interface ItemNode { item: ItemView; children: ItemNode[] }

/** Hierarchy; an item whose parent is unknown stays at the top level. Cycles are cut. */
export function itemTree(items: ItemView[]): ItemNode[] {
  const byId = new Map(items.map((i) => [i.id, i]));
  const build = (item: ItemView, seen: Set<string>): ItemNode => {
    const next = new Set(seen).add(item.id);
    return { item, children: items.filter((c) => c.parentId === item.id && !next.has(c.id)).map((c) => build(c, next)) };
  };
  return items.filter((i) => !i.parentId || !byId.has(i.parentId) || i.parentId === i.id).map((i) => build(i, new Set()));
}

export const currentWork = (detail: PlanDetail) => detail.items.filter((i) => i.kind === 'task' && i.status === 'working');
export const blockedWork = (detail: PlanDetail) => detail.items.filter((i) => i.kind === 'task' && i.status === 'blocked');
/** Shared List/Map membership; never hides a blocked task or its literal details. */
export function itemNeedsYou(plan: Pick<PlanView, 'ownerSessionId' | 'mainSessionKind'>, item: ItemView): boolean {
  const b = item.reportedBlocker;
  return item.kind === 'task' && item.status === 'blocked' && b?.state === 'reported'
    && isNeedsYou(b.category, b.reporterSessionId, plan.ownerSessionId, plan.mainSessionKind);
}

/** Task view filter: every row, or only unfinished tasks (pending, working, blocked). */
export type StatusFilter = 'all' | 'unfinished';
export type JumpKind = 'working' | 'blocked';
/**
 * Task participant filter, always chosen deliberately (never from the host session, plan owner or
 * board filters). `none`: tasks with no recorded participant fact at all, not "unassigned".
 */
export type ParticipantFilter = { kind: 'all' } | { kind: 'none' } | { kind: 'session'; sessionId: string };
export const ALL_PARTICIPANTS: ParticipantFilter = { kind: 'all' };
/** Frame-local reading state of one plan detail (app.ts owns its lifetime). */
export type ProgressState = ItemStatus | 'ready' | 'waiting';
export type ProgressOrder = 'attention' | 'plan';
export interface TaskReportWindow {
  oldest: number; complete: boolean; missingAttribution: boolean; nextCursor: string | null;
  rows: { revision: number; reportedAt: string; status: ItemStatus; before: ItemStatus | null; added: boolean; reason?: string;
    report: { mode: 'direct' | 'parent-relay'; reporterSessionId: string; attributedSessionId: string } | null }[];
}
export interface HistoryMapVisit {
  item: string; revision: number; origin: string; through: number; cleanup: number;
  phase: 'checking' | 'opening' | 'shown' | 'removed' | 'unavailable' | 'changed' | 'returning';
  restoreFocus?: boolean;
}
export interface ReadingState {
  historyMap?: HistoryMapVisit | null;
  taskHistory?: { cursor?: string; scope: string; item: string; result: TaskReportWindow | 'loading' | 'unavailable' } | null;
  preview?: { revision: number; token: string; selected: string[] } | null;
  /** The timeline read so far (timeline-reading.ts). */
  timeline?: import('./timeline-model.ts').TimelineVisit;
  /** History's updates shown, and whether everything recorded is open below them (history-updates.ts). */
  updatesShown?: number;
  historyOpen?: boolean;
  revisionDetail?: { scope: string; revision: number; result: DigestView | 'loading' | 'unavailable' };
  status: StatusFilter; participant: ParticipantFilter; cursor: Record<JumpKind, string | null>;
  /** List-only fields; never broaden the Map's existing status predicate. */
  state?: ProgressState | null;
  order?: ProgressOrder;
  /** The reader's own choice; without one a small plan shows its done and skipped tasks and a long one folds them. */
  doneOpen?: boolean;
  skippedOpen?: boolean;
}

const UNFINISHED: ReadonlySet<ItemStatus> = new Set(['pending', 'working', 'blocked']);
/** Membership predicate for a status filter; null when nothing is filtered. Never consults dependencies, age or lifecycle. */
export const statusMatch = (filter: StatusFilter) => (filter === 'all' ? null : (i: ItemView) => UNFINISHED.has(i.status));

/**
 * `match`: a task the filter keeps (every row while nothing is filtered); `context`: a group or a
 * nonmatching task kept only because a descendant task matches; `hidden`: hidden by the filter.
 */
export type RowState = 'match' | 'context' | 'hidden';
/** Descendant task rows of one branch (the branch's own row excluded). */
export interface BranchSummary extends Counts {
  working: number;
  blocked: number;
  /** Task rows, skipped included: a row count, not the progress denominator. */
  rows: number;
  matching: number;
  context: number;
  hidden: number;
  hiddenWorking: number;
  hiddenBlocked: number;
}
export interface TaskProjection {
  tree: ItemNode[];
  filtered: boolean;
  rows: Map<string, RowState>;
  /** Per item with children. */
  branches: Map<string, BranchSummary>;
  /** Every task row of the plan, under the same rules. */
  totals: BranchSummary;
  /** Every row in canonical hierarchy reading order. */
  order: ItemView[];
}

type Tally = Omit<BranchSummary, keyof Counts> & { done: number; skipped: number };
const tally = (): Tally => ({ done: 0, skipped: 0, working: 0, blocked: 0, rows: 0, matching: 0, context: 0, hidden: 0, hiddenWorking: 0, hiddenBlocked: 0 });
const settle = (t: Tally): BranchSummary => ({ ...t, total: t.rows - t.skipped, remaining: t.rows - t.skipped - t.done });

/**
 * One pass over the canonical hierarchy: which rows a filter keeps (matching tasks plus every
 * existing ancestor as context), and full descendant aggregates per branch. Done/total/remaining/
 * skipped follow the shared count rule (groups never count); working/blocked are task-only and
 * ignore the filter. `match` is the intersection of every active task filter, or null.
 */
export function taskProjection(items: ItemView[], match: ((item: ItemView) => boolean) | null): TaskProjection {
  const tree = itemTree(items);
  const rows = new Map<string, RowState>();
  const branches = new Map<string, BranchSummary>();
  const order: ItemView[] = [];
  const visit = (node: ItemNode): Tally => {
    const { item } = node;
    order.push(item);
    const below = tally();
    for (const child of node.children) {
      const t = visit(child);
      for (const k of Object.keys(below) as (keyof Tally)[]) below[k] += t[k];
    }
    const state: RowState = match === null || (item.kind === 'task' && match(item)) ? 'match' : below.matching ? 'context' : 'hidden';
    rows.set(item.id, state);
    if (node.children.length) branches.set(item.id, settle(below));
    if (item.kind !== 'task') return below;
    const self = { ...below, rows: below.rows + 1 };
    self[state === 'match' ? 'matching' : state]++;
    if (item.status === 'done') self.done++;
    if (item.status === 'skipped') self.skipped++;
    if (item.status === 'working') { self.working++; if (state === 'hidden') self.hiddenWorking++; }
    if (item.status === 'blocked') { self.blocked++; if (state === 'hidden') self.hiddenBlocked++; }
    return self;
  };
  const all = tally();
  for (const root of tree) { const t = visit(root); for (const k of Object.keys(all) as (keyof Tally)[]) all[k] += t[k]; }
  return { tree, filtered: match !== null, rows, branches, totals: settle(all), order };
}

/** Reported working or blocked tasks in canonical hierarchy order (not the Now callout's cap). */
export const jumpTargets = (p: TaskProjection, kind: JumpKind) => p.order.filter((i) => i.kind === 'task' && i.status === kind);
/** The target after `last`, wrapping; a removed or absent `last` starts at the first. */
export function nextJump(targets: ItemView[], last: string | null) {
  if (!targets.length) return null;
  const at = last === null ? -1 : targets.findIndex((i) => i.id === last);
  const index = (at + 1) % targets.length;
  return { item: targets[index], index };
}

/**
 * One recorded task-specific relationship of a session. `assigned`: assigneeSessionId only.
 * `direct` / `direct-attributed`: reporter / differing attributed identity of a direct report.
 * `relayed-for` / `relayed-by`: attributed child / reporter of a parent relay. `reporter`: the
 * item's recorded reporter with no contribution proving its mode. `linked`: a session link
 * naming the task, context only, never an assignment.
 */
export type Relation = 'assigned' | 'direct' | 'direct-attributed' | 'relayed-for' | 'relayed-by' | 'reporter' | 'linked';
export const RELATION_ORDER: readonly Relation[] = ['assigned', 'direct', 'direct-attributed', 'relayed-for', 'relayed-by', 'reporter', 'linked'];

export interface ParticipantIndex {
  /** Task ID → session → its relationships with that task; tasks without any fact are absent. */
  tasks: Map<string, Map<string, Set<Relation>>>;
  /** Every recorded session of this plan, owner first, then in recorded order. */
  sessions: string[];
  /** Tasks each session relates to (one per task however many relationships). */
  taskCount: Map<string, number>;
  /** Tasks with no recorded participant fact. */
  unknownCount: number;
}

/**
 * Who each task of one plan's detail relates to, from recorded facts only: one pass over items,
 * links and contributions. Group rows never relate (no inheritance either way); IDs that name no
 * task of this detail (removed items, groups) add no relationship, though their sessions stay
 * selectable. Nothing is inferred from the owner, names or directories.
 */
export function participantIndex(plan: Pick<PlanView, 'ownerSessionId'>, detail: Pick<PlanDetail, 'items' | 'links' | 'contributions'>): ParticipantIndex {
  const sessions = new Set([plan.ownerSessionId]);
  const task = new Map(detail.items.filter((i) => i.kind === 'task').map((i) => [i.id, i]));
  const tasks = new Map<string, Map<string, Set<Relation>>>();
  const add = (itemId: string, sessionId: string, relation: Relation) => {
    sessions.add(sessionId);
    if (!task.has(itemId)) return;
    let bySession = tasks.get(itemId);
    if (!bySession) tasks.set(itemId, bySession = new Map());
    let set = bySession.get(sessionId);
    if (!set) bySession.set(sessionId, set = new Set());
    set.add(relation);
  };
  for (const i of detail.items) if (i.kind === 'task' && i.assigneeSessionId) add(i.id, i.assigneeSessionId, 'assigned');
  /** Item → reporters a contribution proves a mode for. */
  const proven = new Map<string, Set<string>>();
  for (const c of detail.contributions) {
    sessions.add(c.reporterSessionId); sessions.add(c.attributedSessionId);
    for (const id of new Set(c.itemIds)) {
      if (!proven.has(id)) proven.set(id, new Set());
      proven.get(id)!.add(c.reporterSessionId);
      if (c.mode === 'parent-relay') { add(id, c.attributedSessionId, 'relayed-for'); add(id, c.reporterSessionId, 'relayed-by'); }
      else { add(id, c.reporterSessionId, 'direct'); if (c.attributedSessionId !== c.reporterSessionId) add(id, c.attributedSessionId, 'direct-attributed'); }
    }
  }
  for (const i of detail.items) if (i.kind === 'task' && i.reporterSessionId && !proven.get(i.id)?.has(i.reporterSessionId)) add(i.id, i.reporterSessionId, 'reporter');
  for (const l of detail.links) { sessions.add(l.sessionId); for (const id of l.itemIds) add(id, l.sessionId, 'linked'); }
  const taskCount = new Map<string, number>();
  for (const bySession of tasks.values()) for (const sid of bySession.keys()) taskCount.set(sid, (taskCount.get(sid) ?? 0) + 1);
  return { tasks, sessions: [...sessions], taskCount, unknownCount: task.size - tasks.size };
}

/** Membership predicate of a participant filter; null when nothing is filtered. */
export function participantMatch(filter: ParticipantFilter, index: ParticipantIndex): ((item: ItemView) => boolean) | null {
  if (filter.kind === 'all') return null;
  if (filter.kind === 'none') return (i) => !index.tasks.has(i.id);
  const id = filter.sessionId;
  return (i) => index.tasks.get(i.id)?.has(id) ?? false;
}

/** Intersection of the active task filters, or null when neither filters (taskProjection's `match`). */
export function taskMatch(state: Pick<ReadingState, 'status' | 'participant'>, index: ParticipantIndex) {
  const a = statusMatch(state.status);
  const b = participantMatch(state.participant, index);
  return a && b ? (i: ItemView) => a(i) && b(i) : a ?? b;
}

/** Relationships of one task with the filter's session, in display order (empty for other filters). */
export function relationsOf(index: ParticipantIndex, itemId: string, filter: ParticipantFilter): Relation[] {
  if (filter.kind !== 'session') return [];
  const set = index.tasks.get(itemId)?.get(filter.sessionId);
  return set ? RELATION_ORDER.filter((r) => set.has(r)) : [];
}

/** Sessions involved, main first. Assignment comes from links and item assignees; relays keep both sides. */
export interface Participant { sessionId: string; role: 'main' | 'child'; assigned: number; relayed: boolean; reporterAgents: string[] }

export function participants(plan: PlanView, detail: PlanDetail | null): Participant[] {
  const list: Participant[] = [{ sessionId: plan.ownerSessionId, role: 'main', assigned: 0, relayed: false, reporterAgents: [] }];
  const get = (id: string) => {
    let p = list.find((x) => x.sessionId === id);
    if (!p) { p = { sessionId: id, role: 'child', assigned: 0, relayed: false, reporterAgents: [] }; list.push(p); }
    return p;
  };
  if (!detail) return list;
  const assigned = new Map<string, Set<string>>();
  const add = (sid: string, itemId: string) => { if (!assigned.has(sid)) assigned.set(sid, new Set()); assigned.get(sid)!.add(itemId); };
  for (const l of detail.links) for (const i of l.itemIds) add(l.sessionId, i);
  for (const item of detail.items) if (item.kind === 'task' && item.assigneeSessionId) add(item.assigneeSessionId, item.id);
  for (const [sid, ids] of assigned) if (sid !== plan.ownerSessionId) get(sid).assigned = ids.size;
  for (const c of detail.contributions) {
    const p = get(c.attributedSessionId);
    if (c.mode === 'parent-relay') p.relayed = true;
    if (c.reporterAgent && !p.reporterAgents.includes(c.reporterAgent)) p.reporterAgents.push(c.reporterAgent);
  }
  return list;
}

const within = (dir: string, root: string) => {
  const a = directoryKey(dir);
  const b = directoryKey(root);
  return Boolean(a && b) && (a === b || a.startsWith(b.endsWith('/') ? b : `${b}/`));
};
export { within as directoryWithin };

/** Most relevant first: active plans by latest report, then finished ones. */
export function orderPlans<T extends Pick<PlanView, 'lifecycle' | 'reportedAt' | 'key'>>(plans: T[]) {
  return [...plans].sort((a, b) => (a.lifecycle === 'active' ? 0 : 1) - (b.lifecycle === 'active' ? 0 : 1) || b.reportedAt.localeCompare(a.reportedAt) || a.key.localeCompare(b.key));
}

export const LIFECYCLE_LABEL: Record<Lifecycle, string> = { active: 'In progress', completed: 'Finished', cancelled: 'Cancelled', failed: 'Failed' };
export const STATUS_LABEL: Record<ItemStatus, string> = { pending: 'Pending', working: 'In progress', blocked: 'Blocked', done: 'Done', skipped: 'Skipped' };

export const DOCUMENT_STATE_TEXT: Record<DocumentState, string> = {
  unbound: 'No plan document is linked to this plan.',
  captured: '',
  denied: 'The agent was not allowed to read the plan document at the last report.',
  missing: 'The plan document was missing at the last report.',
  moved: 'The plan document moved since it was linked; the agent needs to link it again.',
  oversized: 'The plan document is larger than the capture limit, so it was not captured.',
  'non-text': 'The plan document is not plain text, so it was not captured.',
  unavailable: 'The plan document could not be read on this system.',
  'changed-during-read': 'The plan document changed while it was being read; it will be captured at a later report.',
};

const MODEL_LABELS = {
  en: { status: STATUS_LABEL, lifecycle: LIFECYCLE_LABEL, document: DOCUMENT_STATE_TEXT },
  ru: {
    status: { pending: 'Ожидает', working: 'В работе', blocked: 'Заблокировано', done: 'Выполнено', skipped: 'Пропущено' },
    lifecycle: { active: 'В работе', completed: 'Завершён', cancelled: 'Отменён', failed: 'Ошибка' },
    document: {
      unbound: 'К этому плану не привязан документ.', captured: '',
      denied: 'При последнем отчёте агенту не было разрешено читать документ плана.',
      missing: 'При последнем отчёте документ плана отсутствовал.',
      moved: 'Документ плана перемещён после привязки; агенту нужно привязать его снова.',
      oversized: 'Документ плана превышает ограничение размера и не был сохранён.',
      'non-text': 'Документ плана не является обычным текстом и не был сохранён.',
      unavailable: 'Не удалось прочитать документ плана в этой системе.',
      'changed-during-read': 'Документ плана изменился во время чтения; он будет сохранён при одном из следующих отчётов.',
    },
  },
  'zh-CN': {
    status: { pending: '未开始', working: '进行中', blocked: '受阻', done: '已完成', skipped: '已跳过' },
    lifecycle: { active: '进行中', completed: '已结束', cancelled: '已取消', failed: '失败' },
    document: {
      unbound: '此计划尚未关联计划文档。', captured: '',
      denied: '上次报告时，智能体未获准读取计划文档。',
      missing: '上次报告时，计划文档不存在。',
      moved: '计划文档自关联后已移动，需要智能体重新关联。',
      oversized: '计划文档超过采集大小限制，因此未采集。',
      'non-text': '计划文档不是纯文本，因此未采集。',
      unavailable: '无法在此系统上读取计划文档。',
      'changed-during-read': '计划文档在读取期间发生变化，将在后续报告时采集。',
    },
  },
} satisfies Record<InterfaceLanguage, { status: Record<ItemStatus, string>; lifecycle: Record<Lifecycle, string>; document: Record<DocumentState, string> }>;

export const statusLabel = (status: ItemStatus, locale: InterfaceLanguage = 'en') => MODEL_LABELS[locale].status[status];
export const lifecycleLabel = (lifecycle: Lifecycle, locale: InterfaceLanguage = 'en') => MODEL_LABELS[locale].lifecycle[lifecycle];
export const documentStateText = (state: DocumentState, locale: InterfaceLanguage = 'en') => MODEL_LABELS[locale].document[state];
