// "Project knowledge" on the page in real Chromium: one project's OpenChamber plans and to-dos beside the reported plans.
import assert from 'node:assert/strict';
import { HOSTILE_TITLE, hostPlan, hostTodo, knowledgeWorld, SESSION, type Book } from './project-knowledge-world.ts';

const w = await knowledgeWorld('Project knowledge rendered QA');
const { hook, wait, js } = w;
const view = hook('project-plans'), heading = hook('project-plans-heading'), entry = hook('board-project-plans'), menu = `${hook('plans-trigger')}`;
const state = hook('project-plans-state'), done = hook('project-todos-done'), back = `${hook('project-plans-back')} button`;
const group = (name: string) => `${hook(`project-plans-${name}`)}>li`;
const chain = 'p-release';
const alpha: Book = {
  plans: [
    hostPlan('p-done', 'Finished plan', { progress: { done: 2, total: 2 } }), hostPlan('p-none', 'Plan without steps'),
    hostPlan(chain, HOSTILE_TITLE, { progress: { done: 2, total: 4 }, sessionId: SESSION.alpha }), hostPlan('shared:roadmap.md', 'Shared roadmap', { source: 'shared', progress: { done: 0, total: 3 } }),
  ],
  todos: [
    // A chain (design is done), a join, an ID nobody knows and a loose note.
    hostTodo('build', 'Build', { planId: chain, dependsOn: ['design'] }), hostTodo('verify', 'Verify', { planId: chain, dependsOn: ['build'] }),
    hostTodo('docs', 'Write the docs', { planId: chain }), hostTodo('ship', 'Ship it', { planId: chain, dependsOn: ['design', 'verify', 'docs'] }),
    hostTodo('orphan', 'Tidy <i>up</i>', { dependsOn: ['removed-long-ago'] }),
    hostTodo('design', 'Design', { completed: true, planId: chain }),
  ],
};
const books: Record<string, Book> = {
  path_alpha: alpha, path_alpha_two: alpha,
  path_beta: { plans: [hostPlan('shared:roadmap.md', 'Beta roadmap', { source: 'shared', sessionId: SESSION.beta })], todos: [hostTodo('b1', 'Beta to-do')] },
  path_empty: { plans: [], todos: [] },
};
const openView = async () => { await w.click(menu); await w.click(entry); await wait(`!!${w.by(view)}`); };
const stateIs = (text: string) => wait(`${w.by(state)}?.querySelector('span')?.textContent===${js(text)}`);
async function choose(name: string) {
  await w.click(`${hook('project-plans-project')} [aria-haspopup="listbox"]`);
  await wait(`[...d.querySelectorAll('[role=option]')].some(n=>n.textContent.includes(${js(name)})&&n.closest('[data-testid="project-plans-project"],.oc-sdk-popup,[role=listbox]'))`);
  await w.guest(`[...d.querySelectorAll('[data-testid="project-plans-project"] [role=option],.oc-sdk-popup [role=option]')].find(n=>n.textContent.includes(${js(name)})).click()`);
}

