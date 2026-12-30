// What the detail of every planning tool's plan is made of: the header, the quiet corner that says how and when it was read, a
// task that opens in place, its links and facts, and a document's text. Each tool's own view brings the words; none of them imports another's.
import { mountSpinner } from '@openchamber/sdk/ui';
import { button, el, PHONE_LAYOUT_HOOKS, testid } from './components.ts';
import { isMarkdownDocument, parseDocumentMarkdown, renderDocumentMarkdown, withoutMarkup } from './document-markdown.ts';
import { absoluteTime } from './format.ts';
import type { InterfaceLanguage } from './i18n.ts';
import { statusMark, type MarkStatus } from './primitives.ts';
import { ageText, colon, listOf, psay, sentences, type FreshWords } from './project-plans-copy.ts';
import type { Placement } from './project-plans-scope.ts';
import { blockBar, freshDot, glyph, SHORT_LIST, type Blocks } from './project-plans-visuals.ts';
import { info } from './reading-ui.ts';

/** What the shell gives the detail of an open plan. */
export interface PlanFrame {
  placement: Placement;
  /** Back to all plans, which have the plan's place then. */
  all: () => void;
}

export const note = (id: string, text: string, className = 'ap-note'): HTMLElement => { const line = testid(el('p', className, text), id); line.setAttribute('role', 'status'); return line; };
export const busyLine = (id: string, label: string): HTMLElement => { const box = testid(el('div', 'ap-row ap-note'), id); mountSpinner(box, { size: 'sm', label }); return box; };
/** A native button in a line of facts. */
export function linkButton(id: string, text: string, run: () => void, busy = false): HTMLButtonElement {
  const control = testid(el('button', 'ap-link', text), id);
  control.type = 'button';
  if (busy) control.setAttribute('aria-busy', 'true');
  control.addEventListener('click', run);
  return control;
}
/** The trigger of a chooser is named by what it holds, not by its label alone. */
export function nameTrigger(holder: HTMLElement, name: string, title: string): void {
  const trigger = holder.querySelector<HTMLButtonElement>('.oc-sdk-trigger');
  if (!trigger) return;
  trigger.removeAttribute('aria-labelledby');
  trigger.setAttribute('aria-label', name);
  trigger.title = title;
}

// ---------------------------------------------------------------------------------------------
// When it was read
// ---------------------------------------------------------------------------------------------

// One quiet timer keeps painted times current while any is on the page and stops when none is.
let ticker: ReturnType<typeof setInterval> | null = null;
function tick(): void {
  const times = document.querySelectorAll<HTMLTimeElement>('time[data-plans-at]');
  if (!times.length) { if (ticker !== null) clearInterval(ticker); ticker = null; }
  for (const time of times) {
    const text = ageText(Number(time.dataset.plansAt), time.dataset.locale as InterfaceLanguage);
    if (time.textContent !== text) time.textContent = text;
  }
}
export function readingTime(at: number, locale: InterfaceLanguage): HTMLElement {
  const time = el('time', '', ageText(at, locale)), iso = new Date(at).toISOString();
  time.dateTime = iso;
  time.title = absoluteTime(iso, locale);
  time.dataset.plansAt = String(at);
  time.dataset.locale = locale;
  ticker ??= setInterval(tick, 30_000);
  return time;
}

/**
 * The quiet corner of a list or a plan: one ⓘ that holds how and when it was read, and what was not, and Refresh. What was not read
 * marks the ⓘ and is part of its name. Refresh is painted the same before, during and after a read, so focus stays on it.
 */
