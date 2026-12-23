// One row of the task list with its expandable facts, and the ways to reveal a task in the painted list.
import type { ReadingView } from './view-context.ts';
import { resolveLanguage, type InterfaceLanguage } from './i18n.ts';
import { prerequisiteKey } from './dependency-derivation.ts';
import { absoluteTime } from './format.ts';
import { coverageFor, findSession, liveLabel } from './live.ts';
import { latestFact } from './latest-call.ts';
import { assignment, blockedWait, reportsFor, type Prerequisite } from './readiness.ts';
import { ALL_PARTICIPANTS, elapsedAt, relationsOf, statusLabel, type BlockerCategory, type ItemNode, type ItemView, type PlanDetail, type PlanView, type ProgressState, type Relation, type TaskProjection, type IntentRefusal } from './model.ts';
import { icon, statusMark, warningLine } from './primitives.ts';
import type { ProgressRow } from './progress-projection.ts';
import { doneSpanLabel } from './reported-durations-view.ts';
import { childTaskProgress } from './child-plan-progress.ts';
import { ATTENTION_HOOKS, button, el, elapsedLabel, elapsedLabelText, testid, type Env } from './components.ts';
import { railReport, reportName, reportParts, shortReportPhrase, type ReportParts } from './history-view.ts';
import { disposeInfoWithin, info, type Attribution, type Paint } from './reading-ui.ts';
import { displayCount, say, taskCount, type CopyKey } from './view-copy.ts';

const RELATION_TEXT: Record<Relation, CopyKey> = {
  assigned: 'Assigned to this session',
  direct: 'Reported directly by this session',
  'direct-attributed': 'Direct report attributed to this session',
  'relayed-for': 'Reported for this session',
  'relayed-by': 'Relayed by this session',
  reporter: 'Recorded reporter · report mode unavailable',
  linked: 'Linked to this session · not an assignment',
};

/** Why a matching row matches the participant filter: every recorded relationship, once each. */
function reasonsLine(item: ItemView, who: Attribution, locale: InterfaceLanguage) {
  const relations = relationsOf(who.index, item.id, who.filter);
  const line = testid(el('span', 'ap-reasons'), `reasons-${item.id}`);
  line.dataset.relations = who.filter.kind === 'none' ? 'none' : relations.join(' ');
  if (who.filter.kind === 'none') line.append(el('span', '', say('No participant recorded', locale)));
  for (const r of relations) line.append(el('span', '', say(RELATION_TEXT[r], locale)));
  return line;
}

/** Every task filter back to its default (Show all, All participants, no state chip). */
export const CLEARED = { status: 'all', participant: ALL_PARTICIPANTS, state: null } as const;

/** Plan article of the current paint that holds `control`, for this exact plan, source and revision. */
export function articleOf(control: HTMLElement, plan: PlanView) {
  const article = control.closest<HTMLElement>('article.ap-plan');
  return article?.isConnected && article.dataset.testid === `plan-${plan.id}` && article.dataset.source === plan.sourceId && article.dataset.revision === String(plan.revision) ? article : null;
}

/** Task-reading state of each painted plan article (planDetail), for in-detail navigation. */
export const READINGS = new WeakMap<Element, ReadingView>();

/**
 * Local in-detail navigation: reveal and focus the canonical task row of the plan article that
 * holds the control. A control from a replaced paint (detached) or another plan, source or
 * revision does nothing. No route, request or session action.
 */
function showTask(control: HTMLElement, plan: PlanView, itemId: string) {
  const article = articleOf(control, plan);
  if (article) revealTask(article, plan, itemId, '');
}

/**
 * The one navigation path (prerequisite links, jumps, History and search hand-offs). It searches
 * the whole plan: a target a task filter hides clears every task filter once and is revealed after
 * that repaint, announced as such. Opens its fold and ancestors, focuses the row and scrolls it
 * into view once, instantly.
 */
