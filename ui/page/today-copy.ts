// The words of the board's Today screen (today.ts).
import { formatCount } from '../shared/format.ts';
import type { InterfaceLanguage } from '../shared/i18n.ts';

/** `n` may be a lower bound: then it carries a plus sign. */
export interface Tally { n: number; exact: boolean }
export interface TodaySummary { tasks: Tally; plans: Tally; moving: Tally; quiet: number; waiting: Tally | null; blocked: Tally | null }

const tally = (t: Tally, locale: InterfaceLanguage) => `${formatCount(t.n, locale)}${t.exact ? '' : '+'}`;
const some = (t: Tally | null): t is Tally => !!t && (t.n > 0 || !t.exact);
const one = (t: Tally) => t.n === 1 && t.exact;
const list = (parts: (string | false)[]) => parts.filter(Boolean).join(', ');

export const TODAY_COPY = {
  en: {
    entry: 'Today', hint: 'What finished, what is moving, what waits for you', today: 'Today', yesterday: 'Yesterday', days: 'Day', back: 'Back to plans', about: 'About Today',
    help: 'Every project in one place, from what agents reported. A day runs from midnight to midnight on this device. Archived plans appear only on the day they closed.',
    summary: (s: TodaySummary) => `${list([`${tally(s.tasks, 'en')} ${one(s.tasks) ? 'task' : 'tasks'} finished`, some(s.plans) && `${tally(s.plans, 'en')} ${one(s.plans) ? 'plan' : 'plans'} closed`])}. Right now: ${list([
      `${tally(s.moving, 'en')} in progress${s.quiet ? ` (${formatCount(s.quiet, 'en')} quiet)` : ''}`, s.waiting ? `${tally(s.waiting, 'en')} waiting for you` : 'waiting for you unknown', some(s.blocked) && `${tally(s.blocked, 'en')} blocked on other work`])}.`,
    finished: 'Finished', moving: 'Moving', stuck: 'Stuck or waiting for you', now: 'right now',
    noneToday: 'Nothing finished yet today. A task shows up here as soon as an agent reports it done.', noneYesterday: 'Nothing was reported finished yesterday.',
    noneMoving: 'No task is reported in progress. Tasks an agent starts show up here.', noneStuck: 'Nothing is stuck and nothing waits for you.',
    maybeNone: 'Nothing found, but not everything could be read.',
    everywhere: 'All projects are shown here. The filters and search of the board stay as they are.', elsewhere: 'Plans recorded by another OpenCode setup are left out.',
    incomplete: 'Incomplete: some plans or reports couldn’t be read, so tasks or times may be missing.', stale: 'Couldn’t refresh; this may be out of date.', failed: 'Today couldn’t be loaded.', retry: 'Try again', again: 'Today loaded again',
    closed: { finished: (at: string) => `Finished at ${at}`, cancelled: (at: string) => `Cancelled at ${at}`, failed: (at: string) => `Failed at ${at}` }, archived: 'Archived',
    since: { open: 'Reopened since', skipped: 'Skipped since', removed: 'No longer in the plan' }, unknownTime: 'Time unknown', openPlan: (plan: string) => `Open ${plan}`,
    reported: 'Reported ', planReported: 'Plan last reported ', unknownWho: 'Session unknown',
    quiet: (n: number) => `Quiet: ${n} ${n === 1 ? 'task' : 'tasks'} in plans with no reports for 7 days`,
    all: (n: string) => `Show all ${n}`, next: (n: string) => `Show ${n} more`, more: (n: string) => `${n} more in this plan`, waits: 'Needs you', blocked: 'Blocked on other work', loadMore: 'Load more', partialWaits: 'More may be waiting.', hidden: (n: string) => `Hidden on this device: ${n}. Needs you lists them.`,
    gone: 'That plan is no longer here.', unread: 'That plan couldn’t be opened. Try again.', left: 'The row you were on is no longer shown',
  },
  ru: {
    entry: 'Сегодня', hint: 'Что завершено, что в работе, что ждёт вас', today: 'Сегодня', yesterday: 'Вчера', days: 'День', back: 'Назад к планам', about: 'О разделе «Сегодня»',
    help: 'Все проекты в одном месте, по отчётам агентов. День длится от полуночи до полуночи на этом устройстве. Архивные планы видны только в день закрытия.',
    summary: (s: TodaySummary) => `${list([`Завершено задач: ${tally(s.tasks, 'ru')}`, some(s.plans) && `закрыто планов: ${tally(s.plans, 'ru')}`])}. Сейчас: ${list([
      `в работе ${tally(s.moving, 'ru')}${s.quiet ? ` (без недавних отчётов: ${formatCount(s.quiet, 'ru')})` : ''}`, `ждут вас: ${s.waiting ? tally(s.waiting, 'ru') : 'неизвестно'}`, some(s.blocked) && `заблокировано другой работой: ${tally(s.blocked, 'ru')}`])}.`,
    finished: 'Завершено', moving: 'В работе', stuck: 'Застряло или ждёт вас', now: 'сейчас',
    noneToday: 'Сегодня пока ничего не завершено. Задача появится здесь, как только агент сообщит, что она готова.', noneYesterday: 'Вчера не было отчётов о завершённых задачах.',
    noneMoving: 'По отчётам сейчас нет задач в работе. Задачи, которые начнёт агент, появятся здесь.', noneStuck: 'Ничего не застряло, и ничто не ждёт вас.',
    maybeNone: 'Ничего не найдено, но прочитать удалось не всё.',
    everywhere: 'Здесь показаны все проекты. Фильтры и поиск на доске не меняются.', elsewhere: 'Планы, записанные другой установкой OpenCode, не показаны.',
    incomplete: 'Неполные данные: часть планов или отчётов не удалось прочитать, поэтому задач или времени может не хватать.', stale: 'Не удалось обновить; данные могли устареть.', failed: 'Не удалось загрузить раздел «Сегодня».', retry: 'Попробовать снова', again: 'Раздел «Сегодня» снова загружен',
    closed: { finished: (at: string) => `Завершён в ${at}`, cancelled: (at: string) => `Отменён в ${at}`, failed: (at: string) => `Закрыт с ошибкой в ${at}` }, archived: 'В архиве',
    since: { open: 'Позже открыта снова', skipped: 'Позже пропущена', removed: 'Больше нет в плане' }, unknownTime: 'Время неизвестно', openPlan: (plan: string) => `Открыть план «${plan}»`,
    reported: 'Отчёт: ', planReported: 'Последний отчёт плана: ', unknownWho: 'Сессия неизвестна',
    quiet: (n: number) => `Без отчётов 7 дней — задач в таких планах: ${formatCount(n, 'ru')}`,
    all: (n: string) => `Показать все: ${n}`, next: (n: string) => `Показать ещё ${n}`, more: (n: string) => `Ещё в этом плане: ${n}`, waits: 'Нужно ваше участие', blocked: 'Заблокировано другой работой', loadMore: 'Загрузить ещё', partialWaits: 'Могут ждать и другие задачи.', hidden: (n: string) => `Скрыто на этом устройстве: ${n}. Они есть в разделе «Нужно ваше участие».`,
    gone: 'Этого плана здесь больше нет.', unread: 'Не удалось открыть план. Попробуйте снова.', left: 'Строка больше не отображается',
  },
  'zh-CN': {
    entry: '今天', hint: '哪些已完成、哪些在进行、哪些在等你', today: '今天', yesterday: '昨天', days: '日期', back: '返回计划', about: '关于“今天”',
    help: '根据智能体的报告，在一处显示所有项目。一天按此设备的午夜到午夜计算。已归档的计划只在关闭当天显示。',
    summary: (s: TodaySummary) => `${[`已完成 ${tally(s.tasks, 'zh-CN')} 个任务`, some(s.plans) && `已关闭 ${tally(s.plans, 'zh-CN')} 个计划`].filter(Boolean).join('，')}。目前：${[
      `进行中 ${tally(s.moving, 'zh-CN')} 个${s.quiet ? `（其中 ${formatCount(s.quiet, 'zh-CN')} 个久无报告）` : ''}`, s.waiting ? `等你处理 ${tally(s.waiting, 'zh-CN')} 个` : '等你处理的数量未知', some(s.blocked) && `因其他工作受阻 ${tally(s.blocked, 'zh-CN')} 个`].filter(Boolean).join('，')}。`,
    finished: '已完成', moving: '进行中', stuck: '受阻或等你处理', now: '目前',
    noneToday: '今天还没有完成的任务。智能体报告完成后，任务会立即显示在这里。', noneYesterday: '昨天没有任务被报告为完成。',
    noneMoving: '目前没有任务被报告为进行中。智能体开始的任务会显示在这里。', noneStuck: '没有受阻的任务，也没有等你处理的事项。',
    maybeNone: '未找到内容，但并非所有数据都能读取。',
    everywhere: '此处显示所有项目。看板的筛选条件和搜索保持不变。', elsewhere: '由其他 OpenCode 环境记录的计划未包含在内。',
    incomplete: '数据不完整：部分计划或报告无法读取，因此可能缺少任务或时间。', stale: '无法刷新，内容可能已过时。', failed: '无法加载“今天”。', retry: '重试', again: '“今天”已重新加载',
    closed: { finished: (at: string) => `${at} 完成`, cancelled: (at: string) => `${at} 取消`, failed: (at: string) => `${at} 失败` }, archived: '已归档',
    since: { open: '之后重新打开', skipped: '之后已跳过', removed: '已不在计划中' }, unknownTime: '时间未知', openPlan: (plan: string) => `打开“${plan}”`,
    reported: '报告时间：', planReported: '计划上次报告：', unknownWho: '会话未知',
    quiet: (n: number) => `久无报告：${formatCount(n, 'zh-CN')} 个任务所在的计划已 7 天没有报告`,
    all: (n: string) => `显示全部 ${n} 个`, next: (n: string) => `再显示 ${n} 个`, more: (n: string) => `此计划中还有 ${n} 个`, waits: '需要你处理', blocked: '因其他工作受阻', loadMore: '加载更多', partialWaits: '可能还有其他等待事项。', hidden: (n: string) => `已在此设备上隐藏 ${n} 个，可在“需要你处理”中查看。`,
    gone: '该计划已不在此处。', unread: '无法打开该计划，请重试。', left: '原先所在行已不再显示',
  },
} satisfies Record<InterfaceLanguage, Record<string, unknown>>;
export type TodayCopy = (typeof TODAY_COPY)['en'];
export const todayCopy = (locale: InterfaceLanguage): TodayCopy => TODAY_COPY[locale];
