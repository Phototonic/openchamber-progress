import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { FakeElement } from './fake-page.ts';
import { startGuest, surfacePage } from './guest.ts';
import { storeBusyClock } from './store-busy-clock.ts';
import * as source from '../../ui/shared/source.ts';
import * as language from '../../ui/shared/language.ts';
import * as sessionContext from '../../ui/shared/session-context.ts';
import { countSupportLines, supportSummary, unknownFacts } from '../../ui/shared/reporting-health.ts';
import { EMPTY_LIVE, LiveWorkspace, hostWorkContext, type LiveSnapshot } from '../../ui/shared/live.ts';
import { contextListScope, contextScope, pageListScope, NO_FILTERS, placeOf } from '../../ui/shared/scope.ts';
import { parsePlansPage } from '../../ui/shared/adapter.ts';
import type { ViewContext, ViewSpec } from '../../ui/shared/view-context.ts';
import type { GuestRequest, GuestRequestResult, HostReadyContext } from '@openchamber/sdk';
import { Replies } from '../../ui/shared/needs-you-reply.ts';
import { HEALTH, SRC, OTHER_SRC, plansPage, planPage, summary, setupRead, envelope, docRef } from './fixtures.ts';

const items = [{ id: 'task', title: 'Reported work', kind: 'task' as const, status: 'done' as const }];
const row = summary('P-A', items, { sessionId: 'A', lifecycle: 'finished', document: docRef() });
const plan = parsePlansPage(JSON.stringify(plansPage([row]))).data[0];
const response = (value: unknown, status = 200) => ({ status, body: JSON.stringify(value) });
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>(r => { resolve = r; }); return { promise, resolve }; }
// Drain microtasks/IO turns, not a timing assumption about network completion.
async function settle() { for (let i = 0; i < 8; i++) await new Promise<void>(r => setImmediate(r)); }

test('optional device hints repaint through the existing owner without identity, visibility or read changes', async () => {
  const c = controller();
  try {
    c.ready('A'); await settle();
    assert.equal(c.vc.device, undefined); assert.equal(c.vc.env.device, undefined);
    const requests = c.requests.length, identity = c.vc.identity, paints = c.paints.length;
    const device: NonNullable<HostReadyContext['device']> = { formFactor: 'phone', pointer: 'coarse', insets: { top: 20, right: 0, bottom: 12, left: 0 }, keyboard: 280 };
    c.send('ready', { ...c.vc.ctx, device }); await settle();
    assert.deepEqual(c.vc.device, device); assert.deepEqual(c.vc.env.device, device);
    assert.ok(c.paints.length > paints);
    assert.equal(c.vc.identity, identity); assert.equal(c.requests.length, requests);
    const current = c.paints.length;
    c.send('ready', { ...c.vc.ctx, device: structuredClone(device) }); await settle();
    assert.equal(c.paints.length, current, 'unchanged ready device hints do not repaint');
    c.send('ready', { ...c.vc.ctx, device: undefined }); await settle();
    assert.equal(c.vc.env.device, undefined); assert.equal(c.requests.length, requests);
  } finally { c.stop(); }
});

type Ui = { sessionFilter: string; archived: boolean; selected: string | null };
/** The actual shared controller; browser QA owns layout and the SDK mount. */
function controller(board = false, beforeUiChange?: (previous: Ui, next: Ui) => void, paintHook?: (vc: ViewContext<Ui>, root: FakeElement) => void) {
  const page = surfacePage();
  const requests: GuestRequest[] = [];
  const storageCalls: string[] = [];
  const languageStorage: Array<{ op: string; key: string; scope?: string }> = [];
  let languageValue: unknown;
  let languageWrite: Promise<void> | null = null;
  const infoPaints: { kind: string; root?: object }[] = [];
  let focusCalls = 0, setupRetirements = 0;
  // Each paint has one control; a picker, disclosure or live popup is opened in the current paint.
  let control = page.el('button');
  const outside = page.el('button');
  page.body.append(outside);
  const view = () => page.root.firstElementChild!;
  const opened = (menu: boolean) => { const n = page.el('button'); n.setAttribute('aria-expanded', 'true'); if (menu) n.setAttribute('aria-haspopup', 'menu'); return n; };
  const pickers = () => page.root.querySelectorAll('[aria-haspopup][aria-expanded="true"]');
  let handler = async (q: GuestRequest): Promise<GuestRequestResult> => {
    if (q.path === '/health') return response({ ...HEALTH, planCleanup: 1 });
    if (q.path === '/v1/setup') return response(setupRead());
    if (q.path === '/v1/plans') return response(plansPage(!q.query?.session || ['A', 'C'].includes(q.query.session) ? [row] : []));
    if (q.path === '/v1/plan') return response(planPage(row, items, []));
    if (q.path === '/v1/document') return response({ ...envelope(), document: docRef(), text: 'Recorded document', nextCursor: null });
    if (q.path === '/v1/history') return response({ ...envelope(), data: [], nextCursor: null });
    return response({ error: 'not-found' }, 404);
  };
  const openedSurfaces: string[] = [];
  /** What the host does when this panel asks to be opened as its rail icon opens it. */
  let openPanel = async () => {};
  const host = { openSurface: async (id: string) => { openedSurfaces.push(id); await openPanel(); }, serviceRequest: (q: GuestRequest) => { requests.push(q); return handler(q); }, storage: {
    get: async (key: string, options?: { scope: string }) => { storageCalls.push(key); if (key !== 'interface-language.v1') return undefined; languageStorage.push({ op: 'get', key, scope: options?.scope }); return languageValue; },
    set: async (key: string, value: unknown, options?: { scope: string }) => { storageCalls.push(key); if (key === 'interface-language.v1') { languageStorage.push({ op: 'set', key, scope: options?.scope }); await languageWrite; languageValue = value; } },
    delete: async () => {},
  },
  };
  let vc!: ViewContext<Ui>;
  const paints: Array<string | null> = [];
  const contexts: Array<{ session: string | null; identity: string; hasRead: boolean }> = [];
  const spec: ViewSpec<Ui> = {
    beforeUiChange,
    surface: board ? 'page' : 'panel', maxSessionSubscriptions: 2,
    initialUi: () => ({ sessionFilter: 'all', archived: false, selected: null }),
    scope: ({ session, directory }, ui) => board ? { ...pageListScope({ ...NO_FILTERS, session: ui.sessionFilter }), archived: ui.archived ? 'only' : 'exclude' } : contextListScope(session?.id, directory),
    wantProjects: () => [], wantDetails: c => c.read?.plans.slice(0, 1) ?? [],
    actionPlan: c => c.read?.plans[0] ?? null,
    onContext: c => { contexts.push({ session: c.session?.id ?? null, identity: c.identity, hasRead: !!c.read }); },
    paint: (_root, value) => {
      assert.equal(infoPaints.at(-1)?.root, _root, 'collect handles under this paint before creating controls');
      const root = _root as unknown as FakeElement, focus = page.el('button').focus;
      control = page.el('button'); control.dataset.testid = 'fixture-control';
      control.focus = function () { focusCalls++; focus.call(this); };
      root.append(control);
      vc = value; paints.push(vc.read?.plans[0]?.id ?? null); paintHook?.(vc, root);
    },
  };
  const guest = startGuest(spec, { page, host, stubs: {
    'ui/shared/setup.ts': real => ({ retireSetupSteps() { setupRetirements++; real.retireSetupSteps(); } }),
    'ui/shared/reading-ui.ts': real => ({
      retireReadingUi() { infoPaints.push({ kind: 'retire' }); real.retireReadingUi(); },
      beginInfoPaint(root: object) { infoPaints.push({ kind: 'begin', root }); real.beginInfoPaint(root); },
      commitInfoPaint(root: object) { assert.equal(view(), root, 'dispose previous handles after root replacement'); infoPaints.push({ kind: 'commit', root }); real.commitInfoPaint(root); },
    }),
  } });
  return { page, openedSurfaces, onOpenPanel: (run: () => Promise<void>) => { openPanel = run; }, send: guest.send, requests, paints, contexts, languageStorage, storageCalls,
    get setupRetirements() { return setupRetirements; },
    live: guest.live.set,
    tick: (ms: number) => page.reach(ms),
    visibility: (state: string) => guest.show(state === 'visible'),
    holdLanguageWrite: (value: Promise<void> | null) => { languageWrite = value; }, setLanguage: (value: unknown) => { languageValue = value; }, get vc() { return vc; }, get pickerOpen() { return pickers().length > 0; }, openPicker: () => { view().append(opened(true)); }, closePicker: () => { for (const n of pickers()) n.remove(); }, openDisclosure: () => { view().append(opened(false)); },
    get control() { return control; }, get focusCalls() { return focusCalls; }, get focusedControl() { return page.document.activeElement === control; },
    /** Where the keyboard is: in this frame or not, and the element this document last had active. */
    setFocus: (owns: boolean, active: 'control' | 'body' | 'outside') => {
      const calls = focusCalls;
      if (active === 'body') page.document.activeElement.blur(); else (active === 'control' ? control : outside).focus();
      focusCalls = calls; page.document.frameFocused = owns;
    },
    focusReturn: (event = 'focus') => { page.document.frameFocused = true; if (event === 'focus') guest.focus(); else page.document.fire(event); },
    openLivePopup: (nestedSelect = false) => { const popup = page.el('div'); popup.dataset.livePopup = ''; popup.append(opened(true)); if (nestedSelect) popup.append(opened(true)); view().append(popup); },
    intercept: (fn: (q: GuestRequest, next: () => Promise<GuestRequestResult>) => Promise<GuestRequestResult>) => { const next = handler; handler = q => fn(q, () => next(q)); },
    ready: (id: string | null | undefined, directory: string | null = '/fixture/Alpha', account = 'fixture', language = { locale: 'en', supported: false }, item: unknown = null) => guest.ready({ session: id ? { id } : id, directory, connection: { connected: true, account }, locale: language.locale, features: { deviceStorage: language.supported }, item }),
    stop: guest.stop,
  };
}

