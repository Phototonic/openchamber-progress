import test from 'node:test';
import assert from 'node:assert/strict';
import * as cleanup from '../../ui/shared/cleanup.ts';
import { matchedByIdentifier } from '../../ui/shared/search-view.ts';
import { queryTokens, searchMatches } from '../../shared/plan-task-search.ts';
import type { FakeElement } from './fake-page.ts';
import { loadSurface } from './guest.ts';
import { loadUi } from './ui-modules.ts';

const LOCALES = ['en', 'ru', 'zh-CN'] as const;

// The guest cannot bundle the service matcher (it reaches node:crypto), so the identifier rule is a
// local mirror. This pins it to the service: a result is shown with its identifier exactly when the
// service matched it only because of the identifier.
test('the identifier shows exactly when the service matched through it', () => {
  const plans: [string, string][] = [
    ['Release notes', 'P-release'], ['Café menu', 'P-cafe'], ['Café menu', 'P-1'], ['Ship the phone layout', 'P-3f9'],
    ['Бета релиз', 'P-бета'], ['整理计划', 'P-zh-7'], ['Same words', 'same-words'], ['Alpha', 'P-alpha-2'], ['', 'P-empty'],
  ];
  const queries = ['release', 'P-release', 'notes p-rel', 'café', 'café P-1', 'p-3f9', 'phone p-3f9', 'phone layout', 'релиз', 'бета P-бета', '整理', 'p-zh', 'zz', 'ALPHA', 'alpha 2', 'same words', '  '];
  for (const q of queries) for (const [title, id] of plans) {
    const tokens = queryTokens(q);
    const viaIdentifier = tokens.length > 0 && searchMatches(tokens, title, id) && !searchMatches(tokens, title, '');
    assert.equal(matchedByIdentifier(q, title, id), viaIdentifier, `${JSON.stringify(q)} against ${JSON.stringify([title, id])}`);
  }
});

test('the Plans menu copy is complete and parallel in every language', () => {
  const keys = ['plansMenu', 'archiveClosed', 'deleteArchived'] as const;
  for (const locale of LOCALES) {
    const t = cleanup.tidyCopy(locale);
    for (const key of keys) assert.ok(typeof t[key] === 'string' && t[key].length > 0, `${locale} ${key}`);
    assert.match(t.archiveClosed, /…$/, `${locale}: the entry opens a confirmation`);
    assert.match(t.deleteArchived, /…$/);
    assert.notEqual(t.archiveClosed, t.deleteArchived);
    assert.ok(cleanup.selectionCopy(locale).select.length > 0);
  }
  assert.equal(cleanup.tidyCopy('en').archiveClosed, 'Archive closed plans…');
  assert.match(cleanup.tidyCopy('en').deleteArchived, /^Delete\b/);
  assert.match(cleanup.tidyCopy('ru').deleteArchived, /^Удалить/);
  assert.match(cleanup.tidyCopy('zh-CN').deleteArchived, /删除/);
  assert.equal(cleanup.selectionCopy('en').select, 'Select plans');
});

for (const locale of LOCALES) test(`the selection bar is absent outside the mode and always offers Done while selecting (${locale})`, () => {
  let mode = false, cleared = 0, changed = 0;
  const selection = { get mode() { return mode; }, set mode(v: boolean) { mode = v; }, count: 0, incomplete: false, clear() { cleared++; }, selectAll() {} };
  const { exports: { selectionBar } } = loadUi('ui/shared/cleanup-view.ts');
  const paint = () => selectionBar(selection, locale, false, () => { changed++; }, () => {}) as FakeElement | null;
  assert.equal(paint(), null, 'the Plans menu owns entering the mode');
  mode = true;
  const bar = paint();
  assert.ok(bar);
  const done = bar.hook('selection-mode')!;
  assert.equal(done.textContent, cleanup.selectionCopy(locale).done);
  assert.ok(bar.hook('selection-all'));
  assert.ok(!bar.hook('selection-archive'), 'actions wait for a selection');
  done.querySelector('button')!.click();
  assert.equal(mode, false); assert.equal(cleared, 1); assert.equal(changed, 1);
});

test('Select mode ends when its bar can no longer show: no support, or a search that must be refreshed', () => {
  let available = true;
  const selection = { mode: true, cleared: 0, clear() { this.cleared++; } };
  const end = loadSurface('page', { state: { selection, bulkCleanupAvailable: () => available } }).internals.endSelectionWithoutCleanup;
  const vc = { health: { planCleanup: 1 }, read: {} };
  end(vc);
  assert.equal(selection.mode, true, 'supported, read and available: the mode stays');
  available = false; end(vc);
  assert.equal(selection.mode, false, 'a retained search needing refresh ends it');
  selection.mode = true; available = true; end({ ...vc, read: null });
  assert.equal(selection.mode, true, 'a null read (after a bulk run or an uncached scope move) does not end it');
  end({ ...vc, health: {} });
  assert.equal(selection.mode, false, 'no cleanup support ends it');
});
