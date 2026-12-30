import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fixture } from './subagent-test-support.ts';
import { Store } from '../../shared/store.ts';
import { delegationRefusalText } from '../../plugin/activation.ts';
import { DELEGATION_VIEW_LIMITS } from '../../shared/delegation-view.ts';

const key={source:'source-alpha',parent:'A',message:'message-a',call:'call-a'};
for(const fault of ['target','missing-history','unconfirmed','closed','capture'] as const)
test(`refusal receipt is durable, exactly scoped and read-only: ${fault}`,async()=>fixture(async f=>{
  const declaration=f.request();f.declare(declaration);
  f.store.beforeRun(key,f.actor(),'subagent',{},1000);
  if(fault==='target'||fault==='missing-history'){
    f.store.apply({op:'change',plan:'plan-alpha',oid:'touch',rev:1,changes:[{id:fault==='target'?'task-1':'task-2',status:'working'}]},f.actor());
    if(fault==='missing-history')f.store.db.exec('DELETE FROM contributions WHERE revision=2');
  }
  if(fault==='closed')f.store.apply({op:'finish',plan:'plan-alpha',oid:'close',rev:1,outcome:'cancelled'},f.actor());
  if(fault==='capture'){f.store.setEnabled(false);f.store.setEnabled(true);}
  const before=f.plan();
  f.store.afterRun(key,0,fault==='unconfirmed'?undefined:f.actor('C1'),fault==='unconfirmed'?'unconfirmed':'returned');
  const expected=fault==='target'||fault==='missing-history'?'conflict':fault==='closed'?'closed':fault==='capture'?'capture-disabled':'dispatch-unconfirmed';
  const receipt=f.declare(declaration);
  assert.equal(receipt.delegation.state,'retired');assert.equal(receipt.delegation.reason,expected);
  assert.deepEqual(receipt.delegation.declaration,{oid:'declare',coordinatorSessionId:'A',declaredRevision:1,taskIds:['task-1'],dispatch:{tool:'subagent',messageId:'message-a',callId:'call-a'}});
  assert.deepEqual(f.plan(),before);
  const reader=new Store(f.store.file,{readOnly:true});reader.bindReads(f.source.id,true);
  try{
    const changes=reader.db.prepare('SELECT total_changes() AS n').get();
    const read=reader.delegationRefusals(f.source.id,'A');assert.equal(read.complete,true);assert.equal(read.refusals.length,1);assert.equal(read.refusals[0]!.reason,expected);
    assert.match(delegationRefusalText(read),/declaration "declare"/);
    assert.equal(reader.delegationRefusals(f.source.id,'B').refusals.length,0);
    assert.equal(reader.delegationRefusals('foreign-source','A').refusals.length,0);
    assert.deepEqual(reader.db.prepare('SELECT total_changes() AS n').get(),changes);
  }finally{reader.close();}
  await f.reload();assert.equal(f.store.delegationRefusals(f.source.id,'A').refusals.length,1);
}));

test('cancel/redeclare supersedes the old refusal without rearming its replay',async()=>fixture(async f=>{
  const first=f.request();f.declare(first);f.store.beforeRun(key,f.actor(),'subagent',{},1000);f.store.afterRun(key,0,undefined,'unconfirmed');
  const refused=f.declare(first);
  f.declare(f.request({oid:'new'}));assert.deepEqual(f.declare(first),refused);
  assert.equal(f.store.delegationRefusals(f.source.id,'A').refusals.length,0);
  f.declare(f.request({oid:'cancel',assign:[]}));
  assert.equal(f.store.delegationRefusals(f.source.id,'A').refusals.length,0);
}));

