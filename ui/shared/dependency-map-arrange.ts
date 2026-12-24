// Where the cards of a laid-out plan go on the canvas: across or down, full or compact cards, how far apart, and the lanes
// long arrows take between cards. The logical layout (dependency-map-layout.ts) says which step a task is on; this places it.
// Pure: no DOM. One instance per frame holds what was chosen, so a repaint, a status or a small resize moves nothing.
import type { CardMetrics, MapLayout, Slot } from './dependency-map-layout.ts';

export interface CardSize {
  width: number; height: number;
  /** Least space between two steps, and between two cards of one step. */
  step: { across: number; down: number }; side: { across: number; down: number };
  /** Width of the lane a long arrow takes past the cards of a step in between. */
  lane: number;
  /** The most the whole-plan view enlarges these cards. */
  max: number;
}
/** The two sizes of a card. A compact card keeps its text at a readable size where a full one would have to shrink. */
export const FULL_CARD: CardSize = { width: 212, height: 88, step: { across: 62, down: 46 }, side: { across: 22, down: 26 }, lane: 24, max: 1.4 };
export const COMPACT_CARD: CardSize = { width: 106, height: 64, step: { across: 26, down: 25 }, side: { across: 12, down: 12 }, lane: 10, max: 1.25 };

export interface ArrangeFor {
  /** The free canvas in CSS px, without the margin the whole-plan view keeps. Null: not measured yet, so nothing chosen is kept. */
  room: { width: number; height: number } | null;
  /** The smallest zoom at which full cards are still preferred to compact ones. */
  full: number;
  /** The smallest zoom at which compact cards that show the whole plan are preferred to full ones that do not. Default 80%. */
  compact?: number;
  /** How many times larger downwards has to be before a plan stops reading across. Default 1.04. */
  across?: number;
  /** Cards without an arrow may stand beside a plan that runs down, where that shows it clearly larger. Default: only below it. */
  beside?: boolean;
  /** Below this width a plan that does not fit is drawn with compact cards, however small they then are. */
  narrow: number;
  /** `wide`: a compact card with more room for its title, taken where that costs the map no size. */
  cards?: Cards;
}
interface Cards { full: CardSize; compact: CardSize; wide?: CardSize }
const sizeOf = (cards: Cards, choice: Pick<Choice, 'compact' | 'wide'>) => !choice.compact ? cards.full : choice.wide && cards.wide || cards.compact;

/** The width the logical layout is given. Only a plan without arrows is packed to it, and its places are chosen here instead. */
export const BASE_WIDTH = 760;

export type MapDirection = 'across' | 'down';
/** `columns`: how many cards without any arrow stand side by side; with arrows elsewhere they fill rows below the linked ones, or `beside` them. */
interface Choice { direction: MapDirection; compact: boolean; wide: boolean; step: number; side: number; columns: number; beside?: true }
interface Option { scale: number; choice: Choice }
interface Kept { base: MapLayout; layout: MapLayout; choice: Choice; room: { width: number; height: number } | null; across: ReadonlyMap<string, number>; loose: readonly string[] }

/** The arrangement (across, down, or down with cards beside it) a map would open with now must be this much larger on screen before one that is already drawn changes. */
const SWITCH = 1.25;
/** Cards without an arrow open beside the others and not in rows below them only where the whole plan is then drawn this much larger. */
const BESIDE = 1.1;
/** The compact card with more room for its title is taken where it costs the map no more than this. */
const WIDER = .95;
/** From this scale the whole plan is shown at once. An arrangement that no longer reaches it gives way to one that does. */
const WHOLE = .8;
/** Below this scale the whole plan cannot be read either way, so turning a drawn map would only move the reader's place in it. */
const FAR = .4;
/** A frame has clearly changed shape when a side is this much longer or shorter than the one the map was arranged for. */
const RESHAPED = 1.2;
/** Beyond this many lane places long arrows go around the plan instead, which keeps the work linear. */
const LANE_LIMIT = 1500;
const edgeKey = (from: string, to: string) => `${from}\n${to}`;

interface Node { id: string; via: boolean }
interface Ranked { rows: Node[][]; up: Map<string, string[]>; down: Map<string, string[]>; lanes: Map<string, string[]> }

