/** Stored run rows and the evidence kept beside them: validation, bounded writes, capacity and epochs. */
import { createHash } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { canonical } from './canonical.ts';
import { labelledIntentsInstalled } from './labelled-intents.ts';
import { identifier, requireProgress as need } from './progress.ts';
import { integer, obj, RUN_LIMITS, type DispatchKey, type ExecutionObservation, type RunRow, type StoredRunRow } from './run-contract.ts';
import { bump, loss, runCaptureUnavailable } from './run-schema.ts';

export interface StartEvidence { event:ExecutionObservation; epochs:number[]; ambiguous?:boolean }
export interface Candidate { start:ExecutionObservation|null; end:ExecutionObservation|null; startEpoch?:number; endEpoch?:number; startEpochs?:number[]; endEpochs?:number[]; startEvidence?:Record<string,StartEvidence>; ambiguous?:boolean }
function claimValue(value:unknown):NonNullable<RunRow['claimed']> {
  need(obj(value)&&Object.keys(value).length===6&&Object.keys(value).every(k=>['oid','outcome','summary','reportedAt','sessionId','association'].includes(k))&&identifier(value.oid)&&identifier(value.sessionId)&&['done','partial','blocked'].includes(value.outcome)&&typeof value.summary==='string'&&value.summary.trim().length>0&&value.summary.length<=200&&!/[\u0000\r\n\u2028\u2029]/.test(value.summary)&&integer(value.reportedAt)&&['execution','session-only'].includes(value.association),'corrupt');
  return {oid:value.oid,outcome:value.outcome,summary:value.summary,reportedAt:value.reportedAt,sessionId:value.sessionId,association:value.association};
}
export type ClaimFence=[string,string];
type StartEvent=[string,number];
function startEvent(value:unknown):StartEvent {
  need(Array.isArray(value)&&value.length===2&&identifier(value[0])&&integer(value[1]),'corrupt');return value as StartEvent;
}
export function epochList(value:unknown):number[] {
  need(Array.isArray(value)&&value.length<=RUN_LIMITS.observationEpochs&&value.every(integer)&&new Set(value).size===value.length,'corrupt');return value as number[];
}
/** Every execution fact needs common observation provenance or positive adjacency. */
export function factContinuity(startEpochs:number[],factEpochs:number[],startSequence?:number,factSequence?:number):boolean {
  return factEpochs.some(epoch=>startEpochs.includes(epoch))||startSequence!==undefined&&factSequence===startSequence+1;
}
export function stagedClaim(value:string) {
  const {_epochs,...claim}=JSON.parse(value);
  return {claim:claimValue(claim),epochs:_epochs===undefined?[]:epochList(_epochs)};
}
export function claimEpochs(db:DatabaseSync,r:StoredRunRow):number[] {
  const value=db.prepare("SELECT json_extract(payload,'$._claimEpochs') AS epochs FROM runs_rows WHERE id=?").get(r.id);
  return value?.epochs?epochList(JSON.parse(String(value.epochs))):[];
}
export function eventEpochs(c:Candidate,kind:'start'|'end'):number[] {
  const list=c[kind==='start'?'startEpochs':'endEpochs'],single=c[kind==='start'?'startEpoch':'endEpoch'];
  return list!==undefined?epochList(list):single!==undefined?epochList([single]):[];
}
export function candidateStarts(c:Candidate):StartEvidence[] {
  return [...Object.values(c.startEvidence??{}),...(c.start?[{event:c.start,epochs:eventEpochs(c,'start'),ambiguous:c.ambiguous}]:[])].sort((a,b)=>a.event.sequence-b.event.sequence);
}
export function mergeEpochs(db:DatabaseSync,known:number[],observed:number[]):number[] {
  const merged=[...new Set([...known,...observed])];
  if(merged.length>RUN_LIMITS.observationEpochs){runCaptureUnavailable(db);return known;}
  return merged;
}
export function runEventEpochs(db:DatabaseSync,r:StoredRunRow,kind:'start'|'end'):number[] {
  const value=db.prepare(`SELECT json_extract(payload,'$._${kind}Epochs') AS epochs,json_extract(payload,'$._epoch') AS epoch FROM runs_rows WHERE id=?`).get(r.id);
  return value?.epochs?epochList(JSON.parse(String(value.epochs))):integer(value?.epoch)?[Number(value.epoch)]:[];
}
function claimFence(value:unknown):ClaimFence {
  need(Array.isArray(value)&&value.length===2&&identifier(value[0])&&typeof value[1]==='string'&&/^[a-f0-9]{64}$/.test(value[1]),'corrupt');
  return value as ClaimFence;
}
export function row(value:unknown):StoredRunRow {
  need(typeof value==='string'&&Buffer.byteLength(value)<=RUN_LIMITS.dtoBytes,'corrupt');
  let r:StoredRunRow&{_retiredClaim?:unknown;_startEvent?:unknown;_epoch?:unknown;_startEpochs?:unknown;_endEpochs?:unknown;_claimEpochs?:unknown;_refresh?:unknown};try{r=JSON.parse(value);}catch{need(false,'corrupt');}
  need(obj(r!)&&identifier(r.id)&&identifier(r.source)&&identifier(r.parentSessionId)&&(r.childSessionId===null||identifier(r.childSessionId))&&obj(r.ran)&&['unknown','running','succeeded','failed','interrupted'].includes(r.ran.state),'corrupt');
  if(Object.hasOwn(r,'_retiredClaim')){need(r.childSessionId!==null,'corrupt');claimFence(r._retiredClaim);delete r._retiredClaim;}
  if(Object.hasOwn(r,'_startEvent')){need(r.childSessionId!==null&&r.ran.startedAt!==null,'corrupt');startEvent(r._startEvent);delete r._startEvent;}
  if(Object.hasOwn(r,'_epoch')){need(integer(r._epoch),'corrupt');delete r._epoch;}
  for(const key of ['_startEpochs','_endEpochs','_claimEpochs'] as const)if(Object.hasOwn(r,key)){epochList(r[key]);delete r[key];}
  if(Object.hasOwn(r,'_refresh')){need(Array.isArray(r._refresh)&&r._refresh.length===2&&integer(r._refresh[0])&&[0,1,false,true].includes(r._refresh[1]),'corrupt');delete r._refresh;}
  const keys=(v:unknown,allowed:string[])=>obj(v)&&Object.keys(v).length===allowed.length&&Object.keys(v).every(k=>allowed.includes(k));
  const time=(v:unknown)=>v===null||integer(v);
  need(keys(r,['id','kind','source','parentSessionId','childSessionId','tool','agent','description','dispatch','planContext','ran','claimed','accepted'])&&['dispatch','historical-session'].includes(r.kind)&&[null,'subagent','task'].includes(r.tool)&&(r.agent===null||typeof r.agent==='string'&&r.agent.length<=80)&&(r.description===null||typeof r.description==='string'&&r.description.length<=200),'corrupt');
  need(r.dispatch===null||keys(r.dispatch,['messageId','callId','at'])&&identifier(r.dispatch.messageId)&&identifier(r.dispatch.callId)&&integer(r.dispatch.at),'corrupt');
  need(r.planContext===null||keys(r.planContext,['plan','revision','observedAt'])&&identifier(r.planContext.plan)&&integer(r.planContext.revision)&&integer(r.planContext.observedAt),'corrupt');
  need(keys(r.ran,['state','dispatchState','startedAt','endedAt','updatedAt','provenance','eventId','sequence','errorType','interruptionReason'])&&['pending','returned','failed-unconfirmed','unconfirmed','historical'].includes(r.ran.dispatchState)&&['dispatch','native-event','native-session'].includes(r.ran.provenance)&&time(r.ran.startedAt)&&time(r.ran.endedAt)&&integer(r.ran.updatedAt)&&(r.ran.eventId===null||identifier(r.ran.eventId))&&time(r.ran.sequence)&&(r.ran.errorType===null||r.ran.errorType===safeErrorType(r.ran.errorType))&&[null,'user','shutdown','superseded','inactivity','unknown'].includes(r.ran.interruptionReason),'corrupt');
  if(r.claimed)claimValue(r.claimed);
  if(r.accepted)need(keys(r.accepted,['plan','revision','items','omittedItems'])&&identifier(r.accepted.plan)&&integer(r.accepted.revision)&&integer(r.accepted.omittedItems)&&Array.isArray(r.accepted.items)&&r.accepted.items.length<=50&&r.accepted.items.every(i=>keys(i,['id','status'])&&identifier(i.id)&&['pending','working','blocked','done','skipped'].includes(i.status)),'corrupt');
  return r;
}
export function save(db:DatabaseSync,r:StoredRunRow,retiredClaim?:ClaimFence,provenStart?:StartEvent,evidence?:{start?:number[];end?:number[];claim?:number[]}) {
  const existing=db.prepare("SELECT json_extract(payload,'$._retiredClaim') AS fence,json_extract(payload,'$._startEvent') AS start,json_extract(payload,'$._epoch') AS epoch,json_extract(payload,'$._startEpochs') AS start_epochs,json_extract(payload,'$._endEpochs') AS end_epochs,json_extract(payload,'$.ran.eventId') AS event,json_extract(payload,'$._refresh') AS refresh FROM runs_rows WHERE id=?").get(r.id);
  const fence=retiredClaim??(existing?.fence?claimFence(JSON.parse(String(existing.fence))):undefined);
  const start=provenStart??(existing?.start?startEvent(JSON.parse(String(existing.start))):undefined);
  const startEpochs=evidence?.start??(existing?.start_epochs?epochList(JSON.parse(String(existing.start_epochs))):undefined);
  const endEpochs=r.ran.endedAt===null?undefined:evidence?.end??(existing?.event===r.ran.eventId&&existing?.end_epochs?epochList(JSON.parse(String(existing.end_epochs))):undefined);
  const refresh=existing?.refresh?JSON.parse(String(existing.refresh)) as [number,boolean|number]:undefined;
  const claims=r.claimed?(evidence?.claim??claimEpochs(db,r)):undefined;
  const payload={...r,...(fence?{_retiredClaim:fence}:{}),...(start?{_startEvent:start}:{}),...(existing?.epoch!==null&&existing?.epoch!==undefined?{_epoch:existing.epoch}:{}),...(startEpochs?{_startEpochs:startEpochs}:{}),...(endEpochs?{_endEpochs:endEpochs}:{}),...(claims?{_claimEpochs:claims}:{}),...(refresh?{_refresh:[refresh[0],Number(refresh[1])]}:{})};
  let text=JSON.stringify(payload);
  if(Buffer.byteLength(text)>RUN_LIMITS.dtoBytes){
    // Display hints and a cached accepted projection cannot block host facts or
    // durable claim fences. The read seam can re-project current accepted tasks.
    r.agent=null;r.description=null;r.accepted=null;
    payload.agent=null;payload.description=null;payload.accepted=null;loss(db);
    text=JSON.stringify(payload);
  }
  if(Buffer.byteLength(text)>RUN_LIMITS.dtoBytes){
    // Empty evidence sets mean no epoch proof, never fallback to an invented
    // observer. Keep native start identity, authored claims and retirement fences.
    const proof=claims?.find(epoch=>startEpochs?.includes(epoch));
    if(payload._startEpochs)payload._startEpochs=proof===undefined?[]:[proof];
    if(payload._claimEpochs)payload._claimEpochs=proof===undefined?[]:[proof];
    if(payload._endEpochs)payload._endEpochs=[];
    runCaptureUnavailable(db);text=JSON.stringify(payload);
  }
  if(Buffer.byteLength(text)>RUN_LIMITS.dtoBytes){runCaptureUnavailable(db);return false;}
  row(text);
  db.prepare('UPDATE runs_rows SET child=?,terminal=?,payload=? WHERE id=?').run(r.childSessionId,Number(['succeeded','failed','interrupted'].includes(r.ran.state)||r.ran.dispatchState==='failed-unconfirmed'||r.ran.dispatchState==='unconfirmed'&&r.childSessionId===null),text,r.id);bump(db);
  return true;
}
export function retainedCount(db:DatabaseSync):number {
  return Number(db.prepare('SELECT (SELECT count(*) FROM runs_rows)+(SELECT count(*) FROM runs_jobs)+(SELECT count(*) FROM runs_retired)+(SELECT count(*) FROM runs_recovery_lease)+(SELECT count(*) FROM runs_claims)+(SELECT count(*) FROM runs_recovery_work) AS n').get()!.n);
}
export function capacity(db:DatabaseSync,parent?:{source:string;parent:string}):boolean {
  for(let attempts=0;attempts<4;attempts++) {
    const fullParent=parent&&Number(db.prepare('SELECT count(*) AS n FROM runs_rows WHERE source=? AND parent=?').get(parent.source,parent.parent)!.n)>=RUN_LIMITS.parent;
    if(!fullParent&&retainedCount(db)<RUN_LIMITS.total)return true;
    // A retained row also carries a verified ancestry edge. Never remove the
    // last copy while outgoing retained rows still rely on it for root scope.
    const labelled = labelledIntentsInstalled(db) ? 'AND NOT EXISTS(SELECT 1 FROM delegation_labels i WHERE i.dispatch=runs_rows.id)' : '';
    const victim=db.prepare(`SELECT id,source,child,payload FROM runs_rows WHERE terminal=1 AND NOT EXISTS(SELECT 1 FROM runs_intents i WHERE i.dispatch=runs_rows.id) ${labelled}
      AND (child IS NULL OR NOT EXISTS(SELECT 1 FROM runs_rows d WHERE d.source=runs_rows.source AND d.parent=runs_rows.child)
        OR EXISTS(SELECT 1 FROM runs_rows edge WHERE edge.source=runs_rows.source AND edge.parent=runs_rows.parent AND edge.child=runs_rows.child AND edge.id!=runs_rows.id))
      ${fullParent?'AND source=? AND parent=?':''} ORDER BY at,id LIMIT 1`).get(...(fullParent?[parent!.source,parent!.parent]:[]));
    if(!victim){loss(db);return false;}
    const r=row(victim.payload);
    const dropped=JSON.parse(String(victim.payload))._retiredClaim as ClaimFence|undefined;
    if((r.claimed||dropped)&&r.childSessionId) {
      // A bounded retirement fence rejects a pruned handoff retry. If safety
      // fences use the entire budget, admission refuses rather than dropping one.
      const fences=new Map<string,string>(dropped?[dropped]:[]);
      if(r.claimed)fences.set(r.claimed.oid,hash([r.claimed.outcome,r.claimed.summary]));
      if(retainedCount(db)+fences.size-1>RUN_LIMITS.total){loss(db);return false;}
      for(const [oid,digest] of fences)db.prepare('INSERT INTO runs_retired VALUES(?,?,?,?,?) ON CONFLICT(source,child,oid) DO UPDATE SET execution=max(execution,excluded.execution)').run(r.source,r.childSessionId,r.ran.sequence??0,oid,digest);
    }
    db.prepare('DELETE FROM runs_rows WHERE id=?').run(victim.id);loss(db);
  }
  return false;
}
export function metadataString(v:unknown,max:number):string|null { return typeof v==='string'?v.replace(/[\u0000\r\n\t\u2028\u2029]/g,' ').slice(0,max)||null:null; }
export function safeErrorType(v:unknown):string { return typeof v==='string'&&/^[A-Za-z0-9_.:-]{1,80}$/.test(v)?v:'unknown'; }
export function hash(v:unknown) {return createHash('sha256').update(canonical(v)).digest('hex');}
export function keyId(k:DispatchKey){return hash([k.source,k.parent,k.message,k.call]);}
export function candidate(db:DatabaseSync,source:string,child:string):Candidate|null {
  const r=db.prepare('SELECT CASE WHEN length(CAST(payload AS BLOB))<=4096 THEN payload END AS payload FROM runs_candidates WHERE source=? AND child=?').get(source,child);
  if(!r)return null;need(typeof r.payload==='string','corrupt');return JSON.parse(r.payload) as Candidate;
}
export function provenStart(db:DatabaseSync,r:StoredRunRow):ExecutionObservation|null {
  const stored=db.prepare("SELECT json_extract(payload,'$._startEvent') AS start FROM runs_rows WHERE id=?").get(r.id);
  const proof=stored?.start?startEvent(JSON.parse(String(stored.start))):r.ran.state==='running'&&r.ran.eventId&&r.ran.sequence!==null?[r.ran.eventId,r.ran.sequence] as StartEvent:null;
  return proof&&r.childSessionId&&r.ran.startedAt!==null?{source:r.source,child:r.childSessionId,id:proof[0],sequence:proof[1],at:r.ran.startedAt,state:'running',errorType:null,interruptionReason:null}:null;
}
export function nextStart(db:DatabaseSync,start:ExecutionObservation):ExecutionObservation|null {
  const stored=db.prepare(`SELECT payload,coalesce(json_extract(payload,'$._startEvent[1]'),CASE WHEN json_extract(payload,'$.ran.state')='running' THEN json_extract(payload,'$.ran.sequence') END) AS sequence
    FROM runs_rows WHERE source=? AND child=? AND message IS NOT NULL AND sequence>? ORDER BY sequence LIMIT 1`).get(start.source,start.child,start.sequence);
  const known=stored?provenStart(db,row(stored.payload)):null,c=candidate(db,start.source,start.child),pending=c&&candidateStarts(c).find(s=>s.event.sequence>start.sequence)?.event;
  return pending&&pending.sequence>start.sequence&&(!known||pending.sequence<known.sequence)?pending:known;
}
