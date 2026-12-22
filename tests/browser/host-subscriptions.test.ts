// Every host subscription of the rail together, over the real live workspace: the workspace streams, OpenChamber's own plans
// and workflow runs. The host here behaves as the real one: 32 at most, and a new context ends all of them without a word.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { GuestRequest, GuestRequestResult } from '@openchamber/sdk';
import type { PlanSummary } from '../../shared/progress.ts';
import { HOST_SUBSCRIPTIONS } from '../../ui/shared/live.ts';
import { guestHost, surfacePage } from './guest.ts';
import { loadUi } from './ui-modules.ts';
import { envelope, HEALTH, planPage, plansPage, setupRead, summary } from './fixtures.ts';

const items = [{ id: 'task', title: 'Reported work', kind: 'task' as const, status: 'working' as const }];
const folder = (n: number) => `/fixture/project-${n}`, project = (n: number) => `path_${n}`;
/** Session A works in project 1, B in project 2, C in project 3; more projects than the host has slots. */
const projects = Array.from({ length: 40 }, (_, i) => ({ id: project(i + 1), name: `Project ${i + 1}`, directory: folder(i + 1) }));
const HOME: Record<string, number> = { A: 1, B: 2, C: 3 };
/** One time for all: a clock that moves on between two plans would make the later one the newest. */
const REPORTED = new Date().toISOString();
const plan = (session: string, prefix = 'plan'): PlanSummary => summary(`${prefix}-${session}`, items, { sessionId: session, directory: folder(HOME[session]!), title: `Plan of ${session}`, reportedAt: REPORTED });
const card = (session: string, rev = 1) => ({ kind: 'tool', tool: 'agent_progress_report', value: `plan-${session} ${rev}` });
async function settle() { for (let i = 0; i < 60; i++) await new Promise<void>(r => setImmediate(r)); }

function rail() {
  const page = surfacePage(), state = { store: 'store-1', account: 'first', session: 'A', item: null as unknown, plans: 'plan',
    /** The session whose plan every session lists too, and whether the host still owes the first answer for its own parts. */
    shared: '', silent: false };
  let open: { kind: string; id: string }[] = [], most = 0, registered = 0;
  const reply = (value: unknown, status = 200): GuestRequestResult => ({ status, body: JSON.stringify(value) });
  /** As in the SDK: a refused registration rejects, an accepted one pushes its first snapshot. */
  const on = (kind: string, answer: (id: string) => object) => async (...args: any[]) => {
    const id = typeof args[0] === 'string' ? args[0] : '', push = args.at(-1), sub = { kind, id };
    if (open.length >= HOST_SUBSCRIPTIONS) throw Object.assign(new Error('synthetic'), { code: 'HOST_REJECTED' });
    open.push(sub); registered++; most = Math.max(most, open.length);
    queueMicrotask(() => { if (open.includes(sub) && !(state.silent && (kind === 'knowledge' || kind === 'runs'))) push(answer(id)); });
    return () => { open = open.filter(x => x !== sub); };
  };
  const connection = guestHost({
    serviceRequest: async (q: GuestRequest) => {
      const all = Object.keys(HOME).map(s => plan(s, state.plans)), { session, plan: id, keys } = q.query ?? {}, store = { storeId: state.store };
      if (q.path === '/health') return reply(HEALTH);
      if (q.path === '/v1/setup') return reply(setupRead());
      if (q.path === '/v1/plans') return reply(plansPage(all.filter(p => !session || p.sessionId === session || p.sessionId === state.shared), null, store));
      if (q.path === '/v1/search-state') return reply({ ...envelope(store), planTaskSearch: 1, data: JSON.parse(keys!).map((k: { plan: string }) => ({ ...k, exists: all.some(p => p.id === k.plan), revision: 1, cleanup: { state: 'visible', revision: 0 } })) });
      const row = q.path === '/v1/plan' ? all.find(p => p.id === id) : undefined;
      return row ? reply({ ...planPage(row, items, [], undefined, []), ...store }) : reply({ error: 'not-found' }, 404);
    },
    onProjects: on('projects', () => ({ kind: 'projects', state: 'ready', projects })),
    onWorktrees: on('worktrees', projectId => ({ kind: 'worktrees', projectId, state: 'ready', worktrees: [] })),
    onSessions: on('sessions', projectId => ({ kind: 'sessions', projectId, state: 'ready', coverage: [], sessions: Object.keys(HOME).filter(s => project(HOME[s]!) === projectId)
      .map(id => ({ id, projectId, directory: folder(HOME[id]!), title: id, parentId: null, archivedAt: null, worktree: null, activity: 'idle', outcome: null })) })),
    onKnowledge: on('knowledge', projectId => ({ kind: 'knowledge', projectId, state: 'ready', plansTotal: 3, todosTotal: 0, complete: true, todos: [],
      plans: Object.keys(HOME).map(s => ({ id: `own-${s}`, title: `Written for ${s}`, source: 'personal', createdAt: 1, progress: null, sessionId: s })) })),
    onWorkflowRuns: on('runs', sessionId => ({ kind: 'workflow-runs', sessionId, state: 'ready', runsTotal: 1, complete: true, runs: [{ id: `run-${sessionId}`, sessionId, name: `Run of ${sessionId}`, description: '',
      state: 'running', attempt: 1, createdAt: 1, startedAt: 2, endedAt: null, currentPhase: null, phases: [], agentsTotal: 0, agents: [] }] })),
    listProjects: async () => ({ state: 'ready', projects }), listKnowledge: async () => ({}), listWorkflowRuns: async () => ({}),
  });
  loadUi('ui/panel/main.ts', { page, stubs: { '@openchamber/sdk': real => ({ isGuestToolItem: real.isGuestToolItem, connectHost: () => connection.host }) } });
  const text = (id: string) => page.root.querySelector(`[data-testid="${id}"]`)?.textContent ?? null;
  const send = async () => {
    connection.send('ready', { session: { id: state.session }, directory: folder(HOME[state.session]!), connection: { connected: true, account: state.account }, locale: 'en', surface: 'panel', settings: {}, item: state.item,
      theme: { mode: 'light', tokens: {} }, features: { deviceStorage: true } });
    await settle();
  };
  return {
    page, state, text, send, card: async (item: unknown) => { state.item = item; connection.send('item', item); await settle(); },
    /** The host ends every subscription when the frame's context changes. */
    drop() { open = []; registered = 0; },
    ids: (kind: string) => open.filter(x => x.kind === kind).map(x => x.id),
    get open() { return open.length; }, get most() { return most; }, get registered() { return registered; },
    shown: () => [text('plan-title'), text('session-plans'), text('workflow-entry')],
    stop: () => page.window.fire('pagehide'),
  };
}
const own = (session: string) => [`Plan of ${session}`, `From plan:Written for ${session}`, '1 workflow running'];
function whole(f: ReturnType<typeof rail>, session: string, when: string) {
  assert.deepEqual(f.shown(), own(session), when);
  assert.deepEqual([f.ids('projects').length, f.ids('knowledge'), f.ids('runs')], [1, [project(HOME[session]!)], [session]], when);
  assert.ok(f.ids('sessions').includes(project(HOME[session]!)), when);
  assert.ok(f.ids('worktrees').length > 1 && new Set(f.ids('worktrees')).size === f.ids('worktrees').length, when);
  assert.ok(f.most <= HOST_SUBSCRIPTIONS, `${when}: ${f.most} at once`);
}

