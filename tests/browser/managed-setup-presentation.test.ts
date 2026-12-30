// Setup's real block on the fake page; layout and focus use the rendered drivers.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as steps from '../../ui/shared/setup-steps.ts';
import * as copy from '../../ui/shared/managed-copy.ts';
import {setupCopy} from '../../ui/shared/setup-copy.ts';
import {managedFreshStepFixtures} from '../fixtures/managed-fresh-steps.ts';
import {nodes,paintSetup,texts} from './setup-render-harness.ts';
import type {ManagedFreshStepProgress} from '../../shared/managed-steps.ts';

function render(progress?:ManagedFreshStepProgress,locale='en',diagnostics:string[]=[],invalid=false,initial=false,legacy?: 'verified' | 'unverified',
  options: { defaultStoreRoot?: unknown; refusal?: string } = {}){
  const sent: Array<{method: string;path: string;body: unknown}> = [];
  let statusReads=0;
  const shown=paintSetup({configured:!initial,separateLifecycle:false,captureEnabled:legacy==='verified'?true:null,verified:legacy==='verified'||!!progress,diagnostics,
    delivery:{kind:'managed',revision:1,managedMigrationSteps:1,managedFreshSteps:1,...(!legacy?{planKind:'fresh'}:{}),
       configuration:initial?'unconfigured':invalid?'invalid':'configured',migration:initial?'none':invalid?'unavailable':legacy||progress?.state==='complete'?'complete':'pending',
      mode:'unknown',observation:'unknown',expectedVersion:null,defaultStoreRoot:options.defaultStoreRoot,...(progress?{freshProgress:progress}:{})}},
  locale,{requestSetup(){statusReads++;},
    service(){return {async serviceRequest(q:{method:string;path:string;body:string}){
      sent.push({...q,body:JSON.parse(q.body)});
      assert.ok(options.refusal,'unexpected service call');
      return {status:409,body:JSON.stringify({version:2,disposition:'refused',progress:null,inspection:null,
        error:{stage:'store',code:options.refusal},accounting:{securitySpawns:0,elapsedMs:0}})};
    }};}});
  const folder=()=>shown.node('setup-storeRoot').querySelector('input')!;
  return {...shown,sent,folder,enter(value:string){folder().value=value;folder().fire('input');},statusReads:()=>statusReads};
}

const defaultStoreRoot='/example/opencode/openchamber-progress';
const opening = (locale: string, options?: Parameters<typeof render>[6]) => render(undefined,locale,[],false,true,undefined,options);
test('fresh setup shows the actual recommended folder before inspection without prefilling it', async ()=>{
  const shown=opening('en',{defaultStoreRoot,refusal:'foreign-files'});
  assert.ok(texts(shown.node('setup-default-folder')).includes(defaultStoreRoot));
  assert.equal(shown.folder().value,'');
  assert.deepEqual(shown.sent,[]);
  assert.equal(shown.statusReads(),0);
  shown.press('setup-inspect');
  await new Promise<void>(resolve=>setImmediate(resolve));
  assert.deepEqual(shown.sent,[{method:'POST',path:'/v1/setup/managed-step',body:{version:2,action:'inspect'}}]);
  assert.ok(!opening('en').has('setup-default-folder'),'older services do not get a guessed path');
  assert.ok(!opening('en',{defaultStoreRoot:'not/an/absolute/path'}).has('setup-default-folder'));
});

for(const locale of ['en','ru','zh-CN'])test(`fresh ${locale}: relative and filesystem-root guidance adds no requests or new path rules`,async ()=>{
  const shown=opening(locale,{defaultStoreRoot,refusal:'managed-migration-conflict'}), words=copy.freshFolderCopy(locale);
  shown.enter('progress/data');
  assert.equal(shown.node('setup-folder-hint').textContent,words.relative);
  shown.press('setup-inspect');
  assert.equal(shown.sent.length,0);
  assert.equal(shown.statusReads(),0);
  for(const root of ['/','C:\\']){
    shown.enter(root);
    assert.equal(shown.node('setup-folder-hint').textContent,words.root);
  }
  assert.equal(shown.sent.length,0);
  shown.press('setup-inspect');
  await new Promise<void>(resolve=>setImmediate(resolve));
  assert.deepEqual(shown.sent.map(q=>q.body),[{version:2,action:'inspect',storeRoot:'C:\\'}],'root advice never changes server admission');
});

