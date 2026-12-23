// Needs you inbox presentation: the board's compact section and the rail's footer entry and sheet.
// Read-only: no control here changes a task, a plan, the host session or the session-action pin. Only fixed copy is translated, never reported text.
import { ATTENTION_HOOKS, button, el, testid, type Env } from './components.ts';
import { revealCurrentTask } from './task-rows.ts';
import { absoluteTime, clockTime, elapsedText, formatCount } from './format.ts';
import { resolveLanguage, type InterfaceLanguage } from './i18n.ts';
import { needsYouTotal, scopeInbox, type InboxModel, type InboxPanel } from './inbox.ts';
import { hiddenItemKey, type ViewSurface } from './device-view-state.ts';
import { canOpen, coverageFor } from './live.ts';
import { elapsedAt, type BlockerCategory, type InboxRowView, type PlanView } from './model.ts';
import type { Handoff, ReadingView } from './view-context.ts';
import { recovers } from './focus-handoff.ts';
import { deviceRecoveredNotice, recoveredHeading, recoveredNotice } from './notices.ts';
import { warningLine } from './primitives.ts';
import { bindOverlayEntry, sheetPanel, type OverlayOwner } from './overlay.ts';

const forms = (n: number, locale: InterfaceLanguage, one: string, few: string, many: string) => {
  const form = new Intl.PluralRules(locale).select(n);
  return form === 'one' ? one : form === 'few' ? few : many;
};
const num = (n: number, locale: InterfaceLanguage) => (locale === 'en' ? String(n) : formatCount(n, locale));

export const INBOX_COPY = {
  en: {
    heading: 'Needs you',
    summary: (n: number) => (n === 1 ? '1 task needs you' : `${n} tasks need you`),
    summaryAtLeast: (n: number) => `${n}+ tasks need you`,
    none: 'Nothing needs you right now.',
    noneShort: 'Nothing needs you',
    noneYet: 'Nothing found yet that needs you',
    stale: (time: string) => `Not updated since ${time}; try again.`,
    unsupported: 'Needs you isn’t available; update the extension and service together.',
    unverified: 'Check the OpenCode connection in Setup.',
    invalid: 'Couldn’t check what needs you; try again.',
    listLabel: 'Tasks that need you',
    alsoListLabel: 'Other blocked tasks',
    retry: 'Try again',
    rechecking: 'Rechecking loaded plans. Later rows may be out of date; counts include only the first checked window until this finishes.',
    also: (n: number, exact: boolean) => `${n}${exact ? '' : '+'} more blocked on other work`,
    open: (task: string, plan: string) => `Open ${task} in ${plan}`,
    plan: 'Plan: ', reason: 'Why', next: 'Asks you to', unknown: 'Unknown',
    waiting: 'Waiting', waitUnknown: 'Waiting time unknown', waitUnavailable: 'Waiting time unavailable',
    waitExact: (at: string) => `Blocked since ${at}`,
    waitLower: (at: string) => `Already blocked at ${at}; start unknown.`,
    waitUnknownHelp: 'Wait time unknown.',
    category: 'Wait category: ',
    categories: { decision: 'Decision', review: 'Review', dependency: 'Dependency', external: 'External', other: 'Other' } as Record<BlockerCategory, string>,
    unclassified: 'Category unknown', unclassifiedHelp: 'The report used a category this version doesn’t recognize.',
    absent: 'No details reported', invalidDetails: 'Reported details couldn’t be read',
  },
  ru: {
    heading: 'Нужно ваше участие',
    summary: (n: number) => `Нужно ваше участие: ${num(n, 'ru')} ${forms(n, 'ru', 'задача', 'задачи', 'задач')}`,
    summaryAtLeast: (n: number) => `Нужно ваше участие: ${num(n, 'ru')}+`,
    none: 'Сейчас ничего не требует вашего участия.',
    noneShort: 'Ничего не требует вашего участия',
    noneYet: 'Пока не найдено задач, где нужно ваше участие',
    stale: (time: string) => `Не обновлялось с ${time}; попробуйте снова.`,
    unsupported: 'Раздел «Нужно ваше участие» недоступен; обновите расширение и сервис вместе.',
    unverified: 'Проверьте подключение OpenCode в настройке.',
    invalid: 'Не удалось проверить, где нужно ваше участие; попробуйте снова.',
    listLabel: 'Задачи, где нужно ваше участие',
    alsoListLabel: 'Другие заблокированные задачи',
    retry: 'Попробовать снова',
    rechecking: 'Повторно проверяем загруженные планы. Дальние строки могут быть устаревшими; до завершения счётчики учитывают только первое проверенное окно.',
    also: (n: number, exact: boolean) => `Ещё заблокировано другой работой: ${num(n, 'ru')}${exact ? '' : '+'}`,
    open: (task: string, plan: string) => `Открыть «${task}» в плане «${plan}»`,
    plan: 'План: ', reason: 'Почему', next: 'Что нужно сделать', unknown: 'Неизвестно',
    waiting: 'Ожидает', waitUnknown: 'Время ожидания неизвестно', waitUnavailable: 'Время ожидания недоступно',
    waitExact: (at: string) => `Заблокирована с ${at}`,
    waitLower: (at: string) => `Уже заблокирована к ${at}; начало неизвестно.`,
    waitUnknownHelp: 'Время ожидания неизвестно.',
    category: 'Категория ожидания: ',
    categories: { decision: 'Решение', review: 'Проверка', dependency: 'Зависимость', external: 'Внешнее', other: 'Другое' } as Record<BlockerCategory, string>,
    unclassified: 'Категория неизвестна', unclassifiedHelp: 'В отчёте указана категория, неизвестная этой версии.',
    absent: 'Сведения не указаны', invalidDetails: 'Не удалось прочитать записанные сведения',
  },
  'zh-CN': {
    heading: '需要你处理',
    summary: (n: number) => `${num(n, 'zh-CN')} 个任务需要你处理`,
    summaryAtLeast: (n: number) => `${num(n, 'zh-CN')}+ 个任务需要你处理`,
    none: '目前没有需要你处理的事项。', noneShort: '没有需要你处理的事项', noneYet: '尚未找到需要你处理的事项',
    stale: (time: string) => `自 ${time} 起尚未更新，请重试。`,
    unsupported: '“需要你处理”不可用；请同时更新扩展和服务。',
    unverified: '请在设置中检查 OpenCode 连接。',
    invalid: '无法检查需要你处理的事项，请重试。',
    listLabel: '需要你处理的任务', alsoListLabel: '其他受阻任务',
    retry: '重试',
    rechecking: '正在重新检查已加载的计划。后续行可能已过期；完成前计数仅涵盖首个已检查窗口。',
    also: (n: number, exact: boolean) => `${num(n, 'zh-CN')}${exact ? '' : '+'} 项因其他工作受阻`,
    open: (task: string, plan: string) => `打开“${plan}”中的“${task}”`,
    plan: '计划：', reason: '原因', next: '需要你做的事', unknown: '未知',
    waiting: '等待中', waitUnknown: '等待时长未知', waitUnavailable: '等待时长不可用',
    waitExact: (at: string) => `自 ${at} 起受阻`,
    waitLower: (at: string) => `${at} 时已受阻，开始时间未知。`,
    waitUnknownHelp: '等待时间未知。',
    category: '等待类别：',
    categories: { decision: '决策', review: '审阅', dependency: '依赖', external: '外部', other: '其他' } as Record<BlockerCategory, string>,
    unclassified: '类别未知', unclassifiedHelp: '报告使用了此版本无法识别的类别。',
    absent: '未报告详情', invalidDetails: '无法读取报告的详情',
  },
} satisfies Record<InterfaceLanguage, Record<string, unknown>>;
export const inboxCopy = (locale: string) => INBOX_COPY[resolveLanguage('auto', locale)];

