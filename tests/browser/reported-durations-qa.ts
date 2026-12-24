// Reported durations QA in an isolated headless Chromium. A synthetic SDK shell loads the three
// guests (source-built with --source, else the tracked bundles) and relays their requests to the
// ACTUAL createProgressServer over HTTP, backed by a disposable synthetic Store. Report times are
// controlled by mocking Date only while each synthetic report is applied (minutes before now), so the
// service derives the spans itself. Not native-host proof; no live profile, host or model.
// Usage: node --experimental-strip-types tests/browser/reported-durations-qa.ts [--source] [--chromium <path>] --artifacts <dir>
//   writes results.json (checks), requests.json (bounded request metadata) and screenshots.
import { javascriptLiteral } from '../../shared/javascript-literal.ts';
import { spawn } from 'node:child_process';
import { createServer, type Server } from 'node:http';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { mock } from 'node:test';
import type { GuestRequest } from '@openchamber/sdk';
import type { ItemInput, Request, Status } from '../../shared/progress.ts';
import { createGuestAssets } from './source-guests.ts';
import { productionFixture } from '../fixtures/production.ts';
import { createProgressServer } from '../../service/server.ts';
import { FULL_HISTORY } from './plan-controls.ts';
import { openPage } from './phone-cdp.ts';

const arg = (name: string) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined; };
const artifacts = arg('--artifacts');
if (!artifacts) throw new Error('usage: reported-durations-qa.ts [--source] [--chromium <path>] --artifacts <dir>');
mkdirSync(artifacts, { recursive: true });
mkdirSync('/tmp/opencode', { recursive: true });

function findChromium() {
  const explicit = arg('--chromium') ?? process.env.CHROMIUM_PATH;
  if (explicit) return explicit;
  const cache = join(homedir(), '.cache', 'ms-playwright');
  const builds = existsSync(cache) ? readdirSync(cache).filter((d) => /^chromium-\d+$/.test(d)).sort((a, b) => Number(b.split('-')[1]) - Number(a.split('-')[1])) : [];
  for (const b of builds) { const p = join(cache, b, 'chrome-linux64', 'chrome'); if (existsSync(p)) return p; }
  for (const p of ['/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome']) if (existsSync(p)) return p;
  throw new Error('No installed Chromium found; pass --chromium (this driver never downloads one).');
}

// ------------------------------------------------------------------ actual service, synthetic store
const TOKEN = 'synthetic-rendered-token';
const f = productionFixture();
f.store.bindReads(f.source.id, true);
const service = createProgressServer(f.store, TOKEN);
await new Promise<void>((resolve) => service.listen(0, '127.0.0.1', resolve));
/** "09:00" of the scenario: thirty whole minutes before the run, so every report is in the past. */
const BASE = Math.floor((Date.now() - 30 * 60_000) / 60_000) * 60_000;
const revs = new Map<string, number>();
let oid = 0;
/** Apply one synthetic report as if it arrived `minute` minutes after BASE (Date mocked only during the call). */
function report(minute: number, input: Pick<Request, 'op' | 'plan'> & Partial<Request>) {
  mock.timers.enable({ apis: ['Date'], now: BASE + minute * 60_000 });
  try { revs.set(input.plan, f.store.apply({ oid: `qa-${++oid}`, rev: revs.get(input.plan) ?? 0, ...input } as Request, f.actor).rev); }
  finally { mock.timers.reset(); }
}
const task = (id: string, title: string, status: Status = 'pending'): ItemInput => ({ id, title, kind: 'task', status });
const change = (minute: number, changes: Record<string, Status>) => report(minute, { op: 'change', plan: 'P1', changes: Object.entries(changes).map(([id, status]) => ({ id, status })) });

// A second plan, closed with both reports at the same instant: no measurable plan span, and a done
// task without a working report.
report(-5, { op: 'start', plan: 'P2', title: 'Rotate archive keys', items: [task('u1', 'Archive old logs', 'done'), task('u2', 'Rotate signing keys')] });
report(-5, { op: 'finish', plan: 'P2', outcome: 'finished', changes: [{ id: 'u2', status: 'skipped' }] });
// A retained window with measured zero blocked time and no evidence for the full span.
report(-12, { op: 'start', plan: 'P4', title: 'Verify the archive index and reconcile outstanding records before the maintenance window closes', items: [task('index', 'Check archive index')] });
report(-11, { op: 'change', plan: 'P4', changes: [{ id: 'index', status: 'working' }] });
report(-10, { op: 'finish', plan: 'P4', outcome: 'finished', changes: [{ id: 'index', status: 'done' }] });
f.store.db.prepare('DELETE FROM contributions WHERE source=? AND plan=? AND revision=1').run(f.source.id, 'P4');
f.store.db.prepare('DELETE FROM revisions WHERE source=? AND plan=? AND revision=1').run(f.source.id, 'P4');
// The selected plan: the 8-minute example through a wait, a sub-minute task, an unknown and a skipped one.
report(0, { op: 'start', plan: 'P1', title: 'Release notes', items: [task('waited', 'Draft the release notes', 'working'), task('quick', 'Tag the build'), task('unknown', 'Check the download mirror'), task('skip', 'Optional benchmark run', 'working'), task('live', 'Publish the notes')] });
change(2, { waited: 'blocked' });
change(5, { waited: 'working', skip: 'skipped' });
change(6, { quick: 'working' });
change(6.5, { quick: 'done' });
change(8, { waited: 'done', unknown: 'done', live: 'working' });

