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
if (!artifacts || !process.argv.includes('--case') || arg('--case') !== 'requires') throw Error('Pass --case requires --artifacts <dir> [--source] --chromium <path>.');
const chromium = chromiumPath(process.argv.includes('--chromium') ? arg('--chromium') : undefined);
mkdirSync(artifacts, { recursive: true });
const hook = (id: string) => `[data-testid="${id}"]`;
const checks: string[] = [];
const fx = await startSearchShell(false, false, 'plan-relations', false, false, { source: process.argv.includes('--source') });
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
    await wait(f,`d.querySelector(${js(selector)})`,selector);
    // Native activation via keyboard, without depending on pan/zoom geometry.
    await guest(f,`d.querySelector(${js(selector)}).focus();return d.activeElement===d.querySelector(${js(selector)})`).then(v => assert.equal(v,true,selector));
    for (const type of ['keyDown','keyUp']) await c.send('Input.dispatchKeyEvent',{ type,key:'Enter',code:'Enter',windowsVirtualKeyCode:13,
      ...(type==='keyDown'?{ text:'\r',unmodifiedText:'\r' }:{}) });
  };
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
    const key = async (key: string, code: number) => { for (const type of ['keyDown','keyUp']) await c.send('Input.dispatchKeyEvent',{ type,key,code:key,windowsVirtualKeyCode:code,
      ...(key==='Enter'&&type==='keyDown'?{ text:'\r' }:{}) }); };
    await key('Home',36); for (let n=0;n<index;n++) await key('ArrowDown',40); await key('Enter',13);
    await wait('page',`d.querySelector(${js(selector)})?.getAttribute('aria-selected')==='true'`,'selected board plan');
  };
  const frames2 = () => evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
  const f = fx.fixture!;
  const owner = { ...f.actor, sessionId:'N' };
  const localRevision = () => f.store.get(f.alpha.id,'delivery')!.revision;
  const initial = localRevision();
  const report = (status:'done'|'working') => f.apply('api',{ op:'change',changes:[{ id:'verify',status }] },owner);

  await c.send('Page.navigate',{ url:`http://127.0.0.1:${fx.port}/` });
  await wait('page','window.qa','fixture ready');
  await show('page',1100,850);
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
  await wait('page',`d.querySelector('${hook('map-unlocks')}')?.textContent.includes('source-alpha/delivery/ship')`);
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
  await click('panel',`${hook('summary-open-handoff')} button`);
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
  assert.deepEqual(c.errors,[]);
  assert.deepEqual(await evaluate('qa.errors'),[]);
  checks.push('No browser console errors or fixture proxy errors');
  console.log(`PASS: ${checks.length} rendered checks`);
} finally {
  writeFileSync(join(artifacts,'results.json'),JSON.stringify({ checks },null,2)+'\n');
  await browser?.stop();
  await fx.stop();
}
