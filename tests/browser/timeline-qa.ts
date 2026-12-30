// Rendered Timeline of a plan's History, against the real service and store in the synthetic SDK shell.
// Usage: node --experimental-strip-types tests/browser/timeline-qa.ts --chromium <binary> --artifacts <dir> [--source]
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdirSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { createProgressServer } from '../../service/server.ts';
import { javascriptLiteral as js } from '../../shared/javascript-literal.ts';
import { timelineStory } from '../fixtures/plan-timeline.ts';
import { internalCopy } from './interface-copy.ts';
import { startLanguageFixture } from './interface-language-fixture.ts';
import { chromiumPath, launchChromium } from './phone-cdp.ts';

const arg = (name: string) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined; };
const artifacts = arg('--artifacts');
if (!artifacts) throw Error('Pass --artifacts <dir>');
mkdirSync(artifacts, { recursive: true });

const f = timelineStory(), service = createProgressServer(f.store, 'fixture-only');
service.listen(0, '127.0.0.1'); await once(service, 'listening');
const base = `http://127.0.0.1:${(service.address() as AddressInfo).port}`;
let oldService = false, refused = 0;
const asked: Record<string, string>[] = [];
const fixture = await startLanguageFixture({ source: process.argv.includes('--source'), service: async r => {
  if (r.path === '/v1/plan-timeline') { asked.push(r.query!); if (refused > 0) { refused--; return { status: 503, body: '{"error":"storage"}' }; } }
  const reply = await fetch(`${base}${r.path}?${new URLSearchParams(r.query)}`, { method: r.method, headers: { authorization: 'Bearer fixture-only', ...(r.body ? { 'content-type': 'application/json' } : {}) }, ...(r.body ? { body: r.body } : {}) });
  let body = await reply.text();
  if (r.path === '/health' && oldService) { const { planTimeline: _, ...health } = JSON.parse(body); body = JSON.stringify(health); }
  return { status: reply.status, body };
} });
let browser: Awaited<ReturnType<typeof launchChromium>> | undefined;
try {
  browser = await launchChromium(chromiumPath(arg('--chromium')));
  const c = browser.page;
  await c.send('Runtime.enable'); await c.send('Page.enable');
  await c.send('Emulation.setFocusEmulationEnabled', { enabled: true });
  let surface: 'page' | 'panel' = 'page';
  const evaluate = async <T = any>(expression: string): Promise<T> => {
    const r = await c.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value as T;
  };
  const guest = <T = any>(code: string) => evaluate<T>(`(()=>{const w=frame('${surface}').contentWindow,d=w.document,at=id=>d.querySelector('[data-testid="'+id+'"]');${code}})()`);
  const wait = async (condition: string) => {
    const ok = await evaluate(`(async()=>{const end=performance.now()+10000;while(performance.now()<end){try{const w=frame('${surface}').contentWindow,d=w.document,at=id=>d.querySelector('[data-testid="'+id+'"]');if(${condition})return true}catch{}await new Promise(r=>requestAnimationFrame(r))}return false})()`);
    assert.ok(ok, `${surface}: ${condition}\n${await guest('return d.body.innerText.slice(0,1500)').catch(() => '')}`);
  };
  /** The ordinary refresh, once its timer is set. */
  const refresh = () => evaluate(`(async()=>{for(let i=0;i<200;i++){if(qa.tick('${surface}')[0])return true;await new Promise(r=>setTimeout(r,20))}throw Error('no refresh was scheduled')})()`);
  const click = async (id: string) => { await wait(`!!at(${js(id)})`); return guest(`const n=at(${js(id)}),b=n.matches('button,summary')?n:n.querySelector('button,summary');b.focus({preventScroll:true});b.click();return true`); };
  const key = async (name: 'Enter' | 'Tab') => { for (const type of ['keyDown', 'keyUp']) await c.send('Input.dispatchKeyEvent', { type, key: name, code: name, windowsVirtualKeyCode: name === 'Enter' ? 13 : 9, ...(type === 'keyDown' && name === 'Enter' ? { text: '\r' } : {}) }); };
  const shot = async (name: string) => { const png = await c.send('Page.captureScreenshot', { format: 'png' }); writeFileSync(join(artifacts, `${name}.png`), Buffer.from(png.data, 'base64')); };
  const fits = async () => assert.equal(await guest('return d.documentElement.scrollWidth>d.documentElement.clientWidth+1'), false, 'no sideways scroll');
  /** Opens History of the story in one frame. */
  const open = async (on: typeof surface, width: number, locale = 'en', mobile = false) => {
    surface = on;
    await c.send('Emulation.setDeviceMetricsOverride', { width: Math.max(width + 24, 344), height: 1000, deviceScaleFactor: 1, mobile });
    const url = await evaluate<string>(`qa.ctx.locale=${js(locale)};qa.show('${on}',${width});qa.reload('${on}');frame('${on}').src`);
    await wait(`w.location.href===${js(url)}&&d.documentElement.lang===${js(locale)}&&!!at('plan-view-history')`);
    await click('plan-view-history');
    await wait(oldService ? `!!d.querySelector('.ap-history-row')` : `!!at('history-timeline-view')&&at('history-timeline-view').dataset.state!=='loading'`);
  };
  const timeline = () => wait(`!!at('timeline-plan')`);
  await c.send('Page.navigate', { url: `http://127.0.0.1:${fixture.port}/` });
  // On a busy machine the address answers before the page has run its scripts.
  await evaluate(`(async()=>{while(document.readyState!=='complete')await new Promise(r=>setTimeout(r,20))})()`);
  await evaluate(`const meta=document.createElement('meta');meta.name='viewport';meta.content='width=device-width, initial-scale=1';document.head.append(meta);qa.context('M');true`);

  // Board: the timeline first, then the updates; the strip of the map and History share one bounded read.
  await open('page', 1200); await timeline();
  assert.equal(await guest(`return !!(at('history-timeline-view').compareDocumentPosition(at('history-updates'))&4)`), true);
  assert.equal(await guest(`return !!d.querySelector('.ap-history-row')`), false, 'the full record is one step away');
  const shared = asked.length;
  await click('plan-view-map'); await wait(`!!at('replay-play')`); await click('plan-view-history'); await timeline();
  assert.equal(asked.length, shared, 'the strip and History share one reading');
  const rows = await guest<{ id: string; text: string; bars: string[]; runs: string[] }[]>(`return [...d.querySelectorAll('[data-testid^="timeline-task-"]')].map(r=>({id:r.dataset.testid.slice(14),text:r.querySelector('.ap-tl-line .ap-sr').textContent.replace(/^: /,'').replace(/Done .*?[AP]M/,'Done TIME'),bars:[...r.querySelectorAll('.ap-tl-bar')].map(b=>b.dataset.k),runs:[...r.querySelectorAll('.ap-tl-run')].map(b=>b.dataset.state)}))`);
  assert.deepEqual(rows, [
    { id: 'contract', text: 'In progress 45 min · Done TIME', bars: ['working'], runs: [] },
    { id: 'service', text: 'In progress 1 h · Done TIME · 1 sub-agent run', bars: ['working', 'done'], runs: ['succeeded'] },
    { id: 'screen', text: 'In progress 1 h 33 min · Blocked 7 h 57 min · Done TIME · 1 sub-agent run', bars: ['working', 'blocked', 'working'], runs: ['failed'] },
    { id: 'review', text: 'In progress <1 min · Blocked 1 h 16 min', bars: ['blocked', 'working'], runs: [] },
  ]);
  assert.match(await guest(`return at('timeline-legend').textContent`), /No reports 7 h 45 min/);
  assert.equal(await guest(`return at('timeline-others').textContent`), '1 other task was never in progress or blocked in these reports.');
  // Every row draws on the same axis.
  assert.equal(await guest(`return new Set([...d.querySelectorAll('.ap-tl-track')].map(t=>{const r=t.getBoundingClientRect();return Math.round(r.left)+':'+Math.round(r.width)})).size`), 1);
  await fits(); await shot('timeline-board');

  // Keyboard: a row opens to the exact times, and a refresh keeps it, its focus and the scroll.
  await guest(`at('timeline-task-review').querySelector('summary').focus();return true`);
  await key('Enter');
  await wait(`at('timeline-task-review').open&&at('timeline-task-review').querySelectorAll('.ap-tl-fact').length===2`);
  const facts = await guest<string>(`return at('timeline-task-review').querySelector('.ap-tl-facts').textContent`);
  assert.match(facts, /Blocked .*1 h 16 min.*then In progress.*Reason: The design team answers after 14:00/);
  assert.match(facts, /still so in the last report/);
  await guest(`d.scrollingElement.scrollTop=60;return true`);
  const place = await guest(`return d.scrollingElement.scrollTop`), before = asked.length;
  f.change(1, { id: 'docs', status: 'working' });
  await refresh();
  await wait(`!!at('timeline-task-docs')`);
  assert.deepEqual(asked.slice(before).map(q => [q.from, q.after]), [[String(f.revision()), String(f.revision() - 1)]], 'only the new report is read');
  assert.deepEqual(await guest(`return [at('timeline-task-review').open,at('timeline-task-review').querySelectorAll('.ap-tl-fact').length,d.activeElement.closest('[data-testid]').dataset.testid,d.scrollingElement.scrollTop]`), [true, 2, 'timeline-task-review', place]);

  // A failed refresh keeps what is shown, says so once and reads again only on request.
  refused = 1;
  f.change(.5, { id: 'docs', status: 'working' });
  await refresh();
  await wait(`!!at('timeline-stale')`);
  const failedAt = asked.length;
  await refresh(); await evaluate(`new Promise(r=>setTimeout(()=>r(true),300))`);
  assert.equal(asked.length, failedAt);
  await guest(`at('timeline-stale').querySelector('button').click();return true`);
  await wait(`!at('timeline-stale')`);
  assert.equal(asked.length, failedAt + 1);

  // A run that begins without any report from the agent is drawn too, also on the board, which reads runs for this view.
  const runsDrawn = () => guest<number>(`return at('history-timeline-view').querySelectorAll('.ap-tl-run').length`), drawn = await runsDrawn(), revision = f.revision();
  f.run(f.session('ses-writer'), .15, null, 'Write the last tests');
  for (let n = 0; n < 4 && await runsDrawn() === drawn; n++) { await refresh(); await evaluate(`new Promise(r=>setTimeout(()=>r(true),300))`); }
  assert.deepEqual([await runsDrawn(), f.revision()], [drawn + 1, revision]);

  // A hidden frame drops its read and starts no other, whatever repaints it; showing it again reads once more.
  await evaluate(`qa.holds.push({tag:'slow',kind:'service',surface:'page',path:'/v1/plan-timeline'});true`);
  await click('plan-view-list'); await wait(`!!at('item-toggle-review')`);
  f.change(.2, { id: 'docs', status: 'blocked', blocker: { reason: 'Needs a screenshot' } });
  await refresh();
  await click('plan-view-history');
  await evaluate(`(async()=>{for(let i=0;i<200&&!qa.held.length;i++)await new Promise(r=>setTimeout(r,20));qa.visible('page',false);qa.release('slow');await new Promise(r=>setTimeout(r,200))})()`);
  const hiddenAt = asked.length;
  for (const width of [1190, 1200]) await evaluate(`qa.show('page',${width});qa.ready('page');new Promise(r=>setTimeout(()=>r(true),150))`);
  assert.equal(asked.length, hiddenAt);
  await evaluate(`qa.visible('page',true);true`);
  await wait(`at('timeline-task-docs')?.querySelectorAll('.ap-tl-bar[data-k="blocked"]').length===1`);

  await evaluate(`new Promise(r=>setTimeout(()=>r(true),200))`);
  assert.equal(asked.length, hiddenAt + 1);

  // A task's report history opens the full record.
  await click('plan-view-list'); await wait(`!!at('item-toggle-review')`);
  await guest(`const t=at('item-toggle-review');if(!t.open)t.querySelector('summary').click();return true`);
  await click('task-report-review');
  await wait(`!!at('task-history-review')`); await click('task-history-review');
  await wait(`!!at('task-report-panel')&&at('history-more-toggle').getAttribute('aria-expanded')==='true'`);

  // Rail, phone, dark, other languages and forced colours.
  for (const [on, width, locale, mobile] of [['panel', 320, 'en', false], ['panel', 320, 'ru', false], ['page', 390, 'zh-CN', true], ['page', 390, 'ru', true]] as const) {
    await open(on, width, locale, mobile); await timeline();
    await click('timeline-task-screen'); await wait(`at('timeline-task-screen').querySelectorAll('.ap-tl-fact').length===4`);
    await fits();
    assert.deepEqual(internalCopy(await guest(`return at('history-timeline-view').textContent`)), []);
    assert.equal(await guest(`return [...d.querySelectorAll('.ap-tl *')].filter(n=>n.scrollWidth>n.clientWidth+1&&w.getComputedStyle(n).overflow==='visible'&&n.clientWidth>0&&w.getComputedStyle(n).display!=='inline').length`), 0, 'nothing is cut off');
    await guest(`at('history-timeline-view').scrollIntoView();return true`);
    await shot(`timeline-${on}-${width}-${locale}`);
  }
  await open('panel', 320); await timeline(); await evaluate('qa.dark();true'); await click('timeline-plan');
  await wait(`d.documentElement.dataset.ocTheme==='dark'&&at('timeline-plan').querySelectorAll('.ap-tl-fact').length>0`);
  await guest(`at('history-timeline-view').scrollIntoView();return true`); await shot('timeline-panel-320-dark');
  await open('page', 1200); await timeline(); await shot('timeline-board-dark');
  await c.send('Emulation.setEmulatedMedia', { features: [{ name: 'forced-colors', value: 'active' }] });
  await shot('timeline-board-forced');
  await c.send('Emulation.setEmulatedMedia', { features: [] });

  // An older service has no Timeline to offer.
  oldService = true;
  await open('page', 1200);
  assert.equal(await guest(`return !!at('history-more')||!!at('history-timeline-view')`), false);
  oldService = false;

  // Reports that can no longer be read leave a sentence, not an empty drawing.
  f.store.db.exec('PRAGMA foreign_keys=OFF');
  f.store.db.prepare('DELETE FROM runs_rows').run();
  const empty = async () => { await open('page', 1200); await wait(`!!at('timeline-empty')`); return guest<string>(`return at('timeline-empty').textContent+'|'+!!d.querySelector('.ap-tl-track')`); };
  f.store.db.prepare('DELETE FROM revisions WHERE plan=? AND revision<?').run(f.plan, f.revision());
  assert.equal(await empty(), 'Only one report of this plan can still be read, so there is nothing to draw.|false'); await shot('timeline-one-report');
  assert.deepEqual(c.errors, []);
  writeFileSync(join(artifacts, 'results.json'), JSON.stringify({ pass: true, browser: browser.version, source: process.argv.includes('--source'), reads: asked.length, consoleErrors: c.errors }, null, 2));
} finally { await browser?.stop(); await fixture.stop(); service.close(); service.closeAllConnections(); f.cleanup(); }
