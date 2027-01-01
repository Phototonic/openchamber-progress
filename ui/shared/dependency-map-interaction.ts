// Frame-owned reading/interaction state. No DOM, timers, storage or animation.
import { laneOf } from './dependency-map-arrange.ts';
import { arrowsAmong, arrowsThen, isSettled, anchorSelection, neighbour, relations, type MapLayout, type Transform } from './dependency-map-layout.ts';
import type { MapMoment } from './dependency-map-reading.ts';
import { statusMatch, type ItemView, type StatusFilter } from './model.ts';
import type { InterfaceLanguage } from './i18n.ts';
import { formatCount } from './format.ts';

export type MapAnnouncement =
  | { kind: 'selection'; title: string; status: ItemView['status']; needsYou?: boolean; guidance: boolean; ready: boolean; skipped: boolean; up: number; down: number; hidden: number }
  | { kind: 'selected-removed' | 'focused-removed' | 'list-removed' | 'current' | 'cleared' }
  | { kind: 'filters' | 'fit'; count: number };
const ANNOUNCEMENTS = {
  en: {
    'selected-removed': 'The selected task is no longer recorded. Moved to the next available map target.',
    'focused-removed': 'The focused task is no longer recorded. Moved to the next available map target.',
    'list-removed': 'That list task is no longer recorded in this map.',
    current: 'Focused current work; active filters unchanged.',
    cleared: 'Selection cleared.',
    filters: (n: number, tasks: string) => `${n} ${tasks} shown. Layout unchanged.`,
    fit: (n: number, tasks: string) => `Fit all: ${n} visible ${tasks}; active filters unchanged.`,
    needsYou: 'Needs you', working: 'In progress', blocked: 'Blocked', ready: 'Ready, recorded prerequisites only',
    skipped: 'Waiting on a skipped recorded prerequisite', waiting: 'Waiting on recorded prerequisites',
    reported: { pending: 'Not started', working: 'In progress', blocked: 'Blocked', done: 'Done', skipped: 'Skipped' },
    selection: (m: Extract<MapAnnouncement, { kind: 'selection' }>, state: string, up: string, down: string, hidden: string) => `${m.title}. ${state}. ${m.up} direct ${up}; ${m.down} direct ${down}.${m.hidden ? ` ${m.hidden} ${hidden} hidden by filters.` : ''}`,
    tasks: ['task', 'tasks', 'tasks', 'tasks'], prerequisites: ['prerequisite', 'prerequisites', 'prerequisites', 'prerequisites'], dependents: ['dependent', 'dependents', 'dependents', 'dependents'], relationships: ['relationship', 'relationships', 'relationships', 'relationships'],
  },
  ru: {
    'selected-removed': 'Выбранная задача больше не записана. Фокус перенесён на следующий доступный элемент карты.',
    'focused-removed': 'Задача в фокусе больше не записана. Фокус перенесён на следующий доступный элемент карты.',
    'list-removed': 'Эта задача из списка больше не записана на карте.',
    current: 'Показана текущая работа; действующие фильтры не изменены.',
    cleared: 'Выбор снят.',
    filters: (n: number, tasks: string) => `Показано: ${formatCount(n, 'ru')} ${tasks}. Расположение не изменено.`,
    fit: (n: number, tasks: string) => `Вся карта: ${formatCount(n, 'ru')} ${tasks} в поле зрения; действующие фильтры не изменены.`,
    needsYou: 'Нужно ваше участие', working: 'В работе', blocked: 'Заблокирована', ready: 'Готова, только по записанным зависимостям',
    skipped: 'Ожидает пропущенную записанную зависимость', waiting: 'Ожидает записанные зависимости',
    reported: { pending: 'Не начата', working: 'В работе', blocked: 'Заблокирована', done: 'Выполнена', skipped: 'Пропущена' },
    selection: (m: Extract<MapAnnouncement, { kind: 'selection' }>, state: string, up: string, down: string, hidden: string) => `${m.title}. ${state}. Прямые записанные зависимости: ${m.up} ${up}; прямые зависимые задачи: ${m.down} ${down}.${m.hidden ? ` Фильтрами скрыто: ${m.hidden} ${hidden}.` : ''}`,
    tasks: ['задача', 'задачи', 'задач', 'задачи'], prerequisites: ['зависимость', 'зависимости', 'зависимостей', 'зависимости'], dependents: ['задача', 'задачи', 'задач', 'задачи'], relationships: ['связь', 'связи', 'связей', 'связи'],
  },
  'zh-CN': {
    'selected-removed': '所选任务已无记录。已移至下一个可用的依赖图目标。',
    'focused-removed': '焦点所在任务已无记录。已移至下一个可用的依赖图目标。',
    'list-removed': '列表中的该任务在此依赖图中已无记录。',
    current: '已聚焦当前工作，当前筛选条件不变。',
    cleared: '已清除选择。',
    filters: (n: number, tasks: string) => `显示 ${formatCount(n, 'zh-CN')} ${tasks}。布局不变。`,
    fit: (n: number, tasks: string) => `全部适配：${formatCount(n, 'zh-CN')} ${tasks}可见；当前筛选条件不变。`,
    needsYou: '需要你处理', working: '进行中', blocked: '受阻', ready: '已就绪，仅依据已记录的前置任务',
    skipped: '等待已跳过的已记录前置任务', waiting: '等待已记录的前置任务',
    reported: { pending: '未开始', working: '进行中', blocked: '受阻', done: '已完成', skipped: '已跳过' },
    selection: (m: Extract<MapAnnouncement, { kind: 'selection' }>, state: string, up: string, down: string, hidden: string) => `${m.title}。${state}。${m.up} 个直接${up}；${m.down} 个直接${down}。${m.hidden ? ` ${m.hidden} 个${hidden}被筛选条件隐藏。` : ''}`,
    tasks: ['个任务', '个任务', '个任务', '个任务'], prerequisites: ['前置任务', '前置任务', '前置任务', '前置任务'], dependents: ['后续任务', '后续任务', '后续任务', '后续任务'], relationships: ['关系', '关系', '关系', '关系'],
  },
} satisfies Record<InterfaceLanguage, AnnouncementCatalog>;
// Explicit shape keeps both local catalogs complete without fixing their literal values.
type AnnouncementCatalog = {
  'selected-removed': string; 'focused-removed': string; 'list-removed': string; current: string; cleared: string;
  filters: (n: number, tasks: string) => string; fit: (n: number, tasks: string) => string;
  needsYou: string; working: string; blocked: string; ready: string; skipped: string; waiting: string;
  reported: Record<ItemView['status'], string>;
  selection: (m: Extract<MapAnnouncement, { kind: 'selection' }>, state: string, up: string, down: string, hidden: string) => string;
  tasks: string[]; prerequisites: string[]; dependents: string[]; relationships: string[];
};
export function mapAnnouncementText(m: MapAnnouncement, language: InterfaceLanguage = 'en'): string {
  const c = ANNOUNCEMENTS[language];
  const word = (n: number, forms: string[]) => forms[({ one: 0, few: 1, many: 2, other: 3 } as Record<string, number>)[new Intl.PluralRules(language).select(n)] ?? 3];
  if (m.kind === 'filters' || m.kind === 'fit') return c[m.kind](m.count, word(m.count, c.tasks));
  if (m.kind !== 'selection') return c[m.kind];
  const state = m.status === 'working' ? c.working : m.status === 'blocked' ? m.needsYou ? c.needsYou : c.blocked : m.status === 'pending' && m.guidance ? m.ready ? c.ready : m.skipped ? c.skipped : c.waiting : c.reported[m.status];
  return c.selection(m, state, word(m.up, c.prerequisites), word(m.down, c.dependents), word(m.hidden, c.relationships));
}

