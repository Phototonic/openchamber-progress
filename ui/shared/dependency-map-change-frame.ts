// The frame of an OpenSpec change's map: its layout, controller and view, and the measured canvas.
import type { PlanGraphItem } from '../../shared/progress.ts';
import type { ViewContext } from './view-context.ts';
import { el, testid } from './components.ts';
import { mapCoarsePointer, mapFitLimit, mapFrameInset, type MapInteractionBinding } from './dependency-map-canvas.ts';
import { CARD_METRICS, PAD } from './dependency-map-drawing.ts';
import { DependencyMapInteraction, MAP_TOUCH, mapAnnouncementText, type MapInteractionCommand } from './dependency-map-interaction.ts';
import { DependencyMapLayout, type MapLayout } from './dependency-map-layout.ts';
import type { ChangeMapViewInput } from './dependency-map-change.ts';
import { createDependencyMapView } from './dependency-map-view.ts';
import type { ItemView } from './model.ts';
import type { ChangeMapModel, ChangeMapRenderer } from './openspec-map-view.ts';

const CHANGE_STATUS = { done: 'done', skipped: 'skipped', working: 'working', ready: 'pending', waiting: 'pending' } as const;

/**
 * A change's artifact graph for the layout. A plan's per-task prerequisite limit is for agent-written plans and does not
 * apply: a schema may give an artifact any number of prerequisites, and every one stays an arrow. The size is bounded by
 * the OpenSpec reply budget the readers assemble within, so nothing here can refuse a graph they return. Unknown
 * prerequisites are refused (the cards only name artifacts of the same change); cycles are refused by the layout.
 */
export function changeGraphItems(input: readonly PlanGraphItem[]): PlanGraphItem[] {
  const ids = new Set(input.map(item => item.id));
  if (ids.size !== input.length || input.some(item => item.kind !== 'task' || item.parentId !== null || item.dependencies.some(id => !ids.has(id))))
    throw Error('Invalid map topology');
  return input.map(item => ({ ...item, dependencies: [...new Set(item.dependencies)] }));
}

/**
 * The change map's frame: one per surface, outside the replaced root, like a plan's. It keeps the layout, the pan, zoom
 * and selection of one change while the slot repaints, and measures the attached canvas. Each paint returns a fresh
 * host the slot mounts; a selection repaints that host in place.
 */
