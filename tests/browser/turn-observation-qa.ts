// Turn observation join QA: the GENERATED service entry (build/service/main.js, run `bun run build:all`
// first) over a disposable SQLite store written through production Store calls, with metadata-only
// turn events POSTed the way the host dispatcher sends them, and the rail, board and Work Status
// guests in a synthetic SDK shell in real Chromium. No live profile, host instance or model.
// Labelled QA seams only: failed proxy replies, an "old service" proxy that strips the optional
// annotation, a guest clock offset for report age, and optional pre-feature guest bundles.
// Usage: turn-observation-qa.ts --source --chromium <binary> --artifacts <dir> [--old-guest <dir with panel.js,page.js,status.js>]
//   [--before <dir with the same three bundles>]: serve those bundles throughout and capture only the
//   rail and board-search scenes as before-rail.png and before-board-search.png (owner comparison).
// Not native-host, relay or screen-reader proof.
import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { createServer as netServer } from 'node:net';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path, { join } from 'node:path';
import { SESSION_EVENTS_PATH, SESSION_EVENTS_WIRE_VERSION } from '@openchamber/sdk';
import { javascriptLiteral as js } from '../../shared/javascript-literal.ts';
import { RELEASE } from '../../shared/release.ts';
import { createManagedBindingDirectory, publishPrivateJson } from '../../shared/managed-binding.ts';
import { Store } from '../../shared/store.ts';
import type { Actor, ItemInput, Source } from '../../shared/progress.ts';
import { isolatedEnvironment } from '../fixtures/managed.ts';
import { createGuestAssets } from './source-guests.ts';
import { launchChromium } from './phone-cdp.ts';

const arg = (key: string) => (process.argv.includes(key) ? process.argv[process.argv.indexOf(key) + 1] : undefined);
const artifacts = arg('--artifacts'), chromium = arg('--chromium'), before = arg('--before'), oldGuest = before ?? arg('--old-guest');
if (!artifacts || !chromium) throw Error('Pass --chromium and --artifacts');
mkdirSync(artifacts, { recursive: true });
mkdirSync('/tmp/opencode', { recursive: true });

// ---- Disposable store and generated service ------------------------------------------------
const root = mkdtempSync('/tmp/opencode/turn-observation-qa-');
const env: NodeJS.ProcessEnv = { ...isolatedEnvironment(join(root, 'env')), OPENCHAMBER_SERVICE_TOKEN: 'fixture-only', OPENCHAMBER_SERVICE_DATA_DIR: join(root, 'service-data') };
mkdirSync(env.OPENCHAMBER_SERVICE_DATA_DIR!, { mode: 0o700 });
const roots = { configRoot: `${env.XDG_CONFIG_HOME}/opencode`, dataRoot: `${env.XDG_DATA_HOME}/opencode` };
for (const dir of Object.values(roots)) mkdirSync(dir, { mode: 0o700, recursive: true });
mkdirSync(join(root, 'store'), { mode: 0o700 });
const source: Source = { id: 'source-fixture', ...roots, verified: true };
const store = new Store(join(root, 'store', 'progress.sqlite'), { create: true });
store.registerSource(source);
store.installSubagentRuns();
const storeId = store.list().storeId;
publishPrivateJson(createManagedBindingDirectory(env), { protocolVersion: 2, schemaVersion: 2, installId: 'turn-fixture', version: RELEASE, database: store.file, storeId, source });

