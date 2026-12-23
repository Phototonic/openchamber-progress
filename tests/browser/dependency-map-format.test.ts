import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as model from '../../ui/shared/model.ts';
import * as interaction from '../../ui/shared/dependency-map-interaction.ts';
import { DependencyMapLayout } from '../../ui/shared/dependency-map-layout.ts';
import { deriveDependencies } from '../../ui/shared/dependency-derivation.ts';
import { graphItems } from '../../shared/plan-graph.ts';
import type { FakeElement } from './fake-page.ts';
import { surfacePage } from './guest.ts';
import { loadUi } from './ui-modules.ts';

// The map's renderer: attribute writes and node reuse, not browser focus or accessibility events.
function harness() {
  const page = surfacePage(), { exports, internals } = loadUi('ui/shared/dependency-map-view.ts', { page });
  let told = 0;
  const said = () => page.spoken('[data-testid="map-announcer"]').slice(told);
  return { exports, internals, page, document: page.document, host: page.root,
    /** What the map said since the last `hush`. */
    /** The frame's paint: the next root joins the page, keeps the focused card, and the old one leaves. */
    replace(before: FakeElement, next: FakeElement) { page.root.append(next); internals.preserveMapFocus(before, next); before.remove(); },
    said, hush: () => { told += said().length; }, flushSpeech: () => page.advance(1000) };
}

const bindingOf = (c: interaction.DependencyMapInteraction) => ({ state: () => c.value, dispatch: (e: interaction.MapInteractionEvent) => c.dispatch(e), focusOwner: (owns: boolean) => c.focusOwner(owns) });

for (const language of ['ru', 'en'] as const)
  for (const [n, kind, ru, en] of [[1000, 'task', 'задач', 'tasks'], [11000, 'arrow', 'стрелок', 'arrows']] as const)
    test(`${language}: actual map count formats ${n} ${kind} without changing English`, () => {
      const { internals } = harness();
      const number = language === 'ru' ? new Intl.NumberFormat('ru').format(n) : String(n);
      assert.equal(internals.mapCount(n, kind, language), `${number} ${language === 'ru' ? ru : en}`);
    });

for (const language of ['ru', 'en'] as const) for (const status of ['working', 'pending', 'blocked'] as const)
  test(`${language}: map region localizes 1000 without a redundant visible stat row; revision stays raw`, () => {
    const { exports, host } = harness();
    const items = Array.from({ length: 1000 }, (_, n) => ({ id: `task-${n}`, title: `Task ${n}`, kind: 'task', status, dependencies: [] }));
    const tasks = new Map(items.map(item => [item.id, { group: status === 'pending' ? 'ready' : status, unlocksNext: [] }]));
    const plan = { key: 'plan', title: 'Recorded title', lifecycle: 'active', counts: { total: 1000, [status]: 1000 } };
    exports.createDependencyMapView().render(host, {
      language, state: 'ready', current: true, frame: 'board', layout: null, facts: { tasks },
      picture: { detail: { plan, detail: { items } }, graph: { revision: 11000 } },
      status: 'all', group: null, selected: null,
    });
    assert.equal(host.hook('map-summary'), null);
    const region = host.hook('map-region');
    assert.ok(region);
    assert.ok(region.getAttribute('aria-label')!.includes(language === 'ru' ? '1\u00a0000' : '1000'));
    assert.equal(region.dataset.revision, '11000');
    const hidden = host.hook('map-hidden');
    assert.ok(hidden);
    assert.equal(hidden.textContent, language === 'ru' ? 'Показаны все: 1\u00a0000 задач.' : 'Showing all 1000 tasks.');
  });

