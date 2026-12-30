/** Durable delegation intents, from declaration to settlement, and the refusals read back from their receipts. */
import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { cleanupInstalled, cleanupState } from './cleanup.ts';
import { DELEGATION_VIEW_LIMITS, type DelegationDeclaration } from './delegation-view.ts';
import { installLabelledCleanupGuards, installLabelledIntents, labelledIntentsInstalled } from './labelled-intents.ts';
import { identifier, ProgressError, requireProgress as need, type Actor, type Receipt, type Request } from './progress.ts';
import { integer, RUN_LIMITS, type DispatchKey, type RunBinding } from './run-contract.ts';
import { hash, keyId } from './run-rows.ts';
import { runControl, runStorageCompatibility } from './run-schema.ts';

export interface DurableIntent { request:Request; caller:Pick<Actor,'sourceId'|'sessionId'>; generation:number; bindOid:string; dispatch:string|null; cleanupRev?:number }
function readIntent(r:Record<string,unknown>|undefined):DurableIntent|null {
  if(!r)return null;need(typeof r.payload==='string','corrupt');return {...JSON.parse(r.payload),dispatch:r.dispatch} as DurableIntent;
}
export function activeIntent(db:DatabaseSync,source:string,parent:string,label?:string):DurableIntent|null {
  if(label!==undefined&&!labelledIntentsInstalled(db))return null;
  return readIntent(label===undefined
    ? db.prepare('SELECT dispatch,CASE WHEN length(CAST(payload AS BLOB))<=16384 THEN payload END AS payload FROM runs_intents WHERE source=? AND parent=?').get(source,parent)
    : db.prepare('SELECT dispatch,payload FROM delegation_labels WHERE source=? AND parent=? AND label=?').get(source,parent,label));
}
export function labelledIntentCount(db:DatabaseSync,source:string,parent:string,plan?:string):number {
  if(!labelledIntentsInstalled(db))return 0;
  return Number((plan===undefined
    ? db.prepare('SELECT count(*) AS n FROM delegation_labels WHERE source=? AND parent=?').get(source,parent)
    : db.prepare('SELECT count(*) AS n FROM delegation_labels WHERE source=? AND parent=? AND plan=?').get(source,parent,plan))!.n);
}
export function labelledFenceReason(d:{generation?:unknown;cleanupRev?:unknown},generation:number,cleanupRev:number) {
  if(!integer(d.generation)||!integer(d.cleanupRev))return 'invalid';
  return d.cleanupRev!==cleanupRev?'closed':d.generation!==generation?'capture-disabled':null;
}
export function intentDisposition(db:DatabaseSync,i:DurableIntent,state:'pending'|'reserved'|'retired'|'bound',reason?:string,dispatch?:string,receipt?:Receipt) {
  const run=dispatch?db.prepare('SELECT message,call,child FROM runs_rows WHERE id=? AND source=? AND parent=?').get(dispatch,i.caller.sourceId,i.caller.sessionId):undefined;
  const declaration:DelegationDeclaration={oid:i.request.oid!,coordinatorSessionId:i.caller.sessionId,declaredRevision:i.request.rev!,taskIds:[...i.request.assign!],dispatch:run?{tool:'subagent',messageId:String(run.message),callId:String(run.call)}:null};
  // Additive receipt metadata only: keep legacy state/reason, request hash and
  // the exact run DDL/public row untouched. Older writers can still retire it.
  const fields={state,memoryOnly:false,lostOnRestart:false,sourceId:i.caller.sourceId,declaration,...(dispatch?{dispatchId:dispatch}:{}),...(reason?{reason}:{}),...(state==='retired'&&reason!=='cancelled'?{recovery:'redeclare-or-link'}:{}),...(receipt?{receipt,childSessionId:run?.child}:{})};
  const reply={plan:i.request.plan,rev:i.request.rev,...(i.request.label===undefined
    ? {delegation:{...fields,requires:'supported-next-delegation'}}
    : {labelledDelegation:{...fields,requires:'matching-labelled-dispatch',label:i.request.label,generation:i.generation,cleanupRev:i.cleanupRev}})};
  db.prepare('UPDATE receipts SET receipt=? WHERE source=? AND plan=? AND oid=?').run(JSON.stringify(reply),i.caller.sourceId,i.request.plan,i.request.oid!);return reply;
}
export class PendingDelegationError extends ProgressError { constructor(){super('conflict');} }
/** Cleanup owns the transaction. Retire authority without touching guarded receipts
 * or session-owned runs; restoring a plan must not resurrect an earlier intent. */
