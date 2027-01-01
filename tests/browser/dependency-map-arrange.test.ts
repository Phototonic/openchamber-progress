// Where cards go on the canvas: direction, card size, gaps, lanes and what stays put (docs/ui/map.md, Layout).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { graphItems } from '../../shared/plan-graph.ts';
import { BASE_WIDTH, COMPACT_CARD, FULL_CARD, MapArrangement, laneOf, type ArrangeFor } from '../../ui/shared/dependency-map-arrange.ts';
import { mapRoom } from '../../ui/shared/dependency-map-canvas.ts';
import { arrowPaths, CARD_METRICS, PAD } from '../../ui/shared/dependency-map-drawing.ts';
import { DependencyMapLayout, neighbour, type MapLayout } from '../../ui/shared/dependency-map-layout.ts';
import type { ItemView } from '../../ui/shared/model.ts';
import { arrowMid } from '../fixtures/dependency-map-arrows.ts';
import { generateLargePlan } from '../fixtures/large-plan.ts';

const task = (id: string, dependencies: string[] = [], status: ItemView['status'] = 'pending'): ItemView => ({ id, title: id, kind: 'task', status, dependencies });
const base = (items: ItemView[], cache = new DependencyMapLayout()) => cache.compute(graphItems(items), CARD_METRICS, BASE_WIDTH);
const frame = (width: number, height: number): ArrangeFor => ({ room: { width, height }, full: .85, narrow: 560 });
/** The same for a map with supplied states and a mouse: a canvas with 16 px around the plan, or 32 px from 640 px. */
const supplied = (width: number, height: number, coarse = false): ArrangeFor => { const edge = !coarse && width >= 608 ? 64 : 32; return mapRoom({ width: width + edge, height: height + edge, room: height + edge }, coarse, true); };
/** Seven tasks, one of them without an arrow. */
const seven = () => [task('T1'), task('T2'), task('T3', ['T2']), task('T4', ['T3']), task('T5', ['T3']), task('T6', ['T4']), task('T7', ['T5', 'T6'])];
const chain = (n: number, loose: number) => [...Array.from({ length: n }, (_, k) => task(`S${k}`, k ? [`S${k - 1}`] : [])), ...Array.from({ length: loose }, (_, k) => task(`L${k}`))];
const places = (layout: MapLayout) => layout.order.map(id => { const { x, y } = layout.positions.get(id)!; return [id, x, y]; });
/** Cards without an arrow stand in list order past the linked ones and every lane, in rows from the top. */
function beside(layout: MapLayout, name: string) {
  const linked = new Set(layout.edges.flat()), slots = (own: boolean) => layout.order.filter(id => linked.has(id) === own).map(id => layout.positions.get(id)!), loose = slots(false);
  const least = Math.min(...loose.map(slot => slot.x));
  assert.equal(layout.direction, 'down', name);
  assert.ok(slots(true).every(slot => slot.x + layout.metrics.width < least) && layout.edges.every(([from, to]) => laneOf(layout, from, to).every(x => x < least)), `${name}: beside the linked cards and their arrows`);
  assert.equal(loose[0]!.y, 0, name);
  loose.slice(1).forEach((slot, n) => assert.ok(slot.y > loose[n]!.y || slot.y === loose[n]!.y && slot.x > loose[n]!.x, `${name}: in list order`));
  sound(layout, name);
}
const TALL = frame(940, 745), WIDE = frame(1300, 480), NARROW = frame(364, 420);
/** Ten tasks in five steps, with one arrow that passes a step. */
const plan = () => [task('A'), task('Z'), task('B', ['A']), task('C', ['B']), task('I', ['Z', 'B']), task('L', ['B']), task('T', ['C', 'I']), task('M', ['C', 'L']), task('H', ['I']), task('R', ['T', 'M', 'H', 'A'])];
const listed = (seed: readonly { status?: ItemView['status'] }[]) => seed.map(item => ({ ...item, status: item.status ?? 'pending' })) as ItemView[];
const edgeless = (n: number) => Array.from({ length: n }, (_, k) => task(`T${k}`));

