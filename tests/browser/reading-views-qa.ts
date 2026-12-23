// Rendered check of the reading views (List filter toggle, task rows, History rows and Activity, the
// captured document's age line) in dark and light, on the rail at 390 and 320 CSS pixels, the phone layout at 375
// with touch emulation and the board, in English, Russian and Simplified Chinese. Fit is asserted by measurement.
// Synthetic SDK host + real service/store + fresh Chromium. No native host, live profile or model.
// Usage: node --experimental-strip-types tests/browser/reading-views-qa.ts --artifacts <dir> --chromium <path> [--source] [--case <substring>]
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { captureDocument } from '../../plugin/document.ts';
import { createProgressServer } from '../../service/server.ts';
import { javascriptLiteral as js } from '../../shared/javascript-literal.ts';
import { productionFixture } from '../fixtures/production.ts';
import { startLanguageFixture } from './interface-language-fixture.ts';
import { chromiumPath, launchChromium } from './phone-cdp.ts';
import { FULL_HISTORY } from './plan-controls.ts';

const option = (name: string) => { const i = process.argv.indexOf(name); return i < 0 ? undefined : process.argv[i + 1]; };
const artifacts = option('--artifacts') ?? '';
if (!artifacts) throw Error('Pass --artifacts <dir>');
mkdirSync(artifacts, { recursive: true });

const f = productionFixture(), { store, actor } = f, source = f.source.id, plan = 'sample';
const a = { ...f.child, sessionId: 'untitled-session-a1b2' }, b = { ...f.child, sessionId: 'child-B' };
const liveProject = { id: 'Alpha', name: 'Example project', directory: actor.directory };
const liveSessions = [actor, a, b].map((who, i) => ({
  id: who.sessionId, title: ['Website refresh plan coordinator', '', 'Helper session'][i], projectId: liveProject.id,
  directory: liveProject.directory, parentId: i === 2 ? a.sessionId : who.parentId, archivedAt: null, worktree: null,
  activity: i === 2 ? 'waiting-question' : i === 1 ? 'running' : 'idle', outcome: null,
}));
let rev = 0;
const apply = (request: Record<string, unknown>, who = actor, child?: unknown, capture?: unknown) => {
  rev = store.apply({ plan, rev, oid: `reading-${rev}`, ...request }, who, capture as never, child as never).rev;
};
const items = [
  { id: 'design', title: 'Draft the new page layouts', kind: 'task' },
  { id: 'build', title: 'Build the page templates and the booking form', kind: 'task' },
  { id: 'review', title: 'Review the pages on phones', kind: 'task' },
  { id: 'docs', title: 'Write the editing guide', kind: 'task' },
];
const text = {
  en: { toggle: 'Show unfinished tasks only', by: 'Reported by', none: 'No prerequisites recorded', ids: 'Show task IDs', changed: '+1 completed', counted: '+2 counted', full: 'Counted tasks · 4 / Completed tasks · 0', total: 'Counted tasks · 6 / Completed tasks · 2', short: 'not rechecked', statement: 'The current file has not been rechecked since this capture.' },
  ru: { toggle: 'Показывать только незавершённые задачи', by: 'Автор отчёта', none: 'Предпосылки не записаны', ids: 'Показать идентификаторы задач', changed: 'выполнено +1', counted: 'учтено +2', full: 'Учтённые задачи · 4 / Завершённые задачи · 0', total: 'Учтённые задачи · 6 / Завершённые задачи · 2', short: 'без повторной проверки', statement: 'Текущий файл не проверялся с момента этого снимка.' },
  'zh-CN': { toggle: '仅显示未完成任务', by: '报告者', none: '未记录前置任务', ids: '显示任务 ID', changed: '完成 +1', counted: '计入 +2', full: '计入的任务 · 4 / 已完成任务 · 0', total: '计入的任务 · 6 / 已完成任务 · 2', short: '未复查', statement: '本次采集后尚未重新检查当前文件。' },
} as const;
type Locale = keyof typeof text;

