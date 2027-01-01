// "Today" on the board in real Chromium: one day of every project, from a real disposable service.
import assert from 'node:assert/strict';
import type { Actor, ItemInput } from '../../shared/progress.ts';
import { tasks, timedReports } from '../fixtures/today.ts';
import { knowledgeWorld, SESSION, type Book } from './project-knowledge-world.ts';

const w = await knowledgeWorld('Today rendered QA');
const f = timedReports(w.fixture);
const { hook, wait, js } = w;
const books: Record<string, Book> = Object.fromEntries(['path_alpha', 'path_alpha_two', 'path_beta', 'path_empty'].map(id => [id, { plans: [], todos: [] }]));
const view = hook('today'), heading = hook('today-heading'), menu = hook('plans-trigger'), entry = hook('board-today'), back = `${hook('today-back')} button`;
const midnight = new Date(); midnight.setHours(0, 0, 0, 0);
/** A moment between midnight and now, also when this runs right after midnight; or some hours before midnight. */
const today = (part: number) => new Date(midnight.getTime() + (Date.now() - midnight.getTime()) * part).toISOString();
const before = (hours: number) => new Date(midnight.getTime() - hours * 3_600_000).toISOString();
const who = (name: keyof typeof SESSION, directory: string): Actor => ({ ...w.fixture.actor, sessionId: SESSION[name], directory: `/fixture/${directory}`, projectId: directory });
const alpha = who('alpha', 'Alpha'), beta = who('beta', 'Beta'), gamma = who('gamma', 'Gamma');
const named = (...titles: string[]): ItemInput[] => titles.map((title, i) => ({ id: `T${i + 1}`, title, kind: 'task' }));

f.start(before(30), 'P-launch', 'Launch the spring sale', tasks(9).map((t, i) => ({ ...t, title: `Prepare sale page ${i + 1}` })), alpha);
for (let n = 1; n <= 8; n++) f.change(today(0.1 + n / 20), 'P-launch', { [`T${n}`]: 'done' }, alpha);
f.change(today(0.55), 'P-launch', { T9: 'working' }, alpha);
f.start(before(40), 'P-invoice', 'Send invoices by email', named('Choose the template', 'Send a test invoice', 'Ask who approves the text', 'Wait for the mail server'), beta);
f.change(before(5), 'P-invoice', { T1: 'done' }, beta);
f.change(today(0.2), 'P-invoice', { T2: 'done' }, beta);
f.change(today(0.3), 'P-invoice', { T2: 'working', T3: { status: 'blocked', blocker: { category: 'decision', reason: 'Two people could approve the text.', nextAction: 'Name one of them.' } }, T4: { status: 'blocked', blocker: { category: 'dependency', reason: 'The mail server is not ready.' } } }, beta);
f.start(before(50), 'P-tools', 'Tidy the tool shed', named('Sort the tools'), gamma);
f.report(today(0.4), 'P-tools', { op: 'finish', outcome: 'finished', changes: [{ id: 'T1', status: 'done' }] }, gamma);
f.clean('archive', 'P-tools');
f.start(before(24 * 9), 'P-quiet', 'Draw the garden map', named('Measure the beds'), gamma);
f.change(before(24 * 9), 'P-quiet', { T1: 'working' }, gamma);
const day = (name: string) => `${hook(`today-day-${name}`)} button`;
const openToday = async () => { await w.click(menu); await w.click(entry); await wait(`!!${w.by(hook('today-summary'))}`); };
const task = (title: string) => `[...d.querySelectorAll('[data-testid="today-task"]')].find(n=>n.textContent===${js(title)})`;
const tick = () => w.evaluate(`qa.tick('page');true`);
const todayReads = () => w.serviceCalls.filter(call => call.includes('"/v1/today"')).length;

