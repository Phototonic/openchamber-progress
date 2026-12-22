import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyDeviceHooks, PHONE_CSS, PHONE_TARGET_PX } from '../../ui/shared/phone-layout.ts';
import { PHONE_LAYOUT_HOOKS } from '../../ui/shared/components.ts';
import { CSS } from '../../ui/shared/style.ts';
import { createPage } from './fake-page.ts';
import type { DeviceView } from '../../ui/shared/model.ts';

/** The page's root element, with each write to it noted so redundant ones are visible. */
function element() {
  const root = createPage().document.documentElement, writes: string[] = [];
  const note = (target: any, name: string, mark: string, changes = (_: string) => true) => {
    const real = target[name].bind(target);
    target[name] = (key: string, ...rest: unknown[]) => { if (changes(key)) writes.push(`${mark}:${key}`); return real(key, ...rest); };
  };
  note(root, 'setAttribute', 'attr'); note(root, 'removeAttribute', '-attr', key => root.hasAttribute(key));
  note(root.style, 'setProperty', 'var'); note(root.style, 'removeProperty', '-var', key => root.style.getPropertyValue(key) !== '');
  return {
    writes, node: root as unknown as HTMLElement,
    get attrs() { return Object.fromEntries(Object.values(PHONE_LAYOUT_HOOKS).filter(k => root.hasAttribute(k)).map(k => [k, root.getAttribute(k)])); },
    get vars() { return Object.fromEntries(Object.values(PHONE_LAYOUT_HOOKS).map(k => [k, root.style.getPropertyValue(k)]).filter(([, v]) => v)); },
  };
}
const PHONE: DeviceView = { formFactor: 'phone', pointer: 'coarse', insets: { top: 47, right: 0, bottom: 34.5, left: 0 }, keyboard: 0 };

test('device hints become presentation hooks; absence leaves no fabricated phone identity', () => {
  const root = element();
  applyDeviceHooks(root.node, undefined);
  assert.deepEqual([root.attrs, root.vars], [{}, {}]);
  applyDeviceHooks(root.node, PHONE);
  assert.equal(root.attrs[PHONE_LAYOUT_HOOKS.formFactor], 'phone');
  assert.equal(root.attrs[PHONE_LAYOUT_HOOKS.pointer], 'coarse');
  assert.deepEqual(root.vars, { '--ap-safe-top': '47px', '--ap-safe-right': '0px', '--ap-safe-bottom': '34.5px', '--ap-safe-left': '0px', '--ap-keyboard-height': '0px' });
  // Unchanged hints (the host re-sends ready) write nothing; a keyboard change writes one variable.
  root.writes.length = 0;
  applyDeviceHooks(root.node, structuredClone(PHONE));
  assert.deepEqual(root.writes, []);
  applyDeviceHooks(root.node, { ...PHONE, keyboard: 300 });
  assert.deepEqual(root.writes, ['var:--ap-keyboard-height']);
  applyDeviceHooks(root.node, undefined);
  assert.deepEqual([root.attrs, root.vars], [{}, {}]);
});

test('malformed hints are dropped per hook instead of guessed', () => {
  const root = element();
  applyDeviceHooks(root.node, PHONE);
  const odd = { formFactor: 'watch', pointer: 'coarse', insets: { top: -1, right: Number.NaN, bottom: 1e9, left: '4' }, keyboard: Infinity } as unknown as DeviceView;
  applyDeviceHooks(root.node, odd);
  assert.deepEqual(root.attrs, { [PHONE_LAYOUT_HOOKS.pointer]: 'coarse' });
  assert.deepEqual(root.vars, {});
  applyDeviceHooks(root.node, { formFactor: 'tablet' } as unknown as DeviceView);
  assert.deepEqual(root.attrs, { [PHONE_LAYOUT_HOOKS.formFactor]: 'tablet' });
});

test('phone CSS ships in the shared stylesheet, scoped away from Work Status and the map', () => {
  assert.ok(CSS.includes(PHONE_CSS));
  const coarse = PHONE_CSS.split('\n').filter((l) => l.includes(`[${PHONE_LAYOUT_HOOKS.pointer}`));
  assert.ok(coarse.length > 10);
  for (const rule of coarse) {
    for (const selector of rule.slice(0, rule.indexOf('{')).split(/,(?![^(]*\))/)) {
      assert.match(selector, /^html(:not\(\[data-device-pointer="fine"\]\)|\[data-device-pointer="coarse"\]):not\(\[data-oc-surface="status"\]\) /, selector);
      // Unqualified generic controls would reach the map's own toolbar: those carry the exclusion.
      if (/\) (\.oc-sdk-(btn|trigger|tab|input|search)|\.ap-link|textarea|input)\b/.test(selector)) assert.match(selector, /:not\(\.ap-map \*\)$/, selector);
    }
  }
  // The search field's clear button (shown once there is text) reaches 44 x 44 under both scopes.
  const clear = coarse.filter((l) => l.includes('.oc-sdk-search-clear:not(.ap-map *){'));
  assert.equal(clear.length, 2);
  for (const rule of clear) assert.ok(rule.includes(`width:${PHONE_TARGET_PX}px;height:${PHONE_TARGET_PX}px`), rule);
  assert.ok(PHONE_CSS.includes(`min-height:${PHONE_TARGET_PX}px`));
  // Every inset/keyboard term falls back to env() or 0, so desktop without hints is unchanged.
  for (const hook of [PHONE_LAYOUT_HOOKS.safeTop, PHONE_LAYOUT_HOOKS.safeLeft, PHONE_LAYOUT_HOOKS.safeRight, PHONE_LAYOUT_HOOKS.safeBottom]) assert.ok(PHONE_CSS.includes(`var(${hook},env(safe-area-inset-`), hook);
  assert.ok(PHONE_CSS.includes(`var(${PHONE_LAYOUT_HOOKS.keyboard},0px)`));
  // Top edge: the larger of the normal padding and the top inset, on the rail, the board and the narrow board.
  const top = `var(${PHONE_LAYOUT_HOOKS.safeTop},env(safe-area-inset-top,0px))`;
  for (const normal of [14, 18, 12]) assert.ok(PHONE_CSS.includes(`padding-top:max(${normal}px,${top})`), `top ${normal}`);
});