export function revealTask(article: HTMLElement, plan: PlanView, itemId: string, message: string | ((locale: InterfaceLanguage) => string), afterReveal?: (article: HTMLElement) => void) {
  const locale = resolveLanguage('auto', article.dataset.locale ?? 'en');
  const target = [...article.querySelectorAll<HTMLElement>('[data-testid^="item-"]')].find((n) => n.tagName === 'LI' && n.dataset.testid === `item-${itemId}`);
  const notice = article.querySelector<HTMLElement>('[data-testid="focus-notice"]');
  if (!target) { if (notice) notice.textContent = say('That task is no longer shown in this plan.', locale); return; }
  const reading = READINGS.get(article);
  // A row kept only as context, or a blocker kept in view, is not a filter match either, so an
  // explicit reveal shows the whole plan again (a matching target keeps the filters).
  if (target.closest('[hidden]') || target.dataset.focus === 'context' || target.dataset.focus === 'retained') {
    if (!reading) return;
    reading.set(CLEARED, (root) => {
      const next = [...root.querySelectorAll<HTMLElement>('article.ap-plan')].find((a) => a.dataset.testid === article.dataset.testid && a.dataset.source === article.dataset.source && a.dataset.revision === article.dataset.revision);
      if (next) revealTask(next, plan, itemId, locale => `${say('Showing all tasks so this task is visible.', locale)}${message ? ` ${typeof message === 'function' ? message(locale) : message}` : ''}`, afterReveal);
    });
    return;
  }
  if (notice) notice.textContent = '';
  // Opening a Done/Skipped fold records it in the reading (its toggle listener), so it stays open.
  for (let d = target.parentElement?.closest('details'); d && article.contains(d); d = d.parentElement?.closest('details')) if (!d.open) d.open = true;
  target.dataset.navTarget = '';
  target.addEventListener('blur', () => { delete target.dataset.navTarget; }, { once: true });
  target.focus({ preventScroll: true });
  target.scrollIntoView({ block: 'center', behavior: 'instant' });
  if (notice && message) notice.textContent = typeof message === 'function' ? message(locale) : message;
  afterReveal?.(article);
}

/**
 * History's "View current task": the same canonical reveal path, inside this plan's painted reading
 * article (same plan ID, source and revision), never a same-ID task elsewhere.
 * The optional completion runs after task focus, including a filter-clearing repaint.
 */
export function revealCurrentTask(article: HTMLElement, plan: PlanView, itemId: string, message: string, afterReveal?: (article: HTMLElement) => void) {
  if (articleOf(article, plan)) revealTask(article, plan, itemId, message, afterReveal);
}

function navLink(plan: PlanView, itemId: string, text: string, name: string) {
  const b = el('button', 'ap-link ap-ready-link', text);
  b.type = 'button';
  b.setAttribute('aria-label', name);
  b.dataset.target = itemId;
  b.addEventListener('click', () => showTask(b, plan, itemId));
  return b;
}

/** Status glyph whose meaning is spoken by the adjacent status text instead. */
const quietGlyph = (status: ItemView['status'], locale: InterfaceLanguage) => statusMark(status, { decorative: true, className: 'ap-glyph', locale });

const externalTaskLabel = (env: Env, source: string, plan: string, item: string) =>
  env.hideIdentifiers ? say('Task in another plan', env.locale) : `${source}/${plan}/${item}`;

function prerequisiteRow(plan: PlanView, p: Prerequisite, env: Env) {
  const { locale } = env;
  const li = el('li', 'ap-ready-dep');
  li.dataset.dep = p.id;
  li.dataset.depState = p.kind === 'task' ? p.status : p.kind;
  if (p.kind === 'external') {
    li.dataset.depState = p.status ?? 'unknown';
    li.append(el(env.hideIdentifiers ? 'span' : 'code', 'ap-ready-ref', externalTaskLabel(env, plan.sourceId, p.plan, p.id)), el('span', p.status ? 'ap-muted' : 'ap-doc-warn', p.status ? statusLabel(p.status, locale) : say('Unknown', locale)));
  }
  else if (p.kind === 'task') li.append(quietGlyph(p.status, locale), navLink(plan, p.id, p.title, say('Show prerequisite: {title}', locale, { title: p.title })), el('span', 'ap-sr', statusLabel(p.status, locale)));
  else if (p.kind === 'not-task') li.append(el('span', 'ap-ready-ref', p.title), el('span', 'ap-doc-warn', say('A group, not a task: it can’t count as done', locale)));
  else {
    if (!env.hideIdentifiers) li.append(el('code', 'ap-ready-ref', p.id));
    li.append(el('span', 'ap-doc-warn', say('Prerequisite task unavailable', locale)));
  }
  return li;
}

const CATEGORY_LABEL: Record<BlockerCategory, CopyKey> = { decision: 'Decision', dependency: 'Dependency', review: 'Review', external: 'External', other: 'Other' };

/** The reported wait category as a label, never a filter; an unrecognized one stays unknown. */
function categoryTag(item: ItemView, locale: InterfaceLanguage) {
  const category = item.reportedBlocker?.state === 'reported' ? item.reportedBlocker.category : null;
  const known = category && category !== 'unclassified' ? category : null;
  const tag = testid(el('span', 'ap-ny-cat'), `needs-you-category-${item.id}`);
  tag.dataset.category = known ?? (category === 'unclassified' ? 'unclassified' : 'unknown');
  tag.append(el('span', 'ap-sr', say('Wait category: ', locale)), say(known ? CATEGORY_LABEL[known] : 'Category unknown', locale));
  if (category === 'unclassified') tag.title = say('The report used a category this version doesn’t recognize.', locale);
  return tag;
}

/**
 * How long the task has been reported blocked, from the reply's blocked timing anchored to the
 * service clock and advanced by the frame's label ticker (refreshLabels). Unknown and unavailable
 * never read as zero; this is reported status, not real-world waiting or activity. `hook`: the
 * row's expanded facts carry the test hook; its one-line copy on the collapsed row does not.
 */
