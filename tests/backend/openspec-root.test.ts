import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { linkSync, mkdirSync, mkdtempSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  confineToFolder, createConfinedReader, isSupportedDirectory, nodeDialect,
  type DialectEntry, type DialectHandle, type DialectStat, type EntryKind, type FsDialect,
} from '../../service/openspec-root.ts';
import { OPENSPEC_LIMITS, ROOT_TOKEN_PATTERN, isRootToken, type ConfinedRoot, type IncompleteReason } from '../../shared/openspec.ts';

// The confined reader is the only code that opens a file for reading; every later OpenSpec unit reads through it.
// Real-folder cases run on POSIX systems; the Windows rules run everywhere against an in-memory dialect.
//
// Stated limit, not tested (also in the Windows handle test's title): on Windows a link swapped in between the inspection of a path and the opening of
// the file cannot be refused by the open itself (there is no no-follow open); the identity comparison of the
// open handle narrows that race and it remains an accepted, untested race.

const posix = process.platform !== 'win32';
const skipWindows = posix ? false : 'the case needs a POSIX file system';
const scratch = mkdtempSync(path.join(realpathSync(tmpdir()), 'openspec-root-'));
after(() => rmSync(scratch, { recursive: true, force: true }));
let counter = 0;

/** A project folder with an `openspec` folder holding `files` (paths below `openspec`). Synthetic names only. */
function project(files: Record<string, string | Uint8Array> = {}): string {
  const dir = path.join(scratch, `project-${++counter}`);
  mkdirSync(path.join(dir, 'openspec'), { recursive: true });
  for (const [name, content] of Object.entries(files)) {
    const file = path.join(dir, 'openspec', name);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, content);
  }
  return dir;
}
const outside = (files: Record<string, string> = {}): string => {
  const dir = path.join(scratch, `outside-${++counter}`);
  mkdirSync(dir, { recursive: true });
  for (const [name, content] of Object.entries(files)) writeFileSync(path.join(dir, name), content);
  return dir;
};

async function ready(reader: ReturnType<typeof createConfinedReader>, dir: string): Promise<ConfinedRoot> {
  const opened = await reader.open(dir);
  assert.equal(opened.state, 'ready');
  return (opened as { root: ConfinedRoot }).root;
}

interface Spy {
  calls: string[];
  lstat?: (file: string, real: () => Promise<DialectStat | null>) => Promise<DialectStat | null>;
  realpath?: (file: string, real: () => Promise<string>) => Promise<string>;
  afterLstat?: (file: string) => void | Promise<void>;
  afterEntries?: (dir: string) => void | Promise<void>;
  handle?: (real: DialectHandle) => DialectHandle;
}
/** The system's dialect with every call recorded and hooks at the moments that matter. */
function spy(hooks: Partial<Spy> = {}): { dialect: FsDialect; calls: string[] } {
  const real = nodeDialect();
  const calls: string[] = [];
  const dialect: FsDialect = {
    flavor: real.flavor,
    async lstat(file) {
      calls.push(`lstat ${file}`);
      const s = await (hooks.lstat ? hooks.lstat(file, () => real.lstat(file)) : real.lstat(file));
      await hooks.afterLstat?.(file);
      return s;
    },
    realpath(file) { calls.push(`realpath ${file}`); return hooks.realpath ? hooks.realpath(file, () => real.realpath(file)) : real.realpath(file); },
    async open(file) { calls.push(`open ${file}`); const h = await real.open(file); return hooks.handle ? hooks.handle(h) : h; },
    async *entries(dir, before) {
      calls.push(`entries ${dir}`);
      yield* real.entries(dir, before);
      await hooks.afterEntries?.(dir);
    },
  };
  return { dialect, calls };
}

const reasonOf = (r: unknown): string | undefined => (r as { reason?: string }).reason;

// ---------------------------------------------------------------------------------------------
// Directory shape
// ---------------------------------------------------------------------------------------------

test('a malformed directory is invalid, decided without touching the file system', async () => {
  const bad = ['relative/dir', '', './here', '/a/../b', '/a/./b', '//server/share', '/a//b', 'openspec', '/nul\0byte', '/' + 'x'.repeat(OPENSPEC_LIMITS.directoryChars), 42, null, undefined];
  const { dialect, calls } = spy();
  const reader = createConfinedReader({ dialect });
  for (const value of bad) assert.deepEqual(await reader.open(value as string), { state: 'invalid' }, String(value).slice(0, 20));
  assert.deepEqual(calls, [], 'no file-system call was made');
});

test('Windows directory shapes: only drive-qualified local paths are supported', () => {
  const ok = ['C:\\Work\\Sample', 'c:/Work/Sample', 'D:\\', 'C:\\Work\\Sample\\'];
  const bad = [
    '\\\\server\\share\\project', '//server/share/project', '\\\\?\\C:\\Work\\Sample', '\\\\.\\C:\\Work\\Sample', '\\\\?\\UNC\\server\\share',
    '\\\\.\\pipe\\name', 'C:Work\\Sample', 'Work\\Sample', '\\Work\\Sample', '/Work/Sample', 'C:\\Work\\..\\Sample', 'C:\\Work\\.\\Sample',
    'C:\\Work\\con', 'C:\\Work\\nul.txt', 'C:\\Work\\name.', 'C:\\Work\\name ', 'C:\\Work\\a:b', 'C:\\Work\\a?b', 'C:\\Work\\a|b', 'C:\\Work\\Sample\0', 'C:\\Work\\\\Sample',
  ];
  for (const v of ok) assert.equal(isSupportedDirectory(v, 'win32'), true, v);
  for (const v of bad) assert.equal(isSupportedDirectory(v, 'win32'), false, JSON.stringify(v));
  assert.equal(isSupportedDirectory('/workspace/sample', 'posix'), true);
  assert.equal(isSupportedDirectory('/workspace/sample/', 'posix'), true);
  assert.equal(isSupportedDirectory('C:\\Work', 'posix'), false);
});

// ---------------------------------------------------------------------------------------------
// Roots, tokens
// ---------------------------------------------------------------------------------------------

test('a root opens, its facts are canonical and its token is opaque', { skip: skipWindows }, async () => {
  const dir = project({ 'changes/add-export/proposal.md': '# Add export\n' });
  const reader = createConfinedReader();
  const root = await ready(reader, dir);
  assert.equal(root.facts.canonicalPath, realpathSync(dir));
  assert.equal(root.facts.confinementBase, path.join(realpathSync(dir), 'openspec'));
  assert.match(root.token, ROOT_TOKEN_PATTERN);
  assert.equal(isRootToken(root.token), true);
  // Opaque: no part of the path, in plain or encoded form.
  for (const text of [dir, realpathSync(dir), path.basename(dir), Buffer.from(dir).toString('base64url')]) assert.ok(!root.token.includes(text));
  assert.equal(root.matches(root.token), true);
  assert.equal(root.matches('x'.repeat(root.token.length)), false);
  assert.equal(root.matches(''), false);
  assert.equal(root.matches(root.token + 'A'), false);
  assert.equal(root.matches(root.token.slice(1)), false);
  assert.equal(await root.stillCurrent(), true);
  // The same folder gives the same token to the same reader, another folder or another reader's key does not.
  assert.equal((await ready(reader, dir)).token, root.token);
  assert.notEqual((await ready(reader, project())).token, root.token);
  assert.notEqual((await ready(createConfinedReader(), dir)).token, root.token, 'keyed per reader');
  // A trailing separator and a link spelling name the same folder.
  assert.equal((await ready(reader, dir + '/')).token, root.token);
  const alias = path.join(scratch, `alias-${++counter}`);
  symlinkSync(dir, alias);
  assert.equal((await ready(reader, alias)).token, root.token);
});

test('a missing folder or a missing openspec entry is no OpenSpec folder', { skip: skipWindows }, async () => {
  const reader = createConfinedReader();
  assert.deepEqual(await reader.open(path.join(scratch, 'does-not-exist')), { state: 'no-openspec-folder' });
  const bare = path.join(scratch, `bare-${++counter}`);
  mkdirSync(bare);
  assert.deepEqual(await reader.open(bare), { state: 'no-openspec-folder' });
  const file = path.join(scratch, `file-${++counter}`);
  writeFileSync(file, 'x');
  assert.deepEqual(await reader.open(file), { state: 'no-openspec-folder' });
});

test('a linked openspec entry is refused and nothing behind it is read', { skip: skipWindows }, async () => {
  const elsewhere = outside({ 'secret.md': 'secret' });
  mkdirSync(path.join(elsewhere, 'changes'));
  const dir = project();
  rmSync(path.join(dir, 'openspec'), { recursive: true });
  symlinkSync(elsewhere, path.join(dir, 'openspec'));
  const { dialect, calls } = spy();
  assert.deepEqual(await createConfinedReader({ dialect }).open(dir), { state: 'openspec-folder-unusable' });
  assert.ok(!calls.some(c => c.startsWith('open ') || c.startsWith('entries ')), 'nothing behind the link was opened or listed');
  // A link to a file and a regular file in its place are not folders either.
  const dir2 = project();
  rmSync(path.join(dir2, 'openspec'), { recursive: true });
  writeFileSync(path.join(dir2, 'openspec'), 'not a folder');
  assert.deepEqual(await createConfinedReader().open(dir2), { state: 'openspec-folder-unusable' });
  const dir3 = project();
  rmSync(path.join(dir3, 'openspec'), { recursive: true });
  symlinkSync(path.join(elsewhere, 'secret.md'), path.join(dir3, 'openspec'));
  assert.deepEqual(await createConfinedReader().open(dir3), { state: 'openspec-folder-unusable' });
});

