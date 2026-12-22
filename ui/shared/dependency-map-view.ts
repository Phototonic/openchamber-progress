// Dependency map renderer (Designer-owned). Shared by the board and the right rail.
// Every recorded string lands through textContent. Geometry comes from the frame owner's full-plan
// layout and is never recomputed or filtered here: filters only hide cards/arrows in place.
// With an interaction binding (S3) the canvas is a pan/zoom viewport with one roving card Tab stop,
// scoped keys, a viewport toolbar, background-drag/wheel panning, relation highlights and one
// persistent per-frame live region. Without one it stays the S2 read-only, natively scrolled view.
import type { ReadingView } from './app.ts';
import { childTaskProgress, type ChildNeedsYou } from './child-plan-progress.ts';
import { canAssumeCompletion, completionOutcomes } from './completion-preview.ts';
import { appendCompletionResults, button, el, testid } from './components.ts';
import { attributionCopy, type MapAttributionCopy, type MapTaskAttribution } from './dependency-map-attribution.ts';
import { MAP_CONTROL, MAP_FRAME_PADDING, mapFrameInset, mapViewportHeight, singleRow, type MapInteractionBinding } from './dependency-map-canvas.ts';
import { blockerPart, COPY, EN, INCOMPLETE_PREREQUISITES, mapCount, mapNumber, MARK_TEXT, PREVIEW_COPY, readinessNote, zoomText, type Mark } from './dependency-map-copy.ts';
import { arrowCue, arrowCuesEligible, arrowFlowCount, arrowLayer, arrowMotionFallback, arrowPaths, icon, mapTool, mark, markOf, PAD, SVG, type Status } from './dependency-map-drawing.ts';
import { MAP_PANEL, MAP_TOUCH, MAP_ZOOM, mapAnnouncementText, mapFade, type MapAnnouncement, type MapInteractionCommand } from './dependency-map-interaction.ts';
import type { MapLayout } from './dependency-map-layout.ts';
import { deferredCardSpeech, mapAnnouncer, restoreCardSpeech } from './dependency-map-speech.ts';
import { MAP_CSS } from './dependency-map-style.ts';
import type { MapPicture, MapSnapshot } from './dependency-map.ts';
import type { InterfaceLanguage } from './i18n.ts';
import { EMPTY_LIVE, sessionLabel, type SessionLabel } from './live.ts';
import { itemNeedsYou, statusMatch, type ItemView, type StatusFilter } from './model.ts';
import type { ChangeMapModel } from './openspec-map-view.ts';

export interface DependencyMapViewInput extends MapSnapshot {
  reading?: ReadingView;
  assignmentLine?: (id: string) => string | null;
  /** Created by the shell for this paint, mounted here rather than moved after attachment. */
  viewSwitch?: HTMLElement;
  /** Existing source/host navigation gate; called only for a proven running assignee. */
  sessionAction?: (sessionId: string) => HTMLElement | null;
  language?: InterfaceLanguage;
  childNeedsYou?: ChildNeedsYou;
  /** Frame-local, revision-bound assignment/link/report and live-session proof; never layout input.
   * Absent (map or task entry): provenance/activity unavailable, never “unassigned”. Only a proven
   * live entry on a current picture permits the session-only “Assigned session active now”. */
  attribution?: ReadonlyMap<string, MapTaskAttribution>;
  /** Source-safe session label (`recordedLabel(plan, env)`): host titles only for the verified bound
   * source. Absent: plain recorded labels (“Session …”) for every session. */
  label?: SessionLabel;
  frame: 'board' | 'rail';
  /** Geometry is computed by the frame owner from the FULL picture, never by the view. */
  layout: MapLayout | null;
  facts: MapPicture['facts'] | null;
  status: StatusFilter;
  /** null = all groups; '' = no recorded group; otherwise a recorded group subtree. */
  group: string | null;
  selected: string | null;
  onSelect: (id: string) => void;
  onStatus: (value: StatusFilter) => void;
  onGroup: (id: string | null) => void;
  onRetry: () => void;
  onList: (selected: string | null) => void;
  /**
   * Optional: usable canvas width (CSS px inside the map viewport, excluding world padding), reported
   * when it first becomes known and whenever it changes. Edgeless row packing should use it instead of
   * the frame width; connected layouts ignore it. Never called for status-only repaints.
   */
  onCanvasWidth?: (width: number) => void;
  /** S3 interaction. Absent: the read-only S2 presentation (native scroll, every card a Tab stop). */
  interaction?: MapInteractionBinding;
  /**
   * Board only, with interaction: the selection panel's width in CSS px (`mapPanelWidth`) once the map
   * is wide enough for it. The inspector then sits over the canvas's right edge while a task is
   * selected and is absent otherwise; the canvas never resizes for it. 0/absent: stacked inspector.
   */
  panel?: number;
  /**
   * Affirmative permission for working-arrow motion from the frame owner (`mapMotionPermitted`):
   * Map shown in a visible frame, an eligible current picture, and the reported-work gate
   * (`showsLiveness`). Absent or false: beads stay stationary. Read-only previews never pass it.
   */
  motion?: boolean;
  /**
   * Coarse primary pointer (`mapCoarsePointer`: the host's optional device hint, else the
   * `(pointer: coarse)` media query). Presentation only: 44 px controls, touch help wording and the
   * region's `data-pointer`. Touch gestures follow each event's own pointer type, never this flag.
   */
  coarse?: boolean;
}
/**
 * One paint of an OpenSpec change's map (`renderChange`): artifact cards and the apply step, already worded by the
 * Map slot, with the frame's layout of them and its interaction. Always interactive; no filters, inspector or
 * follow control.
 */
export interface ChangeMapViewInput {
  model: ChangeMapModel;
  layout: MapLayout;
  interaction: MapInteractionBinding;
  language: InterfaceLanguage;
  frame: 'board' | 'rail';
  coarse: boolean;
  /** The canvas once the owner attached it: the frame measures it. */
  onCanvas: (viewport: HTMLElement) => void;
}
export interface DependencyMapView {
  /** One paint into a (possibly new) host. State/geometry remain frame-owned, not DOM-owned. */
  render: (host: HTMLElement, input: DependencyMapViewInput) => void;
  /** One paint of a change's map into a (possibly new) host; `update` and `mount` repaint whichever was given last. */
  renderChange: (host: HTMLElement, input: ChangeMapViewInput) => void;
  /** Rebind after root replacement (paints with the last input). */
  mount: (host: HTMLElement) => void;
  update: (input: DependencyMapViewInput) => void;
  /** Apply an action-local controller command: viewport, focus, capture or announcement. */
  command: (command: MapInteractionCommand) => void;
  /** Retire delivered and pending speech without removing the persistent live region. */
  clearAnnouncements: () => void;
  /** Close and retire the frame-local help disclosure. */
  clearHelp: () => void;
  /** Hidden, left or disposed: revoke the stored and painted arrow-motion permission in place
   * (no repaint). Only a later paint with fresh permission can restore it. */
  revokeMotion: () => void;
  dispose: () => void;
}
/** QA vocabulary: map-region data-{state,current,revision,tasks,edges,highlight}; map-card-ID
 * data-{task,x,y,status,readiness,unlocks,related}; SVG paths data-{from,to,path}, marker-end;
 * map-{state,viewport,world,inspector,group,status,list,retry,help}; toolbar map-{zoom-in,
 * zoom-out,zoom-level,fit-all,focus-current,pan-left,pan-right,pan-up,pan-down}; one per-frame
 * map-announcer outside the root; plan-view, plan-view-{list,map}. Attribution (S4): card
 * data-{attribution,live}, map-card-who-ID, map-card-live-ID; inspector map-attribution
 * data-{assignment,live} with map-attribution-live, present only for proven session activity.
 * Wide board: map-inspector data-placement="over" (hidden without a selection) and map-inspector-close.
 * No data-reading article.
 * These describe semantic facts, not styling or incidental DOM nesting.
 */
let instances = 0;

/**
 * Map CSS lives only with the map (Work Status, which never mounts it, ships none). One
 * `<style data-map-style>` per document in `<head>`, after the shared sheet and outside every
 * repainted root, so remounts and root replacement neither duplicate nor drop it.
 */
function ensureMapStyle(doc: Document) {
  if (doc.head.querySelector('style[data-map-style]')) return;
  const style = doc.createElement('style');
  style.dataset.mapStyle = '';
  style.textContent = MAP_CSS;
  doc.head.append(style);
}

