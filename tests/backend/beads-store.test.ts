import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  appendFileSync, chmodSync, cpSync, linkSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, truncateSync, unlinkSync,
  utimesSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createBeadsStores, type BeadsStoreSearch, type FoundBeadsStore } from '../../service/beads-store.ts';
import type { FsDialect } from '../../service/openspec-root.ts';
import { BEADS_LIMITS, isBeadsStoreId, type BeadsStoreReason } from '../../shared/beads.ts';
import { DATA_FILES, JOURNAL, METADATA, OLD_TABLE, TABLE, WindowsFs, fault, nomsOf, plantStore, snapshot, watchedDialect } from './beads-fixture.ts';

// Finding a Beads store. Every folder is synthetic; `bd` is never started. Real-folder cases run on POSIX systems, the
// Windows rules run everywhere against a file system in memory. As for OpenSpec, a link swapped in between the inspection
// of a path and the open is a stated, untested limit on Windows: it can lead only to the same file.

const skipWindows = process.platform === 'win32' ? 'the case needs a POSIX file system' : false;
const scratch = mkdtempSync(path.join(realpathSync(tmpdir()), 'beads-store-'));
after(() => rmSync(scratch, { recursive: true, force: true }));
let counter = 0;
const folder = (name = 'project'): string => { const dir = path.join(scratch, `${name}-${++counter}`); mkdirSync(dir); return dir; };
const project = (options?: Parameters<typeof plantStore>[1]): string => { const dir = folder(); plantStore(dir, options); return dir; };
const stores = createBeadsStores();

async function ready(search: Promise<BeadsStoreSearch>): Promise<FoundBeadsStore> {
  const found = await search;
  assert.equal(found.state, 'ready', JSON.stringify(found));
  return (found as { store: FoundBeadsStore }).store;
}
const refusal = async (directory: string, listed?: string[], from = stores): Promise<unknown> => { const found = await from.find({ directory, listed }); return found.state === 'refused' ? found.reason : found.state; };
/** The reason of the first step that refuses: finding the store, or looking at its data. */
async function reasonOf(directory: string): Promise<unknown> {
  const found = await stores.find({ directory });
  if (found.state !== 'ready') return found.state === 'refused' ? found.reason : found.state;
  const mark = await found.store.mark();
  return mark.ok ? 'readable' : mark.reason;
}

// ---------------------------------------------------------------------------------------------
// The folder and its metadata
// ---------------------------------------------------------------------------------------------

test('the store of a project is found, listed and left exactly as it was', { skip: skipWindows }, async () => {
  const dir = project();
  const before = snapshot(dir);
  const dialect = watchedDialect();
  const store = await ready(createBeadsStores({ dialect }).find({ directory: `${dir}/` }));
  assert.equal(isBeadsStoreId(store.id), true);
  assert.deepEqual([store.id.projectId, store.id.database, store.location], [METADATA.project_id, 'demo', 'project']);
  assert.deepEqual(store.folders, [dir]);
  const contents = await store.contents();
  assert.equal(contents.state, 'listed');
  if (contents.state !== 'listed') return;
  assert.deepEqual(contents.files.map(f => f.folder === 'oldgen' ? `oldgen/${f.name}` : f.name).sort(), Object.keys(DATA_FILES).sort());
  assert.equal(contents.bytes, Object.values(DATA_FILES).join('').length);
  assert.deepEqual(await store.mark(), { ok: true, mark: contents.mark });
  // Only the two small files were opened; the project's settings, hooks and export were not even looked at.
  assert.deepEqual([...new Set(dialect.opened)], [path.join(dir, '.beads', 'metadata.json')]);
  assert.equal(dialect.touched.some(file => /\.env|config\.yaml|hooks|jsonl|repo_state/.test(file)), false);
  assert.deepEqual(snapshot(dir), before);
});

test('no `.beads` folder is a statement, an unusable directory is invalid before the file system is touched', { skip: skipWindows }, async () => {
  assert.deepEqual(await stores.find({ directory: folder() }), { state: 'none' });
  assert.deepEqual(await stores.find({ directory: path.join(scratch, 'missing') }), { state: 'none' });
  const dialect = watchedDialect();
  for (const directory of ['', 'relative', '/a/../b', '/a\0b', `/${'x'.repeat(5000)}`]) assert.deepEqual(await createBeadsStores({ dialect }).find({ directory }), { state: 'invalid' });
  assert.deepEqual(dialect.touched, []);
});

