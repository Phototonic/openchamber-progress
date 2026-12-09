// The rail map's canvas height leaves room for the rail footer bar (docs/ui.md, Surfaces › Rail footer
// bar): at scroll 0 the canvas ends at or above the bar's top, and where it already fit nothing changes.
// The CSS height expression is evaluated here with the frame's numbers; rendered checks run in Chromium.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mapViewportHeight } from '../../ui/shared/dependency-map-view.ts';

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

// Frames measured in the rendered map fixture: canvas document top, bar height, frame height.
const short = [
  { name: '390x560', coarse: false, h: 560, top: 184, bar: 49 },
  { name: '320x520 touch', coarse: true, h: 520, top: 227, bar: 61 },
  { name: '844x390 touch', coarse: true, h: 390, top: 227, bar: 61 },
];

test('rail map: at scroll 0 the canvas ends at or above the footer bar on a short frame', () => {
  for (const f of short) {
    const height = cssLength(mapViewportHeight('rail', f.coarse, 900), f.h, { '--ap-map-top': f.top, '--ap-rail-footer-height': f.bar });
    assert.ok(f.top + height <= f.h - f.bar, `${f.name}: canvas bottom ${f.top + height} is below the bar top ${f.h - f.bar}`);
    assert.ok(height > 0, `${f.name}: the canvas keeps a height`);
  }
});

test('rail map: with the keyboard up the canvas ends above the raised bar, never below 96 px', () => {
  // The bar rides on the keyboard (sticky at the keyboard edge), so its top is h - keyboard - bar.
  for (const f of [
    { name: '390x844 keyboard 300', coarse: false, h: 844, top: 184, bar: 49, kb: 300, was: 311 },
    { name: '390x844 touch keyboard 300', coarse: true, h: 844, top: 227, bar: 61, kb: 300, was: 256 },
    { name: '844x390 touch keyboard 200', coarse: true, h: 390, top: 227, bar: 61, kb: 200, was: 96 },
  ]) {
    const height = cssLength(mapViewportHeight('rail', f.coarse, 900), f.h, { '--ap-map-top': f.top, '--ap-rail-footer-height': f.bar, '--ap-keyboard-height': f.kb });
    assert.equal(height, f.was, f.name);
    if (height > 96) assert.ok(f.top + height <= f.h - f.kb - f.bar, `${f.name}: canvas bottom ${f.top + height} is below the raised bar top ${f.h - f.kb - f.bar}`);
  }
  // Without a bar the keyboard alone does not shrink the map (the room does not bind).
  assert.equal(cssLength(mapViewportHeight('rail', false, 900), 844, { '--ap-map-top': 184, '--ap-keyboard-height': 300 }), 506.4);
});

test('rail map: a frame where the canvas already fits above the bar keeps its height', () => {
  for (const f of [{ coarse: false, h: 844, top: 184, bar: 49, was: 506.4 }, { coarse: true, h: 812, top: 227, bar: 61, was: 300 }]) {
    assert.equal(cssLength(mapViewportHeight('rail', f.coarse, 900), f.h, { '--ap-map-top': f.top, '--ap-rail-footer-height': f.bar }), f.was);
  }
  // Short content keeps its own height (the rail minimum still applies with a fine pointer).
  assert.equal(cssLength(mapViewportHeight('rail', false, 200), 844, { '--ap-map-top': 184, '--ap-rail-footer-height': 49 }), 320);
  assert.equal(cssLength(mapViewportHeight('rail', true, 200), 812, { '--ap-map-top': 227, '--ap-rail-footer-height': 61 }), 200);
});

test('rail map: without a bar, or before the top is measured, the canvas keeps the earlier clamp', () => {
  assert.equal(cssLength(mapViewportHeight('rail', false, 900), 560, {}), 336);
  assert.equal(cssLength(mapViewportHeight('rail', true, 900), 390, {}), 300);
  assert.equal(cssLength(mapViewportHeight('rail', true, 900), 390, { '--ap-map-top': 227 }), 300);
  // A short rail without a bar keeps the 320 px floor (dependency-map-controls-qa, 390 x 500).
  assert.equal(cssLength(mapViewportHeight('rail', false, 900), 500, { '--ap-map-top': 184 }), 320);
  assert.equal(cssLength(mapViewportHeight('rail', false, 900), 560, { '--ap-rail-footer-height': 49 }), 336);
});

test('board map: the footer bar and the rail top never bound it', () => {
  for (const coarse of [false, true]) {
    const expression = mapViewportHeight('board', coarse, 900);
    assert.doesNotMatch(expression, /--ap-rail-footer-height|--ap-map-top/);
    assert.equal(cssLength(expression, 1000, { '--ap-map-top': 900, '--ap-rail-footer-height': 80 }), coarse ? 300 : 640);
  }
});
