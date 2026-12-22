// The UI test helpers themselves: what they refuse, and that moving code between modules needs no test change.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPage } from './fake-page.ts';
import { loadUi } from './ui-modules.ts';

/** Loads `entry.ts` from a folder holding these files. */
function load(t: { after(run: () => void): void }, files: Record<string, string>, options = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'ui-harness-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
  return loadUi(join(dir, 'entry.ts'), options);
}

test('an import that is neither there nor stubbed fails with the importer and the import', t => {
  assert.throws(() => load(t, { 'entry.ts': "import './middle.ts';", 'middle.ts': "import { gone } from './gone.ts'; gone();" }), /middle\.ts imports "\.\/gone\.ts", which does not exist and has no stub/);
  assert.throws(() => load(t, { 'entry.ts': "import { gone } from 'no-such-package'; gone();" }), /entry\.ts imports "no-such-package"/);
});

test('a stub answers only for what it defines, and one that nothing imports is an error', t => {
  const calls = { 'entry.ts': "import { join, sep } from 'node:path'; export const run = () => join('a', sep);" };
  assert.throws(() => load(t, calls, { stubs: { 'node:path': { join: () => '' } } }).exports.run(), /The stub for node:path has no "sep"/);
  const live = { 'ui/shared/live.ts': {} };
  assert.throws(() => loadUi('ui/shared/path.ts', { stubs: live }), /loads nothing that imports ui\/shared\/live\.ts/);
  assert.throws(() => loadUi('ui/shared/path.ts', { stubs: { 'ui/shared/no-such-file.ts': {} } }), /there is no such file/);
});

test('a function is read and replaced by name in whichever module declares it', t => {
  const uses = 'export const twice = () => step(step(1));';
  for (const files of [
    { 'entry.ts': `let by = 1; function step(n: number) { return n + by; } ${uses}` },
    { 'entry.ts': `import { step } from './moved.ts'; ${uses}`, 'moved.ts': 'let by = 1; export function step(n: number) { return n + by; }' },
  ] as Record<string, string>[]) {
    const { exports, internals } = load(t, files);
    assert.equal(exports.twice(), 3);
    internals.by = 5;
    assert.equal(internals.step(1), 6);
    assert.equal(exports.twice(), 11, Object.keys(files).join());
    internals.step = (n: number) => n * 10;
    assert.equal(exports.twice(), 100, Object.keys(files).join());
    assert.throws(() => internals.absent, /declares absent/);
  }
});

test('the page behaves as the browser does where the interface depends on it', () => {
  const page = createPage(), list = page.el('ul'), row = page.el('button'), said: string[] = [];
  page.body.append(list); list.append(row);
  assert.throws(() => page.body.querySelector('li:nth-child(2)'), /does not support the selector/);
  row.addEventListener('click', () => said.push('row'));
  list.addEventListener('click', () => said.push('list'));
  page.document.addEventListener('click', () => said.push('page'), { capture: true });
  row.click();
  assert.deepEqual(said, ['page', 'row', 'list']);
  row.disabled = true; row.click();
  assert.equal(said.length, 3, 'a disabled control ignores the click');
  row.disabled = false; row.focus();
  assert.equal(page.document.activeElement, row);
  list.replaceChildren();
  assert.equal(page.document.activeElement, page.body, 'removing the focused control leaves focus on the body');
  row.focus();
  assert.equal(page.document.activeElement, page.body, 'a detached control takes no focus');
  const ran: number[] = [];
  const { setTimeout } = page.globals as { setTimeout: (run: () => void, ms: number) => void };
  setTimeout(() => ran.push(20), 20); setTimeout(() => { ran.push(10); setTimeout(() => ran.push(15), 5); }, 10);
  page.advance(15); assert.deepEqual(ran, [10, 15]);
  page.reach(20); assert.deepEqual(ran, [10, 15, 20]);
});

test('a failed comparison of elements names them at once, instead of printing the page', () => {
  const page = createPage(), list = page.el('ul');
  page.body.append(list);
  for (let i = 0; i < 4000; i++) {
    const row = page.el('li', 'row'), button = page.el('button', '', `Plan ${i}`);
    row.dataset.testid = `row-${i}`; button.id = `open-${i}`;
    button.addEventListener('click', () => list.append(row));
    row.append(button); list.append(row);
  }
  const [first, second] = list.children as [typeof list, typeof list];
  first.querySelector('button')!.focus();
  page.document.pointerOver = second;
  const message = (compare: () => void) => {
    const start = performance.now();
    let text = '';
    assert.throws(compare, (error: Error) => { text = error.message; return error instanceof assert.AssertionError; });
    assert.ok(performance.now() - start < 500, `took ${performance.now() - start} ms`);
    assert.ok(text.length < 5000, `${text.length} characters`);
    return text;
  };
  for (const text of [message(() => assert.equal(first, second)), message(() => assert.deepEqual(first, second)), message(() => assert.deepEqual([first], [second]))]) {
    assert.match(text, /<li data-testid="row-0" class="row"> "Plan 0"/); assert.match(text, /data-testid="row-1"/);
  }
  assert.match(message(() => assert.notEqual(first, first)), /data-testid="row-0"/);
  assert.match(message(() => assert.notDeepEqual(first, first)), /data-testid="row-0"/);
  assert.match(message(() => assert.equal(first, null)), /data-testid="row-0"/);
  assert.match(message(() => assert.deepEqual({ entry: first, all: [second] }, { entry: second, all: [first] })), /data-testid="row-1"/);
  assert.match(message(() => assert.equal(first.firstChild!.firstChild, second)), /FakeText \["Plan 0"\]/);
  for (const linked of [page.document, page.window, page, page.window.selection, first.fire('click')]) message(() => assert.equal(linked, null));
});
