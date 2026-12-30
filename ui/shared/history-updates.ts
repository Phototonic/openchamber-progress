// The updates under History's timeline (docs/ui/document-history.md, Updates): one short row per report that changed a task,
// each the way to that moment on the map. Everything else that is recorded stands behind one control below them.
import type { TimelineTask } from '../../shared/plan-timeline.ts';
import { el, testid } from './components.ts';
import { clockTime, formatCount } from './format.ts';
import type { InterfaceLanguage } from './i18n.ts';
import { lifecycleLabel, statusLabel, type PlanDetail } from './model.ts';
import { cancelCopy } from './plan-user-cancel.ts';
import { icon, statusMark } from './primitives.ts';
import { timelineUpdates, type TimelineMoments, type TimelineUpdate } from './timeline-model.ts';
import type { ReadingView } from './view-context.ts';

/** Rows shown at first and added by each press of the button below them. */
const ROWS = 20;
/** Tasks named in one row; a report that changed more says how many. */
const NAMED = 3;

type Forms = [one: string, few: string, many: string];
const EN = {
  title: 'What changed', show: 'Show on the map as it was', more: (n: string) => `Show ${n} earlier`, none: 'No task changed in these reports.',
  started: ['Plan started with {n} task', 'Plan started with {n} tasks', 'Plan started with {n} tasks'] as Forms, added: ['{n} task added', '{n} tasks added', '{n} tasks added'] as Forms,
  removed: ['{n} task removed', '{n} tasks removed', '{n} tasks removed'] as Forms, others: ['and {n} more', 'and {n} more', 'and {n} more'] as Forms,
  closed: 'Plan closed: {state}', reopened: 'Plan reopened', gap: 'Changes unknown: the update before could not be read', start: 'Plan started', all: 'All updates and details',
};
const COPY: Record<InterfaceLanguage, typeof EN> = {
  en: EN,
  ru: {
    title: 'Что изменилось', show: 'Показать на карте, как было тогда', more: n => `Показать более ранние: ${n}`, none: 'В этих отчётах задачи не менялись.',
    started: ['План начат: {n} задача', 'План начат: {n} задачи', 'План начат: {n} задач'], added: ['Добавлена {n} задача', 'Добавлены {n} задачи', 'Добавлено {n} задач'],
    removed: ['Удалена {n} задача', 'Удалены {n} задачи', 'Удалено {n} задач'], others: ['и ещё {n}', 'и ещё {n}', 'и ещё {n}'],
    closed: 'План закрыт: {state}', reopened: 'План открыт снова', gap: 'Изменения неизвестны: предыдущее обновление не удалось прочитать', start: 'План начат', all: 'Все обновления и подробности',
  },
  'zh-CN': {
    title: '变更内容', show: '在依赖图上显示当时的状态', more: n => `再显示 ${n} 条较早的`, none: '这些报告中没有任务变更。',
    started: ['计划开始，共 {n} 个任务', '', '计划开始，共 {n} 个任务'], added: ['新增 {n} 个任务', '', '新增 {n} 个任务'],
    removed: ['移除 {n} 个任务', '', '移除 {n} 个任务'], others: ['另有 {n} 个', '', '另有 {n} 个'],
    closed: '计划已关闭：{state}', reopened: '计划已重新打开', gap: '变更未知：上一次更新无法读取', start: '计划开始', all: '全部更新和详情',
  },
};
const count = (n: number, forms: Forms, locale: InterfaceLanguage) => {
  const form = new Intl.PluralRules(locale).select(n);
  return forms[form === 'one' ? 0 : form === 'few' ? 1 : 2].replace('{n}', formatCount(n, locale));
};

/** What a report changed in the plan as a whole, in a few words. Null when it only changed tasks. */
export function planChange(u: TimelineUpdate, locale: InterfaceLanguage): string | null {
  const t = COPY[locale];
  if (u.started !== null) return count(u.started, t.started, locale);
  if (u.closed) return u.user ? cancelCopy(locale).history : t.closed.replace('{state}', () => lifecycleLabel(u.closed === 'finished' ? 'completed' : u.closed!, locale));
  if (u.reopened) return t.reopened;
  if (u.gap && !u.changes.length) return t.gap;
  return u.joined.length ? count(u.joined.length, t.added, locale) : u.removed ? count(u.removed, t.removed, locale) : null;
}