// ------------------------------------------------------------------ synthetic SDK shell
const LIGHT = { background: '#fafafa', elevated: '#ffffff', foreground: '#202124', muted: '#64676e', subtle: '#74777e', border: '#dedfe3', hover: '#f0f1f3', selection: '#e7eefb', focus: '#376bc4', primary: '#316ac3', mutedSurface: '#f3f4f6', elevatedForeground: '#202124', active: '#e7e9ed', selectionForeground: '#173964', primaryForeground: '#ffffff', primaryText: '#24579e', successText: '#237044', warningText: '#855900', errorText: '#ad3030', infoText: '#24579e', success: '#27824d', warning: '#a66c00', error: '#c23d3d', info: '#316ac3', font: 'system-ui, sans-serif', mono: 'monospace', radius: '6px' };
const DARK = { ...LIGHT, background: '#191b20', elevated: '#24272e', foreground: '#e6e8ee', muted: '#a4a9b4', subtle: '#9298a4', border: '#414650', hover: '#343944', selection: '#293d60', focus: '#90b8ff', primary: '#83aff7', mutedSurface: '#24272e', elevatedForeground: '#e6e8ee', active: '#3b4350', selectionForeground: '#e0ebff', primaryText: '#a6c7ff', successText: '#86dca3', warningText: '#e8c372', errorText: '#ff9e9e', infoText: '#a6c7ff', success: '#6fc58c', warning: '#d9b367', error: '#ee8989', info: '#83aff7' };
const FRAMES = ['page', 'panel', 'status'] as const;
const PROJECT = { id: 'Alpha', name: 'Alpha', directory: '/fixture/Alpha' };
const SESSIONS = [{ id: 'M', title: 'Release session', parentId: null, projectId: PROJECT.id, directory: PROJECT.directory, createdAt: 1, updatedAt: 2, archivedAt: null, worktree: null, activity: 'idle', outcome: null, items: [] }];
const shellScript = `
const light=${JSON.stringify(LIGHT)},dark=${JSON.stringify(DARK)};
const frames=${JSON.stringify(FRAMES)},frame=f=>document.querySelector('iframe[data-frame="'+f+'"]');
const send=(f,m)=>frame(f)?.contentWindow?.postMessage({channel:'openchamber.sdk',v:1,...m},'*');
const project=${JSON.stringify(PROJECT)},sessions=${JSON.stringify(SESSIONS)};
window.frame=frame;
window.qa={session:null,locale:'en',mode:'light',requests:[],storage:new Map()};
const theme=()=>({mode:qa.mode,tokens:qa.mode==='dark'?dark:light});
const ready=f=>send(f,{type:'ready',payload:{theme:theme(),locale:qa.locale,directory:project.directory,session:qa.session?{id:qa.session}:null,surface:f,connection:{connected:true,account:'account-example'},settings:{},item:null}});
qa.context=id=>{qa.session=id;for(const f of frames){ready(f);send(f,{type:'directory',payload:{directory:project.directory}});send(f,{type:'session',payload:{session:id?{id}:null}})}};
qa.show=(list,width)=>{for(const n of document.querySelectorAll('section[data-frame]')){const on=list.includes(n.dataset.frame);n.style.display=on?'block':'none';if(on)n.style.width=width+'px'}};
qa.theme=mode=>{qa.mode=mode;const t=theme().tokens;document.body.style.background=t.background;document.body.style.color=t.foreground;frames.forEach(ready)};
qa.lang=l=>{qa.locale=l;frames.forEach(ready)};
const snapshot=q=>q.kind==='projects'?{kind:'projects',state:'ready',projects:[project]}:q.kind==='worktrees'?{kind:'worktrees',projectId:q.projectId,state:'ready',worktrees:[]}:{kind:'sessions',projectId:q.projectId,state:'ready',coverage:[],sessions:q.projectId===project.id?sessions:[]};
addEventListener('message',async e=>{
 const el=[...document.querySelectorAll('iframe')].find(x=>x.contentWindow===e.source),m=e.data;if(!el||m.channel!=='openchamber.sdk')return;const f=el.dataset.frame;
 const result=payload=>send(f,{type:'result',id:m.id,ok:true,payload});
 if(m.type==='hello')ready(f);
 else if(m.type==='workspace-subscribe'){result();send(f,{type:'workspace',payload:{subscriptionId:m.payload.subscriptionId,snapshot:snapshot(m.payload.query)}})}
 else if(m.type==='storage'){const q=m.payload,k=f+':'+q.key;if(q.op==='set')qa.storage.set(k,q.value);if(q.op==='delete')qa.storage.delete(k);result({storage:true,op:q.op,found:qa.storage.has(k),value:qa.storage.get(k),...(q.op==='keys'?{keys:[]}:{})})}
 else if(m.type==='service-request'){
  const q=m.payload;qa.requests.push({frame:f,method:q.method,path:q.path,durations:q.query?.reportedDurations??null,cursor:q.query?.cursor??null,plan:q.query?.plan??null,at:performance.now()});
  const r=await fetch('/service',{method:'POST',body:JSON.stringify(q)});result(await r.json());
 }else if(m.id)result();
});
`;
const shell = `<!doctype html><html><head><meta charset="utf-8"><title>Reported durations QA</title><style>html,body{margin:0;background:#fafafa;color:#202124;font:14px system-ui}main{display:flex;flex-wrap:wrap;align-items:flex-start}section{margin:12px;display:none}h1{font-size:13px;margin:0 0 8px}iframe{display:block;width:100%;height:1400px;border:0}section[data-frame=status] iframe{height:320px}</style></head><body><script>${shellScript}</script><main>${FRAMES.map((fr) => `<section data-frame="${fr}"><h1>Agent progress · ${fr}</h1><iframe data-frame="${fr}" title="${fr}" src="/ui/${fr}/index.html"></iframe></section>`).join('')}</main></body></html>`;

