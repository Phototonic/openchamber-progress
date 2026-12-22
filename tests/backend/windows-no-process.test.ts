import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import cp from 'node:child_process';
import {syncBuiltinESMExports} from 'node:module';
import {pathToFileURL} from 'node:url';
import {DatabaseSync} from 'node:sqlite';
import {cleanupFixture} from '../fixtures/cleanup.ts';
import {createFixtureBinding} from '../fixtures/managed.ts';
import {nativeService,type Observation} from '../fixtures/windows-service-driver.ts';
import {Store,digest} from '../../shared/store.ts';
import {copyRoot,installStandin,isAlive,killIfAlive,readRecords,testedReleases} from './openspec-fixture.ts';
import {createServer} from 'node:net';
import {EventEmitter} from 'node:events';
import {createCommandRunner,type ChildLike,type CommandRunner,type RunnerEvent,type SpawnOptions} from '../../service/openspec-cli.ts';
import type {CommandResolver,ConfinedReader,ConfinedRoot,ReadScope,ResolvedCommand} from '../../shared/openspec.ts';
import {createRunFolders,type ServiceRunFolders} from '../../service/openspec-runfolder.ts';
import {createConfinedReader} from '../../service/openspec-root.ts';

/** Windows permission checks must never start a process. Portable proof: an
 * isolated source copy is switched to the Windows code path (the platform flag and
 * the drive-letter path syntax are the only substitutions) and every child-process
 * entry point is spied on. Real NTFS behaviour is covered by the native Windows
 * suite; this test only proves that nothing on these paths can spawn. */
const spawnApis=['spawn','spawnSync','exec','execSync','execFile','execFileSync','fork'] as const;

function windowsSource(root:string,dirs:string[]) {
  const source=path.join(root,'source');
  for(const dir of dirs)fs.cpSync(path.resolve(dir),path.join(source,dir),{recursive:true});
  const platform=path.join(source,'shared/platform.ts');
  let text=fs.readFileSync(platform,'utf8');
  assert.ok(text.includes("export const windows = process.platform === 'win32';"));
  text=text.replace("export const windows = process.platform === 'win32';",'export const windows = true;');
  const start=text.indexOf("  if (value.includes('\\0')",text.indexOf('function windowsPathsInner('));
  const end=text.indexOf('  let current = clean;',start);
  assert.ok(start>0&&end>start);
  // Disposable POSIX paths stand in for drive-absolute NTFS paths.
  text=text.slice(0,start)+"  if (!path.isAbsolute(value) || path.resolve(value) !== value) throw new PlatformError('path-unverified');\n  const clean = value;\n"+text.slice(end);
  fs.writeFileSync(platform,text);
  return source;
}

for(const [stage,rollbackAt,replacement] of [
  ['initial path check',1,false],
  ['both identity path checks',3,false],
  ['replacement by a dangling symlink',1,true],
] as const)test(`Windows cleanup sidecar after ${stage}`,{skip:process.platform==='win32'},async t=>{
  const f=cleanupFixture(),database=f.store.file,sidecar=database+'-journal';
  const writer=new DatabaseSync(database);
  try{
    const source=windowsSource(f.root,['shared']);
    const {Store}=await import(pathToFileURL(path.join(source,'shared/store.ts')).href) as typeof import('../../shared/store.ts');
    const store=new Store(database);
    try{
      writer.exec('BEGIN IMMEDIATE; UPDATE meta SET enabled=1-enabled');
      assert.ok(fs.existsSync(sidecar),'a real SQLite journal is present');
      const resolveNative=fs.realpathSync.native;
      let calls=0,rolledBack=false;
      const native=(file:fs.PathLike,options?:any)=>{
        const resolved=resolveNative(file,options);
        if(file===sidecar&&++calls===rollbackAt){
          writer.exec('ROLLBACK');rolledBack=true;
          assert.equal(fs.existsSync(sidecar),false);
          if(replacement)fs.symlinkSync(path.join(f.root,'missing-target'),sidecar);
        }
        return resolved;
      };
      const mock=t.mock.method(fs.realpathSync,'native',native as typeof resolveNative);
      syncBuiltinESMExports();
      try{
        if(!replacement)assert.equal(store.cleanup('archive',f.body()).cleanup.state,'archived');
        else assert.throws(()=>store.cleanup('archive',f.body()),{code:'storage'});
      }finally{mock.mock.restore();syncBuiltinESMExports();}
      assert.ok(rolledBack,'cleanup canonicalized the journal before SQLite removed it');
      assert.equal(fs.readdirSync(path.dirname(database)).filter(name=>name.startsWith('cleanup-backup-')).length,replacement?0:1);
      assert.equal(store.list().captureEnabled,true);
    }finally{store.close();}
  }finally{writer.close();f.cleanup();}
});