export interface UpdatesOptions {
  /** False while the tasks that never changed are unknown: only the number at the start waits for them. */
  whole: boolean;
  detail: PlanDetail | null; tasks: ReadonlyMap<string, TimelineTask>; locale: InterfaceLanguage; reading: ReadingView | null;
  /** Shows the map as this report had it, at one of its tasks. Null where there is no map to show. */
  show: ((task: string | null, revision: number) => void) | null;
}

export function updatesBlock(moments: TimelineMoments, o: UpdatesOptions): HTMLElement {
  const { locale } = o, t = COPY[locale], root = testid(el('section', 'ap-section ap-updates'), 'history-updates'), updates = timelineUpdates(moments);
  const heading = el('h3', 'ap-h', t.title), list = el('ul', 'ap-updates-list'), titles = new Map(o.detail?.items.map(i => [i.id, i.title]));
  root.append(heading);
  if (!updates.length) { root.append(el('p', 'ap-note', t.none)); return root; }
  const shown = o.reading?.updatesShown ?? ROWS;
  let day = '';
  for (const u of updates.slice(0, shown)) {
    const date = new Date(u.at), at = date.toDateString();
    if (at !== day && (day || at !== new Date(updates.at(-1)!.at).toDateString())) list.append(el('li', 'ap-updates-day', dayLabel(date, locale)));
    day = at;
    list.append(row(u, titles, o, t));
  }
  root.append(list);
  const hidden = updates.length - shown;
  if (hidden > 0 && o.reading) {
    const { reading } = o, more = testid(el('button', 'ap-activity-button', t.more(formatCount(Math.min(ROWS, hidden), locale))), 'updates-more'), next = updates[shown].revision;
    more.type = 'button';
    more.onclick = () => reading.set({ updatesShown: shown + ROWS }, page => page.querySelector<HTMLElement>(`[data-testid="update-${next}"] button`)?.focus({ preventScroll: true }));
    root.append(more);
  }
  return root;
}

const dayLabel = (date: Date, locale: InterfaceLanguage) => { try { return new Intl.DateTimeFormat(locale, { weekday: 'short', month: 'short', day: 'numeric' }).format(date); } catch { return date.toDateString(); } };

function row(u: TimelineUpdate, titles: ReadonlyMap<string, string>, o: UpdatesOptions, t: typeof EN) {
  const { locale } = o, li = testid(el('li', 'ap-update'), `update-${u.revision}`), body = el(o.show ? 'button' : 'div', 'ap-update-body'), lines = el('span', 'ap-update-lines');
  const line = (mark: Element | null, words: (string | HTMLElement)[]) => {
    const n = el('span', 'ap-update-line'), text = el('span', 'ap-update-text');
    if (mark) n.append(mark); else n.append(el('i', 'ap-update-dot'));
    text.append(...words); n.append(text); lines.append(n);
  };
  if (u.closed) line(u.closed === 'finished' ? statusMark('done', { decorative: true, className: 'ap-glyph', locale }) : icon('close'), [u.user ? cancelCopy(locale).history : t.closed.replace('{state}', () => lifecycleLabel(u.closed === 'finished' ? 'completed' : u.closed!, locale))]);
  if (u.reopened) line(null, [t.reopened]);
  if (u.gap) line(null, [t.gap]);
  if (u.started !== null) line(null, [o.whole ? count(u.started, t.started, locale) : t.start]);
  // The first report set every task; it says how many. The row stays one line, whether or not they are known yet.
  const changes = u.started === null ? u.changes : [];
  for (const c of changes.slice(0, NAMED)) {
    const name = el('strong', '', titles.get(c.id) ?? o.tasks.get(c.id)?.title ?? c.id);
    line(statusMark(c.status, { decorative: true, className: 'ap-glyph', locale }), [name, ' ', el('span', 'ap-muted', statusLabel(c.status, locale))]);
  }
  const rest = [...(changes.length > NAMED ? [count(changes.length - NAMED, t.others, locale)] : []), ...(u.joined.length ? [count(u.joined.length, t.added, locale)] : []), ...(u.removed ? [count(u.removed, t.removed, locale)] : [])];
  if (rest.length) line(null, [rest.join(' · ')]);
  const time = el('time', '', clockTime(u.at, locale)); time.dateTime = new Date(u.at).toISOString();
  body.append(lines, time);
  if (o.show) {
    const { show } = o, b = body as HTMLButtonElement;
    b.type = 'button'; b.title = t.show; b.setAttribute('aria-description', t.show);
    // The report's own task is chosen on the map where the plan still has it.
    b.onclick = () => show(u.changes.find(c => titles.has(c.id))?.id ?? null, u.revision);
  }
  li.append(body);
  return li;
}

