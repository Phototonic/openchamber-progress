// Rendered proof of the Beads views on the rail and the board, over synthetic projects read by the contract's own parsers.
//
//   flow   entry, epics, Refresh, a renamed or replaced project, late replies, and that nothing is read by itself.
//   map    cards, arrows and their styles, keyboard, the shared selection, a circle, and an epic of 500 issues.
//   draft  Draft prompt of a ready issue: what the host is given, its answers, focus, languages and pictures.
//   setting  Planning tools in Settings: which rows the menus have, what each choice does, and that it is kept.
//   fit    280 px to a wide page, touch, three languages, long names, plain wording, forced colours, reduced motion; pictures.
//
// Synthetic SDK host and fresh Chromium only: no service, command, store, profile, model or network.
//
// Usage: node --experimental-strip-types tests/browser/beads-qa.ts --artifacts <dir> --chromium <path> [--source] [--only flow|map|draft|setting|fit]
import type nodeAssert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BeadsStore } from '../../shared/beads.ts';
import { javascriptLiteral as js } from '../../shared/javascript-literal.ts';
import { bsay } from '../../ui/shared/beads-copy.ts';
import { beadsWorld, manyRows, RELEASE_CUSTOM, releaseRows, row, STORE_ID } from './beads-fixture.ts';
import { hook, PROJECT, startBeadsPage, TREE, type BeadsPage, type Case, type Locale } from './beads-page.ts';
import { countedAssertions } from './counted-assert.ts';
import { internalCopy } from './interface-copy.ts';
import { chromiumPath } from './phone-cdp.ts';

const option = (name: string) => { const i = process.argv.indexOf(name); return i < 0 ? undefined : process.argv[i + 1]; };
const artifacts = option('--artifacts') ?? '';
if (!artifacts) throw Error('Pass --artifacts <dir>');
mkdirSync(artifacts, { recursive: true });
const only = option('--only');
if (only !== undefined && !['flow', 'map', 'draft', 'setting', 'fit'].includes(only)) throw Error('--only takes flow, map, draft, setting or fit');
const wants = (part: string) => only === undefined || only === part;
const counted = countedAssertions(), assert: typeof nodeAssert = counted.assert;
const checks: string[] = [], measurements: Record<string, unknown>[] = [];
const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

const release = (options: Parameters<typeof beadsWorld>[1] = {}, rows = releaseRows()) => beadsWorld(rows, { custom: RELEASE_CUSTOM, ...options });
const RAIL: Case = { placement: 'rail', width: 390 }, BOARD: Case = { placement: 'board', width: 1280 }, NARROW: Case = { placement: 'board-narrow', width: 390, coarse: true };
const EPIC = 'app-10', SEND = 'Send saved changes', STORE = 'Store changes made without a connection';

const page: BeadsPage = await startBeadsPage({ chromium: chromiumPath(option('--chromium')), artifacts, source: process.argv.includes('--source'), check: (ok, message) => { assert.ok(ok, message); } });
const { state } = page;
const say = (text: string) => { page.phase = text; };
const done = (what: string) => { checks.push(`${page.phase}: ${what}`); };
const idle = () => page.wait(`!d.querySelector('[data-testid$="-refresh"][aria-busy="true"]')`, 'the read is over');
/** One Refresh on the page: beside the list on the wide board, in the epic's header elsewhere. */
const again = () => hook(page.placement === 'board' ? 'beads-epics-refresh' : 'beads-epic-refresh');
async function open(at: Case, epic = EPIC) { await page.fresh(at); await page.openEntry(); await page.openEpic(epic); }

