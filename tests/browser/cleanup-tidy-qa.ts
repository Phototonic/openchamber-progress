// Synthetic SDK host, real disposable cleanup service; no native-host/physical-phone claim.
// Usage: node --experimental-strip-types tests/browser/cleanup-tidy-qa.ts --source [--bar-only] --chromium <binary> --artifacts <dir>
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { javascriptLiteral as js } from '../../shared/javascript-literal.ts';
import { launchCleanupService } from '../fixtures/cleanup-service.ts';
import { startLanguageFixture } from './interface-language-fixture.ts';
import { chromiumPath, launchChromium } from './phone-cdp.ts';
import { selectionCopy, tidyCopy } from '../../ui/shared/cleanup.ts';

const arg = (name: string) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined; };
const artifacts = arg('--artifacts');
if (!artifacts) throw Error('Pass --artifacts <dir>');
mkdirSync(artifacts, { recursive: true });
const checks: string[] = [];
const barOnly = process.argv.includes('--bar-only');
const barMetrics: object[] = [];
const check = (name: string, pass: boolean) => { if (!pass) throw Error(name); checks.push(name); };
let browser: Awaited<ReturnType<typeof launchChromium>> | undefined;
let fixture: Awaited<ReturnType<typeof startLanguageFixture>> | undefined;
const service = await launchCleanupService(false, false);
let failure: string | null = null;
let old = false;
let oldHealthReads = 0;
let run500Ms: number | null = null;
try {
  // A separate finished-only session lets the board's actual filter prove it never widens.
  const actor = { ...service.actor, sessionId: 'F' };
  service.store.apply({ op: 'start', plan: 'P-filtered', rev: 0, oid: 'filter-start', title: 'Filtered finished plan', items: [{ id: 'A', title: 'Done', kind: 'task', status: 'done' }] }, actor);
  service.store.apply({ op: 'finish', plan: 'P-filtered', rev: 1, oid: 'filter-finish', outcome: 'finished' }, actor);
  fixture = await startLanguageFixture({ source: process.argv.includes('--source'), service: async q => {
    if (q.path === '/v1/extension-update' || q.path === '/v1/setup') return { status: 404, body: '{"error":"not-found"}' };
    const query = new URLSearchParams(q.query ?? {}).toString();
    const reply = await service.request(q.path + (query ? '?' + query : ''), q.body ? JSON.parse(q.body) : undefined);
    let body = await reply.text();
    if (old && q.path === '/health') { oldHealthReads++; const h = JSON.parse(body); delete h.planCleanup; body = JSON.stringify(h); }
    return { status: reply.status, body };
  } });
  browser = await launchChromium(chromiumPath(arg('--chromium')));
  const c = browser.page;
  await c.send('Runtime.enable'); await c.send('Page.enable');
  await c.send('Emulation.setFocusEmulationEnabled', { enabled: true });
  const evaluate = async <T = any>(expression: string): Promise<T> => {
    const r = await c.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value as T;
  };
  const guest = <T = any>(s: string, code: string) => evaluate<T>(`(()=>{const w=frame(${js(s)}).contentWindow,d=w.document;${code}})()`);
  const wait = async (s: string, condition: string, timeout = 12000) => {
    const ok = await evaluate(`(async()=>{const end=performance.now()+${timeout};while(performance.now()<end){try{const w=frame(${js(s)}).contentWindow,d=w.document;if(${condition})return true}catch{}await new Promise(r=>requestAnimationFrame(r))}return false})()`);
    if (!ok) throw Error(`Timeout ${s}: ${condition}; ` + await guest(s, 'return d.body.innerText.slice(0,700)'));
  };
  let width = 390;
  const key = async (key: string) => {
    const codes: Record<string, number> = { Tab: 9, Enter: 13, Escape: 27, Home: 36, ArrowDown: 40 };
    const data = { key, code: key, windowsVirtualKeyCode: codes[key] ?? 0 };
    await c.send('Input.dispatchKeyEvent', { type: 'keyDown', ...data, ...(key === 'Enter' ? { text: '\r' } : {}) });
    await c.send('Input.dispatchKeyEvent', { type: 'keyUp', ...data });
  };
  const click = async (s: string, selector: string) => {
    await wait(s, `!!d.querySelector(${js(selector)})`);
    await guest(s, `d.querySelector(${js(selector)})?.scrollIntoView({block:'center'});return new Promise(r=>w.requestAnimationFrame(()=>w.requestAnimationFrame(r)))`);
    const [x, y] = await guest<[number, number]>(s, `const n=d.querySelector(${js(selector)});if(!n)throw Error('Missing control '+${js(selector)});const r=n.getBoundingClientRect(),o=w.frameElement.getBoundingClientRect();return [o.x+r.x+r.width/2,o.y+r.y+r.height/2]`);
    if (width <= 390) {
      await c.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, radiusX: 2, radiusY: 2, force: 1, id: 1 }] });
      await c.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } else for (const type of ['mousePressed', 'mouseReleased']) await c.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
  };
  const posts = () => evaluate<number>(`qa.requests.filter(q=>q.method==='POST').length`);
  // The fixture clock owns both polls and SDK RPC deadlines. Tick only after
  // replies have been delivered, never turn an in-flight RPC into a fake timeout.
  const refresh = async (surface?: string) => {
    await evaluate(`new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))`);
    await wait('page', `qa.requests.length===qa.responses.length`);
    await evaluate(`new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))`);
    await evaluate(`qa.tick(${surface ? js(surface) : ''});true`);
    await wait('page', `qa.requests.length===qa.responses.length`);
    await evaluate(`new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))`);
  };
  const state = (id: string) => {
    const p = service.store.get('source-fixture', id)!;
    return { lifecycle: p.lifecycle, revision: p.revision, counts: service.store.detail('source-fixture', id).plan.counts, history: service.store.history('source-fixture', id).data };
  };
  const before = state('P-done'), cancelled = state('P-cancelled');
  const trigger = '[data-testid="plans-trigger"]';
  /** Tidy starts from the Plans menu: open it, then choose the entry. */
  const open = async (s: string) => {
    await wait(s, `!!d.querySelector(${js(trigger)})`);
    await click(s, trigger);
    await wait(s, `!!d.querySelector('[data-testid="tidy-open"]') && !d.querySelector('[data-testid="plans-popup"]').hidden`);
    await click(s, '[data-testid="tidy-open"]');
    await wait(s, `!!d.querySelector('[data-testid="tidy-confirm"]') && !!d.activeElement?.closest('[data-testid="tidy-cancel"]')`);
  };
  /** The same from the keyboard, with focus on the trigger: open the menu, step to Tidy, choose it. */
  const openByKeyboard = async (s: string) => {
    await key('Enter'); await key('ArrowDown'); await key('Enter');
    await wait(s, `!!d.querySelector('[data-testid="tidy-confirm"]') && !!d.activeElement?.closest('[data-testid="tidy-cancel"]')`);
  };
  /** The Plans menu on the board, measured where it matters: target size, containment, entry names, the narrow header row. */
  const menuChecks = async (s: string, id: string, locale: string) => {
    const t = tidyCopy(locale);
    const row = '.ap-plan-list-head';
    const header = await guest<{ trigger: boolean; sameRow: boolean | null; countHeading: string; chooserName: string; chooserTitle: string; doneVisible: boolean; trigH: number; trigW: number; fits: boolean }>(s, `const h=d.querySelector(${js(row)}),tr=d.querySelector(${js(trigger)}),p=d.querySelector('.ap-board-picker .oc-sdk-trigger'),count=d.querySelector('.ap-list-count');const r=n=>n?.getBoundingClientRect();const hr=r(h),tb=r(tr),pb=r(p);return {trigger:!!tr&&!!h&&h.contains(tr),sameRow:p&&tb&&pb&&pb.width>0?Math.abs((pb.top+pb.height/2)-(tb.top+tb.height/2))<tb.height/2:null,countHeading:count?.textContent??'',chooserName:p?.getAttribute('aria-label')??'',chooserTitle:d.querySelector('.ap-detail h2, [data-testid="plan-title"]')?.textContent??'',doneVisible:false,trigH:tb?.height??0,trigW:tb?.width??0,fits:!!hr&&!!tb&&tb.right<=hr.right+1&&tb.left>=hr.left-1}`);
    check(id + '-plans-trigger-in-header-row', header.trigger && header.fits);
    if (header.sameRow !== null) {
      check(id + '-chooser-shares-plans-row', header.sameRow);
      check(id + '-chooser-name-is-title-and-active-count', header.countHeading.length > 0 && header.chooserName.includes(header.countHeading) && !/\d+\s*(of|из|\/)\s*\d+/u.test(header.chooserName) && !/第\s*\d+/u.test(header.chooserName));
    }
    if (width <= 390) check(id + '-plans-trigger-touch-target', header.trigH >= 44 && header.trigW >= 44);
    await click(s, trigger);
    await wait(s, `!d.querySelector('[data-testid="plans-popup"]').hidden`);
    const m = await guest<{ labels: Record<string, string | null>; minH: number; inside: boolean; widest: number; vw: number; scrolls: boolean }>(s, `const pop=d.querySelector('[data-testid="plans-popup"]'),rows=[...pop.querySelectorAll('[role="menuitem"],[role="menuitemcheckbox"]')],pr=pop.getBoundingClientRect(),vw=d.documentElement.clientWidth,vh=w.innerHeight;const label=id=>d.querySelector('[data-testid="'+id+'"]')?.textContent?.trim()??null;return {labels:{select:label('plans-select'),tidy:label('tidy-open'),insights:label('board-insights')},minH:Math.min(...rows.map(n=>n.getBoundingClientRect().height)),inside:pr.left>=-1&&pr.right<=vw+1&&pr.top>=-1&&pr.bottom<=vh+1,widest:Math.max(...rows.map(n=>n.scrollWidth-n.clientWidth)),vw,scrolls:d.documentElement.scrollWidth>d.documentElement.clientWidth}`);
    check(id + '-menu-entry-names', m.labels.select === selectionCopy(locale).select && m.labels.tidy === t.archiveClosed);
    check(id + '-menu-inside-viewport', m.inside && !m.scrolls);
    check(id + '-menu-labels-fit', m.widest <= 1);
    if (width <= 390) check(id + '-menu-rows-touch-target', m.minH >= 44);
    await key('Escape');
    await wait(s, `d.activeElement===d.querySelector(${js(trigger)}) && d.querySelector('[data-testid="plans-popup"]').hidden`);
    // Select plans keeps Done visible and reachable the whole time the mode is on.
    await click(s, trigger);
    await wait(s, `!d.querySelector('[data-testid="plans-popup"]').hidden`);
    await click(s, '[data-testid="plans-select"]');
    await wait(s, `!!d.querySelector('[data-testid="selection-mode"]')`);
    const done = await guest<{ visible: boolean; h: number }>(s, `const b=d.querySelector('[data-testid="selection-mode"] button')??d.querySelector('[data-testid="selection-mode"]'),r=b.getBoundingClientRect(),vw=d.documentElement.clientWidth;return {visible:r.width>0&&r.height>0&&r.left>=-1&&r.right<=vw+1,h:r.height}`);
    check(id + '-done-visible-while-selecting', done.visible && (width > 390 || done.h >= 44));
    await click(s, '[data-testid="selection-mode"]');
    await wait(s, `!d.querySelector('[data-testid="selection-mode"]')`);
  };
  const shot = async (name: string) => {
    const png = await c.send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width, height: 844, scale: 1 } });
    writeFileSync(join(artifacts, `${name}.png`), Buffer.from(png.data, 'base64'));
  };
  await c.send('Page.navigate', { url: `http://127.0.0.1:${fixture.port}/` });
  await evaluate(`document.querySelector('#outside').hidden=true;document.querySelectorAll('section').forEach(n=>n.style.margin='0');qa.context('M');true`);
  await wait('panel', `!!d.querySelector('[data-testid="surface-header"]')`);
  for (const size of [390, 375, 320, 1280]) for (const locale of ['en', 'ru', 'zh-CN']) for (const mode of ['light', 'dark']) for (const s of ['page']) {
    width = size;
    await c.send('Emulation.setDeviceMetricsOverride', { width, height: 844, deviceScaleFactor: 1, mobile: width <= 390 });
    await c.send('Emulation.setTouchEmulationEnabled', { enabled: width <= 390 });
    const id = `${s}-${width}-${locale}-${mode}`, t = tidyCopy(locale);
    await evaluate(`qa.show(${js(s)},${width});qa.seed(undefined);qa.ready(${js(s)},{locale:${js(locale)}});true`);
    const theme = { mode, tokens: mode === 'dark' ? { background: '#191b20', elevated: '#24272e', foreground: '#e6e8ee', muted: '#a4a9b4', border: '#414650', hover: '#343944', focus: '#90b8ff', primary: '#83aff7', font: 'system-ui, sans-serif' } : { background: '#fafafa', elevated: '#ffffff', foreground: '#202124', muted: '#64676e', border: '#dedfe3', hover: '#f0f1f3', focus: '#376bc4', primary: '#316ac3', font: 'system-ui, sans-serif' } };
    await evaluate(`frame(${js(s)}).contentWindow.postMessage({channel:'openchamber.sdk',v:1,type:'ready',payload:{...qa.ctx,surface:${js(s)},settings:{},item:null,theme:${js(theme)}}},location.origin);true`);
    await wait(s, `d.documentElement.lang===${js(locale)}`);
    const count = await posts();
    const metrics = await guest<{ placeholder: string; fits: boolean; inputWidth: number; name: string }>(s, `const input=d.querySelector('[data-testid="search-query"] input'),style=w.getComputedStyle(input),canvas=d.createElement('canvas'),ctx=canvas.getContext('2d');ctx.font=style.font;const inputWidth=input.getBoundingClientRect().width,textWidth=ctx.measureText(input.placeholder).width,contentWidth=inputWidth-parseFloat(style.borderLeftWidth)-parseFloat(style.borderRightWidth)-parseFloat(style.paddingLeft)-parseFloat(style.paddingRight);return {placeholder:input.placeholder,fits:textWidth<=contentWidth,textWidth,contentWidth,inputWidth,name:input.getAttribute('aria-label')??input.labels?.[0]?.textContent}`);
    barMetrics.push({ width, locale, mode, ...metrics });
    check(id + '-placeholder-fits', metrics.fits);
    check(id + '-search-name', metrics.name === (({ en: 'Search plans and tasks', ru: 'Поиск планов и задач', 'zh-CN': '搜索计划和任务' } as Record<string, string>)[locale]));
    check(id + '-bar-reflow', await guest(s, 'return d.documentElement.scrollWidth<=d.documentElement.clientWidth'));
    await shot(id + '-bar');
    if (barOnly) continue;
    await menuChecks(s, id, locale);
    await open(s);
    const targetCount = 6;
    check(id + '-label', await guest(s, `return d.querySelector('#tidy-heading').textContent===${js(t.heading(targetCount))}&&d.querySelector('[data-testid="tidy-confirm-archive"] button').textContent===${js(t.confirm(targetCount))}`));
    check(id + '-one-line-no-titles', await guest(s, `return d.querySelectorAll('[data-testid="tidy-confirm"] p').length===1 && !d.querySelector('[data-testid="tidy-confirm"] li') && !d.querySelector('[data-testid="tidy-confirm"]').textContent.includes('P-failed')`));
    check(id + '-reflow', await guest(s, 'return d.documentElement.scrollWidth<=d.documentElement.clientWidth'));
    await shot(id + '-confirm');
    await key('Enter');
    await wait(s, `!d.querySelector('[data-testid="tidy-confirm"]') && d.activeElement===d.querySelector(${js(trigger)}) && d.querySelector(${js(trigger)}).getAttribute('aria-expanded')==='false'`);
    check(id + '-cancel-returns-to-plans-menu', true);
    check(id + '-cancel-sends-nothing', await posts() === count);
    await open(s); await key('Escape');
    await wait(s, `!d.querySelector('[data-testid="tidy-confirm"]') && d.activeElement===d.querySelector(${js(trigger)})`);
    // From the Plans menu trigger after Escape: open Tidy, archive and Undo using only the keyboard.
    await openByKeyboard(s);
    await guest(s, `w.__tidyObserver?.disconnect();w.__tidyAnnouncements=[];const live=d.querySelector('[data-testid="tidy-result"]');w.__tidyObserver=new w.MutationObserver(()=>{w.__tidyAnnouncements.push(live.textContent)});w.__tidyObserver.observe(live,{childList:true,characterData:true,subtree:true});return true`);
    // Cancel → Tab → Archive → Enter: genuine keyboard activation, no default submission.
    await key('Tab'); await key('Enter');
    await wait(s, `!!d.querySelector('[data-testid="tidy-undo"] button') && !d.querySelector('[data-testid="tidy-confirm"]')`);
    const resultText = await guest<string>(s, `return d.querySelector('[data-testid="tidy-result"]').textContent`);
    check(id + '-result', targetCount > 0 && resultText === t.result(targetCount, targetCount, false));
    check(id + '-announced-once', await guest(s, `return JSON.stringify(w.__tidyAnnouncements)===JSON.stringify(${js([t.progress(0, targetCount, 'archive'), t.result(targetCount, targetCount, 'archive')])})`));
    check(id + '-history', JSON.stringify(state('P-done')) === JSON.stringify(before) && JSON.stringify(state('P-cancelled')) === JSON.stringify(cancelled));
    check(id + '-failed-archived', service.store.detail('source-fixture', 'P-failed').plan.cleanup?.state === 'archived');
    // AX names/roles are checked against the actual browser tree, not a string-only DOM model.
    const tree = await c.send('Page.getFrameTree');
    const frameId = tree.frameTree.childFrames.find((f: any) => f.frame.url.includes(`/ui/${s}/`)).frame.id;
    const ax = await c.send('Accessibility.getFullAXTree', { frameId });
    check(id + '-undo-accessible', ax.nodes.some((n: any) => n.role?.value === 'button' && n.name?.value === t.undo));
    check(id + '-result-status', await guest(s, `return d.querySelector('[data-testid="tidy-result"]').getAttribute('role')==='status'`));
    await shot(id + '-result');
    await wait(s, `d.activeElement===d.querySelector(${js(trigger)})`);
    // Undo follows the library's header row, whose Plans menu holds Select plans and Tidy.
    await key('Tab');
    check(id + '-keyboard-order-undo', await guest(s, `return !!d.activeElement?.closest('[data-testid="tidy-undo"]')`));
    await key('Enter');
    await wait(s, `d.querySelector('[data-testid="tidy-result"]')?.textContent===${js(t.result(targetCount, targetCount, true))}`);
    check(id + '-restored', service.store.detail('source-fixture', 'P-done').plan.cleanup?.state === 'visible' && JSON.stringify(state('P-done')) === JSON.stringify(before));
    await refresh(s);
    await wait(s, `!d.querySelector('[data-testid="tidy-result"]')?.textContent`);
    // Bring the other frame's list up to date before the next run.
    await refresh();
  }
  if (!barOnly) {
  // The actual board session filter: its Tidy must not include any filtered-out plan.
  await evaluate(`qa.show('page',1280);qa.ready('page',{locale:'en'});true`);
  await refresh('page');
  width = 1280;
  await c.send('Emulation.setDeviceMetricsOverride', { width, height: 844, deviceScaleFactor: 1, mobile: false });
  await c.send('Emulation.setTouchEmulationEnabled', { enabled: false });
  await wait('page', `!!d.querySelector('[data-testid="board-filters-trigger"]')`);
  // Insights paints neither the list nor the Tidy panel: choosing Tidy there leaves Insights and opens the panel.
  if (await guest('page', `return !!d.querySelector('[data-testid="plans-trigger"]')`)) {
    await click('page', trigger);
    await wait('page', `!d.querySelector('[data-testid="plans-popup"]').hidden`);
    if (await guest('page', `return !!d.querySelector('[data-testid="board-insights"]')`)) {
      await click('page', '[data-testid="board-insights"]');
      await wait('page', `!!d.querySelector('[data-testid="insights-page"]')`);
      await open('page');
      check('insights-tidy-leaves-insights-and-opens-panel', await guest('page', `return !d.querySelector('[data-testid="insights-page"]') && !!d.querySelector('[data-testid="tidy-confirm"]')`));
      await key('Escape');
      await wait('page', `!d.querySelector('[data-testid="tidy-confirm"]') && d.activeElement===d.querySelector(${js(trigger)})`);
    } else await key('Escape');
  }
  await click('page', '[data-testid="board-filters-trigger"]');
  await click('page', '[data-testid="filter-session"] button');
  await wait('page', `!!d.querySelector('[role="listbox"]')`);
  const index = await guest<number>('page', `return [...d.querySelectorAll('[role="option"]')].findIndex(n=>n.id.endsWith('-F'))`);
  check('filter-option', index >= 0);
  await key('Home'); for (let n = 0; n < index; n++) await key('ArrowDown'); await key('Enter');
  await wait('page', `!!d.querySelector('[data-testid="plan-row-P-filtered"]') && !d.querySelector('[data-testid="plan-row-P-done"]')`);
  await open('page');
  check('filtered-confirmation', await guest('page', `return d.querySelector('#tidy-heading').textContent===${js(tidyCopy('en').matching(1))} && !!d.querySelector(${js(trigger)})`));
  await key('Tab'); await key('Enter');
  await wait('page', `!!d.querySelector('[data-testid="tidy-undo"]')`);
  check('filtered-out-untouched', service.store.detail('source-fixture', 'P-done').plan.cleanup?.state === 'visible');
  await click('page', '[data-testid="tidy-undo"] button');
  await wait('page', `d.querySelector('[data-testid="tidy-result"]')?.textContent.includes('restored')`);
  await open('page');
  const moved = service.store.detail('source-fixture', 'P-filtered').plan;
  const cleanupRev = moved.cleanup?.revision ?? 0;
  for (const [action, delta] of [['archive', 0], ['restore', 1]] as const) {
    const reply = await service.request(`/v1/plan/${action}`, { storeId: service.body().storeId, source: 'source-fixture', plan: moved.id, rev: moved.revision, cleanupRev: cleanupRev + delta, oid: crypto.randomUUID() });
    check('concurrent-' + action, reply.ok);
  }
  const conflictPosts = await posts();
  await key('Tab'); await key('Enter');
  await wait('page', `!!d.querySelector('[data-testid="tidy-retry"] button') && d.querySelector('[data-testid="tidy-result"]').textContent.includes('0 of 1')`);
  check('changed-plan-not-retried', await posts() === conflictPosts + 1);
  check('unconfirmed-archive-no-undo', await guest('page', `return !d.querySelector('[data-testid="tidy-undo"]')`));
  // Delete has a separate one-line confirmation, collapsed disclosure and no Undo.
  await open('page');
  const deletePosts = await posts();
  await click('page', '[data-testid="tidy-delete"] button');
  await wait('page', `!!d.querySelector('[data-testid="tidy-confirm-delete"] button') && !!d.activeElement?.closest('[data-testid="tidy-cancel"]')`);
  check('delete-second-step', await posts() === deletePosts);
  check('delete-collapsed-disclosure', await guest('page', `return !!d.querySelector('[data-testid="tidy-confirm"] details:not([open])') && d.querySelector('#tidy-heading').textContent.includes('cannot be undone')`));
  await key('Enter');
  check('delete-no-default-submit', await posts() === deletePosts);
  await wait('page', `!d.querySelector('[data-testid="tidy-confirm"]')`);
  await open('page');
  await click('page', '[data-testid="tidy-delete"] button');
  await wait('page', `!!d.querySelector('[data-testid="tidy-confirm-delete"] button')`);
  await click('page', '[data-testid="tidy-confirm"] summary');
  check('delete-details-reachable', await guest('page', `return d.querySelector('[data-testid="tidy-confirm"] details').open && d.querySelector('[data-testid="tidy-confirm"] details').textContent.includes('original file')`));
  await shot('delete-confirm');
  await click('page', '[data-testid="tidy-confirm-delete"] button');
  await wait('page', `d.querySelector('[data-testid="tidy-result"]')?.textContent.includes('deleted')`);
  check('delete-no-undo', await guest('page', `return !d.querySelector('[data-testid="tidy-undo"]')`));
  // Neither rail nor either More menu offers bulk cleanup.
  for (const s of ['page', 'panel']) {
    await evaluate(`qa.show(${js(s)},1280);true`);
    // After the deletions the board lists no plan, so it has no plan More to open; the rail still shows the active plan and its More.
    const hasMore = await guest(s, `return !!d.querySelector('[data-testid="more-trigger"]')`);
    const rows = await guest<number>(s, `return d.querySelectorAll('[data-testid^="plan-row-"]').length`);
    check(s + '-more-matches-remaining-plans', s === 'page' ? !hasMore && rows === 0 : hasMore);
    if (hasMore) {
      await click(s, '[data-testid="more-trigger"]');
      await key('Escape');
    }
    check(s + '-no-more-bulk-entry', await guest(s, `return !d.querySelector('[data-testid="more-tidy"]')`));
    if (s === 'panel') check('no-rail-tidy', await guest(s, `return !d.querySelector('[data-testid="tidy-open"]') && !d.querySelector(${js(trigger)})`));
  }
  // An independent search scan includes matches beyond the displayed search page.
  for (let n = 0; n < 500; n++) service.seed(`P-bulk-${String(n).padStart(3, '0')}`, 'finished');
  await evaluate(`qa.show('page',1280);true`);
  await refresh('page');
  await click('page', '[data-testid="search-clear"] button');
  await wait('page', `!!d.querySelector('[data-testid="search-query"] input')`);
  await click('page', '[data-testid="search-query"] input');
  await c.send('Input.insertText', { text: 'P-bulk-' });
  await key('Enter');
  await wait('page', `!!d.querySelector(${js(trigger)}) && !!d.querySelector('[data-testid="search-results"]')`);
  await open('page');
  check('search-includes-unloaded-matches', await guest('page', `return d.querySelector('#tidy-heading').textContent===${js(tidyCopy('en').matching(500))}`));
  const started500 = performance.now();
  await click('page', '[data-testid="tidy-confirm-archive"] button');
  await wait('page', `d.querySelector('[data-testid="tidy-result"]')?.textContent===${js(tidyCopy('en').result(500, 500, 'archive'))}`, 60000);
  run500Ms = Math.round(performance.now() - started500);
  await shot('search-500-result');
  await click('page', '[data-testid="tidy-undo"] button');
  await wait('page', `d.querySelector('[data-testid="tidy-result"]')?.textContent===${js(tidyCopy('en').result(500, 500, 'restore'))}`, 60000);
  check('undo-exact-500', Array.from({ length: 500 }, (_, n) => `P-bulk-${String(n).padStart(3, '0')}`).every(id => service.store.detail('source-fixture', id).plan.cleanup?.state === 'visible'));
  // Stop can be reached without stealing focus on every progress repaint.
  await open('page');
  const stopPosts = await posts();
  await evaluate(`qa.holds.push({tag:'tidy-stop',kind:'service',surface:'page',path:'/v1/plan/archive'});true`);
  await click('page', '[data-testid="tidy-confirm-archive"] button');
  await wait('page', `qa.held.some(h=>h.tag==='tidy-stop') && !!d.querySelector('[data-testid="tidy-stop"] button')`);
  await click('page', '[data-testid="tidy-stop"] button');
  await evaluate(`qa.release('tidy-stop');true`);
  await wait('page', `!!d.querySelector('[data-testid="tidy-result"]')?.textContent.includes('skipped')`);
  check('stop-after-inflight-only', await posts() === stopPosts + 1);
  // Focus was on Stop when the run ended and nothing else took it: it returns to Tidy once the board is read again.
  await wait('page', `!!d.querySelector(${js(trigger)}) && d.activeElement===d.querySelector(${js(trigger)})`);
  check('stop-focus-returns-to-plans-menu', true);
  // The person moves on while the board is read again: focus must stay put when Tidy comes back.
  // (The search box is not painted while the board is read again, so only Undo can take focus then.)
  for (const [name, target] of [['undo', '[data-testid="tidy-undo"] button']] as const) {
    await open('page');
    await evaluate(`qa.holds.push({tag:'stop-${name}',kind:'service',surface:'page',path:'/v1/plan/archive'});true`);
    await click('page', '[data-testid="tidy-confirm-archive"] button');
    await wait('page', `qa.held.some(h=>h.tag==='stop-${name}') && !!d.querySelector('[data-testid="tidy-stop"] button')`);
    await click('page', '[data-testid="tidy-stop"] button');
    await evaluate(`qa.holds.push({tag:'read-${name}',kind:'service',surface:'page',path:'/v1/plans'});qa.release('stop-${name}');true`);
    await wait('page', `!!d.querySelector('[data-testid="tidy-undo"] button') && qa.held.some(h=>h.tag==='read-${name}') && !d.querySelector(${js(trigger)})`);
    await guest('page', `const n=d.querySelector(${js(target)});if(!n)throw Error('Missing '+${js(name)}+': '+d.body.innerText.slice(0,300));n.focus();return true`);
    await evaluate(`qa.release('read-${name}');true`);
    await wait('page', `!!d.querySelector(${js(trigger)})`);
    await evaluate(`new Promise(r=>setTimeout(r,500))`);
    check(`stop-then-${name}-keeps-focus`, await guest('page', `return !!d.activeElement?.closest(${js(target)}) && d.activeElement!==d.querySelector(${js(trigger)})`));
    await click('page', '[data-testid="tidy-undo"] button');
    await wait('page', `d.querySelector('[data-testid="tidy-result"]')?.textContent.includes('restored')`);
  }
  // Archived Tidy has Delete only; no eligible targets leaves just the empty line and Cancel.
  await wait('page', `!!d.querySelector('[data-testid="board-filters-trigger"]')`);
  await click('page', '[data-testid="board-filters-trigger"]');
  await click('page', '[data-testid="cleanup-archived"] button');
  await wait('page', `!!d.querySelector(${js(trigger)}) && d.querySelector('[data-testid="cleanup-archived"] button')?.getAttribute('aria-pressed')==='true'`);
  // The entry names deletion here, and stays when no archived plan is eligible.
  await click('page', trigger);
  check('archived-entry-names-deletion', await guest('page', `return d.querySelector('[data-testid="tidy-open"]')?.textContent===${js(tidyCopy('en').deleteArchived)}`));
  await key('Escape');
  await open('page');
  check('archived-delete-only', await guest('page', `return !!d.querySelector('[data-testid="tidy-delete"]') && !d.querySelector('[data-testid="tidy-confirm-archive"]')`));
  await click('page', '[data-testid="tidy-delete"] button');
  await wait('page', `!!d.querySelector('[data-testid="tidy-confirm-delete"] button')`);
  await click('page', '[data-testid="tidy-confirm-delete"] button');
  await wait('page', `d.querySelector('[data-testid="tidy-result"]')?.textContent.includes('deleted')`);
  await open('page');
  await key('Escape');
  await click('page', trigger);
  check('tidy-entry-with-no-eligible-plan', await guest('page', `return d.querySelector('[data-testid="tidy-open"]')?.disabled===false`));
  await key('Escape');
  await open('page');
  check('empty-no-action', await guest('page', `return d.querySelector('#tidy-heading').textContent===${js(tidyCopy('en').empty)} && !d.querySelector('[data-testid="tidy-delete"]') && !d.querySelector('[data-testid="tidy-confirm-archive"]')`));
  await key('Escape');
  // Capability absence uses an actual health refresh and leaves no bulk entry.
  old = true;
  await evaluate(`qa.show('page',1280);true`); await refresh('page');
  check('capability-health-read', oldHealthReads > 0);
  if (await guest('page', `return !!d.querySelector(${js(trigger)})`)) await click('page', trigger);
  check('capability-absent', await guest('page', `return !d.querySelector('[data-testid="tidy-open"]')`));
  await key('Escape');
  check('no-active-request', await evaluate(`qa.requests.filter(q=>q.method==='POST'&&q.path.startsWith('/v1/plan/')).every(q=>{const b=JSON.parse(q.body);return b.plan!=='P-active'&&!('active' in b)})`));
  }
  check('no-browser-errors', browser.page.errors.length === 0);
} catch (error) {
  failure = error instanceof Error ? error.message : String(error);
  process.exitCode = 1;
} finally {
  writeFileSync(join(artifacts, 'results.json'), JSON.stringify({ passed: !failure, failure, checks, barMetrics, run500Ms, realService: true, sourceGuests: process.argv.includes('--source'), browserErrors: browser?.page.errors ?? [] }, null, 2) + '\n');
  await browser?.stop(); await fixture?.stop(); await service.stop();
}
if (failure) console.error(failure);
else console.log(JSON.stringify({ passed: true, checks: checks.length, run500Ms }));