export function retireCleanupIntent(db:DatabaseSync,source:string,plan:string) {
  if(runStorageCompatibility(db)!=='absent')db.prepare('DELETE FROM runs_intents WHERE source=? AND plan=?').run(source,plan);
  if(labelledIntentsInstalled(db)){
    installLabelledCleanupGuards(db);
    db.prepare('DELETE FROM delegation_labels WHERE source=? AND plan=?').run(source,plan);
  }
}
export function reservationObservation(db:DatabaseSync,i:DurableIntent) {
  return db.prepare(`SELECT child,message,call,json_extract(payload,'$.ran.dispatchState') AS state FROM runs_rows WHERE id=? AND generation=? AND source=? AND parent=?`)
    .get(i.dispatch!,i.generation,i.caller.sourceId,i.caller.sessionId);
}
export function declareIntent(db:DatabaseSync,r:Request,actor:Actor,validate:()=>void) {
  const c=runControl(db);need(c.enabled,'disabled');const payloadHash=hash([r,actor.sourceId,actor.sessionId]);
  const cleanup=cleanupInstalled(db)?cleanupState(db,actor.sourceId,r.plan):undefined;
  need(cleanup?.state!=='deleted','not-found');need(cleanup?.state!=='archived','closed');
  const old=db.prepare('SELECT payload_hash,receipt FROM receipts WHERE source=? AND plan=? AND oid=?').get(actor.sourceId,r.plan,r.oid!);
  if(old){
    need(old.payload_hash===payloadHash,'operation-reused');
    const receipt=JSON.parse(String(old.receipt));
    const labelled=receipt.labelledDelegation;
    if(r.label!==undefined&&['pending','reserved'].includes(labelled?.state)){
      const reason=labelledFenceReason(labelled,c.generation,Number(cleanup?.generation??0));
      const intent=activeIntent(db,actor.sourceId,actor.sessionId,r.label);
      if(reason||intent?.request.plan!==r.plan||intent.request.oid!==r.oid)
        return {...receipt,labelledDelegation:{...labelled,state:'retired',reason:reason??'missing-proof',recovery:'redeclare-or-link'}};
    }
    if(cleanup?.state==='visible'&&['pending','reserved'].includes(receipt.delegation?.state)){
      const intent=activeIntent(db,actor.sourceId,actor.sessionId);
      if(intent?.request.plan!==r.plan||intent.request.oid!==r.oid)
        return {...receipt,delegation:{...receipt.delegation,state:'retired',reason:'closed',recovery:'redeclare-or-link'}};
    }
    return receipt;
  }
  validate();
  if(r.label!==undefined)installLabelledIntents(db);
  const labelled=labelledIntentsInstalled(db);
  // An older cleanup writer can create its optional tables on first use.
  // Discard rows fenced by its cleanup generation before testing live capacity.
  if(labelled&&cleanupInstalled(db))db.exec(`DELETE FROM delegation_labels WHERE EXISTS(SELECT 1 FROM cleanup_state c WHERE c.source=delegation_labels.source AND c.plan=delegation_labels.plan AND c.generation!=delegation_labels.cleanup_rev)`);
  const current=activeIntent(db,actor.sourceId,actor.sessionId,r.label);
  if(r.label===undefined?labelledIntentCount(db,actor.sourceId,actor.sessionId)>0:activeIntent(db,actor.sourceId,actor.sessionId))throw new PendingDelegationError();
  if(r.assign!.length){
    if(current)throw new PendingDelegationError();
    if(r.label!==undefined&&db.prepare(`SELECT 1 FROM delegation_labels i,json_each(i.payload,'$.request.assign') item
      WHERE i.source=? AND i.plan=? AND item.value IN (SELECT value FROM json_each(?)) LIMIT 1`).get(actor.sourceId,r.plan,JSON.stringify(r.assign)))throw new PendingDelegationError();
    const count=db.prepare(`SELECT (SELECT count(*) FROM runs_intents)${labelled?'+(SELECT count(*) FROM delegation_labels)':''} AS n`).get()!.n;
    need(Number(count)<RUN_LIMITS.intents,'busy');
  } else if(current){
    if(r.label!==undefined&&current.request.plan!==r.plan)throw new PendingDelegationError();
    intentDisposition(db,current,'retired','cancelled',current.dispatch??undefined);
    deleteIntent(db,current);
  }
  const i:DurableIntent={request:r,caller:{sourceId:actor.sourceId,sessionId:actor.sessionId},generation:c.generation,bindOid:`binding-${randomUUID()}`,dispatch:null,...(r.label===undefined?{}:{cleanupRev:Number(cleanup?.generation??0)})};
  db.prepare('INSERT INTO receipts VALUES(?,?,?,?,?)').run(actor.sourceId,r.plan,r.oid!,payloadHash,'{}');
  if(r.assign!.length){
    if(r.label===undefined)db.prepare('INSERT INTO runs_intents VALUES(?,?,?,?,?,NULL,?)').run(actor.sourceId,actor.sessionId,r.plan,r.oid!,c.generation,JSON.stringify(i));
    else db.prepare('INSERT INTO delegation_labels VALUES(?,?,?,?,?,?,NULL,?,?)').run(actor.sourceId,actor.sessionId,r.label,r.plan,r.oid!,c.generation,i.cleanupRev!,JSON.stringify(i));
  }
  return intentDisposition(db,i,r.assign!.length?'pending':'retired',r.assign!.length?undefined:'cancelled');
}
export function reservedById(db:DatabaseSync,source:string,parent:string,dispatch:string):DurableIntent|null {
  const i=activeIntent(db,source,parent);
  if(i?.dispatch===dispatch)return i;
  if(!labelledIntentsInstalled(db))return null;
  const found=readIntent(db.prepare('SELECT dispatch,payload FROM delegation_labels WHERE source=? AND parent=? AND dispatch=?').get(source,parent,dispatch));
  if(!found)return null;
  const cleanup=cleanupInstalled(db)?cleanupState(db,source,found.request.plan):undefined;
  return found.cleanupRev===Number(cleanup?.generation??0)?found:null;
}
export function reservedIntent(db:DatabaseSync,k:DispatchKey):DurableIntent|null {return reservedById(db,k.source,k.parent,keyId(k));}
function deleteIntent(db:DatabaseSync,i:DurableIntent) {
  if(i.request.label===undefined)db.prepare('DELETE FROM runs_intents WHERE source=? AND parent=? AND oid=?').run(i.caller.sourceId,i.caller.sessionId,i.request.oid!);
  else db.prepare('DELETE FROM delegation_labels WHERE source=? AND parent=? AND label=? AND oid=?').run(i.caller.sourceId,i.caller.sessionId,i.request.label,i.request.oid!);
}
export function settleIntent(db:DatabaseSync,i:DurableIntent,receipt?:Receipt,reason?:string) {
  intentDisposition(db,i,receipt?'bound':'retired',reason,i.dispatch??undefined,receipt);deleteIntent(db,i);
}
interface DelegationRefusal {
  plan:string; label?:string; declaration:DelegationDeclaration; reason:string; recovery:'redeclare-or-link';
}
export interface DelegationRefusals {
  sourceId:string; sessionId:string; complete:boolean; refusals:DelegationRefusal[];
}
/** Read-only recovery evidence shared by coordinator guidance and UI projection.
 * Recovery suppresses a note, never grants authority or changes a receipt. */
