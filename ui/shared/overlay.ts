// Painted, non-modal dialog and sheet helpers and the frame-level owner of their open state
// (docs/ui.md Shared primitives, Overlays). Presentation only: no reads, timers, storage or
// document listeners; every string lands through textContent.
//
// Why an owner: the frame repaints its whole root, so an overlay's open state, scroll position and
// focus cannot live in its nodes. One `OverlayOwner` per frame holds them, keyed by the reading
// (account, source, session, plan), and every paint asks it whether to draw the overlay again.
//
// API
//   const owner = createOverlayOwner({ repaint, root });   // once per frame
//   owner.setReading(key)     // each paint; a changed key closes everything and retires tokens
//   const token = owner.open({ id, kind, opener });         // opener: test ID of the control to return to
//   owner.close(id)           // Close, Escape, or the entry pressed again; focus returns to the opener
//   owner.toggle({ id, kind, opener })
//   owner.live(token)         // a late reply checks this before painting; false once closed or retired
//   dialogPanel(owner, { id, title, closeLabel, body })    // paint: the dialog node, or null when closed
//   sheetPanel(owner, { id, title, closeLabel, body })     // paint: the sheet node, or null when closed
//   bindOverlayEntry(owner, button, { id, kind })          // an entry that opens and closes an overlay
//   owner.commit(root)        // after each paint is attached AND the frame has restored its own focus
//                             // (it runs last: it only fills in what the frame did not carry across)
//
// Rules the helpers keep
//   - One overlay is open at a time. Opening another replaces it without returning focus.
//   - Opening is explicit: focus moves to the overlay's heading once, on the paint after `open`.
//     A repaint of the same reading never moves focus into an overlay that did not hold it.
//   - Close and an Escape no descendant handled (`defaultPrevented`) return focus to the opener,
//     found again by test ID because the opener's node is replaced on every paint. It returns only
//     when the overlay held focus or focus was lost; a late close never takes focus from a field
//     the reader clicked into. If the opener is not painted, focus goes to the owner's `fallback`
//     test ID, else to the root when it is focusable.
//   - A repaint keeps the overlay, its body scroll position and the focused control (by test ID).
//   - Non-modal: no backdrop, no focus trap, no `aria-modal`; the page behind stays operable.
//   - Entries carry `aria-expanded` and `aria-controls` only, never `aria-haspopup`, so the
//     frame's popup deferral does not hold back background repaints while an overlay is open.

export type OverlayKind = 'dialog' | 'sheet';

export interface OverlayRequest {
  /** Stable name of this overlay within the frame, also the base of its test IDs. */
  id: string;
  kind: OverlayKind;
  /** Test ID of the control that opened it; Close and Escape return focus there. */
  opener: string;
}

/** Proof that an overlay is the one a caller opened; false once it is closed, replaced or retired. */
export interface OverlayToken { readonly id: string; readonly generation: number }

interface FocusMark { testid: string; index: number }

/** What the owner remembers across repaints of one open overlay. Never stored. */
export interface OpenOverlay extends OverlayRequest {
  readonly generation: number;
  scroll: number;
  /** True while focus is inside the overlay, so a repaint can put it back. */
  inside: boolean;
  focus: FocusMark | null;
  /** An explicit open is waiting for its first paint to move focus to the heading. */
  pendingHeading: boolean;
  /** Offset our own scroll restore will report in its scroll event; that echo is not recorded. */
  expectScroll: number | null;
}

export interface OverlayOwnerOptions {
  /** Schedules a repaint of the frame; called after open, close and toggle. */
  repaint?: () => void;
  /** Where test IDs are looked up; defaults to the document. */
  root?: () => ParentNode | null;
  /** Moves focus to the control with this test ID; false when it is not painted. */
  focus?: (testid: string) => boolean;
  /**
   * Test ID that takes focus when the opener is not painted. Without it, focus falls back to the
   * root when that is focusable; otherwise it stays where it is.
   */
  fallback?: string;
}

