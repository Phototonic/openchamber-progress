// The one list of a project's plans: a section for each planning tool the folder uses, by name, and the same row for every plan.
// Each tool's reader hands over its section as data (`ToolSection`); this view alone decides how a list looks.
import { mountSelect, type SelectOption } from '@openchamber/sdk/ui';
import { button, el, testid } from './components.ts';
import type { InterfaceLanguage } from './i18n.ts';
import { loadingBlock } from './notices.ts';
import { icon } from './primitives.ts';
import { TOOL_NAMES, type PlanningTool } from './planning-tools.ts';
import { colon, listOf, psay, sentences } from './project-plans-copy.ts';
import { linkButton, nameTrigger, note, readingLine } from './project-plans-parts.ts';
import type { Placement, ScopeProblem } from './project-plans-scope.ts';
import { info } from './reading-ui.ts';

export interface PlanRow {
  /** Unique among the tool's plans; what the reader opens. */
  key: string;
  title: string;
  /** The whole title when the shown one is shortened. */
  full?: string;
  /** One short word where the tool has one for this plan. */
  word: string | null;
  /** Done and all, or null when that is not known or there is nothing to count. */
  count: { done: number; total: number } | null;
  /** Said instead of a count, to assistive technology only. */
  noCount?: string;
}
/** Finished or archived plans, folded at the end of a section. */
export interface PlanFold {
  label: string;
  /** Read already: opening it reads nothing. */
  read: boolean;
  busy: boolean;
  rows: readonly PlanRow[];
  /** There are more than `rows`. */
  openEnded?: boolean;
  /** What stands above the rows: why some are missing. */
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
  /** How it was read, behind the reading line's ⓘ. */
  how: string | null;
  /** Said above the rows: what failed, was not read or changed. */
  notes: readonly HTMLElement[];
  rows: readonly PlanRow[];
  openEnded?: boolean;
  /** Said when there are no rows. */
  empty: string | null;
  more?: HTMLElement | null;
  /** The tool's own helpers for a new plan. */
  actions?: HTMLElement | null;
  /** Said after everything else: plans or issues that have no row. */
  after?: readonly HTMLElement[];
  fold: PlanFold | null;
}

export interface ScopeChoice { id: string; label: string; kind: 'project' | 'worktree' | 'repository' }
export interface PlanListModel {
  placement: Placement;
  scope: { problem: ScopeProblem; label: string; kind: ScopeChoice['kind']; value: string | null; /** Null on the rail, where the folder is the session's. */ options: readonly ScopeChoice[] | null };
  sections: readonly ToolSection[];
  /** Tools that are still being read and may turn out not to be used here. */
  pending: boolean;
  busy: boolean;
  /** The reader pressed Refresh, and it is not over. */
  asked: boolean;
  /** Said for no tool in particular. */
  notes: readonly HTMLElement[];
  /** The plan open beside the list. */
  open: { tool: PlanningTool; key: string } | null;
  folds: ReadonlyMap<PlanningTool, boolean>;
}
export interface PlanListCalls {
  back(): void; refresh(): void; scope(id: string): void;
  pick(tool: PlanningTool, key: string): void;
  fold(tool: PlanningTool, open: boolean): void;
}

export const rowKey = (tool: PlanningTool, key: string): string => `${tool}:${key}`;
/** What a row says besides its title. */
export function rowWords(row: PlanRow, locale: InterfaceLanguage): string[] {
  return [row.count ? psay('counted', locale, { d: row.count.done, t: row.count.total }) : row.noCount ?? '', row.word ?? ''].filter(Boolean);
}
function planRow(tool: PlanningTool, row: PlanRow, model: PlanListModel, calls: PlanListCalls, locale: InterfaceLanguage): HTMLElement {
  const item = el('li', 'ap-trow-li'), line = testid(el('button', 'ap-tp-row'), 'tool-plans-row'), title = el('span', 'ap-trow-title', row.title), end = el('span', 'ap-tp-end');
  line.type = 'button';
  line.dataset.focusKey = rowKey(tool, row.key);
  line.dataset.tool = tool;
  if (model.open?.tool === tool && model.open.key === row.key) line.setAttribute('aria-current', 'true');
  if (row.full && row.full !== row.title) title.title = row.full;
  line.setAttribute('aria-label', sentences([row.full ?? row.title, listOf(rowWords(row, locale), locale)], locale));
  if (row.word) end.append(el('span', 'ap-tp-word', row.word));
  if (row.count) end.append(el('span', 'ap-tp-count', `${row.count.done}/${row.count.total}`));
  line.append(title);
  if (end.childElementCount) line.append(end);
  line.addEventListener('click', () => calls.pick(tool, row.key));
  item.append(line);
  return item;
}
function rowList(tool: PlanningTool, rows: readonly PlanRow[], label: string, model: PlanListModel, calls: PlanListCalls, locale: InterfaceLanguage): HTMLElement {
  const list = el('ul', 'ap-pgroup-rows');
  list.setAttribute('aria-label', label);
  list.append(...rows.map(row => planRow(tool, row, model, calls, locale)));
  return list;
}
const counted = (label: string, rows: number, more: boolean | undefined) => `${label} · ${rows}${more ? '+' : ''}`;