const project = { id: 'alpha', name: 'Alpha', directory: '/fixture/Alpha' };
const M: Actor = { sourceId: source.id, sessionId: 'M', agent: 'build', directory: project.directory, projectId: project.id, parentId: null, ancestry: [], verifiedSource: true };
const U: Actor = { ...M, sessionId: 'U' };
const C1: Actor = { ...M, sessionId: 'C1', agent: 'general', parentId: 'M', ancestry: ['M'] };
const exportItems: ItemInput[] = [
  { id: 'build', title: 'Build the exporter', kind: 'group' },
  { id: 'schema', title: 'Write the CSV schema', kind: 'task', status: 'working', parentId: 'build' },
  { id: 'encode', title: 'Encode dates as ISO 8601', kind: 'task', status: 'working', parentId: 'build' },
  { id: 'fixtures', title: 'Add export fixtures', kind: 'task', status: 'working', parentId: 'build' },
  { id: 'docs', title: 'Document the export options', kind: 'task', status: 'working' },
  { id: 'scope', title: 'Agree the export scope', kind: 'task', status: 'done' },
];
let rev = { export: 0, notes: 0, other: 0 };
const apply = (plan: keyof typeof rev, input: Record<string, unknown>, actor = M, child?: Actor) => { rev[plan] = store.apply({ plan, rev: rev[plan], oid: `${plan}-${rev[plan]}`, ...input }, actor, undefined, child).rev; };
apply('notes', { op: 'start', title: 'Release notes', items: [{ id: 'draft', title: 'Draft the notes', kind: 'task', status: 'pending' }, { id: 'outline', title: 'Outline', kind: 'task', status: 'done' }] });
apply('other', { op: 'start', title: 'Export notes for another team', items: [{ id: 'handover', title: 'Hand over the export notes', kind: 'task', status: 'working' }] }, U);
// Reported last, so the rail's automatic choice for session M is this plan.
apply('export', { op: 'start', title: 'Export pipeline', items: exportItems });
apply('export', { op: 'link', child: C1.sessionId, assign: ['docs'] }, M, C1);

let child: ChildProcess | undefined, port = 0;
const call = (route: string, init: { method?: string; body?: string } = {}) => fetch(`http://127.0.0.1:${port}${route}`, { method: init.method ?? 'GET', headers: { authorization: 'Bearer fixture-only', 'content-type': 'application/json' }, body: init.body, signal: AbortSignal.timeout(8000) });
async function startService() {
  const reservation = netServer(); reservation.listen(0, '127.0.0.1'); await once(reservation, 'listening');
  port = (reservation.address() as { port: number }).port; await new Promise<void>(r => reservation.close(() => r()));
  child = spawn(process.execPath, [path.resolve('build/service/main.js')], { env: { ...env, OPENCHAMBER_SERVICE_PORT: String(port) }, stdio: 'ignore' });
  for (const end = Date.now() + 15_000; ;) {
    try {
      const h = await (await call('/health')).json();
      if (h.ready && h.planTaskSearch === 1) return;
      if (h.state === 'starting') await call('/v1/setup');
    } catch {}
    if (Date.now() > end) throw Error('generated service did not become ready');
    await new Promise(r => setTimeout(r, 50));
  }
}
async function stopService() { if (child && child.exitCode === null) { const exited = once(child, 'exit'); child.kill('SIGTERM'); await exited; } child = undefined; }
let eventN = 0;
async function deliver(type: 'turn-finished' | 'turn-failed' | 'turn-started', actor: Actor) {
  await new Promise(r => setTimeout(r, 5)); // strictly after the latest report commit
  const n = ++eventN;
  const r = await call(SESSION_EVENTS_PATH, { method: 'POST', body: JSON.stringify({ v: SESSION_EVENTS_WIRE_VERSION, requestId: `delivery-${n}`,
    event: { id: `event-${n}`, type, at: Date.now(), session: { id: actor.sessionId, parentId: actor.parentId }, project: { directory: actor.directory }, linked: [] } }) });
  if (r.status !== 200) throw Error(`event ${type} refused: ${r.status}`);
}
const listed = async (plan: string) => ((await (await call('/v1/plans')).json()).data as { id: string; revision: number; turnObservation?: { workingTaskCount: number; kind: string; role: string } }[]).find(p => p.id === plan)!;

