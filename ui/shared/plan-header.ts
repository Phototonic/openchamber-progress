// A plan's heading: its title, status and place, the progress bar with its counts, the plan chooser and
// the Map, List, Document and History switch with the List filter.
import { mountBadge, mountSelect, type SelectOption, type Tone } from '@openchamber/sdk/ui';
import type { Loadable, ReadingView } from './view-context.ts';
import { resolveLanguage, type InterfaceLanguage } from './i18n.ts';
import type { LiveSnapshot } from './live.ts';
import { lifecycleLabel, summaryText, type PlanDetail, type PlanSummary, type PlanView } from './model.ts';
import { icon, statusMark, warningBadge } from './primitives.ts';
import { progressBar, type BarTask } from './progress-bar.ts';
import { placeOf } from './scope.ts';
import type { DetailView } from './default-view.ts';
import { planStatusLabel, type PlanStatus } from './plan-status.ts';
import { age, button, el, testid, type Env } from './components.ts';
import { projectPlansStrings } from './project-plans-copy.ts';
import { displayCount, say } from './view-copy.ts';

/** Blue in-progress status text; `data-text` feeds its decorative pulse overlay (style.ts). */
function workingText(text: string) {
  const t = el('span', 'ap-working-text', text);
  t.dataset.text = text;
  return t;
}

export function lifecycleBadge(plan: PlanView, locale: InterfaceLanguage = 'en') {
  const b = el('span');
  const tone: Tone = plan.lifecycle === 'completed' ? 'success' : plan.lifecycle === 'failed' ? 'error' : 'neutral';
  mountBadge(b, { label: lifecycleLabel(plan.lifecycle, locale), tone });
  return b;
}

/**
 * The bar's spoken summary: done of total, remaining, skipped (never counted as done), then working,
 * blocked and, once task detail is known (`pending` is not null), not started. With no counts line,
 * this is the per-state summary for assistive technology; it never announces a placeholder count.
 */
const barLabel = (s: PlanSummary, locale: InterfaceLanguage, pending: number | null = null) => {
  const sep = locale === 'zh-CN' ? ' · ' : ', ';
  return `${summaryText(s, locale)}${s.working ? `${sep}${say('{n} in progress', locale, { n: s.working })}` : ''}${s.blocked ? `${sep}${say('{n} blocked', locale, { n: s.blocked })}` : ''}${pending ? `${sep}${say('{n} not started', locale, { n: pending })}` : ''}`;
};

/**
 * Every task done (a nonzero total, nothing remaining, none skipped: skipped is never done): the
 * count gets `data-all-done`, the success colour and a decorative done mark, like the kit's finished
 * progress caption. The count's own words and the bar's name already say it, so nothing new is spoken.
 */
export function allDone(counts: HTMLElement, s: Pick<PlanSummary, 'total' | 'remaining' | 'skipped'>) {
  if (!(s.total > 0 && s.remaining === 0 && s.skipped === 0)) return;
  counts.dataset.allDone = 'true';
  counts.prepend(statusMark('done', { decorative: true, className: 'ap-done-mark' }));
}

/** What the progress line shows: the report on screen, or an earlier one while the map is wound back. */
export interface ProgressFacts {
  summary: PlanSummary;
  /** Every task row; null while only counts are known. */
  tasks: readonly BarTask[] | null;
  /** Tasks not started; null while that is not known. */
  pending: number | null;
}
export interface ProgressLine {
  root: HTMLElement;
  /** Draws other facts in place. `moment` names the earlier report they are from; null is the report on screen. */
  show(facts: ProgressFacts, moment: string | null): void;
  /** Marks the block of the task chosen on the map. */
  select(id: string | null): void;
}
/** The at-a-glance progress line: the done count over the total, then the bar of blocks (progress-bar.ts). */
export function progressLine(facts: ProgressFacts, locale: InterfaceLanguage = 'en', pick: ((id: string) => void) | null = null): ProgressLine {
  const root = el('div', 'ap-progress ap-progress-line'), counts = testid(el('div', 'ap-fraction'), 'counts'), bar = progressBar({ locale, pick });
  root.append(counts);
  const show = ({ summary: s, tasks, pending }: ProgressFacts, moment: string | null) => {
    fillCounts(counts, s, locale);
    if (moment) { root.dataset.moment = ''; counts.append(el('span', 'ap-sr', ` · ${moment}`)); } else delete root.dataset.moment;
    if (!bar.set(s, `${barLabel(s, locale, pending)}${moment ? ` · ${moment}` : ''}`, tasks)) bar.root.remove();
    else if (bar.root.parentElement !== root) root.append(bar.root);
  };
  show(facts, null);
  return { root, show, select: bar.select };
}

