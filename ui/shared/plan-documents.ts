// Recorded documents and histories one frame has open, kept by capture and by revision (docs/ui/document-history.md).
import type { DocumentBody, HistoryEntry, PlanView, StoreRead } from './model.ts';
import { PlanReadingMemory } from './refresh.ts';
import { readDocument, readHistory, type ServiceHost } from './source.ts';
import type { Loadable } from './view-context.ts';

type HistoryReading = { entries: HistoryEntry[]; gap?: boolean; truncated: boolean };
/** What the recorded documents and histories need to know of the frame, and what they tell it. */
interface PlanDocumentsDeps {
  service: (current: () => boolean) => ServiceHost;
  identity: () => string;
  /** Something a paint shows changed in the background. */
  changed: () => void;
}

/** Recorded document texts and histories of recently opened plans. The caller decides whether the list allows a read. */
export function createPlanDocuments(deps: PlanDocumentsDeps) {
  /** `capture`: of a loaded body, the capture its text came from; of a read in flight, the listed one it was asked for. */
  const documents = new PlanReadingMemory<{ capture: number | undefined; value: Loadable<DocumentBody> }>();
  const histories = new PlanReadingMemory<Loadable<HistoryReading>>();
  /** Replies of an earlier generation never land. */
  let generation = 0;
  let disposed = false;

  const docPin = (p: PlanView) => `${p.document.captureId ?? 'none'}:${p.document.state}:${p.revision}`;
  /**
   * The document reading for the listed plan. Text of the listed capture, or the read fetching it, outlives a report
   * that kept the capture. Anything else (a failure, a missing text, another capture's body) belongs to its revision.
   */
  const documentOf = (p: PlanView): Loadable<DocumentBody> | null => {
    const entry = documents.get(p.key);
    if (!entry) return null;
    const { capture, value } = entry.value;
    const kept = capture !== undefined && capture === p.document.captureId && (value.state === 'loading' || value.state === 'ready' && value.value.text !== null);
    return kept || entry.pin === docPin(p) ? value : null;
  };
  /** `keepFailure`: a repaint for another language retries nothing. */
  function requestDocument(p: PlanView, read: StoreRead, keepFailure: boolean) {
    const pin = docPin(p);
    const existing = documentOf(p);
    if (keepFailure && existing) return;
    if (existing && existing.state !== 'error') return;
    const pending: Loadable<DocumentBody> = { state: 'loading' };
    documents.remember(p.key, pin, { capture: p.document.captureId, value: pending });
    const id = deps.identity(), started = generation;
    const own = () => !disposed && id === deps.identity() && started === generation && documents.get(p.key)?.value.value === pending;
    void readDocument(deps.service(own), p, read).then((r) => {
      if (!own()) return;
      documents.remember(p.key, pin, r.ok ? { capture: r.body.captureId, value: { state: 'ready', value: r.body } } : { capture: undefined, value: { state: 'error', failure: r.failure } });
      deps.changed();
    });
    deps.changed();
  }

  const historyOf = (p: PlanView) => histories.read(p.key, p.revision) ?? null;
  function requestHistory(p: PlanView, read: StoreRead, counts: boolean) {
    const existing = histories.read(p.key, p.revision);
    if (existing && existing.state !== 'error') return;
    const pending: Loadable<HistoryReading> = { state: 'loading' };
    histories.remember(p.key, p.revision, pending);
    const id = deps.identity(), started = generation;
    const own = () => !disposed && id === deps.identity() && started === generation && histories.read(p.key, p.revision) === pending;
    void readHistory(deps.service(own), p, 5, counts, read).then((r) => {
      if (!own()) return;
      histories.remember(p.key, p.revision, r.ok ? { state: 'ready', value: { entries: r.entries, gap: r.gap, truncated: r.truncated } } : { state: 'error', failure: r.failure });
      deps.changed();
    });
    deps.changed();
  }

  return {
    documentOf, requestDocument, historyOf, requestHistory,
    /** Drops the reads in flight, so nothing they return lands. */
    retire() {
      generation++;
      documents.deleteWhere(entry => entry.value.value.state === 'loading');
      histories.deleteWhere(entry => entry.value.state === 'loading');
    },
    /** Keeps only these plans; a dropped read in flight cannot return. */
    retain(keep: ReadonlySet<string>) { for (const cache of [documents, histories]) cache.deleteWhere((_, key) => !keep.has(key)); },
    clear() { documents.clear(); histories.clear(); },
    dispose() { disposed = true; },
  };
}
