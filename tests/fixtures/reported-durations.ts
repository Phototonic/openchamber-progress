import type { Envelope, PlanRead, ReportedDurationsCapability, ReportedDurationsQuery } from '../../shared/progress.ts';

export const DURATION_HEALTH = {
  ok: true, ready: true, sqlite: true, protocolVersion: 2, schemaVersion: 2, reportedDurations: 1,
} as const satisfies ReportedDurationsCapability & Pick<Envelope, 'protocolVersion' | 'schemaVersion'> & {
  ok: true; ready: true; sqlite: boolean;
};
export const DURATION_QUERY = { reportedDurations: '1' } as const satisfies ReportedDurationsQuery;

const firstAt = '2026-01-01T09:00:00.000Z';
const reportedAt = '2026-01-01T09:08:00.000Z';
const sourceId = 'source-alpha';
const sessionId = 'coordinator-alpha';
const directory = '/fixture/project';

/** Synthetic legacy detail, valid without a projection even when a plan has done rows. */
export const LEGACY_DURATION_DETAIL = {
  protocolVersion: 2, schemaVersion: 2, storeId: 'store-fixture',
  sources: [{ id: sourceId, configRoot: '/fixture/config', dataRoot: '/fixture/data', verified: true }],
  sourceBinding: { sourceId, verified: true }, captureEnabled: true, coverage: 'recorded-only', diagnostics: [],
  plan: {
    id: 'plan-alpha', sourceId, title: 'Reported durations', sessionId, revision: 2, structuralRevision: 1,
    lifecycle: 'active', reportedAt, directory, counts: { done: 2, total: 4, remaining: 2, skipped: 1 },
    working: ['working-now'], document: { state: 'unbound', checklistSynchronized: false, currentFile: 'not-rechecked' },
    cleanup: { state: 'visible', revision: 0 },
  },
  items: { nextCursor: null, data: [
    { id: 'known-done', title: 'Verified completion', kind: 'task', status: 'done' },
    { id: 'unknown-done', title: 'Completion without observed start', kind: 'task', status: 'done' },
    { id: 'skipped-task', title: 'Skipped example', kind: 'task', status: 'skipped' },
    { id: 'working-now', title: 'Work in progress', kind: 'task', status: 'working' },
    { id: 'blocked-now', title: 'Waiting for input', kind: 'task', status: 'blocked' },
  ] },
  contributions: { nextCursor: null, data: [
    { revision: 1, reportedAt: firstAt, mode: 'direct', reporterSessionId: sessionId, reporterAgent: 'coordinator', attributedSessionId: sessionId, itemIds: ['known-done', 'working-now'] },
    { revision: 2, reportedAt, mode: 'direct', reporterSessionId: sessionId, reporterAgent: 'coordinator', attributedSessionId: sessionId, itemIds: ['known-done', 'unknown-done', 'skipped-task', 'blocked-now'] },
  ] },
  links: [],
  timing: { readAt: reportedAt, items: { 'working-now': { since: firstAt, kind: 'exact' } } },
  blockedTiming: { readAt: reportedAt, items: { 'blocked-now': { since: reportedAt, kind: 'exact' } } },
} satisfies Envelope & PlanRead;

export const REPORTED_DURATION_DETAIL = {
  ...LEGACY_DURATION_DETAIL, reportedDurations: { planMs: 480_000, doneMs: { 'known-done': 480_000 } },
} satisfies Envelope & PlanRead;

/** No plan endpoints or task start could be proved. Neither span is represented as zero. */
export const UNKNOWN_DURATION_DETAIL = {
  ...LEGACY_DURATION_DETAIL, reportedDurations: { planMs: null, doneMs: {} },
} satisfies Envelope & PlanRead;
