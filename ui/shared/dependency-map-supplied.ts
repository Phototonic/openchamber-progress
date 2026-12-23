// Draws cards whose words and states were supplied, with their arrows, on the shared canvas: an OpenSpec change's artifacts
// (openspec-map-view.ts), a Beads epic's issues (beads-map-view.ts) and the items of a plan kept in files (project-plans-file-view.ts). Nothing here works out a state.
import { el, testid } from './components.ts';
import { underCanvas, type MapCanvas, type MapInteractionBinding } from './dependency-map-canvas.ts';
import { COPY, type Mark } from './dependency-map-copy.ts';
import { arrowLayer, arrowPaths, icon, mark, PAD, SVG } from './dependency-map-drawing.ts';
import type { MapLayout } from './dependency-map-layout.ts';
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
  word: string;
  /**
   * The line under the state: `named` is shown only when it fits, else `counted`; without `named` the line is `counted`, shortened
   * by the card. A `spare` line gives its place to a state that needs it. Null for a card without one.
   */
  after: { named: string | null; counted: string; spare?: boolean } | null;
  /** The state is a sentence: it takes a second line where the card has one, before it is shortened. */
  wraps?: boolean;
  /** The accessible name: full name, state and everything the visible lines may shorten. */
  name: string;
  /** Map-local ids of every prerequisite: one arrow each, settled or not. */
  requires: string[];
  /** Done or skipped: arrows from it are quiet, and a skipped card's are dashed. */
  settled: boolean;
  skipped: boolean;
  /** Not part of what the map shows: a dashed card. Its words say so as well. */
  outside?: boolean;
  /** Steps ticked inside this card: small squares, or a short bar when there are many, and the count. */
  ticks?: { done: number; total: number };
  /** Its place in a file that has an order but no prerequisites. */
  number?: number;
}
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
  /** Cards without an arrow fill rows below the linked ones instead of the first column. */
  packUnlinked?: boolean;
  selection?: SuppliedSelection;
  /** Drawn under the canvas, with the selected card's details beside it (or in its place, in a narrow frame). */
  strip?: HTMLElement | null;
}
/** The map a surface draws, and what it holds between paints (pan, zoom, selection, focus). */
export interface SuppliedMapRenderer {
  /** Draws the map, or returns null when the graph cannot be laid out (a circle, or a card it does not know). */
  draw(model: SuppliedMapModel): HTMLElement | null;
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
  /** The canvas once the owner attached it: the frame measures it. */
  onCanvas: (viewport: HTMLElement) => void;
}

/**
 * The same canvas, toolbar, keys, gestures, help and live region as a plan's map. Cards carry the owner's words as they
 * are; arrows run from every prerequisite, quiet once it is settled and dashed when it was skipped.
 */
