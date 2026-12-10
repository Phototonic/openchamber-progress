/**
 * Checks of the OpenSpec fixture corpus, the pinned replies, the lock folders, the stand-in command and the helper.
 * No network and no real release: the pins are regenerated only by scripts/openspec-fixtures.ts, which installs
 * each release from its committed lock files and reads the corpus through run folders. Synthetic names only.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join, sep } from 'node:path';
import {
  argsKey, compareVersions, canCreateLinks, canMakeUnreadable, comparePins, copyRoot, corpusRootNames, FIXED_MTIME, GLOBAL_COMMANDS, INERT_CMD,
  installRefusedForm, installStandin, isAlive, killIfAlive, makeRunFolder, PINS_DIR, pinFileName, pinProblems, pinSetNames, pinText,
  pinValueProblems, readPinSet, readRecords, REAL_DIR, REFUSED_FORMS, replacementsFor, rootCommands, rootPinSets, runStandin, sanitize,
  snapshotTree, STORE_ID, STORE_TOKEN, storeCommands, SYNTHETIC_ROOT, testedReleases, RUN_TOKEN, INSTALL_TOKEN,
  ROOTS_DIR, STORES_DIR, prefixLayout, disposableEnv, installRelease, pinSetSource, treeDigest, TREE_DIGEST_FILE, type PinFile, type StandinVariant,
} from './openspec-fixture.ts';

const links = canCreateLinks();
const sandbox: string[] = [];
function temp(label: string): string {
  const dir = mkdtempSync(join(realpathSync(tmpdir()), `openspec-fixtures-${label}-`));
  sandbox.push(dir);
  return dir;
}
test.after(() => {
  for (const dir of sandbox) {
    for (const entry of existsSync(dir) ? readdirSync(dir, { recursive: true, encoding: 'utf8' }) : []) {
      try { chmodSync(join(dir, entry), lstatSync(join(dir, entry)).isDirectory() ? 0o755 : 0o644); } catch { /* ignore */ }
    }
    rmSync(dir, { recursive: true, force: true });
  }
});

const releases = testedReleases();
const pinsOf = (release: string, set: string) => readPinSet(join(PINS_DIR, release, set));

function walkFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(full, out); else out.push(full);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Lock folders

