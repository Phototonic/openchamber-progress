import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';
import { captureDocument } from '../../plugin/document.ts';
import { SessionPlanMarkSource } from '../../service/session-plan-mark-source.ts';
import { SetupController } from '../../service/setup-controller.ts';
import { createFresh } from '../../shared/store-open.ts';
import { Store } from '../../shared/store.ts';
import { createFixtureBinding } from '../fixtures/managed.ts';
import { STORE_PATHS } from '../fixtures/store-lock-paths.ts';

const PATHS = new URL('../fixtures/store-lock-paths.ts', import.meta.url);
const REPOSITORY = fileURLToPath(new URL('../../', import.meta.url));

function fixture(t: TestContext) {
  fs.mkdirSync('/tmp/opencode', { recursive: true });
  const root = fs.mkdtempSync('/tmp/opencode/store-locks-');
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const { env, binding } = createFixtureBinding(root);
  return { root, env, database: binding.database };
}
/** Asks a separate process for a lock. */
function contend(database: string, sql: string) {
  const run = spawnSync(process.execPath, ['--no-warnings', '--experimental-strip-types', fileURLToPath(PATHS), 'store-lock-contend', database, sql], { encoding: 'utf8', timeout: 20_000 });
  assert.equal(run.status, 0, run.stderr);
  return run.stdout.trim();
}
function inThread(name: string, run: { env: NodeJS.ProcessEnv; database: string }) {
  return new Promise<void>((resolve, reject) => {
    const worker = new Worker(PATHS, { workerData: { kind: 'store-lock-path', name, run }, execArgv: ['--no-warnings', '--experimental-strip-types'] });
    let done = false;
    worker.on('message', () => { done = true; });
    worker.on('error', reject);
    worker.on('exit', () => done ? resolve() : reject(new Error(`${name} did not finish`)));
  });
}
const TRANSACTIONS = {
  write: { hold: 'BEGIN IMMEDIATE; UPDATE meta SET enabled=enabled', want: 'BEGIN IMMEDIATE' },
  read: { hold: 'BEGIN; SELECT count(*) FROM plans', want: 'BEGIN EXCLUSIVE' },
} as const;

for (const [kind, { hold, want }] of Object.entries(TRANSACTIONS)) {
  test(`an open ${kind} transaction keeps its lock while another thread takes every path to the Store`, async t => {
    const f = fixture(t), store = new Store(f.database);
    try {
      assert.equal(contend(f.database, want), 'taken', 'nothing holds the Store yet');
      store.db.exec(hold);
      assert.equal(contend(f.database, want), 'refused');
      for (const name of Object.keys(STORE_PATHS)) {
        await inThread(name, f);
        assert.equal(contend(f.database, want), 'refused', `${name} dropped the lock of an open transaction`);
      }
      if (process.platform !== 'win32') {
        await inThread('raw open', f);
        assert.equal(contend(f.database, want), 'taken', 'this check must notice a dropped lock');
      }
      store.db.exec('ROLLBACK');
    } finally { store.close(); }
  });
}

test('creating a Store holds no descriptor that could drop the locks of its first connection', t => {
  const f = fixture(t), file = path.join(f.root, 'store', 'new', 'progress.sqlite');
  fs.mkdirSync(path.dirname(file), { mode: 0o700 });
  const store = createFresh(file, { storeId: 'fresh-store', validate() {} }, fresh => {
    const opened = new Store(file, {}, fresh);
    opened.db.exec(TRANSACTIONS.write.hold);
    return opened;
  });
  try { assert.equal(contend(file, 'BEGIN IMMEDIATE'), 'refused'); } finally { store.close(); }
});

