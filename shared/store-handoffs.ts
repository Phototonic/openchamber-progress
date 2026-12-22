/** Writes that change a plan and its sub-agent run evidence in one transaction. */
import type { DatabaseSync } from 'node:sqlite';
import { canonical, digest } from './canonical.ts';
import { cleanupInstalled, cleanupState } from './cleanup.ts';
import { delegationRevision } from './delegation-validation.ts';
import { parseReportRequest, requireProgress as need, type Actor, type Capture } from './progress.ts';
import { applyMutation, delegationControl } from './store-mutations.ts';
import { raw, type ReadBinding } from './store-plans.ts';
import { storageError, transaction } from './store-transaction.ts';
import * as runs from './subagent-runs.ts';

export function afterRun(db: DatabaseSync, readBinding: ReadBinding, key:runs.DispatchKey,generation:number,child:Actor|undefined,disposition:'returned'|'failed-unconfirmed'|'unconfirmed') { return transaction(db, true,()=>{
  const i=runs.reservedIntent(db,key);
  const prior=i?.request.label===undefined?undefined:runs.reservationObservation(db,i);
  runs.afterRun(db,key,generation,child,disposition);
  if(!i||i.request.label!==undefined&&generation!==i.generation)return;
  const observation=i.request.label===undefined?undefined:runs.reservationObservation(db,i);
  if(!child||disposition!=='returned'||!runControlInTransaction(db, i.generation)||
    i.request.label!==undefined&&(prior?.state!=='pending'||observation?.state!=='returned'||observation.child!==child.sessionId)){
    runs.settleIntent(db,i,undefined,'dispatch-unconfirmed');return;
  }
  db.exec('SAVEPOINT run_binding');
  try{
    need(i.caller.sourceId===key.source&&i.caller.sessionId===key.parent,'binding');
    // Resolve through the existing identity owner populated by native before
    // capture; intent stores IDs only, never a duplicate private Actor snapshot.
    const stored=db.prepare('SELECT CASE WHEN length(CAST(actor AS BLOB))<=16384 THEN actor END AS actor FROM sessions WHERE source=? AND id=?').get(i.caller.sourceId,i.caller.sessionId);need(typeof stored?.actor==='string','binding');
    const actor=JSON.parse(stored.actor) as Actor;need(actor.sourceId===i.caller.sourceId&&actor.sessionId===i.caller.sessionId,'binding');
    const at=db.prepare("SELECT json_extract(payload,'$.dispatch.at') AS at FROM runs_rows WHERE id=?").get(i.dispatch!);need(Number.isSafeInteger(at?.at),'corrupt');
    // Preserve declaration/replay identity. Only the derived link may use the
    // current revision after complete transaction-local irrelevance proof.
    const rev=delegationRevision(db,readBinding,i);
    const receipt=applyMutation(db, readBinding, {op:'link',plan:i.request.plan,oid:i.bindOid,rev,child:child.sessionId,assign:i.request.assign},actor,undefined,child,{generation:delegationControl(db).generation,messageId:key.message,callId:key.call,observedAt:new Date(Number(at!.at)).toISOString()});db.exec('RELEASE run_binding');runs.settleIntent(db,i,receipt);
  }
  catch(e){db.exec('ROLLBACK TO run_binding; RELEASE run_binding');runs.settleIntent(db,i,undefined,storageError(e).code);}
}); }
function runControlInTransaction(db: DatabaseSync, generation:number){const c=runs.runControl(db);return c.enabled&&c.generation===generation;}

export function handoff(db: DatabaseSync, readBinding: ReadBinding, value:unknown,actor:Actor,now=Date.now(),epoch?:number,capture?:Capture) {
  const r=parseReportRequest(value);need(r.op==='handoff');need(readBinding.verified&&readBinding.sourceId===actor.sourceId,'source-unverified');
  const result=transaction(db, true,()=>{
    need(runs.runControl(db).enabled,'disabled');
    if(r.taskUpdate){
      const cleanup=cleanupInstalled(db)?cleanupState(db,actor.sourceId,r.taskUpdate.plan):undefined;
      need(cleanup?.state!=='deleted','not-found');need(cleanup?.state!=='archived','closed');
    }
    // Private replay bookkeeping lives in existing plan receipts, not public run claims.
    const old=db.prepare("SELECT plan,payload_hash,receipt FROM receipts WHERE source=? AND oid=? AND json_extract(receipt,'$._handoffChild')=? LIMIT 1").get(actor.sourceId,r.oid,actor.sessionId);
    const hash=digest(canonical({request:r,session:actor.sessionId,source:actor.sourceId}));
    if(old){
      need(old.payload_hash===hash,'operation-reused');
      const cleanup=cleanupInstalled(db)?cleanupState(db,actor.sourceId,String(old.plan)):undefined;
      need(cleanup?.state!=='deleted','not-found');need(cleanup?.state!=='archived','closed');
      need(runs.knownHandoff(db,actor.sourceId,actor.sessionId,r.oid),'not-found');
      const claim=runs.handoff(db,r,actor,now,epoch);
      if('error' in claim)return claim;
      const {_handoffChild,...receipt}=JSON.parse(String(old.receipt));
      return receipt;
    }
    if(!r.taskUpdate)return runs.handoff(db,r,actor,now,epoch);
    // Bare/legacy claims cannot certify a task mutation, even with identical prose.
    need(!runs.knownHandoff(db,actor.sourceId,actor.sessionId,r.oid),'operation-reused');
    const t=r.taskUpdate;
    need(!db.prepare('SELECT 1 FROM receipts WHERE source=? AND plan=? AND oid=?').get(actor.sourceId,t.plan,r.oid),'operation-reused');
    const previous=raw(db, actor.sourceId,t.plan);need(previous,'not-found');
    need(previous.sessionId!==actor.sessionId,'assignment');
    const taskReceipt=applyMutation(db, readBinding, {op:'change',oid:r.oid,...t},actor,capture);
    const claim=runs.handoff(db,r,actor,now,epoch);
    // Throw here: a claim refusal must roll back the tentative task change too.
    if('error' in claim)need(false,claim.error);
    const receipt={...claim,taskReceipt};
    db.prepare('UPDATE receipts SET payload_hash=?,receipt=? WHERE source=? AND plan=? AND oid=?').run(hash,JSON.stringify({...receipt,_handoffChild:actor.sessionId}),actor.sourceId,t.plan,r.oid);
    return receipt;
  });
  // A rejected retry can still have corrected an unsupported association.
  // Only expected caller refusals cross this boundary; storage faults roll back.
  if('error' in result)need(false,result.error);
  return result;
}
