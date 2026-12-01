import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fixture } from './subagent-test-support.ts';
import { Store } from '../../shared/store.ts';
import { activeIntent } from '../../shared/subagent-runs.ts';
import { delegationRevision, DELEGATION_PROOF_LIMITS } from '../../shared/delegation-validation.ts';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const key = { source: 'source-alpha', parent: 'A', message: 'message-a', call: 'call-a' };
const second = { ...key, message: 'message-b', call: 'call-b' };
const releaseTag = 'refs/tags/v1.3.0';
const releasePrerequisite = spawnSync('git', ['rev-parse', '--verify', `${releaseTag}^{commit}`], { stdio: 'ignore', timeout: 15000 }).status === 0
  ? false : 'Release compatibility tests require tag v1.3.0; run git fetch origin tag v1.3.0 (source exports without Git history are insufficient).';

async function releasedStore(file: string, base = releaseTag) {
  const root = path.join(path.dirname(file), 'released');
  const names = execFileSync('git', ['ls-tree', '-r', '--name-only', base, 'shared'], { encoding: 'utf8', timeout: 15000 }).trim().split('\n');
  for (const name of names) {
    const target = path.join(root, name); fs.mkdirSync(path.dirname(target), { recursive: true, mode: 0o700 });
    const bytes = execFileSync('git', ['show', `${base}:${name}`], { timeout: 15000 }); fs.writeFileSync(target, bytes);
    assert.deepEqual(fs.readFileSync(target), bytes);
  }
  return (await import(pathToFileURL(path.join(root, 'shared/store.ts')).href)).Store;
}

test('two connections reserve labelled calls in reverse declaration order and bind out of return order after reopening', async () => fixture(async f => {
  let peer = new Store(f.store.file); peer.bindReads(f.source.id, true);
  try {
    const lint = f.request({ label: 'lint', oid: 'lint' });
    const docs = f.request({ label: 'docs', oid: 'docs', assign: ['task-2'] });
    const first = f.store.declareDelegation(lint, f.actor());
    assert.equal(first.delegation, undefined);
    assert.equal(first.labelledDelegation!.state, 'pending');
    assert.equal(peer.declareDelegation(docs, f.actor()).labelledDelegation!.state, 'pending');
    assert.throws(() => peer.declareDelegation({ ...lint, label: 'other' }, f.actor()), /operation-reused/);
    assert.throws(() => peer.declareDelegation({ ...lint, oid: 'same-label' }, f.actor()), /conflict/);
    assert.throws(() => peer.declareDelegation({ ...lint, oid: 'overlap', label: 'overlap' }, f.actor()), /conflict/);
    assert.throws(() => peer.declareDelegation(f.request({ oid: 'mixed' }), f.actor()), /conflict/);
    for (const value of [null, '', 'bad space', 'a'.repeat(81)]) {
      assert.throws(() => peer.declareDelegation({ ...lint, oid: 'bad', label: value }, f.actor()), /invalid/);
    }
    f.seed('plan-other', 'B');
    peer.declareDelegation(f.request({ plan: 'plan-other', label: 'foreign-only', oid: 'foreign' }), f.actor('B'));
    for (const [index, input] of [
      { description: 'No match', prompt: '[ap:docs] ignore prompt' },
      { title: '[ap:docs] ignore title' }, { description: 'Indented [ap:lint]' },
      { description: '[ap:docs]missing separator' }, { description: '[ap:unknown] not declared' }, { description: '[ap:foreign-only] wrong owner' },
    ].entries()) {
      const call = { ...key, call: `unmatched-${index}` };
      peer.beforeRun(call, f.actor(), 'subagent', input, 100 + index);
      peer.afterRun(call, 0, f.actor('C1'), 'returned');
    }
    peer.beforeRun({ ...key, parent: 'B', call: 'wrong-owner' }, f.actor('B'), 'subagent', { description: '[ap:lint] wrong coordinator' }, 500);
    f.store.beforeRun({ ...key, call: 'alias' }, f.actor(), 'task', { description: '[ap:docs] ignore alias' }, 501);
    assert.equal(peer.declareDelegation(lint, f.actor()).labelledDelegation!.state, 'pending');
    assert.equal(peer.declareDelegation(docs, f.actor()).labelledDelegation!.state, 'pending');
    f.store.beforeRun(key, f.actor(), 'subagent', { description: '[ap:docs] Verify docs' }, 1000);
    peer.beforeRun(key, f.actor(), 'subagent', { description: '[ap:docs] Verify docs' }, 1000);
    peer.beforeRun({ ...key, call: 'competing' }, f.actor(), 'subagent', { description: '[ap:docs] competing call' }, 1100);
    peer.afterRun({ ...key, call: 'competing' }, 0, f.actor('C1'), 'returned');
    assert.equal(peer.declareDelegation(docs, f.actor()).labelledDelegation!.declaration.dispatch?.callId, key.call);
    peer.beforeRun(second, f.actor(), 'subagent', { description: '[ap:lint] Verify lint' }, 1200);
    peer.close(); peer = new Store(f.store.file); peer.bindReads(f.source.id, true);
    peer.afterRun(second, 0, f.actor('C1'), 'returned');
    f.store.afterRun(key, 0, f.actor('C2'), 'returned');
    assert.deepEqual(f.plan().items.slice(0, 2).map(i => i.assigneeSessionId), ['C1', 'C2']);
    peer.afterRun(key, 0, f.actor('C1'), 'returned');
    assert.equal(peer.declareDelegation(docs, f.actor()).labelledDelegation!.state, 'bound');
    assert.equal(peer.declareDelegation(lint, f.actor()).labelledDelegation!.state, 'bound');
    assert.throws(() => peer.apply({ op: 'change', plan: lint.plan, oid: 'wrong-task', rev: 3, changes: [{ id: 'task-1', status: 'done' }] }, f.actor('C2')), /assignment/);
    assert.equal(f.plan().revision, 3);
  } finally { peer.close(); }
}));

