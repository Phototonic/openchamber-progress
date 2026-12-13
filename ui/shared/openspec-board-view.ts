// Slot: the stage board, the scope choice, the change header and the route line. Its words, its stylesheet text and
// its renderers are this module's own; it reads only the slots the shell hands it and calls only their callbacks.
//
// Above the stage board's rows, in order: the return, the heading, what it is scoped to, the one row of draft
// buttons (the drafts slot) and the route line. On the rail the temporary panel already paints the return (Back)
// and the heading, so the slot starts with the scope. On the board the slot paints all five.
import { mountSelect, type SelectOption } from '@openchamber/sdk/ui';
import {
  INCOMPLETE_REASONS, ROUTE_REASONS, isPlainVersion, isVersionCheckFailure,
  type ChangeIdentity, type ChangeSummary, type Completeness, type Gap, type ReasonCode, type RouteInfo, type RouteReason, type StageOrUnknown, type VersionCheckFailure,
} from '../../shared/openspec.ts';
import { button, el, loadingBlock, PHONE_LAYOUT_HOOKS, testid } from './components.ts';
import { absoluteTime } from './format.ts';
import type { InterfaceLanguage } from './i18n.ts';
import { icon } from './primitives.ts';
import { artifactProgress, groupByStage, labelFor, taskProgress, uncheckedTasks, type Label } from './openspec.ts';
import { identityKey, type BoardViewModule, type ChangeHeaderSlot, type ListPage, type OpenSpecCalls, type Read, type ScopeFacts, type ScopeOption, type StageBoardSlot, type StageReading } from './openspec-shell.ts';

// ---------------------------------------------------------------------------------------------
// Words: the approved table in English, Russian and Simplified Chinese. Literal names (openspec, change names,
// file paths, repository ids) are put in by value and never translated.
// ---------------------------------------------------------------------------------------------

const t = (en: string, ru: string, zh: string) => ({ en, ru, 'zh-CN': zh });
export const boardViewStrings = {
  heading: t('OpenSpec changes', 'Изменения OpenSpec', 'OpenSpec 变更'),
  backToPlans: t('Back to plans', 'К планам', '返回计划'),
  worktreeLine: t('Worktree {name}', 'Рабочее дерево {name}', '工作树 {name}'),
  scopeLabel: t('Show changes of', 'Показать изменения', '显示变更来自'),
  scopeProject: t('project folder', 'папка проекта', '项目文件夹'),
  scopeWorktree: t('worktree', 'рабочее дерево', '工作树'),
  scopeRepo: t('registered OpenSpec repository', 'зарегистрированный репозиторий OpenSpec', '已注册的 OpenSpec 仓库'),
  repoLine: t('Registered OpenSpec repository {id}', 'Зарегистрированный репозиторий OpenSpec {id}', '已注册的 OpenSpec 仓库 {id}'),
  stagePlanning: t('Planning', 'Планирование', '规划中'),
  stageReady: t('Ready', 'Можно начинать', '可以开始'),
  stageProgress: t('In progress', 'В работе', '进行中'),
  stageComplete: t('Complete', 'Завершено', '已完成'),
  stageArchived: t('Archived', 'В архиве', '已归档'),
  stageUnknown: t('Stage not known', 'Этап неизвестен', '阶段未知'),
  artifactsOne: t('{d}/{t} artifact', 'артефакт {d}/{t}', '工件 {d}/{t}'),
  artifactsMany: t('{d}/{t} artifacts', 'артефакты {d}/{t}', '工件 {d}/{t}'),
  tasksOne: t('{d}/{t} task', 'задача {d}/{t}', '任务 {d}/{t}'),
  tasksMany: t('{d}/{t} tasks', 'задачи {d}/{t}', '任务 {d}/{t}'),
  noTasksYet: t('no tasks yet', 'задач пока нет', '暂无任务'),
  noTaskTracking: t('no task list', 'без списка задач', '无任务列表'),
  tasksNotKnown: t('tasks not known', 'задачи неизвестны', '任务未知'),
  uncheckedOne: t('{n} task unchecked', 'не отмечена {n} задача', '{n} 项任务未勾选'),
  uncheckedFew: t('{n} tasks unchecked', 'не отмечены {n} задачи', '{n} 项任务未勾选'),
  uncheckedMany: t('{n} tasks unchecked', 'не отмечено {n} задач', '{n} 项任务未勾选'),
  fileNotRead: t('{path} not read', '{path} не прочитан', '{path} 未读取'),
  schemaNotKnown: t('its schema could not be read', 'не удалось прочитать схему', '无法读取其架构'),
  noFolder: t('This worktree has no OpenSpec folder.', 'В этом рабочем дереве нет папки OpenSpec.', '此工作树没有 OpenSpec 文件夹。'),
  noChanges: t('This worktree has an OpenSpec folder but no changes yet.', 'В папке OpenSpec этого рабочего дерева пока нет изменений.', '此工作树的 OpenSpec 文件夹中还没有变更。'),
  readFailed: t('OpenSpec changes could not be read.', 'Не удалось прочитать изменения OpenSpec.', '无法读取 OpenSpec 变更。'),
  tryAgain: t('Try again', 'Повторить', '重试'),
  notKnownWorktree: t('OpenChamber does not list this worktree, so its OpenSpec changes are not read.', 'OpenChamber не знает это рабочее дерево, поэтому его изменения OpenSpec не читаются.', 'OpenChamber 未列出此工作树，因此不会读取其 OpenSpec 变更。'),
  worktreeGone: t('This worktree is no longer listed by OpenChamber.', 'OpenChamber больше не показывает это рабочее дерево.', 'OpenChamber 已不再列出此工作树。'),
  byCommand: t('Read by openspec {v}', 'Прочитано командой openspec {v}', '由 openspec {v} 读取'),
  byFiles: t('Files read directly, standard layout only', 'Файлы прочитаны напрямую, только стандартная структура', '已直接读取文件，仅限标准结构'),
  whyNotFound: t('openspec was not found', 'openspec не найден', '未找到 openspec'),
  whyForm: t('this way of installing openspec is not supported', 'такой способ установки openspec не поддерживается', '不支持这种 openspec 安装方式'),
  whyVersion: t('openspec {v} is not supported yet', 'openspec {v} пока не поддерживается', '暂不支持 openspec {v}'),
  whyVersionUnknown: t('this openspec version is not supported', 'эта версия openspec не поддерживается', '不支持此 openspec 版本'),
  whyVersionMismatch: t('openspec reports {v}, but its package lists a different version', 'openspec сообщает версию {v}, но в пакете указана другая', 'openspec 报告的版本为 {v}，与安装包中的版本不一致'),
  whyVersionMismatchUnknown: t('openspec and its package give different version numbers', 'openspec и его пакет указывают разные версии', 'openspec 报告的版本与安装包中的版本不一致'),
  whyFolder: t('openspec cannot be used for this folder', 'openspec нельзя использовать для этой папки', '无法对此文件夹使用 openspec'),
  whyFailed: t('openspec stopped with an error', 'openspec завершился с ошибкой', 'openspec 运行出错'),
  whyVersionFailed: t('the openspec version check failed', 'не удалось проверить версию openspec', 'openspec 版本检查失败'),
  whyVersionTimedOut: t('the openspec version check timed out', 'истекло время ожидания проверки версии openspec', 'openspec 版本检查超时'),
  whyVersionOverflow: t('the openspec version check returned too much data', 'проверка версии openspec вернула слишком много данных', 'openspec 版本检查返回的数据过多'),
  whyVersionReply: t('the openspec version check returned an unreadable reply', 'не удалось прочитать ответ проверки версии openspec', '无法读取 openspec 版本检查的结果'),
  readingIncomplete: t('the reading is incomplete', 'данные прочитаны не полностью', '读取结果不完整'),
  someNotRead: t('files not read: {n}', 'не прочитано файлов: {n}', '{n} 个文件未读取'),
  mayBeIncomplete: t('the list may be incomplete', 'список может быть неполным', '列表可能不完整'),
  refresh: t('Refresh', 'Обновить', '刷新'),
  justNow: t('just now', 'только что', '刚刚'),
  minutesAgo: t('{n} min ago', '{n} мин назад', '{n} 分钟前'),
  refreshed: t('OpenSpec changes read again', 'Изменения OpenSpec прочитаны заново', '已重新读取 OpenSpec 变更'),
  chooserName: t('Change {name}, {stage}. Choose another change', 'Изменение {name}, {stage}. Выбрать другое изменение', '变更 {name}，{stage}。选择其他变更'),
  // Not in the approved table: continuation, the reason a chosen change was not opened, and the route of an archived
  // change, which is always read from its files (the approved files sentence, said of the archived change).
  showMore: t('Show more changes', 'Показать ещё изменения', '显示更多变更'),
  returnedConflict: t('The change changed while it was read, so the list was read again.', 'Изменение поменялось во время чтения, поэтому список прочитан заново.', '此变更在读取时发生了变化，因此已重新读取列表。'),
  returnedFailed: t('The change could not be read.', 'Не удалось прочитать изменение.', '无法读取该变更。'),
  byFilesArchived: t('Archived change: its files read directly, standard layout only', 'Изменение в архиве: его файлы прочитаны напрямую, только стандартная структура', '已归档的变更：已直接读取其文件，仅限标准结构'),
} as const;
type Key = keyof typeof boardViewStrings;
const say = (key: Key, locale: InterfaceLanguage, vars: Record<string, string | number> = {}) =>
  boardViewStrings[key][locale].replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k] ?? `{${k}}`));

