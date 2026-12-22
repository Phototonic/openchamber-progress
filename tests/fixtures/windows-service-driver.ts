import assert from 'node:assert/strict';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createServer,type Socket} from 'node:net';
import {AsyncLocalStorage} from 'node:async_hooks';
import {channel} from 'node:diagnostics_channel';
import {exitRecorder} from './windows-exit-evidence.ts';

export const HEALTH_MS=1250,START_MS=12000;
export type Counts={queries:number;legacyReads:number;elapsedMs:number;workers:number};
export type Observation={phase:string;counts:Counts;value:any;status:number};
type HarnessCode='native-service-exited'|'native-observer-timeout'|'native-assertion-failed'|'native-request-timeout'|'native-harness-failed';
type RequestCheckpoint='http'|'response-json'|'observer-ipc'|'observer-callback'|'assertions';
export class NativeHarnessError extends Error {
  readonly code:HarnessCode;
  constructor(code:HarnessCode){super(code);this.code=code;}
}
/** Fixed test-owned diagnostics only, never an OS error's text, cause or path. */
export function nativeHarnessCode(error:unknown):HarnessCode {
  if(error instanceof NativeHarnessError)return error.code;
  if(error instanceof Error&&error.name==='AssertionError')return 'native-assertion-failed';
  if(error instanceof Error&&['TimeoutError','AbortError'].includes(error.name))return 'native-request-timeout';
  return 'native-harness-failed';
}

const requestErrorCodes=new Set([
  'ECONNRESET','ECONNREFUSED','ECONNABORTED','ETIMEDOUT','EPIPE',
  'UND_ERR_SOCKET','UND_ERR_CONNECT_TIMEOUT','UND_ERR_HEADERS_TIMEOUT','UND_ERR_BODY_TIMEOUT',
]);
export function fixedRequestErrorCode(error:unknown):string|undefined {
  if(!(error instanceof Error))return;
  // fetch can wrap the transport error. Read only the code on either error,
  // never stringify the cause (it may include private socket metadata).
  let unrecognized=false;
  for(const candidate of [error,error.cause]){
    const code=candidate instanceof Error?(candidate as NodeJS.ErrnoException).code:undefined;
    if(typeof code!=='string')continue;
    if(requestErrorCodes.has(code))return code;
    unrecognized=true;
  }
  return unrecognized?'unrecognized-code':undefined;
}

type RequestIdentity={service:number;id:string};
type SocketUse={socketId:number;reused:boolean;socketIdleMs?:number;previous?:RequestIdentity};
type ClientTrace={identity:RequestIdentity;sendCount:number;lastSend?:SocketUse};
const clientContext=new AsyncLocalStorage<ClientTrace>();
const clientRequests=new WeakMap<object,{trace:ClientTrace;socket?:ClientSocket}>();
type ClientSocket={id:number;previous?:RequestIdentity;idleSince?:number};
// Global fetch pools by origin, not by service lifetime. Keep socket identity
// across harness instances without retaining sockets or publishing endpoints.
const clientSockets=new WeakMap<Socket,ClientSocket>();
let serviceSequence=0,clientSocketSequence=0;
channel('undici:request:create').subscribe(event=>{
  const trace=clientContext.getStore();
  if(trace)clientRequests.set((event as {request:object}).request,{trace});
});
channel('undici:client:sendHeaders').subscribe(event=>{
  const {request,socket}=event as {request:object;socket:Socket};
  const current=clientRequests.get(request);
  if(!current)return;
  let state=clientSockets.get(socket);
  if(!state){state={id:++clientSocketSequence};clientSockets.set(socket,state);}
  const {trace}=current,previous=state.previous;
  trace.sendCount++;
  trace.lastSend={socketId:state.id,reused:previous!==undefined,previous,
    socketIdleMs:state.idleSince===undefined?undefined:Math.round(performance.now()-state.idleSince)};
  state.previous=trace.identity;state.idleSince=undefined;current.socket=state;
});
// Undici has finished parsing the full response. Do not measure from the
// harness's observer callback or from the last response on a different socket.
channel('undici:request:trailers').subscribe(event=>{
  const {trace,socket}=clientRequests.get((event as {request:object}).request)??{};
  if(socket&&socket.previous===trace?.identity)socket.idleSince=performance.now();
});

