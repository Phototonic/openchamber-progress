// Synthetic Beads projects for the interface: bd replies written by hand, read by the contract's own parsers and
// classified by its own rule, then put together as docs/contracts.md describes the two replies. `answers` stands in for
// what bd itself says is ready or blocked. No store, no command, no service.
import {
  BEADS_LIMITS, BEADS_ROUTES, beadsCompleteness, classifyBeads, isOtherProjectRef, parseBdBlocked, parseBdList, parseBdReady, parseBdStatuses, parseBeadsGraphReply, parseBeadsGraphRequest,
  parseBeadsRootsReply, parseBeadsRootsRequest, withdrawsReadiness,
  type BdIssue, type BdReads, type BeadsGraphReply, type BeadsIssue, type BeadsLocation, type BeadsReason, type BeadsRootsReply, type BeadsStore, type BeadsStoreId,
} from '../../shared/beads.ts';

export const NOW = Date.parse('2027-06-01T00:00:00Z');
const AT = '2027-05-01T09:00:00Z';
export const envelope = (data: unknown): string => JSON.stringify({ schema_version: 1, data });
export function value<T>(result: { ok: true; value: T } | { ok: false; reason: string }): T { if (!result.ok) throw new Error(`Synthetic Beads data is refused: ${result.reason}`); return result.value; }

interface Dependency { issue_id: string; depends_on_id: string; type: string; created_at: string; metadata: string }
export interface Row { id: string; title: string; status: string; priority: number; issue_type: string; created_at: string; updated_at: string; parent?: string; dependencies: Dependency[]; [key: string]: unknown }
type Links = Record<string, string | string[]>;
/** One issue as bd lists it. `links` names what it depends on by link type; `parent` is the nesting. */
export function row(id: string, title: string, over: { parent?: string; links?: Links; metadata?: string } & Record<string, unknown> = {}): Row {
  const { parent, links = {}, metadata = '{}', ...rest } = over;
  const link = (to: string, type: string): Dependency => ({ issue_id: id, depends_on_id: to, type, created_at: AT, metadata: type === 'waits-for' ? metadata : '{}' });
  return {
    id, title, status: 'open', priority: 2, issue_type: 'task', created_at: AT, updated_at: AT, ...(parent ? { parent } : {}), ...rest,
    dependencies: [...(parent ? [link(parent, 'parent-child')] : []), ...Object.entries(links).flatMap(([type, to]) => [to].flat().map(target => link(target, type)))],
  };
}

const NOT_OFFERED = new Set(['gate', 'molecule']);
/** What bd answers for these simple shapes: blocked by an open target, open awaited children or a blocked parent; ready is what is left and open. */
export function answers(rows: readonly Row[], custom: Readonly<Record<string, string>> = {}): { ready: Set<string>; blocked: Map<string, string[]> } {
  const byId = new Map(rows.map(at => [at.id, at])), settled = (at: Row | undefined) => !at || at.status === 'closed' || at.status === 'pinned';
  const blocked = new Map<string, string[]>();
  for (const at of rows) {
    if (settled(at)) continue;
    const by = at.dependencies.filter(({ type, depends_on_id: to, metadata }) => {
      if (type === 'blocks' || type === 'conditional-blocks') return isOtherProjectRef(to) || !settled(byId.get(to));
      if (type !== 'waits-for') return false;
      const below = rows.filter(child => child.dependencies.some(link => link.type === 'parent-child' && link.depends_on_id === to));
      return below.some(child => !settled(child)) && !(metadata.includes('any-children') && below.some(child => child.status === 'closed'));
    }).map(link => link.depends_on_id);
    if (by.length) blocked.set(at.id, by);
  }
  for (let grew = true; grew;) {
    grew = false;
    for (const at of rows) if (at.parent && !settled(at) && !blocked.has(at.id) && blocked.has(at.parent)) { blocked.set(at.id, [at.parent]); grew = true; }
  }
  const ready = new Set(rows.filter(at => !blocked.has(at.id) && !NOT_OFFERED.has(at.issue_type) && (at.status === 'open' || custom[at.status] === 'active') && !(typeof at.defer_until === 'string' && Date.parse(at.defer_until) > NOW)).map(at => at.id));
  return { ready, blocked };
}

export const STORE_ID: BeadsStoreId = { token: 'A'.repeat(43), projectId: 'synthetic-project', database: 'beads' };
export interface WorldOptions { custom?: Record<string, string>; reasons?: BeadsReason[]; store?: BeadsStore; id?: BeadsStoreId; location?: BeadsLocation; reads?: BdReads }