test('cancel or lose a labelled reservation without transferring it or retiring siblings', async () => fixture(async f => {
  f.seed('plan-next');
  const lint = f.request({ label: 'lint', oid: 'lint' });
  const docs = f.request({ plan: 'plan-next', label: 'docs', oid: 'docs' });
  f.declare(lint); f.declare(docs);
  assert.throws(() => f.declare({ ...docs, plan: 'plan-alpha', assign: [], oid: 'wrong-plan' }), /conflict/);
  await f.hooks.get('execute.before')!({ id: key.call, messageID: key.message, sessionID: 'A', tool: 'subagent', input: { description: '[ap:lint] Check lint' } });
  assert.equal(f.declare(lint).labelledDelegation.state, 'reserved');
  const cancel = { ...lint, assign: [], oid: 'cancel-lint' };
  const receipt = f.declare(cancel);
  assert.equal(receipt.labelledDelegation.state, 'retired');
  await f.after(key.call, key.message); await f.binding.settled();
  assert.equal(f.declare(lint).labelledDelegation.reason, 'cancelled');
  assert.equal(f.declare(docs).labelledDelegation.state, 'pending');
  const again = { ...lint, oid: 'new-lint' };
  f.declare(again); assert.deepEqual(f.declare(cancel), receipt);
  f.store.beforeRun(key, f.actor(), 'subagent', { description: '[ap:lint] Check lint' }, 1000);
  assert.equal(f.declare(again).labelledDelegation.state, 'pending');
  f.store.beforeRun(second, f.actor(), 'subagent', { description: '[ap:lint] Check lint' }, 1100);
  f.store.afterRun(second, 0, undefined, 'failed-unconfirmed');
  f.store.afterRun(second, 0, f.actor('C1'), 'returned');
  assert.equal(f.declare(again).labelledDelegation.reason, 'dispatch-unconfirmed');
  assert.equal(f.declare(docs).labelledDelegation.state, 'pending');
  assert.equal(f.plan().revision, 1);
}));

const labelledRelease = 'refs/tags/v1.9.0';
const skipLabelledRelease = spawnSync('git', ['rev-parse', '--verify', `${labelledRelease}^{commit}`], { stdio: 'ignore', timeout: 15000 }).status !== 0
  ? 'Requires unmodified v1.9.0 sources from its Git tag.' : false;
