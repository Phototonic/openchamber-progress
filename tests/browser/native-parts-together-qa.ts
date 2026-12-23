// "From plan", workflow runs, sub-agents and Needs you at the same time, in real Chromium: their order, their distance and
// that nothing is cut, on the rail and on the board. Each part has its own driver; this one is about how they stand together.
import assert from 'node:assert/strict';
import { hostPlan, hostTodo, knowledgeWorld, SESSION, type Book } from './project-knowledge-world.ts';

const w = await knowledgeWorld('Native parts together rendered QA', [
  { id: 'structure', title: 'Agree on the page structure', kind: 'task', status: 'done' }, { id: 'pages', title: 'Build the new pages', kind: 'task', status: 'working' },
  { id: 'photos', title: 'Choose the cover photo', kind: 'task', status: 'blocked', blocker: { category: 'decision', reason: 'Two photos fit.', nextAction: 'Pick one of the two photos' } },
  { id: 'form', title: 'Check the contact form', kind: 'task', status: 'pending' }, { id: 'launch', title: 'Write the launch post', kind: 'task', status: 'pending', dependencies: ['pages'] },
]);
const { hook, wait, js } = w;
const books = (titles: string[]): Record<string, Book> => ({ path_alpha: { plans: titles.map((title, i) => hostPlan(`p-${i}`, title, { sessionId: SESSION.alpha, progress: { done: 1, total: 4 } })), todos: [hostTodo('t', 'Ask for the old photos')] } });
/** Two sub-agents, one of them started by the running workflow, and three runs of the session on screen. */
const before = `
  const min=60000,now=Date.now(),child=(id,title,ago)=>({...hostSessions[0],id,title,parentId:${js(SESSION.alpha)},activity:'running',createdAt:now-ago*min,updatedAt:now});
  hostSessions[0].activity='running';hostSessions.push(child('ses_copy','Check the wording of the pages',6),child('ses_photos','Collect the new photos',9),{...child('ses_form','Test the contact form',3),activity:'waiting-permission'});
  const run=(id,name,state,ago,extra={})=>({id,sessionId:${js(SESSION.alpha)},name,description:'',state,attempt:1,createdAt:now-ago*min,startedAt:now-ago*min,endedAt:null,currentPhase:null,phases:['Read','Review','Report'],agentsTotal:0,agents:[],...extra});
  const runs=[run('old','find-broken-links','completed',95,{endedAt:now-80*min}),run('copy','review-page-copy','running',7,{currentPhase:'Review',agentsTotal:1,agents:[{index:0,phase:'Review',state:'running',sessionId:'ses_copy',startedAt:now-6*min,endedAt:null}]}),run('launch','plan-the-launch','waiting',4,{currentPhase:'Read'})];
  qa.answer=(s,m,{result,send})=>{if(!String(m.type).startsWith('workflow-run'))return false;const q=m.payload,own=q.sessionId===${js(SESSION.alpha)}?runs:[],snapshot={kind:'workflow-runs',sessionId:q.sessionId,state:'ready',runs:own,runsTotal:own.length,complete:true};
    result(m.type==='workflow-runs-list'?snapshot:undefined);if(m.type==='workflow-runs-subscribe')send({type:'workflow-runs',payload:{subscriptionId:q.subscriptionId,snapshot}});return true}`;
const ONE = ['Launch the new website'], MANY = ['Launch the new website with bookings, a gallery and a shop', 'Move the old pages', 'Choose the photos'];
const line = hook('session-plans'), entries = [hook('subagent-entry'), hook('workflow-entry'), hook('needs-you-toggle')];
/** Painted boxes, in the order given. */
const boxes = (selectors: string[]) => w.guest<{ top: number; bottom: number; left: number; right: number }[]>(`return ${JSON.stringify(selectors)}.map(s=>{const r=d.querySelector(s).getBoundingClientRect();return {top:r.top,bottom:r.bottom,left:r.left,right:r.right}})`);
const everything = async () => { for (const selector of [line, ...entries]) await wait(`!!${w.by(selector)}`); await wait(`${w.by(entries[2]!)}.textContent.includes('3')`); };
const texts = (id: string) => w.guest<string[]>(`return [...d.querySelectorAll('${hook(id)}')].map(n=>n.innerText.replace(/\\s+/g,' ').trim())`);
const observed = ['Test the contact form Sub-agent · Permission Open session', 'plan-the-launch Workflow · Needs your answer · Phase 1 of 3: Read Open'];
const noCountNote = async () => assert.deepEqual(await w.guest(`return [...d.querySelectorAll('[data-testid="incomplete-counts"]')].map(n=>n.dataset.reasons)`), []);

