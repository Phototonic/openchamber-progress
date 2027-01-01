import assert from 'node:assert/strict';
import { test } from 'node:test';
import { graphItems } from '../../shared/plan-graph.ts';
import { CARD_METRICS } from '../../ui/shared/dependency-map-drawing.ts';
import { DependencyMapLayout } from '../../ui/shared/dependency-map-layout.ts';
import { DependencyMapInteraction, fitProjection, openingFrame, wholeCardsFrame, type MapInteractionCommand, type MapInteractionInput } from '../../ui/shared/dependency-map-interaction.ts';
import { BASE_WIDTH, laneOf, MapArrangement } from '../../ui/shared/dependency-map-arrange.ts';
import { mapFrameInset, mapFraming, mapRoom } from '../../ui/shared/dependency-map-canvas.ts';
import type { ItemView } from '../../ui/shared/model.ts';
import { arrowMid } from '../fixtures/dependency-map-arrows.ts';
import { generateLargePlan } from '../fixtures/large-plan.ts';

const metrics = { width: 220, height: 100, columnGap: 70, rowGap: 25 };
const task = (id: string, status: ItemView['status'] = 'pending', dependencies: string[] = []): ItemView => ({ id, title: id, kind: 'task', status, dependencies });
function open(items: ItemView[], width: number, height = 300, patch: Partial<MapInteractionInput> = {}) {
  const commands: MapInteractionCommand[] = [];
  const c = new DependencyMapInteraction(command => commands.push(command));
  const input: MapInteractionInput = {
    identity: 'reading', items, layout: new DependencyMapLayout().compute(graphItems(items), metrics, width),
    working: items.filter(i => i.status === 'working').map(i => i.id), ready: [], status: 'all',
    viewport: { width, height }, framingMax: 1, ...patch,
  };
  c.identify(input.identity); c.enter(false); c.reconcile(input);
  return { c, input, commands };
}

test('opening fits a readable whole plan; a standard two-column rail opens at 80%', () => {
  const items = [task('A', 'working'), task('B', 'pending', ['A'])];
  const board = open(items, 930);
  assert.deepEqual(board.c.value.transform, fitProjection(board.input.layout, ['A', 'B'], board.input.viewport, 16, 1));
  // Usable canvas widths, after the standard rail's surrounding padding.
  for (const width of [328, 338, 348, 368]) {
    const rail = open(items, width);
    assert.equal(rail.c.value.transform.zoom, .8);
    assert.equal(rail.c.value.selected, null);
    assert.equal(rail.commands.some(c => c.type === 'focus' || c.type === 'selection'), false);
    const before = rail.c.value.transform;
    rail.c.dispatch({ type: 'pan', x: 23, y: -17 });
    rail.c.reconcile({ ...rail.input, working: ['B'] });
    assert.deepEqual(rail.c.value.transform, { ...before, x: before.x + 23, y: before.y - 17 });
    rail.c.dispatch({ type: 'fit' });
    assert.deepEqual(rail.c.value.transform, fitProjection(rail.input.layout, ['A', 'B'], rail.input.viewport, 16, 1));
  }
});

