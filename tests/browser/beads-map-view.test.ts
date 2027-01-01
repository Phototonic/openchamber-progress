// The Map of an epic without a browser: every card says the state it came with, arrows run from what comes first, and the
// layout of cards without an arrow.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BeadsKeys, beadsTree } from '../../ui/shared/beads.ts';
import { BASE_WIDTH, MapArrangement } from '../../ui/shared/dependency-map-arrange.ts';
import { CARD_METRICS } from '../../ui/shared/dependency-map-drawing.ts';
import { DependencyMapLayout } from '../../ui/shared/dependency-map-layout.ts';
import { beadsWorld, manyRows, RELEASE_CUSTOM, releaseRows, row, type Row } from './beads-fixture.ts';
import { surfacePage } from './guest.ts';
import { loadUi } from './ui-modules.ts';

const page = surfacePage(), { beadsMap } = loadUi('ui/shared/beads-map-view.ts', { page }).exports;
const { suppliedGraphItems } = loadUi('ui/shared/dependency-map-supplied-frame.ts', { page }).exports;
const treeOf = (rows: Row[], root: string) => {
  const { result } = beadsWorld(rows, { custom: RELEASE_CUSTOM }).graph(root);
  assert.ok(result.state === 'read');
  return beadsTree(result.graph, new BeadsKeys('epic'));
};
const mapOf = (rows: Row[], root: string, locale = 'en', selected: string | null = null) => {
  const tree = treeOf(rows, root), chosen: (string | null)[] = [];
  return { tree, chosen, model: beadsMap({ key: 'epic', name: 'Offline mode', selected, tree }, 'board', locale, (id: string | null) => { chosen.push(id); }) };
};

test('what needs a closed or pinned issue waits for it no more, and only the closed one is done', () => {
  const { model } = mapOf([row('o-1', 'Epic', { issue_type: 'epic' }), ...['open', 'closed', 'pinned'].map(status => row(`o-${status}`, status, { parent: 'o-1', status }))], 'o-1');
  assert.deepEqual(model.cards.map((card: any) => [card.title, card.settled, !!card.frees]).sort(), [['closed', true, false], ['open', false, false], ['pinned', false, true]]);
});

test('a card says the state the issue came with, in the words of List', () => {
  const { model } = mapOf(releaseRows(), 'app-10');
  const by = (title: string) => model.cards.find((card: any) => card.title === title);
  const says = (title: string) => { const card = by(title); return [card.mark, card.word]; };
  assert.deepEqual(says('Store changes made without a connection'), ['ready', 'Ready']);
  assert.deepEqual(says('Send saved changes'), ['waiting', 'Waits for 1']);
  assert.deepEqual(says('Test on a slow connection'), ['waiting', 'Waits for 2']);
  assert.match(by('Send in the order they were made').name, /Its parent Send saved changes is waiting for Store changes/, 'the accessible name names the parent');
  assert.match(by('Store changes made without a connection').name, /Finishing this releases /, 'and what finishing it releases');
  assert.deepEqual(says('Shorten the welcome tour').slice(0, 1), ['waiting']);
  assert.equal(says('Check the wording with support')[1], 'review', 'a state of the project’s own keeps its name');
  assert.deepEqual([by('Approve the release').outside, by('Send saved changes').outside, by('Offline mode')], [true, false, undefined], 'the opened epic is the map, not a card on it');
  assert.equal(says('Move the test servers')[1], 'Outside epic');
  assert.match(by('Move the test servers').name, /Outside this epic/);
  // The key: a state's own word, true of every card with it, and never that a person's step is blocked.
  const key = (title: string) => by(title).keyWord;
  assert.deepEqual(['Store changes made without a connection', 'Send saved changes', 'Approve the release'].map(key), ['Ready', 'Waiting', 'Needs a person']);
  assert.ok(model.cards.every((card: any) => !['Blocked', 'Not started'].includes(card.keyWord)));
});