await w.run(async () => {
  for (const width of [280, 390]) for (const dark of [false, true]) {
    const name = `rail-${width}-${dark ? 'dark' : 'light'}`;
    w.phase(name);
    await w.open({ surface: 'panel', width, dark, books: books(width === 280 ? MANY : ONE), before });
    await everything(); await noCountNote();
    await w.shot(name);
    const [status, origin, bar] = await boxes(['.ap-plan-status-line', line, hook('progress-bar')]);
    assert.ok(status!.bottom + 4 <= origin!.top && origin!.bottom + 5 <= bar!.top, 'the line stands clear between the status and the bar');
    // The footer reads sub-agents, workflows, Needs you, side by side or one under the other.
    const parts = await boxes(entries);
    for (const [i, part] of parts.slice(1).entries()) {
      const last = parts[i]!, beside = part.top < last.bottom;
      assert.ok(beside ? part.left - last.right >= 4 : part.top - last.bottom >= 4, `${name}: the entries keep their distance and order`);
    }
    await w.fits(':is(.ap-meta,.ap-rail-footer)');
    // Each opens its own sheet, and the two lists lead to each other.
    await w.click(entries[1]!); await wait(`!!${w.by(hook('workflow-sheet'))}`); await w.fits(':is(.ap-meta,.ap-rail-footer)');
    await w.shot(`${name}-workflows`);
    await w.click(hook('workflow-agents-copy')); await wait(`!!${w.by(hook('subagent-sheet'))}&&!${w.by(hook('workflow-sheet'))}`);
    await wait(`${w.by(hook('subagent-sheet'))}.textContent.includes('in review-page-copy')`);
    await w.press('Escape'); await wait(`!${w.by(hook('subagent-sheet'))}`);
    // One list for everything that waits; the other two entries say what runs and call for nothing.
    assert.deepEqual([await w.text(entries[0]!), await w.text(entries[1]!)], ['2 sub-agents running', '1 workflow running']);
    await w.click(entries[2]!); await wait(`!!${w.by(hook('needs-you-sheet'))}`); await w.fits(':is(.ap-meta,.ap-rail-footer)');
    assert.deepEqual([await texts('needs-you-reported-heading'), await texts('needs-you-observed-heading'), await texts('needs-you-observed-row')], [['Reported in plans'], ['This session, as shown by OpenChamber'], observed]);
    await w.shot(`${name}-needs-you`);
    await w.press('Escape'); await wait(`!${w.by(hook('needs-you-sheet'))}`);
  }
  w.checks.push('rail at 280 and 390 px, light and dark: the plan line under the status, three footer entries in order, nothing cut, and the sheets lead to each other');

  w.phase('board');
  await w.open({ surface: 'page', width: 1280, dark: true, books: books(ONE), before });
  await wait(`!!${w.by(line)}&&!!${w.by(hook('subagent-line'))}&&!!${w.by(hook('workflow-line'))}`); await noCountNote();
  await w.shot('board-dark');
  const [open, origin] = await w.guest<{ y: number; left: number; right: number }[]>(`return [[...d.querySelectorAll('.ap-detail .ap-meta button')].find(n=>n.textContent==='Open session'),${w.by(line)}].map(n=>{const r=n.getBoundingClientRect();return {y:r.top+r.height/2,left:r.left,right:r.right}})`);
  assert.ok(Math.abs(open!.y - origin!.y) < 3 && origin!.left - open!.right >= 8, 'the plan line follows Open session on the same line');
  const [subagents, workflows] = await boxes([hook('subagent-line'), hook('workflow-line')]);
  assert.ok(subagents!.bottom + 8 <= workflows!.top, 'workflows follow the sub-agents they link to');
  await w.click(`${hook('workflow-line')}>summary`); await wait(`!!${w.by(hook('workflow-agents-copy'))}?.checkVisibility()`);
  await w.shot('board-dark-workflows', { full: true });
  w.checks.push('board: the plan line after Open session, then sub-agents and workflows under the plan');
  await w.click(hook('needs-you-toggle')); await wait(`!!${w.by(hook('needs-you-observed'))}`);
  assert.equal(await w.text(hook('needs-you-count')), '3');
  assert.deepEqual([await texts('needs-you-observed-heading'), await texts('needs-you-observed-row')], [['This plan’s session, as shown by OpenChamber'], observed]);
  await w.shot('board-dark-needs-you');
  w.checks.push('rail and board: one Needs you count and one list for the reported task, the sub-agent and the run that wait');

  // Native parts follow the plan on screen, not the chat's session.
  w.phase('board: another plan');
  await w.guest(`[...d.querySelectorAll('[data-testid="board-project"] [role=option]')].find(n=>n.textContent.includes('Add a calendar export')).click()`);
  await wait(`${w.by(hook('surface-header'))}?.textContent.includes('Add a calendar export')`); await w.settle();
  assert.deepEqual([await w.text(line), await w.text(hook('workflow-line'))], [null, null]);
  assert.deepEqual(await texts('needs-you-observed-row'), []); assert.equal(await w.text(hook('needs-you-count')), '1');
  w.checks.push('board: nothing of the first plan’s session stays beside another plan');
});
