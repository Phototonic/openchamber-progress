// Words every planning tool's plans share, in English, Russian and Simplified Chinese: the entry, the one list, and the plans
// read from files. Literal text (titles, ids, paths, a file's own words) is put in by value; tool names are never translated.
import { formatCount, sinceTime } from './format.ts';
import type { InterfaceLanguage } from './i18n.ts';
import type { PlanReadFailure } from './source.ts';

const t = (en: string, ru: string, zh: string) => ({ en, ru, 'zh-CN': zh });
export const projectPlansStrings = {
  entry: t('Project plans', 'Планы проекта', '项目计划'),
  entryHint: t('Show the plans this project keeps in its planning tools', 'Показать планы, которые проект ведёт в инструментах планирования', '显示此项目在规划工具中保存的计划'),
  allPlans: t('All project plans', 'Все планы проекта', '全部项目计划'),
  scopeLabel: t('Show plans of', 'Показать планы для', '显示计划来自'),
  scopeProject: t('project folder', 'папка проекта', '项目文件夹'),
  scopeWorktree: t('worktree', 'рабочее дерево', '工作树'),
  scopeRepo: t('registered OpenSpec repository', 'зарегистрированный репозиторий OpenSpec', '已注册的 OpenSpec 仓库'),
  projectLine: t('Project folder {name}', 'Папка проекта {name}', '项目文件夹 {name}'),
  worktreeLine: t('Worktree {name}', 'Рабочее дерево {name}', '工作树 {name}'),
  repoLine: t('Registered OpenSpec repository {name}', 'Зарегистрированный репозиторий OpenSpec {name}', '已注册的 OpenSpec 仓库 {name}'),
  notKnownFolder: t('OpenChamber does not list this folder, so its plans are not read.', 'OpenChamber не знает эту папку, поэтому её планы не читаются.', 'OpenChamber 未列出此文件夹，因此不会读取其计划。'),
  folderGone: t('This folder is no longer listed by OpenChamber.', 'OpenChamber больше не показывает эту папку.', 'OpenChamber 已不再列出此文件夹。'),
  refresh: t('Refresh', 'Обновить', '刷新'),
  refreshed: t('Project plans read again', 'Планы проекта прочитаны заново', '已重新读取项目计划'),
  planRefreshed: t('Plan read again', 'План прочитан заново', '已重新读取计划'),
  justNow: t('just now', 'только что', '刚刚'),
  minutesAgo: t('{n} min ago', '{n} мин назад', '{n} 分钟前'),
  aboutList: t('About this list', 'Об этом списке', '关于此列表'),
  lastRead: t('Last read', 'Последнее чтение', '上次读取'),
  byFiles: t('files read directly', 'файлы прочитаны напрямую', '直接读取文件'),
  andMore: t('and {n} more', 'и ещё {n}', '另有 {n} 项'),
  // The list
  none: t('No project plans in this folder.', 'В этой папке нет планов проекта.', '此文件夹中没有项目计划。'),
  noneOf: t('No {tool} plans in this folder.', 'В этой папке нет планов {tool}.', '此文件夹中没有 {tool} 计划。'),
  noOpen: t('No unfinished plans.', 'Незавершённых планов нет.', '没有未完成的计划。'),
  notes: t('Notes without tasks', 'Заметки без задач', '没有任务的笔记'),
  finished: t('Finished', 'Завершённые', '已完成'),
  counted: t('{d} of {t} done', 'выполнено {d} из {t}', '已完成 {d}/{t}'),
  hidden: t('Plans not listed here: {n}.', 'Не показано планов: {n}.', '未列出的计划：{n} 个。'),
  notRead: t('Files not read: {n}.', 'Не прочитано файлов: {n}.', '未读取的文件：{n} 个。'),
  gapFile: t('{file}: {why}', '{file}: {why}', '{file}：{why}'),
  gapLinked: t('a link, and links are not followed', 'это ссылка, а по ссылкам чтение не идёт', '这是链接，不会跟随链接读取'),
  gapOversized: t('too large', 'слишком большой', '文件过大'),
  gapNotText: t('not a text file', 'это не текстовый файл', '不是文本文件'),
  mayBeIncomplete: t('The list may be incomplete.', 'Список может быть неполным.', '列表可能不完整。'),
  incomplete: t('Not all of this plan could be read.', 'Этот план прочитан не полностью.', '此计划未能完整读取。'),
  // A card
  needsYou: t('Needs you', 'Нужно ваше участие', '需要你处理'),
  startNew: t('Start something new', 'Начать новое', '开始新的内容'),
  noTasksShort: t('No tasks found', 'Задач не найдено', '未找到任务'),
  // One word for a plan of files. Each is what its files say, never what runs now.
  wordCurrent: t('Current', 'Текущий', '当前'),
  wordStarted: t('Started', 'Начат', '已开始'),
  wordPaused: t('Paused', 'На паузе', '已暂停'),
  wordCompleted: t('Marked as completed', 'Отмечен завершённым', '标记为已完成'),
  wordAbandoned: t('Abandoned', 'Заброшен', '已放弃'),
  wordGaps: t('Verification found gaps', 'Проверка нашла пробелы', '验证发现缺口'),
  wordPerson: t('Verification needs a person', 'Проверке нужен человек', '验证需要人工处理'),
  wordStopped: t('{n} stopped', 'остановлено: {n}', '{n} 项已停止'),
  wordUntracked: t('Progress not tracked', 'Прогресс не отмечается', '未跟踪进度'),
  // What was done since an earlier reading. The time is that reading's, never when the work was done.
  freshMore: t('{n} more done since {time}', 'С {time} выполнено ещё: {n}', '自 {time} 以来又完成 {n} 项'),
  freshShort: t('+{n} since {time}', '+{n} с {time}', '自 {time} +{n}'),
  freshCount: t('+{n}', '+{n}', '+{n}'),
  freshTask: t('Done since {time}', 'Выполнено с {time}', '{time} 之后完成'),
  freshHow: t('Compared with what this device last read.', 'Сравнение с тем, что это устройство прочитало в прошлый раз.', '与此设备上次读取的内容比较。'),
  // An open plan of files
  planView: t('Plan view', 'Вид плана', '计划视图'),
  planGone: t('This plan is no longer in the project.', 'Этого плана больше нет в проекте.', '此计划已不在项目中。'),
  selectedGone: t('The task you had open is no longer in this plan.', 'Открытой вами задачи больше нет в этом плане.', '你打开的任务已不在此计划中。'),
  // A Deepwork progress file: its pass and next step, and lanes that nobody tracks
  thisPass: t('This pass', 'Этот проход', '当前轮次'),
  nextStep: t('Next step', 'Следующий шаг', '下一步'),
  noLanes: t('No current lanes were found in this file.', 'В этом файле не найдено текущих направлений.', '此文件中未找到当前的工作线。'),
  entryGone: t('That entry is no longer shown here. This does not say whether it was accepted.', 'Эта запись здесь больше не показана. Принята ли эта работа, из этого не следует.', '该条目不再显示在这里。这并不说明其是否已被接受。'),
  writtenOver: t('This file is written over as work goes on, so it shows only what it says now.', 'Этот файл переписывается по ходу работы, поэтому здесь видно только то, что написано в нём сейчас.', '此文件会随工作进展被改写，因此这里只显示它现在的内容。'),
  helpLanes: t('These are the lanes or passes as the file names them now. The map does not show what comes first or whether anything was accepted.', 'Это направления или проходы так, как они сейчас названы в файле. Карта не показывает, что идёт раньше и что уже принято.', '这些是文件目前列出的工作线或轮次。此图不表示先后顺序，也不表示是否有内容已被接受。'),
  untracked: t('This file does not track progress, so nothing here is said to be done or not.', 'Этот файл не отмечает прогресс, поэтому здесь не сказано, что выполнено, а что нет.', '此文件不跟踪进度，因此这里不说明任务是否完成。'),
  untrackedSome: t('Tasks whose progress the file does not track: {n}.', 'Задач, прогресс которых файл не отмечает: {n}.', '文件未跟踪进度的任务：{n} 项。'),
  itemsLeftOut: t('Tasks not shown here: {n}.', 'Не показано задач: {n}.', '未显示的任务：{n} 项。'),
  noItems: t('No tasks were found in this plan.', 'В этом плане не найдено задач.', '此计划中未找到任务。'),
  allDone: t('Every task is done.', 'Все задачи выполнены.', '所有任务均已完成。'),
  noGroup: t('Other tasks', 'Другие задачи', '其他任务'),
  about: t('About this plan', 'Об этом плане', '关于此计划'),
  factFile: t('File', 'Файл', '文件'),
  factFolder: t('Folder', 'Папка', '文件夹'),
  factGoal: t('Goal', 'Цель', '目标'),
  factDependsOn: t('Depends on', 'Зависит от', '依赖'),
  factOpenspec: t('OpenSpec change', 'Изменение OpenSpec', 'OpenSpec 变更'),
  factWork: t('Recorded by {tool}', 'Записано в {tool}', '{tool} 的记录'),
  factSessions: t('Sessions recorded by {tool}', 'Сессии, записанные в {tool}', '{tool} 记录的会话'),
  factVerification: t('Verification', 'Проверка', '验证'),
  verifiedPassed: t('Passed', 'Пройдена', '已通过'),
  verifiedOther: t('Result not recognised', 'Результат не распознан', '无法识别结果'),
  verifiedNone: t('No report yet', 'Отчёта пока нет', '暂无报告'),
  // A task
  stateDone: t('Done', 'Выполнена', '已完成'),
  stateOpen: t('Not done', 'Не выполнена', '未完成'),
  stateStopped: t('Stopped', 'Остановлена', '已停止'),
  stateUnknown: t('Not tracked', 'Не отмечается', '未跟踪'),
  waitsFor: t('Waits for {list}', 'Ждёт: {list}', '等待 {list}'),
  /** On a map's card, which only counts them. */
  cardWaits: t('Waits for {n}', 'Ждёт: {n}', '等待 {n} 项'),
  cardComesAfter: t('After {n}', 'После: {n}', '排在 {n} 项之后'),
  comesAfter: t('Comes after {list}', 'Идёт после: {list}', '排在 {list} 之后'),
  waitsAsWritten: t('Prerequisites as written: {text}', 'Условия, как написано: {text}', '前置条件原文：{text}'),
  unresolved: t('Names {list}, not clearly found in this plan', 'Указано: {list}, но в этом плане однозначно не найдено', '提到 {list}，但在此计划中无法明确找到'),
  stepsPlain: t('steps: {n}', 'шаги: {n}', '步骤：{n}'),
  stepsCount: t('steps {d}/{t}', 'шаги {d}/{t}', '步骤 {d}/{t}'),
  parallel: t('parallel', 'параллельно', '可并行'),
  story: t('story {name}', 'история {name}', '故事 {name}'),
  wave: t('wave {n}', 'волна {n}', '第 {n} 波'),
  sectionWaits: t('Prerequisites', 'Что нужно сначала', '前置任务'),
  sectionHolds: t('Named as a prerequisite by', 'Нужна для', '是以下任务的前置任务'),
  sectionSteps: t('Steps', 'Шаги', '步骤'),
  stepDone: t('Done', 'Выполнен', '已完成'),
  stepOpen: t('Not done', 'Не выполнен', '未完成'),
  // Pictures: what a drawn box, page or stamp says in words
  stamp: t('DONE', 'ГОТОВО', '已完成'),
  boxesAreAPicture: t('The boxes show what the file says. They cannot be changed here.', 'Отметки показаны так, как они стоят в файле. Изменить их здесь нельзя.', '复选框显示的是文件中的状态，无法在此更改。'),
  documents: t('Documents', 'Документы', '文档'),
  moreDocuments: t('All documents: {n}', 'Все документы: {n}', '全部文档：{n}'),
  written: t('written', 'написан', '已编写'),
  notWritten: t('not written yet', 'ещё не написан', '尚未编写'),
  asSections: t('Sections', 'Разделы', '章节'),
  asText: t('Text', 'Текст', '文本'),
  shownAs: t('Show the document as', 'Показать документ как', '文档显示方式'),
  // What comes next, by the order of the file
  next: t('Next', 'Дальше', '下一项'),
  stepPerson: t('needs a person', 'нужен человек', '需要人工处理'),
  factId: t('Id', 'Идентификатор', 'ID'),
  factGroup: t('Group', 'Группа', '分组'),
  factStory: t('Story', 'История', '故事'),
  factWave: t('Wave', 'Волна', '波次'),
  factParallel: t('Parallel', 'Параллельно', '并行'),
  parallelMarked: t('Marked as safe to do beside others', 'Отмечено, что можно делать рядом с другими', '标记为可与其他任务同时进行'),
  factEvidence: t('State read from', 'Состояние взято из', '状态依据'),
  fromCheckbox: t('its checkbox', 'отметки задачи', '任务复选框'),
  fromSteps: t('the checkboxes of its steps', 'отметок её шагов', '步骤复选框'),
  fromSummary: t('its written summary', 'написанной сводки', '已写的总结'),
  fromStatus: t('its status in the file', 'статуса в файле', '文件中的状态'),
  fromRecord: t('the record of the run', 'записи о ходе выполнения', '运行记录'),
  // Draft
  draftPlan: t('Continue in chat', 'Продолжить в чате', '在聊天中继续'),
  draftTask: t('Do this', 'Сделать это', '执行此项'),
  draftPlanText: t('Read the plan at `{path}`, then continue with its unfinished tasks.', 'Прочитай план `{path}`, затем продолжи его невыполненные задачи.', '请先阅读计划 `{path}`，然后继续其中未完成的任务。'),
  draftTaskText: t('Read the plan at `{path}`, then work on its task `{id}` only.', 'Прочитай план `{path}`, затем выполни в нём только задачу `{id}`.', '请先阅读计划 `{path}`，然后只处理其中的任务 `{id}`。'),
  noDraftPath: t('No draft for this plan: its path is too long or has characters a draft cannot carry.', 'Черновик для этого плана недоступен: путь к нему слишком длинный или содержит недопустимые символы.', '此计划不提供草稿：其路径过长或包含草稿无法使用的字符。'),
  noDraftId: t('No draft for this task: it has no id of its own that a draft can carry.', 'Черновик для этой задачи недоступен: у неё нет своего идентификатора, который можно указать в черновике.', '此任务不提供草稿：它没有可在草稿中使用的唯一 ID。'),
  // Map
  map: t('Task map', 'Карта задач', '任务依赖图'),
  fit: t('Show all tasks', 'Показать все задачи', '显示全部任务'),
  helpTitle: t('Map help', 'Справка по карте', '依赖图帮助'),
  helpArrows: t('Arrows go from a prerequisite to the task that names it.', 'Стрелки ведут от того, что нужно сначала, к задаче, где это указано.', '箭头从前置任务指向提到它的任务。'),
  keyAfter: t('After another task', 'После другой задачи', '在其他任务之后'),
  helpOrder: t('The numbers follow the order in the file. It names no prerequisites, so there are no arrows.', 'Номера идут по порядку в файле. Что от чего зависит, в нём не указано, поэтому стрелок нет.', '编号按文件中的顺序排列。文件未指明前置任务，因此没有箭头。'),
  mapDescription: t('Use the arrow keys to move between tasks, Enter to open one and Escape to close it.', 'Клавиши со стрелками перемещают между задачами, Enter открывает задачу, Escape закрывает её.', '使用方向键在任务间移动，按 Enter 打开，按 Escape 关闭。'),
  focused: t('Moved to the tasks that are not done.', 'Показаны невыполненные задачи.', '已移至未完成的任务。'),
  moved: t('That task is no longer here. Moved to the next one.', 'Этой задачи здесь больше нет. Выбрана следующая.', '该任务已不在此处，已移至下一项。'),
  details: t('Selected task', 'Выбранная задача', '所选任务'),
  closeDetails: t('Close details', 'Закрыть сведения', '关闭详情'),
  circle: t('These tasks name each other as prerequisites in a circle, so no map can be drawn. The list shows them all.', 'Эти задачи указывают друг друга как условие по кругу, поэтому карту нарисовать нельзя. Все они есть в списке.', '这些任务相互循环作为前置任务，无法绘制依赖图。列表中显示了全部任务。'),
  openList: t('Open the list', 'Открыть список', '打开列表'),
  // Documents
  docLoading: t('Reading the document…', 'Чтение документа…', '正在读取文档…'),
  docFailed: t('This document could not be read.', 'Не удалось прочитать этот документ.', '无法读取此文档。'),
  docTooLarge: t('This document is too large to show.', 'Документ слишком большой, чтобы его показать.', '此文档过大，无法显示。'),
  docPartial: t('Only the first part of this document is shown.', 'Показана только первая часть документа.', '仅显示此文档的前一部分。'),
  docGone: t('This document is no longer part of the plan.', 'Этого документа больше нет в плане.', '此文档已不属于该计划。'),
  noDocuments: t('This plan has no documents that can be shown.', 'В этом плане нет документов, которые можно показать.', '此计划没有可显示的文档。'),
  tryAgain: t('Try again', 'Повторить', '重试'),
  // Failures
  busy: t('Another read is still running. Refresh in a moment.', 'Ещё идёт другое чтение. Обновите чуть позже.', '另一次读取仍在进行。请稍后刷新。'),
  listFailed: t('These plans could not be read.', 'Не удалось прочитать эти планы.', '无法读取这些计划。'),
  planFailed: t('This plan could not be read.', 'Не удалось прочитать этот план.', '无法读取此计划。'),
} as const;
export type ProjectPlansKey = keyof typeof projectPlansStrings;
export const psay = (key: ProjectPlansKey, locale: InterfaceLanguage, vars: Record<string, string | number> = {}): string =>
  projectPlansStrings[key][locale].replace(/\{(\w+)\}/g, (_, k: string) => { const value = vars[k]; return typeof value === 'number' ? formatCount(value, locale) : value ?? `{${k}}`; });