for(const [code,key] of [['managed-migration-conflict','conflict'],['managed-path-unverified','path'],['path-unverified','path'],
  ['managed-selection-conflict','selection'],['foreign-files','foreign'],['store-permissions','permissions'],
  ['EACCES','permissions'],['symlink-escape','link']] as const)test(`initial folder review: ${code} keeps its code and shows actionable guidance`,async ()=>{
  const shown=opening('en',{defaultStoreRoot,refusal:code});
  shown.enter('/example/custom folder');
  assert.equal(shown.node('setup-folder-hint').textContent,'');
  assert.deepEqual(shown.sent,[]);
  shown.press('setup-inspect');
  await new Promise<void>(resolve=>setImmediate(resolve));
  assert.deepEqual(shown.sent,[{method:'POST',path:'/v1/setup/managed-step',body:{version:2,action:'inspect',storeRoot:'/example/custom folder'}}]);
  const failure=shown.paint().hook('setup-migration-failure');
  assert.equal(failure?.dataset.code,code);
  assert.ok(texts(failure!).includes(copy.freshFolderCopy('en')[key]));
  assert.equal(shown.statusReads(),1,'only the existing status reread after failure');
});

for(const locale of ['en','ru','zh-CN'])test(`fresh ${locale}: initial technical facts remain reachable in one disclosure, recording stays outside`,()=>{
  const shown=render(undefined,locale,[],false,true),text=copy.managedCopy(locale);
  const disclosure=shown.node('setup-details');
  assert.equal(disclosure.tagName,'DETAILS');
  assert.equal(disclosure.children[0].tagName,'SUMMARY');
  assert.equal(disclosure.children[0].textContent,text.details);
  const within=nodes(disclosure),facts=texts(disclosure).join(' ');
  for(const fact of [text.unconfigured,text.unknown,text.observation,text.privilege,text.lifecycle,text.reach])assert.ok(facts.includes(fact),'moved fact is retained');
  assert.ok(shown.has('managed-capture-control'));
  assert.ok(!within.some(n=>n.dataset.testid==='managed-capture-control'),'recording is visible before opening the disclosure');
  assert.ok(shown.has('setup-storeRoot'));
  assert.ok(shown.has('setup-inspect'));
  assert.ok(shown.all.indexOf(shown.node('setup-inspect'))<shown.all.indexOf(disclosure));
});

for(const locale of ['en','ru','zh-CN'])test(`managed ${locale}: verification and recording lead before technical details`,()=>{
  const words=copy.managedCopy(locale);
  for (const [state, diagnostics, status, next] of [
    ['unverified',['managed-migration-conflict'],words.unverified,words.conflict],
    ['unverified',[],words.unverified,words.checkFolders],
    ['verified',[],words.ready,words.on],
  ] as const){
    const shown=render(undefined,locale,[...diagnostics],false,false,state);
    const disclosure=shown.node('setup-details');
    const facts=texts(disclosure);
    const lead=shown.all.slice(1,shown.all.indexOf(disclosure)).map(n=>n.ownText).filter(Boolean);
    assert.equal(lead[0],status);
    assert.ok(lead.includes(next),'recovery or recording is visible');
    const tail=shown.exports.setupStatusTail({mode:'unknown',observation:'unknown'},locale);
    for (const fact of [words.configured,words.complete,words.unknown,tail.fullAccess,tail.restart!,tail.reload!]) assert.ok(facts.includes(fact));
    for (const gone of [words.observation,words.privilege,words.lifecycle,words.reach]) assert.ok(!facts.includes(gone),'the long paragraphs leave a configured store\'s details');
    assert.ok(!facts.includes(next),'no duplicate lead guidance');
    if (state==='verified') assert.ok(shown.all.indexOf(shown.node('setup-disable'))<shown.all.indexOf(disclosure));
  }
});