test('a plan that fits is enlarged to use a mouse canvas, up to a limit, and keeps a margin', () => {
  const framed = (items: ItemView[], size: { width: number; height: number }, coarse = false) => {
    const measured = { ...size, room: size.height };
    const layout = new MapArrangement().arrange(new DependencyMapLayout().compute(graphItems(items), CARD_METRICS, BASE_WIDTH), mapRoom(measured, coarse));
    const f = open(items, size.width, size.height, { layout, ...mapFraming(layout, size.width, coarse) }), t = f.c.value.transform;
    return { f, layout, zoom: t.zoom, left: t.x, right: size.width - t.x - layout.width * t.zoom, top: t.y, bottom: size.height - t.y - layout.height * t.zoom };
  };
  const rail = { width: 1006, height: 809 };
  const five = framed([task('A', 'done'), task('B', 'done'), task('C', 'working', ['A', 'B']), task('D', 'pending', ['C']), task('E', 'pending', ['D'])], rail);
  assert.equal(five.layout.direction, 'down', 'a tall canvas shows it larger from top to bottom');
  assert.ok(five.zoom > 1.2 && five.zoom <= 1.25, `it uses the canvas (${five.zoom})`);
  assert.ok(Math.min(five.left, five.right, five.top, five.bottom) >= 32 - .5, 'inside the margin');
  assert.ok(Math.abs(five.top - five.bottom) < 1 && Math.abs(five.left - five.right) < 1, 'and in the middle');
  five.f.c.dispatch({ type: 'pan', x: 60, y: 10 }); five.f.c.dispatch({ type: 'fit' });
  assert.equal(five.f.c.value.transform.zoom, five.zoom, 'Fit all shows the same');
  // One or two cards stay near their own size instead of turning into posters.
  assert.equal(framed([task('A', 'working')], rail).zoom, 1.15);
  assert.equal(framed([task('A', 'done'), task('B', 'working', ['A'])], rail).zoom, 1.15);
  // A single touch row is not enlarged: its background is what a finger pans by.
  assert.equal(framed([task('A', 'done'), task('B', 'working', ['A'])], { width: 760, height: 300 }, true).zoom, 1);
  assert.deepEqual([mapFrameInset(1006), mapFrameInset(396), mapFrameInset(1006, true)], [32, 16, 16]);
});

test('current-work opening uses direct neighbours only and picks working before Needs you then ready in stored order', () => {
  const items = [task('N', 'blocked'), task('W1', 'working'), task('W2', 'working'), task('R'), task('D', 'pending', ['W1']), task('T', 'pending', ['D'])];
  const near = open(items, 930, 300, { needsYou: ['N'] });
  assert.equal(near.c.value.transform.zoom, .8);
  // Work group is too tall: the card is framed alone, in the middle but for the 6 px that give the card above it its margin.
  const slot = near.input.layout.positions.get('W1')!, centred = 150 - (slot.y + metrics.height / 2) * .8;
  assert.equal(centred, 10);
  assert.equal(near.c.value.transform.y, 16);
  const blocked = open(items, 330, 300, { working: [], needsYou: ['N'], ready: ['R'] });
  assert.equal(blocked.c.value.transform.y, 16, 'Needs you outranks ready; its row is the first, so the plan starts at the margin');
  const ready = open(items, 330, 300, { working: [], needsYou: [], ready: ['R'] });
  // R sits in the last row: fewer rows remain below than the frame holds, so the plan's last row meets the bottom margin.
  assert.equal(ready.c.value.transform.y, 300 - 16 - ready.input.layout.height * .8);
});

test('no current work and closed plans fit all; coarse current work stays full size', () => {
  const items = Array.from({ length: 8 }, (_, n) => task(`T${n}`, n === 4 ? 'working' : 'pending', n ? [`T${n - 1}`] : []));
  for (const patch of [{ working: [], ready: [] }, { guidance: false }]) {
    const f = open(items, 330, 300, patch);
    assert.deepEqual(f.c.value.transform, fitProjection(f.input.layout, f.input.layout.order, f.input.viewport, 16, 1));
  }
  const coarse = open(items, 330, 300, { readable: 1 });
  assert.equal(coarse.c.value.transform.zoom, 1);
});

test('opening threshold includes 70%; current-work framing includes direct neighbours, not transitive ones', () => {
  const pair = [task('A', 'working'), task('B', 'pending', ['A'])];
  assert.equal(open(pair, 389).c.value.transform.zoom, .7);
  assert.equal(open(pair, 388).c.value.transform.zoom, .8);
  const chain = [task('A', 'done'), task('B', 'working', ['A']), task('C', 'pending', ['B']), task('D', 'pending', ['C']), task('E', 'pending', ['D'])];
  const f = open(chain, 750);
  assert.equal(f.c.value.transform.zoom, .8);
  // The group A-B-C starts at the plan's first column, so the plan's edge meets the margin instead of centring B.
  assert.equal(f.c.value.transform.x, 16);
  assert.ok(f.input.layout.positions.get('D')!.x * .8 + f.c.value.transform.x > 750 - 40, 'D, a transitive neighbour, is only cut by the frame edge');
  // In the middle of a long chain the group is centred on B, and D-onwards are not part of it.
  const long = Array.from({ length: 9 }, (_, n) => task(`T${n}`, n === 4 ? 'working' : 'pending', n ? [`T${n - 1}`] : []));
  const g = open(long, 750);
  assert.equal(g.c.value.transform.zoom, .8);
  const x = g.input.layout.positions.get('T4')!.x + metrics.width / 2;
  assert.equal(g.c.value.transform.x + x * .8, 375);
});

