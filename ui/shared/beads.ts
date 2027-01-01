// What the Beads views show of one opened issue tree, worked out from the service's reply and nothing else. No words, no
// DOM. The state of an issue is the one the service sent; the only thing derived here is the reverse of the waits it
// sent: which issues name this one, and which name nothing but this one.
import { MINI_MAX, type MiniTask } from './project-plans-visuals.ts';
import { beadsIdLabel, isOtherProjectRef, type BeadsGraph, type BeadsIssue, type BeadsLink, type BeadsLinkRole, type BeadsReadiness, type BeadsWait } from '../../shared/beads.ts';

/** The sections of List, in reading order: what a person has to do and what can be picked up first, what is finished last. */
export const BEADS_GROUPS = ['person', 'ready', 'in-progress', 'waiting', 'held', 'unknown', 'other', 'outside', 'done'] as const;
export type BeadsGroup = typeof BEADS_GROUPS[number];

export type BlockingRole = Extract<BeadsLinkRole, 'blocks' | 'conditional' | 'waits-for'>;
const BLOCKING: readonly BeadsLinkRole[] = ['blocks', 'conditional', 'waits-for'];
export const isBlockingLink = (link: BeadsLink): link is BeadsLink & { role: BlockingRole } => BLOCKING.includes(link.role);

/** An issue of the tree, or a blocker the list does not hold, which is known by its id alone. */
export interface BeadsNode {
  id: string;
  /** For element ids, test ids and the map: an issue's own id may hold any character. */
  key: string;
  issue: BeadsIssue | null;
  /** Not below the opened issue. */
  outside: boolean;
  /** Only for a blocker without an issue. */
  missing: 'not-listed' | 'other-project' | null;
  readiness: BeadsReadiness | null;
  /** The ancestors between the opened issue and this one, outermost first. */
  path: readonly string[];
}
export interface BeadsArrow { /** The prerequisite. */ from: string; /** The dependent. */ to: string; role: BlockingRole; children: 'all' | 'any' | null }

export interface BeadsTree {
  root: BeadsNode;
  /** Everything but the opened issue, in the reply's order; it is among them when a link holds it or it holds something. */
  nodes: readonly BeadsNode[];
  byId: ReadonlyMap<string, BeadsNode>;
  byKey: ReadonlyMap<string, BeadsNode>;
  /** One arrow for each pair, prerequisite to dependent. A plain link is drawn before another kind between the same two. */
  arrows: readonly BeadsArrow[];
  /** Waiting issues that nothing but this one holds, neither themselves nor through what they belong to. bd still decides. */
  releases(id: string): readonly string[];
  /** Issues that wait for this one, where something else holds them too or may. */
  alsoHolds(id: string): readonly string[];
  /** Links that never hold anything back, from either side. */
  related(id: string): readonly { id: string; type: string; outgoing: boolean }[];
}

/**
 * Keys for one opened issue, kept across its readings, so that a Refresh keeps selection and focus on the same issue. A key is
 * never given to another issue: a renamed issue is a new one.
 */
export class BeadsKeys {
  readonly scope: string;
  private keys = new Map<string, string>();
  private next = 0;
  constructor(scope = '') { this.scope = scope; }
  assign(ids: readonly string[]): ReadonlyMap<string, string> {
    return this.keys = new Map(ids.map(id => [id, this.keys.get(id) ?? `issue-${this.next++}`] as const));
  }
}

/** The issue a wait names, when finishing that one issue is what the wait is for. Awaited children are other issues. */
const waitsOn = (wait: BeadsWait): string | null => wait.kind === 'blocker' || wait.kind === 'gate' ? wait.issue : null;

