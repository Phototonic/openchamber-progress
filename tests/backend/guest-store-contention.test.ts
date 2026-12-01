import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import type { GuestRequest } from '@openchamber/sdk';
import { createProgressServer } from '../../service/server.ts';
import { readDetail } from '../../ui/shared/source.ts';
import { productionFixture } from '../fixtures/production.ts';
import { holdStoreCommit, progressRows } from '../fixtures/store-contention.ts';

test('guest GET /v1/plan: a real exclusive writer lock may be retried once', async t => {
  const f = productionFixture();
  const token = 'synthetic-store-contention-token';
  f.store.apply({ op: 'start', plan: 'contention', title: 'Synthetic plan', rev: 0, oid: 'start',
    items: [{ id: 'task', title: 'Synthetic task', kind: 'task' }] }, f.actor);
  f.store.bindReads(f.source.id, true);
  const server = createProgressServer(f.store, token);
  server.listen(0, '127.0.0.1');
  try {
    await once(server, 'listening');
    const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
    const before = progressRows(f.store.db);
    const plan = { id: 'contention', sourceId: f.source.id };
    for (const clear of [true, false]) {
      const attempts: { status: number; ms: number; error?: unknown }[] = [], requests: GuestRequest[] = [];
      const release = holdStoreCommit(f.store.file);
      try {
        const r = await readDetail({ serviceRequest: async q => {
          requests.push(q);
          const start = performance.now();
          const response = await fetch(`${base}${q.path}?${new URLSearchParams(q.query)}`, {
            method: q.method, headers: { authorization: `Bearer ${token}` },
          });
          const body = await response.text();
          attempts.push({ status: response.status, ms: Math.round(performance.now() - start),
            ...(response.status !== 200 ? JSON.parse(body) : {}) });
          if (clear && attempts.length === 1) release();
          return { status: response.status, body };
        } }, plan);
        t.diagnostic(JSON.stringify({ clear, attempts }));
        assert.deepEqual(attempts.map(({ status, error }) => [status, error]), [[503, 'busy'], clear ? [200, undefined] : [503, 'busy']]);
        assert.deepEqual(requests[0], requests[1]);
        assert.equal(requests[0].method, 'GET');
        assert.equal(requests[0].path, '/v1/plan');
        if (clear) {
          assert.ok(r.ok); assert.equal(r.plan.revision, 1); assert.equal(r.detail.items[0]?.id, 'task');
        } else {
          assert.ok(!r.ok); assert.deepEqual(r.cause, { kind: 'store', code: 'busy' });
        }
      } finally { release(); }
      assert.deepEqual(progressRows(f.store.db), before);
    }
  } finally {
    server.close();
    await once(server, 'close');
    f.cleanup();
  }
});
