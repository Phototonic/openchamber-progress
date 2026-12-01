// Pure dependency facts for one complete committed snapshot. No hierarchy or history edges.
import type { PlanGraphItem } from './progress.ts';
import type { PlanRelationsRead, RelationEndpoint } from './plan-relations.ts';

export type DependencyItem =
  Readonly<Pick<PlanGraphItem, 'id' | 'kind' | 'status'>> & {
    readonly dependencies?: readonly string[];
  };
export type ReadinessGroup = 'ready' | 'waiting' | 'skipped' | 'blocked';
export type InvalidReason = 'duplicate-id' | 'self-dependency' | 'cycle';
export type DependencyPrerequisite =
  | { readonly kind: 'task'; readonly id: string; readonly status: PlanGraphItem['status']; readonly plan?: string }
  | { readonly kind: 'not-task'; readonly id: string }
  | { readonly kind: 'unresolved'; readonly id: string; readonly plan?: string };
export const prerequisiteKey = (fact: DependencyPrerequisite): string =>
  fact.kind !== 'not-task' && fact.plan ? `${fact.plan}/${fact.id}` : fact.id;
export interface DerivedTask {
  readonly status: PlanGraphItem['status'];
  readonly group: ReadinessGroup | null;
  readonly prerequisites: readonly DependencyPrerequisite[];
  readonly incomplete: boolean;
  readonly depth: number | null;
  readonly unlocksNext: ReadonlySet<string>;
  readonly externalUnlocks?: readonly RelationEndpoint[];
}
export type DependencyDerivation =
  | { readonly state: 'invalid'; readonly reason: InvalidReason }
  | {
      readonly state: 'valid';
      readonly tasks: ReadonlyMap<string, DerivedTask>;
      readonly upstream: (taskId: string) => ReadonlySet<string> | null;
      readonly downstream: (taskId: string) => ReadonlySet<string> | null;
    };

// Validation observes all resolvable recorded edges, including groups. Postorder also supplies
// dependency-first ordering for task depth, without recursion or a second topological walk.
function inspect(items: readonly DependencyItem[]) {
  const byId = new Map<string, DependencyItem>();
  for (const item of items) {
    if (byId.has(item.id)) return { state: 'invalid', reason: 'duplicate-id' } as const;
    byId.set(item.id, item);
  }
  for (const item of items) {
    if (item.dependencies?.includes(item.id)) return { state: 'invalid', reason: 'self-dependency' } as const;
  }
  const colors = new Map<string, 1 | 2>();
  const order: string[] = [];
  for (const start of items) {
    if (colors.has(start.id)) continue;
    const stack: [DependencyItem, number][] = [[start, 0]];
    colors.set(start.id, 1);
    while (stack.length) {
      const top = stack[stack.length - 1];
      const deps = top[0].dependencies ?? [];
      if (top[1] === deps.length) {
        colors.set(top[0].id, 2);
        order.push(top[0].id);
        stack.pop();
        continue;
      }
      const next = byId.get(deps[top[1]++]);
      if (!next) continue;
      const color = colors.get(next.id);
      if (color === 1) return { state: 'invalid', reason: 'cycle' } as const;
      if (color === undefined) { colors.set(next.id, 1); stack.push([next, 0]); }
    }
  }
  return { state: 'valid', byId, order } as const;
}

export function invalidDependencyReason(items: readonly DependencyItem[]): InvalidReason | null {
  const result = inspect(items);
  return result.state === 'invalid' ? result.reason : null;
}

type Task = {
  -readonly [K in keyof DerivedTask]: K extends 'unlocksNext' ? Set<string> : DerivedTask[K];
};

/** The distinct direct prerequisite that alone would make a pending task ready. */
export function singleUnmet(status: PlanGraphItem['status'], facts: readonly DependencyPrerequisite[]): DependencyPrerequisite | undefined {
  if (status !== 'pending') return;
  let only: Extract<DependencyPrerequisite, { kind: 'task' }> | undefined;
  for (const fact of facts) {
    if (fact.kind !== 'task') return;
    if (fact.status === 'done') continue;
    if (only && prerequisiteKey(only) !== prerequisiteKey(fact)) return;
    only = fact;
  }
  return only;
}

