// Setup's Storage part without a browser: what it asks for, when, and what it does with odd answers.
// Keyboard, layout and the real service: storage-care-qa.ts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bytesText, parseStorageRead } from '../../ui/shared/storage-care.ts';
import { nodes, paintSetup, texts } from './setup-render-harness.ts';

const NAME = 'cleanup-backup-00000000-0000-4000-8000-000000000001.sqlite';
const READ = { storeId: 'store', bytes: 184_000_000, reclaimableBytes: 92_000_000, backups: [{ name: NAME, bytes: 5_000_000, createdAt: '2026-10-01T10:00:00.000Z' }], compaction: { state: 'idle' } as object };
const SETUP = { separateLifecycle: false, reportingIdentity: { storeId: 'store', sourceId: 'source', verified: true },
  delivery: { kind: 'managed', revision: 1, configuration: 'configured', migration: 'none', mode: 'unknown', observation: 'matching', expectedVersion: null } };
const settle = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };

function open(answer: (request: any) => unknown, health: object = { storageCare: 1 }) {
  const requests: any[] = [];
  const setup = paintSetup(SETUP, 'en', {
    health, holdSetup: (run: () => unknown) => run(),
    service: (current: () => boolean) => ({ serviceRequest: async (request: any) => {
      if (!current()) throw new Error('retired');
      requests.push(request); const body = await answer(request);
      if (body instanceof Error) throw body;
      if ((body as any).status) return { status: (body as any).status, body: JSON.stringify((body as any).body) };
      return { status: 200, body: JSON.stringify(body) };
    } }),
  });
  const shown = () => { const box = setup.paint().hook('setup-storage'); return box ? texts(box).join(' ') : null; };
  const press = (id: string) => setup.paint().querySelector(`[data-testid="${id}"] button`)!.click();
  return { requests, shown, press, setup };
}

test('the size is asked for once per visit, and not at all from a service without the feature', async () => {
  const f = open(() => READ); await settle();
  assert.match(f.shown()!, /takes up 184 MB\. 92 MB of it can be freed\./); f.shown();
  assert.deepEqual(f.requests, [{ method: 'GET', path: '/v1/setup/storage' }]);
  f.setup.exports.retireSetupSteps(); f.shown(); await settle();
  assert.equal(f.requests.length, 2, 'a new visit reads again');
  const old = open(() => READ, {}); await settle();
  assert.equal(old.shown(), null); assert.deepEqual(old.requests, []);
});

test('nothing is sent before the confirmation, and then exactly the shown backup or Store', async () => {
  const f = open(q => q.method === 'POST' && q.path.endsWith('compact') ? { ...READ, bytes: 92_000_000, reclaimableBytes: 0, compaction: { state: 'done', before: 184_000_000, after: 92_000_000 } } : READ); await settle();
  f.press(`storage-remove-${NAME}`); assert.match(f.shown()!, /cannot be undone/);
  f.press('storage-cancel'); f.press('storage-compact'); assert.match(f.shown()!, /All plans, revisions and documents are kept\./);
  assert.equal(f.requests.length, 1);
  f.press('storage-confirm'); await settle();
  assert.deepEqual(JSON.parse(f.requests[1].body), { storeId: 'store', confirmed: true });
  assert.match(f.shown()!, /Done\. 92 MB freed; the database now takes up 92 MB\./);
  f.press(`storage-remove-${NAME}`); f.press('storage-confirm'); await settle();
  assert.deepEqual([f.requests[2].path, JSON.parse(f.requests[2].body)], ['/v1/setup/remove-backups', { storeId: 'store', names: [NAME], confirmed: true }]);
});

test('an unanswered compaction is read again and never sent twice', async () => {
  let down = false;
  const f = open(() => down ? new Error('timeout') : READ); await settle();
  down = true; f.press('storage-compact'); f.press('storage-confirm');
  for (let i = 0; i < 6; i++) { await settle(); f.setup.page.advance(500); }
  await settle();
  assert.equal(f.requests.filter(q => q.method === 'POST').length, 1);
  assert.match(f.shown()!, /not known.*your history is kept/);
});