test('no product source starts a process or imports child_process, except the one command module',()=>{
  // The runtime's own spawn interface counts too: the Bun and Deno entry points and a direct binding.
  const processInterface=/['"](?:node:)?child_process['"]|\bgetBuiltinModule\b|\bcreateRequire\b|\bBun\s*\.\s*(?:(?:spawn|spawnSync)\b|\$)|\bDeno\s*\.\s*Command\b|process\s*\.\s*binding\s*\(\s*['"](?:spawn_sync|process_wrap)['"]/;
  const offenders:string[]=[];
  const visit=(dir:string)=>{
    for(const entry of fs.readdirSync(dir,{withFileTypes:true})){
      const file=path.join(dir,entry.name);
      if(entry.isDirectory())visit(file);
      else if(/\.(?:ts|mts|cts|js|mjs|cjs)$/.test(entry.name)&&processInterface.test(fs.readFileSync(file,'utf8')))offenders.push(path.relative(process.cwd(),file).split(path.sep).join('/'));
    }
  };
  // Each form of the pattern is shown to catch what it names, and to leave ordinary text alone.
  for(const text of ["import { spawn } from 'node:child_process'","const cp = require('child_process')",'await import("node:child_process")','Bun.spawn(["x"])','Bun.spawnSync(x)','Bun.$`ls`','Bun . $("x")','new Deno.Command("x")',"process.binding('spawn_sync')","process.getBuiltinModule('node:child_process')","createRequire(import.meta.url)('child_process')","const m = 'child_process'"])assert.equal(processInterface.test(text),true,text);
  for(const text of ['const spawned = 1','Bun.sleep(5)','/spawn/.exec(x)','processInterface','Bun.spawnLike','child_processes'])assert.equal(processInterface.test(text),false,text);
  for(const dir of ['plugin','service','setup','shared'])visit(path.resolve(dir));
  // Exactly this module may refer to a process-starting interface; no other one, and not none either.
  assert.deepEqual(offenders,['service/command-process.ts']);
  // The program names it may start are one literal list. A new name is a deliberate change here, and in the manifest's permissions.
  const names=[...fs.readFileSync(path.resolve('service/command-process.ts'),'utf8').matchAll(/STARTABLE_PROGRAMS\s*=\s*(.*)/g)].map(match=>match[1]);
  assert.deepEqual(names,["['openspec', 'node', 'bd'] as const;"]);
});

test('Windows setup, service and companion paths start no process',{skip:process.platform==='win32'},async t=>{
  const root=fs.mkdtempSync('/tmp/opencode/windows-no-process-');
  const saved=new Map<string,string|undefined>();
  const calls:string[]=[],phases:Record<string,number>={};
  const phase=(name:string)=>{phases[name]=calls.length;calls.length=0;};
  let dispose:undefined|(()=>Promise<void>),setup:any;
  try{
    const source=windowsSource(root,['shared','setup','service','plugin']);
    fs.symlinkSync(path.resolve('node_modules'),path.join(source,'node_modules'));

    const env:NodeJS.ProcessEnv={PATH:process.env.PATH??'/usr/bin:/bin',HOME:`${root}/home`,XDG_CONFIG_HOME:`${root}/config`,XDG_DATA_HOME:`${root}/data`,SystemRoot:'C:\\Windows'};
    for(const dir of ['home','config/opencode','data/opencode','project'])fs.mkdirSync(`${root}/${dir}`,{recursive:true,mode:0o700});
    for(const [k,v]of Object.entries({...env,AGENT_PROGRESS_BINDING:undefined,OPENCODE_DB:undefined,OPENCODE_CONFIG_DIR:undefined})){saved.set(k,process.env[k]);if(v===undefined)delete process.env[k];else process.env[k]=v;}

    // A pre-change build answered through this fake helper; the fixed build must
    // never reach it, so any call is recorded and fails the test below.
    for(const api of spawnApis){
      t.mock.method(cp,api,((command:string,_args?:string[],options?:{input?:string})=>{
        calls.push(`${api}:${path.basename(String(command))}`);
        if(api!=='spawnSync')throw new Error(`unexpected ${api}`);
        const input=JSON.parse(String(options?.input??'{}')) as {paths:string[];create?:string[]};
        for(const dir of input.create??[])fs.mkdirSync(dir,{mode:0o700});
        return {pid:1,output:[],stdout:JSON.stringify(input.paths.map(()=>({owned:true,private:true,reparse:false,unsafeParent:false}))),stderr:'',status:0,signal:null};
      })as never);
    }
    syncBuiltinESMExports();

    const {SetupController}=await import(pathToFileURL(path.join(source,'service/setup-controller.ts')).href);
    const {default:plugin}=await import(pathToFileURL(path.join(source,'plugin/index.ts')).href);
    const {managedBindingFile}=await import(pathToFileURL(path.join(source,'shared/managed-binding.ts')).href);
    const {RELEASE}=await import(pathToFileURL(path.join(source,'shared/release.ts')).href);
    const payload={plugin:'// Synthetic',guidance:'Synthetic',removal:'// removal',version:RELEASE};

    // (b) Setup and service: inspection, configuration and status.
    setup=new SetupController({env},()=>payload);
    const review=setup.run('managed-inspect',{}).delivery.review;
    setup.run('managed-configure',{confirmed:true,expected:review.expected});
    assert.equal(setup.status().configured,true);
    phase('setup and service');

    // (a) Companion: load, guard (report tool), tool hooks and status inspect.
    const hooks=new Map<string,Set<any>>();let execute:any,inspect:any;
    const hook=async(name:string,fn:any)=>{let set=hooks.get(name);if(!set)hooks.set(name,set=new Set());set.add(fn);return {dispose:async()=>{set.delete(fn);}};};
    const ctx:any={
      session:{hook,get:async({sessionID}:any)=>({id:sessionID,agent:'build',location:{directory:`${root}/project`},projectID:'project_fixture'})},
      skill:{transform:async(fn:any)=>fn({add:()=>{}})},
      tool:{hook,transform:async(fn:any)=>fn({namespace:()=>{},add:(tool:any)=>{execute=tool.execute;}}),list:async()=>[{id:'agent_progress_report',options:{codemode:false}}]},
      rpc:{register:async(_:unknown,impl:{inspect:()=>Promise<unknown>})=>{inspect=impl.inspect;}},permission:{assert:async()=>{}},
      event:{subscribe:()=>(async function*(){})()},
    };
    const binding=managedBindingFile(env);
    const bindingReads=()=>reads.filter(f=>f===binding).length;
    const reads:string[]=[],lstat=fs.lstatSync;
    t.mock.method(fs,'lstatSync',((file:any,...rest:any[])=>{reads.push(String(file));return (lstat as any)(file,...rest);})as typeof fs.lstatSync);
    syncBuiltinESMExports();
    dispose=await plugin.setup(ctx);
    for(const fn of [...(hooks.get('context')??[])])await fn({sessionID:'ses_fixture',system:[],tools:{agent_progress_report:{}}});
    phase('companion load');
    const loaded=bindingReads();assert.ok(loaded>0,'loading the companion read the binding');
    const receipt=JSON.parse((await execute({op:'start',plan:'P-win',oid:'start',rev:0,title:'Synthetic',items:[{id:'work',kind:'task',title:'Work'}]},{sessionID:'ses_fixture',agent:'build',messageID:'msg',id:'call'})).content);
    assert.equal(receipt.rev,1,'a guarded report succeeds');
    phase('guarded report');
    const toolHooks=async(tool:string)=>{
      const before=bindingReads();
      for(const name of ['execute.before','execute.after'])
        for(const fn of hooks.get(name)??[])try{await fn({sessionID:'ses_fixture',messageID:'msg_hook',id:'call_hook',tool,input:{},status:'error'});}catch{/* only the hook's guard matters */}
      return bindingReads()-before;
    };
    assert.equal(await toolHooks('bash'),0,'a call the companion never records does not read the binding');
    assert.ok(await toolHooks('subagent')>0,'tool hooks re-checked the binding');
    phase('tool hooks');
    const status:any=await inspect();assert.equal(status.toolAvailable,true);
    phase('status inspect');
    assert.deepEqual(phases,{'setup and service':0,'companion load':0,'guarded report':0,'tool hooks':0,'status inspect':0},'process calls per phase');
  }finally{
    await dispose?.();setup?.close();t.mock.restoreAll();syncBuiltinESMExports();
    for(const [k,v]of saved){if(v===undefined)delete process.env[k];else process.env[k]=v;}
    fs.rmSync(root,{recursive:true,force:true});
  }
});

// ---------------------------------------------------------------------------------------------------------------------------------------
// The OpenSpec command route on the real wiring
//
// Health, Setup, the plan list and a plan detail never reach the command route, so they start nothing and create no folder. An OpenSpec read starts
// only the declared command, directly or through `node`, and only the stand-in is installed. Two layers are proved here and labelled as such:
//   * the real service entry, as a child process with every launch counted outside the product (Linux code path: the built bundle; Windows code
//     path: a source copy switched to the Windows platform flag, the same substitution as above, so the Setup and storage paths are the Windows ones);
//   * the runner alone with `platform: 'windows'` and a fake spawn, for `taskkill`, its deadline and the end of the service. The entry cannot show that on Linux: the runner
//     takes its platform from the system, and run folders refuse a mismatched one. The native Windows job counts launches of the real entry.
// ---------------------------------------------------------------------------------------------------------------------------------------

const posix=process.platform!=='win32';
const launchLogSource=`
import cp from 'node:child_process';
import fs from 'node:fs';
import {syncBuiltinESMExports} from 'node:module';
const log=process.env.LAUNCH_LOG;
for(const name of ['spawn','spawnSync','exec','execSync','execFile','execFileSync','fork']){
  const original=cp[name];
  cp[name]=function(...args){
    try{fs.appendFileSync(log,JSON.stringify({api:name,program:String(args[0]),args:Array.isArray(args[1])?args[1].map(String):[],shell:args.at(-1)?.shell===true})+'\\n');}catch{}
    return original.apply(this,args);
  };
}
syncBuiltinESMExports();
`;
const dirNames=(roots:string[]):string[]=>{
  const out:string[]=[];
  const visit=(dir:string)=>{for(const entry of fs.readdirSync(dir,{withFileTypes:true}))if(entry.isDirectory()){out.push(path.join(dir,entry.name));visit(path.join(dir,entry.name));}};
  for(const root of roots)visit(root);
  return out.sort();
};
async function freePort():Promise<number> {
  const reservation=createServer();reservation.listen(0,'127.0.0.1');await EventEmitter.once(reservation,'listening');
  const port=(reservation.address() as {port:number}).port;
  await new Promise<void>(resolve=>reservation.close(()=>resolve()));
  return port;
}
const plain=(file:string)=>path.basename(file).replace(/\.exe$/i,'');
const OPENSPEC_READ_COMMANDS=['version --json','store list --json','list --json','status --all --json','instructions apply --change add-export --json','instructions apply --change outline-only --json','instructions apply --change trim-notes --json'];

for(const [label,source] of [['Linux code path (the built service)',false],['Windows code path (a source copy with the Windows platform flag)',true]] as const)
test(`${label}: health, Setup, the plan list and a plan detail start nothing and create no folder${source?'':'; an OpenSpec read starts only the declared command'}`,{skip:!posix&&'the child needs a POSIX file system and the stand-in script form of the command',timeout:120000},async()=>{
  fs.mkdirSync('/tmp/opencode',{recursive:true});
  const root=fs.mkdtempSync('/tmp/opencode/openspec-live-');
  let running:Awaited<ReturnType<typeof nativeService>>|undefined;
  try{
    const entry=source?path.join(windowsSource(root,['shared','setup','service','plugin']),'service/main.ts'):path.resolve('build/service/main.js');
    if(source)fs.symlinkSync(path.resolve('node_modules'),path.join(root,'source/node_modules'));
    else assert.ok(fs.existsSync(entry),'build the service first: bun run build:backend');
    const {env:base,binding}=createFixtureBinding(root);
    const copy=copyRoot('basic',path.join(root,'roots'));
    // One reported plan whose recorded document is a file of the change, seeded before the service starts.
    const recorded=path.join(copy.realRoot,'openspec','changes','add-export','tasks.md');
    const actor={sourceId:binding.source.id,sessionId:'session-one',agent:'build',directory:copy.realRoot,projectId:'project-sample',parentId:null,ancestry:[] as string[],verifiedSource:true};
    const seeding=new Store(binding.database);
    try{seeding.apply({op:'start',plan:'P-one',oid:'seed-1',rev:0,title:'Export plan',source:recorded,items:[{id:'a',title:'Add the export command',kind:'task',status:'done'}]} as never,actor,{state:'captured',path:recorded,canonicalPath:recorded,text:'plan',hash:digest('plan'),checkedAt:'2026-01-01T00:00:00.000Z'} as never);}finally{seeding.close();}
    // The stand-in is the only `openspec` anywhere; were the service to start it, it would record itself.
    const record=path.join(root,'standin-record.jsonl'),log=path.join(root,'launch-log.jsonl'),preload=path.join(root,'launch-log.mjs');
    const install=installStandin({prefix:path.join(root,'prefix'),record,release:testedReleases()[0]!,roots:{[copy.realRoot]:'basic'}});
    fs.writeFileSync(preload,launchLogSource);
    const env:NodeJS.ProcessEnv={...base,PATH:[install.searchDir,path.dirname(process.execPath)].join(path.delimiter),NODE_OPTIONS:`--import=${pathToFileURL(preload).href}`,LAUNCH_LOG:log};
    const traces:Observation[]=[];
    running=await nativeService(env,o=>traces.push(o),entry);
    const quiet=[env.HOME!,env.XDG_CONFIG_HOME!,env.XDG_DATA_HOME!,env.XDG_STATE_HOME!,env.XDG_CACHE_HOME!,env.XDG_RUNTIME_DIR!,env.TMPDIR!];
    const foldersBefore=dirNames(quiet);
    const launches=()=>fs.existsSync(log)?fs.readFileSync(log,'utf8').split('\n').filter(Boolean).map(line=>JSON.parse(line) as {api:string;program:string;args:string[];shell:boolean}):[];

    // Every request below is counted by the preload of the harness, outside the product: it fails on any launch (the default allowance is none).
    await running.request('/health',undefined,'health',{expectedStatus:200});
    await running.request('/v1/setup',undefined,'setup-status',{expectedStatus:200});
    await running.request('/v1/setup/managed-inspect',{},'setup-inspect',{expectedStatus:200});
    const plans=await running.request('/v1/plans',undefined,'plan-list',{expectedStatus:200});
    assert.deepEqual(plans.value.data.map((plan:{id:string})=>plan.id),['P-one']);
    await running.request(`/v1/plan?source=${encodeURIComponent(binding.source.id)}&plan=P-one`,undefined,'plan-detail',{expectedStatus:200});
    const ready=await running.request('/health',undefined,'ready-health',{expectedStatus:200});
    assert.equal(ready.value.ready,true);
    assert.deepEqual(launches(),[],'nothing was launched by the service or any worker of it');
    assert.equal(fs.existsSync(record),false,'the stand-in was never started');
    assert.deepEqual(dirNames(quiet),foldersBefore,'no folder appeared under the home, configuration, data, state, cache, runtime or temporary folders');
    assert.equal(fs.existsSync(path.join(env.XDG_STATE_HOME!,'agent-progress-runtime')),false,'no runtime folder');
    assert.deepEqual(traces.map(trace=>trace.counts.queries),traces.map(()=>0));
    if(source)return;

    // An OpenSpec read: the stand-in only, nothing else, no shell, no `taskkill`, and the run folder is gone afterwards.
    const read=await running.request('/v1/openspec/changes',{directory:copy.root},'openspec-read',{expectedStatus:200,maxSpawns:40,limitMs:20000});
    assert.equal(read.value.route.kind,'command',JSON.stringify(read.value.route));
    const started=launches();
    assert.ok(started.length>0,'the read started the command');
    assert.equal(read.counts.queries,started.length,'every launch of the read is accounted for');
    assert.equal(readRecords(record).length,started.length,'every launch was an invocation of the stand-in');
    const words:string[]=[];
    for(const call of started){
      assert.equal(call.api,'spawn');assert.equal(call.shell,false);
      const program=plain(call.program),viaNode=program==='node';
      assert.ok(viaNode||program==='openspec',`started ${call.program}`);
      const given=viaNode?call.args.slice(1):call.args;
      if(viaNode)assert.equal(fs.realpathSync(call.args[0]!),fs.realpathSync(install.scriptPath),'node is given the one command script');
      assert.ok(['version','list','status','instructions','store'].includes(given[0]!)&&given.includes('--json'),`started with ${given.join(' ')}`);
      words.push(given.join(' '));
    }
    // The read of this corpus root starts exactly these seven invocations: the version report, the store list, the change list, one status for all
    // changes and one apply instruction for each of the three changes. The native Windows job pins the same count.
    assert.equal(started.length,OPENSPEC_READ_COMMANDS.length);
    assert.deepEqual(words.sort(),[...OPENSPEC_READ_COMMANDS].sort());
    assert.deepEqual(started.filter(call=>/taskkill/i.test(call.program)),[],'taskkill is for Windows only');
    const runs=path.join(env.XDG_STATE_HOME!,'agent-progress-runtime','runs');
    for(const deadline=Date.now()+8000;fs.existsSync(runs)&&fs.readdirSync(runs).length>0&&Date.now()<deadline;)await new Promise(resolve=>setTimeout(resolve,50));
    assert.deepEqual(fs.readdirSync(runs),[],'every run folder was removed after its command exited');
    for(const line of readRecords(record))assert.ok(line.cwd.startsWith(runs),'the command ran in a run folder of the service, never in the worktree');
  }finally{
    await running?.stop();
    fs.rmSync(root,{recursive:true,force:true});
  }
});

// --- The runner alone: `taskkill` is for Windows only, and only after a deadline ---------------------------------------------------------

class FakeStream extends EventEmitter {destroy(){return this;}}
/** A child process that says and does only what the test tells it. */
class FakeChild extends EventEmitter {
  stdout=new FakeStream();pid:number|undefined;
  constructor(pid=4242){super();this.pid=pid;}
  kill(){return true;}
  reply(text:string){setTimeout(()=>{this.stdout.emit('data',Buffer.from(text));this.stdout.emit('end');this.finish(0);},0);}
  finish(code=0){this.emit('exit',code,null);this.emit('close');}
}
interface Started {program:string;args:string[];at:number;options:SpawnOptions}
const fakeRoot=(canonical:string,sep:string):ConfinedRoot=>({token:'T'.repeat(24),facts:{canonicalPath:canonical,confinementBase:`${canonical}${sep}openspec`},matches:()=>true,stillCurrent:async()=>true,
  read:async()=>({state:'missing'}),list:async()=>({state:'missing'}),walk:async()=>({files:[],skipped:[],complete:true})}as unknown as ConfinedRoot);
const emptyReader={open:async()=>({state:'no-openspec-folder'}),readBounded:async()=>({state:'missing'}),inspect:async()=>({kind:'missing',size:null,changedMs:null})}as unknown as ConfinedReader;
const fakeRunFolders=(directory:string,link:string,releases:boolean[]=[]):ServiceRunFolders=>({clearLeftovers:async()=>({state:'examined',cleared:0,left:[]}),
  acquire:async()=>({ok:true,run:{directory,linkSpellings:[link],release:async exited=>{releases.push(exited);return {removed:true,diagnostic:null};},unchanged:async()=>true}})});

/** The runner on one platform over a fake spawn. A `quick` command answers; any other never does. Everything started is recorded with its time. */
function fakeRunner(platform:'posix'|'windows',options:{deadlineMs:number;quick:boolean}) {
  const win=platform==='windows';
  const node=win?'C:\\Program Files\\nodejs\\node.exe':'/usr/bin/node',script=win?'C:\\Tools\\npm\\node_modules\\@fission-ai\\openspec\\bin\\openspec.js':'/opt/npm/lib/node_modules/@fission-ai/openspec/bin/openspec.js';
  const run=win?'C:\\State\\runs\\0123456789abcdef0123456789abcdef':'/state/runs/0123456789abcdef0123456789abcdef';
  const resolved:ResolvedCommand={ok:true,form:'node-script',program:node,leadingArguments:[script],manifestVersion:'2.2.0',fingerprint:'fixed'};
  const resolver:CommandResolver={resolve:async()=>resolved};
  const started:Started[]=[],groupSignals:NodeJS.Signals[]=[],children:FakeChild[]=[],releases:boolean[]=[];
  const taskkill='C:\\Windows\\System32\\taskkill.exe';
  const runner:CommandRunner=createCommandRunner({
    platform,resolver,reader:emptyReader,resolvePath:async file=>file,
    env:(win?{SystemRoot:'C:\\Windows',Path:'C:\\Program Files\\nodejs;C:\\Windows\\System32'}:{PATH:'/usr/bin:/bin'}) as NodeJS.ProcessEnv,
    runFolders:fakeRunFolders(run,win?`${run}\\openspec`:`${run}/openspec`,releases),
    stopFs:{lstat:async file=>file===taskkill?{kind:'file',reparse:false}:null},
    killGroup:(_pid,signal)=>{groupSignals.push(signal);setTimeout(()=>children.at(-1)?.finish(1),0);},
    limits:{deadlineMs:options.deadlineMs,graceMs:20,taskkillDeadlineMs:100,slotBackstopMs:300},
    spawn:(program,args,spawnOptions)=>{
      started.push({program,args:[...args],at:performance.now(),options:spawnOptions});
      const child=new FakeChild(program===taskkill?7000:4242);
      if(program===taskkill){setTimeout(()=>{children.at(-1)?.finish(1);child.finish(0);},5);return child as unknown as ChildLike;}
      children.push(child);
      if(args.includes('version'))child.reply('{"version":"2.2.0"}');
      else if(options.quick)child.reply(JSON.stringify({changes:[],root:{path:run,source:'nearest'}}));
      return child as unknown as ChildLike;
    },
  });
  const scope:ReadScope={root:fakeRoot(win?'C:\\Work\\Proj':'/work/proj',win?'\\':'/'),store:null,signal:new AbortController().signal};
  return {runner,started,groupSignals,releases,node,taskkill,scope};
}
const notTheCommand=(setup:{started:Started[];node:string})=>setup.started.filter(call=>call.program!==setup.node);

test('Windows runner: taskkill is started only after the command passed its deadline, by full path, for the one command that has not exited',async()=>{
  const deadline=120;
  // A command that answers promptly is never followed by taskkill.
  const quick=fakeRunner('windows',{deadlineMs:deadline,quick:true});
  assert.equal((await quick.runner.list(quick.scope,false)).ok,true);await quick.runner.drain();
  assert.ok(quick.started.length>0);assert.deepEqual(notTheCommand(quick),[],'only the node program started');

  // One that never answers is stopped, and only then, through the system's taskkill with the child's integer id.
  const stuck=fakeRunner('windows',{deadlineMs:deadline,quick:false});
  const begin=performance.now();
  const result=await stuck.runner.list(stuck.scope,false);
  await stuck.runner.drain();
  assert.deepEqual(result,{ok:false,outcome:'failed',reason:'command-timed-out'});
  const killers=notTheCommand(stuck);
  assert.equal(killers.length,1,'one taskkill for the one command that missed its deadline');
  assert.equal(killers[0]!.program,stuck.taskkill);
  assert.ok(killers[0]!.args.includes('4242')&&killers[0]!.args.every(arg=>typeof arg==='string'),'the integer id of the child it started');
  assert.ok(killers[0]!.at-begin>=deadline-10,`taskkill started ${Math.round(killers[0]!.at-begin)} ms in, before the ${deadline} ms deadline`);
  assert.deepEqual(stuck.groupSignals,[],'no process group is signalled on Windows');
  assert.ok(stuck.started.filter(call=>call.program===stuck.node).every(call=>call.options.shell===false&&call.args[0]===stuck.started[0]!.args[0]));
});

test('POSIX runner: the same stuck command is ended through its process group, and taskkill is never started',async()=>{
  const stuck=fakeRunner('posix',{deadlineMs:120,quick:false});
  const result=await stuck.runner.list(stuck.scope,false);
  await stuck.runner.drain();
  assert.deepEqual(result,{ok:false,outcome:'failed',reason:'command-timed-out'});
  assert.deepEqual(notTheCommand(stuck),[],'only the node program started');
  assert.ok(stuck.groupSignals.length>0,'the process group was signalled');
});

test('no product source mentions taskkill outside the one command module',()=>{
  const offenders:string[]=[];
  const visit=(dir:string)=>{
    for(const entry of fs.readdirSync(dir,{withFileTypes:true})){
      const file=path.join(dir,entry.name);
      if(entry.isDirectory())visit(file);
      else if(/\.(?:ts|mts|cts|js|mjs|cjs)$/.test(entry.name)&&/taskkill/i.test(fs.readFileSync(file,'utf8')))offenders.push(path.relative(process.cwd(),file).split(path.sep).join('/'));
    }
  };
  for(const dir of ['plugin','service','setup','shared'])visit(path.resolve(dir));
  assert.deepEqual(offenders,['service/command-process.ts']);
});

// --- Ending the service while a command runs -------------------------------------------------------------------------------------------------

for(const signal of ['SIGTERM','SIGINT'] as const)
test(`the built service ends on ${signal} in the middle of a command: exit 0 inside the bound, the command and what it started gone, no run folder left`,{skip:!posix&&'the child needs a POSIX file system and the stand-in script form of the command',timeout:60000},async()=>{
  fs.mkdirSync('/tmp/opencode',{recursive:true});
  const root=fs.mkdtempSync('/tmp/opencode/openspec-ending-');
  let service:cp.ChildProcess|undefined;
  const pids:number[]=[];
  try{
    const entry=path.resolve('build/service/main.js');
    assert.ok(fs.existsSync(entry),'build the service first: bun run build:backend');
    const {env:base}=createFixtureBinding(root);
    const copy=copyRoot('basic',path.join(root,'roots'));
    const record=path.join(root,'standin-record.jsonl');
    // The command never answers and starts a second process of its own, in the same group.
    const install=installStandin({prefix:path.join(root,'prefix'),record,release:testedReleases()[0]!,variant:'child',roots:{[copy.realRoot]:'basic'}});
    const port=await freePort();
    service=cp.spawn(process.execPath,[entry],{env:{...base,PATH:[install.searchDir,path.dirname(process.execPath)].join(path.delimiter),OPENCHAMBER_SERVICE_PORT:String(port),OPENCHAMBER_SERVICE_TOKEN:'fixture-only'},stdio:'ignore'});
    const exited=new Promise<{code:number|null;signal:NodeJS.Signals|null;at:number}>(resolve=>service!.once('exit',(code,signalName)=>resolve({code,signal:signalName,at:performance.now()})));
    const request=(route:string,body?:unknown)=>fetch(`http://127.0.0.1:${port}${route}`,{method:body===undefined?'GET':'POST',headers:{authorization:'Bearer fixture-only','content-type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(20000)});
    for(const deadline=Date.now()+15000;;){try{if((await request('/health')).ok)break;}catch{/* not listening yet */}assert.ok(Date.now()<deadline,'the service came up');await new Promise(resolve=>setTimeout(resolve,50));}

    // A read whose first command never answers; it is still running when the signal comes.
    const pending=request('/v1/openspec/changes',{directory:copy.root}).then(reply=>reply.text(),()=>'connection ended');
    for(const deadline=Date.now()+15000;readRecords(record).length===0||readRecords(record).every(call=>call.childPid===undefined);){assert.ok(Date.now()<deadline,'the command started');await new Promise(resolve=>setTimeout(resolve,50));}
    const started=readRecords(record);
    for(const call of started){pids.push(call.pid);if(call.childPid!==undefined)pids.push(call.childPid);}
    assert.ok(pids.every(isAlive),'the command and its child are running');
    const runs=path.join(base.XDG_STATE_HOME!,'agent-progress-runtime','runs');
    assert.equal(fs.readdirSync(runs).length,1,'the command has a run folder');

    const sent=performance.now();
    service.kill(signal);
    const end=await exited;
    assert.deepEqual([end.code,end.signal],[0,null],'a clean exit, not a kill');
    assert.ok(end.at-sent<3000,`the service ended ${Math.round(end.at-sent)} ms after the signal`);
    await pending;
    for(const deadline=Date.now()+3000;pids.some(isAlive)&&Date.now()<deadline;)await new Promise(resolve=>setTimeout(resolve,25));
    assert.deepEqual(pids.filter(isAlive),[],'the command and what it started are gone');
    assert.deepEqual(fs.readdirSync(runs),[],'no run folder is left');
  }finally{
    for(const pid of pids)killIfAlive(pid);
    if(service&&service.exitCode===null&&service.signalCode===null)service.kill('SIGKILL');
    fs.rmSync(root,{recursive:true,force:true});
  }
});

for(const platform of ['windows','posix'] as const)
test(`${platform} runner: shutdown stops the command that is running, removes its run folder, and starts nothing afterwards`,async()=>{
  // The deadline is far away: only the end of the service stops this command.
  const stuck=fakeRunner(platform,{deadlineMs:60_000,quick:false});
  const read=stuck.runner.list(stuck.scope,false);
  for(const deadline=Date.now()+2000;stuck.started.filter(call=>call.program===stuck.node).length<2&&Date.now()<deadline;)await new Promise(resolve=>setTimeout(resolve,5));
  assert.equal(stuck.started.filter(call=>call.program===stuck.node).length,2,'the version report and the stuck command are running');
  assert.deepEqual(notTheCommand(stuck),[],'nothing is stopped yet');
  const begin=performance.now();
  await stuck.runner.shutdown();
  assert.ok(performance.now()-begin<1500,'shutdown is quick');
  assert.equal((await read).ok,false);
  if(platform==='windows'){
    assert.deepEqual(notTheCommand(stuck).map(call=>call.program),[stuck.taskkill],'the one stop of the one running command goes through taskkill');
    assert.deepEqual(stuck.groupSignals,[]);
  }else{
    assert.deepEqual(notTheCommand(stuck),[]);
    assert.ok(stuck.groupSignals.length>0,'the process group was signalled');
  }
  assert.deepEqual(stuck.releases,[true,true],'both run folders were removed once their command had exited');
  const startedBefore=stuck.started.length;
  assert.deepEqual(await stuck.runner.list(stuck.scope,false),{ok:false,outcome:'failed',reason:'command-failed'});
  assert.equal(stuck.started.length,startedBefore,'nothing starts once the service is ending');
});

test('shutdown stops a command whose leader has exited while a descendant still holds its output: the descendant is gone and the run folder removed',{skip:!posix&&'the case needs process groups',timeout:60000},async()=>{
  fs.mkdirSync('/tmp/opencode',{recursive:true});
  const root=fs.mkdtempSync('/tmp/opencode/openspec-holder-');
  const holders:number[]=[];
  try{
    const copy=copyRoot('basic',path.join(root,'roots'));
    const opened=await createConfinedReader().open(copy.root);
    assert.equal(opened.state,'ready');
    const worktree=(opened as {root:ConfinedRoot}).root;
    // A command whose leader hands its output to a grandchild of the same group and ends at once; the grandchild keeps running.
    const pidFile=path.join(root,'holder.pid'),script=path.join(root,'command.js');
    fs.writeFileSync(script,[
      "const {spawn}=require('node:child_process');const fs=require('node:fs');",
      "const args=process.argv.slice(2);",
      "if(args[0]==='version'){process.stdout.write('{\"version\":\"2.2.0\"}');}",
      "else if(args[0]==='--holder'){setTimeout(()=>process.exit(0),30000);setInterval(()=>{},1000);}",
      `else{const held=spawn(process.execPath,[__filename,'--holder'],{stdio:['ignore','inherit','ignore']});fs.writeFileSync(${JSON.stringify(pidFile)},String(held.pid));setTimeout(()=>process.exit(0),50);}`,
    ].join('\n'));
    const state=path.join(root,'state');fs.mkdirSync(state,{mode:0o700});
    const resolver:CommandResolver={resolve:async()=>({ok:true,form:'node-script',program:process.execPath,leadingArguments:[script],manifestVersion:'2.2.0',fingerprint:'holder'})};
    const releases:RunnerEvent[]=[];
    const runner=createCommandRunner({resolver,reader:createConfinedReader(),env:{PATH:path.dirname(process.execPath)} as NodeJS.ProcessEnv,
      runFolders:createRunFolders({environment:{platform:'posix',xdgStateHome:state,home:path.join(root,'home'),protectedFolders:[]}}),observe:event=>{releases.push(event);},limits:{deadlineMs:30000}});
    const read=runner.list({root:worktree,store:null,signal:new AbortController().signal},false);
    for(const deadline=Date.now()+10000;!fs.existsSync(pidFile)&&Date.now()<deadline;)await new Promise(resolve=>setTimeout(resolve,20));
    holders.push(Number(fs.readFileSync(pidFile,'utf8')));
    assert.ok(isAlive(holders[0]!),'the grandchild runs');
    await new Promise(resolve=>setTimeout(resolve,300)); // the leader has gone by now; the read is still waiting for the output to end
    const begin=performance.now();
    await Promise.race([runner.shutdown(),new Promise((_,reject)=>setTimeout(()=>reject(new Error('shutdown took too long')),5000))]);
    assert.ok(performance.now()-begin<4000);
    assert.equal((await read).ok,false);
    for(const deadline=Date.now()+3000;isAlive(holders[0]!)&&Date.now()<deadline;)await new Promise(resolve=>setTimeout(resolve,25));
    assert.equal(isAlive(holders[0]!),false,'the descendant holding the output is gone');
    const runs=path.join(state,'agent-progress-runtime','runs');
    assert.deepEqual(fs.readdirSync(runs),[],'the run folder was removed');
    assert.ok(releases.some(event=>event.kind==='release'&&event.removed));
  }finally{
    for(const pid of holders)killIfAlive(pid);
    fs.rmSync(root,{recursive:true,force:true});
  }
});
