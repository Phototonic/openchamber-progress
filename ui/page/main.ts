import { restoreHistoryMapFocus } from '../shared/history-map-reading.ts';
import { closedPlanInsights } from '../shared/closed-plan-insights.ts';
import { mountLiveSelect, preserveLiveSelects } from '../shared/live-select.ts';
import { startView } from '../shared/app.ts';
import type { ViewContext } from '../shared/view-context.ts';
import { sessionPlanLink } from '../shared/session-plan-link.ts';
import { closeProjectPlans, openProjectPlans, projectPlansEntry, projectPlansLink, projectPlansOffered, projectPlansProject, projectPlansView, showingProjectPlans } from './project-plans.ts';
import { button, el, narrowSurface, testid } from '../shared/components.ts';
import { recoveredHeading, advancedDetails, emptyBlock, failureBlock, failureFacts, loadingBlock, partState, retryRead, staleBlock, quietCheck, quietEmpty, quietNotice } from '../shared/notices.ts';
import { planPane } from '../shared/plan-pane.ts';
import { planPicker, readingSwitch } from '../shared/plan-header.ts';
import { peopleBlock } from '../shared/plan-links.ts';
import { ProgressShell } from '../shared/progress-shell.ts';
import { revealCurrentTask } from '../shared/task-rows.ts';
import type { DigestPanel } from '../shared/change-digest.ts';
import { CaptureController } from '../shared/capture-comparison.ts';
import { captureComparisonBlock } from '../shared/capture-comparison-view.ts';
import { digestBlock } from '../shared/change-digest-view.ts';
import { planProject, projectFor } from '../shared/live.ts';
import { censusFor, planFacts, type Census } from '../shared/census.ts';
import { runClaim, subagentLine } from '../shared/census-view.ts';
import { observedWaits } from '../shared/observed-waits.ts';
import { observedList } from '../shared/observed-waits-view.ts';
import { runName, workflowLine } from '../shared/workflow-runs-view.ts';
import type { PlanView, SearchHitView } from '../shared/model.ts';
import { resolveLanguage } from '../shared/i18n.ts';
import { ALL, coverageGap, NO_FILTERS, pageListScope, placeOf, projectsFor, searchFilterOptions, type Filters, type Option } from '../shared/scope.ts';
import { criteriaKey, freezeLive, inPlace, queryProblem, searchable, scopeAvailability, SearchController, type SearchCriteria, type SearchViewState } from '../shared/search.ts';
import { CleanupScan, selectionCopy, tidyCopy } from '../shared/cleanup.ts';
import { cleanupKnownReader, cleanupSearchReader, readCleanupListPage, readPlanHead, type ServiceHost } from '../shared/source.ts';
import type { OpenPlanOutcome } from '../shared/openspec-shell.ts';
import type { ToolPlansParts } from '../shared/project-plans-shell.ts';
import { announceSearch, boardBar, chipsBlock, NO_DRAFT, resultsBlock, scopeLine, statusLine, unavailableNote, type ChipKind } from '../shared/search-view.ts';
import { captureOffNote, initialSetupUi, reloadNote, retireSetupSteps, setupBlock } from '../shared/setup.ts';
import { cleanupNotice, selectionBar } from '../shared/cleanup-view.ts';
import { ReportingHealth } from '../shared/reporting-health.ts';
import { reportingHealthBlock } from '../shared/reporting-health-view.ts';
import { createMapFrame } from '../shared/dependency-map-frame.ts';
import { missingMapPreviewFocus, preserveMapFocus } from '../shared/dependency-map-speech.ts';
import { DefaultViewChoice, resolveDefaultView, viewReadingKey } from '../shared/default-view.ts';
import { moreMenu, warningLine, type MoreMenuItem } from '../shared/primitives.ts';
import { Replies } from '../shared/needs-you-reply.ts';
import { CompactInbox, inboxSection, revealInboxTask } from '../shared/inbox-view.ts';
import type { InboxRowView } from '../shared/model.ts';
import { admitsQuiet, quietDays, quietLabel } from '../shared/quiet-plans.ts';
import { copy, messages, PLAN_NOUN, said } from './board-copy.ts';
import { board, boardEpoch, boardFocus, boardFor, derivedBoard, focusNext, frame, nextReveal, ownerOf, quietKeys, resetBoard, retireBoardPaint, selection, selectionChanged, selectionEpoch, showFrame, visiblePlans, type Tab, type Ui } from './board-state.ts';
import { closeToday, openToday, refreshToday, restoreTodayPlace, retireToday, showingToday, todayEntry, todayOffered, todayView, todayVisit } from './today.ts';
import { insightLabels, insightsPage, retireInsights, showingInsights } from './insights.ts';
import { activeCount, focusRegroupedPlan, planList, readRows, retainBoardList, rowPlans, trusted } from './plan-list.ts';
/** The filters the board displayed when a Tidy/selection was last opened (never while one runs or shows its result). */
let tidyFilters: Filters | null = null;
let tidyQuietScope: boolean | string[] = [];
let selectionPlans: PlanView[] | null = null;
let selectionHits: SearchViewState['page']['hits'] | null = null;
let selectionHitCount = -1;
let selectionSearchPlans: SearchViewState['page']['hits'][number]['plan'][] = [];
let revealed = 0;
let pendingDetailReveal: { token: number; owner: string; top: number; focus: Element | null } | null = null;
/**
 * "View current task" from the History digest or a search task hit. `detail`: wait (still on
 * History) for complete current detail of the same plan at the listed revision; a task no longer in
 * it is announced there, keeping the recorded context. `search`: wait on Progress for complete
 * current detail of the hit's plan (same run, identity and archive mode). `reveal`: on Progress,
 * reveal its canonical row once complete detail is painted; on Map, choose its card once the map is
 * read. `open`: a plan opened from Today, which goes on to `reveal` as soon as the plan is the
 * selection and the view it opens on by itself is known.
 */
let pendingTask: { key: string; item: string; title: string; stage: 'open' | 'detail' | 'reveal' | 'search'; run?: number; origin: 'search' | 'history' | 'today' } | null = null;
let shownDigest: DigestPanel | null = null;

// Board search: one controller per frame. Typing never requests; only explicit actions do.
const search = new SearchController({
  service: (current) => (frame ? frame.service(current) : { serviceRequest: () => Promise.reject(new Error('Retired read')) }),
  changed: () => frame?.invalidate(),
  visible: () => document.visibilityState !== 'hidden',
  // A plan a freshness reply shows gone leaves the selection whichever page is shown, with the generation that showed it.
  gone: (plans) => selection.forget(plans),
});
let submits = 0;
let notices = 0;
/** Unsubmitted search text of one frame identity (account + store/binding); never stored. */
let text = { owner: '', q: '' };
/** Last painted plan of the selected hit, kept across its own revision reload (same run and key only). */
let heldPlan: { run: number; key: string; plan: PlanView } | null = null;
/**
 * A plan opened from an OpenSpec change that the board's list does not hold (it is archived while Current plans is shown, outside
 * the filters or the loaded plans, or hidden as quiet): shown as the selection itself, as a search shows a plan outside the list.
 * It counts only while it is the selection in the mode its archive state needs, in the account, store and binding it was read from;
 * a cache eviction of that same reading (another plan archived or deleted) leaves it, the plan's own removal ends it.
 */
let linked: { key: string; plan: PlanView; owner: string } | null = null;
/** The latest request to open a plan from a change; the answer to an older one is dropped. */
let linkTurn = 0;
/** Hit the user opened, for `aria-current` in the results. */
let openedHit: { key: string; item: string | null } | null = null;
let caret: [number | null, number | null] | null = null;
/** Plans opened while searching, most recent last (at most three): their part caches are kept with the selection. */
const RECENT_OPENED = 3;
let opened: string[] = [];
const captures = new CaptureController({ service: current => frame!.service(current), visible: () => document.visibilityState !== 'hidden', changed: () => frame?.invalidate() });
const reporting = new ReportingHealth({service:current=>frame!.service(current),visible:()=>document.visibilityState!=='hidden',changed:()=>frame?.invalidate(),copyText:text=>frame!.copyText(text)});
const shell = new ProgressShell();
function draftText(vc: ViewContext<Ui>) {
  if (text.owner !== ownerOf(vc)) text = { owner: ownerOf(vc), q: '' };
  return text.q;
}
const setText = (vc: ViewContext<Ui>, q: string) => { text = { owner: ownerOf(vc), q }; };
const say = (message: string) => announceSearch(--notices, message);
/**
 * Owning heading of the board's list region (docs/ui/search.md): Search results while
 * searching, Plans while browsing. Actions whose control leaves the paint hand focus to it once.
 */
const regionHeading = (root: HTMLElement) => root.querySelector<HTMLElement>('[data-testid="search-results-heading"], [data-testid="plan-list-heading"]');
/** After a reading: its entry's menu, or the list's heading when the menu went with the last entry (Hide, or nothing uses the tool). */
const backToList = (vc: ViewContext<Ui>) => vc.handoff({ to: 'plans-trigger', heading: regionHeading });
const toRegion = (vc: ViewContext<Ui>, key: 'removed' | 'cleared' | 'updated') => vc.handoff({ heading: regionHeading, notice: (_heading, locale = vc.env.locale) => copy(locale)[key] });

/** Whether the controller still runs this frame identity's submitted search (cheap: no view). */
function isSearching(vc: ViewContext<Ui>) {
  const s = vc.ui.search;
  return !!s && !!vc.read && vc.health?.planTaskSearch === 1 && s.owner === ownerOf(vc) && search.key === s.key;
}
/** A retained search offers Refresh search, not a scope for bulk actions. */
function bulkCleanupAvailable(vc: ViewContext<Ui>) {
  return !isSearching(vc) || !search.quietRefreshRequired;
}
/** A Select all rule belongs to the displayed scope, not a stale location choice. */
function selectionScope(vc: ViewContext<Ui>) {
  return JSON.stringify([ownerOf(vc), vc.ui.archived, vc.ui.filters, vc.quiet.hide, isSearching(vc) ? null : quietKeys(vc),
    isSearching(vc) ? vc.ui.search!.criteria : derivedBoard(vc).filters, vc.ui.search?.key ?? null]);
}
/**
 * The one scope predicate for cleanup: what the board or search shows, as far as this client can evaluate it
 * (location placement and, for a search, whether its chosen locations are discoverable now). What it cannot
 * (query, task status, lifecycle, session) is bound by the plan's revision, which every request carries and the
 * service enforces; a count never adopts a newer revision where such a criterion applies. Used when counting
 * (scan and named plans alike) and again right before each request.
 */
