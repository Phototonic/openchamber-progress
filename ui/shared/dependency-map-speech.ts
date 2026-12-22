// What a screen reader hears from the map: the frame's live region, and a focused card that keeps its identity
// and its words across a repaint.

/**
 * The frame's one polite live region, appended to `<body>` outside every repainted root. Created
 * only by a map-capable frame (Work Status never mounts the view). Repaints never write to it.
 */
export function mapAnnouncer(doc: Document) {
  let node = doc.querySelector<HTMLElement>('[data-testid="map-announcer"]');
  if (!node) {
    node = doc.createElement('div');
    node.className = 'ap-sr';
    node.dataset.testid = 'map-announcer';
    node.setAttribute('role', 'status');
    node.setAttribute('aria-live', 'polite');
    node.setAttribute('aria-atomic', 'true');
    doc.body.append(node);
  }
  return node;
}

export function missingMapPreviewFocus(root: HTMLElement, id: string): HTMLElement | null {
  if (!id.startsWith('map-preview-')) return null;
  return root.querySelector<HTMLElement>('.ap-map-card[tabindex="0"]')
    ?? root.querySelector<HTMLElement>('[data-testid="plan-view-map"] button');
}

export const deferredCardSpeech = new WeakMap<HTMLButtonElement, { description: string | null; label: string | null }>();
export function restoreCardSpeech(card: HTMLButtonElement) {
  const deferred = deferredCardSpeech.get(card);
  if (!deferred) return;
  // Keep the entry until the once-only blur listener runs; an explicit selection
  // can release the text before blur and another refresh may defer it again.
  if (card.isConnected) {
    if (deferred.description) card.setAttribute('aria-description', deferred.description);
    if (deferred.label) card.setAttribute('aria-label', deferred.label);
  }
  deferred.description = deferred.label = null;
}

/** Preserve the focused card across the owner's root commit, not merely its focus key.
 * Other nodes use the ordinary paint. The card gets this paint's attributes, contents
 * and click closure, while its native focus/accessibility identity survives the move.
 * Older engines keep the owner's existing logical-focus restoration fallback.
 */
export function preserveMapFocus(previous: HTMLElement, next: HTMLElement) {
  const active = previous.ownerDocument.activeElement;
  if (!(active instanceof HTMLButtonElement) || !previous.contains(active) || !active.matches('.ap-map-card')) return;
  const oldRegion = active.closest<HTMLElement>('[data-map-identity]');
  const region = next.querySelector<HTMLElement>('[data-map-identity]');
  if (!oldRegion?.dataset.mapIdentity || oldRegion.dataset.mapIdentity !== region?.dataset.mapIdentity) return;
  const fresh = region.querySelector<HTMLButtonElement>(`.ap-map-card[data-task="${CSS.escape(active.dataset.task!)}"]`);
  const parent = fresh?.parentElement as (HTMLElement & { moveBefore?: (node: Node, before: Node | null) => void }) | null;
  if (!fresh || !parent || typeof parent.moveBefore !== 'function') return;
  const description = fresh.getAttribute('aria-description');
  const label = fresh.getAttribute('aria-label'), previousLabel = active.getAttribute('aria-label');
  const ownsFocus = previous.ownerDocument.hasFocus();
  const holdDescription = ownsFocus && !!description && description !== active.getAttribute('aria-description');
  const holdLabel = ownsFocus && region.dataset.current === 'false' && !!label && !!previousLabel && label !== previousLabel;
  let deferred = deferredCardSpeech.get(active);
  if (holdDescription || holdLabel) {
    if (!deferred) {
      deferred = { description: null, label: null };
      deferredCardSpeech.set(active, deferred);
      active.addEventListener('blur', () => {
        restoreCardSpeech(active);
        deferredCardSpeech.delete(active);
      }, { once: true });
    }
    deferred.description = holdDescription ? description : null;
    deferred.label = holdLabel ? label : null;
    // Don't transiently rename the focused card while a picture revalidates.
    // Orca also voices descriptions when they return, so withdraw stale unlocks
    // immediately and apply the newest description when the reader moves on.
    if (holdLabel) fresh.setAttribute('aria-label', previousLabel);
    if (holdDescription) fresh.removeAttribute('aria-description');
  } else if (deferred) deferred.description = deferred.label = null;
  for (const a of [...active.attributes]) if (!fresh.hasAttribute(a.name)) active.removeAttribute(a.name);
  for (const a of [...fresh.attributes]) if (active.getAttribute(a.name) !== a.value) active.setAttribute(a.name, a.value);
  if (active.innerHTML !== fresh.innerHTML) active.replaceChildren(...fresh.childNodes);
  active.onclick = fresh.onclick;
  parent.moveBefore(active, fresh);
  fresh.remove();
}
