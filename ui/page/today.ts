// "Today" in the board's place: what one day finished, what is moving now and what is stuck or waits for the person, across
// every project (docs/ui/board.md, Today). Read-only. The board's search, filters and selection are not touched.
import type { TodayPlan, TodayWorking } from '../../shared/today.ts';
import { age, button, el, markLineStarts, testid } from '../shared/components.ts';
import { recovers } from '../shared/focus-handoff.ts';
import { clockTime, formatCount } from '../shared/format.ts';
import { resolveLanguage } from '../shared/i18n.ts';
import { needsYouTotal, scopeInbox } from '../shared/inbox.ts';
import { categoryTag, inboxCopy, waitLabel } from '../shared/inbox-view.ts';
import { sessionLabel } from '../shared/live.ts';
import type { InboxRowView } from '../shared/model.ts';
import { loadingBlock } from '../shared/notices.ts';
import { icon, statusMark, warningLine } from '../shared/primitives.ts';
import { quietDays } from '../shared/quiet-plans.ts';
import { info } from '../shared/reading-ui.ts';
import { ALL, placeOf } from '../shared/scope.ts';
import type { Handoff, ViewContext } from '../shared/view-context.ts';
import { frame, ownerOf, type Ui } from './board-state.ts';
import { todayCopy, type TodayCopy, type TodaySummary } from './today-copy.ts';
import { dayRange, TodayReading, type Day, type DayReading, type TodayScope } from './today-reading.ts';

/** `shown`: how many entries of a list are shown, once the reader asked for more than the first ones. */
interface Open { owner: string; day: Day; quiet: boolean; shown: Map<string, number>; note: 'gone' | 'unread' | null }
let open: Open | null = null;
const reading = new TodayReading({
  service: current => frame ? frame.service(current) : { serviceRequest: () => Promise.reject(new Error('Retired read')) },
  changed: () => frame?.invalidate(),
});

/** Entries of one list, and finished tasks of one plan, shown at first. */
const SHOWN = 20, TASKS = 5;
/** Entries one press adds, so that a very long list never comes at once. */
const STEP = 200;

export const todayOffered = (vc: ViewContext<Ui>) => vc.health?.planToday === 1 && !!vc.read?.binding.verified && vc.read.binding.sourceId !== null;
export const showingToday = (vc: ViewContext<Ui>) => !!open && todayOffered(vc) && open.owner === ownerOf(vc);
/** Whether this visit still stands: a plan is opened from it only then. */
export const todayVisit = () => { const visit = open; return () => !!visit && open === visit; };
export const todayEntry = (vc: ViewContext<Ui>) => { const t = copyOf(vc); return { label: t.entry, description: t.hint }; };
const copyOf = (vc: ViewContext<Ui>) => todayCopy(resolveLanguage('auto', vc.env.locale));

function scopeOf(vc: ViewContext<Ui>): TodayScope {
  const { storeId, binding } = vc.read!;
  return { owner: ownerOf(vc), storeId, binding, source: binding.sourceId! };
}
export function openToday(vc: ViewContext<Ui>) {
  open = { owner: ownerOf(vc), day: 'today', quiet: false, shown: new Map(), note: null };
  reading.read(scopeOf(vc), 'today');
  vc.handoff({ to: 'today-heading' });
  vc.setUi({});
}
export function closeToday() { open = null; reading.retire(); }
/** The frame's ordinary refresh: the only thing that reads the day again. */
export function refreshToday(vc: ViewContext<Ui>) { if (showingToday(vc)) reading.read(scopeOf(vc), open!.day); }
export function retireToday(reason: 'reset' | 'hidden' | 'dispose') {
  if (reason === 'dispose') closeToday();
  if (reason === 'hidden') reading.retire(); else reading.reset();
}

export interface TodayActions {
  leave: () => void;
  /** Opens a plan, at a task when one is given. Null: it was opened. */
  open: (ref: { source: string; plan: string }, task: { id: string; title: string } | null) => Promise<'gone' | 'unread' | null>;
}

