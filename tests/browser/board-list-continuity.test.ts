import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { FakeElement } from './fake-page.ts';
import { loadSurface, surfacePage, viewContext } from './guest.ts';

// The board's row cache, its paint hook and the pinned SDK's own list and keyboard handler.

test('board selections reveal the settled narrow detail once, without taking back scroll', () => {
  // The board's own paint hook; the viewport and the detail read are scripted.
  const page = surfacePage(), { document: doc, root } = page;
  const paints: string[] = [];
  const revealedPlans: string[] = [];
  const scroller = doc.scrollingElement;
  let plan = { key: 'source/plan' };
  let loadState = 'loading';
  const detail = page.el('div'), map = page.el('div'), reader = [page.el('button'), page.el('button')];
  detail.dataset.testid = 'plan-detail'; map.dataset.testid = 'map-state';
  detail.append(map); root.append(detail, ...reader);
  detail.scrollIntoView = () => { paints.push(loadState); revealedPlans.push(plan.key); };
  const vc = viewContext({ ui: { selected: plan.key, reveal: 1, tab: 'progress' }, read: {}, detail: () => ({ state: loadState }) });
  const wide = (matches: boolean) => page.window.setMedia('(min-width: 820px)', matches);
  const mapState = (state: string) => { map.dataset.state = state; };
  /** The reader's focus goes to the other control; a repaint may do the same for a control it rebuilt. */
  const moveFocus = () => { const old = doc.activeElement; reader.find(n => n !== old)!.focus(); return old; };
  const { hooks, internals } = loadSurface('page', { page, state: { selectedPlan: () => plan, currentTask() {}, ownerOf: () => 'store' } });
  internals.viewChoice.identify('reading'); internals.viewChoice.choose('reading', 'list'); // The view is settled.
  const paint = (state: string, previousFocus = doc.activeElement) => {
    loadState = state;
    hooks.afterPaint(root, vc, scroller.scrollTop, previousFocus);
  };
  const select = (key: string, tab = 'progress') => {
    plan = { key }; vc.ui.selected = key; vc.ui.tab = tab; vc.ui.reveal++;
  };

  paint('loading');
  assert.deepEqual(paints, [], 'the first (loading) paint does not consume the reveal');
  paint('ready');
  paint('ready');
  assert.deepEqual(paints, ['ready'], 'cold selection reveals once');

  vc.ui.reveal++;
  paint('ready');
  paint('ready');
  assert.deepEqual(paints, ['ready', 'ready'], 'warm selection reveals once');

  vc.ui.reveal++;
  paint('loading');
  scroller.scrollTop = 60;
  paint('ready');
  paint('ready');
  assert.equal(paints.length, 2, 'manual page scroll wins while the detail is loading');

  wide(true);
  vc.ui.reveal++;
  paint('loading');
  paint('ready');
  wide(false);
  paint('ready');
  assert.equal(paints.length, 2, 'a side-by-side selection never requests a stacked-layout scroll');

  select('source/map-plan', 'map');
  mapState('loading');
  paint('ready');
  assert.equal(paints.length, 2, 'a ready plan is not yet revealable while the Map has no picture');
  mapState('ready');
  // The old and newly restored nodes represent the same focused control across the ready paint.
  paint('ready', moveFocus());
  paint('ready');
  assert.equal(paints.length, 3, 'the Map reveals once when its graph loads');

  select('source/focus-plan');
  paint('loading');
  // A background repaint replaces the focused node, but keeps the same logical focus.
  paint('loading', moveFocus());
  moveFocus(); // the reader moves to a different control before the ready paint
  paint('ready');
  paint('ready');
  assert.equal(paints.length, 3, 'focus moved during the wait, so there is no late jump');

  select('source/superseded');
  paint('loading');
  select('source/replacement');
  paint('loading');
  paint('ready');
  paint('ready');
  assert.deepEqual(revealedPlans.slice(3), ['source/replacement'], 'only the replacement selection is revealed');

  select('source/failed', 'map');
  mapState('loading');
  paint('ready');
  mapState('error');
  paint('ready');
  paint('ready');
  assert.deepEqual(revealedPlans.slice(4), ['source/failed'], 'a map error settles the reveal exactly once');
  select('source/detail-error');
  paint('loading');
  paint('error');
  paint('ready');
  assert.equal(paints.at(-1), 'error', 'a detail error settles the reveal; recovery does not replay it');

  select('source/search-hit');
  internals.pendingTask = { key: plan.key, origin: 'search' };
  paint('loading');
  paint('ready');
  internals.pendingTask = null;
  paint('ready');
  assert.equal(revealedPlans.includes(plan.key), false, 'a search task hit leaves the scroll to the canonical task reveal');
});