for(const mode of ['link','binding'] as const)
test(`current ${mode} recovery suppresses only fully assigned refusals without changing receipts`,async()=>fixture(async f=>{
  const request=f.request({assign:['task-1','task-2']});f.declare(request);
  f.store.beforeRun(key,f.actor(),'subagent',{},1000);f.store.afterRun(key,0,undefined,'unconfirmed');
  const refused=f.declare(request);
  const link=(oid:string,assign:string[])=>f.store.apply({op:'link',plan:'plan-alpha',oid,rev:f.plan().revision,child:'C1',assign},f.actor(),undefined,f.actor('C1'),
    mode==='binding'?{generation:0,messageId:key.message,callId:key.call,observedAt:new Date(1000).toISOString()}:undefined);
  link('partial',['task-1']);
  assert.equal(f.store.delegationRefusals(f.source.id,'A').refusals.length,1);
  link('recovered',['task-1','task-2']);
  const reader=new Store(f.store.file,{readOnly:true});reader.bindReads(f.source.id,true);
  try{
    const changes=reader.db.prepare('SELECT total_changes() AS n').get();
    assert.deepEqual(reader.delegationRefusals(f.source.id,'A'),{sourceId:f.source.id,sessionId:'A',complete:true,refusals:[]});
    assert.deepEqual(reader.db.prepare('SELECT total_changes() AS n').get(),changes);
  }finally{reader.close();}
  assert.deepEqual(f.declare(request),refused,'recovery does not rewrite or rearm the declaration');
  await f.reload();assert.equal(f.store.delegationRefusals(f.source.id,'A').refusals.length,0);
  f.store.apply({op:'link',plan:'plan-alpha',oid:'unlink',rev:f.plan().revision,child:'C1',assign:[]},f.actor(),undefined,f.actor('C1'));
  assert.equal(f.store.delegationRefusals(f.source.id,'A').refusals.length,1,'suppression follows current assignments only');
}));

test('legacy and malformed receipt evidence is incomplete, never fabricates a refusal and is not worth a note',async()=>fixture(async f=>{
  const r=f.request();f.declare(r);f.store.beforeRun(key,f.actor(),'subagent',{},1000);f.store.afterRun(key,0,undefined,'unconfirmed');
  f.store.db.exec("UPDATE receipts SET receipt=json_remove(receipt,'$.delegation.declaration') WHERE oid='declare'");
  assert.deepEqual(f.store.delegationRefusals(f.source.id,'A'),{sourceId:f.source.id,sessionId:'A',complete:false,refusals:[]});
  assert.equal(delegationRefusalText(f.store.delegationRefusals(f.source.id,'A')),'');
  for(let n=0;n<=DELEGATION_VIEW_LIMITS.receipts;n++)f.store.apply({op:'change',plan:'plan-alpha',oid:`noise-${n}`,rev:n+1,changes:[{id:'task-2',status:'working'}]},f.actor());
  const later=f.store.delegationRefusals(f.source.id,'A');assert.equal(later.complete,false,'ordinary reports do not push the unreadable declaration out of view');assert.deepEqual(later.refusals,[]);
  assert.equal(delegationRefusalText(later),'');
}));

