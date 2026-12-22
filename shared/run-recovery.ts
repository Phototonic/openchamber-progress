/** History recovery jobs, their lease and the metadata they publish. */
import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { identifier, requireProgress as need } from './progress.ts';
import { integer, obj, RUN_LIMITS, type ExecutionObservation, type ReconcileRequest, type RecoveryJob, type RunBinding, type StoredRunRow } from './run-contract.ts';
import { identity } from './run-read.ts';
import { capacity, hash, metadataString, row, save } from './run-rows.ts';
import { bump, loss, runControl } from './run-schema.ts';

export function requestReconciliation(db:DatabaseSync,binding:RunBinding,r:ReconcileRequest) {
  need(obj(r)&&Object.keys(r).every(k=>['storeId','binding','source','root','token'].includes(k)));identity(db,binding,r);const c=runControl(db);need(c.enabled,'disabled');
  const old=db.prepare('SELECT state,token FROM runs_jobs WHERE source=? AND root=?').get(r.source,r.root);
  if(old&&!r.token)return {state:String(old.state),coalesced:true};
  if(r.token){need(identifier(r.token)&&old?.token===r.token&&['partial','failed'].includes(String(old?.state)),'conflict');}
  need(Number(db.prepare("SELECT count(*) AS n FROM runs_jobs WHERE state IN('pending','running')").get()!.n)<RUN_LIMITS.jobs,'busy');
  if(!old)need(capacity(db),'busy');
  db.prepare("INSERT INTO runs_jobs VALUES(?,?,?,?,'pending',NULL,NULL,NULL) ON CONFLICT(source,root) DO UPDATE SET request_id=excluded.request_id,generation=excluded.generation,state='pending',claim=NULL,token=NULL,reason=NULL").run(r.source,r.root,randomUUID(),c.generation);bump(db);
  return {state:'pending',coalesced:false};
}
export function pendingRecovery(db:DatabaseSync,source:string):string|null {
  if(!runControl(db).enabled)return null;return db.prepare("SELECT root FROM runs_jobs WHERE source=? AND state='pending' ORDER BY rowid LIMIT 1").get(source)?.root as string??null;
}
export interface RecoveryWork { queue:Array<{id:string;depth:number;cursor?:string}>; seen:string[]; incomplete?:boolean }
export function recoveryWork(db:DatabaseSync,j:RecoveryJob):RecoveryWork {
  const r=db.prepare('SELECT CASE WHEN length(CAST(payload AS BLOB))<=4194304 THEN payload END AS payload FROM runs_recovery_work WHERE source=? AND root=?').get(j.source,j.root);
  if(!r)return {queue:[{id:j.root,depth:0}],seen:[j.root]};need(typeof r.payload==='string','corrupt');const w=JSON.parse(r.payload) as RecoveryWork;
  need((w.incomplete===undefined||typeof w.incomplete==='boolean')&&Array.isArray(w.queue)&&w.queue.length<=RUN_LIMITS.total&&Array.isArray(w.seen)&&w.seen.length<=RUN_LIMITS.total&&w.seen.every(identifier)&&w.queue.every(n=>identifier(n.id)&&integer(n.depth)&&n.depth<=32&&(n.cursor===undefined||typeof n.cursor==='string'&&Buffer.byteLength(n.cursor)<=4096)),'corrupt');return w;
}
export function saveRecoveryWork(db:DatabaseSync,j:RecoveryJob,w:RecoveryWork) {
  if(!recoveryAlive(db,j))return;const payload=JSON.stringify(w);need(Buffer.byteLength(payload)<=4194304&&w.seen.length<=RUN_LIMITS.total&&w.queue.length<=RUN_LIMITS.total,'busy');
  if(!db.prepare('SELECT 1 FROM runs_recovery_work WHERE source=? AND root=?').get(j.source,j.root))need(capacity(db),'busy');
  db.prepare('INSERT INTO runs_recovery_work VALUES(?,?,?) ON CONFLICT(source,root) DO UPDATE SET payload=excluded.payload').run(j.source,j.root,payload);
}
/** One demand per new rejected terminal; reuse the bounded parent recovery job. */
export function refreshGapOutcome(db:DatabaseSync,r:StoredRunRow,e:ExecutionObservation) {
  const previous=db.prepare("SELECT json_extract(payload,'$._refresh[0]') AS sequence FROM runs_rows WHERE id=?").get(r.id);
  if(integer(previous?.sequence)&&previous.sequence>=e.sequence)return;
  const marker=JSON.stringify([e.sequence,1]);
  if(Number(db.prepare("SELECT length(CAST(json_set(payload,'$._refresh',json(?)) AS BLOB)) AS bytes FROM runs_rows WHERE id=?").get(marker,r.id)!.bytes)>RUN_LIMITS.dtoBytes)return;
  const old=db.prepare('SELECT state FROM runs_jobs WHERE source=? AND root=?').get(r.source,r.parentSessionId);
  if(!old||!['pending','running'].includes(String(old.state))){
    if(Number(db.prepare("SELECT count(*) AS n FROM runs_jobs WHERE state IN('pending','running')").get()!.n)>=RUN_LIMITS.jobs)return;
    if(!old&&!capacity(db))return;
    db.prepare("INSERT INTO runs_jobs VALUES(?,?,?,?,'pending',NULL,NULL,NULL) ON CONFLICT(source,root) DO UPDATE SET request_id=excluded.request_id,generation=excluded.generation,state='pending',claim=NULL,token=NULL,reason=NULL").run(r.source,r.parentSessionId,randomUUID(),runControl(db).generation);
  }
  // A pending job has not begun its new metadata scan. A running job might have
  // already visited this child: retain the demand until it finishes, then do one
  // fresh follow-up. The per-run marker survives replay and completed recovery.
  if(old?.state!=='running')db.prepare('DELETE FROM runs_recovery_work WHERE source=? AND root=?').run(r.source,r.parentSessionId);
  db.prepare("UPDATE runs_rows SET payload=json_set(payload,'$._refresh',json(?)) WHERE id=?").run(marker,r.id);bump(db);
}
/** Another producer takes over after 10 s without a renewal. The owner renews from
 * 4 s: with a 3 s tick the lease is still current when one whole tick is missed. */
