import type { HistoryMapLink } from './history-map-reading.ts';
import { historyBlock, planActivityBlock } from './history-view.ts';
import { sameBinding } from './change-digest.ts';
import { occurrenceText } from './change-digest-view.ts';
import { readChangeDigest } from './source.ts';
import type { PlanView } from './model.ts';
import type { ViewContext } from './view-context.ts';

/**
 * History's Revisions, then the collapsed Activity section beneath them. Activity is its own paged
 * read: it is requested only when the reader opens it, never by showing History, and it neither reads
 * nor saves a review point. It does not wait for the Revisions read, so each can fail on its own.
 */
export function revisionHistory<U>(vc: ViewContext<U>, plan: PlanView, mapLink?: HistoryMapLink) {
  const block = revisions(vc, plan, mapLink), activity = vc.planActivity(plan);
  if (!activity) return block;
  const both = document.createDocumentFragment();
  both.append(block, planActivityBlock(plan, activity, vc.env));
  return both;
}

function revisions<U>(vc: ViewContext<U>, plan: PlanView, mapLink?: HistoryMapLink) {
  const reading = vc.reading, read = vc.read;
  const scope = JSON.stringify([read?.storeId, read?.binding, plan.key, plan.revision, plan.cleanup?.revision]);
  return historyBlock(plan, vc.history(plan), vc.env, () => vc.requestHistory(plan),
    reading && read && vc.health?.planChangeDigests === 1 ? {
      mapLink, describe: events => occurrenceText(events, vc.env.locale),
      selected: reading.revisionDetail?.scope === scope ? reading.revisionDetail : undefined,
      inspect: revision => {
        const claim = { scope, revision, result: 'loading' as const };
        const own = () => reading.current()?.revisionDetail === claim;
        reading.set({ revisionDetail: claim }, root => root.querySelector<HTMLElement>('[data-testid="inspect-revision-' + revision + '"] button')?.focus());
        void readChangeDigest(vc.service(own), { storeId: read.storeId, source: plan.sourceId, plan: plan.id, to: revision, after: revision > 1 ? revision - 1 : null, cleanupRev: plan.cleanup?.revision ?? 0 }).then(r => {
          if (!own()) return;
          const result = r.ok && sameBinding(read.binding, r.digest.sourceBinding) && r.digest.cleanup.state === (plan.cleanup?.state ?? 'visible')
            ? r.digest : 'unavailable';
          reading.set({ revisionDetail: { scope, revision, result } });
        });
      },
    } : undefined);
}
