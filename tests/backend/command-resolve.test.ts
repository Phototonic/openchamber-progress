import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createToolResolver, systemResolverDialect, type CommandTool, type ResolverDialect } from '../../service/command-resolve.ts';
import { createConfinedReader } from '../../service/openspec-root.ts';

// The part of command resolution OpenSpec does not use: a tool whose npm package puts a small Node script beside a native
// program. The rules shared with OpenSpec are covered by openspec-resolve.test.ts. The tool, its package and its files are
// synthetic, and nothing here is ever started.

const posixHost = process.platform !== 'win32';
const skip = posixHost ? false : 'the case needs a POSIX file system';
const ELF = Uint8Array.from([0x7f, 0x45, 0x4c, 0x46, 2, 1, 1, 0, ...new Array(56).fill(0)]);
const PE = Uint8Array.from([0x4d, 0x5a, 0x90, 0, 3, 0, 0, 0, ...new Array(56).fill(0)]);
const LAUNCHER = '#!/usr/bin/env node\nthrow new Error("never started");\n';

const TOOL: CommandTool = {
  name: 'sample', packageName: '@synthetic/sample', isTested: version => version === '1.4.0',
  nativeFile: platform => (platform === 'windows' ? 'bin/sample.exe' : 'bin/sample'),
};

const scratch = mkdtempSync(path.join(realpathSync(tmpdir()), 'command-resolve-'));
after(() => rmSync(scratch, { recursive: true, force: true }));
let counter = 0;

function put(file: string, content: Uint8Array | string, mode = 0o755): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content);
  chmodSync(file, mode);
}
const manifest = (extra: Record<string, unknown> = {}): string => JSON.stringify({ name: '@synthetic/sample', version: '1.4.0', bin: { sample: 'bin/sample.js' }, ...extra });

function installed() {
  const dir = path.join(scratch, `case-${++counter}`);
  const packageDir = path.join(dir, 'lib/node_modules/@synthetic/sample');
  const native = path.join(packageDir, 'bin/sample');
  put(path.join(packageDir, 'package.json'), manifest(), 0o644);
  put(path.join(packageDir, 'bin/sample.js'), LAUNCHER);
  put(native, ELF);
  mkdirSync(path.join(dir, 'bin'));
  symlinkSync('../lib/node_modules/@synthetic/sample/bin/sample.js', path.join(dir, 'bin/sample'));
  const root = path.join(dir, 'project');
  mkdirSync(root);
  const resolve = (tool = TOOL, excludedRoots = [root]) => createToolResolver(tool).resolve({ platform: 'posix', searchPath: path.join(dir, 'bin'), extensions: [], excludedRoots });
  return { dir, packageDir, native, resolve };
}

test('a package with a native program beside its script resolves to that program, without a node on the path', { skip }, async () => {
  const { native, packageDir, resolve } = installed();
  const result = await resolve();
  assert.ok(result.ok);
  assert.deepEqual({ ...result, fingerprint: null }, { ok: true, form: 'native', program: native, leadingArguments: [], manifestVersion: '1.4.0', fingerprint: null });
  // The version report is remembered per fingerprint, so a replaced program and a replaced package both change it.
  put(`${native}.new`, ELF);
  renameSync(`${native}.new`, native);
  const replaced = await resolve();
  assert.ok(replaced.ok);
  assert.notEqual(replaced.fingerprint, result.fingerprint);
  put(path.join(packageDir, 'package.json'), `${manifest()}\n`, 0o644);
  const repackaged = await resolve();
  assert.ok(repackaged.ok);
  assert.notEqual(repackaged.fingerprint, replaced.fingerprint);
});

test('without a stated native file the same package needs a node to run its script', { skip }, async () => {
  const { dir, packageDir, resolve } = installed();
  const { nativeFile: _, ...scriptTool } = TOOL;
  assert.deepEqual(await resolve(scriptTool), { ok: false, reason: 'command-not-found' });
  put(path.join(dir, 'bin/node'), ELF);
  const result = await resolve(scriptTool);
  assert.ok(result.ok);
  assert.equal(result.form, 'node-script');
  assert.equal(result.program, path.join(dir, 'bin/node'));
  assert.deepEqual(result.leadingArguments, [path.join(packageDir, 'bin/sample.js')]);
});

