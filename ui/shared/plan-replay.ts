// The strip under a plan's map (docs/ui/map.md, Timeline strip): one lane per task, and the replay that puts the map, the
// progress bar and the lanes back to an earlier report. It draws reported states only and always says which report is shown.
// The moment belongs to the frame and to one plan on its Map; nothing is stored, and nothing runs once the strip is gone.
import { el, testid } from './components.ts';
import { SHORT_TEXT } from './dependency-map-copy.ts';
import { formatCount } from './format.ts';
import { planChange } from './history-updates.ts';
import { waitsOf, type WaitMarks } from '../../shared/plan-timeline.ts';
import type { InterfaceLanguage } from './i18n.ts';
import type { MapMoment, ReplayCamera } from './dependency-map-reading.ts';
import { statusLabel, summaryText, type ItemStatus, type PlanDetail, type PlanSummary, type PlanView } from './model.ts';
import type { ProgressFacts, ProgressLine } from './plan-header.ts';
import type { PlanStatus } from './plan-status.ts';
import { icon, statusMark } from './primitives.ts';
import type { BarTask } from './progress-bar.ts';
import { PAN_MS, replayPace, SWEEP_MS, type Beat, type Pace } from './replay-pace.ts';
import { joinUpdates, timelineMoments, timelineUpdates, type TimelineData, type TimelineMoments, type TimelineUpdate, type TimelineView } from './timeline-model.ts';
import type { TimelineReading } from './timeline-reading.ts';
import { cover, dayTime, lanesOf, rowWords, stretchBars } from './timeline-view.ts';

/** The map is patched at most this often while playing. */
const PATCH_MS = 50;
/** Lanes of a very long plan; History has them all. */
const LANES = 120;

const COPY = {
  en: { going: 'How it’s going', went: 'How it went', at: (t: string) => `As of ${t}`, of: (i: number, n: number) => `update ${i} of ${n}`, ofLast: (i: number, n: number) => `update ${i} of the last ${n}`,
    play: 'Replay', pause: 'Pause', playHint: 'Watch the plan from its first report', cutHint: 'Watch the plan from the oldest report shown here', again: 'Play again', first: 'First update', next: 'Next update', now: 'Back to now', end: 'Back to the end',
    range: 'Wind the plan back', current: 'Now', last: 'The end', lanes: 'Tasks by time', more: (n: number) => `${n} more in History`, loading: 'Loading the timeline…' },
  ru: { going: 'Как идёт работа', went: 'Как шла работа', at: (t: string) => `Состояние на ${t}`, of: (i: number, n: number) => `обновление ${i} из ${n}`, ofLast: (i: number, n: number) => `обновление ${i} из последних ${n}`,
    play: 'Повтор', pause: 'Пауза', playHint: 'Посмотреть план с первого отчёта', cutHint: 'Посмотреть план с самого раннего из показанных отчётов', again: 'Ещё раз', first: 'Первое обновление', next: 'Следующее обновление', now: 'Вернуться к текущему', end: 'Вернуться к концу',
    range: 'Отмотать план назад', current: 'Сейчас', last: 'Конец', lanes: 'Задачи по времени', more: (n: number) => `Ещё в истории: ${n}`, loading: 'Загрузка хронологии…' },
  'zh-CN': { going: '进展过程', went: '过程回顾', at: (t: string) => `${t} 时的状态`, of: (i: number, n: number) => `第 ${i} 次更新，共 ${n} 次`, ofLast: (i: number, n: number) => `最近 ${n} 次更新中的第 ${i} 次`,
    play: '回放', pause: '暂停', playHint: '从第一次报告开始观看计划', cutHint: '从这里显示的最早一次报告开始观看计划', again: '再播一次', first: '第一次更新', next: '下一次更新', now: '回到现在', end: '回到结尾',
    range: '回退计划', current: '现在', last: '结尾', lanes: '按时间排列的任务', more: (n: number) => `历史中还有 ${n} 个`, loading: '正在加载时间线…' },
} satisfies Record<InterfaceLanguage, Record<string, unknown>>;

export interface ReplayPaint {
  timeline: TimelineReading | null;
  plan: Pick<PlanView, 'lifecycle' | 'revision'>;
  /** Complete rows of the revision on screen. */
  detail: PlanDetail | null;
  locale: InterfaceLanguage;
  /** Chooses a task on the map. */
  pick(id: string): void;
  show(moment: MapMoment | null): boolean;
  camera: ReplayCamera;
  history(): void;
  /** The header's line, with the facts it shows when nothing is wound back. */
  progress: { line: ProgressLine; facts: ProgressFacts } | null;
  /** The plan's state word; null puts back the one of now. */
  pill: ((status: PlanStatus | null) => void) | null;
  /** Tells a screen reader what a press did. */
  say(text: string): void;
  /** The reader is the person these reports waited for: this plan is recorded by the connected OpenCode. */
  asks: boolean;
}
interface Moment { index: number; label: string; words: string; states: ReadonlyMap<string, ItemStatus> }
interface Drawn {
  root: HTMLElement; input: ReplayPaint; view: TimelineView; moments: TimelineMoments | null; positions: number[];
  /** The reports that changed something visible, by index, and what they changed. */
  stops: number[]; updates: ReadonlyMap<number, TimelineUpdate>; titles: ReadonlyMap<string, string>;
  play: HTMLButtonElement; title: HTMLElement; count: HTMLElement; now: HTMLButtonElement; range: HTMLInputElement; body: HTMLElement; scroller: HTMLElement;
  lanes: Map<string, HTMLElement>;
}

const calm = () => !!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** A task that waits for someone is the news; otherwise what was finished, then what began. */
const newsFirst = (u: TimelineUpdate) => u.changes.find(c => c.status === 'blocked') ?? u.changes[0];
/** The tasks a report changed or brought, the one the words name first. */
const newsOf = (u: TimelineUpdate) => [...new Set([...(newsFirst(u) ? [newsFirst(u).id] : []), ...u.changes.map(c => c.id), ...u.joined])];
/** The map's way back at the end. */
const HOME_MS = 500;
const SCROLL_KEYS = new Set(['PageUp', 'PageDown', 'Home', 'End', 'ArrowUp', 'ArrowDown']);


