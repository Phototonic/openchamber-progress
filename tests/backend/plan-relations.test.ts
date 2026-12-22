import { COORDINATION } from '../../plugin/guidance.ts';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { test } from 'node:test';
import plugin from '../../plugin/index.ts';
import { createProgressServer } from '../../service/server.ts';
import { mentionAddress } from '../../service/mentions.ts';
import { deriveDependencies } from '../../shared/dependency-derivation.ts';
import { Store } from '../../shared/store.ts';
import type { ItemInput } from '../../shared/progress.ts';
import { createFixtureBinding } from '../fixtures/managed.ts';
import { productionFixture } from '../fixtures/production.ts';

const task = (id: string, status: ItemInput['status'] = 'pending', dependencies?: string[]): ItemInput =>
  ({ id, title: id === 'ship' ? 'Ship delivery' : 'Verify API', kind: 'task', status, ...(dependencies ? { dependencies } : {}) });
const start = (plan: string, ...items: ItemInput[]) => ({ op: 'start', plan, oid: 'start', rev: 0, title: 'Same title', items });
const relation = (rev = 1, targetRev = 1, oid = 'wire-api') => ({
  op: 'relate', plan: 'delivery', oid, rev, item: 'ship', action: 'set', relation: { kind: 'requires', plan: 'api', item: 'verify', targetRev },
});
function remove(rev: number) {
  const { targetRev: _, ...target } = relation().relation;
  return { ...relation(), oid: 'remove', rev, action: 'remove', relation: target };
}
function project(store: Store, source: string, plan: string) {
  const d = store.detail(source, plan, 0, true);
  assert.ok(d.planRelations);
  return d.planRelations;
}
function readiness(store: Store, source: string, plan = 'delivery', item = 'ship') {
  const value = deriveDependencies(store.get(source, plan)!.items, project(store, source, plan));
  assert.equal(value.state, 'valid');
  return value.tasks.get(item)!;
}

