// The documents of a plan as pages, and what comes next: the strip under the map, the rail of pages beside an open document, and a
// task document as sections with their boxes. Everything is text from files that others wrote: it is only ever put in as text.
import { documentFind } from './document-find.ts';
import { button, el, PHONE_LAYOUT_HOOKS, testid } from './components.ts';
import type { InterfaceLanguage } from './i18n.ts';
import { listOf, psay } from './project-plans-copy.ts';
import { blockBar, groupMark, pageDrawing, stamp, tickList, type PageLine, type TickLine } from './project-plans-visuals.ts';

export interface PlanPage {
  id: string;
  /** Its short name under the page, and the whole one. */
  name: string; full: string;
  written: boolean;
  /** The page has its ticked corner: a written document, or a task document whose every box is ticked. */
  corner: boolean;
  /** The lines of a task document as they are ticked. */
  lines?: readonly PageLine[] | null;
  count?: { done: number; total: number } | null;
  /** The state in words. */
  state: string;
}
export function pageButton(page: PlanPage, how: { id: string; current: boolean; open(): void }, locale: InterfaceLanguage): HTMLElement {
  const control = testid(el('button', 'ap-tp-page'), how.id), name = el('span', 'ap-tp-page-name', page.name);
  control.type = 'button';
  control.dataset.focusKey = page.id;
  if (how.current) control.setAttribute('aria-current', 'page');
  control.setAttribute('aria-label', listOf([page.full, ...(page.count ? [psay('counted', locale, { d: page.count.done, t: page.count.total })] : [page.state])], locale));
  control.title = page.full;
  if (page.count) name.append(' ', el('span', 'ap-tp-page-count', `${page.count.done}/${page.count.total}`));
  control.append(pageDrawing(page), name);
  control.addEventListener('click', how.open);
  return control;
}

// ---------------------------------------------------------------------------------------------
// The strip under the map
// ---------------------------------------------------------------------------------------------

export interface NextCard {
  /** Of the task it stands for: what its title opens. */
  key: string;
  heading: string;
  /** The heading calls for a person. */
  tone?: 'person' | null;
  mark: HTMLElement;
  title: string; full: string;
  lines: readonly TickLine[]; more: number;
  /** Steps the file only counts. */
  bar?: { done: number; total: number } | null;
  /** One short line where there are no steps to show. */
  note?: string | null;
  /** "Do this", and the place for what came of it. */
  draft: { button: HTMLElement; result: HTMLElement } | null;
  open(): void;
}
function nextCard(card: NextCard, locale: InterfaceLanguage): HTMLElement {
  const box = testid(el('section', 'ap-tp-next'), 'tool-next'), head = el('div', 'ap-tp-next-head'), title = testid(el('button', 'ap-tp-next-title', card.title), 'tool-next-open');
  box.setAttribute('aria-label', listOf([card.heading, card.full], locale));
  box.dataset.focusKey = card.key;
  if (card.tone) box.dataset.tone = card.tone;
  title.type = 'button';
  title.title = card.full;
  title.dataset.focusKey = `next-${card.key}`;
  title.addEventListener('click', card.open);
  head.append(card.mark, title);
  box.append(el('p', 'ap-tp-next-h', card.heading), head);
  if (card.draft) { head.append(card.draft.button); box.append(card.draft.result); }
  if (card.lines.length) box.append(tickList(card.lines, card.more, locale));
  else if (card.bar && card.bar.total > 0) { const line = el('div', 'ap-tp-next-bar'); line.append(blockBar(card.bar), el('span', 'ap-tp-count', `${card.bar.done}/${card.bar.total}`)); box.append(line); }
  else if (card.note) box.append(el('p', 'ap-tp-card-line', card.note));
  return box;
}
/** Pages shown in the strip; the Document view has them all. */
const STRIP_PAGES = 8;
/** What stands under the map: the plan's pages when it has several, and what comes next. Null when there is neither. */
export function planStrip(o: { pages: readonly PlanPage[]; openPage(id: string): void; next: readonly NextCard[] }, locale: InterfaceLanguage): HTMLElement | null {
  const several = o.pages.length > 1, next = several ? o.next.slice(0, 1) : o.next.slice(0, 3);
  if (!several && !next.length) return null;
  const strip = testid(el('div', 'ap-tp-strip'), 'tool-plan-strip'), inner = el('div', 'ap-tp-strip-in');
  strip.dataset.pages = String(several);
  if (several) {
    const box = el('section', 'ap-tp-pages'), row = el('div', 'ap-tp-page-row'), title = psay('documents', locale);
    box.setAttribute('aria-label', title);
    // The last page is the one with the tasks: it stays among those shown.
    const shown = o.pages.length > STRIP_PAGES ? [...o.pages.slice(0, STRIP_PAGES - 1), o.pages.at(-1)!] : o.pages;
    row.append(...shown.map(page => pageButton(page, { id: 'tool-strip-page', current: false, open: () => o.openPage(page.id) }, locale)));
    if (o.pages.length > STRIP_PAGES) {
      const all = testid(el('button', 'ap-link', psay('moreDocuments', locale, { n: o.pages.length })), 'tool-strip-all');
      all.type = 'button';
      all.addEventListener('click', () => o.openPage(o.pages[0]!.id));
      row.append(all);
    }
    box.append(el('p', 'ap-tp-strip-h', title), row);
    inner.append(box);
  }
  inner.append(...next.map(card => nextCard(card, locale)));
  strip.append(inner);
  return strip;
}

