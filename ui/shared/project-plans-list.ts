// The one list of a project's plans: a grid of cards, the same for every planning tool. Each tool's reader hands over its plans as
// data (`ToolSection`); this view alone decides how the list looks and in which order the plans stand.
import { mountSelect, type SelectOption } from '@openchamber/sdk/ui';
import { el, testid } from './components.ts';
import type { InterfaceLanguage } from './i18n.ts';
import { loadingBlock } from './notices.ts';
import { icon, statusMark } from './primitives.ts';
import { TOOL_NAMES, type PlanningTool } from './planning-tools.ts';
import { colon, listOf, psay, sentences, type FreshWords } from './project-plans-copy.ts';
import { foldNews, nameTrigger, note, quietCorner } from './project-plans-parts.ts';
import type { Placement, ScopeProblem } from './project-plans-scope.ts';
import { blockBar, blockWall, miniMap, type Blocks, type MiniTask } from './project-plans-visuals.ts';

/**
 * Where a plan stands among the open ones, from what the list itself says: a drawing that arrives later moves no card. `problems`:
 * its tasks may all be done, and its tool found something that is not.
 */
export const PLAN_RANK = { person: 0, started: 1, problems: 2, untouched: 3, noTasks: 4, over: 5 } as const;
export interface PlanRow {
  /** Unique among the tool's plans; what the reader opens. */
  key: string;
  title: string;
  /** The whole title when the shown one is shortened. */
  full?: string;
  /** What the tool says of this plan in a few words. Always spoken; seen where `shown` is set. */
  word: string | null;
  /** The word says something the bar does not. */
  shown?: boolean;
  /** Done and all, or null when that is not known or there is nothing to count. */
  count: { done: number; total: number } | null;
  /** More of them are done than when this plan was last read here. */
  fresh?: FreshWords | null;
  /** What else is known of the counted tasks. */
  parts?: Omit<Blocks, 'done' | 'total'>;
  /** Said instead of a count. */
  noCount?: string;
  /** The tool itself says that a person is needed. */
  person?: boolean;
  rank: number;
  /** Only a text, in which its tool has no task, no state and no record: it stands behind a fold of its own. Every tool has the same rule. */
  note?: boolean;
  /** Its tool keeps it as the current plan and recorded the rail's session for it. That says nothing about what the session does now. */
  mine?: boolean;
  /** Its details can bring a small map: the first cards keep a place for it. */
  draws?: boolean;
  /** The tasks its small map draws. Absent while nothing of them was read; null when there is nothing to draw. */
  drawing?: readonly MiniTask[] | null;
}
/** Finished or archived plans, folded at the end of the list. */
export interface PlanFold {
  /** Read already: opening it reads nothing. */
  read: boolean;
  busy: boolean;
  rows: readonly PlanRow[];
  /** There are more than `rows`. */
  openEnded?: boolean;
  /** What stands above the cards: why some are missing. */
  notes: readonly HTMLElement[];
  /** Said when it was read in full and holds nothing. */
  empty: string | null;
  more?: HTMLElement | null;
}
export interface ToolSection {
  tool: PlanningTool;
  /** `reading`: nothing to show yet. `none`: the folder does not use the tool. `failed`: nothing could be read. */
  state: 'reading' | 'none' | 'failed' | 'read';
  busy: boolean;
  /** When what is shown was read; 0 when nothing was. */
  at: number;
  /** How it was read, behind the list's ⓘ. */
  how: string | null;
  /** Always seen, above the cards: what failed. */
  notes: readonly HTMLElement[];
  /** Behind the list's ⓘ, which is marked then: what was not read, and may be missing. */
  unread: readonly string[];
  /** Behind the list's ⓘ: what is not listed here on purpose. */
  facts?: readonly string[];
  rows: readonly PlanRow[];
  /** The tool has plans that are not listed here. */
  openEnded?: boolean;
  /** Said when there are no plans to show at all. */
  empty: string | null;
  more?: HTMLElement | null;
  /** The tool's own helpers for a new plan. */
  actions?: HTMLElement | null;
  fold: PlanFold | null;
}
export interface PlanCard { tool: PlanningTool; row: PlanRow }

