import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { beadsGraphReply, beadsRootsReply, unreadBeadsReply, type BeadsReading } from '../../service/beads-model.ts';
import {
  BEADS_LIMITS, parseBdBlocked, parseBdList, parseBdReady, parseBdStatuses, parseBeadsGraphReply, parseBeadsRootsReply,
  type BdReads, type BeadsGraph, type BeadsGraphReply, type BeadsReason, type BeadsRootsReply, type BeadsStore,
} from '../../shared/beads.ts';

// From parsed reads to the two replies. Every reply built here is also read back with the interface's strict parser, so a
// reply that contradicts itself fails whatever the test looks at.

const NOW = Date.parse('2027-06-01T00:00:00Z');
const store: Extract<BeadsStore, { state: 'ready' }> = { state: 'ready', id: { token: 'A'.repeat(43), projectId: 'demo', database: 'demo' }, location: 'project', version: '1.4.2' };
const directory = '/workspace/sample';
const fixture = (name: string): string => readFileSync(new URL(`../fixtures/beads/relationships/${name}.json`, import.meta.url), 'utf8');
function value<T>(result: { ok: true; value: T } | { ok: false; reason: string }): T { assert.ok(result.ok, JSON.stringify(result)); return result.value; }
const recorded = (): BeadsReading => ({
  reads: { issues: value(parseBdList(fixture('list'))), ready: value(parseBdReady(fixture('ready'))), blocked: value(parseBdBlocked(fixture('blocked'))), statuses: value(parseBdStatuses(fixture('statuses'))) },
  reasons: [],
});

function rootsOf(reading: BeadsReading, closed = false): BeadsRootsReply {
  const reply = beadsRootsReply(store, reading, { closed }, NOW);
  assert.deepEqual(value(parseBeadsRootsReply(JSON.stringify(reply))), reply);
  return reply;
}
function graphOf(reading: BeadsReading, root: string): BeadsGraphReply {
  const reply = beadsGraphReply(store, reading, root, NOW);
  assert.deepEqual(value(parseBeadsGraphReply(JSON.stringify(reply), { directory, store: store.id, root })), reply);
  return reply;
}
function read(reply: BeadsGraphReply): BeadsGraph { assert.equal(reply.result.state, 'read', JSON.stringify(reply.completeness)); return (reply.result as Extract<BeadsGraphReply['result'], { state: 'read' }>).graph; }
const ids = (graph: BeadsGraph, outside: boolean): string[] => graph.issues.filter(issue => issue.outside === outside).map(issue => issue.id).sort();
const linksOf = (graph: BeadsGraph): string[] => graph.links.map(({ from, to, role, target }) => `${from} ${role} ${to} ${target}`).sort();
const counts = (reply: BeadsRootsReply): Record<string, [number, number, number | null]> => Object.fromEntries(reply.roots.map(root => [root.issue.id, [root.descendants, root.closed, root.ready]]));

// --- Lists built by hand -------------------------------------------------------------------------

const at = '2026-01-01T00:00:00Z';
type Link = [to: string, type?: string];
const row = (id: string, links: Link[] = [], over: object = {}): object => ({
  id, title: `Issue ${id}`, status: 'open', priority: 2, issue_type: 'task', created_at: at, updated_at: at,
  dependencies: links.map(([to, type = 'parent-child']) => ({ issue_id: id, depends_on_id: to, type, created_at: at, metadata: '{}' })), ...over,
});
const reading = (rows: object[], over: { ready?: string[] | null; blocked?: Record<string, string[]> | null; reasons?: BeadsReason[] } = {}): BeadsReading => ({
  reads: {
    issues: value(parseBdList(JSON.stringify({ schema_version: 1, data: rows }))),
    ready: over.ready === null ? null : new Set(over.ready ?? []), blocked: over.blocked === null ? null : new Map(Object.entries(over.blocked ?? {})), statuses: new Map(),
  } satisfies BdReads,
  reasons: over.reasons ?? [],
});
const epic = { issue_type: 'epic' }, done = { status: 'closed', closed_at: at };

test('roots of the recorded store: epics and parents, their counts and the single issues beside them', () => {
  const recordedReading = recorded(), reply = rootsOf(recordedReading);
  const { issues, ready } = recordedReading.reads!;
  assert.deepEqual(reply.roots.map(root => root.issue.id).sort(), ['tb-epic', 'tb-near']);
  assert.deepEqual(reply.completeness, { complete: true, reasons: [] });
  const near = reply.roots.find(root => root.issue.id === 'tb-near')!, top = reply.roots.find(root => root.issue.id === 'tb-epic')!;
  assert.deepEqual([near.descendants, near.closed, near.ready], [0, 0, 0], 'an epic without children is a root');
  assert.equal(top.descendants + 2 + reply.loose!, issues.length, 'every issue is a root, below one, or single');
  assert.equal(top.closed, issues.filter(issue => issue.statusName === 'closed').length);
  // Fewer than bd's ready list: single issues, the root itself, and what is unknown are not counted.
  assert.ok(top.ready! > 10 && top.ready! < ready!.size);
  assert.deepEqual(rootsOf(recordedReading, true).roots, []);
});

