// Drawing parts both maps use: card slots, arrows and their state, icons, tool buttons and status marks.
// Geometry comes from the frame's full layout; nothing here holds state.
import type { DerivedTask } from './dependency-derivation.ts';
import type { Mark } from './dependency-map-copy.ts';
import { laneOf } from './dependency-map-arrange.ts';
import type { MapLayout } from './dependency-map-layout.ts';
import type { MapSnapshot } from './dependency-map.ts';
import { el, testid } from './components.ts';
import { statusMark } from './primitives.ts';
import { showsLiveness, type ItemView, type PlanView } from './model.ts';

export const CARD_METRICS = { width: 220, height: 100, columnGap: 70, rowGap: 25 };
/** World padding around the full-plan layout; slot coordinates (data-x/y) stay unpadded. */
export const PAD = 28;
export const SVG = 'http://www.w3.org/2000/svg';

/** The arrow drawing: an SVG over the world with one marker per arrow tone (blocked tones add a stop bar). */
export function arrowLayer(width: number, height: number, uid: string) {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('class', 'ap-map-edges');
  svg.setAttribute('width', String(width)); svg.setAttribute('height', String(height));
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  svg.setAttribute('aria-hidden', 'true'); svg.setAttribute('focusable', 'false');
  const defs = document.createElementNS(SVG, 'defs');
  // Blocked markers add a stop bar just before the arrowhead (same tip, same 0.9 scale).
  for (const tone of ['open', 'quiet', 'path', 'working', 'blocked', 'blocked-path'] as const) {
    const bar = tone.startsWith('blocked');
    const marker = document.createElementNS(SVG, 'marker');
    marker.id = `${uid}-arrow-${tone}`;
    marker.setAttribute('class', `ap-map-marker ap-map-marker-${tone}`);
    for (const [k, val] of [['viewBox', bar ? '-9 -2 19 14' : '0 0 10 10'], ['refX', '9'], ['refY', '5'], ['markerWidth', bar ? '17.1' : '9'], ['markerHeight', bar ? '12.6' : '9'], ['markerUnits', 'userSpaceOnUse'], ['orient', 'auto']]) marker.setAttribute(k, val);
    const head = document.createElementNS(SVG, 'path');
    head.setAttribute('d', 'M 2 1 L 9 5 L 2 9');
    head.setAttribute('class', 'ap-map-arrowhead');
    marker.append(head);
    if (bar) { const stop = document.createElementNS(SVG, 'path'); stop.setAttribute('d', 'M -8 -1.5 L -4.5 -1.5 L -4.5 11.5 L -8 11.5 z'); stop.setAttribute('class', 'ap-map-stopbar'); marker.append(stop); }
    defs.append(marker);
  }
  svg.append(defs);
  return svg;
}

/** Each shown arrow's path in world coordinates (padded), from the placed layout and the arrows shown with it. */
export function arrowPaths(layout: MapLayout, shownEdges: readonly (readonly [string, string])[]) {
  const m = layout.metrics, down = layout.direction === 'down';
  const card = down ? m.width : m.height, deep = down ? m.height : m.width, gap = down ? m.rowGap : m.columnGap;
  // `side` runs across the map's direction, `along` in it.
  const at = (id: string) => { const p = layout.positions.get(id)!; return { side: (down ? p.x : p.y) + PAD + card / 2, along: (down ? p.y : p.x) + PAD }; };
  const order = new Map(layout.order.map((id, n) => [id, n]));
  // Spread ports along card sides, in the order the arrows leave or arrive, so converging arrowheads stay distinguishable.
  const ports = (end: 0 | 1) => {
    const by = new Map<string, { other: string; side: number }[]>();
    for (const e of shownEdges) {
      const own = e[end], other = e[end ? 0 : 1], lane = laneOf(layout, e[0], e[1]);
      const list = by.get(own) ?? [];
      list.push({ other, side: lane.length ? lane.at(end ? -1 : 0)! + PAD : at(other).side }); by.set(own, list);
    }
    const shift = new Map<string, Map<string, number>>();
    for (const [own, list] of by) {
      list.sort((a, b) => a.side - b.side || order.get(a.other)! - order.get(b.other)!);
      const step = Math.min(layout.compact ? 11 : 20, card * .5 / list.length);
      shift.set(own, new Map(list.map(({ other }, k) => [other, (k - (list.length - 1) / 2) * step])));
    }
    return (own: string, other: string) => shift.get(own)?.get(other) ?? 0;
  };
  const outPort = ports(0), inPort = ports(1);
  const point = (side: number, along: number) => down ? `${side} ${along}` : `${along} ${side}`;
  return (from: string, to: string) => {
    const a = at(from), b = at(to), step = layout.positions.get(from)!.column;
    let side = a.side + outPort(from, to), along = a.along + deep, d = `M ${point(side, along)}`;
    const curve = (nextSide: number, nextAlong: number) => {
      const bend = Math.max(8, (nextAlong - along) * .5);
      d += ` C ${point(side, along + bend)}, ${point(nextSide, nextAlong - bend)}, ${point(nextSide, nextAlong)}`;
      side = nextSide; along = nextAlong;
    };
    // Past every step in between, the arrow runs straight through its lane, so it is never behind a card.
    const lanes = laneOf(layout, from, to);
    if (lanes.length) {
      const first = PAD + (step + 1) * (deep + gap), last = b.along - gap;
      if (lanes.length === 2 && lanes[0] === lanes[1]) { curve(lanes[0]! + PAD, first); along = last; d += ` L ${point(side, along)}`; }
      else lanes.forEach((lane, n) => { curve(lane + PAD, first + n * (deep + gap)); along += deep; d += ` L ${point(side, along)}`; });
    }
    curve(b.side + inPort(to, from), b.along - 1);
    return d;
  };
}

