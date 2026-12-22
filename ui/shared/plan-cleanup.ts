// Closed-plan cleanup of one frame: which confirmation, count, run or result is open, the one request that may be under
// way, and what each step does to focus (docs/ui/cleanup.md). Targets, scans and wording are in cleanup.ts.
import type { CleanupAction } from './adapter.ts';
import { cleanupClosed, cleanupEligible, cleanupMatches, cleanupTarget, initialCleanup, runTidy, tidyConfirmation, selectionConfirmation, selectionTargets, type SelectionRequest, type CleanupPlan, type CleanupTarget } from './cleanup.ts';
import type { HealthView, PlanView, StoreRead } from './model.ts';
import type { CheckpointIdentity } from './change-digest-checkpoint.ts';
import { cleanupCall, type ReadFailure, type ServiceHost } from './source.ts';
import { emptyFocus } from './focus-targets.ts';
import type { ViewContext, ViewSpec } from './view-context.ts';

/** The hooks a view offers for archiving, restoring and deleting its plans. */
type CleanupHooks<U> = Pick<ViewSpec<U>, 'surface' | 'actionPlan' | 'tidyPlans' | 'tidyScan' | 'selectionScope' | 'tidyArchived' | 'tidyMatching' | 'tidyMember' | 'bulkCleanupAvailable'>;
/** What closed-plan cleanup needs to know of the frame, and what it tells it. */
interface PlanCleanupDeps<U> {
  view: CleanupHooks<U>;
  context: () => ViewContext<U>;
  host: ServiceHost;
  service: (current: () => boolean) => ServiceHost;
  /** `current`: the list belongs to the current scope. */
  facts: () => { read: StoreRead | null; health: HealthView | null; failure: ReadFailure | null; current: boolean };
  /** What a single-plan action, and a bulk one, stays bound to. */
  planContext: () => string;
  tidyContext: () => string;
  /** `background` waits for a held control or an open picker. */
  paint: (kind: 'action' | 'background') => void;
  /** A run starts: list replies from before it must not land. */
  retireList: () => void;
  /**
   * Requests were sent for these plans, whatever became of them: nothing read before may be shown as current.
   * `confirmed`: plans a receipt took out of view, each with the cleanup generation it returned; `returned`: plans a receipt put back.
   */
  settled: (keys: Set<string>, confirmed?: ReadonlyMap<string, number>, returned?: ReadonlySet<string>) => void;
  reload: () => void;
  /** The review marker of a plan, captured before its deletion and removed after it. */
  review: (target: CleanupTarget, read: StoreRead) => CheckpointIdentity;
  forgetReview: (review: CheckpointIdentity) => void;
}

