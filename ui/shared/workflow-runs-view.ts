// OpenChamber's workflow runs of the session on screen: the rail footer's entry and sheet, and the board's one line
// (docs/ui/workflow-runs.md). Names and phases are written by agents: literal text only.
import { age, el, testid, type Env } from './components.ts';
import { formatCount } from './format.ts';
import type { OpenResult, WorkflowRun } from './host-reads.ts';
import { resolveLanguage, type InterfaceLanguage } from './i18n.ts';
import { FOOTER_CLOSE, type FooterPart } from './inbox-view.ts';
import { bindOverlayEntry, sheetPanel, type OverlayOwner } from './overlay.ts';
import { icon } from './primitives.ts';
import { info } from './reading-ui.ts';
import { subagentQuantity } from './subagents.ts';
import { arrangeRuns, missingRuns, phaseOf, waitsForUser, type RunState, type WorkflowRunsPanel } from './workflow-runs.ts';

type Forms = (n: number) => Intl.LDMLPluralRule;
const EN = {
  title: 'Workflows',
  state: { 'awaiting-approval': 'Needs your approval', waiting: 'Needs your answer', running: 'Running', completed: 'Completed', failed: 'Failed', stopped: 'Stopped', declined: 'Declined' } as Record<RunState, string>,
  /** The entry names what it counts; the board's line stands beside the heading and does not. */
  waiting: (n: string, one: boolean) => `${n} ${one ? 'workflow' : 'workflows'} waiting`,
  running: (n: string, one: boolean) => `${n} ${one ? 'workflow' : 'workflows'} running`,
  last: { completed: 'Workflow completed', failed: 'Workflow failed', stopped: 'Workflow stopped', declined: 'Workflow declined' } as Partial<Record<RunState, string>>,
  shortWaiting: (n: string) => `${n} waiting`, shortRunning: (n: string) => `${n} running`,
  from: 'As shown by OpenChamber', about: 'About workflow runs',
  aboutLines: ['A run can stay on Running after a restart although nothing works on it. Open it to check.', 'A completed run does not complete a task.'],
  unnamed: 'Unnamed workflow',
  attempt: (n: string) => `Attempt ${n}`,
  phase: (name: string, number: string | null, of: string) => number ? `Phase ${number} of ${of}: ${name}` : `Phase: ${name}`,
  agents: (n: number, _forms: Forms) => `${n} ${n === 1 ? 'agent' : 'agents'}`,
  showAgents: 'show in Sub-agents',
  asked: 'asked ', started: 'started ', resumed: 'resumed ', ended: 'ended ',
  open: 'Open', openRun: (name: string) => `Open ${name} in Workflows`, opening: 'Opening…', openSession: 'Open session',
  earlier: (n: number, _forms: Forms) => `${n} earlier ${n === 1 ? 'run' : 'runs'}`,
  counted: (shown: string, total: string) => `Showing ${shown} of ${total} runs.`, unknown: 'Some runs may be missing.', outdated: 'This list may be out of date.',
  refused: { refused: 'Not opened. It may belong to another project.', 'no-chat': 'Open a chat first.', unsupported: 'The Workflows panel can’t open here.', missing: 'OpenChamber no longer has this run.' } as Partial<Record<OpenResult, string>>,
  failed: 'Couldn’t open this run.',
  separator: ', ',
};
const RU: typeof EN = {
  title: 'Рабочие процессы',
  state: { 'awaiting-approval': 'Нужно ваше разрешение', waiting: 'Нужен ваш ответ', running: 'Выполняется', completed: 'Завершён', failed: 'Ошибка', stopped: 'Остановлен', declined: 'Отклонён' },
  waiting: (n, one) => one ? `${n} рабочий процесс ожидает` : `Рабочие процессы ожидают: ${n}`,
  running: (n, one) => one ? `${n} рабочий процесс выполняется` : `Рабочие процессы выполняются: ${n}`,
  last: { completed: 'Рабочий процесс завершён', failed: 'Ошибка рабочего процесса', stopped: 'Рабочий процесс остановлен', declined: 'Рабочий процесс отклонён' },
  shortWaiting: n => `ожидают: ${n}`, shortRunning: n => `выполняются: ${n}`,
  from: 'По данным OpenChamber', about: 'О рабочих процессах',
  aboutLines: ['После перезапуска состояние «Выполняется» может остаться, хотя работа не идёт. Откройте запуск, чтобы проверить.', 'Завершённый запуск не завершает задачу.'],
  unnamed: 'Рабочий процесс без имени',
  attempt: n => `Попытка ${n}`,
  phase: (name, number, of) => number ? `Этап ${number} из ${of}: ${name}` : `Этап: ${name}`,
  agents: (n, forms) => { const form = forms(n); return `${n} ${form === 'one' ? 'агент' : form === 'few' ? 'агента' : 'агентов'}`; },
  showAgents: 'показать в субагентах',
  asked: 'предложен ', started: 'начат ', resumed: 'возобновлён ', ended: 'закончился ',
  open: 'Открыть', openRun: name => `Открыть ${name} в рабочих процессах`, opening: 'Открываем…', openSession: 'Открыть сессию',
  earlier: (n, forms) => { const form = forms(n); return form === 'one' ? `${n} прошлый запуск` : `${n} ${form === 'few' ? 'прошлых запуска' : 'прошлых запусков'}`; },
  counted: (shown, total) => `Показано запусков: ${shown} из ${total}.`, unknown: 'Некоторых запусков может не хватать.', outdated: 'Список мог устареть.',
  refused: { refused: 'Не открыто. Возможно, запуск относится к другому проекту.', 'no-chat': 'Сначала откройте чат.', unsupported: 'Панель рабочих процессов здесь не открывается.', missing: 'В OpenChamber больше нет этого запуска.' },
  failed: 'Не удалось открыть этот запуск.',
  separator: ', ',
};
const ZH: typeof EN = {
  title: '工作流',
  state: { 'awaiting-approval': '等待你确认', waiting: '等你回答', running: '运行中', completed: '已完成', failed: '失败', stopped: '已停止', declined: '已拒绝' },
  waiting: n => `${n} 个工作流等待中`, running: n => `${n} 个工作流运行中`,
  last: { completed: '工作流已完成', failed: '工作流失败', stopped: '工作流已停止', declined: '工作流已拒绝' },
  shortWaiting: n => `${n} 个等待中`, shortRunning: n => `${n} 个运行中`,
  from: '以 OpenChamber 显示为准', about: '关于工作流运行',
  aboutLines: ['重启后，即使没有任何工作在进行，状态也可能一直显示“运行中”。打开运行即可查看。', '运行完成不代表任务完成。'],
  unnamed: '未命名工作流',
  attempt: n => `第 ${n} 次尝试`,
  phase: (name, number, of) => number ? `阶段 ${number}/${of}：${name}` : `阶段：${name}`,
  agents: n => `${n} 个智能体`,
  showAgents: '在子智能体中查看',
  asked: '提出于 ', started: '开始于 ', resumed: '继续于 ', ended: '结束于 ',
  open: '打开', openRun: name => `在工作流中打开 ${name}`, opening: '正在打开…', openSession: '打开会话',
  earlier: n => `更早的 ${n} 次运行`,
  counted: (shown, total) => `显示 ${total} 次运行中的 ${shown} 次。`, unknown: '可能缺少部分运行。', outdated: '此列表可能已过时。',
  refused: { refused: '未打开。此运行可能属于其他项目。', 'no-chat': '请先打开一个对话。', unsupported: '无法在此处打开工作流面板。', missing: 'OpenChamber 中已没有此运行。' },
  failed: '无法打开此运行。',
  separator: '，',
};
const COPY: Record<InterfaceLanguage, typeof EN> = { en: EN, ru: RU, 'zh-CN': ZH };
/** Shapes and colours of the sub-agent chips; a declined run is as quiet as an unused one. */
const LOOK: Record<RunState, string> = { 'awaiting-approval': 'waiting', waiting: 'waiting', running: 'running', completed: 'finished', failed: 'failed', stopped: 'interrupted', declined: 'idle' };

