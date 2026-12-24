import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DependencyMapInteraction, MAP_FADE, MAP_REACH, MAP_ZOOM, outOfReach, mapFade, zoomAt, fitProjection, mapAnnouncementText, type MapInteractionCommand, type MapInteractionInput } from '../../ui/shared/dependency-map-interaction.ts';
import { DependencyMapLayout, neighbour } from '../../ui/shared/dependency-map-layout.ts';
import type { ItemView } from '../../ui/shared/model.ts';
import { graphItems } from '../../shared/plan-graph.ts';
import { largePlanSteps } from '../fixtures/large-plan.ts';

const metrics = { width: 220, height: 100, columnGap: 70, rowGap: 25 };
const task = (id: string, dependencies: string[] = [], status: ItemView['status'] = 'pending'): ItemView => ({ id, title: id, kind: 'task', status, dependencies });
const items = [task('A', [], 'done'), task('B', ['A'], 'working'), task('C', ['A']), task('D', ['B', 'C'])];
test('map announcements carry facts and render Russian without changing recorded titles', () => {
  const { c, commands } = setup();
  c.dispatch({ type: 'select', id: 'B' });
  const speech = commands.find(n => n.type === 'announce');
  assert.ok(speech?.type === 'announce' && speech.message?.kind === 'selection');
  assert.match(mapAnnouncementText(speech.message, 'ru'), /^B\. В работе\./);
  for (const [count, word] of [[0, 'задач'], [1, 'задача'], [2, 'задачи'], [5, 'задач'], [11, 'задач'], [21, 'задача']] as const)
    assert.equal(mapAnnouncementText({ kind: 'filters', count }, 'ru'), `Показано: ${count} ${word}. Расположение не изменено.`);
});
test('map announcements format the supported 1000-task count without changing English or facts', () => {
  const filters = Object.freeze({ kind: 'filters' as const, count: 1000 });
  const fit = Object.freeze({ kind: 'fit' as const, count: 1000 });
  assert.equal(mapAnnouncementText(filters, 'ru'), 'Показано: 1\u00a0000 задач. Расположение не изменено.');
  assert.equal(mapAnnouncementText(fit, 'ru'), 'Вся карта: 1\u00a0000 задач в поле зрения; действующие фильтры не изменены.');
  assert.equal(mapAnnouncementText(filters, 'en'), '1000 tasks shown. Layout unchanged.');
  assert.equal(mapAnnouncementText(fit, 'en'), 'Fit all: 1000 visible tasks; active filters unchanged.');
  assert.equal(filters.count, 1000);
  assert.equal(fit.count, 1000);
});
test('Russian map speech distinguishes readiness guidance and reported status; plural messages are whole', () => {
  const selection = { kind: 'selection' as const, title: '<Literal task>', status: 'pending' as const, guidance: true, ready: true, skipped: false, up: 1, down: 2, hidden: 5 };
  assert.equal(mapAnnouncementText(selection, 'ru'), '<Literal task>. Готова, только по записанным зависимостям. Прямые записанные зависимости: 1 зависимость; прямые зависимые задачи: 2 задачи. Фильтрами скрыто: 5 связей.');
  assert.match(mapAnnouncementText({ ...selection, guidance: false }, 'ru'), /Не начата/);
  assert.match(mapAnnouncementText({ ...selection, ready: false, skipped: true }, 'ru'), /Ожидает пропущенную записанную зависимость/);
  assert.match(mapAnnouncementText({ ...selection, status: 'blocked' }, 'ru'), /Заблокирована/);
  assert.match(mapAnnouncementText({ ...selection, status: 'done' }, 'ru'), /Выполнена/);
  assert.equal(mapAnnouncementText({ kind: 'fit', count: 21 }, 'ru'), 'Вся карта: 21 задача в поле зрения; действующие фильтры не изменены.');
  assert.equal(mapAnnouncementText({ kind: 'filters', count: 1 }), '1 task shown. Layout unchanged.');
  assert.match(mapAnnouncementText({ kind: 'focused-removed' }, 'ru'), /Задача в фокусе больше не записана/);
});
function setup(width = 600) {
  const commands: MapInteractionCommand[] = [], cache = new DependencyMapLayout();
  const c = new DependencyMapInteraction(command => commands.push(command));
  let input: MapInteractionInput = { identity: 'reading-a', items, layout: cache.compute(graphItems(items), metrics, width), working: ['B'], ready: ['C'], viewport: { width, height: 400 }, status: 'all' };
  c.identify(input.identity); c.enter(true); c.reconcile(input);
  return { c, commands, cache, get input() { return input; }, update(patch: Partial<MapInteractionInput>) { input = { ...input, ...patch }; c.reconcile(input); } };
}
test('zoom limits and point anchor; visible fit and readable initial framing without implicit selection', () => {
  const t = { x: -100, y: 20, zoom: 1 }, point = { x: 130, y: 80 };
  const z = zoomAt(t, 1.5, point);
  assert.equal((point.x - t.x) / t.zoom, (point.x - z.x) / z.zoom);
  assert.equal((point.y - t.y) / t.zoom, (point.y - z.y) / z.zoom);
  assert.equal(zoomAt(t, 100, point).zoom, MAP_ZOOM.max); assert.equal(zoomAt(t, .000001, point).zoom, MAP_ZOOM.min);
  const { c, input, update } = setup(360);
  assert.equal(c.value.selected, null); assert.equal(c.value.initialFramingDone, true);
  assert.ok(c.value.transform.zoom >= MAP_ZOOM.readable);
  c.dispatch({ type: 'pan', x: -17, y: 9 }); const before = c.value;
  update({ working: ['D'], ready: [] }); assert.deepEqual(c.value.transform, before.transform);
  c.dispatch({ type: 'filters', status: 'unfinished' }); c.dispatch({ type: 'fit' });
  assert.deepEqual(c.value.transform, fitProjection(input.layout, ['B', 'C', 'D'], input.viewport));
});
test('selection, filter-specific relation reveal, physical navigation and scoped keys', () => {
  const { c, commands, input, update } = setup();
  c.dispatch({ type: 'filters', status: 'unfinished' });
  c.dispatch({ type: 'select', id: 'B' }); assert.deepEqual(c.hiddenRelations('B', 'upstream'), ['A']);
  assert.equal(c.dispatch({ type: 'key', key: '[', canvas: false }), false);
  assert.equal(c.dispatch({ type: 'key', key: '[', canvas: true, modified: true }), false);
  assert.equal(c.dispatch({ type: 'key', key: '[', canvas: true, editable: true }), false);
  c.dispatch({ type: 'key', key: '[', canvas: true }); assert.equal(c.value.selected, 'A'); assert.equal(c.value.status, 'all');
  c.dispatch({ type: 'key', key: ']', canvas: true }); assert.equal(c.value.selected, 'B');
  const before = commands.filter(n => n.type === 'announce').length;
  update({ status: c.value.status }); update({}); assert.equal(commands.filter(n => n.type === 'announce').length, before);
  c.dispatch({ type: 'select', id: 'B' }); assert.equal(commands.filter(n => n.type === 'announce').length, before);
  assert.equal(neighbour(input.layout, 'A', new Set(['A']), 'right'), null);
  // Symmetric equidistant candidates tie by stored order, never wrap.
  const layout = { ...input.layout, order: ['A', 'C', 'B'], positions: new Map([['A', { x: 0, y: 0, row: 0, column: 0 }], ['B', { x: 1, y: 1, row: 1, column: 1 }], ['C', { x: 1, y: -1, row: 0, column: 1 }]]) };
  assert.equal(neighbour(layout, 'A', new Set(layout.order), 'right'), 'C');
  assert.equal(neighbour(layout, 'B', new Set(layout.order), 'right'), null);
});
test('whole-root independence, resize, gesture-over-refresh and no card dragging', () => {
  const { c, input, update, commands } = setup(360);
  c.dispatch({ type: 'select', id: 'D', focus: true }); c.dispatch({ type: 'zoom', factor: 1.1 });
  const zoom = c.value.transform.zoom;
  update({ viewport: { width: 600, height: 400 } }); update({ viewport: input.viewport }); assert.equal(c.value.transform.zoom, zoom);
  assert.equal(c.dispatch({ type: 'pointer-down', pointerId: 1, point: { x: 0, y: 0 }, primary: true, background: false }), false);
  c.dispatch({ type: 'pointer-down', pointerId: 1, point: { x: 10, y: 10 }, primary: true, background: true });
  c.dispatch({ type: 'pointer-move', pointerId: 1, point: { x: 20, y: 30 } });
  const before = c.value.transform; update({}); assert.deepEqual(c.value.transform, before); assert.equal(c.value.dragging, 1);
  c.dispatch({ type: 'pointer-move', pointerId: 1, point: { x: 25, y: 35 } }); assert.equal(c.value.transform.x, before.x + 5);
  c.leave(); assert.equal(c.value.dragging, null); assert.ok(commands.some(n => n.type === 'capture' && !n.capture));
  c.enter(false); assert.equal(c.value.selected, 'D'); assert.equal(c.value.initialFramingDone, true);
  c.identify('reading-b'); assert.equal(c.value.selected, null); assert.equal(c.value.group, null); assert.equal(c.value.status, 'all'); assert.equal(c.value.initialFramingDone, false);
});
test('Tab without selection: removal restores the focused roving target once, next then previous then heading', () => {
  for (const scenario of ['next', 'previous', 'heading', 'unfocused'] as const) {
    const { c, commands, cache, update } = setup();
    const initial = [task('A'), ...(scenario === 'next' || scenario === 'unfocused' ? [task('B'), task('C')] : [])];
    update({ items: initial, layout: cache.compute(graphItems(initial), metrics, 600) });
    // Entry/Tab owns canvas focus but deliberately does not select a task.
    c.focusOwner(scenario !== 'unfocused');
    c.dispatch({ type: 'canvas-focus', id: scenario === 'unfocused' ? null : 'A' });
    assert.equal(c.value.selected, null); assert.equal(c.value.roving, 'A');
    if (scenario === 'previous') {
      const inserted = [task('B'), task('A')];
      update({ items: inserted, layout: cache.compute(graphItems(inserted), metrics, 600) });
      assert.equal(c.value.roving, 'A');
    }
    commands.length = 0;
    const remaining = scenario === 'heading' ? [] : [task('B'), ...(scenario === 'next' || scenario === 'unfocused' ? [task('C')] : [])];
    update({ items: remaining, layout: cache.compute(graphItems(remaining), metrics, 600) });
    const fallback = scenario === 'heading' ? null : 'B';
    assert.equal(c.value.selected, null, 'focus fallback must not manufacture selection');
    assert.equal(c.value.roving, fallback);
    assert.deepEqual(commands.filter(n => n.type === 'focus'), scenario === 'unfocused' ? [] : [{ type: 'focus', id: fallback, generation: c.value.generation }]);
    assert.equal(commands.filter(n => n.type === 'announce').length, scenario === 'unfocused' ? 0 : 1);
    commands.length = 0; update({});
    assert.equal(commands.filter(n => n.type === 'focus' || n.type === 'announce').length, 0, 'ordinary repaints never replay the fallback');
  }
});
test('toolbar or view-switch focus survives roving removal silently, with or without selection', () => {
  for (const selected of [false, true]) {
    const { c, commands, cache, update } = setup();
    const tasks = [task('A'), task('B')];
    update({ items: tasks, layout: cache.compute(graphItems(tasks), metrics, 600) });
    if (selected) c.dispatch({ type: 'select', id: 'A' });
    c.focusOwner(true);
    // The map still owns focus, but a surviving toolbar/switch control is not a canvas card.
    c.dispatch({ type: 'canvas-focus', id: 'A' });
    c.dispatch({ type: 'canvas-focus', id: null });
    commands.length = 0;
    const remaining = [task('B')];
    update({ items: remaining, layout: cache.compute(graphItems(remaining), metrics, 600) });
    assert.equal(c.value.roving, 'B');
    assert.equal(c.value.selected, selected ? 'B' : null);
    assert.equal(commands.filter(n => n.type === 'focus' || n.type === 'announce').length, 0);
    update({});
    assert.equal(commands.filter(n => n.type === 'focus' || n.type === 'announce').length, 0);
  }
});
test('explicit handoff consumed once, loading focus ownership retired, identity clears same IDs', () => {
  const { c, commands, input } = setup();
  c.leave(); c.listTarget('C'); c.enter(true); c.reconcile(input); assert.equal(c.value.selected, 'C');
  c.dispatch({ type: 'select', id: 'D' }); c.leave(); c.enter(false); assert.equal(c.value.selected, 'D');
  c.leave(true); assert.deepEqual(commands.at(-1), { type: 'list', id: 'D' });
  c.identify('new-reading'); c.listTarget('B'); c.enter(true); c.focusOwner(false);
  const f = commands.filter(n => n.type === 'focus').length;
  const other = setup(); c.reconcile({ ...other.input, identity: 'new-reading' });
  assert.equal(c.value.selected, null); assert.equal(commands.filter(n => n.type === 'focus').length, f);
  c.identify('third-reading'); c.enter(true); c.reconcile({ ...other.input, identity: 'third-reading' }); assert.equal(c.value.selected, null);
});
test('three widths S0–S8: hard world/screen status invariance, structural anchor and observed removal', () => {
  for (const width of [1100, 360, 600]) {
    const commands: MapInteractionCommand[] = [], c = new DependencyMapInteraction(command => commands.push(command)), cache = new DependencyMapLayout();
    c.identify('large'); c.enter(true);
    let prior: ReturnType<DependencyMapLayout['compute']> | undefined, transform: typeof c.value.transform | undefined;
    for (const step of largePlanSteps()) {
      const layout = cache.compute(graphItems(step.items), metrics, width);
      c.reconcile({ identity: 'large', items: step.items as ItemView[], layout, working: step.items.filter(n => n.status === 'working').map(n => n.id), ready: [], viewport: { width, height: 400 }, status: 'all' });
      if (['S1', 'S2', 'S3', 'S4', 'S8'].includes(step.id)) { assert.equal(layout, prior); assert.deepEqual(c.value.transform, transform); }
      if (step.id === 'S0') c.dispatch({ type: 'select', id: 'T-10-24', focus: true });
      if (step.id === 'S5') {
        const p = layout.positions.get('T-10-24')!, t = c.value.transform;
        assert.ok(p.x * t.zoom + t.x >= 8); assert.ok((p.x + metrics.width) * t.zoom + t.x <= width - 8 + .001);
        assert.ok(p.y * t.zoom + t.y >= 8); assert.ok((p.y + metrics.height) * t.zoom + t.y <= 392.001);
        c.dispatch({ type: 'select', id: 'T-19-48', focus: true });
        c.dispatch({ type: 'canvas-focus', id: 'T-19-48' });
      }
      if (step.id === 'S6') assert.notEqual(c.value.selected, 'T-19-48');
      if (step.id === 'S7') assert.notEqual(c.value.selected, 'T-19-48');
      prior = layout; transform = c.value.transform;
    }
    assert.equal(commands.filter(n => n.type === 'announce' && n.text.includes('no longer recorded')).length, 1);
  }
});

