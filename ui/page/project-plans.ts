// "Plans & to-dos" on the board: one project's own OpenChamber plans and to-dos, read-only, beside the reported plans.
// Nothing here is task evidence, and nothing here is written, stored or sent. State lives in this frame only.
import type { Handoff, ViewContext } from '../shared/view-context.ts';
import { button, el, testid } from '../shared/components.ts';
import { baseName, formatCount } from '../shared/format.ts';
import { provenEmpty, type KnowledgeData, type KnowledgePlan, type KnowledgeTodo } from '../shared/host-reads.ts';
import type { InterfaceLanguage } from '../shared/i18n.ts';
import { mountLiveSelect } from '../shared/live-select.ts';
import { recovers } from '../shared/focus-handoff.ts';
import { icon, segmentedBar, statusMark } from '../shared/primitives.ts';
import { groupTodos, longKnowledge } from '../shared/project-knowledge.ts';
import { info } from '../shared/reading-ui.ts';
import { openPlan, openPlanHint, planName } from '../shared/session-plan-link.ts';
import { ownerOf, type Ui } from './board-state.ts';

const PROJECT_PLANS_COPY = {
  en: {
    title: 'Plans & to-dos', hint: 'OpenChamber’s own plans and to-dos', entryIn: (project: string) => `Plans & to-dos in ${project}`, project: 'Project', back: 'Back to plans', about: 'About plans & to-dos',
    help: 'Plans and to-dos kept in OpenChamber, shown read-only. They don’t change the progress agents report. A plan edited as a file can show up late.',
    plans: 'Plans', todos: 'To-dos', ready: 'Ready', blocked: 'Blocked', done: 'Done', shared: 'In the repository',
    steps: (done: string, total: string) => `${done} of ${total} steps ticked in the plan`,
    waits: (names: string) => `Waits for: ${names}`, more: (n: string) => `${n} more`, all: (n: string, group: string) => `Show all ${n} (${group})`,
    empty: 'No plans or to-dos in this project.', nothing: 'Nothing to show, but the list may be incomplete.',
    partial: (plans: string, plansTotal: string, todos: string, todosTotal: string) => `Incomplete: showing ${plans} of ${plansTotal} plans and ${todos} of ${todosTotal} to-dos.`,
    unproven: 'This list may be incomplete.', long: 'Every entry OpenChamber reported is here. It doesn’t confirm that a list this long is complete.', unknown: 'A ready to-do may be waiting for one that isn’t shown.',
    loading: 'Loading…', failed: 'Plans and to-dos couldn’t be loaded.', stale: 'Couldn’t refresh; this may be out of date.', retry: 'Try again', again: 'Plans and to-dos loaded again', missing: 'This project is no longer in OpenChamber.', untitled: 'Untitled to-do',
  },
  ru: {
    title: 'Планы и дела', hint: 'Собственные планы и дела OpenChamber', entryIn: (project: string) => `Планы и дела: ${project}`, project: 'Проект', back: 'Назад к планам', about: 'О планах и делах',
    help: 'Планы и дела из OpenChamber, только для чтения. Они не меняют прогресс, о котором сообщают агенты. Правка плана прямо в файле может появиться с задержкой.',
    plans: 'Планы', todos: 'Дела', ready: 'Можно начинать', blocked: 'Ждут', done: 'Готово', shared: 'В репозитории',
    steps: (done: string, total: string) => `Отмечено в самом плане: ${done} из ${total} шагов`,
    waits: (names: string) => `Ждёт: ${names}`, more: (n: string) => `ещё ${n}`, all: (n: string, group: string) => `Показать все: ${n} (${group})`,
    empty: 'В этом проекте нет планов и дел.', nothing: 'Показать нечего, но список может быть неполным.',
    partial: (plans: string, plansTotal: string, todos: string, todosTotal: string) => `Список неполный: планы — ${plans} из ${plansTotal}, дела — ${todos} из ${todosTotal}.`,
    unproven: 'Список может быть неполным.', long: 'Здесь всё, о чём сообщил OpenChamber. Полноту таких длинных списков он не подтверждает.', unknown: 'Дело из группы «Можно начинать» может ждать другого, которого здесь не видно.',
    loading: 'Загрузка…', failed: 'Не удалось загрузить планы и дела.', stale: 'Не удалось обновить; данные могли устареть.', retry: 'Попробовать снова', again: 'Планы и дела снова загружены', missing: 'Этого проекта больше нет в OpenChamber.', untitled: 'Дело без названия',
  },
  'zh-CN': {
    title: '计划和待办', hint: 'OpenChamber 自己的计划和待办', entryIn: (project: string) => `计划和待办：${project}`, project: '项目', back: '返回计划', about: '关于计划和待办',
    help: '保存在 OpenChamber 中的计划和待办，此处只读。它们不会改变智能体报告的进度。直接编辑计划文件时，更新可能延迟显示。',
    plans: '计划', todos: '待办', ready: '可以开始', blocked: '受阻', done: '已完成', shared: '在仓库中',
    steps: (done: string, total: string) => `计划自身已勾选 ${done}/${total} 步`,
    waits: (names: string) => `等待：${names}`, more: (n: string) => `还有 ${n} 个`, all: (n: string, group: string) => `显示全部 ${n} 个（${group}）`,
    empty: '此项目没有计划或待办。', nothing: '没有可显示的内容，但列表可能不完整。',
    partial: (plans: string, plansTotal: string, todos: string, todosTotal: string) => `列表不完整：显示 ${plans}/${plansTotal} 个计划，${todos}/${todosTotal} 个待办。`,
    unproven: '此列表可能不完整。', long: '已列出 OpenChamber 报告的全部条目。列表这么长时，它不会确认是否完整。', unknown: '“可以开始”中的待办可能在等待未显示的待办。',
    loading: '正在加载…', failed: '无法加载计划和待办。', stale: '无法刷新，内容可能已过时。', retry: '重试', again: '计划和待办已重新加载', missing: '此项目已不在 OpenChamber 中。', untitled: '未命名待办',
  },
} satisfies Record<InterfaceLanguage, Record<string, string | ((...values: string[]) => string)>>;
type Copy = (typeof PROJECT_PLANS_COPY)[InterfaceLanguage];