const ICONS = {
  'zoom-out': 'M3.5 8h9',
  'zoom-in': 'M3.5 8h9M8 3.5v9',
  fit: 'M2.5 6V2.5H6M10 2.5h3.5V6M13.5 10v3.5H10M6 13.5H2.5V10',
  current: 'M8 1.5v2.5M8 12v2.5M1.5 8H4M12 8h2.5M11 8a3 3 0 1 1-6 0a3 3 0 1 1 6 0',
  follow: 'M2 7.5 14 2l-5.5 12-1.3-5.2L2 7.5z',
  left: 'M9.5 3.5 5 8l4.5 4.5',
  right: 'M6.5 3.5 11 8l-4.5 4.5',
  up: 'M3.5 9.5 8 5l4.5 4.5',
  down: 'M3.5 6.5 8 11l4.5-4.5',
  close: 'M4 4l8 8M12 4l-8 8',
} as const;
export function icon(name: keyof typeof ICONS) {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('class', 'ap-map-icon'); svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('aria-hidden', 'true'); svg.setAttribute('focusable', 'false');
  const path = document.createElementNS(SVG, 'path');
  path.setAttribute('d', ICONS[name]);
  svg.append(path);
  return svg;
}
/** One toolbar button: an icon named by its accessible name and tooltip. */
export function mapTool(id: string, name: keyof typeof ICONS, label: string, run: () => void) {
  const t = testid(el('button', 'ap-map-tool'), id);
  t.type = 'button';
  t.append(icon(name));
  t.setAttribute('aria-label', label);
  t.title = label;
  t.onclick = run;
  return t;
}

/** The state's shape, the same as everywhere else in the plugin. `part`: how much of an unfinished thing is ticked, drawn as a filled piece of the ring. */
export function mark(kind: Mark | 'unknown', part?: number) {
  const m = statusMark(kind === 'waiting-skipped' ? 'waiting' : kind, { decorative: true, className: 'ap-map-mark' });
  delete m.dataset.testid; // the task's own words name the state here
  m.dataset.mark = kind;
  if (part === undefined || part <= 0 || kind === 'done') return m;
  const arc = document.createElementNS(SVG, 'circle');
  for (const [k, value] of Object.entries({ class: 'ap-map-mark-part', cx: 8, cy: 8, r: 6.2, pathLength: 1, transform: 'rotate(-90 8 8)', 'stroke-dasharray': `${Math.min(1, part)} 1` })) arc.setAttribute(k, String(value));
  m.firstElementChild!.append(arc);
  return m;
}
/** Who: the first letter in a round badge. Its tone comes from the name, so one agent looks the same on every card. */
export function whoBadge(name: string) {
  const badge = el('span', 'ap-map-who-badge', ([...name].find(letter => /[\p{L}\p{N}]/u.test(letter)) ?? '•').toUpperCase());
  let hash = 0;
  for (const letter of name) hash = (Math.imul(hash, 145) + letter.codePointAt(0)!) >>> 0;
  badge.dataset.tone = String(((hash ^ hash >>> 15) >>> 0) % 8);
  badge.setAttribute('aria-hidden', 'true');
  return badge;
}
/** Marks a card that was settled since an earlier reading. */
export function freshDot(title = '') { const dot = el('span', 'ap-map-fresh'); dot.setAttribute('aria-hidden', 'true'); if (title) dot.title = title; return dot; }
/** The states on this map, each with its shape, and what a dot on a card means. Decorative: every card's name says its own. */
export function mapKey(states: readonly (readonly [Mark | 'unknown', string])[], fresh?: string) {
  const key = testid(el('div', 'ap-map-key'), 'map-key');
  key.setAttribute('aria-hidden', 'true');
  for (const [kind, word] of states) { const item = el('span'); item.append(mark(kind), word); key.append(item); }
  if (fresh) { const item = el('span'); item.dataset.fresh = ''; item.append(freshDot(), fresh); key.append(item); }
  return key;
}
export const KEY_ORDER = ['blocked', 'working', 'ready', 'waiting', 'waiting-skipped', 'pending', 'done', 'skipped', 'unknown'] as const;

