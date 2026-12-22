import assert from 'node:assert/strict';
import { chmodSync, copyFileSync, linkSync, mkdtempSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { findPackageJSON } from 'node:module';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { pathToFileURL } from 'node:url';
import { createServiceHost, ServiceHostError, requestedGuestCapabilities, type ServiceMark } from '@openchamber/sdk';
import { parseManifestJson } from '@openchamber/sdk/schemas';
import { MINIMUM_HOST } from '../../scripts/supported-versions.ts';
import { managedBindingFile } from '../../shared/managed-binding.ts';
import type { Actor } from '../../shared/progress.ts';
import { Store } from '../../shared/store.ts';
import { SetupController } from '../../service/setup-controller.ts';
import { SESSION_PLAN_MARK_LIMITS as LIMITS, type SessionPlanMarksSnapshot } from '../../service/session-plan-marks-contract.ts';
import { MARK_OVER_CAP, MARK_SCOPE, MARK_SNAPSHOTS, MARK_TIME } from '../fixtures/session-plan-marks.ts';
import { createFixtureBinding } from '../fixtures/managed.ts';
import { SessionPlanMarkPublisher, type MarkSource } from '../../service/session-plan-mark-publisher.ts';
import { SessionPlanMarkSource } from '../../service/session-plan-mark-source.ts';
import { expectedHost } from '../../scripts/host-releases.ts';

const saved = { saved: true } as const;
function heldReply() {
  let release!: (v: typeof saved) => void;
  const reply = new Promise<typeof saved>(resolve => { release = resolve; });
  return { reply, release };
}
const fixture = () => {
  let desired: SessionPlanMarksSnapshot = MARK_SNAPSHOTS.initial, reads = 0, now = 0, stopped = false, current = true;
  const source: MarkSource = {
    read() { reads++; if (failure) throw new Error('synthetic read fault'); return desired; },
    isCurrent: () => current,
    close() { stopped = true; },
  };
  const calls: Array<{ session: string; mark: ServiceMark | null }> = [];
  let send = async () => saved;
  let failure = false;
  const publisher = new SessionPlanMarkPublisher(source, {
    setMark(target, mark) {
      assert.ok('sessionId' in target);
      calls.push({ session: target.sessionId, mark });
      return send();
    },
  }, () => now);
  return {
    publisher, source, calls, desired: (v: SessionPlanMarksSnapshot) => { desired = v; },
    reads: () => reads, stopped: () => stopped, now: (v: number) => { now = v; },
    failRead: (v: boolean) => { failure = v; }, send: (f: typeof send) => { send = f; },
    current: (v: boolean) => { current = v; },
  };
};

test('same-scope changes replace, generation changes clear first, read faults do not invent removals', async () => {
  const f = fixture();
  await f.publisher.reconcile();
  assert.equal(f.calls.length, 1);
  f.desired(MARK_SNAPSHOTS.recentReport); // Only ranking metadata changed.
  await f.publisher.reconcile();
  assert.equal(f.calls.length, 1);
  f.desired(MARK_SNAPSHOTS.decisionIneligible);
  await f.publisher.reconcile();
  assert.equal(f.calls.length, 2);
  assert.equal(f.calls[1]?.mark?.icon, 'pause');
  f.failRead(true);
  await f.publisher.reconcile();
  assert.equal(f.calls.length, 2);
  f.failRead(false);
  f.desired({ ...MARK_SNAPSHOTS.decisionIneligible, scope: { ...MARK_SCOPE, bindingGeneration: 2 } });
  await f.publisher.reconcile();
  assert.deepEqual(f.calls.slice(2).map(c => [c.session, c.mark?.icon ?? null]), [
    ['owner-alpha', null], ['owner-alpha', 'pause'],
  ]);
  f.desired(MARK_SNAPSHOTS.noBinding);
  await f.publisher.reconcile();
  assert.equal(f.calls.at(-1)?.mark, null);
  const before = f.calls.length;
  f.publisher.stop();
  await f.publisher.reconcile();
  assert.ok(f.stopped());
  assert.equal(f.calls.length, before);
});

test('a superseded batch is not drained after an in-flight write, and a late reply cannot restart stopped work', async () => {
  const f = fixture();
  const many = { scope: MARK_SCOPE, marks: MARK_OVER_CAP.slice(0, 3) };
  f.desired(many);
  const first = heldReply();
  f.send(() => first.reply);
  const stale = f.publisher.reconcile();
  assert.equal(f.calls.length, 1);
  f.current(false);
  f.desired(MARK_SNAPSHOTS.initial);
  await f.publisher.reconcile();
  first.release(saved);
  await stale;
  assert.equal(f.calls.length, 1);
  f.current(true);
  const last = heldReply();
  f.send(() => last.reply);
  const pending = f.publisher.reconcile();
  assert.deepEqual(f.calls[1], { session: many.marks[0]!.target.sessionId, mark: null });
  f.publisher.stop();
  last.release(saved);
  await pending;
  assert.equal(f.calls.length, 2);
  assert.ok(f.stopped());
});

test('refusals never acknowledge writes; retry reads fresh input and revocation ends the publisher', async () => {
  const f = fixture();
  f.send(async () => { throw new ServiceHostError('limited', 'TOO_MANY_EVENTS', 429); });
  await f.publisher.reconcile();
  f.desired(MARK_SNAPSHOTS.decisionIneligible);
  f.now(LIMITS.changeWindowMs - 1);
  await f.publisher.reconcile();
  assert.equal(f.calls.length, 1);
  f.now(LIMITS.changeWindowMs);
  f.send(async () => { throw new ServiceHostError('full', 'TOO_MANY_MARKS', 409); });
  await f.publisher.reconcile();
  assert.equal(f.calls[1]?.mark?.icon, 'pause');
  f.now(LIMITS.changeWindowMs + 1_000);
  f.send(async () => saved);
  await f.publisher.reconcile();
  assert.deepEqual(f.calls[2], f.calls[1]);
  f.desired(MARK_SNAPSHOTS.noBinding);
  f.send(async () => { throw new ServiceHostError('denied', 'DISABLED', 403); });
  await f.publisher.reconcile();
  assert.ok(f.stopped());
  const reads = f.reads();
  f.desired(MARK_SNAPSHOTS.rebound);
  await f.publisher.reconcile();
  assert.equal(f.reads(), reads);
  assert.equal(f.calls.length, 4);
});

test('uncertain transport keeps a possibly published target clearable but does not acknowledge the payload', async () => {
  const f = fixture();
  f.send(async () => { throw new ServiceHostError('unanswered', 'HOST_UNAVAILABLE', 0); });
  await f.publisher.reconcile();
  f.now(1_000);
  f.desired(MARK_SNAPSHOTS.noBinding);
  f.send(async () => saved);
  await f.publisher.reconcile();
  assert.deepEqual(f.calls[1], { session: f.calls[0]!.session, mark: null });
  await f.publisher.reconcile();
  assert.equal(f.calls.length, 2);
});

function admittedStore(t: TestContext) {
  const root = mkdtempSync('/tmp/opencode/marks-publisher-');
  const { binding, env } = createFixtureBinding(root);
  const writer = new Store(binding.database);
  const setup = new SetupController({ env }, () => { throw new Error('mark admission must not read setup payload'); });
  let now = MARK_TIME;
  const source = new SessionPlanMarkSource(() => setup.readManagedSelection(), () => now);
  t.after(() => { source.close(); setup.close(); writer.close(); rmSync(root, { recursive: true, force: true }); });
  const actor = (sessionId: string): Actor => ({ sessionId, sourceId: binding.source.id,
    parentId: null, ancestry: [], directory: '/fixture/project', projectId: 'fixture-project', verifiedSource: true, agent: 'build' });
  const start = (session: string, urgent = false) => writer.apply({ op: 'start', oid: `start-${session}`, plan: `plan-${session}`,
    rev: 0, title: 'Synthetic plan', items: [{ id: 'a', title: 'Synthetic task', kind: 'task',
      status: urgent ? 'blocked' : 'pending', ...(urgent ? { blocker: { category: 'decision' } } : {}) }] }, actor(session));
  const finish = (session: string) => writer.apply({ op: 'finish', oid: `finish-${session}`, plan: `plan-${session}`,
    rev: 1, outcome: 'finished', changes: [{ id: 'a', status: 'done' }] }, actor(session));
  return { writer, source, start, finish, now: (v: number) => { now = v; }, env };
}

test('reader detects independent commits, expires quiet marks and fences a changed selector', t => {
  t.mock.timers.enable({ apis: ['Date'], now: MARK_TIME });
  const f = admittedStore(t);
  assert.equal(f.source.read().marks.length, 0);
  f.start('owner-clock');
  assert.equal(f.source.isCurrent(), false);
  const start = f.source.read();
  assert.equal(start.marks.length, 1);
  assert.ok(f.source.isCurrent());
  assert.strictEqual(f.source.read(), start, 'unchanged checks do not reproject plan bodies');
  f.now(MARK_TIME + LIMITS.quietMs);
  assert.equal(f.source.isCurrent(), false);
  assert.equal(f.source.read().marks.length, 0);
  f.now(MARK_TIME);
  assert.equal(f.source.read().marks.length, 1);
  const descriptor = managedBindingFile(f.env);
  const text = readFileSync(descriptor, 'utf8');
  writeFileSync(descriptor, '{}');
  assert.equal(f.source.isCurrent(), false);
  assert.equal(f.source.read().scope, null);
  writeFileSync(descriptor, text);
  assert.notEqual(f.source.read().scope?.bindingGeneration, start.scope?.bindingGeneration);
});

test('cached marks withhold reads and in-flight writes when the Store directory loses privacy', {
  skip: process.platform === 'win32' && 'POSIX directory mode test',
}, async t => {
  t.mock.timers.enable({ apis: ['Date'], now: MARK_TIME });
  const f = admittedStore(t);
  f.start('owner-first');
  f.start('owner-next');
  const initial = f.source.read();
  assert.equal(initial.marks.length, 2);
  assert.ok(f.source.isCurrent());
  const directory = path.dirname(f.writer.file);
  const calls: Array<ServiceMark | null> = [];
  const publisher = new SessionPlanMarkPublisher(f.source, {
    async setMark(_target, mark) {
      calls.push(mark);
      if (calls.length === 1) chmodSync(directory, 0o755);
      return saved;
    },
  });
  try {
    await publisher.reconcile();
    assert.throws(() => new Store(f.writer.file, { readOnly: true }), { code: 'binding' });
    assert.throws(() => f.source.isCurrent(), { code: 'binding' });
    assert.throws(() => f.source.read(), { code: 'binding' });
    await publisher.reconcile();
    // An inadmissible read is not an empty library. No new sets or inferred clears.
    assert.equal(calls.length, 1);
    assert.ok(calls[0]);
    chmodSync(directory, 0o700);
    await publisher.reconcile();
    assert.equal(calls.length, 4);
    assert.equal(calls[1], null, 'fresh admission clears held marks from the retired generation before publishing');
  } finally {
    chmodSync(directory, 0o700);
    publisher.stop();
  }
});

test('cached mark admission matches a fresh Store after filesystem changes', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: MARK_TIME });
  for (const [name, change] of [
    ['non-private directory', (file: string) => chmodSync(path.dirname(file), 0o755)],
    ['non-private database', (file: string) => chmodSync(file, 0o644)],
    ['hard-linked database', (file: string) => linkSync(file, `${file}.alias`)],
    ...['-journal', '-wal', '-shm'].map(suffix => [`hard-linked ${suffix}`, (file: string) => {
      writeFileSync(`${file}.alias`, '', { mode: 0o600 });
      linkSync(`${file}.alias`, file + suffix);
    }] as const),
    ['symlinked database', (file: string) => {
      renameSync(file, `${file}.original`);
      symlinkSync(`${file}.original`, file);
    }],
    ['dangling sidecar symlink', (file: string) => symlinkSync(`${file}.missing`, `${file}-wal`)],
  ] as const) {
    await t.test(name, { skip: process.platform === 'win32' && name.startsWith('non-private') }, sub => {
      const f = admittedStore(sub);
      f.start('owner-first');
      assert.equal(f.source.read().marks.length, 1);
      assert.ok(f.source.isCurrent());
      change(f.writer.file);
      let code: string | undefined;
      assert.throws(() => new Store(f.writer.file, { readOnly: true }).close(), error => {
        code = (error as { code?: string }).code;
        return code === 'binding' || code === 'symlink-escape';
      });
      assert.throws(() => f.source.isCurrent(), { code });
      assert.throws(() => f.source.read(), { code });
    });
  }
  await t.test('valid replacement retires the cached physical identity', sub => {
    const f = admittedStore(sub);
    f.start('owner-first');
    const before = f.source.read();
    const file = f.writer.file;
    renameSync(file, `${file}.original`);
    copyFileSync(`${file}.original`, file);
    const fresh = new Store(file, { readOnly: true });
    try {
      assert.equal(f.source.isCurrent(), false);
      const after = f.source.read();
      assert.notEqual(after.scope?.bindingGeneration, before.scope?.bindingGeneration);
      assert.equal(after.scope?.storeId, fresh.list().storeId);
      assert.deepEqual(after.marks, before.marks);
    } finally { fresh.close(); }
  });
});

