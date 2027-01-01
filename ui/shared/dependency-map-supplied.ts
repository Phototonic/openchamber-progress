// Draws cards whose words and states were supplied, with their arrows, on the shared canvas: an OpenSpec change's artifacts
// (openspec-map-view.ts), a Beads epic's issues (beads-map-view.ts) and the items of a plan kept in files (project-plans-file-view.ts). Nothing here works out a state.
import { el, testid } from './components.ts';
import { underCanvas, type MapCanvas, type MapInteractionBinding } from './dependency-map-canvas.ts';
import { COPY, type Mark } from './dependency-map-copy.ts';
import { arrowLayer, arrowPaths, freshDot, icon, KEY_ORDER, mapKey, mark, PAD, SVG } from './dependency-map-drawing.ts';
import { arrowsAmong, type MapLayout } from './dependency-map-layout.ts';
import type { InterfaceLanguage } from './i18n.ts';

/** An arrow that means something else than "comes first": drawn with its own line style, named in the legend. */
export type SuppliedArrow = 'conditional' | 'children';
export interface SuppliedMapCard {
  /** A map-local id: never the thing's own name, which may hold any character. */
  id: string;
  kind: string;
  /** The cleaned, shortened name shown on the card. */
  title: string;
  mark: Mark | 'unknown';
  /** The state in one short line, the only line under the title. What it waits for, and all else, is in `name` and the details. */
  word: string;
  /** What the map's key calls this state: the owner's word, true of every card that has it. */
  keyWord: string;
  /** The accessible name: full name, state in full and everything the card leaves out. */
  name: string;
  /** Map-local ids of every prerequisite, settled or not. */
  requires: string[];
  /** Done or skipped: arrows from it are quiet, and a skipped card's are dashed. */
  settled: boolean;
  skipped: boolean;
  /** Not settled, and still nothing waits for it, as for an issue that is pinned in bd: what it waits for says nothing about others. */
  frees?: boolean;
  /** Not part of what the map shows: a dashed card. Its words say so as well. */
  outside?: boolean;
  /** Steps ticked inside this card: small squares, or a short bar when there are many, and the count. */
  ticks?: { done: number; total: number };
  /** Settled since the owner's earlier reading: a dot, with these words, which the key has too and `name` holds. They are the same on every such card. */
  fresh?: string;
  /** Its place in a file that has an order but no prerequisites. */
  number?: number;
}
export const frees = (card: Pick<SuppliedMapCard, 'settled' | 'frees'>): boolean => card.settled || card.frees === true;
export interface SuppliedMapCopy {
  /** The canvas's name. */
  map: string;
  /** The region's name: what is shown and its count. */
  region: string;
  /** Fit's accessible name and tooltip. */
  fit: string;
  helpTitle: string;
  arrows: string;
  description: string;
  /** Spoken after Focus current work, and when a focused card left the map. */
  focused: string;
  moved: string;
}
/** Details of the selected card. The owner holds the selection, so another view of the same reading can share it. */
export interface SuppliedSelection {
  id: string | null;
  changed(id: string | null): void;
  title: string;
  close: string;
  /** The body for the selected card. `jump` selects another card and moves focus to it. */
  body(id: string, jump: (id: string) => void): HTMLElement;
}
export interface SuppliedMapModel {
  /** One map: the interaction state (pan, zoom, selection) is kept while this stays the same. */
  key: string;
  kind: 'change' | 'beads' | 'files';
  language: InterfaceLanguage;
  frame: 'board' | 'rail';
  cards: SuppliedMapCard[];
  /** Cards that can be worked on now: the opening view and Focus current work frame them. */
  current: string[];
  copy: SuppliedMapCopy;
  /** The style of the arrow between two cards; plain without it. */
  arrow?(from: string, to: string): SuppliedArrow | null;
  /** What the arrow styles on this map mean, below the canvas. */
  legend?: { title: string; entries: { arrow: SuppliedArrow; text: string }[] };
  /** Every map keeps cards without an arrow together, below the linked ones or beside them on a narrow canvas, so this changes nothing. */
  packUnlinked?: boolean;
  selection?: SuppliedSelection;
  /** Which view of the plan is shown. It stands in the toolbar, as a plan's map has it, and leaves its line to the canvas. */
  viewSwitch?: HTMLElement;
  /** Drawn under the canvas, with the selected card's details beside it (or in its place, in a narrow frame). */
  strip?: HTMLElement | null;
}
/** The map a surface draws, and what it holds between paints (pan, zoom, selection, focus). */
export interface SuppliedMapRenderer {
  /** Draws the map, or returns null when the graph cannot be laid out (a circle, or a card it does not know). */
  draw(model: SuppliedMapModel): HTMLElement | null;
  /** Selects a card of the map on screen from outside its canvas and moves focus to it. False when there is no such map or card. */
  open(id: string): boolean;
  /** Closes the selected card's details; focus goes to its card. False when none are open. */
  close(): boolean;
  /** The map is no longer shown: it leaves, keeping its pan, zoom and selection. */
  hide(): void;
  /** The reading ended or was retired: everything held is forgotten. */
  forget(): void;
  /** It is read again: a focused card gets focus back when the reply is drawn. */
  refreshed(): void;
}