export function paintSupplied(canvas: MapCanvas, host: HTMLElement, input: SuppliedMapInput) {
  const { uid, useRegion, sizeCanvas, mapToolbar, bindCanvas, mapWorld, bindCard, helpDisclosure, placePaint, whenAttached, restoreCanvas } = canvas;
  const v = input, b = v.interaction, model = v.model, layout = v.layout, copy = model.copy;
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
  Object.assign(region.dataset, { frame: v.frame, kind: model.kind, tasks: String(layout.order.length), edges: String(edges.length), interactive: '' });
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
  bindCanvas(viewport, null);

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
    const style = model.arrow?.(from, to);
    if (style) path.dataset.arrowStyle = style;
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
    if (card.outside) node.dataset.outside = '';
    if (card.wraps) node.dataset.wraps = '';
    if (selected === id) node.setAttribute('aria-current', 'true');
    const rel = selected ? upstream.has(id) ? 'upstream' : downstream.has(id) ? 'downstream' : null : null;
    if (rel) node.dataset.related = rel;
    node.tabIndex = id === roving ? 0 : -1;
    Object.assign(node.style, { left: `${slot.x + PAD}px`, top: `${slot.y + PAD}px`, width: `${m.width}px`, height: `${m.height}px` });
    const statusRow = el('span', 'ap-map-card-status');
    statusRow.append(mark(card.mark), el('span', 'ap-map-card-word', card.word));
    const title = el('span', 'ap-map-card-title', card.title);
    if (card.number !== undefined) title.prepend(el('span', 'ap-map-card-number', `${card.number}. `));
    node.append(title, statusRow);
    if (card.ticks?.total) node.append(ticks(card.ticks));
    if (card.after) {
      // The named prerequisite only when it fits this line (measured once attached); otherwise the count.
      node.dataset.after = '';
      const line = testid(el('span', 'ap-map-card-prerequisite', card.after.named ?? card.after.counted), `map-card-after-${id}`);
      line.setAttribute('aria-hidden', 'true');
      if (card.after.spare) line.dataset.spare = '';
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
  stage.append(viewport);
  body.append(stage);
  if (model.legend) body.append(legend(model.legend));
  const chosen = selected ? model.selection : undefined;
  const under = underCanvas(model.strip, chosen ? inspector(chosen, selected!, v, uid) : null);
  if (under) body.append(under);
  region.append(body);

  const { help, body: helpBody } = helpDisclosure(copy.helpTitle, st.identity ?? model.key);
  helpBody.append(el('p', 'ap-map-keys', c.keys));
  if (v.coarse) helpBody.append(testid(el('p', '', c.touchHelp), 'map-touch-help'));
  helpBody.append(testid(el('p', '', copy.arrows), 'map-arrow-key'));
  toolbar.append(help);
  const description = el('p', 'ap-sr', copy.description); description.id = helpId; region.append(description);

  const before = placePaint(host, region, viewport, world, model.key, layout, layout.positions.values());
  whenAttached(viewport, () => {
    fitPrerequisites(world);
    fitReasons(world);
    restoreCanvas(viewport, b, before, v.frame);
    v.onCanvas(viewport);
  });
}

/** The selected card's details, in the plan inspector's frame. */
function inspector(selection: SuppliedSelection, id: string, v: SuppliedMapInput, uid: string) {
  const box = testid(el('section', 'ap-map-inspector'), 'map-inspector');
  box.setAttribute('aria-labelledby', `${uid}-inspector`);
  box.dataset.selected = id;
  // A focusable, labelled region, so long content scrolls by keyboard; never modal.
  box.tabIndex = 0;
  box.dataset.scrollKey = `map-inspector|${v.model.key}|${id}`;
  const head = el('div', 'ap-map-inspector-head');
  const title = el('h3', 'ap-h', selection.title); title.id = `${uid}-inspector`;
  const close = testid(el('button', 'ap-map-tool ap-map-close'), 'map-inspector-close');
  close.type = 'button';
  close.append(icon('close'));
  close.setAttribute('aria-label', selection.close);
  close.title = selection.close;
  close.onclick = () => { v.interaction.dispatch({ type: 'clear' }); };
  head.append(title, close);
  box.append(head, selection.body(id, next => { v.interaction.dispatch({ type: 'relation', id: next }); }));
  return box;
}

/** Steps ticked: a square for each up to eight, a bar beyond, and the count. The card's name says it in words. */
function ticks({ done, total }: { done: number; total: number }) {
  const row = el('span', 'ap-map-ticks');
  row.setAttribute('aria-hidden', 'true');
  if (total <= 8) for (let n = 0; n < total; n++) row.append(el('i', n < done ? 'ap-on' : ''));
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

/** Title, state and line together have four text lines: with a full title and a line below, a long state gets that line's place or stays on one. */
function fitReasons(root: HTMLElement) {
  const full = [...root.querySelectorAll<HTMLElement>('.ap-map-card[data-wraps][data-after]')].filter(card => {
    // What the words need, not what they got: a crowded title has already been squeezed.
    const lines = (part: string) => { const box = card.querySelector<HTMLElement>(part)!; return Math.round(box.scrollHeight / parseFloat(getComputedStyle(box).lineHeight)); };
    return lines('.ap-map-card-title') > 1 && lines('.ap-map-card-word') > 1;
  });
  for (const card of full) {
    const line = card.querySelector<HTMLElement>('.ap-map-card-prerequisite[data-spare]');
    if (line) { line.remove(); delete card.dataset.after; } else delete card.dataset.wraps;
  }
}

/** A named prerequisite line wider than its card shows the count instead. Read once the card is laid out. */
function fitPrerequisites(root: HTMLElement) {
  for (const line of root.querySelectorAll<HTMLElement>('.ap-map-card-prerequisite[data-named]')) {
    if (line.scrollWidth > line.clientWidth) { line.textContent = line.dataset.counted ?? ''; delete line.dataset.named; }
  }
}