export interface WorkflowRunsOptions {
  /** Agent sessions that the sub-agent list beside these runs already shows. */
  subagents: ReadonlySet<string>;
  /** Brings that list up. */
  showSubagents: () => void;
  announce: (text: (language: InterfaceLanguage) => string) => void;
  /** Going to the run's session can help after a refusal: another chat is open, or this page covers the chat. */
  offerSession: boolean;
}

/** The name an agent gave the run; never empty. */
export const runName = (run: Pick<WorkflowRun, 'name'>, locale: string) => run.name.trim() || COPY[resolveLanguage('auto', locale)].unnamed;

const mark = () => { const m = el('span', 'ap-obs-mark'); m.setAttribute('aria-hidden', 'true'); return m; };
const DATE_LIMIT = 8.64e15;
/** The one time that matters for the state. A resumed run has a new start, and keeps no end while it is active. */
function timeOf(run: WorkflowRun, c: typeof EN, env: Env) {
  const [at, word] = run.endedAt !== null ? [run.endedAt, c.ended] : run.startedAt !== null ? [run.startedAt, run.attempt > 1 ? c.resumed : c.started] : [run.createdAt, c.asked];
  return at > 0 && at <= DATE_LIMIT ? age(new Date(at).toISOString(), env, word) : null;
}

