import type { Plugin } from '@opencode/plugin';
import { randomUUID } from 'node:crypto';
import { setImmediate as nextTurn } from 'node:timers/promises';
import { Store } from '../shared/store.ts';
import { identifier, ProgressError, type Actor } from '../shared/progress.ts';
import { RUN_LIMITS, safeErrorType, type DispatchKey, type ExecutionObservation, type HistoricalSession, type RecoveryJob } from '../shared/subagent-runs.ts';

const integerTime=(v:unknown):v is number=>Number.isSafeInteger(v)&&Number(v)>=0;
/** The Store was locked: our own write did not happen, which says nothing about host events. */
const contended=(e:unknown)=>e instanceof ProgressError&&e.code==='busy';
/** Recovered sessions written under one lock, then the host's event loop gets a turn. */
const PUBLISH_BATCH=25;
/** Calls that may wait for one of the two host reads. One message can dispatch many sub-agents, and all of them may return at once. */
const IDENTITY_WAITERS=32,IDENTITY_MS=1000;
const object=(v:unknown):v is Record<string,any>=>!!v&&typeof v==='object'&&!Array.isArray(v);
/** Passive projection on the existing delegation hook/event owner. No result text is parsed. */
export function createRunCapture(ctx:Plugin.Context,options:{store:Store;sourceId:string;identity(id:string,alive:()=>boolean,signal:AbortSignal):Promise<Actor>;now?:()=>number;alive?:()=>boolean}) {
  const {store,sourceId}=options;store.installSubagentRuns();
  const now=options.now??Date.now,abort=new AbortController();let disposed=false,draining=false;
  let epoch=store.beginRunObservation(),generation=store.runControl().generation;
  const lookups=new Set<Promise<void>>();
  let producer=randomUUID();
  const physicalRecoveryRoots=new Set<string>();
  const waiting:Array<()=>void>=[];
  let physicalReads=0,lastRecoveryPosition=0;
  const deadlineExpired=Error('capture-deadline');
  const active=()=>!disposed&&!abort.signal.aborted&&options.alive?.()!==false;
  const key=(e:any):DispatchKey=>({source:sourceId,parent:e.sessionID,message:e.messageID,call:e.id});
  const valid=(e:any)=>['subagent','task'].includes(e.tool)&&[e.sessionID,e.messageID,e.id].every(identifier);
  // Failure is fixed metadata only; observation must never abort a native tool.
  const observationStarted=()=>{epoch=store.beginRunObservation();generation=store.runControl().generation;producer=randomUUID();};
  // An event this owner could not record. Kept until the loss itself is durable,
  // so a lock or an unverified binding can delay the disclosure but not drop it.
  let missed=false;
  const recordLoss=()=>{store.runCaptureUnavailable();epoch=store.runObservationEpoch();producer=randomUUID();missed=false;};
  const currentEpoch=()=>{if(missed)recordLoss();if(store.runControl().generation!==generation||store.runObservationInterrupted(epoch))observationStarted();return epoch;};
  const unavailable=()=>{if(disposed||abort.signal.aborted)return;missed=true;if(!active())return;try{recordLoss();}catch{}};
  // A claimed recovery job must end even when its last write met a lock.
  let unfinished:{job:RecoveryJob;state:'complete'|'partial'|'failed'}|undefined;
  const claim=(root:string,requestId:string)=>{const job=store.claimRunRecovery(sourceId,root,requestId);if(job)unfinished={job,state:'failed'};return job;};
  const settle=(state=unfinished?.state)=>{
    if(!unfinished||!state)return;
    unfinished.state=state;store.finishRunRecovery(unfinished.job,state);unfinished=undefined;
  };
  async function nativeRead<T>(read:(signal:AbortSignal)=>Promise<T>,timeoutMs:number) {
    if(physicalReads>=2)throw Error('capture-unavailable');
    const controller=new AbortController(),signal=AbortSignal.any([controller.signal,abort.signal]);
    physicalReads++;
    // A host may ignore cancellation. Keep the physical slot until its promise settles.
    const pending=(async()=>read(signal))().finally(()=>{physicalReads--;waiting.shift()?.();});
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
  /** Waits its turn for a free read; the wait and the read share one deadline, so a hung host delays a call no longer than before. */
  async function identity(id:string) {
    const deadline=performance.now()+IDENTITY_MS;
    while(physicalReads>=2){
      const left=deadline-performance.now();
      if(left<=0||waiting.length>=IDENTITY_WAITERS)throw deadlineExpired;
      await new Promise<void>(resolve=>{
        const wake=()=>{clearTimeout(timer);const at=waiting.indexOf(wake);if(at>=0)waiting.splice(at,1);resolve();};
        const timer=setTimeout(wake,Math.ceil(left));timer.unref();waiting.push(wake);
      });
      if(!active())throw Error('capture-unavailable');
    }
    return nativeRead(signal=>options.identity(id,()=>active()&&!signal.aborted,signal),Math.max(1,deadline-performance.now()));
  }
  async function before(e:any) {
    if(!valid(e))return;if(!active()){unavailable();return;}
    try{
      const c=store.runControl();if(!c.enabled)return;
      const at=now(),observedEpoch=currentEpoch();const actor=await identity(e.sessionID);if(!active())throw Error('capture-unavailable');if(store.runControl().generation!==c.generation)return;
      if(actor.directory!==ctx.location.directory||!actor.ancestry)return;
      store.beforeRun(key(e),actor,e.tool,e.input,at,observedEpoch);
    }catch{unavailable();}
  }
  async function resolveAfter(e:any) {
    try{
      const c=store.runControl();if(!c.enabled)return;
      const output=e.status==='completed'&&object(e.result?.output)?e.result.output:undefined;
      if(e.tool!=='subagent'||!identifier(output?.sessionID)||!['running','completed'].includes(output?.status)){
        store.afterRun(key(e),c.generation,undefined,e.status==='error'?'failed-unconfirmed':'unconfirmed');return;
      }
      const child=await identity(output.sessionID);
      if(!active()||child.directory!==ctx.location.directory)throw Error('capture-unavailable');
      store.afterRun(key(e),c.generation,child,'returned');
    }catch{if(active())try{store.afterRun(key(e),store.runControl().generation,undefined,'unconfirmed');}catch{}unavailable();}
  }
  function after(e:any) {
    if(!valid(e))return;if(!active()){unavailable();return;}
    if(lookups.size>=IDENTITY_WAITERS){
      // Declining identity work still closes this admitted call and consumes any
      // reserved intent in the Store's transaction; it must not strand authority.
      try{store.afterRun(key(e),store.runControl().generation,undefined,'unconfirmed');}catch{}
      unavailable();return;
    }
    const job=resolveAfter(e);lookups.add(job);void job.finally(()=>lookups.delete(job));
  }
  function event(e:any) {
    // The host streams every message part here. Type and shape are free to check;
    // authority reads the binding, so only an event that would be recorded pays it.
    if(e.type==='session.tool.failed') {
      const d=e.data;if(!object(d)||![d.sessionID,d.assistantMessageID,d.id].every(identifier)||e.location!==undefined&&e.location?.directory!==ctx.location.directory)return;
      if(!active()){unavailable();return;}
      try{store.afterRun({source:sourceId,parent:d.sessionID,message:d.assistantMessageID,call:d.id},store.runControl().generation,undefined,'failed-unconfirmed');}catch{unavailable();}return;
    }
    if(!e.type?.startsWith('session.execution.'))return;
    const d=e.data,state=e.type.slice('session.execution.'.length);
    // Native 2.2.2 omits the optional event location. Such metadata is only a
    // candidate until after-hook/child-handoff identity proves native lineage.
    if(!['started','succeeded','failed','interrupted'].includes(state)||!object(d)||!identifier(d.sessionID)||!identifier(e.id)||!Number.isSafeInteger(e.created)||e.created<0||!Number.isSafeInteger(e.durable?.seq)||e.durable.seq<0||e.durable.aggregateID!==d.sessionID||e.location!==undefined&&e.location?.directory!==ctx.location.directory)return;
    const observation:ExecutionObservation={source:sourceId,child:d.sessionID,id:e.id,sequence:e.durable.seq,at:e.created,state:state==='started'?'running':state,errorType:state==='failed'?safeErrorType(d.error?.type):null,interruptionReason:state==='interrupted'&&['user','shutdown','superseded','inactivity'].includes(d.reason)?d.reason:state==='interrupted'?'unknown':null};
    if(!active()){unavailable();return;}
    try{epoch=store.observeExecution(observation,currentEpoch());}catch{unavailable();}
  }
  async function drain() {
    if(!active())return;
    if(missed)unavailable();
    // Maintenance reads and writes only this owner's queue. A lock here missed no
    // host event, so the next tick tries again and running work stays observed.
    try{store.maintainRunRecovery(sourceId,ctx.location.directory,producer);}catch(error){if(!contended(error))unavailable();return;}
    if(draining)return;draining=true;
    try{
      settle();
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
        if(claim(root,requestId))settle(error===deadlineExpired?'partial':'failed');
        return;
      }
      if(!active()||nativeRoot.id!==root||nativeRoot.location.directory!==ctx.location.directory)return;
      const job=claim(root,requestId);if(!job)return;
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
            const admitted:HistoricalSession[]=[];
            for(const s of page.data){
              if(!identifier(s?.id)||s.parentID!==parent.id||s.location?.directory!==ctx.location.directory||s.projectID!==nativeRoot.projectID){incomplete=true;continue;}
              if(seen.has(s.id))continue;
              const t=s.time;
              if(parent.depth>=RUN_LIMITS.depth||seen.size>=RUN_LIMITS.total||!integerTime(t?.created)||!integerTime(t.updated)){incomplete=true;continue;}
              // An attempt budget can interrupt the page. Its next visit skips
              // published identities before counting the newly admitted tail.
              if(discovered>=RUN_LIMITS.traversal){paused=true;break;}
              seen.add(s.id);discovered++;
              admitted.push({id:s.id,parent:parent.id,agent:s.agent??null,title:s.title??null,createdAt:t.created,updatedAt:t.updated,idleAt:integerTime(t.idle)?t.idle:null,outcome:['succeeded','failed','interrupted'].includes(String(s.outcome))?s.outcome as HistoricalSession['outcome']:null});
            }
            // Continuation work is saved only after every admitted session is
            // published, so stopping between batches leaves the rest to a retry.
            for(let i=0;i<admitted.length;i+=PUBLISH_BATCH){
              const batch=admitted.slice(i,i+PUBLISH_BATCH);
              if(!store.publishRunHistory(job,batch,active))return;
              for(const s of batch)queue.push({id:s.id,depth:parent.depth+1});
              await nextTurn();
              if(disposed||abort.signal.aborted)return;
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
            settle('partial');
          }else settle('complete');
        }
      }catch{if(active())settle();}
    }catch(error){if(!contended(error))unavailable();}finally{draining=false;}
  }
  const timer=setInterval(()=>{void drain();},3000);timer.unref();
  return {before,after,event,drain,currentEpoch,observationStarted,unavailable,settled:async()=>{await Promise.all([...lookups]);},dispose(){if(disposed)return;if(missed)unavailable();disposed=true;try{store.beginRunObservation();}catch{}abort.abort();for(const wake of waiting.splice(0))wake();clearInterval(timer);}};
}
