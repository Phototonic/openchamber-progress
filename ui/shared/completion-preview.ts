import type { DerivedTask } from '../../shared/dependency-derivation.ts';

export function completionOutcomes(tasks: ReadonlyMap<string, DerivedTask>, selected: ReadonlySet<string>) {
  const assumed = new Set([...selected].filter(id => {
    const status = tasks.get(id)?.status;
    return status === 'working' || status === 'pending' || status === 'blocked';
  }));
  const ready: string[] = [], already: string[] = [];
  const waiting = new Map<string, { blocked: boolean; incomplete: boolean; prerequisites: DerivedTask['prerequisites'] }>();
  for (const [id, task] of tasks) {
    if (assumed.has(id)) continue;
    if (task.group === 'ready') { already.push(id); continue; }
    if (task.status !== 'pending' && task.status !== 'blocked') continue;
    if (!task.prerequisites.some(p => p.kind === 'task' && !p.plan && assumed.has(p.id))) continue;
    const prerequisites = task.prerequisites.filter(p => p.kind !== 'task' || (p.status !== 'done' && (!!p.plan || !assumed.has(p.id))));
    if (task.status === 'pending' && !task.incomplete && !prerequisites.length) ready.push(id);
    else waiting.set(id, { blocked: task.status === 'blocked', incomplete: task.incomplete, prerequisites });
  }
  return { ready, already, waiting };
}

export function newlyReady(tasks: ReadonlyMap<string, DerivedTask>, selected: ReadonlySet<string>) {
  return completionOutcomes(tasks, selected).ready;
}