const progressAction = (id = 'A', directory = '/fixture/Alpha') => ({ kind: 'session', action: 'open-progress', sessionId: id, directory, sessionTitle: 'Not an identity' });
const mention = {
  providerId: 'agent-progress-probe', id: 'p12345', title: 'Selected plan',
  url: `https://github.com/Phototonic/openchamber-progress/blob/main/docs/ui.md#composer-mentions-and-session-actions:~:ap-ref=${'a'.repeat(32)}`,
  text: 'Plan: Selected plan\nReported as of: 2026-01-01T00:00:00.000Z\n<em>Literal task</em>',
};

test('opening a composer mention reads only its source-qualified plan, not the current session', async () => {
  for (const order of ['ready', 'item']) {
    const c = controller();
    try {
      c.live(actionLive());
      let before = c.requests.length;
      if (order === 'ready') c.ready('B', '/fixture/Alpha', 'fixture', undefined, mention);
      else {
        c.ready('B'); await settle();
        before = c.requests.length;
        c.send('item', mention);
      }
      await settle();
      assert.equal(c.vc.progressAction, false, order);
      assert.equal(typeof c.vc.progressReset, 'function');
      assert.equal(c.vc.progressContext, null);
      assert.equal(c.vc.mentionReading?.state, 'ready');
      if (c.vc.mentionReading?.state === 'ready') assert.equal(c.vc.mentionReading.value.plan.key, `${SRC}/P-A`);
      assert.equal(c.vc.read, null);
      assert.deepEqual(c.requests.slice(before).map(q => [q.method, q.path, q.query]),
        [['GET', '/v1/plan', {mention: mention.id, citation: 'a'.repeat(32), planRelations: '1'}]], order);
      c.vc.progressReset!(); await settle();
      c.ready('B', '/fixture/Alpha', 'fixture', undefined, mention); await settle();
      assert.equal(c.vc.mentionReading, undefined);
      assert.equal(c.vc.session?.id, 'B');
    } finally { c.stop(); }
  }
});

test('switching chats retires a held mention read and restores ordinary session scope', async () => {
  for (const via of ['session', 'ready']) {
    const c = controller(), held = deferred<GuestRequestResult>();
    c.intercept((q, next) => q.path === '/v1/plan' && q.query?.mention ? held.promise : next());
    try {
      c.ready('B', '/fixture/Alpha', 'fixture', undefined, mention); await settle();
      assert.equal(c.vc.mentionReading?.state, 'loading');
      if (via === 'session') c.send('session', { id: 'A' });
      else c.ready('A', '/fixture/Alpha', 'fixture', undefined, mention);
      await settle();
      assert.equal(c.vc.session?.id, 'A');
      assert.equal(c.vc.mentionReading, undefined);
      assert.equal(c.vc.progressReset, undefined);
      assert.equal(c.vc.read?.plans[0]?.id, 'P-A');
      held.resolve(response(planPage(row, items, []))); await settle();
      c.send('item', mention); await settle();
      assert.equal(c.vc.mentionReading, undefined, 'a late result or retained item cannot re-pin the reading');
    } finally { held.resolve(response(planPage(row, items, []))); c.stop(); }
  }
});

test('the same mention retries after a failed point read but does not refresh a success', async () => {
  const c = controller();
  let attempts = 0;
  c.intercept((q, next) => q.query?.mention && ++attempts === 1 ? Promise.resolve(response({error:'storage'},503)) : next());
  try {
    c.ready('B', '/fixture/Alpha', 'fixture', undefined, mention); await settle();
    assert.equal(c.vc.mentionReading?.state, 'error');
    c.send('item', mention); await settle();
    assert.equal(c.vc.mentionReading?.state, 'ready');
    c.send('item', mention); await settle();
    assert.equal(attempts, 2);
  } finally { c.stop(); }
});

test('a failed mention is retried on the refresh cadence and by Try again, without repainting the same failure', async () => {
  const c = controller();
  let down = true, attempts = 0;
  c.intercept((q, next) => { if (q.query?.mention) attempts++; return q.query?.mention && down ? Promise.resolve(response({ error: 'storage' }, 503)) : next(); });
  try {
    c.ready('B', '/fixture/Alpha', 'fixture', undefined, mention); await settle();
    assert.equal(c.vc.mentionReading?.state, 'error');
    const paints = c.paints.length;
    c.tick(8000); await settle();
    assert.equal(attempts, 2);
    assert.equal(c.paints.length, paints, 'the same failure is not painted again');
    down = false;
    c.vc.retry(); await settle();
    assert.equal(c.vc.mentionReading?.state, 'ready');
    assert.equal(attempts, 3);
    assert.deepEqual([...new Set(c.requests.map(q => q.path))], ['/v1/plan'], 'the active session is never read');
  } finally { c.stop(); }
});

test('a loaded mention re-reads its head only, and its detail once that head changes', async () => {
  const c = controller();
  let current: typeof row = row, reads = 0, down: number | null = null;
  c.intercept((q, next) => {
    if (!q.query?.mention) return next();
    reads++;
    return Promise.resolve(down ? response({ error: down === 404 ? 'not-found' : 'storage' }, down) : response(planPage(current, items, [])));
  });
  const shown = () => c.vc.mentionReading?.state === 'ready' ? c.vc.mentionReading.value.plan.revision : null;
  try {
    c.ready('B', '/fixture/Alpha', 'fixture', undefined, mention); await settle();
    assert.equal(shown(), row.revision);
    const paints = c.paints.length;
    for (let i = 0; i < 3; i++) { c.tick(3000); await settle(); }
    assert.equal(reads, 4, 'one page per unchanged refresh');
    assert.equal(c.paints.length, paints);
    current = { ...row, revision: row.revision + 1 };
    c.tick(3000); await settle();
    assert.equal(shown(), row.revision + 1);
    assert.equal(reads, 6);
    down = 503;
    c.tick(3000); await settle();
    assert.equal(shown(), row.revision + 1, 'a transient failure keeps the loaded plan');
    assert.equal(c.vc.failure?.kind, 'unavailable'); assert.ok(c.vc.lastGoodAt);
    down = null;
    c.tick(8000); await settle();
    assert.equal(c.vc.failure, null);
    down = 404;
    c.tick(3000); await settle();
    assert.equal(c.vc.mentionReading?.state, 'error', 'a citation the service no longer knows withdraws the plan');
    assert.equal(c.vc.failure, null);
  } finally { c.stop(); }
});

test('leaving a loaded mention mid-refresh publishes nothing', async () => {
  const c = controller(), held = deferred<GuestRequestResult>();
  let hold = false;
  c.intercept((q, next) => q.query?.mention && hold ? held.promise : next());
  try {
    c.ready('B', '/fixture/Alpha', 'fixture', undefined, mention); await settle();
    hold = true;
    c.tick(3000); await settle();
    c.vc.progressReset!(); await settle();
    const paints = c.paints.length, requests = c.requests.length;
    held.resolve(response(planPage({ ...row, revision: row.revision + 1 }, items, []))); await settle();
    assert.equal(c.vc.mentionReading, undefined);
    assert.equal(c.vc.failure, null);
    assert.equal(c.paints.length, paints);
    assert.equal(c.requests.filter(q => q.query?.mention).length, c.requests.slice(0, requests).filter(q => q.query?.mention).length, 'no follow-up detail read');
  } finally { c.stop(); }
});

test('a missing mention plan never falls back to the active session or the captured context', async () => {
  const c = controller();
  try {
    c.intercept(async () => response({ error: 'not-found' }, 404));
    c.ready('B', '/fixture/Alpha', 'fixture', undefined, mention); await settle();
    assert.equal(c.vc.mentionReading?.state, 'error');
    assert.equal(c.vc.read, null);
    assert.deepEqual(c.requests.map(q => q.path), ['/v1/plan']);
  } finally { c.stop(); }
});

test('foreign or malformed items cannot open a plan', () => {
  for (const item of [
    {...mention, providerId: 'other-extension'}, {...mention, kind: 'session'}, {...mention, action: 'open-progress'},
    {...mention, url: 'https://example.invalid/'}, {...mention, id: 'P-A'},
  ]) assert.equal(sessionContext.progressItem(item).kind, 'invalid');
  assert.deepEqual(sessionContext.progressItem({...mention, text:'<em>Not a reading input</em>'}), {kind:'mention',code:mention.id,token:'a'.repeat(32)});
});

