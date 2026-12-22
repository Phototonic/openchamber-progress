import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { CompactionUnknown, compactStore, sqliteTemporaryFolder, storeSize } from '../../service/compact-store.ts';
import { Store } from '../../shared/store.ts';
import { COMPACTION_PROCESS, contents, killAt, readings, storageFixture } from '../fixtures/storage-care.ts';
import { holdStoreCommit } from '../fixtures/store-contention.ts';

const HUGE = () => ({ bytes: 1e15, volume: 'synthetic' });
function temporary(t: TestContext) {
  fs.mkdirSync('/tmp/opencode', { recursive: true });
  const root = fs.mkdtempSync('/tmp/opencode/storage-care-');
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}
const fixture = (t: TestContext, documents?: number) => storageFixture(temporary(t), documents);
function open<T>(file: string, run: (db: DatabaseSync) => T): T {
  const db = new DatabaseSync(file); try { return run(db); } finally { db.close(); }
}
const listing = (file: string) => fs.readdirSync(path.dirname(file)).sort();

test('compacting keeps every row, row number, reading order and open paging cursor, and frees the space', t => {
  const f = fixture(t), companion = new Store(f.database), stat = fs.lstatSync(f.database);
  try {
    companion.bindReads(f.source, true);
    const kept = companion.db.prepare('SELECT enabled FROM meta WHERE singleton=1');
    const before = open(f.database, contents), read = readings(f), size = storeSize(companion.db, f.database), files = listing(f.database);
    assert.ok(size.reclaimable > size.bytes / 4, 'the fixture has space to free');
    const empty = before.tables.filter(x => !x.rows).map(x => x.name);
    assert.ok(empty.every(name => name.startsWith('runs_') && name !== 'runs_rows' && name !== 'runs_jobs'), empty.join());
    assert.ok(read.cursors.list && read.cursors.history && read.cursors.captures && read.cursors.report && read.cursors.search, JSON.stringify(read.cursors));
    let phase = 0;
    const result = compactStore(f.database, f.storeId, () => { phase++; }, HUGE);
    assert.equal(phase, 1);
    assert.deepEqual(open(f.database, contents), before);
    assert.equal(readings(f).text, read.text);
    assert.equal(readings(f, read.cursors).text, read.text, 'a page asked for with an older cursor is the same page');
    assert.equal(result.before, size.bytes);
    assert.ok(result.after <= size.used, `${result.after} of ${size.used}`);
    assert.equal(fs.lstatSync(f.database).size, result.after);
    assert.deepEqual(listing(f.database), files, 'nothing is left behind and no backup is touched');
    const after = fs.lstatSync(f.database);
    assert.deepEqual([after.ino, after.mode, after.uid], [stat.ino, stat.mode, stat.uid], 'the file is the same object');
    // A connection opened before, with its prepared statements, goes on.
    assert.equal(kept.get()!.enabled, 1);
    assert.equal(companion.apply({ op: 'change', plan: 'P-live', oid: 'afterwards', rev: 3, changes: [{ id: 'a', status: 'done' }] }, f.actor, f.capture(1)).rev, 4);
    assert.equal(open(f.database, db => db.prepare('SELECT revision FROM plans WHERE id=?').get('P-live')!.revision), 4);
  } finally { companion.close(); }
});

test('no table lets SQLite renumber its rows', t => {
  // VACUUM may renumber a table that has neither an integer key nor an index, and several reads order by row number.
  const f = fixture(t, 14);
  open(f.database, db => {
    for (const { name, sql } of db.prepare("SELECT name,sql FROM sqlite_master WHERE type='table'").all()) {
      const integer = db.prepare(`PRAGMA table_info("${name}")`).all().filter(c => c.pk).length === 1 && /INTEGER PRIMARY KEY/i.test(String(sql));
      const indexed = db.prepare(`PRAGMA index_list("${name}")`).all().length > 0;
      assert.ok(integer || indexed || /WITHOUT ROWID/i.test(String(sql)), String(name));
    }
  });
});

const STAGES = {
  'while it checks': (s: any) => s.output.includes('checking'),
  'while SQLite builds the copy': (s: any) => s.output.includes('compacting'),
  'when the rollback journal appears': (s: any) => s.journal > 0,
  'while pages are written back': (s: any) => s.journal > 0 && s.written,
  'when the journal is gone': (s: any) => s.hadJournal && s.journal === 0,
};

