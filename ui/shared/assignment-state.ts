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

const PREFIX = { en: 'Assigned to', ru: 'Исполнитель:', 'zh-CN': '已分配给' };

/** The host's sessions below the plan's own, where that can be told for sure. */
function descendants(plan: PlanView, detail: PlanDetail, env: Env) {
  if (!env.view.fresh || env.boundSource !== plan.sourceId || env.unverifiedSources.has(plan.sourceId) ||
      detail.revision !== plan.revision || detail.key !== plan.key || plan.lifecycle !== 'active') return null;
  const census = censusFor(plan.ownerSessionId, plan.directory, env.live);
  if (census.state !== 'ready' || census.gaps.length) return null;
  const stream = env.live.sessions.get(census.project.id);
  if (!stream?.coverage?.length) return null;
  const below = new Set(census.rows.map(row => row.id));
  return { project: census.project, live: new Map(stream.records.filter(row => below.has(row.id) && row.archivedAt === null).map(row => [row.id, row])) };
}

/** The agent of each such session, for a task assigned to it at an earlier time. What the session does now is not said. */
export function sessionAgents(plan: PlanView, detail: PlanDetail, env: Env): Map<string, Pick<AssignmentLine, 'text' | 'agent'>> {
  return new Map([...descendants(plan, detail, env)?.live.values() ?? []].flatMap(({ id, agent }) => agent ? [[id, { agent, text: `${PREFIX[env.locale]} ${agent}` }] as const] : []));
}

/** Only a verified descendant with a current task-specific assignment may supply a live label. */
export function assignmentStates(plan: PlanView, detail: PlanDetail, env: Env) {
  const lines = new Map<string, AssignmentLine>(), known = descendants(plan, detail, env);
  if (!known) return lines;
  const { project, live } = known;
  const linked = new Map(detail.links.map(link => [link.sessionId, new Set(link.itemIds)]));
  for (const item of detail.items) {
    const child = item.assigneeSessionId, binding = item.delegation;
    if (item.kind !== 'task' || !child) continue;
    const bound = binding?.validAtRevision === plan.revision && binding.childSessionId === child &&
      binding.coordinatorSessionId === plan.ownerSessionId;
    const session = live.get(child);
    if ((!bound && !linked.get(child)?.has(item.id)) || !session?.agent) continue;
    const state = liveLabel({ kind: 'live', session, project }, env.locale).label;
    lines.set(item.id, { text: `${PREFIX[env.locale]} ${session.agent} · ${state}`, agent: session.agent, running: session.activity === 'running' ? { project: project.id, session: child } : null });
  }
  return lines;
}