test('handoff waits for current matching picture, cancels pending focus, and never leaks across identities', () => {
  const { c, input, commands } = setup(); c.leave(); c.listTarget('C'); c.enter(true);
  c.reconcile({ ...input, current: false }); assert.equal(c.value.selected, null);
  const focusCount = commands.filter(n => n.type === 'focus').length;
  c.focusOwner(false); c.reconcile({ ...input, current: true });
  assert.equal(commands.filter(n => n.type === 'focus').length, focusCount);
  c.leave(); c.listTarget('B'); c.enter(true); c.identify('new'); c.enter(false);
  c.reconcile({ ...input, identity: 'new' }); assert.equal(c.value.selected, null);
});

test('a map that opens on a waiting target is framed as it always opens', () => {
  const { c: usual, input } = setup(900), wide = { ...input, viewport: { width: 900, height: 700 } };
  const opened = (target: string | null) => { const c = new DependencyMapInteraction(() => {}); c.identify(input.identity); if (target) c.listTarget(target); c.enter(true); c.reconcile(wide); return c.value; };
  assert.equal(usual.value.initialFramingDone, true);
  const plain = opened(null), at = opened('C');
  assert.equal(at.selected, 'C'); assert.deepEqual(at.transform, plain.transform); assert.ok(at.transform.x > 8 || at.transform.y > 8);
});

