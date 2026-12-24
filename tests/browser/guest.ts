// A guest frame for tests, on the fake page: the host's side of the SDK connection, a view run by the
// real frame controller (`startGuest`), and a surface's own view without that controller (`loadSurface`).
import type { GuestRequest, GuestRequestResult } from '@openchamber/sdk';
import type { ViewSpec } from '../../ui/shared/view-context.ts';
import { EMPTY_LIVE, type LiveSnapshot } from '../../ui/shared/live.ts';
import { createOverlayOwner } from '../../ui/shared/overlay.ts';
import { createPage, type FakePage } from './fake-page.ts';
import { loadUi, type LoadOptions, type Stub } from './ui-modules.ts';

export type Surface = 'page' | 'panel' | 'status';

/** The board, rail or status document: an empty `#root` in the body, as in each surface's HTML. */
export function surfacePage() {
  const page = createPage(), root = page.el('div');
  root.id = 'root'; page.body.append(root);
  return Object.assign(page, { root });
}

/** The host connection. `host` adds or replaces its functions; `send` delivers one of its events. */
export function guestHost(host: Record<string, unknown> = {}) {
  const listeners = new Map<string, Set<(value: any) => void>>();
  const on = (name: string) => (run: (value: any) => void) => {
    if (!listeners.has(name)) listeners.set(name, new Set());
    listeners.get(name)!.add(run);
    return () => { listeners.get(name)!.delete(run); };
  };
  return {
    host: {
      serviceRequest: async (_: GuestRequest): Promise<GuestRequestResult> => ({ status: 404, body: '{"error":"not-found"}' }),
      storage: { get: async () => undefined, set: async () => {}, delete: async () => {}, keys: async () => [] },
      onReady: on('ready'), onSession: on('session'), onDirectory: on('directory'), onItem: on('item'), onConnection: on('connection'),
      openSession: async () => {}, toast: async () => {},
      // The workflow feature is off by default.
      onWorkflowRuns: async (sessionId: string, listener: (snapshot: unknown) => void) => { listener({ kind: 'workflow-runs', sessionId, state: 'unavailable', runs: [], runsTotal: 0, complete: false }); return () => {}; },
      listWorkflowRuns: async (sessionId: string) => ({ kind: 'workflow-runs', sessionId, state: 'unavailable', runs: [], runsTotal: 0, complete: false }), ...host,
    } as Record<string, any>,
    send(name: 'ready' | 'session' | 'directory' | 'item' | 'connection', value: unknown) { for (const run of [...listeners.get(name) ?? []]) run(value); },
  };
}

/** Live workspace data set by the test. Without it the frame has none, and asks the host for none. */
export function scriptedLive() {
  let changed = () => {};
  const live = { snapshot: EMPTY_LIVE as LiveSnapshot, set(next: LiveSnapshot) { live.snapshot = next; changed(); } };
  const stub: Stub = () => ({ LiveWorkspace: class {
    sessionSubscriptionCount = 0;
    constructor(_host: unknown, _max: number, onChange: () => void) { changed = onChange; }
    get snapshot() { return live.snapshot; }
    start() {} restart() {} want() {} dispose() {}
  } });
  return { live, stub };
}

