import { censusFor } from './census.ts';
import { liveLabel, type SessionSource } from './live.ts';
import type { Env } from './components.ts';
import type { PlanDetail, PlanView } from './model.ts';

export interface AssignmentLine {
  text: string;
  /** The agent alone, where only a short form fits. */
  agent: string;
  /** Set only while the named session is running: whose latest tool call may stand below the line. */
  running: SessionSource | null;
}

/** Only a verified descendant with a current task-specific assignment may supply a live label. */
export function assignmentStates(plan: PlanView, detail: PlanDetail, env: Env) {
  const lines = new Map<string, AssignmentLine>();
  if (!env.view.fresh || env.boundSource !== plan.sourceId || env.unverifiedSources.has(plan.sourceId) ||
      detail.revision !== plan.revision || detail.key !== plan.key || plan.lifecycle !== 'active') return lines;
  const census = censusFor(plan.ownerSessionId, plan.directory, env.live);
  if (census.state !== 'ready' || census.gaps.length) return lines;
  const stream = env.live.sessions.get(census.project.id);
  if (!stream?.coverage?.length) return lines;
  const descendants = new Set(census.rows.map(row => row.id));
  const live = new Map(stream.records.filter(row => descendants.has(row.id) && row.archivedAt === null).map(row => [row.id, row]));
  const linked = new Map(detail.links.map(link => [link.sessionId, new Set(link.itemIds)]));
  const prefix = { en: 'Assigned to', ru: 'Исполнитель:', 'zh-CN': '已分配给' }[env.locale];
  for (const item of detail.items) {
    const child = item.assigneeSessionId, binding = item.delegation;
    if (item.kind !== 'task' || !child) continue;
    const bound = binding?.validAtRevision === plan.revision && binding.childSessionId === child &&
      binding.coordinatorSessionId === plan.ownerSessionId;
    const session = live.get(child);
    if ((!bound && !linked.get(child)?.has(item.id)) || !session?.agent) continue;
    const state = liveLabel({ kind: 'live', session, project: census.project }, env.locale).label;
    lines.set(item.id, { text: `${prefix} ${session.agent} · ${state}`, agent: session.agent, running: session.activity === 'running' ? { project: census.project.id, session: child } : null });
  }
  return lines;
}
