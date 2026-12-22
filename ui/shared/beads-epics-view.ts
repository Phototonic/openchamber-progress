// The list of epics, the header of an open one, and the line that says what was read and when. Focus stays on Refresh: it
// is painted the same way before, during and after a read.
import { mountSelect, type SelectOption } from '@openchamber/sdk/ui';
import type { BeadsRoot, BeadsRootsReply, BeadsStore } from '../../shared/beads.ts';
import { builtInStatus, nodeName, type BeadsTree } from './beads.ts';
import { ageText, bsay, colon, failureText, listOf, looseText, problemsOf, sentences, stateSentence, stateWord, unknownText, waitRest } from './beads-copy.ts';
import type { BeadsSlot, EpicSlot, Held } from './beads-shell.ts';
import { button, el, markLineStarts, PHONE_LAYOUT_HOOKS, testid } from './components.ts';
import { absoluteTime } from './format.ts';
import type { InterfaceLanguage } from './i18n.ts';
import { loadingBlock } from './notices.ts';
import { icon } from './primitives.ts';
import { info } from './reading-ui.ts';

// One quiet timer keeps painted times current while any is on the page and stops when none is.
let ticker: ReturnType<typeof setInterval> | null = null;
function tick(): void {
  const times = document.querySelectorAll<HTMLTimeElement>('time[data-beads-at]');
  if (!times.length) { if (ticker !== null) clearInterval(ticker); ticker = null; }
  for (const time of times) {
    const text = ageText(Number(time.dataset.beadsAt), time.dataset.locale as InterfaceLanguage);
    if (time.textContent !== text) time.textContent = text;
  }
}
function readingTime(at: number, locale: InterfaceLanguage): HTMLElement {
  const time = el('time', '', ageText(at, locale)), iso = new Date(at).toISOString();
  time.dateTime = iso;
  time.title = absoluteTime(iso, locale);
  time.dataset.beadsAt = String(at);
  time.dataset.locale = locale;
  ticker ??= setInterval(tick, 30_000);
  return time;
}

/** When it was read, and Refresh. The list also says who read it and from where; it holds for the epic too. */
function readingLine(where: 'epics' | 'epic', read: Held<{ store: BeadsStore }>, busy: boolean, shownAt: number, locale: InterfaceLanguage, refresh: () => void): HTMLElement {
  const line = testid(el('div', 'ap-meta ap-bd-reading'), `beads-${where}-reading`);
  const store = read.reply?.store;
  if (where === 'epics' && store?.state === 'ready') {
    line.append(el('span', '', bsay('readBy', locale, { v: store.version })));
    if (store.location !== 'project') line.append(testid(el('span', '', bsay(store.location === 'main-checkout' ? 'fromMain' : 'fromListed', locale)), 'beads-location'));
  }
  if (shownAt) line.append(readingTime(shownAt, locale));
  const again = testid(el('button', 'ap-link', bsay('refresh', locale)), `beads-${where}-refresh`);
  again.type = 'button';
  if (busy) again.setAttribute('aria-busy', 'true');
  again.addEventListener('click', refresh);
  line.append(again);
  if (where === 'epics') markLineStarts(line);
  return line;
}

const note = (id: string, text: string, className = 'ap-note'): HTMLElement => { const line = testid(el('p', className, text), id); line.setAttribute('role', 'status'); return line; };
/** Why nothing, or not everything, is shown. The exact cause of a grouped sentence is behind its ⓘ. */
function problems(key: string, read: Held<{ store: BeadsStore; completeness: BeadsRootsReply['completeness'] }>, locale: InterfaceLanguage): HTMLElement[] {
  if (read.failed) return [note('beads-problem', failureText(read.failed, locale))];
  if (!read.reply) return [];
  if (read.reply.store.state === 'none') return [note('beads-none', bsay('none', locale))];
  return problemsOf(read.reply.completeness.reasons, read.reply.store, locale).map((problem, at) => {
    const line = note('beads-problem', problem.text, 'ap-note ap-bd-problem');
    if (problem.detail) line.append(' ', info(`beads-why|${key}|${at}`, colon(bsay('why', locale), problem.text, locale), problem.detail));
    return line;
  });
}

// ---------------------------------------------------------------------------------------------
// The list
// ---------------------------------------------------------------------------------------------

/** What can be picked up first, then how far it is. */
function counts(ready: number | null, done: number, total: number, locale: InterfaceLanguage): string[] {
  if (!total) return [bsay('noChildren', locale)];
  return [...(ready ? [bsay('countReady', locale, { n: ready })] : []), bsay('countDone', locale, { d: done, t: total })];
}
function countsBox(parts: readonly string[], className: string): HTMLElement {
  const box = el('span', `ap-meta ap-bd-counts ${className}`);
  for (const part of parts) box.append(el('span', '', part));
  markLineStarts(box);
  return box;
}
const titleOf = (root: BeadsRoot) => nodeName({ id: root.issue.id, issue: root.issue });

