import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import { Store } from '../../shared/store.ts';
import { holdStoreCommit } from '../fixtures/store-contention.ts';
import { fixture } from './subagent-test-support.ts';

const directory='/synthetic/alpha';
const read=(f:any)=>f.store.subagentRuns({storeId:f.store.list().storeId,binding:{sourceId:f.source.id,verified:true},source:f.source.id,root:'A',plan:'plan-alpha',cleanupRev:0});
const lease=(f:any)=>({...f.store.db.prepare('SELECT producer,at FROM runs_recovery_lease').get()});
const execution=(f:any,state:string,sequence:number)=>f.emit(`execution.${state}`,{sessionID:'C1'},{id:`${state}-${sequence}`,created:sequence*1000,durable:{aggregateID:'C1',seq:sequence}});
const running=async(f:any)=>{await f.before();await f.after('call-1','message-1','C1','running');await f.binding.settled();await execution(f,'started',Date.now());assert.equal(read(f).data[0].ran.state,'running');};
async function worker(f:any,...args:string[]) {
  const child=fork(new URL('../fixtures/capture-contention-worker.ts',import.meta.url),[f.store.file,...args],{stdio:['ignore','ignore','inherit','ipc']});
  const exited=once(child,'exit');await once(child,'message');
  // Told once: a second message would race the exit it caused.
  let told=false;const release=()=>{if(told)return;told=true;child.send('stop');};
  return {release,async stop(){release();await exited;},
    async maintain(now:number){child.send(now);return (await once(child,'message'))[0];}};
}

test('a recovery tick refused by another process\'s lock is retried, never recorded as a missed event',async t=>{
  await fixture(async f=>{
    await running(f);
    const writer=await worker(f,'hold'),maintain=f.store.maintainRunRecovery;let refusals=0;
    // The other process finishes right after refusing the tick, so whatever the
    // companion writes next about that refusal does reach the Store.
    t.mock.method(f.store,'maintainRunRecovery',(...args:Parameters<typeof maintain>)=>{
      try{return maintain.apply(f.store,args);}catch(error){refusals++;writer.release();throw error;}
    });
    try{await f.binding.drainRuns();}finally{await writer.stop();}
    assert.equal(refusals,1);
    assert.equal(read(f).capture.loss,false);
    await execution(f,'succeeded',Date.now()+1);
    assert.equal(read(f).data[0]!.ran.state,'succeeded','the sub-agent finished after an idle tick met a lock');
    await f.binding.drainRuns();
    assert.ok(lease(f).producer,'the refused maintenance ran on a later tick');assert.equal(read(f).capture.loss,false);
  });
});

test('an event the lock did refuse is still recorded as loss once the Store is writable',async()=>{
  await fixture(async f=>{
    await running(f);
    const writer=await worker(f,'hold');
    try{await execution(f,'succeeded',Date.now()+1);}finally{await writer.stop();}
    assert.equal(read(f).capture.loss,false,'the lock also refused the loss record');
    await f.binding.drainRuns();
    const result=read(f);assert.equal(result.capture.loss,true);assert.equal(result.capture.lossNotice!.sequence,1);
    assert.notEqual(result.data[0]!.ran.state,'succeeded');
    await f.binding.drainRuns();assert.equal(read(f).capture.lossNotice!.sequence,1,'one missed event is disclosed once');
  });
});

test('a claimed recovery whose last write met a lock ends on the next tick without loss',async()=>{
  await fixture(async f=>{
    const request={storeId:f.store.list().storeId,binding:{sourceId:f.source.id,verified:true},source:f.source.id,root:'A'};
    f.store.beforeRun({source:f.source.id,parent:'A',message:'message',call:'call'},f.actor(),'subagent',{},1000);
    f.store.requestRunReconciliation(request);
    let release=()=>{};
    f.ctx.session.list=async()=>{release=holdStoreCommit(f.store.file);return {data:[],cursor:{next:null}};};
    try{await f.binding.drainRuns();}finally{release();}
    assert.equal(read(f).recovery.state,'running');
    f.ctx.session.list=async()=>({data:[],cursor:{next:null}});
    await f.binding.drainRuns();
    const result=read(f);assert.equal(result.recovery.state,'failed');assert.ok(result.recovery.token);assert.equal(result.capture.loss,false);
  });
});

test('the recovery lease is written only when renewal is due, and an idle tick needs no write lock',async()=>{
  await fixture(async f=>{
    const observer=new Store(f.store.file,{readOnly:true}),impatient=new Store(f.store.file,{busyMs:0});
    const version=()=>observer.db.prepare('PRAGMA data_version').get()!.data_version;
    const tick=(now:number)=>impatient.maintainRunRecovery(f.source.id,directory,'owner',now);
    try{
      tick(100_000);const acquired=version();
      const writer=await worker(f,'hold-reserved');
      try{tick(103_000);tick(103_999);assert.throws(()=>tick(104_000),{code:'busy'});}finally{await writer.stop();}
      assert.equal(version(),acquired);assert.deepEqual(lease(f),{producer:'owner',at:100_000});
      tick(106_000);assert.notEqual(version(),acquired);assert.deepEqual(lease(f),{producer:'owner',at:106_000});
      tick(50_000);assert.equal(lease(f).at,50_000,'the owner repairs a lease from before a clock correction');
    }finally{observer.close();impatient.close();}
  });
});

