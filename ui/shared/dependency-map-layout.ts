// Full-plan geometry, kept outside the replace-root DOM. No display-filter/status inputs.
import { graphItems } from '../../shared/plan-graph.ts';
import type { PlanGraphItem } from '../../shared/progress.ts';
import { deriveDependencies } from './dependency-derivation.ts';
import type { MapMoment } from './dependency-map-reading.ts';

export interface CardMetrics { width: number; height: number; columnGap: number; rowGap: number }
/** `column` is the task's step and `row` its place in it, whichever way the map runs; `x` and `y` are where the card is. */
export interface Slot { readonly column: number; readonly row: number; readonly x: number; readonly y: number }
export interface MapLayout {
  readonly key: string;
  readonly order: readonly string[];
  readonly positions: ReadonlyMap<string, Slot>;
  /** Every recorded pair of tasks, prerequisite → dependent. */
  readonly links: readonly (readonly [string, string])[];
  /** Those that place the cards: without what others already say (`impliedLinks`). `arrowsAmong` has the arrows to draw. */
  readonly edges: readonly (readonly [string, string])[];
  /** Links with an arrow of their own kind: they are never implied, and imply none. */
  readonly own?: ReadonlySet<readonly [string, string]>;
  readonly width: number;
  readonly height: number;
  readonly metrics: Readonly<CardMetrics>;
  /** Set once the layout is placed on a canvas (dependency-map-arrange.ts). A step is a column across, a row down. */
  readonly direction?: 'across' | 'down';
  readonly compact?: boolean;
  /** For each arrow that passes other steps: where it does, across the direction. */
  readonly lanes?: ReadonlyMap<string, readonly number[]>;
}

/**
 * The links that say nothing new: from A to C, where A also leads to C through other tasks. `order` has each task after its
 * prerequisites. Until A is met, such a way counts only through tasks that are not settled: behind a finished one, C would
 * look as if it waited for nothing. A skipped task is settled, but not met where the plan still waits for it. `own` links mean something else than "comes first", so they stay and lead nowhere.
 */
export function impliedLinks(links: MapLayout['links'], order: readonly string[], settled: (id: string) => boolean = () => false, own: ReadonlySet<MapLayout['links'][number]> = new Set(), met = settled): ReadonlySet<MapLayout['links'][number]> {
  const into = new Map<string, MapLayout['links'][number][]>(), implied = new Set<MapLayout['links'][number]>();
  for (const link of links) if (!own.has(link)) { const list = into.get(link[1]); if (list) list.push(link); else into.set(link[1], [link]); }
  if (![...into.values()].some(list => list.length > 1)) return implied;
  // What leads to each task as one bit for each task before it: by any way, and by unfinished tasks only.
  const at = new Map(order.map((id, n) => [id, n])), words = Math.ceil(order.length / 32), any = new Map<string, Int32Array>(), open = new Map<string, Int32Array>();
  const has = (set: Int32Array | undefined, n: number) => !!set && (set[n >> 5]! & (1 << (n & 31))) !== 0;
  for (const id of order) {
    const list = into.get(id);
    if (!list) continue;
    const all = new Int32Array(words), unfinished = new Int32Array(words);
    // The ways through its prerequisites first: a link that they already have is implied.
    for (const [from] of list) {
      const before = any.get(from), waiting = settled(from) ? undefined : open.get(from);
      for (let n = 0; n < words; n++) { if (before) all[n]! |= before[n]!; if (waiting) unfinished[n]! |= waiting[n]!; }
    }
    for (const link of list) if (has(met(link[0]) ? all : unfinished, at.get(link[0])!)) implied.add(link);
    for (const [from] of list) { const n = at.get(from)!; all[n >> 5]! |= 1 << (n & 31); unfinished[n >> 5]! |= 1 << (n & 31); }
    any.set(id, all); open.set(id, unfinished);
  }
  return implied;
}

/** Nothing is done on it any more. Only `done` frees what waits for it in a reported plan. */
export const isSettled = (status: string | undefined): boolean => status === 'done' || status === 'skipped';
const shownArrows = new WeakMap<MapLayout, { key: string; arrows: MapLayout['edges'] }>();
/**
 * The arrows to draw between these cards, as the tasks stand now. They are `edges` and, in the lanes the layout keeps for them, the
 * links that are implied no more: a filter hides the tasks that led there, or one of those was finished first. No card moves for it.
 * `unproven`: links that were not recorded at the moment that is shown. They say nothing for others.
 */
