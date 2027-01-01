// Rendered proof of Project plans: one place for the plans of all seven planning tools, on the rail and the board.
//
//   flow     the entry, one grid of cards for every tool, the only plan opened at once, one Refresh, the open plan and the way back.
//   draft    Draft prompt of a plan kept in files: what the host is given, its answers and focus.
//   setting  Planning tools in Settings: when the entry is offered, what each choice does, and that it is kept.
//   fit      280 px to a wide page, touch, three languages, plain wording, forced colours, reduced motion.
//   notes    the fold of files without tasks: its number, the keyboard, a note and the way back, 280 px to a wide page, three languages.
//   pictures the list and a plan of each tool at each width, light and dark.
//   seen     what was done since a plan was last read on this device: card, header, map, List, folds, and nothing moves for it.
//   service  the five file-based tools read from a synthetic folder by the real service, over loopback.
//
// Synthetic SDK host and fresh Chromium only: no planning tool, live profile, model or network. Only `service` starts a server.
//
// Usage: node --experimental-strip-types tests/browser/tool-plans-qa.ts --artifacts <dir> --chromium <path> [--source] [--only <part>]
import type nodeAssert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { javascriptLiteral as js } from '../../shared/javascript-literal.ts';
import { PLANNING_TOOLS } from '../../shared/planning-tools.ts';
import { PROJECT_PLAN_ROUTES } from '../../shared/project-plans.ts';
import { Store } from '../../shared/store.ts';
import { createPlanningToolsCheck } from '../../service/planning-tools.ts';
import { createProjectPlans } from '../../service/project-plans.ts';
import { readSuperpowersLedger, readSuperpowersPlan } from '../../service/project-plans-formats.ts';
import { createProgressServer } from '../../service/server.ts';
import { BASE_WIDTH, MapArrangement } from '../../ui/shared/dependency-map-arrange.ts';
import { mapRoom } from '../../ui/shared/dependency-map-canvas.ts';
import { CARD_METRICS } from '../../ui/shared/dependency-map-drawing.ts';
import { DependencyMapLayout } from '../../ui/shared/dependency-map-layout.ts';
import { suppliedGraphItems } from '../../ui/shared/dependency-map-supplied-frame.ts';
import { TOOL_NAMES, TOOLS_BY_NAME, type PlanningTool } from '../../ui/shared/planning-tools.ts';
import { PLAN_SEEN_RECORD } from '../../ui/shared/plan-seen.ts';
import { psay } from '../../ui/shared/project-plans-copy.ts';
import { beadsWorld, fortyRows, RELEASE_CUSTOM, releaseRows } from './beads-fixture.ts';
import { countedAssertions } from './counted-assert.ts';
import { internalCopy } from './interface-copy.ts';
import { chromiumPath } from './phone-cdp.ts';
import { deepworkPlans, filePlanOf, filePlansWorld, independentPlan, item, openspecWorld, SAMPLE_TEXTS, samplePlans, sampleWorld } from './tool-plans-fixture.ts';
import { hook, PROJECT, startToolPlansPage, TREE, type Case, type Locale, type ToolPlansPage } from './tool-plans-page.ts';

const PARTS = ['flow', 'draft', 'setting', 'fit', 'opening', 'details', 'notes', 'pictures', 'seen', 'service'] as const;
const option = (name: string) => { const i = process.argv.indexOf(name); return i < 0 ? undefined : process.argv[i + 1]; };
const artifacts = option('--artifacts') ?? '';
if (!artifacts) throw Error('Pass --artifacts <dir>');
mkdirSync(artifacts, { recursive: true });
const only = option('--only');
if (only !== undefined && !(PARTS as readonly string[]).includes(only)) throw Error(`--only takes one of ${PARTS.join(', ')}`);
const counted = countedAssertions(), assert: typeof nodeAssert = counted.assert, checks: string[] = [];
const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

const RAIL: Case = { placement: 'rail', width: 380 }, BOARD: Case = { placement: 'board', width: 1280 }, NARROW: Case = { placement: 'board-narrow', width: 390, coarse: true };
const page: ToolPlansPage = await startToolPlansPage({ chromium: chromiumPath(option('--chromium')), artifacts, source: process.argv.includes('--source'), check: (ok, message) => { assert.ok(ok, message); } });
const { state } = page;
const say = (text: string) => { page.phase = text; };
const done = (what: string) => { checks.push(`${page.phase}: ${what}`); };
const button = (id: string) => `${hook(id)} button`;
const HEALTH = { beadsIssues: 1, openspecChanges: 1, projectPlans: 1, planningTools: 1 };
/** A project that uses all seven tools. */
function everything(stores: string[] = ['shared-specs']): void {
  state.world = beadsWorld(releaseRows(), { custom: RELEASE_CUSTOM }); state.openspec = openspecWorld({ stores }); state.files = sampleWorld();
  state.health = { ...HEALTH }; state.answer = null;
  state.uses = Object.fromEntries(PLANNING_TOOLS.map(tool => [tool, [PROJECT]]));
}
const refreshed = () => page.settled();
/** Back to the list where the open plan has taken its place. */
const toList = async () => { if (page.placement !== 'board') { await page.click(hook('tool-plans-all'), `!!d.querySelector('[data-testid="tool-plans-row"]')`); await page.settled(); } };
/** Every scrolled place on the page. */
const places = () => page.guest<number[]>(`return [w.scrollY,...[...d.querySelectorAll('.ap-detail,.ap-plan-list')].map(n=>Math.round(n.scrollTop))]`);
/** The tools whose plans the list shows, by name. */
const listedTools = () => page.guest<string[]>(`return [...new Set([...d.querySelectorAll('[data-testid="tool-plans-row"]')].map(n=>n.dataset.tool))]`).then(found => TOOLS_BY_NAME.filter(tool => found.includes(tool)));
const names = (tools: readonly PlanningTool[]) => tools.map(tool => TOOL_NAMES[tool]);

