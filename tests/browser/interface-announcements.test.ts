import { test } from 'node:test';
import assert from 'node:assert/strict';
import { failureCopy } from '../../ui/shared/components.ts';
import * as searchModel from '../../ui/shared/search.ts';
import { readChangeDigest, readSearchWindow } from '../../ui/shared/source.ts';
import { loadUi } from './ui-modules.ts';
import { searchBackend, until, workspace } from './plan-task-search-fixture.ts';

function harness(file: string) {
  const { page, internals } = loadUi(`ui/shared/${file}.ts`);
  return { exports: internals, page, get nodes() { return page.body.children; } };
}

test('Next retained page and unchanged freshness poll never repeat the spoken outcome', async () => {
  const backend = await searchBackend(false);
  const controller = new searchModel.SearchController({ service: () => ({ serviceRequest: backend.relay }), changed() {}, visible: () => true });
  try {
    for (let i = 0; i < 60; i++) backend.f.seedPlan(`paging-${i}`, 'Paging plan', [{ id: 'T', title: 'Task', kind: 'task', status: 'pending' }]);
    controller.submit('paging', { q: 'Paging', source: 'all', lifecycle: 'all', status: 'all', project: 'all', worktree: 'all', session: 'all', archived: false, labels: {} },
      { storeId: backend.f.storeId, binding: { sourceId: backend.f.alpha.id, verified: true } }, workspace());
    await until(() => !controller.view()!.busy, 'first search page');
    controller.more();
    await until(() => !controller.view()!.busy, 'second retained search page');
    for (const language of ['en', 'ru', 'zh-CN']) {
      controller.showPage(-1);
      await controller.revalidate({ serviceRequest: backend.relay });
      const h = harness('search-view');
      const before = controller.view()!;
      assert.equal(before.hasNext, true);
      h.exports.statusLine(before, language);
      while (h.page.pendingFrames) h.page.flushFrames();
      const spoken = h.nodes[0]!.textContent;
      controller.showPage(1);
      assert.equal(controller.view()!.page.checked, false);
      assert.ok(h.exports.qualificationText(controller.view()!, language), 'visible freshness qualification remains available');
      h.exports.statusLine(controller.view()!, language);
      assert.equal((await controller.revalidate({ serviceRequest: backend.relay })).state, 'fresh');
      const after = controller.view()!;
      assert.equal(after.page.checked, true);
      assert.equal(after.status.id, before.status.id);
      assert.equal(h.exports.qualificationText(after, language), '');
      h.exports.statusLine(after, language);
      assert.equal(h.page.pendingFrames, 0, `${language}: paging and polling must schedule zero repeat announcements`);
      assert.equal(h.nodes[0]!.textContent, spoken);
    }
  } finally { controller.dispose(); await backend.stop(); }
});

for (const [file, name] of [['search-view', 'announceSearch'], ['change-digest-view', 'announceDigest']]) {
  test(`${name}: held frames use latest language for the same outcome, without repeat writes`, () => {
    const h = harness(file), announce = h.exports[name];
    announce(1, 'English outcome');
    announce(1, 'Русский результат');
    h.page.flushFrames();
    assert.notEqual(h.nodes[0]!.textContent, 'English outcome', 'retired callback cannot write stale language');
    while (h.page.pendingFrames) h.page.flushFrames();
    const node = h.nodes[0]!;
    assert.equal(node.textContent, 'Русский результат');
    announce(1, 'English outcome');
    while (h.page.pendingFrames) h.page.flushFrames();
    assert.equal(node.textContent, 'English outcome');
    announce(1, 'English outcome');
    assert.equal(h.page.pendingFrames, 0);
    assert.equal(node.textContent, 'English outcome');
    announce(2, 'Old outcome'); announce(3, 'Последний результат');
    while (h.page.pendingFrames) h.page.flushFrames();
    assert.equal(node.textContent, 'Последний результат');
    assert.equal(h.nodes.length, 1);
  });
}

test('search and digest read warnings preserve distinct safe failure categories in both languages', async () => {
  const search = harness('search-view'), digest = harness('change-digest-view');
  for (const code of ['corrupt', 'schema']) {
    let reads = 0;
    const host = { serviceRequest: async () => { reads++; return { status: 503, body: JSON.stringify({ error: code, message: 'RAW_ERROR_MUST_NOT_APPEAR' }) }; } };
    const s = await readSearchWindow(host, { q: 'query', source: null, session: null, lifecycle: null, status: null, archived: 'exclude', limit: 50, cursor: null }, { storeId: 'store-example', binding: { sourceId: 'source-alpha', verified: true }, fingerprint: null });
    const d = await readChangeDigest(host, { storeId: 'store-example', source: 'source-alpha', plan: 'P-example', to: 2, after: 1, cleanupRev: 0 });
    assert.equal(s.ok, false); assert.equal(d.ok, false);
    if (s.ok || d.ok) throw new Error('Expected classified service failures');
    assert.equal(s.failure.kind, code === 'corrupt' ? 'damaged' : 'incompatible');
    for (const language of ['en', 'ru'] as const) {
      const text = digest.exports.unavailableText({ unavailable: { reason: 'read', failure: d.failure } }, language).text;
      assert.ok(text.includes(failureCopy(s.failure.kind, language).title));
      assert.ok(!text.includes('RAW_ERROR_MUST_NOT_APPEAR'));
    }
    assert.equal(reads, 2, 'translation performs no reads');
  }
  for (const language of ['en', 'ru'] as const) for (const kind of ['damaged', 'incompatible', 'busy', 'not-approved'] as const) {
    const failure = { kind, code: 'SERVICE', message: 'RAW_ERROR_MUST_NOT_APPEAR' };
    const warning = digest.exports.unavailableText({ unavailable: { reason: 'read', failure } }, language).text;
    assert.ok(warning.includes(failureCopy(kind, language).title));
    assert.ok(!warning.includes(failure.message));
    const block = search.exports.resultsBlock({ criteria: {}, phase: 'ready', stop: 'failed', failure, page: { hits: [], groups: [], number: 1, checked: true }, counts: { matchedPlans: 0, matchingTasks: 0 }, coverage: {}, status: {} }, { locale: language }, {});
    const text = block.textContent;
    assert.ok(text.includes(failureCopy(kind, language).title));
    assert.ok(!text.includes(failure.message));
  }
});