/** Steps with their linked cards and lanes, ordered to cross few arrows. */
function rank(base: MapLayout, loose: ReadonlySet<string>): Ranked {
  const steps: Node[][] = [];
  const step = (id: string) => base.positions.get(id)!.column;
  for (const id of [...base.order].sort((a, b) => base.positions.get(a)!.row - base.positions.get(b)!.row)) if (!loose.has(id)) (steps[step(id)] ??= []).push({ id, via: false });
  for (let n = 0; n < steps.length; n++) steps[n] ??= [];
  const up = new Map<string, string[]>(), down = new Map<string, string[]>(), lanes = new Map<string, string[]>();
  const link = (side: Map<string, string[]>, from: string, to: string) => { const list = side.get(from); if (list) list.push(to); else side.set(from, [to]); };
  const extra = base.edges.reduce((n, [a, b]) => n + step(b) - step(a) - 1, 0);
  for (const [from, to] of base.edges) {
    const first = step(from), last = step(to);
    let at = from;
    if (last - first > 1 && extra <= LANE_LIMIT) {
      const path: string[] = [];
      for (let n = first + 1; n < last; n++) {
        const id = `${edgeKey(from, to)}\n${n}`;
        steps[n]!.push({ id, via: true }); path.push(id);
        link(down, at, id); link(up, id, at); at = id;
      }
      lanes.set(edgeKey(from, to), path);
    }
    if (last - first === 1 || lanes.has(edgeKey(from, to))) { link(down, at, to); link(up, to, at); }
  }
  const segments = base.edges.length + extra, place = new Map<string, number>();
  const index = (row: Node[]) => row.forEach((node, n) => place.set(node.id, n));
  steps.forEach(index);
  // Arrows that cross between two neighbouring steps, counted with a Fenwick tree.
  const crossings = () => {
    let total = 0;
    for (let n = 1; n < steps.length; n++) {
      const size = steps[n - 1]!.length, tree = new Array<number>(size + 1).fill(0);
      let seen = 0;
      for (const node of steps[n]!) {
        const ends = (up.get(node.id) ?? []).map(id => place.get(id)!);
        for (const end of ends) { let upTo = 0; for (let i = end + 1; i > 0; i -= i & -i) upTo += tree[i]!; total += seen - upTo; }
        for (const end of ends) { seen++; for (let i = end + 1; i <= size; i += i & -i) tree[i]!++; }
      }
    }
    return total;
  };
  let best = steps.map(row => [...row]), least = crossings();
  for (let sweep = 0; sweep < (segments > 3000 ? 2 : 10) && least > 0; sweep++) {
    const forward = sweep % 2 === 0, side = forward ? up : down;
    for (let k = 1; k < steps.length; k++) {
      const row = steps[forward ? k : steps.length - 1 - k]!;
      const want = new Map(row.map(node => { const ends = side.get(node.id); return [node.id, ends?.length ? ends.reduce((s, id) => s + place.get(id)!, 0) / ends.length : place.get(node.id)!]; }));
      row.sort((a, b) => want.get(a.id)! - want.get(b.id)! || place.get(a.id)! - place.get(b.id)!);
      index(row);
    }
    if (segments <= 400) untangle();
    const now = crossings();
    if (now < least) { least = now; best = steps.map(row => [...row]); }
  }
  return { rows: best, up, down, lanes };

  /** Swaps neighbours in a step while that uncrosses arrows. Small plans only. */
  function untangle() {
    const over = (a: string, b: string) => {
      let n = 0;
      for (const side of [up, down]) for (const x of side.get(a) ?? []) for (const y of side.get(b) ?? []) if (place.get(x)! > place.get(y)!) n++;
      return n;
    };
    for (let round = 0; round < 3; round++) {
      let better = false;
      for (const row of steps) for (let n = 1; n < row.length; n++) {
        const a = row[n - 1]!, b = row[n]!;
        if (over(a.id, b.id) > over(b.id, a.id)) { row[n - 1] = b; row[n] = a; place.set(b.id, n - 1); place.set(a.id, n); better = true; }
      }
      if (!better) break;
    }
  }
}

