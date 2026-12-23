import { productionFixture } from './production.ts';
import type { Actor, ItemInput } from '../../shared/progress.ts';
import type { TodayRequest, TodayUnchanged, TodayWindow } from '../../shared/today.ts';
import { today } from '../../service/today.ts';

/** A disposable store whose reports carry the times a test gives them. */
export function todayFixture() {
  const f = productionFixture();
  f.store.bindReads(f.source.id, true);
  return { ...f, ...timedReports(f) };
}
export function timedReports(f: Pick<ReturnType<typeof productionFixture>, 'store' | 'source' | 'actor'>) {
  let oid = 0;
  const db = f.store.db;
  // The store is disposable; long histories need not reach the disk one by one.
  db.exec('PRAGMA synchronous=OFF');
  const storeId = f.store.search().storeId;
  /** Moves the times of a plan's newest revision, as if it had been reported then. */
  function stamp(plan: string, at: string, source = f.source.id) {
    const revision = Number(db.prepare('SELECT revision FROM plans WHERE source=? AND id=?').get(source, plan)!.revision);
    db.prepare("UPDATE plans SET snapshot=json_set(snapshot,'$.reportedAt',?) WHERE source=? AND id=?").run(at, source, plan);
    db.prepare("UPDATE revisions SET snapshot=json_set(snapshot,'$.reportedAt',?) WHERE source=? AND plan=? AND revision=?").run(at, source, plan, revision);
    db.prepare("UPDATE contributions SET payload=json_set(payload,'$.reportedAt',?) WHERE source=? AND plan=? AND revision=?").run(at, source, plan, revision);
    return revision;
  }
  function report(at: string, plan: string, request: Record<string, unknown>, who: Actor = f.actor, child?: Actor) {
    f.store.apply({ plan, rev: f.store.get(who.sourceId, plan)?.revision ?? 0, oid: `today-op-${++oid}`, ...request }, who, undefined, child);
    return stamp(plan, at, who.sourceId);
  }
  const start = (at: string, plan: string, title: string, items: ItemInput[], who?: Actor) => report(at, plan, { op: 'start', title, items }, who);
  const change = (at: string, plan: string, changes: Record<string, unknown>, who?: Actor, child?: Actor, extra: Record<string, unknown> = {}) =>
    report(at, plan, { op: 'change', changes: Object.entries(changes).map(([id, v]) => typeof v === 'string' ? { id, status: v } : { id, ...v as object }), ...extra }, who, child);
  function cancel(at: string, plan: string) {
    f.store.cancelPlan({ storeId, binding: { sourceId: f.source.id, verified: true }, source: f.source.id, plan, rev: f.store.get(f.source.id, plan)!.revision, cleanupRev: 0, oid: `today-op-${++oid}`, confirmed: true });
    return stamp(plan, at);
  }
  const cleanup = (action: 'archive' | 'restore' | 'delete', plan: string, extra: { active?: true } = {}) =>
    f.store.cleanup(action, { storeId, source: f.source.id, plan, rev: f.store.get(f.source.id, plan)!.revision, cleanupRev: 0, oid: `today-op-${++oid}`, ...(action === 'delete' ? { confirmed: true } : {}), ...extra });
  const request = (start: string, end: string, extra: Partial<TodayRequest> = {}): TodayRequest => ({ storeId, binding: { sourceId: f.source.id, verified: true }, source: f.source.id, start, end, ...extra });
  const read = (start: string, end: string, extra: Partial<TodayRequest> = {}) => {
    const w: TodayWindow | TodayUnchanged = today(f.store, request(start, end, extra));
    if (w.unchanged) throw new Error('unchanged');
    return w;
  };
  return { storeId, stamp, report, start, change, cancel, clean: cleanup, request, read };
}
/** `n` pending tasks named T1, T2, … */
export const tasks = (n: number, status?: ItemInput['status']): ItemInput[] => Array.from({ length: n }, (_, i) => ({ id: `T${i + 1}`, title: `Task ${i + 1}`, kind: 'task', ...(status ? { status } : {}) }));