test('Focus current work with no current-work target announces the overview fallback', () => {
  const f = open([task('A', 'done'), task('B', 'done', ['A'])], 330, 540);
  f.commands.length = 0;
  f.c.dispatch({ type: 'current' });
  assert.deepEqual(f.c.value.transform, fitProjection(f.input.layout, f.input.layout.order, f.input.viewport, 16, 1));
  assert.deepEqual(f.commands.filter(c => c.type === 'announce').map(c => c.type === 'announce' && c.message), [{ kind: 'fit', count: 2 }]);
});

test('reference 100-task and 980-task plans use current work on rail and board; Fit shows all', () => {
  for (const seed of [arrowMid(), generateLargePlan()]) for (const width of [330, 570, 930, 1478]) {
    const f = open(seed.map(i => ({ ...i, status: i.status ?? 'pending' })), width, width > 600 ? 540 : 300);
    assert.equal(f.c.value.transform.zoom, .8);
    assert.equal(f.c.value.selected, null);
    f.c.dispatch({ type: 'fit' });
    assert.deepEqual(f.c.value.transform, fitProjection(f.input.layout, f.input.layout.order, f.input.viewport, 16, 1));
  }
});

test('Focus current work restores opening framing without selection, focus or filter changes and announces once', () => {
  const f = open([task('A', 'working'), task('B', 'pending', ['A']), task('C', 'done')], 330, 540);
  f.c.dispatch({ type: 'filters', status: 'unfinished', group: null });
  f.c.dispatch({ type: 'current' });
  const target = f.c.value.transform;
  f.c.dispatch({ type: 'select', id: 'B' });
  f.c.dispatch({ type: 'fit' });
  f.c.dispatch({ type: 'pan', x: 100, y: -80 });
  f.commands.length = 0;
  f.c.dispatch({ type: 'current' });
  assert.deepEqual(f.c.value.transform, target);
  assert.equal(f.c.value.selected, 'B');
  assert.equal(f.c.value.status, 'unfinished');
  assert.equal(f.c.value.group, null);
  assert.deepEqual(f.commands.filter(c => c.type === 'announce').map(c => c.type === 'announce' && c.message), [{ kind: 'current' }]);
  assert.equal(f.commands.some(c => c.type === 'selection' || c.type === 'focus' || c.type === 'filters'), false);
});

// The rendered studio-site plan: four roots, three middle tasks, then two later tasks. Four columns
// are too wide for any rail or phone, so opening and Focus current work frame current work.
const studio = [
  task('R1', 'done'), task('R2', 'done'), task('R3', 'skipped'), task('R4', 'done'),
  task('W', 'working', ['R1']), task('N', 'pending', ['R2']), task('Y', 'pending', ['R4']),
  task('T', 'pending', ['W', 'N']), task('P', 'pending', ['T', 'Y']),
];
const MARGIN = 16;
function cardBox(f: ReturnType<typeof open>, id: string) {
  const slot = f.input.layout.positions.get(id)!, t = f.c.value.transform;
  return { left: t.x + slot.x * t.zoom, right: t.x + (slot.x + metrics.width) * t.zoom, top: t.y + slot.y * t.zoom, bottom: t.y + (slot.y + metrics.height) * t.zoom };
}
function contentBox(f: ReturnType<typeof open>) {
  const boxes = f.input.layout.order.map(id => cardBox(f, id));
  return { left: Math.min(...boxes.map(b => b.left)), right: Math.max(...boxes.map(b => b.right)), top: Math.min(...boxes.map(b => b.top)), bottom: Math.max(...boxes.map(b => b.bottom)) };
}

