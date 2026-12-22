import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EMPTY_LIVE } from '../../ui/shared/live.ts';
import type { FakeElement } from './fake-page.ts';
import { loadUi } from './ui-modules.ts';

function fixture() {
  const { page, internals } = loadUi('ui/shared/incomplete-counts-view.ts');
  const view = new internals.IncompleteCounts(() => {});
  return { page, body: page.body, announce: view.announceOutcome.bind(view), flush: () => page.flushFrames(),
    writes: (node: FakeElement) => page.document.textWrites.filter(w => w.node === node).map(w => w.text) };
}

const englishError = 'Couldn’t dismiss this note; try again.';
const russianError = 'Не удалось скрыть заметку; попробуйте снова.';

test('same dismissal token translates the existing live region without repeating identical paints', () => {
  const f = fixture();
  const runs = { lossDismissal: 'error', lossDismissalFailure: {}, dismissLoss() { assert.fail('translation must not dismiss'); } };
  f.announce(runs, true, 'en'); f.flush();
  const node = f.body.children[0]!;
  assert.equal(node.textContent, englishError);
  assert.equal(node.getAttribute('aria-live'), 'polite');
  f.announce(runs, true, 'ru'); f.flush();
  assert.equal(node.textContent, russianError);
  assert.equal(f.body.children.length, 1, 'one persistent region');
  const writes = f.writes(node).length;
  f.announce(runs, true, 'ru');
  assert.equal(f.page.pendingFrames, 0);
  assert.equal(f.writes(node).length, writes, 'identical paint does not announce again');
});

test('separate failed attempts repeat even when their rendered text is identical', () => {
  const f = fixture();
  const runs = { lossDismissal: 'error', lossDismissalFailure: {} };
  f.announce(runs, true, 'ru'); f.flush();
  const node = f.body.children[0]!;
  const writes = f.writes(node).length;
  runs.lossDismissalFailure = {};
  f.announce(runs, true, 'ru');
  assert.equal(node.textContent, '');
  f.flush();
  assert.deepEqual(f.writes(node).slice(writes), ['', russianError]);
});

test('reverse RAF delivery cannot restore the previous language for the same outcome token', () => {
  const f = fixture();
  const runs = { lossDismissal: 'error', lossDismissalFailure: {} };
  f.announce(runs, true, 'en');
  f.announce(runs, true, 'ru');
  assert.equal(f.page.pendingFrames, 2, 'both language paints schedule their message');
  f.page.flushFrames(true);
  assert.equal(f.body.children[0]!.textContent, russianError);
});

test('an idle outcome retires an already queued failure announcement', () => {
  const f = fixture();
  f.announce({ lossDismissal: 'error', lossDismissalFailure: {} }, true, 'en');
  f.announce({ lossDismissal: 'idle' }, true, 'ru');
  f.flush();
  assert.equal(f.body.children[0]!.textContent, '');
});

test('renewed attention retires queued success and a later quiet outcome uses the current language', () => {
  const f = fixture();
  const runs = { lossDismissal: 'success' };
  f.announce(runs, false, 'en');
  f.announce(runs, true, 'en');
  f.flush();
  const node = f.body.children[0]!;
  assert.equal(node.textContent, '');
  f.announce(runs, false, 'ru'); f.flush();
  assert.equal(node.textContent, 'Заметка скрыта.');
  const writes = f.writes(node).length;
  f.announce(runs, false, 'ru');
  assert.equal(f.page.pendingFrames, 0);
  assert.equal(f.writes(node).length, writes);
});

test('bounded newest-first History warns about older updates in every language while IDs stay raw', () => {
  const { internals: c } = loadUi('ui/shared/history-view.ts');
  const plan = { id: 'plan', revision: 3000, structuralRevision: 11000, reportedAt: '2026-01-01T00:00:00Z',
    ownerSessionId: 'session', sourceId: 'source', document: { state: 'missing' } };
  const entries = Array.from({ length: 1000 }, (_, i) => ({ revision: 1000 + i, structuralRevision: 11000,
    lifecycle: 'active', reportedAt: plan.reportedAt }));
  for (const locale of ['en', 'ru', 'zh-CN']) {
    const env = { locale, now: Date.parse(plan.reportedAt), live: EMPTY_LIVE, boundSource: null };
    const history = c.historyBlock(plan, { state: 'ready', value: { entries, truncated: true } }, env);
    const rows = history.children[1].children;
    assert.equal(rows[0].children[0].textContent, locale === 'ru' ? 'Обновление 1999' : locale === 'zh-CN' ? '更新 1999' : 'Update 1999');
    assert.equal(rows.at(-1).children[0].textContent, locale === 'ru' ? 'Обновление 1000' : locale === 'zh-CN' ? '更新 1000' : 'Update 1000');
    assert.equal(history.children[2].textContent, {
      en: 'Older updates are not shown.', ru: 'Более ранние обновления не показаны.', 'zh-CN': '未显示较早的更新。',
    }[locale], 'the bounded suffix omits older updates');
    const details = c.detailsBlock(null, plan, [], env);
    assert.equal(details.children[1].children[3].textContent, locale === 'ru'
      ? '3000 (структура 11000)' : locale === 'zh-CN' ? '3000（结构 11000）' : '3000 (structure 11000)');
  }
  assert.equal(plan.revision, 3000);
  assert.equal(plan.structuralRevision, 11000);
  assert.equal(entries[0].revision, 1000);
});

test('short History renders every revision newest first without an omission note', () => {
  const { internals: c } = loadUi('ui/shared/history-view.ts');
  const entries = [1, 2, 3].map(revision => ({ revision, structuralRevision: 1,
    lifecycle: 'active', reportedAt: '2026-01-01T00:00:00Z' }));
  const history = c.historyBlock({ id: 'short' }, { state: 'ready', value: { entries, truncated: false } },
    { locale: 'en', now: Date.parse(entries[0].reportedAt) });
  assert.deepEqual(Array.from(history.children[1].children, (row: any) => row.dataset.testid), ['revision-3', 'revision-2', 'revision-1']);
  assert.equal(history.children.length, 2);
});
