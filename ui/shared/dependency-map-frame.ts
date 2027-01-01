// The production frame of a plan's map on the board and the rail: reads the picture, owns the layout, the
// controller and the view, and measures the attached canvas.
import type { RunRequest } from '../../shared/subagent-runs.ts';
import type { ViewContext } from './view-context.ts';
import { assignmentStates, sessionAgents } from './assignment-state.ts';
import type { Census } from './census.ts';
import { el, elapsedLabel, recordedLabel, testid } from './components.ts';
import { revealCurrentTask } from './task-rows.ts';
import { mapAttribution, type MapTaskAttribution } from './dependency-map-attribution.ts';
import { BASE_WIDTH, MapArrangement } from './dependency-map-arrange.ts';
import { mapCoarsePointer, mapFraming, mapRoom, OUTLINE_FIRST, pointerHint, type MapInteractionBinding, type MapMeasure } from './dependency-map-canvas.ts';
import { COPY } from './dependency-map-copy.ts';
import { CARD_METRICS, mapMotionPermitted } from './dependency-map-drawing.ts';
import { DependencyMapInteraction, type MapInteractionEvent, type MapInteractionState } from './dependency-map-interaction.ts';
import { DependencyMapLayout, type MapLayout } from './dependency-map-layout.ts';
import { firstSight } from './dependency-map-sight.ts';
import type { SuppliedMapRenderer } from './dependency-map-supplied.ts';
import { createSuppliedMapFrame } from './dependency-map-supplied-frame.ts';
import type { MapMoment, ReplayCamera } from './dependency-map-reading.ts';
import { createDependencyMapView } from './dependency-map-view.ts';
import { DependencyMap, mapReadingKey, type MapClaim, type MapPicture, type MapSnapshot } from './dependency-map.ts';
import { resolveLanguage } from './i18n.ts';
import { canOpen, coverageFor } from './live.ts';
import { latestLine } from './latest-call.ts';
import { itemNeedsYou, type InboxRowView, type PlanView } from './model.ts';
import { replyBox } from './reply-box.ts';
import { registerBeadsMap } from './beads-map-view.ts';
import { registerChangeMap } from './openspec-map-view.ts';
import { registerFilePlanMap } from './project-plans-file-view.ts';
import { registerMiniMap } from './project-plans-visuals.ts';
import { mapMini } from './map-mini.ts';
import { doneSpanLabel } from './reported-durations-view.ts';
import type { RunsPanel } from './runs.ts';

/** What one production frame paints into its map host this turn. */
export interface MapFramePaint {
  viewSwitch?: HTMLElement;
  plan: PlanView;
  /** The frame's reading scope: board filters/search run, or `rail:<selected session>`. Never the board's host session. */
  scope: string;
  /** This surface's ONE existing run visit (board: the plan's coordinator; rail: the selected session), or null. */
  runs: { request: RunRequest; panel: RunsPanel | null } | null;
  census: Census;
  /** Drawn under the canvas, with the selected task's details beside it (or in its place, in a narrow frame). */
  strip?: HTMLElement | null;
  /** There is no timeline yet, and one of the next reports brings it: the plan is laid out for the room that it will leave. */
  awaits?: boolean;
  /** The plan at an earlier time. `showMoment` changes it without a paint; the next paint says it again. */
  moment?: MapMoment | null;
  /** The task whose answer box is open in Needs you (`rowKey`). */
  answering?: string | null;
}
/**
 * One production map frame (board or rail): the frame-local snapshot coordinator, full-plan layout
 * cache, interaction controller and view, all outside the replaced root. The owner calls `sync` on
 * every paint with its reading plan (so explicit list targets belong to the right reading), `paint`
 * only while its Map view is shown, and forwards its controller hooks. Graph reads start only while
 * Map is shown and the frame is visible; leaving Map pauses them. Nothing is stored.
 */
