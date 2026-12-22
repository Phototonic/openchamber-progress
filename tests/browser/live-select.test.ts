import test from 'node:test';
import assert from 'node:assert/strict';
import type { FakeElement } from './fake-page.ts';
import { loadUi } from './ui-modules.ts';

/** The module over the kit's real select. `controls` keeps what each mounted select was last given. */
function harness() {
  const controls = new Map<FakeElement, { props: any; disposed: boolean }>();
  const { page, exports } = loadUi('ui/shared/live-select.ts', { stubs: { '@openchamber/sdk/ui': (real: any) => ({ mountSelect(root: FakeElement, props: any) {
    const control = real.mountSelect(root, props), seen = { props, disposed: false };
    controls.set(root, seen);
    return { ...control, update(next: any) { seen.props = { ...seen.props, ...next }; control.update(next); }, dispose() { seen.disposed = true; control.dispose(); } };
  } }) } });
  const holder = () => { const node = page.el('div'); node.dataset.testid = 'filter-project'; page.body.append(node); return node; };
  /** A painted board whose filter panel (`key` is its reading) holds the select. */
  const tree = (key: string, node: FakeElement, hidden = false) => {
    const root = page.el('div'), owner = page.el('div'), dialog = page.el('div'), field = page.el('div', 'field');
    owner.dataset.livePopup = key; dialog.setAttribute('role', 'dialog'); dialog.hidden = hidden;
    field.append(node); dialog.append(field); owner.append(dialog); root.append(owner); page.body.append(root);
    return { root, field };
  };
  const open = (node: FakeElement) => { node.querySelector('button')!.click(); assert.equal(node.querySelector('button')!.getAttribute('aria-expanded'), 'true', 'the select is open'); };
  return { mountLiveSelect: exports.mountLiveSelect, preserveLiveSelects: exports.preserveLiveSelects, controls, holder, tree, open };
}

test('live select rejects detached and synchronously retired callbacks', () => {
  const h = harness(), root = h.holder(); let current = true, changes = 0;
  h.mountLiveSelect(root, { value: 'all', options: [], onChange: () => changes++ }, () => current);
  const pick = h.controls.get(root)!.props.onChange;
  pick('project'); assert.equal(changes, 1);
  current = false; pick('retired'); assert.equal(changes, 1, 'retirement does not wait for disconnection or another paint');
  current = true; root.remove(); pick('detached'); assert.equal(changes, 1);
});

test('preserving an open select refreshes its props and callback, not the surrounding tree', () => {
  const h = harness(), old = h.holder(), fresh = h.holder(); const changes: string[] = [];
  h.mountLiveSelect(old, { value: 'all', options: [], onChange: () => changes.push('old') });
  h.mountLiveSelect(fresh, { value: 'project', options: [{ id: 'project', label: 'Current project' }], onChange: () => changes.push('fresh') });
  const before = h.tree('same-account-store-mode', old), after = h.tree('same-account-store-mode', fresh);
  h.open(old);
  h.preserveLiveSelects(before.root, after.root);
  assert.equal(old.parentElement === after.field, true, 'the open select moved into the fresh paint');
  assert.equal(old.querySelector('button')!.getAttribute('aria-expanded'), 'true');
  assert.equal(fresh.isConnected, false);
  assert.equal(h.controls.get(fresh)!.disposed, true);
  assert.equal(h.controls.get(old)!.props.value, 'project');
  h.controls.get(old)!.props.onChange('project');
  assert.deepEqual(changes, ['fresh']);
});

test('authority/mode change and a closed panel never retain an old dropdown', () => {
  for (const boundary of ['identity', 'closed'] as const) {
    const h = harness(), old = h.holder(), fresh = h.holder();
    h.mountLiveSelect(old, { value: 'all', options: [], onChange() {} });
    h.mountLiveSelect(fresh, { value: 'all', options: [], onChange() {} });
    const before = h.tree('old', old), after = h.tree(boundary === 'identity' ? 'new' : 'old', fresh, boundary === 'closed');
    h.open(old);
    h.preserveLiveSelects(before.root, after.root);
    assert.equal(old.parentElement === before.field, true, 'the old select stays behind');
    assert.equal(fresh.isConnected, true);
  }
});