/** The rail beside a chat, with a mouse. */
async function beside() {
  say('beside a chat');
  everything();
  await page.fresh({ placement: 'rail', width: 592, height: 850 });
  await page.openEntry();
  for (const [tool, title] of [['speckit', 'Share an album'], ['openspec', 'add-export'], ['beads', 'Offline mode']] as const) {
    await page.openPlan(tool, title); await page.exists('.ap-map-card'); await sleep(200);
    const about = `${page.phase}: ${title}`;
    const row = await page.guest<number[]>(`const mid=s=>{const r=d.querySelector(s).getBoundingClientRect();return Math.round((r.top+r.bottom)/2)};return [mid('[data-testid="plan-view"]'),mid('[data-testid="map-fit-all"]')]`);
    assert.ok(Math.abs(row[0]! - row[1]!) <= 2, `${about}: the views and the tools of the map share a row: ${row}`);
    // Pages, the next card and what holds them: nothing is cut and nothing hangs out of the panel.
    const out = await page.guest<string[]>(`const strip=d.querySelector('[data-testid="tool-plan-strip"]'),end=d.querySelector('.ap-tool-plans').getBoundingClientRect().bottom+1,pages=strip.querySelector('.ap-tp-page-row');
      return [...(pages&&pages.scrollWidth>pages.clientWidth+1?['pages scroll']:[]),...[...strip.querySelectorAll('.ap-tp-page,.ap-tp-next')].filter(n=>n.getBoundingClientRect().bottom>end||n.matches('.ap-tp-next')&&n.scrollHeight>n.clientHeight+1).map(n=>n.className)]`);
    assert.deepEqual(out, [], `${about}: the row under the map is whole`);
    if (await page.guest(`return d.querySelectorAll('.ap-map-card').length<=8`)) assert.deepEqual(await page.guest(`const v=d.querySelector('.ap-map-viewport').getBoundingClientRect();return [...d.querySelectorAll('.ap-map-card')].filter(n=>{const r=n.getBoundingClientRect();return r.left<v.left||r.right>v.right||r.top<v.top||r.bottom>v.bottom}).map(n=>n.innerText)`), [], `${about}: a small plan opens whole`);
    assert.ok(await page.guest(`return d.documentElement.scrollHeight<=w.innerHeight`), `${about}: the page has no scroll bar of its own`);
    // What comes next opens on the map, with focus on its card. Escape closes the details from anywhere in the plan, then leaves.
    const open = `!!d.querySelector('.ap-map-inspector:not([hidden])')`;
    await page.click(hook('tool-next-open'), open);
    await page.wait(`d.activeElement?.matches('.ap-map-card[aria-current="true"]')`, `${about}: focus is on the card`);
    const [top, bottom, foot] = await page.guest<number[]>(`const r=d.querySelector('.ap-map-inspector').getBoundingClientRect();return [r.top,Math.min(r.bottom,r.top+100),w.innerHeight].map(Math.round)`);
    assert.ok(top! < foot! && bottom! <= foot!, `${about}: the details are in view: ${[top, bottom, foot]}`);
    for (const from of ['.ap-map-inspector', '[data-testid="plan-view-map"] button', '[data-testid="tool-plans-all"]']) {
      if (!await page.present('.ap-map-inspector:not([hidden])')) await page.click(hook('tool-next-open'), open);
      await page.guest(`d.querySelector(${js(from)}).focus();return 1`);
      await page.press('Escape'); await page.wait(`!d.querySelector('.ap-map-inspector:not([hidden])')`, `${about}: Escape on ${from} closes the details`);
      assert.equal(await page.present('.ap-map-card'), true, `${about}: and stays in the plan`);
    }
    await toList();
  }
  // With nothing open on the map the key leads out, also from a card.
  await page.openPlan('speckit', 'Share an album'); await page.exists('.ap-map-card');
  await page.guest(`d.querySelector('.ap-map-card').focus();return 1`); await page.press('Escape');
  await page.wait(`!d.querySelector('[data-testid="tool-plan"]')`, `${page.phase}: Escape leaves the plan`);
  done('one row of tools, whole pages, details in view, Escape');
}
/** Eighteen plans, of which only some have their card in view. */
async function many() {
  const phase = (n: number) => filePlanOf('gsd', `.planning/phases/${n < 10 ? '0' : ''}${n}-step`, `Phase ${n}: Notes`, [item('01-01', 'Build it', { state: 'done' }), item('01-02', 'Try it', { waits: ['01-01'] })], { verification: 'person' });
  const album = (n: number) => filePlanOf('speckit', `specs/${String(n).padStart(3, '0')}-album`, `Album ${n}`, Array.from({ length: 5 }, (_, at) => item(`T00${at + 1}`, 'Write a page', { state: at < 2 ? 'done' : 'open', waits: at ? [`T00${at}`] : [] })));
  const world = () => {
    state.world = beadsWorld(releaseRows(), { custom: RELEASE_CUSTOM }); state.openspec = null; state.answer = null; state.health = { beadsIssues: 1, projectPlans: 1, planningTools: 1 };
    state.uses = { beads: [PROJECT], gsd: [PROJECT], speckit: [PROJECT] };
    const files = filePlansWorld([...Array.from({ length: 8 }, (_, n) => phase(n + 1)), ...Array.from({ length: 8 }, (_, n) => album(n + 1))]);
    // Slow enough to see one after another arrive.
    state.files = { answer: async (path, body) => { if (path === PROJECT_PLAN_ROUTES.plan) await sleep(40); return files.answer(path, body); } };
  };
  const row = '[data-testid="tool-plans-cards"] [data-testid="tool-plans-row"]', CARD_ROUTES = ['/v1/beads/graph', PROJECT_PLAN_ROUTES.plan];
  const heights = () => page.guest<number[]>(`return [...d.querySelectorAll('${row}')].map(n=>n.offsetHeight)`), asked = async () => (await Promise.all(CARD_ROUTES.map(path => page.requests(path)))).flat().map(q => q.body);
  /** The numbers of the cards with a map, and of those whose picture is in the frame or half a frame below it without being one. */
  const drawn = () => page.guest<{ maps: number[]; missing: number[] }>(`const all=[...d.querySelectorAll('${row}')].map((n,i)=>[i+1,n.querySelector('.ap-tp-thumb'),!!n.querySelector('.ap-tp-thumb svg')]);
    return {maps:all.filter(x=>x[2]).map(x=>x[0]),missing:all.filter(([,n,svg])=>{const r=n?.getClientRects()[0];return r&&!svg&&r.bottom>0&&r.top<w.innerHeight*1.5}).map(x=>x[0])}`);
  const upTo = (n: number) => Array.from({ length: n }, (_, at) => at + 1);
  say('many cards board');
  world();
  await page.fresh({ placement: 'board', width: 1280, height: 600 });
  await page.openEntry();
  const tall = await heights(), focus = await page.guest<string>(`const n=d.querySelectorAll('${row}')[1];n.focus({preventScroll:true});return n.dataset.focusKey`);
  assert.equal(tall.length, 18, page.phase);
  assert.ok((await drawn()).maps.length < 9, `${page.phase}: the heights were taken before the maps arrived`);
  await page.shot('many-board-before');
  await page.drawn();
  const first = await drawn();
  assert.deepEqual([first.maps, first.missing], [upTo(12), []], `${page.phase}: three rows are in view or half a frame below`);
  assert.deepEqual(await heights(), tall, `${page.phase}: neither a map nor a chip that comes with it changes a card`);
  assert.deepEqual(await page.guest(`return [...d.querySelectorAll('${row}')].map((n,i)=>[i+1,n.querySelector('.ap-tp-person')]).filter(x=>x[1]).map(x=>[x[0],Math.round(x[1].getBoundingClientRect().top-x[1].closest('button').getBoundingClientRect().top)])`), upTo(9).map(n => [n, 139]), `${page.phase}: every chip stands on the edge of its picture`);
  assert.equal((await page.focused()).key, focus, `${page.phase}: focus stays`);
  await page.wheel(600, 400, 400); await sleep(500);
  const stood = await places();
  assert.ok(stood[0]! > 200, `${page.phase}: the page scrolled ${stood}`);
  await page.drawn();
  assert.deepEqual(await drawn(), { maps: upTo(18), missing: [] }, `${page.phase}: the rest came into view`);
  assert.deepEqual([await places(), await heights()], [stood, tall], `${page.phase}: nothing moves under the reader`);
  await page.shot('many-board-scrolled');
  const reads = await asked();
  assert.deepEqual([reads.length, new Set(reads).size], [18, 18], `${page.phase}: each was read once`);
  await page.evaluate(`qa.tick(${js(page.surface)})`); await page.guest(`w.scrollTo(0,0);return 1`); await sleep(300);
  assert.equal((await asked()).length, 18, `${page.phase}: a repaint and the way back read nothing`);
  await page.shot('many-board');
  // Beside an open plan only the first six have a picture, whatever was read before.
  await page.openPlan('speckit', 'Album 3'); await sleep(200);
  const small = await page.guest<boolean[]>(`return [...d.querySelectorAll('${row} .ap-tp-thumb')].map(n=>n.getClientRects().length>0)`);
  assert.deepEqual(small, upTo(18).map(n => n <= 6), page.phase);
  assert.ok(await page.guest(`return [...d.querySelectorAll('${row}')].every(n=>{const c=n.querySelector('.ap-tp-person')?.getBoundingClientRect(),b=n.getBoundingClientRect(),t=n.querySelector('.ap-tp-card-title').getBoundingClientRect(),m=n.querySelector('.ap-blocks').getBoundingClientRect();return !c||c.top>=b.top&&c.bottom<=b.bottom&&(c.bottom<=t.top+1||c.top>=m.bottom)})`), `${page.phase}: a chip covers no word`);
  await page.shot('many-beside');
  for (const at of [RAIL, NARROW]) {
    say(`many cards ${at.placement}`);
    world();
    await page.fresh(at); await page.openEntry();
    const before = await heights();
    await page.drawn(); await page.guest(`w.scrollTo(0,d.documentElement.scrollHeight);return 1`); await page.drawn();
    assert.deepEqual([(await drawn()).maps, (await asked()).length], [upTo(6), 6], `${page.phase}: in one column the others are short`);
    assert.deepEqual(await heights(), before, page.phase);
    await page.shot(`many-${at.placement}`);
    if (at !== RAIL) continue;
    // Made wider, the rail has two columns: the cards in view get their maps without a scroll.
    await page.guest(`w.scrollTo(0,0);return 1`);
    await page.browser.page.send('Emulation.setDeviceMetricsOverride', { width: 700, height: 844, deviceScaleFactor: 1, mobile: false });
    await page.evaluate(`frame('panel').style.width='700px'`);
    await page.wait(`w.innerWidth===700`, 'the rail is wider'); await page.drawn();
    const wide = await drawn();
    assert.ok(wide.maps.length > 6 && wide.maps.length < 18 && !wide.missing.length, `${page.phase}: ${JSON.stringify(wide)}`);
    await page.shot('many-rail-wide');
  }
  done('maps as cards come into view, once each, and nothing moves');
}
async function flow() {
  await beside();
  await many();
  for (const at of [RAIL, BOARD, NARROW]) {
    say(`flow ${at.placement}`);
    everything();
    await page.fresh(at);
    for (const path of ['/v1/beads/', '/v1/openspec/', '/v1/project-plans/']) assert.equal((await page.requests(path)).length, 0, `${page.phase}: nothing is read before the entry is chosen`);
    await page.openEntry();
    // Every plan is the same card in one grid: what asks for attention first, never grouped by tool, whose name is a small line.
    assert.deepEqual([(await page.texts(hook('tool-plans-cards'))).length, (await page.texts('.ap-tool-plans h3')).length], [1, 0], `${page.phase}: one grid without headings`);
    assert.deepEqual(await listedTools(), TOOLS_BY_NAME, page.phase);
    assert.equal(await page.guest(`return new Set([...d.querySelectorAll('[data-testid="tool-plans-cards"] [data-testid="tool-plans-row"]')].map(n=>w.getComputedStyle(n).font+w.getComputedStyle(n).padding+n.offsetWidth)).size`), 1, `${page.phase}: no tool's card looks different`);
    const tall = await page.guest<number[]>(`return [...d.querySelectorAll('[data-testid="tool-plans-cards"] [data-testid="tool-plans-row"]')].map(n=>n.offsetHeight)`);
    const reads = await page.drawn();
    // With nothing open the cards use all the room there is, and what a next plan begins with is the last of them.
    const [column, across, room, last] = await page.guest<[boolean, number, number, boolean]>(`const n=d.querySelector('[data-testid="tool-plans-cards"]');return [!!d.querySelector('.ap-tool-plans-column'),w.getComputedStyle(n).gridTemplateColumns.split(' ').length,n.clientWidth,!!n.lastElementChild.querySelector('[data-testid="tool-plans-new"] [data-testid="openspec-draft-propose"]')]`);
    assert.deepEqual([column, last], [false, true], `${page.phase}: one grid, the new card last`);
    assert.ok(room > page.width - 100 && across >= Math.floor(room / 340), `${page.phase}: ${across} columns over ${room} px`);
    const rows = await page.texts(hook('tool-plans-row'));
    for (const row of ['Offline mode 1/13 Needs you Beads', 'Phase 2: Accounts 0/3 GSD', 'Billing 1/4 Paused Oh My OpenAgent', 'add-export 4/9 OpenSpec', 'Share an album 2/6 Spec Kit', 'Search 1/3 Superpowers']) assert.ok(rows.includes(row), `${page.phase}: ${row} in ${JSON.stringify(rows)}`);
    assert.ok(rows.some(row => /^Sync Progress not tracked /.test(row)), `${page.phase}: no count is made up for a plan without one ${JSON.stringify(rows)}`);
    assert.equal(await page.guest(`return [...d.querySelectorAll('[data-testid="tool-plans-cards"] [data-testid="tool-plans-row"]')].filter(n=>n.querySelector(".ap-tp-count")&&!n.querySelector('.ap-blocks')).length`), 0, `${page.phase}: every counted plan has its bar`);
    assert.equal((await page.texts('[data-testid$="-refresh"]')).length, 1, `${page.phase}: one Refresh`);
    // The cards in view get their small maps after the list, one after another, and nothing moves when one arrives. In one column only the first six do.
    assert.deepEqual(await page.guest(`return [...d.querySelectorAll('[data-testid="tool-plans-cards"] [data-testid="tool-plans-row"]')].map(n=>n.offsetHeight)`), tall, `${page.phase}: a drawing moves nothing`);
    const maps = await page.guest<number>(`return d.querySelectorAll('.ap-tp-thumb svg').length`);
    assert.equal(maps, at === BOARD ? 8 : 6, `${page.phase}: ${maps} small maps`);
    assert.equal(await page.guest(`return [...d.querySelectorAll('.ap-tp-thumb[data-counted]')].filter(n=>n.getClientRects().length).length`), 0, `${page.phase}: every picture in view is a map`);
    await page.evaluate(`qa.tick(${js(page.surface)})`); await sleep(120);
    assert.equal(await page.reads(), reads, `${page.phase}: a repaint reads nothing`);

    // Finished plans are folded; the archive of OpenSpec is read when they are opened. They stand after a Refresh.
    assert.equal(await page.text(hook('tool-plans-fold-toggle')), 'Finished', page.phase);
    await page.click(hook('tool-plans-fold-toggle'), `!!d.querySelector(${js(page.planRow('openspec', '2027-01-10-tidy-settings'))})`);
    assert.equal(await page.present(page.planRow('speckit', 'Albums')), true, page.phase);
    await page.guest(`d.querySelector('[data-testid="tool-plans-refresh"]').focus();return 1`);
    const stood = await places();
    await page.press('Enter'); await refreshed();
    await page.wait(`[...d.querySelectorAll('[role="status"],[aria-live]')].some(n=>n.textContent.includes('Project plans read again'))`, 'the end of the read is spoken');
    assert.equal((await page.focused()).id, 'tool-plans-refresh', `${page.phase}: focus stays on Refresh`);
    assert.deepEqual(await places(), stood, `${page.phase}: nothing scrolls`);
    assert.equal(await page.guest(`return d.querySelector('[data-testid="tool-plans-fold"]').open`), true, `${page.phase}: the fold stays open`);

    // A plan of each kind, one at a time, and back to its row.
    for (const [tool, title, name] of [['beads', 'Offline mode', 'beads-epic-name'], ['openspec', 'add-export', 'openspec-change-name'], ['omo', 'Billing', 'tool-plan-name']] as const) {
      await page.openPlan(tool, title);
      assert.equal(await page.guest(`return d.querySelector(${js(hook(name))}).textContent`), title, page.phase);
      assert.equal(await page.guest(`return ['beads-epic-name','openspec-change-name','tool-plan-name'].filter(id=>d.querySelector('[data-testid="'+id+'"]')).length`), 1, `${page.phase}: one plan is open`);
      if (page.placement === 'board') assert.deepEqual(await page.guest(`return [...d.querySelectorAll('[data-testid="tool-plans-row"][aria-current="true"] .ap-tp-card-title')].map(n=>n.textContent)`), [title], page.phase);
      else { await toList(); assert.equal((await page.focused()).name.startsWith(title), true, `${page.phase}: focus is on the row it was opened from`); }
    }
    // A plan of files: Map with the prerequisites it names, List, a task with its words, Document.
    await page.openPlan('speckit', 'Share an album');
    await page.exists('.ap-map-card');
    assert.equal(await page.guest(`return d.querySelectorAll('.ap-map-card').length`), 6, page.phase);
    const edges = await page.guest<string[]>(`const names=Object.fromEntries([...d.querySelectorAll('.ap-map-card')].map(n=>[n.dataset.task,n.getAttribute('aria-label').split(' ')[0]]));return [...new Set([...d.querySelectorAll('.ap-map-edge')].map(e=>names[e.dataset.from]+'>'+names[e.dataset.to]))].sort()`);
    assert.deepEqual(edges, ['T002>T010', 'T010>T011', 'T011>T012', 'T011>T020'], `${page.phase}: an arrow only from a prerequisite the plan names, and none that others already say`);
    // The row under the map is as high as what it holds, and selecting a card changes neither it nor the map.
    const sizes = () => page.guest<number[]>(`const u=d.querySelector('.ap-map-under'),v=d.querySelector('.ap-map-viewport');return [u.getBoundingClientRect().height,v.getBoundingClientRect().height,v.clientWidth].map(Math.round)`);
    const still = await sizes();
    if (still[2]! >= 758) {
      assert.ok(still[0]! >= 150 && still[0]! <= 226, `${page.phase}: ${still[0]} px under the map`);
      await page.click('.ap-map-card', `!!d.querySelector('.ap-map-inspector:not([hidden])')`);
      assert.deepEqual(await sizes(), still, `${page.phase}: the details take a place that is there`);
      await page.press('Escape');
    }
    await page.view('list', 'tool-plan');
    const task = (id: string) => `${hook('tool-item')}[data-focus-key="${id}"]`;
    assert.match(await page.text(task('T012')) ?? '', /^T012 Show who can open the album Waits for T010, T011$/, page.phase);
    assert.match(await page.text(task('T010')) ?? '', /^T010 Write the link model in src\/links\.ts$/, `${page.phase}: a prerequisite that is done needs no words`);
    await page.click(task('T012'), `!!d.querySelector('[data-testid="tool-item-details"]')`);
    assert.match(await page.text(hook('tool-item-unresolved')) ?? '', /T099/, page.phase);
    await page.click(`${hook('tool-item-prerequisites')} button`, `d.querySelector(${js(task('T010'))}).getAttribute('aria-expanded')==='true'`);
    assert.equal((await page.focused()).key, 'T010', `${page.phase}: a link leads to the task`);
    // Refresh keeps the task, the place and the focus.
    const again = hook(page.placement === 'board' ? 'tool-plans-refresh' : 'tool-plan-refresh');
    await page.guest(`d.querySelector(${js(again)}).focus({preventScroll:true});return 1`);
    const before = await places();
    await page.press('Enter'); await page.wait(`!d.querySelector('${again}[aria-busy="true"]')`, 'the read is over');
    assert.deepEqual(await places(), before, `${page.phase}: nothing scrolls`);
    assert.equal(await page.guest(`return d.activeElement===d.querySelector(${js(again)})&&d.querySelector(${js(task('T010'))}).getAttribute('aria-expanded')==='true'`), true, `${page.phase}: focus and the open task stay`);
    await page.view('document', 'tool-plan');
    await page.exists(hook('tool-document-sheet'));
    assert.deepEqual(await page.texts('.ap-tp-page-name'), ['plan', 'spec', 'api', 'tasks 2/6'], `${page.phase}: a page for each document, the tasks last`);
    // A box is a picture of the file, not a control, and is said in words.
    assert.deepEqual(await page.guest(`const n=d.querySelector('[data-testid="tool-document-sheet"]');return [n.querySelectorAll('input').length,n.querySelectorAll('.ap-tick-line').length,n.querySelectorAll('.ap-tick-line[data-done="true"]').length,[...n.querySelectorAll('details')].map(x=>x.open)]`), [0, 6, 2, [false, true, true]], `${page.phase}: a finished section is folded`);
    assert.match(await page.guest<string>(`return d.querySelector('.ap-tick-line').textContent`), /^Done:/, page.phase);
    const documents = async () => (await page.requests(PROJECT_PLAN_ROUTES.document)).length, unread = await documents();
    await page.click(button('tool-document-mode-text'), `!!d.querySelector('[data-testid="document-text"]')`);
    assert.equal(await documents(), unread + 1, `${page.phase}: the text is read when it is asked for`);
    await page.exists(hook('doc-find-toggle'));
    await page.click(`${hook('tool-document-page')}[title="spec.md"]`, `(d.querySelector('[data-testid="document-text"]')?.textContent??'').includes('without an account')`);
    // The change the plan names.
    await page.about('tool-plan-corner');
    await page.click(hook('tool-plan-openspec-open'), `d.querySelector('[data-testid="openspec-change-name"]')?.textContent==='add-export'`);
    await toList();
    await page.openPlan('superpowers', 'Search');
    // Without prerequisites: the tasks in the order of the file, numbered, no arrow, and no word that claims one can begin.
    await page.exists('.ap-map-card');
    assert.deepEqual(await page.guest(`return [d.querySelectorAll('.ap-map-card').length,d.querySelectorAll('.ap-map-edge').length]`), [3, 0], page.phase);
    assert.doesNotMatch(await page.guest<string>(`return d.querySelector('[data-testid="tool-plan"]').innerText`), /\b(ready|started)\b/i, page.phase);
    // Under it the pages and the next task with its steps.
    assert.equal(await page.present(`.ap-map-under ${hook('tool-plan-strip')}`), true, page.phase);
    assert.deepEqual(await page.guest(`const n=d.querySelector('[data-testid="tool-next"]');return [n.querySelector('.ap-tp-next-h').textContent,n.querySelector('.ap-tp-next-title').textContent.includes('Answer a query'),n.querySelectorAll('.ap-tick-line').length,n.querySelectorAll('.ap-tick-line[data-done="true"]').length]`), ['Next', true, 3, 1], page.phase);
    await page.click(`.ap-map-under ${hook('tool-strip-page')}[title$="search.md"]`, `!!d.querySelector('[data-testid="tool-plan-document"]')`);
    await page.exists('[data-testid="document-text"],[data-testid="tool-document-sheet"]');
    await page.view('map', 'tool-plan');
    await toList();
    await page.openPlan('slim', 'Sync');
    await page.about('tool-plan-corner');
    assert.match(await page.text(hook('tool-plan-corner-about')) ?? '', /does not track progress/, page.phase);
    await page.press('Escape');
    assert.equal(await page.present(hook('tool-plan-counts')), false, `${page.phase}: no count is made up`);

    // Nothing is read by itself.
    const count = await page.drawn();
    for (let i = 0; i < 3; i++) { await page.evaluate(`qa.tick(${js(page.surface)})`); await sleep(80); }
    assert.equal(await page.reads(), count, `${page.phase}: no polling`);

    // Plan leads back from the open plan, and Project plans to that plan again, with focus on the switch both ways.
    const kept = await page.text('.ap-tp-head .ap-plan-title'), onSwitch = (half: string) => page.guest<boolean>(`return d.activeElement===d.querySelector(${js(half)})`);
    assert.equal(await page.present(`${hook('tool-plans-back')},${hook('surface-panel-back')}`), false, `${page.phase}: no second way back beside the switch`);
    await page.leave();
    assert.equal(await onSwitch(page.half('plan')), true, `${page.phase}: focus stays on the switch`);
    await page.click(page.half('tool-plans'), `d.querySelector('.ap-tp-head .ap-plan-title')?.textContent===${js(kept)}`);
    assert.equal(await onSwitch(page.half('tool-plans')), true, `${page.phase}: and does so when the plan that was left is back`);
    // On the rail Escape is the same way back, to the control the panel was opened with.
    if (at.placement === 'rail') { await page.press('Escape'); await page.gone('.ap-tp-head'); assert.equal(await onSwitch(page.half('plan')), true, page.phase); }
    else await page.leave();
    done('one list, one plan open, Map, List, Document, Refresh, and the switch there and back');
  }

  for (const at of [RAIL, BOARD]) {
    say(`flow failures ${at.placement}`);
    everything();
    state.answer = path => path.startsWith('/v1/beads/') ? { status: 503, body: '{"error":"unavailable"}' } : null;
    await page.fresh(at); await page.openEntry();
    assert.match(await page.text(hook('beads-problem')) ?? '', /Beads/, `${page.phase}: the failure is said, and whose it is`);
    assert.deepEqual(await listedTools(), TOOLS_BY_NAME.filter(tool => tool !== 'beads'), `${page.phase}: the others stay`);
    await page.drawn();
    // Now the plan files fail: what was read of them stays, and Beads is back.
    state.answer = path => path.startsWith('/v1/project-plans/') ? { status: 503, body: '{"error":"unavailable"}' } : null;
    await page.click(hook('tool-plans-refresh')); await refreshed();
    await page.exists(page.planRow('beads', 'Offline mode'));
    assert.equal(await page.present(page.planRow('omo', 'Billing')), true, `${page.phase}: the last reading stays`);
    assert.equal((await page.texts(hook('tool-plans-failed'))).length, 1, `${page.phase}: said once for the tools that are read together`);
    done('a tool that fails empties no other');

    // One slow tool holds nobody up.
    say(`flow slow tool ${at.placement}`);
    everything();
    await page.fresh(at);
    await page.evaluate(`qa.holds.push({tag:'slow',kind:'service',path:'/v1/openspec/changes'})`);
    await page.chooseEntry();
    await page.exists(page.planRow('beads', 'Offline mode')); await page.exists(page.planRow('superpowers', 'Search'));
    assert.equal(await page.present(page.planRow('openspec', 'add-export')), false, page.phase);
    await page.evaluate(`qa.release('slow')`);
    await page.exists(page.planRow('openspec', 'add-export'));
    done('what was read is shown while the rest is read');

    say(`flow one tool ${at.placement}`);
    everything(); state.uses = { superpowers: [PROJECT] }; state.files = filePlansWorld(samplePlans().filter(plan => plan.id.tool === 'superpowers'));
    await page.fresh(at); await page.openEntry();
    // One unfinished plan: it is shown at once, with the way back to all of them.
    await page.wait(`d.querySelector('[data-testid="tool-plan-name"]')?.textContent==='Search'`, 'the only unfinished plan is open');
    if (at.placement === 'rail') { await toList(); assert.equal((await page.focused()).name.startsWith('Search'), true, page.phase); await sleep(200); assert.equal(await page.present(hook('tool-plan-name')), false, `${page.phase}: it is not opened again`); }
    assert.deepEqual([await page.present('.ap-tp-card-tool'), await page.present('.ap-tool-plans h3.ap-pgroup-h')], [false, false], `${page.phase}: the only tool is not named on its cards`);
    await page.about('tool-plans-corner'); assert.match(await page.text(hook('tool-plans-corner-about')) ?? '', /Superpowers/, `${page.phase}: but behind the ⓘ`); await page.press('Escape');
    assert.deepEqual([(await page.requests('/v1/beads/')).length, (await page.requests('/v1/openspec/')).length], [0, 0], `${page.phase}: a tool that is not used here is not read`);
    done('the only plan opens at once, no tool words, no other read');
  }

  say('flow registered repository');
  everything();
  await page.fresh(BOARD); await page.openEntry();
  await page.pick(hook('tool-plans-scope'), 'shared-specs');
  await page.gone(page.planRow('beads', 'Offline mode')); await refreshed();
  assert.deepEqual((await page.requests('/v1/openspec/changes')).map(q => JSON.parse(q.body).store ?? null), [null, 'shared-specs'], `${page.phase}: read once each`);
  await page.exists(page.planRow('openspec', 'add-export'));
  assert.deepEqual(await listedTools(), ['openspec'], `${page.phase}: a repository holds OpenSpec's changes alone`);
  assert.equal(await page.present(hook('openspec-failed')), false, page.phase);
  await page.exists(page.planRow('openspec', 'add-export')); await sleep(100); await page.shot('registered-repository');
  await page.pick(hook('tool-plans-scope'), 'Alpha'); await page.exists(page.planRow('beads', 'Offline mode'));
  done('chosen and left');

  say('flow late replies');
  everything();
  await page.fresh(RAIL); await page.openEntry(); await page.openPlan('omo', 'Billing');
  await page.evaluate(`qa.holds.push({tag:'late',kind:'service',path:${js(PROJECT_PLAN_ROUTES.plan)}})`);
  await page.click(hook('tool-plan-refresh'), `!!d.querySelector('[data-testid="tool-plan-refresh"][aria-busy="true"]')`);
  await page.evaluate(`qa.ready('panel',{directory:${js(TREE)}})`);
  await page.exists(hook('tool-plans-list'));
  assert.ok(await page.evaluate<number>(`qa.release('late')`) >= 1);
  await sleep(200);
  assert.equal(await page.present(hook('tool-plan-name')), false, 'a reply for the folder that was left paints nothing');
  await page.evaluate(`qa.context('session-other')`);
  await page.gone(hook('tool-plans-list'));
  done('folder and session changes');
}