test('the recorded epic with its outside blocker, and a nested issue opened as a root', () => {
  const graph = read(graphOf(recorded(), 'tb-epic'));
  // What only a gate, a non-blocking link or nothing connects stays outside the picture; what holds something back does not.
  assert.ok(ids(graph, true).includes('tb-outside') && !ids(graph, true).includes('tb-lone') && !ids(graph, true).includes('tb-near'));
  const links = linksOf(graph);
  for (const link of ['tb-two blocks tb-a inside', 'tb-needs-outside blocks tb-outside outside', 'tb-rel other tb-outside outside', 'tb-ext blocks external:other:cap other-project', 'tb-miss blocks zz-123 not-listed', 'tb-cond conditional tb-a inside', 'tb-wait-any waits-for tb-spawn inside', 'tb-a parent tb-epic inside']) assert.ok(links.includes(link), link);

  // `tb-sub-child` waits through `tb-sub`, which lies above it, for `tb-outside`: both are named by the wait, so both are shown.
  const nested = read(graphOf(recorded(), 'tb-sub-child'));
  assert.deepEqual([ids(nested, false), ids(nested, true)], [['tb-sub-child', 'tb-sub-deep'], ['tb-outside', 'tb-sub']]);
  assert.deepEqual(linksOf(nested), ['tb-sub blocks tb-outside outside', 'tb-sub-child parent tb-sub outside', 'tb-sub-deep parent tb-sub-child inside']);
  assert.deepEqual(graphOf(recorded(), 'tb-gone').result, { state: 'root-not-listed' });
});

test('roots: listed parents only, closed roots apart, several parents, and bd\'s order', () => {
  const list = reading([
    row('z', [], epic), row('single'), row('old', [], done), row('p'), row('c1', [['p']]), row('c2', [['p']], done), row('both', [['p'], ['z']]), row('deep', [['both']]),
    row('orphan', [['missing']]), row('orphan-epic', [['external:x:y']], epic), row('shut', [], { ...epic, ...done }), row('late', [['shut']]),
  ], { ready: ['single', 'c1', 'both', 'deep', 'orphan', 'late', 'p'] });
  const open = rootsOf(list), shut = rootsOf(list, true);
  assert.deepEqual(open.roots.map(root => root.issue.id), ['z', 'p', 'orphan-epic']);
  assert.deepEqual(counts(open), { z: [2, 0, 2], p: [4, 1, 3], 'orphan-epic': [0, 0, 0] }, 'an issue with two parents counts below both, once each');
  assert.deepEqual(counts(shut), { shut: [1, 0, 1] });
  assert.deepEqual([open.loose, shut.loose], [3, 3]);
  assert.ok(open.completeness.complete && shut.completeness.complete);
});

test('parents in a circle have no root and are reported; opened directly, each issue is shown once', () => {
  const list = reading([row('r', [], epic), row('a', [['c']]), row('b', [['a']]), row('c', [['b']]), row('below', [['a']]), row('self', [['self']])], { ready: ['r'] });
  const roots = rootsOf(list);
  assert.deepEqual([roots.roots.map(root => root.issue.id), roots.loose, roots.completeness.reasons], [['r'], 0, ['parent-cycle']]);
  assert.equal(roots.roots[0]!.ready, 0, 'the reason leaves the shown states standing');
  const circle = graphOf(list, 'b');
  assert.deepEqual([ids(read(circle), false), circle.completeness.complete], [['a', 'b', 'below', 'c'], true]);
  assert.deepEqual(ids(read(graphOf(list, 'self')), false), ['self']);
  // A circle that a root leads to is listed below it: nothing is missing.
  const reached = rootsOf(reading([row('r'), row('a', [['r'], ['b']]), row('b', [['a']])]));
  assert.deepEqual([counts(reached), reached.completeness.complete], [{ r: [2, 0, 0] }, true]);
});

