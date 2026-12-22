import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { test, type TestContext } from 'node:test';
import { TurnObservations } from '../../service/turn-observations.ts';
import { matchedTurnPlans, TURN_OBSERVATION_LIMITS as L } from '../../service/turn-observation-evidence.ts';
import type { Envelope, ItemInput, Page, PlanRead, PlanSummaryRead, SearchState, TurnObservation } from '../../shared/progress.ts';
import { Store } from '../../shared/store.ts';
import { productionFixture } from '../fixtures/production.ts';
import { startTurnEventService, turnEventWire } from '../fixtures/turn-event-service.ts';

const work: ItemInput[] = [
  { id: 'group', title: 'Working group', kind: 'group' },
  ...['one', 'two', 'three', 'child-task', 'sibling-task'].map(id => ({ id, title: id, kind: 'task', status: 'working' }) as const),
];

async function setup(t: TestContext, proof: 'runs' | 'delegation' | 'none' = 'runs') {
  const f = productionFixture();
  f.store.bindReads(f.source.id, true);
  if (proof === 'runs') f.store.installSubagentRuns();
  if (proof === 'delegation') f.store.installDelegationControl();
  const file = f.store.file;
  const cacheDir = `${f.root}/guest-data`, cacheFile = `${cacheDir}/turn-observations.json`;
  mkdirSync(cacheDir, { mode: 0o700 });
  const storeId = f.store.list().storeId;
  let clock = 0, sequence = 0;
  const latestCommit = f.store.db.prepare("SELECT MAX(json_extract(payload,'$.reportedAt')) AS at FROM contributions");
  let reader = new Store(file);
  let service: Awaited<ReturnType<typeof startTurnEventService>>;
  t.after(async () => { try { await service?.stop(); } finally { reader.close(); f.cleanup(); } });
  async function open() {
    reader.bindReads(f.source.id, true);
    const observations = new TurnObservations(cacheDir, () => clock);
    service = await startTurnEventService(e => observations.observe(reader, e), reader, observations);
  }
  await open();
  const event = (type: string, actor = f.actor, extra: { id?: string; at?: number; directory?: string | null; parentId?: string | null } = {}) => {
    const n = ++sequence;
    // Ordinary fixtures deliver after the real SQLite commits, even when the
    // portable suite delays setup. Explicit times still cover stale and tied events.
    const at = latestCommit.get()?.at;
    clock = Math.max(clock, typeof at === 'string' ? Date.parse(at) : 0);
    if (extra.at === undefined) clock++;
    return { v: 1, requestId: `delivery-${n}`, event: { id: extra.id ?? `event-${n}`, type, at: extra.at ?? clock,
      session: { id: actor.sessionId, parentId: extra.parentId === undefined ? actor.parentId : extra.parentId },
      project: { directory: extra.directory === undefined ? actor.directory : extra.directory }, linked: turnEventWire().event.linked } };
  };
  const send = async (input: ReturnType<typeof event>) => {
    const reply = await service.request(JSON.stringify(input));
    assert.equal(reply.status, 200);
    assert.deepEqual(await reply.json(), { ok: true });
  };
  async function get<T>(path: string): Promise<T> {
    const response = await service.request(undefined, { path, method: 'GET' });
    assert.equal(response.status, 200);
    return response.json() as Promise<T>;
  }
  const detail = (plan: string, source = f.source.id, cursor = 0) => get<Envelope & PlanRead>(`/v1/plan?source=${source}&plan=${plan}&cursor=${cursor}`);
  const list = () => get<Envelope & Page<PlanSummaryRead>>('/v1/plans');
  const freshness = (plan: string, source = f.source.id) => get<SearchState>(`/v1/search-state?${new URLSearchParams({ storeId, keys: JSON.stringify([{ source, plan }]) })}`);
  const observations = async (plan: string, source = f.source.id) => {
    const row = (await list()).data.find(p => p.id === plan && p.sourceId === source);
    const state = (await freshness(plan, source)).data[0];
    assert.ok(row && state.exists);
    const head = (await detail(plan, source)).plan;
    assert.equal(head.revision, row.revision);
    assert.equal(state.revision, row.revision);
    assert.deepEqual(head.turnObservation, row.turnObservation);
    assert.deepEqual(state.turnObservation, row.turnObservation);
    if (!row.turnObservation) for (const r of [row, state, head]) assert.equal(Object.hasOwn(r, 'turnObservation'), false);
    return row.turnObservation;
  };
  const start = (plan: string, items = work, actor = f.actor) => f.store.apply({ op: 'start', oid: 'start', plan, rev: 0, title: plan, items }, actor);
  const link = (plan: string, rev: number, child: typeof f.child, id: string) =>
    f.store.apply({ op: 'link', oid: `link-${child.sessionId}`, plan, rev, child: child.sessionId, assign: [id] }, f.actor, undefined, child);
  const report = (plan: string, rev: number, status: 'working' | 'done') =>
    f.store.apply({ op: 'change', oid: `report-${rev}`, plan, rev, changes: [{ id: 'one', status }] }, f.actor);
  return { ...f, start, link, report, event, send, detail, list, freshness, observations, cacheFile, storeId, get,
    restart: async () => { await service.stop(); reader.close(); reader = new Store(file); await open(); },
    recapture: (verified: boolean) => reader.bindReads(f.source.id, verified),
  };
}

