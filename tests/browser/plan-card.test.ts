// Open on a report card in the chat, through the real rail and frame controller against a scripted service.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { GuestRequest, GuestRequestResult } from '@openchamber/sdk';
import type { PlanSummary } from '../../shared/progress.ts';
import { progressItem } from '../../ui/shared/session-context.ts';
import { CARD_COPY, cardProblem, locateCardPlan } from '../../ui/shared/plan-card.ts';
import { guestHost, scriptedLive, surfacePage } from './guest.ts';
import { loadUi } from './ui-modules.ts';
import { envelope, HEALTH, OTHER_SRC, planPage, plansPage, setupRead, SRC, summary } from './fixtures.ts';

const items = [{ id: 'task', title: 'Reported work', kind: 'task' as const, status: 'working' as const }];
type Row = { plan: PlanSummary; state?: 'visible' | 'archived' | 'deleted' };
const plan = (id: string, session: string, extra: Partial<PlanSummary> = {}) => summary(id, items, { sessionId: session, title: `Title of ${id}`, reportedAt: new Date().toISOString(), ...extra });
const card = (id: string, rev = 1) => ({ kind: 'tool', tool: 'agent_progress_report', value: `${id} ${rev}` });
async function settle() { for (let i = 0; i < 12; i++) await new Promise<void>(r => setImmediate(r)); }

function rail(rows: Row[]) {
  const page = surfacePage(), requests: GuestRequest[] = [], stored = new Map<string, unknown>();
  const service: { down: boolean; held: Promise<void> | null } = { down: false, held: null };
  const reply = (value: unknown, status = 200): GuestRequestResult => ({ status, body: JSON.stringify(value) });
  const asked: string[] = [];
  const connection = guestHost({
    openSurface: async (id: string) => { asked.push(id); },
    serviceRequest: async (q: GuestRequest) => {
      requests.push(q);
      if (service.held && q.path === '/v1/search-state') await service.held;
      if (service.down && q.path !== '/health') return reply({ error: 'storage' }, 503);
      const { source, plan: id, session, keys } = q.query ?? {};
      if (q.path === '/health') return reply({ ...HEALTH, planCleanup: 1 });
      if (q.path === '/v1/setup') return reply(setupRead());
      if (q.path === '/v1/plans') return reply(plansPage(rows.filter(r => (r.state ?? 'visible') === 'visible' && (!session || r.plan.sessionId === session)).map(r => r.plan)));
      if (q.path === '/v1/search-state') return reply({ ...envelope(), planTaskSearch: 1, data: JSON.parse(keys!).map((k: { source: string; plan: string }) => {
        const row = rows.find(r => r.plan.sourceId === k.source && r.plan.id === k.plan), state = row?.state ?? 'visible', exists = !!row && state !== 'deleted';
        return { ...k, exists, revision: exists ? row!.plan.revision : null, cleanup: { state, revision: state === 'visible' ? 0 : 1 } };
      }) });
      const row = q.path === '/v1/plan' ? rows.find(r => r.plan.sourceId === source && r.plan.id === id && r.state !== 'deleted') : undefined;
      return row ? reply(planPage(row.state === 'archived' ? { ...row.plan, cleanup: { state: 'archived', revision: 1 } } : row.plan, items, [], undefined, [])) : reply({ error: 'not-found' }, 404);
    },
    storage: { get: async (key: string) => stored.get(key), set: async (key: string, value: unknown) => { stored.set(key, value); }, delete: async (key: string) => { stored.delete(key); }, keys: async () => [...stored.keys()] },
  });
  const { stub } = scriptedLive();
  loadUi('ui/panel/main.ts', { page, stubs: { '@openchamber/sdk': real => ({ isGuestToolItem: real.isGuestToolItem, connectHost: () => connection.host }), 'ui/shared/live.ts': stub } });
  const text = (id: string) => page.root.querySelector(`[data-testid="${id}"]`)?.textContent ?? null;
  return {
    page, requests, asked, service, stored, send: connection.send, text,
    ready: (session: string | null, item: unknown = null, extra: object = {}) => connection.send('ready', { session: session ? { id: session } : null, directory: '/fixture/Alpha', connection: { connected: true, account: 'account-example' },
      locale: 'en', surface: 'panel', settings: {}, item, theme: { mode: 'light', tokens: {} }, features: { deviceStorage: true }, ...extra }),
    title: () => text('plan-title'), scope: () => text('mention-plan-scope'), problem: () => text('mention-plan-unavailable'),
    click: (id: string) => page.root.querySelector(`[data-testid="${id}"] button`)!.click(),
    stop: () => page.window.fire('pagehide'),
  };
}
const two = () => [{ plan: plan('first', 'A') }, { plan: plan('second', 'A') }];

