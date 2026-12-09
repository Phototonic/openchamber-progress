// Reported evidence for one OpenSpec change (service side of the evidence route).
//
// Reports stay separate evidence: this module only reads. It links a reported plan to a change by the
// plan's recorded document path, compared as text with the root the service resolved (never opened,
// `stat`ed or resolved, so it imports no file-system or path module), and it attaches a reported task to
// a source task only by unique normalised text. Every fact comes from an existing Store read, within the
// fixed bounds below; a bound or a failed read marks the reply incomplete. Nothing is written or cached.
import { archiveChangeName, capText, jsonBytes, OPENSPEC_LIMITS, takeWithinBudget, TEXT_CAPS, type ChangeIdentity, type EvidenceLookup, type EvidenceReply, type FacadeResult, type LinkedPlan, type ReasonCode, type RefusalCode, type TaskEvidence, type TaskRef, type UnattachedPlan, type UnmatchedReportedTask } from '../shared/openspec.ts';
import { LIMITS, validBlockerAnnotation, type Item, type PlanSummary } from '../shared/progress.ts';
import type { Store } from '../shared/store.ts';
import { blockedTiming } from './blocked-timing.ts';
import { taskTiming } from './task-timing.ts';

/** Fixed bounds. A page is the Store's largest page; the second pass is the wider one. */
export interface EvidenceLimits {
  /** Plans per Store list page. */
  pageSize: number;
  /** Pages of the first pass (plans recorded for the root's own directory), per archive state. */
  firstPassPages: number;
  /** Pages of the second pass (the rest of the source, no directory filter), per archive state. */
  secondPassPages: number;
  /** Linked plans whose tasks are read, and unattached plans listed. */
  linkedPlans: number;
  unattachedPlans: number;
  /** Store history reads (one per matched done task) that date a done task. */
  historyReads: number;
  /** The reply budget in bytes; what does not fit is counted and marked. */
  replyBytes: number;
}
export const EVIDENCE_LIMITS: EvidenceLimits = {
  pageSize: LIMITS.maxPageSize, firstPassPages: 4, secondPassPages: 10, linkedPlans: 20, unattachedPlans: 20, historyReads: 16, replyBytes: OPENSPEC_LIMITS.replyBytes,
};

/** What `setup.currentForRequest()` yields: the open Store of this request, or none. Nothing is kept between requests. */
export type StoreGetter = () => Store | null | Promise<Store | null>;
export interface EvidenceOptions { store: StoreGetter; limits?: Partial<EvidenceLimits>; now?: () => Date }

// ---------------------------------------------------------------------------------------------
// Pure text rules
// ---------------------------------------------------------------------------------------------

/** A recorded path as text: Windows-shaped text (drive or UNC) gets `/` separators and an upper-case drive letter; nothing else changes and no case is ever folded. */
function spelled(text: string): string | null {
  if (typeof text !== 'string' || text.length === 0 || text.includes('\0')) return null;
  if (/^[A-Za-z]:[\\/]/.test(text) || text.startsWith('\\\\')) return text.replaceAll('\\', '/').replace(/^[a-z]:/, drive => drive.toUpperCase());
  return text.startsWith('/') ? text : null;
}

export type RecordedTarget =
  | { kind: 'active'; name: string }
  | { kind: 'archive'; entry: string };

/**
 * What a recorded document path names inside the root, by text alone: a file inside
 * `<root>/openspec/changes/<name>/` or `<root>/openspec/changes/archive/<entry>/`. Dot, empty and
 * parent segments, a path that is the folder itself, and a path outside the root name nothing.
 */
export function recordedTarget(recorded: string, rootPath: string): RecordedTarget | null {
  const base = spelled(rootPath); const path = spelled(recorded);
  if (base === null || path === null) return null;
  const prefix = `${base.endsWith('/') ? base : `${base}/`}openspec/changes/`;
  if (!path.startsWith(prefix)) return null;
  const segments = path.slice(prefix.length).split('/');
  if (segments.some(segment => segment === '' || segment === '.' || segment === '..')) return null;
  if (segments[0] === 'archive') return segments.length >= 3 ? { kind: 'archive', entry: segments[1]! } : null;
  return segments.length >= 2 ? { kind: 'active', name: segments[0]! } : null;
}

