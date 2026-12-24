// The map's canvas takes the height that is left in its frame: under what stands above it, over the row under it, what
// follows on the page, the rail's footer bar and the keyboard (docs/ui/map.md, Height; docs/ui/rail.md, Rail footer bar).
// The CSS height expression is evaluated here with the frame's numbers; rendered checks run in Chromium.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mapViewportHeight } from '../../ui/shared/dependency-map-canvas.ts';

/** Evaluates a min/max/clamp length expression for a frame `h` px tall and the given custom properties. */
function cssLength(expression: string, h: number, vars: Record<string, number>) {
  const js = expression
    .replace(/var\((--[\w-]+)(?:,\s*([^()]+?))?\)/g, (_, name: string, fallback?: string) => (name in vars ? `${vars[name]}px` : (fallback ?? 'NaN')))
    .replace(/(-?\d+(?:\.\d+)?)d?vh/g, (_, n: string) => `(${Number(n) * h / 100})`)
    .replace(/(-?\d+(?:\.\d+)?)px/g, (_, n: string) => `(${n})`)
    .replace(/\bmin\(/g, 'Math.min(').replace(/\bmax\(/g, 'Math.max(');
  assert.doesNotMatch(js.replace(/Math\.m(in|ax)\(|clamp\(/g, '('), /[a-z]|--/i, `unevaluated part in ${js}`);
  return Function('clamp', `return ${js}`)((lo: number, v: number, hi: number) => Math.max(lo, Math.min(v, hi))) as number;
}

const plan = (height: number) => ({ order: ['A', 'B', 'C'], height });
const size = (frame: 'board' | 'rail', coarse: boolean, h: number, vars: Record<string, number>, height = 900) => cssLength(mapViewportHeight(frame, coarse, plan(height)), h, vars);

test('with a mouse the canvas, the row under it and the footer bar fill the frame exactly', () => {
  const rail = { '--ap-map-top': 150, '--ap-map-below': 282, '--ap-rail-footer-height': 49 };
  assert.equal(size('rail', false, 1290, rail), 1290 - 150 - 282 - 49);
  assert.equal(size('rail', false, 1290, { '--ap-map-top': 150, '--ap-map-below': 282 }), 1290 - 150 - 282 - 49, 'a bar that appears moves nothing: its place is kept');
  assert.equal(size('board', false, 900, { '--ap-map-top': 196, '--ap-map-below': 240 }), 900 - 196 - 240);
  assert.equal(size('rail', false, 1290, rail, 120), 1290 - 150 - 282 - 49, 'a small plan gets the same canvas, so the row under it never moves');
});

test('a rail whose reading never has a footer bar keeps no place for one', () => {
  const vars = { '--ap-map-top': 150, '--ap-map-below': 282 }, height = (more: Record<string, number>) => cssLength(mapViewportHeight('rail', false, plan(900), false), 1290, { ...vars, ...more });
  assert.equal(height({}), 1290 - 150 - 282);
  assert.equal(height({ '--ap-rail-footer-height': 61 }), 1290 - 150 - 282 - 61, 'a bar that stands is still kept clear');
});

test('at scroll 0 a rail canvas ends at or above the footer bar on a short frame', () => {
  for (const f of [
    { name: '390x560', coarse: false, h: 560, top: 184, bar: 49 },
    { name: '320x520 touch', coarse: true, h: 520, top: 227, bar: 61 },
    { name: '844x390 touch', coarse: true, h: 390, top: 227, bar: 61 },
  ]) {
    const height = size('rail', f.coarse, f.h, { '--ap-map-top': f.top, '--ap-map-below': 230, '--ap-rail-footer-height': f.bar });
    assert.ok(f.top + height <= f.h - f.bar, `${f.name}: canvas bottom ${f.top + height} is below the bar top ${f.h - f.bar}`);
    assert.ok(height >= 96, `${f.name}: the canvas stays usable (${height})`);
  }
  // Too short for both: the canvas keeps 180 px and the row under it is a scroll away.
  assert.equal(size('rail', false, 640, { '--ap-map-top': 184, '--ap-map-below': 230, '--ap-rail-footer-height': 49 }), 180);
});

test('with the keyboard up the canvas ends above the raised bar, never below 96 px', () => {
  // The bar rides on the keyboard (sticky at the keyboard edge), so its top is h - keyboard - bar.
  for (const f of [
    { name: '390x844 keyboard 300', coarse: false, h: 844, top: 184, bar: 49, kb: 300, is: 180 },
    { name: '390x844 touch keyboard 300', coarse: true, h: 844, top: 227, bar: 61, kb: 300, is: 256 },
    { name: '844x390 touch keyboard 200', coarse: true, h: 390, top: 227, bar: 61, kb: 200, is: 96 },
  ]) {
    const height = size('rail', f.coarse, f.h, { '--ap-map-top': f.top, '--ap-map-below': 230, '--ap-rail-footer-height': f.bar, '--ap-keyboard-height': f.kb });
    assert.equal(height, f.is, f.name);
    if (height > 96) assert.ok(f.top + height <= f.h - f.kb - f.bar, f.name);
  }
});

test('a touch canvas keeps page around it to scroll by, and is no taller than its plan needs', () => {
  assert.equal(Math.round(size('rail', true, 780, { '--ap-map-top': 228, '--ap-rail-footer-height': 61 })), 437);
  assert.equal(size('rail', true, 1200, { '--ap-map-top': 228, '--ap-rail-footer-height': 61 }), 480);
  assert.equal(size('rail', true, 1200, { '--ap-map-top': 228, '--ap-rail-footer-height': 61 }, 150), 246);
  // The strip's play bar and handle are in view under the canvas; a frame too short for that keeps the map usable.
  const bar = { '--ap-map-top': 228, '--ap-rail-footer-height': 61, '--ap-map-bar': 100 };
  assert.equal(size('rail', true, 780, bar), 780 - 228 - 61 - 100);
  assert.equal(size('rail', true, 560, bar), 200);
  assert.equal(size('board', true, 1200, { '--ap-map-top': 900 }), 480, 'the board scrolls, so what stands above does not bound it');
});

test('an empty canvas is low, and before anything is measured the height is still a sensible one', () => {
  for (const coarse of [false, true]) assert.equal(cssLength(mapViewportHeight('rail', coarse, { order: [], height: 0 }), 1290, { '--ap-map-top': 150 }), 180);
  for (const frame of ['rail', 'board'] as const) { const height = size(frame, false, 900, {}); assert.ok(height > 280 && height <= 630, `${frame} ${height}`); }
});

test('the board never subtracts the rail footer', () => {
  for (const coarse of [false, true]) assert.doesNotMatch(mapViewportHeight('board', coarse, plan(900)), /--ap-rail-footer-height|--ap-keyboard-height/);
});