const refusalText = (result: OpenResult, language: InterfaceLanguage) => COPY[language].refused[result] ?? COPY[language].failed;

/** Opens one run in OpenChamber, and says why after a refusal. `hook` starts the test IDs: the board can show a run in two lists. */
export function runOpener(run: WorkflowRun, panel: WorkflowRunsPanel, env: Env, o: Pick<WorkflowRunsOptions, 'announce' | 'offerSession'>, hook: string) {
  const language = env.locale, c = COPY[language], opening = panel.opening === run.id;
  const open = testid(el('button', 'ap-sub-open', opening ? c.opening : c.open), `${hook}-open-${run.id}`);
  open.type = 'button';
  open.setAttribute('aria-label', opening ? c.opening : c.openRun(runName(run, language)));
  if (panel.opening) open.setAttribute('aria-disabled', 'true');
  if (opening) open.setAttribute('aria-busy', 'true');
  open.addEventListener('click', () => panel.open(run.id, result => o.announce(next => refusalText(result, next))));
  if (panel.refused?.runId !== run.id) return { open, refused: null };
  const { result } = panel.refused;
  const refused = testid(el('p', 'ap-wf-refused', refusalText(result, language)), `${hook}-open-refused`);
  if (o.offerSession && env.openSession && (result === 'refused' || result === 'unsupported' || result === 'no-chat')) {
    const session = testid(el('button', 'ap-link', c.openSession), `${hook}-open-session`);
    session.type = 'button';
    session.addEventListener('click', () => env.openSession!(panel.sessionId));
    refused.append(' ', session);
  }
  return { open, refused };
}

export const runStateText = (state: RunState, locale: string) => COPY[resolveLanguage('auto', locale)].state[state];
export function phaseText(run: WorkflowRun, locale: string) {
  const phase = phaseOf(run);
  return phase && COPY[resolveLanguage('auto', locale)].phase(phase.name, phase.number === null ? null : String(phase.number), String(phase.of));
}

function row(run: WorkflowRun, panel: WorkflowRunsPanel, env: Env, o: WorkflowRunsOptions) {
  const language = env.locale, c = COPY[language], name = runName(run, language);
  const forms: Forms = n => new Intl.PluralRules(language).select(n);
  const li = testid(el('li', 'ap-sub-card ap-wf-run'), `workflow-run-${run.id}`);
  li.dataset.state = run.state;
  li.dataset.chip = LOOK[run.state];
  const title = el('bdi', 'ap-wf-name', name);
  if (run.description.trim()) title.title = run.description;
  const chip = el('span', 'ap-sub-chip');
  chip.dataset.state = LOOK[run.state];
  chip.append(mark(), el('span', '', c.state[run.state]));

  const items: Node[] = [];
  const text = (value: string) => { const n = el('span'); n.append(value); return n; };
  if (run.attempt > 1) items.push(text(c.attempt(formatCount(run.attempt, language))));
  const phase = phaseText(run, language);
  if (phase) items.push(text(phase));
  if (run.agentsTotal) {
    const count = c.agents(run.agentsTotal, forms);
    if (run.agents.some(agent => agent.sessionId !== null && o.subagents.has(agent.sessionId))) {
      const link = testid(el('button', 'ap-link', count), `workflow-agents-${run.id}`);
      link.type = 'button';
      link.setAttribute('aria-label', `${count}${c.separator}${c.showAgents}`);
      link.addEventListener('click', o.showSubagents);
      items.push(link);
    } else items.push(text(count));
  }
  const time = timeOf(run, c, env);
  if (time) items.push(time);
  const meta = el('span', 'ap-wf-meta');
  items.forEach((node, i) => {
    const item = el('span', 'ap-sub-meta-item');
    item.append(node);
    if (i < items.length - 1) item.append(el('span', 'ap-sub-sep', ' ·'));
    meta.append(item, ' ');
  });

  const { open, refused } = runOpener(run, panel, env, o, 'workflow');
  li.append(title, chip, meta, open);
  if (refused) li.append(refused);
  return li;
}

