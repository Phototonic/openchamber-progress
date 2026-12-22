// "Project knowledge" on the board: one project's own OpenChamber plans and to-dos, read-only, beside the reported plans.
// Nothing here is task evidence, and nothing here is written, stored or sent. State lives in this frame only.
import type { ViewContext } from '../shared/app.ts';
import { button, el, testid } from '../shared/components.ts';
import { baseName, formatCount } from '../shared/format.ts';
import { provenEmpty, type KnowledgeData, type KnowledgePlan, type KnowledgeTodo } from '../shared/host-reads.ts';
import type { InterfaceLanguage } from '../shared/i18n.ts';
import { mountLiveSelect } from '../shared/live-select.ts';
import { icon } from '../shared/primitives.ts';
import { groupTodos } from '../shared/project-knowledge.ts';
import { info } from '../shared/reading-ui.ts';
import { openPlan, openPlanHint, planName } from '../shared/session-plan-link.ts';
import { ownerOf, type Ui } from './board-state.ts';

const PROJECT_PLANS_COPY = {
  en: {
    title: 'Project knowledge', hint: 'OpenChamber’s own plans and to-dos', project: 'Project', back: 'Back to plans', about: 'About project knowledge',
    help: 'Plans and to-dos kept in OpenChamber, shown read-only. They don’t change the progress agents report. A plan edited as a file can show up late.',
    plans: 'Plans', todos: 'To-dos', ready: 'Ready', blocked: 'Blocked', done: 'Done', shared: 'In the repository',
    steps: (done: string, total: string) => `${done} of ${total} steps ticked in the plan`,
    waits: (names: string) => `Waits for: ${names}`, more: (n: string) => `${n} more`, all: (n: string, group: string) => `Show all ${n} (${group})`,
    empty: 'No plans or to-dos in this project.', nothing: 'Nothing to show, but the list may be incomplete.',
    partial: (plans: string, plansTotal: string, todos: string, todosTotal: string) => `Incomplete: showing ${plans} of ${plansTotal} plans and ${todos} of ${todosTotal} to-dos.`,
    unproven: 'This list may be incomplete.', unknown: 'A ready to-do may be waiting for one that isn’t shown.',
    loading: 'Loading…', failed: 'Project knowledge couldn’t be loaded.', stale: 'Couldn’t refresh; this may be out of date.', retry: 'Try again', missing: 'This project is no longer in OpenChamber.', untitled: 'Untitled to-do',
  },
  ru: {
    title: 'Project knowledge', hint: 'Собственные планы и дела OpenChamber', project: 'Проект', back: 'Назад к планам', about: 'О Project knowledge',
    help: 'Планы и дела из OpenChamber, только для чтения. Они не меняют прогресс, о котором сообщают агенты. Правка плана прямо в файле может появиться с задержкой.',
    plans: 'Планы', todos: 'Дела', ready: 'Можно начинать', blocked: 'Ждут', done: 'Готово', shared: 'В репозитории',
    steps: (done: string, total: string) => `Отмечено в самом плане: ${done} из ${total} шагов`,
    waits: (names: string) => `Ждёт: ${names}`, more: (n: string) => `ещё ${n}`, all: (n: string, group: string) => `Показать все: ${n} (${group})`,
    empty: 'В этом проекте нет планов и дел.', nothing: 'Показать нечего, но список может быть неполным.',
    partial: (plans: string, plansTotal: string, todos: string, todosTotal: string) => `Список неполный: планы — ${plans} из ${plansTotal}, дела — ${todos} из ${todosTotal}.`,
    unproven: 'Список может быть неполным.', unknown: 'Дело из группы «Можно начинать» может ждать другого, которого здесь не видно.',
    loading: 'Загрузка…', failed: 'Не удалось загрузить Project knowledge.', stale: 'Не удалось обновить; данные могли устареть.', retry: 'Попробовать снова', missing: 'Этого проекта больше нет в OpenChamber.', untitled: 'Дело без названия',
  },
  'zh-CN': {
    title: '项目知识', hint: 'OpenChamber 自己的计划和待办', project: '项目', back: '返回计划', about: '关于项目知识',
    help: '保存在 OpenChamber 中的计划和待办，此处只读。它们不会改变智能体报告的进度。直接编辑计划文件时，更新可能延迟显示。',
    plans: '计划', todos: '待办', ready: '可以开始', blocked: '受阻', done: '已完成', shared: '在仓库中',
    steps: (done: string, total: string) => `计划自身已勾选 ${done}/${total} 步`,
    waits: (names: string) => `等待：${names}`, more: (n: string) => `还有 ${n} 个`, all: (n: string, group: string) => `显示全部 ${n} 个（${group}）`,
    empty: '此项目没有计划或待办。', nothing: '没有可显示的内容，但列表可能不完整。',
    partial: (plans: string, plansTotal: string, todos: string, todosTotal: string) => `列表不完整：显示 ${plans}/${plansTotal} 个计划，${todos}/${todosTotal} 个待办。`,
    unproven: '此列表可能不完整。', unknown: '“可以开始”中的待办可能在等待未显示的待办。',
    loading: '正在加载…', failed: '无法加载项目知识。', stale: '无法刷新，内容可能已过时。', retry: '重试', missing: '此项目已不在 OpenChamber 中。', untitled: '未命名待办',
  },
} satisfies Record<InterfaceLanguage, Record<string, string | ((...values: string[]) => string)>>;
type Copy = (typeof PROJECT_PLANS_COPY)[InterfaceLanguage];