test('the metadata must name an embedded store, a project id and a plain database name', { skip: skipWindows }, async () => {
  const cases: [unknown, BeadsStoreReason][] = [
    [{ ...METADATA, dolt_mode: 'server', dolt_server_host: '203.0.113.7', dolt_server_port: 3307 }, 'store-not-embedded'],
    [{ ...METADATA, dolt_mode: undefined }, 'store-not-embedded'], [{ ...METADATA, dolt_mode: 'Embedded' }, 'store-not-embedded'],
    [{ ...METADATA, backend: 'sqlite' }, 'store-not-embedded'], [{ ...METADATA, backend: undefined }, 'store-not-embedded'],
    [{ ...METADATA, project_id: undefined }, 'metadata-unusable'], [{ ...METADATA, project_id: '../x' }, 'metadata-unusable'], [{ ...METADATA, project_id: 7 }, 'metadata-unusable'],
    ...[undefined, '', '..', '../other', 'a/b', 'a\\b', 'con', 'x'.repeat(65), ['demo']].map(name => [{ ...METADATA, dolt_database: name }, 'database-name-refused'] as [unknown, BeadsStoreReason]),
    [[METADATA], 'metadata-unusable'],
  ];
  for (const [metadata, reason] of cases) assert.equal(await refusal(project({ metadata })), reason, JSON.stringify(metadata));
  for (const text of ['', '{', 'null', '7', `${JSON.stringify(METADATA)}${' '.repeat(BEADS_LIMITS.metadataBytes)}`, '\0']) {
    const dir = project();
    writeFileSync(path.join(dir, '.beads', 'metadata.json'), text);
    assert.equal(await refusal(dir), 'metadata-unusable', JSON.stringify(text.slice(0, 20)));
  }
  const dir = project();
  unlinkSync(path.join(dir, '.beads', 'metadata.json'));
  assert.equal(await refusal(dir), 'metadata-unusable');
  linkSync(path.join(project(), '.beads', 'metadata.json'), path.join(dir, '.beads', 'metadata.json'));
  assert.equal(await refusal(dir), 'metadata-unusable', 'a second name of a file elsewhere is not read');
});

test('a `.beads` that is not a folder is unusable', { skip: skipWindows }, async () => {
  const dir = folder();
  writeFileSync(path.join(dir, '.beads'), 'text');
  assert.equal(await refusal(dir), 'beads-folder-unusable');
  const denied = createBeadsStores({ dialect: watchedDialect({ lstat: async (file, real) => { if (file.endsWith('.beads')) throw fault('EACCES'); return real(); } }) });
  assert.equal(await refusal(project(), [], denied), 'beads-folder-unusable');
});

// ---------------------------------------------------------------------------------------------
// Links and layout
// ---------------------------------------------------------------------------------------------

test('a link anywhere on the way is refused and nothing behind it is opened', { skip: skipWindows }, async () => {
  const noms = path.join('.beads', 'embeddeddolt', 'demo', '.dolt', 'noms');
  const places = ['.beads', path.join('.beads', 'metadata.json'), path.join('.beads', 'embeddeddolt'), path.join('.beads', 'embeddeddolt', 'demo'), path.join('.beads', 'embeddeddolt', 'demo', '.dolt'),
    noms, path.join(noms, 'oldgen'), path.join(noms, 'manifest'), path.join(noms, TABLE), path.join(noms, 'oldgen', OLD_TABLE)];
  for (const place of places) {
    const dir = project();
    const elsewhere = path.join(folder('elsewhere'), 'moved');
    renameSync(path.join(dir, place), elsewhere);
    symlinkSync(elsewhere, path.join(dir, place));
    assert.equal(await reasonOf(dir), 'store-linked', place);
  }
  // A second hard link: the file's other name may lie anywhere.
  const dir = project();
  const other = path.join(folder('elsewhere'), 'file');
  writeFileSync(other, 'private');
  linkSync(other, path.join(nomsOf(dir), 'a'.repeat(32)));
  assert.equal(await reasonOf(dir), 'store-linked');
});

