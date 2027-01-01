// OpenChamber's workflow runs in the real rail and board guests: the built progress service over a disposable store, and
// a synthetic SDK host that answers the workflow calls. Not native-host, phone or screen-reader-speech proof.
// Usage: workflow-runs-qa.ts --source --chromium <binary> --artifacts <dir>
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createProgressServer } from '../../service/server.ts';
import { javascriptLiteral as js } from '../../shared/javascript-literal.ts';
import { productionFixture } from '../fixtures/production.ts';
import { artifactDirectory, option } from './driver-options.ts';
import { internalCopy } from './interface-copy.ts';
import { startLanguageFixture } from './interface-language-fixture.ts';
import { chromiumPath, launchChromium } from './phone-cdp.ts';

const artifacts = artifactDirectory('workflow-runs-qa.ts --source --chromium <path> --artifacts <dir>');
const NOW = Date.now(), min = 60_000;
type Agent = { index: number; phase: string | null; state: string; sessionId: string | null; startedAt: number | null; endedAt: number | null };
type Run = { id: string; sessionId: string; name: string; description: string; state: string; attempt: number; createdAt: number; startedAt: number | null; endedAt: number | null; currentPhase: string | null; phases: string[]; agentsTotal: number; agents: Agent[] };
const agent = (index: number, state: string, sessionId: string | null, phase = 'Review'): Agent => ({ index, phase, state, sessionId, startedAt: NOW - 5 * min, endedAt: state === 'running' ? null : NOW - 2 * min });
const run = (id: string, state: string, ago: number, extra: Partial<Run> = {}): Run => {
  const active = ['awaiting-approval', 'running', 'waiting'].includes(state), started = state !== 'awaiting-approval' && state !== 'declined', agents = extra.agents ?? [];
  return { id, sessionId: 'M', name: `sample-${id}`, description: 'Synthetic workflow', state, attempt: started ? 1 : 0, createdAt: NOW - ago * min, startedAt: started ? NOW - ago * min : null, endedAt: active ? null : NOW - (ago - 1) * min,
    currentPhase: started ? 'Review' : null, phases: ['Review', 'Decide', 'Report'], agentsTotal: agents.length, agents, ...extra };
};
const ready = (runs: Run[], extra: object = {}) => ({ kind: 'workflow-runs', sessionId: 'M', state: 'ready', runs, runsTotal: runs.length, complete: true, ...extra });
const none = (state: string) => ({ kind: 'workflow-runs', sessionId: 'M', state, runs: [], runsTotal: 0, complete: false });

const f = productionFixture(), source = f.source.id;
f.store.bindReads(source, true);
f.store.apply({ op: 'start', plan: 'sample-plan', oid: 'start', rev: 0, title: 'Sample plan', items: [{ id: 'check', kind: 'task', title: 'Review example output', status: 'working' }, { id: 'write', kind: 'task', title: 'Write example', status: 'pending' }] }, f.actor);
f.store.apply({ op: 'start', plan: 'other-plan', oid: 'start-b', rev: 0, title: 'Other plan', items: [{ id: 'other', kind: 'task', title: 'Other task', status: 'pending' }] }, { ...f.actor, sessionId: 'B' });
const before = JSON.stringify(['sample-plan', 'other-plan'].map(id => f.store.get(source, id)));
const bearer = 'fixture-only', service = createProgressServer(f.store, bearer);
const checks: string[] = [], screenshots: string[] = [];
let shell: Awaited<ReturnType<typeof startLanguageFixture>> | undefined, browser: Awaited<ReturnType<typeof launchChromium>> | undefined;
let phase = 'startup', passed = false;
const step = async (name: string, body: () => Promise<void>) => { phase = name; await body(); checks.push(name); };

/** The host's side of the workflow calls. `wf.answers[session]` is a snapshot, an error code, or 'hold'. */
const hostScript = `
window.wf={answers:{},open:'ok',subs:[],log:[],held:[],opens:[],opened:[]};
qa.answer=(s,m,{result,reject,send})=>{
  const q=m.payload||{};
  if(m.type==='open-session'){wf.opened.push([s,q.sessionId]);result();return true}
  if(!String(m.type).startsWith('workflow-run'))return false;
  wf.log.push([s,m.type,q.sessionId??null]);
  if(m.type==='workflow-runs-unsubscribe'){wf.subs=wf.subs.filter(x=>x.id!==q.subscriptionId||x.surface!==s);result();return true}
  if(m.type==='workflow-run-open'){wf.opens.push([s,q.sessionId,q.runId]);const go=()=>wf.open==='ok'||wf.open==='hold'?result():reject(wf.open);if(wf.open==='hold')wf.held.push(go);else go();return true}
  const answer=wf.answers[q.sessionId]??{kind:'workflow-runs',sessionId:q.sessionId,state:'ready',runs:[],runsTotal:0,complete:true};
  if(typeof answer==='string'&&answer!=='hold'){reject(answer);return true}
  if(m.type==='workflow-runs-list'){result(answer);return true}
  wf.subs.push({surface:s,id:q.subscriptionId,session:q.sessionId,at:Date.now()});
  const push=x=>send({type:'workflow-runs',payload:{subscriptionId:q.subscriptionId,snapshot:x}});
  if(answer==='hold')wf.held.push(x=>{result();push(x)});else{result();push(answer)}
  return true};
wf.push=(session,snapshot)=>{wf.answers[session]=snapshot;for(const x of wf.subs)if(x.session===session)frame(x.surface).contentWindow.postMessage({channel:'openchamber.sdk',v:1,type:'workflow-runs',payload:{subscriptionId:x.id,snapshot}},location.origin)};
const session=(id,parentId,title,activity,createdAt)=>({id,title,projectId:'alpha',directory:'/fixture/Alpha',parentId,createdAt,updatedAt:createdAt,archivedAt:null,worktree:null,activity,outcome:null,items:[]});
wf.sessions=[session('M',null,'Planner session','running',1),session('C1','M','Review the first file','running',2),session('C2','M','Same words as a run','running',3),session('B',null,'Other session','idle',4)];
qa.workspace=q=>q.kind==='projects'?{kind:'projects',state:'ready',projects:[{id:'alpha',name:'Alpha',directory:'/fixture/Alpha'}]}:q.kind==='worktrees'?{kind:'worktrees',projectId:q.projectId,state:'ready',worktrees:[]}:{kind:'sessions',projectId:q.projectId,state:'ready',coverage:[{directory:'/fixture/Alpha',state:'ready'}],sessions:wf.sessions};
true`;

