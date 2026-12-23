// Which planning tools the menus offer, without a browser: the reader's choice, what is asked of the service and when.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PLANNING_TOOLS_ROUTE, type PlanningToolsRequest } from '../../shared/planning-tools.ts';
import { PLANNING_TOOLS, PlanningTools, TOOL_NAMES, toolRecord, TOOLS_AGE_MS, TOOLS_BY_NAME } from '../../ui/shared/planning-tools.ts';
import { ToolPlansRow } from '../../ui/shared/progress-shell.ts';
import type { ViewContext } from '../../ui/shared/view-context.ts';

const ONE = '/workspace/one', TWO = '/workspace/two';
const settle = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); };
function fixture(options: { uses?: Record<string, string[]>; stored?: Record<string, unknown>; storage?: boolean; health?: object | null } = {}) {
  const state = {
    account: 'a' as string | null, folders: [ONE, TWO] as string[] | null, health: options.health === undefined ? { planningTools: 1 } : options.health, now: 0, changed: 0, fails: false,
    uses: options.uses ?? {}, stored: new Map(Object.entries(options.stored ?? {})), asked: [] as PlanningToolsRequest[], held: null as Promise<void> | null, writeFails: false,
  };
  const tools = new PlanningTools({
    storage: {
      get: async key => state.stored.get(key) as never,
      set: async (key, value) => { if (state.writeFails) throw Error('quota'); state.stored.set(key, structuredClone(value)); },
    },
    service: current => ({ isReadCurrent: current, serviceRequest: async q => {
      assert.deepEqual([q.method, q.path], ['POST', PLANNING_TOOLS_ROUTE]);
      const request: PlanningToolsRequest = JSON.parse(q.body!);
      state.asked.push(request);
      if (state.held) await state.held;
      if (state.fails) return { status: 503, body: '{"error":"unavailable"}' };
      return { status: 200, body: JSON.stringify({ used: Object.fromEntries(request.tools.map(tool => [tool, request.directories.flatMap((folder, n) => state.uses[folder]?.includes(tool) ? [n] : [])])) }) };
    } }),
    health: () => state.health, context: () => ({ account: state.account, folders: state.folders }), changed: () => { state.changed++; }, now: () => state.now,
  });
  const offered = () => [tools.offered('openspec'), tools.offered('beads')];
  return { tools, state, offered, ready: async () => { tools.ready(options.storage ?? true); await settle(); } };
}

test('automatic offers a tool only when a folder uses it, and asks again only after a while', async () => {
  const f = fixture({ uses: { [TWO]: ['beads'] } });
  assert.deepEqual(f.offered(), [false, false], 'nothing before the choice is known');
  assert.equal(f.state.asked.length, 0);
  await f.ready();
  assert.deepEqual(f.offered(), [false, true]);
  assert.deepEqual(f.state.asked, [{ directories: [ONE, TWO], tools: ['openspec', 'beads'] }]);
  const changed = f.state.changed;
  for (let i = 0; i < 5; i++) { f.tools.refresh(); await settle(); }
  assert.deepEqual([f.state.asked.length, f.state.changed], [1, changed], 'an ordinary refresh asks nothing and repaints nothing');
  // A project starts using the other tool.
  f.state.uses[ONE] = ['openspec']; f.state.now += TOOLS_AGE_MS;
  f.tools.refresh(); await settle();
  assert.deepEqual([f.state.asked.length, ...f.offered()], [2, true, true]);
});

test('always show and hide need no look, and only the automatic tool is looked for', async () => {
  const f = fixture({ uses: { [ONE]: ['openspec', 'beads'] }, stored: { [toolRecord('openspec')]: { v: 1, choice: 'hide' }, [toolRecord('beads')]: { v: 1, choice: 'show' } } });
  await f.ready();
  assert.deepEqual([...f.offered(), f.state.asked.length], [false, true, 0]);
  f.tools.choose('openspec', 'auto'); await settle();
  assert.deepEqual(f.state.asked, [{ directories: [ONE, TWO], tools: ['openspec'] }]);
  assert.deepEqual(f.offered(), [true, true]);
  assert.deepEqual(f.state.stored.get(toolRecord('openspec')), { v: 1, choice: 'auto' });
  assert.equal(f.tools.status('en'), 'Saved.');
});

