// The board's plan list: plans by project with their Finished folds. Rows are patched in place, so a poll
// never rebuilds a list someone is reading or moving through.
import { mountList, type Tone } from '@openchamber/sdk/ui';
import type { ViewContext } from '../shared/view-context.ts';
import { el, recordedLabel, testid, quietAge, type Env } from '../shared/components.ts';
import { formatCount } from '../shared/format.ts';
import { childRollupText } from '../shared/child-plan-progress.ts';
import { coverageFor, liveLabel } from '../shared/live.ts';
import { lifecycleLabel, summarize, type PlanView } from '../shared/model.ts';
import { resolveLanguage } from '../shared/i18n.ts';
import { placeOf, type Place } from '../shared/scope.ts';
import { cleanupNotice } from '../shared/cleanup-view.ts';
import { icon, segmentedBar, statusMark, type MarkStatus } from '../shared/primitives.ts';
import { inboxCopy } from '../shared/inbox-view.ts';
import { planStatusLabel } from '../shared/plan-status.ts';
import { InboxPartition, partitionInbox, planInboxComplete } from '../shared/inbox.ts';
import { quietDays } from '../shared/quiet-plans.ts';
import { copy } from './board-copy.ts';
import { board, boardEpoch, derivedBoard, focusNext, frame, ownerOf, selection, selectionChanged, type Ui } from './board-state.ts';

let rowInbox: ReturnType<typeof partitionInbox> = new Map();
let rowPlaces = new Map<string, Place>();
export let rowPlans = new Map<string, PlanView>();
const inboxPartition = new InboxPartition();
/** What the rows of this paint, and rows retained from an earlier one, are drawn from. */
export function readRows(vc: ViewContext<Ui>) {
  const read = vc.read;
  rowPlaces = read ? derivedBoard(vc).places : new Map();
  rowPlans = new Map(read?.plans.map(p => [p.key, p]) ?? []);
  rowInbox = vc.inbox ? inboxPartition.get(vc.inbox.model, vc.inbox.device, vc.inbox.storeId, ownerOf(vc)) : new Map();
}
function rowAttention(p: PlanView) {
  const inbox = frame?.inbox, part = rowInbox.get(p.key);
  const detail = frame?.detail(p);
  return { count: part?.counts.needsYou ?? 0, complete: !!inbox && !frame?.failure && planInboxComplete(inbox.model, p, part, detail?.state === 'ready' ? detail.value : null, inbox.device, inbox.storeId) };
}
/** The blocked tasks the Needs you reading holds for a plan. The list's own read has no count of them. */
function waitingTasks(p: PlanView) {
  const counts = frame?.inbox?.model.availability === 'ready' ? rowInbox.get(p.key)?.counts : undefined;
  return { needsYou: counts?.needsYou ?? 0, all: (counts?.needsYou ?? 0) + (counts?.alsoBlocked ?? 0) };
}
type PlanOptions = Parameters<typeof mountList>[1]['items'];
const rowCache = new Map<string, { signature: string; holder: HTMLElement; env: Env; options?: PlanOptions; reorder?: string[] }>();
let rowReading = '';

/** A poll may move a pointer-focused active row into a closed Finished fold.
 * Preserve the user's fold choice; hand focus to its toggle once instead of
 * asking the generic restorer to focus the hidden replacement row.
 */
export function focusRegroupedPlan(previous: HTMLElement, next: HTMLElement) {
  const active = previous.ownerDocument.activeElement as HTMLElement | null;
  if (!document.hasFocus() || !active?.matches('[data-testid^="plan-row-"][data-source][data-lifecycle="active"]') || !previous.contains(active) || active.closest('[hidden]')) return;
  const before = active.closest<HTMLElement>('[data-testid="plan-list"]');
  const list = next.querySelector<HTMLElement>('[data-testid="plan-list"]');
  if (!before || !list || before.dataset.boardReading !== list.dataset.boardReading) return;
  const row = [...list.querySelectorAll<HTMLElement>('[data-testid^="plan-row-"][data-source]')].find(n => n.dataset.testid === active.dataset.testid && n.dataset.source === active.dataset.source);
  const fold = row?.closest<HTMLElement>('[data-testid="board-finished"][hidden]');
  if (!fold?.dataset.project || (row?.dataset.lifecycle !== 'completed' && row?.dataset.lifecycle !== 'cancelled')) return;
  focusNext({ to: 'fold', project: fold.dataset.project, notice: 'regrouped' });
}