export function beadsTree(graph: BeadsGraph, keys: BeadsKeys = new BeadsKeys()): BeadsTree {
  const issues = new Map(graph.issues.map(issue => [issue.id, issue] as const));
  const missing = new Map<string, 'not-listed' | 'other-project'>();
  const pairs = new Map<string, BeadsArrow>();
  const linked = new Set<string>();
  const linksOf = new Map<string, BeadsLink[]>();
  for (const link of graph.links) {
    const held = linksOf.get(link.from); if (held) held.push(link); else linksOf.set(link.from, [link]);
    if (!isBlockingLink(link)) continue;
    if (link.target === 'not-listed' || link.target === 'other-project') missing.set(link.to, link.target);
    linked.add(link.from); linked.add(link.to);
    const pair = JSON.stringify([link.to, link.from]), drawn = pairs.get(pair);
    if (link.from !== link.to && (!drawn || BLOCKING.indexOf(link.role) < BLOCKING.indexOf(drawn.role))) pairs.set(pair, { from: link.to, to: link.from, role: link.role, children: link.children });
  }
  // A wait may name what no link of this tree does: a blocker of an ancestor outside it, or a reference that is not listed.
  for (const issue of graph.issues) if (issue.readiness.state === 'waiting') {
    for (const wait of issue.readiness.waits) if ('issue' in wait && !issues.has(wait.issue)) missing.set(wait.issue, isOtherProjectRef(wait.issue) ? 'other-project' : 'not-listed');
  }
  const pathOf = (issue: BeadsIssue): string[] => {
    const path: string[] = [], seen = new Set([issue.id]);
    for (let at = issue.parent; at !== null && at !== graph.root && !seen.has(at); at = issues.get(at)?.parent ?? null) {
      if (!issues.has(at) || issues.get(at)!.outside) break;
      seen.add(at); path.unshift(at);
    }
    return path;
  };
  const local = keys.assign([...issues.keys(), ...missing.keys()]);
  const byId = new Map<string, BeadsNode>();
  for (const issue of graph.issues) byId.set(issue.id, { id: issue.id, key: local.get(issue.id)!, issue, outside: issue.outside, missing: null, readiness: issue.readiness, path: issue.outside ? [] : pathOf(issue) });
  for (const [id, why] of missing) byId.set(id, { id, key: local.get(id)!, issue: null, outside: true, missing: why, readiness: null, path: [] });
  const root = byId.get(graph.root)!;
  const nodes = [...byId.values()].filter(node => node !== root || linked.has(root.id) || byId.size === 1);

  /**
   * Everything that holds an issue, or null where that cannot be shown. The waits an issue came with leave out what holds
   * its ancestors as soon as it has a cause of its own, so the ancestors are asked as well.
   */
  const holders = (start: BeadsIssue): ReadonlySet<string> | null => {
    const found = new Set<string>(), seen = new Set<string>(), open = [start];
    for (let issue = open.pop(); issue; issue = open.pop()) {
      if (seen.has(issue.id)) continue;
      seen.add(issue.id);
      const state = issue.readiness, links = linksOf.get(issue.id) ?? [];
      // Nothing above a ready issue holds it, and nothing passes through a finished one.
      if (state.state === 'ready' || state.state === 'closed') continue;
      if (state.state === 'unknown' || issue.deferUntil !== null) return null;
      if (state.state === 'waiting') {
        if (state.waitsOmitted) return null;
        for (const wait of state.waits) { const on = waitsOn(wait); if (on === null) return null; found.add(on); }
      } else for (const link of links) if (isBlockingLink(link)) {
        // Its state says nothing about its blockers (it is being worked on, or on hold), so its links do.
        const target = issues.get(link.to);
        if (link.role === 'blocks' && target?.readiness.state === 'closed') continue;
        if (link.role !== 'blocks') return null;
        found.add(link.to);
      }
      const parents = issue.outside ? (issue.parent === null ? [] : [issue.parent]) : links.filter(link => link.role === 'parent').map(link => link.to);
      for (const parent of parents) { const above = issues.get(parent); if (!above) return null; open.push(above); }
    }
    return found;
  };
  const only = new Map<string, string[]>(), also = new Map<string, string[]>();
  const put = (map: Map<string, string[]>, at: string, id: string) => { const list = map.get(at); if (list) list.push(id); else map.set(at, [id]); };
  for (const issue of graph.issues) {
    if (issue.readiness.state !== 'waiting') continue;
    const all = holders(issue);
    for (const id of new Set(issue.readiness.waits.map(waitsOn))) if (id !== null && id !== issue.id) put(all?.size === 1 && all.has(id) ? only : also, id, issue.id);
  }
  const related = new Map<string, { id: string; type: string; outgoing: boolean }[]>();
  const relate = (at: string, id: string, type: string, outgoing: boolean) => {
    const list = related.get(at) ?? [];
    if (!list.some(held => held.id === id && held.type === type)) list.push({ id, type, outgoing });
    related.set(at, list);
  };
  for (const link of graph.links) if (link.role === 'other') { relate(link.from, link.to, link.type.text, true); if (byId.has(link.to)) relate(link.to, link.from, link.type.text, false); }
  const none: readonly string[] = [];
  return {
    root, nodes, byId, byKey: new Map([...byId.values()].map(node => [node.key, node])), arrows: [...pairs.values()],
    releases: id => only.get(id) ?? none, alsoHolds: id => also.get(id) ?? none, related: id => related.get(id) ?? [],
  };
}

/** bd's own category of a state it never offers: worked on, finished, or neither. A blocked mark is a halt, whatever its category. */
const heldAs = (issue: BeadsIssue, category: string): 'in-progress' | 'done' | 'held' =>
  builtInStatus(issue) === 'blocked' ? 'held' : category === 'wip' ? 'in-progress' : category === 'done' ? 'done' : 'held';
/** An open gate that bd keeps for a person. */
export const needsPerson = (node: BeadsNode): boolean => node.readiness?.state === 'not-offered' && node.issue?.gate?.kind === 'human';
export function groupOf(node: BeadsNode): BeadsGroup {
  // bd keeps such a gate beside the epic, yet it is what holds the epic back.
  if (needsPerson(node)) return 'person';
  if (node.outside) return 'outside';
  const state = node.readiness!;
  switch (state.state) {
    case 'ready': return 'ready';
    case 'in-progress': return 'in-progress';
    case 'waiting': return 'waiting';
    case 'held': return heldAs(node.issue!, state.category);
    case 'unknown': return 'unknown';
    case 'not-offered': return 'other';
    case 'closed': return 'done';
  }
}
export function groupNodes(tree: BeadsTree): { group: BeadsGroup; nodes: BeadsNode[] }[] {
  const groups = new Map(BEADS_GROUPS.map(group => [group, [] as BeadsNode[]] as const));
  for (const node of tree.nodes) groups.get(groupOf(node))!.push(node);
  // What releases the most comes first among the issues that can be picked up; otherwise bd's own order stands.
  groups.get('ready')!.sort((a, b) => tree.releases(b.id).length - tree.releases(a.id).length);
  return [...groups].flatMap(([group, nodes]) => nodes.length ? [{ group, nodes }] : []);
}

