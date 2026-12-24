// Reads through the host proxy. The guest never sees the service port or bearer.
import { GUEST_REQUEST_TIMEOUT_MS, type GuestRequest, type GuestRequestResult } from '@openchamber/sdk';
import { PLAN_USER_CANCEL_PATH, type UserCancelRequest } from '../../shared/user-cancel.ts';
import type { CancelResult } from './plan-user-cancel.ts';
import type { DetailSnapshot as SharedDetailSnapshot, DetailFailureCause } from '../../shared/summary-types.ts';
export type { DetailFailureCause } from '../../shared/summary-types.ts';
import { planGraphQuery, parsePlanGraph, parseTaskHistory, parsePlanInsights } from './adapter.ts';
import type { PlanGraphRequest, PlanGraphRead } from './model.ts';
import type { CaptureRequest, CaptureIndex, CaptureComparison } from '../../shared/document-comparison.ts';
import { CAPTURE_ROUTES, captureQuery, parseCaptureIndex, parseCaptureComparison, parseRunRead, reconcileBody, dismissLossBody, parseDismissLossReply, RUN_ROUTES, runQuery } from './adapter.ts';
import type { DismissLossRequest, DismissLossReply, ReconcileRequest, RunRead, RunRequest } from '../../shared/subagent-runs.ts';
import {
  ContractError, errorCode, parseLastAction, parseDocumentPage, parseHealth, parseHistoryPage, parsePlanActivity, parsePlanPage, parsePlansPage, parseSetup, query, ROUTES, setupBody,
  cleanupBody, parseCleanupReceipt, parseUserCancelReceipt, type CleanupAction, type CleanupRequest, type EnvelopeView, type SetupAction,
  digestQuery, parseChangeDigest, parseSearchState, parseSearchWindow, searchQuery, searchStateQuery,
  NEEDS_YOU_ROUTE, needsYouListQuery, needsYouQuery, parseNeedsYouWindow, delegationQuery, delegationVersion, durationsQuery,
} from './adapter.ts';
import { NEEDS_YOU_LIMITS, type NeedsYouRequest } from '../../shared/needs-you.ts';
import { parseToday, TODAY_LIMITS, TODAY_ROUTE, type TodayRequest, type TodayUnchanged, type TodayWindow } from '../../shared/today.ts';
import {
  openSpecEnabled, openSpecChangesBody, openSpecChangeBody, openSpecDocumentBody, openSpecEvidenceBody,
  parseOpenSpecChanges, parseOpenSpecChange, parseOpenSpecDocument, parseOpenSpecEvidence, type OpenSpecDocumentPage,
} from './adapter.ts';
import { OPENSPEC_LIMITS, OPENSPEC_ROUTES, TEXT_CAPS, type ChangeReply, type ChangeRequest, type ChangesReply, type ChangesRequest, type Completeness, type DocumentRequest, type EvidenceReply, type EvidenceRequest } from '../../shared/openspec.ts';
import { beadsGraphBody, beadsReply, beadsRootsBody } from './adapter.ts';
import { PLANNING_TOOLS_ROUTE, parsePlanningToolsReply, type PlanningToolsReply, type PlanningToolsRequest } from '../../shared/planning-tools.ts';
import { PROJECT_PLAN_LIMITS, PROJECT_PLAN_ROUTES, parseProjectPlanDocumentReply, parseProjectPlanDocumentRequest, parseProjectPlanListReply, parseProjectPlanListRequest, parseProjectPlanReply, parseProjectPlanRequest, projectPlansEnabled, type ProjectPlanDocumentRequest, type ProjectPlanGapReason, type ProjectPlanListReply, type ProjectPlanListRequest, type ProjectPlanReply, type ProjectPlanRequest, type ProjectPlanRoute } from '../../shared/project-plans.ts';
import { BEADS_ROUTES, beadsEnabled, parseBeadsGraphReply, parseBeadsRootsReply, type BeadsGraphReply, type BeadsGraphRequest, type BeadsRootsReply, type BeadsRootsRequest } from '../../shared/beads.ts';
import { SEARCH_LIMITS, type PlanActivityRequest } from '../../shared/progress.ts';
import { PLAN_TIMELINE_ROUTE, type TimelinePage, type TimelineRequest } from '../../shared/plan-timeline.ts';
import { parseTimelinePage } from './timeline-model.ts';
import type { InboxWindowView } from './model.ts';
import type { DigestRequest, DigestView, ContributionView, DocumentBody, HistoryEntry, ItemView, PlanDetail, PlanView, SearchKeyView, SearchRequest, SearchStateView, SearchWindowView, SetupTargets, SetupView, StoreRead } from './model.ts';

export interface ServiceHost {
  serviceRequest(request: GuestRequest): Promise<GuestRequestResult>;
  /** The owning frame's existing generation fence, when this is a scoped read. */
  isReadCurrent?(): boolean;
  /** A narrower dispatch fence, e.g. a newer head refresh is already queued. */
  canRetryRead?(): boolean;
}

export type FailureKind = 'not-approved' | 'paused' | 'disconnected' | 'unavailable' | 'busy' | 'damaged' | 'incompatible' | 'invalid' | 'not-found' | 'setup-lost' | 'setup-refused';
export interface ReadFailure { kind: FailureKind; code: string; message: string }
/** A retired search read supplies neither freshness authority nor capture metadata. */
export interface RelationFreshness { key: string; revision: number; cleanupRev: number; value: NonNullable<PlanDetail['relations']> | null }
export type FreshnessResult = { state: 'fresh'; captureEnabled: boolean; inbox?: InboxFirst; relations?: RelationFreshness } | { state: 'retired' } | { state: 'failed'; failure: ReadFailure; identity: boolean };

/** Bounds per refresh; beyond them the read says it is partial instead of guessing. */
export const MAX_LIST_PAGES = 10;
export const MAX_DETAIL_PAGES = 120;
export const MAX_DETAIL_RESTARTS = 3;
export const MAX_DOCUMENT_PAGES = 32;
export const LIST_LIMIT = 50;

const isRec = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

class HttpError extends Error {
  readonly lastAction?: SetupView['lastAction'];
  readonly code: string;
  readonly status: number;
  readonly method: 'GET' | 'POST';
  constructor(status: number, code: string, body?: string, method: 'GET' | 'POST' = 'GET') { super(`The progress service answered ${code} (HTTP ${status}).`); this.status = status; this.code = code; this.method = method; this.lastAction = body ? parseLastAction(body) : undefined; }
  // Data admission, including the initial Setup read, can lose the non-waiting writer fence.
  get busy() { return this.code === 'busy' || (this.method === 'GET' && this.status === 503 && this.code === 'managed-step-port-busy'); }
}

export function classify(error: unknown): ReadFailure {
  const message = error instanceof Error ? error.message : String(error);
  if (error instanceof ContractError) return { kind: error.incompatible ? 'incompatible' : 'invalid', code: 'CONTRACT', message };
  if (error instanceof SyntaxError) return { kind: 'invalid', code: 'NOT_JSON', message };
  const code = isRec(error) && typeof error.code === 'string' ? error.code : 'UNKNOWN';
  if (error instanceof HttpError) {
    if (code === 'corrupt') return { kind: 'damaged', code, message };
    if (code === 'schema') return { kind: 'incompatible', code, message };
    if (error.busy) return { kind: 'busy', code, message };
    if (code === 'not-found') return { kind: 'not-found', code, message };
    if (code === 'response-too-large' || code === 'invalid') return { kind: 'invalid', code, message };
    return { kind: 'unavailable', code, message };
  }
  // NO_SERVICE means no service entry (not running, or grant state not independently known), so it
  // reads as an outage below; only NOT_GRANTED is a real missing grant worth the permission remedy.
  if (code === 'NOT_GRANTED') return { kind: 'not-approved', code, message };
  if (code === 'DISABLED') return { kind: 'paused', code, message };
  if (code === 'HOST_UNAVAILABLE' || code === 'DISCONNECTED' || code === 'HOST_TIMEOUT') return { kind: 'disconnected', code, message };
  if (code === 'RESPONSE_TOO_LARGE') return { kind: 'invalid', code, message };
  return { kind: 'unavailable', code, message };
}

async function call(host: ServiceHost, path: string, q?: Record<string, string>, method: 'GET' | 'POST' = 'GET', body?: string) {
  const result = await host.serviceRequest({ method, path, ...(q ? { query: q } : {}), ...(body !== undefined ? { body } : {}) });
  if (result.status !== 200) throw new HttpError(result.status, errorCode(result.body) ?? `http-${result.status}`, result.body, method);
  return result.body;
}

/** Explicit opt-in for ordinary progress list/detail reads. The whole reading
 * (including pagination and revision restarts) shares one retry and deadline. */
