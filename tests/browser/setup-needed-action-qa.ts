// Rail and board while setup is not done: each says so and offers one Set up action that opens Setup.
// Runs the real built service, unconfigured, in a disposable profile (no live profile, no model),
// behind the synthetic SDK shell. The shell relays each guest request to the service and this driver
// records what the service actually received, so "reads status only" is asserted on the wire.
// Prerequisite: bun run build:all
// Usage: node --experimental-strip-types tests/browser/setup-needed-action-qa.ts --chromium <path> --artifacts <dir> [--captures <dir> --label before|after] [--source]
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { join, resolve } from 'node:path';
import { javascriptLiteral as js } from '../../shared/javascript-literal.ts';
import { isolatedEnvironment } from '../fixtures/managed.ts';
import { startLanguageFixture } from './interface-language-fixture.ts';
import { chromiumPath, launchChromium } from './phone-cdp.ts';

const arg = (name: string) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined; };
const artifacts = arg('--artifacts'), captures = arg('--captures'), label = arg('--label') ?? 'run';
if (!artifacts) throw Error('Pass --artifacts <dir>');
mkdirSync(artifacts, { recursive: true });
if (captures) mkdirSync(captures, { recursive: true });
const results: { id: string; pass: boolean; facts?: unknown }[] = [];
// Record every failure and keep going, so one run reports the whole defect.
const check = (id: string, pass: boolean, facts?: unknown) => { results.push({ id, pass, facts }); if (!pass) console.error(`FAIL ${id}: ${JSON.stringify(facts)}`); };

const WORDS = {
  en: { action: 'Set up', title: 'Agent Progress is not set up yet', help: 'Connect it to OpenCode to start showing plans.', picker: 'Opening a plan or task shows its current plan. It never starts, assigns or completes work.', setup: 'Setup' },
  ru: { action: 'Настроить', title: 'Agent Progress ещё не настроен', help: 'Подключите его к OpenCode, чтобы видеть планы.', picker: 'Открытие плана или задачи показывает текущий план. Это не запускает, не назначает и не завершает работу.', setup: 'Настройка' },
  'zh-CN': { action: '开始设置', title: '尚未设置 Agent Progress', help: '连接 OpenCode 即可显示计划。', picker: '打开计划或任务只会显示其当前计划，不会启动、分配或完成工作。', setup: '设置' },
} as const;
const TOKEN = 'fixture-only';