test('a map first shown while its picture is being checked opens on current work once the picture is current', () => {
  const { input } = setup(360), room = { width: 360, height: 300 };
  const checking = { ...input, viewport: room, current: false, guidance: false, working: [], ready: [] }, current = { ...input, viewport: room, current: true, guidance: true };
  const shown = (first: MapInteractionInput) => { const c = new DependencyMapInteraction(); c.identify(input.identity); c.enter(false); c.reconcile(first); return c; };
  const usual = shown(current).value;
  const c = shown(checking), whole = c.value;
  assert.equal(whole.initialFramingDone, false); assert.ok(whole.transform.zoom < usual.transform.zoom, 'the whole plan until then');
  c.reconcile(checking); assert.deepEqual(c.value.transform, whole.transform);
  c.reconcile(current);
  assert.deepEqual(c.value.transform, usual.transform); assert.equal(c.value.initialFramingDone, true);
  // The next check changes nothing.
  c.reconcile(checking); c.reconcile(current); assert.deepEqual(c.value.transform, usual.transform);
  // Nor is a view touched that the reader has moved, zoomed or chosen a task in meanwhile.
  for (const event of [{ type: 'pan', x: 6, y: 4 }, { type: 'zoom', factor: 1.2 }, { type: 'fit' }, { type: 'select', id: 'A' }, { type: 'key', key: '-', canvas: true }, { type: 'pointer-down', pointerId: 1, point: { x: 5, y: 5 }, background: true, primary: true }] as const) {
    const own = shown(checking); own.dispatch(event); const kept = own.value;
    own.reconcile(current); assert.deepEqual(own.value.transform, kept.transform, event.type);
  }
  // A replay that leads the view is not interrupted, and gives it back first.
  const led = shown(checking); led.beginTour(); led.reconcile(current); assert.deepEqual(led.value.transform, whole.transform);
  led.endTour(); led.reconcile(current); assert.deepEqual(led.value.transform, usual.transform);
});