test('known leftovers are skipped whatever they are, any other name is an unknown layout', { skip: skipWindows, timeout: 20_000 }, async () => {
  const dir = project();
  unlinkSync(path.join(nomsOf(dir), 'journal.idx'));
  symlinkSync('/etc/hostname', path.join(nomsOf(dir), 'journal.idx'));
  const dialect = watchedDialect();
  const store = await ready(createBeadsStores({ dialect }).find({ directory: dir }));
  assert.equal((await store.mark()).ok, true);
  assert.equal(dialect.touched.some(file => /journal\.idx|LOCK|nbs_/.test(file)), false);

  const alterations: [string, (noms: string) => void][] = [
    ['a new name', noms => writeFileSync(path.join(noms, 'notes.txt'), '')], ['a letter outside the alphabet', noms => writeFileSync(path.join(noms, 'z'.repeat(32)), '')],
    ['a new folder', noms => mkdirSync(path.join(noms, 'newgen'))], ['a new name in oldgen', noms => writeFileSync(path.join(noms, 'oldgen', 'x'), '')], ['oldgen in oldgen', noms => mkdirSync(path.join(noms, 'oldgen', 'oldgen'))],
    ['a folder with a table name', noms => mkdirSync(path.join(noms, '0'.repeat(32)))], ['a pipe with a table name', noms => { execFileSync('mkfifo', [path.join(noms, '0'.repeat(32))]); }],
    ['a file as oldgen', noms => { rmSync(path.join(noms, 'oldgen'), { recursive: true }); writeFileSync(path.join(noms, 'oldgen'), ''); }],
    ['tables without a manifest', noms => unlinkSync(path.join(noms, 'manifest'))],
    ['a file as noms', noms => { rmSync(noms, { recursive: true }); writeFileSync(noms, ''); }],
  ];
  for (const [what, alter] of alterations) { const altered = project(); alter(nomsOf(altered)); assert.equal(await reasonOf(altered), 'store-layout-unknown', what); }
  const young = project();
  rmSync(path.join(nomsOf(young), 'oldgen'), { recursive: true });
  assert.equal(await reasonOf(young), 'readable', 'a store without an old generation');
});

test('files that macOS leaves beside the data are skipped, and only files', { skip: skipWindows }, async () => {
  const dir = project(), noms = nomsOf(dir);
  const markOf = async (dialect?: FsDialect): Promise<string> => { const mark = await (await ready(createBeadsStores({ dialect }).find({ directory: dir }))).mark(); assert.ok(mark.ok, JSON.stringify(mark)); return mark.mark; };
  const first = await markOf();
  const strays = ['.DS_Store', '._manifest', `._${JOURNAL}`, path.join('oldgen', '.DS_Store'), path.join('oldgen', '._manifest')];
  for (const stray of strays) writeFileSync(path.join(noms, stray), 'synthetic');
  assert.equal(await markOf(), first);
  // A file system may list names without their kind.
  const unnamed = watchedDialect({ entries: async function* (_directory, entries) { for await (const entry of entries()) yield { ...entry, kind: 'unknown' as const }; } });
  assert.equal(await markOf(unnamed), first);
  assert.equal(unnamed.opened.some(file => /DS_Store|\._/.test(file)), false);

  for (const stray of strays) for (const [what, plant, reason] of [
    ['folder', (file: string) => mkdirSync(file), 'store-layout-unknown'], ['pipe', (file: string) => { execFileSync('mkfifo', [file]); }, 'store-layout-unknown'],
    ['link', (file: string) => symlinkSync('/etc/hostname', file), 'store-linked'],
  ] as const) {
    const other = project();
    plant(path.join(nomsOf(other), stray));
    assert.equal(await reasonOf(other), reason, `${what} ${stray}`);
    const search = await ready(createBeadsStores({ dialect: watchedDialect({ entries: async function* (_directory, entries) { for await (const entry of entries()) yield { ...entry, kind: 'unknown' as const }; } }) }).find({ directory: other }));
    assert.deepEqual(await search.mark(), { ok: false, reason }, `${what} ${stray} of a kind not listed`);
  }
});

test('tracked files without data are a store that was not created here', { skip: skipWindows }, async () => {
  const dir = project({ data: false });
  assert.equal(await reasonOf(dir), 'store-not-created');
  mkdirSync(path.join(nomsOf(dir), 'oldgen'), { recursive: true });
  writeFileSync(path.join(nomsOf(dir), 'LOCK'), '');
  assert.equal(await reasonOf(dir), 'store-not-created');
});