const COMPACT_COPY = {
  en: { session: 'This session', plan: 'This plan', all: 'All plans', open: 'Open session', unavailable: 'This session is not available here.', copy: 'Copy reply', copied: 'Copied; paste it in the session’s message box, then edit and send.', fallback: 'Copy this reply frame:', hide: 'Hide', undo: 'Undo hide', unhide: 'Show again', savedFailed: 'Could not save this choice on this device.', readFailed: 'Could not read saved choices on this device.', other: (n: string) => `${n} need you in other plans`, hidden: (n: number) => `Hidden items · ${n}`, reply: (task: string, plan: string) => `Reply about “${task}” in “${plan}”:\n\n` },
  ru: { session: 'Эта сессия', plan: 'Этот план', all: 'Все планы', open: 'Открыть сессию', unavailable: 'Эта сессия здесь недоступна.', copy: 'Скопировать ответ', copied: 'Скопировано; вставьте в поле сообщения сессии, затем измените и отправьте.', fallback: 'Скопируйте шаблон ответа:', hide: 'Скрыть', undo: 'Отменить скрытие', unhide: 'Показать снова', savedFailed: 'Не удалось сохранить выбор на этом устройстве.', readFailed: 'Не удалось прочитать сохранённый выбор на этом устройстве.', other: (n: string) => `Нужно ваше участие в других планах: ${n}`, hidden: (n: number) => `Скрытые задачи · ${n}`, reply: (task: string, plan: string) => `Ответ по задаче «${task}» в плане «${plan}»:\n\n` },
  'zh-CN': { session: '此会话', plan: '此计划', all: '所有计划', open: '打开会话', unavailable: '此会话在这里不可用。', copy: '复制回复', copied: '已复制，请粘贴到会话输入框，编辑后发送。', fallback: '复制此回复模板：', hide: '隐藏', undo: '撤销隐藏', unhide: '重新显示', savedFailed: '无法在此设备上保存选择。', readFailed: '无法读取此设备上保存的选择。', other: (n: string) => `其他计划中有 ${n} 项需要你处理`, hidden: (n: number) => `已隐藏事项 · ${n}`, reply: (task: string, plan: string) => `关于“${plan}”中“${task}”的回复：\n\n` },
};
export const compactInboxCopy = (locale: string) => COMPACT_COPY[resolveLanguage('auto', locale)];
export const replyFrame = (row: InboxRowView, locale: string) => compactInboxCopy(locale).reply(row.task.title, row.planTitle);
const hiddenNotice = (locale: string) => ({
  en: 'Hidden on this device until this task changes.',
  ru: 'Скрыто на этом устройстве, пока задача не изменится.',
  'zh-CN': '已在此设备上隐藏，任务更改后将重新显示。',
})[resolveLanguage('auto', locale)];
export function revealInboxTask(reading: ReadingView | null, plan: PlanView | null, row: InboxRowView, revealMap?: (id: string) => boolean) {
  if (!plan || plan.key !== row.planKey) return;
  if (revealMap?.(row.task.id)) return;
  const restoreFocus = (root: ParentNode) => {
    // Use the final paint: a filtered List reveal may schedule another reading.set.
    [...root.querySelectorAll<HTMLElement>('[data-testid="needs-you-row"]')].find(n => n.dataset.row === row.rowKey)?.querySelector<HTMLElement>('.ap-inbox-open')?.focus({ preventScroll: true });
  };
  reading?.set({}, root => {
    const article = [...root.querySelectorAll<HTMLElement>('article.ap-plan')].find(n => n.dataset.testid === `plan-${row.plan}`);
    if (article) revealCurrentTask(article, plan, row.task.id, '', revealed => restoreFocus(revealed.ownerDocument));
    else restoreFocus(root);
  });
}