/** One paint (`renderSupplied`): the worded cards with the frame's layout of them and its interaction. Always interactive; no filters or follow control. */
export interface SuppliedMapInput {
  model: SuppliedMapModel;
  layout: MapLayout;
  interaction: MapInteractionBinding;
  language: InterfaceLanguage;
  frame: 'board' | 'rail';
  coarse: boolean;
  /** The canvas alone, to be measured: the cards come with the paint that follows in the same turn. */
  outline?: boolean;
  /** The canvas once the owner attached it: the frame measures it. */
  onCanvas: (viewport: HTMLElement) => void;
}

/**
 * The same canvas, toolbar, keys, gestures, help and live region as a plan's map. Cards carry the owner's words as they
 * are; arrows run from prerequisites, quiet once they are settled and dashed when skipped. What other arrows already say has none.
 * Returns what shows another selection on this paint: the cards and arrows stay, and only their emphasis and the details change.
 */
export function paintSupplied(canvas: MapCanvas, host: HTMLElement, input: SuppliedMapInput): () => void {
  const { uid, useRegion, sizeCanvas, mapToolbar, bindCanvas, mapWorld, bindCard, helpDisclosure, placePaint, whenAttached, restoreCanvas } = canvas;
  const v = input, b = v.interaction, model = v.model, layout = v.layout, copy = model.copy;
  const language = v.language, c = COPY[language];
  const st = b.state();
  const byId = new Map(model.cards.map(card => [card.id, card]));
  const into = new Map<string, string[]>(), outOf = new Map<string, string[]>();
  for (const [from, to] of layout.links) for (const [map, key, id] of [[into, to, from], [outOf, from, to]] as const) { const list = map.get(key); if (list) list.push(id); else map.set(key, [id]); }
  const reach = (start: string, next: (id: string) => readonly string[]) => {
    const seen = new Set<string>(), queue = [...next(start)];
    for (const id of queue) if (!seen.has(id)) { seen.add(id); queue.push(...next(id)); }
    return seen;
  };

  const region = testid(el('article', 'ap-map'), 'map-region');
  useRegion(region);
  region.setAttribute('role', 'region');
  region.setAttribute('aria-label', copy.region);
  if (st.identity) region.dataset.mapIdentity = st.identity;
  Object.assign(region.dataset, { frame: v.frame, kind: model.kind, tasks: String(layout.order.length), edges: String(layout.edges.length), interactive: '' });
  if (v.coarse) region.dataset.pointer = 'coarse';
  if (layout.compact) region.dataset.compact = '';

  const body = el('div', 'ap-map-body'), stage = el('div', 'ap-map-stage');
  const viewport = testid(el('div', 'ap-map-viewport'), 'map-viewport');
  viewport.setAttribute('role', 'region');
  viewport.setAttribute('aria-label', copy.map);
  const helpId = `${uid}-help`;
  // Project plans have no footer bar on the rail, so no place is kept for one.
  sizeCanvas(viewport, layout, v.frame, v.coarse, false);
  viewport.dataset.interactive = '';
  viewport.setAttribute('aria-describedby', helpId);
  if (st.dragging !== null) viewport.dataset.dragging = '';

  const { help, body: helpBody } = helpDisclosure(copy.helpTitle, st.identity ?? model.key);
  const toolbar = mapToolbar({ fit: copy.fit, viewSwitch: model.viewSwitch, help });
  // The states shown, in the owner's words. One mark can stand for two of them.
  const words = new Map<Mark | 'unknown', Set<string>>();
  for (const card of model.cards) { const said = words.get(card.mark); if (said) said.add(card.keyWord); else words.set(card.mark, new Set([card.keyWord])); }
  toolbar.querySelector('.ap-map-key')!.replaceWith(mapKey(KEY_ORDER.flatMap(kind => [...words.get(kind) ?? []].map(word => [kind, word] as const)), model.cards.find(card => card.fresh)?.fresh));
  stage.append(toolbar);
  bindCanvas(viewport, null);

  const m = layout.metrics;
  const width = layout.width + PAD * 2, height = layout.height + PAD * 2;
  const world = mapWorld(width, height);
  const svg = arrowLayer(width, height, uid);
  const drawnEdges = v.outline ? [] : arrowsAmong(layout, null, id => frees(byId.get(id)!)), arrowPath = arrowPaths(layout, drawnEdges);
  const paths: SVGPathElement[] = [], nodes = new Map<string, HTMLButtonElement>();
  for (const [from, to] of drawnEdges) {
    const prerequisite = byId.get(from)!;
    const tone = prerequisite.settled && !prerequisite.skipped ? 'quiet' : 'open';
    const path = document.createElementNS(SVG, 'path');
    path.setAttribute('class', 'ap-map-edge');
    path.dataset.tone = tone;
    if (prerequisite.skipped) path.dataset.skipped = 'true';
    const style = model.arrow?.(from, to);
    if (style) path.dataset.arrowStyle = style;
    path.setAttribute('data-from', from); path.setAttribute('data-to', to);
    path.setAttribute('d', arrowPath(from, to));
    paths.push(path);
  }
  svg.append(...paths);
  world.append(svg);

  for (const id of v.outline ? [] : layout.order) {
    const card = byId.get(id), slot = layout.positions.get(id);
    if (!card || !slot) continue;
    const node = testid(el('button', 'ap-map-card'), `map-card-${id}`);
    node.type = 'button';
    Object.assign(node.dataset, { task: id, x: String(slot.x), y: String(slot.y), mark: card.mark, card: card.kind });
    if (card.outside) node.dataset.outside = '';
    Object.assign(node.style, { left: `${slot.x + PAD}px`, top: `${slot.y + PAD}px`, width: `${m.width}px`, height: `${m.height}px` });
    const title = el('span', 'ap-map-card-title', card.title), foot = el('span', 'ap-map-card-status');
    title.title = card.title;
    if (card.number !== undefined) title.prepend(el('span', 'ap-map-card-number', `${card.number}. `));
    const ticked = card.ticks?.total ? card.ticks : null;
    // Ticks say how far an ordinary card is; a state that needs attention keeps its word, with the count alone beside it.
    const worded = !ticked || !['done', 'working', 'pending', 'ready'].includes(card.mark);
    if (worded) foot.append(el('span', 'ap-map-card-word', card.word));
    if (ticked) foot.append(ticks(ticked, worded));
    node.append(cardMark(card), title, foot);
    if (card.fresh) node.append(freshDot(card.fresh));
    // The name carries the full title, the state and every prerequisite still missing; the card only counts them.
    node.setAttribute('aria-label', card.name);
    bindCard(node, id, card.name, () => { b.dispatch({ type: 'select', id }); });
    nodes.set(id, node); world.append(node);
  }
  const layer = el('div', 'ap-map-layer');
  layer.append(world); viewport.append(layer);
  stage.append(viewport);
  body.append(stage);
  if (model.legend) body.append(legend(model.legend));
  let under: HTMLElement | null = null;
  // Selection emphasis: everything the selected card waits on, directly or through others, and everything waiting on it.
  const emphasise = () => {
    const now = b.state(), selected = now.selected && byId.has(now.selected) ? now.selected : null;
    const upstream = selected ? reach(selected, id => into.get(id) ?? []) : new Set<string>();
    const downstream = selected ? reach(selected, id => outOf.get(id) ?? []) : new Set<string>();
    const put = (node: Element, name: string, value: string | null) => { if (value === null) node.removeAttribute(name); else if (node.getAttribute(name) !== value) node.setAttribute(name, value); };
    put(region, 'data-highlight', selected && 'true');
    const onPath: SVGPathElement[] = [];
    for (const path of paths) {
      const { from, to, tone } = path.dataset as Record<string, string>;
      const way = !selected ? null
        : (to === selected || upstream.has(to!)) && upstream.has(from!) ? 'upstream'
        : (from === selected || downstream.has(from!)) && downstream.has(to!) ? 'downstream' : null;
      put(path, 'data-path', way);
      put(path, 'marker-end', `url(#${uid}-arrow-${way ? 'path' : tone})`);
      if (way) onPath.push(path);
    }
    svg.append(...onPath); // drawn over the others
    const roving = now.roving && layout.positions.has(now.roving) ? now.roving : layout.order[0] ?? null;
    for (const [id, node] of nodes) {
      put(node, 'aria-current', selected === id ? 'true' : null);
      put(node, 'data-related', upstream.has(id) ? 'upstream' : downstream.has(id) ? 'downstream' : null);
      node.tabIndex = id === roving ? 0 : -1;
    }
    const chosen = selected ? model.selection : undefined;
    under?.remove();
    under = underCanvas(model.strip, chosen ? inspector(chosen, selected!, byId.get(selected!)!, v, uid) : null);
    if (under) body.append(under);
  };
  emphasise();
  region.append(body);

  helpBody.append(el('p', 'ap-map-keys', c.keys));
  if (v.coarse) helpBody.append(testid(el('p', '', c.touchHelp), 'map-touch-help'));
  helpBody.append(testid(el('p', '', copy.arrows), 'map-arrow-key'));
  const description = el('p', 'ap-sr', copy.description); description.id = helpId; region.append(description);

  const placed = placePaint(host, region, viewport, world, model.key, layout, layout.positions.values());
  whenAttached(viewport, () => {
    restoreCanvas(viewport, b, placed);
    v.onCanvas(viewport);
  });
  return () => { emphasise(); restoreCanvas(viewport, b, null); v.onCanvas(viewport); };
}

