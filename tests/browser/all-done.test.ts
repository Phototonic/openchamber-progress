import { test } from 'node:test';
import assert from 'node:assert/strict';
import { summaryText, type PlanSummary, type PlanView } from '../../ui/shared/model.ts';
import type { FakeElement } from './fake-page.ts';
import { loadSurface, viewContext } from './guest.ts';

function fixture() {
  const { page, hooks: spec, internals } = loadSurface('status');
  const ui = spec.initialUi();
  let revision = 0;
  const status = (s: PlanSummary) => {
    const plan: PlanView = {
      key: 'source-status/P-status', id: 'P-status', sourceId: 'source-status', title: 'Completion report', ownerSessionId: 'M',
      revision: ++revision, structuralRevision: 1, lifecycle: 'active', reportedAt: '2026-01-01T00:00:00Z', directory: '/fixture/status',
      counts: s, working: [],
      document: { state: 'unbound', checklistSynchronized: false, currentFile: 'unavailable' },
    };
    const root = page.el('main');
    spec.paint(root, viewContext({
      ui, session: { id: 'M' }, directory: plan.directory,
      read: { plans: [plan], captureEnabled: true, binding: { verified: false } }, env: { now: Date.parse(plan.reportedAt) },
    }));
    return root;
  };
  return { page, progress: internals.progressBlock as (s: PlanSummary, compact?: boolean) => FakeElement, status };
}

const summary = (done: number, remaining = 0, skipped = 0): PlanSummary => ({
  done, total: done + remaining, remaining, skipped, working: 0, blocked: 0,
  percent: done + remaining ? Math.round(done / (done + remaining) * 100) : null,
});

function assertCompletion(root: FakeElement, marked: boolean) {
  const countsHooks = root.hooks('counts');
  assert.equal(countsHooks.length, 1);
  const [counts] = countsHooks;
  assert.equal(counts.dataset.allDone, marked ? 'true' : undefined);
  const marks = counts.hooks('status-mark');
  assert.equal(marks.length, marked ? 1 : 0);
  if (marked) {
    assert.equal(marks[0].dataset.status, 'done');
    assert.equal(marks[0].getAttribute('aria-hidden'), 'true');
    assert.equal(marks[0].getAttribute('role'), null);
    assert.equal(marks[0].getAttribute('aria-label'), null);
  }
}

for (const view of ['progress', 'status'] as const) {
  for (const [name, s, marked] of [
    ['every task done, none skipped', summary(3), true],
    ['no remaining work but a skipped task', summary(3, 0, 1), false],
    ['mixed plan with remaining work', { ...summary(1, 2), working: 1, blocked: 1 }, false],
    ['zero tasks', summary(0), false],
  ] as const) {
    test(`${view} all-done: ${name}`, () => {
      assertCompletion(fixture()[view](s), marked);
    });
  }

  test(`${view} refresh: reopening a task removes completion from the next paint`, () => {
    const f = fixture(), render = f[view], mount = f.page.el('div');
    mount.replaceChildren(render(summary(3)));
    assertCompletion(mount, true);
    const [previousCounts] = mount.hooks('counts');
    mount.replaceChildren(render(summary(2, 1)));
    assertCompletion(mount, false);
    assert.notEqual(mount.hooks('counts')[0], previousCounts, 'the next paint rebuilds counts');
  });
}

test('done progress line: decorative mark leaves the bar summary unchanged', () => {
  const render = fixture().progress;
  const s = summary(3);
  const marked = render(s);
  // The compact progress block renders the same summary without the caption mark.
  const unmarked = render(s, true);
  assert.equal(marked.hooks('status-mark').length, 1);
  assert.equal(unmarked.hooks('status-mark').length, 0);
  const [bar] = marked.hooks('progress-bar');
  const [plainBar] = unmarked.hooks('progress-bar');
  assert.ok(bar);
  assert.ok(plainBar);
  assert.equal(bar.getAttribute('role'), 'img');
  assert.equal(plainBar.getAttribute('role'), 'img');
  assert.equal(bar.getAttribute('aria-label'), summaryText(s));
  assert.equal(bar.getAttribute('aria-label'), plainBar.getAttribute('aria-label'));
  assert.equal(marked.hooks('status-mark')[0].getAttribute('aria-hidden'), 'true');
});
