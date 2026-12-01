// Text rules of the "Since you last looked" line (return-summary-view.ts) over the frozen fixtures.
// Rendering, focus and reflow are covered by return-summary-view-qa.ts in Chromium.
import test from 'node:test';
import assert from 'node:assert/strict';
import { returnSummaryLine, returnSummaryOutcome } from '../../ui/shared/return-summary-view.ts';
import { awayContent, awayViews } from './return-summary-fixture.ts';

const plain = (s: string | null) => s?.replaceAll(' ', ' ') ?? null;

test('the line counts transitions in every language and keeps numbers with their words', () => {
  assert.equal(plain(returnSummaryLine(awayContent, 'en')), '2 completions, 1 new blocker since you last looked');
  assert.equal(plain(returnSummaryLine(awayContent, 'ru')), 'Пока вас не было: выполнено — 2, блокировок — 1');
  assert.equal(plain(returnSummaryLine(awayContent, 'zh-CN')), '自上次查看以来：完成 2 次，新受阻 1 次');
  for (const language of ['en', 'ru', 'zh-CN'] as const) assert.match(returnSummaryLine(awayContent, language)!, /\d | \d/);
});

test('partial coverage qualifies every count as a lower bound', () => {
  assert.equal(awayViews.partial.state, 'summary');
  const content = awayViews.partial.content;
  assert.equal(plain(returnSummaryLine(content, 'en')), '2+ completions, 1+ new blocker since you last looked');
  assert.match(returnSummaryLine(content, 'ru')!, /2\+.*1\+/);
  assert.match(returnSummaryLine(content, 'zh-CN')!, /2\+.*1\+/);
});

test('zero parts are omitted and an empty comparison has no line, never a zero', () => {
  assert.equal(plain(returnSummaryLine({ ...awayContent, counts: { completed: 1, blocked: 0 } }, 'en')), '1 completion since you last looked');
  assert.equal(plain(returnSummaryLine({ ...awayContent, counts: { completed: 0, blocked: 3 } }, 'en')), '3 new blockers since you last looked');
  for (const language of ['en', 'ru', 'zh-CN'] as const) assert.equal(returnSummaryLine({ ...awayContent, counts: { completed: 0, blocked: 0 } }, language), null);
});

test('only a finished save has an outcome to announce', () => {
  assert.equal(returnSummaryOutcome(awayViews.complete, 'en'), null);
  assert.equal(returnSummaryOutcome(awayViews.firstOrigin, 'en'), null);
  assert.equal(returnSummaryOutcome({ ...awayViews.twoReaders, save: 'pending' }, 'en'), null);
  assert.match(returnSummaryOutcome(awayViews.twoReaders, 'en')!, /seen on this device/);
  assert.match(returnSummaryOutcome(awayViews.failedSave, 'ru')!, /просмотренное/);
});
