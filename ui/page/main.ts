import { historyMapReading, restoreHistoryMapFocus } from '../shared/history-map-reading.ts';
import { closedPlanInsights } from '../shared/closed-plan-insights.ts';
import { readPlanInsights } from '../shared/source.ts';
import { taskHistoryReading } from '../shared/task-history-reading.ts';
import { revisionHistory } from '../shared/revision-history-reading.ts';
import { mountList, type Tone } from '@openchamber/sdk/ui';
import { mountLiveSelect, preserveLiveSelects } from '../shared/live-select.ts';
import { startView, type ViewContext } from '../shared/app.ts';
import { button, el, narrowSurface, recordedLabel, testid, quietAge, type Env } from '../shared/components.ts';
import { documentBlock, documentView } from '../shared/document-view.ts';
import { advancedDetails, emptyBlock, failureBlock, failureFacts, loadingBlock, partState, retryRead, staleBlock, quietCheck, quietEmpty, quietNotice } from '../shared/notices.ts';
import { planDetail } from '../shared/plan-detail.ts';
import { planPicker, listFilterFor } from '../shared/plan-header.ts';
import { peopleBlock } from '../shared/plan-links.ts';
import { ProgressShell } from '../shared/progress-shell.ts';
import { revealCurrentTask } from '../shared/task-rows.ts';
import type { DigestPanel } from '../shared/change-digest.ts';
import { CaptureController } from '../shared/capture-comparison.ts';
import { captureComparisonBlock } from '../shared/capture-comparison-view.ts';
import { digestBlock } from '../shared/change-digest-view.ts';
import { elapsedText, formatCount, plural } from '../shared/format.ts';
import { childRollupText } from '../shared/child-plan-progress.ts';
import { coverageFor, liveLabel, planProject } from '../shared/live.ts';
import { censusFor, planFacts } from '../shared/census.ts';
import { runClaim, subagentLine } from '../shared/census-view.ts';
import { lifecycleLabel, summarize, type PlanView, type SearchHitView } from '../shared/model.ts';
import { resolveLanguage, type InterfaceLanguage } from '../shared/i18n.ts';
import {
  ALL, BoardDerivation, coverageGap, NO_FILTERS, pageListScope, placeOf, projectsFor, searchFilterOptions, type Filters, type Option, type Place,
} from '../shared/scope.ts';
import { criteriaKey, freezeLive, inPlace, queryProblem, searchable, scopeAvailability, SearchController, type SearchCriteria, type SearchViewState } from '../shared/search.ts';
import { CleanupScan, PlanSelection, selectionCopy, tidyCopy } from '../shared/cleanup.ts';
import { cleanupKnownReader, cleanupSearchReader, readCleanupListPage, readPlanHead, type ServiceHost } from '../shared/source.ts';
import type { OpenPlanOutcome } from '../shared/openspec-shell.ts';
import {
  announceSearch, boardBar, chipsBlock, NO_DRAFT, resultsBlock, scopeLine, statusLine, unavailableNote, type ChipKind, type SearchDraft,
} from '../shared/search-view.ts';
import { captureOffNote, initialSetupUi, reloadNote, retireSetupSteps, setupBlock, type SetupUi } from '../shared/setup.ts';
import { cleanupBlock, cleanupNotice, selectionBar } from '../shared/cleanup-view.ts';
import { ReportingHealth } from '../shared/reporting-health.ts';
import { reportingHealthBlock } from '../shared/reporting-health-view.ts';
import { createMapFrame } from '../shared/dependency-map-frame.ts';
import { missingMapPreviewFocus, preserveMapFocus } from '../shared/dependency-map-speech.ts';
import { DefaultViewChoice, resolveDefaultView, viewReadingKey, type DetailView } from '../shared/default-view.ts';
import { icon, moreMenu, segmentedBar, statusMark, warningLine, type MarkStatus, type MoreMenuItem } from '../shared/primitives.ts';
import { CompactInbox, inboxCopy, inboxSection, revealInboxTask } from '../shared/inbox-view.ts';
import type { InboxRowView } from '../shared/model.ts';
import { InboxPartition, partitionInbox, planInboxComplete } from '../shared/inbox.ts';
import { admitsQuiet, quietDays, quietLabel } from '../shared/quiet-plans.ts';

