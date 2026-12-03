import { elapsedText } from './format.ts';
import type { InterfaceLanguage } from './i18n.ts';
import type { PlanDetail, PlanView } from './model.ts';
import { planSpanLabel } from './reported-durations-view.ts';

export function completedTaskSpans(detail: PlanDetail) {
  const done = detail.items.filter(item => item.kind === 'task' && item.status === 'done');
  const times = done.flatMap(item => detail.reportedDurations?.doneMs.get(item.id) ?? []).sort((a, b) => a - b);
  const mid = Math.floor(times.length / 2);
  const median = times.length ? (times[mid] + times[Math.floor((times.length - 1) / 2)]) / 2 : null;
  return { known: times.length, total: done.length, median };
}

export function closedPlanInsights(plan: PlanView, detail: PlanDetail, locale: InterfaceLanguage) {
  if (plan.lifecycle === 'active' || detail.key !== plan.key || detail.revision !== plan.revision) return null;
  const words = {
    en: ['Insights for this plan', 'Median reported span for completed tasks', 'Completed tasks with timing evidence', 'Unknown'],
    ru: ['Аналитика этого плана', 'Медианная длительность завершённых задач по отчётам', 'Завершённые задачи с данными о времени', 'Неизвестно'],
    'zh-CN': ['此计划的分析', '已完成任务的报告时长中位数', '有计时记录的已完成任务', '未知'],
  }[locale];
  const section = document.createElement('section');
  section.className = 'ap-section'; section.dataset.testid = 'closed-plan-insights';
  const title = document.createElement('h3'); title.className = 'ap-h'; title.textContent = words[0];
  const { known, total, median } = completedTaskSpans(detail);
  const span = planSpanLabel(plan, detail, locale);
  const figures = document.createElement('dl'); figures.className = 'ap-facts';
  for (const [name, value] of [[words[1], median === null ? words[3] : elapsedText(median, locale)], [words[2], `${known} / ${total}`]]) {
    const term = document.createElement('dt'), number = document.createElement('dd');
    term.textContent = name; number.textContent = value; figures.append(term, number);
  }
  section.append(title);
  if (span) section.append(span);
  section.append(figures); return section;
}
