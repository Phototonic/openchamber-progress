import type { GuestRequest } from '@openchamber/sdk';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import test, { type TestContext } from 'node:test';
import { createProgressServer } from '../../service/server.ts';
import type { Status } from '../../shared/progress.ts';
import { CheckpointStore, SeenPointStore, type CheckpointIdentity } from '../../ui/shared/change-digest-checkpoint.ts';
import { RETURN_SUMMARY_LIMITS as B, type ReturnSummaryClaim } from '../../ui/shared/return-summary-contract.ts';
import { ReturnSummaryController } from '../../ui/shared/return-summary.ts';
import { contextScope } from '../../ui/shared/scope.ts';
import { readList, type ServiceHost } from '../../ui/shared/source.ts';
import { digestFixture } from '../fixtures/change-digests.ts';
import { deferred, Device } from './change-digests-fixture.ts';
import { awayContent, awayPlans, AWAY_SESSION } from './return-summary-fixture.ts';

const trusted = { isTrusted: true }, digest = '/v1/change-digest', head = '/v1/plan';
const seenAcknowledgement = /^sv1\.[a-f0-9]+\.[0-9]+$/;
const nextTurn = () => new Promise<void>(resolve => setImmediate(resolve));

async function until(condition: () => boolean, description: string) {
  const deadline = Date.now() + 2000;
  while (!condition()) {
    assert.ok(Date.now() < deadline, description);
    await new Promise(resolve => setTimeout(resolve, 5));
  }
}

async function fixture(t: TestContext) {
  const f = digestFixture(false);
  const server = createProgressServer(f.store, 'fixture-only');
  const listening = once(server, 'listening');
  server.listen(0, '127.0.0.1'); await listening;
  t.after(() => { server.close(); server.closeAllConnections(); f.cleanup(); });
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const device = new Device();
  let oid = 0;
  const add = (id: string, ownerSessionId = AWAY_SESSION, title = id) => f.store.apply({
    op: 'start', plan: id, rev: 0, oid: `record-${++oid}`, title,
    items: [{ id: 'item', kind: 'task', title: 'Recorded task', status: 'pending' }],
  }, { ...f.actor, sessionId: ownerSessionId });
  const change = (id: string, status: Status) => f.store.apply({
    op: 'change', plan: id, rev: f.store.get(f.source.id, id)!.revision, oid: `record-${++oid}`, changes: [{ id: 'item', status }],
  }, { ...f.actor, sessionId: id === 'outside' ? 'session-other' : AWAY_SESSION });
  for (const p of Object.values(awayPlans)) add(p.id, p.ownerSessionId, p.title);
  const serviceRequest: ServiceHost['serviceRequest'] = async q => {
    const search = new URLSearchParams(q.query ?? {});
    const res = await fetch(`${base}${q.path}?${search}`, { headers: { authorization: 'Bearer fixture-only' } });
    return { status: res.status, body: await res.text() };
  };
  const list = async (session = AWAY_SESSION): Promise<ReturnSummaryClaim> => {
    const result = await readList({ serviceRequest }, { session });
    assert.ok(result.ok && result.read);
    const scope = contextScope(result.read.plans, session);
    assert.equal(scope.kind, 'session');
    return { scope: session, integrationAccount: null, read: result.read, plans: scope.plans, capable: result.health.planChangeDigests === 1, fresh: true };
  };
  const identity = (plan: string): CheckpointIdentity => ({ integrationAccount: null, storeId: f.storeId, binding: { sourceId: f.source.id, verified: true }, source: f.source.id, plan });
  const history = new CheckpointStore(device.storage(), () => true);
  const points = new SeenPointStore(device.storage(), () => true, B.checkpointDeletesPerWrite);
  const point = async (id: string) => (await points.read([identity(id)], () => true))[0].point;
  function frame(options: { deviceStorage?: boolean; available?: () => boolean } = {}) {
    let claim: ReturnSummaryClaim | null = null, paints = 0;
    const log: GuestRequest[] = [];
    const completed: GuestRequest[] = [];
    const notifications: ('action' | 'data')[] = [];
    const holds = new Map<string, { gate: ReturnType<typeof deferred<void>>; finished: ReturnType<typeof deferred<void>> }>();
    const controller = new ReturnSummaryController({
      service: () => ({
        serviceRequest: async q => {
          const hold = holds.get(q.path);
          if (hold) holds.delete(q.path);
          log.push(q);
          try {
            const reply = await serviceRequest(q);
            if (hold) await hold.gate.promise;
            return reply;
          } finally { completed.push(q); hold?.finished.resolve(); }
        },
      }),
      storage: device.storage(), deviceStorage: () => options.deviceStorage ?? true,
      visible: () => claim?.fresh !== false && (options.available?.() ?? true),
      changed: kind => { notifications.push(kind); paint(); },
    });
    t.after(() => controller.dispose());
    function paint() {
      paints++;
      controller.beginPaint();
      const panel = claim ? controller.claim(claim) : null;
      controller.endPaint();
      return panel;
    }
    return {
      log, completed, notifications, controller,
      claim: (next: ReturnSummaryClaim | null) => { claim = next; return paint(); },
      paint, paints: () => paints,
      hold(path: string) {
        const gate = deferred(), finished = deferred();
        holds.set(path, { gate, finished }); t.after(() => gate.resolve());
        return async () => { gate.resolve(); await finished.promise; await new Promise(resolve => setImmediate(resolve)); };
      },
    };
  }
  return { f, device, add, change, list, frame, history, identity, points, point };
}