// ---------------------------------------------------------------------------------------------
// A task document as sections
// ---------------------------------------------------------------------------------------------

export interface SheetSection {
  id: string;
  title: string;
  /** Its boxes: `total` is null when the file has none here to count. */
  done: number; total: number | null;
  steps: readonly TickLine[]; more: number;
}
/** Which sections the reader opened or folded, over what a section is on its own: folded when it is finished and others are not. */
export interface SheetFolds { get(id: string): boolean | undefined; set(id: string, open: boolean): void }
const isDone = (section: SheetSection) => section.total !== null && section.total > 0 && section.done >= section.total;
export function taskSheet(sections: readonly SheetSection[], count: { done: number; total: number } | null, folds: SheetFolds, locale: InterfaceLanguage): HTMLElement {
  const box = testid(el('div', 'ap-tp-sheet-body'), 'tool-document-sheet'), all = sections.every(isDone);
  box.append(el('p', 'ap-sr', psay('boxesAreAPicture', locale)));
  if (count) {
    const line = el('div', 'ap-tp-sheet-count');
    line.append(blockBar(count), el('span', 'ap-tp-count', `${count.done}/${count.total}`));
    box.append(line);
  }
  for (const section of sections) {
    const done = isDone(section), words = section.total === null ? '' : psay('counted', locale, { d: section.done, t: section.total });
    const title = el('span', 'ap-tp-part-title', section.title), end = done ? stamp(locale) : section.total === null ? null : el('span', 'ap-tp-count', `${section.done}/${section.total}`);
    if (end) end.setAttribute('aria-hidden', 'true');
    const head = [groupMark(section.done, section.total ?? 0), title, ...(words ? [el('span', 'ap-sr', listOf(['', words], locale))] : []), ...(end ? [end] : [])];
    if (!section.steps.length) {
      const part = testid(el('div', 'ap-tp-part'), 'tool-document-section'), line = el('div', 'ap-tp-part-h');
      if (done) part.dataset.done = '';
      line.append(...head); part.append(line); box.append(part);
      continue;
    }
    const part = testid(el('details', 'ap-tp-part'), 'tool-document-section'), summary = testid(el('summary', 'ap-tp-part-h'), 'tool-document-section-toggle');
    if (done) part.dataset.done = '';
    part.open = folds.get(section.id) ?? (all || !done);
    summary.append(...head);
    part.append(summary, tickList(section.steps, section.more, locale));
    part.addEventListener('toggle', () => folds.set(section.id, part.open));
    box.append(part);
  }
  return box;
}

// ---------------------------------------------------------------------------------------------
// The Document view
// ---------------------------------------------------------------------------------------------