test('the tools are in the order of their names, whatever the language and the order they were added in', () => {
  assert.deepEqual(TOOLS_BY_NAME.map(tool => TOOL_NAMES[tool]), ['Beads', 'GSD', 'Oh My OpenAgent', 'OmO-Slim', 'OpenSpec', 'Spec Kit', 'Superpowers']);
  assert.deepEqual(TOOLS_BY_NAME.toSorted(), [...PLANNING_TOOLS].toSorted());
});

test('a service that reads plan files is asked about all seven tools, an older one only about the two it knows', async () => {
  const f = fixture({ health: { planningTools: 1, projectPlans: 1 }, uses: { [TWO]: ['gsd'] } });
  await f.ready();
  assert.deepEqual(f.state.asked, [{ directories: [ONE, TWO], tools: [...PLANNING_TOOLS] }]);
  assert.deepEqual(PLANNING_TOOLS.filter(tool => f.tools.offered(tool)), ['gsd']);
  assert.deepEqual([f.tools.uses('gsd', ONE), f.tools.uses('gsd', TWO), f.tools.uses('gsd', '/workspace/other')], [false, true, null]);
  assert.equal(f.tools.startingFolder(['beads', 'gsd'], ONE), TWO, 'where any of them is used');
  assert.equal(f.tools.startingFolder(['beads'], ONE), ONE);
  f.tools.recheck(); await settle();
  assert.equal(f.state.asked.length, 2, 'a Refresh looks again whatever the age of the answers');
});

test('a tool that one more folder begins to use is told, although another folder already used it', async () => {
  const f = fixture({ uses: { [ONE]: ['beads'] } });
  await f.ready();
  assert.equal(f.tools.uses('beads', TWO), false);
  let before = f.state.changed;
  f.tools.recheck(); await settle();
  assert.equal(f.state.changed, before, 'a look that finds nothing new repaints nothing');
  f.state.uses = { [ONE]: ['beads'], [TWO]: ['beads'] }; before = f.state.changed;
  f.tools.recheck(); await settle();
  assert.deepEqual([f.tools.uses('beads', TWO), f.state.changed], [true, before + 1]);
});

test('a service that cannot say, or a look that fails, hides nothing; what was seen stays', async () => {
  const old = fixture({ health: {} });
  await old.ready();
  assert.deepEqual([...old.offered(), old.state.asked.length], [true, true, 0]);

  const f = fixture({ uses: { [ONE]: ['beads'] } });
  f.state.fails = true; await f.ready();
  assert.deepEqual(f.offered(), [true, true]);
  f.tools.refresh(); await settle();
  assert.equal(f.state.asked.length, 1, 'a failed look is not repeated at once');
  f.state.fails = false; f.state.now += TOOLS_AGE_MS; f.tools.refresh(); await settle();
  assert.deepEqual(f.offered(), [false, true]);
  f.state.fails = true; f.state.now += TOOLS_AGE_MS; f.tools.refresh(); await settle();
  assert.deepEqual(f.offered(), [false, true], 'the last answer stands');
});

