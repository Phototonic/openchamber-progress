// What the Beads views show, worked out from replies the contract's own parsers accept, and the two requests.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BEADS_LIMITS, BEADS_REASONS, classifyBeads, parseBdBlocked, parseBdList, parseBdReady, parseBdStatuses, parseBeadsGraphRequest, parseBeadsRootsRequest, type BdReads, type BeadsStore } from '../../shared/beads.ts';
import { LIMITS } from '../../shared/progress.ts';
import { beadsGraphBody, beadsRootsBody, parseHealth } from '../../ui/shared/adapter.ts';
import { readBeadsGraph, readBeadsRoots } from '../../ui/shared/source.ts';
import { BeadsKeys, beadsTree, epicCounts, groupNodes, groupOf, markOfNode, miniOfEpic, nameOf, nextNodes, type BeadsTree } from '../../ui/shared/beads.ts';
import { beadsStrings, cardWord, failureText, heldText, problemsOf, reasonProblem, releasesText, stateSentence, stateWord, unknownText, waitRest, waitText } from '../../ui/shared/beads-copy.ts';
import { HEALTH } from './fixtures.ts';
import { internalCopy } from './interface-copy.ts';
import { NOW, RELEASE_CUSTOM, STORE_ID, beadsWorld, manyRows, releaseRows, row, value, type Row } from './beads-fixture.ts';

const LOCALES = ['en', 'ru', 'zh-CN'] as const;
const treeOf = (rows: Row[], root: string, keys?: BeadsKeys): BeadsTree => {
  const { result } = beadsWorld(rows, { custom: RELEASE_CUSTOM }).graph(root);
  assert.ok(result.state === 'read');
  return beadsTree(result.graph, keys);
};
const real = (folder: string, root: string): BeadsTree => {
  const file = (name: string) => readFileSync(new URL(`../fixtures/beads/${folder}/${name}.json`, import.meta.url), 'utf8');
  const reads: BdReads = { issues: value(parseBdList(file('list'))), ready: value(parseBdReady(file('ready'))), blocked: value(parseBdBlocked(file('blocked'))), statuses: folder === 'relationships' ? value(parseBdStatuses(file('statuses'))) : null };
  const { result } = beadsWorld([], { reads }).graph(root);
  assert.ok(result.state === 'read');
  // The states are the shared rule's, untouched.
  const states = classifyBeads(reads, NOW);
  for (const issue of result.graph.issues) assert.deepEqual(issue.readiness, states.get(issue.id), issue.id);
  return beadsTree(result.graph);
};
const at = (tree: BeadsTree, id: string) => tree.byId.get(id)!;

test('issues are grouped by the state they came with, and what releases more comes first', () => {
  const tree = treeOf(releaseRows(), 'app-10');
  assert.deepEqual(groupNodes(tree).map(({ group, nodes }) => [group, nodes.map(node => node.id)]), [
    ['person', ['app-24']], ['ready', ['app-12', 'app-17']], ['in-progress', ['app-13', 'app-25']], ['waiting', ['app-14', 'app-15', 'app-16', 'app-18', 'app-19', 'app-20', 'app-23']],
    ['unknown', ['app-22']], ['outside', ['app-21']], ['done', ['app-11']],
  ]);
  assert.equal(tree.nodes.some(node => node.id === 'app-10'), false, 'the opened epic heads the view and is not repeated');
  assert.deepEqual(at(tree, 'app-16').path, ['app-14']);
});

test('arrows run from the prerequisite to the dependent, and nesting and related links are never arrows', () => {
  const tree = treeOf(releaseRows(), 'app-10');
  const arrows = tree.arrows.map(({ from, to, role }) => `${from}>${to}:${role}`);
  for (const arrow of ['app-11>app-12:blocks', 'app-12>app-14:blocks', 'app-15>app-16:blocks', 'app-21>app-18:blocks', 'app-14>app-19:waits-for', 'app-20>app-22:conditional']) assert.ok(arrows.includes(arrow), arrow);
  assert.equal(arrows.some(arrow => arrow.startsWith('app-10>') || arrow.includes('>app-10')), false);
  assert.equal(arrows.includes('app-13>app-16:blocks'), false);
  assert.deepEqual(tree.related('app-16'), [{ id: 'app-13', type: 'related', outgoing: true }]);
  assert.deepEqual(tree.related('app-13'), [{ id: 'app-16', type: 'related', outgoing: false }]);
});

