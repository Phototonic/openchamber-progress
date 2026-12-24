import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { firstSight } from '../../ui/shared/dependency-map-sight.ts';

const own = globalThis.IntersectionObserver;
afterEach(() => { globalThis.IntersectionObserver = own; });
/** A stand-in for the browser's observer: `report` says what stands on screen now. */
function browser() {
  const watched = new Set<Element>();
  let callback: IntersectionObserverCallback = () => {};
  globalThis.IntersectionObserver = class {
    constructor(run: IntersectionObserverCallback) { callback = run; }
    observe(node: Element) { watched.add(node); }
    disconnect() { watched.clear(); }
  } as unknown as typeof IntersectionObserver;
  return { watched, report: (isIntersecting: boolean) => callback([...watched].map(target => ({ target, isIntersecting }) as IntersectionObserverEntry), null as unknown as IntersectionObserver) };
}
const canvas = (name: string) => ({ name }) as unknown as Element;

test('a canvas counts as seen once the browser shows it, and is then no longer watched', () => {
  const { watched, report } = browser(), first = canvas('first'), next = canvas('next');
  let seen = 0;
  const sight = firstSight(() => { seen++; return true; });
  sight.watch(first); report(false);
  assert.deepEqual([seen, watched.size], [0, 1], 'hidden');
  sight.watch(next); assert.deepEqual([...watched], [next], 'a repaint has another canvas');
  report(true); assert.deepEqual([seen, watched.size], [1, 0]);
  sight.watch(first); assert.equal(watched.size, 0, 'settled');
  sight.forget(); sight.watch(first); report(true); assert.equal(seen, 2, 'another reading');
});

test('a canvas without a size settles nothing, and a paused one is not watched', () => {
  const { watched, report } = browser();
  let size = 0;
  const sight = firstSight(() => size > 0);
  sight.watch(canvas('empty')); report(true); assert.equal(watched.size, 1);
  sight.pause(); assert.equal(watched.size, 0);
  size = 300; sight.watch(canvas('sized')); report(true); assert.equal(watched.size, 0);
});

test('without that browser interface a drawn canvas counts as seen', () => {
  globalThis.IntersectionObserver = undefined as unknown as typeof IntersectionObserver;
  let seen = 0;
  firstSight(() => { seen++; return true; }).watch(canvas('only'));
  assert.equal(seen, 1);
});