export interface ScopeChoice { id: string; label: string; kind: 'project' | 'worktree' | 'repository' }
export interface PlanListModel {
  placement: Placement;
  /** The list is the narrow column beside an open plan. Otherwise it has the whole width to itself. */
  beside: boolean;
  scope: { problem: ScopeProblem; label: string; kind: ScopeChoice['kind']; value: string | null; /** Null on the rail, where the folder is the session's. */ options: readonly ScopeChoice[] | null };
  sections: readonly ToolSection[];
  /** The unfinished plans, in their order, and apart from them what is only a text. */
  cards: readonly PlanCard[];
  texts: readonly PlanCard[];
  /** Tools that are still being read and may turn out not to be used here. */
  pending: boolean;
  busy: boolean;
  /** The reader pressed Refresh, and it is not over. */
  asked: boolean;
  /** Said for no tool in particular: always seen, and behind the ⓘ. */
  notes: readonly HTMLElement[];
  unread: readonly string[];
  /** The plan open beside the list. */
  open: { tool: PlanningTool; key: string } | null;
  foldOpen: boolean;
  textsOpen: boolean;
  /** So many of the first cards keep the place of their drawing, however narrow the list is. */
  drawn: number;
}
export interface PlanListCalls {
  refresh(): void; scope(id: string): void;
  pick(tool: PlanningTool, key: string): void;
  fold(open: boolean): void;
  foldTexts(open: boolean): void;
}

export const rowKey = (tool: PlanningTool, key: string): string => `${tool}:${key}`;
/** The unfinished plans of every tool: what needs a person, what is under way, what has open problems, what has not begun, and last what only has to be put away. */
export const orderedCards = (sections: readonly ToolSection[]): PlanCard[] =>
  sections.flatMap(section => section.rows.map(row => ({ tool: section.tool, row }))).sort((a, b) => a.row.rank - b.row.rank);

/** What a card says besides its title. */
export function rowWords(row: PlanRow, locale: InterfaceLanguage): string[] {
  return [row.count ? psay('counted', locale, { d: row.count.done, t: row.count.total }) : row.noCount ?? '', row.fresh?.more ?? '', row.person ? psay('needsYou', locale) : '', row.word ?? ''].filter(Boolean);
}
function planCard({ tool, row }: PlanCard, how: { small: boolean; place: boolean; named: boolean }, model: PlanListModel, calls: PlanListCalls, locale: InterfaceLanguage): HTMLElement {
  const item = el('li', 'ap-tp-cell'), card = testid(el('button', 'ap-tp-card'), 'tool-plans-row');
  card.type = 'button';
  card.dataset.focusKey = rowKey(tool, row.key);
  card.dataset.tool = tool;
  if (how.small) card.dataset.small = '';
  if (model.open?.tool === tool && model.open.key === row.key) card.setAttribute('aria-current', 'true');
  card.setAttribute('aria-label', sentences([row.full ?? row.title, listOf(rowWords(row, locale), locale), how.named ? TOOL_NAMES[tool] : ''], locale));
  const kept = row.draws === true && how.place, picture = !how.small && (kept || row.count !== null || (row.draws && row.drawing !== undefined)) ? el('span', 'ap-tp-thumb') : null;
  if (picture) {
    // Its place is there before the drawing is, so nothing moves when it arrives. Too many tasks for a map are a wall of blocks.
    const drawing = row.drawing ? miniMap(row.drawing, { width: 300, height: 124 }) : null, unread = !kept && row.drawing === undefined;
    picture.setAttribute('aria-hidden', 'true');
    // Past the first cards the picture is there only where cards stand side by side, whether it was read by then or not.
    if (!kept) picture.dataset.further = '';
    // Its tasks are not read yet: what the list counted is the picture until its card comes into view.
    if (unread) picture.dataset.counted = '';
    if (drawing) picture.append(drawing);
    else if (row.count && (unread || row.drawing === null)) picture.append(blockWall({ ...row.count, ...row.parts }));
    card.append(picture);
  }
  const body = el('span', 'ap-tp-card-body'), top = el('span', 'ap-tp-card-top'), title = el('span', 'ap-tp-card-title', row.title);
  title.title = row.full ?? row.title;
  top.append(title);
  if (row.count && row.fresh) { const more = testid(el('span', 'ap-tp-more', row.fresh.count), 'tool-plans-fresh'); more.title = row.fresh.more; top.append(more); }
  if (row.count) top.append(el('span', 'ap-tp-count', `${row.count.done}/${row.count.total}`));
  body.append(top);
  if (row.count) body.append(blockBar({ ...row.count, ...row.parts }));
  if (row.person) {
    const asks = el('span', 'ap-tp-person');
    asks.append(statusMark('blocked', { decorative: true }), el('span', '', psay('needsYou', locale)));
    // On the picture's edge, whether it is a map by now or not: neither a map nor a chip that arrives with it changes the card's height.
    if (picture) asks.dataset.edge = '';
    body.append(asks);
  }
  const line = row.shown && row.word ? row.word : row.count ? null : row.noCount;
  if (line) body.append(el('span', 'ap-tp-card-line', line));
  if (how.named) body.append(el('span', 'ap-tp-card-tool', TOOL_NAMES[tool]));
  card.append(body);
  card.addEventListener('click', () => calls.pick(tool, row.key));
  item.append(card);
  return item;
}

