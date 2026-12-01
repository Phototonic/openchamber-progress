import { identifier, type Status } from './progress.ts';

export const PLAN_RELATIONS = 1;
export const RELATION_LIMITS = { edges: 128, plans: 32, visits: 4096, snapshotBytes: 8 * 1024 * 1024 } as const;

export type RelationAction = 'set' | 'remove';
/** Other kinds extend this exact-plan reference; only requires is admitted today. */
export interface RequiresRelation { kind: 'requires'; plan: string; item: string; targetRev?: number }
export type PlanRelation = RequiresRelation;
export interface RelationEndpoint { plan: string; item: string }
export interface ObservedTask { revision: number; cleanupRev: number; status: Status }
export interface RequiresFact { item: string; target: RelationEndpoint; observed: ObservedTask | null }
export interface RequiredByFact { item: string; dependent: RelationEndpoint; observed: ObservedTask | null; unlocks: boolean }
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
}

export function validRelation(value: unknown, localPlan: string, action: RelationAction): value is PlanRelation {
  if (!record(value)) return false;
  return Object.keys(value).every(k => ['kind', 'plan', 'item', 'targetRev'].includes(k)) &&
    value.kind === 'requires' && identifier(value.plan) && value.plan !== localPlan && identifier(value.item) &&
    (action === 'set' ? integer(value.targetRev) : !Object.hasOwn(value, 'targetRev'));
}

const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const integer = (v: unknown, min = 0): v is number => Number.isSafeInteger(v) && Number(v) >= min;
const exact = (v: Record<string, unknown>, ...keys: string[]) => Object.keys(v).length === keys.length && keys.every(k => Object.hasOwn(v, k));
const endpoint = (v: unknown, plan: string) => record(v) && exact(v, 'plan', 'item') && identifier(v.plan) && v.plan !== plan && identifier(v.item);
const observation = (v: unknown) => v === null || record(v) && exact(v, 'revision', 'cleanupRev', 'status') &&
  integer(v.revision, 1) && integer(v.cleanupRev) && typeof v.status === 'string' && ['pending','working','blocked','done','skipped'].includes(v.status);

export function readPlanRelations(value: unknown, pin: { source: string; plan: string; revision: number; cleanupRev: number }): PlanRelationsRead | null {
  if (!record(value) || !exact(value, 'version', 'source', 'plan', 'revision', 'cleanupRev', 'coverage', 'token', 'requires', 'requiredBy') ||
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
  return value as unknown as PlanRelationsRead;
}