function foldBlock(section: ToolSection, model: PlanListModel, calls: PlanListCalls, locale: InterfaceLanguage): HTMLElement {
  const { tool } = section, fold = section.fold!, open = model.folds.get(tool) === true;
  const box = testid(el('details', 'ap-fold ap-tp-fold'), `tool-plans-fold-${tool}`), summary = testid(el('summary', 'ap-pgroup-h'), `tool-plans-fold-toggle-${tool}`);
  box.open = open;
  summary.append(icon('chevron-down'), el('span', '', fold.read && (fold.rows.length || !fold.busy) ? counted(fold.label, fold.rows.length, fold.openEnded) : fold.label));
  // Beside several tools the visible label alone does not say whose plans these are.
  summary.setAttribute('aria-label', listOf([TOOL_NAMES[tool], summary.textContent ?? ''], locale));
  box.append(summary, ...fold.notes);
  if (fold.rows.length) box.append(rowList(tool, fold.rows, listOf([TOOL_NAMES[tool], fold.label], locale), model, calls, locale));
  else if (fold.busy) box.append(loadingBlock(locale));
  else if (fold.read && fold.empty) box.append(el('p', 'ap-note', fold.empty));
  if (fold.more) box.append(fold.more);
  box.addEventListener('toggle', () => { if (box.open !== (model.folds.get(tool) === true)) calls.fold(tool, box.open); });
  return box;
}

