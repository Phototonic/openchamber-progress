import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LIMITS } from '../../shared/progress.ts';
import { findForbiddenKeys, type WireHasNoCanonicalPath } from '../../shared/openspec.ts';
import {
  BEADS_COMMANDS, BEADS_COVERAGE_REASONS, BEADS_ENVIRONMENT, BEADS_FLAG_REVISION, BEADS_FORBIDDEN_REPLY_KEYS, BEADS_HEALTH_FLAG, BEADS_LIMITS, BEADS_LIMIT_OF,
  BEADS_REASONS, BEADS_REFUSAL_CODES, BEADS_ROUTES, BEADS_TESTED_RELEASES, BEADS_UNKNOWN_REASONS,
  beadsCompleteness, beadsEnabled, beadsIdLabel, beadsIssueKey, beadsReplyFits, checkBdVersion, classifyBeads, isBeadsDatabaseName, isBeadsIssueId, isBeadsProjectId,
  isBeadsRelease, isBeadsSkippedFileName, isBeadsStoreFileName, isOtherProjectRef, parseBdBlocked, parseBdList, parseBdReady, parseBdStatuses, parseBdVersion,
  parseBeadsGraphReply, parseBeadsGraphRequest, parseBeadsMetadata, parseBeadsRootsReply, parseBeadsRootsRequest, withdrawsReadiness,
  type BdIssue, type BdReads, type BeadsGraphReply, type BeadsGraphRequest, type BeadsIssue, type BeadsReadiness, type BeadsReplies, type BeadsRootsReply, type BeadsWait,
} from '../../shared/beads.ts';

const fixture = (name: string): string => readFileSync(new URL(`../fixtures/beads/relationships/${name}.json`, import.meta.url), 'utf8');
function value<T>(result: { ok: true; value: T } | { ok: false; reason: string }): T { assert.ok(result.ok, JSON.stringify(result)); return result.value; }
const NOW = Date.parse('2027-06-01T00:00:00Z');
const read = (): BdReads => ({
  issues: value(parseBdList(fixture('list'))), ready: value(parseBdReady(fixture('ready'))),
  blocked: value(parseBdBlocked(fixture('blocked'))), statuses: value(parseBdStatuses(fixture('statuses'))),
});

// --- bd replies built by hand, for what no real store gives ------------------------------------

const envelope = (data: unknown, more: object = {}): string => JSON.stringify({ schema_version: 1, data, ...more });
const at = '2026-01-01T00:00:00Z';
const row = (id: string, over: object = {}) => ({ id, title: `Issue ${id}`, status: 'open', priority: 2, issue_type: 'task', created_at: at, updated_at: at, ...over });
const link = (from: string, to: string, type = 'blocks', metadata = '{}') => ({ issue_id: from, depends_on_id: to, type, created_at: at, metadata });
const rows = (...list: unknown[]): BdIssue[] => value(parseBdList(envelope(list)));
function states(list: unknown[], ready: string[], blocked: Record<string, string[]> = {}, over: Partial<BdReads> = {}): (id: string) => BeadsReadiness | undefined {
  const map = classifyBeads({ issues: rows(...list), ready: new Set(ready), blocked: new Map(Object.entries(blocked)), statuses: null, ...over }, NOW);
  return id => map.get(id);
}
const waiting = (...waits: BeadsWait[]): BeadsReadiness => ({ state: 'waiting', waits, waitsOmitted: 0 });
const unknown = (reason: (typeof BEADS_UNKNOWN_REASONS)[number], issue: string | null = null, through: string | null = null): BeadsReadiness => ({ state: 'unknown', reason, issue, through });
const blocker = (issue: string, through: string | null = null): BeadsWait => ({ kind: 'blocker', issue, through });
const ready: BeadsReadiness = { state: 'ready' };

test('fixed values: limits, releases, commands, environment, codes and the health flag', () => {
  assert.ok(BEADS_LIMITS.replyBytes < LIMITS.responseBytes);
  assert.deepEqual([...BEADS_TESTED_RELEASES], ['1.4.0', '1.4.1', '1.4.2']);
  for (const version of ['1.3.4', '1.4.3', '1.4', 'v1.4.2', '1.4.2-rc.1', '01.4.2', '1.4.2\n', 142, null]) assert.equal(isBeadsRelease(version), false, String(version));
  for (const [name, args] of Object.entries(BEADS_COMMANDS)) if (name !== 'version') assert.equal(args[0], '--readonly', name);
  assert.equal(BEADS_ENVIRONMENT.BD_JSON_ENVELOPE, '1');
  assert.equal(new Set(BEADS_REASONS).size, BEADS_REASONS.length);
  assert.equal(new Set(BEADS_REFUSAL_CODES).size, BEADS_REFUSAL_CODES.length);
  for (const [reason, limit] of Object.entries(BEADS_LIMIT_OF)) assert.ok((BEADS_REASONS as readonly string[]).includes(reason) && limit in BEADS_LIMITS, reason);
  assert.deepEqual(BEADS_REASONS.filter(reason => !withdrawsReadiness(reason)), [...BEADS_COVERAGE_REASONS]);
  assert.equal(BEADS_HEALTH_FLAG, 'beadsIssues');
  assert.equal(beadsEnabled({ beadsIssues: BEADS_FLAG_REVISION }), true);
  for (const health of [null, undefined, {}, { beadsIssues: true }, { beadsIssues: 2 }, { beadsIssues: '1' }]) assert.equal(beadsEnabled(health), false);
  assert.deepEqual(beadsCompleteness(['reply-shortened', 'reply-shortened']), { complete: false, reasons: ['reply-shortened'] });
  assert.deepEqual(beadsCompleteness(), { complete: true, reasons: [] });
});

