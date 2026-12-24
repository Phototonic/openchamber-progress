// The only module that knows the service wire format: frozen production contract v2
// (shared/progress.ts, docs/contracts.md). It validates replies and maps them onto the
// view model. Probe v1 is no longer accepted.
import { CAPTURE_LIMITS } from '../../shared/document-comparison.ts';
import { PLAN_USER_CANCEL, PLAN_USER_CANCEL_MAX_BYTES, type UserCancelReceipt, type UserCancelRequest } from '../../shared/user-cancel.ts';
import { BLOCKER_LIMITS, LIMITS, REPORTED_DURATIONS_LIMITS, MANAGED_ACTION_CODES, MANAGED_ACTION_STAGES, identifier, type PlanActivityRequest, type PlanActivityRow, type PlanGraphRequest, type PlanGraphRead } from '../../shared/progress.ts';
import { GRAPH_LIMITS, graphInteger, graphItems } from '../../shared/plan-graph.ts';
import { PLAN_RELATIONS, readChildPlanRollup, readPlanRelations } from '../../shared/plan-relations.ts';
import {
  BUDGETED_CHANGE_LISTS, INCOMPLETE_REASONS, OPENSPEC_FLAG_REVISION, OPENSPEC_LIMITS, ROUTE_REASONS, TEXT_CAPS, hasValidRouteCoverage, identityKey, isAbsolutePathText, isArtifactId, isChangeIdentity, isEntryName, isOpenSpecName, isReasonCode, isRelativePath, isRootToken, isStage, isValidRouteInfo,
  type ArtifactCounts, type ArtifactStatus, type Artifact, type BudgetedChangeList, type ChangeIdentity, type ChangeReading, type ChangeReply, type ChangeRequest, type ChangesReply, type ChangesRequest, type ChangeSummary, type Completeness,
  type DocumentEntry, type DocumentKind, type DocumentReply, type DocumentRequest, type EvidenceReply, type EvidenceRequest, type Gap, type IncompleteReason, type LinkedPlan, type PlanRef,
  type ReasonCode, type RegisteredStore, type RootState, type RouteInfo, type RouteReason, type StageOrUnknown, type StoreList, type TaskCounts, type TaskEvidence, type TaskFile, type TaskRow, type TaskTracking, type UnattachedPlan, type UnmatchedReportedTask,
} from '../../shared/openspec.ts';
import { PLANNING_TOOLS_FLAG_REVISION, planningToolsEnabled } from '../../shared/planning-tools.ts';
import { PROJECT_PLANS_FLAG_REVISION, SUPERPOWERS_ELSEWHERE_FLAG_REVISION, projectPlansEnabled, superpowersElsewhereEnabled } from '../../shared/project-plans.ts';
import { BEADS_FLAG_REVISION, BEADS_LIMITS, beadsEnabled, isBeadsIssueId, isBeadsStoreId, type BeadsGraphRequest, type BeadsResult, type BeadsRootsRequest } from '../../shared/beads.ts';
import { parseTurnObservation } from './turn-observation.ts';
import { parseManagedFreshStepProgress, parseManagedStepProgress } from './setup-steps.ts';
import type { CaptureRequest, CaptureEntry, CaptureIndex, CaptureComparison, CaptureIdentity } from '../../shared/document-comparison.ts';
import type { DismissLossRequest, DismissLossReply, ReconcileRequest, RunRead, RunRequest, RunRow } from '../../shared/subagent-runs.ts';
import { NEEDS_YOU_LIMITS, supportsNeedsYou, type NeedsYouRequest } from '../../shared/needs-you.ts';
import { supportsToday } from '../../shared/today.ts';
import { STORAGE_CARE } from '../../shared/storage-care.ts';
import { DELEGATION_VIEW_LIMITS, LABELLED_DELEGATIONS, supportsDelegationIntent, type DelegationQueryVersion } from '../../shared/delegation-view.ts';
import type {
  InboxRowView, InboxWindowView, IntentRefusal, IntentView,
  AssignmentBindingView, BlockerCategory, BlockerView, ContributionView, DigestEvents, DigestFacet, DigestFacts, DigestReason, DigestReference, DigestRequest, DigestTask, DigestView, DocumentRefView, DocumentState, HealthView, HistoryEntry, ItemStatus, ItemView, Lifecycle, PlanView, SetupView, SourceView,
  SearchGap, SearchHitView, SearchKeyView, SearchPlanView, SearchRequest, SearchStateView, SearchWindowView,
} from './model.ts';

export const SUPPORTED_PROTOCOL = 2;
export const SUPPORTED_SCHEMA = 2;

export class ContractError extends Error {
  readonly incompatible: boolean;
  constructor(message: string, incompatible = false) { super(message); this.name = 'ContractError'; this.incompatible = incompatible; }
}

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === 'string';
const optStr = (v: unknown) => (isStr(v) && v ? v : undefined);
const isInt = (v: unknown): v is number => Number.isSafeInteger(v);
function check(ok: unknown, message: string): asserts ok { if (!ok) throw new ContractError(message); }

const STATUSES: readonly ItemStatus[] = ['pending', 'working', 'blocked', 'done', 'skipped'];
const LIFECYCLES: Record<string, Lifecycle> = { active: 'active', finished: 'completed', cancelled: 'cancelled', failed: 'failed' };
const DOC_STATES: readonly DocumentState[] = ['unbound', 'captured', 'denied', 'missing', 'moved', 'oversized', 'non-text', 'unavailable', 'changed-during-read'];

/** Routes and query names from docs/contracts.md. Cursors are opaque and passed back verbatim. */
export const ROUTES = { health: '/health', plans: '/v1/plans', plan: '/v1/plan', document: '/v1/document', history: '/v1/history', changeDigest: '/v1/change-digest', search: '/v1/search', searchState: '/v1/search-state', setup: '/v1/setup' } as const;
export const CAPTURE_ROUTES = { index: '/v1/document-captures', comparison: '/v1/document-comparison' } as const;
export const SETUP_ACTIONS = ['inspect', 'install', 'update', 'disable', 'enable', 'remove-capture', 'managed-inspect', 'managed-configure', 'managed-migrate', 'managed-enable', 'managed-disable'] as const;
export type SetupAction = (typeof SETUP_ACTIONS)[number];

export function query(params: Record<string, string | number | null | undefined>) {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(params)) if (v !== null && v !== undefined && v !== '') out[k] = String(v);
  return Object.keys(out).length ? out : undefined;
}

function versions(v: Rec) {
  if (v.protocolVersion !== SUPPORTED_PROTOCOL || v.schemaVersion !== SUPPORTED_SCHEMA) {
    throw new ContractError(`Progress service uses protocol ${String(v.protocolVersion)}, schema ${String(v.schemaVersion)}.`, true);
  }
}

export function parseHealth(body: string): HealthView & { planComposerHandoff?: 1; openspecChanges?: typeof OPENSPEC_FLAG_REVISION; beadsIssues?: typeof BEADS_FLAG_REVISION; planningTools?: typeof PLANNING_TOOLS_FLAG_REVISION; projectPlans?: typeof PROJECT_PLANS_FLAG_REVISION; superpowersElsewhere?: typeof SUPERPOWERS_ELSEWHERE_FLAG_REVISION; state?: 'starting' | 'unconfigured' | 'ready' | 'refused' } {
  const v: unknown = JSON.parse(body);
  check(isRec(v) && v.ok === true && typeof v.ready === 'boolean', 'The progress service did not report its health.');
  versions(v);
  const runtime = isRec(v.runtime) ? v.runtime : {};
  const composer = v.planComposerHandoff === 1 ? { planComposerHandoff: 1 as const } : {};
  const userCancel: Pick<HealthView, 'planUserCancel'> = v.ready && v.planUserCancel === PLAN_USER_CANCEL ? { planUserCancel: PLAN_USER_CANCEL } : {};
  const state = v.state === 'starting' || v.state === 'unconfigured' || v.state === 'ready' || v.state === 'refused' ? v.state : undefined;
  const openspec = v.ready === true && v.openspecChanges === OPENSPEC_FLAG_REVISION ? { openspecChanges: OPENSPEC_FLAG_REVISION } : {};
  const beads = v.ready === true && beadsEnabled(v) ? { beadsIssues: BEADS_FLAG_REVISION } : {};
  const tools = v.ready === true && planningToolsEnabled(v) ? { planningTools: PLANNING_TOOLS_FLAG_REVISION } : {};
  const files = v.ready === true && projectPlansEnabled(v) ? { projectPlans: PROJECT_PLANS_FLAG_REVISION, ...(superpowersElsewhereEnabled(v) ? { superpowersElsewhere: SUPERPOWERS_ELSEWHERE_FLAG_REVISION } : {}) } : {};
  return { ...openspec, ...beads, ...tools, ...files, ...(v.ready === true && v.storageCare === STORAGE_CARE ? { storageCare: STORAGE_CARE } : {}), ...(v.ready === true && v.historyCounts === 1 ? { historyCounts: 1 as const } : {}), ...(v.ready === true && v.taskHistory === 1 ? { taskHistory: 1 as const } : {}), ...(v.ready === true && v.planInsights === 1 ? { planInsights: 1 as const } : {}), ...(v.ready === true && supportsToday(v.planToday) ? { planToday: 1 as const } : {}), ...composer, ...(state ? {state} : {}), ready: v.ready, sqlite: v.sqlite === true, node: optStr(runtime.node), diagnostics: Array.isArray(v.diagnostics) ? v.diagnostics.filter(isStr) : [], ...(v.planGraph === 1 ? { planGraph: 1 as const } : {}), ...(v.ready && v.planRelations === PLAN_RELATIONS ? { planRelations: PLAN_RELATIONS } : {}), ...(v.ready && v.childPlanProgress === 1 ? { childPlanProgress: 1 as const } : {}), ...(v.planCleanup === 1 ? { planCleanup: 1 as const } : {}), ...(v.planCleanupActive === 1 ? { planCleanupActive: 1 as const } : {}), ...userCancel, ...(v.planChangeDigests === 1 ? { planChangeDigests: 1 as const } : {}), ...(v.planTaskSearch === 1 ? { planTaskSearch: 1 as const } : {}), ...(v.documentCaptureComparison === 1 ? { documentCaptureComparison: 1 as const } : {}), ...(v.subagentRuns === 1 ? { subagentRuns: 1 as const } : {}), ...(supportsNeedsYou(v.needsYouInbox) ? { needsYouInbox: 1 as const } : {}), ...(supportsDelegationIntent(v.delegationIntent) ? { delegationIntent: 1 as const } : {}), ...(v.ready === true && v.labelledDelegations === LABELLED_DELEGATIONS ? { labelledDelegations: LABELLED_DELEGATIONS } : {}), ...(v.ready === true && v.reportedDurations === 1 ? { reportedDurations: 1 as const } : {}), ...(v.ready === true && v.planTimeline === 1 ? { planTimeline: 1 as const } : {}) };
}

/**
 * Reported durations revision 1: `reportedDurations=1` rides only on the first detail page, and
 * only when ready health advertises it; older services never see it.
 */
export const durationsQuery = (asked: boolean): Record<string, string> => (asked ? { reportedDurations: '1' } : {});
const durationMs = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) > 0;

/**
 * Optional fixed spans of a first detail page. Doubt reads as no claim: an absent, malformed or
 * oversized projection gives null (every figure unknown); an unreadable plan span is null and an
 * unreadable task entry is dropped, each without spoiling an independently valid figure. Own keys
 * only. The caller joins entries to the complete detail's current done tasks.
 */
export function parseReportedDurations(v: unknown): { planMs: number | null; doneMs: Map<string, number> } | null {
  if (!isRec(v) || !isRec(v.doneMs)) return null;
  const entries = Object.entries(v.doneMs);
  if (entries.length > REPORTED_DURATIONS_LIMITS.taskEntries) return null;
  const doneMs = new Map<string, number>();
  for (const [id, ms] of entries) if (id && durationMs(ms)) doneMs.set(id, ms);
  return { planMs: durationMs(v.planMs) ? v.planMs : null, doneMs };
}

/**
 * Waiting-delegation overlay (shared/delegation-view.ts). `delegationIntent=1` is sent on list
 * pages and the first detail page only when health advertises it; older services never see it.
 */
export const delegationQuery = (asked: DelegationQueryVersion): Record<string, string> => (asked ? { delegationIntent: asked === 2 ? '2' : '1' } : {});
export const delegationVersion = (asked: boolean, health?: Pick<HealthView, 'delegationIntent' | 'labelledDelegations'> | null): DelegationQueryVersion =>
  asked && (health?.labelledDelegations === LABELLED_DELEGATIONS ? 2 : health?.delegationIntent === 1);
const tokenText = (v: unknown): v is string => isStr(v) && v.length > 0 && !v.includes('\0') && new TextEncoder().encode(v).length <= DELEGATION_VIEW_LIMITS.tokenBytes;
const intentId = (v: unknown): v is string => isStr(v) && v.length > 0 && v.length <= DELEGATION_VIEW_LIMITS.identifierCodeUnits && !v.includes('\0');
const REFUSALS: Record<string, IntentRefusal> = {
  'relevant-change': 'changed', conflict: 'changed', 'structural-change': 'structure', closed: 'closed',
  assignment: 'assignment', 'source-unverified': 'unverified', unverified: 'unverified', 'incomplete-proof': 'unverified', 'missing-proof': 'unverified', budget: 'unverified',
};
const UNAVAILABLE = new Set(['budget', 'legacy', 'unverified', 'invalid', 'capture-unavailable', 'labelled']);
function intentDeclaration(v: unknown, revision: number, dispatched: boolean | null, cancelled = false) {
  check(isRec(v) && intentId(v.oid) && intentId(v.coordinatorSessionId) && isInt(v.declaredRevision) && v.declaredRevision >= 1 && v.declaredRevision <= revision, 'unreadable declaration');
  const ids = v.taskIds;
  // Cancellation is itself an empty assignment declaration, not a waiting task set.
  check(Array.isArray(ids) && (cancelled || ids.length >= 1) && ids.length <= DELEGATION_VIEW_LIMITS.tasks && ids.every(intentId) && new Set(ids).size === ids.length, 'unreadable declared tasks');
  const d = v.dispatch;
  check(d === null || (isRec(d) && (d.tool === 'subagent' || d.tool === 'task') && intentId(d.messageId) && intentId(d.callId)), 'unreadable dispatch');
  // Pending has no dispatch yet; reserved names the dispatch it waits on (never child authority).
  if (dispatched !== null) check(dispatched === (d !== null), 'dispatch disagrees with state');
  return [...ids as string[]];
}
/**
 * One detail overlay, re-validated against the reply it rides on (store, binding, plan identity,
 * revision, structure and cleanup). Never throws: doubt is `unknown`, which paints nothing, so an
 * optional overlay cannot fail the detail read or turn into a guess.
 */
export function parseIntent(v: unknown, envelope: EnvelopeView, plan: PlanView, plural = false): IntentView {
  const token = isRec(v) && tokenText(v.token) ? v.token : null;
  try {
    check(isRec(v) && token !== null && v.protocolVersion === SUPPORTED_PROTOCOL && v.schemaVersion === SUPPORTED_SCHEMA &&
      (plural ? v.labelledDelegations === LABELLED_DELEGATIONS : v.delegationIntent === 1), 'unreadable overlay');
    const b = v.sourceBinding, c = v.cleanup;
    check(envelope.binding.verified && v.storeId === envelope.storeId && isRec(b) && b.verified === true && b.sourceId === envelope.binding.sourceId && v.source === plan.sourceId && v.source === b.sourceId, 'overlay for another store or binding');
    check(v.plan === plan.id && v.revision === plan.revision && v.structuralRevision === plan.structuralRevision && isRec(c) && c.state === 'visible' && c.revision === (plan.cleanup?.revision ?? 0) && plan.cleanup?.state !== 'archived', 'overlay for another plan state');
    check(isIso(v.readAt), 'overlay has no read time');
    const r = v.result;
    check(isRec(r), 'overlay has no result');
    if (r.availability === 'unavailable') { check(r.complete === false && UNAVAILABLE.has(String(r.reason)) && !('disposition' in r) && !('entries' in r), 'unreadable unavailability'); return { token, state: 'unknown' }; }
    check(r.availability === 'ready', 'unreadable disposition');
    if (!plural) {
      check(r.complete === true, 'unreadable singleton');
      return parseDisposition(r.disposition, plan.revision, token);
    }
    check(typeof r.complete === 'boolean' && Array.isArray(r.entries) && r.entries.length <= DELEGATION_VIEW_LIMITS.receipts && !('disposition' in r), 'unreadable declarations');
    const notes: Extract<IntentView, { state: 'plural' }>['notes'] = [], labels = new Set<string | null>();
    for (const entry of r.entries) {
      check(isRec(entry) && (entry.label === null || isStr(entry.label) && /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,79}$/.test(entry.label)) && !labels.has(entry.label), 'unreadable label');
      labels.add(entry.label);
      check(isRec(entry.disposition) && entry.disposition.state !== 'none' && isRec(entry.disposition.declaration) &&
        entry.disposition.declaration.coordinatorSessionId === plan.ownerSessionId, 'unreadable labelled declaration');
      const parsed = parseDisposition(entry.disposition, plan.revision, token);
      check(parsed.state !== 'unknown', 'unreadable labelled disposition');
      if (entry.label === null && r.entries.length === 1 && r.complete) return parsed;
      if (parsed.state === 'waiting' || parsed.state === 'refused') notes.push({ ...parsed, label: entry.label });
    }
    return { token, state: 'plural', complete: r.complete, notes };
  } catch {
    return { token, state: 'unknown' };
  }
}