function blockedWaitLabel(item: ItemView, detail: PlanDetail, env: Env, hook = true) {
  const w = blockedWait(detail, item);
  if (w.kind === 'unknown' || w.kind === 'unavailable') {
    const s = el('span', 'ap-elapsed', say(w.kind === 'unknown' ? 'Unknown' : 'Unavailable', env.locale));
    if (hook) testid(s, `blocked-elapsed-${item.id}`);
    s.dataset.kind = 'unknown';
    s.dataset.timing = w.kind;
    s.dataset.elapsedUnknown = w.kind;
    s.title = say(w.kind === 'unknown' ? 'The progress service couldn’t tell when this task was reported blocked.' : 'This progress service doesn’t report waiting times.', env.locale);
    return s;
  }
  const a = w.anchor;
  const t = el('time', 'ap-elapsed');
  if (hook) testid(t, `blocked-elapsed-${item.id}`);
  t.dateTime = a.since;
  Object.assign(t.dataset, { kind: a.kind, timing: a.kind, elapsed: String(a.elapsedAtRead), received: String(a.receivedAt) });
  const at = absoluteTime(a.since, env.locale);
  t.dataset.blockedTime = '';
  t.title = say(a.kind === 'exact' ? 'Reported blocked at {at}. Counts reported status, not activity.' : 'Already reported blocked at {at}; the start is earlier and unknown.', env.locale, { at });
  t.textContent = elapsedLabelText(a.kind, elapsedAt(a, env.mono), env.locale);
  return t;
}

export const STATE_WORD: Record<ProgressState, CopyKey> = { working: 'In progress', blocked: 'Blocked', ready: 'Ready to start', waiting: 'Waiting on prerequisites', pending: 'Pending', done: 'Done', skipped: 'Skipped' };

/** A task's reported time as its row shows it: worked for a done or working task, waited for a blocked one. Null: not known. */
function reportedTime(item: ItemView, detail: PlanDetail, env: Env): number | null {
  if (item.kind !== 'task') return null;
  if (item.status === 'done') return detail.reportedDurations?.doneMs.get(item.id) ?? null;
  if (item.status === 'working') { const a = detail.timing?.[item.id]; return a ? elapsedAt(a, env.mono) : null; }
  if (item.status !== 'blocked') return null;
  const wait = blockedWait(detail, item);
  return wait.kind === 'unknown' || wait.kind === 'unavailable' ? null : elapsedAt(wait.anchor, env.mono);
}
/** What a full bar stands for: the longest time worked, so that a long wait does not flatten every other row. Below a minute there is nothing to compare. */
export function longestTime(detail: PlanDetail, env: Env): number {
  const of = (blocked: boolean) => detail.items.reduce((most, i) => (i.status === 'blocked') === blocked ? Math.max(most, reportedTime(i, detail, env) ?? 0) : most, 0);
  const most = of(false) || of(true);
  return most < 60_000 ? 0 : most;
}

/** The row's drawing of its time; the words beside it say the same. */
function timeBar(p: Paint, item: ItemView) {
  const bar = el('span', 'ap-trow-bar'), ms = reportedTime(item, p.detail, p.env);
  bar.setAttribute('aria-hidden', 'true');
  if (ms !== null && p.longest) { const fill = el('i'); fill.dataset.k = item.status; fill.style.width = `${Math.max(2, Math.min(100, Math.round(ms / p.longest * 1000) / 10))}%`; bar.append(fill); }
  return bar;
}

/** The right-hand words of a collapsed row: its reported time, or its state where there is no time to give. */
function rowMeta(p: Paint, row: ProgressRow) {
  const { item } = row, { locale } = p.env, meta = el('span', 'ap-trow-meta');
  /** The mark names the state for assistive technology, so the word is for the eye. */
  const word = (text: string, className = 'ap-muted') => { const w = el('span', className, text); w.setAttribute('aria-hidden', 'true'); return w; };
  if (item.status === 'working') meta.append(elapsedLabel(p.plan, item, p.detail, p.env) ?? word(say(STATE_WORD.working, locale)));
  else if (item.status === 'blocked') {
    const wait = p.proj.guidance && reportedTime(item, p.detail, p.env) !== null ? blockedWaitLabel(item, p.detail, p.env, false) : word(say(STATE_WORD.blocked, locale));
    // When it began, and what the time counts, is said in the opened facts.
    wait.removeAttribute('title'); wait.dataset.untitled = '';
    meta.append(wait);
  }
  else if (item.status === 'done') {
    const span = doneSpanLabel(item, p.detail, locale);
    if (span && span.dataset.kind === 'unknown') {
      span.replaceChildren(word(say(STATE_WORD.done, locale), ''), el('span', 'ap-sr', say('time unknown', locale)));
      span.removeAttribute('title');
    }
    meta.append(span ?? word(say(STATE_WORD.done, locale)));
  }
  else if (row.state === 'ready') meta.append(word(say('Ready', locale), 'ap-trow-ready'));
  else if (row.state === 'waiting') {
    const facts = p.dependencyTasks?.get(item.id)?.prerequisites ?? [];
    const open = new Set(facts.filter(f => f.kind !== 'task' || f.status !== 'done').map(prerequisiteKey)).size;
    meta.append(open ? el('span', 'ap-muted', say('Waits for {n}', locale, { n: open })) : word(say(STATE_WORD.pending, locale)));
  }
  else meta.append(word(statusLabel(item.status, locale)));
  return meta;
}