async function flow() {
  for (const at of [RAIL, BOARD, NARROW]) {
    say(`flow ${at.placement}`);
    state.world = release(); state.health = {}; state.answer = null;
    await page.fresh(at, false);
    const [trigger, entry] = at.placement === 'rail' ? ['more-trigger', 'more-beads'] : ['plans-trigger', 'board-beads'];
    // A board without entries takes its Plans menu away, at times only after the first paint: open it if it is still there.
    await page.guest(`const n=d.querySelector(${JSON.stringify(hook(trigger))});(n?.matches('button')?n:n?.querySelector('button'))?.click()`);
    await page.wait(`!d.querySelector(${JSON.stringify(hook(trigger))})||!!d.querySelector('[role="menu"]')`, 'the menu opens, or there is none');
    assert.equal(await page.present(hook(entry)), false, `${page.phase}: no entry unless the service offers it`);

    state.health = { beadsIssues: 1, openspecChanges: 1 };
    await page.fresh(at);
    assert.equal((await page.requests()).length, 0, `${page.phase}: nothing is read before the entry is chosen`);
    await page.openEntry();
    assert.deepEqual(await page.texts(hook('beads-epic-row')), ['Offline mode 2 ready 1/13 done', 'Faster search 1 ready 0/2 done'], `${page.phase}: epics with what can be picked up`);
    assert.match(await page.text(hook('beads-loose')) ?? '', /^3 issues outside any epic/, page.phase);
    await page.click(hook('beads-finished-toggle'), `d.querySelectorAll('[data-testid="beads-epic-row"]').length===3`);
    await page.click(hook('beads-finished-toggle'), `!d.querySelector('[data-testid="beads-finished"]').open`);
    await page.click(hook('beads-epics-refresh')); await idle();
    assert.equal(await page.guest(`return d.querySelector('[data-testid="beads-finished"]').open`), false, `${page.phase}: a folded group stays folded`);
    await page.openEpic(EPIC);
    if (at.placement !== 'board') assert.match((await page.focused()).name, /Offline mode/, `${page.phase}: focus is on the epic`);
    assert.equal(await page.text(hook('beads-epic-counts')), '2 ready 1/13 done', page.phase);
    assert.equal(await page.present(hook('beads-epic-state')), false, `${page.phase}: a ready epic has no chip`);

    // List: groups in order, the reason on each row, the details, and a jump that leads to the named issue.
    await page.view('list');
    assert.deepEqual(await page.texts('.ap-bd-list .ap-pgroup-h'), ['Ready · 2', 'In progress · 2', 'Waiting · 7', 'Unknown · 1', 'Outside this epic · 2', 'Done · 1'], page.phase);
    const send = page.row((await page.keyOf(SEND))!), store = page.row((await page.keyOf(STORE))!);
    assert.match(await page.text(send) ?? '', /^Send saved changes Waiting for Store changes made without a connection$/, page.phase);
    assert.match(await page.text(store) ?? '', /Finishing this releases Send saved changes.*Beads: robin/, page.phase);
    await page.click(send, `!!d.querySelector('[data-testid="beads-details"]')`);
    assert.equal(await page.guest(`return d.querySelector(${js(send)}).getAttribute('aria-expanded')`), 'true', page.phase);
    await page.click(`${hook('beads-waits')} button`, `d.querySelector(${js(store)}).getAttribute('aria-expanded')==='true'`);
    assert.match((await page.focused()).name, /^Store changes made without a connection/, `${page.phase}: the link leads to the issue`);

    // Refresh: the same epic, issue, place and focus.
    await page.guest(`d.querySelector(${js(again())}).focus();return 1`);
    const before = await page.guest<number[]>(`return [w.scrollY,...[...d.querySelectorAll('.ap-detail,.ap-plan-list')].map(n=>n.scrollTop)]`);
    await page.press('Enter'); await idle();
    await page.wait(`[...d.querySelectorAll('[role="status"],[aria-live]')].some(n=>n.textContent.includes('read again'))`, 'the end of the read is spoken');
    assert.equal((await page.focused()).id, page.placement === 'board' ? 'beads-epics-refresh' : 'beads-epic-refresh', `${page.phase}: focus stays on Refresh`);
    assert.deepEqual(await page.guest(`return [w.scrollY,...[...d.querySelectorAll('.ap-detail,.ap-plan-list')].map(n=>n.scrollTop)]`), before, `${page.phase}: nothing scrolls`);
    assert.equal(await page.guest(`return d.querySelector(${js(store)}).getAttribute('aria-expanded')`), 'true', `${page.phase}: the open issue stays open`);

    assert.equal(await page.guest(`return d.querySelectorAll('[data-testid$="-refresh"]').length`), 1, `${page.phase}: one Refresh`);

    // A read that fails in passing leaves everything where it is, with the reason above it.
    state.world = release({ store: { state: 'refused', reason: 'store-changing', version: null } });
    await page.click(again()); await page.exists(hook('beads-problem')); await idle();
    assert.equal((await page.texts(hook('beads-problem'))).length, 1, `${page.phase}: a reason is said once`);
    assert.equal(await page.guest(`return d.querySelector(${js(store)}).getAttribute('aria-expanded')`), 'true', `${page.phase}: the last reading stays`);
    // The open issue got another id.
    state.world = release({}, releaseRows().map(item => item.id === 'app-12' ? { ...row('app-92', item.title, { parent: EPIC, links: { blocks: 'app-11' } }) } : item));
    await page.click(again()); await page.exists(hook('beads-selection-gone')); await idle();
    assert.equal(await page.present(hook('beads-details')), false, page.phase);
    // Other data under the same folder.
    state.world = release({ id: { ...STORE_ID, token: 'B'.repeat(43) } });
    await page.click(again()); await page.exists(hook('beads-replaced')); await page.exists(hook('beads-epic-row'));
    assert.equal(await page.present(hook('beads-epic-header')), false, `${page.phase}: back on the list`);

    // Nothing is read by itself.
    const sent = (await page.requests()).length;
    for (let i = 0; i < 3; i++) { await page.evaluate(`qa.tick(${js(page.surface)})`); await sleep(80); }
    assert.equal((await page.requests()).length, sent, `${page.phase}: no polling`);

    // Leaving, and the other reading. Until then the plan's state and progress do not stand over the epic's.
    await page.openEpic(EPIC);
    for (const id of ['state-word', 'plan-progress']) assert.equal(await page.present(hook(id)), false, `${page.phase}: ${id} does not stand over the epic`);
    const back = at.placement === 'rail' ? 'surface-panel-back' : 'beads-back';
    await page.click(`${hook(back)} button`, `!d.querySelector('[data-testid^="beads-"]')`);
    assert.equal((await page.focused()).id, trigger, `${page.phase}: Back returns to the menu`);
    if (at.placement === 'rail') assert.equal(await page.present(hook('state-word')), true, `${page.phase}: the plan says its state again`);
    done('epics, List, Refresh, replaced data, no polling');
  }

  say('flow late replies');
  state.world = release();
  await open(RAIL);
  await page.evaluate(`qa.holds.push({tag:'late',kind:'service',path:'/v1/beads/graph'})`);
  await page.click(hook('beads-epic-refresh'), `!!d.querySelector('[data-testid="beads-epic-refresh"][aria-busy="true"]')`);
  await page.evaluate(`qa.ready('panel',{directory:${js(TREE)}})`);
  await page.exists(hook('beads-epic-row'));
  assert.equal(await page.evaluate(`qa.release('late')`), 1);
  await sleep(200);
  assert.equal(await page.present(hook('beads-epic-header')), false, 'a reply for the folder that was left paints nothing');
  await page.evaluate(`qa.context('session-other')`);
  await page.gone(hook('beads-epics-list'));
  await page.evaluate(`qa.ready('panel',{directory:${js(PROJECT)}})`);
  done('folder and session changes');

  // Another project's worktrees cannot be listed. That costs that project's worktrees only, before and after they were listed.
  const other = '/fixture/Beta', otherTree = '/fixture/Beta-tree';
  const hostLists = (answered: boolean) => page.evaluate(`(()=>{const alpha=window.__alpha??=qa.workspace;qa.workspace=q=>q.kind==='projects'?{...alpha(q),projects:[...alpha(q).projects,{id:'beta',name:'Beta',directory:${js(other)}}]}
    :q.projectId!=='beta'?alpha(q):{kind:q.kind,projectId:'beta',state:${js(answered ? 'ready' : 'error')},worktrees:${js(answered ? [{ directory: otherTree, name: 'beta-tree', branch: 'beta', status: 'ready' }] : [])},coverage:[],sessions:[]};return qa.pushWorkspace()})()`);
  for (const at of [RAIL, BOARD]) {
    say(`flow failed worktree list ${at.placement}`);
    state.world = release();
    await page.fresh(at);
    await hostLists(false);
    await page.evaluate(`qa.reload(${js(page.surface)})`);
    await page.exists(hook(at.placement === 'rail' ? 'more-trigger' : 'plans-trigger'));
    await page.openEntry();
    await page.exists(hook('beads-epic-row'));
    assert.deepEqual(JSON.parse((await page.requests())[0]!.body).listed.toSorted(), [TREE, other], `${page.phase}: the other folders are exactly what the host did list`);
    if (at.placement === 'rail') { await page.evaluate(`qa.ready('panel',{directory:${js(TREE)}})`); await page.exists(hook('beads-epic-row')); done('the other folders are read'); continue; }
    await hostLists(true);
    await page.pick(hook('beads-scope'), 'beta-tree');
    await page.openEpic(EPIC);
    await hostLists(false);
    await sleep(200);
    assert.equal(await page.text(hook('beads-epic-name')), 'Offline mode', `${page.phase}: a list that failed later proves nothing gone`);
    assert.equal(await page.present(hook('beads-unavailable')), false, page.phase);
    done('the other folders are read, and nothing listed before is called gone');
  }

  say('flow nothing to show');
  const refusals: [BeadsStore, RegExp][] = [
    [{ state: 'none' }, /does not use Beads/], [{ state: 'refused', reason: 'command-not-found', version: null }, /Install Beads/],
    [{ state: 'refused', reason: 'version-not-tested', version: '1.9.7' }, /bd 1\.9\.7 is not supported yet/], [{ state: 'refused', reason: 'store-too-large', version: null }, /too large/],
  ];
  for (const [store, words] of refusals) {
    state.world = release({ store });
    await page.fresh(RAIL); await page.openEntry();
    assert.match(await page.text(`${hook('beads-none')},${hook('beads-problem')}`) ?? '', words);
    assert.equal(await page.present(hook('beads-epic-row')), false);
    // The wide board does not ask for a choice there is not.
    await page.fresh(BOARD); await page.openEntry();
    assert.match(await page.text(`${hook('beads-none')},${hook('beads-problem')}`) ?? '', words);
    assert.equal(await page.present('.ap-detail'), false, `${page.phase}: nothing to choose, so no place for it`);
  }
  state.world = release({ reasons: ['request-timed-out'] });
  await open(RAIL); await page.view('list');
  assert.ok((await page.texts('.ap-bd-list .ap-pgroup-h')).every(text => !/^(Ready|Waiting)/.test(text)), 'nothing is called ready or waiting when that could not be read');
  await page.exists(hook('beads-problem'));
  done('refusals and an unproven reading');
}