export const projectPlansEntry = (locale: InterfaceLanguage) => ({ label: PROJECT_PLANS_COPY[locale].title, description: PROJECT_PLANS_COPY[locale].hint });

/** Entries of one group shown at first, and names in one "Waits for". */
const SHOWN = 20, NAMED = 3, NAME_MAX = 80;
type Group = 'plans' | 'ready' | 'blocked' | 'done';
/** `owner`: the account and store the view was opened under. A project ID stays in this object. */
interface Open { owner: string; project: { id: string; name: string }; all: Set<Group>; done: boolean }
let open: Open | null = null;

const projects = (vc: ViewContext<Ui>) => vc.live.projects;
export const showingProjectPlans = (vc: ViewContext<Ui>) => !!open && !!vc.read && !vc.ui.search && !!vc.knowledge?.offered && open.owner === ownerOf(vc);
/** The entry needs a project to show, and a host that offers its plans. */
export const projectPlansOffered = (vc: ViewContext<Ui>) => !!vc.read && !vc.ui.search && !!vc.knowledge?.offered && (projects(vc).length > 0 || showingProjectPlans(vc));
export const projectPlansProject = () => open?.project.id ?? null;

export function closeProjectPlans() { open = null; }
/** `preferred`: project IDs by preference; the first one the host lists is shown, else its first project. */
export function openProjectPlans(vc: ViewContext<Ui>, preferred: (string | null | undefined)[]) {
  const listed = projects(vc);
  const project = preferred.map(id => listed.find(p => p.id === id)).find(p => p) ?? listed[0];
  if (project) show(vc, project);
}
function show(vc: ViewContext<Ui>, project: { id: string; name: string }) {
  open = { owner: ownerOf(vc), project: { id: project.id, name: project.name }, all: new Set(), done: false };
  // Follow it at once, then ask: a plan file edited as a file is noticed only when someone asks.
  vc.knowledge?.follow(project.id, vc.live);
  vc.knowledge?.refresh();
}
const repaint = (vc: ViewContext<Ui>) => vc.setUi({});

