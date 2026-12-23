// List for an epic: its issues by state, what can be picked up first. A row says what it waits for or what finishing it
// releases; opening it shows the rest in place.
import { groupNodes, markOfNode, nodeName, type BeadsGroup, type BeadsNode } from './beads.ts';
import { bsay, colon, GROUP_KEY, listOf, pathText, releasesText, sentences, stateSentence, stateWord, waitRest } from './beads-copy.ts';
import { issueDetails } from './beads-details.ts';
import { issueDrafts } from './beads-draft.ts';
import type { BeadsViewModule, EpicSlot } from './beads-shell.ts';
import { el, PHONE_LAYOUT_HOOKS, testid } from './components.ts';
import { icon, statusMark } from './primitives.ts';

/** Whether Done is open, per epic, while the reading is held. */
const doneOpen = new Set<string>();

/** The lines under a title. The state word is left out where the section already says all of it. */
function linesOf(node: BeadsNode, group: BeadsGroup, slot: EpicSlot): string[] {
  const { locale } = slot, tree = slot.epic.tree!, word = stateWord(node, tree, locale);
  const state = word === bsay(GROUP_KEY[group], locale) ? null : listOf([word, waitRest(node, locale) ?? ''].filter(Boolean), locale);
  // A wait that comes from the issue this one is in names that issue already.
  const wait = node.readiness?.state === 'waiting' ? node.readiness.waits[0] : undefined, named = !!wait && 'through' in wait && wait.through !== null && wait.through === node.path.at(-1);
  const path = named ? null : pathText(node, tree), assignee = node.issue?.assignee?.text;
  return [state, group === 'done' ? null : releasesText(node, tree, locale), listOf([path ? bsay('inParent', locale, { name: path }) : '', assignee && group !== 'done' ? bsay('assignee', locale, { name: assignee }) : ''].filter(Boolean), locale) || null]
    .filter((line): line is string => line !== null);
}

function issueRow(node: BeadsNode, group: BeadsGroup, slot: EpicSlot): HTMLElement {
  const { locale, epic, calls } = slot, tree = epic.tree!, open = epic.selected === node.id, name = nodeName(node), lines = linesOf(node, group, slot);
  const item = el('li', 'ap-trow-li'), row = testid(el('button', 'ap-bd-row ap-bd-issue'), 'beads-row');
  item.dataset.group = group;
  if (open) item.dataset.open = '';
  row.type = 'button';
  row.dataset.focusKey = node.key;
  row.setAttribute('aria-expanded', String(open));
  // The name says every wait in full; the lines shorten them.
  const state = stateSentence(node, tree, locale);
  row.setAttribute('aria-label', sentences([name, state, ...(lines[0] !== undefined && lines[0].startsWith(stateWord(node, tree, locale)) ? lines.slice(1) : lines)], locale));
  const words = el('span', 'ap-bd-words');
  words.append(el('span', 'ap-bd-name', name));
  for (const line of lines) words.append(el('span', 'ap-bd-line', line));
  row.append(statusMark(markOfNode(node), { decorative: true }), words);
  row.addEventListener('click', () => calls.select(open ? null : node.id));
  item.append(row);
  if (open) item.append(issueDetails(node, tree, locale, id => calls.select(id, { focus: true }), issueDrafts.render(node, slot)));
  return item;
}

function render(slot: EpicSlot): HTMLElement {
  const { locale, epic } = slot, tree = epic.tree!;
  const box = testid(el('section', 'ap-bd-list'), 'beads-list');
  if (tree.byId.size === 1) { box.append(el('p', 'ap-note', bsay('onlyRoot', locale))); return box; }
  for (const { group, nodes } of groupNodes(tree)) {
    const label = bsay(GROUP_KEY[group], locale), title = `${label} · ${nodes.length}`;
    const section = testid(el('section', 'ap-pgroup ap-pgroup-box'), `beads-group-${group}`), list = el('ul', 'ap-pgroup-rows');
    list.setAttribute('aria-label', label);
    list.append(...nodes.map(node => issueRow(node, group, slot)));
    if (group === 'done') {
      const fold = el('details', 'ap-fold ap-bd-fold'), summary = testid(el('summary', 'ap-pgroup-h'), 'beads-done-toggle');
      // An issue opened from a link inside another row is shown wherever it is.
      fold.open = doneOpen.has(epic.key) || nodes.some(node => node.id === epic.selected);
      summary.append(icon('chevron-down'), el('span', '', title));
      fold.addEventListener('toggle', () => { if (fold.open) doneOpen.add(epic.key); else doneOpen.delete(epic.key); });
      fold.append(summary, list); section.append(fold);
    } else section.append(el('h3', 'ap-pgroup-h', title), list);
    box.append(section);
  }
  return box;
}

const coarse = (prefix: string) => `${prefix} .ap-beads button.ap-bd-issue{min-height:44px}`;
export const LIST_VIEW_CSS = `
.ap-bd-list{display:flex;flex-direction:column;gap:12px;min-width:0}
.ap-bd-list>p{margin:0}
.ap-beads button.ap-bd-issue{flex-wrap:nowrap;align-items:flex-start;padding-block:5px}
.ap-beads button.ap-bd-issue>.ap-mark{margin-top:2px}
.ap-bd-words{display:flex;flex-direction:column;gap:1px;flex:1 1 0;min-width:0}
.ap-bd-name{line-height:1.4;overflow-wrap:anywhere}
.ap-bd-line{font-size:11.5px;line-height:1.4;color:var(--oc-muted);overflow-wrap:anywhere}
.ap-bd-list [data-group="done"]:not([data-open]) .ap-bd-name{color:var(--oc-muted)}
.ap-bd-list li[data-open]{margin:2px -6px 4px;padding:0 6px 10px;border-radius:8px;background:color-mix(in srgb,var(--oc-fg) 4%,transparent)}
.ap-bd-list li>.ap-bd-details{padding:4px 0 0 25px}
@media(max-width:300px){.ap-bd-list li>.ap-bd-details{padding-left:0}}
@media(forced-colors:active){.ap-bd-list li[data-open]{outline:1px solid CanvasText}}
@media(pointer:coarse){${coarse(`html:not([${PHONE_LAYOUT_HOOKS.pointer}="fine"])`)}}
${coarse(`html[${PHONE_LAYOUT_HOOKS.pointer}="coarse"]`)}
`;

export const listView: BeadsViewModule = { render, retire: () => doneOpen.clear() };