const breadthOf = (row: readonly Node[], card: number, lane: number, gap: number) => row.reduce((n, node) => n + (node.via ? lane : card), 0) + Math.max(0, row.length - 1) * gap;

/**
 * Centres of one step's cards: as near as they can be to `want`, in order, at least a gap apart, inside `[0, breadth]`.
 * Pooling neighbours that would overlap gives the least total shift in one pass.
 */
function settle(row: readonly Node[], want: readonly number[], card: number, lane: number, gap: number, breadth: number): number[] {
  const size = (n: number) => row[n]!.via ? lane : card;
  const offset: number[] = [];
  row.forEach((_, n) => offset.push(n ? offset[n - 1]! + (size(n - 1) + size(n)) / 2 + gap : 0));
  const blocks: { sum: number; weight: number; count: number }[] = [];
  row.forEach((node, n) => {
    const weight = node.via ? 4 : 1;
    blocks.push({ sum: (want[n]! - offset[n]!) * weight, weight, count: 1 });
    while (blocks.length > 1) {
      const b = blocks.at(-1)!, a = blocks.at(-2)!;
      if (a.sum / a.weight <= b.sum / b.weight) break;
      a.sum += b.sum; a.weight += b.weight; a.count += b.count; blocks.pop();
    }
  });
  const low = row.length ? size(0) / 2 : 0, high = breadth - (row.length ? offset.at(-1)! + size(row.length - 1) / 2 : 0);
  const out: number[] = [];
  for (const block of blocks) for (let k = 0; k < block.count; k++) out.push(Math.max(low, Math.min(high, block.sum / block.weight)) + offset[out.length]!);
  return out;
}

export class MapArrangement {
  private kept: Kept | null = null;
  private readonly watched: boolean;
  private shown: boolean;
  /** `watched`: the frame says when its map is first on screen (`see`). Until then nobody has seen it, and another size or another plan is arranged as if it opened so. */
  constructor(watched = false) { this.watched = watched; this.shown = !watched; }
  clear() { this.kept = null; this.shown = !this.watched; }
  get seen(): boolean { return this.shown; }
  /** The map is on screen. False: it has no measured room yet, so there was nothing to see. */
  see(): boolean { return this.shown = !!this.kept?.room; }

  /** The placed layout. The same logical layout in a frame of about the same shape returns the same object. */
  arrange(base: MapLayout, o: ArrangeFor): MapLayout {
    if (!base.order.length) return base;
    const old = this.kept, linked = new Set(base.edges.flat());
    const reshaped = !!old?.room && !!o.room && (['width', 'height'] as const).some(k => o.room![k] > old.room![k] * RESHAPED || o.room![k] < old.room![k] / RESHAPED);
    const reopened = !this.shown && !!old?.room && !!o.room && (reshaped || o.room.width !== old.room.width || old.base !== base);
    const fresh = !old || reopened || !old.room && !!o.room || old.base !== base && (!old.base.edges.length !== !base.edges.length || base.order.length > 2 * old.base.order.length);
    if (old && !fresh && !reshaped && old.base === base) return old.layout;
    // Cards without an arrow keep their order; one that is new to them comes last.
    const before = new Set(fresh ? [] : old!.loose.filter(id => base.positions.has(id) && !linked.has(id)));
    const loose = [...before, ...base.order.filter(id => !linked.has(id) && !before.has(id))];
    const cards = o.cards ?? { full: FULL_CARD, compact: COMPACT_CARD };
    const ranked = linked.size && (fresh || reshaped) ? rank(base, new Set(loose)) : null;
    const choice = fresh || reshaped ? choose(ranked, loose.length, o.room ?? { width: 760, height: 560 }, o, cards, fresh ? null : old!.choice)
      : { ...old!.choice, columns: old!.choice.columns || (loose.length ? 1 : 0) };
    const same = !!old && !fresh && (['direction', 'compact', 'wide', 'step', 'side', 'columns', 'beside'] as const).every(k => old.choice[k] === choice[k]);
    if (same && old.base === base) { this.kept = { ...old, room: o.room }; return old.layout; }
    const size = sizeOf(cards, choice);
    const keeps = !!old && !fresh && old.choice.direction === choice.direction && old.choice.compact === choice.compact && old.choice.wide === choice.wide && old.choice.side === choice.side && old.choice.beside === choice.beside;
    const placed = !linked.size ? { across: new Map<string, number>(), lanes: new Map<string, number[]>() }
      : keeps ? extend(base, linked, old, choice, size) : spread(base, ranked ?? rank(base, new Set(loose)), choice, size);
    const layout = finish(base, placed, loose, choice, size);
    this.kept = { base, layout, choice, room: fresh || reshaped ? o.room : old!.room, across: placed.across, loose };
    return layout;
  }
}