export class PlanReplay {
  private scope: string | null = null;
  /** The report shown, and where the handle stands. Null: the plan as it is now. */
  private at: { revision: number; position: number | null } | null = null;
  /** `sweep`: still on its way back to the first report. `led`: the changes the map has moved for. `free`: the reader looks around by themselves. */
  private playing: { start: number | null; frame: number; sweep: boolean; pace: Pace; led: Beat | null; free: boolean } | null = null;
  /** The replay reached the end by itself. */
  private ended = false;
  /** The words keep the last change while the reports after it changed nothing. */
  private telling = false;
  /** The changes the words tell of, by report. */
  private told: readonly number[] = [];
  private surface: HTMLElement | null = null;
  /** The plan whose newest lanes were brought into view, and whether they still are. */
  private homed: string | null = null;
  private atEnd = false;
  private drawn: Drawn | null = null;
  private painted = false;
  /** `map`: the tasks the timeline leaves out. `tasks`: every task of that detail, in its order. */
  private steady: { scope: string; map: ReadonlyMap<string, ItemStatus>; tasks: readonly { id: string; title: string }[]; revision: number; waits: ReadonlyMap<string, string> } | null = null;
  /** What on screen has other prerequisites than in the revision the timeline was read for. Null: that is not known. */
  private rewired: ReadonlySet<string> | null = null;
  private marks: WaitMarks = new Map();
  private memo: { data: TimelineData; steady: unknown; moments: TimelineMoments } | null = null;
  private shown: { index: number; time: number } | null = null;
  private late = 0;
  private selected: string | null = null;
  private toReveal: string | null = null;

  /** An earlier report is on screen. */
  get rewound() { return this.at !== null; }

  /** The reports as moments. Null until every task's state in them is known. */
  moments(timeline: TimelineReading | null, detail: PlanDetail | null): TimelineMoments | null {
    const data = timeline?.data;
    if (!timeline || !data) return null;
    if (detail?.revision === data.revision && (this.steady?.scope !== timeline.scope || this.steady.revision !== data.revision)) {
      const tasks = detail.items.filter(i => i.kind === 'task');
      this.steady = { scope: timeline.scope, revision: data.revision, waits: waitsOf(detail.items, this.marks), tasks: tasks.map(({ id, title }) => ({ id, title })), map: new Map(tasks.filter(i => !data.tasks.has(i.id)).map(i => [i.id, i.status])) };
    }
    // Newer reports arrive before the timeline is read again: what was constant until then still was.
    if (this.steady?.scope !== timeline.scope) return null;
    // A window that was read again leaves out other tasks: one that is in neither has a state here that nothing tells yet, and
    // one from before every report of this window may have changed since.
    const { map, tasks, revision, waits } = this.steady;
    this.rewired = !detail || revision !== data.revision ? null : detail.revision === revision ? new Set() : new Set([...waitsOf(detail.items, this.marks)].filter(([id, at]) => waits.get(id) !== at).map(([id]) => id));
    if (revision !== data.revision && ((data.reports.at(-1)?.revision ?? Infinity) > revision || tasks.some(({ id }) => !map.has(id) && !data.tasks.has(id)))) return null;
    if (this.memo?.data !== data || this.memo.steady !== this.steady.map) this.memo = { data, steady: this.steady.map, moments: timelineMoments(data, this.steady.map) };
    return this.memo.moments;
  }

  /** The next paint of this plan's map shows this report. */
  goTo(scope: string, revision: number) { this.halt(); this.ended = this.telling = false; this.scope = scope; this.at = { revision, position: null }; }

  beginPaint() { this.painted = false; }
  /** After every paint: without a strip on screen the replay is over. */
  endPaint() { if (!this.painted) this.leave(); else this.fit(); }
  /** Ends the replay without touching what is painted: the view is gone or about to go. */
  leave() {
    this.halt(); this.drawn?.input.camera.home(0); this.ended = this.telling = false; this.surface?.removeAttribute('data-past'); this.surface = null; this.homed = null;
    this.at = null; this.drawn = null; this.shown = null; this.scope = null; this.selected = null; this.resized?.disconnect();
  }
  /** The frame is hidden: back to now, in place. */
  retire() { this.halt(); this.ended = this.telling = false; if (this.at) { this.at = null; this.apply(true); } }

  /** The strip of this paint, and the moment the map is painted at. No strip: the map takes the room. */
  paint(input: ReplayPaint): { strip: HTMLElement | null; moment: MapMoment | null } {
    const { timeline } = input;
    const data = timeline?.data ?? null, view = data ? lanesOf(data) : null;
    if (timeline && this.scope !== timeline.scope) { this.halt(); this.ended = this.telling = false; this.at = null; this.scope = timeline.scope; }
    // Nothing read yet: this plan's reading has begun again, as in another session, and so does the strip.
    if (timeline && !data) { this.halt(); this.ended = this.telling = false; this.at = this.steady = null; this.surface?.removeAttribute('data-past'); }
    const drawable = !!view && view.reports.length > 1 && view.rows.length > 0 && view.to > view.from;
    if (!timeline || !drawable) {
      // Only a strip on screen is read for, so the place of one is held while there may be something to draw.
      if (!timeline?.loading) return { strip: null, moment: null };
      this.painted = true; this.drawn = null;
      return { strip: waiting(input.locale), moment: null };
    }
    this.painted = true;
    const moments = this.moments(timeline, input.detail), before = this.drawn;
    if (before?.root.isConnected) this.atEnd = before.scroller.scrollTop + before.scroller.clientHeight >= before.scroller.scrollHeight - 2;
    this.drawn = this.draw(input, view, moments);
    // The lanes are as high as before from the start, or the place the frame gives back would be another lane's.
    const fitted = before?.scroller.style.getPropertyValue('--ap-lane-fit');
    if (fitted) this.drawn.scroller.style.setProperty('--ap-lane-fit', fitted);
    // The rows are being read again: the reader's moment waits for them.
    if (!moments) this.halt();
    if (this.at && moments) {
      let index = moments.reports.findIndex(r => r.revision >= this.at!.revision);
      if (index < 0 || index === moments.reports.length - 1 && !this.playing && this.at.position === null) { this.at = null; index = moments.reports.length - 1; }
      // New reports move the scale; the reader keeps the report they were on.
      if (this.at) {
        if (this.at.position === null || before?.view !== view) this.at.position = this.drawn.positions[index];
        this.at.revision = moments.reports[index].revision;
      }
      if (this.at && this.playing && before?.view !== view) {
        const { sweep } = this.playing;
        this.playing.pace = this.pace(this.drawn, sweep);
        // On its way back it goes on; from there it plays the new reports too.
        if (!sweep) this.playing.start = null;
      }
    }
    this.apply(true);
    const moment = this.moment();
    return { strip: this.drawn.root, moment: moment && this.mapMoment(this.drawn, moment) };
  }

