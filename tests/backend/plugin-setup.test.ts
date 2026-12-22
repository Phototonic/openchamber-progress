import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import companion, { setupLegacy } from '../../plugin/index.ts';
import { lifecycle } from '../../setup/lifecycle.ts';
import { managedBindingFile } from '../../shared/managed-binding.ts';
import { Store } from '../../shared/store.ts';
import { SetupController } from '../../service/setup-controller.ts';
import { hookedHost } from '../fixtures/companion-host.ts';
import { createFixtureBinding, isolatedEnvironment } from '../fixtures/managed.ts';
import { holdStoreCommit, progressRows } from '../fixtures/store-contention.ts';

function fixture(){
  const root=fs.mkdtempSync('/tmp/opencode/agent-progress-plugin-setup-');
  for(const dir of ['config/opencode','data/opencode','project'])fs.mkdirSync(`${root}/${dir}`,{recursive:true,mode:0o700});
  lifecycle('install',{configRoot:`${root}/config/opencode`,dataRoot:`${root}/data/opencode`,storeRoot:`${root}/store`,confirmed:true},{plugin:'// fixture',guidance:'fixture',removal:'// fixture',version:'0.2.2'});
  const binding=`${root}/config/opencode/plugins/agent-progress/progress-binding.json`;
  const saved=new Map<string,string|undefined>();
  for(const [key,value] of Object.entries({...isolatedEnvironment(root),AGENT_PROGRESS_BINDING:undefined,OPENCODE_DB:undefined,OPENCODE_CONFIG_DIR:undefined})){
    saved.set(key,process.env[key]);if(value===undefined)delete process.env[key];else process.env[key]=value;
  }
  const fds=()=>fs.readdirSync('/proc/self/fd').filter(fd=>{try{return fs.readlinkSync(`/proc/self/fd/${fd}`)===`${root}/store/progress.sqlite`;}catch{return false;}}).length;
  return {root,binding,fds,cleanup(){for(const[key,value]of saved){if(value===undefined)delete process.env[key];else process.env[key]=value;}fs.rmSync(root,{recursive:true,force:true});}};
}

test('failed setup closes the opened store at verification and each later boundary',async t=>{
  for(const stage of ['verify','bindReads','skill','tool','tool-hook','context-hook','rpc','activation','hook-dispose-error','close-error'])await t.test(stage,async t=>{
    const f=fixture();const sentinel=new Error('synthetic setup failure');const secondary=new Error('synthetic close failure');
    const opened=new Set<Store>();let closeCalls=0;const reached:string[]=[];
    const originalList=Store.prototype.list;const originalClose=Store.prototype.close;
    t.mock.method(Store.prototype,'list',function(this:Store,...args:Parameters<Store['list']>){opened.add(this);return originalList.apply(this,args);});
    t.mock.method(Store.prototype,'close',function(this:Store){closeCalls++;originalClose.call(this);if(stage==='close-error')throw secondary;});
    if(stage==='verify'){const b=JSON.parse(fs.readFileSync(f.binding,'utf8'));b.storeId='mismatched-fixture-store';fs.writeFileSync(f.binding,JSON.stringify(b));}
    if(stage==='bindReads')t.mock.method(Store.prototype,'bindReads',()=>{throw sentinel;});
    if(stage==='activation')t.mock.method(Store.prototype,'observeLoaded',()=>{throw sentinel;});
    const hook=(name:string)=>async()=>{reached.push(name);if(stage===name)throw sentinel;return{dispose:async()=>{reached.push(`dispose-${name}`);if(stage==='hook-dispose-error')throw secondary;}};};
    const ctx:any={session:{hook:hook('context-hook')},skill:{transform:async()=>{reached.push('skill');if(stage==='skill'||stage==='close-error')throw sentinel;}},tool:{hook:hook('tool-hook'),transform:async()=>{reached.push('tool');if(stage==='tool')throw sentinel;}},rpc:{register:async()=>{reached.push('rpc');if(stage==='rpc'||stage==='hook-dispose-error')throw sentinel;}}};
    try{
      assert.equal(f.fds(),0);
      await assert.rejects(()=>setupLegacy(ctx,f.binding) as Promise<unknown>,e=>stage==='verify'?(e as any).code==='binding':e===sentinel,'original setup exception must be preserved');
      assert.equal(f.fds(),0,'failed setup leaked a real SQLite descriptor');
      assert.ok(closeCalls<=1,'an opened store closes at most once');
      if(stage==='rpc'||stage==='activation'||stage==='hook-dispose-error'){
        assert.equal(reached.filter(x=>x==='dispose-tool-hook').length,reached.filter(x=>x==='tool-hook').length,'every successful hook registration is disposed, including delegation hooks');
        assert.equal(reached.filter(x=>x==='dispose-context-hook').length,reached.filter(x=>x==='context-hook').length);
      }
    }finally{for(const s of opened){try{originalClose.call(s);}catch{}}f.cleanup();}
  });
});