test('Troubleshooting uses current count facts on its first paint and while the panel stays open', async () => {
  const observed: string[] = [];
  const c = controller(false, undefined, (vc, root) => {
    root.append(c.page.el('div', 'ap-surface-panel')); // Ordinary indicator DOM is intentionally not painted.
    observed.push(countSupportLines(vc.countFacts).join('\n'));
  });
  let rows = [row];
  c.intercept(async (q, next) => q.path === '/v1/plans' ? response(plansPage(rows)) : next());
  try {
    c.ready('A'); await settle();
    assert.match(observed.at(-1)!, /count-records: plans=1;/);
    rows = [row, { ...row, id: 'P-second' }];
    c.vc.retry(); await settle();
    assert.match(observed.at(-1)!, /count-records: plans=2;/);
    assert.match(supportSummary(unknownFacts(), c.vc.countFacts), /count-records: plans=2;/, 'copied support summary uses the same current facts');
  } finally { c.stop(); }
});

test('visibility loss retires Setup synchronously and reopening reads status; disposal retires too', async () => {
  const c = controller();
  c.ready('A'); await settle();
  const before = c.requests.filter(q => q.path === '/v1/setup').length;
  c.visibility('hidden');
  assert.equal(c.setupRetirements, 1, 'retirement cannot wait for a hidden-frame paint');
  c.visibility('visible'); await settle();
  assert.ok(c.requests.filter(q => q.path === '/v1/setup').length > before);
  c.stop(); assert.equal(c.setupRetirements, 2);
});
function actionLive(ids = ['A', 'B']): LiveSnapshot {
  return { projectsState: 'ready', projects: [{ id: 'project', name: 'Synthetic project', directory: '/fixture/Alpha' }], worktrees: new Map(), capped: [],
    sessions: new Map([['project', { state: 'ready', coverage: [{ directory: '/fixture/Alpha', state: 'ready' }], records: ids.map(id => ({ id, title: `Host ${id}`, projectId: 'project', directory: '/fixture/Alpha', parentId: null, archivedAt: null, worktree: null, activity: 'idle', outcome: null })) }]]) };
}

test('native Progress ready/onItem/onSession ordering pins an inactive explicit target, then ordinary opening follows chat', async () => {
  for (const order of ['ready', 'item-first', 'session-first', 'item-after-ready']) {
    const c = controller();
    try {
      c.live(actionLive());
      if (order === 'item-first') c.send('item', progressAction());
      if (order === 'session-first') c.send('session', { id: 'B' });
      c.ready('B', '/fixture/Alpha', 'fixture', { locale: 'ru', supported: false }, order === 'item-after-ready' ? null : progressAction());
      if (order === 'item-after-ready') c.send('item', progressAction());
      await settle();
      assert.equal(c.vc.session?.id, 'A', order);
      assert.equal(c.vc.read?.plans[0]?.id, 'P-A');
      assert.equal(c.vc.progressContext, null);
      assert.equal(c.vc.env.locale, 'ru');
      const mark = c.requests.length;
      c.send('session', { id: 'B', title: 'Another visible chat' }); await settle();
      assert.equal(c.vc.session?.id, 'A');
      assert.equal(c.requests.length, mark, 'chat alone starts no extra reads');
      c.send('item', progressAction('B')); await settle();
      assert.equal(c.vc.session?.id, 'B'); assert.deepEqual(c.vc.read?.plans, []);
      c.send('session', { id: 'A' }); c.send('item', null); await settle();
      assert.equal(c.vc.progressAction, false); assert.equal(c.vc.session?.id, 'A');
      assert.ok(c.requests.every(q => q.method === 'GET' && ['/health', '/v1/plans', '/v1/plan', '/v1/setup'].includes(q.path)), 'no compose/send/status/Workflows or mutation requests');
    } finally { c.stop(); }
  }
});

test('explicit local reset shows the current session, retires a held pinned read and survives same-item replay', async () => {
  const c = controller(), held = deferred<GuestRequestResult>(); let holdA = false;
  c.intercept((q, next) => q.path === '/v1/plans' && q.query?.session === 'A' && holdA ? (holdA = false, held.promise) : next());
  try {
    c.live(actionLive(['A', 'B', 'C'])); c.ready('B', '/fixture/Alpha', 'fixture', undefined, progressAction()); await settle();
    assert.equal(c.vc.session?.id, 'A'); assert.equal(c.vc.read?.plans[0]?.id, 'P-A');
    assert.equal(typeof c.vc.progressReset, 'function', 'pinned scope offers the reset');
    holdA = true; c.vc.retry(); await settle();
    const storage = c.storageCalls.length;
    c.vc.progressReset!(); await settle();
    assert.equal(c.vc.progressAction, false); assert.equal(c.vc.progressReset, undefined);
    assert.equal(c.vc.session?.id, 'B', 'ordinary current-session scope'); assert.deepEqual(c.vc.read?.plans, []);
    const mark = c.requests.length;
    held.resolve(response(plansPage([row], 'retired-next', { storeId: 'retired-store' }))); await settle();
    assert.equal(c.requests.slice(mark).some(q => q.query?.cursor === 'retired-next'), false, 'held pinned read cannot continue');
    assert.notEqual(c.vc.read?.storeId, 'retired-store'); assert.deepEqual(c.vc.read?.plans, []);
    // The retained host item keeps arriving: onItem, a ready snapshot with a locale/theme update.
    c.send('item', progressAction()); await settle();
    c.ready('B', '/fixture/Alpha', 'fixture', { locale: 'ru', supported: false }, progressAction()); await settle();
    assert.equal(c.vc.session?.id, 'B'); assert.equal(c.vc.progressAction, false); assert.equal(c.vc.env.locale, 'ru');
    assert.equal(c.requests.slice(mark).some(q => q.query?.session === 'A'), false, 'same retained item does not re-pin this frame');
    // Ordinary rules: the chat moves the scope; visibility neither pins nor unpins.
    c.send('session', { id: 'C' }); await settle(); assert.equal(c.vc.session?.id, 'C');
    c.visibility('hidden'); c.visibility('visible'); await settle(); assert.equal(c.vc.session?.id, 'C'); assert.equal(c.vc.progressAction, false);
    assert.ok(c.storageCalls.slice(storage).every(k => k === 'interface-language.v1'), 'reset writes no host storage');
    assert.ok(c.requests.every(q => q.method === 'GET'), 'no progress mutation, compose or navigation request');
    // A different valid target starts normal validation again.
    c.send('item', progressAction('B')); await settle();
    assert.equal(c.vc.progressAction, true); assert.equal(c.vc.session?.id, 'B');
  } finally { held.resolve(response(plansPage([]))); c.stop(); }
});

test('a host-cleared item ends the reset episode; a later delivery of the same target pins again', async () => {
  const c = controller();
  try {
    c.live(actionLive()); c.ready('B', '/fixture/Alpha', 'fixture', undefined, progressAction()); await settle();
    c.vc.progressReset!(); await settle(); assert.equal(c.vc.session?.id, 'B');
    c.send('item', null); await settle();
    assert.equal(c.vc.progressAction, false); assert.equal(c.vc.session?.id, 'B');
    c.send('item', progressAction()); await settle();
    assert.equal(c.vc.progressAction, true); assert.equal(c.vc.session?.id, 'A'); assert.equal(c.vc.read?.plans[0]?.id, 'P-A');
  } finally { c.stop(); }
});

test('reset leaves unavailable, checking, invalid and no-current-session pins without reading the pinned target', async () => {
  for (const mode of ['unavailable', 'checking', 'invalid', 'no-session']) {
    const c = controller();
    try {
      if (mode !== 'checking') c.live(actionLive(mode === 'unavailable' ? ['B'] : ['A', 'B']));
      c.ready(mode === 'no-session' ? null : 'B', '/fixture/Alpha', 'fixture', undefined, mode === 'invalid' ? { ...progressAction(), action: 'unknown' } : progressAction());
      await settle();
      assert.equal(c.vc.progressAction, true, mode); assert.equal(typeof c.vc.progressReset, 'function', mode);
      if (mode !== 'no-session') assert.equal(c.vc.progressContext, mode, mode);
      const mark = c.requests.length;
      // Without a target, or without a host session to compare, only the host can say what is on screen.
      c.onOpenPanel(async () => c.ready(mode === 'no-session' ? null : 'B'));
      c.vc.progressReset!(); await settle();
      assert.equal(c.openedSurfaces.length, mode === 'invalid' || mode === 'no-session' ? 1 : 0, mode);
      assert.equal(c.vc.progressAction, false, mode); assert.equal(c.vc.progressContext, null, mode);
      assert.equal(c.requests.slice(mark).some(q => q.query?.session === 'A'), false, `${mode}: no pinned read is needed`);
      if (mode === 'no-session') {
        assert.equal(c.vc.session, null); assert.equal(c.vc.read, null, 'ordinary no-session state, no substitute');
        assert.equal(c.requests.slice(mark).some(q => q.path === '/v1/plans'), false);
      } else { assert.equal(c.vc.session?.id, 'B', mode); assert.deepEqual(c.vc.read?.plans, [], mode); }
    } finally { c.stop(); }
  }
});