function scopeAdmits(scope: Pick<SearchCriteria, 'project' | 'worktree'>, searching: boolean, live: ViewContext<Ui>['live'], bound: string | null,
  plan: { ownerSessionId?: string; directory?: string; sourceId: string }) {
  return (!searching || scopeAvailability(scope, live) === 'ok')
    && inPlace(scope, { ownerSessionId: plan.ownerSessionId ?? '', directory: plan.directory ?? '', sourceId: plan.sourceId }, live, bound);
}
/**
 * Without cleanup support or a usable scope (a retained search must be refreshed first) the selection bar is gone:
 * leave Select mode, so no mode lingers without its Done control. A null read does not end it: the read is
 * empty after every bulk run and uncached scope move, and the mode survives both. The controller retires pending
 * counts; a finished result keeps its scope.
 */
function endSelectionWithoutCleanup(vc: ViewContext<Ui>) {
  if (!selection.mode || (vc.health?.planCleanup === 1 && bulkCleanupAvailable(vc))) return;
  selection.clear(); selection.mode = false;
}
/** The submitted search of this frame identity, when the controller still runs it. */
const searching = (vc: ViewContext<Ui>): SearchViewState | null => (isSearching(vc) ? search.view(resolveLanguage('auto', vc.env.locale)) : null);