test('v1.9.0 opens the store, cannot claim labelled scope, and old archive/restore and capture writes fence replay', { skip: skipLabelledRelease }, async () => fixture(async f => {
  const lint = f.request({ label: 'lint', oid: 'lint' });
  const docs = f.request({ label: 'docs', oid: 'docs', assign: ['task-2'] });
  f.declare(lint); f.declare(docs);
  const OldStore = await releasedStore(f.store.file, labelledRelease), old = new OldStore(f.store.file);
  old.bindReads(f.source.id, true);
  try {
    assert.throws(() => old.declareDelegation(lint, f.actor()), /invalid/);
    assert.throws(() => old.declareDelegation(f.request({ oid: 'legacy-mixed' }), f.actor()));
    old.beforeRun(key, f.actor(), 'subagent', { description: '[ap:lint] Old capture does not reserve' }, 1000);
    old.afterRun(key, 0, f.actor('C1'), 'returned');
    f.store.beforeRun(key, f.actor(), 'subagent', { description: '[ap:lint] Old capture does not reserve' }, 1000);
    assert.equal(f.declare(lint).labelledDelegation.state, 'pending');
    const oldSettlement = { ...key, call: 'old-settlement' };
    f.store.beforeRun(oldSettlement, f.actor(), 'subagent', { description: '[ap:lint] Capable reservation' }, 1500);
    assert.equal(f.declare(lint).labelledDelegation.state, 'reserved');
    old.afterRun(oldSettlement, 0, f.actor('C1'), 'returned');
    f.store.afterRun(oldSettlement, 0, f.actor('C1'), 'returned');
    assert.equal(f.declare(lint).labelledDelegation.reason, 'missing-proof');
    assert.equal(f.plan().revision, 1);
    f.store.beforeRun(second, f.actor(), 'subagent', { description: '[ap:docs] Reserved before cleanup' }, 2000);
    const cleanup = { storeId: f.store.detail(f.source.id, lint.plan).storeId, source: f.source.id, plan: lint.plan, rev: 1 };
    // First cleanup is installed by the old writer (no additive cleanup triggers yet).
    old.cleanup('archive', { ...cleanup, cleanupRev: 0, oid: 'archive-old', active: true });
    old.cleanup('restore', { ...cleanup, cleanupRev: 1, oid: 'restore-old' });
    f.store.afterRun(second, 0, f.actor('C2'), 'returned');
    assert.equal(f.declare(docs).labelledDelegation.reason, 'closed');
    assert.equal(f.plan().revision, 1);
    const fresh = { ...lint, oid: 'fresh' };
    f.declare(fresh);
    old.setEnabled(false); old.setEnabled(true);
    assert.equal(f.declare(fresh).labelledDelegation.reason, 'capture-disabled');
    const legacy = f.request({ oid: 'legacy-recovered' });
    assert.equal(old.declareDelegation(legacy, f.actor()).delegation.state, 'pending');
    const single = { ...key, call: 'legacy-after-reopen' };
    f.store.beforeRun(single, f.actor(), 'subagent', { description: '[ap:not-declared] Singleton ignores the description' }, 3000);
    f.store.afterRun(single, 2, f.actor('C1'), 'returned');
    assert.equal(old.declareDelegation(legacy, f.actor()).delegation.state, 'bound');
  } finally { old.close(); }
}));

for (const mode of ['binding', 'link'] as const)
test(`unmodified released ${mode} supplies sufficient disjoint assignment evidence`, { skip: releasePrerequisite }, async () => {
  await fixture(async f => {
    const OldStore = await releasedStore(f.store.file), old = new OldStore(f.store.file); old.bindReads(f.source.id, true);
    try {
      const request = f.request({ assign: ['task-2'] }); old.declareDelegation(request, f.actor());
      old.apply({ op: 'link', plan: request.plan, oid: 'old-sibling-link', rev: 1, child: 'C1', assign: ['task-1'] },
        f.actor(), undefined, f.actor('C1'), mode === 'binding' ? { generation: 0, messageId: key.message,
          callId: key.call, observedAt: new Date(1000).toISOString() } : undefined);
      f.store.beforeRun(second, f.actor(), 'subagent', {}, 2000);
      f.store.afterRun(second, 0, f.actor('C2'), 'returned');
      assert.equal(old.declareDelegation(request, f.actor()).delegation.state, 'bound');
      assert.equal(f.plan().revision, 3);
    } finally { old.close(); }
  });
});

for (const mode of ['binding', 'link'] as const)
for (const order of ['before-dispatch', 'after-dispatch', 'after-binding'] as const)
test(`disjoint late ${mode} preserves delegation: ${order}`, async () => {
  await fixture(async f => {
    const request = f.request({ assign: ['task-2'] }); f.declare(request);
    const writer = new Store(f.store.file); writer.bindReads(f.source.id, true);
    // One intent per parent prevents two simultaneous reserved declarations.
    // Exercise the existing assignment-binding mutation seam, not forged intents.
    const sibling = () => writer.apply({ op: 'link', plan: request.plan, oid: 'late-sibling',
      rev: f.plan().revision, child: 'C1', assign: ['task-1'] }, f.actor(), undefined, f.actor('C1'),
      mode === 'binding' ? { generation: 0, messageId: key.message, callId: key.call,
        observedAt: new Date(1000).toISOString() } : undefined);
    try {
      if (order === 'before-dispatch') sibling();
      f.store.beforeRun(second, f.actor(), 'subagent', {}, 2000);
      if (order === 'after-dispatch') sibling();
      const before = f.plan();
      f.store.afterRun(second, 0, f.actor('C2'), 'returned');
      assert.equal(f.declare(request).delegation.state, 'bound');
      assert.equal(f.plan().reportedAt, before.reportedAt);
      assert.deepEqual(f.plan().items.map(i => [i.status, i.reporterSessionId]), before.items.map(i => [i.status, i.reporterSessionId]));
      if (order === 'after-binding') sibling();
      assert.deepEqual(f.plan().items.slice(0, 2).map(i => i.assigneeSessionId), ['C1', 'C2']);
      assert.equal(f.plan().revision, 3);
      f.store.apply({ op: 'change', plan: request.plan, oid: 'second-report', rev: 3,
        changes: [{ id: 'task-2', status: 'working' }] }, f.actor('C2'));
      assert.throws(() => f.store.apply({ op: 'change', plan: request.plan, oid: 'cross-report', rev: 4,
        changes: [{ id: 'task-1', status: 'done' }] }, f.actor('C2')), /assignment/);
    } finally { writer.close(); }
  });
});