test('a pin the host itself holds is ended by the host, then the panel follows the chat and can pin again', async () => {
  const c = controller();
  try {
    // From 2.10 the open rail is tied to the clicked session: the host names A although B is on screen.
    c.live(actionLive()); c.ready('A', '/fixture/Alpha', 'fixture', undefined, progressAction()); await settle();
    const answer = deferred<void>();
    c.onOpenPanel(() => answer.promise);
    const pressed = c.vc;
    pressed.progressReset!(); pressed.progressReset!(); await settle();
    assert.deepEqual(c.openedSurfaces, ['plugin:agent-progress-probe'], 'asked once');
    assert.equal(c.vc.progressAction, true, 'still pinned until the host says so'); assert.equal(c.vc.session?.id, 'A');
    c.ready('B'); answer.resolve(); await settle();
    assert.equal(c.vc.progressAction, false); assert.equal(c.vc.progressReset, undefined); assert.equal(c.vc.progressHeld, false);
    assert.equal(c.vc.session?.id, 'B', 'the chat on screen'); assert.deepEqual(c.vc.read?.plans, []);
    c.send('session', { id: 'A' }); await settle(); assert.equal(c.vc.session?.id, 'A', 'chat switches are followed again');
    c.ready('B', '/fixture/Alpha', 'fixture', undefined, progressAction()); await settle();
    assert.equal(c.vc.progressAction, true, 'the same session can be opened again'); assert.equal(c.vc.session?.id, 'A');
  } finally { c.stop(); }
});

test('a pin the host keeps stays pinned and the reset is not offered again', async () => {
  for (const mode of ['answered', 'refused']) {
    const c = controller();
    try {
      c.live(actionLive()); c.ready('A', '/fixture/Alpha', 'fixture', undefined, progressAction()); await settle();
      assert.equal(c.vc.progressHeld, false, mode);
      c.onOpenPanel(async () => { if (mode === 'refused') throw new Error('UNSUPPORTED'); });
      c.vc.progressReset!(); await settle();
      assert.equal(c.vc.progressAction, true, mode); assert.equal(c.vc.session?.id, 'A', mode); assert.equal(c.vc.read?.plans[0]?.id, 'P-A', mode);
      assert.equal(c.vc.progressReset, undefined, mode); assert.equal(c.vc.progressHeld, true, mode);
      // Retained snapshots change nothing; a host session other than the pin makes the reset useful again.
      c.ready('A', '/fixture/Alpha', 'fixture', undefined, progressAction()); await settle(); assert.equal(c.vc.progressHeld, true, mode);
      c.send('session', { id: 'B' }); await settle(); assert.equal(typeof c.vc.progressReset, 'function', mode); assert.equal(c.vc.progressHeld, false, mode);
      c.send('session', { id: 'A' }); await settle(); assert.equal(c.vc.progressHeld, true, mode);
      // Closing and reopening the panel: no item, the chat on screen. A later pin starts afresh.
      c.ready('B'); await settle(); assert.equal(c.vc.progressAction, false, mode); assert.equal(c.vc.session?.id, 'B', mode);
      c.ready('A', '/fixture/Alpha', 'fixture', undefined, progressAction()); await settle(); assert.equal(typeof c.vc.progressReset, 'function', mode);
    } finally { c.stop(); }
  }
});

test('a reset handle from an earlier pin cannot reset a newer target or an ordinary view', async () => {
  const c = controller();
  try {
    c.live(actionLive()); c.ready('B', '/fixture/Alpha', 'fixture', undefined, progressAction()); await settle();
    const old = c.vc;
    c.send('item', progressAction('B')); await settle();
    old.progressReset!(); await settle();
    assert.equal(c.vc.progressAction, true, 'newer target stays pinned'); assert.equal(c.vc.session?.id, 'B');
    c.onOpenPanel(async () => c.ready('B'));
    const pinnedB = c.vc; pinnedB.progressReset!(); await settle();
    c.send('session', { id: 'A' }); await settle(); assert.equal(c.vc.session?.id, 'A');
    pinnedB.progressReset!(); await settle();
    assert.equal(c.vc.progressAction, false); assert.equal(c.vc.session?.id, 'A', 'a used handle is inert');
  } finally { c.stop(); }
});

test('focus on the reset control is handed to the resulting ordinary heading once the control disappears', async () => {
  let painted = false;
  const c = controller(false, undefined, (vc, root) => {
    if (vc.progressAction) return;
    painted = true;
    root.hook('fixture-control')!.remove(); // the reset control is gone from the ordinary paint
    const heading = c.page.el('h2'); heading.dataset.testid = 'empty-state'; heading.tabIndex = -1;
    root.append(heading);
  });
  try {
    c.live(actionLive()); c.ready('B', '/fixture/Alpha', 'fixture', undefined, progressAction()); await settle();
    painted = false;
    c.setFocus(true, 'control');
    c.vc.handoff({ heading: root => root.querySelector<HTMLElement>('[data-testid="empty-state"]') });
    c.vc.progressReset!(); await settle();
    assert.equal(painted, true); assert.equal(c.page.document.activeElement.dataset.testid, 'empty-state', 'the context transition keeps this activation’s hand-off');
    c.setFocus(true, 'outside');
    c.live(actionLive(['A', 'B', 'C'])); await settle();
    assert.equal(c.page.root.contains(c.page.document.activeElement), false, 'ordinary refreshes do not take focus again');
    // The host's own answer keeps the hand-off too.
    c.send('item', null); await settle();
    c.ready('A', '/fixture/Alpha', 'fixture', undefined, progressAction()); await settle();
    c.setFocus(true, 'control');
    c.vc.handoff({ heading: root => root.querySelector<HTMLElement>('[data-testid="empty-state"]') });
    c.onOpenPanel(async () => c.ready('B')); c.vc.progressReset!(); await settle();
    assert.equal(c.vc.session?.id, 'B'); assert.equal(c.page.document.activeElement.dataset.testid, 'empty-state', 'the host-ended pin hands focus on as well');
  } finally { c.stop(); }
});

test('native manifest action adds no payload or capability and leaves both background actions unchanged', () => {
  const manifest = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')).openchamber.contributes;
  assert.deepEqual(manifest.actions.find((v: { id: string }) => v.id === 'open-progress'), { id: 'open-progress', label: 'Open Agent Progress', where: 'session', mode: 'open' });
  assert.deepEqual(manifest.actions.filter((v: { id: string }) => v.id !== 'open-progress'), [
    { id: 'insert-handoff', label: 'Insert handoff', where: 'session', mode: 'background' },
    { id: 'insert-progress-update', label: 'Insert progress update', where: 'session', mode: 'background' },
  ]);
  assert.deepEqual(manifest.capabilities, ['sessions', 'knowledge', 'workflows']); assert.deepEqual(manifest.background, { entry: 'background/index.html' });
});

test('a previously readable action clears data when access or setup is withdrawn, not a stale alternate source', async () => {
  for (const mode of ['denied', 'setup-lost', 'binding-lost']) {
    const c = controller();
    try {
      c.live(actionLive()); c.ready('B', '/fixture/Alpha', 'fixture', undefined, progressAction()); await settle(); assert.ok(c.vc.read);
      c.intercept(async (q, next) => {
        if (q.path === '/health') {
          if (mode === 'denied') throw { code: 'NOT_GRANTED' };
          return response({ ...HEALTH, ready: false, diagnostics: mode === 'binding-lost' ? ['binding'] : [] });
        }
        return next();
      });
      c.vc.retry(); await settle(); assert.equal(c.vc.read, null); assert.ok(c.vc.failure); assert.equal(c.vc.session?.id, 'A');
    } finally { c.stop(); }
  }
});

test('action waits for current exact unambiguous location coverage; removal never becomes the visible session', async () => {
  const c = controller();
  try {
    c.ready('B', '/fixture/Alpha', 'fixture', undefined, progressAction()); await settle();
    assert.equal(c.vc.progressContext, 'checking');
    assert.equal(c.requests.some(q => q.path === '/v1/plans'), false);
    c.live(actionLive()); await settle(); assert.equal(c.vc.read?.plans[0].id, 'P-A');
    c.live(actionLive(['B'])); await settle();
    assert.equal(c.vc.progressContext, 'unavailable'); assert.equal(c.vc.read, null); assert.equal(c.vc.session?.id, 'A');
    const mark = c.requests.length; c.vc.retry(); await settle();
    assert.equal(c.requests.slice(mark).some(q => q.path === '/v1/plans'), false);
    const moved = actionLive(); moved.sessions.get('project')!.records[0].directory = '/fixture/Moved';
    c.live(moved); await settle(); assert.equal(c.vc.progressContext, 'unavailable');
    const duplicate = actionLive(); duplicate.sessions.get('project')!.records.push({ ...duplicate.sessions.get('project')!.records[0] });
    c.live(duplicate); await settle(); assert.equal(c.vc.progressContext, 'unavailable');
    const denied = actionLive(); denied.sessions.get('project')!.state = 'error';
    c.live(denied); await settle(); assert.equal(c.vc.progressContext, 'unavailable');
    c.live(actionLive()); await settle(); assert.ok(c.vc.read);
  } finally { c.stop(); }
});

test('malformed native metadata refuses without a visible-chat fallback; board ignores action items', async () => {
  for (const item of [{ ...progressAction(), action: 'unknown' }, { ...progressAction(), kind: 'message' }, { ...progressAction(), sessionId: '' }, { ...progressAction(), directory: null }, { ...progressAction(), directory: '/fixture/\nBad' }, { ...progressAction(), sessionId: 'x'.repeat(201) }]) {
    const c = controller();
    try {
      c.live(actionLive()); c.ready('B', '/fixture/Alpha', 'fixture', undefined, item); await settle();
      assert.equal(c.vc.progressContext, 'invalid'); assert.equal(c.vc.session, null); assert.equal(c.vc.read, null);
      assert.equal(c.requests.some(q => q.path === '/v1/plans'), false);
    } finally { c.stop(); }
  }
  const board = controller(true);
  try { board.ready('B', '/fixture/Alpha', 'fixture', undefined, progressAction()); await settle(); assert.equal(board.vc.progressAction, false); assert.ok(board.vc.read); }
  finally { board.stop(); }
});

