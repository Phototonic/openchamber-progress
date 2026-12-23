// Sub-agents for the rail sheet, the board line and the full section (model: subagents.ts). Each shown
// sub-agent is one card: its literal title, one state chip and one line of context, ordered by state.
// Recorded runs counted as finished or unknown fold into one quiet group, so the group never disagrees
// with its counts. An opened card keeps three facts apart: Run (host run facts), Says (the child's own
// optional handoff) and Task (task status explicitly reported in this plan). A section exists only
// with a plan in scope and something useful to show. Words and shapes carry each state; colour only
// reinforces it. No label here expires: the frame ticker only moves relative time text.
import { age, el, testid, type Env } from './components.ts';
import { info } from './reading-ui.ts';
import { icon, warningLine, type WarningTone } from './primitives.ts';
import { absoluteTime, elapsedText, formatCount, plural } from './format.ts';
import { resolveLanguage, type InterfaceLanguage } from './i18n.ts';
import { EARLIER_STEP, entryChip, rosterFor, subagentQuantity, type Ran, type Roster, type RosterInput, type RosterNote, type SubagentChip, type SubagentEntry, type SummaryPart } from './subagents.ts';
import type { RunsPanel } from './runs.ts';
import type { FooterRetry } from './inbox-view.ts';
import { recovers } from './focus-handoff.ts';
import { partRecovery } from './notices.ts';
import { bindOverlayEntry, sheetPanel, type OverlayOwner } from './overlay.ts';
import { sessionFallback } from './live.ts';
import { latestFact, latestRowLine } from './latest-call.ts';

export interface SubagentsView extends RosterInput {
  surface: 'panel' | 'page';
  env: Env;
  /** The OpenChamber workflow run a child belongs to, by its exact session ID (workflow-runs.ts), and how to show it. */
  workflow?: { nameOf: (sessionId: string) => string | null; show: () => void };
}

/** Run request of one root with the plan in scope (useful view); the plan's cleanup generation fences it. */
export const runClaim = (read: { storeId: string; binding: { sourceId: string | null; verified: boolean }; captureEnabled: boolean }, root: string, plan: { sourceId: string; id: string; cleanup?: { revision: number } }) => ({
  request: { storeId: read.storeId, binding: { sourceId: read.binding.sourceId, verified: read.binding.verified }, source: plan.sourceId, root, plan: plan.id, cleanupRev: plan.cleanup?.revision ?? 0, view: 'useful' as const },
  captureEnabled: read.captureEnabled,
});