test('a kill at any stage leaves a working Store with all history', { skip: process.platform === 'win32' }, async t => {
  const f = fixture(t, 220), saved = `${f.root}/saved.sqlite`;
  fs.copyFileSync(f.database, saved);
  const before = open(saved, contents), read = readings(f);
  let hot = 0;
  for (const [stage, reached] of Object.entries(STAGES)) await t.test(stage, async t => {
    for (let attempt = 0; attempt < 3; attempt++) {
      fs.copyFileSync(saved, f.database);
      // The companion's connection, opened long before.
      const companion = new Store(f.database);
      try {
        const result = await killAt(f.database, f.storeId, reached);
        t.diagnostic(JSON.stringify({ attempt, killed: result.killed, hot: result.hot }));
        if (result.hot) hot++;
        // Any ordinary read recovers; nobody has to do anything.
        assert.equal(companion.get(f.source, 'P-live')!.revision, 3);
        assert.deepEqual(open(f.database, contents), before);
        assert.equal(readings(f, read.cursors).text, read.text);
        open(f.database, db => { assert.equal(db.prepare('PRAGMA integrity_check').get()!.integrity_check, 'ok'); assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []); });
        assert.ok(compactStore(f.database, f.storeId, undefined, HUGE).after < fs.lstatSync(saved).size, 'a later attempt works');
        assert.equal(fs.existsSync(`${f.database}-journal`), false);
        assert.deepEqual(open(f.database, contents), before);
      } finally { companion.close(); }
    }
  });
  assert.ok(hot >= 3, 'some kills left a journal to roll back');
});

/** Overwrites bytes inside one page, as a failing disk would. */
function damage(file: string, page: number) {
  const size = open(file, db => Number(db.prepare('PRAGMA page_size').get()!.page_size));
  const fd = fs.openSync(file, 'r+'); try { fs.writeSync(fd, Buffer.alloc(200, 0xa5), 0, 200, page * size); } finally { fs.closeSync(fd); }
}
test('damage is refused and every byte stays', t => {
  const f = fixture(t), saved = fs.readFileSync(f.database);
  const root = (name: string) => open(f.database, db => Number(db.prepare('SELECT rootpage FROM sqlite_master WHERE name=?').get(name)!.rootpage));
  const cases: [string, () => void][] = [
    ['a table page', () => damage(f.database, root('revisions') - 1)],
    ['an index page', () => damage(f.database, root('sqlite_autoindex_revisions_1') - 1)],
    ['a missing end', () => fs.truncateSync(f.database, saved.length - 8192 * 8)],
    ['a row without its plan', () => open(f.database, db => db.exec("PRAGMA foreign_keys=OFF; INSERT INTO revisions VALUES('fixture-source','P-none',1,'{}','{}')"))],
  ];
  for (const [name, harm] of cases) {
    fs.writeFileSync(f.database, saved); harm();
    const bytes = fs.readFileSync(f.database), files = listing(f.database);
    assert.throws(() => compactStore(f.database, f.storeId, () => assert.fail('the rewrite must not start'), HUGE), { code: 'corrupt' }, name);
    assert.ok(fs.readFileSync(f.database).equals(bytes), name);
    assert.deepEqual(listing(f.database), files);
  }
});