test('list recovery never leaves an interrupted seen save pending', async (t) => {
  const { device, list, change, frame, point } = await fixture(t);
  const a = frame();
  a.claim(await list());
  await until(() => device.map.size === 2, 'origins saved');
  change('rollout', 'done');
  const reading = await list();
  a.claim(reading);
  await until(() => a.paint()?.view.state === 'summary', 'first change displayed');
  const release = a.hold(head);
  a.paint()?.openDetails(trusted);
  await until(() => a.log.some(q => q.path === head), 'save preflight in flight');
  assert.equal(a.claim({ ...reading, fresh: false })?.view.state, 'hidden');
  await release();
  assert.deepEqual(await point('rollout'), { state: 'saved', revision: 1 });
  const recovered = a.claim(reading)?.view;
  assert.notEqual(recovered?.state === 'details' ? recovered.save : null, 'pending', 'recovery must not resurrect a pending save');
  await until(() => a.paint()?.view.state === 'summary', 'unacknowledged change is available again');
  assert.deepEqual(await point('rollout'), { state: 'saved', revision: 1 });
});

test('seen save interrupted during checkpoint lookup retires even before a stale paint', async (t) => {
  const { device, list, change, frame, point } = await fixture(t);
  let available = true;
  const a = frame({ available: () => available });
  a.claim(await list());
  await until(() => device.map.size === 2, 'origins saved');
  change('rollout', 'done');
  const reading = await list();
  a.claim(reading);
  await until(() => a.paint()?.view.state === 'summary', 'first change displayed');
  const release = device.hold('keys');
  t.after(() => release());
  a.paint()?.openDetails(trusted);
  await until(() => device.holds.length === 0, 'save checkpoint lookup in flight');
  available = false;
  const paints = a.paints();
  release();
  await until(() => a.paints() > paints, 'interrupted save invalidates its reading without a stale claim');
  available = true;
  a.claim(reading);
  await until(() => a.paint()?.view.state === 'summary', 'original change remains selectable');
  assert.deepEqual(await point('rollout'), { state: 'saved', revision: 1 });
});