test('the contract text names every code, route and command', () => {
  const doc = readFileSync(new URL('../../docs/contracts.md', import.meta.url), 'utf8');
  const section = doc.slice(doc.indexOf('\n## Beads issue reading'), doc.indexOf('\n## Turn observation'));
  for (const code of [...BEADS_REASONS, ...BEADS_UNKNOWN_REASONS, ...BEADS_REFUSAL_CODES, ...Object.values(BEADS_ROUTES)]) assert.ok(section.includes(`\`${code}\``), code);
  for (const args of Object.values(BEADS_COMMANDS)) assert.ok(section.includes(`\nbd ${args.join(' ')}\n`), args.join(' '));
});

/** Every row of the support table in docs/contracts.md, as bd 1.4.2 answered it. */
const EXPECTED: Record<string, BeadsReadiness> = {
  // Two prerequisites; a reopened, a closed and an outside blocker; a deleted one leaves no link.
  'tb-two': waiting(blocker('tb-a'), blocker('tb-b')), 'tb-after-reopened': waiting(blocker('tb-reopened')), 'tb-after-done': ready,
  'tb-needs-outside': waiting(blocker('tb-outside')), 'tb-after-gone': ready,
  // Inherited: bd names only the parent; the wait names the cause and the ancestor that carries it.
  'tb-sub': waiting(blocker('tb-outside')), 'tb-sub-child': waiting(blocker('tb-outside', 'tb-sub')), 'tb-sub-deep': waiting(blocker('tb-outside', 'tb-sub')),
  // Links that never block, and nesting.
  'tb-rel': ready, 'tb-rlt': ready, 'tb-trk': ready, 'tb-epic': ready, 'tb-a': ready,
  // Children of a spawner: none closed, one of two closed, all closed.
  'tb-wait-all': waiting({ kind: 'children', issue: 'tb-spawn', children: 'all', through: null }), 'tb-wait-any': waiting({ kind: 'children', issue: 'tb-spawn', children: 'any', through: null }),
  'tb-wait-all2': waiting({ kind: 'children', issue: 'tb-spawn2', children: 'all', through: null }), 'tb-wait-any2': ready, 'tb-wait-all3': ready,
  // Conditional: blocked and freed look the same to the docs' "only if A fails", so neither is repeated.
  'tb-cond': unknown('conditional-link', 'tb-a'), 'tb-cond2': unknown('conditional-link', 'tb-done'),
  'tb-claimed': { state: 'in-progress' }, 'tb-after-claimed': waiting(blocker('tb-claimed')), 'tb-wblk': { state: 'in-progress' }, 'tb-done': { state: 'closed' },
  // Dates.
  'tb-deferred': waiting({ kind: 'deferred', until: null, through: null }), 'tb-deferred-date': waiting({ kind: 'deferred', until: '2098-12-31T13:00:00.000Z', through: null }),
  'tb-past': unknown('wake-date-passed'), 'tb-late-child': waiting({ kind: 'deferred', until: '2098-12-31T13:00:00.000Z', through: 'tb-late' }), 'tb-late-deep': ready,
  // Gates: a person, a timer that ran out, a timer still running, and the gate itself.
  'tb-human': waiting({ kind: 'gate', issue: 'tb-3eu', gate: 'human', expired: false, through: null }),
  'tb-timer': waiting({ kind: 'gate', issue: 'tb-tao', gate: 'timer', expired: true, through: null }),
  'tb-timer2': waiting({ kind: 'gate', issue: 'tb-o02', gate: 'timer', expired: false, through: null }),
  'tb-3eu': { state: 'not-offered' }, 'tb-mol': { state: 'not-offered' },
  // Status names, built in and the project's own. A finished-sounding custom one still blocks.
  'tb-pin': { state: 'held', category: 'frozen' }, 'tb-after-pin': ready, 'tb-st-blocked': { state: 'held', category: 'wip' }, 'tb-st-hooked': { state: 'held', category: 'wip' },
  'tb-st-review': { state: 'held', category: 'wip' }, 'tb-st-parked': { state: 'held', category: 'frozen' }, 'tb-st-shipped': { state: 'held', category: 'done' },
  'tb-st-triage': ready, 'tb-after-shipped': waiting(blocker('tb-st-shipped')),
  // Another project and an id that is not listed, and their children, which bd calls ready.
  'tb-ext': unknown('blocker-in-other-project', 'external:other:cap'), 'tb-extp-child': unknown('blocker-in-other-project', 'external:other:cap', 'tb-extp'),
  'tb-miss': unknown('blocker-not-listed', 'zz-123'), 'tb-missp-child': unknown('blocker-not-listed', 'zz-9', 'tb-missp'),
};

test('every row of the support table has its state and reason', () => {
  const reads = read(), found = classifyBeads(reads, NOW);
  assert.equal(found.size, reads.issues.length);
  for (const [id, state] of Object.entries(EXPECTED)) assert.deepEqual(found.get(id), state, id);
  // Ready appears only where bd said it.
  for (const [id, state] of found) if (state.state === 'ready') assert.ok(reads.ready!.has(id), id);
  assert.deepEqual([...found.values()].filter(state => state.state === 'unknown' && ['unexplained', 'ready-contradicted', 'blocked-contradicted', 'status-unknown'].includes(state.reason)), []);
});

