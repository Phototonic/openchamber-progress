// Exercise the real List reveal callbacks with a filtered reading and replaced paints.
// The compact shell exposes only All/Unfinished; other task-filter states are seeded here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { FakeElement } from './fake-page.ts';
import { surfacePage } from './guest.ts';
import { loadUi } from './ui-modules.ts';

test('inbox focus is restored after a filtered List reveal finishes its deferred repaint', () => {
  const page = surfacePage(), { document } = page;
  const { exports: inbox, internals } = loadUi('ui/shared/inbox-view.ts', { page });
  const plan = { key: 'source-example/plan-example', id: 'plan-example', sourceId: 'source-example', revision: 1 };
  const row = { planKey: plan.key, plan: plan.id, rowKey: 'row-example', task: { id: 'task-example' } };
  const pending: { patch: Record<string, unknown>; then?: (root: any) => void }[] = [];
  let filtered = true;
  const targets: FakeElement[] = [];
  let current: ReturnType<typeof paint>;
  const reading = { set: (patch: Record<string, unknown>, then?: (root: any) => void) => pending.push({ patch, then }) };
  function paint() {
    const { root } = page, article = page.el('article', 'ap-plan'), target = page.el('li'), notice = page.el('p');
    Object.assign(article.dataset, { testid: `plan-${plan.id}`, source: plan.sourceId, revision: '1', locale: 'en' });
    target.dataset.testid = `item-${row.task.id}`; target.tabIndex = -1; target.hidden = filtered;
    notice.dataset.testid = 'focus-notice';
    article.append(notice, target);
    const inboxRow = page.el('div'), opener = page.el('button', 'ap-inbox-open');
    inboxRow.dataset.testid = 'needs-you-row'; inboxRow.dataset.row = row.rowKey; inboxRow.append(opener);
    root.replaceChildren(inboxRow, article);
    targets.push(target);
    internals.READINGS.set(article, reading);
    return { root, opener, target, notice };
  }
  current = paint();
  inbox.revealInboxTask(reading, plan, row);
  let paints = 0;
  while (pending.length) {
    assert.ok(++paints <= 2, 'one initial reveal and at most one filter-clearing repaint');
    const { patch, then } = pending.shift()!;
    if (patch.status === 'all') filtered = false;
    current = paint();
    then?.(current.root);
  }
  assert.equal(filtered, false, 'the deferred canonical reveal cleared the hiding filters');
  assert.equal(targets.flatMap(n => n.scrolledIntoView).length, 1, 'the canonical task was revealed');
  assert.equal(current.notice.textContent, 'Showing all tasks so this task is visible.');
  assert.equal(document.activeElement, current.opener, 'the final reveal must not leave focus on the task row');
});
