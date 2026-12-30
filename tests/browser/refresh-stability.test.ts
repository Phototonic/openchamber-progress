// Background refresh behaviour of the actual frame controller (ui/shared/app.ts): which polls repaint, what a
// held paint waits for and what stays cached. DOM, layout and real input belong to the rendered drivers.
import test from 'node:test';
import assert from 'node:assert/strict';
import type { GuestRequest, GuestRequestResult } from '@openchamber/sdk';
import type { ViewContext, ViewSpec } from '../../ui/shared/view-context.ts';
import type { LiveSnapshot } from '../../ui/shared/live.ts';
import type { PlanView } from '../../ui/shared/model.ts';
import { HEALTH, docRef, envelope, planPage, plansPage, setupRead, summary } from './fixtures.ts';
import { startGuest, surfacePage } from './guest.ts';

const ITEMS = [{ id: 'task-a', title: 'Draft', kind: 'task' as const, status: 'pending' as const }];
const reply = (body: unknown, status = 200): GuestRequestResult => ({ status, body: JSON.stringify(body) });
function deferred<T>() { let resolve!: (v: T) => void; const promise = new Promise<T>(yes => { resolve = yes; }); return { promise, resolve }; }
async function settle() { for (let i = 0; i < 10; i++) await new Promise<void>(r => setImmediate(r)); }
type Ui = { selected: string };
type Fixture = { id: string; revision: number; captureId: number; synchronized: boolean };