test('a map that has not been on screen opens on the work of the moment it is first seen', () => {
  const { input } = setup(360), room = { width: 360, height: 300 };
  const at = (id: string, seen: boolean): MapInteractionInput => ({ ...input, viewport: room, current: true, guidance: true, working: [id], ready: [], seen });
  const opened = (id: string) => { const c = new DependencyMapInteraction(); c.identify(input.identity); c.enter(false); c.reconcile(at(id, true)); return c.value.transform; };
  const [first, last] = [input.layout.order[0]!, input.layout.order.at(-1)!];
  assert.notDeepEqual(opened(first), opened(last));
  const c = new DependencyMapInteraction(); c.identify(input.identity); c.enter(false);
  c.reconcile(at(first, false)); assert.equal(c.value.initialFramingDone, false);
  c.reconcile(at(last, false)); assert.deepEqual(c.value.transform, opened(last), 'the work has moved on in a closed frame');
  c.settle(); assert.equal(c.value.initialFramingDone, true);
  c.reconcile(at(first, true)); assert.deepEqual(c.value.transform, opened(last), 'seen: a poll moves nothing');
  // On screen before its picture is current: that picture still opens it.
  const early = new DependencyMapInteraction(); early.identify(input.identity); early.enter(false);
  early.reconcile({ ...at(first, false), current: false, guidance: false, working: [] }); early.settle();
  assert.equal(early.value.initialFramingDone, false);
  early.reconcile(at(last, true)); assert.deepEqual(early.value.transform, opened(last)); assert.equal(early.value.initialFramingDone, true);
});

test('a map at rest keeps its work in view when its canvas changes while the picture is being checked', () => {
  const { input } = setup(360), room = { width: 360, height: 300 }, other = { width: 340, height: 280 };
  const working = [input.layout.order[0]!], current: MapInteractionInput = { ...input, viewport: room, current: true, guidance: true, working, ready: [] };
  const checking: MapInteractionInput = { ...input, viewport: other, current: false, guidance: false, working: [], ready: [] };
  const opened = (first: MapInteractionInput) => { const c = new DependencyMapInteraction(); c.identify(input.identity); c.enter(false); c.reconcile(first); return c; };
  const usual = opened({ ...current, viewport: other }).value.transform;
  const c = opened(current); assert.notDeepEqual(c.value.transform, usual);
  c.reconcile(checking); assert.deepEqual(c.value.transform, usual, 'framed for the work that was last known');
  c.reconcile({ ...current, viewport: other }); assert.deepEqual(c.value.transform, usual);
  // Asked for it, the map knows of no current work and shows the whole plan.
  c.reconcile(checking); c.dispatch({ type: 'current' }); assert.ok(c.value.transform.zoom < usual.zoom);
});

test('a card with the keyboard focus stays in view when the map opens after its picture is current', () => {
  const { input } = setup(360), room = { width: 360, height: 300 }, [id, work] = [input.layout.order[0]!, input.layout.order.at(-1)!];
  const c = new DependencyMapInteraction(); c.identify(input.identity); c.enter(false);
  c.reconcile({ ...input, viewport: room, current: false, guidance: false, working: [], ready: [] });
  c.focusOwner(true); c.dispatch({ type: 'canvas-focus', id });
  c.reconcile({ ...input, viewport: room, current: true, guidance: true, working: [work], ready: [] });
  const { transform: t } = c.value, slot = input.layout.positions.get(id)!, x = t.x + slot.x * t.zoom, y = t.y + slot.y * t.zoom;
  assert.ok(x >= 0 && y >= 0 && x + input.layout.metrics.width * t.zoom <= room.width && y + input.layout.metrics.height * t.zoom <= room.height, JSON.stringify({ x, y, t }));
  assert.equal(c.value.initialFramingDone, true);
});

test('relation reveal keeps an unrelated group filter and clears only hiding predicates', () => {
  const { c, input, cache, update } = setup();
  const grouped = [{ id: 'G', title: 'Group', kind: 'group' as const, status: 'pending' as const }, ...items.map(i => ({ ...i, parentId: 'G' }))];
  update({ items: grouped, layout: cache.compute(graphItems(grouped), metrics, 600) });
  c.dispatch({ type: 'filters', group: 'G', status: 'unfinished' });
  c.dispatch({ type: 'relation', id: 'A' }); assert.equal(c.value.group, 'G'); assert.equal(c.value.status, 'all');
  c.dispatch({ type: 'filters', group: 'gone' }); assert.equal(c.visible.length, 0);
  c.reconcile({ ...input, items: grouped, status: 'all' }); assert.equal(c.value.group, 'gone');
  c.dispatch({ type: 'relation', id: 'B' }); assert.equal(c.value.group, null);
});

