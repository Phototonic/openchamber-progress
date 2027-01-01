// Rendered plan views around the map, against the real service and store in the synthetic SDK shell: the progress bar, the
// timeline strip with its replay, List, History and the plan's own actions in More.
// Usage: node --experimental-strip-types tests/browser/plan-replay-qa.ts --chromium <binary> --artifacts <dir> [--source]
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdirSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { createProgressServer } from '../../service/server.ts';
import { javascriptLiteral as js } from '../../shared/javascript-literal.ts';
import { replayStory } from '../fixtures/plan-timeline.ts';
import { internalCopy } from './interface-copy.ts';
import { startLanguageFixture } from './interface-language-fixture.ts';
import { chromiumPath, launchChromium, openPage } from './phone-cdp.ts';

const arg = (name: string) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined; };
const artifacts = arg('--artifacts');
if (!artifacts) throw Error('Pass --artifacts <dir>');
mkdirSync(artifacts, { recursive: true });

const f = replayStory(), service = createProgressServer(f.store, 'fixture-only');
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
  const CODES: Record<string, number> = { Enter: 13, Tab: 9, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, Home: 36, End: 35, Escape: 27, PageUp: 33, PageDown: 34 };
  const key = async (name: keyof typeof CODES) => { for (const type of ['keyDown', 'keyUp']) await c.send('Input.dispatchKeyEvent', { type, key: name, code: name, windowsVirtualKeyCode: CODES[name], ...(type === 'keyDown' && name === 'Enter' ? { text: '\r' } : {}) }); };
  const shot = async (name: string) => { const png = await c.send('Page.captureScreenshot', { format: 'png' }); writeFileSync(join(artifacts, `${name}.png`), Buffer.from(png.data, 'base64')); };
  const fits = async () => assert.equal(await guest('return d.documentElement.scrollWidth>d.documentElement.clientWidth+1'), false, 'no sideways scroll');
  const open = async (on: typeof surface, width: number, height: number, o: { locale?: string; mobile?: boolean } = {}) => {
    surface = on;
    const { locale = 'en', mobile = false } = o;
    await c.send('Emulation.setDeviceMetricsOverride', { width: Math.max(width + 24, 344), height: height + 40, deviceScaleFactor: 1, mobile });
    await c.send('Emulation.setTouchEmulationEnabled', { enabled: mobile, maxTouchPoints: 5 });
    const url = await evaluate<string>(`qa.ctx.locale=${js(locale)};qa.show('${on}',${width});frame('${on}').style.height='${height}px';qa.reload('${on}');frame('${on}').src`);
    await wait(`w.location.href===${js(url)}&&d.documentElement.lang===${js(locale)}&&!!at('plan-view-history')`);
  };
  await openPage(c, `http://127.0.0.1:${fixture.port}/`);
  await evaluate(`const meta=document.createElement('meta');meta.name='viewport';meta.content='width=device-width, initial-scale=1';document.head.append(meta);qa.context('M');const day=structuredClone(theme);qa.light=()=>{theme.mode='light';Object.assign(theme.tokens,day.tokens);qa.ready()};true`);

  const pause = (ms: number) => evaluate(`new Promise(r=>setTimeout(()=>r(true),${ms}))`);
  const media = (...features: { name: string; value: string }[]) => c.send('Emulation.setEmulatedMedia', { features });
  const ready = () => wait(`!!at('replay-play')&&!at('replay-play').disabled`);
  const wind = (value: number) => guest(`const r=at('replay-range');r.focus({preventScroll:true});r.value='${value}';r.dispatchEvent(new w.Event('input',{bubbles:true}));return true`);
  /** What the header, the strip and the lanes say. */
  const facts = () => guest<{ done: string; at: string; count: string; past: boolean; lanes: Record<string, string>; bar: string[] }>(`return {done:at('counts').querySelector('strong').textContent,at:at('replay-title').textContent,count:/update \\d+ of \\d+/.exec(at('replay-range').getAttribute('aria-valuetext'))?.[0]??'',past:at('plan-strip').hasAttribute('data-moment'),
    lanes:Object.fromEntries([...d.querySelectorAll('[data-testid^="strip-lane-"]')].map(n=>[n.dataset.testid.slice(11),n.dataset.state])),bar:[...at('progress-bar').children].map(n=>n.dataset.k)}`);
  const NOW: Record<string, string> = { format: 'done', banner: 'done', save: 'done', queue: 'working', show: 'done', conflict: 'blocked' };

  // The bar, the map and the strip say the same.
  await open('panel', 1040, 1240); await evaluate('qa.dark();true'); await ready();
  assert.deepEqual(await facts(), { done: '4', at: 'How it’s going', count: '', past: false, lanes: NOW, bar: ['done', 'done', 'done', 'done', 'working', 'blocked', 'pending', 'pending', 'pending', 'pending'] });
  const read = asked.length; await refresh(); await pause(200);
  assert.equal(asked.length, read, 'a refresh without a new report reads nothing');
  assert.equal(await guest(`return [...at('progress-bar').querySelectorAll('button')].filter(n=>n.tabIndex===0).length`), 1, 'the bar is one Tab stop');
  await fits(); await pause(500); await shot('map-rail-dark');

  // A block and a lane choose their task.
  await guest(`at('progress-block-queue').click();return true`);
  await wait(`at('strip-lane-queue')?.getAttribute('aria-pressed')==='true'||!at('plan-strip')`);
  await shot('selected-rail-dark');
  // The details have the larger part of the row, and the lanes keep the names of their tasks beside them, from a strip 320 px wide.
  const beside = () => guest<{ part: number; strip: number; names: boolean }>(`const box=id=>at(id).getBoundingClientRect(),names=[...d.querySelectorAll('.ap-strip-name')];return {part:box('map-inspector').width/box('map-under').width,strip:Math.round(box('plan-strip').width),names:names.length>0&&names.every(n=>n.getClientRects().length>0&&n.getBoundingClientRect().width>60)}`);
  const split = await beside(); assert.ok(split.part > .62 && split.part < .65 && split.names, JSON.stringify(split));
  // Seen from afar the borders of a chosen chain are wider; they take no room from the text of a card.
  await click('map-fit-all'); for (let n = 0; n < 8; n++) await click('map-zoom-out');
  await wait(`parseFloat(d.querySelector('.ap-map-world').style.getPropertyValue('--ap-map-zoom'))<.3`);
  // With titles that take all three lines.
  const outside = () => guest<string[]>(`for(const n of d.querySelectorAll('.ap-map-card-title'))n.textContent='Save every note before it leaves the device '.repeat(4);return [...d.querySelectorAll('.ap-map-card')].filter(n=>{const t=n.querySelector('.ap-map-card-title'),s=n.querySelector('.ap-map-card-status');return t.offsetTop+t.offsetHeight>s.offsetTop+1||s.offsetTop+s.offsetHeight>n.clientHeight+1}).map(n=>n.dataset.task)`);
  assert.deepEqual(await outside(), [], 'the text of every card is inside it');
  await media({ name: 'forced-colors', value: 'active' }); await pause(200); await shot('afar-rail-forced');
  assert.deepEqual(await outside(), [], 'also with the wider borders of forced colours');
  await media();
  await key('Escape');
  // The narrowest strip beside details, in the language with the longest words: the moment and the way back break no word.
  await open('panel', 796, 900, { locale: 'ru' }); await ready();
  await guest(`at('map-card-queue').click();return true`); await wind(560);
  await wait(`!!at('map-inspector')&&!at('replay-now').hidden`); await shot('rewound-beside-details-ru');
  const torn = await guest<string[]>(`const out=[];for(const id of ['replay-title','replay-now']){const walk=d.createTreeWalker(at(id),4);while(walk.nextNode())for(const m of walk.currentNode.data.matchAll(/\\S+/g)){const r=d.createRange();r.setStart(walk.currentNode,m.index);r.setEnd(walk.currentNode,m.index+m[0].length);if(new Set([...r.getClientRects()].map(b=>Math.round(b.top))).size>1)out.push(m[0])}}return out`);
  assert.deepEqual(torn, [], `words of the strip at ${await guest(`return Math.round(at('plan-strip').getBoundingClientRect().width)`)} px`); await fits();

  // The handle: the last report at or before it, everywhere.
  await open('panel', 1040, 1240); await ready(); await wind(560);
  const past = await facts();
  assert.deepEqual([past.done, past.count, past.past, past.lanes.show, past.lanes.conflict], ['3', 'update 6 of 12', true, 'working', 'pending']);
  assert.match(past.at, /^As of /);
  assert.equal(await guest(`return at('replay-count').textContent`), 'Save notes on the device Done +2');
  // The state word follows; what is only known about now stands back.
  assert.deepEqual(await guest(`return [at('state-word').dataset.status,at('surface-header').closest('.ap').hasAttribute('data-past')]`), ['in-progress', true]);
  await pause(200); await shot('rewound-rail-dark');
  for (const [name, words] of [['ArrowRight', 'update 7 of 12'], ['ArrowLeft', 'update 6 of 12'], ['Home', 'update 1 of 12'], ['End', '']] as const) { await key(name); assert.equal((await facts()).count, words, name); }
  assert.equal((await facts()).past, false, 'the right end is now');

  // A report that arrives meanwhile leaves the reader where they are and is there on the way back.
  await wind(560); f.change(.5, { id: 'conflict', status: 'working' }); await refresh();
  await wait(`at('replay-range').getAttribute('aria-valuetext').includes('update 6 of 13')`);
  assert.deepEqual([(await facts()).done, (await facts()).past, await guest(`return d.activeElement.dataset.testid`)], ['3', true, 'replay-range']);
  await click('replay-now');
  assert.deepEqual([(await facts()).lanes.conflict, (await facts()).past], ['working', false]);

  // Playing: back to the first report, then every change long enough to be read, the last one longest. Nothing is left behind.
  await click('replay-play');
  const run = await evaluate<{ ms: number; seen: [string, number][]; rings: number; lights: number; back: boolean; frames: number; slow: number }>(`(async()=>{const d=frame('${surface}').contentWindow.document,at=id=>d.querySelector('[data-testid="'+id+'"]'),seen=[],start=performance.now();let last=start,frames=0,slow=0,rings=0,lights=0,back=false,spot=-1;
    while(performance.now()-start<15000){await new Promise(r=>requestAnimationFrame(r));const now=performance.now();frames++;if(now-last>100)slow++;last=now;const n=at('replay-count').textContent;if(n&&seen.at(-1)?.[0]!==n)seen.push([n,now-start]);const x=Number(at('replay-range').value);if(n&&x<spot)back=true;if(n)spot=x;rings=Math.max(rings,d.querySelectorAll('.ap-map-card[data-changed]').length);lights=Math.max(lights,d.querySelectorAll('.ap-map-light').length);if(!at('plan-strip').hasAttribute('data-moment')&&seen.length)break}
    return{ms:performance.now()-start,seen,rings,lights,back,frames,slow}})()`);
  assert.ok(run.ms > 6000 && run.ms < 13_000, `played for ${run.ms} ms`);
  assert.deepEqual(run.seen.map(([words]) => words), ['Plan started with 10 tasks', 'Pick a storage format Done +2', 'Design the offline banner Done', 'Save notes on the device Done +2', 'Choose which edit wins In progress', 'Choose which edit wins Blocked', 'Show the offline banner Done', 'Choose which edit wins In progress']);
  const spent = run.seen.map(([, at], i) => (run.seen[i + 1]?.[1] ?? run.ms) - at);
  assert.ok(spent.every(ms => ms > 400) && spent.at(-1)! > 900, spent.map(Math.round).join());
  assert.ok(run.rings > 0 && run.lights > 0 && !run.back, JSON.stringify(run));
  assert.equal((await facts()).past, false);
  assert.deepEqual(await guest(`return [at('replay-play').innerText,d.querySelectorAll('[data-changed],.ap-map-light').length]`), ['Play again', 0]);
  await pause(400); await shot('played-rail-dark');

  // Whole lanes only, at any height, wherever they are scrolled.
  const cut = () => guest<string[]>(`const r=d.querySelector('.ap-strip-lanes'),b=r.getBoundingClientRect();return [...r.children].filter(n=>{const x=n.getBoundingClientRect();return x.bottom>b.top+1&&x.top<b.bottom-1&&(x.top<b.top-1||x.bottom>b.bottom+1)}).map(n=>n.dataset.testid)`);
  for (const height of [1240, 860, 760, 700]) {
    await open('panel', 1040, height); await ready(); await pause(200);
    for (const top of [0, 25, 1000]) { await guest(`d.querySelector('.ap-strip-lanes').scrollTop=${top};return true`); await pause(60); assert.deepEqual(await cut(), [], `${height}, scrolled to ${top}`); }
  }

  // Few lanes leave room in the strip: the line of the moment still ends at the time scale.
  await open('panel', 1040, 1240); await ready(); await pause(200);
  const [line, scale, spare] = await guest<number[]>(`for(const n of d.querySelectorAll('.ap-strip-lanes>:nth-child(n+3)'))n.style.display='none';const box=q=>d.querySelector(q).getBoundingClientRect();return [box('.ap-strip-line').bottom,box('.ap-strip-axis').top,box('.ap-strip').bottom-box('.ap-strip-axis').bottom]`);
  assert.ok(Math.abs(line - scale) < 1.5 && spare > 20, `the line ends at the time scale: ${[line, scale, spare]}`);

  // Where the map does not show the whole plan, a replay brings each change into view without zooming, and gives the view back.
  const view = () => guest<string>(`return d.querySelector('.ap-map-world').style.transform`);
  const follow = (ms: number, act = '') => evaluate<{ rings: number; hidden: string[]; moves: number }>(`(async()=>{const w=frame('${surface}').contentWindow,d=w.document,start=performance.now(),hidden=new Set(),rings=new Set(),moves=new Set();
    while(performance.now()-start<${ms}){await new Promise(r=>requestAnimationFrame(r));const v=d.querySelector('[data-testid="map-viewport"]').getBoundingClientRect(),on=[...d.querySelectorAll('.ap-map-card')].filter(n=>n.getAnimations().some(a=>/ring/.test(a.animationName)&&a.currentTime<120));moves.add(d.querySelector('.ap-map-world').style.transform);
      if(on.length){rings.add(on.map(n=>n.dataset.task).join());if(!on.some(n=>{const b=n.getBoundingClientRect();return b.left>=v.left-1&&b.right<=v.right+1&&b.top>=v.top-1&&b.bottom<=v.bottom+1}))hidden.add(on.map(n=>n.dataset.task).join())}
      if(${js(act)}&&performance.now()-start>1800&&!w.__done){w.__done=true;d.querySelector('[data-testid="map-viewport"]').dispatchEvent(new w.WheelEvent('wheel',{bubbles:true,cancelable:true,deltaX:30}))}if(w.__done&&!w.__view&&performance.now()-start>2100)w.__view=d.querySelector('.ap-map-world').style.transform}
    return{rings:rings.size,hidden:[...hidden],moves:moves.size}})()`);
  await open('panel', 430, 620); await ready(); await pause(300);
  const before = await view(); await click('replay-play');
  const led = await follow(15_000);
  assert.ok(led.rings >= 5 && led.moves > 10, JSON.stringify(led)); assert.deepEqual(led.hidden, []);
  assert.deepEqual([(await facts()).past, await view()], [false, before], 'back where the reader had it');
  await wind(300); await wind(500); assert.equal(await view(), before, 'the slider moves no map');
  await click('replay-now'); assert.equal(await view(), before);
  await click('replay-play'); await follow(5000, 'wheel');
  assert.equal(await guest(`return d.querySelector('.ap-map-world').style.transform===w.__view`), true, 'a reader who scrolls keeps the view');

  // Another view, or a hidden frame, ends it.
  await click('replay-play'); await pause(600); await click('plan-view-list'); await wait(`!!at('item-toggle-queue')`);
  assert.equal(await guest(`return at('counts').querySelector('strong').textContent`), '4');
  await click('plan-view-map'); await ready(); assert.equal((await facts()).past, false);
  await wind(300); await evaluate(`qa.visible('panel',false);true`); await pause(100); await evaluate(`qa.visible('panel',true);true`); await ready();
  assert.equal((await facts()).past, false);

  // List: one row a task; what is about the report itself stays folded.
  await click('plan-view-list'); await wait(`!!at('item-toggle-queue')`);
  assert.equal(await guest(`return Math.max(...[...d.querySelectorAll('.ap-tasks .ap-trow-line,.ap-tasks summary')].filter(n=>n.closest('[data-testid^="item-toggle-"]')&&!n.closest('[data-testid^="task-report-"]')).map(n=>Math.round(n.getBoundingClientRect().height)))<=48`), true, 'a closed row is one line');
  assert.doesNotMatch(await guest(`return [...d.querySelectorAll('.ap-tasks summary')].map(n=>n.innerText).join(' | ')`), /No prerequisites recorded|Reported by/);
  await click('item-toggle-queue'); await pause(200); await shot('list-rail-dark');
  await click('task-report-queue'); assert.match(await guest(`return at('task-report-queue').innerText`), /Reported by/);

  // History: the timeline, then the updates; an update opens the map at that report.
  await click('plan-view-history'); await wait(`!!at('history-updates')&&!!at('timeline-plan')`);
  assert.equal(await guest(`return !!(at('history-timeline-view').compareDocumentPosition(at('history-updates'))&4)`), true);
  assert.equal(await guest(`return at('history-more').querySelector('.ap-history-row')!==null`), false, 'the full record is one step away');
  await pause(200); await shot('history-rail-dark');
  await guest(`at('update-6').querySelector('button').click();return true`); await wait(`at('replay-range')?.getAttribute('aria-valuetext').includes('update 6 of 13')`);
  assert.equal((await facts()).done, '3');
  await pause(300); await shot('update-on-map-rail-dark');
  assert.equal(await guest(`return d.activeElement.matches('.ap-map-card')`), true, 'focus goes to the task of the update');

  // Reduced motion: no animation; play goes from change to change.
  await media({ name: 'prefers-reduced-motion', value: 'reduce' });
  await open('panel', 1040, 1240); await ready();
  assert.equal(await guest(`return at('replay-play').getAttribute('aria-label')`), 'First update');
  await click('replay-play'); await pause(400); assert.equal((await facts()).count, 'update 1 of 13');
  assert.equal(await guest(`return at('replay-play').getAttribute('aria-label')`), 'Next update');
  assert.match(await guest(`return at('map-announcer').textContent`), /^As of .*update 1 of 13.*Plan started with 10 tasks/, 'a press is told once'); await click('replay-play'); assert.equal((await facts()).count, 'update 2 of 13');
  assert.equal(await guest(`return d.querySelectorAll('[data-changed],.ap-map-light').length`), 0);
  await media({ name: 'forced-colors', value: 'active' }); await pause(200); await shot('rewound-rail-forced'); await media();

  // A panel of any height shows the whole strip above the footer bar, at rest and wound back, without a page scroll.
  for (const [width, height] of [[1024, 720], [1024, 594], [700, 856]]) {
    await open('panel', width, height); await ready();
    for (const at of [1000, 400]) {
      await wind(at); await pause(150);
      const room = await guest<number[]>(`const e=d.scrollingElement;return [at('plan-strip').getBoundingClientRect().bottom,(at('rail-footer')?.getBoundingClientRect().top??w.innerHeight),e.scrollHeight-e.clientHeight,at('map-viewport').clientHeight]`);
      assert.ok(room[0] <= room[1] && room[2] <= 1 && room[3] >= 150, `${width}x${height}: ${room}`);
    }
    await shot(`map-${width}x${height}`);
  }

  // Beside a chat with a mouse: most lanes are in view, and a chosen task's details take the strip's place there, without a scroll.
  await open('panel', 592, 852); await ready(); await pause(200);
  assert.ok(await guest<number>(`const l=d.querySelector('.ap-strip-lanes');return Math.round(l.clientHeight/l.firstElementChild.offsetHeight)`) >= 5, 'five lanes');
  assert.deepEqual(await guest(`const v=at('map-viewport').getBoundingClientRect();return [...d.querySelectorAll('.ap-map-card')].filter(n=>{const r=n.getBoundingClientRect();return r.left<v.left||r.right>v.right||r.top<v.top||r.bottom>v.bottom}).map(n=>n.dataset.task).filter(id=>['queue','conflict'].includes(id))`), [], 'and what is in progress or blocked is whole');
  await shot('map-592');
  // The lanes a moment brought into view stay there when the frame paints anew, whatever is left beside whole lanes.
  const first = () => guest<string[]>(`const l=d.querySelector('.ap-strip-lanes'),b=l.getBoundingClientRect();return [...l.querySelectorAll('[data-testid^="strip-lane-"]')].filter(n=>{const r=n.getBoundingClientRect();return r.top>=b.top-1&&r.bottom<=b.bottom+1}).map(n=>n.dataset.testid)`);
  for (const height of [700, 808, 814]) {
    await evaluate(`frame('panel').style.height='${height}px';true`); await pause(200);
    for (const at of [1000, 300]) { await wind(at); await pause(80); }
    const lanes = await first();
    await guest(`d.querySelector('.ap-strip-lanes').__was=true;return true`);
    for (const locale of ['ru', 'en']) { await evaluate(`qa.ready('panel',{locale:'${locale}'});true`); await wait(`!d.querySelector('.ap-strip-lanes').__was`); await pause(200); assert.deepEqual(await first(), lanes, `${height}: the same lanes after a repaint`); }
  }
  await guest(`at('replay-now').click();return true`); await evaluate(`frame('panel').style.height='852px';true`); await pause(500);
  await guest(`const n=d.querySelector('.ap-map-card[data-task="queue"]');n.focus();n.click();return true`); await wait(`at('map-inspector')?.dataset.selected==='queue'`); await pause(200);
  const shown = await guest<number[]>(`const r=at('map-inspector').getBoundingClientRect();return [r.top,r.bottom,at('rail-footer')?.getBoundingClientRect().top??w.innerHeight,at('plan-strip').getClientRects().length,at('map-viewport').getBoundingClientRect().bottom,d.scrollingElement.scrollTop].map(Math.round)`);
  assert.ok(shown[3] === 0 && shown[0] - shown[4] < 20 && shown[2] - shown[0] >= 120 && shown[5] === 0, `the details stand under the map: ${shown}`); await shot('selected-592');

  // Every size, theme and language: nothing sideways, nothing cut, no internal words.
  for (const [name, on, width, height, theme, locale, mobile] of [
    ['rail-light', 'panel', 1040, 1240, 'light', 'en', false], ['narrow-dark', 'panel', 430, 860, 'dark', 'en', false], ['phone-dark', 'panel', 390, 780, 'dark', 'en', true],
    ['phone-ru', 'panel', 390, 780, 'light', 'ru', true], ['narrow-zh', 'panel', 430, 860, 'dark', 'zh-CN', false], ['board-dark', 'page', 1440, 900, 'dark', 'en', false], ['board-ru', 'page', 1440, 900, 'light', 'ru', false],
    // A 1280 × 1024 window at 400 %.
    ['zoomed', 'panel', 320, 256, 'light', 'en', false],
  ] as const) {
    await open(on, width, height, { locale, mobile }); await evaluate(`qa.${theme}();true`); await ready(); await wind(560); await pause(250);
    await fits(); assert.deepEqual(internalCopy(await guest(`return at('plan-strip').textContent`)), []);
    await shot(`map-${name}`);
    const short = (list: string, least = 44) => guest<string[]>(`return [...d.querySelectorAll('${list}')].filter(n=>{const more=w.getComputedStyle(n,'::after');return n.getClientRects().length&&n.getBoundingClientRect().height+(more.position==='absolute'?-2*parseFloat(more.top):0)<${least}-.5}).map(n=>(n.dataset.testid||n.className)+' '+Math.round(n.getBoundingClientRect().height))`);
    if (mobile) assert.ok(await guest<number>(`const n=at('replay-play');return n.getBoundingClientRect().width-2*parseFloat(w.getComputedStyle(n,'::after').left)`) >= 44, 'and is as wide');
    if (mobile) assert.deepEqual(await short('[data-testid="replay-play"],[data-testid="replay-range"],[data-testid="replay-now"]'), [], 'the replay can be touched');
    // The play bar and its handle are in view under the map, above the footer bar.
    if (mobile) { const end = await guest<number[]>(`const r=at('replay-range').getBoundingClientRect();return [(r.top+r.bottom)/2+11,at('rail-footer')?.getBoundingClientRect().top??w.innerHeight,at('map-viewport').getBoundingClientRect().bottom,w.scrollY]`); assert.ok(end[0] <= end[1], `${name}: the handle ends at ${end}`); }
    // A lane is a second way to its card, so it may be lower.
    if (mobile) assert.deepEqual(await short('[data-testid^="strip-lane-"]', 28), [], 'a lane can be touched');
    const places = () => guest<number[]>(`return ['map','list','history'].flatMap(v=>{const r=at('plan-view-'+v).getBoundingClientRect();return [r.left,r.width,r.top+w.scrollY]})`), tabs = await places();
    for (const view of ['list', 'history']) { await click(`plan-view-${view}`); await wait(view === 'list' ? `!!at('item-toggle-queue')` : `!!at('history-updates')`); await pause(200); await fits(); await shot(`${view}-${name}`);
      // The chosen one is set in bold, which is a little wider.
      const now = await places(); assert.ok(now.every((x, i) => Math.abs(x - tabs[i]) <= 5), `${name}, ${view}: the views keep their places: ${tabs} / ${now}`);
      if (mobile) assert.deepEqual(await short('[data-testid^="item-toggle-"]>summary,.ap-update-body,.ap-tl-line'), [], 'every row can be touched'); }
  }

  // The host may tell the pointer after the bar was drawn: blocks too small for a finger stop being buttons.
  assert.ok(await guest(`return !!at('progress-bar').querySelector('button')`));
  await guest(`w.__pointer=d.documentElement.dataset.devicePointer;d.documentElement.dataset.devicePointer='coarse';return true`);
  await wait(`at('progress-bar').children.length===10&&!at('progress-bar').querySelector('button')`);
  await guest(`if(w.__pointer===undefined)delete d.documentElement.dataset.devicePointer;else d.documentElement.dataset.devicePointer=w.__pointer;return true`);
  await wait(`!!at('progress-bar').querySelector('button')`);

  // An older service: no strip, no error, and History as it was.
  oldService = true;
  await open('panel', 1040, 1240); await pause(500);
  assert.equal(await guest(`return !!at('plan-strip')`), false); await shot('map-old-service');
  // What is under way stands in a low row instead; the details of a task take its place and the cards stay.
  const quiet = () => guest<number[]>(`return [at('map-viewport').clientHeight,at('map-under').getBoundingClientRect().height,d.scrollingElement.scrollHeight-w.innerHeight].map(Math.round)`), rest = await quiet(), still = await guest<string>(`return d.querySelector('.ap-map-world').style.transform`);
  assert.ok(rest[1] > 30 && rest[1] < 110 && rest[2] <= 1, `${rest}`);
  assert.match(await guest<string>(`return at('plan-next').innerText`), /Now[\s\S]*Queue changes while offline/);
  assert.doesNotMatch(await guest<string>(`return d.body.innerText`), /Select a card/);
  await guest(`at('plan-next-card-open').click();return true`); await wait(`at('map-inspector')?.dataset.selected&&!at('map-inspector').hidden`); await pause(300);
  const opened = await quiet(); assert.ok(opened[0] < rest[0] && opened[2] <= 1, `${rest} / ${opened}`); await shot('map-old-service-selected');
  await click('map-inspector-close'); await pause(300);
  assert.deepEqual([await quiet(), await guest(`return d.querySelector('.ap-map-world').style.transform`)], [rest, still]);
  await click('plan-view-history'); await wait(`!!d.querySelector('.ap-history-row')`);
  assert.equal(await guest(`return !!at('history-timeline-view')||!!at('history-updates')||!!at('history-more')`), false);
  oldService = false;
  // An unreadable timeline leaves the map alone.
  refused = 9; await open('panel', 1040, 1240); await wait(`!at('plan-strip')&&!!at('plan-view-map')`); refused = 0;

  // A closed plan is archived or deleted from More, not at the end of every view.
  f.report(.2, { op: 'finish', outcome: 'cancelled' });
  await open('panel', 1040, 1240); await pause(400);
  // An update that names no task leaves focus on the strip, not on the page.
  await click('plan-view-history'); await wait(`!!at('update-14')?.querySelector('button')`);
  await guest(`at('update-14').querySelector('button').focus();return true`); await key('Enter');
  await wait(`d.activeElement?.dataset.testid==='replay-range'`);
  await click('more-trigger'); await pause(200); await shot('more-closed-rail');
  assert.deepEqual(c.errors, []);
  writeFileSync(join(artifacts, 'results.json'), JSON.stringify({ pass: true, browser: browser.version, source: process.argv.includes('--source'), reads: asked.length, consoleErrors: c.errors }, null, 2));
} finally { await browser?.stop(); await fixture.stop(); service.close(); service.closeAllConnections(); f.cleanup(); }
