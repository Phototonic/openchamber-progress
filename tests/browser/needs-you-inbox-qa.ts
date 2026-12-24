// Disposable real-service inbox QA. Synthetic SDK/device storage, real Chromium pointer,
// touch and keyboard input. Not native-host, physical-phone or screen-reader speech proof.
// Usage: needs-you-inbox-qa.ts --source --real-service --chromium <binary> --artifacts <dir>
import { createServer } from 'node:http';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { javascriptLiteral as js } from '../../shared/javascript-literal.ts';
import { GUEST_PERMISSIONS } from './host-clipboard.ts';
import { createGuestAssets } from './source-guests.ts';
import { launchChromium } from './phone-cdp.ts';
import { inboxIntegration } from '../fixtures/inbox-integration.ts';
import { needsYouMembershipIntegration } from '../fixtures/needs-you-membership.ts';
import { S, SRC } from './fixtures.ts';
import { internalCopy } from './interface-copy.ts';
import { progressInput } from './progress-qa.ts';
import { boardInput } from './board-qa.ts';
import { stateWordIntegration } from '../fixtures/state-word.ts';
import { planStatusLabel } from '../../ui/shared/plan-status.ts';
import type { InterfaceLanguage } from '../../ui/shared/i18n.ts';

const arg = (key: string) => process.argv[process.argv.indexOf(key) + 1];
const artifacts = arg('--artifacts'), chromium = arg('--chromium');
if (!artifacts || !chromium) throw Error('Pass --chromium and --artifacts');
mkdirSync(artifacts, { recursive: true });
const plans = [
  { id: 'plan-alpha', title: 'Export pipeline', session: S.M, items: [
    { id: 'task-a', title: 'Choose CSV or JSON', kind: 'task' as const, status: 'blocked' as const, blocker: { category: 'decision' as const, reason: 'Two formats meet the brief.', nextAction: 'Pick CSV or JSON' } },
    { id: 'task-b', title: 'Review the notes', kind: 'task' as const, status: 'blocked' as const, blocker: { category: 'review' as const, reason: 'Check the literal <notes>.', nextAction: 'Approve or request changes' } },
  ] },
  { id: 'plan-beta', title: 'Rollout checklist', session: S.U, items: [
    { id: 'task-d', title: 'Approve the window', kind: 'task' as const, status: 'blocked' as const, blocker: { category: 'review' as const, reason: 'The window overlaps a freeze.' } },
    { id: 'task-e', title: 'Wait for another team', kind: 'task' as const, status: 'blocked' as const, blocker: { category: 'dependency' as const, reason: 'Other work first.' } },
  ] },
  { id: 'plan-gamma', title: 'Other blocked work', session: S.U, items: [
    { id: 'task-h', title: 'Future category', kind: 'task' as const, status: 'blocked' as const, blocker: { category: 'other' as const } },
  ] },
];
const real = await inboxIntegration(SRC, plans);
const membership = await needsYouMembershipIntegration(SRC, S.M, S.C1, true);
const word = await stateWordIntegration(SRC, S.M);
const assets = createGuestAssets({ source: process.argv.includes('--source') });
let fail = false, unsupported = false, rulePhase = false, wordPhase = false, incompleteZero = false;
let holdProgress: Promise<void> | null = null;
const failFirstContinuation = new Set<string>();
const project = { id: 'example', name: 'Example', directory: '/fixture/Alpha' };
const sessions = [S.M, S.U].map(id => ({ id, title: 'Example session', parentId: null, projectId: project.id, directory: project.directory, createdAt: 1, updatedAt: 2, archivedAt: null, worktree: null, activity: 'idle', outcome: null, items: [] }));
const light = { background: '#fafafa', elevated: '#fff', foreground: '#202124', muted: '#64676e', subtle: '#74777e', border: '#dedfe3', hover: '#f0f1f3', selection: '#e7eefb', focus: '#376bc4', primary: '#316ac3', mutedSurface: '#f3f4f6', elevatedForeground: '#202124', active: '#e7e9ed', selectionForeground: '#173964', primaryForeground: '#fff', primaryText: '#24579e', successText: '#237044', warningText: '#855900', errorText: '#ad3030', infoText: '#24579e', success: '#27824d', warning: '#a66c00', error: '#c23d3d', info: '#316ac3', font: 'system-ui, sans-serif', mono: 'monospace', radius: '6px' };
const dark = { ...light, background: '#191b20', elevated: '#24272e', foreground: '#e6e8ee', muted: '#a4a9b4', border: '#414650', hover: '#343944', mutedSurface: '#24272e', elevatedForeground: '#e6e8ee', primary: '#83aff7', warningText: '#e8c372', focus: '#90b8ff' };
const html = `<!doctype html><html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0;font:14px system-ui}iframe{display:block;width:100%;height:844px;border:0}section{width:600px;display:none}</style><script>
const frames=['panel','page','status'],frame=f=>document.querySelector('iframe[data-frame="'+f+'"]'),send=(f,m)=>frame(f).contentWindow.postMessage({channel:'openchamber.sdk',v:1,...m},'*');
window.frame=frame;window.qa={session:${js(S.M)},locale:'en',dark:false,phone:false,storage:new Map(),requests:[],messages:[],storageSupported:true,holdStorage:false,pendingStorage:[],keyboard:0,composed:[],toasts:[],copied:[],dirty:[],lists:[],badges:[]};
const project=${js(project)},sessions=${js(sessions)},light=${js(light)},dark=${js(dark)};
const ready=f=>send(f,{type:'ready',payload:{theme:{mode:qa.dark?'dark':'light',tokens:qa.dark?dark:light},locale:qa.locale,directory:project.directory,session:{id:qa.session},surface:f,connection:{connected:true,account:'example-account'},settings:{},features:{deviceStorage:qa.storageSupported,pageDirtyGuard:true},item:null,...(qa.phone?{device:{formFactor:'phone',pointer:'coarse',insets:{top:0,right:0,bottom:0,left:0},keyboard:qa.keyboard}}:{})}});
qa.ready=()=>frames.forEach(ready);qa.show=(f,width)=>{for(const n of document.querySelectorAll('section')){n.style.display=n.dataset.frame===f?'block':'none';n.style.width=width+'px'}};qa.tall=height=>{for(const n of document.querySelectorAll('iframe'))n.style.height=height+'px'};
qa.reload=f=>{const token=Date.now();frame(f).src='/ui/'+f+'/index.html?reload='+token;return token};
// The host's list again, for example after a session moved.
qa.relist=()=>{for(const l of qa.lists)send(l.f,{type:'workspace',payload:{subscriptionId:l.id,snapshot:snapshot(l.q)}})};qa.move=(id,directory)=>{sessions.find(s=>s.id===id).directory=directory;qa.relist()};
// Opening a chat closes the board and changes the session of every other frame, a moment later. qa.stuck: it says yes and nothing opens.
const openChat=id=>{if(qa.stuck)return;setTimeout(()=>{qa.session=id;qa.reload('page');for(const f of ['panel','status'])send(f,{type:'session',payload:{session:{id,title:'Example session',busy:false}}})},25)};
const snapshot=q=>q.kind==='projects'?{kind:'projects',state:'ready',projects:[project]}:q.kind==='worktrees'?{kind:'worktrees',projectId:q.projectId,state:'ready',worktrees:[]}:{kind:'sessions',projectId:q.projectId,state:'ready',coverage:[],sessions};
addEventListener('message',async e=>{const node=[...document.querySelectorAll('iframe')].find(n=>n.contentWindow===e.source),m=e.data;if(!node||m.channel!=='openchamber.sdk')return;const f=node.dataset.frame,result=payload=>send(f,{type:'result',id:m.id,ok:true,payload});qa.messages.push({f,type:m.type,payload:m.type==='open-session'?m.payload:undefined});
if(m.type==='hello')ready(f);
else if(m.type==='workspace-subscribe'){result();qa.lists.push({f,id:m.payload.subscriptionId,q:m.payload.query});send(f,{type:'workspace',payload:{subscriptionId:m.payload.subscriptionId,snapshot:snapshot(m.payload.query)}})}
else if(m.type==='storage'){const q=m.payload,k=(q.scope==='device'?'device':f)+':'+q.key;const viewDevice=k==='device:progress-view.v1',panelDevice=f==='panel'&&viewDevice;const reply=()=>{if(viewDevice&&q.op==='get'&&qa.failDeviceRead===f||panelDevice&&q.op==='set'&&qa.failDeviceWrite){send(f,{type:'result',id:m.id,ok:false,code:'HOST_UNAVAILABLE',error:'Synthetic device refusal'});return;}if(q.op==='set')qa.storage.set(k,q.value);if(q.op==='delete')qa.storage.delete(k);result({storage:true,op:q.op,found:qa.storage.has(k),value:qa.storage.get(k),...(q.op==='keys'?{keys:[]}:{})})};if(panelDevice&&q.op==='get'&&qa.holdStorage)qa.pendingStorage.push(reply);else reply()}
else if(m.type==='service-request'){qa.requests.push({frame:f,method:m.payload.method,path:m.payload.path,cursor:!!m.payload.query?.cursor,cursorToken:m.payload.query?.cursor});const r=await fetch('/service?frame='+f,{method:'POST',body:JSON.stringify(m.payload)});result(await r.json())}
else if(m.type==='compose'){qa.composed.push({f,session:qa.session,...m.payload});result()}
else if(m.type==='toast'){qa.toasts.push({f,...m.payload});result()}
else if(m.type==='badge'){qa.badges.push({f,count:m.payload.count});result()}
else if(m.type==='page-dirty'){qa.dirty.push(m.payload);if(m.id)result()}
else if(m.type==='clipboard-write'){if(qa.refuseCopy)send(f,{type:'result',id:m.id,ok:false,code:'HOST_UNAVAILABLE',error:'Synthetic clipboard refusal'});else{qa.copied.push(m.payload.text);result()}}
else if(m.type==='open-session'){result();openChat(m.payload.sessionId)}
else if(m.type==='open-surface'){if(f==='page'&&qa.noPanel){send(f,{type:'result',id:m.id,ok:false,code:'UNSUPPORTED',error:'Synthetic side panel refusal'});return}result();const item=m.payload.options?.item??m.payload.item;if(item)for(let i=0;i<4;i++)setTimeout(()=>send('panel',{type:'item',payload:{item}}),i*30)}
else if(m.id)result()});
</script>${['panel','page','status'].map(f => `<section data-frame="${f}"><iframe data-frame="${f}" src="/ui/${f}/index.html"></iframe></section>`).join('')}</html>`;
const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url!, 'http://fixture.invalid');
    if (url.pathname === '/') { res.setHeader('content-type', 'text/html'); res.end(html); return; }
    const asset = assets.read(url.pathname);
    if (asset) { res.setHeader('content-type', url.pathname.endsWith('.js') ? 'text/javascript' : 'text/html'); res.setHeader(...GUEST_PERMISSIONS); res.end(asset); return; }
    if (url.pathname === '/service') {
      let text = ''; for await (const part of req) text += part;
      const q = JSON.parse(text);
      if (q.path === '/v1/plans' && url.searchParams.get('frame') === 'panel') await holdProgress;
      if (unsupported) { delete q.query?.needsYou; delete q.query?.needsYouTiming; }
      const failWindow = q.path === '/v1/needs-you' && failFirstContinuation.delete(url.searchParams.get('frame') ?? '');
      const r = (fail && q.path === '/v1/plans') || failWindow ? { status: 503, body: { error: 'busy' } } : await (wordPhase ? word : rulePhase ? membership : real).request(q);
      // Labelled read seam: an unreadable plan can leave a genuinely unknown zero.
      if (incompleteZero) {
        const inbox = (q.path === '/v1/needs-you' ? r.body : r.body.needsYou) as { coverage: Record<string, unknown> } | undefined;
        if (inbox) Object.assign(inbox.coverage, { complete: false, gapped: true, skippedRecords: 1, reasons: ['invalid-snapshot'] });
      }
      if (unsupported && q.path === '/health') delete r.body.needsYouInbox;
      res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ status: r.status, body: JSON.stringify(r.body) })); return;
    }
    res.statusCode = 204; res.end();
  } catch { res.statusCode = 500; res.end(); }
});
await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
const browser = await launchChromium(chromium), c = browser.page;
const results: { id: string; pass: boolean; facts?: unknown }[] = [];
const check = (id: string, pass: boolean, facts?: unknown) => { results.push({ id, pass, facts }); if (!pass) throw Error(id); };
const evaluate = async <T = any>(expression: string): Promise<T> => { const r = await c.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text); return r.result.value; };
const guest = <T = any>(f: string, code: string) => evaluate<T>(`(()=>{const w=frame(${js(f)}).contentWindow,d=w.document;${code}})()`);
const wait = async (f: string, condition: string, ms = 20000) => {
  const ok = await evaluate<boolean>(`(async()=>{const end=performance.now()+${ms};while(performance.now()<end){try{const w=frame(${js(f)}).contentWindow,d=w.document;if(${condition})return true}catch{}await new Promise(r=>requestAnimationFrame(r))}return false})()`);
  if (!ok) throw Error(`Timeout ${f}: ${condition}`);
};
const key = async (k: string, shift = false) => { for (const type of ['keyDown', 'keyUp']) await c.send('Input.dispatchKeyEvent', { type, key: k, code: k, modifiers: shift ? 8 : 0, windowsVirtualKeyCode: k === 'Tab' ? 9 : k === 'Escape' ? 27 : k === 'Home' ? 36 : k === 'ArrowDown' ? 40 : 13, ...(k === 'Enter' && type === 'keyDown' ? { text: '\r' } : {}) }); };
const click = async (f: string, selector: string, touch = false, duringPress?: () => Promise<void>, settle = false) => {
  const p = await evaluate<number[]>(`(async()=>{
    const fr=frame(${js(f)}),selector=${js(selector)},doc=fr.contentDocument;
    doc.querySelector(selector)?.scrollIntoView({block:'center'});fr.scrollIntoView();
    let last,reason='Missing';
    for(let i=0;i<${settle ? 30 : 1};i++){
      await new Promise(r=>requestAnimationFrame(r));
      const n=doc.querySelector(selector);
      if(n){
        const a=n.getBoundingClientRect(),b=fr.getBoundingClientRect();
        const px=a.x+Math.min(12,a.width/2),py=a.y+Math.min(12,a.height/2),x=b.x+px,y=b.y+py;
        if(!a.width||!a.height)reason='Hidden';
        else if(!n.contains(doc.elementFromPoint(px,py))||document.elementFromPoint(x,y)!==fr)reason='Obscured';
        else{
          if(!${settle}||(last?.node===n&&last.x===x&&last.y===y))return [x,y];
          last={node:n,x,y};
          reason='Unstable';
          continue;
        }
      }else reason='Missing';
      last=undefined;
    }
    throw Error(reason+' '+selector);
  })()`);
  if (touch) { await c.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: p[0], y: p[1] }] }); await c.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); }
  else for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) {
    await c.send('Input.dispatchMouseEvent', { type, x: p[0], y: p[1], button: 'left', clickCount: 1 });
    if (type === 'mousePressed') await duringPress?.();
  }
};
const tabTo = async (f: string, selector: string, backwards = false) => { await guest(f, 'w.focus();return true'); for (let i = 0; i < 100; i++) { if (await guest<boolean>(f, `return !!d.activeElement?.matches(${js(selector)})`)) return; await key('Tab', backwards); } throw Error(`Tab never reached ${selector}`); };
const progressUi = progressInput({ guest, wait: (surface, condition, _label, ms) => wait(surface, condition, ms), click });
const shot = async (name: string) => { const r = await c.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false }); writeFileSync(join(artifacts, `${name}.png`), Buffer.from(r.data, 'base64')); };
const footerRetry = '[data-testid="rail-footer"] [data-testid="needs-you-retry"] button';
const controlSelectors = [
  '[data-testid="plan-view-list"] button[aria-pressed="true"]',
  '[data-testid="plan-view-map"] button[aria-pressed="false"]',
  '[data-testid="stale-banner"] button',
  footerRetry,
];
const controlContrast = (selectors = controlSelectors) => guest<{ ratio: number; color: string; opacity: string }[]>('panel', `
  const pixel=()=>{const c=d.createElement('canvas');c.width=c.height=1;return c.getContext('2d',{willReadFrequently:true})};
  const x=pixel(), ink=pixel();
  const paint=(ctx,color)=>{ctx.fillStyle=color;ctx.fillRect(0,0,1,1)};
  const lum=rgb=>rgb.reduce((s,v,i)=>{v/=255;return s+(v<=.04045?v/12.92:((v+.055)/1.055)**2.4)*[.2126,.7152,.0722][i]},0);
  return ${js(selectors)}.map(selector=>{
    const n=d.querySelector(selector);
    const button=w.getComputedStyle(n), color=w.getComputedStyle(n.lastElementChild??n).color;
    const layers=[];for(let a=n.parentElement;a;a=a.parentElement)layers.unshift(w.getComputedStyle(a).backgroundColor);
    if(button.backgroundImage!=='none')throw Error('Measure the button without its hover/focus overlay: '+selector);
    const rendered=text=>{
      x.clearRect(0,0,1,1);ink.clearRect(0,0,1,1);
      for(const layer of layers)paint(x,layer);
      paint(ink,button.backgroundColor);
      if(text)paint(ink,color);
      x.globalAlpha=Number(button.opacity);x.drawImage(ink.canvas,0,0);x.globalAlpha=1;
      return [...x.getImageData(0,0,1,1).data].slice(0,3);
    };
    const foreground=rendered(true),background=rendered(false),a=lum(foreground),b=lum(background);
    return {selector,foreground,background,ratio:(Math.max(a,b)+.05)/(Math.min(a,b)+.05),
      color,fill:button.backgroundColor,opacity:button.opacity};
  });
`);
const count = (n: number) => `d.querySelector('[data-testid="needs-you-count"]')?.dataset.count==='${n}'`;
const row = (id: string) => `[data-testid="needs-you-row"][data-task="${id}"]`;
const open = (id: string) => `${row(id)} .ap-inbox-open`;
/** The rail's Needs you list lives in the footer bar's sheet: open it from its entry, or close it (it covers part of the reading). */
const sheet = async (show = true) => {
  if (await guest<boolean>('panel', `return d.querySelector('[data-testid="needs-you-toggle"]')?.getAttribute('aria-expanded')===${js(String(!show))}`)) await click('panel', '[data-testid="needs-you-toggle"]');
  await wait('panel', show ? `!!d.querySelector('[data-testid="needs-you-sheet"]')` : `!d.querySelector('[data-testid="needs-you-sheet"]')`);
};
const live = `d.querySelector('[data-testid="frame-status"]')`;
const focusAt = (selector: string) => `d.activeElement?.matches(${js(selector)})`;
const retryBusy = (selector: string) => `d.querySelector(${js(selector)})?.matches('[aria-busy="true"][aria-disabled="true"]')`;
const retryFailed = `d.querySelector('[data-testid="footer-retry-failed"]')`;
/** Whether Hide stands whole under the answer box, clear of the box and of every shadow the box paints below itself. */
const clearHide = `(()=>{const e=d.querySelector('[data-testid="needs-you-reply"]'),h=d.querySelector('${row('task-a')} [data-testid="needs-you-hide"] button').getBoundingClientRect(),v=d.querySelector('[data-testid="needs-you-sheet-body"]').getBoundingClientRect();
  const under=w.getComputedStyle(e).boxShadow.split(/,(?![^(]*\\))/).map(s=>s.replace(/\\([^)]*\\)/,'').match(/-?[\\d.]+px/g)?.map(parseFloat)??[]).map(([,y=0,blur=0,spread=0])=>y+blur+spread);
  return h.top>=e.getBoundingClientRect().bottom+Math.max(0,...under)-.5&&h.bottom<=v.bottom+1})()`;
