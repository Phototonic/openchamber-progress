import type { HistoryMapLink } from './history-map-reading.ts';
import { recordedLabel } from './components.ts';
import { readTaskHistory } from './source.ts';
import { taskReportView, openTaskReport } from './task-report-view.ts';
import type { PlanView, PlanDetail } from './model.ts';
import type { ViewContext } from './view-context.ts';

export function taskHistoryReading<U>(vc: ViewContext<U>, plan: PlanView, showHistory: () => void, mapLink?: HistoryMapLink) {
  const historyRequest = vc.read && vc.health?.taskHistory === 1 && vc.env.view.fresh
    ? { storeId: vc.read.storeId, binding: vc.read.binding, source: plan.sourceId, plan: plan.id, through: plan.revision, cleanupRev: plan.cleanup?.revision ?? 0 } : null;
  const loadTask = (item: string, active: () => boolean, cursor?: string) => readTaskHistory(vc.service(active), historyRequest!, item, cursor);
  const reading = vc.reading;
  const open = historyRequest && reading ? (item: string) => {
    openTaskReport(reading, JSON.stringify(historyRequest), item, loadTask);
    showHistory();
  } : undefined;
  const taskPicker = (detail: PlanDetail) => detail.key === plan.key && detail.revision === plan.revision && historyRequest && reading
    ? taskReportView(detail, reading, JSON.stringify(historyRequest), vc.env.locale, recordedLabel(plan, vc.env), loadTask, mapLink) : null;
  return { open, taskPicker };
}
