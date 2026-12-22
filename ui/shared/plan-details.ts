// Plan details of one frame: entries and their limit, the queue that reads them, retries of a failed read, the heads
// that check an open plan between list changes, and which reply may still land (docs/ui/shared.md, Refresh and memory).
import type { HealthView, PlanDetail, PlanView, StoreRead } from './model.ts';
import { checkedRelations, readDetail, readPlanHead, type DetailResult, type DetailSnapshot, type ReadFailure, type RelationFreshness, type ServiceHost } from './source.ts';
import { delegationVersion } from './adapter.ts';
import type { Surface, Loadable } from './view-context.ts';

type DelegationToken = PlanView['delegationToken'];
/** Plans whose details and confirmed tokens stay cached after the reader leaves them. */
const PART_PLANS = 8;

/** What the plan details need to know of the frame, and what they tell it. */
interface PlanDetailsDeps {
  surface: Surface;
  service: (current: () => boolean) => ServiceHost;
  /** The accepted list and its authority. `serial` counts successful refreshes; `refresh` is the generation of list reads. */
  list: () => { read: StoreRead | null; health: HealthView | null; identity: string; serial: number; refresh: number };
  /** Plans the view shows in full now. */
  shown: () => PlanView[];
  /** Open plans whose head is checked even without a fresh list row. */
  opened: () => PlanView[];
  /** The reading now open. `visit` tells apart leaving and reopening the same one. */
  reading: () => { key: string; visit: object | null };
  /** A head confirmed another delegation token than this list row carries. */
  adoptToken: (row: PlanView, token: DelegationToken) => void;
  /** Something a paint shows changed in the background. */
  changed: () => void;
}

/** Whether a detail reading came from the store, binding and plan the list shows. */
export const matchesSnapshot = (read: StoreRead | null, s: DetailSnapshot, p: PlanView) =>
  !!read && s.identity.storeId === read.storeId && s.identity.binding.sourceId === read.binding.sourceId && s.identity.binding.verified === read.binding.verified && s.identity.sourceId === p.sourceId && s.identity.planId === p.id;

export function withFreshRelations(result: DetailResult, observed?: RelationFreshness): DetailResult {
  if (!result.ok || !observed || result.plan.key !== observed.key || result.plan.revision !== observed.revision ||
    (result.plan.cleanup?.revision ?? 0) !== observed.cleanupRev) return result;
  const relations = checkedRelations(observed.value, result.detail.items);
  if (relations === result.detail.relations || relations && relations.token === result.detail.relations?.token) return result;
  return { ...result, detail: { ...result.detail, relations } };
}