/** The last card: how a tool's next plan begins. It stands among the plans, because that is what it becomes, and also where there is none yet. */
function newCard(tool: PlanningTool, actions: HTMLElement, named: boolean, locale: InterfaceLanguage): HTMLElement {
  const item = el('li', 'ap-tp-cell'), box = testid(el('div', 'ap-tp-new'), 'tool-plans-new'), head = el('p', 'ap-tp-new-h'), plus = el('span', 'ap-tp-plus');
  plus.setAttribute('aria-hidden', 'true');
  box.setAttribute('role', 'group');
  box.setAttribute('aria-label', named ? colon(TOOL_NAMES[tool], psay('startNew', locale), locale) : psay('startNew', locale));
  head.append(plus, el('span', '', psay('startNew', locale)));
  box.append(head, actions);
  if (named) box.append(el('span', 'ap-tp-card-tool', TOOL_NAMES[tool]));
  item.append(box);
  return item;
}

/** Plans that are only a text, of every tool together. They are listed already, so nothing is read and their number is known. */
function textsBlock(texts: readonly PlanCard[], named: boolean, model: PlanListModel, calls: PlanListCalls, locale: InterfaceLanguage): HTMLElement | null {
  if (!texts.length) return null;
  const { box } = foldOf('tool-plans-texts', `${psay('notes', locale)} · ${texts.length}`, model.textsOpen, calls.foldTexts);
  box.append(smallCards(psay('notes', locale), texts, named, model, calls, locale));
  return box;
}
/** A quiet fold at the end of the list. */
function foldOf(id: string, label: string, open: boolean, toggled: (open: boolean) => void): { box: HTMLDetailsElement; summary: HTMLElement } {
  const box = testid(el('details', 'ap-fold ap-tp-fold'), id), summary = testid(el('summary', 'ap-pgroup-h'), `${id}-toggle`);
  box.open = open;
  summary.append(icon('chevron-down'), el('span', '', label));
  box.append(summary);
  box.addEventListener('toggle', () => { if (box.open !== open) toggled(box.open); });
  return { box, summary };
}
function smallCards(label: string, cards: readonly PlanCard[], named: boolean, model: PlanListModel, calls: PlanListCalls, locale: InterfaceLanguage): HTMLElement {
  const grid = el('ul', 'ap-tp-grid');
  grid.setAttribute('aria-label', label);
  grid.append(...cards.map(card => planCard(card, { small: true, place: false, named }, model, calls, locale)));
  return grid;
}

