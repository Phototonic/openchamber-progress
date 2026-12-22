/** Gets the pinned official `bd` releases for this system and runs the opt-in tests that start them.
 * Every archive is verified against the digest recorded in the repository before anything reads it.
 *   node --experimental-strip-types scripts/beads-real.ts [--cache <folder>] */
import assert from 'node:assert/strict';
import { lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { fetchRelease, type Release } from './host-releases.ts';
import { offlineEnvironment, offlineSupported, runOffline } from './offline.ts';

export const BEADS_REAL_TESTS = ['beads-copy-real', 'beads-cli-real', 'beads-routes-real'].map(name => `tests/backend/${name}.test.ts`);
const TEST_LIMIT_MS = 25 * 60_000;
const repository = fileURLToPath(new URL('../', import.meta.url));

type Pins = Record<string, { released: string; earlyReason?: string; archives: Record<string, { url: string; sha256: string }> }>;
/** The releases for one system (`linux-x64`, `win32-x64`, `darwin-arm64`). An unknown system is an error, never a skip. */
export function beadsReleases(system = `${process.platform}-${process.arch}`): Release[] {
  const pins: Pins = JSON.parse(readFileSync(new URL('../tests/fixtures/beads-releases/releases.json', import.meta.url), 'utf8'));
  return Object.entries(pins).map(([version, { archives, ...when }]) => {
    const archive = archives[system];
    assert.ok(archive, `No bd ${version} is pinned for ${system}`);
    return { version, ...when, ...archive };
  });
}

/** Unpacks only the program of a verified archive into `<root>/<release>/`. Nothing from it runs here. */
export async function provisionBeads(release: Release, root: string, cache: string): Promise<string> {
  const archive = await fetchRelease(release, cache);
  const folder = path.join(root, release.version), windows = archive.endsWith('.zip');
  mkdirSync(folder, { recursive: true });
  // The tar of Windows itself reads ZIP files; the one of Git for Windows, often first on the path, does not.
  const tar = windows ? path.join(process.env.SystemRoot!, 'System32', 'tar.exe') : 'tar';
  const { status, stderr, error } = spawnSync(tar, ['-xf', archive, '-C', folder], { encoding: 'utf8', timeout: 120_000 });
  assert.equal(status, 0, `Unpacking bd ${release.version} failed: ${error?.message ?? stderr}`);
  const program = path.join(folder, windows ? 'bd.exe' : 'bd');
  assert.ok(lstatSync(program).isFile(), `bd ${release.version} is not in its archive`);
  return program;
}

/** Only this machine can be reached. macOS runs every command below one that carries the profile. */
const MAC_PROFILE = '(version 1)(allow default)(deny network-outbound)(allow network-outbound (remote ip "localhost:*"))(allow network-outbound (remote unix-socket))';
/** Fails when a server on the internet answers. */
const PROBE = "const s=require('node:net').connect(443,'1.1.1.1');s.setTimeout(5000,()=>process.exit(0));s.on('error',()=>process.exit(0));s.on('connect',()=>{console.error('The network can be reached');process.exit(1)})";

const powershell = (script: string, env: Record<string, string>): void => {
  const { status, stderr, error } = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `$ErrorActionPreference = 'Stop'; ${script}`], { env: { ...process.env, ...env }, encoding: 'utf8', timeout: 120_000 });
  assert.equal(status, 0, `Windows Firewall: ${error?.message ?? stderr}`);
};

/** The tests in a folder of their own, without a network where the system allows that. Returns their exit code. */
function runTests(root: string, scratch: string, programs: readonly string[]): number {
  const tests = [process.execPath, '--experimental-strip-types', '--test', '--test-concurrency=1', ...BEADS_REAL_TESTS];
  if (process.platform === 'linux') {
    assert.ok(offlineSupported(), 'This system does not allow the namespaces that keep bd offline');
    // Both are read-only there; the stores and homes are made in the environment's own folder.
    const offline = offlineEnvironment(scratch, {}, undefined, [scratch, repository]);
    return runOffline(offline, ['node', ...tests.slice(1)], { cwd: repository, env: { AP_BEADS_REAL_ROOT: root }, timeout: TEST_LIMIT_MS }).status ?? 1;
  }
  const run = (command: readonly string[]): number =>
    spawnSync(command[0]!, command.slice(1), { cwd: repository, env: { ...process.env, AP_BEADS_REAL_ROOT: root }, stdio: 'inherit', timeout: TEST_LIMIT_MS }).status ?? 1;
  if (process.platform === 'darwin') {
    const offline = ['/usr/bin/sandbox-exec', '-p', MAC_PROFILE];
    assert.equal(run([...offline, process.execPath, '-e', PROBE]), 0, 'The network is off');
    return run([...offline, ...tests]);
  }
  // The rules name the programs, so they end with this run's folder. Changing the firewall is for a disposable machine only.
  if (process.env.GITHUB_ACTIONS === 'true') powershell("Set-NetFirewallProfile -All -Enabled True; foreach ($p in $env:AP_PROGRAMS -split ';') { [void](New-NetFirewallRule -DisplayName 'bd offline' -Direction Outbound -Action Block -Program $p) }", { AP_PROGRAMS: programs.join(';') });
  else console.warn('bd can reach the network in this run: only CI changes the firewall.');
  if (process.env.AP_BEADS_PROBE === '1') run([process.execPath, '--experimental-strip-types', 'tests/backend/beads-probe.ts']);
  return run(tests);
}

async function main(args: readonly string[]): Promise<number> {
  assert.ok(args.length === 0 || (args.length === 2 && args[0] === '--cache'), 'Usage: beads-real.ts [--cache <folder>]');
  const scratch = mkdtempSync(path.join(realpathSync.native(tmpdir()), 'beads-run-'));
  try {
    const root = path.join(scratch, 'programs'), programs: string[] = [];
    for (const release of beadsReleases()) {
      programs.push(await provisionBeads(release, root, path.resolve(args[1] ?? path.join(scratch, 'cache'))));
      console.log(`Verified bd ${release.version}`);
    }
    return runTests(root, scratch, programs);
  } finally { rmSync(scratch, { recursive: true, force: true, maxRetries: 5 }); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = await main(process.argv.slice(2));