/** Russian plural category; English and Chinese need only one and many. */
const ruPlural = (n: number) => n % 10 === 1 && n % 100 !== 11 ? 'one' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? 'few' : 'many';
const listJoin = (locale: InterfaceLanguage) => locale === 'zh-CN' ? '，' : ', ';
/** Between the files sentence and its reason. Chinese takes its own colon. */
const reasonJoin = (locale: InterfaceLanguage) => locale === 'zh-CN' ? '：' : ': ';

const STAGE_WORD: Record<StageOrUnknown, Key> = {
  planning: 'stagePlanning', ready: 'stageReady', 'in-progress': 'stageProgress', complete: 'stageComplete', archived: 'stageArchived', unknown: 'stageUnknown',
};
/** The chip's tone follows the plan status pill: in progress blue, complete green, a stage not known the warning tone. */
const STAGE_PILL: Record<StageOrUnknown, string> = {
  planning: 'idle', ready: 'idle', 'in-progress': 'in-progress', complete: 'done', archived: 'idle', unknown: 'waiting-for-you',
};
export const stageWord = (stage: StageOrUnknown, locale: InterfaceLanguage) => say(STAGE_WORD[stage], locale);

// ---------------------------------------------------------------------------------------------
// The route line
// ---------------------------------------------------------------------------------------------

/**
 * A reply that never tried the command gives the files sentence alone. Version refusals have wording with
 * and without the validated version number.
 */