interface InboxReplyCopy {
  text: string;
  result: 'idle' | 'copied' | 'fallback';
  pending: boolean;
  preview: HTMLTextAreaElement | null;
  selection: { start: number; end: number; direction: 'forward' | 'backward' | 'none'; top: number } | null;
}

/** Every non-device state stays frame-local and is retired on scope/installation change. */
export class CompactInbox {
  private identity = '';
  private openedRow: string | null = null;
  private copy: InboxReplyCopy | null = null;
  hideAttempt: { key: string; sheet: object; failed: boolean } | null = null;
  all = false;
  get opened() { return this.openedRow; }
  set opened(row: string | null) {
    if (row !== this.openedRow) { this.copy = null; this.hideAttempt = null; }
    this.openedRow = row;
  }
  replyCopy(row: string, text: string): InboxReplyCopy | null {
    if (row !== this.opened) return null;
    if (!this.copy || this.copy.text !== text) this.copy = { text, result: 'idle', pending: false, preview: null, selection: null };
    return this.copy;
  }
  currentCopy(copy: InboxReplyCopy) { return this.copy === copy; }
  showHidden = false;
  undo: string | null = null;
  expanded: boolean | null = null;
  matches(identity: string) { return this.identity === identity; }
  reconcile(identity: string, all = false) {
    if (identity === this.identity) return;
    this.identity = identity; this.all = all; this.opened = null; this.showHidden = false; this.undo = null; this.expanded = null;
  }
}

/** The compact count statement: exact only for complete coverage, otherwise a known minimum. */
export function inboxSummary(m: InboxModel, locale: string) {
  const t = inboxCopy(locale), n = m.counts.needsYou;
  if (m.complete) return n ? t.summary(n) : t.noneShort;
  return n ? t.summaryAtLeast(n) : t.noneYet;
}

export function categoryTag(row: InboxRowView, locale: string) {
  const t = inboxCopy(locale), b = row.blocker;
  const tag = testid(el('span', 'ap-ny-cat ap-inbox-cat'), 'needs-you-category');
  const kind = b.state !== 'reported' ? b.state : b.category === null ? 'unknown' : b.category;
  tag.dataset.category = kind;
  const text = b.state !== 'reported' ? (b.state === 'absent' ? t.absent : t.invalidDetails) : b.category === null || b.category === 'unclassified' ? t.unclassified : t.categories[b.category];
  tag.append(el('span', 'ap-sr', t.category), text);
  if (b.state === 'reported' && b.category === 'unclassified') tag.title = t.unclassifiedHelp;
  return tag;
}

/** Waiting time from the window's reported history, anchored like the per-plan wait (label ticker). */
export function waitLabel(row: InboxRowView, m: InboxModel, env: Env) {
  const t = inboxCopy(env.locale);
  const wrap = testid(el('span', 'ap-inbox-wait'), 'needs-you-wait');
  const a = row.wait;
  if (!a) {
    // The window carried waiting times but none for this task: unknown. None at all: unavailable.
    const kind = m.timing ? 'unknown' : 'unavailable';
    wrap.dataset.timing = kind;
    const s = el('span', 'ap-muted', kind === 'unknown' ? t.waitUnknown : t.waitUnavailable);
    if (kind === 'unknown') s.title = t.waitUnknownHelp;
    wrap.append(s);
    return wrap;
  }
  wrap.dataset.timing = a.kind;
  const time = el('time', 'ap-elapsed');
  time.dateTime = a.since;
  // Same attributes as the per-plan blocked wait, so the frame's one label ticker advances it.
  Object.assign(time.dataset, { kind: a.kind, elapsed: String(a.elapsedAtRead), received: String(a.receivedAt), blockedTime: '' });
  const at = absoluteTime(a.since, env.locale);
  time.title = a.kind === 'exact' ? t.waitExact(at) : t.waitLower(at);
  const text = elapsedText(elapsedAt(a, env.mono), env.locale);
  time.textContent = text === null ? t.unknown : a.kind === 'lower-bound' ? `${text}+` : text;
  wrap.append(el('span', 'ap-muted', `${t.waiting} `), time);
  return wrap;
}