test('the list keeps bd’s own words and link types', () => {
  const byId = new Map(read().issues.map(issue => [issue.facts.id, issue]));
  const { facts, links } = byId.get('tb-a')!;
  assert.deepEqual([facts.assignee, facts.labels, facts.priority, facts.type, facts.parent], [{ text: 'alice' }, [{ text: 'api' }, { text: 'core' }], 1, { text: 'task' }, 'tb-epic']);
  assert.deepEqual(links.map(({ to, role }) => [to, role]), [['tb-epic', 'parent']]);
  assert.deepEqual(byId.get('tb-rel')!.links.filter(l => l.role === 'other').map(l => l.type.text).sort(), ['discovered-from', 'related']);
  assert.deepEqual(byId.get('tb-wait-any')!.links.find(l => l.role === 'waits-for')!.children, 'any');
  assert.deepEqual(byId.get('tb-3eu')!.facts.gate, { kind: 'human', awaits: { text: 'human' }, expiresAt: null });
  assert.equal(byId.get('tb-st-review')!.facts.status.text, 'review');
});

test('a failed ready or blocked read withdraws every state; a failed state-name read does not', () => {
  for (const over of [{ ready: null }, { blocked: null }]) {
    for (const state of classifyBeads({ ...read(), ...over }, NOW).values()) assert.deepEqual(state, unknown('not-read'));
  }
  const found = classifyBeads({ ...read(), statuses: null }, NOW);
  assert.deepEqual(found.get('tb-st-review'), unknown('status-unknown'));
  assert.deepEqual(found.get('tb-st-triage'), ready);
  assert.deepEqual(found.get('tb-st-blocked'), { state: 'held', category: 'wip' });
});

test('a wrong "ready" is never repeated: open blockers, blocked parents, dates and children speak against it', () => {
  const child = (id: string, parent: string, over: object = {}) => row(id, { dependencies: [link(id, parent, 'parent-child')], ...over });
  assert.deepEqual(states([row('x-1'), row('x-2', { dependencies: [link('x-2', 'x-1')] })], ['x-1', 'x-2'])('x-2'), unknown('ready-contradicted', 'x-1'));
  assert.deepEqual(states([row('x-1')], ['x-1'], { 'x-1': ['x-9'] })('x-1'), unknown('ready-contradicted'));
  assert.deepEqual(states([row('x-1', { defer_until: '2090-01-01T00:00:00Z' })], ['x-1'])('x-1'), unknown('ready-contradicted'));
  assert.deepEqual(states([row('x-1', { status: 'blocked' })], ['x-1'])('x-1'), unknown('ready-contradicted'));
  // A blocked parent holds back every open descendant; a closed one in between ends it.
  const family = [row('b'), row('p', { dependencies: [link('p', 'b')] }), child('c', 'p'), child('d', 'c'), child('k', 'p', { status: 'closed' }), child('e', 'k')];
  const found = states(family, ['b', 'c', 'd', 'e'], { p: ['b'] });
  assert.deepEqual(found('c'), unknown('ready-contradicted', 'b', 'p'));
  assert.deepEqual(found('d'), unknown('ready-contradicted', 'b', 'p'));
  assert.deepEqual(found('e'), ready);
  // waits-for: an open spawner without open children is fine, unless the link also blocks on the spawner.
  const spawn = (meta: string, kids: object[]) => states([row('s'), ...kids, row('w', { dependencies: [link('w', 's', 'waits-for', meta)] })], ['s', 'w'])('w');
  assert.deepEqual(spawn('{}', []), ready);
  assert.deepEqual(spawn('{"also_blocks":true}', []), unknown('ready-contradicted', 's'));
  assert.deepEqual(spawn('{}', [child('s1', 's')]), unknown('ready-contradicted', 's'));
  assert.deepEqual(spawn('{"gate":"any-children"}', [child('s1', 's'), child('s2', 's', { status: 'closed' })]), ready);
  assert.deepEqual(spawn('not json', [child('s1', 's'), child('s2', 's', { status: 'closed' })]), unknown('ready-contradicted', 's'));
});

test('waits-for is judged by the children, and by the spawner only when the link also blocks on it', () => {
  const file = (name: string): string => readFileSync(new URL(`../fixtures/beads/waits-for/${name}.json`, import.meta.url), 'utf8');
  const found = classifyBeads({ issues: value(parseBdList(file('list'))), ready: value(parseBdReady(file('ready'))), blocked: value(parseBdBlocked(file('blocked'))), statuses: null }, NOW);
  const kids = (issue: string, children: 'all' | 'any' = 'all', through: string | null = null): BeadsWait => ({ kind: 'children', issue, children, through });
  const expected: Record<string, BeadsReadiness> = {
    // bd never names a closed or pinned spawner: it leaves the issue out of both lists, or names its parent, even a ready one.
    'wf-alone-closed': waiting(kids('wf-closed')), 'wf-alone-pinned': waiting(kids('wf-pinned')), 'wf-nested-closed': waiting(kids('wf-closed')), 'wf-nested-pinned': waiting(kids('wf-pinned')),
    'wf-below-closed': waiting(kids('wf-closed', 'all', 'wf-alone-closed')), 'wf-deep-pinned': waiting(kids('wf-pinned', 'all', 'wf-alone-pinned')),
    'wf-also-bare': waiting(blocker('wf-bare')), 'wf-also-full': waiting(blocker('wf-full'), kids('wf-full')), 'wf-also-any': waiting(blocker('wf-mixed')), 'wf-also-closed': waiting(kids('wf-closed')),
    'wf-below-also': waiting(blocker('wf-full', 'wf-also-full'), kids('wf-full', 'all', 'wf-also-full')),
    // bd names an open spawner without children although the parent is what blocks. Own causes come before inherited ones.
    'wf-idle': waiting(blocker('wf-x', 'wf-p')), 'wf-below-idle': waiting(blocker('wf-x', 'wf-p')), 'wf-both': waiting(kids('wf-closed')),
    'wf-top': ready, 'wf-closed-kid': ready,
  };
  for (const [id, state] of Object.entries(expected)) assert.deepEqual(found.get(id), state, id);
});