for (const mode of ['binding', 'link'] as const)
for (const restored of [false, true])
test(`target ${mode} refuses even when later unlinked: ${restored}`, async () => {
  await fixture(async f => {
    const request = f.request(); f.declare(request);
    f.store.apply({ op: 'link', plan: request.plan, oid: 'touch-target', rev: 1, child: 'C2', assign: ['task-1'] },
      f.actor(), undefined, f.actor('C2'), mode === 'binding' ? { generation: 0, messageId: key.message,
        callId: key.call, observedAt: new Date(1000).toISOString() } : undefined);
    if (restored) f.store.apply({ op: 'link', plan: request.plan, oid: 'unlink-target', rev: 2, child: 'C2', assign: [] },
      f.actor(), undefined, f.actor('C2'));
    const before = f.plan();
    f.store.beforeRun(second, f.actor(), 'subagent', {}, 2000);
    f.store.afterRun(second, 0, f.actor('C1'), 'returned');
    assert.equal(f.declare(request).delegation.state, 'retired');
    assert.deepEqual(f.plan(), before);
  });
});

for (const operation of ['replace', 'unlink', 'binding-union'] as const)
test(`complete disjoint assignment scope includes retained and removed tasks: ${operation}`, async () => {
  await fixture(async f => {
    f.store.apply({ op: 'revise', plan: 'plan-alpha', oid: 'add-task', rev: 1,
      items: [...f.plan().items.map(({ id, title, kind }) => ({ id, title, kind })), { id: 'task-3', title: 'Third', kind: 'task' }] }, f.actor());
    const binding = { generation: 0, messageId: key.message, callId: key.call, observedAt: new Date(1000).toISOString() };
    f.store.apply({ op: 'link', plan: 'plan-alpha', oid: 'initial-binding', rev: 2, child: 'C1', assign: ['task-1'] }, f.actor(), undefined, f.actor('C1'), binding);
    f.store.apply({ op: 'change', plan: 'plan-alpha', oid: 'block-target', rev: 3,
      changes: [{ id: 'task-2', status: 'blocked', blocker: { reason: 'Decision needed' } }] }, f.actor());
    const request = f.request({ assign: ['task-2'] }); f.declare(request);
    f.store.apply({ op: 'link', plan: request.plan, oid: 'sibling-assignment', rev: 4, child: 'C1', assign: operation === 'unlink' ? [] : ['task-3'] },
      f.actor(), undefined, f.actor('C1'), operation === 'binding-union' ? { ...binding, callId: 'resumed-call' } : undefined);
    f.store.apply({ op: 'change', plan: request.plan, oid: 'sibling-report', rev: 5,
      changes: [{ id: operation === 'unlink' ? 'task-1' : 'task-3', status: 'working' }] }, f.actor(operation === 'unlink' ? 'A' : 'C1'));
    f.store.beforeRun(second, f.actor(), 'subagent', {}, 2000);
    f.store.afterRun(second, 0, f.actor('C2'), 'returned');
    assert.equal(f.declare(request).delegation.state, 'bound');
    assert.equal(f.plan().items[1]!.blocker!.reportedRevision, 4);
    assert.equal(f.plan().items[1]!.blocker!.validAtRevision, 7);
    assert.equal(f.plan().items[0]!.assignmentBinding?.boundRevision, operation === 'binding-union' ? 3 : undefined);
  });
});

