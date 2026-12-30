// The Timeline of a plan's History (docs/ui/document-history.md, Timeline): one bar row per task, with its words beside it.
import { el, testid } from './components.ts';
import { absoluteTime, clockTime, elapsedText, formatCount } from './format.ts';
import type { InterfaceLanguage } from './i18n.ts';
import type { SessionLabel } from './live.ts';
import { statusLabel, type ItemStatus, type PlanDetail } from './model.ts';
import { partState, readAgain } from './notices.ts';
import { recovers } from './focus-handoff.ts';
import { icon } from './primitives.ts';
import { info } from './reading-ui.ts';
import type { ReadFailure } from './source.ts';
import { SILENCE_MS, timelineView, type RunBar, type Silence, type Stretch, type TimelineData, type TimelineRow, type TimelineView } from './timeline-model.ts';

/** Task rows shown at first and added by each press of the button below them. */
export const ROWS = 60;
/** Overlapping runs drawn under one task; the open row lists all of them. */
const RUN_LANES = 4;
/** More reports than this would hide the line they mark. */
const TICKS = 60;

type Forms = [one: string, few: string, many: string];
const count = (n: number, forms: Forms, locale: InterfaceLanguage) => {
  const form = new Intl.PluralRules(locale).select(n);
  return `${formatCount(n, locale)} ${forms[form === 'one' ? 0 : form === 'few' ? 1 : 2]}`;
};
const EN = {
  timeline: 'Timeline', what: 'the timeline',
  unknown: 'No reports', run: 'Sub-agent run', whole: 'Whole plan', loose: 'Sub-agent runs without a task',
  about: 'About the timeline',
  rules: [
    `Only reports are drawn. If more than ${SILENCE_MS / 60_000} minutes pass between two reports, nobody said whether work went on, so that time is hatched.`,
    'A blocked task stays blocked until a report changes it, however long that takes.',
    'A stretch that is not finished ends at the last report. Marks on the first line are reports; with many reports they are left out.',
    'The times at the top are for the whole plan. It counts as blocked only while no task was in progress.',
    'Sub-agent runs are recorded by OpenChamber. They stand under a task when their session was assigned to it.',
  ],
  folded: 'Long stretches without reports are drawn shorter than they were, also where a task was blocked.',
  one: 'There is only one report so far. The timeline starts with the second one.',
  lone: 'Only one report of this plan can still be read, so there is nothing to draw.',
  none: 'The reports of this plan can no longer be read, so there is nothing to draw.',
  idle: 'No task was in progress or blocked in these reports.',
  cut: (n: string) => `Only the newest ${n} updates are shown. Earlier ones are not on this timeline.`,
  missing: (n: number) => n === 1 ? '1 update could not be read. The time around it is hatched.' : `${n} updates could not be read. The time around them is hatched.`,
  runsPartial: 'Some sub-agent runs are missing here.',
  others: (n: number) => `${count(n, ['other task was', 'other tasks were', 'other tasks were'], 'en')} never in progress or blocked in these reports.`,
  stale: 'Newer reports could not be loaded.', again: 'Try again',
  more: (n: string) => `Show ${n} more tasks`,
  runs: (n: number) => count(n, ['sub-agent run', 'sub-agent runs', 'sub-agent runs'], 'en'),
  earlier: 'it was already so in the oldest update shown',
  end: {
    removed: 'then removed from the plan', last: 'still so in the last report', silence: 'no report for a long time after this', gap: 'the next update could not be read', closed: 'the plan was closed',
  } as Record<Exclude<Stretch['end'], ItemStatus>, string>,
  then: (status: string) => `then ${status}`,
  silence: { silence: 'No reports', gap: 'An update that could not be read', closed: 'The plan was closed' } as Record<Silence['why'], string>,
  quiet: 'no report during this time',
  steady: 'No long stretch without reports.',
  reason: 'Reason: ', now: 'moment of one report', lastReport: 'Last report: ',
  ran: { succeeded: 'Finished', failed: 'Failed', interrupted: 'Interrupted', running: 'Running at its last record', unknown: 'Outcome unknown' },
  runOpen: 'its end was not recorded',
};
const RU: typeof EN = {
  timeline: 'Хронология', what: 'хронология',
  unknown: 'Нет отчётов', run: 'Запуск субагента', whole: 'Весь план', loose: 'Запуски субагентов без задачи',
  about: 'О хронологии',
  rules: [
    `Показано только то, что есть в отчётах. Если между двумя отчётами прошло больше ${SILENCE_MS / 60_000} минут, никто не сообщил, шла ли работа, поэтому это время заштриховано.`,
    'Заблокированная задача остаётся такой, пока отчёт это не изменит, сколько бы времени ни прошло.',
    'Незавершённый отрезок заканчивается на последнем отчёте. Отметки на первой строке — это отчёты; если их много, отметок нет.',
    'Время вверху относится ко всему плану. Он считается заблокированным, только пока ни одна задача не в работе.',
    'Запуски субагентов записывает OpenChamber. Они стоят под задачей, если их сессия была на неё назначена.',
  ],
  folded: 'Долгие промежутки без отчётов показаны короче, чем были, в том числе у заблокированных задач.',
  one: 'Пока есть только один отчёт. Хронология начнётся со второго.',
  lone: 'Можно прочитать только один отчёт этого плана, поэтому показать нечего.',
  none: 'Отчёты этого плана больше нельзя прочитать, поэтому показать нечего.',
  idle: 'В отчётах нет задач в работе или заблокированных.',
  cut: n => `Показаны только последние обновления: ${n}. Более ранних на этой хронологии нет.`,
  missing: n => `Не удалось прочитать обновления: ${n}. Время рядом с ними заштриховано.`,
  runsPartial: 'Здесь показаны не все запуски субагентов.',
  others: n => `Ещё ${count(n, ['задача', 'задачи', 'задач'], 'ru')} без отметок о работе или блокировке в этих отчётах.`,
  stale: 'Не удалось загрузить новые отчёты.', again: 'Повторить',
  more: n => `Показать ещё задачи: ${n}`,
  runs: n => count(n, ['запуск субагента', 'запуска субагентов', 'запусков субагентов'], 'ru'),
  earlier: 'так было уже в самом раннем показанном обновлении',
  end: {
    removed: 'затем удалена из плана', last: 'так и в последнем отчёте', silence: 'после этого долго не было отчётов', gap: 'следующее обновление не удалось прочитать', closed: 'план закрыт',
  },
  then: status => `затем «${status}»`,
  silence: { silence: 'Нет отчётов', gap: 'Обновление, которое не удалось прочитать', closed: 'План был закрыт' },
  quiet: 'за это время отчётов не было',
  steady: 'Долгих промежутков без отчётов нет.',
  reason: 'Причина: ', now: 'момент одного отчёта', lastReport: 'Последний отчёт: ',
  ran: { succeeded: 'Завершён', failed: 'Ошибка', interrupted: 'Прерван', running: 'Выполнялся при последней записи', unknown: 'Результат неизвестен' },
  runOpen: 'его окончание не записано',
};
const ZH: typeof EN = {
  timeline: '时间线', what: '时间线',
  unknown: '没有报告', run: '子代理运行', whole: '整个计划', loose: '未关联任务的子代理运行',
  about: '关于时间线',
  rules: [
    `这里只画出报告过的内容。如果两次报告相隔超过 ${SILENCE_MS / 60_000} 分钟，就无人说明工作是否在继续，因此这段时间显示为斜线。`,
    '受阻的任务在报告改变其状态之前一直算作受阻，无论过了多久。',
    '未结束的时段止于最后一次报告。第一行上的刻度表示报告；报告很多时不显示刻度。',
    '顶部的时间针对整个计划。只有在没有任务进行中时，才算作受阻。',
    '子代理运行由 OpenChamber 记录。会话被分配给某个任务时，运行会显示在该任务下方。',
  ],
  folded: '较长的无报告时段画得比实际短，受阻的任务也是如此。',
  one: '目前只有一次报告。有第二次报告后才会出现时间线。',
  lone: '此计划只有一次报告仍可读取，因此没有可显示的内容。',
  none: '此计划的报告已无法读取，因此没有可显示的内容。',
  idle: '这些报告中没有进行中或受阻的任务。',
  cut: n => `仅显示最新的 ${n} 次更新。更早的更新不在此时间线上。`,
  missing: n => `有 ${n} 次更新无法读取。其前后的时间显示为斜线。`,
  runsPartial: '此处缺少部分子代理运行。',
  others: n => `另有 ${n} 个任务在这些报告中从未处于进行中或受阻状态。`,
  stale: '无法加载较新的报告。', again: '重试',
  more: n => `再显示 ${n} 个任务`,
  runs: n => `${n} 次子代理运行`,
  earlier: '在显示的最早更新中已是如此',
  end: {
    removed: '随后从计划中移除', last: '最后一次报告中仍是如此', silence: '此后很久没有报告', gap: '下一次更新无法读取', closed: '计划已关闭',
  },
  then: status => `随后“${status}”`,
  silence: { silence: '没有报告', gap: '无法读取的更新', closed: '计划已关闭' },
  quiet: '这段时间没有报告',
  steady: '没有较长的无报告时段。',
  reason: '原因：', now: '仅一次报告的时刻', lastReport: '最后一次报告：',
  ran: { succeeded: '已结束', failed: '失败', interrupted: '已中断', running: '最后一次记录时运行中', unknown: '结果未知' },
  runOpen: '未记录结束时间',
};
export const TIMELINE_COPY: Record<InterfaceLanguage, typeof EN> = { en: EN, ru: RU, 'zh-CN': ZH };

