/** The released OpenChamber and OpenCode builds the host release checks run against, and how to get them.
 * Every archive is verified against the digest recorded in the repository before anything reads it. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync } from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { hostPackageVersion } from './host-package-version.ts';
import { MINIMUM_HOST } from './supported-versions.ts';

/** `earlyReason` is the maintainer's written decision to pin this one release before it is two weeks old. */
export type Release = { version: string; released: string; url: string; sha256: string; earlyReason?: string };
export type PairName = 'minimum' | 'newer';
export type Pair = { openchamber: Release; opencode: Release };
export type Provisioned = { hostModule: string; opencode: string };

/** `releases.json`, and for each OpenChamber version a folder with the lock file of its npm dependencies. */
export const pinFolder = fileURLToPath(new URL('../tests/fixtures/host-releases/', import.meta.url));
export const hostReleases: Record<PairName, Pair> = JSON.parse(readFileSync(path.join(pinFolder, 'releases.json'), 'utf8'));

/** Why a release may not be pinned yet, or undefined. Two weeks leave time for a bad release to be noticed. */
export function pinProblem(release: Release, now = Date.now()): string | undefined {
  const age = now - Date.parse(release.released);
  if (!(age >= 0)) return 'needs the day it was released';
  if (release.earlyReason !== undefined)
    return typeof release.earlyReason === 'string' && release.earlyReason.trim() ? undefined : 'earlyReason needs a written reason';
  return age >= 14 * 86_400_000 ? undefined : 'was released less than two weeks ago';
}

/** A gate runs against the oldest supported host unless the host release checks select another pinned one. */
export function expectedHost(): string {
  const selected = process.env.AGENT_PROGRESS_HOST_VERSION;
  if (selected === undefined) return MINIMUM_HOST;
  assert.ok(Object.values(hostReleases).some(pair => pair.openchamber.version === selected), 'AGENT_PROGRESS_HOST_VERSION must name a pinned release');
  return selected;
}
/** The OpenCode release pinned beside `expectedHost()`; by default the oldest supported one. */
export const expectedOpenCode = (): string => Object.values(hostReleases).find(pair => pair.openchamber.version === expectedHost())!.opencode.version;
/** The selection, for a gate that starts its worker with a clean environment. */
export const hostSelection = (): NodeJS.ProcessEnv =>
  process.env.AGENT_PROGRESS_HOST_VERSION === undefined ? {} : { AGENT_PROGRESS_HOST_VERSION: process.env.AGENT_PROGRESS_HOST_VERSION };

export async function sha256(file: string): Promise<string> {
  const hash = createHash('sha256');
  await pipeline(createReadStream(file), hash);
  return hash.digest('hex');
}

/** Returns a verified archive from the cache folder, downloading it first when it is missing. */
export async function fetchRelease(release: Release, cache: string): Promise<string> {
  const file = path.join(cache, `${release.sha256.slice(0, 12)}-${path.basename(new URL(release.url).pathname)}`);
  if (!existsSync(file)) {
    mkdirSync(cache, { recursive: true });
    const partial = `${file}.${process.pid}.partial`;
    try {
      for (let attempt = 1; ; attempt++) {
        try {
          const response = await fetch(release.url, { signal: AbortSignal.timeout(300_000) });
          assert.ok(response.ok && response.body, `status ${response.status}`);
          await pipeline(Readable.fromWeb(response.body as import('node:stream/web').ReadableStream), createWriteStream(partial));
          break;
        } catch (error) {
          if (attempt === 3) throw new Error(`Download failed: ${release.url}`, { cause: error });
        }
      }
      assert.equal(await sha256(partial), release.sha256, `SHA-256 mismatch, refusing to use ${release.url}`);
      renameSync(partial, file);
    } finally { rmSync(partial, { force: true }); }
  }
  assert.equal(await sha256(file), release.sha256, `SHA-256 mismatch in the cache, delete it and retry: ${path.basename(file)}`);
  return file;
}

/** Every npm dependency is pinned by digest and comes from the npm registry or from the verified archive. */
export function checkLock(lock: any, version: string): void {
  const archive = `file:openchamber-web-${version}.tgz`;
  assert.deepEqual(lock.packages[''].dependencies, { '@openchamber/web': archive });
  for (const [name, entry] of Object.entries<any>(lock.packages)) {
    if (!name || entry.inBundle) continue;
    assert.match(entry.integrity ?? '', /^sha512-/, name);
    assert.ok(entry.resolved === archive || entry.resolved?.startsWith('https://registry.npmjs.org/'), name);
  }
}

const run = (command: string, args: string[], cwd: string, env: NodeJS.ProcessEnv, timeout: number) => {
  const result = spawnSync(command, args, { cwd, env, encoding: 'utf8', timeout, maxBuffer: 8 * 1024 * 1024 });
  if (result.status !== 0) throw new Error(`${path.basename(command)} ${args[0]} failed\n${result.stdout ?? ''}${result.stderr ?? ''}`);
};

/** Unpacks one pair into a new folder. Nothing from the archives runs here: package scripts are off and the CLI is not started. */
export async function provision(pair: Pair, target: string, cache: string, env: NodeJS.ProcessEnv, pins = pinFolder): Promise<Provisioned> {
  mkdirSync(target);
  const [web, cli] = [await fetchRelease(pair.openchamber, cache), await fetchRelease(pair.opencode, cache)];
  const host = path.join(target, 'openchamber'), native = path.join(target, 'opencode');
  mkdirSync(host); mkdirSync(native);
  // The host's npm dependencies are not in its archive: the lock file pins each one by digest.
  for (const file of ['package.json', 'package-lock.json']) copyFileSync(path.join(pins, pair.openchamber.version, file), path.join(host, file));
  copyFileSync(web, path.join(host, `openchamber-web-${pair.openchamber.version}.tgz`));
  run('npm', ['ci', '--ignore-scripts', '--no-audit', '--no-fund', '--registry=https://registry.npmjs.org/'], host, env, 300_000);
  run('tar', ['-xzf', cli, '-C', native, '--no-same-owner'], native, env, 120_000);
  const hostModule = path.join(host, 'node_modules/@openchamber/web/build/server/lib/guests/install.js');
  assert.equal(hostPackageVersion(hostModule), pair.openchamber.version, 'unpacked OpenChamber version');
  return { hostModule, opencode: path.join(native, 'opencode') };
}