function parseDisposition(value: unknown, revision: number, token: string): IntentView {
    check(isRec(value), 'unreadable disposition');
    const d = value;
    const reason = (x: unknown) => { check(isStr(x) && x.trim().length > 0 && x.length <= DELEGATION_VIEW_LIMITS.reasonCodeUnits && !x.includes('\0'), 'unreadable reason'); return x; };
    switch (d.state) {
      case 'none': return { token, state: 'clear' };
      case 'pending': case 'reserved':
        check(d.eligible === true, 'ineligible waiting intent');
        return { token, state: 'waiting', taskIds: intentDeclaration(d.declaration, revision, d.state === 'reserved') };
      case 'bound':
        intentDeclaration(d.declaration, revision, true);
        check(intentId(d.childSessionId) && isInt(d.boundRevision) && d.boundRevision >= 1 && d.boundRevision <= revision, 'unreadable binding');
        return { token, state: 'clear' };
      case 'cancelled': case 'invalidated':
        intentDeclaration(d.declaration, revision, null, d.state === 'cancelled'); reason(d.reason);
        return { token, state: 'clear' };
      case 'refused':
        check(d.recovery === 'redeclare-or-link', 'unknown recovery');
        return { token, state: 'refused', taskIds: intentDeclaration(d.declaration, revision, null), reason: REFUSALS[reason(d.reason)] ?? 'other' };
      default: return { token, state: 'unknown' };
    }
}

/**
 * Needs you inbox read revision 1 (shared/needs-you.ts). The list extension asks for the first
 * window on a first list page only (`needsYou=1`; displayed rows add `needsYouTiming=1`); explicit
 * continuation uses GET /v1/needs-you pinned to the observed store and binding.
 */
export const NEEDS_YOU_ROUTE = '/v1/needs-you';
export const needsYouListQuery = (timing: boolean) => ({ needsYou: '1', ...(timing ? { needsYouTiming: '1' } : {}) });
export function needsYouQuery(r: NeedsYouRequest) {
  return query({ storeId: r.storeId, binding: JSON.stringify(r.binding), source: r.source, cursor: r.cursor, limit: r.limit, timing: r.timing ? 1 : null })!;
}
const INBOX_KEYS = new Set(['category', 'reason', 'nextAction', 'reportedRevision', 'reportedAt', 'reporterSessionId', 'attributedSessionId', 'mode', 'validAtRevision']);
const PERSON_FACING: readonly string[] = ['decision', 'review'];
function inboxBlocker(v: unknown, revision: number): InboxRowView['blocker'] {
  check(isRec(v) && (v.state === 'reported' || v.state === 'absent' || v.state === 'invalid'), 'An inbox row has unreadable blocker details.');
  if (v.state !== 'reported') { check(Object.keys(v).length === 1, 'An inbox row carries text for unusable details.'); return { state: v.state }; }
  const a = v.annotation;
  check(isRec(a) && Object.keys(a).every((k) => INBOX_KEYS.has(k)), 'An inbox row has unreadable reported details.');
  const category = a.category === undefined ? null : a.category === 'unclassified' ? 'unclassified' : (BLOCKER_CATEGORIES as readonly unknown[]).includes(a.category) ? a.category as BlockerCategory : undefined;
  check(category !== undefined && (a.reason === undefined || blockerText(a.reason)) && (a.nextAction === undefined || blockerText(a.nextAction))
    && a.validAtRevision === revision && isInt(a.reportedRevision) && a.reportedRevision >= 1 && a.reportedRevision <= revision && isoInstant(a.reportedAt)
    && identifier(a.reporterSessionId) && identifier(a.attributedSessionId)
    && (a.mode === 'direct' ? a.reporterSessionId === a.attributedSessionId : a.mode === 'parent-relay' && a.reporterSessionId !== a.attributedSessionId), 'An inbox row has invalid reported details.');
  return { state: 'reported', category, reason: (a.reason as string | undefined) ?? null, nextAction: (a.nextAction as string | undefined) ?? null, reporterSessionId: a.reporterSessionId as string, reportedRevision: a.reportedRevision as number };
}
function inboxRow(v: unknown, sourceId: string, timing: boolean, readAt: number, receivedAt: number): InboxRowView {
  check(isRec(v) && isStr(v.source) && isStr(v.plan) && isStr(v.planTitle) && identifier(v.coordinatorSessionId), 'An inbox row has no plan identity.');
  // Equal plan/task IDs elsewhere never leak in: only the verified bound source is eligible.
  check(v.source === sourceId, 'An inbox row is outside the verified source.');
  check(isRevision(v.revision) && isInt(v.structuralRevision) && v.structuralRevision >= 0 && isRec(v.cleanup) && v.cleanup.state === 'visible' && isCount(v.cleanup.revision), `Inbox plan ${v.plan} has no current revision or is not visible.`);
  const t = v.task;
  check(isRec(t) && isStr(t.id) && t.id.length > 0 && isStr(t.title) && t.kind === 'task' && t.status === 'blocked', `Inbox plan ${v.plan} has a row that is not a blocked task.`);
  check(Array.isArray(v.ancestors) && v.ancestors.length <= NEEDS_YOU_LIMITS.ancestors && v.ancestors.every((x) => isRec(x) && isStr(x.id) && isStr(x.title)) && isCount(v.omittedAncestors), `Inbox plan ${v.plan} has unreadable context.`);
  check(v.group === 'needs-you' || v.group === 'also-blocked', `Inbox plan ${v.plan} has an unknown group.`);
  const blocker = inboxBlocker(v.blocker, v.revision as number);
  // Revision-1 wire grouping stays category-only; inbox.ts derives person-facing membership.
  const personFacing = blocker.state === 'reported' && PERSON_FACING.includes(String(blocker.category));
  check(personFacing === (v.group === 'needs-you'), `Inbox plan ${v.plan} groups a task against its reported category.`);
  let wait: InboxRowView['wait'] = null;
  // Unrequested waiting times (compact count) are ignored, not trusted or refused.
  if (timing && v.timing !== undefined) {
    const w = v.timing;
    check(isRec(w) && (w.kind === 'exact' || w.kind === 'lower-bound') && isIso(w.since) && isIso(w.readAt) && Date.parse(w.readAt as string) === readAt && Date.parse(w.since as string) <= readAt, `Inbox plan ${v.plan} has unreadable waiting time.`);
    wait = { kind: w.kind as 'exact' | 'lower-bound', since: w.since as string, elapsedAtRead: readAt - Date.parse(w.since as string), receivedAt };
  }
  return {
    rowKey: JSON.stringify([v.source, v.plan, t.id]), planKey: `${v.source}/${v.plan}`, source: v.source, plan: v.plan, planTitle: v.planTitle,
    revision: v.revision as number, structuralRevision: v.structuralRevision as number, cleanupRev: v.cleanup.revision as number, coordinatorSessionId: v.coordinatorSessionId as string,
    task: { id: t.id, title: t.title }, ancestors: (v.ancestors as Rec[]).map((x) => ({ id: x.id as string, title: x.title as string })), omittedAncestors: v.omittedAncestors as number,
    group: v.group, blocker, wait, mainSessionKind: parseMainSessionKind(v.mainSessionKind),
  };
}
/**
 * One inbox window, validated against the observed store and verified binding. `previous`: the
 * cumulative counts before this window (null for a first window), so counts must grow by exactly
 * this window's rows. Complete means exhausted, no cursor and no gap; never a partial zero.
 */
export function parseNeedsYouWindow(v: unknown, expect: { storeId: string; binding: { sourceId: string | null; verified: boolean } }, previous: InboxWindowView['counts'] | null, timing: boolean, receivedAt: number): InboxWindowView {
  check(isRec(v), 'The inbox reply is not an object.');
  versions(v);
  check(v.needsYouInbox === 1, 'The inbox reply has another contract revision.');
  const b = v.sourceBinding;
  check(expect.binding.verified && isStr(expect.binding.sourceId) && v.storeId === expect.storeId && isRec(b) && b.verified === true && b.sourceId === expect.binding.sourceId, 'The inbox answered for another store or binding.');
  const sourceId = expect.binding.sourceId as string;
  check(isIso(v.readAt) && typeof v.captureEnabled === 'boolean', 'The inbox reply has no read time.');
  const readAt = Date.parse(v.readAt as string);
  check(Array.isArray(v.rows) && v.rows.length <= NEEDS_YOU_LIMITS.rows, 'The inbox reply has too many rows.');
  const rows = v.rows.map((r) => inboxRow(r, sourceId, timing, readAt, receivedAt));
  check(new Set(rows.map((r) => r.rowKey)).size === rows.length, 'The inbox reply lists a task twice.');
  const counts = v.counts, c = v.coverage;
  check(isRec(counts) && isCount(counts.needsYou) && isCount(counts.alsoBlocked), 'The inbox reply has unreadable counts.');
  const base = previous ?? { needsYou: 0, alsoBlocked: 0 };
  const own = { needsYou: rows.filter((r) => r.group === 'needs-you').length, alsoBlocked: rows.filter((r) => r.group === 'also-blocked').length };
  check(counts.needsYou === base.needsYou + own.needsYou && counts.alsoBlocked === base.alsoBlocked + own.alsoBlocked, 'The inbox counts disagree with its rows.');
  check((v.nextCursor === null || (isStr(v.nextCursor) && v.nextCursor.length > 0 && v.nextCursor.length <= NEEDS_YOU_LIMITS.cursorBytes)), 'The inbox reply has an unreadable continuation.');
  check(isRec(c) && c.kind === 'observed-current' && typeof c.complete === 'boolean' && typeof c.exhausted === 'boolean' && typeof c.gapped === 'boolean' && isCount(c.skippedRecords)
    && Array.isArray(c.reasons) && c.reasons.every((r) => r === 'invalid-snapshot' || r === 'oversized-snapshot'), 'The inbox reply has unreadable coverage.');
  check(c.exhausted === (v.nextCursor === null) && (c.gapped || c.skippedRecords === 0), 'The inbox coverage disagrees with its continuation.');
  // Complete is never inferred from a partial or gapped traversal.
  check(!c.complete || (c.exhausted && !c.gapped), 'The inbox claims completeness without full coverage.');
  return {
    storeId: v.storeId as string, sourceId, captureEnabled: v.captureEnabled as boolean, readAt: v.readAt as string, timing,
    rows, counts: { needsYou: counts.needsYou, alsoBlocked: counts.alsoBlocked }, nextCursor: v.nextCursor as string | null,
    coverage: { complete: c.complete as boolean, exhausted: c.exhausted as boolean, gapped: c.gapped as boolean, skippedRecords: c.skippedRecords as number },
  };
}

export function captureQuery(r: CaptureRequest, extra: { cursor?: string; before?: number; after?: number } = {}) {
  return query({ storeId: r.storeId, binding: JSON.stringify(r.binding), source: r.source, plan: r.plan, cleanupRev: r.cleanupRev, ...extra })!;
}
const captureInt = (v: unknown, minimum = 0): v is number => isInt(v) && v >= minimum;
const captureTime = (v: unknown): v is string => isStr(v) && v.length <= 40 && Number.isFinite(Date.parse(v));
function captureBase(body: string, r: CaptureRequest): Rec & CaptureIdentity {
  check(body.length <= CAPTURE_LIMITS.responseBytes && new TextEncoder().encode(body).length <= CAPTURE_LIMITS.responseBytes, 'The capture reply exceeds its limit.');
  const v: unknown = JSON.parse(body); check(isRec(v), 'Unreadable capture reply.'); versions(v);
  const binding = (b: unknown) => isRec(b) && b.sourceId === r.binding.sourceId && b.verified === r.binding.verified;
  check(v.documentCaptureComparison === 1 && v.storeId === r.storeId && v.source === r.source && v.plan === r.plan && v.cleanupRev === r.cleanupRev && binding(v.sourceBinding) && binding(v.binding), 'The capture reading identity changed.');
  return v as Rec & CaptureIdentity;
}
function captureEntry(v: unknown): CaptureEntry {
  check(isRec(v) && captureInt(v.id, 1) && captureInt(v.revision, 1) && isStr(v.hash) && /^[a-f0-9]{64}$/.test(v.hash) && captureTime(v.capturedAt) && isStr(v.path) && v.path.length <= 4096 && !v.path.includes('\0'), 'Unreadable capture metadata.');
  return { id: v.id, revision: v.revision, hash: v.hash, capturedAt: v.capturedAt, path: v.path };
}
export function parseCaptureIndex(body: string, r: CaptureRequest): CaptureIndex {
  const v = captureBase(body, r);
  check(Array.isArray(v.data) && v.data.length <= CAPTURE_LIMITS.entries && captureInt(v.scanned) && v.scanned <= CAPTURE_LIMITS.rows && v.data.length <= v.scanned && captureInt(v.revision, 1), 'Unreadable capture discovery window.');
  check((v.nextCursor === null || isStr(v.nextCursor) && v.nextCursor.length > 0 && v.nextCursor.length <= CAPTURE_LIMITS.cursorBytes) && v.exhausted === (v.nextCursor === null) && [null,'rows','entries','bytes'].includes(v.limit as null), 'Unreadable capture continuation.');
  const data = v.data.map(captureEntry);
  check(data.every((e,i) => e.revision <= Number(v.revision) && (i === 0 || e.id < data[i-1].id)), 'Capture discovery is not in its pinned order.');
  return { ...v, data } as CaptureIndex;
}
export function parseCaptureComparison(body: string, r: CaptureRequest, before: number, after: number): CaptureComparison {
  const v = captureBase(body, r), a = captureEntry(v.before), b = captureEntry(v.after), c = v.current;
  check(a.id === before && b.id === after && before <= after, 'The capture pair changed.');
  check(isRec(c) && captureInt(c.revision, 1) && a.revision <= c.revision && b.revision <= c.revision && (c.captureId === null || captureInt(c.captureId, 1)) && DOC_STATES.includes(c.state as DocumentState) && typeof c.checklistSynchronized === 'boolean' && typeof c.captureEnabled === 'boolean' && c.currentFile === 'not-rechecked' && (c.checkedAt === null || captureTime(c.checkedAt)) && (c.path === null || isStr(c.path) && c.path.length <= 4096), 'Unreadable current capture metadata.');
  const result = v.result; check(isRec(result) && ['equal','limited','diff'].includes(String(result.state)), 'Unreadable comparison result.');
  if (result.state === 'limited') check(['bytes','lines','work','output'].includes(String(result.reason)), 'Unknown comparison limit.');
  if (result.state === 'diff') {
    check(Array.isArray(result.hunks) && result.hunks.length > 0 && result.hunks.length <= CAPTURE_LIMITS.renderedLines && captureInt(result.omittedAfter) && captureInt(result.added) && captureInt(result.removed), 'Unreadable diff hunks.');
    let count = 0, bytes = 0, added = 0, removed = 0;
    for (const h of result.hunks) {
      check(isRec(h) && captureInt(h.oldStart, 1) && captureInt(h.newStart, 1) && captureInt(h.omittedBefore) && Array.isArray(h.lines) && h.lines.length > 0, 'Unreadable diff hunk.');
      count += h.lines.length; check(count <= CAPTURE_LIMITS.renderedLines, 'Too many diff lines.');
      for (const l of h.lines) {
        check(isRec(l) && ['context','added','removed'].includes(String(l.kind)) && isStr(l.text) && ['lf','crlf','none'].includes(String(l.ending)) && (l.kind === 'added' ? l.oldLine === null : captureInt(l.oldLine, 1)) && (l.kind === 'removed' ? l.newLine === null : captureInt(l.newLine, 1)), 'Unreadable diff line.');
        bytes += new TextEncoder().encode(l.text).length; check(bytes <= CAPTURE_LIMITS.renderedBytes, 'Diff text exceeds its limit.');
        if (l.kind === 'added') added++; if (l.kind === 'removed') removed++;
      }
    }
    check(added === result.added && removed === result.removed && added + removed > 0, 'Diff counts disagree.');
  }
  return { ...v, before: a, after: b } as unknown as CaptureComparison;
}

/** Error body of a non-200 reply: `{error: fixed-code}`. */
export function errorCode(body: string): string | null {
  try { const v: unknown = JSON.parse(body); return isRec(v) && isStr(v.error) ? v.error : null; } catch { return null; }
}