/** Gives the frame another width and waits until the map has measured it. */
async function resize(by: number): Promise<void> {
  const width = await page.guest<number>(`return d.querySelector('.ap-map-stage .ap-map-canvas').clientWidth`);
  await page.evaluate(`frame(${js(page.surface)}).style.width='${page.width + by}px'`);
  await page.wait(`d.querySelector('.ap-map-stage .ap-map-canvas').clientWidth!==${width}`, 'the map has another width');
  await sleep(150);
}

async function map() {
  for (const at of [RAIL, BOARD]) {
    say(`map ${at.placement}`);
    state.world = release();
    await open(at); await page.exists('.ap-map-card');
    const drawn = await page.guest<{ cards: Record<string, { mark: string; outside: boolean; key: string }>; edges: [string, string, string][] }>(`const cards={},names={};for(const n of d.querySelectorAll('.ap-map-card')){const t=n.getAttribute('aria-label').split('.')[0];names[n.dataset.task]=t;cards[t]={mark:n.dataset.mark,outside:'outside' in n.dataset,key:n.dataset.task}}
      return {cards,edges:[...d.querySelectorAll('.ap-map-svg .ap-map-edge,.ap-map-viewport .ap-map-edge')].map(e=>[names[e.dataset.from],names[e.dataset.to],e.dataset.arrowStyle||'plain'])}`);
    assert.equal(Object.keys(drawn.cards).length, 15, `${page.phase}: every issue has a card`);
    assert.deepEqual([drawn.cards[STORE]!.mark, drawn.cards[SEND]!.mark, drawn.cards['Move the test servers']!.outside, drawn.cards[SEND]!.outside], ['ready', 'waiting', true, false], page.phase);
    const has = (from: string, to: string, style: string) => assert.ok(drawn.edges.some(edge => edge[0] === from && edge[1] === to && edge[2] === style), `${page.phase}: ${from} to ${to}, ${style}, in ${JSON.stringify(drawn.edges)}`);
    has(STORE, SEND, 'plain'); has('Turn it on for everyone', 'Go back to the old sync', 'conditional'); has(SEND, 'Write the help page', 'children');
    assert.ok(!drawn.edges.some(edge => edge[0] === 'Offline mode'), `${page.phase}: nesting is not an arrow`);
    assert.equal((await page.texts(`${hook('map-legend')} li`)).length, 2, `${page.phase}: both other styles are named`);

    // Keyboard: into the map, along the arrows, open, a jump in the details, close.
    await page.guest(`d.querySelector('.ap-map-card[data-task=${js(drawn.cards[STORE]!.key)}]').focus();return 1`);
    await page.press('Enter');
    await page.exists(hook('map-inspector'));
    assert.equal(await page.guest(`return d.querySelector('[data-testid="map-inspector"]').dataset.selected`), drawn.cards[STORE]!.key, page.phase);
    // Another size measures the map again. What the reader opened or closed on the map since its last full paint stands.
    await resize(-24);
    assert.equal(await page.guest(`return d.querySelector('[data-testid="map-inspector"]')?.dataset.selected??null`), drawn.cards[STORE]!.key, `${page.phase}: another size keeps the selection`);
    await page.press('Escape'); await page.gone(hook('map-inspector'));
    await resize(0);
    assert.equal(await page.present(hook('map-inspector')), false, `${page.phase}: and does not open it again`);
    await page.guest(`d.querySelector('.ap-map-card[data-task=${js(drawn.cards[STORE]!.key)}]').focus();return 1`); await page.press('Enter'); await page.exists(hook('map-inspector'));
    assert.match(await page.text(hook('beads-releases')) ?? '', /Finishing this releases Send saved changes/, page.phase);
    await page.guest(`d.querySelector('[data-testid="beads-releases"] button').focus();return 1`);
    await page.press('Enter');
    await page.wait(`d.querySelector('[data-testid="map-inspector"]')?.dataset.selected===${js(drawn.cards[SEND]!.key)}`, 'the link selects the named issue');
    assert.equal((await page.focused()).key, drawn.cards[SEND]!.key, `${page.phase}: and moves focus to its card`);
    await page.view('list');
    assert.equal(await page.guest(`return d.querySelector('[data-testid="beads-row"][aria-expanded="true"]')?.dataset.focusKey`), drawn.cards[SEND]!.key, `${page.phase}: List has the same issue open`);
    await page.click(page.row(drawn.cards[STORE]!.key), `!!d.querySelector('[data-testid="beads-details"]')`);
    await page.view('map');
    await page.wait(`d.querySelector('[data-testid="map-inspector"]')?.dataset.selected===${js(drawn.cards[STORE]!.key)}`, 'and Map follows List');
    await page.guest(`d.querySelector('.ap-map-card[data-task=${js(drawn.cards[STORE]!.key)}]').focus();return 1`);
    // A Refresh keeps the selected card, focus and the place of the map.
    const stood = await page.guest<string>(`return d.querySelector('.ap-map-stage .ap-map-canvas')?.querySelector('[style*="transform"]')?.style.transform??''`);
    await page.guest(`d.querySelector(${js(again())}).click();return 1`); await idle();
    assert.equal((await page.focused()).key, drawn.cards[STORE]!.key, `${page.phase}: focus stays on the card`);
    assert.equal(await page.guest(`return d.querySelector('.ap-map-stage .ap-map-canvas')?.querySelector('[style*="transform"]')?.style.transform??''`), stood, `${page.phase}: the map does not move`);
    await page.press('Escape');
    await page.gone(hook('map-inspector'));
    assert.ok(await page.present(hook('beads-map')), `${page.phase}: Escape closes the details, not the panel`);
    done('cards, arrows, keyboard, selection, Refresh');
  }

  say('map circle');
  state.world = beadsWorld([row('c-1', 'Round trip', { issue_type: 'epic' }), row('c-2', 'One', { parent: 'c-1', links: { blocks: 'c-3' } }), row('c-3', 'Two', { parent: 'c-1', links: { blocks: 'c-2' } })]);
  await open(RAIL, 'c-1');
  await page.exists(hook('beads-map-note'));
  await page.click(`${hook('beads-open-list')} button`, `!!d.querySelector('[data-testid="beads-list"]')`);
  assert.equal((await page.texts(hook('beads-row'))).length, 2);
  done('a circle leads to List');

  say('map 500 issues');
  state.world = beadsWorld(manyRows(500));
  await open(BOARD, 'big-0');
  await page.wait(`d.querySelectorAll('.ap-map-card').length===499`, 'every card is drawn');
  const timing = await page.guest<Record<string, number>>(`const time=f=>{const t=w.performance.now();f();d.body.offsetHeight;return Math.round(w.performance.now()-t)};
    const cards=[...d.querySelectorAll('.ap-map-card')];return {select:time(()=>cards[200].click()),another:time(()=>d.querySelectorAll('.ap-map-card')[260].click())}`);
  const listed = await page.evaluate<number>(`(async()=>{const w=frame('page').contentWindow,d=w.document,t=w.performance.now();d.querySelector('[data-testid="plan-view-list"] button').click();while(!d.querySelector('[data-testid="beads-list"]'))await new Promise(r=>w.requestAnimationFrame(r));d.body.offsetHeight;return Math.round(w.performance.now()-t)})()`);
  const opened = await page.evaluate<number>(`(async()=>{const w=frame('page').contentWindow,d=w.document,t=w.performance.now();const n=d.querySelector('[data-testid="beads-row"][aria-expanded="false"]'),key=n.dataset.focusKey;n.click();while(d.querySelector('[data-testid="beads-row"][aria-expanded="true"]')?.dataset.focusKey!==key)await new Promise(r=>w.requestAnimationFrame(r));d.body.offsetHeight;return Math.round(w.performance.now()-t)})()`);
  measurements.push({ issues: 500, ...timing, listed, opened });
  // Generous: the figures are for the record; the limit only catches work that grows with the square of the issues.
  for (const [what, ms] of Object.entries({ ...timing, listed, opened })) assert.ok(ms < 1500, `500 issues, ${what}: ${ms} ms`);
  done(`500 issues ${JSON.stringify({ ...timing, listed, opened })}`);
}

