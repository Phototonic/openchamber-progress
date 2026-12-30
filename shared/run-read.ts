/** Bounded read projection of one root session, and the loss notice it carries. */
import type { DatabaseSync } from 'node:sqlite';
import { cleanupInstalled, cleanupState } from './cleanup.ts';
import { identifier, requireProgress as need } from './progress.ts';
import { integer, obj, RUN_LIMITS, type DismissLossReply, type DismissLossRequest, type ReconcileRequest, type RecoveryState, type RunBinding, type RunRead, type RunRequest, type RunRow } from './run-contract.ts';
import { hash, row } from './run-rows.ts';
import { runFormat, runsInstalled } from './run-schema.ts';
import type { TimelineRuns } from './plan-timeline.ts';

export function identity(db:DatabaseSync,binding:RunBinding,r:RunRequest|ReconcileRequest) {
  need(identifier(r.storeId)&&identifier(r.source)&&identifier(r.root));
  need(obj(r.binding)&&Object.keys(r.binding).length===2&&r.binding.sourceId===binding.sourceId&&r.binding.verified===binding.verified&&binding.sourceId===r.source&&binding.verified,'conflict');
  const m=db.prepare('SELECT store_id,enabled FROM meta WHERE singleton=1').get()!;need(m.store_id===r.storeId,'conflict');
  need(db.prepare('SELECT verified FROM sources WHERE id=?').get(r.source)?.verified===1,'binding');
  // Only roots already verified by the native companion/task reporting are admitted.
  need(db.prepare('SELECT 1 FROM sessions WHERE source=? AND id=?').get(r.source,r.root),'not-found');
  return m;
}
function scopedParents(db:DatabaseSync,source:string,root:string) {
  const ids=new Set([root]);let frontier=[root],complete=true;
  for(let depth=0;frontier.length&&depth<RUN_LIMITS.depth;depth++){
    const next:string[]=[];
    for(const parent of frontier){
      const children=db.prepare('SELECT DISTINCT child FROM runs_rows WHERE source=? AND parent=? AND child IS NOT NULL LIMIT ?').all(source,parent,RUN_LIMITS.traversal+1);
      for(const r of children){const id=String(r.child);if(ids.has(id))continue;if(ids.size>=RUN_LIMITS.traversal){complete=false;break;}ids.add(id);next.push(id);}
    }
    frontier=next;if(depth===RUN_LIMITS.depth-1&&next.length)complete=false;
  }
  return {ids:[...ids],complete};
}
/** Budget the complete public projection, not only accepted task entries. */
function budgetReadRow(run:RunRow) {
  const fits=()=>Buffer.byteLength(JSON.stringify(run))<=RUN_LIMITS.dtoBytes;
  if(!fits()){run.agent=null;run.description=null;}
  while(run.accepted?.items.length&&!fits()){run.accepted.items.pop();run.accepted.omittedItems++;}
  if(!fits())run.accepted=null;
  const {latestForChild,superseded,...stored}=run;
  row(JSON.stringify(stored));need(typeof latestForChild==='boolean'&&typeof superseded==='boolean'&&fits(),'corrupt');
}
const STATE="json_extract(payload,'$.ran.state')";
/**
 * True for a running dispatch `r` that later evidence for the same child session replaces. A session runs one
 * execution at a time in a process, but another process on the same database can repeat it, so a later start alone
 * counts only when it is a recorded run of its own, which then stands for the child. Otherwise the session itself must
 * have ended after `r` started, with no start seen since. Idle, silence, a restart or an elapsed time prove nothing.
 */
const SUPERSEDED=`(r.message IS NOT NULL AND json_extract(r.payload,'$.ran.state')='running' AND (
  EXISTS(SELECT 1 FROM runs_rows d WHERE d.source=r.source AND d.child=r.child AND d.message IS NOT NULL AND d.id!=r.id
    AND coalesce(json_extract(d.payload,'$._startEvent[1]'),CASE WHEN json_extract(d.payload,'$.ran.state')='running' THEN json_extract(d.payload,'$.ran.sequence') END)
      >coalesce(json_extract(r.payload,'$._startEvent[1]'),json_extract(r.payload,'$.ran.sequence')))
  OR EXISTS(SELECT 1 FROM runs_rows h WHERE h.source=r.source AND h.child=r.child AND h.message IS NULL AND h.terminal=1
    AND json_extract(h.payload,'$.ran.endedAt')>json_extract(r.payload,'$.ran.startedAt')
    AND NOT EXISTS(SELECT 1 FROM runs_candidates c WHERE c.source=h.source AND c.child=h.child
      AND json_extract(c.payload,'$.start.at')>json_extract(h.payload,'$.ran.endedAt')
      AND coalesce(json_extract(c.payload,'$.end.sequence'),-1)<json_extract(c.payload,'$.start.sequence')))))`;
