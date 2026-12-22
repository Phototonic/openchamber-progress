import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as delay } from 'node:timers/promises';
import plugin from '../../plugin/index.ts';
import { createProgressServer } from '../../service/server.ts';
import { SetupController } from '../../service/setup-controller.ts';
import { acquireWriterSlots } from '../../service/writer-fence.ts';
import { writerTarget } from '../../shared/platform.ts';
import type { StorageRead } from '../../shared/storage-care.ts';
import { Store } from '../../shared/store.ts';
import { readList, setupCall, type ServiceHost } from '../../ui/shared/source.ts';
import { hookedHost } from '../fixtures/companion-host.ts';
import { contents, killAt, readings, storageFixture } from '../fixtures/storage-care.ts';
import { holdStoreCommit } from '../fixtures/store-contention.ts';

async function serve(env: NodeJS.ProcessEnv, t: TestContext) {
  const setup = new SetupController({ env }, () => { throw new Error('unused'); });
  const server = createProgressServer(undefined, 'fixture-only', undefined, setup);
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(async () => { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); setup.close(); });
  const url = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const send = async (method: string, route: string, body?: unknown) => {
    const reply = await fetch(url + route, { method, headers: { authorization: 'Bearer fixture-only', 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }) });
    return { status: reply.status, body: await reply.json() as any };
  };
  const host: ServiceHost = { serviceRequest: async q => {
    const reply = await send(q.method, q.path + (q.query ? `?${new URLSearchParams(q.query as Record<string, string>)}` : ''), q.body);
    return { status: reply.status, body: JSON.stringify(reply.body) } as Awaited<ReturnType<ServiceHost['serviceRequest']>>;
  } };
  const read = async () => (await send('GET', '/v1/setup/storage')).body as StorageRead;
  return { setup, send, host, read, async settled() {
    for (const end = Date.now() + 30_000; Date.now() < end; await delay(20)) { const r = await read(); if (r.compaction.state !== 'running') return r; }
    throw new Error('compaction did not settle');
  } };
}
function fixture(t: TestContext, documents?: number) {
  fs.mkdirSync('/tmp/opencode', { recursive: true });
  const root = fs.mkdtempSync('/tmp/opencode/storage-service-');
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return storageFixture(root, documents);
}
const open = <T>(file: string, run: (db: DatabaseSync) => T): T => { const db = new DatabaseSync(file); try { return run(db); } finally { db.close(); } };
function useEnvironment(t: TestContext, env: NodeJS.ProcessEnv) {
  for (const [key, value] of Object.entries({ ...env, OPENCODE_DB: undefined, OPENCODE_CONFIG_DIR: undefined })) {
    const saved = process.env[key];
    t.after(() => { if (saved === undefined) delete process.env[key]; else process.env[key] = saved; });
    if (value === undefined) delete process.env[key]; else process.env[key] = value;
  }
}

test('Setup reads the size, compacts and reports what was freed; every plan stays', async t => {
  const f = fixture(t), before = open(f.database, contents), pages = readings(f), s = await serve(f.env, t);
  assert.equal((await s.send('GET', '/v1/plans')).status, 200);
  assert.equal((await s.send('GET', '/health')).body.storageCare, 1);
  const first = await s.read();
  assert.equal(first.storeId, f.storeId); assert.equal(first.bytes, fs.lstatSync(f.database).size);
  assert.ok(first.reclaimableBytes > first.bytes / 4); assert.deepEqual(first.compaction, { state: 'idle' });
  // A second window joins the run, and a Setup read of another window waits for it.
  const [a, b, status] = await Promise.all([s.send('POST', '/v1/setup/compact', { storeId: f.storeId, confirmed: true }),
    s.send('POST', '/v1/setup/compact', { storeId: f.storeId, confirmed: true }), delay(20).then(() => s.send('GET', '/v1/setup'))]);
  assert.equal(status.status, 200); assert.equal(status.body.verified, true); assert.deepEqual(status.body.diagnostics, []);
  for (const reply of [a, b]) {
    assert.equal(reply.status, 200, JSON.stringify(reply.body));
    assert.deepEqual(reply.body.compaction, { state: 'done', before: first.bytes, after: fs.lstatSync(f.database).size });
    assert.equal(reply.body.reclaimableBytes, 0);
  }
  assert.deepEqual(open(f.database, contents), before);
  assert.equal(readings(f, pages.cursors).text, pages.text);
});

