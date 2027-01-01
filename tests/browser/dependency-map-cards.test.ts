// What a map draws, on the fake page: cards, the key, the row under the canvas, an earlier moment shown in place,
// supplied cards with ticks and numbers, and the small picture of a map.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { graphItems } from '../../shared/plan-graph.ts';
import { BASE_WIDTH, MapArrangement } from '../../ui/shared/dependency-map-arrange.ts';
import { CARD_METRICS, whoBadge } from '../../ui/shared/dependency-map-drawing.ts';
import { DependencyMapInteraction, type MapInteractionEvent } from '../../ui/shared/dependency-map-interaction.ts';
import { DependencyMapLayout } from '../../ui/shared/dependency-map-layout.ts';
import type { DependencyMapViewInput, MapMoment } from '../../ui/shared/dependency-map-reading.ts';
import { missingMapPreviewFocus, preserveMapFocus } from '../../ui/shared/dependency-map-speech.ts';
import { createSuppliedMapFrame } from '../../ui/shared/dependency-map-supplied-frame.ts';
import type { SuppliedMapCard, SuppliedMapModel } from '../../ui/shared/dependency-map-supplied.ts';
import { createDependencyMapView } from '../../ui/shared/dependency-map-view.ts';
import { mapMini } from '../../ui/shared/map-mini.ts';
import { deriveDependencies } from '../../shared/dependency-derivation.ts';
import type { ItemView } from '../../ui/shared/model.ts';
import { createPage, type FakeElement } from './fake-page.ts';

type Page = ReturnType<typeof createPage>;
const GLOBALS = ['document', 'window', 'HTMLElement', 'HTMLButtonElement', 'HTMLDetailsElement', 'HTMLSelectElement', 'HTMLInputElement', 'HTMLStyleElement', 'Node', 'Element', 'CSS', 'getComputedStyle', 'matchMedia', 'innerHeight', 'innerWidth', 'requestAnimationFrame', 'cancelAnimationFrame', 'ResizeObserver', 'addEventListener', 'removeEventListener'];
const item = (id: string, title: string, status: ItemView['status'], dependencies: string[] = [], more: Partial<ItemView> = {}): ItemView => ({ id, title, kind: 'task', status, dependencies, ...more });
const ITEMS = [
  item('a', 'Collect notes', 'done'), item('b', 'Draft text', 'working', ['a']), item('c', 'Check links', 'blocked', ['a']),
  item('d', 'Add pictures', 'pending', ['a']), item('e', 'Publish', 'pending', ['b', 'c']),
];

/** The canvas ends a paint in a microtask: a test waits for it before its page goes. */
const settled = () => new Promise<void>(resolve => setImmediate(resolve));

/** Every element in order with its attributes, whatever order they were set in. */
const drawn = (root: { innerHTML: string }) => root.innerHTML.split(/(?=<)/).map(tag => tag.replace(/^<([^ >]+)((?: [^>]*?)?)>/, (_all, name: string, rest: string) => `<${name} ${(rest.match(/[^ =]+(?:="[^"]*")?/g) ?? []).sort().join(' ')}>`));