export const ROUTE_REASON_WORDS: Record<RouteReason, Key | null> = {
  'command-not-found': 'whyNotFound',
  'command-disabled': null,
  'form-not-supported': 'whyForm',
  'version-not-plain': 'whyForm',
  'version-not-tested': 'whyVersion',
  'version-mismatch': 'whyVersionMismatch',
  'version-check-failed': 'whyVersionFailed',
  'link-not-created': 'whyFolder',
  'runtime-folder-unusable': 'whyFolder',
  'runtime-folder-in-root': 'whyFolder',
};
const VERSION_FAILURE_WORDS: Record<VersionCheckFailure, Key> = {
  'command-failed': 'whyVersionFailed',
  'command-timed-out': 'whyVersionTimedOut',
  'output-too-large': 'whyVersionOverflow',
  'reply-unusable': 'whyVersionReply',
};

/**
 * The sentence that names the route, with its reason. Every visible form of the line's first item is built here. The
 * reply's completeness reasons say whether files were read by design: an archived change is always read from its
 * files, which is no failure of the command.
 */
export function routeSentence(route: RouteInfo, locale: InterfaceLanguage, reasons: readonly ReasonCode[] = []): string {
  if (route.kind === 'command' && !route.limitedToDefaultSchema && route.version !== null) return say('byCommand', locale, { v: route.version });
  if (reasons.includes('archived-from-files')) return say('byFilesArchived', locale);
  const files = say('byFiles', locale);
  // A command that was used and stopped with an error: what the files gave is shown beside it.
  if (route.kind === 'command') return `${files}${reasonJoin(locale)}${say('whyFailed', locale)}`;
  if (route.reason === 'version-check-failed') {
    const cause = reasons.find(isVersionCheckFailure);
    return `${files}${reasonJoin(locale)}${say(cause ? VERSION_FAILURE_WORDS[cause] : 'whyVersionFailed', locale)}`;
  }
  let word = route.reason !== null && (ROUTE_REASONS as readonly string[]).includes(route.reason) ? ROUTE_REASON_WORDS[route.reason] : null;
  const version = isPlainVersion(route.version) ? route.version : null;
  if (version === null && word === 'whyVersion') word = 'whyVersionUnknown';
  if (version === null && word === 'whyVersionMismatch') word = 'whyVersionMismatchUnknown';
  return word === null ? files : `${files}${reasonJoin(locale)}${say(word, locale, { v: version ?? '' })}`;
}

/** Reasons that say a file was not read: the line counts the file, and the change's row names it. */
const FILE_REASONS: readonly ReasonCode[] = ['file-unreadable', 'file-oversized', 'file-not-text', 'file-linked', 'path-refused'];
/** Reasons that say a reply was cut short as a whole. */
const LIST_REASONS: readonly ReasonCode[] = ['budget-reached', 'bound-reached', 'output-too-large', 'request-timed-out', 'reply-unusable'];

/** A gap's file is a path below the OpenSpec folder; a row names it inside its change. */
export function changePath(file: string, identity: ChangeIdentity): string {
  const inside = identity.archive !== null ? `changes/archive/${identity.archive}/` : `changes/${identity.name}/`;
  return file.startsWith(inside) ? file.slice(inside.length) : file;
}

interface RouteFacts { route: RouteInfo; reasons: readonly ReasonCode[]; at: number; notRead: number; incomplete: boolean }

function unreadFiles(gaps: readonly Gap[], extra: readonly string[] = []): number {
  const files = new Set(extra);
  for (const gap of gaps) if (gap.file && FILE_REASONS.includes(gap.reason)) files.add(gap.file);
  return files.size;
}
const cutShort = (completeness: Completeness) => !completeness.complete && completeness.reasons.some(r => LIST_REASONS.includes(r));
/** What the file reader states when it leaves a change out of the listing: an entry that is a link, or a name it refused. */
const LISTING_SKIPS: readonly ReasonCode[] = ['file-linked', 'path-refused'];
/**
 * A list's completeness also carries each listed change's own gaps, which the line counts as files not read. The list
 * itself may be incomplete when it was cut short, when the reader skipped an entry, or for any reason of incompleteness
 * no listed change explains (a listing that could not be read at all, for one). Facts stated beside a reading (an
 * archive read from files, repositories that need the command) are not gaps.
 */
function listCutShort(page: ListPage): boolean {
  const completeness = page.reply.completeness;
  if (completeness.complete) return false;
  const explained = new Set(page.changes.flatMap(c => c.gaps.map(g => g.reason)));
  return completeness.reasons.some(r => LIST_REASONS.includes(r) || LISTING_SKIPS.includes(r)
    || ((INCOMPLETE_REASONS as readonly ReasonCode[]).includes(r) && !explained.has(r)));
}

function stageRoute(read: Extract<Read<ListPage>, { state: 'ready' }>): RouteFacts {
  const page = read.value;
  return { route: page.reply.route, reasons: page.reply.completeness.reasons, at: read.at, notRead: unreadFiles(page.changes.flatMap(c => c.gaps)), incomplete: listCutShort(page) };
}

// The time of a reading: "just now" under a minute, then whole minutes. One quiet timer keeps painted times current
// while any is on the page and stops when none is.
let ticker: ReturnType<typeof setInterval> | null = null;
const ageText = (at: number, locale: InterfaceLanguage, now = Date.now()) => {
  const minutes = Math.floor((now - at) / 60_000);
  return minutes < 1 ? say('justNow', locale) : say('minutesAgo', locale, { n: minutes });
};
function tick() {
  const times = typeof document === 'undefined' ? [] : [...document.querySelectorAll<HTMLTimeElement>('time[data-openspec-at]')];
  if (!times.length) { if (ticker !== null) clearInterval(ticker); ticker = null; return; }
  for (const time of times) {
    const text = ageText(Number(time.dataset.openspecAt), (time.dataset.locale ?? 'en') as InterfaceLanguage);
    if (time.textContent !== text) time.textContent = text;
  }
}
function readingTime(at: number, locale: InterfaceLanguage) {
  const time = el('time', '', ageText(at, locale));
  const iso = new Date(at).toISOString();
  time.dateTime = iso;
  time.title = absoluteTime(iso, locale);
  time.dataset.openspecAt = String(at);
  time.dataset.locale = locale;
  if (ticker === null && typeof setInterval === 'function') ticker = setInterval(tick, 30_000);
  return time;
}

