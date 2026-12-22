// From the parsed reads of one store to the two Beads replies. Pure: no file, process or clock (`now` is given).
// The rules are in docs/contracts.md, "Beads issue reading"; the state of one issue is `classifyBeads` of shared/beads.ts,
// and nothing here works out readiness.
//
// A store may hold 10,000 issues in any shape bd accepts: very deep, very wide, with several parents or in circles. So
// every walk uses a queue, not recursion, and visits an issue once.
import {
  BEADS_LIMITS, beadsCompleteness, beadsReplyFits, classifyBeads, isOtherProjectRef, withdrawsReadiness,
  type BdIssue, type BdLink, type BdReads, type BeadsGraph, type BeadsGraphReply, type BeadsGraphResult, type BeadsIssue, type BeadsLink,
  type BeadsReadiness, type BeadsReason, type BeadsReplies, type BeadsRoot, type BeadsRootsReply, type BeadsStore,
} from '../shared/beads.ts';

/**
 * The reads of one copy. `reads` is null when the list itself was not read; a failed `ready` or `blocked` is null in it. The
 * reasons say why something is missing, and none means whole. It may be kept while the store is unchanged: states that depend
 * on a date are worked out for each reply.
 */
export interface BeadsReading { reads: BdReads | null; reasons: readonly BeadsReason[] }
type ReadyStore = Extract<BeadsStore, { state: 'ready' }>;
type UnreadStore = Exclude<BeadsStore, { state: 'ready' }>;

const closed = (issue: BdIssue): boolean => issue.statusName === 'closed';
const holdsBack = (link: BdLink): boolean => link.role === 'blocks' || link.role === 'conditional' || link.role === 'waits-for';

/** The listed issues by number, with the listed children and parents of each. */
interface Family { issues: readonly BdIssue[]; indexOf: ReadonlyMap<string, number>; children: readonly (readonly number[])[]; hasParent: Uint8Array }
const NONE: readonly number[] = [];
function familyOf(issues: readonly BdIssue[]): Family {
  const indexOf = new Map(issues.map((issue, index) => [issue.facts.id, index] as const));
  const children: number[][] = issues.map(() => NONE as number[]);
  const hasParent = new Uint8Array(issues.length);
  issues.forEach((issue, index) => {
    for (const parent of issue.parents) {
      const at = indexOf.get(parent);
      if (at === undefined) continue;
      hasParent[index] = 1;
      if (children[at] === NONE) children[at] = [index]; else children[at]!.push(index);
    }
  });
  return { issues, indexOf, children, hasParent };
}

/**
 * Walks below issues, each one once. `begin` starts a new walk; without it a walk goes on from what was visited before. The two
 * arrays are kept between walks, so many small walks cost only what they visit. The result is the visited issues, in `queue`
 * up to the returned length; it stops early above `limit`.
 */
function walker({ children, issues }: Family) {
  const seen = new Int32Array(issues.length), queue = new Int32Array(issues.length);
  let round = 1;
  return {
    queue,
    begin(): void { round += 1; },
    below(start: number, limit = Infinity): number {
      if (seen[start] === round) return 0;
      seen[start] = round;
      queue[0] = start;
      let length = 1;
      for (let at = 0; at < length && length <= limit; at += 1) {
        for (const child of children[queue[at]!]!) {
          if (seen[child] === round) continue;
          seen[child] = round;
          queue[length++] = child;
        }
      }
      return length;
    },
  };
}

const statesOf = (reads: BdReads, reasons: readonly BeadsReason[], now: number): Map<string, BeadsReadiness> =>
  // One failed read withdraws every state, whatever the others said.
  classifyBeads(reasons.some(withdrawsReadiness) ? { ...reads, ready: null, blocked: null } : reads, now);

/** The reply for a project without a store, or with one that was refused; completeness repeats the reason. */
export function unreadBeadsReply(route: 'roots', store: UnreadStore): BeadsRootsReply;
export function unreadBeadsReply(route: 'graph', store: UnreadStore): BeadsGraphReply;
export function unreadBeadsReply(route: keyof BeadsReplies, store: UnreadStore): BeadsRootsReply | BeadsGraphReply {
  const completeness = beadsCompleteness(store.state === 'refused' ? [store.reason] : []);
  return route === 'roots' ? { store, roots: [], loose: null, completeness } : { store, result: { state: 'not-read' }, completeness };
}