function progressRead(host: ServiceHost) {
  const deadline = performance.now() + GUEST_REQUEST_TIMEOUT_MS;
  const canRetry = () => host.isReadCurrent?.() !== false && host.canRetryRead?.() !== false;
  let retried = false;
  return async (path: typeof ROUTES.plans | typeof ROUTES.plan, query?: Record<string, string>) => {
    try { return await call(host, path, query); }
    catch (error) {
      if (retried || !(error instanceof HttpError) || error.status !== 503 || error.code !== 'busy') throw error;
      const pause = 25;
      if (!canRetry() || deadline - performance.now() <= pause) throw error;
      retried = true;
      await new Promise<void>(resolve => setTimeout(resolve, pause));
      const remaining = deadline - performance.now();
      if (remaining <= 0 || !canRetry()) throw error;
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        const result = await Promise.race([
          call(host, path, query),
          new Promise<never>((_, reject) => { timer = setTimeout(() => reject(error), remaining); }),
        ]);
        if (performance.now() >= deadline || host.isReadCurrent?.() === false) throw error;
        return result;
      } finally { clearTimeout(timer); }
    }
  };
}

export interface ListScope { session?: string | null; directory?: string | null; archived?: 'exclude' | 'only' }

/** The last plan one scan has seen; the next page re-reads it to prove the offsets did not shift. */
export interface ListContinuation { last?: string }

/**
 * Panel-owned list traversal: no health/setup read, refresh budget, inbox or cache writes.
 * Offsets move when another frame archives or deletes a plan already behind the cursor. With a
 * `continuation`, each later page starts one row early and must open with the plan that ended the
 * previous page; otherwise the count is retired rather than skipping plans and claiming it is complete.
 */
export async function readCleanupListPage(host: ServiceHost, scope: ListScope, cursor: string | null,
  expected: Pick<StoreRead, 'storeId' | 'binding' | 'sources'>, continuation?: ListContinuation) {
  const overlap = continuation?.last !== undefined && cursor !== null;
  const offset = overlap ? Number(cursor) - 1 : NaN;
  if (overlap && !(Number.isSafeInteger(offset) && offset >= 0)) throw new ContractError('The plan list continuation is unreadable.');
  const page = parsePlansPage(await call(host, ROUTES.plans, query({
    limit: LIST_LIMIT, session: scope.session ?? null, directory: scope.session ? null : scope.directory ?? null,
    archived: scope.archived ?? 'exclude', cursor: overlap ? String(offset) : cursor,
  })));
  const e = page.envelope;
  const verification = (sources: StoreRead['sources']) => JSON.stringify(sources.map(s => [s.id, s.verified]).sort());
  if (e.storeId !== expected.storeId || e.binding.sourceId !== expected.binding.sourceId ||
    e.binding.verified !== expected.binding.verified || verification(e.sources) !== verification(expected.sources)) {
    throw new ContractError('The progress store or binding changed during cleanup counting.');
  }
  const plans = page.data;
  if (overlap && plans[0]?.key !== continuation.last) throw new ContractError('The plan list changed during cleanup counting.');
  if (continuation && page.data.length) continuation.last = page.data[page.data.length - 1].key;
  // The re-read anchor stays in the page so a changed version replaces the old one; the scan dedupes by key.
  // Matching ends cannot prove no other plan crossed the cursor (offsets are not a snapshot): `unverified`.
  return { plans, visited: Math.max(1, plans.length - (overlap ? 1 : 0)), nextCursor: page.nextCursor, ...(overlap ? { unverified: true as const } : {}) };
}

/** Placement facts (`ownerSessionId`, `directory`) ride along untouched for the per-target scope check. */
export type KnownPlan = Pick<PlanView, 'key' | 'title' | 'lifecycle' | 'sourceId' | 'id' | 'revision' | 'cleanup'> & Partial<Pick<PlanView, 'ownerSessionId' | 'directory'>>;
const stateBytes = (storeId: string, batch: readonly KnownPlan[]) =>
  new URLSearchParams(searchStateQuery(storeId, batch.map(p => ({ source: p.sourceId, plan: p.id })))).toString().length + 1;
/**
 * An explicit selection (or a retry) names its plans: validate exactly those with point lookups
 * (at most 50 keys and the service's encoded-query limit per lookup) instead of walking the library.
 * A plan that is gone drops out. A plan whose progress revision moved is, with `moved: 'read'`,
 * re-read once for its current facts; with `'skip'` (a view whose scope depends on content this client
 * cannot evaluate, such as a search) it is dropped as changed, never adopted at its new revision.
 * Every request is one unit of the caller's per-action budget: re-reads are done one per call and the
 * unfinished ones wait for the next call. A re-read is pinned to the expected store and binding, and a
 * missing plan is dropped only after the pinned lookup confirms its absence.
 */
export function cleanupKnownReader(host: ServiceHost, known: readonly KnownPlan[], expected: Pick<StoreRead, 'storeId' | 'binding'>, moved: 'read' | 'skip' = 'read') {
  type Step = { plan: KnownPlan; confirm: boolean };
  const steps: Step[] = [];
  let resume: string | null = null;
  let tick = 0;
  const same = (b: { sourceId: string | null; verified: boolean }) => b.sourceId === expected.binding.sourceId && b.verified === expected.binding.verified;
  const changed = () => new ContractError('The progress store or binding changed during cleanup counting.');
  return async (cursor: string | null) => {
    if (steps.length) {
      const { plan, confirm } = steps.shift()!;
      const next = steps.length ? `h${++tick}` : resume;
      if (confirm) {
        const r = await readSearchState(host, expected.storeId, [{ source: plan.sourceId, plan: plan.id }]);
        if (!r.ok) throw new ContractError(r.failure.message);
        if (!same(r.state.binding)) throw changed();
        const row = r.state.data[0];
        // Absent under the expected identity: drop it. Present after a missing head is inconsistent.
        if (row.exists && row.cleanup.state !== 'deleted') throw new ContractError('The plan list changed during cleanup counting.');
        return { plans: [] as KnownPlan[], visited: 1, nextCursor: next };
      }
      const head = await readPlanHead(host, plan, false, false);
      if (head.ok) {
        if (head.envelope.storeId !== expected.storeId || !same(head.envelope.binding)) throw changed();
        return { plans: [head.plan] as KnownPlan[], visited: 1, nextCursor: next };
      }
      if (head.status !== 404) throw new ContractError(head.failure.message);
      steps.unshift({ plan, confirm: true });
      return { plans: [] as KnownPlan[], visited: 1, nextCursor: `h${++tick}` };
    }
    const start = cursor === null ? 0 : Number(cursor);
    if (!Number.isSafeInteger(start) || start < 0) throw new ContractError('The selection continuation is unreadable.');
    const batch: KnownPlan[] = [];
    for (const p of known.slice(start, start + SEARCH_LIMITS.stateKeys)) {
      if (batch.length && stateBytes(expected.storeId, [...batch, p]) > SEARCH_LIMITS.queryBytes) break;
      batch.push(p);
    }
    const next = start + batch.length;
    if (!batch.length) return { plans: [] as KnownPlan[], visited: 1, nextCursor: null };
    const result = await readSearchState(host, expected.storeId, batch.map(p => ({ source: p.sourceId, plan: p.id })));
    if (!result.ok) throw new ContractError(result.failure.message);
    if (!same(result.state.binding)) throw changed();
    const plans: KnownPlan[] = [];
    for (const [i, row] of result.state.data.entries()) {
      if (!row.exists || row.cleanup.state === 'deleted' || row.revision === null) continue;
      const plan = batch[i];
      if (row.revision === plan.revision) plans.push({ ...plan, cleanup: { state: row.cleanup.state, revision: row.cleanup.revision } });
      else if (moved === 'read') steps.push({ plan, confirm: false });
    }
    resume = next < known.length ? String(next) : null;
    return { plans, visited: batch.length, nextCursor: steps.length ? `h${++tick}` : resume };
  };
}

/** A separate search traversal, never the board search's cursor, pages or counts. */
export function cleanupSearchReader(host: ServiceHost, request: Omit<SearchRequest, 'cursor'>,
  identity: { storeId: string; binding: { sourceId: string | null; verified: boolean } }) {
  let fingerprint: string | null = null;
  return async (cursor: string | null) => {
    const r = { ...request, cursor };
    const body = await call(host, ROUTES.search, searchQuery(r));
    const window = parseSearchWindow(body, r, { ...identity, fingerprint });
    const work = JSON.parse(body).work;
    if (!Number.isSafeInteger(work.planSlots) || work.planSlots < 1 || work.planSlots > 64) throw new ContractError('The search has unreadable scan work.');
    if (window.coverage.gapped) throw new ContractError('Some recorded plans could not be checked.');
    fingerprint = window.fingerprint;
    return { plans: window.hits.map(h => h.plan), visited: work.planSlots as number, nextCursor: window.nextCursor };
  };
}

