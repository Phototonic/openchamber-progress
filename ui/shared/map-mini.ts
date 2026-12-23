// A small picture of a plan's map for a card or a list row: the same layout rules, no words, no interaction.
import { DependencyMapLayout } from './dependency-map-layout.ts';

export interface MiniTask { id: string; dependencies: readonly string[]; mark: 'done' | 'working' | 'blocked' | 'open'; part?: number }

const SVG = 'http://www.w3.org/2000/svg';
const CARD = { width: 30, height: 14, columnGap: 18, rowGap: 9 }, PAD = 10;
const FILL = { done: 'var(--oc-success)', working: 'var(--oc-info)', blocked: 'var(--oc-warning)', open: 'color-mix(in srgb,var(--oc-muted) 35%,var(--oc-bg))' };

/** Decorative: the words beside it carry the meaning. `part` (0 to 1) fills an unfinished card part way. */
export function mapMini(tasks: readonly MiniTask[], size: { width: number; height: number }): SVGSVGElement {
  const node = <K extends keyof SVGElementTagNameMap>(name: K, attributes: Record<string, string | number>) => {
    const n = document.createElementNS(SVG, name);
    for (const [k, value] of Object.entries(attributes)) n.setAttribute(k, String(value));
    return n;
  };
  const svg = node('svg', { class: 'ap-map-mini', viewBox: `0 0 ${size.width} ${size.height}`, width: '100%', height: '100%', 'aria-hidden': 'true', focusable: 'false' });
  const ids = new Set(tasks.map(t => t.id));
  let layout;
  try {
    const items = tasks.map(t => ({ id: t.id, kind: 'task' as const, status: 'pending' as const, parentId: null, dependencies: t.dependencies.filter(d => ids.has(d)) }));
    layout = new DependencyMapLayout().compute(items, CARD, Math.max(CARD.width, size.width - 2 * PAD), input => [...input]);
  } catch { return svg; }
  if (!layout.order.length) return svg;
  const zoom = Math.min(1.5, (size.width - 2 * PAD) / layout.width, (size.height - 2 * PAD) / layout.height);
  const world = node('g', { transform: `translate(${(size.width - layout.width * zoom) / 2} ${(size.height - layout.height * zoom) / 2}) scale(${zoom})` });
  for (const [from, to] of layout.edges) {
    const a = layout.positions.get(from)!, b = layout.positions.get(to)!;
    const x1 = a.x + CARD.width, y1 = a.y + CARD.height / 2, x2 = b.x, y2 = b.y + CARD.height / 2, bend = (x2 - x1) / 2;
    world.append(node('path', { d: `M${x1} ${y1}C${x1 + bend} ${y1} ${x2 - bend} ${y2} ${x2} ${y2}`, fill: 'none', stroke: 'var(--oc-muted)', 'stroke-opacity': .5, 'stroke-width': 1.2 }));
  }
  for (const t of tasks) {
    const { x, y } = layout.positions.get(t.id)!, box = { x, y, height: CARD.height, rx: 4 };
    world.append(node('rect', { ...box, width: CARD.width, fill: FILL[t.mark] }));
    const part = t.mark === 'done' ? 0 : Math.min(1, Math.max(0, t.part ?? 0));
    if (part) world.append(node('rect', { ...box, width: CARD.width * part, fill: FILL.done }));
  }
  svg.append(world);
  return svg;
}