// Refresh keeps focus: its hook stays the same through the reload, so the frame puts focus back on it. The result is
// announced once, through the frame's own status line.
type Where = 'stage' | 'change';
/** A Refresh the reader asked for, with the reading it was asked on; another reading drops it unannounced. */
const pendingRefresh = new Map<Where, { since: number; key: string }>();
/**
 * The last line painted per scope, shown again only while a Refresh the reader asked for is being read, or after that
 * Refresh failed. Memory only.
 */
const lastRoute = new Map<string, RouteFacts>();
/** Readings whose Refresh failed, until they are read again: their line stays with the failure in place. */
const refreshFailed = new Set<string>();
/** After a Refresh, once: the reading came back, or it failed. */
function settleRefresh(where: Where, key: string, read: Read<unknown>, locale: InterfaceLanguage, calls: OpenSpecCalls) {
  if (read.state === 'ready') refreshFailed.delete(key);
  const pending = pendingRefresh.get(where);
  if (pending === undefined) return;
  if (pending.key !== key) { pendingRefresh.delete(where); return; }
  if (read.state === 'loading' || (read.state === 'ready' && read.at < pending.since)) return;
  pendingRefresh.delete(where);
  if (read.state === 'failed') refreshFailed.add(key);
  calls.announce(read.state === 'ready' ? say('refreshed', locale) : say(where === 'change' ? 'returnedFailed' : 'readFailed', locale));
}

/**
 * The route line. After a reread that failed it keeps the last reading's facts, says in place that the reading failed,
 * and keeps Refresh as the retry, so focus stays on it.
 */
function routeLine(where: Where, key: string, facts: RouteFacts | null, locale: InterfaceLanguage, refresh: () => void, busy: boolean, failed = false) {
  const line = testid(el('div', 'ap-meta ap-os-route'), `openspec-${where}-route`);
  if (facts) line.append(testid(el('span', 'ap-os-route-text', routeSentence(facts.route, locale, facts.reasons)), `openspec-${where}-route-text`));
  if (failed) line.append(testid(el('span', 'ap-os-route-failed', say(where === 'change' ? 'returnedFailed' : 'readFailed', locale)), `openspec-${where}-route-failed`));
  if (facts && facts.notRead > 0) line.append(el('span', '', say('someNotRead', locale, { n: facts.notRead })));
  if (facts?.route.reason === 'version-check-failed') line.append(el('span', '', say('readingIncomplete', locale)));
  else if (facts?.incomplete) line.append(el('span', '', say('mayBeIncomplete', locale)));
  if (facts) line.append(readingTime(facts.at, locale));
  const control = testid(el('button', 'ap-link ap-os-refresh', say('refresh', locale)), `openspec-${where}-refresh`);
  control.type = 'button';
  if (busy) control.setAttribute('aria-busy', 'true');
  control.addEventListener('click', () => { pendingRefresh.set(where, { since: Date.now(), key }); refresh(); });
  line.append(control);
  markLineStarts(line);
  return line;
}

/** Wrapped meta lines never start with a separator: an item that begins a line drops its "·", as in the plan header. */
function markLineStarts(meta: HTMLElement) {
  if (typeof ResizeObserver !== 'function') return;
  const mark = () => {
    let bottom = -Infinity;
    for (const item of Array.from(meta.children) as HTMLElement[]) {
      const r = item.getBoundingClientRect();
      if (!r.width && !r.height) continue;
      const start = r.top >= bottom - 1;
      bottom = start ? r.bottom : Math.max(bottom, r.bottom);
      item.toggleAttribute('data-line-start', start);
    }
  };
  let attached = false;
  const observer = new ResizeObserver(() => { if (meta.isConnected) { attached = true; mark(); } else if (attached) observer.disconnect(); });
  observer.observe(meta);
  for (const item of Array.from(meta.children)) observer.observe(item);
}

// ---------------------------------------------------------------------------------------------
// Counts
// ---------------------------------------------------------------------------------------------

function fraction(kind: 'artifacts' | 'tasks', done: number | string, total: number, locale: InterfaceLanguage) {
  return say(`${kind}${total === 1 ? 'One' : 'Many'}` as Key, locale, { d: done, t: total });
}
export function uncheckedText(n: number, locale: InterfaceLanguage) {
  const form = locale === 'ru' ? ruPlural(n) : n === 1 ? 'one' : 'many';
  return say(form === 'one' ? 'uncheckedOne' : form === 'few' ? 'uncheckedFew' : 'uncheckedMany', locale, { n });
}

type Counted = Pick<ChangeSummary, 'artifacts' | 'tasks' | 'gaps' | 'identity' | 'stage'>;
/**
 * The two counts of a change as separate texts, never combined. A possibly low artifact count carries the plus mark;
 * tasks that are not all read give no number, and on a row the file that was not read is named instead.
 */
export function countTexts(change: Counted, locale: InterfaceLanguage, nameFile = true): string[] {
  return countParts(change, locale, nameFile).map(p => p.text);
}

