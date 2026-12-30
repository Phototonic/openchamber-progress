import { Plugin, Skill } from '@opencode/plugin';
import type { SessionHooks } from '@opencode/plugin/effect/session';
import { fileURLToPath } from 'node:url';
import { readFileSync, lstatSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import path from 'node:path';
import { readBinding, verifyStore, type Binding } from '../shared/binding.ts';
import { readManagedBinding, managedSourceRoots } from '../shared/managed-binding.ts';
import { transientReadError } from '../shared/platform.ts';
import { RELEASE } from '../shared/release.ts';
import { Store, storageError, canonical } from '../shared/store.ts';
import { parseReportRequest, REPORT_SCHEMA, ProgressError, requireProgress as need, type Actor, type DocumentRef } from '../shared/progress.ts';
import { captureDocument } from './document.ts';
import { ProgressStatus } from './status.ts';
import { activationFingerprint } from '../shared/activation.ts';
import { registerActivation } from './activation.ts';
import { COORDINATION, COORDINATION_SKILL, REPORT_DESCRIPTION, REPORTING, REPORTING_SKILL } from './guidance.ts';
import { registerDelegation, PARALLEL_DELEGATION_HINT } from './delegation.ts';
import { PendingDelegationError } from '../shared/subagent-runs.ts';
import { sessionIdentity } from './identity.ts';

export default Plugin.define({ id:'agent-progress', setup: ctx => setupCompanion(ctx, () => {
  const b=readManagedBinding();
  // Presence is grounds to refuse competing authority, never permission to remove.
  if(b)need(!lstatSync(path.join(b.source.configRoot,'plugins/agent-progress'),{throwIfNoEntry:false}),'binding');
  return b;
}, true) });

/** Explicit legacy loader dependency, never a managed discovery fallback. */
export function setupLegacy(ctx: Plugin.Context, file: string) {
  return setupCompanion(ctx, () => {
    const b=readBinding(file), roots=managedSourceRoots();
    need(roots.configRoot===b.source.configRoot&&roots.dataRoot===b.source.dataRoot,'binding');return b;
  }, false);
}

/** After a locked Store kept the companion from starting, context boundaries wait this long before one of them tries again. */
const START_RETRY_MS=5000;

async function setupCompanion(ctx: Plugin.Context, read: () => Binding | undefined, managed: boolean) {
  let b: Binding, store: Store | undefined, active=false, retired=false;
  const abort=new AbortController();
  let starting: Promise<boolean> | undefined;
  let deactivate: (() => Promise<void>) | undefined;
  let delegation: Awaited<ReturnType<typeof registerDelegation>> | undefined;
  let firstContext: ((event:SessionHooks['context'])=>Promise<void>) | undefined;
  let skill: {dispose():Promise<void>} | undefined;
  let retryAt=0;
  let dormant: {dispose():Promise<void>} | undefined;
  function alive() { return !retired&&!abort.signal.aborted; }
  function guard() {
    need(alive()&&active&&store,'storage');
    try { need(canonical(read())===canonical(b),'binding'); }
    catch(e) {
      // A read the system refused proves nothing either way: refuse this call only.
      // Everything else read the binding and found it changed, removed or invalid.
      if(transientReadError(e))throw new ProgressError('busy');
      retired=true;abort.abort();void cleanup();throw e;
    }
  }
  function authorized() { try{guard();return true;}catch{return false;} }
  async function readDetail(current: Store, source: string, plan: string, page: number) {
    // Allow two existing 1-second SQLite waits plus room to yield, without
    // restarting the deadline or retrying any other part of the executor.
    const deadline = performance.now() + 2_250;
    const pause = 25;
    try { return current.detail(source, plan, page, page === 0); }
    catch (error) {
      if (!(error instanceof ProgressError) || error.code !== 'busy' || deadline - performance.now() <= pause) throw error;
      try { await delay(pause, undefined, { signal: abort.signal }); }
      catch { throw error; } // Retirement must not leave a queued retry.
      guard();
      if (deadline - performance.now() < 1_000) throw error;
      const result = current.detail(source, plan, page, page === 0);
      if (performance.now() >= deadline) throw error;
      return result;
    }
  }
  async function cleanup(keepDormant=false) {
    // The skill goes only before a later start adds it again; a retired companion leaves it to the host.
    const pending=[delegation?.dispose(),deactivate?.(),...(keepDormant?[skill?.dispose()]:[dormant?.dispose()])];
    delegation=undefined;deactivate=undefined;skill=undefined;firstContext=undefined;if(!keepDormant)dormant=undefined;
    try { await Promise.allSettled(pending); } finally { const opened=store;store=undefined;try{opened?.close();}catch{/* preserve primary diagnostic */} }
  }
  async function initialize() {
    need(alive(),'storage');
    if(active){guard();return true;}
    if(starting)return starting;
    starting=(async()=>{
      const selected=read();if(!selected)return false;
      b=selected;
      // A lock says nothing about the Store, and neither does a failure to open it: too many open files, an unmounted
      // folder. The companion stays dormant, and the next report or a later context boundary tries again, each once and
      // within the ordinary SQLite wait. No timer retries.
      const locked=()=>{retryAt=performance.now()+START_RETRY_MS;return new ProgressError('busy');};
      try{store=new Store(b.database);}catch(e){throw storageError(e).code==='busy'?locked():e;}
      try {
        verifyStore(store,b);store.bindReads(b.source.id,b.source.verified);
        const check=()=>{need(alive(),'storage');need(canonical(read())===canonical(b),'binding');};
        const path=Skill.Info.fields.path.make(fileURLToPath(new URL('./SKILL.md',import.meta.url)));
        skill=await ctx.skill.transform(editor => {
          editor.add({ id:Skill.ID.make(COORDINATION_SKILL),name:Skill.Name.make('Agent progress: coordination'),description:'Agent Progress only: load before op=delegate, link, stage, commit, bind, relate or handoff, or reopening a plan.',path,content:COORDINATION });
          editor.add({ id:Skill.ID.make(REPORTING_SKILL),name:Skill.Name.make('Agent progress'),description:'Load before the first progress report of a plan you write, receive or coordinate, OpenSpec changes included.',path,content:REPORTING });
        });check();
        // Reuse the activation owner. Deliver its initial context even when the host
        // snapshots callbacks before this deferred registration was admitted.
        // Recurring guidance checks read only the capture control row, never plan snapshots.
        const control=store.db.prepare('SELECT enabled FROM meta WHERE singleton=1');
        deactivate=await registerActivation(ctx,b.source,()=>{try{guard();return control.get()?.enabled===1;}catch{return undefined;/* unknown is not off */}},{
          storeId:b.storeId,read:request=>store!.resumePlans(request),
          refusals:sessionID=>store!.delegationRefusals(b.source.id,sessionID),
          identity:(sessionID,alive,signal)=>identity(sessionID,'unknown',{alive,signal}),
        },callback=>{firstContext=callback;});check();
        delegation=await registerDelegation(ctx,{store,sourceId:b.source.id,
          alive:authorized,
          identity:(sessionID,observing,signal)=>sessionIdentity(ctx,b.source,sessionID,'unknown',{alive:()=>authorized()&&observing(),signal,sameScope:true}),
        });check();
        store.observeLoaded(b.source.id,b.installId,activationFingerprint({...b,version:managed?RELEASE:b.version},readFileSync(fileURLToPath(import.meta.url)),readFileSync(new URL('./SKILL.md',import.meta.url))));
        active=true;return true;
      } catch(e) {
        // Locked after the registration began: undo this attempt. Any other failure here is final.
        if(alive()&&storageError(e).code==='busy'){await cleanup(true);throw locked();}
        retired=true;abort.abort();await cleanup();throw e;
      }
    })();
    try{return await starting;}finally{starting=undefined;}
  }
  async function identity(sessionID: Parameters<typeof ctx.session.get>[0]['sessionID'], agent: string, guard?: { alive(): boolean; signal: AbortSignal }): Promise<Actor> {
    return sessionIdentity(ctx,b.source,sessionID,agent,guard??{alive,signal:abort.signal});
  }
  try {
  // The only dormant hook is boundary-driven; it creates no state and polls nothing.
  dormant=await ctx.session.hook('context',async event=>{
    if(active||!alive()||performance.now()<retryAt)return;
    try{if(await initialize())await firstContext?.(event);}catch{/* fixed report failures; no verified guidance */}
  });
  await ctx.tool.transform(editor => {
    editor.namespace({name:'agent_progress',description:'Deliberate plan progress; never inferred from activity.'});
    editor.add({ name:'report',description:REPORT_DESCRIPTION,input:REPORT_SCHEMA,options:{namespace:'agent_progress',codemode:false},
      execute: async (value,caller) => {
        try {
            const r = parseReportRequest(value);need(await initialize(),'binding');guard();
            const current=store!;
            // Reportability is checked before each permission request and after it resolves, before any bytes are read, so an observed archive stops the next prompt and the read. captureDocument turns any authorize error into `denied`, so a Store refusal is kept aside and rethrown: `denied` stays for permission and file failures only. An archive committing after the last check can still allow one read of the user's own document; the write is refused.
            const captureReport=async(reference:string,directory:string,sourceId:string,plan:string,handoff:boolean,previous?:DocumentRef)=>{
              let refusal:unknown;
              const check=()=>{try{current.assertReportable(sourceId,plan,handoff);}catch(e){refusal=e;throw e;}};
              const captured=await captureDocument(reference,directory,async resource=>{
                check();
                await ctx.permission.assert({sessionID:caller.sessionID,agent:caller.agent,source:{type:'tool',messageID:caller.messageID,id:caller.id},action:'read',resources:[resource]});
                check();
              },previous);
              if(refusal)throw refusal;
              return captured;
            };
            const observedAt=Date.now(),observedEpoch=r.op==='handoff'?delegation!.currentEpoch():undefined; const actor = await identity(caller.sessionID,caller.agent);guard();
           if(r.op==='handoff') {
               // Explicit reporting follows verified native parentage across worktrees
               // and projects. Same-scope proof remains required for automatic binding.
               const child=actor;
              const previous=r.taskUpdate?current.get(child.sourceId,r.taskUpdate.plan):undefined;
              const reference=previous?.document.path;
              if(reference)current.assertReportable(child.sourceId,r.taskUpdate!.plan,true);
              const captured=reference?await captureReport(reference,child.directory,child.sourceId,r.taskUpdate!.plan,true,{...previous!.document,canonicalPath:previous!.boundCanonicalPath}):undefined;
              guard();
              return {content:JSON.stringify(current.handoff(r,child,observedAt,observedEpoch,captured))};
           }
          if (r.op === 'read') {
            const view=await readDetail(current,actor.sourceId,r.plan,r.page??0);
            guard();
            return {content:JSON.stringify(r.page===undefined?{plan:r.plan,rev:view.plan.revision,structuralRev:view.plan.structuralRevision,lifecycle:view.plan.lifecycle,counts:view.plan.counts,documentState:view.plan.document.state,detailPageSize:20}:view)};
          }
          if (r.op === 'delegate') {
            need(delegation,'binding');
            return {content:JSON.stringify(delegation.declare(r,actor))};
          }
          if (r.op === 'relate') {
            let child: Actor | undefined;
            if (r.action === 'set' && r.relation?.kind === 'child-plan') {
              const targetOwner = current.get(actor.sourceId,r.relation.plan)?.sessionId;
              if (targetOwner && targetOwner !== actor.sessionId) {
                // The Store checks the exact current owner again inside the edit
                // transaction. A failed observation must not break a saved replay.
                try { child = await identity(targetOwner as typeof caller.sessionID,'unknown'); } catch { /* unverified */ }
              }
            }
            guard();
            return {content:JSON.stringify(current.apply(r,actor,undefined,child))};
          }
           const previous = current.get(actor.sourceId,r.plan);
          let child: Actor | undefined;
          const childID = r.child ?? r.attributed;
          if (childID) { try { child = await identity(childID as typeof caller.sessionID,'unknown'); } catch { throw new ProgressError('assignment'); } }
          const reference = r.source ?? previous?.document.path;
          if (reference && r.op !== 'stage') current.assertReportable(actor.sourceId,r.plan);
          const capture = reference && r.op !== 'stage' ? await captureReport(reference,actor.directory,actor.sourceId,r.plan,false,r.op === 'bind' || r.op === 'start' ? undefined : previous ? {...previous.document,canonicalPath:previous.boundCanonicalPath} : undefined) : undefined;
           guard();
           need(current.list({limit:1}).captureEnabled,'disabled');
           const receipt = current.apply(r,actor,capture,child);
          return {content:JSON.stringify(receipt)};
        } catch (e) {
          const error = e instanceof ProgressError ? e : storageError(e);
          return {content:JSON.stringify({error:error.code,...(error.revision !== undefined ? {rev:error.revision} : {}),...(error.code === 'invalid' && error.hint ? {hint:error.hint} : {}),...(e instanceof PendingDelegationError?{hint:PARALLEL_DELEGATION_HINT}:{})})};
        }
      },
    });
  });
   await ctx.rpc.register(ProgressStatus,{inspect:async()=>{guard();const tool=(await ctx.tool.list()).find(t=>t.id==='agent_progress_report');guard();return{protocolVersion:2,version:managed?RELEASE:b.version,storeId:b.storeId,sourceId:b.source.id,captureEnabled:store!.list({limit:1}).captureEnabled,toolAvailable:!!tool,codemodeDisabled:tool?.options?.codemode===false};}});
   try{await initialize();}catch(e){if(!alive()||!(e instanceof ProgressError)||e.code!=='busy')throw e;}
   return async () => { retired=true;abort.abort();const cleaning=cleanup();await starting?.catch(()=>{});await cleaning;await cleanup(); };
  } catch(error) {
    // No disposer is returned when setup rejects. Never strand the opened store,
    // and do not let a secondary close failure replace the setup diagnostic.
     retired=true;abort.abort();await cleanup();
    throw error;
  }
}