  /** The task chosen on the map. */
  select(id: string | null) {
    const changed = id !== this.selected; this.selected = id;
    this.drawn?.input.progress?.line.select(id);
    for (const [task, lane] of this.drawn?.lanes ?? []) if (lane.tagName === 'BUTTON') lane.setAttribute('aria-pressed', String(task === id));
    if (changed) this.toReveal = id;
  }

  private moment(): Moment | null {
    const d = this.drawn, at = this.at;
    if (!d?.moments || !at) return null;
    const index = d.moments.reports.findIndex(r => r.revision === at.revision);
    if (index < 0) return null;
    const t = COPY[d.input.locale], label = t.at(dayTime(d.moments.reports[index].at, d.view, d.input.locale));
    return { index, label, words: (this.cut(d) ? t.ofLast : t.of)(index + 1, d.moments.reports.length), states: d.moments.states(index) };
  }

  /** Reports before the oldest one here are missing. */
  private cut(d: Drawn) { return (d.input.timeline!.data!.reports.at(-1)?.revision ?? 1) > 1; }

  private halt() { if (this.playing) { cancelAnimationFrame(this.playing.frame); this.watch(false); } this.playing = null; if (this.late) clearTimeout(this.late); this.late = 0; }

  /** Puts the handle at a place on the scale: the last report at or before it is shown. The right end is now. A replay ends here. */
  private move(position: number) {
    const d = this.drawn, played = !!this.playing; this.halt(); if (!d?.moments) return;
    this.ended = this.telling = false;
    if (position >= 1) this.at = null; else this.at = { revision: d.moments.reports[this.reportAt(d, position)].revision, position: Math.max(0, position) };
    // The strip changes with a replay that stops, also where the report stays.
    this.apply(!this.at || played);
  }
  private reportAt(d: Drawn, position: number) {
    let index = 0;
    for (let i = 1; i < d.positions.length; i++) if (d.positions[i] <= position + 1e-6) index = i;
    return index;
  }
  /** To one report, whatever its distance on the scale. The last one is now. */
  private land(index: number) {
    const d = this.drawn; if (!d?.moments || index < 0) return;
    this.halt(); this.ended = this.telling = false;
    if (index >= d.moments.reports.length - 1) this.at = null; else this.at = { revision: d.moments.reports[index].revision, position: d.positions[index] };
    this.apply(true);
  }
  private step(by: 1 | -1) { const d = this.drawn; if (d?.moments) this.land((this.moment()?.index ?? d.moments.reports.length - 1) + by); }
  private toggle() {
    const d = this.drawn; if (!d?.moments) return;
    const index = this.moment()?.index;
    // Without motion the button goes from change to change by itself being pressed.
    if (calm()) {
      const to = index === undefined ? 0 : d.stops.find(i => i > index) ?? Infinity;
      d.input.camera.begin(); this.land(to);
      if (this.at) d.input.camera.show(this.places(d, to), 0);
      this.say();
      return;
    }
    if (this.playing) { this.halt(); this.apply(true); return; }
    this.ended = false; this.telling = true; this.told = [];
    d.input.camera.begin();
    this.playing = { start: null, frame: 0, sweep: index === undefined, pace: this.pace(d), led: null, free: false };
    this.watch(true);
    this.apply(true);
    this.tick();
  }
  /** One deliberate press, one message: what the slider would say of where the strip stands now. */
  private say() { const d = this.drawn, words = d?.range.getAttribute('aria-valuetext'); if (words) d!.input.say(words); }
  /** From the handle to the end; from now, or while it winds back, the whole plan. */
  private pace(d: Drawn, whole = false) {
    const index = whole ? undefined : this.moment()?.index;
    return replayPace(d.positions, d.stops, index === undefined ? { index: 0, position: 0 } : { index, position: this.at!.position ?? 0 },
      // From now it first goes to what was under way at the start.
      groups => d.input.camera.moves([index === undefined ? this.places(d, 0) : [], ...groups.map(stops => this.changed(d, stops))]).slice(1));
  }
  private tick() {
    const run = this.playing; if (!run) return;
    run.frame = requestAnimationFrame(now => {
      if (this.playing !== run) return;
      const d = this.drawn;
      if (!d?.moments || !d.root.isConnected || document.visibilityState === 'hidden') { this.retire(); return; }
      run.start ??= now;
      let ms = now - run.start, arrived = false;
      if (run.sweep && ms < SWEEP_MS) {
        const t = ms / SWEEP_MS, position = 1 - (t < .5 ? 2 * t * t : 1 - (2 - 2 * t) ** 2 / 2);
        this.at = { revision: d.moments.reports[this.reportAt(d, position)].revision, position };
        // The lanes wind back with the line.
        if (!run.free) d.scroller.scrollTop = position * (d.scroller.scrollHeight - d.scroller.clientHeight);
      } else {
        if (run.sweep) { run.sweep = false; run.start += SWEEP_MS; ms -= SWEEP_MS; arrived = true; }
        if (ms >= run.pace.total) { this.halt(); this.at = null; this.telling = false; this.ended = true; this.apply(true); if (!run.free) this.home(true); return; }
        const { index, position, now, next } = run.pace.at(ms);
        this.at = { revision: d.moments.reports[index].revision, position };
        this.told = now?.stops ?? [];
        // First to what is under way at the start, then to each change just before it comes.
        if (arrived) d.input.camera.show(this.places(d, index), PAN_MS);
        if (next && next !== run.led && next.ms - ms <= PAN_MS) { run.led = next; d.input.camera.show(this.changed(d, next.stops), Math.max(1, next.ms - ms)); }
      }
      // The first report may be on screen already, without its words.
      this.apply(arrived);
      if (this.playing === run) this.tick();
    });
  }