/** No card on another, all inside the plan's box, and no long arrow's lane behind a card, be it linked or not. */
function sound(layout: MapLayout, name: string) {
  const { width, height } = layout.metrics, down = layout.direction === 'down', slots = [...layout.positions];
  const rows = new Map<number, [string, { x: number; y: number }][]>();
  for (const [id, slot] of slots) {
    assert.ok(slot.x >= 0 && slot.y >= 0 && slot.x + width <= layout.width && slot.y + height <= layout.height, `${name}: ${id} is inside`);
    const key = slot.y; (rows.get(key) ?? rows.set(key, []).get(key)!).push([id, slot]);
  }
  if (slots.length <= 120) { for (const [n, [a, p]] of slots.entries()) for (const [b, q] of slots.slice(n + 1)) assert.ok(Math.abs(p.x - q.x) >= width || Math.abs(p.y - q.y) >= height, `${name}: ${a} and ${b} overlap`); }
  else for (const row of rows.values()) { row.sort((a, b) => a[1].x - b[1].x); row.slice(1).forEach(([id, slot], n) => assert.ok(slot.x - row[n]![1].x >= width, `${name}: ${id} overlaps`)); }
  const steps = new Map<number, number[]>(), linked = new Set(layout.edges.flat());
  for (const [id, slot] of slots) if (linked.has(id)) (steps.get(slot.column) ?? steps.set(slot.column, []).get(slot.column)!).push(down ? slot.x : slot.y);
  for (const [from, to] of layout.edges) {
    const first = layout.positions.get(from)!.column, last = layout.positions.get(to)!.column, lane = laneOf(layout, from, to);
    if (last - first > 1) assert.ok(lane.length, `${name}: ${from} to ${to} has a lane`);
    if (lane.length === last - first - 1) lane.forEach((at, n) => assert.ok(steps.get(first + 1 + n)!.every(card => at < card || at > card + (down ? width : height)), `${name}: ${from} to ${to} runs behind a card of step ${first + 1 + n}`));
    if (lane.length === last - first - 1) for (const [id, slot] of slots) if (!linked.has(id)) lane.forEach((at, n) => {
      const begin = (first + 1 + n) * (down ? height + layout.metrics.rowGap : width + layout.metrics.columnGap), along = down ? slot.y : slot.x, side = down ? slot.x : slot.y;
      assert.ok(along >= begin + (down ? height : width) || along + (down ? height : width) <= begin || at < side || at > side + (down ? width : height), `${name}: ${from} to ${to} runs behind ${id}, which has no arrow`);
    });
  }
}

test('the direction with the larger cards is chosen for the frame, and across when both are alike', () => {
  const tall = new MapArrangement().arrange(base(plan()), TALL), wide = new MapArrangement().arrange(base(plan()), WIDE);
  assert.deepEqual([tall.direction, !!tall.compact], ['down', false]);
  assert.equal(wide.direction, 'across');
  assert.equal(new MapArrangement().arrange(base([task('A'), task('B', ['A'])]), frame(700, 700)).direction, 'across');
  sound(tall, 'tall'); sound(wide, 'wide');
  // The step runs along the direction.
  for (const [layout, key] of [[tall, 'y'], [wide, 'x']] as const) for (const [from, to] of layout.edges) assert.ok(layout.positions.get(from)![key] < layout.positions.get(to)![key]);
});

test('a narrow frame gets compact cards instead of shrunken full ones', () => {
  const layout = new MapArrangement().arrange(base(plan()), NARROW);
  assert.equal(layout.compact, true);
  assert.deepEqual([layout.metrics.width, layout.metrics.height], [COMPACT_CARD.width, COMPACT_CARD.height]);
  sound(layout, 'narrow');
  assert.equal(new MapArrangement().arrange(base([task('A'), task('B', ['A'])]), frame(364, 420)).metrics.width, FULL_CARD.width, 'two cards still fit whole');
});

test('a wide canvas has full cards, whatever part of the plan they show', () => {
  for (const items of [plan(), seven(), edgeless(40), listed(arrowMid()), listed(generateLargePlan())]) for (const o of [frame(1000, 500), supplied(600, 500), supplied(900, 300), supplied(700, 400, true)]) assert.equal(new MapArrangement().arrange(base(items), o).metrics.width, FULL_CARD.width);
});