function rows(roots: readonly BeadsRoot[], slot: BeadsSlot, label: string): HTMLElement {
  const list = el('ul', 'ap-pgroup-rows');
  list.setAttribute('aria-label', label);
  for (const root of roots) {
    const name = titleOf(root), parts = counts(root.ready, root.closed, root.descendants, slot.locale);
    const item = el('li', 'ap-trow-li'), row = testid(el('button', 'ap-bd-row'), 'beads-epic-row');
    row.type = 'button';
    row.dataset.focusKey = root.issue.id;
    if (slot.epic?.id === root.issue.id) row.setAttribute('aria-current', 'true');
    row.setAttribute('aria-label', sentences([name, listOf(parts, slot.locale)], slot.locale));
    row.append(el('span', 'ap-trow-title', name), countsBox(parts, 'ap-trow-end'));
    row.addEventListener('click', () => slot.calls.choose(root.issue.id, name));
    item.append(row); list.append(item);
  }
  return list;
}

/** Finished epics were read and folded again by the reader; the next reading starts afresh. */
let finishedFolded = false;
function finishedGroup(slot: BeadsSlot): HTMLElement {
  const { locale, finished } = slot, roots = finished?.reply?.roots ?? null, label = bsay('finishedEpics', locale);
  const fold = testid(el('details', 'ap-fold ap-bd-fold'), 'beads-finished');
  if (!finished) finishedFolded = false;
  fold.open = !!finished && !finishedFolded;
  const summary = testid(el('summary', 'ap-pgroup-h'), 'beads-finished-toggle');
  summary.append(icon('chevron-down'), el('span', '', roots ? `${label} · ${roots.length}` : label));
  fold.append(summary);
  fold.addEventListener('toggle', () => {
    if (!finished) { if (fold.open) slot.calls.openFinished(); }
    else finishedFolded = !fold.open;
  });
  if (finished) {
    fold.append(...problems('finished', finished, locale));
    if (roots?.length) fold.append(rows(roots, slot, label));
    else if (roots && !finished.failed && finished.reply!.completeness.complete) fold.append(el('p', 'ap-note', bsay('noFinished', locale)));
    else if (finished.busy) fold.append(loadingBlock(locale));
  }
  return fold;
}

/** The board's folder: the ones the host lists, each named by its kind. */
function scopeChoice(slot: BeadsSlot): HTMLElement {
  const { scope, locale } = slot, holder = testid(el('div', 'ap-picker ap-bd-scope'), 'beads-scope');
  const text = (kind: 'project' | 'worktree', name: string) => `${name} · ${bsay(kind === 'project' ? 'scopeProject' : 'scopeWorktree', locale)}`;
  const options = (scope.options ?? []).map((entry): SelectOption => ({ id: entry.directory, label: text(entry.kind, entry.name) }));
  const shown = options.find(option => option.id === scope.directory)?.label ?? scope.label;
  mountSelect(holder, { label: bsay('scopeLabel', locale), value: options.some(option => option.id === scope.directory) ? scope.directory : null, placeholder: shown, options, onChange: scope.choose });
  nameTrigger(holder, colon(bsay('scopeLabel', locale), shown, locale), shown);
  return holder;
}
function nameTrigger(holder: HTMLElement, name: string, title: string): void {
  const trigger = holder.querySelector<HTMLButtonElement>('.oc-sdk-trigger');
  if (!trigger) return;
  trigger.removeAttribute('aria-labelledby');
  trigger.setAttribute('aria-label', name);
  trigger.title = title;
}