function visible(o: TurnObservation | undefined, role: TurnObservation['role'], kind: TurnObservation['kind'], count: number, revision: number) {
  assert.ok(o);
  assert.equal(o.role, role);
  assert.equal(o.kind, kind);
  assert.equal(o.workingTaskCount, count);
  assert.equal(o.revision, revision);
  return o;
}

test('verified coordinator and linked child are counted independently on all freshness paths', async t => {
  const f = await setup(t);
  const sibling = { ...f.child, sessionId: 'C2' };
  const unlinked = { ...f.child, sessionId: 'C3' };
  f.start('A'); f.link('A', 1, f.child, 'child-task'); f.link('A', 2, sibling, 'sibling-task');
  f.start('B', work, unlinked);
  f.start('C-zero', [{ id: 'one', title: 'Not working', kind: 'task', status: 'pending' }]);
  // Group status is not a task, even if stored by an older writer or fixture.
  const p = f.store.get(f.source.id, 'A')!;
  p.items.find(i => i.kind === 'group')!.status = 'working';
  f.store.db.prepare('UPDATE plans SET snapshot=? WHERE source=? AND id=?').run(JSON.stringify(p), f.source.id, 'A');
  const before = ['plans', 'revisions', 'contributions', 'receipts'].map(table => f.store.db.prepare(`SELECT * FROM ${table}`).all());
  await f.send(f.event('turn-failed', f.child, { parentId: 'other-parent' }));
  await f.send(f.event('turn-finished', f.actor, { directory: `${f.actor.directory}-other` }));
  await f.send(f.event('turn-failed', unlinked));
  assert.equal(await f.observations('A'), undefined);
  visible(await f.observations('B'), 'main', 'turn-failed', 5, 1);
  await f.send(f.event('turn-finished'));
  visible(await f.observations('A'), 'main', 'turn-finished', 3, 3);
  assert.equal(await f.observations('C-zero'), undefined);
  assert.equal((await f.detail('A', f.source.id, 1)).plan.turnObservation, undefined);
  const search = await f.get<{ hits: { plan: PlanSummaryRead }[] }>('/v1/search?q=A');
  assert.ok(search.hits.some(hit => hit.plan.id === 'A'));
  assert.ok(search.hits.every(hit => !Object.hasOwn(hit.plan, 'turnObservation')));
  const childEnd = f.event('turn-failed', f.child);
  await f.send(childEnd);
  visible(await f.observations('A'), 'subagent', 'turn-failed', 1, 3);
  await f.send(f.event('turn-started', sibling));
  visible(await f.observations('A'), 'subagent', 'turn-failed', 1, 3);
  await f.send(f.event('turn-started', f.child));
  assert.equal(await f.observations('A'), undefined); // No restoration of the superseded main observation.
  await f.send({ ...childEnd, requestId: 'another-delivery' });
  assert.equal(await f.observations('A'), undefined);
  assert.deepEqual(['plans', 'revisions', 'contributions', 'receipts'].map(table => f.store.db.prepare(`SELECT * FROM ${table}`).all()), before);
});