/** Whoever the task is assigned to, as a letter; the name is its tooltip and spoken. A recorded assignment only, never a link. */
function assigneeBadge(p: Paint, item: ItemView) {
  if (!item.assigneeSessionId) return null;
  const line = p.assignmentLines.get(item.id), agent = line?.agent ?? (p.trusted ? findSession(item.assigneeSessionId, p.env.live)?.agent : null) ?? '';
  const name = agent || p.label(item.assigneeSessionId), badge = testid(el('span', 'ap-trow-who'), `assignee-badge-${item.id}`);
  // A session without a known agent has no letter that would tell it from the next one.
  const letter = agent.trim() ? el('span', '', [...agent.trim()][0].toLocaleUpperCase(p.env.locale)) : icon('person');
  letter.setAttribute('aria-hidden', 'true');
  let sum = 0; for (const c of agent) sum = (sum * 31 + c.codePointAt(0)!) % 5;
  badge.dataset.tone = String(sum);
  badge.title = line?.text ?? `${say('Assignee', p.env.locale)}: ${name}`;
  badge.append(letter, el('span', 'ap-sr', badge.title));
  return badge;
}

function childRowFact(p: Paint, id: string) {
  const fact = p.detail.relations?.children?.rows.find(r => r.item === id);
  return fact && childTaskProgress(fact, p.plan.sourceId, p.env.locale, p.env.childNeedsYou);
}

/** Recorded prerequisites of any task, in recorded order (done ones too); never inferred. */
function prerequisitesOf(p: Paint, item: ItemView): Prerequisite[] {
  const entry = p.entries.get(item.id);
  if (entry) return entry.prerequisites;
  const local = (item.dependencies ?? []).map((id): Prerequisite => {
    const dep = p.byId.get(id);
    return !dep ? { kind: 'unresolved', id } : dep.kind === 'task' ? { kind: 'task', id, status: dep.status, title: dep.title } : { kind: 'not-task', id, title: dep.title };
  });
  for (const row of p.detail.relations?.requires ?? []) if (row.item === item.id) local.push({ kind: 'external', id: row.target.item, plan: row.target.plan, status: row.observed?.status ?? null });
  return local;
}

/**
 * The expanded facts of one task, each labelled, and their plain text. Reason,
 * next step and wait for a reported blocker; recorded prerequisites (with what "none recorded"
 * means behind ⓘ); Unlocks next; group; assignee (or "Not recorded"); every distinct report.
 */
