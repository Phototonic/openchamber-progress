// Background refresh behaviour of the actual frame controller (ui/shared/app.ts): which polls repaint, what a
// held paint waits for and what stays cached. DOM, layout and real input belong to the rendered drivers.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import type { GuestRequest, GuestRequestResult } from '@openchamber/sdk';
import { appCountsModules } from './app-counts-stub.ts';
import type { ViewContext, ViewSpec } from '../../ui/shared/app.ts';
import * as source from '../../ui/shared/source.ts';
import * as cleanup from '../../ui/shared/cleanup.ts';
import * as refresh from '../../ui/shared/refresh.ts';
import * as path from '../../ui/shared/path.ts';
import * as overlay from '../../ui/shared/overlay.ts';
import * as language from '../../ui/shared/language.ts';
import * as sessionContext from '../../ui/shared/session-context.ts';
import { EMPTY_LIVE, type LiveSnapshot } from '../../ui/shared/live.ts';
import type { PlanView } from '../../ui/shared/model.ts';
import { HEALTH, SRC, docRef, envelope, planPage, plansPage, setupRead, summary } from './fixtures.ts';

const ITEMS = [{ id: 'task-a', title: 'Draft', kind: 'task' as const, status: 'pending' as const }];
const reply = (body: unknown, status = 200): GuestRequestResult => ({ status, body: JSON.stringify(body) });
function deferred<T>() { let resolve!: (v: T) => void; const promise = new Promise<T>(yes => { resolve = yes; }); return { promise, resolve }; }
async function settle() { for (let i = 0; i < 10; i++) await new Promise<void>(r => setImmediate(r)); }
type Ui = { selected: string };
type Fixture = { id: string; revision: number; captureId: number; synchronized: boolean };

