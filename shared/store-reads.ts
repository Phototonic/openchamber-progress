/** Reads of one plan: detail, relations, graph and captured document. */
import type { DatabaseSync } from 'node:sqlite';
import { cleanupInstalled, cleanupState } from './cleanup.ts';
import { GRAPH_LIMITS, graphCheck, graphInteger, graphItems, graphRecord } from './plan-graph.ts';
import { projectPlanRelations } from './plan-relation-store.ts';
import type { PlanRelationsRead } from './plan-relations.ts';
import { identifier, LIMITS, ProgressError, requireProgress as need, validBlockerAnnotation, type Contribution, type DocumentRead, type Envelope, type PlanGraphRead, type PlanGraphRequest, type PlanRead } from './progress.ts';
import { matchesReadBinding, metadata, raw, summary, userCancelActor, type ReadBinding } from './store-plans.ts';
import { transaction } from './store-transaction.ts';
import { discoveryOrigins } from './task-discovery.ts';

export type DetailPage = Envelope & PlanRead & { planRelations?: PlanRelationsRead | null };
export type MentionDetailPage = Envelope & PlanRead & { assembly?: { itemCount:number; userCancelRevisions:number[] } };

export function planRelations(db: DatabaseSync, readBinding: ReadBinding, r: PlanGraphRequest) {
  return transaction(db, false, () => {
    need(identifier(r.source) && identifier(r.plan) && graphInteger(r.revision, 1) && graphInteger(r.cleanupRev));
    need(matchesReadBinding(readBinding, r.binding) &&
      db.prepare('SELECT store_id FROM meta WHERE singleton=1').get()?.store_id === r.storeId, 'conflict');
    const row = db.prepare('SELECT revision FROM plans WHERE source=? AND id=?').get(r.source, r.plan);
    const state = cleanupInstalled(db) ? cleanupState(db, r.source, r.plan) : undefined;
    need(row && state?.state !== 'deleted', 'not-found');
    need(row.revision === r.revision && (state?.generation ?? 0) === r.cleanupRev, 'conflict');
    return relationsAt(db, readBinding, r);
  });
}

export function relationsAt(db: DatabaseSync, readBinding: ReadBinding, { source, plan, revision, cleanupRev }: Pick<PlanGraphRequest, 'source' | 'plan' | 'revision' | 'cleanupRev'>) {
  if (!readBinding.verified || db.prepare('SELECT verified FROM sources WHERE id=?').get(source)?.verified !== 1) return null;
  return projectPlanRelations(db, { source, plan, revision, cleanupRev });
}

export function planGraph(db: DatabaseSync, readBinding: ReadBinding, r: PlanGraphRequest): PlanGraphRead {
  return transaction(db, false, () => {
    need(identifier(r.storeId) && identifier(r.source) && identifier(r.plan) && graphInteger(r.revision, 1) && graphInteger(r.cleanupRev));
    need(r.binding && r.binding.sourceId === readBinding.sourceId && r.binding.verified === readBinding.verified, 'conflict');
    const meta = db.prepare('SELECT CASE WHEN length(store_id)<=80 THEN store_id END AS store_id FROM meta WHERE singleton=1').get();
    need(meta?.store_id === r.storeId, 'conflict');
    const state = cleanupInstalled(db) ? cleanupState(db, r.source, r.plan) : undefined;
    need(state?.state !== 'deleted', 'not-found');
    const row = db.prepare('SELECT revision, CASE WHEN length(CAST(snapshot AS BLOB))<=? THEN snapshot END AS snapshot FROM plans WHERE source=? AND id=?').get(GRAPH_LIMITS.inputBytes, r.source, r.plan);
    need(row, 'not-found'); graphCheck(typeof row.snapshot === 'string');
    let p: unknown; try { p = JSON.parse(row.snapshot); } catch { throw new ProgressError('corrupt'); }
    graphCheck(graphRecord(p) && p.id === r.plan && p.sourceId === r.source && p.revision === row.revision);
    graphCheck(graphInteger(p.revision, 1) && graphInteger(p.structuralRevision, 1) && p.structuralRevision <= p.revision);
    const generation = state?.generation ?? 0;
    graphCheck(graphInteger(generation) && (!state || state.state === 'visible' || state.state === 'archived'));
    need(p.revision === r.revision && generation === r.cleanupRev, 'conflict');
    const items = graphItems(p.items);
    return { protocolVersion: 2, schemaVersion: 2, planGraph: 1, storeId: r.storeId, sourceBinding: { ...readBinding }, source: r.source, plan: r.plan,
      revision: p.revision, structuralRevision: p.structuralRevision, cleanup: { state: state?.state === 'archived' ? 'archived' : 'visible', revision: generation }, complete: true, itemCount: items.length, items };
  });
}