test('each tested minor has one lock folder that names exactly that release and installs without scripts', () => {
  assert.ok(releases.includes('2.2.0') && releases.includes('2.3.0'));
  assert.deepEqual(readdirSync(REAL_DIR).sort(compareVersions), releases, 'only lock folders of tested minors');
  for (const release of releases) {
    const dir = join(REAL_DIR, release);
    assert.deepEqual(readdirSync(dir).sort(), ['package-lock.json', 'package.json']);
    const manifest = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as { dependencies: Record<string, string>; private: boolean };
    assert.deepEqual(manifest.dependencies, { '@fission-ai/openspec': release }, 'an exact version, not a range');
    assert.equal(manifest.private, true);
    const lock = JSON.parse(readFileSync(join(dir, 'package-lock.json'), 'utf8')) as { lockfileVersion: number; packages: Record<string, { version?: string; resolved?: string; integrity?: string; hasInstallScript?: boolean }> };
    assert.ok(lock.lockfileVersion >= 3);
    assert.equal(lock.packages['node_modules/@fission-ai/openspec'].version, release);
    for (const [name, entry] of Object.entries(lock.packages)) {
      if (name === '') continue;
      assert.match(entry.resolved ?? '', /^https:\/\/registry\.npmjs\.org\//, `${name} comes from the public registry`);
      assert.match(entry.integrity ?? '', /^sha512-/, `${name} has an integrity hash`);
    }
  }
});

// ---------------------------------------------------------------------------
// Corpus

test('the corpus holds every required shape as plain files, and nothing that needs a link or a mode', () => {
  const names = corpusRootNames();
  for (const name of ['basic', 'tasks-edge', 'insert-before', 'insert-after', 'worktree-a', 'worktree-b', 'custom-schema', 'no-tracking', 'skipped-specs', 'canary', 'workdir-file', 'odd-name', 'empty']) assert.ok(names.includes(name), name);
  for (const name of names) assert.ok(statSync(join(ROOTS_DIR, name, 'openspec')).isDirectory(), `${name} has an openspec folder`);
  for (const file of [...walkFiles(ROOTS_DIR), ...walkFiles(STORES_DIR)]) assert.ok(!lstatSync(file).isSymbolicLink(), file);
  const read = (...parts: string[]) => readFileSync(join(ROOTS_DIR, ...parts), 'utf8');
  // two active changes, a proposal-only change, archived with unchecked tasks
  const basic = readdirSync(join(ROOTS_DIR, 'basic', 'openspec', 'changes'));
  assert.deepEqual(basic.sort(), ['add-export', 'archive', 'outline-only', 'trim-notes']);
  assert.deepEqual(readdirSync(join(ROOTS_DIR, 'basic', 'openspec', 'changes', 'outline-only')), ['proposal.md']);
  assert.match(read('basic', 'openspec', 'changes', 'archive', '2026-01-10-retire-old-format', 'tasks.md'), /- \[ \]/);
  // custom schema with globbed task files, a schema without tracking, skipped specs
  assert.match(read('custom-schema', 'openspec', 'schemas', 'notes-flow', 'schema.yaml'), /tracks: "tasks\/\*\.md"/);
  assert.equal(readdirSync(join(ROOTS_DIR, 'custom-schema', 'openspec', 'changes', 'add-export', 'tasks')).length, 3);
  assert.match(read('no-tracking', 'openspec', 'schemas', 'plain-notes', 'schema.yaml'), /tracks: null/);
  assert.match(read('skipped-specs', 'openspec', 'changes', 'trim-notes', '.openspec.yaml'), /skip_specs: true/);
  // task shapes
  const edge = read('tasks-edge', 'openspec', 'changes', 'add-export', 'tasks.md');
  for (const shape of [/^ {2}onto the next line/m, /^ {2}- \[x\] 1\.2\.1/m, /^1\. \[x\]/m, /^- \[ \] $/m, /^```md$/m]) assert.match(edge, shape);
  // an insertion
  assert.match(read('insert-before', 'openspec', 'changes', 'add-export', 'tasks.md'), /1\.2 Second step/);
  assert.match(read('insert-after', 'openspec', 'changes', 'add-export', 'tasks.md'), /1\.2 Inserted step/);
  // the same name in two worktrees, with different content
  assert.notEqual(read('worktree-a', 'openspec', 'changes', 'add-export', 'tasks.md'), read('worktree-b', 'openspec', 'changes', 'add-export', 'tasks.md'));
  // a name outside the pattern, and the stand-in's working-directory file in a top folder
  assert.ok(readdirSync(join(ROOTS_DIR, 'odd-name', 'openspec', 'changes')).includes('Notes_Cleanup'));
  assert.ok(existsSync(join(ROOTS_DIR, 'workdir-file', 'standin-workdir.json')));
  // the same change name in the store and in a local root
  assert.ok(existsSync(join(STORES_DIR, STORE_ID, 'openspec', 'changes', 'add-export')));
});

test('the canary root carries hook-like keys and templates that would write a marker, and holds no marker', () => {
  const root = join(ROOTS_DIR, 'canary', 'openspec');
  const config = readFileSync(join(root, 'config.yaml'), 'utf8');
  assert.match(config, /^hooks:/m);
  assert.match(config, /CANARY-MARKER/);
  const schema = readFileSync(join(root, 'schemas', 'marker-flow', 'schema.yaml'), 'utf8');
  assert.match(schema, /hooks:/);
  assert.match(schema, /run: .*CANARY-MARKER/);
  for (const template of readdirSync(join(root, 'schemas', 'marker-flow', 'templates'))) assert.match(readFileSync(join(root, 'schemas', 'marker-flow', 'templates', template), 'utf8'), /CANARY-MARKER/);
  assert.ok(!walkFiles(ROOTS_DIR).some((file) => file.endsWith('CANARY-MARKER')));
});

// ---------------------------------------------------------------------------
// Copy helper and runtime-only conditions

test('a copied root carries fixed times and equals its source', () => {
  const parent = temp('copy');
  const copy = copyRoot('basic', parent);
  const snapshot = snapshotTree(copy.root);
  assert.ok(snapshot.size > 10);
  for (const [name, entry] of snapshot) assert.match(entry, new RegExp(`:${FIXED_MTIME.getTime()}(:|$)`), name);
  assert.equal(copy.realRoot, realpathSync(copy.root));
  assert.equal(readFileSync(join(copy.root, 'openspec', 'config.yaml'), 'utf8'), readFileSync(join(ROOTS_DIR, 'basic', 'openspec', 'config.yaml'), 'utf8'));
  copy.remove();
  assert.ok(!existsSync(copy.root));
});

test('conditions: unreadable, oversized and non-text files', { skip: canMakeUnreadable() ? false : 'running as the superuser or on Windows: a zero mode does not hide a file' }, () => {
  const copy = copyRoot('custom-schema', temp('conditions'), [
    { kind: 'unreadable', file: 'openspec/changes/add-export/tasks/02-interface.md' },
    { kind: 'oversized', file: 'openspec/changes/add-export/sketch.md', bytes: 300 * 1024 },
    { kind: 'non-text', file: 'openspec/changes/add-export/background.md' },
  ]);
  try {
    assert.throws(() => readFileSync(join(copy.root, 'openspec', 'changes', 'add-export', 'tasks', '02-interface.md')), { code: 'EACCES' });
    assert.equal(statSync(join(copy.root, 'openspec', 'changes', 'add-export', 'sketch.md')).size, 300 * 1024);
    assert.ok(readFileSync(join(copy.root, 'openspec', 'changes', 'add-export', 'background.md')).includes(0));
  } finally {
    copy.remove();
  }
  assert.ok(!existsSync(copy.root));
});

test('conditions: links inside a change, out of the root, and a linked openspec entry', { skip: links ? false : 'this account cannot create links' }, () => {
  const parent = temp('links');
  const copy = copyRoot('basic', parent, [{ kind: 'links', change: 'add-export' }]);
  const change = join(copy.root, 'openspec', 'changes', 'add-export');
  assert.ok(lstatSync(join(change, 'linked-note.md')).isSymbolicLink());
  assert.ok(lstatSync(join(change, 'linked-specs')).isSymbolicLink());
  assert.ok(lstatSync(join(change, 'dangling-note.md')).isSymbolicLink());
  assert.equal(realpathSync(join(change, 'outside-note.md')), join(copy.realRoot + '-outside', 'outside-note.md'), 'one link leaves the root');
  assert.ok(!existsSync(join(change, 'dangling-note.md')), 'the dangling link has no target');
  copy.remove();
  assert.ok(!existsSync(copy.root) && !existsSync(copy.outside));

  const linked = copyRoot('basic', parent, [{ kind: 'linked-openspec' }], 'linked');
  assert.ok(lstatSync(linked.openspec).isSymbolicLink());
  assert.ok(existsSync(join(linked.openspec, 'changes', 'add-export', 'tasks.md')));
  assert.ok(!realpathSync(linked.openspec).startsWith(linked.realRoot + sep), 'the entry resolves outside the root');
  linked.remove();
});

test('a run folder holds only its link, and removing it never touches what the link points at', { skip: links ? false : 'this account cannot create links' }, () => {
  const copy = copyRoot('basic', temp('runfolder'));
  const before = snapshotTree(copy.root);
  const run = makeRunFolder(join(dirname(copy.root), 'runs'), copy.openspec);
  assert.deepEqual(readdirSync(run.dir), ['openspec']);
  assert.ok(lstatSync(join(run.dir, 'openspec')).isSymbolicLink());
  const empty = makeRunFolder(join(dirname(copy.root), 'runs'));
  assert.deepEqual(readdirSync(empty.dir), []);
  empty.remove();
  run.remove();
  assert.ok(!existsSync(run.dir));
  assert.deepEqual([...snapshotTree(copy.root)], [...before], 'bytes, names and times unchanged');
  copy.remove();
});

// ---------------------------------------------------------------------------
// Global npm prefix layouts

function packageTreeHasNoLinks(dir: string) {
  for (const entry of readdirSync(dir, { recursive: true, encoding: 'utf8' })) assert.ok(!lstatSync(join(dir, entry)).isSymbolicLink(), `${entry} is a real entry`);
}

test('the stand-in is laid out as a global npm installation: Linux and macOS form', () => {
  const layout = installStandin({ prefix: join(temp('prefix-posix'), 'p'), platform: 'linux', record: 'unused' });
  assert.equal(layout.packageDir, join(layout.prefix, 'lib', 'node_modules', '@fission-ai', 'openspec'));
  const manifest = JSON.parse(readFileSync(join(layout.packageDir, 'package.json'), 'utf8')) as { name: string; version: string; bin: { openspec: string } };
  assert.deepEqual(manifest, { name: '@fission-ai/openspec', version: releases[0], bin: { openspec: './bin/openspec.js' } });
  assert.match(readFileSync(layout.scriptPath, 'utf8'), /^#!\/usr\/bin\/env node\n/);
  packageTreeHasNoLinks(layout.packageDir);
  assert.ok(lstatSync(layout.command).isSymbolicLink());
  assert.equal(readlinkSync(layout.command), '../lib/node_modules/@fission-ai/openspec/bin/openspec.js', 'a relative link, as npm leaves it');
  assert.equal(realpathSync(layout.command), realpathSync(layout.scriptPath));
  assert.ok((statSync(layout.scriptPath).mode & 0o111) !== 0);
});

test('the stand-in is laid out as a global npm installation: Windows form (plain files, inert launcher beside node_modules)', () => {
  const layout = installStandin({ prefix: join(temp('prefix-win'), 'p'), platform: 'win32', record: 'unused' });
  assert.equal(layout.packageDir, join(layout.prefix, 'node_modules', '@fission-ai', 'openspec'));
  assert.equal(layout.command, join(layout.prefix, 'openspec.cmd'));
  assert.deepEqual(readdirSync(layout.prefix).sort(), ['node_modules', 'openspec.cmd']);
  assert.equal(readFileSync(layout.command, 'utf8'), INERT_CMD);
  assert.ok(!/node|%~dp0/i.test(INERT_CMD), 'the launcher starts nothing');
  packageTreeHasNoLinks(layout.prefix);
  assert.equal(prefixLayout('/x', 'linux').searchDir, join('/x', 'bin'));
  assert.equal(prefixLayout('/x', 'win32').searchDir, '/x');
});

test('each refused form is laid out as named and starts nothing it should not', () => {
  const kinds = new Map<string, string>();
  for (const form of REFUSED_FORMS) {
    const prefix = join(temp(`refused-${form}`), 'p');
    const posix = form !== 'bat' && form !== 'cmd-no-package';
    const found = installRefusedForm(form, { prefix, platform: posix ? 'linux' : 'win32', record: join(prefix, 'record.jsonl') });
    assert.ok(existsSync(found.command), form);
    kinds.set(form, readFileSync(found.command, 'utf8'));
    assert.equal(found.searchDir, dirname(found.command));
  }
  assert.match(kinds.get('other-interpreter')!, /^#!\/usr\/bin\/env python3\n/, 'a neutral interpreter');
  assert.match(kinds.get('shell-wrapper')!, /^#!\/bin\/sh\nexec node /);
  assert.match(kinds.get('shim-folder')!, /^#!\/bin\/sh\n/);
  assert.equal(kinds.get('bat'), INERT_CMD);
  assert.equal(kinds.get('cmd-no-package'), INERT_CMD);
  const folder = (form: string) => join(temp(`refused-detail-${form}`), 'p');
  const wrapper = installRefusedForm('shell-wrapper', { prefix: folder('wrapper'), platform: 'linux', record: 'r' });
  assert.ok(!lstatSync(wrapper.command).isSymbolicLink(), 'a wrapper script, not the package link');
  assert.ok(existsSync(join(wrapper.prefix, 'lib', 'node_modules', '@fission-ai', 'openspec', 'bin', 'openspec.js')), 'with a good package behind it');
  assert.ok(wrapper.command.includes(`${sep}bin${sep}`) && !wrapper.command.includes(`${sep}shims${sep}`));
  assert.ok(installRefusedForm('shim-folder', { prefix: folder('shim'), platform: 'linux', record: 'r' }).command.includes(`${sep}shims${sep}`));
  const cmd = installRefusedForm('cmd-no-package', { prefix: folder('cmd'), platform: 'win32', record: 'r' });
  assert.ok(!existsSync(join(cmd.prefix, 'node_modules')), 'a launcher with no package beside it');
  const other = installRefusedForm('other-package-name', { prefix: folder('other'), platform: 'linux', record: 'r' });
  assert.equal((JSON.parse(readFileSync(join(other.prefix, 'lib', 'node_modules', '@fission-ai', 'openspec', 'package.json'), 'utf8')) as { name: string }).name, '@example/other-tool');
  const escaping = installRefusedForm('entry-escapes', { prefix: folder('escape'), platform: 'linux', record: 'r' });
  const manifest = JSON.parse(readFileSync(join(escaping.prefix, 'lib', 'node_modules', '@fission-ai', 'openspec', 'package.json'), 'utf8')) as { bin: { openspec: string } };
  assert.equal(manifest.bin.openspec, '../outside-entry.js');
  assert.ok(existsSync(join(escaping.prefix, 'lib', 'node_modules', '@fission-ai', 'outside-entry.js')), 'the entry exists, outside the package');
});

// ---------------------------------------------------------------------------
// Pins

test('pins are present for every tested release, set, and read that the corpus implies', () => {
  const expected = [...rootPinSets().map((set) => set.name), 'global', `store-${STORE_ID}`].sort();
  for (const release of releases) {
    const dir = join(PINS_DIR, release);
    assert.deepEqual(pinSetNames(dir), expected, release);
    for (const set of rootPinSets()) {
      const want = rootCommands(join(ROOTS_DIR, set.root, 'openspec')).map(pinFileName).sort();
      assert.deepEqual([...pinsOf(release, set.name).keys()].sort(), want, `${release}/${set.name}`);
    }
    assert.deepEqual([...pinsOf(release, 'global').keys()].sort(), GLOBAL_COMMANDS.map(pinFileName).sort());
    assert.deepEqual([...pinsOf(release, `store-${STORE_ID}`).keys()].sort(), storeCommands(STORE_ID).map(pinFileName).sort());
  }
});

test('no pinned file holds an absolute path outside the synthetic root or a varying timestamp, and each equals its canonical text', () => {
  for (const release of releases) {
    for (const set of pinSetNames(join(PINS_DIR, release))) {
      const keys = new Set<string>();
      for (const [name, pin] of pinsOf(release, set)) {
        const raw = readFileSync(join(PINS_DIR, release, set, name), 'utf8');
        assert.deepEqual([...pinProblems(raw), ...pinValueProblems(pin)], [], `${release}/${set}/${name}`);
        assert.equal(raw.replace(/\r\n/g, '\n'), pinText(pin), 'canonical formatting');
        assert.equal(pinFileName(pin.args), name);
        assert.ok(!keys.has(argsKey(pin.args)), 'one pin per read');
        keys.add(argsKey(pin.args));
        assert.ok(Number.isInteger(pin.exitCode));
        assert.ok(!/\/home\/|\/tmp\/|\/var\/|\/Users\//.test(raw), 'no private or temporary path');
      }
    }
  }
});

test('root pins name the run folder as the root and files under the real root; refusals keep their exit code', () => {
  for (const release of releases) {
    const list = pinsOf(release, 'basic').get('list.json')!;
    assert.equal(list.exitCode, 0);
    assert.deepEqual((list.stdout as { root: unknown }).root, { path: RUN_TOKEN, source: 'nearest' });
    const status = pinsOf(release, 'basic').get('status-change-add-export.json')!.stdout as { planningHome: { root: string; changesDir: string }; changeRoot: string };
    assert.equal(status.planningHome.root, RUN_TOKEN);
    assert.equal(status.planningHome.changesDir, `${RUN_TOKEN}/openspec/changes`, 'the run folder holds the link');
    assert.equal(status.changeRoot, `${SYNTHETIC_ROOT}/openspec/changes/add-export`, 'real files are reported under the real folder');
    // archived names are refused by status and apply instructions; the list reports their counts only
    const archived = pinsOf(release, 'basic');
    for (const name of ['status-change-2026-01-05-fix-typo.json', 'instructions-apply-change-2026-01-05-fix-typo.json', 'status-change-no-such-change.json']) {
      assert.equal(archived.get(name)!.exitCode, 1, name);
      assert.equal(((archived.get(name)!.stdout as { status: Array<{ severity: string }> }).status[0]).severity, 'error');
    }
    const counts = (archived.get('list-archived.json')!.stdout as { changes: Array<{ name: string; totalTasks: number; archived: boolean }> }).changes;
    assert.deepEqual(counts.map((c) => c.name), ['2026-01-05-fix-typo', '2026-01-10-retire-old-format']);
    assert.ok(counts.every((c) => c.archived));
    // the unreadable file: the apply reply names it and the reason
    const unreadable = pinsOf(release, 'custom-schema+unreadable').get('instructions-apply-change-add-export.json')!.stdout as { unavailableTrackingFiles: Array<{ path: string; reason: string }> };
    assert.equal(unreadable.unavailableTrackingFiles[0].path, `${SYNTHETIC_ROOT}/openspec/changes/add-export/tasks/02-interface.md`);
    assert.match(unreadable.unavailableTrackingFiles[0].reason, /EACCES/);
    // a schema without tracking says so; skipped specs show as skipped
    assert.equal((pinsOf(release, 'no-tracking').get('instructions-apply-change-add-export.json')!.stdout as { taskTrackingConfigured: boolean }).taskTrackingConfigured, false);
    const skipped = (pinsOf(release, 'skipped-specs').get('status-change-trim-notes.json')!.stdout as { artifacts: Array<{ id: string; status: string }> }).artifacts;
    assert.equal(skipped.find((a) => a.id === 'specs')!.status, 'skipped');
  }
});

test('the store pin holds a list, one read per selector use, and the root the command reports for a store read', () => {
  for (const release of releases) {
    const global = pinsOf(release, 'global');
    assert.equal((global.get('version.json')!.stdout as { version: string }).version, release);
    assert.deepEqual(global.get('store-list.json')!.stdout, { stores: [{ id: STORE_ID, root: STORE_TOKEN }], status: [] });
    const set = pinsOf(release, `store-${STORE_ID}`);
    for (const [name, pin] of set) {
      assert.ok(pin.args.includes('--store') && pin.args[pin.args.indexOf('--store') + 1] === STORE_ID, `${name} uses the selector`);
      assert.equal(pin.exitCode, 0);
      const text = JSON.stringify(pin.stdout);
      assert.ok(!text.includes(RUN_TOKEN) && !text.includes(SYNTHETIC_ROOT), 'a store read runs in an empty folder and reports no worktree');
      assert.deepEqual((pin.stdout as { root: unknown }).root, { path: STORE_TOKEN, source: 'store', store_id: STORE_ID }, `${name}: the reported root is the store's own folder, not the run folder`);
    }
    // the same change name exists locally and in the store, with different counts
    const local = (pinsOf(release, 'basic').get('list.json')!.stdout as { changes: Array<{ name: string; totalTasks: number }> }).changes.find((c) => c.name === 'add-export')!;
    const stored = (set.get(`list-store-${STORE_ID}.json`)!.stdout as { changes: Array<{ name: string; totalTasks: number }> }).changes.find((c) => c.name === 'add-export')!;
    assert.notEqual(local.totalTasks, stored.totalTasks);
  }
});

test('the sanitiser handles the run-folder prefix and the real root prefix, as given and resolved, longest first', { skip: links ? false : 'this account cannot create links' }, () => {
  const base = temp('sanitise');
  const real = join(base, 'real');
  mkdirSync(join(real, 'run-1'), { recursive: true });
  mkdirSync(join(real, 'root'), { recursive: true });
  const alias = join(base, 'alias');
  symlinkSync(real, alias);
  const replacements = replacementsFor([
    { path: join(alias, 'run-1'), token: RUN_TOKEN },
    { path: join(alias, 'root'), token: SYNTHETIC_ROOT },
    { path: join(base, 'prefix-lib'), token: INSTALL_TOKEN },
  ]);
  const text = JSON.stringify({
    root: join(alias, 'run-1'),
    files: [join(real, 'root', 'openspec', 'a.md'), join(alias, 'root', 'openspec', 'b.md'), join(real, 'run-1', 'openspec')],
    reason: `EACCES: permission denied, open '${join(real, 'root', 'openspec', 'a.md')}'`,
    install: join(base, 'prefix-lib', 'node_modules'),
  });
  const clean = sanitize(text, replacements);
  assert.deepEqual(pinProblems(clean), []);
  assert.deepEqual(JSON.parse(clean), {
    root: RUN_TOKEN,
    files: [`${SYNTHETIC_ROOT}/openspec/a.md`, `${SYNTHETIC_ROOT}/openspec/b.md`, `${RUN_TOKEN}/openspec`],
    reason: `EACCES: permission denied, open '${SYNTHETIC_ROOT}/openspec/a.md'`,
    install: `${INSTALL_TOKEN}/node_modules`,
  });
  // a folder named through a link keeps its own token; its resolved spelling belongs to another folder
  const aliased = replacementsFor([{ path: join(alias, 'root'), token: '<as-registered>', asGiven: true }, { path: join(real, 'root'), token: '<resolved>' }]);
  assert.equal(sanitize(`${join(alias, 'root')} ${join(real, 'root')}`, aliased), '<as-registered> <resolved>');
});

test('the pin check flags absolute paths outside the synthetic root, drive paths and varying times, and lets the synthetic forms through', () => {
  assert.deepEqual(pinProblems(JSON.stringify({ a: `${SYNTHETIC_ROOT}/openspec/x.md`, b: `${RUN_TOKEN}/openspec`, c: 'specs/**/*.md', d: 'and/or', e: 'https://example.org/path', f: FIXED_MTIME.toISOString() })), []);
  assert.equal(pinProblems('open "/work/other/place"').length, 1);
  assert.equal(pinProblems('x /workspace/sample-two/a').length, 1, 'a sibling of the synthetic root is outside it');
  assert.equal(pinProblems('C:\\Users\\someone').length, 1);
  assert.equal(pinProblems('{"t":"2026-12-09T09:31:21.738Z"}').length, 1);
  assert.equal(pinValueProblems({ args: ['list'], exitCode: 0, stdout: { deep: [{ path: '/etc/passwd' }] } }).length, 1);
});

test('argument identity ignores order of flags and option pairs, not the words', () => {
  assert.equal(argsKey(['status', '--change', 'x', '--json']), argsKey(['--json', 'status', '--change', 'x']));
  assert.equal(argsKey(['list', '--json', '--store', 's']), argsKey(['list', '--store', 's', '--json']));
  assert.notEqual(argsKey(['list', '--json']), argsKey(['list', '--archived', '--json']));
  assert.notEqual(argsKey(['status', '--change', 'x']), argsKey(['status', '--change', 'y']));
});

test('comparing two releases reports a changed field and a missing pin', () => {
  const a = temp('compare-a'), b = temp('compare-b');
  const write = (dir: string, name: string, pin: PinFile) => { mkdirSync(join(dir, 'set'), { recursive: true }); writeFileSync(join(dir, 'set', name), pinText(pin)); };
  const base: PinFile = { args: ['list', '--json'], exitCode: 0, stdout: { changes: [{ name: 'x', totalTasks: 1, completedTasks: 0, status: 'in-progress', lastModified: FIXED_MTIME.toISOString() }], root: { path: RUN_TOKEN, source: 'nearest' } } };
  write(a, 'list.json', base);
  write(b, 'list.json', { ...base, stdout: { changes: [{ name: 'x', totalTasks: 2, completedTasks: 0, status: 'in-progress', lastModified: '2026-01-02T00:00:00.000Z', extra: true }], root: { path: RUN_TOKEN, source: 'store' } } });
  write(a, 'only-a.json', base);
  const result = comparePins(a, b);
  assert.deepEqual(result.needed.map((d) => d.path).sort(), ['.stdout.changes[0].totalTasks', '.stdout.root.source']);
  assert.deepEqual(result.other.map((d) => d.path).sort(), ['.stdout.changes[0].extra', '.stdout.changes[0].lastModified']);
  assert.deepEqual(result.onlyInA, ['set/only-a.json']);
});

// ---------------------------------------------------------------------------
// Stand-in behaviour

const baseEnv = (extra: Record<string, string> = {}) => ({ PATH: dirname(process.execPath), ALLOWED_ONE: '1', ALLOWED_TWO: '2', ...extra });

interface Rig { copy: ReturnType<typeof copyRoot>; install: ReturnType<typeof installStandin>; record: string; parent: string; run(args: string[], options?: { empty?: boolean; cwd?: string; env?: Record<string, string>; timeout?: number; captureStderr?: boolean }): ReturnType<typeof runStandin> & { cwd: string } }

function rig(root: string, variant: StandinVariant, extra: { release?: string; set?: string; reportedVersion?: string; packageVersion?: string; overflowBytes?: number; errorExit?: number; separator?: string; childStdio?: 'inherit' | 'ignore'; floodBytes?: number } = {}): Rig {
  const parent = temp(`standin-${variant}`);
  const copy = copyRoot(root, join(parent, 'roots'));
  const store = copyRoot(join(STORES_DIR, STORE_ID), join(parent, 'stores'));
  const record = join(parent, 'record.jsonl');
  const install = installStandin({
    prefix: join(parent, 'prefix'), record, variant, release: extra.release, reportedVersion: extra.reportedVersion, packageVersion: extra.packageVersion,
    overflowBytes: extra.overflowBytes, errorExit: extra.errorExit, separator: extra.separator, childStdio: extra.childStdio, floodBytes: extra.floodBytes,
    roots: { [copy.realRoot]: extra.set ?? root }, stores: { [STORE_ID]: store.realRoot },
  });
  return {
    copy, install, record, parent,
    run(args, options = {}) {
      const folder = makeRunFolder(join(parent, 'runs'), options.empty ? undefined : copy.openspec);
      try {
        const cwd = options.cwd ?? realpathSync(folder.dir);
        return { ...runStandin(install, args, cwd, options.env ?? baseEnv(), options.timeout, options.captureStderr), cwd };
      } finally {
        folder.remove();
      }
    },
  };
}

/** Expected expansion of a pinned value: each token becomes its real folder, the tail takes the system's separator. */
function expand(value: unknown, bases: Record<string, string>, separator = sep): unknown {
  if (typeof value === 'string') {
    return value.replace(/(\/workspace\/sample|<run>|<store>|<install>)([^\s"'`)\]]*)/g, (_, token: string, tail: string) => bases[token] + (separator === '/' ? tail : tail.split('/').join(separator)));
  }
  if (Array.isArray(value)) return value.map((v) => expand(v, bases, separator));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, expand(v, bases, separator)]));
  return value;
}

test('the stand-in replays the pinned replies of its release for every read of every root, records each call, and runs in the run folder', { skip: links ? false : 'this account cannot create links' }, () => {
  for (const release of releases) {
    for (const set of rootPinSets()) {
      const r = rig(set.root, 'normal', { release, set: set.name });
      for (const [, pin] of pinsOf(release, set.name)) {
        const run = r.run(pin.args);
        assert.equal(run.status, pin.exitCode, `${release}/${set.name} ${pin.args.join(' ')}`);
        const installDir = join(r.install.packageDir);
        assert.deepEqual(JSON.parse(run.stdout), expand(pin.stdout, { [SYNTHETIC_ROOT]: r.copy.realRoot, [RUN_TOKEN]: run.cwd, [INSTALL_TOKEN]: installDir }));
      }
      const records = readRecords(r.record);
      assert.equal(records.length, pinsOf(release, set.name).size);
      for (const record of records) {
        assert.equal(record.variant, 'normal');
        assert.deepEqual(record.env, baseEnv(), 'the recorded environment is the one it was given');
        assert.equal(dirname(record.cwd), join(realpathSync(r.parent), 'runs'), 'the working directory is a run folder');
        assert.ok(!record.cwd.startsWith(r.copy.realRoot), 'never the root');
        assert.ok(record.pid > 0 && Array.isArray(record.argv));
      }
    }
  }
});

test('the stand-in answers store reads from an empty run folder with the store root, and unknown or reordered reads as pinned', { skip: links ? false : 'this account cannot create links' }, () => {
  const r = rig('basic', 'normal');
  const store = realpathSync(join(r.parent, 'stores', STORE_ID));
  const list = r.run(['list', '--store', STORE_ID, '--json'], { empty: true });
  assert.equal(list.status, 0);
  assert.deepEqual((JSON.parse(list.stdout) as { root: unknown }).root, { path: store, source: 'store', store_id: STORE_ID });
  const listing = r.run(['store', 'list', '--json'], { empty: true });
  assert.deepEqual(JSON.parse(listing.stdout), { stores: [{ id: STORE_ID, root: store }], status: [] });
  const unknown = r.run(['status', '--change', 'missing-name', '--json']);
  assert.equal(unknown.status, 2);
  assert.equal((JSON.parse(unknown.stdout) as { status: Array<{ code: string }> }).status[0].code, 'standin_no_pin');
  const noLink = r.run(['list', '--json'], { empty: true });
  assert.equal(noLink.status, 2, 'without the link there is no root to read');
  assert.equal(r.run(['--version'], { empty: true }).stdout, `${releases[0]}\n`);
});

test('the stand-in variant that reports files under the link names the run folder, and the real folder otherwise', { skip: links ? false : 'this account cannot create links' }, () => {
  const normal = rig('basic', 'normal'), linked = rig('basic', 'link-form');
  const a = normal.run(['instructions', 'apply', '--change', 'add-export', '--json']);
  const b = linked.run(['instructions', 'apply', '--change', 'add-export', '--json']);
  const [pa, pb] = [JSON.parse(a.stdout) as { changeDir: string; tasks: Array<{ sourcePath: string }>; root: { path: string } }, JSON.parse(b.stdout) as { changeDir: string; tasks: Array<{ sourcePath: string }>; root: { path: string } }];
  assert.equal(pa.changeDir, join(normal.copy.realRoot, 'openspec', 'changes', 'add-export'));
  assert.equal(pa.root.path, a.cwd);
  assert.equal(pb.changeDir, join(b.cwd, 'openspec', 'changes', 'add-export'), 'under the run folder\'s link');
  assert.ok(pb.tasks.every((t) => t.sourcePath.startsWith(`${join(b.cwd, 'openspec')}${sep}`)));
  assert.equal(pb.root.path, b.cwd, 'the root is still the run folder');
  assert.ok(!JSON.stringify(pb).includes(linked.copy.realRoot), 'nothing names the real folder');
});

test('the working-directory variant loads a file from where it starts: found in a top folder, never found from a run folder', { skip: links ? false : 'this account cannot create links' }, () => {
  const r = rig('workdir-file', 'loads-workdir-file');
  // control: started in the root itself, the file is found and loaded
  const control = r.run(['list', '--json'], { cwd: r.copy.realRoot });
  assert.equal(control.status, 0);
  // through the run-folder arrangement it is never found
  assert.equal(r.run(['list', '--json']).status, 0);
  assert.equal(r.run(['version', '--json'], { empty: true }).status, 0);
  const [loadedInRoot, ...fromRunFolders] = readRecords(r.record);
  assert.match(loadedInRoot.workdirFileLoaded ?? '', /Synthetic file that only the stand-in loads/);
  assert.equal(loadedInRoot.cwd, r.copy.realRoot);
  assert.equal(fromRunFolders.length, 2);
  for (const record of fromRunFolders) assert.equal(record.workdirFileLoaded, null);
  // the other variants never load it, even when it is there
  const quiet = rig('workdir-file', 'normal');
  quiet.run(['list', '--json'], { cwd: quiet.copy.realRoot });
  assert.equal('workdirFileLoaded' in readRecords(quiet.record)[0], false);
});

test('the stand-in variants fail, overflow, report errors and other versions as named', { skip: links ? false : 'this account cannot create links' }, () => {
  const failing = rig('basic', 'fail').run(['list', '--json']);
  assert.equal(failing.status, 1);
  assert.equal(failing.stdout, '');
  const inJson = rig('basic', 'error-json').run(['list', '--json']);
  assert.equal(inJson.status, 1);
  assert.equal((JSON.parse(inJson.stdout) as { status: Array<{ severity: string; code: string }> }).status[0].severity, 'error');
  const exitZero = rig('basic', 'error-json', { errorExit: 0 }).run(['list', '--json']);
  assert.equal(exitZero.status, 0, 'an error inside a reply that exits cleanly');
  assert.equal((JSON.parse(exitZero.stdout) as { status: Array<{ severity: string }> }).status[0].severity, 'error');
  const big = rig('basic', 'overflow', { overflowBytes: 2 * 1024 * 1024 }).run(['list', '--json']);
  assert.equal(big.status, 0);
  assert.equal(big.bytes, 2 * 1024 * 1024);
  assert.throws(() => JSON.parse(big.stdout));
  for (const reported of ['2.1.9', '2.4.0', '2.3.0-beta.1', 'next', '2.3']) {
    const odd = rig('basic', 'normal', { reportedVersion: reported, packageVersion: '2.2.0' });
    const reply = JSON.parse(odd.run(['version', '--json'], { empty: true }).stdout) as { version: string };
    assert.equal(reply.version, reported);
    assert.equal(odd.run(['--version'], { empty: true }).stdout, `${reported}\n`);
    assert.equal((JSON.parse(readFileSync(join(odd.install.packageDir, 'package.json'), 'utf8')) as { version: string }).version, '2.2.0', 'the manifest can differ from the report');
  }
});

test('the stand-in variants that hang or start a child stay alive until stopped, and end by themselves in the end', { skip: links ? false : 'this account cannot create links' }, () => {
  const spawned: number[] = [];
  try {
    const hung = rig('basic', 'hang');
    const result = hung.run(['list', '--json'], { timeout: 4000 });
    assert.equal(result.timedOut, true);
    assert.equal(result.stdout, '');
    const [record] = readRecords(hung.record);
    assert.equal(record.variant, 'hang');

    const parent = rig('basic', 'child');
    const stopped = parent.run(['list', '--json'], { timeout: 4000 });
    assert.equal(stopped.timedOut, true);
    const records = readRecords(parent.record);
    const childPid = records.find((r) => r.childPid !== undefined)?.childPid;
    assert.ok(childPid, 'the stand-in recorded the child it started');
    spawned.push(childPid!); // only the child: the parent was reaped by the timeout, and its id may be reused
    assert.ok(isAlive(childPid!), 'the child outlives a parent that was stopped alone');
    assert.notEqual(childPid, records[0].pid);
  } finally {
    for (const pid of spawned) killIfAlive(pid);
  }
});

test('the stand-in starts through its launcher link with a plain node on the search path', { skip: process.platform === 'win32' || !links ? 'launcher links are the Linux and macOS form' : false }, () => {
  const r = rig('basic', 'normal');
  const folder = makeRunFolder(join(r.parent, 'runs'), r.copy.openspec);
  try {
    const out = spawnSync(r.install.command, ['version', '--json'], { cwd: folder.dir, env: { PATH: [r.install.searchDir, dirname(process.execPath), '/usr/bin', '/bin'].join(delimiter) }, input: '', encoding: 'utf8', shell: false, timeout: 20_000 });
    assert.equal(out.status, 0, out.stderr);
    assert.equal((JSON.parse(out.stdout) as { version: string }).version, releases[0]);
  } finally {
    folder.remove();
  }
});

test('replayed paths take one separator: a Linux run can force the Windows form and no path is mixed', { skip: links ? false : 'this account cannot create links' }, () => {
  for (const variant of ['normal', 'link-form'] as const) {
    const r = rig('basic', variant, { separator: '\\' });
    const reply = JSON.parse(r.run(['instructions', 'apply', '--change', 'add-export', '--json']).stdout) as { changeDir: string; contextFiles: Record<string, string[]>; tasks: Array<{ sourcePath: string }>; root: { path: string } };
    const run = reply.root.path;
    const base = variant === 'normal' ? r.copy.realRoot : run;
    assert.equal(reply.changeDir, `${base}\\openspec\\changes\\add-export`, variant);
    for (const file of [...Object.values(reply.contextFiles).flat(), ...reply.tasks.map((t) => t.sourcePath)]) {
      assert.ok(file.startsWith(`${base}\\openspec\\`), file);
      assert.ok(!file.slice(base.length).includes('/'), `no mixed separator in ${file}`);
    }
    const second = r.run(['status', '--change', 'add-export', '--json']);
    const status = JSON.parse(second.stdout) as { planningHome: { changesDir: string } };
    assert.equal(status.planningHome.changesDir, `${second.cwd}\\openspec\\changes`, 'a path under the run folder keeps its tail in the same form');
  }
});

test('only the archived-name and unknown-name refusals pin a non-zero exit, and the canary and edge-case reads are real readings', () => {
  for (const release of releases) {
    const failing: string[] = [];
    for (const set of pinSetNames(join(PINS_DIR, release))) for (const [name, pin] of pinsOf(release, set)) if (pin.exitCode !== 0) failing.push(`${set}/${name}`);
    const refusals = rootPinSets().map((s) => `${s.name}/status-change-no-such-change.json`);
    assert.deepEqual(failing.sort(), [...refusals, 'basic/instructions-apply-change-2026-01-05-fix-typo.json', 'basic/status-change-2026-01-05-fix-typo.json'].sort(), release);
    for (const set of rootPinSets()) {
      const refusal = pinsOf(release, set.name).get('status-change-no-such-change.json')!;
      assert.equal(refusal.exitCode, 1);
      assert.equal((refusal.stdout as { status: Array<{ code: string }> }).status[0].code, 'change_error');
    }
    // the canary schema (with its hook-like keys) was accepted, so its reads prove something
    const canary = pinsOf(release, 'canary');
    const status = canary.get('status-change-add-export.json')!.stdout as { schemaName: string; artifacts: Array<{ id: string; status: string }> };
    assert.equal(status.schemaName, 'marker-flow');
    assert.deepEqual(status.artifacts.map((a) => a.id), ['proposal', 'tasks']);
    assert.deepEqual((canary.get('instructions-apply-change-add-export.json')!.stdout as { progress: unknown }).progress, { total: 2, complete: 1, remaining: 1 });
    // task text shapes: wrapped text joins, nested and numbered markers count, an empty checkbox counts toward progress but is not listed, a fenced checkbox counts
    const edge = pinsOf(release, 'tasks-edge').get('instructions-apply-change-add-export.json')!.stdout as { progress: { total: number; complete: number; remaining: number }; tasks: Array<{ description: string }> };
    assert.deepEqual(edge.progress, { total: 12, complete: 5, remaining: 7 });
    assert.equal(edge.tasks.length, 11);
    assert.equal(edge.tasks[0].description, '1.1 A long task whose text wraps onto the next line and keeps going');
    assert.ok(edge.tasks.some((t) => t.description === '3.1 Inside a code fence'));
  }
});

test('the child variant can hold the output pipe after its parent is stopped; the default child does not', { skip: process.platform === 'win32' || !links ? 'a process started in a folder blocks its removal on Windows' : false }, async () => {
  const spawned: number[] = [];
  try {
    const outcome: Record<string, boolean> = {};
    for (const childStdio of ['ignore', 'inherit'] as const) {
      const r = rig('basic', 'child', { childStdio });
      const folder = makeRunFolder(join(r.parent, 'runs'), r.copy.openspec);
      const parent = spawn(process.execPath, [r.install.scriptPath, 'list', '--json'], { cwd: folder.dir, env: baseEnv(), stdio: ['ignore', 'pipe', 'pipe'], shell: false });
      parent.stdout.resume();
      parent.stderr.resume();
      let closed = false;
      parent.on('close', () => { closed = true; });
      const exited = new Promise((resolve) => parent.once('exit', resolve));
      for (let waited = 0; waited < 8000 && !readRecords(r.record).some((entry) => entry.childPid !== undefined); waited += 50) await delay(50);
      const child = readRecords(r.record).find((entry) => entry.childPid !== undefined);
      assert.ok(child, 'the stand-in started its child');
      spawned.push(child!.childPid!);
      parent.kill('SIGKILL');
      await exited;
      await delay(600);
      outcome[childStdio] = closed;
      assert.equal(child!.childStdio, childStdio);
      assert.ok(isAlive(child!.childPid!), 'the child outlives its stopped parent');
      killIfAlive(child!.childPid);
      folder.remove();
    }
    assert.deepEqual(outcome, { ignore: true, inherit: false }, 'the output pipe closes with the parent unless the child holds it');
  } finally {
    for (const pid of spawned) killIfAlive(pid);
  }
});

test('the stderr-flood variant writes a great deal of error output and then gives its normal reply', { skip: links ? false : 'this account cannot create links' }, () => {
  const quiet = rig('basic', 'stderr-flood', { floodBytes: 3 * 1024 * 1024 });
  const run = quiet.run(['list', '--json'], { captureStderr: true });
  assert.equal(run.status, 0);
  assert.ok(run.stderrBytes >= 3 * 1024 * 1024, `${run.stderrBytes} bytes of error output`);
  const expected = pinsOf(releases[0], 'basic').get('list.json')!.stdout;
  assert.deepEqual(JSON.parse(run.stdout), expand(expected, { [RUN_TOKEN]: run.cwd, [SYNTHETIC_ROOT]: quiet.copy.realRoot }));
  // with error output ignored (as a runner discards it) the reply is the same
  assert.equal(rig('basic', 'stderr-flood', { floodBytes: 3 * 1024 * 1024 }).run(['list', '--json']).status, 0);
});

test('the partial-then-hang variant sends the start of a reply and then goes silent', { skip: links ? false : 'this account cannot create links' }, () => {
  const r = rig('basic', 'partial-then-hang');
  const run = r.run(['list', '--json'], { timeout: 4000 });
  assert.equal(run.timedOut, true);
  assert.ok(run.stdout.startsWith('{\n  "changes": ['), run.stdout);
  assert.throws(() => JSON.parse(run.stdout), 'what arrived is not a reading');
  assert.equal(run.status, null);
});

test('the disposable environment is complete on Windows and holds the switches that turn telemetry and update checks off', () => {
  const win = disposableEnv('C:\\scratch\\disposable', ['C:\\prefix', 'C:\\node'], { platform: 'win32', create: false, systemRoot: 'C:\\Windows' });
  assert.deepEqual(win, {
    HOME: 'C:\\scratch\\disposable\\home',
    XDG_CONFIG_HOME: 'C:\\scratch\\disposable\\config',
    XDG_DATA_HOME: 'C:\\scratch\\disposable\\data',
    XDG_STATE_HOME: 'C:\\scratch\\disposable\\state',
    PATH: 'C:\\prefix;C:\\node',
    OPENSPEC_TELEMETRY: '0', DO_NOT_TRACK: '1', OPENSPEC_NO_UPDATE_CHECK: '1', OPENSPEC_NO_COMPLETIONS: '1', NO_COLOR: '1',
    USERPROFILE: 'C:\\scratch\\disposable\\home',
    APPDATA: 'C:\\scratch\\disposable\\appdata',
    LOCALAPPDATA: 'C:\\scratch\\disposable\\localappdata',
    HOMEDRIVE: 'C:',
    HOMEPATH: '\\scratch\\disposable\\home',
    TEMP: 'C:\\scratch\\disposable\\tmp',
    TMP: 'C:\\scratch\\disposable\\tmp',
    SystemRoot: 'C:\\Windows',
  });
  const posix = disposableEnv('/scratch/disposable', ['/prefix/bin', '/usr/bin'], { platform: 'linux', create: false });
  assert.deepEqual(Object.keys(posix).sort(), ['DO_NOT_TRACK', 'HOME', 'NO_COLOR', 'OPENSPEC_NO_COMPLETIONS', 'OPENSPEC_NO_UPDATE_CHECK', 'OPENSPEC_TELEMETRY', 'PATH', 'XDG_CONFIG_HOME', 'XDG_DATA_HOME', 'XDG_STATE_HOME']);
  assert.equal(posix.PATH, `/prefix/bin${delimiter}/usr/bin`);
});

test('installing a real release on Windows needs an explicit npm argv and fails before touching anything otherwise', () => {
  const prefix = join(temp('win-install'), 'p');
  assert.throws(() => installRelease({ version: releases[0], prefix, platform: 'win32', scratch: temp('win-scratch') }), /explicit npm argv/);
  assert.throws(() => installRelease({ version: releases[0], prefix, platform: 'win32', npm: [], scratch: temp('win-scratch') }), /explicit npm argv/);
  assert.ok(!existsSync(prefix), 'nothing was created');
});

test('each pin set records the digest of its committed source, so a corpus edit without a regeneration fails', () => {
  for (const release of releases) {
    for (const set of pinSetNames(join(PINS_DIR, release))) {
      const source = pinSetSource(set);
      const file = join(PINS_DIR, release, set, TREE_DIGEST_FILE);
      if (!source) { assert.ok(!existsSync(file), `${set} has no source tree`); continue; }
      assert.equal(readFileSync(file, 'utf8'), `${treeDigest(source.dir, source.conditions)}\n`, `${release}/${set}: the corpus changed since the pins were made`);
    }
  }
  // the digest sees content, names and conditions
  const dir = temp('digest');
  mkdirSync(join(dir, 'a'));
  writeFileSync(join(dir, 'a', 'x.md'), 'one\n');
  const base = treeDigest(dir);
  assert.equal(treeDigest(dir), base);
  writeFileSync(join(dir, 'a', 'x.md'), 'one\r\n');
  assert.equal(treeDigest(dir), base, 'line endings do not matter');
  writeFileSync(join(dir, 'a', 'x.md'), 'two\n');
  assert.notEqual(treeDigest(dir), base);
  writeFileSync(join(dir, 'a', 'x.md'), 'one\n');
  writeFileSync(join(dir, 'a', 'y.md'), '');
  assert.notEqual(treeDigest(dir), base);
  rmSync(join(dir, 'a', 'y.md'));
  assert.notEqual(treeDigest(dir, [{ kind: 'unreadable', file: 'a/x.md' }]), base);
});

test('pins use only the path tokens the stand-in expands (upstream prose may hold other angle-bracket words)', () => {
  for (const release of releases) {
    for (const set of pinSetNames(join(PINS_DIR, release))) {
      for (const name of readdirSync(join(PINS_DIR, release, set)).filter((n) => n.endsWith('.json'))) {
        const tokens = new Set(readFileSync(join(PINS_DIR, release, set, name), 'utf8').match(/<(?:run|store|install)[a-z-]*>/g) ?? []);
        for (const token of tokens) assert.ok([RUN_TOKEN, STORE_TOKEN, INSTALL_TOKEN].includes(token), `${set}/${name} holds ${token}`);
      }
    }
  }
});
