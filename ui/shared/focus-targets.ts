// What had focus and what was being read in one paint, found again in the paint that replaces it. DOM lookups only: when
// to restore, and the state kept between paints, belong to the frame (docs/ui.md, Task view › Restoration).
import type { InterfaceLanguage } from './i18n.ts';

const FOCUS_EN = {
  nearbyFocus: 'The row you were on is no longer shown, so focus moved to a nearby row.',
  removedFocus: (tasks: boolean) => `The task you were on was removed, so focus moved to ${tasks ? 'Tasks' : 'its group'}.`,
};
const FOCUS_RU: typeof FOCUS_EN = {
  nearbyFocus: 'Строка больше не отображается, поэтому фокус перемещён на соседнюю строку.',
  removedFocus: (tasks) => `Задача удалена, поэтому фокус перемещён ${tasks ? 'к задачам' : 'к её группе'}.`,
};
const FOCUS_ZH: typeof FOCUS_EN = {
  nearbyFocus: '原先所在行已不再显示，焦点已移到附近的行。',
  removedFocus: (tasks) => `原来所在的任务已移除，焦点已移至${tasks ? '任务' : '其分组'}。`,
};
const FOCUS_COPY: Record<InterfaceLanguage, typeof FOCUS_EN> = { en: FOCUS_EN, ru: FOCUS_RU, 'zh-CN': FOCUS_ZH };

export const FOCUSABLE = 'button,summary,[tabindex],a,input,select,textarea';
export const LIST_FILTER = 'list-filter-unfinished';
/** Plan identity of a plan article: plan IDs and item IDs repeat across sources and plans. */
const planScope = (n: Element | null | undefined) => {
  const article = n?.closest<HTMLElement>('article[data-testid^="plan-"]');
  return article ? `${article.dataset.testid}|${article.dataset.source ?? ''}` : null;
};
/** Nothing has focus: a paint removed it, or nothing ever did. */
export const emptyFocus = (active: Element | null) => !active || active === document.body || !active.isConnected;
export type FocusKey = NonNullable<ReturnType<typeof focusKey>>;
export const focusKey = (root: HTMLElement, active = document.activeElement as HTMLElement | null) => {
  if (!active || !root.contains(active)) return null;
  const owner = active.closest<HTMLElement>('[data-testid]');
  if (!owner) return null;
  const focusables = [...owner.querySelectorAll<HTMLElement>(FOCUSABLE)];
  const picker = owner.dataset.testid === 'plan-selector';
  // `data-focus-key` tells apart repeated controls that share one hook (for example linked-work chips):
  // restoration returns only to the control with the same key, never to its first sibling.
  return { id: owner.dataset.testid!, index: owner === active ? -1 : focusables.indexOf(active), plan: picker ? null : planScope(owner), project: owner.closest<HTMLElement>('[data-project]')?.dataset.project ?? null, reading: !picker && !!active.closest(READING), state: owner.dataset.state ?? null, info: owner.closest<HTMLElement>('[data-info]')?.dataset.info ?? null, key: owner.dataset.focusKey ?? null };
};
export const focusOwner = (root: HTMLElement, f: FocusKey) => [...root.querySelectorAll<HTMLElement>(`[data-testid="${CSS_ESCAPE(f.id)}"]`)].find(n =>
  (f.id === 'plan-selector' || planScope(n) === f.plan)
  && (n.closest<HTMLElement>('[data-project]')?.dataset.project ?? null) === f.project
  && (n.dataset.state ?? null) === f.state && (n.closest<HTMLElement>('[data-info]')?.dataset.info ?? null) === f.info
  && (n.dataset.focusKey ?? null) === f.key);

/** Count controls removed by a successful read/dismissal hand focus on within the same scope only. */
const COVERAGE_CONTROL = '[data-testid="incomplete-counts-toggle"],[data-testid="incomplete-counts-more"],[data-testid="incomplete-counts-dismiss"],[data-testid="incomplete-counts-retry"],[data-testid="incomplete-counts-reopen"]';
export const coverageFocus = (root: HTMLElement, active = document.activeElement as HTMLElement | null) => {
  if (!active || !root.contains(active) || !active.matches?.(COVERAGE_CONTROL)) return null;
  const scope = active.closest<HTMLElement>('main')?.dataset.countScope;
  return scope ? { scope } : null;
};
export function coverageLanding(root: HTMLElement, from: NonNullable<ReturnType<typeof coverageFocus>>) {
  if (root.dataset.countScope !== from.scope) return null;
  return root.querySelector<HTMLElement>('[data-testid="incomplete-counts-toggle"]') ?? root.querySelector<HTMLElement>('[data-testid="incomplete-counts-reopen"]') ?? root.querySelector<HTMLElement>('[data-testid="more-trigger"]');
}