test('what finishing an issue releases is claimed only where nothing else holds the issue or what it belongs to', () => {
  const tree = treeOf(releaseRows(), 'app-10');
  assert.deepEqual(tree.releases('app-12'), ['app-14', 'app-15'], 'the group and the issue that waits through it');
  const step = at(tree, 'app-16').readiness;
  assert.ok(step?.state === 'waiting' && step.waits.length === 1, 'the reply leaves out that its group waits as well');
  assert.deepEqual([tree.releases('app-15'), tree.alsoHolds('app-15')], [[], ['app-16']]);
  assert.deepEqual([tree.releases('app-13'), tree.alsoHolds('app-13')], [[], ['app-18']]);
  assert.deepEqual([tree.releases('app-14'), tree.alsoHolds('app-14')], [[], []], 'awaited children are other issues');
  assert.equal(releasesText(at(tree, 'app-12'), tree, 'en'), 'Finishing this releases Send saved changes, Send in the order they were made');

  const chain = (group: Parameters<typeof row>[2], root: Parameters<typeof row>[2] = {}) => treeOf([
    row('c-1', 'Epic', { issue_type: 'epic', ...root }), row('c-2', 'Group', { parent: 'c-1', ...group }), row('c-3', 'First', { parent: 'c-2' }), row('c-4', 'Second', { parent: 'c-2', links: { blocks: 'c-3' } }),
    row('c-5', 'Elsewhere', { parent: 'c-1' }), row('c-6', 'Finished', { parent: 'c-1', status: 'closed' }),
  ], 'c-1');
  assert.deepEqual(chain({}).releases('c-3'), ['c-4']);
  assert.deepEqual(chain({ status: 'in_progress' }).releases('c-3'), ['c-4'], 'a group that is being worked on holds nothing back');
  assert.deepEqual(chain({ status: 'in_progress', links: { blocks: 'c-6' } }).releases('c-3'), ['c-4']);
  assert.deepEqual(chain({ status: 'in_progress', links: { blocks: 'c-5' } }).releases('c-3'), [], 'unless it has an open blocker of its own');
  assert.deepEqual(chain({}, { status: 'in_progress', links: { blocks: 'external:other:thing' } }).releases('c-3'), []);
});

test('a waiting issue names its blocker, the ancestor it comes through, a gate and awaited children', () => {
  const tree = treeOf(releaseRows(), 'app-10'), say = (id: string) => stateSentence(at(tree, id), tree, 'en');
  assert.equal(say('app-14'), 'Waiting for Store changes made without a connection');
  assert.equal(say('app-15'), 'Its parent Send saved changes is waiting for Store changes made without a connection');
  // A card of the map counts them in one short line; the sentence is its name.
  const card = (id: string, locale: 'en' | 'ru' = 'en') => cardWord(at(tree, id), tree, locale);
  assert.deepEqual(['app-12', 'app-14', 'app-15', 'app-18', 'app-21', 'app-24', 'app-25'].map(id => card(id)), ['Ready', 'Waits for 1', 'Waits for 1', 'Waits for 2', 'Outside epic', 'By a person', 'review']);
  assert.equal(card('app-23'), 'Deferred', 'until when is in its name and details');
  assert.equal(card('app-18', 'ru'), 'Ждёт: 2');
  assert.equal(waitRest(at(tree, 'app-15'), 'en'), null);
  assert.equal(say('app-18'), 'Waiting for Show when the app is offline; Waiting for Move the test servers');
  assert.equal(waitRest(at(tree, 'app-18'), 'en'), 'and 1 more');
  assert.equal(say('app-19'), 'Waiting for all issues in Send saved changes');
  assert.match(say('app-20'), /^Waiting for a person: Approve the release/);
  assert.match(say('app-23'), /^Deferred until .*2027$/);
  assert.equal(stateWord(at(tree, 'app-25'), tree, 'en'), 'review', 'a project\'s own state is shown as bd names it');
  assert.match(unknownText(at(tree, 'app-22'), tree, 'en')!, /only if “Turn it on for everyone” fails/);
  assert.deepEqual(['app-12', 'app-13', 'app-14', 'app-25', 'app-22', 'app-11', 'app-24'].map(id => markOfNode(at(tree, id))), ['ready', 'working', 'waiting', 'working', 'unknown', 'done', 'blocked'], 'a gate for a person is not one more thing that waits');
});