const painted = () => guest('panel', 'return new Promise(resolve=>w.requestAnimationFrame(()=>w.requestAnimationFrame(resolve)))');
const announceLog = () => guest('panel', `
  w.observeOutcomes?.disconnect();w.outcomes=[];
  w.observeOutcomes=new w.MutationObserver(()=>{const text=${live}.textContent;if(text)w.outcomes.push(text)});
  w.observeOutcomes.observe(${live},{childList:true});return true`);
const themes = async (name: string) => {
  for (const darkMode of [false, true]) {
    await evaluate(`qa.dark=${darkMode};qa.ready();true`);
    await wait('panel', `d.documentElement.dataset.ocTheme===${js(darkMode ? 'dark' : 'light')}`);
    await shot(`${name}-${darkMode ? 'dark' : 'light'}`);
  }
};
const locales = ['en', 'ru', 'zh-CN'] as const;

async function verifyRailHideFailure() {
  const hide = `${row('task-a')} [data-testid="needs-you-hide"] button`;
  await announceLog();
  await evaluate('qa.failDeviceWrite=true;true');
  for (const [index, locale] of locales.entries()) {
    await evaluate(`qa.locale=${js(locale)};qa.ready();true`);
    await wait('panel', `d.documentElement.lang===${js(locale)}`);
    await tabTo('panel', hide); await key('Enter');
    const error = `d.querySelector('[data-testid="needs-you-sheet"] [data-testid="needs-you-hide-error"]')`;
    await wait('panel', `${error} && ${live}?.textContent===${error}.textContent`);
    check(`hide-failed-in-sheet-${locale}`, await guest('panel', `return ${focusAt(hide)} && ${count(2)} && !d.querySelector('[data-testid="needs-you-undo-hide"]')`));
    await themes(`hide-failed-${locale}`);
    check(`hide-announced-once-${locale}`, await guest('panel', `return w.outcomes.length===${index + 1}`));
  }
  await evaluate("qa.failDeviceWrite=false;qa.locale='en';qa.dark=false;qa.ready();true");
  await wait('panel', `d.documentElement.lang==='en' && d.documentElement.dataset.ocTheme==='light'`);
}

async function verifyRailRetries() {
  const progress = footerRetry, saved = '[data-testid="needs-you-device-retry"] button';
  await announceLog();
  fail = true;
  await wait('panel', `!!d.querySelector(${js(progress)})`);
  check('failed-read-not-empty', await guest('panel', `return !!d.querySelector('[data-testid="needs-you-stale"]')`));
  await verifyStaleControlContrast();
  for (const [index, locale] of locales.entries()) {
    await evaluate(`qa.locale=${js(locale)};qa.ready();true`);
    await wait('panel', `d.documentElement.lang===${js(locale)}`);
    let release!: () => void;
    holdProgress = new Promise(resolve => { release = resolve; });
    const listReads = `qa.requests.filter(q=>q.frame==='panel'&&q.path==='/v1/plans').length`;
    const refreshes = `qa.requests.filter(q=>q.frame==='panel'&&q.path==='/health').length`;
    const before = await evaluate<number>(listReads), beforeRefreshes = await evaluate<number>(refreshes);
    await tabTo('panel', progress); await key('Enter');
    await wait('panel', retryBusy(progress));
    await wait('panel', `${listReads}>${before}`);
    if (locale === 'en') await verifyBusyRetryContrast(progress);
    await key('Enter'); await themes(`progress-busy-${locale}`);
    check(`progress-busy-focus-${locale}`, await guest('panel', `return ${focusAt(progress)} && ${retryBusy(progress)} && ${listReads}===${before + 1}`));
    holdProgress = null; release();
    await wait('panel', `${retryFailed} && ${live}?.textContent.startsWith(${retryFailed}.textContent)`);
    check(`progress-failed-focus-${locale}`, await guest('panel', `return ${focusAt(progress)} && !(${retryBusy(progress)})`));
    // The existing busy GET path allows one transport retry within one refresh, not another refresh.
    const observed = await guest<{ announcements: number; refreshes: number; listReads: number }>('panel', `return {announcements:w.outcomes.length,refreshes:${refreshes}-${beforeRefreshes},listReads:${listReads}-${before}}`);
    check(`progress-announced-once-${locale}`, observed.announcements === index + 1 && observed.refreshes === 1, observed);
    check(`progress-list-read-bound-${locale}`, observed.listReads <= 2, observed);
    await themes(`progress-failed-${locale}`);
  }
  await evaluate("qa.locale='en';qa.dark=false;qa.ready();true");
  await wait('panel', `d.documentElement.lang==='en'`);
  fail = false;
  await key('Enter');
  await wait('panel', `${focusAt('[data-testid="needs-you-toggle"]')} && ${live}?.textContent.includes('Progress loaded again')`);
  check('retry-success-focuses-entry-with-notice', await guest('panel', `return d.querySelector('[data-testid="focus-handoff-notice"]')?.textContent.includes('Progress loaded again')`));

  await announceLog();
  await evaluate(`qa.failDeviceRead='panel';true`);
  await wait('panel', `!!d.querySelector(${js(saved)})`);
  for (const [index, locale] of locales.entries()) {
    await evaluate(`qa.locale=${js(locale)};qa.holdStorage=true;qa.ready();true`);
    await wait('panel', `d.documentElement.lang===${js(locale)}`);
    await tabTo('panel', saved); await key('Enter');
    await wait('panel', `${retryBusy(saved)} && qa.pendingStorage.length>0`);
    await key('Enter'); await themes(`device-busy-${locale}`);
    check(`device-busy-focus-${locale}`, await guest('panel', `return ${focusAt(saved)} && ${retryBusy(saved)}`));
    await evaluate('qa.holdStorage=false;qa.pendingStorage.splice(0).forEach(reply=>reply());true');
    await wait('panel', `${retryFailed} && ${live}?.textContent.startsWith(${retryFailed}.textContent)`);
    await themes(`device-failed-${locale}`);
    check(`device-failed-focus-once-${locale}`, await guest('panel', `return ${focusAt(saved)} && w.outcomes.length===${index + 1}`));
  }
  // Clear the failure only once the retry is running: an ordinary refresh that recovers first
  // would take the control away before the key press.
  await evaluate("qa.locale='en';qa.dark=false;qa.holdStorage=true;qa.ready();true");
  await wait('panel', `d.documentElement.lang==='en' && ${focusAt(saved)}`);
  await key('Enter');
  await wait('panel', `${retryBusy(saved)} && qa.pendingStorage.length>0`);
  await evaluate('qa.failDeviceRead=false;qa.holdStorage=false;qa.pendingStorage.splice(0).forEach(reply=>reply());true');
  await wait('panel', `${focusAt('[data-testid="needs-you-toggle"]')} && ${live}?.textContent.includes('Choices on this device')`);
  await painted();
  check('device-retry-recovers-once', await guest('panel', `return w.outcomes.length===${locales.length + 1} && !d.querySelector(${js(saved)})`));
}

/** A problem that clears on an ordinary refresh takes its retry away unpressed: a focused one hands focus on as a press would. */
async function verifyUnpressedRecovery() {
  const toggle = '[data-testid="needs-you-toggle"]', saved = '[data-testid="needs-you-device-retry"] button', banner = '[data-testid="stale-banner"] button';
  const notice = `d.querySelector('[data-testid="focus-handoff-notice"]')`;
  const loaded = 'Progress loaded again', choices = 'Choices on this device are available again';
  const cases = [
    { id: 'rail-device', f: 'panel', device: true, control: saved, landing: toggle, says: choices },
    { id: 'rail-list', f: 'panel', device: false, control: footerRetry, landing: toggle, says: loaded },
    { id: 'rail-banner', f: 'panel', device: false, control: banner, landing: '[data-testid="plan-title"]', says: loaded },
    { id: 'board-device', f: 'page', device: true, control: saved, landing: toggle, says: choices },
    { id: 'board-list', f: 'page', device: false, control: '[data-testid="needs-you-retry"] button', landing: toggle, says: loaded },
    { id: 'board-banner', f: 'page', device: false, control: banner, landing: '[data-testid="plan-list-heading"]', says: loaded },
    { id: 'status-banner', f: 'status', device: false, control: '[data-testid="status-retry"] button', landing: '[data-testid="status-plan-title"]', says: loaded },
  ];
  const wide = { panel: 600, page: 1200, status: 390 } as Record<string, number>;
  const breaks = async (f: string, device: boolean) => { if (device) await evaluate(`qa.failDeviceRead=${js(f)};true`); else fail = true; };
  const clears = async (f: string, control: string) => {
    fail = false; await evaluate('qa.failDeviceRead=null;true');
    await wait(f, `!d.querySelector(${js(control)})`);
    await guest(f, 'return new Promise(resolve=>w.requestAnimationFrame(()=>w.requestAnimationFrame(resolve)))');
  };
  for (const { id, f, device, control, landing, says } of cases) {
    await evaluate(`qa.show(${js(f)},${wide[f]});true`);
    const open = (is: boolean) => `d.querySelector(${js(toggle)})?.getAttribute('aria-expanded')===${js(String(is))}`;
    // The board shows its inbox only while open.
    if (f === 'page' && !await guest<boolean>(f, `return ${open(true)}`)) { await click(f, toggle, false, undefined, true); await wait(f, open(true)); }
    await breaks(f, device);
    if (f === 'page' && device) {
      // A saved choice that cannot be read leaves an open inbox open, with the error and its retry in it.
      await wait(f, `!!d.querySelector(${js(control)})||${open(false)}`);
      check('failed-device-read-keeps-inbox-open', await guest<boolean>(f, `return ${open(true)}&&!!d.querySelector('[data-testid="needs-you-device-error"]')&&!!d.querySelector(${js(control)})`));
      if (await guest<boolean>(f, `return ${open(false)}`)) await click(f, toggle, false, undefined, true);
    }
    await wait(f, `!!d.querySelector(${js(control)})`);
    await tabTo(f, control);
    await clears(f, control);
    const facts = await guest<{ at: string; said: string | null; role: string | null }>(f, `return {at:d.activeElement?.dataset.testid??d.activeElement?.tagName,said:${notice}?.textContent??null,role:${notice}?.getAttribute('role')??null}`);
    check(`unpressed-recovery-${id}`, await guest<boolean>(f, `return !!${focusAt(landing)}`) && facts.said?.startsWith(says) === true && facts.role === 'status', facts);
    await shot(`unpressed-recovery-${id}`);
  }
  await evaluate(`qa.show('panel',600);true`);
  // Focus the reader moved elsewhere, or gave up, stays where it is.
  const elsewhere = '[data-testid="plan-view-history"] button';
  for (const away of ['control', 'nothing'] as const) {
    await breaks('panel', true);
    await wait('panel', `!!d.querySelector(${js(saved)})`);
    await tabTo('panel', saved);
    if (away === 'control') await tabTo('panel', elsewhere, true); else await guest('panel', 'd.activeElement.blur()');
    await clears('panel', saved);
    check(`unpressed-recovery-leaves-focus-on-${away}`, await guest<boolean>('panel', `return ${away === 'control' ? focusAt(elsewhere) : 'd.activeElement===d.body'} && !${notice}`));
  }
}

