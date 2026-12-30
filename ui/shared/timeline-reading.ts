// The one bounded read behind a plan's timeline (docs/ui/document-history.md, Timeline), shared by the strip under the map and by
// History. What was read belongs to the reading of the plan: nothing is stored, and a reply for another plan, store or cleanup
// state is dropped.
import type { PlanView } from './model.ts';
import { readTimelinePage, type ReadFailure } from './source.ts';
import { joinTimeline, pageData, TIMELINE_PAGES, TIMELINE_WINDOW, trimTimeline, type TimelineData, type TimelineVisit } from './timeline-model.ts';
import { ROWS } from './timeline-view.ts';
import type { ViewContext } from './view-context.ts';

export interface TimelineReading {
  /** This reading of the plan: another store, binding or cleanup state is another one. */
  scope: string;
  data: TimelineData | null;
  loading: boolean;
  failure: ReadFailure | null;
  /** Task rows shown in History. */
  rows: number;
  retry(): void;
  more(rows: number, first: string): void;
}
/** Whatever draws the timeline carries this: a read goes on only while one of them is on screen. */
const SHOWN = '[data-timeline]';

/** Null where the service has no timeline. `runsRevision`: the newest run records this frame has seen, where runs are drawn. */
export function planTimeline<U>(vc: ViewContext<U>, plan: PlanView, runsRevision: number | null): TimelineReading | null {
  const { reading, read, env } = vc;
  if (!reading || !read || vc.health && vc.health.planTimeline !== 1) return null;
  const scope = JSON.stringify([read.storeId, read.binding, plan.key, plan.cleanup?.revision ?? 0]), before = reading.timeline;
  let visit: TimelineVisit = before?.scope === scope ? before : { scope, data: null, loading: null, failed: null, rows: ROWS };
  // Health is missing while the service cannot be reached; what was read stays on screen as the rest of the page does.
  if (!vc.health && !visit.data) return null;
  const own = () => { const v = reading.current()?.timeline; return v?.scope === scope ? v : null; };

  const { data } = visit, target = plan.revision;
  const wanted = !data || data.revision < target || data.runs !== null && runsRevision !== null && runsRevision > data.runs.revision;
  if (wanted && !visit.loading && visit.failed?.revision !== target && vc.health && env.view.fresh) {
    const claim = {};
    visit = { ...visit, loading: claim, failed: null };
    const current = () => own()?.loading === claim && document.visibilityState !== 'hidden' && !!document.querySelector(SHOWN);
    const request = { storeId: read.storeId, binding: read.binding, source: plan.sourceId, plan: plan.id, cleanupRev: plan.cleanup?.revision ?? 0, revision: target };
    // After this paint is attached: `current` asks whether the timeline is still on screen.
    queueMicrotask(() => void load().then(function settle(result) {
      const now = own();
      if (now?.loading !== claim) return;
      // Dropped while hidden: the claim stands, so no paint starts another read until the frame is visible again.
      if (!result && document.visibilityState === 'hidden') { document.addEventListener('visibilitychange', () => settle(result), { once: true }); return; }
      const failure = result && 'failure' in result ? result.failure : null;
      reading.remember({ timeline: { ...now, loading: null, ...(failure ? { failed: { revision: target, failure } } : result ? { data: result as TimelineData, failed: null } : {}) } });
      // Nothing drew the timeline any more: the next paint that does asks again, and this one repaints nothing.
      if (result || document.querySelector(SHOWN)) vc.invalidate();
    }));
    /** The replies from the newest report down to `after`. `whole`: they reached it, and each joined the one before. */
    const down = async (after: number): Promise<{ data: TimelineData; whole: boolean } | { failure: ReadFailure } | null> => {
      let joined: TimelineData | null = null, from: number | null = target;
      for (let pages = 0; from !== null && pages < TIMELINE_PAGES; pages++) {
        if (!current()) return null;
        const reply = await readTimelinePage(vc.service(current), { ...request, from, after });
        if (!current()) return null;
        if (!reply.ok) return { failure: reply.failure };
        const more = joinTimeline(joined, pageData(reply.value));
        // Nothing says what happened between the two: the timeline is cut here.
        if (!more) break;
        joined = more; from = reply.value.next;
      }
      return joined && { data: joined, whole: from === null };
    };
    const load = async (): Promise<TimelineData | { failure: ReadFailure } | null> => {
      // Only what is newer than the timeline on screen is read again, down to its newest report.
      const newest = data?.reports[0]?.revision;
      if (data && newest !== undefined && data.revision <= target && target - newest < TIMELINE_WINDOW) {
        const top = await down(newest);
        if (!top || 'failure' in top) return top;
        const joined = top.whole ? joinTimeline(top.data, data) : null;
        if (joined) return trimTimeline(joined);
        // A hole between the new reports and the old ones is never papered over: the window is read again.
      }
      const all = await down(Math.max(1, target - TIMELINE_WINDOW + 1));
      return all && ('failure' in all ? all : trimTimeline(all.data));
    };
  }
  if (visit !== before) reading.remember({ timeline: visit });
  return {
    scope, data, loading: !!visit.loading, failure: visit.failed?.failure ?? null, rows: visit.rows,
    retry: () => { const v = own(); if (v) reading.set({ timeline: { ...v, failed: null } }); },
    more: (rows, first) => { const v = own(); if (v) reading.set({ timeline: { ...v, rows } }, root => root.querySelector<HTMLElement>(`[data-testid="${CSS.escape(first)}"] summary`)?.focus({ preventScroll: true })); },
  };
}
