// The map's own words in every interface language, and how it counts. The controller's announcements are in
// dependency-map-interaction.ts, assignment words in dependency-map-attribution.ts.
import type { DerivedTask } from './dependency-derivation.ts';
import type { InterfaceLanguage } from './i18n.ts';
import { formatCount } from './format.ts';
import type { BlockerView, ItemView } from './model.ts';

export const PREVIEW_COPY = {
  en: {
    start: 'Preview completion',
    exit: 'Exit preview',
    guide: 'Read-only preview · Select unfinished cards to add or remove them.',
    results: 'Preview details',
    keys: 'Arrow keys move · Enter or Space toggles a task · Esc exits preview · F fits · + / − zoom',
    arrows: 'Dashed arrows show assumed prerequisites. Bold solid arrows show prerequisites still needed.',
    assumed: 'Assumed complete',
    ready: 'Would become ready',
    remaining: 'Still needed',
    waiting: 'Still waiting',
  },
  ru: {
    start: 'Предпросмотр завершения',
    exit: 'Закрыть предпросмотр',
    guide: 'Предпросмотр без изменений · Выбирайте незавершённые задачи, чтобы добавить или убрать их.',
    results: 'Подробности предпросмотра',
    keys: 'Стрелки — переход · Enter или пробел — добавить или убрать задачу · Esc — выход · F — весь граф · + / − — масштаб',
    arrows: 'Пунктир показывает условно завершённые задачи. Жирные сплошные стрелки показывают зависимости, которые ещё нужно выполнить.',
    assumed: 'Условно завершена',
    ready: 'Станет готова',
    remaining: 'Ещё требуется',
    waiting: 'Ещё ожидает',
  },
  'zh-CN': {
    start: '预览完成效果',
    exit: '退出预览',
    guide: '只读预览 · 选择未完成的任务卡片即可添加或移除。',
    results: '预览详情',
    keys: '方向键移动 · 回车或空格添加或移除任务 · Esc 退出预览 · F 全图 · + / − 缩放',
    arrows: '虚线箭头表示假设已完成的前置任务，粗实线箭头表示仍需完成的前置任务。',
    assumed: '假设已完成',
    ready: '将就绪',
    remaining: '仍需完成',
    waiting: '仍在等待',
  },
};
export const INCOMPLETE_PREREQUISITES = { en: 'Prerequisite information is incomplete.', ru: 'Сведения о зависимостях неполны.', 'zh-CN': '前置任务信息不完整。' };
/** Card mark: shape + words, colour only reinforces it (style.ts `.ap-map-mark`). */
export type Mark = 'working' | 'ready' | 'waiting' | 'waiting-skipped' | 'blocked' | 'done' | 'skipped' | 'pending';
export const MARK_TEXT: Record<InterfaceLanguage, Record<Mark, string>> = { en: {
  working: 'In progress', ready: 'Ready', waiting: 'Waiting on earlier tasks', 'waiting-skipped': 'Waiting on a skipped task',
  blocked: 'Blocked', done: 'Done', skipped: 'Skipped', pending: 'Not started',
}, ru: {
  working: 'В работе', ready: 'Готова', waiting: 'Ждёт предыдущие задачи', 'waiting-skipped': 'Ожидает пропущенную задачу',
  blocked: 'Заблокирована', done: 'Выполнена', skipped: 'Пропущена', pending: 'Не начата',
}, 'zh-CN': {
  working: '进行中', ready: '已就绪', waiting: '等待前置任务', 'waiting-skipped': '等待已跳过的任务',
  blocked: '受阻', done: '已完成', skipped: '已跳过', pending: '未开始',
} };
/** The words with room on a card. The accessible name and the details say the whole ones above. */
export const SHORT_TEXT: Record<InterfaceLanguage, Record<Mark, string> & { needsYou: string; waits: (n: string) => string }> = {
  en: { ...MARK_TEXT.en, waiting: 'Waiting', 'waiting-skipped': 'Skipped before it', needsYou: 'Needs you', waits: n => `Waits for ${n}` },
  ru: { ...MARK_TEXT.ru, blocked: 'Блокировка', waiting: 'Ждёт', 'waiting-skipped': 'Ждёт пропущенную', needsYou: 'Ждёт вас', waits: n => `Ждёт: ${n}` },
  'zh-CN': { ...MARK_TEXT['zh-CN'], waiting: '等待中', 'waiting-skipped': '前置已跳过', needsYou: '需要你', waits: n => `等 ${n} 项` },
};
export const EN = {
  under: 'under 1%', viewList: 'View as list', retry: 'Try again', heading: 'Dependency map',
  closeDetails: 'Close task details', helpTitle: 'Map help and filters',
  needsYou: 'Needs you', clearFilters: 'Clear', openSession: 'Open session',
  stateCounts: (p: string, w: string, b: string, d: string, s: string) => `${p} not started, ${w} in progress, ${b} blocked, ${d} done, ${s} skipped`,
  touchHelp: 'Tap selects · tap away clears · drag pans · pinch zooms',
  arrowKey: 'Blue dashes: in progress as reported, not progress made. Bar: blocked · Grey dashes: skipped · Green: done.',
  mapDescription: 'Use arrow keys to navigate cards. Open Help and filters for all map keys.',
  unavailable: 'Map unavailable', notFound: 'This plan is no longer recorded', error: 'Couldn’t read the map', updatingMap: 'Updating the map…', loading: 'Loading the map…',
  inconsistent: 'The current plan can’t be matched to a consistent dependency picture, so the earlier map is no longer shown. The task list is unaffected.',
  unsupported: 'The progress service can’t provide the recorded prerequisites this map needs, so nothing is drawn. The task list is unaffected.',
  missing: 'The progress store no longer has this plan. Choose another plan or return to the list.',
  failed: 'The dependency map couldn’t be read. Nothing is shown rather than a partial picture.', updating: 'Updating…',
  changed: ' The plan changed while its map was being read. Waiting for a consistent picture; nothing partial is drawn.',
  waitingPicture: 'Waiting for the complete plan and its recorded prerequisites. Nothing is drawn until both agree.',
  revision: (r: number) => `Revision ${r}`, showing: (r: number) => `Showing revision ${r}.`,
  latestFailed: (r: number) => `Couldn’t read the latest map. Showing revision ${r} as last reported; Ready and Unlocks next are hidden until it can be read.`,
  retained: (r: number) => ` Showing revision ${r} as last reported. Ready and Unlocks next are hidden until the newer report is matched.`,
  work: 'Current work', working: 'in progress', ready: 'ready', blocked: 'blocked', readyAfter: 'Ready after this',
  guidance: 'From recorded prerequisites only; neither Ready nor Unlocks next is permission to start.',
  closed: 'This plan is closed. Cards show reported status only, without Ready or Unlocks next guidance.',
  groupsOnly: 'No task cards. This plan records only groups; their context is listed below. ', noTasksYet: 'No task cards. This plan has no recorded tasks yet. ',
  noPrerequisites: 'No prerequisites recorded for this plan', listOrder: '. Cards are placed in list order, without arrows.',
  noTaskPrerequisites: 'No task-to-task prerequisites recorded', groupArrows: '. Group prerequisites are listed as group context, never drawn as arrows.',
  arrows: 'Must finish first →',
  filters: 'Map filters', showTasks: 'Show tasks', all: 'Show all', unfinished: 'Unfinished', allGroups: 'All groups', noGroup: 'No group recorded', groupGone: 'Chosen group is no longer recorded', group: 'Group',
  filtered: (visible: string, tasks: string, _hidden: string, _arrows: string) => `Showing ${visible} of ${tasks}.`,
  allShown: (tasks: string, _arrows: string) => `Showing all ${tasks}.`,
  taskMap: 'Task map', mapView: 'Map view', zoom: (z: string) => `Zoom ${z}`, zoomOut: 'Zoom out', zoomIn: 'Zoom in', fit: (tasks: string, single: boolean) => single ? `Fit ${tasks}` : `Fit all ${tasks}`, current: 'Focus current work',
  moved: (where: string) => `View moved ${where}.`, left: 'left', up: 'up', down: 'down', right: 'right',
  sessionOnly: (text: string) => `${text}, session activity only`, groupPath: (path: string) => `Group: ${path}`,
  direct: (up: string, down: string) => `${up}, ${down}`, hiddenRelated: (n: string) => `${n} hidden by filters`, unlocksFor: (n: string) => `Unlocks ${n}`,
  relative: (name: string, rel: string) => `${name}. ${rel} of the selected task`, upstream: 'Upstream', downstream: 'Downstream',
  noCards: 'No task cards', emptyMap: 'Task map: no task cards', gone: 'The chosen group is no longer recorded.', noMatches: 'No tasks match these filters.', showAll: 'Show all tasks',
  selected: 'Selected task', select: 'Select a card to see its details.', noInspect: 'No task cards to inspect.', hidden: 'Hidden by filters',
  reason: 'Reason', next: 'Next action', assignment: 'Assignment', links: 'Links', reports: 'Reports', noReports: 'No reports recorded', activity: 'Session activity', hiddenSuffix: ' · hidden by filters',
  prerequisites: 'Prerequisites', dependents: 'Dependents',
  chain: (up: string, down: string) => `Highlighted on the map: ${up} it waits on, directly or through others, and ${down} waiting on it.`,
  groupContext: 'Group context', groupPrerequisites: 'Group prerequisites', groupLine: (title: string, deps: string) => `“${title}”: ${deps}`,
  keys: 'Arrows move · [ ] links · Esc clear · F fit · +/− zoom',
  groupDeps: (deps: string) => `Records its own prerequisites: ${deps}`, noGroupDeps: 'No group prerequisites recorded', groupMetadata: 'A group’s prerequisites are group metadata. They are not inherited by its tasks and are never drawn as arrows.',
  selectedMapTask: 'Selected map task',
  notReported: 'Not reported', invalid: 'Reported details could not be read',
  counts: {
    task: ['task', 'tasks', 'tasks', 'tasks'], arrow: ['arrow', 'arrows', 'arrows', 'arrows'],
    prerequisite: ['direct recorded prerequisite', 'direct recorded prerequisites', 'direct recorded prerequisites', 'direct recorded prerequisites'],
    dependent: ['direct dependent', 'direct dependents', 'direct dependents', 'direct dependents'], related: ['related task', 'related tasks', 'related tasks', 'related tasks'],
    upstream: ['upstream task', 'upstream tasks', 'upstream tasks', 'upstream tasks'], downstream: ['downstream task', 'downstream tasks', 'downstream tasks', 'downstream tasks'],
  },
};
const RU: typeof EN = {
  under: 'менее 1%', viewList: 'Показать списком', retry: 'Повторить', heading: 'Карта зависимостей',
  closeDetails: 'Закрыть сведения о задаче', helpTitle: 'Справка и фильтры карты',
  needsYou: 'Нужно ваше участие', clearFilters: 'Сбросить', openSession: 'Открыть сессию',
  stateCounts: (p, w, b, d, s) => `Не начато: ${p}; в работе: ${w}; заблокировано: ${b}; выполнено: ${d}; пропущено: ${s}`,
  touchHelp: 'Тап: выбор · фон: сброс · сдвиг · щипок: масштаб',
  arrowKey: 'Синие штрихи: в работе по отчёту, а не прогресс. Черта: блок · Серые: пропуск · Зелёные: готово.',
  mapDescription: 'Перемещайтесь между карточками клавишами стрелок. Все клавиши перечислены в справке и фильтрах.',
  unavailable: 'Карта недоступна', notFound: 'Этот план больше не записан', error: 'Не удалось прочитать карту', updatingMap: 'Обновление карты…', loading: 'Загрузка карты…',
  inconsistent: 'Не удалось сопоставить текущий план с согласованной картиной зависимостей, поэтому прежняя карта больше не показана. Список задач не изменён.',
  unsupported: 'Сервис прогресса не предоставляет записанные зависимости, необходимые карте, поэтому ничего не нарисовано. Список задач не изменён.',
  missing: 'В хранилище прогресса больше нет этого плана. Выберите другой план или вернитесь к списку.',
  failed: 'Не удалось прочитать карту зависимостей. Вместо частичной картины ничего не показано.', updating: 'Обновление…',
  changed: ' План изменился во время чтения карты. Ожидание согласованной картины; частичная карта не показана.',
  waitingPicture: 'Ожидание полного плана и его записанных зависимостей. Карта появится, когда они совпадут.',
  revision: r => `Редакция ${r}`, showing: r => `Показана редакция ${r}.`,
  latestFailed: r => `Не удалось прочитать новую карту. Показана редакция ${r} по последнему отчёту; «Готова» и «Открывает далее» скрыты до успешного чтения.`,
  retained: r => ` Показана редакция ${r} по последнему отчёту. «Готова» и «Открывает далее» скрыты до сопоставления нового отчёта.`,
  work: 'Текущая работа', working: 'в работе', ready: 'готовы', blocked: 'заблокированы', readyAfter: 'Готова после этой',
  guidance: 'Только по записанным зависимостям; ни «Готова», ни «Открывает далее» не дают разрешения начинать.',
  closed: 'Этот план закрыт. Карточки показывают только сообщённый статус, без подсказок «Готова» и «Открывает далее».',
  groupsOnly: 'Нет карточек задач. В плане записаны только группы; их контекст указан ниже. ', noTasksYet: 'Нет карточек задач. В плане пока не записаны задачи. ',
  noPrerequisites: 'Для этого плана не записаны зависимости', listOrder: '. Карточки расположены в порядке списка, без стрелок.',
  noTaskPrerequisites: 'Зависимости между задачами не записаны', groupArrows: '. Зависимости групп указаны как контекст групп и никогда не рисуются стрелками.',
  arrows: 'Должна завершиться раньше →',
  filters: 'Фильтры карты', showTasks: 'Показать задачи', all: 'Все', unfinished: 'Незавершённые', allGroups: 'Все группы', noGroup: 'Группа не записана', groupGone: 'Выбранная группа больше не записана', group: 'Группа',
  filtered: (visible, tasks, _hidden, _arrows) => `Показано ${visible} из ${tasks}.`,
  allShown: (tasks, _arrows) => `Показаны все: ${tasks}.`,
  taskMap: 'Карта задач', mapView: 'Вид карты', zoom: z => `Масштаб ${z}`, zoomOut: 'Уменьшить', zoomIn: 'Увеличить', fit: tasks => `Вместить всё: ${tasks}`, current: 'Показать текущую работу',
  moved: where => `Карта сдвинута ${where}.`, left: 'влево', up: 'вверх', down: 'вниз', right: 'вправо',
  sessionOnly: text => `${text}, только активность сессии`, groupPath: path => `Группа: ${path}`,
  direct: (up, down) => `${up}, ${down}`, hiddenRelated: n => `Фильтрами скрыто: ${n}`, unlocksFor: n => `Открывает: ${n}`,
  relative: (name, rel) => `${name}. ${rel} относительно выбранной задачи`, upstream: 'Предшествующие', downstream: 'Последующие',
  noCards: 'Нет карточек задач', emptyMap: 'Карта задач: нет карточек', gone: 'Выбранная группа больше не записана.', noMatches: 'Нет задач по этим фильтрам.', showAll: 'Показать все задачи',
  selected: 'Выбранная задача', select: 'Выберите карточку, чтобы увидеть подробности.', noInspect: 'Нет карточек задач для просмотра.', hidden: 'Скрыта фильтрами',
  reason: 'Причина', next: 'Следующее действие', assignment: 'Назначение', links: 'Связи', reports: 'Отчёты', noReports: 'Отчёты не записаны', activity: 'Активность сессии', hiddenSuffix: ' · скрыта фильтрами',
  prerequisites: 'Зависимости', dependents: 'Зависимые задачи',
  chain: (up, down) => `Выделены на карте: ${up}, которых задача ожидает прямо или косвенно, и ${down}, ожидающих её.`,
  groupContext: 'Контекст групп', groupPrerequisites: 'Зависимости групп', groupLine: (title, deps) => `«${title}»: ${deps}`,
  keys: '←↑↓→ ход ·[ ] связи · Esc сброс · F всё · +/− масштаб',
  groupDeps: deps => `Собственные записанные зависимости: ${deps}`, noGroupDeps: 'Зависимости группы не записаны', groupMetadata: 'Зависимости группы — метаданные группы. Её задачи не наследуют их, и они никогда не рисуются стрелками.',
  selectedMapTask: 'Выбранная задача карты',
  notReported: 'Не сообщено', invalid: 'Не удалось прочитать сообщённые сведения',
  counts: {
    task: ['задача', 'задачи', 'задач', 'задачи'], arrow: ['стрелка', 'стрелки', 'стрелок', 'стрелки'],
    prerequisite: ['прямая записанная зависимость', 'прямые записанные зависимости', 'прямых записанных зависимостей', 'прямой записанной зависимости'],
    dependent: ['прямая зависимая задача', 'прямые зависимые задачи', 'прямых зависимых задач', 'прямой зависимой задачи'], related: ['связанная задача', 'связанные задачи', 'связанных задач', 'связанной задачи'],
    upstream: ['предшествующая задача', 'предшествующие задачи', 'предшествующих задач', 'предшествующей задачи'], downstream: ['последующая задача', 'последующие задачи', 'последующих задач', 'последующей задачи'],
  },
};
const ZH: typeof EN = {
  touchHelp: '触控：轻点选中 · 点背景清除 · 拖动平移 · 双指缩放',
  under: '低于 1%', viewList: '查看列表', retry: '重试', heading: '依赖图',
  closeDetails: '关闭任务详情', helpTitle: '依赖图帮助和筛选',
  needsYou: '需要你处理', clearFilters: '清除', openSession: '打开会话',
  stateCounts: (p, w, b, d, s) => `未开始 ${p}，进行中 ${w}，受阻 ${b}，已完成 ${d}，已跳过 ${s}`,
  arrowKey: '蓝色虚线：报告中的进行状态，不代表实际进度。横杠：受阻 · 灰色虚线：已跳过 · 绿色：已完成。',
  mapDescription: '使用方向键浏览卡片。打开帮助和筛选可查看全部按键。',
  unavailable: '依赖图不可用', notFound: '此计划已无记录', error: '无法读取依赖图', updatingMap: '正在更新依赖图…', loading: '正在加载依赖图…',
  inconsistent: '当前计划无法匹配一致的依赖图，因此不再显示之前的图。任务列表不受影响。',
  unsupported: '进度服务无法提供此依赖图所需的已记录前置任务，因此不绘制任何内容。任务列表不受影响。',
  missing: '进度存储中已没有此计划。请选择其他计划或返回列表。',
  failed: '无法读取依赖图。为避免显示不完整的图，当前不显示任何内容。', updating: '正在更新…',
  changed: ' 读取依赖图时计划发生了变化。正在等待一致的图，不会绘制不完整的内容。',
  waitingPicture: '正在等待完整计划及其已记录的前置任务。两者一致之前不会绘制任何内容。',
  revision: r => `修订 ${r}`, showing: r => `正在显示修订 ${r}。`,
  latestFailed: r => `无法读取最新依赖图。当前显示上次报告的修订 ${r}；读取成功前隐藏“已就绪”和“接下来可解锁”。`,
  retained: r => ` 当前显示上次报告的修订 ${r}。匹配较新报告前隐藏“已就绪”和“接下来可解锁”。`,
  work: '当前工作', working: '进行中', ready: '已就绪', blocked: '受阻', readyAfter: '此任务完成后就绪',
  guidance: '仅依据已记录的前置任务；“已就绪”和“接下来可解锁”均不是开始工作的许可。',
  closed: '此计划已关闭。卡片仅显示报告状态，不显示“已就绪”或“接下来可解锁”提示。',
  groupsOnly: '没有任务卡片。此计划仅记录了分组；其背景信息列于下方。 ', noTasksYet: '没有任务卡片。此计划尚未记录任务。 ',
  noPrerequisites: '此计划未记录前置任务', listOrder: '。卡片按列表顺序排列，没有箭头。',
  noTaskPrerequisites: '未记录任务之间的前置任务', groupArrows: '。分组前置任务列为分组背景信息，不绘制为箭头。',
  arrows: '必须先完成 →',
  filters: '依赖图筛选', showTasks: '显示任务', all: '显示全部', unfinished: '未完成', allGroups: '所有分组', noGroup: '未记录分组', groupGone: '所选分组已无记录', group: '分组',
  filtered: (visible, tasks, _hidden, _arrows) => `显示 ${tasks} 中的 ${visible}。`,
  allShown: (tasks, _arrows) => `显示全部 ${tasks}。`,
  taskMap: '任务依赖图', mapView: '依赖图视图', zoom: z => `缩放 ${z}`, zoomOut: '缩小', zoomIn: '放大', fit: tasks => `全部适配：${tasks}`, current: '聚焦当前工作',
  moved: where => `视图已向${where}移动。`, left: '左', up: '上', down: '下', right: '右',
  sessionOnly: text => `${text}，仅表示会话活动`, groupPath: path => `分组：${path}`,
  direct: (up, down) => `${up}，${down}`, hiddenRelated: n => `被筛选条件隐藏 ${n}`, unlocksFor: n => `可解锁 ${n}`,
  relative: (name, rel) => `${name}。所选任务的${rel}`, upstream: '上游', downstream: '下游',
  noCards: '没有任务卡片', emptyMap: '任务依赖图：没有任务卡片', gone: '所选分组已无记录。', noMatches: '没有任务符合这些筛选条件。', showAll: '显示全部任务',
  selected: '所选任务', select: '选择卡片以查看详情。', noInspect: '没有可查看的任务卡片。', hidden: '被筛选条件隐藏',
  reason: '原因', next: '下一步', assignment: '分配', links: '关联', reports: '报告', noReports: '未记录报告', activity: '会话活动', hiddenSuffix: ' · 被筛选条件隐藏',
  prerequisites: '前置任务', dependents: '后续任务',
  chain: (up, down) => `图中已突出显示：此任务直接或间接等待的 ${up}，以及等待此任务的 ${down}。`,
  groupContext: '分组背景', groupPrerequisites: '分组前置任务', groupLine: (title, deps) => `“${title}”：${deps}`,
  keys: '方向键移动 · [ ] 关联 · Esc 清除 · F 全图 · +/− 缩放',
  groupDeps: deps => `记录了自身的前置任务：${deps}`, noGroupDeps: '未记录分组前置任务', groupMetadata: '分组的前置任务是分组元数据。任务不会继承这些前置任务，它们也不会绘制为箭头。',
  selectedMapTask: '所选依赖图任务',
  notReported: '未报告', invalid: '无法读取报告的详情',
  counts: {
    task: ['个任务', '个任务', '个任务', '个任务'], arrow: ['条箭头', '条箭头', '条箭头', '条箭头'],
    prerequisite: ['个直接已记录的前置任务', '个直接已记录的前置任务', '个直接已记录的前置任务', '个直接已记录的前置任务'],
    dependent: ['个直接后续任务', '个直接后续任务', '个直接后续任务', '个直接后续任务'], related: ['个关联任务', '个关联任务', '个关联任务', '个关联任务'],
    upstream: ['个上游任务', '个上游任务', '个上游任务', '个上游任务'], downstream: ['个下游任务', '个下游任务', '个下游任务', '个下游任务'],
  },
};
export const COPY: Record<InterfaceLanguage, typeof EN> = { en: EN, ru: RU, 'zh-CN': ZH };
/** Made once for each language: a card's name asks for several plurals, and a plan can have a thousand cards. */
const pluralRules = new Map<InterfaceLanguage, Intl.PluralRules>();
function mapNoun(n: number, kind: keyof typeof EN.counts, language: InterfaceLanguage) {
  let rules = pluralRules.get(language);
  if (!rules) pluralRules.set(language, rules = new Intl.PluralRules(language));
  const category = rules.select(n);
  const index = ({ one: 0, few: 1, many: 2, other: 3 } as Record<string, number>)[category] ?? 3;
  return COPY[language].counts[kind][index];
}
export function mapNumber(n: number, language: InterfaceLanguage) {
  return language === 'en' ? String(n) : formatCount(n, language);
}
export function mapCount(n: number, kind: keyof typeof EN.counts, language: InterfaceLanguage) {
  return `${mapNumber(n, language)} ${mapNoun(n, kind, language)}`;
}
export const zoomText = (zoom: number, language: InterfaceLanguage) => zoom * 100 < 1 ? COPY[language].under : `${Math.round(zoom * 100)}%`;

/**
 * The selected task's one readiness note, or ''. The status word and the prerequisite rows (each
 * with its reported status) already say why a task is ready or waiting. A group reference or a
 * missing local ID keeps a pending task waiting without a row, so only then does it say why;
 * the map header already covers partial cross-plan coverage.
 */
export function readinessNote(item: ItemView, fact: DerivedTask | undefined, guidance: boolean, language: InterfaceLanguage = 'en'): string {
  const unlisted = fact?.prerequisites.some(p => p.kind === 'not-task' || (p.kind === 'unresolved' && p.plan === undefined));
  return item.status === 'pending' && guidance && unlisted ? INCOMPLETE_PREREQUISITES[language] : '';
}

export function blockerPart(b: BlockerView | undefined, part: 'reason' | 'nextAction', language: InterfaceLanguage): string {
  const c = COPY[language];
  if (!b) return c.notReported;
  if (b.state === 'invalid') return c.invalid;
  return b[part] ?? c.notReported;
}