/** One count, or the description of a file that was not read: a path can be long, so only a count keeps to one line. */
interface CountPart { text: string; file: boolean }
function countParts(change: Counted, locale: InterfaceLanguage, nameFile: boolean): CountPart[] {
  const parts: CountPart[] = [];
  const count = (text: string) => parts.push({ text, file: false });
  const artifacts = artifactProgress(change.artifacts);
  count(artifacts.kind === 'counted' ? fraction('artifacts', artifacts.lowerBound ? `${artifacts.done}+` : artifacts.done, artifacts.total, locale) : say('schemaNotKnown', locale));
  const tasks = taskProgress(change.tasks);
  const unread = nameFile ? change.gaps.find(g => g.file && FILE_REASONS.includes(g.reason)) : undefined;
  switch (tasks.kind) {
    case 'counted': count(fraction('tasks', tasks.checked, tasks.total, locale)); break;
    case 'none': count(say('noTaskTracking', locale)); break;
    case 'not-written': count(say('noTasksYet', locale)); break;
    default:
      if (unread?.file) parts.push({ text: say('fileNotRead', locale, { path: labelFor(changePath(unread.file, change.identity)).text }), file: true });
      else count(say('tasksNotKnown', locale));
  }
  if (change.stage === 'archived') {
    const open = uncheckedTasks(change.tasks);
    if (open !== null && open > 0) count(uncheckedText(open, locale));
  }
  return parts;
}

function countsBox(parts: CountPart[], className: string) {
  const box = el('span', `ap-meta ${className}`);
  for (const part of parts) box.append(el('span', part.file ? 'ap-os-count-file' : 'ap-os-count', part.text));
  markLineStarts(box);
  return box;
}

// ---------------------------------------------------------------------------------------------
// Labels and identities
// ---------------------------------------------------------------------------------------------

/** Full identity: the same name can be active, archived and in a registered repository at once. */
export const identityId = (identity: ChangeIdentity) => JSON.stringify([identity.origin.kind === 'store' ? identity.origin.storeId : null, identity.name, identity.archive]);
/** An archived change is named by its archive entry, which carries its date. */
const changeLabel = (identity: ChangeIdentity, cap?: number): Label => labelFor(identity.archive ?? identity.name, cap);
/** The whole cleaned name, for accessible names and tooltips when the shown label is shortened. */
const fullLabel = (identity: ChangeIdentity) => changeLabel(identity, Number.MAX_SAFE_INTEGER).text;

// ---------------------------------------------------------------------------------------------
// The stage board
// ---------------------------------------------------------------------------------------------

/** Archived groups the reader closed again, in memory only: an opened group stays read and open across repaints. */
const archivedClosed = new Set<string>();
const scopeKey = (scope: ScopeFacts) => JSON.stringify([scope.directory, scope.store]);

function changeRow(change: ChangeSummary, slot: StageBoardSlot) {
  const { locale } = slot;
  const label = changeLabel(change.identity);
  const parts = countParts(change, locale, true), counts = parts.map(p => p.text);
  const item = el('li', 'ap-trow-li');
  const wrap = el('div', 'ap-trow');
  const line = testid(el('button', 'ap-trow-line ap-os-row'), 'openspec-change-row');
  line.type = 'button';
  line.dataset.focusKey = identityId(change.identity);
  // The change open beside the stage board.
  if (slot.openChange !== null && slot.openChange === identityKey(change.identity)) line.setAttribute('aria-current', 'true');
  const title = el('span', 'ap-trow-title', label.text);
  if (label.shortened) title.title = fullLabel(change.identity);
  line.setAttribute('aria-label', `${fullLabel(change.identity)}. ${counts.join(listJoin(locale))}`);
  const end = el('span', 'ap-trow-end');
  end.append(countsBox(parts, 'ap-trow-meta'));
  line.append(title, end);
  line.addEventListener('click', () => slot.calls.chooseChange(change.identity));
  wrap.append(line); item.append(wrap);
  return item;
}

function rowsList(changes: ChangeSummary[], slot: StageBoardSlot, stage: StageOrUnknown) {
  const ul = el('ul', 'ap-pgroup-rows');
  ul.setAttribute('aria-label', stageWord(stage, slot.locale));
  for (const change of changes) ul.append(changeRow(change, slot));
  return ul;
}

function failedBlock(id: string, retryId: string, retry: () => void, locale: InterfaceLanguage) {
  const box = testid(el('div', 'ap-os-state'), id);
  box.setAttribute('role', 'alert');
  box.append(el('p', 'ap-note', say('readFailed', locale)));
  button(box, retryId, say('tryAgain', locale), retry, 'outline');
  return box;
}

/** A continuation of one list: Show more, its reading, or its failure with a retry. */
function continuation(page: ListPage, archived: boolean, slot: StageBoardSlot): HTMLElement | null {
  const { locale } = slot;
  const prefix = archived ? 'openspec-archived-more' : 'openspec-more';
  if (page.more === 'loading') return loadingBlock(locale);
  if (typeof page.more === 'object') return failedBlock(`${prefix}-failed`, `${prefix}-retry`, () => slot.stage.more(archived), locale);
  if (page.next === null) return null;
  const box = el('div', 'ap-os-more');
  button(box, prefix, say('showMore', locale), () => slot.stage.more(archived), 'ghost');
  return box;
}

const groupHeading = (stage: StageOrUnknown, count: number | null, more: boolean, locale: InterfaceLanguage) =>
  count === null ? stageWord(stage, locale) : `${stageWord(stage, locale)} · ${count}${more ? '+' : ''}`;

function stageGroups(page: ListPage, slot: StageBoardSlot): HTMLElement {
  const { locale, stage } = slot;
  const archived = stage.archived?.state === 'ready' ? stage.archived.value : null;
  const groups = groupByStage([...page.changes, ...(archived?.changes ?? [])], archived !== null);
  const list = testid(el('div', 'ap-os-stages'), 'openspec-stages');
  const more = continuation(page, false, slot);
  for (const group of groups) {
    if (group.stage === 'archived') {
      // The active list's continuation follows its last stage, before Archived.
      if (more) list.append(more);
      list.append(archivedGroup(group.changes, slot));
      continue;
    }
    // An empty stage takes no room at all.
    if (!group.changes.length) continue;
    const box = testid(el('section', 'ap-pgroup ap-pgroup-box'), `openspec-stage-${group.stage}`);
    box.append(el('h3', 'ap-pgroup-h', groupHeading(group.stage, group.count, page.next !== null, locale)), rowsList(group.changes, slot, group.stage));
    list.append(box);
  }
  return list;
}

