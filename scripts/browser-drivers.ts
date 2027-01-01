/** Runs the rendered browser drivers listed in tests/browser/driver-manifest.ts, one at a time by default:
 *
 *   node --experimental-strip-types scripts/browser-drivers.ts [--chromium <path>] [--artifacts <dir>]
 *     [--shard <i>/<n>] [--only <id>[,<id>...]] [--jobs <n>] [--list]
 *
 * Prints one line per driver and exits 1 if any failed. Each driver gets its own folder under the artifact
 * directory, with its screenshots, its results and `driver.log` (everything it printed). Linux is the supported
 * platform: there the runner records each driver's descendants while it runs, stops the driver if they use too much
 * memory together, and stops only those processes once it ends. */
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { DRIVERS, REAL_HOST, type BrowserDriver } from '../tests/browser/driver-manifest.ts';

const root = fileURLToPath(new URL('../', import.meta.url));

/** Splits the drivers into `count` shards of similar length: longest first, each to the shortest shard so far. */
export function shard(drivers: readonly BrowserDriver[], index: number, count: number): BrowserDriver[] {
  if (![index, count].every(Number.isInteger) || count < 1 || index < 1 || index > count) throw new Error('--shard takes <i>/<n> with 1 <= i <= n');
  const totals = Array<number>(count).fill(0);
  const mine = new Set<BrowserDriver>();
  for (const driver of [...drivers].sort((a, b) => b.seconds - a.seconds || (a.id < b.id ? -1 : 1))) {
    const target = totals.indexOf(Math.min(...totals));
    totals[target] += driver.seconds;
    if (target === index - 1) mine.add(driver);
  }
  return drivers.filter(driver => mine.has(driver));
}

/** The drivers named by `--only`; an unknown name, or one that needs a real host, is an error. */
export function select(drivers: readonly BrowserDriver[], only: string | undefined): readonly BrowserDriver[] {
  if (only === undefined) return drivers;
  const names = only.split(',').filter(Boolean);
  if (!names.length) throw new Error('--only takes one or more driver ids');
  for (const name of names) {
    if (REAL_HOST[name]) throw new Error(`${name} needs a real host: ${REAL_HOST[name]}`);
    if (!drivers.some(driver => driver.id === name)) throw new Error(`Unknown driver "${name}"; --list shows them all`);
  }
  return drivers.filter(driver => names.includes(driver.id));
}

/** Chromium on Linux draws the drivers' pages in the fonts this file prefers; elsewhere nothing reads it. */
const FONTS = join(root, 'tests/browser/fonts.conf');

export function command(driver: BrowserDriver, chromium: string, artifacts: string) {
  const fill = (value: string) => value.replaceAll('{artifacts}', artifacts);
  return {
    args: ['--experimental-strip-types', `tests/browser/${driver.file}`, '--chromium', chromium, '--artifacts', artifacts, ...(driver.args ?? []).map(fill)],
    env: { CHROMIUM_PATH: chromium, CHROMIUM: chromium, FONTCONFIG_FILE: FONTS, ...Object.fromEntries(Object.entries(driver.env ?? {}).map(([key, value]) => [key, fill(value)])) },
  };
}

type Process = { pid: number; parent: number; started: string; bytes: number };

/** Resident memory a driver and everything it started may use together before the runner stops it. A driver that
 * runs away fails on its own instead of taking the machine with it. Normal drivers stay well below this. */
const MEMORY_LIMIT = 6 * 1024 ** 3;

/** Live processes from /proc. The start time tells a recorded process apart from a later one with its pid. */
function processes(): Process[] {
  if (process.platform !== 'linux') return [];
  const found: Process[] = [];
  for (const name of readdirSync('/proc')) {
    if (!/^\d+$/.test(name)) continue;
    let stat: string;
    try { stat = readFileSync(`/proc/${name}/stat`, 'utf8'); } catch { continue; }
    // The command name is in parentheses and may contain anything; the numbered fields start after it.
    const fields = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
    if (fields[0] !== 'Z' && fields[0] !== 'X') found.push({ pid: Number(name), parent: Number(fields[1]), started: fields[19], bytes: Number(fields[21]) * 4096 });
  }
  return found;
}

/** Set to a new value for each driver and inherited by what it starts, so a process whose parent has already gone is
 * still known to be the driver's. */
const OWNER = 'AGENT_PROGRESS_BROWSER_DRIVER';