function renderEpics(slot: BeadsSlot): HTMLElement {
  const { locale, scope, epics, placement } = slot;
  const box = testid(el('section', 'ap-bd-epics'), 'beads-epics-list');
  // On the rail the temporary panel paints the return and the heading, and the folder is the session's.
  if (placement !== 'rail') {
    button(box, 'beads-back', bsay('backToPlans', locale), slot.calls.back, 'ghost');
    const heading = testid(el('h2', 'ap-h ap-bd-heading', bsay('entry', locale)), 'beads-heading');
    heading.tabIndex = -1;
    box.append(heading, scopeChoice(slot));
  } else if (scope.label) box.append(el('p', 'ap-note', bsay(scope.worktree ? 'worktreeLine' : 'projectLine', locale, { name: scope.label })));
  if (scope.unavailable) { box.append(note('beads-unavailable', bsay(scope.unavailable === 'removed' ? 'worktreeGone' : 'notKnownWorktree', locale))); return box; }

  const reply = epics.reply;
  if (slot.replaced) box.append(note('beads-replaced', bsay('replaced', locale)));
  if (!reply && epics.busy && !epics.failed) { box.append(loadingBlock(locale)); return box; }
  box.append(readingLine('epics', epics, epics.busy || (placement === 'board' && !!slot.epic?.read.busy), epics.at, locale, slot.calls.refreshList), ...problems('epics', epics, locale));
  if (reply?.store.state !== 'ready' || reply.loose === null) return box;
  if (reply.roots.length) {
    const group = el('section', 'ap-pgroup ap-pgroup-box');
    group.append(el('h3', 'ap-pgroup-h', `${bsay('epics', locale)} · ${reply.roots.length}`), rows(reply.roots, slot, bsay('epics', locale)));
    box.append(group);
  } else box.append(note('beads-empty', bsay('noOpen', locale)));
  box.append(finishedGroup(slot));
  // A project of single tasks is never shown as empty.
  if (reply.loose > 0) box.append(testid(el('p', 'ap-note', looseText(reply.loose, locale)), 'beads-loose'));
  return box;
}

// ---------------------------------------------------------------------------------------------
// An open epic
// ---------------------------------------------------------------------------------------------

const CHIP = { ready: 'idle', 'in-progress': 'in-progress', closed: 'done', waiting: 'idle', held: 'idle', 'not-offered': 'idle', unknown: 'idle' } as const;
/** The epic's own state, only when it says more than its counts: that it can be worked on goes without saying. */
function epicState(tree: BeadsTree, locale: InterfaceLanguage): HTMLElement | null {
  const { root } = tree, state = root.readiness!.state;
  if (state === 'ready' && builtInStatus(root.issue!) !== null) return null;
  const chip = testid(el('span', 'ap-plan-status', stateWord(root, tree, locale)), 'beads-epic-state');
  chip.dataset.status = CHIP[state];
  if (state === 'waiting') chip.title = stateSentence(root, tree, locale);
  return chip;
}

function chooser(slot: EpicSlot): HTMLElement | null {
  const { locale, epic } = slot;
  const roots = [...(slot.epics.reply?.roots ?? []), ...(slot.finished?.reply?.roots ?? [])];
  if (!roots.some(root => root.issue.id === epic.id)) return null;
  const holder = testid(el('div', 'ap-picker ap-title-picker ap-plan-picker'), 'beads-chooser');
  mountSelect(holder, {
    label: '', value: epic.id,
    options: roots.map((root): SelectOption => ({ id: root.issue.id, label: root.issue.id === epic.id ? epic.name : titleOf(root), hint: counts(root.ready, root.closed, root.descendants, locale)[0]! })),
    onChange: id => { const root = roots.find(at => at.issue.id === id); if (root) slot.calls.choose(id, titleOf(root)); },
  });
  nameTrigger(holder, bsay('chooserName', locale, { name: epic.name }), epic.name);
  return holder;
}

