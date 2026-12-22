import { after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { RuntimeEnvironment } from '../../shared/openspec.ts';
import { seedRelationships } from '../fixtures/beads/seed.ts';

// What the opt-in tests with the official `bd` programs share.
//
//   AP_BEADS_REAL_ROOT  a folder that holds one program per release: `<root>/<release>/bd`, `bd.exe` on Windows. Not set:
//                       these tests are skipped. When set, a tested release that is not there is a failure. `1.3.4`, if
//                       present, makes the store of another schema.
//
// `node --experimental-strip-types scripts/beads-real.ts` gets the pinned programs and runs the tests as CI does.
// `bd` runs with a disposable home and metrics off, on stores made here. Run the files without a network all the same.

const windows = process.platform === 'win32';
const root = process.env.AP_BEADS_REAL_ROOT;
export const skip = root === undefined ? 'AP_BEADS_REAL_ROOT is not set (no real bd to run)' : false;
export const program = (release: string): string => path.join(root!, release, windows ? 'bd.exe' : 'bd');
const scratch = skip ? '' : mkdtempSync(path.join(realpathSync.native(tmpdir()), 'beads-real-'));
after(() => { if (scratch) rmSync(scratch, { recursive: true, force: true, maxRetries: 5 }); });
let counter = 0;
export const unique = (prefix: string): string => { const folder = path.join(scratch, `${prefix}-${++counter}`); mkdirSync(folder, { mode: 0o700 }); return folder; };

/** The service's runtime folder below `state`, by this system's rule. */
export const runtimeIn = (state: string): RuntimeEnvironment => windows ? { platform: 'windows', localAppData: state, protectedFolders: [] } : { platform: 'posix', xdgStateHome: state, protectedFolders: [] };

/** Every variable that names a folder of the user, pointed into `home`, and what a program needs of the system. */
export function userIn(home: string): Record<string, string> {
  const inside = { HOME: home, USERPROFILE: home, APPDATA: path.join(home, 'AppData', 'Roaming'), LOCALAPPDATA: path.join(home, 'AppData', 'Local'), TMPDIR: home, TEMP: home, TMP: home };
  const system = ['PATH', 'PATHEXT', 'ComSpec', 'SystemRoot', 'SystemDrive', 'windir'].flatMap(name => process.env[name] === undefined ? [] : [[name, process.env[name]!]]);
  return { ...Object.fromEntries(system), ...inside };
}

/** What a program said, for the log of a test: every path is cut to its last name. */
export const withoutPaths = (text: string): string =>
  text.replace(/(?:\b[A-Za-z]:|(?<![\w.<>:/-])(?=\/))(?:[\\/]+[^\\/\s"':]+)*[\\/]+([^\\/\s"':]+)/g, '<path>/$1');

/** The folders below `directory`, relative and sorted: what `bd` made in a home. */
export const foldersIn = (directory: string): string[] =>
  readdirSync(directory, { recursive: true, withFileTypes: true }).filter(entry => entry.isDirectory()).map(entry => path.relative(directory, path.join(entry.parentPath, entry.name)).replaceAll('\\', '/')).sort();

const quiet = { BD_DISABLE_METRICS: '1', BD_DISABLE_EVENT_FLUSH: '1', DOLT_DISABLE_EVENT_FLUSH: '1', DO_NOT_TRACK: '1', GIT_CONFIG_NOSYSTEM: '1' };
/** Runs `bd` commands that make or change the store of a throwaway project, with a home of their own. */
export function inProject(project: string, release: string): (args: readonly string[]) => void {
  const home = unique('home');
  writeFileSync(path.join(home, '.gitconfig'), '[user]\n name = Synthetic\n email = synthetic@example.invalid\n');
  const env = { ...userIn(home), ...quiet };
  return args => {
    const run = spawnSync(program(release), args, { cwd: project, env, encoding: 'utf8', timeout: 60_000, windowsHide: true });
    assert.equal(run.status, 0, `bd ${args[0]}: ${withoutPaths(run.error?.message ?? run.stderr)}`);
  };
}
/** A new project folder with an empty store made by `release`. */
export function initialized(release: string, prefix: string): string {
  const project = unique('project');
  inProject(project, release)(['init', '--prefix', prefix, '--skip-agents', '--skip-hooks', '--non-interactive', '--quiet']);
  return project;
}
/** A new project folder with the store behind the recorded replies. */
export async function seeded(release: string): Promise<string> {
  const project = unique('project');
  await seedRelationships(inProject(project, release));
  return project;
}