/** Active runs and the last ended one as cards; the rest folded; then what the list may lack. */
function body(panel: WorkflowRunsPanel, env: Env, o: WorkflowRunsOptions): HTMLElement[] {
  const language = env.locale, c = COPY[language];
  const { shown, earlier } = arrangeRuns(panel.data.runs);
  const head = el('div', 'ap-census-head');
  head.append(el('p', 'ap-note ap-wf-from', c.from), info('workflow-runs', c.about, c.aboutLines));
  const list = testid(el('ul', 'ap-sub-cards'), 'workflow-runs');
  list.setAttribute('aria-label', c.title);
  list.append(...shown.map(run => row(run, panel, env, o)));
  const parts: HTMLElement[] = [head, list];
  if (earlier.length) {
    const more = testid(el('details', 'ap-sub-group'), 'workflow-earlier');
    const label = c.earlier(earlier.length, n => new Intl.PluralRules(language).select(n));
    const summary = el('summary', 'ap-sub-group-line');
    summary.append(icon('chevron-down'), el('span', '', label));
    const rows = el('ul', 'ap-sub-quiet');
    rows.setAttribute('aria-label', label);
    rows.append(...earlier.map(run => row(run, panel, env, o)));
    more.append(summary, rows);
    parts.push(more);
  }
  const missing = missingRuns(panel.data);
  const notes = [
    panel.outdated ? c.outdated : '',
    missing?.kind === 'counted' ? c.counted(formatCount(missing.shown, language), formatCount(missing.total, language)) : missing ? c.unknown : '',
  ].filter(Boolean);
  if (notes.length) parts.push(testid(el('p', 'ap-note', notes.join(' ')), 'workflow-coverage'));
  return parts;
}

/**
 * What runs now, else what waits, else how the last run ended. Needs you counts and lists the runs that wait, so beside a
 * running one they are left to it and to their own cards. A count is a lower bound while runs may be missing.
 */
function words(panel: WorkflowRunsPanel, language: InterfaceLanguage, short: boolean): HTMLElement {
  const c = COPY[language], runs = panel.data.runs, partial = panel.data.coverage !== 'complete';
  const part = (kind: string, text: string) => { const n = el('span', 'ap-sub-part'); n.dataset.kind = kind; n.append(mark(), text); return n; };
  const running = runs.filter(r => r.state === 'running').length, n = running || runs.filter(r => waitsForUser(r.state)).length;
  if (n) {
    const count = subagentQuantity(n, partial, language), one = n === 1 && !partial;
    return running ? part('running', short ? c.shortRunning(count) : c.running(count, one)) : part('waiting', short ? c.shortWaiting(count) : c.waiting(count, one));
  }
  const { state } = arrangeRuns(runs).shown[0];
  return part(LOOK[state], short ? c.state[state] : c.last[state]!);
}