test('symptom A: a rail opening leaves no empty band above the first row when every row fits', () => {
  // Measured rail canvas at 390 px: 342 x 410 CSS px (content 4 rows at 80% plus the 32 px allowance).
  const f = open(studio, 342, 410);
  const content = contentBox(f), w = cardBox(f, 'W');
  assert.equal(f.c.value.transform.zoom, .8);
  assert.ok(content.top >= -.5 && content.bottom <= 410.5, `every row in view: ${JSON.stringify(content)}`);
  assert.ok(Math.abs(content.top - MARGIN) <= 1, `no empty band above the first row: top ${content.top}`);
  assert.ok(Math.abs((w.left + w.right) / 2 - 171) <= 1, 'the current card is centred horizontally');
});

test('symptom B: a coarse phone opening shows the current row at the top and the card centred, not offset', () => {
  // Measured phone map at 375 px: 325 x 298 CSS px at full size.
  const f = open(studio, 325, 298, { readable: 1 });
  const w = cardBox(f, 'W');
  assert.equal(f.c.value.transform.zoom, 1);
  assert.ok(Math.abs(w.top - MARGIN) <= 1, `the current row starts at the top: ${w.top}`);
  assert.ok(Math.abs((w.left + w.right) / 2 - 162.5) <= 1, `the card is centred, not held to one side: ${w.left}..${w.right}`);
});

/** No empty canvas beyond the content on an axis it overflows; all of it inside the frame where it fits. */
function assertOnPlan(f: ReturnType<typeof open>, width: number, height: number, label: string) {
  const c = contentBox(f), eps = .5;
  const axis = (lo: number, hi: number, size: number, name: string) => {
    if (hi - lo + 2 * MARGIN <= size + eps) assert.ok(lo >= -eps && hi <= size + eps && Math.abs((lo + hi) / 2 - size / 2) <= 1, `${label}: ${name} fits, so all of it shows centred (${lo}..${hi} of ${size})`);
    else assert.ok(lo <= MARGIN + eps && hi >= size - MARGIN - eps, `${label}: ${name} overflows, so no band beyond the edge (${lo}..${hi} of ${size})`);
  };
  axis(c.left, c.right, width, 'x'); axis(c.top, c.bottom, height, 'y');
}

test('the current-work frame stays on the plan on rail, phone and board for the studio plan and both reference plans', () => {
  for (const [width, height, readable] of [[342, 410, undefined], [330, 320, undefined], [325, 298, 1], [343, 300, 1], [570, 540, undefined], [930, 540, undefined]] as const) {
    const f = open(studio, width, height, readable ? { readable } : {});
    assertOnPlan(f, width, height, `studio ${width}x${height}`);
    const w = cardBox(f, 'W');
    assert.ok(w.left >= -.5 && w.right <= width + .5 && w.top >= -.5 && w.bottom <= height + .5, `studio ${width}x${height}: the current card is whole`);
  }
  for (const seed of [arrowMid(), generateLargePlan()]) for (const width of [330, 570, 930, 1478]) {
    const height = width > 600 ? 540 : 300;
    const f = open(seed.map(i => ({ ...i, status: i.status ?? 'pending' })), width, height);
    assertOnPlan(f, width, height, `reference ${seed.length} ${width}`);
  }
});