test('bd names a parent or a spawner and the list shows no cause there', () => {
  const nested = (id: string, parent: string) => row(id, { dependencies: [link(id, parent, 'parent-child')] });
  assert.deepEqual(states([row('p'), nested('c', 'p')], ['p'], { c: ['p'] })('c'), unknown('blocked-contradicted', 'p'));
  // Children bd hides can still hold it: its own answer stands.
  const waiter = row('w', { dependencies: [link('w', 's', 'waits-for')] });
  assert.deepEqual(states([row('s'), waiter, nested('c', 'w')], ['s'], { w: ['s'], c: ['w'] })('c'), waiting({ kind: 'children', issue: 's', children: 'all', through: 'w' }));
  assert.deepEqual(states([row('s', { status: 'closed' }), waiter], [])('w'), unknown('unexplained'));
});

test('a block that the list does not explain is not dressed up', () => {
  assert.deepEqual(states([row('x-1')], [], { 'x-1': ['x-7'] })('x-1'), unknown('blocked-contradicted', 'x-7'));
  assert.deepEqual(states([row('x-1', { status: 'closed' }), row('x-2', { dependencies: [link('x-2', 'x-1')] })], [], { 'x-2': ['x-1'] })('x-2'), unknown('blocked-contradicted', 'x-1'));
  assert.deepEqual(states([row('x-1')], [])('x-1'), unknown('unexplained'));
  assert.deepEqual(states([row('x-1', { defer_until: '2026-05-01T00:00:00Z' })], [])('x-1'), unknown('wake-date-passed'));
  // bd blocks on an issue it does not list (a wisp, say): its own answer stands, with the id.
  assert.deepEqual(states([row('x-2', { dependencies: [link('x-2', 'x-hidden')] })], [], { 'x-2': ['x-hidden'] })('x-2'), waiting(blocker('x-hidden')));
  assert.deepEqual(states([row('c', { dependencies: [link('c', 'hidden', 'parent-child')] })], [], { c: ['hidden'] })('c'), waiting({ kind: 'parent', through: 'hidden' }));
  // One local blocker is enough to know that it waits, whatever the other project did.
  assert.deepEqual(states([row('a'), row('x', { dependencies: [link('x', 'external:o:c'), link('x', 'a')] })], ['a'], { x: ['external:o:c', 'a'] })('x'), waiting({ kind: 'other-project', issue: 'external:o:c', through: null }, blocker('a')));
  // A conditional link anywhere on the carrier leaves the inherited wait unproven too.
  assert.deepEqual(states([row('a'), row('p', { dependencies: [link('p', 'a', 'conditional-blocks')] }), row('c', { dependencies: [link('c', 'p', 'parent-child')] })], ['a'], { p: ['a'], c: ['p'] })('c'), unknown('conditional-link', 'a', 'p'));
  const many = Array.from({ length: 60 }, (_, i) => `b-${i}`);
  const crowded = states([...many.map(id => row(id)), row('x', { dependencies: many.map(id => link('x', id)) })], many, { x: many })('x');
  assert.ok(crowded?.state === 'waiting' && crowded.waits.length === BEADS_LIMITS.waitsPerIssue && crowded.waitsOmitted === 10);
});

test('circles of parents and of blockers end, and claim nothing', () => {
  const nested = (id: string, parent: string) => row(id, { dependencies: [link(id, parent, 'parent-child')] });
  const loop = [nested('a', 'b'), nested('b', 'c'), nested('c', 'a'), nested('self', 'self')];
  assert.deepEqual(states(loop, [], { a: ['b'], b: ['c'], c: ['a'], self: ['self'] })('a'), waiting({ kind: 'parent', through: 'b' }));
  assert.deepEqual(states(loop, ['a', 'b', 'c', 'self'])('self'), ready);
  const doubtful = [row('a', { dependencies: [link('a', 'b', 'parent-child'), link('a', 'gone')] }), nested('b', 'a')];
  assert.deepEqual(states(doubtful, ['a', 'b'])('b'), unknown('blocker-not-listed', 'gone', 'a'));
  const mutual = [row('a', { dependencies: [link('a', 'b')] }), row('b', { dependencies: [link('b', 'a')] })];
  assert.deepEqual(states(mutual, [], { a: ['b'], b: ['a'] })('a'), waiting(blocker('b')));
  const depth = 9_000, chain = Array.from({ length: depth }, (_, i) => i === 0 ? row('n-0', { dependencies: [link('n-0', 'gone')] }) : nested(`n-${i}`, `n-${i - 1}`));
  assert.deepEqual(states(chain, chain.map(r => r.id))(`n-${depth - 1}`), unknown('blocker-not-listed', 'gone', 'n-0'));
});

test('hostile ids are data: compared exactly, never an option, a key or a prototype', () => {
  const ids = ['--json', '__proto__', 'constructor', 'toString', 'demo-$(x)', 'demo-../../e', 'demo-x y', 'demo-\u202egnp', 'demo-\n1', '\u{1F600}'.repeat(255)];
  const list = ids.map((id, i) => row(id, i > 0 ? { dependencies: [link(id, ids[i - 1]!)] } : {}));
  const found = classifyBeads({
    issues: rows(...list), ready: value(parseBdReady(envelope([row('--json')]))), statuses: value(parseBdStatuses(envelope({ built_in_statuses: [] }))),
    blocked: value(parseBdBlocked(envelope(ids.slice(1).map((id, i) => ({ id, blocked_by: [ids[i]], blocked_by_count: 1 }))))),
  }, NOW);
  assert.deepEqual(found.get('--json'), ready);
  ids.slice(1).forEach((id, i) => assert.deepEqual(found.get(id), waiting(blocker(ids[i]!)), JSON.stringify(id)));
  assert.equal(({} as Record<string, unknown>).polluted, undefined);
  for (const id of ids) assert.doesNotMatch(beadsIdLabel(id).text, /[\p{Cc}\p{Cf}]/u);
  for (const bad of ['', 'x'.repeat(256), '\u{1F600}'.repeat(256), 'a\ud800', '\udc00b', 5, null, undefined, {}, ['a']]) assert.equal(isBeadsIssueId(bad), false, JSON.stringify(bad)?.slice(0, 40));
  // Names that look like object members are unknown names, not categories or roles.
  assert.deepEqual(states([row('x', { status: 'constructor' })], [])('x'), unknown('status-unknown'));
  assert.equal(rows(row('x', { dependencies: [link('x', 'y', '__proto__')] }))[0]!.links[0]!.role, 'other');
  assert.equal(isOtherProjectRef('external:a:b'), true);
  assert.equal(isOtherProjectRef('demo-external:a'), false);
  const store = { token: 'a'.repeat(16), projectId: 'p', database: 'd' };
  assert.notEqual(beadsIssueKey('me', store, 'a","b'), beadsIssueKey('me","a', store, 'b'));
  assert.notEqual(beadsIssueKey('me', store, 'a'), beadsIssueKey('me', { ...store, token: 'b'.repeat(16) }, 'a'));
});