/** The host keeps the frame of a closed or covered panel running: the ways it is laid out then, and the mark for what is new. */
async function verifyRailDot() {
  // Closed without room, closed as in OpenChamber 2.10.2 beside Work Status, closed as in 2.11, and behind another tab, which cannot be told from open.
  const layouts = [
    ['width-0', `section.style.cssText='display:block;position:absolute;right:0;width:0;overflow:clip'`, true],
    ['cut-off', `section.style.cssText='display:block;width:310px;overflow:clip;opacity:0';section.inert=true`, true],
    ['content-hidden', `section.style.contentVisibility='hidden'`, true],
    ['covered', `section.style.opacity='0';section.style.pointerEvents='none';section.inert=true`, false],
  ] as const;
  // The refresh, and the changed plan for the view behind it.
  const ordinary = ['GET /health', 'GET /v1/plan', 'GET /v1/plans'];
  let since = 0;
  const badges = () => evaluate<{ f: string; count: number | null }[]>(`qa.badges.slice(${since})`);
  const heard = (n: number) => evaluate<boolean>(`(async()=>{const end=performance.now()+12000;while(performance.now()<end){if(qa.badges.length>=${since + n})return true;await new Promise(r=>setTimeout(r,50))}return false})()`);
  await evaluate(`qa.show('panel',600);true`);
  await reads('panel');
  for (const [name, layout, closed] of layouts) {
    // Focus stays in the panel's document: the repaint for the new item gives it back to its control.
    await tabTo('panel', '[data-testid="needs-you-toggle"]');
    since = await evaluate<number>('qa.badges.length');
    await evaluate(`(()=>{const node=frame('panel'),section=node.parentElement;node.blur();node.style.width='600px';${layout}})();true`);
    await reads('panel');
    check(`rail-dot-${name}-nothing-new`, (await badges()).length === 0, await badges());
    const from = await evaluate<number>('qa.requests.length');
    real.ask(`A new question while the panel is away (${name})`, 'Pick one');
    if (closed) check(`rail-dot-${name}-marks-new-item`, await heard(1), await badges());
    await reads('panel');
    const once = await badges();
    check(`rail-dot-${name}-${closed ? 'says-it-once' : 'counts-as-shown'}`, closed ? once.length === 1 && once[0].f === 'panel' && once[0].count === 1 : once.length === 0, once);
    const asked = await evaluate<string[]>(`[...new Set(qa.requests.slice(${from}).filter(q=>q.frame==='panel').map(q=>q.method+' '+q.path))]`);
    check(`rail-dot-${name}-asks-nothing-more`, asked.every(path => ordinary.includes(path)), asked);
    await evaluate(`(()=>{const node=frame('panel');node.style.width='';node.parentElement.inert=false;node.parentElement.removeAttribute('style');qa.show('panel',600)})();true`);
    if (closed) check(`rail-dot-${name}-reopening-clears`, await heard(2) && (await badges()).at(-1)!.count === null, await badges());
    await reads('panel');
    check(`rail-dot-${name}-open-panel-stays-silent`, (await badges()).length === (closed ? 2 : 0), await badges());
  }
  real.resolvePlan('plan-alpha', false);
  await reads('panel');
}

async function verifyStaleControlContrast() {
  await progressUi.view('panel', 'list');
  await c.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 0, y: 0 });
  await guest('panel', `d.activeElement?.blur()`);
  const contrast = [];
  const showTheme = async (locale: string, theme: 'light' | 'dark') => {
    await evaluate(`qa.locale=${js(locale)};qa.dark=${theme === 'dark'};qa.ready();true`);
    await wait('panel', `d.documentElement.lang===${js(locale)} && d.documentElement.dataset.ocTheme===${js(theme)} && ${js(controlSelectors)}.every(s=>d.querySelector(s))`);
  };
  const settleControls = () => guest('panel', `return Promise.allSettled(${js(controlSelectors)}.flatMap(s=>d.querySelector(s).getAnimations().map(a=>a.finished)))`);
  for (const locale of ['en', 'zh-CN']) {
    // Set the language before measuring so a locale repaint cannot hide a theme tween.
    await showTheme(locale, 'dark');
    await settleControls();
    for (const theme of ['light', 'dark'] as const) {
      await showTheme(locale, theme);
      await painted();
      contrast.push({ locale, theme, controls: await controlContrast() });
      await shot(`stale-controls-${locale}-${theme}`);
      if (locale === 'en') {
        await settleControls();
        contrast.push({ locale, theme, settled: true, controls: await controlContrast() });
      }
    }
  }
  check('stale-control-label-contrast', contrast.every(({ controls }) => controls.every(c => c.ratio >= 4.5)), contrast);
}

async function verifyBusyRetryContrast(progress: string) {
  check('busy-retry-keeps-keyboard-focus', await guest('panel', `return ${focusAt(progress)} && ${retryBusy(progress)}`));
  // The color sampler composites flat fills, not the kit's focus gradient.
  // Measure the actual held request at rest, then return to the same control.
  await guest('panel', `d.activeElement.blur()`);
  await evaluate('qa.dark=false;qa.ready();true');
  await wait('panel', `d.documentElement.dataset.ocTheme==='light' && ${retryBusy(progress)}`);
  const [light] = await controlContrast([progress]);
  check('light-busy-retry-label-contrast', light.ratio >= 5, light);
  await c.send('Emulation.setEmulatedMedia', { features: [{ name: 'forced-colors', value: 'active' }] });
  await wait('panel', `w.matchMedia('(forced-colors: active)').matches && ${retryBusy(progress)}`);
  const grayText = await guest<string>('panel', `const n=d.createElement('span');n.style.color='GrayText';d.body.append(n);const color=w.getComputedStyle(n).color;n.remove();return color`);
  const [forced] = await controlContrast([progress]);
  check('forced-colors-busy-retry-uses-gray-text', forced.color === grayText && forced.opacity === '1', { grayText, ...forced });
  await c.send('Emulation.setEmulatedMedia', { features: [] });
  await tabTo('panel', progress);
}
// Plan state word in the rail, board and Work Status: the selected plan's own report leads its
// header with one word and the whole-plan count, apart from the session or board inbox count.
const headerFacts = (f: string) => guest(f, `const h=d.querySelector('[data-testid="surface-header"]'),o=h.closest('.ap-rail-bar')??h,n=h.querySelector('[data-testid="state-word"]'),c=o.parentElement.querySelector(':scope>.ap-progress [data-testid="counts"]'),t=d.querySelector('[data-testid="plan-title"]'),hb=o.getBoundingClientRect(),tb=t.getBoundingClientRect(),cb=c?.getBoundingClientRect(),r=d.createRange();if(n)r.selectNodeContents(n);const ink=n?r.getBoundingClientRect():null;
  return {status:n?.dataset.status??null,word:n?.textContent??null,done:c?.dataset.done??null,total:c?.dataset.total??null,title:t.textContent,
    fractions:h.querySelectorAll('[data-testid="counts"]').length+o.parentElement.querySelectorAll(':scope>.ap-progress [data-testid="counts"]').length,
    bar:!!o.parentElement.querySelector(':scope>.ap-progress [data-testid="progress-bar"]'),
    // The title (in the rail chooser, after its visually hidden heading, or on the board line) comes before the state word, and the word is read straight before the big count, on the line below it.
    wordThenCount:!!n&&!!c&&!!(t.compareDocumentPosition(n)&w.Node.DOCUMENT_POSITION_FOLLOWING)&&!!(n.compareDocumentPosition(c)&w.Node.DOCUMENT_POSITION_FOLLOWING)&&cb.top>=ink.bottom-1&&cb.top-ink.bottom<48,
    inside:!n||(ink.left>=hb.left-0.5&&ink.right<=hb.right+0.5&&cb.right<=hb.right+0.5),fractionWhole:!cb||cb.height<=40,
    text:h.textContent,needs:d.querySelector('[data-testid="needs-you-count"]')?.dataset.count??null,overflow:d.documentElement.scrollWidth>d.documentElement.clientWidth}`);
const statusFacts = () => guest('status', `const n=d.querySelector('[data-testid="state-word"]'),c=d.querySelector('[data-testid="counts"]');return {status:n?.dataset.status??null,word:n?.textContent??null,done:c?.dataset.done??null,total:c?.dataset.total??null,beside:!!n&&n.parentElement===c?.parentElement,needs:d.querySelector('[data-testid="needs-you-count"]')?.dataset.count??null}`);
const pick = async (f: string, trigger: string, id: string) => {
  await click(f, trigger); await wait(f, `!!d.querySelector('[role="listbox"]')`);
  await click(f, `[role="option"][id$=${JSON.stringify(`/${id}`)}]`);
};
// Accessible reading order of the shown frame: the word, then the count, then the title.
const axOrder = async (f: string, name: string, label: string) => {
  const tree = await c.send('Page.getFrameTree');
  const frameId = tree.frameTree.childFrames.find((n: any) => n.frame.url.includes(`/ui/${f}/`)).frame.id;
  const ax = await c.send('Accessibility.getFullAXTree', { frameId });
  // The tree arrives level by level; it is read depth first.
  const byId = new Map<string, any>(ax.nodes.map((n: any) => [n.nodeId, n])), walk = (n: any): any[] => n ? [n, ...(n.childIds ?? []).flatMap((id: string) => walk(byId.get(id)))] : [];
  const nodes = walk(ax.nodes[0]).filter((n: any) => !n.ignored && ['StaticText', 'heading'].includes(n.role?.value) && n.name?.value).map((n: any) => ({ role: n.role.value, name: String(n.name.value) }));
  const at = nodes.findIndex((n: any) => n.name === label), title = nodes.findIndex((n: any) => n.role === 'heading' && n.name === 'Ship the export');
  // The title heading comes before the header; the word, the plan's place on the board, then the count.
  check(`word-${f}-${name}-accessible-order`, title >= 0 && at > title && nodes.slice(at + 1, at + (f === 'page' ? 7 : 4)).map((n: any) => n.name).join('').includes('1/2'), nodes.slice(Math.max(0, title), at + 7));
};
async function stateWords() {
  rulePhase = false; wordPhase = true;
  await c.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 1000, deviceScaleFactor: 1, mobile: false });
  await evaluate(`qa.session=${js(S.M)};qa.locale='en';qa.dark=false;qa.phone=false;qa.ready();true`);
  const tokens = await evaluate<Record<string, number>>(`({panel:qa.reload('panel'),page:qa.reload('page'),status:qa.reload('status')})`);
  for (const f of ['panel', 'page', 'status']) await wait(f, `w.location.search==='?reload=${tokens[f]}' && ${count(1)}`);
  const select = async (id: string, title: string) => {
    await evaluate(`qa.show('panel',600);true`);
    await pick('panel', '[data-testid="plan-selector"] button', id);
    await evaluate(`qa.show('page',1200);true`);
    await click('page', `[data-testid="plan-row-${id}"]`);
    await evaluate(`qa.show('status',390);true`);
    await pick('status', '[data-testid="status-plan-selector"] button', id);
    for (const f of ['panel', 'page']) await wait(f, `d.querySelector('[data-testid="plan-title"]')?.textContent===${js(title)}`);
    await wait('status', `!d.querySelector('[role="listbox"]') && !!d.querySelector('[data-testid="plan-${id}"] [data-testid="state-word"]')`);
  };
  const expectAll = async (name: string, status: string, needs: string | null) => {
    for (const f of ['panel', 'page']) {
      await wait(f, `d.querySelector('[data-testid="surface-header"] [data-testid="state-word"]')?.dataset.status===${js(status)}`);
      const m = await headerFacts(f);
      // The board's own count can show zero; the rail shows none.
      check(`word-${name}-${f}`, m.done === '1' && m.total === '2' && m.fractions === 1 && m.bar && m.wordThenCount && (m.needs ?? '0') === (needs ?? '0'), m);
    }
    await wait('status', `d.querySelector('[data-testid="state-word"]')?.dataset.status===${js(status)}`);
    const m = await statusFacts();
    check(`word-${name}-status`, m.done === '1' && m.total === '2' && m.beside && m.needs === needs, m);
  };
  // B has no request: In progress beside the same 1/2, while the session and board counts still cover A.
  await select('word-b', 'Plan the rollout');
  await expectAll('b-in-progress', 'in-progress', '1');
  await select('word-a', 'Ship the export');
  await expectAll('a-waiting', 'waiting-for-you', '1');
  // Real keyboard: the word is text, not a stop; the rail's chooser still comes first.
  await evaluate(`qa.show('panel',600);true`);
  await tabTo('panel', '[data-testid="plan-selector"] button');
  check('word-rail-not-a-tab-stop', await guest('panel', `const n=d.querySelector('[data-testid="state-word"]');return n.tabIndex<0&&!n.closest('button,a')`));
  for (const locale of ['en', 'ru', 'zh-CN'] as InterfaceLanguage[]) for (const darkMode of [false, true]) {
    const label = planStatusLabel('waiting-for-you', locale), mode = darkMode ? 'dark' : 'light';
    await c.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    await evaluate(`qa.locale=${js(locale)};qa.dark=${darkMode};qa.phone=true;qa.ready();qa.show('panel',390);true`);
    await wait('panel', `d.documentElement.lang===${js(locale)} && d.querySelector('[data-testid="state-word"]')?.textContent===${js(label)}`);
    const rail = await headerFacts('panel');
    check(`word-rail-phone-${locale}-${mode}`, rail.wordThenCount && rail.inside && rail.fractionWhole && rail.fractions === 1 && !rail.overflow, rail);
    await shot(`word-rail-phone-${locale}-${mode}`);
    await axOrder('panel', `${locale}-${mode}`, label);
    await c.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 1000, deviceScaleFactor: 1, mobile: false });
    await evaluate(`qa.phone=false;qa.ready();qa.show('page',1200);true`);
    await wait('page', `d.documentElement.lang===${js(locale)} && d.querySelector('[data-testid="surface-header"] [data-testid="state-word"]')?.textContent===${js(label)}`);
    const board = await headerFacts('page');
    check(`word-board-${locale}-${mode}`, board.wordThenCount && board.inside && board.fractionWhole && board.fractions === 1 && !board.overflow, board);
    await shot(`word-board-${locale}-${mode}`);
    await axOrder('page', `${locale}-${mode}`, label);
    await wait('status', `d.documentElement.lang===${js(locale)} && d.querySelector('[data-testid="state-word"]')?.textContent===${js(label)}`);
  }
  await evaluate(`qa.locale='en';qa.dark=false;qa.phone=false;qa.ready();qa.show('panel',600);true`);
  await wait('panel', `d.documentElement.lang==='en'`);
  // Hide A's request on this device: it is still a blocked task, so A reads Blocked, still 1/2.
  if (await guest('panel', `return d.querySelector('[data-testid="needs-you-toggle"]').getAttribute('aria-expanded')==='false'`)) await click('panel', '[data-testid="needs-you-toggle"]');
  await click('panel', open('a-review'));
  await click('panel', `${row('a-review')} [data-testid="needs-you-hide"] button`);
  await sheet(false);
  await expectAll('a-hidden-blocked', 'blocked', null);
  await evaluate(`qa.show('page',1200);true`);
  await shot('word-board-blocked');
  // A finished current plan states its outcome once: no lifecycle badge beside the word.
  await evaluate(`qa.show('panel',600);true`);
  await pick('panel', '[data-testid="plan-selector"] button', 'word-done');
  await wait('panel', `d.querySelector('[data-testid="surface-header"] [data-testid="state-word"]')?.dataset.status==='done'`);
  const closed = await headerFacts('panel');
  check('word-closed-once', closed.word === 'Done' && !closed.text.includes('Finished') && closed.total === '1' && closed.fractions === 1, closed);
  await shot('word-rail-done');
  // Archived plans stay a historical reading: lifecycle badge and the fraction beside the bar.
  await evaluate(`qa.show('page',1200);true`);
  const board = boardInput({ guest, wait: (f, condition) => wait(f, condition), click });
  await board.openFilters();
  await click('page', '[data-testid="cleanup-archived"] button');
  await board.closeFilters();
  await wait('page', `!!d.querySelector('[data-testid="plan-row-word-archived"]')`);
  await click('page', '[data-testid="plan-row-word-archived"]');
  await wait('page', `d.querySelector('[data-testid="plan-title"]')?.textContent==='Archived export notes'`);
  const archived = await guest('page', `const h=d.querySelector('[data-testid="surface-header"]');return {word:!!d.querySelector('[data-testid="state-word"]'),badge:h.textContent.includes('Finished'),bar:!!h.parentElement.querySelector(':scope>.ap-progress-line [data-testid="counts"]')}`);
  check('word-archived-header-unchanged', !archived.word && archived.badge && archived.bar, archived);
  await shot('word-board-archived');
  await board.openFilters();
  await click('page', '[data-testid="cleanup-visible"] button');
  await board.closeFilters();
  wordPhase = false;
}