/** Selected search plan: complete current detail metadata (never the search summary itself). */
function searchPlan(vc: ViewContext<Ui>, v: SearchViewState): PlanView | null {
  const request = search.selectedPlan();
  if (!request || request.key !== vc.ui.selected) return null;
  const full = vc.detailPlan(request);
  if (full) {
    // The listed copy of the same revision keeps the summary preview and digest identities.
    const listed = vc.read?.plans.find((p) => p.key === full.key);
    const plan = listed && listed.revision === full.revision && (listed.cleanup?.revision ?? 0) === (full.cleanup?.revision ?? 0) ? listed : full;
    heldPlan = { run: v.run, key: request.key, plan };
    return plan;
  }
  return heldPlan && heldPlan.run === v.run && heldPlan.key === request.key ? heldPlan.plan : null;
}
function selectedPlan(vc: ViewContext<Ui>) {
  if (showingInsights(vc) || showingProjectPlans(vc)) return null;
  const v = searching(vc);
  return v ? searchPlan(vc, v) : vc.read ? boardPlan(vc) : null;
}
/** The plan opened from a change, while it is the selection in the mode it belongs to. The detail read, once it has one, is its current form. */
function heldLink(vc: ViewContext<Ui>): PlanView | null {
  if (!linked || linked.key !== vc.ui.selected || linked.owner !== ownerOf(vc)) return null;
  // The cached detail is the plan's current form only when it is at least as new as the head that was read to open it: a
  // detail cached before the plan was archived (or revised) must not replace what the head said.
  const cached = vc.detailPlan(linked.plan);
  const head = linked.plan;
  const plan = cached && cached.revision >= head.revision && (cached.cleanup?.revision ?? 0) >= (head.cleanup?.revision ?? 0) ? cached : head;
  return (plan.cleanup?.state === 'archived') === vc.ui.archived ? plan : null;
}
/** The browsing board's plan: the listed one, else the one opened from a change, else the first (the derivation's own fallback). */
function boardPlan(vc: ViewContext<Ui>) {
  return heldOutsideList(vc) ?? derivedBoard(vc).select(vc.ui.selected);
}
/** Nothing is recorded here, outside a search: the loaded list is empty and no plan opened from a change is held. */
function emptyBoard(vc: ViewContext<Ui>) {
  return !vc.read!.plans.length && vc.ui.filters.session === ALL && !heldOutsideList(vc);
}
/** No plan could be shown so far, so the first one replaces nothing. */
const awaitingPlans = (vc: ViewContext<Ui>, plan: PlanView | null) => !plan && (!vc.read || emptyBoard(vc));
/** The plan opened from a change while the board's list does not hold it. */
function heldOutsideList(vc: ViewContext<Ui>): PlanView | null {
  const held = heldLink(vc);
  return held && !derivedBoard(vc).plans.some(p => p.key === held.key) ? held : null;
}
/** The board's own reading scope (filters or search run; never the host session). */
function readingScope(vc: ViewContext<Ui>) {
  const v = searching(vc);
  return v ? `board-search:${v.run}:${vc.quiet.hide}` : `board:${JSON.stringify([vc.ui.archived, vc.ui.filters, vc.quiet.hide])}`;
}
/** Fourth tab: the dependency map of the selected plan. View as list returns to Progress in this frame. */
const viewChoice = new DefaultViewChoice();
const chooseTab = (vc: ViewContext<Ui>, tab: Tab) => {
  const plan = selectedPlan(vc) ?? (isSearching(vc) ? search.selectedPlan() : null);
  if (plan) viewChoice.choose(viewReadingKey(vc, readingScope(vc), plan), tab === 'progress' ? 'list' : tab);
  vc.setUi({ tab });
};
const boardMap = createMapFrame<Ui>('board', (vc) => chooseTab(vc, 'progress'));
const progressTab = (root: HTMLElement) => root.querySelector<HTMLElement>('[data-testid="plan-view-list"] button');
// An outside press may focus/activate another control in this same root. Keep
// that native target connected through click delivery, then dismiss without a
// focus command. Keyboard focus departure still dismisses immediately.
let outsideFiltersPress: string | null = null;
document.addEventListener('pointerdown', (event) => {
  outsideFiltersPress = null;
  if (!board.filtersOpen) return;
  const owner = document.querySelector('.ap-filters-owner');
  if (owner && event.target instanceof Node && owner.contains(event.target)) return;
  outsideFiltersPress = board.filtersKey;
}, true);
const endFiltersPress = () => {
  const key = outsideFiltersPress;
  if (key === null) return;
  requestAnimationFrame(() => {
    if (outsideFiltersPress !== key) return;
    outsideFiltersPress = null;
    if (board.filtersKey === key && board.filtersOpen) {
      board.filtersOpen = false; focusNext(null);
      // The outside click may just have opened another SDK popup. Close only
      // Filters, not the root/control that received that click.
      const owner = document.querySelector<HTMLElement>('[data-live-popup]');
      if (owner?.dataset.livePopup === key) {
        const panel = owner.querySelector<HTMLElement>('[data-testid="board-filters"]');
        if (panel) panel.hidden = true;
        owner.querySelector('[data-testid="board-filters-trigger"]')?.setAttribute('aria-expanded', 'false');
      }
    }
  });
};
document.addEventListener('pointerup', endFiltersPress, true);
document.addEventListener('pointercancel', endFiltersPress, true);
window.addEventListener('blur', endFiltersPress);
// Fullscreen board: every plan in the connected store, filtered by project/worktree/session.
startView<Ui>({
  surface: 'page',
  maxSessionSubscriptions: 16,
  initialUi: () => ({ filters: NO_FILTERS, selected: null, tab: 'progress', reveal: 0, setup: initialSetupUi(), archived: false, search: null, draft: NO_DRAFT, problem: null }),
  // Source-wide Needs you rows with waiting times, on the ordinary list read.
  needsYou: 'rows',
  reply: deps => new Replies(deps),
  prepareUi: (vc) => {
    if (showingInsights(vc) || showingProjectPlans(vc)) return null;
    const plan = selectedPlan(vc) ?? (isSearching(vc) ? search.selectedPlan() : null);
    const settling = plan ? viewChoice.identify(viewReadingKey(vc, readingScope(vc), plan)).pending : false;
    let decision = resolveDefaultView(viewChoice, vc, readingScope(vc), plan);
    if (plan && settling && !decision.pending && !decision.explicit && decision.view === 'map' && narrowSurface()) decision = viewChoice.choose(viewReadingKey(vc, readingScope(vc), plan), 'list');
    if (plan && pendingTask?.stage === 'open' && pendingTask.key === plan.key && !decision.pending) pendingTask = { ...pendingTask, stage: 'reveal' };
    const tab = decision.view === 'list' ? 'progress' : decision.view;
    return vc.ui.tab === tab ? null : { tab };
  },
  scope: (_ctx, ui) => ({ ...pageListScope(ui.filters), archived: ui.archived ? 'only' : 'exclude' }),
  // The session that coordinates the plan on screen. Another installation's session IDs mean nothing here.
  workflowSession: vc => {
    const plan = vc.read && !otherReading(vc) && !showingInsights(vc) ? selectedPlan(vc) : null;
    return plan && trusted(plan, vc.env) ? plan.ownerSessionId || null : null;
  },
  actionPlan: selectedPlan,
  cancelCandidate: vc => {
    const plan = selectedPlan(vc);
    if (!plan || !isSearching(vc)) return plan;
    // Search may keep old detail painted while it loads the new portion. That
    // held title/body cannot confirm a lifecycle write at either revision.
    const current = search.selectedPlan();
    return current?.key === plan.key && current.revision === plan.revision
      && (current.cleanup?.revision ?? 0) === (plan.cleanup?.revision ?? 0) ? plan : null;
  },
  quietSamples: vc => searching(vc)?.page.groups.map(g => g.plan) ?? [],
  quietChanged: vc => {
    search.quietChanged(vc.quiet.hide);
    retireBoardPaint();
    pendingTask = null; heldPlan = null; openedHit = null;
    vc.setUi(vc.ui.search ? { selected: null, reveal: 0 } : {});
  },
  tidyPlans: visiblePlans,
  selectionScope,
  bulkCleanupAvailable,
  tidyArchived: vc => vc.ui.archived,
  tidyMatching: vc => isSearching(vc) || Object.values(derivedBoard(vc).filters).some(v => v !== ALL),
  tidyScan: (vc, key, includes, allowActive = true, known) => {
    if (!bulkCleanupAvailable(vc)) return null;
    const criteria = isSearching(vc) ? vc.ui.search!.criteria : null;
    if (!criteria && !vc.read?.truncated) return null;
    const live = freezeLive(vc.live), filters = criteria ?? derivedBoard(vc).filters;
    const quiet = criteria?.quiet ?? { hide: vc.quiet.hide, now: vc.env.now };
    const matching = !!criteria || Object.values(filters).some(v => v !== ALL);
    const identity = vc.read!;
    const bound = vc.env.boundSource ?? null;
    let active = () => true;
    const host: ServiceHost = { serviceRequest: q => vc.service(() => active()).serviceRequest(q) };
    const searchRead = criteria ? cleanupSearchReader(host, {
      q: criteria.q.trim(), source: criteria.source === ALL ? null : criteria.source,
      session: criteria.session === ALL ? null : criteria.session, lifecycle: criteria.lifecycle === ALL ? null : criteria.lifecycle,
      status: criteria.status === ALL ? null : criteria.status, archived: vc.ui.archived ? 'only' : 'exclude', limit: 50,
    }, identity) : null;
    // Named plans (a selection or a retry) are validated directly; the scope is walked only for Select all.
    // A moved revision is adopted only where the whole predicate can be evaluated from the plan itself (no
    // search, no server-side session scope); otherwise the plan is skipped as changed.
    const named = known && vc.health?.planTaskSearch === 1 ? cleanupKnownReader(host, known, identity, criteria || filters.session !== ALL ? 'skip' : 'read') : null;
    const continuation = {};
    return new CleanupScan(key, identity.storeId, vc.ui.archived, async (cursor, current) => {
      active = current;
      // Only a search needs its chosen locations classifiable now; browse places a plan by its recorded directory.
      if (criteria && scopeAvailability(criteria, live) !== 'ok') throw new Error('The selected locations are unavailable.');
      return named ? await named(cursor) : searchRead ? await searchRead(cursor) : await readCleanupListPage(host,
        { ...pageListScope(filters), archived: vc.ui.archived ? 'only' : 'exclude' }, cursor, identity, continuation);
      // The scan applies the scope itself, after it has dropped an overlap row's earlier target.
    }, matching, criteria ? 64 : 50, includes, allowActive, p =>
      admitsQuiet({ lifecycle: p.lifecycle, reportedAt: p.reportedAt ?? '' }, quiet.hide, quiet.now) &&
      scopeAdmits(filters, !!criteria, live, bound, p));
  },
  // The displayed (effective) filters bind a count and its run, not only the saved ones. They are kept
  // while a run is in flight or its result is shown: a live-discovery restart or the run's own
  // reconciliation reshapes them without the user changing anything, and each request is re-checked below.
  tidyScope: vc => {
    // Clearing the list for reconciliation must not turn a search into browse or drop its quiet exclusions.
    if (vc.read && !vc.cleanup.tidy?.result) {
      const searched = isSearching(vc);
      if (!vc.cleanup.pending) tidyFilters = searched ? null : derivedBoard(vc).filters;
      tidyQuietScope = searched ? search.quietRefreshRequired : quietKeys(vc);
    }
    return JSON.stringify([vc.ui.archived, vc.ui.filters, vc.ui.search?.key ?? null, selectionEpoch, tidyFilters, vc.quiet.hide, tidyQuietScope]);
  },
  // Right before each request: the plan must still be placed in the scope the user confirmed (live
  // placement can change without any plan revision changing). Anything else is skipped.
  // The same predicate as the count (scopeAdmits), asked again with the live data as it is now.
  tidyMember: (vc, t) => bulkCleanupAvailable(vc) && admitsQuiet({ lifecycle: t.lifecycle, reportedAt: t.reportedAt ?? '' }, vc.quiet.hide,
    (isSearching(vc) ? vc.ui.search?.criteria.quiet?.now : undefined) ?? vc.env.now)
    && scopeAdmits(isSearching(vc) ? vc.ui.search!.criteria : tidyFilters ?? NO_FILTERS, isSearching(vc), vc.live, vc.env.boundSource ?? null,
      { ownerSessionId: t.where?.owner ?? '', directory: t.where?.directory ?? '', sourceId: t.request.source }),
  forgetPlans: (keys, ui, _vc, confirmed, returned) => {
    if (linked && keys.has(linked.key)) linked = null;
    // A receipt, not a failed or unsent target, removes a plan from a selection held across a partial list;
    // an Undo receipt puts it back under a Select all rule (it need not be in the loaded list).
    if (confirmed?.size) selection.forget(confirmed);
    if (returned?.size) selection.returned(returned);
    if (!keys.has(ui.selected ?? '')) return {};
    captures.retire(); reporting.retire(); search.select(null); return { selected: null };
  },
  beforeUiChange: (previous, next) => {
    if (JSON.stringify([previous.filters, previous.search?.key]) !== JSON.stringify([next.filters, next.search?.key])) retireBoardPaint();
    // Using the list's own controls (mode, filters, search) is leaving Today or Project plans for the reported ones.
    if (frame && otherReading(frame) && JSON.stringify([previous.archived, previous.filters, previous.search?.key ?? null, previous.insightsPage ?? null]) !== JSON.stringify([next.archived, next.filters, next.search?.key ?? null, next.insightsPage ?? null])) closeReadings(frame);
    if (previous.archived !== next.archived) resetBoard();
    // Any use of the list or its controls goes back to the reported plans.
    const library = (u: Ui) => JSON.stringify([u.archived, u.filters, u.search?.key ?? null, u.insightsPage ?? null, u.selected, u.reveal]);
    if (library(previous) !== library(next)) closeProjectPlans();
    if (linked && next.selected !== linked.key) linked = null;
    const scope = (u: Ui) => JSON.stringify([u.selected,u.tab,u.archived,u.filters,u.search?.key ?? null]);
    if (scope(previous) !== scope(next)) { captures.retire(); reporting.retire(); }
  },
  // The selected plan's coordinator project first: its observed sub-agents (page root, never the host session).
  wantProjects: (vc) => {
    if (!vc.read) return [];
    const p = selectedPlan(vc);
    const live = derivedBoard(vc).live;
    const own = p && trusted(p, vc.env) ? planProject(p.ownerSessionId, p.directory, live) : undefined;
    return [...new Set([...(own ? [own.id] : []), ...projectsFor(vc.read.plans, live, vc.directory, vc.env.boundSource)])];
  },
  wantKnowledge: knowledgeProject,
  wantDetails: (vc) => {
    if (isSearching(vc)) { const request = search.selectedPlan(); return request && request.key === vc.ui.selected ? [request] : []; }
    // The selected plan's header/legend uses complete detail in all four views, including when
    // Document or History is shown instead of List. Keep the ordinary detail cadence.
    const p = selectedPlan(vc); return p ? [p] : [];
  },
  refreshDetails: (vc) => {
    // Search-state has no delegation token: revalidate the open plan on this same cadence.
    const selected = isSearching(vc) && (vc.health?.delegationIntent === 1 || vc.health?.labelledDelegations === 1) ? search.selectedPlan() : null;
    if (selected) return selected.key === vc.ui.selected ? [selected] : [];
    // A plan opened from a change that the list does not hold is not refreshed by the list: its head is read on the same cadence.
    const held = !isSearching(vc) && vc.read ? heldOutsideList(vc) : null;
    return held ? [held] : [];
  },
  // Task reading follows the board's own scope and selection (never the host session); the
  // Progress/Document/History/Map tabs of one selection share it. A search run is its own scope.
  reading: (vc) => {
    const p = selectedPlan(vc); if (!p) return null;
    return { plan: p.key, scope: readingScope(vc) };
  },
  // While results are shown, the poll revalidates them (and the selection) instead of the list.
  freshness: (vc) => (isSearching(vc) && search.freshKeys().length ? (service) => search.revalidate(service, vc.health?.needsYouInbox === 1 ? { demand: 'rows', mono: () => performance.now() } : undefined, vc.health?.planRelations === 1) : null),
  // An unsettled map re-pins its graph on the existing refresh cadence (no extra poller), while a map is shown.
  // Today asks on the same cadence whether its day still stands.
  get refreshed() { const map = boardMap.refreshed; return (vc: ViewContext<Ui>) => { map?.(vc); refreshToday(vc); }; },
  retire: (reason) => { if (reason === 'hidden') shell.replay.retire(); else if (reason === 'dispose') shell.replay.leave(); retireToday(reason); quietFocus = false; plansMenu?.close(); if (reason === 'dispose') { plansMenu?.dispose(); plansMenu = null; } retireInsights(); if (reason !== 'hidden') { viewChoice.reset(); shell.reset(reason === 'reset'); resetBoard(); if (reason === 'dispose') linked = null; } captures.retire(); reporting.retire(); boardMap.retire(reason); if (reason === 'reset') search.retire(); else if (reason === 'hidden') search.hidden(); else search.dispose(); },
  // Search run + selection, also for plans outside the loaded list: a change retires their part reads.
  partsKey: (vc) => (isSearching(vc) ? JSON.stringify([vc.ui.search!.key, vc.ui.selected]) : null),
  // While searching, part caches hold the selection and the few results opened just before it.
  retainParts: (vc) => (isSearching(vc) ? new Set([...opened, ...(vc.ui.selected ? [vc.ui.selected] : [])]) : null),
  paint(root, vc) {
    showFrame(vc);
    captures.beginPaint();
    const { read, failure, ui } = vc;
    endSelectionWithoutCleanup(vc);
    const env = read ? { ...vc.env, live: derivedBoard(vc).live } : vc.env;
    readRows(vc);
    const t = copy(env.locale);
    const old = document.getElementById('ap-search-q') as HTMLInputElement | null;
    caret = old && document.activeElement === old ? [old.selectionStart, old.selectionEnd] : null;
    if (!ui.search && search.active) search.clear();
    // The map belongs to the selected plan's reading; graph work runs only while Map is the shown tab.
    const mapPlan = read ? selectedPlan(vc) : null;
    // A plan opened from an OpenSpec change is the board's selection when the list holds it.
    vc.toolPlans?.attach({ openPlan: ref => openPlanFromOpenSpec(vc, ref) });
    // While Project plans is shown no plan is painted, so the shell's reading is the board's own (no plan): reconciling with the
    // plan here and with none in the footer would flip its key twice a paint and dispose the Settings menu just mounted.
    const readingShown = otherReading(vc);
    if (readingShown) closeProjectPlans();
    const knowledge = showingProjectPlans(vc);
    shell.reconcile(vc, readingShown ? null : mapPlan, { board: true, scope: readingScope(vc), awaiting: awaitingPlans(vc, mapPlan) });
    boardMap.sync(vc, mapPlan, readingScope(vc), ui.tab === 'map' && !!mapPlan && !shell.activePanel && !readingShown);
    const modes = testid(el('div', 'ap-row'), 'cleanup-modes');
    const mode = (archived: boolean) => {
      // A mode change retires Filters and its local focus state. Hand off before
      // the repaint hides the focused button, without taking focus from outside.
      if (archived !== ui.archived && document.activeElement?.closest('#ap-board-filters')) vc.handoff({ to: 'board-filters-trigger' });
      endSearch();
      vc.setUi({ archived, insightsPage: null, selected: null, filters: NO_FILTERS, reveal: 0, search: null, draft: NO_DRAFT, problem: null });
    };
    button(modes, 'cleanup-visible', t.current, () => mode(false), ui.archived ? 'ghost' : 'outline');
    button(modes, 'cleanup-archived', t.archived, () => mode(true), ui.archived ? 'outline' : 'ghost', vc.health?.ready === true && !vc.health.planCleanup);
    modes.querySelectorAll('button').forEach((b, i) => b.setAttribute('aria-pressed', String(i === (ui.archived ? 1 : 0))));
    const insights = showingInsights(vc);
    if (!insights) retireInsights();
    if (!read) {
      root.append(boardTop(vc, null, modes, null, false));
      root.append(cleanupNotice(vc));
      if (failure) root.append(failureBlock(failure, retryRead(vc), env.locale));
      else if (vc.health && !vc.health.ready) { if (shell.activePanel !== 'setup') root.append(setupNeeded(vc, t)); }
      else if (!(ui.archived && vc.health?.ready && !vc.health.planCleanup)) root.append(loadingBlock(env.locale));
      footer(root, vc, null);
      return;
    }
    const capable = vc.health?.planTaskSearch === 1;
    const v = capable ? searching(vc) : null;
    if (v) search.membership(env.live);
    // Derive once per list/search page, never walk every plan during an idle paint.
    if (v && (selectionHits !== v.page.hits || selectionHitCount !== v.page.hits.length)) {
      selectionHits = v.page.hits;
      selectionHitCount = v.page.hits.length;
      selectionSearchPlans = [...new Map(v.page.hits.map(h => [h.plan.key, h.plan])).values()];
    }
    if (!v) selectionPlans = visiblePlans(vc);
    selection.reconcile(selectionScope(vc),
      v ? selectionSearchPlans : selectionPlans!, v ? true : !!read.truncated, v ? !!v.page.checked : true);
    const empty = !v && emptyBoard(vc);
    // Location selects live in Filters: browsing applies them on choice, a search reruns with them.
    let locations: HTMLElement | null = null;
    const filters = derivedBoard(vc).filters;
    if (v && boardFor(vc).filtersOpen) {
      const c = v.criteria;
      const f = { project: c.project, worktree: c.worktree, session: c.session };
      // Choices: live locations plus those this frame has seen; never a full-library census.
      const options = searchFilterOptions([...read.plans, ...v.page.hits.map((h) => h.plan)], env.live, f, c.labels, env.boundSource, env.locale);
      locations = filterBar(f, options, (patch) => { const next = { ...f, ...patch }; runSearch(vc, { ...c, ...next, labels: labelsFor(vc, next, c.labels, options.sessions.find(o => o.id === next.session)) }); }, env.locale);
    } else if (!v && !empty && boardFor(vc).filtersOpen) {
      const setFilter = (patch: Partial<Filters>) => vc.setUi({ filters: { ...filters, ...patch }, insightsPage: insights ? 0 : null, reveal: 0 });
      locations = filterBar(filters, derivedBoard(vc).options(), setFilter, env.locale);
    }
    // The bar first (Current / Archived, search, Filters); concrete states right below it.
    const controls = boardTop(vc, v, modes, locations, capable);
    root.append(controls);
    if (failure && vc.lastGoodAt) root.append(staleBlock(failure, vc.lastGoodAt, env.locale, retryRead(vc)));
    const reload = reloadNote(vc);
    if (reload) root.append(reload);
    if (!read.captureEnabled) {
      const note = captureOffNote(vc.setup, env.locale);
      const p = testid(warningLine(note.text), 'capture-off');
      p.dataset.reason = note.reason;
      root.append(p);
    }
    // Project plans replaces the browse list, a shown search included; nothing of either is touched.
    const toolPlans = vc.toolPlans?.checked ? vc.toolPlans.render(resolveLanguage('auto', env.locale), plansSwitch(vc)) : null;
    if (toolPlans) { toolPlansBoard(root, vc, toolPlans); footer(root, vc, null); return; }
    if (showingToday(vc)) { root.append(todayBoard(vc)); footer(root, vc, null); return; }
    if (v) { root.append(searchStrip(v)); searchBoard(root, vc, v); footer(root, vc, selectedPlan(vc)); return; }
    if (insights) { root.append(insightsPage(vc, title => libraryHead(vc, title), p => openHistory(vc, p), () => { backToList(vc); vc.setUi({ insightsPage: null }); })); footer(root, vc, null); return; }
    if (empty && !knowledge) {
      const head = libraryHead(vc); if (head) root.append(head);
      root.append(cleanupNotice(vc));
      root.append(emptyBlock('empty-state', ui.archived ? t.noArchived : t.noPlans, ui.archived ? t.archivedHelp : t.plansHelp));
      const entry = projectPlansLink(vc, knowledgeProject(vc), id => openKnowledge(vc, id), true); if (entry) root.append(entry);
      footer(root, vc, null);
      return;
    }
    if (filters.project !== ALL || filters.worktree !== ALL || filters.session !== ALL) {
      const row = testid(el('div', 'ap-search-chips'), 'search-chips');
      button(row, 'search-clear', t.clear, clearAll, 'ghost');
      root.append(row);
    }

    const visible = derivedBoard(vc).plans;
    const plan = knowledge ? null : boardPlan(vc);
    const b = boardFor(vc);
    // An explicit selection of a plan inside a closed Finished fold opens that fold once (never on polls).
    if (ui.reveal && ui.reveal !== b.reveal) {
      b.reveal = ui.reveal;
      if (plan && !ui.archived && (plan.lifecycle === 'completed' || plan.lifecycle === 'cancelled')) b.finished.set(placeOf(plan, env.live, env.boundSource).projectKey, true);
    }
    const board = el('div', `ap-board${selection.mode ? ' ap-selecting' : ''}`);
    board.dataset.retainKey = 'board';
    const chooser = plan ? boardChooser(vc, plan, visible) : null;
    // Without a chooser the narrow board hides its rows only here: Back leads to them.
    if (chooser || knowledge) board.classList.add('ap-has-chooser');
    const list = planList(visible, plan, env, (key) => vc.setUi({ selected: key, reveal: nextReveal() }), ui.archived, b, heading => libraryHead(vc, ...(chooser ? [chooser] : []), heading),
      project => !selection.mode && project.startsWith('p:') ? projectPlansLink(vc, project.slice(2), id => openKnowledge(vc, id)) : null,
      knowledge ? `p:${projectPlansProject()}` : null);
    // The narrow board hides the project rows, so the entry stands under the chooser there.
    const entry = knowledge || selection.mode ? null : projectPlansLink(vc, knowledgeProject(vc), id => openKnowledge(vc, id), true);
    if (entry) list.querySelector('.ap-plan-list-head')?.after(entry);
    board.append(list);
    const detail = testid(el('section', 'ap-detail'), 'plan-detail');
    detail.setAttribute('aria-label', t.detail);
    if (knowledge) detail.append(projectPlansView(vc, () => { closeProjectPlans(); vc.handoff({ to: 'plans-trigger' }); vc.setUi({}); }));
    else if (plan) detailPane(detail, vc, plan, filters.session);
    else detail.append(derivedBoard(vc).quietExcluded ? quietEmpty(vc) : emptyBlock('filtered-empty', t.noMatch, t.chooseLocation));
    board.append(detail);
    root.append(board);

    footer(root, vc, plan);
  },
  // An explicit selection reveals its detail once; later paints (polls, task jumps) never scroll back to it.
  afterPaint(root, vc, previousPageScroll, previousFocus) {
    shell.afterPaint(root);
    if (plansMenu && !root.contains(plansMenu.root)) { plansMenu.dispose(); plansMenu = null; }
    plansMenu?.refresh();
    restoreHistoryMapFocus(root, vc.reading);
    captures.endPaint();
    const input = root.querySelector<HTMLInputElement>('#ap-search-q');
    if (caret && input && document.activeElement === input) input.setSelectionRange(caret[0], caret[1]);
    revealBoardDetail(root, vc, previousPageScroll, previousFocus);
    currentTask(root, vc);
    restoreTodayPlace(root);
    boardMap.afterPaint(root, vc, vc.read ? selectedPlan(vc) : null, progressTab);
    // Once: the Filters trigger or heading after it closed or opened, or a fold's own toggle (its
    // shared hook would otherwise restore to the first project's).
    const f = boardFocus;
    focusNext(null);
    if (f) {
      const target = f.to === 'trigger' ? root.querySelector<HTMLElement>('[data-testid="board-filters-trigger"]')
        : f.to === 'panel' ? root.querySelector<HTMLElement>('#ap-board-filters-h')
        : [...root.querySelectorAll<HTMLElement>('[data-testid="board-finished-toggle"]')].find((n) => n.dataset.project === (f.to === 'fold' ? f.project : '')) ?? null;
      target?.focus({ preventScroll: true });
      if (f.to === 'fold' && f.notice && target && document.activeElement === target) say(copy(vc.env.locale)[f.notice]);
    }
  },
  missingFocus: missingMapPreviewFocus,
  preserveFocus: (previous, next) => { preserveMapFocus(previous, next); preserveLiveSelects(previous, next); focusRegroupedPlan(previous, next); preserveQuietSwitch(previous, next); },
  reconcilePaint: retainBoardList,
});

