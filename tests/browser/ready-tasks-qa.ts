// Current-bundle readiness QA in an isolated Chromium with deliberately synthetic SDK/service
// events (ready-tasks-fixture.ts). It starts its own loopback fixture and a headless Chromium
// with a fresh disposable profile, drives real mouse/keyboard input over CDP, and stops only
// what it started. Never attaches to an existing browser or uses a real profile.
// Usage: node --experimental-strip-types tests/browser/ready-tasks-qa.ts --artifacts <dir> [--chromium <path>]
import { javascriptLiteral } from '../../shared/javascript-literal.ts';
import { progressInput } from './progress-qa.ts';
import { boardInput } from './board-qa.ts';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { startReadyFixture } from './ready-tasks-fixture.ts';
import { openPage } from './phone-cdp.ts';

const arg = (name: string) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined; };
const artifacts = arg('--artifacts');
if (!artifacts) throw new Error('usage: ready-tasks-qa.ts --artifacts <dir> [--chromium <path>]');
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
function check(id: string, pass: boolean, detail?: unknown) {
  results.push({ id, pass, ...(detail === undefined ? {} : { detail }) });
  if (!pass) throw new Error(`${id} failed${detail === undefined ? '' : `: ${JSON.stringify(detail)}`}`);
}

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