test('action source collisions filter foreign plans; only complete verified results can establish zero or multiple plans', async () => {
  for (const mode of ['collision', 'empty', 'multiple', 'unverified', 'partial', 'denied', 'malformed']) {
    const c = controller();
    c.intercept(async (q, next) => {
      if (q.path !== '/v1/plans') return next();
      if (mode === 'denied') throw { code: 'NOT_GRANTED', message: 'Not granted' };
      if (mode === 'malformed') return response({ data: 'bad' });
      const rows = mode === 'empty' ? [] : mode === 'multiple' ? [row, { ...row, id: 'P-second' }] : [row, { ...row, sourceId: OTHER_SRC }];
      return response(plansPage(rows, mode === 'partial' ? 'more' : null, mode === 'unverified' ? { sourceBinding: { sourceId: SRC, verified: false } } : {}));
    });
    try {
      c.live(actionLive()); c.ready('B', '/fixture/Alpha', 'fixture', undefined, progressAction()); await settle();
      if (['denied', 'malformed', 'unverified', 'partial'].includes(mode)) {
        assert.equal(c.vc.read, null, mode); assert.ok(c.vc.failure, mode);
        assert.equal(c.requests.some(q => q.path === '/v1/plan'), false);
      } else {
        assert.equal(c.vc.read?.plans.length, mode === 'multiple' ? 2 : mode === 'empty' ? 0 : 1, mode);
        assert.ok(c.vc.read?.plans.every(p => p.sourceId === SRC));
      }
    } finally { c.stop(); }
  }
});

test('held action reads cannot continue or restore after replacement, account change, removed target or directory revalidation', async () => {
  for (const change of ['item', 'account', 'connection', 'removed', 'directory', 'ready-directory', 'ordinary']) {
    const c = controller(), held = deferred<GuestRequestResult>(); let first = true;
    c.intercept((q, next) => q.path === '/v1/plans' && first ? (first = false, held.promise) : next());
    try {
      c.live(actionLive()); c.ready('B', '/fixture/Alpha', 'fixture', undefined, progressAction()); await settle();
      if (change === 'item') c.send('item', progressAction('B'));
      if (change === 'account') c.ready('B', '/fixture/Alpha', 'replacement', undefined, progressAction());
      if (change === 'connection') c.send('connection', { connected: true, account: 'replacement' });
      if (change === 'removed') c.live(actionLive(['B']));
      if (change === 'directory') c.send('directory', '/fixture/Other');
      if (change === 'ready-directory') c.ready('B', '/fixture/Other', 'fixture', undefined, progressAction());
      if (change === 'ordinary') { c.send('session', { id: 'B' }); c.send('item', null); }
      await settle(); const mark = c.requests.length;
      held.resolve(response(plansPage([row], 'retired-next', { storeId: 'retired-store' }))); await settle();
      assert.equal(c.requests.slice(mark).some(q => q.query?.cursor === 'retired-next'), false, change);
      assert.notEqual(c.vc.read?.storeId, 'retired-store', change);
      if (['item', 'removed', 'ordinary'].includes(change)) assert.notEqual(c.vc.read?.plans[0]?.id, 'P-A', change);
    } finally { held.resolve(response(plansPage([]))); c.stop(); }
  }
});

test('optional host work context keeps only bounded, literal links with admitted destinations', () => {
  assert.deepEqual(hostWorkContext({}), {});
  assert.deepEqual(hostWorkContext({ agent: 42, links: 'bad' }), {});
  const issue = { title: '<img src=x>'.repeat(30), url: 'https://example.invalid/issue', kind: 'issue', linkedAt: 1 };
  const change = { title: 'Change', url: 'HTTP://example.invalid', kind: 'change', linkedAt: 2 };
  assert.deepEqual(hostWorkContext({ links: [issue, change] }), {
    links: [{ ...issue, title: issue.title.slice(0, 200) }, { ...change, url: 'http://example.invalid/' }],
  });
  const result = hostWorkContext({ agent: '<script>'.repeat(20), links: Array(8).fill(issue) });
  assert.equal(result.agent?.length, 80); assert.equal(result.links?.length, 5); assert.equal(result.links?.[0].title.length, 200); assert.equal(result.moreLinks, true);
  const invalid = [
    ...['javascript:alert(1)', 'https://user:pass@example.invalid/', 'https://example.invalid/a b',
      'https://example.invalid/\\issue', 'https://example.invalid/\u0001issue', 'https:example.invalid',
      `https://example.invalid/${'x'.repeat(2048)}`].map(url => ({ ...issue, url })),
    { ...issue, kind: 'unknown' },
    ...['bad', -1, Infinity].map(linkedAt => ({ ...issue, linkedAt })),
  ];
  assert.deepEqual(hostWorkContext({ links: invalid }), {});
  assert.deepEqual(hostWorkContext({ links: [...Array(5).fill(issue), ...invalid] }), {
    links: Array(5).fill({ ...issue, title: issue.title.slice(0, 200) }),
  });
  assert.deepEqual(hostWorkContext({ links: [...Array(100).fill(null), issue] }), {});
});

test('live adapter exposes optional host context without altering session identity or activity', async () => {
  const callbacks = new Map<string, (value: any) => void>();
  const workspace = new LiveWorkspace({
    onProjects: async cb => { callbacks.set('projects', cb); return () => {}; },
    onWorktrees: async (_id, cb) => { callbacks.set('worktrees', cb); return () => {}; },
    onSessions: async (_id, cb) => { callbacks.set('sessions', cb); return () => {}; },
  }, 2, () => {});
  try {
    workspace.start(); await settle();
    callbacks.get('projects')!({ state: 'ready', projects: actionLive().projects }); workspace.want(['project']); await settle();
    const raw = { ...actionLive().sessions.get('project')!.records[0], createdAt: 1, updatedAt: 1, items: [], agent: 'Host agent', links: [{ title: 'Host issue', kind: 'issue', url: 'https://example.invalid/issue', linkedAt: 1 }] };
    const publish = (session: object) => callbacks.get('sessions')!({ state: 'ready', sessions: [session], coverage: [{ directory: '/fixture/Alpha', state: 'ready' }] });
    publish(raw);
    const saved = workspace.snapshot.sessions.get('project')!.records[0];
    assert.equal(saved.id, 'A'); assert.equal(saved.activity, 'idle'); assert.equal(saved.agent, 'Host agent'); assert.deepEqual(saved.links, raw.links);
    const replacement = [{ title: 'Host change', kind: 'change', url: 'https://example.invalid/change', linkedAt: 2 }];
    publish({ ...raw, links: replacement });
    assert.deepEqual(workspace.snapshot.sessions.get('project')!.records[0].links, replacement);
    publish({ ...raw, links: undefined });
    const removed = workspace.snapshot.sessions.get('project')!.records[0];
    assert.equal(removed.id, 'A'); assert.equal(removed.links, undefined);
    publish({ ...raw, agent: {}, links: {} });
    const malformed = workspace.snapshot.sessions.get('project')!.records[0];
    assert.equal(malformed.id, 'A'); assert.equal(malformed.activity, 'idle'); assert.equal(malformed.agent, undefined); assert.equal(malformed.links, undefined);
  } finally { workspace.dispose(); await settle(); }
});

test('QA-R current controller never asks old services for update metadata or dismissal across its lifecycle', async () => {
  const cases: Array<{ status: number; body: unknown }> = [
    { status: 200, body: { state: 'available', candidateVersion: '9.0.0' } },
    { status: 404, body: { error: 'not-found' } }, { status: 200, body: 'malformed' },
  ];
  const results: object[] = [];
  for (const board of [false, true]) for (const old of cases) {
    const c = controller(board);
    let failure: 'none' | 'unconfigured' | 'unavailable' = 'none';
    let updateCalls = 0;
    c.intercept(async (q, next) => {
      if (q.path === '/v1/extension-update') { updateCalls++; return response(old.body, old.status); }
      if (failure === 'unconfigured' && q.path === '/health') return response({ ...HEALTH, ready: false });
      if (failure === 'unavailable' && q.path === '/health') return response({ error: 'storage' }, 503);
      return next();
    });
    try {
      c.ready('A', '/fixture/Alpha', 'fixture', { locale: 'en', supported: true }); await settle();
      assert.ok(c.vc.read);
      c.tick(3000); await settle();
      c.send('session', { id: 'B' }); await settle();
      c.send('session', null); await settle();
      c.visibility('hidden'); await settle();
      const hiddenRequests = c.requests.length;
      c.focusReturn(); await settle(); assert.equal(c.requests.length, hiddenRequests);
      c.visibility('visible'); await settle();
      c.ready('A', '/fixture/Alpha', 'fixture', { locale: 'ru', supported: true }); await settle();
      failure = 'unconfigured'; c.vc.retry(); await settle(); assert.equal(c.vc.health?.ready, false);
      failure = 'unavailable'; c.vc.retry(); await settle(); assert.ok(c.vc.failure);
      c.tick(8000); await settle();
      failure = 'none'; c.vc.retry(); await settle(); assert.ok(c.vc.read);
      assert.ok(c.languageStorage.length > 0, 'language preference remains independent');
      assert.ok(!('officialMain' in c.vc));
    } finally { c.stop(); }
    await settle();
    assert.equal(updateCalls, 0);
    assert.ok(!c.storageCalls.includes('official-main-dismissed'));
    results.push({ surface: board ? 'board' : 'session', oldReply: old.status === 404 ? 'missing' : typeof old.body === 'string' ? 'malformed' : 'available', updateCalls, dismissalCalls: 0 });
  }
  if (process.env.EVIDENCE) {
    const { mkdirSync, writeFileSync } = await import('node:fs');
    const { resolve } = await import('node:path');
    mkdirSync(process.env.EVIDENCE, { recursive: true });
    writeFileSync(resolve(process.env.EVIDENCE, 'mixed-versions.json'), JSON.stringify({ currentController: results }, null, 2));
  }
});