/** The selected card's details, in the plan inspector's frame: its mark and full name stand in the head. */
function inspector(selection: SuppliedSelection, id: string, card: SuppliedMapCard, v: SuppliedMapInput, uid: string) {
  const box = testid(el('section', 'ap-map-inspector'), 'map-inspector');
  box.setAttribute('aria-labelledby', `${uid}-inspector`);
  Object.assign(box.dataset, { selected: id, mark: card.mark });
  // A focusable, labelled region, so long content scrolls by keyboard; never modal.
  box.tabIndex = 0;
  box.dataset.scrollKey = `map-inspector|${v.model.key}|${id}`;
  const body = selection.body(id, next => { v.interaction.dispatch({ type: 'relation', id: next }); });
  const named = body.querySelector<HTMLElement>(':scope>.ap-map-inspector-title');
  const head = el('div', 'ap-map-inspector-head'), title = el('h3', 'ap-map-inspector-title', named?.textContent || selection.title);
  named?.remove();
  title.id = `${uid}-inspector`;
  const close = testid(el('button', 'ap-map-tool ap-map-close'), 'map-inspector-close');
  close.type = 'button';
  close.append(icon('close'));
  close.setAttribute('aria-label', selection.close);
  close.title = selection.close;
  close.onclick = () => { v.interaction.dispatch({ type: 'clear' }); };
  head.append(cardMark(card), title, close);
  box.append(head, body);
  return box;
}