test('the native program must be the package\'s own: present, regular, executable, native by its bytes and named as the tool', { skip }, async () => {
  const refusal = { ok: false, reason: 'form-not-supported' };
  const cases: [string, (at: ReturnType<typeof installed>) => void, CommandTool?][] = [
    ['missing, as after a failed download', at => rmSync(at.native)],
    ['a script', at => put(at.native, '#!/bin/sh\n')],
    ['a program of another system', at => put(at.native, PE)],
    ['not executable', at => chmodSync(at.native, 0o644)],
    ['a link out of the package', at => { rmSync(at.native); put(path.join(at.dir, 'other/sample'), ELF); symlinkSync(path.join(at.dir, 'other/sample'), at.native); }],
    ['a folder reached through a link', at => symlinkSync('bin', path.join(at.packageDir, 'alias')), { ...TOOL, nativeFile: () => 'alias/sample' }],
    ['another name', at => put(path.join(at.packageDir, 'bin/other'), ELF), { ...TOOL, nativeFile: () => 'bin/other' }],
    ['a path that leaves the package', at => put(path.join(at.packageDir, '../sample-files/sample'), ELF), { ...TOOL, nativeFile: () => '../sample-files/sample' }],
    ['another package', at => put(path.join(at.packageDir, 'package.json'), manifest({ name: 'sample' }), 0o644)],
    ['a manifest that names another script', at => put(path.join(at.packageDir, 'package.json'), manifest({ bin: { other: 'bin/sample.js' } }), 0o644)],
  ];
  for (const [name, change, tool] of cases) {
    const at = installed();
    assert.equal((await at.resolve()).ok, true, `${name}: the baseline resolves`);
    change(at);
    assert.deepEqual(await at.resolve(tool), refusal, name);
  }
  const inside = installed();
  assert.deepEqual(await inside.resolve(TOOL, [inside.packageDir]), refusal, 'a package inside an excluded root');
});

test('the package version is judged by the tool\'s own list', { skip }, async () => {
  const at = installed();
  put(path.join(at.packageDir, 'package.json'), manifest({ version: '1.5.0' }), 0o644);
  assert.deepEqual(await at.resolve(), { ok: false, reason: 'version-not-tested', version: '1.5.0' });
  put(path.join(at.packageDir, 'package.json'), manifest({ version: '1.4.0-rc.1' }), 0o644);
  assert.deepEqual(await at.resolve(), { ok: false, reason: 'version-not-plain' });
});

test('a native program on the path is found by the tool\'s name and needs no package', { skip }, async () => {
  const { dir, resolve } = installed();
  rmSync(path.join(dir, 'bin/sample'));
  put(path.join(dir, 'bin/sample'), ELF);
  const result = await resolve();
  assert.ok(result.ok);
  assert.deepEqual([result.form, result.program, result.manifestVersion], ['native', path.join(dir, 'bin/sample'), null]);
});

/** Windows rules over a real folder that stands in for drive C. */
function windowsDialect(drive: string): ResolverDialect {
  const real = systemResolverDialect();
  const inward = (file: string): string => path.join(drive, ...file.replace(/^C:/i, '').split(/[\\/]/));
  return {
    ...real, flavor: 'win32',
    lstat: file => real.lstat(inward(file)),
    realpath: async file => `C:\\${path.relative(drive, await real.realpath(inward(file))).replaceAll('/', '\\')}`,
    open: async file => ({ ...await real.open(inward(file)), path: async () => null }),
  };
}

test('Windows rules: the npm launcher leads to the package\'s own native program, and the launcher is never used', { skip }, async () => {
  const drive = path.join(scratch, `drive-${++counter}`);
  const packageDir = path.join(drive, 'npm/node_modules/@synthetic/sample');
  put(path.join(drive, 'npm/sample.cmd'), '@echo off\r\n');
  put(path.join(packageDir, 'package.json'), manifest());
  put(path.join(packageDir, 'bin/sample.js'), LAUNCHER);
  put(path.join(packageDir, 'bin/sample.exe'), PE);
  mkdirSync(path.join(drive, 'project'));
  const dialect = windowsDialect(drive);
  const resolve = () => createToolResolver(TOOL, { dialect, reader: createConfinedReader({ dialect }) })
    .resolve({ platform: 'windows', searchPath: 'C:\\npm', extensions: ['.EXE', '.CMD'], excludedRoots: ['C:\\project'] });
  const result = await resolve();
  assert.ok(result.ok, JSON.stringify(result));
  assert.deepEqual([result.form, result.program, result.leadingArguments, result.manifestVersion], ['native', 'C:\\npm\\node_modules\\@synthetic\\sample\\bin\\sample.exe', [], '1.4.0']);
  put(path.join(packageDir, 'bin/sample.exe'), 'not a program');
  assert.deepEqual(await resolve(), { ok: false, reason: 'form-not-supported' });
});
