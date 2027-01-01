// The map's canvas, the same for a plan's map and one with supplied states: its size and margins, the viewport (pan, zoom, edge
// fade, arrow motion), pointer, touch, wheel and key wiring, focus, the toolbar and Map help. It owns everything that
// outlives one paint; what is drawn on it comes from dependency-map-plan.ts and dependency-map-supplied.ts.
import { COMPACT_CARD, FULL_CARD, type ArrangeFor } from './dependency-map-arrange.ts';
import type { ViewContext } from './view-context.ts';
import { el, testid } from './components.ts';
import { COPY, zoomText } from './dependency-map-copy.ts';
import { arrowMotionFallback, mapKey, mapTool, PAD } from './dependency-map-drawing.ts';
import { MAP_TOUCH, MAP_ZOOM, mapFade, type MapExtent, type MapInteractionCommand, type MapInteractionEvent, type MapInteractionState } from './dependency-map-interaction.ts';
import type { MapLayout } from './dependency-map-layout.ts';
import { createMapSpeech, restoreCardSpeech, type MapSpeechSource } from './dependency-map-speech.ts';
import { MAP_WIDE } from './dependency-map-style.ts';

/** The frame's interaction controller, as the view sees it. The controller lives outside the root. */
export interface MapInteractionBinding {
  /** Live controller snapshot; read at paint and when applying commands. */
  state: () => MapInteractionState;
  /** Returns whether the event was handled (keys: only then is the default prevented). */
  dispatch: (event: MapInteractionEvent) => boolean;
  /** Focus entered (true) or left (false) the map or its view switch within this frame. */
  focusOwner: (owns: boolean) => void;
}
/** The host's pointer hint when it is one the phone layout accepts ('coarse' or 'fine'), else null.
 * Same rule as `applyDeviceHooks`, so the map and the root `data-device-pointer` hook always agree. */
export const pointerHint = (device: ViewContext<unknown>['device']): 'coarse' | 'fine' | null => {
  const hint: unknown = device?.pointer;
  return hint === 'coarse' || hint === 'fine' ? hint : null;
};
/** Controls on the canvas: a press on one is never a background press. */
const MAP_CONTROL = 'button,a,select,input,textarea,summary';
/** What a narrow frame keeps free under the canvas for the selected card's details: a fifth of a tall frame, and this unless it is short. */
const MAP_UNDER_NARROW = 190, STRIP_BAR = 96;
/** The most height a strip has in a narrow frame, as the stylesheet has it. */
const stripMost = (frame: number) => Math.round(Math.max(150, Math.min(320, frame * .25)));
/** The height of the row of a timeline that is still to come, and the least it leaves to the map. In a narrow frame a first timeline has few lanes and is lower than the most. */
const timelineRow = (wide: boolean, frame: number) => Math.round(wide ? Math.max(150, Math.min(226, frame * .28)) : Math.max(150, Math.min(320, frame * .19)));
const LEAST_ROOM = 180, ROW_GAP = 12;
/** So much is kept under a supplied map in a narrow frame, also where its strip is lower: a selected card's details stand there. */
const LEAST_DETAILS = 150;
/** Up to this width such a strip has its parts one under another, and is higher than any room that could be kept: the map keeps its size, and the page scrolls to the rest. */
const STACKED = 480;
/** At most this much of what follows the map on the page is shown with it; the rest is a scroll away. */
const MAP_TRAILING = 72;
/**
 * The height left for the canvas (CSS length): the frame, less what stands above it (`--ap-map-top`), what the reader should
 * see under it (`--ap-map-below`), the rail's footer bar and the keyboard. The first two are measured after each paint, so
 * the canvas fills the page without a page scroll. A very short frame keeps a usable canvas and scrolls instead, but one that ends
 * above the footer bar, and never one that leaves no page around it to scroll by. A coarse pointer keeps about half the
 * frame, the page's scroll handles, and leaves the strip's play bar (`--ap-map-bar`) in view under the canvas.
 * `bar`: a footer bar may stand on this rail; without one, no place is kept for it.
 */
export function mapRoomHeight(frame: 'board' | 'rail', coarse: boolean, bar = true): string {
  const taken = frame === 'rail' ? ' - var(--ap-rail-footer-height, 0px) - var(--ap-keyboard-height, 0px)' : '';
  const clear = frame === 'rail' ? `100dvh - var(--ap-map-top, 30dvh)${taken}` : '100dvh - 88px';
  return coarse ? `max(96px, min(200px, ${clear}), min(56dvh, 480px, ${clear} - var(--ap-map-bar, 0px)))`
    // The bar's place is kept while there is none: a task that starts or blocks brings it, and that must not move the plan.
    : `max(96px, min(180px, ${clear}), 100dvh - var(--ap-map-top, 30dvh) - var(--ap-map-below, 0px)${bar ? taken.replace('var(--ap-rail-footer-height, 0px)', 'max(var(--ap-rail-footer-height, 0px), 49px)') : taken})`;
}
/**
 * The canvas's own height. With a mouse it is all the room, whatever the plan's size, so the row under it never moves. A
 * touch canvas is no taller than its plan (with space to start a pan above and below), and an empty one is low everywhere.
 */
export function mapViewportHeight(frame: 'board' | 'rail', coarse: boolean, layout: Pick<MapLayout, 'order' | 'height'>, bar = true): string {
  const room = mapRoomHeight(frame, coarse, bar);
  return !layout.order.length ? `min(180px, ${room})` : coarse ? `min(${Math.max(200, Math.ceil(layout.height) + 2 * 48)}px, ${room})` : room;
}
/** What a frame lays a map out for. `room` is the height there is for the canvas, which a small plan on a touch screen does not use up. */
export interface MapMeasure {
  width: number; height: number; room: number;
  /** How much of the room a selection's details have now. The plan is not laid out again for them. */
  taken?: number;
  /** How much of the room the timeline of a plan that has none yet will take. The plan is laid out and framed without it, so that nothing moves when it comes. */
  foot?: number;
}
/** The host's optional pointer hint wins, otherwise use the media query. Presentation only. */
export function mapCoarsePointer(device: ViewContext<unknown>['device'], media: ((query: string) => { matches: boolean }) | undefined = globalThis.matchMedia?.bind(globalThis)): boolean {
  const hint = pointerHint(device);
  if (hint) return hint === 'coarse';
  return !!media?.('(pointer: coarse)').matches;
}

