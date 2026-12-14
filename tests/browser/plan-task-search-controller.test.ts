// V3 (board search, controller): the actual startView/app.ts in a VM with the board's search hooks
// (freshness in place of the list poll, retirement on reset/hidden/dispose, guarded service,
// detail-plan metadata) and the production SearchController, over a REAL in-process HTTP service.
// Held replies are labelled seams; poll timers are driven explicitly (Try again = one poll).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { appCountsModules } from './app-counts-stub.ts';
import type { GuestRequest } from '@openchamber/sdk';
import type { ViewContext, ViewSpec } from '../../ui/shared/app.ts';
import * as source from '../../ui/shared/source.ts';
import * as summaries from '../../ui/shared/summary.ts';
import * as cleanup from '../../ui/shared/cleanup.ts';
import * as refresh from '../../ui/shared/refresh.ts';
import * as path from '../../ui/shared/path.ts';
import * as overlay from '../../ui/shared/overlay.ts';
import * as language from '../../ui/shared/language.ts';
import * as sessionContext from '../../ui/shared/session-context.ts';
import * as digestModule from '../../ui/shared/change-digest.ts';
import * as checkpoint from '../../ui/shared/change-digest-checkpoint.ts';
import { EMPTY_LIVE } from '../../ui/shared/live.ts';
import { ALL } from '../../ui/shared/scope.ts';
import { SearchController, type SearchCriteria } from '../../ui/shared/search.ts';
import { libraryId, seedSearchLibrary } from '../fixtures/plan-task-search.ts';
import { Device } from './change-digests-fixture.ts';
import { searchBackend, searchProxy, settle, until, deferred, type Backend, type SearchProxy } from './plan-task-search-fixture.ts';