export interface OverlayOwner {
  /** Reading the open overlay belongs to; null before the first paint. */
  readonly reading: string | null;
  /** True when this call closed an open overlay because the reading changed. Never repaints. */
  setReading: (key: string | null) => boolean;
  open: (request: OverlayRequest) => OverlayToken;
  /** Closes `id` (or whatever is open); `returnFocus` moves focus to its opener. True if one was open. */
  close: (id?: string, returnFocus?: boolean) => boolean;
  /** Opens it, or closes it with focus return when it is the open one. Returns the new open state. */
  toggle: (request: OverlayRequest) => boolean;
  isOpen: (id: string) => boolean;
  current: () => Readonly<OpenOverlay> | null;
  live: (token: OverlayToken | null | undefined) => boolean;
  /** Records what a painted overlay observed (scroll, focus). Ignored for a closed overlay. */
  note: (id: string, patch: Partial<Pick<OpenOverlay, 'scroll' | 'inside' | 'focus'>>) => void;
  /** Call after a paint is attached: restores scroll, then moves focus where the rules above say. */
  commit: (root: ParentNode) => void;
  dispose: () => void;
}

const escapeId = (s: string) => (globalThis.CSS?.escape ? globalThis.CSS.escape(s) : s.replace(/["\\]/g, '\\$&'));
const testidSelector = (id: string) => `[data-testid="${escapeId(id)}"]`;
/** DOM id of an overlay node, for `aria-controls`. */
export const overlayDomId = (id: string) => `ap-overlay-${id.replace(/[^A-Za-z0-9_-]/g, '-')}`;

export function createOverlayOwner(options: OverlayOwnerOptions = {}): OverlayOwner {
  let reading: string | null = null;
  let state: OpenOverlay | null = null;
  let generation = 0;
  let disposed = false;
  /** Focus return waiting for the paint that removes the closed overlay (`id` is its node's name). */
  let returnTo: { opener: string; id: string } | null = null;
  const lookup = () => options.root?.() ?? (typeof document === 'undefined' ? null : document);
  const focusTestid = options.focus ?? ((testid: string) => {
    const target = lookup()?.querySelector<HTMLElement>(testidSelector(testid));
    if (!target) return false;
    target.focus({ preventScroll: true });
    return true;
  });
  /** The opener, else the caller's fallback, else the root when it can take focus. False if none could. */
  const restoreTo = (opener: string) => {
    if (focusTestid(opener)) return true;
    if (options.fallback && focusTestid(options.fallback)) return true;
    const base = lookup();
    if (typeof HTMLElement !== 'undefined' && base instanceof HTMLElement && base.hasAttribute('tabindex')) { base.focus({ preventScroll: true }); return true; }
    return false;
  };
  const repaint = () => { if (!disposed) options.repaint?.(); };
  const token = (s: OpenOverlay): OverlayToken => ({ id: s.id, generation: s.generation });

  const owner: OverlayOwner = {
    get reading() { return reading; },
    setReading(key) {
      if (key === reading) return false;
      reading = key;
      const had = state !== null;
      // A change of reading closes the overlay and retires its tokens; no focus is moved, because
      // the reader is somewhere else now, and nothing late can reopen it.
      state = null; returnTo = null; generation += 1;
      return had;
    },
    open(request) {
      if (disposed) return { id: request.id, generation: -1 };
      generation += 1;
      returnTo = null;
      const next: OpenOverlay = { ...request, generation, scroll: 0, inside: false, focus: null, pendingHeading: true, expectScroll: null };
      state = next;
      try { repaint(); } catch (error) {
        // The caller gets the error and no token, so nothing may stay half open.
        if (state === next) { state = null; generation += 1; }
        throw error;
      }
      return token(next);
    },
    close(id, returnFocus = true) {
      if (!state || (id !== undefined && state.id !== id)) return false;
      const { opener, id: closing, inside } = state;
      // The overlay is non-modal: a late close (a failed save, say) must not take focus from a field
      // the reader has since clicked into. Focus returns only when it was inside the overlay or has
      // been lost altogether.
      // Pressing the entry again leaves focus on the opener itself: keep it there across the repaint.
      const onOpener = typeof document !== 'undefined' && (document.activeElement as HTMLElement | null)?.dataset?.testid === opener;
      const give = returnFocus && (inside || focusLost() || onOpener);
      state = null; generation += 1;
      returnTo = null;
      try {
        // Focus first, while the opener of the painted frame still exists: the frame's own focus
        // restoration then carries it across the repaint. `commit` repeats it (with the fallbacks)
        // when the repaint dropped focus and does nothing when it landed.
        // Only the opener here: if it is not painted yet, `commit` tries it again in the new paint
        // before falling back, so a later-painted opener still wins.
        if (give) { returnTo = { opener, id: closing }; focusTestid(opener); }
      } finally {
        repaint();
      }
      return true;
    },
    toggle(request) {
      if (state?.id === request.id) { owner.close(request.id, true); return false; }
      owner.open(request);
      return true;
    },
    isOpen: id => state?.id === id,
    current: () => state,
    live: t => !!t && !!state && state.id === t.id && state.generation === t.generation,
    note(id, patch) {
      if (!state || state.id !== id) return;
      // The scroll event our own restore caused is an echo, not the reader scrolling: a clamped
      // restore must not overwrite the offset we are still trying to reach.
      if (patch.scroll !== undefined && state.expectScroll !== null) {
        const echo = patch.scroll === state.expectScroll;
        state.expectScroll = null;
        if (echo) { const { scroll: _echo, ...rest } = patch; patch = rest; }
      }
      Object.assign(state, patch);
    },
    commit(root) {
      if (!state) {
        // Closed: return focus once the frame has removed the overlay, and only if it went away
        // with it. Until then a commit for some other paint leaves the return waiting.
        if (!returnTo) return;
        if (root.querySelector(`[data-overlay-id="${escapeId(returnTo.id)}"]`)) return;
        const { opener } = returnTo;
        returnTo = null;
        if (focusLost()) restoreTo(opener);
        return;
      }
      const node = root.querySelector<HTMLElement>(`[data-overlay-id="${escapeId(state.id)}"]`);
      if (!node) { state.pendingHeading = false; return; }
      const body = node.querySelector<HTMLElement>('[data-overlay-body]');
      if (body && body.scrollTop !== state.scroll) {
        const before = body.scrollTop;
        body.scrollTop = state.scroll;
        // Only a changed offset raises a scroll event; remember what it will report.
        state.expectScroll = body.scrollTop !== before ? body.scrollTop : null;
      }
      const lost = focusLost();
      const heading = node.querySelector<HTMLElement>('[data-overlay-heading]');
      if (state.pendingHeading) {
        state.pendingHeading = false;
        heading?.focus({ preventScroll: true });
        return;
      }
      // Focus was inside before this paint and nothing carried it across: find the control again.
      if (!state.inside || !lost) return;
      const mark = state.focus;
      const sel = mark ? testidSelector(mark.testid) : '';
      const holder = mark && (node.matches(sel) ? node : node.querySelector<HTMLElement>(sel));
      const control = holder ? (mark!.index < 0 ? holder : focusables(holder)[mark!.index] ?? holder) : heading;
      control?.focus({ preventScroll: true });
    },
    dispose() { disposed = true; state = null; returnTo = null; generation += 1; },
  };
  return owner;
}

const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),summary,[tabindex]:not([tabindex="-1"])';
const focusables = (within: HTMLElement) => [...within.querySelectorAll<HTMLElement>(FOCUSABLE)];
/** Focus is nowhere useful: on the body, or on a node a repaint removed. */
const focusLost = () => {
  if (typeof document === 'undefined') return true;
  const active = document.activeElement;
  return !active || active === document.body || !active.isConnected;
};

function node<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = ''): HTMLElementTagNameMap[K] {
  const n = document.createElement(tag);
  if (className) n.className = className;
  if (text) n.textContent = text;
  return n;
}

export interface OverlayPanelOptions {
  /** Same stable name given to `open`. */
  id: string;
  /** Visible title; also the overlay's accessible name. Literal text. */
  title: string;
  /** Accessible name and text of the Close button, in the interface language. */
  closeLabel: string;
  /** The content, painted from the caller's own state on every paint. */
  body: Node | Node[];
  /** Heading level; 3 by default, below the rail's plan heading. */
  level?: 2 | 3 | 4;
  /** Test IDs; they default to `<id>-heading`, `<id>-close` and `<id>-body`. */
  testIds?: { root?: string; heading?: string; close?: string; body?: string };
  className?: string;
}

function panel(kind: OverlayKind, owner: OverlayOwner, o: OverlayPanelOptions): HTMLElement | null {
  const state = owner.current();
  if (state && state.id === o.id && state.kind !== kind) {
    console.error(`overlay "${o.id}" is open as a ${state.kind} but was painted as a ${kind}; nothing is drawn`);
  }
  if (!state || state.id !== o.id || state.kind !== kind) return null;
  const mine = state.generation;
  const ids = { root: o.testIds?.root ?? o.id, heading: o.testIds?.heading ?? `${o.id}-heading`, close: o.testIds?.close ?? `${o.id}-close`, body: o.testIds?.body ?? `${o.id}-body` };
  const domId = overlayDomId(o.id);
  const root = node('section', `ap-overlay ap-${kind}${o.className ? ` ${o.className}` : ''}`);
  root.id = domId;
  root.dataset.testid = ids.root;
  root.dataset.overlay = kind;
  root.dataset.overlayId = o.id;
  root.setAttribute('role', kind === 'dialog' ? 'dialog' : 'region');
  root.setAttribute('aria-labelledby', `${domId}-title`);
  const head = node('div', 'ap-overlay-head');
  const heading = node(`h${o.level ?? 3}` as 'h3', 'ap-overlay-title', o.title);
  heading.id = `${domId}-title`;
  heading.tabIndex = -1;
  heading.dataset.testid = ids.heading;
  heading.dataset.overlayHeading = '';
  const close = node('button', 'ap-overlay-close', o.closeLabel);
  close.type = 'button';
  close.dataset.testid = ids.close;
  close.addEventListener('click', () => { if (owner.current()?.generation === mine) owner.close(o.id, true); });
  head.append(heading, close);
  const body = node('div', 'ap-overlay-body');
  body.dataset.testid = ids.body;
  body.dataset.overlayBody = '';
  body.append(...(Array.isArray(o.body) ? o.body : [o.body]));
  root.append(head, body);

  const current = () => owner.current()?.generation === mine;
  body.addEventListener('scroll', () => { if (current()) owner.note(o.id, { scroll: body.scrollTop }); });
  root.addEventListener('focusin', event => {
    if (!current() || !(event.target instanceof HTMLElement)) return;
    const target = event.target;
    const holder = target.closest<HTMLElement>('[data-testid]');
    const mark = holder && root.contains(holder) ? { testid: holder.dataset.testid!, index: holder === target ? -1 : focusables(holder).indexOf(target) } : null;
    owner.note(o.id, { inside: true, focus: mark });
  });
  root.addEventListener('focusout', event => {
    if (!current()) return;
    const next = (event as FocusEvent).relatedTarget;
    if (next instanceof Node && root.contains(next)) return;
    // Focus moved straight to another element: it has left, now (a close in the same task must see it).
    if (next instanceof Node) { owner.note(o.id, { inside: false }); return; }
    // Decide after the move settles. A node a repaint removed is detached by then and says nothing;
    // a window blur leaves the element focused. Only focus that really left this overlay counts.
    queueMicrotask(() => { if (current() && root.isConnected && !root.contains(document.activeElement)) owner.note(o.id, { inside: false }); });
  });
  // Escape closes only when nothing inside already used it (a menu, a field, an ⓘ disclosure).
  root.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || event.defaultPrevented || !current()) return;
    event.preventDefault();
    event.stopPropagation();
    owner.close(o.id, true);
  });
  return root;
}

/** A painted, non-modal dialog (`role="dialog"`, labelled by its heading), or null while closed. */
export const dialogPanel = (owner: OverlayOwner, options: OverlayPanelOptions) => panel('dialog', owner, options);
/** A painted, non-modal sheet (`role="region"`, labelled by its heading), or null while closed. */
export const sheetPanel = (owner: OverlayOwner, options: OverlayPanelOptions) => panel('sheet', owner, options);

/**
 * Makes `button` the entry of a sheet: `aria-expanded` and `aria-controls` follow the owner and a
 * click opens the sheet or, when it is open, closes it with focus on the entry. The button needs a
 * `data-testid`, which is how focus finds it again after a repaint.
 */
export function bindOverlayEntry(owner: OverlayOwner, button: HTMLButtonElement, entry: { id: string; kind: OverlayKind }) {
  const open = owner.isOpen(entry.id);
  button.setAttribute('aria-expanded', String(open));
  button.setAttribute('aria-controls', overlayDomId(entry.id));
  button.addEventListener('click', () => {
    const opener = button.dataset.testid;
    if (opener) owner.toggle({ id: entry.id, kind: entry.kind, opener });
  });
  return button;
}
