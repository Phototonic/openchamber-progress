// When a background paint waits for the person using the frame, and pointer and keyboard input that must not be lost to
// one (docs/ui/shared.md, Repainting and Shared primitives › Menus).

/** Longest a background paint waits for one unchanged text selection (or a selecting drag) inside the frame, or after the last change in an answer field. */
const SELECTION_HOLD_MS = 15_000;
/** Longest a touch release waits for its click; a long press or a swipe ends without one. */
const TOUCH_CLICK_MS = 400;

/**
 * Holds background paints while a person is using what they would replace: a pressed control, an open picker, text
 * being selected, an answer being typed. `recheck` asks for the held paint once the reason may have ended; it may be held again.
 */
export function createPaintHold(root: HTMLElement, recheck: () => void) {
  // SDK options select on pointerenter, including boundary events caused by layout/scroll
  // beneath a stationary pointer. Such an event must not overwrite arrow-key selection.
  let pointer: { x: number; y: number } | null = null;
  let keyboardPopup = false;
  const popupInput = new AbortController();
  let pressedTarget: Element | null = null;
  let cancelledClick: number | null = null;
  const CLICK_CONTROL = 'button,a,input,select,textarea,summary,[role="option"],[role="menuitem"]';
  /**
   * Text being selected or already selected inside the root: a repaint would wipe it. `textPress`: a press on
   * selectable text that may become a selecting drag. `textHold`: when the current selection last changed;
   * `over` once its time is up or the reader moved on to a control. A changed selection starts a new hold.
   */
  type TextHold = { since: number; over: boolean } | null;
  let textPress: object | null = null, textHold: TextHold = null, pressHold: TextHold = null;
  const textSelected = () => {
    const s = document.getSelection?.();
    return !!s && !s.isCollapsed && s.rangeCount > 0 && s.getRangeAt(0).intersectsNode(root);
  };
  /** Milliseconds a background paint still waits for the reader's text selection; 0 paints now. */
  function selectionWait() {
    if (!textPress && !textSelected()) { textHold = null; return 0; }
    textHold ??= { since: performance.now(), over: false };
    const left = textHold.since + SELECTION_HOLD_MS - performance.now();
    if (left <= 0) textHold.over = true;
    return textHold.over ? 0 : left;
  }
  /**
   * When the focused answer field (reply-box.ts) last changed, or 0. A new field would end an input method's composition. The limit
   * also covers a composition that a phone keyboard leaves open.
   */
  let typedAt = 0;
  const answerField = (n: EventTarget | null) => !!(n as Element | null)?.matches?.('.ap-reply-field');
  for (const type of ['input', 'compositionstart', 'compositionupdate', 'compositionend'] as const)
    document.addEventListener(type, e => { if (answerField(e.target)) typedAt = performance.now(); }, { capture: true, signal: popupInput.signal });
  document.addEventListener('focusout', e => { if (typedAt && answerField(e.target)) { typedAt = 0; recheck(); } }, { capture: true, signal: popupInput.signal });
  /** A touch was released and its click has not come yet. */
  let touchRelease: { timer: ReturnType<typeof setTimeout>; settle: () => void } | null = null;
  const endTouchRelease = () => { const release = touchRelease; touchRelease = null; if (release) clearTimeout(release.timer); return release; };
  document.addEventListener('pointerdown', e => {
    const released = endTouchRelease();
    const target = e.target as Element;
    cancelledClick = null;
    const inside = e.button === 0 && !!target?.closest?.('#root'), control = inside && !!target.closest(CLICK_CONTROL);
    pressedTarget = control ? target : null;
    pressHold = textHold;
    // The map canvas and other unselectable surfaces keep painting while they are dragged.
    textPress = inside && !control && getComputedStyle(target).userSelect !== 'none' ? {} : null;
    // A release outside this iframe must still reach the press owner. If capture
    // cannot be acquired, do not leave an unbounded paint deferral behind.
    if (pressedTarget) { try { pressedTarget.setPointerCapture(e.pointerId); } catch { pressedTarget = null; } }
    // This press took over from a release still waiting for its click and holds nothing itself.
    if (released && !pressedTarget && !textPress) requestAnimationFrame(recheck);
  }, { capture: true, signal: popupInput.signal });
  const releasePress = (event?: Event) => {
    const press = textPress, target = pressedTarget;
    // Losing the capture is part of the same touch release.
    if (!press && !target || touchRelease && event?.type === 'lostpointercapture') return;
    endTouchRelease();
    // pointerup precedes click. Keep what was pressed, a control or the row under the text, through native click dispatch.
    const settle = () => { requestAnimationFrame(() => {
      if (press && textPress === press) { textPress = null; recheck(); }
      if (target && pressedTarget === target) { pressedTarget = null; cancelledClick = null; recheck(); }
    }); };
    if (event?.type !== 'pointerup') { settle(); return; }
    const e = event as PointerEvent;
    if (target) {
      // Capture retargets click even after an outside release. Preserve ordinary
      // control cancellation semantics rather than activating an abandoned press.
      const hit = document.elementFromPoint(e.clientX, e.clientY);
      if (!target.closest(CLICK_CONTROL)?.contains(hit)) cancelledClick = e.pointerId;
    }
    // A mouse click follows in the same task. A touch click comes once the browser has recognised the tap, and on a
    // busy page that is frames later: a paint before it could move the control away from the finger.
    if (e.pointerType === 'touch' || e.pointerType === 'pen') touchRelease = { settle, timer: setTimeout(() => endTouchRelease()?.settle(), TOUCH_CLICK_MS) };
    else settle();
  };
  document.addEventListener('click', e => {
    endTouchRelease()?.settle();
    if (cancelledClick !== null && (e as PointerEvent).pointerId === cancelledClick) { e.preventDefault(); e.stopImmediatePropagation(); }
  }, { capture: true, signal: popupInput.signal });
  document.addEventListener('pointerup', releasePress, { capture: true, signal: popupInput.signal });
  document.addEventListener('pointercancel', releasePress, { capture: true, signal: popupInput.signal });
  document.addEventListener('lostpointercapture', releasePress, { capture: true, signal: popupInput.signal });
  window.addEventListener('blur', releasePress, { signal: popupInput.signal });
  document.addEventListener('selectionchange', () => {
    const held = textHold;
    textHold = textPress || textSelected() ? { since: performance.now(), over: false } : null;
    if (held && !textHold) recheck();
  }, { signal: popupInput.signal });
  // Using a control ends the hold, so its result is never kept waiting by text left selected elsewhere. A press that
  // itself selected the text (a drag across a row's title) is not such a use; a keyboard click (detail 0) is.
  const endTextHold = (e: Event) => {
    if (!textHold || textHold.over || !(e.target as Element | null)?.closest?.(CLICK_CONTROL) || e.type === 'click' && (e as MouseEvent).detail > 0 && textHold !== pressHold) return;
    textHold.over = true; recheck();
  };
  for (const type of ['click', 'input', 'change'] as const) document.addEventListener(type, endTextHold, { capture: true, signal: popupInput.signal });
  const pointerMoved = (e: PointerEvent) => {
    const moved = pointer !== null && (pointer.x !== e.clientX || pointer.y !== e.clientY);
    pointer = { x: e.clientX, y: e.clientY };
    if (moved) keyboardPopup = false;
  };
  document.addEventListener('pointermove', pointerMoved, { capture: true, signal: popupInput.signal });
  document.addEventListener('keydown', e => {
    if ((e.target as Element)?.closest('[role="menu"],[role="listbox"],[aria-haspopup="menu"],[aria-haspopup="listbox"]')) keyboardPopup = true;
  }, { capture: true, signal: popupInput.signal });
  document.addEventListener('pointerenter', e => {
    pointerMoved(e);
    if (keyboardPopup && (e.target as Element)?.matches?.('[role="menuitem"],[role="option"]')) e.stopImmediatePropagation();
  }, { capture: true, signal: popupInput.signal });
  /** The one timer that re-checks a held background paint. */
  let holdTimer: ReturnType<typeof setTimeout> | null = null;
  function wakeAfter(ms: number) {
    if (holdTimer) clearTimeout(holdTimer);
    holdTimer = setTimeout(() => { holdTimer = null; recheck(); }, ms);
  }
  /** Whether a background paint must wait now. */
  function waits() {
    // Replacing a pressed control suppresses its native click.
    if (pressedTarget?.isConnected) return true;
    // A background change must not close a picker the user has open; it paints once the
    // popup closes, including same-session metadata. Navigation and authority/UI
    // changes paint immediately; versions.ctx also includes non-navigation updates.
    // View-owned live popups (More and Filters) update their controls across paints. Unlike an
    // independent SDK picker, they must not stall freshness/capture/cleanup updates,
    // including while one of their nested SDK selects is expanded.
    if ([...root.querySelectorAll('[aria-haspopup][aria-expanded="true"]')].some(popup => !popup.closest('[data-live-popup]') && !popup.closest('.ap-more'))) {
      wakeAfter(300);
      return true;
    }
    // Nor may it wipe text the reader is selecting or about to copy; that hold is limited in time.
    const typing = typedAt && answerField(document.activeElement) ? typedAt + SELECTION_HOLD_MS - performance.now() : 0;
    const left = Math.max(typing, selectionWait());
    if (left > 0) wakeAfter(left);
    return left > 0;
  }

  return {
    waits,
    /** A paint goes ahead: nothing is held any more. */
    clear() { if (holdTimer) { clearTimeout(holdTimer); holdTimer = null; } },
    dispose() { popupInput.abort(); endTouchRelease(); if (holdTimer) clearTimeout(holdTimer); },
  };
}