test('the counts, the small map and what comes next follow the states bd gave', () => {
  const tree = treeOf(releaseRows(), 'app-10');
  assert.deepEqual(epicCounts(tree), { done: 1, total: 13, working: 2, person: 0, ready: 2 }, 'only issues of the epic are counted');
  assert.deepEqual(nextNodes(tree, 3).map(node => [node.id, groupOf(node)]), [['app-12', 'ready'], ['app-24', 'person'], ['app-13', 'in-progress']], 'one of each kind first');
  assert.deepEqual(nextNodes(tree, 5).map(node => node.id), ['app-12', 'app-17', 'app-24', 'app-13', 'app-25']);
  const mini = miniOfEpic(tree)!, id = (key: string) => tree.byKey.get(key)!.id;
  assert.equal(mini.length, 13);
  assert.deepEqual(mini.filter(task => task.mark === 'working').map(task => id(task.id)), ['app-13', 'app-25']);
  assert.ok(mini.every(task => task.dependencies.every(from => mini.some(other => other.id === from))), 'no arrow from an issue that is not drawn');
  assert.deepEqual(mini.filter(task => task.own).map(task => [id(task.id), task.own!.map(id)]).sort(), [['app-19', ['app-14']], ['app-22', ['app-20']]], 'arrows of a kind of their own are told apart');
  assert.equal(miniOfEpic(treeOf(manyRows(500), 'big-0')), null, 'too many to draw small');
  // What waits for an issue: nothing for a closed or pinned one, but still for one with a status of its own that means done.
  const { result } = beadsWorld([row('o-1', 'Epic', { issue_type: 'epic' }), ...['open', 'closed', 'pinned', 'archived'].map((status, n) => row(`o-${n + 2}`, 'Issue', { parent: 'o-1', status }))], { custom: { archived: 'done' } }).graph('o-1');
  assert.ok(result.state === 'read');
  const states = beadsTree(result.graph);
  assert.deepEqual(miniOfEpic(states)!.map(task => [states.byKey.get(task.id)!.id, task.frees]).sort(), [['o-2', false], ['o-3', true], ['o-4', true], ['o-5', false]]);
  assert.equal(miniOfEpic(treeOf([row('o-1', 'Alone', { issue_type: 'epic' })], 'o-1')), null);
});

test('two waits for one issue stay two, and its children are not mistaken for it', () => {
  const rows = [
    row('w-1', 'Epic', { issue_type: 'epic' }), row('w-2', 'Spawner', { parent: 'w-1' }), row('w-3', 'Child', { parent: 'w-2' }),
    row('w-4', 'After', { parent: 'w-1', links: { 'waits-for': 'w-2' }, metadata: '{"also_blocks":true}' }),
  ];
  const tree = treeOf(rows, 'w-1'), state = at(tree, 'w-4').readiness;
  assert.ok(state?.state === 'waiting');
  assert.deepEqual(state.waits.map(wait => wait.kind), ['blocker', 'children']);
  assert.equal(new Set(state.waits.map(wait => waitText(wait, tree, 'en'))).size, 2);
  assert.deepEqual(tree.releases('w-2'), [], 'finishing the spawner alone does not release it');
  assert.deepEqual(tree.alsoHolds('w-2'), ['w-4']);
});

test('real bd replies: every state has a word in each language, and a closed spawner is named by its issues', () => {
  for (const [folder, root] of [['relationships', 'tb-epic'], ['waits-for', null]] as const) {
    const roots = root ? [root] : (() => { const list = value(parseBdList(readFileSync(new URL(`../fixtures/beads/${folder}/list.json`, import.meta.url), 'utf8'))); return list.filter(issue => !issue.parents.length && list.some(other => other.parents.includes(issue.facts.id))).map(issue => issue.facts.id); })();
    assert.ok(roots.length > 0);
    for (const opened of roots) {
      const tree = real(folder, opened);
      for (const locale of LOCALES) for (const node of tree.nodes) {
        assert.ok(stateWord(node, tree, locale).length > 0);
        assert.doesNotMatch(stateSentence(node, tree, locale) + (unknownText(node, tree, locale) ?? ''), /[{}]|undefined/);
      }
      for (const node of tree.nodes) if (node.readiness?.state === 'waiting') for (const wait of node.readiness.waits) {
        if (wait.kind === 'children') assert.match(waitText(wait, tree, 'en'), /^Waiting for (all|one of the) issues in /);
      }
    }
  }
});