/** Optional diagnostics never carry raw exception text or paths into the UI. */
export function parseLastAction(body: string): SetupView['lastAction'] {
  try {
    const v: unknown = JSON.parse(body);
    const a = isRec(v) && isRec(v.lastAction) ? v.lastAction : null;
    return a && MANAGED_ACTION_STAGES.some(stage => stage === a.stage) && isStr(a.code) && MANAGED_ACTION_CODES.includes(a.code)
      ? { stage: a.stage as NonNullable<SetupView['lastAction']>['stage'], code: a.code } : undefined;
  } catch { return undefined; }
}

export interface EnvelopeView {
  storeId: string;
  sources: SourceView[];
  binding: { sourceId: string | null; verified: boolean };
  captureEnabled: boolean;
  coverage: string;
  diagnostics: string[];
}

function parseEnvelope(v: Rec): EnvelopeView {
  versions(v);
  check(isStr(v.storeId) && Array.isArray(v.sources) && isRec(v.sourceBinding), 'Progress reply has no store identity.');
  const b = v.sourceBinding;
  return {
    storeId: v.storeId,
    sources: v.sources.map((s) => {
      check(isRec(s) && isStr(s.id) && typeof s.verified === 'boolean', 'Progress reply has an unreadable source.');
      return { id: s.id, verified: s.verified, configRoot: optStr(s.configRoot), dataRoot: optStr(s.dataRoot) };
    }),
    binding: { sourceId: isStr(b.sourceId) ? b.sourceId : null, verified: b.verified === true },
    captureEnabled: v.captureEnabled === true,
    coverage: String(v.coverage ?? 'unknown'),
    diagnostics: Array.isArray(v.diagnostics) ? v.diagnostics.filter(isStr) : [],
  };
}

function parseDocumentRef(v: unknown): DocumentRefView {
  check(isRec(v) && DOC_STATES.includes(v.state as DocumentState) && typeof v.checklistSynchronized === 'boolean', 'A plan has an unreadable document reference.');
  return {
    state: v.state as DocumentState,
    path: optStr(v.path), captureId: isInt(v.captureId) ? v.captureId : undefined, hash: optStr(v.hash),
    capturedAt: optStr(v.capturedAt), checkedAt: optStr(v.checkedAt),
    checklistSynchronized: v.checklistSynchronized, currentFile: String(v.currentFile ?? 'not-rechecked'),
  };
}

function parseCounts(v: unknown) {
  check(isRec(v) && isInt(v.done) && isInt(v.total) && isInt(v.remaining) && isInt(v.skipped), 'A plan has unreadable counts.');
  return { done: v.done, total: v.total, remaining: v.remaining, skipped: v.skipped };
}

function parseMainSessionKind(v: unknown): PlanView['mainSessionKind'] {
  return v === undefined ? undefined : v === 'top-level' || v === 'subagent' ? v : 'unknown';
}
function parseSummary(v: unknown): PlanView {
  check(isRec(v) && isStr(v.id) && isStr(v.sourceId) && isStr(v.title) && isStr(v.sessionId), 'A plan has no identity.');
  check(isInt(v.revision) && isInt(v.structuralRevision) && isStr(v.reportedAt) && isStr(v.directory), `Plan ${v.id} has no revision, time or location.`);
  const lifecycle = LIFECYCLES[String(v.lifecycle)];
  check(lifecycle, `Plan ${v.id} has an unknown lifecycle.`);
  if (v.cleanup !== undefined) check(isRec(v.cleanup) && (v.cleanup.state === 'visible' || v.cleanup.state === 'archived') && isInt(v.cleanup.revision) && v.cleanup.revision >= 0, 'A plan has unreadable cleanup metadata.');
  return {
    key: `${v.sourceId}/${v.id}`, id: v.id, sourceId: v.sourceId, title: v.title, ownerSessionId: v.sessionId,
    revision: v.revision, structuralRevision: v.structuralRevision, lifecycle, reportedAt: v.reportedAt,
    directory: v.directory, projectId: optStr(v.projectId), mainSessionKind: parseMainSessionKind(v.mainSessionKind),
    counts: v.counts === undefined ? null : parseCounts(v.counts),
    working: Array.isArray(v.working) ? v.working.filter(isStr) : [],
    document: parseDocumentRef(v.document),
    ...(v.cleanup === undefined ? {} : { cleanup: v.cleanup as PlanView['cleanup'] }),
    // Optional overlay identity: an unreadable token never fails the list, it just matches nothing.
    ...(v.delegationToken === undefined ? {} : { delegationToken: tokenText(v.delegationToken) ? v.delegationToken : null }),
  };
}

const BLOCKER_CATEGORIES: readonly BlockerCategory[] = ['decision', 'dependency', 'review', 'external', 'other'];
const BLOCKER_KEYS = new Set(['category', 'reason', 'nextAction', 'reportedRevision', 'reportedAt', 'reporterSessionId', 'attributedSessionId', 'mode', 'validAtRevision']);
const blockerText = (v: unknown): v is string => isStr(v) && v.trim().length > 0 && v.length <= BLOCKER_LIMITS.textCodeUnits && !v.includes('\0');
const isoInstant = (v: unknown): v is string => isStr(v) && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString() === v;

/**
 * Reported blocker details, re-validated here independently of the service (Reported blockers
 * revision 1). Undefined: nothing current is known (absent, null, or a marker from an earlier
 * revision that an older service passed through). `invalid`: present but unusable; its text is
 * never kept. Only a blocked task can carry details.
 */
function parseBlocker(v: unknown, item: Rec, revision: number): BlockerView | undefined {
  if (v === undefined || v === null || item.kind !== 'task' || item.status !== 'blocked') return undefined;
  if (!isRec(v)) return { state: 'invalid' };
  // Earlier-revision markers are not current; a later one cannot exist for this snapshot.
  if (isInt(v.validAtRevision) && v.validAtRevision >= 1 && v.validAtRevision < revision) return undefined;
  const category = v.category === undefined ? null : !isStr(v.category) ? false : (BLOCKER_CATEGORIES as readonly string[]).includes(v.category) ? v.category as BlockerCategory : 'unclassified';
  const ok = Object.keys(v).every((k) => BLOCKER_KEYS.has(k)) && category !== false
    && (v.reason === undefined || blockerText(v.reason)) && (v.nextAction === undefined || blockerText(v.nextAction))
    && v.validAtRevision === revision && isInt(v.reportedRevision) && v.reportedRevision >= 1 && v.reportedRevision <= revision && isoInstant(v.reportedAt)
    && identifier(v.reporterSessionId) && identifier(v.attributedSessionId)
    && (v.mode === 'direct' ? v.reporterSessionId === v.attributedSessionId : v.mode === 'parent-relay' && v.reporterSessionId !== v.attributedSessionId);
  if (!ok) return { state: 'invalid' };
  return {
    state: 'reported', category: category as BlockerCategory | 'unclassified' | null, reason: (v.reason as string | undefined) ?? null, nextAction: (v.nextAction as string | undefined) ?? null,
    reporterSessionId: v.reporterSessionId as string, attributedSessionId: v.attributedSessionId as string, mode: v.mode as 'direct' | 'parent-relay',
    reportedRevision: v.reportedRevision as number, reportedAt: v.reportedAt as string,
  };
}

function parseItem(v: unknown, planId: string, revision: number, coordinator?: string): ItemView {
  check(isRec(v) && isStr(v.id) && isStr(v.title), `Plan ${planId} has an item without an id or title.`);
  check(v.kind === 'group' || v.kind === 'task', `Item ${v.id} has an unknown kind.`);
  check(STATUSES.includes(v.status as ItemStatus), `Item ${v.id} has an unknown status.`);
  // Omitted dependencies are valid; a present but malformed list must not read as "none recorded".
  check(v.dependencies === undefined || (Array.isArray(v.dependencies) && v.dependencies.every((d) => isStr(d) && d.length > 0)), `Item ${v.id} has unreadable dependencies.`);
  const blocker = parseBlocker(v.blocker, v, revision);
  const binding = parseBinding(v.assignmentBinding, v, planId, revision, coordinator);
  return {
    id: v.id, title: v.title, kind: v.kind, status: v.status as ItemStatus, parentId: optStr(v.parentId),
    dependencies: v.dependencies as string[] | undefined,
    assigneeSessionId: optStr(v.assigneeSessionId), reporterSessionId: optStr(v.reporterSessionId),
    ...(blocker ? { reportedBlocker: blocker } : {}),
    ...(binding ? { delegation: binding } : {}),
    ...(v.kind === 'task' && identifier(v.discoveredFrom) && v.discoveredFrom !== v.id ? { discoveredFrom: v.discoveredFrom } : {}),
  };
}

const BINDING_KEYS = new Set(['coordinatorSessionId', 'childSessionId', 'planId', 'itemId', 'tool', 'messageId', 'callId', 'observedAt', 'boundAt', 'boundRevision', 'validAtRevision']);
/**
 * Optional delegation provenance of a task's current assignment, re-checked here (docs/contracts.md).
 * Anything doubtful is dropped: absence only means provenance is unavailable, so the assignment
 * itself still shows from the assignee. Call/message identifiers are checked, not kept.
 */
function parseBinding(v: unknown, item: Rec, planId: string, revision: number, coordinator: string | undefined): AssignmentBindingView | undefined {
  if (!isRec(v) || item.kind !== 'task' || !isStr(item.assigneeSessionId) || !coordinator) return undefined;
  const ok = Object.keys(v).every((k) => BINDING_KEYS.has(k)) && v.tool === 'subagent' && v.planId === planId && v.itemId === item.id
    && v.childSessionId === item.assigneeSessionId && v.coordinatorSessionId === coordinator && identifier(v.coordinatorSessionId) && identifier(v.childSessionId)
    && identifier(v.messageId) && identifier(v.callId) && isoInstant(v.observedAt) && isoInstant(v.boundAt)
    && isInt(v.boundRevision) && v.boundRevision >= 1 && v.boundRevision <= revision && v.validAtRevision === revision;
  return ok ? { childSessionId: v.childSessionId as string, coordinatorSessionId: v.coordinatorSessionId as string, boundAt: v.boundAt as string, boundRevision: v.boundRevision as number, validAtRevision: revision } : undefined;
}

function parseContribution(v: unknown, planId: string): ContributionView {
  check(isRec(v) && isStr(v.reporterSessionId) && isStr(v.attributedSessionId) && Array.isArray(v.itemIds), `Plan ${planId} has an unreadable contribution.`);
  check(v.mode === 'direct' || v.mode === 'parent-relay', `Plan ${planId} has an unknown contribution mode.`);
  return {
    revision: isInt(v.revision) ? v.revision : 0, reporterSessionId: v.reporterSessionId, reporterAgent: optStr(v.reporterAgent),
    attributedSessionId: v.attributedSessionId, mode: v.mode, itemIds: v.itemIds.filter(isStr), reportedAt: optStr(v.reportedAt),
  };
}

function page<T>(v: unknown, parse: (x: unknown) => T, what: string): { data: T[]; nextCursor: string | null } {
  check(isRec(v) && Array.isArray(v.data), `${what} has no data page.`);
  check(v.nextCursor === null || isStr(v.nextCursor), `${what} has an invalid page cursor.`);
  return { data: v.data.map(parse), nextCursor: isStr(v.nextCursor) && v.nextCursor ? v.nextCursor : null };
}

/** GET /v1/plans */
export function parsePlansPage(body: string) {
  const v: unknown = JSON.parse(body);
  check(isRec(v), 'Progress reply is not an object.');
  const envelope = parseEnvelope(v);
  const rows = page(v, parseSummary, 'Plan list');
  // Optional turn observation, checked against each row and this reply's identity (list rows only:
  // the selected-plan note follows the current list, never a cached detail page).
  const raw = v.data as unknown[];
  return { envelope, ...rows, data: rows.data.map((plan, i) => {
    const row = raw[i];
    const childPlans = isRec(row) && envelope.binding.verified && envelope.binding.sourceId === plan.sourceId &&
      envelope.sources.some(s => s.id === plan.sourceId && s.verified) ? readChildPlanRollup(row.childPlans, plan.id) : undefined;
    return withTurnObservation(childPlans ? { ...plan, childPlans } : plan, isRec(row) ? row.turnObservation : undefined, envelope);
  }) };
}

function withTurnObservation(plan: PlanView, v: unknown, e: EnvelopeView): PlanView {
  const turnObservation = parseTurnObservation(v, { storeId: e.storeId, binding: e.binding, source: plan.sourceId, plan: plan.id, revision: plan.revision, cleanupRev: plan.cleanup?.revision ?? 0 });
  return turnObservation ? { ...plan, turnObservation } : plan;
}

export interface TimingView { items: Record<string, { kind: 'exact' | 'lower-bound'; since: string; elapsedAtRead: number }> }

/**
 * Optional reported-working timing of a detail reply. It is a claim, so doubt reads as no claim:
 * an absent or unreadable object gives null (no elapsed labels), and an unreadable entry, or one
 * that starts after the reply's own read time, is dropped (that task's start is unknown).
 * Durations use only the service's clock: readAt - since.
 */
export function parseTiming(v: unknown): TimingView | null {
  if (!isRec(v) || !isStr(v.readAt) || !isRec(v.items)) return null;
  const readAt = Date.parse(v.readAt);
  if (Number.isNaN(readAt)) return null;
  const items: TimingView['items'] = {};
  for (const [id, e] of Object.entries(v.items)) {
    if (!isRec(e) || !isStr(e.since) || (e.kind !== 'exact' && e.kind !== 'lower-bound')) continue;
    const since = Date.parse(e.since);
    if (Number.isNaN(since) || since > readAt) continue;
    items[id] = { kind: e.kind, since: e.since, elapsedAtRead: readAt - since };
  }
  return { items };
}

/**
 * Optional reported-blocked timing of a detail reply, kept apart from working timing. Absent,
 * unreadable or over its entry bound gives null (waiting time unavailable). An unreadable entry,
 * or one starting after the reply's read time, is dropped (that start is unknown). Entries are
 * own keys only, so a task ID never matches an inherited property.
 */
export function parseBlockedTiming(v: unknown): Map<string, { kind: 'exact' | 'lower-bound'; since: string; elapsedAtRead: number }> | null {
  if (!isRec(v) || !isStr(v.readAt) || !isRec(v.items)) return null;
  const readAt = Date.parse(v.readAt);
  const entries = Object.entries(v.items);
  if (Number.isNaN(readAt) || entries.length > BLOCKER_LIMITS.taskEntries) return null;
  const items = new Map<string, { kind: 'exact' | 'lower-bound'; since: string; elapsedAtRead: number }>();
  for (const [id, e] of entries) {
    if (!isRec(e) || !isStr(e.since) || (e.kind !== 'exact' && e.kind !== 'lower-bound')) continue;
    const since = Date.parse(e.since);
    if (Number.isNaN(since) || since > readAt) continue;
    items.set(id, { kind: e.kind, since: e.since, elapsedAtRead: readAt - since });
  }
  return items;
}

/** GET /v1/plan: one detail page. */
export function parsePlanPage(body: string) {
  const v: unknown = JSON.parse(body);
  check(isRec(v), 'Plan reply is not an object.');
  const plan = parseSummary(v.plan);
  const envelope = parseEnvelope(v);
  return {
    envelope,
    plan,
    relations: envelope.binding.verified && envelope.sources.some(s => s.id === plan.sourceId && s.verified)
      ? readPlanRelations(v.planRelations, { source: plan.sourceId, plan: plan.id, revision: plan.revision, cleanupRev: plan.cleanup?.revision ?? 0 }) : null,
    intent: v.labelledDelegations !== undefined ? parseIntent(v.labelledDelegations, envelope, plan, true) : v.delegationIntent === undefined ? undefined : parseIntent(v.delegationIntent, envelope, plan),
    items: page(v.items, (x) => parseItem(x, plan.id, plan.revision, plan.ownerSessionId), 'Plan items'),
    contributions: page(v.contributions, (x) => parseContribution(x, plan.id), 'Plan contributions'),
    links: (Array.isArray(v.links) ? v.links : []).map((l) => {
      check(isRec(l) && isStr(l.sessionId) && Array.isArray(l.itemIds), `Plan ${plan.id} has an unreadable assignment link.`);
      return { sessionId: l.sessionId, itemIds: l.itemIds.filter(isStr) };
    }),
    timing: parseTiming(v.timing),
    blockedTiming: parseBlockedTiming(v.blockedTiming),
    reportedDurations: parseReportedDurations(v.reportedDurations),
  };
}

/** GET /v1/document: one text page. */
export function parseDocumentPage(body: string) {
  const v: unknown = JSON.parse(body);
  check(isRec(v), 'Document reply is not an object.');
  const envelope = parseEnvelope(v);
  check(v.text === null || isStr(v.text), 'Document reply has unreadable text.');
  check(v.nextCursor === null || isStr(v.nextCursor), 'Document reply has an invalid cursor.');
  return { envelope, document: parseDocumentRef(v.document), text: v.text as string | null, nextCursor: isStr(v.nextCursor) && v.nextCursor ? v.nextCursor : null, historical: envelope.diagnostics.includes('historical-capture') };
}