/** Archived is closed and unread until the reader opens it; then it is read once and keeps its rows. */
function archivedGroup(changes: ChangeSummary[], slot: StageBoardSlot): HTMLElement {
  const { locale, stage, scope } = slot;
  const key = scopeKey(scope);
  const read = stage.archived;
  const page = read?.state === 'ready' ? read.value : null;
  const box = testid(el('section', 'ap-pgroup ap-pgroup-box'), 'openspec-stage-archived');
  const fold = el('details', 'ap-fold ap-os-archived');
  fold.open = read !== null && !archivedClosed.has(key);
  const summary = testid(el('summary', 'ap-pgroup-h'), 'openspec-archived-toggle');
  summary.append(icon('chevron-down'), el('span', '', groupHeading('archived', page ? changes.length : null, page?.next != null, locale)));
  fold.append(summary);
  fold.addEventListener('toggle', () => {
    if (!fold.open) { archivedClosed.add(key); return; }
    archivedClosed.delete(key);
    if (stage.archived === null) stage.openArchived();
  });
  if (read?.state === 'loading') fold.append(loadingBlock(locale));
  else if (read?.state === 'failed') fold.append(failedBlock('openspec-archived-failed', 'openspec-archived-retry', slot.calls.refreshList, locale));
  else if (page) {
    // The archive is its own listing: its count is qualified here, by the same rules as the route line's.
    const notRead = unreadFiles(page.changes.flatMap(c => c.gaps));
    const incomplete = listCutShort(page);
    if (notRead > 0 || incomplete) {
      const note = testid(el('p', 'ap-meta ap-os-archived-note'), 'openspec-archived-note');
      if (notRead > 0) note.append(el('span', '', say('someNotRead', locale, { n: notRead })));
      if (incomplete) note.append(el('span', '', say('mayBeIncomplete', locale)));
      markLineStarts(note);
      fold.append(note);
    }
    if (changes.length) fold.append(rowsList(changes, slot, 'archived'));
    const more = continuation(page, true, slot);
    if (more) fold.append(more);
  }
  box.append(fold);
  return box;
}

function scopeKindWord(kind: ScopeOption['kind'], locale: InterfaceLanguage) {
  return say(kind === 'project' ? 'scopeProject' : kind === 'worktree' ? 'scopeWorktree' : 'scopeRepo', locale);
}
const optionText = (option: Pick<ScopeOption, 'kind' | 'label'>, locale: InterfaceLanguage) => `${labelFor(option.label).text} · ${scopeKindWord(option.kind, locale)}`;

/** The board's scope choice: the host's listed folders and the registered repositories, each labelled by its kind. */
function scopeChoice(scope: ScopeFacts, locale: InterfaceLanguage): HTMLElement {
  const holder = testid(el('div', 'ap-picker ap-os-scope'), 'openspec-scope');
  const options = scope.options ?? [];
  const current = options.find(o => o.directory === scope.directory && o.store === scope.store) ?? null;
  // A repository chosen while its list is read again is not among the options yet: its name stands in.
  const shown = current ? optionText(current, locale) : scope.label ? optionText({ kind: scope.store !== null ? 'repository' : 'worktree', label: scope.label }, locale) : '';
  mountSelect(holder, {
    label: say('scopeLabel', locale), value: current?.id ?? null, placeholder: shown,
    options: options.map((o): SelectOption => ({ id: o.id, label: optionText(o, locale) })),
    onChange: id => { const option = options.find(o => o.id === id); if (option) scope.choose(option); },
  });
  const trigger = holder.querySelector<HTMLButtonElement>('.oc-sdk-trigger');
  if (trigger) {
    trigger.removeAttribute('aria-labelledby');
    trigger.setAttribute('aria-label', `${say('scopeLabel', locale)}${reasonJoin(locale)}${shown}`);
    trigger.title = shown;
  }
  return holder;
}

function scopeLine(scope: ScopeFacts, locale: InterfaceLanguage) {
  const text = scope.store !== null ? say('repoLine', locale, { id: labelFor(scope.store).text }) : say('worktreeLine', locale, { name: labelFor(scope.label).text });
  return testid(el('p', 'ap-note ap-os-scope-line', text), 'openspec-scope-line');
}

function stateLine(id: string, text: string) {
  const line = testid(el('p', 'ap-note ap-os-state', text), id);
  line.setAttribute('role', 'status');
  return line;
}