test('size and file limits hold before anything is copied', { skip: skipWindows }, async () => {
  const large = project();
  const rest = Object.values(DATA_FILES).join('').length - DATA_FILES[TABLE]!.length;
  truncateSync(path.join(nomsOf(large), TABLE), BEADS_LIMITS.copyBytes - rest);
  assert.equal(await reasonOf(large), 'readable');
  truncateSync(path.join(nomsOf(large), TABLE), BEADS_LIMITS.copyBytes - rest + 1);
  assert.equal(await reasonOf(large), 'store-too-large');

  const many = project();
  const name = (n: number): string => n.toString(32).padStart(32, '0');
  for (let n = Object.keys(DATA_FILES).length; n < BEADS_LIMITS.copyFiles; n++) writeFileSync(path.join(nomsOf(many), n % 2 ? 'oldgen' : '', name(n)), '');
  assert.equal(await reasonOf(many), 'readable');
  writeFileSync(path.join(nomsOf(many), name(1)), '');
  assert.equal(await reasonOf(many), 'store-too-many-files');

  // A folder full of leftovers is not walked without an end.
  let yielded = 0;
  const endless = watchedDialect({ entries: async function* () { for (;;) yield { name: `nbs_manifest_${++yielded}`, kind: 'file' as const }; } });
  const store = await ready(createBeadsStores({ dialect: endless }).find({ directory: project() }));
  assert.deepEqual(await store.mark(), { ok: false, reason: 'store-too-many-files' });
  assert.ok(yielded < 20_000);
  yielded = 0;
  const strays = watchedDialect({ entries: async function* () { for (;;) yield { name: `._${++yielded}`, kind: 'file' as const }; } });
  assert.deepEqual(await (await ready(createBeadsStores({ dialect: strays }).find({ directory: project() }))).mark(), { ok: false, reason: 'store-too-many-files' });
  assert.ok(yielded < 20_000);
});

test('a store that cannot be read says so', { skip: skipWindows }, async () => {
  for (const code of ['EACCES', 'EIO']) {
    const dialect = watchedDialect({ entries: () => { throw fault(code); } });
    assert.deepEqual(await (await ready(createBeadsStores({ dialect }).find({ directory: project() }))).mark(), { ok: false, reason: 'store-unreadable' });
  }
  if (process.getuid?.() === 0) return;
  const dir = project();
  const store = await ready(stores.find({ directory: dir }));
  const contents = await store.contents();
  assert.ok(contents.state === 'listed');
  chmodSync(path.join(nomsOf(dir), TABLE), 0);
  assert.deepEqual(await store.open(contents.files.find(f => f.name === TABLE)!), { state: 'refused', reason: 'store-unreadable' });
});

// ---------------------------------------------------------------------------------------------
// Redirects and linked worktrees
// ---------------------------------------------------------------------------------------------

const redirect = (dir: string, text: string): string => { mkdirSync(path.join(dir, '.beads'), { recursive: true }); writeFileSync(path.join(dir, '.beads', 'redirect'), text); return dir; };

test('a redirect is followed once, and out of the project only into a listed folder', { skip: skipWindows }, async () => {
  const other = project();
  const dir = redirect(folder(), `# shared\n\n  ${other}/.beads/ \nignored\n`);
  const dialect = watchedDialect();
  assert.equal(await refusal(dir, [folder(), path.dirname(other), `${other}/.beads`], createBeadsStores({ dialect })), 'store-outside-projects', 'a parent of the project is not the project');
  assert.equal(dialect.touched.some(file => file.startsWith(path.join(other, '.beads') + path.sep)), false, 'nothing in it is looked at');
  const alias = path.join(scratch, 'alias');
  symlinkSync(other, alias);
  for (const listed of [[other], ['relative', `${alias}/`]]) {
    const store = await ready(stores.find({ directory: dir, listed }));
    assert.deepEqual([store.location, store.folders], ['listed-folder', [dir, other]]);
  }
  // Relative to the project folder, and inside the project no list is needed.
  const nested = redirect(folder(), 'sub/store/.beads');
  mkdirSync(path.join(nested, 'sub', 'store'), { recursive: true });
  plantStore(path.join(nested, 'sub', 'store'));
  assert.equal((await ready(stores.find({ directory: nested }))).location, 'project');
  // One hop: a second redirect is not followed.
  redirect(path.join(nested, 'sub', 'store'), '/nowhere/.beads');
  assert.equal((await ready(stores.find({ directory: nested }))).location, 'project');
  // Nothing but comments is no redirect.
  assert.equal((await ready(stores.find({ directory: redirect(project(), '# none\n') }))).location, 'project');
});

test('an unusable redirect never falls back to the folder it is in', { skip: skipWindows }, async () => {
  const file = path.join(folder(), 'file');
  writeFileSync(file, '');
  for (const text of ['/missing/.beads', '../missing', file, '/a\0b', `/${'x'.repeat(5000)}`, '#'.repeat(BEADS_LIMITS.redirectBytes + 1)]) assert.equal(await refusal(redirect(project(), text)), 'redirect-unusable', text.slice(0, 20));
  const other = project();
  const link = path.join(folder(), '.beads');
  symlinkSync(path.join(other, '.beads'), link);
  assert.equal(await refusal(redirect(project(), link), [other]), 'store-linked');
  const linked = project();
  symlinkSync(file, path.join(linked, '.beads', 'redirect'));
  assert.equal(await refusal(linked), 'store-linked');
  // A link on the way is judged by where it leads.
  const inside = redirect(folder(), 'shortcut/.beads');
  symlinkSync(other, path.join(inside, 'shortcut'));
  assert.equal(await refusal(inside), 'store-outside-projects');
});