const LEASE_TAKEOVER_MS=10_000,LEASE_RENEW_MS=4_000;
const recoveryLease=(db:DatabaseSync,source:string,directory:string)=>db.prepare('SELECT producer,at FROM runs_recovery_lease WHERE source=? AND location=?').get(source,hash(directory));
/** Read only: false proves this producer has nothing to write on this tick. */
export function recoveryMaintenanceDue(db:DatabaseSync,source:string,directory:string,producer:string,now:number):boolean {
  if(!runControl(db).enabled)return false;
  const lease=recoveryLease(db,source,directory);if(!lease)return true;
  const age=now-Number(lease.at);
  // A lease stamped ahead of a corrected clock is the owner's to repair.
  return lease.producer===producer?age<0||age>=LEASE_RENEW_MS:age>=LEASE_TAKEOVER_MS;
}
export function recoveryMaintenance(db:DatabaseSync,source:string,directory:string,producer:string,now:number) {
  // Decided again under the write lock: another producer may have moved first.
  if(!recoveryMaintenanceDue(db,source,directory,producer,now))return;
  const location=hash(directory),lease=recoveryLease(db,source,directory);
  if(!lease&&!capacity(db))return;
  if(!lease||lease.producer!==producer) {
    db.prepare("UPDATE runs_jobs SET state='partial',claim=NULL,reason='capture-unavailable',token=? WHERE source=? AND state='running' AND root IN(SELECT id FROM sessions WHERE source=? AND json_extract(actor,'$.directory')=?)").run(randomUUID(),source,source,directory);
    // One recovery attempt for retained unresolved dispatches per producer. This
    // reads metadata only; outcomes remain separate historical-session facts.
    const roots=db.prepare("SELECT DISTINCT parent FROM runs_rows WHERE source=? AND terminal=0 AND child IS NOT NULL AND parent IN(SELECT id FROM sessions WHERE source=? AND json_extract(actor,'$.directory')=?) LIMIT 64").all(source,source,directory);
    for(const r of roots){
      const old=db.prepare('SELECT state FROM runs_jobs WHERE source=? AND root=?').get(source,r.parent!);
      if(old&&['pending','running'].includes(String(old.state)))continue;
      if(Number(db.prepare("SELECT count(*) AS n FROM runs_jobs WHERE state IN('pending','running')").get()!.n)>=RUN_LIMITS.jobs)break;
      if(!old&&!capacity(db))break;
      // A new observation producer needs fresh latest-session metadata, not a
      // settled traversal's seen set. Explicit continuations still retain theirs.
      if(old)db.prepare('DELETE FROM runs_recovery_work WHERE source=? AND root=?').run(source,r.parent!);
      db.prepare("INSERT INTO runs_jobs VALUES(?,?,?,?,'pending',NULL,NULL,NULL) ON CONFLICT(source,root) DO UPDATE SET request_id=excluded.request_id,generation=excluded.generation,state='pending',claim=NULL,token=NULL,reason=NULL").run(source,r.parent!,randomUUID(),runControl(db).generation);
    }
  }
  db.prepare('INSERT INTO runs_recovery_lease VALUES(?,?,?,?) ON CONFLICT(source,location) DO UPDATE SET producer=excluded.producer,at=excluded.at').run(source,location,producer,now);
}
export function pendingRecoveryAt(db:DatabaseSync,source:string,directory:string,after:number,held:string[]) {
  if(!runControl(db).enabled)return null;
  const row=db.prepare(`SELECT root,request_id,rowid FROM runs_jobs WHERE source=? AND state='pending'
    AND root IN(SELECT id FROM sessions WHERE source=? AND json_extract(actor,'$.directory')=?)
    AND root NOT IN(SELECT value FROM json_each(?))
    ORDER BY (rowid<=?),rowid LIMIT 1`).get(source,source,directory,JSON.stringify(held),after);
  return row?{root:String(row.root),requestId:String(row.request_id),position:Number(row.rowid)}:null;
}
export function claimRecovery(db:DatabaseSync,source:string,root:string,requestId?:string):RecoveryJob|null {
  const c=runControl(db);if(!c.enabled)return null;
  const r=db.prepare("SELECT request_id,generation FROM runs_jobs WHERE source=? AND root=? AND state='pending'").get(source,root);
  if(!r||r.generation!==c.generation||(requestId!==undefined&&requestId!==r.request_id))return null;
  const claim=randomUUID();db.prepare("UPDATE runs_jobs SET state='running',claim=? WHERE source=? AND root=?").run(claim,source,root);
  db.prepare("UPDATE runs_rows SET payload=json_set(payload,'$._refresh[1]',0) WHERE source=? AND parent=? AND json_extract(payload,'$._refresh[1]')=1").run(source,root);
  bump(db);return {source,root,generation:c.generation,claim,requestId:String(r.request_id)};
}
export function recoveryAlive(db:DatabaseSync,j:RecoveryJob) {
  const c=runControl(db);return c.enabled&&c.generation===j.generation&&!!db.prepare("SELECT 1 FROM runs_jobs WHERE source=? AND root=? AND request_id=? AND claim=? AND state='running'").get(j.source,j.root,j.requestId,j.claim);
}
export interface HistoricalSession { id:string; parent:string; agent:string|null; title:string|null; createdAt:number; updatedAt:number; idleAt:number|null; outcome:'succeeded'|'failed'|'interrupted'|null }
/** One batch under one write lock. False means the claim or the caller's authority
 * ended before this batch, which then wrote nothing. */