function renderStageBoard(slot: StageBoardSlot): HTMLElement {
  const { locale, stage, scope, placement } = slot;
  const box = testid(el('section', 'ap-os-stage'), 'openspec-stage-board');
  box.dataset.placement = placement;
  // The return and the heading; on the rail the temporary panel paints both.
  if (placement !== 'rail') {
    button(box, 'openspec-back', say('backToPlans', locale), slot.calls.back, 'ghost');
    const heading = testid(el('h2', 'ap-h ap-os-heading', say('heading', locale)), 'openspec-stage-heading');
    heading.tabIndex = -1;
    box.append(heading);
  }
  // What it is scoped to: the worktree on the rail, the reader's choice on the board.
  if (placement === 'rail') { if (scope.label) box.append(scopeLine(scope, locale)); }
  else {
    box.append(scopeChoice(scope, locale));
    if (scope.store !== null) box.append(scopeLine(scope, locale));
  }
  if (scope.unavailable) {
    box.append(stateLine('openspec-unavailable', say(scope.unavailable === 'removed' ? 'worktreeGone' : 'notKnownWorktree', locale)));
    return box;
  }
  // The one row of Explore and Propose, then the route line.
  if (slot.drafts) box.append(slot.drafts);
  const read = stage.active;
  const key = JSON.stringify(['stage', scope.directory, scope.store]);
  settleRefresh('stage', key, read, locale, slot.calls);
  const refreshing = pendingRefresh.get('stage')?.key === key;
  if (read.state === 'ready') lastRoute.set(key, stageRoute(read));
  const facts = read.state === 'ready' || (read.state === 'failed' && refreshFailed.has(key)) || (read.state === 'loading' && refreshing) ? lastRoute.get(key) : undefined;
  // The stage board's Refresh reads the list again, even with a change open beside it. A reread that failed keeps the
  // line, says so in place and keeps Refresh as the retry; only a list never read shows the failure on its own.
  if (facts) box.append(routeLine('stage', key, facts, locale, slot.calls.refreshList, read.state === 'loading', read.state === 'failed'));
  if (stage.returned) box.append(stateLine('openspec-returned', say(stage.returned.reason === 'conflict' ? 'returnedConflict' : 'returnedFailed', locale)));
  if (read.state === 'loading') { box.append(loadingBlock(locale)); return box; }
  if (read.state === 'failed' && facts) return box;
  if (read.state === 'failed' || read.value.reply.root.state === 'openspec-folder-unusable') {
    box.append(failedBlock('openspec-failed', 'openspec-retry', slot.calls.refreshList, locale));
    return box;
  }
  const page = read.value;
  if (page.reply.root.state === 'no-openspec-folder') { box.append(stateLine('openspec-empty', say('noFolder', locale))); return box; }
  if (!page.changes.length && page.next === null) box.append(stateLine('openspec-empty', say('noChanges', locale)));
  box.append(stageGroups(page, slot));
  return box;
}

// ---------------------------------------------------------------------------------------------
// The change header
// ---------------------------------------------------------------------------------------------

/** The chooser's changes: in stage order, then the stage not known; each option's stage is its hint, with no group headings. */
export function chooserOptions(stage: StageReading, locale: InterfaceLanguage): { options: SelectOption[]; changes: ChangeSummary[] } {
  const active = stage.active.state === 'ready' ? stage.active.value.changes : [];
  const archived = stage.archived?.state === 'ready' ? stage.archived.value.changes : [];
  const changes = groupByStage([...active, ...archived], true).flatMap(g => g.changes);
  return { changes, options: changes.map(c => ({ id: identityId(c.identity), label: changeLabel(c.identity).text, hint: stageWord(c.stage, locale) })) };
}

function changeChooser(slot: ChangeHeaderSlot, current: StageOrUnknown): HTMLElement | null {
  const { locale, change } = slot;
  const { options, changes } = chooserOptions(slot.stage, locale);
  const id = identityId(change.identity);
  if (!options.some(o => o.id === id)) return null;
  const holder = testid(el('div', 'ap-picker ap-title-picker ap-plan-picker ap-os-chooser'), 'openspec-chooser');
  mountSelect(holder, {
    label: '', value: id, options,
    onChange: next => { const chosen = changes.find(c => identityId(c.identity) === next); if (chosen) slot.calls.chooseChange(chosen.identity); },
  });
  const trigger = holder.querySelector<HTMLButtonElement>('.oc-sdk-trigger');
  if (trigger) {
    trigger.removeAttribute('aria-labelledby');
    trigger.setAttribute('aria-label', say('chooserName', locale, { name: fullLabel(change.identity), stage: stageWord(current, locale) }));
    trigger.title = fullLabel(change.identity);
  }
  return holder;
}

function renderChangeHeader(slot: ChangeHeaderSlot): HTMLElement {
  const { locale, change, placement, stage } = slot;
  const head = testid(el('header', 'ap-plan-head ap-os-change-head'), 'openspec-change-header');
  head.dataset.placement = placement;
  if (placement === 'board-narrow') button(head, 'openspec-back', say('backToPlans', locale), slot.calls.back, 'ghost');
  const id = identityId(change.identity);
  const ready = change.change.state === 'ready' ? change.change.value : null;
  // While the change is read again, its stage and counts are its row's.
  const listed = [...(stage.active.state === 'ready' ? stage.active.value.changes : []), ...(stage.archived?.state === 'ready' ? stage.archived.value.changes : [])]
    .find(c => identityId(c.identity) === id) ?? null;
  const counted: Counted | null = ready
    ? { identity: change.identity, stage: ready.reading.stage, artifacts: ready.reading.artifactCounts, tasks: ready.reading.taskCounts, gaps: ready.reading.gaps }
    : listed;
  const current: StageOrUnknown = counted?.stage ?? 'unknown';

  const top = el('div', 'ap-plan-top');
  const lead = el('div', 'ap-plan-lead');
  // On the rail the panel's heading is the second level.
  const title = testid(el(placement === 'rail' ? 'h3' : 'h2', 'ap-plan-title', changeLabel(change.identity).text), 'openspec-change-name');
  title.tabIndex = -1;
  title.title = fullLabel(change.identity);
  lead.append(title);
  // No chooser beside the stage board; elsewhere the name is the chooser, and the heading stays for assistive technology.
  const chooser = slot.chooser ? changeChooser(slot, current) : null;
  if (chooser) { title.classList.add('ap-sr'); lead.append(chooser); }
  top.append(lead);
  if (counted) {
    const status = testid(el('div', 'ap-plan-status-line ap-os-status'), 'openspec-change-status');
    const chip = testid(el('span', 'ap-plan-status', stageWord(current, locale)), 'openspec-stage-chip');
    chip.dataset.status = STAGE_PILL[current];
    status.append(chip, el('span', 'ap-sr', listJoin(locale)), testid(countsBox(countParts(counted, locale, false), 'ap-os-counts'), 'openspec-change-counts'));
    top.append(status);
  }
  head.append(top);
  if (placement !== 'rail') head.append(scopeLine(slot.scope, locale));

  const key = JSON.stringify(['change', slot.scope.directory, slot.scope.store, id]);
  settleRefresh('change', key, change.change, locale, slot.calls);
  const refreshing = pendingRefresh.get('change')?.key === key;
  if (change.change.state === 'ready') {
    const reading = change.change.value.reading;
    const gaps = reading.gaps.map(g => ({ ...g, file: g.file ? changePath(g.file, change.identity) : undefined }));
    const unreadTaskFiles = reading.taskFiles.filter(f => f.state === 'not-read').map(f => f.file);
    lastRoute.set(key, { route: change.change.value.route, reasons: change.change.value.completeness.reasons, at: change.change.at, notRead: unreadFiles(gaps, unreadTaskFiles), incomplete: cutShort(change.change.value.completeness) });
  }
  const failed = change.change.state === 'failed';
  const facts = change.change.state === 'ready' || (failed && refreshFailed.has(key)) || (change.change.state === 'loading' && refreshing) ? lastRoute.get(key) : undefined;
  if (facts || failed) head.append(routeLine('change', key, facts ?? null, locale, slot.calls.refresh, change.change.state === 'loading', failed));
  if (slot.actions) head.append(slot.actions);
  if (change.change.state === 'loading') head.append(loadingBlock(locale));
  return head;
}