export interface MapFrame<U> {
  /** Every paint. `shown`: this frame's Map view is the one painted now. */
  sync: (vc: ViewContext<U>, plan: PlanView | null, scope: string, shown: boolean) => void;
  /** The user activated Map (call before the UI change, so focus ownership is the activated control's). */
  enter: (task?: string) => void;
  /** The user left Map without a list reveal (tab or switch). */
  leave: (reveal?: boolean) => void;
  /** Explicit list task focus/reveal or pointer selection in this frame's canonical list. */
  listTargets: (article: HTMLElement) => void;
  /** Explicit task reveal from another control in this reading. `focus`: its card takes the keyboard focus too. */
  revealTask: (id: string, focus?: boolean) => boolean;
  paint: (host: HTMLElement, vc: ViewContext<U>, input: MapFramePaint) => { snapshot: MapSnapshot; selected: string | null };
  /** Shows the painted plan at an earlier time, or as it is now (null), in place. False: nothing painted to change. */
  showMoment: (moment: MapMoment | null) => boolean;
  /** One message in the map's live region, for a press beside the map that changed what it shows. */
  say: (text: string) => void;
  /** Leads the view while a replay plays. */
  readonly camera: ReplayCamera;
  /** `listFocus`: the frame's List control (rail switch / board Progress tab), when nothing else took focus. */
  afterPaint: (root: HTMLElement, vc: ViewContext<U>, plan: PlanView | null, listFocus: (root: HTMLElement) => HTMLElement | null) => void;
  /**
   * Existing successful-refresh cadence: re-pin an unsettled map. Present only while this frame's Map
   * is shown (a painted frame, so its host is ready); otherwise undefined, so the owner's optional
   * `refreshed` hook is skipped entirely, including refreshes that start before the host is ready.
   */
  readonly refreshed: ((vc: ViewContext<U>) => void) | undefined;
  /** A new reading the identity key cannot see (rail session A → B → A): forget everything. */
  resetReading: () => void;
  retire: (reason: 'reset' | 'hidden' | 'dispose') => void;
}
/** A frame of its own, made on first use. */
function lazyMap(hostId: string): SuppliedMapRenderer {
  let frame: SuppliedMapRenderer | null = null;
  return { draw: model => (frame ??= createSuppliedMapFrame(hostId)).draw(model), open: id => frame?.open(id) ?? false, close: () => frame?.close() ?? false, hide: () => frame?.hide(), forget: () => frame?.forget(), refreshed: () => frame?.refreshed() };
}
const changeMap = lazyMap('openspec-map-canvas'), beadsMap = lazyMap('beads-map-canvas'), filePlanMap = lazyMap('file-plan-map-canvas');