/** What OpenChamber itself shows waiting for the person, beside the reported tasks (observed-waits-view.ts). */
export interface ObservedList {
  count: number;
  partial: boolean;
  /** Whose waits these are, and that OpenChamber shows them, not a report. */
  heading: string;
  /** One row each; `landing` takes the focus of a row's control that a repaint takes away. */
  rows: (landing: Handoff) => HTMLElement[];
}
export interface CompactInboxOptions {
  observed: ObservedList | null;
  open: (row: InboxRowView) => void;
  stale: number | null;
  state: CompactInbox;
  surface: ViewSurface;
  keys: ReadonlySet<string>;
  scopeComplete: boolean;
  identity: string;
  changed: () => void;
  focus: (hook: string) => void;
  plans: PlanView[];
  shownPlan?: string | null;
  retry?: () => void;
  /** Board owns the opener in its top bar, above the one inline reading. */
  triggerMount?: HTMLElement;
}
const entryHeading = (root: HTMLElement) => root.querySelector<HTMLElement>('[data-testid="needs-you-toggle"]') ?? recoveredHeading(root);
/**
 * The board's one disclosure (its trigger mounts in the top bar), scoped rows and one in-place
 * reading. The rail uses `railInbox`, its footer entry and sheet. No task or host composer writes.
 */
export function inboxSection(panel: InboxPanel, env: Env, options: CompactInboxOptions & { triggerMount: HTMLElement }) {
  const { state } = options, device = panel.device, surface = 'page' as const;
  state.reconcile(options.identity, true);
  if (!options.shownPlan) state.all = true;
  const language = resolveLanguage('auto', env.locale), t = inboxCopy(language), c = compactInboxCopy(language);
  const isHidden = (row: InboxRowView) => device?.hidden(hiddenItemKey(panel.storeId ?? '', row)) ?? false;
  const scoped = scopeInbox(panel.model, state.all ? null : options.keys, options.stale === null && (state.all || options.scopeComplete), device, panel.storeId);
  const { model: m } = scoped;
  const countModel = !state.all ? scopeInbox(panel.model, null, options.stale === null, device, panel.storeId).model : m;
  const hidden = panel.model.needsYou.filter(isHidden);
  if (state.opened && !m.needsYou.some(row => row.rowKey === state.opened)) state.opened = null;
  if (state.undo && !device?.hidden(state.undo)) state.undo = null;
  const expanded = state.expanded ?? device?.expanded(surface) ?? false;
  const box = testid(el('section', 'ap-inbox ap-inbox-compact'), ATTENTION_HOOKS.inbox);
  box.dataset.availability = m.availability;
  box.setAttribute('aria-labelledby', 'ap-inbox-h');
  const toggle = testid(el('button', 'ap-inbox-toggle'), 'needs-you-toggle');
  toggle.type = 'button'; toggle.id = 'ap-inbox-h';
  toggle.dataset.handoffName = t.heading;
  toggle.setAttribute('aria-expanded', String(expanded)); toggle.setAttribute('aria-controls', 'ap-inbox-content');
  toggle.append(el('span', '', t.heading));
  const oldestWait = () => oldestWaitOf(m, env);
  const count = countNode(countModel, options.observed, language);
  if (count) toggle.append(count);
  toggle.addEventListener('click', () => {
    if (!expanded) { state.all = true; state.opened = null; }
    if (device && device.error !== 'read') void device.setExpanded(surface, !expanded).then(ok => { if (ok && state.matches(options.identity)) { state.expanded = null; options.changed(); } }); else state.expanded = !expanded;
    options.changed();
  });
  options.triggerMount.append(toggle);
  toggle.setAttribute('aria-controls', 'ap-inbox-reading');
  box.id = 'ap-inbox-reading';
  box.hidden = !expanded;
  // Keep the board trigger and its controlled region mounted. Build cards from the
  // latest reading when the user opens it.
  if (!expanded) return box;
  if (m.availability !== 'ready') {
    box.append(testid(warningLine(m.availability === 'unsupported' ? t.unsupported : m.availability === 'unverified' ? t.unverified : t.invalid, 'info', 'p'), 'needs-you-unavailable'));
    if (options.retry) recovers(button(box, 'needs-you-retry', t.retry, options.retry, 'ghost'), { heading: entryHeading, notice: recoveredNotice({ env }) });
    box.append(...observedPart(options.observed, language));
    return box;
  }
  if (options.stale !== null) {
    box.append(testid(warningLine(t.stale(clockTime(options.stale, env.locale)), 'warning', 'p'), 'needs-you-stale'));
    if (options.retry) recovers(button(box, 'needs-you-retry', t.retry, options.retry, 'ghost'), { heading: entryHeading, notice: recoveredNotice({ env }) });
  }
  // Recording state belongs to the surface's one non-dismissible recording line.
  const wait = oldestWait();
  const body = inboxContent({ panel, env, options, state, m, hidden, surface, lead: wait && longestWaitLine(wait, env.locale) });
  body.hidden = !expanded;
  box.append(body);
  if (device?.error) {
    box.append(testid(warningLine(device.error === 'read' ? c.readFailed : c.savedFailed, 'warning', 'p'), 'needs-you-device-error'));
    recovers(button(box, 'needs-you-device-retry', t.retry, () => { void device.refresh(true); }, 'ghost'), { heading: entryHeading, notice: deviceRecoveredNotice({ env }) });
  }
  return box;
}