test('text is cleaned and capped, and says so', () => {
  const [issue] = rows(row('x', { title: `a\u202eb${'t'.repeat(400)}`, assignee: 'eve\u0000', labels: Array.from({ length: 25 }, (_, i) => `l${i}`), description: '/home/someone/secret', source_system: 'x' }));
  const { facts } = issue!;
  assert.equal(facts.title.text.length, 256);
  assert.deepEqual([facts.title.shortened, facts.title.altered, facts.title.text.startsWith('a bt')], [true, true, true]);
  assert.deepEqual(facts.assignee, { text: 'eve ', altered: true });
  assert.deepEqual([facts.labels.length, facts.labelsOmitted], [20, 5]);
  assert.doesNotMatch(JSON.stringify(issue), /secret|source_system/);
});

test('bd replies: envelope, shortened, error and size refusals', () => {
  // As bd 1.4.2 gave them: a shortened reply and an error on stdout with a success-shaped envelope.
  assert.deepEqual(parseBdReady(envelope([row('demo-a'), row('demo-b')], { pagination: { returned: 2, total: 17, truncated: true } })), { ok: false, reason: 'reply-shortened' });
  assert.deepEqual(parseBdList(envelope({ error: 'no issues found matching the provided IDs', hint: 'x' })), { ok: false, reason: 'command-failed' });
  for (const pagination of [{ returned: 1, total: 2, truncated: false }, 'all', null]) assert.deepEqual(parseBdReady(envelope([], { pagination })), { ok: false, reason: 'reply-shortened' });
  assert.deepEqual(value(parseBdList(envelope([]))), []);
  for (const text of ['', 'null', '[]', '{}', '"x"', JSON.stringify([row('a')]), JSON.stringify({ schema_version: 2, data: [] }), JSON.stringify({ schema_version: 1 }), envelope(null), envelope({}), `${envelope([])}x`, '['.repeat(200_000)]) {
    assert.deepEqual(parseBdList(text), { ok: false, reason: 'reply-unusable' }, text.slice(0, 40));
  }
  assert.deepEqual(parseBdList(' '.repeat(BEADS_LIMITS.commandOutputBytes + 1)), { ok: false, reason: 'output-too-large' });
  assert.deepEqual(parseBdList('é'.repeat(BEADS_LIMITS.commandOutputBytes / 2 + 1)), { ok: false, reason: 'output-too-large' });
  const over = envelope(Array.from({ length: BEADS_LIMITS.issuesPerStore + 1 }, (_, i) => ({ id: `n-${i}` })));
  for (const parse of [parseBdList, parseBdReady, parseBdBlocked]) assert.deepEqual(parse(over), { ok: false, reason: 'too-many-issues' });
});

test('one bad row makes the whole reply unusable, so no issue is silently missing', () => {
  const bad: object[] = [
    row('', {}), row('a', { id: 5 }), row('a', { title: null }), row('a', { status: '' }), row('a', { status: ['open'] }), row('a', { priority: '1' }), row('a', { priority: -1 }), row('a', { priority: 1e9 }),
    row('a', { created_at: 'yesterday' }), row('a', { created_at: '2026-13-45T00:00:00Z' }), row('a', { defer_until: 5 }), row('a', { labels: 'x' }), row('a', { labels: [1] }), row('a', { assignee: {} }), row('a', { pinned: 'yes' }),
    row('a', { dependencies: {} }), row('a', { dependencies: [null] }), row('a', { dependencies: [link('b', 'c')] }), row('a', { dependencies: [link('a', '')] }), row('a', { dependencies: [link('a', 'b'), link('a', 'b')] }),
    row('a', { dependencies: [{ ...link('a', 'b', 'waits-for'), metadata: { gate: 'any-children' } }] }), row('a', { issue_type: 'gate', timeout: -1 }), row('a', { issue_type: 'gate', timeout: '1s' }),
  ];
  for (const entry of bad) assert.deepEqual(parseBdList(envelope([row('fine'), entry])), { ok: false, reason: 'reply-unusable' }, JSON.stringify(entry));
  for (const parse of [parseBdList, parseBdReady]) assert.equal(parse(envelope([row('a'), row('a')])).ok, false);
  for (const entry of [{ id: 'a' }, { id: 'a', blocked_by: [], blocked_by_count: 0 }, { id: 'a', blocked_by: ['b'], blocked_by_count: 2 }, { id: 'a', blocked_by: [1], blocked_by_count: 1 }, { id: 'a', blocked_by: null, blocked_by_count: 0 }]) {
    assert.equal(parseBdBlocked(envelope([entry])).ok, false, JSON.stringify(entry));
  }
  // An absurd timer is a gate without an end, not a crash.
  assert.equal(rows(row('g', { issue_type: 'gate', await_type: 'timer', timeout: 1e300 }))[0]!.facts.gate!.expiresAt, null);
  for (const data of [null, [], { built_in_statuses: 'x' }, { built_in_statuses: [], custom_statuses: [{ name: 'x' }] }]) assert.equal(parseBdStatuses(envelope(data)).ok, false);
  const names = value(parseBdStatuses(envelope({ built_in_statuses: [], custom_statuses: [{ name: 'open', category: 'frozen' }, { name: 'odd', category: 'later' }] })));
  assert.deepEqual([names.get('open'), names.get('odd'), names.get('valueOf')], ['active', 'unspecified', undefined]);
});