/** Counts in words on one line, with the bar below them. */
export function progressBlock(s: PlanSummary, compact = false, locale: InterfaceLanguage = 'en') {
  if (!compact) return progressLine({ summary: s, tasks: null, pending: null }, locale).root;
  const wrap = el('div', 'ap-progress'), counts = testid(el('div', 'ap-row'), 'counts'), bar = progressBar({ locale });
  countFacts(counts, s);
  const line = el('span', '', summaryText(s, locale));
  if (s.working) line.append(' · ', workingText(say('{n} in progress', locale, { n: s.working })));
  if (s.blocked) line.append(` · ${say('{n} blocked', locale, { n: s.blocked })}`);
  counts.append(line); wrap.append(counts);
  if (bar.set(s, barLabel(s, locale))) wrap.append(bar.root);
  return wrap;
}

const countFacts = (counts: HTMLElement, s: PlanSummary) => { Object.assign(counts.dataset, { done: String(s.done), total: String(s.total), remaining: String(s.remaining), skipped: String(s.skipped) }); };
function fillCounts(counts: HTMLElement, s: PlanSummary, locale: InterfaceLanguage) {
  countFacts(counts, s); delete counts.dataset.allDone;
  if (s.total === 0) { counts.replaceChildren(el('span', 'ap-muted', summaryText(s, locale))); return; }
  counts.replaceChildren(el('strong', '', displayCount(s.done, locale)), el('span', 'ap-fraction-total', `/${displayCount(s.total, locale)}`), el('span', 'ap-sr', say(' done, {n} remaining', locale, { n: s.remaining })));
  allDone(counts, s);
}

/** The reported state word (plan-status.ts) as ordinary text; its hook names the state, never a colour. */
export function planStatusWord(status: PlanStatus, locale: InterfaceLanguage, className = 'ap-plan-status') {
  const word = testid(el('span', className, planStatusLabel(status, locale)), 'state-word');
  word.dataset.status = status;
  return word;
}

/** Spoken between the word and the count, which sit apart visually. */
export const statusSeparator = (locale: InterfaceLanguage) => el('span', 'ap-sr', locale === 'zh-CN' ? '，' : ', ');

/**
 * A non-archived selected plan's state line: its state word as a text pill, then (rail) the linked-work chips. The count
 * follows in the progress line. A `div`, because the chip group holds its own menu.
 */
export function planStatusLine(status: PlanStatus, locale: InterfaceLanguage, chips: HTMLElement | null = null) {
  const line = testid(el('div', 'ap-plan-status-line'), 'plan-status-line');
  line.append(planStatusWord(status, locale));
  if (chips) line.append(chips);
  return line;
}

export function planLocation(plan: PlanView, live: LiveSnapshot, bound?: string | null, locale: InterfaceLanguage = 'en') {
  const place = placeOf(plan, live, bound, locale);
  return place.worktreeKey.startsWith('root:') || place.worktreeLabel === place.projectLabel ? place.projectLabel : `${place.projectLabel} · ${place.worktreeLabel}`;
}

/** A ⋯ plan-actions entry supplied by a surface (for example the rail's Details). */
export interface PlanAction { id: string; label: string; run: () => void; disabled?: boolean; destructive?: boolean }

/**
 * The plan header. Board (and any caller without `titleSlot`): one line with the title (or, where
 * a chooser shows it, the chooser), the state line (`lead`: the state pill),
 * the lifecycle when no headline names it, an optional ⓘ and the ⋯ plan actions; then one compact
 * meta line. Rail (`titleSlot`, the chooser line): the title moves to that line, visually hidden
 * beside a chooser (which shows the title) and the visible title text with a single plan; the
 * header, which the shell puts on that same line, holds the state line and the meta line. Either way the plan's literal title stays the
 * `plan-title` heading, the focus target of a recovered read. Source warnings stay visible.
 *
 * `context`: a panel with a subject of its own is open under it. Only the title, the actions and `lead` are left, so the plan's
 * state and count do not stand over another reading's.
 */