export const trusted = (p: PlanView, env: Env) => env.boundSource !== null && p.sourceId === env.boundSource;

/**
 * The count the list header states: plans that are active now, with a plus while older plans are
 * not loaded. The narrow chooser's accessible name uses this same text, never a position.
 */
export function activeCount(plans: PlanView[], env: Env) {
  const language = resolveLanguage('auto', env.locale);
  const n = plans.filter(p => p.lifecycle === 'active').length;
  const number = `${formatCount(n, language)}${frame?.read?.truncated ? '+' : ''}`;
  return { en: `${number} active`, ru: `Активных: ${number}`, 'zh-CN': `${number} 个活跃计划` }[language];
}

/** A plan's status at a glance: one mark shape per lifecycle (and reported work), named. */
function paintPlanMark(row: HTMLElement, p: PlanView, locale: string) {
  // A plan that waits for the person says so before what else goes on in it, as the open plan's header does.
  const waits = p.lifecycle === 'active' && waitingTasks(p).needsYou > 0;
  const kind: MarkStatus = waits ? 'blocked' : p.lifecycle === 'completed' ? 'done' : p.lifecycle === 'cancelled' ? 'skipped' : p.lifecycle === 'failed' ? 'blocked' : p.working.length ? 'working' : 'pending';
  const old = row.querySelector<HTMLElement>('.ap-plan-mark');
  if (old?.dataset.status === kind && old.dataset.plan === p.lifecycle) return;
  const t = copy(locale);
  const label = waits ? planStatusLabel('waiting-for-you', resolveLanguage('auto', locale)) : p.lifecycle === 'active' ? (p.working.length ? t.inProgress : t.active) : lifecycleLabel(p.lifecycle, resolveLanguage('auto', locale));
  const mark = statusMark(kind, { label, className: 'ap-plan-mark', locale });
  mark.dataset.plan = p.lifecycle;
  if (old) old.replaceWith(mark); else row.prepend(mark);
}

function planOptionMeta(p: PlanView) {
  return p.counts?.total ? `${p.counts.done}/${p.counts.total}` : '—';
}

/**
 * One project's rows in the kit listbox (keyboard, active descendant, selection), each with its
 * mark, title, whole-plan done/total and a decorative mini bar. Location, owner session and live
 * state are part of the row's name; a closed lifecycle, another or unverified setup stay visible
 * as badges.
 */