/**
 * The optional first Needs you window of a list read. `unsupported`: the service does not advertise
 * the capability (never an empty inbox); `unverified`: no verified binding to pin it to; `missing`:
 * asked but not supplied; `invalid`: supplied but refused. Only `ready` carries rows or counts.
 */
export type InboxFirst =
  | { state: 'unsupported' | 'unverified' | 'missing' | 'invalid' }
  | { state: 'ready'; window: InboxWindowView };
/** `count`: the compact count only (no history timing); `rows`: displayed rows with timing. */
export type InboxDemand = 'count' | 'rows';

export type ListResult =
  | { ok: true; health: ReturnType<typeof parseHealth>; read: StoreRead; inbox?: InboxFirst }
  | { ok: true; health: ReturnType<typeof parseHealth>; read: null } // service up, not configured: a setup state, not an empty success
  /** `health`: the capabilities of a health reply that was read before the failure, when there was one. */
  | { ok: false; failure: ReadFailure; health?: ReturnType<typeof parseHealth> };

const toRead = (e: EnvelopeView, plans: PlanView[], truncated: boolean, multiPage = false): StoreRead => ({
  storeId: e.storeId, sources: e.sources, binding: e.binding, captureEnabled: e.captureEnabled, coverage: e.coverage, diagnostics: e.diagnostics, plans, truncated,
  ...(multiPage ? { multiPage: true } : {}),
});

const SETUP_CONFLICT = 'managed-migration-conflict';
const setupRefusal = (): ReadFailure => ({
  kind: 'setup-refused', code: SETUP_CONFLICT, message: 'The progress service reports a conflict in Setup.',
});

/** Null checks availability without plans; {} deliberately reads the unfiltered history board. */
/** `intent`: the surface paints task rows, so it asks for each plan's waiting-delegation token when advertised. */
export async function readList(host: ServiceHost, scope: ListScope | null, maxPages = MAX_LIST_PAGES, inbox?: { demand: InboxDemand; mono: () => number }, intent = false): Promise<ListResult> {
  const readPage = progressRead(host);
  let seen: ReturnType<typeof parseHealth> | undefined;
  try {
    let health = parseHealth(await call(host, ROUTES.health));
    seen = health;
    if (!health.ready && (health.state === 'starting' || health.state === 'refused')) {
      let startingUnsettled = false;
      // New services separate host liveness from data admission. One explicit
      // Setup read validates/retries; polling health alone cannot do that work.
      // Old services omit state and retain their existing request sequence.
      try { await call(host, ROUTES.setup); }
      catch (error) {
        if (error instanceof HttpError && error.code === SETUP_CONFLICT) return { ok: false, failure: setupRefusal(), health };
        // Another surface or setup action can own startup admission. Observe
        // health once, without hiding real refusals or retrying Setup here.
        if (!(health.state === 'starting' && error instanceof HttpError && error.status === 503 && error.code === 'managed-step-unsettled')) throw error;
        startingUnsettled = true;
      }
      health = parseHealth(await call(host, ROUTES.health));
      seen = health;
      // Older services can echo that same transient refusal into their health
      // snapshot. It still grants no data access; preserve any other diagnostic.
      if (startingUnsettled && !health.ready && health.state === 'refused' && health.diagnostics.length === 1 && health.diagnostics[0] === 'managed-step-unsettled') return { ok: true, health, read: null };
    }
    if (!health.ready) {
      // A configured store that cannot open — or fails binding verification — reports its
      // fixed failure code in health diagnostics. That is a classified failure on every
      // surface, never a setup or empty success; genuinely unconfigured services report
      // setup-flow codes ('targets-unverified' and friends) and keep the null-read path.
      const failed = health.state === 'refused' ? health.diagnostics[0] ?? 'storage'
        : health.diagnostics.find(code => code === 'corrupt' || code === 'schema' || code === 'busy' || code === 'storage' || code === 'binding');
      if (failed) {
        if (health.state === 'refused' && failed === SETUP_CONFLICT) return { ok: false, failure: setupRefusal(), health };
        const failure = classify(new HttpError(503, failed));
        return { ok: false, failure: { ...failure, message: failed === 'binding' ? 'The progress service reports its configured store does not match this installation.' : `The progress service reports its store as ${failed}.` }, health };
      }
    }
    if (!health.ready || scope === null) return { ok: true, health, read: null };
    // An older service cannot establish an empty archive; never send it the new query.
    if (scope.archived === 'only' && !health.planCleanup) return { ok: true, health, read: null };
    const base = { limit: LIST_LIMIT, session: scope.session ?? null, directory: scope.session ? null : scope.directory ?? null, archived: health.planCleanup ? scope.archived ?? 'exclude' : null };
    // Older services ignore nothing silently: the extension is requested only when advertised.
    const askInbox = !!inbox && health.needsYouInbox === 1;
    const intentQuery = delegationQuery(delegationVersion(intent, health));
    const childrenQuery: Record<string, string> = health.childPlanProgress === 1 ? { childPlanProgress: '1' } : {};
    const firstBody = await readPage(ROUTES.plans, { ...query(base), ...intentQuery, ...childrenQuery, ...(askInbox ? needsYouListQuery(inbox!.demand === 'rows') : {}) });
    const receivedAt = inbox?.mono() ?? 0;
    const first = parsePlansPage(firstBody);
    const plans = [...first.data];
    let cursor = first.nextCursor;
    for (let pages = 1; cursor && pages < maxPages; pages++) {
      const next = parsePlansPage(await readPage(ROUTES.plans, { ...query({ ...base, cursor }), ...intentQuery, ...childrenQuery }));
      if (next.envelope.storeId !== first.envelope.storeId) throw new ContractError('The progress store changed while reading pages.');
      if (next.envelope.binding.sourceId !== first.envelope.binding.sourceId || next.envelope.binding.verified !== first.envelope.binding.verified) throw new ContractError('The progress binding changed while reading pages.');
      const verification = (e: EnvelopeView) => JSON.stringify(e.sources.map(s => [s.id, s.verified]).sort((a, b) => String(a[0]).localeCompare(String(b[0]))));
      if (verification(next.envelope) !== verification(first.envelope)) throw new ContractError('Recorded source verification changed while reading pages.');
      // Offset paging may see newer revisions; keep the newest copy of each plan.
      for (const p of next.data) {
        const at = plans.findIndex((x) => x.key === p.key);
        if (at < 0) plans.push(p); else if (plans[at].revision < p.revision || (plans[at].cleanup?.revision ?? 0) < (p.cleanup?.revision ?? 0)) plans[at] = p;
      }
      cursor = next.nextCursor;
    }
    const read = toRead(first.envelope, plans, Boolean(cursor), first.nextCursor !== null);
    return { ok: true, health, read, ...(inbox ? { inbox: firstInbox(askInbox, firstBody, read, inbox.demand === 'rows', receivedAt) } : {}) };
  } catch (error) {
    return { ok: false, failure: classify(error), ...(seen ? { health: seen } : {}) };
  }
}

/** The optional summary never fails the ordinary list read it rides on. */
function firstInbox(asked: boolean, body: string, read: Pick<StoreRead, 'storeId' | 'binding'>, timing: boolean, receivedAt: number): InboxFirst {
  if (!asked) return { state: 'unsupported' };
  if (!read.binding.verified || !read.binding.sourceId) return { state: 'unverified' };
  let value: unknown;
  try { value = (JSON.parse(body) as Record<string, unknown>).needsYou; } catch { return { state: 'invalid' }; }
  if (value === undefined || value === null) return { state: 'missing' };
  try { return { state: 'ready', window: parseNeedsYouWindow(value, read, null, timing, receivedAt) }; } catch { return { state: 'invalid' }; }
}

export type InboxWindowResult = { ok: true; window: InboxWindowView } | { ok: false; failure: ReadFailure; status: number | null };

/**
 * One explicit continuation window (GET /v1/needs-you), pinned to the observed store and verified
 * binding and to the counts already shown. 409 means the pinned traversal moved: restart, never
 * retry the cursor. No retry, fallback or follow-up page here.
 */
export async function readNeedsYou(host: ServiceHost, request: NeedsYouRequest, previous: InboxWindowView['counts'] | null, mono: () => number = () => performance.now()): Promise<InboxWindowResult> {
  try {
    const r = { ...request, binding: { ...request.binding } };
    const body = await call(host, NEEDS_YOU_ROUTE, needsYouQuery(r));
    const receivedAt = mono();
    if (body.length > NEEDS_YOU_LIMITS.responseBytes || new TextEncoder().encode(body).length > NEEDS_YOU_LIMITS.responseBytes) throw new ContractError('The inbox reply exceeds its limit.');
    return { ok: true, window: parseNeedsYouWindow(JSON.parse(body), { storeId: r.storeId, binding: r.binding }, previous, r.timing === true, receivedAt) };
  } catch (error) {
    return { ok: false, failure: classify(error), status: error instanceof HttpError ? error.status : null };
  }
}