// ---- An answer typed in an opened item ----
const FIELD = '[data-testid="needs-you-reply-field"]', PRESS = '[data-testid="needs-you-reply"] button', LINE = '.ap-reply-line';
const type = (text: string) => c.send('Input.insertText', { text });
/** Adds words to what the field holds. */
const append = async (text: string) => { await click('panel', FIELD); await guest('panel', `const n=d.activeElement;n.setSelectionRange(n.value.length,n.value.length);return true`); await type(text); };
const box = (f: string) => guest<{ text: string; button: string; line: string; focused: boolean; start: number; end: number; boxes: number }>(f, `const n=d.querySelector(${js(FIELD)});return n&&{text:n.value,button:d.querySelector(${js(PRESS)}).textContent,line:d.querySelector(${js(LINE)}).textContent,focused:d.activeElement===n,start:n.selectionStart,end:n.selectionEnd,boxes:d.querySelectorAll(${js(FIELD)}).length}`);
const line = (text: string) => `d.querySelector(${js(LINE)})?.textContent===${js(text)}`;
const clearHost = () => evaluate('qa.composed=[];qa.toasts=[];qa.copied=[];qa.dirty=[];qa.messages=[];true');
/** A change of the saved device choices repaints every frame on its next refresh. */
const background = (tag: string) => evaluate(`(()=>{const saved=structuredClone(qa.storage.get('device:progress-view.v1')??{v:1,hidden:[],expanded:{},dismissed:{}});saved.dismissed.page=${js(tag)};qa.storage.set('device:progress-view.v1',saved);return true})()`);
const reads = (f: string, n = 2) => evaluate<number>('qa.requests.length').then(at => wait(f, `qa.requests.slice(${at}).filter(q=>q.frame===${js(f)}&&q.path==='/v1/plans').length>=${n}`));
const FRAME_A = 'Reply about “Choose CSV or JSON” in “Export pipeline”:\n\n', FRAME_D = 'Reply about “Approve the window” in “Rollout checklist”:\n\n';
const backToM = async () => { await evaluate(`qa.session=${js(S.M)};qa.ready();true`); await wait('panel', count(2)); };

/**
 * The rail's list of all plans, also straight after a chat switch. Until the host has listed the sessions again the open list ends with
 * "Some waits may be missing."; that line then goes, and the sheet, which stands on the footer bar, moves its upper part down by it.
 */
const allPlans = async () => {
  await sheet(); await wait('panel', `!d.querySelector('[data-testid="needs-you-observed-partial"]')`);
  await click('panel', '[data-testid="needs-you-scope-all"] button', false, undefined, true); await wait('panel', count(3));
};

/** All of the box is on screen, above the keyboard and inside the sheet that scrolls it. */
const boxVisible = (keyboard = 0) => guest<{ whole: boolean }>('panel', `const b=d.querySelector('[data-testid="needs-you-reply"]').getBoundingClientRect(),s=d.querySelector('[data-testid="needs-you-sheet-body"]').getBoundingClientRect();
  return {whole:b.top>=s.top-1&&b.bottom<=s.bottom+1&&b.bottom<=w.innerHeight-${keyboard}&&s.top>=0,box:[b.top,b.bottom],sheet:[s.top,s.bottom],height:w.innerHeight,wide:d.documentElement.scrollWidth>d.documentElement.clientWidth}`);

async function verifyAnswers() {
  await clearHost();
  const empty = await box('panel');
  check('answer-empty', empty.boxes === 1 && !empty.focused && empty.button === 'Open session' && empty.line === 'You press Send in the chat.', empty);
  // Typing changes the box in place; a paint caused by new data waits, one the person or the host causes keeps text and caret.
  await click('panel', FIELD);
  await guest('panel', `w.answerNode=d.querySelector(${js(FIELD)});return true`);
  const low = await guest<number>('panel', 'return w.answerNode.getBoundingClientRect().height');
  await type('CSV, please.'); await key('Enter'); await type('Keep the header row.');
  const typed = await box('panel');
  check('answer-typed', typed.text === 'CSV, please.\nKeep the header row.' && typed.button === 'Add to chat' && typed.line === empty.line, typed);
  check('answer-field-grows', await guest('panel', `return w.answerNode.isConnected&&w.answerNode.getBoundingClientRect().height>${low}*1.7`));
  await background('typing'); real.conflict(); await reads('panel');
  check('answer-typing-holds-background-paint', await guest('panel', 'return w.answerNode.isConnected&&d.activeElement===w.answerNode'));
  await c.send('Input.imeSetComposition', { text: 'にほ', selectionStart: 2, selectionEnd: 2 });
  await background('composing'); await reads('panel');
  check('answer-composition-survives-refresh', await guest('panel', `return w.answerNode.isConnected&&w.answerNode.value.endsWith('にほ')`));
  await c.send('Input.imeSetComposition', { text: '', selectionStart: 0, selectionEnd: 0 });
  await guest('panel', `w.answerNode.setSelectionRange(2,7);return true`);
  await evaluate(`qa.locale='ru';qa.ready();true`); await wait('panel', `d.documentElement.lang==='ru'`);
  const russian = await box('panel');
  check('answer-survives-language', russian.text === typed.text && russian.focused && russian.start === 2 && russian.end === 7 && russian.button === 'Добавить в чат', russian);
  await evaluate(`qa.locale='en';qa.ready();true`); await wait('panel', `d.documentElement.lang==='en'`);
  await shot('answer-rail-light');
  check('answer-leaves-hide-whole', await guest('panel', `const v=d.querySelector('[data-testid="needs-you-sheet-body"]');v.scrollTop=v.scrollHeight;return ${clearHide}`));
  // The chat is already on screen: the list closes, though nothing else changes.
  await click('panel', PRESS); await wait('panel', `!d.querySelector('[data-testid="needs-you-sheet"]')&&qa.composed.length===1`);
  check('answer-added-once', await evaluate(`JSON.stringify(qa.composed)===${js(JSON.stringify([{ f: 'panel', session: S.M, text: `${FRAME_A}CSV, please.\nKeep the header row.`, mode: 'append' }]))}`), await evaluate('qa.composed'));
  check('answer-moves-no-focus-back', await guest('panel', `return !d.activeElement?.closest('[data-testid="rail-footer"]')`));
  await sheet(); if (!await box('panel')) await click('panel', open('task-a'));
  await wait('panel', line('Added to the chat. You send it there.'));
  check('answer-added-stays-listed', await guest('panel', `return ${count(2)}`) && (await box('panel')).button === 'Open session');

  // Another chat of the project, by keyboard alone; what was typed before is marked on its closed row.
  await click('panel', open('task-b')); await click('panel', FIELD); await type('Looks good');
  await allPlans();
  check('answer-mark-on-closed-row', await guest('panel', `return d.querySelector('${row('task-b')} [data-testid="needs-you-reply-mark"]')?.textContent==='Unsent answer'`));
  await shot('answer-mark');
  await clearHost();
  await tabTo('panel', open('task-d')); await key('Enter'); await wait('panel', `!!d.querySelector(${js(FIELD)})`);
  await tabTo('panel', FIELD); await type('Friday is fine'); await key('Tab');
  check('answer-tab-leaves-the-field', await guest('panel', `return !!${focusAt(PRESS)}`));
  await key('Enter'); await wait('panel', 'qa.composed.length===1');
  check('answer-reaches-the-other-chat', await evaluate(`qa.composed[0].session===${js(S.U)}&&qa.composed[0].text===${js(`${FRAME_D}Friday is fine`)}&&!qa.toasts.length`), await evaluate('qa.composed'));
  await backToM();

  // The chat does not come: nothing is written, the words stay.
  await allPlans(); await click('panel', open('task-d')); await wait('panel', `!!d.querySelector(${js(FIELD)})`);
  await append(' again'); await clearHost(); await evaluate('qa.stuck=true;true');
  await click('panel', PRESS); await wait('panel', `d.querySelector(${js(PRESS)}).getAttribute('aria-busy')==='true'`);
  await shot('answer-busy');
  await wait('panel', line('Your answer is not in the chat.'));
  const late = await box('panel');
  check('answer-not-added-keeps-text', late.text === 'Friday is fine again' && late.button === 'Add to chat' && await evaluate(`!qa.composed.length&&qa.toasts.length===1&&qa.toasts[0].kind==='error'&&qa.toasts[0].copy.text===${js(`${FRAME_D}Friday is fine again`)}`), late);
  await shot('answer-not-added');

  // Another folder: copied first, and nothing opens when the copy is refused.
  await evaluate(`qa.move(${js(S.U)},'/fixture/Beta');qa.stuck=false;qa.refuseCopy=true;true`);
  await wait('panel', `d.querySelector(${js(PRESS)}).textContent==='Copy and open'`);
  await clearHost(); await click('panel', PRESS); await wait('panel', line('Could not copy.'));
  check('answer-refused-copy-opens-nothing', await evaluate(`!qa.messages.some(m=>m.type==='open-session')&&qa.toasts[0].copy.text.endsWith('again')`) && (await box('panel')).button === 'Open session');
  await evaluate('qa.refuseCopy=false;true'); await append('!');
  await clearHost(); await click('panel', PRESS); await wait('panel', `qa.session===${js(S.U)}`);
  check('answer-copied-then-opened', await evaluate(`qa.copied.length===1&&qa.copied[0].startsWith(${js(FRAME_D)})&&!qa.composed.length&&qa.toasts[0].kind==='success'`));
  await evaluate(`qa.move(${js(S.U)},${js(project.directory)});true`); await backToM();

  // The item leaves while its answer is typed: the row stays, uncounted, and its words can be copied.
  await allPlans(); await click('panel', open('task-d')); await wait('panel', `!!d.querySelector(${js(FIELD)})`);
  await append(' Friday'); await tabTo('panel', PRESS); await announceLog(); real.resolvePlan('plan-beta', true); await wait('panel', count(2));
  const gone = await box('panel');
  check('answer-item-left-keeps-focus-and-is-announced', await guest('panel', `return !!${focusAt(PRESS)}&&w.outcomes.filter(t=>t.startsWith('That no longer waits for you')).length===1`), await guest('panel', 'return {at:d.activeElement?.outerHTML.slice(0,200),said:w.outcomes}'));
  check('answer-kept-when-item-left', /Friday/.test(gone.text) && gone.button === 'Copy reply' && gone.line === 'That no longer waits for you' && await guest('panel', `return !d.querySelector('${row('task-d')} [data-testid="needs-you-hide"]')`), gone);
  await shot('answer-item-left');
  await click('panel', open('task-d')); await wait('panel', `!d.querySelector(${js(row('task-d'))})`);
  real.resolvePlan('plan-beta', false); await wait('panel', count(3));
  await click('panel', '[data-testid="needs-you-scope-current"] button'); await wait('panel', count(2));

  // A host whose browser has no field-sizing.
  await click('panel', open('task-b')); await wait('panel', `!!d.querySelector(${js(FIELD)})`);
  await guest('panel', `w.supportsSizing=w.CSS.supports;w.CSS.supports=()=>false;const s=d.createElement('style');s.id='no-sizing';s.textContent='.ap-reply-field{field-sizing:fixed!important}';d.head.append(s);return true`);
  await click('panel', FIELD);
  await guest('panel', `const n=d.querySelector(${js(FIELD)});n.select();return true`); await type('One\nTwo\nThree');
  const sized = () => guest<number>('panel', `const n=d.querySelector(${js(FIELD)});return n.getBoundingClientRect().height/parseFloat(w.getComputedStyle(n).lineHeight)`);
  const three = await sized(); await type('\n4\n5\n6\n7\n8'); const six = await sized();
  await evaluate(`qa.dark=true;qa.ready();true`); await painted();
  check('answer-grows-without-field-sizing', Math.abs(three - 3) < .2 && Math.abs(six - 6) < .2 && Math.abs(await sized() - 6) < .2, { three, six });
  await guest('panel', `w.CSS.supports=w.supportsSizing;d.getElementById('no-sizing').remove();const n=d.querySelector(${js(FIELD)});n.style.height='';n.select();return true`); await type('CSV, please. Keep the header row.');
  await evaluate(`qa.dark=false;qa.ready();true`);

  await verifyAnswerSizes();

  // The board hands its answer over and writes nothing itself.
  await sheet(false); await evaluate(`qa.show('page',1200);true`); await wait('page', count(3));
  await click('page', '[data-testid="needs-you-toggle"]', false, undefined, true); await wait('page', `!!d.querySelector(${js(row('task-d'))})`);
  await click('page', open('task-d')); await wait('page', `!!d.querySelector(${js(FIELD)})`); await clearHost();
  await click('page', FIELD); await type('The window is fine. Start after nine, and write down what you change.');
  await wait('page', 'qa.dirty.length>0');
  check('answer-board-asks-before-leaving', await evaluate(`qa.dirty.at(-1)?.dirty===true&&qa.dirty.at(-1).reason==='Unsent answer: “Approve the window”'`), await evaluate('qa.dirty'));
  for (const darkMode of [false, true]) { await evaluate(`qa.dark=${darkMode};qa.ready();true`); await wait('page', `d.documentElement.dataset.ocTheme===${js(darkMode ? 'dark' : 'light')}`); await shot(`answer-board-${darkMode ? 'dark' : 'light'}`); }
  await evaluate(`qa.dark=false;qa.ready();true`);
  // The side panel cannot take it and the copy is refused too: the button says what is left to do, and stays under the focus. The words
  // went nowhere, so the host still asks before the page is left.
  await evaluate('qa.noPanel=qa.refuseCopy=true;true'); await tabTo('page', PRESS); await key('Enter'); await wait('page', line('Could not copy.'));
  check('answer-board-without-panel', (await box('page')).button === 'Open session' && await guest('page', `return !!${focusAt(PRESS)}`) && await evaluate(`!qa.composed.length&&qa.dirty.at(-1).dirty===true&&qa.dirty.at(-1).reason==='Unsent answer: “Approve the window”'`), { box: await box('page'), dirty: await evaluate('qa.dirty') });
  await evaluate('qa.noPanel=qa.refuseCopy=false;qa.dark=false;qa.ready();true');
  // The next answer starts anew; this one is copied from here on.
  await click('page', FIELD); await guest('page', `d.querySelector(${js(FIELD)}).select();return true`); await type('The window is fine.');
  check('answer-board-no-second-promise', (await box('page')).button === 'Copy and open', await box('page'));
  // The page before the reload shows the same count.
  const reloaded = await evaluate<number>("qa.reload('page')"); await wait('page', `w.location.search==='?reload=${reloaded}'&&${count(3)}`);
  if (await guest('page', `return d.querySelector('[data-testid="needs-you-toggle"]').getAttribute('aria-expanded')==='false'`)) await click('page', '[data-testid="needs-you-toggle"]', false, undefined, true);
  await wait('page', `!!d.querySelector(${js(row('task-d'))})`); await click('page', open('task-d')); await wait('page', `!!d.querySelector(${js(FIELD)})`); await clearHost();
  await click('page', FIELD); await type('The window is fine. Start after nine, and write down what you change.');
  await click('page', PRESS); await wait('panel', 'qa.composed.length===1');
  await new Promise(resolve => setTimeout(resolve, 300)); // The host repeats the item for a while; a second draft would come here.
  check('answer-from-board-added-once-by-rail', await evaluate(`qa.composed.length===1&&qa.composed[0].f==='panel'&&qa.composed[0].session===${js(S.U)}&&qa.composed[0].text===${js(`${FRAME_D}The window is fine. Start after nine, and write down what you change.`)}&&qa.dirty.at(-1).dirty===false&&!qa.messages.some(m=>m.f==='page'&&['compose','open-session'].includes(m.type))`), await evaluate('({composed:qa.composed,dirty:qa.dirty})'));
  await wait('page', count(3)); await click('page', '[data-testid="needs-you-toggle"]', false, undefined, true); await wait('page', `d.querySelector('[data-testid="needs-you-inbox"]').hidden`);
  await evaluate(`qa.show('panel',600);true`); await backToM();
  // The rail remembers what it added for the board.
  await allPlans(); await reads('panel'); await click('panel', open('task-d')); await wait('panel', line('Added to the chat. You send it there.'));
  await click('panel', '[data-testid="needs-you-scope-current"] button'); await wait('panel', count(2));
  await click('panel', open('task-a')); await wait('panel', `!!d.querySelector(${js(FIELD)})`);
}