export type SheetMode = 'sections' | 'text';
export interface DocumentPages {
  pages: readonly PlanPage[]; current: string; choose(id: string): void;
  /** Escape leads back to the other views. */
  back(): void;
  title: string; full: string;
  /** A task document can be shown as sections or as the file's own text. */
  mode?: { shown: SheetMode; set(mode: SheetMode): void } | null;
  /** Find works on the text that `body` holds. */
  body: HTMLElement;
}
/** The pages of the plan on the left (a row on top when narrow) and the chosen one as a sheet. */
export function documentPages(owner: HTMLElement, o: DocumentPages, locale: InterfaceLanguage): void {
  const view = testid(el('section', 'ap-document-view ap-tp-doc'), 'document-view'), frame = el('div', 'ap-tp-doc-in');
  if (o.pages.length > 1) {
    const rail = testid(el('nav', 'ap-tp-page-rail'), 'tool-document-pages');
    rail.setAttribute('aria-label', psay('documents', locale));
    rail.dataset.scrollKey = 'tool-document-pages';
    rail.append(...o.pages.map(page => pageButton(page, { id: 'tool-document-page', current: page.id === o.current, open: () => { if (page.id !== o.current) o.choose(page.id); } }, locale)));
    frame.append(rail);
  }
  const paper = el('div', 'ap-tp-paper'), sheet = el('div', 'ap-tp-sheet'), head = el('header', 'ap-document-heading'), title = testid(el('h3', 'ap-doc-title', o.title), 'document-heading');
  title.tabIndex = -1;
  title.title = o.full;
  head.append(title);
  if (o.mode) {
    const { shown, set } = o.mode, box = testid(el('div', 'ap-surface-view-switch ap-reading-switch'), 'tool-document-mode');
    box.setAttribute('role', 'group'); box.setAttribute('aria-label', psay('shownAs', locale));
    for (const mode of ['sections', 'text'] as const) button(box, `tool-document-mode-${mode}`, psay(mode === 'sections' ? 'asSections' : 'asText', locale), () => { if (mode !== shown) set(mode); }, mode === shown ? 'outline' : 'ghost').querySelector('button')?.setAttribute('aria-pressed', String(mode === shown));
    head.append(box);
  }
  sheet.append(head, o.body);
  paper.append(sheet); frame.append(paper); view.append(frame);
  documentFind(sheet, head, o.body, locale);
  owner.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || event.defaultPrevented || (event.target as Element).closest('[role="menu"],[role="listbox"],.ap-info[data-open]')) return;
    event.preventDefault(); o.back();
  });
  owner.append(view);
}

