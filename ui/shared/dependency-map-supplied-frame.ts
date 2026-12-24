// The frame of a map whose states are supplied (an OpenSpec change, a Beads epic): its layout, controller and view, and the
// measured canvas.
import type { PlanGraphItem } from '../../shared/progress.ts';
import type { ViewContext } from './view-context.ts';
import { el, testid } from './components.ts';
import { BASE_WIDTH, COMPACT_CARD, FULL_CARD, MapArrangement } from './dependency-map-arrange.ts';
import { mapCoarsePointer, mapFraming, mapRoom, OUTLINE_FIRST, type MapInteractionBinding, type MapMeasure } from './dependency-map-canvas.ts';
import { CARD_METRICS } from './dependency-map-drawing.ts';
import { DependencyMapInteraction, mapAnnouncementText, type MapInteractionCommand } from './dependency-map-interaction.ts';
import { DependencyMapLayout, type MapLayout } from './dependency-map-layout.ts';
import { firstSight } from './dependency-map-sight.ts';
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

/** A supplied card says its state in one short line, so it is lower than a plan's and stands nearer to the next. */
export const SUPPLIED_CARDS = { full: { ...FULL_CARD, height: 76, step: { across: 52, down: 40 }, side: { across: 18, down: 18 } }, compact: { ...COMPACT_CARD, height: 60 }, wide: { ...COMPACT_CARD, width: 148, height: 60 } };

/**
 * One frame per map and surface, outside the replaced root, like a plan's. It keeps the layout, the pan, zoom and selection
 * of one map while its owner repaints, and measures the attached canvas. Each paint returns a fresh host the owner mounts; a
 * selection repaints that host in place.
 */