test('a redirect whose own metadata names another database is refused, because `bd` would open that one', { skip: skipWindows }, async () => {
  const other = project();
  const dir = redirect(project({ data: false }), `${other}/.beads`);
  assert.equal((await ready(stores.find({ directory: dir, listed: [other] }))).id.database, 'demo');
  writeFileSync(path.join(dir, '.beads', 'metadata.json'), JSON.stringify({ ...METADATA, dolt_database: 'second' }));
  assert.equal(await refusal(dir, [other]), 'redirect-unusable');
});

/** What `git worktree add` leaves, made by hand. */
function worktreeOf(main: string, options: { pointer?: string; back?: string } = {}): string {
  const dir = folder('worktree');
  const record = path.join(main, '.git', 'worktrees', path.basename(dir));
  mkdirSync(record, { recursive: true });
  writeFileSync(path.join(dir, '.git'), `gitdir: ${options.pointer ?? record}\n`);
  writeFileSync(path.join(record, 'gitdir'), `${options.back ?? path.join(dir, '.git')}\n`);
  return dir;
}

test('a linked worktree uses the store of its main checkout unless it has data or a redirect of its own', { skip: skipWindows }, async () => {
  const main = project();
  const dir = worktreeOf(main);
  for (const tracked of [false, true]) {
    if (tracked) plantStore(dir, { data: false });
    const store = await ready(stores.find({ directory: dir }));
    assert.deepEqual([store.location, store.folders], ['main-checkout', [dir, main]]);
    assert.equal((await store.mark()).ok, true);
  }
  const redirected = redirect(worktreeOf(main), `${main}/.beads`);
  assert.equal((await ready(stores.find({ directory: redirected }))).location, 'main-checkout', 'the main checkout needs no listing');
  plantStore(dir);
  assert.equal((await ready(stores.find({ directory: dir }))).location, 'project');
  // Without a store in the main checkout the worktree's own folder is judged.
  const bare = worktreeOf(folder('main'));
  assert.deepEqual(await stores.find({ directory: bare }), { state: 'none' });
  plantStore(bare, { data: false });
  assert.equal(await reasonOf(bare), 'store-not-created');
  // Relative pointers, as newer Git can write them.
  const relative = worktreeOf(main);
  const record = path.join(main, '.git', 'worktrees', path.basename(relative));
  writeFileSync(path.join(relative, '.git'), `gitdir: ${path.relative(relative, record)}\n`);
  writeFileSync(path.join(record, 'gitdir'), `${path.relative(record, path.join(relative, '.git'))}\n`);
  assert.equal((await ready(stores.find({ directory: relative }))).location, 'main-checkout');
});

test('a folder that only claims to be a worktree of another project gets nothing from it', { skip: skipWindows }, async () => {
  const main = project();
  assert.deepEqual(await stores.find({ directory: worktreeOf(main, { back: path.join(folder(), '.git') }) }), { state: 'none' });
  const claims = folder();
  writeFileSync(path.join(claims, '.git'), `gitdir: ${main}/.git/worktrees/none\n`);
  assert.deepEqual(await stores.find({ directory: claims }), { state: 'none' });
  for (const pointer of [`${main}/.git/modules/x`, `${main}/worktrees/x`, 'nonsense']) assert.deepEqual(await stores.find({ directory: worktreeOf(main, { pointer }) }), { state: 'none' }, pointer);
});

test('a `.git` file or redirect full of blanks or slashes is judged quickly', { skip: skipWindows }, async () => {
  const started = performance.now(), fill = (mark: string, size: number) => `a${mark.repeat(size)}b`;
  for (const mark of [' ', '\t', '\\']) {
    const dir = folder();
    writeFileSync(path.join(dir, '.git'), `gitdir: ${fill(mark, 16_000)}\n`);
    for (let n = 0; n < 5; n++) assert.deepEqual(await stores.find({ directory: dir }), { state: 'none' });
  }
  assert.ok(performance.now() - started < 1000, `${Math.round(performance.now() - started)} ms`);
});

// ---------------------------------------------------------------------------------------------
// Identity and freshness
// ---------------------------------------------------------------------------------------------