const profile = mkdtempSync(join(tmpdir(), 'ready-tasks-qa-'));
const { server, port } = await startReadyFixture(0);
const chrome = spawn(findChromium(), ['--headless=new', '--remote-debugging-port=0', '--remote-debugging-address=127.0.0.1', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-background-networking', '--disable-sync', '--hide-scrollbars', '--window-size=1280,1000', 'about:blank'], { stdio: 'ignore', detached: true });
let cdp: Cdp | null = null;
let failure: string | null = null;
try {
  let devtools = '';
  for (const end = Date.now() + 15_000; Date.now() < end && !devtools;) {
    const f = join(profile, 'DevToolsActivePort');
    if (existsSync(f)) devtools = readFileSync(f, 'utf8').split('\n')[0];
    else await new Promise((r) => setTimeout(r, 100));
  }
  if (!devtools) throw new Error('Chromium did not start its DevTools endpoint.');
  const targets = await (await fetch(`http://127.0.0.1:${devtools}/json/list`)).json() as { type: string; webSocketDebuggerUrl: string }[];
  cdp = await connect(targets.find((t) => t.type === 'page')!.webSocketDebuggerUrl);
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
  const key = async (k: string, times = 1) => {
    const codes: Record<string, number> = { Enter: 13, Tab: 9, ' ': 32, Escape: 27, ArrowDown: 40, Home: 36 };
    const code = k === ' ' ? 'Space' : k;
    for (let i = 0; i < times; i++) {
      await c.send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code, windowsVirtualKeyCode: codes[k] ?? 0, ...(k === 'Enter' ? { text: '\r', unmodifiedText: '\r' } : k === ' ' ? { text: ' ', unmodifiedText: ' ' } : {}) });
      await c.send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code, windowsVirtualKeyCode: codes[k] ?? 0 });
    }
  };
  const click = async (s: string, selector: string) => {
    const point = await guest<[number, number] | null>(s, `return (async()=>{
      const f=w.frameElement,selector=${javascriptLiteral(selector)};
      f.scrollIntoView({block:'nearest'});
      d.querySelector(selector)?.scrollIntoView({block:'center',inline:'nearest'});
      await new Promise(r=>w.requestAnimationFrame(()=>w.requestAnimationFrame(r)));
      const n=d.querySelector(selector);if(!n)return null;
      const r=n.getBoundingClientRect(),o=f.getBoundingClientRect(),x=r.x+Math.min(16,r.width/2),y=r.y+r.height/2;
      return n.contains(d.elementFromPoint(x,y))&&document.elementFromPoint(o.x+x,o.y+y)===f?[o.x+x,o.y+y]:null;
    })()`);
    if (!point) throw new Error(`missing or occluded ${selector} in ${s}`);
    for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await c.send('Input.dispatchMouseEvent', { type, x: point[0], y: point[1], button: 'left', clickCount: 1 });
  };
  const show = async (s: string, width: number) => { await evaluate(`qa.show('${s}',${width});true`); await wait(s, `w.innerWidth===${width}`, `${s} width ${width}`); };
  const progressUi = progressInput({ guest, wait, click, key });
  const boardUi = boardInput({ guest, wait, click, key });
  const noOverflow = (s: string) => guest<boolean>(s, `const sw=d.documentElement.scrollWidth,cw=d.documentElement.clientWidth;return sw<=cw&&[...d.querySelectorAll('.ap-tasks button')].filter(n=>n.checkVisibility()).every(b=>{const r=b.getBoundingClientRect();return r.right<=cw+0.5&&r.left>=-0.5})`);
  const shot = async (s: string, name: string, scrollTo = '.ap-tasks') => {
    check(`${name}:no-horizontal-overflow`, await noOverflow(s));
    if (scrollTo) await guest(s, `d.querySelector(${javascriptLiteral(scrollTo)})?.scrollIntoView({block:'start'});return true`);
    await evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
    const r = await evaluate<number[]>(`(()=>{const r=document.querySelector('section[data-surface="${s}"]').getBoundingClientRect();return [r.x-8,r.y-8,r.width+16,r.height+16]})()`);
    const png = await c.send('Page.captureScreenshot', { format: 'png', clip: { x: r[0], y: r[1], width: r[2], height: r[3], scale: 1 } });
    writeFileSync(join(artifacts, `${name}.png`), Buffer.from(png.data, 'base64'));
    shots.push(`${name}.png`);
  };
  const context = (id: string | null) => evaluate(`qa.context(${javascriptLiteral(id)});true`);
  const rd = '.ap-tasks';
  /** Readiness membership by group in surface `s`, from per-entry attributes. */
  const groups = (s: string) => guest<Record<string, string[]>>(s, `const out={ready:[],waiting:[],skipped:[],blocked:[]};for(const e of d.querySelectorAll('${rd} li[data-testid^="item-"]'))if(out[e.dataset.state])out[e.dataset.state].push(e.dataset.testid.slice(5));return out`);
  const counts = (s: string) => guest<string[]>(s, `const n=d.querySelector('[data-testid="counts"]');return [n.dataset.done,n.dataset.total,n.dataset.remaining,n.dataset.skipped]`);
  const requests = (filter = 'true') => evaluate<any[]>(`qa.requests.filter(q=>${filter})`);
  /** Session chips under the linked (W) and assigned (K) tasks in the canonical task list. */
  /** How many lines the text of an element takes. Only text is measured, as the box of an element around it spans all its lines: a box whose middle is below the boxes before it starts a new one, whatever the font. */
  const LINES = `const lines=n=>{const boxes=[],texts=d.createTreeWalker(n,4);while(texts.nextNode()){const t=d.createRange();t.selectNodeContents(texts.currentNode);boxes.push(...t.getClientRects())}let count=0,bottom=-Infinity;for(const r of boxes.filter(r=>r.width>0&&r.height>0).sort((a,b)=>a.top-b.top)){if((r.top+r.bottom)/2>bottom){count++;bottom=r.bottom}else bottom=Math.max(bottom,r.bottom)}return count};`;
  const taskChips = async (s: string) => {
    for (const id of ['W','K']) await progressUi.expand(s,id);
    return guest<{ name: string; state: string; nameClipped: boolean; stateClipped: boolean; inside: boolean; oneLine: boolean }[]>(s, `${LINES}return ['W','K'].map(id=>{const c=d.querySelector('[data-testid="readiness-link-'+id+'"], [data-testid="readiness-assignee-'+id+'"]'),b=c.querySelector('b'),r=c.getBoundingClientRect(),tail=c.textContent.slice(c.textContent.indexOf(b.textContent)+b.textContent.length).trim(),state=(tail.startsWith('·')?tail.slice(1).trim():tail).split(' (no recorded assignment)')[0];return {name:b.textContent,state,nameClipped:b.scrollWidth>b.clientWidth+1,stateClipped:c.scrollWidth>c.clientWidth+1,inside:r.right<=d.documentElement.clientWidth+0.5,oneLine:lines(c)===1}})`);
  };
  const FIXTURE_GROUPS = { ready: ['R', 'I'], waiting: ['W', 'K'], skipped: ['S'], blocked: ['B'] };
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  // List no longer mounts the bulk menu or Plan order (docs/ui/tasks.md, Progress list).
  // Open each native disclosure before inspecting its lazily built facts.
  const openTaskFacts = async (surface: string) => {
    const ids = await guest<string[]>(surface, `return [...d.querySelectorAll('.ap-tasks li[data-testid^="item-"]')].map(n=>n.dataset.testid.slice(5))`);
    for (const id of ids) await progressUi.expand(surface, id);
  };
  const { openAdvancedRail: openAdvanced, closeAdvancedRail: closeAdvanced } = progressUi;

  await evaluate(`new Promise(r=>{const t=()=>window.qa&&frame('page').contentDocument?.querySelector('[data-testid="progress-root"]')?r(true):setTimeout(t,50);t()})`);
  check('Q5:reduced-motion-emulated', await guest('panel', `return w.matchMedia('(prefers-reduced-motion: reduce)').matches`));

  // ---------------------------------------------------------------- Q4 rail, light, 360px
  await show('panel', 360);
  await context('A');
  await progressUi.list('panel');
  await wait('panel', `d.querySelector('${rd}[data-readiness="ready"]')`);
  check('Q4:retired-task-controls-absent', await guest('panel', `return !d.querySelector('[data-testid="plan-actions"],[data-testid="focus-controls"],[data-testid="focus-participant"],[data-testid="focus-order"],[data-testid="focus-expand-all"],[data-testid="focus-collapse-all"],[data-testid^="task-copy-"]')`));
  await openTaskFacts('panel');
  check('Q4:rail-groups', same(await groups('panel'), FIXTURE_GROUPS), await groups('panel'));
  check('Q4:rail-counts-unchanged', same(await counts('panel'), ['1', '7', '6', '1']), await counts('panel'));
  const deps = await guest<Record<string, string[]>>('panel', `const o={};for(const id of ['R','I','W','K','B']){const e=d.querySelector('li[data-testid="item-'+id+'"]');o[id]=[...e.querySelectorAll('[data-dep]')].map(x=>x.dataset.dep+':'+x.dataset.depState+':'+(x.querySelector('button')?.getAttribute('aria-label')??'-')+':'+x.textContent)}return o`);
  check('Q4:every-dependency-explained', same(deps, {
    R: ['D:done:Show prerequisite: Prepare inputs:Prepare inputsDone'], I: [], W: ['R:pending:Show prerequisite: Review the inputs:Review the inputsPending'],
    K: ['S:skipped:Show prerequisite: Optional benchmark:Optional benchmarkSkipped', 'W:pending:Show prerequisite: Write the summary:Write the summaryPending'], B: ['D:done:Show prerequisite: Prepare inputs:Prepare inputsDone'],
  }), deps);
  check('Q4:no-prerequisites-recorded-copy', await guest('panel', `return d.querySelector('li[data-testid="item-I"]').textContent.includes('No prerequisites recorded')&&!d.body.textContent.includes('No prerequisites exist')`));
  const prereqInfo = 'li[data-testid="item-R"] [data-info] button';
  await click('panel', prereqInfo);
  check('Q4:qualifier', await guest('panel', `const b=d.querySelector('${prereqInfo}'),n=d.getElementById(b.getAttribute('aria-controls'));return b.getAttribute('aria-expanded')==='true'&&n.textContent.includes('Only prerequisites an agent recorded are listed')&&n.textContent.includes('Others may not be recorded')`));
  await key('Escape');
  const attribution = await guest('panel', `const t=id=>d.querySelector('[data-testid="task-assignee-'+id+'"]');return {r:t('R').dataset.assignment,k:t('K').dataset.assignment,kText:t('K').textContent,w:t('W').dataset.assignment,reports:[...d.querySelectorAll('li[data-testid="item-K"] [data-report]')].map(x=>x.dataset.report+':'+x.textContent)}`);
  check('Q4:rail-attribution', attribution.r === 'selected' && attribution.k === 'other' && attribution.w === 'none'
    && /Session C.*Not open in this window/.test(attribution.kText)
    && same(attribution.reports, ['direct:Session C', 'parent-relay:Planner session, relayed for Session C']), attribution);
  // Recorded assignee, link only and neither: two lines and one omission; a link never reads as an assignment.
  const who = await guest('panel', `const t=id=>d.querySelector('[data-testid="task-assignee-'+id+'"]'),m=id=>t(id)?.textContent??null;return {r:m('R'),w:m('W'),wLink:d.querySelector('[data-testid="readiness-link-W"]')?.textContent,wLinked:d.querySelector('[data-testid="readiness-link-W"] [data-session]')?.dataset.session,wAssignee:!!d.querySelector('[data-testid="readiness-assignee-W"]'),i:m('I'),iLink:!!d.querySelector('[data-testid="readiness-link-I"]'),rLink:!!d.querySelector('[data-testid="readiness-link-R"]')}`);
  check('Q4:link-three-cases', who.r === 'The selected session' && !who.rLink
    && who.wLink === 'Linked to Review session · Idle (no recorded assignment)' && who.wLinked === 'B' && !who.wAssignee && !(who.w ?? '').includes('Assigned to') && !(who.w ?? '').includes('No assignee recorded')
    && who.i === null && !who.iLink, who); // neither a recorded assignee nor a link: no assignee line at all
  check('Q4:relay-row-kept', await guest('panel', `return d.querySelector('li[data-testid="item-K"] [data-report="parent-relay"]')?.textContent==='Planner session, relayed for Session C'`));
  check('Q4:no-canonical-testid-duplicates', await guest('panel', `const ids=[...d.querySelectorAll('li[data-testid^="item-"]')].map(n=>n.dataset.testid);return new Set(ids).size===ids.length&&ids.length===8&&d.querySelectorAll('li[data-testid="item-W"]').length===1`));
  await shot('panel', 'rail-light');

  // K stays visible in Up next while its skipped prerequisite S is folded away.
  await progressUi.expand('panel','K');
  const base = (await requests(`q.surface==='panel'`)).length;
  const skipped = '[data-testid="progress-group-skipped"] > details';
  await click('panel', `${skipped} > summary`);
  await wait('panel', `!d.querySelector('${skipped}').open`, 'Skipped fold closed');
  await guest('panel', `w.focus();d.querySelector('li[data-testid="item-K"] [data-info] button').focus();return true`);
  await key('Tab');
  check('Q4:tab-reaches-folded-prerequisite', await guest('panel', `return d.activeElement?.getAttribute('aria-label')==='Show prerequisite: Optional benchmark'&&!!d.activeElement.closest('li[data-testid="item-K"]')`));
  await key('Enter');
  await wait('panel', `d.activeElement?.dataset.testid==='item-S'`, 'focus on canonical S');
  const landed = await guest('panel', `const n=d.activeElement,r=n.getBoundingClientRect();return {open:d.querySelector('${skipped}').open,inView:r.top>=0&&r.bottom<=w.innerHeight,ring:getComputedStyle(n).boxShadow!=='none',group:!!n.closest('[data-testid="progress-group-skipped"]'),animations:d.getAnimations().length}`);
  check('Q4:enter-reveals-and-focuses-folded-prerequisite', landed.open && landed.inView && landed.ring && landed.group, landed);
  check('Q5:navigation-instant-no-animation', landed.animations === 0, landed);
  await evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
  {
    const r = await evaluate<number[]>(`(()=>{const r=document.querySelector('section[data-surface="panel"]').getBoundingClientRect();return [r.x-8,r.y-8,r.width+16,r.height+16]})()`);
    const png = await c.send('Page.captureScreenshot', { format: 'png', clip: { x: r[0], y: r[1], width: r[2], height: r[3], scale: 1 } });
    writeFileSync(join(artifacts, 'keyboard-target.png'), Buffer.from(png.data, 'base64')); shots.push('keyboard-target.png');
  }
  // Space on W's R prerequisite, then a mouse click on R's D prerequisite.
  await progressUi.expand('panel','W');
  await guest('panel', `d.querySelector('li[data-testid="item-W"] [data-info] button').focus();return true`);
  await key('Tab');
  await key(' ');
  await wait('panel', `d.activeElement?.dataset.testid==='item-R'`, 'Space focuses R');
  await progressUi.expand('panel','R');
  await click('panel', 'li[data-testid="item-R"] [data-dep="D"] button');
  await wait('panel', `d.activeElement?.dataset.testid==='item-D'`, 'click focuses D');
  const after = await requests(`q.surface==='panel'`);
  check('Q4:navigation-sends-nothing', !after.slice(base).some((q: any) => q.method !== 'GET' || ['/v1/plan', '/v1/document', '/v1/history'].includes(q.path))
    && !(await evaluate<boolean>(`qa.messages.some(m=>m.type==='open-session')`)), after.slice(base).map((q: any) => q.path));
  check('Q4:rail-counts-after-navigation', same(await counts('panel'), ['1', '7', '6', '1']));
  // Work Status keeps its compact view without readiness.
  await show('status', 360);
  await wait('status', `d.querySelector('[data-testid="counts"]')`);
  check('Q4:status-has-no-readiness', await guest('status', `return !d.querySelector('${rd}')&&!d.querySelector('.ap-ready-entry')&&!!d.querySelector('[data-testid="counts"]')`));

  // ---------------------------------------------------------------- Q4/Q5 board, dark, 1100px
  await evaluate(`qa.theme('dark');true`);
  await show('page', 1100);
  await wait('page', `d.querySelector('[data-testid="plan-row-P-ready"][data-source="source-ready"]')`);
  await progressUi.view('page', 'list');
  const firstSelected = await guest<string>('page', `const a=d.querySelector('[data-testid="plan-detail"] article');return a.dataset.testid+'|'+a.dataset.source`);
  const pageMark = (await requests()).length;
  await click('page', '[data-testid="plan-row-P-ready"][data-source="source-ready"]');
  await progressUi.list('page');
  await wait('page', `d.querySelector('article[data-testid="plan-P-ready"][data-source="source-ready"] ${rd}[data-readiness="ready"]')`);
  await openTaskFacts('page');
  check('Q4:board-groups', same(await groups('page'), FIXTURE_GROUPS), await groups('page'));
  check('Q4:board-counts-unchanged', same(await counts('page'), ['1', '7', '6', '1']));
  check('Q5:board-no-filter-neutral-assignee', await guest('page', `const r=d.querySelector('[data-testid="task-assignee-R"]');return r.dataset.assignment==='other'&&!d.querySelector('${rd}').textContent.includes('selected session')`));
  await shot('page', 'board-dark');
  // A missing assignee and a link are two facts on lines of their own. Measured as drawn: the text of the page reads the same either way.
  const facts = await guest('page', `const e=d.querySelector('[data-testid="task-assignee-W"]'),r=d.createRange();r.selectNodeContents(e.firstChild);return {words:[e.firstChild.textContent,e.lastChild.textContent],bottom:r.getBoundingClientRect().bottom,top:e.lastChild.getBoundingClientRect().top}`);
  check('Q5:board-link-on-its-own-line', same(facts.words, ['Not recorded', 'Linked to Review session · Idle (no recorded assignment)']) && facts.top >= facts.bottom - 0.5, facts);
  // Wide layout: each task-list chip keeps name and state on one line.
  await shot('page', 'task-chips-wide', '[data-testid="item-W"]');
  const wideChips = await taskChips('page');
  check('Q5:wide-task-chip-one-line', wideChips.length === 2 && wideChips.every((x) => x.oneLine && !x.nameClipped), wideChips);
  // Only the shown plan's detail is read: the default selection before the click, then P-ready.
  const all = await requests();
  const detailKey = (q: any) => `plan-${q.query.plan}|${q.query.source}`;
  const beforeClick = new Set(all.slice(0, pageMark).filter((q: any) => q.surface === 'page' && q.path === '/v1/plan').map(detailKey));
  const afterClick = new Set(all.slice(pageMark).filter((q: any) => q.surface === 'page' && q.path === '/v1/plan').map(detailKey));
  check('Q6:board-detail-only-selected', [...beforeClick].every((k) => k === firstSelected) && [...afterClick].every((k) => k === 'plan-P-ready|source-ready'), { firstSelected, beforeClick: [...beforeClick], afterClick: [...afterClick] });

  // Explicit board session filter A: "selected" only for the verified source; host A/B/null leave it alone.
  await boardUi.openFilters();
  await click('page', '[data-testid="filter-session"] .oc-sdk-trigger');
  await wait('page', `d.querySelector('[data-testid="filter-session"] .oc-sdk-popup [role="listbox"]')`);
  const idx = await guest<number>('page', `return [...d.querySelectorAll('[role="listbox"] [role="option"]')].findIndex(o=>o.textContent.includes('Planner session'))`);
  check('Q4:filter-option-found', idx > 0, idx);
  await key('Home'); await key('ArrowDown', idx); await key('Enter');
  await boardUi.closeFilters();
  await progressUi.list('page');
  await wait('page', `d.querySelector('.ap-tasks[data-complete]')`);
  await progressUi.expand('page','R');
  await wait('page', `d.querySelector('[data-testid="task-assignee-R"][data-assignment="selected"]')`, 'board filter A marks R selected');
  await context('B'); await context(null);
  await wait('page', `d.querySelector('[data-testid="task-assignee-R"][data-assignment="selected"]')`);
  const lastList = (await requests(`q.surface==='page'&&q.path==='/v1/plans'`)).at(-1);
  check('Q6:board-keeps-explicit-filter', lastList.query.session === 'A', lastList.query);
  await click('page', '[data-testid="plan-row-P-ready"][data-source="source-foreign"]');
  await progressUi.list('page');
  await wait('page', `d.querySelector('article[data-testid="plan-P-ready"][data-source="source-foreign"] ${rd}[data-readiness="ready"]')`);
  await openTaskFacts('page');
  const foreign = await guest('page', `const r=d.querySelector('[data-testid="task-assignee-R"]');return {a:r.dataset.assignment,t:r.textContent,src:r.closest('article').dataset.source}`);
  check('Q5:foreign-source-no-borrowed-identity', foreign.a === 'other' && foreign.src === 'source-foreign' && foreign.t.includes('Session A') && !foreign.t.includes('Planner session') && foreign.t.includes('another OpenCode setup'), foreign);
  const foreignLink = await guest('page', `const e=d.querySelector('[data-testid="task-assignee-W"]');return {a:e.dataset.assignment,t:d.querySelector('[data-testid="readiness-link-W"]')?.textContent}`);
  check('Q5:foreign-link-no-borrowed-identity', foreignLink.a === 'none' && foreignLink.t === 'Linked to Session A · from another OpenCode setup (no recorded assignment)', foreignLink);

  // ---------------------------------------------------------------- Q5 narrow widths, pairwise themes
  await evaluate(`qa.theme('dark');true`);
  await show('panel', 280); await context('A');
  await progressUi.list('panel');
  await wait('panel', `d.querySelector('${rd}[data-readiness="ready"]')`);
  await openTaskFacts('panel');
  await shot('panel', 'rail-narrow-dark');
  // Link only at 280px: full wrapped text, nothing clipped or ellipsized.
  const narrowLink = await guest('panel', `const n=d.querySelector('[data-testid="readiness-link-W"]'),line=n.querySelector('.ap-ready-who'),r=n.getBoundingClientRect(),cs=getComputedStyle(line);return {t:n.textContent,right:r.right<=d.documentElement.clientWidth+0.5,lines:Math.round(r.height/parseFloat(cs.lineHeight)),clipped:line.scrollWidth>line.clientWidth+1||cs.textOverflow==='ellipsis'||n.querySelector('b').scrollWidth>n.querySelector('b').clientWidth+1}`);
  check('Q5:narrow-link-only-wraps', narrowLink.t === 'Linked to Review session · Idle (no recorded assignment)' && narrowLink.right && narrowLink.lines > 1 && !narrowLink.clipped, narrowLink);
  // Task-list session chips at 280px: the name is never ellipsized; the state may move below it.
  await shot('panel', 'task-chips-narrow', '[data-testid="item-W"]');
  const narrowChips = await taskChips('panel');
  check('Q5:narrow-task-chip-name-readable', same(narrowChips.map((x) => x.name + '|' + x.state), ['Review session|Idle', 'Session C|Not open in this window'])
    && narrowChips.every((x) => !x.nameClipped && !x.stateClipped && x.inside), narrowChips);
  // A link to a session this window can't open gets no guessed name, and is never "the selected session",
  // even when that session is the rail's selected session.
  await evaluate(`qa.update('P-ready',p=>{p.links=[{sessionId:'C',itemIds:['K']},{sessionId:'C',itemIds:['W']}]});true`);
  await wait('panel', `d.querySelector('[data-testid="readiness-link-W"]')?.textContent.includes('Session C')`, 'W linked to C');
  check('Q5:unavailable-link-plain-label', await guest<string>('panel', `return d.querySelector('[data-testid="readiness-link-W"]').textContent`) === 'Linked to Session C · Not open in this window (no recorded assignment)');
  await shot('panel', 'link-unavailable-narrow', 'li[data-testid="item-W"]');
  await context('C');
  await progressUi.list('panel');
  await wait('panel', `d.querySelector('.ap-tasks[data-complete]')`);
  await progressUi.expand('panel','K');
  await progressUi.expand('panel','W');
  await wait('panel', `d.querySelector('article[data-testid="plan-P-ready"][data-source="source-ready"] [data-testid="task-assignee-K"][data-assignment="selected"]')`, 'rail C shows the linked plan and C’s recorded assignment');
  const asC = await guest('panel', `const e=d.querySelector('[data-testid="task-assignee-W"]');return {a:e.dataset.assignment,t:e.textContent}`);
  check('Q5:link-never-selected-session', asC.a === 'none' && !asC.t.includes('selected session') && !asC.t.includes('Assigned to') && asC.t.includes('(no recorded assignment)'), asC);
  check('Q5:link-counts-unchanged', same(await counts('panel'), ['1', '7', '6', '1']));
  await context('A');
  await progressUi.list('panel');
  await wait('panel', `d.querySelector('.ap-tasks[data-complete]')`);
  await openTaskFacts('panel');
  await evaluate(`qa.update('P-ready',p=>{p.links=${javascriptLiteral([{ sessionId: 'C', itemIds: ['K'] }, { sessionId: 'B', itemIds: ['W'] }])}});true`);
  await wait('panel', `d.querySelector('[data-testid="readiness-link-W"]')?.textContent.includes('Review session')&&d.querySelector('[data-assignment="selected"]')`, 'links restored');
  const wrapped = await guest('panel', `const b=d.querySelector('[data-testid="item-toggle-I"] > summary .ap-trow-title'),cs=getComputedStyle(b);return {lines:Math.round(b.getBoundingClientRect().height/parseFloat(cs.lineHeight)),text:b.textContent.includes('<b>not markup</b>'),html:!!b.querySelector('b')}`);
  check('Q5:long-untrusted-title-wraps-as-text', wrapped.lines > 1 && wrapped.text && !wrapped.html, wrapped);
  await progressUi.expand('panel','W');
  check('Q5:focus-ring-visible-dark', await (async () => { await guest('panel', `w.focus();d.querySelector('li[data-testid="item-W"] [data-info] button').focus();return true`); await key('Tab'); return guest<boolean>('panel', `return d.activeElement.matches(':focus-visible')&&getComputedStyle(d.activeElement).boxShadow!=='none'`); })());
  await evaluate(`qa.theme('light');true`);
  await show('page', 360);
  await boardUi.selectPlan('[data-testid="plan-row-P-ready"][data-source="source-ready"]');
  await progressUi.list('page');
  await wait('page', `d.querySelector('article[data-source="source-ready"] ${rd}[data-readiness="ready"]')`);
  await shot('page', 'board-narrow-light');

  // Missing targets and a group reference: identified, never linked.
  await evaluate(`qa.update('P-ready',p=>{p.items.find(i=>i.id==='I').dependencies=['gone','G']});true`);
  await wait('panel', `d.querySelector('li[data-testid="item-I"][data-state="waiting"]')`, 'I waits on unavailable references');
  await progressUi.expand('panel','I');
  const missing = await guest('panel', `const e=d.querySelector('li[data-testid="item-I"]');return {gone:e.querySelector('[data-dep="gone"]').textContent,group:e.querySelector('[data-dep="G"]').textContent,buttons:[...e.querySelectorAll('[data-dep] button')].length,note:e.textContent.includes('A recorded prerequisite is unavailable, so this task can’t be shown as ready')}`);
  check('Q5:missing-targets-identified-not-linked', missing.gone === 'gonePrerequisite task unavailable' && missing.group.includes('A group, not a task') && missing.buttons === 0 && missing.note, missing);
  await show('panel', 360);
  await openAdvanced();
  check('Q5:incomplete-readiness-qualified', await guest('panel', `return /Some recorded prerequisites aren[’']t in this plan/.test(d.querySelector('[data-testid="advanced-details"] [data-testid="readiness-incomplete"]')?.textContent??'')`));
  await closeAdvanced();
  await evaluate(`qa.update('P-ready',p=>{p.items.find(i=>i.id==='I').dependencies=[]});true`);
  await wait('panel', `d.querySelector('li[data-testid="item-I"][data-state="ready"]')?.textContent.includes('No prerequisites recorded')`, 'explicit empty list');
  results.push({ id: 'Q5:explicit-empty-is-none-recorded', pass: true });
  check('Q5:blocked-stays-blocked', same((await groups('panel')).blocked, ['B']));

  // All tasks skipped: an empty ready group with no completion claim.
  const restore = await evaluate<string>(`JSON.stringify(qa.plan('P-ready').items)`);
  await evaluate(`qa.update('P-ready',p=>{for(const i of p.items)if(i.kind==='task')i.status='skipped'});true`);
  await wait('panel', `d.querySelector('${rd}[data-complete]')&&!d.querySelector('li[data-state="ready"]')&&d.querySelector('[data-testid="progress-group-skipped"]')?.dataset.count==='8'`, 'all skipped, no ready rows');
  check('Q5:empty-no-completion-claim', await guest('panel', `return !d.querySelector('[data-testid="state-chip"][data-state="ready"],[data-testid="progress-group-up-next"]')&&d.querySelector('article.ap-plan').dataset.lifecycle==='active'&&d.querySelector('[data-testid="counts"]').dataset.done==='0'`));
  await show('panel', 360);
  await shot('panel', 'empty');
  await evaluate(`qa.update('P-ready',p=>{p.items=${'JSON.parse(' + javascriptLiteral(restore) + ')'}});true`);
  await wait('panel', `d.querySelector('li[data-testid="item-R"][data-state="ready"]')`);

  // Inconsistent snapshot (cycle): unavailable, tasks still shown as reported.
  await evaluate(`qa.update('P-ready',p=>{p.items.find(i=>i.id==='R').dependencies=['D','W']});true`);
  await wait('panel', `d.querySelector('${rd}[data-readiness="invalid"]')`, 'cycle refused');
  check('Q5:invalid-snapshot-no-ready-work', await guest('panel', `return !d.querySelector('li[data-state="ready"],li[data-state="waiting"]')&&!!d.querySelector('li[data-testid="item-R"][data-status="pending"]')&&![...d.querySelectorAll('.ap-pgroup-h,[data-testid="state-chip"]')].some(n=>/Needs you|ready|waiting/i.test(n.textContent))`));
  await openAdvanced();
  check('Q5:cycle-explained-in-advanced-details', await guest('panel', `return d.querySelector('[data-testid="advanced-details"] [data-testid="progress-qualifiers"][data-reason="cycle"] [data-testid="readiness-invalid"]')?.textContent.includes('Readiness is unavailable for this report')`));
  await closeAdvanced();
  await evaluate(`qa.update('P-ready',p=>{p.items.find(i=>i.id==='R').dependencies=['D']});true`);
  await wait('panel', `d.querySelector('${rd}[data-readiness="ready"]')`);

  // Closed lifecycles: no readiness section at all.
  for (const lifecycle of ['finished', 'cancelled', 'failed']) {
    await evaluate(`qa.update('P-ready',p=>{p.summary.lifecycle='${lifecycle}'});true`);
    await wait('panel', `d.querySelector('article[data-testid="plan-P-ready"][data-lifecycle="${lifecycle === 'finished' ? 'completed' : lifecycle}"] ${rd}[data-readiness="closed"]')&&!d.querySelector('li[data-state="ready"],li[data-state="waiting"]')&&![...d.querySelectorAll('.ap-pgroup-h,[data-testid="state-chip"]')].some(n=>/Needs you|ready|waiting/i.test(n.textContent))`, `${lifecycle} has reported statuses only`);
    results.push({ id: `Q5:closed-${lifecycle}-no-readiness`, pass: true });
  }
  await evaluate(`qa.update('P-ready',p=>{p.summary.lifecycle='active'});true`);
  await wait('panel', `d.querySelector('${rd}[data-readiness="ready"]')`);

  // Stale refresh: retained readiness is visibly qualified.
  await evaluate(`qa.failList=true;true`);
  await wait('panel', `d.querySelector('[data-testid="stale-banner"]')&&d.querySelector('${rd}[data-readiness="ready"]')`, 'readiness kept with the stale banner', 12_000);
  check('Q5:stale-qualified', await guest('panel', `return d.querySelector('[data-testid="stale-banner"]').textContent.includes('may be out of date')&&!!d.querySelector('li[data-testid="item-R"][data-state="ready"]')`));
  await openAdvanced();
  check('Q5:stale-readiness-qualified', await guest('panel', `return !!d.querySelector('[data-testid="advanced-details"] [data-testid="progress-qualifiers"][data-stale="true"] [data-testid="readiness-stale"]')`));
  await evaluate(`qa.failList=false;true`);
  await wait('panel', `!d.querySelector('[data-testid="stale-banner"]')&&d.querySelector('[data-testid="advanced-details"] [data-testid="progress-qualifiers"][data-readiness="ready"]')`, 'fresh again', 12_000);
  check('Q5:recovery-clears-stale-readiness', await guest('panel', `return !d.querySelector('[data-testid="advanced-details"] [data-testid="readiness-stale"]')`));
  await closeAdvanced();

  // ---------------------------------------------------------------- Q5/Q6 paging: held final page, failure, corrupt
  await context(null);
  await evaluate(`qa.theme('light');true`);
  await show('page', 1100);
  await boardUi.openFilters();
  await click('page', '[data-testid="filter-session"] .oc-sdk-trigger');
  await wait('page', `d.querySelector('[data-testid="filter-session"] .oc-sdk-popup [role="listbox"]')`);
  await key('Home'); await key('Enter');
  await boardUi.closeFilters();
  await wait('page', `d.querySelector('[data-testid="plan-row-P-boundary"]')`);
  await evaluate(`qa.hold={surface:'page',path:'/v1/plan',cursor:true,plan:'P-boundary'};true`);
  await click('page', '[data-testid="plan-row-P-boundary"]');
  await wait('page', `qa.held.length===1`, 'page 2 held');
  check('Q5:held-final-page-is-loading', await guest('page', `return !!d.querySelector('article[data-testid="plan-P-boundary"] [data-testid="detail-loading"]')&&!d.querySelector('${rd}[data-complete]')&&!d.querySelector('li[data-testid^="item-"]')&&!d.body.textContent.includes('No tasks are ready')`));
  await shot('page', 'partial', '');
  await evaluate(`qa.release();true`);
  await progressUi.list('page');
  await wait('page', `d.querySelector('li[data-testid="item-T0"][data-state="ready"]')`, 'T0 ready after page 2');
  await progressUi.expand('page','T0');
  check('Q6:chromium-20+1-final-page-target', await guest('page', `return d.querySelector('li[data-testid="item-T0"] [data-dep="T20"]')?.dataset.depState==='done'`));
  await click('page', 'li[data-testid="item-T0"] [data-dep="T20"] button');
  await wait('page', `d.activeElement?.dataset.testid==='item-T20'`, 'navigate to the final-page task');
  await evaluate(`qa.fail={cursor:true,plan:'P-boundary',error:'busy'};qa.update('P-boundary',()=>{},'source-ready');true`);
  await wait('page', `!d.querySelector('${rd}[data-complete]')&&d.querySelector('[data-testid="detail-loading"]')?.textContent.includes('could not be loaded')`, 'continuation failure', 12_000);
  check('Q5:continuation-failure-not-empty', await guest('page', `return !d.querySelector('li[data-testid^="item-"]')&&!d.querySelector('${rd}').textContent.includes('No tasks are ready')`));
  await shot('page', 'error', '');
  await evaluate(`qa.fail=null;qa.corrupt=true;qa.update('P-boundary',()=>{},'source-ready');true`);
  await wait('page', `d.querySelector('[data-testid="detail-loading"]')?.textContent.includes('could not be read')||d.querySelector('[data-testid="detail-loading"]')?.textContent.includes('could not be loaded')`, 'corrupt reply refused', 12_000);
  check('Q5:corrupt-reply-refused', await guest('page', `return !!d.querySelector('[data-testid="detail-loading"]')&&!d.querySelector('${rd}[data-complete],li[data-testid^="item-"]')`));
  await evaluate(`qa.corrupt=false;true`);

  // ---------------------------------------------------------------- Q6 races and identity
  await show('panel', 360); await context('A');
  await progressUi.list('panel');
  await wait('panel', `d.querySelector('${rd}[data-readiness="ready"]')`);
  await progressUi.expand('panel','K');
  // Focus W in P-ready, then switch to B (P-same also has item-W): no cross-plan focus restore.
  await guest('panel', `w.focus();d.querySelector('li[data-testid="item-K"] [data-dep="W"] button').focus();return true`);
  await key('Enter');
  await wait('panel', `d.activeElement?.dataset.testid==='item-W'`);
  await guest('panel', `window.qaOldButton=d.querySelector('li[data-testid="item-K"] [data-dep="W"] button');return true`);
  const samePlanShown = `d.querySelector('article[data-testid="plan-P-same"]')||JSON.parse(d.querySelector('[data-map-identity]')?.dataset.mapIdentity??'[]')[6]==='P-same'`;
  const selectSamePlan = async () => {
    // B participates in P-ready through a link, so switching to B need not
    // deselect it. Choose B's other plan explicitly before testing restoration.
    const picker = '[data-testid="plan-selector"] .oc-sdk-trigger';
    await wait('panel', `d.querySelector('${picker}')`, 'rail chooser');
    if (!await guest<boolean>('panel', `return !!(${samePlanShown})`)) {
      await click('panel', picker);
      const options = '.oc-sdk-popup [role="option"]';
      await wait('panel', `d.querySelector('${options}[id$="/P-same"]')`, 'P-same offered to B');
      const index = await guest<number>('panel', `return [...d.querySelectorAll('${options}')].findIndex(n=>n.id.endsWith('/P-same'))`);
      if (index < 0) throw Error('P-same no longer offered');
      await key('Home'); if (index) await key('ArrowDown', index); await key('Enter');
    }
    await wait('panel', samePlanShown, 'B shows P-same');
  };
  const sessionSwitchMark = (await requests()).length;
  await context('B');
  await wait('panel', `qa.requests.slice(${sessionSwitchMark}).some(q=>q.surface==='panel'&&q.path==='/v1/plans'&&q.query?.session==='B')`, 'rail switched to B');
  check('Q6:session-switch-does-not-restore-item-W', await guest('panel', `return d.activeElement?.closest('[data-testid="item-W"]')==null`));
  await selectSamePlan();
  check('Q6:no-cross-plan-focus-restore', await guest('panel', `return !d.activeElement?.closest('[data-testid="plan-P-same"],[data-testid="map-region"]')`), await guest('panel', `return d.activeElement?.dataset.testid??d.activeElement?.tagName`));
  check('Q6:stale-button-inert', await guest('panel', `window.qaOldButton.click();return !d.activeElement?.closest('article')&&!d.querySelector('[data-testid="focus-notice"]')?.textContent`));

  // Held detail for E's 21-task plan; A → B → null retires it: no paint, no continuation pages.
  await evaluate(`qa.hold={surface:'panel',path:'/v1/plan',plan:'P-boundary'};true`);
  await context('E');
  await wait('panel', `qa.held.length===1&&d.querySelector('article[data-testid="plan-P-boundary"] [data-testid="detail-loading"]')&&!d.querySelector('${rd}[data-complete]')`, 'E detail held');
  await context('B');
  await selectSamePlan();
  await context(null);
  await wait('panel', `d.querySelector('[data-testid="unscoped-state"]')`);
  const mark = (await requests()).length;
  await evaluate(`qa.release();true`);
  await evaluate('new Promise(r=>setTimeout(r,400))');
  const afterRelease = (await requests()).slice(mark).filter((q: any) => q.surface === 'panel');
  check('Q6:retired-reply-no-paint-no-continuation', !afterRelease.some((q: any) => q.path === '/v1/plan') && await guest('panel', `return !d.querySelector('article.ap-plan')&&!!d.querySelector('[data-testid="unscoped-state"]')`), afterRelease.map((q: any) => q.path));
  // Null rail/status: unscoped, no plan/list/document/history queries while null.
  await wait('status', `d.querySelector('[data-testid="unscoped-state"]')`);
  const nullMark = (await requests()).length;
  await evaluate('new Promise(r=>setTimeout(r,3500))'); // one poll period: absence of reads needs a window
  const nullReqs = (await requests()).slice(nullMark).filter((q: any) => q.surface !== 'page' && (q.path.startsWith('/v1/plan') || q.path === '/v1/document' || q.path === '/v1/history'));
  check('Q6:null-session-zero-plan-queries', nullReqs.length === 0 && (await requests(`q.surface!=='page'&&q.path==='/v1/plans'`)).every((q: any) => q.query?.session), nullReqs);
  await show('panel', 360);
  await shot('panel', 'session-null', '');

  // Revision change while detail is held: the older readiness is not reused.
  await context('A');
  await progressUi.list('panel');
  await wait('panel', `d.querySelector('${rd}[data-readiness="ready"]')`);
  await evaluate(`qa.hold={surface:'panel',path:'/v1/plan',plan:'P-ready'};qa.update('P-ready',p=>{p.items.find(i=>i.id==='D').status='working'});true`);
  await wait('panel', `qa.held.length>0&&d.querySelector('[data-testid="detail-loading"]')&&!d.querySelector('${rd}[data-complete]')`, 'new revision waits for its detail', 12_000);
  check('Q6:new-revision-not-old-readiness', await guest('panel', `return !d.querySelector('li[data-testid^="item-"]')`));
  await evaluate(`qa.release();true`);
  await wait('panel', `d.querySelector('li[data-testid="item-R"][data-state="waiting"]')`, 'R waits once D is working');
  // Removal of the focused task: focus W, remove it; no restore elsewhere, no error.
  await progressUi.expand('panel','K');
  await guest('panel', `w.focus();d.querySelector('li[data-testid="item-K"] [data-dep="W"] button').focus();return true`);
  await key('Enter');
  await wait('panel', `d.activeElement?.dataset.testid==='item-W'`);
  await evaluate(`qa.update('P-ready',p=>{p.items=p.items.filter(i=>i.id!=='W');p.items.find(i=>i.id==='K').dependencies=['S']});true`);
  await wait('panel', `!d.querySelector('[data-testid="item-W"]')&&d.querySelector('${rd}[data-readiness="ready"]')`, 'W removed', 12_000);
  check('Q6:removed-focus-not-restored-elsewhere', await guest('panel', `return !d.activeElement?.closest('li[data-testid^="item-"]')`), await guest('panel', `return {tag:d.activeElement?.tagName,hook:d.activeElement?.closest('[data-testid]')?.dataset.testid,row:d.activeElement?.closest('li[data-testid]')?.dataset.testid}`));
  // Store/binding replacement with identical IDs and revision: held detail shows loading, not old readiness.
  await evaluate(`qa.hold={surface:'panel',path:'/v1/plan',plan:'P-ready'};qa.store='store-replaced';true`);
  await wait('panel', `qa.held.length>0&&d.querySelector('[data-testid="detail-loading"]')&&!d.querySelector('${rd}[data-complete]')`, 'store replacement re-reads detail', 12_000);
  check('Q6:store-replacement-no-old-readiness', await guest('panel', `return !d.querySelector('li[data-testid^="item-"]')`));
  await evaluate(`qa.release();true`);
  await progressUi.list('panel');
  await wait('panel', `d.querySelector('${rd}[data-readiness="ready"]')`);
  await evaluate(`qa.hold={surface:'panel',path:'/v1/plan',plan:'P-ready'};qa.binding={sourceId:'source-ready',verified:false};true`);
  await wait('panel', `qa.held.length>0&&d.querySelector('[data-testid="detail-loading"]')&&!d.querySelector('${rd}[data-complete]')`, 'binding change re-reads detail', 12_000);
  await evaluate(`qa.release();true`);
  await progressUi.list('panel');
  await wait('panel', `d.querySelector('li[data-testid="item-R"]')`);
  await progressUi.expand('panel','R');
  check('Q6:unverified-binding-no-selected-claim', await guest('panel', `return !d.querySelector('[data-assignment="selected"]')`));
  await evaluate(`qa.hold={surface:'panel',path:'/v1/plan',plan:'P-ready'};qa.binding={sourceId:'source-ready',verified:true};true`);
  await wait('panel', `qa.held.length>0&&d.querySelector('[data-testid="detail-loading"]')&&!d.querySelector('${rd}[data-complete]')`, 'verified binding re-reads detail', 12_000);
  await evaluate(`qa.release();true`);
  await progressUi.list('panel');
  await wait('panel', `d.querySelector('.ap-tasks[data-complete]')`);
  await progressUi.expand('panel','R');
  await wait('panel', `d.querySelector('[data-assignment="selected"]')`, 'verified again', 12_000);

  // Disposal: pagehide stops the frame's reads.
  await guest('panel', `w.dispatchEvent(new Event('pagehide'));return true`);
  const disposeMark = (await requests()).length;
  await evaluate('new Promise(r=>setTimeout(r,3500))'); // one poll period
  check('Q6:disposed-frame-reads-nothing', !(await requests()).slice(disposeMark).some((q: any) => q.surface === 'panel'));
  check('Q4:no-service-writes', (await requests(`q.method!=='GET'`)).length === 0);
  check('Q4:no-session-open', !(await evaluate<boolean>(`qa.messages.some(m=>m.type==='open-session')`)));
  // Bounded synthetic diagnostics only: the first line of any exception or console error.
  const errors = c.events.map((e) => String(e.params.exceptionDetails?.exception?.description ?? e.params.args?.map((a: any) => a.value ?? a.description).join(' ') ?? '').split('\n')[0].slice(0, 200));
  check('Q4:no-guest-exceptions-or-console-errors', errors.length === 0, errors);
} catch (e) {
  failure = e instanceof Error ? e.message : String(e);
} finally {
  cdp?.close();
  // Our own Chromium process group only (its helpers too), never another browser.
  const exited = new Promise((r) => { if (chrome.exitCode !== null) r(null); else chrome.once('exit', r); });
  try { process.kill(-chrome.pid!, 'SIGTERM'); } catch { chrome.kill('SIGTERM'); }
  await exited;
  server.close(); server.closeAllConnections();
  const summary = { evidenceClass: 'synthetic SDK/service, isolated headless Linux Chromium, current guest bundles', nativeHostProof: false, passed: !failure && results.every((r) => r.pass), failure, assertions: results.length, results, screenshots: shots };
  writeFileSync(join(artifacts, 'results.json'), `${JSON.stringify(summary, null, 2)}\n`);
  const races = results.filter((r) => r.id.startsWith('Q6:'));
  writeFileSync(join(artifacts, 'race-results.json'), `${JSON.stringify({ evidenceClass: summary.evidenceClass, passed: summary.passed && races.every((r) => r.pass), failure, results: races }, null, 2)}\n`);
  console.log(JSON.stringify({ passed: summary.passed, assertions: summary.assertions, failure }, null, 2));
  if (!summary.passed) process.exitCode = 1;
  // Chromium helpers may still be flushing the disposable profile right after exit.
  rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
