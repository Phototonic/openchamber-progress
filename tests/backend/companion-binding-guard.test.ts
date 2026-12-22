import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { setupLegacy } from '../../plugin/index.ts';
import { lifecycle } from '../../setup/lifecycle.ts';
import { Store } from '../../shared/store.ts';
import { isolatedEnvironment } from '../fixtures/managed.ts';
import { Events } from './subagent-test-support.ts';

/** The real companion setup on a synthetic host, with its binding file observed. */
async function companion(t:TestContext) {
  const root=fs.mkdtempSync('/tmp/opencode/agent-progress-binding-guard-');
  for(const dir of ['config/opencode','data/opencode','project'])fs.mkdirSync(`${root}/${dir}`,{recursive:true,mode:0o700});
  lifecycle('install',{configRoot:`${root}/config/opencode`,dataRoot:`${root}/data/opencode`,storeRoot:`${root}/store`,confirmed:true},{plugin:'// fixture',guidance:'fixture',removal:'// fixture',version:'0.2.2'});
  const file=`${root}/config/opencode/plugins/agent-progress/progress-binding.json`;
  const saved=new Map<string,string|undefined>();
  for(const [key,value] of Object.entries({...isolatedEnvironment(root),AGENT_PROGRESS_BINDING:undefined,OPENCODE_DB:undefined,OPENCODE_CONFIG_DIR:undefined})){
    saved.set(key,process.env[key]);if(value===undefined)delete process.env[key];else process.env[key]=value;
  }
  const state={reads:0,fault:undefined as string|undefined},original=fs.readFileSync;
  t.mock.method(fs,'readFileSync',(...args:any[])=>{
    if(args[0]===file){state.reads++;if(state.fault)throw Object.assign(Error(`${state.fault}: synthetic failure`),{code:state.fault});}
    return (original as any)(...args);
  });
  syncBuiltinESMExports();
  const directory=`${root}/project`,streams:Events[]=[],hooks=new Map<string,any[]>();let execute:any,inspect:any;
  const hook=async(name:string,callback:any)=>{hooks.set(name,[...hooks.get(name)??[],callback]);return {dispose:async()=>{hooks.set(name,hooks.get(name)!.filter(h=>h!==callback));}};};
  const ctx:any={location:{directory},
    session:{hook,get:async({sessionID}:any)=>({id:sessionID,agent:'synthetic',projectID:'synthetic',parentID:sessionID==='child'?'parent':null,location:{directory}}),list:async()=>({data:[],cursor:{next:null}})},
    event:{subscribe:({signal}:any)=>{const events=new Events();streams.push(events);signal.addEventListener('abort',()=>events.close(),{once:true});return events;}},
    skill:{transform:async()=>{}},
    tool:{hook,transform:async(callback:any)=>callback({namespace(){},add(value:any){execute=value.execute;}}),list:async()=>[]},
    rpc:{register:async(_contract:any,handlers:any)=>{inspect=handlers.inspect;}}};
  const dispose=await setupLegacy(ctx,file) as ()=>Promise<void>;
  const binding=JSON.parse(original(file,'utf8') as string),store=new Store(binding.database);
  return {file,state,hooks,binding,store,inspect:()=>inspect(),
    count:async(run:()=>unknown)=>{state.reads=0;await run();return state.reads;},
    emit:(event:any)=>Promise.all(streams.map(s=>s.push(event))),
    call:async(name:string,event:any)=>{for(const callback of hooks.get(name)??[])await callback(event);},
    report:async(input:any)=>JSON.parse((await execute(input,{sessionID:'parent',agent:'synthetic'})).content),
    runs:()=>store.db.prepare('SELECT payload FROM runs_rows').all().map(r=>JSON.parse(String(r.payload))),
    loss:()=>Number(store.db.prepare('SELECT loss_sequence FROM runs_format').get()!.loss_sequence),
    async cleanup(){
      state.fault=undefined;await dispose();store.close();t.mock.restoreAll();syncBuiltinESMExports();
      for(const [key,value] of saved){if(value===undefined)delete process.env[key];else process.env[key]=value;}
      fs.rmSync(root,{recursive:true,force:true});
    }};
}
const dispatch={id:'call',messageID:'message',sessionID:'parent',tool:'subagent',input:{}};
const execution=(state:string,sequence:number)=>({type:`session.execution.${state}`,id:`${state}-${sequence}`,created:Date.now()+sequence,durable:{aggregateID:'child',seq:sequence},data:{sessionID:'child'}});

