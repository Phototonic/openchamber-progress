import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pageHook } from './page-hooks.ts';

// Run the real board paint's mode buttons. The bar is present even without a list read,
// so no search service or list fixture is needed to check the frame's focus handoff.
for (const archived of [true, false]) test(`changing to ${archived ? 'Archived' : 'Current'} from Filters hands focus back to its trigger`, () => {
  const actions = new Map<string, () => void>();
  const calls: string[] = [];
  const doc = { getElementById: () => null, activeElement: { closest: (selector: string) => selector === '#ap-board-filters' ? {} : null } };
  const noop = () => {};
  const sandbox = {
    frame: null, document: doc, caret: null, rowPlaces: null, rowPlans: null, rowInbox: null, insightPage: null,
    captures: { beginPaint: noop }, endSelectionWithoutCleanup: noop, copy: () => ({ current: 'Current', archived: 'Archived' }),
    search: { active: false }, shell: { reconcile: noop }, readingScope: noop, boardMap: { sync: noop },
    testid: (node: unknown) => node, el: () => ({ querySelectorAll: () => [] }),
    button: (_parent: unknown, id: string, _label: string, action: () => void) => { actions.set(id, action); },
    endSearch: noop, NO_FILTERS: {}, NO_DRAFT: {}, showingInsights: () => false,
    boardTop: noop, cleanupNotice: noop, loadingBlock: noop, footer: noop,
  };
  const vc = {
    read: null, failure: null, ui: { archived: !archived }, env: { locale: 'en' },
    handoff: ({ to }: { to: string }) => { calls.push(`focus:${to}`); },
    setUi: (patch: { archived: boolean }) => { calls.push(`mode:${patch.archived}`); },
  };
  pageHook('paint', sandbox)({ append: noop }, vc);
  const otherMode = actions.get(archived ? 'cleanup-archived' : 'cleanup-visible')!;

  otherMode();
  assert.deepEqual(calls.splice(0), ['focus:board-filters-trigger', `mode:${archived}`]);

  // An activation that doesn't close Filters, or wasn't focused inside it, must not grab focus.
  actions.get(archived ? 'cleanup-visible' : 'cleanup-archived')!();
  assert.deepEqual(calls.splice(0), [`mode:${!archived}`]);
  doc.activeElement = { closest: () => null };
  otherMode();
  assert.deepEqual(calls, [`mode:${archived}`]);
});