export function quietCorner(o: {
  id: string; info: { key: string; label: string }; at: number; busy: boolean; unread: readonly string[]; lines: readonly string[]; body?: HTMLElement | null;
  refresh: { id: string; run(): void } | null;
}, locale: InterfaceLanguage): HTMLElement {
  const corner = testid(el('div', 'ap-tp-corner'), o.id);
  if (o.at || o.unread.length || o.lines.length || o.body) {
    const content = testid(el('div', 'ap-tp-about'), `${o.id}-about`);
    for (const line of o.unread) content.append(el('p', 'ap-tp-unread', line));
    if (o.body) content.append(o.body);
    for (const line of o.lines) content.append(el('p', '', line));
    if (o.at) { const line = el('p'); line.append(colon(psay('lastRead', locale), '', locale), readingTime(o.at, locale)); content.append(line); }
    const more = info(o.info.key, o.unread.length ? sentences([o.info.label, o.unread[0]!], locale) : o.info.label, content);
    if (o.unread.length) more.dataset.unread = '';
    corner.append(more);
  }
  if (o.refresh) corner.append(iconButton(o.refresh.id, 'refresh', psay('refresh', locale), o.refresh.run, o.busy));
  return corner;
}
export function iconButton(id: string, name: 'back' | 'refresh', label: string, run: () => void, busy = false): HTMLButtonElement {
  const control = testid(el('button', 'ap-tp-icon'), id);
  control.type = 'button';
  control.setAttribute('aria-label', label);
  control.title = label;
  if (busy) control.setAttribute('aria-busy', 'true');
  control.append(glyph(name));
  control.addEventListener('click', run);
  return control;
}

// ---------------------------------------------------------------------------------------------
// The header
// ---------------------------------------------------------------------------------------------

/** The top of every open plan: the way back, its title, its one main action and the corner; under it how far it is. */
export function planHead(o: {
  id: string; frame: PlanFrame; title: { id: string; text: string; full?: string };
  /** The main action, and the place for what came of it. */
  main?: { button: HTMLElement; result: HTMLElement } | null;
  corner: HTMLElement | null;
  score?: { id: string; count: Blocks | null; /** More of them are done than at an earlier reading. */ fresh?: FreshWords | null; /** Said in the count's place, or beside it. */ word?: { id: string; text: string; tone: string } | null } | null;
  end?: HTMLElement | null;
}, locale: InterfaceLanguage): HTMLElement {
  const { frame, score } = o, head = testid(el('header', 'ap-tp-head'), o.id), top = el('div', 'ap-tp-top');
  head.dataset.placement = frame.placement;
  // On the rail the panel's heading is the second level.
  const title = testid(el(frame.placement === 'rail' ? 'h3' : 'h2', 'ap-plan-title', o.title.text), o.title.id);
  title.tabIndex = -1;
  title.title = o.title.full ?? o.title.text;
  const lead = el('div', 'ap-tp-lead');
  lead.append(iconButton('tool-plans-all', 'back', psay('allPlans', locale), frame.all), title);
  top.append(lead);
  const tools = el('div', 'ap-tp-tools');
  if (o.end) tools.append(o.end);
  if (o.main) tools.append(o.main.button);
  if (o.corner) tools.append(o.corner);
  if (tools.childElementCount) top.append(tools);
  head.append(top);
  if (score && (score.count || score.word)) {
    const line = el('div', 'ap-tp-score');
    if (score.count) {
      const { done, total } = score.count, held = testid(el('span', 'ap-tp-fraction'), score.id), seen = el('span', '', `/${total}`);
      seen.setAttribute('aria-hidden', 'true');
      seen.prepend(el('strong', '', String(done)));
      held.append(seen, el('span', 'ap-sr', psay('counted', locale, { d: done, t: total })));
      line.append(held);
      if (score.fresh) {
        const { count, short, more } = score.fresh, said = testid(el('span', 'ap-tp-more'), `${score.id}-fresh`), seen = el('span'), brief = el('span', 'ap-tp-more-brief', count);
        seen.setAttribute('aria-hidden', 'true');
        seen.title = more;
        seen.append(el('span', 'ap-tp-more-since', short), brief);
        said.append(seen, el('span', 'ap-sr', more));
        line.append(said);
      }
      line.append(blockBar(score.count, 'ap-blocks-big'));
    }
    if (score.word) { const word = testid(el('span', 'ap-plan-status', score.word.text), score.word.id); word.dataset.status = score.word.tone; line.append(word); }
    head.append(line);
  }
  if (o.main) head.append(o.main.result);
  return head;
}

// ---------------------------------------------------------------------------------------------
// A task that opens in place, its links and its facts
// ---------------------------------------------------------------------------------------------