test('the version check names one refusal', () => {
  assert.deepEqual(checkBdVersion(parseBdVersion(fixture('version'))), { ok: true, version: '1.4.2' });
  const check = (data: unknown) => checkBdVersion(parseBdVersion(envelope(data)));
  assert.deepEqual(check({ version: '1.3.4', latest_schema_migration: 66 }), { ok: false, reason: 'version-not-tested', version: '1.3.4' });
  assert.deepEqual(check({ version: '1.4.2-dev', latest_schema_migration: 74 }), { ok: false, reason: 'version-not-plain', version: null });
  assert.deepEqual(check({ version: '1.4.2', latest_schema_migration: 75 }), { ok: false, reason: 'schema-not-tested', version: null });
  // As the real programs answer: 1.4.0 names no schema, 1.4.1 and 1.4.2 do.
  assert.deepEqual(check({ version: '1.4.0', branch: 'HEAD', build: '98652e20e' }), { ok: true, version: '1.4.0' });
  assert.deepEqual(check({ version: '1.4.0', latest_schema_migration: 75 }), { ok: false, reason: 'schema-not-tested', version: null });
  for (const data of [null, {}, { version: 1, latest_schema_migration: 74 }, { version: '1.4.1' }, { version: '1.4.0', latest_schema_migration: null }, { version: '1.4.2' }, { error: '/home/someone/x' }]) assert.deepEqual(check(data), { ok: false, reason: 'version-check-failed', version: null });
});

test('the metadata file decides what may be read, and names that could be paths are refused', () => {
  const meta = { database: 'dolt', backend: 'dolt', dolt_mode: 'embedded', dolt_database: 'demo', project_id: '00000000-0000-4000-8000-000000000001' };
  const parse = (over: object) => parseBeadsMetadata(JSON.stringify({ ...meta, ...over }));
  assert.deepEqual(parse({}), { ok: true, value: { projectId: meta.project_id, database: 'demo' } });
  for (const over of [{ dolt_mode: 'server' }, { dolt_mode: undefined }, { dolt_mode: 'Embedded' }, { backend: 'postgres' }]) assert.deepEqual(parse(over), { ok: false, reason: 'store-not-embedded' });
  for (const name of ['', '..', '../x', 'a/b', 'a\\b', 'a.b', '-x', 'NUL', 'com1', 'x'.repeat(65), 5, undefined]) assert.deepEqual(parse({ dolt_database: name }), { ok: false, reason: 'database-name-refused' }, String(name));
  for (const id of ['', 'a b', '/x', 'x'.repeat(65), null]) assert.deepEqual(parse({ project_id: id }), { ok: false, reason: 'metadata-unusable' });
  for (const text of ['', '[]', 'null', '{', `{"x":"${'x'.repeat(BEADS_LIMITS.metadataBytes)}"}`]) assert.deepEqual(parseBeadsMetadata(text), { ok: false, reason: 'metadata-unusable' });
  assert.equal(isBeadsDatabaseName('demo_x-1') && isBeadsProjectId(meta.project_id), true);
  for (const name of ['manifest', 'v'.repeat(32), `${'0'.repeat(32)}.darc`]) assert.equal(isBeadsStoreFileName(name), true, name);
  for (const name of ['LOCK', 'journal.idx', 'w'.repeat(32), 'v'.repeat(31), `${'v'.repeat(32)}\n`, '../manifest', '.env', 'config.yaml', 'nbs_manifest_309253591']) assert.equal(isBeadsStoreFileName(name), false, name);
  for (const name of ['LOCK', 'journal.idx', 'nbs_manifest_309253591', '.DS_Store', '._manifest', '._.DS_Store', `._${'v'.repeat(253)}`]) assert.equal(isBeadsSkippedFileName(name), true, name);
  for (const name of ['manifest', 'nbs_', 'hooks', 'LOCK2', '._', '.DS_Store2', '.ds_store', '.env', '._a/b', '._a\\b', '._a\n', `._${'v'.repeat(254)}`]) assert.equal(isBeadsSkippedFileName(name), false, name);
});

const STORE = { token: 't'.repeat(43), projectId: '00000000-0000-4000-8000-000000000001', database: 'tb' };

test('requests: exact keys, absolute folders, a whole store identity', () => {
  assert.deepEqual(value(parseBeadsRootsRequest({ directory: '/workspace/sample' })), { directory: '/workspace/sample' });
  const graph = { directory: 'C:\\work\\sample', listed: ['/workspace/other'], store: STORE, root: '--json' };
  assert.deepEqual(value(parseBeadsGraphRequest(graph)), graph);
  for (const over of [{ directory: 'relative' }, { directory: '/a\0b' }, { directory: `/${'x'.repeat(4096)}` }, { listed: '/x' }, { listed: ['x'] }, { listed: Array(65).fill('/x') }, { store: undefined }, { store: { ...STORE, path: '/x' } }, { store: { ...STORE, token: 'short' } }, { store: { ...STORE, database: '..' } }, { root: '' }, { root: 7 }, { extra: 1 }]) {
    assert.equal(parseBeadsGraphRequest({ ...graph, ...over }).ok, false, JSON.stringify(over).slice(0, 60));
  }
  for (const body of [null, [], 'x', {}, { directory: '/x', closed: 'yes' }, { directory: '/x', root: 'a' }, JSON.parse('{"directory":"/x","__proto__":{}}')]) assert.equal(parseBeadsRootsRequest(body).ok, false, JSON.stringify(body));
});