const shared = (left: number, gaps: number, most: number) => gaps ? Math.round(Math.max(0, Math.min(most, left / gaps))) : 0;

/** The direction, card size and gaps that show the whole plan largest in this frame. A drawn map changes only for a clear gain. */
function choose(ranked: Ranked | null, loose: number, room: { width: number; height: number }, o: ArrangeFor, cards: Cards, current: Choice | null): Choice {
  /**
   * Every way to arrange the plan with cards of one size: across, down, and down with its loose cards beside it. `drawn`: how many
   * loose cards a row below holds now, which stays where another number would not show the plan larger.
   */
  const optionsOf = (compact: boolean, wide: boolean, drawn = 0): Option[] => {
    const size = sizeOf(cards, { compact, wide });
    if (!ranked) return [gridChoice(loose, room, size, compact, wide)];
    return (['across', 'down'] as const).flatMap(direction => {
      const down = direction === 'down', card = down ? size.width : size.height, deep = down ? size.height : size.width;
      const step = size.step[direction], side = size.side[direction], steps = ranked.rows.length;
      const breadth = Math.max(...ranked.rows.map(row => breadthOf(row, card, size.lane, side))), length = steps * deep + (steps - 1) * step;
      const gap = size.side.down, width = down ? breadth : length, height = down ? length : breadth;
      // As many loose cards side by side as the linked ones are wide, or as the frame shows at their scale.
      const broad = Math.max(width, room.width / Math.min(size.max, room.width / width, room.height / height));
      const option = (whole: { columns: number; width: number; height: number }, place: Pick<Choice, 'beside'>): Option => {
        const scale = Math.min(size.max, room.width / whole.width, room.height / whole.height);
        // Room that is left over goes between the cards, up to a point, so a small plan fills its canvas calmly.
        const spare = { width: room.width / scale - whole.width, height: room.height / scale - whole.height }, widest = Math.max(...ranked.rows.map(row => row.length));
        return { scale, choice: { direction, compact, wide, columns: whole.columns, ...place, step: step + shared(down ? spare.height : spare.width, steps - 1, size.height * .7), side: side + shared(down ? spare.width : spare.height, widest - 1, size.height * .5) } };
      };
      const below = (columns: number) => option({ columns, width: Math.max(width, columns * (size.width + gap) - gap), height: height + (loose ? size.step.down + Math.ceil(loose / columns) * (size.height + gap) - gap : 0) }, {});
      const fits = below(Math.min(loose, Math.max(1, Math.floor((broad + gap) / (size.width + gap))))), stands = drawn && loose ? below(Math.min(loose, drawn)) : fits, under = stands.scale >= fits.scale ? stands : fits;
      return down && loose ? [under, option(besideOf(loose, breadth, length, size), { beside: true })] : [under];
    });
  };
  /** The largest for a map that opens. `sides`: loose cards may stand beside the plan. */
  const biggest = (compact: boolean, wide: boolean, sides: boolean): Option => {
    const [across, under, aside] = optionsOf(compact, wide), down = sides && aside && aside.scale > under!.scale * BESIDE ? aside : under;
    // Across is how a plan reads by default: down has to be larger, not equal.
    return down && down.scale > across!.scale * (o.across ?? 1.04) ? down : across!;
  };
  /** The one rule for a drawn map: how it is arranged stays, unless `better`, what it would open with now, is clearly larger or shows the whole plan where it no longer does. */
  const settled = (better: Option): Option => {
    if (current?.compact !== better.choice.compact) return better;
    const asDrawn = (wide: boolean) => optionsOf(current.compact, wide, current.columns).find(({ choice }) => choice.direction === current.direction && !!choice.beside === (!!current.beside && loose > 0));
    const held = asDrawn(current.wide);
    if (!held) return better;
    // Its first loose cards may come with this very resize: they still need a number for a row.
    if (ranked && better.scale < FAR) return { scale: held.scale, choice: { ...current, columns: current.columns || held.choice.columns } };
    if (better.scale >= held.scale * SWITCH || held.scale < WHOLE && better.scale >= WHOLE) return better;
    // It may still get the card with more room for its title in the same places.
    const wider = cards.wide && current.compact && !current.wide ? asDrawn(true) : undefined;
    return wider && wider.scale >= held.scale * WIDER ? wider : held;
  };
  const both = (sides: boolean) => [biggest(true, false, sides), ...(cards.wide ? [biggest(true, true, sides)] : [])] as [Option, Option?];
  const [small, wide] = both(false);
  let compact = wide && wide.scale >= small.scale * WIDER ? wide : small;
  if (o.beside) {
    // Standing beside must cost neither the plan its size nor a title its room: with a smaller scale or a narrower card they stay below.
    const cardOf = (option: Option) => sizeOf(cards, option.choice).width, below = compact;
    for (const option of both(true)) if (option?.choice.beside && option.scale >= below.scale && cardOf(option) >= cardOf(below) && (compact === below || option.scale * cardOf(option) > compact.scale * cardOf(compact))) compact = option;
  }
  compact = settled(compact);
  const full = settled(biggest(false, false, !!o.beside));
  // Full cards while their text stays readable; compact ones in a narrow frame, or where they let the whole plan be read at once.
  const limit = o.full * (current ? current.compact ? 1.1 : .9 : 1);
  return (full.scale < limit && (room.width < o.narrow || compact.scale >= (o.compact ?? WHOLE)) ? compact : full).choice;
}