const checks: string[] = [], measurements: Record<string, unknown>[] = [];
let shell: Awaited<ReturnType<typeof startLanguageFixture>> | undefined, browser: Awaited<ReturnType<typeof launchChromium>> | undefined;
let phase = 'startup';
store.installSubagentRuns();
const service = createProgressServer(store, 'fixture-only');
try {
  store.bindReads(source, true);
  apply({ op: 'start', title: 'Website refresh', items });
  apply({ op: 'link', child: a.sessionId, assign: ['design', 'build'] }, actor, a);
  apply({ op: 'link', child: b.sessionId, assign: ['review'] }, actor, b);
  apply({ op: 'change', changes: [{ id: 'design', status: 'done' }] }, a); // done 1
  apply({ op: 'change', changes: [{ id: 'build', status: 'working' }] }, a);
  apply({ op: 'change', changes: [{ id: 'build', status: 'working' }] }); // no count change
  apply({ op: 'revise', title: 'Website refresh', items: [...items, { id: 'qa', title: 'Check the contact form', kind: 'task' }, { id: 'launch', title: 'Launch', kind: 'task' }] }); // 6 counted
  apply({ op: 'change', attributed: b.sessionId, changes: [{ id: 'review', status: 'done' }] }, actor, b); // done 2
  apply({ op: 'change', changes: [{ id: 'docs', status: 'working' },
    { id: 'qa', status: 'blocked', blocker: { category: 'decision', reason: 'Choose the contact form wording' } }] });
  const file = join(f.root, 'plan.md');
  writeFileSync(file, '# Website refresh\n\n- [x] Draft layouts\n- [ ] Build templates\n');
  const capture = await captureDocument(file, f.root, async () => {}, undefined);
  apply({ op: 'bind', source: file, confirm: true }, actor, undefined, capture);
  const lastRevision = rev;

  service.listen(0, '127.0.0.1');
  await once(service, 'listening');
  const base = `http://127.0.0.1:${(service.address() as { port: number }).port}`;
  shell = await startLanguageFixture({ source: process.argv.includes('--source'), async service(q) {
    const url = new URL(q.path, base);
    if (url.origin !== base || q.method !== 'GET') return { status: 404, body: '{"error":"not-found"}' };
    url.search = new URLSearchParams(q.query).toString();
    const res = await fetch(url, { headers: { authorization: 'Bearer fixture-only' }, signal: AbortSignal.timeout(5000) });
    const body = await res.text();
    if (q.path === '/v1/subagent-runs' && res.ok && q.query?.view === 'useful') {
      // A bounded first page with more recorded children than it can list.
      const read = JSON.parse(body);
      read.counts = { ...read.counts, running: 1001, runs: 1001, children: 1001 };
      return { status: res.status, body: JSON.stringify(read) };
    }
    return { status: res.status, body };
  } });
  browser = await launchChromium(chromiumPath(option('--chromium')));
  const c = browser.page;
  await c.send('Runtime.enable'); await c.send('Page.enable'); await c.send('Accessibility.enable');
  await c.send('Emulation.setFocusEmulationEnabled', { enabled: true });
  async function evaluate<T = unknown>(expression: string): Promise<T> {
    const r = await c.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw Error(`${r.exceptionDetails.exception?.description ?? r.exceptionDetails.text} in ${expression.replace(/\s+/g, ' ').slice(0, 200)}`);
    return r.result.value as T;
  }
  let surface = 'panel', width = 390, touch = false;
  const guest = <T = unknown>(body: string) => evaluate<T>(`(()=>{const w=frame(${js(surface)}).contentWindow,d=w.document;${body}})()`);
  const hook = (id: string) => `[data-testid="${id}"]`;
  const by = (selector: string) => `d.querySelector(${js(selector)})`;
  async function wait(condition: string, what = condition) {
    const ok = await evaluate(`(async()=>{const end=performance.now()+8500;while(performance.now()<end){
      try{const w=frame(${js(surface)}).contentWindow,d=w.document;if(${condition})return true}catch{}
      await new Promise(r=>requestAnimationFrame(r));
    }return false})()`);
    assert.ok(ok, `${phase}: ${what}${ok ? '' : ` · ${await evaluate(`(()=>{try{const d=frame(${js(surface)}).contentDocument;return JSON.stringify(d.body.innerText.slice(0,200))+JSON.stringify(parent.qa.responses.filter(r=>r.path==='/v1/history').map(r=>r.status+':'+JSON.stringify(r.query)).slice(-6))+JSON.stringify(parent.qa.requests.filter(r=>r.path==='/v1/history').length)}catch(e){return String(e)}})()`)}`}`);
  }
  const exists = (selector: string) => wait(`!!${by(selector)}`, selector);
  const press = async (key: 'Enter' | ' ') => {
    const down = key === 'Enter' ? { key, code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' } : { key, code: 'Space', windowsVirtualKeyCode: 32 };
    await c.send('Input.dispatchKeyEvent', { type: 'keyDown', ...down });
    await c.send('Input.dispatchKeyEvent', { type: 'keyUp', ...down, text: undefined });
  };
  async function point(selector: string, at: 'center' | 'end' = 'center') {
    await exists(selector);
    return guest<[number, number]>(`const n=${by(selector)};n.scrollIntoView({block:'center'});const r=n.getBoundingClientRect(),o=w.frameElement.getBoundingClientRect();
      return [o.x+(${js(at)}==='end'?r.right-6:r.x+r.width/2),o.y+r.y+r.height/2]`);
  }
  const holds = (condition: string, ms = 1500) => evaluate<boolean>(`(async()=>{const end=performance.now()+${ms};while(performance.now()<end){try{const w=frame(${js(surface)}).contentWindow,d=w.document;if(${condition})return true}catch{}await new Promise(r=>requestAnimationFrame(r))}return false})()`);
  /** A press that lands while the frame repaints can be lost: with `until`, the press is repeated until its effect shows. */
  async function click(selector: string, at: 'center' | 'end' = 'center', until?: string) {
    for (let attempt = 0; attempt < (until ? 4 : 1); attempt++) {
      const [x, y] = await point(selector, at);
      if (touch) {
        await c.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
        await c.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      } else for (const type of ['mousePressed', 'mouseReleased']) await c.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
      if (!until || await holds(until)) return;
    }
    throw Error(`${phase}: ${selector} did not respond`);
  }
  const requests = (pattern: string) => evaluate<number>(`qa.requests.filter(q=>q.surface===${js(surface)}&&${pattern}).length`);
  const activityRequests = () => requests(`q.path==='/v1/history'&&q.query?.through`);
  const historyRequests = () => requests(`q.path==='/v1/history'&&!q.query?.through`);
  const digestRequests = () => requests(`q.path==='/v1/change-digest'`);
  const deviceWrites = () => evaluate<number>(`qa.storageLog.filter(l=>l.op==='set'&&l.scope==='device').length`);
  async function accessibility() {
    const frames = await c.send('Page.getFrameTree');
    const frameId = frames.frameTree.childFrames.find((entry: any) => entry.frame.url.endsWith(`/ui/${surface}/index.html`)).frame.id;
    return (await c.send('Accessibility.getFullAXTree', { frameId })).nodes as any[];
  }
  async function axExpanded(name: string) {
    const node = (await accessibility()).find(n => n.name?.value?.includes(name) && n.properties?.some((p: any) => p.name === 'expanded'));
    return node?.properties.find((p: any) => p.name === 'expanded')?.value?.value as boolean | undefined;
  }
  // A press that lands while the frame is repainting can be lost, so each view is asked for until it shows.
  // A new ready snapshot repaints the whole frame without flushing the guest's request timers (which qa.tick would).
  const repaint = () => evaluate(`qa.ready(${js(surface)});true`);
  const view = async (name: string) => {
    const shown = name === 'document' ? `!!${by(hook('document-view'))}` : `!!${by(`${hook(`plan-view-${name}`)} button[aria-pressed="true"]`)}`;
    for (let attempt = 0; attempt < 4; attempt++) {
      await click(`${hook(`plan-view-${name}`)} button`);
      if (await evaluate(`(async()=>{const end=performance.now()+1500;while(performance.now()<end){try{const w=frame(${js(surface)}).contentWindow,d=w.document;if(${shown})return true}catch{}await new Promise(r=>requestAnimationFrame(r))}return false})()`)) return;
    }
    throw Error(`${phase}: the ${name} view did not open`);
  };
  /** No clipping: every listed box fits its frame and is not cut by its own box. */
  const fit = (selector: string) => guest<{ page: boolean; clipped: string[] }>(`const out=[];
    for(const n of d.querySelectorAll(${js(selector)})){const r=n.getBoundingClientRect();if(!r.width)continue;
      if(n.scrollWidth>n.clientWidth+1||r.right>w.innerWidth+1||r.left<-1)out.push((n.dataset.testid||n.className)+':'+Math.round(r.left)+'-'+Math.round(r.right)+'/'+n.scrollWidth+'>'+n.clientWidth)}
    return {page:d.documentElement.scrollWidth<=w.innerWidth+1,clipped:out}`);
  const viewButtons = `${hook('plan-view')} button`;
  const labelLines = () => guest<number[]>(`return [...d.querySelectorAll(${js(viewButtons)})].map(n=>{
    const tops=new Set(),walk=d.createTreeWalker(n,4);
    for(let t=walk.nextNode();t;t=walk.nextNode()){const r=d.createRange();r.selectNodeContents(t);for(const q of r.getClientRects())if(q.width>0)tops.add(Math.round(q.top))}
    return tops.size})`);

  async function start(name: string, size: number, locale: Locale, dark: boolean, coarse: boolean) {
    surface = name; width = size; touch = coarse;
    await c.send('Emulation.setDeviceMetricsOverride', { width, height: 844, deviceScaleFactor: 1, mobile: coarse });
    await c.send('Emulation.setTouchEmulationEnabled', { enabled: coarse });
    await evaluate(`window.__previous=true`);
    await c.send('Page.navigate', { url: `http://127.0.0.1:${shell!.port}/` });
    await evaluate(`(async()=>{while(window.__previous||!window.qa||!frame(${js(surface)}))await new Promise(r=>requestAnimationFrame(r));
      document.querySelector('#outside').hidden=true;document.querySelectorAll('section').forEach(n=>n.style.margin='0');
      qa.context(${js(actor.sessionId)});${dark ? 'qa.dark();' : ''}
      qa.workspace=q=>q.kind==='projects'?{kind:'projects',state:'ready',projects:[${js(liveProject)}]}:
        {kind:q.kind,state:'ready',projectId:q.projectId,sessions:${js(liveSessions)},worktrees:[],coverage:[{directory:${js(liveProject.directory)},state:'ready'}]};
      qa.pushWorkspace();
      qa.ready(undefined,{locale:${js(locale)},device:{formFactor:${js(coarse ? 'phone' : 'desktop')},pointer:${js(coarse ? 'coarse' : 'fine')}}});
      qa.show(${js(surface)},${width});return true})()`);
    await exists(`${hook('plan-view-list')} button`);
    await view('list');
    await exists(hook('item-build'));
  }

  const matrix = [
    ['panel', 390, false], ['panel', 375, true], ['panel', 320, false], ['panel', 320, true], ['page', 1280, false], ['page', 390, true],
  ] as const;
  for (const [name, size, coarse] of matrix) for (const locale of ['en', 'ru', 'zh-CN'] as const) for (const dark of [false, true]) {
    // Dark repeats only the English and Russian rail checks; the other cases cover light.
    if (dark && (name === 'page' || size === 320 || locale === 'zh-CN')) continue;
    const t = text[locale];
    phase = `${name} ${size} ${locale} ${dark ? 'dark' : 'light'}`;
    if (option('--case') && !phase.includes(option('--case')!)) continue;
    await start(name, size, locale, dark, coarse);
    let compoundCount: string | undefined;
    if (name === 'panel' && size === 390) {
      const lead = hook('subagent-entry');
      // The entry says what runs; the sub-agent that waits is in the Needs you count beside the reported decision.
      await wait(`/1[\\s,]?000\\+/.test(${by(lead)}?.textContent) && !${by(lead)}.querySelector('[data-kind="waiting"]')`, 'lower-bound running count entry');
      const png = await c.send('Page.captureScreenshot', { format: 'png' });
      writeFileSync(join(artifacts, `subagent-counts-${locale}-${dark ? 'dark' : 'light'}.png`), Buffer.from(png.data, 'base64'));
      compoundCount = await guest<string>(`return ${by(lead)}.textContent`);
      if (locale === 'ru' && !dark) {
        const badge = hook('needs-you-count');
        await wait(`${by(badge)}?.textContent==='2+'`, 'Needs you counts the reported decision and the waiting sub-agent');
        const badgeShot = await c.send('Page.captureScreenshot', { format: 'png' });
        writeFileSync(join(artifacts, 'needs-you-badge-ru.png'), Buffer.from(badgeShot.data, 'base64'));
        const sheet = hook('subagent-sheet');
        await click(lead, 'center', `!!${by(sheet)}`);
        const openSessionNames: string[] = [];
        for (const [id, accessibleName] of [[a.sessionId, 'Открыть сессию …n-a1b2'], [b.sessionId, 'Открыть сессию Helper session']] as const) {
          const card = `${sheet} ${hook(`subagent-toggle-host-${id}`)}`;
          await click(`${card} > summary`, 'center', `${by(card)}?.open===true`);
          const open = (await accessibility()).find(n => n.role?.value === 'button' && n.name?.value === accessibleName);
          assert.ok(open,
            `${phase}: Chromium exposes “${accessibleName}” for the expanded sub-agent`);
          openSessionNames.push(open.name.value);
        }
        const lineage = `${sheet} ${hook(`subagent-toggle-host-${b.sessionId}`)} .ap-sub-from`;
        await exists(lineage);
        assert.equal(await guest<string>(`return ${by(lineage)}.textContent`), 'из сессии …n-a1b2');
        await guest(`${by(lineage)}.scrollIntoView({block:'center'})`);
        const parentShot = await c.send('Page.captureScreenshot', { format: 'png' });
        writeFileSync(join(artifacts, 'subagent-parent-ru.png'), Buffer.from(parentShot.data, 'base64'));
        measurements.push({ phase, openSessionNames });
        await click(hook('subagent-sheet-close'), 'center', `!${by(sheet)}`);
      }
    }

    // List filter: one toggle after the segments, in List only.
    const filter = `${hook('plan-view-row')} ${hook('list-filter-unfinished')}`;
    await exists(filter);
    const row = await guest<any>(`const g=${by(hook('plan-view'))}.getBoundingClientRect(),t=${by(filter)}.getBoundingClientRect(),r=${by(hook('plan-view-row'))};
      const segments=[...${by(hook('plan-view'))}.querySelectorAll('button')];
      return {order:[...r.children].map(n=>n.dataset.testid),segments:segments.length,
        pressed:${by(filter)}.getAttribute('aria-pressed'),name:${by(filter)}.getAttribute('aria-label'),tag:${by(filter)}.tagName,
        sameRow:t.top<g.bottom-1,below:t.top>=g.bottom-1&&t.left>=-1,overlap:!(t.left>=g.right-1||t.right<=g.left+1||t.top>=g.bottom-1||t.bottom<=g.top+1),inside:t.right<=w.innerWidth+1&&t.left>=-1,
        height:t.height,width:t.width,segmentFit:segments.every(n=>n.scrollWidth<=n.clientWidth+1),
        segmentLines:segments.map(n=>Math.round(n.getBoundingClientRect().height)),
        rowWidth:Math.round(r.getBoundingClientRect().width),switchWidth:Math.round(g.width),toggleLeft:Math.round(t.left),
        segmentWidths:segments.map(n=>Math.round(n.getBoundingClientRect().width)),segmentLabels:segments.map(n=>n.textContent)}`);
    assert.deepEqual(row.order, ['plan-view', 'list-filter-unfinished']);
    assert.equal(row.segments, 4);
    assert.equal(row.tag, 'BUTTON'); assert.equal(row.pressed, 'false'); assert.equal(row.name, t.toggle);
    assert.ok(row.inside && !row.overlap && row.segmentFit, JSON.stringify(row));
    // overflow-wrap:anywhere keeps segmentFit true even for a broken word, so each view label must be one line.
    assert.deepEqual(await labelLines(), [1, 1, 1, 1], `${phase}: every view label on one line ${JSON.stringify(row)}`);
    // Where the row is too narrow for every label on one line, the toggle may take its own line below the views instead.
    if (size === 320) assert.ok(row.sameRow || row.below, `${phase}: the toggle stands beside or below the views ${JSON.stringify(row)}`);
    else assert.ok(row.sameRow, `${phase}: the toggle shares the view row ${JSON.stringify(row)}`);
    if (coarse) assert.ok(row.height >= 44 && row.width >= 44, `${phase}: coarse target ${row.width}x${row.height}`);
    assert.equal(await guest(`return !!d.querySelector('[data-testid="list-help-filters"]')`), false);
    const doneRow = hook('item-design');
    assert.equal(await guest(`return ${by(doneRow)}?.getClientRects().length>0`), true, 'done task listed by default');
    await click(filter, 'center', `${by(filter)}?.getAttribute('aria-pressed')==='true'`);
    await wait(`!${by(doneRow)}||!${by(doneRow)}.getClientRects().length`, 'unfinished only hides the done task');
    // The choice outlives a repaint, and the other views offer no toggle.
    await repaint();
    assert.equal(await guest(`return ${by(filter)}.getAttribute('aria-pressed')`), 'true');
    await click(filter, 'center', `${by(filter)}?.getAttribute('aria-pressed')==='false'`);
    await wait(`${by(doneRow)}?.getClientRects().length>0`, 'second press shows all tasks again');
    for (const other of ['map', 'document', 'history']) {
      await view(other);
      await wait(`!${by(filter)}&&!!${by(`${hook(`plan-view-${other}`)} button[aria-pressed="true"]`)}`, `no toggle in ${other}`);
      if (other === 'document' && name === 'panel' && size === 320 && !coarse) {
        const png = await c.send('Page.captureScreenshot', { format: 'png' });
        writeFileSync(join(artifacts, `plan-document-switch-${locale}.png`), Buffer.from(png.data, 'base64'));
      }
      assert.deepEqual(await labelLines(), [1, 1, 1, 1], `${phase}: all view labels stay on one line with ${other} selected`);
      assert.deepEqual(await fit(viewButtons), { page: true, clipped: [] }, `${phase}: view buttons fit with ${other} selected`);
      if (other === 'document') { await click(hook('document-back'), 'center', `!!${by(`${hook('plan-view-map')} button[aria-pressed="true"]`)}`); }
    }
    await view('list'); await exists(filter);

    // Task rows: whole row opens by pointer and keyboard, no chevron, state kept across a repaint.
    const toggle = hook('item-toggle-docs'), line = `${toggle} > summary`;
    assert.equal(await guest(`return ${by(line)}.querySelectorAll('.ap-icon').length`), 0, 'no chevron in a row');
    assert.equal(await guest(`return ${by(toggle)}.open`), false);
    await click(line, 'end', `${by(toggle)}.open===true`);
    assert.equal(await axExpanded('Write the editing guide'), true);
    await click(line, 'end', `${by(toggle)}.open===false`);
    await guest(`${by(line)}.focus()`);
    await press('Enter'); await wait(`${by(toggle)}.open===true`, 'Enter opens it');
    await press(' '); await wait(`${by(toggle)}.open===false`, 'Space closes it');
    await press(' '); await wait(`${by(toggle)}.open===true`, 'Space opens it');
    await repaint();
    await wait(`${by(toggle)}?.open===true`, 'open row stays open across a repaint');
    // The opened task: a short reporter line, no assignee line without a recorded or linked session.
    await exists(hook('task-report-docs'));
    await click(`${hook('task-report-docs')} > summary`, 'center', `${by(hook('task-report-docs'))}.open===true`);
    const facts = await guest<any>(`const dl=${by(hook('item-toggle-docs'))};
      const pair=[...dl.querySelectorAll('div')].find(x=>x.querySelector('dt')?.textContent.startsWith(${js(t.by)}));
      return {by:pair?.querySelector('dd')?.textContent??null,assignee:!!${by(hook('task-assignee-docs'))},
        needs:dl.querySelector('.ap-ready-none')?.textContent??null,info:!!dl.querySelector('.ap-info-btn'),
        fit:[...dl.querySelectorAll('dd,dt')].every(n=>n.scrollWidth<=n.clientWidth+1)}`);
    assert.equal(facts.assignee, false, `${phase}: unassigned task shows no assignee line`);
    assert.ok(facts.by, `${phase}: a "${t.by}" line ${JSON.stringify(facts)}`);
    assert.ok(!/(reported directly|напрямую|直接报告)/i.test(facts.by), `${phase}: short reporter wording ${facts.by}`);
    assert.equal(facts.needs, t.none, `${phase}: the empty prerequisites line`);
    assert.ok(facts.info && facts.fit, JSON.stringify(facts));
    await click(`${hook('item-toggle-build')} > summary`, 'end', `${by(hook('item-toggle-build'))}.open===true`);
    await exists(hook('task-assignee-build'));
    assert.deepEqual(await fit('.ap-rfacts dd,.ap-rfacts dt,.ap-trow-line'), { page: true, clipped: [] }, `${phase}: rows fit`);

    // History: counts only where they change, totals as accessible text; Activity collapsed beneath it.
    const beforeActivity = await activityRequests();
    await view('history'); await wait(FULL_HISTORY);
    await exists(hook('activity-toggle'));
    await exists(hook(`revision-${lastRevision}`));
    assert.equal(await activityRequests(), beforeActivity, `${phase}: opening History reads no activity`);
    assert.ok(await historyRequests() > 0, 'History reads its Revisions');
    const history = await guest<any>(`const t=s=>d.querySelector('[data-testid="'+s+'"]')?.textContent??null;
      return {counts:{one:t('revision-row-counts-1'),seven:t('revision-row-counts-7'),eight:t('revision-row-counts-8'),nine:t('revision-row-counts-9'),ten:t('revision-row-counts-10')},
        totals:{nine:t('revision-row-totals-9'),ten:t('revision-row-totals-10'),one:t('revision-row-totals-1')},
        expanded:${by(hook('activity-toggle'))}.getAttribute('aria-expanded'),
        below:!!(${by(hook(`history-${plan}`))}.compareDocumentPosition(${by(hook('activity-toggle'))})&4),
        ids:d.body.innerText.includes('Task IDs')||!!${by(hook('activity-task-ids'))},inList:!!${by(hook(`activity-revision-${lastRevision}`))}}`);
    assert.equal(history.counts.one, t.full, 'oldest row shows both totals');
    assert.equal(history.counts.seven, t.counted); assert.equal(history.counts.eight, t.changed);
    assert.equal(history.counts.nine, null); assert.equal(history.counts.ten, null);
    assert.equal(history.totals.nine, t.total); assert.equal(history.totals.ten, t.total);
    assert.equal(history.totals.one, null, 'a full row needs no second copy');
    assert.equal(history.expanded, 'false'); assert.equal(history.below, true); assert.equal(history.ids, false); assert.equal(history.inList, false);
    // Assistive technology reads the unchanged row's totals.
    assert.ok((await accessibility()).some(n => typeof n.name?.value === 'string' && n.name.value.includes(t.total)), `${phase}: totals reach the accessibility tree`);
    assert.deepEqual(await fit('.ap-history-row,.ap-activity-toggle,.ap-scope-chart'), { page: true, clipped: [] }, `${phase}: History fits`);

    // Opening Activity: one page read, no review point, no digest read, IDs only behind their control.
    // History's own reads (Revisions, and on the board its digest) settle first, so only Activity can change the counts.
    for (let last = -1, same = 0; same < 4;) { const n = (await digestRequests()) * 1000 + await historyRequests(); same = n === last ? same + 1 : 0; last = n; await new Promise(r => setTimeout(r, 200)); }
    const writes = await deviceWrites(), digests = await digestRequests();
    await click(hook('activity-toggle'), 'center', `${by(hook('activity-toggle'))}.getAttribute('aria-expanded')==='true'`);
    await exists(hook(`activity-revision-${lastRevision}`));
    assert.equal(await activityRequests(), beforeActivity + 1, `${phase}: one activity page`);
    const activityLine = (revision: number) => `${hook(`activity-revision-${revision}`)} .ap-activity-report`;
    const relay = activityLine(8), direct = activityLine(4);
    await wait(`${by(relay)}?.textContent.includes('Helper session')`, 'the live helper title is shown');
    if (name === 'panel' && size === 390) {
      await guest(`${by(relay)}.scrollIntoView({block:'center'})`);
      const png = await c.send('Page.captureScreenshot', { format: 'png' });
      writeFileSync(join(artifacts, `reporters-${locale}-${dark ? 'dark' : 'light'}.png`), Buffer.from(png.data, 'base64'));
      if (locale === 'en') {
        const titleFit = (title: string) => guest<{ lines: number; startsBelow: boolean }>(`const walk=d.createTreeWalker(${by(relay)},4),tops=new Set(),title=${js(title)};
          let firstTop;for(let n=walk.nextNode();n;n=walk.nextNode()){const r=d.createRange();r.selectNodeContents(n);
            firstTop??=[...r.getClientRects()].find(rect=>rect.width>0)?.top;
            const i=n.textContent.indexOf(title);if(i<0)continue;r.setStart(n,i);r.setEnd(n,i+title.length);
            for(const rect of r.getClientRects())if(rect.width>0)tops.add(Math.round(rect.top))}
          return {lines:tops.size,startsBelow:Math.min(...tops)>firstTop+1}`);
        assert.deepEqual(await titleFit('Helper session'), { lines: 1, startsBelow: true }, `${phase}: the whole title moves below the phrase's first line`);
        assert.ok((await accessibility()).some(n => n.name?.value?.includes('Helper session')), `${phase}: the complete name is available to assistive technology`);
        if (!dark) {
          const longTitle = 'Helper session for reviewing layouts, copy, forms, confirmation messages and error handling';
          await evaluate(`const original=qa.workspace;qa.workspace=q=>{const reply=original(q);
            return reply.sessions?{...reply,sessions:reply.sessions.map(s=>s.id===${js(b.sessionId)}?{...s,title:${js(longTitle)}}:s)}:reply};
            qa.pushWorkspace();qa.workspace=original`);
          await wait(`${by(relay)}?.textContent.includes(${js(longTitle)})`, 'the long live title is shown intact');
          assert.ok((await titleFit(longTitle)).lines > 1, `${phase}: a longer title can still reflow`);
          assert.deepEqual(await fit(relay), { page: true, clipped: [] }, `${phase}: long title is not clipped`);
        }
      }
    }
    if (locale === 'ru') {
      assert.match(await guest<string>(`return ${by(direct)}.textContent`), /от сессии …n-a1b2$/);
      assert.match(await guest<string>(`return ${by(relay)}.textContent`), /через сессию Website refresh plan coordinator за сессию Helper session$/);
    }
    if (locale === 'ru' && compoundCount) assert.match(compoundCount, /^1\u00a0000\+ субагентов/);
    assert.equal(await deviceWrites(), writes, `${phase}: opening Activity saves no review point`);
    assert.equal(await digestRequests(), digests, `${phase}: opening Activity reads no digest`);
    assert.equal(await guest(`const s=d.querySelector('[data-testid="plan-activity"]').innerText;return /Task IDs|Идентификаторы задач:|任务 ID：/.test(s)`), false, `${phase}: no ID before the control`);
    const idsControl = hook('activity-task-ids');
    assert.equal(await guest(`return ${by(idsControl)}.textContent`), t.ids);
    await click(idsControl, 'center', `${by(idsControl)}.getAttribute('aria-pressed')==='true'`);
    await wait(`/design|build|review|docs/.test(${by(hook('plan-activity'))}.innerText)`, 'IDs after the control');
    await repaint();
    await wait(`${by(idsControl)}?.getAttribute('aria-pressed')==='true'`, 'the choice survives a repaint');
    assert.equal(await activityRequests(), beforeActivity + 1, `${phase}: a repaint reads no page`);
    assert.deepEqual(await fit('.ap-activity-report,.ap-activity button,.ap-activity .ap-history-row'), { page: true, clipped: [] }, `${phase}: Activity fits`);
    await click(hook('activity-toggle'), 'center', `${by(hook('activity-toggle'))}.getAttribute('aria-expanded')==='false'`);
    await wait(`!${by(idsControl)}`, 'closing hides the control');
    // Back in List there is no Activity section at all.
    await view('list'); await exists(hook('item-build'));
    assert.equal(await guest(`return !!${by(hook('activity-toggle'))}`), false, `${phase}: List has no Activity`);

    // Document: the age line is short on screen and complete as accessible text.
    await view('document');
    await exists(hook('document-not-rechecked'));
    const doc = await guest<any>(`const n=${by(hook('document-not-rechecked'))},v=n.querySelector('[aria-hidden="true"]'),s=n.querySelector('.ap-sr');
      return {visible:v?.textContent,sr:s?.textContent,title:n.title,srBox:s.getBoundingClientRect().width,shownBox:v.getBoundingClientRect().width}`);
    assert.equal(doc.visible, t.short); assert.equal(doc.sr, t.statement); assert.equal(doc.title, t.statement);
    assert.ok(doc.srBox <= 1 && doc.shownBox > 8, `${phase}: only the short form is on screen ${JSON.stringify(doc)}`);
    assert.deepEqual(await fit('.ap-doc-facts,.ap-doc-facts>*'), { page: true, clipped: [] }, `${phase}: document facts fit`);
    measurements.push({ phase, toggle: { width: row.width, height: row.height, sameRow: row.sameRow }, segmentHeights: row.segmentLines, segmentWidths: row.segmentWidths, segmentLabels: row.segmentLabels });
    checks.push(phase);
  }
  assert.ok(checks.length > 0, 'at least one reading-view case matches');

  // Run once, after the History checks that depend on the fixture's original revision.
  phase = 'List filter focus across a new revision';
  await view('list');
  const filter = hook('list-filter-unfinished');
  const filterFocused = () => guest<boolean>(`return d.hasFocus() && d.activeElement === ${by(filter)}`);
  const focusFilter = async () => {
    await guest(`${by(filter)}.focus()`);
    assert.ok(await filterFocused(), 'Unfinished owns focus before the poll');
  };
  const revisionPainted = () => `${by('article[data-reading]')}?.dataset.revision==='${rev}' && ${by(filter)}`;
  await focusFilter();
  apply({ op: 'change', changes: [{ id: 'launch', status: 'working' }] }, actor, undefined, capture);
  await evaluate(`qa.tick(${js(surface)})`);
  await wait(revisionPainted(), 'new revision and rebuilt Unfinished filter');
  const populated = await filterFocused();

  await focusFilter();
  apply({ op: 'revise', items: [] }, actor, undefined, capture);
  await evaluate(`qa.tick(${js(surface)})`);
  await wait(`${revisionPainted()} && ${by('.ap-tasks[data-complete]')} && !${by('ul.ap-items')}`, 'complete empty Tasks section and rebuilt Unfinished filter');
  assert.deepEqual({ populated, empty: await filterFocused() }, { populated: true, empty: true }, 'Unfinished keeps focus across populated and empty revision repaints');
  checks.push(phase);

  assert.deepEqual(c.errors, []);
  writeFileSync(join(artifacts, 'reading-views.json'), JSON.stringify({ chromium: browser.version, checks, measurements }, null, 2) + '\n');
  console.log(`Reading views rendered QA passed (${checks.length} cases).`);
} catch (e) {
  console.error(`Reading views phase: ${phase}`);
  throw e;
} finally {
  await browser?.stop();
  await shell?.stop();
  if (service.listening) { service.close(); await once(service, 'close'); }
  f.cleanup();
}
