// Drawing parts both maps use: card slots, arrows and their state, icons, tool buttons and status marks.
// Geometry comes from the frame's full layout; nothing here holds state.
import type { DerivedTask } from './dependency-derivation.ts';
import type { Mark } from './dependency-map-copy.ts';
import type { MapLayout } from './dependency-map-layout.ts';
import type { MapSnapshot } from './dependency-map.ts';
import { el, testid } from './components.ts';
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
    head.setAttribute('d', 'M 0 0.5 L 10 5 L 0 9.5 z');
    head.setAttribute('class', 'ap-map-arrowhead');
    marker.append(head);
    if (bar) { const stop = document.createElementNS(SVG, 'path'); stop.setAttribute('d', 'M -8 -1.5 L -4.5 -1.5 L -4.5 11.5 L -8 11.5 z'); stop.setAttribute('class', 'ap-map-stopbar'); marker.append(stop); }
    defs.append(marker);
  }
  svg.append(defs);
  return svg;
}

/** Each shown arrow's path in world coordinates (padded), from the full layout and the arrows shown with it. */
export function arrowPaths(layout: MapLayout, shownEdges: readonly (readonly [string, string])[]) {
  const m = layout.metrics;
  // Spread ports along card sides so converging arrowheads stay distinguishable.
  const ports = (side: 0 | 1) => {
    const by = new Map<string, string[]>();
    for (const e of shownEdges) { const own = e[side], other = e[side ? 0 : 1]; const list = by.get(own) ?? []; list.push(other); by.set(own, list); }
    for (const list of by.values()) list.sort((a, b) => layout.positions.get(a)!.y - layout.positions.get(b)!.y || layout.order.indexOf(a) - layout.order.indexOf(b));
    return (own: string, other: string) => { const list = by.get(own)!; const n = list.length, k = list.indexOf(other); const step = Math.min(14, (m.height - 28) / Math.max(1, n - 1)); return m.height / 2 + (k - (n - 1) / 2) * step; };
  };
  const outPort = ports(0), inPort = ports(1);
  const pitch = m.height + m.rowGap;
  const lastRow = Math.max(0, ...[...layout.positions.values()].map(s => s.row));
  return (from: string, to: string) => {
    const a = layout.positions.get(from)!, bb = layout.positions.get(to)!;
    const x1 = a.x + m.width + PAD, y1 = a.y + PAD + outPort(from, to);
    const x2 = bb.x + PAD - 1, y2 = bb.y + PAD + inPort(to, from);
    const dx = Math.max(24, (x2 - x1) * 0.5);
    // Adjacent columns: one curve inside the column gap. Longer spans travel along a row gap
    // (slots share one grid, so it is free of cards in every column) instead of behind cards.
    let d = `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
    if (bb.column - a.column > 1) {
      const mid = (y1 + y2) / 2 - PAD;
      const gap = Math.min(lastRow, Math.max(-1, Math.round((mid - m.height - m.rowGap / 2) / pitch)));
      const yc = PAD + gap * pitch + m.height + m.rowGap / 2;
      const xa = x1 + m.columnGap * 0.7, xb = x2 - m.columnGap * 0.7;
      const ka = (xa - x1) / 2, kb = (x2 - xb) / 2;
      d = `M ${x1} ${y1} C ${x1 + ka} ${y1}, ${xa - ka} ${yc}, ${xa} ${yc} L ${xb} ${yc} C ${xb + kb} ${yc}, ${x2 - kb} ${y2}, ${x2} ${y2}`;
    }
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
/** One toolbar button: an icon named by its accessible name and tooltip, or an icon with visible words. */
export function mapTool(id: string, name: keyof typeof ICONS, label: string, run: () => void, text = false) {
  const t = testid(el('button', 'ap-map-tool'), id);
  t.type = 'button';
  t.append(icon(name));
  if (text) { t.append(el('span', '', label)); t.dataset.text = ''; } else { t.setAttribute('aria-label', label); t.title = label; }
  t.onclick = run;
  return t;
}

export function mark(kind: Mark) {
  const m = el('span', 'ap-map-mark');
  m.dataset.mark = kind;
  m.setAttribute('aria-hidden', 'true');
  return m;
}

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
/** `working`: beads; `blocked`: static stop bar; null: the arrow keeps its existing style. */
export type ArrowCue = 'working' | 'blocked' | null;
export function arrowCue(prerequisite: Status | undefined, dependent: Status | undefined): ArrowCue {
  if (prerequisite === 'working') return dependent === 'pending' || dependent === 'working' || dependent === 'blocked' ? 'working' : null;
  if (prerequisite === 'blocked') return dependent === 'pending' || dependent === 'working' || dependent === 'blocked' ? 'blocked' : null;
  return null;
}
/** New cues only for an active, unarchived plan whose displayed picture is current and ready. */
export function arrowCuesEligible(plan: Pick<PlanView, 'lifecycle' | 'cleanup'>, picture: Pick<MapSnapshot, 'state' | 'current'>): boolean {
  return plan.lifecycle === 'active' && (plan.cleanup?.state ?? 'visible') === 'visible' && picture.current && picture.state === 'ready';
}
/**
 * Shipped rendering-cost bounds for arrow motion (docs/ui.md, Dependency map › Arrows). Full-plan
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