test('first visit initializes only scoped plans; reversed transitions count, never net task totals', async (t) => {
  const { device, list, change, frame, point } = await fixture(t);
  const a = frame();
  a.claim(await list());
  await until(() => device.map.size === 2, 'two scoped origins');
  assert.equal(a.log.length, 0);
  assert.equal(a.paint()?.view.state, 'hidden');
  assert.deepEqual(await point('outside'), { state: 'absent' });
  assert.equal(device.instance.length, 0);
  change('rollout', 'done'); change('rollout', 'pending'); change('rollout', 'done');
  change('docs', 'blocked'); change('docs', 'working'); change('docs', 'pending');
  change('outside', 'blocked');
  a.claim(await list());
  await until(() => a.paint()?.view.state === 'summary' && a.log.length === 2, 'two comparisons');
  await until(() => {
    const v = a.paint()?.view;
    return v?.state === 'summary' && !v.content.partial;
  }, 'both plans compared');
  const view = a.paint()!.view;
  assert.equal(view.state, 'summary');
  assert.deepEqual(view.content.counts, awayContent.counts);
  assert.deepEqual(view.content.plans.map(p => p.title).sort(), awayContent.plans.map(p => p.title).sort());
  assert.ok(a.log.every(q => q.path === digest && q.query?.after === '1' && q.query?.to === '4'));
  const ready = a.paints();
  a.paint()?.openDetails({ isTrusted: false });
  a.controller.refresh();
  await nextTurn(); // the unchanged refresh only reads the in-memory device, not HTTP
  assert.equal(a.paints(), ready + 1, 'unchanged visible comparison does not invalidate the frame');
  assert.equal(a.paint()?.view.state, 'summary');
  assert.equal(device.writes().length, 2, 'polling and scripted activation do not acknowledge');
  assert.equal(a.log.length, 2, 'unchanged refresh does not repeat interval reads');
});

test('valid History point seeds only once; partial coverage is displayed and only contributors are acknowledged', async (t) => {
  const { f, list, change, frame, history, identity, point, device } = await fixture(t);
  await history.write(identity('rollout'), 1);
  change('rollout', 'working'); change('rollout', 'pending'); change('rollout', 'done');
  f.store.db.prepare("DELETE FROM contributions WHERE plan='rollout' AND revision=2").run();
  f.store.db.prepare("DELETE FROM revisions WHERE plan='rollout' AND revision=2").run();
  change('docs', 'working'); // no highlight, so this interval must not be acknowledged
  const a = frame(), b = frame(), unavailable = frame({ deviceStorage: false });
  const claim = await list();
  unavailable.claim(claim);
  assert.equal(unavailable.paint()?.view.state, 'hidden');
  assert.deepEqual(unavailable.log, []);
  assert.equal(device.writes().length, 1, 'unsupported device storage does not initialize');
  a.claim(claim);
  await until(() => a.paint()?.view.state === 'summary', 'partial suffix');
  b.claim(claim);
  await until(() => b.paint()?.view.state === 'summary', 'same partial suffix in another frame');
  const panel = a.paint()!;
  assert.equal(panel.view.state, 'summary');
  assert.equal(panel.view.content.partial, true);
  assert.deepEqual(panel.view.content.plans.map(p => [p.after, p.coverageFrom, p.to, p.partial]), [[1, 3, 4, true]]);
  panel.openDetails(trusted);
  await until(() => {
    const v = a.paint()?.view;
    return v?.state === 'details' && v.save === 'saved';
  }, 'retained, saved details');
  assert.deepEqual(a.notifications.slice(-2), ['action', 'data'], 'opening is explicit; completing a save is background data');
  assert.deepEqual(await point('docs'), { state: 'saved', revision: 2 }, 'first origin only');
  assert.deepEqual(await point('rollout'), { state: 'saved', revision: 4 });
  assert.deepEqual(await history.read(identity('rollout')), { state: 'saved', revision: 1 });
  assert.equal(device.writes().filter(l => l.key?.startsWith('rv1.')).length, 1);
  a.paint()?.closeDetails();
  assert.equal(a.notifications.at(-1), 'action');
  assert.equal(a.paint()?.view.state, 'hidden');
  const alreadyRead = b.log.length;
  b.controller.refresh();
  await until(() => b.paint()?.view.state === 'hidden', 'second frame clears on its unchanged list refresh');
  assert.equal(b.log.length, alreadyRead, 'clearing does not fetch a repeated digest');
});