const STATE: Record<Ran['kind'], string> = { active: 'active', waiting: 'waiting', idle: 'idle', finished: 'ended', failed: 'failed', interrupted: 'interrupted', unknown: 'unknown' };
const EN = {
  source: {
  event: 'Run status from OpenChamber.',
  dispatch: 'OpenChamber hasn’t confirmed the outcome yet.',
  history: 'From the host’s session history: the session’s last completed run, not a specific dispatch.',
  host: 'What OpenChamber lists for this session now.',
  },
  chip: { waiting: 'Waiting for you', running: 'Running', failed: 'Failed', interrupted: 'Interrupted', finished: 'Finished', unknown: 'Unknown', idle: 'Idle', unconfirmed: 'Not confirmed', replaced: 'Replaced' } as Record<SubagentChip, string>,
  claim: { done: 'done', partial: 'partly done', blocked: 'blocked' },
  status: { pending: 'not started', working: 'in progress', blocked: 'blocked', done: 'done', skipped: 'skipped' },
  after: (d: string) => ` · ${d} after launch`, took: (d: string) => ` · took ${d}`,
  nowTip: 'What OpenChamber lists for this session now. Its recorded run above is unchanged.',
  notSeen: 'not seen in OpenChamber now',
  again: (label: string) => `${label} again now`,
  /** One reported task: its status word, capitalised, and its title when it has one. */
  taskLine: (status: string, title: string | null) => title ? `${status}: ${title}` : status,
  acceptedMany: (n: number, parts: string, omitted: number) => `${plural(n, 'task', 'tasks')}: ${parts}${omitted ? `, ${omitted} more` : ''}`,
  /** Collapsed-line time words: a proven start, and a last update (the Run fact says "last updated"). */
  started: 'started ', updated: 'updated ',
  from: (parent: string, _parentTitleSuffix?: string) => `from ${parent}`,
  /** Hidden between the title, the chip and the line beneath, so a summary reads as separate parts. */
  separator: ', ',
  workflow: 'Workflow', inWorkflow: (name: string) => `in ${name}`,
  unmatched: ' · not matched to one run', open: 'Open', openSession: (title: string, suffix?: string) => `Open session ${suffix ?? title}`,
  history: 'from session history', ran: 'Run', says: 'Says', task: 'Task', noLink: 'No link to this plan recorded',
  recordedTip: 'Runs recorded for this session and its sub-agents. A finished run is not a finished task.',
  hostTip: 'Sub-agents OpenChamber lists now; no run records were available.', soFar: 'so far', unchecked: 'more not checked',
  loss: 'Some runs weren’t recorded.', activityUnavailable: 'Current activity unavailable.', unavailable: 'Run records unavailable.',
  about: 'About these records', loadMore: 'Load more history', retry: 'Retry history',
  loading: 'Loading…', showMore: (n: number | null) => n === null ? 'Show more' : `Show ${n} more`,
  other: 'Show more', groupLabel: 'Finished and unknown sub-agents',
  subagents: 'Sub-agents', aboutLabel: 'About sub-agent records',
  none: 'Nothing running now', noneSeen: 'None seen running',
  partial: 'Partial', coverage: ' sub-agent coverage',
  lossText: {
    migrated: 'This happened before the update; the date is unknown.', legacy: 'Date unknown.',
    dismiss: 'Dismiss warning', explain: 'Quiets this warning for this store. New recording gaps will warn again.',
    success: 'Warning dismissed.', error: 'Couldn’t dismiss the warning. Try again.',
    conflict: 'A newer recording gap was detected. Review it before dismissing.', recent: 'Recent recording gap.', detected: ' Last detected: ',
  },
  aboutLines: [
    'OpenChamber tracks runs, not task completion.',
    'A sub-agent’s “says done” is its own account; the task’s state is separate.',
    'Running describes sessions, while In progress describes tasks.',
    'Unless marked otherwise, each sub-agent here was requested during this plan or reports a task of it.',
  ],
};
const RU: typeof EN = {
  source: { event: 'Состояние запуска из OpenChamber.', dispatch: 'OpenChamber ещё не подтвердил результат.', history: 'Последний завершённый запуск сессии, не обязательно для этой задачи.', host: 'Что OpenChamber сейчас показывает для этой сессии.' },
  chip: { waiting: 'Ждёт вас', running: 'Выполняется', failed: 'Ошибка', interrupted: 'Прерван', finished: 'Завершён', unknown: 'Неизвестно', idle: 'Бездействует', unconfirmed: 'Не подтверждён', replaced: 'Заменён' },
  claim: { done: 'выполнено', partial: 'частично выполнено', blocked: 'заблокировано' },
  status: { pending: 'ожидает', working: 'в работе', blocked: 'заблокирована', done: 'выполнена', skipped: 'пропущена' },
  after: d => ` · ${d} после отправки`, took: d => ` · длительность ${d}`,
  nowTip: 'Что OpenChamber сейчас показывает для этой сессии. Записанный запуск выше не изменён.',
  notSeen: 'сейчас не виден в OpenChamber',
  again: label => `${label} снова сейчас`,
  taskLine: (status, title) => title ? `${status}: ${title}` : status,
  acceptedMany: (n, parts, omitted) => `Задачи (${formatCount(n, 'ru')}): ${parts}${omitted ? `, ещё ${formatCount(omitted, 'ru')}` : ''}`,
  started: 'начат ', updated: 'обновлён ',
  from: (parent, suffix) => `из ${suffix ? sessionFallback(suffix, 'ru', 'genitive') : `сессии ${parent}`}`,
  separator: ', ',
  workflow: 'Рабочий процесс', inWorkflow: name => `в процессе ${name}`,
  unmatched: ' · не сопоставлено с отдельным запуском', open: 'Открыть',
  openSession: (title, suffix) => suffix ? `Открыть ${sessionFallback(suffix, 'ru', 'accusative')}` : `Открыть сессию ${title}`,
  history: 'из истории сессии', ran: 'Запуск', says: 'Сообщает', task: 'Задача', noLink: 'Связь с этим планом не записана',
  recordedTip: 'Запуски этой сессии и её субагентов. Завершённый запуск не означает выполненную задачу.',
  hostTip: 'Субагенты, которых сейчас показывает OpenChamber; записи запусков недоступны.', soFar: 'на данный момент', unchecked: 'остальные не проверены',
  loss: 'Некоторые запуски не записаны.', activityUnavailable: 'Текущая активность недоступна.', unavailable: 'Записи запусков недоступны.',
  about: 'Об этих записях', loadMore: 'Загрузить ещё историю', retry: 'Повторить загрузку истории',
  loading: 'Загрузка…', showMore: n => n === null ? 'Показать ещё' : `Показать ещё ${n}`,
  other: 'Показать ещё', groupLabel: 'Завершённые субагенты и субагенты с неизвестным результатом',
  subagents: 'Субагенты', aboutLabel: 'О записях субагентов',
  none: 'Сейчас ничего не выполняется', noneSeen: 'Выполняющихся не видно',
  partial: 'Неполный', coverage: ' охват субагентов',
  lossText: {
    migrated: 'Это произошло до обновления; дата неизвестна.', legacy: 'Дата неизвестна.',
    dismiss: 'Скрыть предупреждение', explain: 'Убирает предупреждение для этого хранилища. Новые пробелы в записи снова вызовут предупреждение.',
    success: 'Предупреждение скрыто.', error: 'Не удалось скрыть предупреждение. Попробуйте снова.',
    conflict: 'Обнаружен новый пробел в записи. Просмотрите его перед скрытием.', recent: 'Недавний пробел в записи.', detected: ' Последнее обнаружение: ',
  },
  aboutLines: [
    'OpenChamber показывает запуски, а не выполнение задач.',
    'Слова субагента «выполнено» и состояние задачи показаны отдельно.',
    '«Выполняется» относится к сессиям, «В работе» — к задачам.',
    'Если не указано иное, каждый субагент здесь запрошен во время этого плана или сообщает о его задаче.',
  ],
};
const ZH: typeof EN = {
  source: { event: 'OpenChamber 提供的运行状态。', dispatch: 'OpenChamber 尚未确认结果。', history: '该会话最后一次完成的运行，不一定属于此任务。', host: 'OpenChamber 当前为此会话列出的状态。' },
  chip: { waiting: '等待你处理', running: '运行中', failed: '失败', interrupted: '已中断', finished: '已结束', unknown: '未知', idle: '空闲', unconfirmed: '未确认', replaced: '已取代' },
  claim: { done: '已完成', partial: '部分完成', blocked: '受阻' },
  status: { pending: '未开始', working: '进行中', blocked: '受阻', done: '已完成', skipped: '已跳过' },
  after: d => ` · 派发后 ${d}`, took: d => ` · 耗时 ${d}`,
  nowTip: 'OpenChamber 当前为此会话列出的状态。上方的运行记录不变。',
  notSeen: 'OpenChamber 当前未看到此会话',
  again: label => `${label}（再次，当前）`,
  taskLine: (status, title) => title ? `${status}：${title}` : status,
  acceptedMany: (n, parts, omitted) => `${formatCount(n, 'zh-CN')} 个任务：${parts}${omitted ? `，另有 ${formatCount(omitted, 'zh-CN')} 个` : ''}`,
  started: '开始于 ', updated: '上次更新于 ',
  from: parent => `来自 ${parent}`,
  separator: '，',
  workflow: '工作流', inWorkflow: name => `属于 ${name}`,
  unmatched: ' · 未匹配到单次运行', open: '打开', openSession: (title, suffix) => suffix ? `打开${title}` : `打开会话 ${title}`,
  history: '来自会话历史', ran: '运行', says: '自述', task: '任务', noLink: '未记录与此计划的关联',
  recordedTip: '此会话及其子智能体的运行记录。运行结束不等于任务完成。',
  hostTip: 'OpenChamber 当前列出的子智能体；没有可用的运行记录。', soFar: '截至目前', unchecked: '更多未检查',
  loss: '部分运行未被记录。', activityUnavailable: '当前活动不可用。', unavailable: '运行记录不可用。',
  about: '关于这些记录', loadMore: '加载更多历史', retry: '重试加载历史',
  loading: '加载中…', showMore: n => n === null ? '显示更多' : `再显示 ${n} 条`,
  other: '显示更多', groupLabel: '已结束和结果未知的子智能体',
  subagents: '子智能体', aboutLabel: '关于子智能体记录',
  none: '当前没有运行中的', noneSeen: '未见运行中的',
  partial: '覆盖不完整', coverage: '：子智能体覆盖',
  lossText: {
    migrated: '这发生在更新之前；日期未知。', legacy: '日期未知。',
    dismiss: '忽略警告', explain: '对此进度存储不再显示此警告。新的记录缺口会再次警告。',
    success: '警告已忽略。', error: '无法忽略警告，请重试。',
    conflict: '检测到更新的记录缺口，请先查看再忽略。', recent: '最近的记录缺口。', detected: ' 最后检测于：',
  },
  aboutLines: [
    'OpenChamber 跟踪运行，不代表任务已完成。',
    '子智能体自述的完成情况与任务状态分开显示。',
    '“运行中”描述会话，“进行中”描述任务。',
    '除非另有标注，这里的每个子智能体都是在此计划期间请求启动的，或报告了此计划中的任务。',
  ],
};
const COPY: Record<InterfaceLanguage, typeof EN> = { en: EN, ru: RU, 'zh-CN': ZH };
const iso = (ms: number) => new Date(ms).toISOString();
const languageOf = (env: Env) => resolveLanguage('auto', env.locale);
const mark = () => { const m = el('span', 'ap-obs-mark'); m.setAttribute('aria-hidden', 'true'); return m; };