/** One plan map on the page, with its real controller. `paint` draws it again, as every poll does. */
function planMap(t: Parameters<Page['install']>[0], items = ITEMS, more: Partial<DependencyMapViewInput> = {}) {
  const page = createPage();
  page.install(t, GLOBALS);
  const graph = graphItems(items), layout = new MapArrangement().arrange(new DependencyMapLayout().compute(graph, CARD_METRICS, BASE_WIDTH), { room: { width: 1000, height: 700 }, full: .85, narrow: 560 });
  const relations = { coverage: 'complete', requires: [], requiredBy: [], children: { rows: [] } } as unknown as NonNullable<Parameters<typeof deriveDependencies>[1]>;
  const binding = { sourceId: 'source', verified: true };
  const plan = { key: 'source|P', id: 'P', sourceId: 'source', title: 'Sample plan', lifecycle: 'active', revision: 3, ownerSessionId: 'main', items };
  const picture = { detail: { plan, detail: { items, relations }, snapshot: { identity: { binding } } }, graph, facts: deriveDependencies(graph, relations) };
  const view = createDependencyMapView(), root = page.el('main', 'ap');
  page.body.append(root);
  let selected: string | null = null;
  const controller = new DependencyMapInteraction(command => { view.command(command); if (command.type === 'selection') selected = command.id; });
  controller.identify('reading'); controller.enter(true);
  const paint = (extra: Partial<DependencyMapViewInput> = {}) => {
    const host = page.el('div'), before = root.firstElementChild as FakeElement | null;
    root.append(host);
    controller.reconcile({ identity: 'reading', items, layout, working: ['b'], ready: ['d'], status: 'all', viewport: { width: 1000, height: 700 } });
    view.render(host as unknown as HTMLElement, {
      state: 'ready', current: true, picture, facts: picture.facts, layout, frame: 'board', status: 'all', group: null, selected, motion: false, coarse: false,
      interaction: { state: () => controller.value, dispatch: (event: MapInteractionEvent) => controller.dispatch(event), focusOwner: (owns: boolean) => controller.focusOwner(owns) },
      onSelect() {}, onStatus() {}, onGroup() {}, onRetry() {}, onList() {}, ...more, ...extra,
    } as unknown as DependencyMapViewInput);
    // As the owner of the root does: a card with focus moves into the new paint.
    if (before) { preserveMapFocus(before as unknown as HTMLElement, host as unknown as HTMLElement); before.remove(); }
  };
  const get = (id: string) => root.querySelector(`[data-testid="${id}"]`)!;
  paint();
  return { page, root, view, controller, paint, get, card: (id: string) => get(`map-card-${id}`), layout, select: (id: string) => { selected = id; controller.dispatch({ type: 'select', id }); paint(); } };
}
const word = (card: { querySelector(s: string): { textContent: string | null } | null }) => card.querySelector('.ap-map-card-word')?.textContent;

test('a card says its state by its mark and a few words, and its name says all of it', async t => {
  const m = planMap(t);
  assert.deepEqual(['a', 'b', 'c', 'd', 'e'].map(id => [m.card(id).dataset.mark, word(m.card(id))]), [
    ['done', 'Done'], ['working', 'In progress'], ['blocked', 'Blocked'], ['ready', 'Ready'], ['waiting', 'Waits for 2'],
  ]);
  assert.match(m.card('e').getAttribute('aria-label')!, /^Publish\. Waiting on earlier tasks\. .*2 direct recorded prerequisites/);
  assert.equal((m.card('e').querySelector('.ap-map-card-title') as unknown as HTMLElement).title, 'Publish', 'a shortened title is whole on hover');
  await settled();
});

test('the key names only the states on the map and is not read out', async t => {
  const m = planMap(t), key = m.get('map-key');
  assert.equal(key.getAttribute('aria-hidden'), 'true');
  assert.equal(key.querySelectorAll('[data-mark="done"]').length, 1);
  assert.equal(key.querySelectorAll('[data-mark="skipped"]').length, 0, 'no card is skipped');
  await settled();
});

test('who does a task is a badge only where the assignment is known', async t => {
  const m = planMap(t, ITEMS, { assignmentLine: id => id === 'b' ? { text: 'Assigned to writer · Running', agent: 'writer' } : null });
  const badge = m.get('map-card-who-b') as unknown as HTMLElement;
  assert.equal(badge.textContent, 'W');
  assert.equal(badge.title, 'Assigned to writer · Running');
  assert.match(m.card('b').getAttribute('aria-label')!, /Assigned to writer · Running/);
  assert.equal(m.root.querySelectorAll('.ap-map-card .ap-map-who-badge').length, 1);
  assert.equal(whoBadge('writer').dataset.tone, whoBadge('writer').dataset.tone, 'one agent keeps one tone');
  m.paint({ current: false });
  assert.equal(m.root.querySelectorAll('.ap-map-card .ap-map-who-badge').length, 0, 'an old picture names nobody');
  await settled();
});

test('the details name the task, its state and its neighbours, and leave out what is empty', async t => {
  const m = planMap(t);
  m.select('b');
  const details = m.get('map-inspector');
  assert.equal(details.querySelector('.ap-map-inspector-title')!.textContent, 'Draft text');
  assert.ok(details.querySelector('[data-testid="map-relation-a"]') && details.querySelector('[data-testid="map-relation-e"]'));
  m.select('a');
  assert.equal(m.get('map-inspector').querySelectorAll('.ap-map-rel').length, 1, 'a first task has no prerequisites row');
  await settled();
});

