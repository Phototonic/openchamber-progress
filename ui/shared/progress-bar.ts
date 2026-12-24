// The plan's progress as coloured blocks (docs/ui/plan-header.md, Progress bar): one block per task, or one part per
// status where a block each would be too small to see. Work Status, the board's rows and the plan header share this drawing.
import { statusLabel, type ItemStatus } from './model.ts';
import type { InterfaceLanguage } from './i18n.ts';

export interface BarCounts { done: number; total: number; working: number; blocked: number; /** Outside `total`: never done, never remaining. */ skipped?: number; /** Within `total`: a state that was not read. */ unknown?: number }
export interface BarTask { id: string; title: string; status: ItemStatus }
export interface BarOptions {
  /** Every counted and skipped task, once complete rows are known. */
  tasks?: readonly BarTask[] | null;
  locale?: InterfaceLanguage;
  /** Shows one task. With it, blocks that are large enough are buttons. */
  pick?: ((id: string) => void) | null;
  /** The least width of a block with its gap; below it the bar draws one part per status. */
  pitch?: number;
}
export interface ProgressBar {
  root: HTMLDivElement;
  /** Draws other facts in place. False where there is nothing to divide: the caller hides the bar. */
  set(counts: BarCounts, label: string, tasks?: readonly BarTask[] | null): boolean;
  /** Marks the task chosen on the map. */
  select(id: string | null): void;
}

type Kind = ItemStatus | 'unknown';
/** What a bar holds, in the order it is drawn. */
export const BAR_ORDER: readonly Kind[] = ['done', 'working', 'blocked', 'unknown', 'pending', 'skipped'];
export function barShares(counts: BarCounts): Record<Kind, number> {
  let left = Math.max(0, counts.total);
  const take = (wanted = 0) => { const n = Math.min(left, Math.max(0, wanted)); left -= n; return n; };
  const done = take(counts.done), working = take(counts.working), blocked = take(counts.blocked), unknown = take(counts.unknown);
  return { done, working, blocked, unknown, pending: left, skipped: Math.max(0, counts.skipped ?? 0) };
}
const PITCH = 10;
/** A block is a control only where it can be hit: the least width with its gap, for a mouse and for a finger. */
const HIT = { fine: 13, coarse: 27 };

const draws = new WeakMap<Element, (width?: number) => void>();
let observer: ResizeObserver | null = null;
/** Draws again when the bar's own width changes; a replaced bar reports a size of nothing and is let go. */
function watch(node: Element, draw: (width?: number) => void) {
  if (typeof ResizeObserver !== 'function') return;
  if (!observer) pointerChanges();
  // Every width is read before anything is drawn: a long list has hundreds of bars, and one layout for each would block the page.
  observer ??= new ResizeObserver(entries => {
    const widths = entries.map(({ target }) => target.clientWidth);
    entries.forEach(({ target }, i) => { if (target.isConnected) draws.get(target)?.(widths[i]); else if (!widths[i]) observer!.unobserve(target); });
  });
  draws.set(node, draw); observer.observe(node);
}
/** What can be hit depends on the pointer, which the host may tell after the first drawing. */
function pointerChanges() {
  const again = () => { for (const bar of document.querySelectorAll('.ap-seg')) draws.get(bar)?.(); };
  if (typeof MutationObserver === 'function') new MutationObserver(again).observe(document.documentElement, { attributes: true, attributeFilter: ['data-device-pointer'] });
  globalThis.matchMedia?.('(pointer: coarse)').addEventListener?.('change', again);
}
/** A bar drawn again with the same facts changes nothing. */
const put = (node: Element, name: string, value: string) => { if (node.getAttribute(name) !== value) node.setAttribute(name, value); };
const coarse = () => document.documentElement?.dataset?.devicePointer !== 'fine'
  && (document.documentElement?.dataset?.devicePointer === 'coarse' || !!globalThis.matchMedia?.('(pointer: coarse)').matches);

