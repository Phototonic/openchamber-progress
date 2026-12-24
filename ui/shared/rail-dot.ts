// The host's own mark on the closed panel's icon: how many Needs you items are new since the panel was last seen.
// - decided from the reading the panel already makes; no request, timer or stored value of its own
// - a reading with unreadable plans may add items; it never proves that an item it lacks is gone
// - one number per extension and the last writer wins, so only the panel's frame writes it
// - silent, and a number is all that leaves the frame
import type { InboxModel, InboxPanel } from './inbox.ts';
import { hiddenItemKey } from './device-view-state.ts';

/** The most the host takes. */
const LIMIT = 999;
/** How many items that a reading with unreadable plans no longer shows are remembered; the oldest go first. */
const REMEMBERED = 1000;
/** The part of the width that counts as whole; the rest is for rounding. */
const WHOLE = .9;

/** A reading that is still being continued or checked cannot say which items are new: they may only not have been read before. */
const settled = (m: InboxModel) => m.availability === 'ready' && !m.canContinue && !m.loadingMore && !m.rechecking && !m.moreFailed;

/** The task of an item. The rest of its key is the report of the blocker, which changes when the agent adds to it. */
const taskOf = (key: string): string => JSON.stringify((JSON.parse(key) as unknown[]).slice(0, 4));

export class RailDot {
  private owner = '';
  /** Every item there when the panel was last seen, those hidden on this device too. */
  private seen = new Set<string>();
  /** The next settled reading says what was seen, also when the panel is closed by then. */
  private fresh = true;
  /** The items that are new since then, those hidden on this device too, each with the number of unreadable plans when it was last read. */
  private marked = new Map<string, number>();
  /** The number of unreadable plans in the last settled reading. */
  private skipped = 0;
  private shown = true;
  /** The number the host holds; null when it refused the last one. */
  private sent: number | null = 0;
  private readonly host: { setBadge(count: number | null): Promise<void> };
  constructor(host: { setBadge(count: number | null): Promise<void> }) { this.host = host; }

  /**
   * After a successful refresh, after a continuation or recheck of the list, and with null at a change of context.
   * `owner`: account and store identity; another one forgets everything at once, without waiting for a reading.
   */
  update(owner: string, panel: InboxPanel | null) {
    if (owner !== this.owner) { this.owner = owner; this.seen.clear(); this.marked.clear(); this.fresh = true; this.send(0); }
    if (!panel || !settled(panel.model)) return;
    const { needsYou, gapped, skipped } = panel.model;
    const keys = new Set(needsYou.map(row => hiddenItemKey(panel.storeId ?? '', row)));
    if (this.shown || this.fresh) {
      const unsure = gapped ? [...this.seen].filter(key => !keys.has(key)).slice(-REMEMBERED) : [];
      this.seen = new Set([...unsure, ...keys]);
      this.fresh = false; this.skipped = skipped; this.marked.clear(); this.send(0);
      return;
    }
    // Choices of this device that cannot be read must not bring a hidden item back as new.
    if (panel.device?.error === 'read') return;
    const marked = new Map<string, number>();
    // More plans are unreadable than when this item was last read: its own may be among them, so it stays. Otherwise it is taken as answered.
    // An item that came back with a newer report was read, so its earlier one goes.
    const read = new Set([...keys].map(taskOf));
    for (const [key, before] of this.marked) if (!keys.has(key) && skipped > before && !read.has(taskOf(key)) && marked.size < REMEMBERED) marked.set(key, before);
    for (const key of keys) if (!this.seen.has(key)) marked.set(key, skipped);
    this.marked = marked; this.skipped = skipped;
    this.send([...marked.keys()].filter(key => !panel.device?.hidden(key)).length);
  }

  /** Being shown again starts over: the next settled reading says what was seen. Closing keeps it. */
  setShown(shown: boolean) {
    if (shown === this.shown) return;
    this.shown = shown;
    if (!shown) return;
    // The panel shows the last reading at once. A marked item whose plan that one could not read has not been seen.
    for (const [key, at] of this.marked) if (at === this.skipped) this.seen.add(key);
    this.marked.clear(); this.fresh = true; this.send(0);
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
