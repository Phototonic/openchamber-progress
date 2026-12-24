// Usage, after build:all: node --experimental-strip-types tests/browser/plan-document-markdown-qa.ts
//   --chromium <path> --artifacts <dir> [--baseline <bundle root>]
// --baseline serves an older build's guests for comparison and skips the checks they predate.
// Synthetic SDK host + real service/store + fresh Chromium. No native host or live profile.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { captureDocument } from '../../plugin/document.ts';
import { javascriptLiteral as js } from '../../shared/javascript-literal.ts';
import { artifactDirectory, option } from './driver-options.ts';
import { chromiumPath } from './phone-cdp.ts';
import { startSearchShell } from './plan-task-search-shell.ts';

const sample = '# Sample plan\n\n## Next steps\n\n- [x] Write the draft\n- [ ] Review the draft\n\n**Note:** Review the sample only.\n';
const live = 'Unreported local edit. Do not preview.\n';
const body = '[data-testid="document-text"]';
const marks = `${body} :is(input[type="checkbox"], [role="checkbox"])`;
const link = `${body} a[role="link"]`;
const url = ['https://document.invalid/secure', 'http://document.invalid/plain'];
const extra = `
<aside id="qa-raw-aside">Ordinary embedded HTML.</aside>

![Remote example](https://document.invalid/image.png) ![Relative example](/qa-document-image.png) ![Embedded example](data:image/png;base64,AA==) ![Reference example][image]

[image]: https://document.invalid/reference.png

[Secure example](HTTPS://DOCUMENT.INVALID/secure) [Plain example](${url[1]})

[Relative label](/qa-document-page) [Protocol label](//document.invalid/protocol) [Fragment label](#qa-document) [Mail label](mailto:sample@example.invalid) [Invalid label](https://[invalid)

[Userinfo label](https://document.invalid@other.invalid/)

Reflow${'LongWord'.repeat(38)}
`;
const longText = '\n' + 'A recorded paragraph with enough lines to scroll.\n\n'.repeat(335) + 'Earlier capture end.\n';
// Keep the captured bytes near the file limit without exceeding the formatted token budget.
const largeReferenceUses = 10_000;
const largeReferenceCapture = `[ref]: https://document.invalid/${'x'.repeat(195 * 1024)}\n\n${'[ref] '.repeat(largeReferenceUses)}\n`;
const taskRow = '| Task | Area | Owner | Priority | Status | Result | Change | Review | Release | Notes |\n';
const taskTable = taskRow + '| --- '.repeat(10) + '|\n' + taskRow.repeat(32);
const wideTable = '\n| Intent | Location | Owner | Status | Review | Release | Final column |\n| --- | --- | --- | --- | --- | --- | --- |\n| Example | Workspace | Coordinator | Recorded | Pending | Demo | Last cell |\n';
const denseCapture = '# Recorded tasks\n\n' + (taskTable + '\n').repeat(48);
// Find: one occurrence spans inline emphasis, one sits far below it; table cells, a link
// destination and the capture warnings must not contribute.
const findCapture = '# Find fixture\n\nReview the **draft** before release.\n' + longText
  + '\n- [x] Review the draft\n\n[Review label](https://document.invalid/only-in-destination) ends here.\n\n| Owner | Notes |\n| --- | --- |\n| Review | the draft |\n';
// Collapsed prose whitespace, Greek capitals split by emphasis, a wide table whose last column
// starts hidden, and a tall row whose first cell ends below the second cell's only match.
const scrollLines = (n: number) => 'A recorded paragraph with enough lines to scroll.\n\n'.repeat(n);
const findTableCapture = '# Table find fixture\n\nSpacing  check\n   *across*   inline text.\n\n**ΟΣ**Α και ΟΣΑ.\n\n'
  + '| Start | Two | Three | Four | Five | Six | Last |\n| --- | --- | --- | --- | --- | --- | --- |\n| wideneedle | b | c | d | e | f | wideneedle |\n\n'
  + scrollLines(12)
  + `| Left | Right |\n| --- | --- |\n| ${'filler words '.repeat(220)}tallneedle | tallneedle ${'other words '.repeat(5)}|\n\n`
  + scrollLines(60);
// A formatted table with 3,000 matches (two per row), read far past its first 2,000.
const largeTableRows = 1500;
const largeTableCapture = '# Large table find fixture\n\n| Row | Note |\n| --- | --- |\n'
  + Array.from({ length: largeTableRows }, (_, i) => `| row ${i + 1} needle | needle |\n`).join('') + '\n' + scrollLines(4);
const denseNeedle = 'Notes |';
const denseHits = denseCapture.split(denseNeedle).length - 1;
const guideCapture = new TextDecoder().decode(readFileSync(new URL('../../docs/contracts.md', import.meta.url)).subarray(0, 256 * 1024), { stream: true });
const output = artifactDirectory('plan-document-markdown-qa.ts --chromium <path> --artifacts <dir> [--baseline <bundle root>]');
const baseline = option('--baseline'), comparisonBaseline = baseline !== undefined;
const binary = chromiumPath(option('--chromium'));
const results: { name: string; pass: boolean; notes?: unknown }[] = [];
const check = (name: string, pass: unknown, notes?: unknown) => results.push({ name, pass: !!pass, notes });