// Task-reading restoration inside a plan article painted with `data-reading` (its canonical task
// hierarchy `ul.ap-items`). Its Tasks section carries `data-complete` only when painted from
// complete detail, with or without task rows; a loading or failed paint has no marker. Rows are `li[data-testid]` (item-*/group-*); a branch's summary is
// its disclosure's `summary`.
export const READING = 'article[data-reading]';
export const TASKS_HEADING = '.ap-tasks-h';
export const COMPLETE_TASKS = '.ap-tasks[data-complete]';
/** Logical focus on a canonical row or its summary, with what a fallback needs from the old paint. */
export type Logical = { id: string; summary: boolean; ancestors: string[]; order: string[] };
/** A row line in view and its viewport offset, or (no row in view) the raw page scroll to keep across a loading paint. */
export type Anchor = { id: string; top: number; next: string[]; facts?: true } | { scroll: number };
const rowsOf = (list: Element) => [...list.querySelectorAll<HTMLElement>('li[data-testid]')];
const summaryOf = (li: Element) => li.querySelector<HTMLElement>(':scope > details > summary');
/** Not hidden by a filter and not folded inside a closed ancestor disclosure. */
function shownRow(li: HTMLElement, list: Element) {
  if (li.closest('[hidden]')) return false;
  for (let d = li.parentElement?.closest('details'); d && list.contains(d); d = d.parentElement?.closest('details')) if (!d.open) return false;
  return true;
}
export function logicalOf(active: Element, list: Element): Logical | null {
  const summary = active.tagName === 'SUMMARY' && !!active.parentElement?.matches('details.ap-group');
  const row = summary ? active.parentElement!.parentElement : active.matches('li[data-testid]') ? active : null;
  if (!(row instanceof HTMLElement) || !row.dataset.testid || !list.contains(row)) return null;
  const ancestors: string[] = [];
  for (let li = row.parentElement?.closest<HTMLElement>('li[data-testid]'); li && list.contains(li); li = li.parentElement?.closest<HTMLElement>('li[data-testid]')) ancestors.push(li.dataset.testid!);
  return { id: row.dataset.testid, summary, ancestors, order: rowsOf(list).map((n) => n.dataset.testid!) };
}
/** Row line (a task's own row or a branch summary), so a tall open branch is not the anchor itself. */
const lineOf = (li: Element) => li.querySelector<HTMLElement>(':scope > .ap-item, :scope > details > summary') ?? (li as HTMLElement);
/**
 * First row line that intersects the viewport, while the document is scrolled. None in view (e.g.
 * the reader is in Readiness above the tasks): no anchor, so plain page-scroll preservation stands.
 */
export function anchorOf(list: Element): Anchor | null {
  if (!document.scrollingElement?.scrollTop) return null;
  const rows = rowsOf(list);
  const bottom = document.documentElement.clientHeight;
  for (let i = 0; i < rows.length; i++) {
    const body = rows[i].querySelector<HTMLElement>(':scope > details[open] > .ap-trow-body');
    const facts = body?.getBoundingClientRect();
    // Expanded facts now live inside canonical rows. While reading their top edge,
    // do not anchor the next row below them when these facts change height.
    if (facts && facts.height > 0 && facts.top <= 0 && facts.bottom > 0) return { id: rows[i].dataset.testid!, top: facts.top, next: rows.slice(i + 1).map(n => n.dataset.testid!), facts: true };
    const r = lineOf(rows[i]).getBoundingClientRect();
    if (r.top >= bottom) return null; // rows are in document order: the rest are below the fold too
    if (r.height > 0 && r.bottom > 0) return { id: rows[i].dataset.testid!, top: r.top, next: rows.slice(i + 1).map((n) => n.dataset.testid!) };
  }
  return null;
}
/** Keeps the anchor row (or the next surviving one) at its old viewport offset, or the raw page scroll. */
export function applyAnchor(list: Element, anchor: Anchor) {
  if ('scroll' in anchor) { if (document.scrollingElement && document.scrollingElement.scrollTop !== anchor.scroll) document.scrollingElement.scrollTop = anchor.scroll; return; }
  const rows = new Map(rowsOf(list).map((n) => [n.dataset.testid!, n]));
  for (const id of [anchor.id, ...anchor.next]) {
    const li = rows.get(id);
    const target = li && anchor.facts && id === anchor.id ? li.querySelector<HTMLElement>(':scope > details[open] > .ap-trow-body') : li ? lineOf(li) : null;
    const r = li && target && shownRow(li, list) ? target.getBoundingClientRect() : null;
    if (!r?.height) continue;
    const delta = r.top - anchor.top;
    if (Math.abs(delta) >= 1 && document.scrollingElement) document.scrollingElement.scrollTop += delta;
    return;
  }
}
/**
 * Restores logical focus without scrolling: the same row if it is still shown, otherwise the
 * nearest shown ancestor summary, then the Tasks heading after complete removal. A filtered
 * (still recorded) row may use the next/previous shown task; moved focus gets a local notice.
 */