test('arrows run from what comes first, once for each pair, and only blocking links are arrows', () => {
  const { model, tree } = mapOf(releaseRows(), 'app-10');
  const title = (key: string) => model.cards.find((card: any) => card.id === key).title;
  const arrows = model.cards.flatMap((card: any) => card.requires.map((from: string) => [title(from), card.title, model.arrow(from, card.id)]));
  assert.equal(new Set(arrows.map(String)).size, arrows.length);
  assert.ok(arrows.some(([from, to, style]: any) => from === 'Store changes made without a connection' && to === 'Send saved changes' && style === null));
  assert.ok(arrows.some(([from, to, style]: any) => from === 'Turn it on for everyone' && to === 'Go back to the old sync' && style === 'conditional'));
  assert.ok(arrows.some(([from, to, style]: any) => from === 'Send saved changes' && to === 'Write the help page' && style === 'children'));
  assert.ok(!arrows.some(([from]: any) => from === 'Offline mode'), 'nesting is not an arrow');
  assert.ok(!arrows.some(([from, to]: any) => from === 'Show when the app is offline' && to === 'Settle two changes to the same note'), 'a related link is not an arrow');
  assert.deepEqual(model.legend.entries.map((entry: any) => entry.arrow), ['conditional', 'children']);
  assert.equal(mapOf(releaseRows(), 'app-30').model.legend, undefined, 'plain arrows need no legend');
  assert.deepEqual(model.current.map((key: string) => tree.byKey.get(key)!.id).sort(), ['app-12', 'app-13', 'app-17', 'app-24', 'app-25'], 'the gate a person has to open is where to look as well');
});

test('the selection goes by exact id, and one that is gone selects nothing', () => {
  const { model, tree, chosen } = mapOf(releaseRows(), 'app-10', 'en', 'app-14');
  assert.equal(model.selection.id, tree.byId.get('app-14')!.key);
  model.selection.changed(tree.byId.get('app-12')!.key); model.selection.changed(null);
  assert.deepEqual(chosen, ['app-12', null]);
  assert.equal(mapOf(releaseRows(), 'app-10', 'en', 'app-99').model.selection.id, null);
});

test('cards without an arrow fill rows below the linked ones and never overlap', () => {
  const rows = [row('p-0', 'Epic', { issue_type: 'epic' }), row('p-1', 'One', { parent: 'p-0' }), row('p-2', 'Two', { parent: 'p-0', links: { blocks: 'p-1' } }), ...Array.from({ length: 9 }, (_, n) => row(`p-${n + 3}`, `Alone ${n}`, { parent: 'p-0' }))];
  const { model } = mapOf(rows, 'p-0'), linked = new Set(model.cards.flatMap((card: any) => card.requires.length ? [card.id, ...card.requires] : []));
  const items = model.cards.map((card: any) => ({ id: card.id, kind: 'task', status: 'pending', parentId: null, dependencies: card.requires }));
  const base = new DependencyMapLayout().compute(items, CARD_METRICS, BASE_WIDTH, suppliedGraphItems);
  const all = new MapArrangement().arrange(base, { room: { width: 940, height: 560 }, full: .85, narrow: 560 }), { width, height } = all.metrics;
  const slots = [...all.positions].map(([id, slot]) => ({ id, ...slot }));
  assert.equal(slots.length, model.cards.length);
  for (const a of slots) for (const b of slots) if (a.id < b.id) assert.ok(Math.abs(a.x - b.x) >= width || Math.abs(a.y - b.y) >= height, `${a.id} and ${b.id}`);
  const lowest = Math.max(...slots.filter(slot => linked.has(slot.id)).map(slot => slot.y + height));
  assert.ok(slots.every(slot => linked.has(slot.id) || slot.y >= lowest), 'below everything that is linked');
  assert.ok(new Set(slots.map(slot => slot.y)).size < 6, 'not one tall column');
});

test('500 issues are worded and laid out quickly', () => {
  const from = performance.now(), { model } = mapOf(manyRows(500), 'big-0');
  assert.equal(model.cards.length, 499);
  assert.ok(performance.now() - from < 2_000);
});