test('recent-first reorder retains the selected board option, updates decoration, and drives SDK keys in the new order', () => {
  const page = surfacePage(), { root: mount } = page;
  const { env } = viewContext({ env: { now: Date.parse('2026-01-01T00:00:00Z'), boundSource: 'alpha' } });
  const p = { key: 'alpha/P', id: 'P', sourceId: 'alpha', title: 'Sample plan', directory: '/fixture',
    ownerSessionId: 'S', lifecycle: 'active', revision: 1, reportedAt: '2026-01-01T00:00:00.000Z',
    counts: { done: 1, total: 5, remaining: 4, skipped: 0 }, working: ['B'] };
  const other = { ...p, key: 'beta/P', sourceId: 'beta', title: 'Other plan' };
  let mounted = 0, quietTimes = 0;
  let options: { meta?: string }[] = [];
  const createElement = page.document.createElement.bind(page.document);
  page.document.createElement = tag => { if (tag === 'time') quietTimes++; return createElement(tag); };
  const { hooks, internals } = loadSurface('page', { page, state: { board: { key: 'reading' }, frame: viewContext({ env }) }, stubs: {
    '@openchamber/sdk/ui': real => ({ mountList(holder: FakeElement, props: { items: typeof options }) { mounted++; options = props.items; return real.mountList(holder, props); } }),
  } });
  const paint = (plans: typeof p[], selectedPlan: typeof p | null) => {
    internals.rowPlans = new Map(plans.map(p => [p.key, p]));
    const root = page.el('main'), nav = page.el('nav', 'ap-plan-list');
    nav.dataset.boardReading = 'reading'; nav.dataset.retainKey = 'plan-list';
    nav.append(internals.planRows(plans, selectedPlan, env, () => {}, 'Plans in Alpha', 'project-alpha-current'));
    root.append(nav);
    return root;
  };
  const before = paint([other, p], p);
  mount.append(before);
  const listbox = before.querySelector('[role="listbox"]')!;
  const [otherOption, option] = before.querySelectorAll('[role="option"]');
  const moves: FakeElement[] = [], moveBefore = listbox.moveBefore.bind(listbox);
  listbox.moveBefore = (n, next) => { moves.push(n as FakeElement); moveBefore(n, next); };
  const name = (node: FakeElement): string => node.getAttribute('aria-hidden') === 'true' ? '' : node.getAttribute('aria-label') ?? (node.children.length ? node.children.map(name).filter(Boolean).join(' ') : node.textContent);
  const priorName = name(option!);
  const reconcile = (next: FakeElement): FakeElement => {
    mount.append(next);
    const settled = hooks.reconcilePaint(before, next);
    next.remove();
    return settled;
  };
  const revised = { ...p, revision: 2, working: ['B', 'C'] };
  const settled = reconcile(paint([revised, other], revised));
  assert.equal(settled.querySelector('[role="listbox"]'), listbox);
  assert.equal(settled.querySelector('[role="option"]'), option, 'the selected option remains connected');
  assert.equal(listbox.isConnected && option.isConnected, true);
  assert.deepEqual(listbox.querySelectorAll('[role="option"]'), [option, otherOption], 'recency still determines row order');
  assert.equal(option.getAttribute('aria-selected'), 'true');
  assert.equal(option.getAttribute('aria-current'), null);
  assert.equal(listbox.getAttribute('aria-activedescendant'), option.id);
  assert.equal(name(option!), priorName);
  assert.equal(option.dataset.revision, '2');
  assert.deepEqual(option.querySelector('.ap-mini-bar')?.children.map(n => n.dataset.k), ['done', 'working', 'working', 'pending', 'pending'], 'a block per task, two of five in progress');
  assert.equal(mounted, 1, 'refresh does not mount a competing selected option even temporarily');
  assert.deepEqual(moves, [otherOption], 'reordering only moves the other option, not the selected row');

  listbox.fire('keydown', { key: 'ArrowDown' });
  assert.equal(listbox.getAttribute('aria-activedescendant'), otherOption.id, 'the existing SDK keyboard closure follows the new order');
  listbox.fire('keydown', { key: 'ArrowUp' });
  assert.equal(listbox.getAttribute('aria-activedescendant'), option.id);

  const advanced = { ...revised, revision: 3, counts: { ...p.counts, done: 2, total: 6 }, working: [], directory: '/next', ownerSessionId: 'M' };
  const afterCounts = reconcile(paint([advanced, other], advanced));
  assert.equal(afterCounts.querySelector('[role="listbox"]'), listbox);
  assert.equal(afterCounts.querySelector('[role="option"]'), option);
  assert.equal(option.getAttribute('aria-selected'), 'true');
  assert.equal(option.querySelector('.oc-sdk-row-meta')?.textContent, '2/6');
  assert.equal(options[0]!.meta, '2/6');
  assert.match(name(option!), /Active.*next.*Session M/);
  assert.equal(mounted, 1);

  env.now = Date.parse('2026-01-09T00:00:00Z');
  reconcile(paint([advanced, other], advanced));
  const quiet = option.querySelector('[data-testid="quiet-plan-age"]')!;
  assert.equal(quiet.textContent, 'No reports for 8 days');
  assert.equal(quiet.nextSibling, option.querySelector('.ap-mini-bar'), 'quiet age precedes the bar and context');
  const initialTimes = quietTimes;
  reconcile(paint([advanced, other], advanced));
  assert.equal(quietTimes, initialTimes, 'an unchanged quiet age does not rebuild time elements');
  env.now = Date.parse('2026-01-10T00:00:00Z');
  reconcile(paint([advanced, other], advanced));
  assert.equal(option.querySelector('[data-testid="quiet-plan-age"]'), quiet);
  assert.equal(quiet.textContent, 'No reports for 9 days', 'a changed quiet day still updates the spoken text');

  // A task that waits for the person: the row's mark, its block and its badge say so in one colour, also with nothing else in progress.
  const look = () => [option.querySelector('.ap-plan-mark')!.dataset.status, option.querySelector('.ap-plan-mark')!.getAttribute('aria-label'), option.querySelector('.ap-mini-bar')!.children.map(n => n.dataset.k).join(' '), option.querySelector('[data-testid="plan-needs-you-count"]')?.dataset.tone];
  const calm = ['pending', 'Active', 'done done pending pending pending pending', undefined];
  assert.deepEqual(look(), calm);
  const waiting = (needsYou: number, alsoBlocked: number, availability = 'ready') => {
    internals.frame = viewContext({ env, inbox: { model: { availability, counts: { needsYou, alsoBlocked }, needsYou: [], alsoBlocked: [], complete: true }, device: null, storeId: 'store' } } as never);
    internals.rowInbox = new Map([[p.key, { needsYou: [], alsoBlocked: [], hidden: [], counts: { needsYou, alsoBlocked } }]]);
    reconcile(paint([advanced, other], advanced));
  };
  waiting(1, 1);
  assert.deepEqual(look(), ['blocked', 'Waiting for you', 'done done blocked blocked pending pending', 'attention']);
  waiting(0, 1);
  assert.deepEqual(look(), ['pending', 'Active', 'done done blocked pending pending pending', undefined]);
  waiting(1, 1, 'unavailable');
  assert.deepEqual(look(), calm, 'nothing is said by a reading that is not there');

  const renamed = { ...advanced, title: 'Renamed plan' };
  const changed = reconcile(paint([renamed, other], other)).querySelectorAll('[role="option"]');
  assert.match(name(changed[0]), /Renamed plan/);
  assert.equal(changed[0].getAttribute('aria-selected'), 'false');
  assert.equal(changed[1].getAttribute('aria-selected'), 'true', 'a real selection change still takes effect');
});