/** A card's mark, with the ticked part of its steps drawn round it: the same on the card and at the head of its details. */
const cardMark = (card: SuppliedMapCard) => mark(card.mark, card.ticks?.total ? card.ticks.done / card.ticks.total : undefined);

/** Steps ticked: a square for each up to eight, a bar beyond, and the count, which stands alone beside a word. The card's name says it in words. */
function ticks({ done, total }: { done: number; total: number }, plain: boolean) {
  const row = el('span', 'ap-map-ticks');
  row.setAttribute('aria-hidden', 'true');
  if (plain) row.dataset.plain = '';
  else if (total <= 8) for (let n = 0; n < total; n++) row.append(el('i', n < done ? 'ap-on' : ''));
  else { const bar = el('i', 'ap-map-ticks-bar'); bar.style.setProperty('--ap-part', String(Math.min(1, done / total))); row.append(bar); }
  row.append(el('span', 'ap-map-ticks-count', `${done}/${total}`));
  return row;
}

/** What the arrow styles of this map mean, each beside a sample of its line. */
function legend(input: NonNullable<SuppliedMapModel['legend']>) {
  const list = testid(el('ul', 'ap-map-legend'), 'map-legend');
  list.setAttribute('aria-label', input.title);
  for (const { arrow, text } of input.entries) {
    const item = el('li');
    const svg = document.createElementNS(SVG, 'svg'), line = document.createElementNS(SVG, 'path');
    svg.setAttribute('viewBox', '0 0 28 8'); svg.setAttribute('class', 'ap-map-legend-line'); svg.setAttribute('aria-hidden', 'true');
    line.setAttribute('class', 'ap-map-edge'); line.setAttribute('d', 'M 1 4 L 27 4'); line.dataset.arrowStyle = arrow;
    svg.append(line); item.append(svg, el('span', '', text)); list.append(item);
  }
  return list;
}
