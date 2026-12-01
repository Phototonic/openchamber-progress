import type { Plugin } from '@opencode/plugin';
import type { Store } from '../shared/store.ts';
import type { Actor } from '../shared/progress.ts';
import { createRunCapture } from './subagent-runs.ts';

export const PARALLEL_DELEGATION_HINT='For parallel assignments, give each op=delegate a distinct label and disjoint tasks. Start your native subagent description with its exact [ap:LABEL] prefix (e.g. [ap:lint] Check lint); the label selects intent, not child identity. Do not mix labelled and unlabelled declarations. When labels are unsupported, do not strip the field and retry: explicitly link each verified returned child, or deliberately use the single unlabelled workflow.';

/** Durable next-dispatch authority and passive capture share one hook/event owner.
 * Call IDs, not assistant-message census or elapsed time, reserve intent. */
export async function registerDelegation(ctx:Plugin.Context,options:{store:Store;sourceId:string;identity(id:string,alive:()=>boolean,signal:AbortSignal):Promise<Actor>;now?:()=>number;alive?:()=>boolean}) {
  options.store.installDelegationControl();
  const capture=createRunCapture(ctx,{store:options.store,sourceId:options.sourceId,identity:options.identity,alive:options.alive});
  const abort=new AbortController(),registrations:Array<{dispose():Promise<void>}>=[];
  let disposed=false,events:Promise<void>|undefined;
  async function dispose(){if(disposed)return;disposed=true;capture.dispose();abort.abort();for(const r of registrations.splice(0))try{await r.dispose();}catch{}await events;}
  try {
    registrations.push(await ctx.tool.hook('execute.before',event=>{if(options.alive?.()!==false)return capture.before(event);}));
    registrations.push(await ctx.tool.hook('execute.after',event=>{if(options.alive?.()!==false)return capture.after(event);}));
    try{capture.observationStarted();const stream=ctx.event.subscribe({signal:abort.signal});
      events=(async()=>{try{for await(const event of stream){if(disposed)break;if(options.alive?.()!==false)capture.event(event);}}catch{}finally{if(!disposed)capture.unavailable();}})();
    }catch{capture.unavailable();}
    return {declare:(value:unknown,actor:Actor)=>options.store.declareDelegation(value,actor),dispose,currentEpoch:capture.currentEpoch,drainRuns:capture.drain,settledRuns:capture.settled,settled:capture.settled};
  }catch(e){await dispose();throw e;}
}
