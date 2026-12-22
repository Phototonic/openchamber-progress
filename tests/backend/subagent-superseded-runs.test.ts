/**
 * A run whose end was never recorded (OpenCode restarted or was killed) and the later record of the same child session.
 * Sequences and gaps are those observed on a real host: the first start is event 2, and after the restart the host
 * continues the same session with start 7 and end 16.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../../shared/store.ts';
import type { ExecutionObservation, RunRead } from '../../shared/subagent-runs.ts';
import { fixture } from './subagent-test-support.ts';

const key={source:'source-alpha',parent:'A',message:'message-1',call:'call-1'};
const began:ExecutionObservation={source:'source-alpha',child:'C1',id:'event-start',sequence:2,at:2000,state:'running',errorType:null,interruptionReason:null};
const again:ExecutionObservation={...began,id:'event-start-again',sequence:7,at:62_000};
const ended:ExecutionObservation={...began,id:'event-end-again',sequence:16,at:65_000,state:'succeeded'};
const session=(idleAt:number|null,outcome:'succeeded'|'failed'|'interrupted'|null='succeeded',id='C1')=>({id,parent:'A',agent:'explorer',title:'Synthetic work',createdAt:1500,updatedAt:(idleAt??2000)+50,idleAt,outcome});

const request=(f:any)=>({storeId:f.store.list().storeId,binding:{sourceId:f.source.id,verified:true},source:f.source.id,root:'A',plan:'plan-alpha',cleanupRev:0});
/** Every retained row with the counts, whichever view holds it. */
const read=(f:any,store:Store=f.store):{counts:RunRead['counts'];useful:RunRead['data'];rows:RunRead['data']}=>{
  const useful=store.subagentRuns(request(f)),history=store.subagentRuns({...request(f),view:'history'});
  assert.deepEqual(useful.counts,history.counts);return {counts:useful.counts,useful:useful.data,rows:[...useful.data,...history.data]};
};
const dispatched=(f:any,k=key,at=1000)=>{f.store.beforeRun(k,f.actor(),'subagent',{agent:'explorer',description:'Synthetic work'},at);f.store.afterRun(k,0,f.actor('C1'),'returned');};
/** What a recovery job publishes, once one is pending for the parent. */
const publish=(f:any,...sessions:ReturnType<typeof session>[])=>{
  const job=f.store.claimRunRecovery(f.source.id,'A');assert.ok(job,'a recovery job is pending');
  assert.equal(f.store.publishRunHistory(job,sessions),true);f.store.finishRunRecovery(job,'complete');
};
const restart=(f:any)=>f.store.beginRunObservation();

test('a run cut off by a restart is superseded once the continued work has ended, and is never rewritten',async()=>fixture(async f=>{
  dispatched(f);f.store.observeExecution(began);restart(f);
  const open=read(f);assert.equal(open.counts.running,1);assert.deepEqual(open.rows.map(r=>r.superseded),[false],'nothing recorded since proves that it is over');

  f.store.observeExecution(again);
  assert.equal(read(f).counts.running,1,'the child is working again: one running child');
  assert.equal(f.store.pendingRunRecovery(f.source.id),null,'a start alone asks for nothing');

  f.store.observeExecution(ended);
  const stored=f.store.db.prepare('SELECT payload FROM runs_rows WHERE call=?').get('call-1')!.payload;
  publish(f,session(65_000));
  const after=read(f),old=after.rows.find(r=>r.dispatch?.callId==='call-1')!,later=after.rows.find(r=>r.kind==='historical-session')!;
  assert.deepEqual(after.counts,{children:1,runs:1,historicalSessions:1,running:0,succeeded:1,failed:0,interrupted:0,unknown:0});
  assert.equal(after.rows.length,2,'history keeps both records');
  assert.deepEqual([old.superseded,old.latestForChild],[true,false]);assert.deepEqual([later.superseded,later.latestForChild],[false,true]);
  assert.equal(old.ran.state,'running');assert.equal(old.ran.endedAt,null,'no end is guessed');
  const kept=JSON.parse(String(f.store.db.prepare('SELECT payload FROM runs_rows WHERE call=?').get('call-1')!.payload)),before=JSON.parse(String(stored));
  delete kept._refresh;delete before._refresh;assert.deepEqual(kept,before,'the stored run is unchanged');
  assert.ok(f.store.db.prepare('SELECT payload FROM runs_rows').all().every(r=>!Object.hasOwn(JSON.parse(String(r.payload)),'superseded')),'never stored');
  const reopened=new Store(f.store.file,{readOnly:true});try{reopened.bindReads(f.source.id,true);assert.deepEqual(read(f,reopened),after);}finally{reopened.close();}
}));