/** One window of a day (docs/contracts.md, Today). */
export async function readToday(host: ServiceHost, r: TodayRequest): Promise<{ ok: true; reply: TodayWindow | TodayUnchanged } | { ok: false; failure: ReadFailure }> {
  try {
    const body = await call(host, TODAY_ROUTE, query({ storeId: r.storeId, binding: JSON.stringify(r.binding), source: r.source, start: r.start, end: r.end, ...(r.cursor ? { cursor: r.cursor } : {}), ...(r.known ? { known: r.known } : {}) }));
    if (body.length > TODAY_LIMITS.responseBytes) throw new ContractError('The Today reply exceeds its limit.');
    const value: unknown = JSON.parse(body);
    try { return { ok: true, reply: parseToday(value, r) }; } catch { throw new ContractError('The Today reply is not valid.'); }
  } catch (error) { return { ok: false, failure: classify(error) }; }
}

export async function cleanupCall(host: ServiceHost, action: CleanupAction, request: CleanupRequest): Promise<{ ok: true; cleanup: ReturnType<typeof parseCleanupReceipt> } | { ok: false; failure: ReadFailure }> {
  try {
    const body = await call(host, `${ROUTES.plan}/${action}`, undefined, 'POST', cleanupBody(request, action));
    return { ok: true, cleanup: parseCleanupReceipt(body, request, action) };
  } catch (error) { return { ok: false, failure: classify(error) }; }
}

export async function userCancelCall(host: ServiceHost, request: UserCancelRequest, structuralRev: number): Promise<CancelResult> {
  try {
    const body = await call(host, PLAN_USER_CANCEL_PATH, undefined, 'POST', JSON.stringify(request));
    parseUserCancelReceipt(body, request, structuralRev);
    return 'success';
  } catch (error) {
    if (error instanceof HttpError) {
      const { status, code } = error;
      if (status === 409 && ['conflict', 'operation-reused', 'binding', 'closed'].includes(code)) return 'changed';
      if (status === 409 && code === 'disabled') return 'disabled';
      if ((status === 409 && code === 'source-unverified') || (status === 404 && code === 'not-found')) return 'ineligible';
      if ((status === 400 && code === 'invalid') || (status === 401 && code === 'unauthorized') ||
          (status === 405 && code === 'method-not-allowed') || (status === 413 && code === 'request-too-large') ||
          (status === 503 && ['busy', 'corrupt', 'schema', 'storage'].includes(code))) return 'refused';
    }
    return 'uncertain';
  }
}

/** First-page facts only. No partial item, report or link arrays are retained here. */
export type DetailSnapshot = SharedDetailSnapshot<PlanView>;
export type CompleteDetailResult = { ok: true; plan: PlanView; detail: PlanDetail; restarts: number; snapshot: DetailSnapshot | null; sourceVerified?: boolean };
export type DetailResult = CompleteDetailResult | { ok: false; failure: ReadFailure; cause: DetailFailureCause; snapshot: DetailSnapshot | null };

class DetailReadError extends ContractError {
  readonly causeKind: 'revision-restarts' | 'page-cap';
  constructor(kind: DetailReadError['causeKind'], message: string) { super(message); this.causeKind = kind; }
}

function detailFailureCause(error: unknown): DetailFailureCause {
  if (error instanceof DetailReadError) return { kind: error.causeKind };
  if (error instanceof ContractError || error instanceof SyntaxError) return { kind: 'identity-contract' };
  if (error instanceof HttpError && error.status === 404 && error.code === 'not-found') return { kind: 'not-found' };
  if (error instanceof HttpError && error.status === 503) {
    if (error.busy) return { kind: 'store', code: 'busy' };
    const code = error.code;
    return { kind: 'store', code: code === 'unavailable' || code === 'storage' || code === 'binding' || code === 'corrupt' || code === 'schema' ? code : 'unknown' };
  }
  if (classify(error).kind === 'invalid' || classify(error).kind === 'incompatible') return { kind: 'identity-contract' };
  return { kind: 'unreachable-auth' };
}

function detailSnapshot(first: ReturnType<typeof parsePlanPage>): DetailSnapshot | null {
  const c = first.plan.counts;
  // Older replies may omit counts. Never manufacture authoritative totals or a timestamp.
  if (!c || Object.values(c).some((n) => n < 0) || c.done + c.remaining !== c.total || Number.isNaN(Date.parse(first.plan.reportedAt))) return null;
  return {
    plan: first.plan as DetailSnapshot['plan'],
    identity: { storeId: first.envelope.storeId, binding: { ...first.envelope.binding }, sourceId: first.plan.sourceId, planId: first.plan.id },
    captureEnabled: first.envelope.captureEnabled, diagnostics: [...first.envelope.diagnostics],
  };
}

/** Store, source binding and requested plan of one detail page; every page of a read must agree. */
const pageIdentity = (page: ReturnType<typeof parsePlanPage>) => JSON.stringify([page.envelope.storeId, page.envelope.binding.sourceId, page.envelope.binding.verified, page.plan.sourceId, page.plan.id]);
/** Cleanup state and generation of one page (absent on older services). */
const cleanupOf = (plan: PlanView) => `${plan.cleanup?.state ?? 'visible'}:${plan.cleanup?.revision ?? 0}`;

/**
 * Full selected-plan detail. Items and contributions page with one cursor (each nested
 * nextCursor is passed back verbatim; stop when both are null). If the plan revision
 * changes between pages, the read restarts rather than mixing revisions. A page from another
 * store, source binding or plan is refused, even at the same revision: never a joined detail.
 */
export function checkedRelations(relations: PlanDetail['relations'], items: readonly ItemView[]): PlanDetail['relations'] {
  if (!relations) return relations;
  const ids = new Set(items.filter(i => i.kind === 'task').map(i => i.id));
  if (![...relations.requires, ...relations.requiredBy].every(r => ids.has(r.item))) return null;
  if (relations.children?.rows.some(r => !ids.has(r.item))) {
    const { children: _, ...base } = relations;
    return base;
  }
  return relations;
}

export async function readDetail(host: ServiceHost, target: Pick<PlanView, 'sourceId' | 'id'> | import('./session-context.ts').MentionItem, mono: () => number = () => performance.now(), expected?: Pick<StoreRead, 'storeId' | 'binding'>, intent: import('../../shared/delegation-view.ts').DelegationQueryVersion = false, durations = false, relations = false): Promise<DetailResult> {
  const readPage = progressRead(host);
  const address = 'code' in target ? { mention: target.code, citation: target.token } : { source: target.sourceId, plan: target.id };
  let snapshot: DetailSnapshot | null = null;
  let mentionIdentity: string | undefined;
  try {
    for (let restarts = 0; restarts <= MAX_DETAIL_RESTARTS; restarts++) {
      // The delegation overlay and reported durations ride on the first page only (asked only when advertised).
      const first = parsePlanPage(await readPage(ROUTES.plan, { ...query(address), ...delegationQuery(intent), ...durationsQuery(durations), ...(relations ? { planRelations: '1' } : {}) }));
      const plan = 'code' in target ? first.plan : target;
      if (first.plan.sourceId !== plan.sourceId || first.plan.id !== plan.id) throw new ContractError('The progress service answered for another plan.');
      if (expected && (first.envelope.storeId !== expected.storeId || first.envelope.binding.sourceId !== expected.binding.sourceId || first.envelope.binding.verified !== expected.binding.verified
        || !first.envelope.sources.some(s => s.id === plan.sourceId && s.verified))) throw new ContractError('The selected store, binding or recorded source verification changed.');
      snapshot = detailSnapshot(first);
      const identity = pageIdentity(first);
      if ('code' in target) {
        if (mentionIdentity !== undefined && mentionIdentity !== identity) throw new ContractError('The mentioned plan changed while it was read.');
        mentionIdentity = identity;
      }
      // Timing covers the whole plan at this revision; anchor it when the reply arrives.
      const receivedAt = mono();
      const items: ItemView[] = [...first.items.data];
      const contributions: ContributionView[] = [...first.contributions.data];
      let itemsNext = first.items.nextCursor;
      let contribNext = first.contributions.nextCursor;
      let mixed = false;
      for (let pages = 1; (itemsNext || contribNext) && pages < MAX_DETAIL_PAGES; pages++) {
        const cursor = itemsNext ?? contribNext!;
        const next = parsePlanPage(await readPage(ROUTES.plan, query({ ...address, cursor })));
        if (pageIdentity(next) !== identity) throw new ContractError('The progress store changed while the plan was read.');
        if (expected && !next.envelope.sources.some(s => s.id === plan.sourceId && s.verified)) throw new ContractError('Recorded source verification changed while the plan was read.');
        // A progress revision or cleanup generation change mid-read restarts: never a joined detail.
        if (next.plan.revision !== first.plan.revision || cleanupOf(next.plan) !== cleanupOf(first.plan)) { mixed = true; break; }
        if (itemsNext) items.push(...next.items.data);
        if (contribNext) contributions.push(...next.contributions.data);
        itemsNext = itemsNext ? next.items.nextCursor : null;
        contribNext = contribNext ? next.contributions.nextCursor : null;
      }
      if (mixed) continue;
      if (itemsNext || contribNext) throw new DetailReadError('page-cap', 'The plan has more pages than this view reads at once.');
      // The other end may have advanced during paging without changing this plan's pin.
      let relationFacts = first.relations;
      if (relations && (first.items.nextCursor || first.contributions.nextCursor)) {
        const latest = parsePlanPage(await readPage(ROUTES.plan, { ...query(address), planRelations: '1' }));
        if (pageIdentity(latest) !== identity) throw new ContractError('The progress store changed while the plan was read.');
        if (latest.plan.revision !== first.plan.revision || cleanupOf(latest.plan) !== cleanupOf(first.plan)) continue;
        relationFacts = latest.relations;
      }
      const timing = first.timing && Object.fromEntries(Object.entries(first.timing.items).map(([id, t]) => [id, { ...t, receivedAt }]));
      // Same receipt anchor; a cached revisit keeps it, only a new reply supplies a new one.
      const blockedTiming = first.blockedTiming && Object.fromEntries([...first.blockedTiming].map(([id, t]) => [id, { ...t, receivedAt }]));
      // Fixed spans of this final, complete reading only (a restart drops an earlier reply's); joined
      // to current done tasks, so a reopened or skipped task cannot carry one. Never anchored to a clock.
      const reported = durations ? first.reportedDurations : null;
      const done = new Set(items.filter(i => i.kind === 'task' && i.status === 'done').map(i => i.id));
      const reportedDurations = reported && { planMs: reported.planMs, doneMs: new Map([...reported.doneMs].filter(([id]) => done.has(id))) };
      return { ok: true, plan: first.plan, restarts, snapshot, sourceVerified: first.envelope.sources.some(s => s.id === plan.sourceId && s.verified), detail: { key: first.plan.key, revision: first.plan.revision, items, contributions, links: first.links, ...(relations ? { relations: checkedRelations(relationFacts, items) } : {}), ...(timing ? { timing } : {}), ...(blockedTiming ? { blockedTiming } : {}), ...(first.intent ? { intent: first.intent } : {}), ...(reportedDurations ? { reportedDurations } : {}) } };
    }
    throw new DetailReadError('revision-restarts', 'The plan kept changing while it was read.');
  } catch (error) {
    return { ok: false, failure: classify(error), cause: detailFailureCause(error), snapshot };
  }
}

