// The pictures Project plans are made of: a bar with one block for each task, tick boxes, a page, a stamp and the small map on a
// card. They repeat what the words beside them say, so every one of them is hidden from assistive technology. None is a control.
import { el, testid } from './components.ts';
import type { InterfaceLanguage } from './i18n.ts';
import type { MiniTask } from './map-mini.ts';
import { statusMark } from './primitives.ts';
import { psay } from './project-plans-copy.ts';

export type { MiniTask };
export type MiniMap = (tasks: readonly MiniTask[], size: { width: number; height: number }) => SVGSVGElement;
let drawMini: MiniMap | null = null;
/** The rail and the board register the drawing, so Work Status carries no map code. */
export function registerMiniMap(next: MiniMap): void { drawMini = next; }
/** More tasks than this make no readable drawing. */
export const MINI_MAX = 60;
/** The small map of a plan, or null where there is nothing to draw. */
export function miniMap(tasks: readonly MiniTask[], size: { width: number; height: number }): SVGSVGElement | null {
  return drawMini && tasks.length > 0 && tasks.length <= MINI_MAX ? drawMini(tasks, size) : null;
}

const hidden = <T extends Element>(node: T): T => { node.setAttribute('aria-hidden', 'true'); return node; };

/** Counts of one plan or group. Whatever is in none of the named states is open. */
export interface Blocks { done: number; total: number; working?: number; person?: number; stopped?: number; unknown?: number }
/** Up to here every task has a block of its own; past it each state is one segment, as wide as its share. */
export const BLOCKS_MAX = 40;
function shares(counts: Blocks): (readonly [string, number])[] {
  let left = Math.max(0, counts.total);
  const kinds = [['done', counts.done], ['working', counts.working], ['person', counts.person], ['stopped', counts.stopped], ['unknown', counts.unknown], ['open', Infinity]] as const;
  return kinds.map(([kind, wanted]) => { const n = Math.min(left, Math.max(0, wanted ?? 0)); left -= n; return [kind, n] as const; }).filter(([, n]) => n > 0);
}
export function blockBar(counts: Blocks, className = ''): HTMLElement {
  const bar = hidden(testid(el('span', `ap-blocks${className ? ` ${className}` : ''}`), 'blocks'));
  for (const [kind, n] of shares(counts)) {
    for (let i = counts.total <= BLOCKS_MAX ? n : 1; i > 0; i--) {
      const block = el('i');
      block.dataset.k = kind;
      if (counts.total > BLOCKS_MAX) block.style.flexGrow = String(n);
      bar.append(block);
    }
  }
  return bar;
}

/** The same blocks in rows, where a plan has no small map: the fewer they are, the larger. */
const WALL_MAX = 200;
export function blockWall(counts: Blocks): HTMLElement {
  const wall = hidden(el('span', 'ap-wall')), scale = Math.max(1, counts.total / WALL_MAX);
  if (counts.total <= 24) wall.dataset.few = counts.total <= 8 ? 'large' : '';
  for (const [kind, n] of shares(counts)) for (let i = Math.max(1, Math.round(n / scale)); i > 0; i--) { const block = el('i'); block.dataset.k = kind; wall.append(block); }
  return wall;
}

/** A box as the file has it: ticked, empty, or a dot where the file has no box. */
export function tick(done: boolean | null): HTMLElement {
  const box = hidden(el('span', 'ap-tick'));
  box.dataset.done = done === null ? 'none' : String(done);
  return box;
}
export interface TickLine { text: string; done: boolean | null; note?: string | null }
/** One line with its box. The state is said in words to assistive technology: the box is a picture, not a control. */
export function tickLine(line: TickLine, locale: InterfaceLanguage): HTMLElement {
  const item = el('li', 'ap-tick-line'), words = el('span', 'ap-tick-words');
  item.dataset.done = line.done === null ? 'none' : String(line.done);
  if (line.done !== null) words.append(el('span', 'ap-sr', `${psay(line.done ? 'stepDone' : 'stepOpen', locale)}: `));
  words.append(el('span', 'ap-tick-text', line.text));
  if (line.note) words.append(el('span', 'ap-tick-note', line.note));
  item.append(tick(line.done), words);
  return item;
}
export function tickList(lines: readonly TickLine[], more: number, locale: InterfaceLanguage): HTMLElement {
  const list = el('ul', 'ap-ticks');
  list.append(...lines.map(line => tickLine(line, locale)));
  if (more > 0) list.append(el('li', 'ap-tick-more', psay('andMore', locale, { n: more })));
  return list;
}

