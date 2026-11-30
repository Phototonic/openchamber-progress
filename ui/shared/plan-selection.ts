// Shared by Work Status, the rail and explicit session handoffs; no live activity inference.
import { orderPlans, type PlanView } from './model.ts';
import type { Scope } from './scope.ts';

export const railPlanKey = (sessionId: string) => `rail-plan:${sessionId}`;

export function automaticPlan(scope: Scope): PlanView | null {
  return scope.kind === 'none' ? null : automaticPlanForChoices(scope.plans);
}

/** Prefer explicitly working plans; otherwise keep the caller's scoped order. */
export function automaticPlanForChoices(plans: readonly PlanView[]): PlanView | null {
  const working = plans.filter((p) => p.lifecycle === 'active' && p.working.length > 0);
  return orderPlans(working)[0] ?? plans[0] ?? null;
}