/** On a closed fold: something in it was done since an earlier reading. Of several times the earliest is true of all. */
export function foldNews(rows: readonly (FreshWords | null | undefined)[], locale: InterfaceLanguage): HTMLElement[] {
  const first = rows.reduce<FreshWords | null>((found, at) => at && (!found || at.at < found.at) ? at : found, null);
  if (!first) return [];
  const news = testid(el('span', 'ap-tp-fold-news'), 'fold-news');
  news.append(freshDot(first.task), el('span', 'ap-sr', listOf(['', first.task], locale)));
  return [news];
}
/** The row of a task or group: its mark, its name, and at the end how many of its own steps are ticked. Opened, `body` stands below it. */
export function openingRow(o: { id: string; key: string; group?: string; open: boolean; mark: HTMLElement; bar?: { done: number; total: number } | null; lead?: string | null; name: string; lines: readonly string[]; label: string; /** It was done since an earlier reading: the words of its dot, which `label` has too. */ fresh?: string | null; toggle(): void; body: () => HTMLElement }): HTMLElement {
  const item = el('li', 'ap-trow-li'), row = testid(el('button', 'ap-tp-row ap-tp-item'), o.id);
  if (o.group !== undefined) item.dataset.group = o.group;
  if (o.open) item.dataset.open = '';
  row.type = 'button';
  row.dataset.focusKey = o.key;
  row.setAttribute('aria-expanded', String(o.open));
  row.setAttribute('aria-label', o.label);
  const words = el('span', 'ap-tp-words'), name = el('span', 'ap-tp-name');
  if (o.lead) name.append(el('span', 'ap-tp-id', o.lead), ' ');
  name.append(o.name);
  words.append(name);
  for (const line of o.lines) words.append(el('span', 'ap-tp-line', line));
  if (o.fresh) row.append(freshDot(o.fresh));
  row.append(o.mark, words);
  if (o.bar && o.bar.total > 0) { const end = el('span', 'ap-tp-end'); end.append(blockBar(o.bar), el('span', 'ap-tp-count', `${o.bar.done}/${o.bar.total}`)); row.append(end); }
  row.addEventListener('click', o.toggle);
  item.append(row);
  if (o.open) item.append(o.body());
  return item;
}

export interface LinkLine { text: string; notes?: readonly (string | null)[]; /** Leads to another task. */ to?: { id: string; mark: MarkStatus; jump(): void } | null }
/** A titled list of links, or null when there is none. */
export function linkSection(id: string, title: string, lines: readonly LinkLine[], locale: InterfaceLanguage, more = 0): HTMLElement | null {
  if (!lines.length) return null;
  const part = testid(el('div', 'ap-tp-links'), id), list = el('ul', 'ap-tp-links-list');
  part.append(el('h4', 'ap-tp-links-h', title));
  for (const line of lines) {
    const item = el('li'), row = el(line.to ? 'button' : 'span', 'ap-tp-link');
    if (line.to) {
      const { id: jump, mark, jump: run } = line.to, control = row as HTMLButtonElement;
      control.type = 'button';
      testid(control, jump).addEventListener('click', run);
      control.append(statusMark(mark, { decorative: true }));
    }
    const words = el('span', 'ap-tp-link-words'), notes = (line.notes ?? []).filter((text): text is string => text !== null);
    words.append(el('span', 'ap-tp-link-name', line.text));
    if (notes.length) words.append(el('span', 'ap-sr', listOf(['', ''], locale)), el('span', 'ap-tp-link-note', listOf(notes, locale)));
    row.append(words); item.append(row); list.append(item);
  }
  if (lines.length > SHORT_LIST) list.dataset.long = '';
  if (more > 0) list.append(el('li', 'ap-tp-link-note', psay('andMore', locale, { n: more })));
  part.append(list);
  return part;
}
/** Escape inside an open plan closes the selected card's details first, wherever focus is. Only then does it lead out of the plan. */
export function escapeCloses(box: HTMLElement, close: () => boolean | undefined): void {
  box.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !event.defaultPrevented && !(event.target as Element).closest('[role="menu"],[role="listbox"],.ap-info[data-open]') && close()) event.preventDefault();
  });
}
export function factList(facts: readonly (readonly [string, string | HTMLElement | null])[]): HTMLElement {
  const list = el('dl', 'ap-tp-facts');
  for (const [name, value] of facts) {
    if (value === null) continue;
    const held = el('dd');
    held.append(value);
    list.append(el('dt', '', name), held);
  }
  return list;
}

