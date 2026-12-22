/** Reading one stored plan and the shared parts of a reply. Callers own the transaction. */
import type { DatabaseSync } from 'node:sqlite';
import { currentBinding } from './assignment-binding.ts';
import { cleanupInstalled, cleanupState } from './cleanup.ts';
import { countItems, identifier, ProgressError, requireProgress as need, VERSION, type Envelope, type PlanState, type PlanSummary } from './progress.ts';
import { USER_CANCEL_ACTOR } from './user-cancel.ts';

export const userCancelActor = JSON.stringify(USER_CANCEL_ACTOR);
export type StoredPlan = PlanState & { boundCanonicalPath?: string };
export type ReadBinding = Envelope['sourceBinding'];
export function matchesReadBinding(readBinding: ReadBinding, binding: Envelope['sourceBinding']): boolean {
  return binding.sourceId === readBinding.sourceId && binding.verified === readBinding.verified;
}

export function raw(db: DatabaseSync, source: string, id: string): StoredPlan | undefined {
  const row = db.prepare('SELECT snapshot FROM plans WHERE source=? AND id=?').get(source,id);
  try { if(!row)return undefined;const p=JSON.parse(String(row.snapshot)) as StoredPlan;need(p.sourceId===source&&p.id===id&&Array.isArray(p.items)&&Array.isArray(p.links),'corrupt');for(const item of p.items)if(!currentBinding(item.assignmentBinding,p,item.id))delete item.assignmentBinding;return p; } catch { throw new ProgressError('corrupt'); }
}

/** One bounded keyed read per plan. Missing/malformed parent identity is never top-level. */
export function mainSessionKind(db: DatabaseSync, source: string, session: string): import('./needs-you.ts').MainSessionKind {
  const row = db.prepare('SELECT CASE WHEN length(CAST(actor AS BLOB))<=16384 THEN actor END AS actor FROM sessions WHERE source=? AND id=?').get(source, session);
  try {
    const a = JSON.parse(String(row?.actor));
    if (!a || a.sourceId !== source || a.sessionId !== session) return 'unknown';
    if (a.parentId === null) return 'top-level';
    return identifier(a.parentId) ? 'subagent' : 'unknown';
  } catch { return 'unknown'; }
}

export function summary(db: DatabaseSync, p: StoredPlan): PlanSummary {
  // The service-only annotation is never trusted from a stored snapshot.
  const { items, links: _links, boundCanonicalPath:_bound, turnObservation:_turn, childPlans:_children, ...rest } = p as StoredPlan & {turnObservation?: unknown; childPlans?: unknown};
  const state=cleanupInstalled(db)?cleanupState(db,p.sourceId,p.id):undefined;
  return { ...rest, mainSessionKind: mainSessionKind(db, p.sourceId, p.sessionId), ...(state?{cleanup:{state:state.state as 'visible'|'archived',revision:Number(state.generation)}}:{}), counts: countItems(items), working: items.filter(i => i.kind === 'task' && i.status === 'working').map(i => i.id) };
}

export function metadata(db: DatabaseSync, readBinding: ReadBinding): Envelope {
  const meta = db.prepare('SELECT * FROM meta WHERE singleton=1').get()!;
  const sources = db.prepare('SELECT * FROM sources ORDER BY id').all().map(r => ({ id: String(r.id), configRoot: String(r.config_root), dataRoot: String(r.data_root), verified: Boolean(r.verified) }));
  return { protocolVersion: VERSION, schemaVersion: VERSION, storeId: String(meta.store_id), sources, sourceBinding:{...readBinding}, captureEnabled: Boolean(meta.enabled), coverage: 'recorded-only', diagnostics: [...(!meta.enabled ? ['capture-disabled'] : []), ...(sources.some(s => !s.verified) ? ['source-unverified'] : []),...(!readBinding.verified?['host-source-binding-unverified']:[])] };
}
