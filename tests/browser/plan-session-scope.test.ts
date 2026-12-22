// What OpenChamber itself keeps about a session stands with that session's plan only: a rail may show a plan that another
// session leads, and the two must never mix.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { GuestRequest, GuestRequestResult } from '@openchamber/sdk';
import type { PlanSummary } from '../../shared/progress.ts';
import { EMPTY_LIVE, type LiveSnapshot } from '../../ui/shared/live.ts';
import { guestHost, scriptedLive, surfacePage } from './guest.ts';
import { loadUi } from './ui-modules.ts';
import { HEALTH, OTHER_SRC, planPage, plansPage, setupRead, SRC, summary } from './fixtures.ts';

const items = [{ id: 'task', title: 'Reported work', kind: 'task' as const, status: 'working' as const }];
const plan = (id: string, session: string, directory: string, extra: Partial<PlanSummary> = {}) => summary(id, items, { sessionId: session, directory, title: `Title of ${id}`, reportedAt: new Date().toISOString(), ...extra });
async function settle() { for (let i = 0; i < 12; i++) await new Promise<void>(r => setImmediate(r)); }

const projects = [{ id: 'path_alpha', name: 'Alpha', directory: '/fixture/Alpha' }, { id: 'path_beta', name: 'Beta', directory: '/fixture/Beta' }];
const session = (id: string, projectId: string, directory: string) => ({ id, projectId, directory, title: id, parentId: null, archivedAt: null, worktree: null, activity: 'idle' as const, outcome: null });
const LIVE: LiveSnapshot = { ...EMPTY_LIVE, projectsState: 'ready', projects, sessions: new Map([
  ['path_alpha', { state: 'ready', records: [session('A', 'path_alpha', '/fixture/Alpha')] }], ['path_beta', { state: 'ready', records: [session('B', 'path_beta', '/fixture/Beta')] }],
]) };
const known = (projectId: string) => ({ kind: 'knowledge', projectId, state: 'ready', plansTotal: 1, todosTotal: 0, complete: true, todos: [],
  plans: [{ id: `own-${projectId}`, title: projectId === 'path_alpha' ? 'Written for A' : 'Written for B', source: 'personal', createdAt: 1, progress: null, sessionId: projectId === 'path_alpha' ? 'A' : 'B' }] });
const ran = (sessionId: string) => ({ kind: 'workflow-runs', sessionId, state: 'ready', runsTotal: 1, complete: true,
  runs: [{ id: `run-${sessionId}`, sessionId, name: 'Check the site', description: '', state: 'running', attempt: 1, createdAt: 1, startedAt: 2, endedAt: null, currentPhase: null, phases: [], agentsTotal: 0, agents: [] }] });

/** The rail of a session that takes part in every one of `rows`, whoever leads them. */
function rail(rows: PlanSummary[]) {
  const page = surfacePage(), followed = new Set<string>(), sessions = new Set<string>(), stored = new Map<string, unknown>();
  const reply = (value: unknown, status = 200): GuestRequestResult => ({ status, body: JSON.stringify(value) });
  const connection = guestHost({
    serviceRequest: async (q: GuestRequest) => {
      const { source, plan: id } = q.query ?? {};
      if (q.path === '/health') return reply(HEALTH);
      if (q.path === '/v1/setup') return reply(setupRead());
      if (q.path === '/v1/plans') return reply(plansPage(rows));
      const row = q.path === '/v1/plan' ? rows.find(r => r.sourceId === source && r.id === id) : undefined;
      return row ? reply(planPage(row, items, [], undefined, [])) : reply({ error: 'not-found' }, 404);
    },
    storage: { get: async (key: string) => stored.get(key), set: async (key: string, value: unknown) => { stored.set(key, value); }, delete: async () => {}, keys: async () => [...stored.keys()] },
    onKnowledge: async (id: string, push: (s: unknown) => void) => { followed.add(id); push(known(id)); return () => { followed.delete(id); }; },
    onWorkflowRuns: async (id: string, push: (s: unknown) => void) => { sessions.add(id); push(ran(id)); return () => { sessions.delete(id); }; },
    listProjects: async () => ({ state: 'ready', projects }),
  });
  const { live, stub } = scriptedLive();
  live.snapshot = LIVE;
  loadUi('ui/panel/main.ts', { page, stubs: { '@openchamber/sdk': real => ({ isGuestToolItem: real.isGuestToolItem, connectHost: () => connection.host }), 'ui/shared/live.ts': stub } });
  const text = (id: string) => page.root.querySelector(`[data-testid="${id}"]`)?.textContent ?? null;
  return {
    page, followed, sessions, text, send: connection.send,
    /** The chosen plan is the one remembered for the session. */
    async open(id: string, choice?: string) {
      if (choice) stored.set(`rail-plan:${id}`, choice);
      connection.send('ready', { session: { id }, directory: id === 'A' ? '/fixture/Alpha' : '/fixture/Beta', connection: { connected: true, account: 'account-example' },
        locale: 'en', surface: 'panel', settings: {}, item: null, theme: { mode: 'light', tokens: {} }, features: { deviceStorage: true } });
      await settle();
    },
    stop: () => page.window.fire('pagehide'),
  };
}

test('"From plan" under a plan speaks for the session that leads it, not for the one that only helps', async () => {
  for (const [choice, title, line, project] of [['own', 'Title of own', 'From plan:Written for A', 'path_alpha'], ['helped', 'Title of helped', 'From plan:Written for B', 'path_beta']] as const) {
    const f = rail([plan('own', 'A', '/fixture/Alpha'), plan('helped', 'B', '/fixture/Beta')]);
    try {
      await f.open('A', `${SRC}/${choice}`);
      assert.equal(f.text('plan-title'), title); assert.equal(f.text('session-plans'), line);
      assert.deepEqual([...f.followed], [project], 'only the project the line needs is followed');
    } finally { f.stop(); }
  }
});

test('a plan of another setup has no "From plan": its session IDs mean nothing here', async () => {
  const f = rail([plan('foreign', 'A', '/fixture/Alpha', { sourceId: OTHER_SRC })]);
  try {
    await f.open('A');
    assert.equal(f.text('plan-title'), 'Title of foreign'); assert.equal(f.text('session-plans'), null);
  } finally { f.stop(); }
});

test('the selected session\'s workflow runs stay away from a plan that another session or setup leads', async () => {
  const rows = [plan('own', 'A', '/fixture/Alpha'), plan('helped', 'B', '/fixture/Beta'), plan('foreign', 'A', '/fixture/Alpha', { sourceId: OTHER_SRC })];
  for (const [choice, sessions] of [[`${SRC}/own`, ['A']], [`${SRC}/helped`, []], [`${OTHER_SRC}/foreign`, []]] as const) {
    const f = rail(rows);
    try {
      await f.open('A', choice);
      assert.equal(f.text('plan-title'), `Title of ${choice.split('/')[1]}`);
      assert.equal(f.text('workflow-entry'), sessions.length ? '1 workflow running' : null, choice);
      assert.deepEqual([...f.sessions], sessions);
    } finally { f.stop(); }
  }
  const f = rail([]);
  try { await f.open('A'); assert.equal(f.text('workflow-entry'), '1 workflow running', 'without a reported plan they are the session\'s own'); } finally { f.stop(); }
});
