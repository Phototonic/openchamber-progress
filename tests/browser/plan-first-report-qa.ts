// Rendered: a plan's second report brings the timeline in place of the row of what is next. The cards stay where they are.
// Usage: node --experimental-strip-types tests/browser/plan-first-report-qa.ts --chromium <binary> --artifacts <dir> [--source]
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdirSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { createProgressServer } from '../../service/server.ts';
import { javascriptLiteral as js } from '../../shared/javascript-literal.ts';
import { replayStart } from '../fixtures/plan-timeline.ts';
import { startLanguageFixture } from './interface-language-fixture.ts';
import { chromiumPath, launchChromium, openPage } from './phone-cdp.ts';

const arg = (name: string) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined; };
const artifacts = arg('--artifacts');
if (!artifacts) throw Error('Pass --artifacts <dir>');
mkdirSync(artifacts, { recursive: true });
const start = async () => {
  const f = replayStart(), service = createProgressServer(f.store, 'fixture-only');
  service.listen(0, '127.0.0.1'); await once(service, 'listening');
  return { f, base: `http://127.0.0.1:${(service.address() as AddressInfo).port}`, stop() { service.close(); service.closeAllConnections(); f.cleanup(); } };
};
let now = await start();
const fixture = await startLanguageFixture({ source: process.argv.includes('--source'), service: async r => {
  const reply = await fetch(`${now.base}${r.path}?${new URLSearchParams(r.query)}`, { method: r.method, headers: { authorization: 'Bearer fixture-only', ...(r.body ? { 'content-type': 'application/json' } : {}) }, ...(r.body ? { body: r.body } : {}) });
  return { status: reply.status, body: await reply.text() };
} });
let browser: Awaited<ReturnType<typeof launchChromium>> | undefined;
try {
  browser = await launchChromium(chromiumPath(arg('--chromium')));
  const c = browser.page;
  await c.send('Runtime.enable'); await c.send('Page.enable');
  const evaluate = async <T = any>(expression: string): Promise<T> => {
    const r = await c.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value as T;
  };
  await openPage(c, `http://127.0.0.1:${fixture.port}/`);
  await evaluate(`qa.context('M');true`);
  const results: unknown[] = [];
  for (const [surface, width, height] of [['page', 1440, 944], ['page', 1280, 800], ['panel', 1040, 1240], ['panel', 900, 900], ['panel', 430, 900]] as const) {
    const name = `${surface === 'page' ? 'board' : 'rail'}-${width}`;
    const guest = <T = any>(code: string) => evaluate<T>(`(()=>{const w=frame('${surface}').contentWindow,d=w.document,at=id=>d.querySelector('[data-testid="'+id+'"]');${code}})()`);
    const wait = async (condition: string) => {
      const ok = await evaluate(`(async()=>{const end=performance.now()+10000;while(performance.now()<end){try{const w=frame('${surface}').contentWindow,d=w.document,at=id=>d.querySelector('[data-testid="'+id+'"]');if(${condition})return true}catch{}await new Promise(r=>setTimeout(r,20))}return false})()`);
      assert.ok(ok, `${name}: ${condition}`);
    };
    const shot = async (what: string) => { const png = await c.send('Page.captureScreenshot', { format: 'png' }); writeFileSync(join(artifacts, `${name}-${what}.png`), Buffer.from(png.data, 'base64')); };
    now.stop(); now = await start();
    await c.send('Emulation.setDeviceMetricsOverride', { width: width + 24, height: height + 40, deviceScaleFactor: 1, mobile: false });
    const url = await evaluate<string>(`qa.show('${surface}',${width});frame('${surface}').style.height='${height}px';qa.reload('${surface}');frame('${surface}').src`);
    await wait(`w.location.href===${js(url)}&&!!at('plan-next')&&d.querySelectorAll('.ap-map-card').length===10`);
    const pause = () => evaluate(`new Promise(r=>setTimeout(()=>r(true),400))`);
    /** Where each card is on screen, the canvas, and the cards that are not whole in it. */
    const facts = () => guest<{ cards: Record<string, number[]>; canvas: number; top: number; cut: string[] }>(`const v=at('map-viewport').getBoundingClientRect(),cards={},cut=[];for(const n of d.querySelectorAll('.ap-map-card')){const r=n.getBoundingClientRect();
      cards[n.dataset.task]=[r.left-v.left,r.top-v.top,r.width].map(Math.round);if(r.left<v.left||r.right>v.right||r.top<v.top||r.bottom>v.bottom)cut.push(n.dataset.task)}return {cards,canvas:Math.round(v.height),top:Math.round(v.top),cut}`);
    await pause(); const before = await facts(); await shot('first');
    now.f.change(49, { id: 'format', status: 'done' }, { id: 'banner', status: 'working' }, { id: 'save', status: 'working' });
    await evaluate(`(async()=>{for(let i=0;i<200;i++){if(qa.tick('${surface}')[0])return true;await new Promise(r=>setTimeout(r,20))}throw Error('no refresh was scheduled')})()`);
    await wait(`!!at('replay-play')&&!at('replay-play').disabled`); await pause();
    const after = await facts(); await shot('second');
    results.push({ name, before, after });
    writeFileSync(join(artifacts, 'results.json'), JSON.stringify(results, null, 1));
    // On the rail the same report also brings the line of what changed since the last look, over the map, and the strip takes its height from
    // the canvas. A plan that was shown whole and still can be is then shown whole again, a little smaller where it must. One that is
    // opened on its current work keeps its size and moves up by no more than that line. The arrangement is the same either way.
    const ids = Object.keys(before.cards), [x, y, size] = before.cards[ids[0]], [toX, toY, toSize] = after.cards[ids[0]], scale = toSize / size, line = after.top - before.top;
    if (surface === 'page') assert.deepEqual(after.cards, before.cards, `${name}: the cards stay where they are`);
    else if (!before.cut.length && !after.cut.length) assert.ok(scale > .88 && scale <= 1, `${name}: whole again at ${scale} of its size`);
    else assert.ok(scale === 1 && toX === x && y - toY >= 0 && y - toY <= line, `${name}: ${before.cards[ids[0]]} / ${after.cards[ids[0]]}, a line of ${line}`);
    for (const id of ids) assert.ok(Math.abs(toX + (before.cards[id][0] - x) * scale - after.cards[id][0]) <= 3 && Math.abs(toY + (before.cards[id][1] - y) * scale - after.cards[id][1]) <= 3, `${name}: ${id} keeps its place in the plan`);
    if (name === 'rail-1040') assert.deepEqual([before.cut, after.cut], [[], []], `${name}: the plan is whole before and after`);
    for (const id of ['banner', 'save']) assert.ok(!after.cut.includes(id), `${name}: ${id}, which is in progress now, is whole`);
    assert.ok(after.canvas < before.canvas, `${name}: the timeline took its height from the canvas`);
  }
  assert.deepEqual(c.errors, []);
} finally { await browser?.stop(); await fixture.stop(); now.stop(); }