  /** Brings the painted strip, map and progress line to the moment. The handle moves every time, the rest only with the report. */
  private apply(force = false) {
    const d = this.drawn; if (!d) return;
    const { locale } = d.input, t = COPY[locale], moment = this.moment(), closed = d.input.plan.lifecycle !== 'active';
    const position = moment ? this.at!.position ?? 0 : 1;
    d.body.style.setProperty('--ap-at', String(position));
    d.range.value = String(Math.round(position * 1000));
    const icons = calm() ? 'step' : this.playing ? 'pause' : this.ended ? 'again' : 'play', name = { step: moment ? t.next : t.first, pause: t.pause, again: t.again, play: t.play }[icons];
    if (d.play.dataset.icon !== icons || d.play.getAttribute('aria-label') !== name) {
      d.play.dataset.icon = icons; d.play.replaceChildren(icon(icons)); d.play.setAttribute('aria-label', name); d.play.title = icons === 'play' ? this.cut(d) ? t.cutHint : t.playHint : name;
      if (icons === 'again') d.play.append(el('span', '', name));
    }
    const index = moment?.index ?? -1, time = performance.now();
    if (!force && this.shown?.index === index) return;
    // Reports can follow each other faster than a picture is worth drawing; the last one always lands.
    if (!force && this.playing && this.shown && time - this.shown.time < PATCH_MS) {
      if (!this.late) this.late = setTimeout(() => { this.late = 0; this.apply(); }, PATCH_MS) as unknown as number;
      return;
    }
    const before = this.shown?.index; this.shown = { index, time };
    const running = this.playing && !this.playing.sweep ? this.playing : null;
    d.root.toggleAttribute('data-moment', !!moment); this.mark(d, !!moment);
    d.title.textContent = moment?.label ?? (closed ? t.went : t.going);
    d.count.replaceChildren(...(moment && !this.playing?.sweep ? this.words(d, moment) : []));
    d.count.title = moment?.words ?? '';
    d.now.hidden = !moment || !!this.playing;
    const facts = moment ? this.facts(d, moment.states) : d.input.progress?.facts ?? null;
    // The range says where it stands when the reader moves it, never by itself.
    if (!this.playing) d.range.setAttribute('aria-valuetext', moment ? [moment.label, moment.words, ...(d.count.firstElementChild ? [d.count.textContent!] : []), ...(facts ? [summaryText(facts.summary, locale)] : [])].join(', ') : closed ? t.last : t.current);
    const states = moment?.states ?? d.moments?.states(d.moments.reports.length - 1);
    for (const [id, lane] of d.lanes) lane.dataset.state = states?.get(id) ?? '';
    // What changed since the picture before, also in a report that was passed too fast to be drawn.
    const news = running && before !== undefined && before >= 0 && index > before ? this.update(d, d.stops.filter(i => i > before && i <= index)) : null, ids = news ? newsOf(news) : [];
    if (moment && !this.playing?.sweep && !this.playing?.free) this.follow(d, moment, ids);
    if (facts) d.input.progress!.line.show(facts, moment?.label ?? null);
    d.input.pill?.(moment && this.status(d, moment));
    // Within a paint the map is given the moment itself; `show` then finds nothing painted yet.
    if (d.root.isConnected) d.input.show(moment && { ...this.mapMoment(d, moment), ...(ids.length ? { changed: { ids, done: news!.changes.filter(c => c.status === 'done').map(c => c.id) } } : {}) });
    // Back at now the map is where the reader had it.
    if (!moment && !this.playing) d.input.camera.home(calm() ? 0 : HOME_MS);
  }

  private update(d: Drawn, stops: readonly number[]) { return joinUpdates(stops.map(i => d.updates.get(i)!)); }
  private changed(d: Drawn, stops: readonly number[]) { const u = this.update(d, stops); return u ? newsOf(u) : []; }
  /** Where to look at one report: at what it changed, or else at what was under way. */
  private places(d: Drawn, index: number) {
    const ids = index > 0 && d.updates.has(index) ? this.changed(d, [index]) : [], states = d.moments!.states(index);
    return ids.length ? ids : [...states].filter(([, status]) => status === 'working' || status === 'blocked').map(([id]) => id);
  }
  /** While it plays, a reader who scrolls has taken over: neither the map nor the lanes are moved for them any more. */
  private watch(on: boolean) {
    for (const type of ['wheel', 'touchmove', 'keydown'] as const) (on ? globalThis.addEventListener : globalThis.removeEventListener)?.call(globalThis, type, this.scrolled, { capture: true, passive: true });
  }
  private scrolled = (event: Event) => {
    if (!this.playing || event.type === 'keydown' && !SCROLL_KEYS.has((event as KeyboardEvent).key)) return;
    this.playing.free = true; this.drawn?.input.camera.release();
  };

  private mapMoment(d: Drawn, { index, label, states }: Moment): MapMoment {
    return { label, statusOf: id => states.get(id), task: id => d.moments!.task(index, id), rewired: id => !this.rewired || this.rewired.has(id) || d.moments!.rewired(index, id) };
  }

  /** What the report shown changed: its mark, one task by name, its state, and how many more. Otherwise the report's place in the order. */
  private words(d: Drawn, moment: Moment): (Node | string)[] {
    const { locale } = d.input, last = d.stops.findLast(i => i <= moment.index);
    const u = last === undefined || !this.telling && last !== moment.index ? null : this.update(d, this.telling && this.told.includes(last) ? this.told : [last]);
    if (!u) return this.telling ? [] : [moment.words];
    const c = u.started === null ? newsFirst(u) : undefined;
    if (!c) { const words = planChange(u, locale); return words ? [el('span', 'ap-strip-task', words)] : [moment.words]; }
    const task = el('span', 'ap-strip-task', d.titles.get(c.id) ?? c.id), rest = u.changes.length - 1 + u.removed;
    return [statusMark(c.status, { decorative: true, className: 'ap-glyph', locale }), task, ' ', el('span', 'ap-strip-state', c.asks && d.input.asks ? SHORT_TEXT[locale].needsYou : statusLabel(c.status, locale)),
      ...(rest ? [' ', el('span', 'ap-strip-rest', `+${formatCount(rest, locale)}`)] : [])];
  }

