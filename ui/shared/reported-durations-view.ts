// Reported durations (docs/ui.md): one fixed figure in the selected-plan header and one on each
// Done row. Values come only from complete matching detail; nothing here reads a clock, and the
// labels carry no `data-elapsed`/`data-age` hook, so the label ticker never advances them.
import { elapsedText } from './format.ts';
import { resolveLanguage, type InterfaceLanguage } from './i18n.ts';
import type { ItemView, PlanDetail, PlanView } from './model.ts';

const COPY = {
  en: {
    ranFor: (t: string) => `Ran for ${t} between reports`,
    soFar: (t: string) => `${t} between first and latest report`,
    planUnknown: 'Run time unknown',
    planHelp: 'Wall time from the plan’s first report to its latest. Parallel work counts once, and it doesn’t grow between reports.',
    planUnknownHelp: 'The reports don’t establish how long this plan ran.',
    taskPrefix: 'Reported time: ', taskUnknownPrefix: 'Reported ', taskUnknown: 'time unknown',
    taskHelp: 'Wall time from the first in-progress report of this attempt to the report that marked it done, including waits. Not active work time.',
    taskUnknownHelp: 'The reports don’t establish how long this task took.',
  },
  ru: {
    ranFor: (t: string) => `Длился ${t} по отчётам`,
    soFar: (t: string) => `${t} от первого до последнего отчёта`,
    planUnknown: 'Длительность неизвестна',
    planHelp: 'Время от первого до последнего отчёта по плану. Параллельная работа учитывается один раз, а между отчётами время не растёт.',
    planUnknownHelp: 'По отчётам нельзя установить, сколько длился план.',
    taskPrefix: 'Время по отчётам: ', taskUnknownPrefix: 'По отчётам ', taskUnknown: 'время неизвестно',
    taskHelp: 'Время от первого отчёта «в работе» в этой попытке до отчёта о выполнении, включая ожидание. Это не время активной работы.',
    taskUnknownHelp: 'По отчётам нельзя установить, сколько заняла эта задача.',
  },
  'zh-CN': {
    ranFor: (t: string) => `按报告历时 ${t}`,
    soFar: (t: string) => `首次至最新报告间隔 ${t}`,
    planUnknown: '历时未知',
    planHelp: '从计划首次报告到最新报告的时间。并行工作只计一次，两次报告之间不会增长。',
    planUnknownHelp: '报告无法确定此计划的历时。',
    taskPrefix: '报告用时：', taskUnknownPrefix: '报告', taskUnknown: '用时未知',
    taskHelp: '从本次尝试首次报告进行中到报告完成的时间，包括等待，并非实际工作时长。',
    taskUnknownHelp: '报告无法确定此任务的用时。',
  },
} satisfies Record<InterfaceLanguage, unknown>;

const copyFor = (locale: string) => COPY[resolveLanguage('auto', locale)];
/** ISO 8601 duration for `<time datetime>`, whole seconds. */
const isoDuration = (ms: number) => `PT${Math.floor(ms / 1000)}S`;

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
 * The selected plan's first-to-latest reported span, for the rail/board header meta line. Null
 * without complete detail at the plan's revision (loading, error and stale states keep their own
 * wording). Missing support or proof reads as unknown, never zero.
 */
export function planSpanLabel(plan: Pick<PlanView, 'lifecycle' | 'revision'>, detail: Pick<PlanDetail, 'revision' | 'reportedDurations'> | null, locale: string) {
  if (!detail || detail.revision !== plan.revision) return null;
  const t = copyFor(locale);
  const ms = detail.reportedDurations?.planMs ?? null;
  const text = ms === null ? null : elapsedText(ms, locale);
  const node = label('ap-span', text === null ? null : ms, 'plan-reported-span');
  node.textContent = text === null ? t.planUnknown : plan.lifecycle === 'active' ? t.soFar(text) : t.ranFor(text);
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