function foldBlock(sections: readonly ToolSection[], named: boolean, model: PlanListModel, calls: PlanListCalls, locale: InterfaceLanguage): HTMLElement | null {
  const folds = sections.flatMap(section => section.fold ? [{ tool: section.tool, fold: section.fold }] : []);
  if (!folds.length) return null;
  const cards = folds.flatMap(({ tool, fold }) => fold.rows.map(row => ({ tool, row }))), read = folds.every(({ fold }) => fold.read), busy = folds.some(({ fold }) => fold.busy);
  const label = psay('finished', locale), { box, summary } = foldOf('tool-plans-fold', read ? `${label} · ${cards.length}${folds.some(({ fold }) => fold.openEnded) ? '+' : ''}` : label, model.foldOpen, calls.fold);
  summary.append(...foldNews(cards.map(({ row }) => row.fresh), locale));
  box.append(...folds.flatMap(({ fold }) => fold.notes));
  if (cards.length) box.append(smallCards(label, cards, named, model, calls, locale));
  if (busy) box.append(loadingBlock(locale));
  else if (!cards.length && read) { const empty = folds.find(({ fold }) => fold.empty !== null)?.fold.empty; if (empty) box.append(el('p', 'ap-note', empty)); }
  for (const { fold } of folds) if (fold.more) box.append(fold.more);
  return box;
}

const scopeText = (choice: Pick<ScopeChoice, 'kind' | 'label'>, locale: InterfaceLanguage) => `${choice.label} · ${psay(choice.kind === 'project' ? 'scopeProject' : choice.kind === 'worktree' ? 'scopeWorktree' : 'scopeRepo', locale)}`;
/** The board's folder: the ones the host lists and OpenSpec's registered repositories, each named by its kind. */
function scopeChoice(scope: PlanListModel['scope'], calls: PlanListCalls, locale: InterfaceLanguage): HTMLElement {
  const holder = testid(el('div', 'ap-picker ap-tp-scope'), 'tool-plans-scope'), options = scope.options ?? [];
  const current = options.find(option => option.id === scope.value) ?? null, shown = current || scope.label ? scopeText(current ?? scope, locale) : '';
  mountSelect(holder, { label: psay('scopeLabel', locale), value: current?.id ?? null, placeholder: shown, options: options.map((option): SelectOption => ({ id: option.id, label: scopeText(option, locale) })), onChange: calls.scope });
  nameTrigger(holder, colon(psay('scopeLabel', locale), shown, locale), shown);
  return holder;
}

/**
 * `lead`: on the board, the switch back to agents' plans, first in the list's own line. `corner`: on the rail, a place outside the
 * list for its ⓘ and Refresh, since the switch stands on the frame's line there.
 */
