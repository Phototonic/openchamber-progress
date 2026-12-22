/** Checks this build of Agent Progress against the newest published OpenChamber: `bun run verify:newest`. Linux x64 only.
 *
 *   verify-newest.ts --chromium <file> [--revision <commit>] [--main <commit>] [--only <text>] [--cache <folder>] [--beads <bd program>]
 *
 * Advisory: it is not part of CI, of `verify:host` or of any release gate, and it never changes the pinned releases.
 * First, with the network, it asks GitHub for the newest release and for the OpenCode release it is built with,
 * verifies both downloads and writes a lock file for the host's npm dependencies. Then `verify-host.ts` runs its usual
 * rehearsal against that pair, offline, and takes pictures of the extension inside the web host.
 *
 * Nobody has reviewed an unpinned release, so nothing it brings runs with access to this account: its package scripts
 * are never run, its dependencies are fixed by digest before any is installed, and the host itself starts only behind
 * `offline.ts`, where this account's files do not exist. A digest from GitHub shows that the download is what GitHub published, not that the release is good. */
import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { checkLock, fetchRelease, type Pair, type Release } from './host-releases.ts';

const releases = {
  openchamber: { repository: 'openchamber/openchamber', asset: (version: string) => `openchamber-web-${version}.tgz` },
  opencode: { repository: 'anomalyco/opencode', asset: () => 'opencode-linux-x64.tar.gz' },
};

/** One release as GitHub describes it, in the form of a pin. */
export function releasePin(program: keyof typeof releases, answer: any): Release {
  const version = /^v(\d+\.\d+\.\d+)$/.exec(answer?.tag_name ?? '')?.[1];
  assert.ok(version && answer.draft === false && answer.prerelease === false, `${program}: a published stable release required`);
  const { repository, asset } = releases[program], name = asset(version);
  const file = answer.assets.find((entry: any) => entry.name === name);
  const url = `https://github.com/${repository}/releases/download/v${version}/${name}`;
  assert.equal(file?.browser_download_url, url, `${program} ${version}: ${name} is not among the published files`);
  const sha256 = /^sha256:([0-9a-f]{64})$/.exec(file.digest ?? '')?.[1];
  assert.ok(sha256, `${program} ${version}: GitHub gives no SHA-256`);
  return { version, released: answer.published_at.slice(0, 10), url, sha256 };
}

/** The OpenCode release a host is built with: the exact version of the client it depends on. */
export function builtWith(manifest: any, version: string): string {
  assert.deepEqual([manifest.name, manifest.version], ['@openchamber/web', version], 'the archive holds the release it is named after');
  const client = manifest.dependencies?.['@opencode/client'];
  assert.match(client ?? '', /^\d+\.\d+\.\d+$/, 'the host names one exact OpenCode version');
  return client;
}

async function ask(program: keyof typeof releases, which: string): Promise<Release> {
  const response = await fetch(`https://api.github.com/repos/${releases[program].repository}/releases/${which}`,
    { headers: { accept: 'application/vnd.github+json', 'user-agent': 'host-release-check' }, signal: AbortSignal.timeout(30_000) });
  assert.ok(response.ok, `GitHub answered ${response.status} for the ${program} release`);
  return releasePin(program, await response.json());
}