test('while the Store is rewritten the service answers busy at once and stays responsive', async t => {
  const f = fixture(t), s = await serve(f.env, t);
  await s.read();
  // Only the state of a running rewrite; the lock itself is covered below.
  let finish = () => {};
  Object.assign(s.setup.storage as any, { compaction: { state: 'running', phase: 'compacting' }, running: new Promise<void>(resolve => { finish = resolve; }) });
  const started = performance.now();
  const [health, plans, storage] = await Promise.all([s.send('GET', '/health').then(r => ({ ...r, ms: performance.now() - started })), s.send('GET', '/v1/plans'), s.send('GET', '/v1/setup/storage')]);
  assert.ok(health.ms < 500, 'health does not wait');
  assert.equal(plans.status, 503); assert.deepEqual(plans.body, { error: 'busy' });
  assert.equal(storage.status, 200); assert.equal(storage.body.compaction.phase, 'compacting');
  assert.deepEqual((await s.send('POST', '/v1/setup/remove-backups', { storeId: f.storeId, confirmed: true, names: storage.body.backups.map((b: any) => b.name) })).body, { error: 'busy' });
  Object.assign(s.setup.storage as any, { compaction: { state: 'idle' }, running: undefined }); finish();
  assert.equal((await s.send('GET', '/v1/plans')).status, 200);
});

test('reports during a compaction are recorded or answered busy, and the identical retry lands', async t => {
  const f = fixture(t, 220), s = await serve(f.env, t);
  useEnvironment(t, f.env);
  const host = hookedHost(`${f.root}/project`), dispose = await (plugin as any).setup(host.ctx);
  t.after(() => dispose());
  assert.equal((await host.report({ op: 'start', plan: 'P-during', oid: 'start', rev: 0, title: 'Synthetic', items: [{ id: 'a', title: 'Task', kind: 'task' }] })).rev, 1);
  let done = false, rev = 1, busy = 0;
  const compacting = s.send('POST', '/v1/setup/compact', { storeId: f.storeId, confirmed: true }).finally(() => { done = true; });
  while (!done || rev < 5) {
    const input = { op: 'change', plan: 'P-during', oid: `change-${rev}`, rev, changes: [{ id: 'a', status: rev % 2 ? 'working' : 'pending' }] };
    const reply = await host.report(input);
    if (reply.error) { assert.deepEqual(reply, { error: 'busy' }); busy++; } else assert.equal(reply.rev, ++rev);
    await delay(1);
  }
  t.diagnostic(JSON.stringify({ accepted: rev, busy }));
  // A report that holds the store as the request arrives refuses it at once; one that comes later, during the run.
  const { status, body } = await compacting;
  assert.ok(status === 503 ? body.error === 'busy' : body.compaction?.state === 'done' || body.compaction?.code === 'busy', JSON.stringify({ status, body }));
  open(f.database, db => {
    assert.equal(db.prepare("SELECT revision FROM plans WHERE id='P-during'").get()!.revision, rev);
    assert.equal(db.prepare("SELECT count(*) AS n FROM revisions WHERE plan='P-during'").get()!.n, rev);
    assert.equal(db.prepare('PRAGMA integrity_check').get()!.integrity_check, 'ok');
  });
  // The lock itself, held for longer than any wait: refused, nothing written, then accepted unchanged.
  const release = holdStoreCommit(f.database), late = { op: 'change', plan: 'P-during', oid: 'late', rev, changes: [{ id: 'a', status: 'done' }] };
  try {
    assert.deepEqual(await host.report(late), { error: 'busy' });
    const refused = await s.send('POST', '/v1/setup/compact', { storeId: f.storeId, confirmed: true });
    assert.deepEqual({ status: refused.status, body: refused.body }, { status: 503, body: { error: 'busy' } });
  } finally { release(); }
  assert.equal((await host.report(late)).rev, rev + 1);
});