/** One finger on the middle of a control of the rail where it is now, without scrolling to it. */
async function tapHere(selector: string) {
  const [x, y] = await evaluate<number[]>(`(()=>{const f=frame('panel').getBoundingClientRect(),r=frame('panel').contentDocument.querySelector(${js(selector)}).getBoundingClientRect();return [f.x+r.x+r.width/2,f.y+r.y+r.height/2]})()`);
  await c.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] }); await new Promise(resolve => setTimeout(resolve, 60));
  await c.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}

/** The box in the sizes and themes a person has it in, with and without a phone's keyboard. */
async function verifyAnswerSizes() {
  const size = async (width: number, height: number, options: { phone?: boolean; keyboard?: number; dark?: boolean; locale?: string; scale?: number }) => {
    await c.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: options.scale ?? 2, mobile: !!options.phone });
    await c.send('Emulation.setTouchEmulationEnabled', options.phone ? { enabled: true, maxTouchPoints: 5 } : { enabled: false });
    await evaluate(`qa.phone=${!!options.phone};qa.keyboard=${options.keyboard ?? 0};qa.dark=${!!options.dark};qa.locale=${js(options.locale ?? 'en')};qa.tall(${height});qa.show('panel',${width});qa.ready();true`);
    await wait('panel', `w.innerWidth===${width}&&w.innerHeight===${height}&&d.documentElement.lang===${js(options.locale ?? 'en')}&&d.documentElement.dataset.ocTheme===${js(options.dark ? 'dark' : 'light')}`);
    await painted(); await painted();
  };
  for (const [name, width, height, options] of [
    ['rail-520-light', 520, 645, {}], ['rail-520-dark', 520, 645, { dark: true }], ['rail-320-ru-light', 320, 645, { locale: 'ru' }], ['rail-320-ru-dark', 320, 645, { locale: 'ru', dark: true }],
    ['phone-light', 390, 844, { phone: true }], ['phone-dark', 390, 844, { phone: true, dark: true }],
    ['phone-keyboard-light', 390, 844, { phone: true, keyboard: 336 }], ['phone-keyboard-dark', 390, 844, { phone: true, keyboard: 336, dark: true }], ['phone-keyboard-ru', 360, 740, { phone: true, keyboard: 300, locale: 'ru' }],
    ['phone-landscape', 844, 390, { phone: true, keyboard: 170 }],
  ] as const) {
    await size(width, height, options);
    await guest('panel', `w.focus();const n=d.querySelector(${js(FIELD)});n.blur();n.focus({preventScroll:true});return true`); await painted();
    const keyboard = 'keyboard' in options ? options.keyboard : 0, at = await boxVisible(keyboard);
    await shot(`answer-${name}`);
    check(`answer-whole-box-visible-${name}`, at.whole && !(at as any).wide, at);
  }
  // A finger on the button while the keyboard is up: the sheet must not move under it.
  for (const [name, width, height, keyboard] of [['390', 390, 844, 336], ['360', 360, 740, 300], ['landscape', 844, 390, 170]] as const) {
    await size(width, height, { phone: true, keyboard });
    await guest('panel', `w.focus();const n=d.querySelector(${js(FIELD)});n.focus({preventScroll:true});n.select();return true`); await type(`CSV ${name}`); await painted(); await clearHost();
    await tapHere(PRESS); await new Promise(resolve => setTimeout(resolve, 600));
    check(`answer-touch-with-keyboard-${name}`, await evaluate(`qa.composed.length===1&&qa.composed[0].text.endsWith('CSV ${name}')`) && await guest('panel', `return !d.querySelector('[data-testid="needs-you-sheet"]')`), await evaluate('qa.composed'));
    await sheet(); if (!await box('panel')) await click('panel', open('task-b')); await wait('panel', `!!d.querySelector(${js(FIELD)})`);
  }
  // Very little room: the end of the text stays in view, not only the button below it.
  await size(844, 390, { phone: true, keyboard: 200 });
  await guest('panel', `w.focus();const n=d.querySelector(${js(FIELD)});n.focus({preventScroll:true});n.select();return true`); await type('One\nTwo\nThree\nFour'); await painted();
  const tight = await guest('panel', `const f=d.querySelector(${js(FIELD)}).getBoundingClientRect(),s=d.querySelector('[data-testid="needs-you-sheet-body"]').getBoundingClientRect();return {field:[f.top,f.bottom],sheet:[s.top,s.bottom],press:d.querySelector(${js(PRESS)}).getBoundingClientRect().top,line:parseFloat(w.getComputedStyle(d.querySelector(${js(FIELD)})).lineHeight)}`);
  await shot('answer-landscape-little-room');
  check('answer-text-end-visible-with-little-room', tight.field[1] <= tight.sheet[1] + 1 && tight.field[1] - tight.line >= tight.sheet[0] - 1 && tight.press + 12 < tight.sheet[1], tight);
  // The whole box is the field for a finger, and a repeated message of the host does not take the reader back to it.
  await size(390, 844, { phone: true, keyboard: 336 });
  await guest('panel', `d.activeElement.blur();return true`); await tapHere(LINE); await wait('panel', focusAt(FIELD));
  await guest('panel', `d.querySelector('[data-testid="needs-you-sheet-body"]').scrollTop=0;return true`); await evaluate('qa.ready();true'); await painted(); await painted();
  check('answer-repeated-ready-keeps-scroll', await guest('panel', `return d.querySelector('[data-testid="needs-you-sheet-body"]').scrollTop===0`));
  // The longest words of the closed row, in the narrowest rail.
  await size(320, 645, { locale: 'ru' }); await guest('panel', `d.querySelector(${js(FIELD)}).select();return true`); await type('CSV, please. Keep the header row.');
  await click('panel', '[data-testid="needs-you-scope-all"] button'); await wait('panel', `!!d.querySelector('[data-testid="needs-you-reply-mark"]')`);
  // An unknown wait has the longest words.
  await guest('panel', `d.querySelector('${row('task-b')} [data-testid="needs-you-wait"]').textContent='Время ожидания неизвестно';return true`);
  await shot('answer-mark-320-ru');
  const narrow = await guest('panel', `const s=d.querySelector('[data-testid="needs-you-sheet-body"]');return {scroll:s.scrollWidth,client:s.clientWidth}`);
  check('answer-mark-fits-narrow-rail', narrow.scroll <= narrow.client, narrow);
  await click('panel', '[data-testid="needs-you-scope-current"] button'); await wait('panel', count(2)); await click('panel', open('task-b')); await wait('panel', `!!d.querySelector(${js(FIELD)})`);
  // The keyboard arrives after the focus.
  await size(390, 844, { phone: true }); await guest('panel', `d.querySelector(${js(FIELD)}).focus();return true`);
  await size(390, 844, { phone: true, keyboard: 336 }); check('answer-follows-the-keyboard', (await boxVisible(336)).whole, await boxVisible(336));
  await size(520, 645, {}); await c.send('Emulation.setEmulatedMedia', { features: [{ name: 'forced-colors', value: 'active' }] });
  await shot('answer-forced-colors'); await c.send('Emulation.setEmulatedMedia', { features: [] });
  await c.send('Emulation.setTouchEmulationEnabled', { enabled: false });
  await c.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 1000, deviceScaleFactor: 1, mobile: false });
  await evaluate(`qa.phone=false;qa.keyboard=0;qa.dark=false;qa.locale='en';qa.tall(844);qa.show('panel',600);qa.ready();true`);
  await wait('panel', `w.innerWidth===600&&d.documentElement.lang==='en'&&!d.documentElement.hasAttribute('data-device-pointer')`);
}