test('each half of the openspec check refuses on its own: the entry itself and the resolved path', { skip: skipWindows }, async () => {
  const dir = project();
  const base = path.join(realpathSync(dir), 'openspec');
  // The entry reports a link although it resolves to itself: refused by the inspection of the entry.
  const linkOnly = spy({ lstat: async (file, real) => { const s = await real(); return file === base && s ? { ...s, kind: 'link' } : s; } });
  assert.deepEqual(await createConfinedReader({ dialect: linkOnly.dialect }).open(dir), { state: 'openspec-folder-unusable' });
  // The entry reports a folder but resolves elsewhere: refused by the resolved-path comparison.
  const other = outside();
  const resolveOnly = spy({ realpath: async (file, real) => file === base ? other : real() });
  assert.deepEqual(await createConfinedReader({ dialect: resolveOnly.dialect }).open(dir), { state: 'openspec-folder-unusable' });
});

test('a replaced root changes the token; a changed identity with the same inode changes it too', { skip: skipWindows }, async () => {
  const dir = project({ 'changes/add-export/proposal.md': 'p' });
  const reader = createConfinedReader();
  const first = await ready(reader, dir);
  // Replace the folder by another one at the same path (the old one still exists, so the inode differs).
  renameSync(dir, `${dir}-old`);
  mkdirSync(path.join(dir, 'openspec'), { recursive: true });
  const second = await ready(reader, dir);
  assert.notEqual(second.token, first.token);
  assert.equal(second.matches(first.token), false);
  assert.equal(await first.stillCurrent(), false);
  assert.equal(await second.stillCurrent(), true);
  // The same device and inode with another creation time (an inode reused by a new folder) is another token.
  const base = path.join(realpathSync(dir), 'openspec');
  for (const [label, change] of [
    ['birth time', (s: DialectStat): DialectStat => ({ ...s, birthtimeNs: s.birthtimeNs + 1_000n, ctimeNs: s.ctimeNs + 1_000n })],
    ['inode', (s: DialectStat): DialectStat => ({ ...s, ino: s.ino + 1n })],
    ['device', (s: DialectStat): DialectStat => ({ ...s, dev: s.dev + 1n })],
  ] as const) {
    const changed = spy({ lstat: async (file, real) => { const s = await real(); return file === base && s ? change(s) : s; } });
    const other = await ready(createConfinedReader({ dialect: changed.dialect, key: new Uint8Array(32) }), dir);
    const same = await ready(createConfinedReader({ key: new Uint8Array(32) }), dir);
    assert.notEqual(other.token, same.token, label);
  }
});

test('the token follows the folders, not what is inside the openspec folder', { skip: skipWindows }, async () => {
  const dir = project();
  const reader = createConfinedReader();
  const root = await ready(reader, dir);
  mkdirSync(path.join(dir, 'openspec', 'changes', 'trim-notes'), { recursive: true });
  writeFileSync(path.join(dir, 'openspec', 'changes', 'trim-notes', 'proposal.md'), 'p');
  const birth = await createConfinedReader().open(dir);
  assert.equal(birth.state, 'ready');
  // Creation time is available on this file system, so adding a change keeps the root current.
  const stat = await nodeDialect().lstat(path.join(realpathSync(dir), 'openspec'));
  if (stat && stat.birthtimeNs > 0n) assert.equal(await root.stillCurrent(), true);
});

test('a root whose openspec folder is swapped for a link is no longer current', { skip: skipWindows }, async () => {
  const dir = project({ 'config.yaml': 'schema: spec-driven\n' });
  const root = await ready(createConfinedReader(), dir);
  renameSync(path.join(dir, 'openspec'), path.join(dir, 'openspec-old'));
  symlinkSync(path.join(dir, 'openspec-old'), path.join(dir, 'openspec'));
  assert.equal(await root.stillCurrent(), false);
});

// ---------------------------------------------------------------------------------------------
// Reading files below the openspec folder
// ---------------------------------------------------------------------------------------------

test('a regular text file is read; a missing file is missing', { skip: skipWindows }, async () => {
  const dir = project({ 'changes/add-export/tasks.md': '## 1. Core\n- [ ] 1.1 Export\n', 'empty.md': '' });
  const root = await ready(createConfinedReader(), dir);
  assert.deepEqual(await root.read('changes/add-export/tasks.md'), { state: 'read', text: '## 1. Core\n- [ ] 1.1 Export\n', bytes: 28 });
  assert.deepEqual(await root.read('empty.md'), { state: 'read', text: '', bytes: 0 });
  assert.deepEqual(await root.read('changes/add-export/design.md'), { state: 'missing' });
  assert.deepEqual(await root.read('changes/nothing/design.md'), { state: 'missing' });
  assert.deepEqual(await root.read('changes/add-export/tasks.md/deeper.md'), { state: 'missing' });
});

test('absolute, parent, drive and ambiguous paths are refused without touching the file system', { skip: skipWindows }, async () => {
  const dir = project({ 'config.yaml': 'x' });
  const { dialect, calls } = spy();
  const root = await ready(createConfinedReader({ dialect }), dir);
  const before = calls.length;
  const bad = ['/etc/passwd', '../config.yaml', 'changes/../config.yaml', 'changes/..', '..', 'a//b', './config.yaml', 'a/./b', 'C:\\x', 'C:/x', 'a\\b', 'config.yaml/', '', 'a\0b', 'x'.repeat(OPENSPEC_LIMITS.relativePathChars + 1), `${dir}/openspec/config.yaml`];
  for (const rel of bad) {
    assert.deepEqual(await root.read(rel), { state: 'not-read', reason: 'path-refused' }, JSON.stringify(rel).slice(0, 40));
    assert.deepEqual(await root.list(rel === '' ? '/' : rel), { state: 'not-read', reason: 'path-refused' });
    assert.equal((await root.walk(rel === '' ? '/' : rel)).files.length, 0);
  }
  assert.equal(await root.read(undefined as unknown as string).then(r => r.state), 'not-read');
  assert.equal(calls.length, before, 'no file-system call was made');
});

test('links inside a change are not followed: file and folder links, wherever they point', { skip: skipWindows }, async () => {
  const elsewhere = outside({ 'secret.md': 'TOP SECRET' });
  const dir = project({ 'changes/add-export/proposal.md': 'ok', 'changes/add-export/specs/api/spec.md': 'spec' });
  const change = path.join(dir, 'openspec', 'changes', 'add-export');
  symlinkSync(path.join(elsewhere, 'secret.md'), path.join(change, 'design.md'));            // file link out of the root
  symlinkSync(path.join(change, 'proposal.md'), path.join(change, 'tasks.md'));               // file link inside the change
  symlinkSync(elsewhere, path.join(change, 'linked'));                                         // folder link out of the root
  symlinkSync(path.join(change, 'specs'), path.join(change, 'specs-alias'));                   // folder link inside the change
  symlinkSync('missing-target.md', path.join(change, 'dangling.md'));                          // dangling link
  const root = await ready(createConfinedReader(), dir);
  for (const rel of ['design.md', 'tasks.md', 'linked/secret.md', 'specs-alias/api/spec.md', 'dangling.md']) {
    const got = await root.read(`changes/add-export/${rel}`);
    assert.deepEqual(got, { state: 'not-read', reason: 'file-linked' }, rel);
    assert.ok(!JSON.stringify(got).includes('TOP SECRET'));
  }
  assert.deepEqual(await root.list('changes/add-export/linked'), { state: 'not-read', reason: 'file-linked' });
  assert.deepEqual(await root.read('changes/add-export/proposal.md'), { state: 'read', text: 'ok', bytes: 2 });
});

test('a link along the way is refused even when its target is the same file', { skip: skipWindows }, async () => {
  const dir = project({ 'changes/add-export/proposal.md': 'ok' });
  symlinkSync(path.join(dir, 'openspec', 'changes'), path.join(dir, 'openspec', 'alias'));
  const root = await ready(createConfinedReader(), dir);
  assert.deepEqual(await root.read('alias/add-export/proposal.md'), { state: 'not-read', reason: 'file-linked' });
});