// --- replies -----------------------------------------------------------------------------------

/** The graph of `tb-epic` as the contract describes it: everything below it, and the outside blockers. */
function sampleGraph(): BeadsGraphReply {
  const reads = read(), found = classifyBeads(reads, NOW), byId = new Map(reads.issues.map(issue => [issue.facts.id, issue]));
  const inside = new Set(['tb-epic']);
  for (const id of inside) for (const issue of reads.issues) if (issue.parents.includes(id)) inside.add(issue.facts.id);
  const drawn = reads.issues.flatMap(issue => inside.has(issue.facts.id) ? issue.links : []);
  const outside = new Set(drawn.filter(l => l.role !== 'other' && l.role !== 'parent' && !inside.has(l.to) && byId.has(l.to)).map(l => l.to));
  const issue = (id: string): BeadsIssue => ({ ...byId.get(id)!.facts, outside: !inside.has(id), readiness: found.get(id)! });
  return {
    store: { state: 'ready', id: STORE, location: 'project', version: '1.4.2' }, completeness: beadsCompleteness(),
    result: { state: 'read', graph: {
      root: 'tb-epic', issues: [...inside, ...outside].map(issue),
      links: drawn.map(({ from, to, role, type, children }) => ({ from, to, role, type, children, target: inside.has(to) ? 'inside' : isOtherProjectRef(to) ? 'other-project' : byId.has(to) ? 'outside' : 'not-listed' })),
    } },
  };
}
const REQUEST: BeadsGraphRequest = { directory: '/workspace/sample', store: STORE, root: 'tb-epic' };
type Loose = any;
const changed = <T>(reply: T, change: (copy: Loose) => void): string => { const copy = structuredClone(reply) as Loose; change(copy); return JSON.stringify(copy); };

test('a graph reply survives the round trip, ignores unknown fields and names outside blockers', () => {
  const reply = sampleGraph();
  assert.ok(beadsReplyFits(reply));
  assert.deepEqual(value(parseBeadsGraphReply(JSON.stringify(reply), REQUEST)), reply);
  assert.deepEqual(value(parseBeadsGraphReply(changed(reply, r => { r.extra = 1; r.result.graph.issues[0].path = '/home/x'; }), REQUEST)), reply);
  assert.ok(reply.result.state === 'read');
  const outside = reply.result.graph.issues.filter(issue => issue.outside).map(issue => issue.id);
  assert.ok(outside.includes('tb-outside'));
  assert.deepEqual(reply.result.graph.links.filter(l => l.target === 'not-listed').map(l => l.to).sort(), ['zz-123', 'zz-9']);
  assert.deepEqual(findForbiddenKeys(reply, BEADS_FORBIDDEN_REPLY_KEYS), []);
});

test('a graph reply that is malformed, foreign or contradicts itself is refused whole', () => {
  const reply = sampleGraph(), issues = (r: Loose) => r.result.graph.issues, links = (r: Loose) => r.result.graph.links;
  const cases: Record<string, (r: Loose) => void> = {
    'another store': r => { r.store.id.token = 'u'.repeat(43); }, 'another project': r => { r.store.id.projectId = 'other'; }, 'another root': r => { r.result.graph.root = 'tb-a'; },
    'an untested version': r => { r.store.version = '1.4.3'; }, 'an unknown location': r => { r.store.location = '/home/x'; },
    'a repeated issue': r => { issues(r).push(issues(r)[1]); }, 'a missing root': r => { issues(r).shift(); }, 'an outside root': r => { issues(r)[0].outside = true; },
    'too many issues': r => { for (let i = 0; i < 500; i += 1) issues(r).push({ ...issues(r)[1], id: `n-${i}` }); },
    'uncleaned text': r => { issues(r)[1].title = { text: 'a\u202eb' }; }, 'long text': r => { issues(r)[1].title = { text: 'x'.repeat(257) }; }, 'plain text': r => { issues(r)[1].title = 'x'; },
    'an unknown state': r => { issues(r)[1].readiness = { state: 'done' }; }, 'an inherited state': r => { issues(r)[1].readiness = { state: 'constructor' }; }, 'an unknown reason': r => { issues(r)[1].readiness = { state: 'unknown', reason: 'because', issue: null, through: null }; },
    'waiting for nothing': r => { issues(r)[1].readiness = { state: 'waiting', waits: [], waitsOmitted: 0 }; }, 'an unknown wait': r => { issues(r)[1].readiness = { state: 'waiting', waits: [{ kind: 'x', issue: 'a', through: null }], waitsOmitted: 0 }; },
    'a link from nowhere': r => { links(r)[0].from = 'gone'; }, 'a repeated arrow': r => { links(r).push(links(r).find((l: Loose) => l.role === 'blocks')); }, 'an unknown role': r => { links(r)[0].role = 'depends'; },
    'a listed blocker called missing': r => { links(r).find((l: Loose) => l.to === 'tb-outside' && l.role === 'blocks').target = 'not-listed'; },
    'an outside blocker without its issue': r => { r.result.graph.issues = issues(r).filter((i: Loose) => i.id !== 'tb-outside'); },
    'another project called missing': r => { links(r).find((l: Loose) => l.target === 'other-project').target = 'not-listed'; },
    'children on a plain link': r => { links(r).find((l: Loose) => l.role === 'blocks').children = 'all'; },
    'complete with a reason': r => { r.completeness = { complete: true, reasons: ['parent-cycle'] }; }, 'incomplete without a reason': r => { r.completeness = { complete: false, reasons: [] }; }, 'an unknown completeness reason': r => { r.completeness = { complete: false, reasons: ['toString'] }; },
    'states beside a failed read': r => { r.completeness = beadsCompleteness(['command-timed-out']); }, 'a graph past its limit': r => { r.completeness = beadsCompleteness(['root-too-large']); },
    'a graph without a store': r => { r.store = { state: 'none' }; }, 'an unknown result': r => { r.result.state = 'partial'; },
  };
  for (const [name, change] of Object.entries(cases)) assert.equal(parseBeadsGraphReply(changed(reply, change), REQUEST).ok, false, name);
  for (const body of ['', 'null', '[]', '{}', '['.repeat(100_000), JSON.stringify(reply) + ' '.repeat(BEADS_LIMITS.replyBytes)]) assert.equal(parseBeadsGraphReply(body, REQUEST).ok, false, body.slice(0, 20));
  // Coverage reasons leave the states standing.
  assert.equal(parseBeadsGraphReply(changed(reply, r => { r.completeness = beadsCompleteness(['statuses-unread']); }), REQUEST).ok, true);
});