test('same-spelled foreign and uncertain actors cannot produce a positive', async t => {
  const f = await setup(t);
  const source = { ...f.source, id: 'foreign', configRoot: `${f.root}/foreign-config`, dataRoot: `${f.root}/foreign-data` };
  f.store.registerSource(source);
  const foreign = { ...f.actor, sourceId: source.id, directory: '/fixture/Foreign' };
  f.start('A'); f.start('A', work, foreign);
  await f.send(f.event('turn-finished', foreign));
  assert.equal(await f.observations('A'), undefined);
  assert.equal(await f.observations('A', source.id), undefined);
  await f.send(f.event('turn-finished'));
  visible(await f.observations('A'), 'main', 'turn-finished', 5, 1);
  assert.equal(await f.observations('A', source.id), undefined);
  // Even the complete host tuple is ambiguous when the foreign store has it too.
  f.start('duplicate-tuple', work, { ...foreign, directory: f.actor.directory });
  assert.equal(await f.observations('A'), undefined);
  await f.send(f.event('turn-finished'));
  assert.equal(await f.observations('A'), undefined);
});

test('same-session start, restart, replay, a same-status report and a queued old end', async t => {
  const f = await setup(t);
  f.start('A'); f.start('B');
  const staleEnd = f.event('turn-finished');
  const end = f.event('turn-finished');
  await f.send(end); // No reads before restart.
  await f.restart();
  const a = visible(await f.observations('A'), 'main', 'turn-finished', 5, 1);
  visible(await f.observations('B'), 'main', 'turn-finished', 5, 1);
  await f.send({ ...end, requestId: 'retry-old' });
  await f.send(staleEnd);
  assert.deepEqual(await f.observations('A'), a);
  await f.send(f.event('turn-started'));
  await f.restart();
  assert.equal(await f.observations('A'), undefined);
  assert.equal(await f.observations('B'), undefined);
  assert.equal((await f.freshness('A')).data[0].revision, a.revision);
  await f.send({ ...end, requestId: 'retry-after-clear' });
  assert.equal(await f.observations('A'), undefined);
  await f.send(f.event('turn-finished'));
  visible(await f.observations('A'), 'main', 'turn-finished', 5, 1);
  f.report('A', 1, 'working');
  assert.equal(await f.observations('A'), undefined);
  const latest = Date.parse(f.store.get(f.source.id, 'A')!.reportedAt);
  // A brand-new event id still cannot qualify the revision committed at its occurrence.
  await f.send(f.event('turn-finished', f.actor, { at: latest }));
  assert.equal(await f.observations('A'), undefined);
  f.report('A', 2, 'done');
  await f.send(f.event('turn-finished'));
  visible(await f.observations('A'), 'main', 'turn-finished', 4, 3);
});

test('queued terminal events cannot qualify a newer binding or an ambiguously ordered end', async t => {
  const f = await setup(t);
  f.store.installDelegationControl();
  f.start('A');
  const p = f.store.get(f.source.id, 'A')!;
  p.reportedAt = '2026-01-01T00:00:00.000Z';
  f.store.db.prepare('UPDATE plans SET snapshot=? WHERE source=? AND id=?').run(JSON.stringify(p), f.source.id, 'A');
  const child = { ...f.child, directory: f.actor.directory };
  f.store.apply({ op: 'link', oid: 'dispatch-link', plan: 'A', rev: 1, child: child.sessionId, assign: ['child-task'] },
    f.actor, undefined, child, { generation: 0, messageId: 'message', callId: 'call', observedAt: p.reportedAt });
  assert.equal(f.store.get(f.source.id, 'A')!.reportedAt, p.reportedAt);
  const commit = (await f.detail('A')).contributions.data.find(c => c.revision === 2)!;
  await f.send(f.event('turn-failed', child, { at: Date.parse(commit.reportedAt) }));
  assert.equal(await f.observations('A'), undefined);
  const end = f.event('turn-failed', child);
  await f.send(end);
  visible(await f.observations('A'), 'subagent', 'turn-failed', 1, 2);
  await f.send(f.event('turn-started', child, { at: end.event.at }));
  assert.equal(await f.observations('A'), undefined);
  await f.send({ ...end, requestId: 'same-end-after-tie' });
  assert.equal(await f.observations('A'), undefined);
});

