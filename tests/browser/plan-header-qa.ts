// Plan header line (rail and board) and Work Status, rendered by the built or source-built guests in
// a synthetic SDK shell relayed to a REAL disposable in-process progress service (synthetic SQLite
// seeded through production writes; see phone-layout-shell.ts). Never a live profile or a model.
// Usage: node --experimental-strip-types tests/browser/plan-header-qa.ts [--source] --chromium <path> --artifacts <dir> [--label before|after]
// `--label before` captures and measures only (the separator check is recorded, not enforced), so the
// same script documents the build before a change. Real CDP pointer, touch and keyboard input.
// NOT native-host, relay or physical-phone proof: phone runs are emulated (375 px, touch, coarse hints).
import { createServer, type Server } from 'node:http';
import { once } from 'node:events';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { GuestRequest, GuestRequestResult } from '@openchamber/sdk';
import type { Actor, Request } from '../../shared/progress.ts';
import { createProgressServer } from '../../service/server.ts';
import { javascriptLiteral as js } from '../../shared/javascript-literal.ts';
import { planStatusLabel } from '../../ui/shared/plan-status.ts';
import { phoneFixture } from './phone-layout-shell.ts';
import { createGuestAssets } from './source-guests.ts';
import { chromiumPath, launchChromium, openPage } from './phone-cdp.ts';

const arg = (name: string) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined; };
const artifacts = arg('--artifacts');
if (!artifacts) throw Error('Pass --artifacts <dir>');
const label = arg('--label') === 'before' ? 'before' : 'after';
const enforce = label === 'after';
mkdirSync(artifacts, { recursive: true });

const LONG_TITLE = 'Refresh the studio website and rebuild every case-study template before the spring launch';
const PROJECT = { id: 'alpha', name: 'Alpha', directory: '/fixture/Alpha' };
const LINKS = [
  { title: 'PR #95 Rebuild the case-study templates', kind: 'change', url: 'https://example.invalid/review/95', linkedAt: 6 },
  { title: 'Issue #12', kind: 'issue', url: 'https://example.invalid/tracker/12', linkedAt: 5 },
  { title: 'PR #96', kind: 'change', url: 'https://example.invalid/review/96', linkedAt: 4 },
  { title: 'Issue #14 Launch checklist', kind: 'issue', url: 'https://example.invalid/tracker/14', linkedAt: 3 },
  { title: 'PR #101', kind: 'change', url: 'https://example.invalid/review/101', linkedAt: 2 },
  { title: 'Issue #20', kind: 'issue', url: 'https://example.invalid/tracker/20', linkedAt: 1 },
];
const SESSIONS = [
  { id: 'M', title: 'Planner session', parentId: null, links: LINKS },
  { id: 'C1', title: 'Helper session', parentId: 'M' },
  { id: 'C2', title: 'Second helper session', parentId: 'M' },
  { id: 'S1', title: 'Single plan session', parentId: null, links: LINKS.slice(0, 2) },
].map((s) => ({ ...s, projectId: PROJECT.id, directory: PROJECT.directory, createdAt: 1, updatedAt: 2, archivedAt: null, worktree: null, activity: 'idle', outcome: null, items: [] }));
const LIGHT = { background: '#fafafa', elevated: '#ffffff', foreground: '#202124', muted: '#64676e', subtle: '#74777e', border: '#dedfe3', hover: '#f0f1f3', selection: '#e7eefb', focus: '#376bc4', primary: '#316ac3', mutedSurface: '#f3f4f6', elevatedForeground: '#202124', active: '#e7e9ed', selectionForeground: '#173964', primaryForeground: '#ffffff', primaryText: '#24579e', successText: '#237044', warningText: '#855900', errorText: '#ad3030', infoText: '#24579e', success: '#27824d', warning: '#a66c00', error: '#c23d3d', info: '#316ac3', font: 'system-ui, sans-serif', mono: 'monospace', radius: '6px' };
const DARK = { ...LIGHT, background: '#191b20', elevated: '#24272e', foreground: '#e6e8ee', muted: '#a4a9b4', subtle: '#9298a4', border: '#414650', hover: '#343944', selection: '#293d60', focus: '#90b8ff', primary: '#83aff7', mutedSurface: '#24272e', elevatedForeground: '#e6e8ee', active: '#3b4350', selectionForeground: '#e0ebff', primaryText: '#a6c7ff', successText: '#86dca3', warningText: '#e8c372', errorText: '#ff9e9e', infoText: '#a6c7ff', success: '#6fc58c', warning: '#d9b367', error: '#ee8989', info: '#83aff7' };
const FRAMES = ['panel', 'status', 'page'] as const;