// Fit all must admit even a 1,000-card chain in a narrow rail. Readable initial framing is
// separate from this intentionally tiny overview limit; it falls back to a current-work card.
// The board and single-row touch maps cap automatic framing at `fit` (100%).
// Explicit zoom can still magnify cards up to `max`.
export const MAP_ZOOM = Object.freeze({ min: 0.0001, max: 2, threshold: 0.7, readable: 0.8, step: 1.2, fit: 1 });
/**
 * Touch gestures (pointerType touch only; mouse and pen keep the desktop rules). `slop`: CSS px a
 * finger may wander before a press becomes a pan (a tap stays a tap). `pinchMin`: the lowest zoom a
 * pinch reaches on its own (Fit all and the zoom controls may already be lower; a pinch never zooms
 * further out from there). `readable`: the initial-framing zoom for a coarse pointer, where 75% card
 * text is too small to read at arm's length.
 */
export const MAP_TOUCH = Object.freeze({ slop: 10, pinchMin: 0.1, readable: 1 });
/** `foot`: how much of the height below stays free of a framed plan, because something will soon take it. */
export interface MapViewport { width: number; height: number; foot?: number }
const aboveFoot = ({ width, height, foot = 0 }: MapViewport): MapViewport => ({ width, height: height - foot });
export interface MapPoint { x: number; y: number }
export interface MapInteractionInput {
  /** Use mapReadingKey(claim), including authority/scope/cleanup; never just a plan ID. */
  identity: string;
  layout: MapLayout;
  items: readonly ItemView[];
  /** Tasks a completion preview takes as done: Fit includes the arrows that are drawn for it. */
  assumed?: readonly string[];
  /** On a map with supplied states: the cards that free what waits for them, skipped ones too. Without it only what is done does. */
  settled?: readonly string[];
  /** Current active-picture working and ready tasks, in stored order. Empty for historical pictures. */
  working: readonly string[];
  /** Shared main-session blocker predicate; never category-only or host activity inference. */
  needsYou?: readonly string[];
  ready: readonly string[];
  /** False for superseded pictures: pending handoffs wait for the matched current picture. */
  current?: boolean;
  /** False while the canvas has not been on screen yet: every paint opens it anew, for the work and the size of that moment. */
  seen?: boolean;
  /** False for closed/superseded plans: no readiness recommendation. */
  guidance?: boolean;
  viewport: MapViewport;
  status: StatusFilter;
  /** Highest zoom that framing may choose (Fit all, Focus current work, initial entry). Defaults to `MAP_ZOOM.max`. */
  framingMax?: number;
  /** Margin in CSS px that Fit all and the whole-plan opening leave around the cards. Default 16. */
  framingInset?: number;
  /** Lowest zoom initial framing / Focus current work accept before centring one card instead. Default
   * `MAP_ZOOM.readable`; a coarse-pointer frame passes `MAP_TOUCH.readable`. Presentation only. */
  readable?: number;
  /** Lowest zoom at which the opening view may show the whole plan instead of the current work. */
  overview?: number;
  /** A plan that is not shown whole opens on whole cards, even where that means a smaller zoom or another place than its middle. */
  wholeCards?: boolean;
}
export interface MapInteractionState {
  readonly identity: string | null;
  readonly transform: Readonly<Transform>;
  readonly selected: string | null;
  readonly roving: string | null;
  readonly status: StatusFilter;
  readonly group: string | null;
  readonly following?: boolean;
  /** The opening view is settled: framed with a current picture in a canvas that has been on screen, or the reader has taken the view over. */
  readonly initialFramingDone: boolean;
  readonly active: boolean;
  readonly generation: number;
  readonly dragging: number | null;
  /** The second finger of an active touch pinch (its capture is rebound like `dragging`), else null. */
  readonly pinching: number | null;
}
/** Commands are action-local, not retained messages to replay on paint. Viewport commands should
 * update only the world transform, coalesced by the binding's requestAnimationFrame. Capture must
 * be rebound to a replacement viewport while state.dragging is non-null. No animation is required. */
export type MapInteractionCommand =
  | { type: 'viewport'; transform: Transform }
  | { type: 'selection'; id: string | null }
  | { type: 'filters'; status: StatusFilter; group: string | null }
  | { type: 'announce'; text: string; message?: MapAnnouncement }
  | { type: 'focus'; id: string | null; generation: number; reveal?: boolean }
  | { type: 'capture'; pointerId: number; capture: boolean }
  | { type: 'list'; id: string | null };
export type MapInteractionEvent =
  | { type: 'canvas-focus'; id: string | null }
  | { type: 'select'; id: string; focus?: boolean }
  | { type: 'relation'; id: string }
  | { type: 'key'; key: string; canvas: boolean; modified?: boolean; editable?: boolean }
  | { type: 'fit' | 'current' | 'follow' }
  /** The details' close control: the same clear-selection action as a background click. */
  | { type: 'clear' }
  | { type: 'zoom'; factor: number; point?: MapPoint }
  | { type: 'pan'; x: number; y: number }
  | { type: 'filters'; status?: StatusFilter; group?: string | null }
  /**
   * `touch`: a finger (pointerType touch). A finger may also start on a card: it pans once it moves
   * past `MAP_TOUCH.slop`, otherwise the card's own click selects and nothing is cleared. A second
   * finger turns the gesture into a pinch. `origin`: the canvas's client top-left, so a pinch zooms
   * around the point between the fingers. Mouse/pen (`touch` absent) keep the desktop rules.
   */
  | { type: 'pointer-down'; pointerId: number; point: MapPoint; background: boolean; primary: boolean; touch?: boolean; origin?: MapPoint }
  | { type: 'pointer-move'; pointerId: number; point: MapPoint }
  | { type: 'pointer-end'; pointerId: number; point?: MapPoint; cancelled?: boolean }
  /** Any new press in the frame, before its own pointer-down: an earlier tap can no longer own a click. */
  | { type: 'press' }
  /** A pointer's click. `background`: it reached the canvas background. Handled means: it must activate nothing else. */
  | { type: 'click'; pointerId?: number; background: boolean };

