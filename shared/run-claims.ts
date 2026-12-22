/** Handoff claims and their association with one execution interval. */
import type { DatabaseSync } from 'node:sqlite';
import { identifier, requireProgress as need, type Actor, type HandoffRequest } from './progress.ts';
import { integer, RUN_LIMITS, type ExecutionObservation, type RunRow, type StoredRunRow } from './run-contract.ts';
import { candidate, capacity, claimEpochs, factContinuity, hash, nextStart, provenStart, retainedCount, row, runEventEpochs, save, stagedClaim, type ClaimFence } from './run-rows.ts';
import { bump, loss, observationEpoch, observationInterrupted, runControl } from './run-schema.ts';

function claimHash(r:HandoffRequest){return hash([r.outcome,r.summary]);}
function claimFits(db:DatabaseSync,r:StoredRunRow,claim:NonNullable<RunRow['claimed']>,epochs=claimEpochs(db,r),start=provenStart(db,r)) {
  if(!start||claim.reportedAt<start.at||r.ran.endedAt!==null&&claim.reportedAt>r.ran.endedAt)return false;
  if(r.ran.state==='unknown'||!factContinuity(runEventEpochs(db,r,'start'),epochs)){loss(db);return false;}
  const next=nextStart(db,start);
  return !next||next.at>=start.at&&claim.reportedAt<next.at;
}
function claimOwners(db:DatabaseSync,source:string,child:string,claim:NonNullable<RunRow['claimed']>,epochs:number[]) {
  return db.prepare(`SELECT payload FROM runs_rows WHERE source=? AND child=? AND message IS NOT NULL
    AND json_extract(payload,'$.ran.startedAt')<=? AND (json_extract(payload,'$.ran.endedAt') IS NULL OR json_extract(payload,'$.ran.endedAt')>=?)
    ORDER BY coalesce(json_extract(payload,'$._startEvent[1]'),CASE WHEN json_extract(payload,'$.ran.state')='running' THEN json_extract(payload,'$.ran.sequence') END) DESC LIMIT 2`).all(source,child,claim.reportedAt,claim.reportedAt).map(v=>row(v.payload)).filter(r=>claimFits(db,r,claim,epochs));
}
export function attachClaim(db:DatabaseSync,r:StoredRunRow) {
  if(!r.childSessionId||r.ran.startedAt===null||r.claimed)return;
  const claims=db.prepare('SELECT * FROM runs_claims WHERE source=? AND child=? LIMIT 2').all(r.source,r.childSessionId);
  const matching=claims.filter(c=>{const {claim,epochs}=stagedClaim(String(c.payload));return claimFits(db,r,claim,epochs)&&(Number(c.execution)===0||Number(c.execution)<=Number(r.ran.sequence));});
  if(matching.length!==1)return;
  const {claim,epochs}=stagedClaim(String(matching[0]!.payload)),owners=claimOwners(db,r.source,r.childSessionId,claim,epochs);
  if(owners.length!==1||owners[0]!.id!==r.id)return;
  r.claimed={...claim,association:'execution'};
  if(!save(db,r,undefined,undefined,{claim:epochs})){r.claimed=null;return;}
  db.prepare('DELETE FROM runs_claims WHERE source=? AND child=? AND execution=?').run(r.source,r.childSessionId,matching[0]!.execution!);
}
function reassociateClaims(db:DatabaseSync,source:string,child:string) {
  for(const staged of db.prepare('SELECT payload FROM runs_claims WHERE source=? AND child=? LIMIT ?').all(source,child,RUN_LIMITS.claims)){
    const {claim,epochs}=stagedClaim(String(staged.payload));
    const owners=claimOwners(db,source,child,claim,epochs);
    if(owners.length===1)attachClaim(db,owners[0]!);
  }
}
type HandoffDisposition={handoff:NonNullable<RunRow['claimed']>}|{error:'not-found'|'operation-reused'|'busy'|'conflict'|'invalid'};
/** Claim evidence only; never reconstruct task receipt evidence from a bare claim. */
export function knownHandoff(db:DatabaseSync,source:string,child:string,oid:string):boolean {
  return !!(db.prepare('SELECT 1 FROM runs_claims WHERE source=? AND child=? AND oid=?').get(source,child,oid)
    ??db.prepare('SELECT 1 FROM runs_retired WHERE source=? AND child=? AND oid=?').get(source,child,oid)
    ??db.prepare("SELECT 1 FROM runs_rows WHERE source=? AND child=? AND (json_extract(payload,'$.claimed.oid')=? OR json_extract(payload,'$._retiredClaim[0]')=?) LIMIT 1").get(source,child,oid,oid));
}
/** Expected refusals are mapped after commit so corrections and loss survive. */
export function handoff(db:DatabaseSync,r:HandoffRequest,actor:Actor,now:number,epoch=observationEpoch(db)):HandoffDisposition {
  need(runControl(db).enabled,'disabled');need(actor.verifiedSource&&identifier(actor.parentId)&&actor.ancestry?.[0]===actor.parentId&&actor.ancestry.length<=32,'assignment');
  need(db.prepare('SELECT verified FROM sources WHERE id=?').get(actor.sourceId)?.verified===1,'source-unverified');
  const existing=db.prepare("SELECT payload FROM runs_rows WHERE source=? AND child=? AND json_extract(payload,'$.claimed.oid')=? LIMIT 1").get(actor.sourceId,actor.sessionId,r.oid);
  if(existing){
    const owner=row(existing.payload),claim=owner.claimed!;need(hash([claim.outcome,claim.summary])===claimHash(r),'operation-reused');
    if(claimFits(db,owner,claim))return {handoff:claim};
    loss(db);if(!saveFacts(db,owner,provenStart(db,owner)))return {error:'busy'};
  }
  const oldClaim=db.prepare('SELECT hash FROM runs_retired WHERE source=? AND child=? AND oid=?').get(actor.sourceId,actor.sessionId,r.oid)
    ??db.prepare("SELECT json_extract(payload,'$._retiredClaim[1]') AS hash FROM runs_rows WHERE source=? AND child=? AND json_extract(payload,'$._retiredClaim[0]')=? LIMIT 1").get(actor.sourceId,actor.sessionId,r.oid);
  if(oldClaim)return {error:oldClaim.hash===claimHash(r)?'not-found':'operation-reused'};
  const retired=db.prepare('SELECT max(execution) AS execution FROM runs_retired WHERE source=? AND child=?').get(actor.sourceId,actor.sessionId);
  const c=candidate(db,actor.sourceId,actor.sessionId);
  const retained=db.prepare("SELECT json_extract(payload,'$.ran.sequence') AS seq,json_extract(payload,'$.ran.startedAt') AS started_at FROM runs_rows WHERE source=? AND child=? AND json_extract(payload,'$.ran.state')='running' ORDER BY at DESC LIMIT 1").get(actor.sourceId,actor.sessionId);
  const execution=c?.start?.sequence??Number(retained?.seq??0);
  const staged=db.prepare('SELECT oid,hash,payload FROM runs_claims WHERE source=? AND child=? AND (execution=? OR oid=?) LIMIT 1').get(actor.sourceId,actor.sessionId,execution,r.oid);
  if(staged){
    if(staged.oid!==r.oid)return {error:'conflict'};
    if(staged.hash!==claimHash(r))return {error:'operation-reused'};
    return {handoff:stagedClaim(String(staged.payload)).claim};
  }
  const runs=db.prepare('SELECT payload FROM runs_rows WHERE source=? AND child=? ORDER BY at DESC LIMIT 2').all(actor.sourceId,actor.sessionId).map(v=>row(v.payload));
  if(!integer(epoch))return {error:'invalid'};
  const epochs=observationInterrupted(db,epoch)?[]:[epoch];
  const current=claimOwners(db,actor.sourceId,actor.sessionId,{oid:r.oid,outcome:r.outcome,summary:r.summary,reportedAt:now,sessionId:actor.sessionId,association:'session-only'},epochs);
  const currentStart=c?.start?.at??retained?.started_at??runs.find(v=>v.ran.startedAt!==null)?.ran.startedAt;
  if(current.some(v=>v.claimed)||runs.some(v=>v.claimed&&currentStart===v.ran.startedAt))return {error:'conflict'};
  if(retired?.execution!==null&&retired?.execution!==undefined&&execution<=Number(retired.execution))return {error:'not-found'};
  if(Number(db.prepare('SELECT count(*) AS n FROM runs_claims').get()!.n)>=RUN_LIMITS.claims||!capacity(db))return {error:'busy'};
  const claim:NonNullable<RunRow['claimed']>={oid:r.oid,outcome:r.outcome,summary:r.summary,reportedAt:now,sessionId:actor.sessionId,association:'session-only'};
  db.prepare('INSERT INTO runs_claims VALUES(?,?,?,?,?,?)').run(actor.sourceId,actor.sessionId,execution,r.oid,claimHash(r),JSON.stringify({...claim,_epochs:epochs}));
  if(current.length===1){attachClaim(db,current[0]!);if(current[0]!.claimed)return {handoff:current[0]!.claimed};}
  if(runs.some(v=>v.ran.startedAt!==null))loss(db);
  bump(db);return {handoff:claim};
}
/** Interval uncertainty and refinement share claim detachment and retry fencing. */
export function saveFacts(db:DatabaseSync,r:StoredRunRow,start:ExecutionObservation|null,evidence?:{start?:number[];end?:number[]}):boolean {
  let retiredClaim:ClaimFence|undefined;
  let restaged=false;
  const detachedClaim=r.claimed;
  if(r.claimed&&!claimFits(db,r,r.claimed,claimEpochs(db,r),start)){
    // Host terminal facts take priority over an invalid claim association.
    // Restage only in spare capacity; never prune runs or reject the terminal
    // to retain this lower-priority claim. Slot/operation conflicts also lose
    // only this claim, with the existing bounded capture-loss disclosure.
    const claim={...r.claimed,association:'session-only' as const};
    const room=Number(db.prepare('SELECT count(*) AS n FROM runs_claims').get()!.n)<RUN_LIMITS.claims&&retainedCount(db)<RUN_LIMITS.total;
    restaged=room&&Boolean(db.prepare('INSERT INTO runs_claims VALUES(?,?,?,?,?,?) ON CONFLICT DO NOTHING').run(r.source,r.childSessionId,0,claim.oid,hash([claim.outcome,claim.summary]),JSON.stringify({...claim,_epochs:claimEpochs(db,r)})).changes);
    if(!restaged){
      // Reuse the affected row's storage: one compact fence is smaller than
      // the removed claim and requires no free bookkeeping slot.
      retiredClaim=[claim.oid,hash([claim.outcome,claim.summary])];loss(db);
    }
    r.claimed=null;
  }
  if(!save(db,r,retiredClaim,start?[start.id,start.sequence]:undefined,evidence)){
    if(restaged)db.prepare('DELETE FROM runs_claims WHERE source=? AND child=? AND execution=0 AND oid=?').run(r.source,r.childSessionId,detachedClaim!.oid);
    return false;
  }
  attachClaim(db,r);
  if(restaged&&r.childSessionId)reassociateClaims(db,r.source,r.childSessionId);
  return true;
}