test('existing recording and cleanup generations retire observations; no proof does not migrate', async t => {
  const f = await setup(t, 'delegation');
  f.start('A');
  await f.send(f.event('turn-finished'));
  visible(await f.observations('A'), 'main', 'turn-finished', 5, 1);
  f.store.setEnabled(false); f.store.setEnabled(true); // No reader saw the disabled state.
  assert.equal(await f.observations('A'), undefined);
  await f.send(f.event('turn-finished'));
  visible(await f.observations('A'), 'main', 'turn-finished', 5, 1);
  f.recapture(false);
  assert.equal(await f.observations('A'), undefined);
  f.recapture(true);
  assert.equal(await f.observations('A'), undefined);
  await f.send(f.event('turn-finished'));
  visible(await f.observations('A'), 'main', 'turn-finished', 5, 1);
  const cleanup = { storeId: f.storeId, source: f.source.id, plan: 'A', rev: 1 };
  f.store.cleanup('archive', { ...cleanup, active: true, cleanupRev: 0, oid: 'archive' });
  assert.equal((await f.freshness('A')).data[0].turnObservation, undefined);
  f.store.cleanup('restore', { ...cleanup, cleanupRev: 1, oid: 'restore' });
  assert.equal(await f.observations('A'), undefined);
  const legacy = await setup(t, 'none');
  legacy.start('A');
  await legacy.send(legacy.event('turn-finished'));
  assert.equal(await legacy.observations('A'), undefined);
  assert.equal(legacy.store.subagentRunStorage(), 'absent');
});

test('discovery and stored ordering are bounded, and eviction cannot revive an older end', async t => {
  const f = await setup(t);
  for (let i = 0; i <= L.slots; i++) f.start(`P-${String(i).padStart(3, '0')}`);
  const early = f.event('turn-finished');
  await f.send(early);
  assert.ok((await f.freshness('P-000')).data[0].turnObservation);
  assert.equal((await f.freshness(`P-${L.slots}`)).data[0].turnObservation, undefined);
  await f.send(f.event('turn-started'));
  // Starts alone fill recent event/session slots without doing plan discovery.
  const actors = Array.from({ length: L.records }, (_, i) => ({ ...f.actor, sessionId: `different-${i}` }));
  f.store.db.exec('BEGIN');
  const insert = f.store.db.prepare('INSERT INTO sessions VALUES(?,?,?)');
  for (const actor of actors) insert.run(f.source.id, actor.sessionId, JSON.stringify(actor));
  f.store.db.exec('COMMIT');
  for (const actor of actors) await f.send(f.event('turn-started', actor));
  const cache = JSON.parse(readFileSync(f.cacheFile, 'utf8'));
  assert.ok(cache.events.length <= L.records && cache.sessions.length <= L.records && cache.plans.length <= L.records);
  await f.restart();
  await f.send({ ...early, requestId: 'retry-evicted' });
  assert.equal((await f.freshness('P-000')).data[0].turnObservation, undefined);
});