test('a pipe is not read and does not block', { skip: skipWindows, timeout: 20_000 }, async () => {
  const dir = project({ 'changes/add-export/proposal.md': 'ok' });
  const fifo = path.join(dir, 'openspec', 'changes', 'add-export', 'tasks.md');
  execFileSync('mkfifo', [fifo]);
  const root = await ready(createConfinedReader(), dir);
  assert.deepEqual(await root.read('changes/add-export/tasks.md'), { state: 'not-read', reason: 'file-unreadable' });
  const walked = await root.walk('changes/add-export');
  assert.deepEqual(walked.files, ['changes/add-export/proposal.md']);
  assert.deepEqual(walked.skipped, [{ path: 'changes/add-export/tasks.md', reason: 'file-unreadable' }]);
  const listed = await root.list('changes/add-export');
  assert.deepEqual(listed.state === 'listed' && listed.entries.map(e => [e.name, e.kind]), [['proposal.md', 'file'], ['tasks.md', 'other']]);
});

test('the open handle is checked as a regular file even when the lookup said file', { skip: skipWindows, timeout: 20_000 }, async () => {
  const dir = project({ 'changes/add-export/proposal.md': 'ok' });
  const fifo = path.join(realpathSync(dir), 'openspec', 'changes', 'add-export', 'tasks.md');
  execFileSync('mkfifo', [fifo]);
  // The lookup is made to say "regular file" for the pipe, with the pipe's own identity.
  // The pipe could even be read (a positional read of a pipe fails by itself, which would hide a missing check).
  const readable = (real: DialectHandle): DialectHandle => ({ stat: () => real.stat(), path: () => real.path(), close: () => real.close(), read: async (b, p) => { if (p >= 2) return 0; b.set([0x68, 0x69]); return 2; } });
  const { dialect } = spy({ handle: readable, lstat: async (file, real) => { const s = await real(); return file === fifo && s ? { ...s, kind: 'file' } : s; } });
  const root = await ready(createConfinedReader({ dialect }), dir);
  assert.deepEqual(await root.read('changes/add-export/tasks.md'), { state: 'not-read', reason: 'file-unreadable' });
});

test('a file swapped for a link, a pipe or another file after the lookup is not read', { skip: skipWindows, timeout: 20_000 }, async () => {
  const elsewhere = outside({ 'secret.md': 'TOP SECRET' });
  const dir = project({ 'changes/add-export/proposal.md': 'original', 'changes/add-export/design.md': 'original', 'changes/add-export/tasks.md': 'original', 'other.md': 'replacement' });
  const change = path.join(realpathSync(dir), 'openspec', 'changes', 'add-export');
  const swapAfterLookup = (name: string, swap: () => void) => {
    let done = false;
    return spy({ afterLstat: file => { if (file === path.join(change, name) && !done) { done = true; swap(); } } }).dialect;
  };
  // A link: the open refuses to follow it.
  let root = await ready(createConfinedReader({ dialect: swapAfterLookup('proposal.md', () => { rmSync(path.join(change, 'proposal.md')); symlinkSync(path.join(elsewhere, 'secret.md'), path.join(change, 'proposal.md')); }) }), dir);
  assert.deepEqual(await root.read('changes/add-export/proposal.md'), { state: 'not-read', reason: 'file-linked' });
  // A pipe: the open does not block, and what was opened is not the file that was looked up.
  root = await ready(createConfinedReader({ dialect: swapAfterLookup('design.md', () => { rmSync(path.join(change, 'design.md')); execFileSync('mkfifo', [path.join(change, 'design.md')]); }) }), dir);
  assert.deepEqual(await root.read('changes/add-export/design.md'), { state: 'not-read', reason: 'file-unreadable' });
  // Another regular file under the same name: same path, other identity.
  root = await ready(createConfinedReader({ dialect: swapAfterLookup('tasks.md', () => renameSync(path.join(realpathSync(dir), 'openspec', 'other.md'), path.join(change, 'tasks.md'))) }), dir);
  assert.deepEqual(await root.read('changes/add-export/tasks.md'), { state: 'not-read', reason: 'file-unreadable' });
});

/** The file system's own stat of `file`, to be reported as the identity of a different path (a swapped-in look-alike). */
const identityOf = async (file: string) => (await nodeDialect().lstat(file))!;

test('a folder swapped for a link after the lookup is caught through the handle\'s real path', { skip: process.platform !== 'linux' ? 'needs /proc/self/fd' : false }, async () => {
  const dir = project({ 'changes/add-export/proposal.md': 'original' });
  const change = path.join(realpathSync(dir), 'openspec', 'changes', 'add-export');
  const elsewhere = outside({ 'proposal.md': 'OUTSIDE CONTENT' });
  // The lookup is made to report the look-alike's own identity, so only the handle's path can tell the files apart.
  const lookalike = await identityOf(path.join(elsewhere, 'proposal.md'));
  let done = false;
  const { dialect } = spy({
    lstat: async (file, real) => { const s = await real(); return file === path.join(change, 'proposal.md') && s ? { ...s, dev: lookalike.dev, ino: lookalike.ino } : s; },
    afterLstat: file => {
      if (file === path.join(change, 'proposal.md') && !done) { done = true; renameSync(change, `${change}-old`); symlinkSync(elsewhere, change); }
    },
  });
  const root = await ready(createConfinedReader({ dialect }), dir);
  assert.deepEqual(await root.read('changes/add-export/proposal.md'), { state: 'not-read', reason: 'file-unreadable' });
});

test('without a handle path the whole way is looked at again after the open', { skip: skipWindows }, async () => {
  const dir = project({ 'changes/add-export/proposal.md': 'original' });
  const change = path.join(realpathSync(dir), 'openspec', 'changes', 'add-export');
  const elsewhere = outside({ 'proposal.md': 'OUTSIDE CONTENT' });
  const lookalike = await identityOf(path.join(elsewhere, 'proposal.md'));
  let done = false;
  const { dialect } = spy({
    handle: real => ({ stat: () => real.stat(), read: (b, p) => real.read(b, p), path: async () => null, close: () => real.close() }),
    lstat: async (file, real) => { const s = await real(); return file === path.join(change, 'proposal.md') && s ? { ...s, dev: lookalike.dev, ino: lookalike.ino } : s; },
    afterLstat: file => {
      if (file === path.join(change, 'proposal.md') && !done) { done = true; renameSync(change, `${change}-old`); symlinkSync(elsewhere, change); }
    },
  });
  const root = await ready(createConfinedReader({ dialect }), dir);
  assert.deepEqual(await root.read('changes/add-export/proposal.md'), { state: 'not-read', reason: 'file-unreadable' });
});

test('a file with another hard link is not read, so a name inside the root cannot expose a file outside it', { skip: skipWindows }, async () => {
  const elsewhere = outside({ 'secret.md': 'TOP SECRET' });
  const dir = project({ 'changes/add-export/proposal.md': 'ok', 'changes/add-export/twin.md': 'shared' });
  const change = path.join(dir, 'openspec', 'changes', 'add-export');
  linkSync(path.join(elsewhere, 'secret.md'), path.join(change, 'design.md'));     // a hard link to a file outside the root
  linkSync(path.join(change, 'twin.md'), path.join(change, 'twin-copy.md'));       // two names inside the change
  const reader = createConfinedReader();
  const root = await ready(reader, dir);
  for (const name of ['design.md', 'twin.md', 'twin-copy.md']) {
    const got = await root.read(`changes/add-export/${name}`);
    assert.deepEqual(got, { state: 'not-read', reason: 'file-unreadable' }, name);
  }
  assert.deepEqual(await root.read('changes/add-export/proposal.md'), { state: 'read', text: 'ok', bytes: 2 });
  assert.deepEqual(await reader.readBounded({ base: change, relative: 'design.md', limitBytes: 100, mode: 'whole' }), { state: 'refused', reason: 'file-unreadable' });
  assert.equal((await reader.inspect(change, 'design.md')).kind, 'other');
  assert.equal((await reader.inspect(change, 'proposal.md')).kind, 'file');
  // Folders have several links as a matter of course and are unaffected.
  assert.equal((await reader.inspect(change, '')).kind, 'directory');
  assert.equal((await root.list('changes/add-export')).state, 'listed');
});

test('size limits: at most one byte past the limit is read and a stated size is never trusted', { skip: skipWindows }, async () => {
  const dir = project({ 'exact.md': 'x'.repeat(100), 'over.md': 'x'.repeat(101), 'huge.md': 'x'.repeat(OPENSPEC_LIMITS.documentBytes + 1), 'big-ok.md': 'x'.repeat(OPENSPEC_LIMITS.documentBytes) });
  const root = await ready(createConfinedReader(), dir);
  assert.deepEqual(await root.read('exact.md', 100), { state: 'read', text: 'x'.repeat(100), bytes: 100 });
  assert.deepEqual(await root.read('over.md', 100), { state: 'not-read', reason: 'file-oversized' });
  assert.deepEqual(await root.read('big-ok.md'), { state: 'read', text: 'x'.repeat(OPENSPEC_LIMITS.documentBytes), bytes: OPENSPEC_LIMITS.documentBytes });
  assert.deepEqual(await root.read('huge.md'), { state: 'not-read', reason: 'file-oversized' }, 'default limit');
  assert.deepEqual(await root.read('huge.md', 10 * OPENSPEC_LIMITS.documentBytes), { state: 'not-read', reason: 'file-oversized' }, 'a larger limit is clamped');
  assert.deepEqual(await root.read('exact.md', -1), { state: 'not-read', reason: 'path-refused' });
  assert.deepEqual(await root.read('exact.md', 1.5), { state: 'not-read', reason: 'path-refused' });
  // The file system lies about the size: the read still stops at the limit and refuses.
  const lie = (s: DialectStat | null) => s && s.kind === 'file' ? { ...s, size: 0 } : s;
  const { dialect } = spy({
    lstat: async (_f, real) => lie(await real()),
    handle: real => ({ stat: async () => lie(await real.stat())!, read: (b, p) => real.read(b, p), path: () => real.path(), close: () => real.close() }),
  });
  const liar = await ready(createConfinedReader({ dialect }), dir);
  assert.deepEqual(await liar.read('over.md', 100), { state: 'not-read', reason: 'file-oversized' });
});