/** The box of a plan that runs down with its loose cards beside it: as few columns of them as its length has room for. */
function besideOf(loose: number, breadth: number, length: number, size: CardSize) {
  const gap = size.side.down, columns = Math.ceil(loose / Math.max(1, Math.floor((length + gap) / (size.height + gap))));
  return { columns, width: breadth + size.step.across + columns * (size.width + gap) - gap, height: Math.max(length, Math.ceil(loose / columns) * (size.height + gap) - gap) };
}

/** A plan without prerequisites: rows in list order, with the number of columns that shows it largest. */
function gridChoice(count: number, room: { width: number; height: number }, size: CardSize, compact: boolean, wide: boolean) {
  const gap = size.side.down;
  let best: { scale: number; columns: number; rows: number; odd: number } | null = null;
  for (let columns = 1; columns <= Math.min(count, 60); columns++) {
    const rows = Math.ceil(count / columns), width = columns * size.width + (columns - 1) * gap, height = rows * size.height + (rows - 1) * gap;
    const scale = Math.min(size.max, room.width / width, room.height / height);
    // Among equally large ones, the shape nearest the frame's, with few empty places.
    const odd = Math.abs(Math.log(width / height / (room.width / room.height))) + (columns * rows - count) * .15;
    if (!best || scale > best.scale * 1.01 || scale > best.scale * .99 && odd < best.odd) best = { scale, columns, rows, odd };
  }
  const { scale, columns, rows } = best!;
  const side = gap + shared(room.width / scale - columns * size.width - (columns - 1) * gap, columns - 1, size.height * .45);
  const step = gap + shared(room.height / scale - rows * size.height - (rows - 1) * gap, rows - 1, size.height * .45);
  return { scale, choice: { direction: 'down' as const, compact, wide, columns, step, side } };
}