function controller(ids = ['plan-a', 'plan-b']) {
  const listeners: Record<string, ((v?: any) => void)[]> = {};
  const on = (name: string) => (fn: any) => { (listeners[name] ??= []).push(fn); };
  const fire = (name: string, v?: any) => { for (const fn of listeners[name] ?? []) fn(v); };
  const requests: GuestRequest[] = [];
  const timers = new Map<number, { fn: () => void; ms: number }>();
  let timerId = 0, clock = 1000, picker = false, selected = false, frames: (() => void)[] = [];
  const el = (): any => ({ dataset: {}, children: [], append() {}, replaceChildren() {}, setAttribute() {}, querySelector: () => null, querySelectorAll: () => [], contains: () => false, getAnimations: () => [] });
  const mount = { ...el(), querySelectorAll: (s: string) => picker && s.startsWith('[aria-haspopup]') ? [{ closest: () => null }] : [] };
  const document = { documentElement: el(), head: el(), body: el(), visibilityState: 'visible', activeElement: null, scrollingElement: { scrollTop: 0 },
    getElementById: (id: string) => id === 'root' ? mount : {}, addEventListener: (name: string, fn: any) => on(`document:${name}`)(fn),
    getSelection: () => ({ isCollapsed: !selected, rangeCount: selected ? 1 : 0, getRangeAt: () => ({ intersectsNode: (n: unknown) => n === mount }) }) };
  const plans: Fixture[] = ids.map(id => ({ id, revision: 1, captureId: 7, synchronized: false }));
  const wire = (p: Fixture) => summary(p.id, ITEMS, { revision: p.revision, document: docRef({ captureId: p.captureId, checklistSynchronized: p.synchronized }) });
  const normal = (q: GuestRequest): GuestRequestResult => {
    const plan = plans.find(p => p.id === q.query?.plan);
    if (q.path === '/health') return reply(HEALTH);
    if (q.path === '/v1/setup') return reply(setupRead());
    if (q.path === '/v1/plans') return reply(plansPage(plans.map(wire)));
    if (q.path === '/v1/plan' && plan) return reply(planPage(wire(plan), ITEMS, [], undefined, []));
    if (q.path === '/v1/document' && plan) return reply({ ...envelope(), document: wire(plan).document, text: `Capture ${plan.captureId}`, nextCursor: null });
    return reply({ error: 'not-found' }, 404);
  };
  let route: (q: GuestRequest) => GuestRequestResult | Promise<GuestRequestResult> = normal;
  const host = {
    serviceRequest: async (q: GuestRequest) => { requests.push(q); return route(q); },
    storage: { get: async () => undefined, set: async () => {}, delete: async () => {} },
    onItem() {}, onConnection() {}, onReady: on('ready'), onSession: on('session'), onDirectory: on('directory'),
  };
  let snapshot: LiveSnapshot = EMPTY_LIVE, liveChanged = () => {};
  const exports: any = {};
  runInNewContext(ts.transpileModule(readFileSync(new URL('../../ui/shared/app.ts', import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, {
    AbortController, exports, document, navigator: {}, window: { addEventListener: (name: string, fn: any) => on(name)(fn) }, queueMicrotask, console,
    performance: { now: () => clock }, requestAnimationFrame: (fn: () => void) => frames.push(fn), getComputedStyle: (n: any) => ({ userSelect: n.userSelect ?? 'auto' }),
    setTimeout: (fn: () => void, ms: number) => { timers.set(++timerId, { fn, ms }); return timerId; }, clearTimeout: (id: number) => { timers.delete(id); },
    require: (name: string) => {
      if (name in appCountsModules) return appCountsModules[name];
      if (name === '@openchamber/sdk') return { connectHost: () => host };
      if (name === '@openchamber/sdk/ui') return { applyHostReady() {} };
      if (name === './phone-layout.ts') return { applyDeviceHooks() {} };
      if (name === './source.ts') return source;
      if (name === './setup.ts') return { retireSetupSteps() {} };
      if (name === './cleanup.ts') return cleanup;
      if (name === './refresh.ts') return refresh;
      if (name === './path.ts') return path;
      if (name === './overlay.ts') return overlay;
      if (name === './language.ts') return language;
      if (name === './session-context.ts') return sessionContext;
      if (name === './components.ts') return { el, refreshLabels() {}, retireReadingUi() {}, beginInfoPaint() {}, commitInfoPaint() {} };
      if (name === './live.ts') return { LiveWorkspace: class { constructor(_h: unknown, _m: number, changed: () => void) { liveChanged = changed; } get snapshot() { return snapshot; } sessionSubscriptionCount = 0; start() {} restart() {} want() {} dispose() {} } };
      return {};
    },
  });
  let vc!: ViewContext<Ui>, paints = 0, live = 0;
  const spec: ViewSpec<Ui> = {
    surface: 'panel', maxSessionSubscriptions: 2, initialUi: () => ({ selected: ids[0] }),
    scope: ({ session }) => session ? { session: session.id } : null, wantProjects: () => [],
    wantDetails: c => c.read?.plans.filter(p => p.id === c.ui.selected) ?? [],
    paint: (_root, c) => { vc = c; paints++; },
  };
  exports.startView(spec);
  const plan = (id: string): PlanView => vc.read!.plans.find(p => p.id === id)!;
  return {
    requests, plans, normal, plan, fire, get vc() { return vc; }, get paints() { return paints; },
    ready: async () => { fire('ready', { session: { id: 'A' }, directory: null, connection: { account: 'example' }, locale: 'en', surface: 'panel' }); await settle(); },
    session: async (id: string) => { fire('session', { id }); await settle(); },
    /** One ordinary list refresh (the visible poll's job). */
    poll: async () => { vc.retry(); await settle(); },
    select: async (id: string) => { vc.setUi({ selected: id }); await settle(); },
    route: (fn: typeof route) => { route = fn; },
    /** Any live workspace event that changes what the frame could show. */
    live: async () => { snapshot = { ...snapshot, projects: [{ id: `project-${++live}` } as LiveSnapshot['projects'][number]] }; liveChanged(); await settle(); },
    timers: (ms?: number) => [...timers.values()].filter(t => ms === undefined || t.ms === ms).length,
    advance: async (ms: number) => { clock += ms; for (const [id, t] of [...timers]) if (t.ms <= ms) { timers.delete(id); t.fn(); } await settle(); },
    frame: async () => { const due = frames; frames = []; for (const fn of due) fn(); await settle(); },
    picker: (open: boolean) => { picker = open; },
    highlight: async (on: boolean) => { selected = on; fire('document:selectionchange'); await settle(); },
    visibility: async (state: string) => { document.visibilityState = state; fire('document:visibilitychange'); await settle(); },
    sent: (route: string, id?: string) => requests.filter(q => q.path === route && (!id || q.query?.plan === id)).length,
    stop: () => fire('pagehide'),
  };
}
/** Paints per unchanged poll. */
async function idlePaints(c: ReturnType<typeof controller>, polls = 3) {
  const out: number[] = [];
  for (let i = 0; i < polls; i++) { const before = c.paints; await c.poll(); out.push(c.paints - before); }
  return out;
}

test('a plan that failed and was left behind stops repainting the frame; the shown plan still retries', async () => {
  const c = controller();
  try {
    c.route(q => q.path === '/v1/plan' && q.query?.plan === 'plan-a' ? reply({ error: 'storage' }, 503) : c.normal(q));
    await c.ready();
    assert.equal(c.vc.detail(c.plan('plan-a'))?.state, 'error');
    let reads = c.sent('/v1/plan', 'plan-a');
    await c.poll();
    assert.equal(c.sent('/v1/plan', 'plan-a'), reads + 1, 'the shown failure is retried once per refresh');
    await c.select('plan-b');
    assert.equal(c.vc.detail(c.plan('plan-b'))?.state, 'ready');
    reads = c.sent('/v1/plan', 'plan-a');
    assert.deepEqual(await idlePaints(c), [0, 0, 0]);
    assert.equal(c.sent('/v1/plan', 'plan-a'), reads);
    c.route(c.normal); await c.select('plan-a');
    assert.equal(c.vc.detail(c.plan('plan-a'))?.state, 'ready', 'returning reads the plan again');
  } finally { c.stop(); }
});

test('details of left plans are bounded; the shown plan and a read in flight stay', async () => {
  const ids = Array.from({ length: 12 }, (_, n) => `plan-${n}`), c = controller(ids);
  try {
    const held = deferred<GuestRequestResult>();
    await c.ready();
    c.route(q => q.path === '/v1/plan' && q.query?.plan === 'plan-1' ? held.promise : c.normal(q));
    for (const id of ids.slice(1)) await c.select(id); // plan-1 stays in flight and queues the rest
    assert.equal(c.vc.detail(c.plan('plan-1'))?.state, 'loading');
    held.resolve(c.normal({ method: 'GET', path: '/v1/plan', query: { plan: 'plan-1' } })); await settle();
    assert.equal(c.vc.detail(c.plan('plan-11'))?.state, 'ready');
    assert.equal(ids.filter(id => c.vc.detail(c.plan(id))).length, 8);
    assert.equal(c.vc.detail(c.plan('plan-0')), null, 'the longest-left plan is dropped');
    const reads = c.sent('/v1/plan');
    await c.select('plan-10');
    assert.equal(c.sent('/v1/plan'), reads, 'a recently left plan is not read again');
    await c.select('plan-0');
    assert.equal(c.sent('/v1/plan'), reads + 1);
  } finally { c.stop(); }
});

test('an open picker re-checks on one timer however many changes arrive, and none after disposal', async () => {
  const c = controller();
  try {
    await c.ready();
    c.picker(true);
    const paints = c.paints;
    for (let i = 0; i < 5; i++) await c.live();
    assert.equal(c.timers(300), 1);
    await c.advance(300);
    assert.equal(c.timers(300), 1);
    assert.equal(c.paints, paints);
    c.picker(false); await c.advance(300);
    assert.equal(c.paints, paints + 1);
    assert.equal(c.timers(300), 0);
    c.picker(true); await c.live();
    assert.equal(c.timers(300), 1);
  } finally { c.stop(); }
  assert.equal(c.timers(300), 0);
});

/** A press target inside the root: a control, selectable text or an unselectable surface such as the map canvas. */
const target = (kind: 'control' | 'text' | 'canvas') => ({ userSelect: kind === 'canvas' ? 'none' : 'auto', isConnected: true, setPointerCapture() {},
  closest: (s: string) => s === '#root' || kind === 'control' ? {} : null });

test('a text selection holds background paints until it ends, and for a limited time', async () => {
  const c = controller();
  try {
    await c.ready();
    await c.highlight(true);
    let paints = c.paints;
    for (let i = 0; i < 4; i++) await c.live();
    assert.equal(c.paints, paints, 'background changes wait');
    assert.equal(c.timers(15_000), 1, 'on one timer');
    await c.highlight(false);
    assert.equal(c.paints, paints + 1, 'and paint once when the selection ends');
    await c.highlight(true); await c.live();
    assert.equal(c.paints, paints + 1);
    await c.advance(15_000);
    assert.equal(c.paints, paints + 2, 'an abandoned selection cannot hold the frame longer');
    await c.live();
    assert.equal(c.paints, paints + 3, 'nor hold it again');
    await c.highlight(true); paints = c.paints; await c.live(); // extended: a new selection
    assert.equal(c.paints, paints);
  } finally { c.stop(); }
  assert.equal(c.timers(15_000), 0);
});

test('explicit actions and a session change paint through a text selection', async () => {
  const c = controller();
  try {
    await c.ready();
    await c.highlight(true);
    let paints = c.paints;
    await c.select('plan-b');
    assert.ok(c.paints > paints);
    await c.highlight(true);
    paints = c.paints;
    await c.session('B');
    assert.ok(c.paints > paints);
    assert.equal(c.vc.session?.id, 'B');
    await c.highlight(true); await c.live();
    paints = c.paints;
    // A control pressed while text stays selected elsewhere: its background result is not kept waiting.
    c.fire('document:pointerdown', { button: 0, target: target('control') }); c.fire('document:pointerup'); await c.frame();
    assert.equal(c.paints, paints);
    c.fire('document:click', { type: 'click', target: target('control'), detail: 1 }); await settle();
    assert.equal(c.paints, paints + 1);
  } finally { c.stop(); }
});

test('a selecting drag holds background paints before it has a selection; a canvas drag does not', async () => {
  const c = controller();
  try {
    await c.ready();
    c.fire('document:pointerdown', { button: 0, target: target('text') });
    let paints = c.paints;
    await c.live();
    assert.equal(c.paints, paints);
    c.fire('document:pointerup'); await c.frame();
    assert.equal(c.paints, paints + 1, 'a press that selected nothing releases the paint');
    c.fire('document:pointerdown', { button: 0, target: target('text') });
    await c.live(); await c.highlight(true);
    c.fire('document:pointerup'); await c.frame();
    c.fire('document:click', { type: 'click', target: target('text'), detail: 1 }); await settle();
    assert.equal(c.paints, paints + 1, 'the finished selection keeps holding');
    await c.highlight(false);
    c.fire('document:pointerdown', { button: 0, target: target('text') });
    paints = c.paints; await c.live(); await c.advance(15_000);
    assert.equal(c.paints, paints + 1, 'a lost release is bounded too');
    c.fire('document:pointerup'); await c.frame();
    c.fire('document:pointerdown', { button: 0, target: target('canvas') });
    paints = c.paints; await c.live();
    assert.equal(c.paints, paints + 1);
  } finally { c.stop(); }
});

test('text selected by dragging across a control survives that press’s own click', async () => {
  const c = controller();
  try {
    await c.ready();
    c.fire('document:pointerdown', { button: 0, target: target('control') });
    await c.highlight(true); await c.live();
    c.fire('document:pointerup'); await c.frame();
    const paints = c.paints;
    c.fire('document:click', { type: 'click', target: target('control'), detail: 1 }); await settle();
    assert.equal(c.paints, paints);
    c.fire('document:click', { type: 'click', target: target('control'), detail: 0 }); await settle();
    assert.equal(c.paints, paints + 1, 'a keyboard activation is a use of the control');
  } finally { c.stop(); }
});

/** The open document of the shown plan, requested as its painted block does. */
async function openDocument(c: ReturnType<typeof controller>) { c.vc.requestDocument(c.plan('plan-a')); await settle(); }
const body = (c: ReturnType<typeof controller>) => { const d = c.vc.document(c.plan('plan-a')); return d?.state === 'ready' ? d.value.text : d?.state ?? null; };

test('a report that keeps the capture keeps the open document; a new capture never shows the old body', async () => {
  const c = controller();
  try {
    await c.ready(); await openDocument(c);
    assert.equal(body(c), 'Capture 7');
    for (let i = 0; i < 3; i++) {
      Object.assign(c.plans[0], { revision: c.plans[0].revision + 1, synchronized: i === 2 });
      await c.poll();
      assert.equal(body(c), 'Capture 7');
      await openDocument(c);
    }
    assert.equal(c.sent('/v1/document'), 1);
    assert.equal(c.plan('plan-a').document.checklistSynchronized, true, 'facts about the capture come with the list');
    Object.assign(c.plans[0], { revision: 9, captureId: 8 });
    await c.poll();
    assert.equal(body(c), null, 'the old body is not shown for the new capture');
    await openDocument(c);
    assert.equal(body(c), 'Capture 8');
    assert.equal(c.sent('/v1/document'), 2);
  } finally { c.stop(); }
});

test('a held document read survives reports of its capture and is dropped by a new one', async () => {
  const c = controller();
  try {
    await c.ready();
    const held = [deferred<GuestRequestResult>(), deferred<GuestRequestResult>()], stale = c.normal({ method: 'GET', path: '/v1/document', query: { plan: 'plan-a' } });
    let n = 0;
    c.route(q => q.path === '/v1/document' ? held[n++].promise : c.normal(q));
    await openDocument(c);
    c.plans[0].revision++; await c.poll(); await openDocument(c);
    assert.equal(n, 1); assert.equal(body(c), 'loading');
    Object.assign(c.plans[0], { revision: 5, captureId: 8 }); await c.poll(); await openDocument(c);
    assert.equal(n, 2);
    held[0].resolve(stale); await settle();
    assert.equal(body(c), 'loading', 'the superseded reply is not adopted');
    held[1].resolve(c.normal({ method: 'GET', path: '/v1/document', query: { plan: 'plan-a' } })); await settle();
    assert.equal(body(c), 'Capture 8');
  } finally { c.stop(); }
});

test('a failed document read, or one ahead of the list, is read again for the next revision', async () => {
  const c = controller();
  try {
    await c.ready();
    c.route(q => q.path === '/v1/document' ? reply({ error: 'storage' }, 503) : c.normal(q));
    await openDocument(c);
    assert.equal(body(c), 'error');
    c.route(c.normal); c.plans[0].revision++; await c.poll();
    assert.equal(body(c), null);
    c.route(q => q.path === '/v1/document' ? reply({ ...envelope(), document: docRef({ captureId: 8 }), text: 'Capture 8', nextCursor: null }) : c.normal(q));
    await openDocument(c); await openDocument(c);
    assert.equal(body(c), 'Capture 8', 'shown with its own facts, and not requested on every paint');
    assert.equal(c.sent('/v1/document'), 2);
    c.route(c.normal); Object.assign(c.plans[0], { revision: 6, captureId: 8 }); await c.poll();
    assert.equal(body(c), 'Capture 8', 'kept once the list announces that capture');
    assert.equal(c.sent('/v1/document'), 2);
  } finally { c.stop(); }
});

test('a hidden frame paints its background changes once, when it is visible again', async () => {
  const c = controller();
  try {
    await c.ready();
    await c.visibility('hidden');
    let paints = c.paints;
    for (let i = 0; i < 4; i++) await c.live();
    assert.equal(c.paints, paints);
    const held = deferred<GuestRequestResult>(); // the refresh that visibility starts paints on its own
    c.route(q => q.path === '/v1/plans' ? held.promise : c.normal(q));
    await c.visibility('visible');
    assert.equal(c.paints, paints + 1);
    held.resolve(c.normal({ method: 'GET', path: '/v1/plans' })); c.route(c.normal); await settle();
    assert.equal(c.vc.live.projects[0].id, 'project-4');
    await c.visibility('hidden'); paints = c.paints;
    await c.session('B');
    assert.ok(c.paints > paints, 'a session change still retires the old reading at once');
  } finally { c.stop(); }
});