/** A loading pane may fit without scrolling. Only spend the selection's reveal on a settled pane. */
function revealBoardDetail(root: HTMLElement, vc: ViewContext<Ui>, previousPageScroll: number, previousFocus: Element | null) {
  const { reveal, selected, tab } = vc.ui;
  const waiting = pendingDetailReveal?.token === reveal ? pendingDetailReveal : null;
  pendingDetailReveal = null;
  if (!reveal || reveal === revealed) return;

  const owner = ownerOf(vc);
  const detail = root.querySelector<HTMLElement>('[data-testid="plan-detail"]');
  // Task hits have their own canonical reveal; the pane scroll must not override it.
  const taskHit = (pendingTask?.origin === 'search' || pendingTask?.origin === 'today') && pendingTask.key === selected;
  const plan = selectedPlan(vc) ?? (isSearching(vc) ? search.selectedPlan() : null);
  const canReveal = detail && plan && plan.key === selected && !shell.activePanel && !taskHit
    && !window.matchMedia('(min-width: 820px)').matches
    && (!waiting || waiting.owner === owner && waiting.top === previousPageScroll && waiting.focus === previousFocus);
  if (canReveal && (tab === 'progress' || tab === 'map')) {
    const part = vc.detail(plan);
    const mapLoading = tab === 'map' && detail.querySelector('[data-testid="map-state"][data-state="loading"]');
    if (!part || part.state === 'loading' || part.state === 'ready' && (viewChoice.current.pending || mapLoading)) {
      // Compare the focus from before replacement with the focus this paint leaves behind.
      // This treats a restored control as continuity, not as the reader moving on.
      const doc = root.ownerDocument;
      pendingDetailReveal = { token: reveal, owner, top: doc.scrollingElement?.scrollTop ?? 0,
        focus: doc.hasFocus() ? doc.activeElement : null };
      return;
    }
  }
  revealed = reveal;
  if (canReveal) detail.scrollIntoView({ block: 'start' });
}

/** Opening an inbox row is read-only: it leaves board selection, filters and search as they are. */
function openInbox(vc: ViewContext<Ui>, row: InboxRowView) {
  revealInboxTask(vc.reading, selectedPlan(vc), row, id => boardMap.revealTask(id));
}
const compactInbox = new CompactInbox();
/**
 * The waits OpenChamber shows for the coordinator of the plan on screen, from what its detail pane reads for this paint: run
 * records only on Map, List and History, else the host's own list. None while something else than a plan stands in the board's place.
 */
