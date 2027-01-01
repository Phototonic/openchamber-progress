import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { graphItems } from '../../shared/plan-graph.ts';
import { DependencyMapLayout, anchorSelection, arrowsAmong, impliedLinks, neighbour, relations, type MapLayout } from '../../ui/shared/dependency-map-layout.ts';
import { MapArrangement, laneOf } from '../../ui/shared/dependency-map-arrange.ts';
import { largePlanSteps } from '../fixtures/large-plan.ts';
import { mapItems, MAP_FIXTURE_VERSION } from '../fixtures/dependency-map.ts';

const metrics = { width: 220, height: 104, columnGap: 48, rowGap: 24 };
function invariant(layout: MapLayout) {
  const slots = new Set<string>();
  for (const p of layout.positions.values()) { const key = `${p.column}:${p.row}`; assert.ok(!slots.has(key)); slots.add(key); }
  for (const [a, b] of layout.edges) assert.ok(layout.positions.get(a)!.column < layout.positions.get(b)!.column);
}
test('admitted 1000-task deep chain remains navigable from a narrow viewport', () => {
  const items = Array.from({ length: 1000 }, (_, n) => ({ id: `T-${n}`, kind: 'task' as const,
    status: 'pending' as const, parentId: null, dependencies: n ? [`T-${n-1}`] : [] }));
  const layout = new DependencyMapLayout().compute(items, metrics, 360);
  invariant(layout);
  assert.equal(layout.positions.size, 1000); assert.equal(layout.edges.length, 999);
  assert.equal(layout.positions.get('T-999')!.column, 999);
  assert.equal(neighbour(layout, 'T-998', new Set(layout.order), 'right'), 'T-999');
  const target=layout.positions.get('T-999')!, transform=anchorSelection(undefined,target,{x:0,y:0,zoom:1},metrics,{width:360,height:400});
  assert.ok(target.x+transform.x>=8 && target.x+transform.x+metrics.width<=352);
});
test('deterministic task-only layout, filters/content invariant, invalid input fails closed and pure navigation', () => {
  const input = graphItems(mapItems.map(i => ({ ...i, status: i.status ?? 'pending' }))), cache = new DependencyMapLayout();
  const a = cache.compute(input, metrics, 600); invariant(a);
  assert.equal(a.positions.has('G'), false); assert.equal(a.positions.has('G-inner'), false);
  assert.deepEqual([...a.positions], [...new DependencyMapLayout().compute(input, metrics, 600).positions]);
  assert.ok(a.edges.some(([from, to]) => from === 'A' && to === 'B'));
  const changed = input.map(i => ({ ...i, status: 'done' as const }));
  assert.equal(cache.compute(changed, metrics, 360), a, 'connected resize and status do not move geometry');
  const visible = new Set(['A', 'B']); neighbour(a, 'A', visible, 'right'); assert.equal(cache.compute(input, metrics, 600), a, 'projection filters are not layout inputs');
  assert.deepEqual(relations(a, 'D', 'upstream'), ['B', 'C']); assert.equal(neighbour(a, 'A', new Set(['A']), 'left'), null);
  const t = anchorSelection(a.positions.get('A'), a.positions.get('D')!, { x: -900, y: -800, zoom: 1 }, metrics, { width: 360, height: 400 });
  const p = a.positions.get('D')!; assert.ok(p.x + t.x >= 8); assert.ok(p.x + t.x + metrics.width <= 352); assert.ok(p.y + t.y >= 8);
  for (const bad of [
    [...input, input[0]], input.map(i => i.id === 'A' ? { ...i, dependencies: ['D'] } : i),
    input.map(i => i.id === 'A' ? { ...i, dependencies: ['missing'] } : i), input.map(i => i.id === 'A' ? { ...i, dependencies: ['G'] } : i),
  ]) assert.throws(() => cache.compute(bad, metrics, 600));
  const edgeless = input.filter(i => i.kind === 'task').map(i => ({ ...i, parentId: null, dependencies: [] }));
  const sparse = new DependencyMapLayout(); const packed = sparse.compute(edgeless, metrics, 600); invariant(packed);
  assert.equal(packed.positions.get(edgeless[1].id)!.row, 0); assert.equal(packed.positions.get(edgeless[2].id)!.row, 1);
  assert.equal(sparse.compute(edgeless, metrics, 360).positions.get(edgeless[1].id)!.column, 0);
  assert.equal(new DependencyMapLayout().compute([{ id: 'G', kind: 'group', status: 'pending', parentId: null, dependencies: [] }], metrics, 360).positions.size, 0);
});