export function projectPlansView(vc: ViewContext<Ui>, leave: () => void): HTMLElement {
  const state = open!, locale = vc.env.locale, t: Copy = PROJECT_PLANS_COPY[locale];
  const section = testid(el('section', 'ap-section ap-knowledge'), 'project-plans');
  const heading = testid(el('h2', 'ap-region-h', t.title), 'project-plans-heading');
  heading.id = 'ap-project-plans-h'; heading.tabIndex = -1;
  section.setAttribute('aria-labelledby', heading.id);
  const head = el('div', 'ap-row ap-knowledge-head');
  head.append(heading, info('project-plans', t.about, t.help));
  button(head, 'project-plans-back', t.back, leave, 'ghost');
  section.append(head, chooser(vc, state, t));

  const reading = vc.knowledge!.of(state.project.id), data = reading.data;
  const line = (text: string, retry = false) => {
    const note = testid(el('div', 'ap-row ap-note'), 'project-plans-state');
    note.setAttribute('role', 'status');
    note.append(el('span', '', text));
    if (retry) button(note, 'project-plans-retry', t.retry, () => vc.knowledge?.restart(), 'outline');
    section.append(note);
  };
  if (reading.status === 'missing') { line(t.missing); return section; }
  if (!data) { if (reading.status === 'failed') line(t.failed, true); else line(t.loading); return section; }
  if (reading.status === 'failed') line(t.stale, true);
  if (provenEmpty(reading)) { line(t.empty); return section; }
  const number = (n: number) => formatCount(n, locale);
  if (!data.plans.length && !data.todos.length && data.coverage === 'unproven') { line(t.nothing); return section; }
  if (data.coverage !== 'complete') line(data.coverage === 'partial' ? t.partial(number(data.plans.length), number(data.plansTotal), number(data.todos.length), number(data.todosTotal)) : t.unproven);
  if (data.plans.length) section.append(plansPart(vc, state, data, t));
  if (data.todos.length) section.append(todosPart(vc, state, data, t));
  return section;
}

function chooser(vc: ViewContext<Ui>, state: Open, t: Copy) {
  const listed = projects(vc), names = listed.map(p => p.name);
  const twice = (name: string) => names.indexOf(name) !== names.lastIndexOf(name);
  // The shown project stays a choice while the host's list is on its way back, or without it.
  const options = [...(listed.some(p => p.id === state.project.id) ? [] : [{ id: state.project.id, label: state.project.name }]),
    ...listed.map(p => ({ id: p.id, label: p.name, ...(twice(p.name) ? { hint: baseName(p.directory) } : {}) }))];
  const holder = testid(el('div', 'ap-knowledge-project'), 'project-plans-project');
  mountLiveSelect(holder, { label: t.project, value: state.project.id, options, searchable: options.length > 8, onChange: id => {
    const project = projects(vc).find(p => p.id === id);
    if (project && open === state && id !== state.project.id) { show(vc, project); repaint(vc); }
  } }, () => open === state);
  return holder;
}

/** The first entries of a group, and one control that shows the others in place. */
function rows<T>(vc: ViewContext<Ui>, state: Open, group: Group, label: string, entries: readonly T[], t: Copy, row: (entry: T) => HTMLElement): HTMLElement[] {
  const list = testid(el('ul', 'ap-knowledge-list'), `project-plans-${group}`);
  list.setAttribute('aria-label', label);
  const whole = state.all.has(group) || entries.length <= SHOWN;
  list.append(...(whole ? entries : entries.slice(0, SHOWN)).map(row));
  if (whole) return [list];
  const rest = el('div');
  button(rest, `project-plans-all-${group}`, t.all(formatCount(entries.length, vc.env.locale), label), () => {
    state.all.add(group);
    // The control is gone: the reader goes on at the first entry it added.
    vc.handoff({ heading: root => { const next = root.querySelector<HTMLElement>(`[data-testid="project-plans-${group}"]>li:nth-child(${SHOWN + 1})`); if (next) next.tabIndex = -1; return next; }, quiet: true });
    repaint(vc);
  }, 'ghost');
  return [list, rest];
}

