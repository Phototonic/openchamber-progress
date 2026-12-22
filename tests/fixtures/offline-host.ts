/** One released OpenChamber web host with one released OpenCode in a synthetic home, for the fixtures that
 * `scripts/verify-host.ts` starts inside `scripts/offline.ts`. No model: the scripted provider of
 * `managed-companion-observer.ts` answers. It refuses to run anywhere else. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { networkInterfaces } from 'node:os';
import { pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { OpenCode } from '@opencode/client';
import { hostPackageVersion } from '../../scripts/host-package-version.ts';
import { isolatedEnvironment } from './managed.ts';
import { nativeOpenCode } from './native-opencode.ts';
import { writeGuestGitRemote } from './guest-git-remote.ts';

export type OfflineHostOptions = {
  hostModule: string; opencode: string; hostVersion: string; opencodeVersion: string;
  /** The repository whose branches the host sees as one Git remote; leave it out for other install sources. */
  repository?: string;
};
export type FixtureProject = { id: string; path: string; label: string };

export const EXTENSION = 'agent-progress-probe', COMPANION = 'agent-progress';
export const GIT_SOURCE = 'https://progress-fixture.example/fixture/progress.git';

export async function wait<T>(read: () => Promise<T>, ok: (value: T) => boolean, label: string, ms = 20_000): Promise<T> {
  for (const end = Date.now() + ms; ;) {
    let value: T | undefined;
    try { value = await read(); } catch { /* not ready yet */ }
    if (value !== undefined && ok(value)) return value;
    assert.ok(Date.now() < end, `timed out: ${label}`);
    await new Promise(resolve => setTimeout(resolve, 50));
  }
}

/** The first line of a failure without any path outside the fixture. */
export const failureText = (error: unknown, root: string): string =>
  (error instanceof Error ? error.message : 'unknown failure').split('\n')[0]!.replaceAll(root, '<fixture>').replaceAll(/\/(?:home|tmp|root)\/\S*/g, '<path>').slice(0, 300);

/** The folder everything of one run lives in. A browser needs a short path for its socket, so a fixture with one passes
 * `/tmp/opencode`, which is private to the offline command. */
export function offlineRoot(name: string, parent = process.env.TMPDIR!): { root: string; env: NodeJS.ProcessEnv } {
  assert.deepEqual(Object.keys(networkInterfaces()), ['lo'], 'loopback-only network required');
  assert.ok(process.env.TMPDIR && process.env.HOME?.startsWith(path.dirname(process.env.TMPDIR)), 'synthetic home required');
  assert.equal(fs.existsSync('/etc/opencode'), false, 'system configuration disallows this fixture');
  const root = fs.mkdtempSync(path.join(parent, `${name}-`));
  return { root, env: isolatedEnvironment(root) };
}