/** GET /v1/history */
export function parseHistoryPage(body: string) {
  const v: unknown = JSON.parse(body);
  check(isRec(v), 'History reply is not an object.');
  return {
    envelope: parseEnvelope(v),
    ...page(v, (x): HistoryEntry => {
      check(isRec(x) && isInt(x.revision) && isStr(x.reportedAt), 'History has an unreadable revision.');
      const counts = x.counts === undefined ? undefined : parseCounts(x.counts);
      if (counts) check(counts.done >= 0 && counts.remaining >= 0 && counts.skipped >= 0 && counts.done + counts.remaining === counts.total, "Invalid revision counts.");
      return { ...(counts ? { counts } : {}), revision: x.revision, structuralRevision: isInt(x.structuralRevision) ? x.structuralRevision : x.revision, lifecycle: LIFECYCLES[String(x.lifecycle)] ?? 'active', reportedAt: x.reportedAt, ...(x.lifecycle === 'cancelled' && x.actor === 'user' ? { actor: 'user' } : {}) };
    }, 'History'),
  };
}

export function parsePlanInsights(body: string, r: PlanActivityRequest) {
  const v: unknown = JSON.parse(body);
  const error = 'Invalid insights projection.';
  check(isRec(v), error);
  versions(v);
  check(v.planInsights === 1 && v.source === r.source && v.plan === r.plan && v.revision === r.through &&
    v.storeId === r.storeId && v.cleanupRev === r.cleanupRev && isRec(v.sourceBinding) && v.sourceBinding.sourceId === r.binding.sourceId &&
    v.sourceBinding.verified === r.binding.verified && (v.oldest === null || isRevision(v.oldest) && v.oldest <= r.through && r.through - v.oldest < 128) &&
    (v.spanMs === null || r.through > 1 && v.oldest === 1 && isRevision(v.spanMs)) &&
    (v.blockedMs === null || isRevision(v.oldest) && v.oldest < r.through && isCount(v.blockedMs)), error);
  return { oldest: v.oldest, spanMs: v.spanMs, blockedMs: v.blockedMs };
}

export function parseTaskHistory(body: string, r: PlanActivityRequest, item: string, from = r.through): import('./model.ts').TaskReportWindow & { resume?: string } {
  const v: unknown = JSON.parse(body);
  const error = 'Invalid task history window.';
  check(isRec(v), error);
  versions(v);
  check(v.taskHistory === 1 && v.storeId === r.storeId && isRec(v.sourceBinding) &&
    v.sourceBinding.sourceId === r.binding.sourceId && v.sourceBinding.verified === r.binding.verified &&
    v.source === r.source && v.plan === r.plan && v.cleanupRev === r.cleanupRev && v.item === item &&
    v.revision === r.through && isRevision(v.oldest) && v.from === from && v.oldest <= from && from - v.oldest < LIMITS.pageSize &&
    typeof v.missingAttribution === 'boolean' && typeof v.complete === 'boolean' && Array.isArray(v.rows) && v.rows.length <= from - v.oldest + 1, error);
  const { oldest, complete } = v;
  const nextCursor = v.nextCursor;
  check(nextCursor === null || (!complete && oldest > 1 && typeof nextCursor === 'string' && /^\d{1,16}\.[a-f0-9]{64}$/.test(nextCursor) && nextCursor.split('.')[0] === String(oldest - 1)), error);
  let previous = from + 1;
  const rows = v.rows.map((row): import('./model.ts').TaskReportWindow['rows'][number] => {
    check(isRec(row) && isRevision(row.revision) && row.revision < previous && row.revision >= oldest &&
      isIso(row.reportedAt) && STATUSES.includes(row.status as ItemStatus) &&
      (row.before === null || STATUSES.includes(row.before as ItemStatus)) && typeof row.added === 'boolean' &&
      (!row.added || (complete && row.revision === oldest && row.before === null)), error);
    check(row.reason === undefined || (row.status === 'blocked' && typeof row.reason === 'string' && row.reason.length <= 512), error);
    previous = row.revision;
    const a = row.report;
    check(a === null || (isRec(a) && identifier(a.reporterSessionId) && identifier(a.attributedSessionId) &&
      (a.mode === 'direct' && a.reporterSessionId === a.attributedSessionId || a.mode === 'parent-relay' && a.reporterSessionId !== a.attributedSessionId)), error);
    return { ...(typeof row.reason === 'string' ? { reason: row.reason } : {}), revision: row.revision, reportedAt: row.reportedAt, before: row.before as ItemStatus | null, status: row.status as ItemStatus, added: row.added,
      report: a && { mode: a.mode as 'direct' | 'parent-relay', reporterSessionId: a.reporterSessionId as string, attributedSessionId: a.attributedSessionId as string } };
  });
  if (v.resume !== undefined) {
    check(typeof v.resume === 'string' && v.resume.length <= 8192 && /^\d{1,16}\.[a-f0-9]{64}\.\d{1,4}$/.test(v.resume) &&
      v.resume.split('.')[0] === String(from) && oldest === from && !complete && !rows.length && nextCursor === null, error);
    return { oldest, complete, rows, nextCursor, missingAttribution: false, resume: v.resume };
  }
  return { oldest, complete, rows, nextCursor, missingAttribution: v.missingAttribution };
}

/** GET /v1/history with an inclusive revision boundary, never an offset. */
export function parsePlanActivity(body: string, r: PlanActivityRequest) {
  const v: unknown = JSON.parse(body);
  const invalid = 'The plan activity window is unreadable.';
  check(isRec(v), invalid);
  versions(v);
  const b = v.sourceBinding;
  check(v.planActivity === 1 && v.storeId === r.storeId && isRec(b) &&
    b.sourceId === r.binding.sourceId && b.verified === r.binding.verified &&
    v.source === r.source && v.plan === r.plan && v.cleanupRev === r.cleanupRev, invalid);
  const count = Math.min(r.through, LIMITS.pageSize);
  const nextThrough = r.through > count ? r.through - count : null;
  check(isRevision(r.through) && v.nextThrough === nextThrough && Array.isArray(v.rows) && v.rows.length === count, invalid);
  const rows = v.rows.map((row, i): PlanActivityRow => {
    check(isRec(row) && row.revision === r.through - i && isIso(row.reportedAt) &&
      row.reportedAt.length === 24 && new Date(row.reportedAt).toISOString() === row.reportedAt, invalid);
    const common = { revision: row.revision, reportedAt: row.reportedAt };
    if (row.kind === 'user' || row.kind === 'unavailable') {
      check(Object.keys(row).length === 3, invalid);
      return { ...common, kind: row.kind };
    }
    check(row.kind === 'report' && Object.keys(row).length === 7 && identifier(row.reporterSessionId) &&
      identifier(row.attributedSessionId) && (row.mode === 'direct' && row.reporterSessionId === row.attributedSessionId ||
        row.mode === 'parent-relay' && row.reporterSessionId !== row.attributedSessionId) &&
      Array.isArray(row.itemIds) && row.itemIds.length <= 50 && row.itemIds.every(identifier) &&
      new Set(row.itemIds).size === row.itemIds.length, invalid);
    return { ...common, kind: 'report', mode: row.mode, reporterSessionId: row.reporterSessionId,
      attributedSessionId: row.attributedSessionId, itemIds: row.itemIds };
  });
  return { rows, nextThrough };
}

const FACETS: readonly DigestFacet[] = ['added', 'removed', 'revised', 'completed', 'reopened', 'blocked', 'unblocked', 'skipped', 'unskipped'];
const REASONS: readonly DigestReason[] = ['gap', 'missing-snapshot', 'invalid-snapshot', 'revision-bound', 'byte-bound'];
const AVAILABILITY: readonly DigestView['availability'][] = ['initial', 'comparison', 'baseline-unavailable', 'target-unavailable'];
const DIGEST_ROWS = 50;
const DIGEST_REFERENCES = 4;
const isCount = (v: unknown): v is number => isInt(v) && v >= 0;
const isRevision = (v: unknown): v is number => isInt(v) && v >= 1;
const isIso = (v: unknown): v is string => isStr(v) && !Number.isNaN(Date.parse(v));
const lifecycle = (v: unknown) => LIFECYCLES[String(v)];

/** GET /v1/change-digest query: exactly the frozen fields; `after` only for a saved baseline. */
export const digestQuery = (r: DigestRequest) => query({ storeId: r.storeId, source: r.source, plan: r.plan, to: r.to, cleanupRev: r.cleanupRev, after: r.after });

function digestCounts(v: unknown) {
  if (v === null) return null;
  const c = parseCounts(v);
  check(c.done >= 0 && c.total >= 0 && c.remaining >= 0 && c.skipped >= 0 && c.done + c.remaining === c.total, 'A change digest has inconsistent counts.');
  return c;
}
function digestEvents(v: unknown): DigestEvents {
  check(isRec(v) && Object.keys(v).length === FACETS.length && FACETS.every((f) => isCount(v[f])), 'A change digest has unreadable event counts.');
  return Object.fromEntries(FACETS.map((f) => [f, v[f]])) as DigestEvents;
}
function digestFacts(v: unknown): DigestFacts | null {
  if (v === null) return null;
  check(isRec(v) && isStr(v.title) && STATUSES.includes(v.status as ItemStatus) && (v.parentId === null || isStr(v.parentId)) && Array.isArray(v.dependencies) && v.dependencies.every(isStr), 'A change digest has unreadable recorded facts.');
  return { title: v.title, status: v.status as ItemStatus, parentId: v.parentId as string | null, dependencies: [...(v.dependencies as string[])] };
}

/**
 * GET /v1/change-digest. Every request identity field must come back unchanged (store, source,
 * plan, cleanup generation, pinned target and baseline) and each part must agree with its stated
 * availability; anything else throws, so a reply is never borrowed by another context or turned
 * into an empty comparison. Source binding is checked against the current list by the caller.
 */
export function parseChangeDigest(body: string, request: DigestRequest): DigestView {
  const v: unknown = JSON.parse(body);
  check(isRec(v), 'Change digest reply is not an object.');
  versions(v);
  check(v.storeId === request.storeId && v.source === request.source && v.plan === request.plan, 'The change digest answered for another plan or store.');
  const b = v.sourceBinding;
  check(isRec(b) && (b.sourceId === null || isStr(b.sourceId)) && typeof b.verified === 'boolean', 'The change digest has no source binding.');
  const c = v.cleanup;
  check(isRec(c) && (c.state === 'visible' || c.state === 'archived') && c.revision === request.cleanupRev, 'The change digest answered for another cleanup state.');
  const i = v.interval;
  check(isRec(i) && i.to === request.to && i.after === request.after, 'The change digest answered for another interval.');
  check(isRevision(i.latestRevision) && i.latestRevision >= request.to && lifecycle(i.currentLifecycle), 'The change digest has unreadable live metadata.');
  const availability = v.availability as DigestView['availability'];
  check(AVAILABILITY.includes(availability) && typeof v.complete === 'boolean' && typeof v.validTarget === 'boolean', 'The change digest has an unknown availability.');
  check(Array.isArray(v.reasons) && v.reasons.every((r) => REASONS.includes(r as DigestReason)) && new Set(v.reasons).size === v.reasons.length, 'The change digest has unknown qualifications.');
  const counts = v.counts, summary = v.summary, details = v.details, work = v.work;
  check(isRec(counts) && isRec(summary) && summary.unit === 'transitions' && isRec(details) && isRec(work) && Array.isArray(v.tasks), 'The change digest is incomplete.');
  const before = digestCounts(counts.before), after = digestCounts(counts.after);
  const scope = counts.scope === null ? null : (() => {
    const s = counts.scope;
    const keys = ['addedCounted', 'removedCounted', 'skipped', 'unskipped', 'addedDone', 'removedDone', 'completed', 'reopened'] as const;
    check(isRec(s) && keys.every((k) => isCount(s[k])), 'The change digest has unreadable scope counts.');
    return Object.fromEntries(keys.map((k) => [k, s[k]])) as DigestView['counts']['scope'] & object;
  })();
  const events = digestEvents(summary.events);
  const target = availability !== 'target-unavailable';
  check(target === v.validTarget, 'The change digest contradicts its target availability.');
  if (!target) {
    check(i.targetLifecycle === null && i.coverageStart === null && i.coverageEnd === null && !before && !after && !scope && !v.tasks.length && FACETS.every((f) => events[f] === 0) && !v.complete, 'An unavailable target has comparison data.');
  } else {
    check(lifecycle(i.targetLifecycle) && isIso(i.targetReportedAt) && isRevision(i.coverageStart) && i.coverageEnd === request.to && isIso(i.coverageStartReportedAt) && isIso(i.coverageEndReportedAt) && after, 'The change digest has unreadable coverage.');
    check((i.coverageStart as number) >= (request.after ?? request.to) && (i.coverageStart as number) <= request.to, 'The change digest covers revisions outside its interval.');
  }
  if (availability === 'initial') check(request.after === null && v.complete && !before && !scope && !v.tasks.length && FACETS.every((f) => events[f] === 0), 'An initial digest has comparison data.');
  if (availability === 'comparison') check(request.after !== null && !!before && !!scope && (!v.complete || i.coverageStart === request.after), 'A comparison digest is missing its baseline.');
  if (availability === 'baseline-unavailable') check(request.after !== null && !before && !scope && !v.complete, 'A digest without its baseline claims endpoint counts.');
  check(v.tasks.length <= DIGEST_ROWS, 'The change digest has too many task rows.');
  const ids = new Set<string>();
  const low = target ? (i.coverageStart as number) : request.to;
  const tasks = v.tasks.map((t): DigestTask => {
    check(isRec(t) && isStr(t.id) && t.id.length > 0 && !ids.has(t.id) && isStr(t.title) && STATUSES.includes(t.status as ItemStatus) && typeof t.presentAtTarget === 'boolean', 'A change digest task row is unreadable.');
    ids.add(t.id);
    check(isRevision(t.latestRevision) && t.latestRevision > low && t.latestRevision <= request.to && isCount(t.omittedReferences) && Array.isArray(t.references) && t.references.length >= 1 && t.references.length <= DIGEST_REFERENCES, `Change digest task ${t.id} has unreadable references.`);
    const references = t.references.map((r): DigestReference => {
      check(isRec(r) && isRevision(r.from) && r.to === (r.from as number) + 1 && (r.from as number) >= low && (r.to as number) <= request.to && isIso(r.reportedAt) && Array.isArray(r.facets) && r.facets.length > 0 && r.facets.every((f) => FACETS.includes(f as DigestFacet)), `Change digest task ${t.id} has an unreadable recorded change.`);
      const factsBefore = digestFacts(r.before), factsAfter = digestFacts(r.after);
      check(factsBefore || factsAfter, `Change digest task ${t.id} has a recorded change without facts.`);
      return { from: r.from as number, to: r.to as number, reportedAt: r.reportedAt as string, facets: [...r.facets] as DigestFacet[], before: factsBefore, after: factsAfter };
    });
    return { id: t.id, title: t.title, status: t.status as ItemStatus, presentAtTarget: t.presentAtTarget, latestRevision: t.latestRevision, occurrences: digestEvents(t.occurrences), references, omittedReferences: t.omittedReferences };
  });
  check(typeof details.omittedTasks === 'boolean' && (details.omittedTaskCount === null || isCount(details.omittedTaskCount)) && typeof details.truncated === 'boolean', 'The change digest has unreadable detail limits.');
  check(isCount(work.intervalSnapshots) && isCount(work.baselineLookups) && isCount(work.inputBytes), 'The change digest has unreadable work counters.');
  return {
    protocolVersion: 2, schemaVersion: 2, storeId: request.storeId, sourceBinding: { sourceId: b.sourceId as string | null, verified: b.verified as boolean },
    source: request.source, plan: request.plan, cleanup: { state: c.state as 'visible' | 'archived', revision: request.cleanupRev },
    interval: {
      after: request.after, to: request.to, targetLifecycle: target ? lifecycle(i.targetLifecycle) : null, targetReportedAt: target ? i.targetReportedAt as string : null,
      latestRevision: i.latestRevision, currentLifecycle: lifecycle(i.currentLifecycle), coverageStart: target ? i.coverageStart as number : null, coverageEnd: target ? request.to : null,
      coverageStartReportedAt: target ? i.coverageStartReportedAt as string : null, coverageEndReportedAt: target ? i.coverageEndReportedAt as string : null,
    },
    availability, complete: v.complete, reasons: [...v.reasons] as DigestReason[], validTarget: v.validTarget,
    counts: { before, after, scope }, summary: { unit: 'transitions', events }, tasks,
    details: { omittedTasks: details.omittedTasks, omittedTaskCount: details.omittedTaskCount as number | null, truncated: details.truncated },
    work: { intervalSnapshots: work.intervalSnapshots, baselineLookups: work.baselineLookups, inputBytes: work.inputBytes },
  };
}