// ---- Synthetic SDK shell ------------------------------------------------------------------
const assets = createGuestAssets({ source: process.argv.includes('--source') });
const seams = { fail: false, strip: false, old: !!before, clock: 0 };
const sessions = [M, U, C1].map(a => ({ id: a.sessionId, title: `Example session ${a.sessionId}`, parentId: a.parentId, projectId: project.id, directory: project.directory, createdAt: 1, updatedAt: 2, archivedAt: null, worktree: null, activity: 'idle', outcome: null, items: [] }));
const light = { background: '#fafafa', elevated: '#fff', foreground: '#202124', muted: '#64676e', subtle: '#74777e', border: '#dedfe3', hover: '#f0f1f3', selection: '#e7eefb', focus: '#376bc4', primary: '#316ac3', mutedSurface: '#f3f4f6', elevatedForeground: '#202124', active: '#e7e9ed', selectionForeground: '#173964', primaryForeground: '#fff', primaryText: '#24579e', successText: '#237044', warningText: '#855900', errorText: '#ad3030', infoText: '#24579e', success: '#27824d', warning: '#a66c00', error: '#c23d3d', info: '#316ac3', font: 'system-ui, sans-serif', mono: 'monospace', radius: '6px' };
const dark = { ...light, background: '#191b20', elevated: '#24272e', foreground: '#e6e8ee', muted: '#a4a9b4', subtle: '#9298a4', border: '#414650', hover: '#343944', selection: '#293d60', mutedSurface: '#24272e', elevatedForeground: '#e6e8ee', active: '#3b4350', primary: '#83aff7', primaryText: '#a6c7ff', warningText: '#e8c372', errorText: '#ff9e9e', focus: '#90b8ff' };
const html = `<!doctype html><html><meta charset="utf-8"><style>html,body{margin:0;font:14px system-ui}main{display:flex;align-items:flex-start;gap:12px}iframe{display:block;width:100%;height:900px;border:0}section{display:none}</style><script>
const frames=['panel','page','status'],frame=f=>document.querySelector('iframe[data-frame="'+f+'"]'),send=(f,m)=>frame(f).contentWindow.postMessage({channel:'openchamber.sdk',v:1,...m},'*');
window.frame=frame;window.qa={session:'M',locale:'en',dark:false,requests:[],errors:[]};
const project=${js(project)},sessions=${js(sessions)},light=${js(light)},dark=${js(dark)};
const ready=f=>send(f,{type:'ready',payload:{theme:{mode:qa.dark?'dark':'light',tokens:qa.dark?dark:light},locale:qa.locale,directory:project.directory,session:qa.session?{id:qa.session}:null,surface:f,connection:{connected:true,account:'example-account'},settings:{},features:{deviceStorage:true},item:null}});
qa.ready=()=>{document.body.style.background=qa.dark?dark.background:light.background;frames.forEach(ready)};
qa.show=(list)=>{for(const n of document.querySelectorAll('section')){const w=list[n.dataset.frame];n.style.display=w?'block':'none';if(w)n.style.width=w+'px'}};
qa.reload=()=>{for(const f of frames)frame(f).src='/ui/'+f+'/index.html?load='+Date.now()};
qa.context=id=>{qa.session=id;for(const f of frames)send(f,{type:'session',payload:{session:id?{id,title:'Example session',busy:false}:null}})};
const snapshot=q=>q.kind==='projects'?{kind:'projects',state:'ready',projects:[project]}:q.kind==='worktrees'?{kind:'worktrees',projectId:q.projectId,state:'ready',worktrees:[]}:{kind:'sessions',projectId:q.projectId,state:'ready',coverage:[],sessions};
addEventListener('message',async e=>{const node=[...document.querySelectorAll('iframe')].find(n=>n.contentWindow===e.source),m=e.data;if(!node||m.channel!=='openchamber.sdk')return;const f=node.dataset.frame,result=payload=>send(f,{type:'result',id:m.id,ok:true,payload});
if(m.type==='hello')ready(f);
else if(m.type==='workspace-subscribe'){result();send(f,{type:'workspace',payload:{subscriptionId:m.payload.subscriptionId,snapshot:snapshot(m.payload.query)}})}
else if(m.type==='storage'){result({storage:true,op:m.payload.op,found:false,...(m.payload.op==='keys'?{keys:[]}:{})})}
else if(m.type==='service-request'){qa.requests.push({frame:f,method:m.payload.method,path:m.payload.path});const r=await fetch('/service',{method:'POST',body:JSON.stringify(m.payload)});result(await r.json())}else if(m.id)result()});
</script><main>${['panel', 'page', 'status'].map(f => `<section data-frame="${f}"><iframe data-frame="${f}" src="/ui/${f}/index.html"></iframe></section>`).join('')}</main></html>`;
const stripTurn = (body: any) => {
  for (const row of [...(Array.isArray(body?.data) ? body.data : []), ...(body?.plan ? [body.plan] : [])]) if (row && typeof row === 'object') delete row.turnObservation;
  return body;
};
const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url!, 'http://fixture.invalid');
    if (url.pathname === '/') { res.setHeader('content-type', 'text/html'); res.end(html); return; }
    const guest = /^\/ui\/(panel|status|page)\/main\.js$/.exec(url.pathname);
    if (guest && seams.old && oldGuest) { res.setHeader('content-type', 'text/javascript'); res.end(readFileSync(join(oldGuest, `${guest[1]}.js`))); return; }
    const asset = assets.read(url.pathname);
    if (asset) {
      const isHtml = url.pathname.endsWith('.html');
      res.setHeader('content-type', isHtml ? 'text/html' : 'text/javascript');
      // Labelled clock seam: the guest's wall clock runs ahead, so the same report reads older.
      res.end(isHtml && seams.clock ? asset.toString().replace('<head>', `<head><script>{const o=${seams.clock},n=Date.now;Date.now=()=>n()+o}</script>`) : asset);
      return;
    }
    if (url.pathname === '/service') {
      let text = ''; for await (const part of req) text += part;
      const q = JSON.parse(text);
      let reply: { status: number; body: string };
      if (seams.fail && ['/v1/plans', '/v1/search-state'].includes(q.path)) reply = { status: 503, body: JSON.stringify({ error: 'busy' }) };
      else {
        const query = q.query ? `?${new URLSearchParams(q.query)}` : '';
        const r = await call(q.path + query, { method: q.method, body: q.body });
        const body = await r.text();
        reply = { status: r.status, body: seams.strip && r.status === 200 ? JSON.stringify(stripTurn(JSON.parse(body))) : body };
      }
      res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(reply)); return;
    }
    res.statusCode = 204; res.end();
  } catch { res.statusCode = 500; res.end(); }
});