const pct = (n: number) => `${Math.round(n * 1e5) / 1e3}%`;
const views = new WeakMap<TimelineData, { view: TimelineView | null }>();
/** The tasks' own lanes, without sub-agent runs: the scale then ends at the last report. */
export function lanesOf(data: TimelineData): TimelineView | null {
  let known = views.get(data);
  if (!known) views.set(data, known = { view: timelineView({ ...data, runs: null }) });
  return known.view;
}
/** A time of day, with its day where the timeline covers more than one. */
export function dayTime(ms: number, v: Pick<TimelineView, 'from' | 'to'>, locale: InterfaceLanguage) {
  if (new Date(v.from).toDateString() === new Date(v.to).toDateString()) return clockTime(ms, locale);
  try { return new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(ms); } catch { return absoluteTime(new Date(ms).toISOString(), locale); }
}
function place(node: HTMLElement, v: TimelineView, from: number, to: number, least: number) {
  const a = v.at(from), b = v.at(to);
  node.style.left = `min(${pct(a)},calc(100% - ${least}px))`; node.style.width = `max(${least}px,${pct(b - a)})`;
  return node;
}
/** One gradient serves every row: it covers the hatching wherever reports follow each other. */
export function cover(v: TimelineView) {
  const last = v.reports.at(-1)!.at, stops: string[] = [], holes = [...v.silences, ...(v.to > last ? [{ from: last, to: v.to }] : [])];
  let known = 0;
  for (const hole of holes) { const a = pct(v.at(hole.from)), b = pct(v.at(hole.to)); stops.push(`var(--ap-tl-known) ${pct(known)} ${a}`, `transparent ${a} ${b}`); known = v.at(hole.to); }
  stops.push(`var(--ap-tl-known) ${pct(known)} 100%`);
  return `linear-gradient(90deg,${stops.join(',')})`;
}
/** A task's bars; one that was reported done without ever being in progress has a mark at that report. */
export function stretchBars(row: Pick<TimelineRow, 'stretches' | 'done'>, v: TimelineView) {
  const bars = row.stretches.map(s => { const bar = place(el('i', 'ap-tl-bar'), v, s.from, s.to, 4); bar.dataset.k = s.kind; return bar; });
  if (row.done !== null && !row.stretches.some(s => s.to === row.done)) { const mark = place(el('i', 'ap-tl-bar'), v, row.done, row.done, 6); mark.dataset.k = 'done'; bars.push(mark); }
  return bars;
}
/** What the bars say: how long the task was in progress and blocked, and when it was done. */
export function rowWords(r: Pick<TimelineRow, 'working' | 'blocked' | 'stretches' | 'done'>, v: TimelineView, locale: InterfaceLanguage) {
  return [...(['working', 'blocked'] as const).flatMap(k => r.stretches.some(s => s.kind === k) ? [`${statusLabel(k, locale)} ${elapsedText(r[k], locale)}`] : []),
    ...(r.done !== null ? [`${statusLabel('done', locale)} ${dayTime(r.done, v, locale)}`] : [])];
}

