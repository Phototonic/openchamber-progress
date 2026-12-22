// The activity log a frame shows beside a plan's list: one visit at one revision, paged on request.
import type { PlanActivityState, PlanActivityView, PlanView, StoreRead } from './model.ts';
import { LIMITS, type PlanActivityRequest } from '../../shared/progress.ts';
import { readPlanActivity, type ServiceHost } from './source.ts';

/** What the activity log needs to know of the frame, and what it tells it. */
interface PlanActivityDeps {
  service: (current: () => boolean) => ServiceHost;
  /** The reader's action, or its reply, changed what is shown. */
  repaint: () => void;
}

/** The activity log of the plan shown as a list: one visit, which ends once a paint no longer claims it. */
export function createPlanActivity(deps: PlanActivityDeps) {
  let disposed = false;
  type ActivityVisit = { key: string; revision: number; value: PlanActivityState };
  let activity: ActivityVisit | null = null;
  let activityClaimed = false;
  /** `owner`: the account, store and view scope the plan is read under. */
  function claim(p: PlanView, r: Pick<StoreRead, 'storeId' | 'binding'>, owner: string): PlanActivityView {
    const request = { storeId: r.storeId, binding: r.binding, source: p.sourceId, plan: p.id, cleanupRev: p.cleanup?.revision ?? 0 };
    const key = JSON.stringify([owner, p.key, request.cleanupRev]);
    if (activity?.key !== key) activity = { key, revision: p.revision, value: { state: 'closed' } };
    const visit = activity;
    visit.revision = p.revision;
    activityClaimed = true;
    const live = () => !disposed && activity === visit && document.visibilityState !== 'hidden';
    return { value: visit.value, act: action => {
      if (!live()) return;
      const state = visit.value;
      if (action === 'close') { visit.value = { state: 'closed' }; deps.repaint(); return; }
      let through: number, pin: number;
      if (state.state === 'closed') {
        if (action !== 'open') return;
        through = pin = visit.revision;
      } else {
        pin = state.pin;
        if (action === 'retry' && state.state === 'failure') through = state.through;
        else if (action === 'older' && state.state === 'ready' && state.nextThrough !== null) through = state.nextThrough;
        else if (action === 'newer' && state.state === 'ready' && state.through < pin) through = Math.min(pin, state.through + LIMITS.pageSize);
        else return;
      }
      const pending = visit.value = { state: 'loading', pin, through };
      const current = () => live() && visit.value === pending;
      deps.repaint();
      void readPlanActivity(deps.service(current), { ...request, through } satisfies PlanActivityRequest).then(result => {
        if (!current()) return;
        visit.value = result.ok ? { state: 'ready', pin, through, rows: result.rows, nextThrough: result.nextThrough }
          : { state: 'failure', pin, through };
        deps.repaint();
      });
    } };
  }

  return {
    claim,
    beginPaint() { activityClaimed = false; },
    endPaint() { if (!activityClaimed) activity = null; },
    /** Ends the visit; true when there was one. */
    retire() { const had = !!activity; activity = null; return had; },
    dispose() { disposed = true; activity = null; },
  };
}