/** Exactly one append for each press, its answers, and focus that stays. */
async function draft() {
  const sent = () => page.evaluate<{ text: string; mode: string }[]>('window.__drafts');
  const host = (answer: 'added' | 'refused') => page.evaluate(`(()=>{window.__drafts??=[];qa.answer=(s,m,to)=>{if(m.type!=='compose')return false;window.__drafts.push({text:m.payload.text,mode:m.payload.mode});${answer === 'added' ? 'to.result()' : 'to.reject()'};return true};return true})()`);
  for (const at of [{ placement: 'rail', width: 320, dark: true }, { placement: 'board', width: 1280, locale: 'ru' }, { placement: 'board-narrow', width: 390, coarse: true, locale: 'zh-CN' }] as Case[]) {
    const locale = at.locale ?? 'en';
    say(`draft ${at.placement} ${locale}`);
    everything();
    await page.fresh(at); await page.openEntry(); await page.openPlan('speckit', 'Share an album'); await host('added');
    await page.drawn();
    const reads = (await page.requests('/v1/project-plans/')).length;
    await page.guest(`d.querySelector(${js(button('tool-plan-draft-prompt'))}).focus();return 1`); await page.press('Enter');
    await page.wait(`d.querySelector('[data-testid="tool-plan-draft-notice"]')?.textContent.length>0`, 'the result is shown');
    assert.deepEqual(await sent(), [{ text: psay('draftPlanText', locale, { path: 'specs/002-share' }), mode: 'append' }], page.phase);
    assert.equal((await page.focused()).id, 'tool-plan-draft-prompt', `${page.phase}: focus stays on the button`);
    // The next task, from the card under the map; then one task, on the Map and in List.
    if (await page.present(button('tool-next-draft-1-prompt'))) {
      await page.click(button('tool-next-draft-1-prompt'), `d.querySelector('[data-testid="tool-next-draft-1-notice"]')?.textContent.length>0`);
      assert.deepEqual((await sent()).at(-1), { text: psay('draftTaskText', locale, { path: 'specs/002-share', id: 'T010' }), mode: 'append' }, page.phase);
    }
    const before = (await sent()).length;
    await page.guest(`[...d.querySelectorAll('.ap-map-card')].find(n=>n.getAttribute('aria-label').startsWith('T011')).click();return 1`);
    await page.click(button('tool-item-draft-prompt'), `d.querySelector('[data-testid="tool-item-draft-notice"]')?.textContent.length>0`);
    assert.deepEqual((await sent()).at(-1), { text: psay('draftTaskText', locale, { path: 'specs/002-share', id: 'T011' }), mode: 'append' }, page.phase);
    await page.view('list', 'tool-plan'); await host('refused');
    await page.click(button('tool-item-draft-prompt'), `!!d.querySelector('[data-testid="tool-item-draft-text"]')`);
    assert.equal(await page.guest(`return d.querySelector('[data-testid="tool-item-draft-text"]').value`), psay('draftTaskText', locale, { path: 'specs/002-share', id: 'T011' }), `${page.phase}: the same text to copy`);
    assert.equal((await sent()).length, before + 2, `${page.phase}: nothing is tried again by itself`);
    await page.guest(`d.querySelector('[data-testid="tool-item"][data-focus-key="T011"]').scrollIntoView({block:'start'});return 1`); await sleep(150); await page.shot(`draft-${at.placement}-${locale}`);
    // A task that is done has none.
    await page.guest(`const f=d.querySelector('[data-testid^="tool-group-"] details');if(f)f.open=true;return 1`); await sleep(80);
    await page.click(`${hook('tool-item')}[data-focus-key="T001"]`, `d.querySelector('[data-testid="tool-item"][data-focus-key="T001"]')?.getAttribute('aria-expanded')==='true'`);
    assert.equal(await page.present(hook('tool-item-draft')), false, page.phase);
    assert.equal((await page.requests('/v1/project-plans/')).length, reads, `${page.phase}: a draft reads nothing`);
    done('one append for each press');
  }
  say('draft, names a draft cannot carry');
  everything();
  state.files = filePlansWorld([filePlanOf('omo', '.omo/plans/two words.md', 'Two words', [item('1', 'One')]), filePlanOf('omo', '.omo/plans/plain.md', 'Plain', [item(null, 'A task without an id')])]);
  await page.fresh(RAIL); await page.openEntry(); await page.openPlan('omo', 'Two words');
  assert.equal(await page.text(hook('tool-plan-draft-none')), psay('noDraftPath', 'en'), page.phase);
  assert.equal(await page.present(button('tool-plan-draft-prompt')), false, page.phase);
  await toList(); await page.openPlan('omo', 'Plain'); await page.view('list', 'tool-plan'); await page.click(hook('tool-item'), `!!d.querySelector('[data-testid="tool-item-draft-none"]')`);
  assert.equal(await page.present(button('tool-plan-draft-prompt')), true, page.phase);
  done('says why there is none');
}