test('the current card is centred, unless an edge of the plan would then leave a band inside the margin', () => {
  // Middle column of a wide plan: centred.
  const mid = open(studio, 342, 410);
  const w = cardBox(mid, 'W');
  assert.ok(Math.abs((w.left + w.right) / 2 - 171) <= 1);
  // A card in the first column cannot be centred without empty canvas to its left: the plan's edge meets the margin.
  const first = open([task('A', 'working'), task('B', 'pending', ['A']), task('C', 'pending', ['B']), task('D', 'pending', ['C'])], 330, 300, { readable: 1 });
  assert.equal(cardBox(first, 'A').left, MARGIN);
  // A card in the last column: the plan's right edge meets the right margin.
  const last = open([task('A', 'done'), task('B', 'pending', ['A']), task('C', 'pending', ['B']), task('D', 'working', ['C'])], 330, 300, { readable: 1 });
  assert.equal(contentBox(last).right, 330 - MARGIN);
  // A card in the last of many rows: the plan's last row meets the bottom margin.
  const rows = Array.from({ length: 6 }, (_, n) => task(`R${n}`, n === 5 ? 'working' : 'pending'));
  const bottom = open([...rows, task('X', 'pending', ['R0']), task('Y', 'pending', ['X']), task('Z', 'pending', ['Y'])], 330, 300, { readable: 1 });
  assert.equal(contentBox(bottom).bottom, 300 - MARGIN);
  // A card in a middle row: centred, so neither of its edges fades.
  const middle = open([...Array.from({ length: 10 }, (_, n) => task(`R${n}`, n === 3 ? 'working' : 'pending')), task('X', 'pending', ['R0']), task('Y', 'pending', ['X']), task('Z', 'pending', ['Y'])], 330, 300, { readable: 1 });
  assert.equal((cardBox(middle, 'R3').top + cardBox(middle, 'R3').bottom) / 2, 150);
});

test('content shorter than the frame keeps all rows and the reserved room: a single touch row stays centred in its padded frame', () => {
  const row = [task('A', 'working'), task('B', 'pending', ['A']), task('C', 'pending', ['B']), task('D', 'pending', ['C'])];
  // A single full-size row on a coarse pointer: 100 px of cards in a 196 px frame (48 px above and below).
  const f = open(row, 343, 196, { readable: 1 });
  const c = contentBox(f);
  assert.equal(c.top, 48);
  assert.equal(c.bottom, 148);
  // Two rows at 80% in a 320 px rail frame: both rows show, centred.
  const two = open([task('A', 'working'), task('B'), task('C', 'pending', ['A']), task('D', 'pending', ['C']), task('E', 'pending', ['D'])], 342, 320);
  assertOnPlan(two, 342, 320, 'two rows');
});

test('Focus current work equals the opening frame after panning, Fit and filters, for the studio plan on rail and phone', () => {
  for (const [width, height, readable] of [[342, 410, undefined], [325, 298, 1]] as const) {
    const f = open(studio, width, height, readable ? { readable } : {});
    const opening = f.c.value.transform;
    f.c.dispatch({ type: 'pan', x: 140, y: -90 }); f.c.dispatch({ type: 'fit' });
    f.commands.length = 0;
    f.c.dispatch({ type: 'current' });
    assert.deepEqual(f.c.value.transform, opening);
    assert.deepEqual(f.commands.filter(c => c.type === 'announce').map(c => c.type === 'announce' && c.message), [{ kind: 'current' }]);
    assert.equal(f.c.value.selected, null);
    // Repeated polls never re-frame it.
    f.c.dispatch({ type: 'pan', x: 30, y: 30 });
    const panned = f.c.value.transform;
    f.c.reconcile({ ...f.input, working: ['W'] });
    assert.deepEqual(f.c.value.transform, panned);
  }
});

test('the opening view leaves no card at an edge: it moves a little, or is drawn a little smaller', () => {
  const size = { width: 106, height: 64 };
  const layoutOf = (places: [number, number][]) => ({ order: places.map((_, i) => `${i}`), positions: new Map(places.map(([x, y], i) => [`${i}`, { x, y, column: 0, row: 0 }])), metrics: size }) as unknown as MapInteractionInput['layout'];
  const edges = (layout: MapInteractionInput['layout'], t: { x: number; y: number; zoom: number }) => [...layout.positions.values()].map(p => ({ left: p.x * t.zoom + t.x, top: p.y * t.zoom + t.y, right: (p.x + size.width) * t.zoom + t.x, bottom: (p.y + size.height) * t.zoom + t.y }));
  // Three columns that miss the canvas by a few pixels: at 100% the first card would stand at the left edge and the third at the right one.
  const wide = layoutOf([[0, 0], [132, 0], [264, 0], [396, 0], [528, 0]]), room = { width: 372, height: 280 };
  const t = openingFrame(wide, wide.order, ['2'], room, 1, .8);
  assert.ok(t.zoom >= .9 && t.zoom < 1, `${t.zoom}`);
  for (const box of edges(wide, t)) for (const gap of [box.left, room.width - box.right]) assert.ok(gap <= -16 || gap >= 12, JSON.stringify(box));
  assert.equal(openingFrame(wide, wide.order, ['2'], room, 1).zoom, 1, 'never under the smallest zoom it is given');
  // Rows a small move sets free: the target stays whole and the zoom as it was.
  const tall = layoutOf([[0, 0], [0, 80], [0, 160], [0, 290], [0, 420], [0, 550]]), view = { width: 372, height: 244 };
  const moved = openingFrame(tall, tall.order, ['2'], view, 1, .8), rows = edges(tall, moved);
  assert.equal(moved.zoom, 1);
  assert.ok(rows[2]!.top >= 16 && rows[2]!.bottom <= view.height - 16);
  for (const box of rows) for (const gap of [box.top, view.height - box.bottom]) assert.ok(gap <= -16 || gap >= 12, JSON.stringify(rows));
});