function captureState(enabled:boolean,f:Record<string,unknown>|undefined,now:number):RunRead['capture'] {
  const capture:RunRead['capture']={enabled,state:f?'last-known':'unavailable',loss:f?.loss===1};
  if(f?.version===2){
    const sequence=Number(f.loss_sequence),lastLossAt=f.last_loss_at as number|null,dismissedThrough=Number(f.dismissed_loss_sequence);
    capture.lossNotice={sequence,lastLossAt,dismissedThrough,attention:capture.loss&&lastLossAt!==null&&Math.max(0,now-lastLossAt)<86_400_000&&sequence>dismissedThrough};
  }
  return capture;
}
export function readRuns(db:DatabaseSync,binding:RunBinding,r:RunRequest,now=Date.now()):RunRead {
  const m=identity(db,binding,r);need(r.view===undefined||r.view==='useful'||r.view==='history');
  need((r.plan===undefined)===(r.cleanupRev===undefined));
  if(r.plan!==undefined){
    need(identifier(r.plan)&&integer(r.cleanupRev));
    const plan=db.prepare(`SELECT json_extract(snapshot,'$.sessionId') AS owner,
      EXISTS(SELECT 1 FROM json_each(snapshot,'$.links') l WHERE json_extract(l.value,'$.sessionId')=?) AS linked FROM plans WHERE source=? AND id=?`).get(r.root,r.source,r.plan);
    need(plan,'not-found');const incoming=runsInstalled(db)&&db.prepare("SELECT 1 FROM runs_rows WHERE source=? AND child=? AND json_extract(payload,'$.planContext.plan')=? LIMIT 1").get(r.source,r.root,r.plan);
    const contributed=db.prepare("SELECT 1 FROM contributions WHERE source=? AND plan=? AND json_extract(payload,'$.attributedSessionId')=? LIMIT 1").get(r.source,r.plan,r.root);
    need(plan.owner===r.root||plan.linked===1||incoming||contributed,'not-found');
    const state=cleanupInstalled(db)?cleanupState(db,r.source,r.plan):undefined;need((state?.generation??0)===r.cleanupRev&&state?.state!=='deleted','conflict');
  }
  const format=runFormat(db),installed=format!==null,f=installed?db.prepare('SELECT * FROM runs_format').get():undefined;
  const job=installed?db.prepare('SELECT state,CASE WHEN length(CAST(token AS BLOB))<=80 THEN token END AS token,CASE WHEN length(CAST(reason AS BLOB))<=80 THEN reason END AS reason,length(CAST(token AS BLOB)) AS token_bytes,length(CAST(reason AS BLOB)) AS reason_bytes FROM runs_jobs WHERE source=? AND root=?').get(r.source,r.root):undefined;
  if(job)need(['pending','running','complete','partial','failed'].includes(String(job.state))&&(job.token_bytes===null||Number(job.token_bytes)<=80)&&(job.reason_bytes===null||Number(job.reason_bytes)<=80)&&[null,'budget','capture-disabled','capture-unavailable'].includes(job.reason as any)&&(job.token===null||identifier(job.token)),'corrupt');
  const out:RunRead={protocolVersion:2,schemaVersion:2,storeId:r.storeId,sourceBinding:{...binding},source:r.source,root:r.root,plan:r.plan??null,cleanupRev:r.cleanupRev??null,view:r.view??'useful',subagentRuns:installed?1:null,runFormat:format,availability:installed?'ready':'unavailable',readAt:now,revision:Number(f?.revision??0),capture:captureState(m.enabled===1,f,now),recovery:{state:job?.state as RecoveryState??(installed?'not-requested':'unavailable'),reason:job?.reason as RunRead['recovery']['reason']??null,token:job?.token as string??null},counts:{children:0,runs:0,historicalSessions:0,running:0,succeeded:0,failed:0,interrupted:0,unknown:0},coverage:{scope:'retained',complete:false,reasons:installed?[]:['legacy-unavailable']},data:[],nextCursor:null};
  if(!installed)return out;
  if(!job||job.state!=='complete')out.coverage.reasons.push(job&&['partial','failed'].includes(String(job.state))?'partial-history':'history-not-reconciled');
  if(f?.loss===1)out.coverage.reasons.push('capture-loss');
  const scope=scopedParents(db,r.source,r.root);if(!scope.complete)out.coverage.reasons.push('traversal-limit');
  const placeholders=scope.ids.map(()=>'?').join(',');
  const where=`source=? AND parent IN (${placeholders})`;
  const args=[r.source,...scope.ids];
  const scoped=`scoped AS (SELECT r.*,${SUPERSEDED} AS superseded FROM runs_rows r WHERE ${where})`;
  const counts=db.prepare(`WITH ${scoped} SELECT count(DISTINCT child) AS children,sum(message IS NOT NULL) AS runs,sum(message IS NULL) AS history,
    sum(${STATE}='running' AND NOT superseded) AS running,sum(json_extract(payload,'$.ran.state')='succeeded') AS succeeded,
    sum(json_extract(payload,'$.ran.state')='failed') AS failed,sum(json_extract(payload,'$.ran.state')='interrupted') AS interrupted,sum(json_extract(payload,'$.ran.state')='unknown') AS unknown FROM scoped`).get(...args)!;
  for(const key of ['children','runs','running','succeeded','failed','interrupted','unknown'] as const)out.counts[key]=Number(counts[key]??0);out.counts.historicalSessions=Number(counts.history??0);
  const live=`(${STATE}='running' AND NOT superseded)`;
  const useful=`coalesce((${live} OR (? IS NOT NULL AND (json_extract(payload,'$.planContext.plan')=? OR json_extract(payload,'$.accepted.plan')=? OR EXISTS(SELECT 1 FROM plans p,json_each(p.snapshot,'$.links') l WHERE p.source=runs_rows.source AND p.id=? AND json_extract(l.value,'$.sessionId')=runs_rows.child)))),0)`;
  const selection=`${out.view==='history'?'NOT ':''}${useful}`;
  const identityKey=hash([r.storeId,binding,r.source,r.root,r.plan??null,r.cleanupRev??null,out.view]);
  let offset=0;
  if(r.cursor){need(Buffer.byteLength(r.cursor)<=RUN_LIMITS.cursorBytes&&/^[A-Za-z0-9_-]+$/.test(r.cursor));let c;try{c=JSON.parse(Buffer.from(r.cursor,'base64url').toString('utf8'));}catch{need(false);}need(obj(c)&&Object.keys(c).length===3&&c.key===identityKey&&c.revision===out.revision&&integer(c.offset)&&c.offset<=RUN_LIMITS.total,'conflict');offset=c.offset;}
  // Rank all retained rows in the root scope before useful/history or page
  // filtering. Session summary update times never outrank dispatch evidence. Only when
  // the winning dispatch is superseded is the session summary the child's latest record.
  const rows=db.prepare(`WITH ${scoped},ranked AS (SELECT *,row_number() OVER child_evidence AS child_rank,first_value(superseded) OVER child_evidence AS replaced FROM scoped
    WINDOW child_evidence AS (PARTITION BY child ORDER BY
      (message IS NOT NULL) DESC,
      CASE WHEN message IS NOT NULL THEN coalesce(json_extract(payload,'$.ran.startedAt'),at) ELSE coalesce(json_extract(payload,'$.ran.endedAt'),json_extract(payload,'$.ran.updatedAt')) END DESC,
      CASE WHEN message IS NOT NULL THEN at ELSE 0 END DESC,
      CASE WHEN message IS NOT NULL THEN coalesce(json_extract(payload,'$.ran.sequence'),-1) ELSE -1 END DESC,
      (json_extract(payload,'$.ran.state')='running') DESC,at DESC,id))
    SELECT CASE WHEN length(CAST(payload AS BLOB))<=4096 THEN payload END AS payload,superseded,
      child IS NOT NULL AND CASE WHEN replaced THEN message IS NULL ELSE child_rank=1 END AS latest
    FROM ranked AS runs_rows WHERE ${selection} ORDER BY ${live} DESC,at DESC,id LIMIT ? OFFSET ?`).all(...args,r.plan??null,r.plan??null,r.plan??null,r.plan??null,RUN_LIMITS.page+1,offset);
  out.data=rows.slice(0,RUN_LIMITS.page).map(v=>({...row(v.payload),latestForChild:v.latest===1,superseded:v.superseded===1}));
  if(r.plan){
    // Request/response byte limits are not stored-snapshot invariants: blocker
    // details can accumulate across valid bounded writes. Project only facts
    // needed for accepted tasks, retaining the supported structural bounds.
    const snapshot=db.prepare(`SELECT CASE WHEN json_type(snapshot,'$.items')='array' AND json_array_length(snapshot,'$.items')<=1000
      AND json_type(snapshot,'$.links')='array' AND json_array_length(snapshot,'$.links')<=64 THEN
      json_object('revision',json_extract(snapshot,'$.revision'),'links',json_extract(snapshot,'$.links'),
        'items',json((SELECT json_group_array(json_object('id',json_extract(i.value,'$.id'),'kind',json_extract(i.value,'$.kind'),
          'status',json_extract(i.value,'$.status'),'assigneeSessionId',json_extract(i.value,'$.assigneeSessionId')))
          FROM json_each(snapshot,'$.items') i))) END AS snapshot FROM plans WHERE source=? AND id=?`).get(r.source,r.plan);
    need(typeof snapshot?.snapshot==='string','corrupt');const p=JSON.parse(snapshot.snapshot);
    need(Array.isArray(p.items)&&p.items.length<=1000&&Array.isArray(p.links)&&p.links.length<=64,'corrupt');
    for(const run of out.data){
      const linked=p.links.find((l:any)=>l.sessionId===run.childSessionId);if(!linked)continue;
      need(Array.isArray(linked.itemIds)&&linked.itemIds.length<=1000,'corrupt');
      const facts=p.items.filter((i:any)=>i.kind==='task'&&i.assigneeSessionId===run.childSessionId&&linked.itemIds.includes(i.id)).map((i:any)=>({id:i.id,status:i.status}));
      run.accepted={plan:r.plan,revision:p.revision,items:facts.slice(0,50),omittedItems:Math.max(0,facts.length-50)};
    }
  }
  for(const run of out.data)budgetReadRow(run);
  if(rows.length>RUN_LIMITS.page)out.nextCursor=Buffer.from(JSON.stringify({key:identityKey,revision:out.revision,offset:offset+RUN_LIMITS.page})).toString('base64url');
  out.coverage.complete=out.coverage.reasons.length===0;
  need(Buffer.byteLength(JSON.stringify(out))<=RUN_LIMITS.responseBytes,'corrupt');return out;
}
/**
 * The recorded runs beside one plan's timeline, newest first: of the sessions the plan links, and those its main session
 * started while this was its only open plan. Session summaries are not runs. The caller verified the binding and the plan.
 */