export const projectPlansEntry = (locale: InterfaceLanguage) => ({ label: PROJECT_PLANS_COPY[locale].title, description: PROJECT_PLANS_COPY[locale].hint });

/** Entries of one group shown at first, and names in one "Waits for". */
const SHOWN = 20, NAMED = 3, NAME_MAX = 80;
type Group = 'plans' | 'finished' | 'ready' | 'blocked' | 'done';
type Fold = 'plans' | 'todos';
/** `owner`: the account and store the view was opened under. A project ID stays in this object. */
interface Open { owner: string; project: { id: string; name: string }; all: Set<Group>; open: Set<Fold> }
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
  open = { owner: ownerOf(vc), project: { id: project.id, name: project.name }, all: new Set(), open: new Set() };
  // Follow it at once, then ask: a plan file edited as a file is noticed only when someone asks.
  vc.knowledge?.follow(project.id, vc.live);
  vc.knowledge?.refresh();
}

/** The projects found to have entries during this visit, so that a way in does not come and go with the selection. In memory only. */
let found: { owner: string; projects: Set<string> } | null = null;
function hasEntries(vc: ViewContext<Ui>, projectId: string) {
  const owner = ownerOf(vc), reading = vc.knowledge!.of(projectId);
  if (found?.owner !== owner) found = { owner, projects: new Set() };
  if (reading.data && (reading.data.plans.length || reading.data.todos.length)) found.projects.add(projectId);
  else if (reading.status === 'missing' || provenEmpty(reading)) found.projects.delete(projectId);
  return found.projects.has(projectId);
}
/**
 * The visible way in: beside a project's name in the plan list, or on a line of its own where the rows are hidden
 * (`alone`). Only for a project known to have something; the others are not read to find out.
 */
export function projectPlansLink(vc: ViewContext<Ui>, projectId: string | null, choose: (id: string) => void, alone = false): HTMLElement | null {
  const project = projects(vc).find(p => p.id === projectId);
  if (!project || !projectPlansOffered(vc) || !hasEntries(vc, project.id)) return null;
  const t: Copy = PROJECT_PLANS_COPY[vc.env.locale];
  const link = testid(el('button', 'ap-link', alone ? t.entryIn(project.name) : t.title), alone ? 'project-knowledge-entry-alone' : 'project-knowledge-entry');
  link.type = 'button'; link.title = t.hint;
  if (!alone) link.setAttribute('aria-label', t.entryIn(project.name));
  link.addEventListener('click', () => choose(project.id));
  if (!alone) return link;
  const line = el('div', 'ap-knowledge-entry'); line.append(link);
  return line;
}
const repaint = (vc: ViewContext<Ui>) => vc.setUi({});