export type BeadsMark = 'ready' | 'working' | 'waiting' | 'blocked' | 'pending' | 'done' | 'unknown';
export function markOfNode(node: BeadsNode): BeadsMark {
  const state = node.readiness;
  switch (state?.state) {
    case 'ready': return 'ready';
    case 'in-progress': return 'working';
    case 'waiting': return 'waiting';
    case 'closed': return 'done';
    case 'held': {
      const as = heldAs(node.issue!, state.category);
      return as === 'in-progress' ? 'working' : as === 'done' ? 'done' : builtInStatus(node.issue!) === 'blocked' ? 'blocked' : 'pending';
    }
    case 'not-offered': return needsPerson(node) ? 'blocked' : 'pending';
    default: return 'unknown';
  }
}

const BUILT_IN = ['open', 'in_progress', 'blocked', 'deferred', 'hooked', 'pinned', 'closed'] as const;
export type BuiltInStatus = typeof BUILT_IN[number];
/** bd's own state name, or null when the project made it up. */
export const builtInStatus = (issue: BeadsIssue): BuiltInStatus | null => issue.status.altered || issue.status.shortened ? null : BUILT_IN.find(name => name === issue.status.text) ?? null;

/** An issue's title, or its id where the title is empty or the issue is not listed. */
export const nodeName = (node: Pick<BeadsNode, 'id' | 'issue'>): string => node.issue?.title.text || idName(node.id);
export function idName(id: string): string {
  // `external:<project>:<capability>` reads as the project and what is asked of it.
  if (isOtherProjectRef(id)) { const [, project, ...capability] = id.split(':'); const text = [project, capability.join(':')].filter(Boolean).join(': '); if (text) return beadsIdLabel(text).text; }
  return beadsIdLabel(id).text;
}
export const nameOf = (tree: BeadsTree, id: string): string => { const node = tree.byId.get(id); return node ? nodeName(node) : idName(id); };

/** What needs this issue waits for it no more, by bd's own rule. */
export const freesOthers = (node: BeadsNode): boolean => node.readiness?.state === 'closed' || (!!node.issue && builtInStatus(node.issue) === 'pinned');
/** How far an epic is, by bd's own status as its list counts it: an incomplete reading leaves states unknown, not that an issue is closed. */
export function epicCounts(tree: BeadsTree): { done: number; total: number; working: number; person: number; ready: number } {
  const inside = [...tree.byId.values()].filter(node => !node.outside && node !== tree.root), open = inside.filter(node => builtInStatus(node.issue!) !== 'closed'), count = (group: BeadsGroup) => open.filter(node => groupOf(node) === group).length;
  return { done: inside.length - open.length, total: inside.length, working: count('in-progress'), person: count('person'), ready: count('ready') };
}
/** The small map of an epic: its issues with the arrows between them. Null when there is nothing to draw, or too much. */
export function miniOfEpic(tree: BeadsTree): MiniTask[] | null {
  const nodes = tree.nodes.filter(node => !node.outside);
  if (tree.byId.size === 1 || !nodes.length || nodes.length > MINI_MAX) return null;
  const drawn = new Set(nodes.map(node => node.id)), marks = { done: 'done', working: 'working', blocked: 'blocked' } as const;
  return nodes.map(node => {
    const mark = markOfNode(node), into = tree.arrows.filter(arrow => arrow.to === node.id && drawn.has(arrow.from)), keys = (arrows: typeof into) => arrows.map(arrow => tree.byId.get(arrow.from)!.key), own = keys(into.filter(arrow => arrow.role !== 'blocks'));
    return { id: node.key, dependencies: keys(into), ...(own.length ? { own } : {}), frees: freesOthers(node), mark: Object.hasOwn(marks, mark) ? marks[mark as keyof typeof marks] : 'open' };
  });
}
/** What stands under the map: something that can be picked up, something only a person can do and something under way; then more of what is ready. */
export function nextNodes(tree: BeadsTree, max: number): BeadsNode[] {
  const groups = new Map(groupNodes(tree).map(({ group, nodes }) => [group, nodes] as const)), of = (group: BeadsGroup) => groups.get(group) ?? [];
  const kinds = (['ready', 'person', 'in-progress'] as const).map(group => of(group)), first = kinds.flatMap(nodes => nodes.slice(0, 1)), rest = kinds.flatMap(nodes => nodes.slice(1));
  const chosen = new Set([...first, ...rest].slice(0, max));
  return kinds.flat().filter(node => chosen.has(node));
}