function planRows(plans: PlanView[], selected: PlanView | null, env: Env, onSelect: (key: string) => void, label: string, groupKey: string) {
  const t = copy(env.locale);
  if (rowReading !== board.key) { rowCache.clear(); rowReading = board.key; }
  const key = `rows:${groupKey}`;
  const selectedId = selected && plans.includes(selected) ? selected.key : null;
  const options: PlanOptions = selection.mode ? [] : plans.map((p) => {
    const other = env.boundSource === null || p.sourceId !== env.boundSource;
    const badge: { label: string; tone: Tone } | undefined = p.lifecycle === 'failed' ? { label: lifecycleLabel('failed', env.locale), tone: 'error' }
      : p.lifecycle === 'cancelled' ? { label: lifecycleLabel('cancelled', env.locale), tone: 'neutral' }
      : env.unverifiedSources.has(p.sourceId) ? { label: t.unverified, tone: 'warning' }
      : other ? { label: t.other, tone: 'neutral' } : undefined;
    return { id: p.key, title: p.title, meta: planOptionMeta(p), badge };
  });
  // A report can change recency, row details and decoration without changing
  // selection. Patch those in place; compare only mount inputs we can't reuse.
  const projected = options.map(({ id, title, badge }) => [id, title, badge] as const);
  const signature = JSON.stringify([label, selectedId, env.locale,
    selection.mode ? [plans, plans.map(p => quietDays(p, env.now)), selection.version, frame?.cleanup.pending]
      : projected.sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)]);
  const cached = rowCache.get(key);
  if (cached?.signature === signature && cached.holder.isConnected) {
    cached.env = env;
    cached.reorder = cached.options?.some(({ id }, i) => id !== plans[i]?.key) ? plans.map(p => p.key) : undefined;
    const placeholder = cached.holder.cloneNode(false) as HTMLElement;
    placeholder.dataset.unchangedRows = 'true';
    return placeholder;
  }
  const holder = el('div', 'ap-plan-rows');
  holder.dataset.retainKey = key;
  if (selection.mode) {
    rowCache.set(key, { signature, holder, env });
    const epoch = boardEpoch;
    holder.setAttribute('role', 'group'); holder.setAttribute('aria-label', label);
    for (const p of plans) {
      const row = testid(el('button', 'ap-selection-row'), `plan-row-${p.id}`);
      row.type = 'button';
      row.disabled = !!frame?.cleanup.pending;
      Object.assign(row.dataset, { source: p.sourceId, planKey: p.key, revision: String(p.revision), lifecycle: p.lifecycle });
      row.setAttribute('aria-pressed', String(selection.has(p.key)));
      const mark = el('span', 'ap-selection-mark', selection.has(p.key) ? '✓' : '');
      mark.setAttribute('aria-hidden', 'true');
      row.append(mark, el('span', '', p.title));
      const quiet = quietAge(p, env); if (quiet) row.append(quiet);
      row.addEventListener('click', () => { if (row.isConnected && boardEpoch === epoch) { selection.toggle(p); selectionChanged(); } });
      holder.append(row);
    }
    return holder;
  }
  // Partitions retain the scoped read's objects; selectedId above only seeds an
  // option belonging to this list, not a matching key from a different read.
  mountList(holder, { ariaLabel: label, selectedId, onSelect, items: options });
  rowCache.set(key, { signature, holder, env, options });
  const rows = holder.querySelectorAll<HTMLElement>('[role="option"]');
  plans.forEach((p, i) => {
    const row = rows[i];
    if (!row) return;
    row.dataset.testid = `plan-row-${p.id}`;
    row.dataset.source = p.sourceId;
    row.dataset.planKey = p.key;
    paintPlanOption(row, p, options[i], env);
  });
  return holder;
}

function reorderBoardOptions(holder: HTMLElement, options: PlanOptions, order: string[]) {
  const list = holder.querySelector<HTMLElement & { moveBefore?: (node: Node, before: Node | null) => void }>('[role="listbox"]')!;
  const rows = new Map([...list.querySelectorAll<HTMLElement>('[role="option"]')].map(row => [row.dataset.planKey!, row]));
  for (let i = order.length - 1, next: HTMLElement | null = null; i >= 0; i--) {
    const row = rows.get(order[i])!;
    // Move the other rows around the selected option, without removing or
    // reasserting its selection even when it changes position.
    if (row.nextSibling !== next && row.getAttribute('aria-selected') !== 'true') {
      if (typeof list.moveBefore === 'function') list.moveBefore(row, next);
      // Legacy engines can detach a keyboard-active (but unselected) option;
      // keep matching DOM/key order and the listbox's active-descendant ID.
      else list.insertBefore(row, next);
    }
    next = row;
  }
  // SDK 2.8.2's keyboard handler reads the supplied array on each key. Keep the
  // same array in the new DOM order; the SDK update method remounts every option.
  const byId = new Map(options.map(option => [option.id, option]));
  options.splice(0, options.length, ...order.map(id => byId.get(id)!));
}