test('successful setup retains its store for reports and closes on successful disposal',async()=>{
  const f=fixture();let execute:any;let skill:any;let status:any;
  const ctx:any={
    session:{hook:async()=>({dispose:async()=>{}}),get:async({sessionID}:{sessionID:string})=>({id:sessionID,location:{directory:`${f.root}/project`},agent:'synthetic',projectID:'project_fixture'})},
    skill:{transform:async(callback:any)=>callback({add:(value:any)=>{skill=value;}})},
    tool:{hook:async()=>({dispose:async()=>{}}),transform:async(callback:any)=>callback({namespace:()=>{},add:(value:any)=>{execute=value.execute;}}),list:async()=>[{id:'agent_progress_report',options:{codemode:false}}]},
    rpc:{register:async(_contract:any,handlers:any)=>{status=handlers.inspect;}},
  };
  try{
    const dispose=await setupLegacy(ctx,f.binding);assert.equal(f.fds(),1);assert.equal(typeof dispose,'function');
    assert.equal(skill.id,'agent-progress');assert.equal(skill.name,'Agent progress');assert.ok(skill.path.endsWith('/plugin/SKILL.md'));
    assert.equal((await status()).toolAvailable,true);
    const reply=await execute({op:'start',plan:'setup-success',oid:'start',rev:0,title:'Synthetic',items:[{id:'a',title:'Task',kind:'task'}]},{sessionID:'ses_fixture',agent:'synthetic'});
    assert.equal(JSON.parse(reply.content).rev,1);assert.equal(f.fds(),1);
    const recorded=await execute({op:'read',plan:'setup-success'},{sessionID:'ses_fixture',agent:'synthetic'});
    assert.equal(JSON.parse(recorded.content).rev,1);
    const observer=new SetupController(f.binding,()=>({plugin:'// fixture',guidance:'fixture',removal:'// fixture',version:'0.2.2'}));
    try{const binding=JSON.parse(fs.readFileSync(f.binding,'utf8'));assert.deepEqual(observer.status().reportingIdentity,{storeId:binding.storeId,sourceId:binding.source.id,verified:true});}finally{observer.close();}
    await dispose!();assert.equal(f.fds(),0);
  }finally{f.cleanup();}
});