/** What the screen says, from what was read. The inbox rows and their counts are the Needs you button's own. */
export function todayModel(vc: ViewContext<Ui>, day: DayReading | null) {
  const inbox = vc.inbox && scopeInbox(vc.inbox.model, null, !vc.failure, vc.inbox.device, vc.inbox.storeId);
  const plans = day?.plans ?? [];
  const last = (p: TodayPlan) => [p.closed?.at ?? '', ...p.finished.map(t => t.at ?? '')].reduce((a, b) => a > b ? a : b);
  const finished = plans.filter(p => p.closed || p.finished.length || p.finishedMore).map(p => ({ p, last: last(p) })).sort((a, b) => a.last < b.last ? 1 : a.last > b.last ? -1 : 0).map(x => x.p);
  const since = (w: { p: TodayPlan; t: TodayWorking }) => w.t.at ?? w.p.reportedAt;
  const all = plans.flatMap(p => p.working.map(t => ({ p, t }))).sort((a, b) => since(a) < since(b) ? 1 : since(a) > since(b) ? -1 : 0);
  const isQuiet = (p: TodayPlan) => quietDays(p, vc.env.now) !== null;
  const exact = !!day?.complete;
  const quietCount = plans.filter(isQuiet).reduce((n, p) => n + p.working.length + p.workingMore, 0);
  const ready = inbox?.model.availability === 'ready';
  const summary: TodaySummary = {
    tasks: { n: plans.reduce((n, p) => n + p.finishedCount, 0), exact }, plans: { n: plans.filter(p => p.closed).length, exact },
    moving: { n: plans.reduce((n, p) => n + p.working.length + p.workingMore, 0), exact }, quiet: quietCount,
    waiting: ready ? needsYouTotal(inbox.model, null) ?? { n: 0, exact: inbox.model.complete } : null,
    blocked: ready ? { n: inbox.model.counts.alsoBlocked, exact: inbox.model.complete } : null,
  };
  return {
    finished, moving: all.filter(w => !isQuiet(w.p)), quiet: all.filter(w => isQuiet(w.p)), quietCount,
    /** Plans with more tasks in progress than were sent. */
    movingMore: plans.filter(p => p.workingMore > 0), inbox, summary,
  };
}

function dateLabel(day: Day, locale: string) {
  return new Intl.DateTimeFormat(locale || undefined, { weekday: 'long', month: 'long', day: 'numeric' }).format(new Date(dayRange(day).start));
}
const headingOf = (root: HTMLElement) => root.querySelector<HTMLElement>('[data-testid="today-heading"]');