for (const fault of ['reporter', 'mode', 'bound-revision', 'bound-time', 'status', 'other-link', 'link-metadata'] as const)
test(`incomplete assignment transition proof refuses: ${fault}`, async () => {
  await fixture(async f => {
    const request = f.request({ assign: ['task-2'] }); f.declare(request);
    f.store.apply({ op: 'link', plan: request.plan, oid: 'late-binding', rev: 1, child: 'C1', assign: ['task-1'] },
      f.actor(), undefined, f.actor('C1'), { generation: 0, messageId: key.message, callId: key.call, observedAt: new Date(1000).toISOString() });
    // Labelled fault injection: corrupt the retained proof, not the writer API.
    if (fault === 'reporter') f.store.db.exec("UPDATE contributions SET payload=json_set(payload,'$.reporterSessionId','C1','$.attributedSessionId','C1') WHERE revision=2");
    else if (fault === 'mode') f.store.db.exec("UPDATE contributions SET payload=json_set(payload,'$.mode','parent-relay','$.attributedSessionId','C1') WHERE revision=2");
    else {
      const row = f.store.db.prepare('SELECT snapshot FROM revisions WHERE revision=2').get()!;
      const snapshot = JSON.parse(String(row.snapshot));
      if (fault === 'bound-revision') snapshot.items[0].assignmentBinding.boundRevision = 1;
      if (fault === 'bound-time') snapshot.items[0].assignmentBinding.boundAt = new Date(0).toISOString();
      if (fault === 'status') snapshot.items[0].status = 'working';
      if (fault === 'other-link') snapshot.links.push({ sessionId: 'N1', itemIds: [] });
      if (fault === 'link-metadata') snapshot.links[0].unknownAuthority = true;
      f.store.db.prepare('UPDATE revisions SET snapshot=? WHERE revision=2').run(JSON.stringify(snapshot));
      f.store.db.prepare('UPDATE plans SET snapshot=? WHERE revision=2').run(JSON.stringify(snapshot));
    }
    const before = f.plan();
    f.store.beforeRun(second, f.actor(), 'subagent', {}, 2000);
    f.store.afterRun(second, 0, f.actor('C2'), 'returned');
    assert.equal(f.declare(request).delegation.reason, 'conflict');
    assert.deepEqual(f.plan(), before);
  });
});

test('same-child no-op relink retains conservative empty-scope refusal', async () => {
  await fixture(async f => {
    const link = (oid: string, rev: number) => f.store.apply({ op: 'link', plan: 'plan-alpha', oid, rev, child: 'C1', assign: ['task-1'] }, f.actor(), undefined, f.actor('C1'));
    link('initial', 1);
    const request = f.request({ assign: ['task-2'] }); f.declare(request);
    link('same-link', 2);
    f.store.beforeRun(second, f.actor(), 'subagent', {}, 2000);
    f.store.afterRun(second, 0, f.actor('C2'), 'returned');
    assert.equal(f.declare(request).delegation.reason, 'conflict');
    assert.equal(f.plan().items[1]!.assigneeSessionId, undefined);
  });
});

test('a sibling child report between declaration and dispatch preserves the second assignment', async () => {
  await fixture(async f => {
    f.declare(f.request({ oid: 'declare-a', assign: ['task-1'] }));
    f.store.beforeRun(key, f.actor(), 'subagent', {}, 1000);
    f.store.afterRun(key, 0, f.actor('C1'), 'returned');
    const request = f.request({ oid: 'declare-b', assign: ['task-2'] });
    f.declare(request);
    f.store.apply({ op: 'change', plan: request.plan, oid: 'child-a-working', rev: 2,
      changes: [{ id: 'task-1', status: 'working' }] }, f.actor('C1'));
    f.store.beforeRun(second, f.actor(), 'subagent', {}, 2000);
    f.store.afterRun(second, 0, f.actor('C2'), 'returned');
    assert.equal(f.declare(request).delegation.state, 'bound');
    assert.equal(f.plan().items.find(i => i.id === 'task-2')!.assigneeSessionId, 'C2');
    assert.equal(f.plan().revision, 4);
  });
});