const LONGEST_WAIT = { en: 'Longest known wait: ', ru: 'Самое долгое известное ожидание: ', 'zh-CN': '最长已知等待时间：' } satisfies Record<InterfaceLanguage, string>;
function longestWaitLine(wait: HTMLElement, locale: string) {
  const line = testid(el('p', 'ap-note ap-inbox-longest', LONGEST_WAIT[resolveLanguage('auto', locale)]), 'needs-you-longest');
  line.append(wait);
  return line;
}

/** The oldest known wait among the shown rows, a lower bound while the read is incomplete. */
function oldestWaitOf(m: InboxModel, env: Env) {
  const oldest = m.needsYou.reduce<InboxRowView | null>((old, row) => row.wait && (!old?.wait || elapsedAt(row.wait, env.mono) > elapsedAt(old.wait, env.mono)) ? row : old, null);
  if (!oldest?.wait) return null;
  const row = !m.complete ? { ...oldest, wait: { ...oldest.wait, kind: 'lower-bound' as const } } : oldest;
  return waitLabel(row, m, env);
}

function countNode(m: InboxModel, observed: ObservedList | null, language: InterfaceLanguage) {
  const total = needsYouTotal(m, observed);
  if (!total) return null;
  const count = testid(el('span', 'ap-inbox-count', `${num(total.n, language)}${total.exact ? '' : '+'}`), ATTENTION_HOOKS.count);
  Object.assign(count.dataset, { count: String(total.n), exact: String(total.exact), tone: 'attention' });
  if (m.loadingMore || m.rechecking) count.setAttribute('aria-busy', 'true');
  return count;
}

const OBSERVED = {
  en: { reported: 'Reported in plans', missing: 'Some waits may be missing.', gone: 'That no longer waits for you' },
  ru: { reported: 'Из отчётов в планах', missing: 'Некоторых ожиданий может не хватать.', gone: 'Это больше не ждёт вас' },
  'zh-CN': { reported: '计划中报告的', missing: '可能缺少部分等待事项。', gone: '该事项不再等待你处理' },
} satisfies Record<InterfaceLanguage, Record<string, string>>;
/** The observed waits as their own group: never mixed into the reported tasks, and with no Hide. */
function observedPart(observed: ObservedList | null, language: InterfaceLanguage): HTMLElement[] {
  if (!observed?.count) return [];
  const heading = testid(el('p', 'ap-note ap-inbox-group', observed.heading), 'needs-you-observed-heading');
  const list = testid(el('ul', 'ap-inbox-list'), 'needs-you-observed');
  list.setAttribute('aria-label', observed.heading);
  list.append(...observed.rows({
    heading: root => root.querySelector<HTMLElement>('[data-testid="needs-you-heading"]') ?? entryHeading(root), notice: (_heading, next = language) => OBSERVED[next].gone,
  }));
  return [heading, list];
}

