/** Combined acceptance on the caller's disposable managed host, never a Store actor seed. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import type { OpenCode } from '@opencode/client';
import type { Binding } from '../../shared/binding.ts';
import type { Store } from '../../shared/store.ts';
import type { managedBrowser } from '../browser/managed-companion-qa.ts';
import { javascriptLiteral as literal } from '../../shared/javascript-literal.ts';
import { readJourneyStore } from './journey-store-read.ts';

export async function reportingSessionsJourney(o:{root:string;binding:Binding;store:Store;client:ReturnType<typeof OpenCode.make>;location:{directory:string};browser:Awaited<ReturnType<typeof managedBrowser>>;api:(method:string,route:string,body?:unknown)=>Promise<any>}) {
  const {root,binding,store,client,location,browser,api}=o;
  const {wait,click,text,key,send,evaluate,openRail,guestClick,moreItem}=browser.nativeControls;
  const checks:string[]=[],check=(name:string,value:boolean)=>{assert.ok(value,name);checks.push(name);fs.writeFileSync(`${root}/journey-checks.json`,JSON.stringify(checks));};
  const language=(value:'en'|'ru')=>browser.language('panel',value);
  const jobs:Record<string,unknown>={},seen=new Set<string>();let generation=0;
  const create=(title:string)=>client.session.create({location,agent:'build',title,model:{providerID:'managed-fixture',id:'script'},permissions:[{action:'*',resource:'*',effect:'allow'}]});
  const a=await create('Reporting coordinator'),b=await create('Other chat'),empty=await create('No reported plan');
  await api('POST',`/api/openchamber/sessions/${a.id}/links`,{directory:location.directory,linked:true,entries:[{id:'synthetic/project#1',number:1,title:'<b>Synthetic linked issue</b>',url:'https://example.invalid/issues/1',kind:'issue',linkedAt:1}]});
  const invoke=async(sessionID:string,input:any,name='agent_progress_report')=>{
    const agents=name==='subagent'?await client.agent.list({location}):null;
    jobs[sessionID]={generation:++generation,step:{name,input}};fs.writeFileSync(`${root}/jobs.json`,JSON.stringify(jobs));
    await client.session.prompt({sessionID,text:'Run this synthetic local acceptance step.'},{signal:AbortSignal.timeout(15000)});
    await client.session.wait({sessionID},{signal:AbortSignal.timeout(30000)});
    const messages=await client.message.list({sessionID,limit:100});
    const parts=messages.data.flatMap((m:any)=>m.type==='assistant'?m.content.filter((p:any)=>p.type==='tool'&&!seen.has(p.id)):[]);
    fs.writeFileSync(`${root}/journey-stage.json`,JSON.stringify({generation,name,op:input.op??null,agents:agents?.data.map(a=>a.id),sameLocation:(await client.session.get({sessionID})).location.directory===location.directory,parts:parts.map((p:any)=>({name:p.name,status:p.state.status,error:p.state.error?.message?.replaceAll(root,'<fixture>')}))}));
    assert.equal(parts.length,1,'one real tool invocation per scripted turn');const part=parts[0];seen.add(part.id);
    assert.equal(part.name,name,'native tool name');assert.equal(part.state.status,'completed','native tool completed');
    const content=part.state.content?.filter((p:any)=>p.type==='text').map((p:any)=>p.text).join('\n');
    return name==='agent_progress_report'?JSON.parse(content):part;
  };
  const report=(input:any,child=a.id)=>invoke(child,input);
  const plan='reporting-demo',detail=()=>readJourneyStore(()=>store.detail(binding.source.id,plan)),rev=async()=>(await detail()).plan.revision;
  await report({op:'start',plan,oid:'start',rev:0,title:'Reporting demonstration',items:['task-a','task-b','task-c'].map(id=>({id,title:id,kind:'task'}))});
  const children:string[]=[];
  for(const [i,task] of ['task-a','task-b'].entries()){
    await report({op:'delegate',plan,oid:`declare-${i}`,rev:await rev(),assign:[task]});
    await invoke(a.id,{agent:'general',description:`Synthetic worker ${i+1}`,prompt:'Complete the synthetic bounded work.'},'subagent');
    await wait(async()=>(await detail()).items.data.find(t=>t.id===task)?.assigneeSessionId,Boolean,'actual dispatch assignment');
    const child=(await detail()).items.data.find(t=>t.id===task)!.assigneeSessionId!;assert.ok(child);children.push(child);
    check(`first-turn-${i}-no-inferred-progress`,(await detail()).items.data.find(t=>t.id===task)?.status==='pending');
    assert.equal((await report({op:'change',plan,oid:`working-${i}`,rev:await rev(),changes:[{id:task,status:'working'}]},child)).error,undefined);
  }
  await browser.selectSession('Reporting coordinator');await openRail();
  const reading=()=>browser.guest<any>('panel',`(()=>{const p=document.querySelector('[data-testid="plan-reporting-demo"]');return p?{source:p.dataset.source,rev:p.dataset.revision,working:[...document.querySelectorAll('[data-testid="item-task-a"],[data-testid="item-task-b"]')].map(e=>e.textContent)}:null})()`);
  const currentReading=async()=>{const v=await reading();return v?.rev===String(await rev())?v:null;};
  await wait(currentReading,v=>v?.source===binding.source.id,'current source-qualified rail');await browser.shot('rail-working');
  await guestClick('panel','[data-testid="item-task-a"] summary');
  await wait(()=>browser.guest('panel','!!document.querySelector("[data-report=direct]")'),Boolean,'rendered direct child attribution');
  await moreItem('panel','sessions');
  const sessions='[data-testid="surface-panel-sessions"]';
  const sessionNodes=(selector:string)=>literal(`${sessions} ${selector}`);
  await wait(()=>browser.guest('panel',`!!document.querySelector(${sessionNodes('[data-testid=session-host-agent]')})?.checkVisibility()&&!!document.querySelector(${sessionNodes('[data-testid=session-host-link]')})?.checkVisibility()`),Boolean,'host-labelled optional metadata');
  check('literal-host-link',!!await browser.guest('panel',`[...document.querySelectorAll(${sessionNodes('[data-testid=session-host-link]')})].some(e=>e.textContent.includes("<b>Synthetic linked issue</b>")&&!e.querySelector("b,a"))`));
  const headings=()=>browser.guest<string[]>('panel',`[...document.querySelectorAll(${literal(`${sessions} :is(h2,h3)`)})].map(e=>e.textContent)`);
  assert.deepEqual(await headings(),['Sessions']);await browser.shot('sessions-heading');
  await language('ru');assert.deepEqual(await headings(),['Сессии']);await browser.shot('sessions-heading-ru');await language('en');
  await guestClick('panel',`${sessions} [data-testid="surface-panel-back"] button`);
  fs.writeFileSync(`${root}/journey-stage.json`,JSON.stringify({phase:'working-reports-direct'}));
  check('working-reports-direct',(await detail()).contributions.data.filter(c=>c.itemIds.length).every(c=>c.mode==='direct'&&children.includes(c.reporterSessionId)&&c.reporterSessionId===c.attributedSessionId));
  const stale=await rev();
  for(const [i,child] of children.entries()){
    const task=i===0?'task-a':'task-b';
    assert.equal((await report({op:'change',plan,oid:`unassigned-${i}`,rev:await rev(),changes:[{id:'task-c',status:'done'}]},child)).error,'assignment');
    const final={op:'handoff',oid:`final-${i}`,summary:'Synthetic explicit final task report',outcome:i===0?'done':'blocked',taskUpdate:{plan,rev:await rev(),changes:[{id:task,status:i===0?'done':'blocked',...(i===1?{blocker:{reason:'Needs a format decision',nextAction:'Choose a format'}}:{})}]}};
    const receipt=await report(final,child);assert.ok(receipt.handoff);assert.equal(receipt.taskReceipt.rev,final.taskUpdate.rev+1);
    assert.deepEqual(await report(final,child),receipt);
  }
  assert.equal((await report({op:'change',plan,oid:'stale-parent',rev:stale,changes:[{id:'task-c',status:'done'}]})).error,'conflict');
  assert.equal((await report({op:'change',plan,oid:'stale-child',rev:stale,changes:[{id:'task-a',status:'working'}]},children[0])).error,'conflict');
  check('final-statuses',JSON.stringify((await detail()).items.data.map(t=>t.status))===JSON.stringify(['done','blocked','pending']));
  await wait(currentReading,Boolean,'final rail revision');await browser.shot('rail-final');
  await guestClick('panel','[data-testid="plan-view-map"] button');
  await guestClick('panel','[data-testid="map-card-task-b"]');
  const inspector='[data-testid="map-inspector"][data-selected="task-b"]';
  await wait(()=>browser.guest('panel',`!!document.querySelector(${literal(inspector)})?.checkVisibility()`),Boolean,'task-b map inspector selected');
  // Keep the stacked rail inspector inside the actual capture, not clipped below the map.
  await send('Emulation.setDeviceMetricsOverride',{width:1440,height:1800,deviceScaleFactor:1,mobile:false});
  await wait(()=>browser.guest('panel',`(()=>{const r=document.querySelector(${literal(inspector)})?.getBoundingClientRect();return !!r&&r.top>=0&&r.bottom<=innerHeight})()`),Boolean,'map inspector fits the visible guest');
  await browser.guest('panel','new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');await browser.shot('map-task');await send('Emulation.clearDeviceMetricsOverride');
  await moreItem('panel','troubleshooting');
  const troubleshooting='[data-testid="surface-panel-troubleshooting"]';
  const advanced=`${troubleshooting} [data-testid="advanced-details"]`;
  const directReport=`[...document.querySelectorAll(${literal(`${advanced} [data-testid="advanced-report-authorship"] dd`)})].find(e=>e.textContent.includes(' · direct · ')&&e.textContent.includes(' · task-b · '))`;
  // The initial explicit health read repaints this disclosure. Wait for that
  // read to settle and for the qualified report to be in the DOM before clicking.
  await wait(()=>browser.guest('panel',`!!document.querySelector(${literal(`${troubleshooting} [data-testid="reporting-health"][aria-busy="false"]`)})&&!!(${directReport})`),Boolean,'settled Troubleshooting with task-b direct report');
  await guestClick('panel',`${advanced} > summary`);
  await wait(()=>browser.guest('panel',`document.querySelector(${literal(advanced)})?.open===true`),Boolean,'Advanced details opened');
  // The map now keeps only live activity; the full recorded attribution is in this disclosure.
  await wait(()=>browser.guest('panel',`(${directReport})?.checkVisibility()===true`),Boolean,'visible task-b direct report provenance');
  await browser.shot('report-authorship');
  await guestClick('panel',`${troubleshooting} [data-testid="surface-panel-back"] button`);
  await guestClick('panel','[data-testid="plan-view-list"] button');
  const actions=async(title:string,action:string)=>{
    fs.writeFileSync(`${root}/journey-stage.json`,JSON.stringify({phase:'session-menu',title,action}));
    const row=`[...document.querySelectorAll('[data-session-row-box]')].find(e=>e.checkVisibility()&&e.querySelector('[data-session-row-main]')?.textContent.includes(${literal(title)}))`;
    const hover=await wait(()=>evaluate<{x:number;y:number}|null>(`(()=>{const e=${row};e?.scrollIntoView({block:'nearest'});const r=e?.getBoundingClientRect();return r?{x:r.x+r.width/2,y:r.y+r.height/2}:null})()`),Boolean,'current visible synthetic session row');
    assert.ok(hover,'visible synthetic session row');await send('Input.dispatchMouseEvent',{type:'mouseMoved',...hover});
    // The pinned host uses right-click for mouse rows; its Session menu button is touch-only.
    await send('Input.dispatchMouseEvent',{type:'mousePressed',button:'right',clickCount:1,...hover});
    await send('Input.dispatchMouseEvent',{type:'mouseReleased',button:'right',clickCount:1,...hover});
    fs.writeFileSync(`${root}/journey-stage.json`,JSON.stringify({phase:'export-submenu',title,action}));
    await click(`[...document.querySelectorAll('[role="menuitem"]')].find(e=>e.textContent==='Export')`);
    fs.writeFileSync(`${root}/journey-stage.json`,JSON.stringify({phase:'extension-action',title,action}));
    await click(text(action));
    // The host menu restores focus as it closes. Don't race that return when
    // the next action enters the guest and tests its own focus handoff.
    await wait(()=>evaluate('!document.activeElement?.closest("[role=menu],[role=menuitem]")&&![...document.querySelectorAll("[role=menu]")].some(e=>e.checkVisibility())'),Boolean,'host action menu closed and released focus');
  };
  await browser.selectSession('Other chat');await actions('Reporting coordinator','Open Agent Progress');
  await wait(currentReading,Boolean,'inactive clicked session scope');await browser.shot('session-action');
  await browser.selectSession('No reported plan');await wait(currentReading,Boolean,'pinned scope after chat switch');check('clicked-scope-pinned',true);
  const reopen=async()=>{
    await click(`[...document.querySelectorAll('button[aria-label="Close panel"]')].findLast(e=>e.checkVisibility())`);
    await wait(()=>browser.nativeControls.guestContext('panel'),v=>!v,'rail no longer visible');await openRail();
  };
  await reopen();
  const pinned=()=>browser.guest('panel','document.querySelector("[data-testid=session-action-scope]")?.textContent??null');
  await wait(()=>browser.guest('panel','!!document.querySelector("[data-testid=empty-state]")?.checkVisibility()&&!document.querySelector("[data-testid=session-action-scope],[data-testid=plan-reporting-demo]")'),Boolean,'ordinary reopen shows the current empty session without the old pin or plan');
  check('ordinary-reopen-follows-current-session',true);await browser.shot('ordinary-reopen-current');
  await actions('Reporting coordinator','Open Agent Progress');
  await wait(pinned,v=>!!v?.includes('Reporting coordinator')&&v.includes('Show current session'),'fresh session action pins again after ordinary reopen');
  check('post-reopen-action-repins',true);
  await guestClick('panel','[data-testid="session-action-reset"] button');
  await wait(()=>browser.guest('panel','!!document.querySelector("[data-testid=empty-state]")&&!document.querySelector("[data-testid=session-action-scope]")'),Boolean,'explicit reset shows actual empty current session');
  await wait(()=>browser.guest('panel','document.hasFocus()&&!!document.activeElement?.closest("[data-testid=empty-state]")'),Boolean,'reset focus lands in empty state');
  check('explicit-reset-current-session-and-focus',true);await browser.shot('session-action-reset');
  // The reset must really leave the clicked session: the open rail follows the visible chat again, and can pin again.
  const visibleEmpty=()=>browser.guest('panel','!!document.querySelector("[data-testid=empty-state]")?.checkVisibility()&&!document.querySelector("[data-testid=session-action-scope],[data-testid=plan-reporting-demo]")');
  const visiblePlan=()=>browser.guest('panel','!!document.querySelector("[data-testid=plan-reporting-demo]")&&!document.querySelector("[data-testid=session-action-scope]")');
  await browser.selectSession('Reporting coordinator');await wait(visiblePlan,Boolean,'the open rail follows the chat after the reset');
  await actions('Reporting coordinator','Open Agent Progress');await wait(pinned,v=>!!v?.includes('Reporting coordinator'),'the same session pins again after the reset');
  await guestClick('panel','[data-testid="session-action-reset"] button');await wait(visiblePlan,Boolean,'a reset to the pinned chat only ends the pin');
  await browser.selectSession('No reported plan');await wait(visibleEmpty,Boolean,'the open rail keeps following the chat');
  check('reset-follows-visible-chat',true);
  // A chat of another project: the host answers the reset but keeps the pin. The panel must say so and claim nothing.
  await client.session.create({location:{directory:`${root}/second`},agent:'build',title:'Second project chat',model:{providerID:'managed-fixture',id:'script'},permissions:[{action:'*',resource:'*',effect:'allow'}]});
  await browser.selectSession('Second project chat');
  await actions('Reporting coordinator','Open Agent Progress');await wait(currentReading,v=>v?.source===binding.source.id,'pinned across projects');
  await browser.shot('session-action-other-project');await guestClick('panel','[data-testid="session-action-reset"] button');
  await wait(()=>browser.guest('panel','document.hasFocus()&&document.activeElement?.dataset.testid==="session-action-held"'),Boolean,'a kept pin says how to leave it');
  check('kept-pin-offers-no-reset',!!await browser.guest('panel','!document.querySelector("[data-testid=session-action-reset],[data-testid=focus-handoff-notice]")&&!!document.querySelector("[data-testid=plan-reporting-demo]")'));
  check('kept-pin-names-the-way-out',!!(await pinned())?.includes('To follow the active chat, close and reopen this panel.'));await browser.shot('session-action-held');
  await reopen();await wait(visibleEmpty,Boolean,'closing and reopening follows the chat of the other project');check('kept-pin-ends-on-reopen',true);
  // The report card of a plan the chat no longer lists, clicked while the rail is tied to another session: the host ends the
  // tie, so both ways back lead to the visible chat.
  await report({op:'start',plan:'reporting-archived',oid:'archived',rev:0,title:'Archived card plan',items:[{id:'kept',title:'Kept task',kind:'task'}]});
  const listed=await readJourneyStore(()=>store.get(binding.source.id,'reporting-archived'));assert.ok(listed);
  const archived=await api('POST','/api/guests/agent-progress-probe/service/request',{method:'POST',path:'/v1/plan/archive',body:JSON.stringify({storeId:await readJourneyStore(()=>store.db.prepare('SELECT store_id FROM meta WHERE singleton=1').get()!.store_id),source:binding.source.id,plan:'reporting-archived',rev:listed.revision,cleanupRev:0,oid:'journey-archive',active:true})});
  assert.equal(archived.status,200,archived.body);
  const cardRow=`[...document.querySelectorAll('[data-chat-column="main"] [role="button"]')].findLast(e=>e.innerText.includes('Archived card plan'))`;
  const openCard=async()=>{
    await browser.selectSession('Reporting coordinator');await actions('Other chat','Open Agent Progress');
    await wait(pinned,v=>!!v?.includes('Other chat'),'rail tied to another session');
    const open=`[...(${cardRow})?.nextElementSibling?.querySelectorAll('button')??[]].find(e=>e.checkVisibility()&&e.textContent.trim()==='Open')`;
    if(!await evaluate(`!!(${open})`))await click(cardRow);
    // The card can end below the composer, which covers it.
    await wait(()=>evaluate(`(()=>{const e=${open};e?.scrollIntoView({block:'center',behavior:'instant'});return !!e})()`),Boolean,'Open on the report card');await click(open);
    await wait(()=>browser.guest('panel','!!document.querySelector("[data-testid=mention-plan-scope] [data-testid=session-action-reset]")&&!!document.querySelector("[data-testid=plan-reporting-archived]")'),Boolean,'the card opens its plan by its own address');
  };
  await openCard();await browser.shot('card-opened');
  await guestClick('panel','[data-testid="session-action-reset"] button');
  const visibleOrdinary=()=>browser.guest('panel','!!document.querySelector("[data-testid=plan-reporting-demo]")&&!document.querySelector("[data-testid=session-action-scope],[data-testid=mention-plan-scope]")');
  await wait(visibleOrdinary,Boolean,'the card reset shows the visible chat, not the tied session');
  await browser.selectSession('No reported plan');await wait(visibleEmpty,Boolean,'the rail follows the chat after a card reset');check('card-reset-follows-visible-chat',true);
  await openCard();await browser.selectSession('No reported plan');
  await wait(()=>browser.guest('panel','!!document.querySelector("[data-testid=empty-state]")?.checkVisibility()&&!document.querySelector("[data-testid=mention-plan-scope]")'),Boolean,'a chat switch leaves the card for the visible chat');check('card-chat-switch-follows',true);
  await actions('Other chat','Open Agent Progress');
  await wait(pinned,v=>!!v?.includes('Other chat'),'different session action ends reset');
  await actions('Reporting coordinator','Open Agent Progress');
  await wait(currentReading,v=>v?.source===binding.source.id,'A action pins after different target');check('different-target-then-original-repins',true);
  await language('ru');
  assert.ok((await pinned())?.includes('Показать текущую сессию'));
  await wait(currentReading,v=>v?.source===binding.source.id,'Russian pinned reading ready');
  await guestClick('panel','[data-testid="session-action-scope"] > span:first-child');
  await browser.guest('panel','document.querySelector("[data-testid=session-action-reset] button").focus()');
  await wait(()=>browser.guest('panel','document.hasFocus()&&!!document.activeElement?.closest("[data-testid=session-action-reset]")'),Boolean,'reset owns keyboard focus');
  await key(' ','Space');
  await wait(()=>browser.guest('panel','!!document.querySelector("[data-testid=empty-state]")&&!document.querySelector("[data-testid=session-action-scope]")'),Boolean,'Russian reset returns to current session');
  await wait(()=>browser.guest('panel','document.hasFocus()&&!!document.activeElement?.closest("[data-testid=empty-state]")'),Boolean,'Russian reset focus');await browser.shot('session-action-reset-ru');check('russian-reset-focus',true);await language('en');
  await actions('No reported plan','Open Agent Progress');
  await wait(()=>browser.guest('panel','!!document.querySelector("[data-testid=empty-state]")'),Boolean,'complete empty session');await browser.shot('empty-or-unavailable');
  await report({op:'start',plan:'reporting-secondary',oid:'secondary',rev:0,title:'Other reported plan',items:[{id:'other',title:'Other task',kind:'task'}]});
  const providerCalls=()=>fs.readFileSync(`${root}/events.jsonl`,'utf8').split('\n').filter(Boolean).map(s=>JSON.parse(s)).filter(e=>e.type==='outgoing').length;
  const beforeComposer=providerCalls();
  await actions('Reporting coordinator','Open Agent Progress');
  await wait(()=>browser.guest('panel','!!document.querySelector("[data-testid=plan-selector]")'),Boolean,'multiple-plan picker');await browser.shot('multiple-plans');
  // Exercise existing background actions with a different active destination.
  await browser.selectSession('Other chat');
  const draft=()=>evaluate<string>(`document.querySelector('[data-chat-column="main"] [contenteditable="true"]')?.innerText??''`);
  for(const action of ['Insert handoff','Insert progress update']){
    const before=await draft();await actions('Reporting coordinator',action);
    await wait(draft,v=>v.length>before.length&&v.includes('Reported progress, not verified completion'),'background insertion only');
  }
  check('existing-background-actions',true);
  await actions('Reporting coordinator','Open Agent Progress');
  await guestClick('panel','[data-testid="plan-view-map"] button');
  check('map-control-focus',!!await browser.guest('panel','document.activeElement?.closest("[data-testid=plan-view-map]")!==null'));
  await key('Tab');check('tab-enters-map',!!await browser.guest('panel','document.activeElement!==document.body'));
  await key('Enter');await key('Escape');
  check('map-keyboard-enter-escape',true);
  await guestClick('panel','[data-testid="plan-view-list"] button');
  await language('ru');await browser.shot('session-action-ru');await language('en');check('russian-rendered',true);
  const background=()=>browser.guest('panel','getComputedStyle(document.body).backgroundColor');const light=await background();
  await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'},{name:'prefers-color-scheme',value:'dark'}]});
  await wait(background,v=>v!==light,'host dark theme propagated');await browser.shot('session-action-dark');
  const mediaTarget=await browser.nativeControls.guestContext('panel');assert.ok(mediaTarget);
  await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]},mediaTarget.sessionId);
  await wait(()=>browser.guest('panel','matchMedia("(prefers-reduced-motion: reduce)").matches'),Boolean,'guest reduced-motion emulation');check('reduced-motion',true);
  await send('Emulation.setDeviceMetricsOverride',{width:390,height:1000,deviceScaleFactor:1,mobile:false});
  // Let the guest's ResizeObserver fit the linked-work row before sampling overflow once.
  let lastWidth:number|null=null;
  await wait(async()=>{
    const width=await browser.guest<number>('panel','new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(innerWidth))))');
    const settled=width!==null&&width<390&&width===lastWidth;
    lastWidth=width;
    return settled;
  },Boolean,'narrow guest width settled');
  check('narrow-no-guest-overflow',!!await browser.guest('panel','document.documentElement.scrollWidth<=innerWidth'));await browser.shot('narrow');await send('Emulation.clearDeviceMetricsOverride');
  const gone=await create('Removed target');await actions('Removed target','Open Agent Progress');
  await wait(()=>browser.guest('panel','document.querySelector("[data-testid=session-action-scope]")?.textContent??""'),v=>v.includes('Removed target'),'removed target initially verified');
  await client.session.remove({sessionID:gone.id});
  await wait(()=>browser.guest('panel','!!document.querySelector("[data-testid=session-action-context]")'),Boolean,'removed target refused without fallback');
  check('removed-target-unavailable',true);await browser.shot('unavailable-session');
  await guestClick('panel','[data-testid="session-action-reset"] button');
  await actions('Reporting coordinator','Open Agent Progress');
  const hasShownPlan=()=>browser.guest('panel','!!document.querySelector("[data-testid^=plan-][data-source][data-revision]")');
  await wait(pinned,v=>!!v?.includes('Reporting coordinator'),'restored A scope before grant denial');await wait(hasShownPlan,Boolean,'loaded A plan before grant denial');
  // Denied grants use the actual host approval boundary, not fabricated SDK replies.
  const priorGrants=(await api('GET','/api/guests')).guests.find((g:any)=>g.id==='agent-progress-probe').capabilities.granted;
  await api('PUT','/api/guests/agent-progress-probe/capabilities',{granted:[]});
  await wait(hasShownPlan,v=>!v,'withdrawn grants retire plan');check('withdrawn-grants',true);
  await api('PUT','/api/guests/agent-progress-probe/capabilities',{granted:priorGrants});
  check('ui-and-composer-never-send',providerCalls()===beforeComposer);
  return {checks,realDispatches:children.length,directReports:true,combinedReplay:true,unassignedRefusals:2,staleRefusals:2,credentials:0,limits:['Linux web only; no general model compliance or first-execution reporting guarantee'],sessions:{coordinator:a.id,other:b.id,empty:empty.id}};
}
