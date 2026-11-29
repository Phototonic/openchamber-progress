import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test, type TestContext } from 'node:test';
import { createProgressServer } from '../../service/server.ts';
import { blockedAndReportedTiming } from '../../service/blocked-timing.ts';
import { LIMITS, REPORTED_DURATIONS_LIMITS, type Envelope, type ItemInput, type PlanRead, type Request, type Status } from '../../shared/progress.ts';
import { productionFixture } from '../fixtures/production.ts';

const MIN = 60_000;
const at = (minute: number) => new Date(Date.UTC(2026, 0, 1, 9, 0) + minute * MIN);
const task = (id: string, status: Status = 'pending'): ItemInput => ({ id, title: id, kind: 'task', status });

async function timingFixture(t: TestContext) {
  t.mock.timers.enable({ apis: ['Date'], now: at(0) });
  const f = productionFixture();
  t.after(f.cleanup);
  const { store, source, actor } = f;
  store.bindReads(source.id, true);
  const server = createProgressServer(store, 'fixture-only');
  server.listen(0, '127.0.0.1');
  t.after(() => new Promise<void>(resolve => server.close(() => resolve())));
  await once(server, 'listening');
  const address = server.address();
  assert(address && typeof address !== 'string');
  const route = `/v1/plan?source=${source.id}&plan=P1`;
  const get = (path: string, authorized = true, init: RequestInit = {}) => fetch(`http://127.0.0.1:${address.port}${path}`, {
    ...init, headers: authorized ? { authorization: 'Bearer fixture-only' } : {},
  });
  let rev = 0, oid = 0;
  const apply = (input: Pick<Request, 'op'> & Partial<Request>) => {
    const request = { plan: 'P1', oid: `report-${++oid}`, rev, ...input };
    rev = store.apply(request, actor).rev;
    return request;
  };
  const start = (items: ItemInput[]) => apply({ op: 'start', title: 'Duration example', items });
  const change = (changes: Record<string, Status>) => apply({ op: 'change', changes: Object.entries(changes).map(([id,status]) => ({ id,status })) });
  const read = async (suffix = '&reportedDurations=1') => {
    const response = await get(route + suffix);
    assert.equal(response.status, 200);
    return await response.json() as Envelope & PlanRead;
  };
  const move = (minute: number) => t.mock.timers.setTime(at(minute).getTime());
  const snapshot = (revision: number, edit: (value: Record<string, unknown>) => void) => {
    const row = store.db.prepare('SELECT snapshot FROM revisions WHERE source=? AND plan=? AND revision=?').get(source.id, 'P1', revision);
    const value = JSON.parse(String(row?.snapshot)) as Record<string, unknown>;
    edit(value);
    store.db.prepare('UPDATE revisions SET snapshot=? WHERE source=? AND plan=? AND revision=?').run(JSON.stringify(value), source.id, 'P1', revision);
  };
  return { ...f, route, get, read, apply, start, change, move, snapshot, get revision() { return rev; } };
}

test('authenticated detail opt-in proves eight minutes through a wait and does not sum concurrent tasks', async t => {
  const f = await timingFixture(t);
  assert.equal((await f.get('/health', false)).status, 401);
  const health = await (await f.get('/health')).json();
  assert.equal(health.reportedDurations, 1);
  assert.equal(health.protocolVersion, 2);
  assert.equal(health.schemaVersion, 2);
  f.start([task('waited', 'working'), task('parallel', 'working'), task('unknown'), task('omitted', 'skipped'),
    task('live', 'working'), task('blocked', 'blocked')]);
  assert.deepEqual((await f.read()).reportedDurations, {planMs:null, doneMs:{}});
  f.move(2); f.change({waited:'blocked'});
  f.move(5); f.change({waited:'working'});
  f.move(8); const done = f.change({waited:'done', parallel:'done', unknown:'done'});
  const changes = () => f.store.db.prepare('SELECT total_changes() AS n').get()?.n;
  const before = changes();
  const legacy = await f.read('');
  const measured = await f.read('&cursor=0&reportedDurations=1');
  assert.deepEqual(measured.reportedDurations, {planMs:8*MIN, doneMs:{waited:8*MIN, parallel:8*MIN}});
  assert.equal(measured.items.data.find(i => i.id === 'unknown')?.status, 'done');
  assert.equal(measured.items.data.find(i => i.id === 'omitted')?.status, 'skipped');
  const { reportedDurations, ...ordinary } = measured;
  assert.deepEqual(ordinary, legacy);
  assert.equal(changes(), before);
  t.diagnostic(`GET ${f.route}&cursor=0&reportedDurations=1 → HTTP 200 ${JSON.stringify({reportedDurations})}; done task "unknown" and skipped task "omitted" have no own span key.`);
  assert.equal((await f.get(f.route + '&reportedDurations=1', false)).status, 401);
  for (const flag of ['0', '2', 'true', '']) assert.equal((await f.get(f.route + `&reportedDurations=${flag}`)).status, 400);
  assert.equal((await f.get(f.route + '&cursor=1&reportedDurations=1')).status, 400);
  assert.equal((await f.get('/v1/plans?reportedDurations=1')).status, 404);
  assert.equal((await f.read('&cursor=1')).reportedDurations, undefined);
  assert.equal(f.store.detail(f.source.id,'P1').reportedDurations, undefined);
  f.move(10);
  assert.equal(f.store.apply(done,f.actor).rev, f.revision);
  assert.deepEqual((await f.read()).reportedDurations, reportedDurations);
  f.change({waited:'done'});
  assert.deepEqual((await f.read()).reportedDurations, {planMs:10*MIN, doneMs:{waited:8*MIN, parallel:8*MIN}});
});