for (const release of ['blur', 'select', 'inactive'] as const)
test(`a focused plan card keeps its name and node through a quiet revision; description released by ${release}`, () => {
  const { exports, page, host, replace, document, said, hush, flushSpeech } = harness();
  const view = exports.createDependencyMapView();
  const c = new interaction.DependencyMapInteraction(command => view.command(command));
  const items: model.ItemView[] = [
    { id: 'B', title: 'Write release notes', kind: 'task', status: 'working', dependencies: [] },
    { id: 'C', title: 'Check screenshots', kind: 'task', status: 'pending', dependencies: [] },
    { id: 'D', title: 'Publish release notes', kind: 'task', status: 'pending', dependencies: ['B'] },
    { id: 'E', title: 'Publish screenshots', kind: 'task', status: 'pending', dependencies: ['B', 'C'] },
  ];
  const layout = new DependencyMapLayout().compute(graphItems(items), { width: 220, height: 100, columnGap: 70, rowGap: 25 }, 600);
  const identity = 'same-reading';
  const reconcile = (items: model.ItemView[], current: boolean) => c.reconcile({
    identity, items, layout, current, guidance: current, working: [], ready: [], viewport: { width: 600, height: 400 }, status: 'all',
  });
  c.identify(identity); c.enter(false); reconcile(items, true);
  function paint(items: model.ItemView[], revision: number, current: boolean) {
    const root = page.el('main'), facts = deriveDependencies(graphItems(items));
    assert.equal(facts.state, 'valid');
    view.render(root, {
      state: current ? 'ready' : 'updating', current, frame: 'board', layout, facts, interaction: bindingOf(c),
      picture: { detail: { plan: { key: 'plan', title: 'Release', lifecycle: 'active' }, detail: { items } }, graph: { revision } },
      status: 'all', group: null, selected: c.value.selected,
    });
    return root;
  }
  const old = paint(items, 1, true);
  const focused = old.querySelector('[data-testid="map-card-B"]')!;
  host.append(old); focused.focus();
  c.focusOwner(true); c.dispatch({ type: 'canvas-focus', id: 'B' });
  c.dispatch({ type: 'select', id: 'B' });
  let before = paint(items, 1, true);
  replace(old, before);
  flushSpeech();
  assert.match(said().at(-1) ?? '', /^Write release notes\..*Unlocks 1 task\./, 'selection without a focus move includes unlocks');
  hush();
  const name = focused.getAttribute('aria-label');
  assert.match(name ?? '', /Write release notes\. In progress\./);
  assert.equal(focused.getAttribute('aria-description'), 'Unlocks 1 task.');
  const unlockRow = (root: FakeElement) => root.querySelector('[data-testid="map-dependents"] li[data-unlocks]');
  const row = unlockRow(before);
  assert.ok(row, 'the unlocked dependent is marked on its own row');
  assert.ok(row.descendants().some(n => n.childNodes.some(text => /, Ready after this$/.test(text.textContent ?? ''))), 'its words say it is ready after this task');
  const revised = items.map(item => item.id === 'C' ? { ...item, status: 'working' as const } : item);
  for (const [rows, revision, current] of [[items, 1, false], [revised, 2, true], [revised, 2, true]] as const) {
    reconcile(rows, current);
    const next = paint(rows, revision, current);
    replace(before, next);
    assert.equal(next.querySelector('[data-testid="map-card-B"]'), focused);
    assert.equal(document.activeElement, focused);
    assert.equal(focused.getAttribute('aria-label'), name, 'the name must not flicker even on the Updating paint');
    assert.equal(focused.getAttribute('aria-description'), null, 'remove stale guidance and defer its return while focus stays put');
    assert.equal(!!unlockRow(next), current, 'the inspector must not show stale unlocks');
    flushSpeech();
    assert.deepEqual(said(), []);
    before = next;
  }
  const changed = revised.map(item => item.id === 'C' ? { ...item, status: 'done' as const } : item);
  reconcile(changed, true);
  if (release === 'inactive') document.frameFocused = false;
  const current = paint(changed, 3, true);
  replace(before, current);
  if (release !== 'inactive') assert.equal(focused.getAttribute('aria-description'), null);
  if (release === 'blur') focused.blur();
  if (release === 'select') {
    c.dispatch({ type: 'select', id: 'C' });
    assert.equal(focused.getAttribute('aria-description'), null, 'selecting another card must not restore the description while the old card is focused');
    flushSpeech();
    hush();
    c.dispatch({ type: 'select', id: 'B' });
    flushSpeech();
    assert.equal(said().length, 1);
    assert.equal(said()[0]!.match(/Unlocks 2 tasks\./g)?.length, 1, 'an explicit selection includes the latest unlock count exactly once');
  }
  assert.equal(focused.getAttribute('aria-description'), 'Unlocks 2 tasks.', 'release applies the latest count, not the first deferred count');
  assert.equal(current.querySelector('[data-testid="map-card-C"]')?.getAttribute('aria-description'), null, 'the description belongs to B only');
});

