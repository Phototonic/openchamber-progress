import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import * as cleanup from '../../ui/shared/cleanup.ts';
import { resolveLanguage } from '../../ui/shared/i18n.ts';
import { matchedByIdentifier } from '../../ui/shared/search-view.ts';
import { queryTokens, searchMatches } from '../../shared/plan-task-search.ts';
import { pageFunction } from './page-hooks.ts';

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

const viewCode = ts.transpileModule(readFileSync(new URL('../../ui/shared/cleanup-view.ts', import.meta.url), 'utf8'),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
function bar() {
  const buttons: { id: string; text: string; run: () => void }[] = [];
  const node = () => ({ dataset: {}, textContent: '', setAttribute() {}, append() {}, addEventListener() {} });
  const exports: any = {};
  runInNewContext(viewCode, { exports, requestAnimationFrame() {}, require: (name: string) => ({
    './cleanup.ts': cleanup, './i18n.ts': { resolveLanguage },
    './components.ts': { el: () => node(), testid: (n: any, id: string) => { n.dataset.testid = id; return n; },
      button: (_p: unknown, id: string, text: string, run: () => void) => buttons.push({ id, text, run }) },
  } as Record<string, unknown>)[name] });
  return { selectionBar: exports.selectionBar as (...args: any[]) => unknown, buttons };
}

for (const locale of LOCALES) test(`the selection bar is absent outside the mode and always offers Done while selecting (${locale})`, () => {
  let mode = false, cleared = 0, changed = 0;
  const selection = { get mode() { return mode; }, set mode(v: boolean) { mode = v; }, count: 0, incomplete: false, clear() { cleared++; }, selectAll() {} };
  const h = bar();
  assert.equal(h.selectionBar(selection, locale, false, () => { changed++; }, () => {}), null, 'the Plans menu owns entering the mode');
  assert.equal(h.buttons.length, 0);
  mode = true;
  assert.ok(h.selectionBar(selection, locale, false, () => { changed++; }, () => {}));
  const done = h.buttons.find(b => b.id === 'selection-mode');
  assert.equal(done?.text, cleanup.selectionCopy(locale).done);
  assert.ok(h.buttons.some(b => b.id === 'selection-all'));
  assert.ok(!h.buttons.some(b => b.id === 'selection-archive'), 'actions wait for a selection');
  done!.run();
  assert.equal(mode, false); assert.equal(cleared, 1); assert.equal(changed, 1);
});

test('Select mode ends when its bar can no longer show: no support, or a search that must be refreshed', () => {
  let available = true;
  const selection = { mode: true, cleared: 0, clear() { this.cleared++; } };
  const globals: Record<string, unknown> = { selection, bulkCleanupAvailable: () => available };
  pageFunction('endSelectionWithoutCleanup', globals);
  const end = globals.endSelectionWithoutCleanup as (vc: unknown) => void;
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
