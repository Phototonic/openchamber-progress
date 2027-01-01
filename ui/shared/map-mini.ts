// A small picture of a plan's map for a card or a list row: the same layout rules, no words, no interaction.
import { BASE_WIDTH, MapArrangement, type CardSize } from './dependency-map-arrange.ts';
import { arrowPaths, PAD as WORLD_PAD } from './dependency-map-drawing.ts';
import { arrowsAmong, DependencyMapLayout } from './dependency-map-layout.ts';

export interface MiniTask { id: string; dependencies: readonly string[]; mark: 'done' | 'working' | 'blocked' | 'open'; part?: number; /** Dependencies of a kind of their own, as a conditional one. */ own?: readonly string[]; /** Nothing waits for it: without this, where it is done. */ frees?: boolean }

const SVG = 'http://www.w3.org/2000/svg';
const CARD: CardSize = { width: 30, height: 14, step: { across: 18, down: 12 }, side: { across: 8, down: 9 }, lane: 5, max: 1.5 }, PAD = 10;
const FILL = { done: 'var(--oc-success)', working: 'var(--oc-info)', blocked: 'var(--oc-warning)', open: 'color-mix(in srgb,var(--oc-muted) 35%,var(--oc-bg))' };

/** Decorative: the words beside it carry the meaning. `part` (0 to 1) fills an unfinished card part way. */
export function mapMini(tasks: readonly MiniTask[], size: { width: number; height: number }): SVGSVGElement {
  const node = <K extends keyof SVGElementTagNameMap>(name: K, attributes: Record<string, string | number>) => {
    const n = document.createElementNS(SVG, name);
    for (const [k, value] of Object.entries(attributes)) n.setAttribute(k, String(value));
    return n;
  };
  const svg = node('svg', { class: 'ap-map-mini', viewBox: `0 0 ${size.width} ${size.height}`, width: '100%', height: '100%', 'aria-hidden': 'true', focusable: 'false' });
  const ids = new Set(tasks.map(t => t.id)), own = new Map(tasks.map(t => [t.id, t.own]));
  let layout;
  try {
    const items = tasks.map(t => ({ id: t.id, kind: 'task' as const, status: 'pending' as const, parentId: null, dependencies: t.dependencies.filter(d => ids.has(d)) }));
    const base = new DependencyMapLayout().compute(items, { width: CARD.width, height: CARD.height, columnGap: 18, rowGap: 9 }, BASE_WIDTH, input => [...input], (from, to) => !!own.get(to)?.includes(from));
    layout = new MapArrangement().arrange(base, { room: { width: size.width - 2 * PAD, height: size.height - 2 * PAD }, full: 0, narrow: 0, whole: { full: 0, compact: 0 }, cards: { full: CARD, compact: CARD } });
  } catch { return svg; }
  if (!layout.order.length) return svg;
  const zoom = Math.min(CARD.max, (size.width - 2 * PAD) / layout.width, (size.height - 2 * PAD) / layout.height);
  const world = node('g', { transform: `translate(${(size.width - layout.width * zoom) / 2} ${(size.height - layout.height * zoom) / 2}) scale(${zoom})` });
  const done = new Set(tasks.filter(t => t.frees ?? t.mark === 'done').map(t => t.id)), edges = arrowsAmong(layout, null, id => done.has(id));
  const path = arrowPaths(layout, edges), arrows = node('g', { transform: `translate(${-WORLD_PAD} ${-WORLD_PAD})`, fill: 'none', stroke: 'var(--oc-muted)', 'stroke-opacity': .5, 'stroke-width': 1.2 });
  for (const [from, to] of edges) arrows.append(node('path', { d: path(from, to) }));
  world.append(arrows);
  for (const t of tasks) {
    const { x, y } = layout.positions.get(t.id)!, box = { x, y, height: CARD.height, rx: 4 };
    world.append(node('rect', { ...box, width: CARD.width, fill: FILL[t.mark] }));
    const part = t.mark === 'done' ? 0 : Math.min(1, Math.max(0, t.part ?? 0));
    if (part) world.append(node('rect', { ...box, width: CARD.width * part, fill: FILL.done }));
  }
  svg.append(world);
  return svg;
}
