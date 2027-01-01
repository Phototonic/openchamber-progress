// Current-bundle "Since you last reviewed" QA in an isolated Chromium (V5/V6). Starts its own
// loopback synthetic SDK shell (change-digests-shell.ts) over real disposable HTTP services and a
// headless Chromium with a fresh disposable profile, drives real CDP pointer/keyboard input, and
// stops only what it started. Never downloads a browser, attaches to an existing one or uses a
// real profile. Synthetic SDK-shell coverage only: not native-host, relay or cross-device proof.
// `--only prerequisites` and `--only return-summary` run focused cases on their own fixtures.
// Usage: node --experimental-strip-types tests/browser/change-digests-qa.ts --artifacts <dir> [--built-service] [--chromium <path>] [--only prerequisites|return-summary]
import { javascriptLiteral } from '../../shared/javascript-literal.ts';
import { DEVICE_VIEW_KEY, QUIET_VIEW_RECORD } from '../../ui/shared/device-view-state.ts';
import { PLANNING_TOOLS } from '../../shared/planning-tools.ts';
import { toolRecord } from '../../ui/shared/planning-tools.ts';
import { boardInput } from './board-qa.ts';
import { LANGUAGE_KEY } from './interface-language-fixture.ts';
import { progressInput } from './progress-qa.ts';
import { openPage } from './phone-cdp.ts';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { PREREQ_LONG, PREREQ_TITLE, SOURCE, startDigestShell } from './change-digests-shell.ts';
import { FULL_HISTORY, MORE, moreRow, rowReady } from './plan-controls.ts';

const arg = (name: string) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined; };
const artifacts = arg('--artifacts');
if (!artifacts) throw new Error('usage: change-digests-qa.ts --artifacts <dir> [--built-service] [--chromium <path>] [--only prerequisites|return-summary]');
const built = process.argv.includes('--built-service');
const only = arg('--only');
if (only !== undefined && only !== 'prerequisites' && only !== 'return-summary') throw new Error(`unknown --only case "${only}" (supported: prerequisites, return-summary)`);
mkdirSync(artifacts, { recursive: true });
/** The guest bundles this run serves (read from disk per request), hashed at start. */
const bundles = Object.fromEntries(['panel', 'status', 'page'].map((s) => [`ui/${s}/main.js`, createHash('sha256').update(readFileSync(`ui/${s}/main.js`)).digest('hex')]));

function findChromium() {
  const explicit = arg('--chromium') ?? process.env.CHROMIUM_PATH;
  if (explicit) return explicit;
  const cache = join(homedir(), '.cache', 'ms-playwright');
  const builds = existsSync(cache) ? readdirSync(cache).filter((d) => /^chromium-\d+$/.test(d)).sort((a, b) => Number(b.split('-')[1]) - Number(a.split('-')[1])) : [];
  for (const b of builds) { const p = join(cache, b, 'chrome-linux64', 'chrome'); if (existsSync(p)) return p; }
  for (const p of ['/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome']) if (existsSync(p)) return p;
  throw new Error('No installed Chromium found; pass --chromium (this driver never downloads one).');
}

type Result = { id: string; pass: boolean; facts?: string[] };
const results: Result[] = [];
const races: Result[] = [];
const requestResults: { interaction: string; counts: Record<string, number | boolean>; expectation: string; pass: boolean }[] = [];
const shots: string[] = [];
function check(id: string, pass: boolean, facts?: string[], diagnostic?: unknown, into = results) {
  into.push({ id, pass, ...(facts ? { facts } : {}) });
  if (!pass) throw new Error(`${id} failed${diagnostic === undefined ? '' : `: ${JSON.stringify(diagnostic).slice(0, 600)}`}`);
}
const race = (id: string, pass: boolean, facts?: string[], diagnostic?: unknown) => check(id, pass, facts, diagnostic, races);

type Cdp = { send: (method: string, params?: object) => Promise<any>; close: () => void; events: { method: string; params: any }[] };
async function bounded<T>(result: Promise<T>, label: string, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([result, new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`timed out waiting for ${label}`)), ms);
    })]);
  } finally { clearTimeout(timer); }
}
async function connect(url: string): Promise<Cdp> {
  const ws = new WebSocket(url);
  try {
    await bounded(new Promise<void>((resolve, reject) => { ws.onopen = () => resolve(); ws.onerror = () => reject(new Error('CDP connect failed')); }), 'CDP connection', 5_000);
  } catch (e) { ws.close(); throw e; }
  let next = 1;
  const waiting = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void }>();
  const events: Cdp['events'] = [];
  ws.onclose = () => {
    for (const w of waiting.values()) w.reject(new Error('CDP connection closed'));
    waiting.clear();
  };
  ws.onmessage = (event) => {
    const m = JSON.parse(String(event.data));
    const w = m.id && waiting.get(m.id);
    if (w) { waiting.delete(m.id); if (m.error) w.reject(new Error(m.error.message)); else w.resolve(m.result); }
    else if (m.method === 'Runtime.exceptionThrown' || (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error')) events.push({ method: m.method, params: m.params });
  };
  return {
    events,
    async send(method, params = {}) {
      if (ws.readyState !== WebSocket.OPEN) throw new Error('CDP connection closed');
      const id = next++;
      try {
        return await bounded(new Promise((resolve, reject) => {
          waiting.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params }));
        }), `CDP ${method}`, 30_000);
      } finally { waiting.delete(id); }
    },
    close: () => ws.close(),
  };
}