const script = `
const light=${JSON.stringify(LIGHT)},dark=${JSON.stringify(DARK)};
const theme={mode:'dark',tokens:{...dark}};
const frames=${JSON.stringify(FRAMES)},frame=f=>document.querySelector('iframe[data-frame="'+f+'"]');
const send=(f,m)=>frame(f)?.contentWindow?.postMessage({channel:'openchamber.sdk',v:1,...m},'*');
const project=${JSON.stringify(PROJECT)},sessions=${JSON.stringify(SESSIONS)};
window.frame=frame;
window.qa={session:'M',locale:'en',device:undefined,storage:new Map(),opens:[]};
const ready=f=>send(f,{type:'ready',payload:{theme,locale:qa.locale,directory:project.directory,session:qa.session?{id:qa.session}:null,surface:f,connection:{connected:true,account:'account-example'},features:{deviceStorage:true},settings:{},item:null,...(qa.device?{device:qa.device}:{})}});
qa.ready=f=>{(f?[f]:frames).forEach(ready)};
qa.setDevice=d=>{qa.device=d;frames.forEach(ready)};
qa.setLocale=l=>{qa.locale=l;frames.forEach(ready)};
qa.setSession=id=>{qa.session=id;frames.forEach(f=>send(f,{type:'session',payload:{session:{id,title:'Example session',busy:false}}}))};
qa.theme=mode=>{theme.mode=mode;Object.assign(theme.tokens,mode==='dark'?dark:light);document.documentElement.style.background=theme.tokens.background;frames.forEach(ready)};
qa.reload=f=>{frame(f).src='/ui/'+f+'/index.html?reload='+Math.random()};
qa.show=(f,width,height)=>{for(const n of document.querySelectorAll('section[data-frame]')){const on=n.dataset.frame===f;n.style.display=on?'block':'none';if(on){n.style.width=width+'px';if(f!=='status')n.querySelector('iframe').style.height=height+'px'}}};
const snapshot=q=>q.kind==='projects'?{kind:'projects',state:'ready',projects:[project]}:q.kind==='worktrees'?{kind:'worktrees',projectId:q.projectId,state:'ready',worktrees:[]}:{kind:'sessions',projectId:q.projectId,state:'ready',coverage:[{directory:project.directory,state:'ready'}],sessions:q.projectId===project.id?sessions:[]};
addEventListener('message',async e=>{
 const el=[...document.querySelectorAll('iframe')].find(x=>x.contentWindow===e.source),m=e.data;if(!el||m.channel!=='openchamber.sdk')return;const f=el.dataset.frame;
 const result=payload=>send(f,{type:'result',id:m.id,ok:true,payload});
 if(m.type==='hello')ready(f);
 else if(m.type==='workspace-subscribe'){result();send(f,{type:'workspace',payload:{subscriptionId:m.payload.subscriptionId,snapshot:snapshot(m.payload.query)}})}
 else if(m.type==='storage'){const q=m.payload,k=f+':'+q.key;if(q.op==='set')qa.storage.set(k,q.value);if(q.op==='delete')qa.storage.delete(k);result({storage:true,op:q.op,found:qa.storage.has(k),value:qa.storage.get(k),...(q.op==='keys'?{keys:[]}:{})})}
 else if(m.type==='resize'&&f==='status'&&m.payload?.height>0){el.style.height=m.payload.height+'px';result()}
 else if(m.type==='open-url'){qa.opens.push(m.payload?.url);result()}
 else if(m.type==='service-request'){
  try{const r=await fetch('/service',{method:'POST',body:JSON.stringify(m.payload)});result(await r.json())}
  catch{send(f,{type:'result',id:m.id,ok:false,code:'HOST_UNAVAILABLE',error:'Fixture proxy unavailable'})}
 }else if(m.id)result();
});`;
const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Plan header QA</title><style>html,body{margin:0;background:#191b20}section{display:none;margin:0}iframe{display:block;width:100%;height:844px;border:0}</style></head><body><script>${script}</script>${FRAMES.map((f) => `<section data-frame="${f}"><iframe data-frame="${f}" data-surface="${f}" title="${f}" src="/ui/${f}/index.html"></iframe></section>`).join('')}</body></html>`;

/** Seeds the documentation plan set plus a long-titled stale plan, an unverified other-source plan and a single-plan session. */
function seed() {
  const f = phoneFixture(true);
  let oid = 0;
  const apply = (r: Partial<Request>, actor: Actor = f.actor) => f.store.apply({ oid: `header-${oid++}`, rev: f.store.get(actor.sourceId, r.plan!)?.revision ?? 0, ...r }, actor);
  apply({ op: 'start', plan: 'P-long', title: LONG_TITLE, items: [
    { id: 'l1', title: 'Agree on the page structure', kind: 'task', status: 'done' },
    { id: 'l2', title: 'Build the new pages', kind: 'task', status: 'working' },
    { id: 'l3', title: 'Choose the launch date', kind: 'task', status: 'blocked', blocker: { category: 'decision', reason: 'Pick a date.', nextAction: 'Choose Tuesday or Thursday.' } },
    { id: 'l4', title: 'Publish the site', kind: 'task', status: 'pending' },
    { id: 'l5', title: 'Optional animations', kind: 'task', status: 'skipped' },
  ] });
  // A stale report: three hours old, so the header carries its "Updated …" age.
  f.store.db.prepare(`UPDATE plans SET snapshot=json_set(snapshot,'$.reportedAt',?) WHERE id='P-long'`).run(new Date(Date.now() - 3 * 3600_000).toISOString());
  const other = { id: 'source-other', configRoot: '/synthetic/other/config', dataRoot: '/synthetic/other/data', verified: false };
  f.store.registerSource(other);
  apply({ op: 'start', plan: 'P-other', title: 'Plan from another setup', items: [{ id: 'o1', title: 'Check the export', kind: 'task', status: 'working' }, { id: 'o2', title: 'Send it', kind: 'task', status: 'pending' }] }, { ...f.actor, sourceId: other.id, verifiedSource: false });
  apply({ op: 'start', plan: 'P-solo', title: 'Write the launch announcement', items: [{ id: 's1', title: 'Draft the text', kind: 'task', status: 'done' }, { id: 's2', title: 'Review the text', kind: 'task', status: 'pending', dependencies: ['s1'] }] }, { ...f.actor, sessionId: 'S1' });
  f.store.bindReads(f.source.id, true);
  return f;
}

async function startShell(source: boolean) {
  const f = seed();
  const assets = createGuestAssets({ source, surfaces: FRAMES });
  let service: Server | undefined, server: Server | undefined;
  const state = { failPlans: false, holdDetail: false, failDetail: false, failedDetail: 0, held: [] as (() => void)[] };
  const stop = async () => {
    for (const s of [server, service]) if (s) { s.close(); s.closeAllConnections(); }
    assets.dispose(); f.cleanup();
  };
  try {
    service = createProgressServer(f.store, 'fixture-only');
    service.listen(0, '127.0.0.1'); await once(service, 'listening');
    const url = `http://127.0.0.1:${(service.address() as { port: number }).port}`;
    const relay = async (q: GuestRequest): Promise<GuestRequestResult> => {
      if (q.path === '/v1/extension-update' || q.path === '/v1/setup') return { status: 404, body: '{"error":"not-found"}' };
      if (state.failPlans && q.path === '/v1/plans') return { status: 503, body: '{"error":"busy"}' };
      if (state.failDetail && q.path === '/v1/plan') { state.failedDetail++; return { status: 503, body: '{"error":"busy"}' }; }
      if (state.holdDetail && q.path === '/v1/plan') await new Promise<void>((r) => state.held.push(r));
      const qs = new URLSearchParams(q.query ?? {}).toString();
      const r = await fetch(`${url}${q.path}${qs ? `?${qs}` : ''}`, { method: q.body ? 'POST' : 'GET', headers: { authorization: 'Bearer fixture-only', 'content-type': 'application/json' }, ...(q.body ? { body: q.body } : {}), signal: AbortSignal.timeout(8000) });
      return { status: r.status, body: await r.text() };
    };
    server = createServer(async (req, res) => {
      const u = new URL(req.url ?? '/', 'http://127.0.0.1');
      try {
        if (u.pathname === '/') { res.setHeader('content-type', 'text/html; charset=utf-8'); res.end(html); return; }
        const asset = assets.read(u.pathname);
        if (asset) { res.setHeader('content-type', u.pathname.endsWith('.js') ? 'text/javascript' : 'text/html'); res.end(asset); return; }
        if (u.pathname === '/service' && req.method === 'POST') {
          let body = ''; for await (const part of req) body += part;
          res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(await relay(JSON.parse(body))));
          return;
        }
        res.statusCode = u.pathname === '/favicon.ico' ? 204 : 404; res.end();
      } catch { res.statusCode = 500; res.end('{"error":"fixture-failed"}'); }
    });
    server.listen(0, '127.0.0.1'); await once(server, 'listening');
    return { port: (server.address() as { port: number }).port, state, release: () => { const h = state.held.splice(0); h.forEach((r) => r()); return h.length; }, stop };
  } catch (error) { await stop(); throw error; }
}