export function projectPlansView(vc: ViewContext<Ui>, leave: () => void): HTMLElement {
  const state = open!, locale = vc.env.locale, t: Copy = PROJECT_PLANS_COPY[locale];
  const section = testid(el('section', 'ap-section ap-knowledge'), 'project-plans');
  const heading = testid(el('h2', 'ap-region-h', t.title), 'project-plans-heading');
  heading.id = 'ap-project-plans-h'; heading.tabIndex = -1;
  section.setAttribute('aria-labelledby', heading.id);
  const head = el('div', 'ap-row ap-knowledge-head');
  // The picker and Back wrap together, so neither is left alone on a line.
  const tools = el('div', 'ap-knowledge-tools');
  tools.append(chooser(vc, state, t));
  button(tools, 'project-plans-back', t.back, leave, 'ghost');
  head.append(heading, info('project-plans', t.about, t.help), tools);
  section.append(head);

  const reading = vc.knowledge!.of(state.project.id), data = reading.data;
  const line = (text: string, retry = false) => {
    const note = testid(el('div', 'ap-row ap-note'), 'project-plans-state');
    note.setAttribute('role', 'status');
    note.append(el('span', '', text));
    if (retry) {
      const landing: Handoff = {
        waiting: root => vc.knowledge?.retrying ? root.querySelector<HTMLElement>('[data-testid="project-plans-state"]') : null,
        heading: root => vc.knowledge?.retrying ? null : root.querySelector<HTMLElement>('[data-testid="project-plans-heading"]'),
        notice: (_heading, language = locale) => PROJECT_PLANS_COPY[language].again,
      };
      recovers(button(note, 'project-plans-retry', t.retry, () => { vc.handoff(landing); vc.knowledge?.restart(); }, 'outline'), landing);
    }
    section.append(note);
  };
  if (reading.status === 'missing') { line(t.missing); return section; }
  if (!data) { if (reading.status === 'failed' && !vc.knowledge!.retrying) line(t.failed, true); else line(t.loading); return section; }
  if (vc.knowledge!.retrying) line(t.loading); else if (reading.status === 'failed') line(t.stale, true);
  if (provenEmpty(reading)) { line(t.empty); return section; }
  const number = (n: number) => formatCount(n, locale);
  if (!data.plans.length && !data.todos.length && data.coverage === 'unproven') { line(t.nothing); return section; }
  // On one page the host leaves its word out for a reason, such as an unreadable folder; for a longer list it never gives it.
  if (data.coverage !== 'complete') line(data.coverage === 'partial' ? t.partial(number(data.plans.length), number(data.plansTotal), number(data.todos.length), number(data.todosTotal)) : longKnowledge(data) ? t.long : t.unproven);
  // What comes next first; both beside each other where there is room.
  const parts = el('div', 'ap-knowledge-parts');
  if (data.todos.length) parts.append(todosPart(vc, state, data, t));
  if (data.plans.length) parts.append(plansPart(vc, state, data, t));
  section.append(parts);
  return section;
}

function chooser(vc: ViewContext<Ui>, state: Open, t: Copy) {
  const listed = projects(vc), names = listed.map(p => p.name);
  const twice = (name: string) => names.indexOf(name) !== names.lastIndexOf(name);
  // The shown project stays a choice while the host's list is on its way back, or without it.
  const options = [...(listed.some(p => p.id === state.project.id) ? [] : [{ id: state.project.id, label: state.project.name }]),
    ...listed.map(p => ({ id: p.id, label: p.name, ...(twice(p.name) ? { hint: baseName(p.directory) } : {}) }))];
  const holder = testid(el('div', 'ap-knowledge-project'), 'project-plans-project');
  mountLiveSelect(holder, { value: state.project.id, options, searchable: options.length > 8, onChange: id => {
    const project = projects(vc).find(p => p.id === id);
    if (project && open === state && id !== state.project.id) { show(vc, project); repaint(vc); }
  } }, () => open === state);
  holder.querySelector('.oc-sdk-trigger')?.setAttribute('aria-label', `${t.project}: ${state.project.name}`);
  return holder;
}