test('outside issues: every target of a holding link, whatever its state, and only their holding links to shown issues', () => {
  const list = reading([
    row('r', [], epic), row('in', [['r'], ['b1', 'blocks'], ['b2', 'waits-for'], ['b3', 'conditional-blocks'], ['n1', 'related']]),
    row('b1', [['up'], ['b2', 'blocks'], ['far', 'blocks'], ['in', 'related'], ['b3', 'tracks']]), row('b2', [], done), row('b3', [['in', 'blocks']]), row('n1'), row('far'), row('up', [], epic),
  ], { blocked: { in: ['b1', 'b3'], b1: ['far'], b3: ['in'] } });
  const graph = read(graphOf(list, 'r'));
  assert.deepEqual([ids(graph, false), ids(graph, true)], [['in', 'r'], ['b1', 'b2', 'b3']]);
  assert.deepEqual(linksOf(graph), [
    'b1 blocks b2 outside', 'b3 blocks in inside', 'in blocks b1 outside', 'in conditional b3 outside', 'in other n1 outside', 'in parent r inside', 'in waits-for b2 outside',
  ]);
  assert.deepEqual(graph.issues.map(issue => issue.id), ['r', 'in', 'b1', 'b2', 'b3'], 'in bd\'s order');
});

test('a wait that names an ancestor\'s date or blocker outside brings that issue in', () => {
  const list = reading([row('top', [['cause', 'blocks']]), row('mid', [['top']]), row('low', [['mid']]), row('cause'), row('dated', [], { defer_until: '2090-01-01T00:00:00Z' }), row('kid', [['dated']])], { blocked: { top: ['cause'], mid: ['top'], low: ['mid'] } });
  const low = read(graphOf(list, 'low'));
  assert.deepEqual(low.issues.find(issue => issue.id === 'low')!.readiness, { state: 'waiting', waits: [{ kind: 'blocker', issue: 'cause', through: 'top' }], waitsOmitted: 0 });
  assert.deepEqual(ids(low, true), ['cause', 'top']);
  assert.deepEqual(ids(read(graphOf(list, 'kid')), true), ['dated']);
});

test('one failed read withdraws every state and count, and its reason goes with both replies', () => {
  const rows = [row('r', [], epic), row('a', [['r']]), row('b', [['r'], ['a', 'blocks']])];
  const cases: { ready: string[] | null; blocked: Record<string, string[]> | null; reasons: BeadsReason[] }[] = [{ ready: null, blocked: null, reasons: ['command-failed'] }, { ready: ['a'], blocked: null, reasons: ['reply-shortened'] }, { ready: ['a'], blocked: { b: ['a'] }, reasons: ['request-timed-out'] }];
  for (const over of cases) {
    const list = reading(rows, over);
    const roots = rootsOf(list), graph = graphOf(list, 'r');
    assert.deepEqual([counts(roots), roots.completeness.reasons, graph.completeness.reasons], [{ r: [2, 0, null] }, over.reasons, over.reasons]);
    assert.deepEqual(graphOf(list, 'gone').result, { state: 'not-read' }, 'a missing id proves nothing then');
    for (const issue of [...read(graph).issues, roots.roots[0]!.issue]) assert.equal(issue.readiness.state, 'unknown');
  }
  // Unread state names take nothing back.
  const names = reading(rows, { ready: ['a'], blocked: { b: ['a'] }, reasons: ['statuses-unread'] });
  assert.deepEqual([counts(rootsOf(names)), graphOf(names, 'r').completeness.reasons], [{ r: [2, 0, 1] }, ['statuses-unread']]);
  assert.deepEqual(graphOf(names, 'gone').result, { state: 'root-not-listed' });
});

test('without the list, or without a store, there is nothing but the reason', () => {
  const unread: BeadsReading = { reads: null, reasons: ['store-schema-mismatch'] };
  assert.deepEqual(rootsOf(unread), { store, roots: [], loose: null, completeness: { complete: false, reasons: ['store-schema-mismatch'] } });
  assert.deepEqual(graphOf(unread, 'x').result, { state: 'not-read' });
  const refused = { state: 'refused', reason: 'version-not-tested', version: '1.3.4' } as const;
  for (const [none, reasons] of [[{ state: 'none' }, []], [refused, ['version-not-tested']]] as const) {
    const roots = unreadBeadsReply('roots', none), graph = unreadBeadsReply('graph', none);
    assert.deepEqual(value(parseBeadsRootsReply(JSON.stringify(roots))), { store: none, roots: [], loose: null, completeness: { complete: reasons.length === 0, reasons } });
    assert.deepEqual(value(parseBeadsGraphReply(JSON.stringify(graph), { directory, store: store.id, root: 'x' })), { store: none, result: { state: 'not-read' }, completeness: roots.completeness });
  }
});

