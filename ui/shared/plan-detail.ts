// One plan's detail: the task list by attention or plan order, its filters and jumps, the plan panels,
// and the article that holds them.
import { mountSelect, type MenuItem, type SelectOption } from '@openchamber/sdk/ui';
import { assignmentStates } from './assignment-state.ts';
import type { Loadable, ReadingView } from './view-context.ts';
import { resolveLanguage, type InterfaceLanguage } from './i18n.ts';
import type { ReadinessEntry } from './readiness.ts';
import { ALL_PARTICIPANTS, jumpTargets, nextJump, participantIndex, showsLiveness, summarize, taskProjection, type DocumentBody, type ItemView, type JumpKind, type ParticipantFilter, type PlanDetail, type PlanView } from './model.ts';
import { icon, planActions } from './primitives.ts';
import { progressProjection, type ProgressSection } from './progress-projection.ts';
import { currentIntent } from './intent.ts';
import { completionPreview, dependencyTasksOf } from './completion-view.ts';
import { button, el, recordedLabel, testid, trustedSource, type Env } from './components.ts';
import { documentBlock } from './document-view.ts';
import { partState } from './notices.ts';
import { planHeader, progressBlock, type PlanAction } from './plan-header.ts';
import { peopleBlock } from './plan-links.ts';
import { articleIn, closeOtherPanel, closePanel, escapeCloses, openPanel, panel, plainPanel, type Attribution, type Paint } from './reading-ui.ts';
import { longestTime, articleOf, CLEARED, READINGS, revealTask, STATE_WORD, taskRow, treeRow } from './task-rows.ts';
import { countText, displayCount, say, taskCount, type CopyKey } from './view-copy.ts';

const participantKey = (f: ParticipantFilter) => (f.kind === 'session' ? `s:${f.sessionId}` : f.kind);
/** The filter as words, for the summary and the empty state. */
const participantText = (f: ParticipantFilter, label: (id: string) => string, locale: InterfaceLanguage) => (f.kind === 'session' ? label(f.sessionId) : f.kind === 'none' ? say('no participant recorded', locale) : '');

/**
 * Participant choice: All participants, every session this plan records (owner, assignees,
 * links, reporters and attributed sessions, including report-only ones) and No participant
 * recorded. A chosen session the plan no longer records stays chosen, marked unavailable.
 */
function participantSelect(plan: PlanView, reading: ReadingView, who: Attribution, label: (id: string) => string, locale: InterfaceLanguage) {
  const { index, filter } = who;
  const tasks = (n: number) => taskCount(n, locale);
  const options: SelectOption[] = [{ id: 'all', label: say('All participants', locale) }];
  for (const id of index.sessions) options.push({ id: `s:${id}`, label: label(id), hint: `${id === plan.ownerSessionId ? say('main session · ', locale) : ''}${tasks(index.taskCount.get(id) ?? 0)}` });
  const missing = filter.kind === 'session' && !index.sessions.includes(filter.sessionId);
  if (missing) options.push({ id: `s:${filter.sessionId}`, label: label(filter.sessionId), hint: say('no longer recorded', locale) });
  options.push({ id: 'none', label: say('No participant recorded', locale), hint: tasks(index.unknownCount) });
  const holder = testid(el('div', 'ap-focus-participant'), 'focus-participant');
  holder.dataset.participant = participantKey(filter);
  holder.dataset.available = String(!missing);
  mountSelect(holder, {
    label: say('Participant', locale), value: participantKey(filter), options,
    onChange: (id) => reading.set({ participant: id === 'all' || id === 'none' ? { kind: id } : { kind: 'session', sessionId: id.slice(2) } }),
  });
  return holder;
}

/** Expand all / Collapse all: every task disclosure of this plan (filtered branches too), nothing else. */
function setDisclosures(control: HTMLElement, plan: PlanView, reading: ReadingView, open: boolean) {
  const article = articleOf(control, plan);
  if (!article || !reading.current()) return;
  reading.remember({ doneOpen: open, skippedOpen: open });
  for (const d of article.querySelectorAll<HTMLDetailsElement>('ul.ap-items details.ap-group, ul.ap-items details.ap-fold')) if (d.open !== open) d.open = open;
}