/** Authenticated real HTTP; independent preload IPC is correlated by request ID,
 * not response order. In particular a health reply cannot consume step counts.
 * `queries` counts every child-process launch the service makes: it must be 0. */
export async function nativeService(env:NodeJS.ProcessEnv,observe:(value:Observation)=>void,entry='build/service/main.js'){
  const service=++serviceSequence;
  const reserve=createServer();reserve.listen(0,'127.0.0.1');await once(reserve,'listening');
  const port=(reserve.address() as {port:number}).port;await new Promise<void>(r=>reserve.close(()=>r()));
  const started=performance.now();
  const recorder=exitRecorder(env);
  const child=spawn(process.execPath,[...recorder.args,'--import',pathToFileURL(path.resolve('tests/fixtures/windows-service-observer.mjs')).href,path.resolve(entry)],{
    env:{...env,OPENCHAMBER_SERVICE_PORT:String(port),OPENCHAMBER_SERVICE_TOKEN:'fixture-only'},stdio:['ignore','ignore','pipe','ipc'],windowsHide:true});
  recorder.watch(child);
  type Message={kind:string;id?:string;[key:string]:any};
  const queued=new Map<string,Message>(),waiters=new Map<string,{resolve:(m:Message)=>void;reject:(e:Error)=>void;timer:ReturnType<typeof setTimeout>}>();
  const key=(kind:string,id='')=>`${kind}:${id}`;
  child.on('message',(m:Message)=>{const k=key(m.kind,m.id),w=waiters.get(k);if(w){clearTimeout(w.timer);waiters.delete(k);w.resolve(m);}else queued.set(k,m);});
  child.on('exit',()=>{for(const w of waiters.values()){clearTimeout(w.timer);w.reject(new NativeHarnessError('native-service-exited'));}waiters.clear();});
  function message(kind:string,id='',ms=25000){
    const k=key(kind,id),ready=queued.get(k);if(ready){queued.delete(k);return Promise.resolve(ready);}
    return new Promise<Message>((resolve,reject)=>{const timer=setTimeout(()=>{waiters.delete(k);reject(new NativeHarnessError('native-observer-timeout'));},ms);waiters.set(k,{resolve,reject,timer});});
  }
  function cancel(kind:string,id:string){const k=key(kind,id),w=waiters.get(k);if(w){clearTimeout(w.timer);waiters.delete(k);}}
  async function serverTransport(id:string,previous?:RequestIdentity){
    if(!child.connected)return {missing:'disconnected'};
    const pending=message('transport-snapshot',id,2000);
    try{
      child.send({kind:'transport-snapshot',id,previousId:previous?.service===service?previous.id:undefined},()=>{});
      const {current,previous:prior,newestSocket}=await pending;
      return {current,previous:prior,newestSocket};
    }catch{return {missing:child.connected?'snapshot-timeout':'disconnected'};}
    finally{cancel('transport-snapshot',id);}
  }
  let sequence=0,previousFinishedAt:number|undefined,traced=false;
  // Require a fixture-owned phase, not a fallback to the URL (which may carry IDs).
  async function request(route:string,body:unknown,phase:string,options:{limitMs?:number;expectedStatus?:number;maxSpawns?:number}={}):Promise<{status:number;value:any;counts:Counts;id:string;waitForWorkerExit:()=>Promise<Message>}>{
    const id=String(++sequence),begin=performance.now(),limit=options.limitMs??8000;
    const client:ClientTrace={identity:{service,id},sendCount:0};
    const observed=message('request',id);
    void observed.catch(()=>{}); // IPC may fail before the HTTP response arrives.
    let checkpoint:RequestCheckpoint='http',status:number|undefined;
    const fetchStartedAt=performance.now();
    const idleMs=previousFinishedAt===undefined?undefined:Math.round(fetchStartedAt-previousFinishedAt);
    try{
      const response=await clientContext.run(client,()=>fetch(`http://127.0.0.1:${port}${route}`,{method:body===undefined?'GET':'POST',headers:{authorization:'Bearer fixture-only','content-type':'application/json','x-native-request':id},
        ...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(25000)}));
      status=response.status;checkpoint='response-json';
      const value=await response.json();
      checkpoint='observer-ipc';
      const observation=await observed;
      const result={status,value,counts:{queries:observation.queries,legacyReads:observation.legacyReads,workers:observation.workers,elapsedMs:Math.round(performance.now()-begin)} as Counts};
      checkpoint='observer-callback';
      observe({...result,phase}); // Trace BEFORE assertions, also on refusals.
      checkpoint='assertions';
      assert.ok(result.counts.elapsedMs<=limit,`${phase}: request exceeded ${limit}ms`);
      assert.ok(result.counts.queries<=(options.maxSpawns??0),`${phase}: the service started a process`);
      if(result.value.accounting)assert.equal(result.counts.queries,result.value.accounting.securitySpawns,`${phase}: independent/engine launch counts disagree`);
      if(options.expectedStatus!==undefined)assert.equal(result.status,options.expectedStatus,`${phase}: unexpected HTTP status`);
      return {...result,id,waitForWorkerExit:async()=>{
        const exited=await message('worker-exit',id);
        assert.equal(exited.queries,result.counts.queries,`${phase}: late worker started a process`);
        return exited;
      }};
    }catch(error){
      const elapsedMs=Math.round(performance.now()-fetchStartedAt);
      const childExited=child.exitCode!==null||child.signalCode!==null;
      const harnessCode=nativeHarnessCode(error);
      const requestErrorCode=checkpoint==='http'||checkpoint==='response-json'?fixedRequestErrorCode(error):undefined;
      const transport=checkpoint==='http'||checkpoint==='response-json'
        ? {service,id,sendCount:client.sendCount,client:client.lastSend,server:await serverTransport(id,client.lastSend?.previous)}
        : undefined;
      // A closed channel means the service is ending: record how, before stop().
      const ended=child.connected?undefined:await recorder.collect(child);
      traced=true;
      // This also reaches the artifact collector when no normal observation did.
      console.log('WINDOWS_MIGRATION_TRACE '+JSON.stringify({trace:'harness-failure',request:phase,checkpoint,status,harnessCode,requestErrorCode,elapsedMs,idleMs,childExited,transport,ended}));
      throw new NativeHarnessError(harnessCode);
    }finally{cancel('request',id);previousFinishedAt=performance.now();}
  }
  async function stop(){
    if(child.exitCode===null&&child.signalCode===null){const exit=once(child,'exit');child.kill();const timer=setTimeout(()=>child.kill('SIGKILL'),3000);try{await exit;}finally{clearTimeout(timer);}}
    for(const w of waiters.values())clearTimeout(w.timer);waiters.clear();recorder.remove();
  }
  try{
    await message('listening','',START_MS);const before=await message('before-listen');
    assert.equal(before.queries,0);assert.equal(before.legacyReads,0);
    const health=await request('/health',undefined,'first-health',{limitMs:HEALTH_MS,maxSpawns:0,expectedStatus:200});
    assert.equal(health.value.state,'starting');assert.equal(health.value.ready,false);assert.equal(health.value.sqlite,false);
    assert.equal(health.value.managedMigrationSteps,1);assert.equal(health.counts.legacyReads,0);
    assert.ok(performance.now()-started<START_MS,'child handshake exceeded startup budget');
    return {request,stop};
  }catch(error){
    if(!traced&&!child.connected)console.log('WINDOWS_MIGRATION_TRACE '+JSON.stringify({trace:'harness-failure',request:'startup',checkpoint:'startup',harnessCode:nativeHarnessCode(error),ended:await recorder.collect(child)}));
    await stop();throw new NativeHarnessError(nativeHarnessCode(error));}
}