  /** The plan's state as that report proves it. */
  private status(d: Drawn, { index, states }: Moment): PlanStatus {
    const { lifecycle } = d.moments!.reports[index];
    if (lifecycle !== 'active') return lifecycle === 'finished' ? 'done' : lifecycle;
    const open = [...states].filter(([, status]) => status !== 'done' && status !== 'skipped'), blocked = open.filter(([, status]) => status === 'blocked');
    if (d.input.asks && blocked.some(([id]) => d.moments!.task(index, id).asks)) return 'waiting-for-you';
    return open.length && blocked.length === open.length ? 'blocked' : 'in-progress';
  }

  /** The frame's facts about now (its sub-agents, its Needs you) stand back while an earlier time is shown. */
  private mark(d: Drawn, past: boolean) {
    const surface = d.root.closest<HTMLElement>('.ap');
    if (this.surface && this.surface !== surface) this.surface.removeAttribute('data-past');
    this.surface = surface; surface?.toggleAttribute('data-past', past);
  }

  /** The count and the blocks as that report had them, tasks that have since been removed included. */
  private facts(d: Drawn, states: ReadonlyMap<string, ItemStatus>): ProgressFacts {
    const n = { done: 0, working: 0, blocked: 0, pending: 0, skipped: 0 } satisfies Record<ItemStatus, number>, tasks: BarTask[] = [], seen = new Set<string>();
    const add = (id: string, title: string) => { const status = states.get(id); if (!status || seen.has(id)) return; seen.add(id); n[status]++; tasks.push({ id, title, status }); };
    // Until the tasks of a new revision are read, those of the one before stand in: the timeline does not name a task that never changed.
    const before = this.steady?.tasks ?? [];
    for (const task of d.input.detail?.items.filter(i => i.kind === 'task') ?? before) add(task.id, task.title);
    for (const task of d.input.timeline!.data!.tasks.values()) add(task.id, task.title);
    for (const task of before) add(task.id, task.title);
    const total = n.done + n.working + n.blocked + n.pending;
    const summary: PlanSummary = { done: n.done, total, remaining: total - n.done, skipped: n.skipped, working: n.working, blocked: n.blocked, percent: total ? Math.round(n.done / total * 100) : null };
    return { summary, tasks, pending: n.pending };
  }

  private reveal(id: string) {
    const d = this.drawn, lane = d?.lanes.get(id); if (!d || !lane || !d.root.isConnected) return;
    const box = d.scroller.getBoundingClientRect(), at = lane.getBoundingClientRect();
    if (at.top < box.top) d.scroller.scrollTop -= box.top - at.top; else if (at.bottom > box.bottom) d.scroller.scrollTop += at.bottom - box.bottom;
  }
  /** Where the lanes scroll, whole ones fill the room: they are a little higher than they would be, and none is cut at the edge. */
  private wholeLanes(d: Drawn) {
    const box = d.scroller, lane = d.lanes.values().next().value;
    // The scale, the handle and the axis end where the bars do, also beside a scroll bar that came with a lower frame.
    const beside = () => d.body.style.setProperty('--ap-bar', `${Math.max(0, box.offsetWidth - box.clientWidth)}px`);
    if (!lane) { beside(); return; }
    const top = box.scrollTop, was = lane.getBoundingClientRect().height;
    box.style.removeProperty('--ap-lane-fit');
    const room = box.getBoundingClientRect().height, height = lane.getBoundingClientRect().height;
    if (room > 0 && height > 0 && box.scrollHeight > box.clientHeight + 1) box.style.setProperty('--ap-lane-fit', `${room / Math.max(1, Math.floor(room / height + .01))}px`);
    // Measuring may have cut the way there is to scroll: the same lane stays the first.
    const place = was > 0 ? top * lane.getBoundingClientRect().height / was : top;
    if (Math.abs(box.scrollTop - place) > .5) box.scrollTop = place;
    beside();
  }
  /** The room for the lanes changes without a paint when the frame does. */
  private readonly resized = typeof ResizeObserver === 'function' ? new ResizeObserver(() => {
    const d = this.drawn; if (!d?.root.isConnected) return;
    const { scrollTop, clientHeight, scrollHeight } = d.scroller, end = scrollTop + clientHeight >= scrollHeight - 2;
    this.wholeLanes(d);
    if (end) d.scroller.scrollTop = d.scroller.scrollHeight;
  }) : null;
  private fit() {
    const d = this.drawn; if (!d?.root.isConnected) return;
    this.wholeLanes(d); this.resized?.disconnect(); this.resized?.observe(d.scroller);
    const moment = this.moment();
    this.mark(d, !!moment);
    // First the newest lanes, and as long as they are in view also those that come; a reader's own place is kept.
    if (!moment && (this.homed !== this.scope || this.atEnd)) this.home(false);
    if (moment && this.homed !== this.scope) this.follow(d, moment, []);
    if (d.scroller.clientHeight) this.homed = this.scope;
    // Once: a repaint leaves the lanes where the reader scrolled them.
    if (this.toReveal) this.reveal(this.toReveal);
    this.toReveal = null;
  }
  /** The work in progress then, or the task that changed, in view: a lane far below is of no use. */
  private follow(d: Drawn, { states }: Moment, changed: string[]) {
    if (!d.root.isConnected) return;
    const busy = [...d.lanes.keys()].filter(id => states.get(id) === 'working' || states.get(id) === 'blocked');
    for (const id of [...busy.reverse(), ...changed]) this.reveal(id);
  }
  /** The newest lanes, where the plan is now. */
  private home(smooth: boolean) {
    const box = this.drawn?.scroller; if (!box?.isConnected) return;
    if (smooth && !calm()) box.scrollTo?.({ top: box.scrollHeight, behavior: 'smooth' }); else box.scrollTop = box.scrollHeight;
  }

