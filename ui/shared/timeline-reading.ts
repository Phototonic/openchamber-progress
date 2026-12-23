// The Timeline choice of a plan's History and its own bounded read (docs/ui/document-history.md, Timeline). The choice and what
// was read belong to the reading of the plan: nothing is stored, and a reply for another plan, store or cleanup state is dropped.
import { recordedLabel, testid } from './components.ts';
import type { PlanView } from './model.ts';
import { readTimelinePage, type ReadFailure } from './source.ts';
import { joinTimeline, pageData, TIMELINE_PAGES, TIMELINE_WINDOW, trimTimeline, type TimelineData, type TimelineVisit } from './timeline-model.ts';
import { ROWS, timelineBlock, timelineChoice } from './timeline-view.ts';
import type { ReadingView, ViewContext } from './view-context.ts';

/** A task's report history belongs to Updates, so opening one leaves the Timeline. */
export function showUpdates(reading: ReadingView | null) {
  const visit = reading?.current()?.timeline;
  if (visit?.chosen) reading!.remember({ timeline: { ...visit, chosen: false } });
}

/** Null where the service has no Timeline. `body` null: Updates is shown. `runsRevision`: the newest run records this frame has seen. */
export function historyTimeline<U>(vc: ViewContext<U>, plan: PlanView, runsRevision: number | null): { choice: HTMLElement; body: HTMLElement | null } | null {
  const { reading, read, env } = vc, locale = env.locale;
  if (!reading || !read || vc.health && vc.health.planTimeline !== 1) return null;
  const scope = JSON.stringify([read.storeId, read.binding, plan.key, plan.cleanup?.revision ?? 0]), before = reading.timeline;
  const fresh = (chosen: boolean): TimelineVisit => ({ scope, chosen, data: null, loading: null, failed: null, rows: ROWS });
  let visit = before?.scope === scope ? before : fresh(before?.chosen ?? false);
  // Health is missing while the service cannot be reached; what was read stays on screen as the rest of the page does.
  if (!vc.health && !visit.data) return null;
  const own = () => { const v = reading.current()?.timeline; return v?.scope === scope ? v : null; };
  const choose = (chosen: boolean) => reading.set({ timeline: { ...(own() ?? fresh(chosen)), chosen, loading: null, failed: null } });
  const choice = timelineChoice(visit.chosen, choose, locale);
  if (!visit.chosen) return { choice, body: null };

  const { data } = visit, target = plan.revision;
  const wanted = !data || data.revision < target || data.runs !== null && runsRevision !== null && runsRevision > data.runs.revision;
  if (wanted && !visit.loading && visit.failed?.revision !== target && vc.health && env.view.fresh) {
    const claim = {};
    visit = { ...visit, loading: claim, failed: null };
    const current = () => own()?.loading === claim && document.visibilityState !== 'hidden' && !!document.querySelector('[data-testid="history-timeline-view"]');
    const request = { storeId: read.storeId, binding: read.binding, source: plan.sourceId, plan: plan.id, cleanupRev: plan.cleanup?.revision ?? 0, revision: target };
    // After this paint is attached: `current` asks whether the Timeline is still on screen.
    queueMicrotask(() => void load().then(function settle(result) {
      const now = own();
      if (now?.loading !== claim) return;
      // Dropped while hidden: the claim stands, so no paint starts another read until the frame is visible again.
      if (!result && document.visibilityState === 'hidden') { document.addEventListener('visibilitychange', () => settle(result), { once: true }); return; }
      const failure = result && 'failure' in result ? result.failure : null;
      reading.remember({ timeline: { ...now, loading: null, ...(failure ? { failed: { revision: target, failure } } : result ? { data: result as TimelineData, failed: null } : {}) } });
      vc.invalidate();
    }));
    const load = async (): Promise<TimelineData | { failure: ReadFailure } | null> => {
      // Only what is newer than the timeline on screen is read again.
      const known = data && data.revision <= target && target - data.revision < TIMELINE_WINDOW ? data : null;
      const after = known ? known.revision : Math.max(1, target - TIMELINE_WINDOW + 1);
      let joined: TimelineData | null = null, from: number | null = target;
      for (let pages = 0; from !== null && pages < TIMELINE_PAGES; pages++) {
        if (!current()) return null;
        const reply = await readTimelinePage(vc.service(current), { ...request, from, after });
        if (!current()) return null;
        if (!reply.ok) return { failure: reply.failure };
        joined = joinTimeline(joined, pageData(reply.value));
        from = reply.value.next;
      }
      // A hole between the new reports and the old ones is never papered over.
      return joined && trimTimeline(known && from === null ? joinTimeline(joined, known) : joined);
    };
  }
  if (visit !== before) reading.remember({ timeline: visit });
  const detail = vc.detail(plan);
  const body = testid(timelineBlock({
    data, loading: !!visit.loading, failure: visit.failed?.failure ?? null, detail: detail?.state === 'ready' ? detail.value : null, rows: visit.rows,
    locale, label: recordedLabel(plan, env),
    retry: () => { const v = own(); if (v) reading.set({ timeline: { ...v, failed: null } }); },
    more: (rows, first) => { const v = own(); if (v) reading.set({ timeline: { ...v, rows } }, root => root.querySelector<HTMLElement>(`[data-testid="${CSS.escape(first)}"] summary`)?.focus({ preventScroll: true })); },
  }), 'history-timeline-view');
  return { choice, body };
}
