// The words of the Beads views in English, Russian and Simplified Chinese. bd's own literal words (titles, ids, a
// project's own state names, assignees) are put in by value and never translated.
import { BEADS_LIMITS, BEADS_TESTED_RELEASES, withdrawsReadiness, type BeadsReason, type BeadsStore, type BeadsUnknownReason, type BeadsWait } from '../../shared/beads.ts';
import { formatCount } from './format.ts';
import { builtInStatus, nameOf, type BeadsGroup, type BeadsNode, type BeadsTree } from './beads.ts';
import type { InterfaceLanguage } from './i18n.ts';
import type { BeadsFailureReason } from './source.ts';

const t = (en: string, ru: string, zh: string) => ({ en, ru, 'zh-CN': zh });
export const beadsStrings = {
  entry: t('Beads issues', 'Задачи Beads', 'Beads 事项'),
  entryHint: t('Show the Beads issues of this project', 'Показать задачи Beads этого проекта', '显示此项目的 Beads 事项'),
  allEpics: t('All epics', 'Все эпики', '所有史诗'),
  backToPlans: t('Back to plans', 'К планам', '返回计划'),
  choose: t('Choose an epic', 'Выберите эпик', '选择一个史诗'),
  epics: t('Epics', 'Эпики', '史诗'),
  finishedEpics: t('Finished epics', 'Завершённые эпики', '已完成的史诗'),
  noFinished: t('No finished epics.', 'Завершённых эпиков нет.', '没有已完成的史诗。'),
  scopeLabel: t('Show Beads issues of', 'Показать задачи Beads для', '显示 Beads 事项来自'),
  scopeProject: t('project folder', 'папка проекта', '项目文件夹'),
  scopeWorktree: t('worktree', 'рабочее дерево', '工作树'),
  projectLine: t('Project folder {name}', 'Папка проекта {name}', '项目文件夹 {name}'),
  worktreeLine: t('Worktree {name}', 'Рабочее дерево {name}', '工作树 {name}'),
  notKnownWorktree: t('OpenChamber does not list this folder, so its Beads issues are not read.', 'OpenChamber не знает эту папку, поэтому её задачи Beads не читаются.', 'OpenChamber 未列出此文件夹，因此不会读取其 Beads 事项。'),
  worktreeGone: t('This folder is no longer listed by OpenChamber.', 'OpenChamber больше не показывает эту папку.', 'OpenChamber 已不再列出此文件夹。'),
  chooserName: t('Epic {name}. Choose another epic', 'Эпик {name}. Выбрать другой эпик', '史诗 {name}。选择其他史诗'),
  readBy: t('Read by bd {v}', 'Прочитано командой bd {v}', '由 bd {v} 读取'),
  fromMain: t('from the main checkout', 'из основной рабочей копии', '来自主检出目录'),
  fromListed: t('from another project', 'из другого проекта', '来自另一个项目'),
  refresh: t('Refresh', 'Обновить', '刷新'),
  refreshed: t('Beads issues read again', 'Задачи Beads прочитаны заново', '已重新读取 Beads 事项'),
  justNow: t('just now', 'только что', '刚刚'),
  minutesAgo: t('{n} min ago', '{n} мин назад', '{n} 分钟前'),
  countReady: t('{n} ready', 'готово к работе: {n}', '{n} 项可以开始'),
  countDone: t('{d}/{t} done', 'выполнено {d}/{t}', '已完成 {d}/{t}'),
  noChildren: t('no issues yet', 'задач пока нет', '暂无事项'),
  noOpen: t('No open epics.', 'Открытых эпиков нет.', '没有未完成的史诗。'),
  none: t('This project does not use Beads.', 'В этом проекте Beads не используется.', '此项目未使用 Beads。'),
  // An opened epic
  rootGone: t('This epic is no longer in Beads. It was removed or its id was changed.', 'Этого эпика больше нет в Beads: его удалили или сменили его идентификатор.', 'Beads 中已没有此史诗：它已被删除，或其 ID 已更改。'),
  replaced: t('The Beads data of this project was replaced, so the list was read again.', 'Данные Beads этого проекта заменены, поэтому список прочитан заново.', '此项目的 Beads 数据已被替换，因此已重新读取列表。'),
  selectedGone: t('The issue you had open is no longer in this epic.', 'Открытой вами задачи больше нет в этом эпике.', '您打开的事项已不在此史诗中。'),
  // Sections of List
  groupReady: t('Ready', 'Готово к работе', '可以开始'),
  groupProgress: t('In progress', 'В работе', '进行中'),
  groupWaiting: t('Waiting', 'Ждёт', '等待中'),
  groupHeld: t('On hold', 'На паузе', '已搁置'),
  groupUnknown: t('Unknown', 'Неизвестно', '未知'),
  groupOther: t('Not tasks', 'Не задачи', '非任务事项'),
  groupOutside: t('Outside this epic', 'Вне этого эпика', '此史诗之外'),
  groupDone: t('Done', 'Выполнено', '已完成'),
  // States
  heldBlocked: t('Marked as blocked', 'Отмечена как заблокированная', '已标记为受阻'),
  heldHooked: t('Taken by an agent', 'Взята агентом', '已由智能体领取'),
  heldPinned: t('Pinned', 'Закреплена', '已固定'),
  gateHuman: t('Needs a person', 'Нужен человек', '需要人工处理'),
  gateTimer: t('Timer until {date}', 'Таймер до {date}', '计时至 {date}'),
  gateTimerPlain: t('Timer', 'Таймер', '计时器'),
  gateOther: t('Waits for {what}', 'Ждёт: {what}', '等待 {what}'),
  gatePlain: t('Condition', 'Условие', '条件'),
  notTask: t('Not a task', 'Не задача', '非任务'),
  notListed: t('Not found in Beads', 'Нет в Beads', '在 Beads 中未找到'),
  otherProject: t('In another project', 'В другом проекте', '在其他项目中'),
  outside: t('Outside this epic', 'Вне этого эпика', '此史诗之外'),
  // Waits. A wait for children is for the issues in an issue, which may itself be closed.
  waitBlocker: t('Waiting for {name}', 'Ждёт: {name}', '等待：{name}'),
  waitHuman: t('Waiting for a person: {name}', 'Ждёт человека: {name}', '等待人工处理：{name}'),
  waitTimer: t('Waiting for a timer: {name}', 'Ждёт таймер: {name}', '等待计时器：{name}'),
  waitTimerOver: t('Timer is over, bd has not checked it yet: {name}', 'Время вышло, но bd ещё не проверил: {name}', '计时已结束，bd 尚未检查：{name}'),
  waitGate: t('Waiting for a condition: {name}', 'Ждёт условия: {name}', '等待条件：{name}'),
  waitAll: t('Waiting for all issues in {name}', 'Ждёт все задачи внутри: {name}', '等待 {name} 中的全部事项'),
  waitAny: t('Waiting for one of the issues in {name}', 'Ждёт одну из задач внутри: {name}', '等待 {name} 中的任一事项'),
  waitOther: t('Waiting for {name} in another project', 'Ждёт в другом проекте: {name}', '等待其他项目中的 {name}'),
  waitDeferred: t('Deferred until {date}', 'Отложена до {date}', '推迟至 {date}'),
  waitDeferredPlain: t('Deferred', 'Отложена', '已推迟'),
  waitParent: t('Its parent {name} is waiting', 'Её родительская задача «{name}» сама ждёт', '其上级 {name} 正在等待'),
  // A wait an issue has from the one it belongs to: that one is held back, and this one with it. {wait} starts in lower case.
  parentWaits: t('Its parent {name} is {wait}', 'Её родительская задача «{name}» {wait}', '其上级 {name} {wait}'),
  aboveWaits: t('{name} above it is {wait}', 'Задача «{name}» выше по уровню {wait}', '其上级 {name} {wait}'),
  parentWaitsShort: t('Its parent is {wait}', 'Её родительская задача {wait}', '其上级{wait}'),
  holdsParent: t('holds back its parent {name}', 'держит её родительскую задачу «{name}»', '使其上级 {name} 无法开始'),
  holdsAbove: t('holds back {name} above it', 'держит задачу «{name}» выше по уровню', '使其上级 {name} 无法开始'),
  inheritedFrom: t('This comes from {name}, which it belongs to', 'Причина в задаче, куда она входит: {name}', '这源自其上级 {name}'),
  andMore: t('and {n} more', 'и ещё {n}', '另有 {n} 项'),
  // Lines and details
  releasesLine: t('Finishing this releases {list}', 'Освободит: {list}', '完成后可释放：{list}'),
  releasesCount: t('Releases {n}', 'Освободит: {n}', '可释放 {n} 项'),
  inParent: t('In {name}', 'Входит в: {name}', '属于 {name}'),
  sectionWaiting: t('Waiting for', 'Ждёт', '等待'),
  sectionReleases: t('Finishing this releases', 'Освободит', '完成后可释放'),
  sectionAlso: t('Also waiting for this', 'Тоже ждут её', '同样在等待此项'),
  sectionAfter: t('Comes after', 'Идёт после', '排在其后'),
  sectionBefore: t('Comes before', 'Идёт перед', '排在其前'),
  sectionRelated: t('Related', 'Связанные', '相关'),
  noteParent: t('is waiting itself', 'сама ждёт', '自身也在等待'),
  noteOther: t('in another project', 'в другом проекте', '在其他项目中'),
  noteHuman: t('needs a person', 'нужен человек', '需要人工处理'),
  noteTimer: t('timer', 'таймер', '计时器'),
  noteTimerOver: t('timer is over, bd has not checked it yet', 'время вышло, но bd ещё не проверил', '计时已结束，bd 尚未检查'),
  noteCondition: t('condition', 'условие', '条件'),
  linkConditional: t('only if it fails', 'только при неудаче', '仅当其失败时'),
  linkAll: t('all issues in it', 'все задачи внутри', '其中全部事项'),
  linkAny: t('one of the issues in it', 'одна из задач внутри', '其中任一事项'),
  beforeConditional: t('only if this one fails', 'только если эта не получится', '仅当此项失败时'),
  beforeAll: t('waits for all issues in this one', 'ждёт все задачи внутри этой', '等待此项中的全部事项'),
  beforeAny: t('waits for one of the issues in this one', 'ждёт одну из задач внутри этой', '等待此项中的任一事项'),
  factId: t('Id', 'Идентификатор', 'ID'),
  factPartOf: t('Part of', 'Входит в', '属于'),
  factStatus: t('Status in Beads', 'Статус в Beads', 'Beads 状态'),
  factAssignee: t('Assignee in Beads', 'Исполнитель в Beads', 'Beads 负责人'),
  factDeferred: t('Deferred until', 'Отложена до', '推迟至'),
  factPriority: t('Priority', 'Приоритет', '优先级'),
  factType: t('Type', 'Тип', '类型'),
  factLabels: t('Labels', 'Метки', '标签'),
  assignee: t('Beads: {name}', 'Beads: {name}', 'Beads：{name}'),
  why: t('Why', 'Почему', '原因'),
  // The draft of a ready issue. {id} is the only thing put in, and only when `draftId` admits it.
  draftPrompt: t('Draft prompt', 'Черновик запроса', '起草提示词'),
  draftText: t('First read the Beads issue {id} with `bd show {id}`, then work on it.', 'Сначала прочитай задачу Beads {id} командой `bd show {id}`, затем выполни её.', '请先用 `bd show {id}` 阅读 Beads 事项 {id}，然后处理该事项。'),
  noDraftId: t('No draft for this issue: its id is too long or has characters a draft cannot carry.', 'Черновик для этой задачи недоступен: её идентификатор слишком длинный или содержит недопустимые символы.', '此事项不提供草稿：其 ID 过长或包含草稿无法使用的字符。'),
  epicView: t('Epic view', 'Вид эпика', '史诗视图'),
  // Map
  map: t('Beads issue map', 'Карта задач Beads', 'Beads 事项依赖图'),
  fit: t('Show all issues', 'Показать все задачи', '显示全部事项'),
  helpTitle: t('Map help', 'Справка по карте', '依赖图帮助'),
  helpArrows: t('Arrows go from what comes first to what waits for it.', 'Стрелки ведут от того, что делается сначала, к тому, что этого ждёт.', '箭头从先完成的事项指向等待它的事项。'),
  legendConditional: t('only if it fails', 'только при неудаче', '仅当失败时'),
  legendChildren: t('waits for the issues in it', 'ждёт задачи внутри', '等待其中的事项'),
  legend: t('Arrow styles', 'Виды стрелок', '箭头样式'),
  description: t('Use the arrow keys to move between issues, Enter to open one and Escape to close it.', 'Клавиши со стрелками перемещают между задачами, Enter открывает задачу, Escape закрывает её.', '使用方向键在事项间移动，按 Enter 打开，按 Escape 关闭。'),
  focused: t('Moved to what can be worked on now.', 'Показано то, над чем можно работать сейчас.', '已移至当前可以处理的事项。'),
  moved: t('That issue is no longer here. Moved to the next one.', 'Этой задачи здесь больше нет. Выбрана следующая.', '该事项已不在此处，已移至下一项。'),
  details: t('Selected issue', 'Выбранная задача', '所选事项'),
  closeDetails: t('Close details', 'Закрыть сведения', '关闭详情'),
  circle: t('These issues wait for each other in a circle, so no map can be drawn. The list shows them all.', 'Эти задачи ждут друг друга по кругу, поэтому карту нарисовать нельзя. Все они есть в списке.', '这些事项相互循环等待，无法绘制依赖图。列表中显示了全部事项。'),
  openList: t('Open the list', 'Открыть список', '打开列表'),
  onlyRoot: t('This epic has no issues yet.', 'В этом эпике пока нет задач.', '此史诗还没有事项。'),
} as const;
export type BeadsKey = keyof typeof beadsStrings;
export const bsay = (key: BeadsKey, locale: InterfaceLanguage, vars: Record<string, string | number> = {}): string =>
  beadsStrings[key][locale].replace(/\{(\w+)\}/g, (_, k: string) => { const value = vars[k]; return typeof value === 'number' ? formatCount(value, locale) : value ?? `{${k}}`; });