const reads = (f: ReturnType<typeof rail>, path: string) => f.requests.filter(q => q.path === path).length;

test('a card opens exactly its plan among several of the session, as an ordinary choice', async () => {
  const f = rail(two());
  try {
    f.ready('A'); await settle();
    const automatic = f.title();
    for (const id of ['second', 'first', 'second']) {
      const before = f.requests.length;
      f.send('item', card(id)); await settle();
      assert.equal(f.title(), `Title of ${id}`);
      assert.equal(f.scope(), null, 'the current session stays the scope');
      assert.equal(f.requests.slice(before).some(q => q.path === '/v1/plans' || q.path === '/v1/search-state'), false, 'the open rail already lists it');
    }
    assert.ok(automatic);
    assert.deepEqual([...f.stored.values()].filter(v => typeof v === 'string' && v.includes('/')), [`${SRC}/second`], 'remembered for the session like a choice in the picker');
  } finally { f.stop(); }
});

test('a rail opened by the click shows the plan at once, never another one first', async () => {
  const f = rail(two());
  try {
    const titles = new Set<string | null>();
    f.ready('A', card('first'));
    for (let i = 0; i < 40; i++) { await new Promise<void>(r => setImmediate(r)); titles.add(f.title()); }
    assert.deepEqual([...titles].filter(Boolean), ['Title of first']);
    assert.equal(f.scope(), null);
  } finally { f.stop(); }
});

test('a repeat of the item without a click never undoes a later choice; a newer card of the plan opens it', async () => {
  const f = rail(two());
  try {
    f.ready('A', card('first')); await settle();
    f.send('item', card('second')); await settle();
    assert.equal(f.title(), 'Title of second');
    // The host pushes its state again, for example with a theme change.
    f.ready('A', card('second'), { theme: { mode: 'dark', tokens: {} } }); f.send('item', card('second')); await settle();
    f.send('item', card('first', 2)); await settle();
    assert.equal(f.title(), 'Title of first');
    f.ready('A', card('first', 2), { theme: { mode: 'light', tokens: {} } }); await settle();
    assert.equal(f.title(), 'Title of first');
    f.send('item', card('second', 5)); await settle();
    assert.equal(f.title(), 'Title of second');
  } finally { f.stop(); }
});

test('a plan of another session opens by its own address and Show current session leads back', async () => {
  const f = rail([...two(), { plan: plan('elsewhere', 'B', { directory: '/fixture/Beta' }) }]);
  try {
    f.ready('A'); await settle();
    f.send('item', card('elsewhere')); await settle();
    assert.equal(f.title(), 'Title of elsewhere');
    assert.match(f.scope()!, new RegExp(CARD_COPY.en.scope));
    f.click('session-action-reset'); await settle();
    assert.equal(f.scope(), null); assert.match(f.title()!, /first|second/);
    f.send('item', card('elsewhere')); await settle();
    assert.equal(f.scope(), null, 'a repeat of the same item does not undo the reset');
    f.send('item', card('elsewhere', 2)); await settle();
    assert.equal(f.title(), 'Title of elsewhere');
    f.send('session', { id: 'B' }); await settle();
    assert.equal(f.scope(), null, 'changing chats returns to the chat in view');
  } finally { f.stop(); }
});