test('companion retries only the detail read under an independent SQLite lock', async t => {
  const f = fixture();
  let execute: (value: unknown, caller: unknown) => Promise<{ content: string }>;
  let permissions = 0, identities = 0;
  const disposer = await setupLegacy({
    session: { hook: async () => ({ dispose: async () => {} }), get: async ({ sessionID }: { sessionID: string }) => {
      identities++;
      return { id: sessionID, location: { directory: `${f.root}/project` }, agent: 'synthetic', projectID: 'project_fixture' };
    } },
    permission: { assert: async () => { permissions++; } },
    skill: { transform: async () => {} },
    tool: { hook: async () => ({ dispose: async () => {} }),
      transform: async (callback: any) => callback({ namespace() {}, add(value: any) { execute = value.execute; } }) },
    rpc: { register: async () => {} },
  } as any, f.binding);
  const caller = { sessionID: 'ses_fixture', agent: 'synthetic' };
  const report = async (input: unknown) => JSON.parse((await execute(input, caller)).content);
  const database = `${f.root}/store/progress.sqlite`;
  const observer = new Store(database, { readOnly: true });
  try {
    fs.writeFileSync(`${f.root}/project/plan.md`, '**Synthetic work**\n');
    const plan = 'contention';
    assert.equal((await report({ op: 'start', plan, oid: 'start', rev: 0, title: 'Synthetic plan',
      items: [{ id: 'task', title: 'Synthetic task', kind: 'task' }], source: 'plan.md' })).rev, 1);
    const capturePermissions = permissions;
    assert.ok(capturePermissions > 0, 'document capture seam is active');
    const before = progressRows(observer.db);
    const detail = Store.prototype.detail;
    let release: () => void;
    let releaseOnBusy = false;
    let retireOnBusy = false;
    const attempts: { status: string; ms: number; page: number }[] = [];
    t.mock.method(Store.prototype, 'detail', function (this: Store, ...args: Parameters<Store['detail']>) {
      const start = performance.now();
      let status = 'ok';
      try { return detail.apply(this, args); }
      catch (error) {
        status = (error as { code: string }).code;
        if (releaseOnBusy && status === 'busy') release();
        if (retireOnBusy && status === 'busy') {
          const binding = JSON.parse(fs.readFileSync(f.binding, 'utf8'));
          fs.writeFileSync(f.binding, JSON.stringify({ ...binding, storeId: 'retired-synthetic-store' }));
        }
        throw error;
      } finally { attempts.push({ status, ms: Math.round(performance.now() - start), page: args[2] ?? 0 }); }
    });
    for (const clear of [true, false]) {
      attempts.length = 0; identities = 0; permissions = 0;
      releaseOnBusy = clear;
      release = holdStoreCommit(database);
      try {
        const reply = await report({ op: 'read', plan, ...(clear ? { page: 0 } : {}) });
        t.diagnostic(JSON.stringify({ clear, attempts, identities, permissions }));
        assert.deepEqual(attempts.map(a => [a.status, a.page]), [['busy', 0], [clear ? 'ok' : 'busy', 0]]);
        if (clear) {
          assert.equal(reply.plan.revision, 1); assert.equal(reply.items.data[0].id, 'task');
        } else {
          assert.deepEqual(reply, { error: 'busy' });
        }
        assert.equal(identities, 1); assert.equal(permissions, 0);
      } finally { release(); }
      assert.deepEqual(progressRows(observer.db), before);
    }

    const apply = Store.prototype.apply;
    let mutations = 0;
    t.mock.method(Store.prototype, 'apply', function (this: Store, ...args: Parameters<Store['apply']>) {
      if (++mutations > 1) return apply.apply(this, args);
      // Lock only the mutation boundary, after real capture permission and preflight.
      // It is available again immediately after refusal: replay would succeed and be detected.
      const unlock = holdStoreCommit(database);
      try { return apply.apply(this, args); } finally { unlock(); }
    });
    const reply = await report({ op: 'change', plan, oid: 'change', rev: 1, changes: [{ id: 'task', status: 'done' }] });
    t.diagnostic(JSON.stringify({ mutationReply: reply, mutations, permissions, detailAttempts: attempts.length - 2 }));
    assert.deepEqual(reply, { error: 'busy' });
    assert.equal(mutations, 1); assert.equal(permissions, capturePermissions); assert.equal(attempts.length, 2);
    assert.deepEqual(progressRows(observer.db), before);

    attempts.length = 0;
    retireOnBusy = releaseOnBusy = true;
    release = holdStoreCommit(database);
    try {
      const retired = await report({ op: 'read', plan });
      t.diagnostic(JSON.stringify({ retired, attempts }));
      assert.deepEqual(attempts.map(a => a.status), ['busy']);
      assert.ok(['binding', 'busy'].includes(retired.error), 'retired read must return only a refusal');
      const next = await report({ op: 'read', plan });
      assert.ok(['binding', 'storage'].includes(next.error), 'subsequent read must not use the retired binding');
    } finally { release(); }
    assert.deepEqual(progressRows(observer.db), before);
  } finally { observer.close(); await disposer?.(); f.cleanup(); }
});

