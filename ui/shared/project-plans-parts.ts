// What the detail of every planning tool's plan is made of: the header, the line that says when it was read, a task that opens
// in place, its links and facts, and a document. Each tool's own view brings the words; none of them imports another's.
import { mountSelect, mountSpinner, type SelectOption } from '@openchamber/sdk/ui';
import { button, el, markLineStarts, PHONE_LAYOUT_HOOKS, testid } from './components.ts';
import { isMarkdownDocument, parseDocumentMarkdown, renderDocumentMarkdown } from './document-markdown.ts';
import { documentView } from './document-view.ts';
import { absoluteTime } from './format.ts';
import type { InterfaceLanguage } from './i18n.ts';
import { statusMark, type MarkStatus } from './primitives.ts';
import { ageText, colon, listOf, psay } from './project-plans-copy.ts';
import type { Placement } from './project-plans-scope.ts';

/** What the shell gives the detail of an open plan. */
export interface PlanFrame {
  placement: Placement;
  /** The chooser of all listed plans: on the rail and the narrow board, never beside the list. */
  chooser: HTMLElement | null;
  /** The way back to the list, where the plan has taken its place. */
  all: HTMLElement | null;
  /** When the list was read, where it stands beside the plan; else 0. */
  listAt: number;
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

/** What was read, when, Refresh and the way to the list. Refresh is painted the same before, during and after a read, so focus stays on it. */
export function readingLine(o: { id: string; before?: readonly HTMLElement[]; at: number; busy: boolean; refresh: { id: string; run(): void } | null; all?: HTMLElement | null }, locale: InterfaceLanguage): HTMLElement {
  const line = testid(el('div', 'ap-meta ap-tp-reading'), o.id);
  line.append(...o.before ?? []);
  if (o.at) line.append(readingTime(o.at, locale));
  if (o.refresh) line.append(linkButton(o.refresh.id, psay('refresh', locale), o.refresh.run, o.busy));
  if (o.all) line.append(o.all);
  markLineStarts(line);
  return line;
}

/** Beside the list one Refresh reads both: only a plan that is older or newer than the list says its own age there. */
export function ownAge(id: string, at: number, frame: PlanFrame, locale: InterfaceLanguage): HTMLElement | null {
  return at && frame.listAt && Math.abs(frame.listAt - at) >= 60_000 ? readingLine({ id, at, busy: false, refresh: null }, locale) : null;
}

// ---------------------------------------------------------------------------------------------
// The header
// ---------------------------------------------------------------------------------------------

export function planHead(o: {
  id: string; className?: string; frame: PlanFrame; title: { id: string; text: string; full?: string };
  chip?: { id: string; word: string; status: string; title?: string } | null; counts?: HTMLElement | null; end?: HTMLElement | null;
}, locale: InterfaceLanguage): HTMLElement {
  const { frame } = o, head = testid(el('header', `ap-plan-head ap-tp-head${o.className ? ` ${o.className}` : ''}`), o.id);
  head.dataset.placement = frame.placement;
  const top = el('div', 'ap-plan-top'), lead = el('div', 'ap-plan-lead');
  // On the rail the panel's heading is the second level.
  const title = testid(el(frame.placement === 'rail' ? 'h3' : 'h2', 'ap-plan-title', o.title.text), o.title.id);
  title.tabIndex = -1;
  title.title = o.title.full ?? o.title.text;
  lead.append(title);
  // Beside the list the title is enough; elsewhere it is the chooser, and the heading stays for assistive technology.
  if (frame.chooser) { title.classList.add('ap-sr'); lead.append(frame.chooser); }
  top.append(lead);
  if (o.chip || o.counts) {
    const line = el('div', 'ap-plan-status-line');
    if (o.chip) {
      const chip = testid(el('span', 'ap-plan-status', o.chip.word), o.chip.id);
      chip.dataset.status = o.chip.status;
      if (o.chip.title) chip.title = o.chip.title;
      line.append(chip);
      if (o.counts) line.append(el('span', 'ap-sr', listOf(['', ''], locale)));
    }
    if (o.counts) line.append(o.counts);
    top.append(line);
  }
  if (o.end) top.append(o.end);
  head.append(top);
  return head;
}

// ---------------------------------------------------------------------------------------------
// A task that opens in place, its links and its facts
// ---------------------------------------------------------------------------------------------

/** The row of a task: its mark, its name and the lines under it. Opened, `body` stands below it. */
export function openingRow(o: { id: string; key: string; group?: string; open: boolean; mark: MarkStatus; lead?: string | null; name: string; lines: readonly string[]; label: string; toggle(): void; body: () => HTMLElement }): HTMLElement {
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
  row.append(statusMark(o.mark, { decorative: true }), words);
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
  if (more > 0) list.append(el('li', 'ap-tp-link-note', psay('andMore', locale, { n: more })));
  part.append(list);
  return part;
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

/** The Document view of a plan: a chooser that names the document, Find, and `body`. */
export function documentPane(owner: HTMLElement, o: { id: string; label: string; value: string; options: SelectOption[]; choose(id: string): void; back(): void; body: HTMLElement }, locale: InterfaceLanguage): void {
  const view = documentView(owner, locale, o.back, o.body);
  // The chooser names the document; the heading stays for assistive technology.
  const heading = view.querySelector<HTMLElement>('[data-testid="document-heading"]');
  heading?.classList.add('ap-sr');
  const picker = testid(el('div', 'ap-picker ap-title-picker ap-tp-doc-chooser'), o.id);
  mountSelect(picker, { label: psay('docChooser', locale), value: o.value, options: o.options, onChange: id => { if (id !== o.value) o.choose(id); } });
  nameTrigger(picker, colon(psay('docChooser', locale), o.label, locale), o.label);
  if (heading) heading.after(picker); else view.prepend(picker);
  owner.append(view);
}
/** A document's text as inert Markdown, or as it is. `key` names one document as read at one time: Find and the scroll position keep to it. */
export function documentText(wrap: HTMLElement, o: { path: string; text: string; key: string; openUrl(url: string): void }, locale: InterfaceLanguage): void {
  wrap.dataset.findKey = o.key;
  const tokens = isMarkdownDocument(o.path) ? parseDocumentMarkdown(o.text) : null;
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
${prefix} .ap-tp-doc-chooser .oc-sdk-trigger{min-height:44px;min-width:44px}`;
export const PLAN_PARTS_CSS = `
.ap-tp-reading>.ap-info::before{content:none}.ap-tp-reading>.ap-info{margin-inline-start:-10px}
.ap-tool-plans{display:flex;flex-direction:column;gap:12px;min-width:0}
.ap-tp-plan .ap-view-row>.ap-surface-view-switch{flex-basis:200px}
.ap-tool-plans .ap-note{overflow-wrap:anywhere}
.ap-tp-head{display:flex;flex-direction:column;gap:6px;min-width:0}
.ap-tp-head>p{margin:0}
.ap-tool-plans h3.ap-pgroup-h{margin:0}
.ap-tool-plans ul.ap-pgroup-rows{margin:0;padding:0;list-style:none}
.ap-tool-plans .ap-pgroup+.ap-pgroup{margin-top:0}
.ap-tool-plans .ap-fold>summary.ap-pgroup-h{color:var(--oc-muted)}
.ap-tool-plans button.ap-tp-row{display:flex;flex-wrap:wrap;align-items:center;column-gap:9px;row-gap:0;box-sizing:border-box;width:calc(100% + 12px);min-height:32px;margin:0 -6px;padding:4px 6px;border:0;border-radius:6px;background:none;font:inherit;color:inherit;text-align:start;cursor:pointer}
.ap-tool-plans .ap-tp-row>.ap-trow-title{flex-basis:6rem}
.ap-tool-plans button.ap-tp-row:hover{background:var(--oc-hover)}
.ap-tool-plans button.ap-tp-row:focus-visible{outline:2px solid var(--oc-focus);outline-offset:-2px}
.ap-tool-plans button.ap-tp-item{flex-wrap:nowrap;align-items:flex-start;padding-block:5px}
.ap-tool-plans button.ap-tp-item>.ap-mark{margin-top:2px}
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
.ap-tp-head[data-placement="board"] .ap-plan-lead{min-width:0}
.ap-tp-head-count{font-size:13px;color:var(--oc-fg);font-variant-numeric:tabular-nums}
.ap-tp-map>p{margin:0}
.ap-tp-selected{display:flex;flex-direction:column;gap:8px;min-width:0}
.ap-tp-selected>p{margin:0}
.ap-tp-state{display:flex;align-items:center;gap:8px;font-size:12.5px}
.ap-tp-failed{display:flex;flex-direction:column;align-items:flex-start;gap:6px}
.ap-tp-failed>p{margin:0}
.ap-tp-doc-chooser{flex:1 1 6rem;min-width:0;max-width:100%}
.ap-tp-doc-chooser .oc-sdk-select{max-width:100%;min-width:0}
.ap-tp-doc-chooser .oc-sdk-trigger{max-width:100%;color:var(--oc-fg);font-size:13px;font-weight:600}
.ap-tp-doc-chooser .oc-sdk-trigger-value{display:block;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ap-tp-doc-chooser .oc-sdk-trigger-chevron{order:0;flex:none}
.ap-tp-plain{white-space:pre-wrap;overflow-wrap:anywhere}
.ap-tool-plans .ap-document-view,.ap-tool-plans .ap-document-view>.ap-doc{flex:none}
.ap-tool-plans .ap-document-view [data-testid=document-text]{flex:none;min-height:0;max-height:none}
@media(max-width:300px){.ap-tp-facts{grid-template-columns:minmax(0,1fr)}.ap-tp-facts dd{margin-bottom:4px}.ap-tool-plans li>.ap-tp-details{padding-inline-start:0}}
@media(forced-colors:active){.ap-tool-plans button.ap-tp-row:focus-visible,button.ap-tp-link:focus-visible{outline-color:Highlight}.ap-tool-plans li[data-open]{outline:1px solid CanvasText}.ap-tool-plans .ap-plan-status{border:1px solid CanvasText}.ap-tp-doc-chooser .oc-sdk-trigger{border:1px solid ButtonText}}
@media(pointer:coarse){${coarse(`html:not([${PHONE_LAYOUT_HOOKS.pointer}="fine"])`)}}
${coarse(`html[${PHONE_LAYOUT_HOOKS.pointer}="coarse"]`)}
`;