export function zoomAt(t: Readonly<Transform>, factor: number, point: MapPoint): Transform {
  if (!Number.isFinite(factor) || factor <= 0 || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return { ...t };
  const zoom = Math.max(MAP_ZOOM.min, Math.min(MAP_ZOOM.max, t.zoom * factor));
  const ratio = zoom / t.zoom;
  return { x: point.x - (point.x - t.x) * ratio, y: point.y - (point.y - t.y) * ratio, zoom };
}

/** These cards as large as they fit. `arrows`: those whose lanes outside the cards fit too, for a view of the whole plan. */
export function fitProjection(layout: MapLayout, ids: readonly string[], viewport: MapViewport, inset = 16, max: number = MAP_ZOOM.max, arrows: MapLayout['edges'] = []): Transform {
  const slots = ids.flatMap(id => { const p = layout.positions.get(id); return p ? [p] : []; });
  if (!slots.length) return { x: inset, y: inset, zoom: 1 };
  const lanes = arrows.flatMap(([from, to]) => laneOf(layout, from, to));
  const beyond = (at: 'x' | 'y') => lanes.length && (layout.direction === 'down') === (at === 'x') ? [lanes.reduce((a, b) => Math.min(a, b)), lanes.reduce((a, b) => Math.max(a, b))] : [Infinity, -Infinity];
  const [farLeft, farRight] = beyond('x'), [farTop, farBottom] = beyond('y');
  const left = Math.min(farLeft!, ...slots.map(p => p.x)), top = Math.min(farTop!, ...slots.map(p => p.y));
  const width = Math.max(farRight!, Math.max(...slots.map(p => p.x)) + layout.metrics.width) - left;
  const height = Math.max(farBottom!, Math.max(...slots.map(p => p.y)) + layout.metrics.height) - top;
  const zoom = Math.max(MAP_ZOOM.min, Math.min(max, MAP_ZOOM.max, (viewport.width - 2 * inset) / width, (viewport.height - 2 * inset) / height));
  return { x: (viewport.width - width * zoom) / 2 - left * zoom, y: (viewport.height - height * zoom) / 2 - top * zoom, zoom };
}
/**
 * The current-work frame: `target` (a card or a group) at `zoom`, held to the plan's own content so the
 * view never shows empty canvas beyond it. On an axis where the content with its framing margin fits the
 * room, all of it is centred. On an axis where it does not, the target is centred, clear of the edge fade, and then
 * the view is clamped so the content's edge meets the margin rather than leaving a band. `shown` is the visible cards, the same set Fit uses.
 */
export function clampedFrame(layout: MapLayout, shown: readonly string[], target: readonly string[], room: MapViewport, zoom: number, inset = 16): Transform {
  const bounds = (ids: readonly string[]) => {
    let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
    for (const id of ids) {
      const p = layout.positions.get(id); if (!p) continue;
      left = Math.min(left, p.x); top = Math.min(top, p.y); right = Math.max(right, p.x + layout.metrics.width); bottom = Math.max(bottom, p.y + layout.metrics.height);
    }
    return { left, top, right, bottom };
  };
  const content = bounds(shown), card = bounds(target);
  if (!Number.isFinite(content.left) || !Number.isFinite(card.left)) return { x: inset, y: inset, zoom };
  const place = (size: number, lo: number, hi: number, wanted: number) => {
    const span = (hi - lo) * zoom;
    if (span + 2 * inset <= size) return (size - span) / 2 - lo * zoom;
    return Math.max(size - inset - hi * zoom, Math.min(inset - lo * zoom, wanted));
  };
  return {
    zoom,
    x: place(room.width, content.left, content.right, room.width / 2 - ((card.left + card.right) / 2) * zoom),
    y: place(room.height, content.top, content.bottom, room.height / 2 - ((card.top + card.bottom) / 2) * zoom),
  };
}
/**
 * The current-work frame with room round the cards: where a card would end just inside an edge or lose only a sliver to it, the
 * view moves by the little that frees it, or else is drawn up to 10% smaller (never under `least`). The target stays whole.
 */
export function openingFrame(layout: MapLayout, shown: readonly string[], target: readonly string[], room: MapViewport, zoom: number, least = zoom, inset = 16): Transform {
  const slots = shown.flatMap(id => layout.positions.get(id) ?? []), aim = target.flatMap(id => layout.positions.get(id) ?? []);
  const axes = [['x', 'width', 'y', 'height'], ['y', 'height', 'x', 'width']] as const;
  /** Moves `t` along one axis; returns how many cards still stand too near an edge. */
  const settle = (t: Transform, [at, size, across, breadth]: (typeof axes)[number]) => {
    const length = layout.metrics[size] * t.zoom, wide = layout.metrics[breadth] * t.zoom, end = room[size];
    const starts = [...new Set(slots.filter(slot => { const start = t[across] + slot[across] * t.zoom; return start + wide > 0 && start < room[breadth]; }).map(slot => t[at] + slot[at] * t.zoom))];
    const close = (edge: number) => edge > -inset && edge < inset * .75;
    const near = (by: number) => starts.filter(start => close(start + by) || close(end - start - length - by)).length;
    const held = aim.map(slot => t[at] + slot[at] * t.zoom).filter(start => start >= inset - .5 && start + length <= end - inset + .5);
    const edges = slots.map(slot => t[at] + slot[at] * t.zoom), first = Math.min(...edges), last = Math.max(...edges) + length;
    // Never past the plan's own edge, and never at the cost of the cards this view is for.
    const allowed = (by: number) => (by <= 0 || first + by <= inset + .5) && (by >= 0 || last + by >= end - inset - .5) && held.every(start => start + by >= inset - .5 && start + length + by <= end - inset + .5);
    let best = 0, left = near(0);
    if (left) for (const by of starts.flatMap(start => [...close(start) ? [inset - start] : [], ...close(end - start - length) ? [end - inset - length - start] : []]).sort((a, b) => Math.abs(a) - Math.abs(b))) {
      const count = allowed(by) ? near(by) : Infinity;
      if (count < left) { best = by; left = count; }
    }
    t[at] += best;
    return left;
  };
  let chosen: Transform | null = null, fewest = Infinity;
  for (const part of [1, .95, .9]) {
    if (part < 1 && zoom * part < least - .001) break;
    const t = { ...clampedFrame(layout, shown, target, room, zoom * part, inset) }, left = settle(t, axes[0]) + settle(t, axes[1]);
    if (left < fewest) { chosen = t; fewest = left; }
    if (!left) break;
  }
  return chosen!;
}
/**
 * A part of a plan that cannot be shown whole, without half cards: the zoom from `most` down to `least` and the place at which no
 * card, or else the least of them, stands across the frame's edge. The first of `target` is always whole; then as many of the others and as many
 * cards as can be. Only places near the target are weighed, so a very large plan costs no more than a look at each card.
 */
export function wholeCardsFrame(layout: MapLayout, shown: readonly string[], target: readonly string[], room: MapViewport, most: number, least: number, inset = 16): Transform {
  const slots = shown.flatMap(id => layout.positions.get(id) ?? []), aim = layout.positions.get(target[0] ?? '');
  const first = clampedFrame(layout, shown, target.slice(0, 1), room, most, inset);
  if (!aim || !slots.length) return first;
  const wanted = new Set(target.flatMap(id => layout.positions.get(id) ?? [])), axes = [['x', 'width'], ['y', 'height']] as const;
  let chosen = first, best: number[] | null = null;
  for (let step = 0; step <= 20; step++) {
    const zoom = most - (most - least) * step / 20, start = clampedFrame(layout, shown, target.slice(0, 1), room, zoom, inset);
    if (step && most === least) break;
    const places = axes.map(([at, size]) => {
      const length = layout.metrics[size] * zoom, end = room[size], lines = [...new Set(slots.map(slot => slot[at] * zoom))];
      const low = Math.min(...lines), high = Math.max(...lines) + length;
      if (high - low + 2 * inset <= end) return [start[at]];
      // Never far past the plan's own edge, and always with the wanted card whole.
      const own = aim[at] * zoom, least = Math.max(end - inset * 2 - high, inset / 2 - own), greatest = Math.min(inset * 2 - low, end - inset / 2 - own - length);
      // A card just inside an edge, or just past it.
      const all = lines.flatMap(line => [inset - line, end - inset - length - line, -length - 2 - line, end + 2 - line]).map(place => Math.max(least, Math.min(greatest, place)));
      return [start[at], ...[...new Set(all)].sort((a, b) => Math.abs(a - start[at]) - Math.abs(b - start[at])).slice(0, 28)];
    });
    const width = layout.metrics.width * zoom, height = layout.metrics.height * zoom;
    for (const x of places[0]!) {
      const across = slots.filter(slot => slot.x * zoom + x + width > 0 && slot.x * zoom + x < room.width);
      for (const y of places[1]!) {
        let cut = 0, whole = 0, near = 0;
        for (const slot of across) {
          const left = slot.x * zoom + x, top = slot.y * zoom + y;
          if (top + height <= 0 || top >= room.height) continue;
          const seen = (Math.min(left + width, room.width) - Math.max(left, 0)) / width * (Math.min(top + height, room.height) - Math.max(top, 0)) / height;
          // A sliver at an edge is little beside a card cut in half.
          // A whole card whose border lies in the edge fade looks a little cut as well.
          if (Math.min(left, top, room.width - left - width, room.height - top - height) < inset / 2 - .5) cut += .03;
          if (seen < .999) { cut += Math.min(seen, 1 - seen); continue; }
          whole++; if (wanted.has(slot)) near++;
        }
        const score = [-Math.round(cut * 10), near, whole];
        const at = best ? score.findIndex((n, i) => n !== best![i]) : 0;
        if (at >= 0 && (!best || score[at]! > best[at]!)) { best = score; chosen = { zoom, x, y }; }
      }
    }
  }
  return chosen;
}
/** The smallest zoom a part of a plan opens at: with the whole out of reach, its text matters more than a few more cards. */
const PART_LEAST = .85;
/** CSS px of a card that panning and zooming keep in view on each axis (a smaller card stays whole). */
export const MAP_REACH = 48;
/**
 * The shift that brings the plan back within reach, or null when it already is: a card shows by `MAP_REACH` in
 * `room`, or cards continue on both sides of the view (a gap between cards, which panning may cross).
 */
export function outOfReach(layout: MapLayout, shown: readonly string[], t: Readonly<Transform>, room: { width: number; height: number }): MapPoint | null {
  const width = layout.metrics.width * t.zoom, height = layout.metrics.height * t.zoom;
  const reachX = Math.min(MAP_REACH, width, room.width), reachY = Math.min(MAP_REACH, height, room.height);
  let shift: MapPoint | null = null, left = false, right = false, above = false, below = false;
  for (const id of shown) {
    const slot = layout.positions.get(id); if (!slot) continue;
    const x = t.x + slot.x * t.zoom, y = t.y + slot.y * t.zoom;
    const to: MapPoint = { x: Math.max(reachX - width - x, Math.min(0, room.width - reachX - x)), y: Math.max(reachY - height - y, Math.min(0, room.height - reachY - y)) };
    // Rounding at the exact limit is not a loss of the card.
    if (Math.abs(to.x) < .01 && Math.abs(to.y) < .01) return null;
    if (!shift || Math.hypot(to.x, to.y) < Math.hypot(shift.x, shift.y)) shift = to;
    if (Math.abs(to.y) < .01) { if (x + width / 2 < room.width / 2) left = true; else right = true; }
    if (Math.abs(to.x) < .01) { if (y + height / 2 < room.height / 2) above = true; else below = true; }
  }
  return left && right || above && below ? null : shift;
}
/** CSS px over which cut-off content fades at an edge (matches the stylesheet). */
export const MAP_FADE = 36;
/** CSS px a focus ring or selection outline extends past a card: 2 px outline plus 2 px offset, scaled by zoom. */
export const MAP_FADE_RING = 4;
export interface MapExtent { left: number; top: number; right: number; bottom: number }
/**
 * Which edges of a `frame`-sized view fade: only while content continues past that edge (`content` is the shown cards'
 * extent). An edge clears while a card in `keep` (the focused and the selected card) is visible in the frame and its box,
 * padded by the ring it draws, reaches that edge's strip, so a focus ring or selection outline is never dimmed. Pure: no DOM.
 */
export function mapFade(t: Readonly<Transform>, content: MapExtent, frame: { width: number; height: number }, keep: readonly { x: number; y: number }[], card: { width: number; height: number }): Record<keyof MapExtent, boolean> {
  const { width, height } = frame, pad = MAP_FADE_RING * Math.max(1, t.zoom);
  const fade = {
    left: t.x + content.left * t.zoom < -.5, right: t.x + content.right * t.zoom > width + .5,
    top: t.y + content.top * t.zoom < -.5, bottom: t.y + content.bottom * t.zoom > height + .5,
  };
  for (const slot of keep) {
    const top = t.y + slot.y * t.zoom - pad, bottom = top + card.height * t.zoom + 2 * pad;
    const left = t.x + slot.x * t.zoom - pad, right = left + card.width * t.zoom + 2 * pad;
    if (bottom <= 0 || top >= height || right <= 0 || left >= width) continue;
    if (left < MAP_FADE) fade.left = false;
    if (right > width - MAP_FADE) fade.right = false;
    if (top < MAP_FADE) fade.top = false;
    if (bottom > height - MAP_FADE) fade.bottom = false;
  }
  return fade;
}

/** A card that is whole and this far inside the canvas is in view; one that is brought into view goes this far in, clear of the fade. */
const IN_VIEW = 8, BROUGHT_IN = 44, LIFT_INSET = 12;
/** A canvas that loses no more than this is only finding its height, and the plan is framed for it again. */
const SETTLES = 2;
/**
 * The shift, without zooming, that brings these cards into view, or null when they are. The first is the one that matters: the
 * others come along as far as they fit beside it. An axis on which they are in view already stays as it is.
 */
export function broughtIntoView(layout: MapLayout, ids: readonly string[], t: Readonly<Transform>, room: { width: number; height: number }): MapPoint | null {
  const axes = [['x', 'width'], ['y', 'height']] as const, slots = ids.flatMap(id => layout.positions.get(id) ?? []);
  if (!slots.length) return null;
  const box = { x: { lo: Infinity, hi: -Infinity }, y: { lo: Infinity, hi: -Infinity } };
  for (const slot of slots) {
    const next = axes.map(([at, size]) => { const lo = t[at] + slot[at] * t.zoom; return { lo: Math.min(box[at].lo, lo), hi: Math.max(box[at].hi, lo + layout.metrics[size] * t.zoom) }; });
    if (slot === slots[0] || axes.every(([, size], i) => next[i].hi - next[i].lo <= room[size] - 2 * IN_VIEW)) { box.x = next[0]; box.y = next[1]; }
  }
  const [x, y] = axes.map(([at, size]) => {
    const { lo, hi } = box[at], spare = room[size] - (hi - lo);
    if (lo >= IN_VIEW && hi <= room[size] - IN_VIEW) return 0;
    const inset = Math.min(BROUGHT_IN, spare / 2);
    return lo < inset ? inset - lo : room[size] - inset - hi;
  });
  return Math.abs(x) < 1 && Math.abs(y) < 1 ? null : { x, y };
}

/** What a reader does to the view or the selection. */
const TAKES_OVER: ReadonlySet<string> = new Set(['select', 'relation', 'zoom', 'pan', 'fit', 'current', 'filters', 'follow', 'clear', 'pointer-down']);

/** One instance per frame, outside the replaced root. Reconcile never announces ordinary polls. */
export class DependencyMapInteraction {
  private input: MapInteractionInput | null = null;
  private state: MapInteractionState = this.empty(0);
  // `clears`: a press that began on the background clears selection when it ends without moving.
  // `captured`: a finger on a card is captured only once it pans, so a tap keeps its native click.
  private drag: { id: number; start: MapPoint; point: MapPoint; moved: boolean; clears: boolean; slop: number; touch: boolean; captured: boolean; origin: MapPoint } | null = null;
  private pinch: { id: number; point: MapPoint } | null = null;
  private explicit: { id: string; serial: number } | null = null;
  private consumed = 0;
  private serial = 0;
  private pending: { id: string; generation: number } | null = null;
  private ownsFocus = false;
  private focusedTask: string | null = null;
  private followed: string | null = null;
  /** The view is still as Fit or the opening left it, and whether that was the whole plan. Panning, zooming or following ends it. */
  private moment: MapMoment | null = null;
  private framed: { by: 'fit' | 'current'; whole: boolean } | null = null;
  /** The work the last current picture named. */
  private work: Pick<MapInteractionInput, 'working' | 'needsYou' | 'ready' | 'guidance'> | null = null;
  /** A replay moves the view: where the reader had it, to be put back. Any move or choice of theirs ends it, and the view is theirs. */
  private tour: { home: Transform; framed: { by: 'fit' | 'current'; whole: boolean } | null; stale: boolean } | null = null;
  private sink: (command: MapInteractionCommand) => void;
  constructor(sink: (command: MapInteractionCommand) => void = () => {}) { this.sink = sink; }
  private announce(message: MapAnnouncement) { this.sink({ type: 'announce', text: mapAnnouncementText(message), message }); }
  /** The pointer of a finished background tap whose click is still to come; that click clears the selection. */
  private tap: number | null = null;
  private empty(generation: number): MapInteractionState { return { identity: null, transform: { x: 0, y: 0, zoom: 1 }, selected: null, roving: null, status: 'all', group: null, initialFramingDone: false, active: false, generation, dragging: null, pinching: null }; }
  get value(): MapInteractionState { return { ...this.state, transform: { ...this.state.transform } }; }
  get visible(): readonly string[] {
    const i = this.input; if (!i) return [];
    const byId = new Map(i.items.map(item => [item.id, item]));
    const matches = statusMatch(this.state.status);
    return i.layout.order.filter(id => {
      const task = byId.get(id); if (!task || (matches && !matches(task))) return false;
      const groups: string[] = [], seen = new Set<string>();
      for (let p = task.parentId; p && !seen.has(p); p = byId.get(p)?.parentId) { seen.add(p); if (byId.get(p)?.kind === 'group') groups.push(p); }
      return this.state.group === null || (this.state.group === '' ? groups.length === 0 : groups.includes(this.state.group));
    });
  }
  /** The arrows that are drawn now. */
  private arrows(layout: MapLayout): MapLayout['edges'] {
    const supplied = this.input?.settled && new Set(this.input.settled);
    if (supplied) return arrowsAmong(layout, new Set(this.visible), id => supplied.has(id));
    const status = new Map(this.input?.items.map(i => [i.id, i.status])), assumed = new Set(this.input?.assumed);
    const visible = new Set(this.visible), now = arrowsAmong(layout, visible, id => assumed.has(id) || isSettled(status.get(id)), id => status.get(id) === 'done');
    return this.moment ? [...new Set([...now, ...arrowsThen(layout, visible, this.moment)])] : now;
  }
  /** The earlier moment that the map shows: its arrows are drawn too. */
  showing(moment: MapMoment | null) { this.moment = moment; }
  hiddenRelations(id: string, direction: 'upstream' | 'downstream'): readonly string[] {
    const visible = new Set(this.visible); return this.input ? relations(this.input.layout, id, direction).filter(n => !visible.has(n)) : [];
  }
  /** Called even in List, before recording explicit task targets. Identity transitions forget all state. */
  identify(identity: string) {
    if (identity === this.state.identity) return;
    this.reset(); this.state = { ...this.state, identity };
  }
  reset() {
    this.tour = null; this.endDrag(); this.input = null; this.pending = null; this.explicit = null;
    this.followed = this.framed = this.work = this.moment = null;
    this.serial = this.consumed = 0; this.ownsFocus = false; this.focusedTask = null;
    this.state = this.empty(this.state.generation + 1);
  }
  /** Explicit canonical reveal/focus or pointer selection only; not passive restored focus. */
  listTarget(id: string) { if (this.state.identity) this.explicit = { id, serial: ++this.serial }; }
  /** Focus ownership must be retired when focus leaves the initiating switch/map, even while loading. */
  focusOwner(owns: boolean) { this.ownsFocus = owns; if (!owns) { this.pending = null; this.focusedTask = null; } }
  enter(ownsFocus: boolean) {
    this.ownsFocus = ownsFocus;
    this.state = { ...this.state, active: true, generation: this.state.generation + 1 };
    if (this.explicit && this.explicit.serial > this.consumed) {
      this.consumed = this.explicit.serial;
      this.pending = { id: this.explicit.id, generation: this.state.generation };
    }
  }
  leave(reveal = false) {
    const id = this.state.selected;
    this.endTour();
    this.endDrag(); this.pending = null; this.ownsFocus = false; this.focusedTask = null;
    this.followed = null;
    this.state = { ...this.state, following: false, active: false, generation: this.state.generation + 1 };
    if (reveal) this.sink({ type: 'list', id });
  }
  reconcile(next: MapInteractionInput, held = false) {
    this.identify(next.identity);
    const previous = this.input, oldOrder = previous?.layout.order ?? [];
    const { selected, roving } = this.state, oldSlot = selected ? previous?.layout.positions.get(selected) : undefined;
    this.input = next; this.state = { ...this.state, status: next.status };
    if (next.current !== false) this.work = { working: next.working, needsYou: next.needsYou, ready: next.ready, guidance: next.guidance };
    const fallbackFor = (id: string) => {
      const visible = new Set(this.visible), n = oldOrder.indexOf(id);
      return oldOrder.slice(n + 1).find(id => visible.has(id)) ?? oldOrder.slice(0, n).reverse().find(id => visible.has(id)) ?? null;
    };
    let removedRoving = false;
    if (selected && !next.layout.positions.has(selected)) {
      const fallback = fallbackFor(selected);
      this.state = { ...this.state, selected: fallback, roving: fallback };
      this.sink({ type: 'selection', id: fallback });
      if (this.ownsFocus && this.state.active && this.focusedTask === selected) { this.announce({ kind: 'selected-removed' }); this.focus(fallback); this.focusedTask = fallback; }
    } else if (roving && !next.layout.positions.has(roving)) {
      // Tab can focus the initial roving card without selecting it. Retire that target too,
      // preserving the prior-order fallback rather than silently choosing the first card.
      this.state = { ...this.state, roving: fallbackFor(roving) };
      removedRoving = true;
    }
    if (this.tour && previous && (previous.layout !== next.layout || previous.viewport.width !== next.viewport.width || previous.viewport.height !== next.viewport.height)) this.tour.stale = true;
    const changed = previous && (previous.layout !== next.layout || previous.viewport.width !== next.viewport.width || previous.viewport.height !== next.viewport.height);
    if (changed && held) {
      const slot = this.state.selected ? next.layout.positions.get(this.state.selected) : undefined, framed = this.framed;
      if (slot) { this.viewport(anchorSelection(slot, slot, this.state.transform, next.layout.metrics, next.viewport)); this.framed = framed; }
    } else if (changed && this.framed && this.state.active && next.viewport.width > 0 && next.viewport.height > 0
      && (previous.viewport.width !== next.viewport.width || previous.viewport.height !== next.viewport.height || this.framed.whole || previous.layout.direction !== next.layout.direction || previous.layout.compact !== next.layout.compact)) {
      // A view the reader has not moved since it was framed stays framed: the whole plan stays whole as the frame or the plan grows.
      const calm = this.framed.whole && previous.layout === next.layout && previous.viewport.width === next.viewport.width && previous.viewport.height - next.viewport.height > SETTLES ? this.lifted(aboveFoot(next.viewport).height) : null;
      if (calm) { const { framed } = this; this.viewport(calm); this.framed = framed; }
      else this.reframe(this.framed.by);
      const slot = this.state.selected ? next.layout.positions.get(this.state.selected) : undefined, framed = this.framed;
      if (slot) { this.viewport(anchorSelection(undefined, slot, this.state.transform, next.layout.metrics, next.viewport)); this.framed = framed; }
    } else if (changed) {
      const id = this.state.selected, slot = id ? next.layout.positions.get(id) : undefined;
      if (slot) this.viewport(anchorSelection(oldSlot, slot, this.state.transform, next.layout.metrics, next.viewport));
      // Without selection the world point at the viewport centre stays put, including resize.
      else if (previous.viewport.width !== next.viewport.width || previous.viewport.height !== next.viewport.height) this.viewport({ ...this.state.transform, x: this.state.transform.x + (next.viewport.width - previous.viewport.width) / 2, y: this.state.transform.y + (next.viewport.height - previous.viewport.height) / 2 });
    }
    const focusedOther = this.focusedTask;
    if (focusedOther && focusedOther !== selected && focusedOther !== roving && !next.layout.positions.has(focusedOther)
      && this.ownsFocus && this.state.active) {
      // A focused card that was neither selected nor roving (e.g. pointer-focused) was removed:
      // move focus once, without implying selection.
      const fallback = fallbackFor(focusedOther), slot = fallback ? next.layout.positions.get(fallback) : undefined;
      if (fallback) this.state = { ...this.state, roving: fallback };
      if (slot) this.viewport(anchorSelection(undefined, slot, this.state.transform, next.layout.metrics, next.viewport));
      this.announce({ kind: 'focused-removed' });
      this.focus(fallback); this.focusedTask = fallback;
    }
    if (removedRoving && this.ownsFocus && this.state.active && this.focusedTask === roving) {
      const fallback = this.state.roving, slot = fallback ? next.layout.positions.get(fallback) : undefined;
      if (slot) this.viewport(anchorSelection(undefined, slot, this.state.transform, next.layout.metrics, next.viewport));
      this.announce({ kind: 'focused-removed' });
      this.focus(fallback); this.focusedTask = fallback;
    }
    // Framed as it always opens, and then moved no further than a waiting target needs. A picture that is being checked names
    // no current work, and nobody has seen a canvas that was never on screen: both are framed for now, and open once that is so.
    if (this.state.active && !this.state.initialFramingDone && !this.tour && next.viewport.width > 0 && next.viewport.height > 0) {
      this.current(); this.settle(next.seen);
      // A card that got the keyboard focus meanwhile does not go out of view.
      const by = this.ownsFocus && this.focusedTask ? broughtIntoView(next.layout, [this.focusedTask], this.state.transform, next.viewport) : null;
      if (by) this.viewport({ ...this.state.transform, x: this.state.transform.x + by.x, y: this.state.transform.y + by.y });
    }
    this.consumeTarget();
    this.followWorking();
    this.rove();
  }
  /**
   * The same plan in a canvas of another size: framing and selection follow as they do on a paint. False: nothing is shown to resize.
   * `held`: the selected task's details, or the timeline of a plan that had none, came or went under the canvas. The cards stay where they are, and the selected one in view.
   */
  resize(viewport: MapViewport, held = false): boolean {
    if (!this.input || !this.state.active || this.input.viewport.width <= 0 || viewport.width <= 0 || viewport.height <= 0) return false;
    this.reconcile({ ...this.input, status: this.state.status, viewport }, held);
    return true;
  }
  /** The canvas is on screen: a view that was framed with a current picture is now the opening one. */
  settle(seen = true) { if (seen && this.input && this.input.current !== false) this.state = { ...this.state, initialFramingDone: true }; }
  /** A replay begins to lead the view. One that leads already keeps the place it began from. */
  beginTour() { if (this.state.active && this.input) this.tour ??= { home: this.state.transform, framed: this.framed, stale: false }; }
  /** The reader has the view: it stays where it is. */
  releaseTour() { this.tour = null; }
  get touring(): boolean { return this.tour !== null; }
  /** Which of these groups of cards the view has to move for, shown one after the other. */
  movesFor(groups: readonly (readonly string[])[]): boolean[] {
    let t = this.state.transform;
    return groups.map(ids => { const next = this.tour && this.viewFor(ids, t); if (next) t = next; return !!next; });
  }
  /** The view, no larger or smaller, in which these cards can be seen; null when they are in view, hidden by a filter or gone. */
  viewFor(ids: readonly string[], from: Transform = this.state.transform): Transform | null {
    const i = this.input; if (!i || i.viewport.width <= 0 || i.viewport.height <= 0) return null;
    const visible = new Set(this.visible), by = broughtIntoView(i.layout, ids.filter(id => visible.has(id)), from, i.viewport);
    return by && { ...from, x: from.x + by.x, y: from.y + by.y };
  }
  /** One step of the replay's view. False: the reader has it. */
  steer(to: Transform): boolean { if (!this.tour) return false; this.viewport(to); return true; }
  /** Where the tour goes back to: the reader's own place, or the same framing in a canvas that has changed since. */
  get home(): Transform | null {
    const { tour, state, framed } = this; if (!tour) return null;
    if (!tour.stale || !tour.framed) return tour.home;
    this.reframe(tour.framed.by);
    const home = this.state.transform;
    this.state = { ...this.state, transform: state.transform }; this.framed = framed;
    return home;
  }
  /** Puts the view back at once. Without a tour it is the reader's and stays. */
  endTour() {
    const { home, tour } = this; if (!tour || !home) return;
    this.viewport(home); this.framed = tour.framed; this.tour = null;
  }
  private followWorking() {
    const input = this.input;
    if (this.tour || !this.state.following || !input || input.current === false || !input.guidance) return;
    const visible = new Set(this.visible);
    const working = input.working.filter(id => visible.has(id));
    const target = this.followed && working.includes(this.followed) ? this.followed : working[0] ?? null;
    if (target && input.viewport.width > 0 && input.viewport.height > 0) {
      const room = input.viewport;
      this.viewport(fitProjection(input.layout, [target], room, 16, Math.max(this.state.transform.zoom, input.readable ?? MAP_ZOOM.readable)));
    }
    this.followed = target;
  }
  private consumeTarget() {
    if (!this.pending || !this.input || this.input.current === false || !this.state.active) return;
    const p = this.pending; this.pending = null;
    if (this.input.layout.positions.has(p.id)) {
      this.followed = null;
      this.state = { ...this.state, following: false };
      this.select(p.id, this.ownsFocus && p.generation === this.state.generation, true);
      this.state = { ...this.state, initialFramingDone: true };
    } else if (this.ownsFocus) this.announce({ kind: 'list-removed' });
  }
  /** The whole plan, with its arrows, in a canvas that lost some height, at the size it has and moved no further than it must; null when it is too high for that. */
  private lifted(height: number): Transform | null {
    const { layout } = this.input!, t = this.state.transform, tops = this.visible.map(id => t.y + layout.positions.get(id)!.y * t.zoom);
    const lanes = layout.direction === 'down' ? [] : this.arrows(layout).flatMap(([from, to]) => laneOf(layout, from, to)).map(y => t.y + y * t.zoom);
    const top = [...tops, ...lanes].reduce((a, b) => Math.min(a, b), Infinity), bottom = [...tops.map(y => y + layout.metrics.height * t.zoom), ...lanes].reduce((a, b) => Math.max(a, b), -Infinity), up = Math.max(0, bottom + LIFT_INSET - height);
    return tops.length && top - up >= LIFT_INSET ? { ...t, y: t.y - up } : null;
  }
  private viewport(transform: Transform) {
    const old = this.state.transform;
    if (old.x === transform.x && old.y === transform.y && old.zoom === transform.zoom) return;
    this.framed = null;
    this.state = { ...this.state, transform }; this.sink({ type: 'viewport', transform: { ...transform } });
  }
  /**
   * A pan or zoom that would lose the plan stops with the nearest card still in view. A view that is already away
   * from the shown cards (after a filter or a layout change) is never pulled back, only kept from moving further.
   */
  private reachable(next: Transform): Transform {
    const i = this.input; if (!i || i.viewport.width <= 0 || i.viewport.height <= 0) return next;
    const visible = this.visible, shown = visible.length ? visible : i.layout.order, room = i.viewport;
    const lost = outOfReach(i.layout, shown, next, room);
    if (!lost) return next;
    const old = this.state.transform, before = outOfReach(i.layout, shown, old, room), far = Math.hypot(lost.x, lost.y);
    const back = { ...next, x: next.x + lost.x, y: next.y + lost.y };
    if (next.zoom !== old.zoom) return before ? next : back;
    if (before) return far < Math.hypot(before.x, before.y) ? next : old;
    // Leaving a wide gap sideways would jump to a card; stay put instead.
    return far <= Math.hypot(next.x - old.x, next.y - old.y) + .01 ? back : old;
  }
  private rove() {
    const ids = this.visible;
    this.state = { ...this.state, roving: this.state.selected && ids.includes(this.state.selected) ? this.state.selected : ids.includes(this.state.roving ?? '') ? this.state.roving : ids[0] ?? null };
  }
  private focus(id: string | null, reveal = true) { this.sink({ type: 'focus', id, generation: this.state.generation, ...(reveal ? {} : { reveal: false }) }); }
  private filters(status: StatusFilter, group: string | null) {
    this.state = { ...this.state, status, group }; this.rove();
    this.sink({ type: 'filters', status, group });
  }
  private select(id: string, focus: boolean, reveal = false) {
    const i = this.input; if (!i?.layout.positions.has(id)) return;
    this.tour = null;
    if (reveal && !this.visible.includes(id)) {
      // Clear only the predicates hiding this target.
      const task = i.items.find(n => n.id === id)!;
      const match = statusMatch(this.state.status);
      const status = !match || match(task) ? this.state.status : 'all';
      const previous = this.state.status; this.state = { ...this.state, status: 'all' };
      const group = this.visible.includes(id) ? this.state.group : null;
      this.state = { ...this.state, status: previous }; this.filters(status, group);
    }
    if (!this.visible.includes(id)) return;
    const changed = this.state.selected !== id;
    this.state = { ...this.state, selected: id, roving: id };
    this.viewport(anchorSelection(undefined, i.layout.positions.get(id)!, this.state.transform, i.layout.metrics, i.viewport));
    if (changed) {
      this.sink({ type: 'selection', id });
      const task = i.items.find(n => n.id === id)!;
      const skipped = task.dependencies?.some(id => i.items.find(n => n.id === id)?.status === 'skipped');
      const up = relations(i.layout, id, 'upstream').length, down = relations(i.layout, id, 'downstream').length;
      const hidden = this.hiddenRelations(id, 'upstream').length + this.hiddenRelations(id, 'downstream').length;
      this.announce({ kind: 'selection', title: task.title, status: task.status, needsYou: i.needsYou?.includes(id), guidance: i.guidance !== false, ready: i.ready.includes(id), skipped: !!skipped, up, down, hidden });
    }
    if (focus) this.focus(id);
  }
  private clearSelection(focus: boolean) {
    if (!this.state.selected) return;
    this.pending = null;
    if (focus) this.focus(this.state.roving, false);
    this.state = { ...this.state, selected: null };
    this.sink({ type: 'selection', id: null });
    this.announce({ kind: 'cleared' });
  }
  private fit() {
    const i = this.input; if (!i) return;
    this.viewport(fitProjection(i.layout, this.visible, aboveFoot(i.viewport), i.framingInset ?? 16, i.framingMax, this.arrows(i.layout)));
    this.framed = { by: 'fit', whole: true };
  }
  /** Frames the plan again for another canvas. A picture that is being checked names no current work: the view keeps to what was last known. */
  private reframe(by: 'fit' | 'current') {
    if (by === 'fit') this.fit(); else this.current(this.input && this.input.current === false && this.work ? { ...this.input, ...this.work } : this.input);
  }
  /** Returns false when there was no current-work target, so the view only fitted the overview. */
  private current(i = this.input): boolean {
    if (!i) return false;
    const room = aboveFoot(i.viewport);
    const visible = new Set(this.visible);
    const ordered = (ids: readonly string[]) => i.layout.order.filter(id => ids.includes(id) && visible.has(id));
    const working = i.guidance === false ? [] : ordered(i.working);
    const needsYou = i.guidance === false ? [] : ordered(i.needsYou ?? []);
    const ready = i.guidance === false ? [] : ordered(i.ready);
    const work = [...new Set([...working, ...needsYou])], workSet = new Set(work);
    const first = work[0] ?? ready[0];
    const readable = i.readable ?? MAP_ZOOM.readable;
    let all = fitProjection(i.layout, this.visible, room, i.framingInset ?? 16, i.framingMax, this.arrows(i.layout));
    // Whole is worth a narrower margin.
    if (i.wholeCards && all.zoom < i.overview!) all = fitProjection(i.layout, this.visible, room, 8, i.framingMax, this.arrows(i.layout));
    // Coarse pointers retain full-size text. No current work (including closed plans) is an overview.
    if (!first || all.zoom >= (i.overview ?? (readable >= 1 ? 1 : MAP_ZOOM.threshold))) { this.viewport(all); this.framed = { by: 'current', whole: true }; return !!first; }
    if (i.wholeCards) {
      const most = Math.min(1, Math.max(MAP_ZOOM.min, (room.width - 32) / i.layout.metrics.width));
      this.viewport(wholeCardsFrame(i.layout, this.visible, [first, ...work], room, most, Math.min(most, Math.max(i.overview ?? 0, PART_LEAST))));
      this.framed = { by: 'current', whole: false };
      return true;
    }
    const neighbours = new Set(work.length ? work : [first]);
    for (const [a, b] of this.arrows(i.layout)) {
      if (workSet.has(a) && visible.has(b)) neighbours.add(b);
      if (workSet.has(b) && visible.has(a)) neighbours.add(a);
    }
    const group = fitProjection(i.layout, [...neighbours], room, 16, readable);
    // The whole group when it fits at the readable zoom; otherwise the first card alone, at a zoom a narrow
    // viewport may lower so that the whole card still fits.
    const grouped = group.zoom >= readable;
    const zoom = grouped ? group.zoom : Math.min(readable, Math.max(MAP_ZOOM.min, (room.width - 16) / i.layout.metrics.width));
    this.viewport(openingFrame(i.layout, this.visible, grouped ? [...neighbours] : [first], room, zoom, Math.min(zoom, i.overview ?? zoom)));
    this.framed = { by: 'current', whole: false };
    return true;
  }
  private endDrag() {
    this.tap = null;
    if (this.pinch) this.sink({ type: 'capture', pointerId: this.pinch.id, capture: false });
    if (this.drag?.captured) this.sink({ type: 'capture', pointerId: this.drag.id, capture: false });
    this.drag = this.pinch = null; this.state = { ...this.state, dragging: null, pinching: null };
  }
  private captureDrag() {
    const drag = this.drag; if (!drag || drag.captured) return;
    drag.captured = true; this.sink({ type: 'capture', pointerId: drag.id, capture: true });
  }
  /** Returns whether a scoped keyboard event was handled; binding may preventDefault only then. */
  dispatch(e: MapInteractionEvent): boolean {
    if (!this.state.active || !this.input) return false;
    const i = this.input;
    const mapKey = e.type === 'key' && e.canvas && !e.modified && !e.editable &&
      ['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Escape','[',']','f','F','+','-'].includes(e.key);
    if (mapKey || TAKES_OVER.has(e.type)) { this.tour = null; this.state = { ...this.state, initialFramingDone: true }; }
    if (this.state.following && (mapKey || ['select','relation','zoom','pan','fit','current','filters','pointer-down'].includes(e.type))) {
      this.followed = null;
      this.state = { ...this.state, following: false };
      this.sink({ type: 'viewport', transform: this.state.transform });
    }
    switch (e.type) {
      case 'follow':
        this.followed = null;
        this.state = { ...this.state, following: !this.state.following };
        this.followWorking();
        this.sink({ type: 'viewport', transform: this.state.transform });
        break;
      case 'canvas-focus': this.focusedTask = e.id; break;
      case 'select': this.pending = null; this.select(e.id, e.focus ?? false); break;
      case 'relation': this.pending = null; this.select(e.id, true, true); break;
      case 'filters': this.filters(e.status ?? this.state.status, e.group === undefined ? this.state.group : e.group); this.announce({ kind: 'filters', count: this.visible.length }); break;
      case 'fit': this.fit(); this.announce({ kind: 'fit', count: this.visible.length }); break;
      case 'current': this.announce(this.current() ? { kind: 'current' } : { kind: 'fit', count: this.visible.length }); break;
      case 'zoom': { const room = i.viewport; this.viewport(this.reachable(zoomAt(this.state.transform, e.factor, e.point ?? { x: room.width / 2, y: room.height / 2 }))); break; }
      case 'clear': this.pending = null; this.clearSelection(true); break;
      case 'pan': if (Number.isFinite(e.x) && Number.isFinite(e.y)) this.viewport(this.reachable({ ...this.state.transform, x: this.state.transform.x + e.x, y: this.state.transform.y + e.y })); break;
      case 'pointer-down': {
        if (e.touch) {
          const drag = this.drag;
          if (drag?.touch && !this.pinch && drag.id !== e.pointerId) {
            // Second finger: a pinch. From now on neither finger selects or clears anything.
            drag.moved = true; drag.clears = false; this.captureDrag();
            this.pinch = { id: e.pointerId, point: { ...e.point } };
            this.state = { ...this.state, pinching: e.pointerId };
            this.sink({ type: 'capture', pointerId: e.pointerId, capture: true });
            break;
          }
          if (drag) return false;
          this.drag = { id: e.pointerId, start: { ...e.point }, point: { ...e.point }, moved: false, clears: e.background, slop: MAP_TOUCH.slop, touch: true, captured: false, origin: { ...(e.origin ?? { x: 0, y: 0 }) } };
          this.state = { ...this.state, dragging: e.pointerId };
          // A finger on the background is captured at once; on a card only once it pans (captureDrag).
          if (e.background) this.captureDrag();
          break;
        }
        if (!e.primary || !e.background || this.drag) return false;
        this.drag = { id: e.pointerId, start: { ...e.point }, point: { ...e.point }, moved: false, clears: true, slop: 5, touch: false, captured: false, origin: { x: 0, y: 0 } };
        this.state = { ...this.state, dragging: e.pointerId }; this.captureDrag(); break;
      }
      case 'pointer-move': {
        const drag = this.drag, pinch = this.pinch;
        if (drag && pinch && (e.pointerId === drag.id || e.pointerId === pinch.id)) {
          // Pinch: zoom by the change in finger distance around the point between them, and pan by
          // that point's movement. Applied instantly with the viewport (no animation, no repaint).
          const a0 = drag.point, b0 = pinch.point;
          const a1 = e.pointerId === drag.id ? e.point : a0, b1 = e.pointerId === pinch.id ? e.point : b0;
          const m0 = { x: (a0.x + b0.x) / 2, y: (a0.y + b0.y) / 2 }, m1 = { x: (a1.x + b1.x) / 2, y: (a1.y + b1.y) / 2 };
          const d0 = Math.hypot(b0.x - a0.x, b0.y - a0.y), d1 = Math.hypot(b1.x - a1.x, b1.y - a1.y);
          const t0 = this.state.transform;
          let t: Transform = { ...t0, x: t0.x + m1.x - m0.x, y: t0.y + m1.y - m0.y };
          if (d0 > 0 && d1 > 0 && Number.isFinite(d1 / d0)) {
            const zoom = Math.max(Math.min(MAP_TOUCH.pinchMin, t0.zoom), Math.min(MAP_ZOOM.max, t0.zoom * d1 / d0));
            t = zoomAt(t, zoom / t.zoom, { x: m1.x - drag.origin.x, y: m1.y - drag.origin.y });
          }
          drag.point = { ...a1 }; pinch.point = { ...b1 };
          this.viewport(this.reachable(t));
          break;
        }
        if (drag?.id !== e.pointerId) return false;
        if (!drag.moved && Math.hypot(e.point.x - drag.start.x, e.point.y - drag.start.y) >= drag.slop) { drag.moved = true; this.captureDrag(); }
        if (drag.moved) { this.dispatch({ type: 'pan', x: e.point.x - drag.point.x, y: e.point.y - drag.point.y }); drag.point = { ...e.point }; }
        break;
      }
      case 'pointer-end': {
        const drag = this.drag, pinch = this.pinch;
        if (drag && pinch && (e.pointerId === drag.id || e.pointerId === pinch.id)) {
          // One finger of a pinch lifts (or is cancelled): the other keeps panning from where it is.
          const rest = e.pointerId === drag.id ? pinch : { id: drag.id, point: drag.point };
          this.sink({ type: 'capture', pointerId: e.pointerId, capture: false });
          this.pinch = null;
          this.drag = { ...drag, id: rest.id, start: { ...rest.point }, point: { ...rest.point }, moved: true, clears: false, captured: true };
          this.state = { ...this.state, dragging: rest.id, pinching: null };
          break;
        }
        if (drag?.id !== e.pointerId) return false;
        const moved = drag.moved || (e.point && Math.hypot(e.point.x - drag.start.x, e.point.y - drag.start.y) >= drag.slop);
        const clears = drag.clears;
        this.endDrag();
        // Clearing can shorten the page, so it waits for the tap's click: until then nothing may move under the pointer.
        this.tap = !e.cancelled && !moved && clears ? e.pointerId : null;
        break;
      }
      case 'press': this.tap = null; break;
      case 'click': {
        const tap = this.tap; this.tap = null;
        if (tap === null) return false;
        if (e.background) { this.clearSelection(true); return false; }
        // Something else moved the page in between. Without a pointer id the click cannot be proven to be the tap's.
        return e.pointerId === tap;
      }
      case 'key': {
        if (!e.canvas || e.modified || e.editable) return false;
        const direction = ({ ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' } as const)[e.key as 'ArrowLeft'];
        // Navigate from the card that actually holds focus (pointer focus need not move roving or select).
        const focused = this.focusedTask && this.visible.includes(this.focusedTask) ? this.focusedTask : null;
        const from = focused ?? this.state.roving;
        // With nothing selected Escape is not the map's: it may lead out of the plan.
        if (e.key === 'Escape') { if (!this.state.selected) return false; this.clearSelection(false); }
        else if (direction) { const id = from && neighbour(i.layout, from, new Set(this.visible), direction); if (id) this.select(id, true); }
        else if (e.key === '[' || e.key === ']') { const id = from && relations(i.layout, from, e.key === '[' ? 'upstream' : 'downstream')[0]; if (id) this.select(id, true, true); }
        else if (e.key.toLowerCase() === 'f') this.dispatch({ type: 'fit' });
        else if (e.key === '+' || e.key === '-') this.dispatch({ type: 'zoom', factor: e.key === '+' ? MAP_ZOOM.step : 1 / MAP_ZOOM.step });
        else return false;
      }
    }
    return true;
  }
}