test('the identity tells clones apart, survives writes and ends when the store is replaced', { skip: skipWindows }, async () => {
  const dir = project();
  const store = await ready(stores.find({ directory: dir }));
  const again = await ready(stores.find({ directory: dir }));
  assert.equal(store.matches(again.id), true);
  const clone = folder();
  cpSync(path.join(dir, '.beads'), path.join(clone, '.beads'), { recursive: true });
  const cloned = await ready(stores.find({ directory: clone }));
  assert.equal(cloned.id.projectId, store.id.projectId);
  assert.equal(store.matches(cloned.id), false);
  assert.equal(store.matches((await ready(createBeadsStores().find({ directory: dir }))).id), false, 'another service run');
  for (const change of [{ projectId: 'other' }, { database: 'other' }, { token: 'x' }]) assert.equal(store.matches({ ...store.id, ...change }), false);
  assert.equal(JSON.stringify(store.id).includes(path.basename(dir)), false);

  appendFileSync(path.join(nomsOf(dir), JOURNAL), 'more');
  writeFileSync(path.join(dir, '.beads', 'last-touched'), '');
  assert.equal(await store.stillCurrent(), true);
  renameSync(path.join(dir, '.beads'), path.join(dir, 'old'));
  assert.equal(await store.stillCurrent(), false);
  cpSync(path.join(dir, 'old'), path.join(dir, '.beads'), { recursive: true });
  assert.equal(await store.stillCurrent(), false);
  assert.deepEqual(await store.contents(), { state: 'conflict' });
  assert.deepEqual(await store.mark(), { ok: false, reason: 'conflict' });
});

test('a store that was found earlier sees a later change of its metadata and redirect', { skip: skipWindows }, async () => {
  const dir = project();
  const metadata = path.join(dir, '.beads', 'metadata.json');
  const store = await ready(stores.find({ directory: dir }));
  const before = await store.mark();
  writeFileSync(metadata, JSON.stringify({ ...METADATA, note: 'same store' }));
  const after = await store.mark();
  assert.ok(before.ok && after.ok);
  assert.notEqual(after.mark, before.mark);
  assert.deepEqual(after, await (await ready(stores.find({ directory: dir }))).mark());
  writeFileSync(metadata, JSON.stringify({ ...METADATA, dolt_mode: 'server' }));
  assert.deepEqual(await store.mark(), { ok: false, reason: 'store-not-embedded' });
  assert.deepEqual(await store.contents(), { state: 'refused', reason: 'store-not-embedded' });
  writeFileSync(metadata, JSON.stringify({ ...METADATA, project_id: '00000000-0000-4000-8000-000000000000' }));
  assert.deepEqual(await store.mark(), { ok: false, reason: 'conflict' });
  writeFileSync(metadata, JSON.stringify(METADATA));
  assert.equal((await store.mark()).ok, true);
  const other = project();
  writeFileSync(path.join(dir, '.beads', 'redirect'), path.join(other, '.beads'));
  assert.deepEqual(await store.mark(), { ok: false, reason: 'store-outside-projects' });
});

test('the mark follows every file that is copied, the metadata and the redirect, and nothing else', { skip: skipWindows }, async () => {
  const other = project();
  const dir = redirect(folder(), `${other}/.beads`);
  const markOf = async (): Promise<string> => { const mark = await (await ready(stores.find({ directory: dir, listed: [other] }))).mark(); assert.ok(mark.ok); return mark.mark; };
  const noms = nomsOf(other);
  const first = await markOf();
  assert.equal(await markOf(), first);
  for (const file of [path.join(noms, 'LOCK'), path.join(noms, 'journal.idx'), path.join(noms, 'nbs_table_1'), path.join(other, '.beads', 'issues.jsonl')]) writeFileSync(file, 'changed');
  for (const name of Object.keys(DATA_FILES)) readFileSync(path.join(noms, name));
  assert.equal(await markOf(), first, 'reading and known leftovers change nothing');
  let last = first;
  const manifest = path.join(noms, 'manifest');
  const changes: [string, () => void][] = [
    ['growth', () => appendFileSync(path.join(noms, JOURNAL), 'x')], ['a new table', () => writeFileSync(path.join(noms, '1'.repeat(32)), '')], ['a removed table', () => unlinkSync(path.join(noms, '1'.repeat(32)))],
    ['a replaced file of the same size', () => { writeFileSync(`${manifest}.new`, readFileSync(manifest)); renameSync(`${manifest}.new`, manifest); }],
    ['a rewrite that keeps size and time', () => { const { atime, mtime, size } = statSync(manifest); writeFileSync(manifest, 'x'.repeat(size)); utimesSync(manifest, atime, mtime); }],
    ['the metadata', () => writeFileSync(path.join(other, '.beads', 'metadata.json'), `${JSON.stringify(METADATA)}\n`)],
    ['the redirect', () => writeFileSync(path.join(dir, '.beads', 'redirect'), `${other}/.beads\n`)],
  ];
  for (const [what, change] of changes) { change(); const mark = await markOf(); assert.notEqual(mark, last, what); last = mark; }
});