/** Many synthetic rows at once. */
function inOne(f:{store:Store},insert:()=>void){f.store.db.exec('BEGIN IMMEDIATE');insert();f.store.db.exec('COMMIT');}
test('receipts of other sessions and ordinary reports neither hide a refusal nor make the evidence incomplete',async()=>fixture(async f=>{
  f.declare();f.store.beforeRun(key,f.actor(),'subagent',{},1000);f.store.afterRun(key,0,undefined,'unconfirmed');
  const noise=(plan:string,sessionId:string,count:number)=>{
    f.store.apply({op:'start',plan,title:'Synthetic',oid:'start',rev:0,items:[{id:'other',title:'Task',kind:'task',status:'pending'}]},f.actor(sessionId));
    const add=f.store.db.prepare('INSERT INTO receipts VALUES(?,?,?,?,?)');
    inOne(f,()=>{for(let n=0;n<count;n++)add.run(f.source.id,plan,`noise-${n}`,'0'.repeat(64),JSON.stringify({plan,rev:1}));});
  };
  noise('plan-other','S',1000);
  // Another session's own refusals, more than the window holds, one of them unreadable.
  const foreign=f.store.db.prepare('INSERT INTO receipts VALUES(?,?,?,?,?)'),declaration=(oid:string)=>({oid,coordinatorSessionId:'S',declaredRevision:1,taskIds:['other'],dispatch:null});
  inOne(f,()=>{for(let n=0;n<=DELEGATION_VIEW_LIMITS.receipts;n++)foreign.run(f.source.id,'plan-other',`refused-${n}`,'0'.repeat(64),JSON.stringify({plan:'plan-other',rev:1,delegation:{state:'retired',reason:'conflict',sourceId:f.source.id,...(n?{declaration:declaration(`refused-${n}`)}:{})}}));});
  // A session that never declared anything, with a plan of its own and without one.
  noise('plan-quiet','Q',DELEGATION_VIEW_LIMITS.receipts+1);
  for(const quiet of ['Q','new-session'])assert.deepEqual(f.store.delegationRefusals(f.source.id,quiet),{sourceId:f.source.id,sessionId:quiet,complete:true,refusals:[]});
  // The refusal that matters is older than all of that, and than the later reports of its own plan.
  const later=f.store.db.prepare('INSERT INTO receipts VALUES(?,?,?,?,?)');
  inOne(f,()=>{for(let n=0;n<=DELEGATION_VIEW_LIMITS.receipts;n++)later.run(f.source.id,'plan-alpha',`later-${n}`,'0'.repeat(64),JSON.stringify({plan:'plan-alpha',rev:1}));});
  const read=f.store.delegationRefusals(f.source.id,'A');
  assert.equal(read.complete,true);assert.deepEqual(read.refusals.map(r=>[r.plan,r.reason]),[['plan-alpha','dispatch-unconfirmed']]);
  assert.doesNotMatch(delegationRefusalText(read),/Additional refusal evidence/);
  const busy=f.store.delegationRefusals(f.source.id,'S');
  assert.equal(busy.complete,false,'more declarations than the window holds');assert.equal(busy.refusals.length,1,'only the latest one counts');
}));

test('a refusal of a plan that has finished is over',async()=>fixture(async f=>{
  f.declare();f.store.beforeRun(key,f.actor(),'subagent',{},1000);f.store.afterRun(key,0,undefined,'unconfirmed');
  const read=()=>f.store.delegationRefusals(f.source.id,'A');
  assert.equal(read().refusals.length,1);
  f.store.apply({op:'finish',plan:'plan-alpha',oid:'finish',rev:1,outcome:'cancelled'},f.actor());
  assert.deepEqual(read(),{sourceId:f.source.id,sessionId:'A',complete:true,refusals:[]});
  // A state that cannot be read does not prove the plan has finished.
  for(const damage of ["json_remove(snapshot,'$.lifecycle')","json_set(snapshot,'$.lifecycle','unknown')"]){
    f.store.db.exec(`UPDATE plans SET snapshot=${damage} WHERE id='plan-alpha'`);
    assert.equal(read().complete,false);assert.equal(read().refusals.length,1);
  }
}));