export function arrowsAmong(layout: MapLayout, visible: ReadonlySet<string> | null, settled: (id: string) => boolean, met = settled, unproven?: (link: MapLayout['links'][number]) => boolean): MapLayout['edges'] {
  const shown = visible ? layout.order.filter(id => visible.has(id)) : layout.order;
  if (shown.length === layout.order.length && layout.links.length === layout.edges.length) return layout.edges;
  const unsure = unproven ? layout.links.filter(unproven) : [], key = JSON.stringify([shown.map(id => [id, settled(id), met(id)]), unsure]), kept = shownArrows.get(layout);
  if (kept?.key === key) return kept.arrows;
  const among = new Set(shown), links = layout.links.filter(([from, to]) => among.has(from) && among.has(to));
  const implied = impliedLinks(links, [...shown].sort((a, b) => layout.positions.get(a)!.column - layout.positions.get(b)!.column), settled, unsure.length ? new Set([...layout.own ?? [], ...unsure]) : layout.own, met), arrows = links.filter(link => !implied.has(link));
  shownArrows.set(layout, { key, arrows });
  return arrows;
}

type ArrowMoment = Pick<MapMoment, 'statusOf' | 'rewired' | 'changed'>;
/** An arrow is no older than the two tasks it joins, and not proven where the later one had other prerequisites. */
export const unprovenThen = (moment: ArrowMoment, from: string, to: string): boolean => !moment.statusOf(from) || !moment.statusOf(to) || moment.rewired(to);
/** The arrows of an earlier moment that it proves, and those that what is finished with it had until then, for the light that runs along them. */
export function arrowsThen(layout: MapLayout, visible: ReadonlySet<string> | null, moment: ArrowMoment): MapLayout['edges'] {
  const then = (id: string) => moment.statusOf(id), just = new Set(moment.changed?.done);
  const among = (still?: ReadonlySet<string>) => arrowsAmong(layout, visible, id => isSettled(then(id)) && !still?.has(id), id => then(id) === 'done' && !still?.has(id), ([from, to]) => unprovenThen(moment, from, to));
  return [...new Set([...among(), ...(just.size ? among(just).filter(([from]) => just.has(from)) : [])])].filter(link => !unprovenThen(moment, ...link));
}

export class DependencyMapLayout {
  private cached: MapLayout | null = null;
  clear() { this.cached = null; }
  /** `validate` checks the items before layout; a plan's graph keeps the plan limits, and a change's map passes its own. */
  compute(input: readonly PlanGraphItem[], metrics: CardMetrics, viewportWidth: number, validate: (input: readonly PlanGraphItem[]) => PlanGraphItem[] = graphItems, own?: (from: string, to: string) => boolean): MapLayout {
    // Validate even when a geometry key would hit: invalid status/topology never uses a good cache.
    const items = validate(input);
    if (![metrics.width, metrics.height, viewportWidth].every(n => Number.isFinite(n) && n > 0)
      || ![metrics.columnGap, metrics.rowGap].every(n => Number.isFinite(n) && n >= 0)) throw Error('Invalid map metrics');
    const facts = deriveDependencies(items);
    if (facts.state !== 'valid') throw Error('Invalid map topology');
    const tasks = items.filter(i => i.kind === 'task');
    const links = tasks.flatMap(i => [...new Set(i.dependencies)].sort().map(id => [id, i.id] as const));
    const marked = new Set(own ? links.filter(link => own(...link)) : []), depth = (id: string) => facts.tasks.get(id)!.depth!;
    const implied = impliedLinks(links, tasks.map(i => i.id).sort((a, b) => depth(a) - depth(b)), undefined, marked), edges = links.filter(link => !implied.has(link));
    const packing = Math.max(1, Math.floor((viewportWidth + metrics.columnGap) / (metrics.width + metrics.columnGap)));
    // Group labels, parents, titles, statuses and structuralRevision are not geometry inputs.
    const key = JSON.stringify([tasks.map(i => [i.id, i.kind]), links, links.flatMap((link, n) => marked.has(link) ? [n] : []), metrics.width, metrics.height, metrics.columnGap, metrics.rowGap, edges.length ? null : packing]);
    if (this.cached?.key === key) return this.cached;
    const old = this.cached;
    const index = new Map(tasks.map((i, n) => [i.id, n]));
    const columns = new Map<string, number>();
    const rows = new Map<string, number>();
    if (!edges.length) {
      tasks.forEach((i, n) => { columns.set(i.id, n % packing); rows.set(i.id, Math.floor(n / packing)); });
    } else {
      // Shared longest-path facts supply dependency order; constraints can only move a survivor right.
      const ordered = [...tasks].sort((a, b) => facts.tasks.get(a.id)!.depth! - facts.tasks.get(b.id)!.depth! || index.get(a.id)! - index.get(b.id)!);
      for (const i of ordered) columns.set(i.id, Math.max(old?.positions.get(i.id)?.column ?? 0,
        ...i.dependencies.map(d => columns.get(d)! + 1)));
      const buckets = new Map<number, string[]>();
      for (const i of tasks) { const col = columns.get(i.id)!; const bucket = buckets.get(col) ?? []; bucket.push(i.id); buckets.set(col, bucket); }
      if (!old) {
        // At most two deterministic barycenter sweeps. Stored order is the stable tie-break.
        tasks.forEach((i, n) => rows.set(i.id, n));
        const adjacent = [new Map<string, string[]>(), new Map<string, string[]>()];
        // Append in place: preparation stays linear in edges even when many tasks share one prerequisite.
        const link = (side: Map<string, string[]>, from: string, to: string) => { const list = side.get(from); if (list) list.push(to); else side.set(from, [to]); };
        for (const [a, b] of edges) { link(adjacent[0], b, a); link(adjacent[1], a, b); }
        for (let sweep = 0; sweep < 2; sweep++) {
          const cols = [...buckets.keys()].sort((a, b) => sweep ? b - a : a - b);
          const mean = (id: string) => { const ns = adjacent[sweep].get(id); return ns?.length ? ns.reduce((s, n) => s + rows.get(n)!, 0) / ns.length : rows.get(id)!; };
          for (const col of cols) {
            const bucket = buckets.get(col)!;
            bucket.sort((a, b) => mean(a) - mean(b) || index.get(a)! - index.get(b)! || a.localeCompare(b));
            bucket.forEach((id, n) => rows.set(id, n));
          }
        }
      } else for (const [col, bucket] of buckets) {
        const occupied = new Set<number>();
        // Survivors have first claim on their slots; moved survivors/new tasks use the next free slot.
        for (const id of bucket) {
          const prior = old.positions.get(id);
          if (prior?.column === col && !occupied.has(prior.row)) { rows.set(id, prior.row); occupied.add(prior.row); }
        }
        for (const id of bucket) if (!rows.has(id)) {
          let row = old.positions.get(id)?.row ?? 0;
          while (occupied.has(row)) row++;
          rows.set(id, row); occupied.add(row);
        }
      }
    }
    const positions = new Map(tasks.map(i => [i.id, Object.freeze({ column: columns.get(i.id)!, row: rows.get(i.id)!, x: columns.get(i.id)! * (metrics.width + metrics.columnGap), y: rows.get(i.id)! * (metrics.height + metrics.rowGap) })]));
    this.cached = Object.freeze({ key, order: Object.freeze(tasks.map(i => i.id)), positions, links: Object.freeze(links), edges: Object.freeze(edges), own: marked, metrics: Object.freeze({ ...metrics }),
      width: Math.max(0, ...[...positions.values()].map(p => p.x + metrics.width)), height: Math.max(0, ...[...positions.values()].map(p => p.y + metrics.height)) });
    return this.cached;
  }
}