test('a blocker the list does not hold is a node known by its id, and never by a guess', () => {
  const tree = real('relationships', 'tb-epic');
  const missing = tree.nodes.filter(node => node.missing);
  assert.ok(missing.some(node => node.missing === 'other-project') && missing.some(node => node.missing === 'not-listed'));
  for (const node of missing) { assert.equal(node.issue, null); assert.equal(node.readiness, null); assert.equal(node.outside, true); assert.equal(markOfNode(node), 'unknown'); }
});

test('keys stay with an issue across readings and a renamed issue is a new one', () => {
  const keys = new BeadsKeys(), first = treeOf(releaseRows(), 'app-10', keys), key = at(first, 'app-17').key;
  const renamed = releaseRows().map(item => item.id === 'app-12' ? row('app-99', item.title, { parent: 'app-10' }) : item).reverse();
  const second = treeOf(renamed, 'app-10', keys);
  assert.equal(at(second, 'app-17').key, key);
  assert.equal(second.byKey.get(at(first, 'app-12').key)?.missing, 'not-listed', 'the old id is still what the others name');
  assert.notEqual(at(second, 'app-99').key, at(first, 'app-12').key, 'a key is never handed on');
});

test('an epic of 500 issues is worked out quickly', () => {
  const { result } = beadsWorld(manyRows(BEADS_LIMITS.issuesPerRoot)).graph('big-0');
  assert.ok(result.state === 'read');
  const from = performance.now(), tree = beadsTree(result.graph);
  groupNodes(tree);
  assert.equal(tree.nodes.length, BEADS_LIMITS.issuesPerRoot - 1);
  assert.ok(performance.now() - from < 250);
});

// --- words ------------------------------------------------------------------------------------

test('every reason has a short sentence in each language, and only a found version is named', () => {
  for (const locale of LOCALES) for (const reason of BEADS_REASONS) {
    const { text, detail } = reasonProblem(reason, locale, reason === 'version-not-tested' ? '1.5.0' : null);
    assert.ok(text.length > 0 && text.length <= 150, `${locale} ${reason}: ${text.length}`);
    assert.doesNotMatch(text + (detail ?? ''), /[{}]|undefined/, `${locale} ${reason}`);
    assert.equal(text.includes('1.5.0'), reason === 'version-not-tested');
  }
  const refused: BeadsStore = { state: 'refused', reason: 'store-linked', version: null };
  assert.equal(problemsOf(['store-linked'], refused, 'en').length, 1);
  const ready: BeadsStore = { state: 'ready', id: STORE_ID, location: 'project', version: '1.4.2' };
  assert.equal(problemsOf(['command-failed', 'reply-unusable', 'too-many-roots'], ready, 'en').length, 2, 'one sentence for causes that read alike');
  for (const key of Object.keys(beadsStrings) as (keyof typeof beadsStrings)[]) for (const locale of LOCALES) {
    assert.deepEqual([...beadsStrings[key][locale].matchAll(/\{\w+\}/g)].map(String).sort(), [...beadsStrings[key].en.matchAll(/\{\w+\}/g)].map(String).sort(), `${key} ${locale}`);
  }
});

// --- requests ---------------------------------------------------------------------------------

test('health shows the feature only for the exact revision of a ready service', () => {
  const flag = (over: object) => parseHealth(JSON.stringify({ ...HEALTH, ...over })).beadsIssues;
  assert.equal(flag({}), undefined);
  assert.equal(flag({ beadsIssues: 1 }), 1);
  for (const other of [0, 2, '1', true]) assert.equal(flag({ beadsIssues: other }), undefined);
  assert.equal(flag({ beadsIssues: 1, ready: false }), undefined);
});

