// Slot: the changes as rows of Project plans, the header of an open one and its route line. Its words, its stylesheet text and
// its renderers are this module's own; it reads only the slots the reader hands it and calls only their callbacks.
import {
  INCOMPLETE_REASONS, ROUTE_REASONS, isPlainVersion, isVersionCheckFailure,
  type ChangeIdentity, type ChangeSummary, type Completeness, type Gap, type ReasonCode, type RouteInfo, type RouteReason, type StageOrUnknown, type VersionCheckFailure,
} from '../../shared/openspec.ts';
import { button, el, markLineStarts, testid } from './components.ts';
import { recovers } from './focus-handoff.ts';
import { loadingBlock } from './notices.ts';
import { readingSwitch } from './plan-header.ts';
import type { InterfaceLanguage } from './i18n.ts';
import { TOOL_NAMES } from './planning-tools.ts';
import { psay, sentences } from './project-plans-copy.ts';
import type { PlanRow, ToolSection } from './project-plans-list.ts';
import { linkButton, note, planHead, readingTime } from './project-plans-parts.ts';
import { openSpecRecovery, READ_AGAIN } from './openspec-recovery.ts';
import { artifactProgress, groupByStage, labelFor, taskProgress, uncheckedTasks, type Label } from './openspec.ts';
import type { BoardViewModule, ChangeHeaderSlot, ChangeReading, ChangesSlot, ListPage, OpenSpecCalls, Read, StageReading } from './openspec-shell.ts';

// ---------------------------------------------------------------------------------------------
// Words: the approved table in English, Russian and Simplified Chinese. Literal names (openspec, change names,
// file paths, repository ids) are put in by value and never translated.
// ---------------------------------------------------------------------------------------------