export function delegationAssignmentRecovery(db:DatabaseSync,sourceId:string,plan:string,sessionId:string,a:DelegationDeclaration,budget:number) {
  const current=db.prepare('SELECT length(CAST(snapshot AS BLOB)) AS bytes,CASE WHEN length(CAST(snapshot AS BLOB))<=? THEN snapshot END AS snapshot FROM plans WHERE source=? AND id=?').get(Math.max(0,budget),sourceId,plan);
  const result={bytes:Number(current?.bytes??0),complete:true,recovered:false,finished:false as boolean|null};
  if(!current)return result;
  if(typeof current.snapshot!=='string'){result.complete=false;return result;}
  try{
    const p=JSON.parse(current.snapshot);
    if(p.sourceId!==sourceId||p.id!==plan||p.sessionId!==sessionId||!Number.isSafeInteger(p.revision)||!Array.isArray(p.items)||!Array.isArray(p.links))result.complete=false;
    else{result.finished=p.lifecycle==='active'?false:['finished','failed','cancelled'].includes(p.lifecycle)?true:null;result.recovered=p.revision>a.declaredRevision&&a.taskIds.length>0&&a.taskIds.every(id=>{
      const item=p.items.find((i:any)=>i?.id===id);
      return item?.kind==='task'&&identifier(item.assigneeSessionId)&&item.assigneeSessionId!==sessionId&&p.links.some((l:any)=>l?.sessionId===item.assigneeSessionId&&Array.isArray(l.itemIds)&&l.itemIds.includes(id));
    });}
  }catch{result.complete=false;}
  return result;
}
/** The plans this session coordinates. Only a plan's own session can declare for it and a plan never changes its
 * session, so receipts of every other plan are irrelevant to it. Where the newest plans do not cover the source, the
 * latest declarations name older plans still in use. Counts and bytes bound the read, never time: the same Store must
 * give the same answer, or a note built from it would change by itself. */