test('a strip stands under the canvas, with the details beside it only while a task is selected', async t => {
  const m = planMap(t), strip = m.page.el('div', 'sample-strip');
  m.paint({ strip: strip as unknown as HTMLElement });
  assert.ok(m.get('map-under').contains(strip));
  assert.equal(m.get('map-under').dataset.details, undefined);
  m.controller.dispatch({ type: 'select', id: 'b' });
  m.paint({ strip: strip as unknown as HTMLElement, selected: 'b' });
  assert.equal(m.get('map-under').dataset.details, '');
  assert.ok(m.get('map-under').contains(strip), 'the strip stays');
  await settled();
});

test('an earlier moment changes the cards in place and gives everything back', async t => {
  const m = planMap(t, ITEMS, { assignmentLine: id => id === 'b' ? { text: 'Assigned to writer', agent: 'writer' } : null });
  const region = m.get('map-region'), nodes = ['a', 'b', 'c', 'd', 'e'].map(m.card), before = drawn(region);
  const places = JSON.stringify(nodes.map(n => [n.style.left, n.style.top])), transform = JSON.stringify(m.controller.value.transform);
  const at = (statuses: Record<string, ItemView['status']>): MapMoment => ({ statusOf: id => statuses[id], label: 'Earlier', rewired: () => false });
  assert.equal(m.view.showMoment(at({ a: 'working', b: 'pending', c: 'pending' })), true);
  assert.ok(region.hasAttribute('data-moment'));
  assert.deepEqual(['a', 'b', 'c', 'd', 'e'].map(m.card), nodes, 'the same cards');
  assert.deepEqual(['a', 'b', 'd'].map(id => m.card(id).dataset.mark), ['working', 'waiting', 'pending']);
  assert.ok(m.card('d').hasAttribute('data-absent') && !m.card('a').hasAttribute('data-absent'), 'a task that was not in the plan yet is faint');
  assert.equal(m.get('map-key').querySelectorAll('[data-mark="pending"]').length, 0, 'and the key leaves it out');
  assert.match(m.card('a').getAttribute('aria-label')!, /Collect notes\. In progress\. Earlier/);
  assert.doesNotMatch(region.textContent!, /Needs you/);
  assert.ok(region.querySelector('[data-from="a"][data-to="b"]')!.getAttribute('data-tone') === 'open');
  assert.ok(region.querySelector('[data-from="a"][data-to="d"]')!.hasAttribute('data-absent'));
  m.view.showMoment(at({ a: 'done', b: 'working', c: 'pending', d: 'pending', e: 'pending' }));
  assert.equal(region.querySelector('[data-from="a"][data-to="b"]')!.getAttribute('data-arrow'), 'working');
  assert.equal(m.card('d').dataset.mark, 'ready', 'its one prerequisite was done then');
  assert.equal(JSON.stringify(nodes.map(n => [n.style.left, n.style.top])), places);
  assert.equal(JSON.stringify(m.controller.value.transform), transform);
  m.view.showMoment(null);
  assert.deepEqual(drawn(region), before, 'now again, exactly');
  await settled();
});

/** The arrows on the map, each with its tone and, in a preview, its part. */
const arrowsOn = (region: FakeElement) => [...region.querySelectorAll('.ap-map-edge')].map(n => [n.getAttribute('data-from')! + n.getAttribute('data-to')!, n.dataset.tone, n.dataset.preview].filter(Boolean).join(' ')).sort();