const results: { id: string; pass: boolean; facts?: unknown }[] = [], screenshots: string[] = [], measures: Record<string, unknown> = {};
let failed = 0;
const check = (id: string, pass: boolean, facts?: unknown) => {
  results.push({ id, pass, facts });
  if (!pass) { failed++; console.error(`${enforce ? 'FAIL' : 'recorded (before)'} ${id}: ${JSON.stringify(facts)?.slice(0, 600)}`); }
};
let shell: Awaited<ReturnType<typeof startShell>> | undefined;
let browser: Awaited<ReturnType<typeof launchChromium>> | undefined;
let crash: string | null = null;
try {
  shell = await startShell(process.argv.includes('--source'));
  browser = await launchChromium(chromiumPath(arg('--chromium')));
  const c = browser.page;
  await c.send('Runtime.enable'); await c.send('Page.enable'); await c.send('Accessibility.enable');
  await c.send('Emulation.setFocusEmulationEnabled', { enabled: true });
  const evaluate = async <T = any>(expression: string): Promise<T> => {
    const r = await c.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value as T;
  };
  const guest = <T = any>(f: string, code: string) => evaluate<T>(`(()=>{const w=frame(${js(f)}).contentWindow,d=w.document;${code}})()`);
  const wait = async (f: string, condition: string, what = condition, ms = 15000) => {
    const ok = await evaluate(`(async()=>{const end=performance.now()+${ms};while(performance.now()<end){try{const w=frame(${js(f)}).contentWindow,d=w.document;if(${condition})return true}catch{}await new Promise(r=>setTimeout(r,50))}return false})()`);
    if (!ok) throw Error(`Timed out (${f}): ${what}; ` + await guest(f, 'return d.body.innerText.slice(0,500)'));
  };
  const settle = (f: string) => guest(f, 'return new Promise(r=>w.requestAnimationFrame(()=>w.requestAnimationFrame(()=>setTimeout(r,120))))');
  let width = 390, height = 844, touch = false;
  const viewport = async (w: number, h: number, phone: boolean) => {
    width = w; height = h; touch = phone;
    await c.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: phone });
    await c.send('Emulation.setTouchEmulationEnabled', { enabled: phone });
    await evaluate(`qa.setDevice(${phone ? js({ formFactor: 'phone', pointer: 'coarse', insets: { top: 0, right: 0, bottom: 0, left: 0 }, keyboard: 0 }) : 'undefined'});true`);
  };
  const show = (f: string) => evaluate(`qa.show(${js(f)},${width},${height});true`);
  const click = async (f: string, selector: string) => {
    await guest(f, `d.querySelector(${js(selector)})?.scrollIntoView({block:'center'});return true`);
    await settle(f);
    const [x, y] = await guest<[number, number]>(f, `const n=d.querySelector(${js(selector)});if(!n)throw Error('Missing '+${js(selector)});const r=n.getBoundingClientRect(),o=w.frameElement.getBoundingClientRect();return [o.x+r.x+r.width/2,o.y+r.y+Math.min(r.height/2,12)]`);
    if (touch) {
      await c.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, radiusX: 2, radiusY: 2, force: 1, id: 1 }] });
      await c.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } else for (const type of ['mousePressed', 'mouseReleased']) await c.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
  };
  const shot = async (name: string, f: string, full = false) => {
    await guest(f, 'w.scrollTo(0,0);return true'); await settle(f);
    const h = full ? Math.min(2400, await guest<number>(f, 'return Math.ceil(d.documentElement.scrollHeight)')) : height;
    if (full && f !== 'status') await evaluate(`frame(${js(f)}).style.height='${h}px';true`);
    await settle(f);
    const png = await c.send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width, height: f === 'status' ? await evaluate<number>(`frame('status').getBoundingClientRect().height`) : h, scale: 1 }, captureBeyondViewport: true });
    writeFileSync(join(artifacts, `${label}-${name}.png`), Buffer.from(png.data, 'base64')); screenshots.push(`${label}-${name}.png`);
    if (full && f !== 'status') await evaluate(`frame(${js(f)}).style.height='${height}px';true`);
  };
  /** Rail: chooses a plan through the real chooser (or confirms a single plan), by its title. */
  const pickRail = async (title: string) => {
    if (await guest<boolean>('panel', `return !d.querySelector('[data-testid="plan-selector"]')`)) return;
    const selected = await guest<string>('panel', `return d.querySelector('[data-testid="plan-selector"] .oc-sdk-trigger')?.getAttribute('aria-label')??''`);
    if (selected.includes(title)) return;
    await click('panel', '[data-testid="plan-selector"] .oc-sdk-trigger');
    await wait('panel', `[...d.querySelectorAll('[role="option"]')].some(o=>o.textContent.includes(${js(title)}))`);
    await guest('panel', `[...d.querySelectorAll('[role="option"]')].find(o=>o.textContent.includes(${js(title)})).scrollIntoView({block:'center'});return true`);
    const [x, y] = await guest<[number, number]>('panel', `const r=[...d.querySelectorAll('[role="option"]')].find(o=>o.textContent.includes(${js(title)})).getBoundingClientRect(),o=w.frameElement.getBoundingClientRect();return [o.x+r.x+20,o.y+r.y+r.height/2]`);
    if (touch) { await c.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, radiusX: 2, radiusY: 2, force: 1, id: 1 }] }); await c.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); }
    else for (const type of ['mousePressed', 'mouseReleased']) await c.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
    await wait('panel', `d.querySelector('[data-testid="surface-header"]') && (d.querySelector('[data-testid="plan-selector"] .oc-sdk-trigger')?.getAttribute('aria-label')??'').includes(${js(title)})`, `rail shows ${title}`);
  };
  const railView = async (view: 'list' | 'map') => {
    const done = view === 'map' ? `d.querySelector('[data-testid="map-region"]')?.dataset.current==='true'` : `!!d.querySelector('.ap-tasks[data-complete]')&&!d.querySelector('[data-testid="map-region"]')`;
    // The reading's default view can still settle after the first paint: retry the real press.
    for (let attempt = 0; attempt < 4; attempt++) {
      await wait('panel', `d.querySelector('[data-testid="plan-view-${view}"] button')`);
      if (await guest<string>('panel', `return d.querySelector('[data-testid="plan-view-${view}"] button').getAttribute('aria-pressed')`) !== 'true') await click('panel', `[data-testid="plan-view-${view}"] button`);
      try { await wait('panel', done, `rail ${view}`, attempt === 3 ? 15000 : 3000); break; } catch (error) { if (attempt === 3) throw error; }
      await new Promise((r) => setTimeout(r, 400));
    }
    await settle('panel');
  };
  const boardPick = async (plan: string) => {
    await wait('page', `d.querySelector('[data-testid="plan-row-${plan}"]')||d.querySelector('[data-testid="plan-selector"]')`);
    if (await guest<boolean>('page', `const r=d.querySelector('[data-testid="plan-row-${plan}"]');return !!r&&r.checkVisibility()`)) await click('page', `[data-testid="plan-row-${plan}"]`);
    else {
      await click('page', '[data-testid="plan-selector"] .oc-sdk-trigger');
      await wait('page', `[...d.querySelectorAll('[role="option"]')].some(o=>o.id.endsWith(${js(plan)}))`);
      await guest('page', `[...d.querySelectorAll('[role="option"]')].find(o=>o.id.endsWith(${js(plan)})).click();return true`);
    }
    await wait('page', `d.querySelector('[data-testid="plan-${plan}"], [data-testid="map-region"]') && d.querySelector('[data-testid="surface-header"]')`, `board shows ${plan}`);
    await settle('page');
  };

  /** Geometry of a header: wrapped-line separators, fit, overlaps and the facts that must stay visible. */
  const headerFacts = (f: string) => guest<any>(f, `
    const head=d.querySelector('[data-testid="surface-header"]');if(!head)return null;
    // On the rail the header's parts stand on the name's line and have no box of their own.
    const outer=head.closest('.ap-rail-bar')??head;
    const vis=n=>n&&n.checkVisibility()&&n.getBoundingClientRect().width>1;
    const box=n=>{const r=n.getBoundingClientRect();return {l:r.left,r:r.right,t:r.top,b:r.bottom,w:r.width,h:r.height}};
    const mark=(n,p)=>{const s=w.getComputedStyle(n,p);return s.content&&s.content!=='none'&&s.content!=='normal'&&s.content!=='""'&&s.display!=='none'&&s.visibility!=='hidden'?s.content:null};
    const lines=list=>{const out=[];for(const n of list){const b=box(n),last=out.at(-1);if(last&&b.t<last.bottom-1){last.items.push(n);last.bottom=Math.max(last.bottom,b.b)}else out.push({items:[n],bottom:b.b})}return out};
    const separators=[];
    for(const meta of head.querySelectorAll('.ap-meta')){const items=[...meta.children].filter(vis);for(const [i,line] of lines(items).entries()){const first=line.items[0],lastItem=line.items.at(-1);const start=mark(first,'::before'),end=mark(lastItem,'::after');if(start&&(i>0||items.indexOf(first)>0))separators.push({line:i,start,text:first.textContent.slice(0,40)});if(end)separators.push({line:i,end,text:lastItem.textContent.slice(0,40)})}}
    const status=head.querySelector('[data-testid="plan-status-line"]'),word=head.querySelector('[data-testid="state-word"]'),progress=outer.parentElement.querySelector(':scope>[data-testid="plan-progress"]'),counts=progress?.querySelector('[data-testid="counts"]'),blocks=progress?.querySelector('[data-testid="progress-bar"]');
    const group=head.querySelector('[data-testid="linked-work"]');
    const parts=[word,counts,...(group?[...group.querySelectorAll('.ap-work-link,.ap-work-links-more')].filter(vis):[])].filter(vis);
    const overlaps=[];for(let i=0;i<parts.length;i++)for(let j=i+1;j<parts.length;j++){const a=box(parts[i]),b=box(parts[j]);if(a.l<b.r-0.5&&b.l<a.r-0.5&&a.t<b.b-0.5&&b.t<a.b-0.5)overlaps.push([parts[i].textContent,parts[j].textContent])}
    const title=d.querySelector('[data-testid="plan-title"]'),picker=d.querySelector('[data-testid="plan-selector"] .oc-sdk-trigger');
    const facts=[...head.querySelectorAll('[data-testid="quiet-plan-age"],.ap-meta time,[data-testid="plan-reported-span"],.ap-warn-badge,[data-testid="turn-observation"]')];
    const hr=box(outer);
    return {
      separators,overlaps,
      overflow:d.documentElement.scrollWidth>d.documentElement.clientWidth+0.5,
      headOverflow:[...head.querySelectorAll('*')].some(n=>n.checkVisibility()&&n.getBoundingClientRect().right>d.documentElement.clientWidth+0.5),
      overflowers:d.documentElement.scrollWidth>d.documentElement.clientWidth+0.5?[...d.body.querySelectorAll('*')].filter(n=>n.getBoundingClientRect().right>d.documentElement.clientWidth+0.5&&n.checkVisibility()).slice(0,6).map(n=>n.tagName+'.'+String(n.className).slice(0,60)+':'+(n.dataset.testid||'')+':'+Math.round(n.getBoundingClientRect().right)):[],
      countLines:counts?(box(counts).h<=40?1:2):null,countText:counts?.textContent??null,
      countEllipsis:counts?counts.scrollWidth>counts.clientWidth+1:null,
      // The big count leads the bar, on one line with it, under the state word.
      oneLine:word&&counts&&blocks?Math.abs((box(blocks).t+box(blocks).b)/2-(box(counts).t+box(counts).b)/2)<8&&box(counts).r<=box(blocks).l&&box(counts).t>=box(word).b-1:null,
      // A wrapped pill keeps its centre aligned, so its height is measured against one line of its text.
      pill:word?(()=>{const s=w.getComputedStyle(word),lh=parseFloat(s.lineHeight)||parseFloat(s.fontSize)*1.35,inner=box(word).h-parseFloat(s.paddingTop)-parseFloat(s.paddingBottom)-parseFloat(s.borderTopWidth)-parseFloat(s.borderBottomWidth);return {height:box(word).h,lineHeight:lh,oneLine:inner<=lh*1.5,clipped:word.scrollWidth>word.clientWidth+1}})():null,
      chipsOnLine:group&&word?[...group.querySelectorAll('.ap-work-link,.ap-work-links-more')].filter(vis).every(n=>Math.abs((box(n).t+box(n).b)/2-(box(word).t+box(word).b)/2)<14):null,
      chips:group?[...group.querySelectorAll('.ap-work-link')].filter(vis).length:0,control:group?.querySelector('.ap-work-links-more')?.checkVisibility()?group.querySelector('.ap-work-links-more').textContent:null,
      groupName:group?(group.getAttribute('aria-label')||d.getElementById(group.getAttribute('aria-labelledby'))?.textContent):null,
      labelVisible:group?vis(group.querySelector('.ap-work-links-label')):null,
      statusInHeader:!!status,word:word?.textContent??null,
      title:title?{text:title.textContent,visible:vis(title)&&w.getComputedStyle(title).clipPath==='none',tab:title.tabIndex,inBar:!!title.closest('.ap-rail-bar'),clipped:title.scrollWidth>title.clientWidth+1,tooltip:title.title||null}:null,
      picker:picker?{label:picker.getAttribute('aria-label'),text:picker.textContent,tooltip:picker.title||null,clipped:[...picker.querySelectorAll('.oc-sdk-trigger-value')].some(v=>v.scrollWidth>v.clientWidth+1),visible:vis(picker),geometry:[picker.closest('[data-testid="plan-selector"]'),picker.parentElement,picker,picker.querySelector('.oc-sdk-trigger-value'),picker.closest('[data-testid="plan-selector"]').parentElement].map(n=>n?Math.round(n.getBoundingClientRect().width)+':'+w.getComputedStyle(n).flex+':'+n.className:null)}:null,
      facts:facts.map(n=>({text:n.textContent,visible:vis(n),inside:box(n).r<=hr.r+0.5&&box(n).l>=hr.l-0.5})),
      legend:!!d.querySelector('[data-testid="progress-legend"]'),countsTwice:outer.parentElement.querySelectorAll('[data-testid="surface-header"] [data-testid="counts"],[data-testid="plan-progress"] [data-testid="counts"]').length!==1,
      bar:d.querySelector('[data-testid="progress-bar"]')?.getAttribute('aria-label')??null,
      headHeight:hr.h,switchTop:(d.querySelector('[data-testid="plan-view"]')?.getBoundingClientRect().top??0)+w.scrollY,
      progressTop:(d.querySelector('[data-testid="plan-progress"]')?.getBoundingClientRect().top??0)+w.scrollY,
      reserved:!!head.querySelector('.ap-meta[data-reserve]'),span:!!head.querySelector('[data-testid="plan-reported-span"]'),
    }`);
  /** Work Status: text, structure and styles that must not change. */
  const statusSignature = () => guest<any>('status', `
    const root=d.body,els=[...root.querySelectorAll('*')].filter(n=>n.checkVisibility());
    return {text:root.innerText,structure:els.map(n=>n.tagName.toLowerCase()+'.'+[...n.classList].sort().join('.')+(n.dataset.testid?'#'+n.dataset.testid:'')).join(' '),
      word:(()=>{const n=d.querySelector('[data-testid="state-word"]');if(!n)return null;const s=w.getComputedStyle(n);return {cls:n.className,font:s.font,color:s.color,bg:s.backgroundColor,pad:s.padding,border:s.borderTopWidth,radius:s.borderRadius}})(),
      height:d.documentElement.scrollHeight}`);

  await openPage(c, `http://127.0.0.1:${shell.port}/`);
  await viewport(390, 844, false);
  await evaluate(`qa.theme('dark');true`);
  for (const f of FRAMES) await wait(f, `d.querySelector('[data-testid="surface-header"],[data-testid="status-plan-title"],[data-testid="plan-list-heading"]')`, `${f} painted`);

  // 1. Captures and measurements: dark and light at 390 (board 1280), then the phone (375, touch).
  const quick = process.argv.includes('--quick');
  for (const mode of (quick ? ['dark', 'phone'] : ['dark', 'light', 'phone']) as ('dark' | 'light' | 'phone')[]) {
    const phone = mode === 'phone';
    await evaluate(`qa.theme(${js(phone ? 'dark' : mode)});true`);
    await viewport(phone ? 375 : 390, phone ? 812 : 844, phone);
    await show('panel');
    await pickRail('Refresh the studio website');
    await railView('list');
    await shot(`${mode}-rail-list`, 'panel', true);
    measures[`${mode}-rail-list`] = await headerFacts('panel');
    await railView('map');
    await shot(`${mode}-rail-map`, 'panel');
    measures[`${mode}-rail-map`] = { ...await headerFacts('panel'), mapFrame: await guest('panel', `const v=d.querySelector('.ap-map-viewport');return v?{height:v.getBoundingClientRect().height,top:v.getBoundingClientRect().top}:null`) };
    await viewport(phone ? 375 : 1280, phone ? 812 : 900, phone);
    await show('page');
    await boardPick('P-phone');
    await shot(`${mode}-board`, 'page');
    measures[`${mode}-board`] = await headerFacts('page');
    await viewport(phone ? 375 : 390, phone ? 812 : 844, phone);
    await show('status');
    await wait('status', `d.querySelector('[data-testid="status-plan-title"]')`);
    await settle('status');
    await shot(`${mode}-work-status`, 'status');
    measures[`${mode}-work-status`] = await statusSignature();
  }

  if (quick) throw Error('quick run: captures only');
  // 2. Wrapped metadata lines never start or end with a separator mark (phone board first: the
  //    reported defect), then fit on the rail at 390, 375 and 320 in three languages.
  await evaluate(`qa.theme('dark');true`);
  for (const size of [375, 320, 390]) {
    await viewport(size, 812, true);
    await show('page');
    await boardPick('P-long');
    const facts = await headerFacts('page');
    measures[`board-${size}-long`] = facts;
    check(`board:${size}:no-separator-starts-or-ends-a-line`, facts.separators.length === 0, facts.separators);
    if (enforce) {
      check(`board:${size}:no-overflow`, !facts.overflow, facts);
      check(`board:${size}:count-and-bar-one-line`, facts.oneLine === true && facts.countLines === 1 && !facts.countEllipsis, facts);
      check(`board:${size}:no-overlap`, facts.overlaps.length === 0, facts.overlaps);
      check(`board:${size}:stale-age-visible`, facts.facts.some((n: any) => /Updated/.test(n.text) && n.visible && n.inside), facts.facts);
    }
  }
  const longest = (locale: 'en' | 'ru' | 'zh-CN') => (['waiting-for-you', 'blocked', 'in-progress', 'idle', 'done', 'cancelled', 'failed'] as const).map((s) => planStatusLabel(s, locale)).sort((a, b) => b.length - a.length)[0]!;
  for (const locale of ['en', 'ru', 'zh-CN'] as const) {
    await evaluate(`qa.setLocale(${js(locale)});true`);
    for (const size of [390, 375, 320]) {
      await viewport(size, 844, size !== 390);
      await show('panel');
      for (const [plan, title] of [['P-long', LONG_TITLE], ['P-other', 'Plan from another setup'], ['P-done', 'Finished warm-up plan']] as const) {
        await pickRail(title);
        await railView('list');
        if (plan === 'P-long') {
          // The longest state label of this language, as text in the real pill (the fit is measured, not assumed).
          await guest('panel', `d.querySelector('[data-testid="state-word"]').textContent=${js(longest(locale))};return true`);
          await settle('panel');
        }
        const facts = await headerFacts('panel');
        measures[`rail-${locale}-${size}-${plan}`] = facts;
        const id = `rail:${locale}:${size}:${plan}`;
        check(`${id}:no-separator-starts-or-ends-a-line`, facts.separators.length === 0, facts.separators);
        if (!enforce) continue;
        check(`${id}:no-overflow`, !facts.overflow, facts);
        check(`${id}:no-overlap`, facts.overlaps.length === 0, facts.overlaps);
        check(`${id}:fraction-whole`, facts.countLines === 1 && !facts.countEllipsis && /\d+\/\d+/.test(facts.countText ?? ''), facts);
        check(`${id}:count-and-bar-one-line`, facts.oneLine === true, facts);
        check(`${id}:pill-text-one-line`, facts.pill?.oneLine === true && !facts.pill.clipped, { word: facts.word, pill: facts.pill });
        check(`${id}:no-legend-and-one-count`, !facts.legend && !facts.countsTwice, facts);
        check(`${id}:title-once-in-chooser`, !!facts.picker && facts.picker.label.includes(title) && /\d/.test(facts.picker.label) && facts.picker.text.includes(title.slice(0, 12)) && facts.picker.tooltip === title && facts.title && !facts.title.visible && facts.title.tab === -1 && facts.title.text === title, { picker: facts.picker, title: facts.title });
        if (plan === 'P-long') {
          check(`${id}:chips-on-the-state-line`, facts.chips + (facts.control ? 1 : 0) > 0 && facts.chipsOnLine === true && facts.labelVisible === false && /OpenChamber/.test(facts.groupName ?? ''), facts);
          check(`${id}:stale-age-visible-whole`, facts.facts.some((n: any) => n.visible && n.inside && /\d/.test(n.text)), facts.facts);
          check(`${id}:long-title-shortened-not-wrapped`, facts.picker.clipped === true || size === 390, facts.picker);
        }
        // A short title that fits shows in full (the chooser fills its line before it shortens).
        if (plan !== 'P-long' && size === 390) check(`${id}:short-title-not-clipped`, facts.picker?.clipped === false, facts.picker);
        if (plan === 'P-other') check(`${id}:source-warnings-visible`, facts.facts.filter((n: any) => n.visible && n.inside).length >= 2, facts.facts);
        if (plan === 'P-done') check(`${id}:closed-span-visible`, facts.facts.some((n: any) => n.visible && n.inside), facts.facts);
      }
    }
    // The board line (title, pill, More) and the count under it at phone widths with this language's longest label.
    for (const size of [375, 320]) {
      await viewport(size, 812, true);
      await show('page');
      await boardPick('P-long');
      await guest('page', `d.querySelector('[data-testid="state-word"]').textContent=${js(longest(locale))};return true`);
      await settle('page');
      const facts = await headerFacts('page');
      measures[`board-${locale}-${size}-long`] = facts;
      const id = `board:${locale}:${size}`;
      check(`${id}:no-separator-starts-or-ends-a-line`, facts.separators.length === 0, facts.separators);
      if (!enforce) continue;
      // The library row above (settings) overflows in Russian at 320 on dev already; it is outside the plan header.
      check(`${id}:header-no-overflow`, !facts.headOverflow, facts);
      check(`${id}:no-overlap`, facts.overlaps.length === 0, facts.overlaps);
      check(`${id}:count-and-bar-one-line`, facts.oneLine === true && facts.countLines === 1 && !facts.countEllipsis, facts);
      check(`${id}:pill-text-one-line`, facts.pill?.oneLine === true && !facts.pill.clipped, { word: facts.word, pill: facts.pill });
    }
  }
  await evaluate(`qa.setLocale('en');true`);

  if (enforce) {
    // 2b. A synthetic long title in the real chooser (also design-refactor-qa's widths): one line,
    //     shortened, and the chooser takes the room Settings and More leave. The chips beside it refit before the next paint.
    for (const size of [280, 360, 480]) {
      await viewport(size, 844, false); await show('panel'); await pickRail('Refresh the studio website'); await railView('list');
      const geometry = await guest<any>('panel', `return (async()=>{const p=d.querySelector('[data-testid="plan-selector"]'),v=p.querySelector('.oc-sdk-trigger-value'),bar=p.parentElement,original=v.textContent;v.textContent='A deliberately long synthetic plan title that should use the available rail width before it is shortened';await new Promise(r=>w.requestAnimationFrame(()=>w.requestAnimationFrame(r)));const a=v.getBoundingClientRect(),b=p.getBoundingClientRect(),others=[...bar.children].filter(n=>n!==p&&!n.classList.contains('ap-sr')&&n.checkVisibility()).map(n=>n.getBoundingClientRect()),result={oneLine:a.height<=parseFloat(w.getComputedStyle(v).lineHeight)*1.5,shortened:v.scrollWidth>v.clientWidth+1,gap:others.length?Math.min(...others.map(r=>r.left))-b.right:0,sameLine:others.every(r=>r.top<b.bottom&&r.bottom>b.top),overflow:d.documentElement.scrollWidth>w.innerWidth};v.textContent=original;return result})()`);
      check(`rail:${size}:long-title-uses-chooser-width`, geometry.oneLine && geometry.shortened && geometry.gap < 24 && geometry.sameLine && !geometry.overflow, geometry);
    }

    // 3. Bar summary carries the per-state counts; the counts line is gone.
    await viewport(390, 844, false); await show('panel'); await pickRail('Refresh the studio website'); await railView('list');
    const list = await headerFacts('panel');
    check('rail:390:short-title-not-clipped', list.picker?.clipped === false, list.picker);
    check('rail:bar-summary-states-every-count', /in progress/.test(list.bar) && /blocked/.test(list.bar) && /not started/.test(list.bar) && /skipped/.test(list.bar) && /remaining/.test(list.bar), list.bar);
    // Accessible reading order: label, the chips of its line, then the count; the chooser keeps the position.
    const ax = await (async () => {
      const tree = await c.send('Page.getFrameTree');
      const frameId = tree.frameTree.childFrames.find((x: any) => x.frame.url.includes('/ui/panel/')).frame.id;
      const nodes = (await c.send('Accessibility.getFullAXTree', { frameId })).nodes as any[];
      return nodes.filter((n) => !n.ignored).map((n) => `${n.role?.value}:${n.name?.value ?? ''}`).filter((s) => !/^(generic|none|InlineTextBox|LineBreak):/.test(s));
    })();
    const word = ax.findIndex((s) => /^StaticText:(Waiting for you|In progress|Blocked)$/.test(s)), count = ax.findIndex((s, i) => i > word && /^StaticText:\d+$/.test(s)), chip = ax.findIndex((s) => /^button:Host-linked/.test(s));
    check('rail:reading-order-label-chips-count', word >= 0 && count > word && (chip < 0 || chip > word && chip < count), ax.slice(Math.max(0, word - 3), word + 8));
    check('rail:chooser-states-position', ax.some((s) => /^combobox:Plan \d+ of \d+: Refresh the studio website/.test(s) || /^button:Plan \d+ of \d+: Refresh the studio website/.test(s)), ax.filter((s) => /Plan \d/.test(s)));
    measures.axRail = ax.slice(0, 60);

    // 4. The header height stays put while task detail loads (active plan, then the closed plan),
    //    on the rail and the board. A fresh guest has no detail cache, so the held read is real.
    const fresh = async (f: string, plan: string, title: string) => {
      await guest(f, 'w.__retired=true;return true');
      await evaluate(`qa.reload(${js(f)});true`);
      await wait(f, `!w.__retired&&!!d.querySelector('[data-testid="surface-header"]')`, `${f} reloaded`);
      // The rail reopens on its saved pick; the board is pointed at the plan through its list.
      if (!(await guest<boolean>(f, `return d.querySelector('[data-testid="plan-title"]')?.textContent===${js(title)}`)) && f === 'page') {
        // A closed plan's row sits in the collapsed Finished group of a fresh board: open the group first.
        await wait(f, `!!d.querySelector('[data-testid="plan-row-${plan}"]')||!!d.querySelector('[data-testid="board-finished-toggle"][aria-expanded="false"]')`, `board row ${plan} or Finished`);
        if (!(await guest<boolean>(f, `return !!d.querySelector('[data-testid="plan-row-${plan}"]')?.checkVisibility()`))) await click(f, '[data-testid="board-finished-toggle"][aria-expanded="false"]');
        await wait(f, `d.querySelector('[data-testid="plan-row-${plan}"]')?.checkVisibility()`, `board row ${plan} shown`);
        await click(f, `[data-testid="plan-row-${plan}"]`);
      }
      await wait(f, `d.querySelector('[data-testid="plan-title"]')?.textContent===${js(title)}`, `${f} shows ${plan}`);
    };
    const detailReady = `!!d.querySelector('.ap-tasks[data-complete]')||d.querySelector('[data-testid="map-region"]')?.dataset.current==='true'`;
    const heldRead = async () => { const end = Date.now() + 10000; while (Date.now() < end && !shell!.state.held.length) await new Promise((r) => setTimeout(r, 50)); return shell!.state.held.length; };
    for (const f of ['panel', 'page'] as const) {
      if (f === 'page') await viewport(1280, 900, false); else await viewport(390, 844, false);
      await show(f);
      for (const [plan, title] of [['P-long', LONG_TITLE], ['P-done', 'Finished warm-up plan']] as const) {
        if (f === 'panel') { await pickRail(title); await settle(f); } else await boardPick(plan);
        shell.state.holdDetail = true;
        await fresh(f, plan, title);
        const held = await heldRead();
        await settle(f);
        const pending = await headerFacts(f);
        shell.state.holdDetail = false;
        const released = shell.release();
        await wait(f, `(${detailReady})${plan === 'P-done' ? `&&!!d.querySelector('[data-testid="plan-reported-span"]')` : ''}`, `${f} ${plan} detail after release`);
        await settle(f);
        const loaded = await headerFacts(f);
        const id = `${f === 'panel' ? 'rail' : 'board'}:${plan}`;
        check(`${id}:detail-read-was-held`, held > 0 && released > 0 && !pending.span, { held, released, pendingSpan: pending.span });
        if (plan === 'P-done') check(`${id}:closed-plan-reserves-meta-while-loading`, pending.reserved === true && loaded.reserved === false && loaded.span === true, { pending: pending.reserved, loaded: [loaded.reserved, loaded.span] });
        check(`${id}:header-height-stable-while-detail-loads`, Math.abs(pending.headHeight - loaded.headHeight) < 1 && Math.abs(pending.progressTop - loaded.progressTop) < 1 && Math.abs(pending.switchTop - loaded.switchTop) < 1,
          { pending: [pending.headHeight, pending.progressTop, pending.switchTop], loaded: [loaded.headHeight, loaded.progressTop, loaded.switchTop] });
      }
    }
    // 4b. A closed plan whose detail read fails does not keep a blank reserved line.
    await viewport(390, 844, false); await show('panel');
    shell.state.failDetail = true; shell.state.failedDetail = 0;
    await fresh('panel', 'P-done', 'Finished warm-up plan');
    const failedRead = await (async () => { const end = Date.now() + 10000; while (Date.now() < end && !shell!.state.failedDetail) await new Promise((r) => setTimeout(r, 50)); return shell!.state.failedDetail; })();
    await wait('panel', `!d.querySelector('[data-testid="surface-header"] .ap-meta[data-reserve]')`, 'reservation released after a failed read', 10000).catch(() => {});
    await settle('panel');
    const failedFacts = await headerFacts('panel');
    shell.state.failDetail = false;
    check('rail:P-done:failed-detail-read-releases-reserved-line', failedRead > 0 && failedFacts.reserved === false && !failedFacts.span, { failedRead, reserved: failedFacts.reserved, span: failedFacts.span, headHeight: failedFacts.headHeight });
    await guest('panel', 'w.__retired=true;return true'); await evaluate(`qa.reload('panel');true`);
    await wait('panel', `!w.__retired&&!!d.querySelector('[data-testid="surface-header"]')`, 'panel reloaded after the failed read');

    // 5. A single plan shows its title as text on the chooser line; the heading is that title.
    await evaluate(`qa.setSession('S1');true`);
    await wait('panel', `d.querySelector('[data-testid="plan-title"]')?.textContent==='Write the launch announcement'`, 'single-plan rail');
    await settle('panel');
    const solo = await headerFacts('panel');
    check('rail:single-plan-title-visible-on-chooser-line', !solo.picker && solo.title.visible && solo.title.inBar && solo.title.tab === -1, solo.title);
    await shot('single-plan-rail', 'panel');
    // The state stands beside a name that leaves room for it, else close under it; the count follows at once.
    const rows = () => guest<any>('panel', `const at=q=>{const r=d.querySelector(q).getBoundingClientRect();return {l:r.left,r:r.right,t:r.top,b:r.bottom,m:(r.top+r.bottom)/2}};return {title:at('[data-testid="plan-title"]'),word:at('[data-testid="state-word"]'),more:at('[data-testid="more-trigger"]'),line:at('.ap-rail-chooser'),count:at('[data-testid="plan-progress"]'),sideways:d.documentElement.scrollWidth>d.documentElement.clientWidth}`);
    for (const size of [600, 480]) {
      await viewport(size, 844, false); await show('panel'); await wait('panel', `w.innerWidth===${size}`); await settle('panel');
      const named = await rows(), beside = Math.abs(named.word.m - named.title.m) < 3 && named.word.l >= named.title.r;
      check(`rail:${size}:state-beside-a-short-name`, beside && !named.sideways && named.count.t - named.line.b <= 12, named);
      await guest('panel', `const n=d.querySelector('[data-testid="plan-title"]');n.textContent=${js(LONG_TITLE)}.repeat(2);return true`); await settle('panel');
      const long = await rows();
      check(`rail:${size}:state-close-under-a-long-name`, long.word.t >= long.title.b - 1 && long.word.t - long.title.b <= 14 && long.title.r <= long.more.l && long.more.t === named.more.t && !long.sideways && long.count.t - long.line.b <= 12, long);
      await guest('panel', `d.querySelector('[data-testid="plan-title"]').textContent='Write the launch announcement';return true`);
    }
    await viewport(390, 844, false); await show('panel');

    // 6. After a recovered read, focus lands on the title heading (visually hidden beside a chooser).
    for (const [session, hidden] of [['M', true], ['S1', false]] as const) {
      await evaluate(`qa.setSession(${js(session)});true`);
      shell.state.failPlans = true;
      await evaluate(`qa.reload('panel');true`);
      await wait('panel', `[...d.querySelectorAll('[role="alert"] button')].some(b=>/Try again/.test(b.textContent))`, 'failed first read');
      shell.state.failPlans = false;
      await guest('panel', `[...d.querySelectorAll('[role="alert"] button')].find(b=>/Try again/.test(b.textContent)).dataset.qaRetry='1';return true`);
      await click('panel', '[data-qa-retry="1"]');
      await wait('panel', `d.activeElement?.dataset.testid==='plan-title'`, 'focus on the recovered title');
      const focused = await guest<any>('panel', `const t=d.activeElement;return {text:t.textContent,hidden:w.getComputedStyle(t).clipPath!=='none'||t.getBoundingClientRect().width<=1,picker:!!d.querySelector('[data-testid="plan-selector"]')}`);
      check(`rail:${session}:recovered-read-focuses-title`, focused.hidden === hidden && focused.picker === hidden, focused);
    }
  }
} catch (error) {
  crash = error instanceof Error ? error.stack ?? error.message : String(error);
  console.error(crash);
} finally {
  writeFileSync(join(artifacts, `${label}-results.json`), JSON.stringify({ label, results, failed, crash, screenshots, measures, browserErrors: browser?.page.errors ?? [] }, null, 2));
  await browser?.stop();
  await shell?.stop();
}
console.log(`${label}: ${results.length - failed}/${results.length} checks passed${crash ? ', crashed' : ''}; artifacts in ${artifacts}`);
if (crash || (enforce && failed)) process.exitCode = 1;
