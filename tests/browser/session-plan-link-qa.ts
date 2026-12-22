// "From plan: …" in real Chromium: the rail and the page name the OpenChamber plans a session came from and open them.
import assert from 'node:assert/strict';
import { HOSTILE_TITLE, hostPlan, knowledgeWorld, SESSION, type Book } from './project-knowledge-world.ts';

const w = await knowledgeWorld('Session plan link rendered QA');
const { hook, wait, js } = w;
const line = hook('session-plans'), link = hook('session-plan'), more = hook('session-plans-more');
const TITLE = 'Launch the new website';
const one: Record<string, Book> = {
  path_alpha: { plans: [hostPlan('p-new', 'Another plan', { sessionId: 'ses_someone_else' }), hostPlan('p-release', TITLE, { sessionId: SESSION.alpha, progress: { done: 1, total: 3 } })], todos: [] },
  path_beta: { plans: [hostPlan('p-beta', 'Beta plan', { sessionId: SESSION.beta })], todos: [] },
  path_empty: { plans: [], todos: [] },
};
const many: Record<string, Book> = { ...one, path_alpha: { plans: ['Launch the new website with bookings, a gallery and a shop in the spring', 'Move the old pages', 'Choose the photos', 'Write the launch post', ' '].map((title, i) => hostPlan(`p-${i}`, title, { sessionId: SESSION.alpha })), todos: [] } };
const opens = () => w.evaluate<any[]>('qa.planOpens');
const toast = () => w.evaluate<string>('qa.toasts.at(-1)?.message??""');
const announced = (text: string) => wait(`[...d.querySelectorAll('[aria-live],[role=status]')].some(n=>n.textContent.includes(${js(text)}))`);

