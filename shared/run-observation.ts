/** Dispatch hooks and host execution events: which run an execution belongs to, and its interval bounds. */
import type { DatabaseSync } from 'node:sqlite';
import { cleanupInstalled, cleanupState } from './cleanup.ts';
import { dispatchLabel } from './labelled-intents.ts';
import { identifier, requireProgress as need, type Actor } from './progress.ts';
import { attachClaim, saveFacts } from './run-claims.ts';
import { integer, obj, RUN_LIMITS, type DispatchKey, type ExecutionObservation, type RunRow, type StoredRunRow } from './run-contract.ts';
import { activeIntent, intentDisposition, labelledFenceReason, reservedById, settleIntent } from './run-intents.ts';
import { refreshGapOutcome } from './run-recovery.ts';
import { candidate, candidateStarts, capacity, epochList, eventEpochs, factContinuity, keyId, mergeEpochs, metadataString, nextStart, provenStart, row, runEventEpochs, safeErrorType, save, type Candidate, type StartEvidence } from './run-rows.ts';
import { bump, loss, observationEpoch, runCaptureUnavailable, runControl } from './run-schema.ts';

function dropCandidateStart(c:Candidate,id:string) {
  if(c.start?.id===id){c.start=null;c.ambiguous=false;}
  if(c.startEvidence)delete c.startEvidence[id];
}
function validKey(k:DispatchKey){need([k.source,k.parent,k.message,k.call].every(identifier));}
function captureIdentity(db:DatabaseSync,actor:Actor) {
  // sessions also participates in directory-filtered progress reads. Passive
  // capture may add a new unreported identity, never refresh reported identity
  // or repair a missing participant row and thereby alter progress visibility.
  if(db.prepare('SELECT 1 FROM sessions WHERE source=? AND id=?').get(actor.sourceId,actor.sessionId))return;
  const participant=db.prepare(`SELECT 1 FROM plans WHERE source=? AND (json_extract(snapshot,'$.sessionId')=?
    OR EXISTS(SELECT 1 FROM json_each(snapshot,'$.links') l WHERE json_extract(l.value,'$.sessionId')=?))
    UNION ALL SELECT 1 FROM contributions WHERE source=? AND json_extract(payload,'$.attributedSessionId')=? LIMIT 1`).get(actor.sourceId,actor.sessionId,actor.sessionId,actor.sourceId,actor.sessionId);
  if(!participant)db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(actor.sourceId,actor.sessionId,JSON.stringify(actor));
}
function associatedPlan(db:DatabaseSync,actor:Actor,at:number):RunRow['planContext'] {
  // Bounded complete discovery: historical contributions never count as context.
  // Archived plans are excluded before the candidate limit: they never count toward ambiguity.
  const visible=cleanupInstalled(db)?" AND NOT EXISTS(SELECT 1 FROM cleanup_state c WHERE c.source=plans.source AND c.plan=plans.id AND c.state IN('archived','deleted'))":'';
  const eligible=db.prepare(`SELECT id,revision FROM plans WHERE source=? AND json_extract(snapshot,'$.lifecycle')='active'${visible} AND
    (json_extract(snapshot,'$.sessionId')=? OR EXISTS(SELECT 1 FROM json_each(snapshot,'$.links') l WHERE json_extract(l.value,'$.sessionId')=? AND json_array_length(json_extract(l.value,'$.itemIds'))>0)) LIMIT 3`).all(actor.sourceId,actor.sessionId,actor.sessionId);
  if(eligible.length>=3)return null;
  const incoming=db.prepare(`SELECT json_extract(payload,'$.planContext.plan') AS plan FROM runs_rows r WHERE source=? AND child=? AND terminal=0 AND json_extract(payload,'$.ran.state')='running' AND json_extract(payload,'$.planContext.plan') IS NOT NULL
    AND (SELECT loss FROM runs_format)=0 AND NOT EXISTS(SELECT 1 FROM runs_candidates c WHERE c.source=r.source AND c.child=r.child AND json_extract(c.payload,'$.start.at')!=json_extract(r.payload,'$.ran.startedAt')) LIMIT 2`).all(actor.sourceId,actor.sessionId);
  if(incoming.length===1){const plan=db.prepare("SELECT id,revision FROM plans WHERE source=? AND id=? AND json_extract(snapshot,'$.lifecycle')='active'").get(actor.sourceId,String(incoming[0]!.plan));if(plan&&(!cleanupInstalled(db)||!['archived','deleted'].includes(String(cleanupState(db,actor.sourceId,String(plan.id))?.state))))eligible.push(plan);}
  const unique=new Map(eligible.map(r=>[String(r.id),r]));const only=[...unique.values()][0];
  return unique.size===1?{plan:String(only!.id),revision:Number(only!.revision),observedAt:at}:null;
}
export function beforeRun(db:DatabaseSync,k:DispatchKey,actor:Actor,tool:'subagent'|'task',input:unknown,at:number,epoch=observationEpoch(db)) {
  validKey(k);need(integer(at)&&integer(epoch));const control=runControl(db);if(!control.enabled)return;
  need(actor.verifiedSource&&actor.sourceId===k.source&&actor.sessionId===k.parent&&actor.ancestry!==null,'binding');
  need(db.prepare('SELECT verified FROM sources WHERE id=?').get(k.source)?.verified===1,'binding');
  const id=keyId(k);if(db.prepare('SELECT 1 FROM runs_rows WHERE id=?').get(id))return;
  if(!capacity(db,k))return;
  const i=obj(input)?input:{};
  const label=tool==='subagent'?dispatchLabel(i.description):null;
  // The modes are exclusive. A singleton, when present, retains its exact
  // next-dispatch semantics regardless of the description.
  let intent=tool==='subagent'?activeIntent(db,k.source,k.parent)??(label===null?null:activeIntent(db,k.source,k.parent,label)):null;
  if(intent?.request.label!==undefined){
    const cleanup=cleanupInstalled(db)?cleanupState(db,k.source,intent.request.plan):undefined;
    // A settled receipt can survive ordinary run pruning. Its call must never
    // reserve a later declaration reusing the label.
    const replay=db.prepare(`SELECT 1 FROM receipts WHERE source=? AND json_type(receipt,'$.labelledDelegation.dispatchId')='text'
      AND json_extract(receipt,'$.labelledDelegation.dispatchId')=? LIMIT 1`).get(k.source,id);
    if(intent.request.label!==label||labelledFenceReason(intent,control.generation,Number(cleanup?.generation??0))||replay)intent=null;
  }
  const r:StoredRunRow={id,kind:'dispatch',source:k.source,parentSessionId:k.parent,childSessionId:null,tool,agent:metadataString(i.agent,80),description:metadataString(i.description??i.title,200),dispatch:{messageId:k.message,callId:k.call,at},planContext:intent&&!intent.dispatch?{plan:intent.request.plan,revision:intent.request.rev!,observedAt:at}:associatedPlan(db,actor,at),ran:{state:'unknown',dispatchState:'pending',startedAt:null,endedAt:null,updatedAt:at,provenance:'dispatch',eventId:null,sequence:null,errorType:null,interruptionReason:null},claimed:null,accepted:null};
  const payload=JSON.stringify({...r,_epoch:epoch});
  if(Buffer.byteLength(payload)>RUN_LIMITS.dtoBytes){runCaptureUnavailable(db);return;}
  db.prepare('INSERT INTO runs_rows VALUES(?,?,?,?,?,?,?,?,?,?)').run(id,k.source,k.parent,null,k.message,k.call,control.generation,0,at,payload);
  if(intent&&!intent.dispatch){
    if(intent.request.label===undefined)db.prepare('UPDATE runs_intents SET dispatch=? WHERE source=? AND parent=? AND dispatch IS NULL').run(id,k.source,k.parent);
    else db.prepare('UPDATE delegation_labels SET dispatch=? WHERE source=? AND parent=? AND label=? AND dispatch IS NULL').run(id,k.source,k.parent,intent.request.label);
    intentDisposition(db,intent,'reserved',undefined,id);
  }
  // Use the existing session owner, without exposing the filesystem location in DTOs.
  captureIdentity(db,actor);bump(db);
}
function saveCandidate(db:DatabaseSync,source:string,child:string,c:Candidate,generation=runControl(db).generation):boolean {
  const payload=JSON.stringify(c);
  if(Buffer.byteLength(payload)>RUN_LIMITS.dtoBytes){
    db.prepare('DELETE FROM runs_candidates WHERE source=? AND child=?').run(source,child);
    runCaptureUnavailable(db);return false;
  }
  db.prepare('INSERT INTO runs_candidates VALUES(?,?,?,?) ON CONFLICT(source,child) DO UPDATE SET generation=excluded.generation,payload=excluded.payload').run(source,child,generation,payload);
  return true;
}
// Missing/unverified identity is not evidence of root status: early child
// events must still be staged before the after hook verifies their ancestry.
const verifiedRootIdentity=`json_extract(s.actor,'$.verifiedSource')=1
  AND json_extract(s.actor,'$.sourceId')=s.source AND json_extract(s.actor,'$.sessionId')=s.id
  AND json_type(s.actor,'$.parentId')='null' AND json_type(s.actor,'$.ancestry')='array'
  AND json_array_length(s.actor,'$.ancestry')=0`;