function boardWaits(vc: ViewContext<Ui>, plan: PlanView | null) {
  const { env, workflows } = vc;
  if (!vc.read || !plan || otherReading(vc) || !trusted(plan, env)) return null;
  const census = censusFor(plan.ownerSessionId, plan.directory, vc.live);
  const waits = observedWaits({
    surface: 'page', plan, census, facts: planFacts(plan, vc.detail(plan), env.boundSource), runs: planRuns(vc, plan, census), verified: true, currentSession: null, liveSeq: vc.live.seq,
  }, { panel: workflows, mayMiss: vc.workflowsMayMiss }, resolveLanguage('auto', env.locale));
  return observedList(waits, 'page', env, workflows, { announce: text => vc.announce(text, vc.currentContext), offerSession: true });
}
/** The plan's own run request on the views that show sub-agents: History draws their runs and is read again when a run changes. */
const planRunRequest = (vc: ViewContext<Ui>, plan: PlanView) => vc.read && (vc.ui.tab === 'progress' || vc.ui.tab === 'map' || vc.ui.tab === 'history') ? runClaim(vc.read, plan.ownerSessionId, plan) : null;
/** One run visit for this plan's verified coordinator, shared by Needs you, the separate roster and the map cards. */
const planRuns = (vc: ViewContext<Ui>, plan: PlanView, census: Census | null) => {
  const request = planRunRequest(vc, plan);
  return request && trusted(plan, vc.env) ? vc.runs(request, census ?? undefined) : null;
};
function compactInboxSection(vc: ViewContext<Ui>, triggerMount: HTMLElement) {
  const plan = selectedPlan(vc);
  return inboxSection(vc.inbox!, vc.env, {
    observed: boardWaits(vc, plan),
    open: row => openInbox(vc, row), stale: vc.failure && vc.lastGoodAt ? vc.lastGoodAt : null,
    state: compactInbox, surface: 'page', keys: new Set(plan ? [plan.key] : []), scopeComplete: true,
    identity: ownerOf(vc), shownPlan: plan?.key, changed: () => vc.setUi({}), retry: vc.retry, triggerMount,
    focus: hook => vc.handoff({ to: hook }),
  });
}

/** A plan chosen on the Insights page opens on its History. */
function openHistory(vc: ViewContext<Ui>, plan: PlanView) {
  const target = viewReadingKey(vc, readingScope(vc), plan);
  viewChoice.identify(target);
  viewChoice.choose(target, 'history');
  vc.setUi({ selected: plan.key, tab: 'history', insightsPage: null, reveal: nextReveal() });
}

/** Leaves search for ordinary browsing: no run, no reveal, no typed text. */
function endSearch() {
  // The bounded recent set outlives the search (a cache reset clears the caches themselves).
  const previous = frame?.ui.selected;
  if (previous) opened = [...opened.filter((k) => k !== previous), previous].slice(-RECENT_OPENED);
  search.clear(); pendingTask = null; heldPlan = null; openedHit = null;
  if (frame) setText(frame, '');
}

/** Starts a run for these criteria; never for the host session, never without words or a status. */
function runSearch(vc: ViewContext<Ui>, criteria: SearchCriteria) {
  if (!vc.read || vc.health?.planTaskSearch !== 1) return;
  if (!searchable(criteria)) { vc.setUi({ problem: { kind: 'empty' } }); return; }
  // The submit may be much later than its last paint, with no visible age
  // change to trigger a repaint. Freeze the clock at the actual traversal.
  criteria = { ...criteria, quiet: { hide: vc.quiet.hide, now: Date.now() } };
  const owner = ownerOf(vc);
  const key = JSON.stringify([owner, criteriaKey(criteria), ++submits]);
  // The recent set survives runs (bounded); the selection being left joins it.
  const previous = vc.ui.selected;
  if (previous) opened = [...opened.filter((k) => k !== previous), previous].slice(-RECENT_OPENED);
  pendingTask = null; heldPlan = null; openedHit = null;
  search.submit(key, criteria, { storeId: vc.read.storeId, binding: vc.read.binding }, vc.live);
  vc.setUi({
    search: { key, owner, criteria }, filters: { project: criteria.project, worktree: criteria.worktree, session: criteria.session },
    draft: { lifecycle: criteria.lifecycle, status: criteria.status, source: criteria.source }, selected: null, problem: null, reveal: 0,
  });
}

/** Board filters the next search uses: the submitted ones while searching, else the shown ones. */
function boardFilters(vc: ViewContext<Ui>): Filters {
  const s = searching(vc)?.criteria;
  if (s) return { project: s.project, worktree: s.worktree, session: s.session };
  return vc.read ? derivedBoard(vc).filters : NO_FILTERS;
}
function labelsFor(vc: ViewContext<Ui>, f: Filters, previous: SearchCriteria['labels'] = {}, selectedSession?: Option): SearchCriteria['labels'] {
  // Location names omit unavailable decoration; session names retain the selected option's origin.
  const options = (part: keyof Filters) => searchFilterOptions(vc.read?.plans ?? [], vc.env.live, { ...f, [part]: ALL }, previous, vc.env.boundSource, vc.env.locale);
  const name = (list: Option[], id: string, old?: string) => (id === ALL ? undefined : list.find((x) => x.id === id)?.label ?? old);
  const session = selectedSession ?? searchFilterOptions(vc.read?.plans ?? [], vc.env.live, f, previous, vc.env.boundSource, vc.env.locale).sessions.find((x) => x.id === f.session);
  const titled = f.session !== ALL && session && !session.sessionGenerated;
  const retainedTitle = previous.sessionId === f.session && !previous.sessionGenerated ? previous.session : undefined;
  const labels: SearchCriteria['labels'] = {
    project: name(options('project').projects, f.project, previous.project),
    worktree: name(options('worktree').worktrees, f.worktree, previous.worktree),
    session: f.session === ALL ? undefined : titled ? session?.label : retainedTitle ?? session?.label,
  };
  if (f.session !== ALL) {
    labels.sessionId = f.session;
    if (!titled && !retainedTitle) labels.sessionGenerated = true;
  }
  return labels;
}

function submitDraft() {
  const vc = frame;
  if (!vc?.read) return;
  const q = draftText(vc);
  const problem = queryProblem(q, vc.env.locale);
  if (problem) { vc.setUi({ problem: { kind: 'query', q } }); return; }
  const f = boardFilters(vc);
  const d = vc.ui.draft;
  runSearch(vc, { q: q.trim(), source: d.source, lifecycle: d.lifecycle, status: d.status, ...f, archived: vc.ui.archived, labels: labelsFor(vc, f, vc.ui.search?.criteria.labels) });
}

/** Removing a chip is a deliberate widening: the rest is searched again, or browsing resumes. */
function removeChip(kind: ChipKind) {
  const vc = frame;
  const c = vc ? searching(vc)?.criteria : null;
  if (!vc || !c) return;
  toRegion(vc, 'removed');
  const next: SearchCriteria = { ...c, labels: { ...c.labels } };
  if (kind === 'q') { next.q = ''; setText(vc, ''); }
  else if (kind === 'project') { next.project = ALL; next.worktree = ALL; }
  else next[kind] = ALL;
  if (searchable(next)) { if (kind !== 'q') setText(vc, next.q); runSearch(vc, next); return; }
  endSearch();
  vc.setUi({ search: null, filters: { project: next.project, worktree: next.worktree, session: next.session }, draft: NO_DRAFT, problem: null, selected: null, reveal: 0 });
  say(copy(vc.env.locale).ended);
}
function clearAll() {
  const vc = frame;
  if (!vc) return;
  toRegion(vc, 'cleared');
  endSearch();
  vc.setUi({ search: null, filters: NO_FILTERS, draft: NO_DRAFT, problem: null, selected: null, reveal: 0 });
  say(copy(vc.env.locale).clearedAll(vc.ui.archived));
}

/**
 * The board bar: Current / Archived, the search field and Filters (docs/ui/search.md). A
 * service without search keeps Current / Archived and Filters with the location selects only.
 */
function boardTop(vc: ViewContext<Ui>, v: SearchViewState | null, modes: HTMLElement, locations: HTMLElement | null, capable: boolean) {
  const b = boardFor(vc);
  const filtersKey = b.filtersKey;
  const epoch = boardEpoch;
  const submitted = v?.criteria ?? null;
  const draft = vc.ui.draft;
  const f = submitted ?? vc.ui.filters;
  const active = (capable ? [draft.lifecycle, draft.status, draft.source].filter((x) => x !== ALL).length : 0) + [f.project, f.worktree, f.session].filter((x) => x !== ALL).length;
  // Every callback is bound to the Filters identity it was painted under.
  const setOpen = (open: boolean, focus: 'trigger' | 'panel' | null) => {
    if (!area.isConnected || board.filtersKey !== filtersKey || boardEpoch !== epoch) return;
    if (!open && focus === null && outsideFiltersPress === filtersKey) return;
    if (board.filtersOpen === open && focus === null) return;
    board.filtersOpen = open; focusNext(focus ? { to: focus } : null); frame?.updateUi(() => ({}));
  };
  const area = testid(el('section', 'ap-search-area'), capable ? 'search' : 'board-bar');
  const trailing = el('div', 'ap-library-actions');
  const inbox = vc.inbox ? compactInboxSection(vc, trailing) : null;
  trailing.append(shell.settingsButton(vc, kind => {
    if (kind === 'setup') vc.requestSetup();
    if (kind === 'troubleshooting') { const p = reportingClaim(vc, selectedPlan(vc)); if (!p.open) p.toggle(); else p.refresh(); }
  }));
  area.setAttribute('aria-label', capable ? copy(vc.env.locale).search : copy(vc.env.locale).filter);
  area.append(boardBar({
    current: () => area.isConnected && board.filtersKey === filtersKey && boardEpoch === epoch,
    modes, locations, active, open: b.filtersOpen, setOpen,
    title: el('h1', 'ap-library-title', copy(vc.env.locale).heading), quiet: quietCheck(vc), trailing,
    scope: submitted ? scopeLine(submitted, vc.ui.archived, vc.env.locale) : null,
    search: capable ? {
      text: () => draftText(vc), setText: (q) => setText(vc, q),
      draft, setDraft: (patch) => { if (area.isConnected && board.filtersKey === filtersKey && boardEpoch === epoch) vc.updateUi((u) => ({ draft: { ...u.draft, ...patch } })); },
      // Search from inside Filters closes it and returns focus to its trigger; Enter in the field keeps Filters as it is.
      submit: () => {
        if (!area.isConnected || board.filtersKey !== filtersKey || boardEpoch !== epoch) return;
        const fromPanel = !!document.activeElement?.closest('#ap-board-filters');
        if (fromPanel) { board.filtersOpen = false; focusNext({ to: 'trigger' }); }
        submitDraft();
        if (fromPanel) frame?.updateUi(() => ({}));
      },
      submitted, problem: vc.ui.problem ? (vc.ui.problem.kind === 'query' ? queryProblem(vc.ui.problem.q, vc.env.locale) : copy(vc.env.locale).emptyQuery) : null, sources: vc.read?.sources ?? [], archived: vc.ui.archived,
    } : null,
  }, vc.env.locale));
  const popup = area.querySelector<HTMLElement>('[data-live-popup]');
  if (popup) popup.dataset.livePopup = filtersKey;
  if (!capable && vc.read) area.append(unavailableNote(vc.env.locale));
  const notice = quietNotice(vc); if (notice) area.append(notice);
  if (inbox) area.append(inbox);
  return area;
}