/** The roots in bd's order: the closed ones, or all others. */
export function beadsRootsReply(store: ReadyStore, reading: BeadsReading, wanted: { closed: boolean }, now: number): BeadsRootsReply {
  const { reads } = reading;
  if (reads === null) return { store, roots: [], loose: null, completeness: beadsCompleteness(reading.reasons) };
  const family = familyOf(reads.issues), { issues, children, hasParent } = family;
  const states = statesOf(reads, reading.reasons, now);
  const withdrawn = reading.reasons.some(withdrawsReadiness);
  const reasons = new Set(reading.reasons);

  const tops: number[] = [], listed: number[] = [];
  let loose = 0, reached = 0, found = 0;
  const walk = walker(family);
  walk.begin();
  issues.forEach((issue, index) => {
    if (hasParent[index]) return;
    if (children[index]!.length === 0 && issue.typeName !== 'epic') { loose += 1; return; }
    tops.push(index);
    reached += walk.below(index);
    if (closed(issue) !== wanted.closed) return;
    found += 1;
    if (listed.length < BEADS_LIMITS.rootsPerReply) listed.push(index);
  });
  if (found > listed.length) reasons.add('too-many-roots');
  // What no root leads to hangs below parents that form a circle.
  if (reached + loose < issues.length) reasons.add('parent-cycle');

  const roots = listed.map((index): BeadsRoot => {
    walk.begin();
    const length = walk.below(index);
    let done = 0, ready = 0;
    for (let at = 1; at < length; at += 1) {
      const issue = issues[walk.queue[at]!]!;
      if (closed(issue)) done += 1;
      else if (states.get(issue.facts.id)!.state === 'ready') ready += 1;
    }
    const issue = issues[index]!;
    return { issue: { ...issue.facts, outside: false, readiness: states.get(issue.facts.id)! }, descendants: length - 1, closed: done, ready: withdrawn ? null : ready };
  });
  const reply: BeadsRootsReply = { store, roots, loose, completeness: beadsCompleteness(reasons) };
  if (beadsReplyFits(reply)) return reply;
  return { store, roots: [], loose, completeness: beadsCompleteness([...reasons, 'reply-too-large']) };
}

/** Everything below one issue, what holds it back from outside, and their links; whole or not at all. Issues in bd's order. */
export function beadsGraphReply(store: ReadyStore, reading: BeadsReading, root: string, now: number): BeadsGraphReply {
  const { reads, reasons } = reading;
  const reply = (result: BeadsGraphResult, ...more: BeadsReason[]): BeadsGraphReply => ({ store, result, completeness: beadsCompleteness([...reasons, ...more]) });
  if (reads === null) return reply({ state: 'not-read' });
  const family = familyOf(reads.issues), { issues, indexOf } = family;
  const start = indexOf.get(root);
  // A missing id proves something only when every read was whole.
  if (start === undefined) return reply({ state: reasons.some(withdrawsReadiness) ? 'not-read' : 'root-not-listed' });
  const tooLarge = (): BeadsGraphReply => reply({ state: 'not-read' }, 'root-too-large');

  const walk = walker(family);
  const count = walk.below(start, BEADS_LIMITS.issuesPerRoot);
  if (count > BEADS_LIMITS.issuesPerRoot) return tooLarge();
  const inside = new Set(walk.queue.subarray(0, count));
  const states = statesOf(reads, reasons, now);
  const shown = new Set(inside);
  const show = (id: string): void => { const at = indexOf.get(id); if (at !== undefined) shown.add(at); };
  for (const index of inside) {
    const issue = issues[index]!;
    for (const link of issue.links) if (holdsBack(link)) show(link.to);
    const state = states.get(issue.facts.id)!;
    if (state.state === 'waiting') for (const wait of state.waits) {
      if ('issue' in wait) show(wait.issue);
      if (wait.through !== null) show(wait.through);
    }
    if (shown.size > BEADS_LIMITS.issuesPerRoot) return tooLarge();
  }

  const graph: BeadsGraph = { root, issues: [], links: [] };
  const target = (to: string): BeadsLink['target'] => {
    const at = indexOf.get(to);
    if (at !== undefined) return inside.has(at) ? 'inside' : 'outside';
    return isOtherProjectRef(to) ? 'other-project' : 'not-listed';
  };
  for (const index of [...shown].sort((a, b) => a - b)) {
    const { facts, links } = issues[index]!, outside = !inside.has(index);
    graph.issues.push({ ...facts, outside, readiness: states.get(facts.id)! } satisfies BeadsIssue);
    for (const link of links) {
      if (outside && !(holdsBack(link) && shown.has(indexOf.get(link.to) ?? -1))) continue;
      const { from, to, role, type, children } = link;
      graph.links.push({ from, to, role, type, children, target: target(to) });
    }
  }
  const whole = reply({ state: 'read', graph });
  return beadsReplyFits(whole) ? whole : reply({ state: 'not-read' }, 'reply-too-large');
}