  private draw(input: ReplayPaint, view: TimelineView, moments: TimelineMoments | null): Drawn {
    const { locale } = input, t = COPY[locale];
    const root = testid(el('section', 'ap-strip'), 'plan-strip');
    root.dataset.timeline = ''; root.setAttribute('aria-label', input.plan.lifecycle === 'active' ? t.going : t.went);
    const button = (className: string, id: string, run: () => void) => { const b = testid(el('button', className), id); b.type = 'button'; b.addEventListener('click', run); return b; };
    const head = el('div', 'ap-strip-head'), play = button('ap-strip-play', 'replay-play', () => this.toggle());
    const title = testid(el('strong', 'ap-strip-title'), 'replay-title'), count = testid(el('span', 'ap-strip-count'), 'replay-count');
    // Focus stays in the strip when this button goes.
    const now = button('ap-strip-now', 'replay-now', () => { play.focus({ preventScroll: true }); this.land(Infinity); this.home(true); this.say(); });
    now.textContent = input.plan.lifecycle === 'active' ? t.now : t.end;
    head.append(play, title, count, now);

    const body = el('div', 'ap-strip-body'), range = testid(el('input', 'ap-strip-range'), 'replay-range');
    Object.assign(range, { type: 'range', min: '0', max: '1000', step: '1' });
    range.setAttribute('aria-label', t.range);
    range.addEventListener('input', () => { this.move(Number(range.value) / 1000); });
    range.addEventListener('pointerdown', () => { if (this.playing) { this.halt(); this.apply(true); } });
    range.addEventListener('keydown', e => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const at = this.at?.position ?? 1, act = ({
        ArrowRight: () => this.step(1), ArrowUp: () => this.step(1), ArrowLeft: () => this.step(-1), ArrowDown: () => this.step(-1),
        PageUp: () => this.move(at + .1), PageDown: () => this.move(Math.max(0, at - .1)),
        Home: () => this.move(0), End: () => this.move(1),
      } as Record<string, () => void>)[e.key];
      if (act) { e.preventDefault(); act(); }
    });
    if (!moments) { play.disabled = true; range.disabled = true; }

    const scroller = el('div', 'ap-strip-lanes'); scroller.dataset.scrollKey = 'plan-strip';
    scroller.setAttribute('role', 'group'); scroller.setAttribute('aria-label', t.lanes);
    body.style.setProperty('--ap-tl-cover', cover(view));
    const titles = new Map(input.detail?.items.map(i => [i.id, i.title])), lanes = new Map<string, HTMLElement>();
    for (const row of view.rows.slice(0, LANES)) {
      const here = titles.has(row.id) || !input.detail, name = titles.get(row.id) ?? row.title;
      // A task that is no longer in the plan has a lane, and nothing on the map to choose.
      const lane = testid(el(here ? 'button' : 'div', 'ap-strip-lane'), `strip-lane-${row.id}`), track = el('span', 'ap-strip-track');
      const words = [name, ...rowWords(row, view, locale)].join(' · ');
      lane.title = words;
      track.setAttribute('aria-hidden', 'true'); track.append(...stretchBars(row, view));
      lane.append(el('span', 'ap-strip-name', name), track);
      if (here) { (lane as HTMLButtonElement).type = 'button'; lane.tabIndex = -1; lane.setAttribute('aria-label', words); lane.addEventListener('click', () => input.pick(row.id)); }
      lanes.set(row.id, lane); scroller.append(lane);
    }
    rove(scroller);
    if (view.rows.length > LANES) { const more = button('ap-strip-more', 'strip-more', input.history); more.textContent = t.more(view.rows.length - LANES); scroller.append(more); }

    const axis = el('div', 'ap-strip-axis'); axis.setAttribute('aria-hidden', 'true');
    axis.append(el('span', '', dayTime(view.from, view, locale)));
    const half = view.time(.5);
    if (half !== null) axis.append(el('span', 'ap-strip-mid', dayTime(half, view, locale)));
    axis.append(el('span', '', dayTime(view.to, view, locale)));
    const veil = el('span', 'ap-strip-veil'), line = el('span', 'ap-strip-line');
    veil.setAttribute('aria-hidden', 'true'); line.setAttribute('aria-hidden', 'true');
    body.append(range, scroller, veil, line, axis);
    root.append(head, body);
    const updates = new Map<number, TimelineUpdate>(), names = new Map([...input.timeline!.data!.tasks.values()].map(task => [task.id, task.title]));
    for (const [id, title] of titles) names.set(id, title);
    if (moments) { const index = new Map(moments.reports.map((r, i) => [r.revision, i])); for (const u of timelineUpdates(moments)) updates.set(index.get(u.revision)!, u); }
    return { root, input, view, moments, updates, stops: [...updates.keys()].sort((a, b) => a - b), titles: names, positions: view.reports.map(r => view.at(r.at)), play, title, count, now, range, body, scroller, lanes };
  }
}