function controller(ids = ['plan-a', 'plan-b']) {
  const requests: GuestRequest[] = [];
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
  const page = surfacePage();
  // Beside the root's painted content: a menu's trigger, and one press target of each kind.
  const picker = page.el('button'); picker.setAttribute('aria-haspopup', 'menu'); picker.setAttribute('aria-expanded', 'false');
  const targets = { control: page.el('button'), text: page.el('p'), canvas: page.el('div'), answer: page.el('textarea', 'ap-reply-field') };
  targets.canvas.style.userSelect = 'none';
  let vc!: ViewContext<Ui>, paints = 0, live = 0;
  const spec: ViewSpec<Ui> = {
    surface: 'panel', maxSessionSubscriptions: 2, initialUi: () => ({ selected: ids[0] }),
    scope: ({ session }) => session ? { session: session.id } : null, wantProjects: () => [],
    wantDetails: c => c.read?.plans.filter(p => p.id === c.ui.selected) ?? [],
    paint: (root, c) => { vc = c; paints++; root.append(...[picker, ...Object.values(targets)] as unknown as Node[]); },
  };
  const guest = startGuest(spec, { page, host: { serviceRequest: async (q: GuestRequest) => { requests.push(q); return route(q); } } });
  const plan = (id: string): PlanView => vc.read!.plans.find(p => p.id === id)!;
  return {
    requests, plans, normal, plan, targets, get vc() { return vc; }, get paints() { return paints; },
    ready: async () => { guest.ready({ session: { id: 'A' }, connection: { account: 'example' } }); await settle(); },
    session: async (id: string) => { guest.send('session', { id }); await settle(); },
    /** One ordinary list refresh (the visible poll's job). */
    poll: async () => { vc.retry(); await settle(); },
    select: async (id: string) => { vc.setUi({ selected: id }); await settle(); },
    route: (fn: typeof route) => { route = fn; },
    /** Any live workspace event that changes what the frame could show. */
    live: async () => { guest.live.set({ ...guest.live.snapshot, projects: [{ id: `project-${++live}`, name: 'Example', directory: '/workspace/example' } as LiveSnapshot['projects'][number]] }); await settle(); },
    timers: page.pendingTimers,
    advance: async (ms: number) => { page.advance(ms); await settle(); },
    frame: async () => { page.flushFrames(); await settle(); },
    picker: (open: boolean) => { picker.setAttribute('aria-expanded', open); },
    highlight: async (on: boolean) => { if (on) page.window.selection.set(targets.text, 'selected'); else page.window.selection.removeAllRanges(); page.document.fire('selectionchange'); await settle(); },
    visibility: async (visible: boolean) => { page.show(visible); await settle(); },
    sent: (route: string, id?: string) => requests.filter(q => q.path === route && (!id || q.query?.plan === id)).length,
    stop: guest.stop,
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

test('typing an answer holds background paints for a limited time after the last change; leaving the field ends it', async () => {
  const c = controller(), { answer } = c.targets;
  const type = (event = 'input') => { answer.fire(event); };
  try {
    await c.ready();
    let paints = c.paints;
    answer.focus(); await c.live();
    assert.equal(c.paints, ++paints, 'focus alone holds nothing');
    answer.focus(); type(); await c.live(); await c.advance(10_000); type(); await c.live(); await c.advance(10_000);
    assert.equal(c.paints, paints, 'each change starts the time again');
    await c.advance(5000);
    assert.equal(c.paints, ++paints);
    answer.focus(); type('compositionstart'); await c.live(); await c.advance(15_000);
    assert.equal(c.paints, ++paints, 'a composition that a phone keyboard leaves open is bounded too');
    answer.focus(); type(); await c.live(); assert.equal(c.paints, paints);
    answer.blur(); await settle();
    assert.equal(c.paints, ++paints, 'the held paint runs once the field is left');
    answer.focus(); type(); await c.select('plan-b');
    assert.ok(c.paints > paints, 'an explicit action is not held');
    answer.focus(); type(); paints = c.paints; await c.session('B');
    assert.ok(c.paints > paints, 'nor is another chat');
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
    c.targets.control.fire('pointerdown'); c.targets.control.fire('pointerup'); await c.frame();
    assert.equal(c.paints, paints);
    c.targets.control.fire('click', { detail: 1 }); await settle();
    assert.equal(c.paints, paints + 1);
  } finally { c.stop(); }
});

test('a selecting drag holds background paints before it has a selection; a canvas drag does not', async () => {
  const c = controller();
  try {
    await c.ready();
    c.targets.text.fire('pointerdown');
    let paints = c.paints;
    await c.live();
    assert.equal(c.paints, paints);
    c.targets.text.fire('pointerup'); await c.frame();
    assert.equal(c.paints, paints + 1, 'a press that selected nothing releases the paint');
    c.targets.text.fire('pointerdown');
    await c.live(); await c.highlight(true);
    c.targets.text.fire('pointerup'); await c.frame();
    c.targets.text.fire('click', { detail: 1 }); await settle();
    assert.equal(c.paints, paints + 1, 'the finished selection keeps holding');
    await c.highlight(false);
    c.targets.text.fire('pointerdown');
    paints = c.paints; await c.live(); await c.advance(15_000);
    assert.equal(c.paints, paints + 1, 'a lost release is bounded too');
    c.targets.text.fire('pointerup'); await c.frame();
    c.targets.canvas.fire('pointerdown');
    paints = c.paints; await c.live();
    assert.equal(c.paints, paints + 1);
  } finally { c.stop(); }
});

test('text selected by dragging across a control survives that press’s own click', async () => {
  const c = controller();
  try {
    await c.ready();
    c.targets.control.fire('pointerdown');
    await c.highlight(true); await c.live();
    c.targets.control.fire('pointerup'); await c.frame();
    const paints = c.paints;
    c.targets.control.fire('click', { detail: 1 }); await settle();
    assert.equal(c.paints, paints);
    c.targets.control.fire('click', { detail: 0 }); await settle();
    assert.equal(c.paints, paints + 1, 'a keyboard activation is a use of the control');
  } finally { c.stop(); }
});

// The browser sends a touch click only after it has recognised the tap, which can be frames after the pointerup.
test('a touch release keeps the pressed target painted until its click, and only for a limited time', async () => {
  for (const kind of ['control', 'text'] as const) {
    const c = controller(), target = c.targets[kind], touch = { pointerType: 'touch', pointerId: 7 };
    try {
      await c.ready();
      let paints = c.paints;
      target.fire('pointerdown', touch); await c.live();
      target.fire('pointerup', touch); target.fire('lostpointercapture', touch);
      await c.frame(); await c.frame();
      assert.equal(c.paints, paints, `${kind}: the click has not come yet`);
      let painted = -1;
      target.addEventListener('click', () => { painted = c.paints; }, { once: true });
      target.fire('click', { ...touch, detail: 1 }); await c.frame();
      assert.equal(painted, paints, `${kind}: its own handler runs on the pressed target`);
      assert.equal(c.paints, paints + 1, `${kind}: and the held paint follows`);
      assert.equal(c.timers(400), 0);
      // A long press or a swipe ends without a click.
      target.fire('pointerdown', touch); await c.live();
      target.fire('pointerup', touch); await c.advance(400); await c.frame();
      assert.equal(c.paints, paints + 2, `${kind}: a release without a click`);
      // A scroll takes the pointer away: nothing will be clicked.
      paints = c.paints;
      target.fire('pointerdown', touch); await c.live();
      target.fire('pointercancel', touch); await c.frame();
      assert.equal(c.paints, paints + 1, `${kind}: a cancelled touch`);
      // The next press, on something that holds nothing, comes before that click.
      paints = c.paints;
      target.fire('pointerdown', touch); await c.live(); target.fire('pointerup', touch);
      c.targets.canvas.fire('pointerdown', touch); await c.frame();
      assert.equal(c.paints, paints + 1, `${kind}: the next press leaves no paint behind`);
      target.fire('pointerdown', touch); target.fire('pointerup', touch);
      assert.equal(c.timers(400), 1);
    } finally { c.stop(); }
    assert.equal(c.timers(400), 0, `${kind}: none after disposal`);
  }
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
    await c.visibility(false);
    let paints = c.paints;
    for (let i = 0; i < 4; i++) await c.live();
    assert.equal(c.paints, paints);
    const held = deferred<GuestRequestResult>(); // the refresh that visibility starts paints on its own
    c.route(q => q.path === '/v1/plans' ? held.promise : c.normal(q));
    await c.visibility(true);
    assert.equal(c.paints, paints + 1);
    held.resolve(c.normal({ method: 'GET', path: '/v1/plans' })); c.route(c.normal); await settle();
    assert.equal(c.vc.live.projects[0].id, 'project-4');
    await c.visibility(false); paints = c.paints;
    await c.session('B');
    assert.ok(c.paints > paints, 'a session change still retires the old reading at once');
  } finally { c.stop(); }
});