test('a card opened over a pinned session leads back to the chat on screen, also after a chat switch', async () => {
  const f = rail([...two(), { plan: plan('elsewhere', 'B') }, { plan: plan('kept', 'A'), state: 'archived' }]);
  const pin = { kind: 'session', action: 'open-progress', sessionId: 'B', directory: '/fixture/Alpha' };
  try {
    for (const id of ['elsewhere', 'kept']) for (const leave of ['reset', 'switch']) {
      // The session action ties the open rail to B; the card's click ends that, so the host names the visible chat again.
      f.ready('B', pin); await settle(); assert.ok(f.text('session-action-scope'), `${id}/${leave}`);
      f.ready('A', card(id)); await settle();
      assert.equal(f.title(), `Title of ${id}`); assert.match(f.scope()!, new RegExp(CARD_COPY.en.scope));
      if (leave === 'reset') { f.click('session-action-reset'); await settle(); assert.match(f.title()!, /first|second/, 'the visible chat, not the pinned one'); }
      f.send('session', { id: 'B' }); await settle();
      assert.equal(f.scope(), null); assert.equal(f.title(), 'Title of elsewhere', 'the open rail follows the chat');
      f.ready('A'); await settle();
    }
    assert.deepEqual(f.asked, [], 'the host is asked only for a pin of its own');
  } finally { f.stop(); }
});

test('the same card opens its plan again after the plan left the list, but not after another choice or a reset', async () => {
  const rows: Row[] = [...two(), { plan: plan('kept', 'A') }], f = rail(rows);
  try {
    f.ready('A', card('kept')); await settle();
    assert.equal(f.title(), 'Title of kept'); assert.equal(f.scope(), null);
    rows[2].state = 'archived';
    f.page.document.fire('visibilitychange'); await settle();
    assert.match(f.title()!, /first|second/, 'the list no longer has it');
    f.send('item', card('kept')); await settle();
    assert.equal(f.title(), 'Title of kept', 'never another plan in its place');
    assert.ok(f.scope());
    f.click('session-action-reset'); await settle();
    f.send('item', card('kept')); await settle();
    assert.match(f.title()!, /first|second/, 'a repeat does not undo Show current session');
    f.send('item', card('first')); await settle();
    f.send('session', { id: 'B' }); await settle();
    f.send('item', card('first')); await settle();
    assert.equal(f.scope(), null, 'nor follow the reader into another chat');
  } finally { f.stop(); }
});

test('an archived plan opens; a deleted or unknown one says so and shows no other plan', async () => {
  const f = rail([...two(), { plan: plan('kept', 'A'), state: 'archived' }, { plan: plan('dropped', 'A'), state: 'deleted' },
    { plan: plan('dropped', 'B', { sourceId: OTHER_SRC }) }]);
  try {
    f.ready('A', card('kept')); await settle();
    assert.equal(f.title(), 'Title of kept'); assert.equal(f.problem(), null);
    for (const id of ['dropped', 'never-seen']) {
      f.send('item', card(id)); await settle();
      assert.equal(f.problem(), CARD_COPY.en.gone, id);
      assert.equal(f.title(), null, 'not even a plan of the same ID from another setup');
      assert.equal(f.page.root.querySelector('[data-testid="mention-plan-retry"]'), null);
      assert.equal(f.scope(), null, 'one sentence, not two');
      const said = f.page.root.textContent;
      assert.ok(said.indexOf(CARD_COPY.en.gone) < said.indexOf('Show current session'), 'its action comes below');
      f.click('session-action-reset'); await settle();
      assert.match(f.title()!, /first|second/);
    }
  } finally { f.stop(); }
});

test('the same plan ID in two places opens this setup\'s own, a single other match, or nothing', async () => {
  const other = plan('shared', 'B', { sourceId: OTHER_SRC, title: 'Same ID, other setup' });
  for (const [rows, title, problem] of [
    [[{ plan: other }, { plan: plan('shared', 'B', { title: 'Same ID, this setup' }) }], 'Same ID, this setup', null],
    [[{ plan: other }], 'Same ID, other setup', null],
  ] as [Row[], string | null, string | null][]) {
    const f = rail([...two(), ...rows]);
    try {
      f.ready('A', card('shared')); await settle();
      assert.equal(f.title(), title); assert.equal(f.problem(), problem);
      assert.equal(!!f.page.root.querySelector('[data-testid="other-source"]'), title === 'Same ID, other setup', 'a plan from another setup says so');
    } finally { f.stop(); }
  }
});