function coordinatedPlans(db:DatabaseSync,sourceId:string,sessionId:string):{ids:string[];complete:boolean} {
  const rows=db.prepare('SELECT rowid AS row,octet_length(snapshot) AS bytes FROM plans WHERE source=? ORDER BY rowid DESC LIMIT ?').all(sourceId,DELEGATION_VIEW_LIMITS.plans+1);
  let bytes=0,admitted=0;
  while(admitted<rows.length&&admitted<DELEGATION_VIEW_LIMITS.plans&&bytes+Number(rows[admitted]!.bytes)<=DELEGATION_VIEW_LIMITS.inputBytes)bytes+=Number(rows[admitted++]!.bytes);
  const owned=!admitted?[]:db.prepare(`SELECT id,owner FROM (SELECT id,CASE WHEN json_valid(snapshot) THEN json_extract(snapshot,'$.sessionId') END AS owner FROM plans WHERE source=? AND rowid>=?)
    WHERE owner=? OR owner IS NULL`).all(sourceId,rows[admitted-1]!.row!,sessionId);
  const ids=new Set(owned.filter(r=>r.owner!==null).map(r=>String(r.id))), covered=admitted===rows.length;
  if(!covered)for(const r of db.prepare(`SELECT DISTINCT plan FROM (SELECT source,plan,receipt FROM receipts ORDER BY rowid DESC LIMIT ?)
    WHERE source=? AND json_valid(receipt) AND ? IN (json_extract(receipt,'$.delegation.declaration.coordinatorSessionId'),json_extract(receipt,'$.labelledDelegation.declaration.coordinatorSessionId'))`).all(DELEGATION_VIEW_LIMITS.planReceipts,sourceId,sessionId))ids.add(String(r.plan));
  return {ids:[...ids],complete:covered&&owned.every(r=>r.owner!==null)};
}
/** Bounded receipt window, never an authority check or an intent mutation. It holds
 * the delegation receipts of this session's own plans: neither other sessions nor
 * ordinary reports of these plans use it up. Old
 * receipts without exact declaration identity are unavailable, not guessed.
 * Current plan assignments can suppress recovered refusals, never grant authority.
 * No scan of run payloads, prompts or titles is needed. */
