import http from 'node:http';
import path from 'node:path';
import { MENTIONS_SEARCH_PATH, MENTIONS_RESOLVE_PATH, SESSION_EVENTS_PATH } from '@openchamber/sdk';
import { mentionAddress, mentionBody, searchMentions, resolveMention } from './mentions.ts';
import { mentionCode, mentionToken } from '../shared/mention-citation.ts';
import { decodeTurnEvent, type OnTurnEvent } from './turn-event-ingress.ts';
import type { TurnObservations } from './turn-observations.ts';
import { GRAPH_LIMITS } from '../shared/plan-graph.ts';
import { PLAN_RELATIONS } from '../shared/plan-relations.ts';
import { RUN_LIMITS, parseReconcileBody, parseDismissLossBody, type RunRequest } from '../shared/subagent-runs.ts';
import { parseCaptureBinding } from '../shared/document-captures.ts';
import { PLAN_USER_CANCEL, PLAN_USER_CANCEL_MAX_BYTES, PLAN_USER_CANCEL_PATH, parseUserCancel } from '../shared/user-cancel.ts';
import { CAPTURE_LIMITS } from '../shared/document-comparison.ts';
import { timingSafeEqual } from 'node:crypto';
import { VERSION, LIMITS, ProgressError, identifier, type Code } from '../shared/progress.ts';
import { Store, storageError } from '../shared/store.ts';
import { SetupError, type Action } from '../setup/lifecycle.ts';
import { ManagedBindingError } from '../shared/managed-binding.ts';
import { platformErrorCode,writerTarget } from '../shared/platform.ts';
import type { ManagedSetupAction } from '../shared/progress.ts';
import type { SetupController } from './setup-controller.ts';
import { taskTiming } from './task-timing.ts';
import { blockedAndReportedTiming, blockedTiming } from './blocked-timing.ts';
import { parseCleanup } from '../shared/cleanup.ts';
import { STORAGE_CARE, STORAGE_ROUTES, parseCompact, parseRemoveBackups } from '../shared/storage-care.ts';
import { SEARCH_LIMITS, type SearchOptions, type SearchKey } from '../shared/progress.ts';
import {MANAGED_STEP_ROUTE,MANAGED_STEP_LIMITS,managedSetupStepRequest,type ManagedSetupStepResponse,type ManagedStepDiagnostic,type ManagedFreshStepDiagnostic} from '../shared/managed-steps.ts';
import {withSetupWriter} from './request-worker.ts';
import {managedDiagnostic} from '../setup/managed-diagnostic.ts';
import { CompactionRefusal } from './compact-store.ts';
import { needsYou } from './needs-you.ts';
import { NEEDS_YOU_LIMITS, type NeedsYouRequest } from '../shared/needs-you.ts';
import { today } from './today.ts';
import { PLAN_TODAY, TODAY_LIMITS, TODAY_ROUTE, type TodayRequest } from '../shared/today.ts';
import { delegationView } from './delegation-view.ts';
import { parseTimelineRequest, planTimeline } from './plan-timeline.ts';
import { PLAN_TIMELINE, PLAN_TIMELINE_ROUTE, TIMELINE_LIMITS } from '../shared/plan-timeline.ts';
import { OPENSPEC_HEALTH_FLAG, OPENSPEC_FLAG_REVISION, OPENSPEC_ROUTES, type OpenSpecDependencies, type RefusalCode } from '../shared/openspec.ts';
import { createReadingFacade, parseOpenSpecRequest, type FacadeOptions, type OpenSpecRouteName } from './openspec-read.ts';
import { BEADS_FLAG_REVISION, BEADS_HEALTH_FLAG, BEADS_ROUTES, parseBeadsGraphRequest, parseBeadsRootsRequest } from '../shared/beads.ts';
import type { BeadsService } from './beads-read.ts';
import { PLANNING_TOOLS_FLAG_REVISION, PLANNING_TOOLS_HEALTH_FLAG, PLANNING_TOOLS_ROUTE, parsePlanningToolsRequest } from '../shared/planning-tools.ts';
import type { PlanningToolsCheck } from './planning-tools.ts';
import { PROJECT_PLANS_FLAG_REVISION, PROJECT_PLANS_HEALTH_FLAG, PROJECT_PLAN_ROUTES, SUPERPOWERS_ELSEWHERE_FLAG_REVISION, SUPERPOWERS_ELSEWHERE_HEALTH_FLAG, parseProjectPlanDocumentRequest, parseProjectPlanListRequest, parseProjectPlanRequest } from '../shared/project-plans.ts';
import type { ProjectPlans } from './project-plans.ts';

// Both step envelopes and compatibility routes retain the same setup refusals.
// In particular the retained configuration lock is a conflict, not worker busy.
const SETUP_HTTP_STATUS=new Map<string,number>([
  ...['invalid','confirmation-required','targets-unverified'].map(code=>[code,400] as const),
  ['not-found',404],
  ...['managed-step-conflict','managed-step-unsupported','managed-step-limit','managed-journal-unsupported','managed-inspection-expired',
    'managed-review-stale','managed-selection-conflict','managed-source-conflict','managed-migration-required','managed-migration-conflict','managed-migration-pending',
    'managed-action-required','managed-service-required','managed-configuration-busy','managed-path-unverified','managed-scope-unsupported',
    'managed-binding-invalid','managed-binding-modified','ownership-invalid','modified-owned-files','foreign-files','collision','schema','binding','source-unverified'].map(code=>[code,409] as const),
]);
// The OpenSpec and Beads reads answer fixed codes only; the contract's names, never an exception's text.
const OPENSPEC_PATHS = new Map<string,OpenSpecRouteName>(Object.entries(OPENSPEC_ROUTES).map(([name,route])=>[route,name as OpenSpecRouteName]));
const READ_HTTP_STATUS:Record<RefusalCode,number>={invalid:400,unauthorized:401,'not-found':404,'wrong-method':405,conflict:409,binding:409,'source-unverified':409,busy:503,unavailable:503};
export function managedStepHttpStatus(code:string):number {return SETUP_HTTP_STATUS.get(code)??503;}