try {
  service.listen(0, '127.0.0.1'); await once(service, 'listening');
  const base = `http://127.0.0.1:${(service.address() as { port: number }).port}`;
  shell = await startLanguageFixture({ source: process.argv.includes('--source'), async service(q) {
    const url = new URL(q.path, base);
    url.search = new URLSearchParams(q.query).toString();
    const reply = await fetch(url, { method: q.method, body: q.body, headers: { authorization: `Bearer ${bearer}` }, signal: AbortSignal.timeout(5000) });
    return { status: reply.status, body: await reply.text() };
  } });
  browser = await launchChromium(chromiumPath(option('--chromium')));
  const c = browser.page;
  await c.send('Runtime.enable'); await c.send('Page.enable'); await c.send('Accessibility.enable');
  await c.send('Emulation.setFocusEmulationEnabled', { enabled: true });
  const evaluate = async <T = unknown>(expression: string): Promise<T> => {
    const r = await c.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value as T;
  };
  let surface: 'panel' | 'page' = 'panel', width = 360;
  const guest = <T = unknown>(body: string) => evaluate<T>(`(()=>{const w=frame(${js(surface)}).contentWindow,d=w.document,by=id=>d.querySelector('[data-testid="'+id+'"]');${body}})()`);
  const wait = async (condition: string) => {
    const ok = await evaluate(`(async()=>{const end=performance.now()+8000;while(performance.now()<end){try{const w=frame(${js(surface)}).contentWindow,d=w.document,by=id=>d.querySelector('[data-testid="'+id+'"]');if(${condition})return true}catch{}await new Promise(r=>requestAnimationFrame(r))}return false})()`);
    assert.ok(ok, `${phase}: ${surface}: ${condition}; ${await guest('return d.body?.innerText.slice(0,900)')}`);
  };
  const settled = () => guest('return new Promise(r=>w.requestAnimationFrame(()=>w.requestAnimationFrame(()=>r(true))))');
  const press = async (key: string, shift = false) => { const code = { Enter: 13, Escape: 27, Tab: 9 }[key]; for (const type of ['keyDown', 'keyUp']) await c.send('Input.dispatchKeyEvent', { type, key, code: key, windowsVirtualKeyCode: code, modifiers: shift ? 8 : 0, ...(key === 'Enter' && type === 'keyDown' ? { text: '\r' } : {}) }); };
  const click = async (selector: string) => {
    // A repaint can replace the target: press only where it stood still for two frames.
    let at: [number, number] | null = null;
    for (let tries = 0; !at && tries < 20; tries++) {
      await wait(`d.querySelector(${js(selector)})`);
      at = await guest<[number, number] | null>(`const q=()=>d.querySelector(${js(selector)}),o=w.frameElement.getBoundingClientRect(),spot=()=>{const r=q()?.getBoundingClientRect();return r?[o.x+r.x+r.width/2,o.y+r.y+r.height/2]:null};q()?.scrollIntoView({block:'center'});const a=spot();return new Promise(r=>w.requestAnimationFrame(()=>w.requestAnimationFrame(()=>{const b=spot();r(a&&b&&a[0]===b[0]&&a[1]===b[1]?b:null)})))`);
    }
    assert.ok(at, `${phase}: ${selector} stands still`);
    const [x, y] = at;
    for (const type of ['mousePressed', 'mouseReleased']) await c.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
  };
  const id = (testid: string) => `[data-testid="${testid}"]`;
  const push = (snapshot: object, session = 'M') => evaluate(`wf.push(${js(session)},${js(snapshot)});true`);
  const answer = (value: object | string, session = 'M') => evaluate(`wf.answers[${js(session)}]=${js(value)};true`);
  const show = async (next: 'panel' | 'page', size: number, height = 820) => {
    surface = next; width = size;
    await c.send('Emulation.setDeviceMetricsOverride', { width: size, height, deviceScaleFactor: 1, mobile: false });
    await evaluate(`qa.show(${js(next)},${size});frame(${js(next)}).style.height='${height}px';true`);
    await wait(`w.innerWidth===${size}`);
  };
  const shot = async (name: string) => {
    await settled();
    const { data } = await c.send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(join(artifacts, `${name}.png`), Buffer.from(data, 'base64')); screenshots.push(`${name}.png`);
  };
  const reload = async () => { await evaluate(`qa.reload(${js(surface)});true`); await wait(`w.location.search.startsWith('?reload=')&&by('progress-root')?.getAttribute('aria-busy')==='false'`); };
  /** Sessions this document is subscribed to. A real host ends a frame's subscriptions with the frame, also one sent while it unloads. */
  const subscribed = () => guest<string[]>(`const born=w.performance.timeOrigin+w.performance.getEntriesByType('navigation')[0].domInteractive;return window.wf.subs.filter(x=>x.surface===${js(surface)}&&x.at>=born).map(x=>x.session)`);
  const openSheet = async () => { if (!await guest(`return !!by('workflow-sheet')`)) await click(id('workflow-entry')); await wait(`by('workflow-sheet')`); };
  const row = (run: string) => guest<{ text: string; state: string; agents: boolean } | null>(`const n=by('workflow-run-${run}');return n&&{text:n.innerText.replace(/\\s+/g,' '),state:n.querySelector('.ap-sub-chip').innerText,agents:!!n.querySelector('[data-testid^="workflow-agents-"]')}`);
  const fits = async (label: string) => assert.deepEqual(await guest(`const cw=d.documentElement.clientWidth;return [d.documentElement.scrollWidth<=cw,[...d.querySelectorAll('.ap-wf-run,.ap-wf-run *,[data-testid="workflow-entry"]')].filter(n=>n.getClientRects().length&&(n.getBoundingClientRect().right>cw+.5||n.getBoundingClientRect().left<-.5)).map(n=>n.className)]`), [true, []], `${label}: nothing is cut off`);
  /** Every painted word, without one-time announcements and running ages. */
  const painted = () => guest<string[]>(`const t=d.createTreeWalker(d.body,4),out=[];while(t.nextNode()){const p=t.currentNode.parentElement;if(p.closest('script,style,[role="status"],[aria-live]')||!p.getClientRects().length||p.closest('time'))continue;const x=t.currentNode.data.trim();if(x&&!/^<?\\d+ (s|sec|min)/.test(x))out.push(x)}return out`);

  await c.send('Page.navigate', { url: `http://127.0.0.1:${shell.port}/` });
  await evaluate(`(async()=>{while(!window.qa)await new Promise(r=>requestAnimationFrame(r));document.querySelector('#outside').hidden=true;document.querySelectorAll('section').forEach(n=>n.style.margin='0');${hostScript}})()`);
  const context = (session: string | null) => evaluate(`qa.context(${js(session)});true`);
  await context('M');
  // Restarted frames read the workspace this driver describes.
  await show('panel', 360); await reload(); await wait(`by('plan-title')`);

  await step('Off, refused, unsupported, unknown, failed, loading and empty show nothing', async () => {
    for (const next of ['panel', 'page'] as const) {
      await show(next, next === 'panel' ? 360 : 1200);
      await answer(ready([])); await reload(); await wait(next === 'panel' ? `by('subagent-entry')` : `by('plan-row-sample-plan')`);
      if (next === 'page') { await click(id('plan-row-sample-plan')); await wait(`by('subagent-line')`); }
      const detail = `d.body.innerText.includes('Write example')&&by('incomplete-counts')`; await wait(detail);
      const usual = await painted();
      for (const value of [none('unavailable'), 'NOT_GRANTED', 'UNSUPPORTED', 'NOT_FOUND', 'HOST_REJECTED', none('error'), none('loading')]) {
        await answer(value); await context('B'); await context('M');
        await evaluate(`wf.log.length=0;true`);
        if (next === 'page') { await reload(); await click(id('plan-row-sample-plan')); await wait(`by('subagent-line')`); } else await wait(`by('plan-title')?.textContent.includes('Sample plan')&&by('subagent-entry')`);
        await wait(detail); await evaluate(`new Promise(r=>setTimeout(()=>r(true),150))`);
        assert.equal(await guest(`return !!by('workflow-activity')`), false, JSON.stringify(value));
        assert.deepEqual(await painted(), usual, `${next}: ${JSON.stringify(value)} changes nothing`);
      }
    }
  });

  const agents = [agent(0, 'completed', 'S1'), agent(1, 'running', 'C1')];
  const every = [run('done-old', 'completed', 90, { agents: [agent(0, 'completed', 'S0')] }), run('declined', 'declined', 80), run('failed', 'failed', 70, { currentPhase: 'Decide', agents: [agent(0, 'failed', null)] }), run('stopped', 'stopped', 60),
    run('resumed', 'completed', 50, { attempt: 2, endedAt: NOW - 3 * min }), run('proposed', 'awaiting-approval', 6), run('asking', 'waiting', 12, { currentPhase: 'Decide' }), run('busy', 'running', 5, { agents })];
  await step('Every state in plain words: waiting, running, the run that ended last, and the rest folded', async () => {
    await show('panel', 360); await answer(ready(every)); await reload(); await wait(`by('workflow-entry')`);
    assert.equal(await guest(`return by('workflow-entry').textContent`), '1 workflow running');
    assert.equal(await guest(`return by('needs-you-count').textContent`), '2', 'the two that wait are counted where everything that waits is');
    await openSheet();
    assert.deepEqual(await guest(`return [...by('workflow-runs').children].map(n=>n.dataset.testid)`), ['asking', 'proposed', 'busy', 'resumed'].map(x => `workflow-run-${x}`));
    assert.deepEqual(await guest(`return [...by('workflow-earlier').querySelectorAll('li')].map(n=>n.dataset.testid)`), ['stopped', 'failed', 'declined', 'done-old'].map(x => `workflow-run-${x}`));
    assert.equal(await guest(`return by('workflow-earlier').open`), false);
    await shot('rail-states');
    await click(`${id('workflow-earlier')} summary`); await wait(`by('workflow-earlier').open`);
    assert.deepEqual((await Promise.all(every.map(r => row(r.id)))).map(r => r?.state), ['Completed', 'Declined', 'Failed', 'Stopped', 'Completed', 'Needs your approval', 'Needs your answer', 'Running']);
    assert.match((await row('busy'))!.text, /Phase 1 of 3: Review · 2 agents · started 5 minutes ago/);
    assert.match((await row('asking'))!.text, /Phase 2 of 3: Decide · started/);
    assert.match((await row('failed'))!.text, /Phase 2 of 3: Decide · 1 agent · ended/);
    assert.doesNotMatch((await row('done-old'))!.text, /Phase/, 'a completed run is in no phase');
    assert.match((await row('proposed'))!.text, /asked 6 minutes ago/);
    assert.equal(await guest(`return by('workflow-sheet').getAnimations({subtree:true}).length`), 0, 'nothing in the list moves');
    assert.doesNotMatch(await guest<string>(`return by('workflow-sheet').innerText`), /live|still|working/i);
  });
  await step('Repeated or unlisted phase names give no number', async () => {
    await push(ready([run('loop', 'running', 5, { phases: ['Review', 'Decide', 'Review'] }), run('other', 'running', 4, { currentPhase: 'Extra' }), run('cut', 'running', 3, { phases: ['Review', ...Array.from({ length: 99 }, (_, i) => `P${i}`)] }), run('start', 'running', 2, { currentPhase: null })]));
    await wait(`by('workflow-run-loop')`);
    assert.match((await row('loop'))!.text, /Phase: Review ·/); assert.match((await row('other'))!.text, /Phase: Extra ·/); assert.match((await row('cut'))!.text, /Phase: Review ·/);
    assert.doesNotMatch((await row('start'))!.text, /Phase/);
  });
  await step('A second attempt is the same run, says so, and counts its agents once', async () => {
    const first = [agent(0, 'completed', 'S1', 'Prepare'), agent(1, 'failed', 'S2', 'Finish')];
    await push(ready([run('again', 'failed', 30, { agents: first })])); await wait(`by('workflow-run-again')?.dataset.state==='failed'`);
    assert.equal(await guest(`return by('workflow-entry').textContent`), 'Workflow failed');
    await push(ready([run('again', 'running', 30, { attempt: 2, startedAt: NOW - 4 * min, agents: [first[0]!, agent(1, 'running', 'S3', 'Finish')] })]));
    await wait(`by('workflow-run-again')?.dataset.state==='running'`);
    assert.equal(await guest(`return d.querySelectorAll('.ap-wf-run').length`), 1);
    assert.match((await row('again'))!.text, /Attempt 2 · Phase 1 of 3: Review · 2 agents · resumed 4 minutes ago/);
    assert.equal(await guest(`return by('workflow-entry').textContent`), '1 workflow running');
  });
  await step('An incomplete or outdated list says so, and its counts are lower bounds', async () => {
    const many = Array.from({ length: 100 }, (_, i) => run(`r${i}`, i > 97 ? 'running' : 'completed', 200 - i));
    await push(ready(many, { runsTotal: 140, complete: false })); await wait(`by('workflow-coverage')`);
    assert.equal(await guest(`return by('workflow-coverage').textContent`), 'Showing 100 of 140 runs.');
    assert.equal(await guest(`return by('workflow-entry').textContent`), '2+ workflows running');
    assert.match(await guest<string>(`return by('workflow-earlier').querySelector('summary').innerText`), /97 earlier runs/);
    await shot('rail-incomplete');
    await push(ready([run('busy', 'running', 5, { agents, agentsTotal: 130 })], { complete: false })); await wait(`by('workflow-coverage')?.textContent==='Some runs may be missing.'`);
    assert.match((await row('busy'))!.text, /130 agents/);
    await push(ready([run('busy', 'running', 5)], { state: 'error', complete: false })); await wait(`by('workflow-coverage')?.textContent.startsWith('This list may be out of date.')`);
    await push(ready([run('busy', 'running', 5)])); await wait(`by('workflow-run-busy')&&!by('workflow-coverage')`);
  });
  await step('Another session drops the runs at once, a late reply is ignored, and one subscription is held', async () => {
    await answer('hold', 'B'); await evaluate(`wf.held.length=0;wf.log.length=0;true`);
    await context('B'); await wait(`by('plan-title')?.textContent.includes('Other plan')&&!by('workflow-activity')`);
    await evaluate(`(async()=>{while(!wf.held.length)await new Promise(r=>setTimeout(r,10));return true})()`);
    await context('M'); await wait(`by('plan-title')?.textContent.includes('Sample plan')`);
    // The one slot is free again when the host has answered for the session left behind.
    await evaluate(`wf.held.shift()(${js({ ...ready([{ ...run('late', 'waiting', 1), sessionId: 'B' }]), sessionId: 'B' })});true`);
    await wait(`by('workflow-entry')`);
    assert.equal(await guest(`return by('workflow-entry').textContent`), '1 workflow running');
    assert.deepEqual(await subscribed(), ['M']);
    assert.deepEqual(await evaluate(`[...new Set(wf.log.filter(x=>x[0]==='panel'&&x[1]!=='workflow-runs-unsubscribe').map(x=>x[2]))].sort()`), ['B', 'M']);
    await answer(ready([]), 'B'); await context(null); await wait(`by('unscoped-state')&&!by('workflow-activity')`);
    await evaluate(`new Promise(r=>setTimeout(()=>r(true),100))`);
    assert.deepEqual(await subscribed(), []);
  });
  await step('A session the host learns about later is asked again', async () => {
    await evaluate(`wf.all=wf.sessions;wf.sessions=wf.sessions.filter(s=>s.id!=='M');true`); await answer('NOT_FOUND'); await reload(); await context('M');
    await wait(`by('plan-title')?.textContent.includes('Sample plan')`);
    await answer(ready([run('busy', 'running', 5)]));
    await evaluate(`wf.sessions=wf.all;qa.pushWorkspace('panel');true`); await wait(`by('workflow-entry')`);
  });
  await step('Runs and sub-agents meet by exact session ID, both ways, and never by title', async () => {
    await push(ready([run('titled', 'running', 9, { name: 'Same words as a run', agents: [agent(0, 'running', null)] }), run('busy', 'running', 5, { agents })])); await wait(`by('workflow-entry')`); await openSheet(); await wait(`by('workflow-run-titled')`);
    assert.equal((await row('titled'))!.agents, false);
    assert.equal(await guest(`return by('workflow-agents-busy').getAttribute('aria-label')`), '2 agents, show in Sub-agents');
    await click(id('workflow-agents-busy')); await wait(`by('subagent-sheet')&&!by('workflow-sheet')&&d.activeElement===by('subagent-heading')`);
    const cards = await guest<Record<string, string>>(`return Object.fromEntries([...by('subagent-sheet').querySelectorAll('[data-session]')].map(n=>[n.dataset.session,n.querySelector('summary').textContent]))`);
    assert.match(cards.C1!, /in sample-busy/); assert.doesNotMatch(cards.C2 ?? '', /in /);
    assert.equal(await guest(`return by('subagent-sheet').querySelectorAll('[data-session="C1"]').length`), 1);
    await guest(`by('subagent-sheet').querySelector('[data-session="C1"] details').open=true`);
    await shot('rail-subagent-link');
    await click(`[data-session="C1"] ${id('subagent-workflow')}`); await wait(`by('workflow-sheet')&&d.activeElement===by('workflow-heading')`);
    await press('Escape'); await wait(`!by('workflow-sheet')&&d.activeElement===by('subagent-entry')`);
  });
  await step('Keyboard and screen reader: names, focus, Open, and one short reason when it is refused', async () => {
    await guest(`by('workflow-entry').focus()`); await press('Enter'); await wait(`d.activeElement===by('workflow-heading')`);
    for (let i = 0; i < 12 && !await guest(`return d.activeElement===by('workflow-open-busy')`); i++) await press('Tab');
    await wait(`d.activeElement===by('workflow-open-busy')`);
    await evaluate(`wf.open='hold';wf.held.length=0;wf.opens.length=0;true`);
    await press('Enter'); await wait(`by('workflow-open-busy').getAttribute('aria-busy')==='true'&&d.activeElement===by('workflow-open-busy')`);
    await press('Enter'); await settled();
    assert.deepEqual(await evaluate('wf.opens'), [['panel', 'M', 'busy']], 'pressing twice opens once');
    await evaluate(`wf.held.shift()();true`); await wait(`!by('workflow-open-busy').hasAttribute('aria-busy')&&!by('workflow-open-refused')`);
    for (const [code, words] of [['HOST_REJECTED', 'Not opened. It may belong to another project.'], ['UNSUPPORTED', 'The Workflows panel can’t open here.'], ['NO_DIRECTORY', 'Open a chat first.'], ['NOT_FOUND', 'OpenChamber no longer has this run.'], ['HOST_UNAVAILABLE', 'Couldn’t open this run.']] as const) {
      await evaluate(`wf.open=${js(code)};true`); await press('Enter');
      await wait(`by('workflow-open-refused')?.textContent===${js(words)}&&[...d.querySelectorAll('[role="status"]')].some(n=>n.textContent===${js(words)})`);
      assert.equal(await guest(`return d.activeElement===by('workflow-open-busy')&&!d.body.innerText.includes('synthetic-private')`), true);
    }
    await shot('rail-refused');
    await evaluate(`wf.open='ok';true`); await press('Enter'); await wait(`!by('workflow-open-refused')&&!d.querySelector('[aria-busy="true"]')`);
    const { nodes } = await c.send('Accessibility.getFullAXTree', { frameId: (await c.send('Page.getFrameTree')).frameTree.childFrames.find((x: any) => x.frame.url.includes('/ui/panel/')).frame.id });
    const named = (role: string) => nodes.filter((n: any) => !n.ignored && n.role?.value === role).map((n: any) => n.name?.value);
    assert.ok(named('region').includes('Workflows')); assert.ok(named('list').includes('Workflows'));
    for (const name of ['Open sample-busy in Workflows', '2 workflows running']) assert.ok(named('button').includes(name), `${name}: ${named('button')}`);
    await press('Escape'); await wait(`!by('workflow-sheet')&&d.activeElement===by('workflow-entry')`);
  });
  await step('Names and phases are literal text', async () => {
    const hostile = '<img src=x onerror="window.__run=1">\u202Eevil';
    await push(ready([run('odd', 'running', 5, { name: hostile, description: '<b>x</b>', currentPhase: '<i>Phase</i>', phases: ['<i>Phase</i>', 'B'] }), run('blank', 'waiting', 4, { name: '  ' }), run('when', 'running', 3, { startedAt: 1e18, createdAt: 1e18 })]));
    await openSheet(); await wait(`by('workflow-run-odd')`);
    assert.deepEqual(await guest(`return [by('workflow-run-odd').querySelector('bdi').textContent,!!by('workflow-sheet').querySelector('img,i,b'),w.__run??null,by('workflow-run-blank').querySelector('bdi').textContent]`), [hostile, false, null, 'Unnamed workflow']);
  });
  await step('Recorded host snapshot of 2.10.2', async () => {
    const recorded = JSON.parse(readFileSync(new URL('../fixtures/host-reads/workflows-main.json', import.meta.url), 'utf8'));
    await push({ ...recorded, sessionId: 'M', runs: recorded.runs.map((r: object) => ({ ...r, sessionId: 'M' })) });
    await wait(`by('workflow-entry').textContent==='1 workflow waiting'`);
    assert.equal(await guest(`return d.querySelectorAll('.ap-wf-run').length`), 6);
    assert.match((await row('wf_synthetic0006'))!.text, /Needs your answer.*Attempt 2 · Phase 2 of 3: Decide · 2 agents/);
  });
  await step('Three languages at 280, 360 and phone width, light and dark', async () => {
    const words = { en: '1 workflow running', ru: '1 рабочий процесс выполняется', 'zh-CN': '1 个工作流运行中' };
    for (const [language, entry] of Object.entries(words)) for (const [size, phone] of [[280, false], [360, false], [390, true]] as const) {
      await evaluate(`qa.ready(undefined,{locale:${js(language)},device:{formFactor:${js(phone ? 'phone' : 'desktop')},pointer:${js(phone ? 'coarse' : 'fine')},insets:{top:0,right:0,bottom:0,left:0},keyboard:0}});true`);
      await show('panel', size); await wait(`d.documentElement.lang===${js(language)}`);
      await push(ready(every, { runsTotal: 9, complete: false })); await push(ready(every)); await wait(`by('workflow-entry').textContent===${js(entry)}`);
      await openSheet(); await guest(`by('workflow-earlier').open=true`); await settled(); await fits(`${language} ${size}`);
      assert.deepEqual(internalCopy(await guest(`return by('workflow-sheet').innerText`), every.map(r => r.name)), []);
      if (phone) assert.deepEqual(await guest(`return [...d.querySelectorAll('.ap-wf-run button,[data-testid="workflow-entry"]')].filter(n=>{const r=n.getBoundingClientRect();return Math.min(r.width,r.height)<43.5}).map(n=>n.dataset.testid)`), [], 'touch targets');
      await guest(`by('workflow-earlier').open=false`);
      await shot(`rail-${language}-${size}`);
    }
    await evaluate(`qa.dark();true`); await show('panel', 280); await shot('rail-dark-280');
    await evaluate(`qa.ready(undefined,{locale:'en',device:undefined});true`); await show('panel', 360); await wait(`d.documentElement.lang==='en'`); await shot('rail-dark-360');
    await press('Escape');
  });
  /** The rows of the Needs you list, each as one line. */
  const waits = () => guest<string[]>(`return [...d.querySelectorAll('[data-testid="needs-you-observed-row"]')].map(n=>n.innerText.replace(/\\s+/g,' ').trim())`);
  const activity = (session: string, value: string) => evaluate(`wf.sessions=wf.sessions.map(s=>s.id===${js(session)}?{...s,activity:${js(value)}}:s);qa.pushWorkspace('panel');qa.pushWorkspace('page');true`);
  await step('Needs you on the rail: runs and sub-agents that wait, each once, with their own way in', async () => {
    const asking = run('asking', 'waiting', 12, { currentPhase: 'Decide', agents: [agent(0, 'running', 'C1')] }), proposed = run('proposed', 'awaiting-approval', 6);
    await push(ready([run('busy', 'running', 5)])); await wait(`by('workflow-entry')&&!by('needs-you-count')`);
    await push(ready([asking, proposed, run('busy', 'running', 5)])); await wait(`by('needs-you-count')?.textContent==='2'`);
    await guest(`by('needs-you-toggle').focus()`); await press('Enter'); await wait(`d.activeElement===by('needs-you-heading')`);
    assert.deepEqual(await waits(), ['sample-asking Workflow · Needs your answer · Phase 2 of 3: Decide Open', 'sample-proposed Workflow · Needs your approval Open'], 'oldest first');
    // The agent of the waiting run asks: one wait, told by the session that asks. A second session waits on its own.
    await activity('C1', 'waiting-question'); await activity('C2', 'waiting-permission'); await wait(`by('needs-you-count').textContent==='3'`);
    assert.deepEqual(await waits(), ['Review the first file Sub-agent · Question · in sample-asking Open session', 'Same words as a run Sub-agent · Permission Open session', 'sample-proposed Workflow · Needs your approval Open']);
    assert.equal(await guest(`return d.activeElement===by('needs-you-heading')`), true, 'an update takes no focus');
    assert.equal(await guest(`return by('needs-you-sheet').querySelectorAll('[data-testid="needs-you-hide"],time').length`), 0);
    await shot('rail-needs-you');
    await evaluate(`wf.opened.length=0;true`); await click(id('needs-you-open-agent-C2')); await wait('window.wf.opened.length'); assert.deepEqual(await evaluate('wf.opened'), [['panel', 'C2']]);
    // Opening a run says why it did not open, in this list too.
    await evaluate(`wf.open='NOT_FOUND';true`); await guest(`by('needs-you-run-open-proposed').focus()`); await press('Enter');
    await wait(`by('needs-you-run-open-refused')?.textContent==='OpenChamber no longer has this run.'&&d.activeElement===by('needs-you-run-open-proposed')`);
    await evaluate(`wf.open='ok';true`); await press('Enter'); await wait(`!by('needs-you-run-open-refused')`);
    // A list that may lack runs makes the whole number a lower bound, and says so in the list.
    await push(ready([asking, proposed], { complete: false })); await wait(`by('needs-you-count').textContent==='3+'&&by('needs-you-observed-partial')`);
    await push(ready([asking, proposed])); await wait(`by('needs-you-count').textContent==='3'&&!by('needs-you-observed-partial')`);
    // A row that goes hands its focus on; the last one takes the entry with it.
    await guest(`by('needs-you-run-open-proposed').focus()`); await push(ready([asking, run('proposed', 'declined', 6)]));
    await wait(`d.activeElement===by('needs-you-heading')&&d.body.innerText.includes('That no longer waits for you, so focus moved to Needs you.')`);
    await press('Tab'); await press('Tab'); await activity('C1', 'running'); await activity('C2', 'running'); await wait(`by('needs-you-count').textContent==='1'`);
    await guest(`by('needs-you-run-open-asking').focus()`); await push(ready([run('asking', 'completed', 12), run('busy', 'running', 5)]));
    await wait(`!by('needs-you-sheet')&&!by('needs-you-toggle')`); await settled();
    assert.equal(await guest(`return d.activeElement!==d.body&&d.activeElement.isConnected`), true, 'focus is not lost');
  });
  await step('Needs you list: three languages, 280 px and phone, light and dark, nothing cut', async () => {
    await activity('C1', 'waiting-question'); await push(ready([run('proposed', 'awaiting-approval', 6), run('asking', 'waiting', 12, { currentPhase: 'Decide', name: 'a-rather-long-workflow-name-without-any-space-in-it' })]));
    for (const language of ['en', 'ru', 'zh-CN']) for (const [size, phone] of [[280, false], [390, true]] as const) {
      await evaluate(`qa.ready(undefined,{locale:${js(language)},device:{formFactor:${js(phone ? 'phone' : 'desktop')},pointer:${js(phone ? 'coarse' : 'fine')},insets:{top:0,right:0,bottom:0,left:0},keyboard:0}});true`);
      await show('panel', size); await wait(`d.documentElement.lang===${js(language)}&&by('needs-you-count')?.textContent==='3'`);
      if (!await guest(`return !!by('needs-you-sheet')`)) await click(id('needs-you-toggle')); await wait(`by('needs-you-observed')`); await settled();
      assert.deepEqual(await guest(`const cw=d.documentElement.clientWidth;return [d.documentElement.scrollWidth<=cw,[...by('needs-you-sheet').querySelectorAll('*')].filter(n=>n.getClientRects().length&&n.getBoundingClientRect().right>cw+.5).map(n=>n.className)]`), [true, []], `${language} ${size}: nothing is cut off`);
      if (phone) assert.deepEqual(await guest(`return [...by('needs-you-sheet').querySelectorAll('button')].filter(n=>{const r=n.getBoundingClientRect();return n.getClientRects().length&&Math.min(r.width,r.height)<43.5}).map(n=>n.dataset.testid)`), [], 'touch targets');
      await shot(`rail-needs-you-${language}-${size}`);
    }
    await evaluate(`qa.ready(undefined,{locale:'en',device:undefined});true`); await wait(`d.documentElement.lang==='en'`); await press('Escape'); await wait(`!by('needs-you-sheet')`);
    await activity('C1', 'running'); await show('panel', 360);
  });
  await step('Board: the runs of the selected plan’s session, with a way on when they cannot open there', async () => {
    await answer(ready(every)); await show('page', 1200); await context('B'); await reload();
    await wait(`by('plan-row-other-plan')`); assert.equal(await guest(`return !!by('workflow-activity')&&!by('plan-title')`), false);
    await click(id('plan-row-sample-plan')); await wait(`by('workflow-line')`);
    assert.equal(await guest(`return by('workflow-line').querySelector('.ap-census-lead,summary').textContent.replace(/\\s+/g,' ').trim()`), 'Workflows 1 running');
    await guest(`by('workflow-line').querySelector('summary').focus()`); await press('Enter'); await wait(`by('workflow-line').open`);
    // Needs you holds the selected plan's waits beside every plan's reported tasks, and tells of a refusal in its own list only.
    await click(id('needs-you-toggle')); await wait(`by('needs-you-observed')`);
    assert.equal(await guest(`return by('needs-you-count').textContent`), '2');
    assert.equal(await guest(`return by('needs-you-observed-heading').textContent`), 'This plan’s session, as shown by OpenChamber');
    assert.deepEqual((await waits()).map(x => x.split(' ')[0]), ['sample-proposed', 'sample-asking']);
    await shot('board-needs-you');
    assert.deepEqual(await guest(`return [by('state-word').textContent,by('plan-row-sample-plan').innerText.match(/needs|waiting/i)]`), ['In progress', null], 'the plan keeps its own state and mark');
    await click(id('needs-you-toggle')); await wait(`!by('needs-you-observed')`); await guest(`by('workflow-line').querySelector('summary').focus()`);
    assert.ok(await guest(`return [...d.querySelectorAll('.ap-wf-run')].filter(n=>n.getClientRects().length).every(n=>n.getBoundingClientRect().height<=40)`), 'one line for each run on a wide board');
    await shot('board-dark');
    await click(id('workflow-agents-busy')); await wait(`by('subagent-line').open&&d.activeElement===by('subagent-line').querySelector('summary')`);
    await guest(`by('subagent-line').querySelector('[data-session="C1"] details').open=true`);
    await click(`[data-session="C1"] ${id('subagent-workflow')}`); await wait(`d.activeElement===by('workflow-line').querySelector('summary')`);
    await evaluate(`wf.open='HOST_REJECTED';wf.opened.length=0;true`); await click(id('workflow-open-busy')); await wait(`by('workflow-open-session')`);
    await click(id('workflow-open-session')); await wait('window.wf.opened.length'); assert.deepEqual(await evaluate('wf.opened'), [['page', 'M']]);
    // The page can also cover the chat of this very session.
    await context('M'); await evaluate(`wf.open='UNSUPPORTED';true`); await click(id('workflow-open-busy')); await wait(`by('workflow-open-refused')?.textContent==='The Workflows panel can’t open here. Open session'`);
    await context('B'); await evaluate(`new Promise(r=>setTimeout(()=>r(true),300))`); await wait(`by('subagent-line')&&by('workflow-line')`);
    await click(id('workflow-open-busy')); await wait(`by('workflow-open-session')`);
    await fits('board'); await guest(`by('subagent-line').open=false`); await shot('board-refused-dark');
    await click(id('plan-row-other-plan')); await wait(`by('plan-title')?.textContent.includes('Other plan')&&!by('workflow-activity')`);
    await evaluate(`new Promise(r=>setTimeout(()=>r(true),100))`);
    assert.deepEqual(await subscribed(), ['B']);
    await show('page', 390); await click(id('plan-row-sample-plan')).catch(() => {}); await fits('board, phone');
  });
  await step('Nothing reaches the progress service, and no plan, task or count changes', async () => {
    const sent = await evaluate<string>('JSON.stringify(qa.requests)');
    const stored = await evaluate<string>('JSON.stringify([...qa.instance,...[...qa.maps.values()].flatMap(m=>[...m])])');
    for (const [place, text] of [['requests', sent], ['device storage', stored]] as const) for (const word of ['workflow', ...every.flatMap(x => [x.name, `"${x.id}"`])]) assert.equal(text.includes(word), false, `${word} in ${place}: ${text.slice(Math.max(0, text.indexOf(word) - 80), text.indexOf(word) + 80)}`);
    assert.equal(await evaluate(`qa.requests.every(q=>q.method==='GET'||!/plan/.test(q.path))`), true);
    assert.equal(JSON.stringify(['sample-plan', 'other-plan'].map(x => f.store.get(source, x))), before);
    await show('panel', 360); await context('M'); await wait(`by('workflow-entry')`);
  });
  assert.deepEqual(c.errors, []);
  passed = true;
} catch (error) {
  if (browser) { try { const { data } = await browser.page.send('Page.captureScreenshot', { format: 'png' }); writeFileSync(join(artifacts, 'failure.png'), Buffer.from(data, 'base64')); } catch { /* the browser is gone */ } }
  throw new Error(`${phase}: ${(error as Error).message}`, { cause: error });
} finally {
  writeFileSync(join(artifacts, 'results.json'), JSON.stringify({ passed, evidenceClass: 'synthetic SDK host, real service and store, real Chromium; not native-host proof', checks, screenshots }, null, 2));
  await browser?.stop(); await shell?.stop(); service.closeAllConnections(); service.close(); f.cleanup();
}
console.log(JSON.stringify({ passed, checks: checks.length, screenshots }));
process.exit(0);
