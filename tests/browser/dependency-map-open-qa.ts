// Rail opening straight onto Map from a hidden or not-yet-sized frame: the map must pan by mouse drag
// (and respond to keys) once it is visible, without a view switch. Synthetic host, source guests and a
// disposable real service; not native-host evidence.
// Usage: node --experimental-strip-types tests/browser/dependency-map-open-qa.ts --chromium <binary> --artifacts <directory>
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ARROW_SMALL, seedArrowPlan } from '../fixtures/dependency-map-arrows.ts';
import { startSearchShell } from './plan-task-search-shell.ts';
import { createGuestAssets } from './source-guests.ts';
import { chromiumPath, launchChromium } from './phone-cdp.ts';

const arg = (name: string) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined; };
const artifacts = arg('--artifacts');
if (!artifacts) throw Error('Pass --artifacts');
mkdirSync(artifacts, { recursive: true });
mkdirSync('/tmp/opencode', { recursive: true });
const assets = createGuestAssets({ source: true }), scratch = mkdtempSync('/tmp/opencode/map-open-');
for (const surface of ['page', 'panel', 'status']) {
  mkdirSync(join(scratch, 'ui', surface), { recursive: true });
  for (const file of ['index.html', 'main.js']) writeFileSync(join(scratch, 'ui', surface, file), assets.read(`/ui/${surface}/${file}`)!);
}
let fx: Awaited<ReturnType<typeof startSearchShell>> | undefined;
let browser: Awaited<ReturnType<typeof launchChromium>> | undefined;
const checks: { id: string; pass: boolean; facts?: unknown }[] = [];
const check = (id: string, pass: boolean, facts?: unknown) => { checks.push({ id, pass, facts }); console.log(`${pass ? "ok  " : "FAIL"} ${id} ${JSON.stringify(facts)}`); };
try {
  fx = await startSearchShell(false, false, 'dependency-map-final', false, true, { guestRoot: scratch });
  seedArrowPlan(fx.reportMap, 'P-open', 'Map opening', [...ARROW_SMALL]);
  browser = await launchChromium(chromiumPath(arg('--chromium')));
  const c = browser.page;
  await c.send('Runtime.enable'); await c.send('Page.enable');
  await c.send('Emulation.setFocusEmulationEnabled', { enabled: true });
  await c.send('Emulation.setDeviceMetricsOverride', { width: 1100, height: 1000, deviceScaleFactor: 1, mobile: false });
  const evaluate = async <T = any>(expression: string): Promise<T> => {
    const r = await c.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value as T;
  };
  // Same origin: an isolated world over the frame's DOM. Sandboxed (opaque origin, as the host mounts
  // it): the frame runs out of process, so it is reached through its own auto-attached target session.
  let guestContext = 0, guestSession: string | undefined;
  const sessions: string[] = [];
  c.on((method, params) => {
    if (method === 'Target.attachedToTarget' && params.targetInfo.type === 'iframe') sessions.push(params.sessionId);
    if (method === 'Target.detachedFromTarget' && sessions.includes(params.sessionId)) sessions.splice(sessions.indexOf(params.sessionId), 1);
  });
  await c.send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: false, flatten: true });
  const bindGuest = async () => {
    const tree = await c.send('Page.getFrameTree');
    const child = (tree.frameTree.childFrames ?? []).find((f: any) => f.frame.url.includes('/ui/panel/'));
    if (child) { guestSession = undefined; guestContext = (await c.send('Page.createIsolatedWorld', { frameId: child.frame.id, worldName: 'map-open-qa' })).executionContextId; return; }
    for (const end = Date.now() + 10000; Date.now() < end; await new Promise(r => setTimeout(r, 50))) {
      for (const id of [...sessions].reverse()) {
        const r = await c.send('Runtime.evaluate', { expression: `location.pathname.includes('/ui/panel/')&&document.readyState==='complete'`, returnByValue: true }, id).catch(() => null);
        if (r?.result?.value) { guestSession = id; guestContext = 0; await c.send('Runtime.enable', {}, id); return; }
      }
    }
    throw Error('panel frame not found');
  };
  const guest = async <T = any>(code: string): Promise<T> => {
    const r = await c.send('Runtime.evaluate', { expression: `(()=>{const w=window,d=document;${code}})()`, ...(guestContext ? { contextId: guestContext } : {}), awaitPromise: true, returnByValue: true }, guestSession);
    if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value as T;
  };
  const wait = async (condition: string, ms = 20000) => {
    for (const end = Date.now() + ms; Date.now() < end;) {
      if (await guest<boolean>(`try{return !!(${condition})}catch{return false}`).catch(() => false)) return;
      await new Promise(r => setTimeout(r, 30));
    }
    throw Error(`Timeout: ${condition}; ` + await guest(`return d.body.innerText.slice(0,600)`).catch(e => String(e)));
  };
  const waitTop = async (condition: string, ms = 20000) => {
    if (!await evaluate(`(async()=>{const end=performance.now()+${ms};while(performance.now()<end){if(${condition})return true;await new Promise(r=>setTimeout(r,16))}return false})()`)) throw Error(`Timeout: ${condition}`);
  };
  const frames = (n = 2) => evaluate(`new Promise(r=>{let k=${n};const f=()=>--k?requestAnimationFrame(f):r(true);requestAnimationFrame(f)})`);
  const transform = () => guest<string>(`return w.getComputedStyle(d.querySelector('[data-testid="map-world"]')).transform`);
  // A background point inside the canvas (no card under it), in top-level page coordinates.
  const backgroundPoint = async () => { const offset = await evaluate(`(()=>{const r=frame('panel').getBoundingClientRect();return {left:r.left,top:r.top}})()`); return guest<{ x: number; y: number } | null>(`const v=d.querySelector('[data-testid="map-viewport"]'),b=v.getBoundingClientRect(),o=__offset;
    for(let y=b.top+12;y<b.bottom-12;y+=9)for(let x=b.left+12;x<b.right-12;x+=9){const n=d.elementFromPoint(x,y);if(n&&v.contains(n)&&!n.closest('button,a,select,input,textarea,summary'))return {x:o.left+x,y:o.top+y}}return null`.replace('__offset', JSON.stringify(offset))); };
  const drag = async () => {
    const p = await backgroundPoint();
    if (!p) return { moved: false, reason: 'no background point' };
    const before = await transform();
    await c.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p.x, y: p.y });
    await c.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: p.x, y: p.y, button: 'left', buttons: 1, clickCount: 1 });
    for (let k = 1; k <= 8; k++) await c.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p.x - k * 8, y: p.y - k * 4, button: 'left', buttons: 1 });
    await c.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: p.x - 64, y: p.y - 32, button: 'left', buttons: 0, clickCount: 1 });
    await frames(3);
    const after = await transform();
    return { moved: before !== after, before, after };
  };
  const state = () => guest(`const v=d.querySelector('[data-testid="map-viewport"]'),r=d.querySelector('[data-testid="map-region"]');return {view:d.querySelector('[data-testid="plan-view-map"] button')?.getAttribute('aria-pressed'),interactive:v?.hasAttribute('data-interactive'),width:v?.clientWidth,height:v?.clientHeight,canvasWidth:d.querySelector('[data-testid="map-host"]')?.dataset.canvasWidth,motion:r?.dataset.motion??null,inner:w.innerWidth}`);
  const shot = async (name: string) => { const png = await c.send('Page.captureScreenshot', { format: 'png' }); writeFileSync(join(artifacts, `${name}.png`), Buffer.from(png.data, 'base64')); };

  await c.send('Page.navigate', { url: `http://127.0.0.1:${fx.port}/` });
  await waitTop('!!document.body&&!!window.qa');
  await evaluate(`document.querySelectorAll('section').forEach(n=>n.style.margin='0');true`);
  const mapReady = `d.querySelector('[data-testid="map-region"]')?.dataset.current==='true'&&d.querySelectorAll('.ap-map-card').length===${ARROW_SMALL.length}`;

  // Each scenario: put the rail in its opening state, reload it straight onto Map (D8 default), reveal it.
  const scenarios: [string, string, string][] = [
    // Control: rail already visible and sized when the guest mounts.
    ['visible', `qa.show(['panel'],600)`, ``],
    // Host keeps the rail hidden (display:none) while the guest loads, then shows it.
    ['hidden-then-shown', `qa.show([],600)`, `qa.show(['panel'],600)`],
    // Rail panel opening animation: shown at zero width, then sized.
    ['zero-width-then-sized', `qa.show(['panel'],0)`, `qa.show(['panel'],600)`],
    // Animated opening: width grows over several frames.
    ['animated-open', `qa.show(['panel'],0)`, `const rail=document.querySelector('section[data-frame=panel]');rail.style.transition='width 300ms linear';rail.style.width='600px'`],
  ];
  for (const sandbox of [false, true]) for (const [base, opening, reveal] of scenarios) {
    const name = `${sandbox ? 'sandboxed' : 'same-origin'}:${base}`;
    await evaluate(`(()=>{${opening};return true})()`);
    // A sandboxed frame is told by its parent, through the browser process, that it is not rendered. A reload in the same
    // turn can overtake that: Chromium then lays the new document out at the old size for as long as it is hidden, and the
    // scenario is another one. So the frame reloads once the guest that is there has lost its layout.
    if (base === 'hidden-then-shown') await wait(`d.body.getBoundingClientRect().width===0`);
    const seq = await evaluate<number>(`(()=>{${sandbox ? "frame('panel').setAttribute('sandbox','allow-scripts');" : "frame('panel').removeAttribute('sandbox');"}frame('panel').style.height='900px';qa.railPreferences={'rail-plan:M':'source-alpha/P-open'};const s=qa.reload('panel');qa.context('M');return s})()`);
    await waitTop(`qa.loaded.panel===${seq}`);
    await bindGuest();
    // Let the hidden/unsized guest settle onto Map with its graph before the host reveals it.
    await wait(`d.querySelector('[data-testid="map-region"]')?.dataset.current==='true'`);
    await frames(4);
    const hidden = await state();
    if (reveal) await evaluate(`(()=>{${reveal};return true})()`);
    await waitTop(`frame('panel').clientWidth === 600`);
    await wait(mapReady);
    await frames(4);
    const shown = await state();
    const panned = await drag();
    await shot(name.replace(':', '-'));
    check(`${name}:opens-on-map`, shown.view === 'true' && shown.width > 0 && shown.height > 0 &&
      (!reveal || hidden.width === 0), { hidden, shown });
    check(`${name}:drag-pans`, panned.moved, { hidden, shown, panned });
    // Keyboard: + zooms only when the controller holds this reading.
    await guest(`const v=d.querySelector('[data-testid="map-viewport"]'),n=v.querySelector('.ap-map-card[tabindex="0"]')??v;n.focus();return true`);
    const before = await transform();
    await c.send('Input.dispatchKeyEvent', { type: 'keyDown', key: '+', text: '+' }); await c.send('Input.dispatchKeyEvent', { type: 'keyUp', key: '+' });
    await frames(3);
    const after = await transform();
    check(`${name}:key-zooms`, before.split(',')[0] !== after.split(',')[0], { before, after });
    await evaluate(`document.querySelector('section[data-frame=panel]').style.transition='';true`);
  }
  check('console', browser.page.errors.length === 0, browser.page.errors);
  writeFileSync(join(artifacts, 'map-open.json'), JSON.stringify({ evidence: 'Synthetic host, source guests, disposable service; not native host', checks }, null, 2));
  const failed = checks.filter(n => !n.pass).length;
  console.log(JSON.stringify({ checks: checks.length, failed }));
  if (failed) process.exitCode = 1;
} finally {
  await browser?.stop(); await fx?.stop(); assets.dispose(); rmSync(scratch, { recursive: true, force: true });
}