// ---------------------------------------------------------------------------------------------
// Stylesheet text: stage rows are the plan list's rows as buttons; each count keeps its unit on one line.
// ---------------------------------------------------------------------------------------------

const coarse = (prefix: string) => `${prefix} .ap-openspec button.ap-os-row{min-height:44px}`;
export const BOARD_VIEW_CSS = `
.ap-os-stage,.ap-os-change-head{display:flex;flex-direction:column;gap:10px;min-width:0}
.ap-os-change-head{gap:6px}
.ap-os-stage>.ap-os-heading{margin:0;font-size:15px;text-transform:none;letter-spacing:0;color:var(--oc-fg)}
.ap-os-stage>p,.ap-os-change-head>p{margin:0}
.ap-os-stages{display:flex;flex-direction:column;gap:8px;min-width:0}
.ap-os-stages .ap-pgroup+.ap-pgroup{margin-top:0}
.ap-os-stages h3.ap-pgroup-h{margin:0}
.ap-os-stages ul.ap-pgroup-rows{margin:0;padding:0;list-style:none}
.ap-openspec button.ap-os-row{display:flex;flex-wrap:wrap;align-items:center;column-gap:9px;row-gap:0;box-sizing:border-box;width:calc(100% + 12px);min-height:32px;margin:0 -6px;padding:4px 6px;border:0;border-radius:6px;background:none;font:inherit;color:inherit;text-align:start;cursor:pointer}
.ap-openspec button.ap-os-row:hover{background:var(--oc-hover)}
.ap-openspec button.ap-os-row:focus-visible{outline:2px solid var(--oc-focus);outline-offset:-2px}
.ap-openspec button.ap-os-row[aria-current="true"]{background:var(--oc-selection,var(--oc-hover));color:var(--oc-selection-fg,inherit)}
.ap-openspec button.ap-os-row[aria-current="true"] .ap-trow-meta{color:inherit;opacity:.75}
.ap-openspec .ap-trow-meta.ap-meta{column-gap:16px}
.ap-openspec .ap-meta>.ap-os-count{white-space:nowrap}
.ap-openspec .ap-meta>.ap-os-count-file{min-width:0;white-space:normal;overflow-wrap:anywhere}
.ap-openspec .ap-os-counts{display:inline-flex;flex-wrap:wrap;column-gap:16px;color:var(--oc-fg);font-size:13px;font-variant-numeric:tabular-nums}
.ap-openspec .ap-os-route-text{overflow-wrap:anywhere}
.ap-openspec .ap-os-route-failed{color:var(--oc-error-text,inherit)}
.ap-openspec .ap-os-scope{max-width:100%}
.ap-openspec .ap-os-scope .oc-sdk-select{width:auto;max-width:100%}
.ap-openspec .ap-os-scope .oc-sdk-trigger{max-width:100%}
.ap-openspec .ap-os-scope .oc-sdk-trigger-value{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ap-openspec .ap-os-archived>summary{color:var(--oc-muted)}
.ap-openspec .ap-os-archived-note{margin:2px 0 4px}
.ap-openspec .ap-os-state{display:flex;flex-direction:column;align-items:flex-start;gap:6px;margin:0}
@media(forced-colors:active){.ap-openspec button.ap-os-row:focus-visible{outline-color:Highlight}.ap-openspec button.ap-os-row[aria-current="true"]{outline:2px solid Highlight;outline-offset:-2px}.ap-openspec .ap-plan-status{border:1px solid CanvasText}}
@media(pointer:coarse){${coarse(`html:not([${PHONE_LAYOUT_HOOKS.pointer}="fine"])`)}}
${coarse(`html[${PHONE_LAYOUT_HOOKS.pointer}="coarse"]`)}
`;

/**
 * The reading ended or was retired (closed, another folder, account or session): what this module held of it goes, so a
 * reading opened later never shows an old route line, announces an old Refresh, or keeps Archived closed for it.
 */
function retire(): void {
  pendingRefresh.clear();
  lastRoute.clear();
  refreshFailed.clear();
  archivedClosed.clear();
}

export const boardView: BoardViewModule = { renderStageBoard, renderChangeHeader, retire };