test('only events and calls that would be recorded read the binding, each behind the guard',async t=>{
  const f=await companion(t);
  try{
    const unrelated=['session.text.delta','session.reasoning.delta','session.tool.input.delta','session.tool.called','message.part.updated'];
    assert.equal(await f.count(async()=>{for(let i=0;i<20;i++)for(const type of unrelated)await f.emit({type,id:`event-${i}`,data:{sessionID:'parent'}});}),0);
    assert.equal(await f.count(()=>f.call('execute.before',{...dispatch,tool:'read'})),0);
    assert.equal(await f.count(()=>f.emit({...execution('started',1),durable:undefined})),0,'a malformed event cannot be recorded');
    assert.ok(await f.count(()=>f.call('execute.before',dispatch))>0);
    assert.equal(await f.count(()=>f.emit(execution('started',2))),1);
    assert.equal(await f.count(()=>f.emit({type:'session.compaction.started',id:'compaction',created:Date.now(),location:{directory:'/synthetic/other'},durable:{aggregateID:'parent',seq:3},data:{sessionID:'parent',reason:'auto'}})),1);
    // A relevant event after the binding changed is refused, not recorded.
    const before=f.store.db.prepare('SELECT count(*) AS n FROM runs_candidates').get()!.n;assert.equal(before,1);
    fs.writeFileSync(f.file,JSON.stringify({...f.binding,installId:'another-install'}));
    await f.emit(execution('succeeded',4));
    assert.equal(JSON.parse(String(f.store.db.prepare('SELECT payload FROM runs_candidates').get()!.payload)).end,null);
    assert.equal(f.loss(),0);
  }finally{await f.cleanup();}
});

const start=(plan:string)=>({op:'start',plan,oid:`start-${plan}`,rev:0,title:'Synthetic plan',items:[{id:'task',title:'Synthetic task',kind:'task'}]});

test('a binding read the system refused for now is refused, and a later one works',async t=>{
  for(const fault of ['EMFILE','ENFILE','EIO','EAGAIN','EBUSY'])await t.test(fault,async t=>{
    const f=await companion(t);
    try{
      assert.equal((await f.report(start('first'))).rev,1);
      await f.call('execute.before',dispatch);assert.equal(f.runs().length,1);
      f.state.fault=fault;
      const version=f.store.db.prepare('PRAGMA data_version').get()!.data_version;
      assert.deepEqual(await f.report(start('second')),{error:'busy'});
      await assert.rejects(f.inspect(),{code:'busy'});
      await f.call('execute.before',{...dispatch,id:'unverified-call'});
      await f.emit(execution('started',1));
      assert.equal(f.store.db.prepare('PRAGMA data_version').get()!.data_version,version,'nothing is written on an unverified binding');
      f.state.fault=undefined;
      assert.equal((await f.report(start('second'))).rev,1);
      assert.equal((await f.inspect()).storeId,f.binding.storeId);
      await f.call('execute.before',{...dispatch,id:'later-call'});
      assert.deepEqual(f.runs().map(r=>r.dispatch.callId).sort(),['call','later-call']);
      assert.equal(f.loss(),1,'the refused calls are disclosed as one gap once the binding is verified');
    }finally{await f.cleanup();}
  });
});

test('a binding proved changed, removed or invalid retires the companion for good',async t=>{
  const changes:Record<string,(f:Awaited<ReturnType<typeof companion>>)=>void>={
    changed:f=>fs.writeFileSync(f.file,JSON.stringify({...f.binding,installId:'another-install'})),
    removed:f=>fs.unlinkSync(f.file),
    invalid:f=>fs.writeFileSync(f.file,'{'),
    'removed during the read':f=>{f.state.fault='ENOENT';},
    // Another platform reports a busy file this way; here it is a real denial.
    ...(process.platform==='win32'?{}:{denied:(f:Awaited<ReturnType<typeof companion>>)=>{f.state.fault='EACCES';}}),
  };
  for(const [name,change] of Object.entries(changes))await t.test(name,async t=>{
    const f=await companion(t),original=JSON.stringify(f.binding);
    try{
      assert.equal((await f.report(start('first'))).rev,1);
      change(f);assert.ok((await f.report(start('second'))).error);
      f.state.fault=undefined;fs.writeFileSync(f.file,original,{mode:0o600});fs.chmodSync(f.file,0o600);
      assert.ok((await f.report(start('second'))).error,'the original bytes do not revive it');
      assert.equal(f.store.db.prepare('SELECT count(*) AS n FROM plans').get()!.n,1);
      assert.deepEqual([...f.hooks.values()].flat(),[]);
    }finally{await f.cleanup();}
  });
});