/** How far a group is: a tick when it is done, a ring that fills, or an empty ring. */
export function groupMark(done: number, total: number): HTMLElement {
  if (total > 0 && done >= total) return statusMark('done', { decorative: true });
  if (done <= 0 || total <= 0) return statusMark('pending', { decorative: true });
  const ring = hidden(el('span', 'ap-ring'));
  ring.style.setProperty('--ap-part', `${Math.round((done / total) * 100)}%`);
  return ring;
}
/** Put on a section whose every box is ticked. */
export const stamp = (locale: InterfaceLanguage): HTMLElement => hidden(testid(el('span', 'ap-stamp', psay('stamp', locale)), 'stamp'));

/** The lines of a drawn page: a heading, a line of text, or a task's line as it is ticked. */
export type PageLine = 'heading' | 'text' | 'done' | 'open';
const PROSE: readonly PageLine[] = ['heading', 'text', 'text', 'heading', 'text', 'text', 'text'];
const PAGE_LINES = 13;
/** A little page. `corner` is its ticked corner; an unwritten one has a dashed edge and no lines. */
export function pageDrawing(o: { written: boolean; corner: boolean; lines?: readonly PageLine[] | null }): HTMLElement {
  const page = hidden(el('span', 'ap-page'));
  if (!o.written) { page.dataset.unwritten = ''; return page; }
  if (o.corner) page.dataset.corner = '';
  for (const kind of (o.lines?.length ? o.lines : PROSE).slice(0, PAGE_LINES)) { const line = el('i'); line.dataset.k = kind; page.append(line); }
  return page;
}
/** The lines of a task document: its headings and boxes, in the file's order. */
export const taskLines = (sections: readonly { steps: readonly { done: boolean | null }[] }[]): PageLine[] =>
  sections.flatMap((section): PageLine[] => ['heading', ...section.steps.map((step): PageLine => step.done === null ? 'text' : step.done ? 'done' : 'open')]);