test('cards without an arrow start below the lanes of the arrows that run outside the plan', () => {
  const arranged = new MapArrangement().arrange(base([task('A'), task('B', ['A']), task('C', ['B', 'A']), task('D', ['C', 'B', 'A']), task('L1'), task('L2')]), WIDE);
  assert.equal(arranged.direction, 'across');
  // The arrows from A past B and C are drawn once one of those is finished first. Their lanes are kept free.
  const lanes = arranged.links.flatMap(([from, to]) => laneOf(arranged, from, to)), linked = ['A', 'B', 'C', 'D'].map(id => arranged.positions.get(id)!.y + arranged.metrics.height);
  assert.ok(Math.max(...lanes) > Math.max(...linked), 'an arrow passes under the cards');
  for (const id of ['L1', 'L2']) assert.ok(arranged.positions.get(id)!.y > Math.max(...lanes) + 20, `${id} is clear of it`);
  sound(arranged, 'lanes outside');
});

test('the rows of cards without an arrow are as long as shows most of the plan at once', () => {
  const rows = (layout: MapLayout) => new Set(layout.order.filter(id => id.startsWith('L')).map(id => layout.positions.get(id)!.y)).size;
  // Under two linked cards: as few in a row as those are wide would make one tall column of them.
  for (const [alone, most] of [[9, 3], [60, 8]] as const) { const layout = new MapArrangement().arrange(base(chain(2, alone)), frame(940, 560)); assert.ok(rows(layout) <= most, `${alone}: ${rows(layout)}`); sound(layout, `${alone} below two`); }
});

test('room that is left over goes between the cards only where the whole plan is shown', () => {
  const gaps = (items: ItemView[], room: ArrangeFor) => { const { metrics: { columnGap, rowGap } } = new MapArrangement().arrange(base(items), room); return [columnGap, rowGap]; };
  const least = [FULL_CARD.step.across, FULL_CARD.side.across], grid = [FULL_CARD.side.down, FULL_CARD.side.down];
  // Three steps in a wide canvas have room. One too low for a plan leaves room beside it, which it does not take.
  assert.deepEqual([gaps(chain(3, 0), frame(1400, 200))[0]! > least[0]!, gaps(seven(), frame(2000, 250))], [true, least]);
  assert.deepEqual([gaps(edgeless(6), frame(1000, 500))[0]! > grid[0]!, gaps(edgeless(60), frame(1000, 500))], [true, grid]);
  // A touch screen shows a plan of full cards whole only at their own size.
  const touch = (height: number) => gaps(chain(3, 0), supplied(1000, height, true))[0];
  assert.deepEqual([touch(95), touch(110)! > least[0]!], [least[0], true]);
});

test('the margin around the map does not decide which canvas is narrow', () => {
  const narrow = (width: number, coarse = false) => { const o = mapRoom({ width, height: 604, room: 604 }, coarse); return o.room!.width < o.narrow; };
  assert.deepEqual([560, 598, 623, 624, 639, 640, 760].map(width => narrow(width)), [true, true, true, false, false, false, false]);
  assert.deepEqual([591, 592, 640].map(width => narrow(width, true)), [true, false, false], 'by touch');
  // A board of 1000 px: 28 tasks, two of them linked, keep the small cards that show most of them.
  const items = Array.from({ length: 28 }, (_, n) => task(`T${n}`, n === 1 ? ['T0'] : []));
  assert.equal(new MapArrangement().arrange(base(items), mapRoom({ width: 598, height: 523, room: 523 }, false)).compact, true);
});

test('nothing but the plan and a clear change of the frame moves a card', () => {
  const kept = new MapArrangement(), logical = base(plan()), first = kept.arrange(logical, TALL);
  for (const [w, h] of [[940, 745], [900, 745], [940, 640], [1100, 800], [800, 640]]) assert.equal(kept.arrange(logical, frame(w!, h!)), first, `${w}x${h}`);
  // Small steps in one direction: the reference stays the frame it was arranged for.
  const wide = kept.arrange(logical, WIDE);
  assert.equal(wide.direction, 'across', 'another shape of frame');
  assert.equal(kept.arrange(logical, frame(1250, 520)), wide);
  // The same input gives the same places, in another instance too.
  assert.deepEqual([...new MapArrangement().arrange(base(plan()), TALL).positions], [...first.positions]);
  // A status is not an input: the logical layout stays the same object.
  const cache = new DependencyMapLayout(), before = base(plan(), cache);
  assert.equal(base(plan().map(item => ({ ...item, status: 'done' })), cache), before);
});