const JUMP_COPY: Record<JumpKind, { active: [CopyKey, CopyKey, CopyKey]; closed: [CopyKey, CopyKey, CopyKey] }> = {
  // [button with targets, button without, notice prefix]
  working: { active: ['Jump to in progress', 'No tasks in progress', 'In progress'], closed: ['Jump to reported in progress', 'No tasks reported in progress', 'Reported in progress'] },
  blocked: { active: ['Jump to blocked', 'No blocked tasks', 'Blocked'], closed: ['Jump to reported blocked', 'No tasks reported blocked', 'Reported blocked'] },
};

/** Next reported working/blocked task of the whole plan, in hierarchy order, wrapping. */
function jump(control: HTMLElement, plan: PlanView, kind: JumpKind, targets: ItemView[], reading: ReadingView, label: CopyKey) {
  const article = articleOf(control, plan);
  const state = reading.current();
  const next = article && state ? nextJump(targets, state.cursor[kind]) : null;
  if (!article || !state || !next) return;
  reading.remember({ cursor: { ...state.cursor, [kind]: next.item.id } });
  revealTask(article, plan, next.item.id, locale => `${say(label, locale)}${targets.length > 1 ? ` ${say('{index} of {count}', locale, { index: next.index + 1, count: targets.length })}` : ''}: ${next.item.title}`);
}

export interface DetailHooks {
  taskHistory?: (id: string) => void;
  detail: Loadable<PlanDetail> | null;
  retryDetail?: () => void;
  document: { get: () => Loadable<DocumentBody> | null; request: () => void };
}

/** Group titles: guidance for an active plan's complete valid detail, reported statuses otherwise. */
const GROUP_TITLE: Record<ProgressSection, [guided: CopyKey, reported: CopyKey]> = {
  now: ['Now', 'Reported working'],
  // Every reported blocker; only decision/review waits are Needs you (the source-wide inbox).
  'needs-you': ['Blocked', 'Reported blocked'],
  'up-next': ['Up next', 'Pending'],
  done: ['Done', 'Done'],
  skipped: ['Skipped', 'Skipped'],
};

/** The filter line: what an active filter shows, kept blockers counted apart, and one Clear. */
function filterLine(p: Paint) {
  const { proj, reading } = p;
  const line = testid(el('div', 'ap-filter-line'), 'focus-summary');
  const tasks = [...proj.rows.values()].filter((r) => r.item.kind === 'task').length;
  Object.assign(line.dataset, { rows: String(tasks), matching: String(proj.matching), retained: String(proj.retained), context: String(proj.context), hidden: String(proj.hidden) });
  if (!proj.filtered || !reading) return line;
  const parts: string[] = [];
  if (reading.state) parts.push(`${say(STATE_WORD[reading.state], p.env.locale)}${(proj.counts.get(reading.state) ?? 0) === 0 ? say(' (no tasks have this state now)', p.env.locale) : ''}`);
  if (reading.status === 'unfinished') parts.push(say('Unfinished', p.env.locale));
  if (reading.participant.kind !== 'all' && p.who) parts.push(reading.participant.kind === 'none' ? say('No participant recorded', p.env.locale) : say('Participant {name}', p.env.locale, { name: participantText(reading.participant, p.label, p.env.locale) }));
  const text = el('span', 'ap-filter-text', say('{filter}: {matching} of {tasks}', p.env.locale, { filter: parts.join(' · '), matching: proj.matching, tasks: taskCount(tasks, p.env.locale) }));
  line.append(text);
  if (proj.retained) line.append(el('span', 'ap-filter-kept', say('{tasks} kept in view', p.env.locale, { tasks: countText(proj.retained, 'blocked', p.env.locale) })));
  if (proj.context) line.append(el('span', 'ap-muted', say('{n} shown for context', p.env.locale, { n: proj.context })));
  button(line, 'focus-clear-filters', say('Clear filters', p.env.locale), () => clearFilters(p), 'ghost');
  return line;
}

