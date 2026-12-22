import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { checkLock, expectedHost, expectedOpenCode, fetchRelease, hostReleases, hostSelection, pinProblem, type Release } from '../../scripts/host-releases.ts';
import { builtWith, releasePin } from '../../scripts/verify-newest.ts';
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
    checkLock(lock, version);
    const [name] = Object.entries<any>(lock.packages).find(([key, entry]) => key && !entry.inBundle)!;
    for (const change of [{ integrity: undefined }, { integrity: 'sha1-AAAA' }, { resolved: 'https://packages.example/a.tgz' }, { resolved: undefined }])
      assert.throws(() => checkLock({ packages: { ...lock.packages, [name]: { ...lock.packages[name], ...change } } }, version));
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

test('offline commands see loopback only, a synthetic home, no file of this account and leave no process', t => {
  if (!offlineSupported()) return t.skip('this machine does not permit the isolation');
  const root = temporary(t), other = temporary(t), files = path.join(root, 'files'), marker = path.join(files, 'late');
  const offline = offlineEnvironment(root, {});
  writeFileSync(path.join(other, 'private'), 'private');
  const script = `const fs=require('fs');require('child_process').spawn('sh',['-c','sleep 2; touch ${marker}'],{detached:true,stdio:'ignore'}).unref();
    console.log(JSON.stringify({uid:process.getuid(),interfaces:Object.keys(require('os').networkInterfaces()),home:process.env.HOME,fixtures:fs.readdirSync('/tmp/opencode'),top:fs.readdirSync('/'),names:Object.keys(process.env)}))`;
  const result = runOffline(offline, ['node', '-e', script], { cwd: files, timeout: 20_000, capture: true });
  assert.equal(result.status, 0, result.stderr);
  const seen = JSON.parse(result.stdout);
  assert.deepEqual({ ...seen, names: undefined, top: undefined }, { uid: process.getuid!(), interfaces: ['lo'], home: path.join(files, path.basename(root), 'home'), fixtures: [], names: undefined, top: undefined });
  assert.deepEqual(seen.top.filter((name: string) => !/^(bin|sbin|lib\w*|usr|etc|proc|dev|tmp)$/.test(name)), [], 'no home folder, repository or session socket');
  assert.deepEqual(seen.names.filter((name: string) => !/^(PATH|LANG|HOME|XDG_\w+|TMPDIR|PWD|OLDPWD|SHLVL|_)$/.test(name)), []);
  spawnSync('sleep', ['2.5']);
  assert.equal(existsSync(marker), false, 'the background process ended with the command');

  // Writing works in its own folder and nowhere else, and a link left there leads nowhere on a later run either.
  const write = `const fs=require('fs');const can=f=>{try{fs.writeFileSync(f,'x');return true}catch{return false}};fs.symlinkSync('${other}','${files}/link');
    console.log(JSON.stringify([can('${files}/own'),can('${root}/given'),can('${root}/bin/node'),can('${other}/private'),can('/tmp/anything'),can('/etc/anything'),can('${path.resolve('package.json')}')]))`;
  assert.deepEqual(JSON.parse(runOffline(offline, ['node', '-e', write], { cwd: files, timeout: 20_000, capture: true }).stdout), [true, false, false, false, false, false, false]);
  const read = runOffline(offline, ['cat', path.join(files, 'link/private'), path.resolve('package.json')], { cwd: files, timeout: 20_000, capture: true });
  assert.equal(read.stdout, '');
  assert.equal(readFileSync(path.join(other, 'private'), 'utf8'), 'private');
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
  assert.doesNotMatch(workflow, /--pins|--pictures/, 'the pinned rehearsal takes no other releases');
  const matrix = workflow.match(/pair: \[(.+)\]/)![1]!.split(', ');
  assert.deepEqual(matrix, Object.keys(hostReleases));
});

test('the newest release is taken only as a published stable release with a digest', () => {
  const url = 'https://github.com/openchamber/openchamber/releases/download/v9.8.7/openchamber-web-9.8.7.tgz';
  const file = { name: 'openchamber-web-9.8.7.tgz', browser_download_url: url, digest: `sha256:${'a'.repeat(64)}` };
  const answer = { tag_name: 'v9.8.7', draft: false, prerelease: false, published_at: '2026-06-01T10:00:00Z', assets: [{ name: 'other.zip' }, file] };
  const expected = { version: '9.8.7', released: '2026-06-01', url, sha256: 'a'.repeat(64) };
  assert.deepEqual(releasePin('openchamber', answer), expected);
  for (const change of [{ tag_name: 'v9.8.7-beta.1' }, { tag_name: 'cli-v9.8.7' }, { draft: true }, { prerelease: true }])
    assert.throws(() => releasePin('openchamber', { ...answer, ...change }), /published stable release/);
  assert.throws(() => releasePin('openchamber', { ...answer, assets: [] }), /not among the published files/);
  assert.throws(() => releasePin('openchamber', { ...answer, assets: [{ ...file, browser_download_url: 'https://downloads.example/openchamber-web-9.8.7.tgz' }] }), /not among/);
  assert.throws(() => releasePin('openchamber', { ...answer, assets: [{ ...file, digest: null }] }), /no SHA-256/);

  const manifest = { name: '@openchamber/web', version: '9.8.7', dependencies: { '@opencode/client': '5.4.3' } };
  assert.equal(builtWith(manifest, '9.8.7'), '5.4.3');
  assert.throws(() => builtWith(manifest, '9.8.6'), /named after/);
  for (const client of ['^5.4.3', undefined]) assert.throws(() => builtWith({ ...manifest, dependencies: { '@opencode/client': client } }, '9.8.7'), /exact OpenCode version/);
});

test('the check against the newest release stays advisory', () => {
  assert.equal(JSON.parse(file('package.json')).scripts['verify:newest'], 'node --experimental-strip-types scripts/verify-newest.ts');
  for (const workflow of readdirSync(new URL('../../.github/workflows/', import.meta.url)))
    assert.doesNotMatch(file(`.github/workflows/${workflow}`), /verify[:-]newest/, workflow);
  for (const [name, command] of Object.entries<string>(JSON.parse(file('package.json')).scripts))
    if (name !== 'verify:newest') assert.doesNotMatch(command, /verify[:-]newest/, name);
  for (const script of readdirSync(new URL('../../scripts/', import.meta.url)))
    if (script !== 'verify-newest.ts') assert.doesNotMatch(file(`scripts/${script}`), /import .*verify-newest|spawn.*verify-newest/, script);
});