export function createChangeMapFrame(): ChangeMapRenderer {
  const view = createDependencyMapView(), geometry = new DependencyMapLayout();
  let model: ChangeMapModel | null = null, layout: MapLayout | null = null, layoutKey = '';
  let host: HTMLElement | null = null, painted: ChangeMapViewInput | null = null, painting = false;
  let canvas = { width: 0, height: 0 }, measured: HTMLElement | null = null, measurement = 0;
  const end = () => model?.language === 'zh-CN' ? '。' : '.';
  // The controller's own sentences speak of tasks and filters; a change's map says what happened in its own words.
  const spoken = (command: Extract<MapInteractionCommand, { type: 'announce' }>) => {
    const m = command.message, copy = model?.copy;
    if (!m || !copy || !model) return command.text;
    switch (m.kind) {
      case 'selection': return m.title;
      case 'current': return copy.focused;
      case 'fit': case 'filters': return `${copy.fit}${end()}`;
      case 'cleared': return mapAnnouncementText(m, model.language);
      default: return copy.moved;
    }
  };
  const interaction = new DependencyMapInteraction(command => {
    if (command.type === 'announce') { view.command({ ...command, text: spoken(command) }); return; }
    view.command(command);
    if (command.type === 'selection' && !painting && host?.isConnected && painted) repaint(host, painted);
  });
  // A repaint in place replaces the focused card (or tool): focus its replacement, as the app does after its own repaints.
  const repaint = (node: HTMLElement, input: ChangeMapViewInput) => {
    const active = document.activeElement instanceof HTMLElement && node.contains(document.activeElement) ? document.activeElement : null;
    const task = active?.dataset.task, id = active?.dataset.testid;
    view.renderChange(node, input);
    const again = task ? node.querySelector<HTMLElement>(`.ap-map-card[data-task="${CSS.escape(task)}"]`) : id ? node.querySelector<HTMLElement>(`[data-testid="${CSS.escape(id)}"]`) : null;
    again?.focus({ preventScroll: true });
  };
  // Inert while this change's map is not on screen (List, Document, a plan's map): the view's document listeners
  // must not drive it from another canvas.
  const shown = () => !!host?.isConnected;
  const binding: MapInteractionBinding = {
    state: () => interaction.value,
    dispatch: event => shown() && interaction.dispatch(event),
    focusOwner: owns => interaction.focusOwner(owns && shown()),
  };
  const coarse = () => mapCoarsePointer({ pointer: document.documentElement.dataset.devicePointer } as ViewContext<unknown>['device']);
  const reconcile = () => {
    if (!model || !layout || canvas.width <= 0 || canvas.height <= 0) return;
    const touch = coarse();
    painting = true;
    try {
      interaction.reconcile({
        identity: model.key, layout,
        items: model.cards.map((card): ItemView => ({ id: card.id, title: card.name, kind: 'task', status: CHANGE_STATUS[card.mark], dependencies: card.requires })),
        // Focus current work frames what can be worked on now, with its neighbours.
        working: model.current, ready: model.current, current: true, guidance: true, status: 'all',
        viewport: { width: canvas.width, height: canvas.height, cover: 0 },
        framingMax: mapFitLimit(model.frame, layout, touch), framingInset: mapFrameInset(model.frame, touch),
        ...(touch ? { readable: MAP_TOUCH.readable } : {}),
      });
    } finally { painting = false; }
  };
  const measure = () => {
    if (!measured?.isConnected) return;
    const width = measured.clientWidth, height = measured.clientHeight;
    if (width === canvas.width && height === canvas.height) return;
    canvas = { width, height };
    if (layout && layout.edges.length === 0) layoutFor(model!);
    reconcile();
    if (host?.isConnected && painted && model) repaint(host, painted = { ...painted, layout: layout! });
  };
  const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(() => {
    if (!measurement) measurement = requestAnimationFrame(() => { measurement = 0; measure(); });
  }) : null;
  const onCanvas = (viewport: HTMLElement) => {
    if (measured === viewport) return;
    observer?.disconnect();
    measured = viewport;
    observer?.observe(viewport);
    measure();
  };
  /** The layout of a model's cards; a graph without arrows packs to the measured width. Null when it cannot be laid out. */
  const layoutFor = (next: ChangeMapModel) => {
    const items = next.cards.map(card => ({ id: card.id, kind: 'task' as const, status: CHANGE_STATUS[card.mark], parentId: null, dependencies: card.requires }));
    const width = Math.max(canvas.width - PAD * 2, CARD_METRICS.width);
    const key = JSON.stringify([items.map(i => [i.id, i.dependencies]), items.some(i => i.dependencies.length) ? 0 : width]);
    if (key === layoutKey && layout) return layout;
    try { layout = geometry.compute(items, CARD_METRICS, width, changeGraphItems); layoutKey = key; } catch { layout = null; layoutKey = ''; }
    return layout;
  };
  // A card focused when the change was read again: it gets focus back once the reply is drawn, unless focus moved on.
  let refocus: string | null = null;
  const detach = () => { observer?.disconnect(); measured = null; host = null; painted = null; };
  const forget = () => {
    view.clearAnnouncements(); view.clearHelp(); geometry.clear(); interaction.reset();
    model = null; layout = null; layoutKey = ''; canvas = { width: 0, height: 0 }; refocus = null;
    detach();
  };
  return {
    draw(next) {
      if (model?.key !== next.key) forget();
      model = next;
      interaction.identify(next.key);
      if (!interaction.value.active) interaction.enter(false);
      if (!layoutFor(next)) return null;
      reconcile();
      const node = host = testid(el('div', 'ap-openspec-map-host'), 'openspec-map-canvas');
      painted = { model: next, layout: layout!, interaction: binding, language: next.language, frame: next.frame, coarse: coarse(), onCanvas };
      view.renderChange(node, painted);
      if (refocus) {
        const id = refocus; refocus = null;
        // After the owner attached this paint and restored its own focus.
        queueMicrotask(() => queueMicrotask(() => {
          const active = document.activeElement;
          if (host !== node || !node.isConnected || (active && active !== document.body && active.isConnected)) return;
          node.querySelector<HTMLElement>(`.ap-map-card[data-task="${CSS.escape(id)}"]`)?.focus({ preventScroll: true });
        }));
      }
      return node;
    },
    hide() {
      if (!host && !interaction.value.active) return;
      refocus = null;
      view.clearAnnouncements(); view.clearHelp(); view.revokeMotion();
      if (interaction.value.active) interaction.leave();
      detach();
    },
    forget,
    refreshed() {
      const active = document.activeElement;
      refocus = active instanceof HTMLElement && host?.contains(active) ? active.dataset.task ?? null : null;
    },
  };
}
