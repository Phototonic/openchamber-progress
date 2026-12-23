// The strip under a plan's map (docs/ui/map.md, Timeline strip): one lane per task, and the replay that puts the map, the
// progress bar and the lanes back to an earlier report. It draws reported states only and always says which report is shown.
// The moment belongs to the frame and to one plan on its Map; nothing is stored, and nothing runs once the strip is gone.
import { el, testid } from './components.ts';
import type { InterfaceLanguage } from './i18n.ts';
import type { MapMoment } from './dependency-map-reading.ts';
import { summaryText, type ItemStatus, type PlanDetail, type PlanSummary, type PlanView } from './model.ts';
import type { ProgressFacts, ProgressLine } from './plan-header.ts';
import { icon } from './primitives.ts';
import type { BarTask } from './progress-bar.ts';
import { timelineMoments, type TimelineData, type TimelineMoments, type TimelineView } from './timeline-model.ts';
import type { TimelineReading } from './timeline-reading.ts';
import { cover, dayTime, lanesOf, rowWords, stretchBars } from './timeline-view.ts';

/** From the first report to the last, however long the plan took. */
const REPLAY_MS = 7000;
/** The map is patched at most this often while playing. */
const PATCH_MS = 50;
/** Lanes of a very long plan; History has them all. */
const LANES = 120;

