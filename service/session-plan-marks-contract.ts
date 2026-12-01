import { SERVICE_MARKS_MAX, SERVICE_MARK_RATE_MAX, type ServiceMark } from '@openchamber/sdk';
import type { Counts } from '../shared/progress.ts';

export const SESSION_PLAN_MARK_STATES = ['needs-you', 'blocked', 'in-progress'] as const;
export type SessionPlanMarkState = typeof SESSION_PLAN_MARK_STATES[number];
export type SessionPlanMarkTarget = Readonly<{ sessionId: string; directory?: never; branch?: never }>;
export type SessionPlanMarkPresentation = Readonly<{ state: SessionPlanMarkState; counts: Readonly<Pick<Counts, 'done' | 'total'>> }>;
export type SessionPlanMarkPayload = Readonly<Omit<ServiceMark, 'url'> & { url?: never }>;

export const SESSION_PLAN_MARK_LIMITS = Object.freeze({
  quietMs: 7 * 24 * 60 * 60 * 1000,
  planSlots: 512,
  inputBytes: 8 * 1024 * 1024,
  targets: SERVICE_MARKS_MAX,
  changes: SERVICE_MARK_RATE_MAX,
  changeWindowMs: 60_000,
});

export type SessionPlanMark = SessionPlanMarkPresentation & Readonly<{
  target: SessionPlanMarkTarget;
  /** Ranking metadata, never sent to the host. */
  planId: string;
  reportedAtMs: number;
}>;

export type SessionPlanMarksScope = Readonly<{
  storeId: string;
  sourceId: string;
  /** Process-local binding generation, owned by the service; fence across rebinds even to the same source. */
  bindingGeneration: number;
}>;

/** Desired state, not a patch. Ordered and unique by target, limited to `targets`. */
export interface SessionPlanMarksSnapshot {
  readonly scope: SessionPlanMarksScope | null;
  readonly marks: readonly SessionPlanMark[];
}

const compareId = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;

/** Use for both per-owner winners and admission under the host target cap. */
export function compareSessionPlanMarks(a: SessionPlanMark, b: SessionPlanMark): number {
  return SESSION_PLAN_MARK_STATES.indexOf(a.state) - SESSION_PLAN_MARK_STATES.indexOf(b.state)
    || b.reportedAtMs - a.reportedAtMs
    || compareId(a.target.sessionId, b.target.sessionId)
    || compareId(a.planId, b.planId);
}