const firstReport = { op: 'start', plan: 'late', oid: 'start', rev: 0, title: 'Synthetic', items: [{ id: 'a', title: 'Task', kind: 'task' }] };

test('a companion that starts while the Store is locked answers busy and works once the lock is gone', async t => {
  // Where the lock appears: before the Store opens, or after registration has begun.
  for (const stage of ['open', 'register', 'record']) await t.test(stage, async t => {
    const f = fixture(), host = hookedHost(`${f.root}/project`), database = `${f.root}/store/progress.sqlite`;
    let release: (() => void) | undefined, dispose: any;
    const lock = () => { release ??= holdStoreCommit(database); };
    if (stage !== 'open') {
      const name = stage === 'register' ? 'installSubagentRuns' : 'observeLoaded', original = Store.prototype[name] as any;
      let first = true;
      t.mock.method(Store.prototype, name, function (this: Store, ...args: any[]) { if (first) { first = false; lock(); } return original.apply(this, args); });
    } else lock();
    try {
      dispose = await setupLegacy(host.ctx, f.binding);
      assert.equal(typeof dispose, 'function', 'the host keeps the companion');
      assert.equal(host.count(), 1, 'only the dormant boundary hook stays registered');
      assert.equal(host.skills.size, 0);
      assert.deepEqual(await host.report(firstReport), { error: 'busy' });
      const started = performance.now();
      for (let i = 0; i < 5; i++) await host.context();
      assert.ok(performance.now() - started < 500, 'context boundaries do not wait for the lock one after another');
      release!(); release = undefined;
      assert.equal((await host.report(firstReport)).rev, 1, 'the identical retry is accepted');
      assert.deepEqual([...host.skills].sort(), ['agent-progress', 'agent-progress-coordination']); assert.equal(f.fds(), 1);
      await dispose(); assert.equal(host.count(), 0); assert.equal(f.fds(), 0);
    } finally { release?.(); await dispose?.(); f.cleanup(); }
  });
});

test('a companion held by a lock at its start resumes at a later context boundary without a report', async t => {
  const f = fixture(), host = hookedHost(`${f.root}/project`), release = holdStoreCommit(`${f.root}/store/progress.sqlite`);
  let dispose: any, held = true;
  try {
    dispose = await setupLegacy(host.ctx, f.binding);
    release(); held = false;
    const now = performance.now.bind(performance);
    t.mock.method(performance, 'now', () => now() + 60_000);
    await host.context();
    assert.deepEqual([...host.skills].sort(), ['agent-progress', 'agent-progress-coordination']); assert.equal(f.fds(), 1);
  } finally { if (held) release(); await dispose?.(); f.cleanup(); }
});

test('a passing failure to open the Store on a late start does not retire the companion', { skip: process.platform === 'win32' }, async t => {
  // The start is late because Setup came after the companion, or because the Store was locked at first.
  for (const late of ['binding', 'lock']) await t.test(late, async () => {
    const f = fixture(), root = `${f.root}/managed`; fs.mkdirSync(root);
    const { env, binding } = createFixtureBinding(root), file = managedBindingFile(env), host = hookedHost(`${f.root}/project`);
    Object.assign(process.env, env); // Restored by the fixture's own cleanup.
    let dispose: any, release: (() => void) | undefined;
    try {
      if (late === 'binding') fs.renameSync(file, `${file}.later`); else release = holdStoreCommit(binding.database);
      dispose = await (companion as any).setup(host.ctx);
      assert.equal(host.count(), 1, 'dormant');
      if (late === 'binding') fs.renameSync(`${file}.later`, file); else { release!(); release = undefined; }
      // Refused by the Store's own admission, as an unmounted folder or too many open files would be.
      fs.chmodSync(binding.database, 0o400);
      assert.ok((await host.report(firstReport)).error); assert.equal(host.count(), 1, 'still dormant');
      fs.chmodSync(binding.database, 0o600);
      assert.equal((await host.report(firstReport)).rev, 1);
    } finally { release?.(); await dispose?.(); f.cleanup(); }
  });
});
