/** Runs a command with no network, none of this machine's files beyond the system's programs and the folders it is given,
 * and no way to outlive the call. Linux namespaces, no root: only loopback exists, the command gets a file system of its
 * own that holds `/usr` and `/etc` read-only and those folders, and every process it started is killed when it ends. */
import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync, type SpawnSyncReturns } from 'node:child_process';

/** The namespaces every offline command runs in. */
const isolated = ['--user', '--map-root-user', '--net', '--mount', '--pid', '--fork', '--kill-child=KILL', '--mount-proc'];

/* The new root starts empty, so whatever is not named here does not exist for the command: no home folder, no repository, no
 * sockets of this session. `pivot_root` rather than `chroot`, because a process in a `chroot` may not make the namespaces that
 * the fixtures use themselves. The folders are bound last, by their own path and in the order given; `nosuid,nodev` keeps what /tmp may already have. */
const setup = `
ip link set lo up
test -z "$(ip route show default)"
jail=$1; shared=$2; cwd=$3; uid=$4; gid=$5; shift 5
mount -t tmpfs -o mode=755 tmpfs "$jail"
for name in bin sbin lib lib32 lib64 libx32 usr etc; do
  if [ -L "/$name" ]; then ln -s "$(readlink "/$name")" "$jail/$name"
  elif [ -d "/$name" ]; then mkdir "$jail/$name"; mount --rbind "/$name" "$jail/$name"; mount -o remount,bind,ro "$jail/$name"; fi
done
mkdir "$jail/proc" "$jail/dev" "$jail/dev/pts" "$jail/old"
mkdir -m 1777 "$jail/tmp" "$jail/dev/shm"
mount --rbind /proc "$jail/proc"
for name in null zero full random urandom; do : > "$jail/dev/$name"; mount --bind "/dev/$name" "$jail/dev/$name"; done
mount -t devpts -o newinstance,ptmxmode=0666 devpts "$jail/dev/pts"
ln -s pts/ptmx "$jail/dev/ptmx"
ln -s /proc/self/fd "$jail/dev/fd"
for name in 0:stdin 1:stdout 2:stderr; do ln -s "/proc/self/fd/\${name%%:*}" "$jail/dev/\${name#*:}"; done
mkdir "$jail/tmp/opencode"
mount --bind "$shared" "$jail/tmp/opencode"
while [ "$1" != -- ]; do
  mkdir -p "$jail$2"
  mount --bind "$2" "$jail$2"
  if [ "$1" = read ]; then mount -o remount,bind,ro,nosuid,nodev "$jail$2"; fi
  shift 2
done
shift
cd "$jail"
pivot_root . old
umount -l /old
rmdir /old
mount -o remount,bind,ro tmpfs /
cd "$cwd"
exec unshare --user --map-user="$uid" --map-group="$gid" -- "$@"
`;

/** `files` is the one folder a command may change, `given` the ones it may only read. Folders in `files` are named by
 * nobody outside: a command could have put a link in their place. */
export type Offline = { root: string; env: NodeJS.ProcessEnv; files: string; given: string[] };

/** A fresh environment. Nothing is inherited: Node and the given tools are copied to `root`, because a version manager
 * keeps them in the home folder. The synthetic home lies in `files`; `root` itself is read-only for the commands. What ran
 * offline may have changed anything in `files`, links included, so nothing outside writes there or starts anything from
 * there afterwards. */
export function offlineEnvironment(root: string, tools: Record<string, string>, files = path.join(root, 'files'), given = [root]): Offline {
  const bin = path.join(root, 'bin');
  // `jail` is where the file system of a command is put together, `opencode` its private `/tmp/opencode`.
  for (const dir of [bin, path.join(root, 'jail'), path.join(root, 'opencode'), files]) mkdirSync(dir, { recursive: true, mode: 0o700 });
  for (const [name, file] of Object.entries({ node: process.execPath, ...tools })) copyFileSync(file, path.join(bin, name));
  const env: NodeJS.ProcessEnv = { PATH: `${bin}:/usr/bin:/bin:/usr/sbin:/sbin`, LANG: 'C.UTF-8' };
  for (const [name, dir] of Object.entries({ HOME: 'home', XDG_CONFIG_HOME: 'config', XDG_DATA_HOME: 'data', XDG_STATE_HOME: 'state',
    XDG_CACHE_HOME: 'cache', XDG_RUNTIME_DIR: 'runtime', TMPDIR: 'tmp' })) {
    env[name] = path.join(files, path.basename(root), dir);
    mkdirSync(env[name]!, { recursive: true, mode: 0o700 });
  }
  return { root, env, files, given };
}

/** Whether this machine permits everything `runOffline` needs. A container may allow the namespaces and still refuse a mount. */
export function offlineSupported(): boolean {
  if (process.platform !== 'linux') return false;
  const root = mkdtempSync(path.join(tmpdir(), 'agent-progress-offline-'));
  try { return runOffline(offlineEnvironment(root, {}), ['true'], { cwd: root, timeout: 10_000, capture: true }).status === 0; }
  finally { rmSync(root, { recursive: true, force: true }); }
}

export function runOffline(offline: Offline, command: string[], options: { cwd: string; env?: NodeJS.ProcessEnv; timeout: number; capture?: boolean }): SpawnSyncReturns<string> {
  assert.equal(process.platform, 'linux', 'Linux namespaces required');
  const folders = [...offline.given.map(folder => ['read', folder]), ['write', offline.files]].flat();
  // Always through pipes: a command that held this terminal could type into it.
  const result = spawnSync('unshare', [...isolated, 'sh', '-ec', setup, 'offline', path.join(offline.root, 'jail'), path.join(offline.root, 'opencode'), options.cwd,
    String(process.getuid!()), String(process.getgid!()), ...folders, '--', ...command], {
    cwd: offline.root, env: { ...offline.env, ...options.env }, encoding: 'utf8', timeout: options.timeout, killSignal: 'SIGKILL',
    maxBuffer: 16 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'],
  });
  if (!options.capture) { process.stdout.write(result.stdout ?? ''); process.stderr.write(result.stderr ?? ''); }
  return result;
}
