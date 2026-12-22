/** Sub-agent run limits, wire types and request parsing. No storage access. */
import { LIVE_DELEGATION_LIMIT } from './labelled-intents.ts';
import { requireProgress as need } from './progress.ts';

export const integer=(v:unknown):v is number=>Number.isSafeInteger(v)&&Number(v)>=0;
export const obj=(v:unknown):v is Record<string,any>=>!!v&&typeof v==='object'&&!Array.isArray(v);
export const timestamp=(v:unknown):v is number=>integer(v)&&v<=8_640_000_000_000_000;
/** Sub-agent runs revision 1. Neither a run nor a claim is task-report authority. */
export const RUN_LIMITS = Object.freeze({ parent:1024, total:16384, candidates:256, candidateAdoptionMs:300000, observationEpochs:32, jobs:64, claims:256, intents:LIVE_DELEGATION_LIMIT, page:50, dtoBytes:4096, responseBytes:262144, queryBytes:16384, cursorBytes:4096, traversal:2000, depth:32, calls:64, elapsedMs:10000 });
export type RunBinding = { sourceId:string|null; verified:boolean };
type RunState = 'unknown'|'running'|'succeeded'|'failed'|'interrupted';
type RunReason = 'user'|'shutdown'|'superseded'|'inactivity'|'unknown';
export interface RunRequest { storeId:string; binding:RunBinding; source:string; root:string; plan?:string; cleanupRev?:number; view?:'useful'|'history'; cursor?:string }
export interface ReconcileRequest { storeId:string; binding:RunBinding; source:string; root:string; token?:string }
export interface DismissLossRequest { storeId:string; binding:RunBinding; source:string; root:string; observedLossSequence:number }
interface LossNotice { sequence:number; lastLossAt:number|null; dismissedThrough:number; attention:boolean }
export interface DismissLossReply {
  protocolVersion:2; schemaVersion:2; runFormat:2; storeId:string; sourceBinding:RunBinding; source:string; root:string;
  revision:number; readAt:number; capture:RunRead['capture']; acknowledgedLossSequence:number; coalesced:boolean;
}
/** JSON.parse alone silently accepts duplicate keys, including escaped spellings. */
function parseRunBody(text:string,allowed:string[]):Record<string,any> {
  let value:any;try{value=JSON.parse(text);}catch{need(false);}
  const stack:Array<Set<string>>=[];
  for(let i=0;i<text.length;i++) {
    const ch=text[i];
    if(ch==='{')stack.push(new Set());
    else if(ch==='}')stack.pop();
    else if(ch==='"') {
      const start=i++;for(;i<text.length;i++){if(text[i]==='\\'){i++;continue;}if(text[i]==='"')break;}
      let next=i+1;while(/\s/.test(text[next]??'')&&next<text.length)next++;
      if(text[next]===':'){const key=JSON.parse(text.slice(start,i+1)) as string;const keys=stack.at(-1);need(keys&&!keys.has(key));keys.add(key);}
    }
  }
  need(obj(value)&&Object.keys(value).every(k=>allowed.includes(k)));
  return value;
}
export function parseReconcileBody(text:string):ReconcileRequest {return parseRunBody(text,['storeId','binding','source','root','token']) as ReconcileRequest;}
export function parseDismissLossBody(text:string):DismissLossRequest {return parseRunBody(text,['storeId','binding','source','root','observedLossSequence']) as DismissLossRequest;}
export interface StoredRunRow {
  id:string; kind:'dispatch'|'historical-session'; source:string; parentSessionId:string; childSessionId:string|null;
  tool:'subagent'|'task'|null; agent:string|null; description:string|null;
  dispatch:{ messageId:string; callId:string; at:number }|null;
  planContext:{ plan:string; revision:number; observedAt:number }|null;
  ran:{ state:RunState; dispatchState:'pending'|'returned'|'failed-unconfirmed'|'unconfirmed'|'historical'; startedAt:number|null; endedAt:number|null; updatedAt:number; provenance:'dispatch'|'native-event'|'native-session'; eventId:string|null; sequence:number|null; errorType:string|null; interruptionReason:RunReason|null };
  claimed:{ oid:string; outcome:'done'|'partial'|'blocked'; summary:string; reportedAt:number; sessionId:string; association:'execution'|'session-only' }|null;
  accepted:{ plan:string; revision:number; items:Array<{id:string; status:'pending'|'working'|'blocked'|'done'|'skipped'}>; omittedItems:number }|null;
}
export interface RunRow extends StoredRunRow {
  /** Read-only winner across the retained root scope, before view/page filtering. */
  latestForChild:boolean;
  /** Read-only: an open run whose end was never recorded and that a later record of the same child
   * session replaces. Its stored state is unchanged, but it is not running and is in no state count. */
  superseded:boolean;
}
export type RecoveryState = 'not-requested'|'pending'|'running'|'complete'|'partial'|'failed'|'unavailable';
export interface RunRead {
  protocolVersion:2; schemaVersion:2; storeId:string; sourceBinding:RunBinding; source:string; root:string;
  plan:string|null; cleanupRev:number|null; view:'useful'|'history'; subagentRuns:1|null; runFormat:1|2|null;
  availability:'ready'|'unavailable'; readAt:number; revision:number;
  capture:{ enabled:boolean; state:'last-known'|'unavailable'; loss:boolean; lossNotice?:LossNotice };
  recovery:{ state:RecoveryState; reason:'budget'|'capture-disabled'|'capture-unavailable'|null; token:string|null };
  counts:{ children:number; runs:number; historicalSessions:number; running:number; succeeded:number; failed:number; interrupted:number; unknown:number };
  coverage:{ scope:'retained'; complete:boolean; reasons:Array<'legacy-unavailable'|'history-not-reconciled'|'partial-history'|'capture-loss'|'traversal-limit'> };
  data:RunRow[]; nextCursor:string|null;
}
export interface DispatchKey { source:string; parent:string; message:string; call:string }
export interface ExecutionObservation { source:string; child:string; id:string; sequence:number; at:number; state:Exclude<RunState,'unknown'>; errorType:string|null; interruptionReason:RunReason|null }
export interface RecoveryJob { source:string; root:string; generation:number; claim:string; requestId:string }