function rowFacts(p: Paint, row: ProgressRow) {
  const { item } = row;
  const locale = p.env.locale;
  const dl = testid(el('dl', 'ap-rfacts'), `task-facts-${item.id}`), report = el('dl', 'ap-rfacts');
  let into = dl;
  const text: [string, string][] = [];
  const add = (term: string | Node, value: Node | string, plain: string, id?: string) => {
    const pair = el('div');
    const dt = el('dt');
    dt.append(term);
    const dd = el('dd');
    if (id) testid(dd, id);
    dd.append(value);
    pair.append(dt, dd);
    into.append(pair);
    // A term with an ⓘ copies as its own word, never the explanation's text.
    text.push([typeof term === 'string' ? term : (term as HTMLElement).dataset?.term ?? '', plain]);
    return dd;
  };
  text.push([say('Status', locale), row.state ? say(STATE_WORD[row.state], locale) : statusLabel(item.status, locale)]);
  const child = childRowFact(p, item.id);
  if (child) add(child.label, child.value, child.value, `list-child-fact-${item.id}`);
  // Reported blocker details: the same facts and hooks as before, now in the row.
  if (item.status === 'blocked') {
    const b = item.reportedBlocker;
    const reported = b?.state === 'reported' ? b : null;
    dl.dataset.details = b ? b.state : 'unknown';
    testid(dl, `needs-you-facts-${item.id}`);
    const unknown = (dd: HTMLElement, is: boolean) => { if (is) { dd.dataset.unknown = ''; dd.classList.add('ap-ny-unknown'); } };
    if (b?.state === 'invalid') unknown(add(say('Details', locale), say('Reported details couldn’t be read', locale), say('Reported details couldn’t be read', locale), `needs-you-details-${item.id}`), true);
    else {
      unknown(add(say('Reason', locale), reported?.reason ?? say('Unknown', locale), reported?.reason ?? say('Unknown', locale), `needs-you-reason-${item.id}`), !reported?.reason);
      unknown(add(say('Next step', locale), reported?.nextAction ?? say('Unknown', locale), reported?.nextAction ?? say('Unknown', locale), `needs-you-next-${item.id}`), !reported?.nextAction);
    }
    const wait = blockedWaitLabel(item, p.detail, p.env);
    add(say('Reported wait', locale), wait, wait.textContent ?? '', `needs-you-wait-${item.id}`).append(' · ', categoryTag(item, locale));
  }
  const intent = p.intent?.tasks.get(item.id);
  if (intent) {
    const lines = intent.state === 'waiting' ? [say(intent.label ? 'Waiting for a matching dispatch. This handoff has not assigned a sub-agent.' : 'Waiting for the next sub-agent the coordinator starts. No work has started, and no sub-agent is assigned yet.', locale)]
      : [say(REFUSAL_COPY[intent.reason], locale), say('The coordinator can plan the handoff again for the current plan, or link the task to a session.', locale)];
    const holder = el('span', 'ap-intent-fact');
    for (const line of lines) holder.append(el('span', '', line));
    if (intent.label) holder.append(el('bdi', '', intent.label));
    add(say('Sub-agent handoff', locale), holder, [...lines, intent.label ?? ''].join(' ').trim(), `delegation-fact-${item.id}`).dataset.intent = intent.state;
  }
  // Needs first: every recorded prerequisite in recorded order, including done ones.
  const prereqs = prerequisitesOf(p, item);
  const needsTerm = el('span', 'ap-rfacts-term');
  needsTerm.dataset.term = say('Needs first', locale);
  needsTerm.append(say('Needs first', locale), info(`${p.plan.key}|needs|${item.id}`, say('About prerequisites of {title}', locale, { title: item.title }), [say('Only prerequisites an agent recorded are listed. Others may not be recorded, so “No prerequisites recorded” doesn’t mean there are none.', locale), say('A blocked task doesn’t mean anyone must act; it stays blocked until an agent reports otherwise.', locale)]));
  if (!prereqs.length) {
    const label = p.detail.relations === null || p.detail.relations?.coverage === 'partial' ? say('Prerequisite task unavailable', locale) : say('No prerequisites recorded', locale);
    into = report; add(needsTerm, el('span', 'ap-ready-none', label), label); into = dl;
  }
  else {
    const ul = el('ul', 'ap-ready-deps');
    ul.setAttribute('aria-label', say('Prerequisites of {title}', locale, { title: item.title }));
    for (const pr of prereqs) ul.append(prerequisiteRow(p.plan, pr, p.env));
    add(needsTerm, ul, prereqs.map((pr) => pr.kind === 'external' ? `${externalTaskLabel(p.env, p.plan.sourceId, pr.plan, pr.id)} (${pr.status ? statusLabel(pr.status, locale) : say('Unknown', locale)})`
      : pr.kind === 'task' ? `${pr.title} (${statusLabel(pr.status, locale)})` : pr.kind === 'not-task' ? `${pr.title} (${say('a group', locale)})` : p.env.hideIdentifiers ? say('Prerequisite task unavailable', locale) : `${pr.id} (${say('unavailable', locale)})`).join('; '));
  }
  if (p.entries.get(item.id)?.incomplete) dl.append(el('p', 'ap-doc-warn', say('A recorded prerequisite is unavailable, so this task can’t be shown as ready.', locale)));
  // Unlocks next: tasks whose last unfinished recorded prerequisite this is (if it were reported done).
  const facts = p.dependencyTasks?.get(item.id);
  const unlocks = [...facts?.unlocksNext ?? []].map((id) => p.byId.get(id)).filter((i): i is ItemView => !!i);
  const external = facts?.externalUnlocks?.map(u => externalTaskLabel(p.env, p.plan.sourceId, u.plan, u.item)) ?? [];
  if (unlocks.length || external.length) {
    const ul = el('ul', 'ap-ready-deps');
    ul.setAttribute('aria-label', say('Tasks {title} would unlock', locale, { title: item.title }));
    for (const u of unlocks) { const li = el('li', 'ap-ready-dep'); li.append(quietGlyph(u.status, locale), navLink(p.plan, u.id, u.title, say('Show task: {title}', locale, { title: u.title })), el('span', 'ap-sr', statusLabel(u.status, locale))); ul.append(li); }
    for (const key of external) ul.append(testid(el('li', 'ap-ready-dep', key), `external-unlock-${item.id}`));
    const term = el('span', 'ap-rfacts-term');
    term.dataset.term = say('Unlocks', locale);
    term.append(say('Unlocks', locale), info(`${p.plan.key}|unlocks|${item.id}`, say('About what {title} unlocks', locale, { title: item.title }), say('If this task is reported done, each task listed would have every recorded prerequisite done. From recorded prerequisites only; not permission to start.', locale)));
    add(term, ul, [...unlocks.map((u) => u.title), ...external].join('; '));
  }
  // Group context (attention order shows tasks outside their hierarchy).
  if (item.parentId) {
    const parent = p.byId.get(item.parentId);
    add(say('Group', locale), parent ? parent.title : say('Parent group unavailable', locale), parent ? parent.title : say('Parent group unavailable', locale));
  }
  // Assignee: recorded assignment only; a link is context, never an assignment.
  const state = (id: string) => (p.trusted ? liveLabel(coverageFor(id, p.plan.directory, p.env.live), locale).label : say('from another OpenCode setup', locale));
  const who = assignment({ assigneeSessionId: item.assigneeSessionId ?? null }, p.compareSession, p.plan.sourceId, p.env.boundSource);
  const discoveryLabels = { en: ['Discovered while working on', 'Work discovered'], ru: ['Обнаружено при работе над задачей', 'Обнаруженные задачи'], 'zh-CN': ['源自任务', '发现的任务'] }[locale];
  const origin = item.discoveredFrom && p.byId.get(item.discoveredFrom);
  if (origin && origin.kind === 'task') add(discoveryLabels[0], origin.title, origin.title, `task-origin-${item.id}`);
  const discoveries = item.kind === 'task' && p.discoveries.get(item.id)?.join(', ');
  if (discoveries) add(discoveryLabels[1], discoveries, discoveries, `task-discoveries-${item.id}`);
  const linked = item.assigneeSessionId ? [] : [...new Set(p.detail.links.filter((l) => l.itemIds.includes(item.id)).map((l) => l.sessionId))];
  // No recorded assignee and no linked session: nothing to say, so the line is omitted.
  if (who.kind === 'none') {
    if (linked.length) {
      const dd = add(say('Assignee', locale), say('Not recorded', locale), say('Not recorded', locale), `task-assignee-${item.id}`);
      dd.dataset.assignment = 'none';
      const holder = testid(el('span', 'ap-ready-links'), `readiness-link-${item.id}`);
      for (const id of linked) { const line = el('span', 'ap-ready-who'); line.dataset.session = id; line.append(say('Linked to ', locale), el('b', '', p.label(id, 'instrumental')), say(' · {state} (no recorded assignment)', locale, { state: state(id) })); holder.append(line); }
      dd.append(holder);
      text[text.length - 1][1] += say('; linked to {names} (no recorded assignment)', locale, { names: linked.map(id => p.label(id, 'instrumental')).join(', ') });
    }
  } else {
    const name = who.kind === 'selected' ? say('the selected session', locale) : p.label(who.sessionId);
    const holder = testid(el('span', 'ap-ready-who'), `readiness-assignee-${item.id}`);
    holder.append(el('b', '', who.kind === 'selected' ? say('The selected session', locale) : name), who.kind === 'other' ? ` · ${state(who.sessionId)}` : '');
    const dd = add(say('Assignee', locale), holder, holder.textContent ?? '', `task-assignee-${item.id}`);
    dd.dataset.assignment = who.kind;
    // Not part of the copied facts: it is a passing reading, not something reported.
    const running = p.assignmentLines.get(item.id)?.running;
    if (running) dl.append(latestFact(running, p.env));
  }
  into = report;
  if (item.status === 'working') { const e = elapsedLabel(p.plan, item, p.detail, p.env); if (e) { testid(e, `task-elapsed-${item.id}`); add(say('Reported working', locale), e, e.textContent ?? ''); } }
  // Provenance: blocker-detail authorship and each distinct task report, joined only when the
  // recorded tuples (mode, reporter, attributed session) are the same, never by name alone.
  const lines: { parts: ReportParts; report?: string; blocker?: string }[] = [];
  const b = item.status === 'blocked' && item.reportedBlocker?.state === 'reported' ? item.reportedBlocker : null;
  const reports = reportsFor(item.id, p.detail.contributions);
  const describe = (mode: string, reporter: string, attributed: string) => shortReportPhrase(mode, reporter, attributed, p.label, locale);
  let joined = false;
  if (b) {
    const same = reports.find((r) => r.mode === b.mode && r.reporterSessionId === b.reporterSessionId && r.attributedSessionId === b.attributedSessionId);
    if (same && reports.length === 1) { lines.push({ parts: reportParts('Details and task {report}', locale, { report: describe(b.mode, b.reporterSessionId, b.attributedSessionId) }), report: same.mode, blocker: b.mode }); joined = true; }
    else lines.push({ parts: reportParts('Details {report}', locale, { report: describe(b.mode, b.reporterSessionId, b.attributedSessionId) }), blocker: b.mode });
  }
  // One short "Reported by" line. Only when blocker details carry their own provenance do the lines
  // keep their "Details" and "Task" prefixes, which then say which report each one is.
  const plain = !b;
  if (!joined) for (const r of reports) lines.push({ parts: plain
    ? railReport(r.mode, r.reporterSessionId, r.attributedSessionId, p.label, locale)
    : reportParts('Task {report}', locale, { report: describe(r.mode, r.reporterSessionId, r.attributedSessionId) }), report: r.mode });
  const unknownMode = !reports.length && item.reporterSessionId;
  if (unknownMode) lines.push({ parts: reportParts(plain ? '{name} · report mode unavailable' : 'Last reported by {name} · report mode unavailable',
    locale, { name: [reportName(p.label(unknownMode, plain ? undefined : 'genitive'))] }), report: 'reporter' });
  if (lines.length) {
    const holder = el('span', 'ap-rfacts-lines');
    const copy = lines.map(l => {
      const s = el('span');
      s.append(...l.parts);
      if (l.report) s.dataset.report = l.report;
      if (l.blocker) { testid(s, `needs-you-source-${item.id}`); s.dataset.blockerReport = l.blocker; }
      holder.append(s);
      return s.textContent;
    });
    // Whose words a blocker's reason and next step are belongs beside them.
    if (b) into = dl;
    add(say(!plain ? 'Reported' : unknownMode ? 'Last reported by' : 'Reported by', locale), holder, copy.join('; '));
    into = report;
  }
  if (p.who && p.who.filter.kind !== 'all' && row.visibility === 'match') add(say('Participant', locale), reasonsLine(item, p.who, locale), relationsOf(p.who.index, item.id, p.who.filter).map((r) => say(RELATION_TEXT[r], locale)).join('; ') || say('No participant recorded', locale));
  return { dl, report, text };
}