test('after a kill the ordinary start of the service, an open panel and the companion recover by themselves', { skip: process.platform === 'win32' }, async t => {
  const f = fixture(t, 220), saved = `${f.root}/saved.sqlite`, before = open(f.database, contents);
  fs.copyFileSync(f.database, saved);
  const crash = async () => {
    fs.rmSync(`${f.database}-journal`, { force: true }); fs.copyFileSync(saved, f.database);
    const { hot } = await killAt(f.database, f.storeId, seen => seen.journal > 0 && seen.written);
    assert.ok(hot, 'the journal is left behind');
    assert.throws(() => new Store(f.database, { readOnly: true }), { code: 'storage' }, 'a read-only open cannot recover');
  };
  await t.test('a new service, first asked for Setup, then read by a panel', async t => {
    await crash();
    const s = await serve(f.env, t);
    const setup = await s.send('GET', '/v1/setup');
    t.diagnostic(JSON.stringify({ firstSetup: setup.body.diagnostics }));
    const list = await readList(s.host, {});
    assert.ok(list.ok && list.read?.plans.length, JSON.stringify(list).slice(0, 300));
    const after = await setupCall(s.host, null);
    assert.ok(after.ok && after.setup.verified && !after.setup.diagnostics.length);
    assert.deepEqual(open(f.database, contents), before);
  });
  await t.test('an open panel whose service was running all along', async t => {
    const s = await serve(f.env, t);
    assert.ok((await readList(s.host, {})).ok);
    await crash();
    const list = await readList(s.host, {});
    assert.ok(list.ok && list.read?.plans.length);
    assert.deepEqual(open(f.database, contents), before);
  });
  await t.test('a companion that starts', async t => {
    await crash(); useEnvironment(t, f.env);
    const host = hookedHost(`${f.root}/project`), dispose = await (plugin as any).setup(host.ctx);
    try { assert.equal((await host.report({ op: 'read', plan: 'P-live' })).rev, 3); } finally { await dispose(); }
    const now = open(f.database, contents), rows = (c: typeof now) => c.tables.filter(x => ['plans', 'revisions', 'receipts', 'captures', 'contributions'].includes(x.name));
    assert.deepEqual(rows(now), rows(before));
  });
});

test('refused compactions say why, over the wire, and leave the file alone', async t => {
  const f = fixture(t, 20), s = await serve(f.env, t), good = fs.readFileSync(f.database);
  const compact = () => s.send('POST', '/v1/setup/compact', { storeId: f.storeId, confirmed: true });
  const root = open(f.database, db => Number(db.prepare("SELECT rootpage FROM sqlite_master WHERE name='revisions'").get()!.rootpage));
  const fd = fs.openSync(f.database, 'r+'); try { fs.writeSync(fd, Buffer.alloc(200, 0xa5), 0, 200, (root - 1) * 4096); } finally { fs.closeSync(fd); }
  const bytes = fs.readFileSync(f.database);
  assert.deepEqual((await compact()).body.compaction, { state: 'refused', code: 'corrupt' });
  assert.ok(fs.readFileSync(f.database).equals(bytes));
  fs.writeFileSync(f.database, good);
  // Another setup writer holds the slots.
  const release = await acquireWriterSlots(s.setup.writerTargets());
  try { assert.deepEqual((await compact()).body.compaction, { state: 'refused', code: 'busy' }); } finally { await release(); }
  assert.ok(fs.readFileSync(f.database).equals(good));
  assert.equal((await compact()).body.compaction.state, 'done', 'a refusal does not stick');
  for (const [body, status, error] of [[{ storeId: f.storeId }, 400, 'invalid'], [{ storeId: 'other', confirmed: true }, 409, 'conflict'], [{ storeId: f.storeId, confirmed: true, file: '/x' }, 400, 'invalid'], ['{', 400, 'invalid']] as const) {
    const reply = await s.send('POST', '/v1/setup/compact', body); assert.equal(reply.status, status); assert.deepEqual(reply.body, { error });
  }
  assert.equal((await s.send('GET', '/v1/setup/compact')).status, 405);
  assert.equal((await s.send('POST', '/v1/setup/storage', {})).status, 405);
  assert.equal((await s.send('GET', '/v1/setup/storage?x=1')).status, 404);
});