test('a task that waits behind a finished one still shows what for: also for a skipped one, and at an earlier moment', async t => {
  const of = (a: ItemView['status'], b: ItemView['status'], c: ItemView['status'] = 'pending') => planMap(t, [item('a', 'A', a), item('b', 'B', b, ['a']), item('c', 'C', c, ['a', 'b'])]);
  for (const [a, b, all] of [['pending', 'pending', false], ['done', 'done', false], ['done', 'skipped', false], ['skipped', 'pending', false], ['working', 'done', true], ['skipped', 'done', true]] as const) {
    assert.equal(arrowsOn(of(a, b).get('map-region')).some(arrow => arrow.startsWith('ac')), all, `${a}, then ${b}`); await settled();
  }
  const m = of('done', 'done', 'working'), region = m.get('map-region'), before = drawn(region), at = (a: ItemView['status'], changed?: MapMoment['changed']): MapMoment => ({ statusOf: id => ({ a, b: 'done', c: 'pending' } as const)[id as 'a'], label: 'Earlier', rewired: () => false, ...(changed ? { changed } : {}) });
  m.view.showMoment(at('working'));
  assert.deepEqual(arrowsOn(region), ['ab open', 'ac open', 'bc quiet']);
  m.view.showMoment(at('done', { ids: ['a'], done: ['a'] }));
  assert.equal(region.querySelectorAll('.ap-map-light').length, 1, 'the light runs to what it opens');
  m.view.showMoment({ ...at('working'), rewired: id => id === 'c' });
  assert.deepEqual(arrowsOn(region), ['ab open', 'bc quiet'], 'not proven for that moment');
  m.view.showMoment(at('working')); m.view.showMoment(null);
  assert.deepEqual(drawn(region), before, 'now again, exactly');
  // What is not proven for that moment is faint, and is no reason to leave out an arrow that is.
  const faint = (moment: MapMoment) => { m.view.showMoment(moment); return [...region.querySelectorAll('.ap-map-edge')].map(n => n.getAttribute('data-from')! + n.getAttribute('data-to')! + (n.hasAttribute('data-absent') ? ' faint' : '')).sort(); };
  const open = (rewired: string[], statuses: Record<string, ItemView['status']> = { a: 'pending', b: 'pending', c: 'pending' }): MapMoment => ({ statusOf: id => statuses[id], label: 'Earlier', rewired: id => rewired.includes(id) });
  assert.deepEqual(faint(open([])), ['ab', 'bc']);
  // Finished together, A and B leave nothing to say between A and C, also while the lights run.
  assert.deepEqual(faint(at('done', { ids: ['a', 'b'], done: ['a', 'b'] })), ['ab', 'bc']);
  assert.deepEqual(faint(at('working', { ids: ['b'], done: ['b'] })), ['ab', 'ac', 'bc'], 'B was finished first: C still waits for A');
  assert.deepEqual(faint(open(['b'])), ['ab faint', 'ac', 'bc']);
  assert.deepEqual(faint(open(['c'])), ['ab', 'bc faint']);
  assert.deepEqual(faint(open([], { a: 'pending', c: 'pending' })), ['ab faint', 'ac', 'bc faint'], 'B was not in the plan yet');
  m.view.showMoment(null);
  assert.deepEqual(drawn(region), before);
  await settled();
});

test('a completion preview keeps the arrows that explain it', async t => {
  const preview = (items: ItemView[], ...chosen: string[]) => { const reading = { preview: { revision: 3, token: undefined, selected: chosen }, set() {}, current: () => reading }; return arrowsOn(planMap(t, items, { reading } as unknown as Partial<DependencyMapViewInput>).get('map-region')); };
  assert.deepEqual(preview([item('a', 'A', 'working'), item('b', 'B', 'done', ['a']), item('c', 'C', 'pending', ['a', 'b'])], 'a').filter(arrow => arrow.startsWith('ac')), ['ac open assumed'], 'what frees a task'); await settled();
  assert.deepEqual(preview([item('a', 'A', 'pending'), item('b', 'B', 'pending', ['a']), item('d', 'D', 'pending'), item('c', 'C', 'pending', ['a', 'b', 'd'])], 'd'), ['ab open remaining', 'bc open remaining', 'dc open assumed'], 'every task still needed'); await settled();
  assert.deepEqual(preview([item('a', 'A', 'pending'), item('b', 'B', 'pending', ['a']), item('c', 'C', 'pending', ['a', 'b'])], 'b').filter(arrow => arrow.startsWith('ac')), ['ac open remaining'], 'behind one that is assumed'); await settled();
});

test('the limit for what moves counts every arrow of the plan that is drawn', async t => {
  const of = (b: ItemView['status']) => planMap(t, [item('a', 'A', 'working'), item('b', 'B', b, ['a']), ...Array.from({ length: 151 }, (_, n) => item(`c${n}`, 'C', 'pending', ['a', 'b']))], { motion: true }).get('map-region');
  assert.deepEqual([of('done'), of('pending')].map(region => [region.querySelectorAll('.ap-map-edge').length, region.dataset.motionFallback === 'arrows']), [[303, true], [152, false]]);
  await settled();
});

