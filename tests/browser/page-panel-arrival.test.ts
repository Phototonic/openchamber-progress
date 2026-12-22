// Setup or Troubleshooting opened on the full page or the rail before there is a plan: the first list must not close it, and
// a change of account, store, session, project or shown list still must. Runs each surface's own main.ts under the real
// frame controller.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { GuestRequest, GuestRequestResult } from '@openchamber/sdk';
import { guestHost, surfacePage } from './guest.ts';
import { loadUi } from './ui-modules.ts';
import { envelope, HEALTH, planPage, plansPage, setupRead, summary, SRC } from './fixtures.ts';

const items = [{ id: 't1', title: 'Task 1', kind: 'task' as const, status: 'pending' as const }];
async function settle() { for (let i = 0; i < 60; i++) await new Promise<void>(r => setImmediate(r)); }

function board(surface: 'page' | 'panel' = 'page') {
  const page = surfacePage(), state = { store: 'store-1', account: 'first', session: surface === 'panel' ? 'A' : null as string | null, directory: surface === 'panel' ? '/fixture/A' : null as string | null, plans: ['one'], held: null as Promise<void> | null };
  const reply = (value: unknown, status = 200): GuestRequestResult => ({ status, body: JSON.stringify(value) });
  const connection = guestHost({
    serviceRequest: async (q: GuestRequest) => {
      if (q.path === '/v1/setup') return reply(setupRead());
      await state.held;
      const store = { storeId: state.store, sourceBinding: { sourceId: SRC, verified: true } }, all = state.plans.map(id => summary(id, items, { ...(surface === 'panel' ? { sessionId: 'A', directory: '/fixture/A' } : {}), reportedAt: new Date().toISOString() }));
      if (q.path === '/health') return reply({ ...HEALTH, planCleanup: 1 });
      if (q.path === '/v1/plans') return reply(plansPage(all.filter(p => !q.query?.session || p.sessionId === q.query.session), null, store));
      if (q.path === '/v1/search-state') return reply({ ...envelope(store), planTaskSearch: 1, data: JSON.parse(q.query!.keys!).map((k: { plan: string }) => ({ ...k, exists: true, revision: 1, cleanup: { state: 'visible', revision: 0 } })) });
      const row = q.path === '/v1/plan' ? all.find(p => p.id === q.query!.plan) : undefined;
      return row ? reply({ ...planPage(row, items, [], undefined, []), ...store }) : reply({ error: 'not-found' }, 404);
    },
    onProjects: async () => () => {}, onWorktrees: async () => () => {}, onSessions: async () => () => {},
  });
  loadUi(`ui/${surface}/main.ts`, { page, stubs: { '@openchamber/sdk': real => ({ ...real, connectHost: () => connection.host }) } });
  const find = (selector: string) => page.root.querySelector(selector);
  return {
    state, page, find, arrive: async () => {},
    async ready() {
      connection.send('ready', { session: state.session ? { id: state.session } : null, directory: state.directory, connection: { connected: true, account: state.account }, locale: 'en', surface,
        settings: {}, item: null, theme: { mode: 'light', tokens: {} }, features: { deviceStorage: true } });
      await settle();
    },
    /** Holds every read but Setup's until the returned function runs. */
    hold() { let release!: () => void; state.held = new Promise(r => { release = r; }); return async () => { state.held = null; release(); await settle(); }; },
    async refresh() { page.document.fire('visibilitychange'); await settle(); },
    async open(kind: string) { if (surface === 'page') page.root.hook('settings-trigger')!.click(); else { page.root.hook('more-trigger')!.click(); find('[data-menu-id="settings"]')!.click(); } find(`[data-menu-id="${kind}"]`)!.click(); await settle(); },
    panel: (kind: string) => !!find(`[data-testid="surface-panel-${kind}"]`),
    plan: () => find('[data-testid="plan-title"]')?.textContent ?? null,
    stop: () => page.window.fire('pagehide'),
  };
}