const coarse = (prefix: string) => `${prefix} .ap-tp-next-title,${prefix} .ap-tp-part>summary{min-height:44px}`;
export const PLAN_PAGES_CSS = `
.ap-tool-plans button.ap-tp-page{display:flex;flex-direction:column;gap:8px;flex:none;box-sizing:border-box;width:104px;margin:0;padding:0;border:0;border-radius:8px;background:none;color:var(--oc-fg);font:inherit;font-size:12px;font-weight:600;text-align:start;cursor:pointer}
.ap-tool-plans button.ap-tp-page:hover .ap-page{border-color:color-mix(in srgb,var(--oc-fg) 45%,var(--oc-bg))}
.ap-tool-plans button.ap-tp-page:focus-visible{outline:2px solid var(--oc-focus);outline-offset:3px}
.ap-tp-page[aria-current] .ap-page{border-color:var(--oc-primary);box-shadow:0 0 0 1px var(--oc-primary)}
.ap-tp-page-name{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;line-height:1.3;overflow-wrap:anywhere}
.ap-tp-page-count{margin-inline-start:2px;color:var(--oc-muted);font-variant-numeric:tabular-nums}
.ap-tp-strip{container:ap-strip/inline-size;min-width:0;height:100%}
.ap-tp-strip-in{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;height:100%;min-width:0}
.ap-tp-strip[data-pages="true"] .ap-tp-strip-in{grid-template-columns:minmax(0,1fr) minmax(0,340px)}
.ap-tp-pages{display:flex;flex-direction:column;gap:10px;min-width:0}
.ap-tp-strip-h{margin:0;font-size:12.5px;font-weight:600;color:var(--oc-fg)}
.ap-tp-page-row{display:flex;align-items:flex-start;gap:14px;min-width:0;padding:3px 3px 8px;margin:-3px;overflow-x:auto}
.ap-tp-page-row>.ap-link{flex:none;align-self:center}
.ap-tp-next{display:flex;flex-direction:column;gap:9px;box-sizing:border-box;min-width:0;min-height:0;padding:12px 14px;border:1px solid var(--oc-border);border-radius:10px;background:var(--oc-elevated,var(--oc-bg));overflow:auto}
.ap-tp-next-h{margin:0;font-size:11.5px;font-weight:600;color:var(--oc-primary-text,var(--oc-muted))}
.ap-tp-next[data-tone="person"] .ap-tp-next-h{color:var(--oc-warning-text,var(--oc-warning))}
.ap-tp-next-head{display:flex;align-items:flex-start;gap:9px;min-width:0}
.ap-tp-next-head>:is(.ap-mark,.ap-ring){margin-top:1px}
.ap-tp-next-head>.ap-drafts{flex:none;margin:-3px 0}
.ap-tool-plans button.ap-tp-next-title{flex:1 1 auto;min-width:0;margin:0;padding:0;border:0;background:none;color:inherit;font:inherit;font-size:13.5px;font-weight:600;line-height:1.35;text-align:start;cursor:pointer;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;overflow-wrap:anywhere}
.ap-tool-plans button.ap-tp-next-title:hover{text-decoration:underline;text-underline-offset:3px}
.ap-tool-plans button.ap-tp-next-title:focus-visible{outline:2px solid var(--oc-focus);outline-offset:2px;border-radius:4px}
.ap-tp-next-bar,.ap-tp-sheet-count{display:flex;align-items:center;gap:12px;min-width:0}
.ap-tp-next>p{margin:0}
/* The key has the words of a reported plan (Not started, Blocked), which no file or bd says of these: every card says its own. */
.ap-tool-plans .ap-map-key{display:none}
.ap-tool-plans .ap-map[data-kind="change"][data-compact] .ap-map-card-number{display:none}
/* In a wide map (its own 760 px step) the row is as high as what the strip holds, up to 226 px, and the same with a card selected: the
   details take the place of what comes next, or of the cards after the first, and scroll inside it. */
@container ap-map (min-width:760px){
.ap-tool-plans .ap-tp-map .ap-map-under:has(>.ap-map-strip){grid-template-columns:repeat(3,minmax(0,1fr));height:auto}
.ap-tool-plans .ap-tp-map .ap-map-under:has(.ap-tp-strip[data-pages="true"]){grid-template-columns:minmax(0,1fr) minmax(0,340px)}
.ap-tool-plans .ap-map-under>.ap-map-strip{grid-area:1/1/2/-1;height:auto;overflow:visible}
.ap-tool-plans .ap-map-under>.ap-map-strip~.ap-map-inspector{grid-area:1/2/2/-1;height:auto;contain:size}
.ap-map-under .ap-tp-strip-in{min-height:160px}
.ap-map-under .ap-tp-next{max-height:226px}
.ap-map-under[data-details] .ap-tp-next:nth-of-type(n+2){visibility:hidden}
}
@container ap-strip (max-width:660px){
.ap-tp-strip[data-pages="false"] .ap-tp-strip-in{grid-template-columns:repeat(2,minmax(0,1fr))}
.ap-tp-strip .ap-tp-next:nth-of-type(n+3){display:none}
}
@container ap-strip (max-width:480px){
.ap-tp-strip[data-pages] .ap-tp-strip-in{grid-template-columns:minmax(0,1fr);height:auto}
.ap-tool-plans .ap-tp-page-row button.ap-tp-page{width:72px;font-size:11.5px}
}
.ap-tool-plans .ap-tp-doc{container:ap-pages/inline-size;display:block}
.ap-tp-doc-in{display:grid;grid-template-columns:auto minmax(0,1fr);gap:18px;align-items:start;min-width:0}
.ap-tp-doc-in>.ap-tp-paper:only-child{grid-column:1/-1}
.ap-tp-page-rail{display:flex;flex-direction:column;gap:18px;position:sticky;top:12px;box-sizing:border-box;max-height:calc(100dvh - 24px);padding:3px;margin:-3px;overflow-y:auto}
.ap-tp-paper{box-sizing:border-box;min-width:0;min-height:min(60dvh,30rem);padding:22px;border:1px solid var(--oc-border);border-radius:12px;background:color-mix(in srgb,var(--oc-fg) 3%,var(--oc-bg))}
.ap-tp-sheet{display:flex;flex-direction:column;gap:14px;box-sizing:border-box;min-width:0;max-width:720px;margin:0 auto;padding:28px 34px 34px;border:1px solid var(--oc-border);border-radius:10px;background:var(--oc-elevated,var(--oc-bg));box-shadow:0 8px 30px color-mix(in srgb,var(--oc-fg) 5%,transparent)}
.ap-tool-plans .ap-tp-sheet .ap-doc-title{margin:0;font-size:19px;font-weight:600;line-height:1.3;color:var(--oc-fg)}
.ap-tool-plans .ap-tp-sheet>.ap-doc{display:flex;flex-direction:column;gap:10px;min-width:0}
.ap-tool-plans .ap-tp-sheet .ap-doc [data-testid="document-text"]{padding:0;border:0;background:none}
.ap-tp-sheet-body{display:flex;flex-direction:column;gap:14px;min-width:0}
.ap-tp-part{border:1px solid var(--oc-border);border-radius:9px;min-width:0}
.ap-tp-part[data-done]{border-color:color-mix(in srgb,var(--oc-success) 50%,var(--oc-border));background:color-mix(in srgb,var(--oc-success) 9%,transparent)}
.ap-tp-part-h{display:flex;align-items:center;gap:11px;min-width:0;padding:12px 14px;list-style:none}
.ap-tp-part>summary{cursor:pointer;border-radius:8px}
.ap-tp-part>summary::-webkit-details-marker{display:none}
.ap-tp-part>summary:hover{background:color-mix(in srgb,var(--oc-fg) 4%,transparent)}
.ap-tp-part>summary:focus-visible{outline:2px solid var(--oc-focus);outline-offset:-2px;box-shadow:none}
.ap-tp-part-title{flex:1 1 auto;min-width:0;font-size:14px;font-weight:600;line-height:1.35;overflow-wrap:anywhere}
.ap-tool-plans .ap-tp-part>ul.ap-ticks{padding:0 14px 14px 14px}
.ap-tp-part .ap-tick-line[data-done="true"] .ap-tick-text{text-decoration:line-through;text-decoration-color:color-mix(in srgb,var(--oc-muted) 70%,transparent)}
@container ap-pages (max-width:700px){
.ap-tp-doc-in{grid-template-columns:minmax(0,1fr);gap:12px}
.ap-tp-page-rail{position:static;flex-direction:row;gap:12px;max-height:none;overflow:auto hidden;padding-bottom:8px}
.ap-tool-plans .ap-tp-page-rail button.ap-tp-page{width:64px;font-size:11px}
.ap-tp-page-rail .ap-page{padding:7px 7px;gap:3px}.ap-tp-page-rail .ap-page>i{height:3px}
.ap-tp-paper{padding:0;border:0;background:none;min-height:0}
.ap-tp-sheet{padding:18px 16px 20px;box-shadow:none}
}
@media(forced-colors:active){.ap-tp-page[aria-current] .ap-page{outline:2px solid Highlight;outline-offset:1px}.ap-tp-part[data-done]{border-color:CanvasText}.ap-tp-next{border-color:CanvasText}}
@media(pointer:coarse){${coarse(`html:not([${PHONE_LAYOUT_HOOKS.pointer}="fine"]) .ap-tool-plans`)}}
${coarse(`html[${PHONE_LAYOUT_HOOKS.pointer}="coarse"] .ap-tool-plans`)}
`;