/** The same box in the details of the map's selected task (`--map`, a run of its own). */
async function verifyMapAnswers() {
  const ASK = '[data-testid="map-inspector"] [data-testid="map-ask"]', card = (id: string) => `[data-testid="map-card-${id}"]`;
  const openMap = async (f: string) => { await click(f, '[data-testid="plan-view-map"] button', false, undefined, true); await wait(f, `d.querySelector('[data-testid="map-region"]')?.dataset.current==='true'&&!!d.querySelector('${card('task-a')}')`); };
  // Pressed where it is: a card of the map is brought into view by the map, not by scrolling the page to it.
  const select = async (f: string, id: string) => { await wait(f, `!!d.querySelector('${card(id)}')`); await guest(f, `d.querySelector('${card(id)}').click();return true`); await wait(f, `d.querySelector('[data-testid="map-inspector"]')?.dataset.selected==='${id}'`); };
  const size = async (f: string, width: number, height: number, options: { phone?: boolean; keyboard?: number; dark?: boolean; locale?: string } = {}) => {
    await c.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: options.phone ? 2 : 1, mobile: !!options.phone });
    await c.send('Emulation.setTouchEmulationEnabled', options.phone ? { enabled: true, maxTouchPoints: 5 } : { enabled: false });
    await evaluate(`qa.phone=${!!options.phone};qa.keyboard=${options.keyboard ?? 0};qa.dark=${!!options.dark};qa.locale=${js(options.locale ?? 'en')};qa.tall(${height});qa.show(${js(f)},${width});qa.ready();true`);
    await wait(f, `w.innerWidth===${width}&&w.innerHeight===${height}&&d.documentElement.lang===${js(options.locale ?? 'en')}&&d.documentElement.dataset.ocTheme===${js(options.dark ? 'dark' : 'light')}`);
    for (let i = 0; i < 4; i++) await guest(f, 'return new Promise(resolve=>w.requestAnimationFrame(()=>w.requestAnimationFrame(resolve)))');
  };
  /** The whole box is inside the details, above the keyboard and the rail's bar, and nothing is wider than the frame. */
  const whole = (f: string, keyboard = 0) => guest<{ whole: boolean }>(f, `const b=d.querySelector('${ASK} [data-testid="needs-you-reply"]').getBoundingClientRect(),i=d.querySelector('[data-testid="map-inspector"]').getBoundingClientRect(),r=d.querySelector('[data-testid="rail-footer"]')?.getBoundingClientRect();
    return {whole:b.top>=Math.max(0,i.top)-1&&b.bottom<=i.bottom+1&&b.bottom<=Math.min(w.innerHeight-${keyboard},r?.top??Infinity)+1&&d.documentElement.scrollWidth<=d.documentElement.clientWidth&&[...d.querySelectorAll('[data-testid="map-inspector"]>*')].every((n,k,all)=>!k||n.getBoundingClientRect().top>=all[k-1].getBoundingClientRect().bottom-5&&n.scrollHeight<=n.clientHeight+2),box:[b.top,b.bottom],details:[i.top,i.bottom],bar:r?.top,scroll:w.scrollY}`);

  await openMap('panel'); await select('panel', 'task-a'); await clearHost();
  const empty = await box('panel');
  check('map-answer-empty', empty.boxes === 1 && !empty.focused && empty.button === 'Open session' && await guest('panel', `return !!d.querySelector('${ASK}')&&!d.querySelector('[data-testid="map-open-session"]')`), empty);
  check('map-answer-beside-the-request', await guest('panel', `const t=d.querySelector('${ASK}').textContent;return t.includes('Two formats meet the brief.')&&t.includes('Pick CSV or JSON')`));
  // New data waits while the person types; another card and back, a paint of the host's and the list keep what was typed.
  await click('panel', FIELD); await guest('panel', `w.answerNode=d.querySelector(${js(FIELD)});return true`); await type('CSV, please.');
  await background('typing'); real.conflict(); await reads('panel');
  check('map-answer-typing-holds-background-paint', await guest('panel', 'return w.answerNode.isConnected&&d.activeElement===w.answerNode'));
  await guest('panel', 'w.answerNode.setSelectionRange(3,5);return true');
  await evaluate(`qa.locale='ru';qa.ready();true`); await wait('panel', `d.documentElement.lang==='ru'`);
  const russian = await box('panel');
  check('map-answer-survives-a-paint', russian.text === 'CSV, please.' && russian.focused && russian.start === 3 && russian.end === 5 && russian.button === 'Добавить в чат', russian);
  await evaluate(`qa.locale='en';qa.ready();true`); await wait('panel', `d.documentElement.lang==='en'`);
  await select('panel', 'task-b'); check('map-answer-of-another-task-is-its-own', (await box('panel')).text === '', await box('panel'));
  await select('panel', 'task-a'); check('map-answer-kept-for-its-task', (await box('panel')).text === 'CSV, please.' && (await box('panel')).button === 'Add to chat', await box('panel'));
  // One box for a task: while it is open in Needs you the map has none, and both are the same answer.
  await sheet(); await click('panel', open('task-a')); await wait('panel', `!!d.querySelector('${row('task-a')} ${FIELD}')`);
  const listed = await box('panel');
  check('map-answer-gives-way-to-needs-you', listed.boxes === 1 && listed.text === 'CSV, please.' && await guest('panel', `return !d.querySelector('${ASK}')&&d.querySelector('[data-testid="map-inspector"]').dataset.selected==='task-a'`), listed);
  await append(' Thanks.'); await sheet(false); await wait('panel', `!!d.querySelector('${ASK}')`);
  check('map-answer-comes-back', (await box('panel')).boxes === 1 && (await box('panel')).text === 'CSV, please. Thanks.', await box('panel'));
  // The sheet lies over the details: it gives way to a card chosen on the map, also to the card that was chosen already.
  for (const id of ['task-b', 'task-a', 'task-a']) {
    await sheet(); await guest('panel', `const n=d.querySelector('${card(id)}');n.focus({preventScroll:true});n.click();return true`);
    await wait('panel', `!d.querySelector('.ap-footer-sheet')&&d.querySelector('[data-testid="map-inspector"]')?.dataset.selected==='${id}'`); await painted();
    check(`map-choice-closes-the-sheet-${id}`, await guest('panel', `const n=d.querySelector('[data-testid="map-inspector"]').getBoundingClientRect(),e=d.elementFromPoint(n.left+n.width/2,n.top+20);return !!e.closest('[data-testid="map-inspector"]')&&d.activeElement===d.querySelector('${card(id)}')`));
  }
  check('map-choice-keeps-the-answer', (await box('panel')).boxes === 1 && (await box('panel')).text === 'CSV, please. Thanks.', await box('panel'));
  // An earlier moment has no box; now has it again, with the words.
  const moment = (to: string) => guest('panel', `const r=d.querySelector('[data-testid="replay-range"]');r.value=r[${js(to)}];r.dispatchEvent(new w.Event('input',{bubbles:true}));return true`);
  await moment('min'); await wait('panel', `!d.querySelector(${js(FIELD)})`);
  check('map-answer-none-at-an-earlier-moment', await guest('panel', `return d.querySelector('[data-testid="map-inspector"]').dataset.selected==='task-a'`));
  await moment('max'); await wait('panel', `!!d.querySelector('${ASK}')`);
  check('map-answer-back-with-now', (await box('panel')).text === 'CSV, please. Thanks.', await box('panel'));
  // The map's keys do not work in a field. Closing the details leaves the task, not the words.
  await click('panel', FIELD); await key('Escape'); check('map-answer-escape-does-nothing', (await box('panel')).focused);
  await click('panel', '[data-testid="map-inspector-close"]'); await wait('panel', `!d.querySelector('[data-testid="map-inspector"]')?.dataset.selected`);
  await select('panel', 'task-a'); check('map-answer-survives-close', (await box('panel')).text === 'CSV, please. Thanks.');
  await click('panel', PRESS); await wait('panel', 'qa.composed.length===1'); await wait('panel', line('Added to the chat. You send it there.'));
  check('map-answer-added-once', await evaluate(`qa.composed.length===1&&qa.composed[0].session===${js(S.M)}&&qa.composed[0].text===${js(`${FRAME_A}CSV, please. Thanks.`)}`), await evaluate('qa.composed'));

  for (const [name, width, height, options] of [
    ['rail-420-light', 420, 900, {}], ['rail-420-dark', 420, 900, { dark: true }], ['rail-320-ru', 320, 740, { locale: 'ru' }], ['rail-900-light', 900, 800, {}], ['rail-1024-ru', 1024, 740, { locale: 'ru', dark: true }],
    ['phone-light', 390, 844, { phone: true }], ['phone-keyboard-light', 390, 844, { phone: true, keyboard: 336 }], ['phone-keyboard-dark', 390, 844, { phone: true, keyboard: 336, dark: true }],
    ['phone-keyboard-ru', 360, 740, { phone: true, keyboard: 300, locale: 'ru' }],
  ] as const) {
    await size('panel', width, height, options);
    await guest('panel', `w.focus();const n=d.querySelector(${js(FIELD)});n.blur();n.focus();n.select();return true`); await type('CSV, please.\nKeep the header row.'); await painted();
    const at = await whole('panel', 'keyboard' in options ? options.keyboard : 0);
    await shot(`map-answer-${name}`); check(`map-answer-whole-${name}`, at.whole, at);
  }
  // One tap with the keyboard up: nothing may move under the finger.
  for (const [name, width, height, keyboard] of [['390', 390, 844, 336], ['360', 360, 740, 300], ['landscape', 844, 390, 170]] as const) {
    await size('panel', width, height, { phone: true, keyboard });
    await guest('panel', `w.focus();const n=d.querySelector(${js(FIELD)});n.blur();n.focus();n.select();return true`); await type(`CSV ${name}`); await painted(); await clearHost(); await shot(`map-answer-tap-${name}`);
    await tapHere(PRESS); await new Promise(resolve => setTimeout(resolve, 600));
    check(`map-answer-tap-with-keyboard-${name}`, await evaluate(`qa.composed.length===1&&qa.composed[0].text.endsWith('CSV ${name}')`), await evaluate('qa.composed'));
  }
  // The board: beside the timeline or alone, and handed to the rail.
  await size('page', 1200, 900); await wait('page', count(3)); await click('page', '[data-testid="plan-row-plan-alpha"]', false, undefined, true); await openMap('page');
  // Its open list moves the map down the page and takes no height from it.
  const canvas = () => guest<{ top: number; height: number }>('page', `const r=d.querySelector('[data-testid="map-viewport"]').getBoundingClientRect();return {top:r.top+w.scrollY,height:r.height}`), closed = await canvas();
  const toggle = async (show: boolean) => { await click('page', '[data-testid="needs-you-toggle"]', false, undefined, true); await wait('page', `d.querySelector('[data-testid="needs-you-inbox"]').hidden===${!show}`); await painted(); await painted(); };
  await toggle(true); const listOpen = await canvas(); await shot('map-under-open-list'); await toggle(false);
  check('board-open-list-leaves-the-map-its-height', listOpen.height === closed.height && listOpen.top > closed.top + 60 && JSON.stringify(await canvas()) === JSON.stringify(closed), { closed, listOpen });
  await select('page', 'task-a'); await clearHost(); await click('page', FIELD); await type('JSON is fine too.');
  for (const [name, width, dark] of [['light', 1200, false], ['dark', 1200, true], ['wide', 1700, false]] as const) { await size('page', width, 900, { dark }); const at = await whole('page'); await shot(`map-answer-board-${name}`); check(`map-answer-whole-board-${name}`, at.whole, at); }
  await click('page', PRESS); await wait('panel', 'qa.composed.length===1');
  check('map-answer-from-board', await evaluate(`qa.composed[0].f==='panel'&&qa.composed[0].text.endsWith('JSON is fine too.')&&qa.dirty.at(-1).dirty===false`), await evaluate('[qa.composed,qa.dirty]'));
  // A long request scrolls behind the box: the box is in view at once in every frame, and scrolling reads the request to its end.
  real.ask('The brief asks for a file that a spreadsheet opens and that the billing service can read again without a person in between. The two do not agree on how a date is written, and the sample files have both.',
    'Say which of the two formats the export writes first, whether the other one is still wanted in this release, and who tells the billing team about the choice before the next export runs.');
  await reads('panel'); await reads('page');
  await openMap('page');
  for (const [f, name, width, height, options] of [
    ['panel', 'rail-420', 420, 900, {}], ['panel', 'rail-420-short', 420, 640, { dark: true }], ['panel', 'rail-640', 640, 900, {}], ['panel', 'rail-800', 800, 900, {}], ['panel', 'rail-800-ru', 800, 700, { locale: 'ru', dark: true }],
    ['panel', 'phone', 390, 844, { phone: true }], ['page', 'board-1000', 1000, 800, {}], ['page', 'board-1280', 1280, 800, { dark: true }], ['page', 'board-1440', 1440, 900, {}],
  ] as const) {
    await size(f, width, height, options);
    await guest(f, `d.activeElement?.blur?.();d.querySelector('[data-testid="map-inspector-close"]')?.click();return true`); await select(f, 'task-a');
    // On a phone the page scrolls to the details, as to everything under the map.
    if ('phone' in options) await guest(f, `d.querySelector('[data-testid="map-inspector"]').scrollIntoView({block:'end'});return true`);
    await painted();
    const before = await whole(f); await shot(`map-answer-long-${name}`);
    const read = await guest<{ seen: boolean }>(f, `const i=d.querySelector('[data-testid="map-inspector"]'),b=()=>d.querySelector('${ASK} [data-testid="needs-you-reply"]').getBoundingClientRect(),t=d.querySelector('${ASK} dl');
      i.scrollTop=i.scrollHeight;const e=t.getBoundingClientRect(),r=b();return{seen:e.bottom<=r.top+1||e.right<=r.left+1&&e.bottom<=i.getBoundingClientRect().bottom+1,end:e.bottom,box:r.top}`);
    check(`map-answer-long-${name}`, before.whole && read.seen, { before, read });
  }
  // The same request in the rail's sheet: the box is at its lower edge at once, the request scrolls behind it, and the map's details keep
  // their height underneath, so the page grows no scroll bar. Nothing of them shows between the sheet and the bar.
  for (const [name, width, height, options] of [['600', 600, 811, {}], ['420-dark', 420, 811, { dark: true }], ['320-ru', 320, 740, { locale: 'ru' }]] as const) {
    await size('panel', width, height, options); await sheet(false); await select('panel', 'task-a'); await painted();
    const measured = () => guest<{ page: number; details: number; map: number }>('panel', `const h=s=>d.querySelector(s).getBoundingClientRect().height;return {page:d.scrollingElement.scrollHeight,details:h('[data-testid="map-inspector"]'),map:h('[data-testid="map-viewport"]')}`), before = await measured();
    await sheet(); if (!await guest('panel', `return !!d.querySelector('${row('task-a')} ${FIELD}')`)) await click('panel', open('task-a'));
    await wait('panel', `!!d.querySelector('${row('task-a')} ${FIELD}')`); await guest('panel', `d.querySelector('[data-testid="needs-you-sheet-body"]').scrollTop=0;return true`); await painted();
    const after = await measured();
    const seen = await guest<{ box: number[]; body: number[]; gap: boolean; end: boolean; hide: boolean }>('panel', `const b=d.querySelector('[data-testid="needs-you-sheet-body"]'),r=d.querySelector('[data-testid="needs-you-reply"]').getBoundingClientRect(),s=b.getBoundingClientRect(),f=d.querySelector('[data-testid="rail-footer"]').getBoundingClientRect();
      const gap=[12,w.innerWidth/2,w.innerWidth-12].every(x=>d.elementFromPoint(x,f.top-3)?.dataset.testid==='rail-footer');
      b.scrollTop=b.scrollHeight;const q=d.querySelector('${row('task-a')} [data-testid="needs-you-next"]').getBoundingClientRect(),e=d.querySelector('[data-testid="needs-you-reply"]').getBoundingClientRect();
      const end=q.bottom<=e.top+1,hide=${clearHide};b.scrollTop=0;return {box:[r.top,r.bottom],body:[s.top,s.bottom],gap,end,hide}`);
    await shot(`sheet-long-${name}`);
    check(`sheet-long-request-${name}`, seen.box[0] >= seen.body[0] && seen.box[1] <= seen.body[1] && seen.gap && seen.end && seen.hide, seen);
    check(`sheet-leaves-the-page-behind-${name}`, JSON.stringify(before) === JSON.stringify(after), { before, after });
  }
  await sheet(false);
  check('map-answer-reports-nothing', await evaluate(`qa.requests.every(q=>q.method==='GET')`));
}

