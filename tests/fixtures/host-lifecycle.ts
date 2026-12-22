/** One released OpenChamber web host with one released OpenCode, driven over the host's own HTTP API: install,
 * approve, configure, report, update and uninstall through one install source. No browser and no model: the scripted
 * provider of `managed-companion-observer.ts` answers. Started by `scripts/verify-host.ts` inside `scripts/offline.ts`;
 * it refuses to run anywhere else.
 *
 *   host-lifecycle.ts <options.json>
 *
 * Writes `<options.json>.result`. A failure names the stage it stopped at and never repeats paths outside the fixture. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { networkInterfaces } from 'node:os';
import { pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { OpenCode } from '@opencode/client';
import { hostPackageVersion } from '../../scripts/host-package-version.ts';
import { isolatedEnvironment } from './managed.ts';
import { managedBindingFile, readManagedBinding } from '../../shared/managed-binding.ts';
import { Store } from '../../shared/store.ts';
import { writeGuestGitRemote } from './guest-git-remote.ts';

export type LifecycleOptions = {
  hostModule: string; opencode: string; hostVersion: string; opencodeVersion: string;
  source: 'folder' | 'zip' | 'git';
  /** Extension folders as packaged; `<folder>.zip` sits beside each. No `previous` means a first install. */
  candidate: string; previous?: string;
  /** The same two packages as branches, for the Git source. */
  repository: string; candidateBranch: string; previousBranch?: string;
};

const id = 'agent-progress-probe', plugin = 'agent-progress';
const options: LifecycleOptions = JSON.parse(fs.readFileSync(process.argv[2]!, 'utf8'));
assert.deepEqual(Object.keys(networkInterfaces()), ['lo'], 'loopback-only network required');
assert.ok(process.env.TMPDIR && process.env.HOME?.startsWith(path.dirname(process.env.TMPDIR)), 'synthetic home required');
assert.equal(fs.existsSync('/etc/opencode'), false, 'system configuration disallows this fixture');

const root = fs.mkdtempSync(path.join(process.env.TMPDIR, 'lifecycle-')), env = isolatedEnvironment(root);
const versionOf = (folder: string): string => JSON.parse(fs.readFileSync(path.join(folder, 'package.json'), 'utf8')).version;
const candidateVersion = versionOf(options.candidate), previousVersion = options.previous && versionOf(options.previous);
const completed: string[] = [];
let stage = 'start', server: any, nativePid: number | undefined, store: Store | undefined;
const enter = (name: string) => { completed.push(stage); stage = name; };
const wait = async <T>(read: () => Promise<T>, ok: (value: T) => boolean, label: string, ms = 20_000): Promise<T> => {
  for (const end = Date.now() + ms; ;) {
    let value: T | undefined;
    try { value = await read(); } catch { /* not ready yet */ }
    if (value !== undefined && ok(value)) return value;
    assert.ok(Date.now() < end, `timed out: ${label}`);
    await new Promise(resolve => setTimeout(resolve, 50));
  }
};