/** Clear every task filter; the button leaves, so focus goes to the Tasks heading once with a short notice. */
function clearFilters(p: Paint) {
  p.reading?.set(CLEARED, (root) => {
    const active = document.activeElement;
    if (!document.hasFocus() || (active && active !== document.body)) return;
    const article = articleIn(root, p.plan);
    const heading = article?.querySelector<HTMLElement>('.ap-tasks-h');
    if (!heading) return;
    heading.focus({ preventScroll: true });
    const notice = article!.querySelector<HTMLElement>('[data-testid="focus-notice"]');
    if (notice) notice.textContent = say('Task filters cleared, so focus moved to Tasks.', resolveLanguage('auto', article!.dataset.locale ?? 'en'));
  });
}

/** No task matches: full counts and controls stay; kept blockers stay listed; one action clears. */
function noMatches(p: Paint) {
  const box = testid(el('div', 'ap-focus-empty'), 'focus-empty');
  box.append(el('p', '', say(p.proj.retained ? 'No tasks match the filter. Blocked tasks stay listed below.' : 'No tasks match the filter.', p.env.locale)));
  const f = p.reading?.participant;
  if (f?.kind === 'session' && p.who && !p.who.index.sessions.includes(f.sessionId)) box.append(el('p', 'ap-note', say('This plan no longer records {name} on any task.', p.env.locale, { name: participantText(f, p.label, p.env.locale) })));
  box.append(el('p', 'ap-note', say('They are still in the plan, and the counts above cover every task.', p.env.locale)));
  button(box, 'focus-clear', say('Clear task filters', p.env.locale), () => clearFilters(p), 'outline');
  return box;
}

/**
 * The attention groups: Now, Needs you, Up next, then Done and Skipped folded. One `ul.ap-items`
 * root holds every canonical row (the reading's restoration root); a group with no shown rows is
 * hidden, never drawn empty. Done/Skipped folds belong to the reading (doneOpen/skippedOpen): their
 * hook sits on the owning wrapper, not on the `details`, so the generic disclosure memory leaves them alone.
 */
function attentionList(p: Paint, ul: HTMLElement) {
  for (const g of p.proj.groups) {
    if (!g.rows.length) continue;
    const li = el('li', 'ap-pgroup');
    li.setAttribute('role', 'none');
    const shown = g.rows.filter((r) => r.visibility !== 'hidden').length;
    if (!shown) li.hidden = true;
    const box = testid(el('div', 'ap-pgroup-box'), `progress-group-${g.id}`);
    box.dataset.count = String(g.rows.length);
    box.dataset.shown = String(shown);
    const title = say(GROUP_TITLE[g.id][p.proj.guidance ? 0 : 1], p.env.locale);
    const rows = el('ul', 'ap-pgroup-rows');
    rows.setAttribute('aria-label', title);
    for (const r of g.rows) rows.append(taskRow(p, r));
    if (g.id === 'done' || g.id === 'skipped') {
      const fold = el('details', 'ap-fold');
      fold.open = !g.folded;
      box.dataset.folded = String(g.folded);
      const summary = el('summary', 'ap-pgroup-h');
      summary.append(icon('chevron-down'), `${title} · ${displayCount(g.rows.length, p.env.locale)}`);
      fold.append(summary, rows);
      const field = g.id === 'done' ? 'doneOpen' : 'skippedOpen';
      // Record only a change from how this paint drew it (a person or a reveal), not the
      // browser's own toggle for the initial state, so a chip-opened fold doesn't stay open after.
      let drawn = fold.open;
      fold.addEventListener('toggle', () => { if (fold.open === drawn) return; drawn = fold.open; if (p.reading?.current()) p.reading.remember({ [field]: fold.open }); });
      box.append(fold);
    } else {
      box.append(el('h4', 'ap-pgroup-h', title), rows);
    }
    li.append(box);
    ul.append(li);
  }
}

/** Tasks heading: visually quiet, the programmatic focus fallback of task-reading restoration (app.ts). */
function tasksHeading(locale: InterfaceLanguage) {
  const h = el('h3', 'ap-tasks-h', say('Tasks', locale));
  h.tabIndex = -1;
  return h;
}

/**
 * The one canonical task list of a complete detail: attention groups (default) or the recorded
 * hierarchy (plan order), never both. Filtered-out rows stay materialized with `hidden`.
 */