export function markOf(item: ItemView, fact: DerivedTask | undefined, guidance: boolean): Mark {
  if (item.status !== 'pending') return item.status;
  // Ready/Waiting are recorded-prerequisite guidance: only for an active plan's current picture.
  if (!guidance) return 'pending';
  return fact?.group === 'ready' ? 'ready' : fact?.group === 'skipped' ? 'waiting-skipped' : 'waiting';
}

// ── Arrow state (pure; no DOM). One cue per recorded prerequisite → dependent pair, from the
// reported endpoint statuses of the displayed picture only. Never another frame's picture, session
// activity or report age.
export type Status = ItemView['status'];
/** `working`: dashes that run into the task being worked on; `blocked`: static stop bar; null: the arrow keeps its existing style. */
export type ArrowCue = 'working' | 'blocked' | null;
export function arrowCue(prerequisite: Status | undefined, dependent: Status | undefined): ArrowCue {
  if (prerequisite === 'blocked') return dependent === 'pending' || dependent === 'working' || dependent === 'blocked' ? 'blocked' : null;
  return dependent === 'working' && prerequisite && prerequisite !== 'skipped' ? 'working' : null;
}
/** New cues only for an active, unarchived plan whose displayed picture is current and ready. */
export function arrowCuesEligible(plan: Pick<PlanView, 'lifecycle' | 'cleanup'>, picture: Pick<MapSnapshot, 'state' | 'current'>): boolean {
  return plan.lifecycle === 'active' && (plan.cleanup?.state ?? 'visible') === 'visible' && picture.current && picture.state === 'ready';
}
/**
 * Shipped rendering-cost bounds for arrow motion (docs/ui/map.md, Arrows). Full-plan
 * task arrows and eligible visible flows are inclusive ceilings; zoom is the inclusive minimum.
 * The contract's outer bounds are 300 arrows, 24 flows and 50% zoom; these may only be tighter.
 */
export const MAP_MOTION_LIMITS = { arrows: 300, flows: 24, zoom: 0.5 } as const;
export type ArrowMotionFallback = 'arrows' | 'flows' | 'zoom';
/** Why otherwise permitted motion falls back to stationary beads, or null within every bound. */
export function arrowMotionFallback(c: { arrows: number; flows: number; zoom: number }, limits: { arrows: number; flows: number; zoom: number } = MAP_MOTION_LIMITS): ArrowMotionFallback | null {
  if (c.arrows > limits.arrows) return 'arrows';
  if (c.flows > limits.flows) return 'flows';
  if (!(c.zoom >= limits.zoom)) return 'zoom';
  return null;
}
/**
 * Eligible visible flows: working arrows whose endpoints are both shown; while a selection
 * highlights a chain, only that chain's working arrows (off-chain beads are stationary anyway).
 */
export function arrowFlowCount(edges: readonly (readonly [string, string])[], status: (id: string) => Status | undefined, visible: (id: string) => boolean, chain: ((from: string, to: string) => boolean) | null): number {
  let n = 0;
  for (const [a, z] of edges) if (visible(a) && visible(z) && arrowCue(status(a), status(z)) === 'working' && (!chain || chain(a, z))) n++;
  return n;
}
/**
 * The frame owner's affirmative motion permission: Map shown in a visible frame, an eligible
 * picture, and the existing reported-work gate (last read succeeded, capture on, something
 * reported working) over the DISPLAYED picture's plan and tasks.
 */
export function mapMotionPermitted(snapshot: Pick<MapSnapshot, 'state' | 'current' | 'picture'>, view: { fresh: boolean; captureEnabled: boolean }, shown: boolean, visible: boolean): boolean {
  const picture = snapshot.picture;
  if (!shown || !visible || !picture) return false;
  const plan = picture.detail.plan;
  if (!arrowCuesEligible(plan, snapshot)) return false;
  const working = picture.detail.detail.items.filter(i => i.kind === 'task' && i.status === 'working').length;
  return showsLiveness(plan.lifecycle, { working }, view);
}