test('a whole plan is shown with the arrows that run outside its cards', () => {
  // B and C were finished before A, so the arrows from A past them stay.
  const items = [task('A'), task('B', 'done', ['A']), task('C', 'done', ['B', 'A']), task('D', 'pending', ['C', 'B', 'A'])];
  const layout = new MapArrangement().arrange(new DependencyMapLayout().compute(graphItems(items), CARD_METRICS, BASE_WIDTH), { room: { width: 1300, height: 104 }, full: .95, narrow: 560 });
  const lowest = Math.max(...layout.links.flatMap(([from, to]) => laneOf(layout, from, to)));
  assert.ok(lowest > layout.height, 'an arrow passes under the last card');
  const f = open(items, 1332, 200, { layout }), room = f.input.viewport;
  f.c.dispatch({ type: 'fit' });
  const t = f.c.value.transform, top = Math.min(...[...layout.positions.values()].map(slot => slot.y));
  assert.ok(lowest * t.zoom + t.y <= room.height - 16 + .5 && top * t.zoom + t.y >= 16 - .5, JSON.stringify(t));
  // A lower canvas in which the cards alone would still fit cuts none of them off either.
  const bottom = Math.max(...[...layout.positions.values()].map(slot => slot.y)) + layout.metrics.height, low = Math.ceil(bottom * t.zoom + t.y) + 13;
  f.c.reconcile({ ...f.input, viewport: { ...room, height: low } });
  const after = f.c.value.transform;
  assert.ok(low < room.height - 2 && lowest * after.zoom + after.y <= low && top * after.zoom + after.y >= 0, `${low}: ${JSON.stringify(after)}`);
  // The arrows from A past the others are drawn in a completion preview that takes those as done, and only then make room for themselves.
  const pending = items.map(i => ({ ...i, status: 'pending' as const })), zoom = (assumed: string[]) => { f.c.reconcile({ ...f.input, items: pending, viewport: { ...room, height: 118 }, assumed }); f.c.dispatch({ type: 'fit' }); return f.c.value.transform.zoom; };
  assert.ok(zoom(['B', 'C']) < zoom([]), 'Fit includes them');
  const fits = new Map([['B', 'C'], []].map(assumed => [assumed.join(), zoom(assumed)])), before = (assumed: string[]) => fits.get(assumed.join());
  // The same for the arrows of an earlier moment of the replay, in which B and C were finished before A.
  f.c.showing({ statusOf: id => id === 'B' || id === 'C' ? 'done' : 'pending', rewired: () => false, label: 'Earlier' });
  assert.equal(zoom([]), before(['B', 'C']));
  f.c.showing(null);
  assert.equal(zoom([]), before([]));
  // A skipped A is still waited for in a plan, and frees the others on a map that says so: then no arrow passes them.
  const skipped = items.map(i => i.id === 'A' ? { ...i, status: 'skipped' as const } : i), fit = (settled?: string[]) => { f.c.reconcile({ ...f.input, items: skipped, viewport: { ...room, height: 118 }, ...(settled ? { settled } : {}) }); f.c.dispatch({ type: 'fit' }); return f.c.value.transform.zoom; };
  assert.ok(fit() < fit(['A', 'B', 'C']));
  assert.equal(fit(['A', 'B', 'C']), zoom([]));
  // One that leads to a hidden card is not drawn.
  assert.deepEqual(fitProjection(layout, ['C', 'D'], room, 16, 1, layout.edges.filter(([from]) => from === 'C')), fitProjection(layout, ['C', 'D'], room, 16, 1));
});