const APP = ts.transpileModule(readFileSync(new URL('../../ui/shared/app.ts', import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;

type Ui = { selected: string | null; archived: boolean; search: { key: string; criteria: SearchCriteria } | null };
const criteria = (patch: Partial<SearchCriteria> = {}): SearchCriteria => ({ q: '', source: ALL, lifecycle: ALL, status: ALL, project: ALL, worktree: ALL, session: ALL, archived: false, labels: {}, ...patch });

function frame(svc: SearchProxy, surface: 'page' | 'panel' | 'status' = 'page', preReady = false) {
  const listeners: Record<string, (v?: any) => void> = {};
  const docListeners: Record<string, () => void> = {};
  class Node {
    dataset: Record<string, string> = {}; children: Node[] = [];
    get firstElementChild() { return this.children[0] ?? null; }
    contains(n: unknown): boolean { return n === this || this.children.some((c) => c.contains(n)); }
    querySelectorAll(): Node[] { return []; }
    querySelector() { return null; }
    closest() { return null; }
    focus() {} getAnimations() { return []; } setAttribute() {} append(...c: Node[]) { this.children.push(...c); } replaceChildren(c: Node) { this.children = [c]; }
  }
  const node = () => new Node();
  const body = node();
  // Like the board's HTML, #root starts without a status region. The first
  // announcement inserts a connected sibling, outside the repainted root.
  const mount = Object.assign(node(), { after: (sibling: Node) => body.append(Object.assign(sibling, { isConnected: true })) });
  body.append(mount);
  const document = { documentElement: node(), head: node(), body, visibilityState: 'visible', activeElement: null, getElementById: (id: string) => (id === 'root' ? mount : {}), addEventListener: (name: string, fn: () => void) => { docListeners[name] = fn; }, scrollingElement: { scrollTop: 0 } };
  let account = 'account-example';
  const device = new Device();
  const host = {
    serviceRequest: (q: GuestRequest) => svc.serviceRequest(q),
    storage: device.storage(),
    onItem() { return () => {}; },
    onConnection() { return () => {}; },
    onReady: (fn: any) => { listeners.ready = fn; }, onSession: (fn: any) => { listeners.session = fn; }, onDirectory: (fn: any) => { listeners.directory = fn; },
    openSession: async () => { throw new Error('search must never open a session'); }, toast: async () => {},
  };
  const copies: string[] = [];
  const exports: any = {};
  runInNewContext(APP, {
    AbortController, requestAnimationFrame: queueMicrotask,
    exports, document, navigator: { clipboard: { writeText: async (text: string) => { copies.push(text); } } }, crypto: globalThis.crypto, queueMicrotask, performance, console, setTimeout: () => 1, clearTimeout() {},
    window: { addEventListener: (name: string, fn: any) => { listeners[name] = fn; } },
    require: (name: string) => {
      if (name in appCountsModules) return appCountsModules[name];
      if (name === '@openchamber/sdk') return { connectHost: () => host };
      if (name === '@openchamber/sdk/ui') return { applyHostReady() {} };
      if (name === './phone-layout.ts') return { applyDeviceHooks() {} }; // presentation-only hook; phone-layout.test.ts covers the real module
      if (name === './source.ts') return source;
      if (name === './setup.ts') return { retireSetupSteps() {} };
      if (name === './summary.ts') return summaries;
      if (name === './cleanup.ts') return cleanup;
      if (name === './refresh.ts') return refresh;
      if (name === './path.ts') return path;
      if (name === './overlay.ts') return overlay;
      if (name === './language.ts') return language;
      if (name === './session-context.ts') return sessionContext;
      if (name === './change-digest.ts') return digestModule;
      if (name === './change-digest-checkpoint.ts') return checkpoint;
      if (name === './components.ts') return { el: node, refreshLabels() {}, retireReadingUi() {}, beginInfoPaint() {}, commitInfoPaint() {} };
      if (name === './live.ts') return { LiveWorkspace: class { snapshot = EMPTY_LIVE; sessionSubscriptionCount = 0; start() {} restart() {} want() {} dispose() {} } };
      if (name === './official.ts') return { OfficialMainState: class { check = async () => ({ next: null, apply: () => false }); } };
      return {};
    },
  });
  let vc!: ViewContext<Ui>;
  let paints = 0;
  let refreshes = 0;
  let contexts = 0;
  /** As the board: the three plans opened before the selection keep their part caches. */
  let recent: string[] = [];
  const search = new SearchController({ service: (current) => vc.service(current), changed: () => vc?.updateUi(() => ({})), visible: () => document.visibilityState !== 'hidden' });
  const board = surface === 'page';
  const active = (c: ViewContext<Ui>) => !!c.ui.search && search.key === c.ui.search.key;
  const spec: ViewSpec<Ui> = {
    surface, maxSessionSubscriptions: 2,
    initialUi: () => ({ selected: null, archived: false, search: null }),
    scope: (_c, ui) => ({ archived: ui.archived ? 'only' : 'exclude' }),
    wantProjects: () => [],
    refreshed: () => { refreshes++; },
    onContext: () => { contexts++; },
    reading: (c) => c.ui.selected ? { plan: c.ui.selected, scope: 'board-search' } : null,
    wantDetails: (c) => { const r = search.selectedPlan(); return active(c) && r && r.key === c.ui.selected ? [r] : []; },
    actionPlan: (c) => { const r = search.selectedPlan(); return r && active(c) ? c.detailPlan(r) : null; },
    forgetPlans: (keys, ui) => (keys.has(ui.selected ?? '') ? { selected: null } : {}),
    paint: (_root, c) => { paints++; vc = c; if (!c.ui.search && search.active) search.clear(); },
    // The board alone wires search; rail and Work Status have no search hooks at all.
    ...(board ? {
      partsKey: (c: ViewContext<Ui>) => (active(c) ? JSON.stringify([c.ui.search!.key, c.ui.selected]) : null),
      retainParts: (c: ViewContext<Ui>) => (active(c) ? new Set([...recent, ...(c.ui.selected ? [c.ui.selected] : [])]) : null),
      freshness: (c: ViewContext<Ui>) => (active(c) && search.freshKeys().length ? (service: source.ServiceHost) => search.revalidate(service, undefined, c.health?.planRelations === 1) : null),
      retire: (reason: 'reset' | 'hidden' | 'dispose') => { if (reason === 'reset') search.retire(); else if (reason === 'hidden') search.hidden(); else search.dispose(); },
    } : {}),
  };
  exports.startView(spec);
  const ready = () => listeners.ready({ session: null, directory: null, connection: { connected: true, account }, locale: 'en', surface, settings: {}, item: null, theme: {}, features: { deviceStorage: true } });
  if (!preReady) ready();
  let n = 0;
  return {
    search, copies, ready, get vc() { return vc; }, get paints() { return paints; }, get refreshes() { return refreshes; }, get contexts() { return contexts; },
    loaded: () => until(() => !!vc?.read, 'list read'),
    submit: async (patch: Partial<SearchCriteria>) => {
      const c = criteria({ archived: vc.ui.archived, ...patch });
      const key = `run-${++n}`;
      search.submit(key, c, { storeId: vc.read!.storeId, binding: vc.read!.binding }, EMPTY_LIVE);
      vc.setUi({ search: { key, criteria: c }, selected: null });
      await until(() => !search.view()?.busy, 'search action');
      return search.view()!;
    },
    open: async (planKey: string) => {
      const previous = vc.ui.selected;
      if (previous && previous !== planKey) recent = [...recent.filter((k) => k !== previous && k !== planKey), previous].slice(-3);
      search.select(planKey); vc.setUi({ selected: planKey });
      await until(() => !!search.selectedPlan() && !!vc.detailPlan(search.selectedPlan()!), 'complete detail of the opened hit');
    },
    poll: async () => { vc.retry(); await settle(); },
    hide: () => { document.visibilityState = 'hidden'; docListeners.visibilitychange(); },
    show: () => { document.visibilityState = 'visible'; docListeners.visibilitychange(); },
    navigate: () => { listeners.session({ id: 'session-before-ready' }); listeners.directory('/workspace/example'); },
    stop: () => listeners.pagehide(),
    account: (next: string) => { account = next; ready(); },
  };
}

async function withBackend(library: boolean, body: (b: Backend, svc: SearchProxy) => Promise<void>) {
  const b = await searchBackend(true);
  if (library) seedSearchLibrary(b.f);
  try { await body(b, searchProxy(b)); } finally { await b.stop(); }
}
const since = (svc: SearchProxy, mark: number) => svc.log.slice(mark).map((l) => l.path);

test('managed deferred load observation refreshes on existing list and search freshness cadence',async()=>{
  await withBackend(false,async(_b,svc)=>{
    let observation='not-observed',calls=0;
    const proxy={...svc,serviceRequest:async(q:GuestRequest)=>q.path==='/v1/setup'?
      (calls++,{status:200,body:JSON.stringify({configured:true,installed:false,verified:true,separateLifecycle:false,activation:'unknown',diagnostics:[],delivery:{kind:'managed',revision:1,configuration:'configured',migration:'none',mode:'unknown',observation,expectedVersion:'1.1.1'}})}):svc.serviceRequest(q)} as SearchProxy;
    const a=frame(proxy);try{
      await a.loaded();await until(()=>a.vc.setup?.state==='ready','initial managed setup');
      observation='matching';let before=calls;await a.poll();
      await until(()=>a.vc.setup?.state==='ready'&&a.vc.setup.value.delivery?.observation==='matching','deferred load visible');
      assert.equal(calls-before,1);
      await a.submit({q:'export csv'});observation='different';before=calls;await a.poll();
      await until(()=>a.vc.setup?.state==='ready'&&a.vc.setup.value.delivery?.observation==='different','freshness load visible');
      assert.equal(calls-before,1);
    }finally{a.stop();}
  });
});

test('health readiness adopts identity before replacement setup read and retires held old reply',async()=>{
  await withBackend(false,async(_b,svc)=>{
    let ready=false,calls=0;const held=deferred<void>();
    const reply=(configured:boolean)=>({status:200,body:JSON.stringify({configured,installed:false,verified:configured,separateLifecycle:false,activation:'unknown',diagnostics:[]})});
    const proxy={...svc,serviceRequest:async(q:GuestRequest)=>{
      if(q.path==='/health'&&!ready){const r=await svc.serviceRequest(q);return {...r,body:JSON.stringify({...JSON.parse(r.body),ready:false})};}
      if(q.path==='/v1/setup'){calls++;if(calls===1){await held.promise;return reply(false);}return reply(true);}
      return svc.serviceRequest(q);
    }} as SearchProxy;
    const a=frame(proxy);try{
      await until(()=>calls===1&&a.vc.health?.ready===false,'unconfigured held setup');
      ready=true;await a.poll();await a.loaded();held.resolve();
      await until(()=>a.vc.setup?.state==='ready'&&a.vc.setup.value.configured,'replacement setup after identity adoption');
      assert.equal(calls,2);assert.ok(a.vc.identity);
    }finally{held.resolve();a.stop();}
  });
});

test('visibility refresh before host ready does not construct a context or notify consumers', async () => {
  await withBackend(false, async (_b, svc) => {
    const c = frame(svc, 'page', true);
    try {
      c.hide(); c.show();
      await settle();
      assert.equal(svc.log.length, 0, 'visibility cannot read before host authority is ready');
      assert.equal(c.refreshes, 0);
      c.ready(); await c.loaded();
      assert.ok(c.vc.ctx);
    } finally { c.stop(); }
  });
});

test('session and directory events before ready cannot construct consumer context', async () => {
  await withBackend(false, async (_b, svc) => {
    for (const surface of ['page', 'panel', 'status'] as const) {
      const a = frame(svc, surface, true);
      try {
        const mark = svc.log.length;
        a.hide(); a.show(); a.navigate(); a.hide(); a.show();
        await settle();
        assert.equal(svc.log.length, mark);
        assert.equal(a.paints, 0);
        assert.equal(a.refreshes, 0);
        assert.equal(a.contexts, 0);
        a.ready(); await a.loaded();
        assert.equal(a.vc.ctx.locale, 'en');
        assert.equal(a.vc.session, null, 'ready snapshot supersedes pre-ready session events');
        assert.equal(a.vc.directory, null, 'ready snapshot supersedes pre-ready directory events');
        assert.ok(a.contexts > 0);
        assert.ok(a.refreshes > 0);
      } finally { a.stop(); }
    }
  });
});

test('while results are shown the poll revalidates them instead of the list; deletion beyond plan 500 converges', async () => {
  await withBackend(true, async (b, svc) => {
    const a = frame(svc);
    await a.loaded();
    let mark = svc.log.length;
    await a.poll();
    assert.ok(since(svc, mark).includes('/v1/plans'), 'ordinary browsing polls the list');
    let v = await a.submit({ q: 'Needle-at-1001' });
    for (let i = 0; i < 5 && v.more; i++) { a.search.more(); await until(() => !a.search.view()!.busy, 'more'); v = a.search.view()!; }
    assert.deepEqual(v.page.hits.map((h) => h.plan.id), [libraryId(1001)]);
    mark = svc.log.length;
    await a.poll();
    const paints = a.paints;
    await a.poll(); await a.poll();
    assert.equal(a.paints, paints, 'an unchanged freshness poll does not repaint');
    assert.deepEqual(since(svc, mark), ['/v1/search-state', '/v1/search-state', '/v1/search-state'], 'no list, search or detail work on unchanged polls');
    assert.equal(svc.log.at(-1)!.query!.keys, JSON.stringify([{ source: b.f.alpha.id, plan: libraryId(1001) }]), 'only displayed keys');
    // Another client deletes the hit past the ordinary 500-plan list prefix.
    await b.act('delete', libraryId(1001));
    await a.poll();
    v = a.search.view()!;
    assert.equal(v.page.hits.length, 0); assert.equal(v.removed, 1); assert.equal(v.stop, 'changed');
    assert.equal(a.vc.failure, null);
    // Nothing shown: the poll falls back to the ordinary list read.
    mark = svc.log.length;
    await a.poll();
    assert.ok(since(svc, mark).includes('/v1/plans'));
    a.stop();
  });
});

test('opened hit: detail from the existing loader, revision change re-read once, failed freshness is stale', async () => {
  await withBackend(false, async (b, svc) => {
    const a = frame(svc);
    await a.loaded();
    await a.submit({ q: 'export csv' });
    await a.open('source-alpha/P-export');
    const plan = a.vc.detailPlan(a.search.selectedPlan()!)!;
    assert.equal(plan.document.state !== undefined, true, 'painted metadata is complete detail, not the search summary');
    assert.equal(svc.count('/v1/plan'), 1, 'one detail read for the opened hit only');
    b.f.apply('P-export', { op: 'change', changes: [{ id: 'T-done', status: 'pending' }] });
    await a.poll();
    await until(() => a.vc.detailPlan(a.search.selectedPlan()!)?.revision === plan.revision + 1, 'current revision');
    assert.equal(svc.count('/v1/plan'), 2, 'one re-read for the observed revision change');
    assert.equal(a.search.view()!.changedKeys, 1, 'results found before the change are qualified');
    await a.poll(); await a.poll();
    assert.equal(svc.count('/v1/plan'), 2, 'no re-read per poll');
    // A failing freshness read is stale (banner), never an empty result.
    const failing = frame({ ...svc, serviceRequest: async (q: GuestRequest) => (q.path === '/v1/search-state' ? { status: 503, body: '{"error":"busy"}' } : svc.serviceRequest(q)) } as SearchProxy);
    await failing.loaded();
    await failing.submit({ q: 'export csv' });
    await failing.poll();
    assert.equal(failing.vc.failure?.kind, 'busy');
    assert.ok(failing.search.view()!.page.hits.length > 0, 'results stay, marked by the stale banner');
    failing.stop(); a.stop();
  });
});

test('search freshness updates the selected relation facts without an additional detail request', async () => {
  await withBackend(false, async (b, svc) => {
    b.f.seedPlan('relation-delivery', 'Relation deliverable', [{ id: 'ship', title: 'Ship', kind: 'task' }]);
    b.f.seedPlan('relation-api', 'Relation API', [{ id: 'verify', title: 'Verify', kind: 'task', status: 'working' }]);
    const a = frame(svc);
    try {
      await a.loaded(); await a.submit({ q: 'relation' }); await a.open('source-alpha/relation-api');
      const facts = () => {
        const selected = a.search.selectedPlan();
        const detail = selected && a.vc.detail(selected);
        return detail?.state === 'ready' ? detail.value.relations : undefined;
      };
      assert.deepEqual(facts()?.requiredBy, []);
      const requestCount = svc.count('/v1/plan');
      b.f.apply('relation-delivery', { op: 'relate', item: 'ship', action: 'set', relation: { kind: 'requires', plan: 'relation-api', item: 'verify', targetRev: 1 } });
      await a.poll();
      assert.equal(facts()?.requiredBy[0]?.unlocks,true,'incoming edge appears without a local revision');
      assert.equal(facts()?.revision,1);
      assert.equal(svc.count('/v1/plan'),requestCount);
      await a.open('source-alpha/relation-delivery');
      const before = svc.count('/v1/plan');
      b.f.apply('relation-api', { op: 'change', changes: [{ id: 'verify', status: 'done' }] });
      await a.poll();
      assert.equal(facts()?.requires[0]?.observed?.status,'done');
      assert.equal(facts()?.revision,2);
      assert.equal(svc.count('/v1/plan'),before,'remote change uses only the existing search-state request');
    } finally { a.stop(); }
  });
});

test('freshness polls keep the list poll\'s setup recheck: a pending reload notice is re-read each successful poll', async () => {
  await withBackend(false, async (b, svc) => {
    // Labelled seam: the setup reply reports a pending reload (companion not yet loaded by OpenCode).
    const setup = JSON.stringify({ configured: true, installed: true, verified: true, separateLifecycle: true, activation: 'reload-required', diagnostics: [] });
    const proxy = { ...svc, serviceRequest: async (q: GuestRequest) => (q.path === '/v1/setup' ? (svc.log.push({ path: q.path, query: null, at: svc.log.length }), { status: 200, body: setup }) : svc.serviceRequest(q)) } as SearchProxy;
    const a = frame(proxy);
    await a.loaded(); await settle();
    await a.submit({ q: 'export csv' });
    const mark = svc.log.length;
    await a.poll(); await a.poll();
    const paths = since(svc, mark);
    assert.deepEqual(paths.filter((p) => p !== '/v1/setup'), ['/v1/search-state', '/v1/search-state'], 'still no list read while results are shown');
    assert.equal(paths.filter((p) => p === '/v1/setup').length, 2, 'one setup recheck per successful freshness poll, as after a list read');
    a.stop();
  });
});

test('J1-B1/B4: a new selection retires the old detail read (no continuation, no queue); part caches keep only the selection and recent plans', async () => {
  await withBackend(false, async (b, svc) => {
    b.f.seedPlan('P-many', 'Many export rows', Array.from({ length: 60 }, (_, n) => ({ id: `M${n}`, title: `Row ${n}`, kind: 'task' as const, status: 'pending' as const })));
    for (const n of [1, 2, 3, 4, 5]) b.f.seedPlan(`P-r${n}`, `Recent export ${n}`, [{ id: 'R', title: 'Row', kind: 'task', status: 'pending' }]);
    const a = frame(svc);
    await a.loaded();
    await a.submit({ q: 'export' });
    const reads = (plan: string) => svc.log.filter((l) => l.path === '/v1/plan' && l.query?.plan === plan);
    // B1: hold P-many's first detail page, then open another result of the same run.
    const release = svc.hold('/v1/plan');
    a.search.select('source-alpha/P-many'); a.vc.setUi({ selected: 'source-alpha/P-many' });
    await until(() => reads('P-many').length === 1, 'first page requested');
    await a.open('source-alpha/P-r1');
    assert.ok(a.vc.detailPlan(a.search.selectedPlan()!), 'the next selection completed while the old read was held');
    release(); await settle();
    assert.equal(reads('P-many').length, 1, 'the retired read sent no continuation page after release');
    assert.ok(reads('P-many').every((l) => !l.query?.cursor));
    // B4: open more results; the oldest falls out of the retained set and its cache entry is evicted.
    for (const n of [2, 3, 4, 5]) await a.open(`source-alpha/P-r${n}`);
    const detailOf = (id: string) => a.vc.detail({ key: `source-alpha/${id}` } as Parameters<typeof a.vc.detail>[0]);
    assert.equal(detailOf('P-r1'), null, 'an older opened plan’s detail was evicted');
    assert.equal(detailOf('P-many'), null, 'the retired read never repopulated the cache');
    for (const id of ['P-r2', 'P-r3', 'P-r4', 'P-r5']) assert.equal(detailOf(id)?.state, 'ready', `${id} kept (selection + three recent)`);
    const before = reads('P-r4').length;
    await a.open('source-alpha/P-r4');
    assert.equal(reads('P-r4').length, before, 'a recent plan is reused without a read');
    await a.open('source-alpha/P-r1');
    assert.ok(reads('P-r1').length >= 2, 'an evicted plan is read again');
    a.stop();
  });
});

test('local cleanup, account change and store change retire the search; held windows cannot act afterwards', async () => {
  await withBackend(false, async (b, svc) => {
    b.finish('P-title');
    const a = frame(svc);
    await a.loaded();
    await a.submit({ q: 'export csv' });
    await a.open('source-alpha/P-title');
    // Local cleanup success retires the whole generation (Refresh search offered).
    const listed = a.vc.read;
    // Labelled seam: hold the post-cleanup list reply, so retirement is observed before the re-read lands.
    const relist = svc.hold('/v1/plans');
    a.vc.runCleanup('archive', a.vc.detailPlan(a.search.selectedPlan()!)!);
    await until(() => a.search.view()?.stop === 'retired', 'retired by cleanup');
    assert.match(a.search.view()!.status.text, /Refresh search/);
    assert.equal(a.search.view()!.countsCurrent, false);
    // Cleanup also retires the list: until its authoritative re-read lands there is no store read to
    // search under (the board shows loading and offers no search action).
    await until(() => a.vc.read === null, 'list retired by cleanup');
    relist();
    await until(() => !!a.vc.read && a.vc.read !== listed, 'list re-read painted after cleanup');
    // Held window of a retired run: released after a new run started; it adds nothing.
    const hold = svc.hold('/v1/search');
    a.search.submit('held', criteria({ q: 'Needle' }), { storeId: a.vc.read!.storeId, binding: a.vc.read!.binding }, EMPTY_LIVE);
    a.vc.setUi({ search: { key: 'held', criteria: criteria({ q: 'Needle' }) } });
    await until(() => svc.log.at(-1)?.query?.q === 'Needle', 'held window sent');
    a.account('account-other');
    await settle();
    assert.equal(a.vc.ui.search, null, 'account change resets the board');
    assert.equal(a.search.view(), null);
    const sent = svc.count('/v1/search');
    hold(); await settle();
    assert.equal(svc.count('/v1/search'), sent, 'no continuation from the retired account');
    // Store change: freshness reports a conflict, the list read adopts the new store and resets.
    await a.loaded();
    await a.submit({ q: 'export csv' });
    const other = await searchBackend(true);
    try {
      const swap = searchProxy(other);
      Object.assign(svc, { serviceRequest: swap.serviceRequest });
      await a.poll(); await settle();
      assert.equal(a.vc.read?.storeId, other.f.storeId);
      assert.equal(a.vc.ui.search, null, 'another store never shows this store\'s results');
    } finally { await other.stop(); }
    a.stop();
  });
});

test('hidden frames start neither freshness nor windows; disposal stops everything; rail and Work Status never search', async () => {
  await withBackend(true, async (b, svc) => {
    const a = frame(svc);
    await a.loaded();
    const hold = svc.hold('/v1/search');
    a.search.submit('h', criteria({ q: 'Needle-at-1001' }), { storeId: a.vc.read!.storeId, binding: a.vc.read!.binding }, EMPTY_LIVE);
    a.vc.setUi({ search: { key: 'h', criteria: criteria({ q: 'Needle-at-1001' }) } });
    await until(() => svc.log.at(-1)?.path === '/v1/search', 'window sent');
    const mark = svc.log.length;
    a.hide(); hold(); await settle();
    a.vc.retry(); await settle();
    assert.equal(a.search.view()!.stop, 'hidden');
    assert.deepEqual(since(svc, mark).filter((p) => p.startsWith('/v1/search')), [], 'hidden: no continuation');
    a.show(); await settle();
    a.search.more(); await until(() => !a.search.view()!.busy, 'continued');
    const total = svc.log.length;
    a.stop(); await settle();
    a.search.more(); a.vc.retry(); await settle();
    assert.equal(svc.log.length, total, 'disposed: no requests');
    for (const surface of ['panel', 'status'] as const) {
      const s = searchProxy(b);
      const f = frame(s, surface);
      await f.loaded();
      for (let i = 0; i < 3; i++) await f.poll();
      assert.equal(s.log.filter((l) => l.path.startsWith('/v1/search')).length, 0, `${surface}: zero search requests`);
      f.stop();
    }
  });
});

test('capture toggles during search refresh the board and open summaries without a plan revision change', async () => {
  await withBackend(false, async (b, svc) => {
    const a = frame(svc);
    try {
      await a.loaded(); await a.submit({ q: 'export csv' }); await a.open('source-alpha/P-export');
      const selected = () => a.vc.read!.plans.find((p) => p.key === 'source-alpha/P-export')!;
      const revision = selected().revision;
      for (const mode of ['progress', 'handoff'] as const) {
        a.vc.summary(selected())!.open(mode); await settle();
        assert.ok(a.vc.summary(selected())!.preview!.text);
        for (const enabled of [false, true]) {
          const mark = svc.log.length;
          b.f.store.setEnabled(enabled);
          await a.poll();
          assert.equal(a.vc.read!.captureEnabled, enabled, 'successful search poll observes capture state');
          assert.equal(a.vc.read!.diagnostics.includes('capture-disabled'), !enabled);
          await until(() => !!a.vc.summary(selected())?.preview?.text && a.vc.summary(selected())!.preview!.text!.includes('Progress capture is disabled.') === !enabled, 'summary capture warning updated');
          assert.equal(selected().revision, revision);
          assert.equal(a.vc.summary(selected())!.preview!.mode, mode);
          assert.deepEqual(since(svc, mark), ['/v1/search-state', '/v1/plan'], 'one freshness and one detail refresh, no list or extra poll');
          const unchanged = svc.log.length, paints = a.paints;
          await a.poll(); await a.poll();
          assert.deepEqual(since(svc, unchanged), ['/v1/search-state', '/v1/search-state']);
          assert.equal(a.paints, paints, 'unchanged capture state does not repaint');
        }
      }
    } finally { a.stop(); }
  });
});

test('failed capture metadata keeps the last known state and freshness until a valid retry', async () => {
  await withBackend(false, async (b, svc) => {
    let bad: 'missing' | 'malformed' | 'http' | null = null;
    const a = frame({ ...svc, serviceRequest: async (q: GuestRequest) => {
      const reply = await svc.serviceRequest(q);
      if (q.path !== '/v1/search-state' || !bad) return reply;
      if (bad === 'http') return { status: 503, body: '{"error":"busy"}' };
      const body = JSON.parse(reply.body);
      if (bad === 'missing') delete body.captureEnabled; else body.captureEnabled = 'false';
      return { ...reply, body: JSON.stringify(body) };
    } } as SearchProxy);
    try {
      await a.loaded(); await a.submit({ q: 'export csv' });
      const freshAt = a.vc.lastGoodAt;
      b.f.store.setEnabled(false);
      for (bad of ['missing', 'malformed', 'http'] as const) {
        await a.poll();
        assert.ok(a.vc.failure, 'failed metadata remains visibly stale');
        assert.equal(a.vc.read!.captureEnabled, true, 'no guessed capture state');
        assert.equal(a.vc.lastGoodAt, freshAt);
        assert.ok(a.search.view()!.page.hits.length);
      }
      bad = null; await a.poll();
      assert.equal(a.vc.failure, null); assert.equal(a.vc.read!.captureEnabled, false);
    } finally { a.stop(); }
  });
});

test('retired freshness cannot apply capture metadata, clear failure or advance freshness', async () => {
  for (const retire of ['hidden', 'replaced', 'cleared', 'disposed'] as const) {
    await withBackend(false, async (b, svc) => {
      let fail = false, captured = false;
      const held = deferred<void>();
      const a = frame({ ...svc, serviceRequest: async (q: GuestRequest) => {
        if (q.path === '/v1/search-state' && fail) return { status: 503, body: '{"error":"busy"}' };
        const reply = await svc.serviceRequest(q);
        if (q.path === '/v1/search-state' && !captured) {
          captured = true; await held.promise;
        }
        return reply;
      } } as SearchProxy);
      try {
        await a.loaded(); await a.submit({ q: 'export csv' });
        fail = true; await a.poll(); fail = false;
        const freshAt = a.vc.lastGoodAt;
        b.f.store.setEnabled(false); a.vc.retry();
        await until(() => captured, 'capture-disabled reply held after service read');
        if (retire === 'hidden') a.hide();
        if (retire === 'replaced') await a.submit({ q: 'Export CSV delivery' });
        if (retire === 'cleared') { a.vc.setUi({ search: null, selected: null }); await settle(); }
        if (retire === 'disposed') a.stop();
        held.resolve(); await settle();
        assert.equal(a.vc.read!.captureEnabled, true, retire);
        assert.equal(a.vc.failure?.kind, 'busy', `${retire}: retired success never clears failure`);
        assert.equal(a.vc.lastGoodAt, freshAt, `${retire}: no freshness claim`);
      } finally { held.resolve(); a.stop(); }
    });
  }
});

test('a detail reply captured before a toggle cannot restore an obsolete summary warning', async () => {
  await withBackend(false, async (b, svc) => {
    let captured = false;
    const held = deferred<void>();
    const a = frame({ ...svc, serviceRequest: async (q: GuestRequest) => {
      const reply = await svc.serviceRequest(q);
      if (q.path === '/v1/plan' && !captured) {
        captured = true; await held.promise;
      }
      return reply;
    } } as SearchProxy);
    try {
      await a.loaded(); await a.submit({ q: 'export csv' });
      a.search.select('source-alpha/P-export'); a.vc.setUi({ selected: 'source-alpha/P-export' });
      await until(() => captured, 'enabled detail held');
      const selected = () => a.vc.read!.plans.find((p) => p.key === 'source-alpha/P-export')!;
      a.vc.summary(selected())!.open('handoff'); await settle();
      b.f.store.setEnabled(false); await a.poll();
      assert.equal(a.vc.summary(selected())!.preview!.text, null, 'old preview is withheld during refresh');
      held.resolve();
      await until(() => !!a.vc.summary(selected())?.preview?.text, 'fresh detail and preview');
      assert.match(a.vc.summary(selected())!.preview!.text!, /Progress capture is disabled/);
      assert.equal(svc.count('/v1/plan'), 2, 'one replacement read after rejecting the old capture state');
    } finally { held.resolve(); a.stop(); }
  });
});

test('an open completed preview and its copy callbacks wait for the post-toggle detail', async () => {
  await withBackend(false, async (b, svc) => {
    const a = frame(svc);
    try {
      await a.loaded(); await a.submit({ q: 'export csv' }); await a.open('source-alpha/P-export');
      const selected = () => a.vc.read!.plans.find((p) => p.key === 'source-alpha/P-export')!;
      a.vc.summary(selected())!.open('handoff'); await settle();
      for (const enabled of [false, true]) {
        const old = a.vc.summary(selected())!;
        assert.ok(old.preview!.text);
        const release = svc.hold('/v1/plan');
        try {
          b.f.store.setEnabled(enabled); await a.poll();
          const pending = a.vc.summary(selected())!;
          assert.equal(pending.preview!.text, null, 'completed old detail cannot repopulate the preview under its new binding');
          old.copy(); pending.copy(); await settle();
          assert.equal(a.copies.length, 0, 'neither obsolete nor pending callbacks can copy');
        } finally { release(); }
        await until(() => !!a.vc.summary(selected())?.preview?.text, 'replacement preview');
        assert.equal(a.vc.summary(selected())!.preview!.text!.includes('Progress capture is disabled.'), !enabled);
      }
      a.vc.summary(selected())!.copy(); await settle();
      assert.equal(a.copies.length, 1, 'fresh preview remains explicitly copyable');
    } finally { a.stop(); }
  });
});

test('remembered scopes cannot restore obsolete capture state or pretend their lists were refreshed', async () => {
  await withBackend(false, async (b, svc) => {
    let failList = false;
    const busyAttempts: (string | undefined)[] = [];
    const a = frame({ ...svc, serviceRequest: async (q: GuestRequest) => {
      if (q.path !== '/v1/plans' || !failList) return svc.serviceRequest(q);
      busyAttempts.push(q.query?.archived);
      return { status: 503, body: '{"error":"busy"}' };
    } } as SearchProxy);
    try {
      await a.loaded();
      a.vc.setUi({ archived: true }); await settle(); await a.loaded();
      a.vc.setUi({ archived: false }); await settle(); await a.loaded();
      const listBeforeToggle = Date.now(), diagnostics = [...a.vc.read!.diagnostics];
      await settle();
      await a.submit({ q: 'export csv' }); b.f.store.setEnabled(false); await a.poll();
      assert.deepEqual([...a.vc.read!.diagnostics], [...diagnostics, 'capture-disabled']);
      failList = true;
      a.vc.setUi({ archived: true, search: null, selected: null }); await settle();
      assert.equal(a.vc.read, null, 'the other scope with obsolete capture state was evicted');
      await until(() => a.vc.failure?.kind === 'busy', 'archive read exhausted its one busy retry');
      assert.deepEqual(busyAttempts, ['only', 'only']);
      a.vc.setUi({ archived: false }); await settle();
      await until(() => a.vc.failure?.kind === 'busy', 'current scope read exhausted its one busy retry');
      assert.deepEqual(busyAttempts, ['only', 'only', 'exclude', 'exclude']);
      assert.equal(a.vc.failure?.kind, 'busy');
      assert.equal(a.vc.read!.captureEnabled, false, 'the remembered current scope keeps accepted capture state');
      assert.ok(a.vc.lastGoodAt! <= listBeforeToggle, 'capture metadata did not refresh the cached list age');
      assert.deepEqual([...a.vc.read!.diagnostics], [...diagnostics, 'capture-disabled']);
    } finally { a.stop(); }
  });
});

// Result pages, freshness replies and the selection: the production SearchController over the real service.
type Departures = ReadonlyMap<string, number | null>;
/** The plans numbered in `matching` carry the search word in their title; `total` plans are seeded. */
function seedWord(b: Backend, matching: Iterable<number>, total: number) {
  const hits = new Set(matching);
  for (let n = 0; n < total; n++) b.f.seedPlan(libraryId(n), hits.has(n) ? `Zq plan ${n}` : 'Ordinary report', [{ id: 'T', title: 'Ordinary task', kind: 'task', status: 'pending' }]);
}
function resultPages(svc: SearchProxy, b: Backend, onGone?: (departures: Departures) => void) {
  const gone: Departures[] = [];
  let changes = 0;
  const c = new SearchController({
    service: (current) => ({ serviceRequest: (q) => (current() ? svc.serviceRequest(q) : Promise.reject(new Error('Retired read'))) }),
    changed: () => { changes++; }, visible: () => true,
    gone: (departures: Departures) => { gone.push(new Map(departures)); onGone?.(departures); },
  } as ConstructorParameters<typeof SearchController>[0]);
  const identity = { storeId: b.f.storeId, binding: { sourceId: b.f.alpha.id, verified: true } };
  const idle = () => until(() => !!c.view() && !c.view()!.busy, 'search action finished');
  let n = 0;
  return {
    c, gone, plain: { serviceRequest: svc.serviceRequest }, get changes() { return changes; },
    async run(q: string, patch?: Partial<SearchCriteria>) { c.submit(`pages-${++n}`, criteria({ q, ...patch }), identity, EMPTY_LIVE); await idle(); return c.view()!; },
    async more() { c.more(); await idle(); return c.view()!; },
    /** A reused page is shown again: nothing has checked it since. */
    revisit() { c.showPage(-1); c.showPage(1); return c.view()!; },
  };
}
const planKeysOf = (c: SearchController) => [...new Map(c.view()!.page.hits.map(h => [h.plan.key, h.plan])).values()];

test('quiet search excludes hits and counts at one cutoff; preference changes wait for explicit refresh', async () => {
  await withBackend(false, async (b, svc) => {
    seedWord(b, [0, 759], 760);
    b.finish(libraryId(759));
    const p = resultPages(svc, b);
    const now = Date.parse(b.f.store.get(b.f.alpha.id, libraryId(0))!.reportedAt) + 7 * 86_400_000;
    let v = await p.run('Zq', { quiet: { hide: true, now } });
    assert.deepEqual(v.page.hits, []);
    assert.equal(v.counts.matchedPlans, 0);
    assert.equal(v.quietExcluded, true);
    assert.equal(v.exhausted, false, 'hiding matches does not lift the scan budget');
    v = await p.more();
    assert.deepEqual(v.page.hits.map(h => h.plan.id), [libraryId(759)]);
    assert.equal(v.counts.matchedPlans, 1, 'closed work still counts');
    const reads = svc.count('/v1/search');
    p.c.quietChanged(false);
    assert.equal(p.c.view()?.stop, 'retired');
    assert.deepEqual(p.c.view()?.page.hits, []);
    assert.equal(svc.count('/v1/search'), reads, 'changing a preference does not run a search');
    v = await p.run('Zq', { quiet: { hide: false, now } });
    assert.deepEqual(v.page.hits.map(h => h.plan.id), [libraryId(0)]);
    assert.equal(v.counts.matchedPlans, 1);
    assert.ok(svc.log.every(row => row.path !== '/v1/search' || !('quiet' in (row.query ?? {}))));
  });
});

test('a freshness reply for one page is never credited to the page that took its place', async () => {
  await withBackend(false, async (b, svc) => {
    seedWord(b, Array.from({ length: 120 }, (_, n) => n), 120);
    const p = resultPages(svc, b);
    await p.run('Zq'); let v = await p.more();
    assert.equal(v.page.number, 2); v = p.revisit();
    assert.equal(v.page.checked, false);
    const release = svc.hold('/v1/search-state');
    const reading = p.c.revalidate(p.plain);
    await until(() => svc.count('/v1/search-state') === 1, 'the reply for page 2 is held');
    v = await p.more();
    assert.equal(v.page.number, 3, 'Load more dropped page 1 and page 3 took its position');
    release(); await reading; await settle();
    assert.equal(p.c.view()!.page.checked, false, 'the reply was asked about page 2, not page 3');
    await p.c.revalidate(p.plain);
    assert.equal(p.c.view()!.page.checked, true, 'a reply that covered its own plans checks it');
  });
});

test('a reply certifies a page only when it covered every plan the page shows; hits read after a page was checked leave it checked', async () => {
  await withBackend(false, async (b, svc) => {
    // Page 1 is full; page 2 gets one hit, and the next match lies beyond what one action can reach (640 plan slots).
    seedWord(b, [...Array.from({ length: 50 }, (_, n) => n), 100, 750], 760);
    {
      const p = resultPages(svc, b);
      await p.run('Zq'); let v = await p.more();
      assert.deepEqual(v.page.hits.map(h => h.plan.id), [libraryId(100)], 'the page is part filled and the search paused');
      p.revisit();
      const base = svc.count('/v1/search-state');
      const release = svc.hold('/v1/search-state');
      const reading = p.c.revalidate(p.plain);
      await until(() => svc.count('/v1/search-state') === base + 1, 'the reply for the shown plans is held');
      v = await p.more();
      assert.deepEqual(v.page.hits.map(h => h.plan.id), [libraryId(100), libraryId(750)], 'the running search appended a plan the reply cannot have covered');
      release(); await reading;
      assert.equal(p.c.view()!.page.checked, false, 'the reply did not cover the appended plan');
      await p.c.revalidate(p.plain);
      assert.equal(p.c.view()!.page.checked, true, 'the next reply covers both');
    }
    {
      const p = resultPages(svc, b);
      let v = await p.run('Zq');
      assert.equal(v.page.checked, true, 'a new search starts checked, filled only by reads of that search');
      v = await p.more(); p.revisit();
      await p.c.revalidate(p.plain);
      assert.equal(p.c.view()!.page.checked, true);
      v = await p.more();
      assert.deepEqual(v.page.hits.map(h => h.plan.id), [libraryId(100), libraryId(750)]);
      assert.equal(v.page.checked, true, 'read from the service just now');
    }
  });
});

test('a page opened by Load more starts unchecked and stays so until a reply covers it, also after a failed read', async () => {
  await withBackend(false, async (b, svc) => {
    seedWord(b, Array.from({ length: 80 }, (_, n) => n), 120);
    const p = resultPages(svc, b);
    let v = await p.run('Zq');
    assert.equal(v.page.checked, true);
    v = await p.more();
    assert.equal(v.page.number, 2);
    assert.equal(v.page.checked, false, 'a new page is not covered by the replies for the page before it');
    const failing = { serviceRequest: async () => ({ status: 503, body: '{"error":"busy"}' }) };
    assert.equal((await p.c.revalidate(failing)).state, 'failed');
    assert.equal(p.c.view()!.page.checked, false, 'a failed read leaves it unchecked');
    await p.c.revalidate(p.plain);
    assert.equal(p.c.view()!.page.checked, true);
  });
});
test('a Load more page that ends with no hit has nothing to check: no note and no freshness read', async () => {
  await withBackend(false, async (b, svc) => {
    seedWord(b, Array.from({ length: 50 }, (_, n) => n), 120);
    const p = resultPages(svc, b);
    await p.run('Zq');
    const reads = svc.count('/v1/search-state');
    const v = await p.more();
    assert.equal(v.page.hits.length, 0);
    assert.equal(v.exhausted, true);
    assert.equal(v.page.checked, true, 'an empty page reports no need to check');
    assert.deepEqual(p.c.freshKeys(), []);
    assert.deepEqual(await p.c.revalidate(p.plain), { state: 'retired' });
    assert.equal(svc.count('/v1/search-state'), reads, 'no read was sent for it');
  });
});

test('a cleanup in this frame retires a freshness reply held across it; one made in another frame does not', async () => {
  await withBackend(false, async (b, svc) => {
    seedWord(b, Array.from({ length: 80 }, (_, n) => n), 120);
    const p = resultPages(svc, b);
    await p.run('Zq'); await p.more(); p.revisit();
    const release = svc.hold('/v1/search-state');
    const reading = p.c.revalidate(p.plain);
    await until(() => svc.count('/v1/search-state') === 1, 'the reply is held');
    p.c.retire();
    release();
    assert.deepEqual(await reading, { state: 'retired' });
    assert.equal(p.c.view()!.page.checked, false, 'a reply from before the cleanup marks nothing checked');
    // The selection keeps a plan the cleanup took out: the unchecked page is no evidence that it returned.
    const plans = planKeysOf(p.c);
    const selection = new cleanup.PlanSelection();
    selection.reconcile('scope', plans, true, false); selection.selectAll();
    selection.forget(new Map<string, number | null>([[plans[0].key, 1]]));
    selection.reconcile('scope', plans, true, p.c.view()!.page.checked);
    assert.equal(selection.has(plans[0].key), false, 'the departure is not cleared by the retired reply');
  });
});
test('a plan archived from another frame still leaves the results and the selection through a reply held meanwhile', async () => {
  await withBackend(false, async (b, svc) => {
    seedWord(b, Array.from({ length: 5 }, (_, n) => n), 10);
    const p = resultPages(svc, b);
    await p.run('Zq');
    // The service answers when the read arrives; the reply is held on its way back to the frame.
    await b.act('archive', libraryId(2));
    const release = svc.hold('/v1/search-state');
    const reading = p.c.revalidate(p.plain);
    await until(() => svc.count('/v1/search-state') === 1, 'the reply is held');
    release(); await reading;
    assert.deepEqual(p.c.view()!.page.hits.map(h => h.plan.id), [0, 1, 3, 4].map(libraryId));
    assert.equal(p.c.view()!.removed, 1);
  });
});

test('a plan a freshness reply shows gone leaves the selection whichever page is shown, with the generation that showed it gone', async () => {
  await withBackend(false, async (b, svc) => {
    // One plan with 60 matching tasks: its hits span two result pages.
    const tasks = Array.from({ length: 60 }, (_, n) => ({ id: `T${n}`, title: `Zq task ${n}`, kind: 'task' as const, status: 'pending' as const }));
    b.f.seedPlan('P-span', 'Spanning plan', tasks);
    // Finished in two writes (a request changes at most 50 tasks), so cleanup can act on it.
    for (let n = 0; n < tasks.length; n += 50) b.f.apply('P-span', { op: 'change', changes: tasks.slice(n, n + 50).map(t => ({ id: t.id, status: 'done' })) });
    b.f.apply('P-span', { op: 'finish', outcome: 'finished' });
    const p = resultPages(svc, b);
    await p.run('Zq'); await p.more();
    assert.equal(p.c.view()!.page.number, 2);
    const span = planKeysOf(p.c)[0];
    const selection = new cleanup.PlanSelection();
    selection.reconcile('scope', [span as never], true); selection.mode = true; selection.toggle(span as never);
    assert.equal(selection.count, 1);
    // Another frame archives the plan; the reply for page 2 shows it, and arrives after the person went back to page 1.
    await b.act('archive', 'P-span');
    const release = svc.hold('/v1/search-state');
    const reading = p.c.revalidate(p.plain);
    await until(() => svc.count('/v1/search-state') === 1, 'the reply for page 2 is held');
    p.c.showPage(-1);
    assert.equal(p.c.view()!.page.number, 1);
    const generation = b.f.store.detail(b.f.alpha.id, 'P-span').plan.cleanup?.revision;
    assert.ok(generation && generation > 0);
    release(); await reading;
    assert.deepEqual(p.gone.map(g => [...g]), [[[span.key, generation]]], 'the host is told, with the generation of the row that showed the plan archived');
    for (const g of p.gone) selection.forget(g);
    assert.equal(selection.count, 0, 'the selected count dropped though page 1 was the page shown');
  });
});
test('a plan a reply shows deleted leaves the selection with no generation to compare', async () => {
  await withBackend(false, async (b, svc) => {
    seedWord(b, [0, 1], 4);
    const p = resultPages(svc, b);
    await p.run('Zq');
    const gone = planKeysOf(p.c)[0];
    await b.act('delete', libraryId(0));
    await p.c.revalidate(p.plain);
    assert.deepEqual(p.gone.map(g => [...g]), [[[gone.key, null]]]);
  });
});
test('a plan archived elsewhere and restored elsewhere is counted again by the next action', async () => {
  await withBackend(false, async (b, svc) => {
    seedWord(b, [0, 1], 4);
    const p = resultPages(svc, b);
    await p.run('Zq');
    const plans = planKeysOf(p.c);
    const selection = new cleanup.PlanSelection();
    selection.reconcile('scope', plans as never, true); selection.selectAll();
    await b.act('archive', libraryId(0));
    await p.c.revalidate(p.plain);
    const generation = b.f.store.detail(b.f.alpha.id, libraryId(0)).plan.cleanup!.revision;
    for (const g of p.gone) selection.forget(g);
    assert.equal(selection.has(plans[0].key), false, 'the selection forgot it');
    const view = (revision: number) => ({ ...plans[0], cleanup: { state: 'visible' as const, revision } }) as never;
    assert.equal(selection.snapshot().includes(view(generation)), false, 'still at the generation that showed it gone');
    await b.act('restore', libraryId(0));
    const restored = b.f.store.detail(b.f.alpha.id, libraryId(0)).plan.cleanup!.revision;
    assert.ok(restored > generation);
    assert.equal(selection.snapshot().includes(view(restored)), true, 'restored elsewhere: counted again at its current generation');
  });
});

test('a selection that throws while following gone plans cannot leave the search half updated or break the poll', async () => {
  await withBackend(false, async (b, svc) => {
    seedWord(b, Array.from({ length: 5 }, (_, n) => n), 10);
    const p = resultPages(svc, b, () => { throw new Error('selection bug'); });
    await p.run('Zq');
    await b.act('archive', libraryId(2));
    const reported: unknown[][] = [];
    const original = console.error;
    console.error = (...args: unknown[]) => { reported.push(args); };
    const changes = p.changes;
    let result: Awaited<ReturnType<typeof p.c.revalidate>>;
    try { result = await p.c.revalidate(p.plain); } finally { console.error = original; }
    assert.equal(result.state, 'fresh', 'the poll still completes');
    const v = p.c.view()!;
    assert.deepEqual(v.page.hits.map(h => h.plan.id), [0, 1, 3, 4].map(libraryId));
    assert.equal(v.removed, 1);
    assert.equal(v.stop, 'changed', 'the traversal is retired as for any plan shown gone');
    assert.equal(v.countsCurrent, false);
    assert.equal(v.status.message?.kind, 'removed');
    assert.ok(p.changes > changes, 'the frame is told to repaint');
    assert.equal(reported.length, 1, 'the failure is reported, not swallowed silently');
  });
});