const root = mkdtempSync('/tmp/opencode/setup-needed-action-qa-');
let service: ReturnType<typeof spawn> | undefined, fixture: Awaited<ReturnType<typeof startLanguageFixture>> | undefined, browser: Awaited<ReturnType<typeof launchChromium>> | undefined;
let failure: string | null = null;
const served: { method: string; path: string }[] = [];
try {
  const env = isolatedEnvironment(root);
  const reservation = createServer(); reservation.listen(0, '127.0.0.1'); await once(reservation, 'listening');
  const port = (reservation.address() as { port: number }).port; await new Promise<void>(r => reservation.close(() => r()));
  service = spawn(process.execPath, [resolve('build/service/main.js')], { env: { ...env, OPENCHAMBER_SERVICE_PORT: String(port), OPENCHAMBER_SERVICE_TOKEN: TOKEN }, stdio: 'ignore' });
  const call = (method: string, path: string, query?: Record<string, string>, body?: string) =>
    fetch(`http://127.0.0.1:${port}${path}${query && Object.keys(query).length ? `?${new URLSearchParams(query)}` : ''}`, { method, headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' }, ...(body === undefined ? {} : { body }) });
  // /health reports 'starting' until the first data request is admitted (what any guest read does); the state under test is 'unconfigured'.
  for (const end = Date.now() + 10_000;;) {
    try { await call('GET', '/v1/plans'); break; } catch {}
    if (Date.now() > end) throw Error('Service did not start');
    await new Promise(r => setTimeout(r, 100));
  }
  let health: any;
  for (const end = Date.now() + 10_000;;) {
    try { const r = await call('GET', '/health'); if (r.ok && (health = await r.json()).state !== 'starting') break; } catch {}
    if (Date.now() > end) throw Error('Service did not settle');
    await new Promise(r => setTimeout(r, 100));
  }
  check('real-service-is-unconfigured', health.state === 'unconfigured' && health.ready === false, health);
  const plans = await call('GET', '/v1/plans');
  check('real-service-data-routes-refuse', plans.status === 503, { status: plans.status, body: await plans.text() });

  fixture = await startLanguageFixture({
    source: process.argv.includes('--source'),
    service: async q => {
      served.push({ method: q.method, path: q.path });
      const r = await call(q.method, q.path, q.query, q.body);
      return { status: r.status, body: await r.text() };
    },
  });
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
    const ok = await evaluate(`(async()=>{const end=performance.now()+10000;while(performance.now()<end){try{const w=frame(${js(surface)}).contentWindow,d=w.document;if(${condition})return true}catch{}await new Promise(r=>requestAnimationFrame(r))}return false})()`);
    if (!ok) throw Error(`Timed out (${surface}): ${condition}; ` + await guest(surface, 'return d.body.innerText.slice(0,600)'));
  };
  let width = 390;
  const viewport = async (w: number, height = 844) => {
    width = w;
    await c.send('Emulation.setDeviceMetricsOverride', { width: w, height, deviceScaleFactor: 1, mobile: w <= 390 });
    await c.send('Emulation.setTouchEmulationEnabled', { enabled: w <= 390 });
  };
  const click = async (surface: string, selector: string) => {
    await guest(surface, `d.querySelector(${js(selector)})?.scrollIntoView({block:'center'});return true`);
    await guest(surface, 'return new Promise(r=>w.requestAnimationFrame(()=>w.requestAnimationFrame(r)))');
    const [x, y] = await guest<[number, number]>(surface, `const n=d.querySelector(${js(selector)});if(!n)throw Error('Missing control');const r=n.getBoundingClientRect(),o=w.frameElement.getBoundingClientRect();return [o.x+r.x+r.width/2,o.y+r.y+r.height/2]`);
    if (width <= 390) {
      await c.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, radiusX: 2, radiusY: 2, force: 1, id: 1 }] });
      await c.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } else for (const type of ['mousePressed', 'mouseReleased']) await c.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
  };
  const shot = async (name: string) => {
    if (!captures) return;
    const png = await c.send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width, height: 640, scale: 1 } });
    writeFileSync(join(captures, `${label}-${name}.png`), Buffer.from(png.data, 'base64'));
  };

  const action = '[data-testid="setup-needed"] [data-testid="setup-needed-action"] button';
  for (const theme of ['light', 'dark'] as const) for (const locale of ['en', 'ru', 'zh-CN'] as const) for (const [surface, sizes] of [['panel', [390, 375, 320]], ['page', [1180, 390, 375]]] as const) for (const size of sizes) {
    const id = `${surface}-${size}-${theme}-${locale}`, words = WORDS[locale];
    await c.send('Page.navigate', { url: `http://127.0.0.1:${fixture.port}/` });
    await viewport(size);
    await wait(surface, `!!d.querySelector('[data-testid="settings-trigger"]')`);
    if (theme === 'dark') await evaluate(`qa.dark();document.body.style.background='#191b20';true`);
    const phone = size <= 390;
    const url = await evaluate<string>(`qa.seed(undefined);Object.assign(qa.ctx,{locale:${js(locale)},device:{formFactor:${js(phone ? 'phone' : 'desktop')},pointer:${js(phone ? 'coarse' : 'fine')},insets:{top:0,right:0,bottom:0,left:0},keyboard:0}});qa.show(${js(surface)},${size});qa.reload(${js(surface)});frame(${js(surface)}).src`);
    await wait(surface, `w.location.href===${js(url)} && d.documentElement.lang===${js(locale)} && !!d.querySelector('[data-testid="setup-needed"]')`);
    const facts = await guest<any>(surface, `const box=d.querySelector('[data-testid="setup-needed"]'),btn=box.querySelectorAll('button'),b=btn[0]?.getBoundingClientRect();
      return {text:box.innerText,buttons:[...btn].map(x=>x.textContent.trim()),count:d.querySelectorAll('[data-testid="setup-needed-action"]').length,
        clipped:!!btn[0]&&btn[0].scrollWidth>btn[0].clientWidth+1,height:b?.height,fits:d.documentElement.scrollWidth<=d.documentElement.clientWidth&&(!b||(b.left>=0&&b.right<=w.innerWidth)),panelOpen:!!d.querySelector('[data-testid="surface-panel-setup"]')}`);
    await shot(`${surface}-${size}-${theme}-${locale}`);
    check(`${id}-says-setup-is-needed`, facts.text.includes(words.title), facts.text);
    check(`${id}-help-is-about-setup`, facts.text.includes(words.help) && !facts.text.includes(words.picker), facts.text);
    check(`${id}-one-set-up-action`, facts.count === 1 && facts.buttons.length === 1 && facts.buttons[0] === words.action, facts);
    check(`${id}-fits`, facts.fits && !facts.clipped, facts);
    if (facts.count) {
      if (phone) check(`${id}-touch-target`, facts.height >= 44, facts.height);
      const tree = await c.send('Page.getFrameTree');
      const frameId = tree.frameTree.childFrames.find((f: any) => f.frame.url.includes(`/ui/${surface}/`)).frame.id;
      const ax = await c.send('Accessibility.getFullAXTree', { frameId });
      check(`${id}-accessible-name`, ax.nodes.some((n: any) => n.role?.value === 'button' && n.name?.value === words.action), ax.nodes.filter((n: any) => n.role?.value === 'button').map((n: any) => n.name?.value));
    }
    if (!facts.count) continue;
    const mark = await evaluate<number>('qa.requests.length'), served0 = served.length;
    await click(surface, action);
    await wait(surface, `!!d.querySelector('[data-testid="surface-panel-setup"] [data-testid="setup-status-heading"]') &&
      parent.qa.responses.some(r=>r.request>=${mark} && r.surface===${js(surface)} && r.path==='/v1/setup' && r.status===200)`);
    const heading = await guest<boolean>(surface, `return d.activeElement===d.querySelector('[data-testid="surface-panel-heading"]')`);
    check(`${id}-opens-setup-panel`, heading, 'focus lands on the Setup heading');
    if (size === 390 || size === 1180) await shot(`${surface}-${size}-${theme}-${locale}-setup-open`);
    const sent = await evaluate<{ method: string; path: string }[]>(`qa.requests.slice(${mark}).filter(q=>q.surface===${js(surface)}).map(q=>({method:q.method,path:q.path}))`);
    const received = served.slice(served0);
    const readOnly = (list: { method: string; path: string }[]) => list.every(q => q.method === 'GET' && ['/health', '/v1/setup'].includes(q.path));
    check(`${id}-guest-requests-read-status-only`, sent.some(q => q.path === '/v1/setup') && readOnly(sent), sent);
    check(`${id}-service-received-no-mutation`, readOnly(received), received);
  }
  check('no-guest-errors', browser.page.errors.length === 0, browser.page.errors);
  check('whole-run-service-saw-only-reads', served.length > 0 && served.every(q => q.method === 'GET' && ['/health', '/v1/setup', '/v1/plans'].includes(q.path)), [...new Set(served.map(q => `${q.method} ${q.path}`))]);
} catch (error) { failure = String(error); }
finally {
  await browser?.stop(); await fixture?.stop();
  if (service && service.exitCode === null) { const exit = once(service, 'exit'); service.kill('SIGTERM'); setTimeout(() => service!.kill('SIGKILL'), 3000).unref(); await exit; }
  rmSync(root, { recursive: true, force: true });
  const pass = !failure && results.every(r => r.pass);
  writeFileSync(join(artifacts, 'results.json'), JSON.stringify({ pass, failure, results, limits: 'Real built service, unconfigured, disposable profile, behind a synthetic SDK shell; no native host.' }, null, 2));
  console.log(`${results.filter(r => r.pass).length}/${results.length} checks passed`);
  if (!pass) process.exitCode = 1;
}
if (failure) console.error(failure);