export function restoreLogical(article: Element, list: Element, want: Logical, language: InterfaceLanguage, focus = (target: HTMLElement) => target.focus({ preventScroll: true })) {
  const rows = new Map(rowsOf(list).map((n) => [n.dataset.testid!, n]));
  const exact = rows.get(want.id);
  let target: HTMLElement | null = exact && shownRow(exact, list) ? (want.summary ? summaryOf(exact) : null) ?? exact : null;
  const moved = !target;
  for (const id of want.ancestors) {
    if (target) break;
    const li = rows.get(id);
    if (li && shownRow(li, list)) target = summaryOf(li);
  }
  const at = want.order.indexOf(want.id);
  const task = (id: string) => { const li = id.startsWith('item-') ? rows.get(id) : undefined; return li && shownRow(li, list) ? li : null; };
  for (let i = at + 1; exact && !target && i < want.order.length; i++) target = task(want.order[i]);
  for (let i = at - 1; exact && !target && i >= 0; i--) target = task(want.order[i]);
  target ??= article.querySelector<HTMLElement>(TASKS_HEADING);
  if (target) focus(target);
  const notice = article.querySelector('[data-testid="focus-notice"]');
  if (moved && notice) notice.textContent = exact ? FOCUS_COPY[language].nearbyFocus : FOCUS_COPY[language].removedFocus(!!target?.matches(TASKS_HEADING));
}

/**
 * Preserve only a natively focused canonical task row across a same-reading repaint.
 * Fresh children carry the current paint's controls/closures; no old tree is retained.
 * Called after both roots connect, before the old root is removed (native moveBefore).
 */
export function preserveFocusedTaskRow(previous: HTMLElement, next: HTMLElement) {
  const active = previous.ownerDocument.activeElement;
  if (!(active instanceof HTMLLIElement) || !previous.contains(active) || !active.dataset.testid?.startsWith('item-')) return;
  const before = active.closest<HTMLElement>('article.ap-plan[data-reading]');
  const article = next.querySelector<HTMLElement>('article.ap-plan[data-reading]');
  if (!before || !article || before.dataset.testid !== article.dataset.testid || before.dataset.source !== article.dataset.source) return;
  const list = article.querySelector('ul.ap-items');
  const fresh = list && [...list.querySelectorAll<HTMLLIElement>('li[data-testid]')].find(n => n.dataset.testid === active.dataset.testid);
  const parent = fresh?.parentElement as (HTMLElement & { moveBefore?: (node: Node, before: Node | null) => void }) | null;
  if (!fresh || !list || !shownRow(fresh, list) || !parent || typeof parent.moveBefore !== 'function') return;
  const navigated = active.hasAttribute('data-nav-target');
  for (const a of [...active.attributes]) if (!fresh.hasAttribute(a.name)) active.removeAttribute(a.name);
  for (const a of [...fresh.attributes]) if (active.getAttribute(a.name) !== a.value) active.setAttribute(a.name, a.value);
  if (navigated) active.dataset.navTarget = '';
  active.replaceChildren(...fresh.childNodes);
  parent.moveBefore(active, fresh);
  fresh.remove();
}

export const CSS_ESCAPE = (s: string) => (globalThis.CSS?.escape ? globalThis.CSS.escape(s) : s.replace(/["\\]/g, '\\$&'));
