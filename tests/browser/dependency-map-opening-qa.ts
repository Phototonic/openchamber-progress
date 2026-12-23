// Rendered opening/threshold evidence over production source guests and a disposable real service.
// Usage: dependency-map-opening-qa.ts --measure-only --chromium <binary> --artifacts <directory>
// Threshold measurement runs before behaviour changes; no live profile or native-host claim.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { javascriptLiteral as js } from '../../shared/javascript-literal.ts';
import { ARROW_SMALL, arrowMid, seedArrowPlan } from '../fixtures/dependency-map-arrows.ts';
import { generateLargePlan } from '../fixtures/large-plan.ts';
import { startSearchShell } from './plan-task-search-shell.ts';
import { createGuestAssets } from './source-guests.ts';
import { chromiumPath, launchChromium } from './phone-cdp.ts';

const arg = (name: string) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined; };
const artifacts = arg('--artifacts');
const measureOnly = process.argv.includes('--measure-only');
// --frame-only runs just the current-work frame matrix (below); --no-assert records it without failing,
// for a before capture of an older build. --label prefixes its captures.
const frameOnly = process.argv.includes('--frame-only'), frameSoft = process.argv.includes('--no-assert');
const frameLabel = arg('--label') ?? 'frame';
if (!artifacts) throw Error('Pass --artifacts');
mkdirSync(artifacts, { recursive: true });
const assets = createGuestAssets({ source: true });
const scratch = mkdtempSync('/tmp/opencode/map-opening-');
for (const surface of ['page', 'panel', 'status']) {
  mkdirSync(join(scratch, 'ui', surface), { recursive: true });
  for (const file of ['index.html', 'main.js']) writeFileSync(join(scratch, 'ui', surface, file), assets.read(`/ui/${surface}/${file}`)!);
}
let fx: Awaited<ReturnType<typeof startSearchShell>> | undefined;
let browser: Awaited<ReturnType<typeof launchChromium>> | undefined;
const measurements: unknown[] = [];
const checks: { id: string; pass: boolean; facts?: unknown }[] = [];
const check = (id: string, pass: boolean, facts?: unknown) => { checks.push({ id, pass, facts }); if (!pass) throw Error(`${id}: ${JSON.stringify(facts)}`); };
try {
  fx = await startSearchShell(false, false, 'dependency-map-final', false, true, { guestRoot: scratch });
  for (const [id, items] of [['small', ARROW_SMALL], ['100', arrowMid()], ['980', generateLargePlan()]] as const)
    seedArrowPlan(fx.reportMap, `P-opening-${id}`, `Opening ${id}`, [...items]);
  fx.reportMap('P-frame', { op: 'start', title: 'Refresh the studio website', items: [
    { id: 'R1', title: 'Audit the current site', kind: 'task', status: 'done' },
    { id: 'R2', title: 'Gather the brand assets', kind: 'task', status: 'done' },
    { id: 'R3', title: 'Choose a hosting plan', kind: 'task', status: 'skipped' },
    { id: 'R4', title: 'Collect the page copy', kind: 'task', status: 'done' },
    { id: 'W', title: 'Build the new pages and case-study templates', kind: 'task', status: 'working', dependencies: ['R1'] },
    { id: 'N', title: 'Choose the launch date', kind: 'task', dependencies: ['R2'] },
    { id: 'Y', title: 'Write the image alt text', kind: 'task', dependencies: ['R4'] },
    { id: 'T', title: 'Check the contact form and booking flow on phones', kind: 'task', dependencies: ['W', 'N'] },
    { id: 'P', title: 'Publish the refreshed site', kind: 'task', dependencies: ['T', 'Y'] },
  ] });
  fx.reportMap('P-frame', { op: 'change', changes: [{ id: 'N', status: 'blocked', blocker: { category: 'decision', reason: 'Pick a date with the studio owner', nextAction: 'Choose the launch date' } }] });
  browser = await launchChromium(chromiumPath(arg('--chromium')));
  const c = browser.page;
  await c.send('Runtime.enable'); await c.send('Page.enable');
  await c.send('Emulation.setFocusEmulationEnabled', { enabled: true });
  const evaluate = async <T = any>(expression: string): Promise<T> => {
    const r = await c.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value as T;
  };
  const guest = <T = any>(surface: string, code: string) => evaluate<T>(`(()=>{const w=frame(${js(surface)}).contentWindow,d=w.document;${code}})()`);
  const wait = async (surface: string, condition: string) => {
    if (!await evaluate(`(async()=>{const end=performance.now()+20000;while(performance.now()<end){try{const w=frame(${js(surface)}).contentWindow,d=w.document;if(${condition})return true}catch{}await new Promise(r=>requestAnimationFrame(r))}return false})()`))
      throw Error(`Timeout ${surface}: ${condition}; ` + await guest(surface, 'return d.body.innerText.slice(0,500)'));
  };
  const pickRailPlan = async (title: string) => {
    await wait('panel', `d.querySelector('[data-testid="plan-selector"] .oc-sdk-trigger')`);
    // Viewport changes deliver resize before the next rendering opportunity. The SDK
    // intentionally closes on resize, so acknowledge that delivery before opening.
    await guest('panel', `return new Promise(resolve=>w.requestAnimationFrame(()=>resolve(true)))`);
    // The popup can be closed again by a late resize delivery; open it again (bounded) until the option is listed.
    for (let attempt = 0; attempt < 4; attempt++) {
      await guest('panel', `const t=d.querySelector('[data-testid="plan-selector"] .oc-sdk-trigger');if(t.getAttribute('aria-expanded')!=='true')t.click();return true`);
      const listed = await guest<boolean>('panel', `return new Promise(r=>{const end=performance.now()+2500;const t=setInterval(()=>{const ok=[...d.querySelectorAll('.oc-sdk-option-label')].some(n=>n.textContent===${js(title)});if(ok||performance.now()>end){clearInterval(t);r(ok)}},50)})`);
      if (listed) break;
    }
    await wait('panel', `[...d.querySelectorAll('.oc-sdk-option-label')].some(n=>n.textContent===${js(title)})`);
    await guest('panel', `[...d.querySelectorAll('.oc-sdk-option-label')].find(n=>n.textContent===${js(title)}).closest('[role="option"]').click();return true`);
  };
  await c.send('Page.navigate', { url: `http://127.0.0.1:${fx.port}/` });
  await wait('page', '!!d.body');
  // Fixture chrome only: mobile screenshots must use a 1:1 CSS-pixel viewport, not the browser's
  // legacy 980px mobile layout scaled down around the 390px guest.
  await evaluate(`(()=>{const n=document.createElement('meta');n.name='viewport';n.content='width=device-width,initial-scale=1';document.head.append(n);document.querySelectorAll('section').forEach(n=>n.style.margin='0');return true})()`);
  const reviewRegressions = async () => {
    // Keep these plans and durable picker preference out of the existing opening/language matrix.
    fx!.reportMap('P-opening-scroll', {op:'start',title:'Opening scroll',items:[
      {id:'F',title:'Long blocker',kind:'task',status:'blocked',blocker:{reason:'Recorded blocker.\n'.repeat(25),nextAction:'Choose the next step'}},
      {id:'N',title:'Another task',kind:'task',status:'pending'},
    ]});
    fx!.reportMap('P-opening-packed', {op:'start',title:'Opening packed',items:Array.from({length:4},(_,n)=>({id:`Packed-${n}`,title:`Pending task ${n}`,kind:'task',status:'pending'}))});
    const regressions: {id:string;pass:boolean;facts:unknown}[] = [];
    // Fresh rail entry: provisional one-column geometry must not frame the final two-row grid.
    await c.send('Emulation.setDeviceMetricsOverride',{width:900,height:1000,deviceScaleFactor:1,mobile:false});
    const packedReload = await evaluate<number>(`qa.show(['panel'],574);frame('panel').style.height='950px';qa.railPreferences={'rail-plan:M':'source-alpha/P-opening-packed'};const sequence=qa.reload('panel');qa.context('M');sequence`);
    await wait('panel', `qa.loaded.panel===${packedReload}`);
    await wait('panel', `d.querySelector('[data-testid="plan-selector"]')?.textContent.includes('Opening packed')&&d.querySelector('[data-testid="plan-view-map"] button')`);
    await guest('panel', `d.querySelector('[data-testid="plan-view-map"] button').click();return true`);
    await wait('panel', `d.querySelector('[data-testid="map-title"]')?.textContent==='Opening packed'&&d.querySelector('[data-testid="map-region"]')?.dataset.current==='true'&&d.querySelector('[data-testid="map-viewport"]')?.clientWidth>0`);
    await guest('panel', `return new Promise(r=>w.requestAnimationFrame(()=>w.requestAnimationFrame(r)))`);
    const packed = await guest('panel', `const n=d.querySelector('[data-testid="map-viewport"]'),v=n.getBoundingClientRect(),m=new w.DOMMatrix(w.getComputedStyle(d.querySelector('[data-testid="map-world"]')).transform);return {width:n.clientWidth,height:v.height,zoom:m.a,cards:[...d.querySelectorAll('.ap-map-card')].map(n=>{const r=n.getBoundingClientRect();return {top:r.top-v.top,bottom:r.bottom-v.top,left:r.left-v.left,right:r.right-v.left}})}`);
    regressions.push({id:'opening:four-pending-538px-final-height',pass:packed.cards.length===4&&packed.width===538&&packed.height>=278&&packed.cards.every((r:any)=>r.top>=0&&r.bottom<=packed.height&&r.left>=0&&r.right<=540),facts:packed});
    for (const [surface,width] of [['panel',574],['page',700]] as const) {
      await evaluate(`qa.show([${js(surface)}],${width});frame(${js(surface)}).style.height='600px';true`);
      if (surface==='panel') await pickRailPlan('Opening scroll');
      else {
        await wait(surface, `d.querySelector('[data-testid="plan-row-P-opening-scroll"]')`);
        await guest(surface, `d.querySelector('[data-testid="plan-row-P-opening-scroll"]').click();return true`);
      }
      await wait(surface, `d.querySelector('[data-testid="plan-title"]')?.textContent.includes('Opening scroll')&&d.querySelector('[data-testid="plan-view-map"] button')`);
      await guest(surface, `d.querySelector('[data-testid="plan-view-map"] button').click();return true`);
      await wait(surface, `d.querySelector('[data-testid="map-title"]')?.textContent==='Opening scroll'&&d.querySelector('[data-testid="map-region"]')?.dataset.current==='true'`);
      await guest(surface, `d.querySelector('[data-testid="map-card-F"]').click();return true`);
      await wait(surface, `d.querySelector('[data-testid="map-inspector"]')?.dataset.selected==='F'&&d.querySelector('[data-testid="map-inspector"]').scrollHeight>d.querySelector('[data-testid="map-inspector"]').clientHeight`);
      const before = await guest(surface, `const n=d.querySelector('[data-testid="map-inspector"]');n.scrollTop=120;w.__scrollInspector=n;return {top:n.scrollTop,key:n.dataset.scrollKey,width:n.clientWidth}`);
      fx!.reportMap('P-opening-scroll',{op:'change',changes:[{id:'N',status:surface==='panel'?'working':'pending'}]});
      await wait(surface, `d.querySelector('[data-testid="map-region"]')?.dataset.revision==='${surface==='panel'?2:3}'&&d.querySelector('[data-testid="map-region"]').dataset.current==='true'&&d.querySelector('[data-testid="map-inspector"]')!==w.__scrollInspector`);
      const after = await guest(surface, `const n=d.querySelector('[data-testid="map-inspector"]');return {top:n.scrollTop,key:n.dataset.scrollKey,width:n.clientWidth}`);
      await guest(surface, `d.querySelector('[data-testid="map-card-N"]').click();return true`);
      await wait(surface, `d.querySelector('[data-testid="map-inspector"]')?.dataset.selected==='N'`);
      const changed = await guest(surface, `const n=d.querySelector('[data-testid="map-inspector"]');return {top:n.scrollTop,key:n.dataset.scrollKey}`);
      regressions.push({id:`inspector:${surface}:stacked-scroll-survives-background-paint`,pass:before.top>0&&after.top===before.top&&!!before.key&&after.key===before.key&&changed.top===0&&changed.key!==before.key,facts:{before,after,changed}});
    }
    writeFileSync(join(artifacts,'review-regressions.json'),JSON.stringify(regressions,null,2));
    for (const regression of regressions) checks.push(regression);
    const failed = regressions.filter(r=>!r.pass);
    if (failed.length) throw Error(`Review regressions failed: ${JSON.stringify(failed)}`);
  };
  if (!measureOnly && !frameOnly) {
    await evaluate(`qa.show(['panel'],390);frame('panel').style.height='950px';qa.context('M');true`);
    await wait('panel', `d.querySelector('[data-testid="map-region"]')?.dataset.current==='true'`);
    await evaluate(`qa.holds.push({tag:'picker-background-graph',path:'/v1/plan-graph',frame:'panel'});true`);
    await pickRailPlan('Opening 100');
    await wait('panel', `qa.held.some(h=>h.tag==='picker-background-graph')`);
    await guest('panel', `d.querySelector('[data-testid="plan-selector"] .oc-sdk-trigger').click();w.__picker=d.querySelector('[data-testid="plan-selector"] .oc-sdk-trigger');w.__pickerPopup=d.querySelector('.oc-sdk-popup');w.__graphDelivered=false;const receive=e=>{try{const b=JSON.parse(e.data?.payload?.body);if(typeof b.itemCount==='number'&&typeof b.revision==='number'){w.removeEventListener('message',receive);w.requestAnimationFrame(()=>w.requestAnimationFrame(()=>w.__graphDelivered=true))}}catch{}};w.addEventListener('message',receive);return true`);
    await wait('panel', `w.__picker?.getAttribute('aria-expanded')==='true'&&w.__pickerPopup`);
    await evaluate(`qa.release('picker-background-graph');true`);
    await wait('panel', `w.__graphDelivered`);
    const picker = await guest('panel', `return {connected:w.__picker.isConnected,popup:w.__pickerPopup.isConnected,expanded:w.__picker.getAttribute('aria-expanded'),haspopup:w.__picker.getAttribute('aria-haspopup'),role:w.__picker.getAttribute('role')}`);
    check('picker:survives-background-graph', picker.connected&&picker.popup&&picker.expanded==='true', picker);
    await guest('panel', `[...d.querySelectorAll('.oc-sdk-option-label')].find(n=>n.textContent==='Opening small').closest('[role="option"]').click();return true`);
    await wait('panel', `d.querySelector('[data-testid="map-title"]')?.textContent==='Opening small'&&d.querySelector('[data-testid="map-region"]')?.dataset.current==='true'`);
    check('picker:choice-after-background-graph', true);
    // A real automatic inbox continuation/recheck completes while an independent picker is open.
    await evaluate(`qa.holds.push({tag:'picker-background-inbox',path:'/v1/needs-you',frame:'panel',cursor:true});true`);
    await wait('panel', `qa.held.some(h=>h.tag==='picker-background-inbox')`);
    await guest('panel', `d.querySelector('[data-testid="plan-selector"] .oc-sdk-trigger').click();w.__inboxPicker=d.querySelector('[data-testid="plan-selector"] .oc-sdk-trigger');w.__inboxPopup=d.querySelector('.oc-sdk-popup');w.__inboxDelivered=false;const receive=e=>{try{const b=JSON.parse(e.data?.payload?.body);if(Array.isArray(b.rows)&&b.coverage){w.removeEventListener('message',receive);w.requestAnimationFrame(()=>w.requestAnimationFrame(()=>w.__inboxDelivered=true))}}catch{}};w.addEventListener('message',receive);return true`);
    await wait('panel', `w.__inboxPicker?.getAttribute('aria-expanded')==='true'&&w.__inboxPopup`);
    await evaluate(`qa.release('picker-background-inbox');true`);
    await wait('panel', `w.__inboxDelivered`);
    const inboxPicker = await guest('panel', `return {connected:w.__inboxPicker.isConnected,popup:w.__inboxPopup.isConnected,expanded:w.__inboxPicker.getAttribute('aria-expanded')}`);
    check('picker:survives-background-inbox', inboxPicker.connected&&inboxPicker.popup&&inboxPicker.expanded==='true', inboxPicker);
    await guest('panel', `[...d.querySelectorAll('.oc-sdk-option-label')].find(n=>n.textContent==='Opening 100').closest('[role="option"]').click();return true`);
    await wait('panel', `d.querySelector('[data-testid="map-title"]')?.textContent==='Opening 100'&&d.querySelector('[data-testid="map-region"]')?.dataset.current==='true'`);
    check('picker:choice-after-background-inbox', true);
  }
  for (const [surface, width] of (frameOnly ? [] : [['panel', 360], ['panel', 390], ['panel', 600], ['page', 1280], ['page', 1920]]) as readonly (readonly ['panel' | 'page', number])[]) {
    await c.send('Emulation.setDeviceMetricsOverride', { width, height: 1000, deviceScaleFactor: 1, mobile: false });
    await evaluate(`qa.show([${js(surface)}],${width});frame(${js(surface)}).style.height='950px';qa.context('M');true`);
    for (const id of ['small', '100', '980']) {
      const plan = `P-opening-${id}`;
      if (surface === 'page') {
        await wait(surface, `d.querySelector('[data-testid="plan-row-${plan}"]')`);
        await guest(surface, `d.querySelector('[data-testid="plan-row-${plan}"]').click();return true`);
      } else {
        await pickRailPlan(`Opening ${id}`);
      }
      await wait(surface, `JSON.parse(d.querySelector('[data-map-identity]')?.dataset.mapIdentity??'[]')[6]===${js(plan)}&&d.querySelectorAll('.ap-map-card').length===${id === 'small' ? 14 : Number(id)}`);
      const opening = await guest(surface, `const v=d.querySelector('.ap-map-viewport'),m=new w.DOMMatrix(w.getComputedStyle(d.querySelector('.ap-map-world')).transform);return {zoom:m.a,compact:'compact' in d.querySelector('[data-testid="map-region"]').dataset,selected:d.querySelector('[data-testid="map-inspector"]')?.dataset.selected,height:v.clientHeight}`);
      if (!measureOnly) {
        const png = await c.send('Page.captureScreenshot', { format: 'png' });
        writeFileSync(join(artifacts, `opening-${surface}-${width}-${id}.png`), Buffer.from(png.data, 'base64'));
        check(`${surface}-${width}-${id}:no-opening-selection`, opening.selected === '');
        check(`${surface}-${width}-${id}:frame-cap`, opening.height >= 278 && opening.height <= 950 - 190, opening.height);
      }
      await guest(surface, `d.querySelector('[data-testid="map-fit-all"]').click();return new Promise(r=>w.requestAnimationFrame(()=>w.requestAnimationFrame(r)))`);
      measurements.push(await guest(surface, `const v=d.querySelector('.ap-map-viewport'),world=d.querySelector('.ap-map-world'),title=d.querySelector('.ap-map-card-title'),m=new w.DOMMatrix(w.getComputedStyle(world).transform),font=parseFloat(w.getComputedStyle(title).fontSize);return {surface:${js(surface)},width:${width},plan:${js(id)},canvas:{width:v.clientWidth,height:v.clientHeight},fitAllScale:m.a,titleCssPx:font,renderedTitlePx:font*m.a,thresholdTitlePx:font*.8,branch:m.a>=.8?'all':'current'}`));
      if (!measureOnly) {
        const fit = (measurements.at(-1) as { fitAllScale: number }).fitAllScale;
        // The whole plan from 80%; otherwise current work at a size to read: 85% for full cards, 100% for compact ones,
        // or a step or two smaller (never under 80%) where that keeps cards off the edges.
        const size = opening.compact ? 1 : .85, sizes = fit >= .8 ? [fit] : [1, .95, .9, .85].map(part => size * part).filter(zoom => zoom >= .8);
        check(`${surface}-${width}-${id}:opening-branch`, sizes.some(zoom => Math.abs(opening.zoom - zoom) < .00001), { opening: opening.zoom, fit, compact: opening.compact });
        check(`${surface}-${width}-${id}:fit-all-visible`, await guest(surface, `const v=d.querySelector('.ap-map-viewport').getBoundingClientRect();return [...d.querySelectorAll('.ap-map-card')].every(n=>{const r=n.getBoundingClientRect();return r.left>=v.left&&r.top>=v.top&&r.right<=v.right&&r.bottom<=v.bottom})`));
      }
      const shot = await c.send('Page.captureScreenshot', { format: 'png' });
      writeFileSync(join(artifacts, `threshold-${surface}-${width}-${id}.png`), Buffer.from(shot.data, 'base64'));
      if (measureOnly && id === 'small') {
        // Labelled measurement-only calibration, not an opening/interaction assertion: display the
        // shipped cards at exactly the candidate threshold so their actual glyphs can be inspected.
        await guest(surface, `d.querySelector('.ap-map-world').style.transform='translate(0px,0px) scale(.7)';d.querySelector('.ap-map-viewport').scrollIntoView({block:'center'});return new Promise(r=>w.requestAnimationFrame(()=>w.requestAnimationFrame(r)))`);
        const calibration = await c.send('Page.captureScreenshot', { format: 'png' });
        writeFileSync(join(artifacts, `calibration-70-${surface}-${width}.png`), Buffer.from(calibration.data, 'base64'));
      }
    }
  }
  if (!measureOnly && !frameOnly) {
    fx.enableMapAttribution().blocker();
    fx.reportMap('P-map', { op: 'change', changes: [{ id: 'F', status: 'blocked', blocker: { category: 'decision', reason: 'Choose the release format', nextAction: 'Select JSON or CSV' } }] });
    const key = async (key: string) => { for (const type of ['keyDown', 'keyUp']) await c.send('Input.dispatchKeyEvent', { type, key, code: key, windowsVirtualKeyCode: ({ Enter: 13, Escape: 27, Tab: 9 } as Record<string, number>)[key] ?? 0, ...(type === 'keyDown' && key === 'Enter' ? { text: '\r' } : {}) }); };
    const activate = async (surface: string, selector: string) => { await guest(surface, `d.querySelector(${js(selector)}).focus();return true`); await key('Enter'); await guest(surface, `return new Promise(r=>w.requestAnimationFrame(()=>w.requestAnimationFrame(r)))`); };
    for (const [surface, width] of [['panel',390],['page',390],['page',1280]] as const) for (const locale of ['en','ru','zh-CN']) for (const theme of ['light','dark']) {
      await c.send('Emulation.setDeviceMetricsOverride', { width, height: 844, deviceScaleFactor: 1, mobile: width === 390 });
      await c.send('Emulation.setTouchEmulationEnabled', { enabled: width === 390 });
      await evaluate(`qa.show([${js(surface)}],${width});qa.locale=${js(locale)};qa.theme(${js(theme)});frame(${js(surface)}).style.height='844px';true`);
      if (surface === 'page') {
        await wait(surface, `d.querySelector('[data-testid="plan-row-P-map"][data-source="source-alpha"]')`);
        await guest(surface, `d.querySelector('[data-testid="plan-row-P-map"][data-source="source-alpha"]').click();return true`);
      } else {
        await pickRailPlan('Dependency map fixture');
      }
      await wait(surface, `d.documentElement.lang===${js(locale)}&&d.querySelector('[data-testid="map-card-F"]')?.textContent.includes(${js({en:'Needs you',ru:'Ждёт вас','zh-CN':'需要你'}[locale])})`);
      const name = `${surface}-${width}-${locale}-${theme}`;
      check(`${name}:main-vs-child-blocker`, await guest(surface, `const a=d.querySelector('[data-testid="map-card-F"]'),b=d.querySelector('[data-testid="map-card-B"]');return a.getAttribute('aria-label').includes(${js({en:'Needs you',ru:'Нужно ваше участие','zh-CN':'需要你处理'}[locale])})&&b.textContent.includes(${js({en:'Blocked',ru:'Блокировка','zh-CN':'受阻'}[locale])})&&!b.textContent.includes(${js({en:'Needs you',ru:'Ждёт вас','zh-CN':'需要你'}[locale])})`));
      await activate(surface, '[data-testid="map-card-B"]');
      await wait(surface, `d.querySelector('[data-testid="map-inspector"]')?.dataset.selected==='B'`);
      check(`${name}:literal-child-blocker-details`, await guest(surface, `const n=d.querySelector('[data-testid="map-inspector"]');return n.textContent.includes('<b>Ask the main session</b>')&&n.textContent.includes('Choose a format')&&!n.querySelector('b')`));
      await key('Escape');
      await wait(surface, `d.querySelector('[data-testid="map-inspector"]')?.dataset.selected===''`);
      const toolbar = await guest(surface, `const n=[...d.querySelectorAll('[data-testid="map-toolbar"] :is(.ap-map-tool,.ap-map-help-trigger)')].filter(x=>x.getClientRects().length);return {boxes:n.map(x=>{const r=x.getBoundingClientRect();return {id:x.dataset.testid,y:r.y,width:r.width,height:r.height}}),overflow:d.documentElement.scrollWidth>w.innerWidth}`);
      check(`${name}:one-tool-row`, toolbar.boxes.length===6&&toolbar.boxes.every((x:any)=>Math.abs(x.y-toolbar.boxes[0].y)<6&&(width!==390||x.width>=44&&x.height>=44))&&!toolbar.overflow, toolbar);
      check(`${name}:no-redundant-rows`, await guest(surface, `return !d.querySelector('.ap-map-card-foot')&&!d.querySelector('[data-testid="map-summary"]')&&!!d.querySelector('[data-testid="map-focus-current"]')&&!d.querySelector('[data-testid="map-pan-right"]')`));
      await activate(surface, '[data-testid="map-help-trigger"]');
      await wait(surface, `d.querySelector('[data-testid="map-help"]').open`);
      check(`${name}:help-without-scrollbar`, await guest(surface, `const n=d.querySelector('.ap-map-help-body');return n.scrollHeight<=n.clientHeight`));
      const tree = await c.send('Page.getFrameTree');
      const frameId = tree.frameTree.childFrames.find((f: any) => f.frame.url.includes(`/ui/${surface}/`)).frame.id;
      const ax = await c.send('Accessibility.getFullAXTree', { frameId });
      check(`${name}:accessible-help`, ax.nodes.some((n:any) => !n.ignored && n.name?.value === {en:'Map help and filters',ru:'Справка и фильтры карты','zh-CN':'依赖图帮助和筛选'}[locale]));
      check(`${name}:accessible-current`, ax.nodes.some((n:any) => !n.ignored && n.role?.value==='button' && n.name?.value === {en:'Focus current work',ru:'Показать текущую работу','zh-CN':'聚焦当前工作'}[locale]));
      await key('Tab');
      check(`${name}:filters-in-tab-order`, await guest(surface, `return d.activeElement?.closest('[data-testid="map-status"]')!==null`));
      await key('Escape');
      check(`${name}:escape-returns-trigger`, await guest(surface, `return !d.querySelector('[data-testid="map-help"]').open&&d.activeElement?.dataset.testid==='map-help-trigger'`));
      await activate(surface, '[data-testid="map-help-trigger"]');
      await activate(surface, '[data-testid="map-status-unfinished"] button');
      await wait(surface, `d.querySelector('[data-testid="map-help-trigger"]')?.hasAttribute('data-filtered')`);
      await activate(surface, '[data-testid="map-filter-clear"] button');
      check(`${name}:clear-removes-filter`, await guest(surface, `return !d.querySelector('[data-testid="map-help-trigger"]').hasAttribute('data-filtered')&&!d.querySelector('[data-testid="map-filter-line"]')`));
      await guest(surface, `w.__zoomMessages=[];w.__zoomObserver?.disconnect();const n=d.querySelector('[data-testid="map-announcer"]');w.__zoomObserver=new MutationObserver(()=>{if(n.textContent.includes('%'))w.__zoomMessages.push(n.textContent)});w.__zoomObserver.observe(n,{subtree:true,childList:true,characterData:true});return true`);
      await activate(surface, '[data-testid="map-zoom-in"]');
      await wait(surface, `!d.querySelector('[data-testid="map-zoom-level"]').hidden&&w.__zoomMessages.length>0`);
      check(`${name}:zoom-announced-once`, await guest(surface, `return w.__zoomMessages.length===1`));
      await wait(surface, `d.querySelector('[data-testid="map-zoom-level"]').hidden`);
      await guest(surface, `w.scrollTo(0,0);return new Promise(r=>w.requestAnimationFrame(()=>w.requestAnimationFrame(r)))`);
      const png = await c.send('Page.captureScreenshot', { format:'png' });
      writeFileSync(join(artifacts, `${name}.png`), Buffer.from(png.data,'base64'));
    }
    await activate('page', '[data-testid="map-card-B"]');
    fx.reportMap('P-map', { op: 'revise', items: [] });
    await wait('page', `d.querySelector('[data-testid="map-region"]')?.dataset.tasks==='0'&&d.activeElement?.dataset.testid==='map-viewport'`);
    check('last-focused-card-removed:empty-target-reachable', await guest('page', `return d.activeElement?.tabIndex===0&&d.activeElement.hasAttribute('data-map-empty-target')&&d.querySelector('[data-testid="map-viewport"]').clientHeight>=100`));
    await reviewRegressions();
  }
  // ── Current-work frame matrix: rail 390 fine, phone 375 coarse, dark,
  // light and Russian, on a synthetic plan whose long titles are the worst case for card fit.
  const frameResults: { id: string; pass: boolean; facts?: unknown }[] = [];
  const fcheck = (id: string, pass: boolean, facts?: unknown) => {
    frameResults.push({ id, pass, ...(pass ? {} : { facts }) });
    if (!pass && !frameSoft) throw Error(`${id}: ${JSON.stringify(facts)}`);
  };
  const frameCount = 9;
  const FIT_NAME = { en: `Fit all ${frameCount} tasks`, ru: `Вместить всё: ${frameCount} задач`, 'zh-CN': `全部适配：${frameCount} 个任务` } as Record<string, string>;
  const frameMatrix = async () => {
    // Plan: four roots, three middle tasks (working, Needs you, ready) and two later tasks.
    const frameOut = join(artifacts, 'frame');
    mkdirSync(frameOut, { recursive: true });
    const key = async (name: string) => { for (const type of ['keyDown', 'keyUp']) await c.send('Input.dispatchKeyEvent', { type, key: name, code: name, windowsVirtualKeyCode: ({ Shift: 16 } as Record<string, number>)[name] ?? 0 }); };
    const settle = () => evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(r))))');
    const measure = (surface: string) => guest(surface, `
      const v=d.querySelector('[data-testid="map-viewport"]'),vr=v.getBoundingClientRect(),ox=vr.left+v.clientLeft,oy=vr.top+v.clientTop;
      const m=new w.DOMMatrix(w.getComputedStyle(d.querySelector('.ap-map-world')).transform);
      const cards=[...d.querySelectorAll('.ap-map-card')].map(n=>{const r=n.getBoundingClientRect(),t=n.querySelector('.ap-map-card-title'),s=n.querySelector('.ap-map-card-status');
        return {id:n.dataset.task,left:r.left-ox,right:r.right-ox,top:r.top-oy,bottom:r.bottom-oy,
          overflow:n.scrollWidth>n.clientWidth+1||n.scrollHeight>n.clientHeight+1||t.scrollWidth>t.clientWidth+1||t.offsetTop+t.offsetHeight>s.offsetTop+2||s.offsetTop+s.offsetHeight>n.clientHeight+1}});
      const layer=v.querySelector('.ap-map-layer'),fit=d.querySelector('[data-testid="map-fit-all"]');
      return {cw:v.clientWidth,ch:v.clientHeight,zoom:m.a,text:m.a*parseFloat(w.getComputedStyle(d.querySelector('.ap-map-card-title')).fontSize),e:m.e,f:m.f,cards,
        fitName:fit?.getAttribute('aria-label'),fitTitle:fit?.title,caption:!!d.querySelector('[data-testid="map-opening-hint"],.ap-map-opening-hint'),
        fade:{left:v.hasAttribute('data-fade-left'),right:v.hasAttribute('data-fade-right'),top:v.hasAttribute('data-fade-top'),bottom:v.hasAttribute('data-fade-bottom'),layer:!!layer,layerMask:layer?w.getComputedStyle(layer).maskImage+'|'+w.getComputedStyle(layer).webkitMaskImage:null,viewportMask:w.getComputedStyle(v).maskImage,viewportWebkitMask:w.getComputedStyle(v).webkitMaskImage,
          layerBox:layer?(r=>[r.left-ox,r.top-oy,r.width,r.height])(layer.getBoundingClientRect()):null},
        border:{width:w.getComputedStyle(v).borderLeftWidth,color:w.getComputedStyle(v).borderLeftColor},
        pointer:d.querySelector('[data-testid="map-region"]')?.dataset.pointer??''}`);
    const load = async (surface: 'panel' | 'page', width: number, coarse: boolean, locale: string, theme: string, plan = 'P-frame', title = 'Refresh the studio website') => {
      const height = surface === 'page' && width > 700 ? 1000 : 844;
      await c.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: coarse });
      await c.send('Emulation.setTouchEmulationEnabled', { enabled: coarse, maxTouchPoints: 5 });
      await evaluate(`qa.locale=${js(locale)};qa.show([${js(surface)}],${width});frame(${js(surface)}).style.height='${height}px';qa.theme(${js(theme)});qa.railPreferences=${surface === 'panel' ? `{'rail-plan:M':'source-alpha/${plan}'}` : '{}'};true`);
      const seq = await evaluate<number>(`qa.reload(${js(surface)})`);
      await evaluate(`qa.context('M');frame(${js(surface)}).style.height='${height}px';true`);
      await evaluate(`new Promise(r=>{const end=performance.now()+20000;const t=setInterval(()=>{if(qa.loaded[${js(surface)}]===${seq}||performance.now()>end){clearInterval(t);r(true)}},50)})`);
      if (surface === 'page') {
        await wait(surface, `d.querySelector('[data-testid="plan-row-${plan}"]')`);
        await guest(surface, `d.querySelector('[data-testid="plan-row-${plan}"]').click();return true`);
      }
      await wait(surface, `d.querySelector('[data-testid="plan-title"]')?.textContent.includes(${js(title)})&&d.querySelector('[data-testid="plan-view-map"] button')`);
      await guest(surface, `d.querySelector('[data-testid="plan-view-map"] button').click();return true`);
      await wait(surface, `d.querySelector('[data-testid="map-region"]')?.dataset.current==='true'&&d.querySelector('.ap-map-card')&&d.querySelector('.ap-map-viewport')?.clientWidth>0`);
      await settle();
    };
    const shot =async (surface: string, name: string) => {
      await guest(surface, `w.scrollTo(0,Math.max(0,d.querySelector('[data-testid="map-region"]').getBoundingClientRect().top+w.scrollY-8));w.parent.scrollTo(0,w.frameElement.getBoundingClientRect().top+w.parent.scrollY);return true`); await settle();
      // Clip in the shell page's own coordinates (the guest is an iframe), beyond the shell's viewport if need be.
      const clip = await guest<{ x: number; y: number; width: number; height: number }>(surface, `const f=w.frameElement.getBoundingClientRect(),h=d.querySelector('[data-testid="map-region"]').getBoundingClientRect(),vb=d.querySelector('[data-testid="map-viewport"]').getBoundingClientRect().bottom,top=Math.max(0,h.top-8);return {x:w.parent.scrollX+f.x+Math.max(0,h.left-8),y:w.parent.scrollY+f.y+top,width:Math.min(h.width+16,w.innerWidth),height:Math.max(h.bottom,vb)-top+8}`);
      const png = await c.send('Page.captureScreenshot', { format: 'png', clip: { ...clip, scale: 2 } });
      writeFileSync(join(frameOut, `${frameLabel}-${name}.png`), Buffer.from(png.data, 'base64'));
    };
    const cases = [
      { name: 'rail-390-dark', surface: 'panel', width: 390, coarse: false, locale: 'en', theme: 'dark' },
      { name: 'rail-390-light', surface: 'panel', width: 390, coarse: false, locale: 'en', theme: 'light' },
      { name: 'rail-390-ru', surface: 'panel', width: 390, coarse: false, locale: 'ru', theme: 'dark' },
      { name: 'rail-390-zh', surface: 'panel', width: 390, coarse: false, locale: 'zh-CN', theme: 'dark' },
      { name: 'phone-375-dark', surface: 'page', width: 375, coarse: true, locale: 'en', theme: 'dark' },
      { name: 'phone-375-light', surface: 'page', width: 375, coarse: true, locale: 'en', theme: 'light' },
      { name: 'phone-375-ru', surface: 'page', width: 375, coarse: true, locale: 'ru', theme: 'dark' },
      { name: 'rail-375-coarse', surface: 'panel', width: 375, coarse: true, locale: 'en', theme: 'dark' },
    ] as const;
    const MARGIN = 16;
    for (const k of cases) {
      await load(k.surface, k.width, k.coarse, k.locale, k.theme);
      const m = await measure(k.surface);
      const tag = k.name;
      const minLeft = Math.min(...m.cards.map((n: any) => n.left)), maxRight = Math.max(...m.cards.map((n: any) => n.right));
      const minTop = Math.min(...m.cards.map((n: any) => n.top)), maxBottom = Math.max(...m.cards.map((n: any) => n.bottom));
      const xFits = maxRight - minLeft + 2 * MARGIN <= m.cw + .5, yFits = maxBottom - minTop + 2 * MARGIN <= m.ch + .5;
      const card = m.cards.find((n: any) => n.id === 'W');
      fcheck(`${tag}:pointer`, (m.pointer === 'coarse') === k.coarse, m.pointer);
      fcheck(`${tag}:full-size-text`, m.zoom >= .8 && m.text >= 9.2, { zoom: m.zoom, text: m.text });
      // No empty band beyond the content: where the plan is larger than the frame its edge meets the margin;
      // where it fits, all of it shows (centred).
      fcheck(`${tag}:no-empty-band-x`, xFits ? minLeft >= -.5 && maxRight <= m.cw + .5 && Math.abs((minLeft + maxRight) / 2 - m.cw / 2) < 1.5 : minLeft <= MARGIN + .5 && maxRight >= m.cw - MARGIN - .5, { minLeft, maxRight, cw: m.cw });
      fcheck(`${tag}:no-empty-band-y`, yFits ? minTop >= -.5 && maxBottom <= m.ch + .5 && Math.abs((minTop + maxBottom) / 2 - m.ch / 2) < 1.5 : minTop <= MARGIN + .5 && maxBottom >= m.ch - MARGIN - .5, { minTop, maxBottom, ch: m.ch, yFits });
      // The current card: whole, centred on both axes unless the plan's edge stops it.
      const cx = (card.left + card.right) / 2, cy = (card.top + card.bottom) / 2;
      fcheck(`${tag}:current-card-whole`, card.left >= -.5 && card.right <= m.cw + .5 && card.top >= -.5 && card.bottom <= m.ch + .5, card);
      fcheck(`${tag}:current-card-centred-in-clamp`, Math.abs(cx - m.cw / 2) < 1.5 || (cx < m.cw / 2 && minLeft >= MARGIN - .5) || (cx > m.cw / 2 && maxRight <= m.cw - MARGIN + .5), { cx, cw: m.cw, minLeft, maxRight });
      fcheck(`${tag}:current-card-centred-down`, yFits || Math.abs(cy - m.ch / 2) < 1.5 || (cy < m.ch / 2 && minTop >= MARGIN - .5) || (cy > m.ch / 2 && maxBottom <= m.ch - MARGIN + .5), { cy, ch: m.ch, minTop, maxBottom });
      fcheck(`${tag}:no-card-text-overflow`, m.cards.every((n: any) => !n.overflow), m.cards.filter((n: any) => n.overflow).map((n: any) => n.id));
      fcheck(`${tag}:no-caption`, !m.caption, m.caption);
      fcheck(`${tag}:fit-name-and-tooltip`, m.fitName === FIT_NAME[k.locale] && m.fitTitle === FIT_NAME[k.locale], { name: m.fitName, title: m.fitTitle });
      // Fade: only where content continues, never on the frame itself.
      const continuesLeft = minLeft < -.5, continuesRight = maxRight > m.cw + .5, continuesTop = minTop < -.5, continuesBottom = maxBottom > m.ch + .5;
      fcheck(`${tag}:fade-only-where-content-continues`, m.fade.left === continuesLeft && m.fade.right === continuesRight && m.fade.top === continuesTop && m.fade.bottom === continuesBottom && m.fade.layer, { fade: m.fade, continuesLeft, continuesRight, continuesTop, continuesBottom });
      fcheck(`${tag}:fade-mask-36px`, !(continuesLeft || continuesRight || continuesTop || continuesBottom) || (m.fade.layerMask?.includes('36px') && m.fade.viewportMask === 'none' && m.fade.viewportWebkitMask === 'none' && m.fade.layerBox[0] === 0 && m.fade.layerBox[1] === 0 && m.fade.layerBox[2] === m.cw && m.fade.layerBox[3] === m.ch && m.border.width === '1px'), { fade: m.fade, border: m.border });
      await shot(k.surface, tag);
      // Opening equals Focus current work: Fit, then Focus current work returns to the same frame.
      const before = { e: m.e, f: m.f, zoom: m.zoom };
      await guest(k.surface, `d.querySelector('[data-testid="map-fit-all"]').click();return true`); await settle();
      const fitted = await measure(k.surface);
      fcheck(`${tag}:fit-shows-everything-without-fade`, ![fitted.fade.left, fitted.fade.right, fitted.fade.top, fitted.fade.bottom].includes(true) && fitted.cards.every((n: any) => n.left >= -.5 && n.right <= fitted.cw + .5 && n.top >= -.5 && n.bottom <= fitted.ch + .5), { fade: fitted.fade });
      fcheck(`${tag}:fit-name-keeps-count`, fitted.fitName === FIT_NAME[k.locale], fitted.fitName);
      await guest(k.surface, `d.querySelector('[data-testid="map-focus-current"]').click();return true`); await settle();
      const after = await measure(k.surface);
      fcheck(`${tag}:focus-current-equals-opening`, Math.abs(after.e - before.e) < .01 && Math.abs(after.f - before.f) < .01 && Math.abs(after.zoom - before.zoom) < .0001, { before, after: { e: after.e, f: after.f, zoom: after.zoom } });
    }
    // Forced colours: no fade, cut-off cards at full contrast. Focus ring: undimmed at a fading edge.
    await load('panel', 390, false, 'en', 'dark');
    await c.send('Emulation.setEmulatedMedia', { features: [{ name: 'forced-colors', value: 'active' }] });
    await settle();
    const forced = await measure('panel');
    fcheck('rail-390-forced-colours:no-fade', !forced.fade.layer || !!forced.fade.layerMask?.split('|').every((x: string) => x === 'none'), forced.fade);
    await c.send('Emulation.setEmulatedMedia', { features: [{ name: 'forced-colors', value: 'none' }] });
    await settle();
    // The Fit name's count follows the active filter: Unfinished leaves five of the nine tasks (W, N, Y, T, P), Show all restores nine.
    const fitName = () => guest<string>('panel', `return d.querySelector('[data-testid="map-fit-all"]').getAttribute('aria-label')`);
    await guest('panel', `const t=d.querySelector('[data-testid="map-status-unfinished"]');(t.matches('button')?t:t.querySelector('button')).click();return true`); await settle();
    const unfinishedName = await fitName(), unfinishedTitle = await guest<string>('panel', `return d.querySelector('[data-testid="map-fit-all"]').title`);
    fcheck('rail-390-fit-name-follows-unfinished-filter', unfinishedName === 'Fit all 5 tasks' && unfinishedTitle === 'Fit all 5 tasks', { unfinishedName, unfinishedTitle });
    await guest('panel', `const t=d.querySelector('[data-testid="map-status-all"]');(t.matches('button')?t:t.querySelector('button')).click();return true`); await settle();
    const restoredName = await fitName();
    fcheck('rail-390-fit-name-follows-show-all', restoredName === FIT_NAME.en, restoredName);
    // A pan or zoom frame forces no layout through the fade: with the viewport's size getters counted, zooming in
    // and out, Fit and Focus current work leave the viewport size unread.
    const reads = await guest<{ reads: number }>('panel', `const v=d.querySelector('[data-testid="map-viewport"]');let n=0;
      const hook=(proto,name)=>{const g=Object.getOwnPropertyDescriptor(proto,name);Object.defineProperty(v,name,{configurable:true,get(){n++;return g.get.call(this)}})};
      hook(Element.prototype,'clientWidth');hook(Element.prototype,'clientHeight');
      for(const id of ['map-zoom-in','map-zoom-out','map-fit-all','map-focus-current'])d.querySelector('[data-testid="'+id+'"]')?.click();
      return new Promise(r=>w.requestAnimationFrame(()=>w.requestAnimationFrame(()=>{delete v.clientWidth;delete v.clientHeight;r({reads:n})})))`);
    fcheck('rail-390-pan-zoom-reads-no-viewport-size', reads.reads === 0, reads);
    await key('Shift');
    const ring = await guest('panel', `const v=d.querySelector('[data-testid="map-viewport"]'),vr=v.getBoundingClientRect();let best=null;for(const n of d.querySelectorAll('.ap-map-card')){const r=n.getBoundingClientRect();if(r.right>vr.right-36&&r.left<vr.right-8){best=n;break}}if(!best)return null;
      best.focus();return {id:best.dataset.task,active:d.activeElement===best,focusVisible:best.matches(':focus-visible'),outline:w.getComputedStyle(best).outlineStyle+' '+w.getComputedStyle(best).outlineWidth,fadeRight:v.hasAttribute('data-fade-right'),mask:w.getComputedStyle(v.querySelector('.ap-map-layer')||v).maskImage}`);
    await settle();
    const ringAfter = await guest('panel', `const v=d.querySelector('[data-testid="map-viewport"]');return {fadeRight:v.hasAttribute('data-fade-right'),fadeLeft:v.hasAttribute('data-fade-left'),active:d.activeElement?.dataset.task}`);
    fcheck('rail-390-edge-card-focus-ring-undimmed', !!ring && ring.active && ring.focusVisible && ring.outline.startsWith('solid') && !ringAfter.fadeRight, { ring, ringAfter });
    await shot('panel', 'rail-390-edge-focus');
    // Board with a selection and content continuing past an edge: the details stand under the canvas and cover none of it.
    await load('page', 1280, false, 'en', 'dark', 'P-opening-100', 'Opening 100');
    const board = await measure('page');
    const boardContinues = board.cards.some((n: any) => n.right > board.cw + .5);
    fcheck('board-1280:content-continues-right', boardContinues, { cw: board.cw });
    fcheck('board-1280:fade-right-without-panel', board.fade.right === boardContinues, board.fade);
    await guest('page', `const v=d.querySelector('[data-testid="map-viewport"]').getBoundingClientRect();const n=[...d.querySelectorAll('.ap-map-card')].find(n=>{const r=n.getBoundingClientRect();return r.left>v.left+60&&r.right<v.right-40&&r.top>v.top&&r.bottom<v.bottom});if(!n)throw Error('no card inside the board canvas '+JSON.stringify([v.left,v.right,v.top,v.bottom]));n.click();return true`);
    await wait('page', `d.querySelector('[data-testid="map-inspector"]')?.dataset.selected`);
    await settle();
    const withPanel = await measure('page');
    const stillContinues = withPanel.cards.some((n: any) => n.right > withPanel.cw + .5);
    const panelFacts = await guest('page', `const p=d.querySelector('[data-testid="map-inspector"]').getBoundingClientRect(),v=d.querySelector('[data-testid="map-viewport"]').getBoundingClientRect();return {below:p.top-v.bottom,height:v.height}`);
    // This plan has no timeline, so the details take their height from the canvas; the cards stay.
    fcheck('board-1280:selection-keeps-width-and-fade', stillContinues && withPanel.fade.right && withPanel.cw === board.cw && withPanel.ch < board.ch, { fade: withPanel.fade, stillContinues });
    fcheck('board-1280:details-under-the-canvas', panelFacts.below >= 0, panelFacts);
    fcheck('board-1280:left-fade-follows-content', withPanel.fade.left === withPanel.cards.some((n: any) => n.left < -.5), withPanel.fade);
    await shot('page', 'board-1280-panel-open');
    // Fit and Help by measurement at 390, 375 and 320 CSS px in every language, with the longest Russian
    // and Chinese count strings (the 980-task plan). Screenshots alone are not acceptance.
    const helpMatrix = async () => {
      const helpFacts = (surface: string) => guest(surface, `
        const lines=n=>{if(!n)return 0;const r=d.createRange();r.selectNodeContents(n);return new Set([...r.getClientRects()].filter(x=>x.width>0).map(x=>Math.round(x.top))).size};
        const bar=d.querySelector('[data-testid="map-toolbar"]'),br=bar.getBoundingClientRect(),
          controls=[...bar.querySelectorAll('.ap-map-tool,.ap-map-help-trigger')].filter(n=>n.getClientRects().length).map(n=>{const r=n.getBoundingClientRect();return {id:n.dataset.testid,left:r.left,right:r.right,top:r.top,width:r.width,height:r.height}});
        const body=d.querySelector('.ap-map-help-body'),bb=body?.getBoundingClientRect();
        return {toolbar:{left:br.left,right:br.right,controls,overflow:d.documentElement.scrollWidth>w.innerWidth},
          help:body?{keys:lines(body.querySelector('.ap-map-keys')),touch:lines(body.querySelector('[data-testid="map-touch-help"]')),arrow:lines(body.querySelector('[data-testid="map-arrow-key"]')),
            width:bb.width,font:w.getComputedStyle(body.querySelector(".ap-map-keys")).fontSize,scroll:body.scrollHeight>body.clientHeight,inside:bb.left>=0&&bb.right<=w.innerWidth,text:body.innerText}:null,
          fit:d.querySelector('[data-testid="map-fit-all"]')?.getAttribute('aria-label')}`);
      const rows: unknown[] = [];
      for (const locale of ['en', 'ru', 'zh-CN']) for (const [width, coarse] of [[320, false], [375, true], [390, false], [390, true]] as const) for (const plan of locale === 'en' ? ['P-frame'] : ['P-frame', 'P-opening-980']) {
        await load('panel', width, coarse, locale, 'dark', plan, plan === 'P-frame' ? 'Refresh the studio website' : 'Opening 980');
        await guest('panel', `d.querySelector('[data-testid="map-help-trigger"]').click();return true`);
        await wait('panel', `d.querySelector('[data-testid="map-help"]').open`);
        await settle();
        const h = await helpFacts('panel');
        const tag = `help:${locale}:${width}${coarse ? '-coarse' : ''}:${plan === 'P-frame' ? 'studio' : '980'}`;
        rows.push({ tag, ...h });
        const xs = h.toolbar.controls as { left: number; right: number; top: number; width: number; height: number }[];
        fcheck(`${tag}:toolbar-one-row-no-overlap`, xs.length === 6 && xs.every((x, n) => Math.abs(x.top - xs[0].top) < 6 && x.left >= h.toolbar.left - .5 && x.right <= h.toolbar.right + .5 && (!n || x.left >= xs[n - 1].right - .5) && (!coarse || x.width >= 44 && x.height >= 44)) && !h.toolbar.overflow, h.toolbar);
        fcheck(`${tag}:fit-name-full`, !!h.fit && (plan !== 'P-frame' ? /980/.test(h.fit) : h.fit === FIT_NAME[locale]), h.fit);
        // The 320 px rail is narrower than the 390 px requirement: line limits are asserted from 375 px, and every width
        // keeps the panel inside the window without its own scrollbar.
        const roomy = width >= 375;
        fcheck(`${tag}:keys-on-one-line`, !roomy || h.help.keys === 1, h.help);
        fcheck(`${tag}:arrow-meanings-at-most-two-lines`, h.help.arrow >= 1 && (!roomy || h.help.arrow <= 2), h.help);
        fcheck(`${tag}:one-touch-line-on-coarse`, coarse ? h.help.touch >= 1 && (!roomy || h.help.touch === 1) : h.help.touch === 0, h.help);
        fcheck(`${tag}:no-internal-scrollbar`, !h.help.scroll && h.help.inside, h.help);
        fcheck(`${tag}:legend-meaning-kept`, ({ en: /not progress made/, ru: /а не прогресс/, 'zh-CN': /不代表实际进度/ } as Record<string, RegExp>)[locale].test(h.help.text), h.help.text);
      }
      writeFileSync(join(frameOut, `${frameLabel}-help.json`), JSON.stringify(rows, null, 1));
    };
    await helpMatrix();
    // Leave the shell as the other sections of this driver expect it.
    await c.send('Emulation.setTouchEmulationEnabled', { enabled: false });
    await c.send('Emulation.clearDeviceMetricsOverride');
    await evaluate(`qa.locale='en';qa.theme('light');qa.railPreferences={};true`);
    writeFileSync(join(frameOut, `${frameLabel}-results.json`), JSON.stringify(frameResults, null, 2));
    const bad = frameResults.filter(r => !r.pass);
    console.log(JSON.stringify({ frame: frameLabel, checks: frameResults.length, failed: bad.map(r => r.id) }));
    for (const r of frameResults) checks.push(r);
  };
  if (!measureOnly) await frameMatrix();
  writeFileSync(join(artifacts, measureOnly ? 'threshold.json' : 'opening.json'), JSON.stringify({ evidence: 'Source guests, real disposable service, Chromium; not native host or physical phone', threshold: 0.8, readable: { full: 0.85, compact: 1 }, measurements, checks, passed: true }, null, 2) + '\n');
  console.log(JSON.stringify({ passed: true, measurements: measurements.length }));
} finally {
  await browser?.stop(); await fx?.stop(); assets.dispose(); rmSync(scratch, { recursive: true, force: true });
}