/** Starts the host. Its processes get exactly `env`, and it opens on the first of `projects`. */
export async function startOfflineHost(options: OfflineHostOptions, root: string, env: NodeJS.ProcessEnv, projects: readonly FixtureProject[]) {
  assert.equal(hostPackageVersion(options.hostModule), options.hostVersion);
  const version = spawnSync(options.opencode, ['--version'], { env, encoding: 'utf8', timeout: 15_000 });
  assert.equal(version.stdout.trim(), `opencode v${options.opencodeVersion}`);

  const project = projects[0]!.path, observer = `${root}/config/opencode/plugins/managed-fixture`;
  for (const dir of [`${project}/docs/plans`, observer, `${root}/data/opencode`]) fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const built = spawnSync('bun', ['build', 'tests/fixtures/managed-companion-observer.ts', '--target=node', '--format=esm', `--outfile=${observer}/index.js`], { encoding: 'utf8', timeout: 30_000 });
  assert.equal(built.status, 0, 'scripted provider build');
  fs.writeFileSync(`${observer}/package.json`, JSON.stringify({ name: 'synthetic-managed-observer', type: 'module', exports: { '.': './index.js' } }));
  fs.writeFileSync(`${root}/sdk.mjs`, 'export function createManagedFixture(){return {}}\n');
  fs.writeFileSync(`${root}/events.jsonl`, '');
  fs.writeFileSync(`${project}/docs/plans/synthetic.md`, '# Synthetic plan\nTwo synthetic tasks.\n');
  const settings = { projects: projects.map((entry, index) => ({ ...entry, addedAt: index + 1, lastOpenedAt: index ? 1 : 2 })), activeProjectId: projects[0]!.id };
  for (const dir of [`${root}/home/.config/openchamber`, `${root}/config/openchamber`]) {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    fs.writeFileSync(`${dir}/settings.json`, JSON.stringify(settings));
  }

  // The host chooses every Git command; the wrapper only maps the public-looking URL to the local repository.
  const bare = `${root}/remote.git`;
  const git = (args: string[], cwd = bare) => {
    const result = spawnSync('/usr/bin/git', ['-c', 'credential.helper=', '-c', 'core.hooksPath=/dev/null', ...args], { cwd, env: { ...env, GIT_CONFIG_NOSYSTEM: '1' }, encoding: 'utf8', timeout: 60_000 });
    assert.equal(result.status, 0, `git ${args[0]}`);
  };
  if (options.repository) {
    git(['init', '--quiet', '--bare', '--initial-branch=main', bare], root);
    env.OPENCHAMBER_GIT_BINARY = writeGuestGitRemote(root, GIT_SOURCE, bare, projects.map(entry => entry.path)).binary;
  }

  // The host reads its whole configuration from the environment of the process that loads it.
  for (const name of Object.keys(process.env)) delete process.env[name];
  Object.assign(process.env, env, { OPENCODE_BINARY: options.opencode, OPENCHAMBER_RELAY_HOST: 'off', MANAGED_FIXTURE_ROOT: root });
  const { startWebUiServer } = await import(pathToFileURL(path.resolve(path.dirname(options.hostModule), '../../index.js')).href);
  const server = await startWebUiServer({ port: 0, host: '127.0.0.1', apiOnly: false, attachSignals: false });
  let nativePid: number | undefined;
  const stop = async () => {
    await Promise.race([server.stop().catch(() => {}), new Promise(resolve => setTimeout(resolve, 10_000))]);
    if (nativePid) try { process.kill(nativePid, 'SIGKILL'); } catch { /* already stopped */ }
  };
  try {
    await wait(async () => server.isReady(), Boolean, 'host ready', 100_000);
    const { pid, port, env: vars } = nativeOpenCode(server, options.opencode, env.HOME!);
    nativePid = pid;

    const location = { directory: project }, url = `http://127.0.0.1:${server.getPort()}`;
    const client = OpenCode.make({ baseUrl: `http://127.0.0.1:${port}`, headers: { authorization: `Basic ${Buffer.from(`opencode:${vars.OPENCODE_PASSWORD || vars.OPENCODE_SERVER_PASSWORD}`).toString('base64')}` } });
    const pluginState = async (name: string) => (await client.plugin.list({ location } as any, { signal: AbortSignal.timeout(3000) })).data.find(entry => entry.id === name)?.state.status ?? 'absent';
    const call = async (method: string, route: string, body?: unknown) => {
      const zip = Buffer.isBuffer(body);
      const response = await fetch(`${url}${route}`, { method, signal: AbortSignal.timeout(60_000),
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
      const reply = await api('POST', `/api/guests/${EXTENSION}/service/request`, { method: body === undefined ? 'GET' : 'POST', path: route, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
      return { status: reply.status, body: JSON.parse(reply.body) };
    };
    const session = (title: string) => client.session.create({ location, agent: 'build', title, model: { providerID: 'managed-fixture', id: 'script' }, permissions: [{ action: '*', resource: '*', effect: 'allow' }] });
    /** The agent's one scripted tool call of this turn. */
    const report = async (sessionID: string, input: Record<string, unknown>) => {
      fs.writeFileSync(`${root}/step.json`, JSON.stringify({ name: 'agent_progress_report', input }));
      await client.session.prompt({ sessionID, text: 'Run the synthetic local fixture.' }, { signal: AbortSignal.timeout(15_000) });
      await client.session.wait({ sessionID }, { signal: AbortSignal.timeout(20_000) });
    };
    await wait(() => pluginState('managed-fixture-observer'), state => state === 'active', 'scripted provider active');
    assert.equal((await client.credential.list()).length, 0, 'no credentials');
    return { url, client, call, api, service, pluginState, session, report, stop,
      row: async () => (await api('GET', '/api/guests')).guests.find((guest: any) => guest.id === EXTENSION),
      /** What the host's Git source offers from now on. */
      publish: (branch: string) => git(['fetch', '--no-tags', options.repository!, `+refs/heads/${branch}:refs/heads/main`]) };
  } catch (error) { await stop(); throw error; }
}