test('a map that no longer shows the whole plan readably takes the direction that does', () => {
  const kept = new MapArrangement(), logical = base(plan()), before = kept.arrange(logical, frame(1200, 720));
  assert.deepEqual([before.direction, before.compact], ['down', false]);
  // A strip came under it: down is 79% now and across 81%, which is less than the usual 25% better.
  const after = kept.arrange(logical, frame(1200, 590));
  assert.deepEqual([after.direction, after.compact], ['across', false]);
});

test('a drawn map too large to be seen whole stays when a strip comes under it', () => {
  const kept = new MapArrangement(), logical = base(listed(generateLargePlan())), before = kept.arrange(logical, frame(634, 422));
  assert.equal(kept.arrange(logical, frame(634, 270)), before);
  assert.equal(kept.arrange(logical, frame(364, 270)).compact, true, 'a narrow frame still gets compact cards');
});

test('the first cards without an arrow that come to a very large plan together with a resize get their places', () => {
  const kept = new MapArrangement(), linked = chain(60, 0), before = kept.arrange(base(linked), supplied(560, 406));
  const after = kept.arrange(base(chain(60, 3)), supplied(900, 406));
  assert.equal(after.direction, before.direction);
  assert.ok([...after.positions.values(), { x: after.width, y: after.height }].every(({ x, y }) => Number.isFinite(x) && Number.isFinite(y)));
  sound(after, 'sixty steps and three cards');
});

test('an unmeasured frame is only a guess: the first real size decides', () => {
  const kept = new MapArrangement(), logical = base(plan());
  kept.arrange(logical, { ...TALL, room: null });
  assert.equal(kept.arrange(logical, NARROW).compact, true);
});

test('until its map is seen, a frame of another size arranges it as if it opened there', () => {
  const logical = base(plan()), anew = (o: ArrangeFor) => new MapArrangement().arrange(logical, o).key;
  // By the rule for a drawn map this one stays down: across is not 25% larger.
  const [first, second] = [frame(1100, 745), frame(1100, 540)], drawn = new MapArrangement();
  drawn.arrange(logical, first);
  assert.notEqual(drawn.arrange(logical, second).direction, new MapArrangement().arrange(logical, second).direction);
  const hidden = new MapArrangement(true);
  assert.equal(hidden.see(), false, 'nothing is there to be seen');
  hidden.arrange(logical, { ...first, room: null });
  assert.equal(hidden.see(), false, 'a frame without a size shows nothing');
  for (const o of [first, second, NARROW, frame(400, 420), second, first]) assert.equal(hidden.arrange(logical, o).key, anew(o), `${o.room!.width}x${o.room!.height}`);
  // The height settles by a little while the map opens: that is no other opening.
  const opened = hidden.arrange(logical, frame(1100, 715));
  assert.equal(opened.key, anew(first));
  assert.equal(hidden.see(), true);
  assert.equal(hidden.arrange(logical, second).direction, opened.direction, 'seen: only a clear gain turns it');
  // A plan that is revised before anyone saw it is not a drawn one either.
  const revised = base([...plan(), task('N', ['B']), task('O')]);
  assert.notEqual(hidden.arrange(revised, second).key, new MapArrangement().arrange(revised, second).key);
  const unseen = new MapArrangement(true); unseen.arrange(logical, second);
  assert.deepEqual(unseen.arrange(revised, second), new MapArrangement().arrange(revised, second));
  hidden.clear();
  hidden.arrange(logical, first);
  assert.equal(hidden.arrange(logical, second).key, anew(second), 'another reading has not been seen');
});

test('a revised plan keeps the places of the cards that stay on their step', () => {
  const kept = new MapArrangement(), cache = new DependencyMapLayout(), before = kept.arrange(base(plan(), cache), TALL);
  const after = kept.arrange(base([...plan(), task('N', ['B']), task('O')], cache), TALL);
  sound(after, 'revised');
  assert.equal(after.direction, before.direction);
  for (const [id, slot] of before.positions) assert.deepEqual([after.positions.get(id)!.x, after.positions.get(id)!.y], [slot.x, slot.y], id);
  assert.ok(after.positions.get('O')!.y > Math.max(...[...before.positions.values()].map(slot => slot.y)), 'a card without an arrow goes below');
  const fewer = kept.arrange(base(plan().filter(item => item.id !== 'L').map(item => ({ ...item, dependencies: item.dependencies!.filter(id => id !== 'L') })), cache), TALL);
  sound(fewer, 'removed');
  for (const [id, slot] of fewer.positions) assert.equal(slot.x, before.positions.get(id)!.x, id);
});