/**
 * Hide quiet sits inside Filters. Toggling it saves and repaints the board, and the switch is
 * disabled while the save is in flight, which drops focus. Focus returns to the fresh switch once
 * it is enabled again, unless the person moved elsewhere or out of this frame meanwhile; Filters stays open.
 */
let quietFocus = false;
function preserveQuietSwitch(previous: HTMLElement, next: HTMLElement) {
  const doc = previous.ownerDocument, active = doc.activeElement;
  if (active instanceof HTMLElement && active.dataset.testid === 'quiet-plan-filter' && previous.contains(active)) quietFocus = true;
  else if (!quietFocus || (active && active !== doc.body)) { quietFocus = false; return; }
  const fresh = next.querySelector<HTMLInputElement>('[data-testid="quiet-plan-filter"]');
  if (!fresh) { quietFocus = false; return; }
  // Never pull focus out of the host or a sibling frame.
  if (!(document.hasFocus?.() ?? true)) { quietFocus = false; return; }
  if (!fresh.disabled) { fresh.focus({ preventScroll: true }); quietFocus = false; }
}

/** Insights paints neither the plan rows nor the cleanup panel, so actions that need them return to the list first. */
function leaveInsights(vc: ViewContext<Ui>) {
  closeProjectPlans();
  if (showingInsights(vc)) vc.setUi({ insightsPage: null });
}

/** Select mode's bar (Done, Select all, count, actions); none until the mode starts from the Plans menu. */
function selectionControl(vc: ViewContext<Ui>) {
  if (vc.health?.planCleanup !== 1 || !vc.read || !bulkCleanupAvailable(vc)) return null;
  const scope = selectionScope(vc), epoch = boardEpoch;
  return selectionBar(selection, vc.env.locale, vc.ui.archived,
    () => { if (boardEpoch === epoch) selectionChanged(); },
    action => {
      if (boardEpoch !== epoch) return;
      leaveInsights(vc);
      vc.requestSelection(action, { ...selection.snapshot(), scope });
    },
    vc.cleanup.pending || !!vc.failure,
    // Done removes the bar it sits in: hand focus to the Plans menu trigger, with or without an opened plan.
    () => vc.handoff({ to: 'plans-trigger' }));
}

/**
 * Plan | Project plans, the rail's switch, at the top of the plan list and of Project plans: between the reports of agents and what the
 * project keeps in its planning tools. It is there under the rule the rail has it, so a project without such a tool has none.
 */
function plansSwitch(vc: ViewContext<Ui>) {
  const { toolPlans } = vc, epoch = boardEpoch;
  if (!toolPlans || !(toolPlans.checked || toolPlans.offered)) return null;
  return readingSwitch({
    hook: 'plans-switch', change: null, shown: toolPlans.checked ? 'other' : 'plan',
    plan: () => { if (boardEpoch !== epoch || !toolPlans.checked) return; vc.handoff({ to: 'plans-switch-plan', heading: regionHeading }); toolPlans.close(); },
    other: () => { if (boardEpoch !== epoch || toolPlans.checked) return; closeReadings(vc); toolPlans.show(vc.directory); },
  }, resolveLanguage('auto', vc.env.locale));
}

/**
 * The Plans menu: Select plans, the Tidy entry and Insights. One instance outlives repaints, so a
 * poll never closes it. Each entry keeps the eligibility, scope and effect of the button it replaced;
 * the Tidy entry needs the cleanup capability only and is disabled, not hidden, while a run is pending, a failure shows or a
 * submitted search must be refreshed; with nothing eligible it stays enabled and its panel says so.
 */
let plansMenu: ReturnType<typeof moreMenu> | null = null;
function plansMenuMount(vc: ViewContext<Ui>, parent: HTMLElement) {
  const tidy = tidyCopy(vc.env.locale);
  const cleanup = vc.health?.planCleanup === 1 && !!vc.read;
  const insights = !!vc.read && vc.health?.planInsights === 1 && !vc.ui.search;
  const items: MoreMenuItem[] = [], runs = new Map<string, () => void>();
  const epoch = boardEpoch, busy = vc.cleanup.pending || !!vc.failure;
  // Select plans and Tidy act on the list and its panel, which the Insights page does not paint: they leave it first.
  const add = (id: string, label: string, run: () => void, extra: Partial<MoreMenuItem> = {}) => {
    items.push({ id, label, ...extra });
    runs.set(id, () => { if (boardEpoch === epoch) run(); });
  };
  if (cleanup && bulkCleanupAvailable(vc) && !selection.mode) {
    add('select', selectionCopy(vc.env.locale).select, () => { leaveInsights(vc); selection.clear(); selection.mode = true; selectionChanged(); }, { testId: 'plans-select', disabled: busy });
  }
  if (cleanup) {
    add('tidy', vc.ui.archived ? tidy.deleteArchived : tidy.archiveClosed, () => { leaveInsights(vc); vc.requestTidy(); }, { testId: 'tidy-open', disabled: busy || !bulkCleanupAvailable(vc) });
  }
  if (insights) {
    const active = showingInsights(vc);
    add('insights', insightLabels[vc.env.locale].title, () => vc.setUi({ insightsPage: active ? null : 0 }), { testId: 'board-insights', checked: active });
  }
  if (projectPlansOffered(vc)) {
    const active = showingProjectPlans(vc), entry = projectPlansEntry(vc.env.locale);
    add('project-plans', entry.label, () => {
      if (active) { closeProjectPlans(); vc.setUi({}); return; }
      const project = derivedBoard(vc).filters.project;
      openKnowledge(vc, project.startsWith('p:') ? project.slice(2) : null);
    }, { testId: 'board-project-plans', checked: active, description: entry.description, disabled: selection.mode && vc.cleanup.pending });
  }
  if (todayOffered(vc)) {
    const active = showingToday(vc);
    add('today', todayEntry(vc).label, () => { if (active) { closeToday(); vc.setUi({}); } else { closeReadings(vc); openToday(vc); } }, { testId: 'board-today', checked: active, description: todayEntry(vc).description });
  }
  if (!items.length) { plansMenu?.dispose(); plansMenu = null; return false; }
  const options = { label: tidy.plansMenu, identity: 'plans', items, onSelect: (id: string) => runs.get(id)?.() };
  plansMenu ??= moreMenu(options);
  plansMenu.setOptions(options);
  plansMenu.mount(parent);
  return true;
}

/** Today or Project plans stands in the board's place; only one of them does at a time. */
const otherReading = (vc: ViewContext<Ui>) => !!vc.toolPlans?.checked || showingToday(vc);
const closeReadings = (vc: ViewContext<Ui>) => { closeToday(); if (vc.toolPlans?.checked) vc.toolPlans.close(); };

/**
 * Project plans in the board's place. Wide with a plan open: the list takes the list column and the plan the detail column.
 * Otherwise either of them has the whole width, and the list column is not painted. The search, filters and selection are not
 * touched, so the switch finds them as they were left.
 */
function toolPlansBoard(root: HTMLElement, vc: ViewContext<Ui>, parts: ToolPlansParts) {
  const board = el('div', 'ap-board ap-tool-plans-board');
  board.dataset.retainKey = 'board';
  if (parts.column) {
    const column = el('section', 'ap-plan-list ap-tool-plans-column');
    column.dataset.scrollKey = 'tool-plans-list';
    column.setAttribute('aria-label', vc.toolPlans!.entryText(resolveLanguage('auto', vc.env.locale)).entry);
    column.append(parts.column);
    board.append(column);
  } else board.classList.add('ap-tool-plans-whole');
  const detail = testid(el('section', 'ap-detail'), 'tool-plans-detail');
  detail.setAttribute('aria-label', vc.toolPlans!.planOpen ? copy(vc.env.locale).detail : vc.toolPlans!.entryText(resolveLanguage('auto', vc.env.locale)).entry);
  detail.append(parts.detail);
  if (parts.detail.childElementCount) board.append(detail);
  root.append(board);
}

/** Today in the board's place, in one column of its own: it belongs to no plan and has no list beside it. */
function todayBoard(vc: ViewContext<Ui>) {
  const board = el('div', 'ap-board ap-today-board');
  board.dataset.retainKey = 'board';
  const detail = el('div', 'ap-detail');
  detail.append(todayView(vc, {
    leave: () => { closeToday(); backToList(vc); vc.setUi({}); },
    open: async (ref, task) => {
      const outcome = await openLinkedPlan(vc, ref, {
        held: todayVisit(), task,
        // A task takes focus itself once its row is there.
        leave: () => { closeToday(); if (!task) vc.handoff({ heading: root => root.querySelector('[data-testid="plan-title"]') }); },
      });
      return outcome === 'opened' ? null : outcome === 'gone' ? 'gone' : 'unread';
    },
  }));
  board.append(detail);
  return board;
}

/** The library's header: its heading (and chooser), Select mode's bar and the Plans menu, which shares a first line with the switch to Project plans where there is one. */
function libraryHead(vc: ViewContext<Ui>, ...lead: HTMLElement[]) {
  const row = el('div', 'ap-row ap-plan-list-head'), plans = plansSwitch(vc);
  if (plans) { row.append(plans); plansMenuMount(vc, row); }
  row.append(...lead);
  const bar = selectionControl(vc); if (bar) row.append(bar);
  if (!plans) plansMenuMount(vc, row);
  return row.childElementCount ? row : null;
}

/** While searching: the removable constraint chips and the last explicit outcome, outside Filters. */
function searchStrip(v: SearchViewState) {
  const vc = frame!;
  const strip = el('div', 'ap-search-strip');
  const unavailable = new Set<ChipKind>();
  for (const part of v.blockedParts) unavailable.add(part);
  if (v.criteria.source !== ALL && !vc.read?.sources.some((s) => s.id === v.criteria.source)) unavailable.add('source');
  strip.append(chipsBlock(v.criteria, unavailable, { remove: removeChip, clearAll }, vc.env.locale), statusLine(v, vc.env.locale));
  return strip;
}

