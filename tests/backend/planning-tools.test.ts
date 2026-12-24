import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createPlanningToolsCheck, type PlanningToolsCheck } from '../../service/planning-tools.ts';
import { createProgressServer } from '../../service/server.ts';
import { PLANNING_TOOLS, PLANNING_TOOLS_ROUTE, parsePlanningToolsReply, parsePlanningToolsRequest, planningToolsEnabled, type PlanningTool } from '../../shared/planning-tools.ts';
import { Store } from '../../shared/store.ts';
import { plantStore, snapshot, watchedDialect } from './beads-fixture.ts';

// Which folders use a planning tool. Every folder is synthetic, and no tool is started.

const skipWindows = process.platform === 'win32' ? 'the case needs a POSIX file system' : false;
const scratch = mkdtempSync(path.join(realpathSync(tmpdir()), 'planning-tools-'));
after(() => rmSync(scratch, { recursive: true, force: true }));
let counter = 0;
const folder = (...inside: string[]): string => { const dir = path.join(scratch, `project-${++counter}`); mkdirSync(dir); for (const name of inside) mkdirSync(path.join(dir, name)); return dir; };
const BOTH: PlanningTool[] = ['openspec', 'beads'];

test('each folder is judged by the name of the tool’s own folder, and nothing of either tool is opened', { skip: skipWindows }, async () => {
  const both = folder('openspec'), beads = folder(), file = folder(), linked = folder(), plain = folder('docs');
  plantStore(both); plantStore(beads);
  writeFileSync(path.join(file, 'openspec'), 'a file of that name');
  symlinkSync(path.join(both, 'openspec'), path.join(linked, 'openspec')); symlinkSync(path.join(both, '.beads'), path.join(linked, '.beads'));
  const directories = [plain, both, file, path.join(scratch, 'missing'), beads, linked, `${both}/`];
  const before = snapshot(both), dialect = watchedDialect();
  const check = createPlanningToolsCheck({ dialect });
  assert.deepEqual(await check({ directories, tools: BOTH }), { used: { openspec: [1, 5, 6], beads: [1, 4, 5, 6] } });
  assert.deepEqual(dialect.opened.filter(name => !name.endsWith('.git')), []);
  assert.deepEqual(snapshot(both), before);

  dialect.touched.length = 0;
  assert.deepEqual(await check({ directories, tools: ['openspec'] }), { used: { openspec: [1, 5, 6] } });
  assert.equal(dialect.touched.some(name => name.endsWith('.beads')), false, 'a tool that was not asked for is not looked for');
});

const PLAN = '# Search Implementation Plan\n> Use superpowers:executing-plans\n### Task 1: Index\n- [ ] one\n';
/** A folder with these files. */
const withFiles = (files: Record<string, string>): string => { const dir = folder(); for (const [name, text] of Object.entries(files)) { mkdirSync(path.dirname(path.join(dir, name)), { recursive: true }); writeFileSync(path.join(dir, name), text); } return dir; };

test('Superpowers is used where its own folder is, or where a file in the older one names it; what is there is opened only then', { skip: skipWindows }, async () => {
  const own = withFiles({ 'docs/superpowers/plans/a.md': PLAN, 'docs/plans/b.md': PLAN }), older = withFiles({ 'docs/plans/2026-01-01-notes.md': '# Mine', 'docs/plans/2025-01-01-search.md': PLAN, 'docs/plans/logo.txt': PLAN }), mine = withFiles({ 'docs/plans/2026-01-01-notes.md': '# Mine', 'README.md': PLAN });
  const directories = [own, older, mine, folder(), older], dialect = watchedDialect(), check = createPlanningToolsCheck({ dialect }), tools = [...PLANNING_TOOLS];
  assert.deepEqual((await check({ directories, tools }))!.used, { ...Object.fromEntries(tools.map(tool => [tool, []])), superpowers: [0, 1, 4] });
  assert.deepEqual(dialect.opened.filter(file => !file.endsWith('.git')).toSorted(), [path.join(mine, 'docs/plans/2026-01-01-notes.md'), path.join(older, 'docs/plans/2025-01-01-search.md'), path.join(older, 'docs/plans/2026-01-01-notes.md')].toSorted());
  dialect.opened.length = 0;
  await check({ directories, tools: ['openspec', 'omo', 'gsd'], elsewhere: true });
  assert.deepEqual(dialect.opened, [], 'for no other tool');
});