export interface Transform { x: number; y: number; zoom: number }
/** Preserve the selected screen anchor, then clamp just enough to keep the card in the viewport. */
export function anchorSelection(before: Slot | undefined, after: Slot, transform: Transform, metrics: CardMetrics, viewport: { width: number; height: number }, inset = 8): Transform {
  const t = { ...transform };
  if (before) { t.x += (before.x - after.x) * t.zoom; t.y += (before.y - after.y) * t.zoom; }
  const keep = (offset: number, pos: number, size: number, bound: number) => {
    const start = offset + pos * t.zoom, extent = size * t.zoom;
    return offset + (start < inset ? inset - start : start + extent > bound - inset ? Math.max(inset, bound - inset - extent) - start : 0);
  };
  t.x = keep(t.x, after.x, metrics.width, viewport.width); t.y = keep(t.y, after.y, metrics.height, viewport.height);
  return t;
}

export function neighbour(layout: MapLayout, id: string, visible: ReadonlySet<string>, direction: 'left' | 'right' | 'up' | 'down'): string | null {
  const from = layout.positions.get(id); if (!from) return null;
  const side = direction === 'left' || direction === 'right', sign = direction === 'right' || direction === 'down' ? 1 : -1;
  const m = layout.metrics, card = side ? m.width : m.height, over = side ? m.height : m.width;
  let best: string | null = null, least = Infinity;
  for (const n of layout.order) {
    if (n === id || !visible.has(n)) continue;
    const p = layout.positions.get(n)!, dx = p.x - from.x, dy = p.y - from.y, ahead = (side ? dx : dy) * sign, aside = Math.abs(side ? dy : dx);
    if (ahead <= 0) continue;
    // Cards need not stand in one grid. The nearest card that is really on that side wins; one that is mostly above or
    // below a sideways press (or beside an upright one) only when there is no other.
    const distance = dx * dx + dy * dy + (ahead >= card || aside < over ? 0 : 1e12);
    if (distance < least) { best = n; least = distance; }
  }
  return best;
}
export function relations(layout: MapLayout, id: string, direction: 'upstream' | 'downstream'): readonly string[] {
  const ids = new Set(layout.links.filter(([a, b]) => direction === 'upstream' ? b === id : a === id).map(([a, b]) => direction === 'upstream' ? a : b));
  return layout.order.filter(n => ids.has(n));
}