const WIRE_LIFECYCLE: Record<Lifecycle, string> = { active: 'active', completed: 'finished', cancelled: 'cancelled', failed: 'failed' };
const GAPS: readonly SearchGap[] = ['invalid-snapshot', 'oversized-snapshot', 'invalid-membership', 'oversized-membership'];
const SEARCH_HITS = 50;
const SEARCH_ANCESTORS = 8;
const SEARCH_STATE_KEYS = 50;
const isHash = (v: unknown): v is string => isStr(v) && /^[0-9a-f]{64}$/.test(v);

/** GET /v1/search query: exactly the frozen fields. A continuation repeats every other field unchanged. */
export const searchQuery = (r: SearchRequest) => query({ q: r.q, source: r.source, session: r.session, lifecycle: r.lifecycle ? WIRE_LIFECYCLE[r.lifecycle] : null, status: r.status, archived: r.archived, limit: r.limit, cursor: r.cursor });
/** GET /v1/search-state query: the store this view reads and 1–50 distinct keys. */
export const searchStateQuery = (storeId: string, keys: SearchKeyView[]) => query({ storeId, keys: JSON.stringify(keys.map((k) => ({ source: k.source, plan: k.plan }))) });

function searchIdentity(v: Rec) {
  versions(v);
  check(v.planTaskSearch === 1, 'The search reply has another contract revision.');
  const b = v.sourceBinding;
  check(isStr(v.storeId) && isRec(b) && (b.sourceId === null || isStr(b.sourceId)) && typeof b.verified === 'boolean', 'The search reply has no store identity.');
  return { storeId: v.storeId, binding: { sourceId: b.sourceId as string | null, verified: b.verified as boolean } };
}

function parseSearchPlan(v: unknown): SearchPlanView {
  check(isRec(v) && isStr(v.id) && isStr(v.sourceId) && isStr(v.title) && isStr(v.sessionId), 'A search result has no plan identity.');
  check(isInt(v.revision) && v.revision >= 1 && isInt(v.structuralRevision) && isStr(v.reportedAt) && isStr(v.directory), `Search plan ${v.id} has no revision, time or location.`);
  const lifecycle = LIFECYCLES[String(v.lifecycle)];
  check(lifecycle, `Search plan ${v.id} has an unknown lifecycle.`);
  const c = v.cleanup;
  check(isRec(c) && (c.state === 'visible' || c.state === 'archived') && isInt(c.revision) && c.revision >= 0 && typeof v.sourceVerified === 'boolean', `Search plan ${v.id} has unreadable cleanup or source metadata.`);
  const counts = parseCounts(v.counts);
  check(counts.done >= 0 && counts.remaining >= 0 && counts.skipped >= 0 && counts.done + counts.remaining === counts.total, `Search plan ${v.id} has inconsistent counts.`);
  return {
    key: `${v.sourceId}/${v.id}`, id: v.id, sourceId: v.sourceId, title: v.title, ownerSessionId: v.sessionId,
    revision: v.revision, structuralRevision: v.structuralRevision, lifecycle, reportedAt: v.reportedAt,
    directory: v.directory, projectId: optStr(v.projectId), counts,
    cleanup: { state: c.state as 'visible' | 'archived', revision: c.revision as number }, sourceVerified: v.sourceVerified,
  };
}

function parseSearchHit(v: unknown, r: SearchRequest): SearchHitView {
  check(isRec(v) && typeof v.planMatched === 'boolean' && typeof v.continued === 'boolean' && Array.isArray(v.ancestors) && isCount(v.omittedAncestors), 'A search result is unreadable.');
  const plan = parseSearchPlan(v.plan);
  const t = v.task;
  check(t === null || (isRec(t) && isStr(t.id) && t.id.length > 0 && isStr(t.title) && STATUSES.includes(t.status as ItemStatus)), `Search result in ${plan.id} has an unreadable task.`);
  // A plan-only hit exists only for the plan's own match without a task-status constraint.
  check(t !== null || (v.planMatched && !r.status), `Search result in ${plan.id} is neither a task nor a plan match.`);
  check(v.ancestors.length <= SEARCH_ANCESTORS && v.ancestors.every((a) => isRec(a) && isStr(a.id) && isStr(a.title)), `Search result in ${plan.id} has unreadable context.`);
  const k = v.classified;
  check(k === null || (isRec(k) && k.matchedPlans === 1 && isCount(k.matchingTasks) && !v.continued), `Search result in ${plan.id} has an unreadable count.`);
  // Every chosen backend filter precedes emission; a reply outside them is not this search.
  check((r.archived === 'only') === (plan.cleanup.state === 'archived'), `Search result ${plan.id} is outside the chosen archive mode.`);
  check((!r.source || plan.sourceId === r.source) && (!r.lifecycle || plan.lifecycle === r.lifecycle) && (!r.status || (t as Rec | null)?.status === r.status), `Search result ${plan.id} is outside the chosen filters.`);
  return {
    plan, planMatched: v.planMatched,
    task: t === null ? null : { id: (t as Rec).id as string, title: (t as Rec).title as string, status: (t as Rec).status as ItemStatus },
    ancestors: (v.ancestors as Rec[]).map((a) => ({ id: a.id as string, title: a.title as string })), omittedAncestors: v.omittedAncestors,
    continued: v.continued, classified: k === null ? null : { matchedPlans: 1, matchingTasks: (k as Rec).matchingTasks as number },
  };
}

/**
 * GET /v1/search: one bounded window. `expect` pins a continuation to the traversal that issued its
 * cursor (store, binding, criteria fingerprint); anything else throws, so a window is never joined
 * to another traversal. The window's own counts must equal its per-plan deltas (never totals).
 */
export function parseSearchWindow(body: string, request: SearchRequest, expect: { storeId: string; binding: { sourceId: string | null; verified: boolean }; fingerprint: string | null }): SearchWindowView {
  const v: unknown = JSON.parse(body);
  check(isRec(v), 'Search reply is not an object.');
  const id = searchIdentity(v);
  check(id.storeId === expect.storeId && id.binding.sourceId === expect.binding.sourceId && id.binding.verified === expect.binding.verified, 'The search answered for another store or binding.');
  check(isHash(v.fingerprint) && (expect.fingerprint === null || v.fingerprint === expect.fingerprint), 'The search answered for other criteria.');
  check(Array.isArray(v.hits) && v.hits.length <= Math.min(request.limit, SEARCH_HITS), 'The search reply has too many results.');
  const hits = v.hits.map((h) => parseSearchHit(h, request));
  const counts = v.counts;
  check(isRec(counts) && isCount(counts.matchedPlans) && isCount(counts.matchingTasks), 'The search reply has unreadable counts.');
  const sum = hits.reduce((s, h) => (h.classified ? { plans: s.plans + 1, tasks: s.tasks + h.classified.matchingTasks } : s), { plans: 0, tasks: 0 });
  check(sum.plans === counts.matchedPlans && sum.tasks === counts.matchingTasks, 'The search reply counts disagree with its results.');
  check((v.nextCursor === null || (isStr(v.nextCursor) && v.nextCursor.length > 0 && v.nextCursor.length <= 4096)) && typeof v.exhausted === 'boolean' && v.exhausted === (v.nextCursor === null), 'The search reply has an unreadable continuation.');
  const c = v.coverage;
  check(isRec(c) && c.kind === 'recorded-current' && c.asSearched === true && typeof c.gapped === 'boolean' && isCount(c.skippedRecords) && Array.isArray(c.reasons) && c.reasons.every((r) => GAPS.includes(r as SearchGap)), 'The search reply has unreadable coverage.');
  check(c.gapped || c.skippedRecords === 0, 'The search reply skipped records without a gap.');
  check(isRec(v.work), 'The search reply has no work counters.');
  return { ...id, fingerprint: v.fingerprint, hits, nextCursor: v.nextCursor as string | null, exhausted: v.exhausted, coverage: { gapped: c.gapped, skippedRecords: c.skippedRecords, reasons: [...new Set(c.reasons as SearchGap[])] } };
}

/** GET /v1/search-state: exactly the requested keys, in order, for the requested store. */
export function parseSearchState(body: string, storeId: string, keys: SearchKeyView[], relations = false): SearchStateView {
  const v: unknown = JSON.parse(body);
  check(isRec(v), 'Search freshness reply is not an object.');
  const id = searchIdentity(v);
  check(id.storeId === storeId, 'The search freshness read answered for another store.');
  check(typeof v.captureEnabled === 'boolean', 'The search freshness read has unreadable capture state.');
  check(keys.length >= 1 && keys.length <= SEARCH_STATE_KEYS && Array.isArray(v.data) && v.data.length === keys.length, 'The search freshness read answered for other plans.');
  const data = v.data.map((row, i) => {
    const c = isRec(row) ? row.cleanup : null;
    check(isRec(row) && row.source === keys[i].source && row.plan === keys[i].plan && typeof row.exists === 'boolean', 'The search freshness read answered for other plans.');
    check(isRec(c) && (c.state === 'visible' || c.state === 'archived' || c.state === 'deleted') && isCount(c.revision), 'The search freshness read has unreadable cleanup metadata.');
    check(row.exists ? isRevision(row.revision) && c.state !== 'deleted' : row.revision === null || isRevision(row.revision), 'The search freshness read has an unreadable revision.');
    const turnObservation = row.exists && c.state === 'visible' ? parseTurnObservation(row.turnObservation, { storeId: id.storeId, binding: id.binding, source: keys[i].source, plan: keys[i].plan, revision: row.revision as number | null, cleanupRev: c.revision as number }) : undefined;
    return { source: keys[i].source, plan: keys[i].plan, exists: row.exists, revision: row.revision as number | null, cleanup: { state: c.state as 'visible' | 'archived' | 'deleted', revision: c.revision as number }, ...(turnObservation ? { turnObservation } : {}) };
  });
  const first = data[0];
  const planRelations = id.binding.verified && first.exists && first.revision !== null
    ? readPlanRelations(v.planRelations, { source: first.source, plan: first.plan, revision: first.revision, cleanupRev: first.cleanup.revision }) : null;
  return { ...id, captureEnabled: v.captureEnabled, data, ...(relations ? { planRelations } : {}) };
}

/** GET /v1/setup and POST /v1/setup/<action> replies. */
export function parseSetup(body: string): SetupView {
  const v: unknown = JSON.parse(body);
  check(isRec(v) && typeof v.configured === 'boolean' && typeof v.installed === 'boolean' && typeof v.separateLifecycle === 'boolean', 'Setup reply is unreadable.');
  const d = isRec(v.delivery) ? v.delivery : null;
  const managed = d?.kind === 'managed' && d.revision === 1 && v.separateLifecycle === false
    && ['unconfigured','configured','invalid'].includes(d.configuration as string)
    && ['none','available','conflict','unavailable','pending','complete'].includes(d.migration as string)
    && ['unknown','not-observed','matching','different'].includes(d.observation as string)
    && d.mode === 'unknown' && (d.expectedVersion === null || isStr(d.expectedVersion));
  const review = managed && isRec(d.review) && isStr(d.review.expected) && /^[a-f0-9]{64}$/.test(d.review.expected)
    && isRec(d.review.targets) && isStr(d.review.targets.configRoot) && isStr(d.review.targets.dataRoot) && isStr(d.review.targets.storeRoot)
    && (d.review.storeId === null || isStr(d.review.storeId)) && (d.review.sourceId === null || isStr(d.review.sourceId)) ? d.review : null;
  // Step migration is negotiated only by the literal capability. Its embedded progress is parsed
  // strictly: present-but-unreadable or progress without the capability fails the whole read.
  const steps = managed && d.managedMigrationSteps === 1;
  const hasProgress = managed && Object.hasOwn(d, 'migrationProgress');
  const progress = hasProgress ? parseManagedStepProgress(d.migrationProgress) : undefined;
  check(!hasProgress || (steps && !!progress), 'Setup migration progress is unreadable.');
  // Fresh steps are a separate literal capability with their own version-2 progress, read the same way.
  // One journal location holds one operation, so both projections at once are unreadable too.
  const fresh = managed && d.managedFreshSteps === 1;
  const hasFreshProgress = managed && Object.hasOwn(d, 'freshProgress');
  const freshProgress = hasFreshProgress ? parseManagedFreshStepProgress(d.freshProgress) : undefined;
  check(!hasFreshProgress || (fresh && !!freshProgress), 'Setup fresh progress is unreadable.');
  check(!(hasProgress && hasFreshProgress), 'Setup progress is ambiguous.');
  const defaultStoreRoot = fresh && !v.configured && d.configuration === 'unconfigured' && d.migration === 'none'
    && !hasProgress && !hasFreshProgress && !review && isStr(d.defaultStoreRoot)
    && d.defaultStoreRoot.length <= 4096 && /^(?:\/|[A-Za-z]:[\\/])/.test(d.defaultStoreRoot) && !d.defaultStoreRoot.includes('\0')
    ? d.defaultStoreRoot : null;
  const t = isRec(v.targets) && isStr(v.targets.configRoot) && isStr(v.targets.dataRoot) && isStr(v.targets.storeRoot)
    ? { configRoot: v.targets.configRoot, dataRoot: v.targets.dataRoot, storeRoot: v.targets.storeRoot } : null;
  const r = isRec(v.recovery) ? v.recovery : null;
  // Prefill hints are advisory: a malformed field reads as unknown, never as a failed setup reply,
  // and a configured reply's hints are ignored (configured targets take precedence).
  const hint = (x: unknown) => (isRec(x) && isStr(x.value) && x.value.length > 0 && x.value.length <= 4096 && (x.state === 'resolved' || x.state === 'candidate') ? { value: x.value, state: x.state } as const : null);
  const s = !v.configured && isRec(v.suggestions) ? v.suggestions : null;
  // The bundled-companion comparison is a claim, so anything doubtful reads as no comparison: a
  // malformed object, or one on a reply that is not configured, verified and installed with a version.
  const u = isRec(v.update) ? v.update : null;
  const semver = (x: unknown): x is string => isStr(x) && /^[0-9A-Za-z.+-]{1,64}$/.test(x);
  const update = u && v.configured && v.verified === true && v.installed && optStr(v.version)
    && (u.state === 'current' || u.state === 'available' || u.state === 'newer-installed') && semver(u.candidateVersion)
    ? { state: u.state, candidateVersion: u.candidateVersion, rootVersion: semver(u.rootVersion) ? u.rootVersion : null } as const : null;
  return {
    ...(managed ? { delivery: { kind:'managed', revision:1, configuration:d.configuration, migration:d.migration, observation:d.observation, mode:'unknown', expectedVersion:d.expectedVersion, ...(review ? {review} : {}), ...(steps ? {managedMigrationSteps:1} : {}), ...(progress ? {migrationProgress:progress} : {}), ...(fresh ? {managedFreshSteps:1} : {}), ...(freshProgress ? {freshProgress} : {}), ...(defaultStoreRoot ? {defaultStoreRoot} : {}), ...(d.planKind==='fresh'?{planKind:'fresh'}:{}) } as SetupView['delivery'] } : {}),
    ...(parseLastAction(body) ? { lastAction: parseLastAction(body) } : {}),
    configured: v.configured, verified: v.verified === true, installed: v.installed,
    ...(isRec(v.reportingIdentity) && isStr(v.reportingIdentity.storeId) && /^[A-Za-z0-9_.:-]{1,80}$/.test(v.reportingIdentity.storeId) && isStr(v.reportingIdentity.sourceId) && /^[A-Za-z0-9_.:-]{1,80}$/.test(v.reportingIdentity.sourceId) && typeof v.reportingIdentity.verified === 'boolean' ? { reportingIdentity: { storeId:v.reportingIdentity.storeId,sourceId:v.reportingIdentity.sourceId,verified:v.reportingIdentity.verified } } : {}),
    captureEnabled: typeof v.captureEnabled === 'boolean' ? v.captureEnabled : null,
    targets: t, version: optStr(v.version) ?? null, activation: String(v.activation ?? 'unknown'),
    historyRetained: v.historyRetained === true, diagnostics: Array.isArray(v.diagnostics) ? v.diagnostics.filter(isStr) : [],
    recovery: r ? { stagedPackages: Number(r.stagedPackages) || 0, stagedActivations: Number(r.stagedActivations) || 0, stagedReleases: Number(r.stagedReleases) || 0 } : null,
    action: optStr(v.action),
    ...(s ? { suggestions: { configRoot: hint(s.configRoot), dataRoot: hint(s.dataRoot), storeRoot: hint(s.storeRoot) } } : {}),
    ...(update ? { update } : {}),
  };
}

/** Setup request body: only these keys, all three roots or none (docs/contracts.md). */
export function setupBody(targets: { configRoot: string; dataRoot: string; storeRoot: string } | null, confirmed: boolean) {
  return JSON.stringify({ ...(targets ? { configRoot: targets.configRoot, dataRoot: targets.dataRoot, storeRoot: targets.storeRoot } : {}), ...(confirmed ? { confirmed: true } : {}) });
}