/** What was done since the reading made at `at`, in the words of each place that says it. */
export interface FreshWords { at: number; /** The whole sentence. */ more: string; short: string; count: string; /** Of one task. */ task: string }
export function freshWords({ n, at }: { n: number; at: number }, now: number, locale: InterfaceLanguage): FreshWords {
  const vars = { n, time: sinceTime(at, now, locale) };
  return { at, more: psay('freshMore', locale, vars), short: psay('freshShort', locale, vars), count: psay('freshCount', locale, vars), task: psay('freshTask', locale, vars) };
}

/** Facts or clauses one after another. */
export const listOf = (parts: readonly string[], locale: InterfaceLanguage) => parts.join(locale === 'zh-CN' ? '，' : ', ');
/** Names one after another; Chinese puts another mark between the parts of a list than between clauses. */
export const nameList = (names: readonly string[], locale: InterfaceLanguage) => names.join(locale === 'zh-CN' ? '、' : ', ');
export const colon = (label: string, value: string, locale: InterfaceLanguage) => `${label}${locale === 'zh-CN' ? '：' : ': '}${value}`;
/** Whole statements after one another, each closed once. */
export const sentences = (parts: readonly string[], locale: InterfaceLanguage) => parts.filter(Boolean).map(part => /[.!?。！？…]$/u.test(part) ? part : `${part}${locale === 'zh-CN' ? '。' : '.'}`).join(locale === 'zh-CN' ? '' : ' ');
/** At most `max` names, then how many more. */
export function namesOf(names: readonly string[], locale: InterfaceLanguage, max = 2): string {
  const rest = names.length - max;
  return rest > 0 ? `${nameList(names.slice(0, max), locale)} ${psay('andMore', locale, { n: rest })}` : nameList(names, locale);
}
export const readFailureText = (reason: PlanReadFailure, what: 'list' | 'plan', locale: InterfaceLanguage): string =>
  psay(reason === 'busy' ? 'busy' : what === 'list' ? 'listFailed' : 'planFailed', locale);
/** The time of a reading: "just now" under a minute, then whole minutes. */
export function ageText(at: number, locale: InterfaceLanguage, now = Date.now()): string {
  const minutes = Math.floor((now - at) / 60_000);
  return minutes < 1 ? psay('justNow', locale) : psay('minutesAgo', locale, { n: minutes });
}