function paintPlanOption(row: HTMLElement, p: PlanView, option: PlanOptions[number], env: Env) {
  if (row.dataset.revision !== String(p.revision)) row.dataset.revision = String(p.revision);
  if (row.dataset.lifecycle !== p.lifecycle) row.dataset.lifecycle = p.lifecycle;
  paintPlanMark(row, p, env.locale);
  paintRowAttention(row, p, env.locale);
  const meta = row.querySelector<HTMLElement>('.oc-sdk-row-meta');
  option.meta = planOptionMeta(p);
  if (meta && meta.textContent !== option.meta) meta.textContent = option.meta;
  const main = row.querySelector<HTMLElement>('.oc-sdk-row-main');
  if (!main) return;
  const place = rowPlaces.get(p.key) ?? placeOf(p, env.live, env.boundSource, env.locale);
  const live = trusted(p, env) ? liveLabel(coverageFor(p.ownerSessionId, p.directory, env.live), env.locale).label : copy(env.locale).fromOther;
  const context = `, ${place.worktreeLabel}, ${recordedLabel(p, env)(p.ownerSessionId)}, ${live}`;
  const oldQuiet = main.querySelector<HTMLTimeElement>('[data-testid="quiet-plan-age"]');
  const days = quietDays(p, env.now);
  if (days === null) oldQuiet?.remove();
  else {
    const key = JSON.stringify([days, p.reportedAt, env.locale]);
    if (oldQuiet?.dataset.rowAgeKey !== key) {
      const quiet = quietAge(p, env)!;
      if (oldQuiet) {
        if (oldQuiet.textContent !== quiet.textContent) oldQuiet.textContent = quiet.textContent;
        if (oldQuiet.dateTime !== quiet.dateTime) oldQuiet.dateTime = quiet.dateTime;
        if (oldQuiet.title !== quiet.title) oldQuiet.title = quiet.title;
        oldQuiet.dataset.rowAgeKey = key;
      } else {
        quiet.dataset.rowAgeKey = key;
        main.insertBefore(quiet, main.querySelector('.ap-mini-bar, .ap-sr'));
      }
    }
  }
  paintPlanMiniBar(main, p);
  const name = main.querySelector<HTMLElement>('.ap-sr');
  if (!name) main.append(el('span', 'ap-sr', context));
  else if (name.textContent !== context) name.textContent = context;
}

function paintPlanMiniBar(main: HTMLElement, plan: PlanView) {
  const old = main.querySelector<HTMLElement>('.ap-mini-bar');
  if (!plan.counts?.total) { old?.remove(); return; }
  const s = summarize(plan), blocked = Math.min(waitingTasks(plan).all, Math.max(0, s.remaining - s.working)), counts = `${planOptionMeta(plan)}/${s.working}/${blocked}`;
  if (old?.dataset.counts === counts) return;
  const bar = segmentedBar({ ...s, blocked }, '');
  if (!bar) return;
  // Decorative: the row's done/total says it; no second progress-bar hook per row.
  delete bar.dataset.testid;
  bar.removeAttribute('role');
  bar.removeAttribute('aria-label');
  bar.setAttribute('aria-hidden', 'true');
  bar.classList.add('ap-mini-bar');
  bar.dataset.counts = counts;
  if (old) old.replaceWith(bar); else main.insertBefore(bar, main.querySelector('.ap-sr'));
}

/** Inbox authority/busy changes do not rebuild a listbox or any unchanged row. */
function paintRowAttention(row: HTMLElement, plan: PlanView, locale: string) {
  const env = frame?.env;
  const textChild = env ? childRollupText(plan.childPlans, plan.sourceId, env.locale, env.childNeedsYou) : '';
  let child = row.querySelector<HTMLElement>('[data-testid="board-child-plans"]');
  if (!textChild) child?.remove();
  else {
    if (!child) {
      child = testid(el('span', 'ap-child-progress'), 'board-child-plans');
      row.querySelector('.oc-sdk-row-main')?.append(child);
    }
    if (child.textContent !== textChild) child.textContent = textChild;
  }
  const { count, complete } = rowAttention(plan);
  let badge = row.querySelector<HTMLElement>('[data-testid="plan-needs-you-count"]');
  if (frame?.inbox?.model.availability !== 'ready' || count === 0) { badge?.remove(); return; }
  if (!badge) { badge = testid(el('span', 'ap-inbox-count'), 'plan-needs-you-count'); badge.dataset.tone = 'attention'; row.append(badge); }
  const text = `${count}${complete ? '' : '+'}`;
  if (badge.textContent !== text) badge.textContent = text;
  const name = `${inboxCopy(locale).heading}: ${text}`;
  if (badge.getAttribute('aria-label') !== name) badge.setAttribute('aria-label', name);
}