test('a file that is not text is not read', { skip: skipWindows }, async () => {
  const dir = project({ 'nul.md': new Uint8Array([0x61, 0, 0x62]), 'latin1.md': new Uint8Array([0x63, 0x61, 0x66, 0xe9]), 'utf8.md': 'café – ✓' });
  const root = await ready(createConfinedReader(), dir);
  assert.deepEqual(await root.read('nul.md'), { state: 'not-read', reason: 'file-not-text' });
  assert.deepEqual(await root.read('latin1.md'), { state: 'not-read', reason: 'file-not-text' });
  assert.deepEqual(await root.read('utf8.md'), { state: 'read', text: 'café – ✓', bytes: Buffer.byteLength('café – ✓') });
});

test('a folder where a file was expected is not read', { skip: skipWindows }, async () => {
  const dir = project({ 'changes/add-export/proposal.md': 'ok' });
  const root = await ready(createConfinedReader(), dir);
  assert.deepEqual(await root.read('changes/add-export'), { state: 'not-read', reason: 'file-unreadable' });
});

test('a change\'s files stay inside the change folder through a confined view', { skip: skipWindows }, async () => {
  const dir = project({ 'changes/add-export/proposal.md': 'a', 'changes/add-export-2/proposal.md': 'b', 'changes/trim-notes/proposal.md': 'c', 'config.yaml': 'd' });
  const { dialect, calls } = spy();
  const root = await ready(createConfinedReader({ dialect }), dir);
  const view = confineToFolder(root, 'changes/add-export');
  assert.equal(view.token, root.token);
  assert.equal(view.matches(root.token), true);
  assert.equal((await view.read('changes/add-export/proposal.md')).state, 'read');
  assert.equal((await view.list('changes/add-export')).state, 'listed');
  assert.deepEqual((await view.walk('changes/add-export')).files, ['changes/add-export/proposal.md']);
  const before = calls.length;
  for (const rel of ['changes/trim-notes/proposal.md', 'changes/add-export-2/proposal.md', 'config.yaml', 'changes', '', 'changes/add-export/../trim-notes/proposal.md']) {
    assert.deepEqual(await view.read(rel), { state: 'not-read', reason: 'path-refused' }, rel);
    assert.deepEqual(await view.list(rel), { state: 'not-read', reason: 'path-refused' }, rel);
    assert.equal((await view.walk(rel)).files.length, 0, rel);
  }
  assert.equal(calls.length, before, 'refused before the file system');
  const none = confineToFolder(root, '../elsewhere');
  assert.deepEqual(await none.read('../elsewhere/x.md'), { state: 'not-read', reason: 'path-refused' });
  const odd = confineToFolder(root, 'changes/we:ird');
  assert.deepEqual(await odd.read('changes/we:ird/x.md'), { state: 'not-read', reason: 'path-refused' });
});

// ---------------------------------------------------------------------------------------------
// Listing and walking
// ---------------------------------------------------------------------------------------------

test('listing names and kinds without following links, sorted and bounded', { skip: skipWindows }, async () => {
  const elsewhere = outside({ 'secret.md': 's' });
  const dir = project({ 'changes/b-change/proposal.md': 'p', 'changes/a-change/proposal.md': 'p', 'changes/c-file.md': 'x' });
  symlinkSync(elsewhere, path.join(dir, 'openspec', 'changes', 'd-linked'));
  const root = await ready(createConfinedReader(), dir);
  const listed = await root.list('changes');
  assert.deepEqual(listed, { state: 'listed', complete: true, entries: [
    { name: 'a-change', kind: 'directory' }, { name: 'b-change', kind: 'directory' }, { name: 'c-file.md', kind: 'file' }, { name: 'd-linked', kind: 'link' },
  ] });
  assert.equal((await root.list('')).state, 'listed');
  assert.deepEqual(await root.list('nothing'), { state: 'missing' });
  assert.deepEqual(await root.list('changes/d-linked'), { state: 'not-read', reason: 'file-linked' });
  assert.deepEqual(await root.list('changes/c-file.md'), { state: 'not-read', reason: 'file-unreadable' });
  const wide = project(Object.fromEntries(Array.from({ length: OPENSPEC_LIMITS.walkEntries + 5 }, (_, i) => [`many/f${String(i).padStart(5, '0')}.md`, ''])));
  const many = await (await ready(createConfinedReader(), wide)).list('many');
  assert.equal(many.state === 'listed' && many.entries.length, OPENSPEC_LIMITS.walkEntries);
  assert.equal(many.state === 'listed' && many.complete, false);
});

test('walks follow no folder link and report links and other entries as skipped', { skip: skipWindows, timeout: 20_000 }, async () => {
  const elsewhere = outside({ 'secret.md': 's' });
  const dir = project({ 'changes/add-export/proposal.md': 'p', 'changes/add-export/specs/api/spec.md': 's', 'changes/add-export/specs/z.md': 'z' });
  const change = path.join(dir, 'openspec', 'changes', 'add-export');
  symlinkSync(elsewhere, path.join(change, 'linked-folder'));
  symlinkSync(path.join(elsewhere, 'secret.md'), path.join(change, 'linked-file.md'));
  execFileSync('mkfifo', [path.join(change, 'pipe.md')]);
  const root = await ready(createConfinedReader(), dir);
  const walked = await root.walk('changes/add-export');
  assert.deepEqual(walked.files, ['changes/add-export/proposal.md', 'changes/add-export/specs/api/spec.md', 'changes/add-export/specs/z.md']);
  assert.deepEqual(walked.skipped.map(s => [s.path, s.reason]).sort(), [
    ['changes/add-export/linked-file.md', 'file-linked'], ['changes/add-export/linked-folder', 'file-linked'], ['changes/add-export/pipe.md', 'file-unreadable'],
  ]);
  assert.equal(walked.complete, true);
  // The walk of a linked folder, and of a folder behind a link, reads nothing.
  assert.deepEqual(await root.walk('changes/add-export/linked-folder'), { files: [], skipped: [{ path: 'changes/add-export/linked-folder', reason: 'file-linked' }], complete: false });
  assert.deepEqual(await root.walk('changes/nothing'), { files: [], skipped: [], complete: true });
});

test('walks stop at the entry bound and the depth bound and say so', { skip: skipWindows }, async () => {
  const files: Record<string, string> = {};
  for (let i = 0; i < 12; i++) files[`wide/f${String(i).padStart(2, '0')}.md`] = '';
  files['deep/a/b/c/d/e/leaf.md'] = '';
  files['deep/top.md'] = '';
  const dir = project(files);
  const root = await ready(createConfinedReader(), dir);
  const wide = await root.walk('wide', { entries: 5, depth: 8 });
  assert.equal(wide.files.length, 5);
  assert.equal(wide.complete, false);
  assert.equal((await root.walk('wide', { entries: 12, depth: 8 })).complete, true, 'exactly the bound is complete');
  assert.equal((await root.walk('wide', { entries: 12, depth: 8 })).files.length, 12);
  const deep = await root.walk('deep', { entries: 100, depth: 2 });
  assert.deepEqual(deep.files, ['deep/top.md']);
  assert.equal(deep.complete, false);
  assert.deepEqual(deep.skipped, [{ path: 'deep/a/b/c', reason: 'bound-reached' }]);
  const exact = await root.walk('deep', { entries: 100, depth: 5 });
  assert.deepEqual(exact.files, ['deep/top.md', 'deep/a/b/c/d/e/leaf.md'].sort());
  assert.equal(exact.complete, true);
  // The entry bound counts across folders.
  const across = await root.walk('deep', { entries: 4, depth: 8 });
  assert.equal(across.complete, false);
  // Callers cannot raise the bounds above the contract's.
  const huge = project(Object.fromEntries(Array.from({ length: OPENSPEC_LIMITS.walkEntries + 10 }, (_, i) => [`huge/f${i}.md`, ''])));
  const bounded = await (await ready(createConfinedReader(), huge)).walk('huge', { entries: 1_000_000, depth: 1_000_000 });
  assert.equal(bounded.files.length, OPENSPEC_LIMITS.walkEntries);
  assert.equal(bounded.complete, false);
  assert.deepEqual(await root.walk('wide', { entries: -1, depth: 1 }), { files: [], skipped: [], complete: false });
});