/** Every process a driver started, including ones it left behind in a session of their own. */
class Descendants {
  private readonly known = new Map<number, string>();
  /** Most resident memory the recorded processes used together at any update; shared pages count once per process. */
  peak = 0;
  private readonly owner: string;
  constructor(pid: number, owner: string) {
    this.owner = owner;
    const self = processes().find(p => p.pid === pid);
    if (self) this.known.set(pid, self.started);
  }
  private owns(pid: number): boolean {
    try { return readFileSync(`/proc/${pid}/environ`, 'utf8').split('\0').includes(`${OWNER}=${this.owner}`); } catch { return false; }
  }
  /** Records new descendants and returns those still running. `thorough` also finds the ones whose parent exited
   * between two updates, which takes a look at every process. */
  update(thorough = false): number[] {
    const live = processes();
    const same = (p: Process) => this.known.get(p.pid) === p.started;
    if (thorough) for (const p of live) if (!same(p) && this.owns(p.pid)) this.known.set(p.pid, p.started);
    for (let added = true; added;) {
      added = false;
      const parents = new Set(live.filter(same).map(p => p.pid));
      for (const p of live) if (!same(p) && parents.has(p.parent)) { this.known.set(p.pid, p.started); added = true; }
    }
    const mine = live.filter(same);
    this.peak = Math.max(this.peak, mine.reduce((sum, p) => sum + p.bytes, 0));
    return mine.map(p => p.pid);
  }
  /** Waits for the recorded processes to leave, then stops the rest. Returns how many had to be stopped. */
  async finish(patience: number): Promise<number> {
    const gone = async (ms: number) => {
      for (const end = Date.now() + ms; ;) {
        if (!this.update(true).length) return true;
        if (Date.now() >= end) return false;
        await sleep(100);
      }
    };
    if (await gone(patience)) return 0;
    const left = this.update().length;
    this.signal('SIGTERM');
    if (!await gone(3_000)) { this.signal('SIGKILL'); await gone(2_000); }
    return left;
  }
  signal(signal: NodeJS.Signals) {
    for (const pid of this.update(true)) try { process.kill(pid, signal); } catch { /* already gone */ }
  }
}

const sleep = (ms: number) => new Promise(done => setTimeout(done, ms));
const running = new Set<Descendants>();
export type Outcome = { id: string; passed: boolean; seconds: number; megabytes: number; detail: string; log: string };

export async function run(driver: BrowserDriver, chromium: string, artifactRoot: string, memory = MEMORY_LIMIT): Promise<Outcome> {
  const artifacts = join(artifactRoot, driver.id), log = join(artifacts, 'driver.log');
  mkdirSync(artifacts, { recursive: true });
  const { args, env } = command(driver, chromium, artifacts);
  const output = openSync(log, 'w');
  const started = performance.now(), owner = randomUUID();
  const child = spawn(process.execPath, args, { cwd: root, env: { ...process.env, ...env, [OWNER]: owner }, stdio: ['ignore', output, output] });
  const exited = new Promise<string>(done => {
    child.once('error', error => done(`did not start: ${error.message}`));
    child.once('exit', (code, signal) => done(code === 0 ? '' : signal ? `stopped by ${signal}` : `exit ${code}`));
  });
  const descendants = child.pid ? new Descendants(child.pid, owner) : undefined;
  if (descendants) running.add(descendants);
  let stopped = '';
  const stop = (reason: string) => {
    stopped ||= reason;
    descendants?.signal('SIGKILL');
    child.kill('SIGKILL');
  };
  const watch = setInterval(() => {
    descendants?.update();
    if (descendants && descendants.peak > memory) stop(`used more than ${Math.round(memory / 1024 ** 2)} MB`);
  }, 500);
  const timer = setTimeout(() => stop(`timed out after ${driver.timeout} s`), driver.timeout * 1000);
  const problem = await exited;
  const seconds = (performance.now() - started) / 1000;
  clearTimeout(timer); clearInterval(watch); closeSync(output);
  const left = await descendants?.finish(stopped ? 0 : 2_000) ?? 0;
  if (descendants) running.delete(descendants);
  const detail = stopped || [problem, left ? `stopped ${left} leftover process${left === 1 ? '' : 'es'}` : ''].filter(Boolean).join('; ');
  return { id: driver.id, passed: !stopped && !problem, seconds, megabytes: Math.round((descendants?.peak ?? 0) / 1024 ** 2), detail, log };
}