export function toolPlanList(model: PlanListModel, calls: PlanListCalls, locale: InterfaceLanguage, slots: { lead?: HTMLElement | null; corner?: HTMLElement | null } = {}): HTMLElement {
  const { scope, placement, sections, cards, texts } = model, box = testid(el('section', 'ap-tp-list'), 'tool-plans-list'), rail = placement === 'rail';
  if (model.beside) box.dataset.beside = '';
  // One line: the switch, whose pressed half is what a heading would say again, the folder and the corner.
  const head = el('div', 'ap-tp-list-head');
  // One folder is nothing to choose. A folder that is gone is left by choosing another, or by the only one there is.
  const choice = scope.options && (scope.options.length > 1 || (scope.options.length === 1 && scope.options[0]!.id !== scope.value)) ? scopeChoice(scope, calls, locale) : null;
  if (!rail) {
    const heading = testid(el('h2', 'ap-sr', psay('entry', locale)), 'tool-plans-heading');
    heading.tabIndex = -1;
    head.append(heading, ...(slots.lead ? [slots.lead] : []));
    // In the narrow column the folder has a line of its own, and both stay while the cards scroll: the switch is the way back.
    if (model.beside) { const top = testid(el('div', 'ap-tp-list-top'), 'tool-plans-top'); top.append(head, ...(choice ? [choice] : [])); box.append(top); }
    else { head.append(...(choice ? [choice] : [])); box.append(head); }
  }
  if (scope.problem === 'waiting') { box.append(loadingBlock(locale)); return box; }
  if (scope.problem) { box.append(note('tool-plans-unavailable', psay(scope.problem === 'removed' ? 'folderGone' : 'notKnownFolder', locale))); return box; }

  // The oldest of the readings: nothing here is older than the ⓘ says.
  const read = sections.filter(section => section.at > 0), at = read.length ? Math.min(...read.map(section => section.at)) : 0;
  const finished = sections.flatMap(section => section.fold?.rows ?? []), several = new Set(sections.filter(section => section.rows.length || section.fold?.rows.length).map(section => section.tool)).size > 1;
  const unread = [...sections.flatMap(section => section.unread), ...model.unread];
  // Refresh stays painted while a list that could not be read is read again, so focus stays on it.
  if (at || !model.busy || model.asked) {
    const how = read.filter(section => section.how).map(section => colon(TOOL_NAMES[section.tool], section.how!, locale));
    const place = scope.label ? [psay(scope.kind === 'worktree' ? 'worktreeLine' : scope.kind === 'repository' ? 'repoLine' : 'projectLine', locale, { name: scope.label })] : [];
    (rail ? slots.corner ?? box : head).append(quietCorner({
      id: 'tool-plans-corner', info: { key: 'tool-plans-how', label: psay('aboutList', locale) }, at, busy: model.busy, unread, lines: [...place, ...how, ...sections.flatMap(section => section.facts ?? [])],
      refresh: { id: 'tool-plans-refresh', run: calls.refresh },
    }, locale));
  }
  box.append(...model.notes, ...sections.flatMap(section => section.notes));
  if (!cards.length && !model.pending) {
    // Without a card there is nothing for the ⓘ to speak about: what was not read is said here.
    const failed = sections.some(section => section.state === 'failed' || section.notes.length > 0) || model.notes.length > 0;
    const lines = [...new Set(unread.length ? unread : finished.length || texts.length ? [psay('noOpen', locale)] : sections.flatMap(section => section.empty ?? []))];
    if (lines.length) box.append(...lines.map(line => testid(el('p', 'ap-note', line), 'tool-plans-empty')));
    else if (!failed && !sections.some(section => section.state === 'reading' || section.more)) box.append(note('tool-plans-none', psay('none', locale)));
  }
  const starts = sections.flatMap(section => section.actions ? [newCard(section.tool, section.actions, several, locale)] : []);
  if (cards.length || starts.length) {
    const grid = testid(el('ul', 'ap-tp-grid'), 'tool-plans-cards');
    grid.setAttribute('aria-label', psay('entry', locale));
    grid.append(...cards.map((card, i) => planCard(card, { small: false, place: i < model.drawn, named: several }, model, calls, locale)), ...starts);
    box.append(grid);
  }
  for (const section of sections) if (section.more) box.append(section.more);
  if (model.pending || sections.some(section => section.state === 'reading')) box.append(loadingBlock(locale));
  for (const fold of [textsBlock(texts, several, model, calls, locale), foldBlock(sections, several, model, calls, locale)]) if (fold) box.append(fold);
  return box;
}