const ruForm = (n: number) => n % 10 === 1 && n % 100 !== 11 ? 0 : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? 1 : 2;
export function issueCount(n: number, locale: InterfaceLanguage): string {
  const shown = formatCount(n, locale);
  return locale === 'zh-CN' ? `${shown} 个事项` : locale === 'ru' ? `${shown} ${['задача', 'задачи', 'задач'][ruForm(n)]}` : `${shown} ${n === 1 ? 'issue' : 'issues'}`;
}
export function looseText(n: number, locale: InterfaceLanguage): string {
  const count = issueCount(n, locale);
  return locale === 'zh-CN' ? `另有 ${count}不属于任何史诗。` : locale === 'ru' ? `Вне эпиков: ${count}.` : `${count} outside any epic.`;
}
export const listOf = (parts: readonly string[], locale: InterfaceLanguage) => parts.join(locale === 'zh-CN' ? '，' : ', ');
export const colon = (label: string, value: string, locale: InterfaceLanguage) => `${label}${locale === 'zh-CN' ? '：' : ': '}${value}`;
/** Whole statements after one another, each closed once. */
export const sentences = (parts: readonly string[], locale: InterfaceLanguage) => parts.filter(Boolean).map(part => /[.!?。！？…]$/u.test(part) ? part : `${part}${locale === 'zh-CN' ? '。' : '.'}`).join(locale === 'zh-CN' ? '' : ' ');
/** At most `max` names, then how many more. */
export function namesOf(names: readonly string[], locale: InterfaceLanguage, max = 2): string {
  const rest = names.length - max;
  return rest > 0 ? `${listOf(names.slice(0, max), locale)} ${bsay('andMore', locale, { n: rest })}` : listOf(names, locale);
}
export const dateText = (iso: string, locale: InterfaceLanguage): string => { try { return new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(new Date(iso)); } catch { return iso.slice(0, 10); } };