const REFUSAL_COPY: Record<IntentRefusal, CopyKey> = {
  changed: 'Not applied: the plan changed after the handoff was planned.', structure: 'Not applied: the plan’s task structure changed.',
  closed: 'Not applied: the plan was closed.', assignment: 'Not applied: the task’s assignment changed.',
  unverified: 'Not applied: the change couldn’t be checked.', other: 'Not applied: the progress service refused it.',
};

/**
 * The faint waiting-delegation line under a task title, part of the row's summary (so a collapsed
 * row reads it with the title). Display only: never a status, assignment, activity or control.
 */
function intentNote(p: Paint, itemId: string) {
  const intent = p.intent?.tasks.get(itemId);
  if (!intent) return null;
  const waiting = intent.state === 'waiting';
  const line = testid(el('span', 'ap-intent'), waiting ? ATTENTION_HOOKS.pending : ATTENTION_HOOKS.refused);
  line.dataset.intent = intent.state;
  if (!waiting) { line.dataset.reason = intent.reason; line.append(icon('warning')); }
  const text = el('span', 'ap-intent-text', say(waiting ? intent.label ? 'Waiting for sub-agent handoff' : 'Next sub-agent will take this' : 'Sub-agent handoff refused', p.env.locale));
  if (intent.label) text.append(' · ', el('bdi', '', intent.label));
  line.append(text);
  return line;
}