test('a graph that was not read says why, and a refused store carries its one reason', () => {
  const store = sampleGraph().store;
  const accept = (reply: BeadsGraphReply) => assert.deepEqual(value(parseBeadsGraphReply(JSON.stringify(reply), REQUEST)), reply);
  const refuse = (reply: object) => assert.equal(parseBeadsGraphReply(JSON.stringify(reply), REQUEST).ok, false, JSON.stringify(reply));
  accept({ store, result: { state: 'root-not-listed' }, completeness: beadsCompleteness() });
  accept({ store, result: { state: 'not-read' }, completeness: beadsCompleteness(['root-too-large']) });
  accept({ store: { state: 'none' }, result: { state: 'not-read' }, completeness: beadsCompleteness() });
  accept({ store: { state: 'refused', reason: 'store-outside-projects', version: null }, result: { state: 'not-read' }, completeness: beadsCompleteness(['store-outside-projects']) });
  accept({ store: { state: 'refused', reason: 'version-not-tested', version: '1.3.4' }, result: { state: 'not-read' }, completeness: beadsCompleteness(['version-not-tested']) });
  refuse({ store, result: { state: 'not-read' }, completeness: beadsCompleteness() });
  // Not finding an id proves nothing when a read was not whole; reasons that leave the list whole do not matter.
  for (const reason of BEADS_REASONS) (withdrawsReadiness(reason) ? refuse : accept)({ store, result: { state: 'root-not-listed' }, completeness: beadsCompleteness([reason]) });
  refuse({ store, result: { state: 'not-read' }, completeness: beadsCompleteness(['store-too-large']) });
  refuse({ store: { state: 'refused', reason: 'store-too-large', version: null }, result: { state: 'not-read' }, completeness: beadsCompleteness(['copy-failed']) });
  refuse({ store: { state: 'refused', reason: 'version-not-tested', version: '1.4.2' }, result: { state: 'not-read' }, completeness: beadsCompleteness(['version-not-tested']) });
  refuse({ store: { state: 'refused', reason: 'store-linked', version: '/home/x' }, result: { state: 'not-read' }, completeness: beadsCompleteness(['store-linked']) });
});

test('a roots reply: counts that fit, withdrawn counts, and no roots without a store', () => {
  const graph = sampleGraph();
  assert.ok(graph.result.state === 'read');
  const issue = graph.result.graph.issues[0]!;
  const reply: BeadsRootsReply = { store: graph.store, roots: [{ issue, descendants: 50, closed: 3, ready: 20 }], loose: 2, completeness: beadsCompleteness() };
  assert.deepEqual(value(parseBeadsRootsReply(JSON.stringify(reply))), reply);
  const withdrawn = { ...reply, roots: [{ issue: { ...issue, readiness: unknown('not-read') }, descendants: 50, closed: 3, ready: null }], completeness: beadsCompleteness(['reply-shortened']) };
  assert.deepEqual(value(parseBeadsRootsReply(JSON.stringify(withdrawn))), withdrawn);
  const unread = { ...reply, roots: [], loose: null, completeness: beadsCompleteness(['command-failed']) };
  assert.deepEqual(value(parseBeadsRootsReply(JSON.stringify(unread))), unread);
  const none = { store: { state: 'none' }, roots: [], loose: null, completeness: beadsCompleteness() };
  assert.deepEqual(value(parseBeadsRootsReply(JSON.stringify(none))), none);
  for (const over of [{ roots: [reply.roots[0], reply.roots[0]] }, { roots: [{ ...reply.roots[0], closed: 51 }] }, { roots: [{ ...reply.roots[0], ready: null }] }, { roots: [{ ...reply.roots[0], descendants: 1e99 }] }, { loose: null }, { loose: -1 }, { store: { state: 'none' } }, { completeness: beadsCompleteness(['command-failed']) }]) {
    assert.equal(parseBeadsRootsReply(JSON.stringify({ ...reply, ...over })).ok, false, JSON.stringify(over).slice(0, 80));
  }
});

test('no reply type can carry a resolved path', () => {
  const guard: WireHasNoCanonicalPath<BeadsReplies, (typeof BEADS_FORBIDDEN_REPLY_KEYS)[number]> = true;
  const shared: WireHasNoCanonicalPath<BeadsReplies> = true;
  assert.ok(guard && shared);
  assert.deepEqual(findForbiddenKeys({ a: [{ beadsDir: 'x' }] }, BEADS_FORBIDDEN_REPLY_KEYS), ['beadsDir']);
});