test('two frames opening different displayed revisions converge without rewinding or acknowledging a later report', async (t) => {
  const { device, list, change, frame, history, identity, point } = await fixture(t);
  const a = frame(), b = frame();
  a.claim(await list());
  await until(() => device.map.size === 2, 'origins saved');
  change('rollout', 'done');
  a.claim(await list());
  await until(() => a.paint()?.view.state === 'summary', 'revision two is displayed');
  const release = device.hold('set', seenAcknowledgement);
  t.after(() => release());
  a.paint()?.openDetails(trusted);
  await until(() => device.writes().some(l => l.key?.endsWith('.2')), 'two is dispatched');
  change('rollout', 'blocked');
  b.claim(await list());
  await until(() => b.paint()?.view.state === 'summary', 'revision three is displayed in second frame');
  change('rollout', 'done'); // newer than both displayed targets
  b.paint()?.openDetails(trusted);
  await until(() => {
    const view = b.paint()?.view;
    return view?.state === 'details' && view.save === 'saved';
  }, 'three saved first');
  release();
  await until(() => {
    const view = a.paint()?.view;
    return view?.state === 'details' && view.save === 'saved';
  }, 'two saves afterwards');
  assert.deepEqual(await point('rollout'), { state: 'saved', revision: 3 });
  assert.deepEqual(await history.read(identity('rollout')), { state: 'absent' });
  a.paint()?.closeDetails();
  const next = await list(); a.claim(next); b.claim(next);
  await until(() => {
    const view = a.paint()?.view;
    return view?.state === 'summary' && view.content.plans[0].to === 4;
  }, 'only later change remains');
  const view = a.paint()!.view;
  assert.equal(view.state, 'summary');
  assert.deepEqual(view.content.counts, { completed: 1, blocked: 0 });
  assert.equal(view.content.plans[0].after, 3);
});

test('failed seen write preserves the point and explicit retry can save it; malformed points are not overwritten', async (t) => {
  const { device, list, change, frame, point } = await fixture(t);
  const a = frame();
  a.claim(await list());
  await until(() => device.map.size === 2, 'origins saved');
  change('rollout', 'done');
  a.claim(await list());
  await until(() => a.paint()?.view.state === 'summary', 'highlight');
  device.fail('set', 'QUOTA', 'Storage is full', seenAcknowledgement, true);
  a.paint()?.openDetails(trusted);
  const failed = () => { const v = a.paint()?.view; return v?.state === 'details' && v.save === 'failed'; };
  await until(failed, 'failed save feedback');
  assert.deepEqual(await point('rollout'), { state: 'saved', revision: 1 });
  const origin = [...device.map.keys()].find(k => {
    const v = device.map.get(k) as { id: string };
    return k.includes('.o.') && JSON.parse(v.id).at(-1) === 'rollout';
  })!;
  const original = device.map.get(origin);
  device.map.set(origin, { unreadable: true });
  a.paint()?.retrySave(trusted);
  await until(failed, 'malformed point blocks retry');
  assert.equal(device.writes().filter(x => x.key && seenAcknowledgement.test(x.key)).length, 1, 'malformed point was not overwritten');
  device.map.set(origin, original);
  a.paint()?.retrySave(trusted);
  await until(() => {
    const v = a.paint()?.view;
    return v?.state === 'details' && v.save === 'saved';
  }, 'manual retry succeeds');
  assert.deepEqual(await point('rollout'), { state: 'saved', revision: 2 });
});

test('parked/different readings drop held work, and changed cleanup retires a preflight before storage', async (t) => {
  const { device, list, change, frame, point } = await fixture(t);
  const a = frame();
  a.claim(await list());
  await until(() => device.map.size === 2, 'origins saved');
  change('rollout', 'done');
  const reading = await list();
  const releaseDigest = a.hold(digest);
  a.claim(reading);
  await until(() => a.log.some(q => q.path === digest), 'held digest');
  a.claim(null);
  a.controller.refresh();
  releaseDigest();
  // New reading refresh proves the retired request cannot continue or supply the old details.
  a.claim({ ...reading, scope: 'another-reading', plans: [] });
  assert.equal(a.paint()?.view.state, 'hidden');
  a.claim(reading);
  await until(() => a.paint()?.view.state === 'summary', 'new reading compared independently');
  assert.equal(a.log.filter(q => q.path === digest).length, 2);
  const releaseHead = a.hold(head);
  const detached = a.paint()!;
  detached.openDetails(trusted);
  await until(() => a.log.some(q => q.path === head), 'held preflight');
  // The UI has received a newer cleanup generation while the previous live head was in flight.
  a.claim({ ...reading, plans: reading.plans.map(p => p.id === 'rollout' ? {
    ...p, cleanup: { state: 'visible', revision: (p.cleanup?.revision ?? 0) + 1 },
  } : p) });
  await releaseHead();
  await until(() => a.completed.some(q => q.path === digest && q.query?.cleanupRev === '1'), 'new reading settled after releasing old preflight');
  detached.openDetails(trusted);
  assert.equal(a.paint()?.view.state, 'hidden');
  assert.deepEqual(await point('rollout'), { state: 'saved', revision: 1 });
  assert.equal(device.writes().length, 2);
});

