// The frame of a map whose states are supplied (an OpenSpec change, a Beads epic): its layout, controller and view, and the
// measured canvas.
import type { PlanGraphItem } from '../../shared/progress.ts';
import type { ViewContext } from './view-context.ts';
import { el, testid } from './components.ts';
import { mapCoarsePointer, mapFitLimit, mapFrameInset, type MapInteractionBinding } from './dependency-map-canvas.ts';
import { CARD_METRICS, PAD } from './dependency-map-drawing.ts';
import { DependencyMapInteraction, MAP_PANEL, MAP_TOUCH, mapAnnouncementText, mapPanelWidth, type MapInteractionCommand } from './dependency-map-interaction.ts';
import { DependencyMapLayout, type MapLayout } from './dependency-map-layout.ts';
import type { SuppliedMapCard, SuppliedMapInput, SuppliedMapModel, SuppliedMapRenderer } from './dependency-map-supplied.ts';
import { createDependencyMapView } from './dependency-map-view.ts';
import type { ItemView } from './model.ts';

/** The controller's own status word for a mark. It frames and moves; it never decides what a card says. */
const STATUS: Record<SuppliedMapCard['mark'], ItemView['status']> = { done: 'done', skipped: 'skipped', working: 'working', blocked: 'blocked', ready: 'pending', waiting: 'pending', 'waiting-skipped': 'pending', pending: 'pending', unknown: 'pending' };

/**
 * The supplied graph for the layout. A plan's per-task prerequisite limit is for agent-written plans and does not apply: an
 * artifact or an issue may have any number of prerequisites, and every one stays an arrow. The size is bounded by the reply
 * budget the service assembles within, so nothing here can refuse a graph for its size. Unknown prerequisites are refused
 * (the cards only name cards of the same map); cycles are refused by the layout.
 */
export function suppliedGraphItems(input: readonly PlanGraphItem[]): PlanGraphItem[] {
  const ids = new Set(input.map(item => item.id));
  if (ids.size !== input.length || input.some(item => item.kind !== 'task' || item.parentId !== null || item.dependencies.some(id => !ids.has(id))))
    throw Error('Invalid map topology');
  return input.map(item => ({ ...item, dependencies: [...new Set(item.dependencies)] }));
}

/** Cards without an arrow take rows of their own below the linked ones, on the same grid, as many to a row as there is room for. */
export function packBelow(linked: MapLayout, unlinked: readonly string[], width: number): MapLayout {
  if (!unlinked.length) return linked;
  const m = linked.metrics, slots = [...linked.positions.values()];
  const columns = Math.max(Math.floor((Math.max(width, linked.width) + m.columnGap) / (m.width + m.columnGap)), 1), first = Math.max(...slots.map(slot => slot.row)) + 1;
  const positions = new Map(linked.positions);
  unlinked.forEach((id, n) => {
    const column = n % columns, row = first + Math.floor(n / columns);
    positions.set(id, { column, row, x: column * (m.width + m.columnGap), y: row * (m.height + m.rowGap) });
  });
  const all = [...positions.values()];
  return { ...linked, key: JSON.stringify([linked.key, unlinked, columns]), order: [...linked.order, ...unlinked], positions, width: Math.max(...all.map(slot => slot.x)) + m.width, height: Math.max(...all.map(slot => slot.y)) + m.height };
}

/**
 * One frame per map and surface, outside the replaced root, like a plan's. It keeps the layout, the pan, zoom and selection
 * of one map while its owner repaints, and measures the attached canvas. Each paint returns a fresh host the owner mounts; a
 * selection repaints that host in place.
 */