async function main() {
  const flags = new Map<string, string>();
  for (let i = 2; i < process.argv.length; i += 2) {
    const [name, value] = [process.argv[i]!, process.argv[i + 1]];
    if (!['--chromium', '--revision', '--main', '--only', '--cache', '--beads'].includes(name) || !value) throw new Error(`Unknown or incomplete option: ${name}`);
    flags.set(name, value);
  }
  assert.ok(process.platform === 'linux' && process.arch === 'x64', 'Linux x64 required');
  const chromium = flags.get('--chromium') ?? process.env.CHROMIUM_PATH;
  assert.ok(chromium && existsSync(chromium), 'Pass --chromium <file> or set CHROMIUM_PATH to an installed Chromium; none is downloaded.');
  const cache = path.resolve(flags.get('--cache') ?? 'build/newest-host/downloads');

  const openchamber = await ask('openchamber', 'latest');
  // Ignored by Git, like everything under build/.
  const output = path.resolve('build/newest-host', openchamber.version), pins = path.join(output, 'pins'), pictures = path.join(output, 'pictures');
  const summary = path.join(output, 'rehearsal.json'), lock = path.join(pins, openchamber.version);
  rmSync(output, { recursive: true, force: true });
  mkdirSync(lock, { recursive: true });
  const archive = await fetchRelease(openchamber, cache);
  const manifest = spawnSync('tar', ['-xzOf', archive, 'package/package.json'], { encoding: 'utf8', timeout: 60_000 });
  assert.equal(manifest.status, 0, 'the archive holds a package');
  const opencode = await ask('opencode', `tags/v${builtWith(JSON.parse(manifest.stdout), openchamber.version)}`);
  await fetchRelease(opencode, cache);
  const newest: Pair = { openchamber, opencode };
  writeFileSync(path.join(pins, 'releases.json'), JSON.stringify({ newest }, null, 2) + '\n');
  for (const [program, release] of Object.entries(newest)) console.log(`${program} ${release.version}, released ${release.released}\n  ${release.url}\n  SHA-256 ${release.sha256}`);

  const work = mkdtempSync(path.join(tmpdir(), 'newest-host-lock-'));
  try {
    copyFileSync(archive, path.join(work, `openchamber-web-${openchamber.version}.tgz`));
    writeFileSync(path.join(work, 'package.json'), JSON.stringify({ name: `host-release-${openchamber.version.replaceAll('.', '-')}`, version: '0.0.0', private: true,
      description: 'Installs exactly one released OpenChamber web host for the host release checks. Install only through scripts/host-releases.ts, which verifies the archive first',
      dependencies: { '@openchamber/web': `file:openchamber-web-${openchamber.version}.tgz` } }, null, 2) + '\n');
    // Resolves versions and digests only: nothing is installed and no package script runs. This account's npm
    // settings stay out of it, because they may hold a login.
    const resolved = spawnSync('npm', ['install', '--package-lock-only', '--ignore-scripts', '--no-audit', '--no-fund', '--registry=https://registry.npmjs.org/'],
      { cwd: work, env: { PATH: process.env.PATH, HOME: work, LANG: 'C.UTF-8' }, encoding: 'utf8', timeout: 300_000 });
    assert.equal(resolved.status, 0, `npm could not resolve the host's dependencies\n${resolved.stderr}`);
    for (const file of ['package.json', 'package-lock.json']) copyFileSync(path.join(work, file), path.join(lock, file));
  } finally { rmSync(work, { recursive: true, force: true }); }
  checkLock(JSON.parse(readFileSync(path.join(lock, 'package-lock.json'), 'utf8')), openchamber.version);

  const passed = [...flags].filter(([name]) => ['--revision', '--main', '--only', '--beads'].includes(name)).flat();
  spawnSync(process.execPath, ['--experimental-strip-types', fileURLToPath(new URL('verify-host.ts', import.meta.url)), '--pins', pins, '--cache', cache,
    '--pictures', pictures, '--chromium', chromium, '--summary', summary, ...passed], { stdio: 'inherit' });

  const { pass, partial, version, revision, failedPreparation, steps } = JSON.parse(readFileSync(summary, 'utf8'));
  const parts = [['Rehearsal', steps.filter((step: any) => !step.name.startsWith('pictures: '))], ['Pictures', steps.filter((step: any) => step.name.startsWith('pictures: '))]] as const;
  console.log(`\nAgent Progress ${version || 'unknown version'} (${revision.slice(0, 7) || 'unknown revision'}) on OpenChamber ${openchamber.version} with OpenCode ${opencode.version}${partial ? ', partial run' : ''}`);
  if (failedPreparation) console.log('FAILED  Preparation: see above');
  for (const [name, all] of parts) {
    const failed = all.filter((step: any) => !step.pass);
    console.log(`${!all.length ? 'NOT RUN' : failed.length ? 'FAILED ' : 'passed '} ${name}: ${all.length - failed.length} of ${all.length}`);
    for (const step of failed) console.log(`          ${step.name}: ${step.detail}`);
  }
  console.log(`Versions, digests, lock file and results: ${path.relative(process.cwd(), output)}\nThis check is advisory: it decides nothing about a merge or a release.`);
  process.exitCode = pass ? 0 : 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