function sectionBlock(section: ToolSection, alone: boolean, model: PlanListModel, calls: PlanListCalls, locale: InterfaceLanguage): HTMLElement {
  const { tool, rows } = section, name = TOOL_NAMES[tool];
  const box = testid(el('section', `ap-tp-section${alone ? '' : ' ap-pgroup ap-pgroup-box'}`), `tool-plans-${tool}`);
  box.setAttribute('aria-label', name);
  if (!alone) box.append(el('h3', 'ap-pgroup-h', rows.length ? counted(name, rows.length, section.openEnded) : name));
  box.append(...section.notes);
  if (section.state === 'reading') { box.append(loadingBlock(locale)); return box; }
  if (rows.length) box.append(rowList(tool, rows, name, model, calls, locale));
  else if (section.empty) box.append(testid(el('p', 'ap-note', section.empty), `tool-plans-empty-${tool}`));
  if (section.more) box.append(section.more);
  if (section.actions) box.append(section.actions);
  if (section.fold) box.append(foldBlock(section, model, calls, locale));
  box.append(...section.after ?? []);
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

export function toolPlanList(model: PlanListModel, calls: PlanListCalls, locale: InterfaceLanguage): HTMLElement {
  const { scope, placement, sections } = model, box = testid(el('section', 'ap-tp-list'), 'tool-plans-list');
  // On the rail the temporary panel paints the return and the heading, and the folder is the session's.
  if (placement !== 'rail') {
    button(box, 'tool-plans-back', psay('backToPlans', locale), calls.back, 'ghost');
    const heading = testid(el('h2', 'ap-h ap-tp-heading', psay('entry', locale)), 'tool-plans-heading');
    heading.tabIndex = -1;
    box.append(heading, scopeChoice(scope, calls, locale));
  } else if (scope.label) box.append(testid(el('p', 'ap-note', psay(scope.kind === 'worktree' ? 'worktreeLine' : scope.kind === 'repository' ? 'repoLine' : 'projectLine', locale, { name: scope.label })), 'tool-plans-scope-line'));
  if (scope.problem) { box.append(note('tool-plans-unavailable', psay(scope.problem === 'removed' ? 'folderGone' : 'notKnownFolder', locale))); return box; }

  // The oldest of the readings: nothing here is older than the line says.
  const read = sections.filter(section => section.at > 0), at = read.length ? Math.min(...read.map(section => section.at)) : 0;
  const alone = sections.length === 1 && !model.pending;
  // Refresh stays painted while a list that could not be read is read again, so focus stays on it.
  if (at || !model.busy || model.asked) {
    const how = read.filter(section => section.how).map(section => colon(TOOL_NAMES[section.tool], section.how!, locale));
    const line = readingLine({ id: 'tool-plans-reading', before: alone ? [testid(el('span', '', TOOL_NAMES[sections[0]!.tool]), 'tool-plans-only')] : [], at, busy: model.busy, refresh: { id: 'tool-plans-refresh', run: calls.refresh } }, locale);
    if (how.length) line.append(info('tool-plans-how', psay('how', locale), how));
    box.append(line);
  }
  box.append(...model.notes);
  if (sections.length) {
    const list = el('div', 'ap-tp-sections');
    list.append(...sections.map(section => sectionBlock(section, alone, model, calls, locale)));
    box.append(list);
  }
  if (model.pending) box.append(loadingBlock(locale));
  else if (!sections.length && !model.notes.length) box.append(note('tool-plans-none', psay('none', locale)));
  return box;
}

/** The chooser of every listed plan, in the list's order; null while there is nothing else to choose. */
export function planChooser(open: { tool: PlanningTool; row: PlanRow }, sections: readonly ToolSection[], pick: (tool: PlanningTool, key: string) => void, locale: InterfaceLanguage): HTMLElement | null {
  const rows = sections.flatMap(section => [...section.rows, ...section.fold?.rows ?? []].map(row => ({ tool: section.tool, row }))), current = rowKey(open.tool, open.row.key);
  // A plan opened from elsewhere may not be on the page that was read.
  if (!rows.some(({ tool, row }) => rowKey(tool, row.key) === current)) rows.unshift(open);
  if (rows.length < 2) return null;
  const several = new Set(rows.map(({ tool }) => tool)).size > 1, holder = testid(el('div', 'ap-picker ap-title-picker ap-plan-picker'), 'tool-plans-chooser');
  mountSelect(holder, {
    label: '', value: current,
    options: rows.map(({ tool, row }): SelectOption => ({ id: rowKey(tool, row.key), label: row.title, hint: listOf([several ? TOOL_NAMES[tool] : '', row.word ?? (row.count ? `${row.count.done}/${row.count.total}` : '')].filter(Boolean), locale) })),
    onChange: id => { const next = rows.find(({ tool, row }) => rowKey(tool, row.key) === id); if (next && id !== current) pick(next.tool, next.row.key); },
  });
  const name = open.row.full ?? open.row.title;
  nameTrigger(holder, psay('chooserName', locale, { name: listOf([name, TOOL_NAMES[open.tool]], locale) }), name);
  return holder;
}
export const allPlans = (run: () => void, locale: InterfaceLanguage): HTMLElement => linkButton('tool-plans-all', psay('allPlans', locale), run);

export const PLAN_LIST_CSS = `
.ap-board.ap-tool-plans-board>.ap-plan-list.ap-tool-plans-column{display:flex;flex-direction:column;gap:12px;margin-inline:-6px;padding-inline:6px}
.ap-board.ap-tool-plans-board .ap-tp-none-open{min-height:8rem}
.ap-surface-panel[data-tool-plans] .ap-tool-plans{margin-top:4px}
.ap-tp-list{display:flex;flex-direction:column;gap:10px;min-width:0}
.ap-tp-list>p,.ap-tp-section>p{margin:0}
.ap-tp-list>.ap-tp-heading{margin:0;font-size:15px;text-transform:none;letter-spacing:0;color:var(--oc-fg)}
.ap-tp-sections{display:flex;flex-direction:column;gap:14px;min-width:0}
.ap-tp-section{display:flex;flex-direction:column;gap:4px;min-width:0}
.ap-tp-end{flex:0 1 auto;margin-inline-start:auto;display:inline-flex;align-items:baseline;justify-content:flex-end;gap:10px;min-width:0;font-size:11.5px;color:var(--oc-muted)}
.ap-tp-word{min-width:0;overflow-wrap:anywhere;text-align:end}
.ap-tp-count{flex:none;min-width:2.4em;text-align:end;font-variant-numeric:tabular-nums}
.ap-tool-plans button.ap-tp-row[aria-current="true"]{background:var(--oc-selection,var(--oc-hover));color:var(--oc-selection-fg,inherit)}
.ap-tool-plans button.ap-tp-row[aria-current="true"] .ap-tp-end{color:inherit;opacity:.75}
.ap-tp-scope{max-width:100%}
.ap-tp-scope .oc-sdk-select{width:auto;max-width:100%}
.ap-tp-scope .oc-sdk-trigger{max-width:100%}
.ap-tp-scope .oc-sdk-trigger-value{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
@media(forced-colors:active){.ap-tool-plans button.ap-tp-row[aria-current="true"]{outline:2px solid Highlight;outline-offset:-2px}}
`;
