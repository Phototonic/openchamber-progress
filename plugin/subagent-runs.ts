import type { Plugin } from '@opencode/plugin';
import { randomUUID } from 'node:crypto';
import { Store } from '../shared/store.ts';
import { identifier, type Actor } from '../shared/progress.ts';
import { RUN_LIMITS, safeErrorType, type DispatchKey, type ExecutionObservation, type HistoricalSession } from '../shared/subagent-runs.ts';

const integerTime=(v:unknown):v is number=>Number.isSafeInteger(v)&&Number(v)>=0;
const object=(v:unknown):v is Record<string,any>=>!!v&&typeof v==='object'&&!Array.isArray(v);
/** Passive projection on the existing delegation hook/event owner. No result text is parsed. */
export function createRunCapture(ctx:Plugin.Context,options:{store:Store;sourceId:string;identity(id:string,alive:()=>boolean,signal:AbortSignal):Promise<Actor>;now?:()=>number;alive?:()=>boolean}) {
  const {store,sourceId}=options;store.installSubagentRuns();
  const now=options.now??Date.now,abort=new AbortController();let disposed=false,draining=false;
  let epoch=store.beginRunObservation(),generation=store.runControl().generation;
  const lookups=new Set<Promise<void>>();
  let producer=randomUUID();
  const physicalRecoveryRoots=new Set<string>();
  let physicalReads=0,lastRecoveryPosition=0;
  const deadlineExpired=Error('capture-deadline');
  const active=()=>!disposed&&!abort.signal.aborted&&options.alive?.()!==false;
  const key=(e:any):DispatchKey=>({source:sourceId,parent:e.sessionID,message:e.messageID,call:e.id});
  const valid=(e:any)=>['subagent','task'].includes(e.tool)&&[e.sessionID,e.messageID,e.id].every(identifier);
  // Failure is fixed metadata only; observation must never abort a native tool.
  const observationStarted=()=>{epoch=store.beginRunObservation();generation=store.runControl().generation;producer=randomUUID();};
  const currentEpoch=()=>{if(store.runControl().generation!==generation||store.runObservationInterrupted(epoch))observationStarted();return epoch;};
  const unavailable=()=>{if(!active())return;try{store.runCaptureUnavailable();epoch=store.runObservationEpoch();producer=randomUUID();}catch{}};
  async function nativeRead<T>(read:(signal:AbortSignal)=>Promise<T>,timeoutMs:number) {
    if(physicalReads>=2)throw Error('capture-unavailable');
    const controller=new AbortController(),signal=AbortSignal.any([controller.signal,abort.signal]);
    physicalReads++;
    // A host may ignore cancellation. Keep the physical slot until its promise settles.
    const pending=(async()=>read(signal))().finally(()=>{physicalReads--;});
    let cancel:()=>void=()=>{};
    const cancelled=new Promise<never>((_,reject)=>{
      cancel=()=>reject(signal.reason);
      signal.addEventListener('abort',cancel,{once:true});
      if(signal.aborted)cancel();
    });
    const timeout=setTimeout(()=>controller.abort(deadlineExpired),Math.ceil(timeoutMs));
    timeout.unref();
    try{return await Promise.race([pending,cancelled]);}
    finally{
      clearTimeout(timeout);
      signal.removeEventListener('abort',cancel);
      controller.abort();
    }
  }
  function recoveryRead<T>(root:string,read:(signal:AbortSignal)=>Promise<T>,timeoutMs:number) {
    return nativeRead(async signal=>{
      physicalRecoveryRoots.add(root);
      try{return await read(signal);}
      finally{physicalRecoveryRoots.delete(root);}
    },timeoutMs);
  }
  function identity(id:string) {
    return nativeRead(signal=>options.identity(id,()=>active()&&!signal.aborted,signal),1000);
  }
  async function before(e:any) {
    if(!valid(e)||!active())return;
    try{
      const c=store.runControl();if(!c.enabled)return;
      const at=now(),observedEpoch=currentEpoch();const actor=await identity(e.sessionID);if(!active()||store.runControl().generation!==c.generation)return;
      if(actor.directory!==ctx.location.directory||!actor.ancestry)return;
      store.beforeRun(key(e),actor,e.tool,e.input,at,observedEpoch);
    }catch{unavailable();}
  }
  async function resolveAfter(e:any) {
    if(!valid(e)||!active())return;
    try{
      const c=store.runControl();if(!c.enabled)return;
      const output=e.status==='completed'&&object(e.result?.output)?e.result.output:undefined;
      if(e.tool!=='subagent'||!identifier(output?.sessionID)||!['running','completed'].includes(output?.status)){
        store.afterRun(key(e),c.generation,undefined,e.status==='error'?'failed-unconfirmed':'unconfirmed');return;
      }
      const child=await identity(output.sessionID);
      if(!active())return;if(child.directory!==ctx.location.directory)throw Error('capture-unavailable');
      store.afterRun(key(e),c.generation,child,'returned');
    }catch{if(!active())return;try{store.afterRun(key(e),store.runControl().generation,undefined,'unconfirmed');}catch{}unavailable();}
  }
  function after(e:any) {
    if(!valid(e)||!active())return;
    if(lookups.size>=2){
      // Declining identity work still closes this admitted call and consumes any
      // reserved intent in the Store's transaction; it must not strand authority.
      try{store.afterRun(key(e),store.runControl().generation,undefined,'unconfirmed');}catch{}
      unavailable();return;
    }
    const job=resolveAfter(e);lookups.add(job);void job.finally(()=>lookups.delete(job));
  }
  function event(e:any) {
    if(!active())return;
    if(e.type==='session.tool.failed') {
      const d=e.data;if(!object(d)||![d.sessionID,d.assistantMessageID,d.id].every(identifier)||e.location!==undefined&&e.location?.directory!==ctx.location.directory)return;
      try{store.afterRun({source:sourceId,parent:d.sessionID,message:d.assistantMessageID,call:d.id},store.runControl().generation,undefined,'failed-unconfirmed');}catch{unavailable();}return;
    }
    if(!e.type?.startsWith('session.execution.'))return;
    const d=e.data,state=e.type.slice('session.execution.'.length);
    // Native 2.2.2 omits the optional event location. Such metadata is only a
    // candidate until after-hook/child-handoff identity proves native lineage.
    if(!['started','succeeded','failed','interrupted'].includes(state)||!object(d)||!identifier(d.sessionID)||!identifier(e.id)||!Number.isSafeInteger(e.created)||e.created<0||!Number.isSafeInteger(e.durable?.seq)||e.durable.seq<0||e.durable.aggregateID!==d.sessionID||e.location!==undefined&&e.location?.directory!==ctx.location.directory)return;
    const observation:ExecutionObservation={source:sourceId,child:d.sessionID,id:e.id,sequence:e.durable.seq,at:e.created,state:state==='started'?'running':state,errorType:state==='failed'?safeErrorType(d.error?.type):null,interruptionReason:state==='interrupted'&&['user','shutdown','superseded','inactivity'].includes(d.reason)?d.reason:state==='interrupted'?'unknown':null};
    try{epoch=store.observeExecution(observation,currentEpoch());}catch{unavailable();}
  }
  async function drain() {
    if(!active())return;
    try{store.maintainRunRecovery(sourceId,ctx.location.directory,producer);}catch{unavailable();return;}
    if(draining)return;draining=true;
    try{
      if(physicalReads>=2)return;
      const request=store.pendingRunRecoveryAt(sourceId,ctx.location.directory,lastRecoveryPosition,[...physicalRecoveryRoots]);if(!request)return;
      lastRecoveryPosition=request.position;
      const {root,requestId}=request,started=performance.now();
      const remaining=()=>RUN_LIMITS.elapsedMs-(performance.now()-started);
      // A wrong-location companion must leave the request alone.
      let nativeRoot:Awaited<ReturnType<typeof ctx.session.get>>;
      if(!active())return;
      try{nativeRoot=await recoveryRead(root,signal=>ctx.session.get({sessionID:root as any},{signal}),remaining());}
      catch(error){
        if(!active())return;
        const job=store.claimRunRecovery(sourceId,root,requestId);
        if(job)store.finishRunRecovery(job,error===deadlineExpired?'partial':'failed');
        return;
      }
      if(!active()||nativeRoot.id!==root||nativeRoot.location.directory!==ctx.location.directory)return;
      const job=store.claimRunRecovery(sourceId,root,requestId);if(!job)return;
      const alive=()=>active()&&store.runRecoveryAlive(job);
      try{
        const work=store.runRecoveryWork(job),queue=work.queue,seen=new Set(work.seen);
        let calls=1,discovered=0,paused=false,incomplete=work.incomplete??false;
        while(queue.length&&!paused&&alive()){
          const parent=queue[0]!,visitedCursors=new Set<string|undefined>();
          for(;;){
            if(!alive())return;
            const timeLeft=remaining();
            if(calls>=RUN_LIMITS.calls||timeLeft<=0||physicalReads>=2){paused=true;break;}
            const cursor=parent.cursor;
            visitedCursors.add(cursor);calls++;
            let page:Awaited<ReturnType<typeof ctx.session.list>>;
            try{page=await recoveryRead(root,signal=>ctx.session.list({parentID:parent.id,limit:50,...(cursor?{cursor}:{}),directory:ctx.location.directory},{signal}),timeLeft);}
            catch(error){if(error!==deadlineExpired)throw error;paused=true;break;}
            if(!alive())return;
            if(!Array.isArray(page?.data)||page.data.length>50){incomplete=true;break;}
            for(const s of page.data){
              if(!alive())return;
              if(!identifier(s?.id)||s.parentID!==parent.id||s.location?.directory!==ctx.location.directory||s.projectID!==nativeRoot.projectID){incomplete=true;continue;}
              if(seen.has(s.id))continue;
              const t=s.time;
              if(parent.depth>=RUN_LIMITS.depth||seen.size>=RUN_LIMITS.total||!integerTime(t?.created)||!integerTime(t.updated)){incomplete=true;continue;}
              // An attempt budget can interrupt the page. Its next visit skips
              // published identities before counting the newly admitted tail.
              if(discovered>=RUN_LIMITS.traversal){paused=true;break;}
              seen.add(s.id);discovered++;
              const projected:HistoricalSession={id:s.id,parent:parent.id,agent:s.agent??null,title:s.title??null,createdAt:t.created,updatedAt:t.updated,idleAt:integerTime(t.idle)?t.idle:null,outcome:['succeeded','failed','interrupted'].includes(String(s.outcome))?s.outcome as HistoricalSession['outcome']:null};
              store.publishRunHistory(job,projected);queue.push({id:s.id,depth:parent.depth+1});
            }
            if(paused)break;
            const next=page.cursor?.next;
            if(next==null)break;
            if(typeof next!=='string'||!next.length||Buffer.byteLength(next)>RUN_LIMITS.cursorBytes||visitedCursors.has(next)){incomplete=true;break;}
            parent.cursor=next;
          }
          if(!paused)queue.shift();
        }
        if(alive()){
          // A permanent gap cannot pin a page. Once all reachable work is
          // consumed, an explicit retry starts fresh in case the host repaired it.
          if(paused||incomplete){
            store.saveRunRecoveryWork(job,queue.length
              ?{queue,seen:[...seen],...(incomplete?{incomplete:true}:{})}
              :{queue:[{id:root,depth:0}],seen:[root]});
            store.finishRunRecovery(job,'partial');
          }else store.finishRunRecovery(job,'complete');
        }
      }catch{if(alive())store.finishRunRecovery(job,'failed');}
    }catch{unavailable();}finally{draining=false;}
  }
  const timer=setInterval(()=>{void drain();},3000);timer.unref();
  return {before,after,event,drain,currentEpoch,observationStarted,unavailable,settled:async()=>{await Promise.all([...lookups]);},dispose(){if(disposed)return;disposed=true;try{store.beginRunObservation();}catch{}abort.abort();clearInterval(timer);}};
}