test('unfocused background paints defer focus until this frame returns, across repeated replacements', async () => {
  for (const event of ['focus', 'focusin']) {
    const c = controller();
    try {
      c.ready('A'); await settle();
      c.setFocus(false, 'control');
      c.vc.retry(); await settle();
      c.ready('A', '/fixture/Alpha', 'fixture', { locale: 'ru', supported: false }); await settle();
      assert.equal(c.focusCalls, 0, 'poll and external language paints must not take focus');
      assert.equal(c.focusedControl, false);
      c.focusReturn(event);
      await settle();
      assert.equal(c.focusedControl, true, 'restore the rebuilt control on genuine frame focus return');
      assert.equal(c.focusCalls, 1);
      c.focusReturn(event);
      await settle();
      assert.equal(c.focusCalls, 1, 'return is one-shot');
    } finally { c.stop(); }
  }
});

test('deferred repaint focus never overrides a new control, starts from body, or survives retirement', async () => {
  for (const scenario of ['body', 'outside', 'new-control', 'focusin', 'focus-race', 'context', 'identity', 'store', 'dispose']) {
    const c = controller();
    try {
      c.ready('A'); await settle();
      c.setFocus(false, scenario === 'body' || scenario === 'outside' ? scenario : 'control');
      c.vc.retry(); await settle();
      if (scenario === 'new-control') c.setFocus(true, 'outside');
      if (scenario === 'focusin') { c.setFocus(true, 'outside'); c.focusReturn('focusin'); c.setFocus(true, 'body'); }
      if (scenario === 'focus-race') { c.focusReturn(); c.setFocus(true, 'outside'); }
      if (scenario === 'context') { c.ready('B'); await settle(); }
      if (scenario === 'identity') { c.ready('A', '/fixture/Alpha', 'another-account'); await settle(); }
      if (scenario === 'store') {
        c.intercept(async (q, next) => q.path === '/v1/plans' ? response({ ...plansPage([row]), storeId: 'replacement-store' }) : next());
        c.vc.retry(); await settle();
      }
      if (scenario === 'dispose') c.stop();
      c.focusReturn();
      await settle();
      assert.equal(c.focusCalls, 0, scenario);
    } finally { c.stop(); }
  }
});

test('language reads and focus return are independent of failed progress and use device scope', async () => {
  const c = controller();
  c.intercept(async () => { throw new Error('fixture service unavailable'); });
  try {
    c.setLanguage({ v: 1, preference: 'ru' });
    c.ready('A', '/fixture/Alpha', 'fixture', { locale: 'en', supported: true });
    await settle();
    assert.equal(c.vc.env.locale, 'ru');
    assert.equal(c.vc.language.preference, 'ru');
    assert.ok(c.vc.failure);
    assert.ok(c.languageStorage.length > 0);
    assert.ok(c.languageStorage.every(q => q.scope === 'device'));
    const progressReads = c.requests.length;
    c.setLanguage({ v: 1, preference: 'en' });
    c.focusReturn();
    await settle();
    assert.equal(c.vc.env.locale, 'en');
    assert.equal(c.requests.length, progressReads, 'focus language check must not retry progress');
  } finally { c.stop(); }
});

test('manual language survives context changes, while automatic follows only supported host languages', async () => {
  const c = controller();
  try {
    c.ready('A', '/fixture/Alpha', 'fixture', { locale: 'ru-RU', supported: true });
    await settle();
    assert.equal(c.vc.env.locale, 'ru');
    c.vc.language.choose('en');
    await settle();
    assert.equal(c.vc.env.locale, 'en');
    c.ready('B', '/fixture/Beta', 'other-account', { locale: 'ru', supported: true });
    await settle();
    assert.equal(c.vc.env.locale, 'en');
    c.vc.language.choose('auto');
    await settle();
    assert.equal(c.vc.env.locale, 'ru');
    c.ready('B', '/fixture/Beta', 'other-account', { locale: 'de-DE', supported: true });
    await settle();
    assert.equal(c.vc.env.locale, 'en');
  } finally { c.stop(); }
});

test('language repaint cannot retry an already failed inline document; explicit retry still can', async () => {
  let previousLanguage = '';
  const c = controller(false, undefined, vc => {
    if (previousLanguage && previousLanguage !== vc.env.locale && vc.read?.plans[0]) vc.requestDocument(vc.read.plans[0]);
    previousLanguage = vc.env.locale;
  });
  c.intercept(async (q, next) => q.path === '/v1/document' ? response({ error: 'busy' }, 503) : next());
  try {
    c.ready('A'); await settle();
    const p = c.vc.read!.plans[0];
    c.vc.requestDocument(p); await settle();
    assert.equal(c.vc.document(p)?.state, 'error');
    const reads = c.requests.filter(q => q.path === '/v1/document').length;
    c.ready('A', '/fixture/Alpha', 'fixture', { locale: 'ru', supported: false }); await settle();
    assert.equal(c.requests.filter(q => q.path === '/v1/document').length, reads);
    c.vc.requestDocument(p); await settle();
    assert.equal(c.requests.filter(q => q.path === '/v1/document').length, reads + 1);
  } finally { c.stop(); }
});

test('saving, failed save and same-effective-language choice do not retry a retained document error', async () => {
  let previous = '';
  const c = controller(false, undefined, vc => {
    const next = JSON.stringify([vc.language.pending, vc.language.writeError, vc.language.preference]);
    if (previous && next !== previous && vc.read?.plans[0]) vc.requestDocument(vc.read.plans[0]);
    previous = next;
  });
  c.intercept(async (q, next) => q.path === '/v1/document' ? response({ error: 'busy' }, 503) : next());
  try {
    c.ready('A', '/fixture/Alpha', 'fixture', { locale: 'en', supported: true }); await settle();
    c.vc.requestDocument(c.vc.read!.plans[0]); await settle();
    const reads = () => c.requests.filter(q => q.path === '/v1/document').length;
    assert.equal(reads(), 1);
    let reject!: (e: Error) => void;
    c.holdLanguageWrite(new Promise<void>((_resolve, no) => { reject = no; }));
    c.vc.language.choose('ru'); await settle();
    assert.equal(c.vc.language.pending, true);
    assert.equal(reads(), 1, 'pending save still uses the old language and must not retry');
    reject(new Error('synthetic storage refused')); await settle();
    assert.equal(c.vc.language.writeError, 'saveFailed');
    assert.equal(reads(), 1, 'failed save must not retry');
    c.holdLanguageWrite(null);
    c.vc.language.choose('en'); await settle();
    assert.equal(c.vc.language.preference, 'en');
    assert.equal(c.vc.env.locale, 'en');
    assert.equal(reads(), 1, 'same effective language must not retry');
  } finally { c.stop(); }
});

test('background paints preserve a pressed control until release; authority changes still retire immediately', async () => {
  const c = controller();
  try {
    c.ready('A'); await settle();
    c.control.fire('pointerdown');
    const before = c.paints.length;
    c.intercept(async (q, next) => q.path === '/v1/plans' ? response({ error: 'unavailable' }, 503) : next());
    c.vc.retry(); await settle();
    assert.equal(c.paints.length, before, 'background read cannot replace the pressed target');
    c.control.fire('pointerup'); c.page.flushFrames(); await settle();
    assert.ok(c.paints.length > before, 'release resumes the pending paint');
    const map = c.page.el('div'); map.style.userSelect = 'none'; c.page.root.firstElementChild!.append(map);
    map.fire('pointerdown');
    const beforeDrag = c.paints.length;
    c.intercept(async (q, next) => q.path === '/v1/plans' ? response(plansPage([row])) : next());
    c.vc.retry(); await settle();
    assert.ok(c.paints.length > beforeDrag, 'non-control drags do not defer live map paints');
    c.control.fire('pointerdown');
    c.ready(null); await settle();
    assert.equal(c.vc.session, null, 'authority retirement is not deferred by a held pointer');
  } finally { c.stop(); }
});

