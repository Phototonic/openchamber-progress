import { identifier, ProgressError, type PlanGraphItem } from './progress.ts';

export const GRAPH_LIMITS = { inputBytes: 8 * 1024 * 1024, queryBytes: 16 * 1024, items: 1000, dependencies: 16 } as const;
export const graphInteger = (v: unknown, min = 0): v is number => Number.isSafeInteger(v) && Number(v) >= min;
export const graphRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
export function graphCheck(v: unknown): asserts v { if (!v) throw new ProgressError('corrupt'); }

/** Validate recorded facts only. Snapshot annotations are deliberately not inspected. */
export function graphItems(value: unknown, wire = false): PlanGraphItem[] {
  graphCheck(Array.isArray(value) && value.length <= GRAPH_LIMITS.items);
  const items = value.map((v): PlanGraphItem => {
    graphCheck(graphRecord(v));
    if (wire) graphCheck(Object.keys(v).length === 5 && Object.keys(v).every(k => ['id','kind','status','parentId','dependencies'].includes(k)));
    graphCheck(identifier(v.id) && (v.kind === 'task' || v.kind === 'group') && typeof v.status === 'string' && ['pending','working','blocked','done','skipped'].includes(v.status));
    const parentId = !wire && v.parentId === undefined ? null : v.parentId;
    const dependencies = !wire && v.dependencies === undefined ? [] : v.dependencies;
    graphCheck(parentId === null || identifier(parentId));
    graphCheck(Array.isArray(dependencies) && dependencies.length <= GRAPH_LIMITS.dependencies && dependencies.every(identifier));
    return { id: v.id, kind: v.kind, status: v.status as PlanGraphItem['status'], parentId, dependencies: [...dependencies] };
  });
  graphCheck(validItemGraph(items));
  return items;
}

type GraphNode = Pick<PlanGraphItem, 'id' | 'kind'> & { parentId?: string | null; dependencies?: readonly string[] };

/** Hierarchy and dependency edges form two independent acyclic graphs. */
export function validItemGraph(items: readonly GraphNode[]): boolean {
  const byId = new Map(items.map(item => [item.id, item]));
  if (byId.size !== items.length) return false;
  let hasParents = false, hasDependencies = false;
  for (const item of items) {
    if (item.parentId != null) {
      if (byId.get(item.parentId)?.kind !== 'group') return false;
      hasParents = true;
    }
    if (item.dependencies?.length) {
      if (item.dependencies.some(id => byId.get(id)?.kind !== 'task')) return false;
      hasDependencies = true;
    }
  }
  // A depth-first walk finishes each node once, including shared tails.
  // Explicit exit frames keep maximum-depth plans off the JS call stack.
  return (!hasParents || acyclic(item => item.parentId == null ? [] : [item.parentId]))
    && (!hasDependencies || acyclic(item => item.dependencies ?? []));

  function acyclic(edges: (item: GraphNode) => readonly string[]): boolean {
    const done = new Set<string>();
    const visiting = new Set<string>();
    for (const item of items) {
      if (done.has(item.id)) continue;
      const stack = [{ id: item.id, exit: false }];
      while (stack.length) {
        const { id, exit } = stack.pop()!;
        if (exit) {
          visiting.delete(id);
          done.add(id);
        } else if (!done.has(id)) {
          if (visiting.has(id)) return false;
          visiting.add(id);
          stack.push({ id, exit: true });
          for (const target of edges(byId.get(id)!)) stack.push({ id: target, exit: false });
        }
      }
    }
    return true;
  }
}
