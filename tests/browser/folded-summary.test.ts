// The line the host shows beside the folded Work Status section: what it says, when it is cleared, and that an older host
// is never asked. The host behaves as the real one: it forgets the text with the session or project it was for.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { GuestRequest, GuestRequestResult } from '@openchamber/sdk';
import { guestHost, surfacePage, viewContext } from './guest.ts';
import { loadUi } from './ui-modules.ts';
import { envelope, HEALTH, planPage, plansPage, setupRead, summary, SRC } from './fixtures.ts';

const items = Array.from({ length: 9 }, (_, i) => ({ id: `t${i}`, title: `Task ${i + 1}`, kind: 'task' as const, status: i < 4 ? 'done' as const : 'pending' as const }));
const plan = (session: string) => summary(`plan-${session}`, items, { sessionId: session, directory: `/fixture/${session}`, reportedAt: new Date().toISOString() });
async function settle() { for (let i = 0; i < 60; i++) await new Promise<void>(r => setImmediate(r)); }

function section(features: Record<string, true> = { statusSummary: true }) {
  const page = surfacePage(), state = { store: 'store-1', account: 'first', session: 'A' as string | null, plans: true, verified: true, down: false, refuse: false, scope: 0, locale: 'en', held: null as Promise<void> | null, selecting: false };
  (page.document as any).getSelection = () => ({ isCollapsed: !state.selecting, rangeCount: 1, getRangeAt: () => ({ intersectsNode: () => true }) });
  let text: string | null = null, last = '';
  const calls: (string | null)[] = [];
  const reply = (value: unknown, status = 200): GuestRequestResult => ({ status, body: JSON.stringify(value) });
  const connection = guestHost({
    serviceRequest: async (q: GuestRequest) => {
      await state.held;
      if (state.down) return reply({ error: 'busy' }, 503);
      const { session, plan: id, keys } = q.query ?? {}, store = { storeId: state.store, sourceBinding: { sourceId: SRC, verified: state.verified } };
      const all = state.plans ? ['A', 'B'].map(plan) : [];
      if (q.path === '/health') return reply(HEALTH);
      if (q.path === '/v1/setup') return reply(setupRead());
      if (q.path === '/v1/plans') return reply(plansPage(all.filter(p => !session || p.sessionId === session), null, store));
      if (q.path === '/v1/search-state') return reply({ ...envelope(store), planTaskSearch: 1, data: JSON.parse(keys!).map((k: { plan: string }) => ({ ...k, exists: all.some(p => p.id === k.plan), revision: 1, cleanup: { state: 'visible', revision: 0 } })) });
      const row = q.path === '/v1/plan' ? all.find(p => p.id === id) : undefined;
      return row ? reply({ ...planPage(row, items, [], undefined, []), ...store }) : reply({ error: 'not-found' }, 404);
    },
    setHeight: async () => {},
    setStatusSummary: async (next: string | null) => { calls.push(next); if (state.refuse) throw Object.assign(new Error('synthetic'), { code: 'HOST_REJECTED' }); text = next; },
    onProjects: async () => () => {}, onWorktrees: async () => () => {}, onSessions: async () => () => {},
  });
  loadUi('ui/status/main.ts', { page, stubs: { '@openchamber/sdk': real => ({ ...real, connectHost: () => connection.host }) } });
  const send = async () => {
    const key = JSON.stringify([state.session]); if (key !== last) { last = key; state.scope++; text = null; }
    connection.send('ready', { session: state.session ? { id: state.session } : null, directory: state.session && `/fixture/${state.session}`, connection: { connected: true, account: state.account }, locale: state.locale, surface: 'status',
      settings: {}, item: null, theme: { mode: 'light', tokens: {} }, features: { deviceStorage: true, ...features }, ...(features.statusSummary ? { statusScope: state.scope } : {}) });
    await settle();
  };
  return { state, calls, send, get text() { return text; }, refresh: async () => { page.document.fire('visibilitychange'); await settle(); }, stop: () => page.window.fire('pagehide') };
}
const clock = /^4\/9 · [A-Z][a-z]{2} \d{1,2} \d{1,2}:\d{2}\s[AP]M$/u;

test('it says the count and the date and time it was read, and follows the session', async () => {
  const f = section();
  try {
    await f.send(); assert.match(f.text!, clock);
    const sent = f.calls.length; await f.send(); assert.equal(f.calls.length, sent, 'the same text is sent once');
    // The other session has the same counts in the same minute: the host forgot the text, so it is sent again.
    f.state.session = 'B'; await f.send(); assert.match(f.text!, clock);
    f.state.session = null; await f.send(); assert.equal(f.text, null, 'no session');
  } finally { f.stop(); }
});

