// Synthetic-host rail controls regression; never a native-host or physical-phone claim.
// Usage: node --experimental-strip-types tests/browser/dependency-map-controls-qa.ts
//   --chromium <binary> --artifacts <directory> [--capture-before]
// --capture-before records the old UI without treating it as passing the new contract.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { javascriptLiteral as js } from '../../shared/javascript-literal.ts';
import type { BlockerItemInput } from '../../shared/progress.ts';
import { seedArrowPlan } from '../fixtures/dependency-map-arrows.ts';
import { startSearchShell } from './plan-task-search-shell.ts';
import { createGuestAssets } from './source-guests.ts';
import { chromiumPath, launchChromium, openPage } from './phone-cdp.ts';

const arg = (name: string) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined; };
const artifacts = arg('--artifacts'), before = process.argv.includes('--capture-before');
if (!artifacts) throw Error('Pass --artifacts');
mkdirSync(artifacts, { recursive: true });
const assets = createGuestAssets({ source: true }), scratch = mkdtempSync('/tmp/opencode/map-controls-');
for (const surface of ['page', 'panel', 'status']) {
  mkdirSync(join(scratch, 'ui', surface), { recursive: true });
  for (const file of ['index.html', 'main.js']) writeFileSync(join(scratch, 'ui', surface, file), assets.read(`/ui/${surface}/${file}`)!);
}
let fx: Awaited<ReturnType<typeof startSearchShell>> | undefined;
let browser: Awaited<ReturnType<typeof launchChromium>> | undefined;
/**
 * docs/ui/map.md, Height. With a mouse the canvas and the row under it fill the rail, so nothing is left empty under a small
 * plan and nothing of the row is cut off; a short rail keeps 280 px of canvas and scrolls. A touch canvas takes at most
 * 56% of the frame or 480 px.
 */