await w.run(async () => {
  for (const surface of ['panel', 'page'] as const) {
    w.phase(`${surface}: one plan`);
    await w.open({ surface, width: surface === 'panel' ? 360 : 1280, books: one });
    await wait(`${w.by(link)}?.textContent===${js(TITLE)}`);
    assert.equal(await w.text(line), `From plan:${TITLE}`);
    assert.equal(await w.guest(`return d.querySelectorAll(${js(line)}).length`), 1);
    const tree = await w.accessible();
    assert.ok(tree.some(n => n.role === 'group' && n.name === 'From plan:'));
    assert.ok(tree.some(n => n.role === 'button' && n.name === TITLE && n.description === `Open in Project knowledge: ${TITLE}`));
    await w.focus(link); await w.press('Enter');
    await wait('qa.planOpens.length===1');
    assert.deepEqual(await opens(), [{ surface, projectId: 'path_alpha', planId: 'p-release', code: null }]);
    await w.evaluate(`qa.refusePlan='NOT_FOUND';true`); await w.press(' ');
    await wait('qa.planOpens.length===2&&qa.toasts.length===1');
    assert.equal(await toast(), 'That plan no longer exists.'); await announced('That plan no longer exists.');
    assert.equal(await w.focused(), 'session-plan');
    await w.shot(`${surface}-one`);
    // An update of the list repaints the line without taking the focus from it.
    await w.evaluate(`books.path_alpha.plans[1].title=${js(HOSTILE_TITLE)};qa.pushKnowledge('path_alpha');true`);
    await wait(`${w.by(link)}?.textContent===${js(HOSTILE_TITLE)}`);
    assert.equal(await w.focused(), 'session-plan');
    // The plan went on to another session: no word about it.
    await w.evaluate(`books.path_alpha.plans[1].sessionId='ses_later';qa.pushKnowledge('path_alpha');true`);
    await wait(`!${w.by(line)}`);
    w.checks.push(`${surface}: names the plan, opens it by keyboard, says that it is gone, keeps focus through an update and disappears with the link`);
  }

  w.phase('rail without a reported plan');
  await w.open({ surface: 'panel', width: 280, books: one, mode: 'empty' });
  await wait(`!!${w.by(hook('empty-state'))}&&${w.by(link)}?.textContent===${js(TITLE)}`);
  await w.fits(line); await w.shot('panel-280-no-reported-plan');
  w.checks.push('rail: a session without a reported plan still names the plan it came from');

  w.phase('several plans');
  await w.open({ surface: 'panel', width: 280, books: many });
  await wait(`!!${w.by(more)}`);
  assert.deepEqual(await w.texts(link), [many.path_alpha!.plans[0]!.title]);
  assert.equal(await w.text(more), '+4 more');
  assert.ok(await w.guest(`return ${w.by(line)}.getBoundingClientRect().height<24`), 'folded, the plans take one line');
  assert.ok(await w.guest(`const l=${w.by(line)}.getBoundingClientRect(),above=${w.by('.ap-plan-status-line')}?.getBoundingClientRect(),below=${w.by(hook('progress-bar'))}?.getBoundingClientRect();return (!above||above.bottom>l.top||l.top-above.bottom>=4)&&(!below||below.top<l.top||below.top-l.bottom>=6)`), 'the line keeps its distance from the badge and the bar');
  assert.equal(await w.guest(`return ${w.by(more)}.getAttribute('aria-expanded')`), 'false');
  await w.fits(line); await w.shot('panel-280-several');
  await w.focus(more); await w.press('Enter');
  await wait(`d.querySelectorAll(${js(link)}).length===5&&${w.by(more)}.getAttribute('aria-expanded')==='true'`);
  assert.equal((await w.texts(link)).at(-1), 'Untitled plan');
  assert.equal(await w.focused(), 'session-plans-more');
  await w.fits(line);
  await w.press(' '); await wait(`d.querySelectorAll(${js(link)}).length===1`);
  w.checks.push('several plans: one line with the first and a count, then the rest in place, at 280 px');

  w.phase('more than one page of plans');
  const long = Array.from({ length: 450 }, (_, i) => hostPlan(`p-${i}`, `Plan ${i}`, { sessionId: i === 449 ? SESSION.alpha : null }));
  await w.open({ surface: 'panel', width: 360, books: { path_alpha: { plans: long, todos: [] } } });
  await wait(`${w.by(link)}?.textContent==='Plan 449'`);
  assert.deepEqual(await w.evaluate('qa.knowledgeLists.map(q=>q.plansOffset)'), [0, 200, 400]);
  await w.evaluate(`for(let i=0;i<4;i++)qa.pushKnowledge('path_alpha');true`); await w.settle();
  assert.equal(await w.evaluate('qa.knowledgeLists.length'), 3, 'changes alone read no further page');
  await w.evaluate(`books.path_alpha.plans[449].title='Plan 449 renamed';qa.tick('panel');true`);
  await wait(`${w.by(link)}?.textContent==='Plan 449 renamed'`);
  assert.equal(await w.evaluate('qa.knowledgeLists.length'), 6);
  w.checks.push('a link on the third page is found; four changes cost one more read, on the ordinary refresh');

  w.phase('late reply after a session switch');
  await w.open({ surface: 'panel', width: 360, books: one, before: `qa.holds.push({tag:'late',kind:'knowledge',op:'subscribe',key:'path_alpha'})` });
  await wait(`qa.held.some(h=>h.tag==='late')`);
  await w.session(SESSION.beta, '/fixture/Beta');
  await w.settle();
  await w.evaluate(`qa.release('late')`);
  await wait(`${w.by(link)}?.textContent==='Beta plan'`);
  await w.evaluate(`qa.pushKnowledge('path_alpha');true`); await w.settle();
  assert.deepEqual(await w.texts(link), ['Beta plan']);
  assert.deepEqual(await w.evaluate('qa.knowledgeSubs.map(x=>x.projectId)'), ['path_beta'], 'one subscription, for the project on screen');
  w.checks.push('a late reply of the previous session’s project is never shown');

  w.phase('page: a plan of another project');
  await w.open({ surface: 'page', width: 1280, books: one, before: `qa.refusePlan='HOST_REJECTED'` });
  await wait(`!!${w.by(link)}`);
  await w.guest(`[...d.querySelectorAll('[data-testid^="plan-row"],.ap-board button')].find(n=>n.textContent.includes('Add a calendar export')).click()`);
  await wait(`${w.by(link)}?.textContent==='Beta plan'`);
  await w.click(link); await wait('qa.toasts.length===1');
  assert.equal(await toast(), 'Open a session in that project first.'); await announced('Open a session in that project first.');
  w.checks.push('page: the selected plan’s session, and the reason when its project is not the one on screen');

  w.phase('hosts without the reading');
  for (const [name, before] of [['old host', 'qa.knowledge=undefined'], ['not approved', `qa.holds.push({tag:'never',kind:'knowledge'})`]] as const) {
    await w.open({ surface: 'panel', width: 360, books: one, before });
    await wait(`!!${w.by(hook('surface-header'))}`);
    assert.equal(await w.text(line), null, name);
    assert.equal(await w.evaluate('qa.toasts.length'), 0);
  }
  w.checks.push('an older host and a read that never answers leave the rail as it was');

  for (const [locale, label, rest] of [['ru', 'Из плана:', 'ещё 4'], ['zh-CN', '来自计划：', '还有 4 个']] as const) {
    w.phase(`phone ${locale}`);
    await w.open({ surface: 'page', width: 390, phone: true, dark: true, locale, books: many });
    await wait(`${w.by(more)}?.textContent===${js(rest)}`);
    assert.ok((await w.text(line))!.startsWith(label));
    assert.ok(await w.guest(`const n=${w.by(`${link}>span`)};return n.scrollWidth>n.clientWidth&&w.getComputedStyle(n).textOverflow==='ellipsis'`), 'a long title is cut with an ellipsis on touch too');
    await w.fits(line); await w.shot(`page-390-${locale}-dark`);
    await w.click(link); await wait('qa.planOpens.length===1');
  }
  w.checks.push('phone width, touch, dark theme, Russian and Chinese');
});
