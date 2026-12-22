import { COORDINATION } from '../../plugin/guidance.ts';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { test } from 'node:test';
import plugin from '../../plugin/index.ts';
import { createProgressServer } from '../../service/server.ts';
import { readChildPlanRollup, readPlanRelations } from '../../shared/plan-relations.ts';
import type { ItemInput } from '../../shared/progress.ts';
import { Store } from '../../shared/store.ts';
import { createFixtureBinding } from '../fixtures/managed.ts';
import { productionFixture } from '../fixtures/production.ts';

const task = (id: string, status: ItemInput['status'] = 'pending'): ItemInput => ({ id, title: id, status, kind: 'task' });
const start = (plan: string, items = [task('checks')]) => ({ op: 'start', plan, oid: 'start', rev: 0, title: 'Verification', items });
const link = (plan: string, target: string, rev: number, targetRev: number, oid = 'show-checks', item = 'checks') =>
  ({ op: 'relate', plan, oid, rev, item, action: 'set', relation: { kind: 'child-plan', plan: target, targetRev } });
const remove = (plan: string, target: string, rev: number) =>
  ({ ...link(plan, target, rev, 1, 'remove'), action: 'remove', relation: { kind: 'child-plan', plan: target } });
const detail = (store: Store, source: string, plan: string) => store.detail(source, plan, 0, true).planRelations;