test('a plan without prerequisites is a grid in list order that suits the frame', () => {
  const six = new MapArrangement().arrange(base(edgeless(6)), TALL), slots = [...Array(6).keys()].map(n => six.positions.get(`T${n}`)!);
  assert.equal(new Set(slots.map(slot => slot.x)).size, 2);
  slots.slice(1).forEach((slot, n) => assert.ok(slot.y > slots[n]!.y || slot.y === slots[n]!.y && slot.x > slots[n]!.x, 'read like a page'));
  for (const n of [1, 2, 7, 40, 300]) for (const room of [TALL, WIDE, NARROW]) sound(new MapArrangement().arrange(base(edgeless(n)), room), `${n} cards`);
});

test('the arrow keys go to the nearest card on that side in either direction', () => {
  const layout = new MapArrangement().arrange(base(plan()), TALL), all = new Set(layout.order);
  assert.equal(neighbour(layout, 'A', all, 'down'), 'B');
  assert.equal(neighbour(layout, 'B', all, 'up'), 'A');
  const step = ['L', 'C', 'I'].sort((a, b) => layout.positions.get(a)!.x - layout.positions.get(b)!.x);
  assert.equal(neighbour(layout, step[1]!, all, 'left'), step[0]);
  assert.equal(neighbour(layout, step[1]!, all, 'right'), step[2]);
});

test('an arrow starts and ends on the sides that face each other', () => {
  for (const room of [TALL, WIDE]) {
    const layout = new MapArrangement().arrange(base(plan()), room), path = arrowPaths(layout, layout.edges), { width, height } = layout.metrics;
    for (const [from, to] of layout.edges) {
      const n = path(from, to).match(/-?\d+(?:\.\d+)?/g)!.map(Number), a = layout.positions.get(from)!, b = layout.positions.get(to)!;
      const [x1, y1, x2, y2] = [n[0]! - PAD, n[1]! - PAD, n.at(-2)! - PAD, n.at(-1)! - PAD];
      if (layout.direction === 'down') assert.ok(Math.abs(y1 - a.y - height) < 1 && y2 <= b.y && b.y - y2 < 6 && x1 >= a.x && x1 <= a.x + width && x2 >= b.x && x2 <= b.x + width, `${from} to ${to}`);
      else assert.ok(Math.abs(x1 - a.x - width) < 1 && x2 <= b.x && b.x - x2 < 6 && y1 >= a.y && y1 <= a.y + height && y2 >= b.y && y2 <= b.y + height, `${from} to ${to}`);
    }
  }
});

test('large plans stay sound and quick', () => {
  for (const seed of [arrowMid(), generateLargePlan()]) for (const room of [TALL, NARROW]) {
    const logical = base(listed(seed)), from = performance.now();
    const layout = new MapArrangement().arrange(logical, room);
    assert.ok(performance.now() - from < 400, `${layout.order.length} cards in ${performance.now() - from} ms`);
    assert.equal(layout.positions.size, layout.order.length);
    sound(layout, `${layout.order.length} cards`);
  }
});

test('cards without an arrow stand beside a plan that runs down where that shows it clearly larger', () => {
  const room = supplied(560, 560), layout = new MapArrangement().arrange(base(seven()), room);
  assert.deepEqual([layout.compact, layout.metrics.width, layout.metrics.height], [true, COMPACT_CARD.width, COMPACT_CARD.height]);
  beside(layout, 'seven');
  assert.ok(layout.width <= 560 && layout.height <= 560, 'the whole plan at its own size');
  // Nothing was seen of a guess, so it leaves no trace.
  const guessed = new MapArrangement(), logical = base(seven());
  guessed.arrange(logical, { ...room, room: null });
  assert.deepEqual(places(guessed.arrange(logical, room)), places(layout));
  // Several columns of them, no longer than the plan. A chain of three reads across here unless down is asked for.
  for (const [n, alone, o] of [[3, 6, { ...supplied(560, 406), across: .5 }], [4, 8, room]] as const) {
    const several = new MapArrangement().arrange(base(chain(n, alone)), o), linked = Math.max(...[...several.positions].filter(([id]) => id.startsWith('S')).map(([, slot]) => slot.y + several.metrics.height));
    beside(several, `${alone} beside ${n}`);
    assert.equal(several.height, linked);
  }
  // Arrows that pass a step may run outside the cards; the column starts past them.
  beside(new MapArrangement().arrange(base([...Array.from({ length: 5 }, (_, n) => task(`S${n}`, Array.from({ length: n }, (_, k) => `S${k}`))), task('L')]), room), 'long arrows');
});