interface InboxContent {
  panel: InboxPanel;
  env: Env;
  options: Pick<CompactInboxOptions, 'open' | 'focus' | 'changed' | 'plans' | 'shownPlan' | 'identity' | 'observed'>;
  state: CompactInbox;
  m: InboxModel;
  hidden: InboxRowView[];
  surface: ViewSurface;
  /** Shown right after the scope choice (the board's longest known wait). */
  lead?: Node | null;
}
/** The list itself (scope choice, rows with their actions, Undo, hidden items, other blocked work), shared by the board disclosure and the rail sheet. */
function inboxContent({ panel, env, options, state, m, hidden, surface, lead }: InboxContent) {
  const t = inboxCopy(env.locale), c = compactInboxCopy(env.locale), device = panel.device;
  const body = testid(el('div', 'ap-inbox-content'), 'needs-you-content'); body.id = 'ap-inbox-content';
  const scopes = testid(el('div', 'ap-row ap-inbox-scopes'), 'needs-you-scope');
  const scopesBySurface = surface === 'page' ? [[true, c.all], [false, c.plan]] as const : [[false, c.session], [true, c.all]] as const;
  for (const [all, label] of scopesBySurface) {
    if (!all && surface === 'page' && !options.shownPlan) continue;
    const b = button(scopes, `needs-you-scope-${all ? 'all' : 'current'}`, label, () => { state.all = all; state.opened = null; options.changed(); }, 'ghost');
    b.querySelector('button')!.setAttribute('aria-pressed', String(state.all === all));
  }
  body.append(scopes);
  if (lead) body.append(lead);
  const { observed } = options, language = resolveLanguage('auto', env.locale);
  if (!m.needsYou.length && !observed?.count) body.append(testid(el('p', 'ap-inbox-empty', m.complete && !observed?.partial ? t.none : t.noneYet), 'needs-you-empty'));
  if (m.needsYou.length && observed?.count) body.append(testid(el('p', 'ap-note ap-inbox-group', OBSERVED[language].reported), 'needs-you-reported-heading'));
  const list = el('ul', 'ap-inbox-list'); list.setAttribute('aria-label', t.listLabel); body.append(list);
  for (const row of m.needsYou) {
    const hook = `needs-you-open-${row.rowKey}`;
    const li = testid(el('li', 'ap-inbox-row'), 'needs-you-row');
    Object.assign(li.dataset, { row: row.rowKey, task: row.task.id, plan: row.plan, group: 'needs-you', revision: String(row.revision), info: `inbox:${row.rowKey}` });
    const open = testid(el('button', 'ap-inbox-open'), hook); open.type = 'button';
    open.append(el('span', 'ap-inbox-task', row.task.title));
    if (state.all) open.append(el('span', 'ap-inbox-plan', row.planTitle));
    const meta = el('span', 'ap-inbox-line-meta'); meta.append(categoryTag(row, env.locale), waitLabel(row, m, env)); open.append(meta);
    open.setAttribute('aria-expanded', String(state.opened === row.rowKey));
    const detailsId = `ap-inbox-details-${list.childElementCount}`; open.setAttribute('aria-controls', detailsId);
    open.addEventListener('click', () => { state.opened = state.opened === row.rowKey ? null : row.rowKey; if (state.opened) options.open(row); options.changed(); });
    li.append(open);
    const facts = el('div', 'ap-inbox-facts'); facts.id = detailsId; facts.hidden = state.opened !== row.rowKey;
    li.addEventListener('keydown', e => { if (e.key === 'Escape' && state.opened === row.rowKey) { e.preventDefault(); e.stopPropagation(); state.opened = null; options.focus(hook); options.changed(); } });
    if (!state.all) facts.append(el('p', 'ap-inbox-plan', row.planTitle));
    if (row.blocker.state === 'reported') {
      for (const [label, value, id] of [[t.reason, row.blocker.reason, 'needs-you-reason'], [t.next, row.blocker.nextAction, 'needs-you-next']] as const) {
        facts.append(el('span', 'ap-muted', label), testid(el('blockquote', 'ap-inbox-quote', value ?? t.unknown), id));
      }
    }
    const actions = el('div', 'ap-row ap-inbox-actions');
    const directory = options.plans.find(p => p.key === row.planKey)?.directory ?? '';
    if (env.openSession && canOpen(row.source, env.boundSource, coverageFor(row.coordinatorSessionId, directory, env.live))) {
      button(actions, 'needs-you-open-session', c.open, () => env.openSession!(row.coordinatorSessionId), 'outline');
    } else facts.append(testid(el('p', 'ap-note', c.unavailable), 'needs-you-session-unavailable'));
    const status = testid(el('p', 'ap-note'), 'needs-you-copy-status'); status.setAttribute('role', 'status');
    const text = replyFrame(row, env.locale), copy = state.replyCopy(row.rowKey, text);
    if (copy?.result === 'fallback' && copy.preview?.isConnected) {
      const previous = copy.preview;
      copy.selection = { start: previous.selectionStart, end: previous.selectionEnd, direction: previous.selectionDirection, top: previous.scrollTop };
    }
    status.textContent = copy?.result === 'copied' ? c.copied : copy?.result === 'fallback' ? c.fallback : '';
    const fallback = testid(el('textarea', 'ap-input'), 'needs-you-copy-fallback'); fallback.readOnly = true; fallback.hidden = copy?.result !== 'fallback'; fallback.value = text; fallback.setAttribute('aria-label', c.fallback);
    if (copy) {
      copy.preview = fallback;
      if (copy.selection) {
        fallback.setSelectionRange(copy.selection.start, copy.selection.end, copy.selection.direction);
        fallback.scrollTop = copy.selection.top;
      }
    }
    button(actions, 'needs-you-copy-reply', c.copy, () => {
      if (!copy || !state.currentCopy(copy) || copy.pending) return;
      copy.pending = true;
      options.changed();
      void (async () => {
        let copied = false;
        try { await navigator.clipboard.writeText(text); copied = true; } catch {}
        // Closing/reopening the item or changing its reply retires the old completion.
        if (!state.currentCopy(copy)) return;
        copy.pending = false;
        copy.result = copied ? 'copied' : 'fallback';
        if (!copied) {
          copy.selection = { start: 0, end: text.length, direction: 'none', top: 0 };
          // A pending request may span several paints; select the latest preview, not
          // the node captured by the Copy button's original closure.
          const preview = copy.preview;
          if (preview?.isConnected) { preview.hidden = false; preview.focus(); preview.select(); }
        }
        options.changed();
      })();
    }, 'outline', copy?.pending ?? false);
    const rail = surface === 'panel' ? options as RailInboxOptions : null;
    const sheet = rail?.overlay.current();
    const key = device && (sheet || device.canHide) ? hiddenItemKey(panel.storeId ?? '', row) : null;
    const hideAttempt = state.hideAttempt?.key === key && state.hideAttempt.sheet === sheet ? state.hideAttempt : null;
    if (device?.canHide && key !== null) {
      const control = button(actions, 'needs-you-hide', c.hide, () => {
        if (rail?.hideFeedback && sheet) {
          if (state.hideAttempt?.key === key && state.hideAttempt.sheet === sheet && !state.hideAttempt.failed) return;
          const feedback = rail.hideFeedback;
          const current = () => feedback.current() && rail.overlay.live(sheet) && state.matches(options.identity);
          if (!current()) return;
          const attempt: NonNullable<CompactInbox['hideAttempt']> = { key, sheet, failed: false };
          state.hideAttempt = attempt;
          if (control.querySelector('button') === document.activeElement) feedback.handoff({
            current: () => current() && (!attempt.failed || !device.canHide),
            heading: root => device.hidden(key) || !device.canHide ? root.querySelector('[data-testid="needs-you-heading"]') : null,
          });
          options.changed();
          void device.hide(key).then(ok => {
            if (!current()) return;
            if (ok) {
              state.undo = key;
              if (state.opened === row.rowKey) state.opened = null;
            } else if (state.hideAttempt === attempt) {
              attempt.failed = true;
              feedback.announce(locale => compactInboxCopy(locale).savedFailed, () => current() && state.hideAttempt === attempt);
            }
            options.changed();
          });
          return;
        }
        options.focus(surface === 'panel' ? 'needs-you-heading' : 'needs-you-toggle');
        void device.hide(key).then(ok => { if (ok && state.matches(options.identity)) { state.undo = key; state.opened = null; options.changed(); } });
      }, 'ghost');
      if (hideAttempt && !hideAttempt.failed) control.querySelector('button')?.setAttribute('aria-disabled', 'true');
    }
    facts.append(actions, status, fallback); li.append(facts); list.append(li);
    if (hideAttempt?.failed) facts.append(testid(warningLine(c.savedFailed, 'warning', 'p'), 'needs-you-hide-error'));
  }
  if (state.undo) {
    const notice = testid(el('p', 'ap-note', hiddenNotice(env.locale)), 'needs-you-hidden-notice'); notice.setAttribute('role', 'status'); body.append(notice);
    button(body, 'needs-you-undo-hide', c.undo, () => { void device?.unhide(state.undo!).then(ok => { if (ok) { state.undo = null; options.changed(); } }); }, 'ghost');
  }
  body.append(...observedPart(observed, language));
  // "Nothing found yet" already says it for an empty list.
  if (observed?.partial && (m.needsYou.length || observed.count)) body.append(testid(el('p', 'ap-note', OBSERVED[language].missing), 'needs-you-observed-partial'));
  if (hidden.length) {
    const b = button(body, 'needs-you-hidden-count', c.hidden(hidden.length), () => { state.showHidden = !state.showHidden; options.changed(); }, 'ghost');
    b.querySelector('button')!.setAttribute('aria-expanded', String(state.showHidden));
    if (state.showHidden) for (const row of hidden) {
      const line = testid(el('div', 'ap-inbox-hidden-row'), 'needs-you-hidden-row');
      line.dataset.info = hiddenItemKey(panel.storeId ?? '', row);
      line.append(el('span', '', `${row.task.title} · ${row.planTitle}`));
      button(line, 'needs-you-unhide', c.unhide, () => { void device?.unhide(hiddenItemKey(panel.storeId ?? '', row)); }, 'ghost'); body.append(line);
    }
  }
  if (m.alsoBlocked.length) {
    const also = el('div', 'ap-note'); also.dataset.count = String(m.counts.alsoBlocked);
    const row = m.alsoBlocked.find(r => r.planKey === options.shownPlan);
    // Retained rows remain readable during a recheck, but may support no current count.
    const label = m.counts.alsoBlocked > 0 ? t.also(m.counts.alsoBlocked, m.complete) : t.alsoListLabel;
    if (row) button(also, ATTENTION_HOOKS.alsoBlocked, label, () => options.open(row), 'ghost');
    else { also.dataset.testid = ATTENTION_HOOKS.alsoBlocked; also.textContent = label; }
    body.append(also);
  }
  return body;
}