test('only listed clean-up backups can be removed, and only when confirmed', async t => {
  const f = fixture(t, 20), folder = path.dirname(f.database), s = await serve(f.env, t);
  const real = fs.readdirSync(folder).find(name => name.startsWith('cleanup-backup-'))!;
  const name = (n: number) => `cleanup-backup-00000000-0000-4000-8000-00000000000${n}.sqlite`, file = (n: string) => path.join(folder, n);
  const remove = (names: string[], extra: object = { confirmed: true }) => s.send('POST', '/v1/setup/remove-backups', { storeId: f.storeId, names, ...extra });
  for (const n of [1, 2]) fs.writeFileSync(file(name(n)), `synthetic ${n}`, { mode: 0o600 });
  fs.utimesSync(file(name(1)), 1_700_000_000, 1_700_000_000);
  // Things that must never be offered.
  fs.writeFileSync(file('notes.txt'), 'mine'); fs.writeFileSync(file(`${name(1)}.old`), 'mine'); fs.mkdirSync(file(name(3)));
  fs.writeFileSync(`${f.root}/outside`, 'mine');
  if (process.platform !== 'win32') { fs.symlinkSync(`${f.root}/outside`, file(name(4))); fs.linkSync(`${f.root}/outside`, file(name(5))); }
  assert.deepEqual((await remove([name(1)])).body, { error: 'conflict' }, 'nothing was listed yet');
  const listed = (await s.read()).backups;
  assert.deepEqual(listed.map(b => b.name).sort(), [real, name(1), name(2)].sort());
  assert.deepEqual(listed[0], { name: name(1), bytes: 11, createdAt: '2023-11-14T22:13:20.000Z' }, 'the oldest first');
  const files = fs.readdirSync(folder).sort();
  const refused: [string[], object | undefined, string][] = [
    [[name(1)], {}, 'invalid'], [[name(1)], { confirmed: false }, 'invalid'], [[], undefined, 'invalid'], [[name(1), name(1)], undefined, 'invalid'],
    [['notes.txt'], undefined, 'invalid'], [['progress.sqlite'], undefined, 'invalid'], [[`../store/${name(1)}`], undefined, 'invalid'], [[`${name(1)}.old`], undefined, 'invalid'], [[`${name(1)}\n`], undefined, 'invalid'],
    [[name(1), name(3)], undefined, 'conflict'], [[name(1), name(4)], undefined, 'conflict'], [[name(5)], undefined, 'conflict'], [[name(9)], undefined, 'conflict'],
  ];
  for (const [names, extra, error] of refused) assert.deepEqual((await remove(names, extra)).body, { error }, JSON.stringify(names));
  // A file that changed since it was listed is not the file that was confirmed.
  fs.writeFileSync(file(name(2)), 'something else', { mode: 0o600 });
  assert.deepEqual((await remove([name(1), name(2)])).body, { error: 'conflict' });
  assert.deepEqual(fs.readdirSync(folder).sort(), files, 'a refusal removes nothing');
  await s.read();
  assert.deepEqual((await remove([name(1)])).body.backups.map((b: any) => b.name).sort(), [real, name(2)].sort());
  if (process.platform !== 'win32' && process.getuid!() !== 0) {
    const unlink = fs.lstatSync(folder).mode;
    fs.chmodSync(folder, 0o500);
    try { assert.equal((await remove([name(2)])).status, 503); } finally { fs.chmodSync(folder, unlink); }
    assert.ok(fs.existsSync(file(name(2))));
  }
  assert.deepEqual((await remove([real, name(2)])).body.backups, []);
  assert.deepEqual(fs.readdirSync(folder).sort(), files.filter(n => ![real, name(1), name(2)].includes(n)));
  assert.equal(fs.readFileSync(`${f.root}/outside`, 'utf8'), 'mine');
  assert.equal((await s.send('GET', '/v1/plans')).status, 200);
});