const COPY = {
  en: { going: 'How it’s going', went: 'How it went', at: (t: string) => `As it was at ${t}`, of: (i: number, n: number) => `update ${i} of ${n}`,
    play: 'Replay', pause: 'Pause', playHint: 'Watch the plan from its first report', next: 'Next update', now: 'Back to now', end: 'Back to the end',
    range: 'Wind the plan back', current: 'Now', last: 'The end', lanes: 'Tasks by time', more: (n: number) => `${n} more in History`, loading: 'Loading the timeline…' },
  ru: { going: 'Как идёт работа', went: 'Как шла работа', at: (t: string) => `Как было в ${t}`, of: (i: number, n: number) => `обновление ${i} из ${n}`,
    play: 'Повтор', pause: 'Пауза', playHint: 'Посмотреть план с первого отчёта', next: 'Следующее обновление', now: 'Вернуться к текущему', end: 'Вернуться к концу',
    range: 'Отмотать план назад', current: 'Сейчас', last: 'Конец', lanes: 'Задачи по времени', more: (n: number) => `Ещё в истории: ${n}`, loading: 'Загрузка хронологии…' },
  'zh-CN': { going: '进展过程', went: '过程回顾', at: (t: string) => `${t} 时的状态`, of: (i: number, n: number) => `第 ${i} 次更新，共 ${n} 次`,
    play: '回放', pause: '暂停', playHint: '从第一次报告开始观看计划', next: '下一次更新', now: '回到现在', end: '回到结尾',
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
  history(): void;
  /** The header's line, with the facts it shows when nothing is wound back. */
  progress: { line: ProgressLine; facts: ProgressFacts } | null;
}
interface Moment { index: number; label: string; words: string; states: ReadonlyMap<string, ItemStatus> }
interface Drawn {
  root: HTMLElement; input: ReplayPaint; view: TimelineView; moments: TimelineMoments | null; positions: number[];
  play: HTMLButtonElement; title: HTMLElement; count: HTMLElement; now: HTMLButtonElement; range: HTMLInputElement; body: HTMLElement; scroller: HTMLElement;
  lanes: Map<string, HTMLElement>;
}

const calm = () => !!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

export class PlanReplay {
  private scope: string | null = null;
  /** The report shown, and where the handle stands. Null: the plan as it is now. */
  private at: { revision: number; position: number | null } | null = null;
  private playing: { from: number; start: number | null; frame: number } | null = null;
  private drawn: Drawn | null = null;
  private painted = false;
  private steady: { scope: string; map: ReadonlyMap<string, ItemStatus>; revision: number } | null = null;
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
    if (detail?.revision === data.revision && (this.steady?.scope !== timeline.scope || this.steady.revision !== data.revision))
      this.steady = { scope: timeline.scope, revision: data.revision, map: new Map(detail.items.filter(i => i.kind === 'task' && !data.tasks.has(i.id)).map(i => [i.id, i.status])) };
    // Newer reports arrive before the timeline is read again: what was constant until then still was.
    if (this.steady?.scope !== timeline.scope) return null;
    if (this.memo?.data !== data || this.memo.steady !== this.steady.map) this.memo = { data, steady: this.steady.map, moments: timelineMoments(data, this.steady.map) };
    return this.memo.moments;
  }

  /** The next paint of this plan's map shows this report. */
  goTo(scope: string, revision: number) { this.halt(); this.scope = scope; this.at = { revision, position: null }; }

  beginPaint() { this.painted = false; }
  /** After every paint: without a strip on screen the replay is over. */
  endPaint() { if (!this.painted) this.leave(); else this.fit(); }
  /** Ends the replay without touching what is painted: the view is gone or about to go. */
  leave() { this.halt(); this.at = null; this.drawn = null; this.shown = null; this.scope = null; this.selected = null; }
  /** The frame is hidden: back to now, in place. */
  retire() { this.halt(); if (this.at) { this.at = null; this.apply(true); } }

  /** The strip of this paint, and the moment the map is painted at. No strip: the map takes the room. */
  paint(input: ReplayPaint): { strip: HTMLElement | null; moment: MapMoment | null } {
    const { timeline } = input;
    const data = timeline?.data ?? null, view = data ? lanesOf(data) : null;
    if (timeline && this.scope !== timeline.scope) { this.halt(); this.at = null; this.scope = timeline.scope; }
    const drawable = !!view && view.reports.length > 1 && view.rows.length > 0 && view.to > view.from;
    if (!timeline || !drawable) {
      // Only a strip on screen is read for, so the place of one is held while there may be something to draw.
      if (!timeline?.loading) return { strip: null, moment: null };
      this.painted = true; this.drawn = null;
      return { strip: waiting(input.locale), moment: null };
    }
    this.painted = true;
    const moments = this.moments(timeline, input.detail), before = this.drawn;
    this.drawn = this.draw(input, view, moments);
    // The rows are being read again: the reader's moment waits for them.
    if (!moments) this.halt();
    if (this.at && moments) {
      let index = moments.reports.findIndex(r => r.revision >= this.at!.revision);
      if (index < 0 || index === moments.reports.length - 1 && this.at.position === null) { this.at = null; index = moments.reports.length - 1; }
      // New reports move the scale; the reader keeps the report they were on.
      if (this.at) {
        if (this.at.position === null || before?.view !== view) this.at.position = this.drawn.positions[index];
        this.at.revision = moments.reports[index].revision;
      }
      if (this.at && this.playing && before?.view !== view) { this.playing.from = this.at.position ?? 0; this.playing.start = null; }
    }
    this.apply(true);
    const moment = this.moment();
    return { strip: this.drawn.root, moment: moment && { statusOf: id => moment.states.get(id), label: moment.label } };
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
    return { index, label, words: t.of(index + 1, d.moments.reports.length), states: d.moments.states(index) };
  }

  private halt() { if (this.playing) cancelAnimationFrame(this.playing.frame); this.playing = null; if (this.late) clearTimeout(this.late); this.late = 0; }

  /** Puts the handle at a place on the scale: the last report at or before it is shown. The right end is now. */
  private move(position: number) {
    const d = this.drawn; if (!d?.moments) return;
    if (position >= 1) { this.at = null; this.halt(); this.apply(true); return; }
    let index = 0;
    for (let i = 1; i < d.positions.length; i++) if (d.positions[i] <= position + 1e-6) index = i;
    this.at = { revision: d.moments.reports[index].revision, position: Math.max(0, position) };
    this.apply();
  }
  /** One report on or back, whatever their distance on the scale. */
  private step(by: 1 | -1) {
    const d = this.drawn; if (!d?.moments) return;
    this.halt();
    const count = d.moments.reports.length, now = this.moment()?.index ?? count - 1, next = now + by;
    if (next < 0) return;
    if (next >= count - 1) this.at = null; else this.at = { revision: d.moments.reports[next].revision, position: d.positions[next] };
    this.apply(true);
  }
  private toggle() {
    const d = this.drawn; if (!d?.moments) return;
    if (calm()) { this.halt(); if (this.at) this.step(1); else { this.at = { revision: d.moments.reports[0].revision, position: d.positions[0] }; this.apply(true); } return; }
    if (this.playing) { this.halt(); this.apply(true); return; }
    this.playing = { from: this.at?.position ?? 0, start: null, frame: 0 };
    this.move(this.playing.from);
    this.tick();
  }
  private tick() {
    const run = this.playing; if (!run) return;
    run.frame = requestAnimationFrame(now => {
      if (this.playing !== run) return;
      if (!this.drawn?.root.isConnected || document.visibilityState === 'hidden') { this.retire(); return; }
      run.start ??= now;
      this.move(run.from + (now - run.start) / REPLAY_MS);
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
    const icons = calm() ? 'step' : this.playing ? 'pause' : 'play', name = calm() ? t.next : this.playing ? t.pause : t.play;
    if (d.play.dataset.icon !== icons) { d.play.dataset.icon = icons; d.play.replaceChildren(icon(icons)); d.play.setAttribute('aria-label', name); d.play.title = icons === 'play' ? t.playHint : name; }
    const index = moment?.index ?? -1, time = performance.now();
    if (!force && this.shown?.index === index) return;
    // Reports can follow each other faster than a picture is worth drawing; the last one always lands.
    if (!force && this.playing && this.shown && time - this.shown.time < PATCH_MS) {
      if (!this.late) this.late = setTimeout(() => { this.late = 0; this.apply(); }, PATCH_MS) as unknown as number;
      return;
    }
    const before = this.shown?.index; this.shown = { index, time };
    d.root.toggleAttribute('data-moment', !!moment);
    d.title.textContent = moment?.label ?? (closed ? t.went : t.going);
    d.count.textContent = moment ? moment.words : '';
    d.now.hidden = !moment || !!this.playing;
    const facts = moment ? this.facts(d, moment.states) : d.input.progress?.facts ?? null;
    d.range.setAttribute('aria-valuetext', moment ? [moment.label, moment.words, ...(facts ? [summaryText(facts.summary, locale)] : [])].join(', ') : closed ? t.last : t.current);
    const states = moment?.states ?? d.moments?.states(d.moments.reports.length - 1);
    let changed: string | null = null;
    for (const [id, lane] of d.lanes) {
      const state = states?.get(id) ?? '';
      if (lane.dataset.state === state) continue;
      if (lane.dataset.state !== undefined && state && state !== 'pending') changed ??= id;
      lane.dataset.state = state;
    }
    if (changed && this.playing && before !== undefined) this.reveal(changed);
    if (facts) d.input.progress!.line.show(facts, moment?.label ?? null);
    // Within a paint the map is given the moment itself; `show` then finds nothing painted yet.
    if (d.root.isConnected) d.input.show(moment && { statusOf: id => moment.states.get(id), label: moment.label });
  }

  /** The count and the blocks as that report had them, tasks that have since been removed included. */
  private facts(d: Drawn, states: ReadonlyMap<string, ItemStatus>): ProgressFacts {
    const n = { done: 0, working: 0, blocked: 0, pending: 0, skipped: 0 } satisfies Record<ItemStatus, number>, tasks: BarTask[] = [], seen = new Set<string>();
    const add = (id: string, title: string) => { const status = states.get(id); if (!status || seen.has(id)) return; seen.add(id); n[status]++; tasks.push({ id, title, status }); };
    for (const item of d.input.detail?.items ?? []) if (item.kind === 'task') add(item.id, item.title);
    for (const task of d.input.timeline!.data!.tasks.values()) add(task.id, task.title);
    const total = n.done + n.working + n.blocked + n.pending;
    const summary: PlanSummary = { done: n.done, total, remaining: total - n.done, skipped: n.skipped, working: n.working, blocked: n.blocked, percent: total ? Math.round(n.done / total * 100) : null };
    return { summary, tasks, pending: n.pending };
  }

  private reveal(id: string) {
    const d = this.drawn, lane = d?.lanes.get(id); if (!d || !lane || !d.root.isConnected) return;
    const box = d.scroller.getBoundingClientRect(), at = lane.getBoundingClientRect();
    if (at.top < box.top) d.scroller.scrollTop -= box.top - at.top; else if (at.bottom > box.bottom) d.scroller.scrollTop += at.bottom - box.bottom;
  }
  /** The scale, the handle and the axis end where the bars do, also beside a scroll bar. */
  private fit() {
    const d = this.drawn; if (!d?.root.isConnected) return;
    d.body.style.setProperty('--ap-bar', `${Math.max(0, d.scroller.offsetWidth - d.scroller.clientWidth)}px`);
    // Once: a repaint leaves the lanes where the reader scrolled them.
    if (this.toReveal) this.reveal(this.toReveal);
    this.toReveal = null;
  }

  private draw(input: ReplayPaint, view: TimelineView, moments: TimelineMoments | null): Drawn {
    const { locale } = input, t = COPY[locale];
    const root = testid(el('section', 'ap-strip'), 'plan-strip');
    root.dataset.timeline = ''; root.setAttribute('aria-label', input.plan.lifecycle === 'active' ? t.going : t.went);
    const button = (className: string, id: string, run: () => void) => { const b = testid(el('button', className), id); b.type = 'button'; b.addEventListener('click', run); return b; };
    const head = el('div', 'ap-strip-head'), play = button('ap-strip-play', 'replay-play', () => this.toggle());
    const title = testid(el('strong', 'ap-strip-title'), 'replay-title'), count = testid(el('span', 'ap-strip-count'), 'replay-count');
    // Focus stays in the strip when this button goes.
    const now = button('ap-strip-now', 'replay-now', () => { play.focus({ preventScroll: true }); this.halt(); this.at = null; this.apply(true); });
    now.textContent = input.plan.lifecycle === 'active' ? t.now : t.end;
    head.append(play, title, count, now);

    const body = el('div', 'ap-strip-body'), range = testid(el('input', 'ap-strip-range'), 'replay-range');
    Object.assign(range, { type: 'range', min: '0', max: '1000', step: '1' });
    range.setAttribute('aria-label', t.range);
    range.addEventListener('input', () => { const value = Number(range.value); this.halt(); this.move(value / 1000); });
    range.addEventListener('keydown', e => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const at = this.at?.position ?? 1, act = ({
        ArrowRight: () => this.step(1), ArrowUp: () => this.step(1), ArrowLeft: () => this.step(-1), ArrowDown: () => this.step(-1),
        PageUp: () => { this.halt(); this.move(at + .1); }, PageDown: () => { this.halt(); this.move(Math.max(0, at - .1)); },
        Home: () => { this.halt(); this.move(0); }, End: () => { this.halt(); this.move(1); },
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
    return { root, input, view, moments, positions: view.reports.map(r => view.at(r.at)), play, title, count, now, range, body, scroller, lanes };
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

export const STRIP_CSS = `
.ap-strip{box-sizing:border-box;height:100%;min-width:0;display:flex;flex-direction:column;gap:8px;padding:12px 14px 8px;border:1px solid var(--oc-border);border-radius:12px;background:color-mix(in srgb,var(--oc-fg) 3%,var(--oc-bg));container:ap-strip/inline-size;user-select:none;-webkit-user-select:none}
.ap-strip-head{flex:none;display:flex;align-items:center;gap:10px;min-height:30px;font-size:13px}
.ap-strip-play{flex:none;display:grid;place-items:center;box-sizing:border-box;width:30px;height:30px;padding:0;border:0;border-radius:50%;background:var(--oc-primary);color:var(--oc-primary-fg);cursor:pointer;transition:filter .12s,transform .12s}
.ap-strip-play .ap-icon{width:16px;height:16px;color:inherit}
.ap-strip-play:hover:not(:disabled){filter:brightness(1.08)}.ap-strip-play:active:not(:disabled){transform:scale(.94)}
.ap-strip-play:disabled{opacity:.45;cursor:default}
.ap-strip-title{font-weight:600;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-variant-numeric:tabular-nums}
.ap-strip-count{color:var(--oc-muted);font-size:12px;white-space:nowrap;font-variant-numeric:tabular-nums}
.ap-strip-count:empty{display:none}
.ap-strip-now{font:inherit;font-size:12.5px;color:var(--oc-fg);background:var(--oc-bg);border:1px solid var(--oc-border);border-radius:7px;padding:3px 10px;cursor:pointer;white-space:nowrap}
.ap-strip-now[hidden]{display:none}
.ap-strip-now:hover{background:var(--oc-hover)}
.ap-strip :is(button,.ap-strip-range):focus-visible{outline:2px solid var(--oc-focus);outline-offset:2px}
.ap-strip-body{--ap-lab:0px;--ap-bar:0px;--ap-at:1;--ap-strip-bg:color-mix(in srgb,var(--oc-fg) 3%,var(--oc-bg));--ap-tl-known:var(--ap-strip-bg);--ap-tl-hatch:repeating-linear-gradient(135deg,color-mix(in srgb,var(--oc-fg) 18%,var(--oc-bg)) 0 1px,var(--ap-strip-bg) 1px 5px);--ap-tl-stripe:repeating-linear-gradient(115deg,var(--oc-warning) 0 5px,color-mix(in srgb,var(--oc-warning) 45%,var(--oc-bg)) 5px 9px);position:relative;flex:1 1 auto;min-height:0;display:flex;flex-direction:column}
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
.ap-strip-lanes{flex:0 1 auto;min-height:0;overflow-x:hidden;overflow-y:auto;overscroll-behavior:contain;scrollbar-width:thin;display:flex;flex-direction:column}
.ap-strip-lane{flex:none;box-sizing:border-box;display:flex;align-items:center;width:100%;height:18px;margin:0;padding:0;border:0;border-radius:4px;background:none;font:inherit;font-size:11.5px;color:var(--oc-muted);text-align:start}
button.ap-strip-lane{cursor:pointer}
button.ap-strip-lane:hover,.ap-strip-lane[aria-pressed="true"]{background:var(--oc-hover);color:var(--oc-fg)}
.ap .ap-strip-lane:focus-visible{outline-offset:-2px}
.ap-strip-name{display:none;flex:none;box-sizing:border-box;width:var(--ap-lab);padding-inline-end:10px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ap-strip-track{position:relative;flex:1;min-width:0;height:100%;background:var(--ap-tl-cover),var(--ap-tl-hatch)}
.ap-strip-track>i{position:absolute;top:22%;height:56%;border-radius:4px;transition:background-color .2s}
.ap-strip-track>[data-k="working"]{background:var(--oc-info)}
.ap-strip-lane[data-state="done"] [data-k="working"],.ap-strip-track>[data-k="done"]{background:var(--oc-success)}
.ap-strip-track>[data-k="blocked"]{background:var(--ap-tl-stripe)}
.ap-strip-more{flex:none;align-self:flex-start;font:inherit;font-size:11.5px;color:var(--oc-muted);background:none;border:0;padding:4px 0;cursor:pointer}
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
  .ap-strip-head{display:grid;grid-template-columns:30px minmax(0,1fr) auto;gap:0 10px;min-height:36px;line-height:1.35}
  .ap-strip-play,.ap-strip-now{grid-row:1/span 2}.ap-strip-title{grid-column:2;white-space:normal}.ap-strip-count{grid-area:2/2}
  .ap-strip:not([data-moment]) .ap-strip-title,.ap-strip-head>.ap-strip-title:not(:has(+.ap-strip-count:not(:empty))){grid-row:1/span 2}
  .ap-strip-now{grid-column:3}
}
@container ap-strip (max-width:300px){.ap-strip-mid{display:none}}
@container ap-strip (min-width:520px){.ap-strip-body{--ap-lab:clamp(130px,26%,210px)}.ap-strip-name{display:block}.ap-strip-lane{height:22px}}
@media(pointer:coarse){html:not([data-device-pointer="fine"]) .ap-strip{--ap-coarse:1}html:not([data-device-pointer="fine"]) .ap-strip-range{--ap-thumb:22px;height:44px;margin-block:-14px -8px}html:not([data-device-pointer="fine"]) .ap-strip-lane{height:28px}html:not([data-device-pointer="fine"]) .ap-strip-now{min-height:30px}html:not([data-device-pointer="fine"]) .ap-strip-play,html:not([data-device-pointer="fine"]) .ap-strip-now{position:relative}html:not([data-device-pointer="fine"]) :is(.ap-strip-play,.ap-strip-now)::after{content:"";position:absolute;inset:-7px -4px}}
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