test('Fit all covers admitted narrow/deep chain and a wide edgeless plan', () => {
  for (const connected of [false, true]) {
    const tasks = Array.from({ length: 1000 }, (_, n) => task(`T${n}`, connected && n ? [`T${n - 1}`] : []));
    const layout = new DependencyMapLayout().compute(graphItems(tasks), metrics, 326);
    const t = fitProjection(layout, layout.order, { width: 326, height: 480 });
    for (const p of layout.positions.values()) {
      assert.ok(p.x * t.zoom + t.x >= 15.99); assert.ok((p.x + metrics.width) * t.zoom + t.x <= 310.01);
      assert.ok(p.y * t.zoom + t.y >= 15.99); assert.ok((p.y + metrics.height) * t.zoom + t.y <= 464.01);
    }
  }
});
test('keys navigate from the actually focused card; its removal moves focus once without selecting', () => {
  // Default items: A → B, A → C, B/C → D. Roving defaults to A; pointer focus lands on C without selection.
  const { c, commands, cache, input, update } = setup();
  c.focusOwner(true);
  c.dispatch({ type: 'canvas-focus', id: 'C' });
  assert.equal(c.value.selected, null); assert.notEqual(c.value.roving, 'C');
  c.dispatch({ type: 'key', key: ']', canvas: true });
  assert.equal(c.value.selected, 'D', '] follows the focused card C, not the roving card');
  const fresh = setup(); fresh.c.focusOwner(true); fresh.c.dispatch({ type: 'canvas-focus', id: 'C' });
  const expected = neighbour(fresh.input.layout, 'C', new Set(['A', 'B', 'C', 'D']), 'up') ?? neighbour(fresh.input.layout, 'C', new Set(['A', 'B', 'C', 'D']), 'left');
  fresh.c.dispatch({ type: 'key', key: neighbour(fresh.input.layout, 'C', new Set(['A', 'B', 'C', 'D']), 'up') ? 'ArrowUp' : 'ArrowLeft', canvas: true });
  assert.equal(fresh.c.value.selected, expected, 'arrows also start from the focused card');
  // Removal of a pointer-focused card that is neither selected nor roving.
  const r = setup(); r.c.focusOwner(true); r.c.dispatch({ type: 'canvas-focus', id: 'C' });
  assert.equal(r.c.value.selected, null); r.commands.length = 0;
  const remaining = items.filter(i => i.id !== 'C').map(i => ({ ...i, dependencies: i.dependencies?.filter(d => d !== 'C') }));
  r.update({ items: remaining, layout: r.cache.compute(graphItems(remaining), metrics, 600) });
  assert.equal(r.c.value.selected, null, 'focus fallback must not manufacture selection');
  assert.equal(r.commands.filter(n => n.type === 'focus').length, 1);
  assert.equal(r.commands.filter(n => n.type === 'announce').length, 1);
  r.commands.length = 0; r.update({});
  assert.equal(r.commands.filter(n => n.type === 'focus' || n.type === 'announce').length, 0, 'never replayed');
  void commands; void cache; void input; void update;
});

test('background click and Escape clear once; drags and interrupted pointers retain selection', () => {
  const { c, commands } = setup();
  const down = (id: number) => c.dispatch({ type: 'pointer-down', pointerId: id, point: { x: 10, y: 10 }, primary: true, background: true });
  /** A release and the click a browser may deliver after it, which is what clears. */
  const end = (id: number, x = 10, cancelled = false) => { c.dispatch({ type: 'pointer-end', pointerId: id, point: { x, y: 10 }, cancelled }); c.dispatch({ type: 'click', pointerId: id, background: true }); };
  c.dispatch({ type: 'select', id: 'B' }); commands.length = 0;
  down(1); end(1, 12);
  assert.equal(c.value.selected, null);
  assert.deepEqual(commands.filter(x => x.type === 'announce').map(x => x.text), ['Selection cleared.']);
  assert.ok(commands.some(x => x.type === 'focus' && x.id === 'B' && x.reveal === false));
  commands.length = 0; down(2); end(2); assert.equal(c.dispatch({ type: 'key', key: 'Escape', canvas: true }), false, 'nothing to clear: the key is for what stands around the map');
  assert.equal(commands.filter(x => x.type === 'announce').length, 0);
  c.dispatch({ type: 'select', id: 'B' }); commands.length = 0;
  down(3); c.dispatch({ type: 'pointer-move', pointerId: 3, point: { x: 20, y: 10 } }); c.dispatch({ type: 'pointer-move', pointerId: 3, point: { x: 10, y: 10 } }); end(3);
  assert.equal(c.value.selected, 'B');
  down(4); end(4, 10, true); end(4); assert.equal(c.value.selected, 'B');
  down(5); end(5, 20); assert.equal(c.value.selected, 'B');
  assert.equal(c.dispatch({ type: 'key', key: 'Tab', canvas: true }), false);
  assert.equal(c.dispatch({ type: 'key', key: 'Escape', canvas: false }), false);
  commands.length = 0; c.dispatch({ type: 'key', key: 'Escape', canvas: true });
  assert.equal(c.value.selected, null);
  assert.deepEqual(commands.filter(x => x.type === 'announce').map(x => x.text), ['Selection cleared.']);
  assert.equal(commands.some(x => x.type === 'focus'), false);
  c.dispatch({ type: 'select', id: 'D' }); commands.length = 0; c.leave(true);
  assert.ok(commands.some(x => x.type === 'list' && x.id === 'D'));
});

test('follow retains a visible working target, advances once and yields to manual pan', () => {
  const { c, update, commands } = setup(360);
  update({ guidance: true, working: ['B', 'C'] });
  c.dispatch({ type: 'follow' });
  const original = c.value.transform;
  update({ working: ['C', 'B'] });
  assert.deepEqual(c.value.transform, original);
  update({ working: ['C'] });
  assert.notDeepEqual(c.value.transform, original);
  const last = c.value.transform;
  update({ working: [] });
  assert.deepEqual(c.value.transform, last);
  assert.equal(c.value.selected, null);
  assert.equal(commands.some(cmd => cmd.type === 'focus'), false);
  c.dispatch({ type: 'pan', x: 16, y: 4 });
  assert.equal(c.value.following, false);
  const manual = c.value.transform;
  update({ working: ['D'] });
  assert.deepEqual(c.value.transform, manual);
});