test('a folder swapped for a link while it is walked contributes nothing', { skip: skipWindows }, async () => {
  const elsewhere = outside({ 'leaked.md': 's' });
  const dir = project({ 'changes/add-export/sub/real.md': 'r', 'changes/add-export/proposal.md': 'p' });
  const sub = path.join(realpathSync(dir), 'openspec', 'changes', 'add-export', 'sub');
  let done = false;
  const { dialect } = spy({ afterLstat: file => { if (file === sub && !done) { done = true; renameSync(sub, `${sub}-old`); symlinkSync(elsewhere, sub); } } });
  const root = await ready(createConfinedReader({ dialect }), dir);
  const walked = await root.walk('changes/add-export');
  assert.deepEqual(walked.files, ['changes/add-export/proposal.md']);
  assert.equal(walked.complete, false);
  assert.ok(!JSON.stringify(walked).includes('leaked'));
});

// ---------------------------------------------------------------------------------------------
// The bounded read under a caller-named base, and inspection
// ---------------------------------------------------------------------------------------------

test('a folder swapped for a link or another folder and swapped back during its listing is never listed (Linux lists through the checked handle)', { skip: process.platform !== 'linux' ? 'needs /proc/self/fd' : false }, async () => {
  for (const how of ['link', 'other folder'] as const) {
    const elsewhere = outside({ 'leaked.md': 's' });
    const dir = project({ 'changes/add-export/sub/real.md': 'r' });
    const sub = path.join(realpathSync(dir), 'openspec', 'changes', 'add-export', 'sub');
    let swapped = false, restored = false;
    const { dialect } = spy({
      afterLstat: file => { if (file === sub && !swapped) { swapped = true; renameSync(sub, `${sub}-old`); if (how === 'link') symlinkSync(elsewhere, sub); else renameSync(elsewhere, sub); } },
      // Put the real folder back before the caller looks at the folder again, so a path-based listing would go unnoticed.
      afterEntries: dir => { if (dir === sub && !restored) { restored = true; renameSync(sub, `${sub}-other`); renameSync(`${sub}-old`, sub); } },
    });
    const root = await ready(createConfinedReader({ dialect }), dir);
    const listed = await root.list('changes/add-export/sub');
    assert.deepEqual(listed, { state: 'not-read', reason: 'file-unreadable' }, how);
    assert.ok(!JSON.stringify(listed).includes('leaked'));
  }
});

test('a folder reached through a link in its path is not listed, although the handle is the very folder', { skip: process.platform !== 'linux' ? 'needs /proc/self/fd' : false }, async () => {
  const dir = project({ 'changes/add-export/sub/real.md': 'r' });
  const change = path.join(realpathSync(dir), 'openspec', 'changes', 'add-export');
  let done = false;
  const { dialect } = spy({
    afterLstat: file => { if (file === path.join(change, 'sub') && !done) { done = true; renameSync(change, `${change}-moved`); symlinkSync(`${change}-moved`, change); } },
  });
  const root = await ready(createConfinedReader({ dialect }), dir);
  assert.deepEqual(await root.list('changes/add-export/sub'), { state: 'not-read', reason: 'file-unreadable' });
});

test('names that are too long or hold control or direction characters are left out and reported, never passed on', { skip: skipWindows }, async () => {
  const names = ['bad\nname.md', 'bad\x1bname.md', 'rlo\u202egnp.md', 'sep\u2028x.md', 'nbsp\u0085x.md', 'x'.repeat(OPENSPEC_LIMITS.entryNameChars + 1) + '.md'];
  const dir = project({ 'changes/add-export/good.md': 'g' });
  for (const n of names) { try { writeFileSync(path.join(dir, 'openspec', 'changes', 'add-export', n), 'x'); } catch { /* a name this file system refuses */ } }
  mkdirSync(path.join(dir, 'openspec', 'changes', 'add-export', 'dir\twith-tab'));
  writeFileSync(path.join(dir, 'openspec', 'changes', 'add-export', 'dir\twith-tab', 'inner.md'), 'x');
  const root = await ready(createConfinedReader(), dir);
  const listed = await root.list('changes/add-export');
  assert.deepEqual(listed, { state: 'listed', entries: [{ name: 'good.md', kind: 'file' }], complete: false });
  const walked = await root.walk('changes/add-export');
  assert.deepEqual(walked.files, ['changes/add-export/good.md']);
  assert.deepEqual(walked.skipped, [{ path: 'changes/add-export', reason: 'path-refused' }]);
  const text = JSON.stringify([listed, walked]);
  assert.ok(!text.includes('bad') && !text.includes('rlo') && !text.includes('inner.md'));
});

test('a path too long to address is skipped by the walk and named by its folder', { skip: skipWindows }, async () => {
  const segment = 'd'.repeat(200);
  const files: Record<string, string> = {};
  const deep = [segment, segment, segment, segment, segment, segment].join('/');
  files[`${deep}/leaf.md`] = 'x';
  files['short.md'] = 'x';
  const dir = project(files);
  const walked = await (await ready(createConfinedReader(), dir)).walk('');
  assert.ok(!walked.files.some(f => f.length > OPENSPEC_LIMITS.relativePathChars));
  assert.ok(walked.skipped.every(x => x.path.length <= OPENSPEC_LIMITS.relativePathChars && x.reason === 'path-refused'));
  assert.ok(walked.skipped.length >= 1);
  assert.ok(walked.files.includes('short.md'));
});

test('the bounded read: whole and head, refusing links, pipes and large files', { skip: skipWindows, timeout: 20_000 }, async () => {
  const pkg = outside({ 'package.json': '{"name":"x"}', 'big.bin': 'y'.repeat(300), 'script.js': '#!/usr/bin/env node\nconsole.log(1)\n' });
  mkdirSync(path.join(pkg, 'dist'));
  writeFileSync(path.join(pkg, 'dist', 'cli.js'), 'x');
  symlinkSync(path.join(pkg, 'dist'), path.join(pkg, 'dist-link'));
  symlinkSync(path.join(pkg, 'package.json'), path.join(pkg, 'link.json'));
  execFileSync('mkfifo', [path.join(pkg, 'pipe.json')]);
  const reader = createConfinedReader();
  const text = (r: { state: string; bytes?: Uint8Array }) => r.state === 'read' ? Buffer.from(r.bytes!).toString() : r.state;
  const whole = await reader.readBounded({ base: pkg, relative: 'package.json', limitBytes: OPENSPEC_LIMITS.manifestBytes, mode: 'whole' });
  assert.deepEqual([whole.state, text(whole), whole.state === 'read' && whole.truncated], ['read', '{"name":"x"}', false]);
  const head = await reader.readBounded({ base: pkg, relative: 'script.js', limitBytes: 19, mode: 'head' });
  assert.deepEqual([text(head), head.state === 'read' && head.truncated], ['#!/usr/bin/env node\n'.slice(0, 19), true]);
  const exact = await reader.readBounded({ base: pkg, relative: 'package.json', limitBytes: 12, mode: 'head' });
  assert.equal(exact.state === 'read' && exact.truncated, false);
  assert.deepEqual(await reader.readBounded({ base: pkg, relative: 'big.bin', limitBytes: 299, mode: 'whole' }), { state: 'refused', reason: 'file-oversized' });
  assert.equal((await reader.readBounded({ base: pkg, relative: 'big.bin', limitBytes: 300, mode: 'whole' })).state, 'read');
  assert.deepEqual(await reader.readBounded({ base: pkg, relative: 'link.json', limitBytes: 100, mode: 'whole' }), { state: 'refused', reason: 'file-linked' });
  assert.deepEqual(await reader.readBounded({ base: pkg, relative: 'dist-link/cli.js', limitBytes: 100, mode: 'whole' }), { state: 'refused', reason: 'file-linked' });
  assert.deepEqual(await reader.readBounded({ base: pkg, relative: 'pipe.json', limitBytes: 100, mode: 'whole' }), { state: 'refused', reason: 'file-unreadable' });
  assert.deepEqual(await reader.readBounded({ base: pkg, relative: 'dist', limitBytes: 100, mode: 'whole' }), { state: 'refused', reason: 'file-unreadable' });
  assert.deepEqual(await reader.readBounded({ base: pkg, relative: 'nothing.json', limitBytes: 100, mode: 'whole' }), { state: 'missing' });
  assert.deepEqual(await reader.readBounded({ base: path.join(pkg, 'nothing'), relative: 'package.json', limitBytes: 100, mode: 'whole' }), { state: 'missing' });
  // A base that is itself reached through a link is the caller's choice; what lies below it is still checked.
  const alias = path.join(scratch, `pkg-alias-${++counter}`);
  symlinkSync(pkg, alias);
  assert.equal((await reader.readBounded({ base: alias, relative: 'package.json', limitBytes: 100, mode: 'whole' })).state, 'read');
  assert.deepEqual(await reader.readBounded({ base: alias, relative: 'link.json', limitBytes: 100, mode: 'whole' }), { state: 'refused', reason: 'file-linked' });
});