// ---------------------------------------------------------------------------------------------
// States and waits
// ---------------------------------------------------------------------------------------------

export const GROUP_KEY: Record<BeadsGroup, BeadsKey> = {
  ready: 'groupReady', 'in-progress': 'groupProgress', waiting: 'groupWaiting', held: 'groupHeld', unknown: 'groupUnknown', other: 'groupOther', outside: 'groupOutside', done: 'groupDone',
};

/** One wait in one sentence, whoever has it. */
export function waitText(wait: BeadsWait, tree: BeadsTree, locale: InterfaceLanguage): string {
  switch (wait.kind) {
    case 'blocker': return bsay('waitBlocker', locale, { name: nameOf(tree, wait.issue) });
    case 'gate': return bsay(wait.expired ? 'waitTimerOver' : wait.gate === 'human' ? 'waitHuman' : wait.gate === 'timer' ? 'waitTimer' : 'waitGate', locale, { name: nameOf(tree, wait.issue) });
    case 'children': return bsay(wait.children === 'all' ? 'waitAll' : 'waitAny', locale, { name: nameOf(tree, wait.issue) });
    case 'other-project': return bsay('waitOther', locale, { name: nameOf(tree, wait.issue) });
    case 'deferred': return wait.until === null ? bsay('waitDeferredPlain', locale) : bsay('waitDeferred', locale, { date: dateText(wait.until, locale) });
    case 'parent': return bsay('waitParent', locale, { name: nameOf(tree, wait.through) });
  }
}
const inherited = (wait: BeadsWait): string | null => wait.kind === 'parent' ? null : wait.through;
/** A wait as this issue has it. One that comes from an issue above says that this is the one held back; `short` leaves its name out. */
export function heldText(node: BeadsNode, wait: BeadsWait, tree: BeadsTree, locale: InterfaceLanguage, short = false): string {
  const above = inherited(wait);
  if (above === null) return waitText(wait, tree, locale);
  // "Timer is over" is no state of the parent: it still waits for that timer.
  const own = wait.kind === 'gate' && wait.expired ? bsay('waitTimer', locale, { name: nameOf(tree, wait.issue) }) : waitText(wait, tree, locale);
  const text = own.charAt(0).toLocaleLowerCase(locale) + own.slice(1);
  return bsay(short ? 'parentWaitsShort' : above === node.path.at(-1) ? 'parentWaits' : 'aboveWaits', locale, { name: nameOf(tree, above), wait: text });
}
/** Beside what is waited for: which issue above it holds back. */
export const throughText = (node: BeadsNode, wait: BeadsWait, tree: BeadsTree, locale: InterfaceLanguage): string | null => {
  const above = inherited(wait);
  return above === null ? null : bsay(above === node.path.at(-1) ? 'holdsParent' : 'holdsAbove', locale, { name: nameOf(tree, above) });
};

