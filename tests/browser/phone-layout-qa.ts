// Phone-layout QA in an isolated headless Chromium: rail panel and full board at
// 390 x 844 with touch emulation, landscape, 200%/400% reflow and an ordinary desktop width, in
// light/dark and English/Russian, reduced motion. Real CDP taps, clicks and keys only.
// Usage: node --experimental-strip-types tests/browser/phone-layout-qa.ts --source --chromium <path> --artifacts <dir>
//   --source builds disposable guests from the current TypeScript (never overwrites tracked bundles);
//   without it the tracked bundles are served. Writes results.json, panel.png, board.png and more.
// The guests apply the shell's ready.device hints through their own host-ready path (applyDeviceHooks);
// the run fails if they do not. Viewport/touch emulation and synthetic hints are supporting evidence only: NOT
// physical-phone, native-host or relay certification.
import { javascriptLiteral as js } from '../../shared/javascript-literal.ts';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { startPhoneShell } from './phone-layout-shell.ts';
import { chromiumPath, launchChromium } from './phone-cdp.ts';
import { progressInput } from './progress-qa.ts';
import { idleRefreshTraffic, type RefreshRequest } from './refresh-traffic-qa.ts';

const arg = (name: string) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined; };
const artifacts = arg('--artifacts');
if (!artifacts) throw new Error('usage: phone-layout-qa.ts [--source] --chromium <path> --artifacts <dir>');
mkdirSync(artifacts, { recursive: true });
const source = process.argv.includes('--source');

type Result = { id: string; pass: boolean; facts?: unknown };
const results: Result[] = [];
const shots: string[] = [];
function check(id: string, pass: boolean, facts?: unknown) {
  results.push({ id, pass, ...(facts === undefined ? {} : { facts }) });
  if (!pass) throw new Error(`${id} failed${facts === undefined ? '' : `: ${JSON.stringify(facts).slice(0, 1200)}`}`);
}

const PHONE = { formFactor: 'phone', pointer: 'coarse', insets: { top: 47, right: 0, bottom: 34, left: 0 }, keyboard: 0 } as const;
const HOOKS = ['data-device-form-factor', 'data-device-pointer'];
const VARS = ['--ap-safe-top', '--ap-safe-right', '--ap-safe-bottom', '--ap-safe-left', '--ap-keyboard-height'];

