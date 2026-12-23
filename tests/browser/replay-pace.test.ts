import assert from 'node:assert/strict';
import { test } from 'node:test';
import { replayPace, SWEEP_MS } from '../../ui/shared/replay-pace.ts';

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
  assert.ok(pace.pointed);
});

test('two reports at one place on the scale are still two changes', () => {
  const { seen } = walk([0, .5, .5, 1], [0, 1, 2]);
  assert.ok(seen.get(2)! - seen.get(1)! >= 495);
});

test('reports without a change take no time of their own', () => {
  const some = replayPace([0, .5, 1], [0, 1, 2], { index: 0, position: 0 }).total, more = replayPace([0, .1, .2, .3, .4, .5, .6, .7, .8, .9, 1], [0, 5, 10], { index: 0, position: 0 }).total;
  assert.ok(Math.abs(some - more) < 1);
});

test('the whole takes six to twelve seconds, however many changes there are', () => {
  for (const n of [3, 6, 10, 16, 40, 250]) {
    const { pace } = walk(even(n), Array.from({ length: n }, (_, i) => i)), total = SWEEP_MS + pace.total;
    assert.ok(total >= 5500 && total <= 12_500, `${n}: ${total}`);
    assert.equal(pace.pointed, n <= 41, 'too fast to point at each');
  }
});

test('from the middle only what is left is played, and after the last change only the hold', () => {
  const { seen } = walk(even(11), [0, 2, 4, 8], { index: 5, position: .55 });
  assert.deepEqual([...seen.keys()], [5, 6, 7, 8, 9]);
  assert.ok(replayPace(even(11), [0, 2], { index: 5, position: .5 }).total < 2000);
});
