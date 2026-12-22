import { after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// What the opt-in tests with the official `bd` programs share; beads-cli-real.test.ts says how they are run.

const root = process.env.AP_BEADS_REAL_ROOT;
export const skip = root === undefined ? 'AP_BEADS_REAL_ROOT is not set (no real bd to run)' : process.platform !== 'linux' ? 'seed.sh needs bash and GNU date' : false;
export const program = (release: string): string => path.join(root!, release, 'bd');
const scratch = skip ? '' : mkdtempSync(path.join(realpathSync(tmpdir()), 'beads-real-'));
after(() => { if (scratch) rmSync(scratch, { recursive: true, force: true }); });
let counter = 0;
export const unique = (prefix: string): string => { const folder = path.join(scratch, `${prefix}-${++counter}`); mkdirSync(folder, { mode: 0o700 }); return folder; };
const quiet = { BD_DISABLE_METRICS: '1', BD_DISABLE_EVENT_FLUSH: '1', DOLT_DISABLE_EVENT_FLUSH: '1', DO_NOT_TRACK: '1', GIT_CONFIG_NOSYSTEM: '1' };

export const SEED = fileURLToPath(new URL('../fixtures/beads/seed.sh', import.meta.url));
/** Runs a command that makes or changes the store of a throwaway project, with a home of its own and `$BD` for the program. The seed makes many `bd` calls, which is slow on a busy machine. */
export function inProject(project: string, release: string, command: string, args: readonly string[]): void {
  const home = unique('home');
  writeFileSync(path.join(home, '.gitconfig'), '[user]\n name = Synthetic\n email = synthetic@example.invalid\n');
  const run = spawnSync(command, args, { cwd: project, env: { ...quiet, HOME: home, TMPDIR: home, PATH: '/usr/bin:/bin', BD: program(release) }, encoding: 'utf8', timeout: 300_000 });
  assert.equal(run.status, 0, run.stderr);
}
/** A new project folder with a store made by `release`. */
export function seeded(release: string, command: string, args: readonly string[]): string {
  const project = unique('project');
  inProject(project, release, command, args);
  return project;
}