export interface TimelineBlock {
  data: TimelineData | null; loading: boolean; failure: ReadFailure | null; detail: PlanDetail | null; rows: number; locale: InterfaceLanguage; label: SessionLabel;
  retry(): void;
  /** `first`: the first row this adds, which takes focus. */
  more(rows: number, first: string): void;
}

export function timelineBlock(o: TimelineBlock): HTMLElement {
  const { data, locale } = o, t = TIMELINE_COPY[locale], root = testid(el('section', 'ap-section ap-tl'), 'history-timeline-view');
  // The reader goes on only while a timeline is on screen (timeline-reading.ts).
  root.dataset.timeline = '';
  root.setAttribute('aria-label', t.timeline);
  const note = (text: string, id: string) => root.append(testid(el('p', 'ap-note', text), id));
  if (!data) { root.append(partState('timeline-state', t.what, o.failure ? { state: 'error', failure: o.failure } : { state: 'loading' }, o.retry, locale)); return root; }
  root.setAttribute('aria-busy', String(o.loading));
  if (o.failure) {
    const line = testid(el('div', 'ap-row ap-note'), 'timeline-stale'), again = el('button', 'ap-link', t.again);
    line.setAttribute('role', 'status'); again.type = 'button'; again.onclick = o.retry;
    line.append(el('span', '', t.stale), recovers(again, readAgain('timeline-stale')));
    root.append(line);
  }
  const v = timelineView(data);
  if (!v) { note(t.none, 'timeline-empty'); return root; }
  if (v.reports.length === 1 && !v.rows.some(r => r.runs.length) && !v.loose.length) { note(data.revision > 1 ? t.lone : t.one, 'timeline-empty'); return root; }
  root.append(legend(v, t, locale), body(o, v, t));
  if (!v.rows.length) note(t.idle, 'timeline-idle');
  const { oldest } = data, looked = data.revision - oldest + 1;
  if (oldest > 1) note(t.cut(formatCount(looked, locale)), 'timeline-cut');
  if (data.reports.length < looked) note(t.missing(looked - data.reports.length), 'timeline-missing');
  if (v.folds.length) note(t.folded, 'timeline-folded');
  if (data.runs?.partial) note(t.runsPartial, 'timeline-runs-partial');
  const others = o.detail && o.detail.revision === data.revision ? o.detail.items.filter(i => i.kind === 'task' && !v.rows.some(r => r.id === i.id)).length : 0;
  if (others && v.rows.length) note(t.others(others), 'timeline-others');
  return root;
}