/**
 * A recorded run counted as finished or unknown, and not shown running or waiting again now: the
 * quiet group's rows, exactly the ones its "N finished · N unknown" summary counts (the service
 * counts by recorded state; a launch that is not confirmed is recorded with an unknown outcome).
 * A child the host lists without a run record is counted in no recorded part, so it is always a card.
 */
export const inSubagentGroup = (e: Pick<SubagentEntry, 'runId' | 'now' | 'ran'>) => !!e.runId && !e.now && (e.ran.kind === 'finished' || e.ran.kind === 'unknown');
/** Card order: what wants the reader first. Differs from the count line's order on purpose. */
const ORDER: Record<SubagentChip, number> = { waiting: 0, failed: 1, running: 2, idle: 3, interrupted: 4, unknown: 5, unconfirmed: 5, replaced: 5, finished: 6 };
/** The shown rows that are cards, by state; within a state the roster's own order holds (stable sort). */
export const subagentCards = <T extends SubagentEntry>(rows: readonly T[]) => rows.filter((e) => !inSubagentGroup(e)).sort((a, b) => ORDER[entryChip(a)] - ORDER[entryChip(b)]);

/** A clock time for the opened card: time of day, with the date when it is not today (local). */
function clock(ms: number, env: Env, language: InterfaceLanguage, prefix = '') {
  const d = new Date(ms), now = new Date(env.now);
  const today = d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
  const options: Intl.DateTimeFormatOptions = today ? { hour: 'numeric', minute: '2-digit' }
    : { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', ...(d.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {}) };
  let text: string;
  try { text = new Intl.DateTimeFormat(language, options).format(d); } catch { text = d.toISOString(); }
  // Not `data-age`: the label ticker rewrites only relative ages, never a clock time.
  const t = el('time', '', `${prefix}${text}`);
  t.dateTime = iso(ms);
  t.title = absoluteTime(iso(ms), language);
  return t;
}

/** The chip: its mark shape and word (colour only reinforces it), after a hidden separator. */
/**
 * The card line's spoken commas ("Title, Chip, meta"). They end the inline text of the title and of
 * the chip word: a separator of its own between grid or flex items would be read with a space before
 * it, because the browser pads block-level parts of an accessible name.
 */
const spokenComma = (language: InterfaceLanguage) => el('span', 'ap-sub-sr-comma', COPY[language].separator);

function chipNode(chip: SubagentChip, language: InterfaceLanguage, comma: boolean) {
  const c = COPY[language];
  const n = el('span', 'ap-sub-chip');
  n.dataset.state = chip;
  const word = el('span', 'ap-sub-chip-word', c.chip[chip]);
  if (comma) word.append(spokenComma(language));
  n.append(mark(), word);
  return n;
}

/**
 * The line beneath the title: "from {parent}", the agent type, one relative host time worded by its
 * source, then "not seen in OpenChamber now". Each item wraps whole; its separator trails it, so a
 * wrapped line never starts with one. No time for the host's current word (running or waiting again)
 * or a host-only row: no host time is known for that state.
 */
function metaNode(e: SubagentEntry, env: Env, language: InterfaceLanguage, workflow: string | null) {
  const c = COPY[language], r = e.ran;
  const items: (Node | string)[] = [];
  if (e.parentTitle) items.push(el('span', 'ap-sub-from', c.from(e.parentTitle, e.parentTitleSuffix)));
  if (e.agent) items.push(e.agent);
  if (workflow) items.push(el('bdi', '', c.inWorkflow(workflow)));
  if (!e.now && r.time) {
    const word = r.time.kind === 'start' ? c.started : r.time.kind === 'update' ? c.updated : r.time.kind === 'request' ? r.time.prefix : '';
    items.push(age(iso(r.time.at), env, word));
  }
  if (r.notSeen) {
    const note = testid(el('span', 'ap-obs-last', c.notSeen), 'subagent-not-seen');
    note.setAttribute('role', 'note');
    note.setAttribute('aria-label', c.notSeen);
    items.push(note);
  }
  if (!items.length) return null;
  const meta = el('span', 'ap-sub-card-meta');
  items.forEach((node, i) => {
    const item = el('span', 'ap-sub-meta-item');
    item.append(node);
    if (i < items.length - 1) item.append(el('span', 'ap-sub-sep', ' ·'));
    meta.append(item);
    if (i < items.length - 1) meta.append(' ');
  });
  return meta;
}

/** Run: the host's run words, any session-history note, the clock time and a justified duration. */
function runFact(e: SubagentEntry, env: Env, language: InterfaceLanguage) {
  const c = COPY[language], r = e.ran;
  const box = el('span', 'ap-ran');
  const n = el('span', 'ap-obs');
  n.dataset.state = STATE[r.kind];
  n.title = c.source[r.source];
  n.append(el('span', 'ap-obs-label', r.label));
  if (e.historical) n.append(` · ${c.history}`);
  if (r.time) n.append(' · ', clock(r.time.at, env, language, r.time.prefix));
  if (r.duration) {
    const d = elapsedText(r.duration.ms, language);
    if (d) n.append(el('span', 'ap-obs-last', r.duration.fromDispatch ? c.after(d) : c.took(d)));
  }
  box.append(n);
  // The host's current word for a child whose latest recorded run already ended, on its own line.
  if (e.now) {
    const now = el('span', 'ap-obs ap-obs-now');
    now.dataset.state = e.now.kind;
    now.title = c.nowTip;
    now.append(el('span', 'ap-obs-label', c.again(e.now.label)));
    box.append(el('br'), now);
  }
  return box;
}

/** Says: the outcome word, the quoted handoff and its clock time, with the unmatched qualifier. */
function saysFact(claim: NonNullable<SubagentEntry['claimed']>, env: Env, language: InterfaceLanguage) {
  const c = COPY[language];
  const n = el('span', 'ap-claim');
  n.dataset.outcome = claim.outcome;
  n.append(`${c.claim[claim.outcome]} `, el('q', 'ap-claim-text', claim.summary), ' · ', clock(claim.reportedAt, env, language));
  if (claim.association === 'session-only') n.append(el('span', 'ap-obs-last', c.unmatched));
  return n;
}

/** Task: "{Status}: {title}" for one task (the status alone without a title), else the summary. */
function taskText(a: NonNullable<SubagentEntry['accepted']>, language: InterfaceLanguage) {
  const c = COPY[language];
  const word = (s: string) => c.status[s as keyof typeof c.status];
  if (a.tasks.length === 1 && !a.omitted) {
    const t = a.tasks[0], status = word(t.status);
    return c.taskLine(status.charAt(0).toLocaleUpperCase(language) + status.slice(1), t.title);
  }
  const by = new Map<string, number>();
  for (const t of a.tasks) by.set(t.status, (by.get(t.status) ?? 0) + 1);
  const parts = [...by].map(([s, n]) => `${n} ${word(s)}`).join(', ');
  return c.acceptedMany(a.tasks.length + a.omitted, parts, a.omitted);
}

/** The accessible name of a way into one sub-agent's session. */
export const openSessionName = (e: Pick<SubagentEntry, 'title' | 'titleSuffix'>, locale: string) => COPY[resolveLanguage('auto', locale)].openSession(e.title, e.titleSuffix);
export const inWorkflow = (name: string, locale: string) => COPY[resolveLanguage('auto', locale)].inWorkflow(name);
function openButton(e: SubagentEntry, env: Env) {
  const c = COPY[languageOf(env)];
  if (!env.openSession || !e.openable || !e.sessionId) return null;
  const b = testid(el('button', 'ap-sub-open', c.open), `open-observed-${e.sessionId}`);
  b.type = 'button';
  b.setAttribute('aria-label', openSessionName(e, env.locale));
  const open = env.openSession, id = e.sessionId;
  b.addEventListener('click', () => open(id));
  return b;
}

/**
 * One sub-agent: a native disclosure whose summary is the title, the chip and the line beneath, and
 * whose body lists Run, Says and Task, the no-link line where it applies, then a verified Open.
 * The nesting level stays exposed (`aria-level`); lineage is the visible "from {parent}".
 */
/** `factsComplete`: the plan's task facts are read in full for its current revision. Without them a
 * missing Task fact proves nothing, so the no-link line waits. */
function card(e: SubagentEntry, v: SubagentsView) {
  const { env } = v, factsComplete = v.facts?.kind === 'complete', workflow = e.sessionId ? v.workflow?.nameOf(e.sessionId) ?? null : null;
  const language = languageOf(env), c = COPY[language];
  const chip = entryChip(e);
  const li = testid(el('li', 'ap-sub-card'), `subagent-row-${e.key}`);
  li.dataset.role = 'child';
  li.dataset.depth = String(e.depth);
  if (e.runId) li.dataset.run = e.runId;
  if (e.sessionId) li.dataset.session = e.sessionId;
  li.dataset.ran = e.ran.kind;
  if (e.now) li.dataset.now = e.now.kind;
  li.dataset.chip = chip;
  li.setAttribute('aria-level', String(e.depth));
  const d = testid(el('details', 'ap-sub-card-x'), `subagent-toggle-${e.key}`);
  const summary = el('summary', 'ap-sub-card-line');
  const meta = metaNode(e, env, language, workflow);
  const title = el('span', 'ap-sub-card-title', e.title);
  title.append(spokenComma(language));
  summary.append(icon('chevron-down'), title, chipNode(chip, language, !!meta));
  if (meta) summary.append(meta);
  if (e.running) summary.append(latestRowLine(e.running, env));
  d.append(summary);
  const body = el('div', 'ap-sub-card-body');
  const facts = el('dl', 'ap-sub-facts');
  const add = (term: string, value: Node, hook: string) => { const f = el('div'); f.dataset.fact = hook; f.append(el('dt', '', term)); const dd = el('dd'); dd.append(value); f.append(dd); facts.append(f); };
  add(c.ran, runFact(e, env, language), 'ran');
  if (e.running) facts.append(latestFact(e.running, env));
  if (e.claimed) add(c.says, saysFact(e.claimed, env, language), 'claimed');
  if (e.accepted) add(c.task, el('span', 'ap-obs-assign', taskText(e.accepted, language)), 'accepted');
  if (workflow) {
    const link = testid(el('button', 'ap-link', workflow), 'subagent-workflow');
    link.type = 'button';
    link.addEventListener('click', v.workflow!.show);
    add(c.workflow, link, 'workflow');
  }
  body.append(facts);
  // Unless marked otherwise each row was requested during this plan or reports a task of it (ⓘ).
  // Session history says so in Run; a reported task is itself the recorded link.
  if (factsComplete && !e.tasksElsewhere && !e.duringPlan && !e.historical && !e.accepted) body.append(testid(el('p', 'ap-sub-nolink', c.noLink), 'subagent-no-link'));
  const open = openButton(e, env);
  if (open) { const actions = el('div', 'ap-sub-card-actions'); actions.append(open); body.append(actions); }
  d.append(body);
  li.append(d);
  return li;
}

const NOTE: Record<InterfaceLanguage, Record<RosterNote['kind'], string>> = { en: {
  'runs-unavailable': 'Run records aren’t available from this progress service, so only sub-agents OpenChamber lists now are shown.',
  'runs-error': 'Run records couldn’t be read just now; they’ll be read again on the next refresh.',
  'capture-off': 'Capture is off: new runs aren’t recorded. Earlier records stay readable.',
  'capture-loss': 'Some run information wasn’t recorded.',
  'history-loading': 'Loading older sub-agent history…',
  'history-partial': 'Older history was only partly loaded; counts may be low.',
  'history-failed': 'Older history couldn’t be loaded.',
  'history-request-failed': 'Older history couldn’t be requested.',
  'history-off': 'Older history isn’t loaded while capture is off.',
  'history-unavailable': 'Older history can’t be loaded until the companion is running.',
  'traversal-limit': 'There are more nested sub-agents than are counted here.',
  'host-gaps': 'Some sessions couldn’t be verified as sub-agents of this session, so they’re left out.',
  'host-truncated': 'OpenChamber lists more sub-agents than this view checks (128 rows, 2,000 sessions, 32 levels), so some current activity — including a child waiting on you — may not be shown or counted. Recorded runs are unaffected.',
  'host-activity-unavailable': 'OpenChamber’s session list is reloading or incomplete, so current activity (waiting, running again, idle now) isn’t shown; recorded runs are unchanged.',
}, ru: {
  'runs-unavailable': 'Этот сервис прогресса не предоставляет записи запусков, поэтому показаны только субагенты, которых OpenChamber видит сейчас.',
  'runs-error': 'Не удалось прочитать записи запусков; следующая попытка — при обновлении.',
  'capture-off': 'Запись отключена: новые запуски не сохраняются. Прежние записи доступны.',
  'capture-loss': 'Некоторые сведения о запусках не записаны.',
  'history-loading': 'Загрузка прошлой истории субагентов…',
  'history-partial': 'Прошлая история загружена частично; числа могут быть занижены.',
  'history-failed': 'Не удалось загрузить прошлую историю.',
  'history-request-failed': 'Не удалось запросить прошлую историю.',
  'history-off': 'Прошлая история не загружается, пока запись отключена.',
  'history-unavailable': 'Прошлую историю нельзя загрузить, пока companion не работает.',
  'traversal-limit': 'Вложенных субагентов больше, чем учтено здесь.',
  'host-gaps': 'Родство некоторых сессий с этой сессией не удалось проверить, поэтому они исключены.',
  'host-truncated': 'OpenChamber показывает больше субагентов, чем проверяет это представление (128 строк, 2 000 сессий, 32 уровня). Часть текущей активности — включая ожидание вашего ответа — может быть не показана и не учтена. Записи запусков не изменены.',
  'host-activity-unavailable': 'Список сессий OpenChamber перезагружается или неполон, поэтому текущая активность (ожидание, повторное выполнение, бездействие) не показана; записи запусков не изменены.',
}, 'zh-CN': {
  'runs-unavailable': '此进度服务不提供运行记录，因此只显示 OpenChamber 当前列出的子智能体。',
  'runs-error': '暂时无法读取运行记录；下次刷新时会再次读取。',
  'capture-off': '采集已关闭：不会记录新的运行。先前的记录仍可查看。',
  'capture-loss': '部分运行信息未被记录。',
  'history-loading': '正在加载更早的子智能体历史…',
  'history-partial': '较早的历史仅部分加载；计数可能偏低。',
  'history-failed': '无法加载较早的历史。',
  'history-request-failed': '无法请求较早的历史。',
  'history-off': '采集关闭时不会加载较早的历史。',
  'history-unavailable': 'companion 运行前无法加载较早的历史。',
  'traversal-limit': '此处的嵌套子智能体数量多于已统计的数量。',
  'host-gaps': '部分会话无法验证为此会话的子智能体，因此未包含在内。',
  'host-truncated': 'OpenChamber 列出的子智能体多于此视图检查的范围（128 行、2,000 个会话、32 层），因此部分当前活动——包括等待你处理的子会话——可能未显示或未计入。运行记录不受影响。',
  'host-activity-unavailable': 'OpenChamber 的会话列表正在重新加载或不完整，因此未显示当前活动（等待、再次运行、当前空闲）；运行记录不变。',
} };

/** Only action-changing states keep their own line; qualifications use the surface-wide note. */
export const separateNote = (n: RosterNote) => n.kind === 'runs-error' || n.kind === 'capture-off';

/** Finished and unknown records are history, not what matters now: they sit on the quiet group's summary. */
const LATER: ReadonlySet<SummaryPart['kind']> = new Set(['finished', 'unknown']);

/**
 * One count line. `subagent-count` leads the section with what matters now (waiting, running,
 * failed, interrupted); `subagent-count-more` is the quiet group's summary with the rest. With
 * nothing current to lead with, the lead says so plainly, never "0+".
 */
function summaryNode(r: Roster, parts: SummaryPart[], language: InterfaceLanguage, later = false, tag: 'p' | 'span' = 'p') {
  const c = COPY[language];
  const p = testid(el(tag, later ? 'ap-sub-summary ap-sub-later' : 'ap-sub-summary'), later ? 'subagent-count-more' : 'subagent-count');
  p.title = r.recorded ? c.recordedTip : c.hostTip;
  const add = (kind: string, text: string) => {
    const part = el('span', 'ap-sub-part');
    part.dataset.kind = kind;
    const mark = el('span', 'ap-obs-mark');
    mark.setAttribute('aria-hidden', 'true');
    part.append(mark, text);
    p.append(part);
  };
  // The model supplies whole translated count strings, including any lower-bound mark.
  for (const s of parts) add(s.kind, s.text);
  if (!parts.length) add('none', r.livePartial ? c.noneSeen : c.none);
  return p;
}

/**
 * The earlier list's pager: its label, or null when there is nothing more to show or read. A held
 * continuation cursor always keeps it: the estimated remainder can be wrong (a host-only row may
 * stand in for an unloaded record), and only reading the next page settles it.
 */
export function earlierPager(r: Pick<Roster, 'earlier' | 'earlierTotal' | 'canPage'>, runs: Pick<RunsPanel, 'paging' | 'continuation'> | null, visible: number, step: number, language: InterfaceLanguage = 'en'): string | null {
  const c = COPY[language];
  const loaded = r.earlier.length;
  const left = r.earlierTotal - Math.min(visible, loaded);
  if (!runs || !((visible < loaded || r.canPage) && left > 0) && !runs.continuation) return null;
  return runs.paging ? c.loading : c.showMore(left > 0 ? Math.min(step, left) : null);
}

/**
 * The quiet group: recorded runs counted as finished or unknown, as divided rows in one container,
 * behind a summary that states those counts (`subagent-count-more`), or the existing "Show more"
 * when there is none to state. The existing pager is its last control. It exists whenever it has
 * rows or a pager, so every record stays reachable; a failed or interrupted run the pager brings in
 * is a card in its state's place, not a row here.
 */
function groupNode(r: Roster, v: SubagentsView, rows: SubagentEntry[], later: SummaryPart[] = []) {
  const language = languageOf(v.env), c = COPY[language];
  const step = EARLIER_STEP[v.surface];
  const visible = Math.max(step, v.runs?.shown ?? 0);
  const runs = v.runs;
  const label = earlierPager(r, runs, visible, step, language);
  if (!rows.length && !label) return null;
  const more = testid(el('details', 'ap-sub-group'), 'observed-more');
  const summary = el('summary', 'ap-sub-group-line');
  summary.append(icon('chevron-down'), later.length ? summaryNode(r, later, language, true, 'span') : el('span', 'ap-sub-group-other', c.other));
  more.append(summary);
  if (rows.length) {
    const list = el('ul', 'ap-sub-quiet');
    list.setAttribute('aria-label', c.groupLabel);
    for (const e of rows) list.append(card(e, v));
    more.append(list);
  }
  if (runs && label) {
    const b = testid(el('button', 'ap-link ap-sub-page', label), 'subagent-more');
    b.type = 'button';
    // Not `disabled`: a disabled button drops keyboard focus mid-read. The controller ignores repeats.
    if (runs.paging) b.setAttribute('aria-disabled', 'true');
    const loaded = r.earlier.length;
    b.addEventListener('click', () => { if (!runs.paging) runs.showMore(Math.min(visible, loaded), loaded, step); });
    more.append(b);
  }
  return more;
}

/** Failed reads and recording off stay separate from the dismissible count note. */
function noteItem(n: RosterNote, tone: WarningTone, runs: RunsPanel | null, language: InterfaceLanguage, retryFeedback?: FooterRetry) {
  const c = COPY[language];
  const li = el('li');
  const reason = warningLine(NOTE[language][n.kind], tone, 'span');
  li.append(reason);
  if (n.kind === 'runs-error' && runs) {
    if (runs.read) li.append(el('time', '', absoluteTime(new Date(runs.read.readAt).toISOString(), language)));
    const retry = testid(el('button', 'ap-link', c.retry), 'subagent-retry-read');
    retry.type = 'button'; li.append(retry);
    if (retryFeedback) retryFeedback(retry, reason, async () => (await runs.retryRead?.()) ?? null);
    else {
      retry.addEventListener('click', () => { void runs.retryRead?.(); });
      recovers(retry, partRecovery);
    }
  }
  return li;
}

/** Non-dismissible action-changing lines on every surface. */
function coverageNode(notes: RosterNote[], runs: RunsPanel | null, language: InterfaceLanguage, retryFeedback?: FooterRetry) {
  if (!notes.length) return null;
  const list = testid(el('ul', 'ap-sub-notes ap-warn-list'), 'subagent-coverage');
  list.dataset.notes = notes.map((n) => n.kind).join(' ');
  for (const n of notes) list.append(noteItem(n, visibleTone(n), runs, language, retryFeedback));
  return list;
}

const visibleTone = (n: RosterNote): WarningTone => n.kind === 'capture-off' ? 'info' : 'warning';
/**
 * What every sub-agent presentation draws from one roster: the lead count line, the cards, the quiet
 * group with its counts and pager, and the separate failed-read lines. The shown rows are exactly the
 * roster's featured rows plus the earlier rows the pager has revealed so far, regrouped by state.
 */
function rosterParts(v: SubagentsView, retryFeedback?: FooterRetry) {
  const language = languageOf(v.env);
  const r = rosterFor(v, language);
  if (!r) return null;
  const visible = Math.max(EARLIER_STEP[v.surface], v.runs?.shown ?? 0);
  const shown = [...r.featured, ...r.earlier.slice(0, visible)];
  // Lead with what matters now; finished and unknown counts sit on the group's summary (kept in the
  // lead only when there is no group to hold them, so no count is ever dropped). The lead line is
  // always there: with no current part, even with no count at all (idle task-linked rows only), it says so.
  let lead = r.summary.filter((s) => !LATER.has(s.kind)), later = r.summary.filter((s) => LATER.has(s.kind));
  const records = groupNode(r, v, shown.filter(inSubagentGroup), later);
  if (!records) { lead = r.summary; later = []; }
  const cards = subagentCards(shown);
  let list: HTMLElement | null = null;
  if (cards.length) {
    // Named by its section (the board line) or its sheet region (the rail); no second label.
    list = el('ul', 'ap-sub-cards');
    for (const e of cards) list.append(card(e, v));
  }
  // The shell already shows recording-off once for the whole surface.
  const notes = coverageNode(r.notes.filter(n => separateNote(n) && n.kind !== 'capture-off'), v.runs, language, retryFeedback);
  return { r, language, lead, records, list, notes, sessions: new Set(shown.flatMap(e => e.sessionId ?? [])) };
}

/** The section's machine-readable facts, on whichever node carries `subagent-activity`. */
function markSection(node: HTMLElement, r: Roster, v: SubagentsView) {
  node.dataset.state = r.recorded ? 'ready' : 'host-only';
  if (v.runs?.read) node.dataset.revision = String(v.runs.read.revision);
  node.dataset.complete = String(r.recorded && !r.soFar && !r.summary.some(s => s.partial) && !r.notes.some((n) => n.kind !== 'capture-off' && n.kind !== 'history-off'));
  // Rail and board: plan and selected session. A focused coverage control that a repaint removes
  // hands focus on only within the same scope (app.ts, coverage fallback).
  node.dataset.scope = JSON.stringify([v.plan!.sourceId, v.plan!.id, v.currentSession]);
}

/** The parts the rail footer entry can state, with the noun on the first. */
const ENTRY_KINDS: SummaryPart['kind'][] = ['waiting', 'running', 'failed', 'interrupted'];
type EntryWords = Record<'waiting' | 'running' | 'failed' | 'interrupted', (n: string, form: Intl.LDMLPluralRule) => string>;
const ru = (form: Intl.LDMLPluralRule) => form === 'one' ? 'субагент' : form === 'few' ? 'субагента' : 'субагентов';
const ENTRY: Record<InterfaceLanguage, EntryWords> = {
  en: {
    waiting: (n, f) => `${n} ${f === 'one' ? 'sub-agent' : 'sub-agents'} waiting`,
    running: (n, f) => `${n} ${f === 'one' ? 'sub-agent' : 'sub-agents'} running`,
    failed: (n, f) => `${n} ${f === 'one' ? 'sub-agent' : 'sub-agents'} failed`,
    interrupted: (n, f) => `${n} ${f === 'one' ? 'sub-agent' : 'sub-agents'} interrupted`,
  },
  ru: {
    waiting: (n, f) => `${n} ${ru(f)} ${f === 'one' ? 'ожидает' : 'ожидают'}`,
    running: (n, f) => `${n} ${ru(f)} ${f === 'one' ? 'выполняется' : 'выполняются'}`,
    failed: (n, f) => `${n} ${ru(f)} с ошибкой`,
    interrupted: (n, f) => `${n} ${ru(f)} ${f === 'one' ? 'прерван' : 'прерваны'}`,
  },
  'zh-CN': {
    waiting: n => `${n} 个子智能体等待中`,
    running: n => `${n} 个子智能体运行中`,
    failed: n => `${n} 个子智能体失败`,
    interrupted: n => `${n} 个子智能体已中断`,
  },
};
const ENTRY_NAME: Record<InterfaceLanguage, string> = { en: 'Sub-agents: ', ru: 'Субагенты: ', 'zh-CN': '子智能体：' };
const ENTRY_SEPARATOR: Record<InterfaceLanguage, string> = { en: ', ', ru: ', ', 'zh-CN': '，' };
const WAITING: Record<InterfaceLanguage, (n: string, form: Intl.LDMLPluralRule) => string> = {
  en: n => `${n} waiting`, ru: (n, f) => `${n} ${f === 'one' ? 'ожидает' : 'ожидают'}`, 'zh-CN': n => `${n} 个等待中`,
};
/** A lower bound ("2+") takes the plural that counts many, never the singular. */
const formOf = (s: SummaryPart, language: InterfaceLanguage): Intl.LDMLPluralRule => s.partial ? 'many' : new Intl.PluralRules(language).select(s.count);
/**
 * What a closed entry or line says of the counts. Needs you counts and lists the sub-agents that wait, so beside another
 * count they are left to it, to the open sheet's count line and to their own cards; alone they are said, without a call.
 */
function calmParts(parts: SummaryPart[], language: InterfaceLanguage): SummaryPart[] {
  const rest = parts.filter(s => s.kind !== 'waiting');
  return rest.length ? rest : parts.map(s => ({ ...s, text: WAITING[language](subagentQuantity(s.count, s.partial, language), formOf(s, language)) }));
}
/**
 * The rail footer entry's words: the lead line made self-describing with the noun on its first part
 * ("1 sub-agent running · 2 failed"), with plural forms and plus marks; with no current part but
 * records to open, "Nothing running now", or "None seen running" when the running count could be low.
 */
export function subagentEntryText(summary: SummaryPart[], livePartial: boolean, language: InterfaceLanguage): { kind: string; text: string }[] {
  const c = COPY[language];
  const parts = calmParts(summary.filter(s => ENTRY_KINDS.includes(s.kind)), language);
  if (!parts.length) return [{ kind: 'none', text: livePartial ? c.noneSeen : c.none }];
  return parts.map((s, i) => {
    if (i) return { kind: s.kind, text: s.text };
    const number = subagentQuantity(s.count, s.partial, language);
    return { kind: s.kind, text: ENTRY[language][s.kind as keyof EntryWords](number, formOf(s, language)) };
  });
}

export const SUBAGENT_SHEET = 'subagents';
const SHEET_CLOSE: Record<InterfaceLanguage, string> = { en: 'Close', ru: 'Закрыть', 'zh-CN': '关闭' };
/**
 * The rail footer's sub-agent part, or null exactly when the section would be absent. The entry
 * states the current counts; it opens the same cards, quiet group and pager in a painted sheet. A
 * failed run read and its Retry stay at the bar, outside the sheet.
 */
export function railSubagents(v: SubagentsView, overlay: OverlayOwner, retryFeedback?: FooterRetry): { id: string; group: HTMLElement; alerts: HTMLElement[]; sessions: ReadonlySet<string> } | null {
  const parts = rosterParts(v, retryFeedback);
  if (!parts) return null;
  const { r, language, lead, records, list, notes } = parts, c = COPY[language];
  const group = testid(el('div', 'ap-footer-part ap-census-part'), 'subagent-activity');
  markSection(group, r, v);
  const entry = testid(el('button', 'ap-footer-entry ap-sub-entry'), 'subagent-entry');
  entry.type = 'button';
  entry.title = c.subagents;
  const words = subagentEntryText(r.summary, r.livePartial, language);
  // The first counted part already names sub-agents ("1 sub-agent running"); the nothing-running
  // words do not, so they get the noun. Separators keep the parts apart where a reader joins text.
  if (words[0].kind === 'none') entry.append(el('span', 'ap-sr', ENTRY_NAME[language]));
  // A focus handoff notice names the entry briefly, not its counts.
  entry.dataset.handoffName = ENTRY_NAME[language].replace(/[:：]\s*$/, '');
  for (const [i, w] of words.entries()) {
    if (i) entry.append(el('span', 'ap-sr', ENTRY_SEPARATOR[language]));
    const part = el('span', 'ap-sub-part');
    part.dataset.kind = w.kind;
    const mark = el('span', 'ap-obs-mark');
    mark.setAttribute('aria-hidden', 'true');
    part.append(mark, w.text);
    entry.append(part);
  }
  bindOverlayEntry(overlay, entry, { id: SUBAGENT_SHEET, kind: 'sheet' });
  group.append(entry);
  const alerts: HTMLElement[] = [];
  if (notes) { const box = el('div', 'ap-footer-alert'); box.append(notes); alerts.push(box); }
  if (overlay.isOpen(SUBAGENT_SHEET)) {
    const head = el('div', 'ap-census-head');
    head.append(summaryNode(r, lead, language), info('subagent-records', c.aboutLabel, c.aboutLines));
    const body: Node[] = [head];
    if (list) body.push(list);
    if (records) body.push(records);
    const sheet = sheetPanel(overlay, {
      id: SUBAGENT_SHEET, title: c.subagents, closeLabel: SHEET_CLOSE[language], body, level: 2,
      testIds: { root: 'subagent-sheet', heading: 'subagent-heading', close: 'subagent-sheet-close', body: 'subagent-sheet-body' },
      className: 'ap-footer-sheet ap-census',
    });
    if (sheet) group.append(sheet);
  }
  return { id: SUBAGENT_SHEET, group, alerts, sessions: parts.sessions };
}

/**
 * The board's one sub-agent line under the plan: the heading word and the lead counts on one line
 * that expands in place to the same cards, quiet group and pager. Its open state is the frame's
 * ordinary disclosure memory (never stored). A failed run read and its Retry stay outside it.
 */
export function subagentLine(v: SubagentsView): HTMLElement | null {
  const parts = rosterParts(v);
  if (!parts) return null;
  const { r, language, lead, records, list, notes } = parts, c = COPY[language];
  const section = testid(el('section', 'ap-section ap-census ap-census-calm ap-sub-line-section'), 'subagent-activity');
  markSection(section, r, v);
  section.setAttribute('aria-label', c.subagents);
  const line = testid(el('details', 'ap-sub-line'), 'subagent-line');
  const summary = el('summary', 'ap-sub-line-summary');
  summary.append(el('span', 'ap-h ap-sub-line-title', c.subagents), summaryNode(r, calmParts(lead, language), language, false, 'span'));
  line.append(summary);
  const body = el('div', 'ap-sub-line-body');
  const about = el('div', 'ap-sub-line-about');
  about.append(info('subagent-records', c.aboutLabel, c.aboutLines));
  body.append(about);
  if (list) body.append(list);
  if (records) body.append(records);
  line.append(body);
  section.append(line);
  if (notes) section.append(notes);
  return section;
}
