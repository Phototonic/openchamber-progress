import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { linkSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, truncateSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createConfinedReader } from '../../service/openspec-root.ts';
import { COMMAND_CHANGE_BYTES, checkChangeFiles, checkRootFiles } from '../../service/openspec-precheck.ts';
import { OPENSPEC_LIMITS, type ConfinedRoot, type Gap } from '../../shared/openspec.ts';
import { canCreateLinks } from './openspec-fixture.ts';

// The check of the files the command reads by itself, over the real confined reader on temporary roots. No command is started here and no
// device is touched. Synthetic names only.

const posix = process.platform !== 'win32';
const links = canCreateLinks();
const scratch = realpathSync(mkdtempSync(path.join(tmpdir(), 'openspec-precheck-')));
after(() => rmSync(scratch, { recursive: true, force: true }));
let counter = 0;
const reader = createConfinedReader();

const CHANGE = 'changes/add-export';
interface Sample { dir: string; root: ConfinedRoot; at(relative: string): string; write(relative: string, content?: string): string; link(target: string, relative: string): void }
async function sample(): Promise<Sample> {
  const dir = path.join(scratch, `root-${++counter}`);
  const at = (relative: string): string => path.join(dir, 'openspec', ...relative.split('/'));
  const write = (relative: string, content = '# text\n'): string => { mkdirSync(path.dirname(at(relative)), { recursive: true }); writeFileSync(at(relative), content); return at(relative); };
  write('config.yaml', 'schema: spec-driven\n');
  write(`${CHANGE}/.openspec.yaml`, 'schema: spec-driven\n');
  write(`${CHANGE}/proposal.md`); write(`${CHANGE}/tasks.md`, '- [ ] one\n'); write(`${CHANGE}/specs/export/spec.md`);
  const opened = await reader.open(dir);
  assert.equal(opened.state, 'ready');
  return {
    dir, root: (opened as { root: ConfinedRoot }).root, at, write,
    link(target, relative) { mkdirSync(path.dirname(at(relative)), { recursive: true }); rmSync(at(relative), { force: true }); symlinkSync(target, at(relative)); },
  };
}
const ofRoot = (s: Sample, store: string | null = null): Promise<Gap | null> => checkRootFiles(reader, s.root, store);
const ofChange = (s: Sample) => checkChangeFiles(reader, s.root, 'add-export');
const passes = { refused: null, linked: false };

test('an ordinary root passes, with or without the optional files', async () => {
  const s = await sample();
  s.write('schemas/notes-flow/schema.yaml', 'name: notes-flow\n'); s.write('schemas/notes-flow/templates/tasks.md'); s.write('schemas/README.md');
  assert.equal(await ofRoot(s), null);
  assert.deepEqual(await ofChange(s), passes);
  for (const file of ['config.yaml', 'schemas', CHANGE]) rmSync(s.at(file), { recursive: true });
  mkdirSync(s.at(CHANGE));
  assert.equal(await ofRoot(s), null);
  assert.deepEqual(await ofChange(s), passes);
});

test('settings are regular files within the document limit', async () => {
  const over = '#'.repeat(OPENSPEC_LIMITS.documentBytes + 1);
  for (const file of ['config.yaml', 'config.yml', 'schemas/notes-flow/schema.yaml']) {
    const s = await sample();
    s.write(file, over.slice(1));
    assert.equal(await ofRoot(s), null, `${file} at the limit`);
    s.write(file, over);
    assert.deepEqual(await ofRoot(s), { reason: 'file-oversized', file });
    rmSync(s.at(file)); mkdirSync(s.at(file));
    if (!file.startsWith('schemas/')) assert.deepEqual(await ofRoot(s), { reason: 'file-unreadable', file }, 'a folder in its place');
  }
  const s = await sample();
  for (const file of [`${CHANGE}/.openspec.yaml`, `${CHANGE}/part/.openspec.yaml`]) {
    s.write(file, over);
    assert.deepEqual((await ofChange(s)).refused, { reason: 'file-oversized', file });
    rmSync(s.at(file));
  }
});

test('a link in the place of a file or folder the command reads is refused, wherever it leads', { skip: links ? false : 'links cannot be created here' }, async () => {
  for (const file of ['config.yaml', 'config.yml', 'schemas', 'schemas/notes-flow', 'schemas/notes-flow/schema.yaml']) {
    for (const target of ['inside', 'outside', 'nowhere']) {
      const s = await sample();
      s.link(target === 'inside' ? s.at(`${CHANGE}/proposal.md`) : path.join(scratch, target === 'outside' ? '' : 'absent'), file);
      assert.deepEqual(await ofRoot(s), { reason: 'file-linked', file }, target);
    }
  }
  for (const file of ['.openspec.yaml', 'part/.openspec.yaml', 'tasks.md', 'specs', 'specs/loose.md', 'specs/export/NOTES.MD']) {
    const s = await sample();
    if (file === 'specs') rmSync(s.at(`${CHANGE}/specs`), { recursive: true });
    s.link(s.at(`${CHANGE}/proposal.md`), `${CHANGE}/${file}`);
    assert.deepEqual((await ofChange(s)).refused, { reason: 'file-linked', file: `${CHANGE}/${file}` });
  }
  const s = await sample();
  symlinkSync(s.at(CHANGE), s.at('changes/linked-change'));
  assert.equal((await checkChangeFiles(reader, s.root, 'linked-change')).refused?.reason, 'file-linked');
});

