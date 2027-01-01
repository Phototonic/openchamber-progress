// A map that was read or drawn while nobody could see its frame opens as it would have opened in view: a report that is
// being read just as the frame is shown, work that moved on while it was closed, and a closed frame that comes back in another size. Rail and board, with a mouse
// and by touch. Synthetic host, source guests and a disposable real service; not native-host evidence.
// Usage: node --experimental-strip-types tests/browser/dependency-map-first-shown-qa.ts --chromium <binary> --artifacts <directory>
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { javascriptLiteral as js } from '../../shared/javascript-literal.ts';
import type { ItemInput } from '../../shared/progress.ts';
import { arrowMid, seedArrowPlan } from '../fixtures/dependency-map-arrows.ts';
import { chromiumPath, launchChromium, openPage } from './phone-cdp.ts';
import { startSearchShell } from './plan-task-search-shell.ts';
import { createGuestAssets } from './source-guests.ts';

const arg = (name: string) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined; };
const artifacts = arg('--artifacts');
if (!artifacts) throw Error('Pass --artifacts');
mkdirSync(artifacts, { recursive: true });
mkdirSync('/tmp/opencode', { recursive: true });
const assets = createGuestAssets({ source: true }), scratch = mkdtempSync('/tmp/opencode/map-first-shown-');
for (const surface of ['page', 'panel', 'status']) {
  mkdirSync(join(scratch, 'ui', surface), { recursive: true });
  for (const file of ['index.html', 'main.js']) writeFileSync(join(scratch, 'ui', surface, file), assets.read(`/ui/${surface}/${file}`)!);
}
type Surface = 'page' | 'panel';
type Drawn = { zoom: number; x: number; y: number; width: number; height: number; whole: string[]; compact: boolean; current: string; cards: [string, number, number][] };
let fx: Awaited<ReturnType<typeof startSearchShell>> | undefined;
let browser: Awaited<ReturnType<typeof launchChromium>> | undefined;
const checks: { id: string; pass: boolean; facts?: unknown }[] = [];
const check = (id: string, pass: boolean, facts?: unknown) => { checks.push({ id, pass, facts }); console.log(`${pass ? 'ok  ' : 'FAIL'} ${id} ${JSON.stringify(facts)}`); };
/** Three chains of three tasks: down in a frame 600 px wide, across where the same frame is low. */
const LANES: ItemInput[] = ['Research', 'Build', 'Review'].flatMap((step, n) => ['web app', 'service', 'handbook'].map((part, k): ItemInput => ({
  id: `${step}-${k}`, title: `${step} the ${part}`, kind: 'task', status: n ? n === 1 && !k ? 'working' : 'pending' : 'done', ...(n ? { dependencies: [`${['Research', 'Build'][n - 1]}-${k}`] } : {}),
})));
try {
  fx = await startSearchShell(false, false, 'dependency-map-final', false, true, { guestRoot: scratch });
  seedArrowPlan(fx.reportMap, 'P-many', 'Hundred tasks', arrowMid());
  // Its timeline is under the map from the start, so every opening has the same room.
  let skipped = false;
  /** One more report, about a task that no opening is about. */
  const report = () => { skipped = !skipped; fx!.reportMap('P-many', { op: 'change', changes: [{ id: 'M-9-9', status: skipped ? 'skipped' : 'pending' }] }); };
  report();
  fx.reportMap('P-lanes', { op: 'start', title: 'Three lanes', items: LANES });
  browser = await launchChromium(chromiumPath(arg('--chromium')));
  const c = browser.page;
  await c.send('Runtime.enable'); await c.send('Page.enable');
  await c.send('Emulation.setFocusEmulationEnabled', { enabled: true });
  const evaluate = async <T = any>(expression: string): Promise<T> => {
    const r = await c.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value as T;
  };
  const guest = <T = any>(surface: Surface, code: string) => evaluate<T>(`(()=>{const w=frame(${js(surface)}).contentWindow,d=w.document;${code}})()`);
  const wait = async (surface: Surface, condition: string) => {
    if (!await evaluate(`(async()=>{const end=performance.now()+20000;while(performance.now()<end){try{const w=frame(${js(surface)}).contentWindow,d=w.document;if(${condition})return true}catch{}await new Promise(r=>setTimeout(r,20))}return false})()`))
      throw Error(`Timeout ${surface}: ${condition}; ` + await guest(surface, 'return d.body.innerText.slice(0,400)'));
  };
  const frames = (n: number) => evaluate(`new Promise(r=>{let k=${n};const f=()=>--k?requestAnimationFrame(f):r(true);requestAnimationFrame(f)})`);
  const region = `d.querySelector('[data-testid="map-region"]')`, viewport = `d.querySelector('[data-testid="map-viewport"]')`;
  const drawn = (surface: Surface) => guest<Drawn>(surface, `const n=d.querySelector('[data-testid="map-world"]'),m=/translate\\(([-\\d.e]+)px, ?([-\\d.e]+)px\\) scale\\(([-\\d.e]+)\\)/.exec(n.style.transform);
    return {zoom:+m[3],x:Math.round(+m[1]),y:Math.round(+m[2]),width:${viewport}.clientWidth,height:${viewport}.clientHeight,
      whole:(v=>[...d.querySelectorAll('.ap-map-card[data-status="working"]')].filter(n=>{const r=n.getBoundingClientRect();return r.left>=v.left&&r.right<=v.right&&r.top>=v.top&&r.bottom<=v.bottom}).map(n=>n.dataset.task))(${viewport}.getBoundingClientRect()),compact:'compact' in ${region}.dataset,current:${region}.dataset.current,
      cards:[...d.querySelectorAll('.ap-map-card')].map(n=>[n.dataset.task,parseFloat(n.style.left),parseFloat(n.style.top)])}`);
  /** The rail or the board at this width, as a host shows it. */
  const show = (surface: Surface, width: number) => evaluate(`(()=>{const n=document.querySelector('section[data-frame=${surface}]');n.style.contentVisibility='';qa.show([${js(surface)}],${width});return true})()`);
  /** A closed panel as OpenChamber keeps it: mounted at the size it had, and not rendered. */
  const close = (surface: Surface) => evaluate(`(()=>{document.querySelector('section[data-frame=${surface}]').style.contentVisibility='hidden';return true})()`);
  const load = async (surface: Surface, plan: string, tasks: number) => {
    const seq = await evaluate<number>(`(()=>{qa.railPreferences={'rail-plan:M':'source-alpha/${plan}'};const s=qa.reload(${js(surface)});qa.context('M');return s})()`);
    await wait(surface, `qa.loaded[${js(surface)}]===${seq}`);
    if (surface === 'page') { await wait(surface, `d.querySelector('[data-testid="plan-row-${plan}"]')`); await guest(surface, `d.querySelector('[data-testid="plan-row-${plan}"]').click();return true`); }
    await wait(surface, `${region}?.dataset.current==='true'&&d.querySelectorAll('.ap-map-card').length>=${tasks}`);
  };
  const shot = async (name: string) => { const png = await c.send('Page.captureScreenshot', { format: 'png' }); writeFileSync(join(artifacts, `${name}.png`), Buffer.from(png.data, 'base64')); };
  const near = (a: Drawn, b: Drawn) => Math.abs(a.zoom - b.zoom) < .005 && Math.abs(a.x - b.x) <= 2 && Math.abs(a.y - b.y) <= 2;
  /** The three tasks of the first step stand under one another. */
  const across = ({ cards }: Drawn) => cards.slice(0, 3).every(([, x]) => x === cards[0]![1]);
  const facts = ({ cards, ...rest }: Drawn) => ({ ...rest, first: cards.slice(0, 4) });

  await openPage(c, `http://127.0.0.1:${fx.port}/`);
  await evaluate(`(()=>{const n=document.createElement('meta');n.name='viewport';n.content='width=device-width,initial-scale=1';document.head.append(n);document.querySelectorAll('section').forEach(n=>{n.style.margin='0';n.querySelector('h1').hidden=true;n.querySelector('iframe').style.height='844px'});return true})()`);
  for (const touch of [false, true]) {
    await c.send('Emulation.setDeviceMetricsOverride', { width: touch ? 640 : 1120, height: 860, deviceScaleFactor: 1, mobile: touch });
    await c.send('Emulation.setTouchEmulationEnabled', { enabled: touch, maxTouchPoints: 5 });
    for (const surface of ['panel', 'page'] as const) for (const width of touch ? [390] : surface === 'page' ? [390, 1100] : [390]) {
      const name = `${surface}-${width}-${touch ? 'touch' : 'mouse'}`;
      // In view from the start: what the others are held to.
      await show(surface, width);
      await load(surface, 'P-many', 100); await frames(8);
      const usual = await drawn(surface);
      await shot(`${name}-usual`);

      // A report comes while the frame is hidden, and its graph is still being read when the frame is shown.
      await evaluate(`qa.show([],${width});true`);
      await wait(surface, 'd.body.getBoundingClientRect().width===0');
      // Without a size there is a picture of the plan, and no cards yet.
      await load(surface, 'P-many', 0);
      await evaluate(`qa.holds.push({tag:'late',path:'/v1/plan-graph',frame:${js(surface)}});true`);
      report();
      await wait(surface, `qa.held.length===1&&${region}.dataset.current!=='true'`);
      await show(surface, width);
      await wait(surface, `${viewport}?.clientWidth>0&&d.querySelectorAll('.ap-map-card').length===100`); await frames(8);
      const checking = await drawn(surface);
      await shot(`${name}-while-read`);
      await evaluate(`qa.release('late');true`);
      await wait(surface, `${region}.dataset.current==='true'`); await frames(8);
      const opened = await drawn(surface);
      await shot(`${name}-opened`);
      check(`${name}:shown-while-a-report-is-read-opens-on-current-work`, checking.current !== 'true' && usual.zoom >= .8 && opened.zoom === usual.zoom && opened.whole.includes('M-3-0'), { usual: facts(usual), checking: facts(checking), opened: facts(opened) });

      // A map in view, not moved since: its canvas changes a little while the next report is being read.
      await evaluate(`qa.holds.push({tag:'late',path:'/v1/plan-graph',frame:${js(surface)}});true`);
      report();
      await wait(surface, `qa.held.length===1&&${region}.dataset.current!=='true'`);
      await show(surface, width - 12); await frames(8);
      await evaluate(`qa.release('late');true`);
      await wait(surface, `${region}.dataset.current==='true'`); await frames(8);
      const narrower = await drawn(surface);
      await shot(`${name}-resized-while-read`);
      check(`${name}:resized-while-a-report-is-read-stays-on-current-work`, narrower.width === opened.width - 12 && narrower.zoom >= .8 && narrower.whole.length > 0, facts(narrower));
      await show(surface, width); await frames(8);

      // From then on it is the reader's, also when that happens again.
      await guest(surface, `d.querySelector('[data-testid="map-zoom-out"]').click();return true`); await frames(3);
      const moved = await drawn(surface);
      await evaluate(`qa.show([],${width});qa.holds.push({tag:'late',path:'/v1/plan-graph',frame:${js(surface)}});true`);
      report();
      await show(surface, width);
      // A browser that calls such a frame hidden lets it read only now.
      await wait(surface, `qa.held.length===1&&${region}.dataset.current!=='true'`); await frames(8);
      await evaluate(`qa.release('late');true`);
      await wait(surface, `${region}.dataset.current==='true'`); await frames(8);
      check(`${name}:a-moved-view-stays`, moved.zoom < opened.zoom && near(await drawn(surface), moved), { moved: facts(moved), now: facts(await drawn(surface)) });

      if (width !== 390) continue;
      // The work moves on in a closed frame, and the frame comes back in the size it had.
      const work = (from: string, to: string) => fx!.reportMap('P-many', { op: 'change', changes: [{ id: from, status: 'pending' }, { id: to, status: 'working' }] });
      await close(surface);
      await load(surface, 'P-many', 100); await new Promise(resolve => setTimeout(resolve, 300));
      const before = await drawn(surface);
      work('M-3-0', 'M-8-0');
      await wait(surface, `${region}.dataset.current==='true'&&d.querySelector('.ap-map-card[data-task="M-8-0"]').dataset.status==='working'`);
      await show(surface, width); await frames(12);
      const after = await drawn(surface);
      await shot(`${name}-moved-on-opened`);
      check(`${name}:opens-on-the-work-of-the-moment-it-is-seen`, before.whole.includes('M-3-0') && after.zoom >= before.zoom * .9 && after.whole.includes('M-3-1') && after.whole.includes('M-3-2'), { before: facts(before), after: facts(after) });
      work('M-8-0', 'M-3-0');
      await wait(surface, `${region}.dataset.current==='true'&&d.querySelector('.ap-map-card[data-task="M-3-0"]').dataset.status==='working'`); await frames(8);
      check(`${name}:and-then-stays-there`, near(await drawn(surface), after), facts(await drawn(surface)));

      // The keyboard reaches a card while the report is being read: the card stays in view when the map opens.
      await evaluate(`qa.show([],${width});true`); await wait(surface, 'd.body.getBoundingClientRect().width===0');
      await load(surface, 'P-many', 0);
      await evaluate(`qa.holds.push({tag:'late',path:'/v1/plan-graph',frame:${js(surface)}});true`);
      report();
      await wait(surface, `qa.held.length===1&&${region}.dataset.current!=='true'`);
      await show(surface, width);
      await wait(surface, `${viewport}?.clientWidth>0&&d.querySelectorAll('.ap-map-card').length===100`); await frames(8);
      await evaluate(`frame(${js(surface)}).focus();true`);
      await guest(surface, `d.querySelector('.ap-map-card[data-task="M-0-0"]').focus();return true`); await frames(3);
      await evaluate(`qa.release('late');true`);
      await wait(surface, `${region}.dataset.current==='true'`); await frames(8);
      const focused = await guest(surface, `const n=d.activeElement,r=n.getBoundingClientRect(),v=${viewport}.getBoundingClientRect();return {task:n.dataset.task,whole:r.left>=v.left&&r.right<=v.right&&r.top>=v.top&&r.bottom<=v.bottom}`), zoom = (await drawn(surface)).zoom;
      await shot(`${name}-focused-opened`);
      check(`${name}:a-focused-card-stays-in-view`, focused.task === 'M-0-0' && focused.whole && zoom >= .8, { ...focused, zoom });

      // A plan drawn in a closed frame that is then opened in another size.
      const height = (px: number) => evaluate(`(()=>{frame(${js(surface)}).style.height='${px}px';return true})()`), reached = (px: number) => wait(surface, `w.innerHeight===${px}`);
      await show(surface, 600); await wait(surface, 'w.innerWidth===600'); await height(560); await reached(560);
      await load(surface, 'P-lanes', LANES.length); await frames(8);
      const low = await drawn(surface);
      await shot(`${name}-other-size-usual`);
      await height(960); await reached(960);
      await load(surface, 'P-lanes', LANES.length); await frames(8);
      const high = await drawn(surface);
      await height(560); await reached(560); await frames(8);
      const resized = await drawn(surface);
      await height(960); await reached(960);
      await close(surface);
      await load(surface, 'P-lanes', LANES.length); await new Promise(resolve => setTimeout(resolve, 300));
      const closed = await drawn(surface);
      await height(560);
      await show(surface, 600); await reached(560); await frames(8);
      const reopened = await drawn(surface);
      await shot(`${name}-other-size-opened`);
      await height(844); await reached(844);
      check(`${name}:closed-frame-is-laid-out-at-its-old-size`, closed.height === high.height && closed.height > low.height, facts(closed));
      check(`${name}:opened-in-another-size-as-if-it-opened-there`, JSON.stringify(reopened.cards) === JSON.stringify(low.cards) && reopened.zoom === low.zoom, { low: facts(low), reopened: facts(reopened) });
      check(`${name}:a-map-in-view-keeps-its-arrangement`, across(low) && !across(high) && !across(resized), { high: facts(high), resized: facts(resized) });
    }
  }
  check('console', c.errors.length === 0, c.errors);
  writeFileSync(join(artifacts, 'map-first-shown.json'), JSON.stringify({ evidence: 'Synthetic host, source guests, disposable service; not native host', checks }, null, 2));
  const failed = checks.filter(n => !n.pass).length;
  console.log(JSON.stringify({ checks: checks.length, failed }));
  if (failed) process.exitCode = 1;
} finally {
  await browser?.stop(); await fx?.stop(); assets.dispose(); rmSync(scratch, { recursive: true, force: true });
}
