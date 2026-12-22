// Draws an OpenSpec change's map on the shared canvas: artifact cards, the apply step and their arrows. The words come
// from the Map slot (openspec-map-view.ts).
import { el, testid } from './components.ts';
import type { MapCanvas, MapInteractionBinding } from './dependency-map-canvas.ts';
import { COPY } from './dependency-map-copy.ts';
import { arrowLayer, arrowPaths, mark, PAD, SVG } from './dependency-map-drawing.ts';
import type { MapLayout } from './dependency-map-layout.ts';
import type { InterfaceLanguage } from './i18n.ts';
import type { ChangeMapModel } from './openspec-map-view.ts';

/**
 * One paint of an OpenSpec change's map (`renderChange`): artifact cards and the apply step, already worded by the
 * Map slot, with the frame's layout of them and its interaction. Always interactive; no filters, inspector or
 * follow control.
 */
export interface ChangeMapViewInput {
  model: ChangeMapModel;
  layout: MapLayout;
  interaction: MapInteractionBinding;
  language: InterfaceLanguage;
  frame: 'board' | 'rail';
  coarse: boolean;
  /** The canvas once the owner attached it: the frame measures it. */
  onCanvas: (viewport: HTMLElement) => void;
}

/**
 * A change's map: the same canvas, toolbar, keys, gestures, help and live region as a plan's, drawing artifact cards
 * and the apply step. Cards carry the slot's words as they are; arrows run from every prerequisite, quiet once it is
 * written or skipped and dashed when it was skipped. No filters, inspector, follow control or beads.
 */