test('another folder or account is judged on its own, and a late answer for the old account is dropped', async () => {
  const f = fixture({ uses: { [ONE]: ['beads'] } });
  f.state.folders = [ONE]; await f.ready();
  assert.deepEqual(f.offered(), [false, true]);
  f.state.folders = [TWO]; f.tools.observe();
  assert.deepEqual(f.offered(), [false, false]);
  await settle();
  f.state.folders = null; f.tools.observe();
  assert.deepEqual(f.offered(), [false, false], 'while the host lists again, the last list stands');
  f.state.folders = [ONE]; f.tools.observe();
  assert.deepEqual([...f.offered(), f.state.asked.length], [false, true, 2], 'going back shows the row at once');

  let release = () => {}; f.state.held = new Promise<void>(resolve => { release = resolve; });
  f.state.now += TOOLS_AGE_MS; f.tools.observe();
  f.state.account = 'b'; f.state.folders = null; f.state.held = null; f.tools.observe();
  assert.deepEqual(f.offered(), [false, false]);
  release(); await settle();
  f.state.folders = [TWO]; f.tools.observe(); await settle();
  assert.deepEqual(f.offered(), [false, false]);
  assert.equal(f.tools.startingFolder(['beads'], TWO), TWO);
});

test('the board starts in a folder that uses the tool', async () => {
  const f = fixture({ uses: { [TWO]: ['beads'] } });
  assert.equal(f.tools.startingFolder(['beads'], ONE), ONE, 'not known yet');
  await f.ready();
  assert.deepEqual([f.tools.startingFolder(['beads'], ONE), f.tools.startingFolder(['beads'], TWO), f.tools.startingFolder(['openspec'], ONE), f.tools.startingFolder(['beads'], null)], [TWO, TWO, ONE, TWO]);
});

test('many folders take several requests, and no more than four', async () => {
  const folders = Array.from({ length: 300 }, (_, n) => `/workspace/project-${n}`);
  const f = fixture({ uses: { [folders[200]!]: ['beads'] } });
  f.state.folders = folders; await f.ready();
  assert.deepEqual(f.state.asked.map(q => q.directories.length), [64, 64, 64, 64]);
  assert.deepEqual(f.offered(), [false, true]);
  const long = fixture();
  long.state.folders = folders.slice(0, 20).map(folder => `${folder}/${'x'.repeat(2000)}`); await long.ready();
  assert.ok(long.state.asked.length > 1 && long.state.asked.every(q => JSON.stringify(q).length <= 16_384));
});

test('without device storage the choices are automatic and fixed; a bad record or a failed save says so', async () => {
  const none = fixture({ storage: false, uses: { [ONE]: ['beads'] }, stored: { [toolRecord('beads')]: { v: 1, choice: 'hide' } } });
  await none.ready();
  none.tools.choose('beads', 'hide'); await settle();
  assert.deepEqual([...none.offered(), none.tools.choice('beads').supported], [false, true, false]);
  const bad = fixture({ uses: { [ONE]: ['beads'] }, stored: { [toolRecord('beads')]: { v: 2, choice: 'hide' } } });
  await bad.ready();
  assert.deepEqual([bad.offered()[1], bad.tools.status('en')], [true, 'Couldn’t read a saved choice. Using Automatic.']);
  const full = fixture({ uses: { [ONE]: ['beads'] } });
  await full.ready(); full.state.writeFails = true;
  full.tools.choose('beads', 'hide'); await settle();
  assert.deepEqual([full.offered()[1], full.tools.choice('beads').value, full.tools.status('en')], [true, 'auto', 'Couldn’t save this choice. Keeping the previous one.']);
});

test('the row that is decided while its menu is open waits until the menu is closed', () => {
  const row = new ToolPlansRow(); let painted = 0;
  const toolPlans = { offered: false, checked: false }, vc = { toolPlans, invalidate: () => { painted++; } } as unknown as ViewContext<unknown>;
  assert.equal(row.offered(vc, false), false);
  toolPlans.offered = true;
  assert.equal(row.offered(vc, true), false);
  row.closed(vc); row.closed(vc);
  assert.deepEqual([painted, row.offered(vc, false)], [1, true]);
  toolPlans.offered = false;
  assert.equal(row.offered(vc, true), true);
  assert.equal(row.offered(vc, false), false);
  toolPlans.checked = true;
  assert.equal(row.offered(vc, false), true, 'an open list keeps its row until it is left');
  assert.equal(new ToolPlansRow().offered({ toolPlans: null } as unknown as ViewContext<unknown>, false), false, 'Work Status has none');
});