/** One part of the rail footer: the group that holds its entry (and its sheet while open) and the failed or stale lines the bar keeps visible. */
export interface FooterPart {
  /** Overlay ID of the part's sheet. */
  id: string;
  group: HTMLElement;
  /** Undismissable failed-read and stale lines with their retries, shown at the bar with the sheet closed. */
  alerts: HTMLElement[];
}
export const NEEDS_YOU_SHEET = 'needs-you';
export const FOOTER_CLOSE = { en: 'Close', ru: 'Закрыть', 'zh-CN': '关闭' } satisfies Record<InterfaceLanguage, string>;
const ENTRY_WAIT = { en: ', longest known wait ', ru: ', самое долгое известное ожидание ', 'zh-CN': '，最长已知等待时间 ' } satisfies Record<InterfaceLanguage, string>;
const UNAVAILABLE_NOTE = { en: 'Reported tasks aren’t available right now; see the line below.', ru: 'Задачи из отчётов сейчас недоступны; см. строку ниже.', 'zh-CN': '报告的任务暂时不可用；请看下方的说明。' } satisfies Record<InterfaceLanguage, string>;

export interface RailInboxOptions extends Omit<CompactInboxOptions, 'surface' | 'triggerMount'> {
  overlay: OverlayOwner;
  retryFeedback?: FooterRetry;
  retryProgress?: () => Promise<boolean | null>;
  hideFeedback?: { current: () => boolean; handoff: (h: Handoff) => void; announce: (text: (locale: InterfaceLanguage) => string, current: () => boolean) => void };
}