/** One canonical task row: `li[item-ID]` (the programmatic target) and its expandable facts. */
export function taskRow(p: Paint, row: ProgressRow, children: HTMLElement | null = null): HTMLLIElement {
  const { item } = row;
  const li = testid(el('li', 'ap-trow-li'), `item-${item.id}`);
  li.dataset.status = item.status;
  if (row.state) li.dataset.state = row.state;
  if (p.proj.filtered) li.dataset.focus = row.visibility;
  if (row.visibility === 'hidden') li.hidden = true;
  // A named, programmatically focusable destination for in-detail navigation (not a tab stop).
  li.tabIndex = -1;
  const details = testid(el('details', 'ap-group ap-trow'), `item-toggle-${item.id}`);
  // A task with children (plan order) starts open, like a branch; a plain row starts closed.
  details.open = !!children;
  const summary = el('summary', 'ap-trow-line');
  const mark = statusMark(row.state ?? item.status, { className: 'ap-glyph', locale: p.env.locale });
  const main = el('span', 'ap-trow-main');
  main.append(el('span', 'ap-trow-title', item.title));
  summary.append(mark, main);
  if (row.visibility === 'retained') main.append(el('span', 'ap-context', say('kept in view', p.env.locale)));
  else if (row.visibility === 'context') main.append(el('span', 'ap-context', say('shown for context', p.env.locale)));
  // The whole line is the control (a native summary: pointer, Enter and Space), so it has no chevron.
  const note = intentNote(p, item.id);
  if (note) main.append(note);
  const child = childRowFact(p, item.id);
  if (child) main.append(testid(el('span', 'ap-child-progress', `${child.label}: ${child.value}`), `list-child-plan-${item.id}`));
  if (item.status === 'blocked' && item.reportedBlocker?.state === 'invalid') main.append(testid(warningLine(say('Reported details couldn’t be read', p.env.locale), 'warning', 'span'), `task-blocker-warning-${item.id}`));
  const badge = assigneeBadge(p, item);
  summary.append(timeBar(p, item), rowMeta(p, row));
  if (badge) summary.append(badge);
  // The facts exist only while the row is open: a collapsed row (and its focused canonical `li`)
  // reads as its line alone (status, title, time/wait/readiness word), never the expanded facts or
  // their ⓘ explanations. Built fresh on open (this paint's controls), removed on close.
  const body = el('div', 'ap-trow-body');
  const fill = () => {
    if (!details.open) { disposeInfoWithin(body); body.replaceChildren(); return; }
    if (body.childNodes.length) return;
    const { dl, report } = rowFacts(p, row);
    if (dl.childNodes.length) body.append(dl);
    // Who said so, what is not recorded and exact times: the same for most tasks, so they wait for a reader who asks.
    if (!report.childNodes.length && !p.taskHistory) return;
    const more = testid(el('details', 'ap-trow-report'), `task-report-${item.id}`), title = el('summary', '', { en: 'About this report', ru: 'Об этом отчёте', 'zh-CN': '关于此报告' }[p.env.locale]);
    title.prepend(icon('chevron-down'));
    more.append(title);
    if (report.childNodes.length) more.append(report);
    if (p.taskHistory) button(more, `task-history-${item.id}`, { en: 'Task report history', ru: 'История отчётов по задаче', 'zh-CN': '任务报告历史' }[p.env.locale], () => p.taskHistory!(item.id), 'ghost');
    body.append(more);
  };
  details.addEventListener('toggle', fill);
  fill();
  details.append(summary, body);
  if (children) details.append(children);
  li.append(details);
  return li;
}