test('a file swapped between the listing and the open is not read', { skip: skipWindows, timeout: 20_000 }, async () => {
  const swaps: [string, (file: string, noms: string) => void, unknown][] = [
    ['another file', file => { writeFileSync(`${file}.x`, DATA_FILES[TABLE]!); renameSync(`${file}.x`, file); }, { state: 'changed', otherwise: 'store-changing' }],
    ['a longer file', file => appendFileSync(file, 'x'), { state: 'changed', otherwise: 'store-changing' }],
    ['no file', file => unlinkSync(file), { state: 'changed', otherwise: 'store-changing' }],
    ['a link', file => { unlinkSync(file); symlinkSync('/etc/hostname', file); }, { state: 'refused', reason: 'store-linked' }],
    ['a second name', (file, noms) => linkSync(file, path.join(noms, '..', 'second')), { state: 'refused', reason: 'store-linked' }],
  ];
  for (const moment of ['before the lookup', 'after the lookup'] as const) for (const [what, swap, expected] of swaps) {
    const dir = project();
    const file = path.join(nomsOf(dir), TABLE);
    let armed = false;
    const dialect = watchedDialect({ open: async (_file, real) => { if (armed) { armed = false; swap(file, nomsOf(dir)); } return real(); } });
    const store = await ready(createBeadsStores({ dialect }).find({ directory: dir }));
    const contents = await store.contents();
    assert.ok(contents.state === 'listed');
    if (moment === 'after the lookup') armed = true; else swap(file, nomsOf(dir));
    assert.deepEqual(await store.open(contents.files.find(f => f.name === TABLE)!), expected, `${what}, ${moment}`);
  }
});

test('a folder swapped for a link after the listing gives no file from behind it', { skip: skipWindows }, async () => {
  const dir = project(), other = project();
  const store = await ready(stores.find({ directory: dir }));
  const contents = await store.contents();
  assert.ok(contents.state === 'listed');
  renameSync(nomsOf(dir), `${nomsOf(dir)}-moved`);
  symlinkSync(nomsOf(other), nomsOf(dir));
  for (const file of contents.files) assert.deepEqual(await store.open(file), { state: 'refused', reason: 'store-linked' });
});

// ---------------------------------------------------------------------------------------------
// Windows rules
// ---------------------------------------------------------------------------------------------

test('Windows: a store is found by drive paths in any letter case, and network or device forms are never touched', async () => {
  const w = new WindowsFs();
  w.plantStore('C:\\Work\\Sample');
  const windows = createBeadsStores({ dialect: w.dialect });
  const store = await ready(windows.find({ directory: 'C:\\Work\\Sample' }));
  assert.equal(store.matches((await ready(windows.find({ directory: 'c:/WORK/sample/' }))).id), true);
  assert.equal((await store.mark()).ok, true);
  w.calls.length = 0;
  for (const directory of ['\\\\server\\share', '//server/share', '\\\\?\\C:\\Work', '\\\\.\\C:', 'C:Work', '\\Work', 'C:\\Work\\con']) assert.deepEqual(await windows.find({ directory }), { state: 'invalid' }, directory);
  assert.deepEqual(w.calls, []);
  for (const target of ['\\\\server\\share\\.beads', '//server/share/.beads', '\\\\?\\C:\\Work\\Other\\.beads', '\\Work\\Other\\.beads', 'C:other', 'sub\\..\\con\\.beads']) {
    w.file('C:\\Work\\Sample\\.beads\\redirect', target);
    assert.equal(await refusal('C:\\Work\\Sample', [], windows), 'redirect-unusable', target);
  }
  assert.equal(w.calls.some(call => /server|\?/.test(call)), false);
});