/**
 * Plans by project. In Current plans each project's Finished and Cancelled plans fold into one
 * "Finished · N" disclosure (D7; failed plans stay prominent); Archived plans shows every row.
 * Folds belong to this board reading; collapsing never deselects, archives or filters.
 * `lead`: the library's header row around the heading, if it has one. `aside`: what stands beside a project's name.
 * `shown`: the project whose own plans take the place of the plan detail; it is marked instead of a plan.
 */
export function planList(plans: PlanView[], selected: PlanView | null, env: Env, onSelect: (key: string) => void, archived: boolean, b: typeof board, lead: (heading: HTMLElement) => HTMLElement | null, aside: (project: string) => HTMLElement | null = () => null, shown: string | null = null) {
  const t = copy(env.locale);
  const wrap = testid(el('nav', 'ap-plan-list'), 'plan-list');
  wrap.dataset.retainKey = 'plan-list';
  wrap.setAttribute('aria-label', t.plans);
  wrap.dataset.scrollKey = 'plan-list';
  // Owning heading of the list region (focus target after Clear all and similar; never a Tab stop).
  // One heading, "Plans · N active"; beside the narrow chooser only the count stays visible.
  const heading = testid(el('h2', 'ap-region-h'), 'plan-list-heading');
  heading.append(el('span', 'ap-list-name', t.plans));
  if (!archived) heading.append(el('span', 'ap-list-sep', ' · '), el('span', 'ap-list-count', activeCount(plans, env)));
  heading.tabIndex = -1;
  const header = lead(heading);
  if (header) { wrap.append(header); wrap.append(cleanupNotice(frame!)); }
  const { groups, quietExcluded } = derivedBoard(frame!);
  const boardKey = b.key;
  wrap.dataset.boardReading = boardKey;
  let index = 0;
  for (const g of groups) {
    const key = g.key;
    const n = index++;
    const section = testid(el('section', 'ap-section ap-board-project'), 'board-project');
    section.dataset.project = key;
    section.dataset.retainKey = `project:${key}`;
    const name = el('h3', 'ap-h', g.label), extra = aside(key);
    if (key === shown) (extra ?? name).setAttribute('aria-current', 'true');
    if (extra || key === shown) { const row = el('div', 'ap-board-project-head'); row.append(name, ...(extra ? [extra] : [])); section.append(row); } else section.append(name);
    const { current, finished } = g;
    if (current.length) section.append(planRows(current, selected, env, onSelect, t.plansIn(g.label), `${key}:current`));
    if (finished.length) {
      const open = b.finished.get(key) ?? false;
      const id = `ap-finished-${n}`;
      const toggle = testid(el('button', 'ap-fold-toggle'), 'board-finished-toggle');
      toggle.type = 'button';
      toggle.dataset.project = key;
      toggle.setAttribute('aria-expanded', String(open));
      toggle.setAttribute('aria-controls', id);
      toggle.append(icon('chevron-down'), el('span', '', t.finished(finished.length, !!frame?.read?.truncated)));
      const note = el('span', 'ap-sr', t.finishedHelp(finished.length));
      note.id = `${id}-note`;
      toggle.setAttribute('aria-describedby', note.id);
      toggle.addEventListener('click', () => {
        if (board.key !== boardKey) return;
        board.finished.set(key, !open);
        focusNext({ to: 'fold', project: key });
        frame?.updateUi(() => ({}));
      });
      const fold = testid(el('div', 'ap-board-fold'), 'board-finished');
      fold.id = id;
      fold.dataset.project = key;
      fold.dataset.retainKey = `finished:${key}`;
      fold.hidden = !open;
      fold.append(planRows(finished, selected, env, onSelect, t.finishedIn(g.label), `${key}:finished`));
      section.append(toggle, note, fold);
    }
    wrap.append(section);
  }
  if (!plans.length && !quietExcluded) wrap.append(testid(el('p', 'ap-note', t.listEmpty), 'list-empty'));
  return wrap;
}