export type CleanupAction = 'archive' | 'restore' | 'delete';
export interface CleanupRequest { storeId: string; source: string; plan: string; rev: number; cleanupRev: number; oid: string; active?: true }
export function cleanupBody(request: CleanupRequest, action: CleanupAction) {
  const { storeId, source, plan, rev, cleanupRev, oid } = request;
  return JSON.stringify({ storeId, source, plan, rev, cleanupRev, oid, ...(action !== 'restore' && request.active === true ? { active: true } : {}), ...(action === 'delete' ? { confirmed: true } : {}) });
}
export function parseCleanupReceipt(body: string, request: CleanupRequest, action: CleanupAction) {
  const v: unknown = JSON.parse(body);
  const state = action === 'archive' ? 'archived' : action === 'restore' ? 'visible' : 'deleted';
  check(isRec(v) && v.storeId === request.storeId && v.source === request.source && v.plan === request.plan && v.oid === request.oid && isRec(v.cleanup) && v.cleanup.state === state && v.cleanup.revision === request.cleanupRev + 1, 'The cleanup receipt does not match this action.');
  return { state, revision: request.cleanupRev + 1 };
}

export function parseUserCancelReceipt(body: string, request: UserCancelRequest, structuralRev: number): UserCancelReceipt {
  check(body.length <= PLAN_USER_CANCEL_MAX_BYTES && new TextEncoder().encode(body).length <= PLAN_USER_CANCEL_MAX_BYTES, 'The cancellation receipt is too large.');
  const v: unknown = JSON.parse(body);
  check(isRec(v) && v.storeId === request.storeId && v.source === request.source && v.plan === request.plan &&
    v.oid === request.oid && isInt(v.rev) && v.rev === request.rev + 1 && v.structuralRev === structuralRev &&
    v.lifecycle === 'cancelled' && v.actor === 'user' && isoInstant(v.reportedAt) &&
    isRec(v.sourceBinding) && v.sourceBinding.sourceId === request.binding.sourceId && v.sourceBinding.verified === request.binding.verified,
  'The cancellation receipt does not match this action.');
  return { storeId: request.storeId, source: request.source, plan: request.plan, oid: request.oid,
    sourceBinding: { ...request.binding }, rev: v.rev, structuralRev, actor: 'user', lifecycle: 'cancelled', reportedAt: v.reportedAt };
}

/**
 * Sub-agent runs revision 1 (docs/contracts.md): a bounded, identity-checked read. Ran, Claimed and
 * Accepted stay separate facts; none of them is task-report authority.
 */
export const RUN_ROUTES = { read: '/v1/subagent-runs', reconcile: '/v1/subagent-runs/reconcile', dismissLoss: '/v1/subagent-runs/dismiss-loss' } as const;
/** Mirrors RUN_LIMITS (shared/subagent-runs.ts) without importing its storage code into a guest. */
export const RUN_READ_LIMITS = { page: 50, responseBytes: 262144, cursorBytes: 4096, text: 200, token: 80 } as const;
export function runQuery(r: RunRequest, cursor?: string) {
  return query({ storeId: r.storeId, binding: JSON.stringify(r.binding), source: r.source, root: r.root, plan: r.plan, cleanupRev: r.plan === undefined ? undefined : r.cleanupRev, view: r.view, cursor })!;
}
export function reconcileBody(r: ReconcileRequest) {
  return JSON.stringify({ storeId: r.storeId, binding: { sourceId: r.binding.sourceId, verified: r.binding.verified }, source: r.source, root: r.root, ...(r.token ? { token: r.token } : {}) });
}
const RUN_STATES = ['unknown', 'running', 'succeeded', 'failed', 'interrupted'];
const DISPATCH_STATES = ['pending', 'returned', 'failed-unconfirmed', 'unconfirmed', 'historical'];
const RECOVERY_STATES = ['not-requested', 'pending', 'running', 'complete', 'partial', 'failed', 'unavailable'];
const COVERAGE_REASONS = ['legacy-unavailable', 'history-not-reconciled', 'partial-history', 'capture-loss', 'traversal-limit'];
const runTime = (v: unknown): v is number => isInt(v) && v >= 0;
/** Notice age is evaluated against service time, never the browser clock. */
function runCapture(cap: unknown, format: unknown, available: boolean, readAt: number): asserts cap is RunRead['capture'] {
  check(isRec(cap) && typeof cap.enabled === 'boolean' && cap.state === (available ? 'last-known' : 'unavailable') && typeof cap.loss === 'boolean', 'Unreadable capture state.');
  check(available ? format === 1 || format === 2 : format === null, 'Unreadable run format.');
  if (format !== 2) { check(cap.lossNotice === undefined, 'Unexpected recording-gap metadata.'); return; }
  const n = cap.lossNotice;
  check(isRec(n) && runTime(n.sequence) && runTime(n.dismissedThrough) && n.dismissedThrough <= n.sequence && typeof n.attention === 'boolean', 'Unreadable recording-gap metadata.');
  check(n.sequence === 0 ? n.lastLossAt === null && n.dismissedThrough === 0 : cap.loss && runTime(n.lastLossAt) && n.lastLossAt <= 8_640_000_000_000_000, 'Contradictory recording-gap state.');
  const attention = cap.loss && n.lastLossAt !== null && Math.max(0, readAt - (n.lastLossAt as number)) < 86_400_000 && n.sequence > n.dismissedThrough;
  check(n.attention === attention, 'Contradictory recording-gap attention.');
}
export function dismissLossBody(r: DismissLossRequest) {
  check(runTime(r.observedLossSequence) && r.observedLossSequence > 0, 'Invalid recording-gap fence.');
  return JSON.stringify({ storeId: r.storeId, binding: { sourceId: r.binding.sourceId, verified: r.binding.verified }, source: r.source, root: r.root, observedLossSequence: r.observedLossSequence });
}
export function parseDismissLossReply(body: string, r: DismissLossRequest): DismissLossReply {
  check(body.length <= RUN_READ_LIMITS.responseBytes && new TextEncoder().encode(body).length <= RUN_READ_LIMITS.responseBytes, 'The recording-gap reply exceeds its limit.');
  const v: unknown = JSON.parse(body); check(isRec(v), 'Unreadable recording-gap reply.'); versions(v);
  const b = v.sourceBinding;
  check(v.storeId === r.storeId && v.source === r.source && v.root === r.root && isRec(b) && b.sourceId === r.binding.sourceId && b.verified === r.binding.verified, 'The recording-gap identity changed.');
  check(v.runFormat === 2 && runTime(v.revision) && runTime(v.readAt) && v.acknowledgedLossSequence === r.observedLossSequence && typeof v.coalesced === 'boolean', 'Unreadable recording-gap acknowledgement.');
  runCapture(v.capture, v.runFormat, true, v.readAt);
  check(v.capture.lossNotice!.dismissedThrough >= r.observedLossSequence, 'The recording gap was not acknowledged.');
  check(v.coalesced || v.capture.lossNotice!.sequence === r.observedLossSequence && v.capture.lossNotice!.dismissedThrough === r.observedLossSequence, 'Contradictory recording-gap acknowledgement.');
  return v as unknown as DismissLossReply;
}
const runText = (v: unknown, max: number = RUN_READ_LIMITS.text) => v === null || (isStr(v) && v.length <= max);
function runRow(v: unknown): RunRow {
  check(isRec(v) && isStr(v.id) && identifier(v.id) && (v.kind === 'dispatch' || v.kind === 'historical-session') && isStr(v.source) && isStr(v.parentSessionId) && identifier(v.parentSessionId)
    && (v.childSessionId === null || isStr(v.childSessionId) && identifier(v.childSessionId)) && [null, 'subagent', 'task'].includes(v.tool as null)
    && runText(v.agent, RUN_READ_LIMITS.token) && runText(v.description), 'Unreadable sub-agent run.');
  const d = v.dispatch, p = v.planContext, r = v.ran, c = v.claimed, a = v.accepted;
  check(d === null || isRec(d) && isStr(d.messageId) && isStr(d.callId) && runTime(d.at), 'Unreadable dispatch.');
  check(p === null || isRec(p) && isStr(p.plan) && identifier(p.plan) && runTime(p.revision) && runTime(p.observedAt), 'Unreadable plan context.');
  check(isRec(r) && RUN_STATES.includes(String(r.state)) && DISPATCH_STATES.includes(String(r.dispatchState)) && (r.startedAt === null || runTime(r.startedAt)) && (r.endedAt === null || runTime(r.endedAt)) && runTime(r.updatedAt)
    && ['dispatch', 'native-event', 'native-session'].includes(String(r.provenance)) && runText(r.errorType, RUN_READ_LIMITS.token) && [null, 'user', 'shutdown', 'superseded', 'inactivity', 'unknown'].includes(r.interruptionReason as null), 'Unreadable run state.');
  check(c === null || isRec(c) && isStr(c.oid) && ['done', 'partial', 'blocked'].includes(String(c.outcome)) && isStr(c.summary) && c.summary.length <= RUN_READ_LIMITS.text && runTime(c.reportedAt) && isStr(c.sessionId) && ['execution', 'session-only'].includes(String(c.association)), 'Unreadable child claim.');
  check(a === null || isRec(a) && isStr(a.plan) && runTime(a.revision) && Array.isArray(a.items) && a.items.length <= RUN_READ_LIMITS.page && a.items.every((i) => isRec(i) && isStr(i.id) && STATUSES.includes(i.status as ItemStatus)) && runTime(a.omittedItems), 'Unreadable accepted task facts.');
  // The service's per-child latest mark (full retained scope). Absent from older services: left
  // absent, and the roster then withholds per-child refinements. Never true on a childless row.
  check(v.latestForChild === undefined || typeof v.latestForChild === 'boolean' && (v.childSessionId !== null || v.latestForChild === false), 'Unreadable latest-run mark.');
  // An open run that a later record of the child replaces. Older services send no mark: the run stays as recorded.
  check(v.superseded === undefined || typeof v.superseded === 'boolean' && (!v.superseded || r.state === 'running' && v.childSessionId !== null && v.latestForChild !== true), 'Unreadable replaced-run mark.');
  return v as unknown as RunRow;
}
export function parseRunRead(body: string, r: RunRequest): RunRead {
  check(body.length <= RUN_READ_LIMITS.responseBytes && new TextEncoder().encode(body).length <= RUN_READ_LIMITS.responseBytes, 'The sub-agent run reply exceeds its limit.');
  const v: unknown = JSON.parse(body); check(isRec(v), 'Unreadable sub-agent run reply.'); versions(v);
  const b = v.sourceBinding;
  check(v.storeId === r.storeId && v.source === r.source && v.root === r.root && v.plan === (r.plan ?? null) && v.cleanupRev === (r.plan === undefined ? null : r.cleanupRev ?? null) && v.view === (r.view ?? 'useful')
    && isRec(b) && b.sourceId === r.binding.sourceId && b.verified === r.binding.verified, 'The sub-agent run reading identity changed.');
  check(['ready', 'unavailable'].includes(String(v.availability)) && (v.subagentRuns === 1) === (v.availability === 'ready') && runTime(v.readAt) && runTime(v.revision), 'Unreadable sub-agent run availability.');
  const cap = v.capture, rec = v.recovery, counts = v.counts, cov = v.coverage;
  runCapture(cap, v.runFormat, v.availability === 'ready', v.readAt as number);
  check(isRec(rec) && RECOVERY_STATES.includes(String(rec.state)) && [null, 'budget', 'capture-disabled', 'capture-unavailable'].includes(rec.reason as null) && (rec.token === null || isStr(rec.token) && identifier(rec.token)), 'Unreadable recovery state.');
  check(isRec(counts) && ['children', 'runs', 'historicalSessions', 'running', 'succeeded', 'failed', 'interrupted', 'unknown'].every((k) => runTime(counts[k])), 'Unreadable run counts.');
  check(isRec(cov) && cov.scope === 'retained' && typeof cov.complete === 'boolean' && Array.isArray(cov.reasons) && cov.reasons.every((x) => COVERAGE_REASONS.includes(String(x))) && cov.complete === (cov.reasons.length === 0), 'Unreadable run coverage.');
  check(cap.loss === cov.reasons.includes('capture-loss'), 'Contradictory recording-gap coverage.');
  check(Array.isArray(v.data) && v.data.length <= RUN_READ_LIMITS.page && (v.nextCursor === null || isStr(v.nextCursor) && v.nextCursor.length > 0 && v.nextCursor.length <= RUN_READ_LIMITS.cursorBytes), 'Unreadable run page.');
  const data = v.data.map(runRow);
  check(new Set(data.map((x) => x.id)).size === data.length && data.every((x) => x.source === r.source), 'A run row does not belong to this reading.');
  return { ...(v as unknown as RunRead), data };
}
export function planGraphQuery(r: PlanGraphRequest): Record<string, string> {
  check(identifier(r.storeId) && identifier(r.source) && identifier(r.plan) && graphInteger(r.revision, 1) && graphInteger(r.cleanupRev), 'Invalid graph request identity.');
  check(isRec(r.binding) && Object.keys(r.binding).length === 2 && (r.binding.sourceId === null || identifier(r.binding.sourceId)) && typeof r.binding.verified === 'boolean', 'Invalid graph service binding.');
  const q = { storeId: r.storeId, binding: JSON.stringify(r.binding), source: r.source, plan: r.plan, revision: String(r.revision), cleanupRev: String(r.cleanupRev) };
  check(new TextEncoder().encode(q.binding).length <= 256 && new TextEncoder().encode('?' + new URLSearchParams(q)).length <= GRAPH_LIMITS.queryBytes, 'Graph query exceeds its limit.');
  return q;
}

/** Strict complete graph parser. No partial prefix survives a validation failure. */
export function parsePlanGraph(body: string, r: PlanGraphRequest): PlanGraphRead {
  planGraphQuery(r);
  check(body.length <= LIMITS.responseBytes && new TextEncoder().encode(body).length <= LIMITS.responseBytes, 'Graph reply exceeds its limit.');
  const v: unknown = JSON.parse(body); check(isRec(v), 'Unreadable graph reply.'); versions(v);
  check(Object.keys(v).length === 13 && Object.keys(v).every(k => ['protocolVersion','schemaVersion','planGraph','storeId','sourceBinding','source','plan','revision','structuralRevision','cleanup','complete','itemCount','items'].includes(k)), 'Unexpected graph reply fields.');
  const b = v.sourceBinding, c = v.cleanup;
  check(v.planGraph === 1 && v.storeId === r.storeId && v.source === r.source && v.plan === r.plan && v.revision === r.revision && graphInteger(v.revision, 1)
    && isRec(b) && Object.keys(b).length === 2 && b.sourceId === r.binding.sourceId && b.verified === r.binding.verified, 'Graph reading identity changed.');
  check(graphInteger(v.structuralRevision, 1) && v.structuralRevision <= v.revision && isRec(c) && Object.keys(c).length === 2 && (c.state === 'visible' || c.state === 'archived') && c.revision === r.cleanupRev && graphInteger(c.revision), 'Invalid graph revision or cleanup.');
  check(v.complete === true && graphInteger(v.itemCount) && Array.isArray(v.items) && v.itemCount === v.items.length, 'Incomplete graph reply.');
  let items; try { items = graphItems(v.items, true); } catch { throw new ContractError('Invalid graph items.'); }
  return { ...(v as unknown as PlanGraphRead), sourceBinding: { ...b } as PlanGraphRead['sourceBinding'], cleanup: { ...c } as PlanGraphRead['cleanup'], items };
}

// ---------------------------------------------------------------------------------------------
// OpenSpec change reading (shared/openspec.ts): four POST routes, one strict parser each.
// Each parser rebuilds the reply field by field: unknown fields are ignored (never copied on),
// a malformed or self-contradicting reply is refused whole, and every incomplete mark, gap,
// continuation and lower bound the service sent is kept. A reply is also checked against the
// request that asked for it, so a late or foreign reply cannot pass for this one.
// ---------------------------------------------------------------------------------------------

const OS_CURSOR_CHARS = 4096;
const OS_DOCUMENT_ID = /^[\x21-\x7e]{1,128}$/;
const OS_MAX_STORES = 256;
const OS_MAX_GAPS = 256;
const OS_MAX_PLANS = 256;
/** Documents also list the entries that are not written or not read, so a change may list more than its file bound. */
const OS_MAX_DOCUMENTS = OPENSPEC_LIMITS.filesPerChange * 2;
/** The reply byte check is the real bound; these only stop an absurd list early. An artifact graph is far smaller than a task list. */
const OS_MAX_ARTIFACTS = OPENSPEC_LIMITS.tasksPerChange;
/** One linked plan may carry a plan's worth of tasks, and several plans may be linked. */
const OS_MAX_EVIDENCE = OS_MAX_PLANS * LIMITS.planItems;
const WIRE_LIFECYCLES: readonly string[] = ['active', 'finished', 'cancelled', 'failed'];
const OS_COMPLETE_FORBIDS: readonly string[] = [...INCOMPLETE_REASONS, 'conflict'];

