import type { Envelope, Item, Page, PlanRead, PlanSummaryRead, SearchState, SearchStateRow, TurnObservation } from '../../shared/progress.ts';

const storeId = 'store-fixture';
const source = 'source-alpha';
const plan = 'plan-alpha';
const revision = 4;
const cleanup = { state: 'visible', revision: 2 } as const;
const main = 'coordinator-alpha';
const child = 'child-alpha';
const reportedAt = '2026-01-01T09:00:00.000Z';
const items: Item[] = ['first', 'second', 'third', 'child-task'].map(id => ({
  id, title: `Working ${id}`, kind: 'task', status: 'working', reporterSessionId: main,
  ...(id === 'child-task' ? { assigneeSessionId: child } : {}),
}));

const envelope: Envelope = {
  protocolVersion: 2, schemaVersion: 2, storeId, sourceBinding: { sourceId: source, verified: true },
  sources: [{ id: source, verified: true, configRoot: '/fixture/config', dataRoot: '/fixture/data' }],
  captureEnabled: true, coverage: 'recorded-only', diagnostics: [],
};

function reads(turnObservation?: TurnObservation) {
  const annotation = turnObservation ? { turnObservation } : {};
  const summary: PlanSummaryRead = {
    id: plan, sourceId: source, title: 'Turn observation fixture', sessionId: main,
    directory: '/fixture/project', revision, structuralRevision: 1, lifecycle: 'active', reportedAt,
    cleanup, counts: { done: 0, total: items.length, remaining: items.length, skipped: 0 },
    working: items.map(item => item.id), document: { state: 'unbound', checklistSynchronized: false, currentFile: 'not-rechecked' },
    ...annotation,
  };
  const row = { source, plan, exists: true, revision, cleanup, ...annotation } satisfies SearchStateRow;
  return {
    list: { ...envelope, data: [summary], nextCursor: null } satisfies Envelope & Page<PlanSummaryRead>,
    detail: {
      ...envelope, plan: summary, items: { data: items, nextCursor: null },
      links: [{ sessionId: child, itemIds: ['child-task'] }], contributions: { data: [], nextCursor: null },
    } satisfies Envelope & PlanRead,
    searchState: {
      protocolVersion: 2, schemaVersion: 2, planTaskSearch: 1, storeId,
      sourceBinding: envelope.sourceBinding, captureEnabled: envelope.captureEnabled, data: [row],
    } satisfies SearchState,
  };
}

const pin = { storeId, source, plan, revision, cleanupRev: cleanup.revision };

export const TURN_OBSERVATION_READS = {
  // No observed terminal event, or a legacy service. These are indistinguishable on the wire.
  absent: reads(),
  shown: reads({ ...pin, kind: 'turn-finished', role: 'main', workingTaskCount: 3 }),
  childFailed: reads({ ...pin, kind: 'turn-failed', role: 'subagent', workingTaskCount: 1 }),
  // A later start from the observed session retires the line without any report.
  cleared: reads(),
};