test('sidebar null/undefined never falls back to directory; board {} and contributors stay intact', async () => {
  for (const id of [null, undefined, '']) for (const directory of [null, '/fixture/Alpha', 'C:\\fixture\\Alpha']) {
    assert.equal(contextListScope(id, directory), null);
    assert.equal(contextScope([plan], id, directory).kind, 'none');
  }
  assert.deepEqual(contextListScope('A', '/moved'), { session: 'A' });
  assert.deepEqual(pageListScope(NO_FILTERS), {});
  assert.deepEqual(pageListScope({ ...NO_FILTERS, session: 'C' }), { session: 'C' });
  const helping = contextScope([plan], 'C');
  assert.equal(helping.kind === 'session' && helping.plans[0].id, 'P-A');
  assert.equal(helping.kind === 'session' && helping.owned, 0);
  assert.equal(placeOf({ ...plan, directory: 'c:\\fixture\\Alpha' }, EMPTY_LIVE).projectLabel, 'Alpha');
  assert.equal(placeOf({ ...plan, directory: '/fixture/Alpha\\' }, EMPTY_LIVE).projectLabel, 'Alpha\\');
  const calls: GuestRequest[] = [];
  const result = await source.readList({ serviceRequest: async q => { calls.push(q); return response(HEALTH); } }, null);
  assert.equal(result.ok && result.read, null); assert.deepEqual(calls.map(q => q.path), ['/health']);
});

test('initial store identity adoption notifies context consumers before a later session switch', async () => {
  const c = controller();
  try {
    c.ready('A'); await settle();
    assert.ok(c.vc.identity);
    assert.ok(c.contexts.some(v => v.session === 'A' && v.identity === c.vc.identity && v.hasRead), 'the rail must learn the store authority before the user can choose a plan');
    const count = c.contexts.length;
    c.vc.retry(); await settle();
    assert.equal(c.contexts.length, count, 'unchanged polls do not repeat the identity transition');
  } finally { c.stop(); }
});

test('actual controller: full ready A → null → B retires held list and open picker, then accepts later ready A', async () => {
  const c = controller(); const held = deferred<GuestRequestResult>();
  c.intercept((q, next) => q.path === '/v1/plans' && q.query?.session === 'A' ? held.promise : next());
  c.ready('A'); await settle(); assert.equal(c.vc.read as unknown, null);
  c.openPicker(); c.ready(null); c.send('directory', '/fixture/Alpha'); c.send('session', null); await settle();
  assert.equal(c.vc.session as unknown, null); assert.equal(c.vc.read as unknown, null);
  const mark = c.requests.length; c.vc.retry(); await settle();
  assert.equal(c.requests.slice(mark).some(q => q.path.startsWith('/v1/plan') || ['/v1/document', '/v1/history'].includes(q.path)), false);
  c.ready('B'); await settle(); assert.equal(c.vc.session?.id, 'B'); assert.deepEqual(c.vc.read?.plans as unknown, []);
  held.resolve(response(plansPage([row]))); await settle(); assert.deepEqual(c.vc.read?.plans as unknown, []);
  c.ready('A'); await settle(); assert.equal(c.vc.read?.plans[0].id, 'P-A');
  const lists = c.requests.filter(q => q.path === '/v1/plans').length;
  c.ready('A', 'C:\\fixture\\Moved'); c.send('directory', 'C:\\fixture\\Moved'); c.send('session', { id: 'A' }); await settle();
  assert.equal(c.vc.read?.plans[0].id, 'P-A'); assert.equal(c.requests.filter(q => q.path === '/v1/plans').length, lists);
  assert.ok(c.requests.filter(q => q.path === '/v1/plans').every(q => q.query?.session && !q.query.directory));
  c.stop();
});

test('same-session metadata preserves open pickers and manual choice; navigation retires them', async () => {
  for (const board of [false, true]) {
    const c = controller(board); c.ready('A'); await settle();
    c.vc.setUi({ selected: plan.key }); await settle();
    c.openPicker(); const paints = c.paints.length;
    c.send('session', { id: 'A', title: 'Updated title', busy: true }); await settle();
    assert.equal(c.pickerOpen, true); assert.equal(c.paints.length, paints);
    c.send('ready', { session: { id: 'A', title: 'Another title', busy: false }, directory: '/fixture/Alpha', connection: { connected: true, account: 'fixture' }, locale: 'en', surface: board ? 'page' : 'panel', theme: { mode: 'light', tokens: {} } }); await settle();
    assert.equal(c.pickerOpen, true); assert.equal(c.paints.length, paints);
    assert.equal(c.vc.ui.selected, plan.key);
    c.closePicker(); c.send('session', { id: 'A', title: 'Another title', busy: false }); await settle();
    assert.equal(c.vc.session?.title, 'Another title'); assert.equal(c.vc.ui.selected, plan.key);
    c.openPicker();
    c.ready(null); await settle(); assert.equal(c.pickerOpen, false);
    c.ready('A'); await settle(); c.openPicker();
    c.ready('B'); await settle(); assert.equal(c.pickerOpen, false);
    c.stop();
  }
});

test('an expanded disclosure does not indefinitely defer background reports',async()=>{
  const c=controller(true);try{
    c.ready('A');await settle();c.openDisclosure();const before=c.paints.length;
    c.send('session', {id:'A',title:'Updated while comparison is open'});await settle();
    assert(c.paints.length>before);assert.equal(c.vc.session?.title,'Updated while comparison is open');
  }finally{c.stop();}
});

test('live Filters and its nested select cannot defer capture-off or read-error paints', async () => {
  for (const nestedSelect of [false, true]) {
    const c = controller(true);
    try {
      c.ready('A'); await settle();
      c.openLivePopup(nestedSelect);
      const before = c.paints.length;
      c.intercept(async (q, next) => q.path === '/v1/plans' ? response({ ...plansPage([row]), captureEnabled: false }) : next());
      c.vc.retry(); await settle();
      assert.ok(c.paints.length > before, 'capture update paints with the popup open');
      assert.equal(c.vc.read?.captureEnabled, false);
      c.openLivePopup(nestedSelect);
      const beforeError = c.paints.length;
      c.intercept(async (q, next) => q.path === '/v1/plans' ? response({ error: 'unavailable' }, 503) : next());
      c.vc.retry(); await settle();
      assert.ok(c.paints.length > beforeError, 'a concrete failure cannot remain hidden behind the popup');
      assert.ok(c.vc.failure);
    } finally { c.stop(); }
  }
});

test('live popup retirement accepts the new authority and rejects a held old reply', async () => {
  const c = controller(true), held = deferred<GuestRequestResult>();
  try {
    c.ready('A'); await settle();
    const original = c.vc.identity;
    let holding = true;
    c.intercept((q, next) => q.path === '/v1/plans' && holding ? (holding = false, held.promise) : next());
    c.openLivePopup(true); c.vc.retry(); await settle();
    c.ready('B', '/fixture/Other', 'another-account'); await settle();
    const paints = c.paints.length;
    assert.equal(c.vc.ctx.connection?.account, 'another-account');
    assert.equal(c.pickerOpen, false, 'authority change replaces the old popup before its reply');
    held.resolve(response({ ...plansPage([row]), storeId: 'retired-store', captureEnabled: false })); await settle();
    assert.equal(c.vc.identity, original, 'same store authority remains current under the new account');
    assert.notEqual(c.vc.read?.storeId, 'retired-store');
    assert.equal(c.vc.read?.captureEnabled, true);
    assert.equal(c.paints.length, paints, 'retired reply does not create a stale paint');
  } finally { held.resolve(response(plansPage([row]))); c.stop(); }
});

test('a live Filters popup cannot keep a cleanup confirmation or its callback alive across authority change', async () => {
  const c = controller(true);
  try {
    c.ready('A'); await settle();
    c.vc.requestDelete(plan); await settle();
    const confirmation = c.vc;
    assert.ok(confirmation.cleanup.target);
    c.openLivePopup(true);
    c.ready('A', '/fixture/Alpha', 'replacement-account');
    const mark = c.requests.length;
    confirmation.confirmDelete(); // synchronous retirement, before another paint
    await settle();
    assert.equal(c.vc.cleanup.target, null);
    assert.equal(c.requests.slice(mark).some(q => q.method === 'POST'), false);
  } finally { c.stop(); }
});

test('view-owned requests retire on effective UI transitions before a held reply or repaint',async()=>{
  let retired=false,continued=false;
  const c=controller(true,(before,next)=>{if(before.selected!==next.selected||before.sessionFilter!==next.sessionFilter)retired=true;});
  try{
    c.ready('A');await settle();retired=false;
    const held=deferred<void>();void held.promise.then(()=>{if(!retired)continued=true;});
    const painted=c.paints.length;c.vc.setUi({selected:'source/other'});
    assert.equal(retired,true);assert.equal(c.paints.length,painted);
    held.resolve();await settle();assert.equal(continued,false);
    retired=false;c.vc.setUi({});assert.equal(retired,false);
    c.vc.setUi({sessionFilter:'another-session'});assert.equal(retired,true);
  }finally{c.stop();}
});