// ---------------------------------------------------------------------------------------------
// Documents
// ---------------------------------------------------------------------------------------------

/** A document's text as inert Markdown without what is written for programs, or as it is. `key` names one document as read at one time: Find and the scroll position keep to it. */
export function documentText(wrap: HTMLElement, o: { path: string; text: string; key: string; openUrl(url: string): void }, locale: InterfaceLanguage): void {
  wrap.dataset.findKey = o.key;
  const tokens = isMarkdownDocument(o.path) ? parseDocumentMarkdown(withoutMarkup(o.text)) : null;
  const body = testid(tokens ? el('div', 'ap-doc-markdown') : el('pre', 'ap-tp-plain'), 'document-text');
  body.tabIndex = 0;
  body.dataset.scrollKey = `plan-doc-${o.key}`;
  if (tokens) renderDocumentMarkdown(body, tokens, locale, o.openUrl); else body.textContent = o.text;
  wrap.append(body);
}
export function failedLine(id: string, text: string, locale: InterfaceLanguage, retry: () => void): { box: HTMLElement; retry: HTMLElement } {
  const box = testid(el('div', 'ap-tp-failed'), id);
  box.append(el('p', '', text));
  return { box, retry: button(box, `${id}-retry`, psay('tryAgain', locale), retry, 'outline') };
}