test('the bounded read refuses bad input without touching the file system', async () => {
  const { dialect, calls } = spy();
  const reader = createConfinedReader({ dialect });
  const refuse = (reason: IncompleteReason, request: Record<string, unknown>) =>
    reader.readBounded({ base: '/workspace/sample', relative: 'package.json', limitBytes: 10, mode: 'whole', ...request } as never).then(r => assert.deepEqual(r, { state: 'refused', reason }, JSON.stringify(request)));
  for (const relative of ['../package.json', '/etc/passwd', 'a/../b', 'a\\b', 'C:\\x', '', 'a//b']) await refuse('path-refused', { relative });
  for (const base of ['relative/base', '', '/a/../b', '//server/share', '/a\0b']) await refuse('path-refused', { base });
  await refuse('path-refused', { mode: 'both' });
  await refuse('bound-reached', { limitBytes: -1 });
  await refuse('bound-reached', { limitBytes: Number.NaN });
  await refuse('bound-reached', { limitBytes: 1.5 });
  assert.deepEqual(calls, []);
});

test('inspection looks at one entry without following links or opening it', { skip: skipWindows, timeout: 20_000 }, async () => {
  const pkg = outside({ 'a.txt': 'abc' });
  mkdirSync(path.join(pkg, 'dir'));
  writeFileSync(path.join(pkg, 'dir', 'inner.txt'), 'x');
  symlinkSync(path.join(pkg, 'a.txt'), path.join(pkg, 'link'));
  symlinkSync(path.join(pkg, 'dir'), path.join(pkg, 'dir-link'));
  execFileSync('mkfifo', [path.join(pkg, 'pipe')]);
  const { dialect, calls } = spy();
  const reader = createConfinedReader({ dialect });
  const file = await reader.inspect(pkg, 'a.txt');
  assert.deepEqual([file.kind, file.size], ['file', 3]);
  assert.ok(typeof file.changedMs === 'number');
  assert.equal((await reader.inspect(pkg, 'dir')).kind, 'directory');
  assert.equal((await reader.inspect(pkg, '')).kind, 'directory');
  assert.deepEqual(await reader.inspect(pkg, 'link'), { kind: 'link', size: null, changedMs: null });
  assert.deepEqual(await reader.inspect(pkg, 'dir-link/inner.txt'), { kind: 'link', size: null, changedMs: null }, 'behind a link');
  assert.equal((await reader.inspect(pkg, 'pipe')).kind, 'other');
  assert.deepEqual(await reader.inspect(pkg, 'nothing'), { kind: 'missing', size: null, changedMs: null });
  assert.deepEqual(await reader.inspect(pkg, '../a.txt'), { kind: 'missing', size: null, changedMs: null });
  assert.deepEqual(await reader.inspect('relative', 'a.txt'), { kind: 'missing', size: null, changedMs: null });
  assert.ok(!calls.some(c => c.startsWith('open ')), 'nothing was opened');
});

test('no result holds an absolute path, and failures carry no error text', { skip: skipWindows }, async () => {
  const elsewhere = outside({ 'secret.md': 's' });
  const dir = project({ 'changes/add-export/proposal.md': 'p', 'bad.md': new Uint8Array([0]) });
  symlinkSync(elsewhere, path.join(dir, 'openspec', 'changes', 'add-export', 'out'));
  const reader = createConfinedReader();
  const root = await ready(reader, dir);
  const results = [
    await root.read('changes/add-export/proposal.md'), await root.read('changes/add-export/out/secret.md'), await root.read('changes/add-export/nope.md'), await root.read('bad.md'), await root.read('/abs'),
    await root.list('changes'), await root.list('changes/add-export/out'), await root.walk('changes'), await root.walk('changes/add-export/out'),
    await reader.open(path.join(scratch, 'nothing-here')), await reader.open('relative'),
    await reader.readBounded({ base: elsewhere, relative: 'secret.md', limitBytes: 10, mode: 'whole' }), await reader.readBounded({ base: elsewhere, relative: 'none.md', limitBytes: 10, mode: 'whole' }),
    await reader.inspect(elsewhere, 'secret.md'),
  ];
  const text = JSON.stringify(results);
  for (const forbidden of [scratch, realpathSync(scratch), tmpdir(), path.basename(dir), 'ENOENT', 'EACCES', 'ELOOP', 'EISDIR']) assert.ok(!text.includes(forbidden), forbidden);
  // The token is the one place a root is named, and it names nothing.
  assert.ok(!root.token.includes(path.basename(dir)));
});

test('a root whose openspec folder was swapped after it was opened refuses every read, list and walk', { skip: skipWindows }, async () => {
  const elsewhere = outside({ 'secret.md': 'TOP SECRET' });
  mkdirSync(path.join(elsewhere, 'changes'));
  writeFileSync(path.join(elsewhere, 'changes', 'proposal.md'), 'TOP SECRET');
  // No handle path (as on macOS), so only the inspection of the base can catch the swap.
  const { dialect } = spy({ handle: real => ({ stat: () => real.stat(), read: (b, p) => real.read(b, p), path: async () => null, close: () => real.close() }) });
  for (const how of ['link', 'other folder'] as const) {
    const dir = project({ 'changes/proposal.md': 'original' });
    const root = await ready(createConfinedReader({ dialect }), dir);
    renameSync(path.join(dir, 'openspec'), path.join(dir, 'openspec-old'));
    if (how === 'link') symlinkSync(elsewhere, path.join(dir, 'openspec'));
    else { mkdirSync(path.join(dir, 'openspec', 'changes'), { recursive: true }); writeFileSync(path.join(dir, 'openspec', 'changes', 'proposal.md'), 'replacement'); }
    const reason = how === 'link' ? 'file-linked' : 'file-unreadable';
    assert.deepEqual(await root.read('changes/proposal.md'), { state: 'not-read', reason }, how);
    assert.deepEqual(await root.list('changes'), { state: 'not-read', reason }, how);
    assert.deepEqual(await root.list(''), { state: 'not-read', reason }, how);
    assert.deepEqual(await root.walk('changes'), { files: [], skipped: [{ path: '', reason }], complete: false }, how);
  }
});

test('a folder whose name cannot be a relative path is listed with its true kind and its files are refused', { skip: skipWindows }, async () => {
  const dir = project({ 'changes/odd:name/proposal.md': 'p', 'changes/plain/proposal.md': 'p' });
  const root = await ready(createConfinedReader(), dir);
  const listed = await root.list('changes');
  assert.deepEqual(listed.state === 'listed' && listed.entries, [{ name: 'odd:name', kind: 'directory' }, { name: 'plain', kind: 'directory' }]);
  assert.deepEqual(await root.read('changes/odd:name/proposal.md'), { state: 'not-read', reason: 'path-refused' });
  const walked = await root.walk('changes');
  assert.deepEqual(walked.files, ['changes/plain/proposal.md']);
  assert.deepEqual(walked.skipped, [{ path: 'changes/odd:name', reason: 'path-refused' }]);
});

// ---------------------------------------------------------------------------------------------
// The Windows rules, through a dialect of their own
// ---------------------------------------------------------------------------------------------

interface WinNode { path: string; kind: EntryKind; ino: bigint; dev?: bigint; nlink?: bigint; reparse?: boolean; content?: Uint8Array; target?: string; modified?: number }
function windows(options: { realpath?: (file: string) => string | undefined; openAs?: (file: string, node: WinNode) => WinNode } = {}) {
  const nodes = new Map<string, WinNode>();
  const calls: string[] = [];
  const opened: string[] = [];
  let ino = 100n;
  const key = (p: string) => p.replaceAll('/', '\\').replace(/\\+$/, '').toLowerCase();
  const error = (code: string) => Object.assign(new Error('fs'), { code });
  const stat = (n: WinNode): DialectStat => ({ kind: n.kind, dev: n.dev ?? 1n, ino: n.ino, nlink: n.nlink ?? 1n, size: n.content?.length ?? 0, birthtimeNs: 5_000n, ctimeNs: 6_000n, changedMs: 6, modifiedMs: n.modified ?? 6, reparse: n.reparse ?? false });
  const add = (p: string, extra: Partial<WinNode> & { kind: EntryKind }) => {
    for (let parent = path.win32.dirname(p); parent !== path.win32.dirname(parent); parent = path.win32.dirname(parent)) if (!nodes.has(key(parent))) nodes.set(key(parent), { path: parent, kind: 'directory', ino: ino++ });
    nodes.set(key(p), { path: p, ino: ino++, ...extra });
  };
  const dialect: FsDialect = {
    flavor: 'win32',
    async lstat(file) { calls.push(`lstat ${file}`); const n = nodes.get(key(file)); return n ? stat(n) : null; },
    async realpath(file) {
      calls.push(`realpath ${file}`);
      const n = nodes.get(key(file));
      if (!n) throw error('ENOENT');
      return options.realpath?.(file) ?? (n.kind === 'link' && n.target ? n.target : n.path);
    },
    async open(file) {
      calls.push(`open ${file}`); opened.push(file);
      let n = nodes.get(key(file));
      if (!n) throw error('ENOENT');
      if (n.kind === 'link' && n.target) n = nodes.get(key(n.target))!;      // no no-follow flag on Windows: the open follows
      const current = options.openAs ? options.openAs(file, n) : n;
      return {
        async stat() { return stat(current); },
        async read(buffer, position) { const c = current.content ?? new Uint8Array(); const part = c.subarray(position, position + buffer.length); buffer.set(part); return part.length; },
        async path() { return null; },
        async close() { /* nothing */ },
      } satisfies DialectHandle;
    },
    async *entries(dir) {
      calls.push(`entries ${dir}`);
      const parent = key(dir);
      const found: DialectEntry[] = [];
      for (const [k, n] of nodes) if (path.win32.dirname(n.path) !== n.path && key(path.win32.dirname(n.path)) === parent) found.push({ name: path.win32.basename(n.path), kind: n.kind });
      yield* found;
    },
  };
  return { dialect, nodes, calls, opened, add };
}
const ROOT = 'C:\\Work\\Sample';
const BASE = `${ROOT}\\openspec`;
const text = (s: string) => new TextEncoder().encode(s);