export function planHeader(plan: PlanView, env: Env, headingLevel: 'h2' | 'h3' = 'h2', o: { picker?: HTMLElement | null; actions?: HTMLElement | null; info?: HTMLElement | null; lead?: HTMLElement | null; titleSlot?: HTMLElement | null; context?: boolean } = {}) {
  const head = el('header', 'ap-plan-head');
  if (o.context) (o.titleSlot ?? head).dataset.context = '';
  // Owning heading of a recovered read (docs/ui/shared.md Repainting): a focus target, never a Tab stop.
  const title = testid(el(headingLevel, 'ap-plan-title', plan.title), 'plan-title');
  title.tabIndex = -1;
  // A long title shortens on its line; the full text stays the heading's name and its tooltip.
  title.title = plan.title;
  if (o.titleSlot) {
    // Clipped, never removed or `display:none`: it must still take focus.
    title.classList.add(o.titleSlot.querySelector('.ap-title-picker') ? 'ap-sr' : 'ap-plan-title-line');
    o.titleSlot.prepend(title);
    // A state headline already names a closed outcome: no lifecycle badge then.
    if (o.lead) head.append(o.lead);
  } else {
    const top = el('div', 'ap-plan-top');
    const lead = el('div', 'ap-plan-lead');
    lead.append(title);
    // The board's narrow chooser shows the title itself; the heading is then visually hidden (CSS).
    if (o.picker) lead.append(o.picker);
    top.append(lead);
    if (o.lead) top.append(o.lead);
    else if (plan.lifecycle !== 'active' && !o.context) top.append(lifecycleBadge(plan, env.locale));
    if (o.info) top.append(o.info);
    if (o.actions) top.append(o.actions);
    head.append(top);
  }
  if (o.context) return head;
  const meta = el('div', 'ap-meta');
  meta.append(el('span', '', planLocation(plan, env.live, env.boundSource, env.locale)), age(plan.reportedAt, env, say('Updated ', env.locale)));
  if (env.boundSource !== null && plan.sourceId !== env.boundSource) meta.append(testid(warningBadge(say('From another OpenCode setup', env.locale), 'info'), 'other-source'));
  if (env.unverifiedSources.has(plan.sourceId)) meta.append(testid(warningBadge(say('Unverified OpenCode setup', env.locale)), 'unverified-source'));
  head.append(meta);
  return head;
}

const SHELL_COPY = {
  en: { copyUpdate: 'Copy update', handoffNote: 'Handoff note', continueSession: 'Continue in new session', continueAbout: 'Opens a new chat with the handoff as a draft. Nothing is sent.', copySteps: 'Copy steps', stepsTitle: 'Steps to use again', stepsAgain: 'Use steps in new session', stepsAbout: 'Opens a new chat with these steps as a draft. Nothing is sent.', previewCompletions: 'Preview completions', hideQuiet: 'Hide quiet plans', progressTitle: 'Progress update', more: 'More', back: 'Back', document: 'Plan document', history: 'History', sessions: 'Sessions', setup: 'Setup', troubleshooting: 'Troubleshooting', language: 'Language', automatic: 'Automatic (OpenChamber)', unsupported: "Follows OpenChamber’s language on this version.", advanced: 'Advanced details', newHistory: 'More, new history', unfinishedOnly: 'Show unfinished tasks only', pending: 'not started', working: 'in progress', blocked: 'blocked', skipped: 'skipped', done: 'All done' },
  ru: { copyUpdate: 'Копировать отчёт', handoffNote: 'Заметка для передачи', continueSession: 'Продолжить в новой сессии', continueAbout: 'Открывает новый чат со сводкой в черновике. Ничего не отправляется.', copySteps: 'Копировать шаги', stepsTitle: 'Шаги для нового плана', stepsAgain: 'Взять шаги в новую сессию', stepsAbout: 'Открывает новый чат с этими шагами в черновике. Ничего не отправляется.', previewCompletions: 'Предпросмотр завершений', hideQuiet: 'Скрыть планы без отчётов', progressTitle: 'Обновление прогресса', more: 'Ещё', back: 'Назад', document: 'Документ плана', history: 'История', sessions: 'Сессии', setup: 'Настройка', troubleshooting: 'Устранение неполадок', language: 'Язык', automatic: 'Автоматически (OpenChamber)', unsupported: 'В этой версии используется язык OpenChamber.', advanced: 'Дополнительные сведения', newHistory: 'Ещё, есть новая история', unfinishedOnly: 'Показывать только незавершённые задачи', pending: 'не начато', working: 'в работе', blocked: 'заблокировано', skipped: 'пропущено', done: 'Всё выполнено' },
  'zh-CN': { copyUpdate: '复制更新', handoffNote: '交接备注', continueSession: '在新会话中继续', continueAbout: '打开新聊天，并将交接内容作为草稿。不会发送任何内容。', copySteps: '复制步骤', stepsTitle: '可再次使用的步骤', stepsAgain: '在新会话中使用这些步骤', stepsAbout: '打开新聊天，并将这些步骤作为草稿。不会发送任何内容。', previewCompletions: '预览任务完成', hideQuiet: '隐藏久未更新的计划', progressTitle: '进度更新', more: '更多', back: '返回', document: '计划文档', history: '历史', sessions: '会话', setup: '初始设置', troubleshooting: '故障排查', language: '语言', automatic: '自动（OpenChamber）', unsupported: '此版本跟随 OpenChamber 的语言。', advanced: '高级详情', newHistory: '更多，有新历史', unfinishedOnly: '仅显示未完成任务', pending: '未开始', working: '进行中', blocked: '受阻', skipped: '已跳过', done: '全部完成' },
} satisfies Record<InterfaceLanguage, Record<string, string>>;
export const shellCopy = (locale: string) => {
  const language = resolveLanguage('auto', locale);
  return { ...SHELL_COPY[language], settings: { en: 'Settings', ru: 'Настройки', 'zh-CN': '设置' }[language] };
};