export interface GuestOptions extends LoadOptions {
  page?: ReturnType<typeof surfacePage>;
  host?: Record<string, unknown>;
  /** The real live workspace, over the host's own `onProjects`, `onWorktrees` and `onSessions`. */
  hostLive?: boolean;
}
/** Runs a view under the real frame controller (`ui/shared/app.ts`), against a scripted host. */
export function startGuest<Ui>(spec: ViewSpec<Ui>, options: GuestOptions = {}) {
  const page = options.page ?? surfacePage(), connection = guestHost(options.host), { live, stub } = scriptedLive();
  const ui = loadUi('ui/shared/app.ts', { ...options, page, stubs: {
    '@openchamber/sdk': real => ({ isGuestToolItem: real.isGuestToolItem, connectHost: () => connection.host }), ...(options.hostLive ? {} : { 'ui/shared/live.ts': stub }), ...options.stubs,
  } });
  ui.exports.startView(spec);
  return {
    ui, page, live, root: page.root, send: connection.send,
    /** The host's ready event: by default no session, a connected account and device storage. */
    ready(context: Record<string, unknown> = {}) {
      connection.send('ready', { session: null, directory: null, connection: { connected: true, account: 'account-example' }, locale: 'en', surface: spec.surface,
        settings: {}, item: null, theme: { mode: 'light', tokens: {} }, features: { deviceStorage: true }, ...context });
    },
    show: (visible: boolean) => page.show(visible),
    /** The window regains focus. */
    focus() { page.window.fire('focus'); },
    /** The host closes the frame. */
    stop() { page.window.fire('pagehide'); },
  };
}

/**
 * Loads a surface's `main.ts` without starting the controller. `hooks` is the view it hands to `startView`;
 * `state` replaces top-level names of the surface, wherever they are declared, before anything runs.
 */
export function loadSurface(surface: Surface, options: LoadOptions & { state?: Record<string, unknown> } = {}) {
  let hooks: any;
  const ui = loadUi(`ui/${surface}/main.ts`, { ...options, stubs: { 'ui/shared/app.ts': () => ({ startView: (spec: unknown) => { hooks = spec; } }), ...options.stubs } });
  Object.assign(ui.internals, options.state);
  return { ui, page: ui.page as FakePage, hooks, internals: ui.internals };
}

/**
 * What a surface's view is painted with when no controller runs: a frame with nothing read yet and
 * actions that do nothing. `context` replaces any of it.
 */
export function viewContext(context: Record<string, any> = {}): any {
  const nothing = () => {}, none = () => null;
  const vc: Record<string, any> = {
    ctx: { features: { deviceStorage: false }, connection: { connected: true, account: 'account-example' } }, identity: 'identity-example',
    session: null, directory: null, health: null, read: null, failure: null, lastGoodAt: null, live: EMPTY_LIVE, setup: null, inbox: null, toolPlans: null,
    reading: null, refreshSerial: 1, sessionSubscriptions: 0, cleanup: { pending: false }, language: { preference: 'auto', supported: true, pending: false, choose: nothing },
    quiet: { hide: false, supported: true, error: null, saving: false, choose: async () => true, retry: nothing },
    ui: {}, storage: {}, overlay: createOverlayOwner({ repaint() {} }), currentContext: () => true, service: () => ({ serviceRequest: async () => { throw new Error('This view has no service.'); } }),
    detail: none, detailPlan: none, detailResult: none, document: none, history: none, planActivity: none, summary: none, digest: none, returnSummary: none, runs: none, cancelPlan: none, tidyPlans: () => [],
    setUi(patch: object) { Object.assign(vc.ui, patch); }, updateUi(change: (ui: object) => object) { vc.setUi(change(vc.ui)); },
    invalidate: nothing, retry: nothing, announce: nothing, handoff: nothing, requestDocument: nothing, requestHistory: nothing, requestSetup: nothing, requestTidy: nothing, requestSelection: nothing,
    ...context,
  };
  vc.env = { locale: 'en', now: 0, live: vc.live, boundSource: null, unverifiedSources: new Set(), view: { fresh: true, captureEnabled: true }, ...context.env };
  return vc;
}

/** Stubs `ui/shared/primitives.ts` to note each menu's latest options in `menus`, beside the real `menu` they are given to. */
export function recordMenus() {
  const menus: any[] = [];
  const stub: Stub = real => ({ moreMenu(options: any) {
    const menu = real.moreMenu(options), seen = { ...options, menu };
    menus.push(seen);
    return { ...menu, setOptions(next: object) { Object.assign(seen, next); menu.setOptions(next); } };
  } });
  return { menus, stub };
}
