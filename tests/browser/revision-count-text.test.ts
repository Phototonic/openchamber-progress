import assert from 'node:assert/strict';
import test from 'node:test';
import type { HistoryEntry } from '../../ui/shared/model.ts';
import { revisionCounts, revisionCountText } from '../../ui/shared/scope-chart.ts';

const at = '2026-04-22T00:00:00.000Z';
const entry = (revision: number, counts?: { total: number; done: number }): HistoryEntry =>
  ({ revision, structuralRevision: 1, lifecycle: 'active', reportedAt: at, ...(counts ? { counts: { ...counts, working: 0, blocked: 0 } as unknown as HistoryEntry['counts'] } : {}) });

test('the oldest shown row and the row after a missing revision show both totals in full', () => {
  const rows = [entry(3, { total: 8, done: 6 }), entry(4, { total: 14, done: 8 }), entry(7, { total: 14, done: 9 })];
  assert.deepEqual(revisionCountText(rows, 0, 'en'), { mode: 'full', full: 'Counted tasks \u00b7 8 / Completed tasks \u00b7 6', visible: 'Counted tasks \u00b7 8 / Completed tasks \u00b7 6' });
  assert.equal(revisionCountText(rows, 1, 'en').mode, 'changed');
  const afterGap = revisionCountText(rows, 2, 'en');
  assert.equal(afterGap.mode, 'full');
  assert.equal(afterGap.visible, 'Counted tasks \u00b7 14 / Completed tasks \u00b7 9');
});

test('a later row shows only what changed, nothing when neither count did, and every row keeps both totals', () => {
  const rows = [entry(1, { total: 6, done: 6 }), entry(2, { total: 8, done: 6 }), entry(3, { total: 8, done: 7 }), entry(4, { total: 8, done: 7 }), entry(5, { total: 7, done: 5 })];
  const text = (locale: 'en' | 'ru' | 'zh-CN') => rows.map((_, i) => revisionCountText(rows, i, locale));
  assert.deepEqual(text('en').map(r => r.visible), [
    'Counted tasks \u00b7 6 / Completed tasks \u00b7 6', '+2 counted', '+1 completed', '', '\u22121 counted \u00b7 \u22122 completed',
  ]);
  assert.deepEqual(text('en').map(r => r.mode), ['full', 'changed', 'changed', 'unchanged', 'changed']);
  assert.deepEqual(text('ru').map(r => r.visible).slice(1), ['учтено +2', 'выполнено +1', '', 'учтено \u22121 \u00b7 выполнено \u22122']);
  assert.deepEqual(text('zh-CN').map(r => r.visible).slice(1), ['计入 +2', '完成 +1', '', '计入 \u22121 \u00b7 完成 \u22122']);
  for (const locale of ['en', 'ru', 'zh-CN'] as const) rows.forEach((row, i) => assert.equal(revisionCountText(rows, i, locale).full, revisionCounts(row, locale)));
  assert.equal(revisionCountText(rows, 3, 'en').full, 'Counted tasks \u00b7 8 / Completed tasks \u00b7 7');
});

test('a row without counts shows none, and a row after one without counts has nothing to compare with', () => {
  const rows = [entry(1), entry(2, { total: 3, done: 1 }), entry(3, { total: 3, done: 2 })];
  assert.deepEqual(revisionCountText(rows, 0, 'en'), { mode: 'none', full: '', visible: '' });
  assert.equal(revisionCountText(rows, 1, 'en').mode, 'full');
  assert.equal(revisionCountText(rows, 2, 'en').visible, '+1 completed');
});
