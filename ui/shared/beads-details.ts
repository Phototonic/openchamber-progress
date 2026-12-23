// One issue in full, the same under a List row and beside the Map: what it waits for, what finishing it releases, its other
// links and its facts. Every name of an issue that is shown here leads to it.
import { beadsIdLabel, type BeadsLink, type BeadsWait } from '../../shared/beads.ts';
import { builtInStatus, markOfNode, nameOf, type BeadsNode, type BeadsTree } from './beads.ts';
import { bsay, dateText, pathText, stateWord, throughText, unknownText, waitText, type BeadsKey } from './beads-copy.ts';
import { el, testid } from './components.ts';
import type { InterfaceLanguage } from './i18n.ts';
import { nameList } from './project-plans-copy.ts';
import { factList, linkSection, type LinkLine } from './project-plans-parts.ts';

interface Line { id: string | null; text: string; notes: (string | null)[] }

function waitLine(node: BeadsNode, wait: BeadsWait, tree: BeadsTree, locale: InterfaceLanguage): Line {
  const notes = [throughText(node, wait, tree, locale)];
  switch (wait.kind) {
    case 'deferred': return { id: null, text: waitText(wait, tree, locale), notes };
    case 'parent': return { id: wait.through, text: nameOf(tree, wait.through), notes: [bsay('noteParent', locale)] };
    case 'blocker': return { id: wait.issue, text: nameOf(tree, wait.issue), notes };
    case 'children': return { id: wait.issue, text: nameOf(tree, wait.issue), notes: [bsay(wait.children === 'all' ? 'linkAll' : 'linkAny', locale), ...notes] };
    case 'other-project': return { id: wait.issue, text: nameOf(tree, wait.issue), notes: [bsay('noteOther', locale), ...notes] };
    case 'gate': return { id: wait.issue, text: nameOf(tree, wait.issue), notes: [bsay(wait.expired ? 'noteTimerOver' : wait.gate === 'human' ? 'noteHuman' : wait.gate === 'timer' ? 'noteTimer' : 'noteCondition', locale), ...notes] };
  }
}
/** What a link means beyond "comes first": said of the other issue when it comes first, and of this one when it does. */
const linkNote = (link: { role: BeadsLink['role']; children: BeadsLink['children'] }, first: 'other' | 'this', locale: InterfaceLanguage) => {
  const [conditional, any, all] = first === 'other' ? ['linkConditional', 'linkAny', 'linkAll'] as const : ['beforeConditional', 'beforeAny', 'beforeAll'] as const;
  return link.role === 'conditional' ? bsay(conditional, locale) : link.role === 'waits-for' ? bsay(link.children === 'any' ? any : all, locale) : null;
};

/** `jump` leads to another issue of this epic's reading; `draft` is what a ready issue offers. */
export function issueDetails(node: BeadsNode, tree: BeadsTree, locale: InterfaceLanguage, jump: (id: string) => void, draft: HTMLElement | null = null): HTMLElement {
  const box = testid(el('div', 'ap-tp-details'), 'beads-details');
  const reachable = (id: string) => tree.nodes.some(at => at.id === id);
  const section = (key: BeadsKey, lines: readonly Line[], id: string, more = 0) => {
    const part = linkSection(id, bsay(key, locale), lines.map((line): LinkLine => {
      const target = line.id !== null && line.id !== node.id && reachable(line.id) ? tree.byId.get(line.id)! : null;
      return { text: line.text, notes: line.notes, to: target && { id: `beads-jump-${target.key}`, mark: markOfNode(target), jump: () => jump(target.id) } };
    }), locale, more);
    if (part) box.append(part);
  };
  const why = unknownText(node, tree, locale);
  if (why) box.append(testid(el('p', '', why), 'beads-why'));

  if (draft) box.append(draft);
  const state = node.readiness, waits = state?.state === 'waiting' ? state.waits : [];
  const plain = (id: string, notes: (string | null)[] = []): Line => ({ id, text: nameOf(tree, id), notes });
  section('sectionWaiting', waits.map(wait => waitLine(node, wait, tree, locale)), 'beads-waits', state?.state === 'waiting' ? state.waitsOmitted : 0);
  const releases = tree.releases(node.id), also = tree.alsoHolds(node.id);
  section('sectionReleases', releases.map(id => plain(id)), 'beads-releases');
  section('sectionAlso', also.map(id => plain(id)), 'beads-also');

  // The other arrows of this issue, which hold nothing back now, or whose effect the state above does not say.
  const named = new Set(waits.flatMap(wait => 'issue' in wait && wait.through === null ? [wait.issue] : [])), held = new Set([...releases, ...also]);
  section('sectionAfter', tree.arrows.filter(arrow => arrow.to === node.id && !named.has(arrow.from)).map(arrow => plain(arrow.from, [linkNote(arrow, 'other', locale), settledWord(arrow.from, tree, locale)])), 'beads-after');
  section('sectionBefore', tree.arrows.filter(arrow => arrow.from === node.id && !held.has(arrow.to)).map(arrow => plain(arrow.to, [linkNote(arrow, 'this', locale)])), 'beads-before');
  section('sectionRelated', tree.related(node.id).map(link => plain(link.id, [link.type])), 'beads-related');

  const facts: [string, string | null][] = [];
  const fact = (key: BeadsKey, value: string | null) => { facts.push([bsay(key, locale), value]); };
  const { issue } = node, more = issue?.labelsOmitted ?? 0;
  fact('factPartOf', pathText(node, tree));
  if (issue) {
    fact('factAssignee', issue.assignee?.text ?? null);
    // A deferred issue may wait for something else first, and a state of the project's own may read like one of bd's.
    fact('factStatus', builtInStatus(issue) === null ? issue.status.text : null);
    fact('factDeferred', issue.deferUntil && !waits.some(wait => wait.kind === 'deferred') ? dateText(issue.deferUntil, locale) : null);
    fact('factPriority', `P${issue.priority}`);
    fact('factType', issue.type.text);
    fact('factLabels', issue.labels.length ? nameList([...issue.labels.map(label => label.text), ...(more ? [bsay('andMore', locale, { n: more })] : [])], locale) : null);
  }
  fact('factId', beadsIdLabel(node.id).text);
  box.append(factList(facts));
  return box;
}
const settledWord = (id: string, tree: BeadsTree, locale: InterfaceLanguage) => { const at = tree.byId.get(id); return at?.readiness?.state === 'closed' ? stateWord(at, tree, locale) : null; };
