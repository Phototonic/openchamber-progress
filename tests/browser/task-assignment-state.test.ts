import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parsePlanPage } from '../../ui/shared/adapter.ts';
import { assignmentStates } from '../../ui/shared/assignment-state.ts';
import type { Env } from '../../ui/shared/components.ts';
import type { LiveSession } from '../../ui/shared/live.ts';
import { P1, P1_ITEMS, planPage, S } from './fixtures.ts';

test('assignment state needs a task-specific assignment and unambiguous current descendant', () => {
  const page = parsePlanPage(JSON.stringify(planPage(P1, P1_ITEMS, [])));
  const { plan } = page;
  const detail = { key: plan.key, revision: plan.revision, items: page.items.data, links: page.links, contributions: [] };
  const project = { id: 'project', directory: plan.directory, name: 'Example' };
  const root: LiveSession = { id: S.M, parentId: null, title: 'Root', projectId: project.id, directory: project.directory,
    archivedAt: null, worktree: null, activity: 'idle', outcome: null };
  const child: LiveSession = { ...root, id: S.C1, parentId: S.M, agent: 'reviewer', activity: 'running' };
  const stream = { state: 'ready' as const, records: [root, child], coverage: [{ directory: project.directory, state: 'ready' as const }] };
  const env: Env = { locale: 'en', now: 0, mono: 0, boundSource: plan.sourceId, unverifiedSources: new Set(), view: { fresh: true, captureEnabled: true },
    live: { projectsState: 'ready', projects: [project], worktrees: new Map(), sessions: new Map([[project.id, stream]]), capped: [] } };
  assert.equal(assignmentStates(plan, detail, env).get('I3')?.text, 'Assigned to reviewer · Running');
  assert.deepEqual(assignmentStates(plan, detail, env).get('I3')?.running, { project: project.id, session: S.C1 });
  env.live.sessions.set(project.id, { ...stream, records: [root, { ...child, activity: 'waiting-question' }] });
  assert.equal(assignmentStates(plan, detail, env).get('I3')?.running, null, 'a waiting session has no latest tool call');
  env.live.sessions.set(project.id, stream);
  assert.equal(assignmentStates(plan, { ...detail, links: [] }, env).size, 0);
  assert.equal(assignmentStates(plan, detail, { ...env, boundSource: 'other' }).size, 0);
  assert.equal(assignmentStates(plan, detail, { ...env, view: { ...env.view, fresh: false } }).size, 0);
  env.live.sessions.set(project.id, { ...stream, coverage: [{ directory: project.directory, state: 'loading' }] });
  assert.equal(assignmentStates(plan, detail, env).size, 0);
  const reload = { ...stream, state: 'loading' as const, reload: { complete: true } };
  env.live.sessions.set(project.id, { ...reload, coverage: [{ directory: project.directory, state: 'loading' }] });
  assert.equal(assignmentStates(plan, detail, env).get('I3')?.text, 'Assigned to reviewer · Running');
  env.live.sessions.set(project.id, { ...reload, coverage: [{ directory: project.directory, state: 'error' }] });
  assert.equal(assignmentStates(plan, detail, env).size, 0);
  env.live.sessions.set(project.id, { ...reload, coverage: [] });
  assert.equal(assignmentStates(plan, detail, env).size, 0);
  env.live.sessions.set(project.id, { ...stream, records: [root, child, child] });
  assert.equal(assignmentStates(plan, detail, env).size, 0);
});