test('busy, low space, a full disk, permissions, another Store and another journal mode are refused without a change', t => {
  const f = fixture(t, 20), before = open(f.database, contents);
  const same = (code: string, run: () => unknown, extra?: (e: any) => void) => {
    const bytes = fs.readFileSync(f.database);
    assert.throws(run, (e: any) => { assert.equal(e.code, code); extra?.(e); return true; });
    assert.ok(fs.readFileSync(f.database).equals(bytes), code);
    assert.equal(fs.existsSync(`${f.database}-journal`), false);
  };
  const compact = (free = HUGE as Parameters<typeof compactStore>[3]) => compactStore(f.database, f.storeId, undefined, free);
  same('space', () => compact(() => ({ bytes: 1000, volume: 'synthetic' })), e => assert.ok(e.neededBytes > fs.lstatSync(f.database).size / 2));
  const folder = path.dirname(f.database), used = open(f.database, db => storeSize(db, f.database).used);
  const room = Math.ceil(used * 1.1) + 64 * 1024 * 1024;
  same('space', () => compact(dir => ({ bytes: dir === folder ? room : room - 1, volume: dir })), e => assert.equal(e.neededBytes, room));
  same('space', () => compact(() => ({ bytes: room, volume: 'one disk needs both' })));
  same('conflict', () => compactStore(f.database, 'another-store', undefined, HUGE));
  if (process.platform !== 'win32') {
    fs.chmodSync(folder, 0o500);
    try { same('binding', () => compact()); } finally { fs.chmodSync(folder, 0o700); }
    // SQLite itself cannot create its journal.
    const exec = DatabaseSync.prototype.exec;
    t.mock.method(DatabaseSync.prototype, 'exec', function (this: DatabaseSync, sql: string) {
      if (sql !== 'VACUUM') return exec.call(this, sql);
      fs.chmodSync(folder, 0o500); try { return exec.call(this, sql); } finally { fs.chmodSync(folder, 0o700); }
    });
    if (process.getuid!() !== 0) same('permission', () => compact());
    t.mock.restoreAll();
  }
  const exec = DatabaseSync.prototype.exec;
  t.mock.method(DatabaseSync.prototype, 'exec', function (this: DatabaseSync, sql: string) {
    if (sql === 'VACUUM') throw Object.assign(new Error('database or disk is full'), { errcode: 13 });
    return exec.call(this, sql);
  });
  same('space', () => compact()); t.mock.restoreAll();
  const release = holdStoreCommit(f.database);
  try { assert.throws(() => compact(), { code: 'busy' }); } finally { release(); }
  assert.deepEqual(open(f.database, contents), before);
  open(f.database, db => db.exec('PRAGMA journal_mode=WAL'));
  assert.throws(() => compact(), { code: 'journal-mode' });
  open(f.database, db => db.exec('PRAGMA journal_mode=DELETE'));
  assert.deepEqual(open(f.database, contents), before);
});

test('an error after the commit is not a refusal', t => {
  const f = fixture(t, 20), before = open(f.database, contents), bytes = fs.lstatSync(f.database).size, exec = DatabaseSync.prototype.exec;
  let synchronous: unknown, unreadable = false;
  // SQLITE_IOERR_DIR_FSYNC: the journal is gone and the new content is in place when the folder cannot be synced.
  const failed = t.mock.method(DatabaseSync.prototype, 'exec', function (this: DatabaseSync, sql: string) {
    exec.call(this, sql);
    if (sql !== 'VACUUM') return;
    synchronous = this.prepare('PRAGMA synchronous').get()!.synchronous;
    if (unreadable) fs.chmodSync(f.database, 0o400);
    throw Object.assign(new Error('disk I/O error'), { errcode: 1290 });
  });
  const result = compactStore(f.database, f.storeId, undefined, HUGE);
  assert.deepEqual(result, { before: bytes, after: fs.lstatSync(f.database).size }); assert.ok(result.after < bytes);
  assert.equal(synchronous, 3, 'EXTRA');
  unreadable = true;
  assert.throws(() => compactStore(f.database, f.storeId, undefined, HUGE), CompactionUnknown, 'nobody can tell');
  failed.mock.restore(); fs.chmodSync(f.database, 0o600);
  assert.deepEqual(open(f.database, contents), before);
});

test('a small disk that really fills up leaves the Store as it was', { skip: process.platform !== 'linux' }, t => {
  const f = fixture(t, 20), before = open(f.database, contents);
  // RLIMIT_FSIZE stops the journal or the copy part-way, inside SQLite. Node ignores the signal, so the write fails instead.
  const run = spawnSync('prlimit', [`--fsize=${1024 * 1024}`, process.execPath, '--no-warnings', '--experimental-strip-types', COMPACTION_PROCESS, 'compact', f.database, f.storeId], { encoding: 'utf8' });
  assert.notEqual(run.status, 0); assert.match(run.stdout, /compacting/); assert.match(run.stderr, /CompactionRefusal|code: '(storage|space)'/);
  assert.deepEqual(open(f.database, contents), before);
  assert.equal(fs.existsSync(`${f.database}-journal`), false);
});

test('the temporary folder is the one SQLite picks', { skip: process.platform === 'win32' }, t => {
  const root = temporary(t);
  assert.equal(sqliteTemporaryFolder({ SQLITE_TMPDIR: root, TMPDIR: '/tmp' }), root);
  assert.equal(sqliteTemporaryFolder({ SQLITE_TMPDIR: `${root}/missing`, TMPDIR: root }), root);
  assert.equal(sqliteTemporaryFolder({}), fs.existsSync('/var/tmp') ? '/var/tmp' : '/tmp');
});