/** Retain the container AND its ancestor chain. Moving a nav into a new root, even
 * with scrollTop restored, loses native thumb ownership on engines without moveBefore.
 * Only same-reading lists opt in: account/store/binding/filter/mode/search changes replace.
 */
export function retainBoardList(previous: HTMLElement, next: HTMLElement): HTMLElement {
  const before = previous.querySelector<HTMLElement>('.ap-plan-list');
  const after = next.querySelector<HTMLElement>('.ap-plan-list');
  if (!before?.dataset.boardReading || !after?.dataset.boardReading || before.dataset.boardReading !== after.dataset.boardReading) return next;
  const reconcile = (target: HTMLElement, template: HTMLElement) => {
    if (template.dataset.unchangedRows === 'true') {
      const cached = rowCache.get(template.dataset.retainKey!);
      if (cached?.options && cached.reorder) {
        reorderBoardOptions(target, cached.options, cached.reorder);
        cached.reorder = undefined;
      }
      const options = new Map(cached?.options?.map(option => [option.id, option]));
      for (const row of target.querySelectorAll<HTMLElement>('[data-plan-key]')) {
        const id = row.dataset.planKey!;
        const plan = rowPlans.get(id), option = options.get(id);
        if (!plan) continue;
        if (cached && option) paintPlanOption(row, plan, option, cached.env);
        else paintRowAttention(row, plan, frame!.env.locale);
      }
      return;
    }
    for (const attr of [...target.attributes]) if (!template.hasAttribute(attr.name)) target.removeAttribute(attr.name);
    for (const attr of [...template.attributes]) if (target.getAttribute(attr.name) !== attr.value) target.setAttribute(attr.name, attr.value);
    const keyed = new Map([...target.children].filter((n): n is HTMLElement => n instanceof HTMLElement && !!n.dataset.retainKey).map(n => [n.dataset.retainKey!, n]));
    const wanted = new Set([...template.children].filter((n): n is HTMLElement => n instanceof HTMLElement && !!n.dataset.retainKey).map(n => n.dataset.retainKey!));
    const retained = (n: ChildNode) => n instanceof HTMLElement && !!n.dataset.retainKey && wanted.has(n.dataset.retainKey);
    let cursor = target.firstChild;
    for (const child of [...template.childNodes]) {
      const held = child instanceof HTMLElement && child.dataset.retainKey ? keyed.get(child.dataset.retainKey) : undefined;
      const node = held ?? child;
      if (held) reconcile(held, child as HTMLElement);
      // Retire obsolete siblings BEFORE a retained ancestor. Otherwise inserting a
      // fresh heading ahead of its old copy would make us detach/reinsert the board
      // and nav merely to step over that old heading on engines without moveBefore.
      if (held) while (cursor && cursor !== held && !retained(cursor)) {
        const next = cursor.nextSibling; cursor.remove(); cursor = next;
      }
      if (!held && cursor && !retained(cursor)) {
        const old = cursor;
        if ('moveBefore' in target && typeof target.moveBefore === 'function' && node.isConnected) {
          target.moveBefore(node, old); old.remove();
        } else target.replaceChild(node, old);
        cursor = node.nextSibling;
        continue;
      }
      if (node !== cursor) {
        if ('moveBefore' in target && typeof target.moveBefore === 'function' && node.isConnected) target.moveBefore(node, cursor);
        else target.insertBefore(node, cursor);
      }
      cursor = node.nextSibling;
    }
    while (cursor) { const next = cursor.nextSibling; cursor.remove(); cursor = next; }
  };
  reconcile(previous, next);
  // Changed listbox contents were moved into the connected holder, not vice versa.
  // Cache the committed holder rather than the discarded paint's template.
  const used = new Set<string>();
  for (const holder of previous.querySelectorAll<HTMLElement>('.ap-plan-rows[data-retain-key]')) {
    used.add(holder.dataset.retainKey!);
    const cached = rowCache.get(holder.dataset.retainKey!);
    if (cached) cached.holder = holder;
  }
  for (const key of rowCache.keys()) if (!used.has(key)) rowCache.delete(key);
  return previous;
}