/** The state in a few words. A waiting issue names the first thing it waits for. */
export function stateWord(node: BeadsNode, tree: BeadsTree, locale: InterfaceLanguage, short = false): string {
  const { issue, readiness } = node;
  if (!issue || !readiness) return bsay(node.missing === 'other-project' ? 'otherProject' : 'notListed', locale);
  // A project's own state name is shown as bd has it.
  const status = builtInStatus(issue), own = status === null ? issue.status.text : null;
  const withOwn = (word: string) => own ? `${word} · ${own}` : word;
  switch (readiness.state) {
    case 'ready': return withOwn(bsay('groupReady', locale));
    case 'in-progress': return bsay('groupProgress', locale);
    case 'closed': return bsay('groupDone', locale);
    case 'waiting': return heldText(node, readiness.waits[0]!, tree, locale, short);
    case 'unknown': return withOwn(bsay('groupUnknown', locale));
    case 'held': return own ?? bsay(status === 'blocked' ? 'heldBlocked' : status === 'hooked' ? 'heldHooked' : 'heldPinned', locale);
    case 'not-offered': {
      const gate = issue.gate;
      if (!gate) return bsay(status === 'pinned' ? 'heldPinned' : 'notTask', locale);
      if (gate.kind === 'human') return bsay('gateHuman', locale);
      if (gate.kind === 'timer') return gate.expiresAt ? bsay('gateTimer', locale, { date: dateText(gate.expiresAt, locale) }) : bsay('gateTimerPlain', locale);
      return gate.awaits ? bsay('gateOther', locale, { what: gate.awaits.text }) : bsay('gatePlain', locale);
    }
  }
}
/** Every wait in full, for accessible names; the first five, then how many more. */
export function stateSentence(node: BeadsNode, tree: BeadsTree, locale: InterfaceLanguage): string {
  const state = node.readiness;
  if (state?.state !== 'waiting') return stateWord(node, tree, locale);
  const parts = state.waits.slice(0, 5).map(wait => heldText(node, wait, tree, locale));
  const rest = state.waits.length + state.waitsOmitted - parts.length;
  return [...parts, ...(rest > 0 ? [bsay('andMore', locale, { n: rest })] : [])].join(locale === 'zh-CN' ? '；' : '; ');
}
/** How many more waits there are than the one the state word names; null when it has said it all. */
export function waitRest(node: BeadsNode, locale: InterfaceLanguage): string | null {
  if (node.readiness?.state !== 'waiting') return null;
  const { waits, waitsOmitted } = node.readiness, more = waits.length + waitsOmitted - 1;
  return more > 0 ? bsay('andMore', locale, { n: more }) : null;
}
export const releasesText = (node: BeadsNode, tree: BeadsTree, locale: InterfaceLanguage): string | null => {
  const names = tree.releases(node.id).map(id => nameOf(tree, id));
  return names.length ? bsay('releasesLine', locale, { list: namesOf(names, locale) }) : null;
};
export const pathText = (node: BeadsNode, tree: BeadsTree): string | null => node.path.length ? node.path.map(id => nameOf(tree, id)).join(' › ') : null;

