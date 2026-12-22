import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { expectedHost, expectedOpenCode, fetchRelease, hostReleases, hostSelection, pinProblem, type Release } from '../../scripts/host-releases.ts';
import { offlineEnvironment, offlineSupported, runOffline } from '../../scripts/offline.ts';
import { MINIMUM_HOST } from '../../scripts/supported-versions.ts';

const file = (name: string) => readFileSync(new URL(`../../${name}`, import.meta.url), 'utf8');
const temporary = (t: { after(fn: () => void): void }) => {
  const root = mkdtempSync(path.join(tmpdir(), 'host-releases-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
};

test('host pins name official releases, start at the supported floor and are not brand new', () => {
  assert.equal(hostReleases.minimum.openchamber.version, MINIMUM_HOST, 'a new floor needs a new minimum pair');
  for (const [name, pair] of Object.entries(hostReleases)) {
    const { openchamber, opencode } = pair;
    assert.equal(openchamber.url, `https://github.com/openchamber/openchamber/releases/download/v${openchamber.version}/openchamber-web-${openchamber.version}.tgz`);
    assert.equal(opencode.url, `https://github.com/anomalyco/opencode/releases/download/v${opencode.version}/opencode-linux-x64.tar.gz`);
    for (const release of [openchamber, opencode]) {
      assert.match(release.sha256, /^[0-9a-f]{64}$/);
      assert.equal(pinProblem(release), undefined, `${name}: ${release.url}`);
    }
  }
  for (const program of ['openchamber', 'opencode'] as const)
    assert.notEqual(hostReleases.newer[program].version, hostReleases.minimum[program].version);
});

test('a pin waits two weeks unless it carries a written reason of its own', () => {
  const now = Date.parse('2026-06-15T12:00:00Z');
  const pin = (released: string, more: object = {}) => ({ version: '1.0.0', url: '', sha256: '', released, ...more }) as Release;
  assert.equal(pinProblem(pin('2026-06-01'), now), undefined);
  assert.match(pinProblem(pin('2026-06-02'), now)!, /less than two weeks/);
  assert.equal(pinProblem(pin('2026-06-14', { earlyReason: 'Fixes a security problem in the pinned release' }), now), undefined);
  for (const earlyReason of ['', '  ', null, true]) for (const released of ['2026-06-14', '2026-01-01'])
    assert.match(pinProblem(pin(released, { earlyReason }), now)!, /written reason/);
  for (const released of ['', 'soon', '2026-06-16']) for (const more of [{}, { earlyReason: 'A reason' }])
    assert.match(pinProblem(pin(released, more), now)!, /the day it was released/);
});

test('host dependencies are pinned by digest and come from the npm registry or the verified archive', () => {
  for (const { openchamber: { version } } of Object.values(hostReleases)) {
    const lock = JSON.parse(file(`tests/fixtures/host-releases/${version}/package-lock.json`));
    const archive = `file:openchamber-web-${version}.tgz`;
    assert.deepEqual(lock.packages[''].dependencies, { '@openchamber/web': archive });
    for (const [name, entry] of Object.entries<any>(lock.packages)) {
      if (!name || entry.inBundle) continue;
      assert.match(entry.integrity ?? '', /^sha512-/, name);
      assert.ok(entry.resolved === archive || entry.resolved.startsWith('https://registry.npmjs.org/'), name);
    }
  }
});

test('an archive with any other digest is refused and never cached', async t => {
  const root = temporary(t), server = createServer((_request, response) => response.end('unexpected bytes'));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.close(); });
  const url = `http://127.0.0.1:${(server.address() as { port: number }).port}/release.tgz`;
  const release = { version: '1.0.0', released: '2026-01-01', url, sha256: createHash('sha256').update('expected bytes').digest('hex') };
  await assert.rejects(fetchRelease(release, root), /SHA-256 mismatch/);
  assert.deepEqual(readdirSync(root), []);
  const cached = await fetchRelease({ ...release, sha256: createHash('sha256').update('unexpected bytes').digest('hex') }, root);
  writeFileSync(cached, 'changed later');
  await assert.rejects(fetchRelease({ ...release, sha256: createHash('sha256').update('unexpected bytes').digest('hex') }, root), /mismatch in the cache/);
});

