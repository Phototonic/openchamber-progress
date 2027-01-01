// Phone-width touch QA for the dependency map (board Map tab and rail Map view) in an isolated
// Chromium with CDP touch emulation, over the existing synthetic SDK shell and real disposable
// services (plan-task-search-shell.ts, production-map fixture). With --source the guests are
// compiled from TypeScript into a disposable directory (source-guests.ts); tracked bundles are
// never read for the guests or overwritten. The synthetic ready.device reaches each guest's own
// host-ready path, and the run checks that the root data-device-pointer hook (applyDeviceHooks)
// agrees with the map region. Touch emulation and synthetic hints are supporting evidence only, not
// physical-phone certification.
// Usage: node --experimental-strip-types tests/browser/phone-map-qa.ts [--source] [--capture-before]
//   --chromium <path> --artifacts <dir>
//   writes results.json and screenshots into <dir>. Exits non-zero on the first failed check.
// --capture-before is comparison evidence, not acceptance: it records landscape measurements
// without asserting them, skips the landscape gesture/keyboard cases and the CDP post-pan tap
// diagnostic, and runs the remaining checks (including portrait).
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { javascriptLiteral as literal } from '../../shared/javascript-literal.ts';
import { createGuestAssets, type GuestSurface } from './source-guests.ts';
import { startSearchShell } from './plan-task-search-shell.ts';
import { openPage } from './phone-cdp.ts';
import { mapItems } from '../fixtures/dependency-map.ts';
import { PHONE_LAYOUT_HOOKS } from '../../ui/shared/components.ts';

const POINTER_HOOK = PHONE_LAYOUT_HOOKS.pointer;

const arg = (name: string) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined; };
const artifacts = arg('--artifacts'), chromium = arg('--chromium') ?? process.env.CHROMIUM;
const captureBefore = process.argv.includes('--capture-before');
if (!artifacts || !chromium || !existsSync(chromium)) throw new Error('usage: phone-map-qa.ts [--source] [--capture-before] --chromium <path> --artifacts <dir>');
mkdirSync(artifacts, { recursive: true });

type Check = { id: string; pass: boolean; facts?: unknown };
const results: Check[] = [], shots: string[] = [];
function check(id: string, pass: boolean, facts?: unknown) {
  results.push({ id, pass, ...(facts === undefined ? {} : { facts }) });
  if (!pass) throw new Error(`${id} failed: ${JSON.stringify(facts ?? null).slice(0, 800)}`);
}
type Cdp = { send: (method: string, params?: object) => Promise<any>; close: () => void; errors: string[] };
async function connect(url: string): Promise<Cdp> {
  const ws = new WebSocket(url);
  await new Promise<void>((resolve, reject) => { ws.onopen = () => resolve(); ws.onerror = () => reject(new Error('CDP connect failed')); });
  let next = 1; const waiting = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void }>(); const errors: string[] = [];
  ws.onmessage = event => {
    const m = JSON.parse(String(event.data)), w = m.id && waiting.get(m.id);
    if (w) { waiting.delete(m.id); if (m.error) w.reject(new Error(m.error.message)); else w.resolve(m.result); }
    else if (m.method === 'Runtime.exceptionThrown') errors.push(String(m.params.exceptionDetails?.exception?.description ?? m.params.exceptionDetails?.text).slice(0, 300));
  };
  return { errors, close: () => ws.close(), send: (method, params = {}) => new Promise((resolve, reject) => { const id = next++; waiting.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })); }) };
}

// Disposable guest root: /ui/<surface>/{index.html,main.js}. With --source, main.js is compiled now.
const surfaces: GuestSurface[] = ['page', 'panel', 'status'];
const assets = createGuestAssets({ source: process.argv.includes('--source'), surfaces });
mkdirSync('/tmp/opencode', { recursive: true });
const scratch = mkdtempSync('/tmp/opencode/phone-map-qa-');
for (const s of surfaces) {
  mkdirSync(join(scratch, 'ui', s), { recursive: true });
  for (const file of ['index.html', 'main.js']) writeFileSync(join(scratch, 'ui', s, file), assets.read(`/ui/${s}/${file}`)!);
}
const env: NodeJS.ProcessEnv = { PATH: process.env.PATH, HOME: join(scratch, 'home'), TMPDIR: scratch };
for (const key of ['CONFIG', 'CACHE', 'DATA', 'STATE']) { env[`XDG_${key}_HOME`] = join(scratch, key.toLowerCase()); mkdirSync(env[`XDG_${key}_HOME`]!, { recursive: true }); }
env.XDG_RUNTIME_DIR = join(scratch, 'runtime'); mkdirSync(env.XDG_RUNTIME_DIR, { recursive: true, mode: 0o700 }); mkdirSync(env.HOME!, { recursive: true });

