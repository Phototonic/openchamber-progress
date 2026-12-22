import assert from 'node:assert/strict';
import { test } from 'node:test';
import { surfacePage } from './guest.ts';
import { loadUi } from './ui-modules.ts';

/** One frame's hand-off over successive paints; `slot` is a part that keeps its hook while it is read again. */
function frame() {
  const page = surfacePage(), ui = loadUi('ui/shared/focus-handoff.ts', { page });
  const { createFocusHandoff, recovers } = ui.exports;
  const targets = loadUi('ui/shared/focus-targets.ts', { page }).exports;
  const handoffs = createFocusHandoff(page.root, () => 'en');
  const el = (tag: string, id: string, ...children: any[]) => { const n = page.el(tag); n.dataset.testid = id; n.append(...children); return n; };
  const landing = { heading: (root: any) => root.querySelector('[data-testid="part"]') ? null : root.querySelector('[data-testid="plan-title"]'), notice: 'Progress loaded again' };
  return {
    page, el, handoff: ui.exports,
    title: () => { const h = el('h2', 'plan-title', 'Export pipeline'); h.tabIndex = -1; return h; },
    retry: (more = {}) => { const b = page.el('button', '', 'Try again'); recovers(b, { ...landing, ...more }); return b; },
    /** `store`: the paint still belongs to the store the retry was painted for. */
    paint(children: any[], store = true) {
      const active = page.document.activeElement, before = targets.focusKey(page.root, active);
      const root = page.el('main'); root.append(...children);
      page.root.replaceChildren(root);
      if (before) targets.focusOwner(root, before)?.querySelectorAll('button')[before.index]?.focus();
      handoffs.resolve(root, before, store ? active : null); handoffs.showNote(root);
      return { at: page.document.activeElement?.dataset?.testid ?? null, note: root.querySelector('[data-testid="focus-handoff-notice"]')?.textContent ?? null };
    },
  };
}
const said = 'Progress loaded again, so focus moved to Export pipeline.';

test('a focused retry that a refresh takes away hands focus on once, with the notice of a press', () => {
  const f = frame(), retry = f.retry();
  f.paint([f.title(), f.el('div', 'part', retry)]); retry.focus();
  assert.deepEqual(f.paint([f.title()]), { at: 'plan-title', note: said });
});

test('while the part is only read again focus waits; it returns to a new failure and goes on after a recovery', () => {
  const f = frame(), retry = f.retry(), again = f.retry();
  f.paint([f.title(), f.el('div', 'part', retry)]); retry.focus();
  assert.deepEqual(f.paint([f.title(), f.el('div', 'part')]), { at: null, note: null }, 'loading is no recovery');
  f.paint([f.title(), f.el('div', 'part', again)]);
  assert.equal(f.page.document.activeElement, again, 'the retry that came back has its focus back');
  assert.deepEqual(f.paint([f.title(), f.el('div', 'part')]), { at: null, note: null });
  assert.deepEqual(f.paint([f.title()]), { at: 'plan-title', note: said });
});

test('focus rests on the loading line while a pressed part is read again, unless the reader moves on', () => {
  const start = () => {
    const f = frame(), more = { waiting: (root: any) => root.querySelector('[data-testid="part-loading"]') }, retry = f.retry(more);
    const loading = () => [f.title(), f.el('div', 'part', f.el('p', 'part-loading', 'Reading…'))];
    f.paint([f.title(), f.el('div', 'part', retry)]); retry.focus();
    assert.deepEqual(f.paint(loading()), { at: 'part-loading', note: null });
    assert.deepEqual(f.paint(loading()), { at: 'part-loading', note: null }, 'a repaint keeps it there');
    return { ...f, again: f.retry(more) };
  };
  const failed = start();
  failed.paint([failed.title(), failed.el('div', 'part', failed.again)]);
  assert.equal(failed.page.document.activeElement, failed.again, 'back on the retry');
  const read = start();
  assert.deepEqual(read.paint([read.title()]), { at: 'plan-title', note: said });
  const left = start();
  left.page.document.activeElement.blur();
  assert.deepEqual(left.paint([left.title()]), { at: null, note: null }, 'focus given up is not taken back');
});

test('a failed part of a plan keeps focus on its own line while it is read again', () => {
  const f = frame(), { partState } = loadUi('ui/shared/notices.ts', { page: f.page, stubs: { 'ui/shared/focus-handoff.ts': f.handoff } }).exports;
  const failed = () => partState('detail-loading', 'tasks', { state: 'error', failure: { kind: 'unavailable' } }, () => {}), loading = () => partState('detail-loading', 'tasks', { state: 'loading' });
  f.paint([f.title(), failed()]); f.page.root.querySelector('button').focus();
  assert.deepEqual(f.paint([f.title(), loading()]), { at: 'detail-loading', note: null });
  f.paint([f.title(), failed()]);
  assert.equal(f.page.document.activeElement, f.page.root.querySelector('button'), 'refused again: back on the retry');
  f.paint([f.title(), loading()]);
  assert.deepEqual(f.paint([f.title()]), { at: 'plan-title', note: said });
});