/** Another process takes the lock just before the `at`th admission of the service from now on. */
function lockAt(setup: SetupController, database: string, at: number) {
  const admit = setup.currentForRequest.bind(setup); let n = 0, holder: DatabaseSync | undefined;
  setup.currentForRequest = async () => { if (++n === at) { holder = new DatabaseSync(database); holder.exec('BEGIN EXCLUSIVE'); } return admit(); };
  return () => { setup.currentForRequest = admit; assert.ok(holder, 'the lock was taken'); holder.exec('ROLLBACK'); holder.close(); };
}
test('what was done is reported as done, also when the Store cannot be read again afterwards', async t => {
  const f = fixture(t, 20), folder = path.dirname(f.database), s = await serve(f.env, t);
  const first = await s.read();
  let release = lockAt(s.setup, f.database, 2);
  const compacted = await s.send('POST', '/v1/setup/compact', { storeId: f.storeId, confirmed: true }); release();
  const bytes = fs.lstatSync(f.database).size;
  assert.equal(compacted.status, 200, JSON.stringify(compacted.body));
  assert.deepEqual(compacted.body, { ...first, bytes, reclaimableBytes: 0, compaction: { state: 'done', before: first.bytes, after: bytes } });
  release = lockAt(s.setup, f.database, 2);
  const removed = await s.send('POST', '/v1/setup/remove-backups', { storeId: f.storeId, names: first.backups.map(b => b.name), confirmed: true }); release();
  assert.equal(removed.status, 200, JSON.stringify(removed.body)); assert.deepEqual(removed.body.backups, []);
  assert.equal(fs.readdirSync(folder).some(name => name.startsWith('cleanup-backup-')), false);
  // A reading that only meets a lock answers with the last one.
  release = lockAt(s.setup, f.database, 1); const again = await s.send('GET', '/v1/setup/storage'); release();
  assert.deepEqual(again.body, removed.body);

  // Two of three go, then the system refuses: the reply lists what is left.
  const names = [1, 2, 3].map(n => `cleanup-backup-00000000-0000-4000-8000-00000000000${n}.sqlite`);
  for (const name of names) fs.writeFileSync(`${folder}/${name}`, 'synthetic', { mode: 0o600 });
  await s.read();
  const unlink = fs.unlinkSync, mock = t.mock.method(fs, 'unlinkSync', (file: fs.PathLike) => { if (String(file).endsWith(names[2]!)) throw Object.assign(new Error('refused'), { code: 'EPERM' }); unlink(file); });
  syncBuiltinESMExports();
  let partial, none;
  try {
    partial = await s.send('POST', '/v1/setup/remove-backups', { storeId: f.storeId, names, confirmed: true });
    none = await s.send('POST', '/v1/setup/remove-backups', { storeId: f.storeId, names: [names[2]], confirmed: true });
  } finally { mock.mock.restore(); syncBuiltinESMExports(); }
  assert.equal(partial.status, 200); assert.deepEqual(partial.body.backups.map((b: any) => b.name), [names[2]]);
  assert.deepEqual([none.status, none.body], [503, { error: 'permission' }], 'nothing was removed');
});

test('Setup answers busy during a long compaction and health stays ready', async t => {
  const f = fixture(t, 14), s = await serve(f.env, t);
  assert.equal((await s.send('GET', '/v1/plans')).status, 200);
  const release = await acquireWriterSlots(s.setup.writerTargets()); // As the running compaction does.
  let finish = () => {};
  Object.assign(s.setup.storage as any, { compaction: { state: 'running', phase: 'compacting' }, running: new Promise<void>(resolve => { finish = resolve; }) });
  try {
    assert.deepEqual(await s.send('GET', '/v1/setup'), { status: 503, body: { error: 'busy' } });
    const health = (await s.send('GET', '/health')).body;
    assert.equal(health.ready, true); assert.equal(health.storageCare, 1);
  } finally { Object.assign(s.setup.storage as any, { compaction: { state: 'idle' }, running: undefined }); finish(); await release(); }
});

test('the worker compacts only the Store whose writer slot is held', async t => {
  const f = fixture(t, 14), s = await serve(f.env, t), bytes = fs.readFileSync(f.database);
  await s.read();
  t.mock.method(s.setup, 'writerTargets', () => [writerTarget('store', `${f.root}/another`)]);
  assert.deepEqual((await s.send('POST', '/v1/setup/compact', { storeId: f.storeId, confirmed: true })).body.compaction, { state: 'refused', code: 'binding' });
  assert.ok(fs.readFileSync(f.database).equals(bytes));
});