const checks: { id: string; pass: boolean; facts?: unknown }[] = [];
const check = (id: string, pass: boolean, facts?: unknown) => { checks.push({ id, pass, facts }); if (!pass && !before) throw Error(`${id}: ${JSON.stringify(facts)}`); };
try {
  fx = await startSearchShell(false, false, 'dependency-map-final', false, true, { guestRoot: scratch });
  for (const rows of [2, 4, 100]) seedArrowPlan(fx.reportMap, `P-controls-${rows}`, `Map controls ${rows}`, Array.from({ length: rows }, (_, n) => ({ id: `T${n}`, title: `Task ${n}`, kind: 'task', status: n === 0 ? 'working' : 'pending' })));
  browser = await launchChromium(chromiumPath(arg('--chromium')));
  const c = browser.page;
  await c.send('Runtime.enable'); await c.send('Page.enable');
  await c.send('Emulation.setFocusEmulationEnabled', { enabled: true });
  const evaluate = async <T = any>(expression: string): Promise<T> => {
    const r = await c.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value as T;
  };
  const guest = <T = any>(code: string) => evaluate<T>(`(()=>{const w=frame('panel').contentWindow,d=w.document;${code}})()`);
  const wait = async (condition: string) => {
    if (!await evaluate(`(async()=>{const end=performance.now()+20000;while(performance.now()<end){try{const w=frame('panel').contentWindow,d=w.document;if(${condition})return true}catch{}await new Promise(r=>requestAnimationFrame(r))}return false})()`)) throw Error(`Timeout: ${condition}; ` + await guest(`return JSON.stringify({text:d.body.innerText.slice(0,1200),loaded:qa.loaded,preferences:qa.railPreferences,storage:qa.storage.slice(-8),errors:qa.errors})`));
  };
  const settle = () => guest(`return new Promise(r=>w.requestAnimationFrame(()=>w.requestAnimationFrame(r)))`);
  /** Reload the rail with a stored plan choice and wait until the rail has painted it. The choice repaints as a
   * selection change, which closes a plan picker opened before then. */
  const reloadWithPlan = async (plan: string, locale: string, context = '') => {
    const { sequence, mark } = await evaluate<{ sequence: number; mark: number }>(`(()=>{const mark=qa.preferenceReplies.length;qa.locale=${js(locale)};qa.railPreferences={'rail-plan:M':${js(`source-alpha/${plan}`)}};const sequence=qa.reload('panel');${context}return {sequence,mark}})()`);
    await wait(`qa.loaded.panel===${sequence}&&qa.preferenceReplies.slice(${mark}).some(r=>r.frame==='panel'&&r.key==='rail-plan:M'&&r.consumed)`);
    await wait(`d.querySelector('[data-testid="plan-selector"] .oc-sdk-trigger')&&(d.querySelector('[data-testid="plan-${plan}"]')||JSON.parse(d.querySelector('[data-map-identity]')?.dataset.mapIdentity??'[]')[6]===${js(plan)})`);
    await settle();
  };
  const key = async (key: string) => { for (const type of ['keyDown','keyUp']) await c.send('Input.dispatchKeyEvent', { type, key, code: key, windowsVirtualKeyCode: ({Enter:13,Escape:27,Tab:9} as Record<string,number>)[key] ?? 0, ...(type === 'keyDown' && key === 'Enter' ? {text:'\r'} : {}) }); };
  const activate = async (id: string) => { await guest(`d.querySelector('[data-testid="${id}"]').focus();return true`); await key('Enter'); await settle(); };
  const shot = async (name: string) => { const png = await c.send('Page.captureScreenshot', { format:'png' }); writeFileSync(join(artifacts, `${name}.png`), Buffer.from(png.data,'base64')); };
  await openPage(c, `http://127.0.0.1:${fx.port}/`);
  await wait('!!d.body');
  await evaluate(`const n=document.createElement('meta');n.name='viewport';n.content='width=device-width,initial-scale=1';document.head.append(n);document.querySelectorAll('section').forEach(n=>n.style.margin='0');true`);
  for (const [width,height,coarse,rows] of [[390,900,false,2],[390,900,false,4],[600,900,false,100],[390,500,false,100],[390,844,true,100]] as const) {
    await c.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor:1, mobile:coarse });
    await c.send('Emulation.setTouchEmulationEnabled', { enabled:coarse });
    for (const locale of ['en','ru','zh-CN']) {
      await evaluate(`qa.show(['panel'],${width});frame('panel').style.height='${height}px';true`);
      await reloadWithPlan(`P-controls-${rows}`, locale, "qa.context('M');");
      await evaluate(`(()=>{const w=frame('panel').contentWindow,post=w.postMessage;w.postMessage=function(m,o){if(m?.type==='ready')m={...m,payload:{...m.payload,device:{pointer:${js(coarse?'coarse':'fine')}}}};return post.call(w,m,o)};qa.ready('panel');return true})()`);
      await settle();
      await guest(`d.querySelector('[data-testid="plan-selector"] .oc-sdk-trigger').click();return true`);
      await wait(`[...d.querySelectorAll('.oc-sdk-option-label')].some(n=>n.textContent==='Map controls ${rows}')`);
      await guest(`[...d.querySelectorAll('.oc-sdk-option-label')].find(n=>n.textContent==='Map controls ${rows}').closest('[role="option"]').click();return true`);
      await guest(`d.querySelector('[data-testid="plan-view-map"] button').click();return true`);
      await wait(`d.querySelectorAll('.ap-map-card').length===${rows}&&d.querySelector('[data-testid="map-region"]')?.dataset.current==='true'`);
      await settle();
      const name = `${width}-${height}-${coarse?'coarse':'fine'}-${rows}-${locale}`;
      const frame = await guest(`const v=d.querySelector('[data-testid="map-viewport"]').getBoundingClientRect(),b=d.querySelector('[data-testid="rail-footer"]');
        const under=d.querySelector('[data-testid="map-under"]').getBoundingClientRect(),y=w.scrollY;
        return {height:v.height,below:w.innerHeight-under.bottom-y,overflow:d.scrollingElement.scrollHeight-w.innerHeight,footer:!!b,coarse:d.querySelector('[data-testid="map-region"]').dataset.pointer==='coarse'}`);
      check(`${name}:frame`, frame.coarse === coarse && !(height === 500 && frame.footer) &&
        (coarse ? frame.height <= Math.min(480, height * .56) : height === 500 ? frame.height >= 180 && frame.height <= 280 : frame.height > 280 && frame.overflow <= 1 && frame.below >= 0), frame);
      await guest(`d.querySelector('[data-testid="map-toolbar"]').scrollIntoView({block:'start'});return true`); await settle();
      await shot(`${name}-rail`);
      const tools = await guest(`return [...d.querySelectorAll('[data-testid="map-toolbar"] :is(.ap-map-tool,.ap-map-help-trigger)')].filter(n=>n.getClientRects().length).map(n=>{const r=n.getBoundingClientRect();return {id:n.dataset.testid,y:r.y,width:r.width,height:r.height}})`);
      check(`${name}:one-row-targets`, tools.length===6&&tools.every((n:any)=>Math.abs(n.y-tools[0].y)<6&&(!coarse||n.width>=44&&n.height>=44)), tools);
      const current = await guest(`return d.querySelector('[data-testid="map-focus-current"]')?.getAttribute('aria-label')`);
      check(`${name}:translated-current`, current==={en:'Focus current work',ru:'Показать текущую работу','zh-CN':'聚焦当前工作'}[locale as 'en'], current);
      if (current) {
        await activate('map-card-T0');
        await activate('map-fit-all');
        await guest(`w.__moves=[];const n=d.querySelector('[data-testid="map-announcer"]');w.__observer=new MutationObserver(()=>{if(n.textContent)w.__moves.push(n.textContent)});w.__observer.observe(n,{subtree:true,childList:true,characterData:true});w.__selection=d.querySelector('[data-testid="map-inspector"]').dataset.selected;return true`);
        await activate('map-focus-current');
        await wait('w.__moves.length>0');
        check(`${name}:current-preserves-reading`, await guest(`return w.__moves.length===1&&d.activeElement?.dataset.testid==='map-focus-current'&&d.querySelector('[data-testid="map-inspector"]').dataset.selected===w.__selection&&!d.querySelector('[data-testid="map-filter-line"]')`));
      }
      await activate('map-help-trigger');
      await wait(`d.querySelector('[data-testid="map-help"]').open`);
      const help = await guest(`const n=d.querySelector('.ap-map-help-body');return {height:n.clientHeight,scroll:n.scrollHeight,text:n.textContent}`);
      check(`${name}:help-no-scroll`, help.scroll<=help.height, help);
      await shot(`${name}-help`);
      await key('Tab');
      check(`${name}:filters-tab`, await guest(`return !!d.activeElement?.closest('[data-testid="map-status"]')`));
      await key('Escape');
      check(`${name}:help-escape`, await guest(`return !d.querySelector('[data-testid="map-help"]').open&&d.activeElement?.dataset.testid==='map-help-trigger'`));
    }
  }
  // With a coarse pointer at 400% the header and Plan view switch must still fit, not
  // borrow space from the document's horizontal scroll or overlap their targets.
  await evaluate(`(()=>{const n=document.querySelector('section[data-frame="panel"]');n.style.width='90px';n.style.zoom='4';frame('panel').style.height='211px';return true})()`);
  await wait(`w.innerWidth===90&&d.querySelector('[data-testid="map-region"]').dataset.pointer==='coarse'`);
  await settle();
  const zoomed = await guest(`const y=w.scrollY;w.scrollTo(10000,y);const scrollX=w.scrollX;w.scrollTo(0,y);
    const button=n=>{const r=n.getBoundingClientRect();return {id:n.dataset.testid??n.closest('[data-testid]')?.dataset.testid,x:r.x,right:r.right,y:r.y,bottom:r.bottom,width:r.width,height:r.height}};
    const header=[...d.querySelectorAll('.ap-rail-chooser button')].filter(n=>n.getClientRects().length).map(button);
    const switchButtons=[...d.querySelectorAll('[data-testid="plan-view"] button')].map(button);
    return {width:d.body.clientWidth,scrollWidth:d.documentElement.scrollWidth,scrollX,header,switchButtons}`);
  const fits = (n: { x: number; right: number; width: number; height: number }) => n.x>=0&&n.right<=zoomed.width&&n.width>=44&&n.height>=44;
  check('400%-coarse:no-document-overflow', zoomed.scrollX===0&&zoomed.scrollWidth<=zoomed.width, zoomed);
  check('400%-coarse:header-and-switch-targets', zoomed.header.length===2&&zoomed.switchButtons.length===3&&[...zoomed.header,...zoomed.switchButtons].every(fits)&&zoomed.switchButtons.every((n: { y: number }, i: number) => i===0||n.y>=zoomed.switchButtons[i-1].bottom), zoomed);
  await guest(`d.querySelector('.ap-rail-chooser').scrollIntoView({block:'start'});return true`); await settle();
  await shot('400%-coarse-rail');

  // These blocked tasks add a Needs you footer. Seed only after the no-bar control cases.
  const editorial: BlockerItemInput[] = [
    { id: 'review', kind: 'task', status: 'blocked', title: 'Review the complete publishing checklist, including sample exports and the notes for the next reviewer',
      blocker: { category: 'review', reason: 'The first sample export is missing the captions. The second copy has the right captions, but the page breaks need another review before the checklist can be signed off.',
        nextAction: 'Prepare a sample with captions and revised page breaks. Send the revised sample to the reviewer and record the result before continuing to publication.' } },
    { id: 'publish', kind: 'task', title: 'Publish the revised sample', dependencies: ['review'] },
    // Enough dependents that the long details still overflow the rail's panel cap at phone widths.
    { id: 'captions', kind: 'task', title: 'Check the captions in every exported sample', dependencies: ['review'] },
    { id: 'breaks', kind: 'task', status: 'working', title: 'Compare the revised page breaks with the print proof', dependencies: ['review'] },
    { id: 'notes', kind: 'task', title: 'Update the notes for the next reviewer', dependencies: ['review'] },
    { id: 'sign-off', kind: 'task', title: 'Record the checklist sign-off', dependencies: ['review'] },
    { id: 'draft', kind: 'task', status: 'done', title: 'Draft the outline' },
  ];
  seedArrowPlan(fx.reportMap, 'P-selected', 'Editorial checklist', editorial);
  const resize = async (width: number, height: number, coarse = false) => {
    await c.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: coarse });
    await c.send('Emulation.setTouchEmulationEnabled', { enabled: coarse });
    await evaluate(`document.querySelector('section[data-frame="panel"]').style.zoom='';qa.show(['panel'],${width});frame('panel').style.height='${height}px';true`);
    await wait(`w.innerWidth===${width}&&w.innerHeight===${height}`);
    await settle();
  };
  const openMap = async (id: string, title: string, tasks: number) => {
    await reloadWithPlan(id, 'en');
    await guest(`d.querySelector('[data-testid="plan-selector"] .oc-sdk-trigger').click()`);
    await wait(`[...d.querySelectorAll('.oc-sdk-option-label')].some(n=>n.textContent===${js(title)})`);
    await guest(`[...d.querySelectorAll('.oc-sdk-option-label')].find(n=>n.textContent===${js(title)}).closest('[role="option"]').click()`);
    await wait(`d.querySelector('[data-testid="plan-view-map"] button')`);
    await guest(`d.querySelector('[data-testid="plan-view-map"] button').click()`);
    await wait(`d.querySelector('[data-testid="map-region"]')?.dataset.current==='true'&&d.querySelectorAll('.ap-map-card').length===${tasks}&&d.querySelector('[data-testid="map-card-review"]')&&d.querySelector('[data-testid="incomplete-counts"]')&&d.querySelector('[data-testid="rail-footer"]')`);
  };
  await evaluate(`document.querySelector('section[data-frame="panel"] > h1').hidden=true;true`);
  await resize(390, 1500);
  await openMap('P-selected', 'Editorial checklist', editorial.length);
  const measure = async () => {
    await guest('w.scrollTo(0,0)');
    await settle();
    return guest(`const box=id=>{const n=d.querySelector('[data-testid="'+id+'"]');if(!n)return null;
      const {top,bottom,height}=n.getBoundingClientRect();return {top,bottom,height,client:n.clientHeight,scroll:n.scrollHeight}};
      const button=d.querySelector('[data-testid="rail-footer"] .ap-footer-entry'),b=button.getBoundingClientRect();
      return {width:w.innerWidth,height:w.innerHeight,coarse:d.querySelector('[data-testid="map-region"]').dataset.pointer==='coarse',
        selected:d.querySelector('[data-testid="map-inspector"]').dataset.selected,viewport:box('map-viewport'),
        inspector:box('map-inspector'),indicator:box('incomplete-counts'),footer:box('rail-footer'),dependents:box('map-dependents'),answer:(n=>n&&(r=>({top:r.top,bottom:r.bottom}))(n.getBoundingClientRect()))(d.querySelector('.ap-map-ask>.ap-reply')),
        footerUsable:button.contains(d.elementFromPoint(b.x+b.width/2,b.y+b.height/2))}`);
  };
  const select = async (task: string) => {
    await activate(`map-card-${task}`);
    await wait(`d.querySelector('[data-testid="map-inspector"]').dataset.selected===${js(task)}`);
  };
  const stacked = (m: Awaited<ReturnType<typeof measure>>) => m.viewport.bottom <= m.inspector.top &&
    m.inspector.bottom <= m.indicator.top && Math.abs(m.footer.bottom - m.height) <= 1 && m.footerUsable;
  await select('review');
  const tall = await measure();
  const captureSelection = async (content: string) => {
    for (const mode of ['dark', 'light']) {
      await evaluate(`qa.theme(${js(mode)});true`);
      await wait(`d.documentElement.dataset.ocTheme===${js(mode)}`);
      await settle();
      await shot(`selected-${content}-${mode}`);
    }
  };
  await captureSelection('long');
  // A task that waits for the person has its answer box in view whatever the length of its request, which scrolls behind it.
  const answerable = (m: Awaited<ReturnType<typeof measure>>) => stacked(m) && m.inspector.bottom <= m.footer.top &&
    m.answer.top >= m.inspector.top + 40 && m.answer.bottom <= m.inspector.bottom && m.inspector.scroll > m.inspector.client && !!m.dependents;
  check('selected-tall:answer-in-view', answerable(tall) && Math.abs(tall.inspector.height - 380) <= 1, tall);
  await select('draft');
  const short = await measure();
  await captureSelection('short');
  check('selected-short:intrinsic-height', stacked(short) && short.inspector.scroll <= short.inspector.client &&
    short.inspector.height < tall.inspector.height && short.viewport.height >= tall.viewport.height && short.viewport.height - tall.viewport.height <= 110 &&
    Math.abs(short.footer.top - tall.footer.top) <= 1, short);
  await select('review');
  await resize(390, 1250);
  const compact = await measure();
  check('selected-resize:canvas-gives-way-first', answerable(compact) && compact.selected === 'review' &&
    compact.viewport.height < tall.viewport.height, compact);
  await resize(390, 560);
  const shrunk = await measure();
  const reached = await guest(`const get=id=>d.querySelector('[data-testid="'+id+'"]'),i=get('map-inspector'),u=get('map-dependents');
    i.scrollTop=i.scrollHeight;w.scrollTo(0,d.scrollingElement.scrollHeight);
    return {scrolled:i.scrollTop>0,dependents:!!u&&u.getBoundingClientRect().bottom<=i.getBoundingClientRect().bottom,
      indicator:get('incomplete-counts').getBoundingClientRect().bottom<=get('rail-footer').getBoundingClientRect().top,
      srText:[...i.querySelectorAll('.ap-sr')].map(n=>({inside:!!n.offsetParent&&i.contains(n.offsetParent)}))}`);
  // The page's scroll height must not depend on the panel's screen-reader-only words.
  const pageHeight = await guest(`const sr=[...d.querySelector('[data-testid="map-inspector"]').querySelectorAll('.ap-sr')],h=()=>d.scrollingElement.scrollHeight;
    const shown=h();sr.forEach(n=>n.style.display='none');const hidden=h();sr.forEach(n=>n.style.display='');return {shown,hidden,restored:h()}`);
  check('selected-short-rail:overflow-reachable', stacked(shrunk) && shrunk.selected === 'review' &&
    shrunk.inspector.scroll > shrunk.inspector.client && shrunk.inspector.height === 190 &&
    reached.scrolled && reached.dependents && reached.indicator, { ...shrunk, reached });
  // Screen-reader-only words inside the scrolling panel are laid out within it, so they can't
  // stretch the rail page below its footer.
  check('selected-short-rail:hidden-words-stay-in-panel', reached.srText.length > 0 && reached.srText.every((n: { inside: boolean }) => n.inside) &&
    pageHeight.shown === pageHeight.hidden && pageHeight.restored === pageHeight.shown, { reached, pageHeight });
  const scrollBefore = await guest(`w.__scrollInspector=d.querySelector('[data-testid="map-inspector"]');return w.__scrollInspector.scrollTop`);
  // Resize just enough to replace the inspector, without changing its content or available cap.
  await resize(390, 561);
  await wait(`w.__scrollInspector!==d.querySelector('[data-testid="map-inspector"]')&&d.querySelector('[data-testid="map-inspector"]')?.dataset.selected==='review'&&d.querySelector('[data-testid="map-region"]').dataset.current==='true'`);
  const scrollAfter = await guest(`return d.querySelector('[data-testid="map-inspector"]').scrollTop`);
  check('selected-repaint:keeps-deep-scroll', scrollBefore > 100 && Math.abs(scrollAfter - scrollBefore) <= 1, { scrollBefore, scrollAfter });
  // Resume the same reading, holding the new graph pin so the shorter, stale
  // inspector has time to paint before the "Ready after this" dependent lines return.
  const inspector = `d.querySelector('[data-testid="map-inspector"]')`;
  const selectedReview = `${inspector}?.dataset.selected==='review'`;
  const readyDependent = `d.querySelector('[data-testid="map-dependents"] li[data-unlocks]')`;
  const repin = async (scrollWhileStale?: 'top' | 'bottom') => {
    await evaluate(`qa.visibility('panel',false);qa.holds.push({tag:'rail-details-repin',path:'/v1/plan-graph',frame:'panel'});true`);
    await settle();
    await evaluate(`qa.visibility('panel',true);true`);
    await wait(`qa.held.some(h=>h.tag==='rail-details-repin'&&h.ready)&&${selectedReview}&&d.querySelector('[data-testid="map-region"]')?.dataset.current==='false'&&!${readyDependent}`);
    const staleTop = await guest<number>(`return ${inspector}.scrollTop`);
    const beforeRelease = await guest<number>(`const n=${inspector};${scrollWhileStale ? `n.scrollTop=${scrollWhileStale === 'top' ? '0' : 'n.scrollHeight'};` : ''}return n.scrollTop`);
    await evaluate(`qa.release('rail-details-repin')`);
    await wait(`${selectedReview}&&d.querySelector('[data-testid="map-region"]')?.dataset.current==='true'&&${readyDependent}`);
    await settle();
    return { staleTop, beforeRelease, restored: await guest<number>(`return ${inspector}.scrollTop`) };
  };
  const untouched = await repin();
  check('selected-repin:stale-details-clamp', untouched.staleTop < scrollAfter - 1, { scrollAfter, ...untouched });
  check('selected-repin:restores-deep-scroll', Math.abs(untouched.restored - scrollAfter) <= 1, { scrollAfter, ...untouched });
  await guest('w.scrollTo(0,d.scrollingElement.scrollHeight)');
  await captureSelection('after-repin');
  const moved = await repin('top');
  check('selected-repin:keeps-manual-scroll', moved.staleTop > 1 && moved.restored <= 1, moved);
  await guest(`${inspector}.scrollTop=20`);
  const bottom = await repin('bottom');
  check('selected-repin:keeps-manual-scroll-to-bottom',
    bottom.beforeRelease > bottom.staleTop + 1 && Math.abs(bottom.restored - bottom.beforeRelease) <= 1, bottom);
  await resize(390, 1500);
  const grown = await measure();
  check('selected-resize:space-restored', grown.selected === 'review' && answerable(grown) &&
    grown.inspector.height === tall.inspector.height && Math.abs(grown.viewport.height - tall.viewport.height) <= 1, grown);
  // A press gives a card at the edge the focus, but nothing moves until the click chooses it.
  const mouse = (type: string, at: { x: number; y: number }, down = type !== 'mouseMoved') => c.send('Input.dispatchMouseEvent', { type, ...at, ...(down ? { button: 'left', clickCount: 1 } : {}) });
  const cardAt = (id: string) => guest(`const f=w.frameElement.getBoundingClientRect(),r=d.querySelector('[data-testid="map-card-${id}"]').getBoundingClientRect(),v=d.querySelector('[data-testid="map-viewport"]').getBoundingClientRect();
    return {left:r.left-v.left,right:v.right-r.right,x:f.x+Math.max(r.left,v.left)+18,y:f.y+(Math.max(r.top,v.top)+Math.min(r.bottom,v.bottom))/2,selected:d.querySelector('[data-testid="map-inspector"]')?.dataset.selected}`);
  await select('draft');
  const canvas = await guest(`const f=w.frameElement.getBoundingClientRect(),r=d.querySelector('[data-testid="map-viewport"]').getBoundingClientRect();return {x:f.x+r.x+r.width/2,y:f.y+r.y+12}`), start = await cardAt('review');
  await c.send('Input.dispatchMouseEvent', { type: 'mouseWheel', ...canvas, deltaX: start.left + 60, deltaY: 0 }); await settle();
  const cut = await cardAt('review');
  await mouse('mouseMoved', cut); await mouse('mousePressed', cut); await settle();
  const held = await cardAt('review');
  await mouse('mouseReleased', cut); await settle();
  const whole = await cardAt('review');
  check('press:cut-off-card-stays-under-the-pointer', cut.left < -20 && Math.abs(held.left - cut.left) < 1 && held.selected === 'draft', { cut, held });
  check('press:its-click-chooses-it-and-shows-it-whole', whole.selected === 'review' && whole.left >= 7, whole);
  const fade = (id: string) => guest(`return w.getComputedStyle(d.querySelector('[data-testid="map-inspector"][data-selected="${id}"]'),'::after').content`);
  const withAnswer = await fade('review'); await select('draft');
  check('details:fade-where-they-go-on', withAnswer === 'none' && await fade('draft') === '""', withAnswer);
  // A box beside its request leaves that text an edge of its own: the fade is there, behind the box.
  await resize(620, 900); await select('review');
  const beside = await guest(`const i=d.querySelector('[data-testid="map-inspector"]'),b=i.querySelector('.ap-map-ask>.ap-reply'),f=i.querySelector('.ap-map-ask>.ap-map-facts'),a=w.getComputedStyle(i,'::after');return {beside:b.getBoundingClientRect().left>=f.getBoundingClientRect().right,fade:a.content,under:Number(a.zIndex)<Number(w.getComputedStyle(b).zIndex)}`);
  check('details:fade-behind-an-answer-box-beside-the-request', beside.beside && beside.fade === '""' && beside.under, beside);
  // In a low frame the answer box of a chosen card is brought into the page.
  await resize(306, 600); await select('draft'); await guest('w.scrollTo(0,0)'); await settle();
  await activate('map-focus-current');
  const low = await cardAt('review'); await mouse('mouseMoved', low); await mouse('mousePressed', low); await mouse('mouseReleased', low); await settle();
  await wait(`d.querySelector('[data-testid="map-inspector"]').dataset.selected==='review'`); await settle();
  const answer = await guest(`const box=n=>{const r=n.getBoundingClientRect();return {top:r.top,bottom:r.bottom}};return {answer:box(d.querySelector('.ap-map-ask>.ap-reply')),details:box(d.querySelector('[data-testid="map-inspector"]')),footer:box(d.querySelector('[data-testid="rail-footer"]')),scroll:w.scrollY}`);
  check('low-frame:answer-box-of-a-chosen-card-in-view', answer.answer.top >= 0 && answer.answer.bottom <= answer.footer.top && answer.answer.top >= answer.details.top && answer.answer.bottom <= answer.details.bottom, answer);
  await shot('low-frame-chosen');
  for (const [width, height] of [[320, 520], [844, 390]]) {
    await resize(width, height, true);
    await evaluate(`(()=>{const w=frame('panel').contentWindow;w.__beforePhonePost??=w.postMessage;w.postMessage=function(m,o){if(m?.type==='ready')m={...m,payload:{...m.payload,device:{formFactor:'phone',pointer:'coarse'}}};return w.__beforePhonePost.call(w,m,o)};qa.ready('panel');return true})()`);
    await wait(`d.documentElement.dataset.deviceFormFactor==='phone'&&d.querySelector('[data-testid="map-region"]')?.dataset.pointer==='coarse'`);
    const phone = await measure();
    check(`selected-phone-${width}x${height}:unchanged-stack`, phone.selected === 'review' && phone.coarse &&
      stacked(phone) && phone.viewport.height <= Math.min(480, height * .56) && phone.inspector.height === (width < 760 ? 340 : 226) && phone.inspector.scroll > phone.inspector.client, phone);
  }
  seedArrowPlan(fx.reportMap, 'P-selected-large', 'Editorial checklist — 100 tasks', [
    ...editorial, ...Array.from({ length: 100 - editorial.length }, (_, n) => ({ id: `sample-${n}`, kind: 'task' as const, title: `Check sample ${n + 1}` })),
  ]);
  await resize(390, 1080);
  await openMap('P-selected-large', 'Editorial checklist — 100 tasks', 100);
  await select('review');
  const large = await measure();
  check('selected-large-plan:retains-default-room', answerable(large) && large.viewport.height >= 280 &&
    Math.abs(large.inspector.height - 1080 * .29) <= 1, large);
  await guest('w.scrollTo(0,d.scrollingElement.scrollHeight)');
  await settle();
  await captureSelection('large-plan');
  check('console', browser.page.errors.length===0, browser.page.errors);
  writeFileSync(join(artifacts,'controls.json'), JSON.stringify({ evidence:'Synthetic host, source guests, disposable service; not physical phone or native host', before, checks },null,2));
  console.log(JSON.stringify({ before, checks:checks.length, failed:checks.filter(c=>!c.pass).length }));
} finally {
  await browser?.stop(); await fx?.stop(); assets.dispose(); rmSync(scratch,{recursive:true,force:true});
}