test('hostile ids and text stay data', () => {
  const names = ['__proto__', 'constructor', '--json', 'a b\n\u202e', '../../x', '$(id)'];
  const list = reading([...names.map((name, index) => row(name, index === 0 ? [] : [[names[index - 1]!]], { title: 'T\u0000\u202e'.repeat(300) }))], { ready: names });
  const roots = rootsOf(list);
  assert.deepEqual(roots.roots.map(root => [root.issue.id, root.descendants, root.ready]), [['__proto__', 5, 5]]);
  assert.deepEqual(read(graphOf(list, 'constructor')).issues.map(issue => issue.id), names.slice(1));
});

test('limits: 500 issues in a graph with the outside ones, 500 roots, and a reply that does not fit is withheld whole', () => {
  const { issuesPerRoot, rootsPerReply } = BEADS_LIMITS;
  const wide = (children: number, blockers: number): BeadsReading => reading([
    row('r', [], epic), ...Array.from({ length: children }, (_, i) => row(`c${i}`, [['r'], ...(i < blockers ? [[`b${i}`, 'blocks'] as Link] : [])])), ...Array.from({ length: blockers }, (_, i) => row(`b${i}`)),
  ]);
  assert.equal(read(graphOf(wide(issuesPerRoot - 1, 0), 'r')).issues.length, issuesPerRoot);
  assert.equal(read(graphOf(wide(issuesPerRoot - 11, 10), 'r')).issues.length, issuesPerRoot);
  for (const list of [wide(issuesPerRoot, 0), wide(issuesPerRoot - 10, 10)]) {
    const reply = graphOf(list, 'r');
    assert.deepEqual([reply.result, reply.completeness.reasons], [{ state: 'not-read' }, ['root-too-large']]);
  }

  const epics = (count: number, over: object = {}): BeadsReading => reading([row('single'), ...Array.from({ length: count }, (_, i) => row(`e${i}`, [], { ...epic, ...over }))]);
  assert.ok(rootsOf(epics(rootsPerReply)).completeness.complete);
  const many = rootsOf(epics(rootsPerReply + 1));
  assert.deepEqual([many.roots.length, many.roots[0]!.issue.id, many.loose, many.completeness.reasons], [rootsPerReply, 'e0', 1, ['too-many-roots']]);

  const long = { title: '界'.repeat(256), labels: Array.from({ length: 20 }, (_, i) => `${i}`.padEnd(64, '界')) };
  const heavyRoots = rootsOf(epics(200, long));
  assert.deepEqual([heavyRoots.roots, heavyRoots.loose, heavyRoots.completeness.reasons], [[], 1, ['reply-too-large']]);
  const heavy = graphOf(reading([row('r', [], epic), ...Array.from({ length: 200 }, (_, i) => row(`c${i}`, [['r']], long))]), 'r');
  assert.deepEqual([heavy.result, heavy.completeness.reasons], [{ state: 'not-read' }, ['reply-too-large']]);
});

test('10,000 issues in the worst shapes: no deep recursion and no quadratic work', () => {
  const n = BEADS_LIMITS.issuesPerStore, numbers = Array.from({ length: n }, (_, i) => i);
  const shapes: Record<string, object[]> = {
    chain: numbers.map(i => row(`i${i}`, i ? [[`i${i - 1}`]] : [])),
    circle: numbers.map(i => row(`i${i}`, [[`i${(i + n - 1) % n}`]])),
    wide: numbers.map(i => row(`i${i}`, i ? [['i0']] : [])),
    pairs: numbers.map(i => row(`i${i}`, i % 2 ? [[`i${i - 1}`]] : [])),
    // 500 roots that all lead to the same long chain, and a root blocked by half the store with the other half below it.
    shared: numbers.map(i => row(`i${i}`, i < 500 ? [] : i === 500 ? numbers.slice(0, 500).map(r => [`i${r}`] as Link) : [[`i${i - 1}`]])),
  };
  for (const [name, rows] of Object.entries(shapes)) {
    const list = reading(rows, { ready: numbers.map(i => `i${i}`) });
    const begin = performance.now();
    const roots = rootsOf(list);
    const graph = graphOf(list, 'i0');
    const took = performance.now() - begin;
    // Tens of milliseconds here; the bound only has to tell linear work from quadratic work on a slow machine.
    assert.ok(took < 5000, `${name}: ${took} ms`);
    assert.equal(graph.result.state, name === 'pairs' ? 'read' : 'not-read', name);
    if (name === 'circle') assert.deepEqual([roots.roots, roots.completeness.reasons], [[], ['parent-cycle']]);
    else if (name === 'shared') assert.deepEqual([roots.roots.length, roots.roots[499]!.descendants, roots.roots[499]!.ready], [500, n - 500, n - 500]);
    else if (name !== 'pairs') assert.deepEqual([roots.roots[0]!.descendants, roots.roots[0]!.ready], [n - 1, n - 1]);
  }
});