const LONG = 'Rebuild-the-very-long-synchronisation-pipeline-identifier-without-any-break and then check that it still holds together on a narrow screen';
const longRows = () => releaseRows().map(item => item.id === 'app-12' ? { ...item, title: LONG, assignee: 'a-person-with-a-remarkably-long-name-in-beads' } : item.id === EPIC ? { ...item, title: `Offline mode ${LONG}` } : item);
/** Nothing leaves the frame and nothing is cut without an ellipsis. */
const fits = (selector: string) => page.guest<string[]>(`const out=[],vw=w.innerWidth;if(d.documentElement.scrollWidth>vw+1)out.push('the page scrolls sideways '+d.documentElement.scrollWidth+'>'+vw);
  for(const n of d.querySelectorAll(${js(selector)})){if(n.closest('.ap-map-viewport')||n.closest('.ap-sr'))continue;const r=n.getBoundingClientRect(),cs=w.getComputedStyle(n);if(r.width<=1||r.height<=1||cs.visibility==='hidden')continue;const id=String(n.dataset.testid||n.className||n.tagName).slice(0,48);
    if(r.right>vw+1||r.left<-1)out.push(id+' outside '+Math.round(r.left)+'..'+Math.round(r.right));
    if(/(hidden|clip)/.test(cs.overflowX)&&n.clientWidth>0&&n.scrollWidth>n.clientWidth+1&&cs.textOverflow!=='ellipsis')out.push(id+' cut '+n.scrollWidth+'>'+n.clientWidth)}return out`);
