// What a screen reader hears from the map: the frame's live region and its queue, and a focused card that keeps
// its identity and its words across a repaint.
import type { MapInteractionBinding } from './dependency-map-canvas.ts';
import { mapAnnouncementText, type MapAnnouncement } from './dependency-map-interaction.ts';
import type { InterfaceLanguage } from './i18n.ts';

/**
 * The frame's one polite live region, appended to `<body>` outside every repainted root. Created
 * only by a map-capable frame (Work Status never mounts the view). Repaints never write to it.
 */
function mapAnnouncer(doc: Document) {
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

/** Where focus lands on the map when what had it is not in this paint: a preview's control, or the update of History that led here. */
export function missingMapPreviewFocus(root: HTMLElement, id: string): HTMLElement | null {
  // An update with a task gives focus to its card afterwards; for any other one the slider says the moment.
  if (id.startsWith('update-') && root.querySelector('[data-testid="map-host"]')) return root.querySelector<HTMLElement>('[data-testid="replay-range"]:not(:disabled)') ?? root.querySelector<HTMLElement>('[data-testid="plan-view-map"] button');
  if (!id.startsWith('map-preview-')) return null;
  return root.querySelector<HTMLElement>('.ap-map-card[tabindex="0"]')
    ?? root.querySelector<HTMLElement>('[data-testid="plan-view-map"] button');
}

const deferredCardSpeech = new WeakMap<HTMLButtonElement, { description: string | null; label: string | null }>();
export function restoreCardSpeech(card: HTMLButtonElement) {
  const deferred = deferredCardSpeech.get(card);
  if (!deferred) return;
  // Keep the entry until the once-only blur listener runs; an explicit selection
  // can release the text before blur and another refresh may defer it again.
  // At an earlier moment they are not true; back at now the map puts them on every card itself.
  if (card.isConnected && !card.closest('[data-moment]')) {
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

export interface MapSpeechSource {
  /** The painted map's controller, or null for a read-only map, which says nothing. */
  binding: () => MapInteractionBinding | null;
  language: () => InterfaceLanguage;
  /** The frame words its announcements itself (a change's map): their text is final. */
  ownWords: () => boolean;
  /** The painted card of a task. */
  card: (id: string) => HTMLButtonElement | null;
}
/** One frame's spoken messages: the live region, the queued controller message and what a press or selection already said. */
export function createMapSpeech(source: MapSpeechSource) {
  const { binding, language: lang } = source;
  let announcer: HTMLElement | null = null;
  // Latest announcement token and its deferred repeat frame, if any.
  let spoken = 0, speakFrame = 0;
  // Controller speech waits one task (after this turn's focus and any repaint's restore; a timer, not
  // an animation frame, so a throttled window can't hold it back). A
  // selection description is dropped when its own card took focus: the card's name already says
  // it, so it is spoken once (from the focus), not twice. Everything else is spoken.
  let speech: { text: string; message?: MapAnnouncement; selection: string | null; focus: string | null; identity: string | null; generation: number; timer: ReturnType<typeof setTimeout> | undefined } | null = null;
  // The task a `selection` command named in this turn (cleared at the end of the turn), and the
  // card a pointer press just moved focus onto (cleared once its click has dispatched).
  let turnSelection: string | null = null, pointerFocused: string | null = null;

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
      const text = item.message && !source.ownWords() ? mapAnnouncementText(item.message, lang()) : item.text;
      const card = item.message?.kind === 'selection' && item.selection && !source.ownWords()
        ? source.card(item.selection) : null;
      const unlock = card && (deferredCardSpeech.get(card)?.description ?? card.getAttribute('aria-description'));
      announce(unlock ? `${text}${lang() === 'zh-CN' ? '' : ' '}${unlock}` : text);
    }, 0);
    speech = item;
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

  return {
    announce, queueSpeech, clearAnnouncements,
    /** An interactive paint in this document: its live region from now on. */
    useDocument(doc: Document) { announcer = mapAnnouncer(doc); },
    /** Remembered for this turn only, so the following announcement can be matched to it. */
    selecting(id: string | null) { turnSelection = id; queueMicrotask(() => { turnSelection = null; }); },
    /** A focus action on the card a queued selection description names. */
    focusing(id: string | null) { if (speech?.selection && speech.selection === id) speech.focus = id; },
    /** A press moved focus onto this card (null: it did not, or its click has dispatched). */
    pointed(id: string | null) { pointerFocused = id; },
  };
}
