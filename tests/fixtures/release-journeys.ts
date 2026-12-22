/** Joined release acceptance on an owned, isolated real host and tracked built entries. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { javascriptLiteral } from '../../shared/javascript-literal.ts';
import { storageError } from '../../shared/store.ts';
import type { reportingSessionsJourney } from './reporting-sessions-journey.ts';
import { readJourneyStore } from './journey-store-read.ts';

export async function releaseJourneys(o:Parameters<typeof reportingSessionsJourney>[0]) {
  const {root,binding,store,client,location,browser}=o;
  const {wait,openRail,openBoard,openSetup,guestClick,holdNextServiceReply,send,evaluate}=browser.nativeControls;
  const checks:string[]=[];
  const check=(id:string,ok:boolean)=>{assert.ok(ok,id);checks.push(id);fs.writeFileSync(`${root}/release-checks.json`,JSON.stringify(checks));};
  const stage=(phase:string)=>fs.writeFileSync(`${root}/journey-stage.json`,JSON.stringify({phase}));
  const jobs=JSON.parse(fs.readFileSync(`${root}/jobs.json`,'utf8'));let generation=1000;
  const create=(title:string)=>client.session.create({location,agent:'build',title,model:{providerID:'managed-fixture',id:'script'},permissions:[{action:'*',resource:'*',effect:'allow'}]});
  const a=await create('Release coordinator'),b=await create('Release inbox reviewer');
  const invoke=async(sessionID:string,input:any,name='agent_progress_report',during?:()=>Promise<void>)=>{
    const before=(await client.message.list({sessionID,limit:100})).data.flatMap((m:any)=>m.type==='assistant'?m.content.map((p:any)=>p.id):[]);
    jobs[sessionID]={generation:++generation,step:{name,input}};fs.writeFileSync(`${root}/jobs.json`,JSON.stringify(jobs));
    await client.session.prompt({sessionID,text:'Run the synthetic release acceptance step.'},{signal:AbortSignal.timeout(15000)});
    if(during)await during();
    await client.session.wait({sessionID},{signal:AbortSignal.timeout(40000)});
    const parts=(await client.message.list({sessionID,limit:100})).data.flatMap((m:any)=>m.type==='assistant'?m.content.filter((p:any)=>p.type==='tool'&&!before.includes(p.id)):[]);
    assert.equal(parts.length,1,'one actual native tool call');assert.equal(parts[0].name,name);assert.equal(parts[0].state.status,'completed');
    return name==='agent_progress_report'?JSON.parse(parts[0].state.content.filter((p:any)=>p.type==='text').map((p:any)=>p.text).join('\n')):parts[0];
  };
  const report=(input:any,sessionID=a.id)=>invoke(sessionID,input);
  const plan='plan-alpha',detail=()=>readJourneyStore(()=>store.detail(binding.source.id,plan)),rev=async()=>(await detail()).plan.revision;
  const get=(id:string)=>readJourneyStore(()=>store.get(binding.source.id,id));
  const planNode='[data-testid="plan-plan-alpha"]';
  const reading=()=>browser.guest<any>('panel',`(()=>{const p=document.querySelector('${planNode}');return p?{source:p.dataset.source,revision:p.dataset.revision,delegation:p.dataset.delegation}:null})()`);
  const intent=async(state:string,hook?:string)=>{
    await wait(async()=>{const v=await reading();return v?.source===binding.source.id&&v.revision===String(await rev())&&v.delegation===state;},Boolean,`release intent ${state}`);
    if(hook)await wait(()=>browser.guest('panel',`!!document.querySelector('${planNode} [data-testid="${hook}"]')`),Boolean,hook);
  };
  stage('release-pending-cancelled');
  await report({op:'start',plan,oid:'release-start',rev:0,title:'Release synthetic plan',items:['task-a','task-b','task-c'].map(id=>({id,title:id,kind:'task'}))});
  await browser.selectSession('Release coordinator');
  // The sessions journey ends with a pinned action and withdrawn, then restored grants. The host reloads the frame for that
  // and keeps the rail tied to the pinned session, but no longer sends the item. Closing the rail ends the tie.
  if(await browser.nativeControls.guestContext('panel')){
    await browser.nativeControls.click(`[...document.querySelectorAll('button[aria-label="Close panel"]')].findLast(e=>e.checkVisibility())`);
    await wait(()=>browser.nativeControls.guestContext('panel'),v=>!v,'tied rail closed');
  }
  await openRail();
  await report({op:'delegate',plan,oid:'release-pending',rev:await rev(),assign:['task-a']});
  await intent('waiting','delegation-pending');await browser.shot('release-intent-pending');
  check('plan-and-task-hooks-source-revision',!!await browser.guest('panel',`(()=>{const p=document.querySelector('${planNode}'),t=p?.querySelector('[data-testid="item-task-a"]');return p?.dataset.source===${javascriptLiteral(binding.source.id)}&&p.dataset.revision===${javascriptLiteral(String(await rev()))}&&!!t})()`));
  check('pending-note-no-status-or-assignee',(await detail()).items.data.every(i=>i.status==='pending'&&!i.assigneeSessionId));
  await report({op:'delegate',plan,oid:'release-cancel',rev:await rev(),assign:[]});await intent('clear');
  check('cancelled-clears-note',!await browser.guest('panel',`!!document.querySelector('${planNode} [data-testid="delegation-pending"]')`));
  stage('release-reserved-parallel');
  await report({op:'delegate',plan,oid:'release-a',rev:await rev(),assign:['task-a']});
  const first=await invoke(a.id,{agent:'general',description:'Release first worker',prompt:'Complete synthetic bounded work.'},'subagent');
  const background=first.state.metadata?.status==='running';
  const childA=(await detail()).items.data.find(i=>i.id==='task-a')!.assigneeSessionId!;assert.ok(childA);
  await report({op:'delegate',plan,oid:'release-b',rev:await rev(),assign:['task-b']});
  const holds=['hold-binding','hold-children'].map(name=>`${root}/${name}`);for(const hold of holds)fs.writeFileSync(hold,'synthetic barrier');
  try{
    await invoke(a.id,{agent:'general',description:'Release second worker',prompt:'Complete synthetic bounded work.'},'subagent',async()=>{
      await wait(()=>readJourneyStore(()=>{
        try { return store.db.prepare('SELECT dispatch FROM runs_intents WHERE source=? AND parent=?').get(binding.source.id,a.id)?.dispatch; }
        catch (error) {
          if (error instanceof Error && 'code' in error && error.code==='ERR_SQLITE_ERROR') throw storageError(error);
          throw error;
        }
      }),Boolean,'real reserved dispatch');
      // The child exists and is held at its first model call, so it has done nothing yet.
      await wait(async()=>fs.readFileSync(`${root}/events.jsonl`,'utf8').split('\n').filter(line=>line.includes('"child-barrier"')).length,v=>v===1,'reserved child held at its start');
      const assignee=async()=>(await detail()).items.data.find(i=>i.id==='task-b')!.assigneeSessionId;
      await intent('waiting','delegation-pending');await browser.shot('release-intent-reserved');check('reserved-still-unassigned',!await assignee());
      fs.unlinkSync(holds[0]!);
      // A background call returns now, and the running child is assigned. A foreground call returns only when the child ends.
      if(background)await wait(assignee,Boolean,'a background child is assigned while it still runs');
      else check('running-child-still-reserved',!await assignee());
      await report({op:'change',plan,oid:'release-a-working',rev:await rev(),changes:[{id:'task-a',status:'working'}]},childA);
      check('parallel-sibling-direct-report-before-binding',(await detail()).items.data.find(i=>i.id==='task-a')!.reporterSessionId===childA);
      fs.unlinkSync(holds[1]!);
    });
  }finally{for(const hold of holds)fs.rmSync(hold,{force:true});}
  const childB=(await detail()).items.data.find(i=>i.id==='task-b')!.assigneeSessionId!;assert.ok(childB&&childA!==childB);
  await report({op:'change',plan,oid:'release-b-working',rev:await rev(),changes:[{id:'task-b',status:'working'}]},childB);
  check('two-real-children-direct',(await detail()).items.data.slice(0,2).every(i=>i.reporterSessionId===i.assigneeSessionId));
  stage('release-intent-refused');
  await report({op:'delegate',plan,oid:'release-refuse',rev:await rev(),assign:['task-c']});
  await report({op:'change',plan,oid:'release-touch',rev:await rev(),changes:[{id:'task-c',status:'pending'}]});
  await invoke(a.id,{agent:'general',description:'Release refused worker',prompt:'Complete synthetic bounded work.'},'subagent');
  await intent('refused','delegation-refused');check('conflict-refusal-no-assignment',!(await detail()).items.data.find(i=>i.id==='task-c')!.assigneeSessionId);
  await browser.shot('release-intent-conflict');
  stage('release-labelled-native-dispatches');
  const labelledPlan='release-labels';
  const labelled=()=>get(labelledPlan);
  await report({op:'start',plan:labelledPlan,oid:'labels-start',rev:0,title:'Labelled native workers',
    items:['lint','docs'].map(id=>({id,title:id,kind:'task'}))});
  for(const label of ['lint','docs']){
    const reply=await report({op:'delegate',plan:labelledPlan,oid:`declare-${label}`,rev:1,label,assign:[label]});
    check(`native-declare-${label}`,reply.labelledDelegation?.label===label&&reply.labelledDelegation.state==='pending'&&!reply.delegation);
  }
  const children=new Map<string,string>();
  for(const label of ['docs','lint']){
    await invoke(a.id,{agent:'general',description:`[ap:${label}] Check synthetic ${label}`,prompt:'Complete synthetic bounded work.'},'subagent');
    const child=await wait(async()=>(await labelled())?.items.find(i=>i.id===label)?.assigneeSessionId,Boolean,`verified native ${label} assignment`);
    assert.ok(typeof child==='string');
    const identity=await client.session.get({sessionID:child});
    check(`native-bind-${label}`,identity.parentID===a.id&&identity.projectID===a.projectID&&identity.location.directory===location.directory);
    children.set(label,child);
  }
  check('native-distinct-labelled-children',children.get('docs')!==children.get('lint'));
  const rejected=await report({op:'change',plan:labelledPlan,oid:'sibling-report',rev:3,changes:[{id:'lint',status:'done'}]},children.get('docs')!);
  check('native-labelled-sibling-report-refused',rejected.error==='assignment'&&(await labelled())?.revision===3);
  stage('release-atomic-finish');
  const finishPlan='release-finish';
  await report({op:'start',plan:finishPlan,oid:'finish-start',rev:0,title:'Atomic finish demonstration',items:[{id:'finish-task',title:'Finish task',kind:'task'}]});
  await report({op:'change',plan:finishPlan,oid:'finish-race',rev:1,changes:[{id:'finish-task',status:'working'}]});
  const stale=await report({op:'finish',plan:finishPlan,oid:'finish-stale',rev:1,outcome:'finished',changes:[{id:'finish-task',status:'done'}]});
  const afterStale=await get(finishPlan);
  check('atomic-finish-conflict-no-mutation',stale.error==='conflict'&&afterStale?.revision===2&&afterStale.lifecycle==='active');
  const finish={op:'finish',plan:finishPlan,oid:'finish-atomic',rev:2,outcome:'finished',changes:[{id:'finish-task',status:'done'}]};
  const receipt=await report(finish);const finished=(await get(finishPlan))!;
  check('real-atomic-finish-one-revision',receipt.rev===3&&finished.lifecycle==='finished'&&finished.items[0].status==='done');
  check('real-atomic-finish-replay',JSON.stringify(await report(finish))===JSON.stringify(receipt)&&(await get(finishPlan))?.revision===3);
  stage('release-source-wide-inbox');
  await report({op:'start',plan:'release-decisions',oid:'decisions',rev:0,title:'Source-wide review',items:['review-one','review-two','review-three'].map(id=>({id,title:id,kind:'task',status:'blocked',blocker:{category:id==='review-two'?'review':'decision',reason:'Synthetic choice required',nextAction:'Choose a synthetic format'}}))},b.id);
  // The rail keeps its Needs you list in the footer bar's sheet; its entry opens it. The entry is not painted until the
  // rail reads the new plan, and a change of reading closes the sheet, so open it from inside each wait, never once up front.
  const openNeedsYou=async()=>{
    const state=await browser.guest<string|null>('panel','document.querySelector("[data-testid=needs-you-toggle]")?.getAttribute("aria-expanded")??null');
    if(state==='false')await guestClick('panel','[data-testid="needs-you-toggle"]');
    return state==='true';
  };
  await wait(async()=>await openNeedsYou()&&await browser.guest('panel','!!document.querySelector("[data-testid=needs-you-other-plans] button")'),Boolean,'other plans offered in the sheet');
  await guestClick('panel','[data-testid="needs-you-other-plans"] button');
  await wait(()=>browser.guest('panel','document.querySelector("[data-testid=needs-you-count]")?.getAttribute("data-count")'),v=>v==='3','three source-wide inbox tasks');
  check('source-wide-inbox-three-outside-current-session',true);await browser.shot('release-inbox');
  for(const locale of ['ru','zh-CN'] as const){
    await browser.language('panel',locale);
    await wait(()=>browser.guest('panel','document.querySelector("[data-testid=needs-you-heading]")?.textContent'),v=>!!v?.includes(locale==='ru'?'Нужно ваше участие':'需要你'),'translated inbox heading');
    await browser.shot(`release-inbox-${locale}`);check(`inbox-${locale}`,true);
  }
  const inboxRow='[data-testid="needs-you-row"][data-plan="release-decisions"][data-task="review-one"]';
  const openRow=`${inboxRow} > button`;
  await guestClick('panel',openRow);
  await guestClick('panel',`${inboxRow} [data-testid="needs-you-open-session"] button`);
  await wait(()=>evaluate('document.querySelector("[data-session-row-box][aria-current=page]")?.innerText.includes("Release inbox reviewer")'),Boolean,'inbox action opens the reported session');
  const requestedPlan='[data-testid="plan-release-decisions"]';
  await wait(()=>browser.guest('panel',`document.querySelector(${javascriptLiteral(requestedPlan)})?.dataset.source===${javascriptLiteral(binding.source.id)}&&!!document.querySelector(${javascriptLiteral(`${requestedPlan} [data-testid="item-review-one"]`)})`),Boolean,'source-qualified reviewer plan and task available');
  await wait(openNeedsYou,Boolean,'Needs you sheet open');
  // The rail reveals the current plan's canonical task, then restores focus
  // to the expanded inbox row. Observe the actual transient reveal focus.
  await browser.guest('panel',`(()=>{delete window.fixtureTaskReveal;
    function reveal(e){const target=e.target,plan=target?.closest(${javascriptLiteral(requestedPlan)});
      if(target?.matches('[data-testid="item-review-one"][data-nav-target]')&&plan?.dataset.source===${javascriptLiteral(binding.source.id)}){
        window.fixtureTaskReveal=true;document.removeEventListener('focusin',reveal);
      }}
    document.addEventListener('focusin',reveal);return true})()`);
  await guestClick('panel',openRow);
  await wait(()=>browser.guest('panel',`window.fixtureTaskReveal===true&&document.querySelector(${javascriptLiteral(openRow)})?.getAttribute('aria-expanded')==='true'`),Boolean,'source-qualified canonical task reveal');
  check('task-reveal-source-qualified',true);
  await browser.shot('release-task-reveal-zh-CN');
  await openBoard();
  await browser.language('page','zh-CN');
  await openSetup('page');
  await wait(()=>browser.guest('page','!!document.querySelector("[data-testid=surface-panel-setup] [data-testid=setup-disable] button")?.checkVisibility()'),Boolean,'Chinese configured Setup');
  check('setup-zh-CN',!!await browser.guest('page','document.documentElement.lang==="zh-CN"&&!!document.querySelector("[data-testid=setup-panel]")'));
  await browser.shot('release-setup-zh-CN');
  stage('release-session-held-reply');
  await browser.selectSession('Release coordinator');await openRail();
  await wait(reading,v=>v?.source===binding.source.id,'coordinator before held reply');
  const hold=await holdNextServiceReply('/v1/plans');
  try{
    await hold.wait();
    await browser.selectSession('Release inbox reviewer');
    await wait(()=>browser.guest('panel','!!document.querySelector("[data-testid=plan-release-decisions]")&&!document.querySelector("[data-testid=plan-plan-alpha]")'),Boolean,'new session while old reply held');
    await hold.release();
    await browser.guest('panel','new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
    check('session-switch-retires-held-reply',!await browser.guest('panel',`!!document.querySelector('${planNode}')`));
    await browser.shot('release-session-held-reply');
  }finally{await hold.release();}
  stage('release-browser-reconnect');
  await send('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:-1,uploadThroughput:-1});
  await wait(()=>evaluate('navigator.onLine'),v=>v===false,'browser is actually offline');
  await send('Network.emulateNetworkConditions',{offline:false,latency:0,downloadThroughput:-1,uploadThroughput:-1});
  await browser.reloadChat();
  // A document load precedes the host's retained-panel hydration. Wait for the
  // actual session selection before touching its toggle, not an old guest target.
  await wait(()=>evaluate('document.querySelector("[data-session-row-box][aria-current=page]")?.innerText.includes("Release inbox reviewer")'),Boolean,'reloaded host session hydrated');
  await browser.selectSession('Release inbox reviewer');await openRail();
  await wait(()=>browser.guest('panel','!!document.querySelector("[data-testid=plan-release-decisions]")&&!document.querySelector("[data-testid=plan-plan-alpha]")'),Boolean,'fresh host reconnect reading');
  check('browser-reconnect-current-session',true);await browser.shot('release-reconnect');
  stage('release-discovery');
  const discovery = 'release-discovery';
  const started = await report({ op: 'start', plan: discovery, oid: 'start-discovery', rev: 0, title: 'Installer follow-up',
    items: [{ id: 'setup', title: 'Check installer', kind: 'task' }, { id: 'migration', title: 'Repair migration', kind: 'task' }] }, b.id);
  assert.equal(started.rev, 1);
  const linked = await report({ op: 'relate', plan: discovery, oid: 'link-origin', rev: 1, item: 'migration', action: 'set',
    relation: { kind: 'discovered-from', plan: discovery, item: 'setup' } }, b.id);
  check('installed-companion-discovery', linked.rev === 2 &&
    (await readJourneyStore(() => store.detail(binding.source.id, discovery))).items.data.some(i => i.id === 'migration' && i.discoveredFrom === 'setup'));
  return {checks,realDispatches:3,parallelChildren:2,atomicFinish:{conflict:true,replay:true,oneRevision:true},intentStates:['pending','reserved','cancelled','refused'],limits:['Host/source switching with a held reply remain unexecuted; not certified by this journey.','Reconnect covers browser transport plus reload, not host-process restart or mobile relay.','Linux web only; physical phone acceptance is owner-only.']};
}