export function progressBar(options: BarOptions = {}): ProgressBar {
  const { locale = 'en', pick = null, pitch = PITCH } = options;
  const root = document.createElement('div');
  root.className = 'ap-seg';
  root.dataset.testid = 'progress-bar';
  let counts: BarCounts = { done: 0, total: 0, working: 0, blocked: 0 }, tasks: readonly BarTask[] | null = null, chosen: string | null = null, mode = '';

  const paint = (node: HTMLElement, status: Kind) => { put(node, 'data-k', status); put(node, 'data-status', status); };
  const mark = () => { for (const node of root.children as Iterable<HTMLElement>) if (node.dataset.block !== undefined) put(node, 'aria-pressed', String(node.dataset.block === chosen)); };
  /** One Tab stop: the arrows move inside. */
  const stop = (node: HTMLElement | null | undefined) => { if (!node) return; for (const other of root.children as Iterable<HTMLElement>) other.tabIndex = other === node ? 0 : -1; };

  function draw(known = root.clientWidth) {
    const each = barShares(counts), n = BAR_ORDER.reduce((sum, k) => sum + each[k], 0);
    // Before the bar is attached its width is not known; the observer corrects this guess before anything is painted.
    const width = known || Math.max(0, (globalThis.innerWidth || 480) - 110);
    const blocks = n > 0 && n * pitch <= width, list = blocks && tasks?.length === n ? tasks : null;
    const buttons = !!list && !!pick && n * (coarse() ? HIT.coarse : HIT.fine) <= width;
    const next = `${buttons ? 'button' : blocks ? 'block' : 'part'}:${blocks ? n : BAR_ORDER.filter(k => each[k] > 0).join()}`;
    if (next !== mode) {
      const held = root.contains(document.activeElement);
      mode = next; root.dataset.draw = buttons || blocks ? 'blocks' : 'parts';
      root.replaceChildren(...Array.from({ length: blocks ? n : BAR_ORDER.filter(k => each[k] > 0).length }, () => {
        const node = document.createElement(buttons ? 'button' : 'i');
        if (buttons) { (node as HTMLButtonElement).type = 'button'; node.tabIndex = -1; } else node.setAttribute('aria-hidden', 'true');
        return node;
      }));
      root.setAttribute('role', buttons ? 'group' : 'img');
      if (buttons) { stop(root.firstElementChild as HTMLElement); if (held) (root.firstElementChild as HTMLElement).focus({ preventScroll: true }); }
    }
    const nodes = [...root.children] as HTMLElement[];
    if (!blocks) { BAR_ORDER.filter(k => each[k] > 0).forEach((k, i) => { paint(nodes[i], k); nodes[i].dataset.count = String(each[k]); nodes[i].style.flexGrow = String(each[k]); }); return; }
    if (!list) { let i = 0; for (const k of BAR_ORDER) for (let c = 0; c < each[k]; c++) paint(nodes[i++], k); return; }
    let i = 0;
    for (const k of BAR_ORDER) for (const task of list) if (task.status === k) {
      const node = nodes[i++]; if (!node) return;
      const name = `${task.title}: ${statusLabel(task.status, locale)}`;
      paint(node, k); put(node, 'title', name);
      if (!buttons) continue;
      put(node, 'data-block', task.id); put(node, 'data-testid', `progress-block-${task.id}`); put(node, 'aria-label', name);
    }
    mark();
  }

  root.addEventListener('click', event => { const target = event.target as HTMLElement;
    // Just above or below the blocks is meant for the block at that place.
    const node = target === root ? ([...root.children] as HTMLElement[]).find(n => { const r = n.getBoundingClientRect(); return event.clientX >= r.left - 2 && event.clientX <= r.right + 2; }) : target.closest?.<HTMLElement>('[data-block]');
    const id = node?.dataset.block; if (id !== undefined) pick?.(id); });
  root.addEventListener('focusin', event => { const node = event.target as HTMLElement; if (node.dataset.block !== undefined) stop(node); });
  root.addEventListener('keydown', event => {
    const nodes = [...root.querySelectorAll<HTMLElement>('[data-block]')], at = nodes.indexOf(event.target as HTMLElement);
    const to = at < 0 ? -1 : { ArrowRight: at + 1, ArrowDown: at + 1, ArrowLeft: at - 1, ArrowUp: at - 1, Home: 0, End: nodes.length - 1 }[event.key] ?? -1;
    if (at < 0 || !['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp', 'Home', 'End'].includes(event.key) || event.ctrlKey || event.metaKey || event.altKey) return;
    event.preventDefault(); nodes[to]?.focus();
  });
  watch(root, draw);
  return {
    root,
    set(next, label, rows = null) {
      counts = next; tasks = rows; put(root, 'aria-label', label);
      if (!(next.total > 0)) { root.replaceChildren(); mode = ''; return false; }
      draw(); return true;
    },
    select(id) { chosen = id; mark(); },
  };
}

/** The drawing alone, for a place that knows only counts. Null when there is nothing to divide. */
export function segmentedBar(counts: BarCounts, label: string, options: Pick<BarOptions, 'pitch'> = {}): HTMLDivElement | null {
  const bar = progressBar(options);
  return bar.set({ ...counts, total: Number.isFinite(counts.total) ? counts.total : 0 }, label) ? bar.root : null;
}