export function detailPage(db: DatabaseSync, readBinding: ReadBinding, source: string, id: string, page: number, snapshotBytes?:number, relations = false): MentionDetailPage & DetailPage {
  return transaction(db, false, () => {
    if(snapshotBytes!==undefined){const row=db.prepare('SELECT length(CAST(snapshot AS BLOB)) AS bytes FROM plans WHERE source=? AND id=?').get(source,id);need(row,'not-found');need(Number(row.bytes)<=snapshotBytes,'storage');}
    need(Number.isSafeInteger(page) && page >= 0); const p = raw(db, source,id); need(p, 'not-found');
    const start = page * LIMITS.pageSize;
    // Mention pages cover revision slots, not just reports. Verify cancellations
    // in the same transaction using the fixed actor marker, not a missing report.
    const rows = snapshotBytes===undefined
      ? db.prepare('SELECT payload FROM contributions WHERE source=? AND plan=? ORDER BY revision LIMIT ? OFFSET ?').all(source,id,LIMITS.pageSize+1,start)
      : db.prepare(`
          SELECT r.revision, r.actor=? AS user_cancel, c.revision AS contribution_revision,
            CASE WHEN length(CAST(c.payload AS BLOB))<=16384 THEN c.payload END AS payload
          FROM revisions r LEFT JOIN contributions c ON c.source=r.source AND c.plan=r.plan AND c.revision=r.revision
          WHERE r.source=? AND r.plan=? AND r.revision>? ORDER BY r.revision LIMIT ?
        `).all(userCancelActor,source,id,start,LIMITS.pageSize+1);
    if(snapshotBytes!==undefined)for(const [i,r] of rows.entries()){
      need(r.revision===start+i+1,'conflict');
      if(r.user_cancel===1)need(r.contribution_revision===null,'conflict');
      else {need(r.contribution_revision!==null,'conflict');need(typeof r.payload==='string','storage');}
    }
    const contributions:Contribution[]=[],userCancelRevisions:number[]=[];
    for(const r of rows.slice(0,LIMITS.pageSize)){
      if(r.user_cancel===1)userCancelRevisions.push(Number(r.revision));
      else contributions.push(JSON.parse(String(r.payload)) as Contribution);
    }
    const plan = summary(db, p);
    const pageItems = p.items.slice(start,start+LIMITS.pageSize);
    const origins = snapshotBytes === undefined ? discoveryOrigins(db,source,id,pageItems.map(i => i.id)) : new Map<string,string>();
    return { ...metadata(db, readBinding), ...(snapshotBytes===undefined?{}:{assembly:{itemCount:p.items.length,userCancelRevisions}}), plan, links: p.links,
      ...(relations && page === 0 ? { planRelations: relationsAt(db, readBinding, { source, plan: id, revision: p.revision, cleanupRev: plan.cleanup?.revision ?? 0 }) } : {}),
      items: { data: pageItems.map(i => {
        const { blocker, ...base } = i;
        const origin = origins.get(i.id);
        const item = origin ? { ...base, discoveredFrom: origin } : base;
        return p.lifecycle === 'active' && i.kind === 'task' && i.status === 'blocked' && validBlockerAnnotation(blocker,p.revision) ? { ...item,blocker } : item;
      }), nextCursor: p.items.length > start+LIMITS.pageSize ? String(page+1) : null },
      contributions: { data: contributions, nextCursor: rows.length > LIMITS.pageSize ? String(page+1) : null },
    };
  });
}

export function document(db: DatabaseSync, readBinding: ReadBinding, source: string, id: string, cursor = 0, captureId?: number): Envelope & DocumentRead {
  return transaction(db, false, () => {
    need(Number.isSafeInteger(cursor) && cursor >= 0); const p = raw(db, source,id); need(p,'not-found');
    if(captureId!==undefined)need(Number.isSafeInteger(captureId)&&captureId>0);
    const chosen = captureId ?? p.document.captureId;
    const capture = chosen === undefined ? undefined : db.prepare('SELECT * FROM captures WHERE id=? AND source=? AND plan=?').get(chosen,source,id);
    if(captureId!==undefined)need(capture,'not-found');
    const historical = capture && chosen !== p.document.captureId;
    const envelope = metadata(db, readBinding);if(historical)envelope.diagnostics.push('historical-capture');
    const document = historical ? {state:'captured' as const,path:String(capture.canonical_path),canonicalPath:String(capture.canonical_path),captureId:Number(capture.id),hash:String(capture.hash),capturedAt:String(capture.captured_at),checklistSynchronized:false,currentFile:'not-rechecked' as const} : p.document;
    const chars = capture ? Array.from(String(capture.text)) : null;
    return { ...envelope, document, text: chars ? chars.slice(cursor,cursor+16_384).join('') : null, nextCursor: chars && chars.length > cursor+16_384 ? String(cursor+16_384) : null };
  });
}
