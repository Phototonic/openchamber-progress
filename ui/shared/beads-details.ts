// One issue in full, the same under a List row and beside the Map: what it waits for, what finishing it releases, its other
// links and its facts. Every name of an issue that is shown here leads to it.
import { beadsIdLabel, type BeadsLink, type BeadsWait } from '../../shared/beads.ts';
import { builtInStatus, markOfNode, nameOf, type BeadsNode, type BeadsTree } from './beads.ts';
import { bsay, dateText, listOf, pathText, stateWord, throughText, unknownText, waitText, type BeadsKey } from './beads-copy.ts';
import { el, PHONE_LAYOUT_HOOKS, testid } from './components.ts';
import type { InterfaceLanguage } from './i18n.ts';
import { statusMark } from './primitives.ts';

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
  const box = testid(el('div', 'ap-bd-details'), 'beads-details');
  const reachable = (id: string) => tree.nodes.some(at => at.id === id);
  const section = (key: BeadsKey, lines: readonly Line[], id: string, more = 0) => {
    if (!lines.length) return;
    const part = testid(el('div', 'ap-bd-links'), id);
    part.append(el('h4', 'ap-bd-links-h', bsay(key, locale)));
    const list = el('ul', 'ap-bd-links-list');
    for (const line of lines) {
      const item = el('li'), target = line.id !== null && line.id !== node.id && reachable(line.id) ? tree.byId.get(line.id)! : null;
      const row = el(target ? 'button' : 'span', 'ap-bd-link');
      if (target) {
        const to = row as HTMLButtonElement;
        to.type = 'button';
        testid(to, `beads-jump-${target.key}`).addEventListener('click', () => jump(target.id));
        to.append(statusMark(markOfNode(target), { decorative: true }));
      }
      const words = el('span', 'ap-bd-link-words');
      words.append(el('span', 'ap-bd-link-name', line.text));
      const notes = line.notes.filter((note): note is string => note !== null);
      if (notes.length) words.append(el('span', 'ap-sr', listOf(['', ''], locale)), el('span', 'ap-bd-link-note', listOf(notes, locale)));
      row.append(words); item.append(row); list.append(item);
    }
    if (more > 0) list.append(el('li', 'ap-bd-link-note', bsay('andMore', locale, { n: more })));
    part.append(list); box.append(part);
  };
  const why = unknownText(node, tree, locale);
  if (why) box.append(testid(el('p', 'ap-bd-why', why), 'beads-why'));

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

  const facts = el('dl', 'ap-bd-facts');
  const fact = (key: BeadsKey, value: string | null) => { if (value !== null) facts.append(el('dt', '', bsay(key, locale)), el('dd', '', value)); };
  const { issue } = node, more = issue?.labelsOmitted ?? 0;
  fact('factPartOf', pathText(node, tree));
  if (issue) {
    fact('factAssignee', issue.assignee?.text ?? null);
    // A deferred issue may wait for something else first, and a state of the project's own may read like one of bd's.
    fact('factStatus', builtInStatus(issue) === null ? issue.status.text : null);
    fact('factDeferred', issue.deferUntil && !waits.some(wait => wait.kind === 'deferred') ? dateText(issue.deferUntil, locale) : null);
    fact('factPriority', `P${issue.priority}`);
    fact('factType', issue.type.text);
    fact('factLabels', issue.labels.length ? listOf([...issue.labels.map(label => label.text), ...(more ? [bsay('andMore', locale, { n: more })] : [])], locale) : null);
  }
  fact('factId', beadsIdLabel(node.id).text);
  box.append(facts);
  return box;
}
const settledWord = (id: string, tree: BeadsTree, locale: InterfaceLanguage) => { const at = tree.byId.get(id); return at?.readiness?.state === 'closed' ? stateWord(at, tree, locale) : null; };

const coarse = (prefix: string) => `${prefix} .ap-bd-details button.ap-bd-link{min-height:44px;align-items:center}`;
export const DETAILS_CSS = `
.ap-bd-details{display:flex;flex-direction:column;gap:10px;min-width:0}
.ap-bd-details>p{margin:0}
.ap-bd-why{font-size:12.5px;line-height:1.4;overflow-wrap:anywhere}
.ap-bd-links{display:flex;flex-direction:column;gap:3px;min-width:0}
.ap-bd-links-h{margin:0;font-size:12px;font-weight:600}
.ap-bd-links-list{display:flex;flex-direction:column;gap:1px;margin:0;padding:0;list-style:none}
.ap-bd-link{display:flex;align-items:flex-start;gap:8px;min-width:0;font-size:12.5px;line-height:1.35}
button.ap-bd-link{box-sizing:border-box;width:calc(100% + 12px);margin:0 -6px;padding:4px 6px;border:0;border-radius:6px;background:none;color:inherit;font:inherit;font-size:12.5px;line-height:1.35;text-align:start;cursor:pointer}
button.ap-bd-link:hover{background:var(--oc-hover)}
button.ap-bd-link:focus-visible{outline:2px solid var(--oc-focus);outline-offset:-2px}
.ap-bd-link>.ap-mark{margin-top:1px}
.ap-bd-link-words{display:flex;flex-direction:column;min-width:0}
.ap-bd-link-name{overflow-wrap:anywhere}
.ap-bd-link-note{font-size:11.5px;color:var(--oc-muted);overflow-wrap:anywhere}
.ap-bd-facts{display:grid;grid-template-columns:max-content minmax(0,1fr);gap:3px 12px;margin:0;font-size:12px}
.ap-bd-facts dt{color:var(--oc-muted)}
.ap-bd-facts dd{margin:0;min-width:0;overflow-wrap:anywhere}
@media(max-width:300px){.ap-bd-facts{grid-template-columns:minmax(0,1fr)}.ap-bd-facts dd{margin-bottom:4px}}
@media(forced-colors:active){button.ap-bd-link:focus-visible{outline-color:Highlight}}
@media(pointer:coarse){${coarse(`html:not([${PHONE_LAYOUT_HOOKS.pointer}="fine"])`)}}
${coarse(`html[${PHONE_LAYOUT_HOOKS.pointer}="coarse"]`)}
`;