// ---- Browser steps ------------------------------------------------------------------------
const results: { id: string; pass: boolean; facts?: unknown }[] = [];
let failure: string | null = null;
let browser: Awaited<ReturnType<typeof launchChromium>> | undefined;
let dump: (() => Promise<unknown>) | null = null;
try {
  await startService();
  // 1. Readers closed: no guest frame exists yet. The host delivers a qualifying end.
  await deliver('turn-finished', M);
  const beforeRestart = await listed('export');
  // 2. Ordinary idle stop and restart of the service process; the cache survives in its data dir.
  await stopService();
  await startService();
  const afterRestart = await listed('export');
  const record = (id: string, pass: boolean, facts?: unknown) => { results.push({ id, pass, facts }); if (!pass) throw Error(id); };
  record('service-observation-survives-idle-restart', beforeRestart.turnObservation?.workingTaskCount === 3 && afterRestart.turnObservation?.workingTaskCount === 3 && afterRestart.revision === beforeRestart.revision,
    { before: beforeRestart.turnObservation, after: afterRestart.turnObservation, revision: afterRestart.revision });

  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  browser = await launchChromium(chromium);
  const c = browser.page;
  const evaluate = async <T = any>(expression: string): Promise<T> => { const r = await c.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text); return r.result.value as T; };
  const guest = <T = any>(f: string, code: string) => evaluate<T>(`(()=>{const w=frame(${js(f)}).contentWindow,d=w.document;${code}})()`);
  const wait = async (f: string, condition: string, label: string, ms = 20000) => {
    const ok = await evaluate<boolean>(`(async()=>{const end=performance.now()+${ms};while(performance.now()<end){try{const w=frame(${js(f)}).contentWindow,d=w.document;if(${condition})return true}catch{}await new Promise(r=>setTimeout(r,50))}return false})()`);
    if (!ok) throw Error(`Timeout ${f}: ${label}`);
  };
  const click = async (f: string, selector: string) => {
    const p = await evaluate<number[] | null>(`(async()=>{const fr=frame(${js(f)}),n=fr.contentDocument.querySelector(${js(selector)});if(!n)return null;n.scrollIntoView({block:'center'});await new Promise(r=>requestAnimationFrame(r));const a=fr.getBoundingClientRect(),b=n.getBoundingClientRect();return [a.left+b.left+b.width/2,a.top+b.top+b.height/2]})()`);
    if (!p) throw Error(`Missing ${f}: ${selector}`);
    for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await c.send('Input.dispatchMouseEvent', { type, x: p[0], y: p[1], button: 'left', clickCount: 1 });
  };
  dump = () => evaluate(`Object.fromEntries(['panel','page','status'].map(f=>{try{return [f,frame(f).contentDocument.body.innerText.slice(0,1500)]}catch(e){return [f,String(e)]}}))`);
  const shot = async (name: string) => { const r = await c.send('Page.captureScreenshot', { format: 'png' }); writeFileSync(join(artifacts, `${name}.png`), Buffer.from(r.data, 'base64')); };
  const note = `d.querySelector('[data-testid="turn-observation"]')`;
  const noteText = (f: string) => guest<string | null>(f, `return ${note}?.textContent ?? null`);
  const hasNote = (text: string) => `${note}?.textContent===${js(text)}`;
  const noNote = `!${note} && !!d.querySelector('[data-testid="surface-header"]')`;
  const title = (t: string) => `d.querySelector('[data-testid="plan-title"]')?.textContent===${js(t)}`;
  const EN3 = 'Turn ended; 3 tasks still marked working';

  await c.send('Runtime.enable'); await c.send('Page.enable');
  await c.send('Emulation.setDeviceMetricsOverride', { width: 1540, height: 960, deviceScaleFactor: 1, mobile: false });
  await c.send('Page.navigate', { url: `http://127.0.0.1:${(server.address() as { port: number }).port}` });
  await evaluate(`new Promise(r=>{const end=()=>window.qa?r():requestAnimationFrame(end);end()})`);
  await evaluate(`qa.show({panel:360,page:1100,status:0});true`);

  // 3. Open the rail after the restart: the matching count, no extra line in Work Status.
  // Before mode: the same scene with the earlier guests, settled once their detail has painted.
  // Earlier guests paint a legend line once detail arrives; current guests carry the counts in the bar's label.
  const settled = (f: string) => wait(f, `${title('Export pipeline')} && !!(d.querySelector('[data-testid="progress-legend"]')?.textContent?.trim() || d.querySelector('[data-testid="plan-progress"] [data-testid="progress-bar"]')?.getAttribute('aria-label'))`, `${f} before scene`).then(() => new Promise(r => setTimeout(r, 3500)));
  if (before) await settled('panel');
  else {
    await wait('panel', `${title('Export pipeline')} && ${hasNote(EN3)}`, 'rail note after restart');
    record('rail-shows-matching-count', true, { text: await noteText('panel') });
  }
  await shot(before ? 'before-rail' : 'rail-shown');
  rest: {
  await wait('status', `!!d.querySelector('.ap')`, 'work status painted');
  record('work-status-unchanged', await guest<boolean>('status', `return !${note}`));

  // 4. Board, opened from a search result.
  if (!before) {
    await wait('page', `${title('Export pipeline')} && ${hasNote(EN3)}`, 'board browse note');
    await shot('board-browse-shown');
  }
  await click('page', '#ap-search-q');
  await c.send('Input.insertText', { text: 'Export pipeline' });
  await wait('page', `d.getElementById('ap-search-q').value==='Export pipeline'`, 'search text');
  for (const type of ['keyDown', 'keyUp']) await c.send('Input.dispatchKeyEvent', { type, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, ...(type === 'keyDown' ? { text: '\r' } : {}) });
  const hit = `[data-testid="search-plan-${source.id}/export"]`;
  await wait('page', `!!d.querySelector(${js(hit)})`, 'search hit');
  await click('page', hit);
  if (before) { await settled('page'); await shot('before-board-search'); record('before-scenes-captured', true); break rest; }
  await wait('page', `${title('Export pipeline')} && ${hasNote(EN3)}`, 'board search note');
  record('board-search-result-shows-matching-count', true, { text: await noteText('page') });
  await shot('board-search-shown');
  await shot('shown');

  // 5. A later report clears it on both surfaces (new revision; the old end cannot qualify it).
  apply('export', { op: 'change', changes: [{ id: 'schema', status: 'done' }] });
  await wait('panel', noNote, 'rail cleared by report');
  await wait('page', noNote, 'board search cleared by report');
  record('later-report-clears', (await listed('export')).turnObservation === undefined, { revision: rev.export });
  await shot('cleared-by-report');

  // 6. A fresh end, then a same-session start at the SAME revision clears it without a report.
  await deliver('turn-finished', M);
  const EN2 = 'Turn ended; 2 tasks still marked working';
  await wait('panel', hasNote(EN2), 'rail note after second end');
  await wait('page', hasNote(EN2), 'board search note after second end');
  const pinned = (await listed('export')).revision;
  await deliver('turn-started', U); // another session alone does not clear it
  await new Promise(r => setTimeout(r, 3500));
  record('other-session-start-keeps-note', (await noteText('panel')) === EN2 && (await noteText('page')) === EN2);
  await deliver('turn-started', M);
  await wait('panel', noNote, 'rail cleared by same-session start');
  await wait('page', noNote, 'board search cleared by same-session start');
  record('same-session-start-clears-at-unchanged-revision', (await listed('export')).revision === pinned, { revision: pinned });
  await shot('cleared');
  await shot('cleared-by-start');

  // 7. A verified sub-agent's turn failure counts only its own linked task.
  await deliver('turn-failed', C1);
  const SUB = 'Sub-agent turn failed; 1 task still marked working';
  await wait('panel', hasNote(SUB), 'rail sub-agent failure');
  await wait('page', hasNote(SUB), 'board sub-agent failure');
  record('subagent-failure-own-task-only', true, { text: await noteText('page') });
  await shot('subagent-failed');

  // 8. Language change: the same reading in Russian and Simplified Chinese, then a narrow rail.
  for (const [locale, text] of [['ru', 'Ход субагента завершился с ошибкой; 1 задача всё ещё отмечена как «в работе»'], ['zh-CN', '子智能体轮次失败；仍有 1 个任务标记为进行中']] as const) {
    await evaluate(`qa.locale=${js(locale)};qa.ready();true`);
    await wait('panel', hasNote(text), `rail ${locale}`);
    await wait('page', hasNote(text), `board ${locale}`);
    record(`language-${locale}`, true);
    await shot(`language-${locale}`);
  }
  await evaluate(`qa.locale='ru';qa.ready();qa.show({panel:300,page:0,status:0});true`);
  await wait('panel', `${note}?.textContent.startsWith('Ход субагента')`, 'narrow rail note');
  record('narrow-rail-wraps', await guest<boolean>('panel', `const n=${note};return n.scrollWidth<=n.clientWidth+1 && n.getBoundingClientRect().right<=w.innerWidth`));
  await shot('rail-narrow-ru');
  await evaluate(`qa.locale='en';qa.ready();qa.show({panel:360,page:1100,status:0});true`);
  await wait('panel', hasNote('Sub-agent turn failed; 1 task still marked working'), 'back to English');

  // 9. A failed read hides the held note and keeps Try again; recovery decides again.
  seams.fail = true;
  await wait('panel', `!!d.querySelector('[data-testid="stale-banner"]') && !${note}`, 'rail failed read');
  await wait('page', `!${note} && !!d.querySelector('[data-testid="stale-banner"], [data-testid="search-failed"]')`, 'board failed read');
  record('failed-read-no-stale-note-retry-kept', await guest<boolean>('panel', `return [...d.querySelectorAll('[data-testid="stale-banner"] button')].some(b=>b.textContent==='Try again')`));
  await shot('rail-failed-read');
  seams.fail = false;
  await click('panel', '[data-testid="stale-banner"] button');
  await wait('panel', `!d.querySelector('[data-testid="stale-banner"]') && ${hasNote(SUB)}`, 'rail recovered');
  await wait('page', hasNote(SUB), 'board recovered');
  record('recovered-after-retry', true);

  // 10. Switch to unrelated plans: no line follows the selection.
  await evaluate(`qa.context('U');true`);
  await wait('panel', `${title('Export notes for another team')} && ${noNote}`, 'rail other session plan');
  await guest('page', `d.querySelector('[data-testid="search-clear"] button, button[data-testid="search-clear"]')?.click();return true`);
  await wait('page', `!!d.querySelector('[data-testid="plan-row-notes"]')`, 'board browse list');
  await click('page', '[data-testid="plan-row-notes"] button, [data-testid="plan-row-notes"]');
  await wait('page', `${title('Release notes')} && ${noNote}`, 'board unrelated plan');
  record('unrelated-plan-no-note', true);
  await shot('board-unrelated');
  await click('page', '[data-testid="plan-row-export"] button, [data-testid="plan-row-export"]');
  await wait('page', `${title('Export pipeline')} && ${hasNote(SUB)}`, 'board browse selection note');
  await evaluate(`qa.context('M');true`);
  await wait('panel', `${title('Export pipeline')} && ${hasNote(SUB)}`, 'rail back');
  record('board-browse-and-rail-return', true);
  await shot('board-browse-shown');

  // 11. An hour-old report: age and note are independent. Dark theme for coverage.
  seams.clock = 2 * 3_600_000;
  await evaluate(`qa.dark=true;qa.reload();true`);
  await wait('panel', `${hasNote(SUB)} && [...d.querySelectorAll('time')].some(t=>/2 hours ago/.test(t.textContent))`, 'rail old report');
  await wait('page', `${hasNote(SUB)}`, 'board old report');
  record('old-report-keeps-age-and-note', true);
  await shot('rail-old-report-dark');
  seams.clock = 0;
  await evaluate(`qa.dark=false;qa.reload();true`);
  await wait('panel', hasNote(SUB), 'reloaded');

  // 12. Old service / new guest: no annotation, no line, ordinary plan.
  seams.strip = true;
  await wait('panel', `${title('Export pipeline')} && ${noNote}`, 'old service rail');
  await wait('page', `${title('Export pipeline')} && ${noNote}`, 'old service board');
  record('old-service-new-guest', true);
  seams.strip = false;
  await wait('panel', hasNote(SUB), 'new service again');

  // 13. New service / old guest (pre-feature bundles): renders the plan, ignores the field.
  if (oldGuest) {
    seams.old = true;
    const errorsBefore = browser.page.errors.length;
    await evaluate(`qa.reload();true`);
    await wait('panel', `${title('Export pipeline')} && !${note}`, 'old guest rail');
    await wait('page', `!!d.querySelector('[data-testid="surface-header"]') && !${note}`, 'old guest board');
    record('new-service-old-guest', (await listed('export')).turnObservation?.role === 'subagent' && browser.page.errors.length === errorsBefore, { errors: browser.page.errors.slice(errorsBefore) });
    await shot('old-guest');
    seams.old = false;
  } else results.push({ id: 'new-service-old-guest', pass: true, facts: 'skipped: no --old-guest bundles' });
  const writes = await evaluate<string[]>(`[...new Set(qa.requests.filter(q=>q.method!=='GET').map(q=>q.path))]`);
  // Guests may ask Setup, which planning tools a folder uses, or run reconciliation; none may write a report, cleanup or lifecycle change.
  record('no-progress-write-from-guests', writes.every(p => p.startsWith('/v1/setup') || p === '/v1/planning-tools' || p.startsWith('/v1/subagent-runs')) && (await listed('export')).revision === rev.export, { writes, revision: rev.export });
  }
} catch (error) {
  failure = error instanceof Error ? error.message : String(error);
  try { writeFileSync(join(artifacts, 'turn-observation-qa-failure.json'), JSON.stringify(await dump?.(), null, 2)); } catch {}
} finally {
  writeFileSync(join(artifacts, 'turn-observation-qa.json'), JSON.stringify({ failure, results }, null, 2));
  try { await browser?.stop(); } catch {}
  server.close();
  await stopService().catch(() => {});
  assets.dispose();
  store.close();
  rmSync(root, { recursive: true, force: true });
}
console.log(JSON.stringify({ failure, passed: results.filter(r => r.pass).length, results: results.map(r => r.id) }));
if (failure) process.exitCode = 1;