/** The chip among the card's words, where the picture whose edge it stands on is not shown. */
const CHIP_IN_LINE = '{position:static;max-width:none;height:auto;padding:0;border:0;border-radius:0;background:none;white-space:normal}';
export const PLAN_LIST_CSS = `
.ap-board.ap-tool-plans-board>.ap-plan-list.ap-tool-plans-column{display:flex;flex-direction:column;gap:12px;margin-inline:-6px;padding-inline:6px}
/* The column is as high as the plan beside it, at least the rest of the window and at most the window: however many cards it has, it never makes the page scroll. */
@media(min-width:820px){html:not([data-device-form-factor="phone"]) .ap[data-surface="page"]:has(>.ap-tool-plans-board){min-block-size:100dvh}html:not([data-device-form-factor="phone"]) .ap-tool-plans-board{flex:1 1 auto}
  html:not([data-device-form-factor="phone"]) .ap-tool-plans-board>.ap-tool-plans-column{height:0;min-height:min(100%,calc(100dvh - 24px))}}
.ap-board.ap-tool-plans-board.ap-tool-plans-whole{grid-template-columns:minmax(0,1fr)}
/* Without a plan the cards stand on the board itself, so the switch is where the plan list has it. */
.ap-board.ap-tool-plans-whole>.ap-detail:has(>[data-testid="tool-plans-listing"]){padding:0;border:0;background:none;box-shadow:none}
/* The rail's plans stand on the rail itself: a frame around cards would only take their width. */
.ap-surface-panel[data-tool-plans]{position:relative;display:block;padding:0;border:0;border-radius:0;background:none;box-shadow:none}
.ap-rail-chooser[data-switch]{justify-content:flex-start}
.ap-rail-chooser[data-switch]>.ap-reading-switch{order:0;margin-inline-start:0}
.ap-rail-chooser[data-switch]>:last-child{margin-inline-start:auto}
.ap-tp-list{display:flex;flex-direction:column;gap:14px;min-width:0}
.ap-tp-list>p{margin:0}
.ap-tp-list-head{display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px;min-width:0}
.ap-tp-list-head>.ap-reading-switch{order:0;margin-inline-start:0}
.ap-tool-plans>.ap-reading-switch{order:0;align-self:flex-start;margin-inline-start:0}
.ap-tool-plans ul.ap-tp-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(270px,100%),1fr));gap:16px;margin:0;padding:0;list-style:none}
.ap-tp-cell{display:flex;min-width:0}
/* A card without a picture is as high as its words, also beside one with a picture. */
.ap-tp-cell:not(:has(.ap-tp-thumb)){align-items:flex-start}
.ap-tool-plans button.ap-tp-card{position:relative;display:flex;flex-direction:column;box-sizing:border-box;width:100%;min-width:0;margin:0;padding:0;border:1px solid var(--oc-border);border-radius:12px;background:var(--oc-elevated,var(--oc-bg));color:var(--oc-fg);font:inherit;text-align:start;cursor:pointer;overflow:hidden}
.ap-tool-plans button.ap-tp-card:hover{border-color:color-mix(in srgb,var(--oc-fg) 38%,var(--oc-bg))}
.ap-tool-plans button.ap-tp-card:focus-visible{outline:2px solid var(--oc-focus);outline-offset:2px}
.ap-tool-plans button.ap-tp-card[aria-current="true"]{border-color:var(--oc-primary);box-shadow:0 0 0 1px var(--oc-primary)}
.ap-tp-thumb{display:grid;place-items:center;flex:none;height:148px;border-bottom:1px solid var(--oc-border);background:radial-gradient(color-mix(in srgb,var(--oc-fg) 9%,transparent) 1px,transparent 1px) 0 0/22px 22px,color-mix(in srgb,var(--oc-fg) 3%,var(--oc-bg));overflow:hidden}
.ap-tp-thumb>svg{display:block;width:100%;height:100%}
/* The chip on the drawing's edge covers none of it. */
.ap-tp-card:has(.ap-tp-person[data-edge]) .ap-tp-thumb{box-sizing:border-box;padding-bottom:10px}
.ap-tp-card-body{display:flex;flex-direction:column;gap:9px;flex:1;min-width:0;padding:14px}
.ap-tp-card-top{display:flex;align-items:baseline;gap:10px;min-width:0}
.ap-tp-card-title{flex:1 1 auto;min-width:0;font-size:14px;font-weight:600;line-height:1.35;overflow-wrap:anywhere;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden}
.ap-tp-count{flex:none;font-size:12.5px;font-weight:600;font-variant-numeric:tabular-nums}
.ap-tp-more{flex:none;margin-inline-end:-4px;font-size:12.5px;font-weight:600;font-variant-numeric:tabular-nums;color:var(--oc-success-text,var(--oc-success))}
.ap-tp-person{display:flex;align-items:center;gap:6px;font-size:12px;font-weight:600;color:var(--oc-warning-text,var(--oc-warning))}
.ap-tp-person>.ap-mark{width:15px;height:15px}
.ap-tp-person[data-edge]{position:absolute;top:138px;inset-inline-end:12px;max-width:calc(100% - 24px);box-sizing:border-box;height:22px;padding:0 9px 0 5px;border:1px solid var(--oc-warning);border-radius:11px;background:var(--oc-elevated,var(--oc-bg));white-space:nowrap}
.ap-tp-card-line{font-size:12px;line-height:1.4;color:var(--oc-muted);overflow-wrap:anywhere}
.ap-tp-card-tool{margin-top:auto;font-size:11.5px;color:var(--oc-muted)}
.ap-tp-list-top{position:sticky;top:0;z-index:3;display:flex;flex-direction:column;gap:8px;margin-inline:-6px;padding:0 6px 8px;background:var(--oc-bg)}
.ap-tp-list[data-beside] ul.ap-tp-grid{grid-template-columns:minmax(0,1fr);gap:10px}
.ap-tp-list[data-beside] .ap-tp-thumb{height:92px}
.ap-tp-list[data-beside] .ap-tp-thumb[data-further]{display:none}
.ap-tp-list[data-beside] .ap-tp-person[data-edge]{top:77px}
.ap-tp-list[data-beside] .ap-tp-thumb[data-further]+.ap-tp-card-body>.ap-tp-person${CHIP_IN_LINE}
.ap-tp-list[data-beside] .ap-tp-card-body{gap:7px;padding:11px 12px}
.ap-tp-new{display:flex;flex-direction:column;gap:12px;box-sizing:border-box;width:100%;min-width:0;padding:14px;border:1px dashed color-mix(in srgb,var(--oc-fg) 26%,var(--oc-bg));border-radius:12px}
.ap-tp-new-h{display:flex;align-items:center;gap:9px;margin:0;font-size:13px;font-weight:600;color:var(--oc-muted)}
.ap-tp-plus{flex:none;box-sizing:border-box;width:22px;height:22px;border-radius:50%;border:1px solid var(--oc-border);background:linear-gradient(currentColor,currentColor) center/10px 1.5px no-repeat,linear-gradient(currentColor,currentColor) center/1.5px 10px no-repeat}
.ap-tp-list[data-beside] .ap-tp-new{gap:10px;padding:11px 12px}
.ap-tp-fold>:not(summary){margin-top:10px}
.ap-tool-plans button.ap-tp-card[data-small]:not([aria-current="true"]){background:none}
.ap-tp-card[data-small]:not(:hover,[aria-current="true"]) :is(.ap-blocks,.ap-tp-thumb>svg){opacity:.6}
.ap-tp-card[data-small]:not([aria-current="true"]) :is(.ap-tp-card-title,.ap-tp-count){color:var(--oc-muted);font-weight:500}
.ap-tp-card[data-small] .ap-tp-card-body{gap:7px;padding:11px 12px}
.ap-tp-card[data-small] .ap-tp-card-title{font-size:13px}
.ap-tp-card[data-small] .ap-tp-thumb{height:64px}
.ap-tp-scope{max-width:100%}
.ap-tp-scope .oc-sdk-select{width:auto;max-width:100%}
.ap-tp-scope .oc-sdk-trigger{max-width:100%}
.ap-tp-scope .oc-sdk-trigger-value{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
@media(max-width:560px){.ap-tp-thumb{height:112px}.ap-tp-thumb[data-further]{display:none}.ap-tp-person[data-edge]{top:102px}.ap-tp-thumb[data-further]+.ap-tp-card-body>.ap-tp-person[data-edge]${CHIP_IN_LINE}}
@media(forced-colors:active){.ap-tp-card[data-small] .ap-blocks{opacity:1}.ap-tool-plans button.ap-tp-card[aria-current="true"]{outline:2px solid Highlight;outline-offset:1px}.ap-tp-thumb{background:Canvas}.ap-tp-new{border-color:CanvasText}.ap-tp-plus{forced-color-adjust:none;color:CanvasText;border-color:CanvasText}}
`;