/** Every card anew: steps centred, then drawn towards the cards they are linked to so that arrows run straight where they can. */
function spread(base: MapLayout, ranked: Ranked, choice: Choice, size: CardSize) {
  const down = choice.direction === 'down', card = down ? size.width : size.height, { rows, up } = ranked;
  const breadth = Math.max(...rows.map(row => breadthOf(row, card, size.lane, choice.side)));
  const centre = new Map<string, number>();
  for (const row of rows) {
    let at = (breadth - breadthOf(row, card, size.lane, choice.side)) / 2;
    for (const node of row) { const own = node.via ? size.lane : card; centre.set(node.id, at + own / 2); at += own + choice.side; }
  }
  const mean = (ids: readonly string[] | undefined) => ids?.length ? ids.reduce((n, id) => n + centre.get(id)!, 0) / ids.length : null;
  for (const [pass, both] of [false, false, true, true].entries()) for (let k = 0; k < rows.length; k++) {
    const row = rows[pass % 2 ? rows.length - 1 - k : k]!;
    const want = row.map(({ id }) => {
      const before = mean(up.get(id)), after = mean(ranked.down.get(id)), own = centre.get(id)!;
      const near = pass % 2 ? after ?? (both ? before : null) : before ?? (both ? after : null);
      const aim = both && before !== null && after !== null ? (before + after) / 2 : near ?? own;
      // A card without a link keeps to the middle of its step rather than drifting to an end.
      return aim;
    });
    settle(row, want, card, size.lane, choice.side, breadth).forEach((x, n) => centre.set(row[n]!.id, x));
  }
  const across = new Map(rows.flatMap(row => row.filter(node => !node.via).map(({ id }) => [id, Math.round(centre.get(id)! - card / 2)] as const)));
  const lanes = new Map([...ranked.lanes].map(([key, path]) => [key, path.map(id => centre.get(id)!)]));
  // Nothing sits at the start of every step after the pull: close that margin.
  const least = Math.min(...across.values());
  if (least > 0) { for (const [id, x] of across) across.set(id, x - least); for (const path of lanes.values()) path.forEach((x, n) => { path[n] = x - least; }); }
  return { across, lanes: routed(base, across, lanes, card, choice.side) };
}

/** The plan changed while its map is drawn: cards that stay on their step keep their place; the others take the nearest free one. */
function extend(base: MapLayout, linked: ReadonlySet<string>, old: Kept, choice: Choice, size: CardSize) {
  const card = choice.direction === 'down' ? size.width : size.height, gap = choice.side;
  const across = new Map<string, number>(), stepOf = (id: string) => base.positions.get(id)!.column;
  const taken = new Map<number, number[]>();
  const put = (id: string, x: number) => { across.set(id, x); const step = stepOf(id), row = taken.get(step); if (row) row.push(x); else taken.set(step, [x]); };
  const waiting = base.order.filter(id => {
    if (!linked.has(id)) return false;
    const x = old.across.get(id);
    if (x === undefined || old.base.positions.get(id)?.column !== stepOf(id)) return true;
    put(id, x); return false;
  });
  const links = new Map<string, string[]>();
  for (const [a, b] of base.edges) for (const [id, other] of [[a, b], [b, a]] as const) { const list = links.get(id); if (list) list.push(other); else links.set(id, [other]); }
  waiting.sort((a, b) => stepOf(a) - stepOf(b)); // stable: list order within a step
  for (const id of waiting) {
    const near = (links.get(id) ?? []).flatMap(other => across.get(other) ?? []);
    const want = Math.max(0, Math.round(near.length ? near.reduce((n, x) => n + x, 0) / near.length : old.across.get(id) ?? 0));
    const row = taken.get(stepOf(id)) ?? [], free = (x: number) => x >= 0 && row.every(other => Math.abs(other - x) >= card + gap);
    const places = [want, 0, ...row.flatMap(x => [x - card - gap, x + card + gap])].filter(free);
    put(id, places.reduce((best, x) => Math.abs(x - want) < Math.abs(best - want) ? x : best));
  }
  return { across, lanes: routed(base, across, new Map(), card, gap) };
}