export type DocumentResult = { ok: true; body: DocumentBody } | { ok: false; failure: ReadFailure };

type ReadingIdentity = Pick<StoreRead, 'storeId' | 'binding' | 'sources'>;

function sameReadIdentity(a: ReadingIdentity, b: ReadingIdentity, source: string) {
  return a.storeId === b.storeId && a.binding.sourceId === b.binding.sourceId && a.binding.verified === b.binding.verified &&
    a.sources.find(s => s.id === source)?.verified === b.sources.find(s => s.id === source)?.verified;
}

/**
 * On-demand document text. Continuation pages pin the capture ID returned by the first page, so
 * the text is always one capture; if a newer capture lands mid-read, the service answers those
 * pages as historical and the whole body is reported as an earlier capture.
 */
export async function readDocument(host: ServiceHost, plan: Pick<PlanView, 'sourceId' | 'id' | 'key'>, expected?: ReadingIdentity): Promise<DocumentResult> {
  try {
    const first = parseDocumentPage(await call(host, ROUTES.document, query({ source: plan.sourceId, plan: plan.id })));
    if (expected && !sameReadIdentity(first.envelope, expected, plan.sourceId)) throw new ContractError('The document source or store changed during the read.');
    const captureId = first.document.captureId;
    let text = first.text;
    let cursor = first.nextCursor;
    let historical = first.historical;
    for (let pages = 1; cursor && pages < MAX_DOCUMENT_PAGES; pages++) {
      if (captureId === undefined) throw new ContractError('The document has more pages but no capture to pin them to.');
      const next = parseDocumentPage(await call(host, ROUTES.document, query({ source: plan.sourceId, plan: plan.id, cursor, capture: captureId })));
      if (!sameReadIdentity(next.envelope, first.envelope, plan.sourceId) || next.document.captureId !== captureId) {
        throw new ContractError('The document source, store or capture changed during the read.');
      }
      text = (text ?? '') + (next.text ?? '');
      historical ||= next.historical;
      cursor = next.nextCursor;
    }
    if (cursor) throw new ContractError('The document is longer than this view reads at once.');
    return { ok: true, body: { key: plan.key, captureId, text, historical, ref: first.document } };
  } catch (error) {
    return { ok: false, failure: classify(error) };
  }
}

export type HistoryResult = { ok: true; entries: HistoryEntry[]; gap?: boolean; truncated: boolean } | { ok: false; failure: ReadFailure };

export async function readTaskHistory(host: ServiceHost, r: PlanActivityRequest, item: string, older?: string) {
  const from = older ? Number(older.split('.')[0]) : r.through;
  const page = async (cursor?: string) => parseTaskHistory(await call(host, ROUTES.history,
    query({ source: r.source, plan: r.plan, through: r.through, item, older: cursor })), r, item, from);
  const first = await page(older);
  if (!first.resume) return first;
  const resumed = await page(first.resume);
  if (resumed.resume) throw new ContractError('Invalid task history continuation.');
  return resumed;
}

export async function readTimelinePage(host: ServiceHost, r: TimelineRequest): Promise<CaptureRead<TimelinePage>> {
  try { return { ok: true, value: parseTimelinePage(await call(host, PLAN_TIMELINE_ROUTE, query({ ...r, binding: JSON.stringify(r.binding) })), r) }; }
  catch (error) { return { ok: false, failure: classify(error) }; }
}

export async function readPlanInsights(host: ServiceHost, r: PlanActivityRequest) {
  return parsePlanInsights(await call(host, ROUTES.history, query({ source: r.source, plan: r.plan, through: r.through, insights: '1' })), r);
}

export async function readPlanActivity(host: ServiceHost, r: PlanActivityRequest) {
  try {
    const body = await call(host, ROUTES.history, query({ source: r.source, plan: r.plan, through: r.through }));
    return { ok: true as const, ...parsePlanActivity(body, r) };
  } catch {
    // A legacy server's 404 is indistinguishable from a lost plan here. Neither is
    // authoritative for the list or other parts of the reading.
    return { ok: false as const };
  }
}

/** Read a suffix through the listed revision; keep wire order for transition labels in historyBlock. */
export async function readHistory(host: ServiceHost, plan: Pick<PlanView, 'sourceId' | 'id' | 'revision'>, maxPages = 5, scopeCounts = false, expected?: ReadingIdentity): Promise<HistoryResult> {
  try {
    if (!Number.isSafeInteger(plan.revision) || plan.revision < 1 || !Number.isSafeInteger(maxPages) || maxPages < 1 || maxPages > 5) throw new ContractError('Invalid history read boundary.');
    // Committed revisions start at 1 and append atomically, without per-row retention.
    // The route cursor remains a row offset, NOT a revision. Verify the suffix rather
    // than trusting that equivalence for a damaged, imported or future sparse store.
    const start = Math.max(0, plan.revision - maxPages * LIST_LIMIT);
    const entries: HistoryEntry[] = [];
    let identity = expected;
    const checkedPage = (body: string) => {
      const page = parseHistoryPage(body);
      const current = page.envelope;
      identity ??= current;
      if (!sameReadIdentity(current, identity, plan.sourceId)) {
        throw new ContractError('The history source or store changed during the read.');
      }
      return page;
    };
    if (scopeCounts) {
      for (let afterRevision = start; afterRevision < plan.revision; afterRevision += LIST_LIMIT) {
        const limit = Math.min(LIST_LIMIT, plan.revision - afterRevision);
        const page = checkedPage(await call(host, ROUTES.history, query({ source: plan.sourceId, plan: plan.id, limit, scopeCounts: '1', afterRevision })));
        let previous = afterRevision;
        for (const row of page.data) {
          if (row.revision <= previous || row.revision > afterRevision + limit) throw new ContractError('Invalid revision window.');
          entries.push(row); previous = row.revision;
        }
      }
      return { ok: true, entries, truncated: start > 0, gap: entries.length !== plan.revision - start || entries.some(entry => !entry.counts) };
    }
    let cursor: string | null = start ? String(start) : null;
    let pages = 0;
    do {
      const page = checkedPage(await call(host, ROUTES.history, query({ source: plan.sourceId, plan: plan.id, cursor, limit: LIST_LIMIT })));
      for (const entry of page.data) {
        if (entries.at(-1)?.revision === plan.revision) break;
        if (entry.revision !== start + entries.length + 1) throw new ContractError('The recorded history is incomplete.');
        entries.push(entry);
      }
      // Reports appended during the read belong to the next listed revision, not this visit.
      if (entries.at(-1)?.revision === plan.revision) break;
      cursor = page.nextCursor;
      if (cursor !== null && cursor !== String(start + entries.length)) throw new ContractError('The recorded history cursor changed.');
      pages++;
    } while (cursor && pages < maxPages);
    if (entries.at(-1)?.revision !== plan.revision) throw new ContractError('The recorded history is incomplete.');
    return { ok: true, entries, truncated: start > 0 };
  } catch (error) {
    return { ok: false, failure: classify(error) };
  }
}