function taskList(p: Paint) {
  const section = el('section', 'ap-section ap-tasks');
  // Painted from complete detail, even without task rows (app.ts: not a loading gap).
  section.dataset.complete = '';
  section.dataset.readiness = p.proj.readiness.state;
  section.append(tasksHeading(p.env.locale));
  const notice = testid(el('p', 'ap-note ap-focus-notice'), 'focus-notice');
  notice.setAttribute('role', 'status');
  section.append(filterLine(p), notice);
  const preview = completionPreview(p);
  if (preview) section.append(preview);
  if (!p.detail.items.length) { section.append(el('p', 'ap-note', say('This plan has no tasks yet.', p.env.locale))); return section; }
  const taskCount = p.detail.items.filter((i) => i.kind === 'task').length;
  if (!taskCount) section.append(testid(el('p', 'ap-note', say('No task rows are recorded in this plan, only groups.', p.env.locale)), 'focus-no-tasks'));
  else if (p.proj.filtered && !p.proj.matching) section.append(noMatches(p));
  const ul = testid(el('ul', 'ap-items'), `items-${p.plan.id}`);
  // Group-only plans and Plan order show the recorded hierarchy; otherwise attention groups.
  const plan = p.reading?.order === 'plan' || !taskCount;
  ul.dataset.order = plan ? 'plan' : 'attention';
  // Without one recorded time there is nothing to compare, and no column for it.
  if (!p.longest) ul.dataset.times = 'none';
  if (plan) {
    ul.setAttribute('aria-label', say('Tasks in {title}, in plan order', p.env.locale, { title: p.plan.title }));
    const { branches } = taskProjection(p.detail.items, p.proj.filtered ? i => { const v = p.proj.rows.get(i.id)?.visibility; return v === 'match' || v === 'retained'; } : null);
    for (const node of p.proj.tree) ul.append(treeRow(p, node, branches));
  } else {
    ul.setAttribute('role', 'none');
    attentionList(p, ul);
  }
  section.append(ul);
  return section;
}

/** Task view options (⋯ → Task view): the bulk and filter controls, in an ordinary labelled region. */
function taskViewPanel(p: Paint) {
  const reading = p.reading!;
  const box = testid(el('section', 'ap-panel ap-focus'), 'focus-controls');
  box.setAttribute('aria-label', say('Task view', p.env.locale));
  const head = el('div', 'ap-panel-head');
  const h = testid(el('h3', 'ap-h ap-panel-h', say('Task view', p.env.locale)), 'task-view-heading');
  h.tabIndex = -1;
  head.append(h);
  button(head, 'task-view-close', say('Close', p.env.locale), () => closePanel(p), 'ghost');
  box.append(head);
  escapeCloses(box, p);
  const bar = el('div', 'ap-focus-bar');
  const pair = (id: string, label: CopyKey, entries: [string, CopyKey, boolean, () => void][]) => {
    const set = testid(el('div', 'ap-focus-set'), id);
    set.setAttribute('role', 'group');
    set.setAttribute('aria-label', say(label, p.env.locale));
    for (const [hook, text, pressed, run] of entries) button(set, hook, say(text, p.env.locale), run, pressed ? 'outline' : 'ghost').querySelector('button')?.setAttribute('aria-pressed', String(pressed));
    return set;
  };
  const modes = pair('focus-mode', 'Show tasks', [['focus-mode-all', 'Show all', reading.status === 'all', () => reading.set({ status: 'all' })], ['focus-mode-unfinished', 'Unfinished', reading.status === 'unfinished', () => reading.set({ status: 'unfinished' })]]);
  modes.dataset.mode = reading.status;
  const order = reading.order ?? 'attention';
  const orders = pair('focus-order', 'Order', [['focus-order-attention', 'By attention', order === 'attention', () => reading.set({ order: 'attention' })], ['focus-order-plan', 'Plan order', order === 'plan', () => reading.set({ order: 'plan' })]]);
  orders.dataset.order = order;
  bar.append(modes, orders);
  if (p.who) bar.append(participantSelect(p.plan, reading, p.who, p.label, p.env.locale));
  const bulk = el('div', 'ap-focus-set');
  for (const [id, label, open] of [['focus-expand-all', 'Expand all', true], ['focus-collapse-all', 'Collapse all', false]] as const) {
    const holder: HTMLElement = button(bulk, id, say(label, p.env.locale), () => setDisclosures(holder, p.plan, reading, open), 'ghost');
  }
  const jumps = el('div', 'ap-focus-set');
  const hierarchy = taskProjection(p.detail.items, null);
  for (const kind of ['working', 'blocked'] as const) {
    const targets = jumpTargets(hierarchy, kind);
    const words = JUMP_COPY[kind][p.plan.lifecycle === 'active' ? 'active' : 'closed'].map(key => say(key, p.env.locale));
    const holder: HTMLElement = button(jumps, `focus-jump-${kind}`, targets.length ? `${words[0]} (${displayCount(targets.length, p.env.locale)})` : words[1], () => jump(holder, p.plan, kind, targets, reading, JUMP_COPY[kind][p.plan.lifecycle === 'active' ? 'active' : 'closed'][2]), 'ghost', !targets.length);
    holder.dataset.count = String(targets.length);
  }
  bar.append(bulk, jumps);
  box.append(bar);
  return box;
}