const assets = createGuestAssets({ source: process.argv.includes('--source') });
const servicePort = (service.address() as { port: number }).port;
let expireTaskCursor = false, rejectInsights = false;
const server: Server = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://127.0.0.1');
  try {
    if (url.pathname === '/') { res.setHeader('content-type', 'text/html; charset=utf-8'); res.end(shell); return; }
    const asset = assets.read(url.pathname);
    if (asset) { res.setHeader('content-type', url.pathname.endsWith('.js') ? 'text/javascript' : 'text/html'); res.end(asset); return; }
    if (url.pathname === '/service' && req.method === 'POST') {
      let body = ''; for await (const part of req) body += part;
      const q = JSON.parse(body) as GuestRequest;
      const target = new URL(q.path, `http://127.0.0.1:${servicePort}`);
      for (const [key, value] of Object.entries(q.query ?? {})) target.searchParams.set(key, String(value));
      if (expireTaskCursor && target.searchParams.has('older')) target.searchParams.set('older', 'expired');
      if (rejectInsights && target.searchParams.has('insights')) {
        res.setHeader('content-type', 'application/json');
        res.end(JSON.stringify({ status: 503, body: '{"error":"busy"}' })); return;
      }
      const reply = await fetch(target, { method: q.method, headers: { authorization: `Bearer ${TOKEN}`, ...(q.body ? { 'content-type': 'application/json' } : {}) }, ...(q.body ? { body: q.body } : {}) });
      res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ status: reply.status, body: await reply.text() })); return;
    }
    res.statusCode = url.pathname === '/favicon.ico' ? 204 : 404; res.end();
  } catch { res.statusCode = 500; res.end('{"error":"fixture-failed"}'); }
});
await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
const origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`;

// ------------------------------------------------------------------ CDP
type Cdp = { send: (method: string, params?: object) => Promise<any>; close: () => void; errors: string[] };
async function connect(url: string): Promise<Cdp> {
  const ws = new WebSocket(url);
  await new Promise<void>((resolve, reject) => { ws.onopen = () => resolve(); ws.onerror = () => reject(new Error('CDP connect failed')); });
  let next = 1;
  const waiting = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void }>();
  const errors: string[] = [];
  ws.onmessage = (event) => {
    const m = JSON.parse(String(event.data));
    const w = m.id && waiting.get(m.id);
    if (w) { waiting.delete(m.id); if (m.error) w.reject(new Error(m.error.message)); else w.resolve(m.result); }
    else if (m.method === 'Runtime.exceptionThrown') errors.push(String(m.params.exceptionDetails?.exception?.description ?? m.params.exceptionDetails?.text).slice(0, 300));
    else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push(String(m.params.args?.[0]?.value ?? 'console.error').slice(0, 300));
  };
  return { errors, send: (method, params = {}) => new Promise((resolve, reject) => { const id = next++; waiting.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })); }), close: () => ws.close() };
}

type Result = { id: string; pass: boolean; facts?: unknown };
const results: Result[] = [];
const shots: string[] = [];
function check(id: string, pass: boolean, facts?: unknown) {
  results.push({ id, pass, ...(facts === undefined ? {} : { facts }) });
  if (!pass) throw new Error(`${id} failed${facts === undefined ? '' : `: ${JSON.stringify(facts).slice(0, 900)}`}`);
}
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

const profile = mkdtempSync('/tmp/opencode/reported-durations-qa-');
const chrome = spawn(findChromium(), ['--headless=new', '--remote-debugging-port=0', '--remote-debugging-address=127.0.0.1', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-background-networking', '--disable-sync', '--hide-scrollbars', '--window-size=1320,1100', 'about:blank'], { stdio: 'ignore', detached: true });
let page: Cdp | null = null;
let browserVersion = '';
let requestLog: unknown[] = [];
let failure: string | null = null;
try {
  let devtools = '';
  for (const end = performance.now() + 15_000; performance.now() < end && !devtools;) {
    const p = join(profile, 'DevToolsActivePort');
    if (existsSync(p)) devtools = readFileSync(p, 'utf8').split('\n')[0];
    else await new Promise((r) => setTimeout(r, 100));
  }
  if (!devtools) throw new Error('Chromium did not start its DevTools endpoint.');
  browserVersion = (await (await fetch(`http://127.0.0.1:${devtools}/json/version`)).json() as { Browser: string }).Browser;
  const targets = await (await fetch(`http://127.0.0.1:${devtools}/json/list`)).json() as { type: string; webSocketDebuggerUrl: string }[];
  page = await connect(targets.find((t) => t.type === 'page')!.webSocketDebuggerUrl);
  const c = page;
  await c.send('Runtime.enable'); await c.send('Page.enable');
  await c.send('Emulation.setFocusEmulationEnabled', { enabled: true });
  await c.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  await openPage(c, `${origin}/`);

  const evaluate = async <T = any>(expression: string): Promise<T> => {
    const r = await c.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value as T;
  };
  const guest = <T = any>(fr: string, code: string) => evaluate<T>(`(()=>{const w=frame('${fr}').contentWindow,d=w.document;${code}})()`);
  const wait = async (fr: string, cond: string, what = cond, ms = 20_000) => {
    const ok = await evaluate<boolean>(`(async()=>{const end=performance.now()+${ms};while(performance.now()<end){try{const w=frame('${fr}').contentWindow,d=w.document;if(${cond})return true}catch{}await new Promise(r=>requestAnimationFrame(r));}return false})()`);
    if (!ok) throw new Error(`timed out waiting (${fr}): ${what}`);
  };
  const waitTop = async (cond: string, what = cond, ms = 20_000) => {
    const ok = await evaluate<boolean>(`(async()=>{const end=performance.now()+${ms};while(performance.now()<end){try{if(${cond})return true}catch{}await new Promise(r=>requestAnimationFrame(r));}return false})()`);
    if (!ok) throw new Error(`timed out waiting: ${what}`);
  };
  const settle = () => evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
  const point = (fr: string, selector: string) => evaluate<[number, number] | null>(`(()=>{const o=frame('${fr}'),n=o.contentDocument.querySelector(${javascriptLiteral(selector)});if(!n)return null;n.scrollIntoView({block:'center'});o.scrollIntoView({block:'nearest'});const r=n.getBoundingClientRect(),b=o.getBoundingClientRect();return [b.x+r.x+Math.min(16,r.width/2),b.y+r.y+Math.min(10,r.height/2)]})()`);
  const click = async (fr: string, selector: string) => {
    const p = await point(fr, selector);
    if (!p) throw new Error(`missing ${selector} in ${fr}`);
    for (const t of ['mouseMoved', 'mousePressed', 'mouseReleased']) await c.send('Input.dispatchMouseEvent', { type: t, x: p[0], y: p[1], button: 'left', clickCount: 1 });
  };
  /** Insights is an entry of the Plans menu: open the menu, then choose it. */
  const openInsights = async () => {
    await click('page', '[data-testid="plans-trigger"]');
    await wait('page', `!d.querySelector('[data-testid="plans-popup"]').hidden`, 'Plans menu opens');
    await click('page', '[data-testid="board-insights"]');
  };
  const show = async (list: string[], width: number) => { await evaluate(`qa.show(${javascriptLiteral(list)},${width});true`); for (const fr of list) await wait(fr, `w.innerWidth===${width}`, `${fr} width ${width}`); };
  const shot = async (fr: string, name: string, selector: string, pad = 10) => {
    // No leftover hover from the last pointer press in the capture.
    await c.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1300, y: 1090 });
    await guest(fr, `d.querySelector(${javascriptLiteral(selector)})?.scrollIntoView({block:'start'});return true`);
    await settle();
    const r = await evaluate<number[] | null>(`(()=>{const o=frame('${fr}'),b=o.getBoundingClientRect(),n=o.contentDocument.querySelector(${javascriptLiteral(selector)});if(!n)return null;const a=n.getBoundingClientRect();return [b.x+a.left+scrollX,b.y+a.top+scrollY,a.width,a.height]})()`);
    if (!r) throw new Error(`no ${selector} to capture in ${fr}`);
    const png = await c.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { x: Math.max(0, r[0] - pad), y: Math.max(0, r[1] - pad), width: r[2] + 2 * pad, height: Math.min(r[3] + 2 * pad, 3000), scale: 1 } });
    writeFileSync(join(artifacts, `${name}.png`), Buffer.from(png.data, 'base64'));
    shots.push(`${name}.png`);
  };
  const requests = () => evaluate<any[]>('qa.requests');
  // The relation head poll shares /v1/plan. Only a detail read requests the timing projection.
  const detailReads = async (fr: string) => (await requests()).filter((q) => q.frame === fr && q.path === '/v1/plan' && q.durations === '1').length;
  const noOverflow = (fr: string) => guest<{ ok: boolean; sw: number; cw: number; out: string[] }>(fr, `const cw=d.documentElement.clientWidth,sw=d.documentElement.scrollWidth,out=[...d.querySelectorAll('[data-testid="progress-root"] *')].filter(n=>{const r=n.getBoundingClientRect();return r.width>0&&!n.closest('.ap-sr')&&(r.right>cw+0.5||r.left<-0.5)}).map(n=>n.dataset.testid||n.className||n.tagName).slice(0,8);return {ok:sw<=cw&&!out.length,sw,cw,out}`);
  const art = (plan: string) => `article[data-testid="plan-${plan}"]`;
  /** The header phrase and every Done/Skipped row's figure, as rendered. */
  const reading = (fr: string, plan: string) => guest<any>(fr, `const a=d.querySelector('${art(plan)}');if(!a)return null;const h=d.querySelector('[data-testid="plan-reported-span"]');
    const row=id=>{const li=a.querySelector('li[data-testid="item-'+id+'"]');if(!li)return null;const t=li.querySelector('[data-testid="done-time-'+id+'"]');return {status:li.dataset.status,group:li.closest('[data-testid^="progress-group-"]')?.dataset.testid.slice(15)??null,text:t?[...t.childNodes].filter(n=>t.dataset.duration!=='unknown'||n.getAttribute?.('aria-hidden')!=='true').map(n=>n.textContent).join(''):null,visible:t?[...t.childNodes].filter(n=>!n.classList?.contains('ap-sr')).map(n=>n.textContent).join(''):null,duration:t?.dataset.duration??null,title:t?.title??null,line:li.querySelector('summary').textContent}};
    return {revision:a.dataset.revision,header:h?{text:h.textContent,duration:h.dataset.duration,title:h.title,tag:h.tagName}:null,rows:Object.fromEntries([...a.querySelectorAll('li[data-testid^="item-"]')].map(li=>li.dataset.testid.slice(5)).map(id=>[id,row(id)])),ticker:[...a.querySelectorAll('[data-testid^="done-time-"],[data-testid="plan-reported-span"]')].some(n=>n.hasAttribute('data-elapsed')||n.hasAttribute('data-age')||n.hasAttribute('data-elapsed-unknown'))}`);
  const openFold = async (fr: string, group: 'done' | 'skipped') => {
    const sel = `[data-testid="progress-group-${group}"] > details.ap-fold`;
    if (!(await guest<boolean>(fr, `return !!d.querySelector('${sel}')?.open`))) await click(fr, `${sel} > summary`);
    await wait(fr, `d.querySelector('${sel}')?.open`, `${group} fold open`);
  };
  /** The rail's own plan picker: a closed plan leaves the default selection for the active one. */
  const railPick = async (plan: string, title: string) => {
    if (await guest<boolean>('panel', `return !!d.querySelector('${art(plan)}')`)) return;
    await wait('panel', `d.querySelector('[data-testid="plan-selector"] .oc-sdk-trigger')`, 'rail picker');
    await guest('panel', `return new Promise(resolve=>w.requestAnimationFrame(()=>resolve(true)))`);
    await guest('panel', `d.querySelector('[data-testid="plan-selector"] .oc-sdk-trigger').click();return true`);
    await wait('panel', `[...d.querySelectorAll('.oc-sdk-option-label')].some(n=>n.textContent===${javascriptLiteral(title)})`, 'picker option');
    await guest('panel', `[...d.querySelectorAll('.oc-sdk-option-label')].find(n=>n.textContent===${javascriptLiteral(title)}).closest('[role="option"]').click();return true`);
    await wait('panel', `d.querySelector('${art(plan)}')`, `rail shows ${plan}`);
  };
  /** The board's Finished fold holds closed plans; open it before choosing one. */
  const boardPick = async (plan: string) => {
    if (!(await guest<boolean>('page', `return !!d.querySelector('[data-testid="plan-row-${plan}"]')?.getClientRects().length`))) {
      await guest('page', `const s=[...d.querySelectorAll('summary,button')].find(s=>s.textContent.trim().startsWith('Finished'));if(s&&!(s.parentElement.open||s.getAttribute('aria-expanded')==='true'))s.click();return true`);
      await wait('page', `d.querySelector('[data-testid="plan-row-${plan}"]')?.getClientRects().length`, `board row ${plan}`);
    }
    await click('page', `[data-testid="plan-row-${plan}"]`);
  };
  const closeFold = async (fr: string, group: 'done' | 'skipped') => {
    const sel = `[data-testid="progress-group-${group}"] > details.ap-fold`;
    if (await guest<boolean>(fr, `return !!d.querySelector('${sel}')?.open`)) await click(fr, `${sel} > summary`);
    await wait(fr, `!d.querySelector('${sel}')?.open`, `${group} fold closed`);
  };

  await waitTop(`window.qa&&frame('panel').contentDocument?.querySelector('[data-testid="progress-root"]')`, 'shell ready', 30_000);
  await evaluate(`qa.theme('light');true`);
  await evaluate(`qa.context('M');true`);

  // ---------------------------------------------------------------- rail: the 8-minute example (active plan: rows only)
  await show(['panel', 'status'], 400);
  await wait('panel', `d.querySelector('[data-testid="done-time-waited"]')?.dataset.duration==='480000'`, 'rail Done row span', 30_000);
  check('health:advertises-capability', (await (await fetch(`http://127.0.0.1:${servicePort}/health`, { headers: { authorization: `Bearer ${TOKEN}` } })).json()).reportedDurations === 1);
  await openFold('panel', 'done'); await openFold('panel', 'skipped');
  const active = await reading('panel', 'P1');
  // The plan total waits for closure: an active plan shows no header figure, known or unknown.
  check('rail:active-plan-no-header-figure', active.header === null, active.header);
  check('rail:waited-8-min-through-wait', active.rows.waited?.group === 'done' && active.rows.waited.text === 'Reported time: 8 min' && active.rows.waited.visible === '8 min' && active.rows.waited.duration === '480000', active.rows.waited);
  check('rail:sub-minute-not-zero', active.rows.quick?.text === 'Reported time: <1 min' && active.rows.quick.duration === '30000', active.rows.quick);
  check('rail:missing-start-unknown', active.rows.unknown?.group === 'done' && active.rows.unknown.text === 'time unknown' && active.rows.unknown.visible === 'Done' && active.rows.unknown.duration === 'unknown', active.rows.unknown);
  check('rail:skipped-no-figure', active.rows.skip?.group === 'skipped' && active.rows.skip.text === null, active.rows.skip);
  check('rail:open-tasks-no-figure', active.rows.live?.text === null && active.rows.live.status === 'working', active.rows.live);
  check('rail:collapsed-line-reads-time', /Draft the release notes.*Reported time: 8 min/.test(active.rows.waited.line) && !!active.rows.waited.title, active.rows.waited.line);
  check('rail:no-ticker-hooks', active.ticker === false);
  await shot('panel', 'known', '[data-testid="progress-root"]');
  await shot('panel', 'rail-active-en', '[data-testid="progress-root"]');
  const firstReads = (await requests()).filter((q) => q.path === '/v1/plan');
  check('requests:first-page-only-and-not-status', firstReads.some((q) => q.frame === 'panel') && firstReads.some((q) => q.frame === 'page') && firstReads.every((q) => q.durations === (q.cursor || q.frame === 'status' ? null : '1')), firstReads);

  // ---------------------------------------------------------------- folds, language and clock change no reads
  let before = await detailReads('panel');
  await closeFold('panel', 'done'); await openFold('panel', 'done'); await closeFold('panel', 'skipped'); await openFold('panel', 'skipped');
  await settle();
  check('folds:no-detail-read', (await detailReads('panel')) === before, { before, after: await detailReads('panel') });
  before = await detailReads('panel');
  await evaluate(`qa.lang('ru');true`);
  await wait('panel', `d.querySelector('[data-testid="done-time-waited"]')?.textContent==='Время по отчётам: 8 мин'`, 'Russian rows');
  const ru = await reading('panel', 'P1');
  check('ru:rows', ru.header === null && ru.rows.waited.text === 'Время по отчётам: 8 мин' && ru.rows.quick.text === 'Время по отчётам: <1 мин' && ru.rows.unknown.text === 'время неизвестно' && ru.rows.skip.text === null && ru.rows.waited.duration === '480000', ru.rows);
  await evaluate(`qa.lang('zh-CN');true`);
  await wait('panel', `d.querySelector('[data-testid="done-time-waited"]')?.textContent==='报告用时：8 分钟'`, 'Chinese rows');
  const zh = await reading('panel', 'P1');
  check('zh:rows', zh.header === null && zh.rows.waited.text === '报告用时：8 分钟' && zh.rows.quick.text === '报告用时：<1 分钟' && zh.rows.unknown.text === '时间未知', zh.rows);
  await shot('panel', 'rail-active-zh-CN', '[data-testid="progress-root"]');
  check('language:no-detail-read', (await detailReads('panel')) === before, { before, after: await detailReads('panel') });
  await evaluate(`qa.lang('en');true`);
  await wait('panel', `d.querySelector('[data-testid="done-time-waited"]')?.textContent==='Reported time: 8 min'`, 'English again');
  // One full label-ticker period (30 s) plus slack: a working timer exists, the fixed figures don't move.
  before = await detailReads('panel');
  const ticking = await guest<string | null>('panel', `return d.querySelector('[data-testid="elapsed-live"]')?.dataset.elapsed??null`);
  await new Promise((r) => setTimeout(r, 32_000));
  const later = await reading('panel', 'P1');
  check('clock:fixed-after-ticker-period', ticking !== null && same(later.header, active.header) && same(later.rows.waited, active.rows.waited) && same(later.rows.quick, active.rows.quick) && same(later.rows.unknown, active.rows.unknown), { ticking, header: later.header });
  check('clock:no-detail-read', (await detailReads('panel')) === before, { before, after: await detailReads('panel') });

  // ---------------------------------------------------------------- board: same plan, then the unknown plan
  await show(['page'], 1200);
  await wait('page', `d.querySelector('[data-testid="plan-row-P1"]')`, 'board list');
  if (!(await guest<boolean>('page', `return !!d.querySelector('[data-testid="plan-detail"] ${art('P1')}')`))) await click('page', '[data-testid="plan-row-P1"]');
  await wait('page', `d.querySelector('[data-testid="plan-detail"] [data-testid="done-time-waited"]')?.dataset.duration==='480000'`, 'board Done row span');
  await openFold('page', 'done'); await openFold('page', 'skipped');
  const board = await reading('page', 'P1');
  check('board:same-figures', board.header === null && board.rows.waited.text === 'Reported time: 8 min' && board.rows.quick.text === 'Reported time: <1 min' && board.rows.unknown.text === 'time unknown' && board.rows.skip.text === null, board);
  await shot('page', 'board-active-en', '[data-testid="plan-detail"]');
  await boardPick('P2');
  await wait('page', `d.querySelector('[data-testid="plan-detail"] ${art('P2')}')&&d.querySelector('[data-testid="plan-reported-span"]')?.dataset.duration==='unknown'`, 'board unknown plan');
  await openFold('page', 'done');
  const unknownPlan = await reading('page', 'P2');
  check('board:closed-plan-without-span-unknown', unknownPlan.header?.text === 'Run time unknown' && unknownPlan.header.tag === 'SPAN' && unknownPlan.rows.u1.text === 'time unknown' && unknownPlan.rows.u2.text === null, unknownPlan);
  await shot('page', 'unknown', '[data-testid="plan-detail"]');
  await click('page', '[data-testid="plan-row-P1"]');
  await wait('page', `d.querySelector('[data-testid="plan-detail"] ${art('P1')}')`, 'board back to P1');

  // ---------------------------------------------------------------- reopen, then finish: a second completion
  await show(['panel', 'status'], 400);
  change(10, { waited: 'working' });
  await wait('panel', `d.querySelector('[data-testid="item-waited"]')?.dataset.status==='working'`, 'reopened task', 20_000);
  await wait('panel', `!d.querySelector('[data-testid="done-time-waited"]')`, 'reopened row loses its span');
  const reopened = await reading('panel', 'P1');
  check('reopen:old-span-gone', reopened.rows.waited.text === null && reopened.header === null && reopened.rows.quick.text === 'Reported time: <1 min', reopened);
  report(14, { op: 'finish', plan: 'P1', outcome: 'finished', changes: [{ id: 'waited', status: 'done' }, { id: 'live', status: 'done' }] });
  await wait('panel', `(d.querySelector('${art('P1')}')?.dataset.lifecycle??'completed')!=='active'`, 'finish observed', 20_000);
  await railPick('P1', 'Release notes');
  await wait('panel', `d.querySelector('[data-testid="plan-reported-span"]')?.dataset.duration==='840000'`, 'finished span', 20_000);
  await openFold('panel', 'done');
  const finished = await reading('panel', 'P1');
  check('finish:closed-header-and-new-attempt', finished.header.text === 'Ran for 14 min between reports' && finished.rows.waited.text === 'Reported time: 4 min' && finished.rows.live.text === 'Reported time: 6 min' && finished.rows.unknown.text === 'time unknown' && finished.rows.skip.text === null, finished);
  await shot('panel', 'rail-finished-en', '[data-testid="progress-root"]');
  await show(['page'], 1200);
  await wait('page', `d.querySelector('[data-testid="plan-reported-span"]')?.dataset.duration==='840000'`, 'board finished span', 20_000);
  await openFold('page', 'done');
  const boardFinished = await reading('page', 'P1');
  check('board:finished', boardFinished.header.text === 'Ran for 14 min between reports' && boardFinished.rows.waited.text === 'Reported time: 4 min', boardFinished);
  await shot('page', 'board-finished-en', '[data-testid="plan-detail"]');
  await guest('page', `const toggle=d.querySelector('[data-testid="item-toggle-waited"]');if(!toggle.open)toggle.querySelector('summary').click();return true`);
  await wait('page', `d.querySelector('[data-testid="task-report-waited"] > summary')`, 'the fold about the report');
  await click('page', '[data-testid="task-report-waited"] > summary');
  await wait('page', `d.querySelector('[data-testid="task-history-waited"] button')`, 'expanded row exposes report history');
  await click('page', '[data-testid="task-history-waited"] button');
  await wait('page', `d.querySelector('[data-testid="task-history-select"]')?.value==='waited'`, 'row opens its own task history');
  await wait('page', `d.querySelector('[data-testid="task-history-select"]')?.closest('section').textContent.includes('Blocked → In progress')`, 'blocked task resumed');
  check('board:task-report-history', true);
  await shot('page', 'task-report-history', '[data-testid="task-report-panel"]', 2);
  await wait('page', `d.querySelector('figcaption')?.textContent.includes('Scope and completions')`, 'historical task counts');
  await shot('page', 'scope-and-completions', '.ap-scope-chart', 2);
  await click('page', '.ap-scope-chart rect:nth-of-type(2)');
  await wait('page', `d.querySelector('[data-testid="revision-2"]')?.textContent.includes('Draft the release notes · Reported blocked')`, 'chart point opens the recorded change');
  await click('page', '[data-testid="inspect-revision-1"] button');
  await wait('page', `d.querySelector('[data-testid="revision-1"]')?.textContent.includes('No earlier report to compare')`, 'initial revision has no previous comparison');
  check('board:plan-scope-history', true);
  await wait('page', `d.querySelector('[data-testid="closed-plan-insights"]')?.textContent.includes('Median reported span')`, 'closed plan insights');
  const timingEvidence = await guest<string[]>('page', `return [...d.querySelectorAll('[data-testid="closed-plan-insights"] dd')].map(n=>n.textContent)`);
  check('board:median-and-completion-coverage', timingEvidence.join(',') === '4 min,3 / 4', timingEvidence);
  await click('page', '[data-testid="plan-view-map"] button');
  await wait('page', `d.querySelector('[data-testid="map-host"]')`, 'Map opens before Insights');
  rejectInsights = true;
  await openInsights();
  await wait('page', `d.querySelector('[data-testid="insights-retry"] button')`, 'failed reads offer retry');
  rejectInsights = false;
  await click('page', '[data-testid="insights-retry"] button');
  await wait('page', `d.querySelector('[data-testid="insight-plan-P1"]')?.closest('tr')?.querySelectorAll('.ap-insight-value')[1]?.textContent==='3 min'`, 'observed blocked time after retry');
  const comparison = await guest('page', `
    const table = d.querySelector('.ap-insights-table');
    const columns = [...table.querySelectorAll('thead th[scope=col]')];
    const rows = [...table.querySelectorAll('tbody tr')];
    const left = cell => cell.getBoundingClientRect().left;
    const aligned = rows.every(row => row.querySelector('th[scope=row] button') &&
      [...row.cells].every((cell, i) => Math.abs(left(cell) - left(columns[i])) < 1));
    const values = id => [...table.querySelector('[data-testid="insight-plan-'+id+'"]').closest('tr')
      .querySelectorAll('.ap-insight-value')].map(cell => cell.innerText);
    return { columns:columns.map(c => c.textContent), aligned, unknown:values('P2'), partial:values('P4') };
  `);
  check('board:aligned-plan-insights', comparison.aligned && comparison.columns.join('|') === 'Plan|Reported span|Blocked task time|Revision coverage', comparison);
  check('board:insights-unknown-and-zero', comparison.unknown[1] === 'Unknown' && comparison.partial[0] === 'Unknown' && comparison.partial[1].includes('0 min') && comparison.partial[1].includes('Covered revisions only') && comparison.partial[2] === 'r2–r3', comparison);
  await shot('page', 'closed-plan-insights', '[data-testid="insights-page"]', 2);
  await show(['page'], 320);
  const phone = await guest('page', `
    const table = d.querySelector('.ap-insights-table');
    const name = table.querySelector('[data-testid="insight-plan-P4"] button');
    const xs = [...table.querySelectorAll('.ap-insight-value')].map(cell => cell.getBoundingClientRect().left);
    const labels = [...table.querySelectorAll('td')].map(cell => cell.firstElementChild);
    return {
      aligned: Math.max(...xs) - Math.min(...xs) < 1,
      labeled: labels.every(label => label.getBoundingClientRect().width > 0 && label.getAttribute('aria-hidden') === 'true'),
      fits: table.getBoundingClientRect().right <= w.innerWidth && name.scrollWidth <= name.clientWidth + 1 && name.scrollHeight <= name.clientHeight + 1
    };
  `);
  check('phone:stacked-insights-labels-and-long-title', phone.aligned && phone.labeled && phone.fits, phone);
  const frames = await c.send('Page.getFrameTree');
  const frameId = frames.frameTree.childFrames.find((entry: any) => entry.frame.url.endsWith('/ui/page/index.html')).frame.id;
  const ax = await c.send('Accessibility.getFullAXTree', { frameId });
  const names = (role: string) => ax.nodes.filter((n: any) => n.role?.value === role).map((n: any) => n.name?.value);
  check('phone:comparison-accessibility-tree', names('table').includes('Insights') && names('rowheader').includes('Release notes') && ['Plan','Reported span','Blocked task time','Revision coverage'].every(label => names('columnheader').includes(label)) && names('cell').includes('3 min'));
  await shot('page', 'closed-plan-insights-phone', '[data-testid="insights-page"]', 2);
  await show(['page'], 1200);
  const requestMark = (await requests()).length;
  await new Promise(resolve => setTimeout(resolve, 6500));
  const hiddenReads = (await requests()).slice(requestMark).filter(q => q.frame === 'page' &&
    (q.path === '/v1/plan-graph' || q.path === '/v1/plan' && q.durations !== null));
  check('board:insights-retires-hidden-detail-and-map', hiddenReads.length === 0, hiddenReads);
  // Exercise a retained window with a real missing revision and one isolated observation.
  f.store.db.prepare('DELETE FROM contributions WHERE source=? AND plan=? AND revision=1').run(f.source.id, 'P2');
  f.store.db.prepare('DELETE FROM revisions WHERE source=? AND plan=? AND revision=1').run(f.source.id, 'P2');
  await click('page', '[data-testid="insight-plan-P2"] button');
  await wait('page', `d.querySelector('[data-testid="plan-P2"]')&&${FULL_HISTORY}`, 'the full record of the other plan');
  await wait('page', `d.querySelector('[data-testid="plan-P2"] [data-testid="closed-plan-insights"]')`, 'another card opens its own History');

  // ---------------------------------------------------------------- narrow translated rail, dark theme
  await evaluate(`qa.lang('ru');qa.theme('dark');true`);
  await show(['panel'], 300);
  await wait('panel', `d.querySelector('[data-testid="plan-reported-span"]')?.textContent==='Длился 14 мин по отчётам'`, 'narrow Russian header');
  await openFold('panel', 'done');
  const narrow = await noOverflow('panel');
  check('narrow:ru-no-horizontal-overflow', narrow.ok, narrow);
  const narrowRows = await reading('panel', 'P1');
  check('narrow:ru-figures', narrowRows.rows.waited.text === 'Время по отчётам: 4 мин' && narrowRows.rows.unknown.text === 'время неизвестно', narrowRows.rows);
  await shot('panel', 'rail-narrow-ru-dark', '[data-testid="progress-root"]');
  await click('panel', '[data-testid="plan-view-history"] button'); await wait('panel', FULL_HISTORY, 'the full record of History');
  await wait('panel', `d.querySelector('.ap-scope-chart figcaption')?.textContent.includes('Объём плана')`, 'narrow rail scope history');
  await guest('panel', `const s=d.querySelector('[data-testid="task-history-select"]');s.value='waited';s.dispatchEvent(new w.Event('change'));return true`);
  await wait('panel', `d.querySelector('[data-testid="task-report-panel"] li')`, 'translated task reports');
  await guest('panel', `const s=d.querySelector('[data-testid="task-history-select"]');s.options[s.options.length-1].textContent='Длинное название '.repeat(28);return true`);
  const narrowHistory = await noOverflow('panel');
  check('rail:history-no-horizontal-overflow', narrowHistory.ok, narrowHistory);
  await click('panel', '[data-testid="plan-view-list"] button');
  await evaluate(`qa.lang('zh-CN');true`);
  await wait('panel', `d.querySelector('[data-testid="plan-reported-span"]')?.textContent==='按报告历时 14 分钟'`, 'narrow Chinese header');
  check('narrow:zh-no-horizontal-overflow', (await noOverflow('panel')).ok);
  await evaluate(`qa.lang('en');qa.theme('light');true`);

  await show(['page'], 1200);
  await boardPick('P2');
  await click('page', '[data-testid="plan-view-history"] button'); await wait('page', FULL_HISTORY, 'the full record of History');
  await wait('page', `d.querySelector('[data-testid="history-P2"]')?.textContent.includes('missing in this interval')`, 'retained history gap is disclosed');
  const isolated = await guest<boolean>('page', `const svg=d.querySelector('[data-testid="history-P2"] svg');return !!svg && ['total','done'].every(k=>Number(svg.querySelector('.ap-scope-'+k+' circle')?.getAttribute('r'))>=1 && !svg.querySelector('.ap-scope-'+k+' path')?.getAttribute('d')?.includes('L'))`);
  check('board:isolated-revision-markers', isolated);

  report(15, { op: 'start', plan: 'P3', title: 'Paged task reports', items: [task('x', 'Inspect reports')] });
  for (let n = 0; n < 22; n++) report(15 + n / 60, { op: 'change', plan: 'P3', changes: [{ id: 'x', status: 'working' }] });
  await wait('page', `d.querySelector('[data-testid="plan-row-P3"]')`, 'paged plan observed', 20_000);
  await boardPick('P3');
  await click('page', '[data-testid="plan-view-history"] button'); await wait('page', FULL_HISTORY, 'the full record of History');
  await wait('page', `d.querySelector('[data-testid="task-history-select"] option[value="x"]')`, 'picker has the current task');
  await guest('page', `const s=d.querySelector('[data-testid="task-history-select"]');s.value='x';s.dispatchEvent(new w.Event('change'));return true`);
  const historyButton = (title: string) => `[...d.querySelectorAll('[data-testid="task-report-panel"] button')].find(b=>b.textContent===${javascriptLiteral(title)})`;
  await wait('page', historyButton('Older reports'), 'latest page loaded');
  expireTaskCursor = true;
  await guest('page', historyButton('Older reports') + '.click();return true');
  await wait('page', historyButton('Latest reports'), 'expired cursor offers a fresh page');
  expireTaskCursor = false;
  await guest('page', historyButton('Latest reports') + '.click();return true');
  await wait('page', historyButton('Older reports'), 'fresh page recovered');
  await guest('page', historyButton('Older reports') + '.click();return true');
  await wait('page', `[...d.querySelectorAll('[data-testid="task-report-panel"] .ap-history-rev')].some(n=>n.textContent==='Revision 1')`, 'older page reaches task creation');
  check('board:recover-expired-cursor-and-page', true);
  for (let n = 0; n < 4; n++) {
    const plan = 'archive-' + n;
    report(16, { op: 'start', plan, title: 'Archive batch ' + n, items: [task('file', 'File records')] });
    report(17, { op: 'finish', plan, outcome: 'finished', changes: [{ id: 'file', status: 'done' }] });
  }
  await openInsights();
  const onControl = (id: string) => guest<boolean>('page', `return !!d.activeElement?.closest('[data-testid="${id}"]')`);
  await wait('page', `d.querySelector('[data-testid="insights-next"] button') && d.querySelectorAll('.ap-insights-table tbody th button').length===6`, 'six plans per page', 20000);
  const firstTitles = await guest<string[]>('page', `return [...d.querySelectorAll('.ap-insights-table tbody th button')].map(b=>b.textContent)`);
  await click('page', '[data-testid="insights-next"] button');
  await wait('page', `d.querySelectorAll('.ap-insights-table tbody th button').length===1`, 'last page of seven');
  const lastTitle = await guest<string>('page', `return d.querySelector('.ap-insights-table tbody th button').textContent`);
  check('board:insights-pages-disjoint', !firstTitles.includes(lastTitle));
  check('board:insights-last-page-focus', await onControl('insights-previous'));
  await click('page', '[data-testid="insights-previous"] button');
  await wait('page', `d.querySelectorAll('.ap-insights-table tbody th button').length===6`, 'previous page restored');
  check('board:insights-first-page-focus', await onControl('insights-next'));
  await click('page', '[data-testid="insights-back"] button');
  await wait('page', `!d.querySelector('[data-testid="insights-page"]') && d.querySelector('.ap-plan-list')`, 'back at the plans');
  check('board:insights-back-focus', await onControl('plans-trigger'));
  const all = await requests();
  check('requests:reads-only-first-page-opt-in-status-never', all.every((q) => q.method === 'GET' || q.path.startsWith('/v1/subagent-runs')) && all.filter((q) => q.durations !== null).every((q) => q.path === '/v1/plan' && !q.cursor && q.frame !== 'status'));
  check('no-console-errors', c.errors.length === 0, c.errors);
} catch (error) {
  failure = error instanceof Error ? error.message : String(error);
  try { const png = await page?.send('Page.captureScreenshot', { format: 'png' }); if (png) { writeFileSync(join(artifacts, 'failure.png'), Buffer.from(png.data, 'base64')); shots.push('failure.png'); } } catch {}
} finally {
  try { requestLog = page ? await page.send('Runtime.evaluate', { expression: 'JSON.stringify(qa.requests.map(({frame,method,path,durations,cursor,plan})=>({frame,method,path,durations,cursor:!!cursor,plan})))', returnByValue: true }).then((r: any) => JSON.parse(r.result.value)) : []; } catch { requestLog = []; }
  page?.close();
  try { process.kill(-chrome.pid!, 'SIGTERM'); } catch {}
  await new Promise((r) => setTimeout(r, 300));
  server.close(); server.closeAllConnections();
  assets.dispose();
  service.close(); service.closeAllConnections();
  f.cleanup();
  rmSync(profile, { recursive: true, force: true });
  writeFileSync(join(artifacts, 'results.json'), JSON.stringify({ browser: browserVersion, guests: assets.source ? 'source-built (disposable)' : 'tracked bundles', service: 'actual createProgressServer with a disposable synthetic Store; report times mocked per synthetic report', failure, results, shots }, null, 2));
  writeFileSync(join(artifacts, 'requests.json'), JSON.stringify(requestLog.slice(-400), null, 1));
  console.log(JSON.stringify({ pass: !failure && results.every((r) => r.pass), checks: results.length, failure, shots: shots.length }));
  if (failure || !results.every((r) => r.pass)) process.exitCode = 1;
}
