// Fixture-only rendered QA of the "Since you last looked" line and details (return-summary-view.ts)
// in an isolated headless Chromium: 390 px rail column and 190 px Work Status card, en/ru/zh-CN,
// light and dark, real keyboard and touch input. No service, host, panel/status wiring or storage:
// it does not certify the owner's acknowledgement, a native host or screen-reader speech.
// node --experimental-strip-types tests/browser/return-summary-view-qa.ts <artifact-directory>
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { javascriptLiteral } from '../../shared/javascript-literal.ts';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const output = process.argv[2];
if (!output) throw Error('Pass an artifact directory.');
mkdirSync(output, { recursive: true });
const cache = join(homedir(), '.cache/ms-playwright');
const candidates = [process.env.CHROMIUM_PATH ?? '', ...(existsSync(cache) ? readdirSync(cache).filter(n => /^chromium-\d+$/.test(n)).sort().reverse().map(n => join(cache, n, 'chrome-linux64/chrome')) : []), '/usr/bin/chromium', '/usr/bin/google-chrome'];
const executable = candidates.find(p => p && existsSync(p));
if (!executable) throw Error('No installed Chromium; this test never downloads a browser.');
const work = mkdtempSync(join(tmpdir(), 'return-summary-view-qa-'));
execFileSync('bun', ['node_modules/@openchamber/sdk/scripts/bundle-guest.ts', 'tests/browser/return-summary-view-guest.ts', join(work, 'main.js')], { stdio: 'pipe' });
const bundle = readFileSync(join(work, 'main.js'));
const server = createServer((req, res) => {
  if (req.url?.startsWith('/main.js')) { res.setHeader('content-type', 'text/javascript'); res.end(bundle); return; }
  res.setHeader('content-type', 'text/html');
  res.end('<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Return summary QA</title><body><script src="/main.js"></script></body></html>');
});
await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
const origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
const profile = join(work, 'profile');
const chrome = spawn(executable, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-background-networking', '--disable-sync', '--hide-scrollbars', '--window-size=1400,1000', 'about:blank'], { stdio: 'ignore' });
const results: { id: string; pass: boolean; facts?: unknown }[] = [];
let ws: WebSocket | undefined;
let failure: string | null = null;
try {
  for (let n = 0; !existsSync(join(profile, 'DevToolsActivePort')) && n < 200; n++) await new Promise(r => setTimeout(r, 50));
  const port = Number(readFileSync(join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0]);
  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  ws = new WebSocket(targets.find((t: any) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise<void>((ok, fail) => { ws!.onopen = () => ok(); ws!.onerror = () => fail(Error('Browser connection failed.')); });
  let next = 0, runtimeErrors = 0;
  const pending = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void }>();
  ws.onmessage = e => { const m = JSON.parse(String(e.data)), p = pending.get(m.id); if (p) { pending.delete(m.id); m.error ? p.reject(Error(m.error.message)) : p.resolve(m.result); } else if (m.method === 'Runtime.exceptionThrown') runtimeErrors++; };
  const send = (method: string, params: object = {}) => new Promise<any>((ok, fail) => { const id = ++next; pending.set(id, { resolve: ok, reject: fail }); ws!.send(JSON.stringify({ id, method, params })); });
  const evaluate = async <T = any>(expression: string): Promise<T> => { const r = await send('Runtime.evaluate', { expression: `(async()=>{const d=document;${expression}})()`, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description ?? 'Browser expression failed'); return r.result.value; };
  const check = (id: string, pass: boolean, facts?: unknown) => { results.push({ id, pass, ...(facts === undefined ? {} : { facts }) }); if (!pass) throw Error(`Failed: ${id} ${JSON.stringify(facts ?? '')}`); };
  const settle = () => evaluate('await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));return true');
  const codes: Record<string, number> = { Enter: 13, Tab: 9, Escape: 27, ' ': 32 };
  const key = async (k: string, shift = false) => {
    const base = { key: k, code: k === ' ' ? 'Space' : k, windowsVirtualKeyCode: codes[k] ?? 0, modifiers: shift ? 8 : 0 };
    await send('Input.dispatchKeyEvent', { type: 'keyDown', ...base, ...(k === 'Enter' ? { text: '\r' } : k === ' ' ? { text: ' ' } : {}) });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', ...base });
    await settle();
  };
  const at = (selector: string) => evaluate<[number, number]>(`const n=d.querySelector(${javascriptLiteral(selector)});if(!n)throw Error('Missing '+${javascriptLiteral(selector)});const a=n.getBoundingClientRect();return [a.x+Math.min(20,a.width/2),a.y+a.height/2]`);
  const tap = async (selector: string) => {
    const [x, y] = await at(selector);
    await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await settle();
  };
  const focused = () => evaluate<string | null>('return d.activeElement?.closest("[data-testid]")?.dataset.testid ?? null');
  const shot = async (name: string, selector: string) => {
    const clip = await evaluate(`const r=d.querySelector(${javascriptLiteral(selector)}).getBoundingClientRect();return {x:Math.max(0,r.x-8),y:Math.max(0,r.y-8),width:r.width+16,height:r.height+16,scale:1}`);
    const { data } = await send('Page.captureScreenshot', { format: 'png', clip, captureBeyondViewport: true });
    writeFileSync(join(output, `${name}.png`), Buffer.from(data, 'base64'));
  };
  await send('Runtime.enable');
  await send('Page.enable');

  for (const theme of ['light', 'dark'] as const) {
    await send('Page.navigate', { url: `${origin}/?theme=${theme}` });
    for (let n = 0; n < 100 && !(await evaluate('return !!window.awayQa').catch(() => false)); n++) await new Promise(r => setTimeout(r, 50));
    await settle();
    await shot(`rail-390-${theme}`, '[data-gallery="panel"]');
    await shot(`status-190-${theme}`, '[data-gallery="status"]');
    // Reflow: nothing wider than its surface, no clipped line, every language.
    const overflow = await evaluate(`return [...d.querySelectorAll('[data-gallery] .ap')].filter(a=>a.scrollWidth>a.clientWidth+1||[...a.querySelectorAll('*')].some(n=>n.getBoundingClientRect().right>a.getBoundingClientRect().right+0.5)).map(a=>a.closest('.qa-col').dataset.language+' '+a.dataset.surface+' '+a.dataset.sample)`);
    check(`${theme}:no-horizontal-overflow`, overflow.length === 0, overflow);
    const hidden = await evaluate(`return [...d.querySelectorAll('[data-sample="first visit (hidden)"]')].every(a=>!a.querySelector('[data-testid="return-summary"]'))`);
    check(`${theme}:hidden-paints-nothing`, hidden);
    const statusHeights = await evaluate(`return [...d.querySelectorAll('[data-gallery="status"] [data-testid="return-summary"]')].map(n=>[n.closest('.qa-col').dataset.language,n.closest('.ap').dataset.sample,Math.round(n.getBoundingClientRect().height)])`);
    // The closed line wraps to at most three lines; open details leave room for the card's title,
    // bar and Open progress under the host's 480 px section maximum.
    check(`${theme}:status-line-compact`, statusHeights.filter((h: any[]) => !String(h[1]).startsWith('details')).every((h: any[]) => h[2] <= 62), statusHeights);
    check(`${theme}:status-details-bounded`, statusHeights.filter((h: any[]) => String(h[1]).startsWith('details')).every((h: any[]) => h[2] <= 340), statusHeights);
    const railLines = await evaluate(`return [...d.querySelectorAll('[data-gallery="panel"] [data-testid="return-summary-line"]')].map(n=>[n.closest('.qa-col').dataset.language,Math.round(n.getBoundingClientRect().height)])`);
    check(`${theme}:rail-line-two-lines`, railLines.every((h: any[]) => h[1] <= 45), railLines);
    const lineFacts = await evaluate(`const l=d.querySelector('[data-gallery="panel"] [data-language="en"] [data-sample="partial"] [data-testid="return-summary-line"]');return {text:l.textContent,expanded:l.getAttribute('aria-expanded'),described:d.getElementById(l.getAttribute('aria-describedby'))?.textContent}`);
    check(`${theme}:partial-qualified`, /^2\+\stasks done, 1\+\sblocked since you last looked$/.test(lineFacts.text) && lineFacts.expanded === 'false' && /Counts may be higher/.test(lineFacts.described ?? ''), lineFacts);
    const detailsCopy = await evaluate<{ counts: string[]; note: string }>(`const a=d.querySelector('[data-gallery="panel"] [data-language="en"] [data-sample="details · saved"]');return {counts:[...a.querySelectorAll('.ap-return-count > span:last-child')].map(n=>n.textContent.replace(/\\s/g,' ')),note:a.querySelector('.ap-return-per-change').textContent}`);
    check(`${theme}:details-use-task-wording-and-keep-note`, detailsCopy.counts.sort().join(', ') === '1 blocked, 2 tasks done' && detailsCopy.note === 'Counted per recorded change, not per task.', detailsCopy);
  }

  // Live stand-in (light theme from the last pass is dark; reload light for interaction shots).
  await send('Page.navigate', { url: `${origin}/?theme=light` });
  for (let n = 0; n < 100 && !(await evaluate('return !!window.awayQa').catch(() => false)); n++) await new Promise(r => setTimeout(r, 50));
  await settle();
  await evaluate('d.body.focus();return true');
  await key('Tab');
  check('keyboard:tab-reaches-line', await focused() === 'return-summary-line');
  check('keyboard:visible-focus-ring', await evaluate(`return getComputedStyle(d.activeElement).outlineStyle!=='none'`));
  await key('Enter');
  check('keyboard:enter-opens-trusted', await evaluate(`return awayQa.calls.at(-1).action==='open'&&awayQa.calls.at(-1).trusted===true&&awayQa.view().state==='details'`));
  check('keyboard:focus-stays-on-expanded-line', await focused() === 'return-summary-line' && await evaluate(`return d.activeElement.getAttribute('aria-expanded')==='true'&&!!d.getElementById(d.activeElement.getAttribute('aria-controls'))`));
  await evaluate(`awayQa.save('failed');return true`); await settle();
  await shot('live-failed-light', '#live');
  check('error:failed-save-readable', await evaluate(`const s=d.querySelector('#live [data-testid="return-summary-save"]');return s.dataset.save==='failed'&&s.dataset.tone==='error'&&d.querySelectorAll('#live [data-testid="return-summary-plan"]').length===2&&!!d.querySelector('#live [data-testid="return-summary-retry"] button')`));
  await key('Tab');
  check('keyboard:tab-to-retry', await focused() === 'return-summary-retry');
  await key(' ');
  check('error:retry-trusted-pending', await evaluate(`return awayQa.calls.at(-1).action==='retry'&&awayQa.calls.at(-1).trusted===true&&awayQa.view().save==='pending'`));
  check('error:retry-focus-to-close', await focused() === 'return-summary-close', await focused());
  await evaluate(`awayQa.save('failed');return true`); await settle();
  await key('Escape');
  check('keyboard:escape-closes', await evaluate(`return awayQa.calls.at(-1).action==='close'&&awayQa.view().state==='summary'`));
  check('keyboard:close-returns-to-line', await focused() === 'return-summary-line');
  await key('Enter');
  await evaluate(`awayQa.save('saved');return true`); await settle();
  await shot('live-saved-light', '#live');
  check('saved:details-stay-readable', await evaluate(`return awayQa.view().state==='details'&&d.querySelectorAll('#live [data-testid="return-summary-plan"]').length===2&&d.querySelector('#live [data-testid="return-summary-save"]').dataset.save==='saved'`));
  await key('Tab');
  check('keyboard:tab-to-close', await focused() === 'return-summary-close');
  await key('Enter');
  check('saved:line-gone-focus-fallback', await evaluate(`return awayQa.view().state==='hidden'&&!d.querySelector('#live [data-testid="return-summary"]')`) && await focused() === 'plan-title', await focused());
  // Script clicks report untrusted activation; the owner decides (here: nothing opens).
  await evaluate(`awayQa.set('complete');return true`); await settle();
  await evaluate(`d.querySelector('#live [data-testid="return-summary-line"]').click();return true`); await settle();
  check('activation:script-click-untrusted', await evaluate(`return awayQa.calls.at(-1).trusted===false&&awayQa.view().state==='summary'`));

  // Touch on a coarse-pointer phone width: 44 px targets and a tap opens details.
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'pointer', value: 'coarse' }, { name: 'any-pointer', value: 'coarse' }, { name: 'hover', value: 'none' }] });
  await settle();
  check('touch:line-44px', await evaluate(`return d.querySelector('#live [data-testid="return-summary-line"]').getBoundingClientRect().height>=44`));
  await tap('#live [data-testid="return-summary-line"]');
  check('touch:tap-opens-trusted', await evaluate(`return awayQa.calls.at(-1).action==='open'&&awayQa.calls.at(-1).trusted===true&&awayQa.view().state==='details'`));
  await evaluate(`awayQa.save('failed');return true`); await settle();
  check('touch:actions-44px', await evaluate(`return [...d.querySelectorAll('#live .ap-return-actions button')].every(b=>b.getBoundingClientRect().height>=44)`));
  await send('Emulation.clearDeviceMetricsOverride');
  await send('Emulation.setTouchEmulationEnabled', { enabled: false });
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'forced-colors', value: 'active' }] });
  await settle();
  await shot('live-forced-colors', '#live');
  check('forced-colors:card-edge', await evaluate(`return getComputedStyle(d.querySelector('#live .ap-return')).borderTopStyle==='solid'`));
  await send('Emulation.setEmulatedMedia', { features: [] });
  check('no-runtime-errors', runtimeErrors === 0, runtimeErrors);
} catch (error) {
  failure = error instanceof Error ? error.message : String(error);
} finally {
  ws?.close();
  chrome.kill('SIGKILL');
  server.close();
  rmSync(work, { recursive: true, force: true });
  writeFileSync(join(output, 'results.json'), JSON.stringify({ failure, results }, null, 2));
}
console.log(JSON.stringify({ failure, passed: results.filter(r => r.pass).length, results: results.length, artifacts: resolve(output) }));
if (failure) process.exit(1);