type Tab = 'progress' | 'document' | 'history' | 'map';
const messages = {
  en: {
    heading: 'Agent progress', current: 'Current plans', archived: 'Archived plans', cleanupOff: 'Plan cleanup is unavailable with this service version.', noArchived: 'No archived plans', noPlans: 'No plans recorded here', archivedHelp: 'Finished plans you archive will appear here. Their history stays available.', plansHelp: 'New reports appear here. Finished work may be in Archived plans.', clear: 'Clear search and filters', detail: 'Plan detail', noMatch: 'No plans match these filters', chooseLocation: 'Choose another project, worktree or session.', truncated: 'Some older plans were not loaded.', truncatedSearch: 'Some older plans were not loaded here. Search checks every recorded plan.',
    missing: (n: number) => n === 1 ? 'Live status is unavailable for 1 plan: its session is not in the current workspace coverage, so it can’t be opened from here.' : `Live status is unavailable for ${n} plans: their sessions are not in the current workspace coverage, so they can’t be opened from here.`,
    otherSource: (n: number) => `${plural(n, 'plan comes', 'plans come')} from another OpenCode setup, so ${n === 1 ? 'it' : 'they'} can be read but not opened from here.`,
    capped: (n: number) => `Live status is limited to the first projects; ${plural(n, 'project is', 'projects are')} not watched.`,
    regrouped: 'The plan moved to Finished, so focus moved to this project’s Finished toggle.', emptyQuery: 'Enter words to search, or choose a plan or task status.', removed: 'Filter removed', ended: 'Search ended. The board shows plans with the remaining filters.', cleared: 'Search cleared', clearedAll: (archived: boolean) => `Search and filters cleared. Showing all ${archived ? 'archived' : 'current'} plans.`, search: 'Search', filter: 'Filter plans', updated: 'Results updated', resumed: 'Search resumed', pick: 'Open a result to read it here', chooseOther: 'Choose another plan', progress: 'Progress', document: 'Document', history: 'History', map: 'Map', project: 'Project', worktree: 'Worktree', session: 'Session', setup: 'Agent Progress is not set up yet', setupHelp: 'Connect it to OpenCode to start showing plans.', setUp: 'Set up', loaded: 'Plans loaded', watched: 'Live sessions watched', inProgress: 'In progress', active: 'Active', unverified: 'Unverified setup', other: 'Other setup', fromOther: 'from another OpenCode setup', plans: 'Plans', listEmpty: 'No plans match.',
    plansIn: (name: string) => `Plans in ${name}`, finishedIn: (name: string) => `Finished and cancelled plans in ${name}`, finished: (n: number, incomplete = false) => `Finished · ${n}${incomplete ? '+' : ''}`, finishedHelp: (n: number) => `${plural(n, 'finished or cancelled plan', 'finished or cancelled plans')} loaded here. Search finds them too.`,
    searchTask: (title: string) => `Search result: ${title}`, historyTask: (title: string) => `Current task from History: ${title}`, opening: (title: string) => `Opening the current task “${title}”…`, taskFailed: 'The current task list couldn’t be loaded, so the task can’t be shown. Nothing was changed.', taskHistoryFailed: 'The current task list couldn’t be loaded, so the task can’t be shown. Its recorded changes stay here.', taskMoved: (title: string, archived: boolean) => `“${title}” can’t be shown here: its plan moved ${archived ? 'out of Archived plans' : 'to Archived plans'}.`, taskGone: (title: string) => `“${title}” is no longer in the current plan, so it can’t be shown. The plan stays open to read.`, historyGone: (title: string) => `“${title}” is no longer in the current plan, so it can’t be shown there. Its recorded changes stay here.`,
  },
  ru: {
    heading: 'Прогресс агента', current: 'Текущие планы', archived: 'Архивные планы', cleanupOff: 'Очистка планов недоступна в этой версии сервиса.', noArchived: 'Архивных планов нет', noPlans: 'Здесь пока нет записанных планов', archivedHelp: 'Здесь появятся завершённые планы, которые вы архивируете. Их история останется доступной.', plansHelp: 'Здесь появляются новые отчёты. Завершённая работа может находиться в архивных планах.', clear: 'Очистить поиск и фильтры', detail: 'Подробности плана', noMatch: 'Нет планов по этим фильтрам', chooseLocation: 'Выберите другой проект, рабочую копию или сессию.', truncated: 'Некоторые старые планы не загружены.', truncatedSearch: 'Некоторые старые планы не загружены здесь. Поиск проверяет все записанные планы.',
    missing: (n: number) => `Планов без живого статуса: ${n}. Их сессии не входят в охват текущего рабочего пространства, поэтому открыть их отсюда нельзя.`, otherSource: (n: number) => `Планов из другой установки OpenCode: ${n}. Их можно читать, но нельзя открыть отсюда.`, capped: (n: number) => `Живой статус ограничен первыми проектами; не отслеживается проектов: ${n}.`,
    regrouped: 'План перемещён в завершённые, поэтому фокус перенесён на переключатель завершённых планов этого проекта.', emptyQuery: 'Введите слова для поиска или выберите статус плана или задачи.', removed: 'Фильтр удалён', ended: 'Поиск завершён. Показаны планы с оставшимися фильтрами.', cleared: 'Поиск очищен', clearedAll: (archived: boolean) => `Поиск и фильтры очищены. Показаны все ${archived ? 'архивные' : 'текущие'} планы.`, search: 'Поиск', filter: 'Фильтрация планов', updated: 'Результаты обновлены', resumed: 'Поиск возобновлён', pick: 'Откройте результат, чтобы прочитать его здесь', chooseOther: 'Выбрать другой план', progress: 'Прогресс', document: 'Документ', history: 'История', map: 'Карта', project: 'Проект', worktree: 'Рабочая копия', session: 'Сессия', setup: 'Agent Progress ещё не настроен', setupHelp: 'Подключите его к OpenCode, чтобы видеть планы.', setUp: 'Настроить', loaded: 'Загружено планов', watched: 'Отслеживаемые живые сессии', inProgress: 'В работе', active: 'Активен', unverified: 'Непроверенная установка', other: 'Другая установка', fromOther: 'из другой установки OpenCode', plans: 'Планы', listEmpty: 'Подходящих планов нет.',
    plansIn: (name: string) => `Планы проекта ${name}`, finishedIn: (name: string) => `Завершённые и отменённые планы проекта ${name}`, finished: (n: number, incomplete = false) => `Завершённые · ${n}${incomplete ? '+' : ''}`, finishedHelp: (n: number) => `Загружено завершённых или отменённых планов: ${n}. Поиск также находит их.`,
    searchTask: (title: string) => `Результат поиска: ${title}`, historyTask: (title: string) => `Текущая задача из истории: ${title}`, opening: (title: string) => `Открываем текущую задачу «${title}»…`, taskFailed: 'Не удалось загрузить текущие задачи, поэтому показать задачу нельзя. Ничего не изменено.', taskHistoryFailed: 'Не удалось загрузить текущие задачи, поэтому показать задачу нельзя. Её записанные изменения остаются здесь.', taskMoved: (title: string, archived: boolean) => `Нельзя показать «${title}»: её план ${archived ? 'восстановлен из архива' : 'перемещён в архив'}.`, taskGone: (title: string) => `Задачи «${title}» больше нет в текущем плане, поэтому показать её нельзя. План остаётся открытым для чтения.`, historyGone: (title: string) => `Задачи «${title}» больше нет в текущем плане, поэтому показать её там нельзя. Её записанные изменения остаются здесь.`,
  },
  'zh-CN': {
    heading: '智能体进度', current: '当前计划', archived: '已归档计划', cleanupOff: '此服务版本不支持计划清理。', noArchived: '没有已归档计划', noPlans: '此处尚未记录计划', archivedHelp: '已结束并归档的计划会显示在这里，历史记录仍可查看。', plansHelp: '新的报告会显示在这里，已结束的工作可能位于已归档计划中。', clear: '清除搜索和筛选', detail: '计划详情', noMatch: '没有符合筛选条件的计划', chooseLocation: '请选择其他项目、工作树或会话。', truncated: '部分较早的计划尚未加载。', truncatedSearch: '此处尚未加载部分较早的计划，搜索会检查所有已记录的计划。',
    missing: (n: number) => n === 1 ? '有 1 个计划的实时状态不可用：其会话不在当前工作区覆盖范围内，因此无法从此处打开。' : `有 ${n} 个计划的实时状态不可用：其会话不在当前工作区覆盖范围内，因此无法从此处打开。`,
    otherSource: (n: number) => `${n} 个计划来自其他 OpenCode 配置，可以阅读，但无法从此处打开。`,
    capped: (n: number) => `实时状态仅覆盖最前面的部分项目；有 ${n} 个项目未被观察。`,
    regrouped: '计划已移到已结束分组，焦点已移到该项目的已结束折叠按钮。', emptyQuery: '请输入搜索词，或选择计划状态、任务状态。', removed: '已移除筛选条件', ended: '搜索已结束，看板显示符合剩余筛选条件的计划。', cleared: '已清除搜索', clearedAll: (archived: boolean) => `已清除搜索和筛选，正在显示所有${archived ? '已归档' : '当前'}计划。`, search: '搜索', filter: '筛选计划', updated: '已更新结果', resumed: '已恢复搜索', pick: '打开一条结果，在此查看', chooseOther: '选择其他计划', progress: '进度', document: '文档', history: '历史', map: '依赖图', project: '项目', worktree: '工作树', session: '会话', setup: '尚未设置 Agent Progress', setupHelp: '连接 OpenCode 即可显示计划。', setUp: '开始设置', loaded: '已加载计划', watched: '正在观察的实时会话', inProgress: '进行中', active: '活跃', unverified: '配置未经验证', other: '其他配置', fromOther: '来自其他 OpenCode 配置', plans: '计划', listEmpty: '没有匹配的计划。',
    plansIn: (name: string) => `${name} 中的计划`, finishedIn: (name: string) => `${name} 中已结束和已取消的计划`, finished: (n: number, incomplete = false) => `已结束 · ${n}${incomplete ? '+' : ''}`, finishedHelp: (n: number) => `此处已加载 ${n} 个已结束或已取消的计划，也可通过搜索找到。`,
    searchTask: (title: string) => `搜索结果：${title}`, historyTask: (title: string) => `来自历史记录的当前任务：${title}`, opening: (title: string) => `正在打开当前任务“${title}”…`, taskFailed: '无法加载当前任务列表，因此无法显示任务，未进行任何更改。', taskHistoryFailed: '无法加载当前任务列表，因此无法显示任务；已记录的变更仍保留在此处。', taskMoved: (title: string, archived: boolean) => `无法在此显示“${title}”：其计划已${archived ? '移出已归档计划' : '移入已归档计划'}。`, taskGone: (title: string) => `“${title}”已不在当前计划中，无法显示；计划保持打开，仍可阅读。`, historyGone: (title: string) => `“${title}”已不在当前计划中，无法在那里显示；已记录的变更仍保留在此处。`,
  },
} satisfies Record<InterfaceLanguage, Record<string, string | ((...args: never[]) => string)>>;
const copy = (locale: string) => messages[resolveLanguage('auto', locale)];
/** A spoken one-off message in every interface language. */
const said = (en: string, ru: string, zh: string) => ({ kind: 'message' as const, en, ru, 'zh-CN': zh });
/** Noun a part's loading line is built from. */
const PLAN_NOUN = { en: 'plan', ru: 'план', 'zh-CN': '计划' } as const;
type Problem = { kind: 'query'; q: string } | { kind: 'empty' };
/** A submitted search: `owner` is the account + store/binding it was submitted under. */
type Submitted = { key: string; owner: string; criteria: SearchCriteria };
/**
 * `reveal`: token of an explicit list selection whose detail is scrolled into view once (narrow layout).
 * `search`: the submitted board search (null: ordinary browsing); `draft`: its unsubmitted selects.
 */
type Ui = { insightsPage?: number | null; filters: Filters; selected: string | null; tab: Tab; reveal: number; setup: SetupUi; archived: boolean; search: Submitted | null; draft: SearchDraft; problem: Problem | null };

