/** Runs a command with no network, no access to this account's application data, and no way to outlive the call.
 * Linux namespaces, no root: only loopback exists, `/tmp/opencode` and the home folder's data directories are
 * replaced by private empty ones, and every process the command started is killed when it ends. */
import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { spawnSync, type SpawnSyncReturns } from 'node:child_process';

/** What an installed OpenChamber or OpenCode, or a login, could keep under the real home folder. */
const hidden = ['.config', '.local', '.cache', '.openchamber', '.opencode', '.ssh', '.gnupg', '.aws', '.npmrc', '.netrc', '.git-credentials'];

/** The namespaces every offline command runs in. */
const isolated = ['--user', '--map-root-user', '--net', '--mount', '--pid', '--fork', '--kill-child=KILL', '--mount-proc'];

const setup = `
ip link set lo up
test -z "$(ip route show default)"
mount --bind "$1" /tmp/opencode
empty=$2; blank=$3; uid=$4; gid=$5; shift 5
while [ "$1" != -- ]; do
  if [ -d "$1" ]; then mount --bind "$empty" "$1"; else mount --bind "$blank" "$1"; fi
  shift
done
shift
exec unshare --user --map-user="$uid" --map-group="$gid" -- "$@"
`;

export type Offline = { root: string; env: NodeJS.ProcessEnv };

/** A fresh environment below `root`. Nothing is inherited: Node and the given tools are copied in, because a
 * version manager may keep them in one of the folders that are hidden. */
export function offlineEnvironment(root: string, tools: Record<string, string>): Offline {
  const bin = path.join(root, 'bin');
  mkdirSync(bin, { recursive: true, mode: 0o700 });
  for (const [name, file] of Object.entries({ node: process.execPath, ...tools })) copyFileSync(file, path.join(bin, name));
  const env: NodeJS.ProcessEnv = { PATH: `${bin}:/usr/bin:/bin:/usr/sbin:/sbin`, LANG: 'C.UTF-8' };
  for (const [name, dir] of Object.entries({ HOME: 'home', XDG_CONFIG_HOME: 'config', XDG_DATA_HOME: 'data', XDG_STATE_HOME: 'state',
    XDG_CACHE_HOME: 'cache', XDG_RUNTIME_DIR: 'runtime', TMPDIR: 'tmp' })) {
    env[name] = path.join(root, dir);
    mkdirSync(env[name]!, { recursive: true, mode: 0o700 });
  }
  for (const dir of ['opencode', 'empty']) mkdirSync(path.join(root, dir), { recursive: true, mode: 0o700 });
  return { root, env };
}

/** Whether this machine permits everything `runOffline` needs. A container may allow the namespaces and still refuse
 * a new /proc, a bind mount or a nested user namespace. The probe binds a file: a folder with anything mounted below it,
 * such as /tmp while an AppImage runs, is refused for that reason alone. */
export const offlineSupported = (): boolean => process.platform === 'linux' && spawnSync('unshare', [...isolated, 'sh', '-ec',
  'ip link set lo up; mount --bind /dev/null /dev/null; exec unshare --user --map-user="$1" --map-group="$2" -- true', 'probe',
  String(process.getuid!()), String(process.getgid!())], { stdio: 'ignore', timeout: 10_000 }).status === 0;

export function runOffline(offline: Offline, command: string[], options: { cwd: string; env?: NodeJS.ProcessEnv; timeout: number; capture?: boolean }): SpawnSyncReturns<string> {
  assert.equal(process.platform, 'linux', 'Linux namespaces required');
  mkdirSync('/tmp/opencode', { recursive: true });
  const masked = hidden.map(name => path.join(homedir(), name)).filter(existsSync);
  return spawnSync('unshare', [...isolated, 'sh', '-ec', setup, 'offline', path.join(offline.root, 'opencode'), path.join(offline.root, 'empty'), '/dev/null',
    String(process.getuid!()), String(process.getgid!()), ...masked, '--', ...command], {
    cwd: options.cwd, env: { ...offline.env, ...options.env }, encoding: 'utf8', timeout: options.timeout, killSignal: 'SIGKILL',
    maxBuffer: 16 * 1024 * 1024, stdio: options.capture ? ['ignore', 'pipe', 'pipe'] : ['ignore', 'inherit', 'inherit'],
  });
}