test('focus that left the retry is never moved, nor is a retired reading’s', () => {
  for (const [name, leave, store, more] of [
    ['elsewhere', (f: any) => f.page.root.querySelector('[data-testid="plan-title"]').focus(), true, {}],
    ['nowhere', (f: any) => f.page.document.activeElement.blur(), true, {}],
    ['another store', () => {}, false, {}],
    ['a retired visit', () => {}, true, { current: () => false }],
  ] as const) {
    const f = frame(), retry = f.retry(more);
    f.paint([f.title(), f.el('div', 'part', retry)]); retry.focus(); leave(f);
    assert.equal(f.paint([f.title()], store).note, null, name);
    if (name !== 'elsewhere') assert.notEqual(f.page.document.activeElement?.dataset?.testid, 'plan-title', name);
  }
});

/** Views painted with one frame's hand-off, each from its own module. */
function views(f: ReturnType<typeof frame>) {
  const stubs = { 'ui/shared/focus-handoff.ts': f.handoff };
  const load = (file: string) => loadUi(file, { page: f.page, stubs, globals: { Option: function (text: string, value: string) { return Object.assign(f.page.el('option', '', text), { value }); } } }).exports;
  const button = (id: string) => { const n = f.page.root.querySelector(`[data-testid="${id}"]`); return n?.tagName === 'BUTTON' ? n : n?.querySelector('button'); };
  return { load, button, focused: () => f.page.document.activeElement };
}

test('Older and Latest reports rest on the loading line, then return to themselves, the retry or the task picker', () => {
  const page = (more: object) => ({ rows: [], missingAttribution: false, nextCursor: null, complete: true, oldest: 1, ...more });
  const f = frame(), v = views(f), { taskReportView } = v.load('ui/shared/task-report-view.ts');
  const show = (result: unknown, cursor?: string) => f.paint([f.title(), taskReportView({ items: [] },
    { taskHistory: { scope: 'scope', item: 'notes', result, cursor }, set() {}, current: () => null }, 'scope', 'en', () => null, () => new Promise(() => {}))]);
  const press = (id: string) => { v.button(id)!.focus(); };
  show(page({ nextCursor: 'a' })); press('task-history-older');
  assert.deepEqual(show('loading', 'a'), { at: 'task-history-loading', note: null });
  assert.deepEqual(show(page({ nextCursor: 'b' }), 'a'), { at: 'task-history-older', note: null }, 'more to page: the same control');
  show('loading', 'b');
  assert.deepEqual(show('unavailable', 'b'), { at: 'task-history-retry', note: null }, 'refused: the retry');
  show(page({}), 'b'); press('task-history-latest');
  show('loading');
  assert.deepEqual(show(page({ nextCursor: 'a' })), { at: 'task-history-select', note: null }, 'neither is left: the task picker');
  press('task-history-older'); show('loading', 'a'); f.page.document.activeElement.blur();
  assert.deepEqual(show(page({}), 'a'), { at: null, note: null }, 'a reader who moved on is not pulled back');
});

test('the saved-version controls keep focus while they read; the last older page leaves it on what it found', () => {
  const f = frame(), v = views(f), { captureComparisonBlock } = v.load('ui/shared/capture-comparison-view.ts');
  const entry = (id: number) => ({ id, capturedAt: '2026-01-01T00:00:00Z', revision: id, path: 'plan.md' });
  const show = (more = {}) => f.paint([f.title(), captureComparisonBlock({ capable: true, open: true, hasRead: true, loading: false, comparing: false,
    exhausted: false, entries: [entry(1), entry(2)], before: entry(1), after: entry(2), result: null, ...more }, 'en')]);
  for (const [id, busy] of [['capture-refresh', { loading: true }], ['capture-more', { loading: true }], ['capture-compare', { comparing: true }]] as const) {
    show(); v.button(id)!.focus();
    show(busy);
    assert.equal(v.focused(), v.button(id), `${id}: kept while it reads`);
    assert.equal(v.button(id)!.getAttribute('aria-disabled'), 'true', `${id}: said to be busy`);
    show();
    assert.equal(v.focused(), v.button(id), `${id}: kept afterwards`);
    assert.equal(v.button(id)!.getAttribute('aria-disabled'), null);
  }
  v.button('capture-more')!.focus(); show({ loading: true });
  assert.deepEqual(show({ exhausted: true }), { at: 'capture-coverage', note: null });
});