let fx: Awaited<ReturnType<typeof startSearchShell>> | null = null, chrome: ChildProcess | null = null, page: Cdp | null = null;
let failure: string | null = null, browserVersion = '';
const facts: Record<string, unknown> = { source: assets.source, evidenceClass: 'synthetic SDK shell, real Chromium touch emulation; not physical-phone proof' };
try {
  fx = await startSearchShell(false, false, 'dependency-map-final', false, true, { guestRoot: scratch });
  // Thirty tasks with parallel work and a shared prerequisite, rendered through the production guests.
  const dense = [
    ...mapItems.map(item => {
      if (item.id === 'A') return { ...item, title: 'Prepare release notes' };
      if (item.id === 'B') return { ...item, title: 'Review the release notes' };
      if (item.id === 'C') return { ...item, status: 'working' };
      if (item.id === 'F') return { ...item, title: 'Überprüfung der übersetzten Versionshinweise vor der Veröffentlichung abschließen' };
      return item;
    }),
    ...Array.from({ length: 21 }, (_, n) => ({
      id: `check-${n}`, title: `Verify package ${n + 1}`, kind: 'task' as const,
      dependencies: [n < 7 ? 'D' : `check-${n - 7}`],
    })),
  ];
  fx.reportMap('P-map', { op: 'revise', title: 'Dependency map fixture', items: dense });
  const profile = join(scratch, 'profile');
  chrome = spawn(chromium, ['--headless=new', '--remote-debugging-port=0', '--remote-debugging-address=127.0.0.1', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-background-networking', '--disable-sync', '--hide-scrollbars', '--window-size=1280,1000', 'about:blank'], { stdio: 'ignore', detached: true, env });
  let devtools = '';
  for (const end = Date.now() + 15_000; Date.now() < end && !devtools;) {
    const f = join(profile, 'DevToolsActivePort');
    if (existsSync(f)) devtools = readFileSync(f, 'utf8').split('\n')[0]; else await new Promise(r => setTimeout(r, 100));
  }
  if (!devtools) throw new Error('Chromium did not start its DevTools endpoint.');
  browserVersion = (await (await fetch(`http://127.0.0.1:${devtools}/json/version`)).json() as { Browser: string }).Browser;
  const targets = await (await fetch(`http://127.0.0.1:${devtools}/json/list`)).json() as { type: string; webSocketDebuggerUrl: string }[];
  page = await connect(targets.find(t => t.type === 'page')!.webSocketDebuggerUrl);
  const c = page;
  await c.send('Runtime.enable'); await c.send('Page.enable');
  await c.send('Emulation.setFocusEmulationEnabled', { enabled: true });
  await c.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });

  const evaluate = async <T = any>(expression: string): Promise<T> => {
    const r = await c.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value as T;
  };
  const guest = <T = any>(f: string, code: string) => evaluate<T>(`(()=>{const w=frame(${literal(f)}).contentWindow,d=w.document;${code}})()`);
  const wait = async (f: string, cond: string, what = cond, ms = 20_000) => {
    const ok = await evaluate<boolean>(`(async()=>{const end=performance.now()+${ms};while(performance.now()<end){try{const w=frame(${literal(f)}).contentWindow,d=w.document;if(${cond})return true}catch{}await new Promise(r=>requestAnimationFrame(r));}return false})()`);
    if (!ok) throw new Error(`timed out waiting (${f}): ${what}`);
  };
  /** Until the guest page's scroll position holds still for 12 frames (fling momentum ends). */
  const settle = async (f: string) => {
    const stable = await evaluate<boolean>(`(async()=>{const d=frame(${literal(f)}).contentDocument;let last=-1,same=0;for(let i=0;i<600&&same<12;i++){const now=d.scrollingElement.scrollTop;same=now===last?same+1:0;last=now;await new Promise(r=>requestAnimationFrame(r))}return same>=12})()`);
    if (!stable) throw Error(`Guest scroll did not settle (${f})`);
  };
  const frames2 = () => evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
  const hook = (id: string) => `[data-testid="${id}"]`;
  const region = hook('map-region'), viewport = hook('map-viewport'), inspector = hook('map-inspector');
  /** Page (top-level CSS px) point of a guest element: its centre, or `at` fractions of its box. */
  const point = (f: string, selector: string, at: [number, number] = [0.5, 0.5]) => evaluate<[number, number] | null>(`(()=>{const fr=frame(${literal(f)}),n=fr.contentDocument.querySelector(${literal(selector)});if(!n)return null;const r=n.getBoundingClientRect(),o=fr.getBoundingClientRect();return [o.x+r.x+r.width*${at[0]},o.y+r.y+r.height*${at[1]}]})()`);
  const need = async (f: string, selector: string, at?: [number, number]) => { const p = await point(f, selector, at); if (!p) throw new Error(`missing ${selector} in ${f}`); return p; };
  const touch = async (type: 'touchStart' | 'touchMove' | 'touchEnd' | 'touchCancel', points: [number, number][]) =>
    c.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id, radiusX: 4, radiusY: 4, force: 1 })) });
  const tap = async (p: [number, number]) => { await touch('touchStart', [p]); await touch('touchEnd', []); await frames2(); };
  /** One finger from `a` to `b` in `steps` moves. `rest`: how long it lies still before it is lifted, so that nothing is flung on. */
  const swipe = async (a: [number, number], b: [number, number], steps = 8, rest = 0) => {
    await touch('touchStart', [a]);
    for (let i = 1; i <= steps; i++) await touch('touchMove', [[a[0] + (b[0] - a[0]) * i / steps, a[1] + (b[1] - a[1]) * i / steps]]);
    if (rest) await new Promise(resolve => setTimeout(resolve, rest));
    await touch('touchEnd', []); await frames2();
  };
  const pinch = async (centre: [number, number], from: number, to: number, steps = 8) => {
    const at = (d: number): [number, number][] => [[centre[0] - d / 2, centre[1]], [centre[0] + d / 2, centre[1]]];
    await touch('touchStart', at(from));
    for (let i = 1; i <= steps; i++) await touch('touchMove', at(from + (to - from) * i / steps));
    await touch('touchEnd', []); await frames2();
  };
  const mouse = async (type: string, [x, y]: [number, number], buttons = 1) => c.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons, clickCount: 1 });
  const key = async (k: string) => { const codes: Record<string, number> = { Enter: 13, ArrowRight: 39, ArrowLeft: 37, Escape: 27 }; for (const type of ['keyDown', 'keyUp']) await c.send('Input.dispatchKeyEvent', { type, key: k, code: k, windowsVirtualKeyCode: codes[k] ?? 0, ...(type === 'keyDown' && k === 'Enter' ? { text: '\r' } : {}) }); await frames2(); };
  const transform = (f: string) => guest<{ x: number; y: number; zoom: number }>(f, `const n=d.querySelector('${hook('map-world')}'),m=/translate\\(([-\\d.e]+)px, ?([-\\d.e]+)px\\) scale\\(([-\\d.e]+)\\)/.exec(n.style.transform);return {x:+m[1],y:+m[2],zoom:+m[3]}`);
  const selected = (f: string) => guest<string>(f, `return d.querySelector('${inspector}')?.dataset.selected??''`);
  const scrollTop = (f: string) => guest<number>(f, `return d.scrollingElement.scrollTop`);
  const noOverflow = (f: string) => guest<boolean>(f, `return d.documentElement.scrollWidth<=d.documentElement.clientWidth`);
  const shot = async (name: string, f: string, selector = region, height = 1400) => {
    await guest(f, `d.querySelector(${literal(selector)})?.scrollIntoView({block:'start'});return true`); await frames2();
    const r = await evaluate<number[]>(`(()=>{const fr=frame(${literal(f)}),n=fr.contentDocument.querySelector(${literal(selector)}),a=n.getBoundingClientRect(),o=fr.getBoundingClientRect();return [scrollX+o.x+a.x,scrollY+o.y+Math.max(0,a.y),a.width,Math.min(a.height,o.height-Math.max(0,a.y))]})()`);
    const png = await c.send('Page.captureScreenshot', { format: 'png', clip: { x: Math.max(0, r[0] - 8), y: Math.max(0, r[1] - 8), width: r[2] + 16, height: Math.min(r[3] + 16, height), scale: 1 } });
    writeFileSync(join(artifacts, `${name}.png`), Buffer.from(png.data, 'base64')); shots.push(`${name}.png`);
  };
  const DEVICE = { formFactor: 'phone', pointer: 'coarse', insets: { top: 47, right: 0, bottom: 34, left: 0 }, keyboard: 0 };
  /** Simulated ready.device: wrap the guest window's postMessage from the shell's realm, so the
   * message still comes from the shell (event.source) and only `ready` gains the hint. */
  const withDevice = async (f: string, device: object | null) => evaluate(`(()=>{const w=frame(${literal(f)}).contentWindow;w.__qaPost??=w.postMessage;const post=w.__qaPost,dev=${literal(device)};w.postMessage=function(m,o){if(m&&m.type==='ready'){m={...m,payload:{...m.payload}};if(dev)m.payload.device=dev;else delete m.payload.device}return post.call(w,m,o)};qa.ready(${literal(f)});return true})()`);
  const phone = async (f: string, coarseMedia = true) => {
    await c.send('Emulation.setDeviceMetricsOverride', { width: 430, height: 940, deviceScaleFactor: 2, mobile: coarseMedia });
    await c.send('Emulation.setTouchEmulationEnabled', { enabled: coarseMedia, maxTouchPoints: 5 });
    await evaluate(`qa.show([${literal(f)}],390);frame(${literal(f)}).style.height='844px';true`);
    await wait(f, 'w.innerWidth===390', `${f} at 390`);
  };
  const desktop = async (f: string) => {
    await c.send('Emulation.setTouchEmulationEnabled', { enabled: false });
    await c.send('Emulation.clearDeviceMetricsOverride');
    await evaluate(`qa.show([${literal(f)}],1200);frame(${literal(f)}).style.height='1000px';true`);
    await wait(f, 'w.innerWidth===1200', `${f} at 1200`);
  };
  const ready = (f: string) => wait(f, `d.querySelector('${region}')?.dataset.current==='true'&&d.querySelector('${viewport}')&&d.querySelector('${hook('map-world')}')`, 'current map');
  const toolbarWidths = async (f: string, locale: string) => {
    for (const width of [320, 360, 430, 390]) {
      await evaluate(`qa.show([${literal(f)}],${width});true`);
      await wait(f, `w.innerWidth===${width}`, `${f} at ${width}`);
      await frames2();
      const geometry = await guest(f, `const bar=d.querySelector('${hook('map-toolbar')}').getBoundingClientRect(),
        controls=[...d.querySelectorAll('.ap-map-toolbar .ap-map-tool,.ap-map-toolbar .ap-map-help-trigger')],
        rects=controls.map(n=>n.getBoundingClientRect());
        return {width:bar.width, tops:rects.map(r=>r.top), fits:rects.every((r,i)=>r.width>=44&&r.height>=44
          &&r.left>=bar.left&&r.right<=bar.right&&(!i||r.left>=rects[i-1].right)), count:rects.length,
          named:controls.every(n=>n.getAttribute('aria-label')||n.textContent.trim())};`);
      check(`${f}-${locale}-toolbar-${width}`, geometry.count===6 && Math.max(...geometry.tops)-Math.min(...geometry.tops)<1
        && geometry.fits && geometry.named, geometry);
    }
  };
  const smallTargets = (f: string) => guest<string[]>(f, `return [...d.querySelectorAll('${region} :is(.ap-map-tool,.ap-map-select,.oc-sdk-btn,.ap-map-help-trigger,.ap-map-rel-item),.ap-map-switch .oc-sdk-btn')].filter(n=>n.getClientRects().length).map(n=>{const r=n.getBoundingClientRect();return [n.dataset.testid??n.closest('[data-testid]')?.dataset.testid??n.className,Math.round(r.width),Math.round(r.height)]}).filter(([,w,h])=>w<44||h<44).map(x=>x.join(':'))`);
  const focusCurrent = async (f: string, input: 'touch' | 'mouse') => {
    await guest(f, `d.querySelector('${hook('map-toolbar')}').scrollIntoView({block:'center'});return true`); await settle(f);
    const press = async (id: string) => {
      const p = await need(f, hook(id));
      if (input === 'touch') await tap(p);
      else { await mouse('mouseMoved', p, 0); await mouse('mousePressed', p); await mouse('mouseReleased', p, 0); await frames2(); }
    };
    await press('map-fit-all');
    const before = await guest(f, `return {selected:d.querySelector('${inspector}').dataset.selected,group:d.querySelector('${hook('map-group')}').value,status:d.querySelector('${hook('map-status')} [aria-pressed="true"]').textContent}`);
    await guest(f, `w.__currentMessages=[];w.__currentObserver?.disconnect();const a=d.querySelector('${hook('map-announcer')}');w.__currentObserver=new MutationObserver(()=>{if(a.textContent)w.__currentMessages.push(a.textContent)});w.__currentObserver.observe(a,{subtree:true,childList:true,characterData:true});d.querySelector('${hook('map-focus-current')}').addEventListener('click',()=>w.__currentFocus=d.activeElement?.getAttribute('data-testid')??d.activeElement?.tagName,{capture:true,once:true});return true`);
    await press('map-focus-current');
    await wait(f, 'w.__currentMessages.length>0', `${input} Focus current work`);
    const after = await guest(f, `w.__currentObserver.disconnect();return {selected:d.querySelector('${inspector}').dataset.selected,group:d.querySelector('${hook('map-group')}').value,status:d.querySelector('${hook('map-status')} [aria-pressed="true"]').textContent,focus:(d.activeElement?.getAttribute('data-testid')??d.activeElement?.tagName)===w.__currentFocus,messages:w.__currentMessages.length}`);
    check(`${f}-${input}-focus-current-keeps-reading`, before.selected===after.selected&&before.group===after.group&&before.status===after.status&&after.focus&&after.messages===1, {before,after});
    await guest(f, `d.querySelector('${viewport}').scrollIntoView({block:'center'});return true`); await settle(f);
  };

  await openPage(c, `http://127.0.0.1:${fx.port}/`);
  await wait('page', `d.querySelector('[data-testid="plan-view"]')`, 'board loaded');
  // Host-fixture chrome only: do not let the legacy 980px mobile viewport shrink a 390px guest.
  await evaluate(`(()=>{const n=document.createElement('meta');n.name='viewport';n.content='width=device-width,initial-scale=1';document.head.append(n);document.querySelectorAll('section').forEach(n=>n.style.margin='0');return true})()`);

  // ── Board at 390 with touch emulation and a simulated phone device hint.
  await phone('page');
  facts.coarseMedia = await guest('page', `return w.matchMedia('(pointer: coarse)').matches`);
  await withDevice('page', DEVICE);
  // Narrow boards hide desktop rows. Select through the visible phone picker, not a zero-size row.
  await wait('page', `d.querySelector('.ap-board-picker .oc-sdk-trigger')`, 'phone plan picker');
  await tap(await need('page', '.ap-board-picker .oc-sdk-trigger'));
  await wait('page', `[...d.querySelectorAll('.oc-sdk-option-label')].some(n=>n.textContent==='Dependency map fixture')`, 'map plan option');
  await guest('page', `[...d.querySelectorAll('.oc-sdk-option-label')].find(n=>n.textContent==='Dependency map fixture').scrollIntoView({block:'nearest'});return true`);await frames2();
  await tap(await guest<[number, number]>('page', `const n=[...d.querySelectorAll('.oc-sdk-option-label')].find(n=>n.textContent==='Dependency map fixture'),r=n.getBoundingClientRect(),o=w.frameElement.getBoundingClientRect();return [o.x+r.x+r.width/2,o.y+r.y+r.height/2]`));
  await wait('page', `d.querySelector('[data-testid="plan-view-map"] button')`, 'Map switch');
  await guest('page', `d.querySelector('[data-testid="plan-view-map"] button').scrollIntoView({block:'center'});return true`); await frames2();
  await tap(await need('page', '[data-testid="plan-view-map"] button'));
  await ready('page');
  await wait('page', `d.querySelector('[data-testid="map-title"]')?.textContent==='Dependency map fixture'`, 'source-qualified phone selection');
  await tap(await need('page', '[data-testid="plan-view-list"] button'));
  await wait('page', `!d.querySelector('${viewport}')`, 'coarse List tap');
  await tap(await need('page', '[data-testid="plan-view-map"] button'));
  await ready('page');check('board-switch-native-taps', true);
  await guest('page', `d.querySelector('${hook('map-help-trigger')}').scrollIntoView({block:'center'});return true`);await settle('page');
  await tap(await need('page', hook('map-help-trigger')));
  await wait('page', `d.querySelector('${hook('map-help')}').open`, 'first coarse Help tap');
  check('board-help-touch-wording', await guest('page', `return d.querySelector('${hook('map-help')}').open&&!!d.querySelector('${hook('map-touch-help')}')`));
  await tap(await need('page', hook('map-help-trigger')));
  await wait('page', `!d.querySelector('${hook('map-help')}').open`, 'coarse Help close tap');
  check('board-help-native-first-tap', true);
  await guest('page', `d.querySelector('${viewport}').scrollIntoView({block:'center'});return true`); await frames2();
  check('board-coarse-flag', await guest('page', `return d.querySelector('${region}').dataset.pointer==='coarse'`), { coarseMedia: facts.coarseMedia });
  // The phone layout's root hook comes from the same ready.device through the guest's own host-ready path.
  check('board-root-pointer-hook-host-ready', await guest('page', `return d.documentElement.getAttribute('${POINTER_HOOK}')==='coarse'`));
  facts.deviceHooks = 'host-ready';
  // The same hint's 47 px top inset pads the board above the map (phone layout's top edge).
  const boardTop = await guest<number>('page', `return parseFloat(getComputedStyle(d.querySelector('[data-testid="progress-root"]')).paddingTop)`);
  check('board-top-inset-respected', boardTop === 47, { boardTop });
  check('board-no-horizontal-overflow', await noOverflow('page'));
  check('board-touch-action', await guest('page', `return getComputedStyle(d.querySelector('${viewport}')).touchAction==='none'`));
  check('board-44px-targets', (await smallTargets('page')).length === 0, await smallTargets('page'));
  await toolbarWidths('page', 'en');
  // Readable framing: the current-work card is inside the canvas, a compact one at its full size.
  const first = await guest<{ id: string; width: number; compact: boolean; inside: boolean; zoom: string }>('page', `const v=d.querySelector('${viewport}').getBoundingClientRect(),n=d.querySelector('[data-testid="map-card-B"]'),r=n.getBoundingClientRect();return {id:n.dataset.task,width:Math.round(r.width),compact:'compact' in d.querySelector('${region}').dataset,inside:r.left>=v.left-1&&r.right<=v.right+1&&r.top>=v.top-1&&r.bottom<=v.bottom+1,zoom:d.querySelector('${hook('map-zoom-level')}').textContent}`);
  check('board-readable-initial-framing', first.compact && first.width >= 135 && first.inside, first);
  const canvasHeight = await guest<number>('page', `return d.querySelector('${viewport}').getBoundingClientRect().height`);
  check('board-canvas-leaves-page-scroll-room', canvasHeight <= Math.min(480, 844 * .56), { canvasHeight });
  await shot('map', 'page');
  const opening = (f: string) => guest(f, `const view=d.querySelector('${viewport}').getBoundingClientRect(),
    active=d.querySelector('${hook('map-card-B')}').getBoundingClientRect();
    return {tasks:d.querySelectorAll('.ap-map-card').length, activeWidth:active.width,
      centreOffset:(active.left+active.right)/2-(view.left+view.right)/2, topOffset:active.top-view.top-1,
      activeInside:active.left>=view.left && active.right<=view.right && active.top>=view.top && active.bottom<=view.bottom,
      connected:!!d.querySelector('path[data-from="A"][data-to="B"]')}`);
  // Opening shows the current card with its row at the top margin, and the arrow from its prerequisite.
  const checkOpening = async (f: string) => {
    const measured = await opening(f);
    check(`${f}-dense-opening`, measured.tasks === 30 && measured.activeInside && measured.activeWidth >= 135 && measured.connected, measured);
  };
  const checkCardType = async (surface: string, label: string) => {
    const cards = await guest<boolean>(surface, `return ['A','B','F'].every(id => {
      const card = d.querySelector('[data-testid="map-card-'+id+'"]');
      const title = card.querySelector('.ap-map-card-title'), status = card.querySelector('.ap-map-card-status');
      const word = status.querySelector('.ap-map-card-word,.ap-map-card-time'), titleStyle = getComputedStyle(title), wordStyle = getComputedStyle(word);
      return title.offsetTop + title.offsetHeight <= status.offsetTop && status.offsetTop + status.offsetHeight <= card.clientHeight
        && parseFloat(titleStyle.fontSize) > parseFloat(wordStyle.fontSize) && Number(titleStyle.fontWeight) > Number(wordStyle.fontWeight)
        && card.getAttribute('aria-label').startsWith(title.textContent) && !!word.textContent
        && card.querySelector('.ap-map-mark').dataset.mark === card.dataset.status
        && (id !== 'F' || [2, 3].includes(Math.round((title.offsetHeight - parseFloat(titleStyle.paddingTop)) / parseFloat(titleStyle.lineHeight))));
    })`);
    check(`${label}-title-first-done-working-blocked`, cards);
  };
  await checkOpening('page');
  await checkCardType('page', 'phone-board');
  await tap(await need('page', hook('map-focus-current')));

  // Tap selects; the stacked inspector names it; no hover was needed.
  await tap(await need('page', hook('map-card-B')));
  await wait('page', `d.querySelector('${inspector}')?.dataset.selected==='B'`, 'tap selected B');
  check('board-tap-selects', await guest('page', `return d.querySelector('${hook('map-card-B')}').getAttribute('aria-current')==='true'`));
  // The phone opening no longer offsets the card toward its prerequisite, so reachability is checked here: the
  // selected card's stacked inspector lists its one prerequisite by title, and choosing it selects that task.
  check('opening-prerequisite-reachable-in-inspector', await guest('page', `const l=[...d.querySelectorAll('${inspector} [data-testid="map-prerequisites"] .ap-map-rel-title')].map(n=>n.textContent);return l.length===1&&l[0]==='Prepare release notes'`));
  await focusCurrent('page', 'touch');
  // One finger on a card pans the map, keeps the selection and does not scroll the page.
  const t0 = await transform('page'), s0 = await scrollTop('page');
  const onCard = await need('page', hook('map-card-B'));
  await swipe(onCard, [onCard[0] - 60, onCard[1] - 40]);
  const t1 = await transform('page');
  check('board-finger-pan-from-card', Math.abs(t1.x - t0.x + 60) < 2 && Math.abs(t1.y - t0.y + 40) < 2 && await selected('page') === 'B' && await scrollTop('page') === s0, { t0, t1 });
  // Two fingers zoom around the point between them.
  const centre = await need('page', viewport);
  const before = await transform('page');
  await pinch(centre, 80, 160);
  const after = await transform('page');
  const anchor = await guest<[number, number]>('page', `const r=d.querySelector('${viewport}').getBoundingClientRect(),o=w.frameElement.getBoundingClientRect();return [${centre[0]}-o.x-r.x,${centre[1]}-o.y-r.y]`);
  const world = (t: typeof before) => [(anchor[0] - (t.x - 28 * t.zoom)) / t.zoom, (anchor[1] - (t.y - 28 * t.zoom)) / t.zoom];
  check('board-pinch-zooms-around-midpoint', after.zoom > before.zoom * 1.8 && Math.hypot(world(after)[0] - world(before)[0], world(after)[1] - world(before)[1]) < 3 && await selected('page') === 'B' && await scrollTop('page') === s0, { before, after });
  await pinch(centre, 160, 80);
  check('board-pinch-out', (await transform('page')).zoom < after.zoom);
  await shot('map-selected', 'page');
  // A background tap clears the selection once.
  // Clearing removes the inspector below the map, so a page scrolled to its end gets shorter and moves under the
  // finger. The browser's click still belongs to the map: it must not land on whatever control moves there.
  await guest('page', `d.scrollingElement.scrollTop=d.scrollingElement.scrollHeight;w.__clicks=[];w.addEventListener('click',e=>w.__clicks.push(e.target.closest('[data-testid]')?.dataset.testid??e.target.tagName),true);return true`); await settle('page');
  const tapScroll = await scrollTop('page');
  // A touch snaps to a button within its few-pixel radius, so the point needs 16 px of clear canvas all round.
  const emptyPoint = () => guest<[number, number] | null>('page', `const v=d.querySelector('${viewport}').getBoundingClientRect(),o=w.frameElement.getBoundingClientRect();const clear=(x,y)=>{const n=d.elementFromPoint(x,y);return !!n&&!!n.closest('${viewport}')&&!n.closest('button')};for(let y=v.top+20;y<v.bottom-20;y+=12)for(let x=v.left+20;x<v.right-20;x+=12){if(clear(x,y)&&[[-16,0],[16,0],[0,-16],[0,16]].every(([dx,dy])=>clear(x+dx,y+dy)))return [o.x+x,o.y+y]}return null`);
  const empty = await emptyPoint();
  if (!empty) throw new Error('no empty canvas point');
  await tap(empty);
  await wait('page', `!d.querySelector('${inspector}')?.dataset.selected`, 'background tap cleared');
  check('board-background-tap-clears', true);
  await wait('page', 'w.__clicks.length', 'the tap delivers its click');
  await settle('page');
  const pressed = await guest('page', `return {clicks:w.__clicks,onMap:w.__clicks.every(id=>['map-viewport','map-world'].includes(id)),inbox:d.querySelector('${hook('needs-you-toggle')}').getAttribute('aria-expanded'),scroll:d.scrollingElement.scrollTop}`);
  check('board-background-tap-presses-nothing-else', pressed.clicks.length === 1 && pressed.onMap && pressed.inbox === 'false', { tapScroll, ...pressed });
  check('board-background-tap-moved-the-page', pressed.scroll < tapScroll, { tapScroll, ...pressed });
  // A long press clears only if the browser gives it a click, and the next tap elsewhere still works.
  await guest('page', `d.querySelector('${hook('map-card-B')}').focus();return true`); await key('Enter');
  await wait('page', `d.querySelector('${inspector}')?.dataset.selected==='B'`, 'B selected for the long press');
  await settle('page');
  const held = await emptyPoint(); if (!held) throw new Error('no empty canvas point for the long press');
  await guest('page', 'w.__clicks=[];return true');
  await touch('touchStart', [held]); await new Promise(r => setTimeout(r, 900)); await touch('touchEnd', []); await frames2();
  const longPress = await guest<string[]>('page', 'return w.__clicks');
  check('board-long-press-clears-only-with-a-click', await selected('page') === (longPress.length ? '' : 'B'), { longPress, now: await selected('page') });
  // Toolbar buttons are labelled tap alternatives to the gestures.
  const z = (await transform('page')).zoom;
  await tap(await need('page', hook('map-zoom-in')));
  check('board-zoom-button-tap', (await transform('page')).zoom > z);
  await tap(await need('page', hook('map-fit-all')));
  // Compare gestures at the same height, with room to pan the map and a separately
  // verified page-scroll control. Run the canvas gesture first so a page fling and
  // the intervening iframe resize cannot contaminate the no-scroll measurement.
  await evaluate(`frame('page').style.height='600px';true`); await wait('page','w.innerHeight===600');
  await guest('page', `d.querySelector('${hook('map-focus-current')}').scrollIntoView({block:'center'});return true`); await settle('page');
  await tap(await need('page', hook('map-focus-current')));
  await wait('page', `d.querySelector('${hook('map-zoom-level')}')?.textContent.match(/^(100|9[05])%$/)`, 'readable canvas framing before swipe');
  await guest('page', `d.querySelector('${viewport}').scrollIntoView({block:'center'});return true`); await settle('page');
  const distance = 120;
  const pan = await guest<{ start: [number, number]; end: [number, number]; hit: boolean; travel: number }>('page', `
    const n=d.querySelector('${viewport}'),v=n.getBoundingClientRect(),f=w.frameElement.getBoundingClientRect();
    const x=(v.left+v.right)/2,y=(v.top+v.bottom)/2,start=y+${distance}/2,end=y-${distance}/2;
    const hits=py=>n.contains(d.elementFromPoint(x,py))&&w.parent.document.elementFromPoint(f.x+x,f.y+py)===w.frameElement;
    const cards=[...n.querySelectorAll('.ap-map-card')].map(card=>card.getBoundingClientRect());
    return {start:[f.x+x,f.y+start],end:[f.x+x,f.y+end],hit:hits(start)&&hits(end),travel:Math.max(...cards.map(r=>r.bottom))-v.bottom}`);
  check('board-canvas-swipe-has-travel-and-visible-target', pan.hit && pan.travel >= distance, pan);
  const s1 = await scrollTop('page'), tc = await transform('page');
  await swipe(pan.start, pan.end, 10);
  await settle('page');
  const s2 = await scrollTop('page'), tm = await transform('page');
  check('board-canvas-swipe-pans-not-scrolls', s2 === s1 && Math.abs(tm.y - tc.y + distance) < 2 && tm.zoom === tc.zoom, { s1, s2, tc, tm });

  // Swipe the progress bar, not the view switch next to the gesture-owning canvas.
  await guest('page', `w.scrollTo(0,0);return true`); await settle('page');
  const top0 = await scrollTop('page');
  const header = await need('page', '[data-testid="progress-bar"]');
  await swipe(header, [header[0], Math.max(10,header[1] - 120)], 10);
  await settle('page');
  const scrolled = await scrollTop('page') - top0;
  check('board-page-scrolls-outside-canvas', scrolled > 0, { top0, scrolled });
  await evaluate(`frame('page').style.height='844px';true`); await wait('page','w.innerHeight===844');
  // A pan that is lifted in motion is flung on, and Chromium spends the next tap on stopping it, on any
  // control. The finger rests first here. Should a tap still get lost, that says nothing: each control
  // gets a few pans with one tap each, and only Help that never answers while a native control does is
  // a fault. First-tap acceptance is above.
  if (!captureBefore) {
    const TRIES = 5, comparison: { control: string; activated: boolean; tries: number; events: unknown }[] = [];
    for (const control of ['help', 'native-summary', 'native-button']) for (let tries = 1; tries <= TRIES; tries++) {
      await guest('page', `d.querySelector('${viewport}').scrollIntoView({block:'center'});return true`);await settle('page');
      const middle = await need('page', viewport);
      await swipe([middle[0], middle[1] + 60], [middle[0], middle[1] - 60], 10, 150);
      await guest('page', `d.querySelector('${hook('map-help-trigger')}').scrollIntoView({block:'center'});return true`);await settle('page');
      const selector = control === 'help' ? hook('map-help-trigger') : '[data-testid="post-pan-native-control"]';
      await guest('page', `w.__postPanEvents=[];w.__postPanClicks=0;
        if(${literal(control)}!=='help'){
          const r=d.querySelector('${hook('map-help-trigger')}').getBoundingClientRect(),host=d.createElement('div');
          host.dataset.testid='post-pan-native-host';host.style.cssText='position:fixed;z-index:99999;background:white;color:black';
          Object.assign(host.style,{left:r.x+'px',top:r.y+'px',width:r.width+'px',height:r.height+'px'});
          const n=d.createElement(${literal(control)}==='native-summary'?'details':'button');
          if(${literal(control)}==='native-summary'){const s=d.createElement('summary');s.textContent='Native';s.dataset.testid='post-pan-native-control';Object.assign(s.style,{width:r.width+'px',height:r.height+'px'});n.append(s);}
          else{n.type='button';n.textContent='Native';n.dataset.testid='post-pan-native-control';Object.assign(n.style,{width:r.width+'px',height:r.height+'px'});n.onclick=()=>w.__postPanClicks++;}
          host.append(n);d.body.append(host);
        }
        w.__postPanListeners=['pointerdown','pointerup','touchstart','touchend','mousedown','mouseup','click'].map(type=>{const fn=e=>w.__postPanEvents.push({type,target:e.target?.dataset?.testid,prevented:e.defaultPrevented});d.addEventListener(type,fn,true);return[type,fn]});return true`);
      await tap(await need('page', selector));
      let activated = true;
      const condition = control === 'help' ? `d.querySelector('${hook('map-help')}').open` : control === 'native-summary' ? `d.querySelector('${selector}').parentElement.open` : 'w.__postPanClicks>0';
      try { await wait('page', condition, `${control} first post-pan tap`, 1500); } catch { activated = false; }
      if (activated || tries === TRIES) comparison.push({control,activated,tries,events:await guest('page','return w.__postPanEvents')});
      await guest('page', `for(const[type,fn]of w.__postPanListeners)d.removeEventListener(type,fn,true);d.querySelector('[data-testid="post-pan-native-host"]')?.remove();d.querySelector('${hook('map-help')}').open=false;return true`);
      if (activated) break;
    }
    writeFileSync(join(artifacts, 'post-pan-controls.json'), JSON.stringify({sameRawTap:true,samePrecedingPan:true,nativeControlsOutsideMap:true,physicalPhoneVerified:false,comparison},null,2));
    check('board-post-pan-tap-matches-native-controls', comparison[0]!.activated || !comparison.slice(1).some(row => row.activated), comparison.map(({ control, activated, tries }) => ({ control, activated, tries })));
  }
  check('board-help-touch-wording', await guest('page', `return !!d.querySelector('${hook('map-touch-help')}')`));
  // Reduced motion: no running animation or transition anywhere in the map after gestures.
  check('board-reduced-motion-still', await guest('page', `return d.getAnimations().filter(a=>a.playState==='running').length===0&&getComputedStyle(d.querySelector('${hook('map-world')}')).transitionDuration==='0s'`));
  // Device hint absent and no coarse media: plain responsive layout, no fabricated phone presentation.
  await withDevice('page', null); await phone('page', false); await ready('page');
  await wait('page', `!d.querySelector('${region}').dataset.pointer`, 'fine media repaint');
  check('board-no-hint-fine-media-not-coarse', await guest('page', `return !d.querySelector('${region}').dataset.pointer&&!d.querySelector('${hook('map-touch-help')}')`) && await noOverflow('page'));
  check('board-no-hint-root-hook-removed', await guest('page', `return !d.documentElement.hasAttribute('${POINTER_HOOK}')`));

  // ── Dark theme and Russian long labels on the phone board.
  await withDevice('page', DEVICE); await phone('page');
  await evaluate(`qa.theme('dark');true`); await ready('page'); await frames2();
  // Zoom buttons provide a gesture-free return from Fit's overview to readable cards.
  await guest('page', `d.querySelector('${hook('map-zoom-in')}').scrollIntoView({block:'center'});return true`); await settle('page');
  for (let step = 0; step < 30 && (await transform('page')).zoom < 1; step++) await tap(await need('page', hook('map-zoom-in')));
  check('board-zoom-buttons-readable', (await transform('page')).zoom >= 1, await transform('page'));
  check('board-dark-no-overflow', await noOverflow('page'));
  await shot('map-dark', 'page');
  await evaluate(`qa.theme('light');qa.locale='ru';qa.ready();true`);
  await wait('page', `d.querySelector('${hook('map-help-trigger')}')?.getAttribute('aria-label')==='Справка и фильтры карты'`, 'Russian map');
  await ready('page');
  check('board-russian-no-overflow', await noOverflow('page') && (await smallTargets('page')).length === 0, await smallTargets('page'));
  await toolbarWidths('page', 'ru');
  check('board-russian-touch-help', await guest('page', `return (d.querySelector('${hook('map-touch-help')}')?.textContent??'').startsWith('Тап')`));
  await shot('map-ru', 'page');
  await evaluate(`qa.locale='en';qa.ready();true`); await wait('page', `d.querySelector('${hook('map-help-trigger')}')?.getAttribute('aria-label')==='Map help and filters'`, 'English map');

  // ── Rail Map at 390 with touch.
  await phone('panel'); await withDevice('panel', DEVICE);
  await wait('panel', `d.querySelector('${hook('plan-selector')} .oc-sdk-trigger')`, 'rail picker');
  const options = async () => guest<string[]>('panel', `return [...d.querySelectorAll('.oc-sdk-option-label')].map(n=>n.textContent)`);
  await guest('panel', `d.querySelector('${hook('plan-selector')} .oc-sdk-trigger').scrollIntoView({block:'center'});return true`); await settle('panel');
  await tap(await need('panel', `${hook('plan-selector')} .oc-sdk-trigger`));
  await wait('panel', `d.querySelector('.oc-sdk-option-label')`, 'rail options opened by tap');
  const index = (await options()).indexOf('Dependency map fixture');
  if (index < 0) throw new Error('missing rail plan');
  await tap(await need('panel', `.oc-sdk-popup [role="option"]:nth-of-type(${index + 1})`));
  await wait('panel', `d.querySelector('${hook('plan-view-map')} button')`, 'rail Map switch');
  check('rail-switch-44px', await guest('panel', `return [...d.querySelectorAll('${hook('plan-view')} button')].every(n=>n.getBoundingClientRect().height>=44)`));
  await tap(await need('panel', `${hook('plan-view-map')} button`));
  await ready('panel');
  await guest('panel', `d.querySelector('${viewport}').scrollIntoView({block:'center'});return true`); await frames2();
  check('rail-root-pointer-hook-host-ready', await guest('panel', `return d.documentElement.getAttribute('${POINTER_HOOK}')==='coarse'&&d.querySelector('${region}').dataset.pointer==='coarse'`));
  check('rail-coarse-and-targets', await guest('panel', `return d.querySelector('${region}').dataset.pointer==='coarse'`) && (await smallTargets('panel')).length === 0 && await noOverflow('panel'), await smallTargets('panel'));
  await checkOpening('panel');
  await checkCardType('panel', 'phone-rail');
  await toolbarWidths('panel', 'en');
  await tap(await need('panel', hook('map-card-B')));
  await wait('panel', `d.querySelector('${inspector}')?.dataset.selected==='B'`, 'rail tap selected');
  await focusCurrent('panel', 'touch');
  // Native switch acceptance precedes pan; post-pan tap suppression is compared to native controls above.
  await guest('panel', `d.querySelector('${hook('plan-view-list')} button').scrollIntoView({block:'center'});return true`); await frames2();
  await tap(await need('panel', `${hook('plan-view-list')} button`));
  await wait('panel', `d.querySelector('${hook('item-B')}')&&!d.querySelector('${region}')`, 'rail list after map');
  check('rail-view-as-list-tap', true);
  await tap(await need('panel', `${hook('plan-view-map')} button`)); await ready('panel');
  await guest('panel', `d.querySelector('${viewport}').scrollIntoView({block:'center'});return true`);await frames2();
  const r0 = await transform('panel'), railCard = await need('panel', hook('map-card-B'));
  await swipe(railCard, [railCard[0] + 40, railCard[1] + 30]);
  const r1 = await transform('panel');
  check('rail-finger-pan-keeps-selection', Math.abs(r1.x - r0.x - 40) < 2 && Math.abs(r1.y - r0.y - 30) < 2 && await selected('panel') === 'B', { r0, r1 });
  await shot('map-rail', 'panel');

  // ── Desktop: mouse and keyboard behaviour unchanged (fine pointer, no touch).
  await withDevice('page', null); await desktop('page'); await ready('page');
  await guest('page', `d.querySelector('${viewport}').scrollIntoView({block:'center'});return true`); await frames2();
  check('desktop-not-coarse', await guest('page', `return !d.querySelector('${region}').dataset.pointer&&getComputedStyle(d.querySelector('${hook('map-zoom-in')}')).height==='28px'`));
  const fitAll = await need('page', hook('map-fit-all'));
  await mouse('mouseMoved', fitAll, 0); await mouse('mousePressed', fitAll); await mouse('mouseReleased', fitAll, 0); await frames2();
  await focusCurrent('page', 'mouse');
  await checkCardType('page', 'desktop-board');
  await shot('map-desktop-opening', 'page', viewport);
  // The following mouse/card cases deliberately start from the whole-plan view.
  await guest('page', `d.querySelector('${hook('map-fit-all')}').focus();return true`); await key('Enter');
  const card = await need('page', hook('map-card-C'));
  await guest('page', `w.__qaDown=[];d.addEventListener('pointerdown',e=>w.__qaDown.push(e.pointerType+':'+(e.target.closest('[data-testid]')?.dataset.testid)),{capture:true});return true`);
  await mouse('mouseMoved', card, 0); await mouse('mousePressed', card); await frames2();
  // Measured after the press: focusing a card may already pan it clear of the canvas edge (existing rule).
  const d0 = await transform('page');
  // Released well off the card (so no click selects it): a mouse drag from a card never pans.
  for (let i = 1; i <= 6; i++) await mouse('mouseMoved', [card[0], card[1] + i * 25]);
  await mouse('mouseReleased', [card[0], card[1] + 150], 0); await frames2();
  const cardDrag = { d0, d1: await transform('page'), down: await guest<string[]>('page', `return w.__qaDown`) };
  check('desktop-card-mouse-drag-does-not-pan', JSON.stringify(cardDrag.d1) === JSON.stringify(d0) && cardDrag.down.join() === 'mouse:map-card-C', cardDrag);
  const bg = await guest<[number, number] | null>('page', `const v=d.querySelector('${viewport}').getBoundingClientRect(),o=w.frameElement.getBoundingClientRect();for(let y=v.top+6;y<v.bottom-6;y+=12)for(let x=v.left+6;x<v.right-6;x+=12){const n=d.elementFromPoint(x,y);if(n&&n.closest('${viewport}')&&!n.closest('button'))return [o.x+x,o.y+y]}return null`);
  if (!bg) throw new Error('no desktop background point');
  const d1 = await transform('page');
  await mouse('mouseMoved', bg, 0); await mouse('mousePressed', bg);
  for (let i = 1; i <= 5; i++) await mouse('mouseMoved', [bg[0] + i * 8, bg[1] + i * 4]);
  await mouse('mouseReleased', [bg[0] + 40, bg[1] + 20], 0); await frames2();
  const d2 = await transform('page');
  check('desktop-background-mouse-drag-pans', Math.abs(d2.x - d1.x - 40) < 2 && Math.abs(d2.y - d1.y - 20) < 2, { d1, d2 });
  const selectC = async () => {
    await guest('page', `d.querySelector('${hook('map-card-C')}').focus();return true`); await key('Enter');
    await wait('page', `d.querySelector('${inspector}')?.dataset.selected==='C'`, 'keyboard select C');
  };
  // A mouse or pen click on the background clears with its click, not with the release before it.
  for (const pointerType of ['mouse', 'pen']) {
    await selectC();
    const at = await emptyPoint(); if (!at) throw new Error('no desktop click point');
    await guest('page', `w.__order=[];const note=e=>{if(e.pointerType==='${pointerType}')w.__order.push([e.type,d.querySelector('${inspector}')?.dataset.selected??''])};for(const t of ['pointerup','click'])w.addEventListener(t,t==='click'?e=>note(e):e=>queueMicrotask(()=>note(e)),{capture:true,once:true});return true`);
    for (const [type, buttons] of [['mouseMoved', 0], ['mousePressed', 1], ['mouseReleased', 0]] as const)
      await c.send('Input.dispatchMouseEvent', { type, x: at[0], y: at[1], button: 'left', buttons, clickCount: 1, pointerType });
    await frames2();
    const order = await guest<string[][]>('page', `return w.__order`);
    check(`desktop-${pointerType}-background-click-clears`, await selected('page') === '' && JSON.stringify(order) === '[["pointerup","C"],["click","C"]]', { order, now: await selected('page') });
  }
  await selectC();
  await key('ArrowLeft');
  check('desktop-keyboard-navigation', (await selected('page')) !== 'C' && await guest('page', `return d.activeElement?.dataset.task===d.querySelector('${inspector}').dataset.selected`));
  await shot('map-desktop', 'page');
  await c.send('Emulation.setEmulatedMedia', { features: [{ name: 'forced-colors', value: 'active' }] });
  await guest('page', `d.querySelector('${hook('map-follow-working')}').focus();return true`); await key('Enter');
  check('toolbar-forced-colors-follow', await guest('page', `const btn=d.querySelector('${hook('map-follow-working')}');
    return w.matchMedia('(forced-colors:active)').matches && btn.getAttribute('aria-pressed')==='true'
      && getComputedStyle(btn).borderTopWidth==='2px' && btn.matches(':focus-visible')`));
  const cardSlots = () => guest('page', `return [...d.querySelectorAll('.ap-map-card')].map(card =>
    [card.dataset.task, card.offsetLeft, card.offsetTop, card.offsetWidth, card.offsetHeight])`);
  const beforeReport = await cardSlots();
  fx.reportMap('P-map', { op: 'change', changes: [{ id: 'F', status: 'done' }] });
  await wait('page', `d.querySelector('${hook('map-card-F')} .ap-map-card-word')?.textContent==='Done'`, 'blocked task completed');
  check('status-report-preserves-card-slots', beforeReport.length === 30 && JSON.stringify(await cardSlots()) === JSON.stringify(beforeReport));

  // A separate reading starts its 100% framing at landscape size, with a measured Needs you bar.
  const landscapeTitle = 'Publishing checklist';
  fx.reportMap('P-map-landscape', { op: 'start', title: landscapeTitle, items: dense.map(item =>
    item.id === 'F' ? { ...item, blocker: { category: 'review', reason: 'Confirm the captions on the sample export.' } } : item) });
  const landscapeDevice = { ...DEVICE, insets: { top: 0, right: 0, bottom: 0, left: 47 } };
  const resizeRail = async (width: number, height: number) => {
    await c.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: true });
    await evaluate(`document.querySelector('section[data-frame="panel"] > h1').hidden=true;qa.show(['panel'],${width});frame('panel').style.height='${height}px';true`);
    await wait('panel', `w.innerWidth===${width}&&w.innerHeight===${height}`);
  };
  const railTop = async () => {
    await guest('panel', 'w.scrollTo(0,0)');
    await settle('panel');
  };
  const railShot = async (id: string) => {
    await railTop();
    const clip = await evaluate(`(()=>{const r=frame('panel').getBoundingClientRect();return {x:r.x+scrollX,y:r.y+scrollY,width:r.width,height:r.height,scale:1}})()`);
    const png = await c.send('Page.captureScreenshot', { format: 'png', clip });
    writeFileSync(join(artifacts, `${id}.png`), Buffer.from(png.data, 'base64')); shots.push(`${id}.png`);
  };
  const railBox = () => guest('panel', `
    const canvas=d.querySelector('${viewport}'),c=canvas.getBoundingClientRect(),b=d.querySelector('${hook('rail-footer')}').getBoundingClientRect(),
      active=d.querySelector('${hook('map-card-B')}').getBoundingClientRect(),
      tools=[...d.querySelectorAll('${hook('map-toolbar')} :is(.oc-sdk-btn,.ap-map-tool,.ap-map-help-trigger)')]
        .filter(n=>n.getClientRects().length).map(n=>n.getBoundingClientRect());
    const f=w.frameElement.getBoundingClientRect();
    const isBackground=(x,y)=>{const hit=d.elementFromPoint(x,y);return canvas.contains(hit)&&!hit?.closest('.ap-map-card')};
    let panAt=null;
    // A finger is wider than a point: closer to the bar the browser gives the touch to the bar.
    for(let y=c.bottom-24;y>=c.top+56&&!panAt;y-=8)
      for(let x=c.right-24;x>c.left+c.width/2;x-=16)
        if(isBackground(x,y)){panAt=[f.left+x,f.top+y];break;}
    return {top:c.top,bottom:c.bottom,height:c.height,footerTop:b.top,footerBottom:b.bottom,footerHeight:b.height,
      activeWidth:active.width,activeInside:active.top>=c.top&&active.bottom<=c.bottom&&active.left>=c.left&&active.right<=c.right,
      panAt,tools:tools.map(({x,y,width,height})=>({x,y,width,height})),
      oneRow:tools.length===9&&tools.every((r,i)=>r.width>=44&&r.height>=44&&Math.abs((r.top+r.bottom-tools[0].top-tools[0].bottom)/2)<1
        &&r.left>=c.left&&r.right<=c.right&&(!i||r.left>=tools[i-1].right-0.5)),
      switchAboveTools:tools[0].bottom<=tools[3].top,scroll:w.scrollY}`);
  await c.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await c.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  await resizeRail(844, 390); await withDevice('panel', landscapeDevice); await railTop();
  await guest('panel', `d.querySelector('${hook('plan-selector')} .oc-sdk-trigger').click()`);
  await wait('panel', `[...d.querySelectorAll('.oc-sdk-option-label')].some(n=>n.textContent===${literal(landscapeTitle)})`);
  await guest('panel', `[...d.querySelectorAll('.oc-sdk-option-label')].find(n=>n.textContent===${literal(landscapeTitle)}).closest('[role="option"]').click()`);
  await wait('panel', `d.querySelector('${hook('map-title')}')?.textContent===${literal(landscapeTitle)}||d.querySelector('${hook('plan-view-map')} button[aria-pressed="false"]')`);
  await guest('panel', `const b=d.querySelector('${hook('plan-view-map')} button');if(b.getAttribute('aria-pressed')==='false')b.click()`);
  await ready('panel');
  await wait('panel', `d.querySelector('${hook('map-title')}')?.textContent===${literal(landscapeTitle)}&&d.querySelector('${hook('rail-footer')}')`);
  await railTop();
  for (const [width, height, inset] of [[844,390,47], [812,375,47], [667,375,0]]) {
    await resizeRail(width, height);
    await withDevice('panel', { ...landscapeDevice, insets: { ...landscapeDevice.insets, left: inset } });
    for (const [theme, locale] of [['light','en'], ['dark','ru']]) {
      await evaluate(`qa.locale=${literal(locale)};qa.theme(${literal(theme)});qa.ready();true`);
      await wait('panel', `d.querySelector('${hook('map-follow-working')}').getAttribute('aria-label')===${literal(locale === 'en' ? 'Follow work' : 'Следить за работой')}`);
      await railShot(`rail-${width}x${height}-${theme}`);
      const box = await railBox();
      const passed = box.scroll === 0 && box.height > 102 && box.height <= 480 && box.activeWidth >= 106 && box.activeInside
        && box.oneRow && box.panAt && box.bottom <= box.footerTop + 1 && Math.abs(box.footerBottom - height) <= 1 && await noOverflow('panel');
      if (captureBefore) facts[`rail-${width}x${height}-${theme}`] = { ...box, passed };
      else check(`rail-${width}x${height}-${theme}:canvas-and-controls-above-footer`, passed, box);
    }
  }
  await resizeRail(844, 390);
  await withDevice('panel', landscapeDevice);
  await evaluate(`qa.locale='en';qa.theme('light');qa.ready();true`);
  await railTop();
  if (!captureBefore) {
    const box = await railBox(), t = await transform('panel');
    if (!box.panAt) throw Error('No unobstructed landscape pan target');
    await swipe(box.panAt, [box.panAt[0], box.panAt[1] - 48]);
    await settle('panel');
    const moved = await transform('panel');
    check('landscape-rail:background-swipe-pans-only', await scrollTop('panel') === box.scroll
      && Math.abs(moved.y - t.y + 48) < 2 && moved.x === t.x && moved.zoom === t.zoom, { t, moved, box });
    const header = await need('panel', hook('progress-bar'));
    await swipe(header, [header[0], header[1] - 75]);
    await settle('panel');
    check('landscape-rail:swipe-outside-canvas-scrolls', await scrollTop('panel') > box.scroll && (await transform('panel')).y === moved.y);
    await withDevice('panel', { ...landscapeDevice, keyboard: 200 });
    await wait('panel', `d.documentElement.style.getPropertyValue('--ap-keyboard-height')==='200px'`);
    await guest('panel', `d.querySelector('${viewport}').scrollIntoView({block:'end'})`);
    await settle('panel');
    const keyboard = await railBox();
    check('landscape-rail:keyboard-keeps-minimum-canvas-and-footer-reachable', keyboard.height === 96 && keyboard.scroll > 0
      && keyboard.top >= 0 && keyboard.bottom <= keyboard.footerTop + 1 && Math.abs(keyboard.footerBottom - 190) <= 1, keyboard);
    await tap(await need('panel', `${hook('rail-footer')} .ap-footer-entry`));
    await wait('panel', `d.querySelector('${hook('rail-footer')} .ap-footer-entry[aria-expanded="true"]')`, 'tap opens the raised footer');
    await key('Escape');
    await wait('panel', `d.querySelector('${hook('rail-footer')} .ap-footer-entry[aria-expanded="false"]')`, 'Escape closes the raised footer');
  }
  await resizeRail(390, 844); await withDevice('panel', DEVICE);
  await railShot('rail-390x844-light');
  const portrait = await railBox();
  check('portrait-rail:canvas-cap-and-stacked-toolbar', portrait.height > 300 && portrait.height <= Math.min(480, 844 * .56) + 1 && portrait.switchAboveTools && portrait.bottom <= portrait.footerTop + 1, portrait);
  check('no-page-errors', c.errors.length === 0, c.errors);
} catch (error) {
  failure = error instanceof Error ? error.message : String(error);
} finally {
  page?.close();
  if (chrome?.pid) { try { process.kill(-chrome.pid, 'SIGTERM'); } catch { /* already gone */ } }
  await fx?.stop().catch(() => {});
  assets.dispose();
  await new Promise(r => setTimeout(r, 300));
  rmSync(scratch, { recursive: true, force: true });
}
writeFileSync(join(artifacts, 'results.json'), JSON.stringify({ passed: !failure && results.every(r => r.pass), failure, browser: browserVersion, deviceHooks: facts.deviceHooks ?? 'not-reached', facts, results, screenshots: shots }, null, 2) + '\n');
console.log(JSON.stringify({ passed: !failure, failure, checks: results.length, screenshots: shots }, null, 2));
if (failure) process.exit(1);
