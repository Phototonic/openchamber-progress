// List for an epic: its issues by state, what can be picked up first. A row says what it waits for or what finishing it
// releases; opening it shows the rest in place.
import { groupNodes, markOfNode, nodeName, type BeadsGroup, type BeadsNode } from './beads.ts';
import { bsay, GROUP_KEY, pathText, releasesText, stateSentence, stateWord, waitRest } from './beads-copy.ts';
import { issueDetails } from './beads-details.ts';
import { issueDrafts } from './beads-draft.ts';
import type { BeadsViewModule, EpicSlot } from './beads-shell.ts';
import { el, testid } from './components.ts';
import { icon, statusMark } from './primitives.ts';
import { listOf, sentences } from './project-plans-copy.ts';
import { openingRow } from './project-plans-parts.ts';

/** Whether Done is open, per epic, while the reading is held. */
const doneOpen = new Set<string>();

/** What is said of an issue beside its title, the first of it under the title and the rest in its details. The state word is left out where the section already says all of it. */
function linesOf(node: BeadsNode, group: BeadsGroup, slot: EpicSlot): string[] {
  const { locale } = slot, tree = slot.epic.tree!, word = stateWord(node, tree, locale);
  const state = word === bsay(GROUP_KEY[group], locale) ? null : listOf([word, waitRest(node, locale) ?? ''].filter(Boolean), locale);
  // A wait that comes from the issue this one is in names that issue already.
  const wait = node.readiness?.state === 'waiting' ? node.readiness.waits[0] : undefined, named = !!wait && 'through' in wait && wait.through !== null && wait.through === node.path.at(-1);
  const path = named ? null : pathText(node, tree), assignee = node.issue?.assignee?.text;
  return [state, group === 'done' ? null : releasesText(node, tree, locale), listOf([group === 'person' && node.outside ? bsay('outside', locale) : '', path ? bsay('inParent', locale, { name: path }) : '', assignee && group !== 'done' ? bsay('assignee', locale, { name: assignee }) : ''].filter(Boolean), locale) || null]
    .filter((line): line is string => line !== null);
}

function issueRow(node: BeadsNode, group: BeadsGroup, slot: EpicSlot): HTMLElement {
  const { locale, epic, calls } = slot, tree = epic.tree!, open = epic.selected === node.id, name = nodeName(node), lines = linesOf(node, group, slot);
  // The name says every wait in full and everything else; the line under the title only the first of it.
  const state = stateSentence(node, tree, locale);
  return openingRow({
    id: 'beads-row', key: node.key, group, open, mark: statusMark(markOfNode(node), { decorative: true }), name, lines: lines.slice(0, 1),
    label: sentences([name, state, ...(lines[0] !== undefined && lines[0].startsWith(stateWord(node, tree, locale)) ? lines.slice(1) : lines)], locale),
    toggle: () => calls.select(open ? null : node.id),
    body: () => issueDetails(node, tree, locale, id => calls.select(id, { focus: true }), issueDrafts.render(node, slot)),
  });
}

function render(slot: EpicSlot): HTMLElement {
  const { locale, epic } = slot, tree = epic.tree!;
  const box = testid(el('section', 'ap-tp-list'), 'beads-list');
  if (tree.byId.size === 1) { box.append(el('p', 'ap-note', bsay('onlyRoot', locale))); return box; }
  for (const { group, nodes } of groupNodes(tree)) {
    const label = bsay(GROUP_KEY[group], locale), title = `${label} · ${nodes.length}`;
    const section = testid(el('section', 'ap-pgroup ap-pgroup-box'), `beads-group-${group}`), list = el('ul', 'ap-pgroup-rows');
    list.setAttribute('aria-label', label);
    list.append(...nodes.map(node => issueRow(node, group, slot)));
    if (group === 'done') {
      const fold = el('details', 'ap-fold ap-tp-fold'), summary = testid(el('summary', 'ap-pgroup-h'), 'beads-done-toggle');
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

export const listView: BeadsViewModule = { render, retire: () => doneOpen.clear() };