test('cards without an arrow stay below without a clear gain, by touch, on a wide canvas and on the map of a plan of agents', () => {
  const below = (layout: MapLayout) => { const linked = new Set(layout.edges.flat()), of = (own: boolean) => layout.order.filter(id => linked.has(id) === own).map(id => layout.positions.get(id)!.y); return Math.min(...of(false)) > Math.max(...of(true)); };
  const at = (items: ItemView[], room: ArrangeFor) => new MapArrangement().arrange(base(items), room);
  // Beside a chain of ten the plan is 10% larger, beside one of eleven 9%.
  assert.deepEqual([10, 11].map(n => below(at(chain(n, 1), supplied(560, 1100)))), [false, true]);
  // A second column pays only where the whole plan is then shown. In a narrow rail it would be one more direction to move the map in.
  assert.ok(below(at(seven(), supplied(314, 366))));
  assert.deepEqual([supplied(591, 406), supplied(592, 406), supplied(700, 406), supplied(560, 406, true), mapRoom({ width: 592, height: 438, room: 438 }, false)].map(o => !!o.beside), [true, false, false, false, false]);
  for (const o of [supplied(592, 406), supplied(560, 406, true), mapRoom({ width: 592, height: 438, room: 438 }, false)]) assert.ok(below(at(seven(), o)));
  // Without it every card is where it was before there was a second place for them.
  const { beside: _, ...plain } = supplied(560, 560), before = at(seven(), plain);
  assert.deepEqual(places(before), [['T1', 105, 580], ['T2', 105, 0], ['T3', 105, 116], ['T4', 0, 232], ['T5', 209, 232], ['T6', 18, 348], ['T7', 94, 464]]);
  assert.deepEqual([before.direction, before.metrics.width, before.width, before.height], ['down', COMPACT_CARD.width, 359, 662]);
});

/** How a map stands after each size of its canvas, and how large it is on screen there. */
function through(items: ItemView[], sizes: [number, number][], fresh = false) {
  const logical = base(items), kept = new MapArrangement();
  return sizes.map(([width, height]) => {
    const layout = (fresh ? new MapArrangement() : kept).arrange(logical, supplied(width, height)), linked = new Set(layout.edges.flat()), alone = layout.order.filter(id => !linked.has(id)).map(id => layout.positions.get(id)!.x);
    sound(layout, `${width}x${height}`);
    const side = layout.direction === 'down' && Math.min(...alone) >= Math.max(...layout.order.filter(id => linked.has(id)).map(id => layout.positions.get(id)!.x + layout.metrics.width));
    return { place: side ? 'beside' : layout.direction === 'down' ? 'below' : 'across', card: layout.metrics.width, zoom: Math.min((layout.compact ? COMPACT_CARD : FULL_CARD).max, width / layout.width, height / layout.height) };
  });
}