/** ⋯ → Sessions: every participant under the panel's single Sessions heading. */
function sessionsPanel(p: Paint) {
  return plainPanel(p, 'sessions', say('Sessions', p.env.locale), peopleBlock(p.plan, p.detail, p.env));
}

/** The ⋯ plan actions: copies, task view, order, document, sessions and any surface entries. */
function planMenu(p: Paint | null, plan: PlanView, hooks: DetailHooks, docMode: 'disclosure' | 'inline' | 'omit', extra: PlanAction[], fallback: { reading: ReadingView | null }, locale: InterfaceLanguage) {
  const items: MenuItem[] = [];
  const runs = new Map<string, () => void>();
  const add = (id: string, label: CopyKey, run: () => void, disabled = false) => { items.push({ id, label: say(label, locale), disabled }); runs.set(id, run); };
  if (p?.reading) {
    if (items.length) items.push({ separator: true });
    const r = p.reading;
    add('task-view', 'Task view options…', () => openPanel(p, 'task-view'));
    add('order', r.order === 'plan' ? 'Show by attention' : 'Show in plan order', () => r.set({ order: r.order === 'plan' ? 'attention' : 'plan' }));
    add('expand-all', 'Expand all tasks', () => { const a = document.querySelector<HTMLElement>(`article.ap-plan[data-testid="plan-${CSS.escape(plan.id)}"][data-source="${CSS.escape(plan.sourceId)}"]`); if (a) setDisclosures(a, plan, r, true); });
    add('collapse-all', 'Collapse all tasks', () => { const a = document.querySelector<HTMLElement>(`article.ap-plan[data-testid="plan-${CSS.escape(plan.id)}"][data-source="${CSS.escape(plan.sourceId)}"]`); if (a) setDisclosures(a, plan, r, false); });
  }
  const panels: MenuItem[] = [];
  if (docMode === 'disclosure' && p) { panels.push({ id: 'document', label: say('Plan document', locale) }); runs.set('document', () => openPanel(p, 'document')); }
  if (p && fallback.reading) { panels.push({ id: 'sessions', label: say('Sessions', locale) }); runs.set('sessions', () => openPanel(p, 'sessions')); }
  for (const a of extra) { panels.push({ id: a.id, label: a.label, disabled: a.disabled }); runs.set(a.id, a.run); }
  if (panels.length) { if (items.length) items.push({ separator: true }); items.push(...panels); }
  const holder = el('span', 'ap-actions-hold');
  if (items.length) holder.append(planActions({ items, locale, onSelect: (id) => runs.get(id)?.() }).root);
  return holder;
}

/**
 * `compareSession`: the session assignments compare with (rail: the selected host session;
 * board: an explicit session filter). Null keeps neutral assignee labels.
 * `picker`: the rail's title-picker. `actions`: surface-specific ⋯ entries. `info`: an ⓘ for the
 * header (for example the rail's contributing-session note). `pending`: the frame's default view is
 * still being decided (docs/ui/map.md Choosing Map or List): only the loading placeholder, never complete rows.
 */