export function createSuppliedMapFrame(hostId: string): SuppliedMapRenderer {
  const view = createDependencyMapView(), geometry = new DependencyMapLayout();
  let model: SuppliedMapModel | null = null, layout: MapLayout | null = null, layoutKey = '';
  let host: HTMLElement | null = null, painted: SuppliedMapInput | null = null, painting = false;
  /** The owner's selection: as last painted, or as the reader changed it here since. The owner need not paint for that. */
  let wanted: string | null = null;
  let canvas = { width: 0, height: 0 }, measured: HTMLElement | null = null, measurement = 0;
  const end = () => model?.language === 'zh-CN' ? '。' : '.';
  // The controller's own sentences speak of tasks and filters; this map says what happened in its owner's words.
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
    if (adopting && command.type !== 'viewport') return;
    if (command.type === 'announce') { view.command({ ...command, text: spoken(command) }); return; }
    view.command(command);
    if (command.type === 'selection' && model?.selection) { wanted = command.id; model.selection.changed(command.id); }
    if (command.type === 'selection' && !painting && host?.isConnected && painted) repaint(host, painted);
  });
  // A repaint in place replaces the focused card (or tool): focus its replacement, as the app does after its own repaints.
  const repaint = (node: HTMLElement, input: SuppliedMapInput) => {
    const active = document.activeElement instanceof HTMLElement && node.contains(document.activeElement) ? document.activeElement : null;
    // A kit button has its test id on the element around it.
    const task = active?.dataset.task, named = active?.closest<HTMLElement>('[data-testid]'), id = named?.dataset.testid;
    view.renderSupplied(node, input);
    const again = task ? node.querySelector<HTMLElement>(`.ap-map-card[data-task="${CSS.escape(task)}"]`) : id && (named === active || active?.localName === 'button') ? node.querySelector<HTMLElement>(`[data-testid="${CSS.escape(id)}"]${named === active ? '' : ' button'}`) : null;
    again?.focus({ preventScroll: true });
  };
  // Inert while this map is not on screen (another view, a plan's map): the view's document listeners
  // must not drive it from another canvas.
  const shown = () => !!host?.isConnected;
  const binding: MapInteractionBinding = {
    state: () => interaction.value,
    dispatch: event => shown() && interaction.dispatch(event),
    focusOwner: owns => interaction.focusOwner(owns && shown()),
  };
  const coarse = () => mapCoarsePointer({ pointer: document.documentElement.dataset.devicePointer } as ViewContext<unknown>['device']);
  // The details lie over a wide board's canvas; the canvas is as wide as its map.
  const panelWidth = () => model?.selection ? mapPanelWidth(model.frame, canvas.width, canvas.width) : 0;
  /** The owner's selection wins over the one held here (it may have changed in another view); adopting it is not a move of the reader's. */
  let adopting = false;
  const adopt = () => {
    if (!model?.selection || wanted === interaction.value.selected) return;
    adopting = true;
    try { interaction.dispatch(wanted !== null && layout?.positions.has(wanted) ? { type: 'select', id: wanted } : { type: 'clear' }); } finally { adopting = false; }
  };
  const reconcile = () => {
    if (!model || !layout || canvas.width <= 0 || canvas.height <= 0) return;
    const touch = coarse(), panel = panelWidth();
    // The first paint of a map frames current work; a selection made elsewhere is adopted once that is done.
    if (interaction.value.initialFramingDone) adopt();
    painting = true;
    try {
      interaction.reconcile({
        identity: model.key, layout,
        items: model.cards.map((card): ItemView => ({ id: card.id, title: card.name, kind: 'task', status: STATUS[card.mark], dependencies: card.requires })),
        // Focus current work frames what can be worked on now, with its neighbours.
        working: model.current, ready: model.current, current: true, guidance: true, status: 'all',
        viewport: { width: canvas.width, height: canvas.height, cover: panel ? panel + MAP_PANEL.margin : 0 },
        framingMax: mapFitLimit(model.frame, layout, touch), framingInset: mapFrameInset(model.frame, touch),
        ...(touch ? { readable: MAP_TOUCH.readable } : {}),
      });
    } finally { painting = false; }
    adopt();
  };
  const measure = () => {
    if (!measured?.isConnected) return;
    const width = measured.clientWidth, height = measured.clientHeight;
    if (width === canvas.width && height === canvas.height) return;
    canvas = { width, height };
    if (layout && (layout.edges.length === 0 || model?.packUnlinked)) layoutFor(model!);
    reconcile();
    if (host?.isConnected && painted && model) repaint(host, painted = { ...painted, layout: layout!, panel: panelWidth() });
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
  const layoutFor = (next: SuppliedMapModel) => {
    const items = next.cards.map(card => ({ id: card.id, kind: 'task' as const, status: STATUS[card.mark], parentId: null, dependencies: card.requires }));
    const width = Math.max(canvas.width - PAD * 2, CARD_METRICS.width);
    const linked = new Set(items.flatMap(i => i.dependencies.length ? [i.id, ...i.dependencies] : []));
    const apart = !!next.packUnlinked && linked.size > 0 && linked.size < items.length;
    const key = JSON.stringify([items.map(i => [i.id, i.dependencies]), linked.size && !apart ? 0 : width]);
    if (key === layoutKey && layout) return layout;
    try {
      layout = geometry.compute(apart ? items.filter(i => linked.has(i.id)) : items, CARD_METRICS, width, suppliedGraphItems);
      if (apart) layout = packBelow(layout, items.filter(i => !linked.has(i.id)).map(i => i.id), width);
      layoutKey = key;
    } catch { layout = null; layoutKey = ''; }
    return layout;
  };
  // A card focused when the reading was asked for again: it gets focus back once the reply is drawn, unless focus moved on.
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
      model = next; wanted = next.selection?.id ?? null;
      interaction.identify(next.key);
      if (!interaction.value.active) interaction.enter(false);
      if (!layoutFor(next)) return null;
      reconcile();
      const node = host = testid(el('div', 'ap-map-host'), hostId);
      painted = { model: next, layout: layout!, interaction: binding, language: next.language, frame: next.frame, coarse: coarse(), panel: panelWidth(), onCanvas };
      view.renderSupplied(node, painted);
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
