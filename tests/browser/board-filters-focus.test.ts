import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadSurface, surfacePage, viewContext } from './guest.ts';

// The mode buttons of the real board paint. The bar is present even without a list read,
// so no search service or list fixture is needed to check the frame's focus handoff.
for (const archived of [true, false]) test(`changing to ${archived ? 'Archived' : 'Current'} from Filters hands focus back to its trigger`, () => {
  const page = surfacePage(), { hooks } = loadSurface('page', { page });
  const calls: string[] = [];
  const vc = viewContext({
    ui: { ...hooks.initialUi(), archived: !archived },
    handoff: ({ to }: { to: string }) => { calls.push(`focus:${to}`); },
    setUi: (patch: { archived: boolean }) => { calls.push(`mode:${patch.archived}`); },
  });
  const filters = page.el('section'), inside = page.el('button'), elsewhere = page.el('button');
  filters.id = 'ap-board-filters'; filters.append(inside);
  hooks.paint(page.root, vc);
  page.root.append(filters, elsewhere);
  const press = (id: string) => page.root.querySelector(`[data-testid="${id}"] button`)!.click();
  const otherMode = archived ? 'cleanup-archived' : 'cleanup-visible';

  inside.focus();
  press(otherMode);
  assert.deepEqual(calls.splice(0), ['focus:board-filters-trigger', `mode:${archived}`]);

  // An activation that doesn't close Filters, or wasn't focused inside it, must not grab focus.
  press(archived ? 'cleanup-visible' : 'cleanup-archived');
  assert.deepEqual(calls.splice(0), [`mode:${!archived}`]);
  elsewhere.focus();
  press(otherMode);
  assert.deepEqual(calls, [`mode:${archived}`]);
});