test('an earlier moment says ready or waiting only where the prerequisites were those of now', async t => {
  const m = planMap(t, ITEMS), region = m.get('map-region'), statuses: Record<string, ItemView['status']> = { a: 'done', b: 'pending', c: 'pending', d: 'pending', e: 'pending' };
  const arrow = (from: string, to: string) => region.querySelector(`[data-from="${from}"][data-to="${to}"]`)!.hasAttribute('data-absent');
  const show = (...rewired: string[]) => m.view.showMoment({ statusOf: id => statuses[id], label: 'Earlier', rewired: id => rewired.includes(id) });
  show();
  assert.deepEqual([m.card('b').dataset.mark, m.card('d').dataset.mark, arrow('a', 'b'), arrow('a', 'd')], ['ready', 'ready', false, false]);
  show('d');
  assert.deepEqual([m.card('b').dataset.mark, m.card('d').dataset.mark, arrow('a', 'b'), arrow('a', 'd')], ['ready', 'pending', false, true]);
  assert.match(m.card('d').getAttribute('aria-label')!, /Not started\. Earlier/);
  // The details follow, though no status differs.
  statuses.a = 'done'; void m.paint({ selected: 'd' }); show(); assert.match(m.get('map-inspector').textContent!, /Ready/);
  show('d'); assert.doesNotMatch(m.get('map-inspector').textContent!, /Ready/); show(); assert.match(m.get('map-inspector').textContent!, /Ready/);
  statuses.a = 'pending'; show('b');
  assert.deepEqual([m.card('b').dataset.mark, m.card('d').dataset.mark], ['pending', 'waiting']);
  await settled();
});

test('an earlier moment shows who and how long as its report proves it, and points once at what changed', async t => {
  const m = planMap(t, ITEMS, { sessionAgent: id => id === 's1' ? { text: 'Assigned to writer', agent: 'writer' } : null });
  const region = m.get('map-region'), before = drawn(region), foot = (id: string) => m.card(id).querySelector('.ap-map-card-status')!;
  const at = (statuses: Record<string, ItemView['status']>, facts: Record<string, Partial<{ asks: boolean; session: string; ms: number }>>, changed?: MapMoment['changed']): MapMoment =>
    ({ statusOf: id => statuses[id], label: 'Earlier', rewired: () => false, task: id => ({ asks: false, session: null, ms: null, ...facts[id] }), changed });
  m.view.showMoment(at({ a: 'done', b: 'working', c: 'pending', d: 'blocked', e: 'pending' }, { a: { ms: 600_000 }, b: { session: 's1', ms: 0 }, e: { session: 's1' }, d: { session: 'unknown', asks: true } }, { ids: ['a', 'b'], done: ['a'] }));
  assert.deepEqual(['a', 'b', 'd'].map(id => foot(id).textContent), ['10 min', 'W<1 min', 'Needs you'], 'an agent no one can name has no badge');
  assert.equal(foot('e').textContent, 'WWaiting', 'beside a badge there is no room for how many');
  assert.match(m.card('b').getAttribute('aria-label')!, /Assigned to writer/);
  const rings = () => ['a', 'b', 'c', 'd'].map(id => m.card(id).dataset.changed ?? null), lights = () => region.querySelectorAll('.ap-map-light').length;
  assert.deepEqual(rings(), ['1', '1', null, null]);
  assert.equal(lights(), region.querySelectorAll('.ap-map-edge[data-from="a"]').length, 'along the arrows the finished task opens');
  m.view.showMoment(at({ a: 'done', b: 'working', c: 'pending', d: 'blocked', e: 'pending' }, {}));
  assert.ok(lights() > 0, 'a report that changed nothing does not cut the light short');
  m.view.showMoment(at({ a: 'done', b: 'done', c: 'pending', d: 'blocked', e: 'pending' }, {}, { ids: ['b'], done: [] }));
  assert.deepEqual([rings(), lights()], [['1', '2', null, null], 0], 'a second change starts the ring again');
  assert.equal(foot('d').textContent, 'Blocked', 'not proven: the plain word');
  m.view.showMoment(null);
  assert.deepEqual(drawn(region), before);
  await settled();
});