/** Archive, restore, delete, Tidy and Undo of one frame: the open confirmation or result, the one request that may run, and the focus each step asks for. */
export function createPlanCleanup<U>(deps: PlanCleanupDeps<U>) {
  const view = deps.view;
  let disposed = false;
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
  /** Without cleanup support a count or confirmation must not return with it; a finished result stays (its actions need support). */
  function supportChanged(h: { planCleanup?: 1 }) {
    if (h.planCleanup === 1 || !cleanup.tidy || cleanup.tidy.result || cleanupBusy) return false;
    // The old callbacks die with the state; the repaint is background data, never an explicit UI action.
    cleanup.tidy.scan?.cancel(); cleanup = { ...cleanup, tidy: undefined };
    return true;
  }
  /** A captured target as a plan to re-validate: identity, revision and the placement facts the per-target check needs. */
  const remainingPlan = (t: CleanupTarget, vc: ViewContext<U>): CleanupPlan => ({
    key: t.key, title: t.title, lifecycle: t.lifecycle, sourceId: t.request.source, id: t.request.plan, revision: t.request.rev,
    ...(t.reportedAt === undefined ? {} : { reportedAt: t.reportedAt }),
    ...(t.where ? { ownerSessionId: t.where.owner, directory: t.where.directory } : {}),
    ...(view.tidyArchived?.(vc) ? { cleanup: { state: 'archived' as const, revision: t.request.cleanupRev } } : {}),
  });
  /**
   * `remaining`: Try again after a stopped or partial run recounts only those plans (current revision and
   * eligibility, the scope displayed now), never the whole scope or plans that began matching since.
   */
  function requestTidy(remaining?: CleanupTarget[]) {
    const { read, health, failure, current } = deps.facts();
    if (cleanupBusy || failure || !read || !current || health?.planCleanup !== 1) return;
    if (view.bulkCleanupAvailable?.(deps.context()) === false) return;
    cleanup.tidy?.scan?.cancel();
    // A shown result no longer pins the scope: this request is bound to the scope displayed now.
    if (cleanup.tidy?.result) cleanup = initialCleanup();
    const vc = deps.context(), key = deps.tidyContext();
    const keys = remaining && new Set(remaining.map(t => t.key));
    const scan = (keys
      ? view.tidyScan?.(vc, key, p => keys.has(p.key), false, remaining!.map(t => remainingPlan(t, vc)))
      : view.tidyScan?.(vc, key)) ?? undefined;
    const listed = (view.tidyPlans?.(vc) ?? []).filter(p => !keys || keys.has(p.key));
    // A list read in several pages cannot show that no plan crossed a boundary. A recount that found every
    // plan it names is exact; one that did not cannot tell a plan that left from one that was missed.
    const unverified = !!read.multiPage && (!remaining || listed.length < remaining.length);
    const confirmation = scan ? undefined : { ...tidyConfirmation(listed, read.storeId, key, view.tidyArchived?.(vc), unverified), matching: view.tidyMatching?.(vc) };
    cleanup = { ...initialCleanup(), tidy: { context: key, confirmation, scan, ...(remaining ? { recount: remaining } : {}) } };
    askFocus('tidy-cancel'); deps.paint('action');
    if (scan) void moreTidy();
  }
  function requestSelection(action: 'archive' | 'restore' | 'delete', selection: SelectionRequest) {
    const { read, health, failure, current } = deps.facts();
    if (view.surface !== 'page' || cleanupBusy || failure || !read || !current || health?.planCleanup !== 1) return;
    const vc = deps.context();
    if (view.bulkCleanupAvailable?.(vc) === false) return;
    if (selection.scope !== undefined && view.selectionScope?.(vc) !== selection.scope) return;
    cleanup.tidy?.scan?.cancel();
    if (cleanup.tidy?.result) cleanup = initialCleanup();
    const key = deps.tidyContext();
    // A named selection validates its own plans; only Select all walks the scope.
    const scan = view.tidyScan?.(vc, key, selection.includes, action === 'restore' || health.planCleanupActive === 1, selection.all ? undefined : selection.plans) ?? undefined;
    const latest = new Map(read.plans.map(p => [p.key, p]));
    // A complete list is the displayed one: a plan that has since moved out of scope is not offered.
    const shown = view.tidyPlans ? new Set(view.tidyPlans(vc).map(p => p.key)) : null;
    const found = selection.plans.filter(p => latest.has(p.key) && (!shown || shown.has(p.key))).map(p => latest.get(p.key)!);
    // Rows chosen one by one name their plans and are exact; Select all is a census of the loaded list, and a
    // recount is exact only when it found every plan it names (see requestTidy).
    const unverified = !!read.multiPage && (selection.all || (!!selection.recount && found.length < selection.plans.length));
    const confirmation = scan ? undefined : selectionConfirmation(found, read.storeId, key,
      !!view.tidyArchived?.(vc), action, health.planCleanupActive === 1, unverified);
    cleanup = { ...initialCleanup(), tidy: { context: key, selection: action, selectionRequest: selection, opener: `selection-${action}`, confirmation, scan } };
    askFocus('tidy-cancel'); deps.paint('action');
    if (scan) void moreTidy();
  }
  async function moreTidy() {
    const state = cleanup.tidy;
    if (!state?.scan || state.counting || cleanupBusy) return;
    const current = () => !disposed && cleanup.tidy === state && state.context === deps.tidyContext();
    state.counting = true; state.confirmation = undefined; deps.paint('action');
    try {
      const confirmation = await state.scan.more(current);
      if (!current()) return;
      if (confirmation) state.confirmation = state.selection ? selectionTargets(confirmation, state.selection, deps.facts().health?.planCleanupActive === 1) : confirmation;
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
        deps.paint('background');
      }
    }
  }
  function cancelTidy() {
    if (cleanupBusy) return;
    cleanup.tidy?.scan?.cancel();
    askFocus(cleanup.tidy?.opener ?? 'plans-trigger'); cleanup = initialCleanup(); deps.paint('action');
  }
  let tidyStopped = false;
  function deleteTidy() {
    const state = cleanup.tidy;
    if (cleanupBusy || !state?.confirmation || state.context !== deps.tidyContext()) return;
    state.confirmation = { ...state.confirmation, deleting: true };
    askFocus('tidy-cancel'); deps.paint('action');
  }
  async function executeTidy(undo: boolean, deleting = false) {
    const state = cleanup.tidy, { read, health, failure } = deps.facts();
    if (cleanupBusy || !state || state.context !== deps.tidyContext() || failure || health?.planCleanup !== 1) return;
    if (undo && state.result?.action !== 'archive' && state.result?.action !== 'restore') return;
    const targets = undo ? state.result?.action === 'archive' ? state.result.succeeded : state.result?.remaining ?? [] : state.confirmation?.targets ?? [];
    if (!targets.length) return;
    if (!undo && (deleting !== !!state.confirmation?.deleting || !deleting && state.confirmation?.archived && !state.selection)) return;
    const action = undo ? 'restore' : deleting ? 'delete' : state.selection === 'restore' ? 'restore' : 'archive';
    const deleted = new Map<string, CheckpointIdentity>();
    if (action === 'delete' && read) for (const target of targets) {
      deleted.set(target.key, deps.review(target, read));
    }
    tidyStopped = false;
    const current = () => !tidyStopped && !disposed && cleanup.tidy === state && state.context === deps.tidyContext() && deps.facts().health?.planCleanup === 1;
    state.scan?.cancel(); state.confirmation = undefined;
    state.progress = { action, done: 0, total: targets.length };
    askFocus('tidy-stop');
    const token = claimCleanup();
    cleanup = { ...cleanup, pending: true }; deps.paint('action'); deps.retireList();
    const result = await runTidy(deps.service(current), action, targets, current, (done, total, confirmed) => {
      const checkpoint = confirmed && deleted.get(confirmed.key);
      if (checkpoint) deps.forgetReview(checkpoint);
      if (cleanup.tidy === state && state.context === deps.tidyContext()) { state.progress = { action, done, total }; deps.paint('background'); }
    }, !!state.selection && (action === 'restore' || health?.planCleanupActive === 1) || undo,
    // Undo restores exactly the receipts; everything else must still be in the displayed scope when sent.
    undo || !view.tidyMember ? undefined : t => view.tidyMember!(deps.context(), t));
    const mine = releaseCleanup(token);
    if (disposed) return;
    // An observed account, store or binding change released the busy state and dropped this run's panel:
    // what is shown now belongs to a board this run never saw, so nothing of it is touched, also after a
    // switch away and back (its Delete receipts already retired their review markers above).
    if (!mine) return;
    const same = cleanup.tidy === state && state.context === deps.tidyContext();
    if (same && document.activeElement?.closest('[data-testid="tidy-stop"]')) askFocus('plans-trigger', 'tidy-stop');
    // Reconcile once, including uncertain requests; never retry a refused plan automatically.
    const receipts = new Map(result.succeeded.map(t => [t.key, t.request.cleanupRev] as const));
    // Undo of an archive puts plans back in view; every other successful receipt takes them out.
    const back = undo && (state.result?.action === 'archive' || !!state.result?.returned);
    deps.settled(new Set(targets.map(t => t.key)), back ? undefined : receipts, back ? new Set(receipts.keys()) : undefined);
    cleanup = { ...initialCleanup(), tidy: same ? { context: state.context, result: back ? { ...result, returned: true } : result, selection: state.selection, selectionRequest: state.selectionRequest, opener: state.opener } : undefined };
    tidyReconcile = same;
    // The end of a run is background data: the result line and the selection changes wait for a held control or an open picker.
    deps.paint('background'); deps.reload();
  }
  function validTarget(target: CleanupTarget) {
    const { read, health, failure } = deps.facts();
    return !disposed && !failure && health?.planCleanup === 1 && cleanupMatches(target, view.actionPlan?.(deps.context()) ?? null, read?.storeId, deps.planContext());
  }
  function cancelCleanup() {
    if (cleanupBusy) return;
    cleanup = initialCleanup(); askFocus('cleanup-delete'); deps.paint('action');
  }
  function requestDelete(plan: PlanView) {
    const { read, health } = deps.facts();
    if (cleanupBusy || !read || !cleanupEligible('delete', plan)) return;
    if (!cleanupClosed(plan) && health?.planCleanupActive !== 1) return;
    const target = cleanupTarget(plan, read.storeId, deps.planContext());
    if (!validTarget(target)) return;
    cleanup = { ...initialCleanup(), target }; askFocus('cleanup-cancel'); deps.paint('action');
  }
  async function runCleanup(action: CleanupAction, target: CleanupTarget) {
    if (cleanupBusy || !validTarget(target)) { if (!cleanupBusy) cancelCleanup(); return; }
    const { read, health } = deps.facts();
    const selected = view.actionPlan?.(deps.context());
    if (!selected || !cleanupEligible(action, selected)) return;
    const deleted = action === 'delete' && read ? deps.review(target, read) : null;
    const token = claimCleanup();
    cleanup = { ...cleanup, pending: true, message: null }; deps.paint('action');
    const result = await cleanupCall(deps.host, action, { ...target.request,
      ...(!cleanupClosed(target) && action === 'delete' && health?.planCleanupActive === 1 ? { active: true as const } : {}) });
    const mine = releaseCleanup(token);
    // A confirmed deletion is authoritative for its captured context: retire its review markers.
    if (result.ok && deleted) deps.forgetReview(deleted);
    if (disposed) return;
    // An observed switch already released the busy state and reset the panel; a newer request owns both now.
    if (!mine) return;
    const sameContext = target.context === deps.planContext();
    // Also reconcile ambiguous failures. Never replay an action automatically or retain
    // pre-action data as a fresh success; every part/list reply from before this is retired.
    deps.settled(new Set([target.key]), new Map(result.ok ? [[target.key, result.cleanup.revision] as const] : []));
    cleanup = { ...initialCleanup(), error: !result.ok, message: sameContext ? (result.ok ? { kind: action } : { kind: 'error', code: result.failure.code }) : null };
    askFocus(result.ok ? 'cleanup-notice' : 'cleanup-error'); deps.paint('action'); deps.reload();
  }
  /** A bulk confirmation, count or run belongs to the scope it was opened in. */
  function reconcileScope() {
    if (cleanup.tidy && cleanup.tidy.context !== deps.tidyContext()) cleanup = { ...initialCleanup(), pending: cleanupBusy };
  }

  /** What a view can start, bound to the state it is painted with: a control of a replaced paint never acts on a newer one. */
  function controls(actionContext: string) {
    const confirmation = cleanup.target;
    const tidyState = cleanup.tidy;
    const tidyConfirm = tidyState?.confirmation;
    return {
      cleanup,
      tidyPlans: () => view.tidyPlans?.(deps.context()) ?? [],
      requestTidy: () => { if (actionContext === deps.planContext()) requestTidy(); },
      retryTidy: () => {
        if (actionContext !== deps.planContext() || tidyState !== cleanup.tidy) return;
        if (tidyState?.selection && tidyState.selectionRequest) {
          const remaining = tidyState.result?.remaining;
          const keys = new Set(remaining?.map(t => t.key));
          // Only the captured remaining plans, under the scope displayed now (each is re-checked when sent).
          const selection = remaining ? {
            scope: view.selectionScope?.(deps.context()),
            all: false, recount: true, includes: (p: CleanupPlan) => keys.has(p.key),
            plans: remaining.map(t => remainingPlan(t, deps.context())),
          } : tidyState.selectionRequest;
          requestSelection(tidyState.selection, selection);
        }
        else requestTidy(tidyState?.result?.remaining.length ? tidyState.result.remaining : tidyState?.recount);
      },
      requestSelection: (action: 'archive' | 'restore' | 'delete', selection: SelectionRequest) => { if (actionContext === deps.planContext()) requestSelection(action, selection); },
      cancelTidy: () => { if (tidyState === cleanup.tidy) cancelTidy(); },
      confirmTidy: () => { if (tidyState === cleanup.tidy && tidyConfirm && tidyConfirm === cleanup.tidy?.confirmation) void executeTidy(false); },
      undoTidy: () => { if (tidyState === cleanup.tidy) void executeTidy(true); },
      moreTidy: () => { if (tidyState === cleanup.tidy) void moreTidy(); },
      deleteTidy: () => { if (tidyState === cleanup.tidy && tidyConfirm && tidyConfirm === cleanup.tidy?.confirmation) deleteTidy(); },
      confirmTidyDelete: () => { if (tidyState === cleanup.tidy && tidyConfirm && tidyConfirm === cleanup.tidy?.confirmation) void executeTidy(false, true); },
      stopTidy: () => { if (tidyState === cleanup.tidy) tidyStopped = true; },
      requestDelete: (plan: PlanView) => { if (actionContext === deps.planContext()) requestDelete(plan); },
      cancelCleanup: () => { if (confirmation === cleanup.target) cancelCleanup(); },
      // A retired button must never confirm a newer dialog's target.
      confirmDelete: () => { if (confirmation && confirmation === cleanup.target) void runCleanup('delete', confirmation); },
      runCleanup: (action: 'archive' | 'restore', plan: PlanView) => { const { read } = deps.facts(); if (read && actionContext === deps.planContext()) void runCleanup(action, cleanupTarget(plan, read.storeId, actionContext)); },
    };
  }

  return {
    controls, askFocus, supportChanged, reconcileScope,
    get busy() { return cleanupBusy; },
    /** A bulk run is under way; it reads the list itself once it ends. */
    get running() { return cleanupBusy && !!cleanup.tidy; },
    /** Another account, store or binding: what was open or running belonged to the old one. */
    reset() { cleanupBusy = false; cleanupToken = 0; cleanup = initialCleanup(); },
    /** The session or directory changed. Board Tidy belongs to its filtered scope, not the host's current session. */
    contextChanged() {
      const tidy = cleanup.tidy?.context === deps.tidyContext() ? cleanup.tidy : undefined;
      cleanup = { ...initialCleanup(), pending: cleanupBusy, tidy }; askFocus(null);
    },
    /** The reader did something else: a shown result has been read. */
    dismissResult() { if (!cleanupBusy && cleanup.tidy?.result) cleanup = initialCleanup(); },
    /** A list refresh ends the result line, but not the refresh its own run asked for. */
    expireResult() {
      if (!cleanup.tidy?.result) return;
      if (tidyReconcile) tidyReconcile = false;
      // A result expires only once it has been shown: a hold that outlasts this refresh must not lose it.
      else if (cleanup.tidy.result === paintedResult) {
        // Undo and Try again go with it: focus on one of them goes where the end of a run leaves it.
        const at = document.activeElement;
        if (at?.closest('[data-testid="tidy-actions"]')) askFocus('plans-trigger', controlId(at));
        cleanup = initialCleanup(); deps.paint('action');
      }
    },
    beginPaint() {
      if (cleanup.target && !cleanupBusy && !validTarget(cleanup.target)) cleanup = initialCleanup();
      reconcileScope();
      paintedResult = cleanup.tidy?.result ?? null;
    },
    /**
     * Judges what had focus before the root is replaced: a rebuilt control is detached afterwards, and that must not
     * read as "no focus". The result moves focus to the control a step asked for, once the new root is in place.
     */
    captureFocus(active: Element | null) {
      const activeEmpty = emptyFocus(active), activeId = cleanupFocusFrom ? controlId(active) : '';
      /** `settled`: the paint shows a complete current read. */
      return (root: HTMLElement, settled: boolean) => {
        if (!cleanupFocus) return;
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
        else if (cleanupFocus === 'plans-trigger' && settled) askFocus(null);
      };
    },
    dispose() { disposed = true; },
  };
}