const mapDone = Symbol('map');
let failure: string | null = null;
try {
  await c.send('Runtime.enable'); await c.send('Page.enable'); await c.send('Emulation.setFocusEmulationEnabled', { enabled: true });
  await c.send('Page.navigate', { url: `http://127.0.0.1:${(server.address() as any).port}` });
  await evaluate(`new Promise(r=>{const end=()=>window.qa?r():requestAnimationFrame(end);end()})`);
  await evaluate(`qa.show('panel',600);true`);
  await wait('panel', count(2));
  if (process.argv.includes('--map')) { await verifyMapAnswers(); throw mapDone; }
  check('rail-default-session-collapsed', await guest('panel', `return d.querySelector('[data-testid="needs-you-toggle"]').getAttribute('aria-expanded')==='false' && !d.querySelector(${js(row('task-d'))})`));
  await tabTo('panel', '[data-testid="needs-you-toggle"]'); await key('Enter');
  await wait('panel', `d.querySelector('[data-testid="needs-you-toggle"]').getAttribute('aria-expanded')==='true'`);
  // Another frame's saved preference arrives on the existing device refresh while
  // this opener is pressed. Hold the real SDK response to exercise that boundary.
  await evaluate(`const saved=structuredClone(qa.storage.get('device:progress-view.v1')??{v:1,hidden:[],expanded:{},dismissed:{}});saved.dismissed.page='another-frame';qa.storage.set('device:progress-view.v1',saved);qa.holdStorage=true;true`);
  await wait('panel', 'qa.pendingStorage.length>0');
  await guest('panel', `d.addEventListener('pointerdown',e=>{w.pressNode=e.target.closest('.ap-inbox-open')},{capture:true,once:true});return true`);
  await click('panel', open('task-a'), false, async () => {
    await evaluate('qa.holdStorage=false;qa.pendingStorage.splice(0).forEach(reply=>reply());true');
    await guest('panel', 'return new Promise(resolve=>w.requestAnimationFrame(()=>w.requestAnimationFrame(resolve)))');
    const press = await guest('panel', `return { captured:!!w.pressNode, connected:w.pressNode?.isConnected, same:w.pressNode===d.querySelector(${js(open('task-a'))}) }`);
    check('pointer-opener-survives-device-refresh', press.captured && press.connected && press.same, press);
  });
  await wait('panel', `${'!!'}d.querySelector(${js(row('task-a'))})?.querySelector('.ap-inbox-facts:not([hidden])')`);
  check('literal-in-place-no-pinned-reading', await guest('panel', `return d.querySelector('${row('task-a')} [data-testid="needs-you-reason"]').textContent==='Two formats meet the brief.' && !d.querySelector('[data-testid="needs-you-reading"]')`));
  const before = await evaluate<number>('qa.messages.length');
  await click('panel', `${row('task-a')} [data-testid="needs-you-open-session"] button`);
  await wait('panel', `qa.messages.slice(${before}).some(m=>m.type==='open-session')`);
  check('open-session-only-no-mutation', await evaluate<boolean>(`qa.messages.slice(${before}).some(m=>m.type==='open-session'&&m.payload.sessionId===${js(S.M)}) && qa.requests.every(q=>q.method==='GET')`));
  check('actions-do-not-resolve', await guest('panel', `return ${count(2)}`));
  await verifyAnswers();
  await tabTo('panel', `${row('task-a')} [data-testid="needs-you-open-session"] button`); await key('Escape');
  await wait('panel', `d.activeElement?.matches(${js(open('task-a'))}) && d.activeElement.getAttribute('aria-expanded')==='false'`);
  check('escape-closes-and-restores-focus', true);
  await click('panel', open('task-a'));
  await verifyRailHideFailure();
  await click('panel', `${row('task-a')} [data-testid="needs-you-hide"] button`);
  await wait('panel', count(1));
  await wait('panel', `d.activeElement?.dataset.testid==='needs-you-heading'`);
  await wait('status', count(1));
  check('other-frame-excludes-hidden-on-existing-refresh', true);
  await wait('panel', `!!d.querySelector('[data-testid="needs-you-undo-hide"] button')`);
  await click('panel', '[data-testid="needs-you-undo-hide"] button'); await wait('panel', count(2));
  check('hide-and-undo', true);
  await click('panel', open('task-a')); await click('panel', `${row('task-a')} [data-testid="needs-you-hide"] button`); await wait('panel', count(1));
  const reload = await evaluate<number>(`qa.reload('panel')`);
  await wait('panel', `w.location.search==='?reload=${reload}' && ${count(1)}`);
  // Hidden items are remembered on this device; the rail's sheet and open item are not.
  check('reload-remembers-hidden-not-sheet-or-open-item', await guest('panel', `return d.querySelector('[data-testid="needs-you-toggle"]').getAttribute('aria-expanded')==='false' && !d.querySelector('[data-testid="needs-you-sheet"]') && !d.querySelector('.ap-inbox-facts:not([hidden])')`));
  await sheet();
  // The fresh List lays out above the inbox; let its initial detail paint
  // finish before measuring the hidden disclosure's pointer target.
  await wait('panel', `d.querySelector('.ap-tasks[data-complete]') && d.querySelector('[data-testid="needs-you-hidden-count"] button')?.checkVisibility()`);
  await click('panel', '[data-testid="needs-you-hidden-count"] button');
  await wait('panel', `!!d.querySelector('[data-testid="needs-you-hidden-row"]')`);
  check('hidden-disclosure-reaches-unhide', await guest('panel', `return d.querySelector('[data-testid="needs-you-hidden-row"]').textContent.includes('Choose CSV or JSON')`));
  await click('panel', '[data-testid="needs-you-unhide"] button'); await wait('panel', count(2));
  await click('panel', open('task-a')); await click('panel', `${row('task-a')} [data-testid="needs-you-hide"] button`); await wait('panel', count(1));
  const revision = await guest<number>('panel', `return Number(d.querySelector(${js(row('task-b'))}).dataset.revision)`);
  real.conflict(); await wait('panel', `Number(d.querySelector(${js(row('task-b'))})?.dataset.revision)>${revision}`);
  check('unrelated-report-keeps-hidden', await guest('panel', `return ${count(1)}`));
  real.resolvePlan('plan-alpha', false); await wait('panel', count(2));
  check('new-details-return-hidden-item', true);
  await click('panel', '[data-testid="needs-you-scope-all"] button'); await wait('panel', count(3)); check('explicit-all-plans', true);
  await click('panel', '[data-testid="needs-you-scope-current"] button'); await wait('panel', count(2));
  // Emulated phone, real touch, both themes and all changed language catalogs.
  for (const locale of ['en', 'ru', 'zh-CN']) for (const darkMode of [false, true]) {
    await c.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    await c.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    await evaluate(`qa.locale=${js(locale)};qa.dark=${darkMode};qa.phone=true;qa.ready();qa.show('panel',390);true`);
    await wait('panel', `d.documentElement.lang===${js(locale)}`);
    await sheet();
    await click('panel', open('task-a'), true);
    const overflow = await guest('panel', `return {sw:d.documentElement.scrollWidth,cw:d.documentElement.clientWidth,small:[...d.querySelectorAll('.ap-inbox-compact button')].filter(n=>{const r=n.getBoundingClientRect();return r.width&&r.height&&r.height<43.5}).length}`);
    check(`phone-${locale}-${darkMode}-reflow-targets`, overflow.sw <= overflow.cw && overflow.small === 0, overflow);
    const tree = await c.send('Page.getFrameTree');
    const frameId = tree.frameTree.childFrames.find((f: any) => f.frame.url.includes('/ui/panel/')).frame.id;
    const ax = await c.send('Accessibility.getFullAXTree', { frameId });
    const visible = await guest<string>('panel', `return d.querySelector('[data-testid="progress-root"]').innerText`);
    const inboxText = await guest<string>('panel', `return d.querySelector('[data-testid="needs-you-inbox"]').innerText`);
    const axNames = ax.nodes.filter((n: any) => !n.ignored && n.role?.value !== 'InlineTextBox').flatMap((n: any) => [n.name?.value, n.description?.value]).filter(Boolean).join('\n');
    check(`phone-${locale}-${darkMode}-no-spelled-out-lower-bound`, !/\bat least\b|не менее|至少/iu.test(visible + '\n' + axNames));
    check(`phone-${locale}-${darkMode}-plain-inbox-copy`, internalCopy(inboxText).length === 0);
    const labels = ({ en: ['Why', 'Asks you to'], ru: ['Почему', 'Что нужно сделать'], 'zh-CN': ['原因', '需要你做的事'] } as Record<string, string[]>)[locale];
    check(`phone-${locale}-${darkMode}-request-labels`, await guest('panel', `return ${js(labels)}.every(label=>[...d.querySelectorAll('${row('task-a')} .ap-inbox-facts > span')].some(n=>n.textContent===label))`));
    check(`phone-${locale}-${darkMode}-lower-bound-plus-and-exact-tooltip`, await guest('panel', `const times=[...d.querySelectorAll('[data-testid="needs-you-inbox"] time[data-kind="lower-bound"]')];return times.length>0&&times.every(n=>n.textContent.endsWith('+')&&n.title&&n.dateTime)`));
    const names = ({ en: ['Open session', 'Hide'], ru: ['Открыть сессию', 'Скрыть'], 'zh-CN': ['打开会话', '隐藏'] } as Record<string, string[]>)[locale];
    check(`phone-${locale}-${darkMode}-accessible-actions`, names.every(name => ax.nodes.some((n: any) => n.role?.value === 'button' && n.name?.value === name)));
    await shot(`phone-${locale}-${darkMode ? 'dark' : 'light'}`);
    await key('Escape');
    await c.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 1000, deviceScaleFactor: 1, mobile: false });
    await c.send('Emulation.setTouchEmulationEnabled', { enabled: false });
    await evaluate(`qa.phone=false;qa.ready();qa.show('panel',600);true`);
    // The sheet is anchored to the bar, so its rows move when the desktop ready reshapes the bar:
    // wait for that paint before aiming at a row.
    await wait('panel', `w.innerWidth===600&&!d.documentElement.hasAttribute('data-device-pointer')`);
    await sheet();
    await click('panel', open('task-a'));
    check(`desktop-${locale}-${darkMode}-actions-and-reflow`, await guest('panel', `return d.documentElement.scrollWidth<=d.documentElement.clientWidth && !!d.querySelector('${row('task-a')} .ap-inbox-facts:not([hidden]) [data-testid="needs-you-open-session"] button')`));
    await shot(`desktop-${locale}-${darkMode ? 'dark' : 'light'}`);
    await key('Escape');
  }
  await c.send('Emulation.setTouchEmulationEnabled', { enabled: false });
  await c.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 1000, deviceScaleFactor: 1, mobile: false });
  await evaluate(`qa.locale='en';qa.dark=false;qa.phone=false;qa.ready();qa.show('page',1200);true`);
  await wait('page', count(3));
  check('board-default-global-collapsed', await guest('page', `return d.querySelector('[data-testid="needs-you-toggle"]').getAttribute('aria-expanded')==='false' && !!d.querySelector('[data-testid="plan-needs-you-count"]') && d.querySelector('[data-testid="needs-you-inbox"]').hidden`));
  await click('page', '[data-testid="needs-you-toggle"]');
  await wait('page', `!d.querySelector('[data-testid="needs-you-inbox"]').hidden && d.querySelector(${js(row('task-d'))})`);
  check('board-opens-all-plans', await guest('page', `return ${count(3)} && d.querySelector('[data-testid="needs-you-scope-all"] button').getAttribute('aria-pressed')==='true'`));
  await shot('desktop-board');
  await evaluate(`qa.dark=true;qa.ready();true`); await wait('page', count(3));
  await shot('desktop-board-dark');
  await evaluate(`qa.dark=false;qa.ready();true`); await wait('page', count(3));
  await evaluate(`qa.show('panel',600);qa.session='session-with-no-plans';qa.ready();true`);
  // Another session is another reading: the sheet closed, and the entry carries no number.
  await wait('panel', `!!d.querySelector('[data-testid="needs-you-toggle"]') && !d.querySelector('[data-testid="needs-you-count"]') && !d.querySelector('[data-testid="needs-you-sheet"]')`);
  await sheet();
  await wait('panel', `!!d.querySelector('[data-testid="needs-you-other-plans"] button')`);
  check('empty-session-never-auto-widens', await guest('panel', `return !d.querySelector('.ap-inbox-open')`));
  await shot('empty-current-scope');
  await click('panel', '[data-testid="needs-you-other-plans"] button'); await wait('panel', count(3));
  check('quiet-link-explicitly-widens', true);
  await evaluate(`qa.session=${js(S.M)};qa.ready();true`); await wait('panel', count(2));
  await verifyRailDot();
  await verifyRailRetries();
  await verifyUnpressedRecovery();
  failFirstContinuation.add('panel'); failFirstContinuation.add('page');
  real.partial(); await wait('panel', `d.querySelector('[data-testid="needs-you-count"]')?.dataset.exact==='false'`);
  for (const surface of ['panel', 'page']) {
    await evaluate(`qa.show(${js(surface)},${surface === 'panel' ? 600 : 1200});true`);
    await wait(surface, `!!d.querySelector('[data-testid="incomplete-counts-retry"]')`);
    // Refused again: the retry stays in place and keeps focus.
    const refusedAt = await evaluate<number>('qa.requests.length');
    failFirstContinuation.add(surface);
    await guest(surface, `w.focus();d.querySelector('[data-testid="incomplete-counts-retry"]').focus();return true`); await key('Enter');
    await wait(surface, `w.parent.qa.requests.slice(${refusedAt}).some(q=>q.frame===${js(surface)}&&q.path==='/v1/needs-you')&&d.querySelector('[data-testid="incomplete-counts-retry"]')?.getAttribute('aria-disabled')===null`);
    check(`${surface}-refused-again-keeps-focus-on-retry`, await guest(surface, `return d.activeElement?.dataset.testid==='incomplete-counts-retry'`));
    const retryAt = await evaluate<number>('qa.requests.length');
    await click(surface, '[data-testid="incomplete-counts-retry"]');
    await wait(surface, `!d.querySelector('[data-testid="incomplete-counts-load-error"]') && d.querySelector('[data-testid="needs-you-count"]')?.dataset.exact==='true'`);
    check(`${surface}-retry-recovers-first-continuation`, await evaluate<boolean>(`qa.requests.slice(${retryAt}).some(q=>q.frame===${js(surface)}&&q.path==='/v1/needs-you')`));
  }
  await evaluate(`qa.show('panel',600);true`);
  check('automatic-continuation-on-refresh', await evaluate<boolean>(`qa.requests.some(q=>q.frame==='panel'&&q.path==='/v1/needs-you')`));
  // The ninth window must remain keyboard-reachable after a remembered dismissal.
  const traversalAt = await evaluate<number>('qa.requests.length');
  const eightWindows = (start: number) => `new Set(qa.requests.slice(${start}).filter(q=>q.frame==='panel'&&q.path==='/v1/needs-you'&&q.cursor).map(q=>q.cursorToken)).size>=7`;
  real.partial(8);
  await wait('panel', `${eightWindows(traversalAt)} && !!d.querySelector('[data-testid="incomplete-counts-more"]') && !d.querySelector(${js(row('continuation-target'))})`, 40000);
  await tabTo('panel', '[data-testid="incomplete-counts-toggle"]', true);
  if (await guest('panel', `return d.activeElement.getAttribute('aria-expanded')==='false'`)) await key('Enter');
  await tabTo('panel', '[data-testid="incomplete-counts-dismiss"]'); await key('Enter');
  await wait('panel', `!d.querySelector('[data-testid="incomplete-counts"]')`);
  const reloadAt = await evaluate<number>('qa.requests.length');
  const continuationReload = await evaluate<number>(`qa.reload('panel')`);
  await wait('panel', `w.location.search==='?reload=${continuationReload}' && ${eightWindows(reloadAt)}`, 40000);
  await wait('panel', `!!d.querySelector('[data-testid="incomplete-counts-reopen"]')`);
  check('dismissed-note-reload-keeps-plus-and-quiet-continuation', await guest('panel', `return !d.querySelector('[data-testid="incomplete-counts"]') && d.querySelector('[data-testid="needs-you-count"]')?.textContent.includes('+')`));
  await tabTo('panel', '[data-testid="incomplete-counts-reopen"]', true); await key('Enter');
  await wait('panel', `d.querySelector('[data-testid="incomplete-counts-toggle"]')?.getAttribute('aria-expanded')==='true'`);
  await tabTo('panel', '[data-testid="incomplete-counts-more"]'); await key('Enter');
  await wait('panel', `!d.querySelector('[data-testid="incomplete-counts-more"]')?.getAttribute('aria-disabled')`);
  await sheet();
  await wait('panel', `!!d.querySelector(${js(row('continuation-target'))})`);
  check('dismiss-reload-keyboard-reaches-remaining-inbox-item', true);
  // Keyboard inside an open sheet leaves the reading where it is: the bar and sheet are sticky, so
  // focusing their controls must not scroll the page (the sheet's scroll padding is for the reading).
  await guest('panel', `w.focus();const e=d.scrollingElement;e.scrollTop=Math.round((e.scrollHeight-w.innerHeight)/2);const c=[...d.querySelectorAll('[data-testid="needs-you-sheet"] [data-testid="needs-you-row"] :is(button,summary,a[href])')].filter(n=>n.getClientRects().length).at(-1);c.focus({preventScroll:true});return new Promise(r=>w.requestAnimationFrame(()=>w.requestAnimationFrame(()=>r(true))))`);
  const sheetTab = { start: await guest<number>('panel', `return Math.round(d.scrollingElement.scrollTop)`), rows: 1, steps: [] as any[] };
  for (let i = 0; i < 40; i++) {
    await key('Tab', true);
    const step = await guest<any>('panel', `return new Promise(r=>w.requestAnimationFrame(()=>{const a=d.activeElement;r({top:Math.round(d.scrollingElement.scrollTop),hook:a?.dataset.testid??a?.closest('[data-testid]')?.dataset.testid,row:!!a?.closest('[data-testid="needs-you-row"]'),entry:a?.dataset.testid==='needs-you-toggle'})}))`);
    sheetTab.steps.push(step);
    if (step.row) sheetTab.rows++;
    if (step.entry) break;
  }
  check('panel-sheet-tab-keeps-reading-scroll', sheetTab.start > 0 && sheetTab.rows >= 2 && sheetTab.steps.at(-1)?.entry && sheetTab.steps.every((s: any) => Math.abs(s.top - sheetTab.start) <= 1), sheetTab);
  await guest('panel', `d.scrollingElement.scrollTop=0;return true`);
  real.empty();
  await wait('panel', `!d.querySelector('[data-testid="needs-you-inbox"]') && !d.querySelector('[data-testid="needs-you-sheet"]')`);
  check('complete-empty-rail-has-no-footer-entry', true);
  // The board keeps its Needs you entry on a complete empty read, with no number or badge; the opened list still says nothing needs the user.
  await evaluate(`qa.show('page',1200);true`);
  // The board frame re-reads when shown; wait for the empty read rather than the earlier one.
  await wait('page', `d.querySelector('[data-testid="needs-you-inbox"]')?.dataset.availability==='ready' && !!d.querySelector('[data-testid="needs-you-toggle"]') && !d.querySelector('[data-testid="needs-you-count"]')`);
  await shot('board-complete-zero-closed');
  await evaluate(`qa.dark=true;qa.ready();true`);
  await wait('page', `d.querySelector('[data-testid="needs-you-inbox"]')?.dataset.availability==='ready' && !!d.querySelector('[data-testid="needs-you-toggle"]')`);
  await shot('board-complete-zero-closed-dark');
  await evaluate(`qa.dark=false;qa.ready();true`);
  await wait('page', `d.querySelector('[data-testid="needs-you-inbox"]')?.dataset.availability==='ready' && !!d.querySelector('[data-testid="needs-you-toggle"]')`);
  check('board-complete-zero-no-badge', await guest('page', `const t=d.querySelector('[data-testid="needs-you-toggle"]');return !!t&&!d.querySelector('[data-testid="needs-you-count"]')&&!/\\d/.test(t.textContent)`));
  const boardExpanded = await guest<boolean>('page', `return d.querySelector('[data-testid="needs-you-toggle"]').getAttribute('aria-expanded')==='true'`);
  if (!boardExpanded) await click('page', '[data-testid="needs-you-toggle"]');
  await wait('page', `!!d.querySelector('[data-testid="needs-you-empty"]')`);
  check('board-complete-zero-list-states-nothing-needs-you', await guest('page', `return d.querySelector('[data-testid="needs-you-empty"]').textContent.length>0&&!d.querySelector('[data-testid="needs-you-count"]')`));
  await shot('board-complete-zero');
  if (!boardExpanded) await click('page', '[data-testid="needs-you-toggle"]');
  await evaluate(`qa.show('panel',600);true`);
  incompleteZero = true;
  for (const locale of ['en', 'ru', 'zh-CN']) for (const width of [600, 390]) {
    const reload = await evaluate<number>(`qa.locale=${js(locale)};qa.ready();qa.show('panel',${width});qa.reload('panel')`);
    await wait('panel', `w.location.search==='?reload=${reload}' && d.documentElement.lang===${js(locale)} && !!d.querySelector('[data-testid="incomplete-counts"]') && !!d.querySelector('[data-testid="needs-you-toggle"]')`);
    await sheet();
    await wait('panel', `!!d.querySelector('[data-testid="needs-you-empty"]')`);
    check(`incomplete-zero-${locale}-${width}-no-badge`, await guest('panel', `const n=d.querySelector('[data-testid="needs-you-inbox"]');return !n.hidden&&!n.querySelector('[data-testid="needs-you-count"]')&&!/\\b0\\+/.test(n.textContent)`));
    const fr = (await c.send('Page.getFrameTree')).frameTree.childFrames.find((f: any) => f.frame.url.includes('/panel/')).frame.id;
    const ax = await c.send('Accessibility.getFullAXTree', { frameId: fr });
    const noneYet = ({ en: 'Nothing found yet that needs you', ru: 'Пока не найдено задач, где нужно ваше участие', 'zh-CN': '尚未找到需要你处理的事项' } as Record<string, string>)[locale];
    // Existing CSS disclosure chevrons are exposed by Chromium; compare the semantic label.
    const heading = await guest<string>('panel', `return d.querySelector('[data-testid="needs-you-toggle"]').textContent`);
    check(`incomplete-zero-${locale}-${width}-accessible-heading`, ax.nodes.some((n: any) => n.role?.value === 'button' && n.name?.value?.replace(/^›\s*/, '') === heading) && !ax.nodes.some((n: any) => /\b0\+/.test(n.name?.value ?? '')), ax.nodes.filter((n: any) => n.role?.value === 'button' || /\b0\+/.test(n.name?.value ?? '')).map((n: any) => ({ role: n.role?.value, name: n.name?.value })));
    check(`incomplete-zero-${locale}-${width}-not-verified-empty`, await guest('panel', `return d.querySelector('[data-testid="needs-you-empty"]').textContent===${js(noneYet)}`));
    await shot(`incomplete-zero-${locale}-${width}`);
  }
  incompleteZero = false;
  await evaluate(`qa.locale='en';qa.ready();true`);
  unsupported = true; await wait('panel', `!!d.querySelector('[data-testid="needs-you-unavailable"]')`);
  check('unsupported-not-empty', await guest('panel', `return !d.querySelector('[data-testid="needs-you-empty"]')`));
  // Keep the membership fixture's old stored reports: the presentation changes no service data.
  unsupported = false; rulePhase = true;
  const ruleReload = await evaluate<number>(`qa.session=${js(S.M)};qa.show('panel',600);qa.ready();qa.reload('panel')`);
  await wait('panel', `w.location.search==='?reload=${ruleReload}' && ${count(2)} && !!d.querySelector('[data-testid="map-card-direct"]')`);
  await sheet();
  await click('panel', '[data-testid="needs-you-scope-all"] button');
  check('main-session-rule-excludes-direct-and-owned', await guest('panel', `return ${count(2)} && !d.querySelector(${js(row('direct'))}) && !d.querySelector(${js(row('owned'))})`));
  for (const surface of ['panel', 'page']) {
    await evaluate(`qa.show(${js(surface)},${surface === 'panel' ? 600 : 1200});true`);
    if (surface === 'page') {
      await wait(surface, `d.querySelector('[data-testid="plan-row-plan-alpha"]')?.textContent.includes('Main session plan')`);
      await click(surface, '[data-testid="plan-row-plan-alpha"]');
      await wait(surface, `d.querySelector('[data-testid="plan-row-plan-alpha"]')?.getAttribute('aria-selected')==='true'`);
    }
    await wait(surface, `!!d.querySelector('[data-testid="map-card-direct"]') && !!d.querySelector(${js(open('main'))})`);
    // The rail's open sheet sits over part of the map: close it for the map, reopen it for the row.
    if (surface === 'panel') await sheet(false);
    await click(surface, '[data-testid="map-card-direct"]');
    await tabTo(surface, '[data-testid="map-help-trigger"]');
    await key('Enter');
    await wait(surface, `d.querySelector('[data-testid="map-help"]')?.open`);
    await tabTo(surface, '[data-testid="map-group"]');
    await key('Home'); await key('ArrowDown');
    await wait(surface, `d.querySelector('[data-testid="map-group"]')?.value==='' && !d.querySelector('[data-testid="map-card-main"]')`);
    check(`${surface}-map-filter-hides-inbox-target`, await guest(surface, `return d.querySelector('[data-testid="map-card-direct"]')?.getAttribute('aria-current')==='true'`));
    await key('Escape');
    await wait(surface, `!d.querySelector('[data-testid="map-help"]')?.open && d.activeElement?.dataset.testid==='map-help-trigger'`);
    if (surface === 'panel') await sheet();
    await click(surface, open('main'));
    await wait(surface, `d.querySelector('[data-testid="map-card-main"]')?.getAttribute('aria-current')==='true' && d.querySelector('[data-testid="map-group"]')?.value==='*'`);
    // The revealed card is on screen inside the canvas and, on the rail, not under the open sheet or the bar.
    const revealed = await guest<any>(surface, `const c=d.querySelector('[data-testid="map-card-main"]').getBoundingClientRect(),v=d.querySelector('[data-testid="map-viewport"]').getBoundingClientRect(),s=d.querySelector('[data-testid="needs-you-sheet"]')?.getBoundingClientRect(),b=d.querySelector('[data-testid="rail-footer"]')?.getBoundingClientRect(),limit=Math.min(s?s.top:Infinity,b?b.top:Infinity,w.innerHeight);return {card:[Math.round(c.top),Math.round(c.bottom)],canvas:[Math.round(v.top),Math.round(v.bottom)],limit:Math.round(limit),visible:c.top>=Math.max(0,v.top)-1&&c.bottom<=Math.min(v.bottom,limit)+1}`);
    check(`${surface}-inbox-reveals-filtered-map-target`, await guest(surface, `return d.activeElement?.matches(${js(open('main'))}) && !!d.querySelector('${row('main')} .ap-inbox-facts:not([hidden])')`) && revealed.visible, revealed);
    await shot(`${surface}-inbox-map-reveal`);
  }
  await evaluate(`qa.show('panel',600);true`);
  await shot('rule-rail');
  await sheet(false);
  await click('panel', '[data-testid="map-card-direct"]');
  await wait('panel', `d.querySelector('[data-testid="map-inspector"]')?.textContent.includes('Parent must supply the sample')`);
  check('excluded-map-retains-blocker', await guest('panel', `return d.querySelector('[data-testid="map-card-direct"]').dataset.status==='blocked'`));
  await shot('rule-map');
  await progressUi.view('panel', 'list');
  await wait('panel', `!!d.querySelector('[data-testid="item-direct"]')`);
  await click('panel', '[data-testid="item-toggle-direct"] > summary');
  await wait('panel', `d.querySelector('[data-testid="item-direct"]').textContent.includes('Parent must supply the sample')`);
  check('excluded-list-retains-blocker', await guest('panel', `return d.querySelector('[data-testid="item-direct"]').dataset.status==='blocked'`));
  await shot('rule-list');
  for (const surface of ['panel', 'page']) {
    await evaluate(`qa.show(${js(surface)},${surface === 'panel' ? 600 : 1200});true`);
    if (surface === 'page') {
      const list = '[data-testid="plan-view-list"] button';
      // Showing the desktop frame can remeasure/repaint the retained Map. Width alone
      // is not an input boundary. Wait for this reading, then for the actual hit target
      // to survive layout across frames before delivering one native click.
      await wait(surface, `w.innerWidth>=1100&&!d.documentElement.hasAttribute('data-device-pointer') &&
        d.querySelector('[data-testid="plan-row-plan-alpha"][data-source="${SRC}"]')?.getAttribute('aria-selected')==='true' &&
        d.querySelector('[data-testid="map-region"]')?.dataset.current==='true' &&
        d.querySelector('[data-testid="plan-view-map"] button')?.getAttribute('aria-pressed')==='true'`);
      await click(surface, list, false, undefined, true);
      await wait(surface, `d.querySelector('${list}')?.getAttribute('aria-pressed')==='true'`);
    }
    await wait(surface, `!!d.querySelector('[data-testid="item-main"]')`);
    if (surface === 'panel') await sheet();
    await click(surface, open('main'));
    await wait(surface, `d.querySelector(${js(open('main'))})?.getAttribute('aria-expanded')==='false'`);
    await click(surface, open('main'));
    await wait(surface, `d.activeElement?.matches(${js(open('main'))}) && !!d.querySelector('${row('main')} .ap-inbox-facts:not([hidden])')`);
    // The revealed list row is on screen and, on the rail, above the open sheet and the bar.
    const listed = await guest<any>(surface, `const r=d.querySelector('[data-testid="item-main"]').getBoundingClientRect(),s=d.querySelector('[data-testid="needs-you-sheet"]')?.getBoundingClientRect(),b=d.querySelector('[data-testid="rail-footer"]')?.getBoundingClientRect(),limit=Math.min(s?s.top:Infinity,b?b.top:Infinity,w.innerHeight);return {row:[Math.round(r.top),Math.round(r.bottom)],limit:Math.round(limit),visible:r.top>=-1&&r.top<limit-8}`);
    check(`${surface}-list-reveal-keeps-inbox-focus`, listed.visible, listed);
    // With the sheet open, the page's scroll padding covers the sheet, so a reveal that has to scroll
    // (a long reading) or Shift+Tab out of the sheet stops above it, not behind it.
    if (surface === 'panel') {
      const padding = await guest<any>(surface, `const s=d.querySelector('[data-testid="needs-you-sheet"]').getBoundingClientRect();return new Promise(resolve=>w.requestAnimationFrame(()=>w.requestAnimationFrame(()=>resolve({padding:parseFloat(getComputedStyle(d.documentElement).scrollPaddingBottom),covered:Math.round(w.innerHeight-s.top)}))))`);
      check('panel-sheet-open-scroll-padding-covers-sheet', padding.padding >= padding.covered, padding);
    }
    await tabTo(surface, `${row('main')} [data-testid="needs-you-reply"] button`);
    check(`${surface}-list-reveal-actions-reachable`, await guest(surface, `return !!d.activeElement?.closest(${js(row('main'))})`));
    await key('Escape');
    await wait(surface, `d.activeElement?.matches(${js(open('main'))}) && d.activeElement.getAttribute('aria-expanded')==='false'`);
    check(`${surface}-list-reveal-escape-restores-focus`, true);
    await shot(`${surface}-inbox-list-reveal`);
  }
  check('membership-read-does-not-rewrite-store', membership.unchanged());
  await stateWords();
  // One number per extension: a second writer would overwrite the panel's.
  const others = await evaluate<{ f: string }[]>(`qa.badges.filter(b=>b.f!=='panel')`);
  check('only-the-panel-marks-the-icon', others.length === 0, others);
  check('no-browser-errors', c.errors.length === 0, c.errors);
} catch (error) { if (error !== mapDone) { failure = String(error); await shot('failure'); } else if (c.errors.length) failure = c.errors.join('\n'); }
finally {
  writeFileSync(join(artifacts, 'results.json'), JSON.stringify({ failure, results, browser: browser.version, service: 'actual HTTP and disposable SQLite', limits: 'synthetic host/device, emulated phone, AX names not speech' }, null, 2));
  try { writeFileSync(join(artifacts, 'requests.json'), JSON.stringify(await evaluate('qa.requests'), null, 2)); } catch {}
  await browser.stop(); await real.close(); await membership.close(); await word.close(); server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); assets.dispose();
}
console.log(JSON.stringify({ pass: !failure, checks: results.length, failure }));
if (failure) process.exitCode = 1;
