/** One released OpenChamber web host with one released OpenCode, driven over the host's own HTTP API: install,
 * approve, configure, report, update and uninstall through one install source. No browser and no model: the scripted
 * provider of `managed-companion-observer.ts` answers. Started by `scripts/verify-host.ts` inside `scripts/offline.ts`;
 * it refuses to run anywhere else.
 *
 *   host-lifecycle.ts <options.json> <result.json>
 *
 * A failure names the stage it stopped at and never repeats paths outside the fixture. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { COMPANION as plugin, EXTENSION as id, failureText, GIT_SOURCE as url, offlineRoot, startOfflineHost, wait, type OfflineHostOptions } from './offline-host.ts';
import { managedBindingFile, readManagedBinding } from '../../shared/managed-binding.ts';
import { Store } from '../../shared/store.ts';

export type LifecycleOptions = Omit<OfflineHostOptions, 'repository'> & {
  source: 'folder' | 'zip' | 'git';
  /** Extension folders as packaged; `<folder>.zip` sits beside each. No `previous` means a first install. */
  candidate: string; previous?: string;
  /** The same two packages as branches, for the Git source. */
  repository: string; candidateBranch: string; previousBranch?: string;
};

const options: LifecycleOptions = JSON.parse(fs.readFileSync(process.argv[2]!, 'utf8'));
const { root, env } = offlineRoot('lifecycle');
const versionOf = (folder: string): string => JSON.parse(fs.readFileSync(path.join(folder, 'package.json'), 'utf8')).version;
const candidateVersion = versionOf(options.candidate), previousVersion = options.previous && versionOf(options.previous);
const completed: string[] = [];
let stage = 'start', host: Awaited<ReturnType<typeof startOfflineHost>> | undefined, store: Store | undefined;
const enter = (name: string) => { completed.push(stage); stage = name; };

async function lifecycle() {
  host = await startOfflineHost({ ...options, repository: options.source === 'git' ? options.repository : undefined }, root, env, [{ id: 'fixture-project', path: `${root}/project`, label: 'Synthetic project' }]);
  const { client, call, api, service, pluginState, publish, row } = host;
  const session = await host.session('Synthetic session');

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
    await host!.report(session.id, { plan: 'P-host', ...input });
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
  failure = failureText(error, root);
} finally {
  store?.close();
  await host?.stop();
  fs.rmSync(root, { recursive: true, force: true });
}
// The host writes to standard output too, so the result goes to its own file.
fs.writeFileSync(process.argv[3]!, JSON.stringify({ pass: !failure, source: options.source, openchamber: options.hostVersion, opencode: options.opencodeVersion,
  from: previousVersion ?? null, to: candidateVersion, ...(failure ? { failedAt: stage, failure } : { stages: completed }) }));
process.exit(failure ? 1 : 0);