/** The rail binds an explicit request to its control; the underlying readers still own the IO. */
export type FooterRetry = (control: HTMLButtonElement, reason: HTMLElement, attempt: () => Promise<boolean | null>) => void;
/**
 * The rail's Needs you entry for the footer bar, or null under the inbox's rail rule (no observed wait and a
 * complete, successful read with nothing in scope, nothing in other plans, nothing hidden, no stale read and
 * no device error). The entry opens the same list in a painted sheet owned by the frame's overlay
 * owner; nothing about it is read from or written to device storage.
 */
export function railInbox(panel: InboxPanel, env: Env, options: RailInboxOptions): FooterPart | null {
  const { state, overlay } = options, device = panel.device, surface = 'panel' as const;
  state.reconcile(options.identity);
  const language = resolveLanguage('auto', env.locale), t = inboxCopy(env.locale), c = compactInboxCopy(env.locale);
  const isHidden = (row: InboxRowView) => device?.hidden(hiddenItemKey(panel.storeId ?? '', row)) ?? false;
  const { model: m, other } = scopeInbox(panel.model, state.all ? null : options.keys, options.stale === null && (state.all || options.scopeComplete), device, panel.storeId);
  const hidden = panel.model.needsYou.filter(isHidden);
  if (state.opened && !m.needsYou.some(row => row.rowKey === state.opened)) state.opened = null;
  if (state.undo && !device?.hidden(state.undo)) state.undo = null;
  if (!options.observed?.count && m.availability === 'ready' && m.complete && !m.counts.needsYou && !other && !hidden.length && options.stale === null && !device?.error) return null;
  const group = testid(el('div', 'ap-footer-part ap-inbox-part'), ATTENTION_HOOKS.inbox);
  group.dataset.availability = m.availability;
  const entry = testid(el('button', 'ap-footer-entry ap-inbox-entry'), 'needs-you-toggle');
  entry.type = 'button';
  entry.append(el('span', 'ap-footer-label', t.heading));
  // A focus handoff notice names the entry, not its count.
  entry.dataset.handoffName = t.heading;
  const count = countNode(m, options.observed, language);
  if (count) {
    // Keeps the name "Needs you 2" rather than "Needs you2" where a reader joins inline text.
    entry.append(el('span', 'ap-sr', ' '), count);
    // The oldest wait leaves the collapsed line: it stays in the entry's name and atop the sheet.
    const wait = m.availability === 'ready' && m.counts.needsYou ? oldestWaitOf(m, env) : null;
    if (wait) { const name = el('span', 'ap-sr', ENTRY_WAIT[language]); name.append(wait); entry.append(name); }
  }
  bindOverlayEntry(overlay, entry, { id: NEEDS_YOU_SHEET, kind: 'sheet' });
  group.append(entry);
  const alerts: HTMLElement[] = [];
  const alert = (line: HTMLElement, retryHook: string, retry: (() => void) | undefined, attempt?: () => Promise<boolean | null>) => {
    const box = el('div', 'ap-footer-alert');
    box.append(line);
    if (retry) {
      const control = button(box, retryHook, t.retry, options.retryFeedback && attempt ? () => {} : retry, 'ghost').querySelector('button')!;
      if (attempt) options.retryFeedback?.(control, line, attempt);
    }
    alerts.push(box);
  };
  if (m.availability !== 'ready') alert(testid(warningLine(m.availability === 'unsupported' ? t.unsupported : m.availability === 'unverified' ? t.unverified : t.invalid, 'info', 'p'), 'needs-you-unavailable'), 'needs-you-retry', options.retry, options.retryProgress);
  else if (options.stale !== null) alert(testid(warningLine(t.stale(clockTime(options.stale, env.locale)), 'warning', 'p'), 'needs-you-stale'), 'needs-you-retry', options.retry, options.retryProgress);
  if (device?.error && !(device.error === 'write' && state.hideAttempt?.failed && overlay.current() === state.hideAttempt.sheet)) {
    alert(testid(warningLine(device.error === 'read' ? c.readFailed : c.savedFailed, 'warning', 'p'), 'needs-you-device-error'), 'needs-you-device-retry', () => { void device.refresh(true); }, () => device.retry());
  }
  if (overlay.isOpen(NEEDS_YOU_SHEET)) {
    const body: Node[] = [];
    if (m.availability !== 'ready') body.push(el('p', 'ap-note', UNAVAILABLE_NOTE[language]), ...observedPart(options.observed, language));
    else {
      const wait = oldestWaitOf(m, env);
      if (wait) body.push(longestWaitLine(wait, env.locale));
      if (!m.counts.needsYou && !state.all && other) {
        const wrap = el('div');
        button(wrap, 'needs-you-other-plans', c.other(`${other}${panel.model.complete && options.stale === null ? '' : '+'}`), () => { state.all = true; state.opened = null; options.changed(); }, 'ghost');
        body.push(wrap);
      }
      body.push(inboxContent({ panel, env, options, state, m, hidden, surface }));
    }
    const sheet = sheetPanel(overlay, {
      id: NEEDS_YOU_SHEET, title: t.heading, closeLabel: FOOTER_CLOSE[language], body, level: 2,
      testIds: { root: 'needs-you-sheet', heading: 'needs-you-heading', close: 'needs-you-close', body: 'needs-you-sheet-body' },
      className: 'ap-footer-sheet ap-inbox-compact',
    });
    if (sheet) group.append(sheet);
  }
  return { id: NEEDS_YOU_SHEET, group, alerts };
}