for (const order of ['report-first', 'bind-first', 'report-after-reservation'] as const)
test(`independent Store writers preserve both serialization orders: ${order}`, async () => {
  await fixture(async f => {
    f.declare(f.request({ oid: 'declare-a' }));
    f.store.beforeRun(key, f.actor(), 'subagent', {}, 1000);
    f.store.afterRun(key, 0, f.actor('C1'), 'returned');
    const request = f.request({ oid: 'declare-b', assign: ['task-2'] });
    f.declare(request);
    const writer = new Store(f.store.file);
    writer.bindReads(f.source.id, true);
    const report = (rev: number) => writer.apply({ op: 'change', plan: request.plan, oid: 'child-working', rev,
      changes: [{ id: 'task-1', status: 'working' }] }, f.actor('C1'));
    try {
      if (order === 'report-first') report(2);
      f.store.beforeRun(second, f.actor(), 'subagent', {}, 2000);
      if (order === 'report-after-reservation') report(2);
      const before = f.plan();
      f.store.afterRun(second, 0, f.actor('C2'), 'returned');
      assert.equal(f.plan().reportedAt, before.reportedAt);
      assert.deepEqual(f.plan().items.map(i => [i.id, i.status, i.reporterSessionId]), before.items.map(i => [i.id, i.status, i.reporterSessionId]));
      if (order === 'bind-first') {
        assert.throws(() => report(2), /conflict/); // Ordinary reports still require exact revisions.
        report(3);
      }
      assert.equal(f.declare(request).delegation.state, 'bound');
      assert.equal(f.plan().revision, 4);
      writer.apply({ op: 'change', plan: request.plan, oid: 'second-child-working', rev: 4,
        changes: [{ id: 'task-2', status: 'working' }] }, f.actor('C2'));
      assert.throws(() => writer.apply({ op: 'change', plan: request.plan, oid: 'cross-task', rev: 5,
        changes: [{ id: 'task-1', status: 'done' }] }, f.actor('C2')), /assignment/);
    } finally { writer.close(); }
  });
});

for (const touch of ['status', 'same-status', 'restored', 'blocker', 'structure', 'title', 'close-reopen', 'assignment', 'assignment-restored'] as const)
test(`target or structural changes refuse without partial binding: ${touch}`, async () => {
  await fixture(async f => {
    if (touch === 'blocker') f.store.apply({ op: 'change', plan: 'plan-alpha', oid: 'initial-blocker', rev: 1,
      changes: [{ id: 'task-1', status: 'blocked', blocker: { reason: 'Initial decision' } }] }, f.actor());
    const request = f.request(); f.declare(request);
    f.store.beforeRun(key, f.actor(), 'subagent', {}, 1000);
    const write = (input: object) => f.store.apply({ plan: request.plan, oid: `write-${f.plan().revision}`, rev: f.plan().revision, ...input }, f.actor(), undefined, f.actor('C2'));
    if (touch === 'structure') write({ op: 'revise', items: f.plan().items.map(({ id, title, kind }) => ({ id, title, kind })) });
    else if (touch === 'title') write({ op: 'revise', title: 'New title' });
    else if (touch === 'close-reopen') { write({ op: 'finish', outcome: 'cancelled' }); write({ op: 'revise', title: 'Synthetic plan', reopen: true }); }
    else if (touch.startsWith('assignment')) {
      write({ op: 'link', child: 'C2', assign: ['task-1'] });
      if (touch === 'assignment-restored') write({ op: 'link', child: 'C2', assign: [] });
    } else {
      write({ op: 'change', changes: [{ id: 'task-1', status: touch === 'same-status' ? 'pending' : touch === 'blocker' ? 'blocked' : 'working',
        ...(touch === 'blocker' ? { blocker: { reason: 'Changed decision' } } : {}) }] });
      if (touch === 'restored') write({ op: 'change', changes: [{ id: 'task-1', status: 'pending' }] });
    }
    const before = f.plan(), counts = f.store.db.prepare('SELECT (SELECT count(*) FROM revisions) revisions,(SELECT count(*) FROM contributions) contributions,(SELECT count(*) FROM receipts) receipts').get();
    f.store.afterRun(key, 0, f.actor('C1'), 'returned');
    assert.equal(f.declare(request).delegation.state, 'retired');
    assert.deepEqual(f.plan(), before);
    assert.deepEqual(f.store.db.prepare('SELECT (SELECT count(*) FROM revisions) revisions,(SELECT count(*) FROM contributions) contributions,(SELECT count(*) FROM receipts) receipts').get(), counts);
    assert.throws(() => f.store.apply({ op: 'change', plan: request.plan, oid: 'unbound-report', rev: before.revision,
      changes: [{ id: 'task-1', status: 'working' }] }, f.actor('C1')), /assignment/);
    f.store.beforeRun(second, f.actor(), 'subagent', {}, 2000);
    f.store.afterRun(second, 0, f.actor('C1'), 'returned');
    assert.deepEqual(f.plan(), before); // Refusal never transfers intent.
  });
});

