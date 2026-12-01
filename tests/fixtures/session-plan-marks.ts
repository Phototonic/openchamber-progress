import {
  SESSION_PLAN_MARK_LIMITS as LIMITS,
  type SessionPlanMark, type SessionPlanMarkPayload, type SessionPlanMarkState, type SessionPlanMarksSnapshot,
} from '../../service/session-plan-marks-contract.ts';

export const MARK_TIME = Date.parse('2026-01-08T00:00:00.000Z');
export const MARK_SCOPE = Object.freeze({ storeId: 'store-alpha', sourceId: 'source-alpha', bindingGeneration: 1 });
export function fixtureMark(
  state: SessionPlanMarkState, planId: string, sessionId = 'owner-alpha', reportedAtMs = MARK_TIME,
): SessionPlanMark {
  return Object.freeze({
    target: Object.freeze({ sessionId }), planId, reportedAtMs, state, counts: Object.freeze({ done: 1, total: 3 }),
  });
}

export const MARK_WINNERS = Object.freeze({
  decision: fixtureMark('needs-you', 'plan-review', 'owner-alpha', MARK_TIME - LIMITS.quietMs + 1),
  blocked: fixtureMark('blocked', 'plan-blocked', 'owner-alpha', MARK_TIME - 100),
  ordinary: fixtureMark('in-progress', 'plan-ordinary'),
});
const { decision, blocked, ordinary } = MARK_WINNERS;
const snapshot = (
  marks: SessionPlanMarksSnapshot['marks'], scope: SessionPlanMarksSnapshot['scope'] = MARK_SCOPE,
): SessionPlanMarksSnapshot => Object.freeze({ scope, marks: Object.freeze(marks) });

/** Desired snapshots for a fake projection (and expected results for Store fixtures). */
export const MARK_SNAPSHOTS = Object.freeze({
  initial: snapshot([decision]),
  // At the quiet boundary decision falls out even with Show quiet; it also falls out if closed/archived/deleted.
  decisionIneligible: snapshot([blocked]),
  decisionAndBlockedIneligible: snapshot([ordinary]),
  allIneligible: snapshot([]),
  // A newly committed report on the quiet plan restores it, with the new report time.
  recentReport: snapshot([fixtureMark('needs-you', decision.planId, decision.target.sessionId, MARK_TIME + 1)]),
  // No ownership proof (or old scope invalidated): never interpret as an additive empty page.
  noBinding: snapshot([], null),
  // Same target ID, different verified source: consumer must clear the old mark before fresh sets.
  rebound: snapshot([fixtureMark('in-progress', 'plan-beta')], Object.freeze({
    ...MARK_SCOPE, sourceId: 'source-beta', bindingGeneration: 2,
  })),
});

/** Budget admission examples. No fixture needs to allocate an oversized snapshot body. */
export const MARK_READ_LIMIT_CASES = Object.freeze({
  slots: Object.freeze({ withinBudget: LIMITS.planSlots, firstExcluded: LIMITS.planSlots + 1 }),
  bytes: Object.freeze({ withinBudget: LIMITS.inputBytes, firstExcluded: LIMITS.inputBytes + 1 }),
  // An unchecked plan might outrank owner-alpha's otherwise eligible ordinary plan.
  uncertainOwner: ordinary.target,
  // An unindexed candidate tail could contain a contender for any owner.
  overflowExpected: snapshot([]),
  // A byte gap with known owner does not disqualify an unrelated complete cohort.
  expected: snapshot([fixtureMark('blocked', 'plan-complete-cohort', 'owner-complete')]),
});

/** 201 distinct owner cohorts; the most urgent one must displace an ordinary tie at the cap. */
export const MARK_OVER_CAP = Object.freeze([
  ...Array.from({ length: LIMITS.targets }, (_, n) =>
    fixtureMark('in-progress', 'plan-ordinary', `owner-${String(n).padStart(3, '0')}`)),
  fixtureMark('needs-you', 'plan-review', 'owner-urgent', MARK_TIME - 100),
]);

/** SDK/callback evidence only. Designer owns the actual icon, tone and copy. */
export const MARK_PROBE_PAYLOAD: SessionPlanMarkPayload = Object.freeze({
  icon: 'checkbox-circle', tone: 'neutral', text: 'Reported plan state (fixture)',
});