/** Both replies of one synthetic project, always checked by the contract's own wire parsers. */
export function beadsWorld(rows: readonly Row[], options: WorldOptions = {}) {
  const { custom = {}, reasons = [] } = options, withdrawn = reasons.some(withdrawsReadiness);
  const said = answers(rows, custom);
  const reads: BdReads = options.reads ?? {
    issues: value(parseBdList(envelope(rows))), ready: value(parseBdReady(envelope([...said.ready].map(id => ({ id }))))),
    blocked: value(parseBdBlocked(envelope([...said.blocked].map(([id, by]) => ({ id, blocked_by: by, blocked_by_count: by.length }))))),
    statuses: value(parseBdStatuses(envelope({ built_in_statuses: [], custom_statuses: Object.entries(custom).map(([name, category]) => ({ name, category })) }))),
  };
  const states = classifyBeads(withdrawn ? { ...reads, ready: null } : reads, NOW);
  const byId = new Map(reads.issues.map(issue => [issue.facts.id, issue] as const));
  const below = new Map<string, BdIssue[]>();
  for (const issue of reads.issues) for (const parent of issue.parents) below.set(parent, [...(below.get(parent) ?? []), issue]);
  const descend = (root: string): Set<string> => { const seen = new Set([root]), open = [root]; while (open.length) for (const child of below.get(open.pop()!) ?? []) if (!seen.has(child.facts.id)) { seen.add(child.facts.id); open.push(child.facts.id); } return seen; };
  const wire = (issue: BdIssue, outside = false): BeadsIssue => ({ ...issue.facts, outside, readiness: states.get(issue.facts.id)! });
  const store: BeadsStore = options.store ?? { state: 'ready', id: options.id ?? STORE_ID, location: options.location ?? 'project', version: '1.4.2' };
  const refused = store.state === 'refused' ? [store.reason, ...reasons] : reasons;

  function roots(closed = false): BeadsRootsReply {
    const completeness = beadsCompleteness(refused);
    if (store.state !== 'ready') return { store, roots: [], loose: null, completeness };
    const tops = reads.issues.filter(issue => !issue.parents.some(parent => byId.has(parent)) && (issue.typeName === 'epic' || below.has(issue.facts.id)));
    const held = new Set(tops.flatMap(top => [...descend(top.facts.id)]));
    return {
      store, completeness, loose: reads.issues.filter(issue => !held.has(issue.facts.id)).length,
      roots: tops.filter(top => (top.statusName === 'closed') === closed).slice(0, BEADS_LIMITS.rootsPerReply).map(top => {
        const inside = [...descend(top.facts.id)].filter(id => id !== top.facts.id);
        return { issue: wire(top), descendants: inside.length, closed: inside.filter(id => byId.get(id)!.statusName === 'closed').length, ready: withdrawn ? null : inside.filter(id => states.get(id)!.state === 'ready').length };
      }),
    };
  }
  function graph(root: string): BeadsGraphReply {
    const completeness = beadsCompleteness(refused);
    if (store.state !== 'ready') return { store, result: { state: 'not-read' }, completeness };
    if (!byId.has(root)) return { store, result: { state: withdrawn ? 'not-read' : 'root-not-listed' }, completeness };
    const inside = descend(root), shown = new Set(inside), blocks = (role: string) => role === 'blocks' || role === 'conditional' || role === 'waits-for';
    for (const id of inside) {
      for (const link of byId.get(id)!.links) if (blocks(link.role) && byId.has(link.to)) shown.add(link.to);
      const state = states.get(id)!;
      if (state.state === 'waiting') for (const wait of state.waits) if ('issue' in wait && byId.has(wait.issue)) shown.add(wait.issue);
    }
    const issues = reads.issues.filter(issue => shown.has(issue.facts.id));
    return {
      store, completeness, result: { state: 'read', graph: {
        root, issues: issues.map(issue => wire(issue, !inside.has(issue.facts.id))),
        links: issues.flatMap(issue => issue.links.filter(link => inside.has(issue.facts.id) || (blocks(link.role) && shown.has(link.to))).map(({ alsoBlocks: _own, ...link }) => ({
          ...link, target: inside.has(link.to) ? 'inside' as const : byId.has(link.to) ? 'outside' as const : isOtherProjectRef(link.to) ? 'other-project' as const : 'not-listed' as const,
        }))),
      } },
    };
  }
  const id = store.state === 'ready' ? store.id : STORE_ID;
  return {
    roots: (closed = false) => value(parseBeadsRootsReply(JSON.stringify(roots(closed)))),
    graph: (root: string) => value(parseBeadsGraphReply(JSON.stringify(graph(root)), { directory: '/fixture', store: id, root })),
    /** One service answer. A request for another store is the conflict the contract names. */
    answer(path: string, body: string): { status: number; body: string } {
      const refuse = (status: number, error: string) => ({ status, body: JSON.stringify({ error }) });
      if (path === BEADS_ROUTES.roots) { const request = parseBeadsRootsRequest(JSON.parse(body)); return request.ok ? { status: 200, body: JSON.stringify(roots(!!request.value.closed)) } : refuse(400, 'invalid'); }
      const request = parseBeadsGraphRequest(JSON.parse(body));
      if (!request.ok) return refuse(400, 'invalid');
      if (JSON.stringify(request.value.store) !== JSON.stringify(id)) return refuse(409, 'conflict');
      return { status: 200, body: JSON.stringify(graph(request.value.root)) };
    },
  };
}
export type BeadsWorld = ReturnType<typeof beadsWorld>;