export function paintChange(canvas: MapCanvas, host: HTMLElement, changeInput: ChangeMapViewInput) {
  const { uid, useRegion, sizeCanvas, mapToolbar, bindCanvas, mapWorld, bindCard, helpDisclosure, placePaint, whenAttached, restoreCanvas } = canvas;
  const v = changeInput, b = v.interaction, model = v.model, layout = v.layout, copy = model.copy;
  const language = v.language, c = COPY[language];
  const st = b.state();
  const byId = new Map(model.cards.map(card => [card.id, card]));
  const edges = model.cards.flatMap(card => layout.positions.has(card.id)
    ? card.requires.filter(from => layout.positions.has(from)).map(from => [from, card.id] as const) : []);
  // Selection emphasis: everything the selected card waits on, directly or through others, and everything waiting on it.
  const selected = st.selected && byId.has(st.selected) ? st.selected : null;
  const reach = (start: string, next: (id: string) => readonly string[]) => {
    const seen = new Set<string>(), queue = [...next(start)];
    for (let id = queue.shift(); id !== undefined; id = queue.shift()) if (!seen.has(id)) { seen.add(id); queue.push(...next(id)); }
    return seen;
  };
  const upstream = selected ? reach(selected, id => edges.filter(([, to]) => to === id).map(([from]) => from)) : new Set<string>();
  const downstream = selected ? reach(selected, id => edges.filter(([from]) => from === id).map(([, to]) => to)) : new Set<string>();

  const region = testid(el('article', 'ap-map'), 'map-region');
  useRegion(region);
  region.setAttribute('role', 'region');
  region.setAttribute('aria-label', copy.region);
  if (st.identity) region.dataset.mapIdentity = st.identity;
  Object.assign(region.dataset, { frame: v.frame, kind: 'change', tasks: String(layout.order.length), edges: String(edges.length), interactive: '' });
  if (v.coarse) region.dataset.pointer = 'coarse';
  if (selected) region.dataset.highlight = 'true';

  const body = el('div', 'ap-map-body'), stage = el('div', 'ap-map-stage');
  const viewport = testid(el('div', 'ap-map-viewport'), 'map-viewport');
  viewport.setAttribute('role', 'region');
  viewport.setAttribute('aria-label', copy.map);
  const helpId = `${uid}-help`;
  sizeCanvas(viewport, layout, v.frame, v.coarse);
  viewport.dataset.interactive = '';
  viewport.setAttribute('aria-describedby', helpId);
  if (st.dragging !== null) viewport.dataset.dragging = '';

  const toolbar = mapToolbar({ fit: copy.fit });
  stage.append(toolbar);
  bindCanvas(viewport, 0, null);

  const m = layout.metrics;
  const width = layout.width + PAD * 2, height = layout.height + PAD * 2;
  const world = mapWorld(width, height);
  const svg = arrowLayer(width, height, uid);
  const arrowPath = arrowPaths(layout, edges);
  const onPath: SVGPathElement[] = [];
  const chainOf = (from: string, to: string) => !selected ? null
    : (to === selected || upstream.has(to)) && upstream.has(from) ? 'upstream' as const
    : (from === selected || downstream.has(from)) && downstream.has(to) ? 'downstream' as const : null;
  for (const [from, to] of edges) {
    const prerequisite = byId.get(from)!;
    const tone = prerequisite.settled ? 'quiet' : 'open';
    const path = document.createElementNS(SVG, 'path');
    path.setAttribute('class', 'ap-map-edge');
    path.dataset.tone = tone;
    if (prerequisite.skipped) path.dataset.skipped = 'true';
    path.setAttribute('data-from', from); path.setAttribute('data-to', to);
    path.setAttribute('d', arrowPath(from, to));
    const way = chainOf(from, to);
    if (way) path.dataset.path = way;
    path.setAttribute('marker-end', `url(#${uid}-arrow-${way ? 'path' : tone})`);
    if (way) onPath.push(path); else svg.append(path);
  }
  svg.append(...onPath);
  world.append(svg);

  const roving = st.roving && layout.positions.has(st.roving) ? st.roving : layout.order[0] ?? null;
  for (const id of layout.order) {
    const card = byId.get(id), slot = layout.positions.get(id);
    if (!card || !slot) continue;
    const node = testid(el('button', 'ap-map-card'), `map-card-${id}`);
    node.type = 'button';
    Object.assign(node.dataset, { task: id, x: String(slot.x), y: String(slot.y), mark: card.mark, card: card.kind });
    if (selected === id) node.setAttribute('aria-current', 'true');
    const rel = selected ? upstream.has(id) ? 'upstream' : downstream.has(id) ? 'downstream' : null : null;
    if (rel) node.dataset.related = rel;
    node.tabIndex = id === roving ? 0 : -1;
    Object.assign(node.style, { left: `${slot.x + PAD}px`, top: `${slot.y + PAD}px`, width: `${m.width}px`, height: `${m.height}px` });
    const statusRow = el('span', 'ap-map-card-status');
    statusRow.append(mark(card.mark), el('span', 'ap-map-card-word', card.word));
    node.append(el('span', 'ap-map-card-title', card.title), statusRow);
    if (card.after) {
      // The named prerequisite only when it fits this line (measured once attached); otherwise the count.
      node.dataset.after = '';
      const line = testid(el('span', 'ap-map-card-prerequisite', card.after.named ?? card.after.counted), `map-card-after-${id}`);
      line.setAttribute('aria-hidden', 'true');
      if (card.after.named) { line.dataset.named = ''; line.dataset.counted = card.after.counted; }
      node.append(line);
    }
    // The name carries the full title, the status and every prerequisite still missing; the visible line may shorten them.
    node.setAttribute('aria-label', card.name);
    bindCard(node, id, card.name, () => { b.dispatch({ type: 'select', id }); });
    world.append(node);
  }
  const layer = el('div', 'ap-map-layer');
  layer.append(world); viewport.append(layer);
  stage.append(viewport); body.append(stage); region.append(body);

  const { help, body: helpBody } = helpDisclosure(copy.helpTitle, st.identity ?? model.key);
  helpBody.append(el('p', 'ap-map-keys', c.keys));
  if (v.coarse) helpBody.append(testid(el('p', '', c.touchHelp), 'map-touch-help'));
  helpBody.append(testid(el('p', '', copy.arrows), 'map-arrow-key'));
  toolbar.append(help);
  const description = el('p', 'ap-sr', copy.description); description.id = helpId; region.append(description);

  const before = placePaint(host, region, viewport, world, model.key, layout, layout.positions.values(), false);
  whenAttached(viewport, () => {
    fitPrerequisites(world);
    restoreCanvas(viewport, b, before, v.frame);
    v.onCanvas(viewport);
  });
}

/** A named prerequisite line wider than its card shows the count instead. Read once the card is laid out. */
function fitPrerequisites(root: HTMLElement) {
  for (const line of root.querySelectorAll<HTMLElement>('.ap-map-card-prerequisite[data-named]')) {
    if (line.scrollWidth > line.clientWidth) { line.textContent = line.dataset.counted ?? ''; delete line.dataset.named; }
  }
}