// The refusals keep their public codes, and a refused file keeps its bytes.
const overwrite = (file: string, text: string) => { const fd = fs.openSync(file, 'r+'); try { fs.writeSync(fd, text, 0); } finally { fs.closeSync(fd); } };
const DAMAGE: [string, string, (file: string) => void][] = [
  ['a garbage file', 'corrupt', file => fs.writeFileSync(file, 'not a database. '.repeat(512))],
  ['an overwritten header', 'corrupt', file => overwrite(file, 'Not a database!!')],
  ['an empty file', 'corrupt', file => fs.truncateSync(file, 0)],
  ['a file cut inside the header', 'corrupt', file => fs.truncateSync(file, 10)],
  ['a file cut after the header', 'corrupt', file => fs.truncateSync(file, 100)],
  ['a hard-linked file', 'binding', file => fs.linkSync(file, `${file}.alias`)],
  ...(process.platform === 'win32' ? [] : [['a readable-by-others file', 'binding', (file: string) => fs.chmodSync(file, 0o644)]] as [string, string, (file: string) => void][]),
];
for (const [name, code, damage] of DAMAGE) {
  test(`${name} is refused as ${code} by fresh opens and a cached connection`, t => {
    const f = fixture(t), setup = new SetupController({ env: f.env }, () => { throw new Error('unused'); });
    const cached = new SessionPlanMarkSource(() => setup.readManagedSelection());
    try {
      assert.ok(cached.read().scope && cached.isCurrent(), 'the connection is cached');
      damage(f.database);
      const bytes = fs.readFileSync(f.database);
      assert.throws(() => cached.isCurrent(), { code });
      assert.throws(() => cached.read(), { code });
      for (const options of [{}, { readOnly: true }, { create: true }]) assert.throws(() => new Store(f.database, options), { code });
      assert.ok(fs.readFileSync(f.database).equals(bytes), 'a refused file is left as it was');
      assert.deepEqual(fs.readdirSync(path.dirname(f.database)).filter(file => /-(journal|wal|shm)$/.test(file)), []);
    } finally { cached.close(); setup.close(); }
  });
}

test('a header overwritten in place is found although the page cache of an open connection hides it', t => {
  const f = fixture(t), store = new Store(f.database);
  try {
    assert.equal(store.list().data.length, 0);
    overwrite(f.database, 'Not a database!!');
    assert.equal(store.list().data.length, 0, 'the open connection itself cannot tell');
    assert.throws(() => new Store(f.database, { readOnly: true }), { code: 'corrupt' });
  } finally { store.close(); }
});

test('a damaged header is refused before SQLite can replay a journal left beside it', t => {
  const f = fixture(t), journal = `${f.database}-journal`, writer = new DatabaseSync(f.database);
  let left: Buffer;
  try {
    writer.exec('PRAGMA cache_size=1; BEGIN IMMEDIATE');
    const insert = writer.prepare('INSERT INTO sessions VALUES(?,?,?)');
    for (let i = 0; i < 400; i++) insert.run('fixture-source', `s${i}`, JSON.stringify({ pad: 'x'.repeat(400) }));
    left = fs.readFileSync(journal);
    writer.exec('ROLLBACK');
  } finally { writer.close(); }
  assert.ok(left.some(byte => byte !== 0), 'the spilled journal has content');
  fs.writeFileSync(journal, left, { mode: 0o600 });
  overwrite(f.database, 'Not a database!!');
  const before = fs.readFileSync(f.database);
  assert.throws(() => new Store(f.database), { code: 'corrupt' });
  assert.ok(fs.readFileSync(f.database).equals(before));
  assert.ok(fs.readFileSync(journal).equals(left));
});

test('a Store replaced between admission and the SQLite open is refused before use', t => {
  for (const readOnly of [false, true]) {
    const f = fixture(t), { lstatSync } = fs, { prepare } = DatabaseSync.prototype;
    let looks = 0, reads = 0;
    const lstat = t.mock.method(fs, 'lstatSync', ((file, options) => {
      const stat = lstatSync(file, options);
      // Admission looks at the database twice, before and after its header check. Replace it right after that.
      if (file === f.database && ++looks === 2) {
        fs.renameSync(f.database, `${f.database}.admitted`);
        fs.copyFileSync(`${f.database}.admitted`, f.database);
      }
      return stat;
    }) as typeof lstatSync);
    const statement = t.mock.method(DatabaseSync.prototype, 'prepare', function (this: DatabaseSync, sql: string) {
      if (looks >= 2) reads++;
      return prepare.call(this, sql);
    });
    syncBuiltinESMExports();
    try { assert.throws(() => new Store(f.database, { readOnly }), { code: 'binding' }); }
    finally { lstat.mock.restore(); statement.mock.restore(); syncBuiltinESMExports(); }
    assert.ok(fs.existsSync(`${f.database}.admitted`), 'the Store was replaced');
    assert.equal(reads, 0, 'the replacement was not read');
  }
});