for (const kind of ['setup', 'troubleshooting']) {
  test(`${kind} opened before the first list stays open when it arrives`, async () => {
    const f = board();
    try {
      const arrive = f.hold(); await f.ready(); await f.open(kind);
      assert.ok(f.panel(kind), 'opened while loading');
      await arrive();
      assert.ok(f.plan(), 'the plan is there'); assert.ok(f.panel(kind), 'still open');
    } finally { f.stop(); }
  });
}

test('Setup stays open through an empty list and the first plan after it', async () => {
  const f = board();
  try {
    f.state.plans = []; const arrive = f.hold(); await f.ready(); await f.open('setup'); await arrive();
    assert.ok(f.find('[data-testid="empty-state"]')); assert.ok(f.panel('setup'), 'nothing recorded yet');
    f.state.plans = ['one']; await f.refresh();
    assert.ok(f.plan()); assert.ok(f.panel('setup'), 'the first plan');
  } finally { f.stop(); }
});

test('another account, another store, the archive and another plan still close it', async () => {
  const cases: [string, (f: ReturnType<typeof board>) => Promise<void>][] = [
    ['another account while loading', async f => { f.state.account = 'second'; await f.ready(); }],
    ['another account after the list', async f => { await f.arrive(); f.state.account = 'second'; await f.ready(); }],
    ['another store after the list', async f => { await f.arrive(); f.state.store = 'store-2'; await f.refresh(); }],
    ['the archive', async f => { await f.arrive(); f.find('[data-testid="cleanup-archived"] button')!.click(); await settle(); }],
    ['the shown plan is gone', async f => { await f.arrive(); f.state.plans = ['two']; await f.refresh(); }],
  ];
  for (const [name, change] of cases) {
    const f = board();
    try {
      f.arrive = f.hold(); await f.ready(); await f.open('troubleshooting'); assert.ok(f.panel('troubleshooting'), name);
      await change(f); assert.equal(f.panel('troubleshooting'), false, name);
    } finally { f.stop(); }
  }
});

for (const kind of ['setup', 'troubleshooting']) {
  test(`rail: ${kind} opened before the first list stays open when it arrives, and through an empty one`, async () => {
    for (const empty of [false, true]) {
      const f = board('panel');
      try {
        if (empty) f.state.plans = [];
        const arrive = f.hold(); await f.ready(); await f.open(kind);
        assert.ok(f.panel(kind), 'opened while loading');
        await arrive(); assert.equal(!!f.plan(), !empty); assert.ok(f.panel(kind), 'still open');
        if (empty) { f.state.plans = ['one']; await f.refresh(); assert.ok(f.plan()); assert.ok(f.panel(kind), 'the first plan'); }
      } finally { f.stop(); }
    }
  });
}

test('rail: another account, store, session or project and another plan still close it', async () => {
  const cases: [string, (f: ReturnType<typeof board>) => Promise<void>][] = [
    ['another account while loading', async f => { f.state.account = 'second'; await f.ready(); }],
    ['another session while loading', async f => { f.state.session = 'B'; await f.ready(); }],
    ['another project while loading, then its list', async f => { f.state.directory = '/fixture/other'; await f.ready(); assert.equal(f.panel('troubleshooting'), false, 'at once'); await f.arrive(); }],
    ['another account after the list', async f => { await f.arrive(); f.state.account = 'second'; await f.ready(); }],
    ['another store after the list', async f => { await f.arrive(); f.state.store = 'store-2'; await f.refresh(); }],
    ['another session after the list', async f => { await f.arrive(); f.state.session = 'B'; f.state.directory = '/fixture/B'; await f.ready(); }],
    ['the shown plan is gone', async f => { await f.arrive(); f.state.plans = ['two']; await f.refresh(); }],
  ];
  for (const [name, change] of cases) {
    const f = board('panel');
    try {
      f.arrive = f.hold(); await f.ready(); await f.open('troubleshooting'); assert.ok(f.panel('troubleshooting'), name);
      await change(f); assert.equal(f.panel('troubleshooting'), false, name);
    } finally { f.stop(); }
  }
});
