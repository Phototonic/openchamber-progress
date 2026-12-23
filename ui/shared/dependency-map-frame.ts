// The production frame of a plan's map on the board and the rail: reads the picture, owns the layout, the
// controller and the view, and measures the attached canvas.
import type { RunRequest } from '../../shared/subagent-runs.ts';
import type { ViewContext } from './view-context.ts';
import { assignmentStates } from './assignment-state.ts';
import type { Census } from './census.ts';
import { el, recordedLabel, testid } from './components.ts';
import { revealCurrentTask } from './task-rows.ts';
import { mapAttribution, type MapTaskAttribution } from './dependency-map-attribution.ts';
import { mapCoarsePointer, mapFitLimit, mapFrameInset, pointerHint, railRoom, type MapInteractionBinding } from './dependency-map-canvas.ts';
import { COPY } from './dependency-map-copy.ts';
import { CARD_METRICS, mapMotionPermitted } from './dependency-map-drawing.ts';
import { DependencyMapInteraction, MAP_TOUCH } from './dependency-map-interaction.ts';
import { DependencyMapLayout, type MapLayout } from './dependency-map-layout.ts';
import type { SuppliedMapRenderer } from './dependency-map-supplied.ts';
import { createSuppliedMapFrame } from './dependency-map-supplied-frame.ts';
import { MAP_INSPECTOR_DEFAULT_CAP } from './dependency-map-style.ts';
import type { MapMoment } from './dependency-map-reading.ts';
import { createDependencyMapView } from './dependency-map-view.ts';
import { DependencyMap, mapReadingKey, type MapClaim, type MapPicture, type MapSnapshot } from './dependency-map.ts';
import { resolveLanguage } from './i18n.ts';
import { canOpen, coverageFor } from './live.ts';
import { latestLine } from './latest-call.ts';
import { itemNeedsYou, type PlanView } from './model.ts';
import { registerBeadsMap } from './beads-map-view.ts';
import { registerChangeMap } from './openspec-map-view.ts';
import { registerFilePlanMap } from './project-plans-file-view.ts';
import { registerMiniMap } from './project-plans-visuals.ts';
import { mapMini } from './map-mini.ts';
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
  /** The plan at an earlier time. `showMoment` changes it without a paint; the next paint says it again. */
  moment?: MapMoment | null;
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
  /** Explicit task reveal from another control in this reading, without moving keyboard focus. */
  revealTask: (id: string) => boolean;
  paint: (host: HTMLElement, vc: ViewContext<U>, input: MapFramePaint) => { snapshot: MapSnapshot; selected: string | null };
  /** Shows the painted plan at an earlier time, or as it is now (null), in place. False: nothing painted to change. */
  showMoment: (moment: MapMoment | null) => boolean;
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
  return { draw: model => (frame ??= createSuppliedMapFrame(hostId)).draw(model), hide: () => frame?.hide(), forget: () => frame?.forget(), refreshed: () => frame?.refreshed() };
}
const changeMap = lazyMap('openspec-map-canvas'), beadsMap = lazyMap('beads-map-canvas'), filePlanMap = lazyMap('file-plan-map-canvas');