const prepared=managedFreshStepFixtures().replies.prepared.progress!;
for (const [store, missing, source] of [['create',true,'create'],['create',false,'create'],['retain',false,'create'],['retain',false,'reuse']] as const)
test(`fresh groups ${store}/${missing}/${source}: frozen order, durable completion and stopped states`,()=>{
  const fixture=managedFreshStepFixtures(store,missing,source),plan=fixture.review.plan;
  const before=structuredClone(plan),groups=steps.freshStepGroups(plan);
  assert.deepEqual(groups.flatMap(g=>g.steps),plan,'every internal step belongs to exactly one contiguous group');
  assert.deepEqual(groups.map(g=>g.id),store==='create'?['folder','connect','record','check']:['folder','connect','check']);
  assert.equal(groups[0].existingFolder,!missing);
  assert.ok(groups.every(g=>g.state==='pending'));
  for(let at=1;at<plan.length;at++){
    for(const state of ['pending','running','paused','failed','abandoned'] as const){
      const p:ManagedFreshStepProgress={...fixture.replies.prepared.progress!,step:plan[at],lastCompleted:plan[at-1],state,worker:state==='running'?'active':'idle'};
      const shown=steps.freshStepGroups(plan,p),current=shown.findIndex(g=>g.steps.some(s=>s.name===plan[at].name));
      assert.equal(shown[current].state,state==='pending'?'paused':state,'a partly finished or reopened group is not complete');
      assert.ok(shown.slice(0,current).every(g=>g.state==='complete'));
      assert.ok(shown.slice(current+1).every(g=>g.state==='pending'));
    }
  }
  const completed=steps.freshStepGroups(plan,{...fixture.replies.prepared.progress!,state:'complete',step:null,lastCompleted:plan.at(-1)!});
  assert.ok(completed.every(g=>g.state==='complete'));
  assert.deepEqual(plan,before,'presentation never mutates the frozen plan');
});

for(const locale of ['en','ru','zh-CN'])test(`fresh ${locale}: last-action stage and bounded code remain visible beside localized guidance`,()=>{
  const code='managed-step-deadline',stage='create-store';
  const p:ManagedFreshStepProgress={...prepared,state:'failed',sequence:2,step:{name:stage,batch:0},
    lastCompleted:{name:'store-directory',batch:0},diagnostic:{stage,code},recovery:'resume'};
  const shown=render(p,locale),text=copy.managedFamilyStepCopy('fresh',locale);
  assert.ok(shown.text.includes(code),'support code must be visible, not only a data attribute');
  assert.ok(shown.text.includes(text.stoppedAt(text.stages[stage]!)));
  const guidance=copy.managedErrorText(code,locale,'fresh');assert.ok(guidance);
  assert.ok(shown.text.includes(guidance));
});

for(const locale of ['en','ru','zh-CN'])test(`fresh ${locale}: partial-folder guidance is resource-based, not repeated by error copy`,()=>{
  const partial=copy.managedFreshCopy(locale).partial;
  for(const code of ['managed-migration-conflict','storage'] as const){
    const p:ManagedFreshStepProgress={...prepared,state:'failed',sequence:2,step:{name:'create-store',batch:0},
      lastCompleted:{name:'store-directory',batch:0},diagnostic:{stage:'create-store',code},recovery:'resume'};
    const shown=render(p,locale);
    assert.equal(shown.text.split(partial).length-1,1,'one checkpoint-backed retention message');
    assert.ok(shown.has('setup-fresh-partial'));
  }
});

for(const locale of ['en','ru','zh-CN'])test(`fresh ${locale}: no partial-folder claim before storage creation`,()=>{
  const partial=copy.managedFreshCopy(locale).partial;
  const beforeFolder:ManagedFreshStepProgress={...prepared,state:'failed',diagnostic:{stage:'store-directory',code:'storage'},recovery:'resume'};
  assert.equal(render(beforeFolder,locale).text.includes(partial),false,'no storage checkpoint yet');
  const preMarker=render(undefined,locale,['managed-binding-invalid'],true);
  assert.equal(preMarker.text.includes(partial),false,'an invalid marker is not a store-folder claim');
  assert.equal(preMarker.has('setup-fresh-partial'),false);
});

