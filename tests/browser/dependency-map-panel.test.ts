// Selecting on a canvas whose details lie under it: the controller's geometry contract (DOM-free).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DependencyMapInteraction, MAP_ZOOM, fitProjection, type MapInteractionCommand, type MapInteractionInput } from '../../ui/shared/dependency-map-interaction.ts';
import { anchorSelection, DependencyMapLayout } from '../../ui/shared/dependency-map-layout.ts';
import type { ItemView } from '../../ui/shared/model.ts';
import { graphItems } from '../../shared/plan-graph.ts';

const metrics = { width: 220, height: 100, columnGap: 70, rowGap: 25 };
const task = (id: string, dependencies: string[] = [], status: ItemView['status'] = 'pending'): ItemView => ({ id, title: id, kind: 'task', status, dependencies });
// The reported plan's shape: a chain, a fan-out to four, convergence and a final task (8 tasks, 10 arrows, five columns, four rows).
const owner = [task('A', [], 'done'), task('B', ['A'], 'done'), ...['D1', 'D2', 'D3', 'D4'].map(id => task(id, ['B'], 'done')), task('J', ['D1', 'D2', 'D3', 'D4'], 'blocked'), task('E', ['J'])];
const chain = [task('A'), task('B', ['A']), task('C', ['B'])];
const EPS = 1e-6;

function frame(items: ItemView[], width: number, height: number, framingMax?: number) {
  const commands: MapInteractionCommand[] = [], layout = new DependencyMapLayout().compute(graphItems(items), metrics, width);
  const c = new DependencyMapInteraction(command => commands.push(command));
  const input: MapInteractionInput = { identity: 'reading', items, layout, working: [], ready: [], status: 'all', viewport: { width, height }, ...(framingMax ? { framingMax } : {}) };
  c.identify(input.identity); c.enter(true); c.reconcile(input);
  const screen = (id: string) => { const p = layout.positions.get(id)!, t = c.value.transform; return { left: p.x * t.zoom + t.x, right: (p.x + metrics.width) * t.zoom + t.x, top: p.y * t.zoom + t.y, bottom: (p.y + metrics.height) * t.zoom + t.y }; };
  return { c, commands, layout, screen };
}

test('Fit all never magnifies past the frame’s framing limit', () => {
  const small = frame(chain, 1964, 598, MAP_ZOOM.fit);
  small.c.dispatch({ type: 'fit' });
  assert.equal(small.c.value.transform.zoom, MAP_ZOOM.fit);
  const fifteen = frame(Array.from({ length: 15 }, (_, n) => task(`T${n}`, n ? [`T${Math.floor((n - 1) / 2)}`] : [])), 1478, 598, MAP_ZOOM.fit);
  fifteen.c.dispatch({ type: 'fit' });
  assert.deepEqual(fifteen.c.value.transform, fitProjection(fifteen.layout, fifteen.layout.order, { width: 1478, height: 598 }, 16, MAP_ZOOM.fit), 'below the limit Fit all is unchanged');
});

test('selecting pans just enough to show the card, never zooms or re-packs; one already in view moves nothing', () => {
  const f = frame(owner, 900, 598);
  f.c.dispatch({ type: 'zoom', factor: 1.5 });
  const before = f.c.value.transform, slots = JSON.stringify([...f.layout.positions]);
  assert.ok(f.screen('E').right > 900, 'E starts outside the canvas');
  f.commands.length = 0;
  f.c.dispatch({ type: 'select', id: 'E' });
  const after = f.c.value.transform, e = f.screen('E');
  assert.equal(after.zoom, before.zoom); assert.equal(after.y, before.y);
  assert.ok(Math.abs(e.right - 892) < EPS, 'its right edge lands 8 px inside the canvas');
  assert.equal(JSON.stringify([...f.layout.positions]), slots);
  assert.equal(f.commands.filter(n => n.type === 'viewport').length, 1);
  assert.deepEqual(after, anchorSelection(undefined, f.layout.positions.get('E')!, before, metrics, { width: 900, height: 598 }));
  f.c.dispatch({ type: 'select', id: 'E' });
  assert.deepEqual(f.c.value.transform, after);
});

test('closing the details clears the selection once and moves nothing', () => {
  const f = frame(owner, 1478, 598);
  f.c.dispatch({ type: 'select', id: 'J' });
  const at = f.c.value.transform;
  f.commands.length = 0;
  f.c.dispatch({ type: 'clear' });
  assert.equal(f.c.value.selected, null);
  assert.deepEqual(f.c.value.transform, at);
  assert.deepEqual(f.commands.filter(n => n.type === 'announce').map(n => n.type === 'announce' && n.text), ['Selection cleared.']);
  assert.ok(f.commands.some(n => n.type === 'focus' && n.id === 'J' && n.reveal === false));
  f.commands.length = 0;
  f.c.dispatch({ type: 'clear' });
  assert.equal(f.commands.length, 0, 'closing with nothing selected is silent');
});