const PARTS = '.ap-beads, .ap-beads *';
/** The names in a card's own lines end inside it. */
const cardsFit = () => page.guest<string[]>(`const z=n=>n.getBoundingClientRect();return [...d.querySelectorAll('.ap-map-card')].flatMap(n=>[...n.querySelectorAll('*')].filter(p=>z(p).width>1&&(z(p).right>z(n).right+1||z(p).bottom>z(n).bottom+1)).map(p=>p.className+' in '+n.getAttribute('aria-label').slice(0,40)))`);
/** Titles that show part of a line: squeezed by the words below them. */
const squeezed = () => page.guest<string[]>(`return [...d.querySelectorAll('.ap-map-card-title')].filter(n=>{const lines=n.clientHeight/parseFloat(getComputedStyle(n).lineHeight);return Math.abs(lines-Math.round(lines))>.1}).map(n=>n.textContent.slice(0,40))`);
/** Items that start a wrapped line and still draw their "·" outside it. */
const strayDots = () => page.guest<string[]>(`return [...d.querySelectorAll('.ap-beads .ap-meta')].flatMap(m=>{let bottom=-Infinity;return [...m.children].filter(n=>{const r=n.getBoundingClientRect(),start=r.top>=bottom-1;bottom=start?r.bottom:Math.max(bottom,r.bottom);return start&&!n.hasAttribute('data-line-start')&&n!==m.firstElementChild}).map(n=>n.textContent)})`);
const small = () => page.guest<string[]>(`return [...d.querySelectorAll('.ap-beads :is(button,summary)')].filter(n=>n.getClientRects().length&&!n.closest('.ap-map-viewport')&&!n.closest('.ap-info')).map(n=>[n.closest('[data-testid]')?.dataset.testid+':'+n.textContent.trim().slice(0,20),n.getBoundingClientRect().height]).filter(([,h])=>h<43.5).map(x=>x.join(' '))`);

/** Draft prompt: exactly one append to the composer for each press, its three answers, and focus that stays. */
async function draft() {
  const PROMPT = `${hook('beads-draft-prompt')} button`, NOTICE = hook('beads-draft-notice'), sent = () => page.evaluate<{ text: string; mode: string }[]>('window.__drafts');
  /** `answer`: the host adds the draft, refuses it, or never says. */
  const host = (answer: 'added' | 'refused' | 'silent') => page.evaluate(`(()=>{window.__drafts??=[];qa.answer=(s,m,to)=>{if(m.type!=='compose')return false;window.__drafts.push({text:m.payload.text,mode:m.payload.mode});${answer === 'added' ? 'to.result()' : answer === 'refused' ? 'to.reject()' : ''};return true};return true})()`);
  const cases: Case[] = [{ placement: 'rail', width: 380, height: 900, dark: true }, { placement: 'rail', width: 280, height: 900, locale: 'ru', coarse: true }, { placement: 'board', width: 1360, height: 900 }, { placement: 'board-narrow', width: 390, height: 844, coarse: true, locale: 'zh-CN' }];
  for (const at of cases) {
    const locale = at.locale ?? 'en', text = bsay('draftText', locale, { id: 'app-12' }), name = `draft-${at.placement}-${at.width}-${locale}`;
    say(`draft ${at.placement} ${at.width} ${locale}`);
    state.world = release(); state.answer = null; state.health = { beadsIssues: 1 };
    await open(at); await host('added');
    const store = (await page.keyOf(STORE))!, send = (await page.keyOf(SEND))!, reads = (await page.requests()).length;
    const fitting = async (what: string) => {
      await sleep(150);
      assert.deepEqual(await fits(PARTS), [], `${page.phase}: ${what} fits`);
      if (at.coarse) assert.deepEqual(await small(), [], `${page.phase}: ${what} can be pressed by a finger`);
    };
    // Map: a waiting issue has no draft, a ready one has it, by keyboard.
    await page.guest(`d.querySelector('.ap-map-card[data-task="${send}"]').click();return 1`); await page.exists(hook('map-inspector'));
    assert.equal(await page.present(hook('beads-draft')), false, `${page.phase}: a waiting issue offers none`);
    await page.guest(`d.querySelector('.ap-map-card[data-task="${store}"]').click();return 1`); await page.exists(PROMPT);
    await page.guest(`d.querySelector(${js(PROMPT)}).focus();return 1`); await page.press('Enter');
    await page.wait(`d.querySelector(${js(NOTICE)})?.textContent.length>0`, 'the result is shown');
    assert.deepEqual(await sent(), [{ text, mode: 'append' }], `${page.phase}: the host is given the sentence once, to append`);
    assert.equal((await page.focused()).id, 'beads-draft-prompt', `${page.phase}: focus stays on the button`);
await page.wait(`[...d.querySelectorAll('[role="status"],[aria-live]')].some(n=>n.textContent===d.querySelector(${js(NOTICE)}).textContent)`, 'the result is spoken');
    // Another size draws the map again under the focused button.
    await resize(-16); await sleep(150);
    assert.equal((await page.focused()).id, 'beads-draft-prompt', `${page.phase}: also when the map is measured again`);
    await resize(0); await sleep(150);
    await fitting('Map with a draft');
    await page.guest(`d.querySelector(${js(PROMPT)}).scrollIntoView({block:'center'});return 1`); await page.shot(`${name}-map-added`);
    // List shows the same issue and the same result; pressing again is a new draft, refused this time.
    await page.view('list'); await page.exists(PROMPT);
    await page.guest('w.scrollTo(0,0);return 1'); await fitting('List with a draft'); await page.shot(`${name}-list-added`);
    await host('refused');
    await page.click(PROMPT, `!!d.querySelector('[data-testid="beads-draft-text"]')`);
    assert.equal(await page.guest(`return d.querySelector('[data-testid="beads-draft-text"]').value`), text, `${page.phase}: the same text to copy`);
    await page.click(again()); await idle();
    assert.equal(await page.guest(`return d.querySelector('[data-testid="beads-draft-text"]')?.value??null`), text, `${page.phase}: a Refresh keeps it`);
    await page.guest('w.scrollTo(0,0);return 1'); await fitting('a refused draft'); await page.shot(`${name}-list-refused`);
    assert.equal((await sent()).length, 2, `${page.phase}: nothing is tried again by itself`);
    const COPIED = hook('beads-draft-copy-status');
    await page.evaluate('hostClipboard.copied=[];true');
    await page.click(`${hook('beads-draft-copy')} button`, `!!d.querySelector(${js(COPIED)})?.textContent`);
    assert.deepEqual(await page.evaluate('hostClipboard.copied'), [text], `${page.phase}: Copy gives the host exactly that text`);
    await page.evaluate('hostClipboard.refuse=true'); await page.click(`${hook('beads-draft-copy')} button`, `d.activeElement===d.querySelector('[data-testid="beads-draft-text"]')`);
    assert.equal(await page.guest(`const t=d.activeElement;return t.value.slice(t.selectionStart,t.selectionEnd)`), text, `${page.phase}: a refused copy selects the text`);
    await page.evaluate('hostClipboard.refuse=false;true');
    // The host is still thinking: the button says so and a second press does nothing.
    await host('silent');
    await page.click(PROMPT, `d.querySelector('[data-testid="beads-draft"]').getAttribute('aria-busy')==='true'`);
    await page.click(PROMPT); await sleep(80);
    assert.equal((await sent()).length, 3, `${page.phase}: one draft at a time`);
    // An issue that waits has none in List either, and coming back shows no old result.
    await page.click(page.row(send), `d.querySelector(${js(page.row(send))})?.getAttribute('aria-expanded')==='true'`);
    assert.equal(await page.present(hook('beads-draft')), false, page.phase);
    await page.click(page.row(store), `!!d.querySelector(${js(PROMPT)})`);
    assert.equal(await page.text(NOTICE), '', page.phase);
    assert.equal((await page.requests()).length, reads + (page.placement === 'board' ? 2 : 1), `${page.phase}: a draft reads nothing; only Refresh did`);
    done('one append for each press, three answers, focus');
  }
  say('draft, an id a draft cannot carry');
  state.world = release({}, [...releaseRows(), row('--json', 'An issue with an odd id', { parent: EPIC })]);
  await open({ placement: 'rail', width: 280, height: 900 }); await page.view('list');
  await page.click(page.row((await page.keyOf('An issue with an odd id'))!), `!!d.querySelector('[data-testid="beads-draft-none"]')`);
  assert.equal(await page.present(hook('beads-draft-prompt')), false, page.phase);
  assert.deepEqual(await fits(PARTS), [], `${page.phase} fits`);
  await page.guest(`d.querySelector('[data-testid="beads-draft-none"]').scrollIntoView({block:'center'});return 1`); await page.shot('draft-rail-280-odd-id');
  done('says why there is none');
}