/** A small release with every state a reader meets: plain blockers, a blocker outside, inheritance, a gate, children and links that never block. */
export function releaseRows(): Row[] {
  const epic = 'app-10', group = 'app-14';
  return [
    row(epic, 'Offline mode', { issue_type: 'epic', priority: 1 }),
    row('app-11', 'Choose what is kept on the device', { parent: epic, status: 'closed', closed_at: AT }),
    row('app-12', 'Store changes made without a connection', { parent: epic, links: { blocks: 'app-11' }, assignee: 'robin', labels: ['storage'], priority: 1 }),
    row('app-13', 'Show when the app is offline', { parent: epic, status: 'in_progress', assignee: 'sam' }),
    row(group, 'Send saved changes', { parent: epic, issue_type: 'feature', links: { blocks: 'app-12' } }),
    row('app-15', 'Send in the order they were made', { parent: group }),
    row('app-16', 'Settle two changes to the same note', { parent: group, links: { blocks: 'app-15', related: 'app-13' } }),
    row('app-17', 'Limit how much is kept', { parent: epic, labels: ['storage'] }),
    row('app-18', 'Test on a slow connection', { parent: epic, links: { blocks: ['app-13', 'app-21'] } }),
    row('app-19', 'Write the help page', { parent: epic, links: { 'waits-for': group } }),
    row('app-20', 'Turn it on for everyone', { parent: epic, links: { blocks: ['app-24', 'app-18'] } }),
    row('app-21', 'Move the test servers', {}),
    row('app-22', 'Go back to the old sync', { parent: epic, links: { 'conditional-blocks': 'app-20' } }),
    row('app-23', 'Shorten the welcome tour', { parent: epic, status: 'deferred', defer_until: '2027-09-01T00:00:00Z' }),
    row('app-24', 'Approve the release', { issue_type: 'gate', await_type: 'human' }),
    row('app-25', 'Check the wording with support', { parent: epic, status: 'review' }),
    row('app-30', 'Faster search', { issue_type: 'epic' }),
    row('app-31', 'Measure the slow searches', { parent: 'app-30' }),
    row('app-32', 'Build the word list in the background', { parent: 'app-30', links: { blocks: 'app-31' } }),
    row('app-40', 'New settings page', { issue_type: 'epic', status: 'closed', closed_at: AT }),
    row('app-41', 'Group the options', { parent: 'app-40', status: 'closed', closed_at: AT }),
    row('app-50', 'Update the licence year'),
  ];
}
export const RELEASE_CUSTOM = { review: 'wip' };

/** An epic of `count` issues in ten streams; every third issue stands alone. */
/** An epic of forty issues in six steps, with four that nothing links. */
export function fortyRows(): Row[] {
  const rows = [row('app-60', 'Import from other apps', { issue_type: 'epic' })];
  for (let at = 1; at <= 40; at++) {
    const up = at > 7 && at % 9 ? [`app-60.${at - 7}`, ...(at % 3 ? [] : [`app-60.${at - 6}`])] : [];
    rows.push(row(`app-60.${at}`, `Read the ${['notes', 'folders', 'pictures', 'links', 'tags', 'dates', 'tables'][at % 7]} of format ${Math.ceil(at / 7)}`, { parent: 'app-60', links: { blocks: up }, ...(at <= 11 ? { status: 'closed', closed_at: AT } : {}) }));
  }
  return rows;
}
export function manyRows(count: number): Row[] {
  const rows = [row('big-0', 'A very large epic', { issue_type: 'epic' })];
  for (let at = 1; at < count; at++) rows.push(row(`big-${at}`, `Step ${at} of the large epic`, { parent: 'big-0', ...(at > 10 && at % 3 ? { links: { blocks: `big-${at - 10}` } } : {}), ...(at <= 40 ? { status: 'closed', closed_at: AT } : {}) }));
  return rows;
}