function sampleWindows(options: Parameters<typeof windows>[0] = {}) {
  const w = windows(options);
  w.add(BASE, { kind: 'directory' });
  w.add(`${BASE}\\changes\\add-export`, { kind: 'directory' });
  w.add(`${BASE}\\changes\\add-export\\proposal.md`, { kind: 'file', content: text('# Add export\n') });
  w.add(`${BASE}\\changes\\add-export\\tasks.md`, { kind: 'file', content: text('- [ ] 1.1 x\n') });
  return w;
}

test('Windows: network, device and malformed directories are invalid before any file-system call', async () => {
  const w = sampleWindows();
  const before = w.calls.length;
  const reader = createConfinedReader({ dialect: w.dialect });
  for (const bad of ['\\\\server\\share\\project', '//server/share/project', '\\\\?\\C:\\Work\\Sample', '\\\\.\\C:\\Work\\Sample', '\\\\?\\UNC\\server\\share', 'C:Work', 'Work\\Sample', '/Work', 'C:\\Work\\..\\Sample', 'C:\\Work\\Sample\0', 'C:\\Work\\con'])
    assert.deepEqual(await reader.open(bad), { state: 'invalid' }, JSON.stringify(bad));
  assert.equal(w.calls.length, before);
});

test('Windows: a root opens, case does not change the token, native prefixes are reduced, network results are refused', async () => {
  const w = sampleWindows();
  const reader = createConfinedReader({ dialect: w.dialect });
  const root = await ready(reader, ROOT);
  assert.equal(root.facts.canonicalPath, ROOT);
  assert.equal(root.facts.confinementBase, BASE);
  assert.equal((await ready(reader, 'c:/work/sample/')).token, root.token);
  const prefixed = windows({ realpath: file => file.toLowerCase().endsWith('sample') ? `\\\\?\\${ROOT}` : file.toLowerCase().endsWith('openspec') ? `\\\\?\\${BASE}` : undefined });
  prefixed.add(BASE, { kind: 'directory' });
  assert.equal((await ready(createConfinedReader({ dialect: prefixed.dialect }), ROOT)).facts.canonicalPath, ROOT);
  // A mapped network drive resolves to a network path.
  const mapped = windows({ realpath: () => '\\\\server\\share\\Sample' });
  mapped.add(BASE, { kind: 'directory' });
  assert.deepEqual(await createConfinedReader({ dialect: mapped.dialect }).open(ROOT), { state: 'invalid' });
  const device = windows({ realpath: () => '\\\\?\\UNC\\server\\share\\Sample' });
  device.add(BASE, { kind: 'directory' });
  assert.deepEqual(await createConfinedReader({ dialect: device.dialect }).open(ROOT), { state: 'invalid' });
});

test('Windows: the openspec entry must be a real folder, whatever the link kind', async () => {
  const cases: [string, (w: ReturnType<typeof windows>) => void, string][] = [
    ['junction or symbolic link', w => w.add(BASE, { kind: 'link', target: 'C:\\Elsewhere' }), 'openspec-folder-unusable'],
    ['other reparse point', w => w.add(BASE, { kind: 'directory', reparse: true }), 'openspec-folder-unusable'],
    ['file', w => w.add(BASE, { kind: 'file' }), 'openspec-folder-unusable'],
    ['absent', w => w.add(ROOT, { kind: 'directory' }), 'no-openspec-folder'],
  ];
  for (const [label, arrange, expected] of cases) {
    const w = windows();
    arrange(w);
    assert.deepEqual(await createConfinedReader({ dialect: w.dialect }).open(ROOT), { state: expected }, label);
    assert.deepEqual(w.opened, [], label);
  }
  // Resolving to another spelling of the folder is accepted (case), to another folder is not.
  const w = sampleWindows({ realpath: file => file === BASE ? 'c:\\WORK\\sample\\OPENSPEC' : undefined });
  assert.equal((await createConfinedReader({ dialect: w.dialect }).open(ROOT)).state, 'ready');
  const moved = sampleWindows({ realpath: file => file === BASE ? 'C:\\Work\\Other\\openspec' : undefined });
  assert.deepEqual(await createConfinedReader({ dialect: moved.dialect }).open(ROOT), { state: 'openspec-folder-unusable' });
});

test('Windows: every folder and the file along a path are inspected before the file is opened', async () => {
  const w = sampleWindows();
  const root = await ready(createConfinedReader({ dialect: w.dialect }), ROOT);
  w.calls.length = 0;
  assert.deepEqual(await root.read('changes/add-export/proposal.md'), { state: 'read', text: '# Add export\n', bytes: 13 });
  assert.deepEqual(w.calls.slice(0, 4), [`lstat ${BASE}`, `lstat ${BASE}\\changes`, `lstat ${BASE}\\changes\\add-export`, `lstat ${BASE}\\changes\\add-export\\proposal.md`]);
  assert.ok(w.calls.indexOf(`open ${BASE}\\changes\\add-export\\proposal.md`) > 3, 'the open comes after the inspections');
  assert.deepEqual(w.opened, [`${BASE}\\changes\\add-export\\proposal.md`]);
});

test('Windows: a junction, a link or another reparse point anywhere on the way is refused and nothing is opened', async () => {
  const where: [string, string, Partial<WinNode> & { kind: EntryKind }][] = [
    ['a junction as a middle folder', 'changes\\add-export', { kind: 'link', target: 'C:\\Elsewhere\\add-export' }],
    ['a junction as the first folder', 'changes', { kind: 'link', target: 'C:\\Elsewhere' }],
    ['another reparse point as a folder', 'changes\\add-export', { kind: 'directory', reparse: true }],
    ['a link as the file', 'changes\\add-export\\proposal.md', { kind: 'link', target: 'C:\\Elsewhere\\secret.md' }],
    ['another reparse point as the file', 'changes\\add-export\\proposal.md', { kind: 'file', reparse: true, content: text('x') }],
  ];
  for (const [label, at, node] of where) {
    const w = sampleWindows();
    w.add('C:\\Elsewhere\\secret.md', { kind: 'file', content: text('SECRET') });
    w.add('C:\\Elsewhere\\add-export\\proposal.md', { kind: 'file', content: text('SECRET') });
    const root = await ready(createConfinedReader({ dialect: w.dialect }), ROOT);
    w.add(`${BASE}\\${at}`, node);
    const got = await root.read('changes/add-export/proposal.md');
    assert.deepEqual(got, { state: 'not-read', reason: 'file-linked' }, label);
    assert.deepEqual(w.opened, [], `${label}: opened nothing`);
  }
  // Walking and listing refuse them too.
  const w = sampleWindows();
  w.add(`${BASE}\\changes\\add-export\\linked`, { kind: 'link', target: 'C:\\Elsewhere' });
  w.add(`${BASE}\\changes\\add-export\\reparse`, { kind: 'directory', reparse: true });
  w.add(`${BASE}\\changes\\add-export\\reparse\\inner.md`, { kind: 'file', content: text('x') });
  const root = await ready(createConfinedReader({ dialect: w.dialect }), ROOT);
  const walked = await root.walk('changes/add-export');
  assert.deepEqual(walked.files, ['changes/add-export/proposal.md', 'changes/add-export/tasks.md']);
  assert.deepEqual(walked.skipped.map(s => [s.path, s.reason]).sort(), [['changes/add-export/linked', 'file-linked'], ['changes/add-export/reparse', 'file-linked']]);
  assert.deepEqual(await root.list('changes/add-export/linked'), { state: 'not-read', reason: 'file-linked' });
  assert.deepEqual(await root.list('changes/add-export/reparse'), { state: 'not-read', reason: 'file-linked' });
});