await w.run(async () => {
  w.phase('the default page');
  await w.open({ surface: 'page', width: 1280, books });
  await wait(`!!${w.by(menu)}`);
  assert.equal(await w.text(view), null);
  assert.deepEqual(await w.evaluate('qa.knowledgeLists'), [], 'the default page only follows the selected plan’s project');
  const rowsBefore = await w.texts('[data-testid="board-project"] [role=option]');
  await w.shot('page-default');

  w.phase('open by keyboard');
  await w.focus(menu); await w.press('Enter'); await wait(`!!${w.by(entry)}`);
  await w.guest(`${w.by(entry)}.focus()`); await w.press('Enter');
  await wait(`!!${w.by(group('ready'))}`);
  assert.equal(await w.focused(), 'project-plans-heading');
  assert.deepEqual(await w.texts('[data-testid="board-project"] [role=option]'), rowsBefore, 'the reported plans stay beside it');
  assert.equal(await w.guest(`return d.querySelectorAll('[data-testid="board-project"] [role=option][aria-selected=true]').length`), 0);
  assert.deepEqual(await w.texts(hook('project-plan')), ['Finished plan', 'Plan without steps', HOSTILE_TITLE, 'Shared roadmap']);
  assert.deepEqual(await w.texts(`${hook('project-plans-plans')}>li`), ['Finished plan2 of 2 steps ticked in the plan', 'Plan without steps', `${HOSTILE_TITLE}2 of 4 steps ticked in the plan`, 'Shared roadmap0 of 3 steps ticked in the plan · In the repository']);
  assert.deepEqual(await w.texts(`${group('ready')} .ap-knowledge-text`), ['Build', 'Write the docs', 'Tidy <i>up</i>']);
  assert.deepEqual(await w.texts(`${group('blocked')} .ap-knowledge-text`), ['Verify', 'Ship it']);
  assert.deepEqual(await w.texts(hook('project-todo-waits')), ['Waits for: Build', 'Waits for: Verify, Write the docs']);
  assert.equal(await w.text(state), null, 'a complete list says nothing about itself');
  assert.equal(await w.guest(`return !!${w.by(view)}.querySelector('i,b')`), false, 'titles stay text');
  const tree = await w.accessible();
  for (const [role, name] of [['region', 'Project knowledge'], ['heading', 'Plans · 4'], ['heading', 'To-dos · 6'], ['heading', 'Ready · 3'], ['heading', 'Blocked · 2'], ['list', 'Ready'], ['list', 'Blocked'], ['button', 'Back to plans']]) assert.ok(tree.some(n => n.role === role && n.name === name), `${role} ${name}`);
  assert.equal(tree.find(n => n.role === 'button' && n.name === 'Done · 1')?.state.expanded, false);
  await w.shot('page-knowledge', { full: true });
  await w.focus(done); await w.press(' ');
  await wait(`d.querySelectorAll(${js(group('done'))}).length===1`);
  assert.deepEqual(await w.texts(`${group('done')} .ap-knowledge-text`), ['Design']);
  assert.equal(await w.focused(), 'project-todos-done');
  await w.focus(`${hook('project-plan')}[data-focus-key="${chain}"]`); await w.press('Enter');
  await wait('qa.planOpens.length===1');
  assert.deepEqual(await w.evaluate('qa.planOpens[0]'), { surface: 'page', projectId: 'path_alpha', planId: chain, code: null });
  w.checks.push('opened by keyboard beside the unchanged list: Ready and Blocked for a chain, a join, an unknown ID and a finished blocker; the plans’ own counts; Done folded; a plan opens');

  w.phase('a change arrives');
  await w.evaluate(`books.path_alpha.todos.find(t=>t.id==='build').completed=true;qa.pushKnowledge('path_alpha');true`);
  await wait(`[...d.querySelectorAll(${js(`${group('ready')} .ap-knowledge-text`)})].some(n=>n.textContent==='Verify')`);
  assert.deepEqual(await w.texts(hook('project-todo-waits')), ['Waits for: Verify, Write the docs']);
  assert.equal(await w.focused(), 'project-plan');
  w.checks.push('a finished blocker moves its to-do to Ready while focus stays');

  w.phase('leaving');
  await w.focus(back); await w.press('Enter');
  await wait(`!${w.by(view)}&&!!${w.by(hook('surface-header'))}`);
  assert.equal(await w.focused(), 'plans-trigger');
  await openView();
  await w.guest(`[...d.querySelectorAll('[data-testid="board-project"] [role=option]')].find(n=>n.textContent.includes('Beta implementation')).click()`);
  await wait(`!${w.by(view)}&&${w.by(hook('surface-header'))}?.textContent.includes('Beta implementation')`);
  w.checks.push('Back returns to the menu, and choosing a reported plan shows it');

  w.phase('a late reply after a project switch');
  await w.open({ surface: 'page', width: 1280, books, before: `qa.holds.push({tag:'late',kind:'knowledge',key:'path_alpha'})` });
  await openView(); await stateIs('Loading…');
  await wait(`qa.held.filter(h=>h.tag==='late').length>1`);
  await choose('Beta'); await w.settle();
  assert.ok(!(await w.text(view))!.includes('Finished plan'));
  await w.evaluate(`qa.release('late');qa.pushKnowledge('path_alpha');true`);
  await wait(`${w.by(hook('project-plan'))}?.textContent==='Beta roadmap'`);
  await w.evaluate(`qa.pushKnowledge('path_alpha');true`); await w.settle();
  assert.deepEqual(await w.texts(hook('project-plan')), ['Beta roadmap']);
  assert.deepEqual(await w.texts(`${group('ready')} .ap-knowledge-text`), ['Beta to-do']);
  assert.deepEqual(await w.evaluate('qa.knowledgeSubs.map(x=>x.projectId)'), ['path_beta']);
  w.checks.push('replies and changes of the project left behind are never shown');

  w.phase('a second checkout');
  await choose('Alpha second checkout');
  await wait(`d.querySelectorAll(${js(hook('project-plan'))}).length===4`);
  assert.equal(new Set(await w.texts(hook('project-plan'))).size, 4, 'one checkout at a time: nothing twice');
  w.checks.push('two checkouts of one repository never show an entry twice');

  w.phase('an empty project');
  await choose('Gamma'); await stateIs('No plans or to-dos in this project.');
  assert.equal(await w.guest(`return d.querySelectorAll(${js(`${view} :is(h3,h4,ul)`)}).length`), 0);
  await w.shot('page-empty');
  await w.evaluate(`books.path_empty.complete=false;qa.pushKnowledge('path_empty');true`); await stateIs('Nothing to show, but the list may be incomplete.');
  await w.evaluate(`books.path_empty.state='error';qa.pushKnowledge('path_empty');true`);
  await wait(`!!${w.by(hook('project-plans-retry'))}`);
  assert.ok(!(await w.text(view))!.includes('No plans or to-dos'));
  await w.evaluate(`delete books.path_empty.state;delete books.path_empty.complete;true`);
  await w.click(`${hook('project-plans-retry')} button`); await stateIs('No plans or to-dos in this project.');
  w.checks.push('an empty project is one short line, said only when the host vouches for it; a failure can be tried again');

  w.phase('long lists');
  const many = (n: number) => ({ plans: Array.from({ length: n }, (_, i) => hostPlan(`p${i}`, `Plan ${i}`)), todos: Array.from({ length: 30 }, (_, i) => hostTodo(`t${i}`, `To-do ${i}`, i === 3 ? { dependsOn: ['not-loaded'] } : {})) });
  await w.open({ surface: 'page', width: 1280, books: { ...books, path_alpha: many(1240) } });
  await openView(); await stateIs('Incomplete: showing 1,000 of 1,240 plans and 30 of 30 to-dos.');
  assert.equal((await w.texts(hook('project-plan'))).length, 20);
  const all = `${hook('project-plans-all-ready')} button`;
  assert.equal(await w.text(all), 'Show all 30 (Ready)');
  await w.focus(all); await w.press('Enter');
  await wait(`d.querySelectorAll(${js(group('ready'))}).length===30`);
  assert.equal(await w.guest(`return d.activeElement.querySelector('.ap-knowledge-text')?.textContent`), 'To-do 20', 'the reader goes on at the first added entry');
  assert.equal(await w.evaluate(`Math.max(...qa.knowledgeLists.map(q=>q.plansOffset))`), 800, 'five pages at most');
  w.checks.push('long lists are cut with a way to the rest, and an incomplete one says so');

  w.phase('an empty board');
  await w.open({ surface: 'page', width: 1280, books, mode: 'empty' });
  await wait(`!!${w.by(hook('empty-state'))}`);
  await openView(); await wait(`d.querySelectorAll(${js(hook('project-plan'))}).length===4`);
  await w.focus(back); await w.press('Enter'); await wait(`!!${w.by(hook('empty-state'))}`);
  w.checks.push('a board without reported plans offers it too');

  w.phase('a host without the reading');
  await w.open({ surface: 'page', width: 1280, books, before: 'qa.knowledge=undefined' });
  await w.settle();
  assert.equal(await w.guest(`return d.querySelectorAll('[data-testid="project-plans"],[data-testid="session-plans"]').length`), 0);
  if (await w.guest(`return !!${w.by(menu)}`)) { await w.click(menu); await w.settle(); assert.equal(await w.text(entry), null); }
  w.checks.push('an older host has no entry');

  for (const [locale, width, phone, dark, title, ready, waits, empty] of [
    ['en', 390, true, true, 'Project knowledge', 'Ready · 3', 'Waits for: Build', 'No plans or to-dos in this project.'],
    ['ru', 390, true, false, 'Project knowledge', 'Можно начинать · 3', 'Ждёт: Build', 'В этом проекте нет планов и дел.'],
    ['zh-CN', 280, false, true, '项目知识', '可以开始 · 3', '等待：Build', '此项目没有计划或待办。'],
  ] as const) {
    w.phase(`${locale} ${width}`);
    await w.open({ surface: 'page', width, phone, dark, locale, books });
    await openView(); await wait(`!!${w.by(group('blocked'))}`);
    assert.equal(await w.text(heading), title);
    assert.equal(await w.text(`${view} h4`), ready);
    assert.equal(await w.text(hook('project-todo-waits')), waits);
    await w.fits(view);
    const top = await w.guest<number>(`return ${w.by(heading)}.getBoundingClientRect().top`);
    assert.ok(top >= 0 && top < 850, `${locale}: the view is on screen after opening (${top})`);
    await w.shot(`page-${width}-${locale}`, { full: true });
    await choose('Gamma'); await stateIs(empty);
    await w.click(back); await wait(`!${w.by(view)}&&!!${w.by(hook('surface-header'))}`);
  }
  await w.open({ surface: 'page', width: 1280, dark: true, books });
  await openView(); await wait(`!!${w.by(group('blocked'))}`); await w.shot('page-knowledge-dark', { full: true });
  w.checks.push('phone and 280 px widths, touch, dark theme, Russian and Chinese');
});
