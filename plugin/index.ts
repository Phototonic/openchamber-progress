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
import { registerActivation, REPORT_CHECKLIST } from './activation.ts';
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
        skill=await ctx.skill.transform(editor => editor.add({ id:Skill.ID.make('agent-progress'),name:Skill.Name.make('Agent progress'),description:'Load when writing, receiving or coordinating a plan, and before dispatching sub-agents.',path:Skill.Info.fields.path.make(fileURLToPath(new URL('./SKILL.md',import.meta.url))),content:GUIDANCE }));check();
        // Reuse the activation owner. Deliver its initial context even when the host
        // snapshots callbacks before this deferred registration was admitted.
        // Recurring guidance checks read only the capture control row, never plan snapshots.
        const control=store.db.prepare('SELECT enabled FROM meta WHERE singleton=1');
        deactivate=await registerActivation(ctx,b.source,()=>{try{guard();return control.get()?.enabled===1;}catch{return false;}},{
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

const RELATE_HELP = `Verified coordinators: use discovered-from for two tasks in one plan; omit targetRev. For requires, read both exact plans in the same source and the target task. Example: {"op":"relate","plan":"delivery","oid":"wire-api","rev":4,"item":"ship","action":"set","relation":{"kind":"requires","plan":"api","item":"verify","targetRev":7}}. Use targetRev:0 only for a deliberately absent task. Remove the same endpoint without targetRev. On refusal reread; stop if unsupported or identity is uncertain. Never drop a relation to make a report pass. Linking neither changes the target nor authorizes work.`;
const CHILD_PLAN_EXAMPLE = `{"op":"relate","plan":"release","oid":"show-checks","rev":2,"item":"checks","action":"set","relation":{"kind":"child-plan","plan":"verification","targetRev":3}}`;
const CHILD_PLAN_HELP = `When a separately reported plan represents one of your tasks, link it as a child plan only if you own it or its owner is a verified descendant session in the same source. Read both plans first. Example: ${CHILD_PLAN_EXAMPLE}. No target item or session ID. Use the exact child plan ID, never a title or a session assignment alone. One level only; unlink before replacing a child. Remove by naming the same task and child plan without targetRev. This is display only: it doesn't assign anyone, report a parent task status, or change explicit finish. If unsupported or ownership is uncertain, stop; don't strip the relation or substitute a session link.`;

const START_HELP = `Every plan mutation requires a fresh oid and expected rev; reuse an oid only for an identical retry. New start requires plan, title, complete items and rev:0.
When starting or revising a plan, put real prerequisites in each task's optional dependencies array: IDs of tasks in the same plan that must finish first (max 16). Omit it when none are known; never add links just for list order or infer them from titles, sessions or activity. When replacing items in revise or stage/commit, include all still-needed links; omitted dependencies are not retained. Do not ask the user to fill them in. Links neither set blocked nor enforce execution.
Valid start with a prerequisite (replace synthetic IDs, title and items with the real plan): task-2 needs task-1 finished first; task-1 has no prerequisite.
\`\`\`json
{"op":"start","plan":"synthetic-plan","title":"Synthetic report","oid":"start-1","rev":0,"items":[{"id":"task-1","title":"Prepare sample data","kind":"task","status":"working"},{"id":"task-2","title":"Summarize sample data","kind":"task","status":"pending","dependencies":["task-1"]}]}
\`\`\`
${RELATE_HELP}
${CHILD_PLAN_HELP}
Read uses only op=read, one concrete plan identifier and optional 0-based page; no wildcard, oid or rev. Omit page for a compact summary without items; explicit page returns paged detail. Read the current revision before updating an existing plan. Source is optional; denied document access still commits valid checklist changes with diagnostics. Never manufacture a file or report automatically on each turn. Empty/all-skipped plans cannot finish successfully. Coordinator finish may include changes for 1–50 unique existing tasks, committed atomically with the outcome at rev; refusal applies neither. Finished still requires all actionable work resolved after changes. Retry only identical full input with the same oid; read after conflict. Older tools reject finish changes: inspect state before deliberately reporting separately, never silently strip changes.
For known assigned work, read and use op=delegate with plan, fresh oid, current rev and assign (max50 task IDs) before supported dispatch. Include plan/task IDs and reporting expectations in the assignment; IDs alone grant no authority. Unlabelled intent reserves the first admitted supported subagent dispatch in database order. Labelled intent reserves only a matching description in your own dispatch. Both survive restart; identical retries never re-arm. Declaration is not assignment or dispatch. ${PARALLEL_DELEGATION_HINT} Empty assign cancels only the selected label in its declared plan, or the unlabelled singleton. Verified immediate child/source/project/location and complete ancestry are required; an unconfirmed reservation is retired, never transferred. Binding tolerates intervening unrelated reports or assignments only with complete retained proof; relevant changes or incomplete proof refuse. Read a refusal before deliberately re-declaring or linking. Task aliases, prompts and result text do not establish identity. Binding never changes task status, counts, report time or permissions. Report only after binding on naturally occurring contexts; a first-turn-only child may have no reports.
A permitted child may optionally send one final op=handoff with fresh oid, safe single-line summary (max200 JavaScript code units, no NUL/newlines) and outcome done/partial/blocked. No top-level plan/rev, child, attributed identity or source is accepted. Optional taskUpdate:{plan,rev,changes} atomically commits explicit changes for 1–50 unique currently assigned tasks with the claim, returning taskReceipt. Read current state first; report actual working, blocked with safe reason/nextAction when known, and final done/blocked changes. Never change siblings, structure or plan lifecycle. Bare handoff is claim-only; outcome never selects task status or acceptance. Host completion is independent and absence is normal. Identical full-input retries use the same oid; altered reuse or another claim for that execution conflicts. Older tools reject taskUpdate; inspect state before deliberately using separate reports, never strip fields automatically. Never expose a tool hidden by host policy, relay a handoff for another session, copy prompts/results or include secrets. Bounds and literal rendering do not redact secrets. A run/claim marked done can still have explicitly blocked tasks; only explicit task reports change them.`;

const REPORT_DESCRIPTION = `${REPORT_CHECKLIST}
Use agent_progress_report alongside your canonical planner. Read an existing plan first and mirror only state not already current. Every plan mutation needs a fresh oid and expected rev; retry only identical full input with the same oid. A new start needs plan, title, complete items and rev:0.
Valid start (replace synthetic values with the real plan; task-2 requires task-1):
\`\`\`json
{"op":"start","plan":"synthetic-plan","title":"Synthetic report","oid":"start-1","rev":0,"items":[{"id":"task-1","title":"Prepare sample data","kind":"task","status":"working"},{"id":"task-2","title":"Summarize sample data","kind":"task","status":"pending","dependencies":["task-1"]}]}
\`\`\`
Load the agent-progress skill when writing, receiving or coordinating plans and before dispatching sub-agents: it has delegation, staging, handoff and blocker rules.
Tracker updates are not Agent Progress reports. Mirror actionable structure at PLAN_READY handoff; review approval and owner approval are separate, existing canonical gates only. A write is not readiness, dispatch is not work start, and worker completion is not accepted handoff. Repeated guidance or already-current state needs no report. Never invent review tasks, infer progress or report automatically per turn.
Read uses only op=read, one concrete plan ID and optional 0-based page; no oid/rev. Read current revision before updating and after compaction/conflict. Batch changes. Report only real same-plan prerequisites; omit dependencies when none are known, and retain still-needed links in full structural replacements. Source is optional; never manufacture a file; document capture still needs read permission.
${RELATE_HELP}
For parallel assignments, declare disjoint labels and prefix each native subagent description with its exact [ap:LABEL]. If unsupported, link each verified returned child or use the single unlabelled workflow. Declaration is not assignment. Children report assigned tasks only, after verified binding, in eligible contexts. Restricted tools stay restricted. Needs-input keeps actual work pending/blocked. If work moves back to the prerequisites of a task that is working, mark it blocked with changes:[{id,status:"blocked",blocker:{category:"dependency",reason}}], or set it back to pending if none of its own work was done; leave a task that is already blocked as it is. Before a handoff, and when a prerequisite finishes, read the current plan: once every prerequisite the task still lists is done, set the task you blocked this way back to working or pending, since an explicit blocked task never becomes Ready. A prerequisite the plan no longer lists no longer holds it; a still-listed skipped prerequisite counts as unfinished. Finish successfully only when all actionable work is resolved.
For child-plan ownership rules, read the skill first. Example: ${CHILD_PLAN_EXAMPLE}. Stop if unsupported.`;

const GUIDANCE = `${REPORT_CHECKLIST}
Keep using your canonical planner/task workflow. This tool mirrors it, never replaces it. If not already reported, report at meaningful start/change/delegation/finish boundaries, not on a timer. Repeated guidance alone is not a reason to report again. Activity/idle/age never means completion. Structured/conversation-only plans need no source; never manufacture a file. Document-backed plans may explicitly name their canonical source, subject to report-time read permissions. Authored/Ready is not reviewed/accepted; worker completion is not accepted handoff. Needs-input keeps actual work pending/blocked. Never invent review work or infer progress from file writes.
Tracker updates are not Agent Progress reports. For tracked plan work, explicitly mirror meaningful unreported canonical state at PLAN_READY handoff, review approval, owner approval and work start; do not report again if already current. These are actual canonical states, not events the plugin detects. At PLAN_READY mirror the actionable structure, not implementation completion or approval. Review approval and owner approval are separate; reflect existing canonical gate/work items only, never invent review tasks to report. Work start means actual work, not a dispatch having run.
Conditional native dispatch/tracker hints ask only whether meaningful canonical state remains unreported. They are not report receipts, assignments or evidence of work start, review, approval or completion; already-current state needs no mutation.
${START_HELP}
The tool can retry a read once during brief Store contention; it never automatically replays a report mutation. A busy error is temporary contention, not a receipt or proof of success or loss. Check current progress after contention clears. If still appropriate, deliberately retry the identical full input with the same oid; a changed update needs a fresh oid and current revision.
Blocked tasks may optionally include blocker:{category?,reason?,nextAction?}; categories are decision/dependency/review/external/other. Prose must be nonblank, at most 512 JS code units each, without NUL. Supply purpose-written safe summaries, never private prompts, transcripts or raw tool output; bounds do not redact secrets. Missing parts are unknown. An object completely replaces details; null clears details without resolving status. Omission retains only verified-current details on a continuously blocked task. Groups reject blocker; non-null objects require blocked status. A metadata-only change repeats status:"blocked". Start/revise/staged task entries also accept blocker; staging publishes nothing before commit. Leaving blocked or closing clears details; re-entry/reopen without an explicit object is unknown. Older writers can invalidate optional details: deliberately re-report rather than resurrecting text. Do not send unsupported fields automatically to older tools. Waiting durations are derived from reported status history, not caller input, actual model activity or approval.
Start unrelated objectives as separate plan IDs. Mirror the complete structure once with stable item IDs; groups are not work. Start with op=start, plan/title/items, oid and rev=0. Routine changes send only changes:[{id,status}] with the latest rev and a fresh oid. Batch changes. Status: pending, working, blocked, done, skipped. If work moves back to the prerequisites of a task that is working, mark it blocked with changes:[{id,status:"blocked",blocker:{category:"dependency",reason}}], or set it back to pending if none of its own work was done; leave a task that is already blocked as it is. Before a handoff, and when a prerequisite finishes, read the current plan: once every prerequisite the task still lists is done, set the task you blocked this way back to working or pending, since an explicit blocked task never becomes Ready. A prerequisite the plan no longer lists no longer holds it; a still-listed skipped prerequisite counts as unfinished. Read after compaction/conflict before writing. Retry identical input with the same oid only; altered reuse refuses. Every call needs op, including change; if the host rejects a call with "op: Missing key", resend the same call with op added and the same oid.
Large structures: op=stage with upload/chunk/items (max50/chunk and16KiB/request; at most32 chunks/1000 items), then op=commit with upload/chunks/title and expected rev. Chunks are not a committed plan. Explicitly report limits rather than dropping work. Never truncate a plan or call staging complete. Revise retains item statuses unless explicitly changed. Bind a canonical file using op=bind/source; confirm=true only when its checklist is mirrored. The original document remains authoritative; permission/read failure still commits valid checklist changes with diagnostics.
Coordinator explicitly links a verified child session with op=link, child and assign IDs; pass plan/item IDs in the assignment. Children report assigned items only. Unlinked/unknown children stay independent. Restricted children may be relayed explicitly using attributed child ID after valid linking; this labels the parent reporter honestly, never impersonates a child. Do not loosen child restrictions. Finish is explicit: outcome finished only with actionable work all resolved; cancelled/failed retain unfinished work. Closed plans require explicit coordinator revise/commit with reopen=true. If a plan you were reporting returns closed while in progress or on a reopen, or a plan you started returns not-found, the user may have cancelled, archived or deleted it. Stop reporting to it; do not retry, reopen or recreate it unless the user specifically asks. A reopen refused with conflict or stage-incomplete is recoverable: read the plan and retry at its current revision. For a staged commit, if every chunk already staged is valid for the current revision and intended layout, stage only the missing chunks under that same upload ID; otherwise stage the whole intended set under a fresh upload ID, because chunks stay pinned to the revision they were staged at. Keep reopen=true on every stage and the commit. No inference, passive scraping, document rewriting or hidden assignments.`;