export function createMapFrame<U>(frame: 'board' | 'rail', showList: (vc: ViewContext<U>) => void): MapFrame<U> {
  // A surface that carries a plan's map (the rail, the board) draws the maps of the other planning tools' plans too.
  registerChangeMap(changeMap);
  registerBeadsMap(beadsMap);
  registerFilePlanMap(filePlanMap);
  registerMiniMap(mapMini);
  const view = createDependencyMapView(), geometry = new DependencyMapLayout();
  let latest: ViewContext<U> | null = null, painting = false, shown = false;
  // Measured canvas, kept across root replacement. Until it is measured, a conservative single-card row.
  let canvasWidth = 0, canvasHeight = 400, mapWidth = 0;
  let lastLayout: MapLayout | null = null, lastGraph: MapPicture['graph'] | null = null, packedWidth = 0;
  let awaitingOpeningMeasurement = false;
  let measuredCanvas: {
    viewport: HTMLElement; region: HTMLElement;
    details?: { node: HTMLElement; rail: HTMLElement; trailing: Element[]; footer: HTMLElement | null };
  } | null = null;
  let measurementFrame = 0;
  const measureCanvas = () => {
    if (!measuredCanvas?.viewport.isConnected) return;
    const { viewport, region, details } = measuredCanvas;
    if (details && details.node.getClientRects().length) {
      const { node, rail, trailing, footer } = details;
      // Take the height of the inspector out of the normal flow's end position. The result
      // includes the canvas and everything after the inspector (including an expanded counts
      // note), but not the footer's auto margin or sticky position.
      const end = trailing.findLast(el => el.getClientRects().length)?.getBoundingClientRect().bottom ?? region.getBoundingClientRect().bottom;
      const css = getComputedStyle(rail);
      const inset = parseFloat(footer ? css.rowGap : css.paddingBottom) || 0;
      const occupied = `${Math.ceil(end - node.getBoundingClientRect().height + (document.scrollingElement?.scrollTop ?? 0) + inset)}px`;
      // With no bar, the rail's bottom padding already includes the safe inset and keyboard.
      const room = footer ? railRoom(occupied, `${Math.ceil(footer.getBoundingClientRect().height)}px`) : `100dvh - ${occupied}`;
      const maxHeight = `max(${MAP_INSPECTOR_DEFAULT_CAP}px, ${room})`;
      if (node.style.maxHeight !== maxHeight) node.style.maxHeight = maxHeight;
    }
    const width = viewport.clientWidth, height = viewport.clientHeight, regionWidth = region.clientWidth;
    if (!awaitingOpeningMeasurement && width === canvasWidth && height === canvasHeight && regionWidth === mapWidth) return;
    awaitingOpeningMeasurement = false;
    canvasWidth = width; canvasHeight = height; mapWidth = regionWidth;
    latest?.invalidate();
  };
  // A host can reveal an already-sized iframe without firing a window resize in the guest.
  // Measure the attached canvas itself; defer observer-driven repaints out of observer delivery.
  const canvasObserver = typeof ResizeObserver === 'function' ? new ResizeObserver(() => {
    if (!measurementFrame) measurementFrame = requestAnimationFrame(() => { measurementFrame = 0; measureCanvas(); });
  }) : null;
  const stopMeasuring = () => {
    canvasObserver?.disconnect();
    if (measurementFrame) cancelAnimationFrame(measurementFrame);
    measurementFrame = 0; measuredCanvas = null;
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
  const binding: MapInteractionBinding = { state: () => interaction.value, dispatch: event => interaction.dispatch(event), focusOwner: owns => interaction.focusOwner(owns) };
  const map = new DependencyMap(current => latest!.service(current), () => latest?.invalidate());
  const claimOf = (vc: ViewContext<U>, plan: PlanView, scope: string): MapClaim => ({
    account: vc.ctx.connection?.account ?? '', scope, read: vc.read!, plan, detail: vc.detailResult(plan), health: vc.health,
    refreshSerial: vc.refreshSerial, active: shown, visible: document.visibilityState !== 'hidden', failure: vc.failure,
  });
  let graphKey: string | null = null;
  const forget = (forgetGraph = true) => { cancelListTransition(); view.clearAnnouncements(); view.clearHelp(); if (forgetGraph) { map.reset(); graphKey = null; } geometry.clear(); interaction.reset(); lastLayout = lastGraph = null; packedWidth = 0; canvasWidth = mapWidth = 0; awaitingOpeningMeasurement = false; reveal = null; };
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
      if (!plan || !vc.read) { shown = false; forget(); return; }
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
      if (!want) { view.revokeMotion(); view.clearAnnouncements(); view.clearHelp(); if (interaction.value.active) interaction.leave(); map.pause(); }
    },
    enter(task) {
      cancelListTransition(); reveal = null;
      if (task !== undefined) interaction.listTarget(task);
      interaction.enter(document.hasFocus());
    },
    leave(revealTarget = false) { cancelListTransition(); reveal = null; view.revokeMotion(); view.clearAnnouncements(); view.clearHelp(); interaction.leave(revealTarget); },
    revealTask(id) {
      if (!shown || !latest || !map.value.current) return false;
      interaction.listTarget(id);
      interaction.enter(false);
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
      const graph = snapshot.picture?.graph ?? null, width = canvasWidth || CARD_METRICS.width;
      const coarse = mapCoarsePointer(vc.device);
      // Same graph: reuse the full-plan layout (edgeless packing only re-packs for a new canvas width).
      const reusable = graph === lastGraph && lastLayout && (lastLayout.edges.length > 0 || packedWidth === width);
      const layout = graph && innerWidth > 0 ? reusable ? lastLayout : geometry.compute(graph.items, CARD_METRICS, width) : null;
      // A new edgeless packing changes the content-height frame. Do not consume initial framing
      // (or a list target) with the previous layout's measured height.
      awaitingOpeningMeasurement = !!layout && layout.edges.length === 0 && !interaction.value.initialFramingDone && !reusable;
      lastLayout = layout; lastGraph = graph; packedWidth = width;
      if (layout && snapshot.picture && canvasWidth > 0 && canvasHeight > 0 && !awaitingOpeningMeasurement) {
        painting = true;
        try {
          const items = snapshot.picture.detail.detail.items, guidance = snapshot.current && snapshot.picture.detail.plan.lifecycle === 'active';
          interaction.reconcile({
            identity: mapReadingKey(claimOf(vc, input.plan, input.scope), true), layout, items, current: snapshot.current, guidance,
            working: guidance ? items.filter(n => n.kind === 'task' && n.status === 'working').map(n => n.id) : [],
            needsYou: guidance && snapshot.picture.detail.plan.sourceId === vc.env.boundSource ? items.filter(n => itemNeedsYou(snapshot.picture!.detail.plan, n)).map(n => n.id) : [],
            ready: guidance ? [...snapshot.picture.facts.tasks].filter(([, f]) => f.group === 'ready').map(([id]) => id) : [],
            status: vc.reading?.status ?? 'all', viewport: { width: canvasWidth || CARD_METRICS.width, height: canvasHeight },
            framingMax: mapFitLimit(frame, layout, coarse), framingInset: mapFrameInset(frame, coarse),
            // A coarse pointer frames at full size: 75% card text is too small at arm's length.
            ...(coarse ? { readable: MAP_TOUCH.readable } : {}),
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
      host.dataset.canvasWidth = String(canvasWidth);
      view.render(host, {
        reading: vc.env.view.fresh ? vc.reading ?? undefined : undefined,
        assignmentLine: id => assignmentLines?.get(id)?.text ?? null,
        latest: latestOf,
        viewSwitch: input.viewSwitch,
        sessionAction: id => {
          const env = vc.env;
          if (!id || !env.openSession || !canOpen(input.plan.sourceId, env.boundSource, coverageFor(id, input.plan.directory, env.live))) return null;
          const open = testid(el('button', 'ap-map-tool', COPY[resolveLanguage('auto', env.locale)].openSession), 'map-open-session');
          open.type = 'button'; open.onclick = () => env.openSession?.(id);
          return open;
        },
        ...snapshot, language: resolveLanguage('auto', vc.env.locale), childNeedsYou: vc.env.childNeedsYou, attribution, label: snapshot.picture ? recordedLabel(snapshot.picture.detail.plan, vc.env) : undefined, interaction: binding, frame, layout, strip: input.strip, moment: input.moment,
        facts: snapshot.picture?.facts ?? null, status: vc.reading?.status ?? 'all', group: state.group, selected: state.selected,
        onSelect: id => interaction.dispatch({ type: 'select', id }), onStatus: status => interaction.dispatch({ type: 'filters', status }),
        onGroup: group => interaction.dispatch({ type: 'filters', group }), onRetry: () => { map.pause(); vc.setUi({}); vc.retry(); }, onList: () => { view.clearHelp(); interaction.leave(true); },
        motion: mapMotionPermitted(snapshot, vc.env.view, shown, document.visibilityState !== 'hidden'), coarse,
      });
      return { snapshot, selected: state.selected };
    },
    showMoment: moment => shown && view.showMoment(moment),
    afterPaint(root, vc, plan, listFocus) {
      latest = vc;
      stopMeasuring();
      if (shown) {
        if (!listTransition) reveal = null; // back on Map, unless an explicit departure is crossing paint
        const viewport = root.querySelector<HTMLElement>('[data-testid="map-viewport"]');
        const region = root.querySelector<HTMLElement>('[data-testid="map-region"]');
        if (viewport && region) {
          measuredCanvas = { viewport, region };
          if (frame === 'rail' && region.dataset.pointer !== 'coarse' && vc.device?.formFactor !== 'phone') {
            const node = region.querySelector<HTMLElement>('.ap-map-inspector:not([hidden])');
            const host = region.parentElement;
            if (node && host?.parentElement === root) {
              const footer = root.querySelector<HTMLElement>(':scope > .ap-rail-footer');
              const trailing: Element[] = [];
              for (let el = host.nextElementSibling; el && el !== footer; el = el.nextElementSibling) trailing.push(el);
              measuredCanvas.details = { node, rail: root, trailing, footer };
              // The note can expand in place without a repaint or a change to the canvas.
              for (const el of trailing) canvasObserver?.observe(el);
            }
          }
          measureCanvas();
          canvasObserver?.observe(viewport);
          canvasObserver?.observe(region);
        }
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
      cancelListTransition();
      stopMeasuring();
      view.revokeMotion();
      if (reason === 'dispose') { map.dispose(); view.dispose(); interaction.reset(); shown = false; }
      else if (reason === 'hidden') { view.clearAnnouncements(); view.clearHelp(); map.pause(); interaction.leave(); }
      else forget();
    },
  };
}