type Words = Record<InterfaceLanguage, string>;
const UNKNOWN: Record<BeadsUnknownReason, Words> = {
  'not-read': t('Beads could not be read completely.', 'Не удалось полностью прочитать данные Beads.', '未能完整读取 Beads。'),
  'conditional-link': t('It is meant to follow only if “{name}” fails. bd does not tell success from failure.', 'Она нужна, только если «{name}» не получится, а bd не отличает успех от неудачи.', '仅当“{name}”失败时才需要它，而 bd 不区分成功与失败。'),
  'wake-date-passed': t('Its date has passed, but bd has not woken it up yet.', 'Срок прошёл, но bd ещё не вернул её в работу.', '日期已过，但 bd 尚未将其恢复。'),
  'blocker-in-other-project': t('It depends on “{name}” in another project, which is not read.', 'Она зависит от «{name}» в другом проекте, а он не читается.', '它依赖其他项目中的“{name}”，而该项目不会被读取。'),
  'blocker-not-listed': t('It depends on “{name}”, which bd does not list.', 'Она зависит от «{name}», а bd её не показывает.', '它依赖“{name}”，但 bd 未列出该事项。'),
  'ready-contradicted': t('bd calls it ready although something still holds it.', 'bd считает её готовой, хотя её ещё что-то держит.', 'bd 认为它可以开始，但仍有事项阻止它。'),
  'blocked-contradicted': t('bd calls it blocked, but its links do not show by what.', 'bd считает её заблокированной, но по связям не видно чем.', 'bd 认为它受阻，但其链接未显示原因。'),
  'status-unknown': t('bd does not explain its status “{status}”.', 'bd не объясняет её статус «{status}».', 'bd 未说明其状态“{status}”。'),
  unexplained: t('bd calls it neither ready nor blocked.', 'bd не считает её ни готовой, ни заблокированной.', 'bd 既未将其列为可以开始，也未列为受阻。'),
};
/** Why a state is unknown, or null for any other state. */
export function unknownText(node: BeadsNode, tree: BeadsTree, locale: InterfaceLanguage): string | null {
  const state = node.readiness;
  if (state?.state !== 'unknown') return null;
  const text = UNKNOWN[state.reason][locale].replace('{name}', () => state.issue ? nameOf(tree, state.issue) : '?').replace('{status}', () => node.issue!.status.text);
  return sentences([text, state.through === null ? '' : bsay('inheritedFrom', locale, { name: nameOf(tree, state.through) })], locale);
}