const chromium = findChromium();
mkdirSync('/tmp/opencode', { recursive: true });
const profile = mkdtempSync('/tmp/opencode/change-digests-qa-');
const fx = await startDigestShell(built);
// The focused plan is seeded before the guests load, so its first list read already has it.
const prereqStart = only === 'prerequisites' ? fx.prerequisites.start() : null;
if (only === 'return-summary') fx.returnSummary.start();
const origin = `http://127.0.0.1:${fx.port}`;
const chrome = spawn(chromium, ['--headless=new', '--remote-debugging-port=0', '--remote-debugging-address=127.0.0.1', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-background-networking', '--disable-sync', '--hide-scrollbars', '--window-size=1280,1100', 'about:blank'], { stdio: 'ignore', detached: true });
// Observe termination from launch, including signal exits and failed spawns.
// Installing an exit listener in cleanup can miss an exit during startup.
let stopped: string | undefined;
const exited = new Promise<void>((resolve) => {
  chrome.once('exit', (code, signal) => { stopped = `Chromium exited (${signal ?? code})`; resolve(); });
  chrome.once('error', (error) => { stopped = `Chromium process error (${(error as NodeJS.ErrnoException).code ?? 'unknown'})`; resolve(); });
});
let page: Cdp | null = null;
let failure: string | null = null;
const facts: Record<string, unknown> = {};
try {
  let devtools = '';
  for (const end = Date.now() + 15_000; Date.now() < end && !devtools;) {
    if (stopped) throw new Error(stopped);
    const f = join(profile, 'DevToolsActivePort');
    if (existsSync(f)) devtools = readFileSync(f, 'utf8').split('\n')[0];
    else await new Promise((r) => setTimeout(r, 100));
  }
  if (!devtools) throw new Error('Chromium did not start its DevTools endpoint.');
  const targets = await (await fetch(`http://127.0.0.1:${devtools}/json/list`, { signal: AbortSignal.timeout(5_000) })).json() as { type: string; webSocketDebuggerUrl: string }[];
  page = await connect(targets.find((t) => t.type === 'page')!.webSocketDebuggerUrl);
  const c = page;
  await c.send('Runtime.enable'); await c.send('Page.enable');
  await c.send('Emulation.setFocusEmulationEnabled', { enabled: true });
  await c.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  await openPage(c, `${origin}/${only === 'prerequisites' ? '' : '?unscoped'}`);

  const evaluate = async <T = any>(expression: string): Promise<T> => {
    const r = await c.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: false });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value as T;
  };
  /** Run `code` with `w`/`d` = the guest window/document of frame `f`. */
  const guest = <T = any>(f: string, code: string) => evaluate<T>(`(()=>{const w=frame('${f}').contentWindow,d=w.document;${code}})()`);
  const wait = async (f: string, cond: string, what = cond, ms = 12_000) => {
    const ok = await evaluate<boolean>(`(async()=>{const end=Date.now()+${ms};while(Date.now()<end){try{const w=frame('${f}').contentWindow,d=w.document;if(${cond})return true}catch{}await new Promise(r=>setTimeout(r,40));}return false})()`);
    if (!ok) throw new Error(`timed out waiting (${f}): ${what}`);
  };
  const frames2 = () => evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
  const key = async (k: string, times = 1, modifiers = 0) => {
    const codes: Record<string, number> = { Enter: 13, Tab: 9, ' ': 32, Escape: 27, Home: 36, ArrowDown: 40 };
    for (let i = 0; i < times; i++) {
      const text = k === 'Enter' ? { text: '\r', unmodifiedText: '\r' } : k === ' ' ? { text: ' ', unmodifiedText: ' ' } : {};
      await c.send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code: k === ' ' ? 'Space' : k, modifiers, windowsVirtualKeyCode: codes[k] ?? 0, ...text });
      await c.send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code: k === ' ' ? 'Space' : k, modifiers, windowsVirtualKeyCode: codes[k] ?? 0 });
    }
  };
  /** Where to press it: in sight in its frame and in the shell. A repaint may replace the element meanwhile. */
  const pointFor = async (f: string, selector: string) => {
    const point = await evaluate<[number, number] | null>(`(async()=>{const fr=frame('${f}'),d=fr.contentDocument,s=${javascriptLiteral(selector)},next=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
      for(let i=0;i<10;i++){d.querySelector(s)?.scrollIntoView({block:'nearest'});fr.scrollIntoView({block:'nearest'});await next();let n=d.querySelector(s);if(!n)continue;
        const y=fr.getBoundingClientRect().y+n.getBoundingClientRect().y;if(y<40||y>innerHeight-40){scrollBy(0,y-innerHeight/2);await next();n=d.querySelector(s);if(!n)continue}
        const a=n.getBoundingClientRect(),o=fr.getBoundingClientRect(),px=a.x+Math.min(16,a.width/2),py=a.y+a.height/2;if(n.contains(d.elementFromPoint(px,py)))return [o.x+px,o.y+py]}
      return null})()`);
    if (!point) throw new Error(`missing or covered ${selector} in ${f}`);
    return point;
  };
  const click = async (f: string, selector: string) => {
    const point = await pointFor(f, selector);
    for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await c.send('Input.dispatchMouseEvent', { type, x: point[0], y: point[1], button: 'left', clickCount: 1 });
  };
  const show = async (list: string[], width: number) => { await evaluate(`qa.show(${javascriptLiteral(list)},${width});true`); for (const f of list) await wait(f, `w.innerWidth===${width}`, `${f} width ${width}`); };
  const theme = async (mode: 'light' | 'dark') => { await evaluate(`qa.theme('${mode}');true`); await frames2(); };
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  const history = '[data-reading-mode="history"]';
  const D = (plan: string) => `.ap-board:has([data-testid="plan-row-${plan}"][aria-selected="true"]) ${history} [data-testid="change-digest"]`;
  const H = (plan: string, id: string) => `${D(plan)} [data-testid="${id}"]`;
  const row = (plan: string) => `[data-testid="plan-row-${plan}"][data-source="${SOURCE}"]`;
  const historyHeading = `${history} [data-testid="plan-title"]`;
  const cleanup = async (f: string, action: string) => { await click(f, MORE); await wait(f, rowReady(action), `${action} offered in More`); await click(f, moreRow(action)); };
  const view = async (f: string, kind: 'history' | 'progress') => {
    const back = '[data-testid="surface-panel-back"] button';
    if (await guest(f, `return !!d.querySelector('${back}')`)) {
      if (kind === 'history' && await guest(f, `return !!d.querySelector('${history}')`)) return;
      await click(f, back);
      await wait(f, `!d.querySelector('${back}')`);
    }
    if (kind === 'progress') {
      await click(f, '[data-testid="plan-view-list"] button');
    } else {
      await click(f, '[data-testid="plan-view-history"] button');
      await wait(f, `!!d.querySelector('${history}')`);
      await wait(f, FULL_HISTORY, 'the full record of History');
    }
  };
  const digestState = (f: string, plan: string) => guest<{ state?: string; review?: string; reason?: string; to?: string; after?: string } | null>(f, `const n=d.querySelector('${D(plan)}');return n?{...n.dataset}:null`);
  const text = (f: string, selector: string) => guest<string>(f, `return d.querySelector(${javascriptLiteral(selector)})?.textContent??''`);
  const focusNotice = () => text('page', '[data-testid="focus-notice"]');
  const onlyUnfinished = async () => {
    await click('page', '[data-testid="list-filter-unfinished"]');
  };
  const select = async (f: string, plan: string, tab: 'history' | 'progress' = 'history') => {
    if (await guest(f, `return !!d.querySelector('${history}')`)) await view(f, 'progress');
    await boardInput({ guest, wait, click }, f).revealPlan(row(plan));
    await wait(f, `!!d.querySelector('${row(plan)}')`, `${plan} listed`);
    await click(f, row(plan));
    await wait(f, `!!d.querySelector('[data-testid="plan-detail"] article[data-testid="plan-${plan}"]')||(JSON.parse(d.querySelector('[data-map-identity]')?.dataset.mapIdentity??'[]')[5]==='${SOURCE}'&&JSON.parse(d.querySelector('[data-map-identity]')?.dataset.mapIdentity??'[]')[6]==='${plan}')`, `${plan} selected`);
    await view(f, tab);
    if (tab === 'history') await wait(f, `!!d.querySelector('${D(plan)}')`, `${plan} history digest section`);
  };
  const settled = (f: string, plan: string) => wait(f, `(()=>{const n=d.querySelector('${D(plan)}');return n&&n.dataset.state!=='loading'})()`, `${plan} digest settled`);
  const reenter = async (f: string, plan: string) => { await view(f, 'progress'); await wait(f, `!d.querySelector('${D(plan)}')`); await view(f, 'history'); await settled(f, plan); };
  const counts = () => evaluate<{ digest: Record<string, number>; plans: Record<string, number>; detail: Record<string, number>; deviceSet: number; deviceGet: number; deviceKeys: number; instanceSet: number }>(`(()=>{const by=(p)=>{const o={};for(const r of qa.requests.filter(r=>r.path===p))o[r.frame]=(o[r.frame]??0)+1;return o};const dev=qa.storageLog.filter(l=>l.scope==='device');return {digest:by('/v1/change-digest'),plans:by('/v1/plans'),detail:by('/v1/plan'),deviceSet:dev.filter(l=>l.op==='set').length,deviceGet:dev.filter(l=>l.op==='get').length,deviceKeys:dev.filter(l=>l.op==='keys').length,instanceSet:qa.storageLog.filter(l=>l.scope==='instance'&&l.op==='set').length}})()`);
  const sumOf = (o: Record<string, number>) => Object.values(o).reduce((a, b) => a + b, 0);
  const deviceKeys = (ns = 'profile-1') => evaluate<string[]>(`qa.deviceKeys('${ns}')`);
  const deviceValues = (ns = 'profile-1') => evaluate<any[]>(`qa.deviceValues('${ns}')`);
  /** Wait for `n` more page-frame list polls (the existing 3 s cadence; bounded). */
  const polls = async (f: string, n: number) => { const start = (await counts()).plans[f] ?? 0; await wait(f, `qa.requests.filter(r=>r.frame==='${f}'&&r.path==='/v1/plans').length>=${start + n}`, `${n} polls`, 4000 * n + 2000); await new Promise((r) => setTimeout(r, 150)); };
  const flightDone = async () => { if (!(await evaluate<boolean>(`new Promise(r=>{const end=Date.now()+5000;const t=()=>qa.flight===0?r(true):Date.now()>end?r(false):setTimeout(t,40);t()})`))) throw new Error('service requests did not quiesce'); };
  const noOverflow = (f: string) => guest<{ ok: boolean; sw: number; cw: number; bad: string[] }>(f, `const cw=d.documentElement.clientWidth,sw=d.documentElement.scrollWidth;const bad=[...d.querySelectorAll('[data-testid="change-digest"] *')].filter(n=>{const r=n.getBoundingClientRect();return r.width>0&&(r.left<-0.5||r.right>cw+0.5)}).map(n=>n.dataset?.testid||n.tagName);return {ok:sw<=cw&&!bad.length,sw,cw,bad:bad.slice(0,5)}`);
  const shot = async (f: string, name: string, selector: string, pad = 12) => {
    await guest(f, `d.querySelector(${javascriptLiteral(selector)})?.scrollIntoView({block:'start'});return true`);
    await frames2();
    const r = await evaluate<number[] | null>(`(()=>{const fr=frame('${f}'),n=fr.contentDocument.querySelector(${javascriptLiteral(selector)});if(!n)return null;const a=n.getBoundingClientRect(),o=fr.getBoundingClientRect();return [o.x+a.x+scrollX,o.y+a.y+scrollY,a.width,a.height]})()`);
    if (!r) throw new Error(`no ${selector} to capture`);
    const png = await c.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { x: Math.max(0, r[0] - pad), y: Math.max(0, r[1] - pad), width: r[2] + pad * 2, height: Math.min(r[3] + pad * 2, 2400), scale: 1 } });
    writeFileSync(join(artifacts, `${name}.png`), Buffer.from(png.data, 'base64'));
    shots.push(`${name}.png`);
  };
  /** One capture spanning the same element in several side-by-side frames. */
  const shotUnion = async (list: string[], name: string, selector: string, pad = 12) => {
    for (const f of list) await guest(f, `d.querySelector(${javascriptLiteral(selector)})?.scrollIntoView({block:'start'});return true`);
    await frames2();
    const rects = await evaluate<number[][]>(`${javascriptLiteral(list)}.map(f=>{const fr=frame(f),n=fr.contentDocument.querySelector(${javascriptLiteral(selector)}),a=n.getBoundingClientRect(),o=fr.getBoundingClientRect();return [o.x+a.x+scrollX,o.y+a.y+scrollY,o.x+a.right+scrollX,o.y+a.bottom+scrollY]})`);
    const x = Math.min(...rects.map((r) => r[0])) - pad, y = Math.min(...rects.map((r) => r[1])) - pad;
    const png = await c.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { x: Math.max(0, x), y: Math.max(0, y), width: Math.max(...rects.map((r) => r[2])) - x + pad, height: Math.min(Math.max(...rects.map((r) => r[3])) - y + pad, 2400), scale: 1 } });
    writeFileSync(join(artifacts, `${name}.png`), Buffer.from(png.data, 'base64'));
    shots.push(`${name}.png`);
  };
  /** Labelled seam: this frame's document reports hidden (the host hides frames, not pages). */
  const setHidden = (f: string, hidden: boolean) => guest(f, hidden
    ? `Object.defineProperty(d,'visibilityState',{configurable:true,get:()=>'hidden'});d.dispatchEvent(new Event('visibilitychange'));return true`
    : `delete d.visibilityState;d.dispatchEvent(new Event('visibilitychange'));return true`);
  const unchanged = (a: unknown, b: unknown) => same(a, b);
  const progressUi = progressInput({ guest, wait, click, key });

  await wait('page', `!!d.querySelector('[data-testid="progress-root"]')`, 'page guest mounted');
  await wait('panel', `!!d.querySelector('[data-testid="progress-root"]')`, 'panel guest mounted');
  await theme('light');

  if (only === 'return-summary') {
    const fixture = fx.returnSummary;
    const test = (id: string) => `[data-testid="return-summary${id ? `-${id}` : ''}"]`;
    const line = test('line'), summary = test(''), progress = '[data-testid="progress-root"]';
    const lineHas = (f: string, text: string) => wait(f, `d.querySelector('${line}')?.textContent.replace(/\\s/g,' ').includes(${javascriptLiteral(text)})`, text);
    const saveIs = (f: string, state: string) => wait(f, `d.querySelector('${summary}')?.dataset.save==='${state}'`, `summary save ${state}`);
    const clear = (f: string) => wait(f, `!d.querySelector('${summary}')`, 'return summary cleared');
    const reviewRecords = () => evaluate<Record<string, unknown>>(`Object.fromEntries([...qa.devices['profile-1']].filter(([k])=>k.startsWith('rv1.')))`);
    const seenPoints = (n: number) => wait('panel', `qa.deviceKeys('profile-1').filter(k=>k.startsWith('sv1.')).length===${n}`, `${n} session seen points`);
    const layout = (f: string) => guest<{ w: number; lines: number; fits: boolean; unique: boolean }>(f, `const n=d.querySelector('${line} .ap-return-text'),s=getComputedStyle(n),cw=d.documentElement.clientWidth;return {w:w.innerWidth,lines:Math.round(n.getBoundingClientRect().height/parseFloat(s.lineHeight)),fits:d.documentElement.scrollWidth<=cw&&d.querySelector('${summary}').getBoundingClientRect().right<=cw,unique:d.querySelectorAll('${summary}').length===1}`);
    const locale = async (lang: string) => {
      await evaluate(`qa.locale=${javascriptLiteral(lang)};qa.ready();true`);
      for (const f of ['panel', 'status']) await wait(f, `d.documentElement.lang===${javascriptLiteral(lang)}`, `interface language ${lang}`);
    };
    const dimensions = { panel: 390, status: 190 };
    const surfaces = ['panel', 'status'] as const;
    const showSurface = (f: typeof surfaces[number]) => show([f], dimensions[f]);
    const layouts: Record<string, unknown> = {};

    await show(['page'], 1100);
    await select('page', fixture.plan);
    await settled('page', fixture.plan);
    await click('page', H(fixture.plan, 'digest-mark-reviewed'));
    await wait('page', `d.querySelector('${D(fixture.plan)}')?.dataset.review==='saved'`, 'baseline explicitly marked reviewed');
    const reviewBefore = await reviewRecords();
    check('A:one-history-point-before-session', Object.keys(reviewBefore).length === 1);
    await evaluate(`qa.session=${javascriptLiteral(fixture.session)};qa.ready();true`);
    await seenPoints(2);
    await flightDone();
    for (const f of surfaces) await clear(f);
    check('A:first-visit-does-not-summarize', true, ['One valid History seed, one first-observed revision; no revision-zero comparison']);
    fixture.highlights();
    for (const lang of ['en', 'ru', 'zh-CN']) {
      await locale(lang);
      for (const f of surfaces) {
        await showSurface(f);
        await lineHas(f, { en: '2 tasks done, 1 blocked', ru: 'выполнено — 2, заблокировано — 1', 'zh-CN': '已完成 2 项，受阻 1 项' }[lang]!);
        const l = await layout(f);
        layouts[`${f}-${lang}`] = l;
        check(`A:${f}:${lang}:narrow-line`, l.fits && l.unique && l.w === dimensions[f] && (f !== 'status' || l.lines > 0 && l.lines <= 3), undefined, l);
        await shot(f, `${f}-line-${lang}`, summary);
      }
    }
    facts.returnSummaryLayouts = layouts;
    await locale('en');
    await showSurface('panel');
    await setHidden('panel', true);
    const beforeVisible = await evaluate<number>(`qa.storageLog.filter(r=>r.frame==='panel'&&r.scope==='device'&&r.op==='keys').length`);
    await setHidden('panel', false);
    await wait('panel', `qa.storageLog.filter(r=>r.frame==='panel'&&r.scope==='device'&&r.op==='keys').length>${beforeVisible}`, 'fresh summary reading after showing the unchanged list');
    await lineHas('panel', '2 tasks done, 1 blocked');
    await guest('panel', `d.querySelector('${line}').focus()`);
    await key('Enter');
    await saveIs('panel', 'saved');
    const announcer = '#root + [role="status"][aria-atomic="true"]';
    await wait('panel', `d.querySelector('${announcer}')?.textContent==='Marked as seen on this device.'`, 'one polite save announcement');
    const details = await guest<{ rows: string[]; expanded: boolean; owned: boolean; focused: boolean }>('panel', `const b=d.querySelector('${line}');return {rows:[...d.querySelectorAll('${test('plan')}')].map(n=>n.dataset.key),expanded:b.getAttribute('aria-expanded')==='true',owned:d.getElementById(b.getAttribute('aria-controls'))===d.querySelector('${test('details')}'),focused:d.activeElement===b}`);
    check('A:enter-opens-two-scoped-contributors', details.expanded && details.owned && details.focused && same(details.rows.sort(), [fixture.plan, fixture.blocker].map(id => `${SOURCE}/${id}`).sort()), undefined, details);
    await shot('panel', 'panel-details-en', summary);
    await locale('ru');
    check('A:repaint-does-not-repeat-save-announcement', await text('panel', announcer) === 'Marked as seen on this device.');
    await shot('panel', 'panel-details-ru', summary);
    await locale('en');
    await key('Escape');
    await clear('panel');
    await wait('panel', `d.activeElement?.dataset.testid==='plan-title'`, 'focus falls back to the rail plan title');
    await shot('panel', 'panel-cleared', progress);
    await showSurface('status');
    await polls('status', 1);
    await clear('status');
    await shot('status', 'status-cleared', progress);
    check('A:rail-save-clears-both-on-normal-refresh', true);

    fixture.later();
    for (const f of surfaces) await lineHas(f, '1 task done since you last looked');
    // Hold the acknowledgement head read so another report is recorded while details
    // are already open. This is the real store write path, not an injected digest result.
    await flightDone();
    const beforeHeight = await guest<number>('status', 'return w.innerHeight');
    await evaluate(`qa.holds.push({tag:'return-save',frame:'status',path:'/v1/plan',plan:${javascriptLiteral(fixture.plan)},before:true});true`);
    await c.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
    const touchTarget = await guest<number>('status', `return d.querySelector('${line}').getBoundingClientRect().height`);
    const [x, y] = await pointFor('status', line);
    await c.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    await c.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await saveIs('status', 'pending');
    await wait('status', `qa.held.some(h=>h.tag==='return-save')`, 'held Work Status head check');
    await wait('status', `w.innerHeight>${beforeHeight}`, 'Work Status requested expanded height');
    check('A:touch-opens-and-resizes-work-status', touchTarget >= 44, undefined, { touchTarget, beforeHeight });
    fixture.duringSave();
    await evaluate(`qa.release('return-save')`);
    await saveIs('status', 'saved');
    await shot('status', 'status-details-en', summary);
    await locale('zh-CN');
    await shot('status', 'status-details-zh-CN', summary);
    await locale('en');
    await c.send('Emulation.setTouchEmulationEnabled', { enabled: false });
    await click('status', `${test('close')} button`);
    for (const f of surfaces) await lineHas(f, '1 blocked since you last looked');
    // The late report may be compared before or after Close. If its line was not
    // yet painted at Close, focus parks at the title and the refresh must not steal it.
    const closeFocus = await guest<string>('status', 'return d.activeElement?.dataset.testid');
    check('A:status-close-keeps-a-reading-focus-target', ['return-summary-line', 'status-plan-title'].includes(closeFocus), undefined, closeFocus);
    check('A:later-report-stays-unseen-on-both', true);

    await show(['page'], 1100);
    await reenter('page', fixture.plan);
    const board = await digestState('page', fixture.plan);
    const untouched = same(await reviewRecords(), reviewBefore);
    const mark = await guest<boolean>('page', `const b=d.querySelector('${H(fixture.plan, 'digest-mark-reviewed')}');return !!b&&b.getAttribute('aria-disabled')!=='true'`);
    check('A:history-is-still-unreviewed', untouched && board?.after === '1' && board?.to === String(fx.revision(fixture.plan)) && mark, undefined, { untouched, board, mark });
    await shot('page', 'history-unreviewed', D(fixture.plan));
    const guestDigests = await evaluate<string[]>(`qa.requests.filter(q=>['panel','status'].includes(q.frame)&&q.path==='/v1/change-digest').map(q=>q.query.plan)`);
    const outsideScope = guestDigests.filter(id => id !== fixture.plan && id !== fixture.blocker).length;
    const requests = { digestReads: guestDigests.length, outsideScope };
    const scoped = guestDigests.length > 0 && outsideScope === 0;
    requestResults.push({ interaction: 'scoped rail and Work Status', counts: requests, expectation: 'digest reads only for the two plans in the selected session', pass: scoped });
    check('A:no-out-of-session-digest', scoped, undefined, guestDigests);
  } else if (only === 'prerequisites') {
    // ---------------------------------------------------------------- P: recorded prerequisite wording (focused)
    const P = fx.prerequisites.plan;
    const RA = `article[data-testid="plan-${P}"][data-source="${SOURCE}"]`;
    const READY = `${RA} .ap-tasks[data-readiness="ready"]`;
    const NONE = 'No prerequisites recorded';
    type Entry = { group: string; none: string | null; deps: string[] };
    type Readiness = { groups: Record<string, string | null>; qualifier: boolean; entries: Record<string, Entry>; counts: Record<string, string>; overclaim: boolean } | null;
    /** Readiness facts as painted: group counts, each entry's absent-list wording, the qualifier, server counts. */
    const readinessFacts = async (f: string) => {
      for (const id of ['B', 'O', 'E', 'R', 'W', 'K', 'D', 'S']) await progressUi.expand(f, id);
      const qualifier = '[data-testid="item-R"] [data-term="Needs first"] [data-testid="info-trigger"]';
      await click(f, qualifier);
      const result = await guest<Readiness>(f, `const s=d.querySelector('${READY}'),a=d.querySelector('${RA}');if(!s||!a)return null;
      const count=state=>String(s.querySelectorAll('li[data-state="'+state+'"]').length);
      const entries={};for(const e of s.querySelectorAll('li[data-testid^="item-"]'))if(e.dataset.status!=='done'&&e.dataset.status!=='skipped')entries[e.dataset.testid.slice(5)]={group:e.dataset.state,none:e.querySelector('.ap-ready-none')?.textContent??null,deps:[...e.querySelectorAll('[data-dep]')].map(x=>x.dataset.dep)};
      const c=d.querySelector('[data-testid="surface-header"] ~ [data-testid="counts"],[data-testid="counts"]')?.dataset??{};
      const b=d.querySelector(${javascriptLiteral(qualifier)}),info=d.getElementById(b.getAttribute('aria-controls'));
      return {groups:{ready:count('ready'),waiting:count('waiting'),skipped:count('skipped'),needsYou:count('blocked')},qualifier:b.getAttribute('aria-expanded')==='true'&&info.textContent.includes('Only prerequisites an agent recorded are listed.')&&info.textContent.includes('Others may not be recorded'),entries,counts:{done:c.done,total:c.total,remaining:c.remaining,skipped:c.skipped},overclaim:/needs nothing|no prerequisites\\b(?! recorded)|verified independent/i.test(s.textContent)}`);
      await key('Escape'); return result;
    };
    const expected = {
      groups: { ready: '3', waiting: '2', skipped: '1', needsYou: '1' },
      qualifier: true,
      entries: {
        B: { group: 'blocked', none: NONE, deps: [] }, O: { group: 'ready', none: NONE, deps: [] }, E: { group: 'ready', none: NONE, deps: [] }, R: { group: 'ready', none: null, deps: ['D'] },
        W: { group: 'waiting', none: null, deps: ['O'] }, K: { group: 'waiting', none: null, deps: ['S'] },
      },
      counts: { done: '1', total: '7', remaining: '6', skipped: '1' },
      overclaim: false,
    };
    const sameReadiness = (r: Readiness) => !!r && same(r.groups, expected.groups) && r.qualifier && !r.overclaim && same(r.counts, expected.counts)
      && Object.keys(expected.entries).length === Object.keys(r.entries).length && Object.entries(expected.entries).every(([id, e]) => same(r.entries[id], e));
    /** Rail: the SDK picker, by real pointer and keys, when the session lists several plans. */
    const railPick = async (title: string) => {
      await click('panel', '[data-testid="plan-selector"] button');
      await wait('panel', `!!d.querySelector('[role="listbox"]')`, 'rail plan listbox');
      const idx = await guest<number>('panel', `return [...d.querySelectorAll('[role="listbox"] [role="option"]')].findIndex(o=>o.textContent.includes(${javascriptLiteral(title)}))`);
      if (idx < 0) throw new Error(`no rail option "${title}"`);
      await key('Home'); await key('ArrowDown', idx); await key('Enter');
    };

    // B1 — rail task detail at 280 px.
    await show(['panel'], 280);
    await progressUi.list('panel');
    await wait('panel', `!!d.querySelector('article.ap-plan')`, 'rail plan');
    if (!(await guest<boolean>('panel', `return !!d.querySelector('${RA}')`))) await railPick(PREREQ_TITLE);
    await progressUi.list('panel');
    await wait('panel', `!!d.querySelector('${READY}')`, 'rail readiness ready');
    const rail = await readinessFacts('panel');
    check('P:B1:rail-absent-list-wording', sameReadiness(rail), ['Rail: O, E (omitted and []) and B each say “No prerequisites recorded”; recorded-only qualifier shown; Ready 3, Waiting 2 (incl. skipped 1), Needs you 1; 1/7 done, 6 remaining, 1 skipped'], rail);
    await shot('panel', 'rail-recorded-empty', READY);

    // B2 — page Progress detail at 1100 px; keyboard prerequisite navigation.
    await show(['page'], 1100);
    await select('page', P, 'progress');
    await wait('page', `!!d.querySelector('[data-testid="plan-detail"] ${READY}')`, 'page readiness ready');
    const pageFacts = await readinessFacts('page');
    check('P:B2:page-matches-rail', sameReadiness(pageFacts) && same(pageFacts, rail), ['Page Progress shows the same prerequisite descriptions, groups and counts as the rail'], pageFacts);
    const rows = await guest<{ unique: boolean; expanded: boolean }>('page', `const rows=[...d.querySelectorAll('${RA} li[data-testid^="item-"]')],ids=rows.map(n=>n.dataset.testid);return {unique:ids.length===8&&new Set(ids).size===8&&d.querySelectorAll('${RA} ul.ap-items').length===1,expanded:rows.every(r=>r.querySelector('details').open)&&rows.some(r=>r.querySelector('.ap-ready-dep,.ap-ready-none'))}`);
    check('P:B2:canonical-prerequisite-home', rows.unique && rows.expanded, ['One canonical row per task, prerequisite facts in its expansion, no duplicate readiness list'], rows);
    await shot('page', 'page-recorded-empty', `[data-testid="plan-detail"] ${READY}`);
    const link = `${RA} li[data-testid="item-R"] .ap-ready-dep[data-dep="D"] button`;
    const linkName = await guest<string | null>('page', `const b=d.querySelector('${link}');b?.focus();return b?.getAttribute('aria-label')??null`);
    await key('Enter');
    await wait('page', `d.activeElement?.dataset?.testid==='item-D'`, 'canonical D focused');
    check('P:B2:keyboard-prerequisite-link', linkName === 'Show prerequisite: Prepare inputs', ['Enter on “Show prerequisite: Prepare inputs” reveals and focuses canonical item D'], linkName);
    check('P:B2:visible-prerequisite-has-no-reveal-note', await focusNotice() === '');
    await onlyUnfinished();
    await wait('page', `d.querySelector('[data-testid="item-D"]')?.hidden===true`, 'prerequisite hidden by filter');
    await click('page', link);
    await wait('page', `d.activeElement?.dataset?.testid==='item-D'`, 'hidden prerequisite revealed and focused');
    const prerequisiteNotice = await focusNotice();
    check('P:B2:hidden-prerequisite-keeps-filter-clear-note', prerequisiteNotice === 'Showing all tasks so this task is visible.', undefined, prerequisiteNotice);
    await show(['status'], 360);
    await wait('status', `!!d.querySelector('section.ap-status-plan')`, 'Work Status painted a plan');
    const status = await guest<{ readiness: boolean; prerequisite: boolean }>('status', `return {readiness:!!d.querySelector('.ap-tasks'),prerequisite:/Recorded prerequisites:|No prerequisites recorded/.test(d.body.textContent)}`);
    check('P:B2:work-status-unchanged', !status.readiness && !status.prerequisite, ['Work Status has no readiness section or prerequisite copy'], status);

    // B3 — History change endpoints.
    await show(['page'], 1100);
    await view('page', 'history');
    await settled('page', P);
    check('P:B3:initial', (await digestState('page', P))?.state === 'initial' && (await digestState('page', P))?.to === String(prereqStart));
    await click('page', H(P, 'digest-mark-reviewed'));
    await wait('page', `d.querySelector('${D(P)}')?.dataset.review==='saved'`, 'initial revision reviewed');
    const endRev = fx.prerequisites.endpoints();
    await wait('page', `!!d.querySelector('${H(P, 'digest-newer')}')`, 'endpoint revision offered', 8000);
    await click('page', H(P, 'digest-refresh'));
    await wait('page', `d.querySelector('${D(P)}')?.dataset.to==='${endRev}'`, 'digest at endpoint revision');
    const entry = (id: string) => `${H(P, `digest-entry-${id}`)}`;
    const refText = (id: string, revision: number) => text('page', `${H(P, `digest-history-${id}-${revision}`)} > p`);
    // Expand O by pointer, R by Enter, W by Space.
    await click('page', `${entry('O')} > summary`);
    await guest('page', `d.querySelector('${entry('R')} > summary').focus();return true`); await key('Enter');
    await guest('page', `d.querySelector('${entry('W')} > summary').focus();return true`); await key(' ');
    const opened = await guest<boolean[]>('page', `return ['O','R','W'].map(id=>!!d.querySelector('${D(P)} [data-testid="digest-entry-'+id+'"]')?.open)`);
    check('P:B3:disclosures-operable', same(opened, [true, true, true]), ['Recorded changes opened by click, Enter and Space'], opened);
    const endpoints = { O: await refText('O', endRev), R: await refText('R', endRev), W: await refText('W', endRev) };
    check('P:B3:endpoint-sentences', same(endpoints, {
      O: 'Revised. Before: No prerequisites recorded. After: Recorded prerequisites: D.',
      R: 'Revised. Before: Recorded prerequisites: D. After: No prerequisites recorded.',
      W: 'Revised. Before: Recorded prerequisites: O. After: Recorded prerequisites: D.',
    }), [`Revision ${endRev}: omitted → [D], [D] → [], [O] → [D] each read as two recorded endpoints`], endpoints);
    const ev3 = await guest<Record<string, string>>('page', `const o={};for(const n of d.querySelectorAll('${H(P, 'digest-summary')} li[data-facet]'))o[n.dataset.facet]=n.textContent;return o`);
    const quiet = await guest<{ e: boolean; done?: string; total?: string }>('page', `const c=d.querySelector('${H(P, 'digest-counts')}');return {e:!!d.querySelector('${H(P, 'digest-task-E')}'),done:c?.dataset.done,total:c?.dataset.total}`);
    check('P:B3:facts-match-writes', same(ev3, { revised: 'Revised: 3' }) && !quiet.e && quiet.done === '1' && quiet.total === '7', ['Three revised tasks only; E (still []) has no row; counts stay 1/7'], { ev3, quiet });
    await shot('page', 'history-endpoints', D(P));

    // B4 — additions and removals carry their one recorded side.
    const { added, removed } = fx.prerequisites.addAndRemove();
    await wait('page', `!!d.querySelector('${H(P, 'digest-newer')}')`, 'added/removed revisions offered', 8000);
    await click('page', H(P, 'digest-refresh'));
    await wait('page', `d.querySelector('${D(P)}')?.dataset.to==='${removed}'`, 'digest at removal revision');
    await click('page', `${entry('N0')} > summary`);
    await click('page', `${entry('N1')} > summary`);
    const sides = { N0added: await refText('N0', added), N0removed: await refText('N0', removed), N1added: await refText('N1', added), N1removed: await refText('N1', removed) };
    check('P:B4:recorded-side-sentences', same(sides, {
      N0added: 'Added. Recorded as “Check packaging” (Pending). No prerequisites recorded.',
      N0removed: 'Removed. Last recorded as “Check packaging” (Pending). No prerequisites recorded.',
      N1added: `Added. Recorded as “${PREREQ_LONG}” (Pending). Recorded prerequisites: D.`,
      N1removed: `Removed. Last recorded as “${PREREQ_LONG}” (Pending). Recorded prerequisites: D.`,
    }), ['Added and removed tasks: empty side says “No prerequisites recorded.”, listed side “Recorded prerequisites: D.”'], sides);
    const historical = await guest<{ grouped: boolean; links: boolean }>('page', `const g=d.querySelector('${H(P, 'digest-group-removed')}');return {grouped:!!g?.querySelector('[data-testid="digest-task-N0"]')&&!!g?.querySelector('[data-testid="digest-task-N1"]'),links:!!d.querySelector('${H(P, 'digest-view-N0')}')||!!d.querySelector('${H(P, 'digest-view-N1')}')}`);
    const ev4 = await guest<Record<string, string>>('page', `const o={};for(const n of d.querySelectorAll('${H(P, 'digest-summary')} li[data-facet]'))o[n.dataset.facet]=n.textContent;return o`);
    check('P:B4:historical-rows', historical.grouped && !historical.links && same(ev4, { added: 'Added: 2', removed: 'Removed: 2', revised: 'Revised: 3' }), ['N0/N1 under Removed tasks with no current-task link; transitions match the fixture writes'], { historical, ev4 });
    await shot('page', 'history-added-removed', H(P, 'digest-group-removed'));

    // B5 — 360 px dark: wrapping, literal text, keyboard disclosure.
    await theme('dark');
    await show(['page'], 360);
    await settled('page', P);
    if (!(await guest<boolean>('page', `return !!d.querySelector('${entry('O')}')?.open`))) await click('page', `${entry('O')} > summary`);
    // Start N1 closed whatever the repaint kept, then open it by keyboard.
    await guest('page', `const e=d.querySelector('${entry('N1')}');e.open=false;e.querySelector('summary').focus();return true`); await key('Enter');
    const narrowState = await guest<{ open: boolean; focus: boolean; title: string; titleChildren: number; refChildren: number; visible: boolean }>('page', `const e=d.querySelector('${entry('N1')}'),t=d.querySelector('${H(P, 'digest-task-N1')} .ap-digest-title'),p=d.querySelector('${H(P, `digest-history-N1-${added}`)} > p'),o=d.querySelector('${H(P, `digest-history-O-${endRev}`)} > p'),cw=d.documentElement.clientWidth;
      const inside=n=>{const r=n.getBoundingClientRect();return r.width>0&&r.left>=0&&r.right<=cw};
      return {open:e.open,focus:d.activeElement===e.querySelector('summary'),title:t.textContent,titleChildren:t.children.length,refChildren:p.children.length,visible:inside(p)&&inside(o)}`);
    const narrow = await noOverflow('page');
    check('P:B5:narrow-dark-literal-and-wrapping', narrow.ok && narrowState.open && narrowState.focus && narrowState.title === PREREQ_LONG && narrowState.titleChildren === 0 && narrowState.refChildren === 0 && narrowState.visible, ['360 px dark: literal “<b>not markup</b>” stays text; endpoint and recorded-side sentences wrap inside the width; Enter opens the focused disclosure'], { narrow, narrowState });
    await shot('page', 'history-narrow-dark', D(P));
    await theme('light');
  } else {
    // ------------------------------------------------------------------ V6: History closed
    await show(['page', 'panel', 'status'], 1100);
    await wait('page', `!!d.querySelector('${row('P-digest')}')`);
    await select('page', 'P-digest', 'progress');
    const closed0 = await counts();
    await polls('page', 2);
    fx.advance('P-gap', 'T1');
    await polls('page', 1);
    const closed1 = await counts();
    const closedDigest = sumOf(closed1.digest) - sumOf(closed0.digest);
    // More's New History dot may read a saved review point; it must not read
    // the digest or write a checkpoint until the reader explicitly marks one.
    requestResults.push({ interaction: 'history-closed: List plus unscoped panel/status across 3 polls and a new revision', counts: { digestRequests: closedDigest, deviceWrites: closed1.deviceSet - closed0.deviceSet, deviceKeyReads: closed1.deviceKeys - closed0.deviceKeys, panelStatusDigestRequests: (closed1.digest.panel ?? 0) + (closed1.digest.status ?? 0) }, expectation: 'zero digest requests and writes; checkpoint reads allowed for the More history dot', pass: closedDigest === 0 && closed1.deviceSet === 0 });
    check('V6:history-closed-no-digest-or-checkpoint-write', requestResults.at(-1)!.pass, undefined, requestResults.at(-1));

    // ------------------------------------------------------------------ S1 initial view + Enter
    const before1 = fx.state('P-digest');
    await view('page', 'history');
    await settled('page', 'P-digest');
    const s1 = await digestState('page', 'P-digest');
    const cov1 = await text('page', H('P-digest', 'digest-coverage'));
    check('S1:initial-not-zero', s1?.state === 'initial' && s1.after === undefined && cov1.includes('Mark reviewed to compare future changes with this plan.') && !/No summarized|0 changes|nothing changed/i.test(await text('page', D('P-digest'))), ['Initial view explains how to start comparing; no invented interval or zero-change claim'], { s1, cov1 });
    check('S1:no-write-before-activation', (await counts()).deviceSet === 0 && (await deviceKeys()).length === 0, ['Mounting the digest wrote nothing']);
    await shot('page', 'initial-view', history);
    const scope1 = await guest<{ title: string | null; described: string; hidden: boolean; note: boolean }>('page', `const b=d.querySelector('${H('P-digest', 'digest-mark-reviewed')}'),ids=(b.getAttribute('aria-describedby')||'').split(' ').filter(Boolean),t=d.getElementById('ap-digest-review-scope');return {title:b.getAttribute('title'),described:ids.map(i=>d.getElementById(i)?.textContent??'').join(' '),hidden:!!t&&t.hidden,note:!!d.querySelector('${H('P-digest', 'digest-review-note')}')}`);
    check('S1:mark-reviewed-scope-on-control', /^Marks revision \d+ reviewed in this browser profile and account only\. Nothing in the plan changes\.$/.test(scope1.title ?? '') && scope1.described === scope1.title && scope1.hidden && !scope1.note, ['Scope statement is the control tooltip and accessible description (hidden span, aria-describedby kept); no separate visible note in the initial state'], scope1);
    // Keyboard: Tab from the History heading to Mark reviewed, then Enter.
    await guest('page', `d.querySelector('${historyHeading}').focus();return true`);
    let tabs = 0;
    while (tabs < 40 && !(await guest<boolean>('page', `return d.activeElement?.dataset?.testid==='digest-mark-reviewed'`))) { await key('Tab'); tabs++; }
    const focus1 = await guest<{ id: string; outline: string; visible: boolean }>('page', `const a=d.activeElement,s=getComputedStyle(a);return {id:a?.dataset?.testid,outline:s.outlineStyle+' '+s.outlineWidth,visible:a.matches(':focus-visible')}`);
    check('S1:mark-reviewed-reached-by-tab', focus1.id === 'digest-mark-reviewed' && focus1.visible && !focus1.outline.startsWith('none'), [`Reached with ${tabs} Tab presses; visible focus outline`], focus1);
    const pre1 = await counts();
    await key('Enter');
    await wait('page', `d.querySelector('${D('P-digest')}')?.dataset.review==='saved'`, 'Enter saved review');
    const post1 = await counts();
    const keys1 = await deviceKeys();
    const values1 = await deviceValues();
    check('S1:enter-acknowledges-displayed-target', keys1.length === 1 && /^rv1\.[0-9a-f]{64}\.1$/.test(keys1[0]) && same(Object.keys(values1[0]).sort(), ['id', 'revision', 'v']) && values1[0].revision === 1, ['One revision-addressed device key for revision 1; value = version, identity, revision'], { keys1, values1 });
    check('S1:no-task-content-persisted', !/Verify checksums|Draft release|Release digest example|Release work/.test(JSON.stringify(values1)), ['No titles or digest text in device storage']);
    check('S1:never-instance-storage', post1.instanceSet === 0, ['Instance storage receives no checkpoint']);
    check('S1:service-and-source-unchanged', unchanged(fx.state('P-digest'), before1), ['Reads and review left revision, rows, schema and the source document unchanged']);
    const preflight1 = { digest: sumOf(post1.digest) - sumOf(pre1.digest), detail: (post1.detail.page ?? 0) - (pre1.detail.page ?? 0), cursorless: await evaluate<boolean>(`qa.requests.filter(r=>r.path==='/v1/plan').every(r=>!r.query?.cursor)`) };
    requestResults.push({ interaction: 'mark-reviewed (Enter): review preflight', counts: preflight1, expectation: 'exactly one first-page /v1/plan read, no digest request', pass: preflight1.digest === 0 && preflight1.detail === 1 && preflight1.cursorless });
    check('V6:preflight-one-bounded-read', requestResults.at(-1)!.pass, undefined, preflight1);
    await wait('page', `/^Marked reviewed through revision 1\\./.test(d.querySelector('[data-testid="digest-announcer"]')?.textContent??'')`, 'outcome announced');
    const status1 = await guest<{ role: string | null; live: string | null; atomic: string | null; outside: boolean; visible: string; focus: string; disabled: string | null }>('page', `const s=d.querySelector('[data-testid="digest-announcer"]'),b=d.querySelector('${H('P-digest', 'digest-mark-reviewed')}');return {role:s.getAttribute('role'),live:s.getAttribute('aria-live'),atomic:s.getAttribute('aria-atomic'),outside:!d.getElementById('root').contains(s),visible:d.querySelector('${H('P-digest', 'digest-status')}').textContent,focus:d.activeElement?.dataset?.testid,disabled:b.getAttribute('aria-disabled')}`);
    check('S1:polite-outcome-and-stable-focus', status1.role === 'status' && status1.live === 'polite' && status1.atomic === 'true' && status1.outside && /^Marked reviewed through revision 1\./.test(status1.visible) && status1.focus === 'digest-mark-reviewed' && status1.disabled === 'true', ['One persistent polite region (outside the repainted root) announces the explicit outcome; focus stays on the now-unavailable control'], status1);

    // ------------------------------------------------------------------ S2 since reviewed
    fx.v1();
    // The pinned target is the listed revision: wait for the existing poll to list revision 6.
    await view('page', 'progress');
    await wait('page', `d.querySelector('[data-testid="plan-detail"] article[data-testid="plan-P-digest"]')?.dataset.revision==='6'`, 'list at revision 6', 8000);
    await view('page', 'history'); await settled('page', 'P-digest');
    const s2 = await digestState('page', 'P-digest');
    const ev = await guest<Record<string, string>>('page', `const o={};for(const n of d.querySelectorAll('${H('P-digest', 'digest-summary')} li[data-facet]'))o[n.dataset.facet]=n.textContent;return o`);
    check('S2:comparison-1-to-6', s2?.state === 'comparison' && s2.after === '1' && s2.to === '6', undefined, s2);
    check('S2:transient-blocker-kept', same(ev, { completed: 'Completed: 1', blocked: 'Reported blocked: 1', unblocked: 'No longer reported blocked: 1', added: 'Added: 1' }), ['Blocker reported and cleared between visits; one completion; one task added; repeated same-status report and replay added nothing'], ev);
    const rowB = await text('page', H('P-digest', 'digest-task-B'));
    check('S2:grouped-row-facets', /Verify checksums/.test(rowB) && /Completed · Reported blocked · No longer reported blocked/.test(rowB) && await guest<boolean>('page', `return !!d.querySelector('${H('P-digest', 'digest-group-blockers')} [data-testid="digest-task-B"]')&&!!d.querySelector('${H('P-digest', 'digest-group-added')} [data-testid="digest-task-D"]')`), ['B grouped under Blockers with all facets as text; D under Added'], rowB);
    const scope2 = await text('page', H('P-digest', 'digest-counts'));
    check('S2:scope-explained-independently', scope2.includes('1/2 done (50%) → 2/3 done (67%)') && scope2.includes('Scope: 1 counted task added.') && scope2.includes('Completion: 1 existing task now done.') && scope2.includes('not completions'), ['Denominator change explained apart from completion'], scope2);
    await shot('page', 'since-reviewed', D('P-digest'));
    await shot('page', 'scope-change', H('P-digest', 'digest-counts'));
    // V6: unchanged polls while one digest is open.
    await guest('page', `w.__announced=0;new w.MutationObserver(()=>w.__announced++).observe(d.querySelector('[data-testid="digest-announcer"]'),{childList:true,characterData:true,subtree:true});return true`);
    const open0 = await counts();
    await polls('page', 2);
    const open1 = await counts();
    const chatter = await guest<number>('page', 'return w.__announced');
    requestResults.push({ interaction: 'digest open: 2 unchanged list polls', counts: { digestRequests: sumOf(open1.digest) - sumOf(open0.digest), deviceWrites: open1.deviceSet - open0.deviceSet, announcements: chatter }, expectation: 'zero additional digest scans, writes or announcements', pass: sumOf(open1.digest) === sumOf(open0.digest) && open1.deviceSet === open0.deviceSet && chatter === 0 });
    check('V6:unchanged-polls-no-rescan', requestResults.at(-1)!.pass, undefined, requestResults.at(-1));
    // Identical replay (no revision) plus a same-status report with a fresh operation (new revision, no event).
    fx.replay(); fx.status('P-digest', 'B', 'done');
    await wait('page', `!!d.querySelector('${H('P-digest', 'digest-newer')}')`, 'newer changes offered', 8000);
    const newer = await counts();
    requestResults.push({ interaction: 'new accepted revision observed by a poll', counts: { digestRequests: sumOf(newer.digest) - sumOf(open1.digest), deviceWrites: newer.deviceSet - open1.deviceSet }, expectation: 'Refresh affordance only: zero digest requests, zero writes', pass: sumOf(newer.digest) === sumOf(open1.digest) && newer.deviceSet === open1.deviceSet });
    check('V6:new-revision-refresh-affordance-only', requestResults.at(-1)!.pass && (await digestState('page', 'P-digest'))?.to === '6', ['Pinned text unchanged under the reader; no acknowledgement'], requestResults.at(-1));
    // Finish the list poll and the shell's New History dot lookup, and put
    // focus in the guest before measuring the explicit digest refresh. Focus
    // return and sibling frames may independently read their checkpoints.
    await guest('page', `d.querySelector('${H('P-digest', 'digest-refresh')}').focus();return true`);
    await frames2();
    await flightDone();
    const pageKeyReads = () => evaluate<number>(`qa.storageLog.filter(r=>r.frame==='page'&&r.scope==='device'&&r.op==='keys').length`);
    const refreshKeysBefore = await pageKeyReads();
    await key('Enter');
    await wait('page', `(()=>{const n=d.querySelector('${D('P-digest')}');return n?.dataset.to==='7'})()`, 'refreshed to 7');
    await flightDone();
    const refreshed = await counts();
    const refreshReads = (await pageKeyReads()) - refreshKeysBefore;
    requestResults.push({ interaction: 'one deliberate Refresh digest activation', counts: { digestRequests: sumOf(refreshed.digest) - sumOf(newer.digest), checkpointKeyReads: refreshReads, deviceWrites: refreshed.deviceSet - newer.deviceSet }, expectation: 'one checkpoint read in the active frame + one digest request, no write', pass: sumOf(refreshed.digest) - sumOf(newer.digest) === 1 && refreshReads === 1 && refreshed.deviceSet === newer.deviceSet });
    check('V6:refresh-one-coalesced-sequence', requestResults.at(-1)!.pass, undefined, requestResults.at(-1));
    const ev2 = await guest<Record<string, string>>('page', `const o={};for(const n of d.querySelectorAll('${H('P-digest', 'digest-summary')} li[data-facet]'))o[n.dataset.facet]=n.textContent;return o`);
    check('S2:replay-no-duplicate-events', same(ev2, ev) && fx.revision('P-digest') === 7, ['Replay created no revision; same-status report created a revision with no event'], ev2);
    check('S2:refresh-announced', (await text('page', H('P-digest', 'digest-status'))) === 'Digest refreshed.');

    // ------------------------------------------------------------------ S3 removed task, links, race
    await select('page', 'P-removal');
    await settled('page', 'P-removal');
    await click('page', H('P-removal', 'digest-mark-reviewed'));
    await wait('page', `d.querySelector('${D('P-removal')}')?.dataset.review==='saved'`, 'P-removal reviewed');
    fx.removal();
    await wait('page', `!!d.querySelector('${H('P-removal', 'digest-newer')}')`, 'removal newer offered', 8000);
    await click('page', H('P-removal', 'digest-refresh'));
    await wait('page', `d.querySelector('${D('P-removal')}')?.dataset.to==='4'`, 'removal digest');
    await click('page', `${H('P-removal', 'digest-entry-R3')} > summary`);
    const r3 = await guest<{ open: boolean; text: string; link: boolean; group: boolean }>('page', `const e=d.querySelector('${H('P-removal', 'digest-entry-R3')}'),row=d.querySelector('${H('P-removal', 'digest-task-R3')}');return {open:e.open,text:row.textContent,link:!!row.querySelector('[data-testid^="digest-view-"]'),group:!!d.querySelector('${H('P-removal', 'digest-group-removed')} [data-testid="digest-task-R3"]')}`);
    check('S3:removed-task-historical-detail', r3.open && r3.group && !r3.link && /Update download mirrors/.test(r3.text) && /Removed — last Blocked/.test(r3.text) && /Revision 2 → 3/.test(r3.text) && /Last recorded as “Update download mirrors” \(Blocked\)/.test(r3.text) && !/resolved|solved|completed/i.test(r3.text.replace('Recorded changes', '')), ['Removed task: recorded title/status/revision inline, labelled historical, no live link, never called resolved'], r3);
    await shot('page', 'removed-task', H('P-removal', 'digest-group-removed'));
    // Hide R1 behind the Unfinished filter, then follow its current-task link.
    await view('page', 'progress');
    await onlyUnfinished();
    await wait('page', `d.querySelector('[data-testid="item-R1"]')?.hidden===true`, 'R1 hidden by filter');
    await view('page', 'history');
    await settled('page', 'P-removal');
    const revealRequests = await evaluate<number>('qa.requests.length');
    await guest('page', `w.__viewCurrentClick=false;d.querySelector('${H('P-removal', 'digest-view-R1')}').addEventListener('click',e=>{w.__viewCurrentClick=e.isTrusted},{once:true});return true`);
    await click('page', H('P-removal', 'digest-view-R1'));
    try { await wait('page', `d.activeElement?.dataset?.testid==='item-R1'`, 'canonical row focused'); }
    catch (error) {
      const state = await guest('page', `return {trustedClick:w.__viewCurrentClick,focus:d.activeElement?.dataset.testid??d.activeElement?.tagName,history:!!d.querySelector('${history}'),status:d.querySelector('[data-testid="digest-status"]')?.textContent,list:!!d.querySelector('.ap-tasks[data-complete]')}`);
      const requests = await evaluate(`qa.requests.slice(${revealRequests}).filter(q=>q.frame==='page').map(q=>q.path)`);
      throw Error(`${String(error)}: ${JSON.stringify({ ...state, requests })}`);
    }
    const r1 = await guest<{ list: boolean; all: boolean; visible: boolean; notice: string }>('page', `return {list:!!d.querySelector('.ap-tasks[data-complete]'),all:d.querySelector('[data-testid="list-filter-unfinished"]')?.getAttribute('aria-pressed')==='false',visible:!!d.querySelector('[data-testid="item-R1"]')?.getClientRects().length,notice:d.querySelector('[data-testid="focus-notice"]')?.textContent??''}`);
    check('S3:surviving-link-reveals-canonical-row', r1.list && r1.all && r1.visible && /Current task from History: Archive old builds/.test(r1.notice), ['List view, filters cleared, canonical row visible and focused'], r1);
    check('S3:history-reveal-note-once', r1.notice === 'Showing all tasks so this task is visible. Current task from History: Archive old builds', undefined, r1.notice);
    const setLocale = async (locale: string) => {
      await evaluate(`qa.locale=${javascriptLiteral(locale)};qa.ready('page');true`);
      await wait('page', `d.documentElement.lang===${javascriptLiteral(locale)}`, `page locale ${locale}`);
    };
    for (const [locale, expected] of [
      ['ru', 'Показаны все задачи, чтобы была видна эта задача. Текущая задача из истории: Archive old builds'],
      ['zh-CN', '已显示全部任务，以便查看此任务。 来自历史记录的当前任务：Archive old builds'],
    ]) {
      await setLocale(locale);
      await onlyUnfinished();
      await wait('page', `d.querySelector('[data-testid="item-R1"]')?.hidden===true`, 'R1 hidden by filter');
      await view('page', 'history');
      await settled('page', 'P-removal');
      await click('page', H('P-removal', 'digest-view-R1'));
      await wait('page', `d.activeElement?.dataset?.testid==='item-R1'`, 'canonical R1 focused');
      const notice = await focusNotice();
      check(`S3:history-reveal-note-once:${locale}`, notice === expected, undefined, notice);
    }
    await setLocale('en');
    // Race: R2 is removed after the digest target, while the current-detail read is held.
    await view('page', 'history');
    await settled('page', 'P-removal');
    // The paint that offers the newer digest can already request current detail. Hold the detail read
    // itself (the one that asks for reported durations), not the first-page head poll that races it.
    await evaluate(`qa.holds.push({tag:'race',frame:'page',path:'/v1/plan',plan:'P-removal',has:'reportedDurations',before:true});true`);
    fx.removeSurvivor();
    await wait('page', `!!d.querySelector('${H('P-removal', 'digest-newer')}')`, 'list observed the removal revision', 8000);
    // The timeline above draws the removal as well; the digest stands still from then on.
    await wait('page', `/task removed/.test(d.querySelector('[data-testid="history-updates"]')?.textContent??'')`, 'the removal among the updates');
    await click('page', H('P-removal', 'digest-view-R2'));
    await wait('page', `qa.held.some(h=>h.tag==='race')`, 'current detail read held');
    // That read can be held before the click is painted.
    await wait('page', `/Opening the current task/.test(d.querySelector('${H('P-removal', 'digest-status')}')?.textContent??'')`, 'progress line', 3000).catch(() => null);
    const waiting = await guest<{ tab: string | null; status: string }>('page', `return {tab:d.querySelector('${history}')?'history':null,status:d.querySelector('${H('P-removal', 'digest-status')}')?.textContent??''}`);
    race('S3:link-waits-for-complete-current-detail', waiting.tab === 'history' && /Opening the current task “Rotate signing key”/.test(waiting.status), ['While current detail loads, History stays with a polite progress line'], waiting);
    await evaluate(`qa.release('race')`);
    await wait('page', `/no longer in the current plan/.test(d.querySelector('${H('P-removal', 'digest-status')}')?.textContent??'')`, 'fallback notice', 15_000);
    const raceRemoval = await guest<{ tab: string | null; row: boolean }>('page', `return {tab:d.querySelector('${history}')?'history':null,row:!!d.querySelector('${H('P-removal', 'digest-task-R2')}')}`);
    race('S3:removed-after-target-fallback', raceRemoval.tab === 'history' && raceRemoval.row, ['Task removed after the digest target: polite notice, History and its recorded row kept, no jump'], raceRemoval);

    // ------------------------------------------------------------------ S4 switches, hidden, two windows
    // Plan switch with a held digest reply.
    await evaluate(`qa.holds.push({tag:'plan',frame:'page',path:'/v1/change-digest',plan:'P-digest'});true`);
    await select('page', 'P-digest');
    await wait('page', `qa.held.some(h=>h.tag==='plan')`);
    await select('page', 'P-gap'); await settled('page', 'P-gap');
    await evaluate(`qa.release('plan')`); await flightDone(); await frames2();
    race('S4:plan-switch-held-reply-retired', !(await guest<boolean>('page', `return !!d.querySelector('${D('P-digest')}')||/Verify checksums/.test(d.querySelector('[data-testid="plan-detail"]').textContent)`)), ['Held P-digest reply released after switching to P-gap never paints']);
    // Account switch with a held reply.
    await evaluate(`qa.holds.push({tag:'account',frame:'page',path:'/v1/change-digest',plan:'P-digest'});true`);
    await select('page', 'P-digest');
    await wait('page', `qa.held.some(h=>h.tag==='account')`);
    const keysBeforeSwitch = await deviceKeys();
    await evaluate(`qa.account='account-other';qa.ready('page');true`);
    await wait('page', `!d.querySelector('${history}')&&!d.querySelector('[data-testid="change-digest"]')`, 'selection/UI reset', 10_000);
    await evaluate(`qa.release('account')`); await flightDone(); await frames2();
    race('S4:account-switch-held-reply-retired', !(await guest<boolean>('page', `return !!d.querySelector('[data-testid="change-digest"]')`)) && same(await deviceKeys(), keysBeforeSwitch), ['Held reply from the previous account cannot paint or enable controls']);
    await select('page', 'P-digest'); await settled('page', 'P-digest');
    race('S4:other-account-initial', (await digestState('page', 'P-digest'))?.state === 'initial', ['Another account on the same profile starts initial, never borrowing']);
    await evaluate(`qa.account='account-example';qa.ready('page');true`);
    await wait('page', `!d.querySelector('${history}')&&!d.querySelector('[data-testid="change-digest"]')`, 'selection/UI reset', 10_000);
    // Store switch: same plan ID in another store never borrows the checkpoint.
    await evaluate(`qa.holds.push({tag:'store',frame:'page',path:'/v1/change-digest',plan:'P-digest'});true`);
    await select('page', 'P-digest');
    await wait('page', `qa.held.some(h=>h.tag==='store')`);
    await evaluate(`qa.store=1;true`);
    await wait('page', `!d.querySelector('${history}')&&!d.querySelector('[data-testid="change-digest"]')`, 'selection/UI reset', 10_000);
    await evaluate(`qa.release('store')`); await flightDone();
    await select('page', 'P-digest'); await settled('page', 'P-digest');
    race('S4:store-switch-isolated', (await digestState('page', 'P-digest'))?.state === 'initial' && /Second store/.test(await text('page', row('P-digest'))), ['Same plan ID in another store: initial view, store-1 title in the selected row']);
    await evaluate(`qa.store=0;true`);
    await wait('page', `!d.querySelector('${history}')&&!d.querySelector('[data-testid="change-digest"]')`, 'selection/UI reset', 10_000);
    // Hidden frame: a held refresh released while hidden cannot acknowledge; revalidated on return.
    await select('page', 'P-digest'); await settled('page', 'P-digest');
    const hidKeys = await deviceKeys();
    await evaluate(`qa.holds.push({tag:'hidden',frame:'page',path:'/v1/change-digest',plan:'P-digest'});true`);
    await click('page', H('P-digest', 'digest-refresh'));
    await wait('page', `qa.held.some(h=>h.tag==='hidden')`);
    await setHidden('page', true);
    fx.advance('P-digest', 'D');
    const hidden0 = await counts();
    await evaluate(`qa.release('hidden')`); await flightDone(); await new Promise((r) => setTimeout(r, 3500));
    const hidden1 = await counts();
    race('S4:hidden-no-reads-no-ack', sumOf(hidden1.digest) === sumOf(hidden0.digest) && (hidden1.plans.page ?? 0) === (hidden0.plans.page ?? 0) && same(await deviceKeys(), hidKeys), ['Hidden frame: no polls, no digest reads, no checkpoint write'], { hidden0, hidden1 });
    const detailReads = `qa.requests.filter(r=>r.frame==='page'&&r.path==='/v1/plan'&&r.query?.plan==='P-digest').length`, readBefore = await evaluate<number>(detailReads);
    await setHidden('page', false);
    await wait('page', `d.querySelector('${D('P-digest')}')?.dataset.state==='comparison'`, 'restarted on return');
    await wait('page', `d.querySelector('${D('P-digest')}')?.dataset.to==='8'||!!d.querySelector('${H('P-digest', 'digest-newer')}')`, 'revision 8 pinned or offered', 8000);
    race('S4:visible-return-revalidates', same(await deviceKeys(), hidKeys), ['On return the retired sequence restarts for the listed revision; the newer revision is pinned or offered via Refresh; no acknowledgement']);
    // A review whose preflight is held across hide → show is retired; releasing it writes nothing.
    // The plan itself is read again for revision 8. That read must be over first: it would take the hold meant for the
    // preflight, and its repaint can move the button that is about to be pressed.
    await wait('page', `${detailReads}>${readBefore}`, 'revision 8 read'); await flightDone(); await frames2();
    await wait('page', `d.querySelector('${H('P-digest', 'digest-mark-reviewed')}')?.getAttribute('aria-disabled')!=='true'`, 'review offered');
    await evaluate(`qa.holds.push({tag:'hidden-review',frame:'page',path:'/v1/plan',plan:'P-digest'});true`);
    await click('page', H('P-digest', 'digest-mark-reviewed'));
    await wait('page', `qa.held.some(h=>h.tag==='hidden-review')&&d.querySelector('${D('P-digest')}')?.dataset.review==='pending'`, 'review preflight held');
    await setHidden('page', true);
    await setHidden('page', false);
    await evaluate(`qa.release('hidden-review')`); await flightDone(); await frames2();
    const hiddenReview = await guest<{ review: string | undefined; status: string; mark: string | null }>('page', `return {review:d.querySelector('${D('P-digest')}')?.dataset.review,status:d.querySelector('${H('P-digest', 'digest-status')}')?.textContent??'',mark:d.querySelector('${H('P-digest', 'digest-mark-reviewed')}')?.getAttribute('aria-disabled')}`);
    race('S4:hidden-retires-pending-review', same(await deviceKeys(), hidKeys) && hiddenReview.review === 'idle' && /hidden/.test(hiddenReview.status) && hiddenReview.mark !== 'true', ['Held review preflight released after hide → show dispatched no write; Mark reviewed is available again for a fresh activation'], hiddenReview);
    // Two windows on one profile/account; a third on another profile.
    // Use desktop widths here so each frame exposes its own board rows.
    await show(['page', 'page2', 'page3'], 1100);
    await select('page2', 'P-digest'); await settled('page2', 'P-digest');
    await select('page3', 'P-digest'); await settled('page3', 'P-digest');
    race('S4:other-profile-initial', (await digestState('page3', 'P-digest'))?.state === 'initial', ['A different device namespace remains initial']);
    const pinned = (await digestState('page', 'P-digest'))!.to;
    fx.advance('P-digest', 'D');
    await reenter('page2', 'P-digest');
    const b = await digestState('page2', 'P-digest');
    await click('page2', H('P-digest', 'digest-mark-reviewed'));
    await wait('page2', `d.querySelector('${D('P-digest')}')?.dataset.review==='saved'`);
    await click('page', H('P-digest', 'digest-mark-reviewed'));
    await wait('page', `/Already reviewed through revision ${b!.to}/.test(d.querySelector('${H('P-digest', 'digest-status')}')?.textContent??'')`, 'no rewind');
    const sharedKeys = await deviceKeys();
    race('S4:two-windows-never-rewind', sharedKeys.filter((k) => k.endsWith(`.${pinned}`)).length === 0 && sharedKeys.some((k) => k.endsWith(`.${b!.to}`)), [`Window B acknowledged ${b!.to}; window A (pinned ${pinned}) reports "already reviewed" and writes nothing older`], sharedKeys);
    // Focus return in A shows the newer acknowledgement without rewriting A's text.
    await guest('page', `w.dispatchEvent(new Event('focus'));return true`);
    await wait('page', `!!d.querySelector('${H('P-digest', 'digest-elsewhere')}')`, 'elsewhere notice');
    race('S4:focus-return-converges-without-rewrite', (await digestState('page', 'P-digest'))?.to === pinned, ['Focus return marks the other acknowledgement and offers Refresh; displayed interval unchanged']);
    await reenter('page', 'P-digest');
    const a2 = await digestState('page', 'P-digest');
    race('S4:reopen-reads-newest-shared-baseline', a2?.after === b!.to && a2?.state === 'comparison', ['Reopening History in window A compares from window B’s acknowledgement'], a2);
    await reenter('page3', 'P-digest');
    race('S4:other-profile-still-initial', (await digestState('page3', 'P-digest'))?.state === 'initial');
    await shotUnion(['page', 'page2', 'page3'], 'shared-checkpoint', '[data-testid="plan-detail"]');

    // ------------------------------------------------------------------ S5 gap/cap, unsupported, older service
    await show(['page'], 1100);
    await select('page', 'P-gap'); await settled('page', 'P-gap');
    if ((await digestState('page', 'P-gap'))?.review !== 'saved') { await click('page', H('P-gap', 'digest-mark-reviewed')); await wait('page', `d.querySelector('${D('P-gap')}')?.dataset.review==='saved'`); }
    const missing = fx.gap(5);
    await wait('page', `!!d.querySelector('${H('P-gap', 'digest-newer')}')`, 'gap newer offered', 8000);
    await click('page', H('P-gap', 'digest-refresh'));
    await wait('page', `d.querySelector('${H('P-gap', 'digest-coverage')}')?.dataset.complete==='false'`, 'partial');
    const gapCov = await guest<{ reasons: string; text: string; note: string }>('page', `return {reasons:d.querySelector('${H('P-gap', 'digest-coverage')}').dataset.reasons,text:d.querySelector('${H('P-gap', 'digest-coverage')}').textContent,note:d.querySelector('${H('P-gap', 'digest-review-note')}').textContent}`);
    check('S5:gap-qualified', /missing-snapshot/.test(gapCov.reasons) && gapCov.text.includes('Some earlier changes couldn’t be compared.') && /won’t be recovered/.test(gapCov.note), [`Revision ${missing} removed: only the proven suffix is summarized; totals still compared`], gapCov);
    await shot('page', 'partial-history', D('P-gap'));
    await click('page', H('P-gap', 'digest-mark-reviewed'));
    await wait('page', `d.querySelector('${D('P-gap')}')?.dataset.review==='saved'`, 'partial reviewed explicitly');
    fx.many(140);
    const capTarget = fx.revision('P-gap');
    await wait('page', `d.querySelector('${row('P-gap')}')?.dataset.revision==='${capTarget}'&&!!d.querySelector('${H('P-gap', 'digest-newer')}')`, 'cap newer offered', 8000);
    // This plan has no working IDs at the capped revision. Its blocked and not-started counts
    // reach the bar's label only when current detail finishes loading; wait for that paint
    // before click() measures the Refresh button.
    await wait('page', `/not started|blocked/.test(d.querySelector('[data-testid="plan-detail"] [data-testid="plan-progress"] [data-testid="progress-bar"]')?.getAttribute('aria-label') ?? '')`, 'current plan detail before capped refresh');
    await click('page', H('P-gap', 'digest-refresh'));
    await wait('page', `d.querySelector('${D('P-gap')}')?.dataset.to==='${capTarget}'`, 'digest at capped target', 15_000);
    const cap = await guest<{ complete?: string; reasons?: string; text: string }>('page', `const n=d.querySelector('${H('P-gap', 'digest-coverage')}');return {complete:n?.dataset.complete,reasons:n?.dataset.reasons,text:n?.textContent??''}`);
    check('S5:cap-qualified', cap.complete === 'false' && !!cap.reasons?.includes('revision-bound') && cap.text.includes('Some earlier changes couldn’t be compared.'), ['The revision cap is qualified, not presented as zero changes'], cap);
    // Rejected write: failure is announced, never success; prior baseline kept.
    const rejectKeys = await deviceKeys();
    await evaluate(`qa.storageFaults.push({frame:'page',op:'set',code:'DENIED',once:true});true`);
    await click('page', H('P-gap', 'digest-mark-reviewed'));
    await wait('page', `d.querySelector('${D('P-gap')}')?.dataset.review==='failed'`, 'write rejected');
    const rejected = await text('page', H('P-gap', 'digest-status'));
    check('S5:rejected-write-not-success', /refused/.test(rejected) && !/Marked reviewed/.test(rejected) && same(await deviceKeys(), rejectKeys), ['Rejected write: failure announced, previous review point unchanged'], rejected);
    // Unsupported device storage.
    const unsupported0 = await counts();
    await evaluate(`qa.deviceStorage=false;qa.ready('page');true`);
    await reenter('page', 'P-gap');
    const un = await digestState('page', 'P-gap');
    const unsupported1 = await counts();
    check('S5:unsupported-storage-unavailable', un?.state === 'unavailable' && un.reason === 'checkpoint-unsupported' && !(await guest<boolean>('page', `return !!d.querySelector('${H('P-gap', 'digest-mark-reviewed')}')`)) && unsupported1.deviceKeys === unsupported0.deviceKeys && unsupported1.instanceSet === 0, ['No device feature: unavailable (not initial), no Mark reviewed, no storage of any scope'], un);
    await shot('page', 'checkpoint-unavailable', D('P-gap'));
    await evaluate(`qa.deviceStorage=true;qa.ready('page');true`);
    // Older service without the capability.
    await evaluate(`qa.stripDigests=true;true`);
    await polls('page', 1);
    const old0 = await counts();
    await reenter('page', 'P-gap');
    const old = await digestState('page', 'P-gap');
    check('S5:older-service-unavailable', old?.state === 'unavailable' && old.reason === 'service' && sumOf((await counts()).digest) === sumOf(old0.digest), ['No planChangeDigests capability: unavailable, zero digest requests'], old);
    await evaluate(`qa.stripDigests=false;true`);
    await polls('page', 1);

    // ------------------------------------------------------------------ S6 archive, restore, delete
    await select('page', 'P-release'); await settled('page', 'P-release');
    await click('page', H('P-release', 'digest-mark-reviewed'));
    await wait('page', `d.querySelector('${D('P-release')}')?.dataset.review==='saved'`);
    const releaseRev = String(fx.revision('P-release'));
    await cleanup('page', 'cleanup-archive');
    await wait('page', `!!d.querySelector('[data-testid="cleanup-notice"]')&&!d.querySelector('${row('P-release')}')`, 'archived');
    await boardInput({ guest, wait, click }).openFilters();
    await click('page', '[data-testid="cleanup-archived"] button');
    await select('page', 'P-release'); await settled('page', 'P-release');
    const arch = await digestState('page', 'P-release');
    check('S6:archived-history-inspectable', arch?.state === 'comparison' && arch.after === releaseRev && (await text('page', H('P-release', 'digest-coverage'))).includes('No changes since your last review.'), ['Archived plan keeps its shared baseline; cleanup changed, progress did not'], arch);
    await shot('page', 'archived-history', '[data-testid="plan-detail"]');
    await cleanup('page', 'cleanup-restore');
    await wait('page', `!d.querySelector('${row('P-release')}')`, 'restored');
    await boardInput({ guest, wait, click }).openFilters();
    await click('page', '[data-testid="cleanup-visible"] button');
    await select('page', 'P-release'); await settled('page', 'P-release');
    check('S6:restored-same-baseline', (await digestState('page', 'P-release'))?.after === releaseRev);
    const relKeys = (await deviceKeys()).length;
    await evaluate(`qa.holds.push({tag:'delete',frame:'page',path:'/v1/change-digest',plan:'P-release'});true`);
    await click('page', H('P-release', 'digest-refresh'));
    await wait('page', `qa.held.some(h=>h.tag==='delete')`);
    await cleanup('page', 'cleanup-delete');
    await wait('page', `!!d.querySelector('[data-testid="cleanup-confirm-delete"] button')`);
    await click('page', '[data-testid="cleanup-confirm-delete"] button');
    await wait('page', `!!d.querySelector('[data-testid="cleanup-notice"]')&&!d.querySelector('${row('P-release')}')`, 'deleted', 15_000);
    await evaluate(`qa.release('delete')`); await flightDone(); await frames2();
    const del = await guest<{ digest: boolean; text: boolean; other: string | null }>('page', `return {digest:!!d.querySelector('${D('P-release')}'),text:/Finished release example|Tag release/.test(d.body.textContent),other:d.querySelector('[data-testid="change-digest"]')?.closest('article')?.dataset.testid??null}`);
    check('S6:deleted-held-reply-cannot-resurrect', !del.digest && !del.text && !fx.exists('P-release') && del.other !== 'plan-P-release', ['Held pre-delete reply released after deletion paints nothing; the board shows another plan’s own History'], del);
    await wait('page', `qa.deviceKeys('profile-1').length===${relKeys - 1}`, 'deleted plan markers forgotten');
    check('S6:delete-forgets-markers', true, ['Authoritative delete removed this plan’s device markers only']);
    await shot('page', 'deleted-plan', 'main');

    // ------------------------------------------------------------------ S7 reflow, narrow, motion, panel/status
    await theme('dark');
    await show(['page'], 1100);
    await select('page', 'P-removal'); await settled('page', 'P-removal');
    await show(['page'], 360);
    await click('page', `${H('P-removal', 'digest-entry-R3')} > summary`);
    const narrow = await noOverflow('page');
    const reach = await guest<boolean>('page', `const cw=d.documentElement.clientWidth;return ['digest-mark-reviewed','digest-refresh','digest-view-R1'].every(id=>{const n=d.querySelector('${D('P-removal')} [data-testid="'+id+'"]');const r=n.getBoundingClientRect();return r.left>=0&&r.right<=cw&&r.width>0})`);
    check('S7:360-no-overflow-actions-reachable', narrow.ok && reach, ['360px (dark): no horizontal overflow; Mark reviewed, Refresh and task links fully reachable'], narrow);
    await shot('page', 'narrow-history', D('P-removal'));
    await theme('light');
    await c.send('Emulation.setDeviceMetricsOverride', { width: 640, height: 1100, deviceScaleFactor: 2, mobile: false });
    await show(['page'], 550);
    await reenter('page', 'P-removal');
    const reflow = await noOverflow('page');
    // Keyboard reachability at 200%: Tab to Refresh digest and activate it with Space.
    await guest('page', `d.querySelector('${historyHeading}').focus();return true`);
    let t2 = 0;
    while (t2 < 60 && !(await guest<boolean>('page', `return d.activeElement?.dataset?.testid==='digest-refresh'`))) { await key('Tab'); t2++; }
    const before7 = await counts();
    await key(' ');
    await wait('page', `d.querySelector('${H('P-removal', 'digest-status')}')?.textContent==='Digest refreshed.'`, 'keyboard refresh at 200%');
    check('S7:200-percent-reflow', reflow.ok && sumOf((await counts()).digest) - sumOf(before7.digest) === 1, ['200% reflow (half CSS width at device scale 2): no overflow; Refresh reached by Tab and activated by Space'], reflow);
    const motion = await guest<{ animations: number; transitions: string[] }>('page', `const s=d.querySelector('[data-testid="change-digest"]');return {animations:s.getAnimations({subtree:true}).length,transitions:[...s.querySelectorAll('*')].map(n=>getComputedStyle(n).transitionDuration).filter(t=>t!=='0s').slice(0,3)}`);
    check('S7:no-digest-animation-reduced-motion', motion.animations === 0 && motion.transitions.length === 0, ['No digest animation or transition under reduced motion; nothing hidden by motion'], motion);
    const colourOnly = await guest<boolean>('page', `return [...d.querySelectorAll('[data-testid^="digest-task-"]')].every(r=>r.querySelector('.ap-digest-facets')?.textContent.trim().length>0)`);
    check('S7:classification-not-colour-only', colourOnly, ['Every changed task states its classification in text']);
    await shot('page', 'reflow-history', D('P-removal'));
    await c.send('Emulation.clearDeviceMetricsOverride');
    await show(['panel', 'status'], 360);
    // Language, planning tools, quiet plans and incomplete counts use their own device
    // records. Do not count those as checkpoint reads on either surface.
    const otherDeviceRecords = javascriptLiteral([DEVICE_VIEW_KEY, QUIET_VIEW_RECORD, LANGUAGE_KEY, ...PLANNING_TOOLS.map(toolRecord)]);
    const surfaces = await evaluate<{ panel: boolean; status: boolean; requests: number; storage: number }>(`({panel:!!frame('panel').contentDocument.querySelector('[data-testid="change-digest"]'),status:!!frame('status').contentDocument.querySelector('[data-testid="change-digest"]'),requests:qa.requests.filter(r=>r.path==='/v1/change-digest'&&(r.frame==='panel'||r.frame==='status')).length,storage:qa.storageLog.filter(l=>l.scope==='device'&&(l.frame==='panel'||l.frame==='status')&&!${otherDeviceRecords}.includes(l.key)).length})`);
    check('S7:unscoped-panel-status-inert', !surfaces.panel && !surfaces.status && surfaces.requests === 0 && surfaces.storage === 0, ['Unscoped rail and Work Status show no digest UI and start no digest or checkpoint work'], surfaces);
    requestResults.push({ interaction: 'whole run: panel/status frames', counts: { digestRequests: surfaces.requests, deviceStorageOps: surfaces.storage }, expectation: 'zero', pass: surfaces.requests === 0 && surfaces.storage === 0 });
    const getKeys = await evaluate<{ own: boolean; total: number }>(`(()=>{const gets=qa.storageLog.filter(l=>l.scope==='device'&&l.op==='get'&&!${otherDeviceRecords}.includes(l.key));return {own:gets.every(g=>/^rv1\\.[0-9a-f]{64}\\.\\d+$/.test(g.key)),total:gets.length}})()`);
    requestResults.push({ interaction: 'whole run: device value reads', counts: { gets: getKeys.total }, expectation: 'only revision-addressed checkpoint keys are fetched (enumeration via one bounded keys() per read)', pass: getKeys.own });
    check('V6:device-reads-bounded', getKeys.own, undefined, getKeys);
  }

  facts.fixtureWrites = fx.fixtureWrites();
  facts.digestRequests = (await counts()).digest;
  facts.serviceMode = built ? 'built generated service' : 'current TypeScript service';
  check('S0:no-proxy-errors', same(await evaluate('qa.errors'), []));
  const errors = c.events.map((e) => String(e.params.exceptionDetails?.exception?.description ?? e.params.args?.map((a: any) => a.value ?? a.description).join(' ') ?? '').split('\n')[0].slice(0, 160));
  check('S0:no-guest-exceptions-or-console-errors', errors.length === 0, undefined, errors);
} catch (e) {
  failure = e instanceof Error ? e.message.split('\n')[0].slice(0, 600) : String(e);
} finally {
  page?.close();
  const stop = (signal: NodeJS.Signals) => {
    if (stopped || !chrome.pid) return;
    try { process.kill(-chrome.pid, signal); } catch { chrome.kill(signal); }
  };
  stop('SIGTERM');
  try { await bounded(exited, 'Chromium shutdown', 3_000); }
  catch {
    stop('SIGKILL');
    try { await bounded(exited, 'Chromium forced shutdown', 3_000); }
    catch { failure ??= 'Chromium did not stop'; chrome.unref(); }
  }
  await fx.stop();
  const evidenceClass = `synthetic SDK shell, real disposable HTTP service over SQLite (${built ? 'built generated service' : 'current TypeScript service'}), isolated headless Linux Chromium, current guest bundles`;
  const historyCases = ['V6', 'S1', 'S2', 'S3', 'S4', 'S5', 'S6', 'S7'];
  const mode = only === 'return-summary' ? { mode: 'focused: return-summary', selected: ['A'], skipped: [...historyCases, 'P:B1–B5'] }
    : only === 'prerequisites' ? { mode: 'focused: prerequisites', selected: ['P:B1', 'P:B2', 'P:B3', 'P:B4', 'P:B5'], skipped: [...historyCases, 'A'] }
    : { mode: 'full History', selected: historyCases, skipped: ['P:B1–B5 (run with --only prerequisites)', 'A (run with --only return-summary)'] };
  const summary = { evidenceClass, ...mode, nativeHostProof: false, crossDeviceProof: false, passed: !failure && results.every((r) => r.pass) && races.every((r) => r.pass), failure, assertions: results.length, results, facts, screenshots: shots, bundles };
  writeFileSync(join(artifacts, 'results.json'), `${JSON.stringify(summary, null, 2)}\n`);
  writeFileSync(join(artifacts, 'race-results.json'), `${JSON.stringify({ evidenceClass, mode: mode.mode, passed: !failure && races.every((r) => r.pass), assertions: races.length, results: races }, null, 2)}\n`);
  writeFileSync(join(artifacts, 'request-results.json'), `${JSON.stringify({ evidenceClass, mode: mode.mode, passed: requestResults.every((r) => r.pass), interactions: requestResults }, null, 2)}\n`);
  console.log(JSON.stringify({ mode: mode.mode, passed: summary.passed, assertions: results.length, races: races.length, requests: requestResults.length, failure, screenshots: shots }, null, 2));
  if (!summary.passed) process.exitCode = 1;
  rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
