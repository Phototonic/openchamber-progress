// Map for an epic: one card for each issue with the state it came with, and an arrow from what comes first to what waits
// for it. This module holds the words; the map itself is drawn by the renderer the rail and the board register here, so
// Work Status carries no map code.
import type { BeadsArrow, BeadsNode, BeadsTree } from './beads.ts';
import { groupOf, markOfNode, nodeName } from './beads.ts';
import { bsay, issueCount, pathText, releasesText, sentences, stateSentence, stateWord, waitRest } from './beads-copy.ts';
import { issueDetails } from './beads-details.ts';
import { issueDrafts } from './beads-draft.ts';
import type { BeadsViewModule, EpicReading, EpicSlot, Placement } from './beads-shell.ts';
import { button, el, testid } from './components.ts';
import type { SuppliedArrow, SuppliedMapCard, SuppliedMapModel, SuppliedMapRenderer } from './dependency-map-supplied.ts';
import type { InterfaceLanguage } from './i18n.ts';
import { statusMark } from './primitives.ts';

let renderer: SuppliedMapRenderer | null = null;
export function registerBeadsMap(next: SuppliedMapRenderer): void { renderer = next; }

const styleOf = (arrow: BeadsArrow): SuppliedArrow | null => arrow.role === 'conditional' ? 'conditional' : arrow.role === 'waits-for' ? 'children' : null;

function card(node: BeadsNode, tree: BeadsTree, requires: string[], locale: InterfaceLanguage): SuppliedMapCard {
  const word = stateWord(node, tree, locale, true), state = node.readiness?.state, path = pathText(node, tree);
  const count = state === 'closed' ? 0 : tree.releases(node.id).length;
  // One line under the state: the rest of the waits, else what finishing it releases, else where it belongs.
  const outside = node.outside && !node.missing ? bsay('outside', locale) : null;
  const more = waitRest(node, locale), line = more ?? (count ? bsay('releasesCount', locale, { n: count }) : outside ?? (path ? bsay('inParent', locale, { name: path }) : null));
  return {
    id: node.key, kind: node.missing ? 'missing' : 'issue', title: nodeName(node), mark: markOfNode(node), word,
    after: line === null ? null : { named: null, counted: line, ...(more === null ? { spare: true } : {}) }, wraps: state === 'waiting',
    name: sentences([nodeName(node), stateSentence(node, tree, locale), outside ?? '', count ? releasesText(node, tree, locale)! : '', path ? bsay('inParent', locale, { name: path }) : ''], locale),
    requires, settled: state === 'closed', skipped: false, outside: node.outside,
  };
}

/** Everything the map of one reading shows, without drawing it. */
export function beadsMap(epic: Pick<EpicReading, 'key' | 'name' | 'selected'> & { tree: BeadsTree }, placement: Placement, locale: InterfaceLanguage, select: (id: string | null) => void, draft: (node: BeadsNode) => HTMLElement | null = () => null): SuppliedMapModel {
  const { tree } = epic, keyOf = (id: string) => tree.byId.get(id)!.key;
  const into = new Map<string, string[]>(), styles = new Map<string, SuppliedArrow>();
  for (const arrow of tree.arrows) {
    const from = keyOf(arrow.from), to = keyOf(arrow.to), list = into.get(to), style = styleOf(arrow);
    if (list) list.push(from); else into.set(to, [from]);
    if (style) styles.set(`${from}>${to}`, style);
  }
  const used = new Set(styles.values());
  const entries = ([['conditional', 'legendConditional'], ['children', 'legendChildren']] as const).flatMap(([arrow, key]) => used.has(arrow) ? [{ arrow, text: bsay(key, locale) }] : []);
  return {
    key: JSON.stringify(['beads-map', epic.key]), kind: 'beads', language: locale, frame: placement === 'rail' ? 'rail' : 'board',
    cards: tree.nodes.map(node => card(node, tree, into.get(node.key) ?? [], locale)),
    current: tree.nodes.filter(node => ['ready', 'in-progress'].includes(groupOf(node))).map(node => node.key),
    copy: {
      map: bsay('map', locale), region: sentences([epic.name, issueCount(tree.nodes.length, locale)], locale), fit: bsay('fit', locale),
      helpTitle: bsay('helpTitle', locale), arrows: bsay('helpArrows', locale), description: bsay('description', locale), focused: bsay('focused', locale), moved: bsay('moved', locale),
    },
    arrow: (from, to) => styles.get(`${from}>${to}`) ?? null,
    ...(entries.length ? { legend: { title: bsay('legend', locale), entries } } : {}),
    packUnlinked: true,
    selection: {
      id: epic.selected === null ? null : tree.byId.get(epic.selected)?.key ?? null,
      changed: key => select(key === null ? null : tree.byKey.get(key)?.id ?? null),
      title: bsay('details', locale), close: bsay('closeDetails', locale),
      body: (key, jump) => {
        const node = tree.byKey.get(key)!, box = el('div', 'ap-bd-selected'), state = el('p', 'ap-bd-state');
        state.append(statusMark(markOfNode(node), { decorative: true }), el('span', '', node.readiness?.state === 'waiting' ? bsay('groupWaiting', locale) : stateWord(node, tree, locale)));
        box.append(el('p', 'ap-map-inspector-title', nodeName(node)), state, issueDetails(node, tree, locale, id => jump(keyOf(id)), draft(node)));
        return box;
      },
    },
  };
}

export const BEADS_MAP_CSS = `
.ap-bd-map{display:flex;flex-direction:column;gap:8px;min-width:0}
.ap-bd-map>p{margin:0}
.ap-bd-selected{display:flex;flex-direction:column;gap:8px;min-width:0}
.ap-bd-selected>p{margin:0}
.ap-bd-state{display:flex;align-items:center;gap:8px;font-size:12.5px}
`;

export const mapView: BeadsViewModule = {
  sync(epic) { if (!epic?.tree) renderer?.hide(); },
  refreshed() { renderer?.refreshed(); },
  retire() { renderer?.forget(); },
  render(slot: EpicSlot) {
    const { locale, epic, calls } = slot, tree = epic.tree!, box = testid(el('section', 'ap-bd-map'), 'beads-map');
    const say = (text: string) => box.append(testid(el('p', 'ap-note', text), 'beads-map-note'));
    if (tree.byId.size === 1) { say(bsay('onlyRoot', locale)); return box; }
    const drawn = renderer?.draw(beadsMap({ ...epic, tree }, slot.placement, locale, id => calls.select(id, { quiet: true }), node => issueDrafts.render(node, slot)));
    if (drawn) box.append(drawn);
    else { say(bsay('circle', locale)); button(box, 'beads-open-list', bsay('openList', locale), () => calls.setView('list'), 'outline'); }
    return box;
  },
};
