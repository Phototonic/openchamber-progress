import { BLOCKER_LIMITS, REPORTED_DURATIONS_LIMITS, countItems, type BlockedTiming, type Envelope, type PlanRead, type ReportedDurations } from '../shared/progress.ts';
import { validateDigestSnapshot } from '../shared/change-digest.ts';
import { cleanupInstalled, cleanupState } from '../shared/cleanup.ts';
import { USER_CANCEL_ACTOR } from '../shared/user-cancel.ts';
import type { Store } from '../shared/store.ts';
import { reportedDurationWalk } from './reported-durations.ts';
import type { TimingDiagnostics } from './task-timing.ts';

const userCancelActor = JSON.stringify(USER_CANCEL_ACTOR);
/** Mutable remaining work, shared by all displayed plans in one inbox window. */
export interface BlockedTimingBudget { snapshotVisits: number; inputBytes: number }
type TimingDetail = Pick<Envelope & PlanRead, 'storeId' | 'plan' | 'items'>;
type TimingOptions = { budget?: BlockedTimingBudget; transaction?: 'caller'; diagnostics?: TimingDiagnostics };
/** One bounded, revision-pinned scan for the whole plan; never a task/page cache.
 * A caller-owned read transaction is never committed or rolled back here. */
export function blockedTiming(store: Store, detail: TimingDetail, now = new Date(), options: TimingOptions = {}): BlockedTiming {
  return scan(store, detail, now, options).blockedTiming;
}

/** Opted-in first-page detail only, with both projections sharing one history walk. */
export function blockedAndReportedTiming(store: Store, detail: Envelope & PlanRead, now = new Date()) {
  return scan(store, detail, now, {}, detail);
}

function scan(store: Store, detail: TimingDetail, now: Date, options: TimingOptions,
              durationDetail?: Pick<Envelope & PlanRead, 'contributions' | 'sourceBinding'>):
    { blockedTiming: BlockedTiming; reportedDurations?: ReportedDurations } {
  const result: BlockedTiming = { readAt: now.toISOString(), items: {} };
  const { plan } = detail;
  const active = plan.lifecycle === 'active';
  if (!active && !durationDetail) return { blockedTiming: result };
  let began = false;
  try {
    if (options.transaction !== 'caller') { store.db.exec('BEGIN'); began = true; }
    if (store.db.prepare('SELECT store_id FROM meta WHERE singleton=1').get()?.store_id !== detail.storeId) throw new Error('identity');
    if (durationDetail && !store.matchesReadBinding(durationDetail.sourceBinding)) throw new Error('binding');
    const live = store.db.prepare('SELECT revision FROM plans WHERE source=? AND id=?').get(plan.sourceId,plan.id);
    if (!live || Number(live.revision) < plan.revision) throw new Error('identity');
    const state = cleanupInstalled(store.db) ? cleanupState(store.db,plan.sourceId,plan.id) : undefined;
    if ((state?.state ?? 'visible') !== (plan.cleanup?.state ?? 'visible') || Number(state?.generation ?? 0) !== (plan.cleanup?.revision ?? 0)) throw new Error('cleanup');
    const pending = new Map<string,string>();
    const derived: BlockedTiming['items'] = {};
    const duration = durationDetail && reportedDurationWalk(durationDetail, now.getTime());
    const limits = duration ? REPORTED_DURATIONS_LIMITS : BLOCKER_LIMITS;
    let blockedSettled = !active, damaged = false;
    let expected = plan.revision, newerTime = now.getTime(), newerStructural: number | undefined, bytes = 0, accepted = 0;
    // Admission happens in SQL before text crosses the SQLite/JS boundary.
    const load = store.db.prepare(`SELECT length(CAST(snapshot AS BLOB)) AS bytes,CASE WHEN length(CAST(snapshot AS BLOB))<=? THEN snapshot ELSE NULL END AS snapshot${duration ? ',actor=? AS user_cancel' : ''} FROM revisions WHERE source=? AND plan=? AND revision=?`);
    for (let visits = 0; visits < limits.snapshotVisits; visits++) {
      if (options.budget && options.budget.snapshotVisits <= 0) break;
      const remaining = Math.min(limits.inputBytes - bytes, options.budget?.inputBytes ?? limits.inputBytes);
      if (options.budget) options.budget.snapshotVisits--;
      const key = [plan.sourceId, plan.id, expected] as const;
      const row = duration ? load.get(remaining, userCancelActor, ...key) : load.get(remaining, ...key);
      if (!row) { damaged = true; break; }
      if (Number(row.bytes) > remaining) break;
      bytes += Number(row.bytes);
      if (options.budget) options.budget.inputBytes -= Number(row.bytes);
      let p: ReturnType<typeof validateDigestSnapshot>;
      try { p = validateDigestSnapshot(JSON.parse(String(row.snapshot)),plan.sourceId,plan.id,expected); }
      catch { p = null; }
      if (!p) { damaged = true; break; }
      const time = Date.parse(p.reportedAt);
      if (time > newerTime || newerStructural !== undefined && (p.structuralRevision > newerStructural || newerStructural - p.structuralRevision > 1)) { damaged = true; break; }
      const items = new Map(p.items.map(i => [i.id, i]));
      if (!accepted) {
        if (p.lifecycle !== plan.lifecycle || p.reportedAt !== plan.reportedAt || p.structuralRevision !== plan.structuralRevision ||
            JSON.stringify(countItems(p.items)) !== JSON.stringify(plan.counts) || detail.items.data.some(i => {
              const h = items.get(i.id);
              return !h || h.kind !== i.kind || h.status !== i.status || h.title !== i.title || h.parentId !== i.parentId || JSON.stringify(h.dependencies ?? []) !== JSON.stringify(i.dependencies ?? []);
            })) throw new Error('current');
        if (active) for (const [id, item] of items) {
          if (item.kind === 'task' && item.status === 'blocked') pending.set(id, '');
        }
      }
      duration?.observe(!accepted, expected, p.lifecycle, time, row.user_cancel === 1, items);
      accepted++; expected--; newerTime = time; newerStructural = p.structuralRevision;
      for (const [id,since] of pending) {
        const item = items.get(id);
        if (p.lifecycle !== 'active' || item?.kind !== 'task' || item.status !== 'blocked') {
          if (!since) throw new Error('current');
          derived[id] = { since,kind:'exact' }; pending.delete(id);
        } else pending.set(id,p.reportedAt);
      }
      if (expected === 0) {
        for (const [id,since] of pending) derived[id] = { since,kind:'exact' };
        pending.clear();
      }
      blockedSettled = pending.size === 0;
      if (blockedSettled && !duration?.needsHistory) break;
    }
    if (!accepted) throw new Error('missing-current');
    if (options.diagnostics && pending.size && !damaged) options.diagnostics.bound = true;
    if (options.diagnostics && damaged && !blockedSettled) options.diagnostics.failed = true;
    for (const [id,since] of pending) derived[id] = { since,kind:'lower-bound' };
    if (began) { store.db.exec('COMMIT'); began = false; }
    // A defect after the blocked reader would have stopped affects only unfinished
    // completion proofs. If blocked was still searching, keep its fail-closed behavior.
    if (!damaged || blockedSettled) result.items = derived;
    return { blockedTiming: result, reportedDurations: duration?.result };
  } catch {
    // Invalid history makes no start claim; it never changes reports or detail.
    if (options.diagnostics) options.diagnostics.failed = true;
    if (began) try { store.db.exec('ROLLBACK'); } catch { /* retain original detail */ }
  }
  return { blockedTiming: result };
}
