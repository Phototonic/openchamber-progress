// The "Latest: edit · path" line: which host values are kept, whose reading may show, and that a new call only changes
// its text. Layout, focus and real screen output belong to the rendered driver (task-assignment-state-qa.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { GuestRequest, GuestRequestResult } from '@openchamber/sdk';
import { LiveWorkspace, type LiveSnapshot } from '../../ui/shared/live.ts';
import { latestCall } from '../../ui/shared/latest-call.ts';
import type { ViewContext, ViewSpec } from '../../ui/shared/view-context.ts';
import { HEALTH, plansPage, setupRead } from './fixtures.ts';
import { startGuest, surfacePage } from './guest.ts';

const DIR = '/fixture/alpha', project = { id: 'alpha', name: 'Alpha', directory: DIR }, source = { project: 'alpha', session: 'child' };
type Push = (snapshot: any) => void;
const row = (extra: object = {}) => ({ id: 'child', title: 'Child', projectId: 'alpha', directory: DIR, parentId: 'root', archivedAt: null, worktree: null, activity: 'running', outcome: null, ...extra });
const ready = (...sessions: object[]) => ({ kind: 'sessions', projectId: 'alpha', state: 'ready', sessions, coverage: [{ directory: DIR, state: 'ready' }] });
const loading = (state = 'loading') => ({ kind: 'sessions', projectId: 'alpha', state: 'loading', sessions: [], coverage: [{ directory: DIR, state }] });
async function settle() { for (let i = 0; i < 20; i++) await new Promise<void>(r => setImmediate(r)); }

function workspace() {
  let push!: Push, projects!: Push;
  const host = {
    onProjects: async (run: Push) => { projects = run; run({ kind: 'projects', state: 'ready', projects: [project] }); return () => {}; },
    onWorktrees: async (projectId: string, run: Push) => { run({ kind: 'worktrees', projectId, state: 'ready', worktrees: [] }); return () => {}; },
    onSessions: async (_: string, run: Push) => { push = run; return () => {}; },
  };
  return { host, sessions: (s: object) => push(s), projects: (s: object) => projects(s) };
}
async function live() {
  const w = workspace(), space = new LiveWorkspace(w.host as never, 4, () => {});
  space.start(); space.want(['alpha']); await settle();
  return { ...w, space, now: () => latestCall(source, space.snapshot) };
}

test('only a well-formed call of a running session is kept', async () => {
  const w = await live();
  const read = (tool: unknown, extra: object = {}) => { w.sessions(ready(row({ tool, ...extra }))); return w.now(); };
  assert.deepEqual(read({ name: 'edit', target: 'src/pages/home.tsx' }), { name: 'edit', target: 'src/pages/home.tsx' });
  assert.deepEqual(read({ name: 'bash', target: null }), { name: 'bash', target: null });
  for (const tool of [undefined, null, 'edit', [], {}, { name: '' }, { name: '  ' }, { name: 7 }, { name: 'x'.repeat(65) }, { name: 'ed\nit' }, { name: 'e\u202edit' }]) assert.equal(read(tool), null);
  for (const target of [7, '', 'a\u0000b', 'a\u202eb', 'a\u2066b', 'a\u200bb', 'x'.repeat(1025)]) assert.deepEqual(read({ name: 'edit', target }), { name: 'edit', target: null });
  for (const activity of ['idle', 'retrying', 'waiting-permission', 'waiting-question', 'unknown']) assert.equal(read({ name: 'edit', target: null }, { activity }), null);
  assert.equal(read({ name: 'edit', target: null }, { archivedAt: 1 }), null);
  w.sessions(ready(row({ tool: { name: 'edit' } }), row({ tool: { name: 'read' } })));
  assert.equal(w.now(), null, 'two records of one ID prove nothing');
  w.space.dispose();
});