/** Planning tools: Automatic, Always show and Hide, as a person uses them. */
async function setting() {
  const TOOLS = '/v1/planning-tools', OPEN = '[role="menu"]:not([hidden])', menu = `!!d.querySelector('${OPEN}')`;
  const inMenu = (id: string) => `!!d.querySelector('${OPEN} [data-menu-id="${id}"]')`;
  for (const at of [RAIL, BOARD, NARROW]) {
    const rail = at.placement === 'rail', trigger = hook(rail ? 'more-trigger' : 'plans-trigger');
    const rows = { openspec: hook(rail ? 'more-openspec' : 'board-openspec'), beads: hook(rail ? 'more-beads' : 'board-beads') };
    const choice = (tool: string, value: string) => `${OPEN} [data-menu-id="planning-${tool}-${value}"]`;
    /** The entries the closed menu would show; a board without any may have no Plans menu. */
    const shown = async () => {
      if (!await page.present(trigger)) return [];
      await page.click(trigger, menu);
      const found = await page.guest<string[]>(`return ${js(Object.entries(rows))}.filter(([,s])=>d.querySelector('${OPEN} '+s)).map(([id])=>id)`);
      await page.press('Escape'); await page.gone(OPEN);
      return found;
    };
    const until = async (expected: string[], what: string) => { let last: string[] = []; for (let i = 0; i < 40; i++) { last = await shown(); if (last.join() === expected.join()) return; await sleep(100); } assert.deepEqual(last, expected, `${page.phase}: ${what}`); };
    const settings = async () => {
      if (rail) { await page.click(trigger, inMenu('settings')); await page.click(`${OPEN} [data-menu-id="settings"]`, inMenu('planning-tools')); }
      else await page.click(hook('settings-trigger'), inMenu('planning-tools'));
      await page.click(`${OPEN} [data-menu-id="planning-tools"]`, `!!d.querySelector(${js(choice('beads', 'auto'))})`);
    };
    /** The rows follow a choice once the device has kept it. */
    const saved = async (tool: string, value: string) => { for (let i = 0; !await page.evaluate(`[...qa.maps.values()].some(m=>m.get('planning-tool-${tool}.v1')?.choice===${js(value)})`); i++) { assert.ok(i < 60, `${page.phase}: ${tool} ${value} is saved`); await sleep(50); } await sleep(50); };
    const choose = async (tool: string, value: string) => { await settings(); await page.click(choice(tool, value)); await page.gone(choice(tool, value)); await saved(tool, value); };

    say(`setting ${at.placement}`);
    state.world = release(); state.answer = null; state.uses = { beads: [PROJECT] };
    state.health = { beadsIssues: 1, openspecChanges: 1, planningTools: 1 };
    await page.fresh(at);
    await until(['beads'], 'Automatic shows only what the project uses');
    assert.equal((await page.requests()).length, 0, `${page.phase}: no issue is read for that`);
    // The page holds the rail and the board, which ask each for itself: the session's folder, and every listed one.
    const folders = rail ? [PROJECT] : [PROJECT, TREE], asked = async () => (await page.requests(TOOLS)).map(q => JSON.parse(q.body)).filter(q => q.directories.length === folders.length);
    assert.deepEqual(await asked(), [{ directories: folders, tools: ['openspec', 'beads'] }], `${page.phase}: one look, at the listed folders only`);
    for (let i = 0; i < 3; i++) { await page.evaluate(`qa.tick(${js(page.surface)})`); await sleep(60); }
    assert.equal((await asked()).length, 1, `${page.phase}: an ordinary refresh does not look again`);

    await settings();
    assert.deepEqual(await page.guest(`return [...d.querySelectorAll('${OPEN} [role="menuitemradio"]')].map(n=>[n.getAttribute('aria-label'),n.getAttribute('aria-checked')])`), ['OpenSpec changes', 'Beads issues'].flatMap(name => [[`Automatic: ${name}`, 'true'], [`Always show: ${name}`, 'false'], [`Hide: ${name}`, 'false']]), page.phase);
    assert.deepEqual(await page.texts('.ap-more-heading'), ['OpenSpec changes', 'Beads issues'], page.phase);
    assert.equal(await page.guest(`const m=d.querySelector('[role="menu"]:not([hidden])').getBoundingClientRect();return m.left>=0&&m.right<=w.innerWidth+1&&m.top>=0`), true, `${page.phase}: the menu fits`);
    await page.shot(`setting-${at.placement}-light`);
    await page.press('Escape'); await page.gone(OPEN);
    await choose('beads', 'hide'); await until([], 'Hide takes the row away');
    await choose('openspec', 'show'); await until(['openspec'], 'Always show shows a tool nobody uses');
    await settings();
    assert.equal(await page.guest(`return d.querySelector(${js(choice('beads', 'hide'))}).getAttribute('aria-checked')`), 'true', page.phase);
    await page.press('Escape'); await page.gone(OPEN);
    await choose('beads', 'auto'); await choose('openspec', 'auto'); await until(['beads'], 'Automatic again');

    // A row whose tool is hidden while its reading is open stays until the reading is left; then focus is not lost.
    await page.openEntry();
    await choose('beads', 'hide');
    assert.equal(await page.present(hook('beads-epics-list')), true, `${page.phase}: the open reading stays`);
    const back = hook(rail ? 'surface-panel-back' : 'beads-back');
    await page.click(`${back} button`, `!d.querySelector('[data-testid="beads-epics-list"]')`);
    assert.equal((await page.focused()).id, rail ? 'more-trigger' : 'plan-list-heading', `${page.phase}: focus is on More, or on the list's heading when the menu has gone`);
    await until([], 'left, the hidden tool has no row');
    done('automatic, always show and hide');
  }

  // An older service says nothing about use, so nothing is hidden and nothing is asked.
  say('setting, a service without the look');
  state.uses = {}; state.health = { beadsIssues: 1, openspecChanges: 1 };
  await page.fresh(RAIL);
  for (let i = 0; !await page.evaluate(`qa.storageLog.some(q=>q.surface==='panel'&&q.key==='planning-tool-beads.v1')`); i++) { assert.ok(i < 60, `${page.phase}: the choices are read`); await sleep(50); }
  await sleep(100);
  await page.click(hook('more-trigger'), menu);
  assert.equal(await page.present(`${OPEN} ${hook('more-openspec')}`) && await page.present(`${OPEN} ${hook('more-beads')}`), true, page.phase);
  assert.equal((await page.requests(TOOLS)).length, 0, page.phase);
  for (const [locale, dark] of [['ru', false], ['zh-CN', true], ['en', true]] as const) {
    say(`setting in ${locale}`);
    state.uses = { beads: [PROJECT] }; state.health = { beadsIssues: 1, openspecChanges: 1, planningTools: 1 };
    await page.fresh({ placement: 'rail', width: 280, coarse: true, locale, dark });
    await page.click(hook('more-trigger'), inMenu('settings')); await page.click(`${OPEN} [data-menu-id="settings"]`, inMenu('planning-tools'));
    await page.click(`${OPEN} [data-menu-id="planning-tools"]`, inMenu('planning-beads-hide'));
    assert.equal(await page.guest(`const m=d.querySelector('[role="menu"]:not([hidden])');const r=m.getBoundingClientRect();return r.left>=0&&r.right<=w.innerWidth+1&&m.scrollWidth<=m.clientWidth+1`), true, `${page.phase}: the menu fits 280 px`);
    await sleep(150); await page.shot(`setting-rail-280-${locale}-${dark ? 'dark' : 'light'}`);
  }
  state.health = { beadsIssues: 1 };
}