test('large-plan S0–S8: exact status/title invariance, retained feasible columns, observed removal forgets reuse', () => {
  const cache = new DependencyMapLayout(), checkpoints: { id: string; moved: string[]; tasks: number }[] = [];
  let previous: MapLayout | null = null;
  for (const step of largePlanSteps()) {
    const layout = cache.compute(graphItems(step.items), metrics, 1100); invariant(layout);
    const moved: string[] = previous ? layout.order.filter(id => previous!.positions.has(id) && JSON.stringify(layout.positions.get(id)) !== JSON.stringify(previous!.positions.get(id))) : [];
    if (['S1', 'S2', 'S3', 'S4', 'S8'].includes(step.id)) { assert.equal(layout, previous); assert.equal(moved.length, 0); }
    if (step.id === 'S5') for (const [id, p] of layout.positions) {
      const old = previous!.positions.get(id); if (!old) continue;
      const incoming = layout.edges.filter(([, b]) => b === id).map(([a]) => layout.positions.get(a)!.column + 1);
      assert.equal(p.column, Math.max(old.column, 0, ...incoming));
    }
    checkpoints.push({ id: step.id, moved, tasks: layout.positions.size }); previous = layout;
  }
  const reuse = new DependencyMapLayout();
  const task = (id: string, dependencies: string[] = []) => ({ id, kind: 'task' as const, status: 'pending' as const, parentId: null, dependencies });
  reuse.compute([task('A'), task('B', ['A']), task('C', ['B'])], metrics, 600);
  const removed = reuse.compute([task('A'), task('B', ['A'])], metrics, 600); assert.equal(removed.positions.has('C'), false);
  const reused = reuse.compute([task('A'), task('B', ['A']), task('C')], metrics, 600); assert.equal(reused.positions.get('C')!.column, 0);
  if (process.env.EVIDENCE) { mkdirSync(process.env.EVIDENCE, { recursive: true }); writeFileSync(`${process.env.EVIDENCE}/results.json`, JSON.stringify({ fixture: MAP_FIXTURE_VERSION, runtime: process.version, passed: true, checks: ['task-only', 'directed-recorded-pairs', 'no-slot-overlap', 'deterministic', 'status-title-filter-invariance', 'conservative-columns', 'observed-removal-reuse', 'invalid-fail-closed', 'anchor-math', 'neighbour-and-relations'], checkpoints, note: 'Pure geometry, not rendered performance or root-repaint interaction proof.' }, null, 2) + '\n'); }
});

type Status = 'pending' | 'working' | 'done' | 'skipped' | 'blocked';
const item = (id: string, dependencies: string[] = [], status: Status = 'pending') => ({ id, kind: 'task' as const, status, parentId: null, dependencies });
const names = (list: MapLayout['edges']) => list.map(([from, to]) => from + to).sort();

