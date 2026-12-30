// The rows of the Needs you list for waits that OpenChamber shows (observed-waits.ts, docs/ui/needs-you.md). Titles, names
// and phases are literal text. No Hide, no waiting time: the host gives none.
import { inWorkflow, openSessionName } from './census-view.ts';
import { el, testid, type Env } from './components.ts';
import { recovers } from './focus-handoff.ts';
import { resolveLanguage, type InterfaceLanguage } from './i18n.ts';
import type { ObservedList } from './inbox-view.ts';
import { replyCopy } from './needs-you-reply.ts';
import type { ObservedWaits, WaitingAgent } from './observed-waits.ts';
import type { Handoff } from './view-context.ts';
import type { WorkflowRun } from './host-reads.ts';
import { phaseText, runName, runOpener, runStateText, type WorkflowRunsOptions } from './workflow-runs-view.ts';
import type { WorkflowRunsPanel } from './workflow-runs.ts';

const COPY = {
  en: {
    heading: { panel: 'This session, as shown by OpenChamber', page: 'This plan’s session, as shown by OpenChamber' },
    agent: 'Sub-agent', run: 'Workflow', asks: { permission: 'Permission', question: 'Question', unknown: 'Waiting' },
    task: (title: string, more: number) => `Task: ${title}${more ? `, ${more} more` : ''}`,
  },
  ru: {
    heading: { panel: 'Эта сессия, по данным OpenChamber', page: 'Сессия этого плана, по данным OpenChamber' },
    agent: 'Субагент', run: 'Рабочий процесс', asks: { permission: 'Разрешение', question: 'Вопрос', unknown: 'Ожидает' },
    task: (title: string, more: number) => `Задача: ${title}${more ? `, ещё ${more}` : ''}`,
  },
  'zh-CN': {
    heading: { panel: '此会话（以 OpenChamber 显示为准）', page: '此计划的会话（以 OpenChamber 显示为准）' },
    agent: '子智能体', run: '工作流', asks: { permission: '授权', question: '提问', unknown: '等待中' },
    task: (title: string, more: number) => `任务：${title}${more ? `，另有 ${more} 个` : ''}`,
  },
} satisfies Record<InterfaceLanguage, unknown>;

function row(key: string, title: string, facts: { kind: string; ask: string; more: (string | null)[] }) {
  const li = testid(el('li', 'ap-inbox-row ap-inbox-seen'), 'needs-you-observed-row');
  li.dataset.info = `observed:${key}`;
  const meta = el('span', 'ap-inbox-seen-meta');
  const items = [el('span', '', facts.kind), el('span', 'ap-inbox-seen-ask', facts.ask), ...facts.more.flatMap(text => text ? [el('bdi', '', text)] : [])];
  // The separator trails its item, so a wrapped line never starts with one.
  items.forEach((node, i) => {
    const item = el('span', 'ap-sub-meta-item');
    item.append(node);
    if (i < items.length - 1) item.append(el('span', 'ap-sub-sep', ' ·'));
    meta.append(item, ' ');
  });
  li.append(el('bdi', 'ap-inbox-task', title), meta);
  return li;
}

function agentRow(agent: WaitingAgent, env: Env, landing: Handoff) {
  const c = COPY[resolveLanguage('auto', env.locale)], [task, ...others] = agent.tasks;
  const li = row(`agent:${agent.sessionId}`, agent.title, {
    kind: c.agent, ask: c.asks[agent.asks ?? 'unknown'],
    more: [task ? c.task(task, others.length) : null, agent.run && inWorkflow(runName(agent.run, env.locale), env.locale)],
  });
  if (env.openSession && agent.openable) {
    const open = testid(el('button', 'ap-sub-open', replyCopy(env.locale).open), `needs-you-open-agent-${agent.sessionId}`);
    open.type = 'button';
    open.setAttribute('aria-label', openSessionName(agent, env.locale));
    open.addEventListener('click', () => env.openSession!(agent.sessionId));
    li.append(recovers(open, landing));
  }
  return li;
}

function runRow(run: WorkflowRun, panel: WorkflowRunsPanel, env: Env, o: Pick<WorkflowRunsOptions, 'announce' | 'offerSession'>, landing: Handoff) {
  const c = COPY[resolveLanguage('auto', env.locale)];
  const li = row(`run:${run.id}`, runName(run, env.locale), { kind: c.run, ask: runStateText(run.state, env.locale), more: [phaseText(run, env.locale)] });
  const { open, refused } = runOpener(run, panel, env, o, 'needs-you-run');
  li.append(recovers(open, landing));
  if (refused) li.append(refused);
  return li;
}

export function observedList(waits: ObservedWaits, surface: 'panel' | 'page', env: Env, workflows: WorkflowRunsPanel | null, o: Pick<WorkflowRunsOptions, 'announce' | 'offerSession'>): ObservedList {
  return {
    count: waits.count, partial: waits.partial, heading: COPY[resolveLanguage('auto', env.locale)].heading[surface],
    rows: landing => [...waits.agents.map(agent => agentRow(agent, env, landing)), ...workflows ? waits.runs.map(run => runRow(run, workflows, env, o, landing)) : []],
  };
}