// Both startups sit inside the try so a missing or failing Chromium still stops the shell.
let fx: Awaited<ReturnType<typeof startPhoneShell>> | undefined;
let browser: Awaited<ReturnType<typeof launchChromium>> | undefined;
let failure: string | null = null;
let deviceHooks: 'host-ready' | null = null;
let deliveries = 0;
try {
  const chrome = chromiumPath(arg('--chromium'));
  fx = await startPhoneShell({ source });
  browser = await launchChromium(chrome);
  const c = browser.page;
  await c.send('Runtime.enable'); await c.send('Page.enable');
  await c.send('Emulation.setFocusEmulationEnabled', { enabled: true });
  await c.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  const evaluate = async <T = any>(expression: string): Promise<T> => {
    const r = await c.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value as T;
  };
  const guest = <T = any>(f: string, code: string) => evaluate<T>(`(()=>{const w=frame('${f}').contentWindow,d=w.document;${code}})()`);
  /** Observed state on animation frames, bounded; never a fixed sleep. */
  const wait = async (f: string, cond: string, what = cond, ms = 20_000) => {
    const ok = await evaluate<boolean>(`(async()=>{const end=performance.now()+${ms};while(performance.now()<end){try{const w=frame('${f}').contentWindow,d=w.document;if(${cond})return true}catch{}await new Promise(r=>requestAnimationFrame(r));}return false})()`);
    if (!ok) {
      const seen = await guest(f, `const a=d.activeElement;return {active:a?.closest('[data-testid]')?.dataset.testid??a?.tagName,popup:!!d.querySelector('[role="listbox"],[role="menu"]'),y:Math.round(w.scrollY),text:d.body.innerText.slice(0,240)}`).catch(() => null);
      throw new Error(`timed out waiting (${f}): ${what} ${JSON.stringify(seen)}`);
    }
  };
  const frames2 = (f: string) => guest(f, 'return new Promise(r=>w.requestAnimationFrame(()=>w.requestAnimationFrame(()=>r(true))))');
  type Mode = { width: number; height: number; touch: boolean; scale?: number };
  let mode: Mode = { width: 390, height: 844, touch: true };
  const viewport = async (m: Mode) => {
    mode = m;
    await c.send('Emulation.setDeviceMetricsOverride', { width: m.width, height: m.height, deviceScaleFactor: m.scale ?? (m.touch ? 3 : 1), mobile: m.touch });
    await c.send('Emulation.setTouchEmulationEnabled', { enabled: m.touch, ...(m.touch ? { maxTouchPoints: 5 } : {}) });
  };
  const show = async (f: string) => { await evaluate(`qa.show('${f}',${mode.width},${mode.height});true`); await wait(f, `w.innerWidth===${mode.width}&&w.innerHeight===${mode.height}`, `${f} at ${mode.width}x${mode.height}`); };
  /** Centre point of a guest element in page coordinates, scrolled into the frame's view. The page can
   * settle after the scroll (a repaint above the target, scroll anchoring), so the point is read again
   * on later frames until two readings agree (bounded) rather than tapping a stale position. */
  const point = async (f: string, selector: string) => {
    if (!(await guest<boolean>(f, `const n=d.querySelector(${js(selector)});if(!n)return false;n.scrollIntoView({block:'center',inline:'nearest'});return true`))) throw new Error(`missing ${selector} in ${f}`);
    let last: [number, number] | null = null;
    for (let i = 0; i < 20; i++) {
      await frames2(f);
      const p = await guest<[number, number] | null>(f, `const n=d.querySelector(${js(selector)});if(!n)return null;const r=n.getBoundingClientRect(),o=w.frameElement.getBoundingClientRect();return [o.x+r.x+Math.min(r.width/2,22),o.y+r.y+Math.min(r.height/2,22)]`);
      if (!p) throw new Error(`missing ${selector} in ${f}`);
      if (last && last[0] === p[0] && last[1] === p[1]) return p;
      last = p;
    }
    throw new Error(`${selector} in ${f} did not settle: ${JSON.stringify(last)}`);
  };
  const tap = async (f: string, selector: string) => {
    const [x, y] = await point(f, selector);
    await c.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, radiusX: 4, radiusY: 4, force: 1, id: 1 }] });
    await c.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  };
  const mouse = async (f: string, selector: string) => {
    const [x, y] = await point(f, selector);
    for (const t of ['mouseMoved', 'mousePressed', 'mouseReleased']) await c.send('Input.dispatchMouseEvent', { type: t, x, y, button: 'left', clickCount: 1 });
  };
  const click = (f: string, selector: string) => (mode.touch ? tap(f, selector) : mouse(f, selector));
  const codes: Record<string, number> = { Enter: 13, Tab: 9, ' ': 32, Escape: 27, Home: 36, End: 35, ArrowDown: 40, ArrowUp: 38 };
  const key = async (k: string, times = 1, shift = false) => {
    for (let i = 0; i < times; i++) {
      const text = k === 'Enter' ? { text: '\r', unmodifiedText: '\r' } : k === ' ' ? { text: ' ', unmodifiedText: ' ' } : {};
      const base = { key: k, code: k === ' ' ? 'Space' : k, windowsVirtualKeyCode: codes[k] ?? 0, modifiers: shift ? 8 : 0 };
      await c.send('Input.dispatchKeyEvent', { type: 'keyDown', ...base, ...text });
      await c.send('Input.dispatchKeyEvent', { type: 'keyUp', ...base });
    }
  };
  const progressUi = progressInput({ guest, wait, click, key });
  const shot = async (name: string, full = false) => {
    let height = mode.height;
    const f = await evaluate<string>(`[...document.querySelectorAll('section[data-frame]')].find(n=>n.style.display==='block').dataset.frame`);
    if (full) { height = Math.min(await guest<number>(f, 'return d.documentElement.scrollHeight'), 5000); await evaluate(`frame('${f}').style.height='${height}px';true`); await frames2(f); }
    else await guest(f, 'w.scrollTo(0,0);return true');
    const png = await c.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: full, clip: { x: 0, y: 0, width: mode.width, height, scale: 1 } });
    if (full) { await evaluate(`frame('${f}').style.height='${mode.height}px';true`); await frames2(f); }
    writeFileSync(join(artifacts, `${name}.png`), Buffer.from(png.data, 'base64'));
    shots.push(`${name}.png`);
  };
  /** Horizontal overflow of the frame document and of any visible element (popups included). */
  const overflow = (f: string) => guest<{ ok: boolean; sw: number; cw: number; out: string[] }>(f, `const cw=d.documentElement.clientWidth,sw=d.documentElement.scrollWidth;const out=[...d.querySelectorAll('body *')].filter(n=>{if(n.closest('.ap-map-canvas,.ap-map-world,[data-testid="map-viewport"],.ap-sr'))return false;const r=n.getBoundingClientRect();return r.width>0&&r.height>0&&(r.right>cw+0.5||r.left<-0.5)}).map(n=>n.dataset.testid||String(n.className).slice(0,40)||n.tagName).slice(0,10);return {ok:sw<=cw&&!out.length,sw,cw,out}`);
  /** Visible interactive targets smaller than 44 x 44 CSS px. The map is audited by phone-map-qa.ts. */
  /** A progress block is pressed over the whole height of its bar, and is a button only from 24 px (docs/ui/plan-header.md, Progress bar). */
  const smallTargets = (f: string) => guest<string[]>(f, `const sel='button,summary,a[href],select,input:not([type=hidden]),textarea,[role=tab],[role=option],[role=menuitem],[tabindex="0"]';return [...d.querySelectorAll(sel)].filter(n=>{if(n.closest('.ap-map,[hidden],.ap-sr'))return false;const r=n.getBoundingClientRect();if(!r.width||!r.height)return false;const s=w.getComputedStyle(n);if(s.visibility==='hidden'||s.display==='none')return false;if(n.matches('.ap-seg>button'))return r.width<23.5||n.parentElement.getBoundingClientRect().height<43.5;return r.width<43.5||r.height<43.5}).map(n=>{const r=n.getBoundingClientRect();return (n.dataset.testid||n.closest('[data-testid]')?.dataset.testid||'')+' '+n.tagName+' '+Math.round(r.width)+'x'+Math.round(r.height)})`);
  const hooks = (f: string) => guest<Record<string, string | null>>(f, `const h=d.documentElement,o={};for(const a of ${js(HOOKS)})o[a]=h.getAttribute(a);for(const v of ${js(VARS)})o[v]=h.style.getPropertyValue(v)||null;return o`);
  /** Delivers a host ready (optionally with device hints) and waits until the guest processed it. */
  const ready = async (device: unknown) => {
    await evaluate(`qa.setDevice(${device === undefined ? 'undefined' : js(device)});true`);
    for (const f of ['panel', 'page']) {
      await guest(f, `return new Promise(r=>{const id='qa-sentinel-'+Math.random();const on=e=>{if(e.data===id){w.removeEventListener('message',on);r(true)}};w.addEventListener('message',on);w.postMessage(id,'*')})`);
      await frames2(f);
    }
  };
  /** Delivers the hints as a host ready and requires each guest's own host-ready path
   * (applyDeviceHooks) to have written the matching root hooks: no driver-side simulation. */
  const device = async (d: typeof PHONE | Record<string, unknown> | undefined) => {
    await ready(d);
    deliveries++;
    const v = d as { formFactor?: string; pointer?: string; keyboard?: number; insets?: Record<string, number> } | undefined;
    const want: Record<string, string | null> = {
      'data-device-form-factor': v?.formFactor ?? null, 'data-device-pointer': v?.pointer ?? null,
      '--ap-safe-top': v?.insets ? `${v.insets.top}px` : null, '--ap-safe-right': v?.insets ? `${v.insets.right}px` : null,
      '--ap-safe-bottom': v?.insets ? `${v.insets.bottom}px` : null, '--ap-safe-left': v?.insets ? `${v.insets.left}px` : null,
      '--ap-keyboard-height': typeof v?.keyboard === 'number' ? `${v.keyboard}px` : null,
    };
    for (const f of ['panel', 'page']) {
      const got = await hooks(f);
      check(`device-hooks:${f}:${deliveries}`, JSON.stringify(got) === JSON.stringify(want), { got, want });
    }
    deviceHooks = 'host-ready';
    for (const f of ['panel', 'page']) await frames2(f);
  };
  const listPanel = async () => {
    await wait('panel', `d.querySelector('[data-testid="plan-view-list"] button')`, 'rail plan view');
    if (!(await guest<boolean>('panel', `return !!d.querySelector('article[data-testid="plan-P-phone"] .ap-tasks[data-complete]')`))) await progressUi.list('panel');
    await wait('panel', `d.querySelector('article[data-testid="plan-P-phone"] .ap-tasks[data-complete]')`, 'rail list reading complete');
  };
  const boardDetail = async () => {
    await wait('page', `d.querySelector('[data-testid="plan-row-P-phone"]')`, 'board rows');
    if (!(await guest<boolean>('page', `return d.querySelector('[data-testid="plan-row-P-phone"]')?.getAttribute('aria-selected')==='true'||!!d.querySelector('[data-testid="plan-detail"] article[data-testid="plan-P-phone"]')`))) await click('page', '[data-testid="plan-row-P-phone"]');
    await wait('page', `d.querySelector('[data-testid="plan-view-list"] button')`, 'plan view switch');
    if (!(await guest<boolean>('page', `return !!d.querySelector('[data-testid="plan-detail"] .ap-tasks[data-complete]')`))) await click('page', '[data-testid="plan-view-list"] button');
    await wait('page', `d.querySelector('[data-testid="plan-detail"] article[data-testid="plan-P-phone"] .ap-tasks[data-complete]')`, 'board progress complete');
  };
  const layout = async (f: string, id: string, targets = true) => {
    await frames2(f); // A bar draws itself again for a new width in the next frame.
    const o = await overflow(f);
    check(`${id}:no-horizontal-overflow`, o.ok, o);
    if (targets) { const small = await smallTargets(f); check(`${id}:touch-targets-44`, small.length === 0, small); }
  };
  // The rail has no Settings gear: Settings is a row of its More menu.
  const surfaceMenus = (f: string) => f === 'panel' ? ['more'] : ['settings', 'more'];
  const origin = `http://127.0.0.1:${fx.port}/`;
  const loaded = (url: string) => Promise.all([c.once('Page.loadEventFired'), c.send('Page.navigate', { url })]);
  const verifyNeedsYou = async () => {
    const toggle = '[data-testid="needs-you-toggle"]';
    const heading = '[data-testid="needs-you-heading"]';
    const sheet = '[data-testid="needs-you-sheet"]';
    const close = '[data-testid="needs-you-close"]';
    const landscape = { ...PHONE, keyboard: 200, insets: { top: 0, right: 0, bottom: 21, left: 47 } };
    // Hold only delivery of footer/sheet geometry on a fresh load, not the UI or its layout.
    // This exposes the first-paint fallback without racing the browser's ResizeObserver turn.
    const { identifier } = await c.send('Page.addScriptToEvaluateOnNewDocument', { source: `(() => {
      if (location.pathname !== '/ui/panel/index.html') return;
      const pending = new Map();
      const RO = window.ResizeObserver;
      window.ResizeObserver = class extends RO {
        observe(node, options) {
          if (!window.qaReleaseFooter || !node.matches('[data-testid="rail-footer"],.ap-footer-sheet')) super.observe(node, options);
          else pending.set(node, () => super.observe(node, options));
        }
      };
      window.qaReleaseFooter = () => {
        delete window.qaReleaseFooter;
        for (const [node, observe] of pending) if (node.isConnected) observe();
        pending.clear();
      };
    })()` });
    await viewport({ width: 844, height: 390, touch: true });
    await loaded(origin);
    await c.send('Page.removeScriptToEvaluateOnNewDocument', { identifier });
    await show('panel');
    await device(landscape);
    await wait('panel', `!!d.querySelector(${js(toggle)})`, 'Needs you entry');
    await tap('panel', toggle);
    await wait('panel', `d.activeElement?.matches(${js(heading)})`, 'Needs you heading focused');
    const geometry = () => guest('panel', `
      const root=d.documentElement, p=d.querySelector(${js(sheet)}),bar=p.closest('[data-testid="rail-footer"]');
      const r=p.getBoundingClientRect(), b=bar.getBoundingClientRect(), body=p.querySelector('[data-testid="needs-you-sheet-body"]');
      return { top:r.top,bottom:r.bottom,body:body.clientHeight,barTop:b.top,barBottom:b.bottom,keyboardEdge:w.innerHeight-200,cap:w.innerHeight-48,
        scroll:parseFloat(w.getComputedStyle(root).scrollPaddingBottom),
        barMeasured:root.style.getPropertyValue('--ap-rail-footer-height'),
        sheetMeasured:root.style.getPropertyValue('--ap-rail-sheet-height') };
    `);
    const usable = (r: Awaited<ReturnType<typeof geometry>>) =>
      r.top >= -1 && r.bottom <= r.barTop && Math.abs(r.barBottom - r.keyboardEdge) <= 1 && r.body > 0;
    const tabToClose = async (phase: string) => {
      await key('Tab');
      const focus = await guest('panel', `const n=d.activeElement,r=n.getBoundingClientRect();return {close:n.matches(${js(close)}),top:r.top,bottom:r.bottom,limit:w.innerHeight-200}`);
      check(`panel-landscape:sheet-close-reachable-${phase}`, focus.close && focus.top >= -1 && focus.bottom <= focus.limit + 1, focus);
    };
    const first = await geometry();
    check('panel-landscape:sheet-usable-before-measurement', first.barMeasured === '' && first.sheetMeasured === '' &&
      usable(first) && first.scroll >= 200 && first.scroll <= first.cap, first);
    await tabToClose('before-measurement');
    await shot('needs-you-landscape-before-measurement');
    await guest('panel', 'w.qaReleaseFooter();return true');
    await wait('panel', `(() => {
      const p=d.querySelector(${js(sheet)}),bar=p?.closest('[data-testid="rail-footer"]'),style=d.documentElement.style;
      const matches=(node,prop)=>node && Math.abs(parseFloat(style.getPropertyValue(prop))-node.getBoundingClientRect().height)<=1;
      return matches(bar,'--ap-rail-footer-height') && matches(p,'--ap-rail-sheet-height');
    })()`, 'footer and sheet measurements match their rendered heights');
    const measured = await geometry();
    // Prove this fixture hits the cap, not just that the padding happens to be below it.
    check('panel-landscape:measured-sheet-uses-scroll-padding-cap', usable(measured) &&
      200 + parseFloat(measured.barMeasured) + parseFloat(measured.sheetMeasured) + 14 > measured.cap &&
      Math.abs(measured.scroll - measured.cap) <= 1, measured);
    await guest('panel', `d.querySelector(${js(heading)}).focus({preventScroll:true});return true`);
    await tabToClose('after-measurement');
    await shot('needs-you-landscape-measured');
    await key('Enter');
    await wait('panel', `!d.querySelector(${js(sheet)}) && d.activeElement?.matches(${js(toggle)})`, 'sheet closes and returns focus');

    // In portrait, focus Hide directly and activate it with Enter to check failure recovery.
    // needs-you-inbox-qa.ts exercises the full keyboard path in all three languages.
    await viewport({ width: 390, height: 844, touch: true });
    await show('panel');
    await evaluate('qa.deviceStorage=true;true');
    await device(PHONE);
    await tap('panel', toggle);
    const row = `${sheet} [data-testid="needs-you-row"][data-task="task-c"]`;
    await wait('panel', `d.querySelector(${js(`${row} .ap-inbox-open`)})`, 'decision row');
    await tap('panel', `${row} .ap-inbox-open`);
    const hide = `${row} [data-testid="needs-you-hide"] button`;
    await wait('panel', `d.querySelector(${js(hide)})?.getClientRects().length`, 'visible decision row Hide');
    await evaluate('qa.failDeviceWrite=true;true');
    await guest('panel', `d.querySelector(${js(hide)}).focus();return true`);
    await key('Enter');
    const error = `d.querySelector(${js(`${row} [data-testid="needs-you-hide-error"]`)})`;
    await wait('panel', `${error} && d.querySelector('[data-testid="frame-status"]')?.textContent===${error}.textContent`, 'failed Hide announced');
    check('panel:failed-hide-keeps-focus-and-row', await guest('panel', `return d.activeElement?.matches(${js(hide)}) &&
      !d.activeElement.hasAttribute('aria-disabled') && !d.querySelector('[data-testid="needs-you-undo-hide"]')`));
    await shot('needs-you-failed-hide');
  };
  const actualZoom = async () => {
    // Native browser zoom, not pinch magnification, CSS zoom or a layout-size proxy.
    // The Chromium settings page belongs to our disposable profile, never a user's.
    for (const [factor, pixels] of [[2, 780], [4, 1280]]) {
      await c.send('Runtime.disable'); // Don't collect Chrome settings console output as guest errors.
      await loaded('chrome://settings/appearance');
      const saved = await evaluate<number>(`new Promise(resolve=>{chrome.settingsPrivate.setDefaultZoom(${factor});chrome.settingsPrivate.getDefaultZoom(resolve)})`);
      check(`browser-zoom-${factor}:setting-applied`, Math.abs(saved - factor) < 0.01, { saved });
      await viewport({ width: pixels, height: 1000, touch: false, scale: 1 });
      await loaded(origin);
      await c.send('Runtime.enable');
      const size = await evaluate<{ width: number; height: number; ratio: number }>('({width:innerWidth,height:innerHeight,ratio:devicePixelRatio})');
      check(`browser-zoom-${factor}:css-reflow`, size.width === pixels / factor && Math.abs(size.ratio - factor) < 0.01, size);
      for (const f of ['panel', 'page']) {
        await evaluate(`qa.show(${js(f)},${size.width},${size.height});true`);
        await wait(f, `d.querySelector('[data-testid="plan-view"]')&&w.innerWidth===${size.width}`, 'reading at actual browser zoom');
        await layout(f, `${f}-browser-zoom-${factor}`, false);
        for (const owner of surfaceMenus(f)) {
          const hook = `[data-testid="${owner}-trigger"]`;
          await wait(f, `d.querySelector(${js(hook)})`, `${owner} trigger at actual browser zoom`);
          await guest(f, `w.focus();d.querySelector(${js(hook)}).focus();return true`);
          await key('ArrowDown');
          await wait(f, `!d.querySelector('[data-testid="${owner}-popup"]').hidden&&d.activeElement.matches('[role="menuitem"]')`, 'keyboard menu at actual browser zoom');
          check(`${f}-browser-zoom-${factor}-${owner}-fits`, (await overflow(f)).ok);
          await key('Escape');
          check(`${f}-browser-zoom-${factor}-${owner}-returns-focus`, await guest(f, `return d.activeElement===d.querySelector(${js(hook)})`));
        }
        await shot(`${f}-browser-zoom-${factor * 100}`);
      }
    }
  };

  if (!process.argv.includes('--actual-zoom-only')) {
  // ============================================================ 390 x 844 phone, light, English
  await viewport({ width: 390, height: 844, touch: true });
  await c.send('Page.navigate', { url: origin });
  await evaluate(`new Promise(r=>{const t=()=>window.qa&&frame('panel')?.contentDocument?.querySelector('[data-testid="progress-root"]')&&frame('page')?.contentDocument?.querySelector('[data-testid="progress-root"]')?r(true):setTimeout(t,50);t()})`);
  await show('panel');
  check('env:coarse-pointer-emulated', await guest<boolean>('panel', `return w.matchMedia('(pointer: coarse)').matches&&w.matchMedia('(prefers-reduced-motion: reduce)').matches`));
  check('device:absent-no-fabricated-hooks', Object.values(await hooks('panel')).every((v) => v === null), await hooks('panel'));

  // Model the workspace tab strip outside the panel iframe. Measure guest coordinates
  // from its own viewport so that moving the host below a notch cannot hide a double inset.
  await evaluate(`const tab = document.createElement('header');
    tab.textContent = 'Agent progress';
    tab.style.cssText = 'height:44px;box-sizing:border-box;padding:12px 14px;border-bottom:1px solid #ccc;font:14px system-ui';
    document.body.prepend(tab); true`);
  const panelOpening = async (top: number) => {
    await evaluate(`document.body.style.paddingTop = ${top} + 'px'; true`);
    await device({ ...PHONE, insets: { ...PHONE.insets, top } });
    await wait('panel', `d.querySelector('[data-testid="map-region"][data-state="ready"]')`, 'initial dependency map');
    await shot('workspace-panel-inset-' + top);
    return guest<{ actions: number; title: number; map: number }>('panel', `
      const topOf = selector => d.querySelector(selector).getBoundingClientRect().top;
      return { actions: topOf('.ap-rail-chooser'), title: topOf('[data-testid="surface-header"]'), map: topOf('[data-testid="map-region"]') };`);
  };
  const ordinaryOpening = await panelOpening(0);
  const insetOpening = await panelOpening(PHONE.insets.top);
  check('panel-390:workspace-top-spacing', ordinaryOpening.actions === 14 &&
    insetOpening.actions === ordinaryOpening.actions && insetOpening.title === ordinaryOpening.title &&
    insetOpening.map === ordinaryOpening.map, { ordinaryOpening, insetOpening });
  await evaluate("document.querySelector('header').remove(); document.body.style.removeProperty('padding-top'); true");
  await device(undefined);

  await listPanel();
  await layout('panel', 'panel-390');
  check('panel-390:rows-tall-enough', await guest<boolean>('panel', `return [...d.querySelectorAll('article[data-testid="plan-P-phone"] summary.ap-trow-line')].every(n=>n.getBoundingClientRect().height>=44)`));
  await shot('panel'); await shot('panel-full', true);

  // Task navigation by tap: open facts, follow a recorded prerequisite to its canonical row.
  await progressUi.expand('panel', 'task-d');
  check('panel-390:task-facts-open-by-tap', await guest<boolean>('panel', `return d.querySelector('details[data-testid="item-toggle-task-d"]').open`));
  const dep = await guest<string | null>('panel', `const b=[...d.querySelectorAll('details[data-testid="item-toggle-task-d"] button.ap-ready-link')].find(n=>/Адаптировать/.test(n.textContent));if(!b)return null;b.setAttribute('data-qa-dep','1');return b.textContent`);
  check('panel-390:prerequisite-link-present', !!dep, dep);
  await click('panel', 'button[data-qa-dep]');
  await wait('panel', `d.activeElement?.closest('li[data-testid="item-task-b"]')`, 'focus on the prerequisite row');
  const reveal = await guest<any>('panel', `const r=d.activeElement.getBoundingClientRect();return {top:r.top,bottom:r.bottom,h:w.innerHeight}`);
  check('panel-390:reveal-focus-in-view', reveal.top >= 0 && reveal.top < reveal.h, reveal);

  // Plan picker (SDK select) by tap: options are 44 px and fit the phone width; choose, then return.
  await click('panel', '[data-testid="plan-selector"] button');
  await wait('panel', `d.querySelector('[role="listbox"] [role="option"]')`, 'plan picker open');
  const picker = await guest<any>('panel', `const p=d.querySelector('[role="listbox"]').getBoundingClientRect(),o=[...d.querySelectorAll('[role="listbox"] [role="option"]')].map(n=>n.getBoundingClientRect().height);return {left:p.left,right:p.right,top:p.top,bottom:p.bottom,w:w.innerWidth,h:w.innerHeight,options:o}`);
  check('panel-390:picker-inside-screen', picker.left >= 0 && picker.right <= picker.w && picker.top >= 0 && picker.bottom <= picker.h, picker);
  check('panel-390:picker-options-44', picker.options.every((h: number) => h >= 44), picker.options);
  await guest('panel', `[...d.querySelectorAll('[role="listbox"] [role="option"]')].find(n=>/Второй план/.test(n.textContent)).setAttribute('data-qa-pick','1');return true`);
  await click('panel', '[data-qa-pick]');
  await wait('panel', `d.querySelector('[data-testid="plan-P-second"] .ap-tasks[data-complete]')||d.querySelector('[data-testid="map-region"][data-state="ready"]')`, 'second plan reading shown');
  await frames2('panel');
  await click('panel', '[data-testid="plan-selector"] button');
  await wait('panel', `d.querySelector('[role="listbox"] [role="option"]')`, 'plan picker open again');
  await guest('panel', `[...d.querySelectorAll('[role="listbox"] [role="option"]')].find(n=>/Phone layout/.test(n.textContent)).setAttribute('data-qa-pick','2');return true`);
  await click('panel', '[data-qa-pick="2"]');
  await listPanel();

  // Sheet from ⋯ (Sessions): opens with its heading focused, closes with a visible labelled control.
  await click('panel', '[data-testid="more-trigger"]');
  await wait('panel', `!d.querySelector('[data-testid="more-popup"]').hidden`, 'plan More open');
  await click('panel', '[data-testid="more-sessions"]');
  await wait('panel', `d.activeElement?.closest('[data-testid="surface-panel-sessions"]')`, 'sessions sheet focused');
  const sheet = await guest<any>('panel', `const p=d.querySelector('[data-testid="surface-panel-sessions"]'),b=[...p.querySelectorAll('[data-testid="surface-panel-back"] button')];return {close:b.map(n=>n.textContent||n.getAttribute('aria-label')),focus:d.activeElement.tagName}`);
  check('panel-390:sheet-close-visible', sheet.close.length === 1 && !!sheet.close[0], sheet);
  await layout('panel', 'panel-390-sheet');
  await click('panel', '[data-testid="surface-panel-back"] button');
  await wait('panel', `!d.querySelector('.ap-panel')`, 'sheet closed');
  const after = await guest<any>('panel', `const a=d.activeElement;return {tag:a?.tagName,testid:a?.closest('[data-testid]')?.dataset.testid??null,inRoot:!!a?.closest('[data-testid="progress-root"]')}`);
  check('panel-390:focus-after-sheet', after.inRoot && after.tag !== 'BODY', after);

  // List ↔ Map without hover: both are labelled taps; returning to List keeps the reading.
  await click('panel', '[data-testid="plan-view-map"] button');
  await wait('panel', `d.querySelector('[data-testid="map-region"]')`, 'map shown');
  await click('panel', '[data-testid="plan-view-list"] button');
  await listPanel();
  check('panel-390:list-after-map', await guest<boolean>('panel', `return d.querySelector('[data-testid="plan-view-list"] button').getAttribute('aria-pressed')==='true'||!!d.querySelector('article[data-testid="plan-P-phone"] .ap-tasks[data-complete]')`));

  // Board at 390: single column, plan list then detail, tabs and controls reachable by tap.
  await show('page');
  await boardDetail();
  await layout('page', 'board-390');
  check('board-390:single-column', await guest<boolean>('page', `const g=w.getComputedStyle(d.querySelector('.ap-board')).gridTemplateColumns.split(' ').length;return g===1`));
  await shot('board'); await shot('board-full', true);
  await click('page', '[data-testid="board-filters-trigger"]');
  await wait('page', `d.querySelector('[data-testid="board-filters"]:not([hidden])')`, 'filters sheet open');
  await layout('page', 'board-390-filters');
  await shot('board-filters');
  await click('page', '[data-testid="board-filters-close"] button');
  await wait('page', `d.querySelector('[data-testid="board-filters"]')?.closest('[hidden]')||!d.querySelector('[data-testid="board-filters"]:not([hidden])')`, 'filters closed');
  check('board-390:focus-after-filters', await guest<boolean>('page', `return !!d.activeElement?.closest('[data-testid="board-filters-trigger"]')`), await guest('page', `return d.activeElement?.outerHTML.slice(0,120)`));
  // Board search by tap and typing: the kit clear button appears only once there is text, so the
  // initial target audit cannot see it. It is 44 px, the typed text stops before it, and a tap
  // empties the field while keeping focus there.
  await click('page', '[data-testid="search-query"] input');
  await wait('page', `d.activeElement?.closest('[data-testid="search-query"]')`, 'board search focused');
  await c.send('Input.insertText', { text: 'phone' });
  await wait('page', `(()=>{const b=d.querySelector('[data-testid="search-query"] .oc-sdk-search-clear');return b&&b.getBoundingClientRect().width>0})()`, 'search clear shown');
  const clear = await guest<any>('page', `const b=d.querySelector('[data-testid="search-query"] .oc-sdk-search-clear'),i=d.querySelector('[data-testid="search-query"] input'),r=b.getBoundingClientRect(),q=i.getBoundingClientRect();return {w:r.width,h:r.height,value:i.value,pad:parseFloat(w.getComputedStyle(i).paddingRight),inside:r.left>=q.left-0.5&&r.right<=q.right+0.5&&r.top>=q.top-0.5&&r.bottom<=q.bottom+0.5}`);
  check('board-390:search-clear-44', clear.value === 'phone' && clear.w >= 44 && clear.h >= 44 && clear.inside && clear.pad >= clear.w, clear);
  await layout('page', 'board-390-search');
  await click('page', '[data-testid="search-query"] .oc-sdk-search-clear');
  await wait('page', `d.querySelector('[data-testid="search-query"] input')?.value===''`, 'search cleared by tap');
  const cleared = await guest<any>('page', `const b=d.querySelector('[data-testid="search-query"] .oc-sdk-search-clear');return {hidden:b.getBoundingClientRect().width===0,focus:!!d.activeElement?.closest('[data-testid="search-query"]')}`);
  check('board-390:search-clear-by-tap', cleared.hidden && cleared.focus, cleared);

  // ============================================================ device hints: safe areas and keyboard
  await device(PHONE);
  const h = await hooks('panel');
  check('device:hooks-applied', h['data-device-form-factor'] === 'phone' && h['data-device-pointer'] === 'coarse' && h['--ap-safe-bottom'] === '34px', { mode: deviceHooks, h });
  await device({ ...PHONE, keyboard: 300 });
  for (const f of ['panel', 'page']) {
    await show(f);
    if (f === 'panel') await listPanel(); else await boardDetail();
    // The rail's footer bar reports its height a frame after it changes (docs/ui/rail.md, Rail footer bar).
    await evaluate(`new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))`);
    const pad = await guest<any>(f, `w.scrollTo(0,0);const root=d.querySelector('[data-testid="progress-root"]'),s=w.getComputedStyle(root),hs=w.getComputedStyle(d.documentElement),bar=d.querySelector('main > [data-testid="rail-footer"]');return {top:parseFloat(s.paddingTop),first:root.firstElementChild.getBoundingClientRect().top,bottom:parseFloat(s.paddingBottom),scroll:parseFloat(hs.scrollPaddingBottom),keyboard:parseFloat(hs.getPropertyValue('--ap-keyboard-height')),safe:parseFloat(hs.getPropertyValue('--ap-safe-bottom')),bar:bar?Math.ceil(bar.getBoundingClientRect().height):null}`);
    // Focus clears the keyboard and the inset; with the rail's bar, the keyboard plus the measured bar (which holds the inset) and 8 px.
    const scrollWanted = pad.bar === null ? pad.safe + pad.keyboard : pad.keyboard + pad.bar + 8;
    check(`${f}-keyboard:padding-clears-keyboard`, pad.keyboard === 300 && pad.safe === 34 && pad.bottom >= 300 + 34 && Math.abs(pad.scroll - scrollWanted) <= 1, { ...pad, scrollWanted });
    const expectedTop = f === 'panel' ? 14 : PHONE.insets.top;
    check(`${f}-insets:top-spacing`, pad.top === expectedTop && pad.first >= expectedTop, pad);
    // The last essential reading control (not one of the rail footer bar's own) can be scrolled above
    // the occluded band: the keyboard and inset, and on the rail the bar riding on the keyboard.
    const last = await guest<any>(f, `const n=[...d.querySelectorAll('button:not(:disabled),summary,input:not(:disabled)')].filter(n=>n.getClientRects().length&&!n.closest('.ap-sr,[hidden],[data-testid="rail-footer"]')).at(-1);n?.scrollIntoView({block:'end',behavior:'instant'});return new Promise(resolve=>w.requestAnimationFrame(()=>{const r=n?.getBoundingClientRect(),bar=d.querySelector('main > [data-testid="rail-footer"]')?.getBoundingClientRect();resolve({top:r?.top,bottom:r?.bottom,limit:bar?bar.top:w.innerHeight-334,hook:n?.closest('[data-testid]')?.dataset.testid})}))`);
    check(`${f}-keyboard:last-control-above-keyboard`, last.top >= -1 && last.bottom <= last.limit + 1, last);
    // At the end of the reading the last content (the indicator when present) clears the bar, and the
    // bar rests on the keyboard edge rather than being lifted over the content.
    const end = await guest<any>(f, `w.scrollTo(0,d.documentElement.scrollHeight);return new Promise(resolve=>w.requestAnimationFrame(()=>w.requestAnimationFrame(()=>{const main=d.querySelector('main'),bar=main.querySelector(':scope > [data-testid="rail-footer"]'),content=bar?bar.previousElementSibling:main.lastElementChild,c=content?.getBoundingClientRect(),b=bar?.getBoundingClientRect();resolve({content:content?.dataset.testid??content?.className,contentBottom:c&&Math.round(c.bottom),barTop:b?Math.round(b.top):null,barBottom:b?Math.round(b.bottom):null,limit:w.innerHeight-300,innerHeight:w.innerHeight})})))`);
    check(`${f}-keyboard:reading-end-clears-bar-and-keyboard`, end.contentBottom !== undefined && (end.barTop === null ? end.contentBottom <= end.limit + 1 : end.contentBottom <= end.barTop + 1 && Math.abs(end.barBottom - end.limit) <= 1), end);
    await guest(f, `w.scrollTo(0,0);return true`);
  }
  // Document view fills the frame above the keyboard: the view ends above the bar, and the bar rests on
  // the keyboard edge rather than a keyboard height above it.
  await show('panel');
  await click('panel', '[data-testid="plan-view-document"] button');
  await wait('panel', `d.querySelector('main')?.dataset.readingMode==='document'&&!!d.querySelector('[data-testid="document-view"]')`, 'rail Document view');
  const docKeyboard = await guest<any>('panel', `w.scrollTo(0,0);return new Promise(resolve=>w.requestAnimationFrame(()=>w.requestAnimationFrame(()=>{const b=d.querySelector('main > [data-testid="rail-footer"]')?.getBoundingClientRect(),t=d.querySelector('[data-testid="document-view"]').getBoundingClientRect();resolve({text:!!d.querySelector('[data-testid="document-text"]'),barTop:b&&Math.round(b.top),barBottom:b&&Math.round(b.bottom),textBottom:Math.round(t.bottom),textHeight:Math.round(t.height),keyboardEdge:w.innerHeight-300,scroll:d.documentElement.scrollHeight-w.innerHeight})})))`);
  check('panel-keyboard:document-bar-on-keyboard-edge', docKeyboard.barTop !== null && Math.abs(docKeyboard.barBottom - docKeyboard.keyboardEdge) <= 1 && docKeyboard.textBottom <= docKeyboard.barTop + 1 && docKeyboard.textHeight > 0, docKeyboard);
  await click('panel', '[data-testid="plan-view-list"] button');
  await wait('panel', `d.querySelector('main')?.dataset.readingMode!=='document'`, 'rail back to List');
  // Keyboard focus walk: the focused control is kept out of the occluded band by scroll padding.
  await show('page');
  await guest('page', `w.scrollTo(0,0);d.querySelector('[data-testid="search-query"] input,[data-testid="search-query"]').focus();return true`);
  for (let i = 0; i < 30; i++) {
    await key('Tab');
    const r = await guest<any>('page', `const a=d.activeElement;if(!a||a===d.body)return null;const r=a.getBoundingClientRect();return {bottom:r.bottom,top:r.top,limit:w.innerHeight-334,id:a.closest('[data-testid]')?.dataset.testid}`);
    if (r && r.top > 0 && r.bottom > r.limit + 1) check('page-keyboard:focus-not-under-keyboard', false, r);
  }
  check('page-keyboard:focus-not-under-keyboard', true);
  await device({ ...PHONE, keyboard: 0 });
  await show('panel'); await shot('panel-insets');

  // Landscape phone: one board column, notch inset respected, no overflow.
  await viewport({ width: 844, height: 390, touch: true });
  await device({ formFactor: 'phone', pointer: 'coarse', insets: { top: 0, right: 0, bottom: 21, left: 47 }, keyboard: 0 });
  await show('page'); await boardDetail();
  await layout('page', 'board-landscape');
  const land = await guest<any>('page', `const g=w.getComputedStyle(d.querySelector('.ap-board')).gridTemplateColumns.split(' ').length,root=w.getComputedStyle(d.querySelector('[data-testid="progress-root"]'));return {columns:g,left:parseFloat(root.paddingLeft),top:parseFloat(root.paddingTop),sticky:w.getComputedStyle(d.querySelector('.ap-plan-list')).position}`);
  // No top inset in landscape: the wide board keeps its normal 18 px top padding.
  check('board-landscape:phone-single-column-and-inset', land.columns === 1 && land.left >= 47 && land.top === 18 && land.sticky === 'static', land);
  await shot('board-landscape');
  await device(undefined);
  check('device:absent-again-clears-hooks', Object.values(await hooks('page')).every((v) => v === null), await hooks('page'));

  // ============================================================ dark + Russian (text expansion)
  await viewport({ width: 390, height: 844, touch: true });
  await evaluate(`qa.theme('dark');qa.setLocale('ru');true`);
  await show('panel');
  await wait('panel', `d.documentElement.dataset.ocTheme==='dark'&&d.querySelector('[data-testid="plan-view-list"]')?.textContent.includes('Спис')`, 'Russian dark rail');
  await listPanel();
  await layout('panel', 'panel-ru-dark');
  await shot('panel-ru-dark');
  await show('page'); await boardDetail();
  await wait('page', `d.querySelector('[data-testid="plan-view"]')?.textContent.match(/[А-Яа-я]/)`, 'Russian board');
  await layout('page', 'board-ru-dark');
  await shot('board-ru-dark'); await shot('board-ru-dark-full', true);

  // ============================================================ Simplified Chinese, 390 px
  await evaluate(`qa.setLocale('zh-CN');true`);
  await wait('page', `d.documentElement.lang==='zh-CN'`, 'Chinese board');
  await click('page', '#ap-search-q');
  await c.send('Input.insertText', { text: '审阅计划' });
  await wait('page', `d.querySelector('#ap-search-q')?.value==='审阅计划'`, 'Chinese search input');
  check('board-zh-CN-accepts-input', true);
  await key('Escape');
  await layout('page', 'board-zh-CN-dark');
  await shot('board-zh-CN-dark'); await shot('board-zh-CN-dark-full', true);
  await show('panel'); await listPanel();
  await wait('panel', `d.documentElement.lang==='zh-CN'`, 'Chinese rail');
  await layout('panel', 'panel-zh-CN-dark');
  await shot('panel-zh-CN-dark');

  // ============================================================ 200% / 400% reflow (no hints)
  for (const [w, scale, label] of [[195, 2, 'phone-200'], [320, 4, 'desktop-400']] as const) {
    await viewport({ width: w, height: 640, touch: false, scale });
    for (const f of ['panel', 'page']) {
      await show(f);
      if (f === 'panel') await listPanel(); else await boardDetail();
      await layout(f, `${f}-${label}`, false);
      await c.send('Emulation.setEmulatedMedia', { features: [{ name: 'forced-colors', value: 'active' }] });
      for (const owner of surfaceMenus(f)) {
        const trigger = `[data-testid="${owner}-trigger"]`, popup = `${owner}-popup`;
        await click(f, trigger);
        await wait(f, `!d.querySelector('[data-testid="${popup}"]').hidden`, 'open menu in forced colours');
        check(`${f}-${label}-${popup}-focus-visible`, await guest(f, `const n=d.activeElement;return n?.matches('[role="menuitem"]')&&w.getComputedStyle(n).outlineStyle==='solid'`));
        await key('Escape');
        check(`${f}-${label}-${popup}-focus-return`, await guest(f, `return d.activeElement===d.querySelector(${js(trigger)})`));
      }
      check(`${f}-${label}-forced-selection`, await guest(f, `const n=d.querySelector('[data-testid="plan-view"] [aria-pressed="true"]');return !!n&&w.getComputedStyle(n).borderTopStyle==='solid'&&w.getComputedStyle(n).outlineStyle==='solid'`));
      await shot(`${f}-${label}-forced-colors`);
      await c.send('Emulation.setEmulatedMedia', { features: [] });
    }
  }
  await shot('board-reflow-200');

  // ============================================================ desktop width: unchanged layout
  await evaluate(`qa.theme('light');qa.setLocale('en');true`);
  await viewport({ width: 1100, height: 850, touch: false });
  await show('page'); await boardDetail();
  const desk = await guest<any>('page', `const g=w.getComputedStyle(d.querySelector('.ap-board')).gridTemplateColumns.split(' ').length,row=d.querySelector('article[data-testid="plan-P-phone"] details[data-testid="item-toggle-extra-2"]>summary').getBoundingClientRect().height,view=d.querySelector('[data-testid="plan-view-list"] button').getBoundingClientRect().height,root=w.getComputedStyle(d.querySelector('[data-testid="progress-root"]'));return {coarse:w.matchMedia('(pointer: coarse)').matches,columns:g,row,view,pad:[root.paddingTop,root.paddingRight,root.paddingBottom,root.paddingLeft]}`);
  check('desktop:two-column-fine-pointer-sizes', !desk.coarse && desk.columns === 2 && desk.row < 44 && desk.view < 44 && desk.pad.join(' ') === '18px 22px 22px 22px', desk);
  await layout('page', 'board-desktop', false);
  await shot('board-desktop');
  await viewport({ width: 360, height: 800, touch: false });
  await show('panel'); await listPanel();
  const rail = await guest<any>('panel', `const root=w.getComputedStyle(d.querySelector('[data-testid="progress-root"]'));return {row:d.querySelector('article[data-testid="plan-P-phone"] details[data-testid="item-toggle-extra-2"]>summary').getBoundingClientRect().height,pad:[root.paddingTop,root.paddingRight,root.paddingBottom,root.paddingLeft]}`);
  check('desktop:rail-360-unchanged', rail.row < 44 && rail.pad.join(' ') === '14px 14px 16px 14px', rail);

  // ============================================================ request and host-message invariants
  // Hidden pause (labelled visibility seam): a hidden rail sends no reads while the board completes
  // two ordinary list polls; becoming visible resumes it. Then the steady cadence has no per-task reads.
  await guest('panel', `Object.defineProperty(d,'visibilityState',{configurable:true,get:()=>'hidden'});d.dispatchEvent(new Event('visibilitychange'));return true`);
  const hiddenAt = await evaluate<number>('qa.requests.length');
  await evaluate(`new Promise((r,j)=>{const end=performance.now()+20000;const t=()=>qa.requests.slice(${hiddenAt}).filter(q=>q.frame==='page'&&q.path==='/v1/plans').length>=2?r(true):performance.now()>end?j(new Error('page polls')):setTimeout(t,100);t()})`);
  const hiddenReads = await evaluate<number>(`qa.requests.slice(${hiddenAt}).filter(q=>q.frame==='panel').length`);
  check('requests:hidden-rail-paused', hiddenReads === 0, { hiddenReads });
  await guest('panel', `delete d.visibilityState;d.dispatchEvent(new Event('visibilitychange'));return true`);
  await evaluate(`new Promise((r,j)=>{const end=performance.now()+20000;const t=()=>qa.requests.slice(${hiddenAt}).some(q=>q.frame==='panel'&&q.path==='/v1/plans')?r(true):performance.now()>end?j(new Error('resume')):setTimeout(t,100);t()})`);
  const steadyAt = await evaluate<number>('qa.requests.length');
  // Three health starts delimit two complete refresh cycles. A third, still in
  // flight, is not counted as a completed sample.
  await evaluate(`new Promise((r,j)=>{const end=performance.now()+20000;const t=()=>qa.requests.slice(${steadyAt}).filter(q=>q.frame==='panel'&&q.path==='/health').length>=3?r(true):performance.now()>end?j(new Error('steady polls')):setTimeout(t,100);t()})`);
  const steady = await evaluate<RefreshRequest[]>(`qa.requests.slice(${steadyAt}).filter(q=>q.frame==='panel')`);
  const traffic = idleRefreshTraffic(steady, { plan: 'P-phone', source: 'source-fixture' });
  check('requests:steady-no-per-task-reads', traffic.valid && traffic.bounded && traffic.completed, traffic);
  check('requests:cadence-unchanged', traffic.cadence, traffic.intervals);
  const all = await evaluate<any[]>('qa.requests');
  check('requests:no-writes', all.every((q) => q.method === 'GET'), all.filter((q) => q.method !== 'GET').map((q) => q.path));
  const surfaces = await evaluate<any[]>(`qa.messages.filter(m=>m.type==='open-surface').map(m=>m.payload)`);
  check('host:no-guessed-open-surface-payload', surfaces.every((p) => p && Object.keys(p).join() === 'surfaceId'), surfaces);
  await verifyNeedsYou();
  const needsYouWrites = await evaluate<string[]>("qa.requests.filter(q=>q.method!=='GET').map(q=>q.path)");
  check('requests:needs-you-no-service-writes', needsYouWrites.length === 0, needsYouWrites);
  }
  await actualZoom();
  check('runtime:no-console-errors', c.errors.length === 0, c.errors);
} catch (error) {
  failure = String((error as Error)?.stack ?? error).slice(0, 2000);
} finally {
  const summary = {
    passed: failure === null && results.every((r) => r.pass), failure,
    evidenceClass: 'synthetic SDK shell + real disposable service, real Chromium touch/viewport emulation',
    guests: source ? 'source-built temporary bundles' : 'tracked bundles', browser: browser?.version ?? null,
    deviceHooks: deviceHooks ?? 'not-reached',
    deviceHooksNote: deviceHooks === 'host-ready' ? 'Root hooks written by each guest\'s own host-ready path (applyDeviceHooks) from the shell\'s synthetic ready.device; checked after every delivery.' : undefined,
    physicalPhone: false, nativeHost: false,
    results, screenshots: shots,
  };
  writeFileSync(join(artifacts, 'results.json'), JSON.stringify(summary, null, 2));
  try { await browser?.stop(); } finally { await fx?.stop(); }
  console.log(JSON.stringify({ passed: summary.passed, failure, checks: results.length, deviceHooks: summary.deviceHooks }, null, 2));
  if (!summary.passed) process.exitCode = 1;
}