const osText = (v: unknown, cap: number): v is string => isStr(v) && v.length <= cap && !v.includes('\0');
const osCursor = (v: unknown): v is string => isStr(v) && v.length > 0 && v.length <= OS_CURSOR_CHARS && !v.includes('\0');

export function openSpecEnabled(health: { readonly openspecChanges?: unknown } | null | undefined): boolean {
  return health?.openspecChanges === OPENSPEC_FLAG_REVISION;
}

// --- requests ---------------------------------------------------------------------------------

function osDirectory(directory: unknown): string {
  check(isStr(directory) && directory.length > 0 && directory.length <= OPENSPEC_LIMITS.directoryChars && !directory.includes('\0') && isAbsolutePathText(directory), 'An OpenSpec request needs an absolute directory.');
  return directory;
}

function osIdentityWire(identity: unknown): ChangeIdentity {
  check(isChangeIdentity(identity), 'An OpenSpec request names an unusable change.');
  return { origin: identity.origin.kind === 'store' ? { kind: 'store', storeId: identity.origin.storeId } : { kind: 'worktree' }, name: identity.name, archive: identity.archive };
}

function osSend(body: Rec): string {
  const text = JSON.stringify(body);
  check(new TextEncoder().encode(text).length <= LIMITS.requestBytes, 'An OpenSpec request exceeds the request limit.');
  return text;
}

/** Bodies carry the directory, so they are POST bodies only; none of it ever reaches a query. Optional keys are omitted, never null. */
export function openSpecChangesBody(r: ChangesRequest): string {
  check(r.store === undefined || isOpenSpecName(r.store), 'An OpenSpec request names an unusable store.');
  check(r.archived === undefined || typeof r.archived === 'boolean', 'An OpenSpec request has an unusable archived flag.');
  check(r.cursor === undefined || osCursor(r.cursor), 'An OpenSpec request has an unusable continuation.');
  check(r.named === undefined || (isEntryName(r.named) && r.archived === undefined && r.cursor === undefined), 'An OpenSpec request asks for an unusable name.');
  return osSend({
    directory: osDirectory(r.directory), ...(r.store !== undefined ? { store: r.store } : {}), ...(r.archived !== undefined ? { archived: r.archived } : {}),
    ...(r.cursor !== undefined ? { cursor: r.cursor } : {}), ...(r.named !== undefined ? { named: r.named } : {}),
  });
}

function osRootBinding(r: ChangeRequest): Rec {
  check(isRootToken(r.token), 'An OpenSpec request needs the root token of its list.');
  return { directory: osDirectory(r.directory), token: r.token, identity: osIdentityWire(r.identity) };
}

export const openSpecChangeBody = (r: ChangeRequest): string => osSend(osRootBinding(r));

export function openSpecDocumentBody(r: DocumentRequest): string {
  check(isStr(r.document) && OS_DOCUMENT_ID.test(r.document), 'An OpenSpec request names an unusable document.');
  check(r.cursor === undefined || osCursor(r.cursor), 'An OpenSpec request has an unusable continuation.');
  return osSend({ ...osRootBinding(r), document: r.document, ...(r.cursor !== undefined ? { cursor: r.cursor } : {}) });
}

export function openSpecEvidenceBody(r: EvidenceRequest): string {
  check(identifier(r.storeId) && isRec(r.binding) && (r.binding.sourceId === null || identifier(r.binding.sourceId)) && typeof r.binding.verified === 'boolean', 'An OpenSpec evidence request needs the observed store and binding.');
  return osSend({ ...osRootBinding(r), storeId: r.storeId, binding: { sourceId: r.binding.sourceId, verified: r.binding.verified } });
}

// --- reply parts ------------------------------------------------------------------------------

function osReply(body: string, what: string): Rec {
  check(body.length <= OPENSPEC_LIMITS.replyBytes && new TextEncoder().encode(body).length <= OPENSPEC_LIMITS.replyBytes, `The OpenSpec ${what} reply exceeds its budget.`);
  const v: unknown = JSON.parse(body);
  check(isRec(v), `The OpenSpec ${what} reply is not an object.`);
  return v;
}

const osList = (v: unknown, max: number, what: string): unknown[] => { check(Array.isArray(v) && v.length <= max, `The OpenSpec reply has an unreadable ${what} list.`); return v; };
const osBool = (v: unknown, what: string): boolean => { check(typeof v === 'boolean', `The OpenSpec reply has an unreadable ${what}.`); return v; };
const osCount = (v: unknown, what: string): number => { check(isInt(v) && v >= 0, `The OpenSpec reply has an unreadable ${what}.`); return v; };
const osReason = (v: unknown): ReasonCode => { check(isReasonCode(v), 'The OpenSpec reply has an unknown reason.'); return v; };
const osIncomplete = (v: unknown): IncompleteReason => { check((INCOMPLETE_REASONS as readonly unknown[]).includes(v), 'The OpenSpec reply has an unknown reason for a missing part.'); return v as IncompleteReason; };

function osCompleteness(v: unknown): Completeness {
  check(isRec(v), 'The OpenSpec reply has no completeness.');
  const complete = osBool(v.complete, 'completeness');
  const reasons = osList(v.reasons, OS_MAX_GAPS, 'reason').map(osReason);
  // Complete never rides with a reason that says something is missing; incomplete without a reason still keeps its mark.
  check(!complete || !reasons.some(r => OS_COMPLETE_FORBIDS.includes(r)), 'The OpenSpec reply is complete yet names a missing part.');
  return { complete, reasons };
}

function osGaps(v: unknown): Gap[] {
  return osList(v, OS_MAX_GAPS, 'gap').map((g): Gap => {
    check(isRec(g), 'The OpenSpec reply has an unreadable gap.');
    const reason = osReason(g.reason);
    if (g.file === undefined) return { reason };
    check(isRelativePath(g.file), 'The OpenSpec reply has an unreadable gap file.');
    return { reason, file: g.file };
  });
}

function osRoute(v: unknown): RouteInfo {
  check(isRec(v) && (v.kind === 'command' || v.kind === 'file') && typeof v.limitedToDefaultSchema === 'boolean', 'The OpenSpec reply has an unreadable route.');
  check(v.reason === null || (ROUTE_REASONS as readonly unknown[]).includes(v.reason), 'The OpenSpec reply has an unknown route reason.');
  check(v.version === null || isStr(v.version), 'The OpenSpec reply has an unreadable version.');
  const route: RouteInfo = { kind: v.kind, reason: v.reason as RouteReason | null, version: v.version, limitedToDefaultSchema: v.limitedToDefaultSchema as boolean };
  check(isValidRouteInfo(route), 'The OpenSpec reply has a route that contradicts itself.');
  return route;
}

function osIdentity(v: unknown): ChangeIdentity {
  check(isRec(v) && isRec(v.origin), 'The OpenSpec reply has an unreadable change identity.');
  const origin: ChangeIdentity['origin'] = v.origin.kind === 'store' && isStr(v.origin.storeId) ? { kind: 'store', storeId: v.origin.storeId } : { kind: 'worktree' };
  check(v.origin.kind === 'store' || v.origin.kind === 'worktree', 'The OpenSpec reply has an unreadable change origin.');
  const identity = { origin, name: v.name, archive: v.archive };
  check(isChangeIdentity(identity), 'The OpenSpec reply has an unusable change identity.');
  return identity;
}

function osArtifactCounts(v: unknown): ArtifactCounts {
  check(isRec(v), 'The OpenSpec reply has unreadable artifact counts.');
  const done = osCount(v.done, 'artifact count'), total = osCount(v.total, 'artifact count'), skipped = osCount(v.skipped, 'artifact count');
  check(done <= total, 'The OpenSpec artifact counts contradict themselves.');
  return { done, total, skipped, exact: osBool(v.exact, 'artifact count') };
}

/**
 * The three honest shapes keep their marks: not written is exact, unread or unknown tracking is a lower bound with
 * no total, and only a read file has a total. A total beside `exact: false` (or a lower bound that claims exactness) is refused.
 */
function osTaskCounts(v: unknown): TaskCounts {
  check(isRec(v) && (['tracked', 'none', 'not-written', 'unknown'] as readonly unknown[]).includes(v.tracking), 'The OpenSpec reply has unreadable task counts.');
  const tracking = v.tracking as TaskTracking;
  const checked = osCount(v.checked, 'task count'), exact = osBool(v.exact, 'task count');
  check(v.total === null || (isInt(v.total) && v.total >= checked), 'The OpenSpec reply has an unreadable task total.');
  const total = v.total as number | null;
  if (tracking === 'not-written' || tracking === 'none') check(checked === 0 && total === null && exact, 'The OpenSpec task counts contradict their tracking.');
  else check(total === null ? !exact : exact, 'The OpenSpec task counts claim exactness they cannot have.');
  return { tracking, checked, total, exact };
}

/** What the stage may claim from the counts alone; the rule itself is the service's. */
function osStageAgrees(identity: ChangeIdentity, stage: StageOrUnknown, tasks: TaskCounts, artifactsKnown: boolean): boolean {
  if ((stage === 'archived') !== (identity.archive !== null)) return false;
  if (stage === 'archived' || stage === 'unknown') return true;
  if (!tasks.exact || tasks.tracking === 'unknown' || !artifactsKnown) return false;
  if (stage === 'complete') return tasks.tracking === 'tracked' && tasks.total !== null && tasks.total > 0 && tasks.checked === tasks.total;
  if (stage === 'in-progress') return tasks.checked > 0 && tasks.checked !== tasks.total;
  if (stage === 'ready') return tasks.checked === 0;
  return true;
}

function osSummary(v: unknown, request: ChangesRequest): ChangeSummary {
  check(isRec(v), 'The OpenSpec reply has an unreadable change.');
  const identity = osIdentity(v.identity);
  const stage = v.stage as StageOrUnknown;
  check(stage === 'unknown' || isStage(stage), 'The OpenSpec reply has an unknown stage.');
  const artifacts = v.artifacts === null ? null : osArtifactCounts(v.artifacts);
  const tasks = osTaskCounts(v.tasks);
  check(v.nameValid === isOpenSpecName(identity.name), 'The OpenSpec reply misjudges a change name.');
  check(identity.origin.kind === 'store' ? identity.origin.storeId === request.store : request.store === undefined, 'The OpenSpec reply lists a change of another origin.');
  if (request.named !== undefined) check(identity.name === request.named, 'The OpenSpec reply lists a change of another name.');
  else check((identity.archive !== null) === (request.archived === true), 'The OpenSpec reply lists a change of another archive state.');
  check(osStageAgrees(identity, stage, tasks, artifacts !== null), 'The OpenSpec stage contradicts the counts.');
  return { identity, nameValid: v.nameValid as boolean, stage, artifacts, tasks, gaps: osGaps(v.gaps) };
}

/**
 * Artifacts keep the schema's order. Ids are unique, every prerequisite is another listed artifact, there is no cycle, and a
 * status agrees with the graph: blocked names exactly the prerequisites that are neither done nor skipped, ready has none, and a skipped
 * artifact satisfies what depends on it. `null` (schema not resolved) stays null: nothing is invented.
 *
 * `trimmed` is for a list the service shortened to fit its reply budget (marked `budget-reached`): the artifacts that remain
 * may name a prerequisite that was dropped, so only what a prefix of a sound graph still guarantees is checked.
 */
function osArtifacts(v: unknown, trimmed = false): Artifact[] | null {
  if (v === null) return null;
  const rows = osList(v, OS_MAX_ARTIFACTS, 'artifact').map((a): Artifact => {
    check(isRec(a) && isArtifactId(a.id) && (['done', 'ready', 'blocked', 'skipped'] as readonly unknown[]).includes(a.status), 'The OpenSpec reply has an unreadable artifact.');
    const ids = (list: unknown) => osList(list, OS_MAX_ARTIFACTS, 'prerequisite').map(x => { check(isArtifactId(x), 'The OpenSpec reply has an unreadable prerequisite.'); return x; });
    return { id: a.id, requires: ids(a.requires), status: a.status as ArtifactStatus, missing: ids(a.missing) };
  });
  const byId = new Map(rows.map(a => [a.id, a] as const));
  check(byId.size === rows.length, 'The OpenSpec artifacts repeat an id.');
  for (const a of rows) {
    check(new Set(a.requires).size === a.requires.length && a.requires.every(r => r !== a.id && (trimmed || byId.has(r))), 'The OpenSpec artifacts name a prerequisite that is not an artifact.');
    const knownUnmet = (id: string) => byId.has(id) && !['done', 'skipped'].includes(byId.get(id)!.status);
    if (a.status === 'blocked') {
      check(a.missing.length > 0 && new Set(a.missing).size === a.missing.length
        && a.missing.every(id => a.requires.includes(id) && (!byId.has(id) || knownUnmet(id)))
        && a.requires.every(id => !knownUnmet(id) || a.missing.includes(id)), 'A blocked artifact does not name what it waits for.');
    }
    else check(a.missing.length === 0, 'An artifact that is not blocked names missing prerequisites.');
    if (a.status === 'ready') check(!a.requires.some(knownUnmet), 'A ready artifact still waits for a prerequisite.');
  }
  const state = new Map<string, 1 | 2>();
  const visit = (id: string): void => {
    if (state.get(id) === 2) return;
    check(state.get(id) !== 1, 'The OpenSpec artifacts depend on each other in a circle.');
    state.set(id, 1);
    for (const r of byId.get(id)!.requires) if (byId.has(r)) visit(r);
    state.set(id, 2);
  };
  for (const a of rows) visit(a.id);
  return rows;
}

function osCountsMatch(graph: Artifact[], counts: ArtifactCounts): boolean {
  const skipped = graph.filter(a => a.status === 'skipped').length;
  return counts.skipped === skipped && counts.done === graph.filter(a => a.status === 'done').length && counts.total === graph.length - skipped;
}

function osOmittedLists(v: unknown, marked: boolean): BudgetedChangeList[] | undefined {
  if (v === undefined) return;
  const lists = osList(v, BUDGETED_CHANGE_LISTS.length, 'omitted');
  check(marked && lists.length > 0 && new Set(lists).size === lists.length
    && lists.every(key => (BUDGETED_CHANGE_LISTS as readonly unknown[]).includes(key)), 'The OpenSpec reply has invalid list omissions.');
  return lists as BudgetedChangeList[];
}

function osApplyIds(v: unknown, artifacts: Artifact[] | null): string[] {
  const ids = osList(v, OS_MAX_ARTIFACTS, 'apply').map(x => { check(isArtifactId(x), 'The OpenSpec reply has an unreadable apply requirement.'); return x; });
  check(new Set(ids).size === ids.length && (artifacts === null || ids.every(id => artifacts.some(a => a.id === id))), 'The OpenSpec apply step names something that is not an artifact.');
  return ids;
}

function osTaskFiles(v: unknown): TaskFile[] {
  const files = osList(v, OPENSPEC_LIMITS.filesPerChange, 'task file').map((f): TaskFile => {
    check(isRec(f) && isRelativePath(f.file, TEXT_CAPS.filePath) && (f.state === 'read' || f.state === 'not-written' || f.state === 'not-read'), 'The OpenSpec reply has an unreadable task file.');
    if (f.state === 'not-read') return { file: f.file, state: 'not-read', reason: osIncomplete(f.reason) };
    check(f.reason === undefined, 'A task file that was read or is not written carries a reason.');
    return { file: f.file, state: f.state };
  });
  check(new Set(files.map(f => f.file)).size === files.length, 'The OpenSpec reply repeats a task file.');
  return files;
}

function osTaskRows(v: unknown): TaskRow[] {
  const seen = new Set<string>();
  return osList(v, OPENSPEC_LIMITS.tasksPerChange, 'task').map((t): TaskRow => {
    check(isRec(t) && isInt(t.number) && t.number >= 0 && osText(t.text, TEXT_CAPS.taskText) && typeof t.textTruncated === 'boolean' && typeof t.checked === 'boolean'
      && (t.lossy === undefined || typeof t.lossy === 'boolean')
      && isRelativePath(t.file, TEXT_CAPS.filePath) && isInt(t.line) && t.line >= 1 && (t.heading === null || osText(t.heading, TEXT_CAPS.heading)), 'The OpenSpec reply has an unreadable task.');
    // A task is placed by its file and line; two with one place would let evidence land on the wrong one.
    const key = JSON.stringify([t.file, t.line]);
    check(!seen.has(key), 'The OpenSpec reply repeats a task position.');
    seen.add(key);
    return {
      number: t.number, text: t.text, textTruncated: t.textTruncated, checked: t.checked, file: t.file, line: t.line, heading: t.heading,
      ...(t.lossy !== undefined ? { lossy: t.lossy } : {}),
    };
  });
}