export function planDetail(plan: PlanView, env: Env, hooks: DetailHooks, options: { document: 'disclosure' | 'inline' | 'omit'; heading?: 'h2' | 'h3'; compareSession?: string | null; reading?: ReadingView | null; picker?: HTMLElement | null; actions?: PlanAction[]; info?: HTMLElement | null; pending?: boolean; shell?: boolean }) {
  const root = testid(el('article', 'ap-plan'), `plan-${plan.id}`);
  root.dataset.lifecycle = plan.lifecycle;
  root.dataset.source = plan.sourceId;
  root.dataset.revision = String(plan.revision);
  root.dataset.locale = env.locale;
  const reading = options.reading ?? null;
  // Its task disclosures, logical focus and anchor follow this reading identity (app.ts).
  if (reading) { root.dataset.reading = ''; READINGS.set(root, reading); }
  closeOtherPanel(plan);
  const value = hooks.detail?.state === 'ready' && hooks.detail.value.revision === plan.revision ? hooks.detail.value : null;
  const ready = options.pending ? null : value;
  const proj = ready && reading ? progressProjection(plan, ready, reading) : ready ? progressProjection(plan, ready, { status: 'all', participant: ALL_PARTICIPANTS, cursor: { working: null, blocked: null } }) : null;
  const summary = summarize(plan, ready);
  if (showsLiveness(plan.lifecycle, summary, env.view)) root.dataset.motion = 'on';
  let paint: Paint | null = null;
  if (ready && proj) {
    const r = proj.readiness;
    const entries = new Map<string, ReadinessEntry>();
    if (r.state === 'ready') for (const list of Object.values(r.groups)) for (const e of list) entries.set(e.item.id, e);
    const index = reading ? participantIndex(plan, ready) : null;
    const discoveries = new Map<string, string[]>();
    for (const item of ready.items) {
      if (!item.discoveredFrom || item.kind !== 'task') continue;
      const titles = discoveries.get(item.discoveredFrom);
      if (titles) titles.push(item.title);
      else discoveries.set(item.discoveredFrom, [item.title]);
    }
    paint = {
      taskHistory: hooks.taskHistory, discoveries, plan, detail: ready, env, proj, reading, compareSession: options.compareSession ?? null,
      byId: new Map(ready.items.map((i) => [i.id, i])), entries,
      dependencyTasks: proj.guidance && plan.cleanup?.state !== 'archived' ? dependencyTasksOf(plan, ready) : null,
      assignmentLines: assignmentStates(plan, ready, env), longest: longestTime(ready, env),
      who: reading && index ? { filter: reading.participant, index } : null,
      label: recordedLabel(plan, env), trusted: trustedSource(plan, env),
      intent: currentIntent(plan, ready),
    };
    root.dataset.delegation = paint.intent!.state;
  }
  if (!options.shell) {
    const menu = planMenu(paint, plan, hooks, options.document, options.actions ?? [], { reading }, env.locale);
    root.append(planHeader(plan, env, options.heading, { picker: options.picker, actions: menu, info: options.info }));
    root.append(progressBlock(summary, false, env.locale));
  }
  if (paint && panel?.plan === plan.key) {
    if (panel.kind === 'task-view' && reading) root.append(taskViewPanel(paint));
    else if (panel.kind === 'document' && options.document === 'disclosure') root.append(plainPanel(paint, 'document', say('Plan document', env.locale), documentBlock(plan, env, 'inline', hooks.document)));
    else if (panel.kind === 'sessions') root.append(sessionsPanel(paint));
  }
  if (paint) root.append(taskList(paint));
  else {
    // No task controls until complete matching detail exists: loading or failed is never "no matches".
    const tasks = el('section', 'ap-section ap-tasks');
    tasks.append(tasksHeading(env.locale), partState('detail-loading', say('tasks', env.locale), hooks.detail?.state === 'error' ? hooks.detail : null, hooks.retryDetail, env.locale));
    root.append(tasks);
  }
  // One compact session row; the Sessions panel holds every participant.
  if (!options.shell && !(panel?.plan === plan.key && panel.kind === 'sessions')) root.append(peopleBlock(plan, ready, env, true, paint ? () => openPanel(paint!, 'sessions') : undefined));
  if (options.document === 'inline') root.append(documentBlock(plan, env, 'inline', hooks.document));
  return root;
}