/** The most the whole-plan view enlarges a map. A plan of one or two cards stays near its own size, and a single touch row keeps its background to pan by. */
export function mapFitLimit(layout: MapLayout, coarse = false) {
  if (coarse && layout.height === layout.metrics.height) return MAP_ZOOM.fit;
  return layout.order.length < 3 ? 1.15 : (layout.compact ? COMPACT_CARD : FULL_CARD).max;
}

/** Margin Fit and the whole-plan opening leave around the cards. */
export function mapFrameInset(width: number, coarse = false) {
  return !coarse && width >= 640 ? 32 : 16;
}

/** The smallest zoom at which a map opens whole, in full and in compact cards. With supplied states a little less, before a card is cut at an edge. */
const wholeFrom = (coarse: boolean, supplied: boolean) => coarse ? { full: 1, compact: .85 } : { full: .8, compact: supplied ? .75 : .8 };
/**
 * What a laid-out map is framed with: how far Fit enlarges, and from which zoom it opens whole. A larger plan opens on its current
 * work at full size; one with `supplied` states opens there on whole cards.
 */
export function mapFraming(layout: MapLayout, width: number, coarse: boolean, supplied = false) {
  return {
    ...(supplied ? { wholeCards: true } : {}),
    framingMax: mapFitLimit(layout, coarse), framingInset: mapFrameInset(width, coarse),
    readable: 1, overview: wholeFrom(coarse, supplied)[layout.compact ? 'compact' : 'full'],
  };
}
/** With more cards than this, a map that has no size yet paints its canvas first and its cards once it is measured. */
export const OUTLINE_FIRST = 200;
/** The free canvas a map is arranged for. Null until it is measured. */
export function mapRoom(measured: MapMeasure, coarse: boolean, supplied = false): ArrangeFor {
  const inset = 2 * mapFrameInset(measured.width, coarse);
  return { room: measured.width > inset && measured.room > inset ? { width: measured.width - inset, height: measured.room - inset } : null, full: coarse ? 1 : .95, whole: wholeFrom(coarse, supplied),
    // A canvas under 624 px (592 by touch) is narrow, whichever margin it has.
    narrow: coarse ? 560 : 624 - inset, ...(supplied && !coarse ? { across: 1.3, beside: measured.width < 624 } : {}) };
}

/**
 * The row under the canvas: the owner's strip and the selected card's details. Null when there is neither. A quiet strip is a low
 * row that gives its place to the details; the canvas gets back what they do not need. A strip may say how wide the part of it is
 * that stays beside the details (`data-lead`): they take the rest.
 */
export function underCanvas(strip: HTMLElement | null | undefined, details: HTMLElement | null): HTMLElement | null {
  if (!strip && !details) return null;
  const under = testid(el('div', 'ap-map-under'), 'map-under');
  if (strip) { const box = el('div', 'ap-map-strip'); box.append(strip); under.append(box); if ('quiet' in strip.dataset) under.dataset.quiet = ''; if (strip.dataset.lead) under.style.setProperty('--ap-map-lead', strip.dataset.lead); }
  if (details) { under.append(details); if (!details.hidden) under.dataset.details = ''; }
  under.hidden = !strip && !!details?.hidden;
  return under;
}

let instances = 0;