export type Verdict = 'linked' | 'moved' | 'ambiguous' | 'none';

/**
 * Where a recorded target stands for the change asked about. `archiveEntries` are archive folder names as
 * they are on disk (with the leading date); the asked change itself counts as present.
 */
export function classifyTarget(target: RecordedTarget, identity: ChangeIdentity, activeNames: readonly string[], archiveEntries: readonly string[]): Verdict {
  if (target.kind === 'archive') return identity.archive === target.entry ? 'linked' : 'none';
  const name = target.name;
  const entries = new Set(archiveEntries); if (identity.archive !== null) entries.add(identity.archive);
  const twins = [...entries].filter(entry => archiveChangeName(entry) === name);
  const present = activeNames.includes(name) || (identity.archive === null && identity.name === name);
  const asked = identity.name === name;
  if (present) {
    if (twins.length === 0) return identity.archive === null && asked ? 'linked' : 'none';
    return asked && (identity.archive === null || twins.includes(identity.archive)) ? 'ambiguous' : 'none';
  }
  if (twins.length === 1) return identity.archive === twins[0] ? 'moved' : 'none';
  if (twins.length >= 2) return identity.archive !== null && twins.includes(identity.archive) ? 'ambiguous' : 'none';
  return 'none';
}

/** Unicode compatibility form, case, collapsed white space, and one leading outline number removed. Empty means unmatchable. */
export function normaliseTaskText(text: string): string {
  const folded = text.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
  return folded.replace(/^\d+(?:\.\d+)*[.)]?\s+/, '').trim();
}

// ---------------------------------------------------------------------------------------------
// The lookup
// ---------------------------------------------------------------------------------------------

type Request = Parameters<EvidenceLookup['lookup']>[0];
type Stored = NonNullable<ReturnType<Store['get']>>;
type Since = TaskEvidence['since'];
type Timing = Record<string, { since: string; kind: 'exact' | 'lower-bound' }>;

const unavailable = (): FacadeResult<EvidenceReply> => ({ ok: true, reply: { available: false, reason: 'store-unavailable', plans: [], matched: [], unmatched: [], unattached: [], completeness: { complete: false, reasons: ['store-unavailable'] } } });
const refuse = (code: RefusalCode): FacadeResult<EvidenceReply> => ({ ok: false, code });

export function createEvidenceLookup(options: EvidenceOptions): EvidenceLookup {
  const limits: EvidenceLimits = { ...EVIDENCE_LIMITS, ...options.limits };
  const clock = options.now ?? (() => new Date());
  return {
    async lookup(request) {
      let store: Store | null;
      try { store = await options.store(); } catch { store = null; }
      if (!store) return unavailable();
      try { return read(store, request, limits, clock); } catch { return unavailable(); }
    },
  };
}