test('a drawn map keeps cards without an arrow beside or below its plan for a small gain, and gives way to a clear one', () => {
  const now = (items: ItemView[], ...sizes: [number, number][]) => through(items, sizes).map(({ place }) => place), opened = (items: ItemView[], ...sizes: [number, number][]) => through(items, sizes, true).map(({ place }) => place);
  // A higher canvas: opened there they stand below, but drawn beside they are as large as before.
  assert.deepEqual(opened(chain(3, 1), [400, 420], [400, 520]), ['beside', 'below']);
  assert.deepEqual(now(chain(3, 1), [400, 420], [400, 520]), ['beside', 'beside']);
  // A lower one: beside would be 21% larger than the 85% it has below.
  assert.deepEqual(opened(seven(), [560, 680], [560, 560]), ['below', 'beside']);
  const [, low] = through(seven(), [[560, 680], [560, 560]]);
  assert.deepEqual([low!.place, low!.zoom > .84 && low!.zoom < .85], ['below', true]);
  // For a shorter plan it is 37% larger, at a size that still shows the whole plan either way.
  const [, still] = through(chain(3, 1), [[400, 520], [400, 360]], true), [, clear] = through(chain(3, 1), [[400, 520], [400, 360]]);
  assert.ok(360 / 430 > .8 && 360 / 314 > 360 / 430 * 1.25, 'the plan is 430 px high with the card below and 314 px beside');
  assert.deepEqual([still!.place, clear], ['beside', still]);
  // Below 80% the whole plan is not shown any more: it goes at once to where it is, for less than 25%.
  assert.deepEqual(now(seven(), [560, 680], [560, 520]), ['below', 'beside']);
  assert.ok(520 / 662 < .8 && 520 / 546 < 520 / 662 * 1.25, 'this one is 662 px or 546 px high');
  // Wider and back: they stay where they are while the plan is as large there.
  assert.deepEqual(now(chain(3, 1), [440, 360], [540, 360], [440, 360]), ['beside', 'beside', 'beside']);
  assert.equal(opened(chain(3, 1), [540, 360])[0], 'across');
  assert.equal(now(chain(3, 1), [440, 360], [560, 240])[1], 'across', 'where across is a third larger the map turns');
  // A canvas that is no longer narrow has full cards, and the plan is arranged for them.
  assert.deepEqual(through(seven(), [[560, 560], [696, 560]]).map(({ card }) => card), [COMPACT_CARD.width, FULL_CARD.width]);
});

test('a larger canvas never costs a drawn plan its size, whatever sizes it had before', () => {
  let seed = 7;
  const random = (from: number, to: number) => { seed = Math.imul(seed, 1103515245) + 12345 & 0x7fffffff; return from + Math.floor(seed / 0x80000000 * (to - from + 1)); };
  // 1% is what rounded gaps may take.
  for (let n = 0; n < 300; n++) {
    const items = chain(random(2, 9), random(1, 7)), sizes: [number, number][] = [[random(290, 590), random(230, 600)]];
    for (let step = 0; step < 5; step++) { const [width, height] = sizes.at(-1)!, part = () => 1 + random(-25, 35) / 100; sizes.push([Math.min(900, Math.max(290, Math.round(width * part()))), Math.min(800, Math.max(230, Math.round(height * part())))]); }
    through(items, sizes).forEach((at, step, all) => {
      const before = all[step - 1], [width, height] = sizes[step]!;
      // Out of a narrow canvas the map gets full cards to be moved about in, and need not show as much.
      if (before && !(at.card > before.card && width >= 592) && width >= sizes[step - 1]![0] && height >= sizes[step - 1]![1]) assert.ok(at.card > before.card ? at.zoom * at.card >= before.zoom * before.card : at.zoom >= before.zoom * .99, `${items.length} cards at ${sizes.slice(0, step + 1).join(' then ')}: ${JSON.stringify([before, at])}`);
    });
  }
});

test('cards beside a plan leave it in place, and the arrow keys reach them', () => {
  const room = supplied(560, 560), kept = new MapArrangement(), cache = new DependencyMapLayout(), before = kept.arrange(base(seven(), cache), room);
  const after = kept.arrange(base([...seven(), task('T8')], cache), room);
  beside(after, 'one more');
  for (const [id, slot] of before.positions) assert.deepEqual([after.positions.get(id)!.x, after.positions.get(id)!.y], [slot.x, slot.y], id);
  assert.ok(after.positions.get('T8')!.y > after.positions.get('T1')!.y);
  const all = new Set(after.order);
  assert.equal(neighbour(after, 'T2', all, 'right'), 'T1');
  assert.equal(neighbour(after, 'T1', all, 'down'), 'T8');
  assert.equal(neighbour(after, 'T8', all, 'up'), 'T1');
  // Back to the nearest card on that side: it need not be the one the press came from.
  for (const [id, near] of [['T1', 'T2'], ['T8', 'T5']] as const) assert.equal(neighbour(after, id, all, 'left'), near, id);
});
