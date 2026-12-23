// Current-bundle focus-control QA in an isolated Chromium with deliberately synthetic SDK/service
// events (focus-controls-fixture.ts). It starts its own loopback fixture and a headless Chromium
// with a fresh disposable profile, drives real mouse/keyboard input over CDP, and stops only what
// it started. Never attaches to an existing browser or uses a real profile.
// Usage: node --experimental-strip-types tests/browser/focus-controls-qa.ts --artifacts <dir> [--baseline] [--chromium <path>]
//   --baseline: only the existing large-plan render/disclosure/request measurements (no focus
//   controls needed), for comparison with a later run of the same fixture and runtime.
import { javascriptLiteral } from '../../shared/javascript-literal.ts';
import { boardInput } from './board-qa.ts';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { startFocusFixture } from './focus-controls-fixture.ts';
import { progressInput } from './progress-qa.ts';
import { CORE_ITEMS } from './focus-controls-fixtures.ts';
import { openPage } from './phone-cdp.ts';

const arg = (name: string) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined; };
const artifacts = arg('--artifacts');
const baseline = process.argv.includes('--baseline');
if (!artifacts) throw new Error('usage: focus-controls-qa.ts --artifacts <dir> [--baseline] [--chromium <path>]');
mkdirSync(artifacts, { recursive: true });

function findChromium() {
  const explicit = arg('--chromium') ?? process.env.CHROMIUM_PATH;
  if (explicit) return explicit;
  const cache = join(homedir(), '.cache', 'ms-playwright');
  const builds = existsSync(cache) ? readdirSync(cache).filter((d) => /^chromium-\d+$/.test(d)).sort((a, b) => Number(b.split('-')[1]) - Number(a.split('-')[1])) : [];
  for (const b of builds) { const p = join(cache, b, 'chrome-linux64', 'chrome'); if (existsSync(p)) return p; }
  for (const p of ['/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome']) if (existsSync(p)) return p;
  throw new Error('No installed Chromium found; pass --chromium (this driver never downloads one).');
}

type Result = { id: string; pass: boolean; detail?: unknown };
const results: Result[] = [];
const shots: string[] = [];
const perf: Record<string, unknown> = {};
const requestFacts: Record<string, unknown> = {};
function check(id: string, pass: boolean, detail?: unknown) {
  results.push({ id, pass, ...(detail === undefined ? {} : { detail }) });
  if (!pass) throw new Error(`${id} failed${detail === undefined ? '' : `: ${JSON.stringify(detail)}`}`);
}
const stats = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const q = (p: number) => (s.length ? s[Math.min(s.length - 1, Math.ceil(p * s.length) - 1)] : null);
  const r = (v: number | null) => (v === null ? null : Math.round(v * 10) / 10);
  return { n: s.length, median: r(q(0.5)), p95: r(q(0.95)), max: r(s.at(-1) ?? null) };
};

// ---- minimal CDP client (page target only)
type Cdp = { send: (method: string, params?: object) => Promise<any>; close: () => void; events: { method: string; params: any }[] };
async function connect(url: string): Promise<Cdp> {
  const ws = new WebSocket(url);
  await new Promise<void>((resolve, reject) => { ws.onopen = () => resolve(); ws.onerror = () => reject(new Error('CDP connect failed')); });
  let next = 1;
  const waiting = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void }>();
  const events: Cdp['events'] = [];
  ws.onmessage = (event) => {
    const m = JSON.parse(String(event.data));
    const w = m.id && waiting.get(m.id);
    if (w) { waiting.delete(m.id); if (m.error) w.reject(new Error(m.error.message)); else w.resolve(m.result); }
    else if (m.method === 'Runtime.exceptionThrown' || (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error')) events.push({ method: m.method, params: m.params });
  };
  return {
    events,
    send: (method, params = {}) => new Promise((resolve, reject) => { const id = next++; waiting.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })); }),
    close: () => ws.close(),
  };
}