function legend(v: TimelineView, t: typeof EN, locale: InterfaceLanguage) {
  const row = testid(el('div', 'ap-tl-legend'), 'timeline-legend');
  const entry = (kind: string, name: string, ms: number | null) => {
    const item = el('span', 'ap-tl-key'), swatch = el('i', 'ap-tl-swatch');
    swatch.dataset.k = kind; swatch.setAttribute('aria-hidden', 'true');
    item.append(swatch, el('span', '', name));
    if (ms !== null) item.append(' ', el('strong', '', elapsedText(ms, locale) ?? ''));
    row.append(item);
  };
  for (const kind of ['working', 'blocked'] as const) if (v.totals[kind] || v.rows.some(r => r.stretches.some(s => s.kind === kind))) entry(kind, statusLabel(kind, locale), v.totals[kind] || null);
  if (v.rows.some(r => r.done !== null)) entry('done', statusLabel('done', locale), null);
  if (v.totals.unknown) entry('unknown', t.unknown, v.totals.unknown);
  if (v.loose.length || v.rows.some(r => r.runs.length)) entry('run', t.run, null);
  row.append(info('timeline', t.about, t.rules));
  return row;
}

function body(o: TimelineBlock, v: TimelineView, t: typeof EN) {
  const { locale } = o, box = el('div', 'ap-tl-rows');
  const when = (ms: number) => dayTime(ms, v, locale);
  const time = (ms: number) => { const n = el('time', '', when(ms)); n.dateTime = new Date(ms).toISOString(); n.title = absoluteTime(n.dateTime, locale); return n; };
  /** `10:05 – 10:40 · 35 min`, or one time where only one report says so. */
  const span = (from: number, to: number) => {
    const out = el('span', 'ap-tl-when');
    if (to > from) out.append(time(from), ' – ', time(to), ' · ', elapsedText(to - from, locale) ?? '');
    else out.append(time(from), ' · ', t.now);
    return out;
  };
  const last = v.reports.at(-1)!.at;
  box.style.setProperty('--ap-tl-cover', cover(v));

  const track = (bars: readonly HTMLElement[], runs: readonly RunBar[], reports = false) => {
    const node = el('span', 'ap-tl-track'), lanes = Math.min(RUN_LANES, runs.reduce((most, r) => Math.max(most, r.lane + 1), 0));
    node.setAttribute('aria-hidden', 'true');
    node.style.setProperty('--ap-tl-lanes', String(lanes));
    if (!bars.length && !reports) node.dataset.bars = 'none';
    node.append(...bars);
    if (reports && v.reports.length <= TICKS) for (const r of v.reports) if (!r.user) { const tick = el('i', 'ap-tl-tick'); tick.style.left = `min(${pct(v.at(r.at))},calc(100% - 1px))`; node.append(tick); }
    for (const r of runs) if (r.lane < RUN_LANES) {
      const bar = place(el('i', 'ap-tl-run'), v, r.from, r.to, 3);
      bar.dataset.state = r.run.state; if (r.open) bar.dataset.open = '';
      bar.style.setProperty('--ap-tl-lane', String(r.lane));
      node.append(bar);
    }
    return node;
  };
  const row = (id: string, title: string, short: string, meta: string, graph: HTMLElement, fill: (list: HTMLElement) => void) => {
    const details = testid(el('details', 'ap-tl-row'), id), summary = el('summary', 'ap-tl-line'), shown = el('span', 'ap-tl-meta', short);
    shown.setAttribute('aria-hidden', 'true');
    summary.append(icon('chevron-down'), el('span', 'ap-tl-title', title), el('span', 'ap-sr', `: ${meta}`), shown, graph);
    summary.title = [title, meta].filter(Boolean).join(' · ');
    details.append(summary);
    // The exact times are built when they are first shown.
    details.addEventListener('toggle', () => { if (!details.open || details.children.length > 1) return; const list = el('ul', 'ap-tl-facts'); fill(list); details.append(list); });
    box.append(details);
    return details;
  };
  const fact = (list: HTMLElement, kind: string, name: string, from: number, to: number, rest: string[], quote = '') => {
    const li = el('li', 'ap-tl-fact'), swatch = el('i', 'ap-tl-swatch'), words = el('div');
    swatch.dataset.k = kind; swatch.setAttribute('aria-hidden', 'true');
    words.append(el('strong', '', name), ' ', span(from, to));
    if (rest.length) words.append(el('div', 'ap-muted', rest.join(' · ')));
    if (quote) words.append(el('div', 'ap-tl-reason', quote));
    li.append(swatch, words); list.append(li);
  };
  const runFact = (list: HTMLElement, r: RunBar) => {
    const { run } = r, from = run.startedAt ?? run.requestedAt ?? run.updatedAt, to = Math.max(from, run.endedAt ?? run.updatedAt);
    const name = run.description || run.agent || t.run;
    fact(list, 'run', name, from, to, [...(run.description && run.agent ? [run.agent] : []), t.ran[run.state], ...(r.open ? [t.runOpen] : []), ...(run.child ? [o.label(run.child)] : [])]);
  };

  const axis = el('div', 'ap-tl-axis'), scale = el('span', 'ap-tl-scale');
  axis.setAttribute('aria-hidden', 'true');
  scale.append(time(v.from));
  if (v.to > v.from) {
    for (const p of [.25, .5, .75]) { const at = v.time(p); if (at === null) continue; const label = time(at); label.className = 'ap-tl-mid'; label.style.left = pct(p); scale.append(label); }
    scale.append(time(v.to));
  }
  axis.append(scale); box.append(axis);

  row('timeline-plan', t.whole, '', `${t.lastReport}${when(last)}`, track(v.plan.map(s => { const bar = place(el('i', 'ap-tl-bar'), v, s.from, s.to, 4); bar.dataset.k = s.kind; return bar; }), [], true), list => {
    for (const s of v.silences) if (s.blocked) fact(list, 'blocked', statusLabel('blocked', locale), s.from, s.to, [t.quiet]); else fact(list, s.why === 'closed' ? 'closed' : 'unknown', t.silence[s.why], s.from, s.to, []);
    if (!v.silences.length) list.append(el('li', 'ap-muted', t.steady));
  });
  const titles = new Map(o.detail?.items.map(i => [i.id, i.title]));
  for (const r of v.rows.slice(0, o.rows)) { const details = row(`timeline-task-${r.id}`, titles.get(r.id) ?? r.title, r.working || r.blocked ? elapsedText(r.working || r.blocked, locale) ?? '' : '', [...rowWords(r, v, locale), ...(r.runs.length ? [t.runs(r.runs.length)] : [])].join(' · '), track(stretchBars(r, v), r.runs), list => {
    for (const s of r.stretches) fact(list, s.kind, statusLabel(s.kind, locale), s.from, s.to, [...(s.earlier ? [t.earlier] : []), s.end in t.end ? t.end[s.end as keyof typeof t.end] : t.then(statusLabel(s.end as ItemStatus, locale))], s.reasons.map(x => t.reason + x).join('\n'));
    if (r.done !== null && !r.stretches.some(s => s.to === r.done)) fact(list, 'done', statusLabel('done', locale), r.done, r.done, []);
    for (const b of r.runs) runFact(list, b);
  }); if (r.done !== null) details.dataset.state = 'done'; }
  const hidden = v.rows.length - o.rows;
  if (hidden > 0) {
    const more = testid(el('button', 'ap-activity-button', t.more(formatCount(Math.min(ROWS, hidden), locale))), 'timeline-more');
    more.type = 'button'; more.onclick = () => o.more(o.rows + ROWS, `timeline-task-${v.rows[o.rows].id}`);
    box.append(more);
  }
  if (v.loose.length) row('timeline-loose', t.loose, '', t.runs(v.loose.length), track([], v.loose), list => { for (const b of v.loose) runFact(list, b); });
  return box;
}

