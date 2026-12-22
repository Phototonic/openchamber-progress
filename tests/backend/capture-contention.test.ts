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
  return {child,async stop(){if(child.connected)child.send('stop');await exited;},
    async maintain(now:number){child.send(now);return (await once(child,'message'))[0];}};
}

test('a recovery tick refused by another process\'s lock is retried, never recorded as a missed event',async t=>{
  await fixture(async f=>{
    await running(f);
    const writer=await worker(f,'hold'),maintain=f.store.maintainRunRecovery;let refusals=0;
    // The other process finishes right after refusing the tick, so whatever the
    // companion writes next about that refusal does reach the Store.
    t.mock.method(f.store,'maintainRunRecovery',(...args:Parameters<typeof maintain>)=>{
      try{return maintain.apply(f.store,args);}catch(error){refusals++;writer.child.send('stop');throw error;}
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