/** `conflict`: store or cleanup generation moved; `not-found`: the plan is missing or deleted. */
export type DigestResult = { ok: true; digest: DigestView } | { ok: false; failure: ReadFailure; status: number | null };

/** One pinned, bounded comparison (GET /v1/change-digest). No continuation, retry or fallback. */
export async function readChangeDigest(host: ServiceHost, request: DigestRequest): Promise<DigestResult> {
  try {
    return { ok: true, digest: parseChangeDigest(await call(host, ROUTES.changeDigest, digestQuery(request)), request) };
  } catch (error) {
    return { ok: false, failure: classify(error), status: error instanceof HttpError ? error.status : null };
  }
}

/** `status` 409 means the store, binding, cursor or a pinned in-plan position moved: refresh, never retry the cursor. */
export type SearchWindowResult = { ok: true; window: SearchWindowView } | { ok: false; failure: ReadFailure; status: number | null };

/** One bounded search window (GET /v1/search). No continuation, retry or fallback here. */
export async function readSearchWindow(host: ServiceHost, request: SearchRequest, expect: Parameters<typeof parseSearchWindow>[2]): Promise<SearchWindowResult> {
  try {
    return { ok: true, window: parseSearchWindow(await call(host, ROUTES.search, searchQuery(request)), request, expect) };
  } catch (error) {
    return { ok: false, failure: classify(error), status: error instanceof HttpError ? error.status : null };
  }
}

export type SearchStateResult = { ok: true; state: SearchStateView; inbox?: InboxFirst } | { ok: false; failure: ReadFailure; status: number | null };

/** Point-lookup freshness of at most 50 displayed keys (GET /v1/search-state). Failure is never "missing". */
export async function readSearchState(host: ServiceHost, storeId: string, keys: SearchKeyView[], inbox?: { demand: InboxDemand; mono: () => number }, relations = false): Promise<SearchStateResult> {
  try {
    const body = await call(host, ROUTES.searchState, { ...searchStateQuery(storeId, keys), ...(inbox ? needsYouListQuery(inbox.demand === 'rows') : {}), ...(relations ? { planRelations: '1' } : {}) });
    const receivedAt = inbox?.mono() ?? 0;
    const state = parseSearchState(body, storeId, keys, relations);
    return { ok: true, state, ...(inbox ? { inbox: firstInbox(true, body, state, inbox.demand === 'rows', receivedAt) } : {}) };
  } catch (error) {
    return { ok: false, failure: classify(error), status: error instanceof HttpError ? error.status : null };
  }
}

export type PlanHeadResult = { ok: true; envelope: EnvelopeView; plan: PlanView; intent?: PlanDetail['intent']; relations?: PlanDetail['relations'] } | { ok: false; failure: ReadFailure; status: number | null };

/**
 * Review preflight: the FIRST page of /v1/plan only, validated envelope and plan metadata. Item and
 * contribution cursors are never followed: one bounded live read, not a detail or history download.
 * Task-row readers may opt into the validated intent overlay and its token on this same head.
 * `mention`: address the plan by its composer citation, so an expired or removed citation is refused.
 */
export async function readPlanHead(host: ServiceHost, plan: Pick<PlanView, 'sourceId' | 'id'>, intent: import('../../shared/delegation-view.ts').DelegationQueryVersion = false, retryBusy = true, relations = false, mention?: import('./session-context.ts').MentionItem): Promise<PlanHeadResult> {
  try {
    const q = { ...query(mention ? { mention: mention.code, citation: mention.token } : { source: plan.sourceId, plan: plan.id }), ...delegationQuery(intent), ...(relations ? { planRelations: '1' } : {}) };
    // Cleanup counting deliberately spends exactly one request per budgeted step.
    const first = parsePlanPage(await (retryBusy ? progressRead(host)(ROUTES.plan, q) : call(host, ROUTES.plan, q)));
    if (first.plan.sourceId !== plan.sourceId || first.plan.id !== plan.id) throw new ContractError('The progress service answered for another plan.');
    return { ok: true, envelope: first.envelope, plan: intent ? { ...first.plan, delegationToken: first.intent?.token } : first.plan, ...(intent ? { intent: first.intent } : {}), ...(relations ? { relations: first.relations } : {}) };
  } catch (error) {
    return { ok: false, failure: classify(error), status: error instanceof HttpError ? error.status : null };
  }
}

export type SetupResult = { ok: true; setup: SetupView } | { ok: false; code: string; failure?: ReadFailure; lastAction?: SetupView['lastAction'] };

/** Negotiated capture is bodyless; other managed actions send only storeRoot and reviewed consent. */
export async function setupCall(host: ServiceHost, action: SetupAction | null, targets: SetupTargets | null = null, confirmed = false, expected?: string, managedMigrationSteps?: 1): Promise<SetupResult> {
  try {
    if (managedMigrationSteps === 1 && (action === 'managed-disable' || action === 'managed-enable')) {
      // These authenticated routes select/revalidate the current binding under
      // the writer fence. Consent is the UI confirmation, not an inspect nonce.
      if (!confirmed) return { ok: false, code: 'confirmation-required' };
      const enabled = action === 'managed-enable';
      const reply = JSON.parse(await call(host, `/v1/capture/${enabled ? 'enable' : 'disable'}`, undefined, 'POST'));
      if (!isRec(reply) || reply.ok !== true || reply.captureEnabled !== enabled) throw new ContractError('Invalid capture control reply.');
      return { ok: true, setup: parseSetup(await call(host, ROUTES.setup)) };
    }
    const request = action?.startsWith('managed-') ? JSON.stringify({ ...(targets?.storeRoot ? {storeRoot:targets.storeRoot} : {}), ...(action !== 'managed-inspect' ? {confirmed,expected} : {}) }) : setupBody(targets, confirmed);
    const body = action ? await call(host, `${ROUTES.setup}/${action}`, undefined, 'POST', request) : await call(host, ROUTES.setup);
    return { ok: true, setup: parseSetup(body) };
  } catch (error) {
    if (error instanceof HttpError) return { ok: false, code: error.code, ...(error.lastAction ? {lastAction:error.lastAction} : {}) };
    const failure = classify(error);
    return { ok: false, code: failure.code, failure };
  }
}

export type CaptureRead<T> = { ok: true; value: T } | { ok: false; failure: ReadFailure };
export async function readCaptureIndex(host: ServiceHost, request: CaptureRequest, cursor?: string): Promise<CaptureRead<CaptureIndex>> {
  try { return { ok: true, value: parseCaptureIndex(await call(host, CAPTURE_ROUTES.index, captureQuery(request, { cursor })), request) }; }
  catch (error) { return { ok: false, failure: classify(error) }; }
}
export async function readCaptureComparison(host: ServiceHost, request: CaptureRequest, before: number, after: number): Promise<CaptureRead<CaptureComparison>> {
  try { return { ok: true, value: parseCaptureComparison(await call(host, CAPTURE_ROUTES.comparison, captureQuery(request, { before, after })), request, before, after) }; }
  catch (error) { return { ok: false, failure: classify(error) }; }
}

/** One bounded sub-agent run page; never a census of every child (docs/contracts.md, runs revision 1). */
export async function readRuns(host: ServiceHost, request: RunRequest, cursor?: string): Promise<CaptureRead<RunRead>> {
  try { return { ok: true, value: parseRunRead(await call(host, RUN_ROUTES.read, runQuery(request, cursor)), request) }; }
  catch (error) { return { ok: false, failure: classify(error) }; }
}
/** One explicit store-wide recording-gap acknowledgement, through the same guarded proxy. */
export async function dismissRunLoss(host: ServiceHost, request: DismissLossRequest): Promise<{ ok: true; value: DismissLossReply } | { ok: false; failure: ReadFailure; conflict: boolean }> {
  try { return { ok: true, value: parseDismissLossReply(await call(host, RUN_ROUTES.dismissLoss, undefined, 'POST', dismissLossBody(request)), request) }; }
  catch (error) { return { ok: false, failure: classify(error), conflict: error instanceof HttpError && error.status === 409 }; }
}
/** Asks the companion for one bounded metadata-only history pass; the service coalesces repeats. */
export async function requestReconcile(host: ServiceHost, request: ReconcileRequest): Promise<{ ok: true } | { ok: false; failure: ReadFailure }> {
  try { await call(host, RUN_ROUTES.reconcile, undefined, 'POST', reconcileBody(request)); return { ok: true }; }
  catch (error) { return { ok: false, failure: classify(error) }; }
}
export type PlanGraphResult = { ok: true; graph: PlanGraphRead } | { ok: false; reason: 'unavailable' | 'conflict' | 'not-found' | 'invalid' | 'read-failed'; failure: ReadFailure; status: number | null };

