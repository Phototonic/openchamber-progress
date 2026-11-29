import { once } from 'node:events';
import { createProgressServer } from '../../service/server.ts';
import { productionFixture } from './production.ts';

/**
 * Plan state word: actual HTTP service and disposable SQLite store; only the SDK host is synthetic.
 * Two recent plans in one main session, each 1/2: A's other task asks the reader for a review, B's
 * has not started. A finished plan is still current; another is archived.
 */
export async function stateWordIntegration(source: string, session: string) {
  const f = productionFixture();
  f.store.registerSource({ id: source, configRoot: '/fixture/state-word/config', dataRoot: '/fixture/state-word/data', verified: true }); f.store.bindReads(source, true);
  let oid = 0;
  const apply = (plan: string, request: Record<string, unknown>) => f.store.apply({
    plan, rev: f.store.get(source, plan)?.revision ?? 0, oid: `state-word-qa-${++oid}`, ...request,
  }, { ...f.actor, sourceId: source, sessionId: session });
  const done = (id: string, title: string) => ({ id, title, kind: 'task', status: 'done' });
  apply('word-a', { op: 'start', title: 'Ship the export', items: [done('a-done', 'Draft the export'), {
    id: 'a-review', title: 'Review the export', kind: 'task', status: 'blocked',
    blocker: { category: 'review', reason: 'Check the sample file.', nextAction: 'Approve or ask for changes' },
  }] });
  apply('word-b', { op: 'start', title: 'Plan the rollout', items: [done('b-done', 'List the regions'), { id: 'b-next', title: 'Write the rollout notes', kind: 'task' }] });
  apply('word-done', { op: 'start', title: 'Retire the old export', items: [done('c-done', 'Remove the old job')] });
  apply('word-done', { op: 'finish', outcome: 'finished' });
  apply('word-archived', { op: 'start', title: 'Archived export notes', items: [done('d-done', 'Write the notes')] });
  apply('word-archived', { op: 'finish', outcome: 'finished' });
  const archived = f.store.detail(source, 'word-archived');
  f.store.cleanup('archive', { storeId: archived.storeId, source, plan: 'word-archived', rev: archived.plan.revision, cleanupRev: archived.plan.cleanup?.revision ?? 0, oid: `state-word-cleanup-${++oid}` });
  const server = createProgressServer(f.store, 'synthetic-state-word-qa');
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  const url = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  return {
    async request(q: { method?: string; path: string; query?: Record<string, string> }) {
      const response = await fetch(`${url}${q.path}?${new URLSearchParams(q.query)}`, { method: q.method, headers: { authorization: 'Bearer synthetic-state-word-qa' }, signal: AbortSignal.timeout(5000) });
      return { status: response.status, body: await response.json() as Record<string, unknown> };
    },
    async close() { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); f.cleanup(); },
  };
}