test('mechanical blocker validity rollover is neutral, read proof is read-only, and exact retry never rearms', async () => {
  await fixture(async f => {
    f.store.apply({ op: 'change', plan: 'plan-alpha', oid: 'block-target', rev: 1,
      changes: [{ id: 'task-1', status: 'blocked', blocker: { category: 'review', reason: 'Review output' } }] }, f.actor());
    const request = f.request(), first = f.declare(request);
    assert.deepEqual(f.declare(request), first);
    assert.throws(() => f.declare({ ...request, assign: ['task-2'] }), /operation-reused/);
    assert.throws(() => f.declare({ ...request, oid: 'second-declaration' }), /conflict/);
    f.store.apply({ op: 'change', plan: request.plan, oid: 'sibling-blocker', rev: 2,
      changes: [{ id: 'task-2', status: 'blocked', blocker: { reason: 'Other decision' } }] }, f.actor());
    const before = f.store.db.prepare('SELECT payload FROM runs_intents').get();
    const reader = new Store(f.store.file, { readOnly: true });
    try {
      reader.db.exec('BEGIN');
      assert.equal(delegationRevision(reader.db, { sourceId: f.source.id, verified: true }, activeIntent(reader.db, f.source.id, 'A')!), 3);
      reader.db.exec('COMMIT');
    } finally { reader.close(); }
    assert.deepEqual(f.store.db.prepare('SELECT payload FROM runs_intents').get(), before);
    await f.reload();
    f.store.beforeRun(key, f.actor(), 'subagent', {}, 1000);
    f.store.afterRun(key, 0, f.actor('C1'), 'returned');
    const bound = f.declare(request);
    assert.equal(bound.rev, 2); assert.equal(bound.delegation.receipt.rev, 4);
    assert.equal(f.plan().items[0]!.blocker!.reportedRevision, 2);
    assert.equal(f.plan().items[0]!.blocker!.validAtRevision, 4);
    await f.reload();
    assert.deepEqual(f.declare(request), bound);
    f.store.beforeRun(second, f.actor(), 'subagent', {}, 2000);
    f.store.afterRun(second, 0, f.actor('C2'), 'returned');
    assert.equal(f.plan().revision, 4);
  });
});

for (const reserved of [false, true]) test(`cancel ${reserved ? 'reserved' : 'pending'} intent after unrelated report`, async () => {
  await fixture(async f => {
    const request = f.request(); f.declare(request);
    if (reserved) f.store.beforeRun(key, f.actor(), 'subagent', {}, 1000);
    f.store.apply({ op: 'change', plan: request.plan, oid: 'sibling', rev: 1, changes: [{ id: 'task-2', status: 'working' }] }, f.actor());
    f.declare(f.request({ oid: 'cancel', assign: [] }));
    if (!reserved) f.store.beforeRun(key, f.actor(), 'subagent', {}, 1000);
    f.store.afterRun(key, 0, f.actor('C1'), 'returned');
    assert.equal(f.declare(request).delegation.reason, 'cancelled');
    assert.equal(f.plan().revision, 2); assert.equal(f.plan().links.length, 0);
    f.declare(f.request({ oid: 'fresh' }));
    f.store.beforeRun(second, f.actor(), 'subagent', {}, 2000);
    f.store.afterRun(second, 0, f.actor('C2'), 'returned');
    assert.equal(f.plan().items[0]!.assigneeSessionId, 'C2');
  });
});

for (const fault of ['missing-snapshot', 'missing-contribution', 'corrupt-contribution', 'corrupt-snapshot', 'live-mismatch', 'bytes', 'revisions'] as const)
test(`incomplete historical proof refuses: ${fault}`, async () => {
  await fixture(async f => {
    const request = f.request(); f.declare(request);
    const count = fault === 'revisions' ? DELEGATION_PROOF_LIMITS.snapshots : 2;
    for (let n = 0; n < count; n++) f.store.apply({ op: 'change', plan: request.plan, oid: `sibling-${n}`, rev: n + 1,
      changes: [{ id: 'task-2', status: 'working' }] }, f.actor());
    // Labelled fault injection: no production writer is bypassed except to damage proof.
    if (fault === 'missing-snapshot') { f.store.db.exec('PRAGMA foreign_keys=OFF'); f.store.db.exec('DELETE FROM revisions WHERE revision=2'); f.store.db.exec('PRAGMA foreign_keys=ON'); }
    if (fault === 'missing-contribution') f.store.db.exec('DELETE FROM contributions WHERE revision=2');
    if (fault === 'corrupt-contribution') f.store.db.exec("UPDATE contributions SET payload=json_set(payload,'$.itemIds',json('null')) WHERE revision=2");
    if (fault === 'corrupt-snapshot') f.store.db.exec("UPDATE revisions SET snapshot=json_set(snapshot,'$.sourceId','foreign') WHERE revision=2");
    if (fault === 'live-mismatch') f.store.db.exec("UPDATE revisions SET snapshot=json_set(snapshot,'$.items[1].status','done') WHERE revision=3");
    if (fault === 'bytes') f.store.db.prepare("UPDATE revisions SET snapshot=json_set(snapshot,'$.padding',?) WHERE revision=2").run('x'.repeat(DELEGATION_PROOF_LIMITS.bytes));
    const before = f.plan();
    f.store.beforeRun(key, f.actor(), 'subagent', {}, 1000);
    f.store.afterRun(key, 0, f.actor('C1'), 'returned');
    assert.equal(f.declare(request).delegation.reason, 'conflict');
    assert.deepEqual(f.plan(), before);
  });
});