/** Complete plan details of one frame: which are held, when each is read again and which reply may still land. */
export function createPlanDetails(deps: PlanDetailsDeps) {
  /**
   * `revision`: of the value (a read may return a newer one than requested). `requested`: the listed
   * revision the read was started for, so a reply ahead of a lagging list is read once, not on every
   * paint until the list catches up. `listRead`: for a failed read, the list read it failed under;
   * it is retried after a newer one. `captureEnabled`: list envelope state at read start;
   * capture toggles change this metadata without advancing either plan revision.
   * `requestedToken`: the list's waiting-delegation token when the read started. A changed token
   * alone re-reads in the background (`refreshing`) while the ready detail stays painted; its
   * overlay is gated on token equality, so a stale note is never shown. `tokenRead`: the list read
   * a failed token refresh ran under; it is retried after a newer one.
   */
  type Entry = { revision: number; requested: number; cleanup: number; requestedCleanup: number; captureEnabled: boolean | undefined; generation: number; value: Loadable<PlanDetail>; result?: DetailResult; historical?: DetailSnapshot; listRead?: number; requestedToken?: DelegationToken; refreshing?: { token: DelegationToken }; tokenRead?: number; fresherRelations?: RelationFreshness };
  const details = new Map<string, Entry>();
  /** Delegation notes, relations and durations are painted on task rows; Work Status has none, so it never asks. */
  const asksOverlays = deps.surface !== 'status';
  let detailQueue: Promise<void> = Promise.resolve();
  /** Replies of an earlier generation never land. */
  let cacheGeneration = 0;
  let disposed = false;
  /** Keeps the most recently shown plans' details and confirmed tokens; a wanted plan or a read in flight is never evicted. */
  function trim(keep: PlanView[]) {
    const wanted = new Set(keep.map(p => p.key));
    for (const key of wanted) { const d = details.get(key); if (d) { details.delete(key); details.set(key, d); } }
    const busy = (key: string) => { const d = details.get(key); return wanted.has(key) || headReads.has(key) || d?.value.state === 'loading' || !!d?.refreshing; };
    for (const cache of [details, confirmedTokens]) for (const key of cache.keys()) {
      if (cache.size <= PART_PLANS) break;
      if (!busy(key)) cache.delete(key);
    }
  }
  /** Drops the reads in flight, so nothing they return lands or holds the next read behind them. */
  function retire() {
    cacheGeneration++; detailQueue = Promise.resolve();
    for (const [key, value] of details) if (value.value.state === 'loading') details.delete(key); else if (value.refreshing) details.set(key, { ...value, refreshing: undefined });
  }
  /**
   * Hide boundary: in-flight detail reads are retired, so a held reply released while hidden
   * issues no continuation page and paints nothing; becoming visible reads them again. Completed
   * details (and their timing anchors) stay cached.
   */
  let detailsDeferred = false;
  const retireHiddenDetails = () => {
    for (const [key, value] of details) {
      if (value.value.state === 'loading') { details.delete(key); detailsDeferred = true; }
      else if (value.refreshing) { details.set(key, { ...value, refreshing: undefined }); detailsDeferred = true; }
    }
    if (detailsDeferred) detailQueue = Promise.resolve();
  };

  const headReads = new Map<string, { reading: string; queued: boolean; current: () => boolean }>();
  /**
   * The overlay token a first-page head last confirmed for an open plan (Waiting delegation notes). The service puts
   * `delegationToken` on the list only, so a full detail read stores a plan without one and the next head would
   * "adopt" the same token and repaint an unchanged frame. A detail whose overlay carries exactly the token this
   * identity's head already confirmed at the same revision matches that head, so it is stored with it. A token no head
   * has confirmed (the first read of a plan, or a new declaration) is stored without one until a head confirms it.
   */
  const confirmedTokens = new Map<string, { identity: string; revision: number; cleanup: number; token: string }>();
  const withConfirmedToken = (key: string, result: DetailResult): DetailResult => {
    const confirmed = confirmedTokens.get(key), token = result.ok ? result.detail.intent?.token : undefined;
    return result.ok && confirmed && token != null && confirmed.identity === deps.list().identity && confirmed.token === token && confirmed.revision === result.detail.revision &&
      confirmed.cleanup === (result.plan.cleanup?.revision ?? 0) && result.plan.delegationToken !== token ? { ...result, plan: { ...result.plan, delegationToken: token } } : result;
  };
  const wantsRelations = () => asksOverlays && deps.list().health?.planRelations === 1;
  const headPlans = (relations: boolean) => {
    const selected = deps.opened();
    if (!relations) return selected;
    return [...new Map([...selected, ...deps.shown().filter(p => details.get(p.key)?.value.state === 'ready')].map(p => [p.key, p])).values()];
  };
  /** Checks the heads of the open plans after refresh `refresh` was accepted; a moved one is read in full. */
  function refreshHeads(refresh: number, relations = wantsRelations()) {
    if (!deps.list().read || document.visibilityState === 'hidden') return;
    const generation = cacheGeneration, id = deps.list().identity;
    for (const p of headPlans(relations)) {
      // A plan key alone cannot distinguish leaving and reopening the same inbox task.
      const { key, visit } = deps.reading();
      const sameReading = () => { const now = deps.reading(); return now.key === key && (!visit || now.visit === visit); };
      const current = () => !disposed && refresh === deps.list().refresh && generation === cacheGeneration && id === deps.list().identity && sameReading() && document.visibilityState !== 'hidden' && headPlans(relations).some(n => n.key === p.key);
      const previous = headReads.get(p.key);
      if (previous?.reading === key && previous.current()) { previous.queued = true; continue; }
      const pending = { reading: key, queued: false, current };
      const before = details.get(p.key);
      headReads.set(p.key, pending);
      const intent = delegationVersion(asksOverlays, deps.list().health);
      void readPlanHead({
        ...deps.service(current),
        // Preserve the coalesced poll. A busy head it already overtook must
        // not spend another request ahead of it. Ordinary successes still
        // use the existing result checks below.
        canRetryRead: () => !pending.queued,
      }, p, intent, true, relations).then(result => {
        if (!current() || headReads.get(p.key) !== pending || relations && pending.queued) return;
        const cached = details.get(p.key), { read, identity } = deps.list();
        const sameIdentity = result.ok && result.envelope.storeId === read?.storeId && result.envelope.binding.sourceId === read.binding.sourceId && result.envelope.binding.verified === read.binding.verified;
        if (result.ok && sameIdentity) {
          // A queued poll is demand for another read, not evidence this success is stale.
          // Never roll back newer detail (or revive a failure that overtook this head).
          if (cached && (result.plan.revision < Math.max(cached.revision, cached.requested) ||
            (cached !== before && cached.value.state === 'error') ||
            (result.plan.cleanup?.revision ?? 0) < Math.max(cached.cleanup, cached.requestedCleanup))) return;
          // Every current head that asks for the overlay is the latest word on this plan's token, whatever it
          // does to the cached detail below: remember it (or forget it when the overlay is gone) before any early return.
          if (intent) {
            const headToken = result.plan.delegationToken;
            if (headToken != null) confirmedTokens.set(p.key, { identity, revision: result.plan.revision, cleanup: result.plan.cleanup?.revision ?? 0, token: headToken });
            else confirmedTokens.delete(p.key);
          }
          // At the same revision, a head can still retire a declaration. Search polls do not
          // refresh the list token. Adopt only the overlay, never the head's partial task page;
          // keep complete detail/timing, and never overwrite a detail read that overtook us.
          if ((intent || relations) && cached?.value.state === 'ready' && cached.result?.ok &&
            result.plan.revision === cached.revision && (result.plan.cleanup?.revision ?? 0) === cached.cleanup) {
            if (cached !== before || cached.refreshing) {
              // That detail may have been stored under a token this head has since replaced (it landed after this head was
              // sent). Never leave it showing as current: drop the stored token so it reads stale until a head matches it.
              const stored = cached.result.plan.delegationToken;
              if (intent && stored != null && stored !== result.plan.delegationToken) {
                cached.result = { ...cached.result, plan: { ...cached.result.plan, delegationToken: undefined } };
                deps.changed();
              }
              return;
            }
            const token = intent ? result.plan.delegationToken : cached.result.plan.delegationToken;
            const listed = read?.plans.find(n => n.key === p.key && n.revision === cached.revision && (n.cleanup?.revision ?? 0) === cached.cleanup);
            if (listed && listed.delegationToken !== token) deps.adoptToken(listed, token);
            const previousRelations = cached.value.value.relations;
            const nextRelations = relations ? checkedRelations(result.relations ?? null, cached.value.value.items) : previousRelations;
            const sameOverlay = !intent || JSON.stringify(cached.value.value.intent) === JSON.stringify(result.intent);
            const sameRelations = previousRelations === nextRelations || !!previousRelations?.token && previousRelations.token === nextRelations?.token;
            const sameToken = !intent || cached.result.plan.delegationToken === token;
            if (sameOverlay && sameRelations && sameToken) return;
            const detail = sameOverlay && sameRelations ? cached.value.value :
              { ...cached.value.value, ...(intent ? { intent: result.intent } : {}), ...(relations ? { relations: nextRelations } : {}) };
            details.set(p.key, { ...cached, requestedToken: cached.requestedToken === undefined ? undefined : token,
              value: { state: 'ready', value: detail }, result: { ...cached.result, plan: { ...cached.result.plan, delegationToken: token }, detail } });
            // A list-backed reading already used this token to render the same overlay.
            // Remember its confirmation without repainting; token-free readings still
            // need to paint when the head makes an overlay usable.
            if (!sameOverlay || !sameRelations || !listed || listed.delegationToken !== token || p.delegationToken !== token) deps.changed();
            return;
          }
          // Unchanged heads leave the detail, its timing anchors and DOM untouched.
          load([result.plan]);
        } else {
          if (pending.queued || cached !== before) return;
          const failure: ReadFailure = result.ok ? { kind: 'invalid', code: 'CONTRACT', message: 'The reading identity changed.' } : result.failure;
          details.set(p.key, { revision: p.revision, requested: p.revision, cleanup: p.cleanup?.revision ?? 0, requestedCleanup: p.cleanup?.revision ?? 0, captureEnabled: read?.captureEnabled, generation, listRead: deps.list().serial, value: { state: 'error', failure } });
          deps.changed();
        }
      }).finally(() => {
        if (headReads.get(p.key) !== pending) return;
        headReads.delete(p.key);
        // One follow-up for any number of refreshes that overtook this reply.
        // Current successes can advance detail first; queued failures never paint.
        if (pending.queued && current()) refreshHeads(refresh, relations);
      });
    }
  }

  function adoptRelations(observed: RelationFreshness) {
    const cached = details.get(observed.key);
    if (!wantsRelations() || !cached || cached.captureEnabled !== deps.list().read?.captureEnabled || cached.revision !== observed.revision ||
      cached.cleanup !== observed.cleanupRev || !deps.shown().some(p => p.key === observed.key)) return;
    if (cached.value.state === 'loading' || cached.refreshing) {
      cached.fresherRelations = observed;
      if (cached.value.state === 'loading') return;
    }
    if (!cached.result) return;
    const result = withFreshRelations(cached.result, observed);
    if (!result.ok || result === cached.result) return;
    const value = { state: 'ready', value: result.detail } as const;
    // Keep a pending refresh's exact entry so its late result is still fenced by this observation.
    if (cached.refreshing) { cached.result = result; cached.value = value; }
    else details.set(observed.key, { ...cached, result, value });
    deps.changed();
  }

  /** Starts the reads the shown plans still need; `force` reads again whatever is held. */
  function load(plans: PlanView[], force = false) {
    // A hidden frame starts no detail read; becoming visible repaints and reads (visibilitychange).
    if (document.visibilityState === 'hidden') { if (plans.length) detailsDeferred = true; return; }
    for (const p of plans) {
      const cached = details.get(p.key);
      const cleanupRev = p.cleanup?.revision ?? 0;
      const { read, identity: id, serial } = deps.list();
      const captureEnabled = read?.captureEnabled;
      const token = asksOverlays ? p.delegationToken : undefined;
      if (!force && cached && cached.captureEnabled === captureEnabled && (cached.revision === p.revision || cached.requested === p.revision) && (cached.cleanup === cleanupRev || cached.requestedCleanup === cleanupRev) && cached.value.state !== 'error') {
        const shown = cached.value.state === 'ready' ? cached.value.value.intent?.token : undefined;
        if (cached.requestedToken === token || (token != null && shown === token) || cached.refreshing || cached.tokenRead === serial) continue;
        refreshIntent(p, cached, token);
        continue;
      }
      if (cached && cached.value.state === 'loading') continue;
      if (!force && cached && cached.value.state === 'error' && cached.revision === p.revision && cached.requestedCleanup === cleanupRev && cached.listRead === serial) continue;
      const historical = cached?.generation === cacheGeneration ? cached.result?.snapshot ?? cached.historical : undefined;
      const pending: Entry = { revision: p.revision, requested: p.revision, cleanup: cleanupRev, requestedCleanup: cleanupRev, captureEnabled, generation: cacheGeneration, historical, value: { state: 'loading' }, requestedToken: token };
      details.set(p.key, pending);
      const generation = cacheGeneration;
      // Same generation and still this exact pending entry (an evicted read cannot repopulate the cache).
      const own = () => !disposed && id === deps.list().identity && generation === cacheGeneration && details.get(p.key) === pending;
      detailQueue = detailQueue.then(async () => {
        if (!own()) return;
        let result = await readDetail(deps.service(own), p, undefined, undefined, delegationVersion(asksOverlays, deps.list().health), asksOverlays && deps.list().health?.reportedDurations === 1, wantsRelations());
        if (!own()) return;
        // A capture toggle can overtake a queued/held detail read at the same plan revision.
        if (captureEnabled !== deps.list().read?.captureEnabled) { details.delete(p.key); deps.changed(); return; }
        if (result.snapshot && !matchesSnapshot(deps.list().read, result.snapshot, p)) result = { ok: false, snapshot: null, cause: { kind: 'identity-contract' }, failure: { kind: 'invalid', code: 'CONTRACT', message: 'The detail reading identity was refused.' } };
        result = withConfirmedToken(p.key, withFreshRelations(result, pending.fresherRelations));
        const common = { requested: p.revision, requestedCleanup: cleanupRev, captureEnabled, generation, result, historical, requestedToken: token };
        details.set(p.key, result.ok ? { ...common, revision: result.detail.revision, cleanup: result.plan.cleanup?.revision ?? 0, value: { state: 'ready', value: result.detail } } : { ...common, revision: p.revision, cleanup: cleanupRev, value: { state: 'error', failure: result.failure }, listRead: deps.list().serial });
        deps.changed();
      });
    }
  }

  /**
   * Only the list's waiting-delegation token changed (declaration, reservation, cancel or
   * invalidation never advance the progress revision): re-read the detail on the same queue,
   * keeping the ready detail painted. A failure keeps it too, without a note (token mismatch).
   */
  function refreshIntent(p: PlanView, cached: Entry, token: DelegationToken) {
    const pending: Entry = { ...cached, refreshing: { token }, tokenRead: undefined, fresherRelations: undefined };
    details.set(p.key, pending);
    const id = deps.list().identity, generation = cacheGeneration, captureEnabled = cached.captureEnabled;
    const own = () => !disposed && id === deps.list().identity && generation === cacheGeneration && details.get(p.key) === pending;
    detailQueue = detailQueue.then(async () => {
      if (!own()) return;
      let result = await readDetail(deps.service(own), p, undefined, undefined, delegationVersion(asksOverlays, deps.list().health), asksOverlays && deps.list().health?.reportedDurations === 1, wantsRelations());
      if (!own()) return;
      if (captureEnabled !== deps.list().read?.captureEnabled) { details.delete(p.key); deps.changed(); return; }
      if (result.snapshot && !matchesSnapshot(deps.list().read, result.snapshot, p)) result = { ok: false, snapshot: null, cause: { kind: 'identity-contract' }, failure: { kind: 'invalid', code: 'CONTRACT', message: 'The detail reading identity was refused.' } };
      result = withConfirmedToken(p.key, withFreshRelations(result, pending.fresherRelations));
      if (result.ok) details.set(p.key, { requested: p.revision, requestedCleanup: pending.requestedCleanup, captureEnabled, generation, result, historical: pending.historical, requestedToken: token, revision: result.detail.revision, cleanup: result.plan.cleanup?.revision ?? 0, value: { state: 'ready', value: result.detail } });
      else details.set(p.key, { ...pending, refreshing: undefined, tokenRead: deps.list().serial });
      deps.changed();
    });
  }

  return {
    /** Changes whenever reads in flight are retired. */
    get generation() { return cacheGeneration; },
    get size() { return details.size; },
    value: (p: PlanView) => details.get(p.key)?.value ?? null,
    /** The last read of this plan, whatever revision it returned, and whether it is still the held one. */
    held(p: PlanView) {
      const c = details.get(p.key), generation = cacheGeneration, result = c?.result;
      return result ? { result, current: () => details.get(p.key) === c && c?.result === result && generation === cacheGeneration } : null;
    },
    /** The last read started for, or returning, the listed revision under the current capture state, with an earlier first page for a failed one. */
    settled(p: PlanView) {
      const c = details.get(p.key);
      if (!c?.result || c.captureEnabled !== deps.list().read?.captureEnabled || c.requested !== p.revision && c.revision !== p.revision) return null;
      // Complete matching cached reads remain reusable; degraded snapshots cannot cross a
      // retired reading generation (including leaving and returning to the same selection).
      return { result: c.result, historical: c.generation === cacheGeneration ? c.result.snapshot ?? c.historical : undefined };
    },
    /** Any of these plans has a failed detail or token refresh, which the next paint retries. */
    failed: (plans: PlanView[]) => plans.some(p => { const d = details.get(p.key); return d?.value.state === 'error' || d?.tokenRead !== undefined; }),
    load, refreshHeads, adoptRelations, trim, retire,
    /** Keeps only these plans; a dropped read in flight cannot return. */
    retain(keep: ReadonlySet<string>) { for (const k of details.keys()) if (!keep.has(k)) details.delete(k); },
    clear() { details.clear(); confirmedTokens.clear(); },
    /** The same store through another service version: what the heads confirmed still holds. */
    clearDetails() { details.clear(); },
    hide: retireHiddenDetails,
    /** Whether hiding held back a read; the caller repaints, which starts it. */
    resume() { const due = detailsDeferred; detailsDeferred = false; return due; },
    dispose() { disposed = true; },
  };
}