test('Windows: the open handle is compared with what was inspected (a link swapped in between inspection and opening on Windows is an accepted, untested race)', async () => {
  const swapped = sampleWindows({ openAs: (_file, node) => ({ ...node, ino: node.ino + 1n }) });
  assert.deepEqual(await (await ready(createConfinedReader({ dialect: swapped.dialect }), ROOT)).read('changes/add-export/proposal.md'), { state: 'not-read', reason: 'file-unreadable' });
  const otherVolume = sampleWindows({ openAs: (_file, node) => ({ ...node, dev: 9n }) });
  assert.deepEqual(await (await ready(createConfinedReader({ dialect: otherVolume.dialect }), ROOT)).read('changes/add-export/proposal.md'), { state: 'not-read', reason: 'file-unreadable' });
  const asFolder = sampleWindows({ openAs: (_file, node) => ({ ...node, kind: 'directory' }) });
  assert.deepEqual(await (await ready(createConfinedReader({ dialect: asFolder.dialect }), ROOT)).read('changes/add-export/proposal.md'), { state: 'not-read', reason: 'file-unreadable' });
  // No identity at all (a file id of zero) cannot establish that it is the same file.
  const noId = windows();
  noId.add(BASE, { kind: 'directory' });
  noId.add(`${BASE}\\a.md`, { kind: 'file', ino: 0n, content: text('x') });
  assert.deepEqual(await (await ready(createConfinedReader({ dialect: noId.dialect }), ROOT)).read('a.md'), { state: 'not-read', reason: 'file-unreadable' });
  // The unchanged file is read.
  assert.equal((await (await ready(createConfinedReader({ dialect: sampleWindows().dialect }), ROOT)).read('changes/add-export/proposal.md')).state, 'read');
});

test('Windows: device names, stream names and other ambiguous components are refused before the file system', async () => {
  const w = sampleWindows();
  const root = await ready(createConfinedReader({ dialect: w.dialect }), ROOT);
  const before = w.calls.length;
  for (const rel of ['changes/con/x.md', 'changes/add-export/nul', 'changes/add-export/aux.md', 'changes/add-export/proposal.md:stream', 'changes/add-export\\proposal.md', 'changes/add-export/name.', 'changes/add-export/na me ', 'C:/x', 'changes/add-export/a?b', 'changes/add-export/com1.txt'])
    assert.deepEqual(await root.read(rel), { state: 'not-read', reason: 'path-refused' }, rel);
  assert.equal(w.calls.length, before);
});

test('Windows: the bounded read and inspection apply the same rules', async () => {
  const w = windows();
  w.add('C:\\Prefix\\lib\\node_modules\\pkg\\package.json', { kind: 'file', content: text('{"name":"pkg"}') });
  w.add('C:\\Prefix\\lib\\node_modules\\pkg\\dist', { kind: 'link', target: 'C:\\Elsewhere' });
  w.add('C:\\Prefix\\lib\\node_modules\\pkg\\reparse.js', { kind: 'file', reparse: true });
  const reader = createConfinedReader({ dialect: w.dialect });
  const base = 'C:\\Prefix\\lib\\node_modules\\pkg';
  const got = await reader.readBounded({ base, relative: 'package.json', limitBytes: 100, mode: 'whole' });
  assert.equal(got.state === 'read' && Buffer.from(got.bytes).toString(), '{"name":"pkg"}');
  assert.deepEqual(await reader.readBounded({ base, relative: 'dist/cli.js', limitBytes: 100, mode: 'whole' }), { state: 'refused', reason: 'file-linked' });
  assert.deepEqual(await reader.readBounded({ base, relative: 'reparse.js', limitBytes: 100, mode: 'whole' }), { state: 'refused', reason: 'file-linked' });
  for (const badBase of ['\\\\server\\share\\pkg', '\\\\?\\C:\\Prefix', 'pkg', 'C:pkg'])
    assert.deepEqual(await reader.readBounded({ base: badBase, relative: 'package.json', limitBytes: 100, mode: 'whole' }), { state: 'refused', reason: 'path-refused' }, badBase);
  assert.deepEqual(await reader.inspect(base, 'dist'), { kind: 'link', size: null, changedMs: null });
  assert.equal((await reader.inspect(base, 'package.json')).kind, 'file');
  assert.deepEqual(w.opened, ['C:\\Prefix\\lib\\node_modules\\pkg\\package.json']);
});

test('Windows: size and text rules hold on this dialect too', async () => {
  const w = windows();
  w.add(BASE, { kind: 'directory' });
  w.add(`${BASE}\\big.md`, { kind: 'file', content: text('x'.repeat(50)) });
  w.add(`${BASE}\\bin.md`, { kind: 'file', content: new Uint8Array([1, 0, 2]) });
  const root = await ready(createConfinedReader({ dialect: w.dialect }), ROOT);
  assert.deepEqual(await root.read('big.md', 49), { state: 'not-read', reason: 'file-oversized' });
  assert.deepEqual(await root.read('big.md', 50), { state: 'read', text: 'x'.repeat(50), bytes: 50 });
  assert.deepEqual(await root.read('bin.md'), { state: 'not-read', reason: 'file-not-text' });
});

test('Windows: the openspec folder is inspected again before each read, so a root turned into a link refuses', async () => {
  const w = sampleWindows();
  const root = await ready(createConfinedReader({ dialect: w.dialect }), ROOT);
  w.add('C:\\Elsewhere\\changes\\add-export\\proposal.md', { kind: 'file', content: text('SECRET') });
  w.add(BASE, { kind: 'link', target: 'C:\\Elsewhere' });
  assert.deepEqual(await root.read('changes/add-export/proposal.md'), { state: 'not-read', reason: 'file-linked' });
  assert.deepEqual(await root.list('changes'), { state: 'not-read', reason: 'file-linked' });
  assert.deepEqual(await root.walk('changes'), { files: [], skipped: [{ path: '', reason: 'file-linked' }], complete: false });
  assert.deepEqual(w.opened, []);
  assert.deepEqual(w.calls.filter(c => c.startsWith('entries ')), []);
});

test('Windows: the time of a folder is the newest of itself and its own readable files, with nothing opened', async () => {
  const folder = `${BASE}\\changes\\add-export`;
  const w = sampleWindows();
  const file = (name: string, modified: number, extra: Partial<WinNode> = {}) => w.add(`${folder}\\${name}`, { kind: 'file', content: text('x'), modified, ...extra });
  w.add(folder, { kind: 'directory', modified: 100 });
  const root = await ready(createConfinedReader({ dialect: w.dialect }), ROOT);
  assert.equal(await root.modifiedAt('changes/add-export'), 100);
  file('tasks.md', 300);
  assert.equal(await root.modifiedAt('changes/add-export'), 300);
  // A device name, a second name, another reparse point, a link, and a file further down give no time.
  file('aux.md', 900); file('notes.md', 900, { nlink: 2n }); file('cloud.md', 900, { reparse: true }); file('link.md', 900, { kind: 'link' }); file('specs\\export\\spec.md', 900);
  assert.equal(await root.modifiedAt('changes/add-export'), 300);
  for (const refused of ['', '..', 'changes/../changes', 'changes\\add-export', 'C:/Work', 'changes/con', 'changes/missing', 'changes/add-export/tasks.md']) assert.equal(await root.modifiedAt(refused), null, refused);
  // The names asked for are looked at only when the listing was cut, and only directly in the folder.
  assert.equal(await root.modifiedAt('changes/add-export', ['link.md', 'specs/export/spec.md']), 300);
  for (let i = 0; i < OPENSPEC_LIMITS.workedOnEntries; i++) file(`more-${i}.md`, 200);
  file('later.md', 400);
  assert.equal(await root.modifiedAt('changes/add-export', ['later.md', 'specs/export/spec.md', '../x.md']), 400);
  assert.deepEqual(w.opened, []);
  // A junction on the way.
  w.add(`${BASE}\\changes\\elsewhere`, { kind: 'link', target: folder });
  assert.equal(await root.modifiedAt('changes/elsewhere'), null);
  w.add(`${BASE}\\changes`, { kind: 'directory', reparse: true });
  assert.equal(await root.modifiedAt('changes/add-export'), null);
});

test('Windows: a file with another hard link is not read', async () => {
  const w = sampleWindows();
  w.add(`${BASE}\\changes\\add-export\\linked.md`, { kind: 'file', nlink: 2n, content: text('SECRET') });
  const root = await ready(createConfinedReader({ dialect: w.dialect }), ROOT);
  assert.deepEqual(await root.read('changes/add-export/linked.md'), { state: 'not-read', reason: 'file-unreadable' });
  assert.equal((await root.read('changes/add-export/proposal.md')).state, 'read');
  const reader = createConfinedReader({ dialect: w.dialect });
  assert.deepEqual(await reader.readBounded({ base: `${BASE}\\changes\\add-export`, relative: 'linked.md', limitBytes: 100, mode: 'whole' }), { state: 'refused', reason: 'file-unreadable' });
  assert.equal((await reader.inspect(`${BASE}\\changes\\add-export`, 'linked.md')).kind, 'other');
});