for(const locale of ['en','ru','zh-CN'])test(`fresh ${locale}: read failure qualifies the completed card without displacing it`,()=>{
  const pending:ManagedFreshStepProgress={...prepared,sequence:3,step:{name:'expectation',batch:0},lastCompleted:{name:'create-store',batch:0}};
  const f=copy.managedFreshCopy(locale);
  const pendingShown=render(pending,locale,['EBUSY']);
  assert.ok(pendingShown.has('setup-migration-continue'));
  assert.ok(pendingShown.has('setup-migration-capture-warning'));
  assert.ok(!pendingShown.text.includes(f.completedReadUnavailable));
  const complete:ManagedFreshStepProgress={...pending,sequence:8,state:'complete',step:null,lastCompleted:{name:'reconcile',batch:0},recovery:'none'};
  const shown=render(complete,locale,['EACCES']);
  assert.ok(shown.has('setup-migration-progress'),'durable completion survives an unavailable capture observation');
  assert.equal(shown.node('setup-migration-heading')?.textContent,f.titles.complete);
  assert.equal(shown.text.includes(f.partial),false);
  assert.equal(shown.has('setup-migration-resume'),false);
  assert.ok(shown.has('setup-migration-capture-warning'),'completion with unknown recording keeps the warning');
  assert.ok(!shown.has('setup-recording-state'),'the warning already explains that recording is unconfirmed');
  assert.ok(shown.has('setup-migration-status'),'completion with unknown recording offers a status check');
  for (const [view, action] of [[pendingShown,'setup-migration-continue'],[shown,'setup-migration-status']] as const) {
    const i=(hook:string)=>view.all.indexOf(view.node(hook));
    assert.ok(i('setup-migration-heading')<i('setup-migration-capture-warning'));
    assert.ok(i('setup-migration-capture-warning')<i('setup-fresh-groups') && i('setup-fresh-groups')<i(action));
    assert.ok(i(action)<i('setup-details'));
    const facts=nodes(view.node('setup-details'));
    for (const hook of ['setup-fresh-plan','managed-load-observation','setup-disclosure']) assert.ok(facts.includes(view.node(hook)));
    assert.ok(!view.has('managed-capture-control'));
  }
  const warning=shown.node('setup-migration-capture-warning');
  assert.ok(texts(warning).includes(f.completedReadUnavailable));
  const card=shown.node('setup-migration-progress');
  const cardTexts=texts(card);
  assert.equal(cardTexts.filter(t=>t===f.completedReadUnavailable).length,1);
  assert.ok(!cardTexts.includes(f.recording.unknown));
  assert.ok(!shown.text.includes(f.warn.create.unknown.body),'completion never asks to finish the finished operation');
  const noDiagnostic=render(complete,locale);
  assert.ok(!noDiagnostic.has('setup-recording-state'));
  assert.ok(noDiagnostic.text.includes(f.completedRecording.unknown));
  assert.ok(!noDiagnostic.text.includes(f.completedReadUnavailable));
});

for(const locale of ['en','ru','zh-CN'])test(`first visit ${locale}: one heading, what Setup adds, and the folder choice behind its disclosure`,()=>{
  const shown=opening(locale,{defaultStoreRoot});
  const own=setupCopy(locale);
  assert.equal(shown.all.filter(n=>/^H[1-6]$/.test(n.tagName)).length,1);
  for(const part of [own.folder,own.connect,own.record])assert.ok(shown.text.includes(part.title)&&shown.text.includes(part.body));
  assert.equal(shown.node('managed-capture-control').textContent,copy.managedFreshCopy(locale).recording.off);
  const choice=shown.node('setup-folder-choice');
  assert.equal(choice.tagName,'DETAILS');
  assert.ok(!(choice as unknown as {open?:boolean}).open);
  assert.ok(nodes(choice).includes(shown.node('setup-storeRoot')));
  assert.ok(shown.all.indexOf(shown.node('setup-inspect'))<shown.all.indexOf(choice));
});

test('a refused folder shows the field and its reason without a disclosure',async ()=>{
  const shown=opening('en',{defaultStoreRoot,refusal:'foreign-files'});
  shown.press('setup-inspect');
  await new Promise<void>(resolve=>setImmediate(resolve));
  const root=shown.paint();
  assert.ok(root.hook('setup-storeRoot')&&!root.hook('setup-folder-choice'));
});

test('a setup finished earlier opens on the ordinary status, with recording as it is now',()=>{
  const done=(capture:'on'|'off')=>render({...prepared,sequence:8,state:'complete',step:null,lastCompleted:{name:'reconcile',batch:0},recovery:'none',capture:{state:capture,observedAt:'2026-01-02T03:04:05.000Z'}} as ManagedFreshStepProgress);
  for(const capture of ['on','off'] as const){
    const shown=done(capture);
    assert.ok(!shown.has('setup-migration-progress')&&shown.has('setup-status-heading')&&shown.has('managed-capture-control'),capture);
  }
});

test('fresh retention wording distinguishes database creation in an existing directory from reconnection',()=>{
  const created=managedFreshStepFixtures('create',false).replies.prepared.progress!;
  const p:ManagedFreshStepProgress={...created,sequence:3,state:'failed',step:{name:'expectation',batch:0},lastCompleted:{name:'create-store',batch:0},
    diagnostic:{stage:'expectation',code:'storage'},recovery:'resume'};
  assert.equal(render(p).text.split(copy.managedFreshCopy().partial).length-1,1);
  const retained=managedFreshStepFixtures('retain',false).replies.prepared.progress!;
  assert.equal(render({...retained,state:'failed',diagnostic:{stage:'expectation',code:'storage'},recovery:'resume'}).has('setup-fresh-partial'),false);
});