test('the other places of Superpowers count only for an interface that can show them', { skip: skipWindows }, async () => {
  const places = ['plans/a.md', '.agents/plans/a.md', 'specs/plans/a.md', 'docs/plan.md', 'PLAN.md'], tools: PlanningTool[] = ['speckit', 'superpowers'];
  // A name that is not a plan's, the same names without the header, and a linked folder.
  const others = [withFiles({ 'docs/notes.md': PLAN, 'README.md': PLAN, 'src/plan.md': PLAN, 'package.json': '{}' }), withFiles(Object.fromEntries(places.map(name => [name, 'Written with superpowers:writing-plans']))), folder()];
  symlinkSync(path.join(withFiles({ 'plans/a.md': PLAN }), 'plans'), path.join(others[2]!, 'plans'));
  const directories = [...places.map(name => withFiles({ [name]: PLAN })), ...others], dialect = watchedDialect(), check = createPlanningToolsCheck({ dialect });
  assert.deepEqual(await check({ directories, tools }), { used: { speckit: [], superpowers: [] } });
  assert.deepEqual(dialect.opened, [], 'nor are they opened');
  assert.deepEqual(await check({ directories, tools, elsewhere: true }), { used: { speckit: [], superpowers: [0, 1, 2, 3, 4] } });
  assert.ok(!dialect.opened.some(file => /README|package|notes|src/.test(file)));
});

test('no more than forty beginnings of a folder are read', { skip: skipWindows }, async () => {
  const dated = (count: number) => Object.fromEntries(Array.from({ length: count }, (_, n) => [`docs/plans/2026-${String(n).padStart(2, '0')}.md`, '# Mine']));
  const reached = withFiles({ ...dated(39), 'docs/plans/2025.md': PLAN }), beyond = withFiles({ ...dated(40), 'docs/plans/2025.md': PLAN }), next = withFiles({ ...dated(41), 'PLAN.md': PLAN });
  assert.deepEqual(await createPlanningToolsCheck()({ directories: [reached, beyond, next], tools: ['superpowers'], elsewhere: true }), { used: { superpowers: [0, 2] } });
});

test('a file that does not open keeps back neither another tool nor another folder', { skip: skipWindows }, async () => {
  const stuck = Array.from({ length: 7 }, () => withFiles({ 'docs/plans/stuck.md': PLAN, 'openspec/x.md': '' })), rest = Array.from({ length: 9 }, () => withFiles({ 'docs/plans/a.md': PLAN, '.planning/STATE.md': '' }));
  const dialect = watchedDialect({ open: (file, real) => file.endsWith('stuck.md') ? new Promise(() => {}) : real() }), directories = [...stuck, ...rest], places = rest.map((_, n) => n + stuck.length), started = performance.now();
  assert.deepEqual(await createPlanningToolsCheck({ dialect })({ directories, tools: ['openspec', 'superpowers', 'gsd'] }), { used: { openspec: stuck.map((_, n) => n), superpowers: places, gsd: places } });
  const ms = performance.now() - started;
  assert.ok(ms < 2_000, `${Math.round(ms)} ms: well within the three seconds of the request`);
  const first = dialect.touched.indexOf(dialect.opened[0]!);
  assert.ok(dialect.touched.findLastIndex(file => file.endsWith('.planning')) < first, 'after the names of all other tools');
});

test('a linked worktree uses the Beads of its main checkout, as the Beads read does', { skip: skipWindows }, async () => {
  const main = folder(), tree = path.join(scratch, 'tree');
  const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@example.invalid', '-c', 'core.hooksPath=/dev/null', ...args], { cwd: main, stdio: 'ignore' });
  git('init'); git('commit', '--allow-empty', '-m', 'one'); git('worktree', 'add', tree);
  const check = createPlanningToolsCheck();
  assert.deepEqual(await check({ directories: [tree], tools: BOTH }), { used: { openspec: [], beads: [] } });
  plantStore(main);
  assert.deepEqual(await check({ directories: [tree], tools: BOTH }), { used: { openspec: [], beads: [0] } });
});

test('a file system that does not answer ends the check in time', async () => {
  const dialect = watchedDialect();
  const check = createPlanningToolsCheck({ dialect: { ...dialect, realpath: () => new Promise<string>(() => {}) }, requestDeadlineMs: 20 });
  assert.equal(await check({ directories: ['/workspace/one'], tools: BOTH }), null);
});

