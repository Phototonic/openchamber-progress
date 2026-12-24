// When the panel's real frame (ui/panel/main.ts under ui/shared/app.ts) updates the mark on its closed icon: at a change of
// account or store, and when a list in several windows has been checked. What counts as new: rail-dot.test.ts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { GuestRequest, GuestRequestResult } from '@openchamber/sdk';
import { INBOX_WINDOW } from '../fixtures/attention-contracts.ts';
import { guestHost, scriptedLive, surfacePage } from './guest.ts';
import { loadUi } from './ui-modules.ts';
import { HEALTH, planPage, plansPage, setupRead, SRC, summary } from './fixtures.ts';

const items = [{ id: 'task', title: 'Reported work', kind: 'task' as const, status: 'working' as const }];
const plan = summary('plan-alpha', items, { sessionId: 'A' });
async function settle() { for (let i = 0; i < 30; i++) await new Promise<void>(r => setImmediate(r)); }

async function rail(windows: string[][]) {
  const page = surfacePage(), badges: (number | null)[] = [], requests: string[] = [];
  /** `windows`: the tasks that wait, one list for each window; `skipped`: the plans that cannot be read, in the first one. */
  const state = { account: 'first', store: 'store-1', down: false, windows, skipped: 0 };
  const reply = (value: unknown, status = 200): GuestRequestResult => ({ status, body: JSON.stringify(value) });
  const window = (at: number) => {
    const last = at === state.windows.length - 1, gapped = state.skipped > 0;
    return { ...structuredClone(INBOX_WINDOW), storeId: state.store, sourceBinding: { sourceId: SRC, verified: true }, nextCursor: last ? null : `window-${at + 1}`,
      rows: state.windows[at]!.map(id => ({ ...structuredClone(INBOX_WINDOW.rows[0]!), source: SRC, plan: `plan-${id}`, task: { id, title: `Task ${id}`, kind: 'task', status: 'blocked' } })),
      counts: { needsYou: state.windows.slice(0, at + 1).flat().length, alsoBlocked: 0 },
      coverage: { kind: 'observed-current', complete: last && !gapped, exhausted: last, gapped, skippedRecords: state.skipped, reasons: gapped ? ['invalid-snapshot'] : [] } };
  };
  const connection = guestHost({
    setBadge: async (count: number | null) => { badges.push(count); },
    serviceRequest: async (q: GuestRequest) => {
      requests.push(q.path);
      if (state.down) return reply({ error: 'storage' }, 503);
      if (q.path === '/health') return reply({ ...HEALTH, needsYouInbox: 1 });
      if (q.path === '/v1/setup') return reply(setupRead());
      if (q.path === '/v1/plans') return reply(plansPage([plan], null, { storeId: state.store, needsYou: window(0) }));
      if (q.path === '/v1/needs-you') return reply(window(Number(q.query!.cursor!.slice('window-'.length))));
      return q.path === '/v1/plan' ? reply({ ...planPage(plan, items, [], undefined, []), storeId: state.store }) : reply({ error: 'not-found' }, 404);
    },
  });
  let report!: (entries: object[]) => void;
  class IntersectionObserver { constructor(listener: typeof report) { report = listener; } observe() {} disconnect() {} }
  loadUi('ui/panel/main.ts', { page, globals: { IntersectionObserver }, stubs: { '@openchamber/sdk': real => ({ isGuestToolItem: real.isGuestToolItem, connectHost: () => connection.host }), 'ui/shared/live.ts': scriptedLive().stub } });
  const ready = async () => {
    connection.send('ready', { session: { id: 'A' }, directory: '/fixture/Alpha', connection: { connected: true, account: state.account }, locale: 'en', surface: 'panel', settings: {}, item: null,
      theme: { mode: 'light', tokens: {} }, features: { deviceStorage: true } });
    await settle();
  };
  await ready();
  return {
    state, badges, requests, ready,
    /** The next refresh of the frame, sooner or later after a failed one, and all that it starts. */
    async refresh() { page.reach(3000, 8000); await settle(); },
    close() { report([{ isIntersecting: false, intersectionRatio: 0 }]); },
    stop: () => page.window.fire('pagehide'),
  };
}

test('another account or store takes the mark away, also when nothing can be read for it', async () => {
  for (const change of ['account', 'store'] as const) {
    const f = await rail([['a']]);
    try {
      f.close(); f.state.windows = [['a', 'b']]; await f.refresh();
      assert.deepEqual(f.badges, [1], change);
      f.state[change] = 'other';
      // An account is told by the host, a store only by a reading.
      if (change === 'account') { f.state.down = true; await f.ready(); } else await f.refresh();
      assert.deepEqual(f.badges, [1, null], change);
      f.state.down = false; await f.refresh();
      assert.deepEqual(f.badges, [1, null], `${change}: what waits there is the new baseline`);
      f.state.windows = [['a', 'b', 'c']]; await f.refresh();
      assert.deepEqual(f.badges, [1, null, 1], change);
    } finally { f.stop(); }
  }
});

test('a list in several windows with an unreadable plan is marked, and cleared when the item is answered', async () => {
  for (const skipped of [1, 0]) {
    const f = await rail([['a'], ['b']]);
    try {
      f.state.skipped = skipped;
      for (let n = 0; n < 4; n++) await f.refresh();
      f.close(); assert.deepEqual(f.badges, []);
      const from = f.requests.length;
      f.state.windows = [['a'], ['b', 'c']]; await f.refresh();
      assert.deepEqual(f.badges, [1], `${skipped} unreadable`);
      f.state.windows = [['a'], ['b']]; await f.refresh();
      assert.deepEqual(f.badges, [1, null], `${skipped} unreadable`);
      // A new first window starts the list again: the mark waits until its other window is read.
      f.state.windows = [['a', 'd'], ['b']]; await f.refresh();
      assert.deepEqual(f.badges, [1, null]);
      await f.refresh();
      assert.deepEqual(f.badges, [1, null, 1], `${skipped} unreadable`);
      assert.deepEqual(['/v1/plans', '/v1/needs-you'].map(path => f.requests.slice(from).filter(r => r === path).length), [4, 3], 'one list and at most one window for each refresh, as before');
    } finally { f.stop(); }
  }
});

test('an item whose plan could not be read once while the panel was open is not marked later', async () => {
  const f = await rail([['a', 'b']]);
  try {
    f.state.windows = [['a']]; f.state.skipped = 1; await f.refresh();
    f.close(); f.state.windows = [['a', 'b']]; f.state.skipped = 0; await f.refresh();
    assert.deepEqual(f.badges, []);
    f.state.windows = [['a', 'b', 'c']]; await f.refresh();
    assert.deepEqual(f.badges, [1]);
  } finally { f.stop(); }
});