test('a gate runs against the oldest supported host unless a pinned one is selected', t => {
  const before = process.env.AGENT_PROGRESS_HOST_VERSION;
  t.after(() => { if (before === undefined) delete process.env.AGENT_PROGRESS_HOST_VERSION; else process.env.AGENT_PROGRESS_HOST_VERSION = before; });
  delete process.env.AGENT_PROGRESS_HOST_VERSION;
  assert.equal(expectedHost(), MINIMUM_HOST);
  assert.equal(expectedOpenCode(), hostReleases.minimum.opencode.version);
  assert.match(file('docs/compatibility.md'), new RegExp(`^\\| OpenCode \\| ${expectedOpenCode().replaceAll('.', '\\.')} or later \\|$`, 'm'), 'the documented minimum');
  assert.deepEqual(hostSelection(), {});
  const { version } = hostReleases.newer.openchamber;
  process.env.AGENT_PROGRESS_HOST_VERSION = version;
  assert.equal(expectedHost(), version);
  assert.equal(expectedOpenCode(), hostReleases.newer.opencode.version);
  assert.deepEqual(hostSelection(), { AGENT_PROGRESS_HOST_VERSION: version });
  process.env.AGENT_PROGRESS_HOST_VERSION = '9.9.9';
  assert.throws(() => expectedHost(), /pinned release/);
});

test('offline commands see loopback only, a synthetic home, a private fixture folder and leave no process', t => {
  if (!offlineSupported()) return t.skip('this machine does not permit the isolation');
  const root = temporary(t), marker = path.join(root, 'late');
  const offline = offlineEnvironment(root, {});
  const script = `const fs=require('fs');require('child_process').spawn('sh',['-c','sleep 2; touch ${marker}'],{detached:true,stdio:'ignore'}).unref();
    console.log(JSON.stringify({uid:process.getuid(),interfaces:Object.keys(require('os').networkInterfaces()),home:process.env.HOME,fixtures:fs.readdirSync('/tmp/opencode'),names:Object.keys(process.env)}))`;
  const result = runOffline(offline, ['node', '-e', script], { cwd: root, timeout: 20_000, capture: true });
  assert.equal(result.status, 0, result.stderr);
  const seen = JSON.parse(result.stdout);
  assert.deepEqual({ ...seen, names: undefined }, { uid: process.getuid!(), interfaces: ['lo'], home: path.join(root, 'home'), fixtures: [], names: undefined });
  assert.deepEqual(seen.names.filter((name: string) => !/^(PATH|LANG|HOME|XDG_\w+|TMPDIR|PWD|OLDPWD|SHLVL|_)$/.test(name)), []);
  spawnSync('sleep', ['2.5']);
  assert.equal(existsSync(marker), false, 'the background process ended with the command');
});

test('the rehearsal workflow is manual, read-only, bounded and runs the same command as a local rehearsal', () => {
  const workflow = file('.github/workflows/host-rehearsal.yml');
  assert.match(workflow, /^on:\n  workflow_dispatch:\n/m);
  assert.doesNotMatch(workflow, /pull_request:|push:|schedule:/);
  assert.match(workflow, /^permissions:\n  contents: read\njobs:/m);
  assert.equal(workflow.match(/permissions:/g)!.length, 1);
  assert.doesNotMatch(workflow, /secrets\.|github\.token|continue-on-error/);
  assert.match(workflow, /timeout-minutes: \d+/);
  for (const [, action] of workflow.matchAll(/uses: (\S+)/g)) assert.match(action!, /@[0-9a-f]{40}$/);
  assert.match(workflow, /persist-credentials: false/);
  // Inputs reach the shell through the environment, never through text substitution.
  for (const [, script] of workflow.matchAll(/^ +run: (.+)$/gm)) assert.doesNotMatch(script!, /\$\{\{/);
  assert.match(workflow, /bun run verify:host --pair "\$PAIR"/);
  assert.equal(JSON.parse(file('package.json')).scripts['verify:host'], 'node --experimental-strip-types scripts/verify-host.ts');
  const matrix = workflow.match(/pair: \[(.+)\]/)![1]!.split(', ');
  assert.deepEqual(matrix, Object.keys(hostReleases));
});