test('follow keeps the same working card in view after a structural update', () => {
  const { c, input, update, commands } = setup(360);
  update({ guidance: true });
  c.dispatch({ type: 'follow' });
  const before = c.value.transform;
  const positions = new Map(input.layout.positions);
  const slot = positions.get('B')!;
  positions.set('B', { ...slot, x: slot.x + 900 });
  update({ layout: { ...input.layout, positions } });
  assert.equal(c.value.transform.x, before.x - 900 * before.zoom);
  commands.length = 0;
  update({});
  assert.equal(commands.length, 0, 'an unchanged report does not move the viewport');
});

test('an explicit task reveal takes control while following a different task', () => {
  const { c, update } = setup(360);
  update({ guidance: true });
  c.dispatch({ type: 'follow' });
  const before = c.value.transform;
  c.listTarget('D');
  c.enter(false);
  update({});
  assert.equal(c.value.selected, 'D');
  assert.equal(c.value.following, false);
  assert.notDeepEqual(c.value.transform, before);
  const revealed = c.value.transform;
  update({ working: ['C'] });
  assert.deepEqual(c.value.transform, revealed);
});

test('edge fade: per side, only where content continues, clear for a focused or selected card in its strip', () => {
  const content = { left: 0, top: 0, right: 800, bottom: 100 }, none: { x: number; y: number }[] = [], card = { width: 220, height: 100 }, frame = { width: 340, height: 300 };
  assert.equal(MAP_FADE, 36);
  const sides = (...input: Parameters<typeof mapFade>) => { const { left, right } = mapFade(...input); return { left, right }; };
  // Content cut at both edges fades on both sides.
  assert.deepEqual(sides({ x: -150, y: 0, zoom: .8 }, content, frame, none, card), { left: true, right: true });
  // The plan's left edge at the margin: nothing continues to the left, so only the right fades.
  assert.deepEqual(sides({ x: 16, y: 0, zoom: .8 }, content, frame, none, card), { left: false, right: true });
  // Everything inside the frame (Fit): no fade at all, and an exactly-touching edge does not count as continuing.
  assert.deepEqual(sides({ x: 0, y: 0, zoom: .4 }, content, frame, none, card), { left: false, right: false });
  assert.deepEqual(sides({ x: 0, y: 0, zoom: 340 / 800 }, content, frame, none, card), { left: false, right: false });
  // A focused or selected card inside a strip keeps that side clear (its ring and outline are never dimmed); a card clear of both strips changes nothing.
  const t = { x: -150, y: 0, zoom: .8 };
  assert.deepEqual(sides(t, content, frame, [{ x: 290, y: 0 }], card), { left: true, right: true }, 'x=290: card spans 82..258, clear of both 36 px strips');
  assert.deepEqual(sides(t, content, frame, [{ x: 580, y: 0 }], card), { left: true, right: false }, 'x=580: card spans 314..490, inside the right strip');
  assert.deepEqual(sides(t, content, frame, [{ x: 0, y: 0 }], card), { left: false, right: true }, 'x=0: card spans -150..26, inside the left strip');
  // A card wholly off-screen is not "in the strip".
  assert.deepEqual(sides(t, content, frame, [{ x: 800, y: 0 }], card), { left: true, right: true });
  // A card in the strip's columns but vertically outside the frame is not visible there, so it clears nothing.
  assert.deepEqual(sides(t, content, frame, [{ x: 580, y: 600 }], card), { left: true, right: true }, 'y=600 puts the card at 480..560, below the 300 px frame');
  assert.deepEqual(sides(t, content, frame, [{ x: 0, y: -300 }], card), { left: true, right: true }, 'y=-300 puts the card at -240..-160, above the frame');
  assert.deepEqual(sides(t, content, frame, [{ x: 580, y: 200 }], card), { left: true, right: false }, 'y=200 puts the card at 160..240, inside the frame');
  // The ring a focused card draws extends 4 px beyond its box (scaled by zoom, at least 4): a ring drawn just inside a strip or the frame still clears that side.
  assert.deepEqual(sides(t, content, frame, [{ x: -35, y: 0 }], card), { left: false, right: true }, 'card right edge at -2 px: its ring reaches 2 px into the left strip');
  assert.deepEqual(sides(t, content, frame, [{ x: -38.75, y: 0 }], card), { left: true, right: true }, 'card right edge at -5 px: its ring ends at -1 px, outside the frame');
  assert.deepEqual(sides(t, content, frame, [{ x: 615, y: 0 }], card), { left: true, right: false }, 'card left edge 2 px beyond the frame: its ring reaches 2 px in');
  assert.deepEqual(sides(t, content, frame, [{ x: 618.75, y: 0 }], card), { left: true, right: true }, 'card left edge 5 px beyond the frame: its ring stays outside');
  assert.deepEqual(sides(t, content, frame, [{ x: 580, y: -102.5 }], card), { left: true, right: false }, 'card bottom 2 px above the frame: its ring reaches 2 px in');
  assert.deepEqual(sides(t, content, frame, [{ x: 580, y: -106.25 }], card), { left: true, right: true }, 'card bottom 5 px above the frame: its ring stays outside');
});

test('edge fade works the same at the top and bottom, where a map that runs down continues', () => {
  const content = { left: 0, top: 0, right: 220, bottom: 800 }, card = { width: 220, height: 100 }, frame = { width: 340, height: 300 };
  const ends = (y: number, keep: { x: number; y: number }[] = []) => { const { top, bottom, left, right } = mapFade({ x: 10, y, zoom: 1 }, content, frame, keep, card); assert.deepEqual([left, right], [false, false]); return [top, bottom]; };
  assert.deepEqual(ends(-150), [true, true]);
  assert.deepEqual(ends(16), [false, true]);
  assert.deepEqual(ends(-516), [true, false]);
  assert.deepEqual(ends(-150, [{ x: 0, y: 350 }]), [true, false], 'a kept card in the bottom strip clears it');
  assert.deepEqual(ends(-150, [{ x: 0, y: 100 }]), [false, true], 'and one in the top strip clears that');
  assert.deepEqual(ends(-150, [{ x: 0, y: 200 }]), [true, true], 'a card between the strips changes nothing');
});