/** A lane for every long arrow that has none: past each step in between through the nearest gap, or around a very large plan. */
function routed(base: MapLayout, across: ReadonlyMap<string, number>, lanes: Map<string, number[]>, card: number, gap: number) {
  const stepOf = (id: string) => base.positions.get(id)!.column;
  const open = base.edges.filter(([a, b]) => stepOf(b) - stepOf(a) > 1 && !lanes.has(edgeKey(a, b)));
  if (!open.length) return lanes;
  const around = open.reduce((n, [a, b]) => n + stepOf(b) - stepOf(a) - 1, 0) > LANE_LIMIT;
  const rows = new Map<number, number[]>(), used = new Map<string, number>();
  if (!around) for (const [id, x] of across) { const step = stepOf(id), row = rows.get(step); if (row) row.push(x); else rows.set(step, [x]); }
  for (const row of rows.values()) row.sort((a, b) => a - b);
  open.forEach(([a, b], n) => {
    const first = stepOf(a), last = stepOf(b), from = across.get(a)! + card / 2, to = across.get(b)! + card / 2;
    // One straight run beside the plan, at one of a few distances.
    if (around) { const x = -gap / 2 - (n % 4) * 3; lanes.set(edgeKey(a, b), [x, x]); return; }
    let at = from;
    lanes.set(edgeKey(a, b), Array.from({ length: last - first - 1 }, (_, k) => {
      const step = first + 1 + k, row = rows.get(step) ?? [], want = at + (to - at) / (last - step + 1);
      const inside = row.findIndex(x => want > x - gap / 2 && want < x + card + gap / 2);
      if (inside < 0) return at = want;
      let before = inside, after = inside;
      // A gap that is only just wide enough to part two cards still takes an arrow.
      while (before > 0 && row[before]! - row[before - 1]! - card < 8) before--;
      while (after < row.length - 1 && row[after + 1]! - row[after]! - card < 8) after++;
      const lower = row[before]! - gap / 2, upper = row[after]! + card + gap / 2, x = want - lower < upper - want ? lower : upper;
      const key = `${step}:${Math.round(x)}`, count = used.get(key) ?? 0;
      used.set(key, count + 1);
      return at = x + (count % 2 ? 1 : -1) * Math.min(gap / 2 - 5, Math.ceil(count / 2) * 5);
    }));
  });
  return lanes;
}

function finish(base: MapLayout, placed: { across: ReadonlyMap<string, number>; lanes: ReadonlyMap<string, readonly number[]> }, loose: readonly string[], choice: Choice, size: CardSize): MapLayout {
  const down = choice.direction === 'down', { across } = placed, positions = new Map<string, Slot>();
  const metrics: CardMetrics = { width: size.width, height: size.height, columnGap: down ? choice.side : choice.step, rowGap: down ? choice.step : choice.side };
  const deep = (down ? size.height : size.width) + choice.step;
  const place = (id: string, x: number, y: number) => { const { column, row } = base.positions.get(id)!; positions.set(id, Object.freeze({ column, row, x, y })); };
  let width = 0, height = 0;
  for (const id of base.order) {
    const side = across.get(id); if (side === undefined) continue;
    const step = base.positions.get(id)!.column * deep, x = down ? side : step, y = down ? step : side;
    place(id, x, y); width = Math.max(width, x + size.width); height = Math.max(height, y + size.height);
  }
  if (loose.length) {
    const alone = !positions.size, gapX = alone ? choice.side : size.side.down, gapY = alone ? choice.step : size.side.down;
    const columns = Math.min(choice.columns, loose.length), own = columns * (size.width + gapX) - gapX, beside = !alone && !!choice.beside;
    // Beside the plan they start past the lanes that run outside its cards, so no arrow passes behind them.
    const edge = beside ? Math.round(Math.max(width, ...[...placed.lanes.values()].flat().map(x => x + size.lane / 2))) : 0;
    const top = alone || beside ? 0 : height + size.step.down, left = beside ? edge + size.step.across : Math.max(0, Math.round((width - own) / 2));
    loose.forEach((id, n) => place(id, left + (n % columns) * (size.width + gapX), top + Math.floor(n / columns) * (size.height + gapY)));
    width = Math.max(width, left + own); height = Math.max(height, top + Math.ceil(loose.length / columns) * (size.height + gapY) - gapY);
  }
  return Object.freeze({ ...base, key: JSON.stringify([base.key, choice]), positions, metrics: Object.freeze(metrics), direction: choice.direction, compact: choice.compact, lanes: placed.lanes, width, height });
}

/** The lane of a long arrow: where it passes each step in between, across the direction of the map. */
export const laneOf = (layout: MapLayout, from: string, to: string): readonly number[] => layout.lanes?.get(edgeKey(from, to)) ?? [];