/** Plan order: the recorded hierarchy (groups with their counts), each task its one canonical row. */
export function treeRow(p: Paint, node: ItemNode, branches: TaskProjection['branches']): HTMLLIElement {
  const { item } = node;
  const row = p.proj.rows.get(item.id) ?? { item, state: null, section: null, visibility: 'match' as const };
  const kids = node.children.length ? el('ul', 'ap-tree') : null;
  for (const c of node.children) kids!.append(treeRow(p, c, branches));
  if (item.kind === 'task') {
    const li = taskRow(p, row, kids);
    if (kids) { const b = branches.get(item.id); if (b) branchCounts(li, b, p.plan.lifecycle, p.env.locale); }
    return li;
  }
  const li = testid(el('li', 'ap-trow-li'), `group-${item.id}`);
  li.dataset.status = item.status;
  if (p.proj.filtered) li.dataset.focus = row.visibility;
  if (row.visibility === 'hidden') li.hidden = true;
  const b = branches.get(item.id);
  if (b) Object.assign(li.dataset, { working: String(b.working), blocked: String(b.blocked) });
  const details = testid(el('details', 'ap-group ap-tgroup'), `group-toggle-${item.id}`);
  details.open = true;
  const summary = el('summary');
  summary.append(el('span', 'ap-grow', item.title));
  details.append(summary);
  if (kids) details.append(kids);
  li.append(details);
  if (b) branchCounts(li, b, p.plan.lifecycle, p.env.locale);
  return li;
}

/** Filter exclusion and disclosure folding are distinct from full descendant progress. */
function branchCounts(li: HTMLElement, counts: NonNullable<ReturnType<TaskProjection['branches']['get']>>, lifecycle: PlanView['lifecycle'], locale: InterfaceLanguage) {
  const details = li.querySelector<HTMLDetailsElement>(':scope > details');
  const summary = details?.querySelector(':scope > summary');
  if (!details || !summary) return;
  Object.assign(li.dataset, { working: String(counts.working), blocked: String(counts.blocked), filterHidden: String(counts.hidden) });
  summary.append(el('span', 'ap-count', counts.total ? `${displayCount(counts.done, locale)}/${displayCount(counts.total, locale)}` : ''));
  if (counts.working || counts.blocked) {
    const progress = el('span', 'ap-branch');
    if (lifecycle !== 'active') progress.append(say('Last reported: ', locale));
    if (counts.working) { const s = el('span', '', say('{n} in progress', locale, { n: counts.working })); s.dataset.k = 'working'; progress.append(s); }
    if (counts.blocked) { const s = el('span', '', say('{n} blocked', locale, { n: counts.blocked })); s.dataset.k = 'blocked'; progress.append(s); }
    summary.append(progress);
  }
  const line = el('span', 'ap-branch ap-muted');
  summary.append(line);
  const update = () => {
    const folded = details.open ? 0 : counts.rows - counts.hidden;
    li.dataset.folded = String(folded);
    const parts = [];
    if (counts.hidden) parts.push(say('{tasks} hidden by filters', locale, { tasks: taskCount(counts.hidden, locale) }));
    if (counts.context) parts.push(say('{tasks} shown for context', locale, { tasks: taskCount(counts.context, locale) }));
    if (folded) parts.push(say('{tasks} folded', locale, { tasks: taskCount(folded, locale) }));
    line.textContent = parts.join(' · ');
    line.hidden = !parts.length;
  };
  details.addEventListener('toggle', update);
  update();
}