test('requests and replies are strict', () => {
  const good = { directories: ['/workspace/one', '/workspace/two'], tools: ['beads'] as PlanningTool[] };
  assert.deepEqual(parsePlanningToolsRequest(good), good);
  assert.deepEqual(parsePlanningToolsRequest({ ...good, elsewhere: true }), { ...good, elsewhere: true });
  for (const bad of [null, [], 'x', {}, { ...good, extra: 1 }, { ...good, elsewhere: false }, { ...good, elsewhere: 1 }, { ...good, directories: [] }, { ...good, directories: ['relative'] }, { ...good, directories: ['/a\0'] }, { ...good, directories: [1] },
    { ...good, directories: Array(65).fill('/a') }, { ...good, directories: [`/${'x'.repeat(5000)}`] }, { ...good, tools: [] }, { ...good, tools: ['git'] }, { ...good, tools: ['beads', 'beads'] }]) assert.equal(parsePlanningToolsRequest(bad), null, JSON.stringify(bad)?.slice(0, 80));
  assert.deepEqual(parsePlanningToolsReply({ used: { beads: [1] }, later: true }, good), { used: { beads: [1] } });
  for (const bad of [null, {}, { used: {} }, { used: { beads: [2] } }, { used: { beads: [-1] } }, { used: { beads: [1, 0] } }, { used: { beads: [0, 0] } }, { used: { beads: ['0'] } }, { used: { beads: [], openspec: [] } }]) assert.equal(parsePlanningToolsReply(bad, good), null, JSON.stringify(bad));
  for (const health of [null, undefined, {}, { planningTools: true }, { planningTools: 2 }]) assert.equal(planningToolsEnabled(health), false);
});

async function served(check: PlanningToolsCheck | undefined, run: (send: (route: string, init?: RequestInit) => Promise<{ status: number; body: any }>) => Promise<void>): Promise<void> {
  const store = new Store(path.join(scratch, `store-${++counter}.sqlite`), { create: true });
  const server = createProgressServer(store, 'token', undefined, undefined, undefined, undefined, undefined, undefined, undefined, check);
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  try {
    await run(async (route, init = {}) => { const reply = await fetch(base + route, { method: 'POST', headers: { authorization: 'Bearer token' }, ...init }); return { status: reply.status, body: await reply.json() }; });
  } finally { server.closeAllConnections(); server.close(); await once(server, 'close'); store.close(); }
}

test('the route is one bounded POST with fixed refusals, and health advertises it only when it exists', async () => {
  const asked: unknown[] = [];
  const request = { directories: ['/workspace/one'], tools: BOTH }, body = JSON.stringify(request);
  await served(async value => { asked.push(value); return { used: { openspec: [0], beads: [] } }; }, async send => {
    assert.deepEqual(await send(PLANNING_TOOLS_ROUTE, { body }), { status: 200, body: { used: { openspec: [0], beads: [] } } });
    assert.deepEqual(asked, [request]);
    assert.deepEqual(await send(PLANNING_TOOLS_ROUTE, { body, headers: {} }), { status: 401, body: { error: 'unauthorized' } });
    assert.deepEqual(await send(PLANNING_TOOLS_ROUTE, { method: 'GET' }), { status: 405, body: { error: 'wrong-method' } });
    assert.deepEqual(await send(`${PLANNING_TOOLS_ROUTE}?directory=/x`, { body }), { status: 400, body: { error: 'invalid' } });
    for (const bad of ['', '{', '{}', JSON.stringify({ ...request, extra: 1 }), JSON.stringify({ ...request, directories: [`/${'x'.repeat(20_000)}`] })]) assert.deepEqual(await send(PLANNING_TOOLS_ROUTE, { body: bad }), { status: 400, body: { error: 'invalid' } });
    assert.equal(asked.length, 1);
    assert.equal(planningToolsEnabled((await send('/health', { method: 'GET' })).body), true);
  });
  for (const check of [async () => null, async () => { throw Error('/private/path'); }]) await served(check, async send => assert.deepEqual(await send(PLANNING_TOOLS_ROUTE, { body }), { status: 503, body: { error: 'unavailable' } }));
  await served(undefined, async send => {
    assert.notEqual((await send(PLANNING_TOOLS_ROUTE, { body })).status, 200);
    assert.equal(planningToolsEnabled((await send('/health', { method: 'GET' })).body), false);
  });
});
