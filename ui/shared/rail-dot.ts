// The host's own mark on the closed panel's icon: how many Needs you items are new since the panel was last seen.
// - decided from the reading the panel already makes; no request, timer or stored value of its own
// - one number per extension and the last writer wins, so only the panel's frame writes it
// - silent, and a number is all that leaves the frame
import type { InboxModel, InboxPanel } from './inbox.ts';
import { hiddenItemKey } from './device-view-state.ts';

/** The most the host takes. */
const LIMIT = 999;
/** The part of the width that counts as whole; the rest is for rounding. */
const WHOLE = .9;

/** A reading that is still being continued or checked cannot say which items are new: they may only not have been read before. */
const settled = (m: InboxModel) => m.availability === 'ready' && !m.canContinue && !m.loadingMore && !m.rechecking && !m.moreFailed;

export class RailDot {
  private owner = '';
  /** Every item there when the panel was last seen, those hidden on this device too; null until the next settled reading. */
  private seen: Set<string> | null = null;
  private shown = true;
  /** The number the host holds; null when it refused the last one. */
  private sent: number | null = 0;
  private readonly host: { setBadge(count: number | null): Promise<void> };
  constructor(host: { setBadge(count: number | null): Promise<void> }) { this.host = host; }

  /** After a successful refresh. `owner`: account and store identity; another one forgets what was seen. */
  update(owner: string, panel: InboxPanel | null) {
    if (owner !== this.owner) { this.owner = owner; this.seen = null; this.send(0); }
    if (!panel || !settled(panel.model)) return;
    const keys = panel.model.needsYou.map(row => hiddenItemKey(panel.storeId ?? '', row));
    if (this.shown || !this.seen) { this.seen = new Set(keys); this.send(0); return; }
    // Choices of this device that cannot be read must not bring a hidden item back as new.
    if (panel.device?.error === 'read') return;
    this.send(keys.filter(key => !this.seen!.has(key) && !panel.device?.hidden(key)).length);
  }

  /** Being shown again starts over: the next settled reading says what was seen. Closing keeps it. */
  setShown(shown: boolean) {
    if (shown === this.shown) return;
    this.shown = shown;
    if (shown) { this.seen = null; this.send(0); }
  }

  private send(count: number) {
    const n = Math.min(count, LIMIT);
    if (n === this.sent) return;
    this.sent = n;
    const refused = () => { if (this.sent === n) this.sent = null; };
    try { this.host.setBadge(n || null).catch(refused); } catch { refused(); }
  }
}

/**
 * Tells the mark whether the panel has its whole width in the window. A closed one keeps its width and is cut off: entirely, or in
 * OpenChamber 2.10.2 beside an open Work Status down to that section's width. An unseen line across the top measures it, because the
 * page itself is as high as its reading. A panel that is only covered by another tab counts as shown: the host lays its resize
 * handle over an open one, so the browser's `isVisible` says "covered" of both.
 * Without an observer the panel never counts as closed.
 */
export function watchShown(dot: Pick<RailDot, 'setShown'>): () => void {
  if (typeof IntersectionObserver === 'undefined') return () => {};
  const line = document.createElement('div');
  line.setAttribute('aria-hidden', 'true');
  line.style.cssText = 'position:fixed;inset:0 0 auto;height:1px;visibility:hidden;pointer-events:none';
  document.documentElement.append(line);
  const observer = new IntersectionObserver(entries => {
    const { isIntersecting, intersectionRatio } = entries.at(-1)!;
    dot.setShown(isIntersecting && intersectionRatio >= WHOLE);
  }, { threshold: WHOLE });
  observer.observe(line);
  return () => { observer.disconnect(); line.remove(); };
}
