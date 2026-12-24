import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PAN_MS, replayPace, SWEEP_MS } from '../../ui/shared/replay-pace.ts';

/** Every stop's time, walking the pace in small steps. */
const walk = (positions: number[], stops: number[], from = { index: 0, position: 0 }) => {
  const pace = replayPace(positions, stops, from), seen = new Map<number, number>();
  let position = from.position, index = from.index;
  for (let ms = 0; ms <= pace.total; ms += 5) {
    const at = pace.at(ms);
    assert.ok(at.position >= position - 1e-9 && at.position <= 1 && at.index >= index, `never back at ${ms}`);
    assert.ok(at.position + 1e-6 >= positions[at.index], 'a report is not shown before the handle reached it');
    if (!seen.has(at.index)) seen.set(at.index, ms);
    ({ position, index } = at);
  }
  assert.ok(pace.at(pace.total).position > .999);
  return { pace, seen };
};
const even = (n: number) => Array.from({ length: n }, (_, i) => i / (n - 1));

test('changes seconds or hours apart all get their time, and the last one stays', () => {
  const { pace, seen } = walk([0, .001, .002, .003, .6, 1], [0, 1, 2, 3, 4, 5]), times = [0, 1, 2, 3, 4, 5].map(i => seen.get(i)!);
  for (let i = 1; i < times.length; i++) assert.ok(times[i] - times[i - 1] >= 495, `${i}: ${times[i] - times[i - 1]}`);
  assert.ok(pace.total - times[5] >= 1000);
});

test('two reports at one place on the scale are still two changes', () => {
  const { seen } = walk([0, .5, .5, 1], [0, 1, 2]);
  assert.ok(seen.get(2)! - seen.get(1)! >= 495);
});

test('reports without a change take no time of their own', () => {
  const some = replayPace([0, .5, 1], [0, 1, 2], { index: 0, position: 0 }).total, more = replayPace([0, .1, .2, .3, .4, .5, .6, .7, .8, .9, 1], [0, 5, 10], { index: 0, position: 0 }).total;
  assert.ok(Math.abs(some - more) < 1);
});

test('the whole takes six to twelve seconds, and up to twenty where there is more to see', () => {
  for (const [n, most] of [[3, 12_500], [6, 12_500], [10, 12_500], [15, 12_500], [24, 19_500], [40, 21_000], [250, 21_000]]) {
    const { pace } = walk(even(n), Array.from({ length: n }, (_, i) => i)), total = SWEEP_MS + pace.total;
    assert.ok(total >= 5500 && total <= most, `${n}: ${total}`);
  }
});

test('with too many to show one by one, those that lie closest together are shown as one and none races past', () => {
  // Forty changes in ten bursts of four.
  const positions = [0, ...Array.from({ length: 40 }, (_, i) => (Math.floor(i / 4) + 1) / 10 - (3 - i % 4) * .001)], stops = positions.map((_, i) => i).slice(1);
  const pace = replayPace(positions, stops, { index: 0, position: 0 }), beats: number[][] = [], times: number[] = [];
  let shown: unknown = null;
  for (let ms = 0; ms <= pace.total; ms += 5) { const { now, index } = pace.at(ms); if (now && now !== shown) { shown = now; beats.push([...now.stops]); times.push(ms); assert.equal(index, now.index); } }
  assert.deepEqual(beats.flat(), stops, 'every change is shown, in its order');
  assert.ok(beats.length >= 34 && beats.length < 40, `${beats.length}`);
  for (let i = 1; i < times.length; i++) assert.ok(times[i] - times[i - 1] >= 495);
  for (const group of beats.filter(b => b.length > 1)) assert.equal(new Set(group.map(i => Math.floor((i - 1) / 4))).size, 1, 'a group never reaches from one burst into the next');
});

test('a change the map has to move for gets time for the move, and the limit still holds', () => {
  const still = replayPace(even(9), [1, 2, 3, 4, 5, 6, 7, 8], { index: 0, position: 0 }), moved = replayPace(even(9), [1, 2, 3, 4, 5, 6, 7, 8], { index: 0, position: 0 }, groups => groups.map((_, i) => i % 2 === 1));
  assert.ok(moved.total >= still.total + 4 * PAN_MS - 1);
  assert.deepEqual([moved.at(0).next!.pan, moved.at(moved.at(0).next!.ms).next!.pan], [false, true]);
  const long = replayPace(even(200), Array.from({ length: 199 }, (_, i) => i + 1), { index: 0, position: 0 }, groups => groups.map(() => true));
  assert.ok(long.total <= 20_500, `${long.total}`);
});

test('from the middle only what is left is played, and after the last change only the hold', () => {
  const { seen } = walk(even(11), [0, 2, 4, 8], { index: 5, position: .55 });
  assert.deepEqual([...seen.keys()], [5, 6, 7, 8, 9]);
  assert.ok(replayPace(even(11), [0, 2], { index: 5, position: .5 }).total < 2000);
});