export function todayView(vc: ViewContext<Ui>, act: TodayActions): HTMLElement {
  keepPlace();
  const state = open!, locale = resolveLanguage('auto', vc.env.locale), t = todayCopy(locale), { env } = vc;
  const day = reading.of(state.day), model = todayModel(vc, day), number = (n: number) => formatCount(n, locale);
  const repaint = () => vc.setUi({});
  const section = testid(el('section', 'ap-section ap-knowledge ap-today'), 'today');
  section.dataset.day = state.day;
  const heading = testid(el('h2', 'ap-region-h', state.day === 'today' ? t.today : t.yesterday), 'today-heading');
  heading.id = 'ap-today-h'; heading.tabIndex = -1;
  section.setAttribute('aria-labelledby', heading.id);
  heading.dataset.handoffName = heading.textContent!;
  heading.append(testid(el('span', 'ap-note', ` · ${dateLabel(state.day, env.locale)}`), 'today-date'));
  const head = el('div', 'ap-row ap-knowledge-head'), tools = el('div', 'ap-knowledge-tools');
  const days = testid(el('div', 'ap-surface-view-switch'), 'today-days');
  days.setAttribute('role', 'group'); days.setAttribute('aria-label', t.days);
  for (const choice of ['today', 'yesterday'] as const) {
    button(days, `today-day-${choice}`, t[choice], () => {
      if (open !== state || state.day === choice) return;
      state.day = choice; state.note = null;
      for (const key of state.shown.keys()) if (key === 'finished' || key.startsWith('plan:')) state.shown.delete(key);
      reading.read(scopeOf(vc), choice);
      repaint();
    }, state.day === choice ? 'outline' : 'ghost').querySelector('button')!.setAttribute('aria-pressed', String(state.day === choice));
  }
  tools.append(days);
  button(tools, 'today-back', t.back, act.leave, 'ghost');
  head.append(heading, info('today', t.about, t.help), tools);
  section.append(head);

  const note = (id: string, text: string) => section.append(testid(el('p', 'ap-note', text), id));
  const retry = (id: string, text: string) => {
    const line = testid(warningLine(text, 'warning', 'div'), id);
    const landing: Handoff = { heading: headingOf, notice: (_h, language = locale) => todayCopy(language).again };
    recovers(button(line, 'today-retry', t.retry, () => { vc.handoff(landing); reading.read(scopeOf(vc), state.day); }, 'outline'), landing);
    section.append(line);
  };
  if (state.note) section.append(testid(warningLine(t[state.note]), 'today-note'));
  if (!day) {
    if (reading.failure) retry('today-failed', t.failed); else section.append(loadingBlock(locale));
  } else {
    section.append(testid(el('p', 'ap-today-summary', t.summary(model.summary)), 'today-summary'));
    if (reading.failure) retry('today-stale', t.stale);
    if (!day.complete) section.append(testid(warningLine(t.incomplete), 'today-incomplete'));
    if (vc.ui.search || vc.ui.archived || Object.values(vc.ui.filters).some(v => v !== ALL)) note('today-everywhere', t.everywhere);
    if (day.otherSources) note('today-elsewhere', t.elsewhere);
  }

  const place = (source: string, sessionId: string, directory: string) => placeOf({ sourceId: source, ownerSessionId: sessionId, directory }, vc.live, env.boundSource, locale).projectLabel;
  const source = scopeOf(vc).source;
  const projectOf = (p: TodayPlan) => place(source, p.sessionId, p.directory);
  const known = new Map(vc.read!.plans.map(p => [p.key, p]));
  const link = (id: string, key: string, text: string, name: string, ref: { source: string; plan: string }, task: { id: string; title: string } | null, className = 'ap-link') => {
    const b = testid(el('button', className, text), id);
    b.type = 'button'; b.dataset.focusKey = key; b.setAttribute('aria-label', name);
    b.addEventListener('click', () => {
      if (open !== state) return;
      state.note = null;
      void act.open(ref, task).then(result => { if (result && open === state) { state.note = result; frame?.invalidate(); } });
    });
    return recovers(b, { current: () => open === state, heading: headingOf, notice: (_h, language = locale) => todayCopy(language).left });
  };
  const openName = inboxCopy(locale).open;
  /** One row: the mark, the task and what is said about it. `anchor` finds the row again in the next paint. */
  const row = (anchor: string, mark: Parameters<typeof statusMark>[0], title: HTMLElement, ...facts: (Node | string)[]) => {
    const li = testid(el('li', 'ap-knowledge-item'), 'today-row'), main = el('div', 'ap-knowledge-main');
    li.dataset.anchor = anchor;
    const line = el('div', 'ap-meta ap-today-facts');
    facts.forEach(f => { const part = el('span'); part.append(f); line.append(part); });
    main.append(title); if (facts.length) { main.append(line); markLineStarts(line); }
    li.append(statusMark(mark, { locale }), main);
    return li;
  };
  const list = (id: string, label: string) => { const ul = testid(el('ul', 'ap-knowledge-list'), id); ul.setAttribute('aria-label', label); return ul; };
  /** The first entries, and one control that shows the rest in place and goes on at the first of them. */
  const some = <T>(all: readonly T[], first: number, box: HTMLElement, ul: HTMLElement, id: string, key: string, draw: (entry: T) => HTMLElement) => {
    const most = state.shown.get(key) ?? first;
    ul.dataset.listKey = key;
    for (const entry of all.slice(0, most)) ul.append(draw(entry));
    box.append(ul);
    if (all.length <= most) return;
    const more = button(box, id, all.length <= most + STEP ? t.all(number(all.length)) : t.next(number(STEP)), () => {
      if (open !== state) return;
      state.shown.set(key, most + STEP);
      vc.handoff({ quiet: true, heading: root => { const next = root.querySelector<HTMLElement>(`[data-list-key="${CSS.escape(key)}"]`)?.children[most] as HTMLElement | undefined; if (next) next.tabIndex = -1; return next ?? null; } });
      repaint();
    }, 'ghost');
    more.dataset.focusKey = key;
  };
  const part = (id: string, title: string, aside = '') => {
    const box = testid(el('section', 'ap-section'), `today-${id}`), h = el('h3', '', title);
    h.id = `ap-today-${id}-h`; box.setAttribute('aria-labelledby', h.id);
    if (aside) h.append(el('span', 'ap-note', ` · ${aside}`));
    box.append(h);
    return box;
  };
  const empty = (box: HTMLElement, id: string, text: string, sure: boolean) => box.append(testid(el('p', 'ap-note ap-today-empty', sure ? text : t.maybeNone), id));
  const group = (box: HTMLElement, text: string) => box.append(el('h4', 'ap-knowledge-group', text));

  const parts = el('div', 'ap-knowledge-parts');
  if (day) {
    // 1. What the day finished, by plan.
    const box = part('finished', t.finished);
    if (!model.finished.length) empty(box, 'today-finished-empty', state.day === 'today' ? t.noneToday : t.noneYesterday, day.complete);
    else some(model.finished, SHOWN, box, list('today-finished-plans', t.finished), 'today-all-finished', 'finished', finishedPlan);
    parts.append(box);
  }
  const nowParts = el('div', 'ap-today-now');
  if (day) {
    // 2. What is in progress now, whichever day is chosen.
    const box = part('moving', t.moving, t.now);
    const work = ({ p, t: task }: { p: TodayPlan; t: TodayWorking }) => {
      const who = [task.agent, task.sessionId && sessionLabel(task.sessionId, vc.live, locale, undefined, env.hideIdentifiers)].filter(x => !!x) as string[];
      return row(`moving:${p.plan}/${task.id}`, 'working', link('today-task', `moving:${p.plan}/${task.id}`, task.title, openName(task.title, p.title), { source, plan: p.plan }, task),
        p.title, projectOf(p), ...(who.length ? who : [t.unknownWho]), age(task.at ?? p.reportedAt, env, task.at ? t.reported : t.planReported));
    };
    if (!model.moving.length && !model.quiet.length) empty(box, 'today-moving-empty', t.noneMoving, day.complete);
    if (model.moving.length) some(model.moving, SHOWN, box, list('today-moving-tasks', t.moving), 'today-all-moving', 'moving', work);
    for (const p of model.movingMore) {
      const line = el('p', 'ap-note'); line.append(`${p.title} · ${projectOf(p)} · `, link('today-moving-more', p.plan, t.more(number(p.workingMore)), `${t.openPlan(p.title)}: ${t.more(number(p.workingMore))}`, { source, plan: p.plan }, null));
      box.append(line);
    }
    if (model.quiet.length) {
      const shown = state.quiet, title = el('h4', 'ap-knowledge-group'), body = el('div');
      const toggle = testid(el('button', 'ap-fold-toggle'), 'today-quiet-toggle');
      toggle.type = 'button'; body.id = 'ap-today-quiet'; body.hidden = !shown;
      toggle.setAttribute('aria-expanded', String(shown)); toggle.setAttribute('aria-controls', body.id);
      toggle.append(icon('chevron-down'), el('span', '', t.quiet(model.quietCount)));
      toggle.addEventListener('click', () => { state.quiet = !shown; repaint(); });
      title.append(toggle);
      if (shown) some(model.quiet, SHOWN, body, list('today-quiet-tasks', t.quiet(model.quietCount)), 'today-all-quiet', 'quiet', work);
      box.append(title, body);
    }
    nowParts.append(box);
  }
  nowParts.append(stuck());
  parts.append(nowParts);
  section.append(parts);
  return section;

  function finishedPlan(p: TodayPlan) {
    const li = testid(el('li', 'ap-today-plan'), 'today-plan'), ref = { source, plan: p.plan };
    li.dataset.plan = p.plan; li.dataset.anchor = `plan:${p.plan}`;
    const top = el('div', 'ap-today-plan-head');
    top.append(link('today-plan-open', p.plan, p.title, `${t.openPlan(p.title)}, ${projectOf(p)}`, ref, null, 'ap-link ap-today-title'), el('span', 'ap-note', projectOf(p)));
    if (p.closed && p.lifecycle !== 'active') top.append(testid(el('span', 'ap-today-closed', t.closed[p.lifecycle](clockTime(Date.parse(p.closed.at), env.locale))), 'today-closed'));
    if (p.cleanup.state === 'archived') top.append(testid(el('span', 'ap-today-tag', t.archived), 'today-archived'));
    li.append(top);
    if (p.finished.length) {
      some(p.finished, TASKS, li, list('today-finished-tasks', p.title), 'today-all-tasks', `plan:${p.plan}`, task => {
        const anchor = `finished:${p.plan}/${task.id}`, mark = task.now === 'done' ? 'done' : task.now === 'skipped' ? 'skipped' : 'pending';
        const at = task.at === null ? t.unknownTime : clockTime(Date.parse(task.at), env.locale);
        const item = row(anchor, mark, link('today-task', anchor, task.title, openName(task.title, p.title), ref, task.now === 'removed' ? null : task), ...(task.now === 'done' ? [] : [t.since[task.now]]));
        item.append(testid(el('span', 'ap-knowledge-count', at), 'today-time'));
        return item;
      });
    }
    if (p.finishedMore) li.append(link('today-finished-more', p.plan, t.more(number(p.finishedMore)), `${t.openPlan(p.title)}: ${t.more(number(p.finishedMore))}`, ref, null));
    return li;
  }
  /** 3. The Needs you read as it is: its rows, its rule, its hidden rows and its limits. */
  function stuck() {
    const box = part('stuck', t.stuck, t.now), m = model.inbox?.model, words = inboxCopy(locale);
    if (!m) { box.append(loadingBlock(locale)); return box; }
    if (m.availability !== 'ready') { box.append(testid(warningLine(m.availability === 'unverified' ? words.unverified : m.availability === 'invalid' ? words.invalid : words.unsupported, 'info'), 'today-stuck-unavailable')); return box; }
    if (!m.needsYou.length && !m.alsoBlocked.length) empty(box, 'today-stuck-empty', t.noneStuck, m.complete);
    const wait = (r: InboxRowView) => {
      const anchor = `stuck:${r.plan}/${r.task.id}`, plan = known.get(r.planKey) ?? null, seen = day?.plans.find(p => p.plan === r.plan);
      const project = plan ? place(plan.sourceId, plan.ownerSessionId, plan.directory) : seen ? projectOf(seen) : place(r.source, r.coordinatorSessionId, '');
      const li = row(anchor, 'blocked', link('today-task', anchor, r.task.title, openName(r.task.title, r.planTitle), { source: r.source, plan: r.plan }, r.task), r.planTitle, project, categoryTag(r, env.locale), waitLabel(r, m, env));
      if (r.blocker.state === 'reported' && r.blocker.reason) li.querySelector('.ap-knowledge-main')!.append(el('p', 'ap-today-reason', r.blocker.reason));
      return li;
    };
    for (const [fold, rows, label] of [['waits', m.needsYou, t.waits], ['blocked', m.alsoBlocked, t.blocked]] as const) {
      if (!rows.length) continue;
      group(box, label);
      some(rows, SHOWN, box, list(`today-${fold}`, label), `today-all-${fold}`, fold, wait);
    }
    if (model.inbox!.hidden.length) box.append(testid(el('p', 'ap-note', t.hidden(number(model.inbox!.hidden.length))), 'today-hidden'));
    if (!m.complete) {
      const line = testid(el('div', 'ap-row ap-note'), 'today-stuck-partial');
      line.append(el('span', '', t.partialWaits));
      if (m.moreFailed) recovers(button(line, 'today-stuck-retry', t.retry, vc.inbox!.retry, 'ghost'), { heading: headingOf });
      else if (m.canContinue && !m.loadingMore) recovers(button(line, 'today-stuck-more', t.loadMore, vc.inbox!.more, 'ghost'), { heading: headingOf, quiet: true });
      box.append(line);
    }
    return box;
  }
}

/**
 * The row at the top of the window, found again after a paint: rows that came in above it must not move what is being read.
 * At the very top of the page nothing is held, so news is seen.
 */
let place: { owner: Open; key: string; top: number } | null = null;
const rowsOf = (root: ParentNode) => root.querySelectorAll<HTMLElement>('[data-testid="today"] [data-anchor]');
function keepPlace() {
  place = null;
  if (!open || !document.scrollingElement?.scrollTop) return;
  for (const row of rowsOf(document)) {
    const { top, bottom } = row.getBoundingClientRect();
    if (bottom <= 0 || !row.offsetParent) continue;
    if (row.matches('.ap-today-plan') && top < 0) continue; // its own rows say more
    place = { owner: open, key: row.dataset.anchor!, top };
    return;
  }
}
export function restoreTodayPlace(root: HTMLElement) {
  const held = place; place = null;
  if (!held || held.owner !== open) return;
  const row = [...rowsOf(root)].find(n => n.dataset.anchor === held.key);
  const moved = row ? row.getBoundingClientRect().top - held.top : 0;
  if (moved) document.scrollingElement!.scrollTop += moved;
}
