import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createCommandRunner } from '../../service/openspec-cli.ts';
import { fileRoute } from '../../service/openspec-files.ts';
import { createReadingFacade } from '../../service/openspec-read.ts';
import { confinedReader } from '../../service/openspec-root.ts';
import { createRunFolders, runtimeEnvironmentFromProcess } from '../../service/openspec-runfolder.ts';
import { protectedFolders } from '../../service/openspec-protected.ts';
import { ManagedBindingError, managedBindingFile, managedDefaultStoreRoot, managedSourceRoots } from '../../shared/managed-binding.ts';
import { createFixtureBinding, isolatedEnvironment } from '../fixtures/managed.ts';
import { copyRoot, installStandin, readRecords, testedReleases } from './openspec-fixture.ts';

// The folders the service runtime folder must stay outside of (the managed binding folder, the progress store) are worked out when a command is
// about to start. They are proved here by behaviour: what the list holds, that a list which cannot be worked out refuses the command route
// with a fixed code and starts nothing, and that a runtime folder inside any of them is refused.

const posix = process.platform !== 'win32';
const skip = !posix && 'the cases need a POSIX file system and the stand-in script form of the command';
const scratch = realpathSync(mkdtempSync(path.join(tmpdir(), 'openspec-protected-')));
after(() => { rmSync(scratch, { recursive: true, force: true }); });
let counter = 0;
const unique = (name: string): string => { const dir = path.join(scratch, `${name}-${++counter}`); mkdirSync(dir, { mode: 0o700 }); return dir; };

test('the list holds the binding folder, the default store root and the configured store folder', { skip }, () => {
  const root = unique('configured');
  const { env, binding } = createFixtureBinding(root);
  const list = protectedFolders(env, code => assert.fail(`reported ${code}`));
  assert.deepEqual(list, [path.dirname(managedBindingFile(env)), managedDefaultStoreRoot(managedSourceRoots(env).dataRoot), path.dirname(binding.database)]);
  assert.equal(path.dirname(binding.database), path.join(root, 'store'));
});

test('without a binding the list holds the binding folder and the default store root, and nothing is created', { skip }, () => {
  const root = unique('unconfigured');
  const env = isolatedEnvironment(root);
  const list = protectedFolders(env, code => assert.fail(`reported ${code}`));
  assert.deepEqual(list, [path.dirname(managedBindingFile(env)), managedDefaultStoreRoot(managedSourceRoots(env).dataRoot)]);
  for (const folder of list) assert.equal(existsSync(folder), false, `${folder} was created`);
});

test('a list that cannot be worked out fails with a fixed code, printed once however many reads ask, and the error is rethrown', { skip }, t => {
  const root = unique('damaged');
  const { env } = createFixtureBinding(root);
  writeFileSync(managedBindingFile(env), '{ not json');
  const reported: string[] = [];
  assert.throws(() => protectedFolders(env, code => reported.push(code)), ManagedBindingError);
  assert.deepEqual(reported, ['managed-binding-invalid']);
  // An error that is not one of the service's own is reported under a code of the same kind.
  const other: string[] = [];
  assert.throws(() => protectedFolders({ ...env, OPENCODE_DB: '/elsewhere' }, code => other.push(code)), ManagedBindingError);
  assert.deepEqual(other, ['managed-scope-unsupported']);
  // The default report goes through the service's own channel: one fixed code, once.
  const printed: unknown[][] = [];
  t.mock.method(console, 'error', (...args: unknown[]) => { printed.push(args); });
  for (let i = 0; i < 3; i++) assert.throws(() => protectedFolders(env), ManagedBindingError);
  assert.deepEqual(printed, [['managed-binding-invalid']]);
});

test('a list that cannot be worked out refuses the command route: the read answers through files with that reason and starts nothing', { skip }, async () => {
  const root = unique('refused');
  const { env } = createFixtureBinding(root);
  const copy = copyRoot('basic', path.join(root, 'roots'));
  const record = path.join(root, 'record.jsonl');
  const install = installStandin({ prefix: path.join(root, 'prefix'), record, release: testedReleases()[0]!, roots: { [copy.realRoot]: 'basic' } });
  const serviceEnv: NodeJS.ProcessEnv = { ...env, PATH: [install.searchDir, path.dirname(process.execPath)].join(path.delimiter) };
  const runFolders = createRunFolders({ environment: { ...runtimeEnvironmentFromProcess([], serviceEnv, process.platform), get protectedFolders() { return protectedFolders(env, () => undefined); } } });
  const command = createCommandRunner({ runFolders, env: serviceEnv });
  const facade = createReadingFacade({ reader: confinedReader, files: fileRoute, command, evidence: null });

  // Control: with a readable binding the same wiring uses the command.
  const control = await facade.changes({ directory: copy.root });
  assert.ok(control.ok);
  assert.equal(control.reply.route.kind, 'command');
  await command.drain();
  const before = readRecords(record).length;
  assert.ok(before > 0);

  writeFileSync(managedBindingFile(env), '{ not json');
  const refused = await facade.changes({ directory: copy.root });
  assert.ok(refused.ok);
  assert.deepEqual([refused.reply.route.kind, refused.reply.route.reason], ['file', 'runtime-folder-unusable']);
  assert.ok(refused.reply.changes.length > 0, 'the files still answer');
  assert.equal(readRecords(record).length, before, 'no command was started for the refused read');
});

test('a runtime folder inside the binding folder, the default store root or the configured store folder is refused; one outside is used', { skip }, async () => {
  const root = unique('places');
  const { env } = createFixtureBinding(root);
  const copy = copyRoot('basic', path.join(root, 'roots'));
  const opened = await confinedReader.open(copy.root);
  assert.equal(opened.state, 'ready');
  const worktree = (opened as { root: Parameters<ReturnType<typeof createRunFolders>['acquire']>[0]['readFor'] }).root;
  const folders = (state: string) => createRunFolders({ environment: { ...runtimeEnvironmentFromProcess([], env, process.platform), xdgStateHome: state, get protectedFolders() { return protectedFolders(env, () => undefined); } } });
  const places = {
    'the binding folder': path.dirname(managedBindingFile(env)),
    'the default store root': managedDefaultStoreRoot(managedSourceRoots(env).dataRoot),
    'the configured store folder': path.join(root, 'store'),
  };
  for (const [what, folder] of Object.entries(places)) {
    mkdirSync(folder, { recursive: true, mode: 0o700 });
    assert.deepEqual(await folders(folder).acquire({ link: null, readFor: worktree }), { ok: false, reason: 'runtime-folder-unusable' }, what);
    assert.equal(existsSync(path.join(folder, 'agent-progress-runtime')), false, `nothing was made in ${what}`);
  }
  const acquired = await folders(env.XDG_STATE_HOME!).acquire({ link: null, readFor: worktree });
  assert.equal(acquired.ok, true);
  if (acquired.ok) assert.deepEqual(await acquired.run.release(true), { removed: true, diagnostic: null });
});