test('reset on reopen, repeated completion, skipped, removal and kind change; atomic finish is a report', async t => {
  const f = await timingFixture(t);
  const items = ['known','unfinished','skip','replace','remove','restart'].map(id => task(id,'working'));
  f.start(items);
  f.move(1); f.change({known:'done', restart:'done', skip:'skipped'});
  f.move(2); f.apply({op:'revise', items:[
    ...items.filter(i => !['replace','remove'].includes(i.id)).map(({status:_status,...i}) => i),
    {...task('replace'), kind:'group'},
  ]});
  f.move(3); f.apply({op:'finish',outcome:'cancelled'});
  f.move(5); f.apply({op:'revise',reopen:true,items:[
    task('known','done'), task('unfinished','working'), task('skip','done'), task('replace','done'), task('remove','done'), task('restart','pending'),
  ]});
  assert.deepEqual((await f.read()).reportedDurations, {planMs:5*MIN, doneMs:{known:MIN}});
  f.move(6); f.change({restart:'done'});
  assert.deepEqual((await f.read()).reportedDurations?.doneMs, {known:MIN});
  f.move(7); f.change({restart:'pending'});
  f.move(8); f.change({restart:'working'});
  f.move(10); f.apply({op:'finish',outcome:'finished',changes:[{id:'unfinished',status:'done'},{id:'restart',status:'done'}]});
  assert.deepEqual((await f.read()).reportedDurations, {planMs:10*MIN, doneMs:{known:MIN, unfinished:5*MIN, restart:2*MIN}});
  f.move(12); f.apply({op:'revise',reopen:true,items:[
    task('known','done'), task('unfinished','done'), task('restart','done'), task('skip','done'), task('replace','done'), task('remove','done'),
  ]});
  assert.deepEqual((await f.read()).reportedDurations, {planMs:12*MIN, doneMs:{known:MIN, unfinished:5*MIN, restart:2*MIN}});
});

test('auto binding and user cancellation do not advance the report clock or complete work', async t => {
  const f = await timingFixture(t);
  f.store.installSubagentRuns();
  f.store.installDelegationControl();
  f.start([task('completed','working'), task('assigned','working')]);
  f.move(2); f.change({completed:'done'});
  f.move(3);
  const declaration = f.store.declareDelegation({op:'delegate',plan:'P1',oid:'intent',rev:f.revision,assign:['assigned']},f.actor);
  const key = {source:f.source.id,parent:f.actor.sessionId,message:'message',call:'call'};
  f.store.beforeRun(key,f.actor,'subagent',{},at(4).getTime());
  f.move(5);
  f.store.afterRun(key,0,{...f.child,directory:f.actor.directory},'returned');
  const bound = await f.read();
  assert.ok(bound.plan.revision > declaration.rev);
  assert.equal(bound.contributions.data.at(-1)?.reportedAt, at(5).toISOString());
  assert.equal(bound.plan.reportedAt, at(2).toISOString());
  assert.deepEqual(bound.reportedDurations, {planMs:2*MIN,doneMs:{completed:2*MIN}});
  f.move(8);
  const cancelled = f.store.cancelPlan({
    storeId:bound.storeId,binding:bound.sourceBinding,source:f.source.id,plan:'P1',rev:bound.plan.revision,cleanupRev:0,oid:'user-cancel',confirmed:true,
  });
  assert.equal(cancelled.reportedAt, at(8).toISOString());
  assert.deepEqual((await f.read()).reportedDurations, bound.reportedDurations);
  f.move(12);
  f.apply({op:'revise',oid:'reopen',rev:cancelled.rev,reopen:true,title:'Reopened'});
  f.move(12.5); f.change({assigned:'done'});
  assert.deepEqual((await f.read()).reportedDurations, {planMs:12.5*MIN,doneMs:{completed:2*MIN,assigned:30_000}});
});