test('retired health/part replies cannot start continuation requests or stale actions in draft', async () => {
  const c = controller(); const health = deferred<GuestRequestResult>();
  let first = true;
  c.intercept((q, next) => q.path === '/health' && first ? (first = false, health.promise) : next());
  c.ready('A'); await settle(); c.ready(null); await settle();
  health.resolve(response(HEALTH)); await settle(); assert.equal(c.requests.some(q => q.path === '/v1/plans'), false);
  c.ready('A'); await settle(); const old = c.vc;
  const held = deferred<GuestRequestResult>();
  c.intercept((q, next) => ['/v1/document', '/v1/history', '/v1/plan'].includes(q.path) ? held.promise : next());
  old.requestDocument(plan); old.requestHistory(plan); old.requestDelete(plan); await settle();
  const confirmation = c.vc;
  assert.ok(confirmation.cleanup.target);
  c.ready(null); await settle(); const mark = c.requests.length;
  old.requestDocument(plan); old.requestHistory(plan); confirmation.confirmDelete();
  held.resolve(response({ ...envelope(), document: docRef(), text: 'retired', data: [], nextCursor: 'more' })); await settle();
  assert.equal(c.vc.cleanup.target, null); assert.equal(c.vc.read, null);
  assert.equal(c.requests.slice(mark).some(q => q.path !== '/health' && q.path !== '/v1/setup'), false);
  c.stop();
});

test('a failed B read cannot expose A or leave its error on a later draft/empty scope', async () => {
  const c = controller(), settleBusy = storeBusyClock(c.page, settle); c.ready('A'); await settle(); assert.ok(c.vc.read);
  let fail = true;
  c.intercept((q, next) => q.path === '/v1/plans' && q.query?.session === 'B' && fail ? Promise.resolve(response({ error: 'busy' }, 503)) : next());
  const attempts = () => c.requests.filter(q => q.path === '/v1/plans' && q.query?.session === 'B').length;
  c.ready('B'); await settle(); assert.equal(c.vc.read as unknown, null); assert.equal(attempts(), 1);
  await settleBusy(); assert.equal(attempts(), 2); assert.equal(c.vc.read as unknown, null); assert.equal(c.vc.failure?.kind, 'busy');
  c.ready(undefined); await settle(); assert.equal(c.vc.failure as unknown, null); assert.equal(c.vc.read as unknown, null);
  fail = false; c.ready('B'); await settle(); assert.deepEqual(c.vc.read?.plans, []); assert.equal(attempts(), 3); c.stop();
});

test('actual board controller keeps explicit session filter and archive mode through host A/null/B snapshots', async () => {
  const c = controller(true); c.ready('A'); await settle(); assert.equal(c.vc.read?.plans[0].id, 'P-A');
  c.vc.setUi({ sessionFilter: 'C', archived: true }); await settle();
  const count = c.requests.filter(q => q.path === '/v1/plans').length;
  c.ready(null); c.ready('B'); c.send('directory', '/fixture/Moved'); await settle();
  assert.equal(c.vc.ui.sessionFilter, 'C'); assert.equal(c.vc.ui.archived, true);
  assert.equal(c.requests.filter(q => q.path === '/v1/plans').length, count);
  assert.equal(c.requests.filter(q => q.path === '/v1/plans').at(-1)?.query?.session, 'C');
  assert.equal(c.requests.filter(q => q.path === '/v1/plans').at(-1)?.query?.archived, 'only'); c.stop();
});

// ---- An answer from Needs you ----

const ROW_KEY = JSON.stringify([SRC, 'P-A', 'task']);
const handover = (at = Date.now(), data: object = {}) => ({ providerId: 'agent-progress-probe', id: `reply-${at}`, title: 'Answer', url: 'https://example.invalid/', data: { reply: 1, at, session: 'B', row: ROW_KEY, revision: 1, draft: 'first', head: 'Reply:\n\n', answer: 'CSV', ...data } });

test('only this extension’s own whole hand-over is an answer, and it never changes the reading', () => {
  const item = handover(5);
  assert.deepEqual(sessionContext.replyItem(item), { id: 'reply-5', at: 5, session: 'B', row: ROW_KEY, revision: 1, draft: 'first', head: 'Reply:\n\n', answer: 'CSV' });
  assert.equal(sessionContext.progressItem(item).kind, 'ordinary');
  for (const bad of [null, undefined, 'x', { ...item, providerId: 'other-extension' }, { ...item, id: 'reply-6' }, { ...item, data: null },
    ...[{ reply: 2 }, { reply: true }, { at: '5' }, { at: 5.5 }, { session: '' }, { session: 'x'.repeat(201) }, { row: 1 }, { row: 'x'.repeat(4097) }, { revision: -1 }, { revision: undefined }, { draft: undefined }, { draft: 1 }, { draft: '' }, { draft: 'x'.repeat(65) }, { head: '' }, { head: 'x'.repeat(2001) }, { answer: ' \n' }, { answer: 'x'.repeat(14_001) }].map(data => handover(5, data))])
    assert.equal(sessionContext.replyItem(bad), null, JSON.stringify(bad)?.slice(0, 200));
});

/** A frame with answers. `visible: false` keeps the host on the chat it shows. */
function answering(board = false, options: { visible?: boolean; features?: object; refuse?: string } = {}) {
  const calls: any[] = [], page = surfacePage();
  let vc!: ViewContext<object>, replies!: Replies;
  const host = {
    openSession: async (id: string) => { calls.push(['openSession', id]); if (options.refuse) throw Object.assign(new Error(), { code: options.refuse }); if (options.visible !== false) guest.send('session', { id }); },
    compose: async (request: { text: string }) => { calls.push(['compose', vc.session?.id, request.text]); }, openSurface: async (id: string) => { calls.push(['openSurface', id]); },
    toast: async (request: { message: string }) => { calls.push(['toast', request.message]); }, writeClipboard: async () => {}, reportPageDirty: (value: object) => { calls.push(['dirty', value]); },
    serviceRequest: async (q: GuestRequest) => q.path === '/health' ? response(HEALTH) : q.path === '/v1/setup' ? response(setupRead()) : q.path === '/v1/plans' ? response(plansPage([row])) : response({ error: 'not-found' }, 404),
  };
  const spec = { surface: board ? 'page' : 'panel', maxSessionSubscriptions: 2, initialUi: () => ({}), scope: ({ session, directory }: any) => board ? pageListScope(NO_FILTERS) : contextListScope(session?.id, directory), wantProjects: () => [], wantDetails: () => [],
    reply: deps => replies = new Replies(deps), paint: (_root, value) => { vc = value; } } as ViewSpec<object>;
  const guest = startGuest(spec, { page, host });
  return { calls, guest, get vc() { return vc; }, get replies() { return replies; },
    ready: (id: string, item: unknown = null, account = 'fixture') => guest.ready({ session: { id }, directory: '/fixture/Alpha', connection: { connected: true, account }, item, features: { deviceStorage: false, ...options.features } }) };
}

/** The host's message box gets a moment before the draft (continue-session.ts). */
const added = () => new Promise(resolve => setTimeout(resolve, 350));

test('an answer handed over before or after the first ready, or with it, is added once and keeps the reading', async () => {
  for (const order of ['before', 'with', 'after']) {
    const f = answering(), item = handover();
    try {
      f.guest.live.set(actionLive());
      if (order === 'before') { f.guest.send('item', item); await settle(); assert.deepEqual(f.calls, [], 'nothing before the frame knows the chat on screen'); }
      f.ready('A', order === 'with' ? item : null); await settle();
      if (order === 'after') f.guest.send('item', item);
      for (let i = 0; i < 4; i++) f.guest.send('item', item);
      await settle(); await added(); await settle();
      assert.deepEqual(f.calls.filter(c => c[0] !== 'dirty'), [['openSurface', 'plugin:agent-progress-probe'], ['openSession', 'B'], ['compose', 'B', 'Reply:\n\nCSV']], order);
      assert.equal(f.vc.progressContext, null, order); assert.equal(f.vc.progressAction, false, order); assert.equal(f.vc.mentionReading, undefined, order);
      f.ready('B', item); await settle();
      assert.equal(f.calls.filter(c => c[0] === 'compose').length, 1, 'a later ready still carries the item');
    } finally { f.guest.stop(); }
  }
});

test('another account ends the attempt and drops the answer; a board takes none', async () => {
  const f = answering(false, { visible: false });
  try {
    f.ready('A'); await settle(); f.guest.send('item', handover()); await settle();
    assert.equal(f.replies.busy, true);
    f.ready('A', null, 'another'); await settle();
    assert.equal(f.replies.busy, false); assert.equal(f.replies.unsent(ROW_KEY), false);
    f.guest.send('session', { id: 'B' }); await added();
    assert.deepEqual(f.calls.map(c => c[0]), ['openSurface', 'openSession']);
  } finally { f.guest.stop(); }
  const board = answering(true);
  try { board.ready('A'); await settle(); board.guest.send('item', handover()); await settle(); assert.deepEqual(board.calls, []); } finally { board.guest.stop(); }
});

test('staying on a board with an unsent answer is no failure; every other refusal is said', async () => {
  const typed = { rowKey: ROW_KEY, task: { id: 'task', title: 'Pick' }, blocker: { state: 'absent' } } as never;
  for (const [board, guard, code, said] of [[true, true, 'HOST_REJECTED', 0], [true, true, 'NO_SESSION', 1], [true, false, 'HOST_REJECTED', 1], [false, true, 'HOST_REJECTED', 1]] as const) {
    const f = answering(board, { refuse: code, features: { pageDirtyGuard: guard } });
    try {
      f.ready('A'); await settle(); f.replies.type(typed, 'CSV');
      assert.equal(f.calls.some(c => c[0] === 'dirty'), board && guard);
      f.vc.env.openSession!('B'); await settle();
      assert.equal(f.calls.filter(c => c[0] === 'toast').length, said, `${board} ${guard} ${code}`);
    } finally { f.guest.stop(); }
  }
});