test('a namesake in several other setups opens none of them', async () => {
  const read = { storeId: 'store-1', binding: { sourceId: 'own', verified: true }, sources: ['own', 'x', 'y'].map(id => ({ id, configRoot: '/c', dataRoot: '/d', verified: true })) };
  const locate = (found: string[], deleted: string[] = [], sources = read.sources) => locateCardPlan({ serviceRequest: async q => ({ status: 200, body: JSON.stringify({
    ...envelope({ planTaskSearch: 1, sources, sourceBinding: read.binding }), data: JSON.parse(q.query!.keys).map((k: { source: string }) => ({ ...k, exists: found.includes(k.source), revision: found.includes(k.source) ? 1 : null, cleanup: { state: deleted.includes(k.source) ? 'deleted' : 'visible', revision: 0 } })),
  }) }) }, 'p', { ...read, sources } as never);
  assert.deepEqual(await locate(['own', 'x', 'y']), { target: { sourceId: 'own', id: 'p' } });
  assert.deepEqual(await locate(['x']), { target: { sourceId: 'x', id: 'p' } });
  const both = await locate(['x', 'y']), gone = await locate(['x'], ['own']);
  assert.ok('failure' in both && cardProblem(both.failure, 'en') === CARD_COPY.en.ambiguous);
  assert.ok('failure' in gone && cardProblem(gone.failure, 'en') === CARD_COPY.en.gone);
  // More setups than one request may ask for.
  const many = ['own', ...Array.from({ length: 120 }, (_, i) => `s${i}`)].map(id => ({ ...read.sources[0], id }));
  for (const id of ['s3', 's60', 's119']) assert.deepEqual(await locate([id], [], many), { target: { sourceId: id, id: 'p' } });
  const apart = await locate(['s3', 's119'], [], many), none = await locate([], [], many);
  assert.ok('failure' in apart && cardProblem(apart.failure, 'en') === CARD_COPY.en.ambiguous);
  assert.ok('failure' in none && cardProblem(none.failure, 'en') === CARD_COPY.en.gone);
});

test('a failed read offers Try again and then opens the plan; leaving before the answer changes nothing', async () => {
  const f = rail([...two(), { plan: plan('elsewhere', 'B') }]);
  try {
    f.service.down = true;
    f.ready('A', card('elsewhere')); await settle();
    assert.equal(f.title(), null); assert.ok(f.problem()); assert.notEqual(f.problem(), CARD_COPY.en.gone);
    f.service.down = false;
    f.click('mention-plan-retry'); await settle();
    assert.equal(f.title(), 'Title of elsewhere');
    f.click('session-action-reset'); await settle();
    let release!: () => void; f.service.held = new Promise<void>(r => { release = r; });
    f.send('item', card('elsewhere', 3)); await settle();
    assert.equal(f.title(), null, 'no other plan is shown while it is looked up');
    f.send('session', { id: 'B' }); f.service.held = null; release(); await settle();
    assert.equal(f.scope(), null); assert.equal(f.title(), 'Title of elsewhere', 'the plan of the chat now in view');
    assert.ok(reads(f, '/v1/search-state') >= 2);
  } finally { f.stop(); }
});

test('without a session in view the plan is still found by its address', async () => {
  const f = rail(two());
  try {
    f.ready(null, card('second')); await settle();
    assert.equal(f.title(), 'Title of second'); assert.ok(f.scope());
  } finally { f.stop(); }
});

test('only a card of our own report tool with a plan ID and revision names a plan', () => {
  assert.deepEqual(progressItem(card('release-notes', 7)), { kind: 'card', plan: 'release-notes', rev: '7' });
  for (const item of [{ ...card('p'), tool: 'other_tool' }, { ...card('p'), value: 'p' }, { ...card('p'), value: '' }, { ...card('p'), value: ' 3' }, { ...card('p'), value: 'p 1 2' }, { ...card('p'), value: '../p 1' }, { ...card('p'), value: 7 }])
    assert.equal(progressItem(item).kind, 'invalid', JSON.stringify(item));
});