/** Built files the drivers read; `bun run build:all` makes all of them. */
const BUILT = ['build/service/main.js', 'ui/panel/main.js', 'ui/status/main.js', 'ui/page/main.js'];

async function main(args: string[]) {
  const values = new Map<string, string>();
  let list = false;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--list') { list = true; continue; }
    const value = args[i + 1];
    if (!['--shard', '--only', '--jobs', '--chromium', '--artifacts'].includes(args[i]) || !value || value.startsWith('--')) throw new Error(`Unknown or incomplete option ${args[i]}`);
    values.set(args[i], value); i++;
  }
  let drivers = select(DRIVERS, values.get('--only'));
  const part = values.get('--shard');
  if (part !== undefined) {
    const match = /^(\d+)\/(\d+)$/.exec(part);
    if (!match) throw new Error('--shard takes <i>/<n>');
    drivers = shard(drivers, Number(match[1]), Number(match[2]));
  }
  if (list) {
    for (const d of drivers) console.log(`${d.id.padEnd(38)}${String(d.seconds).padStart(4)}s  ${[d.file, ...(d.args ?? [])].join(' ')}${d.build ? `  (needs build:all: ${d.build})` : ''}${d.alone ? `  (runs alone: ${d.alone})` : ''}`);
    if (!values.has('--only') && part === undefined) for (const [file, reason] of Object.entries(REAL_HOST)) console.log(`${file.padEnd(38)}   -   real host: ${reason}`);
    return;
  }
  const jobs = Number(values.get('--jobs') ?? 1);
  if (!Number.isInteger(jobs) || jobs < 1) throw new Error('--jobs takes a whole number of 1 or more');
  const chromium = values.get('--chromium') ?? process.env.CHROMIUM_PATH;
  if (!chromium || !existsSync(chromium)) throw new Error('Pass --chromium <path> or set CHROMIUM_PATH to an installed Chromium; none is downloaded.');
  const missing = drivers.some(d => d.build) ? BUILT.filter(file => !existsSync(join(root, file))) : [];
  if (missing.length) throw new Error(`Run "bun run build:all" first; missing ${missing.join(', ')}`);
  mkdirSync('/tmp/opencode', { recursive: true });
  const artifacts = values.has('--artifacts') ? resolve(values.get('--artifacts')!) : mkdtempSync('/tmp/opencode/browser-drivers-');
  mkdirSync(artifacts, { recursive: true });
  console.log(`Running ${drivers.length} drivers; artifacts in ${artifacts}`);
  for (const [signal, code] of [['SIGINT', 130], ['SIGTERM', 143], ['SIGHUP', 129]] as const) process.once(signal, () => {
    for (const descendants of running) descendants.signal('SIGKILL');
    process.exit(code);
  });

  const outcomes: Outcome[] = [];
  const width = Math.max(0, ...drivers.map(d => d.id.length));
  const work = async (queue: BrowserDriver[]) => {
    for (let driver = queue.shift(); driver; driver = queue.shift()) {
      const outcome = await run(driver, chromium, artifacts);
      outcomes.push(outcome);
      console.log(`${outcome.passed ? 'pass' : 'FAIL'}  ${outcome.id.padEnd(width)}  ${outcome.seconds.toFixed(1).padStart(6)}s  ${String(outcome.megabytes).padStart(5)} MB${outcome.detail ? `  ${outcome.detail}` : ''}`);
    }
  };
  const shared = drivers.filter(d => jobs > 1 && !d.alone);
  await Promise.all(Array.from({ length: Math.min(jobs, shared.length) }, () => work(shared)));
  await work(drivers.filter(d => jobs === 1 || d.alone));

  const failed = outcomes.filter(o => !o.passed);
  writeFileSync(join(artifacts, 'summary-results.json'), JSON.stringify(outcomes.map(({ log: _, ...o }) => o), null, 2) + '\n');
  for (const { id, log } of failed) console.log(`\n--- ${id}: end of ${log}\n${readFileSync(log, 'utf8').trimEnd().split('\n').slice(-30).join('\n').slice(-6_000)}`);
  console.log(`\n${outcomes.length - failed.length} passed, ${failed.length} failed`);
  if (failed.length) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try { await main(process.argv.slice(2)); } catch (error) { console.error((error as Error).message); process.exitCode = 1; }
}