test('registered relate: exact identity, verified ownership, atomic receipt and negotiated HTTP read', async () => {
  const root = mkdtempSync('/tmp/opencode/plan-relations-tool-');
  const envBefore = new Map<string, string | undefined>();
  let dispose: (() => Promise<void>) | undefined, store: Store | undefined, service: ReturnType<typeof createProgressServer> | undefined;
  try {
    for (const dir of ['config/opencode','data/opencode','project']) mkdirSync(join(root, dir), { recursive: true, mode: 0o700 });
    const { env } = createFixtureBinding(root);
    for (const [key, value] of Object.entries({ ...env, AGENT_PROGRESS_BINDING: undefined, OPENCODE_DB: undefined, OPENCODE_CONFIG_DIR: undefined })) {
      envBefore.set(key, process.env[key]);
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
    let tool: any, skill: any;
    const ctx: any = {
      session: { hook: async () => ({ dispose: async () => {} }), get: async ({ sessionID }: any) => ({ id: sessionID, agent: 'synthetic', location: { directory: join(root, 'project') } }) },
      skill: { transform: async (cb: any) => cb({ add: (v: any) => { skill = v; } }) },
      tool: { hook: async () => ({ dispose: async () => {} }), transform: async (cb: any) => cb({ namespace: () => {}, add: (v: any) => { tool = v; } }), list: async () => [] },
      rpc: { register: async () => {} }, permission: { assert: async () => { throw Error('Unexpected document read'); } },
    };
    dispose = await plugin.setup(ctx) as typeof dispose;
    const call = async (r: unknown, sessionID = 'delivery-owner') => JSON.parse((await tool.execute(r, { sessionID, agent: 'synthetic' })).content);
    assert.equal((await call(start('delivery', task('ship', 'pending', ['verify']), task('verify','done')))).rev, 1);
    assert.equal((await call(start('api', task('verify','working')), 'api-owner')).rev, 1);
    assert.equal((await call(start('same-title', task('verify','done')), 'other-owner')).rev, 1);
    store = new Store(join(root,'store/progress.sqlite'));
    const source = store.list().sources[0]!.id;
    store.bindReads(source, true);
    service = createProgressServer(store, 'fixture-only');
    service.listen(0, '127.0.0.1'); await once(service,'listening');
    const base = `http://127.0.0.1:${(service.address() as {port: number}).port}`;
    const path = `/v1/plan?source=${source}&plan=delivery`;
    const auth = { authorization: 'Bearer fixture-only' };
    const get = async (route: string) => {
      const reply = await fetch(base + route, { headers: auth });
      assert.equal(reply.status, 200);
      return reply.json();
    };
    assert.equal((await get('/health')).planRelations, 1);
    assert.equal((await fetch(base + path + '&planRelations=1')).status, 401);
    assert.deepEqual((await get(path + '&planRelations=1')).planRelations.requires, []);
    assert.equal(store.db.prepare("SELECT count(*) n FROM sqlite_master WHERE name GLOB 'plan_relation_*'").get()?.n, 0, 'neither health nor GET installs storage');
    assert.deepEqual(await call(relation(0)), { error: 'conflict', rev: 1 });
    assert.deepEqual(await call(relation(1, 2)), { error: 'conflict' });
    assert.deepEqual(await call(relation(), 'api-owner'), { error: 'assignment' });
    const foreign = { id: 'other-source', configRoot: join(root,'foreign-config'), dataRoot: join(root,'foreign-data'), verified: true };
    store.registerSource(foreign);
    const actor = { sourceId: foreign.id, sessionId: 'delivery-owner', directory: join(root,'project'), projectId: 'fixture', agent: 'synthetic', parentId: null, ancestry: [], verifiedSource: true };
    store.apply(start('delivery', task('ship')), actor);
    store.apply(start('foreign-target', task('verify','done')), actor);
    assert.throws(() => store!.apply(relation(), actor), { code: 'source-unverified' });
    assert.deepEqual(await call({ ...relation(), relation: { ...relation().relation, plan: 'foreign-target' } }), { error: 'conflict' });
    const receipt = await call(relation());
    assert.deepEqual(receipt, { plan: 'delivery', rev: 2, structuralRev: 1, title: 'Same title', done: '1/2' });
    assert.deepEqual(await call(relation()), receipt);
    assert.deepEqual(await call(relation(1, 9)), { error: 'operation-reused' });
    assert.deepEqual(await call(relation(), 'api-owner'), { error: 'operation-reused' });
    assert.equal(store.get(source,'api')?.revision, 1);
    assert.equal(store.get(source,'same-title')?.revision, 1);
    assert.equal((await get(path)).planRelations, undefined);
    const waiting = (await get(path + '&planRelations=1')).planRelations;
    assert.deepEqual(waiting.requires, [{ item: 'ship', target: { plan: 'api', item: 'verify' }, observed: { revision: 1, cleanupRev: 0, status: 'working' } }]);
    const reverse = (await get(`/v1/plan?source=${source}&plan=api&planRelations=1`)).planRelations;
    assert.deepEqual(reverse.requiredBy, [{ item: 'verify', dependent: { plan: 'delivery', item: 'ship' }, observed: { revision: 2, cleanupRev: 0, status: 'pending' }, unlocks: true }]);
    assert.equal(readiness(store, source).group, 'waiting', 'local verify is done; the same ID in api is distinct');
    const read = await call({ op: 'read', plan: 'delivery', page: 0 });
    assert.equal(read.planRelations.token, waiting.token);
    const mention = async () => {
      const search = await fetch(base + '/mentions/search', { method: 'POST', headers: { ...auth, 'content-type':'application/json' }, body: JSON.stringify({ query: 'delivery', directory: null }) });
      assert.equal(search.status, 200);
      const {items} = await search.json();
      const row = items.find((r:{id:string}) => mentionAddress(r.id).source === source);
      assert.ok(row);
      const reply = await fetch(base + '/mentions/resolve', { method: 'POST', headers: { ...auth, 'content-type':'application/json' }, body: JSON.stringify({ id: row.id }) });
      assert.equal(reply.status, 200);
      return (await reply.json()).text as string;
    };
    assert.match(await mention(), /No ready next step is recorded/);
    await call({ op: 'change', plan: 'api', oid: 'done', rev: 1, changes: [{ id: 'verify', status: 'done' }] }, 'api-owner');
    const ready = (await get(path + '&planRelations=1')).planRelations;
    assert.notEqual(ready.token, waiting.token);
    assert.equal(ready.revision, waiting.revision);
    assert.equal(ready.requires[0].observed.status, 'done');
    assert.equal(readiness(store, source).group, 'ready');
    assert.match(await mention(), /Suggested next step[^\n]*\nShip delivery/);
    assert.deepEqual(await call(remove(2)), { plan: 'delivery', rev: 3, structuralRev: 1, title: 'Same title', done: '1/2' });
    assert.deepEqual(await call(relation()), receipt, 'replayed set cannot reattach');
    assert.deepEqual(project(store, source, 'delivery').requires, []);
    for (const text of [COORDINATION, readFileSync('plugin/SKILL.md','utf8')]) {
      const sample = text.match(/\{"op":"relate","plan":"delivery"[^`\n]+?\}\}/)?.[0];
      assert.deepEqual(JSON.parse(sample ?? 'null'), relation(4, 7));
      assert.match(text, /unsupported/i);
    }
  } finally {
    if (service) await new Promise<void>(resolve => service!.close(() => resolve()));
    store?.close();
    await dispose?.();
    for (const [key,value] of envBefore) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
    rmSync(root, { recursive: true, force: true });
  }
});

async function released(root: string, rev = 'refs/tags/v1.9.0') {
  const git = (args: string[]) => execFileSync('git', args, { encoding: 'utf8', timeout: 15_000 });
  for (const name of git(['ls-tree','-r','--name-only',rev,'shared']).trim().split('\n')) {
    const path = join(root,name); mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    writeFileSync(path, git(['show', `${rev}:${name}`]), { mode: 0o600 });
  }
  const load = (name: string) => import(pathToFileURL(join(root,'shared',name)).href);
  return { OldStore: (await load('store.ts')).Store as typeof Store, oldDerive: (await load('dependency-derivation.ts')).deriveDependencies as typeof deriveDependencies };
}

test('unmodified 1.9.0 writer preserves continuous links, retires reused IDs, and reopens without migration', async () => {
  const f = productionFixture(), source = f.source.id;
  let old: Store | undefined, forward: Store | undefined;
  try {
    const { OldStore, oldDerive } = await released(join(f.root, 'released'));
    old = new OldStore(f.store.file); old.bindReads(source,true);
    f.store.bindReads(source,true);
    old.apply(start('delivery', task('ship')),f.actor);
    old.apply(start('api', task('verify','working')),f.actor);
    assert.throws(() => old!.apply(relation(),f.actor), { code: 'invalid' });
    const attached = f.store.apply(relation(),f.actor);
    assert.equal(readiness(f.store,source).group,'waiting');
    old.apply({ op:'revise', plan:'api', oid:'rename', rev:1, items:[{ id:'g', title:'Checks', kind:'group' },{ ...task('verify','done'), title:'Renamed', parentId:'g' }] },f.actor);
    assert.equal(readiness(f.store,source).group,'ready', 'same task survives rename, move and old writes');
    old.apply({ op:'stage', plan:'api', oid:'stage', rev:2, upload:'new',chunk:0,items:[{ id:'verify',title:'Now a group',kind:'group' }] },f.actor);
    assert.equal(readiness(f.store,source).group,'ready','staging is not a committed removal');
    old.apply({ op:'commit', plan:'api', oid:'commit', rev:2, upload:'new',chunks:1 },f.actor);
    old.apply({ op:'revise', plan:'api', oid:'reuse', rev:3, items:[task('verify','done')] },f.actor);
    assert.equal(project(f.store,source,'delivery').requires[0].observed,null);
    assert.deepEqual(f.store.apply(relation(),f.actor),attached);
    assert.deepEqual(project(f.store,source,'api').requiredBy, []);
    old.close(); old = new OldStore(f.store.file); old.bindReads(source,true);
    const oldFacts = oldDerive(old.detail(source,'delivery').items.data);
    assert.equal(oldFacts.state,'valid');
    assert.equal(oldFacts.tasks.get('ship')?.group,'ready','documented legacy false Ready');
    forward = new Store(f.store.file); forward.bindReads(source,true);
    assert.equal(readiness(forward,source).group,'waiting');
    assert.throws(() => forward!.apply(relation(2,2,'stale'),f.actor), { code:'conflict' });
    forward.apply(relation(2,4,'fresh'),f.actor);
    assert.equal(readiness(forward,source).group,'ready');
    const cleanup = { storeId:forward.list().storeId,source,plan:'api',rev:4,cleanupRev:0,oid:'archive',active:true };
    old.cleanup('archive',cleanup);
    assert.equal(project(forward,source,'delivery').requires[0].observed,null);
    const { active: _, ...restore } = cleanup;
    old.cleanup('restore',{ ...restore,oid:'restore',cleanupRev:1 });
    assert.equal(readiness(forward,source).group,'ready','restore retains continuous memberships');
    old.cleanup('delete',{ ...cleanup,oid:'delete',cleanupRev:2,confirmed:true });
    assert.equal(project(forward,source,'delivery').requires[0].observed,null,'deleting a target does not delete the wait');
    old.apply({ op:'revise',plan:'delivery',oid:'drop-local',rev:3,items:[] },f.actor);
    old.apply({ op:'revise',plan:'delivery',oid:'reuse-local',rev:4,items:[task('ship')] },f.actor);
    assert.deepEqual(project(forward,source,'delivery').requires,[],'reused local task never inherits a relation');
    assert.equal(forward.db.prepare('PRAGMA integrity_check').get()?.integrity_check,'ok');
  } finally { old?.close(); forward?.close(); f.cleanup(); }
});

test('absence never reconnects; admission rejects a cross-plan cycle and reads quarantine a cycle introduced by revise', () => {
  const f=productionFixture(), { store, actor }=f, source=f.source.id;
  try {
    store.bindReads(source,true);
    store.apply(start('delivery', task('ship'), task('middle','done')),actor);
    store.apply(relation(1,0),actor);
    store.apply(start('api', task('verify','done')),actor);
    assert.equal(project(store,source,'delivery').requires[0].observed,null);
    const back = { ...relation(), plan:'api', item:'verify', relation:{ kind:'requires',plan:'delivery',item:'middle',targetRev:2 } };
    store.apply(back,actor);
    store.apply(relation(2,2,'fresh'),actor);
    const directCycle={ ...back, rev:2, oid:'cycle', relation:{ ...back.relation,item:'ship',targetRev:3 } };
    assert.throws(() => store.apply(directCycle,actor),{ code:'invalid' });
    assert.equal(store.get(source,'api')?.revision,2);
    store.apply({ op:'revise',plan:'delivery',oid:'legacy-cycle',rev:3,items:[task('ship'),task('middle','done',['ship'])] },actor);
    assert.equal(project(store,source,'delivery').coverage,'partial');
    assert.equal(readiness(store,source).group,'waiting');
    assert.equal(project(store,source,'api').requiredBy[0].unlocks,false);
    store.apply(remove(4),actor);
    assert.equal(project(store,source,'delivery').coverage,'complete');
    assert.equal(readiness(store,source).group,'ready');
  } finally { f.cleanup(); }
});

test('discovery edits name exact same-plan endpoints and leave progress intact', () => {
  const f = productionFixture(), plan = 'release', source = f.source.id;
  try {
    f.store.bindReads(source, true);
    f.store.apply(start(plan, task('origin'), task('followup'), task('second')), f.actor);
    const edit = (rev: number, oid: string, target: string, action: 'set' | 'remove' = 'set') => ({
      op: 'relate', plan, item: 'followup', rev, oid, action, relation: { kind: 'discovered-from', plan, item: target },
    });
    const read = () => f.store.detail(source, plan);
    const before = read();
    const set = edit(1, 'set', 'origin');
    assert.throws(() => f.store.apply({ ...set, relation: { ...set.relation, targetRev: 1 } }, f.actor), { code: 'invalid' });
    assert.throws(() => f.store.apply({ ...set, relation: { ...set.relation, plan: 'other' } }, f.actor), { code: 'invalid' });
    assert.throws(() => f.store.apply(edit(1, 'self', 'followup'), f.actor), { code: 'invalid' });
    f.store.apply(set, f.actor);
    f.store.apply(edit(2, 'replace', 'second'), f.actor);
    const origin = () => read().items.data.find(i => i.id === 'followup')?.discoveredFrom;
    assert.equal(origin(), 'second');
    assert.throws(() => f.store.apply(edit(3, 'wrong-endpoint', 'origin', 'remove'), f.actor), { code: 'not-found' });
    assert.equal(origin(), 'second');
    f.store.apply(edit(3, 'remove', 'second', 'remove'), f.actor);
    assert.equal(origin(), undefined);
    assert.deepEqual(read().plan.counts, before.plan.counts);
    assert.deepEqual(read().items, before.items);
  } finally { f.cleanup(); }
});

test('a released writer retires discovery links across removal and ID reuse', async () => {
  const f = productionFixture(), source = f.source.id, plan = 'release';
  let old: Store | undefined;
  try {
    const { OldStore } = await released(join(f.root, 'baseline'), 'refs/tags/v1.10.0');
    old = new OldStore(f.store.file);
    f.store.bindReads(source, true);
    const tasks = [task('installer'), task('migration')];
    f.store.apply(start(plan, ...tasks), f.actor);
    const rel = { op: 'relate', plan, rev: 1, oid: 'discovered', item: 'migration', action: 'set',
      relation: { kind: 'discovered-from', plan, item: 'installer' } };
    f.store.apply(rel, f.actor);
    assert.deepEqual(f.store.apply(rel, f.actor).rev, 2);
    const origin = () => f.store.detail(source, plan).items.data.find(i => i.id === 'migration')?.discoveredFrom;
    assert.equal(origin(), 'installer');
    assert.equal(project(f.store, source, plan).requires.length, 0);
    assert.equal(old.detail(source, plan).plan.counts.total, 2);
    old.apply({ op: 'revise', plan, oid: 'drop', rev: 2, items: [tasks[0]] }, f.actor);
    old.apply({ op: 'revise', plan, oid: 'reuse', rev: 3, items: tasks }, f.actor);
    assert.equal(origin(), undefined);
    f.store.apply({ ...rel, rev: 4, oid: 'record-again' }, f.actor);
    old.apply({ op: 'revise', plan, oid: 'drop-origin', rev: 5, items: [tasks[1]] }, f.actor);
    assert.equal(origin(), undefined);
  } finally { old?.close(); f.cleanup(); }
});