test('a Store is never read as a plan document', async t => {
  if (process.platform === 'darwin') return t.skip('document capture is unavailable here');
  const f = fixture(t), link = path.join(f.root, 'plan.md');
  fs.symlinkSync(f.database, link);
  for (const file of process.platform === 'win32' ? [f.database] : [f.database, link])
    assert.equal((await captureDocument(file, f.root, async () => {})).state, 'non-text');
});

/** Source files allowed to open files by path, outside SQLite. None of them may name a Store file.
 * Before adding one, read "Opening Store files" in docs/backend.md. */
const FILE_READERS = [
  'plugin/document.ts', 'plugin/index.ts',
  'service/beads-copy.ts', 'service/main.ts', 'service/openspec-root.ts', 'service/setup-controller.ts', 'service/turn-observations.ts', 'service/writer-fence.ts',
  'setup/cli.ts', 'setup/lifecycle.ts', 'setup/managed-inspection.ts', 'setup/managed-migration.ts', 'setup/managed-observation.ts',
  'setup/managed-step-effects.ts', 'setup/managed-volume-identity-linux.ts',
  'shared/binding.ts', 'shared/cleanup.ts', 'shared/managed-binding.ts', 'shared/platform.ts', 'shared/store-open.ts',
];
const OPENS = /(?<![\w.])(?:(?:fs|fsp|promises)\.)?((?:open|readFile|writeFile|appendFile|copyFile|cp|truncate)(?:Sync)?|openAsBlob|createReadStream|createWriteStream|syncFile)\s*\(/g;

test('no source opens a Store file outside SQLite', () => {
  const found = new Set<string>(), direct: string[] = [];
  for (const folder of ['shared', 'service', 'setup', 'plugin', 'background']) {
    for (const name of fs.readdirSync(path.join(REPOSITORY, folder), { recursive: true, encoding: 'utf8' })) {
      if (!name.endsWith('.ts')) continue;
      const file = `${folder}/${name.replaceAll('\\', '/')}`, text = fs.readFileSync(path.join(REPOSITORY, file), 'utf8');
      const fromNode = /from 'node:fs(?:\/promises)?'|from '[./]*platform\.ts'/.test(text);
      for (const call of fromNode ? text.matchAll(OPENS) : []) {
        const before = text.slice(0, call.index);
        if (/(?:function|async|override)\s+$/.test(before)) continue; // A definition of that name, not a call.
        found.add(file);
        const rest = text.slice(call.index + call[0].length), argument = rest.slice(0, rest.search(/[;\n]/));
        if (/database|sqlite|sidecar|journal\b.*suffix|store\.file/i.test(argument)) direct.push(`${file}: ${call[0]}${argument}`);
      }
    }
  }
  assert.deepEqual(direct, [], 'opening a Store file drops the locks of this process');
  assert.deepEqual([...found].filter(file => !FILE_READERS.includes(file)), [], 'a new file reader must not be able to reach a Store file');
  // The one exception: reserving a new Store, before any connection to it exists.
  const opening = fs.readFileSync(path.join(REPOSITORY, 'shared/store-open.ts'), 'utf8');
  assert.deepEqual([...opening.matchAll(OPENS)].map(call => opening.slice(call.index).split(';', 1)[0]).filter(call => call.startsWith('open') && call.includes('Sync')),
    ["openSync(file,'wx',0o600)"]);
});