function searchBoard(root: HTMLElement, vc: ViewContext<Ui>, v: SearchViewState) {
  const { env, ui } = vc;
  const epoch = boardEpoch;
  const c = v.criteria;
  const selected = selectedPlan(vc);
  const board = el('div', `ap-board${selection.mode ? ' ap-selecting' : ''}`);
  const results = resultsBlock(v, env, {
    selection: selection.mode ? { has: key => selection.has(key), disabled: vc.cleanup.pending, toggle: plan => { if (boardEpoch === epoch) { selection.toggle(plan); selectionChanged(); } } } : undefined,
    selected: openedHit && openedHit.key === ui.selected ? openedHit : null,
    openPlan: (hit) => openHit(vc, v, hit, null),
    openTask: (hit) => openHit(vc, v, hit, hit.task),
    quietEmpty: () => quietEmpty(vc),
    report: plan => {
      const known = selected?.key === plan.key ? selected : rowPlans.get(plan.key);
      return known && known.revision > plan.revision ? known : plan;
    },
    more: () => { toRegion(vc, 'updated'); search.more(); },
    // Focus waits on the heading while the search reads: a new failure offers the retry again and takes it back.
    retry: () => { vc.handoff({ waiting: regionHeading, heading: root => root.querySelector('[data-testid="search-loading"]') ? null : regionHeading(root),
      notice: (_heading, locale = vc.env.locale) => copy(locale).resumed, quiet: true }); if (v.blocked) runSearch(vc, c); else search.more(); },
    refresh: () => runSearch(vc, c),
    page: (delta) => { search.showPage(delta); vc.retry(); },
    removeLocation: (part) => removeChip(part),
    clearAll,
  });
  // The results heading, Select mode's bar and the Plans menu share one header row.
  const heading = results.querySelector<HTMLElement>('[data-testid="search-results-heading"]');
  const head = libraryHead(vc, ...(heading ? [heading] : []));
  if (head) results.prepend(head);
  head?.after(cleanupNotice(vc));
  if (!head) results.append(cleanupNotice(vc));
  board.append(results);
  const detail = testid(el('section', 'ap-detail'), 'plan-detail');
  detail.setAttribute('aria-label', copy(env.locale).detail);
  const request = search.selectedPlan();
  const plan = selected;
  if (plan) detailPane(detail, vc, plan, c.session !== ALL ? c.session : null);
  else if (request && request.key === ui.selected) {
    const d = vc.detail(request);
    detail.append(partState('detail-loading', PLAN_NOUN[resolveLanguage('auto', env.locale)], d?.state === 'error' ? d : null, vc.retry, env.locale));
  } else detail.append(emptyBlock('search-pick', copy(env.locale).pick, ''));
  board.append(detail);
  root.append(board);
}

/**
 * A plan chosen from an OpenSpec change, or from Today, is shown whatever the board lists. During a search it is the search's own selection when
 * it is among the results. A plan the board's list holds is selected; any other is read first (the evidence links plans of both archive
 * states and of any place in the verified source), and the board moves to the mode it needs, with its filters cleared and the search
 * left, before selecting it. The answer says whether it was opened: a plan that is gone, or cannot be read, moves nothing.
 */
function openPlanFromOpenSpec(vc: ViewContext<Ui>, ref: { source: string; plan: string }): OpenPlanOutcome | Promise<OpenPlanOutcome> {
  // The reading the reader pressed Open plan in. Closing it retires this move for good, even if OpenSpec is opened again.
  const epoch = vc.toolPlans?.epoch, held = () => { const now = (frame ?? vc).toolPlans; return !!now?.checked && now.epoch === epoch; };
  return openLinkedPlan(vc, ref, { held });
}
/** `held`: whether what the plan is opened from still stands. `leave` runs right before the board moves; `task` is then chosen on the plan's Map, or revealed in its List when that is what the plan opens on. */
interface LinkedOpening { held: () => boolean; leave?: () => void; task?: { id: string; title: string } | null }
function openLinkedPlan(vc: ViewContext<Ui>, ref: { source: string; plan: string }, from: LinkedOpening): OpenPlanOutcome | Promise<OpenPlanOutcome> {
  const key = `${ref.source}/${ref.plan}`;
  const turn = ++linkTurn;
  const v = searching(vc);
  const hit = v?.page.hits.find(h => h.plan.key === key);
  if (v && hit) { linked = null; from.leave?.(); openHit(vc, v, hit, null); awaitTask(key, from.task); return 'opened'; }
  if (vc.read && derivedBoard(vc).plans.some(p => p.key === key)) {
    linked = null; from.leave?.();
    if (v) endSearch();
    awaitTask(key, from.task);
    if (v) { vc.setUi({ search: null, draft: NO_DRAFT, problem: null, selected: key, reveal: nextReveal(), insightsPage: null }); return 'opened'; }
    vc.setUi({ selected: key, reveal: nextReveal(), insightsPage: null });
    return 'opened';
  }
  return resolveLinkedPlan(vc, ref, key, turn, from);
}
function awaitTask(key: string, task: LinkedOpening['task']) {
  if (!task) return;
  pendingTask = { key, item: task.id, title: task.title, stage: 'open', origin: 'today' };
  viewChoice.reset(); // also a plan already on screen opens on its own view, not on the one that was left
}

function resolveLinkedPlan(vc: ViewContext<Ui>, ref: { source: string; plan: string }, key: string, turn: number, from: LinkedOpening): OpenPlanOutcome | Promise<OpenPlanOutcome> {
  const read = vc.read;
  if (!read || !from.held()) return 'unread';
  const owner = ownerOf(vc);
  const own = () => turn === linkTurn && !!frame && ownerOf(frame) === owner && frame.read?.storeId === read.storeId;
  return readPlanHead(vc.service(own), { sourceId: ref.source, id: ref.plan }).then((head): OpenPlanOutcome => {
    const now = frame;
    // The reader may have gone Back to plans while the plan was read: nothing moves then.
    if (!own() || !now || !from.held()) return 'unread';
    if (!head.ok) return head.status === 404 ? 'gone' : 'unread';
    const e = head.envelope;
    // The same store, binding and verified source the list was read from, as a plan's detail is.
    if (e.storeId !== read.storeId || e.binding.sourceId !== read.binding.sourceId || e.binding.verified !== read.binding.verified
      || !e.sources.some(s => s.id === ref.source && s.verified)) return 'unread';
    const archived = head.plan.cleanup?.state === 'archived';
    if (archived !== now.ui.archived && now.health?.ready && !now.health.planCleanup) return 'unread';
    linked = { key, plan: head.plan, owner };
    from.leave?.();
    if (searching(now)) endSearch();
    awaitTask(key, from.task);
    const select = { insightsPage: null, selected: key, reveal: nextReveal(), search: null, draft: NO_DRAFT, problem: null };
    // Leaving Current plans for Archived plans (or back) is the list's own mode change: its filters start again.
    now.setUi(archived === now.ui.archived ? select : { ...select, archived, filters: NO_FILTERS });
    return 'opened';
  }, (): OpenPlanOutcome => 'unread');
}

/** Opening a hit is read-only: select its plan; a task waits for complete current detail, then is revealed once. */
function openHit(vc: ViewContext<Ui>, v: SearchViewState, hit: SearchHitView, task: { id: string; title: string } | null) {
  search.select(hit.plan.key);
  const previous = vc.ui.selected;
  if (previous && previous !== hit.plan.key) opened = [...opened.filter((k) => k !== previous && k !== hit.plan.key), previous].slice(-RECENT_OPENED);
  openedHit = { key: hit.plan.key, item: task?.id ?? null };
  pendingTask = task ? { key: hit.plan.key, item: task.id, title: task.title, stage: 'search', run: v.run, origin: 'search' } : null;
  const request = search.selectedPlan();
  if (request) {
    const key = viewReadingKey(vc, readingScope(vc), request);
    viewChoice.identify(key);
    if (task) viewChoice.choose(key, 'list');
  }
  vc.setUi({ selected: hit.plan.key, tab: 'progress', reveal: nextReveal() });
}

/** Opens one of the lines under the plan and goes there: a sub-agent's workflow run, or a run's sub-agents. */
function unfold(line: 'workflow-line' | 'subagent-line') {
  const details = document.querySelector<HTMLDetailsElement>(`details[data-testid="${line}"]`);
  if (!details) return;
  details.open = true;
  details.querySelector('summary')!.focus();
}

/** One selected plan's views (board browsing and search alike). */
function detailPane(detail: HTMLElement, vc: ViewContext<Ui>, plan: PlanView, compareSession: string | null) {
  const { env, ui } = vc;
  // Keep count observations current even when a surface panel replaces the ordinary DOM.
  const runRequest = planRunRequest(vc, plan);
  const census = trusted(plan, env) ? censusFor(plan.ownerSessionId, plan.directory, vc.live) : null;
  const runs = planRuns(vc, plan, census);
  if (surface(detail, vc, plan)) return;
  const { workflows } = vc;
  planPane(detail, vc, plan, {
    view: ui.tab === 'progress' ? 'list' : ui.tab, choose: view => chooseTab(vc, view === 'list' ? 'progress' : view),
    pending: viewChoice.current.pending, shell, map: boardMap, mapShown: ui.tab === 'map', switchable: true, scope: readingScope(vc), compareSession,
    answering: () => compactInbox.expanded ?? vc.inbox?.device?.expanded('page') ? compactInbox.opened : null,
    runs: runRequest ? { request: runRequest.request, panel: runs } : null,
    census: () => censusFor(plan.ownerSessionId, plan.directory, vc.live),
    comparison: () => vc.read && captureComparisonBlock(captures.claim({
      owner: JSON.stringify([ownerOf(vc),vc.ui.search?.key ?? null,vc.ui.filters]),
      request: { storeId: vc.read.storeId, binding: vc.read.binding, source: plan.sourceId, plan: plan.id, cleanupRev: plan.cleanup?.revision ?? 0 },
      revision: plan.revision, capable: vc.health?.documentCaptureComparison === 1,
    }), env.locale),
    historyLead: (article, link) => {
      const panel = shownDigest = vc.digest(plan);
      if (panel) {
        shell.reviewedThrough(panel.reviewedThrough);
        article.append(digestBlock(panel, env, (item, title) => { pendingTask = { key: plan.key, item, title, stage: 'detail', origin: 'history' }; panel.announce(said(messages.en.opening(title), messages.ru.opening(title), messages['zh-CN'].opening(title))); }, link));
      }
      const current = vc.detail(plan);
      if (vc.health?.planInsights === 1 && current?.state === 'ready') {
        const insights = closedPlanInsights(plan, current.value, env.locale);
        if (insights) article.append(insights);
      }
    },
    // One line under the plan that expands in place; a failed run read stays visible beside it. Rooted in
    // this plan's verified coordinator session; a plan from another setup borrows nothing.
    roster: () => census && vc.read ? subagentLine({
      surface: 'page', plan, census, facts: planFacts(plan, vc.detail(plan), env.boundSource),
      runs, verified: true, currentSession: null, liveSeq: vc.live.seq, env,
      workflow: workflows ? { nameOf: id => { const run = workflows.runOf(id); return run && runName(run, env.locale); }, show: () => unfold('workflow-line') } : undefined,
    }) : null,
    workflows: roster => workflows && workflowLine(workflows, env, {
      subagents: new Set([...roster?.querySelectorAll<HTMLElement>('[data-session]') ?? []].map(card => card.dataset.session!)), showSubagents: () => unfold('subagent-line'),
      announce: text => vc.announce(text, vc.currentContext), offerSession: true,
    }),
  });
}