export const TIMELINE_CSS = `
.ap-tl{container-type:inline-size;gap:6px}
.ap-tl-legend{display:flex;flex-wrap:wrap;align-items:center;gap:2px 14px;font-size:12px}
.ap-tl-key{display:inline-flex;align-items:center;gap:6px;color:var(--oc-muted)}
.ap-tl-key strong{color:var(--oc-fg);font-weight:600;font-variant-numeric:tabular-nums}
.ap-tl-rows{padding:8px 10px 10px;border:1px solid var(--oc-border);border-radius:12px;--ap-tl-known:color-mix(in srgb,var(--oc-fg) 6%,var(--oc-bg));--ap-tl-hatch:repeating-linear-gradient(135deg,color-mix(in srgb,var(--oc-fg) 26%,var(--oc-bg)) 0 1px,var(--oc-bg) 1px 5px);--ap-tl-stripe:repeating-linear-gradient(90deg,var(--oc-warning) 0 4px,color-mix(in srgb,var(--oc-warning) 45%,var(--oc-bg)) 4px 6px);display:flex;flex-direction:column;min-width:0}
.ap-tl-swatch{flex:none;display:inline-block;box-sizing:border-box;width:14px;height:8px;border-radius:2px}
:is(.ap-tl-swatch,.ap-tl-bar)[data-k="working"]{background:var(--oc-info)}
/* A task that is done is green on every line, as its block in the progress bar is. */
:is(.ap-tl-swatch,.ap-tl-bar)[data-k="done"],[data-state="done"]>.ap-tl-line .ap-tl-bar[data-k="working"]{background:var(--oc-success)}
.ap-tl-swatch[data-k="blocked"]{background:repeating-linear-gradient(90deg,var(--oc-warning) 0 4px,color-mix(in srgb,var(--oc-warning) 45%,var(--oc-bg)) 4px 6px)}
.ap-tl-bar[data-k="blocked"]{background:var(--ap-tl-stripe)}
.ap-tl-swatch[data-k="unknown"]{border:1px solid var(--oc-border);background:repeating-linear-gradient(135deg,color-mix(in srgb,var(--oc-fg) 40%,var(--oc-bg)) 0 1px,var(--oc-bg) 1px 4px)}
.ap-tl-swatch[data-k="closed"]{border:1px solid var(--oc-border)}
.ap-tl-swatch[data-k="run"]{height:4px;background:color-mix(in srgb,var(--oc-fg) 55%,var(--oc-bg))}
.ap-tl-line,.ap-tl-axis{display:grid;grid-template-columns:14px minmax(0,1fr) auto;gap:2px 6px;padding:7px 4px}
.ap-tl-line{align-items:center;border-radius:6px;list-style:none;cursor:pointer}
.ap-tl-line::-webkit-details-marker{display:none}
.ap-tl-line:hover{background:var(--oc-hover)}
.ap-tl-line:focus-visible{outline:2px solid var(--oc-focus);outline-offset:-2px}
.ap-tl-line>.ap-icon{grid-row:1;width:14px;height:14px;color:var(--oc-muted);transform:rotate(-90deg)}
.ap-tl-row[open]>.ap-tl-line>.ap-icon{transform:none}
.ap-tl-title{grid-column:2;min-width:0;font-size:13px;font-weight:500;overflow-wrap:anywhere}
.ap-tl-meta{grid-column:3;grid-row:1;min-width:0;font-size:11.5px;color:var(--oc-muted);font-variant-numeric:tabular-nums}
.ap-tl-track{grid-column:1/-1;position:relative;display:block;margin-block-start:2px;height:calc(12px + var(--ap-tl-lanes)*6px);overflow:hidden;border-radius:3px;background:var(--ap-tl-cover),var(--ap-tl-hatch)}
.ap-tl-track[data-bars="none"]{height:calc(2px + var(--ap-tl-lanes)*6px)}
.ap-tl-track>i{position:absolute;display:block}
.ap-tl-bar{top:0;height:12px;border-radius:4px}
.ap-tl-tick{top:0;width:1px;height:12px;background:var(--oc-fg);opacity:.6}
.ap-tl-run{top:calc(14px + var(--ap-tl-lane)*6px);height:4px;border-radius:2px;background:color-mix(in srgb,var(--oc-fg) 55%,var(--oc-bg))}
[data-bars="none"]>.ap-tl-run{top:calc(2px + var(--ap-tl-lane)*6px)}
.ap-tl-run[data-state="failed"]{background:var(--oc-error)}
.ap-tl-run[data-open]{border-start-end-radius:0;border-end-end-radius:0;-webkit-mask:linear-gradient(#000 0 0) 0/calc(100% - 7px) no-repeat,repeating-linear-gradient(90deg,transparent 0 2px,#000 2px 4px) 100%/7px no-repeat;mask:linear-gradient(#000 0 0) 0/calc(100% - 7px) no-repeat,repeating-linear-gradient(90deg,transparent 0 2px,#000 2px 4px) 100%/7px no-repeat}
.ap-tl-axis{padding-block:2px 0;font-size:11px;color:var(--oc-muted);font-variant-numeric:tabular-nums}
.ap-tl-scale{grid-column:1/-1;position:relative;display:flex;justify-content:space-between;gap:8px;white-space:nowrap}
.ap-tl-mid{display:none;position:absolute;transform:translateX(-50%)}
.ap-tl-facts{display:grid;gap:8px;margin:0;padding:2px 4px 10px 24px;list-style:none;font-size:12px}
.ap-tl-fact{display:grid;grid-template-columns:14px minmax(0,1fr);gap:8px;overflow-wrap:anywhere}
.ap-tl-fact>.ap-tl-swatch{margin-block-start:5px}
.ap-tl-fact strong{font-weight:600}
.ap-tl-when{color:var(--oc-muted);font-variant-numeric:tabular-nums}
.ap-tl-reason{white-space:pre-line}
.ap-tl-rows>.ap-activity-button{align-self:flex-start;margin-block:8px}
@container (min-width:620px){
  .ap-tl-line,.ap-tl-axis{grid-template-columns:14px minmax(0,28%) minmax(0,1fr) 72px;column-gap:10px}
  .ap-tl-title{grid-row:1}
  .ap-tl-track{grid-column:3;grid-row:1;margin:0}
  .ap-tl-meta{grid-column:4;grid-row:1;justify-self:end;text-align:end}
  .ap-tl-scale{grid-column:3}
  .ap-tl-mid{display:block}
}
@media(pointer:coarse){html:not([data-device-pointer="fine"]) :is(.ap-tl-line,.ap-tl-rows>.ap-activity-button){min-height:44px}}
html[data-device-pointer="coarse"] :is(.ap-tl-line,.ap-tl-rows>.ap-activity-button){min-height:44px}
@media(forced-colors:active){
  .ap-tl-swatch,.ap-tl-track{forced-color-adjust:none}
  .ap-tl-rows,.ap-tl-legend{--ap-tl-known:Canvas;--ap-tl-hatch:repeating-linear-gradient(135deg,CanvasText 0 1px,Canvas 1px 5px);--ap-tl-stripe:repeating-linear-gradient(90deg,CanvasText 0 4px,Canvas 4px 6px)}
  .ap-tl-track{outline:1px solid CanvasText;outline-offset:-1px}
  :is(.ap-tl-swatch,.ap-tl-bar)[data-k="working"]{background:Highlight}
  :is(.ap-tl-swatch,.ap-tl-bar)[data-k="done"],[data-state="done"]>.ap-tl-line .ap-tl-bar[data-k="working"]{background:CanvasText}
  .ap-tl-swatch[data-k="blocked"]{background:repeating-linear-gradient(90deg,CanvasText 0 4px,Canvas 4px 6px)}
  .ap-tl-swatch[data-k="unknown"]{background:repeating-linear-gradient(135deg,CanvasText 0 1px,Canvas 1px 4px)}
  .ap-tl-swatch[data-k="run"],.ap-tl-run,.ap-tl-run[data-state="failed"],.ap-tl-tick{background:CanvasText}
}
`;