test('a map with supplied states that cannot open whole opens on whole cards', () => {
  const size = { width: 212, height: 76 };
  const layoutOf = (columns: number, rows: number, shift = 0) => ({ order: Array.from({ length: columns * rows }, (_, i) => `${i}`), positions: new Map(Array.from({ length: columns * rows }, (_, i) => [`${i}`, { x: (i % columns) * 264, y: Math.floor(i / columns) * 94 + (i % columns) * shift, column: 0, row: 0 }])), metrics: size }) as unknown as MapInteractionInput['layout'];
  const crossing = (layout: MapInteractionInput['layout'], t: { x: number; y: number; zoom: number }, room: { width: number; height: number }) => [...layout.positions.values()].map(p => [p.x * t.zoom + t.x, p.y * t.zoom + t.y, (p.x + size.width) * t.zoom + t.x, (p.y + size.height) * t.zoom + t.y] as const)
    // A few pixels are a sliver, not a cut card.
    .filter(([left, top, right, bottom]) => right > 0 && bottom > 0 && left < room.width && top < room.height && (left < -9 || top < -9 || right > room.width + 9 || bottom > room.height + 9) && right > 9 && bottom > 9 && left < room.width - 9 && top < room.height - 9).length;
  // In step, any frame: no half card, never under the smallest zoom, and the wanted card is whole.
  for (const room of [{ width: 900, height: 420 }, { width: 700, height: 333 }, { width: 1076, height: 505 }, { width: 640, height: 610 }]) for (const target of ['0', '27', '59']) {
    const layout = layoutOf(6, 10), t = wholeCardsFrame(layout, layout.order, [target], room, 1, .7), at = layout.positions.get(target)!;
    assert.equal(crossing(layout, t, room), 0, `${room.width}x${room.height} on ${target}: ${JSON.stringify(t)}`);
    assert.ok(t.zoom >= .7 - .001 && t.zoom <= 1.001);
    assert.ok(at.x * t.zoom + t.x >= 0 && (at.x + size.width) * t.zoom + t.x <= room.width && at.y * t.zoom + t.y >= 0 && (at.y + size.height) * t.zoom + t.y <= room.height, 'the card it is for is whole');
  }
  // Columns out of step with each other cannot all end between two cards: as few as can be are cut.
  const uneven = layoutOf(6, 10, 31), room = { width: 900, height: 420 }, least = wholeCardsFrame(uneven, uneven.order, ['27'], room, 1, .7);
  assert.ok(crossing(uneven, least, room) <= crossing(uneven, openingFrame(uneven, uneven.order, ['27'], room, .85, .7), room));
  assert.equal(mapFraming(uneven, 900, false, true).overview, .8, 'whole from the same size as a reported plan');
  assert.equal(mapFraming(uneven, 900, false).wholeCards, undefined, 'a reported plan opens as it did');
});

test('a filter that hides cards frames the visible plan: no band where the hidden cards were', () => {
  const f = open(studio, 342, 410);
  f.c.dispatch({ type: 'filters', status: 'unfinished', group: null });
  f.c.dispatch({ type: 'current' });
  // The done roots are hidden; the visible plan starts at the first middle column.
  const shown = f.input.layout.order.filter(id => ['pending', 'working', 'blocked'].includes(f.input.items.find(i => i.id === id)!.status));
  const boxes = shown.map(id => cardBox(f, id));
  const left = Math.min(...boxes.map(b => b.left)), right = Math.max(...boxes.map(b => b.right));
  assert.ok(left >= -.5 && (right - left + 2 * MARGIN > 342 ? left <= MARGIN + .5 && right >= 342 - MARGIN - .5 : right <= 342.5), JSON.stringify({ left, right }));
});