for (const invalid of ['ancestry', 'source', 'capture', 'other-plan', 'other-task'] as const)
test(`narrow proof never expands authority: ${invalid}`, async () => {
  await fixture(async f => {
    const request = f.request(); f.declare(request);
    f.store.apply({ op: 'change', plan: request.plan, oid: 'sibling', rev: 1, changes: [{ id: 'task-2', status: 'working' }] }, f.actor());
    f.store.beforeRun(key, f.actor(), 'subagent', {}, 1000);
    if (invalid === 'capture') { f.store.setEnabled(false); f.store.setEnabled(true); }
    if (invalid === 'other-plan') {
      f.seed('plan-beta');
      // Corrupt the intent's target while retaining the original declaration receipt.
      f.store.db.exec("UPDATE runs_intents SET payload=json_set(payload,'$.request.plan','plan-beta')");
    }
    if (invalid === 'other-task') f.store.db.exec("UPDATE runs_intents SET payload=json_set(payload,'$.request.assign',json('[\"task-2\"]'))");
    const child = { ...f.actor('C1'), ...(invalid === 'ancestry' ? { ancestry: null } : {}), ...(invalid === 'source' ? { sourceId: 'foreign' } : {}) };
    if (invalid === 'ancestry' || invalid === 'source') {
      assert.throws(() => f.store.afterRun(key, 0, child, 'returned'), /binding/);
      f.store.afterRun(key, 0, undefined, 'unconfirmed');
    } else f.store.afterRun(key, 0, child, 'returned');
    assert.equal(f.plan().links.length, 0); assert.equal(f.plan().revision, 2);
    if (invalid === 'other-plan') assert.equal(f.store.get(f.source.id, 'plan-beta')!.links.length, 0);
  });
});

test('empty contribution scope is insufficient proof even when endpoints look unchanged', async () => {
  await fixture(async f => {
    const request = f.request(); f.declare(request);
    // A no-op link still has no historical authored task scope. Do not infer
    // that it was a disjoint task report from equal endpoint task values.
    f.store.apply({ op: 'link', plan: request.plan, oid: 'neutral-link', rev: 1, child: 'C2', assign: [] }, f.actor(), undefined, f.actor('C2'));
    f.store.beforeRun(key, f.actor(), 'subagent', {}, 1000);
    f.store.afterRun(key, 0, f.actor('C1'), 'returned');
    assert.equal(f.declare(request).delegation.reason, 'conflict');
    assert.equal(f.plan().revision, 2); assert.equal(f.plan().links.length, 0);
  });
});

test('unmodified released writers and intents use retained evidence, never endpoint-only restoration', { skip: releasePrerequisite }, async () => {
  await fixture(async f => {
    const OldStore = await releasedStore(f.store.file);
    const old = new OldStore(f.store.file); old.bindReads(f.source.id, true);
    try {
      const request = f.request(); old.declareDelegation(request, f.actor());
      old.apply({ op: 'change', plan: request.plan, oid: 'old-sibling', rev: 1, changes: [{ id: 'task-2', status: 'working' }] }, f.actor());
      f.store.beforeRun(key, f.actor(), 'subagent', {}, 1000);
      f.store.afterRun(key, 0, f.actor('C1'), 'returned');
      assert.equal(old.declareDelegation(request, f.actor()).delegation.state, 'bound');
      const next = f.request({ oid: 'next', assign: ['task-2'] }); f.declare(next);
      old.apply({ op: 'change', plan: next.plan, oid: 'old-target', rev: 3, changes: [{ id: 'task-2', status: 'done' }] }, f.actor());
      old.apply({ op: 'change', plan: next.plan, oid: 'old-restore', rev: 4, changes: [{ id: 'task-2', status: 'working' }] }, f.actor());
      f.store.beforeRun(second, f.actor(), 'subagent', {}, 2000);
      f.store.afterRun(second, 0, f.actor('C2'), 'returned');
      assert.equal(f.declare(next).delegation.reason, 'conflict');
      assert.equal(f.plan().revision, 5);
    } finally { old.close(); }
  });
});