const fx = await startSearchShell(false, false, 'document-markdown', false, false, { guestRoot: baseline });
const f = fx.fixture!;
let stopBrowser: (() => Promise<void>) | undefined;
let failure: string | undefined;
let diagnose: (() => Promise<unknown>) | undefined;
try {
  const file = (name: string) => join(f.root, `sample-plan.${name}`);
  const oid = (plan: string) => `doc-browser-${plan}-${f.store.get(fx.source, plan)?.revision ?? 0}`;
  async function report(plan: string, name: string, text: string, options: { denied?: boolean; confirm?: boolean } = {}) {
    const source = file(name);
    writeFileSync(source, text);
    const previous = f.store.get(fx.source, plan)!.document;
    const cap = await captureDocument(source, f.root, async () => { if (options.denied) throw Error('Fixture permission denied'); }, previous.path === source ? previous : undefined);
    assert.equal(cap.state, options.denied ? 'denied' : 'captured');
    f.store.apply({ op: 'bind', plan, source, confirm: options.confirm ?? false, rev: f.store.get(fx.source, plan)!.revision, oid: oid(plan) }, { ...f.actor, sessionId: plan }, cap);
  }
  const seed = (id: string) => f.seedPlan(id, `Document fixture ${id}`, [{ id: 'T', title: 'Reported work is independent', kind: 'task', status: 'pending' }], { ...f.actor, sessionId: id });
  for (const id of ['markdown', 'literal-txt', 'literal-unknown', 'missing', 'denied', 'race-page', 'race-panel', 'comparison', 'large-reference', 'dense', 'guide', 'find', 'find-table', 'find-large-table']) seed(id);
  await report('markdown', 'MD', sample + extra + wideTable + longText);
  writeFileSync(file('MD'), live);
  await report('literal-txt', 'txt', sample, { confirm: true });
  await report('literal-unknown', 'unknown', sample);
  await report('missing', 'missing.md', sample);
  await report('denied', 'denied.md', sample);
  await report('denied', 'denied.md', live, { denied: true });
  await report('large-reference', 'large-reference.md', largeReferenceCapture);
  await report('dense', 'dense.md', denseCapture);
  await report('guide', 'guide.md', guideCapture);
  await report('find', 'find.md', findCapture);
  await report('find-table', 'find-table.md', findTableCapture);
  await report('find-large-table', 'find-large-table.md', largeTableCapture);
  for (const s of ['page', 'panel']) await report(`race-${s}`, `${s}.md`, sample + wideTable + longText);
  await report('comparison', 'before.md', sample);
  const compareBefore = f.store.get(fx.source, 'comparison')!.document.captureId;
  const newer = '# Later recorded heading\r\n\r\n**New Markdown line.**\r\n';
  await report('comparison', 'after.md', newer);
  const compareAfter = f.store.get(fx.source, 'comparison')!.document.captureId;

  const profile = mkdtempSync('/tmp/opencode/plan-document-markdown-');
  const chrome = spawn(binary, ['--headless=new', '--remote-debugging-port=0', '--remote-debugging-address=127.0.0.1', `--user-data-dir=${profile}`, '--no-first-run', '--disable-extensions', '--disable-background-networking', '--disable-sync', 'about:blank'], { stdio: 'ignore', detached: true });
  let ws: WebSocket | undefined;
  let launchFailed = false;
  chrome.once('error', () => { launchFailed = true; });
  stopBrowser = async () => {
    ws?.close();
    if (chrome.pid) {
      try { process.kill(-chrome.pid, 'SIGTERM'); } catch {}
      for (let i = 0; chrome.exitCode === null && chrome.signalCode === null && i < 40; i++) await delay(50);
      try { process.kill(-chrome.pid, 'SIGKILL'); } catch {}
    }
    rmSync(profile, { recursive: true, force: true });
  };
  const deadline = Date.now() + 95_000;
  async function until<T>(read: () => T | Promise<T>, label: string): Promise<NonNullable<T>> {
    const end = Math.min(Date.now() + 7500, deadline);
    while (Date.now() < end) {
      const value = await read();
      if (value) return value;
      await delay(35);
    }
    throw Error(`Timed out: ${label}`);
  }
  const portFile = join(profile, 'DevToolsActivePort');
  await until(() => { if (launchFailed) throw Error('Chromium launch failed'); return existsSync(portFile); }, 'DevTools startup');
  const port = Number(readFileSync(portFile, 'utf8').split('\n')[0]);
  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(3500) })).json() as { type: string; webSocketDebuggerUrl: string }[];
  const socket = ws = new WebSocket(targets.find(t => t.type === 'page')!.webSocketDebuggerUrl);
  await until(() => socket.readyState === WebSocket.OPEN, 'DevTools connection');
  let next = 0;
  const send = (method: string, params: object = {}) => new Promise<any>((resolve, reject) => {
    const id = ++next;
    const onReply = (event: MessageEvent) => {
      const m = JSON.parse(String(event.data));
      if (m.id !== id) return;
      clearTimeout(timer);
      socket.removeEventListener('message', onReply);
      if (m.error) reject(Error(`${method}: ${m.error.message}`));
      else resolve(m.result);
    };
    const timer = setTimeout(() => {
      socket.removeEventListener('message', onReply);
      reject(Error(`DevTools timeout: ${method}`));
    }, 4500);
    socket.addEventListener('message', onReply);
    try {
      socket.send(JSON.stringify({ id, method, params }));
    } catch (error) {
      clearTimeout(timer);
      socket.removeEventListener('message', onReply);
      reject(error);
    }
  });
  const origin = `http://127.0.0.1:${fx.port}`;
  const shellPaths = new Set(['/', '/service', '/favicon.ico', ...['page', 'panel'].flatMap(s => [`/ui/${s}/index.html`, `/ui/${s}/main.js`])]);
  let unexpectedRequests = 0, navigations = 0, runtimeErrors = 0;
  const allowed = (value: string) => { const u = new URL(value); return u.origin === origin && shellPaths.has(u.pathname); };
  socket.onmessage = e => {
    const m = JSON.parse(String(e.data));
    if (m.id) return;
    if (m.method === 'Fetch.requestPaused') {
      const { requestId, request } = m.params;
      const permitted = allowed(request.url);
      if (!permitted) unexpectedRequests++;
      void send(permitted ? 'Fetch.continueRequest' : 'Fetch.failRequest', { requestId, ...(permitted ? {} : { errorReason: 'BlockedByClient' }) }).catch(() => runtimeErrors++);
    } else if (m.method === 'Network.requestWillBeSent' && !allowed(m.params.request.url)) unexpectedRequests++;
    else if (['Page.frameNavigated', 'Page.navigatedWithinDocument', 'Page.windowOpen'].includes(m.method)) navigations++;
    else if (m.method === 'Runtime.exceptionThrown') runtimeErrors++;
  };
  const evaluate = async <T = any>(expression: string): Promise<T> => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw Error('Browser evaluation failed');
    return r.result.value;
  };
  let surface: 'page' | 'panel' = 'page';
  const guest = <T = any>(code: string) => evaluate<T>(`(()=>{const f=window.frame?.(${js(surface)}),w=f?.contentWindow,d=f?.contentDocument,n=d?.querySelector(${js(body)});${code}})()`);
  const wait = (condition: string, label: string) => until(() => guest(`return !!d && (${condition})`), `${surface}: ${label}`);
  const has = (selector: string) => `d.querySelector(${js(selector)})`;
  diagnose = () => guest(`return {buttons:[...d.querySelectorAll('button')].slice(0,24).map(el=>({id:el.dataset.testid,text:el.textContent.trim().slice(0,80)})),calls:qa.requests.slice(-12).map(q=>[q.frame,q.path]),reading:n?{top:n.scrollTop,height:n.scrollHeight,client:n.clientHeight,windowY:w.scrollY,focused:d.activeElement===n,active:d.activeElement?.tagName+':'+(d.activeElement?.dataset?.testid??''),text:n.textContent.slice(0,40)}:null}`);
  const click = async (selector: string, index = 0) => {
    const xy = await until(() => guest<[number, number] | null>(`const el=d?.querySelectorAll(${js(selector)})[${index}];if(!el?.getClientRects().length)return null;
      f.scrollIntoView({block:'start',behavior:'instant'});el.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});
      const a=el.getBoundingClientRect(),b=f.getBoundingClientRect(),x=a.x+a.width/2,y=a.y+a.height/2;
      return y+b.y>=0&&y+b.y<innerHeight&&el.contains(d.elementFromPoint(x,y))?[x+b.x,y+b.y]:null;`), `${surface}: pointer target ${selector}`);
    for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x: xy[0], y: xy[1], button: 'left', clickCount: 1 });
  };
  const key = async (k: 'Tab' | 'Enter' | 'End' | 'Escape' | 'ArrowRight') => {
    const codes = { Tab: 9, Enter: 13, End: 35, Escape: 27, ArrowRight: 39 };
    for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key: k, code: k, windowsVirtualKeyCode: codes[k], ...(type === 'keyDown' && k === 'Enter' ? { text: '\r' } : {}) });
  };
  const focus = (selector: string) => guest(`const el=${has(selector)};el.focus();return el===d.activeElement`);
  /**
   * Presses End on the focused Document body and waits for it to reach the end. The Document view keeps
   * the reading position across repaints (docs/ui/document-history.md, "Plan document"), but a repaint that lands between the
   * key and the browser's scroll replaces the focused body, and the key then scrolls a node that has just
   * left the page. Mark the node that receives the key: if the body was replaced before it scrolled,
   * press again on the new one; if the same body never scrolls, that is a real failure.
   */
  const scrollDocumentToEnd = async (label: string) => {
    const atEnd = 'n?.scrollTop>0&&n.scrollHeight-n.clientHeight-n.scrollTop<2';
    for (let attempt = 0; ; attempt++) {
      assert(await focus(body));
      await guest(`n.dataset.keyTarget='1';return true`);
      await key('End');
      const outcome = await until(() => guest<string | null>(`return ${atEnd}?'scrolled':n&&!n.dataset.keyTarget?'replaced':null`), `${surface}: ${label}`);
      if (outcome === 'scrolled') return;
      assert(attempt < 5, `${surface}: ${label}: the Document body was replaced on every press`);
    }
  };
  const doc = (id: string) => `[data-testid="document-${id}"]`;
  const opened = () => evaluate<{ frame: string; url: string }[]>('qa.opened');
  const reads = (id: string) => evaluate<number>(`qa.requests.filter(q=>q.frame===${js(surface)}&&q.path==='/v1/document'&&q.query?.plan===${js(id)}).length`);
  const shot = async (name: string, selector: string) => {
    await guest(`${has(selector)}.scrollIntoView({block:'start'});n.scrollTop=0;return true`);
    await evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
    const png = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    writeFileSync(join(output, `${name}.png`), Buffer.from(png.data, 'base64'));
  };

  await send('Runtime.enable'); await send('Page.enable'); await send('Network.enable'); await send('Fetch.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1180, height: 1060, deviceScaleFactor: 1, mobile: false });
  await send('Emulation.setFocusEmulationEnabled', { enabled: true });
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  await send('Page.navigate', { url: origin });
  await until(() => evaluate(`window.frame?.('page')?.contentDocument?.readyState==='complete' && window.frame?.('panel')?.contentDocument?.readyState==='complete' && frame('panel').contentWindow.location.pathname==='/ui/panel/index.html'`), 'fixture frames');
  await evaluate(`for(const f of document.querySelectorAll('iframe')) f.style.height='970px'`);
  const initialNavigations = navigations;
  const documentButton = '[data-testid="plan-view-document"] button';
  async function open(id: string) {
    if (surface === 'page') {
      const row = `[data-testid="plan-row-${id}"]`;
      await click(row);
    } else {
      await evaluate(`qa.context(${js(id)})`);
      await wait(`${has('[data-testid="plan-title"]')}?.textContent?.includes(${js(`Document fixture ${id}`)})`, `${id} rail selected`);
    }
    await wait(`!!${has(documentButton)}`, `${id} plan view`);
    assert(await focus(documentButton)); await key('Enter');
    await wait(`!!${has(doc(id))}`, `${id} document opened`);
  }
  const leave = async () => {
    assert(await focus(comparisonBaseline ? '[data-testid="surface-panel-back"] button' : '[data-testid="document-back"] button'));
    await key('Enter');
    await wait(`!!${has(documentButton)}`, 'Back returns to the plan view');
  };
  const semantic = () => guest<string[]>(`return [...n.querySelectorAll('h1,h2,strong')].map(el=>el.tagName+':'+el.textContent)`);
  const markState = () => guest<{ checked: boolean; inert: boolean }[]>(`return [...d.querySelectorAll(${js(marks)})].map(el=>({checked:el.checked??(el.getAttribute('aria-checked')==='true'),inert:el.tagName==='INPUT'?el.disabled:el.tabIndex<0}))`);
  const snapshot = () => ({
    plan: f.store.get(fx.source, 'markdown'),
    captures: f.store.db.prepare('SELECT id, plan, hash, text, captured_at FROM captures ORDER BY id').all(),
    file: readFileSync(file('MD'), 'utf8'),
  });
  const before = snapshot();
  const signatures: string[][] = [];

  for (const s of ['page', 'panel'] as const) {
    surface = s;
    const opensBeforeRender = (await opened()).length;
    const claim = (label: string, pass: unknown, notes?: unknown) => check(`${s}: ${label}`, pass, notes);
    // Model older WebViews that support the URL constructor but not URL.parse.
    assert.equal(await guest(`delete w.URL.parse;return typeof w.URL.parse`), 'undefined');
    await evaluate(`qa.show([${js(s)}],${s === 'page' ? 1000 : 440});qa.theme('light');qa.noDocumentText='missing'`);
    claim('lazy document read', await reads('markdown') === 0);
    await evaluate(`qa.holds.push({path:'/v1/document',frame:${js(s)},plan:'markdown',tag:'loading'})`);
    // Hold one real response to observe loading; the missing-body case below exercises retry.
    await open('markdown');
    claim('activation focuses the document heading', await guest(`return d.activeElement===${has(comparisonBaseline ? '[data-testid="surface-panel-heading"]' : '[data-testid="document-heading"]')}`));
    await wait(`qa.held.some(x=>x.tag==='loading')`, 'held document request');
    claim('loading status, no body', await guest(`return !n&&${has('[data-testid="document-loading"][role="status"] [aria-label="Loading the document"]')}!==null`));
    await evaluate(`qa.release('loading')`);
    await wait('!!n', 'ready recorded Markdown');
    const headings = await semantic();
    signatures.push(headings);
    const formatted = JSON.stringify(headings) === JSON.stringify(['H1:Sample plan', 'H2:Next steps', 'STRONG:Note:']);
    claim('uppercase .MD has formatted headings and emphasis', formatted, headings);
    claim('preview is recorded, not the edited bound file', await guest(`return n.textContent.includes('Review the sample only.')&&!n.textContent.includes(${js(live.trim())})&&${has(doc('markdown'))}.textContent.includes(${js('The current file has not been rechecked since this capture.')})`));
    claim('body remains focusable and scroll-keyed', await guest(`return n.tabIndex===0&&n.dataset.scrollKey?.startsWith('doc-')`));
    if (formatted) {
      const states = await markState();
      const markerOk = JSON.stringify(states) === '[{"checked":true,"inert":true},{"checked":false,"inert":true}]';
      claim('checked and unchecked inert list marks', markerOk && await guest(`return [...d.querySelectorAll(${js(marks)})].every(el=>el.closest('li'))`), states);
      claim('no activation during render', (await opened()).length === opensBeforeRender && unexpectedRequests === 0 && navigations === initialNavigations);
      claim('benign HTML is inert; four images are alt text only', await guest(`return !n.querySelector('aside,#qa-raw-aside,img,svg,picture,[src],[srcset]')&&['Remote example','Relative example','Embedded example','Reference example'].every(t=>n.textContent.includes(t))`));
      const links = await guest<string[]>(`return [...n.querySelectorAll('a,[role="link"],button,[href]')].filter(el=>el.matches('a[role="link"][tabindex="0"]:not([href])')).map(el=>el.textContent)`);
      claim('only the approved link labels are actionable', JSON.stringify(links) === '["Secure example","Plain example"]' && await guest(`return n.querySelectorAll('a,[role="link"],button,[href],[tabindex="0"]:not(.ap-doc-table)').length===2&&['Relative label','Protocol label','Fragment label','Mail label','Invalid label','Userinfo label'].every(t=>n.textContent.includes(t))`), links);
      claim('link titles expose normalized destinations', JSON.stringify(await guest(`return [...n.querySelectorAll(${js(link)})].map(el=>el.title)`)) === JSON.stringify(url));
      if (markerOk) {
        for (let i = 0; i < 2; i++) await click(marks, i);
        // They must not acquire focus, nor take a Tab stop between the body and its first link.
        claim('marks reject focus', !await focus(marks));
        await focus(body); await key('Tab');
        claim('pointer attempts and keyboard leave both mark states unchanged', JSON.stringify(await markState()) === JSON.stringify(states));
      }
      if (links.length === 2) {
        const count = (await opened()).length;
        await click(link);
        await until(async () => (await opened()).length > count, `${s} pointer SDK activation`);
        await focus(body); await key('Tab');
        claim('Tab enters document links without stopping on checklist marks', await guest(`return d.activeElement===${has(link)}`));
        await key('Tab'); await key('Enter');
        await until(async () => (await opened()).length > count + 1, `${s} keyboard SDK activation`);
        claim('explicit click and Enter send only intercepted SDK URLs', JSON.stringify((await opened()).slice(count)) === JSON.stringify(url.map(u => ({ frame: s, url: u }))));
      }
      for (const [width, label] of [[360, 'narrow'], [s === 'page' ? 1000 : 440, 'wide']] as const) {
        for (const theme of ['light', 'dark'] as const) {
          await evaluate(`qa.show([${js(s)}],${width});qa.theme(${js(theme)})`);
          const box = await guest<{ fits: boolean; background: string; minimum: number }>(`const rgb=c=>(c.match(/[0-9.]+/g)||[]).map(Number);
            const background=el=>{for(;el;el=el.parentElement){const c=rgb(w.getComputedStyle(el).backgroundColor);if(c.length===3||c[3]===1)return c}return []};
            const luminance=c=>c.slice(0,3).reduce((sum,v,i)=>{v/=255;return sum+(v<=.04045?v/12.92:((v+.055)/1.055)**2.4)*[.2126,.7152,.0722][i]},0);
            const ratios=[n,...n.querySelectorAll('h1,h2,strong,a')].map(el=>{const a=luminance(rgb(w.getComputedStyle(el).color)),b=luminance(background(el));return (Math.max(a,b)+.05)/(Math.min(a,b)+.05)});
            return {fits:n.scrollWidth<=n.clientWidth+1&&d.documentElement.scrollWidth<=w.innerWidth+1,background:background(n).join(','),minimum:Math.min(...ratios)};`);
          claim(`${label} ${theme} reflows and text has 4.5:1 contrast`, box.fits && box.minimum >= 4.5 && (theme === 'dark' ? Number(box.background.split(',')[0]) < 100 : Number(box.background.split(',')[0]) > 190), box);
          await shot(`${s}-${label}-${theme}`, doc('markdown'));
        }
      }
      if (!comparisonBaseline) {
        const table = `${body} .ap-doc-table`;
        const beforeHeight = await guest<number>(`return n.clientHeight`);
        await guest(`n.ownerDocument.defaultView.frameElement.style.height='770px';return true`);
        await wait(`n.clientHeight<${beforeHeight}`, 'body decreases when the guest gets shorter');
        await guest(`n.ownerDocument.defaultView.frameElement.style.height='970px';return true`);
        await wait(`n.clientHeight>${Math.min(420, beforeHeight - 1)}`, 'body grows with the available viewport');
        claim('tall reader grows past the old ceiling', await guest(`return n.clientHeight>420`), { beforeHeight });
        assert(await focus(table)); await key('ArrowRight');
        await wait(`${has(table)}.scrollLeft>0`, 'keyboard scrolls the table without scrolling the body sideways');
        claim('wide table retains semantic headers and reaches the last column', await guest(`const table=${has(table)};table.scrollLeft=table.scrollWidth;const cell=table.querySelector('th:last-child');return cell.textContent==='Final column'&&cell.getBoundingClientRect().right<=table.getBoundingClientRect().right+1&&n.scrollWidth<=n.clientWidth+1`));
      }
      if (s === 'page') {
        for (const width of [1180, 390]) {
          await send('Emulation.setDeviceMetricsOverride', { width, height: 1060, deviceScaleFactor: 1, mobile: false });
          await evaluate(`qa.show(['page'],${width});frame('page').closest('section').style.margin='0';qa.theme('light');qa.rejectDocumentLink=true`);
          assert.equal(await guest(`return w.innerWidth`), width);
          await shot(`page-${width}-document`, doc('markdown'));
          const expected: { frame: string; kind: 'error'; message: string } = { frame: s, kind: 'error', message: 'Could not open this link.' };
          const count = await evaluate<number>('qa.toasts.length');
          await click(link);
          const toast = await until(() => evaluate<typeof expected | null>(`qa.toasts[${count}]??null`), 'host open failure toast');
          assert.deepEqual(toast, expected);
          claim(`host rejection shows an error toast at ${width}px`, await evaluate(`document.querySelector('[data-qa-toast]')?.textContent===${js(expected.message)}`));
          await shot(`page-${width}-link-failure`, doc('markdown'));
          await evaluate(`document.querySelector('[data-qa-toast]').remove();qa.rejectDocumentLink=false`);
        }
        await evaluate(`frame('page').closest('section').style.margin=''`);
        await send('Emulation.setDeviceMetricsOverride', { width: 1180, height: 1060, deviceScaleFactor: 1, mobile: false });
      }
    }
    assert(await focus(body));
    await guest(`n.scrollTop=0;return true`);
    await key('End');
    await wait('n?.scrollTop>0&&n.scrollHeight-n.clientHeight-n.scrollTop<2', 'keyboard reaches the last recorded paragraph');
    claim('keyboard reads long body by scrolling its own region', await guest(`return d.activeElement===n&&n.scrollHeight>n.clientHeight`));
    const offset = await guest<number>('return n.scrollTop');
    await leave();
    claim('Back restores focus to the document button', await guest(`return d.activeElement===${has(documentButton)}`));
    if (!comparisonBaseline) {
      assert(await focus(documentButton)); await key('Enter');
      await wait('!!n', 'same capture restored on return');
      const resumed = await guest<number>('return n.scrollTop');
      claim('unchanged document resumes its scroll position after another view', Math.abs(resumed - offset) <= 2, { offset, resumed });
      await leave();
    }
    await evaluate(`qa.show([${js(s)}],280)`);
    await click('[data-testid="plan-view-map"] button');
    await wait(`${has('[data-testid="plan-view-map"] button')}?.getAttribute('aria-pressed')==='true'`, 'Map selected');
    claim('view controls fit in one group at 280px', await guest(`const group=${has('[data-testid="plan-view"]')};return [...group.children].map(x=>x.dataset.testid).join() === ${js('plan-view-map,plan-view-list,plan-view-document' + (comparisonBaseline ? '' : ',plan-view-history'))}&&group.scrollWidth<=group.clientWidth+1&&d.documentElement.scrollWidth<=w.innerWidth+1`));
    await click('[data-testid="more-trigger"]');
    claim('More no longer duplicates the document action', await guest(`return !!${has('[data-testid="more-popup"]')}&&!${has('[data-menu-id="document"]')}`));
    await key('Escape');
    assert(await focus(documentButton)); await key('Enter');
    await wait(`d.activeElement===${has(comparisonBaseline ? '[data-testid="surface-panel-heading"]' : '[data-testid="document-heading"]')}`, 'keyboard opens the document');
    await key('Escape');
    await wait(`${has('[data-testid="plan-view-map"] button')}?.getAttribute('aria-pressed')==='true'`, 'Escape restores Map');
    claim('Escape preserves Map and focuses the document button', await guest(`return d.activeElement===${has(documentButton)}`));
    await click('[data-testid="plan-view-list"] button');
    await evaluate(`qa.show([${js(s)}],${s === 'page' ? 1000 : 440})`);
    for (const id of ['literal-txt', 'literal-unknown']) {
      await open(id); await wait('!!n', `${id} literal body`);
      claim(`${id} retains byte-identical literal markup`, await guest(`return n.tagName==='PRE'&&n.textContent===${js(sample)}`));
      if (id === 'literal-txt') claim('confirmed capture keeps checklist synchronization qualification', await guest(`return ${has(doc(id))}.textContent.includes(${js(comparisonBaseline ? 'The task list was confirmed against this capture.' : 'Task list confirmed')})`));
      await leave();
    }
    await evaluate(`qa.fail.push({frame:${js(s)},path:'/v1/document',once:true})`);
    await open('missing');
    const retry = '[data-testid="document-loading"] button';
    await wait(`!!${has(retry)}`, 'document retry shown');
    claim('failure wording, no fabricated preview', await guest(`return !n&&${has('[data-testid="document-loading"]')}.textContent.includes('The document could not be loaded.')&&${has(retry)}.textContent==='Try again'`));
    await click(retry);
    await wait(`${has(doc('missing'))}.textContent.includes('The captured text is not available.')`, 'successful retry with unavailable body');
    claim('retry re-reads; unavailable text has no preview', await reads('missing') === 2 && await guest('return !n'));
    await leave();
    await open('denied'); await wait('!!n', 'retained capture after denied file check');
    claim('last-good capture kept with failed-check and source qualifications', await guest(`return n.textContent.includes('Review the sample only.')&&!n.textContent.includes(${js(live.trim())})&&${has('[data-testid="document-state"]')}?.textContent.includes('not allowed to read')&&${has(doc('denied'))}.textContent.includes(${js(comparisonBaseline ? 'This is the last successful capture, not the current file.' : 'Not the current file')})`));
    await leave();
  }
  check('both surfaces render the same formatted semantics', signatures.length === 2 && signatures[0].length > 0 && JSON.stringify(signatures[0]) === JSON.stringify(signatures[1]));
  check('viewing and attempt to toggle made no progress write', await evaluate(`qa.requests.every(q=>q.method==='GET')`));
  check('viewing and attempt to toggle kept file, captures and reported tasks unchanged', JSON.stringify(before) === JSON.stringify(snapshot()));

  surface = 'page';
  await evaluate(`qa.show(['page'],1000)`);
  const started = performance.now();
  await open('large-reference');
  await wait('!!n', 'near-limit capture with repeated reference');
  const elapsed = Math.round(performance.now() - started);
  check('near-limit capture with repeated oversized destination stays responsive',
    elapsed < 2500 && await guest(`return !n.querySelector('a,[role="link"]')&&n.textContent.trim()===${js('ref ')}.repeat(${largeReferenceUses}).trim()`), { elapsed });
  await leave();

  await open('guide');
  await wait('!!n', 'near-limit guide capture');
  check('near-limit real guide renders as Markdown', await guest(`return n.querySelector('h1')?.textContent==='Production contract v2'&&!!n.querySelector('ul li')`));
  await leave();

  for (const s of ['page', 'panel'] as const) {
    surface = s;
    await evaluate(`qa.show([${js(s)}],${s === 'page' ? 1000 : 440})`);
    const start = performance.now();
    await open('dense');
    await wait('!!n', 'dense captured tables');
    const elapsed = Math.round(performance.now() - start);
    const preview = await guest(`const walker=d.createTreeWalker(n,0xffffffff);let nodes=0;while(walker.nextNode())nodes++;
      return {nodes,literal:n.tagName==='PRE'&&n.textContent===${js(denseCapture)},focusable:n.tabIndex===0}`);
    check(`${s}: dense Markdown stays readable as the complete literal capture`,
      preview.literal && preview.focusable && preview.nodes === 1, { elapsed, ...preview });
    if (preview.literal) await shot(`${s}-markdown-literal-fallback`, body);
    await leave();
  }

  for (const s of ['page', 'panel'] as const) {
    surface = s;
    const id = `race-${s}`;
    const oldId = f.store.get(fx.source, id)!.document.captureId;
    await evaluate(`qa.show([${js(s)}],${s === 'page' ? 1000 : 440});qa.theme('light');
      qa.holds.push({frame:${js(s)},path:'/v1/document',plan:${js(id)},cursor:false,tag:'race'})`);
    await open(id);
    // The service snapshots page one before this report; the guest has not received it yet.
    await wait(`qa.replies.some(q=>q.frame===${js(s)}&&q.path==='/v1/document'&&q.query?.plan===${js(id)})`, 'real first page reply held');
    await report(id, `${s}-updated.txt`, newer);
    const newId = f.store.get(fx.source, id)!.document.captureId;
    assert.notEqual(newId, oldId);
    await evaluate(`qa.release('race')`);
    await wait(`!!${has('[data-testid="document-historical"]')}`, 'historical capture note');
    check(`${s}: older pinned capture shown with warning, no newer bytes`, await guest(`return n.textContent.includes('Earlier capture end.')&&!n.textContent.includes('Later recorded heading')&&${has('[data-testid="document-historical"]')}.textContent.includes('This is the earlier capture.')`));
    check(`${s}: earlier Markdown remains formatted after binding changes to .txt`, await guest(`return n.querySelector('h1')?.textContent==='Sample plan'`));
    await leave();
  }
  surface = 'page';
  await evaluate(`qa.show(['page'],1000)`);
  await open('comparison'); await wait('!!n', 'comparison fixture body');
  const compare = '[data-testid="capture-toggle"] button';
  await wait(`!!${has(compare)}`, 'comparison control');
  assert(await focus(compare)); await key('Enter');
  await wait(`!!${has('[data-testid="capture-diff"]')}`, 'recorded capture comparison');
  check('comparison keeps literal Markdown and metadata', await guest(`const diff=${has('[data-testid="capture-diff"]')},meta=${has('[data-testid="capture-comparison"]')};return !diff.querySelector('h1,strong')&&diff.textContent.includes('# Later recorded heading')&&diff.textContent.includes('**New Markdown line.**')&&meta.textContent.includes('CRLF')&&meta.textContent.includes('sample-plan.after.md')&&meta.textContent.includes('#${compareBefore}')&&meta.textContent.includes('#${compareAfter}')&&meta.textContent.includes('Historical capture: checklist synchronization is unknown.')&&meta.textContent.includes('This comparison does not establish approval, completion, or the live file’s current contents.')`));
  check('no document-originated network requests or navigation', unexpectedRequests === 0 && navigations === initialNavigations, { unexpectedRequests, extraNavigations: navigations - initialNavigations });
  if (!comparisonBaseline) {
    // Find inside the reader: keyboard on the board at desktop width, touch on the rail at 390 px.
    const findBar = '[data-testid="doc-find"]', field = '[data-testid="doc-find-field"]', toggle = '[data-testid="doc-find-toggle"]';
    const findState = () => guest<{ open: boolean; expanded: string | null; count: string; spoken: string; state: string; value: string; focus: string; stepsDisabled: boolean[]; active: string | null; spans: boolean; block: string | null; others: number; visible: boolean; top: number }>(`
      const bar=${has(findBar)},c=${has('[data-testid="doc-find-count"]')},fl=${has(field)},t=${has(toggle)},reg=w.CSS.highlights;
      const a=reg.get('ap-find-active'),ar=a&&a.size?[...a][0]:null,o=reg.get('ap-find'),r=ar?.getBoundingClientRect(),b=n?.getBoundingClientRect();
      const anc=ar?.commonAncestorContainer,el=anc&&(anc.nodeType===1?anc:anc.parentElement),at=d.activeElement;
      return {open:!!bar&&!bar.hidden,expanded:t?.getAttribute('aria-expanded')??null,count:c?.firstChild?.textContent??'',spoken:c?.lastChild?.textContent??'',state:c?.dataset.state??'',value:fl?.value??'',
        focus:at?.dataset?.testid??at?.closest?.('[data-testid]')?.dataset.testid??at?.tagName??'',stepsDisabled:['previous','next'].map(x=>d.querySelector('[data-testid="doc-find-'+x+'"]')?.disabled),
        active:ar&&n.contains(ar.commonAncestorContainer)?ar.toString():null,spans:!!ar&&ar.startContainer!==ar.endContainer,block:el?.closest('p,li,td,th,pre,h1')?.tagName??null,others:o?o.size:0,
        visible:!!r&&!!b&&r.height>0&&r.top>=b.top-1&&r.bottom<=b.bottom+1&&r.top>=0&&r.bottom<=w.innerHeight+1,top:n?.scrollTop??0}`);
    const chord = async (k: string, code: string, vk: number, modifiers: number, text?: string) => {
      for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key: k, code, windowsVirtualKeyCode: vk, modifiers, ...(type === 'keyDown' && text ? { text } : {}) });
    };
    const ctrlF = () => chord('f', 'KeyF', 70, 2);
    const enter = (shift = false) => chord('Enter', 'Enter', 13, shift ? 8 : 0, '\r');
    const type = (text: string) => send('Input.insertText', { text });
    const clearField = async () => { await guest(`${has(field)}.select();return true`); await chord('Backspace', 'Backspace', 8, 0); };
    const tap = async (selector: string) => {
      const xy = await until(() => guest<[number, number] | null>(`const el=d?.querySelector(${js(selector)});if(!el?.getClientRects().length)return null;
        const a=el.getBoundingClientRect(),b=f.getBoundingClientRect(),x=a.x+a.width/2,y=a.y+a.height/2;
        return y+b.y>=0&&y+b.y<innerHeight&&el.contains(d.elementFromPoint(x,y))?[x+b.x,y+b.y]:null;`), `${surface}: touch target ${selector}`);
      await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: xy[0], y: xy[1], radiusX: 2, radiusY: 2, force: 1, id: 1 }] });
      await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    };
    const shotHere = async (name: string) => {
      await evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
      const png = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
      writeFileSync(join(output, `${name}.png`), Buffer.from(png.data, 'base64'));
    };
    const settle = () => evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');

    // The board comparison keeps its own keys: the shortcut there does not open Find.
    await guest(`${has('[data-testid="capture-comparison"] button')}?.focus();return true`);
    const fromComparison = await guest<string>('return d.activeElement?.tagName??""');
    await ctrlF();
    check('board: Ctrl+F in the capture comparison does not open Find', !(await findState()).open && await guest(`return d.activeElement?.tagName===${js(fromComparison)}&&!!d.activeElement.closest('[data-testid="capture-comparison"]')`));
    await leave();

    surface = 'page';
    await send('Emulation.setDeviceMetricsOverride', { width: 1180, height: 1060, deviceScaleFactor: 1, mobile: false });
    await evaluate(`qa.show(['page'],1000);qa.theme('light')`);
    await open('find'); await wait('!!n', 'find fixture body');
    let readsBefore = await reads('find');
    const opensBefore = (await opened()).length;
    check('board: Find starts as one named, collapsed header icon', await guest(`const t=${has(toggle)};return t.closest('.ap-document-heading')===${has('.ap-document-heading')}&&t.getAttribute('aria-label')==='Find in document'&&t.getAttribute('aria-expanded')==='false'&&${has(findBar)}.hidden`));
    assert(await focus(body)); await ctrlF();
    await wait(`d.activeElement===${has(field)}`, 'Ctrl+F in the focused reader focuses Find');
    let s = await findState();
    check('board: Ctrl+F from the reader opens Find with empty zero count', s.open && s.expanded === 'true' && s.count === '0/0' && s.state === 'empty' && s.stepsDisabled.every(Boolean) && s.active === null, s);
    await type('review the draft'); await settle();
    s = await findState();
    check('board: two visible-text matches, the first spanning inline emphasis', s.count === '1/2' && s.spoken === 'Match 1 of 2' && s.active?.toLowerCase() === 'review the draft' && s.spans && s.block === 'P' && s.visible && s.focus === 'doc-find-field', s);
    await shotHere('find-desktop-active');
    await enter(); await settle();
    s = await findState();
    check('board: Enter reveals the far occurrence in the checklist without leaving the field', s.count === '2/2' && s.block === 'LI' && s.visible && s.top > 1000 && s.focus === 'doc-find-field', s);
    await enter(); await settle();
    const wrappedForward = await findState();
    await enter(true); await settle();
    s = await findState();
    check('board: Next and Shift+Enter wrap at either end', wrappedForward.count === '1/2' && wrappedForward.visible && s.count === '2/2' && s.visible, { wrappedForward, s });
    // An unrelated revision repaints the reader while the caret sits mid-query.
    await guest(`const fl=${has(field)};fl.dataset.qaOld='';fl.setSelectionRange(3,7);return true`);
    const topBefore = (await findState()).top;
    const old = f.store.get(fx.source, 'find')!;
    const same = await captureDocument(file('find.md'), f.root, async () => {}, old.document);
    f.store.apply({ op: 'change', plan: 'find', oid: oid('find'), rev: old.revision, changes: [{ id: 'T', status: 'working' }] }, { ...f.actor, sessionId: 'find' }, same);
    await wait(`!!${has('[data-testid="plan-progress"] [data-testid="progress-bar"]')}?.getAttribute('aria-label').includes('1 in progress')&&!!n&&!!${has(field)}&&!${has('[data-qa-old]')}`, 'reader repainted after an unrelated revision');
    await settle();
    s = await findState();
    check('board: repaint keeps query, caret, current match and reading position', s.value === 'review the draft' && s.count === '2/2' && s.focus === 'doc-find-field' && Math.abs(s.top - topBefore) <= 2 && await guest(`const fl=${has(field)};return fl.selectionStart===3&&fl.selectionEnd===7`), { ...s, topBefore });
    // The revision itself re-reads the same capture; Find adds no read of its own after it.
    readsBefore = await reads('find');
    await clearField(); await settle();
    s = await findState();
    check('board: clearing shows zero with no current match or step, document readable', s.value === '' && s.count === '0/0' && s.state === 'empty' && s.active === null && s.others === 0 && s.stepsDisabled.every(Boolean) && await guest('return n.textContent.includes("Find fixture")'), s);
    await type('only-in-destination'); await settle();
    s = await findState();
    check('board: link destinations and warnings are not searched; no match shows zero', s.count === '0/0' && s.state === 'none' && s.spoken === 'No matches' && s.stepsDisabled.every(Boolean), s);
    await clearField(); await type('review the'); await settle();
    s = await findState();
    check('board: table cells are not joined into one match', s.count.endsWith('/2'), s);
    await enter();
    check('board: Enter in Find opens no link and sends no read', (await opened()).length === opensBefore && await reads('find') === readsBefore);
    await key('Escape');
    await wait(`d.activeElement===${has(toggle)}`, 'first Escape closes Find');
    s = await findState();
    check('board: first Escape closes Find, clears highlights and returns to its icon', !s.open && s.expanded === 'false' && s.active === null && s.others === 0 && await guest(`return !!${has(doc('find'))}`), s);
    await key('Escape');
    await wait(`d.activeElement===${has(documentButton)}`, 'second Escape leaves Document');
    check('board: second Escape leaves Document for the plan view', true);
    // The plan list owns its keys: Ctrl+F on a plan row does not reach the reader.
    assert(await focus(documentButton)); await key('Enter'); await wait('!!n', 'find fixture reopened');
    check('board: leaving Document retired the query', (await findState()).value === '' && !(await findState()).open);
    assert(await focus('[data-testid="plan-row-find"]'));
    await ctrlF(); await settle();
    check('board: Ctrl+F in the plan list does not focus Document Find', !(await findState()).open && await guest(`return d.activeElement===${has('[data-testid="plan-row-find"]')}`));
    await leave();

    for (const id of ['literal-txt', 'literal-unknown']) {
      await open(id); await wait('!!n', `${id} literal body`);
      assert(await focus(body)); await ctrlF(); await wait(`d.activeElement===${has(field)}`, `${id} Find`);
      const counts: string[] = [];
      for (const q of ['**', '[x]', '.*']) { await clearField(); await type(q); await settle(); counts.push((await findState()).count); }
      check(`board: ${id} finds literal punctuation, never a pattern`, JSON.stringify(counts) === JSON.stringify(['1/2', '1/1', '0/0']) && await guest(`return n.tagName==='PRE'&&n.textContent===${js(sample)}&&n.childNodes.length===1`), counts);
      await key('Escape'); await leave();
    }

    await open('dense'); await wait('!!n', 'dense literal fallback');
    assert(await focus(body)); await ctrlF(); await wait(`d.activeElement===${has(field)}`, 'dense Find');
    const started = performance.now();
    await type(denseNeedle); await settle();
    const typed = Math.round(performance.now() - started);
    s = await findState();
    const total = `1/${denseHits.toLocaleString('en-US')}`;
    await enter(true); await settle();
    const last = await findState();
    check('board: dense fallback counts every hit and reaches the last one near the end', s.count === total && last.count === `${denseHits.toLocaleString('en-US')}/${denseHits.toLocaleString('en-US')}` && last.visible && last.block === 'PRE'
      && await guest(`return n.scrollHeight-n.clientHeight-n.scrollTop<n.clientHeight&&n.textContent===${js(denseCapture)}&&n.childNodes.length===1`), { typed, s: s.count, last });
    check('board: dense search paints a bounded set, not an element per hit', last.others > 0 && last.others <= 400 && typed < 1500, { others: last.others, typed });
    await shotHere('find-literal-fallback');
    await key('Escape'); await leave();

    await open('find-table'); await wait('!!n', 'table find fixture');
    assert(await focus(body)); await ctrlF(); await wait(`d.activeElement===${has(field)}`, 'table fixture Find');
    const countFor = async (q: string) => { await clearField(); await type(q); await settle(); return (await findState()).count; };
    const spacing = await countFor('spacing check across inline');
    check('board: prose is searched with its displayed, collapsed whitespace', spacing === '1/1', spacing);
    const greek = [await countFor('ΟΣ'), await countFor('οσα')];
    check('board: Greek capitals match whatever the final sigma and emphasis', greek.every(c => c.endsWith('/2')), greek);
    // Engines without CSS Custom Highlights: the fallback boxes stay inside the table scroller.
    await clearField();
    await guest(`w.__qaHighlight=w.Highlight;w.Highlight=undefined;return true`);
    await type('wideneedle'); await settle();
    const clip = await guest<{ count: string; boxes: number; scrolled: number; overflows: boolean; inside: boolean; fits: boolean }>(`const t=n.querySelector('.ap-doc-table'),tr=t.getBoundingClientRect();
      const boxes=[...n.querySelectorAll('.ap-find-layer>span')].map(b=>b.getBoundingClientRect());
      return {count:${has('[data-testid="doc-find-count"]')}.firstChild.textContent,boxes:boxes.length,scrolled:t.scrollLeft,overflows:t.scrollWidth>t.clientWidth+1,
        inside:boxes.every(b=>b.left>=tr.left-1&&b.right<=tr.right+1&&b.top>=tr.top-1&&b.bottom<=tr.bottom+1),fits:n.scrollWidth<=n.clientWidth+1}`);
    check('board: fallback boxes are clipped to a horizontally scrolled table, no body overflow', clip.count === '1/2' && clip.boxes >= 1 && clip.scrolled === 0 && clip.overflows && clip.inside && clip.fits, clip);
    await key('Escape');
    await guest(`w.Highlight=w.__qaHighlight;return true`);
    // A tall row: the first cell's match is near its bottom, the second cell's match higher up.
    const centerTall = () => guest<{ top: number; firstShown: boolean; secondHidden: boolean }>(`const cells=n.querySelectorAll('.ap-doc-table')[1].querySelectorAll('tbody td');
      const at=(td,last)=>{const node=td.firstChild,i=last?node.data.lastIndexOf('tallneedle'):node.data.indexOf('tallneedle'),r=d.createRange();r.setStart(node,i);r.setEnd(node,i+10);return r};
      const a=at(cells[0],true),b=at(cells[1],false);n.scrollTop+=a.getBoundingClientRect().top-n.getBoundingClientRect().top-n.clientHeight/2;
      const box=n.getBoundingClientRect(),ar=a.getBoundingClientRect(),br=b.getBoundingClientRect();
      return {top:n.scrollTop,firstShown:ar.top>=box.top&&ar.bottom<=box.bottom,secondHidden:br.bottom<box.top}`);
    const placed = await centerTall();
    assert(await focus(body)); await ctrlF(); await wait(`d.activeElement===${has(field)}`, 'Find reopened on the tall row');
    await clearField(); await type('tallneedle'); await settle();
    s = await findState();
    check('board: typing picks the visible match of a tall table row without scrolling', placed.firstShown && placed.secondHidden && s.count === '1/2' && s.visible && s.block === 'TD' && Math.abs(s.top - placed.top) <= 2, { placed, s });
    await enter(); await settle();
    const stepped = await findState();
    await centerTall(); await settle(); await settle();
    s = await findState();
    check('board: an earlier visible match in the row stays highlighted while a later one is current', stepped.count === '2/2' && s.count === '2/2' && s.others === 1, { stepped, s });
    await key('Escape'); await leave();

    // Far past a large table's first 2,000 matches, Find still works on the rows in view.
    await open('find-large-table'); await wait('!!n', 'large table fixture');
    const deep = await guest<number>(`const row=n.querySelectorAll('tbody tr')[1200];n.scrollTop+=row.getBoundingClientRect().top-n.getBoundingClientRect().top-n.clientHeight/2;return n.scrollTop`);
    assert(await focus(body)); await ctrlF(); await wait(`d.activeElement===${has(field)}`, 'large table Find');
    await type('needle'); await settle();
    s = await findState();
    const at = Number(s.count.split('/')[0]!.replace(/,/g, ''));
    check('board: typing in a table past its first 2,000 matches starts at a visible row without scrolling', s.count.endsWith(`/${(largeTableRows * 2).toLocaleString('en-US')}`) && at > 2000 && s.visible && Math.abs(s.top - deep) <= 2, { deep, at, s });
    // An absolute position, still past the first 2,000 matches whatever typing did.
    await guest(`n.scrollTop=${js(deep)}+1500;return true`); await settle(); await settle();
    const deepPaint = await guest<{ painted: number; inBand: number }>(`const o=w.CSS.highlights.get('ap-find'),b=n.getBoundingClientRect(),rs=o?[...o]:[];
      return {painted:rs.length,inBand:rs.filter(r=>{const x=r.getBoundingClientRect();return x.bottom>=b.top&&x.top<=b.bottom}).length}`);
    check('board: matches deep in a large table are painted where the reader scrolls, within the paint bound', deepPaint.painted > 0 && deepPaint.painted <= 400 && deepPaint.inBand === deepPaint.painted, deepPaint);
    await key('Escape'); await leave();
    check('board: Find made no document reads or navigation', unexpectedRequests === 0 && navigations === initialNavigations && await reads('find') === readsBefore);

    // Phone rail: touch only, dark theme.
    surface = 'panel';
    await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: false });
    await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    await evaluate(`qa.show(['panel'],390);frame('panel').closest('section').style.margin='0';qa.theme('dark')`);
    await open('find'); await wait('!!n', 'rail find fixture');
    const railReads = await reads('find'), railOpens = (await opened()).length;
    await tap(toggle);
    await wait(`!${has(findBar)}.hidden`, 'tap opens Find');
    await guest(`${has(field)}.focus();return true`);
    await type('review the draft'); await settle();
    await tap('[data-testid="doc-find-next"]'); await settle();
    s = await findState();
    const fits = await guest<{ page: boolean; bar: boolean; targets: number[] }>(`const bar=${has(findBar)}.getBoundingClientRect();
      return {page:d.documentElement.scrollWidth<=w.innerWidth+1,bar:bar.left>=0&&bar.right<=w.innerWidth+1,targets:[...d.querySelectorAll('.ap-find-toggle,.ap-find-step')].map(b=>Math.round(Math.min(b.offsetWidth,b.offsetHeight)))}`);
    check('rail 390: tap Next reveals the far match; controls fit with 44px targets', s.count === '2/2' && s.visible && s.focus === 'doc-find-next' && fits.page && fits.bar && fits.targets.every(x => x >= 44), { s, fits });
    check('rail 390: capture qualifications stay visible with Find open', await guest(`const nr=${has(doc('find'))}.querySelector('[data-testid="document-not-rechecked"]');return nr?.querySelector('[aria-hidden="true"]')?.textContent==='not rechecked'&&nr.querySelector('.ap-sr')?.textContent==='The current file has not been rechecked since this capture.'&&nr.getBoundingClientRect().width>0`));
    await shotHere('find-phone-active');
    await tap('[data-testid="doc-find-next"]'); await settle();
    const railWrap = await findState();
    await tap('[data-testid="doc-find-previous"]'); await settle();
    s = await findState();
    check('rail 390: touch Next and Previous wrap and keep focus in Find', railWrap.count === '1/2' && railWrap.visible && s.count === '2/2' && s.focus === 'doc-find-previous', { railWrap, s });
    check('rail 390: Find opened no link and sent no read', (await opened()).length === railOpens && await reads('find') === railReads && unexpectedRequests === 0);
    // A newer capture is a new reading: the search does not carry over.
    await report('find', 'find.md', '# Replacement find capture\n\nReview the draft once.\n');
    await wait(`n?.textContent.includes('Replacement find capture')`, 'replacement capture shown');
    await settle();
    s = await findState();
    check('rail 390: a replaced capture retires the query, position and highlights', !s.open && s.value === '' && s.active === null && s.others === 0, s);
    await tap(toggle); await wait(`d.activeElement===${has(field)}`, 'Find reopened by touch');
    await key('Escape'); await wait(`d.activeElement===${has(toggle)}`, 'rail first Escape');
    await key('Escape'); await wait(`d.activeElement===${has(documentButton)}`, 'rail second Escape');
    check('rail 390: Escape closes Find, then leaves Document', true);
    await send('Emulation.setTouchEmulationEnabled', { enabled: false });
    await evaluate(`frame('panel').closest('section').style.margin=''`);
    await send('Emulation.setDeviceMetricsOverride', { width: 1180, height: 1060, deviceScaleFactor: 1, mobile: false });
  }
  if (!comparisonBaseline) {
    // A separate fixture from the read-only snapshot assertions above. Its reports below
    // come from the synthetic coordinator, never from a guest control.
    for (const s of ['page', 'panel'] as const) {
      surface = s;
      const id = `position-${s}`;
      const actor = { ...f.actor, sessionId: id };
      f.seedPlan(id, `Document fixture ${id}`, Array.from({ length: 28 }, (_, i) => ({
        id: `T${i}`, title: `Read sample section ${i + 1}`, kind: 'task', status: 'pending',
        ...(i === 1 ? { dependencies: ['T0'] } : {}),
      })), actor);
      const captureName = `position-${s}.md`;
      await report(id, captureName, sample + wideTable + longText);
      await evaluate(`qa.show([${js(s)}],${s === 'page' ? 1000 : 440})`);
      if (s === 'page') await wait(`!!${has(`[data-testid="plan-row-${id}"]`)}`, 'new reading fixture listed');
      await open(id); await wait('!!n', 'reading fixture opened');
      const view = (mode: string) => `[data-testid="plan-view-${mode}"] button`;
      await click(view('map')); await wait(`!!${has('[data-testid="map-world"]')}&&${has('[data-testid="map-region"]')}?.dataset.state==='ready'`, 'Map reading ready');
      // The canvas gets the room of the timeline that this plan turns out not to have, and the map may be fitted to it.
      await wait(`!d.querySelector('[data-testid="plan-strip"][data-state="loading"]')`, 'the timeline has been read');
      await guest(`return new Promise(r=>w.requestAnimationFrame(()=>w.requestAnimationFrame(()=>r(true))))`);
      const transform = () => guest<string>(`return ${has('[data-testid="map-world"]')}?.style.transform??''`);
      const initial = await transform();
      await click('[data-testid="map-zoom-in"]');
      await wait(`${has('[data-testid="map-world"]')}.style.transform!==${js(initial)}`, 'zoom changes the map position');
      const savedMap = await transform();
      await click(view('list'));
      await wait(`${has('.ap-tasks[data-complete]')}`, 'List reading ready');
      await guest(`const b=${has(view('list'))};b.focus({preventScroll:true});return true`);
      await key('End');
      await wait(`w.scrollY>100&&d.documentElement.scrollHeight-w.innerHeight-w.scrollY<2`, 'read near the end of List');
      const savedList = await guest<number>('return w.scrollY');
      await guest(`const b=${has(documentButton)};b.focus({preventScroll:true});return true`);
      await key('Enter'); await wait('!!n', 'Document opened from lower List position');
      await click(view('map'));
      await wait(`${has('[data-testid="map-world"]')}?.style.transform===${js(savedMap)}`, 'Map resumes its transform');
      check(`${s}: Map restores zoom and viewport after List and Document`, true);
      // The newer report shows the map's Updating state for a moment; leave Map only after it settles.
      await wait(`${has('[data-testid="map-region"]')}?.dataset.state==='ready'`, 'Map settled before leaving it');
      await click(view('list'));
      await wait(`!!${has('.ap-tasks[data-complete]')}&&Math.abs(w.scrollY-${savedList})<=2`, 'List resumes the lower reading');
      check(`${s}: List restores the same lower reading after visiting Map`, true, { savedList });
      await click(documentButton); await wait('!!n', 'same capture opened again');
      await scrollDocumentToEnd('end of the saved capture');
      const savedDocument = await guest<number>('return n.scrollTop');
      const old = f.store.get(fx.source, id)!;
      const unchanged = await captureDocument(file(captureName), f.root, async () => {}, old.document);
      f.store.apply({ op: 'change', plan: id, oid: oid(id), rev: old.revision, changes: [{ id: 'T0', status: 'working' }] }, actor, unchanged);
      assert.equal(f.store.get(fx.source, id)!.document.captureId, old.document.captureId, 'fixture revision keeps the same capture');
      await wait(`!!${has('[data-testid="plan-progress"] [data-testid="progress-bar"]')}?.getAttribute('aria-label').includes('1 in progress')&&n?.scrollTop>=${savedDocument - 2}`, 'unrelated revision with retained Document position');
      check(`${s}: same capture retains offset on progress-only revision`, true, { savedDocument });
      await report(id, captureName, '# Replacement capture\n\n' + longText);
      await wait(`n?.textContent.startsWith('Replacement capture')&&n.scrollTop===0`, 'new capture resets position');
      check(`${s}: new capture retires the old reading position`, true);
      await scrollDocumentToEnd('replacement capture scrolled');
      await leave(); await open('literal-txt'); await leave(); await open(id);
      await wait(`n?.textContent.startsWith('Replacement capture')&&n.scrollTop===0`, 'A → B → A starts at capture top');
      check(`${s}: plan round trip does not restore a previous reading`, true);
      await scrollDocumentToEnd('capture scrolled before reload');
      const load = await evaluate<number>(`qa.reload(${js(s)})`);
      await wait(`qa.loaded[${js(s)}]===${load}&&!!${has(documentButton)}`, 'guest fixture reloaded');
      await open(id);
      await wait(`n?.textContent.startsWith('Replacement capture')&&n.scrollTop===0`, 'reload does not restore the reading');
      check(`${s}: reload does not persist Document position`, true);
    }
  }
  check('no browser or fixture errors', runtimeErrors === 0 && await evaluate('qa.errors.length===0'), { runtimeErrors });
} catch (error) {
  failure = error instanceof Error ? error.message : 'Unexpected fixture failure';
  if (diagnose) writeFileSync(join(output, 'failure-state.json'), JSON.stringify(await diagnose().catch(() => null), null, 2) + '\n');
} finally {
  await stopBrowser?.();
  await fx.stop();
  const summary = { scope: 'Synthetic SDK shell, disposable Chromium and real disposable capture store', checks: results, failure };
  writeFileSync(join(output, 'results.json'), JSON.stringify(summary, null, 2) + '\n');
  console.log(JSON.stringify({ passed: results.filter(r => r.pass).length, failed: results.filter(r => !r.pass).map(r => r.name), failure }));
  if (failure || results.some(r => !r.pass)) process.exitCode = 1;
}
