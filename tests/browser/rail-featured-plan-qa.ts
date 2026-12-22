// The rail opens on the plan Work Status features until the reader picks one in the rail.
// Synthetic SDK host, disposable real HTTP/SQLite service, isolated Chromium.
// Usage: node --experimental-strip-types tests/browser/rail-featured-plan-qa.ts [--source]
//   [--chromium <binary>] --artifacts <dir>
// No live profile, copied authentication or paid model is used.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createProgressServer } from '../../service/server.ts';
import { productionFixture } from '../fixtures/production.ts';
import { startLanguageFixture } from './interface-language-fixture.ts';
import { javascriptLiteral as js } from '../../shared/javascript-literal.ts';
import { chromiumPath, launchChromium } from './phone-cdp.ts';

const option = (name: string) => { const i = process.argv.indexOf(name); return i < 0 ? undefined : process.argv[i + 1]; };
const artifacts = option('--artifacts');
if (!artifacts) throw Error('Pass --artifacts <dir>');
mkdirSync(artifacts, { recursive: true });

// Two plans of one session. The working plan reported first; the pending plan reported later,
// so the most recent report is not the plan with work in progress.
const f = productionFixture(), source = f.source.id, session = f.actor.sessionId;
f.store.bindReads(source, true);
let oid = 0;
const apply = (plan: string, request: Record<string, unknown>) =>
  f.store.apply({ plan, oid: `rail-featured-${++oid}`, rev: f.store.get(source, plan)?.revision ?? 0, ...request }, f.actor);
apply('execution', { op: 'start', title: 'Execution plan', items: [{ id: 'build', kind: 'task', title: 'Build the feature', status: 'working' }, { id: 'ship', kind: 'task', title: 'Ship the feature' }] });
apply('acceptance', { op: 'start', title: 'Acceptance plan', items: [{ id: 'verify', kind: 'task', title: 'Verify the feature' }, { id: 'sign', kind: 'task', title: 'Sign off' }] });
const bearer = 'fixture-only';
const service = createProgressServer(f.store, bearer);