test('registered tool verifies the exact target owner; child updates refresh authenticated reads without a parent report', async () => {
  const root = mkdtempSync('/tmp/opencode/child-plan-tool-');
  const priorEnv = new Map<string, string | undefined>();
  let dispose: (() => Promise<void>) | undefined, store: Store | undefined, service: ReturnType<typeof createProgressServer> | undefined;
  try {
    for (const dir of ['config/opencode','data/opencode','project']) mkdirSync(join(root,dir), { recursive: true, mode: 0o700 });
    const { env } = createFixtureBinding(root);
    for (const [key, value] of Object.entries({ ...env, AGENT_PROGRESS_BINDING: undefined, OPENCODE_DB: undefined, OPENCODE_CONFIG_DIR: undefined })) {
      priorEnv.set(key, process.env[key]);
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
    let tool: any, skill: any, observeChild = true;
    const ctx: any = {
      session: { hook: async () => ({ dispose: async () => {} }), get: async ({ sessionID }: any) => {
        if (sessionID === 'child-owner' && !observeChild) throw Error('not available');
        return { id: sessionID, ...(sessionID === 'child-owner' ? { parentID: 'parent-owner' } : {}),
          agent: 'synthetic', location: { directory: join(root, 'project') } };
      } },
      skill: { transform: async (cb: any) => cb({ add: (v: any) => { skill = v; } }) },
      tool: { hook: async () => ({ dispose: async () => {} }), transform: async (cb: any) => cb({ namespace: () => {}, add: (v: any) => { tool = v; } }), list: async () => [] },
      rpc: { register: async () => {} }, permission: { assert: async () => { throw Error('unexpected document read'); } },
    };
    dispose = await plugin.setup(ctx) as typeof dispose;
    const call = async (r: unknown, sessionID = 'parent-owner') => JSON.parse((await tool.execute(r, { sessionID, agent: 'synthetic' })).content);
    assert.equal((await call(start('release'))).rev, 1);
    const fixtureItems = [task('first','done'), task('second','done'), task('third','blocked'), task('optional','skipped')];
    assert.equal((await call(start('verification', fixtureItems), 'child-owner')).rev, 1);
    assert.equal((await call(start('same-title', fixtureItems), 'unrelated-owner')).rev, 1);
    assert.deepEqual(await call(link('release','same-title',1,1)), { error: 'assignment' });
    assert.deepEqual(await call(link('release','verification',1,1), 'child-owner'), { error: 'assignment' });
    observeChild = false;
    assert.deepEqual(await call(link('release','verification',1,1)), { error: 'assignment' });
    observeChild = true;
    assert.deepEqual(await call(link('release','verification',1,2)), { error: 'conflict' });
    const report = link('release','verification',1,1);
    const attached = await call(report);
    assert.deepEqual(attached, { plan:'release',rev:2,structuralRev:1,title:'Verification',done:'0/1' });
    observeChild = false;
    assert.deepEqual(await call(report), attached, 'identical replay is not a second ownership admission');
    observeChild = true;
    assert.deepEqual(await call({ op:'change',plan:'release',oid:'not-assigned',rev:2,changes:[{ id:'checks',status:'done' }] }, 'child-owner'), { error: 'assignment' });
    assert.deepEqual(await call({ op:'change',plan:'verification',oid:'not-owner',rev:1,changes:[{ id:'third',status:'done' }] }), { error: 'assignment' });

    store = new Store(join(root,'store/progress.sqlite'));
    const source = store.list().sources[0]!.id;
    store.bindReads(source, true);
    service = createProgressServer(store, 'fixture-only');
    service.listen(0,'127.0.0.1'); await once(service,'listening');
    const base = `http://127.0.0.1:${(service.address() as {port: number}).port}`;
    const get = async (route: string) => {
      const response = await fetch(base + route, { headers: { authorization:'Bearer fixture-only' } });
      assert.equal(response.status, 200); return response.json();
    };
    const route = `/v1/plan?source=${source}&plan=release&planRelations=1`;
    assert.equal((await get('/health')).childPlanProgress, 1);
    assert.equal((await fetch(base + route)).status, 401);
    assert.equal((await fetch(base + '/v1/plans?childPlanProgress=1')).status, 401);
    const read = await get(route);
    const observed = { revision:1,cleanupRev:0,done:2,total:3,blocked:true };
    assert.deepEqual(read.planRelations.children, { coverage:'complete',rows:[{ plan:'verification',item:'checks',observed }] });
    assert.deepEqual(read.plan.counts, { done:0,total:1,remaining:1,skipped:0 });
    assert.equal(read.items.data[0].status,'pending');
    assert.deepEqual(read.links, []);
    assert.deepEqual((await call({ op:'read',plan:'release',page:0 })).planRelations.children, read.planRelations.children);
    const keys = JSON.stringify([{ source,plan:'release' },{ source,plan:'verification' }]);
    const searchState = `/v1/search-state?${new URLSearchParams({ storeId:store.list().storeId,keys })}`;
    assert.equal((await get(searchState)).planRelations,undefined);
    assert.deepEqual((await get(`${searchState}&planRelations=1`)).planRelations,read.planRelations);
    const compact = async () => (await get('/v1/plans?session=parent-owner&childPlanProgress=1')).data;
    const [row] = await compact();
    assert.deepEqual(row.childPlans, { coverage:'complete',plans:[{ plan:'verification',observed }] });
    assert.equal((await get('/v1/plans?session=parent-owner')).data[0].childPlans, undefined);
    assert.deepEqual(await call({ op:'finish',plan:'release',oid:'too-soon',rev:2,outcome:'finished' }), { error:'unfinished' });
    await call({ op:'change',plan:'verification',oid:'continue',rev:1,changes:[{ id:'third',status:'working' }] }, 'child-owner');
    const latest = await get(route);
    assert.notEqual(latest.planRelations.token,read.planRelations.token);
    assert.equal(latest.plan.revision,read.plan.revision);
    assert.equal(latest.plan.reportedAt,read.plan.reportedAt);
    assert.deepEqual(latest.contributions,read.contributions);
    assert.deepEqual((await get(`${searchState}&planRelations=1`)).planRelations,latest.planRelations,
      'board search refreshes child facts on its existing selected-key request');
    assert.deepEqual((await compact())[0].childPlans.plans[0].observed,{ ...observed,revision:2,blocked:false });
    const childBefore = store.get(source,'verification');
    assert.deepEqual(await call({ op:'finish',plan:'release',oid:'done',rev:2,outcome:'finished',changes:[{ id:'checks',status:'done' }] }),
      { plan:'release',rev:3,structuralRev:1,changed:['checks'],title:'Verification',done:'1/1' });
    assert.deepEqual(store.get(source,'verification'),childBefore,'finish remains local while the child is unfinished');
    for (const text of [COORDINATION, readFileSync('plugin/SKILL.md','utf8')]) {
      const sample = text.match(/\{"op":"relate","plan":"release"[^`\n]+?\}\}/)?.[0];
      assert.deepEqual(JSON.parse(sample ?? 'null'), link('release','verification',2,3));
      assert.match(text, /unsupported/i);
    }
  } finally {
    if (service) await new Promise<void>(resolve => service!.close(() => resolve()));
    store?.close(); await dispose?.();
    for (const [key,value] of priorEnv) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
    rmSync(root,{ recursive:true,force:true });
  }
});

test('one level in both orders, one child per task, and distinct compact targets', () => {
  const f = productionFixture(), { store, actor } = f, source = f.source.id;
  try {
    store.bindReads(source,true);
    for (const plan of ['parent','child','grandchild']) store.apply(start(plan,[task('checks'),task('another')]),actor);
    const set = (p: string,c: string) => link(p,c,store.get(source,p)!.revision,store.get(source,c)!.revision,`link-${c}`);
    assert.throws(() => store.apply(set('parent','parent'),actor), { code:'invalid' });
    store.apply(set('parent','child'),actor);
    for (const input of [set('child','grandchild'),set('child','parent'),set('parent','grandchild')])
      assert.throws(() => store.apply(input,actor), { code:'invalid' });
    assert.equal(store.get(source,'parent')?.revision,2);
    assert.equal(store.get(source,'child')?.revision,1);
    store.apply(link('parent','child',2,1,'second-row','another'),actor);
    assert.equal(detail(store,source,'parent')?.children?.rows.length,2);
    const parent = store.list({ childPlans:true }).data.find(p => p.id === 'parent')!;
    assert.equal(parent.childPlans?.plans.length,1);
    assert.equal(readChildPlanRollup(parent.childPlans,parent.id)?.coverage,'complete');
    assert.equal(readChildPlanRollup({ ...parent.childPlans, plans:[{ plan:'child',observed:null }] },parent.id),undefined);
    store.apply(remove('parent','child',3),actor);
    store.apply({ ...remove('parent','child',4),oid:'remove-second',item:'another' },actor);
    store.apply(set('child','grandchild'),actor);
    assert.throws(() => store.apply(link('parent','child',5,2,'reverse-order'),actor), { code:'invalid' });
    assert.equal(store.get(source,'parent')?.revision,5);
    assert.equal(detail(store,source,'parent')?.children,undefined);
    assert.equal(store.get(source,'grandchild')?.revision,1);
  } finally { f.cleanup(); }
});

test('unmodified 1.9.0 reopens and keeps local counts; archive, retirement and old parent replacement stay safe', async () => {
  const f = productionFixture(), { store, actor } = f, source = f.source.id;
  let old: Store | undefined;
  try {
    const rev = 'refs/tags/v1.9.0', legacy = join(f.root,'released');
    const git = (...args: string[]) => execFileSync('git',args,{ encoding:'utf8',timeout:15_000 });
    mkdirSync(legacy);
    for (const name of git('ls-tree','-r','--name-only',rev,'shared').trim().split('\n')) {
      mkdirSync(join(legacy,'shared'),{ recursive:true });
      writeFileSync(join(legacy,name),git('show',`${rev}:${name}`));
    }
    const { Store: OldStore } = await import(pathToFileURL(join(legacy,'shared/store.ts')).href) as { Store: typeof Store };
    store.bindReads(source,true);
    store.apply(start('release'),actor);
    store.apply(start('verification',[task('done','done'),task('next')]),actor);
    const relation = link('release','verification',1,1);
    const receipt = store.apply(relation,actor);
    old = new OldStore(store.file); old.bindReads(source,true);
    assert.deepEqual(old.detail(source,'release').plan.counts,{ done:0,total:1,remaining:1,skipped:0 });
    assert.equal(old.list().data.find(p => p.id === 'release')?.childPlans,undefined);
    assert.throws(() => old!.apply(link('release','verification',2,1,'unsupported'),actor),{ code:'invalid' });
    const bound = { storeId:store.list().storeId,source,plan:'verification',rev:1 };
    old.cleanup('archive',{ ...bound,cleanupRev:0,oid:'archive',active:true });
    const archived = detail(store,source,'release')!;
    assert.deepEqual(archived.children,{ coverage:'partial',rows:[{ plan:'verification',item:'checks',observed:null }] });
    assert.deepEqual(readPlanRelations(archived,{ source,plan:'release',revision:2,cleanupRev:0 }),archived);
    old.cleanup('restore',{ ...bound,cleanupRev:1,oid:'restore' });
    assert.equal(detail(store,source,'release')?.children?.rows[0].observed?.done,1);
    old.cleanup('delete',{ ...bound,cleanupRev:2,oid:'delete',active:true,confirmed:true });
    assert.deepEqual(store.apply(relation,actor),receipt);
    assert.deepEqual(detail(store,source,'release')?.children,archived.children);
    old.apply({ op:'revise',plan:'release',rev:2,oid:'drop-task',items:[] },actor);
    old.apply({ op:'revise',plan:'release',rev:3,oid:'reuse-task',items:[task('checks')] },actor);
    assert.equal(detail(store,source,'release')?.children,undefined);
    assert.equal(store.db.prepare('PRAGMA integrity_check').get()?.integrity_check,'ok');
  } finally { old?.close(); f.cleanup(); }
});