test('it is cleared without a plan, by a failed or unverified read, and by another account or store', async () => {
  const cases: [string, (f: ReturnType<typeof section>) => Promise<void>][] = [
    ['no plan', async f => { f.state.plans = false; await f.refresh(); }],
    ['failed read', async f => { f.state.down = true; await f.refresh(); }],
    ['unverified', async f => { f.state.verified = false; await f.refresh(); }],
    ['another account, not read yet', async f => { f.state.account = 'second'; f.state.down = true; await f.send(); }],
    ['another store without the plan', async f => { f.state.store = 'store-2'; f.state.plans = false; await f.refresh(); }],
    // This session was read before: what is remembered of it is not published until it is read again.
    ['back in a remembered session, read fails', async f => { f.state.session = 'B'; await f.send(); assert.match(f.text!, clock); f.state.down = true; f.state.session = 'A'; await f.send(); }],
  ];
  for (const [name, change] of cases) {
    const f = section();
    try {
      await f.send(); assert.match(f.text!, clock, name);
      await change(f); assert.equal(f.text, null, name);
    } finally { f.stop(); }
  }
});

test('a session left without a read elsewhere is read again before its count returns', async () => {
  const f = section();
  try {
    await f.send(); assert.match(f.text!, clock);
    f.state.down = true; f.state.session = 'B'; await f.send(); assert.equal(f.text, null);
    let release!: () => void; f.state.held = new Promise(r => { release = r; }); f.state.down = false;
    const sent = f.calls.length; f.state.session = 'A'; await f.send();
    assert.ok(f.calls.slice(sent).every(x => x === null), 'nothing remembered is sent while the read is on its way');
    f.state.held = null; release(); await settle(); assert.match(f.text!, clock);
  } finally { f.stop(); }
});

test('a failed read clears it even while selected text holds back the repaint', async () => {
  const f = section();
  try {
    await f.send(); assert.match(f.text!, clock);
    f.state.selecting = true; f.state.down = true; await f.refresh(); assert.equal(f.text, null);
    f.state.down = false; await f.refresh(); assert.match(f.text!, clock);
  } finally { f.stop(); }
});

test('an account or store that has the plan too gets a new text, and a good read brings it back after a failure', async () => {
  const f = section();
  try {
    await f.send(); let sent = f.calls.length;
    f.state.account = 'second'; await f.send(); assert.match(f.text!, clock); assert.deepEqual(f.calls.slice(sent).map(x => x === null), [true, false], 'cleared, then read');
    // The new store has the same counts in the same minute: still cleared first, with the other host reads.
    sent = f.calls.length; f.state.store = 'store-2'; await f.refresh(); assert.match(f.text!, clock); assert.deepEqual(f.calls.slice(sent).map(x => x === null), [true, false], 'cleared, then the new store');
    sent = f.calls.length; f.state.down = true; await f.refresh(); assert.equal(f.text, null);
    f.state.down = false; await f.refresh(); assert.match(f.text!, clock);
  } finally { f.stop(); }
});

test('an older host is never asked, and a refusal is quiet and tried again with the next read', async () => {
  const old = section({});
  try { await old.send(); await old.refresh(); old.state.down = true; await old.refresh(); assert.deepEqual(old.calls, []); } finally { old.stop(); }
  const f = section();
  try {
    f.state.refuse = true; await f.send(); assert.equal(f.text, null); assert.ok(f.calls.length);
    f.state.refuse = false; await f.refresh(); assert.match(f.text!, clock);
  } finally { f.stop(); }
});

test('the text in each language, in the host\'s time format, within the host\'s limit', () => {
  const { exports: { foldedText } } = loadUi('ui/status/folded-summary.ts');
  const at = new Date(2026, 4, 4, 14, 5).getTime();
  const read = (locale: string, counts = { done: 4, total: 9 }, extra = {}) => foldedText(viewContext({ read: { binding: { verified: true } }, lastGoodAt: at, env: { locale, boundSource: SRC }, ...extra }), { sourceId: SRC, counts, working: ['t4'] });
  assert.equal(read('en').replace(/\s/gu, ' '), '4/9 · May 4 2:05 PM');
  assert.equal(read('en-GB'), '4/9 · 4 May 14:05');
  assert.equal(read('ru'), '4/9 · 4 мая 14:05');
  assert.equal(read('zh-CN'), '4/9 · 5月4日 14:05');
  for (const locale of ['en', 'ru', 'zh-CN']) assert.ok(read(locale, { done: 99_999, total: 99_999 }).length <= 60);
  assert.equal(read('en', { done: 0, total: 0 }), null, 'nothing to count');
  assert.equal(read('en', undefined, { lastGoodAt: null }), null);
  assert.equal(read('en', undefined, { env: { locale: 'en', boundSource: 'src_other' } }), null, 'a plan of another setup');
});