const SVG = 'http://www.w3.org/2000/svg';
/** The way back and Refresh, drawn like the other interface icons. */
export function glyph(name: 'back' | 'refresh'): SVGSVGElement {
  const svg = hidden(document.createElementNS(SVG, 'svg'));
  svg.setAttribute('viewBox', '0 0 16 16'); svg.setAttribute('class', 'ap-tp-glyph'); svg.setAttribute('focusable', 'false');
  for (const d of name === 'back' ? ['M10 3.5 5.5 8l4.5 4.5'] : ['M13.2 8a5.2 5.2 0 1 1-1.6-3.8', 'M13.4 2.2v2.9h-2.9']) {
    const path = document.createElementNS(SVG, 'path');
    for (const [key, value] of Object.entries({ d, fill: 'none', stroke: 'currentColor', 'stroke-width': '1.5', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' })) path.setAttribute(key, value);
    svg.append(path);
  }
  return svg;
}

export const PLAN_VISUALS_CSS = `
.ap-blocks{display:flex;gap:2px;width:100%;height:7px;min-width:0}
.ap-blocks>i{flex:1 1 0;min-width:1px;border-radius:3px;background:color-mix(in srgb,var(--oc-fg) 17%,var(--oc-bg))}
:is(.ap-blocks,.ap-wall)>i[data-k="done"]{background:var(--oc-success)}
:is(.ap-blocks,.ap-wall)>i[data-k="working"]{background:var(--oc-info)}
:is(.ap-blocks,.ap-wall)>i:is([data-k="person"],[data-k="stopped"]){background:var(--oc-warning)}
.ap-wall{display:flex;flex-wrap:wrap;align-content:center;justify-content:center;gap:4px;box-sizing:border-box;width:100%;height:100%;padding:14px 22px}
.ap-wall>i{width:9px;height:9px;border-radius:2.5px;background:color-mix(in srgb,var(--oc-fg) 17%,var(--oc-bg))}
.ap-wall[data-few]{gap:6px}.ap-wall[data-few]>i{width:18px;height:18px;border-radius:4px}
.ap-wall[data-few="large"]{gap:8px}.ap-wall[data-few="large"]>i{width:28px;height:28px;border-radius:6px}
:is(.ap-blocks,.ap-wall)>i[data-k="unknown"]{background:none;box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--oc-fg) 30%,var(--oc-bg))}
.ap-blocks.ap-blocks-big{height:16px;gap:3px}
.ap-blocks-big>i{border-radius:4px}
.ap-tick{position:relative;flex:none;box-sizing:border-box;width:16px;height:16px;border:1.5px solid color-mix(in srgb,var(--oc-muted) 85%,transparent);border-radius:4px}
.ap-tick[data-done="true"]{border-color:var(--oc-success);background:var(--oc-success)}
.ap-tick[data-done="true"]::after{content:'';position:absolute;left:4px;top:1px;width:3.5px;height:7px;border:solid var(--oc-bg);border-width:0 1.8px 1.8px 0;transform:rotate(42deg)}
.ap-tick[data-done="none"]{width:5px;height:5px;margin:6px 5.5px 0;border:0;border-radius:50%;background:var(--oc-muted)}
.ap-tool-plans ul.ap-ticks{display:flex;flex-direction:column;gap:7px;min-width:0;margin:0;padding:0;list-style:none}
.ap-tick-line{display:flex;align-items:flex-start;gap:9px;min-width:0;font-size:12.5px;line-height:1.35}
.ap-tick-line>.ap-tick{margin-top:.5px}
.ap-tick-line>.ap-tick[data-done="none"]{margin-top:6px}
.ap-tick-words{min-width:0;overflow-wrap:anywhere}
.ap-tick-line[data-done="true"] .ap-tick-text{color:var(--oc-muted)}
.ap-tick-note{margin-inline-start:7px;font-size:11.5px;font-weight:600;color:var(--oc-warning-text,var(--oc-warning))}
.ap-tick-more{font-size:11.5px;color:var(--oc-muted)}
.ap-ring{flex:none;width:16px;height:16px;border-radius:50%;background:conic-gradient(var(--oc-success) var(--ap-part),color-mix(in srgb,var(--oc-fg) 20%,var(--oc-bg)) 0);-webkit-mask:radial-gradient(circle,transparent 4.6px,#000 5.1px);mask:radial-gradient(circle,transparent 4.6px,#000 5.1px)}
.ap-stamp{flex:none;padding:1px 7px;border:1.5px solid currentColor;border-radius:5px;transform:rotate(-3deg);font-size:10.5px;font-weight:700;letter-spacing:.05em;line-height:1.5;color:var(--oc-success-text,var(--oc-success))}
.ap-page{position:relative;display:flex;flex-direction:column;gap:5px;box-sizing:border-box;width:100%;aspect-ratio:104/118;padding:11px 10px;border:1px solid var(--oc-border);border-radius:7px;background:var(--oc-elevated,var(--oc-bg));overflow:hidden}
.ap-page>i{flex:none;display:block;width:92%;height:4px;border-radius:2px;background:color-mix(in srgb,var(--oc-fg) 20%,var(--oc-bg))}
.ap-page>i:nth-child(3n){width:78%}.ap-page>i:nth-child(4n+1){width:86%}
.ap-page>i[data-k="heading"]{width:52%;height:5px;margin-top:2px;background:color-mix(in srgb,var(--oc-fg) 58%,var(--oc-bg))}
.ap-page>i[data-k="done"]{background:var(--oc-success)}
.ap-page[data-unwritten]{border-style:dashed;border-color:color-mix(in srgb,var(--oc-muted) 60%,transparent);background:none}
.ap-page[data-corner]::before{content:'';position:absolute;inset-inline-end:0;top:0;width:27px;height:27px;background:var(--oc-success);clip-path:polygon(0 0,100% 0,100% 100%)}
.ap-page[data-corner]::after{content:'';position:absolute;right:5.5px;top:3.5px;width:3.5px;height:7px;border:solid var(--oc-bg);border-width:0 1.8px 1.8px 0;transform:rotate(42deg)}
.ap-tp-glyph{display:block;width:16px;height:16px}
@media(forced-colors:active){
:is(.ap-blocks,.ap-wall)>i{forced-color-adjust:none;background:Canvas;border:1px solid CanvasText}
:is(.ap-blocks,.ap-wall)>i[data-k="done"]{background:CanvasText}
:is(.ap-blocks,.ap-wall)>i[data-k="working"]{background:Highlight}
:is(.ap-blocks,.ap-wall)>i:is([data-k="person"],[data-k="stopped"]){background:repeating-linear-gradient(45deg,CanvasText 0 2px,Canvas 2px 4px)}
.ap-blocks>i[data-k="unknown"]{border-style:dashed;box-shadow:none}
.ap-tick{forced-color-adjust:none;border-color:CanvasText}.ap-tick[data-done="true"]{border-color:CanvasText;background:CanvasText}.ap-tick[data-done="true"]::after{border-color:Canvas}.ap-tick[data-done="none"]{background:CanvasText}
.ap-ring{forced-color-adjust:none;background:conic-gradient(CanvasText var(--ap-part),GrayText 0)}
.ap-page{forced-color-adjust:none;border-color:CanvasText;background:Canvas}.ap-page>i{background:GrayText}.ap-page>i:is([data-k="heading"],[data-k="done"]){background:CanvasText}
.ap-page[data-corner]::before{background:CanvasText}.ap-page[data-corner]::after{border-color:Canvas}
}
`;
