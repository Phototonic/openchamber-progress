import type { Item, Lifecycle, PlanRead, ReportedDurations } from '../shared/progress.ts';

/** No SQL of its own: consume only consecutive admitted snapshots of the shared walk. */
export function reportedDurationWalk(detail: Pick<PlanRead, 'contributions'>, now: number) {
  const first = detail.contributions.data[0];
  const start = first?.revision === 1 && typeof first.reportedAt === 'string' ? Date.parse(first.reportedAt) : NaN;
  const firstReport = Number.isFinite(start) && new Date(start).toISOString() === first.reportedAt ? start : NaN;
  const doneMs: ReportedDurations['doneMs'] = Object.create(null);
  const result: ReportedDurations = { planMs: null, doneMs };
  const pending = new Map<string, { done: number; inDone: boolean; working?: number }>();
  let needsPredecessor = false;

  const span = (from: number, to: number): number | null => {
    const ms = to - from;
    return from <= now && to <= now && Number.isSafeInteger(ms) && ms > 0 ? ms : null;
  };
  const resolve = (id: string, attempt: { working?: number; done: number }) => {
    const ms = attempt.working === undefined ? null : span(attempt.working, attempt.done);
    if (ms !== null) doneMs[id] = ms;
    pending.delete(id);
  };

  return {
    result,
    get needsHistory() { return needsPredecessor || pending.size > 0; },
    observe(current: boolean, revision: number, lifecycle: Lifecycle, time: number, userCancel: boolean, items: ReadonlyMap<string, Pick<Item, 'kind' | 'status'>>) {
      if (current) {
        needsPredecessor = userCancel && lifecycle === 'cancelled' && revision > 1 && Number.isFinite(firstReport);
        if (!userCancel && revision > 1) result.planMs = span(firstReport, time);
        for (const [id, item] of items) {
          if (item.kind === 'task' && item.status === 'done') pending.set(id, { done: time, inDone: true });
        }
      } else {
        if (needsPredecessor) {
          needsPredecessor = false;
          // Cancellation closes an active plan without a report; automatic binding
          // already preserves the last report's time in the predecessor snapshot.
          if (!userCancel && lifecycle === 'active' && revision > 1) result.planMs = span(firstReport, time);
        }
        for (const [id, attempt] of pending) {
          const item = items.get(id);
          const status = item?.kind === 'task' ? item.status : undefined;
          if (attempt.inDone && status === 'done') {
            attempt.done = time;
            continue;
          }
          attempt.inDone = false;
          if (lifecycle !== 'active' || status === undefined || status === 'done' || status === 'skipped') {
            resolve(id, attempt);
          } else if (status === 'working') {
            attempt.working = time;
          }
        }
      }
      if (revision === 1) for (const [id, attempt] of pending) resolve(id, attempt);
    },
  };
}