test('bounded history serves all pages, keeping independently proved spans and blocked timing', async t => {
  const f = await timingFixture(t);
  const items = [task('old','working'), task('wait'), ...Array.from({length:LIMITS.planItems-3},(_,i) => task(`unused-${i}`)), task('far','skipped')];
  const chunks = items.length / LIMITS.chunkItems;
  for (let chunk = 0; chunk < chunks; chunk++) {
    f.apply({op:'stage',upload:'large',chunk,items:items.slice(chunk*LIMITS.chunkItems,(chunk+1)*LIMITS.chunkItems)});
  }
  f.apply({op:'commit',upload:'large',chunks,title:'Paged plan'});
  // Small keyed history plus the 1,000-item snapshots crosses the visit or byte
  // ceiling before creation; a newer working observation is not the oldest one.
  f.move(1); f.change({old:'working'});
  for (let i=0; i<REPORTED_DURATIONS_LIMITS.snapshotVisits; i++) {
    f.move(2+i); f.apply({op:'revise',title:`Edit ${i}`});
  }
  const end = REPORTED_DURATIONS_LIMITS.snapshotVisits + 2;
  f.move(end); f.change({old:'done',far:'working'});
  f.move(end+1); f.change({far:'done',wait:'blocked'});
  const page = await f.read();
  assert.equal(page.items.data.some(i => i.id === 'far'), false);
  assert.ok(page.items.nextCursor);
  assert.deepEqual(page.reportedDurations, {planMs:(end+1)*MIN,doneMs:{far:MIN}});
  assert.equal((await f.read(`&cursor=${page.items.nextCursor}`)).reportedDurations, undefined);
  assert.equal(page.blockedTiming?.items.wait?.kind, 'exact');

  for (const corrupt of [{reportedAt:'invalid'}, {reportedAt:at(end+2).toISOString()}, {padding:'x'.repeat(REPORTED_DURATIONS_LIMITS.inputBytes)}]) {
    // Fault lies beyond both the exact blocked interval and the short completed attempt.
    f.snapshot(f.revision-3, p => { delete p.padding; Object.assign(p,{reportedAt:at(end-2).toISOString()},corrupt); });
    const damaged = await f.read();
    assert.deepEqual(damaged.reportedDurations,page.reportedDurations);
    assert.deepEqual(damaged.blockedTiming,page.blockedTiming);
  }
});

test('projection is omitted on retired identity or when it alone would overflow a valid detail reply', async t => {
  const f = await timingFixture(t);
  f.start([task('measure','working')]);
  f.move(2); f.change({measure:'done'});
  const detail = f.store.detail(f.source.id,'P1');
  f.store.bindReads(f.source.id,false);
  assert.equal(blockedAndReportedTiming(f.store,detail).reportedDurations,undefined);
  f.store.bindReads(f.source.id,true);
  f.move(3); f.change({measure:'done'});
  // A later ordinary report does not invalidate the immutable pinned revision.
  assert.equal(blockedAndReportedTiming(f.store,detail).reportedDurations?.planMs,2*MIN);
  const legacy = await f.read('');
  const saved = legacy.contributions.data[0]!;
  const padded = {...saved, padding:''};
  const testBody = {...legacy, contributions:{...legacy.contributions,data:[padded,...legacy.contributions.data.slice(1)]}};
  padded.padding = 'x'.repeat(LIMITS.responseBytes - Buffer.byteLength(JSON.stringify(testBody)));
  f.store.db.prepare('UPDATE contributions SET payload=? WHERE source=? AND plan=? AND revision=1').run(JSON.stringify(padded),f.source.id,'P1');
  const base = await f.read('');
  assert.equal(Buffer.byteLength(JSON.stringify(base)),LIMITS.responseBytes);
  assert.deepEqual(await f.read(),base);
});