test('a service that is busy or starts again during a compaction is never read as a refusal', async () => {
  const busy = { status: 503, body: { error: 'busy' } }, running = { ...READ, compaction: { state: 'running', phase: 'compacting' } }, done = { ...READ, compaction: { state: 'done', before: 184_000_000, after: 92_000_000 } };
  for (const [answers, words] of [
    [[running, busy, done], /Done\./], [[running, busy, busy, busy, busy], /either as before or already compacted/],
    [[running, READ], /either as before or already compacted/], [[new Error('lost'), READ], /either as before or already compacted/],
    [[{ ...READ, compaction: { state: 'unknown' } }], /either as before or already compacted/], [[busy], /in use\. Nothing was changed/],
    [[{ status: 502, body: { error: 'bad-gateway' } }, done], /Done\./],
  ] as [any[], RegExp][]) {
    const queue: any[] = [READ, ...answers], f = open(() => queue.shift() ?? READ); await settle();
    f.press('storage-compact'); f.press('storage-confirm');
    for (let i = 0; i < answers.length; i++) { await settle(); f.setup.page.advance(500); }
    await settle();
    assert.match(f.shown()!, words, JSON.stringify(answers));
    assert.equal(f.requests.filter(q => q.method === 'POST').length, 1);
  }
  // The result of an earlier compaction is not taken for this one, whose request was lost.
  const queue: any[] = [done, new Error('lost'), done], f = open(() => queue.shift()); await settle();
  f.press('storage-compact'); f.press('storage-confirm'); await settle(); f.setup.page.advance(500); await settle();
  assert.match(f.shown()!, /either as before or already compacted/);
});

test('a removal says what is true for each backup', async () => {
  const second = { ...READ.backups[0], name: NAME.replace('0001.', '0002.') }, two = { ...READ, backups: [READ.backups[0], second] };
  for (const [answers, words] of [
    [[{ ...READ, backups: [second] }], /Not every backup could be removed\. The list shows what is left\./], [[{ ...READ, backups: [] }], /2 backups were removed/],
    [[new Error('lost'), { ...READ, backups: [] }], /2 backups were removed/], [[new Error('lost'), two], /Not every backup/],
    [[new Error('lost'), new Error('lost')], /not known.*Some may have been removed/], [[{ status: 409, body: { error: 'conflict' } }, two], /Nothing was removed/],
  ] as [any[], RegExp][]) {
    const queue: any[] = [two, ...answers], f = open(() => queue.shift()); await settle();
    f.press('storage-remove-all'); f.press('storage-confirm'); await settle();
    assert.match(f.shown()!, words, JSON.stringify(answers));
  }
});

test('an answer for another Store or an ended visit changes nothing', async () => {
  const other = open(() => ({ ...READ, storeId: 'another' })); await settle();
  assert.match(other.shown()!, /could not be read/); assert.doesNotMatch(other.shown()!, /184/);
  let reply = (_: unknown) => {};
  const f = open(q => q.method === 'POST' ? new Promise(resolve => { reply = resolve; }) : READ); await settle();
  f.press('storage-compact'); f.press('storage-confirm'); await settle();
  assert.match(f.shown()!, /Compacting/);
  f.setup.exports.retireSetupSteps(); reply({ ...READ, compaction: { state: 'done', before: 2, after: 1 } }); await settle();
  assert.doesNotMatch(f.shown()!, /Done|Compacting/);
});

test('refusals say why', async () => {
  for (const [code, words] of [['corrupt', /left exactly as it was/], ['space', /About 1\.2 GB must be free/], ['permission', /permissions of the progress folder/], ['busy', /in use/], ['schema', /cannot be compacted/]] as const) {
    const f = open(q => q.method === 'POST' ? { ...READ, compaction: { state: 'refused', code, ...(code === 'space' ? { neededBytes: 1_200_000_000 } : {}) } } : READ); await settle();
    f.press('storage-compact'); f.press('storage-confirm'); await settle();
    assert.match(f.shown()!, words, code);
    assert.equal(nodes(f.setup.paint()).find(n => n.dataset.testid === 'storage-status')!.className, 'ap-doc-warn');
  }
});

test('only complete readings of the contract are accepted, and sizes follow the language', () => {
  assert.deepEqual(parseStorageRead(JSON.stringify(READ)), READ);
  for (const bad of [{ bytes: -1 }, { storeId: '' }, { backups: [{ ...READ.backups[0], name: '../progress.sqlite' }] }, { backups: [{ ...READ.backups[0], createdAt: 'x' }] }, { compaction: { state: 'refused', code: 'made-up' } }, { compaction: null }])
    assert.equal(parseStorageRead(JSON.stringify({ ...READ, ...bad })), null, JSON.stringify(bad));
  assert.equal(parseStorageRead('{'), null);
  assert.deepEqual([0, 999, 4096, 1_250_000, 184_000_000, 2_000_000_000_000].map(n => bytesText(n, 'en')), ['0 byte', '999 byte', '4.1 kB', '1.3 MB', '184 MB', '2 TB']);
  assert.equal(bytesText(1_250_000, 'ru').replace(/\s/g, ' '), '1,3 МБ');
});