/** One frame's canvas. `source` answers for the input the view holds now. */
export function createMapCanvas(source: Omit<MapSpeechSource, 'card'>) {
  const { binding, language: lang } = source;
  const uid = `ap-map-${++instances}`;
  const speech = createMapSpeech({ ...source, card: id => viewportNode?.querySelector<HTMLButtonElement>(`.ap-map-card[data-task="${CSS.escape(id)}"]`) ?? null });
  const { announce } = speech;
  // Interactive frame-local presentation: current painted nodes, coalesced viewport frame, a pending
  // generation-bound focus action and the last painted canvas position (screen continuity).
  let viewportNode: HTMLElement | null = null, worldNode: HTMLElement | null = null, zoomNode: HTMLElement | null = null;
  let zoomTimer: ReturnType<typeof setTimeout> | undefined;
  const zoomFeedback = () => {
    if (!zoomNode) return;
    clearTimeout(zoomTimer); zoomNode.hidden = false;
    zoomTimer = setTimeout(() => { if (zoomNode) zoomNode.hidden = true; }, 1600);
  };
  // Arrow motion: the painted region and, when this paint was permitted to move beads, its count
  // facts. Zoom is the only bound that changes without a paint (applied with the viewport).
  let regionNode: HTMLElement | null = null, motionCounts: { arrows: number; flows: number } | null = null;
  let frame = 0, releasing = false;
  // True from a paint until the owner has finished restoring its pre-paint focus (same turn):
  // that focusin is passive and must not move the viewport.
  let restoring = false, suppressFocusReveal = false;
  let pendingFocus: { id: string | null; generation: number; reveal?: boolean } | null = null;
  let painted = { key: '', viewport: null as HTMLElement | null };
  // What stands above and below the canvas, kept across root replacement so a repaint starts at the right height.
  let around: { top: number; below: number; bar: number } | null = null, underNarrow = 0, underStrip = 0, bar = 0;
  /** Without a strip that keeps its place: the height of the row before a selection, and how much more the details take. */
  let underQuiet = 0, taken = 0, awaited = 0;
  /** The room there was without them, and the frame it was measured in: the plan stays laid out for it. */
  let free: { room: number; width: number; frame: number } | null = null;
  /** A footer bar stands, or may come to stand, under this canvas on the rail. */
  let footerBar = true;
  const useAround = (node: HTMLElement) => {
    if (!around) return;
    node.style.setProperty('--ap-map-top', `${around.top}px`); node.style.setProperty('--ap-map-below', `${around.below}px`); node.style.setProperty('--ap-map-bar', `${around.bar}px`);
  };
  /** Measures both. A row with a strip counts as it is without a selection, so selecting never resizes the canvas. Where there is none, or a quiet one, the details take their room from the canvas. */
  function measureAround(node: HTMLElement) {
    const region = node.closest<HTMLElement>('.ap-map'), surface = node.closest<HTMLElement>('.ap');
    if (!region || !node.getClientRects().length) return; // a hidden frame has no layout to measure
    const box = node.getBoundingClientRect(), under = region.querySelector<HTMLElement>('.ap-map-under:not([hidden])');
    const row = under?.getBoundingClientRect().height ?? 0;
    const gap = under ? under.getBoundingClientRect().top - box.bottom : 0, details = !!under && 'details' in under.dataset;
    const strip = !!under && !('quiet' in under.dataset) && !!under.querySelector(':scope>.ap-map-strip'), wide = region.clientWidth >= MAP_WIDE;
    const low = 'kind' in region.dataset && region.dataset.pointer !== 'coarse';
    const answering = !wide && details && !!under!.querySelector('.ap-map-ask') && region.dataset.pointer !== 'coarse';
    let kept = 0, asked = 0;
    if (strip) {
      if (!details) { if (wide) underStrip = row; else underNarrow = low ? Math.min(Math.max(row, LEAST_DETAILS), region.clientWidth > STACKED ? stripMost(innerHeight) : timelineRow(false, innerHeight)) : row; }
      // An owner's strip may be lower than the row's own height; what it leaves goes to the map.
      kept = wide ? underStrip || row : underNarrow || stripMost(innerHeight);
      if (low && !wide) region.style.setProperty('--ap-map-kept', `${kept}px`);
      // In a narrow frame a request with its answer box needs more than the strip had: the canvas lends the rest, and the cards stay.
      if (answering) { asked = Math.max(0, row - kept); kept += asked; }
    } else if (under) kept = wide || !details ? row : Math.max(Math.min(MAP_UNDER_NARROW, Math.round(innerHeight * .28)), Math.round(innerHeight * .22), low ? stripMost(innerHeight) : 0, answering ? row : 0);
    if (under) {
      // The strip down to its handle: its lanes begin there.
      const lanes = under.querySelector('.ap-strip-lanes');
      if (lanes) { if (lanes.getClientRects().length) bar = Math.round(lanes.getBoundingClientRect().top - box.bottom + 6); } else if (strip) bar ||= STRIP_BAR; else bar = 0;
    }
    if (!details) underQuiet = strip ? 0 : kept + gap;
    const awaits = 'awaits' in region.dataset, touch = region.dataset.pointer === 'coarse';
    if (awaits && touch) bar = STRIP_BAR;
    awaited = awaits && !touch ? Math.max(0, timelineRow(wide, innerHeight) + ROW_GAP - underQuiet) : 0;
    taken = !details ? 0 : strip ? asked : Math.max(0, kept + gap - underQuiet);
    let end = box.bottom, pad = 0;
    for (let at: HTMLElement = node; at !== surface && at.parentElement; at = at.parentElement) {
      for (let next = at.nextElementSibling; next; next = next.nextElementSibling) {
        if (next.matches('.ap-rail-footer,.ap-sr') || !next.getClientRects().length) continue;
        end = Math.max(end, next.getBoundingClientRect().bottom);
      }
      const css = getComputedStyle(at.parentElement);
      // Above the rail's bar, or the place kept for it, is the row gap; elsewhere the box's own end.
      pad += at.parentElement === surface && surface.dataset.surface === 'panel' && footerBar ? parseFloat(css.rowGap) || 0 : (parseFloat(css.paddingBottom) || 0) + (parseFloat(css.borderBottomWidth) || 0);
    }
    const after = Math.max(0, end - box.bottom - row - gap) + pad;
    // The board's open Needs you list moves the map down the page and takes nothing from it.
    const list = surface?.querySelector<HTMLElement>('.ap-inbox-compact'), open = list?.getBoundingClientRect();
    const listed = open?.height && open.bottom <= box.top ? open.height + (parseFloat(getComputedStyle(list!.parentElement!).rowGap) || 0) : 0;
    // Rounded up, or a fraction of a pixel would give the page a scroll bar.
    const top = Math.ceil(box.top - listed + (node.ownerDocument.scrollingElement?.scrollTop ?? 0) - .01), below = Math.ceil(gap + kept + Math.min(MAP_TRAILING, after) - .01);
    if (around?.top !== top || around.below !== below || around.bar !== bar) around = { top, below, bar };
    useAround(node);
  }
  /** The painted canvas and the height left for it, or null while it is not on screen. */
  function measure(): MapMeasure | null {
    const v = viewportNode;
    if (!v?.isConnected || !v.getClientRects().length) return null;
    measureAround(v);
    const now = { room: v.querySelector<HTMLElement>(':scope>.ap-map-room')?.offsetHeight ?? v.clientHeight, width: v.clientWidth, frame: innerHeight };
    if (!taken) free = now;
    const room = !taken ? now.room : free?.width === now.width && free.frame === now.frame ? free.room : now.room + taken;
    const foot = Math.min(awaited, Math.max(0, room - LEAST_ROOM));
    return { width: v.clientWidth, height: v.clientHeight, room: room - foot, taken, foot: Math.max(0, foot - taken) };
  }
  let listening: Document | null = null;
  // Each painted card's name without the selection-relative Upstream/Downstream phrase.
  let baseNames = new Map<string, string>();
  let helpNode: HTMLDetailsElement | null = null, helpIdentity: string | null = null, reopenHelp: string | null = null;
  let removeHelpListeners = () => {};
  let outsidePointer: number | null = null, outsideTimer: ReturnType<typeof setTimeout> | null = null;
  function cancelOutside() { if (outsideTimer !== null) clearTimeout(outsideTimer); outsideTimer = null; outsidePointer = null; }
  function clearHelp() { removeHelpListeners(); removeHelpListeners = () => {}; cancelOutside(); if (helpNode) helpNode.open = false; helpNode = null; helpIdentity = null; }

  /** A keyboard move focuses the card in the current DOM before the repaint: give it its fresh name first. */
  function markSelected(id: string | null) {
    const v = viewportNode; if (!v?.isConnected) return;
    const focused = v.ownerDocument.activeElement;
    if (id !== null && focused instanceof HTMLButtonElement && focused.dataset.task === id && v.contains(focused)) restoreCardSpeech(focused);
    for (const n of v.querySelectorAll<HTMLElement>('.ap-map-card[aria-current="true"]')) n.removeAttribute('aria-current');
    const card = id === null ? null : v.querySelector<HTMLElement>(`.ap-map-card[data-task="${CSS.escape(id)}"]`);
    const name = id === null ? undefined : baseNames.get(id);
    if (card) { card.setAttribute('aria-current', 'true'); if (name) card.setAttribute('aria-label', name); }
  }

  /**
   * Slot extents of the shown cards, the layout they come from, and the viewport size measured at paint (a resize repaints through the controller's canvas
   * measurement, which measures again).
   */
  let fade: { content: MapExtent; layout: MapLayout; width: number; height: number } | null = null;
  /** One layout read per paint (never per frame): the viewport size the fade is computed against. */
  function measureFade() {
    const v = viewportNode;
    if (fade && v?.isConnected) { fade.width = v.clientWidth; fade.height = v.clientHeight; }
  }
  /**
   * Edge fade: per edge, only while content continues past it. An edge stays clear while
   * the focused or selected card is visible and reaches that edge's strip, so a focus ring or selection outline
   * is never dimmed. Forced
   * colours are handled in CSS. Per frame (pan, zoom, Fit) this reads only the transform, the state and the
   * focused element; the size and the content extents are cached at paint, so it forces no style or layout.
   */
  function updateFade() {
    const v = viewportNode, f = fade, b = binding();
    if (!v?.isConnected || !f || !b || f.width <= 0) return;
    const st = b.state();
    const active = v.ownerDocument.activeElement, focused = active && v.contains(active) ? active.closest('.ap-map-card')?.getAttribute('data-task') : null;
    const keep = [focused, st.selected].flatMap(id => { const slot = id ? f.layout.positions.get(id) : undefined; return slot ? [slot] : []; });
    const fades = mapFade(st.transform, f.content, f, keep, f.layout.metrics);
    for (const side of ['left', 'right', 'top', 'bottom'] as const) v.toggleAttribute(`data-fade-${side}`, fades[side]);
  }
  function applyViewport() {
    const b = binding(); if (!b || !worldNode) return;
    regionNode?.querySelector('[data-testid="map-follow-working"]')?.setAttribute('aria-pressed', String(!!b.state().following));
    const t = b.state().transform;
    placeWorld(worldNode, t);
    if (zoomNode) { const language = lang(); zoomNode.textContent = zoomText(t.zoom, language); zoomNode.setAttribute('aria-label', COPY[language].zoom(zoomText(t.zoom, language))); }
    applyMotion(t.zoom);
    updateFade();
  }
  /**
   * The map region's own reported-work gate (`data-motion="on"`, style.ts/app.ts phase). Set only
   * while this paint's permission and every cost bound hold; otherwise beads are stationary and no
   * map animation exists. Animations started by setting it join the shared phase (app.ts).
   */
  function applyMotion(zoom: number) {
    const r = regionNode; if (!r) return;
    const fallback = motionCounts ? arrowMotionFallback({ ...motionCounts, zoom }) : null;
    if (motionCounts && !fallback && motionCounts.flows > 0) { if (r.dataset.motion !== 'on') r.dataset.motion = 'on'; } else delete r.dataset.motion;
    if (motionCounts && fallback) r.dataset.motionFallback = fallback; else delete r.dataset.motionFallback;
  }
  function revokeMotion() {
    motionCounts = null;
    applyMotion(0);
  }
  function scheduleViewport() {
    if (frame) return;
    frame = requestAnimationFrame(() => { frame = 0; applyViewport(); });
  }
  /** Bring a focused card into the guest page vertically (the canvas itself is already panned). */
  function revealInPage(node: HTMLElement) {
    const r = node.getBoundingClientRect(), page = node.ownerDocument.scrollingElement;
    if (!page) return;
    // The page's scroll padding keeps the rail's footer bar, an open sheet and the keyboard clear.
    const style = getComputedStyle(page), top = parseFloat(style.scrollPaddingTop) || 0;
    const bottom = innerHeight - (parseFloat(style.scrollPaddingBottom) || 0);
    if (r.top < top) page.scrollTop += r.top - top - 8;
    else if (r.bottom > bottom) page.scrollTop += Math.min(r.top - top - 8, r.bottom - bottom + 8);
  }
  /** Pan just enough to show a card whole, and bring it into the page. */
  function bringIn(card: HTMLElement) {
    const bb = binding(), viewport = viewportNode; if (!bb || !viewport?.contains(card)) return;
    const r = card.getBoundingClientRect(), box = viewport.getBoundingClientRect(), inset = 8;
    const shift = (start: number, end: number, lo: number, hi: number) => start < lo + inset ? lo + inset - start : end > hi - inset ? Math.max(lo + inset - start, hi - inset - end) : 0;
    const dx = shift(r.left, r.right, box.left, box.right), dy = shift(r.top, r.bottom, box.top, box.bottom);
    if (dx || dy) { bb.dispatch({ type: 'pan', x: dx, y: dy }); applyViewport(); }
    revealInPage(card);
  }
  /** `settle`: this is the post-connect pass, after the owner's own focus restoration. */
  function tryFocus(settle: boolean) {
    const b = binding(), want = pendingFocus;
    if (!b || !want || !viewportNode?.isConnected) return false;
    // A newer view/reading generation retires the action; another frame's focus is never taken.
    if (want.generation !== b.state().generation || !document.hasFocus()) { pendingFocus = null; return true; }
    const target = want.id === null ? (viewportNode.matches('[data-map-empty-target]') ? viewportNode : viewportNode.querySelector<HTMLElement>('[data-map-empty-target]')) ?? viewportNode.closest('[data-testid="map-region"]')?.querySelector<HTMLElement>('h2') ?? null
      : viewportNode.querySelector<HTMLElement>(`[data-task="${CSS.escape(want.id)}"]`);
    if (!target) return false;
    if (settle) pendingFocus = null;
    if (target.matches('.ap-map-card')) {
      for (const n of viewportNode.querySelectorAll<HTMLElement>('.ap-map-card[tabindex="0"]')) if (n !== target) n.tabIndex = -1;
      target.tabIndex = 0;
    } else if (target.tagName === 'H2') target.tabIndex = -1;
    applyViewport();
    suppressFocusReveal = want.reveal === false;
    try { target.focus({ preventScroll: true }); } finally { suppressFocusReveal = false; }
    if (want.reveal !== false) revealInPage(target);
    return true;
  }
  function capture(pointerId: number, on: boolean) {
    const v = viewportNode; if (!v) return;
    if (on) { try { v.setPointerCapture(pointerId); v.dataset.dragging = ''; } catch { /* pointer already gone */ } return; }
    delete v.dataset.dragging;
    if (v.hasPointerCapture(pointerId)) { releasing = true; try { v.releasePointerCapture(pointerId); } finally { releasing = false; } }
  }
  // Frame-owned gesture listeners survive root replacement; capture is rebound to each new viewport.
  // A finger that started on the canvas: whether this touch gesture panned or pinched, so the card's
  // native click after it is not also a selection. Keyboard clicks (detail 0) are never suppressed.
  let touchGesture: { starts: Map<number, { x: number; y: number }>; panned: boolean; zoom: number; identity: string | null; generation: number } | null = null, suppressTap = false;
  const gestureOf = (id: number) => { const b = binding()?.state(); return !!b && (b.dragging === id || b.pinching === id); };
  const onMove = (e: PointerEvent) => {
    const start = touchGesture?.starts.get(e.pointerId);
    if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) >= MAP_TOUCH.slop) touchGesture!.panned = true;
    const b = binding(); if (b && gestureOf(e.pointerId)) b.dispatch({ type: 'pointer-move', pointerId: e.pointerId, point: { x: e.clientX, y: e.clientY } });
  };
  const onEnd = (e: PointerEvent) => {
    if (touchGesture?.starts.delete(e.pointerId) && !touchGesture.starts.size) {
      const state = binding()?.state(), zoom = state?.transform.zoom;
      if (e.type === 'pointerup' && state?.active && state.identity === touchGesture.identity && state.generation === touchGesture.generation && zoom !== undefined && zoom !== touchGesture.zoom) {
        const language = lang();
        zoomFeedback(); announce(COPY[language].zoom(zoomText(zoom, language)));
      }
      suppressTap = touchGesture.panned; touchGesture = null;
    }
    const b = binding(); if (b && gestureOf(e.pointerId)) b.dispatch({ type: 'pointer-end', pointerId: e.pointerId, point: { x: e.clientX, y: e.clientY }, cancelled: e.type !== 'pointerup' });
  };
  /** Empty canvas: not a card or another control on it. */
  const onBackground = (target: EventTarget | null) => !!viewportNode?.contains(target as Node) && !(target as Element).closest(MAP_CONTROL);
  /**
   * A press on the canvas gives its card the focus, and the click comes when it is let go: until then nothing may move under the
   * pointer. A press without a click (a drag) ends with the next key.
   */
  let pressed = false;
  /** The card a click chose, until the paint with its details: an answer box in them is brought into the page. */
  let chosen: string | null = null;
  const onPress = (e: Event) => { pressed = !!viewportNode?.contains(e.target as Node); binding()?.dispatch({ type: 'press' }); };
  const onKey = () => { pressed = false; };
  // The canvas's own listener takes a background tap's click. One that lands anywhere else activates nothing.
  const onClick = (e: MouseEvent) => {
    pressed = false;
    if (!e.detail || onBackground(e.target)) return;
    if (binding()?.dispatch({ type: 'click', pointerId: (e as PointerEvent).pointerId, background: false })) { e.preventDefault(); e.stopImmediatePropagation(); }
  };
  const onFocusIn = (e: FocusEvent) => { const t = e.target as Element | null; if (t?.closest) { binding()?.focusOwner(!!t.closest('[data-testid="map-region"],[data-map-focus-owner]')); binding()?.dispatch({ type: 'canvas-focus', id: t.closest<HTMLElement>('[data-testid="map-viewport"] button[data-task]')?.dataset.task ?? null }); } };
  const onBlur = () => binding()?.focusOwner(false);
  function listen(doc: Document) {
    if (listening === doc) return;
    unlisten(); listening = doc;
    doc.addEventListener('pointermove', onMove); doc.addEventListener('pointerup', onEnd); doc.addEventListener('pointercancel', onEnd);
    doc.addEventListener('pointerdown', onPress, true); doc.addEventListener('click', onClick, true); doc.addEventListener('keydown', onKey, true);
    doc.addEventListener('focusin', onFocusIn); doc.defaultView?.addEventListener('blur', onBlur);
  }
  function unlisten() {
    const doc = listening; if (!doc) return; listening = null;
    doc.removeEventListener('pointermove', onMove); doc.removeEventListener('pointerup', onEnd); doc.removeEventListener('pointercancel', onEnd);
    doc.removeEventListener('pointerdown', onPress, true); doc.removeEventListener('click', onClick, true); doc.removeEventListener('keydown', onKey, true);
    doc.removeEventListener('focusin', onFocusIn); doc.defaultView?.removeEventListener('blur', onBlur);
  }

  /**
   * The help disclosure's outside-close and Escape behaviour, retired on every repaint, leave or disposal.
   * Do not collapse on pointerdown: the in-flow disclosure would move the pressed control before pointerup.
   * A click has a fixed target; for canceled/non-click gestures close after pointerup, with the pending action
   * surviving a same-reading repaint.
   */
  function attachHelp(help: HTMLDetailsElement, summaryHelp: HTMLElement, identity: string) {
    const outside = (event: Event) => event.target instanceof Node && !help.contains(event.target);
    const closeOutside = () => { cancelOutside(); if (helpNode?.open && helpIdentity === identity) helpNode.open = false; };
    const onOutsideDown = (event: PointerEvent) => { if (help.open && outside(event)) { cancelOutside(); outsidePointer = event.pointerId; } };
    const onOutsideUp = (event: PointerEvent) => {
      if (outsidePointer !== event.pointerId) return;
      outsidePointer = null;
      outsideTimer = setTimeout(closeOutside, 0);
    };
    const onOutsideCancel = (event: PointerEvent) => { if (outsidePointer === event.pointerId) closeOutside(); };
    const onOutsideClick = (event: MouseEvent) => { if (help.open && outside(event)) closeOutside(); };
    const onHelpKey = (event: KeyboardEvent) => { if (event.key === 'Escape' && help.open) { event.preventDefault(); cancelOutside(); help.open = false; summaryHelp.focus(); } };
    const doc = help.ownerDocument;
    doc.addEventListener('pointerdown', onOutsideDown, true); doc.addEventListener('pointerup', onOutsideUp, true);
    doc.addEventListener('pointercancel', onOutsideCancel, true); doc.addEventListener('click', onOutsideClick, true);
    help.addEventListener('keydown', onHelpKey);
    removeHelpListeners = () => { doc.removeEventListener('pointerdown', onOutsideDown, true); doc.removeEventListener('pointerup', onOutsideUp, true); doc.removeEventListener('pointercancel', onOutsideCancel, true); doc.removeEventListener('click', onOutsideClick, true); help.removeEventListener('keydown', onHelpKey); };
    helpNode = help; helpIdentity = identity;
  }

  /** After the owner attached an interactive paint: canvas height, screen continuity, gestures in flight, pending focus, fade. */
  function restoreCanvas(viewport: HTMLElement, b: MapInteractionBinding, before: number | null) {
    measureAround(viewport);
    // A scrolled reader keeps the canvas where it was on screen when header text changes height.
    const page = viewport.ownerDocument.scrollingElement;
    if (before !== null && page && page.scrollTop > 0) { const delta = viewport.getBoundingClientRect().top - before; if (Math.abs(delta) >= 1) page.scrollTop += delta; }
    // An active background drag (and a pinch's second finger) continues on the replacement canvas.
    for (const pointer of [b.state().dragging, b.state().pinching]) {
      if (pointer !== null && !viewport.hasPointerCapture(pointer)) {
        try { viewport.setPointerCapture(pointer); viewport.dataset.dragging = ''; } catch { b.dispatch({ type: 'pointer-end', pointerId: pointer, cancelled: true }); }
      }
    }
    tryFocus(true);
    if (chosen !== null) {
      const answer = chosen === b.state().selected ? regionNode?.querySelector<HTMLElement>('.ap-map-ask>.ap-reply') : null, details = answer?.closest<HTMLElement>('.ap-map-inspector');
      chosen = null;
      if (answer && details) {
        const hidden = answer.getBoundingClientRect().bottom + 8 - details.getBoundingClientRect().bottom;
        if (hidden > 0) details.scrollTop += hidden;
        revealInPage(answer);
      }
    }
    measureFade(); updateFade(); // measured only once the owner has attached this root
  }

  /** The zoom level as one spoken sentence. */
  const zoomSentence = (zoom: number) => { const language = lang(); return `${COPY[language].zoom(zoomText(zoom, language))}${language === 'zh-CN' ? '。' : '.'}`; };
  /**
   * The interactive canvas's own listeners: scoped keys, Tab reveal, the edge fade, pointer/touch gestures and wheel
   * panning. `escape`: a mode that Escape leaves first (the completion preview); it returns whether it did.
   */
  function bindCanvas(viewport: HTMLElement, escape: (() => boolean) | null) {
    // Keys only while the canvas (a card or the empty target) owns focus; never modified/browser keys.
    viewport.addEventListener('keydown', e => {
      const target = e.target as HTMLElement, bb = binding();
      const canvas = target === viewport || target.classList.contains('ap-map-card');
      if (!bb || !canvas || e.defaultPrevented || e.isComposing) return;
      const modified = e.ctrlKey || e.metaKey || e.altKey || (e.shiftKey && e.key.startsWith('Arrow'));
      if (escape && !modified && e.key === 'Escape' && escape()) { e.preventDefault(); return; }
      if (!bb.dispatch({ type: 'key', key: e.key, canvas, modified, editable: false })) return;
      e.preventDefault();
      if (e.key === '+' || e.key === '-') { zoomFeedback(); announce(zoomSentence(bb.state().transform.zoom)); }
    });
    // Tab into an off-screen roving card shows it (no selection change). Passive focus restoration after a
    // repaint (e.g. an unchanged poll) never pans: the reader's pan stays. Nor does the focus a press gives.
    viewport.addEventListener('focusin', e => {
      const card = e.target as HTMLElement;
      if (binding() && !pressed && !restoring && !suppressFocusReveal && card.classList.contains('ap-map-card')) bringIn(card);
    });
    // The fade clears a side while a focused card is in its strip (updateFade); focus moves repaint nothing.
    viewport.addEventListener('focusin', updateFade);
    viewport.addEventListener('focusout', () => queueMicrotask(updateFade));
    // Mouse/pen: a background drag pans; cards are buttons and never start a drag. Touch: one finger
    // pans from the background or a card (a tap still selects through the card's click), two pinch.
    // Other controls inside the canvas (Show all tasks) keep their own touch behaviour.
    viewport.addEventListener('pointerdown', e => {
      const bb = binding(); if (!bb) return;
      const control = (e.target as Element).closest(MAP_CONTROL);
      const touch = e.pointerType === 'touch';
      if (touch) {
        if (control && !control.classList.contains('ap-map-card')) return;
        if (!touchGesture) { const state = bb.state(); touchGesture = { starts: new Map(), panned: false, zoom: state.transform.zoom, identity: state.identity, generation: state.generation }; suppressTap = false; }
        touchGesture.starts.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (touchGesture.starts.size > 1) touchGesture.panned = true;
        const box = viewport.getBoundingClientRect();
        bb.dispatch({ type: 'pointer-down', pointerId: e.pointerId, point: { x: e.clientX, y: e.clientY }, background: !control, primary: true, touch: true, origin: { x: box.left, y: box.top } });
        return;
      }
      suppressTap = false;
      bb.dispatch({ type: 'pointer-down', pointerId: e.pointerId, point: { x: e.clientX, y: e.clientY }, background: !control, primary: e.isPrimary && e.button === 0 && !e.ctrlKey && !e.metaKey });
    });
    viewport.addEventListener('click', e => { if (e.detail && onBackground(e.target)) binding()?.dispatch({ type: 'click', background: true }); });
    viewport.addEventListener('lostpointercapture', e => {
      // Root replacement detaches this node: that loss is rebound, not a gesture end. Only the
      // canvas's own capture counts: a card losing a finger's implicit capture to the canvas bubbles here.
      const bb = binding();
      if (e.target === viewport && !releasing && viewport.isConnected && bb && gestureOf(e.pointerId)) bb.dispatch({ type: 'pointer-end', pointerId: e.pointerId, cancelled: true });
    });
    // A long press must never open the platform's callout or text selection over the canvas.
    viewport.addEventListener('contextmenu', e => { if (touchGesture) e.preventDefault(); });
    // Wheel/trackpad pans inside the canvas only. Ctrl/Cmd (browser zoom, pinch) is left alone.
    viewport.addEventListener('wheel', e => {
      const bb = binding(); if (!bb || e.ctrlKey || e.metaKey) return;
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? viewport.clientHeight : 1;
      const dx = (e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX) * unit, dy = (e.shiftKey && !e.deltaX ? 0 : e.deltaY) * unit;
      if (bb.dispatch({ type: 'pan', x: -dx, y: -dy })) e.preventDefault();
    }, { passive: false });
  }

  /** Starts a paint: the previous one's help listeners and card names end with it. Its help stays open for the same reading. */
  function beginPaint(into: HTMLElement | null) {
    reopenHelp = helpNode?.open ? helpIdentity : null;
    removeHelpListeners(); removeHelpListeners = () => {}; helpNode = null;
    baseNames = new Map();
    if (!into) return;
    // The owner restores focus synchronously after attaching this paint's root; this microtask runs
    // after that, so the restoration's focusin is recognised as passive.
    restoring = true; queueMicrotask(() => { restoring = false; });
    if (binding()) { listen(into.ownerDocument); speech.useDocument(into.ownerDocument); }
  }
  /** The paint's new region, before anything is drawn in it. */
  function useRegion(region: HTMLElement) { regionNode = region; motionCounts = null; }
  /** What this paint may move (null: nothing), once its arrows are drawn. */
  function setMotion(counts: { arrows: number; flows: number } | null) { motionCounts = counts; applyMotion(binding()?.state().transform.zoom ?? 0); }
  /** Canvas height for the full layout, from what was last measured around it so the first frame already has the right height. */
  function sizeCanvas(viewport: HTMLElement, layout: MapLayout, frame: 'board' | 'rail', coarse: boolean, bar = true) {
    footerBar = bar;
    viewport.style.height = mapViewportHeight(frame, coarse, layout, bar);
    const room = el('span', 'ap-map-room');
    room.setAttribute('aria-hidden', 'true');
    room.style.height = mapRoomHeight(frame, coarse, bar);
    viewport.prepend(room);
    useAround(viewport);
  }
  /** The one toolbar of an interactive map: the view switch, the key of its states and the tools, help last. */
  function mapToolbar(o: { fit: string; viewSwitch?: HTMLElement; follow?: { label: string; enabled: boolean }; help: HTMLElement }) {
    const language = lang(), c = COPY[language], st = binding()!.state(), zoom = st.transform.zoom;
    const toolbar = testid(el('div', 'ap-map-toolbar'), 'map-toolbar');
    toolbar.setAttribute('role', 'group');
    toolbar.setAttribute('aria-label', c.mapView);
    const zoomBy = (factor: number) => { const bb = binding(); if (bb?.dispatch({ type: 'zoom', factor })) { zoomFeedback(); announce(zoomSentence(bb.state().transform.zoom)); } };
    const zoomSet = el('div', 'ap-map-tool-set');
    zoomNode = testid(el('span', 'ap-map-zoom', zoomText(zoom, language)), 'map-zoom-level');
    zoomNode.hidden = true;
    zoomNode.setAttribute('aria-label', c.zoom(zoomText(zoom, language)));
    zoomSet.append(mapTool('map-zoom-out', 'zoom-out', c.zoomOut, () => zoomBy(1 / MAP_ZOOM.step)), mapTool('map-zoom-in', 'zoom-in', c.zoomIn, () => zoomBy(MAP_ZOOM.step)));
    if (o.viewSwitch) toolbar.append(o.viewSwitch);
    toolbar.append(mapKey([]));
    zoomSet.append(mapTool('map-fit-all', 'fit', o.fit, () => binding()?.dispatch({ type: 'fit' })),
      mapTool('map-focus-current', 'current', c.current, () => binding()?.dispatch({ type: 'current' })));
    toolbar.append(zoomSet);
    if (o.follow) {
      const follow = mapTool('map-follow-working', 'follow', o.follow.label, () => binding()?.dispatch({ type: 'follow' }));
      follow.setAttribute('aria-pressed', String(!!st.following));
      follow.disabled = !o.follow.enabled;
      zoomSet.append(follow);
    }
    zoomSet.append(o.help);
    toolbar.append(zoomNode);
    return toolbar;
  }
  /** Slot coordinates are unpadded; the world carries PAD of padding on every side. */
  function placeWorld(world: HTMLElement, at: MapInteractionState['transform']) {
    world.style.transform = `translate(${at.x - PAD * at.zoom}px,${at.y - PAD * at.zoom}px) scale(${at.zoom})`;
    world.style.setProperty('--ap-map-zoom', String(at.zoom));
  }
  /** The layer every card and arrow sits on, the size of the full layout; transformed only in an interactive map. */
  function mapWorld(width: number, height: number) {
    const world = testid(el('div', 'ap-map-world'), 'map-world'), b = binding();
    world.style.width = `${width}px`; world.style.height = `${height}px`;
    if (b) { world.style.transformOrigin = '0 0'; placeWorld(world, b.state().transform); }
    return world;
  }
  /** A card's name without its relation to the selection, and what a press on it does. */
  function bindCard(card: HTMLButtonElement, id: string, name: string, activate: () => void) {
    baseNames.set(id, name);
    // A click whose press moved focus onto this card has already had its name spoken.
    card.onpointerdown = () => { speech.pointed(document.activeElement === card ? null : id); };
    card.onclick = e => {
      // The click a browser may still deliver after a finger panned or pinched is not a tap.
      if (binding() && suppressTap && e.detail > 0) { suppressTap = false; speech.pointed(null); return; }
      if (e.detail > 0) { bringIn(card); chosen = id; }
      activate(); speech.pointed(null);
    };
  }
  /** Map help: a native disclosure that stays open across repaints of the same reading. */
  function helpDisclosure(title: string, identity: string) {
    const help = testid(el('details', 'ap-map-help'), 'map-help');
    help.open = reopenHelp === identity && (binding()?.state().active ?? true);
    const summary = testid(el('summary', 'ap-map-help-trigger', '?'), 'map-help-trigger');
    summary.setAttribute('aria-label', title);
    summary.title = title;
    const body = el('div', 'ap-map-help-body');
    help.append(summary, body);
    attachHelp(help, summary, identity);
    return { help, summary, body };
  }
  /**
   * Puts a drawn paint into its host. `shown`: the slots of the shown cards. Returns where the same reading's canvas sat on screen before, for `restoreCanvas`.
   */
  function placePaint(into: HTMLElement, region: HTMLElement, viewport: HTMLElement, world: HTMLElement | null, key: string, layout: MapLayout | null, shown: Iterable<{ x: number; y: number } | undefined>) {
    const b = binding();
    // Screen continuity: where the same plan's canvas sat before this repaint (old root still attached).
    const before = b && painted.key === key && painted.viewport?.isConnected ? painted.viewport.getBoundingClientRect().top : null;
    viewportNode = viewport; worldNode = world; if (!b) zoomNode = null;
    painted = { key, viewport };
    into.replaceChildren(region);
    if (layout && b) {
      const content = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity }, { width: w, height: h } = layout.metrics;
      for (const slot of shown) if (slot) {
        content.left = Math.min(content.left, slot.x); content.right = Math.max(content.right, slot.x + w);
        content.top = Math.min(content.top, slot.y); content.bottom = Math.max(content.bottom, slot.y + h);
      }
      fade = Number.isFinite(content.left) ? { content, layout, width: 0, height: 0 } : null;
    } else fade = null;
    measureFade(); updateFade();
    return before;
  }
  /** A paint without a canvas (loading, unavailable, failed). */
  function placeEmpty(into: HTMLElement, region: HTMLElement) {
    viewportNode = worldNode = zoomNode = null; painted = { key: '', viewport: null };
    into.replaceChildren(region);
  }
  /** Runs once the owner has attached this paint's root, before display. */
  function whenAttached(viewport: HTMLElement, run: () => void) {
    const attached = () => { if (!viewport.isConnected) return false; run(); return true; };
    queueMicrotask(() => { if (!attached()) requestAnimationFrame(attached); });
  }

  /** Applies one action-local controller command. */
  function command(c: MapInteractionCommand) {
    switch (c.type) {
      case 'viewport': scheduleViewport(); break;
      case 'selection':
        speech.selecting(c.id);
        markSelected(c.id);
        break;
      case 'announce': speech.queueSpeech(c.text, c.message); break;
      case 'focus': {
        speech.focusing(c.id);
        // Focus now (keyboard moves feel immediate), and again after a repaint in this same turn:
        // the owner restores its pre-paint focus after replacing the root. The action always ends
        // with this turn (after any repaint's restore has run), consumed or not: a missing target
        // or a placeholder paint can never leave it waiting for a later poll.
        const want = pendingFocus = { id: c.id, generation: c.generation, reveal: c.reveal };
        tryFocus(false);
        queueMicrotask(() => queueMicrotask(() => { if (pendingFocus === want) pendingFocus = null; }));
        break;
      }
      case 'capture': capture(c.pointerId, c.capture); break;
      default: break; // filters and list reveal are frame state, owned by the frame
    }
  }

  function dispose() {
    revokeMotion(); regionNode = null;
    unlisten(); speech.clearAnnouncements(); clearHelp();
    if (frame) cancelAnimationFrame(frame); frame = 0;
    clearTimeout(zoomTimer);
    viewportNode = worldNode = zoomNode = null; pendingFocus = null; painted = { key: '', viewport: null };
  }

  return {
    /** Prefix of this frame's element ids. */
    uid, binding, measure,
    beginPaint, useRegion, sizeCanvas, mapToolbar, bindCanvas, mapWorld, setMotion, bindCard, helpDisclosure, placePaint, placeEmpty, whenAttached, restoreCanvas,
    command, revokeMotion, clearHelp, clearAnnouncements: speech.clearAnnouncements, dispose,
  };
}
export type MapCanvas = ReturnType<typeof createMapCanvas>;