function osDocuments(v: unknown): DocumentEntry[] {
  const rows = osList(v, OS_MAX_DOCUMENTS, 'document').map((d): DocumentEntry => {
    check(isRec(d) && isStr(d.id) && OS_DOCUMENT_ID.test(d.id) && isRelativePath(d.path, TEXT_CAPS.filePath)
      && (['proposal', 'design', 'spec', 'tasks', 'artifact'] as readonly unknown[]).includes(d.kind) && (d.state === 'listed' || d.state === 'not-written' || d.state === 'not-read'), 'The OpenSpec reply has an unreadable document.');
    check(d.capability === null || (d.kind === 'spec' && osText(d.capability, TEXT_CAPS.filePath)), 'A document names a capability it cannot have.');
    check(d.kind === 'artifact' ? osText(d.artifact, TEXT_CAPS.artifactId) && (d.artifact as string).length > 0 : d.artifact === null, 'A document names an artifact it cannot have.');
    const entry: DocumentEntry = { id: d.id, path: d.path, kind: d.kind as DocumentKind, capability: d.capability as string | null, artifact: d.artifact as string | null, state: d.state };
    if (d.state === 'not-read') return { ...entry, reason: osIncomplete(d.reason) };
    check(d.reason === undefined, 'A document that is not unread carries a reason.');
    return entry;
  });
  check(new Set(rows.map(d => d.id)).size === rows.length, 'The OpenSpec reply repeats a document id.');
  return rows;
}

// --- the four replies -------------------------------------------------------------------------

export function parseOpenSpecChanges(body: string, request: ChangesRequest): ChangesReply {
  const v = osReply(body, 'changes');
  const route = osRoute(v.route);
  const root = v.root;
  check(isRec(root) && (['ready', 'no-openspec-folder', 'openspec-folder-unusable'] as readonly unknown[]).includes(root.state), 'The OpenSpec reply has an unreadable root.');
  const rootState = root.state as RootState;
  check(root.token === null || (rootState === 'ready' && isRootToken(root.token)), 'The OpenSpec root token does not match its state.');
  const stores = v.stores;
  check(isRec(stores), 'The OpenSpec reply has an unreadable store list.');
  let storeList: StoreList;
  if (stores.state === 'listed') {
    const listed = osList(stores.stores, OS_MAX_STORES, 'store').map((s): RegisteredStore => { check(isRec(s) && isOpenSpecName(s.id), 'The OpenSpec reply has an unreadable store.'); return { id: s.id }; });
    check(new Set(listed.map(s => s.id)).size === listed.length, 'The OpenSpec reply repeats a store.');
    storeList = { state: 'listed', stores: listed };
  } else {
    check(stores.state === 'unavailable', 'The OpenSpec reply has an unreadable store list state.');
    storeList = { state: 'unavailable', reason: osReason(stores.reason) };
  }
  const page = request.archived === true ? OPENSPEC_LIMITS.archivedChangesPerPage : OPENSPEC_LIMITS.activeChangesPerPage;
  const changes = osList(v.changes, page, 'change').map(c => osSummary(c, request));
  check(new Set(changes.map(c => JSON.stringify(c.identity))).size === changes.length, 'The OpenSpec reply repeats a change.');
  check(rootState === 'ready' || changes.length === 0, 'The OpenSpec reply lists changes of a root it cannot read.');
  // A ready root has a token, except when the reply names no root to bind to: a store that is not registered, not available or needs the command answers ready with no token and no changes.
  check(root.token !== null || changes.length === 0, 'The OpenSpec reply lists changes without a root token.');
  check(v.next === null || osCursor(v.next), 'The OpenSpec reply has an unreadable continuation.');
  check(v.next === null || v.next !== request.cursor, 'The OpenSpec continuation does not advance.');
  check(request.named === undefined || (v.next === null && changes.slice(1).every(c => c.identity.archive !== null)), 'The OpenSpec reply is not that of one name.');
  const completeness = osCompleteness(v.completeness);
  check(hasValidRouteCoverage(route, completeness), 'The OpenSpec reply does not explain why the version check failed.');
  if (route.reason === 'version-check-failed') {
    check(storeList.state === 'unavailable' && (request.store === undefined || (root.token === null && v.next === null)),
      'The OpenSpec reply reports stores without a usable command.');
  }
  return { route, root: { state: rootState, token: root.token as string | null }, stores: storeList, changes, next: v.next as string | null, completeness };
}

export function parseOpenSpecChange(body: string, request: ChangeRequest): ChangeReply {
  const v = osReply(body, 'change');
  const route = osRoute(v.route);
  const r = v.reading;
  check(isRec(r), 'The OpenSpec reply has no reading.');
  const identity = osIdentity(r.identity);
  check(identityKey({ account: '', directory: '' }, identity) === identityKey({ account: '', directory: '' }, request.identity), 'The OpenSpec reading is for another change.');
  const stage = r.stage as StageOrUnknown;
  check(stage === 'unknown' || isStage(stage), 'The OpenSpec reply has an unknown stage.');
  check(r.nameValid === isOpenSpecName(identity.name), 'The OpenSpec reply misjudges a change name.');
  const sc = r.schema;
  check(isRec(sc) && (sc.name === null || osText(sc.name, TEXT_CAPS.schemaName)) && typeof sc.resolved === 'boolean', 'The OpenSpec reply has an unreadable schema.');
  const completeness = osCompleteness(v.completeness);
  check(hasValidRouteCoverage(route, completeness), 'The OpenSpec reply does not explain why the version check failed.');
  check(route.reason !== 'version-check-failed' || identity.origin.kind === 'worktree', 'The OpenSpec file reading cannot substitute for a store.');
  const artifactCounts = r.artifactCounts === null ? null : osArtifactCounts(r.artifactCounts);
  const marked = !completeness.complete && completeness.reasons.includes('budget-reached');
  const omittedLists = osOmittedLists(r.omittedLists, marked);
  // Older services marked only coverage. Preserve their inference for artifact lists, never for apply lists.
  const loose = marked && omittedLists === undefined ? osArtifacts(r.artifacts, true) : null;
  const legacyTrim = loose !== null && artifactCounts !== null && (!osCountsMatch(loose, artifactCounts) || (loose.length === 0 && Array.isArray(r.applyRequires) && r.applyRequires.length > 0));
  const artifactsCut = omittedLists?.includes('artifacts') ?? legacyTrim;
  const artifacts = legacyTrim ? loose : osArtifacts(r.artifacts, artifactsCut);
  check((artifacts === null) === (artifactCounts === null), 'The OpenSpec artifacts and their counts disagree on being known.');
  if (artifactsCut) {
    check(artifacts !== null && artifactCounts !== null, 'The OpenSpec reply omits artifacts from an unknown graph.');
    const done = artifacts.filter(a => a.status === 'done').length, skipped = artifacts.filter(a => a.status === 'skipped').length;
    check(done <= artifactCounts.done && skipped <= artifactCounts.skipped
      && artifacts.length - done - skipped <= artifactCounts.total - artifactCounts.done
      && (legacyTrim || artifacts.length < artifactCounts.total + artifactCounts.skipped), 'The OpenSpec artifact counts do not allow the retained artifacts.');
  } else if (artifacts && artifactCounts) check(osCountsMatch(artifacts, artifactCounts), 'The OpenSpec artifact counts do not match the artifacts.');
  const applyRequires = osApplyIds(r.applyRequires, artifactsCut ? null : artifacts);
  const applyMissing = osApplyIds(r.applyMissing, artifactsCut ? null : artifacts);
  check(applyMissing.every(id => applyRequires.includes(id)), 'The OpenSpec apply step misses something it does not require.');
  const byId = new Map(artifacts?.map(a => [a.id, a.status]));
  const missing = new Set(applyMissing);
  const missingCut = omittedLists?.includes('applyMissing') === true;
  check(applyRequires.every(id => {
    const status = byId.get(id);
    if (status === undefined) return true; // An omitted artifact's status is unknown.
    return status === 'done' || status === 'skipped' ? !missing.has(id) : missingCut || missing.has(id);
  }), 'The OpenSpec apply step contradicts the artifacts.');
  if (missingCut && !omittedLists?.includes('applyRequires') && artifacts !== null && !artifactsCut) {
    check(applyRequires.some(id => !missing.has(id) && !['done', 'skipped'].includes(byId.get(id)!)), 'The OpenSpec reply claims missing prerequisites where none could have been omitted.');
  }
  const taskCounts = osTaskCounts(r.taskCounts);
  const taskFiles = osTaskFiles(r.taskFiles);
  check(!taskFiles.some(f => f.state === 'not-read') || !taskCounts.exact, 'The OpenSpec task counts claim exactness beside an unread task file.');
  check(osStageAgrees(identity, stage, taskCounts, artifacts !== null), 'The OpenSpec stage contradicts the counts.');
  if (identity.archive === null && stage !== 'unknown' && !legacyTrim) {
    check(stage === 'planning' ? missingCut || applyMissing.length > 0 : applyMissing.length === 0 && !missingCut, 'The OpenSpec stage contradicts the apply step.');
  }
  const reading: ChangeReading = {
    identity, nameValid: r.nameValid as boolean, stage, gaps: osGaps(r.gaps), taskCounts,
    schema: { name: sc.name as string | null, resolved: sc.resolved as boolean },
    artifacts, artifactCounts, applyRequires, applyMissing,
    taskFiles, tasks: osTaskRows(r.tasks), documents: osDocuments(r.documents), ...(omittedLists ? { omittedLists } : {}),
  };
  return { route, reading, completeness };
}

/** A page of a document. `completeness` rides only on a listed document that was not read: its text is then empty and never a page. */
export type OpenSpecDocumentPage = DocumentReply & { completeness?: Completeness };

export function parseOpenSpecDocument(body: string, request: DocumentRequest): OpenSpecDocumentPage {
  const v = osReply(body, 'document');
  check(v.id === request.document, 'The OpenSpec reply is for another document.');
  check(isRelativePath(v.path, TEXT_CAPS.filePath) && osText(v.text, TEXT_CAPS.documentPage) && typeof v.shortened === 'boolean', 'The OpenSpec document page is unreadable.');
  check(v.next === null || (osCursor(v.next) && v.next !== request.cursor), 'The OpenSpec document continuation does not advance.');
  const page = { id: v.id as string, path: v.path, text: v.text, next: v.next as string | null, shortened: v.shortened as boolean };
  if (v.completeness === undefined) return page;
  // A document that was not read is never an empty complete page: the mark and its reason are kept, and nothing else rides with them.
  const completeness = osCompleteness(v.completeness);
  check(!completeness.complete && v.text === '' && v.next === null, 'The OpenSpec document reply marks itself not read yet carries a page.');
  return { ...page, completeness };
}

const osPlanRef = (v: unknown): PlanRef => { check(isRec(v) && identifier(v.source) && identifier(v.plan), 'The OpenSpec evidence has an unreadable plan.'); return { source: v.source, plan: v.plan }; };

export function parseOpenSpecEvidence(body: string, _request: EvidenceRequest): EvidenceReply {
  const v = osReply(body, 'evidence');
  const available = osBool(v.available, 'evidence');
  check(v.reason === null ? available : !available && isReasonCode(v.reason), 'The OpenSpec evidence availability contradicts its reason.');
  const plans = osList(v.plans, OS_MAX_PLANS, 'plan').map((p): LinkedPlan => {
    check(isRec(p) && osText(p.title, TEXT_CAPS.heading) && WIRE_LIFECYCLES.includes(p.lifecycle as string) && isoInstant(p.reportedAt) && typeof p.archived === 'boolean' && typeof p.movedWithArchive === 'boolean', 'The OpenSpec evidence has an unreadable plan.');
    return { plan: osPlanRef(p.plan), title: p.title, lifecycle: p.lifecycle as LinkedPlan['lifecycle'], reportedAt: p.reportedAt, archived: p.archived as boolean, movedWithArchive: p.movedWithArchive as boolean };
  });
  const seen = new Set<string>();
  const matched = osList(v.matched, OS_MAX_EVIDENCE, 'evidence').map((m): TaskEvidence => {
    check(isRec(m) && isRec(m.task) && isRelativePath(m.task.file, TEXT_CAPS.filePath) && isInt(m.task.line) && m.task.line >= 1 && osText(m.task.text, TEXT_CAPS.taskText) && (STATUSES as readonly unknown[]).includes(m.status)
      && (m.reporter === null || identifier(m.reporter)) && (m.assignee === null || identifier(m.assignee)), 'The OpenSpec evidence has an unreadable task match.');
    // Uniqueness is per plan: two plans may each report the same task, and neither match replaces the other.
    const owner = osPlanRef(m.plan);
    const key = JSON.stringify([m.task.file, m.task.line, owner.source, owner.plan]);
    check(!seen.has(key), 'The OpenSpec evidence matches one task twice for one plan.');
    seen.add(key);
    const since = m.since === null ? null : (check(isRec(m.since) && isoInstant(m.since.at) && typeof m.since.exact === 'boolean', 'The OpenSpec evidence has an unreadable time.'), { at: m.since.at as string, exact: m.since.exact as boolean });
    const blocker = m.blocker === null ? null : (check(isRec(m.blocker) && (m.blocker.reason === null || blockerText(m.blocker.reason)) && isoInstant(m.blocker.reportedAt), 'The OpenSpec evidence has an unreadable blocker.'), { reason: m.blocker.reason as string | null, reportedAt: m.blocker.reportedAt as string });
    return { task: { file: m.task.file, line: m.task.line, text: m.task.text }, plan: osPlanRef(m.plan), status: m.status as TaskEvidence['status'], reporter: m.reporter as string | null, since, assignee: m.assignee as string | null, blocker };
  });
  const unmatched = osList(v.unmatched, OS_MAX_EVIDENCE, 'unmatched task').map((u): UnmatchedReportedTask => {
    check(isRec(u) && osText(u.title, TEXT_CAPS.taskText) && (STATUSES as readonly unknown[]).includes(u.status), 'The OpenSpec evidence has an unreadable reported task.');
    return { plan: osPlanRef(u.plan), title: u.title, status: u.status as TaskEvidence['status'] };
  });
  const unattached = osList(v.unattached, OS_MAX_PLANS, 'unattached plan').map((u): UnattachedPlan => {
    check(isRec(u) && osText(u.title, TEXT_CAPS.heading) && u.reason === 'recorded-path-ambiguous', 'The OpenSpec evidence has an unreadable unattached plan.');
    return { plan: osPlanRef(u.plan), title: u.title, reason: 'recorded-path-ambiguous' };
  });
  check(available || (plans.length + matched.length + unmatched.length + unattached.length === 0), 'The OpenSpec evidence is unavailable yet lists evidence.');
  return { available, reason: v.reason as ReasonCode | null, plans, matched, unmatched, unattached, completeness: osCompleteness(v.completeness) };
}

// ---------------------------------------------------------------------------------------------
// Beads issue reading (shared/beads.ts): two POST bodies. The reply parsers are the contract's own.
// ---------------------------------------------------------------------------------------------

/**
 * The other folders the host lists, as many as one request holds: the service then says that a store in one left out is
 * outside the listed projects. The directory itself is not repeated.
 */
function beadsFolders(directory: string, listed: readonly string[] | undefined, rest: Rec): Rec {
  check(isStr(directory) && directory.length > 0 && directory.length <= BEADS_LIMITS.directoryChars && !directory.includes('\0') && isAbsolutePathText(directory), 'A Beads request needs an absolute directory.');
  const kept = [...new Set(listed ?? [])].filter(other => other !== directory && other.length <= BEADS_LIMITS.directoryChars && !other.includes('\0') && isAbsolutePathText(other)).slice(0, BEADS_LIMITS.listedDirectories);
  const body = (): Rec => ({ directory, ...(kept.length ? { listed: kept } : {}), ...rest });
  const encoder = new TextEncoder();
  while (kept.length && encoder.encode(JSON.stringify(body())).length > LIMITS.requestBytes) kept.pop();
  return body();
}
function beadsSend(body: Rec): string {
  const text = JSON.stringify(body);
  check(new TextEncoder().encode(text).length <= LIMITS.requestBytes, 'A Beads request exceeds the request limit.');
  return text;
}
export const beadsRootsBody = (r: BeadsRootsRequest): string => beadsSend(beadsFolders(r.directory, r.listed, r.closed ? { closed: true } : {}));
export function beadsGraphBody(r: BeadsGraphRequest): string {
  check(isBeadsStoreId(r.store) && isBeadsIssueId(r.root), 'A Beads request names an unusable store or issue.');
  return beadsSend(beadsFolders(r.directory, r.listed, { store: { token: r.store.token, projectId: r.store.projectId, database: r.store.database }, root: r.root }));
}
/** The contract's result as this frame's parsers give it: a reply that breaks the contract is refused whole. */
export function beadsReply<T>(result: BeadsResult<T>): T {
  if (!result.ok) throw new ContractError('The Beads reply is unusable.');
  return result.value;
}