/** Only fixed routes. No store path, token or SQL from request bodies. */
export function createProgressServer(store: Store | undefined, token: string, unavailableCode?: Code, setup?: SetupController, onTurnEvent?: OnTurnEvent, turnObservations?: TurnObservations, openspec?: OpenSpecDependencies, openspecOptions?: FacadeOptions, beads?: BeadsService, planningTools?: PlanningToolsCheck, projectPlans?: ProjectPlans) {
  if (!token) throw new ProgressError('binding');
  // Built once and held: the facade owns the in-flight reads of the service run. Without the dependencies the routes do not exist and health has no flag.
  const openspecFacade = openspec ? createReadingFacade(openspec, openspecOptions) : undefined;
  const expected = Buffer.from(`Bearer ${token}`);
  // Explicit Store injection is used by standalone callers, not managed main.
  // Capture capabilities once here too; the health handler itself does no I/O.
  let standaloneRuns=false,standaloneError=unavailableCode;
  if(!setup&&store)try{standaloneRuns=['current','previous'].includes(store.subagentRunStorage());}catch(e){standaloneError=storageError(e).code;}
  const server = http.createServer({maxHeaderSize:32*1024},async (req,res) => {
    function answer(status: number, body: unknown, ...fallbacks: object[]) {
      let text = JSON.stringify(body);
      for (const fallback of fallbacks) {
        if (Buffer.byteLength(text) <= LIMITS.responseBytes) break;
        text = JSON.stringify(fallback);
      }
      if (Buffer.byteLength(text) > LIMITS.responseBytes) { status=413;text=JSON.stringify({error:'response-too-large'}); }
      // Do not reuse the connection after answering with an unread or partially
      // read body. A fully consumed but invalid body does not prevent reuse.
      const hasBody = req.headers['content-length'] && req.headers['content-length'] !== '0' || req.headers['transfer-encoding'];
      const close = hasBody && !req.readableEnded;
      res.writeHead(status,{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff',...(close?{connection:'close'}:{})}); res.end(text);
    }
    const supplied = Buffer.from(req.headers.authorization ?? '');
    if (supplied.length !== expected.length || !timingSafeEqual(supplied,expected)) return answer(401,{error:'unauthorized'});
    const admittedAt=process.hrtime.bigint();
    let stepRoute=false,stepVersion:1|2=1,stepStage:ManagedStepDiagnostic['stage']|ManagedFreshStepDiagnostic['stage']='journal';
    const stepRefusal=(code:string,accounting={securitySpawns:0,elapsedMs:Number(process.hrtime.bigint()-admittedAt)/1_000_000})=>
      answer(managedStepHttpStatus(code),{version:stepVersion,disposition:'refused',inspection:null,progress:null,error:{stage:stepStage,code},accounting} as ManagedSetupStepResponse);
    let historyProjection=false, cleanupRoute=false, digestRoute=false, searchRoute=false, comparisonRoute=false, runsRoute=false, graphRoute=false, mentionRoute=false, inboxRoute=false, delegationRoute=false, storageRoute=false;
    try {
      const url = new URL(req.url ?? '/','http://127.0.0.1');
      if (url.pathname === SESSION_EVENTS_PATH) {
        if (url.origin !== 'http://127.0.0.1') return answer(404,{error:'not-found'});
        if (req.method !== 'POST') return answer(405,{error:'method-not-allowed'});
        if (req.url?.includes('?') || req.url?.includes('#')) return answer(400,{error:'invalid'});
        const bytes = await readBody(req,LIMITS.requestBytes);
        if (!bytes) return answer(413,{error:'request-too-large'});
        let event;
        try {
          event = decodeTurnEvent(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes));
        } catch {
          return answer(400,{error:'invalid'});
        }
        // The consumer owns admission. A handling failure is not an acknowledgement;
        // never expose the event or error detail.
        try {
          if (event) await onTurnEvent?.(event);
        } catch {
          return answer(503,{error:'session-event-unavailable'});
        }
        return answer(200,{ok:true});
      }
      const openspecRoute=openspecFacade?OPENSPEC_PATHS.get(url.pathname):undefined;
      const beadsRoute=beads&&(url.pathname===BEADS_ROUTES.roots||url.pathname===BEADS_ROUTES.graph);
      const toolsRoute=planningTools&&url.pathname===PLANNING_TOOLS_ROUTE;
      const plansRoute=projectPlans&&Object.values<string>(PROJECT_PLAN_ROUTES).includes(url.pathname);
      if(openspecRoute||beadsRoute||toolsRoute||plansRoute){
        const refuse=(code:RefusalCode)=>answer(READ_HTTP_STATUS[code],{error:code});
        if(url.origin!=='http://127.0.0.1')return refuse('not-found');
        if(req.method!=='POST')return refuse('wrong-method');
        // The directory is a body field, never a query: a path does not belong in a URL.
        if(url.search||req.url?.includes('#'))return refuse('invalid');
        const bytes=await readBody(req,LIMITS.requestBytes);if(!bytes)return refuse('invalid');
        let body:unknown;try{body=JSON.parse(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes));}catch{return refuse('invalid');}
        if(toolsRoute){
          const parsed=parsePlanningToolsRequest(body);if(parsed===null)return refuse('invalid');
          let reply;try{reply=await planningTools(parsed);}catch{reply=null;}
          return reply===null?refuse('unavailable'):answer(200,reply);
        }
        if(plansRoute){
          let result;
          try{
            if(url.pathname===PROJECT_PLAN_ROUTES.list){const parsed=parseProjectPlanListRequest(body);if(!parsed)return refuse('invalid');result=await projectPlans.list(parsed);}
            else if(url.pathname===PROJECT_PLAN_ROUTES.plan){const parsed=parseProjectPlanRequest(body);if(!parsed)return refuse('invalid');result=await projectPlans.plan(parsed);}
            else{const parsed=parseProjectPlanDocumentRequest(body);if(!parsed)return refuse('invalid');result=await projectPlans.document(parsed);}
          }catch{return refuse('unavailable');}
          return result.ok?answer(200,result.reply):refuse(result.code);
        }
        if(beadsRoute){
          // A client that left needs no copy and no command any more.
          const gone=new AbortController();res.once('close',()=>gone.abort());
          let result;
          try{
            if(url.pathname===BEADS_ROUTES.roots){const parsed=parseBeadsRootsRequest(body);if(!parsed.ok)return refuse('invalid');result=await beads.roots(parsed.value,gone.signal);}
            else{const parsed=parseBeadsGraphRequest(body);if(!parsed.ok)return refuse('invalid');result=await beads.graph(parsed.value,gone.signal);}
          }catch{return refuse('unavailable');}
          return result.ok?answer(200,result.reply):refuse(result.code);
        }
        if(!openspecFacade||!openspecRoute)return refuse('not-found');
        const request=parseOpenSpecRequest(openspecRoute,body);
        if(request===null)return refuse('invalid');
        let result;
        try{
          result=await(openspecRoute==='changes'?openspecFacade.changes(request as never):openspecRoute==='change'?openspecFacade.change(request as never):openspecRoute==='document'?openspecFacade.document(request as never):openspecFacade.evidence(request as never));
        }catch{return refuse('unavailable');}
        return result.ok?answer(200,result.reply):refuse(result.code);
      }
      delegationRoute=url.searchParams.has('delegationIntent');
      mentionRoute=url.pathname===MENTIONS_SEARCH_PATH||url.pathname===MENTIONS_RESOLVE_PATH;
      if(mentionRoute){
        if(url.origin!=='http://127.0.0.1')return answer(404,{error:'not-found'});
        if(req.method!=='POST')return answer(405,{error:'method-not-allowed'});
        if(url.search)throw new ProgressError('invalid');
        const bytes=await readBody(req,LIMITS.requestBytes);if(!bytes)return answer(413,{error:'request-too-large'});
        let text:string;try{text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);}catch{throw new ProgressError('invalid');}
        const search=url.pathname===MENTIONS_SEARCH_PATH,body=mentionBody(text,search?'search':'resolve');
        const active=setup?await setup.currentForRequest():{store,error:unavailableCode};if(!active.store)return answer(503,{error:active.error??'storage'});
        const alive=()=>!req.aborted&&!req.socket.destroyed&&!res.destroyed;
        // Resolve pages across awaits; take the current Store per page because a concurrent request may have reopened it.
        let held:Store|undefined=active.store;
        const acquire=()=>{const s=held??(setup?setup.current().store:store);held=undefined;if(!s)throw new ProgressError('storage');return s;};
        return answer(200,search?searchMentions(active.store,body.query as string,body.directory as string|null,alive):await resolveMention(acquire,mentionAddress(body.id as string),alive));
      }
      graphRoute=url.pathname==='/v1/plan-graph';
      inboxRoute=url.pathname==='/v1/needs-you'||url.pathname===TODAY_ROUTE||url.searchParams.has('needsYou');
      if(graphRoute&&req.method!=='GET')return answer(405,{error:'method-not-allowed'});
      runsRoute=['/v1/subagent-runs','/v1/subagent-runs/reconcile','/v1/subagent-runs/dismiss-loss'].includes(url.pathname);
      if(runsRoute) {
        if(url.origin!=='http://127.0.0.1')return answer(404,{error:'not-found'});
        const active=setup?await setup.currentForRequest():{store,error:unavailableCode};
        if(!active.store)return answer(503,{error:active.error??'storage'});
        if(url.pathname!=='/v1/subagent-runs') {
          if(req.method!=='POST')return answer(405,{error:'method-not-allowed'});
          if(url.search)return answer(404,{error:'not-found'});
          const bytes=await readBody(req,RUN_LIMITS.queryBytes);if(!bytes)return answer(413,{error:'request-too-large'});
          let text:string;try{text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);}catch{throw new ProgressError('invalid');}
          return answer(200,url.pathname.endsWith('/dismiss-loss')?active.store.dismissRunLoss(parseDismissLossBody(text)):active.store.requestRunReconciliation(parseReconcileBody(text)));
        }
        if(req.method!=='GET')return answer(405,{error:'method-not-allowed'});
        if(req.headers['content-length']&&req.headers['content-length']!=='0'||req.headers['transfer-encoding'])return answer(400,{error:'body-not-allowed'});
        const allowed=['storeId','binding','source','root','plan','cleanupRev','view','cursor'];
        if([...url.searchParams.keys()].some(k=>!allowed.includes(k)||url.searchParams.getAll(k).length!==1))return answer(404,{error:'not-found'});
        if(Buffer.byteLength(url.search)>RUN_LIMITS.queryBytes)throw new ProgressError('invalid');
        const r=Object.fromEntries(url.searchParams) as unknown as RunRequest;
        r.binding=parseCaptureBinding(url.searchParams.get('binding'));
        if(url.searchParams.has('cleanupRev')){const v=url.searchParams.get('cleanupRev')!;if(!/^\d{1,16}$/.test(v)||!Number.isSafeInteger(Number(v)))throw new ProgressError('invalid');r.cleanupRev=Number(v);}
        return answer(200,active.store.subagentRuns(r));
      }
      comparisonRoute=['/v1/document-captures','/v1/document-comparison'].includes(url.pathname);
      if(comparisonRoute&&req.method!=='GET')return answer(405,{error:'method-not-allowed'});
      digestRoute=url.pathname==='/v1/change-digest';
      searchRoute=url.pathname==='/v1/search'||url.pathname==='/v1/search-state';
      if (url.origin !== 'http://127.0.0.1') return answer(404,{error:'not-found'});
      if (url.pathname === PLAN_USER_CANCEL_PATH) {
        if (req.method !== 'POST') return answer(405,{error:'method-not-allowed'});
        if (req.url?.includes('?') || req.url?.includes('#')) return answer(400,{error:'invalid'});
        try {
          const bytes=await readBody(req,PLAN_USER_CANCEL_MAX_BYTES);if(!bytes)return answer(413,{error:'request-too-large'});
          let body:unknown;
          try { body=JSON.parse(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes)); }
          catch { throw new ProgressError('invalid'); }
          const request=parseUserCancel(body);
          const active=setup?await setup.currentForRequest():{store,error:unavailableCode};
          if(!active.store)return answer(503,{error:cancelStorageCode(active.error)});
          return answer(200,active.store.cancelPlan(request));
        } catch(e) {
          const {code}=storageError(e);
          if(code==='invalid')return answer(400,{error:code});
          if(code==='not-found')return answer(404,{error:code});
          if(['binding','conflict','closed','disabled','source-unverified','operation-reused'].includes(code))return answer(409,{error:code});
          const diagnostic=managedDiagnostic(e);
          return answer(503,{error:cancelStorageCode(diagnostic==='managed-step-port-busy'?'busy':code)});
        }
      }
      if(searchRoute&&req.method!=='GET')return answer(405,{error:'method-not-allowed'});
      cleanupRoute=['/v1/plan/archive','/v1/plan/restore','/v1/plan/delete'].includes(url.pathname);
      if(cleanupRoute) {
        if(req.method!=='POST')return answer(405,{error:'method-not-allowed'});
        if(url.search)return answer(404,{error:'not-found'});
        const bytes=await readBody(req,LIMITS.requestBytes);if(!bytes)return answer(413,{error:'request-too-large'});
        let body:unknown;try{body=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{throw new ProgressError('invalid');}
        const action=url.pathname.endsWith('/archive')?'archive':url.pathname.endsWith('/restore')?'restore':'delete';
        const request=parseCleanup(action,body);
        const active=setup?await setup.currentForRequest():{store,error:unavailableCode};
        if(!active.store)return answer(503,{error:active.error??'storage'});
        return answer(200,active.store.cleanup(action,request));
      }
      storageRoute=Object.values(STORAGE_ROUTES).some(route=>route===url.pathname);
      if(url.pathname==='/v1/setup'||url.pathname.startsWith('/v1/setup/')) {
        if(url.search)return answer(404,{error:'not-found'});
        if(!setup)return answer(503,{error:'setup-unavailable'});
        if(url.pathname==='/v1/setup') {
          if(req.method!=='GET')return answer(405,{error:'method-not-allowed'});
          if(req.headers['content-length']&&req.headers['content-length']!=='0'||req.headers['transfer-encoding'])return answer(400,{error:'body-not-allowed'});
          if(!setup.managed)return answer(200,setup.status(true));
          // Asking now would only lose the writer slots and leave health refused.
          if(!await setup.storage.setupTurn())return answer(503,{error:'busy'});
          const reply=await setup.request({action:'status'},admittedAt);
          return reply.ok?answer(200,reply.value):answer(managedStepHttpStatus(reply.code),{error:reply.code});
        }
        if(url.pathname===STORAGE_ROUTES.read) {
          if(req.method!=='GET')return answer(405,{error:'method-not-allowed'});
          if(req.headers['content-length']&&req.headers['content-length']!=='0'||req.headers['transfer-encoding'])return answer(400,{error:'body-not-allowed'});
          return answer(200,await setup.storage.read());
        }
        if(url.pathname===STORAGE_ROUTES.compact||url.pathname===STORAGE_ROUTES.removeBackups) {
          if(req.method!=='POST')return answer(405,{error:'method-not-allowed'});
          const bytes=await readBody(req,LIMITS.requestBytes);if(!bytes)return answer(413,{error:'request-too-large'});
          let body:unknown;try{body=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{throw new ProgressError('invalid');}
          if(url.pathname===STORAGE_ROUTES.compact)return answer(200,await setup.storage.compact(parseCompact(body).storeId));
          const {storeId,names}=parseRemoveBackups(body);
          return answer(200,await setup.storage.removeBackups(storeId,names));
        }
        const action=url.pathname.slice('/v1/setup/'.length);
        if(!['inspect','install','update','disable','enable','remove-capture','managed-inspect','managed-configure','managed-migrate','managed-enable','managed-disable','managed-step'].includes(action))return answer(404,{error:'not-found'});
        if(req.method!=='POST')return answer(405,{error:'method-not-allowed'});
        // Refuse old monolithic input before discovery, body parsing or workers.
        if(action==='managed-migrate'||process.platform==='win32'&&['managed-inspect','managed-configure'].includes(action)){
          return answer(409,{error:'managed-action-required'});
        }
        stepRoute=url.pathname===MANAGED_STEP_ROUTE;
        const bytes=await readBody(req,stepRoute?MANAGED_STEP_LIMITS.requestBytes:LIMITS.requestBytes);if(!bytes)return answer(413,{error:'request-too-large'});
        let body:unknown;try{const text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);body=text?JSON.parse(text):{};}catch{throw new ProgressError('invalid');}
        if(stepRoute){
          stepVersion=(body as {version?:unknown}|null)?.version===2?2:1;
          const parsed=managedSetupStepRequest(body);if(!parsed)return stepRefusal('invalid');
          stepStage=parsed.action==='begin'?'prepare':parsed.action==='advance'?parsed.step.name:parsed.action==='inspect'?'roots':parsed.action==='status'?'journal':'lock';
          const reply=await setup.request({action:'managed-step',body:parsed},admittedAt);
          if(!reply.ok){if(reply.refusal)return answer(managedStepHttpStatus(reply.code),reply.refusal);
            if(reply.code==='managed-step-port-busy'||reply.code==='managed-step-unsettled')stepStage='lock';return stepRefusal(reply.code,reply.accounting);}
          const value=reply.value as ManagedSetupStepResponse;
          return answer(value.error?managedStepHttpStatus(value.error.code):200,value);
        }
        // Fresh configuration retains the legacy single-request budget and
        // controller nonce. Hold both writer slots throughout, including review
        // validation, publication and cleanup; never bypass a running step.
        if(action==='managed-inspect'||action==='managed-configure')
          return answer(200,await withSetupWriter(()=>setup.runFreshManaged(action,body),setup.writerTargets(body)));
        return answer(200,await withSetupWriter(()=>setup.run(action as Action|ManagedSetupAction,body),setup.writerTargets(body)));
      }
      if (req.headers['content-length'] && req.headers['content-length'] !== '0' || req.headers['transfer-encoding']) return answer(400,{error:'body-not-allowed'});
      if (url.pathname === '/health') {
        if(req.method!=='GET')return answer(405,{error:'method-not-allowed'});
        if(url.search)return answer(404,{error:'not-found'});
        // Authenticated host liveness, not data admission. Never refresh, inspect
        // legacy ownership, or query SQLite to render a controller snapshot.
        if(!setup&&(!store||standaloneError))return answer(503,{error:standaloneError??'storage'});
        const snapshot=setup?setup.health():{state:'ready',ready:true,sqlite:true,diagnostics:[],subagentRuns:standaloneRuns};
        const {subagentRuns,...health}=snapshot;
        return answer(200,{ok:true,...health,...(setup?.managed?{managedMigrationSteps:1,managedFreshSteps:1}:{}),...(setup&&health.ready?{storageCare:STORAGE_CARE}:{}),...(health.ready?{planComposerHandoff:1,planInsights:1,planToday:PLAN_TODAY,taskHistory:1,historyCounts:1,planGraph:1,planRelations:PLAN_RELATIONS,childPlanProgress:1,planCleanup:1,planCleanupActive:1,planUserCancel:PLAN_USER_CANCEL,planChangeDigests:1,planTaskSearch:1,needsYouInbox:1,delegationIntent:1,labelledDelegations:1,documentCaptureComparison:1,reportedDurations:1,planTimeline:PLAN_TIMELINE,...(openspecFacade?{[OPENSPEC_HEALTH_FLAG]:OPENSPEC_FLAG_REVISION}:{}),...(beads?{[BEADS_HEALTH_FLAG]:BEADS_FLAG_REVISION}:{}),...(planningTools?{[PLANNING_TOOLS_HEALTH_FLAG]:PLANNING_TOOLS_FLAG_REVISION}:{}),...(projectPlans?{[PROJECT_PLANS_HEALTH_FLAG]:PROJECT_PLANS_FLAG_REVISION,[SUPERPOWERS_ELSEWHERE_HEALTH_FLAG]:SUPERPOWERS_ELSEWHERE_FLAG_REVISION}:{}),...(subagentRuns?{subagentRuns:1}:{})}:{}),
          protocolVersion:VERSION,schemaVersion:VERSION,runtime:{node:process.versions.node,bun:process.versions.bun??null}});
      }
      if (url.pathname === '/v1/capture/disable' || url.pathname === '/v1/capture/enable') {
        if (req.method !== 'POST') return answer(405,{error:'method-not-allowed'});
        if (url.search) return answer(404,{error:'not-found'});
        const enabled=url.pathname.endsWith('/enable');
        if(setup?.managed){
          const reply=await setup.request({action:'capture',enabled},admittedAt);
          return reply.ok?answer(200,reply.value):answer(managedStepHttpStatus(reply.code),{error:reply.code});
        }
        return await withSetupWriter(()=>{
          const active=setup?setup.current():{store,error:unavailableCode};
          if(!active.store)return answer(503,{error:active.error??'storage'});
          if(setup&&enabled)setup.enableCapture();else active.store.setEnabled(enabled);
          return answer(200,{ok:true,captureEnabled:enabled});
        },setup?setup.writerTargets():store?[writerTarget('store',path.dirname(store.file))]:[]);
      }
      if (req.method !== 'GET') return answer(405,{error:'method-not-allowed'});
      const routes: Record<string,string[]> = { '/v1/search':['q','source','session','lifecycle','status','archived','limit','cursor'], '/v1/search-state':['storeId','keys'], '/v1/change-digest':['storeId','source','plan','to','after','cleanupRev'], '/v1/plans':['cursor','limit','source','session','directory','archived'], '/v1/plan':['source','plan','cursor'], '/v1/document':['source','plan','cursor','capture'], '/v1/history':['source','plan','cursor','limit','scopeCounts','afterRevision'] };
      routes['/v1/document-captures']=['storeId','binding','source','plan','cleanupRev','cursor'];
      routes['/v1/needs-you']=['storeId','binding','source','cursor','limit','timing'];
      routes[TODAY_ROUTE]=['storeId','binding','source','start','end','cursor','known'];
      routes['/v1/plans'].push('needsYou','needsYouTiming','delegationIntent','childPlanProgress');
      routes['/v1/search-state'].push('needsYou','needsYouTiming','planRelations');
      routes['/v1/plan'].push('delegationIntent','reportedDurations','planRelations','mention','citation');
      routes['/v1/plan-graph']=['storeId','binding','source','plan','revision','cleanupRev'];
      routes['/v1/document-comparison']=['storeId','binding','source','plan','cleanupRev','before','after'];
      routes[PLAN_TIMELINE_ROUTE]=['storeId','binding','source','plan','cleanupRev','revision','from','after'];
      const activity = url.pathname === '/v1/history' && url.searchParams.has('through');
      if (activity) routes['/v1/history'] = ['source', 'plan', 'through', 'item', 'older', 'insights'];
      const allowed = routes[url.pathname];
      if (!allowed || [...url.searchParams.keys()].some(k => !allowed.includes(k) || url.searchParams.getAll(k).length !== 1)) return answer(404,{error:'not-found'});
      // Admit only recognized data reads: first managed admission can publish the package expectation.
      const active=setup?await setup.currentForRequest():{store,error:unavailableCode};const currentStore=active.store;
      if(searchRoute && Buffer.byteLength(url.search)>SEARCH_LIMITS.queryBytes)throw new ProgressError('invalid');
      if(comparisonRoute && Buffer.byteLength(url.search)>CAPTURE_LIMITS.queryBytes)throw new ProgressError('invalid');
      if(graphRoute && Buffer.byteLength(url.search)>GRAPH_LIMITS.queryBytes)throw new ProgressError('invalid');
      if(inboxRoute && Buffer.byteLength(url.search)>NEEDS_YOU_LIMITS.queryBytes)throw new ProgressError('invalid');
      if(url.searchParams.has('needsYou') && url.searchParams.get('needsYou')!=='1')throw new ProgressError('invalid');
      if(url.searchParams.has('needsYouTiming') && (url.searchParams.get('needsYouTiming')!=='1' || !url.searchParams.has('needsYou')))throw new ProgressError('invalid');
      const delegationVersion=url.searchParams.get('delegationIntent');
      if(delegationVersion!==null && delegationVersion!=='1' && delegationVersion!=='2')throw new ProgressError('invalid');
      const wantsDurations = url.searchParams.has('reportedDurations');
      if(wantsDurations && url.searchParams.get('reportedDurations')!=='1')throw new ProgressError('invalid');
      const number = (key: string, fallback: number) => { const v = url.searchParams.get(key); if (v === null) return fallback; if (!/^\d{1,9}$/.test(v)) throw new ProgressError('invalid'); return Number(v); };
      const text = (key: string, required = false) => { const v = url.searchParams.get(key) ?? undefined; if (required && !v || v !== undefined && (key === 'directory' ? v.length > 4096 || v.includes('\0') : !identifier(v))) throw new ProgressError('invalid'); return v; };
      if(!currentStore)return answer(503,{error:active.error??'storage'});
      if(url.pathname===PLAN_TIMELINE_ROUTE) {
        historyProjection=true;
        if(Buffer.byteLength(url.search)>TIMELINE_LIMITS.queryBytes)throw new ProgressError('invalid');
        return answer(200,planTimeline(currentStore,parseTimelineRequest(url.searchParams)));
      }
      if(url.pathname==='/v1/needs-you') {
        const r:NeedsYouRequest={storeId:text('storeId',true)!,binding:parseCaptureBinding(url.searchParams.get('binding')),source:text('source',true)!};
        if(url.searchParams.has('cursor'))r.cursor=url.searchParams.get('cursor')!;
        if(url.searchParams.has('limit'))r.limit=number('limit',NEEDS_YOU_LIMITS.rows);
        if(url.searchParams.has('timing')){const value=url.searchParams.get('timing');if(value!=='0'&&value!=='1')throw new ProgressError('invalid');r.timing=value==='1';}
        return answer(200,needsYou(currentStore,r));
      }
      if(url.pathname===TODAY_ROUTE) {
        if(Buffer.byteLength(url.search)>TODAY_LIMITS.queryBytes)throw new ProgressError('invalid');
        const r:TodayRequest={storeId:text('storeId',true)!,binding:parseCaptureBinding(url.searchParams.get('binding')),source:text('source',true)!,start:url.searchParams.get('start')??'',end:url.searchParams.get('end')??''};
        if(url.searchParams.has('cursor'))r.cursor=url.searchParams.get('cursor')!;
        if(url.searchParams.has('known'))r.known=url.searchParams.get('known')!;
        return answer(200,today(currentStore,r));
      }
      const summary = (value: {storeId:string;sourceBinding:NeedsYouRequest['binding']}) => {
        if(!url.searchParams.has('needsYou'))return {};
        if(!value.sourceBinding.verified||!value.sourceBinding.sourceId)return {};
        return {needsYou:needsYou(currentStore,{storeId:value.storeId,binding:value.sourceBinding,source:value.sourceBinding.sourceId,timing:url.searchParams.has('needsYouTiming')})};
      };
      if(url.pathname==='/v1/search') {
        const options=Object.fromEntries(url.searchParams) as SearchOptions;
        if(url.searchParams.has('limit'))options.limit=number('limit',20);
        return answer(200,currentStore.search(options));
      }
      if(url.pathname==='/v1/search-state') {
        let keys:SearchKey[];try{keys=JSON.parse(url.searchParams.get('keys')??'null');}catch{throw new ProgressError('invalid');}
        const relations=url.searchParams.get('planRelations');
        if(relations!==null&&relations!==String(PLAN_RELATIONS))throw new ProgressError('invalid');
        const state=currentStore.searchState(text('storeId',true)!,keys,relations!==null);
        const body={...state,...summary(state)};
        const data=turnObservations?.annotate(currentStore,state,state.data);
        return data&&data!==state.data?answer(200,{...body,data},body):answer(200,body);
      }
      if (url.pathname === '/v1/plans') {
        const archived=url.searchParams.get('archived')??'exclude';if(archived!=='exclude'&&archived!=='only')throw new ProgressError('invalid');
        const cursor=number('cursor',0);
        if(url.searchParams.has('needsYou')&&cursor!==0)throw new ProgressError('invalid');
        const children=url.searchParams.get('childPlanProgress');
        if(children!==null&&children!=='1')throw new ProgressError('invalid');
        const list=currentStore.list({cursor,limit:number('limit',20),source:text('source'),session:text('session'),directory:text('directory'),archived,childPlans:children!==null});
        const data=delegationVersion?list.data.map(plan=>({...plan,delegationToken:delegationView(currentStore,list,plan,undefined,delegationVersion==='2').token})):list.data;
        const body={...list,data,...summary(list)};
        const observed=turnObservations?.annotate(currentStore,list,list.data);
        if(!observed||observed===list.data)return answer(200,body);
        const annotated=observed.map((plan,index)=>plan.turnObservation?{...data[index],turnObservation:plan.turnObservation}:data[index]);
        return answer(200,{...body,data:annotated},body);
      }
      const mention = url.searchParams.get('mention'), citation = url.searchParams.get('citation');
      let address: ReturnType<typeof mentionAddress> | undefined;
      if (mention !== null || citation !== null) {
        if (!mentionCode(mention) || !mentionToken(citation) || url.searchParams.has('source') || url.searchParams.has('plan')) throw new ProgressError('invalid');
        address = mentionAddress(mention, citation);
      }
      const source = address?.source ?? text('source',true)!; const plan = address?.plan ?? text('plan',true)!;
      if (graphRoute) {
        const pin = (key: string, min: number) => { const v=url.searchParams.get(key);if(v===null||!/^\d{1,16}$/.test(v)||!Number.isSafeInteger(Number(v))||Number(v)<min)throw new ProgressError('invalid');return Number(v); };
        return answer(200,currentStore.planGraph({storeId:text('storeId',true)!,binding:parseCaptureBinding(url.searchParams.get('binding')),source,plan,revision:pin('revision',1),cleanupRev:pin('cleanupRev',0)}));
      }
      if (comparisonRoute) {
        const integer = (key: string, min: number) => { const value=url.searchParams.get(key);if(value===null||!/^\d{1,16}$/.test(value)||!Number.isSafeInteger(Number(value))||Number(value)<min)throw new ProgressError('invalid');return Number(value); };
        const r={storeId:text('storeId',true)!,binding:parseCaptureBinding(url.searchParams.get('binding')),source,plan,cleanupRev:integer('cleanupRev',0)};
        return answer(200,url.pathname==='/v1/document-captures' ? currentStore.documentCaptures(r,url.searchParams.get('cursor')??undefined) : currentStore.documentComparison(r,integer('before',1),integer('after',1)));
      }
      if (digestRoute) {
        const revision = (key: string, minimum: number) => { const v=url.searchParams.get(key);if(v===null||!/^\d{1,16}$/.test(v)||!Number.isSafeInteger(Number(v))||Number(v)<minimum)throw new ProgressError('invalid');return Number(v); };
        return answer(200,currentStore.changeDigest({storeId:text('storeId',true)!,source,plan,to:revision('to',1),cleanupRev:revision('cleanupRev',0),...(url.searchParams.has('after')?{after:revision('after',1)}:{})}));
      }
      if (url.pathname === '/v1/plan') {
        const cursor=number('cursor',0);
        const relations=url.searchParams.get('planRelations');
        if(relations!==null&&relations!==String(PLAN_RELATIONS))throw new ProgressError('invalid');
        if((delegationVersion!==null||wantsDurations||relations!==null)&&cursor!==0)throw new ProgressError('invalid');
        const detail=currentStore.detail(source,plan,cursor,relations!==null);
        if(address && (detail.storeId!==address.storeId || detail.plan.cleanup?.state==='archived'))throw new ProgressError('not-found');
        const overlay=delegationVersion?delegationView(currentStore,detail,detail.plan,undefined,delegationVersion==='2'):undefined;
        const timing=taskTiming(currentStore,detail);
        const projections=wantsDurations?blockedAndReportedTiming(currentStore,detail):{blockedTiming:blockedTiming(currentStore,detail)};
        const body={...detail,timing,blockedTiming:projections.blockedTiming,...(overlay?.view?{delegationIntent:overlay.view}:{}),...(overlay?.labelledView?{labelledDelegations:overlay.labelledView}:{})};
        const duration='reportedDurations' in projections && projections.reportedDurations;
        const base=duration?{...body,reportedDurations:duration}:body;
        const observed=cursor===0?turnObservations?.annotate(currentStore,detail,[detail.plan])[0]:undefined;
        return observed?.turnObservation?answer(200,{...base,plan:observed},base,body):answer(200,base,body);
      }
      if (url.pathname === '/v1/document') return answer(200,currentStore.document(source,plan,number('cursor',0),url.searchParams.has('capture')?number('capture',0):undefined));
      if (activity) {
        const value = url.searchParams.get('through')!;
        const through = Number(value);
        if (!/^\d{1,16}$/.test(value) || !Number.isSafeInteger(through) || through <= 0) throw new ProgressError('invalid');
        if (url.searchParams.has('insights')) {
          historyProjection = true;
          if (url.searchParams.get('insights') !== '1' || url.searchParams.has('item') || url.searchParams.has('older')) throw new ProgressError('invalid');
          return answer(200, currentStore.closedPlanInsights(source, plan, through));
        }
        if (url.searchParams.has('item')) {
          historyProjection = true;
          return answer(200, currentStore.taskReportHistory(source, plan, text('item', true)!, through, url.searchParams.get('older') ?? undefined));
        }
        if (url.searchParams.has('older')) throw new ProgressError('invalid');
        return answer(200, currentStore.planActivity(source, plan, through));
      }
      const scopeCounts = url.searchParams.get('scopeCounts');
      if (url.searchParams.has('afterRevision') && (url.searchParams.has('cursor') || scopeCounts !== '1')) throw new ProgressError('invalid');
      if (scopeCounts !== null && scopeCounts !== '1') throw new ProgressError('invalid');
      return answer(200,currentStore.history(source,plan,number('cursor',0),number('limit',20),scopeCounts === '1', url.searchParams.has('afterRevision') ? number('afterRevision',0) : undefined));
    } catch (e) {
      if(stepRoute)return stepRefusal(managedDiagnostic(e));
      if(storageRoute) {
        const code=managedDiagnostic(e)==='managed-step-port-busy'?'busy':e instanceof CompactionRefusal?e.code:platformErrorCode(e)??storageError(e).code;
        return answer(code==='invalid'?400:code==='conflict'?409:503,{error:code});
      }
      const workerCode=managedDiagnostic(e);
      if(workerCode==='managed-step-port-busy'||workerCode==='managed-step-unsettled')return answer(503,{error:workerCode});
      const platformCode=platformErrorCode(e);
      if(platformCode)return answer(503,{error:platformCode});
      if(e instanceof ManagedBindingError||e instanceof SetupError)return answer(SETUP_HTTP_STATUS.get(e.code)??409,{error:e.code});
      const error = e instanceof ProgressError ? e : storageError(e);
      if((historyProjection||cleanupRoute||digestRoute||searchRoute||comparisonRoute||runsRoute||graphRoute||mentionRoute||inboxRoute||delegationRoute)&&['conflict','operation-reused','closed'].includes(error.code))return answer(409,{error:error.code});
      return answer(error.code === 'invalid' ? 400 : error.code === 'not-found' ? 404 : 503,{error:error.code});
    }
  });
  // Receive deadlines only (408), not setup execution/response deadlines. A
  // fully received fresh setup request may legitimately take longer than 5s.
  server.requestTimeout=5000;server.headersTimeout=5000;
  return server;
}

/** Undefined past the limit, with the socket left open: the caller still has to answer the request. */
async function readBody(req: http.IncomingMessage, limit: number): Promise<Buffer | undefined> {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    const bytes = Buffer.from(chunk);
    size += bytes.length;
    if (size > limit) return undefined;
    chunks.push(bytes);
  }
  return Buffer.concat(chunks);
}

function cancelStorageCode(code: string | undefined) {
  return code === 'busy' || code === 'corrupt' || code === 'schema' ? code : 'storage';
}