test('201 committed sessions coalesce through the SDK at 60 changed writes/rolling minute and 200 held', async t => {
  const manifest = parseManifestJson(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
  assert.ok(manifest.ok);
  assert.equal(manifest.manifest.contributes.marks, true, 'assert the shipped manifest, not a synthesized opt-in');
  const moduleFile = process.env.AGENT_PROGRESS_HOST_MODULE;
  if (!moduleFile) return t.skip(`supply the isolated web ${MINIMUM_HOST} host module for the SDK-boundary assertion`);
  t.mock.timers.enable({ apis: ['Date'], now: MARK_TIME });
  const f = admittedStore(t);
  for (const row of MARK_OVER_CAP) f.start(row.target.sessionId, row.state === 'needs-you');
  const hostPath = path.dirname(moduleFile);
  const manifestPath = findPackageJSON(pathToFileURL(moduleFile).href, import.meta.url);
  assert.ok(manifestPath);
  const hostPackage = JSON.parse(readFileSync(manifestPath, 'utf8'));
  assert.equal(hostPackage.version, expectedHost());
  const [{ createGuestMarks }, { createServiceHostApi }] = await Promise.all([
    import(pathToFileURL(path.join(hostPath, 'marks.js')).href),
    import(pathToFileURL(path.join(hostPath, 'service-host-api.js')).href),
  ]);
  let token = 'synthetic-live';
  const guest = { ...manifest.manifest.contributes, id: 'fixture-progress', enabled: true,
    capabilityGrants: requestedGuestCapabilities(manifest.manifest.contributes) };
  const guestIdOfToken = (candidate: string) => candidate === token ? guest.id : null;
  const registry = createGuestMarks({ guestIdOfToken });
  let now = MARK_TIME;
  const callback = createServiceHostApi({ listGuests: async () => [guest], marks: registry, guestIdOfToken, now: () => now });
  const calls: Array<{ session: string; set: boolean; status: number }> = [];
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    const bearer = new Headers(init.headers).get('Authorization')?.slice(7);
    const body = JSON.parse(String(init.body));
    assert.equal(body.method, 'marks.set');
    assert.deepEqual(Object.keys(body.input.target), ['sessionId']);
    const reply = await callback.serve({ bearer, body });
    calls.push({ session: body.input.target.sessionId, set: !!body.input.mark, status: reply.status });
    return Response.json(reply.body, { status: reply.status });
  });
  const client = () => createServiceHost({ env: { OPENCHAMBER_HOST_CALLBACK_URL: 'https://fixture.example.invalid', OPENCHAMBER_SERVICE_TOKEN: token } });
  const publisher = new SessionPlanMarkPublisher(f.source, client(), () => now);
  await publisher.reconcile();
  assert.equal(calls.length, LIMITS.changes);
  assert.equal(calls[0]?.session, 'owner-urgent');
  now += LIMITS.changeWindowMs - 1;
  await publisher.reconcile();
  assert.equal(calls.length, LIMITS.changes);
  f.finish('owner-urgent');
  now++;
  await publisher.reconcile();
  assert.deepEqual(calls[LIMITS.changes], { session: 'owner-urgent', set: false, status: 200 });
  assert.equal(calls.length, 120);
  now += LIMITS.changeWindowMs;
  await publisher.reconcile();
  assert.equal(calls.length, 180);
  now += LIMITS.changeWindowMs;
  await publisher.reconcile();
  assert.equal(calls.length, 202, 'exactly 201 desired sets over time, one obsolete removal, no redundant writes');
  assert.ok(calls.every(c => c.status === 200));
  assert.equal(registry.list(guest.id).length, LIMITS.targets);
  assert.ok(registry.list(guest.id).some((m: { target: { sessionId: string } }) => m.target.sessionId === 'owner-199'));
  await publisher.reconcile();
  assert.equal(calls.length, 202);
  publisher.stop();
  assert.equal(calls.length, 202, 'publisher does not send clears during process stop');
  token = 'synthetic-restarted';
  assert.equal(registry.list(guest.id).length, 0, 'host token retirement owns removal');
  t.diagnostic('201 candidate sessions; 202 callbacks in batches 60, 60, 60, 22; maximum 200 held; no refused or duplicate calls');
});