test('closed plans use no discovery slot, but passing over them is bounded in time', async t => {
  const f = await setup(t);
  f.start('Z-active');
  const base = f.store.get(f.source.id, 'Z-active')!;
  const seed = f.store.db.prepare('INSERT INTO plans VALUES(?,?,1,?)');
  const closed = ['finished', 'cancelled', 'failed'];
  f.store.db.exec('BEGIN');
  for (let i = 0; i < 300; i++) seed.run(f.source.id, `P-${i}`, JSON.stringify({ ...base, id: `P-${i}`, lifecycle: closed[i % 3] }));
  f.store.db.exec('COMMIT');
  const find = () => f.send(f.event('turn-finished')).then(() => f.freshness('Z-active')).then(r => r.data[0].turnObservation);
  visible(await find(), 'main', 'turn-finished', 5, 1);
  // The first archive installs the cleanup tables; the rest only need their recorded state.
  f.store.cleanup('archive', { storeId: f.storeId, source: f.source.id, plan: 'P-0', rev: 1, cleanupRev: 0, oid: 'archive' });
  const hide = f.store.db.prepare("INSERT INTO cleanup_state VALUES(?,?,?,1,'o','h','{}')");
  f.store.db.exec('BEGIN');
  for (let i = 0; i < 200; i++) {
    seed.run(f.source.id, `Q-${i}`, JSON.stringify({ ...base, id: `Q-${i}` }));
    hide.run(f.source.id, `Q-${i}`, i % 2 ? 'archived' : 'deleted');
  }
  f.store.db.exec('COMMIT');
  visible(await find(), 'main', 'turn-finished', 5, 1);
  const event = { eventId: 'direct', sessionId: f.actor.sessionId, parentId: null, directory: f.actor.directory, at: Date.now() + 60_000, kind: 'turn-finished' } as const;
  const match = (now: () => number) => matchedTurnPlans(f.store.db, { source: f.source.id, storeId: f.storeId, key: '' }, f.actor, event, { remaining: L.inputBytes }, now);
  assert.deepEqual(match(() => 0).map(m => m.observation.plan), ['Z-active']);
  // An unreadable plan ahead of the active one is passed over, not fatal.
  f.store.db.exec('PRAGMA ignore_check_constraints=ON');
  seed.run(f.source.id, 'A-unreadable', '{');
  assert.deepEqual(match(() => 0).map(m => m.observation.plan), ['Z-active']);
  let clock = 0;
  assert.deepEqual(match(() => clock++), []);
  assert.equal(clock, 1 + L.scanMs * 2); // One reading for the unreadable open plan, two for each closed one.
});

test('corrupt, oversized and missing cache data do not affect ordinary reads', async t => {
  const f = await setup(t);
  f.start('A');
  await f.send(f.event('turn-finished'));
  for (const invalid of ['{', ' '.repeat(L.cacheBytes + 1)]) {
    writeFileSync(f.cacheFile, invalid, { mode: 0o600 });
    chmodSync(f.cacheFile, 0o600);
    assert.equal(await f.observations('A'), undefined);
    await f.send(f.event('turn-finished'));
    assert.ok(await f.observations('A'));
  }
  unlinkSync(f.cacheFile);
  assert.equal(await f.observations('A'), undefined);
  assert.equal((await f.detail('A')).plan.revision, 1);
});

test('unreadable qualification is omitted without hiding other complete plans', async t => {
  const f = await setup(t);
  for (const id of ['bad-link', 'good', 'large', 'no-commit-time']) f.start(id);
  const update = f.store.db.prepare('UPDATE plans SET snapshot=? WHERE source=? AND id=?');
  const bad = f.store.get(f.source.id, 'bad-link')!;
  bad.links.push({ sessionId: f.child.sessionId, itemIds: ['one'] });
  update.run(JSON.stringify({ ...bad, turnObservation: { workingTaskCount: 10 } }), f.source.id, 'bad-link');
  const large = f.store.get(f.source.id, 'large')!;
  large.items[0].title = 'x'.repeat(L.snapshotBytes);
  update.run(JSON.stringify(large), f.source.id, 'large');
  f.store.db.prepare('DELETE FROM contributions WHERE source=? AND plan=?').run(f.source.id, 'no-commit-time');
  await f.send(f.event('turn-finished'));
  visible(await f.observations('good'), 'main', 'turn-finished', 5, 1);
  assert.equal(await f.observations('bad-link'), undefined);
  for (const id of ['large', 'no-commit-time']) assert.equal((await f.freshness(id)).data[0].turnObservation, undefined);
});