test('a reading lasts as long as its snapshot is current', async () => {
  const w = await live(), call = row({ tool: { name: 'read', target: 'a.ts' } });
  w.sessions(ready(call));
  w.sessions(loading());
  assert.equal(w.now()?.name, 'read', 'a routine reload keeps it, as it keeps the Running word');
  w.sessions(loading('error')); assert.equal(w.now(), null);
  w.sessions({ ...ready(call), coverage: [{ directory: DIR, state: 'loading' }] }); assert.equal(w.now(), null);
  w.sessions(ready(call)); assert.equal(w.now()?.name, 'read');
  w.sessions({ ...ready(), state: 'error' }); assert.equal(w.now(), null);
  w.sessions(ready(call)); w.projects({ kind: 'projects', state: 'ready', projects: [{ ...project, directory: '/fixture/other' }] });
  assert.equal(w.now(), null, 'another project');
  w.space.dispose();
});

test('what compares or copies session records never sees the call', async () => {
  const w = await live();
  w.sessions(ready(row())); const before = JSON.stringify([...w.space.snapshot.sessions]);
  w.sessions(ready(row({ tool: { name: 'edit', target: 'secret-name.ts' } })));
  assert.equal(w.now()?.target, 'secret-name.ts');
  assert.equal(JSON.stringify([...w.space.snapshot.sessions]), before);
  w.space.dispose();
});

test('a new call changes text in place; only a line without room asks for a paint', async () => {
  const w = workspace(), page = surfacePage(), requests: string[] = [];
  const reply = (body: unknown): GuestRequestResult => ({ status: 200, body: JSON.stringify(body) });
  let paints = 0, snapshot!: () => LiveSnapshot, lines!: typeof import('../../ui/shared/latest-call.ts');
  const spec: ViewSpec<object> = {
    surface: 'panel', maxSessionSubscriptions: 2, initialUi: () => ({}), scope: () => ({ session: 'root' }), wantProjects: () => ['alpha'], wantDetails: () => [],
    paint: (root, vc: ViewContext<object>) => { paints++; snapshot = () => vc.live; root.append(lines.latestRowLine(source, vc.env), lines.latestFact(source, vc.env)); },
  };
  const guest = startGuest(spec, { page, hostLive: true, host: { ...w.host, serviceRequest: async (q: GuestRequest) => {
    requests.push(q.path);
    return q.path === '/health' ? reply(HEALTH) : q.path === '/v1/setup' ? reply(setupRead()) : q.path === '/v1/plans' ? reply(plansPage([])) : { status: 404, body: '{"error":"not-found"}' };
  } } });
  lines = guest.ui.module('ui/shared/latest-call.ts') as typeof lines;
  try {
    guest.ready({ session: { id: 'root' }, directory: DIR }); await settle();
    const holders = () => [...page.root.querySelectorAll('[data-latest-session]')] as any[];
    const push = async (s: object) => { w.sessions(s); await settle(); };
    await push(ready(row()));
    assert.deepEqual(holders().map(h => h.hidden), [true, true]);
    let before = paints;
    await push(ready(row({ tool: { name: 'read', target: 'a.ts' } })));
    assert.equal(paints, before + 1, 'the first call needs room');
    assert.deepEqual(holders().map(h => h.textContent), ['Latest: read · a.ts', 'Latestread · a.ts']);
    const kept = holders(), reads = requests.length; before = paints;
    await push(ready(row({ tool: { name: 'edit', target: 'src/b.ts' } })));
    await push(ready(row({ tool: { name: 'bash', target: null } })));
    assert.deepEqual(holders().map(h => h.textContent), ['Latest: bash', 'Latestbash']);
    page.show(false); await push(ready(row({ tool: { name: 'grep', target: null } })));
    assert.equal(holders()[0].textContent, 'Latest: bash', 'a hidden frame writes nothing');
    assert.equal(paints, before); assert.equal(requests.length, reads);
    assert.ok(holders().every((h, i) => h === kept[i]), 'the same nodes');
    page.show(true);
    assert.equal(holders()[0].textContent, 'Latest: grep');
    await settle(); before = paints;
    await push(ready(row()));
    assert.equal(paints, before, 'a call that is gone leaves its room until the next paint');
    assert.ok(holders().every(h => h.hasAttribute('data-blank') && !h.textContent.includes('grep')));
    assert.ok(snapshot());
  } finally { guest.stop(); }
});