/** How much of the best-placed shown card is in view, in CSS px on its worse axis (negative: none). */
function reach(c: DependencyMapInteraction, input: MapInteractionInput, ids: readonly string[] = c.visible) {
  const { x, y, zoom } = c.value.transform, { width, height } = input.viewport, m = input.layout.metrics;
  return Math.max(...ids.map(id => {
    const p = input.layout.positions.get(id)!, l = x + p.x * zoom, t = y + p.y * zoom;
    return Math.min(Math.min(width, l + m.width * zoom) - Math.max(0, l), Math.min(height, t + m.height * zoom) - Math.max(0, t));
  }));
}
const near = (actual: number, expected: number) => assert.ok(Math.abs(actual - expected) < .05, `${actual} ≈ ${expected}`);

test('panning in any direction, in small or large steps, always keeps a card in reach', () => {
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]]) for (const step of [7, 120, 5000]) {
    const { c, input } = setup();
    for (let n = 0; n < 6000 / step + 2; n++) assert.equal(c.dispatch({ type: 'pan', x: dx * step, y: dy * step }), true);
    near(reach(c, input), MAP_REACH);
    // Moving back responds at once: nothing past the edge was stored up.
    const edge = c.value.transform;
    c.dispatch({ type: 'pan', x: -dx * 5, y: -dy * 5 });
    near(c.value.transform.x, edge.x - dx * 5); near(c.value.transform.y, edge.y - dy * 5);
    c.dispatch({ type: 'fit' });
    assert.deepEqual(c.value.transform, fitProjection(input.layout, c.visible, input.viewport));
  }
});
test('a plan whose bounds have an empty corner cannot be left there', () => {
  // One card, then ten, then one: below the first and last columns there is nothing.
  const fan = [task('S'), ...Array.from({ length: 10 }, (_, n) => task(`M${n}`, ['S'])), task('E', Array.from({ length: 10 }, (_, n) => `M${n}`))];
  const { c, cache, update } = setup(300);
  const layout = cache.compute(graphItems(fan), metrics, 300), viewport = { width: 300, height: 300 };
  update({ items: fan, layout, viewport, working: [], ready: [] });
  c.dispatch({ type: 'zoom', factor: 1 / c.value.transform.zoom });
  c.dispatch({ type: 'select', id: 'M9' }); c.dispatch({ type: 'clear' });
  for (const x of [40, -40]) {
    for (let n = 0; n < 40; n++) c.dispatch({ type: 'pan', x, y: 0 });
    near(reach(c, { layout, viewport } as MapInteractionInput), MAP_REACH);
  }
});
test('a view the reader has not moved stays framed as the frame or the plan changes; one they moved is left to them', () => {
  const { c, cache, input, update } = setup(900);
  const viewport = { width: 1200, height: 700 };
  c.dispatch({ type: 'fit' });
  update({ viewport });
  assert.deepEqual(c.value.transform, fitProjection(input.layout, c.visible, viewport), 'a whole plan stays whole in a larger frame');
  const items = [...input.items, task('N1', ['B']), task('N2', ['N1'])], layout = cache.compute(graphItems(items), metrics, 1200);
  update({ items, layout, viewport });
  assert.deepEqual(c.value.transform, fitProjection(layout, c.visible, viewport), 'and as it grows');
  c.dispatch({ type: 'pan', x: 30, y: 0 });
  const moved = c.value.transform;
  update({ items, layout, viewport: { width: 1000, height: 700 } });
  assert.deepEqual(c.value.transform, { ...moved, x: moved.x - 100 }, 'a panned view keeps its centre');
});
test('a plan without a timeline is framed above the room of the one to come, and stays when it comes', () => {
  const { c, input } = setup(900), size = (height: number, foot = 0) => ({ width: 1200, height, foot });
  c.reconcile({ ...input, viewport: size(700, 200) });
  c.dispatch({ type: 'fit' });
  const first = c.value.transform;
  assert.deepEqual(first, fitProjection(input.layout, c.visible, size(500)), 'framed as if the timeline were there');
  assert.equal(c.resize(size(500), true), true);
  assert.deepEqual(c.value.transform, first);
  // Another line over the map takes a little more: no zoom, and up only as far as the lowest card must go.
  const bottom = (t = c.value.transform) => Math.max(...c.visible.map(id => t.y + (input.layout.positions.get(id)!.y + metrics.height) * t.zoom));
  const spare = 500 - bottom();
  c.resize(size(500 - Math.floor(spare / 2)));
  assert.equal(c.value.transform.zoom, first.zoom);
  assert.ok(c.value.transform.y <= first.y && bottom() <= 500 - Math.floor(spare / 2));
  c.resize(size(200));
  assert.deepEqual(c.value.transform, fitProjection(input.layout, c.visible, size(200)), 'too high for that: framed again');
});
test('a gap wider than the view can be crossed both ways', () => {
  const layout = new DependencyMapLayout().compute(graphItems([task('A'), task('B')]), { width: 100, height: 100, columnGap: 900, rowGap: 25 }, 2000);
  const viewport = { width: 300, height: 200 }, { c, update } = setup();
  update({ items: [task('A'), task('B')], layout, viewport, working: ['A'], ready: [] });
  c.dispatch({ type: 'select', id: 'A' }); c.dispatch({ type: 'clear' });
  for (let n = 0; n < 100; n++) c.dispatch({ type: 'pan', x: -20, y: 0 });
  near(c.value.transform.x + (1000 + 100) * c.value.transform.zoom, MAP_REACH); // stopped at B's far side
  for (let n = 0; n < 25; n++) c.dispatch({ type: 'pan', x: 20, y: 0 });
  const middle = c.value.transform;
  assert.equal(outOfReach(layout, ['A', 'B'], middle, viewport), null);
  for (let n = 0; n < 40; n++) c.dispatch({ type: 'pan', x: 0, y: 20 });
  assert.equal(outOfReach(layout, ['A', 'B'], c.value.transform, viewport), null, 'leaving the gap sideways stops, without a jump');
  assert.equal(c.value.transform.x, middle.x);
});
test('zooming keeps a card in reach, and leaves its anchor alone while one is', () => {
  const { c, input } = setup();
  c.dispatch({ type: 'pan', x: 5000, y: 0 });
  for (let n = 0; n < 8; n++) { c.dispatch({ type: 'zoom', factor: MAP_ZOOM.step }); assert.ok(reach(c, input) >= MAP_REACH - .05); }
  c.dispatch({ type: 'fit' });
  const before = c.value.transform, point = { x: 300, y: 200 };
  c.dispatch({ type: 'zoom', factor: 1.1, point });
  assert.deepEqual(c.value.transform, zoomAt(before, 1.1, point));
});
test('a view a filter left empty is not pulled back, and moves only towards the shown cards', () => {
  const { c, input } = setup(300);
  c.dispatch({ type: 'select', id: 'A' }); c.dispatch({ type: 'clear' });
  c.dispatch({ type: 'pan', x: 150, y: 0 });
  c.dispatch({ type: 'filters', status: 'unfinished' }); // hides A, the only card in view
  assert.ok(reach(c, input) < 0);
  const start = c.value.transform;
  c.dispatch({ type: 'pan', x: 30, y: 0 }); assert.deepEqual(c.value.transform, start);
  c.dispatch({ type: 'pan', x: -30, y: 0 }); assert.equal(c.value.transform.x, start.x - 30);
});
test('a canvas that changes size in place follows the same rules as a paint, and keeps the filter in use', () => {
  const { c } = setup();
  c.dispatch({ type: 'fit' });
  const before = c.value;
  c.dispatch({ type: 'filters', status: 'unfinished' });
  assert.equal(c.resize({ width: 600, height: 140 }), true);
  assert.ok(c.value.transform.zoom < before.transform.zoom, 'the whole plan stays whole');
  assert.equal(c.value.status, 'unfinished');
  c.dispatch({ type: 'select', id: 'B' });
  assert.equal(c.resize({ width: 600, height: 420 }), true);
  assert.equal(c.value.selected, 'B');
  assert.equal(c.resize({ width: 0, height: 0 }), false, 'a hidden canvas has no size to follow');
  c.leave();
  assert.equal(c.resize({ width: 600, height: 300 }), false, 'a view that was left is not framed');
});