function read(store: Store, request: Request, limits: EvidenceLimits, clock: () => Date): FacadeResult<EvidenceReply> {
  const { binding, storeId, identity } = request;
  const rootPath = request.root.facts.canonicalPath;
  // Gate: the request's binding must be the Store's, and the source must be verified.
  if (!store.matchesReadBinding(binding)) return refuse('binding');
  if (!binding.verified || binding.sourceId === null || store.verifiedReadSource() !== binding.sourceId) return refuse('source-unverified');
  const sourceId = binding.sourceId;

  const reasons = new Set<ReasonCode>();
  const seen = new Set<string>();
  const linked: { summary: PlanSummary; moved: boolean }[] = [];
  const ambiguous: PlanSummary[] = [];
  let refusal: RefusalCode | null = null;
  let gated = false;

  const consider = (plan: PlanSummary) => {
    if (plan.sourceId !== sourceId || seen.has(plan.id)) return;
    seen.add(plan.id);
    const recorded = plan.document?.canonicalPath;
    if (typeof recorded !== 'string') return;
    const target = recordedTarget(recorded, rootPath);
    if (!target) return;
    const verdict = classifyTarget(target, identity, request.activeNames, request.archivedNames);
    if (verdict === 'linked' || verdict === 'moved') linked.push({ summary: plan, moved: verdict === 'moved' });
    else if (verdict === 'ambiguous') ambiguous.push(plan);
  };

  /** One sweep over one archive state. `bound` means the page limit ended it with more still to read. */
  const sweep = (directory: string | undefined, archived: 'exclude' | 'only', pages: number): 'done' | 'bound' | 'failed' | 'refused' => {
    let cursor = 0;
    for (let page = 0; page < pages; page++) {
      let list: ReturnType<Store['list']>;
      try { list = store.list({ cursor, limit: limits.pageSize, source: sourceId, archived, ...(directory === undefined ? {} : { directory }) }); }
      catch { return 'failed'; }
      if (!gated) {
        if (list.storeId !== storeId) { refusal = 'binding'; return 'refused'; }
        if (!list.sources.some(source => source.id === sourceId && source.verified)) { refusal = 'source-unverified'; return 'refused'; }
        gated = true;
      }
      for (const plan of list.data) consider(plan);
      if (list.nextCursor === null) return 'done';
      cursor = Number(list.nextCursor);
      if (!Number.isSafeInteger(cursor)) return 'failed';
    }
    return 'bound';
  };

  // First pass: the plans recorded for the root's own directory (the resolved spelling). Offset paging is
  // not one transaction: a plan written meanwhile can be missed; one seen twice is deduplicated.
  for (const archived of ['exclude', 'only'] as const) {
    const outcome = sweep(rootPath, archived, limits.firstPassPages);
    if (outcome === 'refused') return refuse(refusal!);
    if (outcome === 'failed') { if (!gated) return unavailable(); reasons.add('store-unavailable'); }
  }
  // Second pass: the rest of the source, since a plan may be reported from a session in another
  // directory. Only this pass bounds what could still be missing.
  for (const archived of ['exclude', 'only'] as const) {
    const outcome = sweep(undefined, archived, limits.secondPassPages);
    if (outcome === 'refused') return refuse(refusal!);
    if (outcome === 'bound') reasons.add('bound-reached');
    else if (outcome === 'failed') reasons.add('store-unavailable');
  }

  linked.sort((a, b) => b.summary.reportedAt.localeCompare(a.summary.reportedAt) || a.summary.id.localeCompare(b.summary.id));
  ambiguous.sort((a, b) => a.id.localeCompare(b.id));
  const readable = linked.slice(0, limits.linkedPlans);
  if (linked.length > readable.length || ambiguous.length > limits.unattachedPlans) reasons.add('bound-reached');

  const ref = (plan: PlanSummary) => ({ source: plan.sourceId, plan: plan.id });
  const plans: LinkedPlan[] = readable.map(({ summary, moved }) => ({
    plan: ref(summary), title: capText(summary.title, TEXT_CAPS.heading).text, lifecycle: summary.lifecycle, reportedAt: summary.reportedAt,
    archived: summary.cleanup?.state === 'archived', movedWithArchive: moved,
  }));
  const unattached: UnattachedPlan[] = ambiguous.slice(0, limits.unattachedPlans).map(plan => ({ plan: ref(plan), title: capText(plan.title, TEXT_CAPS.heading).text, reason: 'recorded-path-ambiguous' }));

  // Tasks: unique normalised text on both sides, never position.
  const sourceByText = new Map<string, (TaskRef & { text: string })[]>();
  for (const task of request.tasks) {
    const key = normaliseTaskText(task.text);
    if (key) sourceByText.set(key, [...(sourceByText.get(key) ?? []), task]);
  }
  const matched: TaskEvidence[] = []; const unmatched: UnmatchedReportedTask[] = [];
  let historyReads = limits.historyReads;
  for (const { summary } of readable) {
    let full: Stored | undefined;
    try { full = store.get(summary.sourceId, summary.id); } catch { reasons.add('store-unavailable'); continue; }
    // A plan changed between the list and this read: attach nothing from it rather than mix revisions.
    if (!full || full.revision !== summary.revision) { reasons.add('conflict'); continue; }
    const reported = full.items.filter((item: Item) => item.kind === 'task');
    const perText = new Map<string, number>();
    for (const item of reported) { const key = normaliseTaskText(item.title); perText.set(key, (perText.get(key) ?? 0) + 1); }
    const pairs: { item: Item; task: TaskRef }[] = [];
    for (const item of reported) {
      const key = normaliseTaskText(item.title);
      const candidates = key ? sourceByText.get(key) : undefined;
      if (key && perText.get(key) === 1 && candidates?.length === 1) pairs.push({ item, task: { file: candidates[0]!.file, line: candidates[0]!.line } });
      else unmatched.push({ plan: ref(summary), title: capText(item.title, TEXT_CAPS.taskText).text, status: item.status });
    }
    if (!pairs.length) continue;
    const active = full.lifecycle === 'active';
    let working: Timing = {}; let blocked: Timing = {};
    if (active && pairs.some(p => p.item.status === 'working' || p.item.status === 'blocked')) {
      try {
        const detail = store.detail(summary.sourceId, summary.id, 0);
        if (detail.plan.revision === summary.revision) {
          const now = clock();
          working = taskTiming(store, detail, now).items;
          blocked = blockedTiming(store, detail, now).items;
        } else reasons.add('conflict');
      } catch { reasons.add('store-unavailable'); }
    }
    for (const { item, task } of pairs) {
      let since: Since = null;
      const timed = item.status === 'working' ? working[item.id] : item.status === 'blocked' ? blocked[item.id] : undefined;
      if (timed) since = { at: timed.since, exact: timed.kind === 'exact' };
      else if (item.status === 'done') {
        if (historyReads > 0) {
          historyReads--;
          const found = doneSince(store, summary, item.id);
          if (found === undefined) reasons.add('store-unavailable'); else since = found;
        } else reasons.add('bound-reached');
      }
      const note = item.blocker;
      const blocker = active && item.status === 'blocked' && validBlockerAnnotation(note, full.revision) ? { reason: note.reason ?? null, reportedAt: note.reportedAt } : null;
      matched.push({ task, plan: ref(summary), status: item.status, reporter: item.reporterSessionId ?? null, since, assignee: item.assigneeSessionId ?? null, blocker });
    }
  }

  // One reply budget, filled in this order; what does not fit is counted and marked, never refused.
  const kept: { plans: unknown[]; unattached: unknown[]; matched: unknown[]; unmatched: unknown[] } = { plans, unattached, matched, unmatched };
  let used = jsonBytes({ available: true, reason: null, plans: [], matched: [], unmatched: [], unattached: [], completeness: { complete: false, reasons: [...reasons, 'budget-reached'] } });
  for (const key of ['plans', 'unattached', 'matched', 'unmatched'] as const) {
    const taken = takeWithinBudget(kept[key], used, limits.replyBytes);
    if (taken.omitted) reasons.add('budget-reached');
    kept[key] = taken.items;
    used += jsonBytes(taken.items);
  }
  const list = [...reasons];
  return { ok: true, reply: {
    available: true, reason: null, plans: kept.plans as LinkedPlan[], matched: kept.matched as TaskEvidence[], unmatched: kept.unmatched as UnmatchedReportedTask[],
    unattached: kept.unattached as UnattachedPlan[], completeness: { complete: list.length === 0, reasons: list },
  } };
}

/**
 * When a matched task became done, from one bounded Store history read: the newest report that moved it
 * into done (exact) or, when the page ends first, the oldest time seen (a lower bound). Null when the
 * history names no time; undefined when the read failed.
 */
function doneSince(store: Store, summary: PlanSummary, item: string): Since | undefined {
  try {
    const history = store.taskReportHistory(summary.sourceId, summary.id, item, summary.revision);
    const transition = history.rows.find(row => row.status === 'done' && row.before !== 'done');
    if (transition) return { at: transition.reportedAt, exact: true };
    const oldest = history.rows[history.rows.length - 1];
    return oldest && !history.complete ? { at: oldest.reportedAt, exact: false } : null;
  } catch { return undefined; }
}