/** One control that shows the entries of a group after the first ones, in place. */
function rest(vc: ViewContext<Ui>, state: Open, group: Group, label: string, count: number, t: Copy) {
  const box = el('div');
  button(box, `project-plans-all-${group}`, t.all(formatCount(count, vc.env.locale), label), () => {
    state.all.add(group);
    // The control is gone: the reader goes on at the first entry it added.
    vc.handoff({ heading: root => { const next = root.querySelectorAll<HTMLElement>(`[data-testid="project-plans-${group}"] .ap-knowledge-item`)[SHOWN]; if (next) next.tabIndex = -1; return next ?? null; }, quiet: true });
    repaint(vc);
  }, 'ghost');
  return box;
}
const shown = <T>(state: Open, group: Group, entries: readonly T[]) => state.all.has(group) ? entries : entries.slice(0, SHOWN);
function list(group: Group, label: string) {
  const box = testid(el('ul', 'ap-knowledge-list'), `project-plans-${group}`);
  box.setAttribute('aria-label', label);
  return box;
}
/** Finished entries behind their count, closed at first. */
function fold(vc: ViewContext<Ui>, state: Open, what: Fold, label: string, content: () => HTMLElement[]) {
  const isOpen = state.open.has(what), title = el('h4', 'ap-knowledge-group'), body = el('div');
  body.id = `ap-project-${what}-done`; body.hidden = !isOpen;
  const toggle = testid(el('button', 'ap-fold-toggle'), `project-fold-${what}`);
  toggle.type = 'button';
  toggle.setAttribute('aria-expanded', String(isOpen));
  toggle.setAttribute('aria-controls', body.id);
  toggle.append(icon('chevron-down'), el('span', '', label));
  toggle.addEventListener('click', () => { if (isOpen) state.open.delete(what); else state.open.add(what); repaint(vc); });
  title.append(toggle);
  if (isOpen) body.append(...content());
  return [title, body];
}

function plansPart(vc: ViewContext<Ui>, state: Open, data: KnowledgeData, t: Copy) {
  const locale = vc.env.locale, part = el('section', 'ap-section'), number = (n: number) => formatCount(n, locale);
  const finished = (p: KnowledgePlan) => !!p.progress?.total && p.progress.done === p.progress.total;
  const rows = (group: Group, label: string, plans: KnowledgePlan[]) => {
    const box = list(group, label);
    for (const plan of shown(state, group, plans)) {
      const item = el('li', 'ap-knowledge-item ap-knowledge-plan'), title = planName(plan, locale), main = el('div', 'ap-knowledge-main');
      const link = testid(el('button', 'ap-link ap-knowledge-title', title), 'project-plan');
      link.type = 'button'; link.dataset.focusKey = plan.id; link.title = openPlanHint(title, locale);
      link.addEventListener('click', () => openPlan(vc, state.project.id, plan.id));
      main.append(link);
      if (plan.source === 'shared') main.append(el('span', 'ap-note', t.shared));
      item.append(main);
      // The plan file's own ticks, named as such; a plan without checkboxes has no count at all.
      if (plan.progress) {
        const own = t.steps(number(plan.progress.done), number(plan.progress.total));
        const count = testid(el('span', 'ap-knowledge-count'), 'project-plan-steps'), digits = el('span', '', `${number(plan.progress.done)}/${number(plan.progress.total)}`);
        digits.setAttribute('aria-hidden', 'true');
        count.title = own; count.append(digits, el('span', 'ap-sr', own));
        item.append(count);
        const bar = segmentedBar({ done: plan.progress.done, total: plan.progress.total, working: 0, blocked: 0 }, '');
        if (bar) { delete bar.dataset.testid; bar.removeAttribute('role'); bar.removeAttribute('aria-label'); bar.setAttribute('aria-hidden', 'true'); bar.classList.add('ap-mini-bar'); main.append(bar); }
      }
      box.append(item);
    }
    return shown(state, group, plans).length < plans.length ? [box, rest(vc, state, group, label, plans.length, t)] : [box];
  };
  // Under way, not started, then those without steps; the host's order within each.
  const rank = (p: KnowledgePlan) => p.progress?.total ? p.progress.done ? 0 : 1 : 2;
  const active = data.plans.filter(p => !finished(p)).sort((a, b) => rank(a) - rank(b)), done = data.plans.filter(finished);
  part.append(el('h3', 'ap-h', `${t.plans} · ${number(data.plansTotal)}`));
  if (active.length) part.append(...rows('plans', t.plans, active));
  if (done.length) part.append(...fold(vc, state, 'plans', `${t.done} · ${number(done.length)}`, () => rows('finished', t.done, done)));
  return part;
}