const t = (en: string, ru: string, zh: string) => ({ en, ru, 'zh-CN': zh });
export const boardViewStrings = {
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
  noActive: t('No active changes.', 'Активных изменений нет.', '没有进行中的变更。'),
  noArchived: t('No archived changes.', 'Архивных изменений нет.', '没有已归档的变更。'),
  fileNotRead: t('{path} not read', '{path} не прочитан', '{path} 未读取'),
  schemaNotKnown: t('its schema could not be read', 'не удалось прочитать схему', '无法读取其架构'),
  noChanges: t('This folder uses OpenSpec but has no changes yet.', 'В этой папке есть OpenSpec, но изменений пока нет.', '此文件夹使用 OpenSpec，但还没有变更。'),
  readFailed: t('OpenSpec changes could not be read.', 'Не удалось прочитать изменения OpenSpec.', '无法读取 OpenSpec 变更。'),
  tryAgain: t('Try again', 'Повторить', '重试'),
  byCommand: t('Read by openspec {v}', 'Прочитано командой openspec {v}', '由 openspec {v} 读取'),
  byFiles: t('Files read directly, standard layout only', 'Файлы прочитаны напрямую, только стандартная структура', '已直接读取文件，仅限标准结构'),
  whyNotFound: t('openspec was not found', 'openspec не найден', '未找到 openspec'),
  whyForm: t('this way of installing openspec is not supported', 'такой способ установки openspec не поддерживается', '不支持这种 openspec 安装方式'),
  whyVersion: t('openspec {v} is not supported yet', 'openspec {v} пока не поддерживается', '暂不支持 openspec {v}'),
  whyVersionUnknown: t('this openspec version is not supported', 'эта версия openspec не поддерживается', '不支持此 openspec 版本'),
  whyVersionMismatchUnknown: t('openspec and its package give different version numbers', 'openspec и его пакет указывают разные версии', 'openspec 报告的版本与安装包中的版本不一致'),
  whyFolder: t('openspec cannot be used for this folder', 'openspec нельзя использовать для этой папки', '无法对此文件夹使用 openspec'),
  whyFailed: t('openspec stopped with an error', 'openspec завершился с ошибкой', 'openspec 运行出错'),
  whyNotStarted: t('openspec was not started because of a file it would read', 'openspec не запускался из-за файла, который он стал бы читать', '由于 openspec 会读取的某个文件，未启动 openspec'),
  whyVersionFailed: t('the openspec version check failed', 'не удалось проверить версию openspec', 'openspec 版本检查失败'),
  whyVersionTimedOut: t('the openspec version check timed out', 'истекло время ожидания проверки версии openspec', 'openspec 版本检查超时'),
  whyVersionOverflow: t('the openspec version check returned too much data', 'проверка версии openspec вернула слишком много данных', 'openspec 版本检查返回的数据过多'),
  whyVersionReply: t('the openspec version check returned an unreadable reply', 'не удалось прочитать ответ проверки версии openspec', '无法读取 openspec 版本检查的结果'),
  readingIncomplete: t('the reading is incomplete', 'данные прочитаны не полностью', '读取结果不完整'),
  someNotRead: t('files not read: {n}', 'не прочитано файлов: {n}', '{n} 个文件未读取'),
  mayBeIncomplete: t('the list may be incomplete', 'список может быть неполным', '列表可能不完整'),
  refreshed: READ_AGAIN,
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
 * A reply that never tried the command gives the files sentence alone. An untested release has wording with
 * and without the validated version number; a mismatch never shows a number.
 */
export const ROUTE_REASON_WORDS: Record<RouteReason, Key | null> = {
  'command-not-found': 'whyNotFound',
  'command-disabled': null,
  'form-not-supported': 'whyForm',
  'version-not-plain': 'whyForm',
  'version-not-tested': 'whyVersion',
  'version-mismatch': 'whyVersionMismatchUnknown',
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
  if (route.kind === 'command') {
    // Its own failure comes first: the files read in its place can add their own reasons. Without one it never started,
    // because a file it would read was refused, or its name is one the command never receives.
    const why = reasons.some(r => isVersionCheckFailure(r) || r === 'request-timed-out') ? 'whyFailed' : reasons.some(r => FILE_REASONS.includes(r)) ? 'whyNotStarted' : null;
    return why === null ? files : `${files}${reasonJoin(locale)}${say(why, locale)}`;
  }
  if (route.reason === 'version-check-failed') {
    const cause = reasons.find(isVersionCheckFailure);
    return `${files}${reasonJoin(locale)}${say(cause ? VERSION_FAILURE_WORDS[cause] : 'whyVersionFailed', locale)}`;
  }
  let word = route.reason !== null && (ROUTE_REASONS as readonly string[]).includes(route.reason) ? ROUTE_REASON_WORDS[route.reason] : null;
  const version = isPlainVersion(route.version) ? route.version : null;
  if (version === null && word === 'whyVersion') word = 'whyVersionUnknown';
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

// Refresh keeps focus: its hook stays the same through the reload, so the frame puts focus back on it. The result is
// announced once, through the frame's own status line.
/** A Refresh the reader asked for, with the reading it was asked on; another reading drops it unannounced. */
let pendingRefresh: { since: number; key: string } | null = null;
/**
 * The last line painted per scope, shown again only while a Refresh the reader asked for is being read, or after that
 * Refresh failed. Memory only.
 */
const lastRoute = new Map<string, RouteFacts>();
/** Readings whose Refresh failed, until they are read again: their line stays with the failure in place. */
const refreshFailed = new Set<string>();
/** After a Refresh, once: the reading came back, or it failed. */
function settleRefresh(key: string, read: Read<unknown>, locale: InterfaceLanguage, calls: OpenSpecCalls) {
  if (read.state === 'ready') refreshFailed.delete(key);
  const pending = pendingRefresh;
  if (pending === null) return;
  if (pending.key !== key) { pendingRefresh = null; return; }
  if (read.state === 'loading' || (read.state === 'ready' && read.at < pending.since)) return;
  pendingRefresh = null;
  if (read.state === 'failed') refreshFailed.add(key);
  calls.announce(say(read.state === 'ready' ? 'refreshed' : 'returnedFailed', locale));
}

/**
 * The route line. After a reread that failed it keeps the last reading's facts, says in place that the reading failed,
 * and keeps Refresh as the retry, so focus stays on it.
 */
function routeLine(key: string, facts: RouteFacts | null, locale: InterfaceLanguage, refresh: () => void, busy: boolean, failed: boolean, all: HTMLElement | null) {
  const line = testid(el('div', 'ap-meta ap-tp-reading'), 'openspec-change-route');
  if (facts) line.append(testid(el('span', 'ap-os-route-text', routeSentence(facts.route, locale, facts.reasons)), 'openspec-change-route-text'));
  if (failed) line.append(testid(el('span', 'ap-os-route-failed', say('returnedFailed', locale)), 'openspec-change-route-failed'));
  if (facts && facts.notRead > 0) line.append(el('span', '', say('someNotRead', locale, { n: facts.notRead })));
  if (facts?.route.reason === 'version-check-failed') line.append(el('span', '', say('readingIncomplete', locale)));
  else if (facts?.incomplete) line.append(el('span', '', say('mayBeIncomplete', locale)));
  if (facts) line.append(readingTime(facts.at, locale));
  if (facts || failed) line.append(linkButton('openspec-change-refresh', psay('refresh', locale), () => { pendingRefresh = { since: Date.now(), key }; refresh(); }, busy));
  if (all) line.append(all);
  markLineStarts(line);
  return line;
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
// The changes in the list of project plans
// ---------------------------------------------------------------------------------------------

/** A change's row: its stage as the one word, and its tasks as the count. What is not known of them is said, never counted. */
function rowOf(change: Counted, locale: InterfaceLanguage): PlanRow {
  const label = changeLabel(change.identity), tasks = taskProgress(change.tasks);
  return {
    key: identityId(change.identity), title: label.text, ...(label.shortened ? { full: fullLabel(change.identity) } : {}), word: stageWord(change.stage, locale),
    ...(tasks.kind === 'counted' && tasks.total > 0 ? { count: { done: tasks.checked, total: tasks.total } } : { count: null, noCount: countParts(change, locale, true).slice(1).map(part => part.text).join(listJoin(locale)) }),
  };
}
/** The open change's row: as it was read, else as the list has it. */
function changeRow(change: ChangeReading, stage: StageReading, locale: InterfaceLanguage): PlanRow {
  const counted = countedOf(change, stage);
  return counted ? rowOf(counted, locale) : { key: identityId(change.identity), title: changeLabel(change.identity).text, full: fullLabel(change.identity), word: null, count: null };
}

const shownPage = (stage: StageReading, archived: boolean): ListPage | null => {
  const read = archived ? stage.archived : stage.active, held = archived ? stage.held.archived : stage.held.active;
  return read === null ? null : read.state === 'ready' ? read.value : held?.value ?? null;
};
/** A continuation of one list: Show more, its reading, or its failure with a retry. */
function continuation(page: ListPage, archived: boolean, busy: boolean, slot: ChangesSlot): HTMLElement | null {
  const { locale } = slot, prefix = archived ? 'openspec-archived-more' : 'openspec-more', more = () => slot.stage.more(archived);
  // A page that is read again starts anew: its continuation is not offered meanwhile.
  if (busy || page.next === null) return null;
  if (page.more === 'loading') return loadingBlock(locale);
  const box = el('div', 'ap-os-more');
  if (typeof page.more === 'object') {
    testid(box, `${prefix}-failed`);
    box.append(note(`${prefix}-why`, say('readFailed', locale)));
    recovers(button(box, `${prefix}-retry`, say('tryAgain', locale), more, 'outline'), openSpecRecovery('[data-testid="tool-plans-list"] [data-testid="state-loading"]', ...(archived ? ['tool-plans-fold-toggle-openspec'] : [])));
  } else button(box, prefix, say('showMore', locale), more, 'ghost');
  return box;
}
/** What is not whole about a page: files that were not read, and a list that was cut short. */
function pageNotes(page: ListPage, id: string, locale: InterfaceLanguage): HTMLElement[] {
  const notRead = unreadFiles(page.changes.flatMap(c => c.gaps));
  const parts = [notRead > 0 ? say('someNotRead', locale, { n: notRead }) : '', page.reply.route.reason === 'version-check-failed' ? say('readingIncomplete', locale) : listCutShort(page) ? say('mayBeIncomplete', locale) : ''].filter(Boolean);
  if (!parts.length) return [];
  const line = el('p', 'ap-meta ap-os-notes');
  line.append(...parts.map(part => el('span', '', part)));
  markLineStarts(line);
  return [testid(line, id)];
}

function changesSection(slot: ChangesSlot): ToolSection {
  const { locale, stage } = slot, read = stage.active, page = shownPage(stage, false), busy = read.state === 'loading';
  const at = read.state === 'ready' ? read.at : stage.held.active?.at ?? 0;
  const notes = [
    ...(stage.returned ? [note('openspec-returned', say(stage.returned.reason === 'conflict' ? 'returnedConflict' : 'returnedFailed', locale))] : []),
    ...(read.state === 'failed' ? [note('openspec-failed', say('readFailed', locale))] : []),
  ];
  const base = { tool: 'openspec' as const, busy, at: page ? at : 0, how: null, notes, rows: [], empty: null, fold: null };
  if (!page) return { ...base, state: read.state === 'failed' ? 'failed' : 'reading' };
  if (page.reply.root.state === 'openspec-folder-unusable') return { ...base, state: 'failed', notes: [...notes, note('openspec-failed', say('readFailed', locale))] };
  if (page.reply.root.state === 'no-openspec-folder') return { ...base, state: 'none', empty: psay('noneOf', locale, { tool: TOOL_NAMES.openspec }) };
  // Stage order: what is planned first, what is complete last. The archive is a listing of its own, folded at the end.
  const rowsOf = (from: ListPage, archived: boolean) => groupByStage([...from.changes], archived).filter(group => (group.stage === 'archived') === archived).flatMap(group => group.changes).map(change => rowOf(change, locale));
  const rows = rowsOf(page, false), over = shownPage(stage, true), archive = stage.archived;
  return {
    ...base, state: 'read', how: routeSentence(page.reply.route, locale, page.reply.completeness.reasons), rows, openEnded: page.next !== null,
    // The command's own reading goes without saying; files read in its place, and why, do not.
    notes: [...notes, ...(page.reply.route.kind === 'command' && !page.reply.route.limitedToDefaultSchema && page.reply.route.version !== null ? [] : [testid(el('p', 'ap-note', sentences([routeSentence(page.reply.route, locale, page.reply.completeness.reasons)], locale)), 'openspec-route')]), ...pageNotes(page, 'openspec-notes', locale)],
    empty: rows.length || page.next !== null ? null : say(over?.changes.length ? 'noActive' : 'noChanges', locale),
    more: continuation(page, false, busy, slot), actions: slot.drafts(),
    fold: {
      label: stageWord('archived', locale), read: over !== null, busy: archive?.state === 'loading', rows: over ? rowsOf(over, true) : [], openEnded: over?.next != null,
      notes: [...(archive?.state === 'failed' ? [note('openspec-archived-failed', say('readFailed', locale))] : []), ...(over ? pageNotes(over, 'openspec-archived-note', locale) : [])],
      empty: over && over.reply.completeness.complete ? say('noArchived', locale) : null, more: over && continuation(over, true, archive?.state === 'loading', slot),
    },
  };
}

// ---------------------------------------------------------------------------------------------
// The change header
// ---------------------------------------------------------------------------------------------

/** The change's stage and counts: as it was read, and while it is read again its row's. */
function countedOf(change: ChangeReading, stage: StageReading): Counted | null {
  if (change.change.state === 'ready') { const { reading } = change.change.value; return { identity: change.identity, stage: reading.stage, artifacts: reading.artifactCounts, tasks: reading.taskCounts, gaps: reading.gaps }; }
  const id = identityId(change.identity);
  return [shownPage(stage, false), shownPage(stage, true)].flatMap(page => page?.changes ?? []).find(at => identityId(at.identity) === id) ?? null;
}

function renderChangeHeader(slot: ChangeHeaderSlot): HTMLElement {
  const { locale, change, frame } = slot, counted = countedOf(change, slot.stage), current: StageOrUnknown = counted?.stage ?? 'unknown', full = fullLabel(change.identity);
  const head = planHead({
    id: 'openspec-change-header', frame, title: { id: 'openspec-change-name', text: changeLabel(change.identity).text, full },
    chip: counted && { id: 'openspec-stage-chip', word: stageWord(current, locale), status: STAGE_PILL[current] },
    counts: counted && testid(countsBox(countParts(counted, locale, false), 'ap-os-counts'), 'openspec-change-counts'),
    end: slot.fromPlan ? readingSwitch({ shown: 'other', change: full, plan: slot.calls.backToPlan, other: () => {} }, locale) : null,
  }, locale);

  const key = JSON.stringify([slot.scope.directory, slot.scope.store, identityId(change.identity)]);
  settleRefresh(key, change.change, locale, slot.calls);
  if (change.change.state === 'ready') {
    const reading = change.change.value.reading;
    const gaps = reading.gaps.map(g => ({ ...g, file: g.file ? changePath(g.file, change.identity) : undefined }));
    const unreadTaskFiles = reading.taskFiles.filter(f => f.state === 'not-read').map(f => f.file);
    lastRoute.set(key, { route: change.change.value.route, reasons: change.change.value.completeness.reasons, at: change.change.at, notRead: unreadFiles(gaps, unreadTaskFiles), incomplete: cutShort(change.change.value.completeness) });
  }
  const failed = change.change.state === 'failed';
  const facts = change.change.state === 'ready' || (failed && refreshFailed.has(key)) || (change.change.state === 'loading' && pendingRefresh?.key === key) ? lastRoute.get(key) : undefined;
  if (facts || failed || frame.all) head.append(routeLine(key, facts ?? null, locale, slot.calls.refresh, change.change.state === 'loading', failed, frame.all));
  if (slot.actions) head.append(slot.actions);
  if (change.change.state === 'loading') head.append(loadingBlock(locale));
  return head;
}

// ---------------------------------------------------------------------------------------------
// Stylesheet text: each count keeps its unit on one line.
// ---------------------------------------------------------------------------------------------

export const BOARD_VIEW_CSS = `
.ap-tool-plans .ap-os-notes{margin:0}
.ap-os-more{display:flex;flex-direction:column;align-items:flex-start;gap:6px;min-width:0}
.ap-os-more>p{margin:0}
.ap-openspec .ap-meta>.ap-os-count{white-space:nowrap}
.ap-openspec .ap-meta>.ap-os-count-file{min-width:0;white-space:normal;overflow-wrap:anywhere}
.ap-openspec .ap-os-counts{display:inline-flex;flex-wrap:wrap;column-gap:16px;color:var(--oc-fg);font-size:13px;font-variant-numeric:tabular-nums}
.ap-openspec .ap-os-route-text{overflow-wrap:anywhere}
.ap-openspec .ap-os-route-failed{color:var(--oc-error-text,inherit)}
`;

/**
 * The reading ended or was retired (closed, another folder, account or session): what this module held of it goes, so a
 * reading opened later never shows an old route line or announces an old Refresh.
 */
function retire(): void { pendingRefresh = null; lastRoute.clear(); refreshFailed.clear(); }

export const boardView: BoardViewModule = { listFailed: locale => say('readFailed', locale), changesSection, changeRow, renderChangeHeader, retire };
