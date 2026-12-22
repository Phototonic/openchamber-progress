// Setup status of one frame: the last answer, when it is asked for again, and setup actions, which never overlap a
// status read of the same frame (docs/ui/setup.md).
import type { SetupAction } from './adapter.ts';
import type { SetupTargets, SetupView } from './model.ts';
import { setupCall, type ServiceHost, type SetupResult } from './source.ts';
import type { Loadable } from './view-context.ts';

/** What the setup status needs to know of the frame, and what it tells it. */
interface SetupStatusDeps {
  host: ServiceHost;
  /** The account, store, scope and visit a reply must still belong to. */
  context: () => string;
  changed: () => void;
  /** The service carried out a setup action: everything read before it is out of date. */
  acted: () => void;
}

/** What the service last said about its setup, when to ask again, and the setup actions of one frame. */
export function createSetupStatus(deps: SetupStatusDeps) {
  let setup: Loadable<SetupView> | null = null;
  let setupSerial = 0;
  let disposed = false;
  let setupNeedsRefresh = false;
  const setupReads = new Set<Promise<unknown>>();
  const setupActions = new Set<Promise<unknown>>();
  // Only this frame's requests participate. Wait once for already pending work; the host
  // bounds each request. The service still decides whether its worker is available.
  function trackSetup<T>(own: Set<Promise<unknown>>, other: Set<Promise<unknown>>, send: () => Promise<T>) {
    const pending = other.size ? Promise.allSettled(other).then(send) : send();
    own.add(pending);
    return pending.finally(() => { own.delete(pending); });
  }
  // Reuse the visible list/freshness cadence. Managed activation is observational
  // (activation remains unknown), so legacy reload-required alone is insufficient.
  function refreshDue() {
    return setupNeedsRefresh || !setup || setup.state === 'ready' && (setup.value.activation === 'reload-required' ||
      setup.value.delivery?.kind === 'managed' && setup.value.delivery.configuration === 'configured');
  }
  function load() {
    if (disposed) return;
    if (document.visibilityState === 'hidden' || setupActions.size) { setupNeedsRefresh=true; return; }
    setupNeedsRefresh=false;
    const serial = ++setupSerial;
    const context = deps.context();
    setup = setup && setup.state === 'ready' ? setup : { state: 'loading' };
    void trackSetup(setupReads, setupActions, () => setupCall(deps.host, null)).then((r) => {
      if (disposed || serial !== setupSerial || context !== deps.context()) return;
      if (document.visibilityState === 'hidden') { setupNeedsRefresh=true; return; }
      const next: Loadable<SetupView> = r.ok ? { state: 'ready', value: r.setup } : { state: 'error', failure: r.failure ?? { kind: 'unavailable', code: r.code, message: r.code } };
      const changed = JSON.stringify(next) !== JSON.stringify(setup);
      setup = next;
      if (changed) deps.changed();
    });
  }
  async function run(action: SetupAction, targets: SetupTargets | null, confirmed: boolean, expected?: string, currentVisit: () => boolean = () => true): Promise<SetupResult> {
    ++setupSerial;
    const context = deps.context();
    // Either negotiated step family also provides the bodyless, freshly validated capture controls.
    const delivery = setup?.state === 'ready' ? setup.value.delivery : undefined;
    const capability = delivery?.managedMigrationSteps === 1 || delivery?.managedFreshSteps === 1 ? 1 : undefined;
    const active = () => !disposed && context === deps.context() && document.visibilityState !== 'hidden';
    const retired = { ok: false, code: 'context-changed' } as const;
    const r = await trackSetup(setupActions, setupReads, () => active() && currentVisit()
      ? setupCall(deps.host, action, targets, confirmed, expected, capability)
      : Promise.resolve(retired));
    if (!active() || r === retired) {
      if (!disposed) { setupNeedsRefresh=true; if(document.visibilityState !== 'hidden') load(); }
      return retired;
    }
    if (r.ok && action !== 'inspect' && action !== 'managed-inspect') { ++setupSerial; setup = { state: 'ready', value: r.setup }; deps.acted(); }
    // A refused action may mean the installation changed: re-read setup once, so the update
    // notice reflects the service again rather than the read the action started from.
    if (!r.ok) load();
    deps.changed();
    return r;
  }

  return {
    get value() { return setup; },
    load, run,
    /** Asks again with a successful refresh, when an answer is missing, was put off or can change by itself. */
    refresh() { if (refreshDue()) load(); },
    /** Forgets the answer; a read in flight may still replace it. */
    clear() { setup = null; },
    /** The service or store changed: neither the answer nor a read in flight holds. */
    retire() { setup = null; setupSerial++; },
    /** While not set up, the read-only reply (folder hints) is refreshed on navigation; the form keeps every field the user touched. */
    navigated() { if (!setup || setup.state !== 'ready' || !setup.value.configured) load(); },
    hidden() { setupNeedsRefresh = true; },
    visible() { if (setupNeedsRefresh) load(); },
    /** A setup read, or a step of an action, sent by another part of the frame: the two never overlap. */
    trackRead: <T>(send: () => Promise<T>) => trackSetup(setupReads, setupActions, send),
    trackAction: <T>(send: () => Promise<T>) => trackSetup(setupActions, setupReads, send),
    dispose() { disposed = true; },
  };
}
