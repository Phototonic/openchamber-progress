import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { TESTED_RELEASES, isTestedRelease } from '../../shared/openspec.ts';
import { PINS_DIR, REAL_DIR, compareVersions, testedReleases } from './openspec-fixture.ts';

// The command route is used only for a release in the contract's list. The native Windows job installs one release per
// lock folder and runs the real-command comparison and canary against each, so the list must equal exactly the releases
// whose lock folders exist: a release in the list without a lock folder was never run, and a lock folder whose release is
// not in the list is run without ever being used. Portable: it reads only committed files.

const listed = [...TESTED_RELEASES].sort(compareVersions);
const folders = readdirSync(REAL_DIR, { withFileTypes: true });

test('the contract\'s list of tested releases equals exactly the releases of the lock folders', () => {
  assert.deepEqual(folders.filter((entry) => !entry.isDirectory()).map((entry) => entry.name), [], 'only folders in the lock folder parent');
  assert.deepEqual(folders.map((entry) => entry.name).filter((name) => !/^\d+\.\d+\.\d+$/.test(name)), [], 'every lock folder is named by a plain release');
  assert.deepEqual(listed, testedReleases(), 'a release is in the list exactly when it has a lock folder');
  assert.equal(new Set(TESTED_RELEASES).size, TESTED_RELEASES.length, 'no release is listed twice');
  for (const release of testedReleases()) assert.ok(isTestedRelease(release), `${release} is accepted by the contract`);
});

test('each lock folder installs exactly the release it is named for, and its replies are pinned', () => {
  for (const release of listed) {
    const dir = join(REAL_DIR, release);
    const manifest = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as { dependencies: Record<string, string> };
    assert.deepEqual(manifest.dependencies, { '@fission-ai/openspec': release }, `${release}: the manifest names exactly that release`);
    const lock = JSON.parse(readFileSync(join(dir, 'package-lock.json'), 'utf8')) as { packages: Record<string, { version?: string }> };
    assert.equal(lock.packages['node_modules/@fission-ai/openspec']?.version, release, `${release}: the lock file resolves exactly that release`);
    assert.ok(existsSync(join(PINS_DIR, release)), `${release}: pinned replies exist`);
  }
  assert.deepEqual(readdirSync(PINS_DIR).filter((name) => /^\d+\.\d+\.\d+$/.test(name)).sort(compareVersions), listed, 'pinned replies exist for exactly the listed releases');
});

test('the native Windows job installs and runs every lock folder through the same list', () => {
  const workflow = readFileSync(new URL('../../.github/workflows/ci.yml', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
  const native = workflow.split('\n  windows-native:\n')[1].split('\n  publish:\n')[0];
  // The install step walks the lock folders (not a typed list of releases) and the real-command test is one of the native files.
  assert.match(native, /testedReleases\(\)/);
  assert.match(native, /AP_OPENSPEC_REAL_ROOT:/);
  assert.match(native, /AP_OPENSPEC_WINDOWS_STANDALONE_ROOT:/);
  assert.ok(native.includes('openspec-windows-x64-sha256.json'));
  assert.match(native, /\$runs = @\([^)]*'openspec-cli-real'[^)]*\)/);
  for (const release of listed) assert.ok(!native.includes(`'${release}'`) && !native.includes(`/${release}`), `the job does not type the release ${release}: it follows the lock folders`);
});

test('Windows standalone archive pins cover exactly the tested releases', () => {
  const pins = JSON.parse(readFileSync(new URL('../fixtures/openspec-windows-x64-sha256.json', import.meta.url), 'utf8')) as Record<string, string>;
  assert.deepEqual(Object.keys(pins).sort(compareVersions), listed);
  for (const hash of Object.values(pins)) assert.match(hash, /^[a-f0-9]{64}$/);
});