export const WORKFLOW_SHEET = 'workflows';
export const WORKFLOW_ENTRY = 'workflow-entry';
/** The rail footer's part: an entry that opens the runs in a sheet. */
export function railWorkflows(panel: WorkflowRunsPanel, env: Env, overlay: OverlayOwner, options: WorkflowRunsOptions): FooterPart {
  const c = COPY[env.locale];
  const group = testid(el('div', 'ap-footer-part ap-census-part'), 'workflow-activity');
  const entry = testid(el('button', 'ap-footer-entry ap-sub-entry'), WORKFLOW_ENTRY);
  entry.type = 'button';
  entry.title = c.title;
  entry.dataset.handoffName = c.title;
  entry.append(words(panel, env.locale, false));
  bindOverlayEntry(overlay, entry, { id: WORKFLOW_SHEET, kind: 'sheet' });
  group.append(entry);
  if (overlay.isOpen(WORKFLOW_SHEET)) {
    const sheet = sheetPanel(overlay, {
      id: WORKFLOW_SHEET, title: c.title, closeLabel: FOOTER_CLOSE[env.locale], body: body(panel, env, options), level: 2,
      testIds: { root: 'workflow-sheet', heading: 'workflow-heading', close: 'workflow-sheet-close', body: 'workflow-sheet-body' },
      className: 'ap-footer-sheet ap-census',
    });
    if (sheet) group.append(sheet);
  }
  return { id: WORKFLOW_SHEET, group, alerts: [] };
}

/** The board's one line under the plan, which opens in place to the same runs. */
export function workflowLine(panel: WorkflowRunsPanel, env: Env, options: WorkflowRunsOptions) {
  const c = COPY[env.locale];
  const section = testid(el('section', 'ap-section ap-census ap-census-calm ap-sub-line-section'), 'workflow-activity');
  section.setAttribute('aria-label', c.title);
  const line = testid(el('details', 'ap-sub-line'), 'workflow-line');
  const summary = el('summary', 'ap-sub-line-summary');
  const counts = el('span', 'ap-sub-summary');
  counts.append(words(panel, env.locale, true));
  summary.append(el('span', 'ap-h ap-sub-line-title', c.title), ' ', counts);
  const inside = el('div', 'ap-sub-line-body');
  inside.append(...body(panel, env, options));
  line.append(summary, inside);
  section.append(line);
  return section;
}

export const WORKFLOW_CSS = `
.ap-wf-run{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:1px 8px;align-items:center;padding:6px 10px}
.ap-footer-sheet .ap-wf-run{padding:5px 8px}
.ap-wf-name{min-width:0;font-weight:600;overflow-wrap:anywhere}
.ap-wf-run .ap-sub-chip{grid-column:2;grid-row:1}
.ap-wf-meta{min-width:0;font-size:11.5px;color:var(--oc-muted)}
.ap-wf-meta .ap-link{font-size:inherit}
.ap-wf-run .ap-sub-open{justify-self:end;min-height:24px;margin:-3px -4px -3px 0;padding:0 8px;border-color:transparent;white-space:nowrap}
.ap-sub-open[aria-disabled="true"]{color:var(--oc-muted);cursor:default}
.ap-wf-refused{grid-column:1/-1;margin:2px 0 0;font-size:12px;color:var(--oc-warning-text,var(--oc-fg))}
.ap-wf-refused .ap-link{font-size:inherit}
.ap-wf-from{margin:0}
.ap-sub-quiet>.ap-wf-run .ap-wf-name{font-weight:500}
@container (min-width:560px){.ap-wf-run{grid-template-columns:fit-content(45%) minmax(0,1fr) auto auto;column-gap:12px}.ap-wf-run .ap-sub-chip{grid-column:3}.ap-wf-meta{grid-column:2;grid-row:1}.ap-wf-run .ap-sub-open{grid-column:4;grid-row:1}}
@container (max-width:240px){.ap-wf-run,.ap-footer-sheet .ap-wf-run{grid-template-columns:minmax(0,1fr)}.ap-wf-run>.ap-sub-chip{grid-column:1;grid-row:auto;margin:0}.ap-wf-run>.ap-sub-open{justify-self:start;margin:0 0 0 -8px}}
@media(pointer:coarse){html:not([data-device-pointer="fine"]) .ap-wf-run :is(.ap-link,.ap-sub-open){min-height:44px;margin-block:0}}
html[data-device-pointer="coarse"] .ap-wf-run :is(.ap-link,.ap-sub-open){min-height:44px;margin-block:0}
@media(forced-colors:active){.ap-wf-run .ap-sub-open{border-color:CanvasText}}
`;
