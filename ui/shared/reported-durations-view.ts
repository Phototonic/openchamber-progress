// Reported durations (docs/ui/tasks.md): one fixed figure in the selected-plan header and one on each
// Done row. Values come only from complete matching detail; nothing here reads a clock, and the
// labels carry no `data-elapsed`/`data-age` hook, so the label ticker never advances them.
import { elapsedText } from './format.ts';
import { resolveLanguage, type InterfaceLanguage } from './i18n.ts';
import type { ItemView, PlanDetail, PlanView } from './model.ts';

const COPY = {
  en: {
    ranFor: (t: string) => `Ran for ${t} between reports`,
    planUnknown: 'Run time unknown',
    planHelp: 'Wall time from the plan’s first report to its last. Parallel work counts once; it isn’t a sum of task times.',
    planUnknownHelp: 'The reports don’t establish how long this plan ran.',
    taskPrefix: 'Reported time: ', taskUnknownPrefix: 'Reported ', taskUnknown: 'time unknown',
    taskHelp: 'Wall time from the first in-progress report of this attempt to the report that marked it done, including waits. Not active work time.',
    taskUnknownHelp: 'The reports don’t establish how long this task took.',
  },
  ru: {
    ranFor: (t: string) => `Длился ${t} по отчётам`,
    planUnknown: 'Длительность неизвестна',
    planHelp: 'Время от первого до последнего отчёта по плану. Параллельная работа учитывается один раз; это не сумма времени задач.',
    planUnknownHelp: 'По отчётам нельзя установить, сколько длился план.',
    taskPrefix: 'Время по отчётам: ', taskUnknownPrefix: 'По отчётам ', taskUnknown: 'время неизвестно',
    taskHelp: 'Время от первого отчёта «в работе» в этой попытке до отчёта о выполнении, включая ожидание. Это не время активной работы.',
    taskUnknownHelp: 'По отчётам нельзя установить, сколько заняла эта задача.',
  },
  'zh-CN': {
    ranFor: (t: string) => `按报告历时 ${t}`,
    planUnknown: '历时未知',
    planHelp: '从计划首次报告到最后一次报告的时间。并行工作只计一次，并非各任务用时之和。',
    planUnknownHelp: '报告无法确定此计划的历时。',
    taskPrefix: '报告用时：', taskUnknownPrefix: '报告', taskUnknown: '用时未知',
    taskHelp: '从本次尝试首次报告进行中到报告完成的时间，包括等待，并非实际工作时长。',
    taskUnknownHelp: '报告无法确定此任务的用时。',
  },
} satisfies Record<InterfaceLanguage, unknown>;

const copyFor = (locale: string) => COPY[resolveLanguage('auto', locale)];
/**
 * ISO 8601 duration for `<time datetime>` with exact milliseconds ("PT0.5S", "PT1.234S", "PT480S").
 * Integer arithmetic, not `ms / 1000`: every positive safe integer stays exact, with at most three
 * decimals and never exponent notation.
 */
const isoDuration = (ms: number) => {
  const rest = ms % 1000;
  const fraction = String(rest).padStart(3, '0').replace(/0+$/, '');
  return `PT${(ms - rest) / 1000}${fraction ? `.${fraction}` : ''}S`;
};

function label(className: string, ms: number | null, testid: string) {
  const node = ms === null ? document.createElement('span') : document.createElement('time');
  node.className = className;
  node.dataset.testid = testid;
  node.dataset.duration = ms === null ? 'unknown' : String(ms);
  if (ms === null) node.dataset.kind = 'unknown';
  else (node as HTMLTimeElement).dateTime = isoDuration(ms);
  return node;
}

/**
 * A closed plan's first-to-last reported span, for the rail/board header meta line. Null for an
 * active plan (a first-to-latest span can read lower than a live task timer, so it is not shown
 * until the plan closes) and without complete detail at the plan's revision (loading, error and
 * stale states keep their own wording). Missing support or proof reads as unknown, never zero.
 */
export function planSpanLabel(plan: Pick<PlanView, 'lifecycle' | 'revision'>, detail: Pick<PlanDetail, 'revision' | 'reportedDurations'> | null, locale: string) {
  if (plan.lifecycle === 'active' || !detail || detail.revision !== plan.revision) return null;
  const t = copyFor(locale);
  const ms = detail.reportedDurations?.planMs ?? null;
  const text = ms === null ? null : elapsedText(ms, locale);
  const node = label('ap-span', text === null ? null : ms, 'plan-reported-span');
  node.textContent = text === null ? t.planUnknown : t.ranFor(text);
  node.title = text === null ? t.planUnknownHelp : t.planHelp;
  return node;
}

/** A Done row's reported span, for the collapsed row line. Skipped, open and group rows get none. */
export function doneSpanLabel(item: Pick<ItemView, 'id' | 'kind' | 'status'>, detail: Pick<PlanDetail, 'reportedDurations'>, locale: string) {
  if (item.kind !== 'task' || item.status !== 'done') return null;
  const t = copyFor(locale);
  const ms = detail.reportedDurations?.doneMs.get(item.id) ?? null;
  const text = ms === null ? null : elapsedText(ms, locale);
  const node = label('ap-elapsed', text === null ? null : ms, `done-time-${item.id}`);
  const sr = document.createElement('span');
  sr.className = 'ap-sr';
  sr.textContent = text === null ? t.taskUnknownPrefix : t.taskPrefix;
  node.append(sr, text ?? t.taskUnknown);
  node.title = text === null ? t.taskUnknownHelp : t.taskHelp;
  return node;
}