/** One pinned read using already observed capability. No health fetch, retries or fallback. */
export async function readPlanGraph(host: ServiceHost, health: { readonly planGraph?: unknown } | null, expected: Readonly<PlanGraphRequest>): Promise<PlanGraphResult> {
  if (health?.planGraph !== 1) return { ok: false, reason: 'unavailable', failure: { kind: 'unavailable', code: 'GRAPH_UNAVAILABLE', message: 'Plan graph data is unavailable.' }, status: null };
  try {
    // Capture the pin before awaiting the host, even if a caller mutates its own object later.
    const r = { ...expected, binding: { ...expected.binding } };
    const body = await call(host, '/v1/plan-graph', planGraphQuery(r));
    return { ok: true, graph: parsePlanGraph(body, r) };
  } catch (error) {
    const status = error instanceof HttpError ? error.status : null;
    const failure = classify(error);
    return { ok: false, reason: status === 409 ? 'conflict' : status === 404 ? 'not-found' : error instanceof ContractError || failure.kind === 'invalid' || failure.kind === 'incompatible' ? 'invalid' : 'read-failed', failure, status };
  }
}

// ---------------------------------------------------------------------------------------------
// OpenSpec change reading (shared/openspec.ts). Four authenticated POST reads through the same
// host proxy as every other request. A directory travels only in the POST body, never in a query.
// There is no timer and no retry here: a read happens when the reader opens a list or a change or
// asks to refresh, and a busy service is reported, not retried.
// ---------------------------------------------------------------------------------------------

export type OpenSpecFailureReason =
  /** The service does not advertise OpenSpec reading: nothing was sent, and nothing may say the worktree has no changes. */
  | 'unsupported'
  /** The frame retired this read (session, worktree, store, account or workspace list changed): its reply was dropped. */
  | 'retired'
  /** 409 `conflict`: a stale root token or a root that changed during the read. */
  | 'conflict'
  /** The evidence route's own 409 refusals: the progress store or its source binding, not the OpenSpec root. */
  | 'binding' | 'source-unverified'
  | 'not-found' | 'invalid' | 'busy'
  /** A reply that is not valid JSON or breaks the contract; nothing of it is kept. */
  | 'malformed'
  | 'failed';
export type OpenSpecRead<T> = { ok: true; reply: T } | { ok: false; reason: OpenSpecFailureReason; failure: ReadFailure; status: number | null };
/** A conflict returns the reader to the stage board: the list is read once more and handed back with the refusal. `list` is null when the read was retired first. */
export type OpenSpecConflictRead = Extract<OpenSpecRead<never>, { ok: false }> & { reason: 'conflict'; list: OpenSpecRead<ChangesReply> | null };
export type OpenSpecChecked<T> = { ok: true; reply: T } | (Extract<OpenSpecRead<never>, { ok: false }> & { list?: undefined }) | OpenSpecConflictRead;

const unsupportedRead = (): Extract<OpenSpecRead<never>, { ok: false }> =>
  ({ ok: false, reason: 'unsupported', failure: { kind: 'unavailable', code: 'OPENSPEC_UNAVAILABLE', message: 'OpenSpec reading is unavailable.' }, status: null });
const retiredRead = (): Extract<OpenSpecRead<never>, { ok: false }> =>
  ({ ok: false, reason: 'retired', failure: { kind: 'unavailable', code: 'RETIRED', message: 'The OpenSpec reading was retired.' }, status: null });

function openSpecReason(error: unknown): OpenSpecFailureReason {
  if (error instanceof HttpError) {
    if (error.status === 409 && error.code === 'conflict') return 'conflict';
    if (error.status === 409 && error.code === 'binding') return 'binding';
    if (error.status === 409 && error.code === 'source-unverified') return 'source-unverified';
    if (error.status === 404 && error.code === 'not-found') return 'not-found';
    if (error.status === 400 && error.code === 'invalid') return 'invalid';
    if (error.busy) return 'busy';
    return 'failed';
  }
  return error instanceof ContractError || error instanceof SyntaxError ? 'malformed' : 'failed';
}

async function openSpecCall<T>(host: ServiceHost, health: { readonly openspecChanges?: unknown } | null | undefined, path: string, build: () => string, parse: (body: string) => T): Promise<OpenSpecRead<T>> {
  if (!openSpecEnabled(health)) return unsupportedRead();
  if (host.isReadCurrent?.() === false) return retiredRead();
  try {
    const body = build();
    const reply = await call(host, path, undefined, 'POST', body);
    // A reply that lands after the frame retired the read is dropped before it is even parsed.
    if (host.isReadCurrent?.() === false) return retiredRead();
    return { ok: true, reply: parse(reply) };
  } catch (error) {
    // A refusal that lands after retirement is as late as a reply: dropped, not acted on (no re-read of the list).
    if (host.isReadCurrent?.() === false) return retiredRead();
    return { ok: false, reason: openSpecReason(error), failure: classify(error), status: error instanceof HttpError ? error.status : null };
  }
}

export const readOpenSpecChanges = (host: ServiceHost, health: { readonly openspecChanges?: unknown } | null | undefined, request: ChangesRequest): Promise<OpenSpecRead<ChangesReply>> =>
  openSpecCall(host, health, OPENSPEC_ROUTES.changes, () => openSpecChangesBody(request), body => parseOpenSpecChanges(body, request));

/** The list a conflict falls back to: the same directory and store, first page of the active changes. */
function relistRequest(request: ChangeRequest): ChangesRequest {
  return { directory: request.directory, ...(request.identity.origin.kind === 'store' ? { store: request.identity.origin.storeId } : {}) };
}

async function checkedRead<R extends ChangeRequest, T>(host: ServiceHost, health: { readonly openspecChanges?: unknown } | null | undefined, request: R, read: () => Promise<OpenSpecRead<T>>): Promise<OpenSpecChecked<T>> {
  const result = await read();
  if (result.ok || result.reason !== 'conflict') return result;
  // The root changed or its token is stale: one re-read of the list, never a retry of the change.
  const list = host.isReadCurrent?.() === false ? null : await readOpenSpecChanges(host, health, relistRequest(request));
  return { ...result, reason: 'conflict', list };
}

export const readOpenSpecChange = (host: ServiceHost, health: { readonly openspecChanges?: unknown } | null | undefined, request: ChangeRequest): Promise<OpenSpecChecked<ChangeReply>> =>
  checkedRead(host, health, request, () => openSpecCall(host, health, OPENSPEC_ROUTES.change, () => openSpecChangeBody(request), body => parseOpenSpecChange(body, request)));

/** One page of one document. */
export const readOpenSpecDocumentPage = (host: ServiceHost, health: { readonly openspecChanges?: unknown } | null | undefined, request: DocumentRequest): Promise<OpenSpecChecked<OpenSpecDocumentPage>> =>
  checkedRead(host, health, request, () => openSpecCall(host, health, OPENSPEC_ROUTES.document, () => openSpecDocumentBody(request), body => parseOpenSpecDocument(body, request)));

/** Evidence is its own read: a refusal here (binding, unverified source) never hides the change's own facts. */
export const readOpenSpecEvidence = (host: ServiceHost, health: { readonly openspecChanges?: unknown } | null | undefined, request: EvidenceRequest): Promise<OpenSpecChecked<EvidenceReply>> =>
  checkedRead(host, health, request, () => openSpecCall(host, health, OPENSPEC_ROUTES.evidence, () => openSpecEvidenceBody(request), body => parseOpenSpecEvidence(body, request)));

/** Pages to follow for one document: the document limit over the smallest page, with room for a short last page. */
export const MAX_OPENSPEC_DOCUMENT_PAGES = Math.ceil(OPENSPEC_LIMITS.documentBytes / TEXT_CAPS.documentPage) * 2;
export interface OpenSpecDocumentText {
  id: string; path: string; text: string;
  /** The service shortened a page. */
  shortened: boolean;
  /** False when a bound ended the read before the last page, or the document was not read. */
  complete: boolean;
  /** Set when the document was listed but could not be read: the text is then empty and this is never an empty complete document. */
  notRead: Completeness | null;
}