/** Planning tools: Automatic, Always show and Hide, as a person uses them. */
async function setting() {
  const TOOLS = '/v1/planning-tools', OPEN = '[role="menu"]:not([hidden])', menu = `!!d.querySelector('${OPEN}')`;
  const row = (id: string) => `${OPEN} [data-menu-id="${id}"]`, inMenu = (id: string) => `!!d.querySelector('${row(id)}')`;
  const closeMenu = async () => { for (let i = 0; i < 4 && await page.present(OPEN); i++) { await page.press('Escape'); await sleep(60); } await page.gone(OPEN); };
  for (const at of [RAIL, BOARD, NARROW]) {
    const rail = at.placement === 'rail', trigger = hook('more-trigger'), entry = hook('more-tool-plans');
    /** Whether the board's switch, or the rail's closed menu, offers the entry. */
    const offered = async () => {
      if (!rail) return page.present(page.half('tool-plans'));
      await page.click(trigger, menu);
      const found = await page.present(`${OPEN} ${entry}`);
      await closeMenu();
      return found;
    };
    const until = async (expected: boolean, what: string) => { for (let i = 0; i < 40; i++) { if (await offered() === expected) return; await sleep(100); } assert.fail(`${page.phase}: ${what}`); };
    const settings = async () => {
      if (rail) { await page.click(trigger, inMenu('settings')); await page.click(row('settings'), inMenu('planning-tools')); }
      else await page.click(hook('settings-trigger'), inMenu('planning-tools'));
      await page.click(row('planning-tools'), inMenu('planning-beads'));
    };
    const saved = async (tool: string, value: string) => { for (let i = 0; !await page.evaluate(`[...qa.maps.values()].some(m=>m.get('planning-tool-${tool}.v1')?.choice===${js(value)})`); i++) { assert.ok(i < 60, `${page.phase}: ${tool} ${value} is saved`); await sleep(50); } await sleep(50); };
    const choose = async (tool: PlanningTool, value: string) => { await settings(); await page.click(row(`planning-${tool}`), inMenu(`planning-${tool}-${value}`)); await page.click(row(`planning-${tool}-${value}`)); await saved(tool, value); await closeMenu(); };

    say(`setting ${at.placement}`);
    everything(); state.uses = { beads: [PROJECT] };
    await page.fresh(at);
    await until(true, 'a tool the project uses offers the entry');
    // The page holds the rail and the board, which ask each for itself: the session's folder, and every listed one.
    const folders = rail ? [PROJECT] : [PROJECT, TREE], asked = async () => (await page.requests(TOOLS)).map(q => JSON.parse(q.body)).filter(q => q.directories.length === folders.length);
    assert.deepEqual(await asked(), [{ directories: folders, tools: [...PLANNING_TOOLS] }], `${page.phase}: one look, at the listed folders only`);
    for (let i = 0; i < 3; i++) { await page.evaluate(`qa.tick(${js(page.surface)})`); await sleep(60); }
    assert.equal((await asked()).length, 1, `${page.phase}: an ordinary refresh does not look again`);

    await settings();
    const rows = await page.guest<string[][]>(`return ${js(TOOLS_BY_NAME)}.map(tool=>d.querySelector('${OPEN} [data-menu-id="planning-'+tool+'"]')).sort((a,b)=>a.compareDocumentPosition(b)&4?-1:1).map(n=>n.innerText.split('\\n').map(x=>x.trim()).filter(Boolean))`);
    assert.deepEqual(rows.map(texts => texts[0]), names(TOOLS_BY_NAME), `${page.phase}: one row for each tool, by name`);
    assert.ok(rows.every(texts => texts.join(' ').includes('Automatic')), `${page.phase}: each says its choice ${JSON.stringify(rows)}`);
    assert.equal(await page.guest(`const m=d.querySelector('${OPEN}').getBoundingClientRect();return m.left>=0&&m.right<=w.innerWidth+1&&m.top>=0`), true, `${page.phase}: the menu fits`);
    await sleep(120); await page.shot(`setting-${at.placement}`);
    await page.click(row('planning-gsd'), inMenu('planning-gsd-hide'));
    assert.deepEqual(await page.guest(`return [...d.querySelectorAll('${OPEN} [role="menuitemradio"]')].map(n=>[n.getAttribute('aria-label'),n.getAttribute('aria-checked')])`), [['Automatic: GSD', 'true'], ['Always show: GSD', 'false'], ['Hide: GSD', 'false']], page.phase);
    await closeMenu();
    await choose('beads', 'hide'); await until(false, 'Hide takes the entry away when nothing else is used');
    await choose('gsd', 'show'); await until(true, 'Always show offers a tool nobody uses');
    await page.openEntry();
    if (rail && !await page.present(hook('tool-plans-list'))) await toList();
    assert.deepEqual(await listedTools(), ['gsd'], `${page.phase}: only what is offered is listed`);
    // Hidden while the list is open, the entry stays until the list is left; then focus is not lost.
    await choose('gsd', 'hide');
    assert.equal(await page.present(hook('tool-plans-list')), true, `${page.phase}: the open list stays`);
    await page.leave();
    if (!rail) assert.equal((await page.focused()).id, 'plan-list-heading', `${page.phase}: focus is on the list's heading, since the switch has gone`);
    await until(false, 'left, nothing is offered');
    done('automatic, always show and hide');
  }

  // A service without plan files is asked about OpenSpec and Beads only, and one that cannot say hides nothing.
  say('setting, older services');
  everything(); state.health = { beadsIssues: 1, openspecChanges: 1, planningTools: 1 };
  await page.fresh(RAIL); await page.openEntry();
  assert.deepEqual([...new Set((await page.requests(TOOLS)).map(q => JSON.parse(q.body).tools.join()))], ['openspec,beads'], page.phase);
  assert.deepEqual(await listedTools(), ['beads', 'openspec'], page.phase);
  assert.equal((await page.requests('/v1/project-plans/')).length, 0, page.phase);
  everything(); state.uses = {}; state.health = { beadsIssues: 1 };
  await page.fresh(RAIL); await page.openEntry();
  assert.equal((await page.requests(TOOLS)).length, 0, page.phase);
  assert.equal(await page.present(page.planRow('beads', 'Offline mode')), true, page.phase);
  done('older services are asked only what they know');

  for (const [locale, dark] of [['ru', false], ['zh-CN', true], ['en', true]] as const) {
    say(`setting in ${locale}`);
    everything();
    await page.fresh({ placement: 'rail', width: 280, coarse: true, locale, dark });
    await page.click(hook('more-trigger'), inMenu('settings')); await page.click(row('settings'), inMenu('planning-tools'));
    const fits = `const m=d.querySelector('${OPEN}'),r=m.getBoundingClientRect();return r.left>=0&&r.right<=w.innerWidth+1&&m.scrollWidth<=m.clientWidth+1`;
    await page.click(row('planning-tools'), inMenu('planning-omo')); assert.equal(await page.guest(fits), true, `${page.phase}: the tools fit 280 px`);
    // A name breaks between words only.
    assert.deepEqual(await page.guest(`return [...d.querySelectorAll('${OPEN} [data-menu-id^="planning-"] .ap-more-label')].filter(n=>{const r=d.createRange();r.selectNodeContents(n);return new Set([...r.getClientRects()].map(x=>Math.round(x.top))).size>n.textContent.trim().split(' ').length}).map(n=>n.textContent)`), [], page.phase);
    await sleep(150); await page.shot(`setting-rail-280-${locale}-${dark ? 'dark' : 'light'}`);
    await page.click(row('planning-omo'), inMenu('planning-omo-hide')); assert.equal(await page.guest(fits), true, `${page.phase}: the choices fit 280 px`);
  }
  done('fits 280 px in three languages');
}

const ROOT = '.ap-tool-plans, .ap-tool-plans *';
/** Nothing leaves the frame and nothing is cut without an ellipsis. */
const fits = () => page.guest<string[]>(`const out=[],vw=w.innerWidth;if(d.documentElement.scrollWidth>vw+1)out.push('the page scrolls sideways '+d.documentElement.scrollWidth+'>'+vw);
  for(const n of d.querySelectorAll(${js(ROOT)})){if(n.closest('.ap-map-viewport,.ap-tp-page-row,.ap-tp-page-rail')||n.closest('.ap-sr')||n.closest('[data-testid="document-text"]'))continue;const r=n.getBoundingClientRect(),cs=w.getComputedStyle(n);if(r.width<=1||r.height<=1||cs.visibility==='hidden')continue;const id=String(n.dataset.testid||n.className||n.tagName).slice(0,48);
    if(r.right>vw+1||r.left<-1)out.push(id+' outside '+Math.round(r.left)+'..'+Math.round(r.right));
    if(/(hidden|clip)/.test(cs.overflowX)&&n.clientWidth>0&&n.scrollWidth>n.clientWidth+1&&cs.textOverflow!=='ellipsis')out.push(id+' cut '+n.scrollWidth+'>'+n.clientWidth)}return out`);
const cardsFit = () => page.guest<string[]>(`const z=n=>n.getBoundingClientRect();return [...d.querySelectorAll('.ap-map-card')].flatMap(n=>[...n.querySelectorAll('*')].filter(p=>z(p).width>1&&(z(p).right>z(n).right+1||z(p).bottom>z(n).bottom+1)).map(p=>p.className+' in '+n.getAttribute('aria-label').slice(0,40)))`);
const shortened = () => page.guest<string[]>(`return [...d.querySelectorAll('.ap-map-card-word')].filter(n=>n.scrollWidth>n.clientWidth).map(n=>n.textContent)`);
const small = () => page.guest<string[]>(`return [...d.querySelectorAll('.ap-tool-plans :is(button,summary)')].filter(n=>n.getClientRects().length&&!n.closest('.ap-map-viewport')&&!n.closest('.ap-info')).map(n=>[n.closest('[data-testid]')?.dataset.testid+':'+n.textContent.trim().slice(0,20),n.getBoundingClientRect().height]).filter(([,h])=>h<43.5).map(x=>x.join(' '))`);

const LONG = 'Rebuild-the-very-long-synchronisation-pipeline-identifier-without-any-break and then check that it still holds together on a narrow screen';
const longPlans = () => [...samplePlans(), ...deepworkPlans()].map(plan => plan.title !== 'Share an album' ? plan : { ...plan, title: `Share an album ${LONG}`, items: plan.items.map(at => at.label === 'T012' ? { ...at, title: LONG } : at) });
async function fit() {
  const literals = [...names(PLANNING_TOOLS), LONG, ...[...samplePlans(), ...deepworkPlans()].flatMap(plan => [plan.title, ...Object.values(plan.pass ?? {}).map(at => at ?? ''), plan.id.path, plan.goal ?? '', plan.dependsOn ?? '', ...plan.groups, ...plan.sessions, ...plan.items.flatMap(at => [at.title, at.label ?? '', at.waitText ?? '', at.story ?? '', ...at.steps.map(s => s.text), ...at.details.flatMap(d => [d.name, d.text])]), ...plan.documents.map(at => at.path)]),
    ...releaseRows().flatMap(at => [at.title, at.id]), 'add-export', 'trim-notes', 'shared-specs', 'Alpha', 'robin', 'sam'].filter(Boolean).sort((a, b) => b.length - a.length);
  const cases: Case[] = [{ placement: 'rail', width: 280 }, { placement: 'rail', width: 360, coarse: true }, { placement: 'board-narrow', width: 320, coarse: true }, { placement: 'board', width: 1280 }];
  for (const at of cases) for (const locale of ['en', 'ru', 'zh-CN'] as Locale[]) {
    say(`fit ${at.placement} ${at.width} ${locale}`);
    everything(); state.files = filePlansWorld(longPlans());
    await page.fresh({ ...at, locale }); await page.openEntry();
    const check = async (what: string, wording = true) => {
      await sleep(120);
      assert.deepEqual(await fits(), [], `${page.phase}: ${what} fits`);
      if (at.coarse) assert.deepEqual(await small(), [], `${page.phase}: ${what} can be pressed by a finger`);
      if (!wording) return;
      const words = await page.guest<string>(`return [...d.querySelectorAll('.ap-tool-plans')].map(n=>n.innerText+' '+[...n.querySelectorAll('[aria-label]')].map(x=>x.getAttribute('aria-label')).join(' ')).join(' ')`);
      assert.deepEqual(internalCopy(words, literals), [], `${page.phase}: plain words in ${what}`);
      if (locale !== 'en') for (const key of ['waitsFor', 'about', 'refresh', 'finished', 'wordCurrent'] as const) assert.ok(!words.includes(psay(key, 'en', { list: '' }).trim()), `${page.phase}: ${what} is translated (${key})`);
    };
    await check('the list');
    await page.click(hook('tool-plans-fold-toggle'), `d.querySelector('[data-testid="tool-plans-fold"]').open`);
    await refreshed(); await check('the list with its fold open');
    await page.about('tool-plans-corner'); await check('what the list says about itself'); await page.press('Escape');
    await page.openPlan('speckit', 'Share an album'); await page.exists('.ap-map-card'); await check('Map');
    // The views keep their places, whichever is open. The chosen one is bold and a little wider.
    const places = () => page.guest<number[]>(`return ['map','list','document'].flatMap(v=>{const r=d.querySelector('[data-testid="plan-view-'+v+'"]').getBoundingClientRect();return [r.left,r.width]})`), tabs = await places();
    const keeps = async (what: string) => { const now = await places(); assert.ok(now.every((x, i) => Math.abs(x - tabs[i]!) <= 6), `${page.phase}: the views keep their places in ${what}: ${tabs} / ${now}`); };
    assert.deepEqual(await cardsFit(), [], `${page.phase}: the words of a card stay in it`);
    await page.guest(`[...d.querySelectorAll('.ap-map-card')].find(n=>n.getAttribute('aria-label').startsWith('T012')).click();return 1`);
    await page.exists(hook('map-inspector')); await check('Map with details');
    await page.view('list', 'tool-plan'); await page.exists(hook('tool-item-details')); await check('List'); await keeps('List');
    await page.about('tool-plan-corner'); await check('what the plan says about itself'); await page.press('Escape');
    await page.view('document', 'tool-plan'); await page.exists(hook('tool-document-sheet')); await check('Document'); await keeps('Document');
    await page.click(button('tool-document-mode-text'), `!!d.querySelector('[data-testid="document-text"]')`); await check('Document as text', false);
    for (const [tool, title] of [['gsd', 'Phase 2: Accounts'], ['slim', 'Sync'], ['superpowers', 'Search']] as const) { await toList(); await page.openPlan(tool, title); await check(title); assert.deepEqual(await shortened(), [], `${page.phase}: the words of the cards of ${title}`); }
    // The one line of a card is there to be read: nothing in it is shortened, in any language.
    for (const [tool, title] of [['beads', 'Offline mode'], ['openspec', 'add-export'], ['openspec', 'trim-notes'], ['omo', 'Billing']] as const) { await toList(); await page.openPlan(tool, title); await page.exists('.ap-map-card'); await sleep(120); assert.deepEqual(await shortened(), [], `${page.phase}: the words of the cards of ${title}`); }
    // A Deepwork run: its lanes with what the file says of the pass, and the same where it names no lane.
    for (const title of ['Photo albums', 'Reading list', 'Calendar', 'Kept drafts']) {
      await toList(); await page.openPlan('slim', title); await page.exists(title === 'Kept drafts' ? hook('tool-plan-pass') : '.ap-map-card'); await check(title); if (at.placement === 'board-narrow') await page.shot(`narrow-${locale}-${title.toLowerCase().replace(' ', '-')}`);
      const shown = await page.texts(hook('tool-next-open')), { pass } = deepworkPlans().find(plan => plan.title === title)!;
      assert.deepEqual(shown, title === 'Reading list' ? [pass!.next] : [pass!.name, pass!.next].filter(Boolean), `${page.phase}: ${title}`);
      if (title === 'Kept drafts') {
        await page.view('map', 'tool-plan'); await check(`${title} on the map`);
        assert.deepEqual(await page.texts(hook('tool-plan-no-items')), [psay('noLanes', locale)], page.phase);
        await page.guest(`d.querySelector('[data-testid="tool-next-open"]').focus();return 1`); await page.press('Enter'); await page.exists(hook('tool-document-body'));
        await page.about('tool-plan-corner'); await check(`what ${title} says about itself`); await page.press('Escape');
        continue;
      }
      assert.deepEqual(await shortened(), [], `${page.phase}: the words of the cards of ${title}`); assert.deepEqual(await cardsFit(), [], `${page.phase}: ${title}: the words of a card stay in it`);
      assert.deepEqual(await page.guest(`return ['.ap-map-edge','.ap-map-card-number','[data-testid^="tool-next-draft"]'].map(s=>d.querySelectorAll(s).length)`), [0, 0, 0], `${page.phase}: ${title} has no arrow, number or draft`);
    }
    done('every view, long names, plain words');
  }
  for (const at of [RAIL, BOARD]) {
    say(`fit forced colours ${at.placement}`);
    everything(); state.files = filePlansWorld([...samplePlans(), ...deepworkPlans()]);
    await page.media({ 'forced-colors': 'active', 'prefers-reduced-motion': 'reduce' });
    try {
      await page.fresh(at); await page.openEntry();
      await page.guest(`d.querySelector('[data-testid="tool-plans-row"]').focus();return 1`); await page.press('Tab');
      const ring = await page.guest<{ id: string; style: string }>(`const n=d.activeElement;return {id:n.dataset.testid,style:w.getComputedStyle(n).outlineStyle}`);
      assert.ok(ring.id === 'tool-plans-row' && ring.style !== 'none', `${page.phase}: focus is visible ${JSON.stringify(ring)}`);
      await page.openPlan('omo', 'Billing'); await page.exists('.ap-map-card');
      const look = await page.guest<{ border: number; running: number; current: string | null }>(`const c=d.querySelector('[data-testid="tool-plans-row"][aria-current="true"]');return {border:parseFloat(w.getComputedStyle(d.querySelector('.ap-map-card')).borderTopWidth),running:d.getAnimations().filter(a=>a.playState==='running').length,current:c&&w.getComputedStyle(c).outlineStyle}`);
      assert.ok(look.border >= 1, `${page.phase}: a card has an edge`);
      assert.equal(look.running, 0, `${page.phase}: nothing moves`);
      if (page.placement === 'board') assert.notEqual(look.current, 'none', `${page.phase}: the open plan is marked without colour`);
      await toList(); await page.openPlan('slim', 'Photo albums'); await page.exists(hook('tool-next-open'));
      await page.guest(`d.querySelector('[data-testid="tool-plan-refresh"],[data-testid="tool-plans-refresh"]').focus();d.querySelector('[data-testid="tool-next-open"]').focus();return 1`); await page.press('Tab');
      const step = await page.guest<{ id: string; style: string; edge: number }>(`const n=d.activeElement;return {id:n.dataset.testid,style:w.getComputedStyle(n).outlineStyle,edge:parseFloat(w.getComputedStyle(d.querySelector('[data-testid="tool-next"]')).borderTopWidth)}`);
      assert.ok(step.id === 'tool-next-open' && step.style !== 'none' && step.edge >= 1, `${page.phase}: the next step ${JSON.stringify(step)}`);
      await page.shot(`forced-${at.placement}-albums`);
      done('forced colours, reduced motion');
    } finally { await page.media({ 'forced-colors': 'none', 'prefers-reduced-motion': 'no-preference' }); }
  }
}