const checks: { id: string; pass: boolean; facts?: unknown }[] = [], screenshots: string[] = [];
let shell: Awaited<ReturnType<typeof startLanguageFixture>> | undefined, browser: Awaited<ReturnType<typeof launchChromium>> | undefined;
let failure: string | null = null;
const check = (id: string, pass: boolean, facts?: unknown) => { checks.push({ id, pass, facts }); if (!pass) throw Error(`${id}: ${JSON.stringify(facts)}`); };
const railTitle = '[data-testid="plan-title"]', statusTitle = '[data-testid="status-plan-title"]';
try {
  service.listen(0, '127.0.0.1'); await once(service, 'listening');
  const base = `http://127.0.0.1:${(service.address() as { port: number }).port}`;
  shell = await startLanguageFixture({ source: process.argv.includes('--source'), async service(q) {
    const url = new URL(q.path, base);
    if (url.origin !== base) return { status: 404, body: '{"error":"not-found"}' };
    url.search = new URLSearchParams(q.query).toString();
    const reply = await fetch(url, { method: q.method, body: q.body, headers: { authorization: `Bearer ${bearer}` }, signal: AbortSignal.timeout(5000) });
    return { status: reply.status, body: await reply.text() };
  } });
  browser = await launchChromium(chromiumPath(option('--chromium')));
  const c = browser.page;
  await c.send('Runtime.enable'); await c.send('Page.enable');
  await c.send('Emulation.setFocusEmulationEnabled', { enabled: true });
  await c.send('Emulation.setDeviceMetricsOverride', { width: 760, height: 720, deviceScaleFactor: 1, mobile: false });
  const evaluate = async <T = unknown>(expression: string): Promise<T> => {
    const r = await c.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value as T;
  };
  const guest = <T = unknown>(surface: string, body: string) => evaluate<T>(`(()=>{const w=frame(${js(surface)}).contentWindow,d=w.document;${body}})()`);
  const wait = async (surface: string, condition: string, label = condition) => {
    const ok = await evaluate(`(async()=>{const end=performance.now()+10000;while(performance.now()<end){
      try{const w=frame(${js(surface)}).contentWindow,d=w.document;if(${condition})return true}catch{}
      await new Promise(r=>requestAnimationFrame(r));
    }return false})()`);
    if (!ok) throw Error(`Timeout (${surface}): ${label}; ${await guest(surface, 'return d.body?.innerText.slice(0,300)')}`);
  };
  const titles = async () => ({
    rail: await guest<string | null>('panel', `return d.querySelector(${js(railTitle)})?.textContent??null`),
    status: await guest<string | null>('status', `return d.querySelector(${js(statusTitle)})?.textContent??null`),
    picker: await guest<string | null>('panel', `return d.querySelector('[data-testid="plan-selector"] .oc-sdk-trigger')?.getAttribute('aria-label')??null`),
  });
  const settled = () => Promise.all([
    wait('panel', `d.querySelector(${js(railTitle)})&&d.querySelector('[data-testid="plan-selector"]')`),
    wait('status', `d.querySelector(${js(statusTitle)})`),
  ]);
  // One ordinary poll per frame. The shell freezes long timers, SDK request deadlines included,
  // so tick only once the next poll is scheduled and no service reply is in flight.
  const poll = async () => {
    for (const surface of ['panel', 'status']) {
      const before = await evaluate<number>(`qa.responses.filter(r=>r.surface===${js(surface)}&&r.path==='/v1/plans').length`);
      await wait(surface, `w.__qaClock.pending.size>0&&w.parent.qa.requests.length===w.parent.qa.responses.length`, 'idle before poll');
      await evaluate(`new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))`);
      await evaluate(`qa.tick(${js(surface)});true`);
      await wait(surface, `w.parent.qa.responses.filter(r=>r.surface===${js(surface)}&&r.path==='/v1/plans').length>${before}`, 'poll answered');
    }
  };
  const shot = async (name: string) => {
    const clip = await evaluate<{ x: number; y: number; width: number; height: number }>(`(()=>{const a=frame('panel').closest('section').getBoundingClientRect(),b=frame('status').closest('section').getBoundingClientRect(),p=frame('panel').contentDocument.querySelector('[data-testid="plan-view"]')?.getBoundingClientRect();return {x:0,y:0,width:Math.ceil(b.right+12),height:Math.ceil(Math.max(a.top+(p?p.bottom+12:320),b.bottom+12))}})()`);
    const png = await c.send('Page.captureScreenshot', { format: 'png', clip: { ...clip, scale: 1 } });
    const file = `${name}.png`;
    writeFileSync(join(artifacts, file), Buffer.from(png.data, 'base64')); screenshots.push(file);
  };
  const choose = async (id: string) => {
    const trigger = '[data-testid="plan-selector"] .oc-sdk-trigger';
    const point = async (selector: string) => guest<{ x: number; y: number }>('panel', `const n=d.querySelector(${js(selector)});n.scrollIntoView({block:'nearest'});const r=n.getBoundingClientRect(),o=w.frameElement.getBoundingClientRect();return {x:o.x+r.x+r.width/2,y:o.y+r.y+r.height/2}`);
    const press = async (p: { x: number; y: number }) => { for (const type of ['mousePressed', 'mouseReleased']) await c.send('Input.dispatchMouseEvent', { type, ...p, button: 'left', clickCount: 1 }); };
    await press(await point(trigger));
    await wait('panel', `d.querySelector('[role="listbox"]')`);
    const optionSelector = `[role="option"][id$=${JSON.stringify(`/${id}`)}]`;
    await press(await point(optionSelector));
    await wait('panel', `!d.querySelector('[role="listbox"]')`);
  };

  await c.send('Page.navigate', { url: `http://127.0.0.1:${shell.port}/` });
  // Rail and Work Status side by side, as in the host's sidebar and section.
  await evaluate(`(async()=>{while(!window.qa||!frame('panel')||!frame('status'))await new Promise(r=>requestAnimationFrame(r));
    document.querySelector('#outside').hidden=true;document.body.style.cssText+=';display:flex;align-items:flex-start';
    for(const s of ['panel','status']){const n=frame(s).closest('section');n.style.display='block';n.style.width=(s==='panel'?380:300)+'px'}
    frame('panel').style.height='560px';
    qa.context(${js(session)});return true})()`);
  await settled();

  // 1. Fresh open with no saved rail choice.
  let t = await titles();
  await shot('rail-and-status-open');
  check('open:work-status-features-working-plan', t.status === 'Execution plan', t);
  check('open:rail-matches-work-status', t.rail === t.status, t);
  check('open:no-saved-rail-choice', await evaluate(`![...qa.instance.keys()].some(k=>k.startsWith('rail-plan:'))`));

  // 2. Reopening the rail (a new frame) still opens on the featured plan.
  await evaluate(`frame('panel').contentWindow.__retired=true;qa.reload('panel');true`);
  await wait('panel', `!w.__retired&&d.readyState==='complete'`);
  await settled();
  t = await titles();
  check('reopen:rail-matches-work-status', t.rail === 'Execution plan' && t.rail === t.status, t);

  // 3. Away to a session without plans and back.
  await evaluate(`qa.context('session-elsewhere');true`);
  await wait('panel', `!d.querySelector(${js(railTitle)})`);
  await evaluate(`qa.context(${js(session)});true`);
  await settled();
  t = await titles();
  check('session-return:rail-matches-work-status', t.rail === 'Execution plan' && t.rail === t.status, t);

  // 4. Work moves to the other plan: both follow the newer working report.
  apply('acceptance', { op: 'change', changes: [{ id: 'verify', status: 'working' }] });
  await poll();
  await wait('status', `d.querySelector(${js(statusTitle)})?.textContent==='Acceptance plan'`);
  await wait('panel', `d.querySelector(${js(railTitle)})?.textContent==='Acceptance plan'`);
  t = await titles();
  check('newer-work:rail-follows-work-status', t.rail === 'Acceptance plan' && t.rail === t.status, t);
  await shot('rail-and-status-newer-work');

  // 5. A plan picked in the rail stays the rail's choice (saved for the session); Work Status keeps its own Automatic.
  await choose('execution');
  await wait('panel', `d.querySelector(${js(railTitle)})?.textContent==='Execution plan'`);
  t = await titles();
  check('manual:rail-shows-pick', t.rail === 'Execution plan', t);
  check('manual:work-status-unchanged', t.status === 'Acceptance plan', t);
  // The rail saves the pick for this session without awaiting it.
  await wait('panel', `w.parent.qa.instance.get(${js(`rail-plan:${session}`)})===${js(`${source}/execution`)}`, 'pick saved for the session');
  check('manual:pick-saved', true);
  await evaluate(`frame('panel').contentWindow.__retired=true;qa.reload('panel');true`);
  await wait('panel', `!w.__retired&&d.readyState==='complete'`);
  await settled();
  await wait('panel', `d.querySelector(${js(railTitle)})?.textContent==='Execution plan'`);
  check('manual:pick-survives-reopen', true);
  await shot('rail-and-status-manual-pick');

  await evaluate(`qa.context('session-elsewhere');true`);
  await wait('panel', `!d.querySelector(${js(railTitle)})`);
  await evaluate(`qa.context(${js(session)});true`);
  await wait('panel', `d.querySelector(${js(railTitle)})?.textContent==='Execution plan'`);
  check('manual:pick-survives-session-return', (await titles()).rail === 'Execution plan');

  // A phone-width rail preserves the same picker behaviour and reading without horizontal overflow.
  await c.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: false });
  await evaluate(`qa.show('panel',366);true`);
  await wait('panel', `w.innerWidth===366&&d.querySelector(${js(railTitle)})?.textContent==='Execution plan'`);
  // The select closes on a window resize, whose event follows the new width by a frame: let it pass before opening.
  await guest('panel', 'return new Promise(r=>w.requestAnimationFrame(()=>w.requestAnimationFrame(()=>r(true))))');
  await choose('acceptance');
  await wait('panel', `d.querySelector(${js(railTitle)})?.textContent==='Acceptance plan'`);
  check('narrow:picker-selects-without-overflow', await guest('panel', 'return d.documentElement.scrollWidth<=d.documentElement.clientWidth'));
  const narrow = await c.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(join(artifacts, 'rail-narrow.png'), Buffer.from(narrow.data, 'base64'));
  screenshots.push('rail-narrow.png');
  check('browser:no-uncaught-errors', c.errors.length === 0, c.errors);
} catch (error) {
  failure = error instanceof Error ? error.message : String(error);
} finally {
  writeFileSync(join(artifacts, 'results.json'), JSON.stringify({ passed: !failure, source: process.argv.includes('--source'), checks, screenshots, failure }, null, 2) + '\n');
  await browser?.stop().catch(() => {});
  await shell?.stop().catch(() => {});
  service.closeAllConnections(); service.close();
  f.cleanup();
}
console.log(`${failure ? 'FAIL' : 'PASS'}: ${checks.filter(c => c.pass).length}/${checks.length} checks${failure ? ` — ${failure}` : ''}`);
assert.equal(failure, null);