/** The List's one filter: all tasks or unfinished only. Map owns its own Show all / Unfinished control. */
export interface ListFilter { unfinished: boolean; set: (unfinished: boolean) => void }

/**
 * The filter List offers at the end of its view row, or undefined while no complete task rows are
 * painted (detail loading, failed or for another revision, or the default view still undecided).
 * It reads and writes the same reading state as before, so the choice persists exactly as it did.
 */
export function listFilterFor(reading: ReadingView | null, plan: PlanView, detail: Loadable<PlanDetail> | null | undefined, pending = false): ListFilter | undefined {
  if (!reading || pending || detail?.state !== 'ready' || detail.value.revision !== plan.revision) return undefined;
  return { unfinished: reading.status === 'unfinished', set: unfinished => reading.set({ status: unfinished ? 'unfinished' : 'all' }) };
}

function listFilterToggle(filter: ListFilter, locale: string) {
  const name = shellCopy(locale).unfinishedOnly;
  const b = testid(el('button', 'ap-view-filter'), 'list-filter-unfinished');
  b.type = 'button';
  b.setAttribute('aria-pressed', String(filter.unfinished));
  b.setAttribute('aria-label', name);
  b.title = name;
  b.append(icon('filter'));
  b.addEventListener('click', () => filter.set(!filter.unfinished));
  return b;
}

/** `only`: the views of a reading that is not a plan, with the group's own name. */
export function surfaceViewSwitch(view: DetailView, change: (view: DetailView) => void, locale: string, newHistory = false, filter?: ListFilter, options: { modes?: readonly DetailView[]; label?: string; /** False: the plan has no document, so there is no empty page to open. */ document?: boolean } = {}) {
  const language = resolveLanguage('auto', locale);
  const names = { en: ['Map', 'List', 'Plan view'], ru: ['Карта', 'Список', 'Вид плана'], 'zh-CN': ['依赖图', '列表', '计划视图'] }[language];
  const box = testid(el('div', 'ap-surface-view-switch'), 'plan-view');
  box.setAttribute('role', 'group'); box.setAttribute('aria-label', options.label ?? names[2]!);
  const t = shellCopy(locale);
  const documentLabel = { en: 'Document', ru: 'Документ', 'zh-CN': '文档' }[language];
  for (const [mode, label] of [['map', names[0]!], ['list', names[1]!], ['document', documentLabel], ['history', t.history]] as const) {
    if (options.modes && !options.modes.includes(mode) || mode === 'document' && options.document === false && view !== 'document') continue;
    const holder = button(box, `plan-view-${mode}`, label, () => change(mode), view === mode ? 'outline' : 'ghost');
    const b = holder.querySelector('button')!;
    b.setAttribute('aria-pressed', String(view === mode)); b.setAttribute('data-map-focus-owner', '');
    if (mode === 'history' && newHistory) {
      b.setAttribute('aria-label', { en: 'History, new revisions', ru: 'История, новые версии', 'zh-CN': '历史，有新版本' }[language]);
      const dot = testid(el('span', 'ap-history-dot'), 'history-new'); dot.setAttribute('aria-hidden', 'true'); b.append(dot);
    }
  }
  // List alone offers the filter, after the last segment; it is not a view, so it stays outside the group.
  if (view !== 'list' || !filter) return box;
  const row = testid(el('div', 'ap-view-row'), 'plan-view-row');
  row.append(box, listFilterToggle(filter, locale));
  return row;
}