/** Every map opens whole where its cards can still be read, and otherwise on a part of it to read, with as few cards cut by an edge as can be. */
async function opening() {
  const long = filePlanOf('speckit', 'specs/003-print', 'Print an album', Array.from({ length: 24 }, (_, n) => item(`T${String(n + 1).padStart(3, '0')}`, ['Lay out a page', 'Place the pictures', 'Write the captions', 'Check the margins'][n % 4]!, { state: n < 6 ? 'done' : 'open', waits: n > 3 ? [`T${String(n - 3).padStart(3, '0')}`] : [] })), { documents: ['specs/003-print/tasks.md'] });
  const plain = filePlanOf('superpowers', 'docs/superpowers/plans/2027-05-01-help.md', 'Help pages', Array.from({ length: 14 }, (_, n) => item(`${n + 1}`, ['Write the page', 'Take the pictures', 'Link it from the app'][n % 3]!, { state: n < 5 ? 'done' : 'open' })), { documents: ['docs/superpowers/plans/2027-05-01-help.md'] });
  const cases: (Case & { height: number })[] = [{ placement: 'board', width: 1440, height: 944 }, { placement: 'board', width: 1280, height: 900 }, { placement: 'board', width: 900, height: 900 }, { placement: 'rail', width: 430, height: 944 }, { placement: 'rail', width: 640, height: 944 }];
  const seen: Record<string, unknown>[] = [];
  for (const dark of [false, true]) for (const at of cases) {
    const name = `${at.placement}-${at.width}-${dark ? 'dark' : 'light'}`;
    say(`opening ${name}`);
    everything();
    state.world = beadsWorld([...releaseRows(), ...fortyRows()], { custom: RELEASE_CUSTOM }); state.files = filePlansWorld([...samplePlans(), long, plain, ...deepworkPlans()], { texts: SAMPLE_TEXTS });
    await page.fresh({ ...at, dark }); await page.openEntry();
    for (const [tool, title] of [['beads', 'Offline mode'], ['beads', 'Import from other apps'], ['openspec', 'add-export'], ['speckit', 'Share an album'], ['speckit', 'Print an album'], ['omo', 'Billing'], ['gsd', 'Phase 2: Accounts'], ['slim', 'Sync'], ['superpowers', 'Search'], ['superpowers', 'Help pages'], ['slim', 'Photo albums'], ['slim', 'Reading list'], ['slim', 'Calendar']] as const) {
      await page.openPlan(tool, title); await page.exists('.ap-map-card'); await sleep(250);
      const map = await page.guest<{ cards: number; whole: number; cut: string[]; zoom: number; compact: boolean; frame: string }>(`const box=d.querySelector('.ap-map-viewport').getBoundingClientRect(),cards=[...d.querySelectorAll('.ap-map-card')].map(n=>[n,n.getBoundingClientRect()]);
        const part=r=>Math.max(0,Math.min(r.right,box.right)-Math.max(r.left,box.left))*Math.max(0,Math.min(r.bottom,box.bottom)-Math.max(r.top,box.top))/(r.width*r.height);
        return {cards:cards.length,whole:cards.filter(([,r])=>part(r)>.98).length,cut:cards.filter(([,r])=>part(r)>.12&&part(r)<.88).map(([n])=>n.getAttribute('aria-label').slice(0,40)),zoom:Math.round(new DOMMatrix(w.getComputedStyle(d.querySelector('.ap-map-world')).transform).a*100)/100,compact:'compact' in d.querySelector('.ap-map').dataset,frame:Math.round(box.width)+'x'+Math.round(box.height)}`);
      seen.push({ name, title, ...map });
      assert.ok(map.whole === map.cards ? map.zoom >= (map.compact ? .75 : .8) : map.zoom >= .85, `${page.phase}: ${title} can be read ${JSON.stringify(map)}`);
      if (map.cards <= 3) assert.equal(map.whole, map.cards, `${page.phase}: ${title} opens whole ${JSON.stringify(map)}`);
      // Two columns and a half in a narrow rail, or steps whose cards stand out of line: then some are cut whatever the place.
      assert.ok(map.cut.length * 2 <= map.whole, `${page.phase}: ${title} opens on whole cards ${JSON.stringify(map)}`);
      if (at.width === 1440) assert.deepEqual(map.cut, [], `${page.phase}: ${title} opens without half cards ${JSON.stringify(map)}`);
      await page.shot(`${name}-${tool}-${title.toLowerCase().replaceAll(/[^a-z]+/g, '-')}`);
      await toList();
    }
    // Without a lane there is no map to open on: the pass and the next step stand above the file.
    await page.openPlan('slim', 'Kept drafts'); await page.exists(hook('document-text')); await sleep(250);
    const order = await page.guest<number[]>(`const r=id=>d.querySelector('[data-testid="'+id+'"]').getBoundingClientRect();return [r('tool-plan-pass').bottom,r('document-view').top].map(Math.round)`);
    assert.ok(order[1]! - order[0]! >= 12, `${page.phase}: a gap between the cards and the sheet ${order}`);
    await page.shot(`${name}-slim-kept-drafts`);
    await page.view('map', 'tool-plan'); await page.exists(hook('tool-plan-no-items')); await page.shot(`${name}-slim-kept-drafts-map`);
    await toList();
  }
  writeFileSync(join(artifacts, 'opening.json'), `${JSON.stringify(seen, null, 2)}\n`);
  done('every kind of plan opens whole or on a part of it to read');
  await independent();
  await atRest();
}

/** A task without an arrow stands beside the others on a rail, where the plan would else be drawn small. */
async function independent() {
  for (const [at, side] of [[{ placement: 'rail', width: 626, height: 900 }, true], [{ placement: 'rail', width: 626, height: 900, dark: true }, true], [{ placement: 'rail', width: 380, height: 748 }, false], [{ placement: 'board', width: 1280, height: 900 }, false], [{ placement: 'rail', width: 390, height: 844, coarse: true }, false]] as [Case, boolean][]) {
    const name = `${at.placement}-${at.width}${at.coarse ? '-touch' : ''}-${at.dark ? 'dark' : 'light'}`;
    say(`independent ${name}`);
    everything(); state.files = filePlansWorld([independentPlan()]);
    await page.fresh(at); await page.openEntry(); await page.openPlan('speckit', 'Reminders'); await page.exists('.ap-map-card'); await sleep(250);
    await page.shot(`independent-${name}`);
    const map = await page.guest<{ width: number; alone: number; linked: number; cut: string[]; over: number; canvas: string }>(`const v=d.querySelector('.ap-map-viewport').getBoundingClientRect(),cards=[...d.querySelectorAll('.ap-map-card')].map(n=>[n.getAttribute('aria-label').split(' ')[0],n.getBoundingClientRect()]),lone=cards.find(([id])=>id==='T1')[1],rest=cards.filter(([id])=>id!=='T1').map(([,r])=>r);
      return {width:lone.width,alone:lone.left,linked:Math.max(...rest.map(r=>r.right)),cut:cards.filter(([,r])=>r.left<v.left||r.right>v.right||r.top<v.top||r.bottom>v.bottom).map(([id])=>id),over:cards.filter(([a,p],i)=>cards.slice(i+1).some(([b,q])=>p.left<q.right-1&&q.left<p.right-1&&p.top<q.bottom-1&&q.top<p.bottom-1)).length,canvas:Math.round(v.width)+'x'+Math.round(v.height)}`);
    assert.equal(map.alone > map.linked, side, `${page.phase}: the task without an arrow stands ${side ? 'beside' : 'below'} the others ${JSON.stringify(map)}`);
    assert.equal(map.over, 0, `${page.phase}: no card covers another`);
    if (!side) continue;
    assert.deepEqual(map.cut, [], `${page.phase}: the plan opens whole ${JSON.stringify(map)}`);
    assert.ok(map.width >= 140, `${page.phase}: a card has room for its title ${JSON.stringify(map)}`);
    // The arrow keys go to it and back.
    const of = (id: string) => `[...d.querySelectorAll('.ap-map-card')].find(n=>n.getAttribute('aria-label').startsWith('${id} '))`, on = () => page.focused().then(at => at.name.split(' ')[0]);
    await page.guest(`${of('T2')}.focus();return 1`);
    await page.press('ArrowRight'); assert.equal(await on(), 'T1', `${page.phase}: to the task beside the others`);
    await page.press('ArrowLeft'); assert.notEqual(await on(), 'T1', `${page.phase}: and back to them`);
  }
  done('a task without an arrow beside the others on a rail, below them on a board and by touch');
}