export function externalPrerequisite(r: PlanRelationsRead['requires'][number]): DependencyPrerequisite {
  const key = { id: r.target.item, plan: r.target.plan };
  return r.observed ? { ...key, kind: 'task', status: r.observed.status } : { ...key, kind: 'unresolved' };
}

/** undefined is an unnegotiated local-only read; null is unavailable negotiated evidence. */
export function deriveDependencies(items: readonly DependencyItem[], relations?: PlanRelationsRead | null): DependencyDerivation {
  const graph = inspect(items);
  if (graph.state === 'invalid') return graph;
  const tasks = new Map<string, Task>();
  const prerequisites = new Map<string, Set<string>>();
  const dependents = new Map<string, Set<string>>();
  const external = new Map<string, DependencyPrerequisite[]>();
  const reverse = new Map<string, RelationEndpoint[]>();
  const partial = relations === null || relations?.coverage === 'partial';
  for (const row of relations?.requires ?? []) {
    const list = external.get(row.item) ?? [];
    list.push(externalPrerequisite(row)); external.set(row.item, list);
  }
  if (!partial) for (const row of relations?.requiredBy ?? []) if (row.unlocks) {
    const list = reverse.get(row.item) ?? [];
    list.push({ ...row.dependent }); reverse.set(row.item, list);
  }
  for (const item of items) {
    if (item.kind !== 'task') continue;
    prerequisites.set(item.id, new Set());
    dependents.set(item.id, new Set());
  }
  for (const item of items) {
    if (item.kind !== 'task') continue;
    const edges = prerequisites.get(item.id)!;
    const facts = (item.dependencies ?? []).map((id): DependencyPrerequisite => {
      const target = graph.byId.get(id);
      if (!target) return { kind: 'unresolved', id };
      if (target.kind !== 'task') return { kind: 'not-task', id };
      edges.add(id);
      dependents.get(id)!.add(item.id);
      return { kind: 'task', id, status: target.status };
    });
    facts.push(...external.get(item.id) ?? []);
    const incomplete = partial || facts.some((p) => p.kind !== 'task');
    const group = item.status === 'blocked' ? 'blocked'
      : item.status !== 'pending' ? null
      : facts.some((p) => p.kind === 'task' && p.status === 'skipped') ? 'skipped'
      : !incomplete && facts.every((p) => p.kind === 'task' && p.status === 'done') ? 'ready' : 'waiting';
    tasks.set(item.id, { status: item.status, group, prerequisites: facts, incomplete, depth: incomplete ? null : 0, unlocksNext: new Set(),
      ...(reverse.has(item.id) ? { externalUnlocks: reverse.get(item.id) } : {}) });
  }
  for (const [id, task] of tasks) {
    if (task.incomplete) continue;
    const only = singleUnmet(task.status, task.prerequisites);
    if (only?.kind === 'task' && only.plan === undefined) tasks.get(only.id)!.unlocksNext.add(id);
  }
  for (const id of graph.order) {
    const task = tasks.get(id);
    if (!task || task.incomplete) continue;
    for (const dep of prerequisites.get(id)!) {
      const depth = tasks.get(dep)!.depth;
      if (depth === null) { task.depth = null; break; }
      task.depth = Math.max(task.depth!, depth + 1);
    }
  }
  // Closures own their visited/output set on every call. Capture only owned adjacency/scalars,
  // never the caller's arrays. Construction stores O(V + E), not an all-pairs closure table.
  function closure(id: string, edges: ReadonlyMap<string, ReadonlySet<string>>): ReadonlySet<string> | null {
    if (!edges.has(id)) return null;
    const seen = new Set<string>([id]);
    const stack = [id];
    while (stack.length) {
      for (const next of edges.get(stack.pop()!)!) {
        if (seen.has(next)) continue;
        seen.add(next);
        stack.push(next);
      }
    }
    seen.delete(id);
    return seen;
  }
  return { state: 'valid', tasks, upstream: (id) => closure(id, prerequisites), downstream: (id) => closure(id, dependents) };
}