export function delegationRefusals(db:DatabaseSync,binding:RunBinding,sourceId:string,sessionId:string):DelegationRefusals {
  need(identifier(sourceId)&&identifier(sessionId));
  const result:DelegationRefusals={sourceId,sessionId,complete:true,refusals:[]};
  if(!binding.verified||binding.sourceId!==sourceId||db.prepare('SELECT verified FROM sources WHERE id=?').get(sourceId)?.verified!==1){result.complete=false;return result;}
  const control=runControl(db);
  if(!control.enabled){result.complete=false;return result;}
  const plans=coordinatedPlans(db,sourceId,sessionId);
  result.complete=plans.complete;
  if(!plans.ids.length)return result;
  const own=JSON.stringify(plans.ids), scope='FROM receipts WHERE source=? AND plan IN (SELECT value FROM json_each(?))';
  // Older receipts than this are not looked at, whatever they are.
  const beyond=db.prepare(`SELECT rowid AS row ${scope} ORDER BY rowid DESC LIMIT 1 OFFSET ?`).get(sourceId,own,DELEGATION_VIEW_LIMITS.planReceipts);
  const rows=db.prepare(`SELECT plan,oid,length(CAST(receipt AS BLOB)) AS bytes,CASE WHEN length(CAST(receipt AS BLOB))<=16384 THEN receipt END AS receipt ${scope} AND rowid>?
    AND CASE WHEN json_valid(receipt) THEN json_type(receipt,'$.delegation') IS NOT NULL OR json_type(receipt,'$.labelledDelegation') IS NOT NULL ELSE 1 END
    ORDER BY rowid DESC LIMIT ?`).all(sourceId,own,beyond?.row??-1,DELEGATION_VIEW_LIMITS.receipts+1);
  if(beyond||rows.length>DELEGATION_VIEW_LIMITS.receipts)result.complete=false;
  let bytes=0;
  const seen=new Set<string>(), unreadablePlans=new Set<string>();
  for(const row of rows.slice(0,DELEGATION_VIEW_LIMITS.receipts)){
    bytes+=Number(row.bytes);if(bytes>DELEGATION_VIEW_LIMITS.inputBytes){result.complete=false;break;}
    if(typeof row.receipt!=='string'){result.complete=false;unreadablePlans.add(String(row.plan));continue;}
    let r:any;try{r=JSON.parse(row.receipt);}catch{result.complete=false;unreadablePlans.add(String(row.plan));continue;}
    const d=r?.labelledDelegation??r?.delegation;if(!d)continue;
    const label=r?.labelledDelegation?d.label:undefined;
    if(r?.labelledDelegation&&!identifier(label)){result.complete=false;unreadablePlans.add(String(row.plan));continue;}
    // A malformed newer declaration also supersedes older evidence. Do not
    // resurrect an old refusal just because the latest metadata is unreadable.
    const key=label===undefined?String(row.plan):JSON.stringify([row.plan,label]);
    if(seen.has(key)||unreadablePlans.has(String(row.plan)))continue;
    const a=d.declaration;
    if(!a){result.complete=false;seen.add(key);continue;}
    if(d.sourceId!==sourceId||a.coordinatorSessionId!==sessionId)continue;
    seen.add(key);
    if(!identifier(row.plan)||r.plan!==row.plan||a.oid!==row.oid||!identifier(a.oid)||!Number.isSafeInteger(a.declaredRevision)||a.declaredRevision<1||r.rev!==a.declaredRevision||!Array.isArray(a.taskIds)||a.taskIds.length>DELEGATION_VIEW_LIMITS.tasks||!a.taskIds.every(identifier)||new Set(a.taskIds).size!==a.taskIds.length||a.dispatch!==null&&(!a.dispatch||a.dispatch.tool!=='subagent'||!identifier(a.dispatch.messageId)||!identifier(a.dispatch.callId))){result.complete=false;continue;}
    // Only the latest declaration per plan matters. A fresh pending/bound/cancel
    // declaration must not resurrect an older refusal in coordinator guidance.
    const cleanup=cleanupInstalled(db)?cleanupState(db,sourceId,r.plan):undefined;
    if(cleanup?.state==='archived'||cleanup?.state==='deleted')continue;
    // Read a pending/reserved receipt as the per-plan reader does (ui/shared/adapter.ts
    // intentDeclaration): pending names no dispatch, reserved names one, both declare a task.
    // A failing receipt is unreadable evidence, never a `closed` refusal. Retired (both
    // cancellation shapes) and bound receipts are not checked here and read as before.
    if(['pending','reserved'].includes(d.state)&&((d.state==='reserved')!==(a.dispatch!==null)||!a.taskIds.length)){result.complete=false;continue;}
    // Cleanup retires an intent without rewriting its guarded receipt. Only a
    // restored plan (explicit visible cleanup record, as replay requires) explains
    // a pending/reserved receipt with no active intent; otherwise it is incomplete.
    const pending=['pending','reserved'].includes(d.state);
    const current=pending?activeIntent(db,sourceId,sessionId,label):null;
    const orphaned=pending&&(!current||current.request.plan!==r.plan||current.request.oid!==row.oid);
    const fence=pending&&label!==undefined?labelledFenceReason(d,control.generation,Number(cleanup?.generation??0)):null;
    if(fence==='invalid'||orphaned&&!fence&&label===undefined&&cleanup?.state!=='visible'){result.complete=false;continue;}
    const reason=fence??(orphaned?(label===undefined?'closed':'missing-proof'):d.reason);
    if(!orphaned&&!fence&&d.state!=='retired'||reason==='cancelled'||!a.taskIds.length)continue;
    // Explicit links have no delegation receipt. Read the bounded current
    // assignment instead; historical refusals and their exact retries stay intact.
    const recovery=delegationAssignmentRecovery(db,sourceId,r.plan,sessionId,a,DELEGATION_VIEW_LIMITS.inputBytes-bytes);
    bytes+=recovery.bytes;
    if(!recovery.complete||recovery.finished===null)result.complete=false;
    // Nothing is left to hand out in a finished plan. Only closing it with a declaration still waiting is worth a note.
    if(recovery.recovered||recovery.finished&&reason!=='closed')continue;
    if(result.refusals.length===3){result.complete=false;continue;}
    const reasons=['relevant-change','conflict','structural-change','closed','assignment','source-unverified','unverified','incomplete-proof','missing-proof','budget','dispatch-unconfirmed','binding','disabled','capture-disabled','not-found','storage','corrupt','schema','busy'];
    result.refusals.push({plan:r.plan,...(label===undefined?{}:{label}),declaration:{oid:a.oid,coordinatorSessionId:sessionId,declaredRevision:a.declaredRevision,taskIds:[...a.taskIds],dispatch:a.dispatch?{tool:'subagent',messageId:a.dispatch.messageId,callId:a.dispatch.callId}:null},reason:reasons.includes(reason)?reason:'unverified',recovery:'redeclare-or-link'});
  }
  return result;
}
