import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { BEADS_REAL_TESTS, beadsReleases, provisionBeads } from '../../scripts/beads-real.ts';
import { pinProblem } from '../../scripts/host-releases.ts';
import { BEADS_TESTED_RELEASES } from '../../shared/beads.ts';

const ASSETS = { 'linux-x64': 'linux_amd64.tar.gz', 'win32-x64': 'windows_amd64.zip', 'darwin-arm64': 'darwin_arm64.tar.gz' };

test('bd pins are the official archives of exactly the tested releases, for each system of the job', () => {
  for (const [system, asset] of Object.entries(ASSETS)) {
    const releases = beadsReleases(system);
    assert.deepEqual(releases.map(release => release.version), [...BEADS_TESTED_RELEASES]);
    for (const { version, url, sha256 } of releases) {
      assert.equal(url, `https://github.com/gastownhall/beads/releases/download/v${version}/beads_${version}_${asset}`);
      assert.match(sha256, /^[0-9a-f]{64}$/);
    }
  }
  const digests = Object.keys(ASSETS).flatMap(system => beadsReleases(system).map(release => release.sha256));
  assert.equal(new Set(digests).size, digests.length);
  assert.throws(() => beadsReleases('linux-arm64'), /No bd 1\.4\.0 is pinned for linux-arm64/);
});

test('a bd pin waits two weeks unless it carries a written reason', () => {
  assert.deepEqual(beadsReleases('linux-x64').flatMap(release => { const problem = pinProblem(release); return problem === undefined ? [] : [`bd ${release.version} ${problem}`]; }), []);
});

test('only a verified archive that holds the program is unpacked', { skip: process.platform === 'win32' && 'uses the tar of a POSIX system' }, async t => {
  const root = mkdtempSync(path.join(tmpdir(), 'beads-pins-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const pack = (name: string, member: string) => {
    const folder = path.join(root, name), archive = path.join(root, `${name}.tar.gz`);
    mkdirSync(folder);
    writeFileSync(path.join(folder, member), 'synthetic', { mode: 0o755 });
    assert.equal(spawnSync('tar', ['-czf', archive, '-C', folder, '.']).status, 0);
    const sha256 = createHash('sha256').update(readFileSync(archive)).digest('hex');
    // In the cache already, so nothing is downloaded.
    const cache = path.join(root, `${name}-cache`), cached = path.join(cache, `${sha256.slice(0, 12)}-${name}.tar.gz`);
    mkdirSync(cache);
    writeFileSync(cached, readFileSync(archive));
    return { cache, cached, release: { version: '1.0.0', released: '2026-01-01', url: `https://example.invalid/${name}.tar.gz`, sha256 } };
  };
  const good = pack('good', 'bd'), out = path.join(root, 'out');
  assert.equal(readFileSync(await provisionBeads(good.release, out, good.cache), 'utf8'), 'synthetic');
  const empty = pack('empty', 'other');
  await assert.rejects(provisionBeads(empty.release, path.join(root, 'none'), empty.cache));
  writeFileSync(good.cached, 'changed later');
  await assert.rejects(provisionBeads(good.release, path.join(root, 'changed'), good.cache), /SHA-256 mismatch/);
  assert.ok(!existsSync(path.join(root, 'changed')));
});

test('the job starts every real-bd test with pinned actions, no secret and read-only rights, and a missing program fails', () => {
  assert.deepEqual(BEADS_REAL_TESTS.map(file => path.basename(file)).sort(), readdirSync('tests/backend').filter(name => /^beads-.*-real\.test\.ts$/.test(name)).sort());
  const job = readFileSync('.github/workflows/ci.yml', 'utf8').split('\n  beads-real:\n')[1]!.split(/\n  [\w-]+:\n/)[0]!;
  assert.match(job, /^    if: needs\.gate\.outputs\.beads == 'true'$/m);
  assert.match(job, /^    timeout-minutes: \d+$/m);
  assert.match(job, /^    permissions:\n      contents: read\n    \w/m);
  assert.match(job, /persist-credentials: false/);
  assert.doesNotMatch(job, /secrets\.|github\.token|continue-on-error/);
  for (const [, action] of job.matchAll(/uses: (\S+)/g)) assert.match(action!, /@[0-9a-f]{40}$/);
  assert.deepEqual([...job.matchAll(/os: ([\w.-]+)/g)].map(match => match[1]), ['ubuntu-22.04', 'windows-2025', 'macos-15']);
  const folder = mkdtempSync(path.join(tmpdir(), 'beads-missing-'));
  try {
    const run = spawnSync(process.execPath, ['--experimental-strip-types', '--test', '--test-reporter=tap', ...BEADS_REAL_TESTS],
      { env: { PATH: process.env.PATH, HOME: folder, TMPDIR: folder, AP_BEADS_REAL_ROOT: path.join(folder, 'programs') }, encoding: 'utf8', timeout: 60_000 });
    assert.equal(run.status, 1);
    assert.match(run.stdout, /^# pass 0$/m);
    // In the copy file one for each release, two about open files and the case of this system, one in each of the others.
    assert.match(run.stdout, /^# fail 8$/m);
  } finally { rmSync(folder, { recursive: true, force: true }); }
});