function adopt(db:DatabaseSync,r:StoredRunRow,c:Candidate) {
  if(!r.dispatch||!r.childSessionId||!c.start||c.ambiguous||c.start.at<r.dispatch.at)return false;
  if(r.ran.startedAt!==null&&r.ran.startedAt!==c.start.at)return false;
  // Only calls admitted by the candidate's start could own an unassociated
  // interval. Once its start is proven, later pending calls cannot block its end.
  if(r.ran.startedAt===null){
    const generation=runControl(db).generation;
    // Capture gaps cannot prove which later execution belongs to an old call.
    // Terminal routing separately requires continuity across generation changes.
    const stored=db.prepare("SELECT generation,json_extract(payload,'$._epoch') AS epoch FROM runs_rows WHERE id=?").get(r.id);
    if(stored?.generation!==generation||!integer(stored.epoch)||!factContinuity([stored.epoch],eventEpochs(c,'start')))return false;
    const staged=candidate(db,r.source,r.childSessionId);
    if(staged&&candidateStarts(staged).some(s=>s.event.sequence<c.start!.sequence&&s.event.at>=r.dispatch!.at&&!db.prepare("SELECT 1 FROM runs_rows WHERE source=? AND child=? AND json_extract(payload,'$._startEvent[0]')=? LIMIT 1").get(r.source,r.childSessionId,s.event.id)))return false;
    if(db.prepare("SELECT 1 FROM runs_rows WHERE source=? AND parent=? AND id!=? AND generation=? AND json_extract(payload,'$._epoch')=? AND child IS NULL AND json_extract(payload,'$.tool')='subagent' AND json_extract(payload,'$.ran.dispatchState')='pending' AND at<=? LIMIT 1").get(r.source,r.parentSessionId,r.id,generation,stored.epoch!,c.start.at))return false;
    // Only still-unassociated calls can compete for a new start. A proven
    // earlier interval is not a competitor, nor can a start be reused.
    if(db.prepare(`SELECT 1 FROM (SELECT terminal,at,generation,json_extract(payload,'$._epoch') AS epoch,json_extract(payload,'$.ran.startedAt') AS started,
      coalesce(json_extract(payload,'$._startEvent[1]'),CASE WHEN json_extract(payload,'$.ran.state')='running' THEN json_extract(payload,'$.ran.sequence') END) AS sequence
      FROM runs_rows WHERE source=? AND child=? AND message IS NOT NULL AND id!=?)
       WHERE (terminal=0 AND generation=? AND epoch=? AND started IS NULL AND at<=?) OR sequence=? OR (sequence>? AND started<?) OR (sequence<? AND started>?) LIMIT 1`).get(r.source,r.childSessionId,r.id,generation,stored.epoch!,c.start.at,c.start.sequence,c.start.sequence,c.start.at,c.start.sequence,c.start.at))return false;
  }
  const e=c.end&&c.end.sequence>c.start.sequence&&c.end.at>=c.start.at?c.end:c.start;
  if(e!==c.start&&!factContinuity(eventEpochs(c,'start'),eventEpochs(c,'end'),c.start.sequence,e.sequence)){loss(db);return false;}
  if(r.ran.endedAt!==null){if(e===c.start||e.sequence>=Number(r.ran.sequence))return false;}
  else if(r.ran.sequence!==null&&e.sequence<=r.ran.sequence){attachClaim(db,r);return false;}
  return recomputeInterval(db,r,c.start,e===c.start?null:e,{start:eventEpochs(c,'start'),end:eventEpochs(c,'end')}).saved?'saved':'dropped';
}
/** The only writer of interval bounds: validate host chronology and claims together. */
function recomputeInterval(db:DatabaseSync,r:StoredRunRow,start:ExecutionObservation,end:ExecutionObservation|null,evidence?:{start?:number[];end?:number[]}):{saved:boolean;displaced:ExecutionObservation|null} {
  const next=nextStart(db,start);
  const wrongOwner=end&&(end.sequence<=start.sequence||next&&end.sequence>=next.sequence);
  const badClock=next&&next.at<start.at||end&&(end.at<start.at||!wrongOwner&&next&&end.at>next.at);
  if(badClock)loss(db);
  const displaced=end&&(wrongOwner||badClock)?end:null;
  if(displaced)end=null;
  const e=end??start;
  // Refining bounds cannot clear an unresolved capture-gap outcome. Only a
  // terminal with proven ownership may replace it with a known outcome.
  const state=!end&&r.ran.startedAt!==null&&r.ran.state==='unknown'?'unknown':e.state;
  r.ran={...r.ran,state,startedAt:start.at,endedAt:end?.at??null,updatedAt:e.at,provenance:'native-event',eventId:e.id,sequence:e.sequence,errorType:e.errorType,interruptionReason:e.interruptionReason};
  return {saved:saveFacts(db,r,start,evidence),displaced};
}
function provenEnd(r:StoredRunRow):ExecutionObservation|null {
  return r.childSessionId&&r.ran.endedAt!==null&&r.ran.eventId&&r.ran.sequence!==null&&['succeeded','failed','interrupted'].includes(r.ran.state)?{source:r.source,child:r.childSessionId,id:r.ran.eventId,sequence:r.ran.sequence,at:r.ran.endedAt,state:r.ran.state as ExecutionObservation['state'],errorType:r.ran.errorType,interruptionReason:r.ran.interruptionReason}:null;
}
function routeTerminal(db:DatabaseSync,e:ExecutionObservation,observed:number[]):{handled:boolean;displaced?:ExecutionObservation;displacedEpochs?:number[]} {
  const rows=db.prepare(`SELECT payload,generation,json_extract(payload,'$._epoch') AS epoch,coalesce(json_extract(payload,'$._startEvent[1]'),CASE WHEN json_extract(payload,'$.ran.state')='running' THEN json_extract(payload,'$.ran.sequence') END) AS sequence
    FROM runs_rows WHERE source=? AND child=? AND message IS NOT NULL AND sequence<? ORDER BY sequence DESC LIMIT 2`).all(e.source,e.child,e.sequence);
  const r=rows[0]&&row(rows[0].payload),start=r&&provenStart(db,r);
  if(!r||!start)return {handled:false};
  if(rows[1]?.sequence===start.sequence){loss(db);return {handled:false};}
  // An observed later start is an interval boundary even while its dispatch
  // identity is unresolved. A later dispatch alone is not execution evidence.
  const pending=candidate(db,e.source,e.child)?.start;
  if(pending&&pending.sequence>start.sequence&&pending.sequence<e.sequence){
    if(pending.at>e.at)loss(db);
    // The host continued this child after a gap and that work has now ended. The end is not this
    // run's, so ask once for the session's own result instead of leaving the run open forever.
    else if(r.ran.endedAt===null)refreshGapOutcome(db,r,e);
    return {handled:false};
  }
  const next=nextStart(db,start);
  if(next&&next.sequence<=e.sequence){loss(db);return {handled:false};}
  if(e.at<start.at||next&&(next.at<start.at||e.at>next.at)){loss(db);return {handled:false};}
  const prior=provenEnd(r);
  if(prior?.sequence===e.sequence){
    if(prior.id!==e.id){loss(db);return {handled:false};}
    const known=runEventEpochs(db,r,'end'),merged=mergeEpochs(db,known,observed);
    if(merged.length!==known.length)save(db,r,undefined,undefined,{end:merged});
    return {handled:true};
  }
  if(prior&&prior.sequence<e.sequence)return {handled:false};
  // Capture settings alone do not prove observation continuity across a reload
  // or subscription loss. Adjacent durable sequence numbers are positive proof;
  // ordinary session events also consume sequence, so never assume adjacency.
  const startEpochs=runEventEpochs(db,r,'start');
  if(!factContinuity(rows[0]!.generation===runControl(db).generation?startEpochs:[],observed,start.sequence,e.sequence)){
    if(r.ran.endedAt===null&&r.ran.state!=='unknown'){r.ran.state='unknown';saveFacts(db,r,start);}
    refreshGapOutcome(db,r,e);
    loss(db);return {handled:false};
  }
  const priorEpochs=prior?runEventEpochs(db,r,'end'):undefined;
  const applied=adopt(db,r,{start,end:e,startEpochs,endEpochs:observed});
  return applied?{handled:true,...(applied==='saved'&&prior?{displaced:prior,displacedEpochs:priorEpochs}:{})}:{handled:false};
}
function correlate(db:DatabaseSync,source:string,child:string) {
  const c=candidate(db,source,child);if(!c)return;
  for(const evidence of candidateStarts(c)){
    const start=evidence.event,epochs=evidence.epochs;
    if(evidence.ambiguous)continue;
    const owners=epochs.length?db.prepare(`SELECT payload FROM runs_rows WHERE source=? AND child=? AND generation=? AND json_extract(payload,'$._epoch') IN (${epochs.map(()=>'?').join(',')}) AND message IS NOT NULL AND terminal=0
      AND json_extract(payload,'$.ran.startedAt') IS NULL AND at<=? LIMIT 2`).all(source,child,runControl(db).generation,...epochs,start.at):[];
    if(owners.length===1&&adopt(db,row(owners[0]!.payload),{start,end:null,startEpochs:epochs}))dropCandidateStart(c,start.id);
  }
  while(c.end){const routed=routeTerminal(db,c.end,eventEpochs(c,'end'));if(!routed.handled)break;c.end=routed.displaced??null;c.endEpochs=routed.displacedEpochs;c.endEpoch=undefined;}
  if(!candidateStarts(c).length&&!c.end)db.prepare('DELETE FROM runs_candidates WHERE source=? AND child=?').run(source,child);
  else saveCandidate(db,source,child,c);
}
export function afterRun(db:DatabaseSync,k:DispatchKey,generation:number,child:Actor|undefined,disposition:'returned'|'failed-unconfirmed'|'unconfirmed') {
  validKey(k);const c=runControl(db);if(!c.enabled||c.generation!==generation)return;
  const stored=db.prepare('SELECT generation,payload FROM runs_rows WHERE id=?').get(keyId(k));if(!stored||stored.generation!==generation)return;
  const r=row(stored.payload);if(r.ran.dispatchState!=='pending'&&!(r.ran.dispatchState==='unconfirmed'&&r.childSessionId===null&&child)){if(child&&r.childSessionId!==child.sessionId)loss(db);return;}
  if(child){
    const parent=db.prepare('SELECT actor FROM sessions WHERE source=? AND id=?').get(k.source,k.parent);need(parent&&typeof parent.actor==='string','binding');const actor=JSON.parse(parent.actor) as Actor;
    need(r.tool==='subagent'&&child.verifiedSource&&child.sourceId===k.source&&identifier(child.sessionId)&&child.parentId===k.parent&&child.ancestry?.[0]===k.parent&&child.directory===actor.directory&&child.projectId===actor.projectId,'binding');r.childSessionId=child.sessionId;
  }
  r.ran.dispatchState=disposition;if(!save(db,r))return;
  if(child)captureIdentity(db,child);
  for(const other of db.prepare('SELECT DISTINCT child FROM runs_rows WHERE source=? AND parent=? AND child IS NOT NULL AND terminal=0 LIMIT 1024').all(k.source,k.parent))correlate(db,k.source,String(other.child));
}
export function observeExecution(db:DatabaseSync,e:ExecutionObservation,epoch=observationEpoch(db)) {
  const control=runControl(db);if(!control.enabled)return;
  need(integer(epoch)&&identifier(e.source)&&identifier(e.child)&&identifier(e.id)&&integer(e.sequence)&&integer(e.at)&&['running','succeeded','failed','interrupted'].includes(e.state),'invalid');
  e={source:e.source,child:e.child,id:e.id,sequence:e.sequence,at:e.at,state:e.state,errorType:e.state==='failed'?safeErrorType(e.errorType):null,interruptionReason:e.state==='interrupted'&&['user','shutdown','superseded','inactivity'].includes(String(e.interruptionReason))?e.interruptionReason:e.state==='interrupted'?'unknown':null};
  if(e.state==='failed'||e.state==='interrupted') {
    for(const pending of db.prepare("SELECT payload FROM runs_rows WHERE source=? AND parent=? AND child IS NULL AND at<=? AND json_extract(payload,'$.ran.dispatchState')='pending' LIMIT 1024").all(e.source,e.child,e.at)) {
      const r=row(pending.payload), i=reservedById(db,e.source,e.child,r.id);
      r.ran.dispatchState='unconfirmed';save(db,r);
      if(i)settleIntent(db,i,undefined,'parent-execution-ended');
    }
  }
  // Root terminal events above still retire their pending dispatch authority,
  // but a verified root cannot itself be adopted as an immediate child.
  if(db.prepare(`SELECT 1 FROM sessions s WHERE s.source=? AND s.id=? AND ${verifiedRootIdentity}`).get(e.source,e.child)){
    db.prepare('DELETE FROM runs_candidates WHERE source=? AND child=?').run(e.source,e.child);return;
  }
  const c=candidate(db,e.source,e.child)??{start:null,end:null};
  let refine:StoredRunRow|undefined;
  let routed=false;
  if(e.state!=='running'){
    const result=routeTerminal(db,e,[epoch]);routed=result.handled;
    if(routed){if(c.end?.sequence===e.sequence)c.end=null;if(result.displaced&&(!c.end||result.displaced.sequence>c.end.sequence)){c.end=result.displaced;c.endEpochs=result.displacedEpochs;c.endEpoch=undefined;}}
  }else{
    const retained=db.prepare(`SELECT payload FROM runs_rows WHERE source=? AND child=? AND message IS NOT NULL AND
      coalesce(json_extract(payload,'$._startEvent[1]'),CASE WHEN json_extract(payload,'$.ran.state')='running' THEN json_extract(payload,'$.ran.sequence') END)=? LIMIT 1`).get(e.source,e.child,e.sequence);
    if(retained){
      const r=row(retained.payload),proof=provenStart(db,r)!;
      if(proof.id!==e.id||proof.at!==e.at){loss(db);return;}
      const known=runEventEpochs(db,r,'start'),merged=mergeEpochs(db,known,[epoch]);
      if(merged.length!==known.length)save(db,r,undefined,undefined,{start:merged});
      correlate(db,e.source,e.child);return;
    }
    // Every new start refines the previous sequence interval, regardless of
    // timestamp ordering or whether that interval has a terminal yet.
    const previous=db.prepare(`SELECT payload,coalesce(json_extract(payload,'$._startEvent[1]'),CASE WHEN json_extract(payload,'$.ran.state')='running' THEN json_extract(payload,'$.ran.sequence') END) AS sequence
      FROM runs_rows WHERE source=? AND child=? AND message IS NOT NULL AND sequence<? ORDER BY sequence DESC LIMIT 2`).all(e.source,e.child,e.sequence);
    if(previous[0]&&previous[1]?.sequence!==previous[0].sequence)refine=row(previous[0].payload);
    else if(previous.length>1)loss(db);
    // Old orphan starts that precede retained proof and every possible call
    // cannot own an interval here, and must not poison a future fresh start.
    if(!refine&&db.prepare(`SELECT 1 FROM runs_rows WHERE source=? AND child=? AND json_extract(payload,'$.ran.startedAt')>?
      AND coalesce(json_extract(payload,'$._startEvent[1]'),CASE WHEN json_extract(payload,'$.ran.state')='running' THEN json_extract(payload,'$.ran.sequence') END)>? LIMIT 1`).get(e.source,e.child,e.at,e.sequence)
      &&!db.prepare(`SELECT 1 FROM runs_rows WHERE source=? AND terminal=0 AND at<=? AND json_extract(payload,'$.ran.startedAt') IS NULL
        AND (child=? OR (child IS NULL AND json_extract(payload,'$.tool')='subagent')) LIMIT 1`).get(e.source,e.at,e.child)){correlate(db,e.source,e.child);return;}
  }
  if(!routed){
    const archived=e.state==='running'&&c.startEvidence&&Object.hasOwn(c.startEvidence,e.id)?c.startEvidence[e.id]:undefined;
    const duplicate=e.state==='running'?c.start?.id===e.id||!!archived:c.end?.id===e.id;
    if(duplicate){
      const stored=e.state==='running'?archived?.event??c.start!:c.end!;
      if(stored.sequence!==e.sequence||stored.at!==e.at||stored.state!==e.state){loss(db);return;}
      if(archived)archived.epochs=mergeEpochs(db,archived.epochs,[epoch]);
      else if(e.state==='running')c.startEpochs=mergeEpochs(db,eventEpochs(c,'start'),[epoch]);
      else c.endEpochs=mergeEpochs(db,eventEpochs(c,'end'),[epoch]);
    }else{
    const latest=Math.max(c.start?.sequence??-1,c.end?.sequence??-1);
    if(e.state!=='running'&&e.sequence<=latest)return;
    if(e.state==='running'){
      if(c.start&&e.sequence<c.start.sequence){
        c.startEvidence??=Object.create(null) as Record<string,StartEvidence>;
        c.startEvidence[e.id]={event:e,epochs:[epoch]};
      }else{
      if(c.start){
        c.startEvidence??=Object.create(null) as Record<string,StartEvidence>;
        c.startEvidence[c.start.id]={event:c.start,epochs:eventEpochs(c,'start'),ambiguous:c.ambiguous};
      }
      if(c.start&&!eventEpochs(c,'start').includes(epoch)){c.start=e;c.end=c.end&&c.end.sequence>e.sequence?c.end:null;c.ambiguous=false;loss(db);}
      else if(c.start&&c.end){if(e.sequence>c.end.sequence)c.end=null;c.start=e;c.ambiguous=false;}
      else if(!c.start)c.start=e;
      else {c.ambiguous=true;if(c.startEvidence)for(const s of Object.values(c.startEvidence))s.ambiguous=true;c.start=e;c.end=null;}
      c.startEpoch=epoch;
      c.startEpochs=[epoch];
      }
    }else {c.end=e;c.endEpoch=epoch;c.endEpochs=[epoch];}
    }
  }
  if(!candidateStarts(c).length&&!c.end){db.prepare('DELETE FROM runs_candidates WHERE source=? AND child=?').run(e.source,e.child);return;}
  if(!candidate(db,e.source,e.child)&&Number(db.prepare('SELECT count(*) AS n FROM runs_candidates').get()!.n)>=RUN_LIMITS.candidates){
    // Root candidates and expired completed staging are silent victims.
    // Compare same-source host event times, not receipt/wall-clock age; never
    // silently expire a start-only interval or an unresolved verified dispatch.
    const victim=db.prepare(`SELECT c.source,c.child,coalesce((${verifiedRootIdentity}),0) AS root,
      coalesce((c.source=? AND json_extract(c.payload,'$.end.state') IN ('succeeded','failed','interrupted')
        AND json_type(c.payload,'$.end.at')='integer' AND json_extract(c.payload,'$.end.at')<?),0) AS stale
      FROM runs_candidates c LEFT JOIN sessions s ON s.source=c.source AND s.id=c.child WHERE NOT EXISTS
      (SELECT 1 FROM runs_rows r WHERE r.source=c.source AND r.child=c.child AND r.message IS NOT NULL AND r.terminal=0)
      ORDER BY root DESC,stale DESC,c.rowid LIMIT 1`).get(e.source,e.at-RUN_LIMITS.candidateAdoptionMs);
    if(!victim){runCaptureUnavailable(db);return observationEpoch(db);}
    if(!victim.root&&!victim.stale){
      runCaptureUnavailable(db);epoch=observationEpoch(db);
      if(e.state==='running'){c.startEpoch=epoch;c.startEpochs=[epoch];}else {c.endEpoch=epoch;c.endEpochs=[epoch];}
    }
    db.prepare('DELETE FROM runs_candidates WHERE source=? AND child=?').run(victim.source!,victim.child!);
  }
  // Re-project even typed callers: never serialize a host event or error object.
  const project=(v:ExecutionObservation|null)=>v?{source:e.source,child:e.child,id:v.id,sequence:v.sequence,at:v.at,state:v.state,errorType:v.state==='failed'?safeErrorType(v.errorType):null,interruptionReason:v.state==='interrupted'&&['user','shutdown','superseded','inactivity'].includes(String(v.interruptionReason))?v.interruptionReason:v.state==='interrupted'?'unknown':null}:null;
  const safe={start:project(c.start),end:project(c.end),startEpochs:c.start?eventEpochs(c,'start'):undefined,endEpochs:c.end?eventEpochs(c,'end'):undefined,startEvidence:c.startEvidence?Object.fromEntries(Object.entries(c.startEvidence).map(([id,s])=>[id,{event:project(s.event),epochs:epochList(s.epochs),ambiguous:s.ambiguous??false}])):undefined,ambiguous:c.ambiguous??false} as Candidate;
  if(!saveCandidate(db,e.source,e.child,safe,control.generation))return observationEpoch(db);
  if(refine){
    const start=provenStart(db,refine)!;
    const endEpochs=runEventEpochs(db,refine,'end');
    const refined=recomputeInterval(db,refine,start,provenEnd(refine));
    if(!refined.saved){db.prepare('DELETE FROM runs_candidates WHERE source=? AND child=?').run(e.source,e.child);return observationEpoch(db);}
    const displaced=refined.displaced;
    if(displaced){
      const held=candidate(db,e.source,e.child)!;
      if(!held.end||displaced.sequence>held.end.sequence){held.end=displaced;held.endEpochs=endEpochs;held.endEpoch=undefined;}
      else if(displaced.sequence!==held.end.sequence)loss(db);
      if(!saveCandidate(db,e.source,e.child,held))return observationEpoch(db);
    }
  }
  correlate(db,e.source,e.child);
  return epoch;
}