test('the end of continued work asks once for the session result; replaying it asks for nothing',async()=>fixture(async f=>{
  dispatched(f);f.store.observeExecution(began);restart(f);f.store.observeExecution(again);f.store.observeExecution(ended);
  assert.equal(f.store.pendingRunRecovery(f.source.id),'A');
  publish(f,session(65_000));
  f.store.observeExecution(ended);assert.equal(f.store.pendingRunRecovery(f.source.id),null);
}));

test('without a later end the run stays open: no record, an unknown one, or one from before the run',async()=>fixture(async f=>{
  dispatched(f);f.store.observeExecution(began);restart(f);
  const {plan,cleanupRev,...scope}=request(f);
  for(const seen of [session(null,null),session(65_000,null),session(1900),session(2000)]){
    f.store.db.exec("DELETE FROM runs_jobs");f.store.requestRunReconciliation(scope);publish(f,seen);
    const now=read(f);assert.equal(now.counts.running,1);assert.equal(now.rows.find(r=>r.dispatch)!.superseded,false);assert.equal(now.rows.find(r=>r.dispatch)!.latestForChild,true);
  }
}));

test('work seen starting again after the later record counts as running again',async()=>fixture(async f=>{
  dispatched(f);f.store.observeExecution(began);restart(f);f.store.observeExecution(again);f.store.observeExecution(ended);publish(f,session(65_000));
  f.store.observeExecution({...again,id:'event-start-third',sequence:20,at:90_000});
  const now=read(f);assert.equal(now.counts.running,1);assert.equal(now.rows.find(r=>r.dispatch)!.superseded,false);
  f.store.observeExecution({...ended,id:'event-end-third',sequence:25,at:95_000});publish(f,session(95_000));
  assert.equal(read(f).counts.running,0);
}));

test('a resumed call that is seen to start replaces the open run: one running child, then none',async()=>fixture(async f=>{
  dispatched(f);f.store.observeExecution(began);
  const resumed={...key,message:'message-2',call:'call-2'};dispatched(f,resumed,60_000);
  const waiting=read(f);assert.equal(waiting.counts.running,1);assert.ok(waiting.rows.every(r=>!r.superseded),'a call alone is not a start');
  f.store.observeExecution(again);
  const both=read(f);assert.equal(both.counts.running,1);
  assert.deepEqual(both.useful.map(r=>[r.dispatch!.callId,r.superseded,r.latestForChild]),[['call-2',false,true],['call-1',true,false]],'live rows come first');
  f.store.observeExecution(ended);
  const done=read(f);assert.deepEqual([done.counts.running,done.counts.succeeded],[0,1]);assert.equal(done.rows.find(r=>r.dispatch!.callId==='call-1')!.superseded,true);
  assert.equal(done.rows.find(r=>r.dispatch!.callId==='call-2')!.latestForChild,true);
}));

test('an earlier finished call of the same child does not outrank the later record',async()=>fixture(async f=>{
  dispatched(f);f.store.observeExecution(began);f.store.observeExecution({...ended,id:'event-end-first',sequence:5,at:4000});
  const second={...key,message:'message-2',call:'call-2'};dispatched(f,second,60_000);f.store.observeExecution(again);restart(f);
  const {plan,cleanupRev,...scope}=request(f);f.store.requestRunReconciliation(scope);publish(f,session(80_000));
  const now=read(f);assert.deepEqual([now.counts.running,now.counts.succeeded],[0,2]);
  assert.deepEqual(now.rows.filter(r=>r.latestForChild).map(r=>r.kind),['historical-session']);
}));

test('one child being replaced says nothing about another',async()=>fixture(async f=>{
  dispatched(f);f.store.observeExecution(began);
  const other={...key,call:'call-other'};f.store.beforeRun(other,f.actor(),'subagent',{},3000);f.store.afterRun(other,0,f.actor('C2'),'returned');
  f.store.observeExecution({...began,child:'C2',id:'other-start',at:3500});restart(f);
  f.store.observeExecution(again);f.store.observeExecution(ended);publish(f,session(65_000));
  const now=read(f);assert.equal(now.counts.running,1);assert.equal(now.rows.find(r=>r.dispatch?.callId==='call-other')!.superseded,false);
}));