test('a link the command does not read through is noted, and an editor\'s lock is ignored', { skip: links ? false : 'links cannot be created here' }, async () => {
  for (const file of ['notes.md', 'design.md', 'specs/export/spec.md', 'images']) {
    const s = await sample();
    s.link(s.at(`${CHANGE}/proposal.md`), `${CHANGE}/${file}`);
    assert.deepEqual(await ofChange(s), { refused: null, linked: true }, file);
  }
  const s = await sample();
  s.link('someone@example.1234', `${CHANGE}/.#tasks.md`);
  assert.deepEqual(await ofChange(s), passes);
});

test('a second hard link to a file the command reads is refused', { skip: posix ? false : 'the case needs a POSIX file system' }, async () => {
  const s = await sample();
  linkSync(s.at('config.yaml'), s.at('config-copy.yaml'));
  assert.deepEqual(await ofRoot(s), { reason: 'file-unreadable', file: 'config.yaml' });
  for (const file of ['.openspec.yaml', 'tasks.md', 'specs/loose.md']) {
    const other = await sample();
    if (file === 'specs/loose.md') other.write(`${CHANGE}/${file}`);
    linkSync(other.at(`${CHANGE}/${file}`), path.join(other.dir, 'copy'));
    assert.deepEqual((await ofChange(other)).refused, { reason: 'file-unreadable', file: `${CHANGE}/${file}` });
  }
});

test('an entry that is no regular file is refused without being opened', { skip: posix ? false : 'the case needs named pipes', timeout: 10_000 }, async () => {
  const pipe = (file: string): void => { rmSync(file, { force: true }); execFileSync('mkfifo', [file]); };
  const s = await sample();
  pipe(s.at('config.yaml'));
  assert.deepEqual(await ofRoot(s), { reason: 'file-unreadable', file: 'config.yaml' });
  for (const file of ['.openspec.yaml', 'tasks.md', 'specs/loose.md']) {
    const other = await sample();
    pipe(other.at(`${CHANGE}/${file}`));
    assert.deepEqual((await ofChange(other)).refused, { reason: 'file-unreadable', file: `${CHANGE}/${file}` });
  }
});

test('the files of one change are bounded together, and a walk that did not reach all of them is refused', async () => {
  const s = await sample();
  // Sparse files: sizes without the bytes.
  s.write(`${CHANGE}/tasks/one.md`); s.write(`${CHANGE}/tasks/two.md`);
  truncateSync(s.at(`${CHANGE}/tasks/one.md`), COMMAND_CHANGE_BYTES / 2);
  assert.deepEqual(await ofChange(s), passes, 'a file over the document limit is still the command\'s to count');
  truncateSync(s.at(`${CHANGE}/tasks/two.md`), COMMAND_CHANGE_BYTES / 2 + 1);
  assert.deepEqual((await ofChange(s)).refused, { reason: 'file-oversized', file: `${CHANGE}/tasks/two.md` });
  const deep = await sample();
  deep.write(`${CHANGE}/${Array.from({ length: OPENSPEC_LIMITS.walkDepth + 1 }, () => 'a').join('/')}/file.md`);
  assert.equal((await ofChange(deep)).refused?.reason, 'bound-reached');
  const wide = await sample();
  mkdirSync(wide.at(`${CHANGE}/many`));
  for (let i = 0; i <= OPENSPEC_LIMITS.walkEntries; i++) writeFileSync(wide.at(`${CHANGE}/many/${i}`), '');
  assert.deepEqual((await ofChange(wide)).refused, { reason: 'bound-reached' });
});

test('a name the service cannot address is refused, not passed over', { skip: posix ? false : 'the names need a POSIX file system' }, async () => {
  const s = await sample();
  s.write(`${CHANGE}/specs/a:b/note.md`);
  assert.equal((await ofChange(s)).refused?.reason, 'path-refused');
  const schemas = await sample();
  schemas.write('schemas/a:b/schema.yaml');
  assert.equal((await ofRoot(schemas))?.reason, 'path-refused');
});

test('a store\'s identity file is checked only for a store, and never named', { skip: links ? false : 'links cannot be created here' }, async () => {
  const s = await sample();
  mkdirSync(path.join(s.dir, '.openspec-store'));
  writeFileSync(path.join(s.dir, '.openspec-store', 'store.yaml'), 'id: shared-specs\n');
  assert.equal(await ofRoot(s, 'shared-specs'), null);
  rmSync(path.join(s.dir, '.openspec-store', 'store.yaml'));
  symlinkSync(s.at('config.yaml'), path.join(s.dir, '.openspec-store', 'store.yaml'));
  assert.deepEqual(await ofRoot(s, 'shared-specs'), { reason: 'file-linked' });
  assert.equal(await ofRoot(s), null);
});

test('the module opens no file and names no file-system, path or process module', () => {
  const source = readFileSync(new URL('../../service/openspec-precheck.ts', import.meta.url), 'utf8');
  assert.deepEqual([...source.matchAll(/from\s+['"]([^'"]+)['"]/g)].map(match => match[1]), ['../shared/openspec.ts']);
  assert.doesNotMatch(source.replace(/\/\/.*$/gm, ''), /\.read(?:Bounded)?\(/);
});