const coarse = (prefix: string) => `${prefix} .ap-tool-plans button.ap-tp-row{min-height:44px}
${prefix} .ap-tp-details button.ap-tp-link{min-height:44px;align-items:center}
${prefix} .ap-tp-corner .ap-info-btn,${prefix} .ap-tool-plans button.ap-tp-icon{width:44px;height:44px}`;
export const PLAN_PARTS_CSS = `
.ap-tp-corner{display:flex;align-items:center;gap:2px;flex:none;margin-inline-start:auto}
.ap-tp-corner .ap-info-btn,.ap-tool-plans button.ap-tp-icon{display:inline-grid;place-items:center;box-sizing:border-box;width:30px;height:30px;padding:0;border:0;border-radius:8px;background:none;color:var(--oc-muted);cursor:pointer}
.ap-tool-plans button.ap-tp-icon:hover{background:var(--oc-hover);color:var(--oc-fg)}
.ap-tool-plans button.ap-tp-icon:focus-visible{outline:2px solid var(--oc-focus);outline-offset:1px}
.ap-tp-icon[aria-busy="true"]>svg{opacity:.45}
.ap-tp-corner .ap-info[data-unread]>.ap-info-btn::after{content:'';position:absolute;top:4px;inset-inline-end:4px;width:7px;height:7px;border-radius:50%;background:var(--oc-warning);box-shadow:0 0 0 1.5px var(--oc-bg)}
.ap-tp-about{display:flex;flex-direction:column;gap:6px;min-width:0;overflow-wrap:anywhere}
.ap-tp-about>p{margin:0}
.ap-tp-unread{color:var(--oc-warning-text,var(--oc-warning))}
.ap-tool-plans{display:flex;flex-direction:column;gap:12px;min-width:0}
.ap-tp-result:has(>.ap-draft-result:is([data-state="none"],[data-state="pending"]):only-child),.ap-tp-result:empty{display:none}
/* On the rail the views keep their places, whichever is open: beside the map's tools, beside the list's filter and alone. */
.ap[data-surface="panel"] .ap-tool-plans .ap-surface-view-switch:not(.ap-reading-switch){flex:0 1 auto;align-self:flex-start;width:fit-content}
.ap[data-surface="panel"] .ap-tool-plans .ap-surface-view-switch:not(.ap-reading-switch) .oc-sdk-btn[data-size]{padding-inline:8px}
@media(min-width:700px){.ap[data-surface="panel"] .ap-tool-plans .ap-surface-view-switch:not(.ap-reading-switch) .oc-sdk-btn[data-size]{padding-inline:16px}}
.ap-tool-plans .ap-note{overflow-wrap:anywhere}
.ap-tp-head{display:flex;flex-direction:column;gap:10px;min-width:0}
.ap-tp-head>p{margin:0}
.ap-tp-top{display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px;min-width:0}
.ap-tp-lead{display:flex;align-items:center;gap:10px;flex:1 1 9rem;min-width:0}
.ap-tp-lead>.ap-plan-title{margin:0;min-width:0;font-size:18px;font-weight:600;line-height:1.3;overflow-wrap:anywhere}
.ap-tool-plans .ap-tp-lead>button.ap-tp-icon{flex:none;background:color-mix(in srgb,var(--oc-fg) 5%,transparent);color:var(--oc-fg)}
.ap-tp-tools{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-inline-start:auto;min-width:0}
.ap-tp-score{display:flex;flex-wrap:wrap;align-items:center;gap:6px 14px;min-width:0}
.ap-tp-score>.ap-blocks{flex:1 1 8rem;width:auto}
.ap-tp-fraction{flex:none;font-size:15px;font-weight:600;color:var(--oc-muted);font-variant-numeric:tabular-nums;line-height:1}
.ap-tp-fraction strong{font-size:26px;font-weight:700;letter-spacing:-.02em;color:var(--oc-fg)}
.ap-tp-score>.ap-tp-more{margin-inline-end:0;font-size:13px}
.ap-tp-more-brief{display:none}
@media(max-width:479.98px){.ap-tp-more-since{display:none}.ap-tp-more-brief{display:inline}}
.ap-tool-plans h3.ap-pgroup-h{margin:0}
.ap-tool-plans ul.ap-pgroup-rows{margin:0;padding:0;list-style:none}
.ap-tool-plans .ap-pgroup+.ap-pgroup{margin-top:0}
.ap-tool-plans .ap-fold>summary.ap-pgroup-h{color:var(--oc-muted)}
.ap-tool-plans button.ap-tp-row{display:flex;flex-wrap:wrap;align-items:center;column-gap:9px;row-gap:0;box-sizing:border-box;width:calc(100% + 12px);min-height:32px;margin:0 -6px;padding:4px 6px;border:0;border-radius:6px;background:none;font:inherit;color:inherit;text-align:start;cursor:pointer}
.ap-tool-plans .ap-tp-row>.ap-trow-title{flex-basis:6rem}
.ap-tool-plans button.ap-tp-row:hover{background:var(--oc-hover)}
.ap-tool-plans button.ap-tp-row:focus-visible{outline:2px solid var(--oc-focus);outline-offset:-2px}
.ap-tp-fold-news{display:inline-flex;align-items:center;margin-inline-start:7px}
details[open]>summary>.ap-tp-fold-news{display:none}
/* In the row's own margin, so neither the mark nor the words move. */
.ap-tp-item{position:relative}
.ap-tp-item>.ap-fresh{position:absolute;inset-inline-start:0;top:calc(50% - 3px);width:6px;height:6px}
.ap-tool-plans button.ap-tp-item{flex-wrap:nowrap;min-height:38px;padding:6px 8px;column-gap:11px}
.ap-tp-end{flex:0 1 11rem;display:flex;align-items:center;gap:10px;min-width:0}
.ap-tp-end>.ap-tp-count{min-width:2.4em;text-align:end;font-weight:500;color:var(--oc-muted)}
.ap-tp-words{display:flex;flex-direction:column;gap:1px;flex:1 1 0;min-width:0}
.ap-tp-name{line-height:1.4;overflow-wrap:anywhere}
.ap-tp-id{color:var(--oc-muted);font-variant-numeric:tabular-nums}
.ap-tp-line{font-size:11.5px;line-height:1.4;color:var(--oc-muted);overflow-wrap:anywhere}
.ap-tool-plans li[data-group="done"]:not([data-open]) .ap-tp-name{color:var(--oc-muted)}
.ap-tool-plans li[data-open]{margin:2px -6px 4px;padding:0 6px 10px;border-radius:8px;background:color-mix(in srgb,var(--oc-fg) 4%,transparent)}
.ap-tool-plans li>.ap-tp-details{padding:4px 0 0 25px}
.ap-tp-details{display:flex;flex-direction:column;gap:10px;min-width:0}
.ap-tp-details>p{margin:0;font-size:12.5px;line-height:1.4;overflow-wrap:anywhere}
.ap-tp-links{display:flex;flex-direction:column;gap:3px;min-width:0}
.ap-tp-links-h{margin:0;font-size:12px;font-weight:600}
.ap-tp-links-list{display:flex;flex-direction:column;gap:1px;margin:0;padding:0;list-style:none}
.ap-tp-link{display:flex;align-items:flex-start;gap:8px;min-width:0;font-size:12.5px;line-height:1.35}
button.ap-tp-link{box-sizing:border-box;width:calc(100% + 12px);margin:0 -6px;padding:4px 6px;border:0;border-radius:6px;background:none;color:inherit;font:inherit;font-size:12.5px;line-height:1.35;text-align:start;cursor:pointer}
button.ap-tp-link:hover{background:var(--oc-hover)}
button.ap-tp-link:focus-visible{outline:2px solid var(--oc-focus);outline-offset:-2px}
.ap-tp-link>.ap-mark{margin-top:1px}
.ap-tp-link-words{display:flex;flex-direction:column;min-width:0}
.ap-tp-link-name{overflow-wrap:anywhere}
.ap-tp-link-note{font-size:11.5px;color:var(--oc-muted);overflow-wrap:anywhere}
.ap-tp-facts{display:grid;grid-template-columns:fit-content(45%) minmax(0,1fr);gap:3px 12px;margin:0;font-size:12px}
.ap-tp-facts dt{color:var(--oc-muted);overflow-wrap:anywhere}
.ap-tp-facts dd{margin:0;min-width:0;overflow-wrap:anywhere}
.ap-tp-map{display:flex;flex-direction:column;gap:8px;min-width:0}
.ap-tp-plan{display:flex;flex-direction:column;gap:12px;min-width:0}
.ap-tp-map>p{margin:0}
.ap-tp-selected{display:flex;flex-direction:column;gap:8px;min-width:0}
.ap-tp-selected>p{margin:0}
.ap-tp-selected .ap-link{align-self:flex-start;text-align:start}
.ap-tp-state{display:flex;align-items:center;gap:8px;font-size:12.5px}
.ap-tp-failed{display:flex;flex-direction:column;align-items:flex-start;gap:6px}
.ap-tp-failed>p{margin:0}
.ap-tp-plain{white-space:pre-wrap;overflow-wrap:anywhere}
.ap-tool-plans .ap-document-view,.ap-tool-plans .ap-document-view>.ap-doc{flex:none}
.ap-tool-plans .ap-document-view [data-testid=document-text]{flex:none;min-height:0;max-height:none}
@media(max-width:560px){.ap-tp-end{flex-basis:5.5rem;gap:7px}}
@media(max-width:300px){.ap-tp-end>.ap-blocks{display:none}.ap-tp-end{flex:none}.ap-tp-facts{grid-template-columns:minmax(0,1fr)}.ap-tp-facts dd{margin-bottom:4px}.ap-tool-plans li>.ap-tp-details{padding-inline-start:0}}
@media(forced-colors:active){.ap-tool-plans button.ap-tp-row:focus-visible,button.ap-tp-link:focus-visible{outline-color:Highlight}.ap-tool-plans li[data-open]{outline:1px solid CanvasText}.ap-tool-plans .ap-plan-status{border:1px solid CanvasText}}
@media(pointer:coarse){${coarse(`html:not([${PHONE_LAYOUT_HOOKS.pointer}="fine"])`)}}
${coarse(`html[${PHONE_LAYOUT_HOOKS.pointer}="coarse"]`)}
`;