await w.run(async () => {
  w.phase('open by keyboard');
  await w.open({ surface: 'page', width: 1280, books });
  await w.guest(`[...d.querySelectorAll('[data-testid="board-project"] [role=option]')].find(n=>n.textContent.includes('Add a calendar export')).click()`);
  await wait(`${w.by(hook('surface-header'))}?.textContent.includes('Add a calendar export')`);
  assert.equal(todayReads(), 0, 'nothing is read before Today is opened');
  await w.focus(menu); await w.press('Enter'); await wait(`!!${w.by(entry)}`);
  assert.equal(await w.guest(`return d.querySelectorAll(${js(entry)}).length`), 1);
  await w.guest(`${w.by(entry)}.focus()`); await w.press('Enter');
  await wait(`!!${w.by(hook('today-summary'))}`);
  assert.equal(await w.focused(), 'today-heading');
  assert.equal(await w.text(hook('today-summary')), '11 tasks finished, 1 plan closed. Right now: 6 in progress (1 quiet), 1 waiting for you, 1 blocked on other work.');
  assert.equal(await w.text(hook('today-incomplete')), null);
  await w.shot('today-wide', { full: true });

  w.phase('what it says');
  assert.deepEqual((await w.texts(hook('today-plan-open'))).slice(2), ['Launch the spring sale', 'Tidy the tool shed', 'Send invoices by email'], 'newest first');
  assert.equal(await w.guest(`return d.querySelectorAll('[data-plan="P-launch"] [data-testid="today-row"]').length`), 5);
  assert.match((await w.text('[data-plan="P-tools"]'))!, /Garden notes.*Finished at .*Archived/);
  assert.match((await w.text('[data-plan="P-invoice"]'))!, /Send a test invoiceReopened since/);
  const moving = await w.texts(`${hook('today-moving-tasks')}>li`);
  assert.equal(moving.length, 5);
  assert.ok(moving.some(text => /Prepare sale page 9.*Launch the spring sale.*Studio website.*build.*Website refresh.*Reported /.test(text)), JSON.stringify(moving));
  const stuck = (await w.text(hook('today-stuck')))!;
  assert.match(stuck, /Needs you.*Ask who approves the text.*Send invoices by email.*Booking app.*Decision.*Two people could approve the text\..*Blocked on other work.*Wait for the mail server/);
  assert.equal(await w.guest(`return ${w.by(hook('needs-you-count'))}?.dataset.count`), '1', 'the Needs you button says the same');
  assert.ok(await w.guest(`const [a,b]=[...d.querySelectorAll('.ap-knowledge-parts>*')].map(n=>n.getBoundingClientRect());return a.right<=b.left`), 'two columns on a wide page');
  w.checks.push('finished, moving and waiting work of three projects, each row with its plan and project');

  w.phase('a refresh keeps the place');
  await w.click(hook('today-quiet-toggle')); await wait(`!!${task('Measure the beds')}`);
  await w.click(`[data-plan="P-launch"] ${hook('today-all-tasks')} button`);
  await wait(`d.querySelectorAll('[data-plan="P-launch"] [data-testid="today-row"]').length===8`);
  assert.equal(await w.guest(`return d.activeElement.dataset.anchor`), 'finished:P-launch/T3', 'focus goes on at the first added row');
  await w.guest(`d.querySelector('[data-plan="P-invoice"]').scrollIntoView({block:'start'});${task('Send a test invoice')}.focus({preventScroll:true})`); await w.settle();
  const at = () => w.guest<number>(`return Math.round(${task('Send a test invoice')}.getBoundingClientRect().top)`);
  const scrolled = await w.guest<number>('return d.scrollingElement.scrollTop'), top = await at();
  const reads = todayReads();
  await tick(); await wait(`qa.requests.filter(r=>r.path==='/v1/today').length>${reads}`); await w.settle();
  assert.equal(await at(), top);
  f.start(new Date().toISOString(), 'P-news', 'Write the newsletter', [{ id: 'T1', title: 'Collect the news', kind: 'task', status: 'done' }, { id: 'T2', title: 'Draft the text', kind: 'task', status: 'working' }], gamma);
  await tick(); await wait(`!!${task('Collect the news')}`); await w.settle();
  if (scrolled > 0) assert.ok(Math.abs(await at() - top) <= 1, `the row being read moved from ${top} to ${await at()}`);
  assert.equal(await w.guest('return d.activeElement.textContent'), 'Send a test invoice');
  assert.equal(await w.guest(`return d.querySelectorAll('[data-plan="P-launch"] [data-testid="today-row"]').length`), 8);
  assert.equal(await w.guest(`return ${w.by(hook('today-quiet-toggle'))}.getAttribute('aria-expanded')`), 'true');
  assert.match((await w.text(hook('today-summary')))!, /^12 tasks finished/);
  w.checks.push('a refresh with news keeps scroll, focus and open rows; one without news paints nothing');

  w.phase('yesterday, and a late answer');
  await w.evaluate(`qa.holds.push({kind:'service',path:'/v1/today',tag:'late'});true`);
  await tick(); await wait(`qa.held.some(h=>h.tag==='late')`);
  await w.evaluate(`qa.holds=[];true`);
  await w.focus(day('yesterday')); await w.press('Enter');
  await wait(`${w.by(heading)}?.textContent.startsWith('Yesterday · ')&&!!${w.by(hook('today-summary'))}`);
  assert.deepEqual(await w.texts(`${hook('today-finished')} ${hook('today-task')}`), ['Choose the template']);
  assert.match((await w.text(hook('today-moving')))!, /^Moving · right now/);
  await w.evaluate(`qa.release('late');true`); await w.settle();
  assert.deepEqual(await w.texts(`${hook('today-finished')} ${hook('today-task')}`), ['Choose the template'], 'the late answer changed nothing');
  assert.equal(await w.guest(`return d.activeElement.textContent`), 'Yesterday');
  await w.shot('today-yesterday');
  await w.click(day('today')); await wait(`!!${task('Collect the news')}`);

  w.phase('a failed refresh');
  await w.evaluate(`qa.faults.push({kind:'service',path:'/v1/today'});true`);
  await tick(); await wait(`!!${w.by(hook('today-stale'))}`);
  assert.ok(await w.text(hook('today-finished')), 'what was read stays');
  await w.focus(`${hook('today-retry')} button`);
  await w.evaluate(`qa.faults=[];true`); await w.press('Enter');
  await wait(`!${w.by(hook('today-stale'))}`);
  assert.equal(await w.focused(), 'today-heading');
  w.checks.push('Yesterday, a late reply, a failed refresh and its retry');

  w.phase('back');
  await w.focus(back); await w.press('Enter'); await wait(`!${w.by(view)}`);
  assert.equal(await w.focused(), 'plans-trigger');
  assert.match((await w.text(hook('surface-header')))!, /Add a calendar export/, 'the selection stands');
  await w.guest(`const i=d.querySelector('#ap-search-q');i.focus();i.value='export';i.dispatchEvent(new Event('input',{bubbles:true}))`); await w.press('Enter');
  await wait(`!!${w.by(hook('search-results-heading'))}`);
  await openToday();
  assert.match((await w.text(hook('today-everywhere')))!, /All projects/);
  await w.click(back); await wait(`!!${w.by(hook('search-results-heading'))}`);
  assert.equal(await w.guest(`return d.querySelector('#ap-search-q').value`), 'export', 'the search stands');
  w.checks.push('Back finds the selection and the search as they were');

  w.phase('open a plan at a task');
  const opens = async (title: string, plan: string) => {
    await wait(`!!${task(title)}`); await w.guest(`${task(title)}.focus()`); await w.press('Enter');
    await wait(`!${w.by(view)}&&${w.by(hook('surface-header'))}?.textContent.includes(${js(plan)})&&d.activeElement?.dataset.testid?.startsWith('item-')&&d.activeElement.textContent.includes(${js(title)})`);
  };
  await openToday(); await opens('Draft the text', 'Write the newsletter');
  await openToday(); await w.guest(`${w.by(hook('today-quiet-toggle'))}.click()`); await opens('Measure the beds', 'Draw the garden map');
  await openToday(); await opens('Ask who approves the text', 'Send invoices by email');
  await openToday(); await opens('Sort the tools', 'Tidy the tool shed');
  assert.equal(await w.guest(`return ${w.by(`${hook('cleanup-archived')} button`)}.getAttribute('aria-pressed')`), 'true', 'an archived plan opens among the archived ones');
  await openToday(); await w.guest(`d.querySelector('[data-plan="P-news"] [data-testid="today-plan-open"]').focus()`); await w.press('Enter');
  await wait(`!${w.by(view)}&&d.activeElement?.dataset.testid==='plan-title'&&${w.by(hook('surface-header'))}.textContent.includes('Write the newsletter')`);
  w.checks.push('a task opens its plan with that task shown, for a listed, a quiet, a blocked and an archived plan');

  w.phase('open a linked plan on its map');
  const linked = 'Renew the library cards', steps = ['Collect the names', 'Print the cards', 'Pack the cards', 'Hand them out'];
  f.start(new Date().toISOString(), 'P-linked', linked, steps.map((title, i) => ({ id: `T${i + 1}`, title, kind: 'task', status: i ? i === 1 ? 'working' : 'pending' : 'done', ...(i ? { dependencies: [`T${i}`] } : {}) })), gamma);
  const card = (n: number) => `d.querySelector('[data-testid="map-card-T${n}"]')`;
  const onMap = async (n: number) => {
    await wait(`!!${task(steps[n - 1]!)}`); await w.guest(`${task(steps[n - 1]!)}.focus()`); await w.press('Enter');
    await wait(`!${w.by(view)}&&${w.by(hook('surface-header'))}?.textContent.includes(${js(linked)})&&d.querySelector('[data-testid="map-inspector"]')?.dataset.selected==='T${n}'&&d.activeElement===${card(n)}`);
    await w.settle();
    assert.ok(await w.guest(`const c=${card(n)}.getBoundingClientRect(),v=d.querySelector('[data-testid="map-viewport"]').getBoundingClientRect();return c.top>=Math.max(0,v.top)&&c.bottom<=Math.min(w.innerHeight,v.bottom)&&c.left>=v.left&&c.right<=v.right`), 'the card is in view');
    // As it always opens: the whole plan in the middle, or a part of it to read with no empty canvas past the plan.
    const [before, after] = await w.guest<[number, number]>(`const v=d.querySelector('[data-testid="map-viewport"]').getBoundingClientRect(),r=[...d.querySelectorAll('.ap-map-card')].map(n=>n.getBoundingClientRect());return [Math.min(...r.map(n=>n.left))-v.left,v.right-Math.max(...r.map(n=>n.right))]`);
    assert.ok(Math.abs(before - after) < 4 || Math.min(before, after) < 0 && Math.max(before, after) <= 34, `the plan is framed as it always opens: ${before} px before it, ${after} px after it`);
    assert.equal(await w.guest(`return d.querySelector('[data-testid="plan-view-map"] button').getAttribute('aria-pressed')`), 'true');
  };
  await openToday(); await onMap(2); await w.shot('today-task-on-map');
  // The view that was left does not matter, nor a search in progress.
  await w.click(`${hook('plan-view-list')} button`); await openToday(); await onMap(1);
  await w.guest(`const i=d.querySelector('#ap-search-q');i.focus();i.value='library';i.dispatchEvent(new Event('input',{bubbles:true}))`); await w.press('Enter');
  await wait(`!!${w.by(hook('search-results-heading'))}`); await openToday(); await onMap(2);
  await openToday(); await opens('Draft the text', 'Write the newsletter');
  for (const [name, options] of Object.entries({ narrow: { width: 700 }, phone: { width: 390, phone: true } })) {
    w.phase(`open a linked plan on its map, ${name}`);
    await w.open({ surface: 'page', books, ...options }); await openToday(); await onMap(2); await w.shot(`today-task-on-map-${name}`);
  }
  await w.open({ surface: 'page', width: 1280, books });
  w.checks.push('a task of a plan with linked tasks opens on the Map, chosen and in view; the others open in the List');

  w.phase('another account');
  await openToday();
  await w.evaluate(`qa.ready('page',{connection:{connected:true,account:'someone-else'}});true`);
  await wait(`!${w.by(view)}`);
  w.checks.push('nothing of the day stays when the account changes');

  for (const [name, options] of Object.entries({
    'today-narrow-ru': { width: 700, locale: 'ru' }, 'today-phone-dark': { width: 390, phone: true, dark: true }, 'today-phone-zh': { width: 360, phone: true, locale: 'zh-CN' }, 'today-wide-dark': { width: 1280, dark: true },
  })) {
    w.phase(name);
    await w.open({ surface: 'page', books, ...options });
    await openToday(); await w.settle();
    assert.equal(await w.focused(), 'today-heading');
    await w.fits(view);
    assert.equal(await w.guest(`return [...d.querySelectorAll('.ap-today-facts')].filter(n=>!n.firstElementChild.hasAttribute('data-line-start')).length`), 0, 'no wrapped line starts with a separator');
    await w.shot(name, { full: true });
  }
  w.checks.push('narrow, phone, dark, Russian and Chinese fit');
});
