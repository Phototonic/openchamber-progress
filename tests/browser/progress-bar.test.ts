import assert from 'node:assert/strict';
import { test } from 'node:test';
import type * as bar from '../../ui/shared/progress-bar.ts';
import { createPage, type FakeElement } from './fake-page.ts';
import { loadUi } from './ui-modules.ts';

const tasks = (['pending', 'done', 'skipped', 'blocked', 'working', 'done'] as const).map((status, i) => ({ id: `t${i}`, title: `Task ${i}`, status }));
const counts = { done: 2, working: 1, blocked: 1, total: 5, skipped: 1 };
function mount(width: number, options: bar.BarOptions = {}) {
  const page = createPage(), b = (loadUi('ui/shared/progress-bar.ts', { page }).exports as typeof bar).progressBar(options);
  const root = b.root as unknown as FakeElement;
  Object.defineProperty(root, 'clientWidth', { get: () => width });
  page.body.append(root);
  return { page, b, root, resize(to: number) { width = to; page.resized(root); }, kinds: () => root.children.map(n => n.dataset.k), press(key: string) { const at = page.document.activeElement as FakeElement; at.fire('keydown', { key }); } };
}

test('one block per task, sorted by state, with the skipped one last and never among the counted', () => {
  const { b, root, kinds } = mount(600);
  b.set(counts, '2 of 5 done');
  assert.deepEqual(kinds(), ['done', 'done', 'working', 'blocked', 'pending', 'skipped']);
  assert.deepEqual([root.dataset.draw, root.getAttribute('role'), root.getAttribute('aria-label')], ['blocks', 'img', '2 of 5 done']);
  assert.equal(root.querySelectorAll('button').length, 0, 'counts alone name no task');
});

test('known tasks are buttons with one Tab stop that the arrows move', () => {
  const picked: string[] = [], { page, b, root, press } = mount(600, { pick: id => picked.push(id) });
  b.set(counts, 'label', tasks);
  const buttons = root.querySelectorAll('button');
  assert.deepEqual(buttons.map(n => n.dataset.block), ['t1', 't5', 't4', 't3', 't0', 't2']);
  assert.equal(buttons[2].getAttribute('aria-label'), 'Task 4: In progress');
  const stops = () => buttons.filter(n => n.tabIndex === 0).map(n => n.dataset.block);
  assert.deepEqual(stops(), ['t1']);
  buttons[0].focus(); press('ArrowRight'); assert.deepEqual(stops(), ['t5']);
  press('End'); assert.deepEqual(stops(), ['t2']); press('Home'); assert.deepEqual(stops(), ['t1']);
  (page.document.activeElement as FakeElement).click();
  assert.deepEqual(picked, ['t1']);
  b.select('t4');
  assert.deepEqual(buttons.map(n => n.getAttribute('aria-pressed')), ['false', 'false', 'true', 'false', 'false', 'false']);
});

test('blocks too small to press are a drawing, and too small to see are one part per state', () => {
  const { b, root, kinds, resize } = mount(70, { pick() {} });
  b.set(counts, 'label', tasks);
  assert.deepEqual([root.dataset.draw, root.querySelectorAll('button').length, root.children.length], ['blocks', 0, 6]);
  resize(40);
  assert.equal(root.dataset.draw, 'parts');
  assert.deepEqual(kinds(), ['done', 'working', 'blocked', 'pending', 'skipped']);
  assert.deepEqual(root.children.map(n => n.dataset.count), ['2', '1', '1', '1', '1']);
  assert.equal(root.getAttribute('aria-label'), 'label', 'the words do not depend on the drawing');
  resize(600);
  assert.equal(root.querySelectorAll('button').length, 6);
});

test('other facts are drawn in place, and nothing to divide draws nothing', () => {
  const { b, root } = mount(600, { pick() {} });
  b.set(counts, 'now', tasks);
  const [first] = root.children;
  b.set({ done: 0, working: 1, blocked: 0, total: 5, skipped: 1 }, 'then', tasks.map((t, i) => ({ ...t, status: i === 1 ? 'working' : t.status === 'skipped' ? 'skipped' : 'pending' })));
  assert.equal(root.children[0], first, 'the same blocks change their colour');
  assert.deepEqual(root.children.map(n => n.dataset.k), ['working', 'pending', 'pending', 'pending', 'pending', 'skipped']);
  assert.equal(b.set({ done: 0, working: 0, blocked: 0, total: 0 }, ''), false);
  assert.equal(root.children.length, 0);
});

test('when many bars change their width, every width is read before the first one is drawn', () => {
  const page = createPage(), { progressBar } = loadUi('ui/shared/progress-bar.ts', { page }).exports as typeof bar, log: string[] = [];
  const roots = Array.from({ length: 3 }, () => {
    const b = progressBar(), root = b.root as unknown as FakeElement, replace = root.replaceChildren.bind(root);
    let width = 600;
    Object.defineProperty(root, 'clientWidth', { get: () => { log.push('read'); return width; } });
    root.replaceChildren = (...nodes) => { log.push('draw'); replace(...nodes); };
    page.body.append(root); b.set(counts, 'label'); width = 40;
    return root;
  });
  log.length = 0;
  page.resized(...roots);
  assert.deepEqual(log, ['read', 'read', 'read', 'draw', 'draw', 'draw']);
  assert.ok(roots.every(root => root.dataset.draw === 'parts'));
});