export function createSuppliedMapFrame(hostId: string): SuppliedMapRenderer {
  const view = createDependencyMapView(), geometry = new DependencyMapLayout(), arrangement = new MapArrangement(true);
  let model: SuppliedMapModel | null = null, base: MapLayout | null = null, layout: MapLayout | null = null, layoutKey = '';
  let host: HTMLElement | null = null, painted: SuppliedMapInput | null = null, painting = false;
  /** The owner's selection: as last painted, or as the reader changed it here since. The owner need not paint for that. */
  let wanted: string | null = null;
  const UNMEASURED: MapMeasure = { width: 0, height: 0, room: 0 };
  let canvas = UNMEASURED, measured: HTMLElement | null = null, measurement = 0;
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
    if (command.type === 'selection' && !painting && host?.isConnected && painted) repaint(host, painted, true);
  });
  // A repaint in place replaces what has focus: focus its replacement, as the app does after its own repaints. A selection keeps the cards.
  const repaint = (node: HTMLElement, input: SuppliedMapInput, selection = false) => {
    const active = document.activeElement instanceof HTMLElement && node.contains(document.activeElement) ? document.activeElement : null;
    // A kit button has its test id on the element around it.
    const task = active?.dataset.task, named = active?.closest<HTMLElement>('[data-testid]'), id = named?.dataset.testid;
    if (selection) measured = null; // the row under the canvas is a new one
    if (!selection || !view.reselect()) view.renderSupplied(node, input);
    if (!active || document.activeElement === active) return;
    // The owner's own nodes (its strip, its view switch) are the same ones, moved into this paint.
    if (active.isConnected) { active.focus({ preventScroll: true }); return; }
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
  /** The owner's selection wins over the one held here (it may have changed in another view); adopting it is not a move of the reader's. */
  let adopting = false;
  const adopt = () => {
    if (!model?.selection || wanted === interaction.value.selected) return;
    adopting = true;
    try { interaction.dispatch(wanted !== null && layout?.positions.has(wanted) ? { type: 'select', id: wanted } : { type: 'clear' }); } finally { adopting = false; }
  };
  const reconcile = () => {
    if (!model || !layout || canvas.width <= 0 || canvas.height <= 0) return;
    const touch = coarse();
    // The first paint of a map frames current work; a selection made elsewhere is adopted once that is done.
    if (interaction.value.initialFramingDone) adopt();
    painting = true;
    try {
      interaction.reconcile({
        identity: model.key, layout,
        items: model.cards.map((card): ItemView => ({ id: card.id, title: card.name, kind: 'task', status: STATUS[card.mark], dependencies: card.requires })),
        // Focus current work frames what can be worked on now, with its neighbours.
        working: model.current, ready: model.current, current: true, seen: arrangement.seen, guidance: true, status: 'all',
        viewport: { width: canvas.width, height: canvas.height },
        ...mapFraming(layout, canvas.width, touch, true),
      });
    } finally { painting = false; }
    adopt();
  };
  const measure = () => {
    const now = measured?.isConnected ? view.measure() : null;
    if (!now || now.width === canvas.width && now.height === canvas.height && now.room === canvas.room) return;
    const taller = now.width === canvas.width, held = taller && (now.taken ?? 0) !== (canvas.taken ?? 0), was = layout;
    canvas = now;
    if (model) layoutFor(model);
    // A canvas that only grew or shrank below keeps its cards, as a plan's map does.
    if (taller && was && layout === was && interaction.resize(now, held)) { view.command({ type: 'viewport', transform: interaction.value.transform }); return; }
    reconcile();
    if (host?.isConnected && painted && model) repaint(host, painted = { ...painted, layout: layout!, outline: false });
  };
  const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(() => {
    if (!measurement) measurement = requestAnimationFrame(() => { measurement = 0; measure(); });
  }) : null;
  const sight = firstSight(() => {
    measure();
    const seen = arrangement.see();
    if (seen) interaction.settle();
    return seen;
  });
  const onCanvas = (viewport: HTMLElement) => {
    // A selection brings its own row under the same canvas.
    if (measured === viewport) { const under = viewport.closest('.ap-map')?.querySelector('.ap-map-under'); if (under) observer?.observe(under); else measure(); return; }
    observer?.disconnect();
    measured = viewport;
    for (const node of [viewport, ...viewport.closest('.ap-map')?.querySelectorAll('.ap-map-room,.ap-map-under') ?? []]) observer?.observe(node);
    sight.watch(viewport);
    measure();
  };
  /** The layout of a model's cards in this canvas. Null when it cannot be laid out. */
  const layoutFor = (next: SuppliedMapModel) => {
    const key = JSON.stringify(next.cards.map(card => [card.id, card.requires]));
    if (key !== layoutKey || !base) {
      const items = next.cards.map(card => ({ id: card.id, kind: 'task' as const, status: STATUS[card.mark], parentId: null, dependencies: card.requires }));
      try { base = geometry.compute(items, CARD_METRICS, BASE_WIDTH, suppliedGraphItems); layoutKey = key; } catch { base = null; layoutKey = ''; }
    }
    return layout = base && arrangement.arrange(base, { ...mapRoom(canvas, coarse(), true), cards: SUPPLIED_CARDS });
  };
  // A card focused when the reading was asked for again: it gets focus back once the reply is drawn, unless focus moved on.
  let refocus: string | null = null;
  const detach = () => { observer?.disconnect(); sight.pause(); measured = null; host = null; painted = null; };
  const forget = () => {
    view.clearAnnouncements(); view.clearHelp(); geometry.clear(); arrangement.clear(); interaction.reset();
    model = null; base = layout = null; layoutKey = ''; canvas = UNMEASURED; refocus = null;
    detach(); sight.forget();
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
      painted = { model: next, layout: layout!, interaction: binding, language: next.language, frame: next.frame, coarse: coarse(), outline: !!observer && !(canvas.width > 0) && next.cards.length > OUTLINE_FIRST, onCanvas };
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
    open: id => !!model?.selection && !!layout?.positions.has(id) && binding.dispatch({ type: 'relation', id }),
    close: () => interaction.value.selected !== null && binding.dispatch({ type: 'clear' }),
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