test('retiring a held comparison on a membership switch does not cache it as settled', async (t) => {
  const { device, list, change, frame } = await fixture(t);
  const a = frame();
  a.claim(await list());
  await until(() => device.map.size === 2, 'origins saved');
  change('rollout', 'done');
  const sameTarget = await list();
  const release = a.hold(digest);
  a.claim(sameTarget);
  await until(() => a.log.some(q => q.path === digest), 'old visit has an in-flight comparison');
  a.claim({ ...sameTarget, plans: sameTarget.plans.filter(p => p.id === 'rollout') });
  assert.equal(a.paint()?.view.state, 'hidden');
  release();
  await until(() => a.paint()?.view.state === 'summary', 'retained plan compares again in the new reading');
  assert.equal(a.log.filter(q => q.path === digest).length, 2);
});

test('concurrent origins keep the earlier observation, but an actual acknowledgement wins', async () => {
  const device = new Device();
  const points = new SeenPointStore(device.storage(), () => true, B.checkpointDeletesPerWrite);
  const id: CheckpointIdentity = { integrationAccount: null, storeId: 'store-example', binding: { sourceId: 'source-example', verified: true }, source: 'source-example', plan: 'rollout' };
  const read = async (identity = id) => (await points.read([identity], () => true))[0].point;
  const write = (revision: number, origin: boolean) => points.write(id, revision, origin, () => true);
  assert.equal((await write(2, true)).ok, true);
  assert.equal((await write(4, true)).ok, true);
  assert.deepEqual(await read(), { state: 'saved', revision: 2 });
  assert.equal((await write(3, false)).ok, true);
  assert.deepEqual(await read(), { state: 'saved', revision: 3 });
  assert.deepEqual(await read({ ...id, integrationAccount: 'other' }), { state: 'absent' });
  assert.deepEqual(await read({ ...id, binding: { sourceId: 'other', verified: true } }), { state: 'absent' });
  assert.deepEqual(await read({ ...id, source: 'other' }), { state: 'absent' });
});

test('the plan cap and whole-visit digest cap do not advance excluded plans or restart on repaint', async (t) => {
  const { device, list, add, frame, change } = await fixture(t);
  for (let i = 0; i < B.plans; i++) add(`extra-${i}`);
  const a = frame();
  const scope = await list();
  a.claim(scope);
  await until(() => device.map.size === B.plans, 'only admitted plans initialized');
  const ids = scope.plans.slice(0, B.plans).map(p => p.id);
  for (let round = 0; round < B.digests / B.plans + 1; round++) {
    for (const p of scope.plans) change(p.id, round % 2 ? 'blocked' : 'done');
    const next = await list();
    const expected = Math.min((round + 1) * B.plans, B.digests);
    a.claim({ ...next, plans: scope.plans.map(p => next.plans.find(n => n.id === p.id)!) });
    await until(() => a.completed.length === expected, 'bounded comparison requests settled');
    await nextTurn();
    assert.equal(a.log.length, expected);
    if (round === 0) {
      const view = a.paint()!.view;
      assert.equal(view.state, 'summary');
      assert.equal(view.content.partial, true);
    }
  }
  assert.ok(a.log.every(q => ids.includes(q.query!.plan)));
  assert.equal(a.paint()?.view.state, 'hidden', 'exhausted comparisons never give an exact all-clear');
  assert.equal(device.writes().length, B.plans);
});