export function publishHistory(db:DatabaseSync,j:RecoveryJob,sessions:HistoricalSession[],authorized:()=>boolean) {
  if(!recoveryAlive(db,j)||!authorized())return false;
  for(const s of sessions)publishSession(db,j,s);
  return true;
}
function publishSession(db:DatabaseSync,j:RecoveryJob,s:HistoricalSession) {
  need(identifier(s.id)&&identifier(s.parent)&&integer(s.createdAt)&&integer(s.updatedAt)&&(s.idleAt===null||integer(s.idleAt)));
  const recorded=db.prepare('SELECT payload FROM runs_rows WHERE source=? AND child=? AND message IS NOT NULL ORDER BY at DESC LIMIT 2').all(j.source,s.id).map(v=>row(v.payload));
  if(recorded.length){
    // Metadata has no execution ID. Even a newer idle could belong to an unseen
    // resumed execution. Never certify a dispatch from that ambiguous observation.
    if(s.idleAt===null||s.outcome===null||recorded.some(r=>r.ran.endedAt===s.idleAt&&r.ran.state===s.outcome))return;
  }
  const id=hash(['history',j.source,s.id]),existing=db.prepare('SELECT at,payload FROM runs_rows WHERE id=?').get(id);
  if(existing){
    const previous=row(existing.payload);
    // A newer reliable session summary can resolve historical uncertainty, not
    // identify which dispatch execution ended. Never regress or re-stamp history.
    if(previous.parentSessionId!==s.parent||existing.at!==s.createdAt||s.updatedAt<=previous.ran.updatedAt||s.idleAt===null||s.idleAt<s.createdAt||s.idleAt>s.updatedAt||s.idleAt<(previous.ran.endedAt??0)||!['succeeded','failed','interrupted'].includes(String(s.outcome)))return;
    previous.ran={...previous.ran,state:s.outcome!,endedAt:s.idleAt,updatedAt:s.updatedAt};save(db,previous);return;
  }
  if(!capacity(db,{source:j.source,parent:s.parent}))return;
  const ended=s.idleAt!==null&&s.idleAt>=s.createdAt?s.idleAt:null;
  const r:StoredRunRow={id,kind:'historical-session',source:j.source,parentSessionId:s.parent,childSessionId:s.id,tool:null,agent:metadataString(s.agent,80),description:metadataString(s.title,200),dispatch:null,planContext:null,ran:{state:ended!==null&&['succeeded','failed','interrupted'].includes(String(s.outcome))?s.outcome!:'unknown',dispatchState:'historical',startedAt:null,endedAt:ended,updatedAt:s.updatedAt,provenance:'native-session',eventId:null,sequence:null,errorType:null,interruptionReason:null},claimed:null,accepted:null};
  const payload=JSON.stringify(r);if(Buffer.byteLength(payload)>RUN_LIMITS.dtoBytes){loss(db);return;}
  db.prepare('INSERT INTO runs_rows VALUES(?,?,?,?,NULL,NULL,?,?,?,?)').run(id,j.source,s.parent,s.id,j.generation,Number(['succeeded','failed','interrupted'].includes(r.ran.state)),s.createdAt,payload);bump(db);
}
export function finishRecovery(db:DatabaseSync,j:RecoveryJob,state:'complete'|'partial'|'failed') {
  if(!recoveryAlive(db,j))return;
  if(db.prepare("SELECT 1 FROM runs_rows WHERE source=? AND parent=? AND json_extract(payload,'$._refresh[1]')=1 LIMIT 1").get(j.source,j.root)){
    db.prepare("UPDATE runs_jobs SET request_id=?,state='pending',claim=NULL,token=NULL,reason=NULL WHERE source=? AND root=?").run(randomUUID(),j.source,j.root);
    db.prepare('DELETE FROM runs_recovery_work WHERE source=? AND root=?').run(j.source,j.root);bump(db);return;
  }
  db.prepare('UPDATE runs_jobs SET state=?,claim=NULL,token=?,reason=? WHERE source=? AND root=?').run(state,state==='complete'?null:randomUUID(),state==='partial'?'budget':state==='failed'?'capture-unavailable':null,j.source,j.root);bump(db);
  if(state==='complete')db.prepare('DELETE FROM runs_recovery_work WHERE source=? AND root=?').run(j.source,j.root);
}
