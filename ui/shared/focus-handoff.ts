// Focus hand-off after a control that removes itself by acting (docs/ui/shared.md, Repainting).
import type { InterfaceLanguage } from './i18n.ts';
import { CSS_ESCAPE, FOCUSABLE, focusKey, focusOwner, type FocusKey } from './focus-targets.ts';
import type { Handoff } from './view-context.ts';

const HANDOFF_EN = { focusSuffix: (notice: string, name: string) => `${notice}, so focus moved to ${name}.` };
const HANDOFF_RU: typeof HANDOFF_EN = { focusSuffix: (notice, name) => `${notice}; фокус перемещён к разделу «${name}».` };
const HANDOFF_ZH: typeof HANDOFF_EN = { focusSuffix: (notice, name) => `${notice}，因此焦点已移至${name}。` };
const HANDOFF_COPY: Record<InterfaceLanguage, typeof HANDOFF_EN> = { en: HANDOFF_EN, ru: HANDOFF_RU, 'zh-CN': HANDOFF_ZH };

/** Retry controls and the hand-off each one leaves when a repaint takes it away. */
const recoveries = new WeakMap<Element, Handoff>();
/**
 * Marks a retry control (or the one inside `holder`): if a repaint removes it while it has focus, because its problem
 * cleared, focus goes on as after a successful press, whether the reader pressed it or a background refresh came first.
 */
export function recovers<T extends Element>(holder: T, landing: Handoff): T {
  const control = holder.tagName === 'BUTTON' ? holder : holder.querySelector('button');
  if (control) recoveries.set(control, landing);
  return holder;
}

/** The one pending focus hand-off of a frame and the notice it leaves (see ViewContext.handoff). `root` holds what is painted. */
export function createFocusHandoff(root: HTMLElement, language: () => InterfaceLanguage) {
  /** `rest`: the hook focus was given to while the hand-off waits. */
  let handoff: (Handoff & { from: FocusKey; rest?: string }) | null = null;
  /** The hand-off's short notice, kept while focus stays on that heading (repaints rebuild the root). */
  let handoffNote: { hook: string; notice: NonNullable<Handoff['notice']>; quiet?: boolean } | null = null;

  const controlAt = (painted: HTMLElement, key: FocusKey) => {
    const owner = focusOwner(painted, key);
    return (key.index < 0 ? owner : owner?.querySelectorAll<HTMLElement>(FOCUSABLE)[key.index]) as HTMLButtonElement | null | undefined;
  };

  /**
   * Applies a pending hand-off to this paint, or the one of a marked retry control (`removed`: what had focus before
   * it) that this paint took away. Returns a heading that took focus (to bring into view
   * after the reading anchor), else null.
   */
  function resolve(painted: HTMLElement, before: FocusKey | null, removed: Element | null): HTMLElement | null {
    if (handoff?.current && !handoff.current()) handoff = null;
    const recovery = !handoff && before && removed && !removed.isConnected ? recoveries.get(removed) : undefined;
    if (recovery && !controlAt(painted, before!) && recovery.current?.() !== false) handoff = { ...recovery, from: before! };
    const h = handoff;
    if (!h) return null;
    const owns = document.hasFocus();
    const active = document.activeElement as HTMLElement | null;
    const resting = h.rest !== undefined && before?.id === h.rest;
    const lost = owns && (!active || active === document.body || !active.isConnected || resting && active.dataset.testid === h.rest);
    // The user moved on (another control, another frame) before the action's result painted.
    if (!owns || (h.rest !== undefined ? !resting : before && (before.id !== h.from.id || before.plan !== h.from.plan || before.info !== h.from.info || before.key !== h.from.key))) { handoff = null; return null; }
    const hook = (id: string) => { const owner = painted.querySelector<HTMLElement>(`[data-testid="${CSS_ESCAPE(id)}"]`); return owner?.matches(FOCUSABLE) ? owner : owner?.querySelector<HTMLElement>('button') ?? owner ?? null; };
    const rest = () => { // the part is read again: focus stays with it until the hand-off can finish
      const line = h.heading ? h.waiting?.(painted) : null;
      if (line) { line.tabIndex = -1; line.focus({ preventScroll: true }); }
      h.rest = line?.dataset.testid;
    };
    const fromPainted = focusOwner(painted, h.from);
    const to = h.to ? hook(h.to) : null;
    if (to && (lost || fromPainted?.contains(active))) {
      to.focus({ preventScroll: true }); handoff = null; return null;
    }
    if (fromPainted) {
      // Not finished, or finished without removing it (e.g. a refused action): a control that was
      // disabled while busy lost focus to body; give it back once it is usable again.
      const again = controlAt(painted, h.from);
      if (lost && again && !again.disabled) {
        again.focus({ preventScroll: true });
        if (recoveries.has(again)) handoff = null; // offered again when a paint takes it away
      } else if (lost && !again) rest();
      return null;
    }
    if (!lost) { handoff = null; return null; }
    const heading = h.heading?.(painted) ?? null;
    if (!heading) { // wait for the resulting state's heading
      rest();
      if (!h.heading) handoff = null;
      return null;
    }
    handoff = null;
    // Owning headings carry a stable hook and tabindex=-1 in their components, so a later repaint
    // keeps focus on them; the notice is drawn by the caller's notice step.
    heading.focus({ preventScroll: true });
    const notice = typeof h.notice === 'function' ? h.notice(heading, language()) : h.notice;
    handoffNote = notice && heading.dataset.testid && h.notice ? { hook: heading.dataset.testid, notice: h.notice, quiet: h.quiet } : null;
    return heading;
  }

  /** Draws the notice while focus stays on the heading that took it. */
  function showNote(painted: HTMLElement) {
    if (!handoffNote) return;
    const at = document.activeElement as HTMLElement | null;
    if (at && painted.contains(at) && at.dataset.testid === handoffNote.hook) {
      const note = document.createElement('p');
      note.className = 'ap-note ap-handoff-notice';
      note.dataset.testid = 'focus-handoff-notice';
      if (!handoffNote.quiet) note.setAttribute('role', 'status');
      const locale = language();
      const text = typeof handoffNote.notice === 'function' ? handoffNote.notice(at, locale) : handoffNote.notice;
      if (!text) { handoffNote = null; return; }
      const name = (at.dataset.handoffName ?? at.textContent ?? '').trim().slice(0, 120);
      note.textContent = HANDOFF_COPY[locale].focusSuffix(text, name);
      (at.parentElement?.matches('.ap-row,.ap-status-row,.ap-activity>h3') ? at.parentElement : at).after(note);
    } else handoffNote = null;
  }

  return {
    resolve, showNote,
    request(h: Handoff) { const from = focusKey(root); handoff = from ? { ...h, from } : null; },
    cancel() { handoff = null; handoffNote = null; },
    /** A context change cancels hand-offs; this one was requested by the action that makes it. */
    keepThrough(change: () => void) { const requested = handoff; change(); handoff = requested; },
  };
}