function renderHeader(slot: EpicSlot): HTMLElement {
  const { locale, epic, placement } = slot, { tree } = epic;
  const head = testid(el('header', 'ap-plan-head ap-bd-head'), 'beads-epic-header');
  if (placement === 'board-narrow') button(head, 'beads-back', bsay('backToPlans', locale), slot.calls.back, 'ghost');
  const top = el('div', 'ap-plan-top'), lead = el('div', 'ap-plan-lead');
  const title = testid(el(placement === 'rail' ? 'h3' : 'h2', 'ap-plan-title', epic.name), 'beads-epic-name');
  title.tabIndex = -1;
  title.title = epic.name;
  lead.append(title);
  // Beside the list the title is enough; elsewhere it is the chooser, and the heading stays for assistive technology.
  const picker = placement === 'board' ? null : chooser(slot);
  if (picker) { title.classList.add('ap-sr'); lead.append(picker); }
  top.append(lead);
  if (tree) {
    const inside = [...tree.byId.values()].filter(node => !node.outside && node !== tree.root), ready = inside.filter(node => node.readiness!.state === 'ready').length;
    // By bd's own status, as the list counts them: an incomplete reading leaves states unknown, not that an issue is closed.
    const closed = inside.filter(node => builtInStatus(node.issue!) === 'closed').length;
    const line = el('div', 'ap-plan-status-line'), chip = epicState(tree, locale);
    if (chip) line.append(chip);
    line.append(testid(countsBox(counts(ready, closed, inside.length, locale), ''), 'beads-epic-counts'));
    top.append(line);
  }
  head.append(top);
  const rest = tree && (waitRest(tree.root, locale) ?? unknownText(tree.root, tree, locale));
  if (rest) head.append(testid(el('p', 'ap-note', rest), 'beads-epic-rest'));
  if (placement !== 'board') {
    const line = readingLine('epic', epic.read, epic.read.busy, epic.treeAt, locale, slot.calls.refresh);
    const all = testid(el('button', 'ap-link', bsay('allEpics', locale)), 'beads-all-epics');
    all.type = 'button';
    all.addEventListener('click', slot.calls.epics);
    line.append(all);
    markLineStarts(line);
    head.append(line);
  } else if (tree && Math.abs(slot.epics.at - epic.treeAt) >= 60_000) {
    // Refresh beside the list reads both. Only an epic that is older or newer than the list says its own age.
    const line = testid(el('div', 'ap-meta ap-bd-reading'), 'beads-epic-reading');
    line.append(readingTime(epic.treeAt, locale));
    head.append(line);
  }
  // What the list beside it says already is not said twice.
  const said = new Set(placement === 'board' ? problems('epics', slot.epics, locale).map(line => line.textContent) : []);
  head.append(...problems(epic.key, epic.read, locale).filter(line => !said.has(line.textContent)));
  if (epic.gone) head.append(note('beads-epic-gone', bsay('rootGone', locale)));
  if (epic.lost) head.append(note('beads-selection-gone', bsay('selectedGone', locale)));
  if (!tree && epic.read.busy && !epic.gone) head.append(loadingBlock(locale));
  return head;
}

function renderEmpty(locale: InterfaceLanguage): HTMLElement { return note('beads-choose', bsay('choose', locale), ''); }

const coarse = (prefix: string) => `${prefix} .ap-beads button.ap-bd-row{min-height:44px}`;
export const EPICS_VIEW_CSS = `
.ap-bd-epics{display:flex;flex-direction:column;gap:10px;min-width:0}
.ap-bd-head{gap:6px}
.ap-bd-epics>p,.ap-bd-head>p{margin:0}
.ap-bd-epics>.ap-bd-heading{margin:0;font-size:15px;text-transform:none;letter-spacing:0;color:var(--oc-fg)}
.ap-beads h3.ap-pgroup-h{margin:0}
.ap-beads ul.ap-pgroup-rows{margin:0;padding:0;list-style:none}
.ap-beads .ap-pgroup+.ap-pgroup{margin-top:0}
.ap-beads .ap-note{overflow-wrap:anywhere}
.ap-beads button.ap-bd-row{display:flex;flex-wrap:wrap;align-items:center;column-gap:9px;row-gap:0;box-sizing:border-box;width:calc(100% + 12px);min-height:32px;margin:0 -6px;padding:4px 6px;border:0;border-radius:6px;background:none;font:inherit;color:inherit;text-align:start;cursor:pointer}
.ap-beads button.ap-bd-row:hover{background:var(--oc-hover)}
.ap-beads button.ap-bd-row:focus-visible{outline:2px solid var(--oc-focus);outline-offset:-2px}
.ap-beads button.ap-bd-row[aria-current="true"]{background:var(--oc-selection,var(--oc-hover));color:var(--oc-selection-fg,inherit)}
.ap-beads button.ap-bd-row[aria-current="true"] .ap-meta{color:inherit;opacity:.75}
.ap-beads .ap-bd-counts{display:inline-flex;font-variant-numeric:tabular-nums}
.ap-beads .ap-bd-counts>span{white-space:nowrap}
.ap-beads .ap-plan-status-line .ap-bd-counts{color:var(--oc-fg);font-size:13px}
.ap-beads .ap-bd-scope{max-width:100%}
.ap-beads .ap-bd-scope .oc-sdk-select{width:auto;max-width:100%}
.ap-beads .ap-bd-scope .oc-sdk-trigger{max-width:100%}
.ap-beads .ap-bd-scope .oc-sdk-trigger-value{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ap-beads .ap-bd-fold>summary{color:var(--oc-muted)}
@media(forced-colors:active){.ap-beads button.ap-bd-row:focus-visible{outline-color:Highlight}.ap-beads button.ap-bd-row[aria-current="true"]{outline:2px solid Highlight;outline-offset:-2px}}
@media(pointer:coarse){${coarse(`html:not([${PHONE_LAYOUT_HOOKS.pointer}="fine"])`)}}
${coarse(`html[${PHONE_LAYOUT_HOOKS.pointer}="coarse"]`)}
`;

export const epicsView = { renderEpics, renderHeader, renderEmpty };