function plansPart(vc: ViewContext<Ui>, state: Open, data: KnowledgeData, t: Copy) {
  const locale = vc.env.locale, part = el('section', 'ap-section');
  part.append(el('h3', 'ap-h', `${t.plans} · ${formatCount(data.plansTotal, locale)}`));
  part.append(...rows(vc, state, 'plans', t.plans, data.plans, t, (plan: KnowledgePlan) => {
    const item = el('li'), title = planName(plan, locale);
    const link = testid(el('button', 'ap-link ap-knowledge-title', title), 'project-plan');
    link.type = 'button'; link.dataset.focusKey = plan.id; link.title = openPlanHint(title, locale);
    link.addEventListener('click', () => openPlan(vc, state.project.id, plan.id));
    item.append(link);
    // The plan file's own ticks, said as such; a plan without checkboxes has no count at all.
    const facts = [plan.progress && t.steps(formatCount(plan.progress.done, locale), formatCount(plan.progress.total, locale)), plan.source === 'shared' && t.shared].filter(Boolean);
    if (facts.length) item.append(testid(el('span', 'ap-note', facts.join(' · ')), 'project-plan-facts'));
    return item;
  }));
  return part;
}

function todosPart(vc: ViewContext<Ui>, state: Open, data: KnowledgeData, t: Copy) {
  const locale = vc.env.locale, part = el('section', 'ap-section');
  const groups = groupTodos(data.todos), number = (n: number) => formatCount(n, locale);
  const planTitles = new Map(data.plans.map(p => [p.id, planName(p, locale)]));
  part.append(el('h3', 'ap-h', `${t.todos} · ${number(data.todosTotal)}`));
  const text = (todo: KnowledgeTodo) => todo.text.trim() || t.untitled;
  const item = (todo: KnowledgeTodo, waits: KnowledgeTodo[] = []) => {
    const row = el('li');
    row.append(el('span', 'ap-knowledge-text', text(todo)));
    if (waits.length) {
      const names = waits.slice(0, NAMED).map(w => { const name = text(w); return name.length > NAME_MAX ? `${name.slice(0, NAME_MAX - 1)}…` : name; });
      if (waits.length > NAMED) names.push(t.more(number(waits.length - NAMED)));
      row.append(testid(el('span', 'ap-note', t.waits(names.join(locale === 'zh-CN' ? '、' : ', '))), 'project-todo-waits'));
    }
    const plan = todo.planId === null ? undefined : planTitles.get(todo.planId);
    if (plan) row.append(testid(el('span', 'ap-note', plan), 'project-todo-plan'));
    return row;
  };
  if (groups.ready.length) {
    part.append(el('h4', 'ap-knowledge-group', `${t.ready} · ${number(groups.ready.length)}`));
    // OpenChamber takes an ID it does not know as met. With entries missing here, it may know more.
    const known = new Set(data.todos.map(x => x.id));
    if (data.coverage === 'partial' && groups.ready.some(x => x.dependsOn.some(id => !known.has(id)))) part.append(testid(el('p', 'ap-note', t.unknown), 'project-todos-unknown'));
    part.append(...rows(vc, state, 'ready', t.ready, groups.ready, t, todo => item(todo)));
  }
  if (groups.blocked.length) part.append(el('h4', 'ap-knowledge-group', `${t.blocked} · ${number(groups.blocked.length)}`), ...rows(vc, state, 'blocked', t.blocked, groups.blocked, t, b => item(b.todo, b.waits)));
  if (groups.done.length) {
    const title = el('h4', 'ap-knowledge-group'), fold = el('div'); fold.id = 'ap-project-todos-done'; fold.hidden = !state.done;
    const toggle = testid(el('button', 'ap-fold-toggle'), 'project-todos-done');
    toggle.type = 'button';
    toggle.setAttribute('aria-expanded', String(state.done));
    toggle.setAttribute('aria-controls', fold.id);
    toggle.append(icon('chevron-down'), el('span', '', `${t.done} · ${number(groups.done.length)}`));
    toggle.addEventListener('click', () => { state.done = !state.done; repaint(vc); });
    title.append(toggle);
    if (state.done) fold.append(...rows(vc, state, 'done', t.done, groups.done, t, todo => item(todo)));
    part.append(title, fold);
  }
  return part;
}