test('a link that other arrows already say has no arrow, and stays a recorded prerequisite', () => {
  // A leads to C and D through B, and E to both of them directly.
  const plan = (status: Partial<Record<string, Status>> = {}) => [item('A', [], status.A), item('E', [], status.E), item('B', ['A'], status.B), item('C', ['A', 'B', 'E'], status.C), item('D', ['A', 'B', 'E'], status.D), item('F', ['C', 'D'], status.F)];
  const few = ['AB', 'BC', 'BD', 'CF', 'DF', 'EC', 'ED'], kept = new DependencyMapLayout(), layout = kept.compute(plan(), metrics, 900);
  assert.deepEqual(names(layout.edges), few);
  assert.deepEqual([layout.links.length, relations(layout, 'C', 'upstream'), relations(layout, 'A', 'downstream')], [9, ['A', 'E', 'B'], ['B', 'C', 'D']], 'details and keys keep them all');
  const drawn = (status: Partial<Record<string, Status>>) => {
    assert.equal(kept.compute(plan(status), metrics, 900), layout, 'a status moves no card');
    return names(arrowsAmong(layout, null, id => status[id] === 'done' || status[id] === 'skipped'));
  };
  for (const status of [{}, { A: 'done' }, { A: 'done', B: 'done' }, { A: 'skipped', B: 'done' }, { A: 'working' }, { A: 'done', B: 'done', C: 'done', D: 'done', E: 'done', F: 'done' }] as const) assert.deepEqual(drawn(status), few, JSON.stringify(status));
  // B was finished or skipped before A: C and D still wait for A, and only its own arrows say so.
  for (const B of ['done', 'skipped'] as const) for (const A of ['pending', 'working', 'blocked'] as const) assert.deepEqual(drawn({ A, B }), ['AC', 'AD', ...few].sort(), `${A}, then ${B}`);
});

test('an arrow comes back when a filter hides the tasks that said it', () => {
  const layout = new MapArrangement().arrange(new DependencyMapLayout().compute([item('A'), item('B', ['A']), item('C', ['B']), item('D', ['A', 'B', 'C'])], metrics, 900), { room: { width: 1200, height: 600 }, full: .95, narrow: 560 });
  const among = (ids: string) => names(arrowsAmong(layout, new Set(ids), () => false));
  assert.deepEqual([among('ABCD'), among('ACD'), among('AD'), among('ABD'), among('BC')], [['AB', 'BC', 'CD'], ['AD', 'CD'], ['AD'], ['AB', 'BD'], ['BC']]);
  assert.equal(laneOf(layout, 'A', 'D').length, 2, 'it has a way past the steps in between');
});

test('arrows with a meaning of their own stay, and say nothing for others', () => {
  const links = [['A', 'B'], ['B', 'C'], ['A', 'C']] as const, left = (own: string[]) => names(links.filter(link => !impliedLinks(links, ['A', 'B', 'C'], () => false, new Set(links.filter(([from, to]) => own.includes(from + to)))).has(link)));
  assert.deepEqual([left([]), left(['AC']), left(['AB']), left(['BC'])], [['AB', 'BC'], ['AB', 'AC', 'BC'], ['AB', 'AC', 'BC'], ['AB', 'AC', 'BC']]);
});

test('what is left out is exactly what the other arrows say, in any plan', () => {
  let seed = 11; const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
  for (let round = 0; round < 400; round++) {
    const size = 3 + rnd(40), order = Array.from({ length: size }, (_, n) => `T${n}`), done = new Set(order.filter(() => rnd(3) === 0)), skipped = new Set([...done].filter(() => rnd(3) === 0)), share = 2 + rnd(6);
    const links = order.flatMap((to, n) => order.slice(0, n).filter(() => rnd(share) === 0).map(from => [from, to] as const)), implied = impliedLinks(links, order, id => done.has(id), undefined, id => done.has(id) && !skipped.has(id));
    const next = new Map(order.map(id => [id, links.filter(link => link[0] === id).map(link => link[1])]));
    for (const link of links) {
      const [from, to] = link, seen = new Set<string>(), queue = next.get(from)!.filter(id => id !== to);
      for (const id of queue) if (!seen.has(id) && id !== to && ((done.has(from) && !skipped.has(from)) || !done.has(id))) { seen.add(id); queue.push(...next.get(id)!); }
      assert.equal(implied.has(link), [...seen].some(id => next.get(id)!.includes(to)), `${round}: ${from} → ${to}`);
    }
  }
});

test('a plan with very many links is read at once', () => {
  const order = Array.from({ length: 1500 }, (_, n) => `T${n}`), links = order.flatMap((to, n) => order.slice(Math.max(0, n - 60), n).map(from => [from, to] as const)), started = performance.now();
  assert.equal(links.length - impliedLinks(links, order).size, 1499);
  assert.ok(performance.now() - started < 2000);
});