function filterBar(filters: Filters, options: { projects: Option[]; worktrees: Option[]; sessions: Option[] }, setFilter: (patch: Partial<Filters>) => void, locale: string) {
  const t = copy(locale);
  const bar = testid(el('div', 'ap-filters'), 'filters');
  bar.setAttribute('role', 'group');
  bar.setAttribute('aria-label', t.filter);
  select(bar, 'filter-project', t.project, filters.project, options.projects, (v) => setFilter({ project: v, worktree: ALL, session: ALL }));
  select(bar, 'filter-worktree', t.worktree, filters.worktree, options.worktrees, (v) => setFilter({ worktree: v, session: ALL }));
  select(bar, 'filter-session', t.session, filters.session, options.sessions, (v) => setFilter({ session: v }), true);
  return bar;
}

function currentTask(root: HTMLElement, vc: ViewContext<Ui>) {
  let intent = pendingTask;
  if (!intent) return;
  // A delayed reveal belongs to its originating reading, not a replacement panel.
  const panel = shell.activePanel;
  if (panel || intent.stage === 'detail' && vc.ui.tab !== 'history') { pendingTask = null; return; }
  if (intent.stage === 'search') {
    // Search reveal: the same run and selection, complete current detail, same archive mode.
    const v = searching(vc);
    const request = search.selectedPlan();
    if (!v || v.run !== intent.run || vc.ui.selected !== intent.key || vc.ui.tab !== 'progress' || request?.key !== intent.key) { pendingTask = null; return; }
    const d = vc.detail(request);
    if (!d || d.state === 'loading') return;
    if (d.state === 'error') { pendingTask = null; search.note(v.run, said(messages.en.taskFailed, messages.ru.taskFailed, messages['zh-CN'].taskFailed)); return; }
    const p = selectedPlan(vc);
    if (!p || d.value.revision !== p.revision) return; // wait for this revision's metadata
    if (p.sourceId !== request.sourceId || p.id !== request.id || (p.cleanup?.state === 'archived') !== vc.ui.archived) {
      pendingTask = null; search.note(v.run, said(messages.en.taskMoved(intent.title, vc.ui.archived), messages.ru.taskMoved(intent.title, vc.ui.archived), messages['zh-CN'].taskMoved(intent.title, vc.ui.archived))); return;
    }
    if (!d.value.items.some((i) => i.kind === 'task' && i.id === intent!.item)) {
      pendingTask = null; search.note(v.run, said(messages.en.taskGone(intent.title), messages.ru.taskGone(intent.title), messages['zh-CN'].taskGone(intent.title))); return;
    }
    intent = pendingTask = { ...intent, stage: 'reveal' };
  }
  const plan = selectedPlan(vc);
  // Between Current and Archived plans the list is read first; the choice made in Today waits for it.
  if (!plan && intent.origin === 'today' && vc.ui.selected === intent.key) return;
  if (!plan || plan.key !== intent.key) { pendingTask = null; return; }
  if (intent.stage === 'detail') {
    const d = vc.detail(plan);
    if (!d || d.state === 'loading') return;
    if (d.state === 'error') { pendingTask = null; shownDigest?.announce(said(messages.en.taskHistoryFailed, messages.ru.taskHistoryFailed, messages['zh-CN'].taskHistoryFailed)); return; }
    if (d.value.revision !== plan.revision) return; // wait for the list to announce this revision
    if (!d.value.items.some((i) => i.kind === 'task' && i.id === intent.item)) {
      pendingTask = null;
      shownDigest?.announce(said(messages.en.historyGone(intent.title), messages.ru.historyGone(intent.title), messages['zh-CN'].historyGone(intent.title)));
      return;
    }
    pendingTask = { ...intent, stage: 'reveal' };
    shell.showView(vc);
    chooseTab(vc, 'progress');
    return;
  }
  if (vc.ui.tab === 'map' && intent.origin === 'today') { if (boardMap.revealTask(intent.item, true)) pendingTask = null; return; }
  if (vc.ui.tab !== 'progress') { pendingTask = null; return; }
  const article = [...root.querySelectorAll<HTMLElement>('article.ap-plan[data-reading]')].find((a) => a.dataset.testid === `plan-${plan.id}` && a.dataset.source === plan.sourceId);
  if (!article?.querySelector('.ap-tasks[data-complete]')) return;
  pendingTask = null;
  revealCurrentTask(article, plan, intent.item, intent.origin === 'today' ? '' : intent.origin === 'search' ? copy(vc.env.locale).searchTask(intent.title) : copy(vc.env.locale).historyTask(intent.title));
}

/** Setup not done: say so and offer one Set up action that opens Setup, a status read only (no setup mutation).
 * Not painted while Setup is open: Setup then says it. */
function setupNeeded(vc: ViewContext<Ui>, t: ReturnType<typeof copy>) {
  const open = shell.panelOpener(vc, 'setup', () => vc.requestSetup());
  return emptyBlock('setup-needed', t.setup, t.setupHelp, false, { label: t.setUp, onClick: open });
}

/** Footer zone: collapsed Setup and Details, after the progress story. */
function footer(root: HTMLElement, vc: ViewContext<Ui>, plan: PlanView | null) {
  if (!plan) surface(root, vc, null);
}

function reportingClaim(vc: ViewContext<Ui>, plan: PlanView | null) {
  return reporting.claim({ key: JSON.stringify([ownerOf(vc), vc.read?.captureEnabled, !!vc.failure, plan?.key, plan?.revision]), read: vc.read, plan, stale: !!vc.failure, counts: vc.countFacts });
}
/**
 * The narrow board's plan chooser. It sits in the list's header row beside the Plans menu and shows the
 * selected plan's title. Its accessible name states the title and the list header's own active count
 * (nothing in Archived, which has none), never a position: the options also list closed plans, so a
 * position could exceed that count.
 */
function boardChooser(vc: ViewContext<Ui>, plan: PlanView, listed: PlanView[]) {
  // A plan opened from a change that the list does not hold is a choice of its own, first, so the narrow board (which hides the rows) can still leave it.
  const plans = listed.includes(plan) ? listed : [plan, ...listed];
  if (isSearching(vc) || plans.length < 2) return null;
  const t = copy(vc.env.locale);
  const picker = planPicker({ title: plan.title, index: plans.indexOf(plan) + 1, count: plans.length, incomplete: vc.read?.truncated, value: plan.key, locale: vc.env.locale, options: plans.map(p => {
    const days = quietDays(p, vc.env.now);
    return { id: p.key, label: p.title, ...(days === null ? {} : { hint: quietLabel(days, vc.env.locale) }) };
  }), onChange: selected => vc.setUi({ selected, reveal: nextReveal() }) });
  picker.classList.add('ap-board-picker');
  const zh = resolveLanguage('auto', vc.env.locale) === 'zh-CN';
  const name = [plan.title, vc.ui.archived ? '' : activeCount(listed, vc.env)].filter(Boolean).join(zh ? '，' : ', ');
  picker.querySelector('.oc-sdk-trigger')?.setAttribute('aria-label', `${name}${zh ? '。' : '. '}${t.chooseOther}`);
  return picker;
}

/** The one project whose OpenChamber plans the board follows: the one its view shows, else the selected plan's, else on an empty board the host's. */
function knowledgeProject(vc: ViewContext<Ui>): string | null {
  if (showingProjectPlans(vc)) return projectPlansProject();
  const plan = selectedPlan(vc);
  if (plan) return planOrigin(vc, plan);
  return vc.read && !vc.ui.search && emptyBoard(vc) ? projectFor(vc.directory ?? '', vc.live)?.id ?? null : null;
}
function openKnowledge(vc: ViewContext<Ui>, project: string | null) {
  const own = knowledgeProject(vc);
  leaveInsights(vc);
  closeReadings(vc);
  // While plans are being selected, a narrow board shows its rows in place of this view.
  if (selection.mode) { selection.clear(); selection.mode = false; }
  openProjectPlans(vc, [project, own, projectFor(vc.directory ?? '', vc.live)?.id]);
  vc.handoff({ to: 'project-plans-heading' });
  vc.setUi({});
}

/** The project of the selected plan's main session, while that session is known to be this OpenCode's own. */
function planOrigin(vc: ViewContext<Ui>, plan: PlanView | null) {
  return plan && vc.read && trusted(plan, vc.env) ? vc.knowledge?.projectOf(plan.ownerSessionId, plan.directory, vc.live) ?? null : null;
}

function surface(root: HTMLElement, vc: ViewContext<Ui>, plan: PlanView | null) {
  const t = copy(vc.env.locale);
  return shell.paint(root, vc, plan, {
    board: true, scope: readingScope(vc), awaiting: awaitingPlans(vc, plan), picker: null, archived: vc.ui.archived,
    origin: plan ? sessionPlanLink(vc, plan.ownerSessionId, planOrigin(vc, plan)) : null,
    // While searching, the list is not re-read: only the selection's freshness row is current.
    ...(isSearching(vc) ? { turn: plan ? search.selectedTurn(plan.key) : null } : {}),
    closePanel: kind => { if (kind === 'setup') retireSetupSteps(); },
    renderPanel: kind => {
      if (kind === 'setup') return setupBlock(vc, { showPlans: () => { vc.handoff({ heading: recoveredHeading }); shell.showView(vc); } });
      if (kind === 'troubleshooting') {
        const p = reportingClaim(vc, plan); if (!p.open) p.toggle();
        const body = advancedDetails(vc, plan, [[t.loaded, String(vc.read?.plans.length ?? 0)], [t.watched, String(vc.sessionSubscriptions)], ...failureFacts(vc.failure, vc.env.locale)]);
        const gap = coverageGap(visiblePlans(vc), derivedBoard(vc).live, vc.env.boundSource);
        if (gap.missing) body.append(el('p', 'ap-note', t.missing(gap.missing)));
        if (gap.otherSource) body.append(el('p', 'ap-note', t.otherSource(gap.otherSource)));
        if (gap.capped) body.append(el('p', 'ap-note', t.capped(gap.capped)));
        if (vc.read?.truncated) body.append(el('p', 'ap-note', t.truncated));
        return reportingHealthBlock(p, vc.env.locale, body);
      }
      const detail = plan ? vc.detail(plan) : null;
      return plan ? peopleBlock(plan, detail?.state === 'ready' ? detail.value : null, vc.env) : el('div');
    },
  });
}

function select(parent: Element, id: string, label: string, value: string, options: Option[], onChange: (v: string) => void, searchable = false) {
  const holder = testid(el('div'), id);
  const epoch = boardEpoch;
  mountLiveSelect(holder, { label, value, options, onChange, searchable: searchable && options.length > 8 }, () => boardEpoch === epoch);
  parent.append(holder);
}