test('two processes keep the ten-second takeover, and only one of two contenders wins it',async()=>{
  await fixture(async f=>{
    f.store.beforeRun({source:f.source.id,parent:'A',message:'message',call:'call'},f.actor(),'subagent',{},1000);
    f.store.requestRunReconciliation({storeId:f.store.list().storeId,binding:{sourceId:f.source.id,verified:true},source:f.source.id,root:'A'});
    const one=await worker(f,'producer',f.source.id,directory,'one'),two=await worker(f,'producer',f.source.id,directory,'two');
    try{
      assert.deepEqual(await one.maintain(100_000),{producer:'one',at:100_000});
      const job=f.store.claimRunRecovery(f.source.id,'A')!;
      assert.deepEqual(await one.maintain(106_000),{producer:'one',at:106_000});
      assert.deepEqual(await two.maintain(115_999),{producer:'one',at:106_000});
      assert.equal(f.store.runRecoveryAlive(job),true,'a tick delayed to just under ten seconds keeps its claim');
      assert.deepEqual(await one.maintain(115_999),{producer:'one',at:115_999});
      assert.deepEqual(await two.maintain(125_999),{producer:'two',at:125_999});
      assert.equal(f.store.runRecoveryAlive(job),false,'takeover fences the abandoned claim');
      assert.deepEqual(await one.maintain(130_000),{producer:'two',at:125_999});
      // Both read an expired lease, then wait for the same write lock.
      f.store.maintainRunRecovery(f.source.id,directory,'three',140_000);
      f.store.db.exec('BEGIN IMMEDIATE');
      const replies=[one,two].map(p=>p.maintain(160_000));
      await new Promise(resolve=>setTimeout(resolve,300));f.store.db.exec('ROLLBACK');
      const [first,second]=await Promise.all(replies);
      assert.deepEqual(first,second);assert.equal(first.at,160_000);assert.ok(['one','two'].includes(first.producer));
    }finally{await one.stop();await two.stop();}
  });
});

const request=(f:any,token?:string)=>({storeId:f.store.list().storeId,binding:{sourceId:f.source.id,verified:true},source:f.source.id,root:'A',...(token?{token}:{})});
/** A root whose recovery finds `count` sub-agent sessions, 50 to a page. */
function recoverable(f:any,count:number) {
  f.store.beforeRun({source:f.source.id,parent:'A',message:'message',call:'call'},f.actor(),'subagent',{},1000);
  f.store.requestRunReconciliation(request(f));
  f.ctx.session.list=async({parentID,cursor}:any)=>{
    const from=Number(cursor??0),ids=parentID==='A'?Array.from({length:Math.min(50,count-from)},(_,i)=>`child-${from+i}`):[];
    return {data:ids.map(id=>({id,parentID:'A',agent:'synthetic',title:'Synthetic child',projectID:'alpha',location:{directory},time:{created:1000,updated:2000,idle:2000},outcome:'succeeded'})),cursor:{next:from+ids.length<count&&ids.length?String(from+50):null}};
  };
  const published=()=>Number(f.store.db.prepare("SELECT count(*) AS n FROM runs_rows WHERE message IS NULL").get()!.n);
  return published;
}

test('recovered history is published in bounded transactions with a turn for the host between them',async t=>{
  await fixture(async f=>{
    const published=recoverable(f,120),publish=f.store.publishRunHistory,sizes:number[]=[],turns:number[]=[];let turn=0,stop=false;
    const spin=()=>{turn++;if(!stop)setImmediate(spin);};setImmediate(spin);
    t.mock.method(f.store,'publishRunHistory',(...args:Parameters<typeof publish>)=>{sizes.push(args[1].length);turns.push(turn);return publish.apply(f.store,args);});
    try{await f.binding.drainRuns();}finally{stop=true;}
    assert.deepEqual(sizes,[25,25,25,25,20]);
    assert.ok(turns.every((value,i)=>i===0||value>turns[i-1]!),`the event loop ran between batches: ${turns}`);
    assert.equal(published(),120);
  });
});

test('stopping between batches publishes nothing more and loses nothing',async t=>{
  for(const reason of ['claim','generation','authority','lock'])await t.test(reason,async t=>{
    await fixture(async f=>{
      const published=recoverable(f,120),publish=f.store.publishRunHistory;let batches=0,release=()=>{};
      t.mock.method(f.store,'publishRunHistory',(...args:Parameters<typeof publish>)=>{
        if(++batches===3){
          if(reason==='claim')f.store.db.prepare("UPDATE runs_jobs SET state='partial',claim=NULL,token='taken-over',reason='capture-unavailable'").run();
          else if(reason==='generation'){f.store.setEnabled(false);f.store.setEnabled(true);}
          else if(reason==='authority')return publish.call(f.store,args[0],args[1],()=>false);
          else release=holdStoreCommit(f.store.file);
        }
        return publish.apply(f.store,args);
      });
      try{await f.binding.drainRuns();}finally{release();}
      assert.equal(batches,3);assert.equal(published(),50,'only whole batches committed under the live claim');
      await f.binding.drainRuns();
      const stopped=read(f);
      if(reason!=='generation'){
        assert.notEqual(stopped.recovery.state,'running');assert.ok(stopped.recovery.token);
        // Each attempt has a call budget, so an offered token continues it.
        for(let i=0;i<4&&read(f).recovery.state!=='complete';i++){
          f.store.requestRunReconciliation(request(f,read(f).recovery.token!));await f.binding.drainRuns();
        }
        assert.equal(read(f).recovery.state,'complete');assert.equal(published(),120,'a retry reaches every session exactly once');
      }
      assert.equal(read(f).capture.loss,false);
    });
  });
});