/** A plan opens arranged for the canvas the reader gets, never for a size it had on the way; then a resize moves its cards only for a clear gain. */
async function atRest() {
  const plan = independentPlan(), logical = new DependencyMapLayout().compute(plan.items.map(({ key, waits }) => ({ id: key, kind: 'task' as const, status: 'pending' as const, parentId: null, dependencies: waits })), CARD_METRICS, BASE_WIDTH, suppliedGraphItems);
  /** Where the cards are from the first one, in the map's own px, and the canvas they are in. */
  const drawn = () => page.guest<{ width: number; height: number; room: number; at: Record<string, [number, number]> }>(`const v=d.querySelector('.ap-map-viewport'),z=new DOMMatrix(w.getComputedStyle(d.querySelector('.ap-map-world')).transform).a,cards=[...d.querySelectorAll('.ap-map-card')].map(n=>[n.getAttribute('aria-label').split(' ')[0],n.getBoundingClientRect()]),from=cards.find(([id])=>id==='T1')[1];
    return {width:v.clientWidth,height:v.clientHeight,room:v.querySelector('.ap-map-room').offsetHeight,at:Object.fromEntries(cards.map(([id,r])=>[id,[Math.round((r.left-from.left)/z),Math.round((r.top-from.top)/z)]]))}`);
  const arranged = (map: Awaited<ReturnType<typeof drawn>>, kept = new MapArrangement()) => {
    const { positions } = kept.arrange(logical, mapRoom(map, false, true)), from = positions.get('T1')!;
    return Object.fromEntries([...positions].map(([id, slot]) => [id, [slot.x - from.x, slot.y - from.y]]));
  };
  /** T1 has no arrow: on the row of the first step it is beside the plan. */
  const place = (at: Record<string, [number, number]>) => at.T2![1] !== 0 ? 'other' : 'beside';
  const seen = new Set<string>();
  for (const height of [560, 700, 810, 900, 970, 1100]) for (const late of [false, true]) {
    say(`at rest ${height}${late ? ' after slow replies' : ''}`);
    everything(); const files = filePlansWorld([plan]);
    state.files = late ? { answer: async (path, body) => { await sleep(80); return files.answer(path, body); } } : files;
    await page.fresh({ placement: 'rail', width: 626, height }); await page.openEntry(); await page.openPlan('speckit', 'Reminders'); await page.exists('.ap-map-card'); await sleep(250);
    const map = await drawn();
    assert.deepEqual(map.at, arranged(map), `${page.phase}: arranged for ${map.width}x${map.height} at once`);
    seen.add(place(map.at));
  }
  assert.equal(seen.size, 2, `the heights lead to different arrangements: ${[...seen]}`);
  // One map through these heights of its frame: opened in the last of them it would stand otherwise.
  say('at rest, then resized');
  everything(); state.files = filePlansWorld([plan]);
  await page.fresh({ placement: 'rail', width: 626, height: 1100 }); await page.openEntry(); await page.openPlan('speckit', 'Reminders'); await page.exists('.ap-map-card'); await sleep(250);
  const kept = new MapArrangement(), before = await drawn();
  assert.deepEqual(before.at, arranged(before, kept), `${page.phase}: as it opens`);
  await page.shot('resized-before');
  await page.evaluate(`(()=>{frame('panel').style.height='970px';return true})()`); await sleep(400);
  const after = await drawn();
  assert.ok(after.height < before.height / 1.2, `${page.phase}: ${before.height} then ${after.height} px`);
  assert.deepEqual(after.at, arranged(after, kept), page.phase);
  assert.deepEqual([place(before.at), place(after.at), place(arranged(after) as typeof after.at)], ['other', 'other', 'beside'], `${page.phase}: the task without an arrow stays below the others for a small gain`);
  await page.shot('resized-after');
  // The same two heights, but the plan was drawn in a closed rail: nobody saw it before the last of them.
  say('drawn in a closed rail');
  everything(); state.files = filePlansWorld([plan]);
  await page.fresh({ placement: 'rail', width: 626, height: 1100 }); await page.openEntry();
  const rail = (change: string) => page.evaluate(`(()=>{const n=frame('panel');${change};return true})()`);
  await rail(`n.parentElement.style.contentVisibility='hidden'`); await sleep(100);
  await page.guest(`d.querySelector(${js(page.planRow('speckit', 'Reminders'))}).click();return 1`); await page.exists('.ap-map-card'); await sleep(250);
  assert.deepEqual((await drawn()).height, before.height, `${page.phase}: laid out as high as the rail was`);
  await rail(`n.style.height='970px';n.parentElement.style.contentVisibility=''`); await sleep(400);
  const opened = await drawn();
  assert.deepEqual([opened.height, opened.at], [after.height, arranged(opened)], `${page.phase}: as if it opened there`);
  await page.shot('closed-then-resized');
  // A long plan drawn in a closed rail, whose tasks are then finished one after another: it opens on what can be worked on now.
  say('moved on in a closed rail');
  const chain = (done: number) => filePlansWorld([filePlanOf('speckit', 'specs/004-reminders', 'Reminders', Array.from({ length: 40 }, (_, n) => item(`T${n + 1}`, `Write part ${n + 1}`, { state: n < done ? 'done' : 'open', waits: n ? [`T${n}`] : [] })), { documents: ['specs/004-reminders/tasks.md'] })]);
  const inView = () => page.guest<string[]>(`const v=d.querySelector('.ap-map-viewport').getBoundingClientRect();return [...d.querySelectorAll('.ap-map-card')].filter(n=>{const r=n.getBoundingClientRect();return r.left>=v.left&&r.right<=v.right&&r.top>=v.top&&r.bottom<=v.bottom}).map(n=>n.getAttribute('aria-label').split(' ')[0])`);
  /** The plan is read again; a closed rail has no place for a mouse. */
  const again = async (done: number) => {
    await page.guest(`const n=d.querySelector('[data-testid="tool-plan-refresh"]');(n.querySelector('button')??n).click();return 1`);
    await page.wait(`d.body.textContent.replace(/\\s/g,'').includes('${done}/40')`, `${done} of 40`); await sleep(250);
  };
  everything(); state.files = chain(2);
  await page.fresh({ placement: 'rail', width: 626, height: 900 }); await page.openEntry();
  await rail(`n.parentElement.style.contentVisibility='hidden'`); await sleep(100);
  await page.guest(`d.querySelector(${js(page.planRow('speckit', 'Reminders'))}).click();return 1`); await page.exists('.ap-map-card'); await sleep(250);
  assert.ok((await inView()).includes('T3') && !(await inView()).includes('T31'), `${page.phase}: ${await inView()}`);
  state.files = chain(30); await again(30);
  await rail(`n.parentElement.style.contentVisibility=''`); await sleep(400);
  assert.ok((await inView()).includes('T31'), `${page.phase}: opens on T31, not on ${await inView()}`);
  await page.shot('closed-then-moved-on');
  // From now on the view is at rest: a refresh moves nothing.
  const rest = await inView(); state.files = chain(5); await again(5);
  assert.deepEqual(await inView(), rest, `${page.phase}: a map in view stays where it is`);
  done('arranged once, for the final canvas, and kept through a small resize');
}

/** A selected card's details take the room that is free beside what stays under the map, and the open plan's card is in view in its column. */
async function details() {
  const cases: (Case & { height: number })[] = [{ placement: 'board', width: 1440, height: 960 }, { placement: 'board', width: 1280, height: 900 }, { placement: 'board', width: 900, height: 900 }, { placement: 'rail', width: 640, height: 944 }, { placement: 'rail', width: 430, height: 944 }];
  for (const dark of [false, true]) for (const at of cases) {
    const name = `${at.placement}-${at.width}-${dark ? 'dark' : 'light'}`;
    say(`details ${name}`);
    everything();
    await page.fresh({ ...at, dark }); await page.openEntry();
    for (const [tool, title, card] of [['beads', 'Offline mode', 'Approve the release'], ['openspec', 'add-export', 'Export dialog'], ['speckit', 'Share an album', 'T011'], ['superpowers', 'Search', 'Answer a query']] as const) {
      await page.openPlan(tool, title); await page.exists('.ap-map-card'); await sleep(250);
      const row = () => page.guest<number[]>(`const u=d.querySelector('.ap-map-under').getBoundingClientRect(),v=d.querySelector('.ap-map-viewport').getBoundingClientRect();return [u.height,v.height].map(Math.round)`);
      const before = await row();
      const key = await page.guest<string>(`return [...d.querySelectorAll('.ap-map-card')].find(n=>n.querySelector('.ap-map-card-title').textContent.includes(${js(card)})).dataset.task`);
      // A large plan opens on its current work: Fit brings the card into the canvas.
      await page.click(hook('map-fit-all')); await sleep(100);
      await page.click(`.ap-map-card[data-task="${key}"]`, `!!d.querySelector('.ap-map-inspector:not([hidden])')`); await sleep(200);
      const seen = await page.guest<{ map: number; width: number; right: number; gap: number | null; hidden: number; low: number; fade: string; end: number }>(`d.scrollingElement.scrollTop=0;const i=d.querySelector('.ap-map-inspector'),u=d.querySelector('.ap-map-under').getBoundingClientRect(),r=i.getBoundingClientRect();
        const left=[...d.querySelectorAll('.ap-map-strip :is(.ap-tp-next,.ap-tp-page)')].filter(n=>n.getClientRects().length&&w.getComputedStyle(n).visibility==='visible').map(n=>n.getBoundingClientRect().right);
        const hidden=i.scrollHeight-i.clientHeight,fade=w.getComputedStyle(i,'::after');i.scrollTop=i.scrollHeight;
        const last=[...i.querySelectorAll('*')].filter(n=>n.getClientRects().length&&!n.closest('.ap-sr')).map(n=>n.getBoundingClientRect().bottom),end=Math.round(i.getBoundingClientRect().bottom-Math.max(...last));i.scrollTop=0;
        return {map:Math.round(u.width),width:Math.round(r.width),right:Math.round(u.right-r.right),gap:left.length?Math.round(r.left-Math.max(...left)):null,hidden,low:Math.round(w.innerHeight-r.bottom),fade:fade.position+' '+(fade.backgroundImage!=='none'),end}`);
      assert.equal(seen.right, 0, `${page.phase}: ${title}: the details reach the edge ${JSON.stringify(seen)}`);
      if (seen.map >= 760) {
        assert.ok(seen.gap !== null && seen.gap >= 8 && seen.gap <= 24, `${page.phase}: ${title}: no hole beside the details ${JSON.stringify(seen)}`);
        assert.deepEqual(await row(), before, `${page.phase}: ${title}: selecting changes no height`);
      } else assert.ok(seen.width === seen.map && seen.low >= 0, `${page.phase}: ${title}: the details have the whole row and end inside the frame ${JSON.stringify(seen)}`);
      assert.equal(seen.fade, 'sticky true', `${page.phase}: ${title}: text that goes on fades at the edge`);
      assert.ok(seen.hidden <= 1 || seen.end >= 10, `${page.phase}: ${title}: at its end the last line is clear of the fade ${JSON.stringify(seen)}`);
      await page.shot(`${name}-${tool}`);
      await toList();
    }
    if (at.placement !== 'board') {
      // With nothing else under the map long details keep the panel's lower edge free too, and bring no scroll bar.
      state.files = filePlansWorld([filePlanOf('slim', '.slim/plans/two.md', 'Two devices', [item('U1', 'Keep changes on the device', { state: 'unknown', evidence: 'none' }), item('U2', 'Send the kept changes', { state: 'unknown', evidence: 'none', waits: ['U1'], details: [{ name: 'Notes', text: 'Every change waits its turn and is sent once. '.repeat(20) }] })])]);
      await page.click(hook('tool-plans-refresh')); await page.openPlan('slim', 'Two devices'); await page.exists('.ap-map-card'); await sleep(250);
      assert.equal(await page.present('.ap-map-strip'), false, `${page.phase}: nothing else stands under this map`);
      await page.click('.ap-map-card:not([aria-current])', `!!d.querySelector('.ap-map-inspector:not([hidden])')`);
      await page.guest(`[...d.querySelectorAll('.ap-map-card')].find(n=>n.textContent.includes('Send the kept')).click();return 1`); await sleep(250);
      const low = await page.guest<{ low: number; page: number; hidden: number }>(`const i=d.querySelector('.ap-map-inspector');return {low:w.innerHeight-i.getBoundingClientRect().bottom,page:d.scrollingElement.scrollHeight-w.innerHeight,hidden:i.scrollHeight-i.clientHeight}`);
      assert.ok(low.hidden > 20 && low.low >= 14 && low.page <= 0, `${page.phase}: ${JSON.stringify(low)}`);
      await page.shot(`${name}-alone`);
      continue;
    }
    // The plan stands low in the grid: beside it its card would be below the fold of the column.
    const place = () => page.guest<{ whole: boolean; top: number; page: number; focus: boolean; lead: boolean; tall: number; more: number }>(`const c=d.querySelector('.ap-tool-plans-column'),n=c.querySelector('[data-testid="tool-plans-row"][aria-current="true"]'),r=n.getBoundingClientRect(),b=c.getBoundingClientRect();return {whole:r.top>=Math.max(0,b.top)-1&&r.bottom<=Math.min(b.bottom,w.innerHeight)+1,top:Math.round(c.scrollTop),page:Math.round(d.scrollingElement.scrollTop),focus:n.contains(d.activeElement),lead:[...d.querySelectorAll('[data-testid="tool-plans-top"] :is(button,[role="combobox"])')].every(m=>{const q=m.getBoundingClientRect();return q.top>=Math.max(0,b.top)&&q.bottom<=r.top&&m.contains(d.elementFromPoint(q.left+q.width/2,q.top+q.height/2))}),tall:d.scrollingElement.scrollHeight-w.innerHeight,more:Math.round(c.scrollHeight-c.clientHeight)}`);
    await page.openPlan('openspec', 'trim-notes'); await sleep(200);
    const opened = await place();
    assert.ok(opened.whole && opened.top > 0, `${page.phase}: the open plan's card is in view ${JSON.stringify(opened)}`);
    assert.ok(opened.lead, `${page.phase}: the switch, the folder and Refresh stay above it ${JSON.stringify(opened)}`);
    assert.ok(opened.tall <= 0, `${page.phase}: the column does not make the page scroll ${JSON.stringify(opened)}`);
    await page.shot(`${name}-column`);
    // The reader scrolls the column: it stays where they put it.
    const [x, y] = await page.guest<[number, number]>(`const f=w.frameElement.getBoundingClientRect(),b=d.querySelector('.ap-tool-plans-column').getBoundingClientRect();return [f.left+b.left+60,f.top+b.top+200]`);
    await page.wheel(x, y, -5000); await page.wait(`d.querySelector('.ap-tool-plans-column').scrollTop===0`, 'the column scrolls');
    await page.evaluate(`qa.tick(${js(page.surface)})`); await sleep(300);
    assert.equal((await place()).top, 0, `${page.phase}: a repaint leaves the column where the reader put it`);
    // Gone to the agents' plans and back: the page is drawn again with the plan open.
    await page.leave(); await page.chooseEntry(); await page.wait(`!!d.querySelector('.ap-tool-plans-column [aria-current="true"]')`, 'the plan is open again'); await page.settled(); await sleep(300);
    const again = await place();
    assert.ok(again.whole && again.lead && !again.focus, `${page.phase}: and its card is in view again, without focus ${JSON.stringify(again)}`);
    assert.equal(again.page, 0, `${page.phase}: the page does not scroll`);
  }
  done('the row under the map and the open plan in its column');
}