const profile = mkdtempSync(join(tmpdir(), 'focus-controls-qa-'));
const { server, port } = await startFocusFixture(0);
const chrome = spawn(findChromium(), ['--headless=new', '--remote-debugging-port=0', '--remote-debugging-address=127.0.0.1', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-background-networking', '--disable-sync', '--hide-scrollbars', '--window-size=1280,1000', 'about:blank'], { stdio: 'ignore', detached: true });
let cdp: Cdp | null = null;
let failure: string | null = null;
let browserVersion = '';
try {
  let devtools = '';
  for (const end = Date.now() + 15_000; Date.now() < end && !devtools;) {
    const f = join(profile, 'DevToolsActivePort');
    if (existsSync(f)) devtools = readFileSync(f, 'utf8').split('\n')[0];
    else await new Promise((r) => setTimeout(r, 100));
  }
  if (!devtools) throw new Error('Chromium did not start its DevTools endpoint.');
  browserVersion = String(((await (await fetch(`http://127.0.0.1:${devtools}/json/version`)).json()) as { Browser: string }).Browser).split('/')[0];
  const targets = await (await fetch(`http://127.0.0.1:${devtools}/json/list`)).json() as { id: string; type: string; webSocketDebuggerUrl: string }[];
  const pageTarget = targets.find((t) => t.type === 'page')!;
  cdp = await connect(pageTarget.webSocketDebuggerUrl);
  const c = cdp;
  await c.send('Runtime.enable');
  await c.send('Page.enable');
  // Reduced motion is set before navigation so every guest starts under it.
  await c.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  await openPage(c, `http://127.0.0.1:${port}/`);

  const evaluate = async <T = any>(expression: string): Promise<T> => {
    const r = await c.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value as T;
  };
  /** Run `code` with `d` = the guest document of surface `s`. */
  const guest = <T = any>(s: string, code: string) => evaluate<T>(`(()=>{const w=frame('${s}').contentWindow,d=w.document;${code}})()`);
  const wait = async (s: string, cond: string, what = cond, ms = 10_000) => {
    const ok = await evaluate<boolean>(`(async()=>{const end=Date.now()+${ms};while(Date.now()<end){try{const w=frame('${s}').contentWindow,d=w.document;if(${cond})return true}catch{}await new Promise(r=>setTimeout(r,40));}return false})()`);
    if (!ok) throw new Error(`timed out waiting (${s}): ${what}`);
  };
  const key = async (k: string, times = 1, modifiers = 0) => {
    const codes: Record<string, number> = { Enter: 13, Tab: 9, ' ': 32, Escape: 27, ArrowDown: 40, Home: 36 };
    const code = k === ' ' ? 'Space' : k;
    for (let i = 0; i < times; i++) {
      await c.send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code, modifiers, windowsVirtualKeyCode: codes[k] ?? 0, ...(k === 'Enter' ? { text: '\r', unmodifiedText: '\r' } : k === ' ' ? { text: ' ', unmodifiedText: ' ' } : {}) });
      await c.send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code, modifiers, windowsVirtualKeyCode: codes[k] ?? 0 });
    }
  };
  const point = (s: string, selector: string) => guest<[number, number] | null>(s, `return (async()=>{
    const f=w.frameElement,selector=${javascriptLiteral(selector)};
    f.scrollIntoView({block:'nearest'});
    d.querySelector(selector)?.scrollIntoView({block:'center',inline:'nearest'});
    await new Promise(r=>w.requestAnimationFrame(()=>w.requestAnimationFrame(r)));
    const n=d.querySelector(selector);if(!n)return null;
    const r=n.getBoundingClientRect(),o=f.getBoundingClientRect(),x=r.x+Math.min(16,r.width/2),y=r.y+r.height/2;
    return n.contains(d.elementFromPoint(x,y))&&document.elementFromPoint(o.x+x,o.y+y)===f?[o.x+x,o.y+y]:null;
  })()`);
  const clickTarget = async (s: string, selector: string) => {
    const p = await point(s, selector);
    if (!p) throw new Error(`missing or occluded ${selector} in ${s}`);
    for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await c.send('Input.dispatchMouseEvent', { type, x: p[0], y: p[1], button: 'left', clickCount: 1 });
  };
  const click = (s: string, selector: string) => s === 'page' && selector.includes('plan-row-')
    ? boardUi.selectPlan(selector) : clickTarget(s, selector);
  const frameRaf = (s: string) => guest(s, `return new Promise(r=>w.requestAnimationFrame(()=>w.requestAnimationFrame(()=>r(true))))`);
  /** Interaction-to-visible-state time: a real click, then the first animation frame where `cond` holds. */
  const timedClick = async (s: string, selector: string, cond: string, enter?: () => Promise<void>) => {
    await guest(s, `w.__t0=null;w.addEventListener('pointerdown',()=>{w.__t0=w.performance.now()},{capture:true,once:true});return true`);
    await click(s, selector);
    await enter?.();
    return guest<number>(s, `return new Promise((res,rej)=>{const end=w.performance.now()+10000;const tick=()=>{try{if(w.__t0!==null&&(${cond}))return res(w.performance.now()-w.__t0)}catch{}if(w.performance.now()>end)return rej(new Error('timed click: '+${javascriptLiteral(cond)}));w.requestAnimationFrame(tick)};w.requestAnimationFrame(tick)})`);
  };
  const show = async (s: string, width: number) => { await evaluate(`qa.show('${s}',${width});true`); await wait(s, `w.innerWidth===${width}`, `${s} width ${width}`); };
  const progressUi = progressInput({ guest, wait, click, key });
  const boardUi = boardInput({ guest, wait, click: clickTarget, key });
  const prepareProgress = async (s: string) => {
    await progressUi.view(s, 'list');
    await wait(s, `d.querySelector('.ap-tasks[data-complete]')`, 'complete Progress reading');
  };
  const unfinished = '[data-testid="list-filter-unfinished"]';
  const fmode = (s: string) => guest<string>(s, `return d.querySelector('${unfinished}')?.getAttribute('aria-pressed')==='true'?'unfinished':'all'`);
  const setUnfinished = async (s: string, on: boolean) => {
    await wait(s, `d.querySelector('${unfinished}')`, 'List filter available');
    if ((await fmode(s) === 'unfinished') !== on) await click(s, unfinished);
    await wait(s, `d.querySelector('${unfinished}')?.getAttribute('aria-pressed')==='${on}'`, 'List filter applied');
  };
  const doneFold = '[data-testid="progress-group-done"] > details';
  const onlyRows = `li[data-testid^="item-"]`;
  const completeRows = baseline ? 1000 : 990;
  const noOverflow = (s: string) => guest<boolean>(s, `const sw=d.documentElement.scrollWidth,cw=d.documentElement.clientWidth;return sw<=cw&&[...d.querySelectorAll('[data-testid="plan-view"] button,${unfinished}')].every(b=>{const r=b.getBoundingClientRect();return r.right<=cw+0.5&&r.left>=-0.5})`);
  const shot = async (s: string, name: string, scrollTo: string | null = '[data-testid="plan-view"]') => {
    check(`${name}:no-horizontal-overflow`, await noOverflow(s));
    if (scrollTo) await guest(s, `d.querySelector(${javascriptLiteral(scrollTo)})?.scrollIntoView({block:'start'});return true`);
    await evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
    const r = await evaluate<number[]>(`(()=>{const r=document.querySelector('section[data-surface="${s}"]').getBoundingClientRect();return [r.x-8,r.y-8,r.width+16,r.height+16]})()`);
    const png = await c.send('Page.captureScreenshot', { format: 'png', clip: { x: r[0], y: r[1], width: r[2], height: r[3], scale: 1 }, captureBeyondViewport: true });
    writeFileSync(join(artifacts, `${name}.png`), Buffer.from(png.data, 'base64'));
    shots.push(`${name}.png`);
  };
  const context = (id: string | null, directory?: string) => evaluate(`new Promise(resolve=>{
    const w=frame('panel').contentWindow;
    const receive=e=>{if(e.data?.qaFence!=='context-ready')return;w.removeEventListener('message',receive);w.requestAnimationFrame(()=>w.requestAnimationFrame(()=>resolve(true)))};
    w.addEventListener('message',receive);
    qa.context(${javascriptLiteral(id)}${directory ? `,${javascriptLiteral(directory)}` : ''});
    w.postMessage({qaFence:'context-ready'},'*');
  })`);
  const requests = (filter = 'true') => evaluate<any[]>(`qa.requests.filter(q=>${filter})`);
  const messages = (filter = 'true') => evaluate<any[]>(`qa.messages.filter(m=>${filter})`);
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  const ROWS = `li[data-testid^="item-"],li[data-testid^="group-"]`;
  /** Paint recorder: every root replacement, with its render time and canonical row count. */
  const instrument = (s: string) => guest(s, `if(w.__paints)return true;w.__paints=[];const mount=d.getElementById('root'),orig=w.queueMicrotask.bind(w);w.queueMicrotask=fn=>orig(()=>{const before=mount.firstElementChild,t0=w.performance.now();fn();if(mount.firstElementChild!==before)w.__paints.push({ms:w.performance.now()-t0,rows:mount.querySelectorAll('${ROWS}').length})});return true`);
  const paints = (s: string) => guest<{ ms: number; rows: number }[]>(s, `return w.__paints.splice(0)`);
  const counts = (s: string) => guest<string[]>(s, `const n=d.querySelector('[data-testid="counts"]');return [n.dataset.done,n.dataset.total,n.dataset.remaining,n.dataset.skipped]`);
  const detailPages = (s: string, plan: string, mark: number) => requests(`q.surface==='${s}'&&q.path==='/v1/plan'&&q.query?.plan==='${plan}'`).then((r) => r.filter((q: any) => q.at >= mark).length);
  const hostNow = () => evaluate<number>('performance.now()');

  await evaluate(`new Promise(r=>{const t=()=>window.qa&&frame('page')?.contentDocument?.querySelector('[data-testid="progress-root"]')?r(true):setTimeout(t,50);t()})`);
  check('Q7:reduced-motion-emulated', await guest('panel', `return w.matchMedia('(prefers-reduced-motion: reduce)').matches`));
  const mode = baseline ? 'baseline' : 'candidate';

  // ================================================================ Q8: 1,000-item rail (both modes)
  await show('panel', 360);
  await instrument('panel');
  const firstStart = await hostNow();
  await context('S');
  if (!baseline) await progressUi.view('panel', 'list');
  await wait('panel', `d.querySelectorAll('li[data-testid^="item-"]').length===990`, 'first render of all 990 task rows', 20_000);
  const firstRender = (await hostNow()) - firstStart;
  if (!baseline) await prepareProgress('panel');
  const firstPaints = await paints('panel');
  const rowFacts = await guest('panel', `const rows=[...d.querySelectorAll('${ROWS}')].map(n=>n.dataset.testid);return {rows:rows.length,unique:new Set(rows).size,tasks:rows.filter(x=>x.startsWith('item-')).length,groups:rows.filter(x=>x.startsWith('group-')).length,disclosures:d.querySelectorAll('ul.ap-items details').length}`);
  // The current attention List has no Plan order switch (docs/ui/tasks.md, Progress list).
  // All 1,000 recorded items still span 50 pages; the 990 tasks each have one canonical row.
  check('Q8:scale-canonical-rows', rowFacts.rows === completeRows && rowFacts.unique === completeRows && rowFacts.tasks === 990 && rowFacts.groups === completeRows - 990, rowFacts);
  check('Q8:scale-counts', same(await counts('panel'), ['198', '792', '594', '198']), await counts('panel'));
  check('Q8:scale-detail-pages', await detailPages('panel', 'P-scale', firstStart) === 50, await detailPages('panel', 'P-scale', firstStart));
  perf.railFirstRender = { untilRowsMs: Math.round(firstRender), paints: firstPaints.map((p) => ({ ms: Math.round(p.ms * 10) / 10, rows: p.rows })), ...rowFacts };

  // Unchanged snapshots: polling continues, nothing repaints.
  {
    const mark = await hostNow();
    await evaluate('new Promise(r=>setTimeout(r,6500))'); // two poll periods: absence of paints needs a window
    const reqs = (await requests(`q.surface==='panel'`)).filter((q: any) => q.at >= mark);
    const idle = await paints('panel');
    const byPath = reqs.reduce((o: Record<string, number>, q: any) => { o[q.path] = (o[q.path] ?? 0) + 1; return o; }, {});
    check('Q8:unchanged-snapshot-no-repaint', idle.length === 0, idle);
    check('Q8:unchanged-snapshot-no-detail-read', !byPath['/v1/plan'], byPath);
    requestFacts.railIdle6500ms = byPath;
  }

  // Native disclosure interaction timing through the current List's Done fold.
  const scaleDisclosure = baseline ? '[data-testid="group-toggle-SG0"]' : doneFold;
  {
    const collapse: number[] = [];
    const expand: number[] = [];
    if (!await guest('panel', `return d.querySelector('${scaleDisclosure}').open`)) await click('panel', `${scaleDisclosure} > summary`);
    for (let i = 0; i < 5; i++) {
      collapse.push(await timedClick('panel', `${scaleDisclosure} > summary`, `!d.querySelector('${scaleDisclosure}').open`));
      expand.push(await timedClick('panel', `${scaleDisclosure} > summary`, `d.querySelector('${scaleDisclosure}').open`));
    }
    perf.railNativeDisclosure = { collapse: stats(collapse), expand: stats(expand) };
    check('Q8:native-disclosure-no-repaint', (await paints('panel')).length === 0);
  }

  // Five warm-ups, then 20 same-plan changed-snapshot paints. Each change is one revision; the
  // controller paints a loading state for the new revision and then its complete detail.
  {
    // A collapsed group before the changes: does that choice survive a new revision?
    await click('panel', `${scaleDisclosure} > summary`);
    await wait('panel', `!d.querySelector('${scaleDisclosure}').open`);
    const ready: number[] = []; const loading: number[] = []; const visible: number[] = []; const perChange: number[] = [];
    let survived = true;
    for (let k = 0; k < 25; k++) {
      await paints('panel');
      const t0 = await hostNow();
      const title = `Scale task edited ${k}`;
      await evaluate(`qa.update('P-scale',p=>{p.items.find(i=>i.id==='ST${10 + k}').title=${javascriptLiteral(title)}});true`);
      await wait('panel', `d.querySelector('[data-testid="item-ST${10 + k}"]')?.textContent.includes(${javascriptLiteral(title)})`, `change ${k}`, 15_000);
      await frameRaf('panel');
      const t1 = await hostNow();
      const ps = await paints('panel');
      if (k < 5) continue;
      visible.push(t1 - t0);
      perChange.push(ps.length);
      for (const p of ps) (p.rows === completeRows ? ready : loading).push(p.ms);
      if (await guest<boolean>('panel', `return d.querySelector('${scaleDisclosure}').open`)) survived = false;
    }
    perf.railChangedSnapshots = { warmups: 5, measured: 20, readyPaintMs: stats(ready), loadingPaintMs: stats(loading), paintsPerChange: stats(perChange), updateToVisibleMs: stats(visible), note: 'updateToVisibleMs includes waiting for the next 3 s poll and the 50-page detail read' };
    perf.collapsedChoiceSurvivesRevision = survived;
    check('Q8:no-render-loop', perChange.every((n) => n <= 3), perChange);
    check('Q8:rows-after-changes', await guest<number>('panel', `return d.querySelectorAll('${ROWS}').length`) === completeRows);
    check('Q8:collapsed-choice-survives-revision', survived);
    await click('panel', `${scaleDisclosure} > summary`);
  }

  if (!baseline) {
    // Focus-control interactions at 1,000 items: no request, timings recorded.
    const mark = await hostNow();
    const t: Record<string, number> = {};
    t.unfinished = await timedClick('panel', unfinished, `d.querySelector('${unfinished}')?.getAttribute('aria-pressed')==='true'&&!!d.querySelector('li[data-focus="hidden"]')`);
    const counts = await guest<string[]>('panel', `const s=d.querySelector('[data-testid="focus-summary"]').dataset;return [s.rows,s.matching,s.retained,s.context,s.hidden]`);
    // 22 done/skipped tasks are parents of unfinished tasks and remain as context.
    check('Q8:scale-unfinished-summary', same(counts, ['990', '594', '0', '22', '374']), counts);
    t.showAll = await timedClick('panel', unfinished, `d.querySelector('${unfinished}')?.getAttribute('aria-pressed')==='false'&&!d.querySelector('li[hidden]')`);
    perf.railFocusInteractionsMs = Object.fromEntries(Object.entries(t).map(([k, v]) => [k, Math.round(v * 10) / 10]));
    const after = (await requests(`q.surface==='panel'`)).filter((q: any) => q.at >= mark);
    check('Q8:focus-interactions-no-part-reads', !after.some((q: any) => q.method !== 'GET' || ['/v1/plan', '/v1/document', '/v1/history'].includes(q.path)), after.map((q: any) => q.path));
    check('Q8:focus-interactions-rows-kept', await guest<number>('panel', `return d.querySelectorAll('${onlyRows}').length`) === 990);
    await paints('panel');
  }

  // ================================================================ Q8: 1,000-item page (both modes)
  await evaluate(`qa.theme('dark');true`);
  await show('page', 1100);
  await instrument('page');
  await wait('page', `d.querySelector('[data-testid="plan-row-P-scale"]')`);
  {
    const mark = await hostNow();
    const ms = await timedClick('page', '[data-testid="plan-row-P-scale"]', `d.querySelector('article[data-testid="plan-P-scale"]')&&d.querySelectorAll('li[data-testid^="item-"]').length===990`,
      baseline ? undefined : () => progressUi.list('page', { id: 'P-scale', source: 'source-focus' }));
    if (!baseline) await prepareProgress('page');
    perf.pageFirstRender = { untilRowsMs: Math.round(ms), paints: (await paints('page')).map((p) => ({ ms: Math.round(p.ms * 10) / 10, rows: p.rows })) };
    check('Q8:page-scale-counts', same(await counts('page'), ['198', '792', '594', '198']));
    check('Q8:page-only-selected-detail', (await requests(`q.surface==='page'&&q.path==='/v1/plan'`)).filter((q: any) => q.at >= mark).every((q: any) => q.query.plan === 'P-scale'));
  }

  // Narrow page: an explicit selection reveals the detail; does a later repaint scroll back to it?
  await evaluate(`qa.theme('light');true`);
  await show('page', 360);
  {
    await evaluate(`frame('page').style.height='430px';true`);
    await wait('page', `w.innerHeight===430`, 'short narrow board');
    const revealGeometry = () => guest('page', `const n=d.querySelector('[data-testid="plan-detail"]');return {top:d.scrollingElement.scrollTop,max:d.scrollingElement.scrollHeight-w.innerHeight,detail:n?.getBoundingClientRect().top,mode:n?.dataset.readingMode,title:d.querySelector('.ap-board-picker .oc-sdk-trigger-value')?.textContent}`);
    const before = await revealGeometry() as { top: number; detail: number; title?: string };
    check('Q6:narrow-reveal-precondition', before.top < 50 && before.detail > 50 && !!before.title && before.title !== 'Many tasks in progress', before);
    await guest('page', `w.__detailReveals=[];const original=w.Element.prototype.scrollIntoView;w.Element.prototype.scrollIntoView=function(...args){if(this.dataset?.testid==='plan-detail')w.__detailReveals.push({top:this.getBoundingClientRect().top,max:d.scrollingElement.scrollHeight-w.innerHeight});return original.apply(this,args)};return true`);
    await click('page', '[data-testid="plan-row-P-many"]');
    await wait('page', `d.querySelector('article[data-testid="plan-P-many"] ul.ap-items')`);
    await frameRaf('page');
    const revealed = await guest<number>('page', `return d.scrollingElement.scrollTop`);
    await guest('page', `d.scrollingElement.scrollTop=0;return true`);
    await evaluate(`qa.update('P-many',p=>{p.items.find(i=>i.id==='K8').title='Afterwards (edited)'});true`);
    await wait('page', `d.querySelector('[data-testid="item-K8"]')?.textContent.includes('edited')`, 'P-many repaint', 15_000);
    await frameRaf('page');
    const afterRepaint = await guest<number>('page', `return d.scrollingElement.scrollTop`);
    perf.narrowRevealRepeatsOnRepaint = afterRepaint > 50;
    const revealCalls = await guest('page', `return w.__detailReveals`);
    if (!baseline) {
      const detail = { before, revealed, afterRepaint, revealCalls, after: await revealGeometry() };
      // Record a reveal failure without preventing evidence from the later races.
      results.push({ id: 'Q6:narrow-reveal-once', pass: revealed > 50 && afterRepaint < 50 && revealCalls.length === 1, detail });
    }
  }

  if (!baseline) {
    // ================================================================ Q4 rail, light, 360px
    await show('panel', 360);
    await context('A');
    const art = 'article[data-testid="plan-P-focus"][data-source="source-focus"]';
    if (!await guest<boolean>('panel', `return !!d.querySelector('${art}')`)) {
      await click('panel', '[data-testid="plan-selector"] .oc-sdk-trigger');
      const options = '.oc-sdk-popup [role="option"]';
      await wait('panel', `d.querySelector('${options}[id$="source-focus/P-focus"]')`, 'bound P-focus offered');
      const index = await guest<number>('panel', `return [...d.querySelectorAll('${options}')].findIndex(n=>n.id.endsWith('source-focus/P-focus'))`);
      if (index < 0) throw Error('Bound P-focus no longer offered');
      await key('Home'); if (index) await key('ArrowDown', index); await key('Enter');
    }
    await progressUi.list('panel', { id: 'P-focus', source: 'source-focus' });
    await wait('panel', `d.querySelector('${art} .ap-tasks[data-complete]')`, 'P-focus List');
    // See docs/ui/tasks.md, "Progress list": the old task panel and its controls are not mounted.
    check('Q4:retired-task-controls-absent', await guest('panel', `return !d.querySelector('[data-testid="plan-actions"],[data-testid="focus-controls"],[data-testid="focus-participant"],[data-testid="focus-order"],[data-testid="focus-expand-all"],[data-testid="focus-collapse-all"],[data-testid^="task-copy-"]')`));
    const rowState = (s: string) => guest<Record<string, string>>(s, `return Object.fromEntries([...d.querySelectorAll('${art} ${ROWS}')].map(n=>[n.dataset.testid,n.hidden?'hidden':n.dataset.focus??'shown']).sort(([a],[b])=>a<b?-1:a>b?1:0))`);
    const summary = (s: string) => guest<Record<string, string>>(s, `return {...d.querySelector('${art} [data-testid="focus-summary"]').dataset}`);
    check('Q4:rail-counts', same(await counts('panel'), ['2', '9', '7', '1']), await counts('panel'));
    const allRows = await rowState('panel');
    check('Q4:rail-show-all-every-row', Object.keys(allRows).length === 10 && Object.values(allRows).every((v) => v !== 'hidden'), allRows);
    check('Q4:rail-show-all-summary', same([await fmode('panel'), (await summary('panel')).rows, (await summary('panel')).matching, (await summary('panel')).hidden], ['all', '10', '10', '0']), await summary('panel'));
    // Disclosure choices and pointer lifetime on the current reading.
    const reviewPaint = async () => {
      const revision = await evaluate<number>(`qa.plan('P-focus').summary.revision`);
      await wait('panel', `d.querySelector('${art}')?.dataset.revision==='${revision}'&&d.querySelector('${art} .ap-tasks[data-complete]')`, 'review revision accepted');
      await frameRaf('panel');
    };
    const skippedFold = '[data-testid="progress-group-skipped"] > details';
    // A short plan shows both at first; the reader's own choice then stands.
    check('Q4:short-plan-starts-unfolded', await guest('panel', `return d.querySelector('${doneFold}').open&&d.querySelector('${skippedFold}').open`));
    for (const open of [false, true, false]) {
      for (const fold of [doneFold, skippedFold]) {
        const selector = `${fold} > summary`;
        await guest('panel', `w.focus();d.querySelector('${selector}').focus();return true`);
        await key(open ? 'Enter' : ' ');
        await wait('panel', `d.querySelector('${fold}').open===${open}`);
        check(`Q4:${fold === doneFold ? 'done' : 'skipped'}-fold-keyboard-focus:${open}`, await guest('panel', `return d.activeElement===d.querySelector('${selector}')`));
      }
      await evaluate(`qa.update('P-focus',()=>{});true`); await reviewPaint();
      check(`Q4:fold-choice-survives-repaint:${open}`, await guest('panel', `return d.querySelector('${doneFold}').open===${open}&&d.querySelector('${skippedFold}').open===${open}`));
    }
    await progressUi.expand('panel', 'D');
    await evaluate(`qa.update('P-focus',()=>{});true`); await reviewPaint();
    check('greptile:reveal-after-collapse-retains-done-fold', await guest('panel', `return d.querySelector('[data-testid="progress-group-done"] > details').open&&!d.querySelector('[data-testid="progress-group-skipped"] > details').open&&d.querySelector('[data-testid="item-toggle-D"]').open`));
    const pressSelector = unfinished;
    await guest('panel', `d.querySelector('${pressSelector}').scrollIntoView({block:'center'});w.__outsidePressClicks=0;d.querySelector('${pressSelector}').addEventListener('click',()=>w.__outsidePressClicks++);return true`); await frameRaf('panel');
    const pressPoint = await point('panel', pressSelector);
    await c.send('Input.dispatchMouseEvent', { type:'mouseMoved', x:pressPoint![0], y:pressPoint![1] });
    await c.send('Input.dispatchMouseEvent', { type:'mousePressed', x:pressPoint![0], y:pressPoint![1], button:'left', buttons:1, clickCount:1 });
    const beforePress = await evaluate<number>(`qa.plan('P-focus').summary.revision`);
    await evaluate(`qa.update('P-focus',p=>{p.items.find(i=>i.id==='N').title='Outside release accepted'});true`);
    await wait('panel', `parent.qa.requests.some(r=>r.surface==='panel'&&r.path==='/v1/plan'&&r.revision>${beforePress})`, 'updated data received while pressed');
    check('review:pressed-control-defers-background-paint', await guest('panel', `return d.querySelector('${art}').dataset.revision==='${beforePress}'`));
    const outside = await evaluate<number[]>(`(()=>{const r=frame('panel').getBoundingClientRect();return[r.right+30,r.top+40]})()`);
    await c.send('Input.dispatchMouseEvent', { type:'mouseMoved', x:outside[0], y:outside[1], button:'left', buttons:1 });
    await c.send('Input.dispatchMouseEvent', { type:'mouseReleased', x:outside[0], y:outside[1], button:'left', buttons:0, clickCount:1 });
    await reviewPaint();
    check('review:outside-frame-release-resumes-paint', await guest('panel', `return d.querySelector('[data-testid="item-N"]').textContent.includes('Outside release accepted')`));
    check('review:outside-release-does-not-activate-control', await guest('panel', `return w.__outsidePressClicks===0`));
    await evaluate(`qa.update('P-focus',p=>{p.items=${javascriptLiteral(CORE_ITEMS)}});true`); await reviewPaint();

    // Unfinished with a real mouse click.
    const navMark = await hostNow();
    await setUnfinished('panel', true);
    const un = await rowState('panel');
    check('Q4:rail-unfinished-membership', same(un, {
      'item-B1': 'match', 'item-D': 'hidden', 'item-L': 'match', 'item-N': 'match', 'item-R': 'match',
      'item-S': 'hidden', 'item-T': 'context', 'item-U': 'match', 'item-W': 'match', 'item-X': 'match',
    }), un);
    const us = await summary('panel');
    check('Q4:rail-unfinished-summary', same([us.rows, us.matching, us.context, us.hidden], ['10', '7', '1', '2']), us);
    check('Q4:rail-unfinished-full-counts', same(await counts('panel'), ['2', '9', '7', '1']));
    check('Q4:rail-hidden-not-rendered', await guest('panel', `return [...d.querySelectorAll('${art} li[hidden]')].every(n=>getComputedStyle(n).display==='none'&&!n.checkVisibility())`));
    check('Q4:rail-context-labelled', await guest('panel', `return !!d.querySelector('${art} [data-testid="item-T"] .ap-context')&&!d.querySelector('${art} [data-testid="item-U"] .ap-context')`));
    check('Q4:rail-totals-labelled-full-plan', await guest('panel', `return /2\\/9 done, 7 remaining/.test(d.querySelector('[data-testid="counts"]').textContent)`));
    await shot('panel', 'rail-controls-light', '[data-testid="plan-view-row"]');

    // Tab order through the task list never reaches a hidden row.
    await guest('panel', `w.focus();d.querySelector('${unfinished}').focus();return true`);
    const tabbed: string[] = [];
    for (let i = 0; i < 200; i++) {
      await key('Tab');
      const id = await guest<string | null>('panel', `const a=d.activeElement;return a&&a.closest('ul.ap-items')?(a.closest('li[data-testid]')?.dataset.testid??null):'out:'+(a?.closest('[data-testid]')?.dataset.testid??a?.tagName)`);
      tabbed.push(id ?? '');
      if (id?.startsWith('out:')&&tabbed.some(x=>!x.startsWith('out:'))) break;
    }
    const listTabbed = tabbed.filter((x) => x.startsWith('item-'));
    // Row disclosures are native Tab stops too; hidden task identities must never be reached.
    check('Q4:rail-tab-skips-hidden', same([...new Set(listTabbed)].sort(), Object.entries(un).filter(([,state])=>state!=='hidden').map(([id])=>id).sort()), tabbed);

    // The task summary remains a two-way native keyboard disclosure.
    const lSummary = '[data-testid="item-toggle-L"] > summary';
    await guest('panel', `d.querySelector('${lSummary}').focus();return true`);
    await key('Enter');
    await wait('panel', `d.querySelector('${lSummary}').parentElement.open`, 'Enter opens L');
    await key(' ');
    await wait('panel', `!d.querySelector('${lSummary}').parentElement.open`, 'Space closes L');
    results.push({ id: 'Q4:rail-native-summary-keys', pass: true });

    // A prerequisite reveal clears the filter, unfolds Done and focuses the canonical row.
    await progressUi.expand('panel', 'L');
    await click('panel', `${art} li[data-testid="item-L"] [data-dep="D"] button`);
    await wait('panel', `d.activeElement?.dataset.testid==='item-D'`, 'readiness reveals hidden D');
    const landed = await guest('panel', `const n=d.activeElement,r=n.getBoundingClientRect();return {open:d.querySelector('${doneFold}').open,inView:r.top>=0&&r.bottom<=w.innerHeight,ring:getComputedStyle(n).boxShadow!=='none',notice:d.querySelector('${art} [data-testid="focus-notice"]').textContent,animations:d.getAnimations().length}`);
    check('Q4:rail-readiness-hidden-target-clears-filters', await fmode('panel') === 'all' && landed.open && landed.inView && landed.ring && /all tasks/i.test(landed.notice) && landed.animations === 0, landed);
    await frameRaf('panel');
    await shot('panel', 'keyboard-target', null);

    // A later poll/revision neither replays the reveal nor loses the reading state.
    await click('panel', `${doneFold} > summary`);
    await wait('panel', `!d.querySelector('${doneFold}').open`);
    await setUnfinished('panel', true);
    await guest('panel', `d.querySelector('${art} [data-testid="item-R"]').focus({preventScroll:true});d.scrollingElement.scrollTop=0;return true`);
    await frameRaf('panel');
    await evaluate(`qa.update('P-focus',p=>{p.items.find(i=>i.id==='N').title='Notify the channel (edited)'});true`);
    await wait('panel', `d.querySelector('${art} [data-testid="item-N"]')?.textContent.includes('edited')`, 'P-focus repaint', 15_000);
    await frameRaf('panel');
    const kept = await guest('panel', `return {top:d.scrollingElement.scrollTop,active:d.activeElement?.dataset.testid,doneOpen:d.querySelector('${doneFold}').open}`);
    check('Q4:rail-poll-no-replay', kept.top < 2 && kept.active === 'item-R' && await fmode('panel') === 'unfinished' && kept.doneOpen === false, kept);
    const navReqs = (await requests(`q.surface==='panel'`)).filter((q: any) => q.at >= navMark && q.path !== '/v1/plans' && q.path !== '/health' && q.path !== '/v1/setup');
    const writes = (await messages(`m.type==='storage'&&m.op!=='get'`)).length;
    check('Q4:rail-controls-send-nothing', navReqs.every((q: any) => q.method === 'GET' && q.path === '/v1/plan' && q.query.plan === 'P-focus') && navReqs.length <= 1 && !(await evaluate<boolean>(`qa.messages.some(m=>m.type==='open-session')`)), { navReqs: navReqs.map((q: any) => q.path), writes });

    // Reading identity: same-session directory move keeps it; another session (same plan) resets it, also on return.
    await context('A', '/fixture/focus/subfolder');
    await evaluate('new Promise(r=>setTimeout(r,300))');
    await wait('panel', `d.querySelector('${art} .ap-tasks[data-complete]')`);
    check('Q4:rail-directory-move-keeps-reading', await fmode('panel') === 'unfinished');
    await context('B');
    await prepareProgress('panel');
    await wait('panel', `d.querySelector('${art} .ap-tasks[data-complete]')`, 'B shows P-focus');
    check('Q4:rail-other-session-resets', await fmode('panel') === 'all');
    await context('A');
    await prepareProgress('panel');
    await wait('panel', `d.querySelector('${art} .ap-tasks[data-complete]')`);
    check('Q4:rail-return-does-not-restore', await fmode('panel') === 'all');

    // Work Status has no focus controls.
    await show('status', 360);
    await wait('status', `d.querySelector('[data-testid="counts"]')`);
    check('Q4:status-has-no-focus-controls', await guest('status', `return !d.querySelector('[data-testid="focus-controls"],${unfinished}')`));

    // ================================================================ Q4 page, dark, 1100px
    await evaluate(`qa.theme('dark');true`);
    await show('page', 1100);
    await click('page', '[data-testid="plan-row-P-focus"][data-source="source-focus"]');
    await prepareProgress('page');
    await wait('page', `d.querySelector('${art} .ap-tasks[data-complete]')`, 'page P-focus');
    check('Q4:page-counts', same(await counts('page'), ['2', '9', '7', '1']));
    await setUnfinished('page', true);
    check('Q4:page-unfinished-membership', same(await rowState('page'), un));
    await progressUi.expand('page', 'R');
    await shot('page', 'page-controls-dark', '[data-testid="plan-view-row"]');
    // Same-plan views keep the reading state; host A/B/null leave the board alone.
    for (const view of ['map', 'history', 'list'] as const) await progressUi.view('page', view);
    await wait('page', `d.querySelector('${art} .ap-tasks[data-complete]')`);
    check('Q4:page-tabs-keep-reading', await fmode('page') === 'unfinished' && await guest<boolean>('page', `return d.querySelector('${art} [data-testid="item-toggle-R"]').open&& !d.querySelector('${art} [data-testid="item-toggle-B1"]').open`));
    await context('B'); await context(null);
    await evaluate('new Promise(r=>setTimeout(r,300))');
    check('Q4:page-host-context-keeps-reading', await fmode('page') === 'unfinished');
    // Another plan, then back: a new reading.
    await click('page', '[data-testid="plan-row-P-many"]');
    await prepareProgress('page');
    await wait('page', `d.querySelector('article[data-testid="plan-P-many"] .ap-tasks[data-complete]')`);
    // Six working tasks each have one canonical row.
    check('Q4:all-six-working-tasks-have-one-canonical-home', await guest('page', `const rows=[...d.querySelectorAll('li[data-status="working"]')];return rows.length===6&&new Set(rows.map(n=>n.dataset.testid)).size===6`));
    await click('page', '[data-testid="plan-row-P-focus"][data-source="source-focus"]');
    await prepareProgress('page');
    await wait('page', `d.querySelector('${art} .ap-tasks[data-complete]')`);
    check('Q4:page-plan-change-resets', await fmode('page') === 'all');
    check('Q4:no-service-writes', (await requests(`q.method!=='GET'`)).length === 0);
    check('Q4:no-storage-writes-from-reading', (await messages(`m.type==='storage'&&m.op!=='get'&&m.surface==='page'`)).length === 0);

    // ================================================================ Q5 authority and recorded session facts
    const foreignArt = 'article[data-testid="plan-P-focus"][data-source="source-focus-other"]';
    /** Opens a kit select with the mouse and reads its options (label + hint). */
    const openOptions = async (s: string, holder: string) => {
      await click(s, `${holder} .oc-sdk-trigger`);
      await wait(s, `d.querySelector('.oc-sdk-popup [role="listbox"] [role="option"]')`, `${holder} options`);
      return guest<{ label: string; hint: string }[]>(s, `return [...d.querySelectorAll('.oc-sdk-popup [role="listbox"] [role="option"]')].map(n=>({label:n.querySelector('.oc-sdk-option-label')?.textContent??'',hint:n.querySelector('.oc-sdk-option-hint')?.textContent??''}))`);
    };
    /** Mouse to open, real keys to pick (Home, ArrowDown × index, Enter); waits for the popup to close. */
    const choose = async (s: string, holder: string, label: string | number) => {
      if (s === 'page' && holder.includes('filter-')) await boardUi.openFilters();
      const options = await openOptions(s, holder);
      const index = typeof label === 'number' ? label : options.findIndex((o) => o.label === label);
      if (index < 0) throw new Error(`no option ${label} in ${holder}: ${JSON.stringify(options.map((o) => o.label))}`);
      await key('Home'); if (index) await key('ArrowDown', index); await key('Enter');
      await wait(s, `!d.querySelector('.oc-sdk-popup [role="listbox"]')`, `${holder} closed`);
      if (holder.includes('plan-selector')) await prepareProgress(s);
      if (s === 'page' && holder.includes('filter-')) await boardUi.closeFilters();
      return options;
    };
    const sessions = '[data-testid="surface-panel-sessions"]';
    const readSessions = async (s: string) => {
      await click(s, '[data-testid="more-trigger"]');
      await wait(s, `d.querySelector('[data-testid="more-sessions"]')?.checkVisibility()`, 'Sessions menu entry');
      await click(s, '[data-testid="more-sessions"]');
      await wait(s, `d.querySelector('${sessions}')`, 'Sessions panel');
      const facts = await guest<string>(s, `return d.querySelector('${sessions}').textContent`);
      await click(s, '[data-testid="surface-panel-back"] button');
      await wait(s, `!d.querySelector('${sessions}')`, 'Sessions closed');
      return facts;
    };
    // The board's session filter scopes plans, not task rows.
    await choose('page', '[data-testid="filter-session"]', 'Planner session');
    await wait('page', `d.querySelector('[data-testid="plan-row-P-focus"][data-source="source-focus"]')`);
    await click('page', '[data-testid="plan-row-P-focus"][data-source="source-focus"]');
    await prepareProgress('page');
    check('Q5:page-board-session-filter-does-not-filter-tasks', Object.keys(await rowState('page')).length === 10 && (await summary('page')).matching === '10' && await fmode('page') === 'all');
    await progressUi.expand('page','W'); await progressUi.expand('page','R');
    const boundSessions = await readSessions('page');
    check('Q5:bound-plan-keeps-host-titles', /Review session/.test(boundSessions) && await guest<boolean>('page', `const a=d.querySelector('${art}');return /Review session/.test(a.querySelector('[data-testid="task-assignee-W"]')?.textContent??'')&&/Planner session, relayed for Session C/.test(a.querySelector('[data-testid="item-R"] [data-report="parent-relay"]')?.textContent??'')`));
    await choose('page', '[data-testid="filter-session"]', 0);
    await wait('page', `d.querySelector('[data-testid="plan-row-P-focus"][data-source="source-focus-other"]')`);
    // Same plan, item and session IDs from another, unverified source: plain labels, its own membership, nothing merged.
    await click('page', '[data-testid="plan-row-P-focus"][data-source="source-focus-other"]');
    await prepareProgress('page');
    await wait('page', `d.querySelector('${foreignArt} .ap-tasks[data-complete]')`, 'foreign plan List');
    check('Q5:foreign-plan-starts-at-all', await fmode('page') === 'all');
    const rowText = (source: string) => guest<string>('page', `return d.querySelector('[data-testid="plan-row-P-focus"][data-source="${source}"]')?.textContent??''`);
    const [boundRow, foreignRow] = [await rowText('source-focus'), await rowText('source-focus-other')];
    check('Q5:board-list-subtitle-source-safe', /Planner session/.test(boundRow) && /Session A/.test(foreignRow) && !/Planner session|Review session/.test(foreignRow), { boundRow, foreignRow });
    // Existing surfaces of the foreign plan (row chips, relay line, Now, Sessions) never borrow host titles or live state.
    await progressUi.expand('page','W'); await progressUi.expand('page','R');
    const foreignSessions = await readSessions('page');
    const foreignFacts = await guest<Record<string, any>>('page', `const a=d.querySelector('${foreignArt}'),t=s=>a.querySelector(s)?.textContent??'';return {all:a.textContent,chipW:t('[data-testid="task-assignee-W"]'),relay:t('[data-testid="item-R"] [data-report="parent-relay"]'),open:a.querySelectorAll('[data-testid^="open-session"]').length}`);
    check('Q5:foreign-existing-surfaces-plain-labels', !/Review session|Planner session|Idle/.test(foreignFacts.all) && /Session B/.test(foreignFacts.chipW) && /from another OpenCode setup/.test(foreignFacts.chipW)
      && /Session A, relayed for Session C/.test(foreignFacts.relay) && /Session A/.test(foreignSessions) && /Session B/.test(foreignSessions) && !/Planner session|Review session/.test(foreignSessions) && foreignFacts.open === 0, { ...foreignFacts, all: undefined, foreignSessions });

    // Rail: reading remains complete and source-safe with a host session selected.
    await evaluate(`qa.theme('light');true`);
    await show('panel', 360);
    await context('B');
    await prepareProgress('panel');
    check('Q5:rail-host-session-does-not-filter-tasks', (await summary('panel')).matching === '10');
    await context('A');
    await prepareProgress('panel');
    const q5Mark = await hostNow();
    const q5Writes = (await messages(`m.surface==='panel'&&m.type==='storage'&&m.op!=='get'`)).length;
    for (const id of ['L', 'R', 'X']) await progressUi.expand('panel', id);
    check('Q5:link-is-not-assignment', await guest('panel', `return d.querySelector('[data-testid="readiness-link-L"]')?.textContent.includes('no recorded assignment')&&!d.querySelector('[data-testid="readiness-assignee-L"]')`));
    check('Q5:relay-line-kept', await guest('panel', `return d.querySelector('[data-testid="item-R"] [data-report="parent-relay"]')?.textContent==='Planner session, relayed for Session C'`));
    check('Q5:rail-D-reporter-mode-unknown', await guest('panel', `return d.querySelector('[data-testid="item-X"] [data-report="reporter"]')?.textContent==='Session D · report mode unavailable'`));
    check('Q5:report-only-session-absent-from-sessions-summary', !/Session D/.test(await readSessions('panel')));
    await setUnfinished('panel', true);
    await click('panel', '[data-testid="focus-clear-filters"] button');
    await wait('panel', `d.querySelector('${unfinished}')?.getAttribute('aria-pressed')==='false'`);
    check('Q5:clear-restores-all-tasks', !(await guest<boolean>('panel', `return !!d.querySelector('${art} li[hidden]')`)));
    const q5Reqs = (await requests(`q.surface==='panel'`)).filter((q: any) => q.at >= q5Mark && !['/v1/plans', '/health', '/v1/setup'].includes(q.path));
    check('Q5:no-service-session-or-storage-writes', q5Reqs.every((q: any) => q.method === 'GET' && q.path === '/v1/plan' && q.query.plan === 'P-focus')
      && (await messages(`m.surface==='panel'&&m.type==='storage'&&m.op!=='get'`)).length === q5Writes && !(await evaluate<boolean>(`qa.messages.some(m=>m.type==='open-session')`)), q5Reqs.map((q: any) => q.path));
    check('Q5:no-open-session-in-task-view', await guest<boolean>('panel', `return !d.querySelector('${art} ul.ap-items [data-testid^="open-session"]')`));
    // Unverified binding resets the List filter and removes borrowed host names.
    await setUnfinished('panel', true);
    const holdBinding = async (verified: boolean) => {
      await evaluate(`qa.hold={surface:'panel',path:'/v1/plan',plan:'P-focus',once:true};qa.binding={sourceId:'source-focus',verified:${verified}};true`);
      await wait('panel', `qa.held.length>0&&d.querySelector('[data-testid="detail-loading"]')&&!d.querySelector('${art} .ap-tasks[data-complete]')`, 'changed binding retires detail', 15_000);
      await evaluate(`qa.release();true`);
    };
    await holdBinding(false);
    await prepareProgress('panel');
    await progressUi.expand('panel', 'L');
    await wait('panel', `d.querySelector('[data-testid="readiness-link-L"]')?.textContent.includes('Session B')`, 'unverified binding removes borrowed host name', 15_000);
    check('Q5:unverified-binding-plain-labels', await fmode('panel') === 'all' && await guest('panel', `return d.querySelector('[data-testid="readiness-link-L"]')?.textContent.includes('Session B')&&!/Planner session|Review session/.test(d.querySelector('${art}').textContent)`));
    await wait('page', `![...d.querySelectorAll('[data-testid^="plan-row-"]')].some(n=>/Planner session|Review session|Many session|Scale session/.test(n.textContent))`, 'board rows plain while unverified', 15_000);
    results.push({ id: 'Q5:unverified-binding-board-rows-plain', pass: true });
    await context('B');
    await prepareProgress('panel');
    const unverifiedSessions = await readSessions('panel');
    check('Q5:unverified-binding-helping-session-plain', /Session A/.test(unverifiedSessions) && !/Planner session|Review session/.test(unverifiedSessions));
    await context('A');
    await holdBinding(true);
    await prepareProgress('panel');
    await progressUi.expand('panel', 'L');
    await wait('panel', `d.querySelector('${art} [data-testid="readiness-link-L"]')?.textContent.includes('Review session')`, 'binding verified again', 15_000);
    // The board adopts the restored binding only on its own next list poll; until then its state
    // still belongs to the unverified authority, and adopting the change legitimately resets that
    // state (as Q5 asserts on the rail). Interacting with the board inside that window would test
    // the reset, not selection stability, so wait for the restored binding here: bound plans' rows
    // show host session titles again (the exact inverse of the plain-rows wait above).
    await wait('page', `[...d.querySelectorAll('[data-testid^="plan-row-"]')].some(n=>/Planner session|Scale session/.test(n.textContent))`, 'board binding verified again', 15_000);
    await evaluate('qa.railAll=true;true');
    await context('B');
    await prepareProgress('panel');
    await wait('panel', `d.querySelector('[data-testid="plan-selector"]')`, 'rail B: plan chooser', 15_000);
    check('Q5:rail-helping-session-bound-keeps-host-title', /Planner session/.test(await readSessions('panel')));
    await choose('panel', '[data-testid="plan-selector"]', 'Other setup focus plan');
    await wait('panel', `d.querySelector('${foreignArt}')`, 'rail foreign plan', 15_000);
    const railForeign = await readSessions('panel');
    check('Q5:rail-helping-session-foreign-plain', /Session A/.test(railForeign) && !/Planner session/.test(railForeign), railForeign);
    await choose('panel', '[data-testid="plan-selector"]', 'Focus controls example');
    await wait('panel', `d.querySelector('${art}')`, 'rail back to the bound plan');
    await evaluate('qa.railAll=false;true');
    await context('A');
    await prepareProgress('panel');
    await wait('panel', `d.querySelector('${art} .ap-tasks[data-complete]')`, 'rail A again', 15_000);
    // ================================================================ Q8 controlled revision-change-during-load windows (Q10 in the browser)
    // Frames: rail (session S), Work Status (session S) and board, all reading the 1,000-item plan (50 detail pages).
    // Detail requests are classified from each frame's request stream: a first page directly after a
    // continuation that answered another revision is an internal restart (source.ts); any other first
    // page is a controller read start. Repaints are forced with live-session pulses meanwhile.
    const SP = 'P-scale';
    const sleep = (ms: number) => evaluate(`new Promise(r=>setTimeout(r,${ms}))`);
    const quiet = async (plan: string, ms = 1500, held = 0) => {
      for (const end = Date.now() + 25_000; Date.now() < end;) {
        const last = await evaluate<number>(`Math.max(0,...qa.requests.filter(q=>q.path==='/v1/plan'&&q.query?.plan==='${plan}').map(q=>q.at))`);
        if ((await hostNow()) - last > ms && (await evaluate<number>('qa.held.length')) <= held) return;
        await sleep(250);
      }
      const t = await hostNow();
      const recent = (await requests(`q.path==='/v1/plan'&&q.query?.plan==='${plan}'`)).filter((q: any) => q.at >= t - 3000);
      throw new Error(`detail reads of ${plan} did not settle: ${JSON.stringify({ held: await evaluate('qa.held.length'), recent: recent.reduce((o: any, q: any) => { const k = `${q.surface}:${q.query?.cursor ? 'page' : 'first'}:r${q.revision}`; o[k] = (o[k] ?? 0) + 1; return o; }, {}), listRev: await evaluate(`qa.plan('${plan}').summary.revision`) })}`);
    };
    const classify = (reqs: any[]) => {
      let readStarts = 0, restarts = 0, pages = 0, current: number | null = null, prev: any = null;
      // Compact stream signature: F<revision> per first page, P×n per run of continuation pages.
      const sig: string[] = [];
      for (const q of reqs) {
        if (q.query?.cursor) { const m = /^P×(\d+)$/.exec(sig.at(-1) ?? ''); if (m) sig[sig.length - 1] = `P×${Number(m[1]) + 1}`; else sig.push('P×1'); } else sig.push(`F${q.revision ?? '?'}`);
        if (!q.query?.cursor) {
          if (prev?.query?.cursor && prev.revision !== undefined && current !== null && prev.revision !== current) restarts++; else readStarts++;
          current = q.revision ?? null;
        } else pages++;
        prev = q;
      }
      return { readStarts, restarts, pages, stream: sig.join(' ') };
    };
    const streams = async (plan: string, mark: number) => {
      const reqs = (await requests(`q.path==='/v1/plan'&&q.query?.plan==='${plan}'`)).filter((q: any) => q.at >= mark).sort((a: any, b: any) => a.at - b.at);
      return Object.fromEntries(['panel', 'status', 'page'].map((s) => [s, classify(reqs.filter((q: any) => q.surface === s))]));
    };
    const pulses = async (n: number, from = 0) => { for (let i = 0; i < n; i++) { await evaluate(`qa.pulse(${from + i});true`); await sleep(100); } };
    const setHidden = (s: string, hidden: boolean) => guest(s, hidden
      ? `Object.defineProperty(d,'visibilityState',{configurable:true,get:()=>'hidden'});d.dispatchEvent(new Event('visibilitychange'));return true`
      : `delete d.visibilityState;d.dispatchEvent(new Event('visibilitychange'));return true`);
    const edit = (plan: string, k: number) => evaluate<number>(`qa.update('${plan}',p=>{p.items.find(i=>i.id==='ST${200 + k}').title='Storm edit ${k}'})`);
    const heldBy = (s: string) => `qa.held.some(h=>h.surface==='${s}')`;
    await evaluate(`qa.theme('light');true`);
    await show('panel', 360);
    await context('S');
    await prepareProgress('panel');
    await wait('panel', `d.querySelectorAll('${onlyRows}').length===990`, 'rail scale plan', 20_000);
    await show('page', 1100);
    await click('page', '[data-testid="plan-row-P-scale"]');
    await prepareProgress('page');
    await wait('page', `d.querySelectorAll('${onlyRows}').length===990`, 'board scale plan', 20_000);
    await instrument('status');
    const stormWindows: Record<string, unknown>[] = [];
    let editNo = 0;
    const stormWindow = async (name: string, mode: 'lagging-list' | 'superseded-reply', hiddenStatus: boolean) => {
      await quiet(SP);
      for (const s of ['panel', 'page', 'status']) await paints(s);
      const mark = await hostNow();
      const start = await evaluate<number>(`qa.plan('${SP}').summary.revision`);
      if (hiddenStatus) await setHidden('status', true);
      const frames = hiddenStatus ? ['panel', 'page'] : ['panel', 'page', 'status'];
      let announced = 0;
      if (mode === 'lagging-list') {
        // r1 is announced; while its reads are mid-flight the service moves to r2 and the list keeps announcing r1.
        await evaluate(`qa.hold={path:'/v1/plan',cursor:true,plan:'${SP}'};true`);
        await edit(SP, editNo++); announced++;
        for (const s of frames) await wait(s, heldBy(s), `${name}: ${s} read in flight`, 10_000);
        await evaluate(`qa.hold=null;qa.lag['${SP}']=JSON.parse(JSON.stringify(qa.plan('${SP}').summary));true`);
        await edit(SP, editNo++);
        await evaluate('qa.release()');
        await pulses(20, editNo * 100);
        await sleep(4500); // the lagging list is polled at least twice more
        await evaluate(`delete qa.lag['${SP}'];true`); announced++;
      } else {
        // r1's first page is held with its own (older) revision; r2 is announced before that superseded reply lands.
        await evaluate(`qa.hold={path:'/v1/plan',cursor:false,plan:'${SP}',eager:true};true`);
        await edit(SP, editNo++); announced++;
        for (const s of frames) await wait(s, heldBy(s), `${name}: ${s} first page held`, 10_000);
        await evaluate('qa.hold=null;true');
        await edit(SP, editNo++); announced++;
        await pulses(20, editNo * 100);
        await sleep(1500);
        await evaluate('qa.release()');
      }
      await pulses(10, editNo * 100 + 50);
      await sleep(4000);
      let hiddenRequests: number | null = null;
      if (hiddenStatus) {
        hiddenRequests = (await requests(`q.surface==='status'`)).filter((q: any) => q.at >= mark).length;
        await setHidden('status', false);
        await sleep(4000);
      }
      await quiet(SP);
      const counts = await streams(SP, mark);
      const painted = Object.fromEntries(await Promise.all(['panel', 'page', 'status'].map(async (s) => [s, (await paints(s)).length])));
      const end = await evaluate<number>(`qa.plan('${SP}').summary.revision`);
      const entry = { window: name, mode, hiddenStatus, revisions: `${start}→${end}`, announcedRevisionChanges: announced, perFrame: counts, repaintsPerFrame: painted, statusRequestsWhileHidden: hiddenRequests };
      stormWindows.push(entry);
      for (const s of ['panel', 'page', 'status']) {
        const k = counts[s];
        // A hidden frame observes at most the latest change once it is shown again.
        const observed = hiddenStatus && s === 'status' ? 1 : announced;
        check(`Q8:storm-${name}-${s}-reads-bounded`, k.readStarts >= 1 && k.readStarts <= observed && k.restarts <= 3 * k.readStarts && k.pages <= 49 * (k.readStarts + k.restarts), { ...k, observed, repaints: painted[s] });
      }
      if (hiddenStatus) check(`Q8:storm-${name}-hidden-status-silent`, hiddenRequests === 0, hiddenRequests);
      check(`Q8:storm-${name}-repaints-forced`, painted.panel >= 10, painted);
      check(`Q8:storm-${name}-converged`, await guest<boolean>('panel', `return d.querySelector('article[data-testid="plan-${SP}"]')?.dataset.revision==='${end}'&&d.querySelectorAll('${onlyRows}').length===990`)
        && await guest<boolean>('page', `return d.querySelector('article[data-testid="plan-${SP}"]')?.dataset.revision==='${end}'`));
    };
    await stormWindow('lagging-list', 'lagging-list', false);
    await stormWindow('superseded-reply', 'superseded-reply', false);
    await stormWindow('hidden-work-status', 'lagging-list', true);
    requestFacts.stormWindows = stormWindows;

    // ================================================================ Q6 races and changing structure
    const scaleArt = `article[data-testid="plan-${SP}"]`;
    const race: Record<string, unknown> = {};
    // Held page 2 of the old authority, then a colliding-ID authority change; the old reply lands last.
    await show('panel', 360);
    for (const variant of ['store', 'account', 'session'] as const) {
      await quiet(SP);
      await wait('panel', `d.querySelector('${scaleArt} .ap-tasks[data-complete]')`);
      await setUnfinished('panel', false);
      if (!await guest('panel', `return d.querySelector('${doneFold}').open`)) await click('panel', `${doneFold} > summary`);
      await wait('panel', `d.querySelector('${doneFold}').open`, 'Done expanded before old authority loses ownership');
      await setUnfinished('panel', true);
      await evaluate(`qa.hold={surface:'panel',path:'/v1/plan',cursor:true,plan:'${SP}',eager:true,once:true};true`);
      await edit(SP, editNo++);
      await wait('panel', heldBy('panel'), `${variant}: page 2 held`, 10_000);
      if (variant === 'store') await evaluate(`qa.store=qa.store==='store-focus'?'store-focus-2':'store-focus';true`);
      if (variant === 'account') { await evaluate(`qa.account=qa.account==='fixture'?'fixture-2':'fixture';true`); await context('S'); }
      if (variant === 'session') { await context('A'); await sleep(300); await context('S'); }
      const now = await evaluate<number>(`qa.plan('${SP}').summary.revision`);
      await progressUi.list('panel', { id: SP, source: 'source-focus' });
      await wait('panel', `d.querySelector('${scaleArt}')?.dataset.revision==='${now}'&&d.querySelector('${scaleArt} .ap-tasks[data-complete]')`, `${variant}: replacement detail accepted`, 25_000);
      await prepareProgress('panel');
      await wait('panel', `d.querySelector('${scaleArt}')?.dataset.revision==='${now}'&&d.querySelectorAll('${onlyRows}').length===990&&d.querySelector('${unfinished}')?.getAttribute('aria-pressed')==='false'`, `${variant}: new authority painted`, 25_000);
      await quiet(SP, 1500, 1);
      const rel = await hostNow();
      await evaluate('qa.release()');
      await sleep(2000);
      const after = (await requests(`q.surface==='panel'&&q.path==='/v1/plan'&&q.query?.plan==='${SP}'`)).filter((q: any) => q.at >= rel).length;
      const state = await guest('panel', `const a=d.querySelector('${scaleArt}');return {unfinished:d.querySelector('${unfinished}').getAttribute('aria-pressed'),doneOpen:a.querySelector('${doneFold}').open,rows:d.querySelectorAll('${onlyRows}').length,error:!!a.querySelector('[data-testid="detail-loading"]'),hidden:a.querySelectorAll('li[hidden]').length}`);
      race[`authority-${variant}`] = { requestsAfterOldReply: after, ...state };
      check(`Q6:${variant}-change-retires-held-read`, after === 0 && state.rows === 990 && !state.error, race[`authority-${variant}`]);
      check(`Q6:${variant}-change-no-cross-authority-reading`, state.unfinished === 'false' && state.doneOpen === false && state.hidden === 0, state);
      check(`Q6:${variant}-counts`, same(await counts('panel'), ['198', '792', '594', '198']));
    }
    await evaluate(`qa.store='store-focus';qa.account='fixture';true`);
    await context('S');
    await quiet(SP);

    // Reparent and remove a focused task; preserve the List anchor and any explicit focus move.
    await context('A');
    await prepareProgress('panel');
    await wait('panel', `d.querySelector('${art} .ap-tasks[data-complete]')`, 'P-focus again');
    const rev = () => evaluate<number>(`qa.plan('P-focus').summary.revision`);
    const repainted = async (what: string) => { const r = await rev(); await wait('panel', `d.querySelector('${art}')?.dataset.revision==='${r}'&&d.querySelector('${art} .ap-tasks[data-complete]')`, what, 15_000); await frameRaf('panel'); };
    const active = () => guest<string>('panel', `const a=d.activeElement;return a?.matches('.ap-tasks-h')?'tasks':a?.tagName==='SUMMARY'?'summary:'+a.parentElement.dataset.testid:a?.dataset?.testid??a?.closest('[data-testid]')?.dataset.testid??a?.tagName`);
    await progressUi.expand('panel', 'U');
    await guest('panel', `d.querySelector('${art} [data-testid="item-U"]').focus({preventScroll:true});return true`);
    await evaluate(`qa.update('P-focus',p=>{p.items.find(i=>i.id==='U').parentId='Z';p.summary.structuralRevision++});true`);
    await repainted('U reparented');
    check('Q6:reparented-focus-survives', await active() === 'item-U' && await guest<boolean>('panel', `return d.querySelector('${art} [data-testid="task-facts-U"]')?.textContent.includes('GroupShip')`), await active());
    if (await guest('panel', `return d.querySelector('${doneFold}').open`)) await click('panel', `${doneFold} > summary`);
    await wait('panel', `!d.querySelector('${doneFold}').open`);
    await guest('panel', `d.querySelector('${art} [data-testid="item-U"]').focus({preventScroll:true});return true`);
    // Notice insertion may legitimately change scrollTop to preserve the reading position.
    // Row anchoring applies to a scrolled reader. Give the short fixture room to
    // scroll, then measure the first visible row rather than the document offset.
    await evaluate(`frame('panel').style.height='500px';true`);
    await wait('panel', `w.innerHeight===500`, 'short rail for anchor check');
    await guest('panel', `d.scrollingElement.scrollTop=24;return true`);
    const anchorBefore = await guest<{ id: string; top: number; scroll: number } | null>('panel', `for(const row of d.querySelectorAll('${art} ul.ap-items li[data-testid]')){const line=row.querySelector(':scope > .ap-item, :scope > details > summary')??row,r=line.getBoundingClientRect();if(r.height>0&&r.bottom>0&&r.top<d.documentElement.clientHeight)return {id:row.dataset.testid,top:r.top,scroll:d.scrollingElement.scrollTop}}return null`);
    if (!anchorBefore?.scroll) throw Error('Removal fixture must start scrolled with a visible task anchor');
    await evaluate(`qa.update('P-focus',p=>{p.items=p.items.filter(i=>i.id!=='U');p.items.push({id:'NG',title:'New follow-up group',kind:'group',status:'pending'},{id:'NT',title:'New follow-up task',kind:'task',status:'pending',parentId:'NG'});p.summary.structuralRevision++});true`);
    await repainted('U removed, NG added');
    const fallback = await guest('panel', `const row=[...d.querySelectorAll('${art} ul.ap-items li[data-testid]')].find(n=>n.dataset.testid===${javascriptLiteral(anchorBefore?.id ?? '')}),line=row?.querySelector(':scope > details > summary')??row,r=line?.getBoundingClientRect(),sc=d.scrollingElement;return {notice:d.querySelector('${art} [data-testid="focus-notice"]').textContent,newTask:!!d.querySelector('[data-testid="item-NT"]')?.checkVisibility(),doneOpen:d.querySelector('${doneFold}').open,top:sc.scrollTop,max:sc.scrollHeight-sc.clientHeight,anchorTop:r?.height?r.top:null}`);
    race.removedFocus = { active: await active(), ...fallback, anchorBefore };
    const requiredScroll = anchorBefore !== null && fallback.anchorTop !== null ? fallback.top + fallback.anchorTop - anchorBefore.top : null;
    const clampedScroll = requiredScroll === null ? null : Math.max(0, Math.min(fallback.max, requiredScroll));
    check('Q6:removed-focus-falls-back-to-Tasks', await active() === 'tasks' && /removed, so focus moved to Tasks/i.test(fallback.notice) && clampedScroll !== null && Math.abs(fallback.top - clampedScroll) < 2, race.removedFocus);
    check('Q6:new-task-visible-old-fold-kept', fallback.newTask && !fallback.doneOpen, fallback);
    await shot('panel', 'focus-fallback', null);
    await evaluate(`frame('panel').style.height='760px';true`);
    await setUnfinished('panel', true);
    const oldTaskOrder = await guest<string[]>('panel', `return [...d.querySelectorAll('${art} li[data-testid^="item-"]')].filter(n=>n.getClientRects().length>0&&!n.hidden).map(n=>n.dataset.testid)`);
    const oldIndex = oldTaskOrder.indexOf('item-N');
    if (oldIndex < 0) throw Error('N must be shown in the old reading order');
    await guest('panel', `d.querySelector('${art} [data-testid="item-N"]').focus({preventScroll:true});return true`);
    await evaluate(`qa.update('P-focus',p=>{p.items.find(i=>i.id==='N').status='done'});true`);
    await repainted('N done');
    const neighbors = await guest<string[]>('panel', `const rows=${javascriptLiteral(oldTaskOrder)},shown=id=>{const n=d.querySelector('${art} [data-testid="'+id+'"]');return n&&!n.hidden&&n.getClientRects().length>0};return [rows.slice(${oldIndex + 1}).find(shown),rows.slice(0,${oldIndex}).reverse().find(shown)].filter(Boolean)`);
    const fallbackTask = await active();
    check('Q6:matching-task-done-hides-and-falls-back', await guest<boolean>('panel', `return d.querySelector('${art} [data-testid="item-N"]').hidden`) && neighbors.includes(fallbackTask ?? ''), { fallbackTask, neighbors, oldTaskOrder });
    await guest('panel', `d.querySelector('${unfinished}').focus();return true`);
    await evaluate(`qa.update('P-focus',p=>{p.items.find(i=>i.id==='L').title='Label the release (edited)'});true`);
    await repainted('L edited');
    check('Q6:user-moved-focus-wins', await guest<boolean>('panel', `return d.activeElement===d.querySelector('${unfinished}')`));
    // Loading gap: focus parks at Tasks, never "no matches"; it returns when complete detail lands.
    await guest('panel', `d.querySelector('${art} [data-testid="item-L"]').focus({preventScroll:true});return true`);
    await evaluate(`qa.hold={surface:'panel',path:'/v1/plan',cursor:false,plan:'P-focus',once:true};true`);
    await evaluate(`qa.update('P-focus',p=>{p.items.find(i=>i.id==='X').title='Cross-check the artifacts (edited)'});true`);
    await wait('panel', heldBy('panel'), 'P-focus detail held', 10_000);
    await wait('panel', `d.querySelector('${art} [data-testid="detail-loading"]')`, 'loading paint');
    const loading = await guest('panel', `const a=d.querySelector('${art}');return {controls:!!d.querySelector('${unfinished}'),empty:!!a.querySelector('[data-testid="focus-empty"]'),noMatch:/No tasks match/.test(a.textContent),readiness:a.querySelector('[data-testid="detail-loading"]')&&!a.querySelector('.ap-tasks[data-complete]')?'loading':null,parked:d.activeElement?.matches('.ap-tasks-h'),counts:d.querySelector('[data-testid="counts"]').dataset.total}`);
    race.loading = loading;
    check('Q6:loading-never-claims-no-matches', !loading.controls && !loading.empty && !loading.noMatch && loading.readiness === 'loading' && loading.parked === true, loading);
    await shot('panel', 'loading', `${art} .ap-tasks`);
    await evaluate('qa.release()');
    await repainted('P-focus loaded');
    check('Q6:parked-focus-returns', await active() === 'item-L' && await fmode('panel') === 'unfinished', await active());
    // Detail error: an error state with retry, never "no matches"; the next list refresh recovers it.
    await evaluate(`qa.fail={plan:'P-focus'};qa.update('P-focus',p=>{p.items.find(i=>i.id==='R').title='Request the review (edited)'});true`);
    await wait('panel', `/could not be loaded/.test(d.querySelector('${art} [data-testid="detail-loading"]')?.textContent??'')`, 'detail error', 15_000);
    check('Q6:error-never-claims-no-matches', await guest<boolean>('panel', `const a=d.querySelector('${art}');return !d.querySelector('${unfinished}')&&!/No tasks match/.test(a.textContent)&&!a.querySelector('.ap-tasks[data-complete]')&&a.querySelector('[data-testid="detail-loading"]')?.textContent.includes('could not be loaded')`));
    await evaluate('qa.fail=null;true');
    await repainted('P-focus recovered');
    // A control kept from a replaced paint does nothing; a missing target in the current paint gives a local notice.
    await progressUi.expand('panel','L');
    await guest('panel', `w.__oldJump=d.querySelector('${art} [data-testid="item-L"] [data-dep="D"] button');return true`);
    await evaluate(`qa.update('P-focus',p=>{p.items.find(i=>i.id==='W').title='Write the migration notes (edited)'});true`);
    await repainted('W edited');
    await guest('panel', `d.querySelector('${unfinished}').focus();return true`);
    const detached = await guest('panel', `const b=w.__oldJump,before=d.querySelector('${art} [data-testid="focus-notice"]').textContent;b.click();return {connected:b.isConnected,stay:d.activeElement===d.querySelector('${unfinished}'),notice:d.querySelector('${art} [data-testid="focus-notice"]').textContent===before}`);
    check('Q6:detached-control-inert', !detached.connected && detached.stay && detached.notice, detached);
    await guest('panel', `d.querySelector('${art} li[data-testid="item-D"]').remove();return true`);
    await progressUi.expand('panel','L');
    await click('panel', `${art} li[data-testid="item-L"] [data-dep="D"] button`);
    check('Q6:missing-target-local-notice', /no longer shown/.test(await guest<string>('panel', `return d.querySelector('${art} [data-testid="focus-notice"]').textContent`)) && await guest<boolean>('panel', `return d.activeElement===d.querySelector('li[data-testid="item-L"] [data-dep="D"] button')&&!d.querySelector('li[data-testid="item-D"]')`));
    await evaluate(`qa.update('P-focus',p=>{p.items=${javascriptLiteral(CORE_ITEMS)};p.summary.structuralRevision++});true`);
    await repainted('P-focus restored');
    // A complete empty detail is not a loading gap: it forgets disclosures and parked focus, so the
    // same IDs coming back start at their defaults and focus stays at the Tasks heading.
    await setUnfinished('panel', false);
    await progressUi.expand('panel', 'D');
    await wait('panel', `d.querySelector('${doneFold}').open`);
    await click('panel', `${doneFold} > summary`); await wait('panel', `!d.querySelector('${doneFold}').open`, 'Done folded by the reader');
    await guest('panel', `d.querySelector('${art} [data-testid="item-W"]').focus({preventScroll:true});return true`);
    const focusedW = await active();
    await evaluate(`qa.update('P-focus',p=>{p.items=[];p.summary.structuralRevision++});true`);
    { const r = await rev(); await wait('panel', `d.querySelector('${art}')?.dataset.revision==='${r}'&&d.querySelector('${art} .ap-tasks[data-complete]')&&/no tasks yet/.test(d.querySelector('${art} .ap-tasks').textContent)`, 'complete empty detail', 15_000); }
    await frameRaf('panel');
    const emptyFocus = await guest<boolean>('panel', `return d.activeElement?.matches('.ap-tasks-h')`);
    await evaluate(`qa.update('P-focus',p=>{p.items=${javascriptLiteral(CORE_ITEMS)};p.summary.structuralRevision++});true`);
    await repainted('same IDs reintroduced');
    const back = await guest('panel', `return {doneOpen:d.querySelector('${doneFold}').open,heading:d.activeElement?.matches('.ap-tasks-h'),active:d.activeElement?.dataset?.testid??null}`);
    race.emptyThenSameIds = { focusedBefore: focusedW, focusAtTasksWhenEmpty: emptyFocus, ...back };
    results.push({ id: 'Q6:complete-empty-detail-not-a-loading-gap', pass: focusedW === 'item-W' && emptyFocus && back.doneOpen && back.heading === true && back.active !== 'item-W', detail: race.emptyThenSameIds });
    // Narrow board: explicit selection reveals once, a jump scrolls once, a poll scrolls nowhere.
    await show('page', 360);
    await evaluate(`frame('page').style.height='430px';true`);
    await wait('page', `w.innerHeight===430`, 'short narrow board');
    await click('page', '[data-testid="plan-row-P-many"]');
    await prepareProgress('page');
    await evaluate(`qa.update('P-many',p=>{p.items.find(i=>i.id==='K8').dependencies=['K1']});true`);
    await wait('page', `d.querySelector('article[data-testid="plan-P-many"]')?.dataset.revision===String(qa.plan('P-many').summary.revision)&&d.querySelector('article[data-testid="plan-P-many"] .ap-tasks[data-complete]')`);
    await frameRaf('page');
    await progressUi.expand('page', 'K8');
    await click('page', '[data-testid="item-K8"] [data-dep="K1"] button');
    await wait('page', `d.activeElement?.dataset.testid==='item-K1'`, 'narrow jump K1');
    await frameRaf('page');
    const jumpTop = await guest<number>('page', `return d.scrollingElement.scrollTop`);
    const rowTop = () => guest<number>('page', `return Math.round(d.querySelector('[data-testid="item-toggle-K1"] > summary').getBoundingClientRect().top)`);
    const k1Before = await rowTop();
    await paints('page');
    await evaluate(`qa.update('P-many',p=>{p.items.find(i=>i.id==='K8').title='Afterwards (edited again)'});true`);
    await wait('page', `d.querySelector('[data-testid="item-K8"]')?.textContent.includes('edited again')`, 'P-many poll', 15_000);
    await frameRaf('page');
    race.narrow = { jumpTop, afterPoll: await guest<number>('page', `return d.scrollingElement.scrollTop`), active: await guest<string>('page', `return d.activeElement?.dataset.testid`), k1Before, k1After: await rowTop(), paints: (await paints('page')).map((x) => x.rows), height: await guest<number>('page', `return d.scrollingElement.scrollHeight`) };
    // The reading anchor keeps the target row's viewport position (raw scroll may change when content above it changes height).
    check('Q6:narrow-select-jump-poll-no-rescroll', Math.abs((race.narrow as any).k1After - k1Before) < 2 && (race.narrow as any).active === 'item-K1' && (race.narrow as any).afterPoll > 50, race.narrow);
    // Reading expanded facts: changing prerequisite-body height must not anchor a different,
    // offscreen task instead of the facts the reader is actually looking at.
    {
      await show('panel', 360);
      await context('A');
      await prepareProgress('panel');
      await wait('panel', `d.querySelector('${art} .ap-tasks[data-complete][data-readiness="ready"]')`, 'rail P-focus readiness');
      await progressUi.expand('panel','B1');
      await evaluate(`frame('panel').style.height='240px';true`);
      await wait('panel', `w.innerHeight===240`, 'short rail frame for expanded facts');
      await guest('panel', `d.activeElement?.blur?.();d.querySelector('${art} [data-testid="needs-you-facts-B1"]').scrollIntoView({block:'start'});return true`);
      await frameRaf('panel');
      const view = () => guest<{ top: number; section: number; ref: number; readiness: number; firstTask: number; viewport: number }>('panel', `const a=d.querySelector('${art}'),facts=a.querySelector('[data-testid="needs-you-facts-B1"]');return {top:d.scrollingElement.scrollTop,section:facts.getBoundingClientRect().top,ref:facts.firstElementChild.getBoundingClientRect().top,readiness:facts.getBoundingClientRect().height,firstTask:a.querySelector('[data-testid="item-toggle-N"] > summary').getBoundingClientRect().top,viewport:d.documentElement.clientHeight}`);
      const steps: Record<string, unknown>[] = [];
      const before = await view();
      check('Q6:readiness-in-view-precondition', before.top > 0 && Math.abs(before.section) < 2 && before.firstTask >= before.viewport, before);
      for (const [what, deps] of [['added', ['D', 'W', 'X']], ['removed', []]] as const) {
        const prev = await view();
        await evaluate(`qa.update('P-focus',p=>{p.items.find(i=>i.id==='B1').dependencies=${javascriptLiteral(deps)}});true`);
        await wait('panel', `d.querySelector('${art}')?.dataset.revision===String(qa.plan('P-focus').summary.revision)&&d.querySelector('${art} .ap-tasks[data-readiness="ready"]')`, `prerequisite facts ${what}`, 15_000);
        await frameRaf('panel');
        const next = await view();
        steps.push({ what, before: prev, after: next });
        check(`Q6:readiness-height-change-no-shift-${what}`, Math.abs(next.readiness - prev.readiness) > 10 && Math.abs(next.top - prev.top) < 2 && Math.abs(next.ref - prev.ref) < 2, { prev, next });
      }
      race.readinessInView = steps;
      await show('panel', 360);
    }
    requestFacts.race = race;

    // ================================================================ Q7 widths, themes, motion, zoom/reflow and states
    const visual: Record<string, unknown> = {};
    // Rail 280, dark: the current List filter indicates its state and fits with the view buttons.
    await evaluate(`qa.theme('dark');true`);
    await show('panel', 280);
    await context('A');
    await prepareProgress('panel');
    await setUnfinished('panel', true);
    check('Q7:rail-280-active-filter-apparent', await fmode('panel') === 'unfinished' && await guest<boolean>('panel', `return /Unfinished/.test(d.querySelector('${art} [data-testid="focus-summary"]').textContent)`));
    await shot('panel', 'rail-280-dark');
    // Board 360 light and 1100 dark.
    await evaluate(`qa.theme('light');true`);
    await show('page', 360);
    await click('page', '[data-testid="plan-row-P-focus"][data-source="source-focus"]');
    await prepareProgress('page');
    await setUnfinished('page', true);
    await shot('page', 'page-360-light');
    await evaluate(`qa.theme('dark');true`);
    await show('page', 1100);
    check('Q7:board-resize-keeps-unfinished', await fmode('page') === 'unfinished');
    await shot('page', 'page-1100-dark');
    // Closed lifecycles: same predicates, historical wording, no readiness or motion; long untrusted titles wrap as text.
    await evaluate(`qa.theme('light');true`);
    const closedArt = 'article[data-testid="plan-P-closed"]';
    await click('page', '[data-testid="plan-row-P-closed"]');
    await prepareProgress('page');
    await setUnfinished('page', true);
    const closed = await guest('page', `const a=d.querySelector('${closedArt}'),working=a.querySelector('[data-testid="progress-group-now"]');return {matched:[...a.querySelectorAll('li[data-focus="match"]')].map(n=>n.dataset.testid).sort(),readiness:!!a.querySelector('.ap-tasks[data-readiness="ready"]'),motion:a.dataset.motion??null,lead:working?.querySelector('h4')?.textContent==='In progress'&&!!working.querySelector('[data-testid="item-C2"][data-status="working"]'),markup:d.querySelectorAll('.ap-trow-title *, .ap-plan-title *').length,literal:/<b>not markup<\\/b>/.test(a.textContent),animations:d.getAnimations().length}`);
    visual.cancelled = closed;
    check('Q7:closed-cancelled-reading-controls', same(closed.matched, ['item-C2', 'item-C3', 'item-C4']) && !closed.readiness && closed.motion === null && closed.lead && closed.markup === 0 && closed.literal && closed.animations === 0, closed);
    await shot('page', 'closed-unfinished');
    await click('page', '[data-testid="plan-row-P-finished"]');
    await prepareProgress('page');
    await setUnfinished('page', true);
    await wait('page', `d.querySelector('article[data-testid="plan-P-finished"] [data-testid="focus-empty"]')`, 'finished: no unfinished matches');
    check('Q7:closed-finished-no-matches-state', await guest<boolean>('page', `const a=d.querySelector('article[data-testid="plan-P-finished"]');return !!a.querySelector('[data-testid="focus-clear"]')&&!a.querySelector('li[data-focus="match"]')&&d.querySelector('[data-testid="counts"]').dataset.done==='2'`));
    await click('page', '[data-testid="plan-row-P-failed"]');
    await prepareProgress('page');
    await setUnfinished('page', true);
    check('Q7:closed-failed-keeps-unfinished-records', same(await guest('page', `return [...d.querySelectorAll('article[data-testid="plan-P-failed"] li[data-focus="match"]')].map(n=>n.dataset.testid).sort()`), ['item-C2', 'item-C3', 'item-C4']) && await guest<number>('page', `return d.querySelectorAll('article[data-testid="plan-P-failed"] li[data-status="blocked"]:not([hidden])').length`) === 2);
    // Empty and group-only plans (360 dark).
    await evaluate(`qa.theme('dark');true`);
    await show('page', 360);
    await click('page', '[data-testid="plan-row-P-empty"]');
    await prepareProgress('page');
    await wait('page', `d.querySelector('article[data-testid="plan-P-empty"] .ap-tasks')&&!d.querySelector('article[data-testid="plan-P-empty"] [data-testid="detail-loading"]')`, 'empty plan');
    check('Q7:empty-plan-honest', await guest<boolean>('page', `const a=d.querySelector('article[data-testid="plan-P-empty"]');return /This plan has no tasks yet/.test(a.textContent)&&!a.querySelector('[data-testid="focus-controls"]')`));
    await shot('page', 'empty', 'article[data-testid="plan-P-empty"]');
    await click('page', '[data-testid="plan-row-P-groups"]');
    await prepareProgress('page');
    await setUnfinished('page', true);
    check('Q7:group-only-plan-honest', await guest<boolean>('page', `const a=d.querySelector('article[data-testid="plan-P-groups"]');return !!a.querySelector('[data-testid="focus-no-tasks"]')&&!a.querySelector('[data-testid="focus-empty"]')&&a.querySelector('[data-testid="group-Y0"]').hidden`));
    await setUnfinished('page', false);
    await wait('page', `!d.querySelector('article[data-testid="plan-P-groups"] [data-testid="group-Y0"]').hidden`, 'groups shown again');
    await shot('page', 'group-only', 'article[data-testid="plan-P-groups"]');
    // A task-parent's own people remain source-safe and once in its expanded facts.
    const relayArt = (source: string) => `article[data-testid="plan-P-relay"][data-source="${source}"]`;
    const openReport = async (s: string, a: string) => {
      const fold = `${a} [data-testid="task-report-TP"]`;
      await wait(s, `d.querySelector('${fold}')`, 'the fold about the report');
      if (!await guest<boolean>(s, `return d.querySelector('${fold}').open`)) await click(s, `${fold} > summary`);
      await wait(s, `d.querySelector('${fold}')?.open`, 'the fold about the report opened');
    };
    const relayFacts = (s: string, a: string) => guest<Record<string, any>>(s, `const a=d.querySelector('${a}'),facts=a.querySelector('[data-testid="task-facts-TP"]'),fold=a.querySelector('[data-testid="task-report-TP"]'),r=fold.querySelector('[data-report="parent-relay"]');return {open:a.querySelector('[data-testid="item-toggle-TP"]').open&&fold.open,count:a.querySelectorAll('[data-testid="item-TP"] [data-report="parent-relay"]').length,inFacts:!!r,visible:!!r?.checkVisibility(),relay:r?.textContent??'',chip:a.querySelector('[data-testid="task-assignee-TP"]')?.textContent??'',summary:facts.textContent+fold.textContent}`);
    await click('page', '[data-testid="plan-row-P-relay"][data-source="source-focus-other"]');
    await prepareProgress('page');
    await wait('page', `d.querySelector('${relayArt('source-focus-other')} [data-testid="item-toggle-TP"]')`, 'foreign relay plan');
    await progressUi.expand('page','TP');
    await openReport('page', relayArt('source-focus-other'));
    const foreignParent = await relayFacts('page', relayArt('source-focus-other'));
    visual.taskParentForeign = foreignParent;
    check('Q5:task-parent-relay-foreign-source-safe', foreignParent.open && foreignParent.count === 1 && foreignParent.inFacts && foreignParent.visible && foreignParent.relay === 'Session A, relayed for Session C'
      && /Session B/.test(foreignParent.chip) && /from another OpenCode setup/.test(foreignParent.chip) && !/Planner session|Review session/.test(foreignParent.summary), foreignParent);
    await show('panel', 280);
    await context('C');
    await progressUi.list('panel');
    await wait('panel', `d.querySelector('${art} .ap-tasks[data-complete]')`, 'rail C complete tasks');
    await progressUi.expand('panel', 'B1');
    await wait('panel', `d.querySelector('[data-testid="plan-selector"]')&&d.querySelector('[data-testid="task-assignee-B1"][data-assignment="selected"]')`, 'rail C plan selector', 15_000);
    await choose('panel', '[data-testid="plan-selector"]', 'Relay on a task-parent');
    await prepareProgress('panel');
    await wait('panel', `d.querySelector('${relayArt('source-focus')} [data-testid="item-toggle-TP"]')`, 'rail relay plan', 15_000);
    await progressUi.expand('panel','TP');
    await openReport('panel', relayArt('source-focus'));
    const boundParent = await relayFacts('panel', relayArt('source-focus'));
    visual.taskParentBound = boundParent;
    check('Q5:task-parent-relay-bound-in-expanded-facts', boundParent.open && boundParent.count === 1 && boundParent.inFacts && boundParent.visible && boundParent.relay === 'Planner session, relayed for Session C' && /Review session/.test(boundParent.chip), boundParent);
    await shot('panel', 'task-parent-relay-280-dark', `${relayArt('source-focus')} [data-testid="item-TP"]`);
    await context('A');
    await prepareProgress('panel');
    await wait('panel', `d.querySelector('${art} .ap-tasks[data-complete]')`, 'rail A after relay check', 15_000);
    // Stale list (rail 360 dark): last reported data stays readable and navigable, explicitly qualified.
    await show('panel', 360);
    await evaluate('qa.failList=true;true');
    await wait('panel', `d.querySelector('[data-testid="stale-banner"]')`, 'stale banner', 15_000);
    const stale = await guest('panel', `const a=d.querySelector('${art}');return {controls:!!d.querySelector('${unfinished}'),ready:!!a.querySelector('.ap-tasks[data-readiness="ready"]'),qualified:d.querySelector('[data-testid="stale-banner"]').textContent.includes('may be out of date'),motion:a.dataset.motion??null}`);
    visual.stale = stale;
    check('Q7:stale-qualified-and-readable', stale.controls && stale.ready && stale.qualified && stale.motion === null, stale);
    await shot('panel', 'stale-error', null);
    await progressUi.openAdvancedRail();
    check('Q7:stale-readiness-qualified', await guest('panel', `return !!d.querySelector('[data-testid="advanced-details"] [data-testid="progress-qualifiers"][data-stale="true"] [data-testid="readiness-stale"]')`));
    await evaluate('qa.failList=false;true');
    await wait('panel', `!d.querySelector('[data-testid="stale-banner"]')`, 'fresh again', 15_000);
    check('Q7:recovery-clears-stale-readiness', await guest('panel', `return !!d.querySelector('[data-testid="advanced-details"] [data-testid="progress-qualifiers"][data-readiness="ready"]')&&!d.querySelector('[data-testid="advanced-details"] [data-testid="readiness-stale"]')`));
    await progressUi.closeAdvancedRail();
    // Normal-motion sample: motion only where it already existed; the task view adds none and jumps stay instant.
    await c.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
    await evaluate(`qa.theme('light');true`);
    await show('page', 1100);
    await click('page', '[data-testid="plan-row-P-many"]');
    await prepareProgress('page');
    await frameRaf('page');
    await progressUi.expand('page', 'K8');
    await click('page', '[data-testid="item-K8"] [data-dep="K1"] button');
    await wait('page', `d.activeElement?.dataset.testid==='item-K1'`, 'normal-motion prerequisite reveal');
    const motion = await guest('page', `const a=d.querySelector('article[data-testid="plan-P-many"]'),r=d.activeElement.getBoundingClientRect();return {reduced:w.matchMedia('(prefers-reduced-motion: reduce)').matches,motion:a.dataset.motion??null,planAnimations:d.getAnimations().length,taskViewAnimations:d.getAnimations().filter(x=>!(x instanceof w.CSSTransition)&&(x.effect?.target?.closest?.('.ap-focus')||x.effect?.target?.matches?.('li[data-nav-target],.ap-items li:focus'))).length,kitTransitions:d.getAnimations().filter(x=>x instanceof w.CSSTransition&&x.effect?.target?.closest?.('.ap-focus')).length,animated:[...new Set(d.getAnimations().map(x=>x.effect?.target?.className||x.effect?.target?.tagName))],inView:r.top>=0&&r.bottom<=w.innerHeight}`);
    visual.normalMotion = motion;
    check('Q7:normal-motion-sample', motion.reduced === false && motion.motion === 'on' && motion.taskViewAnimations === 0 && motion.inView, motion);
    await c.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    // 200% zoom as reflow: half the CSS layout width (board 550, rail 180) rendered at device scale 2, same physical capture size.
    await c.send('Emulation.setDeviceMetricsOverride', { width: 640, height: 500, deviceScaleFactor: 2, mobile: false });
    await show('page', 550);
    await click('page', '[data-testid="plan-row-P-focus"][data-source="source-focus"]');
    await prepareProgress('page');
    await progressUi.expand('page', 'L');
    await guest('page', `d.querySelector('${art} [data-testid="item-L"] [data-dep="D"] button').focus();return true`);
    await key('Enter');
    await wait('page', `d.activeElement?.dataset.testid==='item-D'`, 'keyboard reveal at 200%');
    const zoomPage = await guest('page', `return {width:d.documentElement.clientWidth,dpr:w.devicePixelRatio}`);
    await shot('page', 'zoom-200');
    await show('panel', 180);
    await wait('panel', `d.querySelector('${art} .ap-tasks[data-complete]')`);
    const zoomRail = await guest('panel', `return {width:d.documentElement.clientWidth,dpr:w.devicePixelRatio}`);
    await shot('panel', 'zoom-200-rail');
    visual.zoom = { method: 'reflow emulation: CSS layout width halved (board 1100→550, rail 360→180) at deviceScaleFactor 2, same physical capture size', page: zoomPage, rail: zoomRail };
    check('Q7:zoom-200-reflow', zoomPage.width === 550 && zoomPage.dpr === 2 && zoomRail.width === 180, visual.zoom);
    await c.send('Emulation.clearDeviceMetricsOverride');
    requestFacts.visual = visual;
  }

  // ================================================================ Q8: background, foreground, dispose (both modes)
  {
    await show('panel', 360);
    await context('S');
    if (!baseline) await prepareProgress('panel');
    if (!baseline) await prepareProgress('panel');
    await wait('panel', `d.querySelectorAll('${ROWS}').length===${completeRows}`, 'scale again', 20_000);
    const blank = await c.send('Target.createTarget', { url: 'about:blank' });
    await evaluate('new Promise(r=>setTimeout(r,300))');
    let method = 'second browser tab activated';
    let hidden = await guest<string>('panel', `return d.visibilityState`) === 'hidden';
    if (!hidden) {
      // Headless may keep both tabs visible; fall back to the frame's own visibility signal.
      method = 'synthetic visibilitychange (headless kept the tab visible)';
      await guest('panel', `Object.defineProperty(d,'visibilityState',{configurable:true,get:()=>'hidden'});d.dispatchEvent(new Event('visibilitychange'));return true`);
      hidden = true;
    }
    const mark = await hostNow();
    await evaluate('new Promise(r=>setTimeout(r,7000))');
    const whileHidden = (await requests(`q.surface==='panel'`)).filter((q: any) => q.at >= mark).length;
    const back = await hostNow();
    if (method.startsWith('second')) await c.send('Target.activateTarget', { targetId: pageTarget.id });
    else await guest('panel', `delete d.visibilityState;d.dispatchEvent(new Event('visibilitychange'));return true`);
    await c.send('Target.closeTarget', { targetId: blank.targetId });
    await wait('panel', `d.visibilityState==='visible'`, 'visible again');
    await evaluate('new Promise(r=>setTimeout(r,1500))');
    const afterVisible = (await requests(`q.surface==='panel'`)).filter((q: any) => q.at >= back).length;
    requestFacts.hidden = { method, requestsWhileHidden7s: whileHidden, requestsWithin1500msOfVisible: afterVisible };
    check('Q8:hidden-polls-nothing', whileHidden === 0, requestFacts.hidden);
    check('Q8:visible-resumes', afterVisible > 0, requestFacts.hidden);
    // Disposal: pagehide stops the frame's reads and its subscriptions.
    const subsBefore = await messages(`m.surface==='panel'&&(m.type==='workspace-subscribe'||m.type==='workspace-unsubscribe')`);
    await guest('panel', `w.dispatchEvent(new Event('pagehide'));return true`);
    const dmark = await hostNow();
    await evaluate('new Promise(r=>setTimeout(r,3500))'); // one poll period
    const disposed = (await requests(`q.surface==='panel'`)).filter((q: any) => q.at >= dmark).length;
    const subsAfter = await messages(`m.surface==='panel'&&(m.type==='workspace-subscribe'||m.type==='workspace-unsubscribe')`);
    const net = (l: any[]) => l.filter((m) => m.type === 'workspace-subscribe').length - l.filter((m) => m.type === 'workspace-unsubscribe').length;
    requestFacts.dispose = { requestsAfterPagehide3500ms: disposed, subscriptionsOpenBefore: net(subsBefore), subscriptionsOpenAfter: net(subsAfter) };
    check('Q8:disposed-frame-reads-nothing', disposed === 0, requestFacts.dispose);
    check('Q8:disposed-frame-releases-subscriptions', net(subsAfter) === 0, requestFacts.dispose);
  }
  const all = await requests();
  requestFacts.totals = all.reduce((o: Record<string, number>, q: any) => { const k = `${q.surface} ${q.method} ${q.path}`; o[k] = (o[k] ?? 0) + 1; return o; }, {});
  const subs = await messages(`m.type==='workspace-subscribe'||m.type==='workspace-unsubscribe'`);
  requestFacts.subscriptions = subs.reduce((o: Record<string, number>, m: any) => { const k = `${m.surface} ${m.type}`; o[k] = (o[k] ?? 0) + 1; return o; }, {});
  check('Q8:no-service-writes', all.every((q: any) => q.method === 'GET'));
  // Bounded synthetic diagnostics only: the first line of any exception or console error.
  const errors = c.events.map((e) => String(e.params.exceptionDetails?.exception?.description ?? e.params.args?.map((a: any) => a.value ?? a.description).join(' ') ?? '').split('\n')[0].slice(0, 200));
  check('Q4:no-guest-exceptions-or-console-errors', errors.length === 0, errors);
  void mode;
} catch (e) {
  failure = e instanceof Error ? e.message : String(e);
} finally {
  cdp?.close();
  // Our own Chromium process group only (its helpers too), never another browser.
  const exited = new Promise((r) => { if (chrome.exitCode !== null) r(null); else chrome.once('exit', r); });
  try { process.kill(-chrome.pid!, 'SIGTERM'); } catch { chrome.kill('SIGTERM'); }
  await exited;
  server.close(); server.closeAllConnections();
  const environment = { evidenceClass: 'synthetic SDK/service, isolated headless Linux Chromium, current guest bundles', browser: browserVersion, reducedMotion: true, nativeHostProof: false };
  if (!failure) failure = results.find(r => !r.pass)?.id ?? null;
  const passed = !failure;
  const performance = { mode: baseline ? 'baseline' : 'candidate', ...environment, passed, failure, measurements: perf, note: 'Diagnostic measurements on one machine; no latency SLA is implied.' };
  writeFileSync(join(artifacts, 'performance.json'), `${JSON.stringify(performance, null, 2)}\n`);
  writeFileSync(join(artifacts, 'request-results.json'), `${JSON.stringify({ mode: performance.mode, ...environment, passed, failure, requests: requestFacts, results: results.filter((r) => r.id.startsWith('Q8:')) }, null, 2)}\n`);
  if (!baseline) writeFileSync(join(artifacts, 'race-results.json'), `${JSON.stringify({ ...environment, passed, failure, assertions: results.filter((r) => r.id.startsWith('Q6:')).length, facts: requestFacts.race ?? null, results: results.filter((r) => r.id.startsWith('Q6:')), screenshots: shots.filter((n) => /focus-fallback|loading/.test(n)) }, null, 2)}\n`);
  if (!baseline) writeFileSync(join(artifacts, 'participant-ui-results.json'), `${JSON.stringify({ ...environment, passed, failure, assertions: results.filter((r) => r.id.startsWith('Q5:')).length, results: results.filter((r) => r.id.startsWith('Q5:')), screenshots: shots.filter((n) => /participant|no-match/.test(n)) }, null, 2)}\n`);
  if (!baseline) writeFileSync(join(artifacts, 'results.json'), `${JSON.stringify({ ...environment, passed, failure, assertions: results.length, results, screenshots: shots }, null, 2)}\n`);
  console.log(JSON.stringify({ mode: performance.mode, passed, assertions: results.length, failure }, null, 2));
  if (!passed) process.exitCode = 1;
  // Chromium helpers may still be flushing the disposable profile right after exit.
  rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
