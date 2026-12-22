// "Project knowledge" on the page in real Chromium: one project's OpenChamber plans and to-dos beside the reported plans.
import assert from 'node:assert/strict';
import { HOSTILE_TITLE, hostPlan, hostTodo, knowledgeWorld, SESSION, type Book } from './project-knowledge-world.ts';

const w = await knowledgeWorld('Project knowledge rendered QA');
const { hook, wait, js } = w;
const view = hook('project-plans'), heading = hook('project-plans-heading'), entry = hook('board-project-plans'), menu = `${hook('plans-trigger')}`;
const state = hook('project-plans-state'), done = hook('project-fold-todos'), back = `${hook('project-plans-back')} button`, plansDone = hook('project-fold-plans');
const visible = hook('project-knowledge-entry'), alone = hook('project-knowledge-entry-alone');
const reported = (title: string) => `[...d.querySelectorAll('[data-testid="board-project"] [role=option]')].find(n=>n.textContent.includes(${js(title)}))`;
const group = (name: string) => `${hook(`project-plans-${name}`)}>li`;
const chain = 'p-release';
const alpha: Book = {
  plans: [
    hostPlan('p-done', 'Move the site to the new host', { progress: { done: 2, total: 2 } }), hostPlan('p-none', 'Ideas for the gallery'),
    hostPlan(chain, 'Launch the new website', { progress: { done: 2, total: 4 }, sessionId: SESSION.alpha }), hostPlan('shared:roadmap.md', 'Spring roadmap', { source: 'shared', progress: { done: 0, total: 3 } }),
  ],
  todos: [
    // A chain (design is done), a join, an ID nobody knows and a loose note.
    hostTodo('build', 'Build the booking page', { planId: chain, dependsOn: ['design'] }), hostTodo('verify', 'Test the booking page on a phone', { planId: chain, dependsOn: ['build'] }),
    hostTodo('docs', 'Write the launch post', { planId: chain }), hostTodo('ship', 'Publish the site', { planId: chain, dependsOn: ['design', 'verify', 'docs'] }),
    hostTodo('orphan', 'Tidy up the image folder', { dependsOn: ['removed-long-ago'] }),
    hostTodo('design', 'Agree on the design', { completed: true, planId: chain }),
  ],
};
const books: Record<string, Book> = {
  path_alpha: alpha, path_alpha_two: alpha,
  path_beta: { plans: [hostPlan('shared:roadmap.md', 'Booking roadmap', { source: 'shared', sessionId: SESSION.beta })], todos: [hostTodo('b1', 'Ask for a test account')] },
  path_empty: { plans: [], todos: [] },
};
/** "Counts may be incomplete" is not for this view, or for a project without entries, to cause. */
const noCountNote = async () => assert.deepEqual(await w.guest(`return [...d.querySelectorAll('[data-testid="incomplete-counts"]')].map(n=>n.dataset.reasons)`), []);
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
  await wait(`!!${w.by(visible)}`);
  assert.deepEqual(await w.texts(visible), ['Plans & to-dos'], 'one quiet entry, beside the project on screen');
  assert.ok((await w.accessible()).some(n => n.role === 'button' && n.name === 'Plans & to-dos in Studio website'));
  assert.equal(await w.guest(`return ${w.by(alone)}.checkVisibility()`), false);
  await noCountNote();
  await w.shot('page-default');
  await w.guest(`${reported('Collect the planting notes')}.click()`);
  await wait(`${w.by(hook('surface-header'))}?.textContent.includes('Collect the planting notes')`); await w.settle();
  const offeredIn = () => w.guest<string[]>(`return [...d.querySelectorAll('[data-testid="board-project"]')].filter(n=>n.querySelector(${js(visible)})).map(n=>n.querySelector('h3').textContent)`);
  assert.deepEqual(await offeredIn(), ['Studio website'], 'once found it stays, and a project without plans and to-dos has none');
  await noCountNote();
  await w.guest(`${reported('Add a calendar export')}.click()`);
  await wait(`d.querySelectorAll(${js(visible)}).length===2`);
  assert.deepEqual(await offeredIn(), ['Studio website', 'Booking app']);
  await w.guest(`${reported('Refresh the studio website')}.click()`);
  await w.focus(visible); await w.press('Enter');
  await wait(`!!${w.by(group('ready'))}`);
  assert.equal(await w.focused(), 'project-plans-heading');
  await w.focus(back); await w.press('Enter'); await wait(`!${w.by(view)}`);
  w.checks.push('one visible entry beside each project known to have something; it stays when the selection moves on');

  w.phase('open by keyboard');
  await w.focus(menu); await w.press('Enter'); await wait(`!!${w.by(entry)}`);
  await w.guest(`${w.by(entry)}.focus()`); await w.press('Enter');
  await wait(`!!${w.by(group('ready'))}`);
  assert.equal(await w.focused(), 'project-plans-heading');
  assert.deepEqual(await w.texts('[data-testid="board-project"] [role=option]'), rowsBefore, 'the reported plans stay beside it');
  assert.equal(await w.guest(`return d.querySelectorAll('[data-testid="board-project"] [role=option][aria-selected=true]').length`), 0);
  assert.deepEqual(await w.texts(hook('project-plan')), ['Launch the new website', 'Spring roadmap', 'Ideas for the gallery'], 'under way, not started, without steps');
  assert.deepEqual(await w.texts(`${hook('project-plans-plans')}>li`), ['Launch the new website2/42 of 4 steps ticked in the plan', 'Spring roadmapIn the repository0/30 of 3 steps ticked in the plan', 'Ideas for the gallery']);
  assert.deepEqual(await w.guest(`return [...d.querySelectorAll(${js(hook('project-plan-steps'))})].map(n=>n.title)`), ['2 of 4 steps ticked in the plan', '0 of 3 steps ticked in the plan']);
  assert.equal(await w.guest(`return d.querySelectorAll(${js(`${view} .ap-mini-bar`)}).length`), 2, 'no checkboxes, no bar');
  assert.deepEqual(await w.guest(`return ['ready','blocked'].map(g=>[...new Set([...d.querySelectorAll('[data-testid="project-plans-'+g+'"] .ap-mark')].map(n=>n.dataset.status))].join())`), ['ready', 'blocked']);
  assert.deepEqual(await w.texts(hook('project-todo-plan')), ['Launch the new website', 'Launch the new website'], 'a plan is named once per group');
  assert.ok(await w.guest(`const [a,b]=[...d.querySelectorAll('.ap-knowledge-parts>*')].map(n=>n.getBoundingClientRect());return a.right<=b.left&&Math.abs(a.top-b.top)<2`), 'to-dos stand beside the plans on a wide page');
  assert.deepEqual(await w.texts(`${group('ready')} .ap-knowledge-text`), ['Tidy up the image folder', 'Build the booking page', 'Write the launch post']);
  assert.deepEqual(await w.texts(`${group('blocked')} .ap-knowledge-text`), ['Test the booking page on a phone', 'Publish the site']);
  assert.deepEqual(await w.texts(hook('project-todo-waits')), ['Waits for: Build the booking page', 'Waits for: Test the booking page on a phone, Write the launch post']);
  // The project is marked in the list, no plan is, and nothing else looks chosen.
  assert.deepEqual(await w.guest(`return [...d.querySelectorAll('[data-testid="plan-list"] [aria-current=true]')].map(n=>n.closest('[data-testid="board-project"]').querySelector('h3').textContent)`), ['Studio website']);
  await w.settle();
  assert.equal(await w.guest(`return new Set([...d.querySelectorAll('[data-testid="board-project"] [role=option]')].map(n=>w.getComputedStyle(n).backgroundColor)).size`), 1, 'every plan row looks the same');
  await noCountNote();
  assert.equal(await w.text(state), null, 'a complete list says nothing about itself');
  const tree = await w.accessible();
  for (const [role, name] of [['region', 'Plans & to-dos'], ['heading', 'Plans · 4'], ['heading', 'To-dos · 6'], ['heading', 'Ready · 3'], ['heading', 'Blocked · 2'], ['list', 'Ready'], ['list', 'Blocked'], ['button', 'Back to plans']]) assert.ok(tree.some(n => n.role === role && n.name === name), `${role} ${name}`);
  assert.equal(tree.filter(n => n.role === 'button' && n.name === 'Done · 1' && n.state.expanded === false).length, 2);
  await w.shot('page-knowledge', { full: true });
  await w.focus(done); await w.press(' ');
  await wait(`d.querySelectorAll(${js(group('done'))}).length===1`);
  assert.deepEqual(await w.texts(`${group('done')} .ap-knowledge-text`), ['Agree on the design']);
  assert.equal(await w.focused(), 'project-fold-todos');
  await w.focus(plansDone); await w.press('Enter');
  await wait(`d.querySelectorAll(${js(group('finished'))}).length===1`);
  assert.ok((await w.text(group('finished')))!.startsWith('Move the site to the new host'));
  assert.equal(await w.focused(), 'project-fold-plans');
  await w.focus(`${hook('project-plan')}[data-focus-key="${chain}"]`); await w.press('Enter');
  await wait('qa.planOpens.length===1');
  assert.deepEqual(await w.evaluate('qa.planOpens[0]'), { surface: 'page', projectId: 'path_alpha', planId: chain, code: null });
  w.checks.push('opened by keyboard beside the unchanged list: Ready and Blocked for a chain, a join, an unknown ID and a finished blocker; the plans’ own counts; Done folded; a plan opens');

  w.phase('a change arrives');
  await w.evaluate(`books.path_alpha.todos.find(t=>t.id==='build').completed=true;books.path_alpha.plans.find(p=>p.id===${js(chain)}).title=${js(HOSTILE_TITLE)};books.path_alpha.todos.find(t=>t.id==='orphan').text='Tidy <i>up</i>';qa.pushKnowledge('path_alpha');true`);
  await wait(`[...d.querySelectorAll(${js(`${group('ready')} .ap-knowledge-text`)})].some(n=>n.textContent==='Test the booking page on a phone')`);
  assert.deepEqual(await w.texts(hook('project-todo-waits')), ['Waits for: Test the booking page on a phone, Write the launch post']);
  assert.equal(await w.focused(), 'project-plan');
  assert.ok((await w.texts(hook('project-plan'))).includes(HOSTILE_TITLE));
  assert.ok((await w.texts(`${group('ready')} .ap-knowledge-text`)).includes('Tidy <i>up</i>'));
  assert.equal(await w.guest(`return [...d.querySelectorAll(${js(`${view} :is(.ap-knowledge-text,.ap-knowledge-title,${hook('project-todo-plan')})`)})].some(n=>n.children.length)`), false, 'titles stay text');
  w.checks.push('a finished blocker moves its to-do to Ready while focus stays');

  w.phase('leaving');
  await w.focus(back); await w.press('Enter');
  await wait(`!${w.by(view)}&&!!${w.by(hook('surface-header'))}`);
  assert.equal(await w.focused(), 'plans-trigger');
  await openView();
  await w.guest(`[...d.querySelectorAll('[data-testid="board-project"] [role=option]')].find(n=>n.textContent.includes('Add a calendar export')).click()`);
  await wait(`!${w.by(view)}&&${w.by(hook('surface-header'))}?.textContent.includes('Add a calendar export')`);
  w.checks.push('Back returns to the menu, and choosing a reported plan shows it');

  w.phase('a late reply after a project switch');
  await w.open({ surface: 'page', width: 1280, books, before: `qa.holds.push({tag:'late',kind:'knowledge',key:'path_alpha'})` });
  await openView(); await stateIs('Loading…');
  await wait(`qa.held.filter(h=>h.tag==='late').length>1`);
  await choose('Booking app'); await w.settle();
  assert.ok(!(await w.text(view))!.includes('Move the site to the new host'));
  await w.evaluate(`qa.release('late');qa.pushKnowledge('path_alpha');true`);
  await wait(`${w.by(hook('project-plan'))}?.textContent==='Booking roadmap'`);
  await w.evaluate(`qa.pushKnowledge('path_alpha');true`); await w.settle();
  assert.deepEqual(await w.texts(hook('project-plan')), ['Booking roadmap']);
  assert.deepEqual(await w.texts(`${group('ready')} .ap-knowledge-text`), ['Ask for a test account']);
  assert.deepEqual(await w.evaluate('qa.knowledgeSubs.map(x=>x.projectId)'), ['path_beta']);
  w.checks.push('replies and changes of the project left behind are never shown');

  w.phase('a second checkout');
  await choose('Studio website, review copy');
  await wait(`d.querySelectorAll(${js(hook('project-plan'))}).length===3`);
  assert.equal(new Set(await w.texts(hook('project-plan'))).size, 3, 'one checkout at a time: nothing twice');
  w.checks.push('two checkouts of one repository never show an entry twice');

  w.phase('an empty project');
  await choose('Garden notes'); await stateIs('No plans or to-dos in this project.');
  assert.equal(await w.guest(`return d.querySelectorAll(${js(`${view} :is(h3,h4,ul)`)}).length`), 0);
  await w.shot('page-empty');
  await w.evaluate(`books.path_empty.complete=false;qa.pushKnowledge('path_empty');true`); await stateIs('Nothing to show, but the list may be incomplete.');
  await w.evaluate(`books.path_empty.state='error';qa.pushKnowledge('path_empty');true`);
  await wait(`!!${w.by(hook('project-plans-retry'))}`);
  assert.ok(!(await w.text(view))!.includes('No plans or to-dos'));
  await w.evaluate(`delete books.path_empty.state;delete books.path_empty.complete;true`);
  await w.focus(`${hook('project-plans-retry')} button`); await w.press('Enter'); await stateIs('No plans or to-dos in this project.');
  await wait(`d.activeElement?.dataset.testid==='project-plans-heading'`);
  assert.equal(await w.text(hook('focus-handoff-notice')), 'Plans and to-dos loaded again, so focus moved to Plans & to-dos.');
  // While it is asked again the focus stays on that line, and a second failure gives it back to the button.
  await w.evaluate(`books.path_empty.state='error';qa.pushKnowledge('path_empty');true`); await wait(`!!${w.by(hook('project-plans-retry'))}`);
  await w.evaluate(`qa.holds.push({tag:'again',kind:'knowledge',key:'path_empty'});true`);
  await w.focus(`${hook('project-plans-retry')} button`); await w.press('Enter'); await stateIs('Loading…');
  assert.equal(await w.focused(), 'project-plans-state');
  await w.evaluate(`qa.release('again');true`); await wait(`!!${w.by(hook('project-plans-retry'))}`);
  assert.equal(await w.focused(), 'project-plans-retry');
  await w.evaluate(`delete books.path_empty.state;true`);
  // The same when the host recovers before anyone presses it, and with the last entries still shown.
  await choose('Studio website'); await wait(`!!${w.by(group('ready'))}`);
  await w.evaluate(`books.path_alpha.state='error';qa.pushKnowledge('path_alpha');true`); await stateIs('Couldn’t refresh; this may be out of date.');
  await w.focus(`${hook('project-plans-retry')} button`);
  await w.evaluate(`delete books.path_alpha.state;qa.pushKnowledge('path_alpha');true`); await wait(`!${w.by(hook('project-plans-retry'))}`);
  assert.equal(await w.focused(), 'project-plans-heading');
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
  // Read to its end, but the host never vouches for a list of several pages.
  await w.open({ surface: 'page', width: 1280, books: { ...books, path_alpha: many(250) } });
  await openView(); await stateIs('Every entry OpenChamber reported is here. It doesn’t confirm that a list this long is complete.');
  await w.shot('page-long');
  w.checks.push('long lists are cut with a way to the rest, and an incomplete one says so, apart from one read to its end');

  w.phase('opened while plans are being selected');
  await w.open({ surface: 'page', width: 700, books });
  await wait(`!!${w.by(menu)}`);
  await w.click(menu); await w.click(hook('plans-select')); await wait(`!!d.querySelector('.ap-selecting')`);
  await openView(); await wait(`!!${w.by(group('ready'))}`);
  assert.ok(await w.guest(`return ${w.by(heading)}.checkVisibility()&&${w.by(back)}.checkVisibility()&&!d.querySelector('.ap-selecting')`), 'a narrow board shows the view, not the rows');
  assert.equal(await w.focused(), 'project-plans-heading');
  await w.click(back); await wait(`!${w.by(view)}`);
  w.checks.push('opening it ends the selection of plans, so a narrow board shows it');

  w.phase('an empty board');
  await w.open({ surface: 'page', width: 1280, books, mode: 'empty' });
  await wait(`!!${w.by(hook('empty-state'))}`);
  await w.click(alone); await wait(`d.querySelectorAll(${js(hook('project-plan'))}).length===3`);
  await w.focus(back); await w.press('Enter'); await wait(`!!${w.by(hook('empty-state'))}`);
  w.checks.push('a board without reported plans offers it too');

  w.phase('a host without the reading');
  await w.open({ surface: 'page', width: 1280, books, before: 'qa.knowledge=undefined' });
  await w.settle();
  assert.equal(await w.guest(`return d.querySelectorAll('[data-testid="project-plans"],[data-testid="session-plans"]').length`), 0);
  if (await w.guest(`return !!${w.by(menu)}`)) { await w.click(menu); await w.settle(); assert.equal(await w.text(entry), null); }
  w.checks.push('an older host has no entry');

  for (const [locale, width, phone, dark, title, ready, waits, empty] of [
    ['en', 390, true, true, 'Plans & to-dos', 'Ready · 3', 'Waits for: Build the booking page', 'No plans or to-dos in this project.'],
    ['ru', 390, true, false, 'Планы и дела', 'Можно начинать · 3', 'Ждёт: Build the booking page', 'В этом проекте нет планов и дел.'],
    ['zh-CN', 280, false, true, '计划和待办', '可以开始 · 3', '等待：Build the booking page', '此项目没有计划或待办。'],
  ] as const) {
    w.phase(`${locale} ${width}`);
    await w.open({ surface: 'page', width, phone, dark, locale, books });
    await wait(`!!${w.by(alone)}&&${w.by(alone)}.checkVisibility()`); await w.fits('.ap-knowledge-entry');
    await w.shot(`page-${width}-${locale}-default`);
    await w.click(alone); await wait(`!!${w.by(group('blocked'))}`);
    assert.equal(await w.text(heading), title);
    assert.equal(await w.text(`${view} h4`), ready);
    assert.equal(await w.text(hook('project-todo-waits')), waits);
    await w.fits(view); await noCountNote();
    assert.ok(await w.guest(`return [...d.querySelectorAll('.ap-knowledge-plan')].every(n=>{const c=n.querySelector('.ap-knowledge-count')?.getBoundingClientRect(),r=d.createRange();r.selectNodeContents(n.querySelector('.ap-knowledge-title'));const t=r.getClientRects()[0];return !c||Math.abs(c.top+c.height/2-t.top-t.height/2)<4})`), `${locale}: a count sits on the line of its title`);
    assert.ok(await w.guest(`const b=${w.by(back)}.getBoundingClientRect(),p=${w.by(hook('project-plans-project'))}.getBoundingClientRect();return Math.abs(b.top+b.height/2-p.top-p.height/2)<4`), `${locale}: Back shares the line of the project picker`);
    const top = await w.guest<number>(`return ${w.by(heading)}.getBoundingClientRect().top`);
    assert.ok(top >= 0 && top < 850, `${locale}: the view is on screen after opening (${top})`);
    await w.shot(`page-${width}-${locale}`, { full: true });
    await choose('Garden notes'); await stateIs(empty);
    await w.click(back); await wait(`!${w.by(view)}&&!!${w.by(hook('surface-header'))}`);
  }
  await w.open({ surface: 'page', width: 1280, dark: true, books });
  await openView(); await wait(`!!${w.by(group('blocked'))}`); await w.shot('page-knowledge-dark', { full: true });
  w.checks.push('phone and 280 px widths, touch, dark theme, Russian and Chinese');
});