/** A plan as Superpowers writes it, read without a record of its run and with one. */
function untouched() {
  const text = (title: string) => `# ${title} Implementation Plan\n\n**Goal:** People find their way.\n\n## Global Constraints\nPlain words.\n\n${['Write the page', 'Take the pictures', 'Link it from the app', 'Read it once more'].map((task, n) => `### Task ${n + 1}: ${task}\n- [ ] **Step 1: Write the failing test**\n- [ ] **Step 2: Make it pass**\n- [ ] **Step 3: Commit**\n`).join('\n')}`;
  const plan = (name: string, title: string, record: string | null) => {
    const path = `docs/superpowers/plans/2027-05-01-${name}.md`, read = readSuperpowersPlan(text(title), record === null ? null : readSuperpowersLedger(`# SDD ledger — plan: ${path}\n${record}`));
    return filePlanOf('superpowers', path, title, read.items, { goal: read.goal, groups: read.groups });
  };
  return [plan('help', 'Help pages', null), plan('import', 'Import notes', 'Task 1: complete (commits a..b, review clean)\nTask 2: complete (commits b..c, 1 parked)\n')] as const;
}

/** Plans of two tools beside files in which no task was found. */
const notesWorld = () => filePlansWorld([...samplePlans().filter(plan => plan.id.tool === 'slim' || plan.id.tool === 'omo'),
  ...['Export formats compared', 'Hand-over for the sync work', 'How albums are stored', 'Limits of the importer', 'Questions for the next review', 'Words used in the app'].map((title, n) => filePlanOf(n === 1 ? 'omo' : 'slim', `${n === 1 ? '.omo' : '.slim'}/plans/note-${n}.md`, title, [], { note: true }))],
{ texts: { '.slim/plans/note-0.md': '# Export formats compared\n\nTwo formats were tried with the same album.\n\n- The first keeps the order.\n- The second is smaller.\n' } });
async function notes() {
  const fold = hook('tool-plans-texts'), toggle = hook('tool-plans-texts-toggle'), open = `d.querySelector(${js(fold)}).open`;
  for (const at of [RAIL, { ...RAIL, dark: true }, { placement: 'rail', width: 280, locale: 'ru' }, { placement: 'rail', width: 280, locale: 'zh-CN', dark: true }, BOARD, { ...BOARD, dark: true }, { ...NARROW, locale: 'ru', dark: true }, { ...NARROW, width: 320, locale: 'zh-CN' }] as Case[]) {
    const { locale = 'en' } = at, name = `${at.placement}-${at.width}-${locale}-${at.dark ? 'dark' : 'light'}`;
    say(`notes ${name}`);
    everything(); state.world = null; state.openspec = null; state.files = notesWorld(); state.health = { projectPlans: 1 } as typeof state.health;
    await page.fresh(at); await page.openEntry(); await page.exists(toggle);
    const card = `${fold} ${hook('tool-plans-row')}`, check = async (what: string) => { await sleep(120); assert.deepEqual(await fits(), [], `${page.phase}: ${what} fits`); if (at.coarse) assert.deepEqual(await small(), [], `${page.phase}: ${what} can be pressed by a finger`); };
    assert.equal(await page.guest(`return d.querySelector(${js(toggle)}).textContent`), `${psay('notes', locale)} · 6`, page.phase);
    assert.deepEqual(await page.guest(`return [${open},[...d.querySelectorAll(${js(card)})].filter(n=>n.checkVisibility()).length]`), [false, 0], `${page.phase}: closed at first`);
    await page.guest(`d.querySelector(${js(toggle)}).scrollIntoView({block:'center'});return 1`);
    await check('the closed fold'); await page.shot(`notes-closed-${name}`);
    const reads = await page.reads();
    await page.guest(`d.querySelector(${js(toggle)}).focus();return 1`); await page.press('Enter'); await page.wait(open, `${page.phase}: the key opens it`); await page.settled();
    assert.equal((await page.focused()).id, 'tool-plans-texts-toggle', `${page.phase}: focus stays on the fold`);
    assert.deepEqual([await page.guest(`return d.querySelectorAll(${js(card)}).length`), await page.reads()], [6, reads], `${page.phase}: nothing is read for it`);
    await check('the open fold'); await page.shot(`notes-open-${name}`);
    await page.click(hook('tool-plans-refresh')); await page.settled();
    assert.equal(await page.guest(`return ${open}`), true, `${page.phase}: a Refresh leaves it open`);
    await page.guest(`d.querySelector(${js(toggle)}).focus();return 1`); await page.press('Tab');
    const first = await page.guest<string>(`return d.activeElement.closest(${js(fold)})?d.activeElement.getAttribute('aria-label'):''`);
    assert.ok(first.length > 0, `${page.phase}: the next stop is its first card`);
    await page.guest(`[...d.querySelectorAll(${js(card)})].find(n=>n.textContent.includes('Export formats')).focus();return 1`); await page.press('Enter');
    await page.wait(`(d.querySelector('[data-testid="document-text"],[data-testid="tool-document-body"]')?.textContent??'').includes('The second is smaller')`, `${page.phase}: a note opens as its document`);
    await check('the open note'); await page.shot(`notes-document-${name}`);
    await page.click(hook('tool-plans-all'), `!d.querySelector('[data-testid="tool-plan"]')&&!!d.querySelector(${js(card)})`); await page.settled();
    assert.ok(await page.guest(`return ${open}&&d.activeElement.matches(${js(card)})&&d.activeElement.textContent.includes('Export formats')`), `${page.phase}: the way back leads to its card`);
    done('number, keyboard, a note and the way back');
  }
}

async function pictures() {
  for (const dark of [false, true]) for (const at of [{ placement: 'rail', width: 320, height: 1000 }, { placement: 'board', width: 1360, height: 1060 }, { placement: 'board', width: 860, height: 1060 }, { placement: 'board-narrow', width: 390, height: 844 }] as Case[]) {
    const name = `${at.placement}-${at.width}-${dark ? 'dark' : 'light'}`;
    say(`pictures ${name}`);
    everything(); state.health.planTaskSearch = 1;
    /** From the top of the page: pressing a row may have scrolled it. */
    const take = async (what: string) => { await page.guest(`w.scrollTo(0,0);d.querySelectorAll('.ap-plan-list,.ap-detail').forEach(n=>{n.scrollTop=0});return 1`); await sleep(150); await page.shot(`${name}-${what}`); };
    await page.fresh({ ...at, dark }); await page.openEntry(); await take('list');
    for (const [tool, title] of [['beads', 'Offline mode'], ['openspec', 'add-export'], ['speckit', 'Share an album'], ['omo', 'Billing'], ['gsd', 'Phase 2: Accounts'], ['slim', 'Sync'], ['superpowers', 'Search']] as const) {
      await page.openPlan(tool, title); await sleep(250); await take(tool);
      const row = await page.guest<number | null>(`const n=d.querySelector('.ap-tp-map .ap-map-strip');return n&&Math.max(0,Math.round(n.scrollHeight-n.getBoundingClientRect().height))`);
      assert.ok(row === null || row <= 4, `${name}: ${title} has room for all that stands under its map (${row} px too low)`);
      if (at.placement === 'board-narrow') {
        const top = await page.guest<{ over: number; gap: number }>(`const n=d.querySelector('[data-testid="plans-switch"]').getBoundingClientRect(),plan=d.querySelector('[data-testid="tool-plans-plan"]'),next=plan.lastElementChild.getBoundingClientRect();return {over:Math.round(next.top-n.bottom),gap:Math.round(n.top-plan.getBoundingClientRect().top)}`);
        assert.ok(top.over >= 0 && top.gap <= 1, `${name}: the switch stands above the open plan ${JSON.stringify(top)}`);
      }
      if (tool === 'speckit') {
        await page.view('list', 'tool-plan'); await page.click(`${hook('tool-item')}[data-focus-key="T012"]`, `!!d.querySelector('[data-testid="tool-item-details"]')`); await take(`${tool}-list`);
        await page.view('document', 'tool-plan'); await page.exists(hook('tool-document-sheet')); await take(`${tool}-document`);
      }
      await toList();
    }
    // Two Superpowers plans with empty boxes: nothing records the progress of the one, and a run has recorded the other's.
    const [untracked, recorded] = untouched();
    state.files = filePlansWorld([...samplePlans(), untracked, recorded]);
    await page.click(hook('tool-plans-refresh')); await page.settled(); await page.openPlan('superpowers', 'Help pages'); await page.exists('.ap-map-card'); await sleep(250);
    assert.equal(await page.text(hook('tool-plan-word')), 'Progress not tracked', `${name}: the plan says so`);
    const seen = () => page.guest<{ words: string[]; next: number; count: string; more: boolean }>(`return {words:[...d.querySelectorAll('.ap-map-card')].map(n=>n.getAttribute('aria-label')),next:d.querySelectorAll('[data-testid="tool-next-open"]').length,count:d.querySelector('[data-testid="tool-plan-header"]').textContent,more:!!d.querySelector('[data-testid="tool-plan-draft-prompt"]')}`);
    const without = await seen();
    assert.ok(without.words.length === 4 && without.words.every(text => /Not tracked/.test(text) && !/Not done|\d\/\d/.test(text)), `${name}: no task is called not done ${JSON.stringify(without)}`);
    assert.ok(without.next === 0 && without.more && !/\b0\b/.test(without.count), `${name}: no count, nothing said to come next, but it can be continued ${JSON.stringify(without)}`);
    await take('untracked');
    await page.click('.ap-map-card:not([aria-current="true"])', `!!d.querySelector('.ap-map-inspector:not([hidden])')`); await page.exists(button('tool-item-draft')); await take('untracked-details');
    await page.view('list', 'tool-plan'); await sleep(150); await take('untracked-list');
    await toList(); await page.openPlan('superpowers', 'Import notes'); await page.exists('.ap-map-card'); await sleep(250);
    const run = await seen();
    assert.ok(run.words.filter(text => / Done\./.test(text)).length === 2 && run.words.every(text => !/\d\/\d/.test(text)) && run.next > 0, `${name}: tasks are done as the run recorded them, never beside steps that say otherwise ${JSON.stringify(run)}`);
    await take('recorded');
    await page.click('.ap-map-card', `!!d.querySelector('.ap-map-inspector:not([hidden])')`);
    assert.match(await page.guest<string>(`return d.querySelector('.ap-map-inspector').textContent`), /State read from\s*the record of the run/, `${name}: a state from the record is not said to be in the plan's file`);
    await take('recorded-details');
    await page.view('list', 'tool-plan'); await sleep(150); await take('recorded-list');
    await page.view('document', 'tool-plan'); await page.exists(hook('tool-document-sheet')); await take('recorded-document');
    assert.deepEqual(await page.guest(`return [...d.querySelectorAll('[data-testid="tool-document-section"]')].map(n=>'done' in n.dataset)`), [true, true, false, false], `${name}: its sections say the same`);
    await toList(); await take('list-untracked');
  }
  done('taken, with a plan whose progress nothing records');
}