/**
 * Everything recorded, below the timeline and its updates: comparisons, one task's reports, the revisions with their counts, and
 * Activity. It is read when it is opened. `open`: something in it is what the reader came for.
 */
export function moreHistory(into: HTMLElement, reading: ReadingView | null, locale: InterfaceLanguage, open: boolean, build: (box: HTMLElement) => void) {
  const shown = reading?.historyOpen ?? open, section = testid(el('section', 'ap-section ap-more-history'), 'history-more'), body = el('div', 'ap-more-history-body');
  // What opened it may be settled by showing it; it stays open until the reader closes it.
  if (shown && reading && reading.historyOpen === undefined) reading.remember({ historyOpen: true });
  if (reading) {
    const heading = el('h3', 'ap-h'), toggle = testid(el('button', 'ap-activity-toggle', COPY[locale].all), 'history-more-toggle');
    toggle.type = 'button'; toggle.setAttribute('aria-expanded', String(shown)); toggle.setAttribute('aria-controls', 'ap-more-history');
    toggle.onclick = () => reading.set({ historyOpen: !shown });
    heading.append(toggle); section.append(heading);
  }
  body.id = 'ap-more-history'; body.hidden = !shown && !!reading;
  if (!body.hidden) build(body);
  section.append(body); into.append(section);
}

export const UPDATES_CSS = `
.ap-updates-list{display:flex;flex-direction:column;margin:0;padding:0;list-style:none}
.ap-updates-day{padding:12px 6px 4px;font-size:11.5px;font-weight:600;color:var(--oc-muted)}
.ap-update+.ap-update{border-top:1px solid color-mix(in srgb,var(--oc-border) 60%,transparent)}
.ap-update-body{box-sizing:border-box;display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:start;line-height:20px;gap:4px 12px;width:100%;margin:0;padding:8px 6px;border:0;border-radius:6px;background:none;font:inherit;font-size:13px;color:inherit;text-align:start}
button.ap-update-body{cursor:pointer}
button.ap-update-body:hover{background:var(--oc-hover)}
button.ap-update-body:focus-visible{outline:2px solid var(--oc-focus);outline-offset:-2px}
.ap-update-lines{display:grid;gap:4px;min-width:0}
.ap-update-line{display:grid;grid-template-columns:16px minmax(0,1fr);gap:8px;align-items:center;min-width:0}
.ap-update-line>:first-child{justify-self:center}
.ap-update-line>.ap-icon{width:14px;height:14px;color:var(--oc-muted)}
.ap-update-dot{width:6px;height:6px;border-radius:50%;background:color-mix(in srgb,var(--oc-muted) 60%,transparent)}
.ap-update-text{min-width:0;overflow-wrap:anywhere}
.ap-update-text strong{font-weight:500}
.ap-update-text .ap-muted{font-size:12px}
.ap-update-body>time{font-size:11.5px;color:var(--oc-muted);font-variant-numeric:tabular-nums}
.ap-updates>.ap-activity-button{align-self:flex-start}
.ap-more-history{border-top:1px solid var(--oc-border);padding-top:8px}
.ap-more-history-body{display:flex;flex-direction:column;gap:var(--ap-gap,14px);min-width:0}
.ap-more-history-body[hidden]{display:none}
@media(pointer:coarse){html:not([data-device-pointer="fine"]) .ap-update-body{min-height:44px;align-items:center}}
html[data-device-pointer="coarse"] .ap-update-body{min-height:44px;align-items:center}
@media(forced-colors:active){.ap-update-dot{background:CanvasText}}
`;