test('a replay leads the view without zooming, only as far as it must, and gives it back', () => {
  const { c, input } = setup(360), start = c.value.transform, room = input.viewport;
  const whole = (id: string, t = c.value.transform) => { const slot = input.layout.positions.get(id)!, x = t.x + slot.x * t.zoom, y = t.y + slot.y * t.zoom; return x >= 7.9 && y >= 7.9 && x + metrics.width * t.zoom <= room.width - 7.9 && y + metrics.height * t.zoom <= room.height - 7.9; };
  const away = ['A', 'B', 'C', 'D'].find(id => !whole(id))!, seen = ['A', 'B', 'C', 'D'].find(id => whole(id))!;
  assert.ok(away && seen);
  assert.equal(c.steer({ ...start, x: 0 }), false, 'nobody leads yet');
  assert.deepEqual(c.movesFor([[away]]), [false]);
  c.beginTour();
  assert.equal(c.viewFor([seen]), null, 'a card in view needs no move');
  assert.deepEqual(c.movesFor([[seen], [away], [away], ['nobody']]), [false, true, false, false]);
  const there = c.viewFor([away])!;
  assert.equal(there.zoom, start.zoom);
  assert.ok(c.steer(there) && whole(away));
  c.endTour();
  assert.deepEqual([c.value.transform, c.touring], [start, false]);
  // Any move or choice of the reader's: the view is theirs, and stays.
  for (const take of [() => c.dispatch({ type: 'pan', x: 5, y: 0 }), () => c.dispatch({ type: 'zoom', factor: 1.1 }), () => c.dispatch({ type: 'select', id: 'B' }), () => c.releaseTour()]) {
    c.beginTour(); c.steer({ ...there }); take();
    const theirs = c.value.transform;
    assert.equal(c.steer(start), false); c.endTour();
    assert.deepEqual(c.value.transform, theirs);
  }
});

test('after a replay a plan that was framed is framed again, also in a canvas that changed meanwhile', () => {
  const { c, input } = setup(1600), whole = c.value.transform;
  c.beginTour(); c.steer({ ...whole, x: whole.x - 300 });
  c.reconcile({ ...input, viewport: { ...input.viewport, width: 1200 } });
  c.endTour();
  const after = c.value.transform;
  c.dispatch({ type: 'current' });
  assert.deepEqual(after, c.value.transform);
});

test('details that come and go under the canvas move no card, unless the selected one would be hidden', () => {
  const { c, input } = setup(1600), start = c.value.transform, low = { ...input.viewport, height: 300 };
  c.dispatch({ type: 'select', id: 'A' });
  c.resize(low, true);
  const slot = input.layout.positions.get('A')!, y = start.y + slot.y * start.zoom;
  if (y >= 8 && y + metrics.height * start.zoom <= 292) assert.deepEqual(c.value.transform, start);
  assert.equal(c.value.transform.zoom, start.zoom);
  c.dispatch({ type: 'clear' }); c.resize(input.viewport, true);
  assert.equal(c.value.transform.zoom, start.zoom);
  // A canvas that changes for another reason is framed again, as before.
  c.resize({ ...input.viewport, height: 200 });
  const after = c.value.transform; c.dispatch({ type: 'current' });
  assert.deepEqual(after, c.value.transform);
});