test('evidence that is out of reach is reported as incomplete',async()=>fixture(async f=>{
  f.declare();f.store.beforeRun(key,f.actor(),'subagent',{},1000);f.store.afterRun(key,0,undefined,'unconfirmed');
  // So many later reports of the plan itself that its declaration is not looked at any more.
  const add=f.store.db.prepare('INSERT INTO receipts VALUES(?,?,?,?,?)');
  inOne(f,()=>{for(let n=0;n<DELEGATION_VIEW_LIMITS.planReceipts;n++)add.run(f.source.id,'plan-alpha',`far-${n}`,'0'.repeat(64),'{}');});
  assert.deepEqual(f.store.delegationRefusals(f.source.id,'A'),{sourceId:f.source.id,sessionId:'A',complete:false,refusals:[]});
  f.store.db.exec("DELETE FROM receipts WHERE oid='far-0'");
  assert.equal(f.store.delegationRefusals(f.source.id,'A').refusals.length,1);
  // Plans past the byte budget are not searched; the newest one always is.
  f.store.apply({op:'start',plan:'plan-large',title:'Synthetic',oid:'start',rev:0,items:[{id:'other',title:'Task',kind:'task',status:'pending'}]},f.actor('S'));
  f.store.db.prepare("UPDATE plans SET snapshot=json_set(snapshot,'$.padding',?) WHERE id='plan-large'").run('x'.repeat(DELEGATION_VIEW_LIMITS.inputBytes));
  assert.deepEqual(f.store.delegationRefusals(f.source.id,'A'),{sourceId:f.source.id,sessionId:'A',complete:false,refusals:[]});
  assert.equal(f.store.delegationRefusals(f.source.id,'S').complete,false);
  // A plan that does not fit is not read, also when it is the only one left to search.
  const {row}=f.store.db.prepare('SELECT rowid AS row FROM plans WHERE id=?').get('plan-alpha')!;
  f.store.db.exec("UPDATE plans SET rowid=1000000 WHERE id='plan-alpha'");
  assert.equal(f.store.delegationRefusals(f.source.id,'S').complete,false,'the last plan is over the budget');
  f.store.db.prepare("UPDATE plans SET rowid=? WHERE id='plan-alpha'").run(row!);
  // An older plan that is still in use is found through its recent declaration.
  f.store.db.exec("DELETE FROM receipts WHERE oid LIKE 'far-%'");
  const found=f.store.delegationRefusals(f.source.id,'A');
  assert.equal(found.complete,false);assert.deepEqual(found.refusals.map(r=>[r.plan,r.reason]),[['plan-alpha','dispatch-unconfirmed']]);
  assert.deepEqual(f.store.delegationRefusals(f.source.id,'S').refusals,[],'never for another session');
  f.store.setEnabled(false);assert.equal(f.store.delegationRefusals(f.source.id,'A').complete,false,'recording is off');
}));

for(const fault of ['mismatched-link','oversized','malformed'] as const)
test(`unverifiable current assignment does not hide a refusal: ${fault}`,async()=>fixture(async f=>{
  f.declare();f.store.beforeRun(key,f.actor(),'subagent',{},1000);f.store.afterRun(key,0,undefined,'unconfirmed');
  f.store.apply({op:'link',plan:'plan-alpha',oid:'recovery',rev:1,child:'C1',assign:['task-1']},f.actor(),undefined,f.actor('C1'));
  // Labelled fault injection: damage read evidence, never an alternate writer.
  if(fault==='mismatched-link')f.store.db.exec("UPDATE plans SET snapshot=json_set(snapshot,'$.links',json('[]'))");
  if(fault==='oversized')f.store.db.prepare("UPDATE plans SET snapshot=json_set(snapshot,'$.padding',?)").run('x'.repeat(DELEGATION_VIEW_LIMITS.inputBytes));
  if(fault==='malformed')f.store.db.exec("UPDATE plans SET snapshot=json_set(snapshot,'$.items',json('null'))");
  const selection=f.store.delegationRefusals(f.source.id,'A');
  assert.equal(selection.refusals.length,1);
  if(fault!=='mismatched-link')assert.equal(selection.complete,false);
}));

test('malformed newer declaration cannot resurrect an older refusal',async()=>fixture(async f=>{
  f.declare();f.store.beforeRun(key,f.actor(),'subagent',{},1000);f.store.afterRun(key,0,undefined,'unconfirmed');
  f.declare(f.request({oid:'new'}));
  f.store.db.exec("UPDATE receipts SET receipt=json_remove(receipt,'$.delegation.declaration') WHERE oid='new'");
  const read=f.store.delegationRefusals(f.source.id,'A');assert.equal(read.complete,false);assert.deepEqual(read.refusals,[]);
}));

test('refusal context is bounded with explicit task and evidence omissions',()=>{
  const selection={sourceId:'source-alpha',sessionId:'A',complete:false,refusals:Array.from({length:4},(_,n)=>({plan:`plan-${n}`,reason:'untrusted prose must not render',recovery:'redeclare-or-link' as const,declaration:{oid:`declaration-${n}`,coordinatorSessionId:'A',declaredRevision:1,taskIds:Array.from({length:50},(_,i)=>`task-${i}-${'x'.repeat(70)}`),dispatch:null}}))};
  const text=delegationRefusalText(selection);assert.ok(Buffer.byteLength(text)<=4096);assert.match(text,/additional task IDs omitted/);assert.match(text,/Additional refusal evidence/);assert.doesNotMatch(text,/untrusted prose/);
});