test('an earlier moment takes what is only true now out of every name and description', async t => {
  const m = planMap(t, [item('a', 'Collect notes', 'done'), item('b', 'Draft text', 'pending', ['a']), item('c', 'Publish', 'pending', ['b'])]);
  m.select('b');
  const region = m.get('map-region'), before = drawn(region), name = (id: string) => m.card(id).getAttribute('aria-label')!;
  assert.match(m.card('b').getAttribute('aria-description')!, /Unlocks 1 task/i);
  assert.match(region.getAttribute('aria-label')!, /3 tasks.*1 done/);
  const at = (label: string, statuses: Record<string, ItemView['status']>): MapMoment => ({ statusOf: id => statuses[id], label, rewired: () => false });
  m.view.showMoment(at('10:00', { a: 'working', b: 'pending' }));
  assert.equal(m.card('b').hasAttribute('aria-description'), false);
  assert.match(region.getAttribute('aria-label')!, /2 tasks.*1 not started, 1 in progress.*0 done.*10:00/, 'the counts of that report, without a task it did not hold');
  assert.equal(name('a'), 'Collect notes. In progress. 10:00. Upstream of the selected task');
  assert.match(name('c'), /Downstream of the selected task$/);
  // The same state at another time: the name says that time.
  m.view.showMoment(at('15:20', { a: 'working', b: 'pending' }));
  assert.match(name('a'), /In progress\. 15:20/);
  m.view.showMoment(null);
  assert.deepEqual(drawn(region), before);
  await settled();
});

test('a card that kept its focus through a refresh goes back in time with the others', async t => {
  const m = planMap(t), card = m.card('b');
  card.focus(); m.paint();
  assert.equal(m.card('b'), card, 'the same node');
  const before = drawn(m.get('map-region'));
  m.view.showMoment({ statusOf: () => 'pending', label: 'Earlier', rewired: () => false });
  assert.match(card.getAttribute('aria-label')!, /Draft text\. .*Earlier$/);
  assert.equal(card.dataset.mark, 'waiting');
  card.blur();
  assert.match(card.getAttribute('aria-label')!, /Earlier$/);
  m.view.showMoment(null);
  assert.deepEqual(drawn(m.get('map-region')), before);
  await settled();
});

test('back at now the work moves again, unless the map was left meanwhile', async t => {
  const m = planMap(t, ITEMS, { motion: true }), motion = () => m.get('map-region').dataset.motion ?? null;
  const earlier: MapMoment = { statusOf: () => 'pending', label: 'Earlier', rewired: () => false };
  assert.equal(motion(), 'on');
  m.view.showMoment(earlier); assert.equal(motion(), null);
  m.view.showMoment(null); assert.equal(motion(), 'on');
  m.paint({ moment: earlier }); assert.equal(motion(), null);
  m.view.showMoment(null); assert.equal(motion(), 'on', 'also when it was painted at that moment');
  m.view.showMoment(earlier); m.view.revokeMotion(); m.view.showMoment(null);
  assert.equal(motion(), null);
  await settled();
});

test('an update without a task hands its focus to the strip, and only on the map', () => {
  const page = createPage(), root = page.body, add = (parent: FakeElement, tag: string, id: string) => { const node = page.el(tag); node.dataset.testid = id; parent.append(node); return node; };
  const land = (id = 'update-3') => missingMapPreviewFocus(root as unknown as HTMLElement, id);
  const button = page.el('button'); add(root, 'div', 'plan-view-map').append(button);
  assert.equal(land(), null, 'still in History');
  add(root, 'div', 'map-host');
  assert.equal(land(), button);
  const range = add(root, 'input', 'replay-range');
  assert.equal(land(), range); assert.equal(land('updates-more'), null);
});

test('an outline is the canvas without its cards and arrows, and the next paint draws them all', async t => {
  const m = planMap(t), cards = () => m.root.querySelectorAll('.ap-map-card').length, arrows = () => m.root.querySelectorAll('path[data-from]').length;
  const whole = [cards(), arrows()], canvas = m.get('map-viewport').getAttribute('aria-label');
  assert.deepEqual(whole, [5, 5]);
  m.paint({ outline: true });
  assert.deepEqual([cards(), arrows()], [0, 0]);
  assert.equal(m.get('map-viewport').getAttribute('aria-label'), canvas, 'the canvas it measures is the same one');
  m.paint();
  assert.deepEqual([cards(), arrows()], whole);
  await settled();
});

test('nothing painted: a moment is refused', t => {
  const page = createPage(); page.install(t, GLOBALS);
  assert.equal(createDependencyMapView().showMoment({ statusOf: () => 'done', label: 'Earlier', rewired: () => false }), false);
});

