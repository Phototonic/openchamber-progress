import type { PlanView } from '../../ui/shared/model.ts';
import type { ReturnSummaryClaim, ReturnSummaryContent, ReturnSummaryView } from '../../ui/shared/return-summary-contract.ts';

export const AWAY_SESSION = 'session-example';
export const AWAY_SOURCE = 'source-example';
export const AWAY_STORE = 'store-example';

function plan(id: string, title: string, ownerSessionId = AWAY_SESSION): PlanView {
  return {
    key: `${AWAY_SOURCE}/${id}`, id, sourceId: AWAY_SOURCE, title, ownerSessionId,
    revision: 4, structuralRevision: 1, lifecycle: 'active', reportedAt: '2026-01-01T00:00:00.000Z',
    directory: '/example/project', counts: null, working: [], document: { state: 'unbound', checklistSynchronized: false, currentFile: '' },
    cleanup: { state: 'visible', revision: 0 },
  };
}

export const awayPlans = {
  rollout: plan('rollout', 'Release checklist'),
  docs: plan('docs', 'Documentation'),
  outside: plan('outside', 'Separate work', 'session-other'),
};

export const awayLibrary = [awayPlans.rollout, awayPlans.docs, awayPlans.outside];
export const awayRead = {
  storeId: AWAY_STORE,
  sources: [{ id: AWAY_SOURCE, verified: true }],
  binding: { sourceId: AWAY_SOURCE, verified: true },
  truncated: false,
} satisfies ReturnSummaryClaim['read'];

export const awayClaim: ReturnSummaryClaim = {
  scope: AWAY_SESSION, integrationAccount: null, capable: true, fresh: true, read: awayRead,
  plans: awayLibrary.filter(p => p.ownerSessionId === AWAY_SESSION),
};

export const awayContent: ReturnSummaryContent = {
  counts: { completed: 2, blocked: 1 }, partial: false,
  plans: [
    { key: awayPlans.rollout.key, title: awayPlans.rollout.title, after: 1, to: 4, coverageFrom: 1, partial: false, counts: { completed: 2, blocked: 0 } },
    { key: awayPlans.docs.key, title: awayPlans.docs.title, after: 1, to: 4, coverageFrom: 1, partial: false, counts: { completed: 0, blocked: 1 } },
  ],
};

const awayPartial: ReturnSummaryContent = {
  ...awayContent, partial: true,
  plans: [{ ...awayContent.plans[0], coverageFrom: 2, partial: true }, awayContent.plans[1]],
};

export const awayViews = {
  firstOrigin: { state: 'hidden' },
  complete: { state: 'summary', content: awayContent },
  partial: { state: 'summary', content: awayPartial },
  twoReaders: { state: 'details', content: awayContent, save: 'saved' },
  retiredReply: { state: 'hidden' },
  failedSave: { state: 'details', content: awayPartial, save: 'failed' },
} satisfies Record<string, ReturnSummaryView>;