test('a new session, account or store starts every subscription again, within the host\'s limit', async () => {
  const f = rail();
  try {
    await f.send(); whole(f, 'A', 'at first');
    const full = f.open; assert.ok(full >= HOST_SUBSCRIPTIONS - 5, 'the workspace streams take the slots that are not kept free');
    f.state.session = 'B'; f.drop(); await f.send(); whole(f, 'B', 'another session');
    f.state.account = 'second'; f.drop(); await f.send(); whole(f, 'B', 'another account');
    f.state.store = 'store-2'; f.drop(); f.page.document.fire('visibilitychange'); await settle(); whole(f, 'B', 'another store');
    assert.equal(f.open, full, 'nothing is held twice');
  } finally { f.stop(); await settle(); }
  assert.equal(f.open, 0, 'a closed frame holds nothing');
});

test('another account or store takes the previous one\'s plans and runs away before the host has answered', async () => {
  for (const change of ['account', 'store'] as const) {
    const f = rail();
    try {
      await f.send(); whole(f, 'A', 'at first');
      f.state[change] = 'other'; f.state.silent = true; f.drop();
      if (change === 'account') await f.send(); else { f.page.document.fire('visibilitychange'); await settle(); }
      assert.deepEqual(f.shown(), ['Plan of A', null, null], change);
      assert.deepEqual([f.ids('knowledge'), f.ids('runs')], [[project(1)], ['A']], change);
    } finally { f.stop(); }
  }
});

test('a card that arrives together with another session opens in that session, not in the one before', async () => {
  const f = rail();
  try {
    f.state.shared = 'C'; await f.send(); assert.equal(f.text('plan-title'), 'Plan of A');
    f.state.session = 'B'; f.state.item = card('C'); f.drop(); await f.send();
    assert.equal(f.text('plan-title'), 'Plan of C');
  } finally { f.stop(); }
});

test('a card of another session\'s plan shows that plan alone; the way back brings the session\'s own parts again', async () => {
  const f = rail();
  try {
    await f.send(); await f.card(card('C'));
    assert.deepEqual(f.shown(), ['Plan of C', null, null], 'neither session\'s plans or runs stand beside it');
    assert.equal(f.text('subagent-entry'), null);
    assert.deepEqual([f.ids('knowledge'), f.ids('runs')], [[], []]);
    // The host ends everything while the exact plan is read, for example with a new account.
    f.state.account = 'second'; f.drop(); await f.send();
    assert.deepEqual(f.shown(), ['Plan of C', null, null]); assert.equal(f.ids('projects').length, 1);
    f.page.root.querySelector('[data-testid="session-action-reset"] button')!.click(); await settle();
    whole(f, 'A', 'after Show current session');
    await f.card(card('C', 2)); f.state.session = 'C'; f.state.item = null; f.drop(); await f.send();
    whole(f, 'C', 'in the chat the card came from');
  } finally { f.stop(); }
});

test('another account or store without the card\'s plan opens nothing by itself when the host repeats the card', async () => {
  for (const change of ['account', 'store'] as const) {
    const f = rail();
    try {
      f.state.item = card('A'); await f.send(); whole(f, 'A', 'opened by its card');
      f.state[change] = 'other'; f.state.plans = 'other'; f.drop();
      if (change === 'account') await f.send(); else { f.page.document.fire('visibilitychange'); await settle(); }
      // The host sends its state again, for example with a theme change.
      await f.send();
      assert.equal(f.text('mention-plan-unavailable'), null, change); whole(f, 'A', change);
    } finally { f.stop(); }
  }
});