export function createDependencyMapView(): DependencyMapView {
  let host: HTMLElement | null = null, input: DependencyMapViewInput | null = null;
  // A change's map (`renderChange`) paints through the same view; only one of the two inputs is held at a time.
  let changeInput: ChangeMapViewInput | null = null;
  const lang = (): InterfaceLanguage => (input ?? changeInput)?.language ?? 'en';
  const uid = `ap-map-${++instances}`;
  // Native scroll position of the read-only canvas, kept across root replacement for the same plan only.
  let scroll = { key: '', left: 0, top: 0 };
  let focusCard: string | null = null;
  let observer: ResizeObserver | null = null, canvasWidth = 0;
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
  // Latest announcement token and its deferred repeat frame, if any.
  let spoken = 0, speakFrame = 0;
  let pendingFocus: { id: string | null; generation: number; reveal?: boolean } | null = null;
  let painted = { key: '', viewport: null as HTMLElement | null };
  // The rail canvas's document top, kept across root replacement so a repaint starts at the right height.
  let railTop: number | null = null;
  const placeRail = (node: HTMLElement) => {
    if (!node.getClientRects().length) return; // a hidden frame has no layout to measure
    const top = Math.round(node.getBoundingClientRect().top + (node.ownerDocument.scrollingElement?.scrollTop ?? 0));
    if (top === railTop && node.style.getPropertyValue('--ap-map-top')) return;
    railTop = top;
    node.style.setProperty('--ap-map-top', `${top}px`);
  };
  let listening: Document | null = null, announcer: HTMLElement | null = null;
  // Controller speech waits one task (after this turn's focus and any repaint's restore; a timer, not
  // an animation frame, so a throttled window can't hold it back). A
  // selection description is dropped when its own card took focus: the card's name already says
  // it, so it is spoken once (from the focus), not twice. Everything else is spoken.
  let speech: { text: string; message?: MapAnnouncement; selection: string | null; focus: string | null; identity: string | null; generation: number; timer: ReturnType<typeof setTimeout> | undefined } | null = null;
  // The task a `selection` command named in this turn (cleared at the end of the turn), and the
  // card a pointer press just moved focus onto (cleared once its click has dispatched).
  let turnSelection: string | null = null, pointerFocused: string | null = null;
  // Each painted card's name without the selection-relative Upstream/Downstream phrase.
  let baseNames = new Map<string, string>();
  const binding = () => input?.interaction ?? changeInput?.interaction ?? null;
  let helpNode: HTMLDetailsElement | null = null, helpIdentity: string | null = null;
  let removeHelpListeners = () => {};
  let outsidePointer: number | null = null, outsideTimer: ReturnType<typeof setTimeout> | null = null;
  function cancelOutside() { if (outsideTimer !== null) clearTimeout(outsideTimer); outsideTimer = null; outsidePointer = null; }
  function clearHelp() { removeHelpListeners(); removeHelpListeners = () => {}; cancelOutside(); if (helpNode) helpNode.open = false; helpNode = null; helpIdentity = null; }


  function dropSpeech() { if (speech) clearTimeout(speech.timer); speech = null; }
  function clearAnnouncements() {
    dropSpeech(); turnSelection = pointerFocused = null;
    if (speakFrame) cancelAnimationFrame(speakFrame);
    speakFrame = 0; spoken++;
    if (announcer?.textContent) announcer.textContent = '';
  }
  function queueSpeech(text: string, message?: MapAnnouncement) {
    const b = binding(); if (!b || !text) return;
    dropSpeech();
    const { identity, generation } = b.state();
    // Reconcile can emit the first List → Map selection before render supplies its
    // ready picture. Resolve the title at delivery, not against the loading input.
    const item = { text, message, selection: turnSelection, focus: null as string | null, identity, generation, timer: undefined as ReturnType<typeof setTimeout> | undefined };
    if (item.selection && item.selection === pointerFocused) item.focus = item.selection;
    item.timer = setTimeout(() => {
      if (speech !== item) return;
      speech = null;
      const now = binding()?.state();
      if (!now?.active || now.identity !== item.identity || now.generation !== item.generation) return;
      const active = document.activeElement as HTMLElement | null;
      // Only the selection description itself ("<title>. <state>. …") can be dropped.
      if (item.message?.kind === 'selection' && item.selection && item.focus === item.selection && document.hasFocus() && active?.matches('.ap-map-card') && active.dataset.task === item.selection) return;
      // A change's map words its own announcements (artifacts, not tasks): its text is final.
      const text = item.message && !changeInput ? mapAnnouncementText(item.message, lang()) : item.text;
      const card = item.message?.kind === 'selection' && item.selection && !changeInput
        ? viewportNode?.querySelector<HTMLButtonElement>(`.ap-map-card[data-task="${CSS.escape(item.selection)}"]`) : null;
      const unlock = card && (deferredCardSpeech.get(card)?.description ?? card.getAttribute('aria-description'));
      announce(unlock ? `${text}${lang() === 'zh-CN' ? '' : ' '}${unlock}` : text);
    }, 0);
    speech = item;
  }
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

  function announce(raw: string) {
    const node = announcer, b = binding(); if (!node || !raw || !b) return;
    const text = raw;
    dropSpeech(); // a direct outcome (zoom, pan) is newer than any queued controller message
    // A newer message always wins: it cancels any deferred repeat still waiting for its frame.
    const token = ++spoken;
    if (speakFrame) { cancelAnimationFrame(speakFrame); speakFrame = 0; }
    if (node.textContent !== text) { node.textContent = text; return; }
    // Same words again still speak: clear, then set on the next frame. The repeat belongs to this
    // action only: leaving Map, a reading change, retirement or disposal drops it.
    const { identity, generation } = b.state();
    node.textContent = '';
    speakFrame = requestAnimationFrame(() => {
      speakFrame = 0;
      const now = binding()?.state();
      if (token === spoken && announcer === node && now?.active && now.identity === identity && now.generation === generation) node.textContent = text;
    });
  }
  /**
   * Slot extents of the shown cards, the layout they come from, whether the board's selection panel covers the
   * right edge, and the viewport size measured at paint (a resize repaints through the controller's canvas
   * measurement, which measures again).
   */
  let fade: { left: number; right: number; layout: MapLayout; covered: boolean; width: number; height: number } | null = null;
  /** One layout read per paint (never per frame): the viewport size the fade is computed against. */
  function measureFade() {
    const v = viewportNode;
    if (fade && v?.isConnected) { fade.width = v.clientWidth; fade.height = v.clientHeight; }
  }
  /**
   * Edge fade: per side, only while content continues past that edge of the frame. A side stays clear while
   * the focused or selected card is visible and reaches that side's strip, so a focus ring or selection outline
   * is never dimmed, and the right side stays clear while the board's selection panel covers that edge. Forced
   * colours are handled in CSS. Per frame (pan, zoom, Fit) this reads only the transform, the state and the
   * focused element; the size and the content extents are cached at paint, so it forces no style or layout.
   */
  function updateFade() {
    const v = viewportNode, f = fade, b = binding();
    if (!v?.isConnected || !f || !b || f.width <= 0) return;
    const st = b.state();
    const active = v.ownerDocument.activeElement, focused = active && v.contains(active) ? active.closest('.ap-map-card')?.getAttribute('data-task') : null;
    const keep = [focused, st.selected].flatMap(id => { const slot = id ? f.layout.positions.get(id) : undefined; return slot ? [slot] : []; });
    const { left, right } = mapFade(st.transform, f, f, f.covered, keep, f.layout.metrics);
    v.toggleAttribute('data-fade-left', left); v.toggleAttribute('data-fade-right', right);
  }
  function applyViewport() {
    const b = binding(); if (!b || !worldNode) return;
    regionNode?.querySelector('[data-testid="map-follow-working"]')?.setAttribute('aria-pressed', String(!!b.state().following));
    const t = b.state().transform;
    // Slot coordinates are unpadded; the world carries PAD of padding on every side.
    worldNode.style.transform = `translate(${t.x - PAD * t.zoom}px,${t.y - PAD * t.zoom}px) scale(${t.zoom})`;
    worldNode.style.setProperty('--ap-map-zoom', String(t.zoom));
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
    if (input?.motion) input = { ...input, motion: false };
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
  const onPress = () => { binding()?.dispatch({ type: 'press' }); };
  // The canvas's own listener takes a background tap's click. One that lands anywhere else activates nothing.
  const onClick = (e: MouseEvent) => {
    if (!e.detail || onBackground(e.target)) return;
    if (binding()?.dispatch({ type: 'click', pointerId: (e as PointerEvent).pointerId, background: false })) { e.preventDefault(); e.stopImmediatePropagation(); }
  };
  const onFocusIn = (e: FocusEvent) => { const t = e.target as Element | null; if (t?.closest) { binding()?.focusOwner(!!t.closest('[data-testid="map-region"],[data-map-focus-owner]')); binding()?.dispatch({ type: 'canvas-focus', id: t.closest<HTMLElement>('[data-testid="map-viewport"] button[data-task]')?.dataset.task ?? null }); } };
  const onBlur = () => binding()?.focusOwner(false);
  function listen(doc: Document) {
    if (listening === doc) return;
    unlisten(); listening = doc;
    doc.addEventListener('pointermove', onMove); doc.addEventListener('pointerup', onEnd); doc.addEventListener('pointercancel', onEnd);
    doc.addEventListener('pointerdown', onPress, true); doc.addEventListener('click', onClick, true);
    doc.addEventListener('focusin', onFocusIn); doc.defaultView?.addEventListener('blur', onBlur);
  }
  function unlisten() {
    const doc = listening; if (!doc) return; listening = null;
    doc.removeEventListener('pointermove', onMove); doc.removeEventListener('pointerup', onEnd); doc.removeEventListener('pointercancel', onEnd);
    doc.removeEventListener('pointerdown', onPress, true); doc.removeEventListener('click', onClick, true);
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

  /** After the owner attached an interactive paint: rail height, screen continuity, gestures in flight, pending focus, fade. */
  function restoreCanvas(viewport: HTMLElement, b: MapInteractionBinding, before: number | null, frame: 'board' | 'rail') {
    if (frame === 'rail') placeRail(viewport);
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
    measureFade(); updateFade(); // measured only once the owner has attached this root
    return true;
  }

  /** The zoom level as one spoken sentence. */
  const zoomSentence = (zoom: number) => { const language = lang(); return `${COPY[language].zoom(zoomText(zoom, language))}${language === 'zh-CN' ? '。' : '.'}`; };
  /**
   * The interactive canvas's own listeners: scoped keys, Tab reveal, the edge fade, pointer/touch gestures and wheel
   * panning. `panel`: the board's selection panel width over the right edge (0: none). `escape`: a mode that Escape
   * leaves first (the completion preview); it returns whether it did.
   */
  function bindCanvas(viewport: HTMLElement, panel: number, escape: (() => boolean) | null) {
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
    // Tab into an off-screen roving card: pan just enough to show it (no selection change). Passive
    // focus restoration after a repaint (e.g. an unchanged poll) never pans: the reader's pan stays.
    viewport.addEventListener('focusin', e => {
      const card = e.target as HTMLElement, bb = binding();
      if (!bb || restoring || suppressFocusReveal || !card.classList.contains('ap-map-card')) return;
      const r = card.getBoundingClientRect(), box = viewport.getBoundingClientRect(), inset = 8;
      const shift = (start: number, end: number, lo: number, hi: number) => start < lo + inset ? lo + inset - start : end > hi - inset ? Math.max(lo + inset - start, hi - inset - end) : 0;
      // While the selection panel is open it covers the canvas's right edge: stay clear of it.
      const right = box.right - (panel && bb.state().selected ? panel + MAP_PANEL.margin : 0);
      const dx = shift(r.left, r.right, box.left, right), dy = shift(r.top, r.bottom, box.top, box.bottom);
      if (dx || dy) { bb.dispatch({ type: 'pan', x: dx, y: dy }); applyViewport(); }
      revealInPage(card);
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

  function paint() {
    observer?.disconnect(); observer = null;
    const previousHelp = helpNode, previousIdentity = helpIdentity;
    const wasOpen = previousHelp?.open ?? false;
    removeHelpListeners(); removeHelpListeners = () => {}; helpNode = null;
    baseNames = new Map();
    if (!host || !input) return;
    // The owner restores focus synchronously after attaching this paint's root; this microtask runs
    // after that, so the restoration's focusin is recognised as passive.
    restoring = true; queueMicrotask(() => { restoring = false; });
    const v = input, b = v.interaction ?? null;
    const language = v.language ?? 'en', c = COPY[language], marks = MARK_TEXT[language];
    const sentenceEnd = language === 'zh-CN' ? '。' : '.';
    const count = (n: number, kind: keyof typeof EN.counts) => mapCount(n, kind, language);
    if (b) { listen(host.ownerDocument); announcer = mapAnnouncer(host.ownerDocument); }
    const st = b?.state() ?? null;
    // Wide board: the selection panel over the canvas's right edge (0: the stacked inspector).
    const panel = b && v.frame === 'board' ? Math.max(0, v.panel ?? 0) : 0;
    // Unavailable/not found never draw a diagram, even when the coordinator still holds an older
    // picture (e.g. replacement detail without usable identity): no stale map presented as Updating.
    const retainedUnavailable = !!v.picture && (v.state === 'unavailable' || v.state === 'not-found');
    const p = retainedUnavailable ? null : v.picture, layout = p ? v.layout : null;
    const region = testid(el('article', 'ap-map'), 'map-region');
    regionNode = region; motionCounts = null;
    region.setAttribute('role', 'region');
    if (st?.identity) region.dataset.mapIdentity = st.identity;
    region.dataset.frame = v.frame;
    region.setAttribute('aria-labelledby', `${uid}-title`);
    region.dataset.state = v.state; region.dataset.current = String(v.current);
    region.dataset.revision = String(p?.graph.revision ?? '');
    region.dataset.tasks = String(layout?.order.length ?? 0); region.dataset.edges = String(layout?.edges.length ?? 0);
    if (b) region.dataset.interactive = '';
    if (v.coarse) region.dataset.pointer = 'coarse';

    const listButton = (parent: Element) => button(parent, 'map-list', c.viewList, () => v.onList(v.selected), 'outline');
    const retryButton = (parent: Element) => button(parent, 'map-retry', c.retry, v.onRetry, 'outline');

    // ── No diagram: loading, unavailable, not found, failed. View as list always stays reachable.
    if (!p) {
      if (v.viewSwitch) region.append(v.viewSwitch);
      const head = el('header', 'ap-map-head');
      const top = el('div', 'ap-map-top');
      const titles = el('div', 'ap-map-titles');
      titles.append(el('p', 'ap-h', c.heading));
      const heading = el('h2', 'ap-plan-title', v.state === 'unavailable' ? c.unavailable : v.state === 'not-found' ? c.notFound : v.state === 'error' ? c.error : v.state === 'updating' ? c.updatingMap : c.loading);
      heading.id = `${uid}-title`;
      titles.append(heading);
      const actions = el('div', 'ap-map-actions');
      listButton(actions);
      top.append(titles, actions);
      head.append(top);
      region.append(head);
      const state = testid(el('div', 'ap-map-notice'), 'map-state');
      state.dataset.state = v.state;
      if (v.state === 'unavailable') {
        state.dataset.tone = 'neutral';
        state.append(el('p', '', retainedUnavailable
          ? c.inconsistent : c.unsupported));
      } else if (v.state === 'not-found') {
        state.dataset.tone = 'neutral';
        state.append(el('p', '', c.missing));
      } else if (v.state === 'error') {
        state.dataset.tone = 'warning';
        const row = el('div', 'ap-map-notice-row');
        row.append(el('p', '', c.failed));
        retryButton(row);
        state.append(row);
      } else {
        state.dataset.tone = 'quiet';
        const row = el('div', 'ap-map-notice-row');
        if (v.state === 'updating') {
          const text = el('p');
          text.append(el('strong', '', c.updating), c.changed);
          row.append(text);
          retryButton(row);
        } else row.append(el('p', '', c.waitingPicture));
        state.append(row);
      }
      region.append(state);
      viewportNode = worldNode = zoomNode = null; painted = { key: '', viewport: null };
      host.replaceChildren(region);
      return;
    }

    // ── Picture facts (all from one consistent picture)
    const plan = p.detail.plan, items = p.detail.detail.items;
    const byId = new Map(items.map(i => [i.id, i]));
    const tasks = items.filter(i => i.kind === 'task'), groups = items.filter(i => i.kind === 'group');
    const stateCount = (status: ItemView['status']) => mapNumber(tasks.filter(i => i.status === status).length, language);
    region.removeAttribute('aria-labelledby');
    region.setAttribute('aria-label', `${plan.title}. ${count(tasks.length, 'task')}. ${c.stateCounts(stateCount('pending'), stateCount('working'), stateCount('blocked'), stateCount('done'), stateCount('skipped'))}`);
    const bound = p.detail.snapshot?.identity.binding;
    const needsYou = (item: ItemView) => plan.lifecycle === 'active' && v.current && bound?.verified && bound.sourceId === plan.sourceId && itemNeedsYou(plan, item);
    const stateWord = (item: ItemView, kind: Mark) => needsYou(item) ? c.needsYou : marks[kind];
    const facts = v.facts?.tasks;
    const childRows = new Map(p.detail.detail.relations?.children?.rows.map(r => [r.item, r]));
    const childProgress = (id: string) => {
      const child = childRows.get(id);
      return child && childTaskProgress(v.current ? child : { ...child, observed: null }, plan.sourceId, language, v.childNeedsYou);
    };
    const active = plan.lifecycle === 'active' && plan.cleanup?.state !== 'archived';
    const guidance = active && v.current;
    const ancestors = (id: string) => {
      const out: ItemView[] = []; const seen = new Set<string>([id]);
      for (let i = byId.get(id); i?.parentId && !seen.has(i.parentId);) { seen.add(i.parentId); i = byId.get(i.parentId); if (i) out.unshift(i); }
      return out;
    };
    const groupPath = (id: string) => ancestors(id).filter(g => g.kind === 'group').map(g => g.title);
    const groupIds = new Set(groups.map(g => g.id));
    const groupGone = v.group !== null && v.group !== '' && !groupIds.has(v.group);
    const inGroup = (id: string) => {
      if (v.group === null) return true;
      const chain = ancestors(id).filter(g => g.kind === 'group');
      return v.group === '' ? chain.length === 0 : chain.some(g => g.id === v.group);
    };
    const match = statusMatch(v.status);
    const visible = new Set(tasks.filter(i => (!match || match(i)) && inGroup(i.id)).map(i => i.id));
    const edges = layout?.edges ?? [];
    const shownEdges = edges.filter(([a, b]) => visible.has(a) && visible.has(b));
    const hiddenTasks = (layout?.order.length ?? tasks.length) - [...visible].filter(id => layout?.positions.has(id) ?? true).length;
    const hiddenEdges = edges.length - shownEdges.length;
    // Direct counts per task, and relationships of a shown task whose other end the filters hide.
    const inCount = new Map<string, number>(), outCount = new Map<string, number>(), hiddenRelCount = new Map<string, number>();
    const bump = (m: Map<string, number>, k: string) => m.set(k, (m.get(k) ?? 0) + 1);
    for (const [a, z] of edges) { bump(outCount, a); bump(inCount, z); if (visible.has(a) !== visible.has(z)) bump(hiddenRelCount, visible.has(a) ? a : z); }
    const relations = p.detail.detail.relations;
    const reading = v.reading;
    const previewAvailable = guidance && reading && facts && relations?.coverage === 'complete'
      && tasks.filter(i => canAssumeCompletion(i.status)).length >= 2;
    const saved = reading?.preview;
    const assumed = previewAvailable && saved?.revision === plan.revision && saved.token === relations.token
      ? new Set(saved.selected) : null;
    const outcomes = assumed && facts ? completionOutcomes(facts, assumed) : null;
    const newlyReady = new Set(outcomes?.ready);
    const remaining = new Set<string>();
    for (const wait of outcomes?.waiting.values() ?? []) {
      for (const pr of wait.prerequisites) if (pr.kind === 'task' && !pr.plan) remaining.add(pr.id);
    }
    const previewCopy = PREVIEW_COPY[language];
    const exitPreview = () => reading?.set({ preview: null }, root => {
      const target = root.querySelector<HTMLElement>('.ap-map-card[tabindex="0"]') ?? root.querySelector<HTMLElement>('[data-testid="map-preview-start"] button');
      target?.focus({ preventScroll: true });
    });
    const setAssumed = (ids: string[], focusCard = false) => {
      if (!previewAvailable) return;
      reading.set({ preview: { revision: plan.revision, token: relations.token, selected: ids } }, focusCard
        ? root => root.querySelector<HTMLElement>('.ap-map-card[tabindex="0"]')?.focus({ preventScroll: true }) : undefined);
    };
    const externalPrereqs = relations?.requires ?? [];
    const externalDependents = relations?.requiredBy ?? [];
    const hasExternal = externalPrereqs.length > 0;
    const unknownLabel = { en: 'Unknown', ru: 'Неизвестно', 'zh-CN': '未知' }[language];
    const incompleteLabel = INCOMPLETE_PREREQUISITES[language];
    const externalKey = (endpoint: { plan: string; item: string }) => `${plan.sourceId}/${endpoint.plan}/${endpoint.item}`;
    const anyRecorded = hasExternal || items.some(i => i.dependencies?.length);
    const groupOwned = groups.filter(g => g.dependencies?.length);
    const unlocking = (id: string) => guidance && byId.get(id)?.status !== 'skipped' ? [...facts?.get(id)?.unlocksNext ?? []] : [];
    const externalUnlocking = (id: string) => guidance && byId.get(id)?.status !== 'skipped' ? facts?.get(id)?.externalUnlocks?.map(externalKey) ?? [] : [];
    const titleOf = (id: string) => byId.get(id)?.title ?? id;
    const sessionName: SessionLabel = v.label ?? ((sid, grammar) => sessionLabel(sid, EMPTY_LIVE, language, grammar));
    const copies = new Map<string, MapAttributionCopy>();
    const attributionOf = (id: string) => {
      let c = copies.get(id);
      if (!c) copies.set(id, c = attributionCopy(v.attribution?.get(id), v.current, p.graph.revision, sessionName, language));
      return c;
    };
    const selected = v.selected && byId.get(v.selected)?.kind === 'task' ? byId.get(v.selected)! : null;
    // Upstream/downstream emphasis: fresh on-demand closure walks for the selection only.
    const upstreamSet = !assumed && selected && layout ? v.facts?.upstream(selected.id) ?? null : null;
    const downstreamSet = !assumed && selected && layout ? v.facts?.downstream(selected.id) ?? null : null;
    const related = (id: string) => upstreamSet?.has(id) ? 'upstream' : downstreamSet?.has(id) ? 'downstream' : null;
    const highlight = !assumed && !!selected && visible.has(selected.id);
    if (highlight) region.dataset.highlight = 'true';
    const roving = b ? st!.roving && visible.has(st!.roving) ? st!.roving : layout?.order.find(id => visible.has(id)) ?? null : null;

    // ── State and dependency context; title/progress/counts belong to the shell.
    const head = el('header', 'ap-map-head');
    const heading = testid(el('h2', 'ap-plan-title', plan.title), 'map-title');
    heading.id = `${uid}-title`;
    // The shell already owns the title/progress/counts. Keep the literal title as a stable QA hook,
    // but not another visible or accessible heading.
    heading.hidden = true;
    head.append(heading);

    // State line: quiet when current; Updating/failed keep the last consistent picture, labelled.
    const state = testid(el('div', 'ap-map-notice'), 'map-state');
    state.dataset.state = v.state;
    const stateRow = el('div', 'ap-map-notice-row');
    if (v.current && v.state === 'ready') {
      state.dataset.tone = 'none';
      stateRow.append(el('p', 'ap-sr', c.showing(p.graph.revision)));
    } else if (v.state === 'error') {
      state.dataset.tone = 'warning';
      stateRow.append(el('p', '', c.latestFailed(p.graph.revision)));
      retryButton(stateRow);
    } else {
      state.dataset.tone = 'quiet';
      const text = el('p');
      text.append(el('strong', '', c.updating), c.retained(p.graph.revision));
      stateRow.append(text);
      retryButton(stateRow);
    }
    state.append(stateRow);

    // Recorded-information qualification and D5 statements.
    const context = testid(el('p', 'ap-map-context'), 'map-context');
    // A taskless plan keeps its explanation AND the dependency statement that is true for it: D5's exact
    // sentence when nothing records prerequisites; group-owned prerequisites get the task-to-task wording.
    if (!tasks.length) context.append(groups.length ? c.groupsOnly : c.noTasksYet);
    if (relations === null || relations?.coverage === 'partial') context.append(el('strong', '', incompleteLabel));
    else if (!anyRecorded) context.append(el('strong', '', c.noPrerequisites), tasks.length ? c.listOrder : '.');
    else if (!edges.length && !hasExternal) context.append(el('strong', '', c.noTaskPrerequisites), c.groupArrows);
    else context.hidden = true;
    head.append(state, context);
    head.hidden = v.current && v.state === 'ready' && context.hidden;
    region.append(head);

    // ── Controls: Show all / Unfinished (the list's pressed pair and predicate) and group subtree filter.
    const controls = el('div', 'ap-map-controls');
    controls.setAttribute('role', 'group');
    controls.setAttribute('aria-label', c.filters);
    const status = testid(el('div', 'ap-map-pair'), 'map-status');
    status.setAttribute('role', 'group');
    status.setAttribute('aria-label', c.showTasks);
    status.dataset.mode = v.status;
    for (const [value, label] of [['all', c.all], ['unfinished', c.unfinished]] as const) {
      const holder = button(status, `map-status-${value}`, label, () => { if (v.status !== value) v.onStatus(value); }, v.status === value ? 'outline' : 'ghost');
      holder.querySelector('button')?.setAttribute('aria-pressed', String(v.status === value));
    }
    const field = (label: string, control: HTMLSelectElement) => { const f = el('label', 'ap-map-field'); f.append(el('span', 'ap-map-field-label', label), control); return f; };
    const group = testid(el('select', 'ap-map-select'), 'map-group');
    const option = (value: string, label: string) => { const o = el('option', '', label); o.value = value; group.append(o); };
    option('*', c.allGroups); option('', c.noGroup);
    for (const g of groups) option(g.id, [...groupPath(g.id), g.title].join(' › '));
    if (groupGone) option(v.group!, c.groupGone);
    group.value = v.group ?? '*'; group.onchange = () => v.onGroup(group.value === '*' ? null : group.value);
    controls.append(status, field(c.group, group));
    const hidden = testid(el('p', 'ap-map-hidden'), 'map-hidden');
    Object.assign(hidden.dataset, { tasks: String(hiddenTasks), edges: String(hiddenEdges) });
    if (tasks.length) {
      hidden.textContent = hiddenTasks
        ? c.filtered(mapNumber(visible.size, language), count(tasks.length, 'task'), count(hiddenTasks, 'task'), hiddenEdges ? count(hiddenEdges, 'arrow') : '')
        : c.allShown(count(tasks.length, 'task'), edges.length ? count(edges.length, 'arrow') : '');
    }
    controls.append(hidden);
    const filtered = v.status !== 'all' || v.group !== null;
    if (filtered) {
      const line = testid(el('div', 'ap-map-filter-line'), 'map-filter-line');
      line.append(el('span', '', hidden.textContent ?? ''));
      button(line, 'map-filter-clear', c.clearFilters, () => {
        if (b) b.dispatch({ type: 'filters', status: 'all', group: null });
        else { v.onStatus('all'); v.onGroup(null); }
      }, 'ghost');
      region.append(line);
    }

    // ── Body: stage (toolbar + canvas) and inspector (beside on a wide board, stacked in the rail)
    const body = el('div', 'ap-map-body');
    const stage = el('div', 'ap-map-stage');
    const viewport = testid(el('div', 'ap-map-viewport'), 'map-viewport');
    viewport.setAttribute('role', 'region');
    viewport.setAttribute('aria-label', c.taskMap);
    const scrollKey = `${plan.key}`;
    const helpId = `${uid}-help`;
    let world: HTMLElement | null = null;
    let toolbar: HTMLElement | null = null;
    if (layout && b) {
      // Reserve space above and below a full-size row so a drag can start on the canvas.
      const paddedRow = singleRow(layout) && (v.frame === 'board' || v.coarse);
      const content = !layout.order.length ? 180 : paddedRow
        ? layout.metrics.height + 2 * 48
        : Math.ceil(layout.height * (v.coarse ? 1 : MAP_ZOOM.readable) + 2 * mapFrameInset(v.frame, !!v.coarse));
      viewport.style.height = mapViewportHeight(v.frame, !!v.coarse, content);
      if (v.frame === 'board' && !v.coarse && layout.order.length) {
        const { height, rowGap } = layout.metrics;
        // Four full-size rows in the canvas, plus framing room and the two viewport borders.
        viewport.style.setProperty('--ap-map-plan-board-floor', `${4 * height + 3 * rowGap + MAP_FRAME_PADDING + 2}px`);
      }
      if (v.frame === 'rail' && railTop !== null) viewport.style.setProperty('--ap-map-top', `${railTop}px`);
    }
    if (b) {
      viewport.dataset.interactive = '';
      viewport.setAttribute('aria-describedby', helpId);
      if (st!.dragging !== null) viewport.dataset.dragging = '';
      const t0 = st!.transform;
      toolbar = testid(el('div', 'ap-map-toolbar'), 'map-toolbar');
      toolbar.setAttribute('role', 'group');
      toolbar.setAttribute('aria-label', c.mapView);
      const tool = mapTool;
      const zoomBy = (factor: number) => { const bb = binding(); if (bb?.dispatch({ type: 'zoom', factor })) { zoomFeedback(); announce(`${c.zoom(zoomText(bb.state().transform.zoom, language))}${sentenceEnd}`); } };
      const zoomSet = el('div', 'ap-map-tool-set');
      zoomNode = testid(el('span', 'ap-map-zoom', zoomText(t0.zoom, language)), 'map-zoom-level');
      zoomNode.hidden = true;
      zoomNode.setAttribute('aria-label', c.zoom(zoomText(t0.zoom, language)));
      zoomSet.append(tool('map-zoom-out', 'zoom-out', c.zoomOut, () => zoomBy(1 / MAP_ZOOM.step)), tool('map-zoom-in', 'zoom-in', c.zoomIn, () => zoomBy(MAP_ZOOM.step)));
      const fit = tool('map-fit-all', 'fit', c.fit(count(visible.size, 'task'), visible.size === 1), () => binding()?.dispatch({ type: 'fit' }));
      const current = tool('map-focus-current', 'current', c.current, () => binding()?.dispatch({ type: 'current' }));
      if (v.viewSwitch) toolbar.append(v.viewSwitch);
      const followLabel = { en: 'Follow work', ru: 'Следить за работой', 'zh-CN': '跟随工作' }[language];
      const follow = tool('map-follow-working', 'follow', followLabel, () => binding()?.dispatch({ type: 'follow' }), true);
      follow.setAttribute('aria-label', followLabel);
      follow.title = followLabel;
      follow.setAttribute('aria-pressed', String(!!st!.following));
      follow.disabled = !guidance;
      toolbar.append(zoomSet, fit, current, follow, zoomNode);
      stage.append(toolbar);

      bindCanvas(viewport, panel, assumed ? () => { exitPreview(); return true; } : null);
    } else {
      if (scroll.key !== scrollKey) scroll = { key: scrollKey, left: 0, top: 0 };
      viewport.addEventListener('scroll', () => { scroll = { key: scrollKey, left: viewport.scrollLeft, top: viewport.scrollTop }; }, { passive: true });
    }

    if (layout) {
      const m = layout.metrics;
      world = testid(el('div', 'ap-map-world'), 'map-world');
      const width = layout.width + PAD * 2, height = layout.height + PAD * 2;
      world.style.width = `${width}px`; world.style.height = `${height}px`;
      if (b) {
        const t = st!.transform;
        world.style.transformOrigin = '0 0';
        world.style.transform = `translate(${t.x - PAD * t.zoom}px,${t.y - PAD * t.zoom}px) scale(${t.zoom})`;
        world.style.setProperty('--ap-map-zoom', String(t.zoom));
      }
      const svg = arrowLayer(width, height, uid);
      // Working beads that may move live in their own small decorative layer (same size, viewBox and
      // world transform), so a moving dash never invalidates the full arrow drawing. Off-chain beads
      // during a selection are stationary and stay with the static drawing.
      const flowLayer = document.createElementNS(SVG, 'svg');
      flowLayer.setAttribute('class', 'ap-map-edges ap-map-flows');
      for (const k of ['width', 'height', 'viewBox']) flowLayer.setAttribute(k, svg.getAttribute(k)!);
      flowLayer.setAttribute('aria-hidden', 'true'); flowLayer.setAttribute('focusable', 'false');
      const cues = !assumed && arrowCuesEligible(plan, v);
      const arrowPath = arrowPaths(layout, shownEdges);
      const onPath: SVGPathElement[] = [];
      const sel = selected?.id;
      const chainOf = (from: string, to: string) => !highlight || !sel ? null : (to === sel || upstreamSet?.has(to)) && upstreamSet?.has(from) ? 'upstream' as const : (from === sel || downstreamSet?.has(from)) && downstreamSet?.has(to) ? 'downstream' as const : null;
      const flows = cues ? arrowFlowCount(shownEdges, id => byId.get(id)?.status, id => visible.has(id), highlight && sel ? (a, z) => !!chainOf(a, z) : null) : 0;
      for (const [from, to] of shownEdges) {
        const d = arrowPath(from, to);
        const prereq = byId.get(from)?.status;
        const tone = prereq === 'done' || prereq === 'skipped' ? 'quiet' : 'open';
        const cue = cues ? arrowCue(prereq, byId.get(to)?.status) : null;
        const path = document.createElementNS(SVG, 'path');
        path.setAttribute('class', 'ap-map-edge');
        path.dataset.tone = tone;
        if (outcomes && (newlyReady.has(to) || outcomes.waiting.has(to))) {
          if (assumed?.has(from)) path.dataset.preview = 'assumed';
          else if (remaining.has(from) && prereq !== 'done') path.dataset.preview = 'remaining';
        }
        if (!assumed && prereq === 'skipped') path.dataset.skipped = 'true';
        if (cue) path.dataset.arrow = cue;
        path.setAttribute('data-from', from); path.setAttribute('data-to', to);
        path.setAttribute('d', d);
        // An edge lies on the selection's chain when both ends are in its upstream (or downstream) closure.
        const way = chainOf(from, to);
        if (way) path.dataset.path = way;
        path.setAttribute('marker-end', `url(#${uid}-arrow-${cue === 'blocked' ? way ? 'blocked-path' : 'blocked' : way ? 'path' : cue ?? tone})`);
        if (way) onPath.push(path); else svg.append(path);
        if (cue === 'working') {
          // Decorative beads over the canonical edge; never data-from/data-to, so counts stay single.
          const bead = document.createElementNS(SVG, 'path');
          bead.setAttribute('class', 'ap-map-bead');
          bead.setAttribute('d', d);
          bead.dataset.flowFrom = from; bead.dataset.flowTo = to;
          if (way) bead.dataset.chain = way;
          if (highlight && !way) svg.append(bead);
          else flowLayer.append(bead);
        }
      }
      svg.append(...onPath); // chain arrows paint above the rest
      world.append(svg);
      if (flowLayer.firstChild) world.append(flowLayer);
      region.dataset.flows = String(flows);
      // Motion needs this paint's affirmative permission and an interactive viewport (zoom bound).
      motionCounts = v.motion === true && cues && b ? { arrows: edges.length, flows } : null;
      applyMotion(st?.transform.zoom ?? 0);

      for (const id of layout.order) {
        if (!visible.has(id)) continue;
        const i = byId.get(id), slot = layout.positions.get(id);
        if (!i || !slot) continue;
        const fact = facts?.get(id), kind = markOf(i, fact, guidance), unlocks = [...unlocking(id), ...externalUnlocking(id)];
        const card = testid(el('button', 'ap-map-card'), `map-card-${id}`);
        card.type = 'button';
        Object.assign(card.dataset, { task: id, x: String(slot.x), y: String(slot.y), status: i.status, readiness: guidance ? fact?.group ?? '' : '', unlocks: unlocks.join(','), mark: kind });
        if (selected?.id === id) card.setAttribute('aria-current', 'true');
        const previewRole = assumed?.has(id) ? 'assumed' : newlyReady.has(id) ? 'ready'
          : remaining.has(id) ? 'remaining' : outcomes?.waiting.has(id) ? 'waiting' : null;
        if (previewRole) card.dataset.preview = previewRole;
        if (assumed && canAssumeCompletion(i.status)) card.setAttribute('aria-pressed', String(assumed.has(id)));
        const rel = highlight ? related(id) : null;
        if (rel) card.dataset.related = rel;
        if (b) card.tabIndex = id === roving ? 0 : -1;
        Object.assign(card.style, { left: `${slot.x + PAD}px`, top: `${slot.y + PAD}px`, width: `${m.width}px`, height: `${m.height}px` });
        const path = groupPath(id);
        const prereqs = (inCount.get(id) ?? 0) + externalPrereqs.filter(r => r.item === id).length;
        const dependents = (outCount.get(id) ?? 0) + externalDependents.filter(r => r.item === id).length;
        const hiddenRel = hiddenRelCount.get(id) ?? 0;
        const statusRow = el('span', 'ap-map-card-status');
        statusRow.append(mark(kind), el('span', 'ap-map-card-word', stateWord(i, kind)));
        const title = el('span', 'ap-map-card-title', i.title);
        // A proven running session gets one line without taking the title's second line.
        const who = attributionOf(id);
        card.dataset.attribution = who.kind;
        card.append(title, statusRow);
        const child = childProgress(id);
        const assigned = v.current ? v.assignmentLine?.(id) : null;
        const runMark = assigned ? null : who.live;
        if (runMark) card.dataset.live = runMark.kind;
        if (assigned || (runMark && who.session)) {
          card.dataset.who = '';
          const line = testid(el('span', 'ap-map-card-who'), `map-card-who-${id}`);
          line.dataset.attribution = who.kind;
          const text = el('span', 'ap-map-card-who-text');
          // Session activity: a small square (status marks are round) placed on the assigned SESSION's
          // name, never beside the task's status words. Inline in this fixed line, so it moves nothing
          // else; its words are in the card's name and the inspector.
          if (runMark && who.session) {
            const live = testid(el('span', 'ap-map-live-mark'), `map-card-live-${id}`);
            live.dataset.live = runMark.kind; live.setAttribute('aria-hidden', 'true');
            text.append(live);
          }
          text.append(assigned ?? who.session ?? '');
          line.append(text);
          card.append(line);
        }
        if (child) card.append(testid(el('span', 'ap-map-card-child', `${child.label}: ${child.value}`), `map-child-plan-${id}`));
        // Use the spare metadata line for an unambiguous local prerequisite on a phone.
        // Assigned work, live sessions and child-plan progress retain their existing space.
        const dependency = i.dependencies?.[0];
        const namedPrerequisite = v.coarse && guidance && (i.status === 'working' || needsYou(i))
          && !assigned && !runMark && !child && prereqs === 1 && dependency && visible.has(dependency)
          ? titleOf(dependency) : null;
        if (namedPrerequisite) card.append(el('span', 'ap-map-card-prerequisite', `← ${namedPrerequisite}`));
        // Native focus speaks the card name and description without a live-region message.
        // Unlock guidance disappears while the picture is Updating; keep it out of the name
        // so that an unchanged focused task isn't read again as the guidance drops and returns.
        const name = [
          i.title, stateWord(i, kind), previewRole && previewCopy[previewRole], child && `${child.label}: ${child.value}`, assigned ?? (runMark ? who.session ?? '' : ''), runMark ? c.sessionOnly(runMark.text) : '',
          path.length ? c.groupPath(path.join(' › ')) : '',
          c.direct(count(prereqs, 'prerequisite'), count(dependents, 'dependent')),
          namedPrerequisite && `${c.prerequisites}: ${namedPrerequisite}`,
          hiddenRel ? c.hiddenRelated(count(hiddenRel, 'related')) : '',
        ].filter(Boolean).join(language === 'zh-CN' ? '。' : '. ');
        baseNames.set(id, name);
        card.setAttribute('aria-label', rel ? c.relative(name, rel === 'upstream' ? c.upstream : c.downstream) : name);
        if (unlocks.length) card.setAttribute('aria-description', `${c.unlocksFor(count(unlocks.length, 'task'))}${sentenceEnd}`);
        // A click whose press moved focus onto this card has already had its name spoken.
        card.onpointerdown = () => { pointerFocused = document.activeElement === card ? null : id; };
        card.onclick = e => {
          // The click a browser may still deliver after a finger panned or pinched is not a tap.
          if (b && suppressTap && e.detail > 0) { suppressTap = false; pointerFocused = null; return; }
          if (assumed && canAssumeCompletion(i.status)) {
            const next = new Set(reading?.current()?.preview?.selected);
            if (next.has(id)) next.delete(id); else next.add(id);
            setAssumed([...next]);
          }
          if (b) b.dispatch({ type: 'select', id }); else v.onSelect(id); pointerFocused = null;
        };
        world.append(card);
        // Chain tag: a label on the card's top edge, outside its clipped content, so it never competes
        // with status words or chips. Decorative: the card's name carries the same words.
        if (rel || previewRole) {
          const tag = el('span', 'ap-map-card-rel', previewRole ? previewCopy[previewRole] : rel === 'upstream' ? c.upstream : c.downstream);
          if (rel) tag.dataset.related = rel;
          if (previewRole) tag.dataset.preview = previewRole;
          tag.setAttribute('aria-hidden', 'true');
          Object.assign(tag.style, { left: `${slot.x + PAD + m.width - 10}px`, top: `${slot.y + PAD - 8}px` });
          world.append(tag);
        }
      }
      if (!tasks.length || !visible.size) {
        const empty = testid(el('div', 'ap-map-empty'), 'map-empty');
        if (!tasks.length) {
          empty.append(el('p', '', c.noCards));
          // One named focus target for an empty canvas.
          if (b) { viewport.tabIndex = 0; viewport.dataset.mapEmptyTarget = ''; viewport.setAttribute('aria-label', c.emptyMap); }
        } else {
          empty.append(el('p', '', groupGone ? c.gone : c.noMatches));
          const clear = el('div', 'ap-map-actions');
          const holder = button(clear, 'map-clear-filters', c.showAll, () => { if (b) b.dispatch({ type: 'filters', status: 'all', group: null }); else { if (v.status !== 'all') v.onStatus('all'); if (v.group !== null) v.onGroup(null); } }, 'outline');
          holder.querySelector('button')?.setAttribute('data-map-empty-target', '');
          empty.append(clear);
        }
        viewport.append(empty);
      }
      // Interactive canvas: the world is transformed, so the edge fade's mask lives on this untransformed layer
      // inside the viewport, never on the viewport itself (its border and corners stay crisp).
      if (b) { const layer = el('div', 'ap-map-layer'); layer.append(world); viewport.append(layer); } else viewport.append(world);
    }
    // Wide board: the canvas and the selection panel share one positioned box (the panel sits over
    // the canvas's right edge, after the canvas in DOM and Tab order); otherwise the inspector stacks.
    if (assumed) {
      const bar = testid(el('div', 'ap-map-preview-bar'), 'map-preview');
      bar.append(el('span', 'ap-note', previewCopy.guide));
      button(bar, 'map-preview-exit', previewCopy.exit, exitPreview, 'ghost');
      stage.append(bar);
    }
    const canvasBox = panel ? el('div', 'ap-map-canvas') : null;
    if (canvasBox) { canvasBox.append(viewport); stage.append(canvasBox); } else stage.append(viewport);
    if (assumed && outcomes) {
      const details = testid(el('details', 'ap-map-preview-results'), 'map-preview-results');
      const summary = el('summary', '', previewCopy.results);
      details.append(summary, el('p', 'ap-note', [previewCopy.assumed, ...[...assumed].map(titleOf)].join(' · ')));
      appendCompletionResults(details, outcomes, titleOf, language);
      stage.append(details);
    }
    body.append(stage);

    // ── Inspector: literal text only; relationships are explicit records, never inferred.
    const inspector = testid(el('section', 'ap-map-inspector'), 'map-inspector');
    inspector.setAttribute('aria-labelledby', `${uid}-inspector`);
    const ih = el('h3', 'ap-h', c.selected); ih.id = `${uid}-inspector`;
    inspector.hidden = !selected;
    if (selected) {
      inspector.tabIndex = 0;
      // Every layout can scroll internally; preserve only this reading's same-task position.
      inspector.dataset.scrollKey = `map-inspector|${st?.identity ?? plan.key}|${selected.id}`;
      // Stale rail details omit cues such as the "Ready after this" lines on dependents.
      inspector.toggleAttribute('data-scroll-transient', v.frame === 'rail' && !v.current);
    }
    if (panel) {
      inspector.dataset.placement = 'over';
      inspector.style.width = `${panel}px`;
      // Shown only with a selection: no empty panel.
      if (!selected) inspector.hidden = true;
      else {
        // A focusable, labelled region so long content scrolls by keyboard; never modal.
        const head = el('div', 'ap-map-inspector-head');
        const close = testid(el('button', 'ap-map-tool ap-map-close'), 'map-inspector-close');
        close.type = 'button';
        close.append(icon('close'));
        close.setAttribute('aria-label', c.closeDetails);
        close.title = c.closeDetails;
        // The same clear-selection action as a background click: “Selection cleared.”, focus to the card.
        close.onclick = () => { binding()?.dispatch({ type: 'clear' }); };
        head.append(ih, close);
        inspector.append(head);
      }
    }
    if (!inspector.firstChild) inspector.append(ih);
    if (!selected) {
      inspector.dataset.selected = '';
      inspector.append(el('p', 'ap-note', tasks.length ? c.select : c.noInspect));
    } else {
      const id = selected.id, fact = facts?.get(id), kind = markOf(selected, fact, guidance);
      inspector.dataset.selected = id;
      const status = el('p', 'ap-map-card-status');
      status.dataset.mark = kind;
      status.append(mark(kind), el('span', 'ap-map-card-word', stateWord(selected, kind)));
      if (!visible.has(id)) status.append(el('span', 'ap-map-tag', c.hidden));
      inspector.append(status, el('p', 'ap-map-inspector-title', selected.title));
      if (!assumed && previewAvailable && canAssumeCompletion(selected.status)) {
        button(inspector, 'map-preview-start', previewCopy.start, () => setAssumed([id], true), 'ghost');
      }
      const note = readinessNote(selected, fact, guidance, language);
      if (note) inspector.append(el('p', 'ap-note', note));
      const factsList = el('dl', 'ap-map-facts');
      const fact2 = (label: string, value: string | Node) => { const d = el('div'); d.append(el('dt', '', label)); const dd = el('dd'); dd.append(value); d.append(dd); factsList.append(d); };
      const child = childProgress(id);
      if (child) fact2(child.label, testid(el('span', '', child.value), `map-child-fact-${id}`));
      const path = groupPath(id);
      if (selected.status === 'blocked') {
        const bl = selected.reportedBlocker;
        fact2(c.reason, blockerPart(bl, 'reason', language));
        fact2(c.next, blockerPart(bl, 'nextAction', language));
      }
      if (factsList.firstChild) inspector.append(factsList);
      // Who: verified assignment, link-only and unverified context, reports and session activity,
      // each as its own recorded fact. Never “unassigned” for a missing projection.
      const who = attributionOf(id);
      const ws = testid(el('div', 'ap-map-rel ap-map-who'), 'map-attribution');
      Object.assign(ws.dataset, { assignment: who.kind, live: who.live?.kind ?? '' });
      // Only proven current session activity belongs in the compact summary. Full assignment and
      // report provenance already lives in Troubleshooting → Advanced details.
      const whoList = el('dl', 'ap-map-facts');
      const row = (label: string, testId: string, lines: (string | Node)[], note: string | null = null) => {
        const d = testid(el('div'), testId); d.append(el('dt', '', label));
        const dd = el('dd');
        lines.forEach((line, n) => { if (n) dd.append(el('br')); dd.append(line); });
        if (note) dd.append(el('span', 'ap-map-who-note', note));
        d.append(dd); whoList.append(d);
      };
      let activity: string | Node = who.activity;
      if (who.live) {
        // The mark is decorative here: the words beside it say the same thing.
        const mark = el('span', 'ap-map-live-mark'); mark.dataset.live = who.live.kind; mark.setAttribute('aria-hidden', 'true');
        const words = el('strong', 'ap-map-who-live'); words.dataset.live = who.live.kind;
        words.append(mark, who.live.text);
        activity = words;
      }
      if (who.live && who.session) {
        row(who.session, 'map-attribution-live', [activity]);
        ws.append(whoList);
        const open = v.sessionAction?.(v.attribution?.get(id)?.assignment?.childSessionId ?? '');
        if (open) ws.append(open);
        inspector.append(ws);
      }
      // Relationships: one row per recorded task (mark, title, a short state line). Empty sections are
      // left out. A dependent this task would unlock says so on its own row instead of its routine
      // “waiting” word; a word dropped from view stays in the row's accessible name.
      const unlockIds = new Set(unlocking(id)), unlockKeys = new Set(externalUnlocking(id));
      const relationList = (label: string, ids: readonly string[], testId: string, kindOf: 'upstream' | 'downstream',
        stubs: { key: string; status: Status | null }[]) => {
        const rows = ids.filter(rid => byId.has(rid));
        if (!rows.length && !stubs.length) return null;
        const sec = testid(el('div', 'ap-map-rel'), testId);
        sec.dataset.related = kindOf;
        sec.append(el('h4', 'ap-map-rel-h', label));
        const ul = el('ul', 'ap-map-rel-list');
        // Upstream rows always show their state. Downstream rows keep a routine word (waiting, or not
        // started while the map updates) for screen readers only, so routine rows stay quiet.
        const sub = (word: string, quiet: boolean, unlocks: boolean, hidden: boolean) => {
          const line = el('span', 'ap-map-rel-sub');
          const lead = el('span', 'ap-sr', `${word}${language === 'zh-CN' ? '，' : ', '}`);
          if (unlocks) line.append(lead, c.readyAfter);
          else if (quiet && hidden) line.append(lead, c.hidden);
          else if (quiet) { line.append(word); line.className = 'ap-sr'; }
          else line.append(word);
          if (hidden && (unlocks || !quiet)) line.append(c.hiddenSuffix);
          return line;
        };
        for (const rid of rows) {
          const r = byId.get(rid)!;
          const li = el('li');
          const rk = markOf(r, facts?.get(rid), guidance);
          const btn = testid(el('button', 'ap-map-rel-item'), `map-relation-${rid}`);
          btn.type = 'button';
          btn.append(mark(rk));
          const text = el('span', 'ap-map-rel-text');
          const unlocks = kindOf === 'downstream' && unlockIds.has(rid);
          if (unlocks) li.dataset.unlocks = '';
          text.append(el('span', 'ap-map-rel-title', r.title),
            sub(stateWord(r, rk), kindOf === 'downstream' && (rk === 'waiting' || rk === 'pending'), unlocks, !visible.has(rid)));
          btn.append(text);
          btn.onclick = () => {
            // Reveal only what hides the requested task, then select it and move focus there.
            if (b) { b.dispatch({ type: 'relation', id: rid }); return; }
            if (match && !match(r)) v.onStatus('all');
            if (!inGroup(rid)) v.onGroup(null);
            focusCard = rid; v.onSelect(rid);
          };
          li.append(btn); ul.append(li);
        }
        for (const stub of stubs) {
          const li = testid(el('li', 'ap-map-rel-text'), 'map-external-stub');
          li.dataset.depState = stub.status ?? 'unknown';
          const unlocks = kindOf === 'downstream' && unlockKeys.has(stub.key);
          if (unlocks) li.dataset.unlocks = '';
          li.append(el('span', 'ap-map-rel-title', stub.key), sub(stub.status ? marks[stub.status] : unknownLabel, false, unlocks, false));
          ul.append(li);
        }
        sec.append(ul);
        return sec;
      };
      const upstream = layout ? edges.filter(([, b]) => b === id).map(([a]) => a) : [];
      // An unlocked task is always a direct dependent; the union only guards against losing one.
      const downstream = [...new Set([...(layout ? edges.filter(([a]) => a === id).map(([, b]) => b) : []), ...unlockIds])];
      const order = (ids: string[]) => layout ? [...layout.order.filter(n => ids.includes(n)), ...ids.filter(n => !layout.order.includes(n))] : ids;
      const prerequisites = relationList(c.prerequisites, order(upstream), 'map-prerequisites', 'upstream',
        externalPrereqs.filter(r => r.item === id).map(r => ({ key: externalKey(r.target), status: v.current ? r.observed?.status ?? null : null })));
      const dependents = relationList(c.dependents, order(downstream), 'map-dependents', 'downstream',
        externalDependents.filter(r => r.item === id).map(r => ({ key: externalKey(r.dependent), status: v.current ? r.observed?.status ?? null : null })));
      if (prerequisites) inspector.append(prerequisites);
      if (dependents) inspector.append(dependents);
      // Ancestor groups' own recorded prerequisites: labelled group metadata, never task arrows.
      const owned = ancestors(id).filter(g => g.kind === 'group' && g.dependencies?.length);
      if (owned.length) {
        const g = testid(el('div', 'ap-map-rel'), 'map-group-prerequisites');
        g.append(el('h4', 'ap-map-rel-h', c.groupPrerequisites));
        for (const o of owned) g.append(el('p', 'ap-note', c.groupLine(o.title, (o.dependencies ?? []).map(titleOf).join('; '))));
        inspector.append(g);
      }
    }
    if (canvasBox) canvasBox.append(inspector); else body.append(inspector);
    region.append(body);

    // A native disclosure needs no global popup machinery. Keep it open across same-reading
    // repaints, and retire its outside listeners on every repaint, leave or disposal.
    const help = testid(el('details', 'ap-map-help'), 'map-help');
    const identity = st?.identity ?? plan.key;
    help.open = !!wasOpen && previousIdentity === identity && (st?.active ?? true);
    const summaryHelp = testid(el('summary', 'ap-map-help-trigger', '?'), 'map-help-trigger');
    summaryHelp.setAttribute('aria-label', c.helpTitle);
    summaryHelp.title = c.helpTitle;
    if (filtered) summaryHelp.dataset.filtered = '';
    help.append(summaryHelp);
    const helpBody = el('div', 'ap-map-help-body');
    if (b) {
      helpBody.append(el('p', 'ap-map-keys', assumed ? previewCopy.keys : c.keys));
      if (v.coarse) helpBody.append(testid(el('p', '', c.touchHelp), 'map-touch-help'));
    }
    helpBody.append(controls, el('p', '', c.arrows));
    helpBody.append(testid(el('p', '', assumed ? previewCopy.arrows : c.arrowKey), 'map-arrow-key'));
    help.append(helpBody);
    attachHelp(help, summaryHelp, identity);
    if (toolbar) toolbar.append(help); else region.prepend(help);
    if (b) { const description = el('p', 'ap-sr', c.mapDescription); description.id = helpId; region.append(description); }

    // ── Group context: legal group-owned prerequisites stay inspectable without becoming arrows.
    if (groupOwned.length || (!tasks.length && groups.length)) {
      const details = testid(el('details', 'ap-map-groups'), 'map-group-context');
      if (!tasks.length || !edges.length) details.open = true;
      details.append(el('summary', '', `${c.groupContext} (${mapNumber(groups.length, language)})`));
      const ul = el('ul', 'ap-map-group-list');
      for (const g of groups) {
        const li = el('li');
        li.append(el('span', 'ap-map-group-name', [...groupPath(g.id), g.title].join(' › ')));
        const deps = g.dependencies ?? [];
        li.append(el('span', 'ap-note', deps.length ? c.groupDeps(deps.map(titleOf).join('; ')) : c.noGroupDeps));
        ul.append(li);
      }
      details.append(ul, el('p', 'ap-note', c.groupMetadata));
      region.append(details);
    }

    // Screen continuity: where the same plan's canvas sat before this repaint (old root still attached).
    const before = b && painted.key === scrollKey && painted.viewport?.isConnected ? painted.viewport.getBoundingClientRect().top : null;
    viewportNode = viewport; worldNode = world; if (!b) zoomNode = null;
    painted = { key: scrollKey, viewport };
    host.replaceChildren(region);
    if (layout && b) {
      let left = Infinity, right = -Infinity;
      for (const id of visible) { const p = layout.positions.get(id); if (p) { left = Math.min(left, p.x); right = Math.max(right, p.x + layout.metrics.width); } }
      fade = Number.isFinite(left) ? { left, right, layout, covered: !!panel && !!st?.selected, width: 0, height: 0 } : null;
    } else fade = null;
    measureFade(); updateFade();
    const restore = () => {
      if (!viewport.isConnected) return false;
      if (b) return restoreCanvas(viewport, b, before, v.frame);
      if (scroll.left || scroll.top) { viewport.scrollLeft = scroll.left; viewport.scrollTop = scroll.top; }
      if (focusCard) {
        const target = viewport.querySelector<HTMLElement>(`[data-task="${CSS.escape(focusCard)}"]`);
        focusCard = null;
        if (target) { target.focus({ preventScroll: true }); target.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }
      }
      return true;
    };
    // The owner attaches the root after paint; restore once it is connected (before display).
    queueMicrotask(() => { if (!restore()) requestAnimationFrame(restore); });
    if (v.onCanvasWidth && typeof ResizeObserver === 'function') {
      const report = v.onCanvasWidth;
      observer = new ResizeObserver(() => {
        const width = Math.floor(viewport.clientWidth - PAD * 2);
        if (width > 0 && width !== canvasWidth) { canvasWidth = width; report(width); }
      });
      observer.observe(viewport);
    }
  }
  /**
   * A change's map: the same canvas, toolbar, keys, gestures, help and live region as a plan's, drawing artifact cards
   * and the apply step. Cards carry the slot's words as they are; arrows run from every prerequisite, quiet once it is
   * written or skipped and dashed when it was skipped. No filters, inspector, follow control or beads.
   */
  function paintChange() {
    observer?.disconnect(); observer = null;
    const previousHelp = helpNode, previousIdentity = helpIdentity;
    const wasOpen = previousHelp?.open ?? false;
    removeHelpListeners(); removeHelpListeners = () => {}; helpNode = null;
    baseNames = new Map();
    if (!host || !changeInput) return;
    restoring = true; queueMicrotask(() => { restoring = false; });
    const v = changeInput, b = v.interaction, model = v.model, layout = v.layout, copy = model.copy;
    const language = v.language, c = COPY[language];
    listen(host.ownerDocument); announcer = mapAnnouncer(host.ownerDocument);
    const st = b.state();
    const byId = new Map(model.cards.map(card => [card.id, card]));
    const edges = model.cards.flatMap(card => layout.positions.has(card.id)
      ? card.requires.filter(from => layout.positions.has(from)).map(from => [from, card.id] as const) : []);
    // Selection emphasis: everything the selected card waits on, directly or through others, and everything waiting on it.
    const selected = st.selected && byId.has(st.selected) ? st.selected : null;
    const reach = (start: string, next: (id: string) => readonly string[]) => {
      const seen = new Set<string>(), queue = [...next(start)];
      for (let id = queue.shift(); id !== undefined; id = queue.shift()) if (!seen.has(id)) { seen.add(id); queue.push(...next(id)); }
      return seen;
    };
    const upstream = selected ? reach(selected, id => edges.filter(([, to]) => to === id).map(([from]) => from)) : new Set<string>();
    const downstream = selected ? reach(selected, id => edges.filter(([from]) => from === id).map(([, to]) => to)) : new Set<string>();

    const region = testid(el('article', 'ap-map'), 'map-region');
    regionNode = region; motionCounts = null;
    region.setAttribute('role', 'region');
    region.setAttribute('aria-label', copy.region);
    if (st.identity) region.dataset.mapIdentity = st.identity;
    Object.assign(region.dataset, { frame: v.frame, kind: 'change', tasks: String(layout.order.length), edges: String(edges.length), interactive: '' });
    if (v.coarse) region.dataset.pointer = 'coarse';
    if (selected) region.dataset.highlight = 'true';

    const body = el('div', 'ap-map-body'), stage = el('div', 'ap-map-stage');
    const viewport = testid(el('div', 'ap-map-viewport'), 'map-viewport');
    viewport.setAttribute('role', 'region');
    viewport.setAttribute('aria-label', copy.map);
    const helpId = `${uid}-help`;
    const paddedRow = singleRow(layout) && (v.frame === 'board' || v.coarse);
    const content = paddedRow ? layout.metrics.height + 2 * 48 : Math.ceil(layout.height * (v.coarse ? 1 : MAP_ZOOM.readable) + 2 * mapFrameInset(v.frame, !!v.coarse));
    viewport.style.height = mapViewportHeight(v.frame, v.coarse, content);
    if (v.frame === 'rail' && railTop !== null) viewport.style.setProperty('--ap-map-top', `${railTop}px`);
    viewport.dataset.interactive = '';
    viewport.setAttribute('aria-describedby', helpId);
    if (st.dragging !== null) viewport.dataset.dragging = '';

    const toolbar = testid(el('div', 'ap-map-toolbar'), 'map-toolbar');
    toolbar.setAttribute('role', 'group');
    toolbar.setAttribute('aria-label', c.mapView);
    const zoomBy = (factor: number) => { const bb = binding(); if (bb?.dispatch({ type: 'zoom', factor })) { zoomFeedback(); announce(zoomSentence(bb.state().transform.zoom)); } };
    const zoomSet = el('div', 'ap-map-tool-set');
    zoomNode = testid(el('span', 'ap-map-zoom', zoomText(st.transform.zoom, language)), 'map-zoom-level');
    zoomNode.hidden = true;
    zoomNode.setAttribute('aria-label', c.zoom(zoomText(st.transform.zoom, language)));
    zoomSet.append(mapTool('map-zoom-out', 'zoom-out', c.zoomOut, () => zoomBy(1 / MAP_ZOOM.step)), mapTool('map-zoom-in', 'zoom-in', c.zoomIn, () => zoomBy(MAP_ZOOM.step)));
    const fit = mapTool('map-fit-all', 'fit', copy.fit, () => binding()?.dispatch({ type: 'fit' }));
    const current = mapTool('map-focus-current', 'current', c.current, () => binding()?.dispatch({ type: 'current' }));
    toolbar.append(zoomSet, fit, current, zoomNode);
    stage.append(toolbar);
    bindCanvas(viewport, 0, null);

    const m = layout.metrics;
    const world = testid(el('div', 'ap-map-world'), 'map-world');
    const width = layout.width + PAD * 2, height = layout.height + PAD * 2;
    world.style.width = `${width}px`; world.style.height = `${height}px`;
    world.style.transformOrigin = '0 0';
    world.style.transform = `translate(${st.transform.x - PAD * st.transform.zoom}px,${st.transform.y - PAD * st.transform.zoom}px) scale(${st.transform.zoom})`;
    world.style.setProperty('--ap-map-zoom', String(st.transform.zoom));
    const svg = arrowLayer(width, height, uid);
    const arrowPath = arrowPaths(layout, edges);
    const onPath: SVGPathElement[] = [];
    const chainOf = (from: string, to: string) => !selected ? null
      : (to === selected || upstream.has(to)) && upstream.has(from) ? 'upstream' as const
      : (from === selected || downstream.has(from)) && downstream.has(to) ? 'downstream' as const : null;
    for (const [from, to] of edges) {
      const prerequisite = byId.get(from)!;
      const tone = prerequisite.settled ? 'quiet' : 'open';
      const path = document.createElementNS(SVG, 'path');
      path.setAttribute('class', 'ap-map-edge');
      path.dataset.tone = tone;
      if (prerequisite.skipped) path.dataset.skipped = 'true';
      path.setAttribute('data-from', from); path.setAttribute('data-to', to);
      path.setAttribute('d', arrowPath(from, to));
      const way = chainOf(from, to);
      if (way) path.dataset.path = way;
      path.setAttribute('marker-end', `url(#${uid}-arrow-${way ? 'path' : tone})`);
      if (way) onPath.push(path); else svg.append(path);
    }
    svg.append(...onPath);
    world.append(svg);
    applyMotion(st.transform.zoom);

    const roving = st.roving && layout.positions.has(st.roving) ? st.roving : layout.order[0] ?? null;
    for (const id of layout.order) {
      const card = byId.get(id), slot = layout.positions.get(id);
      if (!card || !slot) continue;
      const node = testid(el('button', 'ap-map-card'), `map-card-${id}`);
      node.type = 'button';
      Object.assign(node.dataset, { task: id, x: String(slot.x), y: String(slot.y), mark: card.mark, card: card.kind });
      if (selected === id) node.setAttribute('aria-current', 'true');
      const rel = selected ? upstream.has(id) ? 'upstream' : downstream.has(id) ? 'downstream' : null : null;
      if (rel) node.dataset.related = rel;
      node.tabIndex = id === roving ? 0 : -1;
      Object.assign(node.style, { left: `${slot.x + PAD}px`, top: `${slot.y + PAD}px`, width: `${m.width}px`, height: `${m.height}px` });
      const statusRow = el('span', 'ap-map-card-status');
      statusRow.append(mark(card.mark), el('span', 'ap-map-card-word', card.word));
      node.append(el('span', 'ap-map-card-title', card.title), statusRow);
      if (card.after) {
        // The named prerequisite only when it fits this line (measured once attached); otherwise the count.
        node.dataset.after = '';
        const line = testid(el('span', 'ap-map-card-prerequisite', card.after.named ?? card.after.counted), `map-card-after-${id}`);
        line.setAttribute('aria-hidden', 'true');
        if (card.after.named) { line.dataset.named = ''; line.dataset.counted = card.after.counted; }
        node.append(line);
      }
      // The name carries the full title, the status and every prerequisite still missing; the visible line may shorten them.
      baseNames.set(id, card.name);
      node.setAttribute('aria-label', card.name);
      node.onpointerdown = () => { pointerFocused = document.activeElement === node ? null : id; };
      node.onclick = e => {
        if (suppressTap && e.detail > 0) { suppressTap = false; pointerFocused = null; return; }
        b.dispatch({ type: 'select', id }); pointerFocused = null;
      };
      world.append(node);
    }
    const layer = el('div', 'ap-map-layer');
    layer.append(world); viewport.append(layer);
    stage.append(viewport); body.append(stage); region.append(body);

    const help = testid(el('details', 'ap-map-help'), 'map-help');
    const identity = st.identity ?? model.key;
    help.open = wasOpen && previousIdentity === identity && st.active;
    const summaryHelp = testid(el('summary', 'ap-map-help-trigger', '?'), 'map-help-trigger');
    summaryHelp.setAttribute('aria-label', copy.helpTitle);
    summaryHelp.title = copy.helpTitle;
    help.append(summaryHelp);
    const helpBody = el('div', 'ap-map-help-body');
    helpBody.append(el('p', 'ap-map-keys', c.keys));
    if (v.coarse) helpBody.append(testid(el('p', '', c.touchHelp), 'map-touch-help'));
    helpBody.append(testid(el('p', '', copy.arrows), 'map-arrow-key'));
    help.append(helpBody);
    attachHelp(help, summaryHelp, identity);
    toolbar.append(help);
    const description = el('p', 'ap-sr', copy.description); description.id = helpId; region.append(description);

    const before = painted.key === model.key && painted.viewport?.isConnected ? painted.viewport.getBoundingClientRect().top : null;
    viewportNode = viewport; worldNode = world;
    painted = { key: model.key, viewport };
    host.replaceChildren(region);
    let left = Infinity, right = -Infinity;
    for (const slot of layout.positions.values()) { left = Math.min(left, slot.x); right = Math.max(right, slot.x + m.width); }
    fade = Number.isFinite(left) ? { left, right, layout, covered: false, width: 0, height: 0 } : null;
    measureFade(); updateFade();
    const restore = () => {
      if (!viewport.isConnected) return false;
      fitPrerequisites(world);
      restoreCanvas(viewport, b, before, v.frame);
      v.onCanvas(viewport);
      return true;
    };
    queueMicrotask(() => { if (!restore()) requestAnimationFrame(restore); });
  }

  return {
    render(next, nextInput) { ensureMapStyle(next.ownerDocument); host = next; input = nextInput; changeInput = null; paint(); },
    renderChange(next, nextInput) { ensureMapStyle(next.ownerDocument); host = next; input = null; changeInput = nextInput; paintChange(); },
    mount(next) { ensureMapStyle(next.ownerDocument); host = next; if (changeInput) paintChange(); else paint(); },
    update(next) { input = next; changeInput = null; paint(); },
    command(c) {
      switch (c.type) {
        case 'viewport': scheduleViewport(); break;
        case 'selection':
          // Remembered for this turn only, so the following announcement can be matched to it.
          turnSelection = c.id; queueMicrotask(() => { turnSelection = null; });
          markSelected(c.id);
          break;
        case 'announce': queueSpeech(c.text, c.message); break;
        case 'focus': {
          if (speech?.selection && speech.selection === c.id) speech.focus = c.id;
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
    },
    clearAnnouncements,
    clearHelp,
    revokeMotion,
    dispose() {
      revokeMotion(); regionNode = null;
      observer?.disconnect(); observer = null; unlisten(); clearAnnouncements(); clearHelp();
      if (frame) cancelAnimationFrame(frame); frame = 0;
      clearTimeout(zoomTimer);
      host = null; input = null; changeInput = null; viewportNode = worldNode = zoomNode = null; pendingFocus = null; painted = { key: '', viewport: null };
    },
  };
}

/** A named prerequisite line wider than its card shows the count instead. Read once the card is laid out. */
function fitPrerequisites(root: HTMLElement) {
  for (const line of root.querySelectorAll<HTMLElement>('.ap-map-card-prerequisite[data-named]')) {
    if (line.scrollWidth > line.clientWidth) { line.textContent = line.dataset.counted ?? ''; delete line.dataset.named; }
  }
}