/** One Tab stop for the lanes; the up and down arrows move inside. */
function rove(list: HTMLElement) {
  const lanes = [...list.children].filter((n): n is HTMLButtonElement => n.tagName === 'BUTTON');
  if (lanes[0]) lanes[0].tabIndex = 0;
  const go = (node: HTMLElement | undefined) => { if (node) node.focus(); };
  list.addEventListener('focusin', e => { const at = lanes.indexOf(e.target as HTMLButtonElement); if (at >= 0) for (const [i, lane] of lanes.entries()) lane.tabIndex = i === at ? 0 : -1; });
  list.addEventListener('keydown', e => {
    const at = lanes.indexOf(e.target as HTMLButtonElement), to = ({ ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: lanes.length - 1 } as Record<string, number>)[e.key];
    if (at < 0 || to === undefined || e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault(); go(lanes[to]);
  });
}

function waiting(locale: InterfaceLanguage) {
  const root = testid(el('section', 'ap-strip'), 'plan-strip'), head = el('div', 'ap-strip-head'), lanes = el('div', 'ap-strip-body ap-strip-wait');
  root.dataset.timeline = ''; root.dataset.state = 'loading'; root.setAttribute('aria-busy', 'true'); root.setAttribute('aria-label', COPY[locale].loading);
  head.append(el('span', 'ap-strip-play'), el('span', 'ap-sr', COPY[locale].loading));
  for (const [from, to] of [[0, 26], [18, 52], [46, 84], [70, 100]]) { const lane = el('i'); lane.style.marginInline = `${from}% ${100 - to}%`; lanes.append(lane); }
  lanes.setAttribute('aria-hidden', 'true'); root.append(head, lanes);
  return root;
}

/** What a finger needs, under one condition. */
const coarse = (when: string) => `${when} .ap-strip-range{--ap-thumb:22px;height:44px;margin-block:-14px -8px}${when} .ap-strip-body{--ap-lane:28px}${when} .ap-strip-now{min-height:30px}${when} .ap-strip-more{min-height:44px}${when} :is(.ap-strip-play,.ap-strip-now){position:relative}${when} :is(.ap-strip-play,.ap-strip-now)::after{content:"";position:absolute;inset:-7px}`;

export const STRIP_CSS = `
.ap-strip{box-sizing:border-box;height:100%;min-width:0;display:flex;flex-direction:column;gap:8px;padding:12px 14px 8px;border:1px solid var(--oc-border);border-radius:12px;background:color-mix(in srgb,var(--oc-fg) 3%,var(--oc-bg));container:ap-strip/inline-size;user-select:none;-webkit-user-select:none}
.ap-strip-head{flex:none;display:flex;align-items:center;gap:10px;min-height:30px;font-size:13px}
.ap-strip-play{flex:none;display:grid;place-items:center;box-sizing:border-box;width:30px;height:30px;padding:0;border:0;border-radius:50%;background:var(--oc-primary);color:var(--oc-primary-fg);cursor:pointer;transition:filter .12s,transform .12s}
.ap-strip-play .ap-icon{width:16px;height:16px;color:inherit}
.ap-strip-play:hover:not(:disabled){filter:brightness(1.08)}.ap-strip-play:active:not(:disabled){transform:scale(.94)}
.ap-strip-play:disabled{opacity:.45;cursor:default}
.ap-strip-play[data-icon="again"]{display:inline-flex;align-items:center;gap:6px;width:auto;padding:0 13px 0 9px;border-radius:15px;background:color-mix(in srgb,var(--oc-primary) 24%,var(--oc-bg));color:var(--oc-fg);font:inherit;font-size:12.5px;font-weight:600;white-space:nowrap}
.ap-strip-title{font-weight:600;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-variant-numeric:tabular-nums}
.ap-strip-title{flex:none}
.ap-strip-count{display:flex;align-items:center;gap:0 5px;flex:0 1 auto;min-width:0;color:var(--oc-muted);font-size:12.5px;white-space:nowrap;font-variant-numeric:tabular-nums}
.ap-strip-count:empty{display:none}
.ap-strip-count>.ap-glyph{flex:none;width:14px;height:14px}
.ap-strip-task{flex:0 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;color:var(--oc-fg);font-weight:500}
.ap-strip-state,.ap-strip-rest{flex:none}
.ap-strip-now{flex:none;font:inherit;font-size:12.5px;color:var(--oc-fg);background:var(--oc-bg);border:1px solid var(--oc-border);border-radius:7px;padding:3px 10px;cursor:pointer;white-space:nowrap}
.ap-strip-now[hidden]{display:none}
.ap-strip-now:hover{background:var(--oc-hover)}
.ap-strip :is(button,.ap-strip-range):focus-visible{outline:2px solid var(--oc-focus);outline-offset:2px}
.ap-strip-body{--ap-lab:0px;--ap-lane:18px;--ap-bar:0px;--ap-at:1;--ap-strip-bg:color-mix(in srgb,var(--oc-fg) 3%,var(--oc-bg));--ap-tl-known:var(--ap-strip-bg);--ap-tl-hatch:repeating-linear-gradient(135deg,color-mix(in srgb,var(--oc-fg) 18%,var(--oc-bg)) 0 1px,var(--ap-strip-bg) 1px 5px);--ap-tl-stripe:repeating-linear-gradient(115deg,var(--oc-warning) 0 5px,color-mix(in srgb,var(--oc-warning) 45%,var(--oc-bg)) 5px 9px);position:relative;flex:0 1 auto;min-height:0;display:flex;flex-direction:column}
/* The handle's rail runs over the lanes' time scale: half a handle wider on both sides, so its middle is the moment. */
.ap-strip-range{--ap-thumb:14px;flex:none;appearance:none;-webkit-appearance:none;box-sizing:border-box;height:16px;margin:0 0 2px calc(var(--ap-lab) - var(--ap-thumb)/2);width:calc(100% - var(--ap-lab) - var(--ap-bar) + var(--ap-thumb));background:linear-gradient(color-mix(in srgb,var(--oc-fg) 22%,transparent) 0 0) center/calc(100% - var(--ap-thumb)) 2px no-repeat;border-radius:8px;cursor:ew-resize;touch-action:none}
.ap-strip-range::-webkit-slider-runnable-track{height:16px;background:none}
.ap-strip-range::-webkit-slider-thumb{-webkit-appearance:none;width:var(--ap-thumb);height:var(--ap-thumb);margin-top:calc((16px - var(--ap-thumb))/2);border:0;border-radius:50%;background:var(--oc-fg)}
.ap-strip-range::-moz-range-track{height:16px;background:none}
.ap-strip-range::-moz-range-thumb{width:var(--ap-thumb);height:var(--ap-thumb);border:0;border-radius:50%;background:var(--oc-fg)}
.ap-strip-range:disabled{opacity:.4;cursor:default}
.ap .ap-strip-range:focus-visible{outline:none}
.ap-strip-range:focus-visible::-webkit-slider-thumb{box-shadow:0 0 0 2px var(--oc-bg),0 0 0 4px var(--oc-focus)}
.ap-strip-range:focus-visible::-moz-range-thumb{box-shadow:0 0 0 2px var(--oc-bg),0 0 0 4px var(--oc-focus)}
.ap-strip-lanes{flex:0 1 auto;min-height:0;overflow-x:hidden;overflow-y:auto;overscroll-behavior:contain;scroll-snap-type:y mandatory;display:flex;flex-direction:column}
.ap-strip-lane{flex:none;box-sizing:border-box;display:flex;align-items:center;width:100%;height:var(--ap-lane-fit,var(--ap-lane));margin:0;padding:0;border:0;border-radius:4px;scroll-snap-align:start;background:none;font:inherit;font-size:11.5px;color:var(--oc-muted);text-align:start}
button.ap-strip-lane{cursor:pointer}
button.ap-strip-lane:hover,.ap-strip-lane[aria-pressed="true"]{background:var(--oc-hover);color:var(--oc-fg)}
.ap .ap-strip-lane:focus-visible{outline-offset:-2px}
.ap-strip-name{display:none;flex:none;box-sizing:border-box;width:var(--ap-lab);padding-inline-end:10px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ap-strip-track{position:relative;flex:1;min-width:0;height:100%;background:var(--ap-tl-cover),var(--ap-tl-hatch)}
.ap-strip-track>i{position:absolute;top:22%;height:56%;border-radius:4px;transition:background-color .2s}
.ap-strip-track>[data-k="working"]{background:var(--oc-info)}
.ap-strip-lane[data-state="done"] [data-k="working"],.ap-strip-track>[data-k="done"]{background:var(--oc-success)}
.ap-strip-track>[data-k="blocked"]{background:var(--ap-tl-stripe)}
.ap-strip-more{box-sizing:border-box;height:var(--ap-lane-fit,var(--ap-lane));scroll-snap-align:start;flex:none;align-self:flex-start;font:inherit;font-size:11.5px;color:var(--oc-muted);background:none;border:0;padding:0;cursor:pointer}
.ap-strip-more:hover{color:var(--oc-fg)}
/* What comes after the moment stays visible behind a veil that ends exactly at the line. */
.ap-strip-veil,.ap-strip-line{display:none;position:absolute;pointer-events:none;top:18px;bottom:18px;left:calc(var(--ap-lab) + (100% - var(--ap-lab) - var(--ap-bar))*var(--ap-at))}
.ap-strip-veil{right:var(--ap-bar);background:color-mix(in srgb,var(--ap-strip-bg) 74%,transparent)}
.ap-strip-line{top:9px;width:2px;margin-left:-1px;background:var(--oc-fg)}
.ap-strip-line{display:block}
.ap-strip[data-moment] .ap-strip-veil{display:block}
.ap-strip-axis{flex:none;position:relative;display:flex;justify-content:space-between;align-items:end;height:18px;margin-inline:var(--ap-lab) var(--ap-bar);font-size:11px;color:var(--oc-muted);white-space:nowrap;font-variant-numeric:tabular-nums}
.ap-strip-mid{position:absolute;left:50%;transform:translateX(-50%)}
.ap-strip-wait{gap:8px;padding-top:18px}
.ap-strip-wait>i{height:10px;border-radius:4px;background:color-mix(in srgb,var(--oc-fg) 8%,transparent)}
[data-state="loading"] .ap-strip-play{background:color-mix(in srgb,var(--oc-fg) 8%,transparent)}
/* The moment is always readable: on a narrow strip its place in the order stands under it. */
@container ap-strip (max-width:480px){
  .ap-strip-head{display:grid;grid-template-columns:auto minmax(0,1fr) auto;gap:0 10px;min-height:36px;line-height:1.35}
  .ap-strip-play,.ap-strip-now{grid-row:1/span 2}.ap-strip-title{grid-column:2;white-space:normal}.ap-strip-count{grid-area:2/2}
  .ap-strip:not([data-moment]) .ap-strip-title,.ap-strip-head>.ap-strip-title:not(:has(+.ap-strip-count:not(:empty))){grid-row:1/span 2}
  .ap-strip-now{grid-column:3}
}
/* Beside a task's details, or on a small phone: the way back wraps and stands beside the moment only, so neither breaks a word of the other. */
@container ap-strip (max-width:340px){
  .ap-strip-now{grid-row:1;max-width:106px;line-height:1.25;white-space:normal}.ap-strip-count{grid-column:2/-1}
}
@container ap-strip (max-width:300px){.ap-strip-mid{display:none}}
@container ap-strip (min-width:290px) and (max-width:519px){.ap-strip-body{--ap-lab:118px}.ap-strip-name{display:block}.ap-strip-mid{display:none}}
@container ap-strip (min-width:520px){.ap-strip-body{--ap-lab:clamp(130px,26%,210px);--ap-lane:22px}.ap-strip-name{display:block}}
/* A lane is a second way to its card, so on touch it is lower than the other targets. The host's hint comes first, then the media query. */
${coarse('html[data-device-pointer="coarse"]')}
@media(pointer:coarse){${coarse('html:not([data-device-pointer="fine"])')}}
@media(prefers-reduced-motion:reduce){.ap-strip *{transition:none!important}}
@media(forced-colors:active){
  .ap-strip-body{--ap-tl-known:Canvas;--ap-tl-hatch:repeating-linear-gradient(135deg,CanvasText 0 1px,Canvas 1px 6px);--ap-tl-stripe:repeating-linear-gradient(90deg,CanvasText 0 4px,Canvas 4px 6px)}
  .ap-strip-track,.ap-strip-veil,.ap-strip-line,.ap-strip-play{forced-color-adjust:none}
  .ap-strip-track>[data-k="working"]{background:Highlight}
  .ap-strip-lane[data-state="done"] [data-k="working"],.ap-strip-track>[data-k="done"]{background:CanvasText}
  .ap .ap-strip-range:focus-visible{outline:2px solid Highlight}
  .ap-strip-range{forced-color-adjust:none;background:linear-gradient(CanvasText 0 0) center/calc(100% - var(--ap-thumb)) 1px no-repeat}
  .ap-strip-range::-webkit-slider-thumb{background:ButtonText}.ap-strip-range::-moz-range-thumb{background:ButtonText}
  .ap-strip-line{background:CanvasText}.ap-strip-veil{background:color-mix(in srgb,Canvas 74%,transparent)}
  .ap-strip-play{background:ButtonFace;color:ButtonText;border:1px solid ButtonText}
  .ap-strip-lane[aria-pressed="true"]{outline:2px solid Highlight;outline-offset:-2px}
}
`;