for (const [status, word, staleWord] of [['pending', 'Ready', 'Not started'], ['blocked', 'Needs you', 'Blocked']] as const)
test(`an Updating paint does not rename the focused ${word} card`, () => {
  const { exports, page, host, replace, document } = harness();
  const view = exports.createDependencyMapView();
  const c = new interaction.DependencyMapInteraction(() => {});
  const item: model.ItemView = {
    id: 'A', title: 'Review the release', kind: 'task', status, dependencies: [],
    reportedBlocker: { state: 'reported', category: 'decision', reporterSessionId: 'main', attributedSessionId: 'main',
      reason: null, nextAction: null, mode: 'direct', reportedRevision: 1, reportedAt: '2026-01-01T00:00:00Z' },
  };
  const plan = { key: 'plan', title: 'Release', lifecycle: 'active', sourceId: 'alpha', ownerSessionId: 'main', mainSessionKind: 'top-level' };
  const layout = new DependencyMapLayout().compute(graphItems([item]), { width: 220, height: 100, columnGap: 70, rowGap: 25 }, 600);
  c.identify('reading');
  function paint(current: boolean, row = item) {
    const root = page.el('main');
    view.render(root, {
      state: current ? 'ready' : 'updating', current, frame: 'board', layout, facts: deriveDependencies(graphItems([row])), interaction: bindingOf(c),
      picture: { detail: { plan, detail: { items: [row] }, snapshot: { identity: { binding: { sourceId: 'alpha', verified: true } } } }, graph: { revision: 1 } },
      status: 'all', group: null, selected: null,
    });
    return root;
  }
  const hook = '[data-testid="map-card-A"]';
  const before = paint(true), card = before.querySelector(hook)!;
  host.append(before);
  const name = card.getAttribute('aria-label')!;
  assert.ok(name.includes(`. ${word}.`), name);
  card.focus();
  const updating = paint(false);
  assert.ok(updating.querySelector(hook)?.getAttribute('aria-label')?.includes(`. ${staleWord}.`));
  replace(before, updating);
  assert.equal(updating.querySelector(hook), card);
  assert.equal(card.getAttribute('aria-label'), name);
  const current = paint(true);
  replace(updating, current);
  card.blur();
  assert.equal(card.getAttribute('aria-label'), name, 'blur cannot restore a retired Updating name after a current paint');
  card.focus();
  const secondUpdate = paint(false);
  replace(current, secondUpdate);
  card.blur();
  assert.ok(card.getAttribute('aria-label')?.includes(`. ${staleWord}.`), 'the named fallback is available once focus leaves');
  card.focus();
  const settled = paint(true, { ...item, status: 'done' });
  replace(secondUpdate, settled);
  assert.ok(card.getAttribute('aria-label')?.includes('. Done.'), 'a real change in a current picture replaces the old name');
});

test('the canvas clears on a background tap\'s click, and a tap whose click lands elsewhere presses nothing', () => {
  const { exports, page, host, document } = harness();
  const view = exports.createDependencyMapView();
  const c = new interaction.DependencyMapInteraction(command => view.command(command));
  const items: model.ItemView[] = [{ id: 'B', title: 'Write release notes', kind: 'task', status: 'working', dependencies: [] }];
  const layout = new DependencyMapLayout().compute(graphItems(items), { width: 220, height: 100, columnGap: 70, rowGap: 25 }, 600);
  c.identify('reading'); c.enter(false);
  c.reconcile({ identity: 'reading', items, layout, working: ['B'], ready: [], viewport: { width: 600, height: 400 }, status: 'all' });
  c.dispatch({ type: 'select', id: 'B' });
  view.render(host, {
    state: 'ready', current: true, frame: 'board', layout, facts: deriveDependencies(graphItems(items)), interaction: bindingOf(c),
    picture: { detail: { plan: { key: 'plan', title: 'Release', lifecycle: 'active' }, detail: { items } }, graph: { revision: 1 } },
    status: 'all', group: null, selected: 'B',
  });
  const canvas = host.hook('map-viewport')!, other = page.el('button');
  let pressed = 0;
  other.addEventListener('click', () => { pressed++; }); document.body.append(other);
  const press = (pointerType: string, pointerId: number, target = canvas) => {
    const at = { pointerId, pointerType, isPrimary: true, button: 0, clientX: 40, clientY: 40 };
    target.fire('pointerdown', at); target.fire('pointerup', at);
  };
  const click = (target: FakeElement, pointerId: number, detail = 1) => target.fire('click', { pointerId, detail });
  for (const [n, kind] of ['touch', 'pen', 'mouse'].entries()) {
    c.dispatch({ type: 'select', id: 'B' });
    press(kind, n + 1);
    assert.equal(c.value.selected, 'B', `${kind}: the release alone changes nothing`);
    click(canvas, n + 1);
    assert.equal(c.value.selected, null, `${kind}: the click clears`);
    // The page moved in between: this click belongs to the map, the next press and its click do not.
    c.dispatch({ type: 'select', id: 'B' });
    press(kind, n + 1);
    const stray = click(other, n + 1);
    assert.deepEqual([pressed, stray.defaultPrevented, c.value.selected], [n * 3, true, 'B']);
    click(other, n + 1);
    press(kind, n + 1); press(kind, n + 1, other);
    click(other, n + 1);
    press(kind, n + 1);
    click(other, 0, 0);
    assert.equal(pressed, n * 3 + 3, `${kind}: later and keyboard clicks still work`);
  }
});