async function lifecycle() {
  assert.equal(hostPackageVersion(options.hostModule), options.hostVersion);
  const version = spawnSync(options.opencode, ['--version'], { env, encoding: 'utf8', timeout: 15_000 });
  assert.equal(version.stdout.trim(), `opencode v${options.opencodeVersion}`);

  const project = `${root}/project`, observer = `${root}/config/opencode/plugins/managed-fixture`;
  for (const dir of [`${project}/docs/plans`, observer, `${root}/data/opencode`]) fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const built = spawnSync('bun', ['build', 'tests/fixtures/managed-companion-observer.ts', '--target=node', '--format=esm', `--outfile=${observer}/index.js`], { encoding: 'utf8', timeout: 30_000 });
  assert.equal(built.status, 0, 'scripted provider build');
  fs.writeFileSync(`${observer}/package.json`, JSON.stringify({ name: 'synthetic-managed-observer', type: 'module', exports: { '.': './index.js' } }));
  fs.writeFileSync(`${root}/sdk.mjs`, 'export function createManagedFixture(){return {}}\n');
  fs.writeFileSync(`${root}/events.jsonl`, '');
  fs.writeFileSync(`${project}/docs/plans/synthetic.md`, '# Synthetic plan\nTwo synthetic tasks.\n');
  for (const dir of [`${root}/home/.config/openchamber`, `${root}/config/openchamber`]) {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    fs.writeFileSync(`${dir}/settings.json`, JSON.stringify({ projects: [{ id: 'fixture-project', path: project, label: 'Synthetic project', addedAt: 1, lastOpenedAt: 1 }], activeProjectId: 'fixture-project' }));
  }

  // The host chooses every Git command; the wrapper only maps the public-looking URL to the local repository.
  const url = 'https://progress-fixture.example/fixture/progress.git', bare = `${root}/remote.git`;
  const git = (args: string[], cwd = bare) => {
    const result = spawnSync('/usr/bin/git', ['-c', 'credential.helper=', '-c', 'core.hooksPath=/dev/null', ...args], { cwd, env: { ...env, GIT_CONFIG_NOSYSTEM: '1' }, encoding: 'utf8', timeout: 60_000 });
    assert.equal(result.status, 0, `git ${args[0]}`);
  };
  const publish = (branch: string) => git(['fetch', '--no-tags', options.repository, `+refs/heads/${branch}:refs/heads/main`]);
  if (options.source === 'git') {
    git(['init', '--quiet', '--bare', '--initial-branch=main', bare], root);
    env.OPENCHAMBER_GIT_BINARY = writeGuestGitRemote(root, url, bare).binary;
  }

  // The host reads its whole configuration from the environment of the process that loads it.
  for (const name of Object.keys(process.env)) delete process.env[name];
  Object.assign(process.env, env, { OPENCODE_BINARY: options.opencode, OPENCHAMBER_RELAY_HOST: 'off', MANAGED_FIXTURE_ROOT: root });
  const { startWebUiServer } = await import(pathToFileURL(path.resolve(path.dirname(options.hostModule), '../../index.js')).href);
  server = await startWebUiServer({ port: 0, host: '127.0.0.1', apiOnly: false, attachSignals: false });
  await wait(async () => server.isReady(), Boolean, 'host ready', 100_000);
  const port: number = server.getOpenCodePort();
  // From 2.9.0 the host no longer names its OpenCode process, so look for it: the process namespace holds no other.
  const natives = fs.readdirSync('/proc').filter(entry => /^\d+$/.test(entry)).map(Number).filter(pid => {
    try { return fs.realpathSync(`/proc/${pid}/exe`) === fs.realpathSync(options.opencode) && fs.readFileSync(`/proc/${pid}/cmdline`, 'utf8').split('\0').includes('serve'); } catch { return false; }
  });
  assert.equal(natives.length, 1, 'the host runs exactly the supplied OpenCode');
  nativePid = natives[0]!;
  const vars = Object.fromEntries(fs.readFileSync(`/proc/${nativePid}/environ`, 'utf8').split('\0').filter(Boolean).map(entry => [entry.slice(0, entry.indexOf('=')), entry.slice(entry.indexOf('=') + 1)]));
  assert.equal(vars.HOME, env.HOME);

  const location = { directory: project };
  const client = OpenCode.make({ baseUrl: `http://127.0.0.1:${port}`, headers: { authorization: `Basic ${Buffer.from(`opencode:${vars.OPENCODE_PASSWORD || vars.OPENCODE_SERVER_PASSWORD}`).toString('base64')}` } });
  const pluginState = async (name: string) => (await client.plugin.list({ location } as any, { signal: AbortSignal.timeout(3000) })).data.find(entry => entry.id === name)?.state.status ?? 'absent';
  const call = async (method: string, route: string, body?: unknown) => {
    const zip = Buffer.isBuffer(body);
    const response = await fetch(`http://127.0.0.1:${server.getPort()}${route}`, { method, signal: AbortSignal.timeout(60_000),
      headers: { 'content-type': zip ? 'application/octet-stream' : 'application/json' }, ...(body === undefined ? {} : { body: zip ? new Uint8Array(body) : JSON.stringify(body) }) });
    const text = await response.text();
    return { status: response.status, body: text ? JSON.parse(text) : null };
  };
  const api = async (method: string, route: string, body?: unknown) => {
    const reply = await call(method, route, body);
    assert.ok(reply.status >= 200 && reply.status < 300, `${method} ${route}: ${reply.status} ${reply.body?.error ?? ''}`);
    return reply.body;
  };
  const service = async (route: string, body?: unknown) => {
    const reply = await api('POST', `/api/guests/${id}/service/request`, { method: body === undefined ? 'GET' : 'POST', path: route, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: reply.status, body: JSON.parse(reply.body) };
  };
  const row = async () => (await api('GET', '/api/guests')).guests.find((guest: any) => guest.id === id);
  await wait(() => pluginState('managed-fixture-observer'), state => state === 'active', 'scripted provider active');
  assert.equal((await client.credential.list()).length, 0, 'no credentials');
  const session = await client.session.create({ location, agent: 'build', title: 'Synthetic session', model: { providerID: 'managed-fixture', id: 'script' }, permissions: [{ action: '*', resource: '*', effect: 'allow' }] });

  /** Every source installs, and replaces an installation, the way the host's own Extensions page does. */
  const install = async (folder: string, branch: string, replace: boolean) => {
    if (options.source === 'git') {
      publish(branch);
      if (!replace) return api('POST', '/api/guests', { url });
      const { updates } = await api('POST', '/api/guests/updates/check', { force: true });
      assert.ok(JSON.stringify(updates).includes(versionOf(folder)), 'the host offers the new version');
      return api('POST', `/api/guests/${id}/update`);
    }
    if (options.source === 'zip') return api('POST', `/api/guests/upload${replace ? '?replace=true' : ''}`, fs.readFileSync(`${folder}.zip`));
    return api('POST', '/api/guests', { path: folder, ...(replace ? { replace: true } : {}) });
  };
  const approve = async () => {
    const { requested, granted } = (await row()).capabilities;
    if (requested.every((name: string) => granted.includes(name))) return;
    await api('PUT', `/api/guests/${id}/capabilities`, { granted: requested });
  };
  const running = async (version: string) => {
    await approve();
    assert.equal((await row()).version, version);
    enter(`service ${version}`);
    await wait(() => service('/health'), reply => reply.status === 200, 'service answers');
    enter(`companion ${version}`);
    await wait(() => pluginState(plugin), state => state === 'active', 'companion active');
  };
  const report = async (input: Record<string, unknown>, revision: number) => {
    enter(`report ${revision}`);
    fs.writeFileSync(`${root}/step.json`, JSON.stringify({ name: 'agent_progress_report', input: { plan: 'P-host', ...input } }));
    await client.session.prompt({ sessionID: session.id, text: 'Run the synthetic local fixture.' }, { signal: AbortSignal.timeout(15_000) });
    await client.session.wait({ sessionID: session.id }, { signal: AbortSignal.timeout(20_000) });
    const { body } = await wait(() => service('/v1/plans'), reply => reply.status === 200, 'plans readable');
    assert.equal(body.data.find((plan: any) => plan.id === 'P-host')?.revision, revision, 'the service shows the reported revision');
  };

  const first = options.previous ? { folder: options.previous, branch: options.previousBranch! } : { folder: options.candidate, branch: options.candidateBranch };
  enter('install');
  await install(first.folder, first.branch, false);
  enter('before approval');
  assert.deepEqual((await row()).capabilities.granted, []);
  assert.notEqual((await call('POST', `/api/guests/${id}/service/request`, { method: 'GET', path: '/health' })).status, 200, 'no service before approval');
  assert.equal(await pluginState(plugin), 'absent', 'no companion before approval');
  enter('approve');
  await running(versionOf(first.folder));
  enter('configure');
  assert.equal(fs.existsSync(managedBindingFile(env)), false, 'nothing is configured by installing');
  const storeRoot = `${root}/store`;
  const inspected = await service('/v1/setup/managed-inspect', { storeRoot });
  assert.equal(inspected.status, 200);
  assert.equal((await service('/v1/setup/managed-configure', { storeRoot, confirmed: true, expected: inspected.body.delivery.review.expected })).status, 200);
  await report({ op: 'start', oid: 'start', rev: 0, title: 'Synthetic plan', source: 'docs/plans/synthetic.md', items: [{ id: 'a', title: 'First task', kind: 'task', status: 'working' }, { id: 'b', title: 'Second task', kind: 'task', status: 'pending' }] }, 1);

  let revision = 1;
  if (options.previous) {
    enter('update');
    await install(options.candidate, options.candidateBranch, true);
    await running(candidateVersion);
    await report({ op: 'change', oid: 'updated', rev: 1, changes: [{ id: 'a', status: 'done' }] }, ++revision);
  }

  enter('uninstall');
  const installed = (await row()).path;
  await api('DELETE', `/api/guests/${id}`);
  assert.equal(await row(), undefined, 'the host lists no extension');
  await wait(() => pluginState(plugin), state => state === 'absent', 'companion retired');
  assert.notEqual((await call('POST', `/api/guests/${id}/service/request`, { method: 'GET', path: '/health' })).status, 200, 'service gone');
  assert.equal(fs.existsSync(installed), options.source === 'folder', 'the host removes its own copy and never the user\'s folder');
  enter('history kept');
  const binding = readManagedBinding(env);
  assert.ok(binding);
  store = new Store(binding.database, { readOnly: true });
  assert.equal(store.get(binding.source.id, 'P-host')?.revision, revision);
  assert.equal(store.history(binding.source.id, 'P-host').data.length, revision);
  enter('no outside access');
  assert.equal((await client.credential.list()).length, 0);
  assert.equal(fs.readFileSync(`${root}/events.jsonl`, 'utf8').includes('"forbidden-http"'), false);
  completed.push(stage);
}

let failure: string | undefined;
try { await lifecycle(); }
catch (error) {
  failure = (error instanceof Error ? error.message : 'unknown failure').split('\n')[0]!.replaceAll(root, '<fixture>').replaceAll(/\/(?:home|tmp|root)\/\S*/g, '<path>').slice(0, 300);
} finally {
  store?.close();
  await Promise.race([server?.stop().catch(() => {}), new Promise(resolve => setTimeout(resolve, 10_000))]);
  if (nativePid) try { process.kill(nativePid, 'SIGKILL'); } catch { /* already stopped */ }
  fs.rmSync(root, { recursive: true, force: true });
}
// The host writes to standard output too, so the result goes to its own file.
fs.writeFileSync(`${process.argv[2]}.result`, JSON.stringify({ pass: !failure, source: options.source, openchamber: options.hostVersion, opencode: options.opencodeVersion,
  from: previousVersion ?? null, to: candidateVersion, ...(failure ? { failedAt: stage, failure } : { stages: completed }) }));
process.exit(failure ? 1 : 0);