/** `chosen`: the reader chose a task on the map itself (a card, a link in the details, a key), whether or not it was the selected one. */
export function createMapFrame<U>(frame: 'board' | 'rail', showList: (vc: ViewContext<U>) => void, chosen?: (vc: ViewContext<U>) => void): MapFrame<U> {
  // A surface that carries a plan's map (the rail, the board) draws the maps of the other planning tools' plans too.
  registerChangeMap(changeMap);
  registerBeadsMap(beadsMap);
  registerFilePlanMap(filePlanMap);
  registerMiniMap(mapMini);
  const view = createDependencyMapView(), geometry = new DependencyMapLayout();
  let latest: ViewContext<U> | null = null, painting = false, shown = false;
  // Measured canvas, kept across root replacement.
  const UNMEASURED: MapMeasure = { width: 0, height: 0, room: 0 };
  let measured = UNMEASURED;
  let lastGraph: MapPicture['graph'] | null = null, base: MapLayout | null = null, drawn: MapLayout | null = null;
  const arrangement = new MapArrangement(true);
  let measurementFrame = 0;
  const measureCanvas = () => {
    const now = view.measure();
    if (!now || now.width === measured.width && now.height === measured.height && now.room === measured.room && now.foot === measured.foot) return;
    const taller = now.width === measured.width, held = taller && ((now.taken ?? 0) !== (measured.taken ?? 0) || (now.foot ?? 0) !== (measured.foot ?? 0));
    measured = now;
    // A canvas that only grew or shrank below keeps its cards: the viewport moves in place, without a second paint of the whole plan.
    if (taller && drawn && base && latest && arrangement.arrange(base, mapRoom(now, mapCoarsePointer(latest.device))) === drawn && interaction.resize(now, held)) {
      view.command({ type: 'viewport', transform: interaction.value.transform });
      return;
    }
    latest?.invalidate();
  };
  // A host can reveal an already-sized iframe without firing a window resize in the guest.
  // Measure the attached canvas itself; defer observer-driven repaints out of observer delivery.
  const canvasObserver = typeof ResizeObserver === 'function' ? new ResizeObserver(() => {
    if (!measurementFrame) measurementFrame = requestAnimationFrame(() => { measurementFrame = 0; measureCanvas(); });
  }) : null;
  // The size it is first seen in may not have been measured yet: the map is arranged for that one before it counts as seen.
  const sight = firstSight(() => {
    measureCanvas();
    if (base && latest) arrangement.arrange(base, mapRoom(measured, mapCoarsePointer(latest.device)));
    const seen = arrangement.see();
    if (seen) interaction.settle();
    return seen;
  });
  const stopMeasuring = () => {
    canvasObserver?.disconnect(); sight.pause();
    if (measurementFrame) cancelAnimationFrame(measurementFrame);
    measurementFrame = 0;
  };
  // The replay's view: one move at a time, without zooming, until the reader takes over.
  let gliding = 0;
  const glide = (to: MapInteractionState['transform'] | null, ms: number, done: () => void = () => {}) => {
    cancelAnimationFrame(gliding); gliding = 0;
    if (!to) return done();
    const from = interaction.value.transform;
    if (!(ms > 0) || document.visibilityState === 'hidden') { interaction.steer(to); return done(); }
    let start: number | null = null;
    const step = (now: number) => {
      gliding = 0; start ??= now;
      const t = Math.min(1, (now - start) / ms), part = t * t * (3 - 2 * t);
      if (!interaction.steer({ zoom: from.zoom, x: from.x + (to.x - from.x) * part, y: from.y + (to.y - from.y) * part })) return;
      if (t < 1) gliding = requestAnimationFrame(step); else done();
    };
    gliding = requestAnimationFrame(step);
  };
  const camera: ReplayCamera = {
    // A way back that is still under way stops here; the place it leads to is kept.
    begin() { cancelAnimationFrame(gliding); gliding = 0; if (shown) interaction.beginTour(); },
    moves: groups => interaction.movesFor(groups),
    show(ids, ms) { if (interaction.touring) glide(interaction.viewFor(ids), ms); },
    release() { interaction.releaseTour(); },
    home(ms) { if (interaction.touring) glide(interaction.home, ms, () => interaction.endTour()); },
  };
  // View as list: reveal the map's selected task once in the canonical list of the same reading.
  let reveal: { id: string | null; identity: string | null } | null = null;
  let listTransition: { frame: number; bridge: HTMLElement; tabIndex: string | null } | null = null;
  function cancelListTransition() {
    const pending = listTransition;
    if (!pending) return;
    listTransition = null;
    cancelAnimationFrame(pending.frame);
    if (pending.tabIndex === null) pending.bridge.removeAttribute('tabindex');
    else pending.bridge.setAttribute('tabindex', pending.tabIndex);
  }
  const interaction = new DependencyMapInteraction(command => {
    view.command(command);
    if (command.type === 'selection' && !painting) latest?.setUi({});
    if (command.type === 'filters') { latest?.reading?.set({ status: command.status }); if (!painting) latest?.setUi({}); }
    if (command.type === 'list' && latest) {
      cancelListTransition();
      view.clearAnnouncements(); reveal = { id: command.id, identity: interaction.value.identity };
      const bridge = document.getElementById('root');
      const active = document.activeElement;
      if (frame !== 'rail' || !bridge || !document.hasFocus() || !active?.closest('[data-testid="plan-view-list"],[data-testid="map-list"]')) { showList(latest); return; }
      // The rail replaces the focused opener's ancestors. Orca processes their removal
      // before queued focus events and silently recovers to the new row, swallowing its
      // native name. Leave that subtree through the persistent guest container first.
      // Cross a painted frame: one rAF still runs before paint, and setUi renders in a
      // microtask. This is a DOM/accessibility lifetime boundary, not a speech timer.
      const request = reveal;
      const pending = { frame: 0, bridge, tabIndex: bridge.getAttribute('tabindex') };
      listTransition = pending;
      bridge.tabIndex = -1;
      bridge.focus({ preventScroll: true });
      pending.frame = requestAnimationFrame(() => {
        if (listTransition !== pending) return;
        pending.frame = requestAnimationFrame(() => {
          if (listTransition !== pending) return;
          const current = latest && shown && reveal === request && request.identity === interaction.value.identity && bridge.isConnected && document.hasFocus() && document.activeElement === bridge;
          if (current) showList(latest!);
          else if (reveal === request) reveal = null;
          cancelListTransition();
        });
      });
    }
  });
  const press = (event: MapInteractionEvent) => {
    const before = interaction.value.selected, done = interaction.dispatch(event), now = interaction.value.selected;
    if (latest && now !== null && (event.type === 'select' || event.type === 'relation' || event.type === 'key' && now !== before)) chosen?.(latest);
    return done;
  };
  const binding: MapInteractionBinding = { state: () => interaction.value, dispatch: press, focusOwner: owns => interaction.focusOwner(owns) };
  const map = new DependencyMap(current => latest!.service(current), () => latest?.invalidate());
  const claimOf = (vc: ViewContext<U>, plan: PlanView, scope: string): MapClaim => ({
    account: vc.ctx.connection?.account ?? '', scope, read: vc.read!, plan, detail: vc.detailResult(plan), health: vc.health,
    refreshSerial: vc.refreshSerial, active: shown, visible: document.visibilityState !== 'hidden', failure: vc.failure,
  });
  /** The selected task whose answer box was painted last: it stays while it holds an unsent answer, also once the task waits no more. */
  let answered: { plan: string; task: string; rowKey: string } | null = null;
  /** The waiting row of the selected task, unless its box is open in Needs you: a task has at most one on screen. */
  function answerRow(vc: ViewContext<U>, { plan, answering }: MapFramePaint, task: string | null): InboxRowView | null {
    const { reply } = vc.env;
    if (!reply) return null;
    const listed = task && vc.inbox?.model.needsYou.find(r => r.planKey === plan.key && r.task.id === task) || null;
    if (listed) answered = { plan: plan.key, task: listed.task.id, rowKey: listed.rowKey };
    else if (answered?.task !== task || answered?.plan !== plan.key) answered = null;
    if (answered && answered.rowKey === answering) answered = null;
    const kept = reply.kept(answered?.rowKey ?? null, 'map');
    return answered && (listed ?? kept);
  }
  const closeAnswer = (vc: ViewContext<U>) => { vc.env.reply?.kept(null, 'map'); answered = null; };
  let graphKey: string | null = null;
  const forget = (forgetGraph = true) => { cancelListTransition(); view.clearAnnouncements(); view.clearHelp(); if (forgetGraph) { map.reset(); graphKey = null; } geometry.clear(); arrangement.clear(); sight.forget(); interaction.reset(); base = lastGraph = null; measured = UNMEASURED; reveal = null; };
  addEventListener('resize', () => { if (shown) latest?.invalidate(); });
  // Without a host device hint the coarse presentation follows the pointer media query; repaint when it
  // changes (a hint change already repaints through the ready context).
  globalThis.matchMedia?.('(pointer: coarse)').addEventListener?.('change', () => { if (shown && !pointerHint(latest?.device)) latest?.invalidate(); });
  // Hidden retirement leaves a ready picture but retires its pin and interaction.
  // Resume on the existing visible refresh cadence, then stop once active/current.
  // Unavailable pictures do not acquire a perpetual refresh-driven repaint.
  const repin = (vc: ViewContext<U>) => {
    const s = map.value;
    if (shown && document.visibilityState !== 'hidden' && (!interaction.value.active || (s.state === 'ready' && !s.current) || s.state === 'loading' || s.state === 'updating' || s.state === 'error')) vc.invalidate();
  };
  return {
    sync(vc, plan, scope, want) {
      latest = vc;
      if (!plan || !vc.read) { shown = false; closeAnswer(vc); forget(); return; }
      shown = want;
      const claim = claimOf(vc, plan, scope);
      const nextGraphKey = mapReadingKey(claim);
      const identity = mapReadingKey(claim, true);
      // Layout retains survivor columns by task ID, so every reading-owned cache
      // must retire together at the full identity boundary, not just interaction.
      if (identity !== interaction.value.identity) forget(nextGraphKey !== graphKey);
      graphKey = nextGraphKey;
      interaction.identify(identity);
      if (want && !interaction.value.active) interaction.enter(false);
      if (!want) { closeAnswer(vc); view.revokeMotion(); view.clearAnnouncements(); view.clearHelp(); if (interaction.value.active) interaction.leave(); map.pause(); }
    },
    enter(task) {
      cancelListTransition(); reveal = null;
      if (task !== undefined) interaction.listTarget(task);
      interaction.enter(document.hasFocus());
    },
    leave(revealTarget = false) { cancelListTransition(); reveal = null; view.revokeMotion(); view.clearAnnouncements(); view.clearHelp(); interaction.leave(revealTarget); },
    revealTask(id, focus = false) {
      if (!shown || !latest || !map.value.current) return false;
      interaction.listTarget(id);
      interaction.enter(focus && document.hasFocus());
      latest.setUi({});
      return true;
    },
    listTargets(article) {
      article.addEventListener('pointerdown', e => { const row = (e.target as Element).closest<HTMLElement>('li[data-testid^="item-"]'); if (row) interaction.listTarget(row.dataset.testid!.slice(5)); });
      article.addEventListener('focusin', e => { const row = e.target as HTMLElement; if (row.matches('li[data-nav-target][data-testid^="item-"]')) interaction.listTarget(row.dataset.testid!.slice(5)); });
    },
    paint(host, vc, input) {
      latest = vc;
      map.reconcile(claimOf(vc, input.plan, input.scope));
      const snapshot = map.value;
      const attribution: ReadonlyMap<string, MapTaskAttribution> = input.runs ? mapAttribution({ snapshot, request: input.runs.request, runs: input.runs.panel, census: input.census, liveSeq: vc.live.seq ?? 0 }) : new Map();
      const graph = snapshot.picture?.graph ?? null, coarse = mapCoarsePointer(vc.device);
      // Same graph: same steps. The arrangement moves cards only when the plan or the frame's shape changes.
      if (graph !== lastGraph || !base) base = graph && innerWidth > 0 ? geometry.compute(graph.items, CARD_METRICS, BASE_WIDTH) : null;
      lastGraph = graph;
      const layout = drawn = base && arrangement.arrange(base, mapRoom(measured, coarse));
      if (layout && snapshot.picture && measured.width > 0 && measured.height > 0) {
        painting = true;
        try {
          const { detail: { items, relations }, plan: { revision } } = snapshot.picture.detail, preview = vc.reading?.preview, guidance = snapshot.current && snapshot.picture.detail.plan.lifecycle === 'active';
          interaction.showing(input.moment ?? null);
          interaction.reconcile({
            identity: mapReadingKey(claimOf(vc, input.plan, input.scope), true), layout, items, current: snapshot.current, seen: arrangement.seen, guidance,
            assumed: guidance && preview && preview.revision === revision && preview.token === relations?.token ? preview.selected : [],
            working: guidance ? items.filter(n => n.kind === 'task' && n.status === 'working').map(n => n.id) : [],
            needsYou: guidance && snapshot.picture.detail.plan.sourceId === vc.env.boundSource ? items.filter(n => itemNeedsYou(snapshot.picture!.detail.plan, n)).map(n => n.id) : [],
            ready: guidance ? [...snapshot.picture.facts.tasks].filter(([, f]) => f.group === 'ready').map(([id]) => id) : [],
            status: vc.reading?.status ?? 'all', viewport: measured, ...mapFraming(layout, measured.width, coarse),
          });
        } finally { painting = false; }
      }
      const state = interaction.value;
      const assignmentLines = snapshot.current && snapshot.picture
        ? assignmentStates(input.plan, snapshot.picture.detail.detail, vc.env) : null;
      const latestOf = (id: string) => {
        const line = assignmentLines?.get(id), proof = attribution.get(id);
        // With proof from the run records the details already name the session; otherwise the line brings its assignment.
        if (proof?.live.proven) {
          const child = proof.live.kind === 'active' && proof.assignment?.childSessionId, census = input.census;
          return child && census.state === 'ready' && census.rows.some(r => r.id === child && !r.archived)
            ? latestLine({ project: census.project.id, session: child }, vc.env) : null;
        }
        return line?.running ? latestLine(line.running, vc.env, line.text) : null;
      };
      // The tasks with a time the store can prove, found once for all cards.
      const timed = snapshot.current ? snapshot.picture?.detail.detail : null;
      const known = timed && new Map(timed.items.filter(i => i.status === 'working' ? !!timed.timing?.[i.id] : i.status === 'done' && timed.reportedDurations?.doneMs.has(i.id)).map(i => [i.id, i]));
      const agents = snapshot.current && snapshot.picture ? sessionAgents(input.plan, snapshot.picture.detail.detail, vc.env) : null;
      // The task has left the plan, so another card was chosen for the reader and the box goes: its words are offered first.
      if (answered && answered.plan === input.plan.key && layout && !layout.positions.has(answered.task)) vc.env.reply?.offer(answered.rowKey);
      const waiting = answerRow(vc, input, state.selected);
      host.dataset.canvasWidth = String(measured.width);
      view.render(host, {
        reading: vc.env.view.fresh ? vc.reading ?? undefined : undefined,
        assignmentLine: id => assignmentLines?.get(id) ?? null,
        sessionAgent: session => agents?.get(session) ?? null,
        // Only a time the store can prove: no "unknown" on a card.
        time: id => {
          const ready = snapshot.current ? snapshot.picture?.detail : null, item = known?.get(id);
          const label = item && (elapsedLabel(ready!.plan, item, ready!.detail, vc.env) ?? doneSpanLabel(item, ready!.detail, vc.env.locale));
          return label && label.dataset.kind !== 'unknown' ? label : null;
        },
        latest: latestOf,
        answer: id => waiting && waiting.task.id === id ? replyBox(waiting, vc.env) : null,
        answeredElsewhere: id => !!input.answering && !!vc.env.reply && !!vc.inbox?.model.needsYou.some(row => row.rowKey === input.answering && row.planKey === input.plan.key && row.task.id === id),
        viewSwitch: input.viewSwitch,
        sessionAction: id => {
          const env = vc.env;
          if (!id || !env.openSession || !canOpen(input.plan.sourceId, env.boundSource, coverageFor(id, input.plan.directory, env.live))) return null;
          const open = testid(el('button', 'ap-map-tool', COPY[resolveLanguage('auto', env.locale)].openSession), 'map-open-session');
          open.type = 'button'; open.onclick = () => env.openSession?.(id);
          return open;
        },
        ...snapshot, language: resolveLanguage('auto', vc.env.locale), childNeedsYou: vc.env.childNeedsYou, attribution, label: snapshot.picture ? recordedLabel(snapshot.picture.detail.plan, vc.env) : undefined, interaction: binding, frame, layout, strip: input.strip, awaits: input.awaits,
        // A large plan is not drawn twice to open it. A hidden frame draws it when it is shown and has a size.
        outline: !!canvasObserver && !(measured.width > 0) && (layout?.order.length ?? 0) > OUTLINE_FIRST,
        moment: input.moment,
        facts: snapshot.picture?.facts ?? null, status: vc.reading?.status ?? 'all', group: state.group, selected: state.selected,
        onSelect: id => press({ type: 'select', id }), onStatus: status => interaction.dispatch({ type: 'filters', status }),
        onGroup: group => interaction.dispatch({ type: 'filters', group }), onRetry: () => { map.pause(); vc.setUi({}); vc.retry(); }, onList: () => { view.clearHelp(); interaction.leave(true); },
        motion: mapMotionPermitted(snapshot, vc.env.view, shown, document.visibilityState !== 'hidden'), coarse,
      });
      return { snapshot, selected: state.selected };
    },
    showMoment: moment => {
      if (!shown || !view.showMoment(moment)) return false;
      interaction.showing(moment);
      return true;
    },
    say: text => { if (shown) view.command({ type: 'announce', text }); },
    camera,
    afterPaint(root, vc, plan, listFocus) {
      latest = vc;
      stopMeasuring();
      if (shown) {
        if (!listTransition) reveal = null; // back on Map, unless an explicit departure is crossing paint
        measureCanvas();
        // The room for the canvas also changes with what stands around it (a strip that grew, a note that opened).
        for (const node of root.querySelectorAll('[data-testid="map-viewport"],.ap-map-room,.ap-map-under')) canvasObserver?.observe(node);
        const canvas = drawn && root.querySelector('[data-testid="map-viewport"]');
        if (canvas) sight.watch(canvas);
        return;
      }
      const r = reveal; if (!r) return;
      const active = document.activeElement, free = document.hasFocus() && (!active || active === document.body || !active.isConnected || active === listFocus(root) || active === document.getElementById('root'));
      // Another reading, a failed list read or focus the reader moved elsewhere retires it (no delayed theft).
      if (!plan || r.identity !== interaction.value.identity || !free || vc.detail(plan)?.state === 'error') { reveal = null; return; }
      if (r.id !== null) {
        const article = [...root.querySelectorAll<HTMLElement>('article.ap-plan[data-reading]')].find(a => a.dataset.testid === `plan-${plan.id}` && a.dataset.source === plan.sourceId);
        if (!article?.querySelector('.ap-tasks[data-complete]')) return; // wait for this reading's complete list
        reveal = null;
        revealCurrentTask(article, plan, r.id, COPY[resolveLanguage('auto', vc.env.locale)].selectedMapTask);
      } else reveal = null;
      // Nothing took focus (no selection, or the row is gone): the frame's List control, never the body.
      const now = document.activeElement;
      if (!now || now === document.body || !now.isConnected || now === document.getElementById('root')) listFocus(root)?.focus({ preventScroll: true });
    },
    refreshed: repin,
    resetReading: forget,
    retire(reason) {
      cancelListTransition(); cancelAnimationFrame(gliding); gliding = 0;
      stopMeasuring();
      view.revokeMotion();
      if (reason === 'dispose') { map.dispose(); view.dispose(); interaction.reset(); shown = false; }
      else if (reason === 'hidden') { view.clearAnnouncements(); view.clearHelp(); map.pause(); interaction.leave(); }
      else forget();
    },
  };
}