/** A supplied map on the page, with a selection its owner does not repaint for. */
function suppliedMap(t: Parameters<Page['install']>[0], cards: (Partial<SuppliedMapCard> & { id: string })[]) {
  const page = createPage(); page.install(t, GLOBALS);
  const renderer = createSuppliedMapFrame('sample-host');
  const host = renderer.draw({
    key: 'k', kind: 'files', language: 'en', frame: 'board', current: [],
    cards: cards.map(card => ({ title: card.id, kind: 'plan-item', mark: 'pending', word: 'Not done', keyWord: 'Not done', name: card.id, requires: [], settled: false, skipped: false, ...card })),
    copy: { map: 'Map', region: 'Tasks', fit: 'Fit', helpTitle: 'Help', arrows: '', description: '', focused: '', moved: '' },
    selection: { id: null, changed() {}, title: 'Details', close: 'Close', body: () => page.el('div') as unknown as HTMLElement },
  });
  page.body.append(host as never);
  return { page, renderer };
}

test('supplied cards show steps as squares, many as a bar, and their place in the file', t => {
  const page = createPage(); page.install(t, GLOBALS);
  const card = (id: string, more: Partial<SuppliedMapCard>): SuppliedMapCard => ({ id, title: id, kind: 'pending', mark: 'pending', word: 'Not done', keyWord: 'Not done', name: id, requires: [], settled: false, skipped: false, ...more });
  const renderer = createSuppliedMapFrame('sample-host');
  const host = renderer.draw({
    key: 'k', kind: 'change', language: 'en', frame: 'board', current: [],
    cards: [card('one', { number: 1, ticks: { done: 2, total: 3 } }), card('two', { number: 2, ticks: { done: 4, total: 20 } }), card('three', { number: 3 })],
    copy: { map: 'Map', region: '3 tasks', fit: 'Fit', helpTitle: 'Help', arrows: '', description: '', focused: '', moved: '' },
  } as SuppliedMapModel);
  assert.ok(host);
  page.body.append(host as never);
  const cards = [...page.body.querySelectorAll('.ap-map-card')];
  assert.equal(cards.length, 3);
  const [one, two, three] = ['one', 'two', 'three'].map(id => cards.find(c => c.dataset.task === id || c.textContent!.includes(id))!);
  assert.equal(one.querySelectorAll('.ap-map-ticks>i').length, 3);
  assert.equal(one.querySelectorAll('.ap-map-ticks>i.ap-on').length, 2);
  assert.match(one.textContent!, /2\/3/);
  assert.equal(two.querySelectorAll('.ap-map-ticks>.ap-map-ticks-bar').length, 1);
  assert.match(two.textContent!, /4\/20/);
  assert.equal(three.querySelectorAll('.ap-map-ticks').length, 0);
  assert.match(three.querySelector('.ap-map-card-number')!.textContent!, /3/);
  renderer.forget();
});

test('the key of a supplied map has the words its owner gives, and one mark can stand for two', t => {
  const { page, renderer } = suppliedMap(t, [
    { id: 'one', mark: 'done', word: 'Written', keyWord: 'Written' }, { id: 'two', mark: 'done', word: '3/3', keyWord: 'Done' },
    { id: 'three', word: 'Not done' }, { id: 'four', mark: 'waiting', word: 'Waits for three', keyWord: 'After another task', requires: ['three'] },
  ]);
  const key = page.body.querySelector('[data-testid="map-key"]')!;
  assert.deepEqual([...key.querySelectorAll('.ap-map-mark')].map(m => [m.dataset.mark, m.parentElement!.textContent]), [['waiting', 'After another task'], ['pending', 'Not done'], ['done', 'Written'], ['done', 'Done']]);
  renderer.forget();
});