const boardDerivation = new BoardDerivation();
const selection = new PlanSelection();
let selectionEpoch = 0;
/** The filters the board displayed when a Tidy/selection was last opened (never while one runs or shows its result). */
let tidyFilters: Filters | null = null;
let tidyQuietScope: boolean | string[] = [];
function selectionChanged() { selectionEpoch++; frame?.updateUi(() => ({})); }
let selectionPlans: PlanView[] | null = null;
let selectionHits: SearchViewState['page']['hits'] | null = null;
let selectionHitCount = -1;
let selectionSearchPlans: SearchViewState['page']['hits'][number]['plan'][] = [];
function quietKeys(vc: ViewContext<Ui>) {
  return (vc.quiet.hide ? vc.read?.plans.filter(p => !admitsQuiet(p, true, vc.env.now)).map(p => p.key) : undefined) ?? [];
}
const derivedBoard = (vc: ViewContext<Ui>) => boardDerivation.get({
  plans: vc.read?.plans ?? [], live: vc.env.live, filters: vc.ui.filters,
  bound: vc.env.boundSource, locale: resolveLanguage('auto', vc.env.locale), archived: vc.ui.archived,
  reading: JSON.stringify([vc.identity, vc.ctx.connection?.account, vc.ui.search?.key, [...vc.env.unverifiedSources]]),
  excluded: new Set(quietKeys(vc)),
});
const visiblePlans = (vc: ViewContext<Ui>) => vc.read ? derivedBoard(vc).plans : [];
let rowInbox: ReturnType<typeof partitionInbox> = new Map();
let rowPlaces = new Map<string, Place>();
let rowPlans = new Map<string, PlanView>();
const inboxPartition = new InboxPartition();
/** What the rows of this paint, and rows retained from an earlier one, are drawn from. */
function readRows(vc: ViewContext<Ui>) {
  const read = vc.read;
  rowPlaces = read ? derivedBoard(vc).places : new Map();
  rowPlans = new Map(read?.plans.map(p => [p.key, p]) ?? []);
  rowInbox = vc.inbox ? inboxPartition.get(vc.inbox.model, vc.inbox.device, vc.inbox.storeId, ownerOf(vc)) : new Map();
}
function rowAttention(p: PlanView) {
  const inbox = frame?.inbox, part = rowInbox.get(p.key);
  const detail = frame?.detail(p);
  return { count: part?.counts.needsYou ?? 0, complete: !!inbox && !frame?.failure && planInboxComplete(inbox.model, p, part, detail?.state === 'ready' ? detail.value : null, inbox.device, inbox.storeId) };
}
let reveals = 0;
/** The token of one more explicit selection (`Ui.reveal`). */
const nextReveal = () => ++reveals;
let revealed = 0;
let pendingDetailReveal: { token: number; owner: string; top: number; focus: Element | null } | null = null;
/**
 * "View current task" from the History digest or a search task hit. `detail`: wait (still on
 * History) for complete current detail of the same plan at the listed revision; a task no longer in
 * it is announced there, keeping the recorded context. `search`: wait on Progress for complete
 * current detail of the hit's plan (same run, identity and archive mode). `reveal`: on Progress,
 * reveal its canonical row once complete detail is painted.
 */
let pendingTask: { key: string; item: string; title: string; stage: 'detail' | 'reveal' | 'search'; run?: number; origin: 'search' | 'history' } | null = null;
let shownDigest: DigestPanel | null = null;

// Board search: one controller per frame. Typing never requests; only explicit actions do.
let frame: ViewContext<Ui> | null = null;
function showFrame(vc: ViewContext<Ui>) { frame = vc; }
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

const ownerOf = (vc: ViewContext<Ui>) => JSON.stringify([vc.ctx.connection?.account ?? '', vc.identity]);
const captures = new CaptureController({ service: current => frame!.service(current), visible: () => document.visibilityState !== 'hidden', changed: () => frame?.invalidate() });
const reporting = new ReportingHealth({service:current=>frame!.service(current),visible:()=>document.visibilityState!=='hidden',changed:()=>frame?.invalidate(),copy:async text=>{if(!navigator.clipboard?.writeText)throw new Error('Clipboard unavailable');await navigator.clipboard.writeText(text);}});
const shell = new ProgressShell();
function draftText(vc: ViewContext<Ui>) {
  if (text.owner !== ownerOf(vc)) text = { owner: ownerOf(vc), q: '' };
  return text.q;
}
const setText = (vc: ViewContext<Ui>, q: string) => { text = { owner: ownerOf(vc), q }; };
const say = (message: string) => announceSearch(--notices, message);
/**
 * Owning heading of the board's list region (docs/ui.md Board search): Search results while
 * searching, Plans while browsing. Actions whose control leaves the paint hand focus to it once.
 */
