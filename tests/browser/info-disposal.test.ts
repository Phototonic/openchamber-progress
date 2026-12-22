import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadUi } from './ui-modules.ts';
import type { FakeElement } from './fake-page.ts';

function fixture() {
  const { page, exports, internals } = loadUi('ui/shared/components.ts');
  const handles: { root: FakeElement; readonly open: boolean; focus(): void; blur(): void }[] = [];
  return {
    exports, page, handles,
    /** Puts an explanation where the view would; a control takes focus only on the page. */
    info(into: FakeElement, ...args: [string, string, string]) {
      const root = exports.info(...args) as FakeElement, trigger = root.hook('info-trigger')!;
      into.append(root);
      const handle = { root, get open() { return !root.hook('info-content')!.hidden; }, focus: () => trigger.focus(), blur: () => trigger.blur() };
      handles.push(handle);
      return handle;
    },
    /** An open explanation listens on the page and on the window. */
    listeners: () => [page.document.listenerCount('pointerdown'), page.window.listenerCount('resize')],
    tracked: () => [...internals.infoHandles.values()].reduce((n: number, handles: Set<unknown>) => n + handles.size, 0),
  };
}

test('info: keyboard-open explanation retires listeners and content across data paints, preserves its key, and clears on reading retirement', () => {
  const { exports, page, handles, info, listeners } = fixture();
  const paint = (data: number) => {
    const root = page.el('main'); // a distinct painted root per data update
    exports.beginInfoPaint(root);
    const handle = info(root, 'counts', 'About counts', `Reported count ${data}`);
    page.body.replaceChildren(root);
    exports.commitInfoPaint(root);
    return handle;
  };
  const first = paint(0);
  first.focus(); // keyboard focus opens the production wrapper's key
  for (let n = 1; n <= 5; n++) {
    const current = paint(n);
    if (n === 1) first.blur(); // a queued blur from removal is not a current user close
    assert.equal(current.open, true, 'same-key repaint restores the explanation without another activation');
    assert.deepEqual(listeners(), [1, 1], 'only the current document/window listeners survive, so none retains removed content');
    for (const retired of handles.slice(0, -1)) assert.equal(retired.open, false);
  }
  const lazy = info(page.body, 'lazy', 'About task facts', 'Created by a disclosure toggle after paint commit');
  lazy.focus();
  assert.deepEqual(listeners(), [2, 2]);
  paint(6);
  assert.equal(lazy.open, false, 'late-created task facts still belong to the replaced paint');
  assert.deepEqual(listeners(), [1, 1]);
  exports.retireReadingUi();
  assert.deepEqual(listeners(), [0, 0], 'reading retirement returns to the closed baseline');
  assert.ok(handles.every(h => !h.open));
  assert.equal(paint(7).open, false, 'a retired reading cannot restore its open key');
  exports.retireReadingUi();
});

test('info: lazy row removal unregisters closed and open handles without a full repaint', () => {
  const { exports, page, handles, info, listeners, tracked } = fixture();
  const body = page.el('div');
  page.body.append(body);
  exports.beginInfoPaint(page.body);
  for (let n = 0; n < 6; n++) {
    info(body, 'task|needs', 'About prerequisites', 'Recorded prerequisites');
    info(body, 'task|unlocks', 'About unlocks', 'Recorded dependants');
    assert.equal(tracked(), 2, 'only one row worth of handles');
    // The first cycles never open an explanation: closed handles must be released too.
    if (n >= 3) handles.at(-1)!.focus();
    exports.disposeInfoWithin(body);
    body.replaceChildren();
    assert.equal(tracked(), 0, 'collapsing unregisters the removed subtree before the next paint');
    assert.deepEqual(listeners(), [0, 0], 'a removed open explanation leaves no global listeners');
    assert.ok(handles.every(h => !h.open));
  }
  exports.retireReadingUi();
});