async function fit() {
  const literals = [...longRows().flatMap(item => [item.title, item.id]), 'robin', 'sam'];
  const cases: Case[] = [{ placement: 'rail', width: 280 }, { placement: 'rail', width: 360, coarse: true }, { placement: 'board-narrow', width: 320, coarse: true }, { placement: 'board', width: 1280 }];
  for (const at of cases) for (const locale of ['en', 'ru', 'zh-CN'] as Locale[]) {
    say(`fit ${at.placement} ${at.width} ${locale}`);
    state.world = release({}, longRows());
    await page.fresh({ ...at, locale }); await page.openEntry();
    const check = async (what: string) => {
      await sleep(120);
      assert.deepEqual(await fits(PARTS), [], `${page.phase}: ${what} fits`);
      if (at.coarse) assert.deepEqual(await small(), [], `${page.phase}: ${what} can be pressed by a finger`);
      const words = await page.guest<string>(`return [...d.querySelectorAll('.ap-beads')].map(n=>n.innerText+' '+[...n.querySelectorAll('[aria-label]')].map(x=>x.getAttribute('aria-label')).join(' ')).join(' ')`);
      assert.deepEqual(internalCopy(words, literals), [], `${page.phase}: plain words in ${what}`);
      if (locale !== 'en') assert.ok(!words.includes(bsay('sectionReleases', 'en')) && !words.includes('Waiting for'), `${page.phase}: ${what} is translated`);
    };
    await check('the list of epics');
    await page.openEpic(EPIC); await page.exists('.ap-map-card');
    await check('Map');
    assert.deepEqual(await cardsFit(), [], `${page.phase}: the words of a card stay in it`);
    assert.deepEqual(await squeezed(), [], `${page.phase}: a title shows whole lines`);
    const cut = await page.guest<string[]>(`return [...d.querySelectorAll('.ap-map-card[data-mark="waiting"]')].filter(n=>{const word=n.querySelector('.ap-map-card-word');
      const free=!n.querySelector('.ap-map-card-prerequisite')||n.querySelector('.ap-map-card-title').clientHeight<30;return free&&word.clientHeight<20&&word.scrollWidth>word.clientWidth+1}).map(n=>n.getAttribute('aria-label').slice(0,60))`);
    assert.deepEqual(cut, [], `${page.phase}: a reason uses its second line before it is cut`);
    const key = (await page.keyOf(LONG.slice(0, 20)))!;
    await page.guest(`d.querySelector('.ap-map-card[data-task="${key}"]').click();return 1`);
    await page.exists(hook('map-inspector')); await check('Map with details');
    await page.view('list'); await page.exists(hook('beads-details')); await check('List');
    done('long names, plain words');
  }

  for (const at of [RAIL, BOARD]) {
    say(`fit forced colours ${at.placement}`);
    state.world = release();
    await page.media({ 'forced-colors': 'active', 'prefers-reduced-motion': 'reduce' });
    try {
      await open(at); await page.exists('.ap-map-card');
      const look = await page.guest<{ marks: string[]; border: number; styles: string[]; running: number }>(`return {marks:[...new Set([...d.querySelectorAll('.ap-map-card')].map(n=>n.dataset.mark))],border:parseFloat(w.getComputedStyle(d.querySelector('.ap-map-card')).borderTopWidth),
        styles:[...new Set([...d.querySelectorAll('.ap-map-edge')].map(n=>w.getComputedStyle(n).strokeDasharray))],running:d.getAnimations().filter(a=>a.playState==='running').length}`);
      assert.ok(look.border >= 1 && look.styles.length >= 3, `${page.phase}: cards and arrow styles differ without colour ${JSON.stringify(look)}`);
      assert.equal(look.running, 0, `${page.phase}: nothing moves`);
      await page.view('list');
      await page.guest(`d.querySelector('[data-testid="beads-row"]').focus();return 1`); await page.press('Tab');
      const ring = await page.guest<{ id: string; style: string }>(`const n=d.activeElement;return {id:n.dataset.testid,style:w.getComputedStyle(n).outlineStyle}`);
      assert.ok(ring.id === 'beads-row' && ring.style !== 'none', `${page.phase}: focus is visible ${JSON.stringify(ring)}`);
      done('forced colours, reduced motion');
    } finally { await page.media({ 'forced-colors': 'none', 'prefers-reduced-motion': 'no-preference' }); }
  }

  const pictures: Case[] = [{ placement: 'board', width: 1360, height: 900 }, { placement: 'rail', width: 380, height: 900, dark: true }, { placement: 'rail', width: 280, height: 900 }];
  for (const at of pictures) {
    say(`pictures ${at.placement} ${at.width}`);
    state.world = release();
    const name = `${at.placement}-${at.width}-${at.dark ? 'dark' : 'light'}`;
    await page.fresh(at); await page.openEntry(); await page.shot(`${name}-epics`);
    await page.openEpic(EPIC); await sleep(300); assert.deepEqual(await squeezed(), [], `${page.phase}: a title shows whole lines`); await page.shot(`${name}-map`);
    const key = (await page.keyOf(SEND))!;
    await page.guest(`d.querySelector('.ap-map-card[data-task="${key}"]').click();return 1`); await page.exists(hook('map-inspector')); await sleep(200); await page.shot(`${name}-map-selected`);
    await page.view('list'); await sleep(200); await page.shot(`${name}-list-selected`);
    await page.click(page.row(key)); await page.guest('w.scrollTo(0,0);return 1'); await sleep(200); await page.shot(`${name}-list`);
  }
  // What a reader meets when there is nothing, or not everything, to show.
  const single = [row('one-1', 'Update the licence year'), row('one-2', 'Answer the open questions')];
  const states: [string, ReturnType<typeof beadsWorld>, string | null, string | null][] = [
    ['no-beads', release({ store: { state: 'none' } }), null, null],
    ['no-epics', beadsWorld(single), null, null],
    ['bd-not-tested', release({ store: { state: 'refused', reason: 'version-not-tested', version: '1.9.7' } }), null, null],
    ['data-elsewhere', release({ store: { state: 'refused', reason: 'store-outside-projects', version: null } }), null, null],
    ['data-in-main-checkout', release({ location: 'main-checkout' }), null, null],
    ['states-not-proven', release({ reasons: ['request-timed-out'] }), EPIC, null],
    ['more-epics-than-shown', release({ reasons: ['too-many-roots'] }), null, null],
    ['unknown-state', release(), EPIC, 'Go back to the old sync'],
  ];
  for (const [index, [name, world, epic, title]] of states.entries()) for (const at of [{ placement: 'rail', width: 380, height: 620, dark: index % 2 === 0 }, { placement: 'board', width: 1360, height: 620 }] as Case[]) {
    say(`pictures ${name} ${at.placement}`);
    state.world = world;
    await page.fresh(at); await page.openEntry();
    if (epic) { await page.openEpic(epic); await page.view('list'); }
    if (title) { await page.click(page.row((await page.keyOf(title))!), `!!d.querySelector('[data-testid="beads-details"]')`); await page.exists(hook('beads-why')); }
    await sleep(200);
    assert.deepEqual(await fits(PARTS), [], `${page.phase} fits`);
    assert.deepEqual(await strayDots(), [], `${page.phase}: no separator starts a line`);
    if (name === 'states-not-proven') assert.match((await page.texts(hook('beads-epic-counts')))[0]!, /1\/13/, `${page.phase}: the epic and the list count alike`);
    await page.shot(`state-${name}-${at.placement}-${at.dark ? 'dark' : 'light'}`);
  }
}

try {
  if (wants('flow')) await flow();
  if (wants('map')) await map();
  if (wants('draft')) await draft();
  if (wants('setting')) await setting();
  if (wants('fit')) await fit();
  assert.deepEqual(page.errors, [], 'no browser errors');
  writeFileSync(join(artifacts, 'beads-results.json'), `${JSON.stringify({ chromium: page.browser.version, assertions: counted.count(), checks, measurements }, null, 2)}\n`);
  console.log(`Beads rendered QA passed (${checks.length} cases, ${counted.count()} assertions).`);
} catch (error) {
  console.error(`Beads rendered QA phase: ${page.phase}`);
  await page.shot('failure').catch(() => {});
  throw error;
} finally { await page.stop(); }