/** The switch over a view, unless the view has taken it in: a map that is drawn has it in its toolbar. */
export const withViews = (views: HTMLElement, body: HTMLElement): HTMLElement[] => body.contains(views) ? [body] : [views, body];

/**
 * The way between a plan and the OpenSpec change it follows (docs/ui/openspec.md From a plan): the same two buttons in the plan's
 * header and in the change's, so that one place on the screen goes both ways and focus stays on it. `change` is the change's own
 * name, or null where the second button opens Project plans: the board's plan list has that one too, under a hook of its own, since
 * a change's header beside it may have the first. `shown` is null while something else is open.
 */
export function readingSwitch(o: { shown: 'plan' | 'other' | null; change: string | null; busy?: boolean; hook?: string; plan(): void; other(): void }, language: InterfaceLanguage) {
  const t = READING_SWITCH[language];
  const hook = o.hook ?? 'reading-switch', box = testid(el('div', 'ap-surface-view-switch ap-reading-switch'), hook);
  box.setAttribute('role', 'group');
  box.setAttribute('aria-label', o.change === null ? t.both : t.label);
  for (const [id, shown, text, run] of [['plan', 'plan', t.plan, o.plan], [o.change === null ? 'tool-plans' : 'openspec', 'other', o.change === null ? t.plans : 'OpenSpec', o.other]] as const) {
    const b = button(box, `${hook}-${id}`, text, run, o.shown === shown ? 'outline' : 'ghost').querySelector('button')!;
    b.setAttribute('aria-pressed', String(o.shown === shown));
    if (shown !== 'other') continue;
    if (o.change !== null) { const name = t.change.replace('{name}', () => o.change!); b.title = name; b.setAttribute('aria-label', name); }
    if (o.busy) b.setAttribute('aria-busy', 'true');
  }
  return box;
}
const READING_SWITCH = {
  en: { label: 'Show the plan or OpenSpec', plan: 'Plan', change: 'OpenSpec change: {name}', both: 'Show the plan or the project’s plans', plans: projectPlansStrings.entry.en },
  ru: { label: 'Показать план или OpenSpec', plan: 'План', change: 'Изменение OpenSpec: {name}', both: 'Показать план или планы проекта', plans: projectPlansStrings.entry.ru },
  'zh-CN': { label: '显示计划或 OpenSpec', plan: '计划', change: 'OpenSpec 变更：{name}', both: '显示计划或项目计划', plans: projectPlansStrings.entry['zh-CN'] },
} satisfies Record<InterfaceLanguage, Record<'label' | 'plan' | 'change' | 'both' | 'plans', string>>;

/**
 * The plan chooser: the SDK select, its trigger showing the shown plan's title (the selected
 * option's label), shortened on one line with the full title as its tooltip. Its name also states
 * which plan of how many is shown; every option keeps its full title in the popup. `standalone` is
 * accepted from existing callers and no longer changes the trigger.
 */
export function planPicker(o: { title: string; index: number; count: number; incomplete?: boolean; value: string; options: SelectOption[]; onChange: (key: string) => void; standalone?: boolean; locale?: string }) {
  const count = o.incomplete ? `${displayCount(o.count, resolveLanguage('auto', o.locale ?? 'en'))}+` : o.count;
  const holder = testid(el('div', 'ap-picker ap-title-picker ap-plan-picker'), 'plan-selector');
  mountSelect(holder, { label: say('{n} plans', o.locale, { n: count }), value: o.value, options: o.options, onChange: o.onChange });
  const trigger = holder.querySelector<HTMLButtonElement>('.oc-sdk-trigger');
  if (trigger) {
    trigger.removeAttribute('aria-labelledby');
    trigger.setAttribute('aria-label', say('Plan {index} of {count}: {title}. Choose another plan', o.locale, { index: o.index, count, title: o.title }));
    trigger.title = o.title;
  }
  return holder;
}
