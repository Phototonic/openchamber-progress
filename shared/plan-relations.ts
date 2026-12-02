import { identifier, type Status } from './progress.ts';

export const PLAN_RELATIONS = 1;
export const RELATION_LIMITS = { edges: 128, plans: 32, visits: 4096, snapshotBytes: 8 * 1024 * 1024 } as const;

export type RelationAction = 'set' | 'remove';
export interface RequiresRelation { kind: 'requires'; plan: string; item: string; targetRev?: number }
export interface ChildPlanRelation { kind: 'child-plan'; plan: string; targetRev?: number }
export type PlanRelation = RequiresRelation | ChildPlanRelation | { kind: 'discovered-from'; plan: string; item: string };
export interface RelationEndpoint { plan: string; item: string }
export interface ObservedTask { revision: number; cleanupRev: number; status: Status }
export interface RequiresFact { item: string; target: RelationEndpoint; observed: ObservedTask | null }
export interface RequiredByFact { item: string; dependent: RelationEndpoint; observed: ObservedTask | null; unlocks: boolean }
export interface ChildPlanObservation {
  revision: number; cleanupRev: number; done: number; total: number; blocked: boolean;
}
export interface ChildPlanFact { plan: string; observed: ChildPlanObservation | null }
export interface ChildTaskFact extends ChildPlanFact { item: string }
export interface ChildPlanRead {
  coverage: 'complete' | 'partial';
  rows: ChildTaskFact[];
}
export interface ChildPlanRollup {
  coverage: ChildPlanRead['coverage'];
  plans: ChildPlanFact[];
}
/** Bound to the enclosing authenticated first page and its local progress/cleanup pins. */
export interface PlanRelationsRead {
  version: typeof PLAN_RELATIONS;
  source: string;
  plan: string;
  revision: number;
  cleanupRev: number;
  coverage: 'complete' | 'partial';
  token: string;
  requires: RequiresFact[];
  requiredBy: RequiredByFact[];
  children?: ChildPlanRead;
}

export function validRelation(value: unknown, localPlan: string, action: RelationAction): value is PlanRelation {
  if (!record(value) || !identifier(value.plan)) return false;
  if (value.kind === 'discovered-from') return value.plan === localPlan && identifier(value.item) && exact(value,'kind','plan','item');
  if (value.plan === localPlan) return false;
  const keys = action === 'set' ? ['kind', 'plan', 'targetRev'] : ['kind', 'plan'];
  if (value.kind === 'child-plan') return exact(value, ...keys) && (action === 'remove' || integer(value.targetRev, 1));
  return value.kind === 'requires' && identifier(value.item) && exact(value, ...keys, 'item') &&
    (action === 'remove' || integer(value.targetRev));
}

const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const integer = (v: unknown, min = 0): v is number => Number.isSafeInteger(v) && Number(v) >= min;
const exact = (v: Record<string, unknown>, ...keys: string[]) => Object.keys(v).length === keys.length && keys.every(k => Object.hasOwn(v, k));
const endpoint = (v: unknown, plan: string) => record(v) && exact(v, 'plan', 'item') && identifier(v.plan) && v.plan !== plan && identifier(v.item);
const observation = (v: unknown) => v === null || record(v) && exact(v, 'revision', 'cleanupRev', 'status') &&
  integer(v.revision, 1) && integer(v.cleanupRev) && typeof v.status === 'string' && ['pending','working','blocked','done','skipped'].includes(v.status);

const childObservation = (v: unknown) => v === null || record(v) && exact(v, 'revision', 'cleanupRev', 'done', 'total', 'blocked') &&
  integer(v.revision, 1) && integer(v.cleanupRev) && integer(v.done) && integer(v.total) && v.total <= 1000 &&
  v.done <= v.total && typeof v.blocked === 'boolean' && (!v.blocked || v.done < v.total);
const childFact = (r: Record<string, unknown>, plan: string) => identifier(r.plan) && r.plan !== plan && childObservation(r.observed);
const covered = (coverage: unknown, facts: readonly ChildPlanFact[]) =>
  coverage === 'partial' || coverage === 'complete' && facts.every(r => r.observed !== null);

function readChildTasks(v: unknown, plan: string): v is ChildPlanRead {
  return record(v) && exact(v, 'coverage', 'rows') && Array.isArray(v.rows) && v.rows.length <= RELATION_LIMITS.edges &&
    v.rows.every(r => record(r) && exact(r, 'item', 'plan', 'observed') && identifier(r.item) && childFact(r, plan)) &&
    new Set(v.rows.map(r => r.item)).size === v.rows.length && covered(v.coverage, v.rows);
}

export function readChildPlanRollup(v: unknown, plan: string): ChildPlanRollup | undefined {
  if (!record(v) || !exact(v, 'coverage', 'plans') || !Array.isArray(v.plans) || !v.plans.length || v.plans.length > RELATION_LIMITS.plans ||
      !v.plans.every(r => record(r) && exact(r, 'plan', 'observed') && childFact(r, plan)) ||
      new Set(v.plans.map(r => r.plan)).size !== v.plans.length || !covered(v.coverage, v.plans)) return undefined;
  return v as unknown as ChildPlanRollup;
}

export function readPlanRelations(value: unknown, pin: { source: string; plan: string; revision: number; cleanupRev: number }): PlanRelationsRead | null {
  if (!record(value) || !exact(value, 'version', 'source', 'plan', 'revision', 'cleanupRev', 'coverage', 'token', 'requires', 'requiredBy',
        ...(Object.hasOwn(value, 'children') ? ['children'] : [])) ||
      value.version !== PLAN_RELATIONS || value.source !== pin.source || value.plan !== pin.plan || value.revision !== pin.revision || value.cleanupRev !== pin.cleanupRev ||
      (value.coverage !== 'complete' && value.coverage !== 'partial') || typeof value.token !== 'string' || !/^[a-f0-9]{64}$/.test(value.token)) return null;
  const { requires, requiredBy } = value;
  if (!Array.isArray(requires) || !Array.isArray(requiredBy) || requires.length > RELATION_LIMITS.edges || requiredBy.length > RELATION_LIMITS.edges) return null;
  const unique = (rows: (RequiresFact | RequiredByFact)[]) => new Set(rows.map(row => {
    const other = 'target' in row ? row.target : row.dependent;
    return `${row.item}/${other.plan}/${other.item}`;
  })).size === rows.length;
  if (!requires.every(r => record(r) && exact(r, 'item', 'target', 'observed') && identifier(r.item) && endpoint(r.target, pin.plan) && observation(r.observed)) ||
      !requiredBy.every(r => record(r) && exact(r, 'item', 'dependent', 'observed', 'unlocks') && identifier(r.item) && endpoint(r.dependent, pin.plan) && observation(r.observed) &&
        typeof r.unlocks === 'boolean' && (!r.unlocks || value.coverage === 'complete' && record(r.observed) && r.observed.status === 'pending')) ||
      !unique(requires) || !unique(requiredBy)) return null;
  if (Object.hasOwn(value, 'children') && !readChildTasks(value.children, pin.plan)) {
    // Invalid optional child evidence must not discard otherwise valid prerequisites.
    const { children: _, ...base } = value;
    return base as unknown as PlanRelationsRead;
  }
  return value as unknown as PlanRelationsRead;
}