/** A whole document for the existing reader: the pages are followed in order, bounded, and joined. Any failed page fails the read; nothing partial is returned. A page that says the document was not read ends the read as not read, with its reason. */
export async function readOpenSpecDocumentText(host: ServiceHost, health: { readonly openspecChanges?: unknown } | null | undefined, request: Omit<DocumentRequest, 'cursor'>): Promise<OpenSpecChecked<OpenSpecDocumentText>> {
  let cursor: string | undefined;
  const seen = new Set<string>();
  let text = '', shortened = false, path = '', again = false;
  for (let pages = 0; pages < MAX_OPENSPEC_DOCUMENT_PAGES; pages++) {
    const page = await readOpenSpecDocumentPage(host, health, { ...request, ...(cursor !== undefined ? { cursor } : {}) });
    if (!page.ok) return page;
    // The file changed while its pages were read: once more from its start, as it is now.
    if (page.reply.completeness && cursor !== undefined && !again) { again = true; cursor = undefined; text = ''; shortened = false; pages = -1; seen.clear(); continue; }
    if (page.reply.completeness) return { ok: true, reply: { id: page.reply.id, path: page.reply.path, text: '', shortened: false, complete: false, notRead: page.reply.completeness } };
    if (pages > 0 && page.reply.path !== path) return { ok: false, reason: 'malformed', failure: classify(new ContractError('The OpenSpec document changed between pages.')), status: null };
    path = page.reply.path; text += page.reply.text; shortened ||= page.reply.shortened;
    if (page.reply.next === null) return { ok: true, reply: { id: page.reply.id, path, text, shortened, complete: true, notRead: null } };
    if (seen.has(page.reply.next)) return { ok: false, reason: 'malformed', failure: classify(new ContractError('The OpenSpec document continuation repeats.')), status: null };
    seen.add(page.reply.next); cursor = page.reply.next;
  }
  return { ok: true, reply: { id: request.document, path, text, shortened, complete: false, notRead: null } };
}

// ---------------------------------------------------------------------------------------------
// Beads issue reading (shared/beads.ts). Two authenticated POST reads, asked for only when the reader opens the list or an
// issue, or refreshes. No timer and no retry; a refusal is reported.
// ---------------------------------------------------------------------------------------------

export type BeadsFailureReason =
  /** The service does not advertise Beads reading: nothing was sent, and nothing is said about the project. */
  | 'unsupported'
  /** The frame moved on (session, folder, account or workspace list): the reply was dropped. */
  | 'retired'
  /** 409: the store is not the one that was listed any more, or it was replaced during the read. */
  | 'conflict'
  | 'busy' | 'invalid'
  /** A reply that is no JSON or breaks the contract; nothing of it is kept. */
  | 'malformed'
  | 'failed';
export type BeadsRead<T> = { ok: true; reply: T } | { ok: false; reason: BeadsFailureReason };
type BeadsHealth = { readonly beadsIssues?: unknown } | null | undefined;

const beadsCall = <T>(host: ServiceHost, health: BeadsHealth, path: string, build: () => string, parse: (body: string) => T): Promise<BeadsRead<T>> =>
  planCall(host, beadsEnabled(health), path, build, parse);
/** One read of another tool's plans, Beads issues and plan files alike: every way it can fail has its word. */
async function planCall<T>(host: ServiceHost, enabled: boolean, path: string, build: () => string, parse: (body: string) => T): Promise<BeadsRead<T>> {
  if (!enabled) return { ok: false, reason: 'unsupported' };
  const retired = () => host.isReadCurrent?.() === false;
  if (retired()) return { ok: false, reason: 'retired' };
  try {
    const body = await call(host, path, undefined, 'POST', build());
    if (retired()) return { ok: false, reason: 'retired' };
    return { ok: true, reply: parse(body) };
  } catch (error) {
    // A refusal that lands after retirement is as late as a reply.
    if (retired()) return { ok: false, reason: 'retired' };
    if (error instanceof HttpError) return { ok: false, reason: error.status === 409 && error.code === 'conflict' ? 'conflict' : error.busy ? 'busy' : error.status === 400 && error.code === 'invalid' ? 'invalid' : 'failed' };
    return { ok: false, reason: error instanceof ContractError || error instanceof SyntaxError ? 'malformed' : 'failed' };
  }
}
/** Which of the folders use the tools asked for, or null when it could not be learned. */
export async function readPlanningTools(host: ServiceHost, request: PlanningToolsRequest): Promise<PlanningToolsReply | null> {
  try { return parsePlanningToolsReply(JSON.parse(await call(host, PLANNING_TOOLS_ROUTE, undefined, 'POST', JSON.stringify(request))), request); } catch { return null; }
}
export const readBeadsRoots = (host: ServiceHost, health: BeadsHealth, request: BeadsRootsRequest): Promise<BeadsRead<BeadsRootsReply>> =>
  beadsCall(host, health, BEADS_ROUTES.roots, () => beadsRootsBody(request), body => beadsReply(parseBeadsRootsReply(body)));
export const readBeadsGraph = (host: ServiceHost, health: BeadsHealth, request: BeadsGraphRequest): Promise<BeadsRead<BeadsGraphReply>> =>
  beadsCall(host, health, BEADS_ROUTES.graph, () => beadsGraphBody(request), body => beadsReply(parseBeadsGraphReply(body, request)));


// ---------------------------------------------------------------------------------------------
// Plan files of Spec Kit, Superpowers, Oh My OpenAgent, OmO-Slim and GSD (shared/project-plans.ts): three authenticated POST
// reads under the same rules. The contract's own strict parsers read the replies.
// ---------------------------------------------------------------------------------------------

export type PlanReadFailure = BeadsFailureReason;
export type PlanRead<T> = BeadsRead<T>;
type FilePlansHealth = { readonly projectPlans?: unknown } | null | undefined;

function filePlanCall<Q, T>(host: ServiceHost, health: FilePlansHealth, route: ProjectPlanRoute, request: Q, valid: (body: unknown) => Q | null, parse: (value: unknown, request: Q) => T | null): Promise<PlanRead<T>> {
  return planCall(host, projectPlansEnabled(health), PROJECT_PLAN_ROUTES[route], () => {
    const body = valid(request);
    if (!body) throw new ContractError('A project plan request is unusable.');
    return JSON.stringify(body);
  }, body => {
    const reply = parse(JSON.parse(body), request);
    if (!reply) throw new ContractError('The project plan reply is unreadable.');
    return reply;
  });
}
export const readProjectPlans = (host: ServiceHost, health: FilePlansHealth, request: ProjectPlanListRequest): Promise<PlanRead<ProjectPlanListReply>> =>
  filePlanCall(host, health, 'list', request, parseProjectPlanListRequest, parseProjectPlanListReply);
export const readProjectPlan = (host: ServiceHost, health: FilePlansHealth, request: ProjectPlanRequest): Promise<PlanRead<ProjectPlanReply>> =>
  filePlanCall(host, health, 'plan', request, parseProjectPlanRequest, parseProjectPlanReply);

/** A page holds less than a document may, and a page may end early at a character's edge. */
const MAX_PLAN_DOCUMENT_PAGES = Math.ceil(PROJECT_PLAN_LIMITS.documentBytes / TEXT_CAPS.documentPage) * 2;
/** `text` is null for a document that was not read: `reason` says why, or null when the plan has it no more. */
export interface ProjectPlanDocumentText { path: string | null; text: string | null; /** All of it was read. */ complete: boolean; reason: ProjectPlanGapReason | null }
/** Reads one document to its end, page after page, or as far as it goes. */
export async function readProjectPlanDocument(host: ServiceHost, health: FilePlansHealth, request: Omit<ProjectPlanDocumentRequest, 'cursor'>): Promise<PlanRead<ProjectPlanDocumentText>> {
  let text = '', path: string | null = null, cursor: string | null = null, again = false;
  const seen = new Set<string>();
  for (let pages = 0; pages < MAX_PLAN_DOCUMENT_PAGES; pages++) {
    const read: PlanRead<{ page: { path: string; text: string; next: string | null } | null; reason: ProjectPlanGapReason | null }> =
      await filePlanCall(host, health, 'document', { ...request, cursor }, parseProjectPlanDocumentRequest, parseProjectPlanDocumentReply);
    if (!read.ok) return read;
    const page: { path: string; text: string; next: string | null } | null = read.reply.page, { reason } = read.reply;
    // The file changed while its pages were read: once more from its start, as it is now.
    if (!page && cursor !== null && !again) { again = true; cursor = null; text = ''; path = null; pages = -1; seen.clear(); continue; }
    if (!page) return { ok: true, reply: { path, text: path === null ? null : text, complete: false, reason } };
    // The file was replaced by another between two pages, or the pages go in a circle.
    if ((path !== null && page.path !== path) || (page.next !== null && seen.has(page.next))) return { ok: false, reason: 'malformed' };
    path = page.path; text += page.text;
    if (page.next === null) return { ok: true, reply: { path, text, complete: reason === null, reason } };
    seen.add(page.next); cursor = page.next;
  }
  return { ok: true, reply: { path, text, complete: false, reason: 'bound-reached' } };
}