/** A plan that was opened yesterday, one that only the list showed and that was finished since, and the others as they were. */
async function seen() {
  const earlier = samplePlans(), later = samplePlans(), put = (plans: typeof earlier, title: string, labels: string[], state: 'open' | 'done') => {
    const plan = plans.find(at => at.title === title)!;
    for (const at of plan.items) if (labels.includes(at.label!)) at.state = state;
    plan.counts.done = plan.items.filter(at => at.state === 'done').length;
  };
  put(earlier, 'Share an album', ['T002'], 'open'); put(earlier, 'Albums', ['T002'], 'open'); put(later, 'Share an album', ['T002', 'T010'], 'done');
  const record = () => page.evaluate<{ v: number; plans: [string, [number, ...unknown[]], [number, ...unknown[]]][] } | null>(`qa.maps.get(qa.space)?.get(${js(PLAN_SEEN_RECORD)})??null`);
  const heights = () => page.guest<(string | number)[][]>(`return [...d.querySelectorAll('[data-testid="tool-plans-row"]')].map(n=>[n.dataset.focusKey,n.offsetHeight])`);
  /** The cards of the map, and whether each is marked where nothing is covered. */
  const cards = () => page.guest<{ size: string; dot: boolean; name: string; clear: boolean }[]>(`return [...d.querySelectorAll('.ap-map-card')].map(n=>{const dot=n.querySelector('.ap-map-fresh'),b=dot?.getBoundingClientRect(),r=d.createRange(),box=n.getBoundingClientRect();r.selectNodeContents(n.querySelector('.ap-map-card-title'));
    return {size:n.style.cssText,dot:!!dot,name:n.getAttribute('aria-label'),clear:!b||(b.width>1&&b.left>=box.left&&b.right<=box.right&&b.top>=box.top&&![...r.getClientRects()].some(t=>t.right>b.left+.5&&t.left<b.right-.5&&t.top<b.bottom-.5&&t.bottom>b.top+.5))}})`);
  const share = page.planRow('speckit', 'Share an album'), dots = '[data-testid="tool-plans-plan"] :is(.ap-map-fresh,.ap-fresh)';
  const cases: (Case & { forced?: boolean })[] = [
    { placement: 'rail', width: 360 }, { placement: 'rail', width: 592, locale: 'ru', dark: true }, { placement: 'board', width: 1360, dark: true }, { placement: 'board', width: 1280, locale: 'zh-CN' }, { placement: 'board-narrow', width: 360, coarse: true, locale: 'ru' }, { placement: 'board', width: 1280, forced: true },
  ];
  for (const at of cases) {
    const locale = at.locale ?? 'en', name = `seen-${at.placement}-${at.width}-${at.forced ? 'forced' : at.dark ? 'dark' : 'light'}-${locale}`;
    say(name);
    everything(); state.health = { projectPlans: 1, planningTools: 1 }; state.files = filePlansWorld(earlier, { texts: SAMPLE_TEXTS });
    if (at.forced) await page.media({ 'forced-colors': 'active' });
    try {
      await page.fresh(at); await page.openEntry(); await page.openPlan('speckit', 'Share an album'); await page.exists('.ap-map-card');
      assert.deepEqual([await page.present(dots), await page.present('.ap-tp-more')], [false, false], `${name}: the first visit says nothing`);
      await page.wait(`w.parent.qa.maps.get(w.parent.qa.space)?.has(${js(PLAN_SEEN_RECORD)})`, 'the device has the record');
      await sleep(200);
      const kept = (await record())!, text = JSON.stringify(kept);
      assert.ok(kept.v === 1 && kept.plans.length > 1 && /^[\[\]{}":,\da-fnulvps]+$/.test(text) && !/specs|speckit|album|Alpha|T0/i.test(text), `${name}: nothing readable is kept: ${text.slice(0, 200)}`);
      // How the same plans look where nothing was read before.
      state.files = filePlansWorld(later, { texts: SAMPLE_TEXTS });
      await page.fresh(at); await page.openEntry(); await page.drawn(); await page.guest(`const n=d.querySelector('[data-testid="tool-plans-fold"]');n.open=true;return 1`); await sleep(120);
      const tall = await heights();
      await page.openPlan('speckit', 'Share an album'); await page.exists('.ap-map-card'); await sleep(250);
      const plain = await cards(), high = await page.guest<number>(`return d.querySelector('.ap-tp-score').offsetHeight`);
      // A new page on the next day, with what the device kept.
      for (const [, base, last] of kept.plans) { base[0] -= 86_400_000; last[0] -= 86_400_000; }
      await page.fresh(at); await page.evaluate(`(()=>{const map=qa.maps.get(qa.space)??new Map();qa.maps.set(qa.space,map);map.set(${js(PLAN_SEEN_RECORD)},${js(kept)});return 1})()`);
      await page.openEntry(); await page.drawn();
      const more = await page.guest<{ count: string; label: string; title: string; others: number }>(`const n=d.querySelector(${js(share)}),m=n.querySelector('.ap-tp-more');return {count:m.innerText,label:n.getAttribute('aria-label'),title:m.title,others:d.querySelectorAll('[data-testid="tool-plans-cards"] .ap-tp-more').length}`);
      assert.deepEqual([more.count, more.others], ['+2', 1], `${name}: one card has news`);
      assert.ok(more.label.includes(more.title) && more.title.includes('2'), `${name}: its name has the sentence: ${JSON.stringify(more)}`);
      const fold = await page.guest<{ text: string; dot: number }>(`const n=d.querySelector('[data-testid="tool-plans-fold-toggle"]');return {text:n.textContent,dot:n.querySelector('.ap-fresh').getClientRects().length}`);
      assert.ok(fold.dot === 1, `${name}: a plan finished since is behind the marked fold: ${fold.text}`);
      await page.guest(`w.scrollTo(0,0);return 1`); await sleep(120); await page.shot(`${name}-list`);
      await page.guest(`d.querySelector('[data-testid="tool-plans-fold"]').open=true;return 1`); await sleep(120);
      assert.deepEqual(await heights(), tall, `${name}: no card is higher for it`);
      assert.deepEqual(await page.guest(`return [d.querySelector('[data-testid="tool-plans-fold-toggle"] .ap-fresh').getClientRects().length,d.querySelector('[data-testid="tool-plans-fold"] .ap-tp-more').innerText]`), [0, '+1'], `${name}: open, the card says it itself`);
      // The open plan: header, map and key.
      await page.openPlan('speckit', 'Share an album'); await page.exists('.ap-map-card'); await sleep(250);
      const head = await page.guest<{ shown: string; high: number; over: number }>(`const n=d.querySelector('[data-testid="tool-plan-counts-fresh"]');return {shown:[...n.querySelectorAll('[aria-hidden] span')].filter(x=>x.getClientRects().length).map(x=>x.innerText).join('|'),high:d.querySelector('.ap-tp-score').offsetHeight,over:d.documentElement.scrollWidth-w.innerWidth}`);
      assert.ok(at.width < 480 ? head.shown === '+2' : /2.*:\d\d/.test(head.shown), `${name}: ${JSON.stringify(head)}`);
      assert.ok(head.high === high && head.over <= 0, `${name}: the line of the count keeps its height: ${JSON.stringify(head)} ${high}`);
      const marked = await cards();
      assert.deepEqual(marked.map(card => card.size), plain.map(card => card.size), `${name}: every card stands where it stood`);
      assert.deepEqual(marked.map(card => card.dot), [false, true, true, false, false, false], `${name}: just the two tasks`);
      assert.ok(marked.every(card => card.clear), `${name}: the dot covers no word: ${JSON.stringify(marked)}`);
      const since = await page.guest<string>(`return d.querySelector('.ap-map-card .ap-map-fresh').title`);
      assert.ok(marked.every(card => card.name.includes(since) === card.dot), `${name}: ${since}`);
      const key = await page.guest<{ seen: boolean; row: string; cut: boolean }>(`const n=d.querySelector('.ap-map-key'),row=n.querySelector('[data-fresh]'),b=row.getBoundingClientRect(),k=n.getBoundingClientRect();return {seen:n.getClientRects().length>0,row:row.textContent,cut:b.bottom>k.bottom+1}`);
      assert.ok(key.row === since && !(key.seen && key.cut), `${name}: the key explains the dot: ${JSON.stringify(key)}`);
      const shade = await page.guest<string[]>(`const n=d.querySelector('.ap-map-card .ap-map-fresh');return [w.getComputedStyle(n).backgroundColor,w.getComputedStyle(n.parentElement).backgroundColor]`);
      assert.notEqual(shade[0], shade[1], `${name}: the dot can be seen`);
      await page.shot(`${name}-map`);
      const corner = 'tool-plan-corner'; await page.about(corner);
      assert.ok((await page.text(hook(`${corner}-about`)))!.includes(psay('freshHow', locale)), `${name}: how it is known is behind the information control`);
      await sleep(120); await page.shot(`${name}-about`); await page.press('Escape');
      await page.view('list', 'tool-plan');
      const rows = await page.guest<{ dots: string[]; folds: number; names: string[] }>(`return {dots:[...d.querySelectorAll('[data-testid="tool-item"]')].filter(n=>n.querySelector('.ap-fresh')).map(n=>n.dataset.focusKey),folds:[...d.querySelectorAll('[data-testid="tool-plan-list"] summary .ap-fresh')].filter(n=>n.getClientRects().length).length,names:[...d.querySelectorAll('[data-testid="tool-item"]')].map(n=>n.getAttribute('aria-label'))}`);
      assert.deepEqual([rows.dots, rows.folds, rows.names.filter(label => label.includes(since)).length], [['T002', 'T010'], 1, 2], `${name}: the List marks the same tasks, and the folded group that hides one`);
      await sleep(120); await page.shot(`${name}-rows`);
      const wide = await page.guest<number>(`return d.documentElement.scrollWidth-w.innerWidth`);
      assert.ok(wide <= 0, `${name}: nothing is wider than the frame`);
      done('card, fold, header, map, key and List; nothing moves for it');
    } finally { if (at.forced) await page.media({ 'forced-colors': 'none' }); }
  }
  say('seen, read again');
  everything(); state.health = { projectPlans: 1, planningTools: 1 }; state.files = filePlansWorld(earlier);
  await page.fresh(RAIL); await page.openEntry(); await page.openPlan('speckit', 'Share an album'); await page.exists('.ap-map-card');
  state.files = filePlansWorld(later);
  await page.click(hook('tool-plan-refresh'), `!!d.querySelector('.ap-map-card .ap-map-fresh')`);
  await page.wait(`[...d.querySelectorAll('[role="status"],[aria-live]')].some(n=>n.textContent.startsWith('Plan read again. 2 more done since '))`, 'what the Refresh brought is announced');
  assert.equal((await page.focused()).id, 'tool-plan-refresh', `${page.phase}: focus stays on Refresh`);
  done('announced');
}

/** The five tools' files as they are written, read by the service's own parsers through its own routes. */
async function service() {
  say('service');
  const scratch = mkdtempSync(join(realpathSync(tmpdir()), 'tool-plans-')), folder = join(scratch, 'project'), TOKEN = 'tool-plans-qa';
  const files: Record<string, string> = {
    '.specify/feature.json': '{"feature_directory":"specs/002-share"}',
    'specs/002-share/spec.md': '# Share an album\n', 'specs/002-share/tasks.md': '# Tasks: Share an album\n\n## Phase 1: Setup\n- [x] T001 Create the module\n\n## Phase 2: User Story 1\n- [ ] T002 [P] [US1] Write the model in src/links.ts (depends on T001)\n- [ ] T003 [US1] Serve it (depends on T002)\n',
    'docs/superpowers/plans/2027-01-01-search.md': '# Search Implementation Plan\n> Use superpowers:executing-plans\n\n**Goal:** Find notes.\n\n### Task 1: Index\n- [x] **Step 1**\n\n### Task 2: Query\n- [ ] **Step 1**\n- [ ] **Step 2**\n',
    'docs/plan.md': '# Import notes Implementation Plan\n> Use superpowers:executing-plans\n\n**Goal:** Bring notes along.\n\n### Task 1: Read a file\n- [x] **Step 1**\n\n### Task 2: Keep the dates\n- [ ] **Step 1**\n\n### Task 3: Say what was left out\n- [ ] **Step 1**\n',
    '.omo/plans/billing.md': '# Billing\n## TODOs\n- [x] 1. Model an invoice\n- [ ] 2. Mail it\n  Blocked by: 1\n- [ ] 3. Remind\n  Blocked by: 2\n',
    '.slim/plans/sync.md': '# Sync\n| Unit | Outcome | Prerequisites |\n|--|--|--|\n| U1 | Store | none |\n| U2 | Queue | U1 |\n',
    '.planning/ROADMAP.md': '### Phase 1: Base\n**Goal**: It runs\n', '.planning/STATE.md': 'Phase: 1 of 1\n',
    '.planning/phases/01-base/01-01-PLAN.md': '---\nwave: 1\ndepends_on: []\n---\n<objective>\nScaffold the app\n</objective>', '.planning/phases/01-base/01-01-SUMMARY.md': '---\nstatus: complete\n---\n',
    '.planning/phases/01-base/01-02-PLAN.md': '---\nwave: 2\ndepends_on: ["01-01"]\n---\n<objective>\nAdd a screen\n</objective>',
  };
  for (const [name, text] of Object.entries(files)) { const file = join(folder, name); mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, text); }
  const store = new Store(join(scratch, 'progress.sqlite'), { create: true });
  const server = createProgressServer(store, TOKEN, undefined, undefined, undefined, undefined, undefined, undefined, undefined, createPlanningToolsCheck(), createProjectPlans());
  try {
    server.listen(0, '127.0.0.1'); await once(server, 'listening');
    const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`, headers = { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' };
    const health = await (await fetch(`${base}/health`, { headers })).json() as Record<string, unknown>;
    assert.deepEqual([health.projectPlans, health.planningTools, health.superpowersElsewhere], [1, 1, 1], page.phase);
    // The page's synthetic project stands for the folder: only its path is exchanged on the way in.
    const real = { answer: async (path: string, body: string) => { const r = await fetch(`${base}${path}`, { method: 'POST', headers, body: body.replaceAll(js(PROJECT), js(folder)).replaceAll(js(TREE), js(join(scratch, 'nothing'))) }); return { status: r.status, body: await r.text() }; } };
    for (const at of [RAIL, BOARD]) {
      say(`service ${at.placement}`);
      everything(); state.world = null; state.openspec = null; state.files = real; state.tools = real;
      state.health = { projectPlans: health.projectPlans, planningTools: health.planningTools, superpowersElsewhere: health.superpowersElsewhere } as typeof state.health;
      await page.fresh(at); await page.openEntry();
      assert.deepEqual(await listedTools(), TOOLS_BY_NAME.filter(tool => tool !== 'beads' && tool !== 'openspec'), `${page.phase}: all five are found and read`);
      const rows = await page.texts(hook('tool-plans-row'));
      for (const [tool, title, items, arrows] of [['speckit', 'Share an album', 3, 2], ['superpowers', 'Search', 2, 0], ['superpowers', 'Import notes', 3, 0], ['omo', 'Billing', 3, 2], ['slim', 'Sync', 2, 1], ['gsd', 'Phase 1: Base', 2, 1]] as const) {
        assert.ok(rows.some(text => text.startsWith(title)), `${page.phase}: ${title} in ${JSON.stringify(rows)}`);
        await page.openPlan(tool, title);
        await page.exists('.ap-map-card');
        assert.deepEqual(await page.guest(`return [d.querySelectorAll('.ap-map-card').length,new Set([...d.querySelectorAll('.ap-map-edge')].map(e=>e.dataset.from+'>'+e.dataset.to)).size]`), [items, arrows], `${page.phase}: ${title}`);
        await page.view('list', 'tool-plan');
        await page.guest(`d.querySelectorAll('[data-testid^="tool-group-"] details').forEach(n=>{n.open=true});return 1`);
        assert.equal((await page.texts(hook('tool-item'))).length, items, `${page.phase}: ${title}`);
        await page.view('document', 'tool-plan'); await page.exists('[data-testid="document-text"],[data-testid="tool-document-sheet"]');
        if (await page.present(button('tool-document-mode-text'))) await page.click(button('tool-document-mode-text'));
        await page.wait(`(d.querySelector('[data-testid="document-text"]')?.textContent??'').length>5`, 'its document is read');
        await page.shot(`service-${at.placement}-${tool}${title === 'Import notes' ? '-elsewhere' : ''}`);
        await toList();
      }
      done('list, plan and document of all five tools');
    }
  } finally { state.tools = null; server.close(); store.close(); rmSync(scratch, { recursive: true, force: true }); }
}

const RUN = { flow, draft, setting, fit, opening, details, notes, pictures, seen, service };
try {
  for (const part of PARTS) if (only === undefined || only === part) await RUN[part]();
  assert.deepEqual(page.errors, [], 'no browser errors');
  writeFileSync(join(artifacts, 'tool-plans-results.json'), `${JSON.stringify({ chromium: page.browser.version, assertions: counted.count(), checks }, null, 2)}\n`);
  console.log(`Project plans rendered QA passed (${checks.length} cases, ${counted.count()} assertions).`);
} catch (error) {
  console.error(`Project plans rendered QA phase: ${page.phase}`);
  await page.shot('failure').catch(() => {});
  throw error;
} finally { await page.stop(); }