test('a request names the folder once, the other listed folders within the limit, and passes the service\'s own check', () => {
  const directory = '/fixture/alpha';
  assert.deepEqual(JSON.parse(beadsRootsBody({ directory })), { directory });
  const body = JSON.parse(beadsRootsBody({ directory, listed: [directory, '/fixture/beta', '/fixture/beta', 'relative'], closed: true }));
  assert.deepEqual(body, { directory, listed: ['/fixture/beta'], closed: true });
  const many = Array.from({ length: 200 }, (_, n) => `/fixture/${'long-name-'.repeat(80)}${n}`);
  const text = beadsGraphBody({ directory, listed: many, store: STORE_ID, root: '--json "x"' });
  assert.ok(new TextEncoder().encode(text).length <= LIMITS.requestBytes);
  const sent = value(parseBeadsGraphRequest(JSON.parse(text)));
  assert.equal(sent.root, '--json "x"');
  assert.ok(sent.listed!.length > 0 && sent.listed!.length <= BEADS_LIMITS.listedDirectories);
  assert.ok(parseBeadsRootsRequest(body).ok);
  assert.throws(() => beadsRootsBody({ directory: 'relative' }));
  assert.throws(() => beadsGraphBody({ directory, store: { ...STORE_ID, token: 'short' }, root: 'app-10' }));
});

test('reads: nothing is sent without the capability, a refusal is named, and a late or unusable reply is dropped', async () => {
  const world = beadsWorld(releaseRows(), { custom: RELEASE_CUSTOM }), directory = '/fixture/alpha';
  const sent: string[] = [];
  const host = (reply: (q: { path: string; body: string }) => { status: number; body: string }, live = () => true) => ({ isReadCurrent: live, serviceRequest: async (q: any) => { sent.push(q.path); return reply(q); } }) as any;
  const answer = (q: { path: string; body: string }) => world.answer(q.path, q.body), on = { beadsIssues: 1 };
  assert.deepEqual(await readBeadsRoots(host(answer), {}, { directory }), { ok: false, reason: 'unsupported' });
  assert.equal(sent.length, 0);
  const roots = await readBeadsRoots(host(answer), on, { directory });
  assert.ok(roots.ok);
  assert.deepEqual(roots.reply.roots.map(root => [root.issue.id, root.ready, root.closed, root.descendants]), [['app-10', 2, 1, 13], ['app-30', 1, 0, 2]]);
  assert.equal(roots.reply.loose, 3);
  const graph = await readBeadsGraph(host(answer), on, { directory, store: STORE_ID, root: 'app-10' });
  assert.ok(graph.ok && graph.reply.result.state === 'read');
  assert.deepEqual(await readBeadsGraph(host(answer), on, { directory, store: { ...STORE_ID, database: 'other' }, root: 'app-10' }), { ok: false, reason: 'conflict' });
  assert.deepEqual(await readBeadsRoots(host(() => ({ status: 503, body: '{"error":"busy"}' })), on, { directory }), { ok: false, reason: 'busy' });
  assert.deepEqual(await readBeadsRoots(host(() => ({ status: 200, body: '{"store":{"state":"none"}}' })), on, { directory }), { ok: false, reason: 'malformed' });
  let live = true;
  assert.deepEqual(await readBeadsRoots(host(q => { live = false; return answer(q); }, () => live), on, { directory }), { ok: false, reason: 'retired' });
  for (const locale of LOCALES) assert.notEqual(failureText('busy', locale), failureText('failed', locale));
});

test('the words are plain, and the same places are filled in every language', () => {
  for (const [key, text] of Object.entries(beadsStrings)) {
    const places = Object.values(text).map(words => (words.match(/\{\w+\}/g) ?? []).sort().join());
    assert.equal(new Set(places).size, 1, key);
    assert.deepEqual(Object.values(text).flatMap(words => internalCopy(words)), [], key);
  }
  for (const reason of BEADS_REASONS) for (const locale of ['en', 'ru', 'zh-CN'] as const) {
    const problem = reasonProblem(reason, locale, '1.9.7');
    assert.ok(problem.text.length < 170, `${reason} ${locale}`);
    assert.deepEqual(internalCopy(`${problem.text} ${problem.detail ?? ''}`), [], `${reason} ${locale}`);
  }
});

test('a wait that comes from above says which issue is held back, and never that a parent "is timer is over"', () => {
  const tree = treeOf(releaseRows(), 'app-10'), node = at(tree, 'app-15');
  const timer = { kind: 'gate', issue: 'app-24', gate: 'timer', expired: true, through: 'app-14' } as never;
  assert.equal(heldText(node, timer, tree, 'en'), 'Its parent Send saved changes is waiting for a timer: Approve the release');
  const deep = { ...node, path: ['app-14', 'app-13'] };
  assert.match(heldText(deep, timer, tree, 'en'), /^Send saved changes above it is waiting/);
  for (const locale of LOCALES) assert.ok(heldText(node, timer, tree, locale).includes('Send saved changes'), locale);
});