// ---------------------------------------------------------------------------------------------
// Why nothing, or not everything, is shown: one short sentence with what to do, and a detail behind "Why".
// ---------------------------------------------------------------------------------------------

export interface Problem { text: string; /** The exact cause of a grouped sentence. */ detail: string | null }
const FIRST = BEADS_TESTED_RELEASES[0], LAST = BEADS_TESTED_RELEASES.at(-1)!;
const TEXT = {
  install: t('The bd command was not found. Install Beads, then refresh.', 'Команда bd не найдена. Установите Beads и обновите.', '未找到 bd 命令。请安装 Beads 后刷新。'),
  form: t('This way of installing bd is not supported. Install the bd program itself, then refresh.', 'Такой способ установки bd не поддерживается. Установите саму программу bd и обновите.', '不支持这种 bd 安装方式。请直接安装 bd 程序后刷新。'),
  version: t(`bd {v} is not supported yet. Use bd ${FIRST} to ${LAST}.`, `bd {v} пока не поддерживается. Используйте bd от ${FIRST} до ${LAST}.`, `暂不支持 bd {v}。请使用 bd ${FIRST} 至 ${LAST}。`),
  versionUnclear: t(`The bd version could not be confirmed. Use bd ${FIRST} to ${LAST}.`, `Не удалось определить версию bd. Используйте bd от ${FIRST} до ${LAST}.`, `无法确认 bd 版本。请使用 bd ${FIRST} 至 ${LAST}。`),
  tooLarge: t('This project’s Beads data is too large to show here.', 'Данные Beads этого проекта слишком велики, чтобы показать их здесь.', '此项目的 Beads 数据过大，无法在此显示。'),
  server: t('This project’s Beads uses a database server. Only Beads kept in the project folder can be shown.', 'Beads этого проекта использует сервер баз данных. Показать можно только Beads в папке проекта.', '此项目的 Beads 使用数据库服务器。只能显示保存在项目文件夹中的 Beads。'),
  outside: t('This project keeps its Beads issues in a folder OpenChamber does not list. Add that folder as a project, then refresh.', 'Задачи Beads этого проекта лежат в папке, которой нет в OpenChamber. Добавьте её как проект и обновите.', '此项目的 Beads 事项位于 OpenChamber 未列出的文件夹中。请将该文件夹添加为项目后刷新。'),
  changing: t('Beads was being changed while it was read. Refresh in a moment.', 'Данные Beads менялись во время чтения. Обновите чуть позже.', '读取时 Beads 正在变化。请稍后刷新。'),
  notCreated: t('Beads is not set up in this copy of the project yet. Set it up with bd, then refresh.', 'В этой копии проекта Beads ещё не настроен. Настройте его командой bd и обновите.', '此项目副本尚未设置 Beads。请用 bd 完成设置后刷新。'),
  unusable: t('This project’s Beads data could not be read.', 'Не удалось прочитать данные Beads этого проекта.', '无法读取此项目的 Beads 数据。'),
  copy: t('Beads could not be prepared for reading. Check free disk space, then refresh.', 'Не удалось подготовить данные Beads к чтению. Проверьте свободное место на диске и обновите.', '无法准备读取 Beads。请检查可用磁盘空间后刷新。'),
  migrate: t('This project’s Beads data was made by another bd version. Bring it up to date with your own bd, then refresh.', 'Данные Beads этого проекта созданы другой версией bd. Обновите их своим bd и прочитайте снова.', '此项目的 Beads 数据由其他版本的 bd 创建。请先用您的 bd 更新数据，然后刷新。'),
  answer: t('bd did not give a usable answer. Refresh to try again.', 'bd не дал пригодного ответа. Обновите, чтобы повторить.', 'bd 未给出可用的结果。请刷新重试。'),
  slow: t('Reading Beads took too long. Refresh to try again.', 'Чтение Beads заняло слишком много времени. Обновите, чтобы повторить.', '读取 Beads 用时过长。请刷新重试。'),
  tooManyIssues: t('This project has more than {n} Beads issues, too many to show here.', 'В этом проекте больше {n} задач Beads: слишком много, чтобы показать их здесь.', '此项目的 Beads 事项超过 {n} 个，无法在此显示。'),
  epicTooLarge: t('This epic has more than {n} issues, too many to show here.', 'В этом эпике больше {n} задач: слишком много, чтобы показать их здесь.', '此史诗的事项超过 {n} 个，无法在此显示。'),
  tooMuchText: t('There is too much text here to show at once.', 'Здесь слишком много текста, чтобы показать его целиком.', '文本过多，无法一次显示。'),
  moreEpics: t('Only the first {n} epics are listed.', 'Показаны только первые {n} эпиков.', '仅列出前 {n} 个史诗。'),
  parents: t('Some issues are each other’s parent, so they are in no epic here.', 'Некоторые задачи вложены друг в друга по кругу, поэтому не входят ни в один эпик.', '部分事项互为上级，因此未归入任何史诗。'),
  statuses: t('This project’s own status names could not be read, so some states are unknown.', 'Не удалось прочитать собственные статусы проекта, поэтому часть состояний неизвестна.', '无法读取此项目的自定义状态，因此部分状态未知。'),
} satisfies Record<string, Words>;
const WHY: Partial<Record<BeadsReason, Words>> = {
  'version-not-plain': t('bd gave a development version number.', 'bd сообщил номер версии для разработки.', 'bd 给出的是开发版本号。'),
  'version-check-failed': t('Asking bd for its version failed.', 'Запрос версии bd не удался.', '查询 bd 版本失败。'),
  'schema-not-tested': t('This bd build keeps its data in a different form.', 'Эта сборка bd хранит данные в другом виде.', '此 bd 构建使用不同的数据格式。'),
  'store-too-large': t('The limit is 256 MB.', 'Предел — 256 МБ.', '上限为 256 MB。'),
  'store-too-many-files': t('The limit is 4,096 files.', 'Предел — 4096 файлов.', '上限为 4,096 个文件。'),
  'beads-folder-unusable': t('.beads is not an ordinary folder.', '.beads — не обычная папка.', '.beads 不是普通文件夹。'),
  'metadata-unusable': t('.beads/metadata.json is missing or damaged.', 'Файл .beads/metadata.json отсутствует или повреждён.', '.beads/metadata.json 缺失或已损坏。'),
  'database-name-refused': t('The database name in .beads/metadata.json is not usable.', 'Имя базы данных в .beads/metadata.json не подходит.', '.beads/metadata.json 中的数据库名称不可用。'),
  'redirect-unusable': t('.beads/redirect does not name a usable folder.', '.beads/redirect не указывает на подходящую папку.', '.beads/redirect 未指向可用的文件夹。'),
  'store-linked': t('A file or folder on the way is a link, and links are not followed.', 'На пути есть ссылка, а по ссылкам чтение не идёт.', '路径中包含链接，读取时不会跟随链接。'),
  'store-layout-unknown': t('It holds files this version does not know.', 'Там есть файлы, которых эта версия не знает.', '其中包含此版本无法识别的文件。'),
  'store-unreadable': t('Its files cannot be opened. Check their permissions.', 'Файлы не открываются. Проверьте права доступа.', '无法打开其文件。请检查权限。'),
  'runtime-folder-unusable': t('The extension’s own working folder cannot be used.', 'Рабочую папку расширения нельзя использовать.', '无法使用扩展自身的工作文件夹。'),
  'runtime-folder-in-root': t('The extension’s own working folder lies inside this project.', 'Рабочая папка расширения лежит внутри этого проекта.', '扩展自身的工作文件夹位于此项目内。'),
  'copy-failed': t('The temporary copy could not be written.', 'Не удалось записать временную копию.', '无法写入临时副本。'),
  'command-failed': t('bd stopped with an error.', 'bd завершился с ошибкой.', 'bd 运行出错。'),
  'output-too-large': t('Its answer was too long.', 'Ответ оказался слишком длинным.', '其返回内容过长。'),
  'reply-unusable': t('Its answer had an unexpected form.', 'Ответ оказался в неожиданном виде.', '其返回内容格式异常。'),
  'reply-shortened': t('Its answer was cut short.', 'Ответ был обрезан.', '其返回内容不完整。'),
};
const SENTENCE: Record<BeadsReason, Words> = {
  'command-not-found': TEXT.install, 'form-not-supported': TEXT.form, 'version-not-tested': TEXT.version,
  'version-not-plain': TEXT.versionUnclear, 'version-check-failed': TEXT.versionUnclear, 'schema-not-tested': TEXT.versionUnclear,
  'store-too-large': TEXT.tooLarge, 'store-too-many-files': TEXT.tooLarge, 'store-not-embedded': TEXT.server, 'store-outside-projects': TEXT.outside,
  'store-changing': TEXT.changing, 'store-not-created': TEXT.notCreated,
  'beads-folder-unusable': TEXT.unusable, 'metadata-unusable': TEXT.unusable, 'database-name-refused': TEXT.unusable, 'redirect-unusable': TEXT.unusable,
  'store-linked': TEXT.unusable, 'store-layout-unknown': TEXT.unusable, 'store-unreadable': TEXT.unusable,
  'runtime-folder-unusable': TEXT.copy, 'runtime-folder-in-root': TEXT.unusable, 'copy-failed': TEXT.copy, 'store-schema-mismatch': TEXT.migrate,
  'command-failed': TEXT.answer, 'output-too-large': TEXT.answer, 'reply-unusable': TEXT.answer, 'reply-shortened': TEXT.answer,
  'command-timed-out': TEXT.slow, 'request-timed-out': TEXT.slow,
  'too-many-issues': TEXT.tooManyIssues, 'root-too-large': TEXT.epicTooLarge, 'reply-too-large': TEXT.tooMuchText,
  'too-many-roots': TEXT.moreEpics, 'parent-cycle': TEXT.parents, 'statuses-unread': TEXT.statuses,
};
const AMOUNT: Partial<Record<BeadsReason, number>> = { 'too-many-issues': BEADS_LIMITS.issuesPerStore, 'root-too-large': BEADS_LIMITS.issuesPerRoot, 'too-many-roots': BEADS_LIMITS.rootsPerReply };
export function reasonProblem(reason: BeadsReason, locale: InterfaceLanguage, version: string | null = null): Problem {
  const amount = AMOUNT[reason];
  return { text: SENTENCE[reason][locale].replace('{v}', () => version ?? '').replace('{n}', () => amount === undefined ? '' : formatCount(amount, locale)), detail: WHY[reason]?.[locale] ?? null };
}
/** Each different sentence once; the refused read's own reason leads, then what takes the states away. */
export function problemsOf(reasons: readonly BeadsReason[], store: BeadsStore, locale: InterfaceLanguage): Problem[] {
  const refused = store.state === 'refused' ? store : null;
  const order = new Set<BeadsReason>([...(refused ? [refused.reason] : []), ...reasons.filter(withdrawsReadiness), ...reasons]);
  const problems: Problem[] = [];
  for (const reason of order) { const next = reasonProblem(reason, locale, refused?.version ?? null); if (!problems.some(held => held.text === next.text)) problems.push(next); }
  return problems;
}
const FAILED = {
  busy: t('Another read is still running. Refresh in a moment.', 'Ещё идёт другое чтение. Обновите чуть позже.', '另一次读取仍在进行。请稍后刷新。'),
  failed: t('Beads issues could not be read.', 'Не удалось прочитать задачи Beads.', '无法读取 Beads 事项。'),
} satisfies Record<string, Words>;
export const failureText = (reason: BeadsFailureReason, locale: InterfaceLanguage): string => FAILED[reason === 'busy' ? 'busy' : 'failed'][locale];

export function ageText(at: number, locale: InterfaceLanguage, now = Date.now()): string {
  const minutes = Math.floor((now - at) / 60_000);
  return minutes < 1 ? bsay('justNow', locale) : bsay('minutesAgo', locale, { n: minutes });
}