test('selecting on a supplied map keeps its cards and arrows and changes only their emphasis and the details', async t => {
  const { page, renderer } = suppliedMap(t, [{ id: 'one', settled: true }, { id: 'two', requires: ['one'], ticks: { done: 1, total: 4 } }, { id: 'three', requires: ['two'] }, { id: 'four' }]);
  const all = (selector: string) => [...page.body.querySelectorAll(selector)];
  // The canvas gets a size: the frame measures it once the paint is attached.
  for (let paint = 0; paint < 3; paint++) { for (const node of all('.ap-map-viewport')) Object.assign(node, { clientWidth: 900, clientHeight: 600 }); await Promise.resolve(); }
  await settled();
  const cards = all('.ap-map-card'), arrows = all('.ap-map-edge');
  const card = (id: string) => cards.find(c => c.dataset.task === id)!, state = () => cards.map(c => [c.dataset.task, c.getAttribute('aria-current'), c.dataset.related ?? null, c.tabIndex]);
  (card('two') as unknown as HTMLElement).click();
  assert.ok([...cards, ...arrows].every(node => node.isConnected), 'nothing is drawn again');
  assert.deepEqual(state().sort(), [['four', null, null, -1], ['one', null, 'upstream', -1], ['three', null, 'downstream', -1], ['two', 'true', null, 0]]);
  assert.deepEqual(arrows.map(a => [a.dataset.from, a.dataset.path]).sort(), [['one', 'upstream'], ['two', 'downstream']]);
  const head = all('.ap-map-inspector-head');
  assert.equal(head.length, 1);
  assert.equal(head[0]!.querySelectorAll('.ap-map-mark-part').length, 1, 'the head of the details shows the ticked part, as the card does');
  (card('four') as unknown as HTMLElement).click();
  assert.deepEqual(state().sort(), [['four', 'true', null, 0], ['one', null, null, -1], ['three', null, null, -1], ['two', null, null, -1]]);
  assert.ok(arrows.every(a => a.dataset.path === undefined));
  assert.equal(all('.ap-map-inspector').length, 1);
  (all('[data-testid="map-inspector-close"]')[0] as unknown as HTMLElement).click();
  assert.equal(all('.ap-map-inspector-head').length, 0);
  assert.equal((page.body.querySelector('.ap-map') as unknown as HTMLElement).dataset.highlight, undefined);
  renderer.forget();
});

test('the small picture draws every task and arrow, says nothing, and survives a plan it cannot lay out', t => {
  const page = createPage(); page.install(t, GLOBALS);
  const svg = mapMini([{ id: 'a', dependencies: [], mark: 'done' }, { id: 'b', dependencies: ['a'], mark: 'working', part: .5 }, { id: 'c', dependencies: ['gone'], mark: 'open' }], { width: 200, height: 80 });
  assert.equal(svg.getAttribute('aria-hidden'), 'true');
  assert.equal(svg.textContent, '');
  assert.equal(svg.querySelectorAll('path').length, 1);
  assert.equal(svg.querySelectorAll('rect').length, 4, 'three cards and the finished half of one');
  const circle = mapMini([{ id: 'a', dependencies: ['b'], mark: 'open' }, { id: 'b', dependencies: ['a'], mark: 'open' }], { width: 200, height: 80 });
  assert.equal(circle.querySelectorAll('rect').length, 0);
  // As on the large map: what other arrows say has none, unless it is of a kind of its own.
  const arrows = (own: Record<string, string[]>) => mapMini([{ id: 'a', dependencies: [], mark: 'open' }, { id: 'b', dependencies: ['a'], mark: 'open', own: own.b }, { id: 'c', dependencies: ['a', 'b'], mark: 'open', own: own.c }].map(({ own: kinds, ...task }) => ({ ...task, mark: 'open' as const, ...(kinds ? { own: kinds } : {}) })), { width: 200, height: 80 }).querySelectorAll('path').length;
  assert.deepEqual([arrows({}), arrows({ c: ['a'] }), arrows({ b: ['a'] })], [2, 3, 3]);
});

test('a newer report being read is said on the canvas and moves nothing; a failed read keeps its place above', async t => {
  const m = planMap(t);
  m.paint({ state: 'updating', current: false });
  const notice = m.get('map-state') as unknown as HTMLElement;
  assert.ok(notice.closest('.ap-map-stage'), 'it lies on the canvas');
  assert.match(notice.textContent!, /^Updating… Showing revision/);
  assert.match(notice.textContent!, /Ready and Unlocks next are hidden/, 'what is hidden is still said');
  assert.equal((m.root.querySelector('.ap-map-head') as unknown as HTMLElement).hidden, true);
  m.paint({ state: 'error', current: false });
  assert.ok(!(m.get('map-state') as unknown as HTMLElement).closest('.ap-map-stage'));
  assert.equal((m.root.querySelector('.ap-map-head') as unknown as HTMLElement).hidden, false);
  await settled();
});