function todosPart(vc: ViewContext<Ui>, state: Open, data: KnowledgeData, t: Copy) {
  const locale = vc.env.locale, part = el('section', 'ap-section');
  const groups = groupTodos(data.todos), number = (n: number) => formatCount(n, locale);
  const planTitles = new Map(data.plans.map(p => [p.id, planName(p, locale)]));
  const text = (todo: KnowledgeTodo) => todo.text.trim() || t.untitled;
  type Entry = { todo: KnowledgeTodo; waits?: KnowledgeTodo[] };
  const rows = (group: 'ready' | 'blocked' | 'done', label: string, entries: Entry[]) => {
    // Loose to-dos first, then each plan's together under its name, said once.
    const byPlan = new Map<string | null, Entry[]>([[null, []]]);
    for (const entry of entries) { const plan = entry.todo.planId !== null && planTitles.has(entry.todo.planId) ? entry.todo.planId : null; byPlan.set(plan, [...byPlan.get(plan) ?? [], entry]); }
    const visible = new Set(shown(state, group, [...byPlan.values()].flat())), box = list(group, label);
    for (const [plan, own] of byPlan) {
      const items = own.filter(entry => visible.has(entry)).map(({ todo, waits }) => {
        const item = el('li', 'ap-knowledge-item'), main = el('div', 'ap-knowledge-main');
        main.append(el('span', 'ap-knowledge-text', text(todo)));
        if (waits?.length) {
          const names = waits.slice(0, NAMED).map(w => { const name = text(w); return name.length > NAME_MAX ? `${name.slice(0, NAME_MAX - 1)}…` : name; });
          if (waits.length > NAMED) names.push(t.more(number(waits.length - NAMED)));
          main.append(testid(el('span', 'ap-note', t.waits(names.join(locale === 'zh-CN' ? '、' : ', '))), 'project-todo-waits'));
        }
        // The group's heading says the state in words.
        item.append(statusMark(group, { decorative: true }), main);
        return item;
      });
      if (!items.length) continue;
      if (plan === null) { box.append(...items); continue; }
      const cluster = el('li', 'ap-knowledge-cluster'), inner = el('ul', 'ap-knowledge-list');
      inner.append(...items);
      cluster.append(testid(el('span', 'ap-note', planTitles.get(plan)), 'project-todo-plan'), inner);
      box.append(cluster);
    }
    return visible.size < entries.length ? [box, rest(vc, state, group, label, entries.length, t)] : [box];
  };
  part.append(el('h3', 'ap-h', `${t.todos} · ${number(data.todosTotal)}`));
  if (groups.ready.length) {
    part.append(el('h4', 'ap-knowledge-group', `${t.ready} · ${number(groups.ready.length)}`));
    // OpenChamber takes an ID it does not know as met. With entries missing here, it may know more.
    const known = new Set(data.todos.map(x => x.id));
    if (data.coverage === 'partial' && groups.ready.some(x => x.dependsOn.some(id => !known.has(id)))) part.append(testid(el('p', 'ap-note', t.unknown), 'project-todos-unknown'));
    part.append(...rows('ready', t.ready, groups.ready.map(todo => ({ todo }))));
  }
  if (groups.blocked.length) part.append(el('h4', 'ap-knowledge-group', `${t.blocked} · ${number(groups.blocked.length)}`), ...rows('blocked', t.blocked, groups.blocked));
  if (groups.done.length) part.append(...fold(vc, state, 'todos', `${t.done} · ${number(groups.done.length)}`, () => rows('done', t.done, groups.done.map(todo => ({ todo })))));
  return part;
}