const regionHeading = (root: HTMLElement) => root.querySelector<HTMLElement>('[data-testid="search-results-heading"], [data-testid="plan-list-heading"]');
const toRegion = (vc: ViewContext<Ui>, key: 'removed' | 'cleared' | 'updated' | 'resumed') => vc.handoff({ heading: regionHeading, notice: (_heading, locale = vc.env.locale) => copy(locale)[key] });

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
function showingInsights(vc: ViewContext<Ui>) {
  return !!vc.read && vc.health?.planInsights === 1 && vc.ui.insightsPage != null && !vc.ui.search;
}
function selectedPlan(vc: ViewContext<Ui>) {
  if (showingInsights(vc)) return null;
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

/**
 * Frame-local board disclosures (docs/ui.md Fullscreen page): never stored, never per plan.
 * `finished`: open Finished folds by exact project key, for one board reading (account + store/
 * binding, Current/Archived, board filters, submitted search). `filtersOpen`: the Filters panel,
 * for one account + store/binding and mode, so choosing a location inside it keeps it open.
 * `reveal`: the last explicit selection already given a chance to open its fold.
 */
const board = { key: '', finished: new Map<string, boolean>(), filtersKey: '', filtersOpen: false, reveal: 0 };
type PlanOptions = Parameters<typeof mountList>[1]['items'];
const rowCache = new Map<string, { signature: string; holder: HTMLElement; env: Env; options?: PlanOptions; reorder?: string[] }>();
let rowReading = '';
let boardEpoch = 0;
/** Retires every callback painted so far: the board they were painted for is no longer the shown one. */
function retireBoardPaint() { boardEpoch++; }
/** Where focus goes once after the next paint (the control that acted was replaced). */
let boardFocus: { to: 'trigger' | 'panel' } | { to: 'fold'; project: string; notice?: 'regrouped' } | null = null;
function focusNext(to: typeof boardFocus) { boardFocus = to; }
function boardFor(vc: ViewContext<Ui>) {
  const owner = ownerOf(vc);
  const key = JSON.stringify([owner, vc.ui.archived, vc.ui.filters, vc.ui.search?.key ?? null]);
  if (key !== board.key) { board.key = key; board.finished = new Map(); }
  const filtersKey = JSON.stringify([owner, vc.ui.archived]);
  if (filtersKey !== board.filtersKey) { board.filtersKey = filtersKey; board.filtersOpen = false; }
  return board;
}
function resetBoard() { boardEpoch++; board.key = ''; board.finished = new Map(); board.filtersKey = ''; board.filtersOpen = false; board.reveal = 0; boardFocus = null; }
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

type Insight = Awaited<ReturnType<typeof readPlanInsights>>;
let insightPage: { key: string; invalidate: () => void; rows?: (Insight | null)[] } | null = null;
let insightBatchPending = false;
function retireInsights() { insightPage = null; }
const insightLabels = {
  en: { title: 'Insights', plan: 'Plan', span: 'Reported span', blocked: 'Blocked task time', covered: 'Covered revisions only', coverage: 'Revision coverage', unknown: 'Unknown', previous: 'Previous', next: 'Next', empty: 'No closed plans in this view.', partial: 'Only the loaded plans are shown.', zero: '0 min', failed: 'Couldn’t load measurements.', retry: 'Retry measurements' },
  ru: { title: 'Аналитика', plan: 'План', span: 'Длительность по отчётам', blocked: 'Время блокировки задач', covered: 'Только охваченные версии', coverage: 'Охваченные версии', unknown: 'Неизвестно', previous: 'Назад', next: 'Далее', empty: 'В этом списке нет закрытых планов.', partial: 'Показаны только загруженные планы.', zero: '0 мин', failed: 'Не удалось загрузить показатели.', retry: 'Повторить загрузку' },
  'zh-CN': { title: '分析', plan: '计划', span: '报告时长', blocked: '任务受阻时间', covered: '仅限已覆盖的修订', coverage: '修订覆盖范围', unknown: '未知', previous: '上一页', next: '下一页', empty: '此视图中没有已关闭的计划。', partial: '仅显示已加载的计划。', zero: '0 分钟', failed: '无法加载指标。', retry: '重新加载指标' },
};
// Fullscreen board: every plan in the connected store, filtered by project/worktree/session.
startView<Ui>({
  surface: 'page',
  maxSessionSubscriptions: 16,
  initialUi: () => ({ filters: NO_FILTERS, selected: null, tab: 'progress', reveal: 0, setup: initialSetupUi(), archived: false, search: null, draft: NO_DRAFT, problem: null }),
  // Source-wide Needs you rows with waiting times, on the ordinary list read.
  needsYou: 'rows',
  prepareUi: (vc) => {
    if (showingInsights(vc)) return null;
    const plan = selectedPlan(vc) ?? (isSearching(vc) ? search.selectedPlan() : null);
    const settling = plan ? viewChoice.identify(viewReadingKey(vc, readingScope(vc), plan)).pending : false;
    let decision = resolveDefaultView(viewChoice, vc, readingScope(vc), plan);
    if (plan && settling && !decision.pending && !decision.explicit && decision.view === 'map' && narrowSurface()) decision = viewChoice.choose(viewReadingKey(vc, readingScope(vc), plan), 'list');
    const tab = decision.view === 'list' ? 'progress' : decision.view;
    return vc.ui.tab === tab ? null : { tab };
  },
  scope: (_ctx, ui) => ({ ...pageListScope(ui.filters), archived: ui.archived ? 'only' : 'exclude' }),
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
    // Using the list's own controls (mode, filters, search) is leaving the stage board for the plans.
    if (frame?.openspec?.checked && JSON.stringify([previous.archived, previous.filters, previous.search?.key ?? null, previous.insightsPage ?? null]) !== JSON.stringify([next.archived, next.filters, next.search?.key ?? null, next.insightsPage ?? null])) frame.openspec.close();
    if (previous.archived !== next.archived) resetBoard();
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
  // An unsettled map re-pins its graph on the existing refresh cadence (no extra poller); no hook without a shown map.
  get refreshed() { return boardMap.refreshed; },
  retire: (reason) => { quietFocus = false; plansMenu?.close(); if (reason === 'dispose') { plansMenu?.dispose(); plansMenu = null; } retireInsights(); if (reason !== 'hidden') { viewChoice.reset(); shell.reset(reason === 'reset'); resetBoard(); if (reason === 'dispose') linked = null; } captures.retire(); reporting.retire(); boardMap.retire(reason); if (reason === 'reset') search.retire(); else if (reason === 'hidden') search.hidden(); else search.dispose(); },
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
    // A plan opened from the OpenSpec reading is the board's selection when the list holds it.
    vc.openspec?.attach({ openPlan: ref => openPlanFromOpenSpec(vc, ref), back: () => vc.handoff({ to: 'plans-trigger' }) });
    // While the stage board or a change is shown no plan is painted, so the shell's reading is the board's own (no plan): reconciling with the
    // plan here and with none in the footer would flip its key twice a paint and dispose the Settings menu just mounted.
    const openspecShown = !!(vc.openspec?.available && vc.openspec.checked);
    shell.reconcile(vc, openspecShown ? null : mapPlan, { board: true, scope: readingScope(vc) });
    boardMap.sync(vc, mapPlan, readingScope(vc), ui.tab === 'map' && !!mapPlan && !shell.activePanel && !vc.openspec?.checked);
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
      else if (vc.health && !vc.health.ready) root.append(setupNeeded(vc, t));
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
    // The OpenSpec stage board replaces the browse list, a shown search included; nothing of either is touched.
    const openspec = vc.openspec?.available && vc.openspec.checked ? vc.openspec.render(resolveLanguage('auto', env.locale)) : null;
    if (openspec) { openSpecBoard(root, vc, openspec); footer(root, vc, null); return; }
    if (v) { root.append(searchStrip(v)); searchBoard(root, vc, v); footer(root, vc, selectedPlan(vc)); return; }
    if (insights) { root.append(insightsPage(vc, heading => libraryHead(vc, heading), p => openHistory(vc, p))); footer(root, vc, null); return; }
    if (empty) {
      const head = libraryHead(vc); if (head) root.append(head);
      root.append(cleanupNotice(vc));
      root.append(emptyBlock('empty-state', ui.archived ? t.noArchived : t.noPlans, ui.archived ? t.archivedHelp : t.plansHelp));
      footer(root, vc, null);
      return;
    }
    if (filters.project !== ALL || filters.worktree !== ALL || filters.session !== ALL) {
      const row = testid(el('div', 'ap-search-chips'), 'search-chips');
      button(row, 'search-clear', t.clear, clearAll, 'ghost');
      root.append(row);
    }

    const visible = derivedBoard(vc).plans;
    const plan = boardPlan(vc);
    const b = boardFor(vc);
    // An explicit selection of a plan inside a closed Finished fold opens that fold once (never on polls).
    if (ui.reveal && ui.reveal !== b.reveal) {
      b.reveal = ui.reveal;
      if (plan && !ui.archived && (plan.lifecycle === 'completed' || plan.lifecycle === 'cancelled')) b.finished.set(placeOf(plan, env.live, env.boundSource).projectKey, true);
    }
    const board = el('div', `ap-board${selection.mode ? ' ap-selecting' : ''}`);
    board.dataset.retainKey = 'board';
    const chooser = plan ? boardChooser(vc, plan, visible) : null;
    if (chooser) board.classList.add('ap-has-chooser');
    const list = planList(visible, plan, env, (key) => vc.setUi({ selected: key, reveal: nextReveal() }), ui.archived, b, heading => libraryHead(vc, ...(chooser ? [chooser] : []), heading));
    board.append(list);
    const detail = testid(el('section', 'ap-detail'), 'plan-detail');
    detail.setAttribute('aria-label', t.detail);
    if (plan) detailPane(detail, vc, plan, filters.session);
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
  const taskHit = pendingTask?.origin === 'search' && pendingTask.key === selected;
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

/** A poll may move a pointer-focused active row into a closed Finished fold.
 * Preserve the user's fold choice; hand focus to its toggle once instead of
 * asking the generic restorer to focus the hidden replacement row.
 */
function focusRegroupedPlan(previous: HTMLElement, next: HTMLElement) {
  const active = previous.ownerDocument.activeElement as HTMLElement | null;
  if (!document.hasFocus() || !active?.matches('[data-testid^="plan-row-"][data-source][data-lifecycle="active"]') || !previous.contains(active) || active.closest('[hidden]')) return;
  const before = active.closest<HTMLElement>('[data-testid="plan-list"]');
  const list = next.querySelector<HTMLElement>('[data-testid="plan-list"]');
  if (!before || !list || before.dataset.boardReading !== list.dataset.boardReading) return;
  const row = [...list.querySelectorAll<HTMLElement>('[data-testid^="plan-row-"][data-source]')].find(n => n.dataset.testid === active.dataset.testid && n.dataset.source === active.dataset.source);
  const fold = row?.closest<HTMLElement>('[data-testid="board-finished"][hidden]');
  if (!fold?.dataset.project || (row?.dataset.lifecycle !== 'completed' && row?.dataset.lifecycle !== 'cancelled')) return;
  focusNext({ to: 'fold', project: fold.dataset.project, notice: 'regrouped' });
}

const trusted = (p: PlanView, env: Env) => env.boundSource !== null && p.sourceId === env.boundSource;

/** Opening an inbox row is read-only: it leaves board selection, filters and search as they are. */
function openInbox(vc: ViewContext<Ui>, row: InboxRowView) {
  revealInboxTask(vc.reading, selectedPlan(vc), row, id => boardMap.revealTask(id));
}
const compactInbox = new CompactInbox();
function compactInboxSection(vc: ViewContext<Ui>, triggerMount: HTMLElement) {
  const plan = selectedPlan(vc);
  return inboxSection(vc.inbox!, vc.env, {
    open: row => openInbox(vc, row), stale: vc.failure && vc.lastGoodAt ? vc.lastGoodAt : null,
    state: compactInbox, surface: 'page', keys: new Set(plan ? [plan.key] : []), scopeComplete: true,
    identity: ownerOf(vc), plans: vc.read?.plans ?? [], shownPlan: plan?.key, changed: () => vc.setUi({}), retry: vc.retry, triggerMount,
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
 * The board bar: Current / Archived, the search field and Filters (docs/ui.md Board search). A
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
 * The count the list header states: plans that are active now, with a plus while older plans are
 * not loaded. The narrow chooser's accessible name uses this same text, never a position.
 */
function activeCount(plans: PlanView[], env: Env) {
  const language = resolveLanguage('auto', env.locale);
  const n = plans.filter(p => p.lifecycle === 'active').length;
  const number = `${formatCount(n, language)}${frame?.read?.truncated ? '+' : ''}`;
  return { en: `${number} active`, ru: `Активных: ${number}`, 'zh-CN': `${number} 个活跃计划` }[language];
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
  // Last, a checked entry like Insights; with the entry advertised the menu exists even when nothing else is in it.
  const openspec = vc.openspec?.available ? vc.openspec : null;
  if (openspec) {
    const text = openspec.entryText(vc.env.locale);
    add('openspec', text.entry, () => { if (openspec.checked) openspec.close(); else openspec.show(openspec.defaultDirectory(vc.directory)); }, { testId: 'board-openspec', checked: openspec.checked, description: text.hint });
  }
  if (!items.length) { plansMenu?.dispose(); plansMenu = null; return false; }
  const options = { label: tidy.plansMenu, identity: 'plans', items, onSelect: (id: string) => runs.get(id)?.() };
  plansMenu ??= moreMenu(options);
  plansMenu.setOptions(options);
  plansMenu.mount(parent);
  return true;
}

/**
 * The stage board in the board's place. Wide: it takes the list column and a change (or a neutral empty state) takes the detail
 * column. Narrow: it takes the detail column, and the list column is not painted. The search, filters and selection are not
 * touched, so Back to plans finds them as they were left.
 */
function openSpecBoard(root: HTMLElement, vc: ViewContext<Ui>, parts: { column: HTMLElement | null; detail: HTMLElement }) {
  const board = el('div', 'ap-board ap-openspec-board');
  board.dataset.retainKey = 'board';
  if (parts.column) {
    const column = el('section', 'ap-plan-list ap-openspec-column');
    column.setAttribute('aria-label', vc.openspec!.entryText(vc.env.locale).entry);
    column.append(parts.column);
    board.append(column);
  }
  const detail = testid(el('section', 'ap-detail'), 'openspec-detail');
  detail.setAttribute('aria-label', copy(vc.env.locale).detail);
  detail.append(parts.detail);
  board.append(detail);
  root.append(board);
}

/** The library's header row: its heading (and chooser), Select mode's bar and the Plans menu. */
function libraryHead(vc: ViewContext<Ui>, ...lead: HTMLElement[]) {
  const row = el('div', 'ap-row ap-plan-list-head');
  row.append(...lead);
  const bar = selectionControl(vc); if (bar) row.append(bar);
  plansMenuMount(vc, row);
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
    retry: () => { toRegion(vc, 'resumed'); if (v.blocked) runSearch(vc, c); else search.more(); },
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
 * A plan chosen from an OpenSpec change is shown whatever the board lists. During a search it is the search's own selection when
 * it is among the results. A plan the board's list holds is selected; any other is read first (the evidence links plans of both archive
 * states and of any place in the verified source), and the board moves to the mode it needs, with its filters cleared and the search
 * left, before selecting it. The answer says whether it was opened: a plan that is gone, or cannot be read, moves nothing.
 */
function openPlanFromOpenSpec(vc: ViewContext<Ui>, ref: { source: string; plan: string }): OpenPlanOutcome | Promise<OpenPlanOutcome> {
  const key = `${ref.source}/${ref.plan}`;
  const turn = ++linkTurn;
  const v = searching(vc);
  const hit = v?.page.hits.find(h => h.plan.key === key);
  if (v && hit) { linked = null; openHit(vc, v, hit, null); return 'opened'; }
  if (vc.read && derivedBoard(vc).plans.some(p => p.key === key)) {
    linked = null;
    if (v) { endSearch(); vc.setUi({ search: null, draft: NO_DRAFT, problem: null, selected: key, reveal: nextReveal(), insightsPage: null }); return 'opened'; }
    vc.setUi({ selected: key, reveal: nextReveal(), insightsPage: null });
    return 'opened';
  }
  return resolveLinkedPlan(vc, ref, key, turn);
}

function resolveLinkedPlan(vc: ViewContext<Ui>, ref: { source: string; plan: string }, key: string, turn: number): OpenPlanOutcome | Promise<OpenPlanOutcome> {
  const read = vc.read;
  if (!read || !vc.openspec?.checked) return 'unread';
  // The reading the reader pressed Open plan in. Closing it retires this move for good, even if OpenSpec is opened again.
  const epoch = vc.openspec.epoch;
  const owner = ownerOf(vc);
  const own = () => turn === linkTurn && !!frame && ownerOf(frame) === owner && frame.read?.storeId === read.storeId;
  return readPlanHead(vc.service(own), { sourceId: ref.source, id: ref.plan }).then((head): OpenPlanOutcome => {
    const now = frame;
    // The reader may have left OpenSpec (Back to plans) while the plan was read: nothing moves then.
    if (!own() || !now?.openspec?.checked || now.openspec.epoch !== epoch) return 'unread';
    if (!head.ok) return head.status === 404 ? 'gone' : 'unread';
    const e = head.envelope;
    // The same store, binding and verified source the list was read from, as a plan's detail is.
    if (e.storeId !== read.storeId || e.binding.sourceId !== read.binding.sourceId || e.binding.verified !== read.binding.verified
      || !e.sources.some(s => s.id === ref.source && s.verified)) return 'unread';
    const archived = head.plan.cleanup?.state === 'archived';
    if (archived !== now.ui.archived && now.health?.ready && !now.health.planCleanup) return 'unread';
    linked = { key, plan: head.plan, owner };
    if (searching(now)) endSearch();
    const select = { insightsPage: null, selected: key, reveal: nextReveal(), search: null, draft: NO_DRAFT, problem: null };
    // Leaving Current plans for Archived plans (or back) is the list's own mode change: its filters start again.
    now.setUi(archived === now.ui.archived ? select : { ...select, archived, filters: NO_FILTERS });
    return 'opened';
  }, (): OpenPlanOutcome => 'unread');
}

/** Opening a hit is read-only: select its plan; a task waits for complete current detail, then is revealed once. */
function openHit(vc: ViewContext<Ui>, v: SearchViewState, hit: SearchHitView, task: SearchHitView['task']) {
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

/** `lead`: the library's header row around the heading, if it has one. `open`: shows a plan's History. */
function insightsPage(vc: ViewContext<Ui>, lead: (heading: HTMLElement) => HTMLElement | null, open: (plan: PlanView) => void) {
  const words = insightLabels[vc.env.locale], read = vc.read!;
  const plans = derivedBoard(vc).plans.filter(p => p.lifecycle !== 'active');
  const offset = Math.min(vc.ui.insightsPage ?? 0, Math.max(0, Math.floor((plans.length - 1) / 6) * 6));
  const page = plans.slice(offset, offset + 6);
  const requests = page.map(p => ({ storeId: read.storeId, binding: read.binding, source: p.sourceId, plan: p.id, through: p.revision, cleanupRev: p.cleanup?.revision ?? 0 }));
  const key = JSON.stringify([ownerOf(vc), requests, offset, vc.ui.archived, vc.ui.filters]);
  if (insightPage?.key !== key) insightPage = { key, invalidate: vc.invalidate };
  // The host cannot abort sent requests. Keep a single six-plan batch across visits and
  // let the latest visible page start its batch on the first paint after that batch settles.
  if (!insightBatchPending && !insightPage.rows) {
    const claim = insightPage;
    const current = () => insightPage === claim;
    insightBatchPending = true;
    void Promise.all(requests.map(r => readPlanInsights(vc.service(current), r).catch(() => null))).then(rows => {
      insightBatchPending = false;
      if (current()) claim.rows = rows;
      insightPage?.invalidate();
    });
  }
  const section = testid(el('section', 'ap-section ap-insights'), 'insights-page');
  const head = lead(el('h2', '', words.title));
  if (head) section.append(head); else section.append(el('h2', '', words.title));
  if (read.truncated) section.append(el('p', 'ap-note', words.partial));
  if (!page.length) section.append(el('p', 'ap-note', words.empty));
  else if (!insightPage.rows) section.append(loadingBlock(vc.env.locale));
  else {
    const amount = (ms: number | null) => ms === null ? words.unknown : ms === 0 ? words.zero : elapsedText(ms, vc.env.locale) ?? words.unknown;
    const table = el('table', 'ap-insights-table');
    table.setAttribute('aria-label', words.title);
    // Explicit roles keep the table structure when narrow layouts restyle its boxes.
    table.setAttribute('role', 'table');
    const header = table.createTHead().insertRow();
    header.setAttribute('role', 'row');
    const metrics = [words.span, words.blocked, words.coverage];
    for (const label of [words.plan, ...metrics]) {
      const heading = el('th', '', label);
      heading.scope = 'col';
      heading.setAttribute('role', 'columnheader');
      header.append(heading);
    }
    const body = table.createTBody();
    for (const [i, p] of page.entries()) {
      const row = body.insertRow();
      row.setAttribute('role', 'row');
      const planName = el('th');
      planName.scope = 'row';
      planName.setAttribute('role', 'rowheader');
      row.append(planName);
      button(planName, 'insight-plan-' + p.id, p.title, () => open(p), 'ghost');
      const result = insightPage.rows[i];
      if (!result) {
        const message = row.insertCell();
        message.colSpan = metrics.length;
        message.className = 'ap-note';
        message.setAttribute('role', 'cell');
        message.textContent = words.failed;
        continue;
      }
      const values = [amount(result.spanMs), amount(result.blockedMs), result.oldest === null ? words.unknown : 'r' + result.oldest + '–r' + p.revision];
      for (const [column, value] of values.entries()) {
        const cell = row.insertCell();
        cell.setAttribute('role', 'cell');
        const label = el('span', 'ap-insight-label', metrics[column]);
        label.setAttribute('aria-hidden', 'true');
        const measure = el('span', 'ap-insight-value', value);
        if (column === 1 && result.oldest !== null && result.oldest > 1) measure.append(el('small', '', words.covered));
        cell.append(label, measure);
      }
    }
    section.append(table);
  }
  const controls = el('div', 'ap-row');
  if (insightPage.rows?.includes(null)) button(controls, 'insights-retry', words.retry, () => { insightPage = null; vc.invalidate(); }, 'outline');
  if (offset) button(controls, 'insights-previous', words.previous, () => vc.setUi({ insightsPage: offset - 6 }), 'outline');
  if (offset + 6 < plans.length) button(controls, 'insights-next', words.next, () => vc.setUi({ insightsPage: offset + 6 }), 'outline');
  section.append(controls);
  return section;
}

/** Progress / Document / History of one selected plan (board browsing and search alike). */
function detailPane(detail: HTMLElement, vc: ViewContext<Ui>, plan: PlanView, compareSession: string | null) {
  const { env, ui } = vc;
  // Keep count observations current even when a surface panel replaces the ordinary DOM.
  const runRequest = vc.read && (ui.tab === 'progress' || ui.tab === 'map') ? runClaim(vc.read, plan.ownerSessionId, plan) : null;
  const census = trusted(plan, env) ? censusFor(plan.ownerSessionId, plan.directory, vc.live) : null;
  const runs = runRequest && trusted(plan, env) ? vc.runs(runRequest, census ?? undefined) : null;
  if (surface(detail, vc, plan)) { detail.append(cleanupBlock(vc, plan)); return; }
  const navigation = historyMapReading(vc, plan, item => { boardMap.enter(item); chooseTab(vc, 'map'); }, () => chooseTab(vc, 'history'));
  const change = (mode: DetailView) => {
    if (mode === 'history' && navigation?.visiting) { navigation.back(); return; }
    navigation?.cancel();
    if (mode === 'list' && ui.tab === 'map') { boardMap.leave(true); return; }
    if (mode === 'map') boardMap.enter(); else boardMap.leave();
    chooseTab(vc, mode === 'list' ? 'progress' : mode);
  };
  const retrospective = taskHistoryReading(vc, plan, () => chooseTab(vc, 'history'), navigation?.link);
  const viewSwitch = shell.switchView(ui.tab === 'progress' ? 'list' : ui.tab, change, env.locale, listFilterFor(vc.reading, plan, vc.detail(plan), viewChoice.current.pending));
  if (ui.tab !== 'map') detail.append(viewSwitch);
  detail.dataset.readingMode = ui.tab;
  const docHooks = { get: () => vc.document(plan), request: () => vc.requestDocument(plan) };
  // One run visit for this plan's verified coordinator, shared by the separate roster and map cards.
  // One line under the plan that expands in place; a failed run read stays visible beside it.
  const roster = () => (census && vc.read ? subagentLine({
    surface: 'page', plan, census, facts: planFacts(plan, vc.detail(plan), env.boundSource),
    runs, verified: true, currentSession: null, liveSeq: vc.live.seq, env,
  }) : null);
  if (ui.tab === 'map') {
    const host = testid(el('div', 'ap-map-host'), 'map-host');
    detail.append(host);
    const result = boardMap.paint(host, vc, { plan, viewSwitch, scope: readingScope(vc), runs: runRequest ? { request: runRequest.request, panel: runs } : null, census: censusFor(plan.ownerSessionId, plan.directory, vc.live) });
    navigation?.map(host, result);
  } else if (ui.tab === 'document') {
    const document = documentBlock(plan, env, 'inline', docHooks);
    const comparison = vc.read ? captureComparisonBlock(captures.claim({
      owner: JSON.stringify([ownerOf(vc),vc.ui.search?.key ?? null,vc.ui.filters]),
      request: { storeId: vc.read.storeId, binding: vc.read.binding, source: plan.sourceId, plan: plan.id, cleanupRev: plan.cleanup?.revision ?? 0 },
      revision: plan.revision, capable: vc.health?.documentCaptureComparison === 1,
    }), env.locale) : undefined;
    detail.append(documentView(detail, env.locale, shell.documentBack(change), document, comparison ?? undefined));
  } else if (ui.tab === 'history') {
    const article = testid(el('article', 'ap-plan'), `plan-${plan.id}`);
    article.dataset.source = plan.sourceId;
    if (!vc.history(plan)) vc.requestHistory(plan);
    const notice = navigation.historyNotice();
    if (notice) article.append(notice);
    // Full-page History only: the digest sits above the existing metadata Revisions.
    const panel = shownDigest = vc.digest(plan);
    if (panel) {
      shell.reviewedThrough(panel.reviewedThrough);
      article.append(digestBlock(panel, env, (item, title) => { pendingTask = { key: plan.key, item, title, stage: 'detail', origin: 'history' }; panel.announce(said(messages.en.opening(title), messages.ru.opening(title), messages['zh-CN'].opening(title))); }, navigation.link));
    }
    const current = vc.detail(plan);
    if (vc.health?.planInsights === 1 && current?.state === 'ready') {
      const insights = closedPlanInsights(plan, current.value, env.locale);
      if (insights) article.append(insights);
    }
    const task = current?.state === 'ready' && retrospective.taskPicker(current.value);
    if (task) article.append(task);
    article.append(revisionHistory(vc, plan, navigation?.link));
    detail.append(article);
  } else {
    // D8 wiring (S2-H): pass `pending: true` while this reading's default view is undecided, so
    // only the loading placeholder paints (no complete rows) until Progress or Map is settled.
    const article = planDetail(plan, env, {
      detail: vc.detail(plan), retryDetail: vc.retry, document: docHooks,
      taskHistory: retrospective.open,
    }, { document: 'omit', compareSession, reading: vc.reading, pending: viewChoice.current.pending, shell: true });
    // An explicit task focus/reveal or pointer selection here is what the Map tab opens on.
    boardMap.listTargets(article);
    detail.append(article);
    // Rooted in this plan's verified coordinator session; a plan from another setup borrows nothing.
  }
  const r = roster(); if (r) detail.append(r);
  // Incomplete-count indicator mounts last, after the roster.
  detail.append(cleanupBlock(vc, plan));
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
  if (vc.ui.tab !== 'progress') { pendingTask = null; return; }
  const article = [...root.querySelectorAll<HTMLElement>('article.ap-plan[data-reading]')].find((a) => a.dataset.testid === `plan-${plan.id}` && a.dataset.source === plan.sourceId);
  if (!article?.querySelector('.ap-tasks[data-complete]')) return;
  pendingTask = null;
  revealCurrentTask(article, plan, intent.item, intent.origin === 'search' ? copy(vc.env.locale).searchTask(intent.title) : copy(vc.env.locale).historyTask(intent.title));
}

/** Setup not done: say so and offer one Set up action that opens Setup, a status read only (no setup mutation).
 * Hidden while Setup is already open, so the board never shows a button that does nothing. */
function setupNeeded(vc: ViewContext<Ui>, t: ReturnType<typeof copy>) {
  const open = shell.panelOpener(vc, 'setup', () => vc.requestSetup());
  return emptyBlock('setup-needed', t.setup, t.setupHelp, false, shell.activePanel === 'setup' ? undefined : { label: t.setUp, onClick: open });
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

function surface(root: HTMLElement, vc: ViewContext<Ui>, plan: PlanView | null) {
  const t = copy(vc.env.locale);
  return shell.paint(root, vc, plan, {
    board: true, scope: readingScope(vc), picker: null, archived: vc.ui.archived,
    // While searching, the list is not re-read: only the selection's freshness row is current.
    ...(isSearching(vc) ? { turn: plan ? search.selectedTurn(plan.key) : null } : {}),
    closePanel: kind => { if (kind === 'setup') retireSetupSteps(); },
    renderPanel: kind => {
      if (kind === 'setup') return setupBlock(vc);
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

/** A plan's status at a glance: one mark shape per lifecycle (and reported work), named. */
function paintPlanMark(row: HTMLElement, p: PlanView, locale: string) {
  const kind: MarkStatus = p.lifecycle === 'completed' ? 'done' : p.lifecycle === 'cancelled' ? 'skipped' : p.lifecycle === 'failed' ? 'blocked' : p.working.length ? 'working' : 'pending';
  const old = row.querySelector<HTMLElement>('.ap-plan-mark');
  if (old?.dataset.status === kind && old.dataset.plan === p.lifecycle) return;
  const t = copy(locale);
  const label = p.lifecycle === 'active' ? (p.working.length ? t.inProgress : t.active) : lifecycleLabel(p.lifecycle, resolveLanguage('auto', locale));
  const mark = statusMark(kind, { label, className: 'ap-plan-mark', locale });
  mark.dataset.plan = p.lifecycle;
  if (old) old.replaceWith(mark); else row.prepend(mark);
}

function planOptionMeta(p: PlanView) {
  return p.counts?.total ? `${p.counts.done}/${p.counts.total}` : '—';
}

/**
 * One project's rows in the kit listbox (keyboard, active descendant, selection), each with its
 * mark, title, whole-plan done/total and a decorative mini bar. Location, owner session and live
 * state are part of the row's name; a closed lifecycle, another or unverified setup stay visible
 * as badges.
 */
function planRows(plans: PlanView[], selected: PlanView | null, env: Env, onSelect: (key: string) => void, label: string, groupKey: string) {
  const t = copy(env.locale);
  if (rowReading !== board.key) { rowCache.clear(); rowReading = board.key; }
  const key = `rows:${groupKey}`;
  const selectedId = selected && plans.includes(selected) ? selected.key : null;
  const options: PlanOptions = selection.mode ? [] : plans.map((p) => {
    const other = env.boundSource === null || p.sourceId !== env.boundSource;
    const badge: { label: string; tone: Tone } | undefined = p.lifecycle === 'failed' ? { label: lifecycleLabel('failed', env.locale), tone: 'error' }
      : p.lifecycle === 'cancelled' ? { label: lifecycleLabel('cancelled', env.locale), tone: 'neutral' }
      : env.unverifiedSources.has(p.sourceId) ? { label: t.unverified, tone: 'warning' }
      : other ? { label: t.other, tone: 'neutral' } : undefined;
    return { id: p.key, title: p.title, meta: planOptionMeta(p), badge };
  });
  // A report can change recency, row details and decoration without changing
  // selection. Patch those in place; compare only mount inputs we can't reuse.
  const projected = options.map(({ id, title, badge }) => [id, title, badge] as const);
  const signature = JSON.stringify([label, selectedId, env.locale,
    selection.mode ? [plans, plans.map(p => quietDays(p, env.now)), selection.version, frame?.cleanup.pending]
      : projected.sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)]);
  const cached = rowCache.get(key);
  if (cached?.signature === signature && cached.holder.isConnected) {
    cached.env = env;
    cached.reorder = cached.options?.some(({ id }, i) => id !== plans[i]?.key) ? plans.map(p => p.key) : undefined;
    const placeholder = cached.holder.cloneNode(false) as HTMLElement;
    placeholder.dataset.unchangedRows = 'true';
    return placeholder;
  }
  const holder = el('div', 'ap-plan-rows');
  holder.dataset.retainKey = key;
  if (selection.mode) {
    rowCache.set(key, { signature, holder, env });
    const epoch = boardEpoch;
    holder.setAttribute('role', 'group'); holder.setAttribute('aria-label', label);
    for (const p of plans) {
      const row = testid(el('button', 'ap-selection-row'), `plan-row-${p.id}`);
      row.type = 'button';
      row.disabled = !!frame?.cleanup.pending;
      Object.assign(row.dataset, { source: p.sourceId, planKey: p.key, revision: String(p.revision), lifecycle: p.lifecycle });
      row.setAttribute('aria-pressed', String(selection.has(p.key)));
      const mark = el('span', 'ap-selection-mark', selection.has(p.key) ? '✓' : '');
      mark.setAttribute('aria-hidden', 'true');
      row.append(mark, el('span', '', p.title));
      const quiet = quietAge(p, env); if (quiet) row.append(quiet);
      row.addEventListener('click', () => { if (row.isConnected && boardEpoch === epoch) { selection.toggle(p); selectionChanged(); } });
      holder.append(row);
    }
    return holder;
  }
  // Partitions retain the scoped read's objects; selectedId above only seeds an
  // option belonging to this list, not a matching key from a different read.
  mountList(holder, { ariaLabel: label, selectedId, onSelect, items: options });
  rowCache.set(key, { signature, holder, env, options });
  const rows = holder.querySelectorAll<HTMLElement>('[role="option"]');
  plans.forEach((p, i) => {
    const row = rows[i];
    if (!row) return;
    row.dataset.testid = `plan-row-${p.id}`;
    row.dataset.source = p.sourceId;
    row.dataset.planKey = p.key;
    paintPlanOption(row, p, options[i], env);
  });
  return holder;
}

function reorderBoardOptions(holder: HTMLElement, options: PlanOptions, order: string[]) {
  const list = holder.querySelector<HTMLElement & { moveBefore?: (node: Node, before: Node | null) => void }>('[role="listbox"]')!;
  const rows = new Map([...list.querySelectorAll<HTMLElement>('[role="option"]')].map(row => [row.dataset.planKey!, row]));
  for (let i = order.length - 1, next: HTMLElement | null = null; i >= 0; i--) {
    const row = rows.get(order[i])!;
    // Move the other rows around the selected option, without removing or
    // reasserting its selection even when it changes position.
    if (row.nextSibling !== next && row.getAttribute('aria-selected') !== 'true') {
      if (typeof list.moveBefore === 'function') list.moveBefore(row, next);
      // Legacy engines can detach a keyboard-active (but unselected) option;
      // keep matching DOM/key order and the listbox's active-descendant ID.
      else list.insertBefore(row, next);
    }
    next = row;
  }
  // SDK 2.8.2's keyboard handler reads the supplied array on each key. Keep the
  // same array in the new DOM order; the SDK update method remounts every option.
  const byId = new Map(options.map(option => [option.id, option]));
  options.splice(0, options.length, ...order.map(id => byId.get(id)!));
}

function paintPlanOption(row: HTMLElement, p: PlanView, option: PlanOptions[number], env: Env) {
  if (row.dataset.revision !== String(p.revision)) row.dataset.revision = String(p.revision);
  if (row.dataset.lifecycle !== p.lifecycle) row.dataset.lifecycle = p.lifecycle;
  paintPlanMark(row, p, env.locale);
  paintRowAttention(row, p, env.locale);
  const meta = row.querySelector<HTMLElement>('.oc-sdk-row-meta');
  option.meta = planOptionMeta(p);
  if (meta && meta.textContent !== option.meta) meta.textContent = option.meta;
  const main = row.querySelector<HTMLElement>('.oc-sdk-row-main');
  if (!main) return;
  const place = rowPlaces.get(p.key) ?? placeOf(p, env.live, env.boundSource, env.locale);
  const live = trusted(p, env) ? liveLabel(coverageFor(p.ownerSessionId, p.directory, env.live), env.locale).label : copy(env.locale).fromOther;
  const context = `, ${place.worktreeLabel}, ${recordedLabel(p, env)(p.ownerSessionId)}, ${live}`;
  const oldQuiet = main.querySelector<HTMLTimeElement>('[data-testid="quiet-plan-age"]');
  const days = quietDays(p, env.now);
  if (days === null) oldQuiet?.remove();
  else {
    const key = JSON.stringify([days, p.reportedAt, env.locale]);
    if (oldQuiet?.dataset.rowAgeKey !== key) {
      const quiet = quietAge(p, env)!;
      if (oldQuiet) {
        if (oldQuiet.textContent !== quiet.textContent) oldQuiet.textContent = quiet.textContent;
        if (oldQuiet.dateTime !== quiet.dateTime) oldQuiet.dateTime = quiet.dateTime;
        if (oldQuiet.title !== quiet.title) oldQuiet.title = quiet.title;
        oldQuiet.dataset.rowAgeKey = key;
      } else {
        quiet.dataset.rowAgeKey = key;
        main.insertBefore(quiet, main.querySelector('.ap-mini-bar, .ap-sr'));
      }
    }
  }
  paintPlanMiniBar(main, p);
  const name = main.querySelector<HTMLElement>('.ap-sr');
  if (!name) main.append(el('span', 'ap-sr', context));
  else if (name.textContent !== context) name.textContent = context;
}

function paintPlanMiniBar(main: HTMLElement, plan: PlanView) {
  const old = main.querySelector<HTMLElement>('.ap-mini-bar');
  if (!plan.counts?.total) { old?.remove(); return; }
  const counts = `${planOptionMeta(plan)}/${plan.working.length}`;
  if (old?.dataset.counts === counts) return;
  const bar = segmentedBar(summarize(plan), '');
  if (!bar) return;
  // Decorative: the row's done/total says it; no second progress-bar hook per row.
  delete bar.dataset.testid;
  bar.removeAttribute('role');
  bar.removeAttribute('aria-label');
  bar.setAttribute('aria-hidden', 'true');
  bar.classList.add('ap-mini-bar');
  bar.dataset.counts = counts;
  if (old) old.replaceWith(bar); else main.insertBefore(bar, main.querySelector('.ap-sr'));
}

/** Inbox authority/busy changes do not rebuild a listbox or any unchanged row. */
function paintRowAttention(row: HTMLElement, plan: PlanView, locale: string) {
  const env = frame?.env;
  const textChild = env ? childRollupText(plan.childPlans, plan.sourceId, env.locale, env.childNeedsYou) : '';
  let child = row.querySelector<HTMLElement>('[data-testid="board-child-plans"]');
  if (!textChild) child?.remove();
  else {
    if (!child) {
      child = testid(el('span', 'ap-child-progress'), 'board-child-plans');
      row.querySelector('.oc-sdk-row-main')?.append(child);
    }
    if (child.textContent !== textChild) child.textContent = textChild;
  }
  const { count, complete } = rowAttention(plan);
  let badge = row.querySelector<HTMLElement>('[data-testid="plan-needs-you-count"]');
  if (frame?.inbox?.model.availability !== 'ready' || count === 0) { badge?.remove(); return; }
  if (!badge) { badge = testid(el('span', 'ap-inbox-count'), 'plan-needs-you-count'); row.append(badge); }
  const text = `${count}${complete ? '' : '+'}`;
  if (badge.textContent !== text) badge.textContent = text;
  const name = `${inboxCopy(locale).heading}: ${text}`;
  if (badge.getAttribute('aria-label') !== name) badge.setAttribute('aria-label', name);
}

/**
 * Plans by project. In Current plans each project's Finished and Cancelled plans fold into one
 * "Finished · N" disclosure (D7; failed plans stay prominent); Archived plans shows every row.
 * Folds belong to this board reading; collapsing never deselects, archives or filters.
 * `lead`: the library's header row around the heading, if it has one.
 */
function planList(plans: PlanView[], selected: PlanView | null, env: Env, onSelect: (key: string) => void, archived: boolean, b: typeof board, lead: (heading: HTMLElement) => HTMLElement | null) {
  const t = copy(env.locale);
  const wrap = testid(el('nav', 'ap-plan-list'), 'plan-list');
  wrap.dataset.retainKey = 'plan-list';
  wrap.setAttribute('aria-label', t.plans);
  wrap.dataset.scrollKey = 'plan-list';
  // Owning heading of the list region (focus target after Clear all and similar; never a Tab stop).
  // One heading, "Plans · N active"; beside the narrow chooser only the count stays visible.
  const heading = testid(el('h2', 'ap-region-h'), 'plan-list-heading');
  heading.append(el('span', 'ap-list-name', t.plans));
  if (!archived) heading.append(el('span', 'ap-list-sep', ' · '), el('span', 'ap-list-count', activeCount(plans, env)));
  heading.tabIndex = -1;
  const header = lead(heading);
  if (header) { wrap.append(header); wrap.append(cleanupNotice(frame!)); }
  const { groups, quietExcluded } = derivedBoard(frame!);
  const boardKey = b.key;
  wrap.dataset.boardReading = boardKey;
  let index = 0;
  for (const g of groups) {
    const key = g.key;
    const n = index++;
    const section = testid(el('section', 'ap-section ap-board-project'), 'board-project');
    section.dataset.project = key;
    section.dataset.retainKey = `project:${key}`;
    section.append(el('h3', 'ap-h', g.label));
    const { current, finished } = g;
    if (current.length) section.append(planRows(current, selected, env, onSelect, t.plansIn(g.label), `${key}:current`));
    if (finished.length) {
      const open = b.finished.get(key) ?? false;
      const id = `ap-finished-${n}`;
      const toggle = testid(el('button', 'ap-fold-toggle'), 'board-finished-toggle');
      toggle.type = 'button';
      toggle.dataset.project = key;
      toggle.setAttribute('aria-expanded', String(open));
      toggle.setAttribute('aria-controls', id);
      toggle.append(icon('chevron-down'), el('span', '', t.finished(finished.length, !!frame?.read?.truncated)));
      const note = el('span', 'ap-sr', t.finishedHelp(finished.length));
      note.id = `${id}-note`;
      toggle.setAttribute('aria-describedby', note.id);
      toggle.addEventListener('click', () => {
        if (board.key !== boardKey) return;
        board.finished.set(key, !open);
        focusNext({ to: 'fold', project: key });
        frame?.updateUi(() => ({}));
      });
      const fold = testid(el('div', 'ap-board-fold'), 'board-finished');
      fold.id = id;
      fold.dataset.project = key;
      fold.dataset.retainKey = `finished:${key}`;
      fold.hidden = !open;
      fold.append(planRows(finished, selected, env, onSelect, t.finishedIn(g.label), `${key}:finished`));
      section.append(toggle, note, fold);
    }
    wrap.append(section);
  }
  if (!plans.length && !quietExcluded) wrap.append(testid(el('p', 'ap-note', t.listEmpty), 'list-empty'));
  return wrap;
}

/** Retain the container AND its ancestor chain. Moving a nav into a new root, even
 * with scrollTop restored, loses native thumb ownership on engines without moveBefore.
 * Only same-reading lists opt in: account/store/binding/filter/mode/search changes replace.
 */
function retainBoardList(previous: HTMLElement, next: HTMLElement): HTMLElement {
  const before = previous.querySelector<HTMLElement>('.ap-plan-list');
  const after = next.querySelector<HTMLElement>('.ap-plan-list');
  if (!before?.dataset.boardReading || !after?.dataset.boardReading || before.dataset.boardReading !== after.dataset.boardReading) return next;
  const reconcile = (target: HTMLElement, template: HTMLElement) => {
    if (template.dataset.unchangedRows === 'true') {
      const cached = rowCache.get(template.dataset.retainKey!);
      if (cached?.options && cached.reorder) {
        reorderBoardOptions(target, cached.options, cached.reorder);
        cached.reorder = undefined;
      }
      const options = new Map(cached?.options?.map(option => [option.id, option]));
      for (const row of target.querySelectorAll<HTMLElement>('[data-plan-key]')) {
        const id = row.dataset.planKey!;
        const plan = rowPlans.get(id), option = options.get(id);
        if (!plan) continue;
        if (cached && option) paintPlanOption(row, plan, option, cached.env);
        else paintRowAttention(row, plan, frame!.env.locale);
      }
      return;
    }
    for (const attr of [...target.attributes]) if (!template.hasAttribute(attr.name)) target.removeAttribute(attr.name);
    for (const attr of [...template.attributes]) if (target.getAttribute(attr.name) !== attr.value) target.setAttribute(attr.name, attr.value);
    const keyed = new Map([...target.children].filter((n): n is HTMLElement => n instanceof HTMLElement && !!n.dataset.retainKey).map(n => [n.dataset.retainKey!, n]));
    const wanted = new Set([...template.children].filter((n): n is HTMLElement => n instanceof HTMLElement && !!n.dataset.retainKey).map(n => n.dataset.retainKey!));
    const retained = (n: ChildNode) => n instanceof HTMLElement && !!n.dataset.retainKey && wanted.has(n.dataset.retainKey);
    let cursor = target.firstChild;
    for (const child of [...template.childNodes]) {
      const held = child instanceof HTMLElement && child.dataset.retainKey ? keyed.get(child.dataset.retainKey) : undefined;
      const node = held ?? child;
      if (held) reconcile(held, child as HTMLElement);
      // Retire obsolete siblings BEFORE a retained ancestor. Otherwise inserting a
      // fresh heading ahead of its old copy would make us detach/reinsert the board
      // and nav merely to step over that old heading on engines without moveBefore.
      if (held) while (cursor && cursor !== held && !retained(cursor)) {
        const next = cursor.nextSibling; cursor.remove(); cursor = next;
      }
      if (!held && cursor && !retained(cursor)) {
        const old = cursor;
        if ('moveBefore' in target && typeof target.moveBefore === 'function' && node.isConnected) {
          target.moveBefore(node, old); old.remove();
        } else target.replaceChild(node, old);
        cursor = node.nextSibling;
        continue;
      }
      if (node !== cursor) {
        if ('moveBefore' in target && typeof target.moveBefore === 'function' && node.isConnected) target.moveBefore(node, cursor);
        else target.insertBefore(node, cursor);
      }
      cursor = node.nextSibling;
    }
    while (cursor) { const next = cursor.nextSibling; cursor.remove(); cursor = next; }
  };
  reconcile(previous, next);
  // Changed listbox contents were moved into the connected holder, not vice versa.
  // Cache the committed holder rather than the discarded paint's template.
  const used = new Set<string>();
  for (const holder of previous.querySelectorAll<HTMLElement>('.ap-plan-rows[data-retain-key]')) {
    used.add(holder.dataset.retainKey!);
    const cached = rowCache.get(holder.dataset.retainKey!);
    if (cached) cached.holder = holder;
  }
  for (const key of rowCache.keys()) if (!used.has(key)) rowCache.delete(key);
  return previous;
}