test('Windows: a listed folder and a main checkout are compared without letter case', async () => {
  const w = new WindowsFs();
  w.plantStore('C:\\Work\\Main');
  w.file('C:\\Work\\Sample\\.beads\\redirect', 'c:/work/MAIN/.beads');
  const windows = createBeadsStores({ dialect: w.dialect });
  assert.equal(await refusal('C:\\Work\\Sample', [], windows), 'store-outside-projects');
  assert.equal((await ready(windows.find({ directory: 'C:\\Work\\Sample', listed: ['C:\\WORK\\main'] }))).location, 'listed-folder');
  w.mkdirs('C:\\Work\\Tree');
  w.file('C:\\Work\\Tree\\.git', 'gitdir: C:/Work/Main/.git/worktrees/Tree\n');
  w.file('C:\\Work\\Main\\.git\\worktrees\\Tree\\gitdir', 'c:/work/tree/.git\n');
  assert.equal((await ready(windows.find({ directory: 'C:\\Work\\Tree' }))).location, 'main-checkout');
  w.file('C:\\Work\\Tree\\.git', 'gitdir: //server/share/.git/worktrees/Tree\n');
  w.calls.length = 0;
  assert.deepEqual(await windows.find({ directory: 'C:\\Work\\Tree' }), { state: 'none' });
  assert.equal(w.calls.some(call => call.includes('server')), false);
});

test('Windows: a junction, another reparse point or a second hard link anywhere on the way is refused', async () => {
  const noms = 'C:\\Work\\Sample\\.beads\\embeddeddolt\\demo\\.dolt\\noms';
  for (const place of ['C:\\Work\\Sample\\.beads', 'C:\\Work\\Sample\\.beads\\embeddeddolt', noms, `${noms}\\oldgen`, `${noms}\\${TABLE}`]) for (const how of ['junction', 'reparse', 'hard link'] as const) {
    const w = new WindowsFs();
    w.plantStore('C:\\Work\\Sample');
    const node = w.node(place)!;
    if (how === 'hard link') { if (node.kind !== 'file') continue; node.nlink = 2n; }
    else if (how === 'reparse') node.reparse = true;
    else { w.mkdirs('C:\\Decoy'); w.drop(place); w.add(place, 'link', { target: 'C:\\Decoy' }); }
    const found = await createBeadsStores({ dialect: w.dialect }).find({ directory: 'C:\\Work\\Sample' });
    const reason = found.state === 'ready' ? await found.store.mark().then(mark => mark.ok || mark.reason) : found.state === 'refused' ? found.reason : found.state;
    assert.equal(reason, 'store-linked', `${place} ${how}`);
  }
});

test('Windows: a file that another program holds is looked at again, then the store is unreadable', async () => {
  const w = new WindowsFs();
  w.plantStore('C:\\Work\\Sample');
  const store = await ready(createBeadsStores({ dialect: w.dialect }).find({ directory: 'C:\\Work\\Sample' }));
  w.faults.push({ op: 'lstat', match: /manifest$/, code: 'EBUSY', times: 2 });
  assert.equal((await store.mark()).ok, true);
  w.faults.push({ op: 'lstat', match: /manifest$/, code: 'EPERM', times: 99 });
  assert.deepEqual(await store.mark(), { ok: false, reason: 'store-unreadable' });
});

test('the manifest is let go before anything else is looked at, because an open one stops bd on Windows', async () => {
  const w = new WindowsFs(), place = 'C:\\Work\\Sample\\.beads\\embeddeddolt\\demo\\.dolt\\noms\\manifest';
  w.plantStore('C:\\Work\\Sample');
  let held = 0, swap = (): void => undefined;
  const dialect: FsDialect = {
    ...w.dialect,
    lstat: file => { if (w.reading.some(open => open.endsWith('manifest'))) held++; return w.dialect.lstat(file); },
    open: async file => { const handle = await w.dialect.open(file); return { ...handle, close: async () => { await handle.close(); if (file === place) swap(); } }; },
  };
  const store = await ready(createBeadsStores({ dialect }).find({ directory: 'C:\\Work\\Sample' }));
  const contents = await store.contents();
  assert.ok(contents.state === 'listed');
  const manifests = contents.files.filter(file => file.name === 'manifest');
  assert.equal(manifests.length, 2);
  for (const file of manifests) {
    const opened = await store.open(file);
    assert.ok(opened.state === 'open');
    assert.deepEqual([w.reading, held], [[], 0]);
    const buffer = new Uint8Array(file.size + 1), text = DATA_FILES[file.folder === 'noms' ? 'manifest' : 'oldgen/manifest']!;
    assert.equal(await opened.handle.read(buffer, 0), file.size);
    assert.equal(Buffer.from(buffer.subarray(0, file.size)).toString(), text);
    assert.deepEqual([await opened.handle.read(buffer, 4), await opened.handle.read(buffer, file.size)], [file.size - 4, 0]);
    await opened.handle.close();
  }
  // What was read is still only used when the way led to the file that was listed.
  swap = () => { w.drop(place); w.file(place, DATA_FILES.manifest!); };
  assert.deepEqual(await store.open(manifests.find(file => file.folder === 'noms')!), { state: 'changed', otherwise: 'store-changing' });
});