export function timelineRuns(db:DatabaseSync,r:{source:string;plan:string;owner:string|null;children:readonly string[]},limit:number):TimelineRuns|null {
  if(!runsInstalled(db))return null;
  const children=[...new Set(r.children)].slice(0,64),f=db.prepare('SELECT revision,loss FROM runs_format').get()!;
  const rows=db.prepare(`SELECT CASE WHEN length(CAST(payload AS BLOB))<=4096 THEN payload END AS payload,${SUPERSEDED} AS superseded FROM runs_rows r
    WHERE source=? AND message IS NOT NULL AND (child IN (${children.map(()=>'?').join(',')}) OR parent=? AND json_extract(payload,'$.planContext.plan')=?)
    ORDER BY at DESC,id LIMIT ?`).all(r.source,...children,r.owner,r.plan,limit+1);
  return {revision:Number(f.revision),partial:f.loss===1||rows.length>limit||new Set(r.children).size>children.length,rows:rows.slice(0,limit).map(v=>{
    const {id,childSessionId,agent,description,dispatch,ran}=row(v.payload);
    return {id,child:childSessionId,agent,description,state:ran.state,replaced:v.superseded===1,requestedAt:dispatch?.at??null,startedAt:ran.startedAt,endedAt:ran.endedAt,updatedAt:ran.updatedAt};
  })};
}
/** Caller owns BEGIN IMMEDIATE, shared with all loss detections. */
export function dismissLoss(db:DatabaseSync,binding:RunBinding,r:DismissLossRequest,now=Date.now()):DismissLossReply {
  need(obj(r)&&Object.keys(r).length===5&&Object.keys(r).every(k=>['storeId','binding','source','root','observedLossSequence'].includes(k))&&integer(r.observedLossSequence)&&r.observedLossSequence>0);
  const m=identity(db,binding,r);need(runFormat(db)===2,'schema');
  const f=db.prepare('SELECT * FROM runs_format WHERE singleton=1').get()!;
  const coalesced=r.observedLossSequence<=Number(f.dismissed_loss_sequence);
  if(!coalesced){
    need(r.observedLossSequence===f.loss_sequence,'conflict');need(integer(f.revision)&&f.revision<Number.MAX_SAFE_INTEGER,'schema');
    db.prepare('UPDATE runs_format SET dismissed_loss_sequence=?,revision=revision+1 WHERE singleton=1').run(r.observedLossSequence);
    f.dismissed_loss_sequence=r.observedLossSequence;f.revision++;
  }
  const reply:DismissLossReply={protocolVersion:2,schemaVersion:2,runFormat:2,storeId:r.storeId,sourceBinding:{...binding},source:r.source,root:r.root,revision:Number(f.revision),readAt:now,capture:captureState(m.enabled===1,f,now),acknowledgedLossSequence:r.observedLossSequence,coalesced};
  need(Buffer.byteLength(JSON.stringify(reply))<=RUN_LIMITS.responseBytes,'corrupt');return reply;
}
