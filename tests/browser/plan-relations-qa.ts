// Source guests, real authenticated service and isolated SQLite; synthetic SDK shell,
// not native-host or physical-device evidence.
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { javascriptLiteral as js } from '../../shared/javascript-literal.ts';
import { chromiumPath, launchChromium } from './phone-cdp.ts';
import { startSearchShell } from './plan-task-search-shell.ts';

const arg = (key: string) => process.argv[process.argv.indexOf(key) + 1];
const artifacts = process.argv.includes('--artifacts') ? arg('--artifacts') : undefined;
const scenario = arg('--case');
if (!artifacts || !process.argv.includes('--case') || scenario !== 'requires' && scenario !== 'children') throw Error('Pass --case requires|children --artifacts <dir> [--source] --chromium <path>.');
const chromium = chromiumPath(process.argv.includes('--chromium') ? arg('--chromium') : undefined);
mkdirSync(artifacts, { recursive: true });
const hook = (id: string) => `[data-testid="${id}"]`;
const checks: string[] = [];
const fx = await startSearchShell(false, false, 'plan-relations', false, false, { source: process.argv.includes('--source'), relationsCase: scenario });
let browser: Awaited<ReturnType<typeof launchChromium>> | undefined;
try {
  browser = await launchChromium(chromium);
  const c = browser.page;
  await c.send('Runtime.enable');
  await c.send('Page.enable');
  await c.send('Emulation.setFocusEmulationEnabled',{ enabled: true });
  await c.send('Emulation.setEmulatedMedia',{ features: [{ name:'prefers-reduced-motion', value:'reduce' }] });
  const evaluate = async <T = any>(expression: string): Promise<T> => {
    const r = await c.send('Runtime.evaluate',{ expression, awaitPromise:true, returnByValue:true });
    if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  };
  const guest = <T = any>(f: string, code: string) => evaluate<T>(`(()=>{const w=frame(${js(f)}).contentWindow,d=w.document;${code}})()`);
  const wait = async (f: string, condition: string, label = condition) => {
    const result = await evaluate<boolean>(`(async()=>{const end=performance.now()+14000;while(performance.now()<end){try{const d=frame(${js(f)}).contentDocument;if(${condition})return true}catch{}await new Promise(r=>requestAnimationFrame(r))}return false})()`);
    if (!result) throw Error(`Timed out waiting for ${f}: ${label}`);
  };
  const click = async (f: string, selector: string) => {
    await wait(f,`d.querySelector(${js(selector)})?.getClientRects().length`,selector);
    // Native activation via keyboard, without depending on pan/zoom geometry.
    await guest(f,`d.querySelector(${js(selector)}).focus();return d.activeElement===d.querySelector(${js(selector)})`).then(v => assert.equal(v,true,selector));
    for (const type of ['keyDown','keyUp']) await c.send('Input.dispatchKeyEvent',{ type,key:'Enter',code:'Enter',windowsVirtualKeyCode:13,
      ...(type==='keyDown'?{ text:'\r',unmodifiedText:'\r' }:{}) });
  };
  const key = async (key: string, code: number) => { for (const type of ['keyDown','keyUp']) await c.send('Input.dispatchKeyEvent',{ type,key,code:key,windowsVirtualKeyCode:code,
    ...(key==='Enter'&&type==='keyDown'?{ text:'\r' }:{}) }); };
  const show = async (f: string, width: number, height: number) => {
    await c.send('Emulation.setDeviceMetricsOverride',{ width: width+24,height: height+52,deviceScaleFactor:1,mobile:false });
    await evaluate(`qa.show([${js(f)}],${width});frame(${js(f)}).style.height=${js(`${height}px`)};true`);
  };
  const shot = async (name: string) => {
    const image = await c.send('Page.captureScreenshot',{ format:'png' });
    writeFileSync(join(artifacts, name),Buffer.from(image.data,'base64'));
  };
  const state = (view: 'map'|'list', expected: string) => {
    const [id,key] = view === 'map' ? ['map-card-ship','readiness'] : ['item-ship','state'];
    return `d.querySelector(${js(hook(id))})?.dataset.${key}===${js(expected)}`;
  };
  const stub = (status: string) => `d.querySelector('${hook('map-prerequisites')} ${hook('map-external-stub')}[data-dep-state="${status}"]')?.textContent.includes('source-alpha/api/verify')`;
  const view = (f: string, id: string) => click(f,`${hook(`plan-view-${id}`)} button`);
  const pick = async (id: string) => {
    const selector = hook(`plan-row-${id}`);
    await wait('page',`d.querySelector(${js(selector)})`,'plan chooser');
    const index = await guest<number>('page',`const row=d.querySelector(${js(selector)}),box=row.closest('[role="listbox"]');box.focus();return [...box.querySelectorAll('[role="option"]')].indexOf(row)`);
    assert.ok(index >= 0);
    await key('Home',36); for (let n=0;n<index;n++) await key('ArrowDown',40); await key('Enter',13);
    await wait('page',`d.querySelector(${js(selector)})?.getAttribute('aria-selected')==='true'`,'selected board plan');
  };
  const frames2 = () => evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
  const f = fx.fixture!;
  await c.send('Page.navigate',{ url:`http://127.0.0.1:${fx.port}/` });
  await wait('page','window.qa','fixture ready');
  await show('page',1100,850);

  if (scenario === 'children') {
    const source = f.alpha.id;
    const parent = () => f.store.get(source,'release')!;
    const initial = parent().revision;
    const text = (selector: string, expected: string) => `d.querySelector(${js(selector)})?.textContent.includes(${js(expected)})`;
    const noText = (selector: string, unexpected: string) => `!(${text(selector,unexpected)})`;
    const board = `${hook('plan-row-release')} ${hook('board-child-plans')}`;
    const list = hook('list-child-fact-checks'), map = hook('map-child-fact-checks'), status = hook('status-child-plans');
    const inbox = hook('needs-you-count');
    const count = (n: number) => `d.querySelector('${inbox}')?.dataset.count==='${n}'`;
    const localCounts = `d.querySelector('${hook('counts')}')?.dataset.done==='0'&&d.querySelector('${hook('counts')}')?.dataset.total==='1'`;
    const parentStatus = `d.querySelector('${hook('state-word')}')?.dataset.status==='in-progress'`;

    await pick('release');
    await wait('page',text(board,'Child plans: 2/3 · Needs you'));
    assert.equal(await guest('page',`return !!d.querySelector('${hook('plan-row-release')} ${hook('plan-needs-you-count')}')`),false);
    await shot('board.png');
    checks.push('Board row labels child 2/3 separately without giving the parent an inbox count');

    await view('page','list');
    await click('page',`${hook('item-toggle-checks')} summary`);
    await wait('page',`${text(list,'2/3 · Needs you')}&&d.querySelector('${hook('item-checks')}').dataset.status==='pending'&&${localCounts}`);
    checks.push('List opens child progress without changing the parent task or 0/1 fraction');
    await view('page','map');
    await wait('page',text(hook('map-child-plan-checks'),'Child plan: 2/3 · Needs you'));
    if (!(await guest('page',`return d.querySelector('${hook('map-inspector')}')?.dataset.selected==='checks'`))) await click('page',hook('map-card-checks'));
    await wait('page',text(map,'2/3 · Needs you')); await frames2();
    assert.equal(await guest('page',`return d.querySelectorAll('.ap-map-card').length`),1);
    await shot('child-row.png');
    checks.push('Map keeps the existing card and selected-task fact; no nested graph');

    await show('status',190,285);
    const picker = `${hook('status-plan-selector')} button`;
    await click('status',picker);
    await wait('status',`[...d.querySelectorAll('[role="option"]')].some(n=>n.textContent.includes('Release checklist'))`);
    const index = await guest<number>('status',`return [...d.querySelectorAll('[role="option"]')].findIndex(n=>n.textContent.includes('Release checklist'))`);
    await key('Home',36); for (let n=0;n<index;n++) await key('ArrowDown',40); await key('Enter',13);
    await wait('status',`${text(status,'Child plans: 2/3 · Needs you')}&&${localCounts}&&${parentStatus}&&${count(1)}`);
    assert.ok(await guest('status',`const n=d.querySelector('${status}'),r=n.getBoundingClientRect(),c=d.querySelector('${hook('counts')}').getBoundingClientRect();return n.parentElement===d.querySelector('${hook('counts')}').parentElement&&d.documentElement.scrollWidth===190&&r.left>=0&&Math.max(r.right,c.right)<=190`));
    await frames2(); await shot('compact.png');
    checks.push('190 px Work Status keeps its progress row, state word and one session inbox request');

    await show('page',1100,850);
    await wait('page',count(1));
    if (await guest('page',`return d.querySelector('${hook('needs-you-toggle')}').getAttribute('aria-expanded')==='false'`)) await click('page',hook('needs-you-toggle'));
    await wait('page',`d.querySelector('${hook('needs-you-toggle')}')?.getAttribute('aria-expanded')==='true'`,'expanded child request inbox');
    const signoff = `${hook('needs-you-row')}[data-plan="verification"][data-task="signoff"]`;
    await click('page',`${signoff} .ap-inbox-open`);
    await click('page',`${signoff} ${hook('needs-you-hide')} button`);
    await wait('page',`qa.childDeviceView?.hidden.length===1&&${text(board,'2/3 · Blocked')}&&${noText(map,'Needs you')}`);
    await show('status',190,285);
    await wait('status',`${text(status,'2/3 · Blocked')}&&${parentStatus}&&!d.querySelector('${inbox}')`,'persisted hide applied on compact refresh');
    checks.push('Hiding the original child request removes the reflection and the single inbox count');

    f.apply('verification',{ op:'change',changes:[{ id:'signoff',status:'done' }] });
    await wait('status',`${text(status,'Child plans: 3/3')}&&${localCounts}&&${parentStatus}`);
    await show('page',1100,850);
    await wait('page',`${text(board,'Child plans: 3/3')}&&${text(map,'3/3')}`);
    assert.equal(parent().revision,initial);
    checks.push('A child-only report refreshes Map, board and Work Status at the same parent revision');

    const worker = { ...f.actor,sessionId:'worker',parentId:f.actor.sessionId,ancestry:[f.actor.sessionId] };
    f.apply('release',{ op:'relate',item:'checks',action:'remove',relation:{ kind:'child-plan',plan:'verification' } });
    f.apply('release',{ op:'relate',item:'checks',action:'set',relation:{ kind:'child-plan',plan:'worker-plan',targetRev:1 } },f.actor,worker);
    await wait('page',`${text(board,'Child plans: 2/3 · Blocked')}&&${noText(board,'Needs you')}&&${noText(board,'3/3')}`);
    await show('status',190,285);
    await wait('status',`${text(status,'2/3 · Blocked')}&&${parentStatus}&&!d.querySelector('${inbox}')`);
    checks.push('Subagent-owned review blocker remains child Blocked and creates no Needs-you request');

    const workerPlan = f.store.get(source,'worker-plan')!;
    f.store.cleanup('archive',{ storeId:f.storeId,source,plan:'worker-plan',rev:workerPlan.revision,cleanupRev:0,oid:'archive-worker',active:true });
    await wait('status',`${text(status,'Progress unknown')}&&${localCounts}&&${parentStatus}`);
    checks.push('Archived child becomes unknown, not 0/0 or stale 2/3');
  } else {
  const owner = { ...f.actor, sessionId:'N' };
  const localRevision = () => f.store.get(f.alpha.id,'delivery')!.revision;
  const initial = localRevision();
  const report = (status:'done'|'working') => f.apply('api',{ op:'change',changes:[{ id:'verify',status }] },owner);

  await pick('delivery');
  await view('page','list'); await wait('page',state('list','waiting'));
  await click('page',`${hook('item-toggle-ship')} summary`);
  await wait('page',`d.querySelector('${hook('task-facts-ship')} [data-dep-state="working"]')?.textContent.includes('source-alpha/api/verify')`);
  checks.push('List waits on the qualified remote task');
  await view('page','map'); await wait('page',state('map','waiting'));
  await click('page',hook('map-card-ship')); await wait('page',stub('working')); await frames2();
  assert.equal(await guest('page',`return !!d.querySelector('${hook('map-card-verify')}')`),false);
  await shot('waiting.png'); checks.push('Map waiting shows a stub, not the remote graph');

  await pick('api');
  if (!(await guest('page',`return !!d.querySelector('${hook('map-card-verify')}')`))) await view('page','map');
  await wait('page',`d.querySelector('${hook('map-card-verify')}')?.dataset.unlocks==='source-alpha/delivery/ship'`);
  await click('page',hook('map-card-verify'));
  await wait('page',`d.querySelector('${hook('map-dependents')} ${hook('map-external-stub')}[data-unlocks]')?.textContent.includes('source-alpha/delivery/ship')`);
  checks.push('Reverse Unlocks next identifies the dependent plan and task');

  await pick('delivery');
  if (!(await guest('page',`return !!d.querySelector('${hook('map-card-ship')}')`))) await view('page','map');
  await wait('page',state('map','waiting'));
  report('done');
  await wait('page',state('map','ready')); assert.equal(localRevision(),initial);
  checks.push('Target-only done refresh updates current Map to Ready');

  // Use the rail session's selected plan: the target is outside its scoped list.
  await show('panel',375,810); await view('panel','list');
  await wait('panel',state('list','ready'));
  report('working'); await wait('panel',state('list','waiting'));
  await evaluate(`qa.holds.push({path:'/v1/plan',frame:'panel',plan:'delivery',tag:'obsolete-done'});true`);
  report('done');
  await wait('panel',`qa.held.some(h=>h.tag==='obsolete-done'&&h.ready)`,'held done response');
  f.apply('api',{ op:'finish',outcome:'finished' },owner);
  await fx.cleanupElsewhere('delete','api');
  const mark = await evaluate<number>('qa.replies.length');
  await wait('panel',`qa.replies.slice(${mark}).some(r=>r.frame==='panel'&&r.path==='/v1/plans'&&r.status===200)`,'newer refresh queues behind held detail');
  await guest('panel',`qa.repaintedReady=false;new w.MutationObserver(()=>{qa.repaintedReady||=d.querySelector('${hook('item-ship')}')?.dataset.state==='ready'}).observe(d.body,{childList:true,subtree:true})`);
  await evaluate(`qa.release('obsolete-done')`);
  await click('panel',`${hook('item-toggle-ship')} summary`);
  await wait('panel',`d.querySelector('${hook('task-facts-ship')} [data-dep-state="unknown"]')?.textContent.includes('source-alpha/api/verify')`,'unknown List stub');
  assert.equal(await evaluate('qa.repaintedReady'),false,'overtaken response must not restore Ready');
  await click('panel',hook('more-trigger'));
  await click('panel',hook('more-summary-handoff'));
  await wait('panel',`d.querySelector('${hook('summary-text')}')?.value.includes('No ready next step is recorded')`,'unknown Handoff has no ready suggestion');
  checks.push('At narrow width, deletion replaces readiness with unknown; delayed done cannot restore Ready; Handoff has no suggestion');
  await click('panel',hook('summary-close'));
  await view('panel','map'); await wait('panel',state('map','waiting'));
  await click('panel',hook('map-card-ship')); await wait('panel',stub('unknown')); await frames2();
  await guest('panel',`d.querySelector('${hook('map-inspector')}').scrollIntoView({block:'nearest'});return true`);
  await frames2();
  assert.equal(await guest('panel',`const r=d.querySelector('${hook('map-external-stub')}').getBoundingClientRect();return r.top>=0&&r.bottom<=w.innerHeight`),true,'unknown stub visible in the narrow capture');
  assert.equal(localRevision(),initial);
  await shot('unknown.png'); checks.push('Narrow Map shows unknown without a local report');
  }
  assert.deepEqual(c.errors,[]);
  assert.deepEqual(await evaluate('qa.errors'),[]);
  checks.push('No browser console errors or fixture proxy errors');
  console.log(`PASS: ${checks.length} rendered checks`);
} finally {
  writeFileSync(join(artifacts,'results.json'),JSON.stringify({ checks },null,2)+'\n');
  await browser?.stop();
  await fx.stop();
}
