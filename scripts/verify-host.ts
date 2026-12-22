/** Rehearses a release against released OpenChamber and OpenCode builds. Used by the Host release rehearsal workflow
 * and by `bun run verify:host`; Linux x64 only.
 *
 *   verify-host.ts [--revision <commit>] [--main <commit>] [--pair minimum|newer|all] [--only <text>] [--cache <folder>] [--summary <file>]
 *     [--beads <bd program> --chromium <file>] [--pins <folder>] [--pictures <folder> --chromium <file>]
 *
 * Tests a commit, never the working tree. A source commit is first promoted in a disposable clone, exactly as
 * `scripts/promote.ts` would for a release; a commit that already tracks the outputs is tested as it is.
 * Downloads and dependency installs come first. Everything that runs a host, OpenCode or the package itself runs
 * afterwards through `scripts/offline.ts`: loopback only, a synthetic home, no credentials, no model, and no files but the
 * two folders below. What ran there may have changed anything in `work`, so nothing is written or started there by this
 * script once the first of them has run; what it hands over later goes into `given`, which they can only read.
 * `--beads` adds Beads issues in the browser, read with that program; it runs offline too, on made-up projects only.
 * `--pins` and `--pictures` are for `scripts/verify-newest.ts`: other releases than the pinned ones, described the same way,
 * and pictures of the extension inside the running web host. A release rehearsal uses neither. */
import assert from 'node:assert/strict';
import { appendFileSync, copyFileSync, cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { nativeOnlyTests } from './ci-backend.ts';
import { hostReleases, pinFolder, provision, type Pair, type Provisioned } from './host-releases.ts';
import { offlineEnvironment, runOffline } from './offline.ts';
import { revisionKind, trackedOutputs } from './revision-kind.ts';
import { requirePinnedBun } from './toolchain.ts';
import type { BeadsIssuesOptions } from '../tests/fixtures/beads-issues-host.ts';
import type { LifecycleOptions } from '../tests/fixtures/host-lifecycle.ts';

const flags = new Map<string, string>();
for (let i = 2; i < process.argv.length; i += 2) {
  const [name, value] = [process.argv[i]!, process.argv[i + 1]];
  if (!['--revision', '--main', '--pair', '--only', '--cache', '--summary', '--pins', '--pictures', '--chromium', '--beads'].includes(name) || !value) throw new Error(`Unknown or incomplete option: ${name}`);
  flags.set(name, value);
}
const selected = flags.get('--pair') ?? 'all', only = flags.get('--only');
const pins = flags.has('--pins') ? path.resolve(flags.get('--pins')!) : pinFolder;
const releases: Record<string, Pair> = pins === pinFolder ? hostReleases : JSON.parse(readFileSync(path.join(pins, 'releases.json'), 'utf8'));
assert.ok(selected === 'all' || Object.hasOwn(releases, selected), `--pair is ${Object.keys(releases).join(', ')} or all`);
const pictures = flags.get('--pictures'), chromium = flags.get('--chromium'), beads = flags.get('--beads');
assert.ok(!pictures || chromium && existsSync(chromium), '--pictures needs --chromium <file>');
assert.ok(!beads || existsSync(beads) && chromium && existsSync(chromium), '--beads needs an existing bd program and --chromium <file>');
const pairs = Object.keys(releases).filter(name => selected === 'all' || name === selected);
assert.ok(process.platform === 'linux' && process.arch === 'x64', 'Linux x64 required');
requirePinnedBun();

/** Backend tests that check our side of the contract against the host's own modules; without a host they skip those cases. */
const hostModuleTests = ['openspec-grant-scope', 'session-plan-mark-publisher', 'session-plan-marks-contract', 'turn-event-ingress'];
const probeCli = '/tmp/opencode/agent-progress-probe-cli/opencode';
const surfaces = ['status', 'panel', 'page'] as const, themes = ['light', 'dark'] as const;

const repository = process.cwd(), work = mkdtempSync(path.join(tmpdir(), 'agent-progress-host-')), clone = path.join(work, 'source');
const given = mkdtempSync(path.join(tmpdir(), 'agent-progress-host-given-'));
const online: NodeJS.ProcessEnv = { PATH: process.env.PATH, HOME: process.env.HOME, TMPDIR: work, LANG: 'C.UTF-8', GIT_TERMINAL_PROMPT: '0',
  GIT_AUTHOR_NAME: 'Release Rehearsal', GIT_AUTHOR_EMAIL: 'rehearsal@example.invalid', GIT_COMMITTER_NAME: 'Release Rehearsal', GIT_COMMITTER_EMAIL: 'rehearsal@example.invalid' };
const run = (command: string, args: string[], cwd = clone, quiet = false): string => {
  const result = spawnSync(command, args, { cwd, env: online, encoding: 'utf8', timeout: 600_000, maxBuffer: 16 * 1024 * 1024, stdio: ['ignore', 'pipe', quiet ? 'ignore' : 'inherit'] });
  if (result.status !== 0) throw new Error(`${command} ${args.slice(0, 3).join(' ')} failed\n${result.stdout ?? ''}`);
  return result.stdout.trim();
};
const commit = (revision: string) => run('git', ['rev-parse', '--verify', '--end-of-options', `${revision}^{commit}`], repository);
const onPath = (name: string): string => {
  const found = (process.env.PATH ?? '').split(path.delimiter).map(folder => path.join(folder, name)).find(file => existsSync(file));
  assert.ok(found, `${name} is not on PATH`);
  return found;
};
const node = (script: string, ...args: string[]) => ['node', '--experimental-strip-types', script, ...args];

type Step = { pair: string; name: string; pass: boolean; seconds: number; detail?: unknown };
const steps: Step[] = [];
let failedPreparation: string | undefined, tested = '', version = '', previousVersion = '';
function step(pair: Step['pair'], name: string, body: () => unknown) {
  if (only && !name.includes(only)) return;
  console.log(`\n=== ${pair === 'all' ? '' : `${pair}: `}${name}`);
  const start = Date.now();
  let pass = true, detail: unknown;
  // Later steps still run after a failure: one rehearsal should report everything that is wrong.
  try { detail = body(); } catch (error) { pass = false; detail = error instanceof Error ? error.message.split('\n')[0] : 'failed'; }
  steps.push({ pair, name, pass, seconds: Math.round((Date.now() - start) / 1000), ...(detail === undefined ? {} : { detail }) });
  console.log(`--- ${pass ? 'passed' : 'FAILED'} in ${steps.at(-1)!.seconds}s${detail === undefined ? '' : ` ${JSON.stringify(detail)}`}`);
}

try {
  const revision = commit(flags.get('--revision') ?? 'HEAD');
  run('git', ['clone', '--quiet', '--shared', '--no-checkout', repository, clone], work);
  run('git', ['remote', 'remove', 'origin']);
  run('git', ['checkout', '--quiet', '--detach', revision]);
  tested = revision;
  const source = revisionKind(undefined, trackedOutputs(revision, clone)) === 'source';
  if (source) {
    console.log('\n=== Promote the source commit in a disposable clone');
    run('node', ['--experimental-strip-types', 'scripts/promote.ts', commit(flags.get('--main') ?? 'refs/remotes/origin/main'), revision, 'rehearsal']);
    run('git', ['checkout', '--quiet', 'rehearsal']);
    tested = run('git', ['rev-parse', 'HEAD']);
  }
  // Copies, because a linked file would be the very one in this account's package cache.
  run('bun', ['install', '--frozen-lockfile', '--ignore-scripts', '--backend=copyfile']);
  version = JSON.parse(readFileSync(path.join(clone, 'package.json'), 'utf8')).version;

  // The update checks start from the newest release below this version, built from its own tag.
  const order = (value: string) => value.split('.').map(Number);
  const below = (a: string, b: string) => { const [x, y] = [order(a), order(b)]; const i = x.findIndex((part, index) => part !== y[index]); return i >= 0 && x[i]! < y[i]!; };
  const tags = run('git', ['tag', '--list', 'v*']).split('\n').map(tag => tag.slice(1)).filter(tag => /^\d+\.\d+\.\d+$/.test(tag) && below(tag, version));
  if (!tags.length) throw new Error('No earlier release tag found: fetch the tags first (git fetch --tags)');
  previousVersion = tags.reduce((newest, tag) => below(newest, tag) ? tag : newest);
  const previous = path.join(work, 'previous');
  // Branches, because a release tag is an object of its own that no branch of the fixture remote can point at.
  run('git', ['branch', 'host-previous', `refs/tags/v${previousVersion}^{commit}`]);
  run('git', ['branch', 'host-candidate', tested]);
  run('git', ['worktree', 'add', '--quiet', previous, 'host-previous']);
  symlinkSync(path.join(clone, 'node_modules'), path.join(previous, 'node_modules'));
  const built = (folder: string, value: string) => path.join(folder, 'build/artifacts', `agent-progress-extension-${value}`);
  const packaged = (value: string) => path.join(given, `agent-progress-extension-${value}`);
  for (const [folder, value] of [[previous, previousVersion], [clone, version]] as const) {
    run('node', ['--experimental-strip-types', 'scripts/package.ts'], folder);
    for (const file of ['', '.zip']) cpSync(`${built(folder, value)}${file}`, `${packaged(value)}${file}`, { recursive: true });
  }
  // The clone borrowed its history from the repository, which the runs below cannot see.
  run('git', ['repack', '-a', '-d', '--quiet']);
  rmSync(path.join(clone, '.git/objects/info/alternates'));

  const cache = path.resolve(flags.get('--cache') ?? path.join(work, 'downloads'));
  const hosts = new Map<string, Provisioned>();
  for (const name of pairs) {
    console.log(`\n=== Download and unpack OpenChamber ${releases[name]!.openchamber.version} with OpenCode ${releases[name]!.opencode.version}`);
    hosts.set(name, await provision(releases[name]!, path.join(given, name), cache, online, pins));
  }
  // The gates in the clone accept only releases that its own list names. The packages under test are already built.
  if (pins !== pinFolder) {
    const list = path.join(clone, 'tests/fixtures/host-releases/releases.json');
    writeFileSync(list, JSON.stringify({ ...JSON.parse(readFileSync(list, 'utf8')), ...releases }));
  }

  const environment = (name: string) => offlineEnvironment(path.join(given, name), { bun: process.env.BUN_BINARY ?? onPath('bun') }, work, [given]);
  const offline = environment('offline');
  // The native tests insist on this fixed path. `/tmp/opencode` is private to each environment, so there is one per pair.
  const native = new Map(pairs.map(name => {
    const own = environment(`offline-${name}`), cli = path.join(own.root, 'opencode', path.relative('/tmp/opencode', probeCli));
    mkdirSync(path.dirname(cli));
    copyFileSync(hosts.get(name)!.opencode, cli);
    return [name, own] as const;
  }));
  const browser = path.join(given, 'chromium');
  const browserProgram = chromium && path.join(browser, path.basename(realpathSync(chromium)));
  if (pictures || beads) cpSync(path.dirname(realpathSync(chromium!)), browser, { recursive: true });
  const bd = path.join(given, 'bd');
  if (beads) copyFileSync(beads, bd);
  const check = (command: string[], timeout: number, env: NodeJS.ProcessEnv = {}) => {
    const result = runOffline(offline, command, { cwd: clone, timeout: timeout * 1000, env });
    assert.equal(result.status, 0, result.signal ? `stopped after ${timeout}s` : `exit ${result.status}`);
  };
  /** A skipped test is a missing prerequisite here, not a pass. */
  const nodeTests = (files: string[], timeout: number, env: NodeJS.ProcessEnv, where = offline) => {
    const result = runOffline(where, ['node', '--experimental-strip-types', '--test', '--test-concurrency=1', '--test-reporter=tap', ...files], { cwd: clone, timeout: timeout * 1000, env, capture: true });
    const count = (name: string) => Number(result.stdout.match(new RegExp(`^# ${name} (\\d+)$`, 'm'))?.[1] ?? NaN);
    if (result.status !== 0 || count('skipped') !== 0) console.log(`${result.stdout}\n${result.stderr}`);
    assert.equal(result.status, 0, result.signal ? `stopped after ${timeout}s` : `exit ${result.status}`);
    assert.ok(count('pass') > 0 && count('skipped') === 0, `${count('pass')} passed, ${count('skipped')} skipped`);
    return { passed: count('pass') };
  };

  step('all', 'package contents and packaged service', () => check(node('scripts/verify-package.ts'), 300));
  let lifecycles = 0;
  const projection = path.join(work, 'projection');
  step('all', 'Git distribution contents', () => { check(node('scripts/project-git-package.ts', projection), 60); });

  for (const name of pairs) {
    const pair = releases[name]!, { hostModule, opencode } = hosts.get(name)!;
    const env = { AGENT_PROGRESS_HOST_MODULE: hostModule, AGENT_PROGRESS_HOST_VERSION: pair.openchamber.version };
    const candidate = packaged(version);
    step(name, 'folder and ZIP installer', () => check(node('scripts/verify-host-package.ts', candidate), 120, env));
    step(name, 'Git installer and updater', () => {
      if (!existsSync(projection)) check(node('scripts/project-git-package.ts', projection), 60);
      check(node('scripts/verify-git-package.ts', projection), 180, env);
    });
    step(name, 'contract tests against the host modules', () => nodeTests(hostModuleTests.map(file => `tests/backend/${file}.test.ts`), 180, env));

    const lifecycle = (options: Pick<LifecycleOptions, 'source'> & Partial<LifecycleOptions>) => {
      const file = path.join(given, 'lifecycle.json'), outcome = path.join(work, `lifecycle-${++lifecycles}.json`);
      writeFileSync(file, JSON.stringify({ hostModule, opencode, hostVersion: pair.openchamber.version, opencodeVersion: pair.opencode.version,
        candidate, repository: clone, candidateBranch: 'host-candidate', ...options } satisfies LifecycleOptions));
      const result = runOffline(offline, node('tests/fixtures/host-lifecycle.ts', file, outcome), { cwd: clone, timeout: 300_000, capture: true });
      if (!existsSync(outcome)) throw new Error(result.signal ? 'stopped after 300s' : `no result, exit ${result.status}`);
      return JSON.parse(readFileSync(outcome, 'utf8')) as { pass: boolean; failedAt?: string; failure?: string; stages?: string[] };
    };
    const accepted = (options: Parameters<typeof lifecycle>[0]) => {
      const { pass, failedAt, failure, stages } = lifecycle(options);
      assert.ok(pass, `${failedAt}: ${failure}`);
      return { stages: stages!.length };
    };
    const from = { previous: packaged(previousVersion), previousBranch: 'host-previous' };
    step(name, `running host: first install of ${version}`, () => accepted({ source: 'folder' }));
    for (const source of ['folder', 'zip', 'git'] as const)
      step(name, `running host: ${source} install of ${previousVersion}, update to ${version}, uninstall`, () => accepted({ source, ...from }));

    // The checks above mean something only if they can fail: each damaged package must be refused at the expected place.
    const damaged = (label: string, change: (folder: string) => void) => {
      const folder = path.join(given, `damaged-${name}-${label}`);
      cpSync(candidate, folder, { recursive: true });
      change(folder);
      assert.equal(spawnSync('zip', ['-q', '-X', '-r', `${folder}.zip`, '.'], { cwd: folder }).status, 0);
      return folder;
    };
    step(name, 'refuses a package without its service', () => {
      const folder = damaged('no-service', target => rmSync(path.join(target, 'build/service/main.js')));
      const result = runOffline(offline, node('scripts/verify-host-package.ts', folder), { cwd: clone, timeout: 120_000, env, capture: true });
      assert.notEqual(result.status, 0, 'the installer accepted a package without its service');
      const code = result.stderr.match(/"ok":false,"code":"([\w-]+)"/)?.[1];
      assert.ok(code, 'the refusal must come from the host installer');
      return { refusedWith: code };
    });
    for (const [label, file, expected] of [['service', 'build/service/main.js', `service ${version}`], ['companion', 'build/companion/index.js', `companion ${version}`]] as const)
      step(name, `refuses a package whose ${label} cannot start`, () => {
        const folder = damaged(label, target => writeFileSync(path.join(target, file), "throw new Error('synthetic damage');\n"));
        const { pass, failedAt } = lifecycle({ source: 'folder', candidate: folder });
        assert.ok(!pass, `a package with a broken ${label} was accepted`);
        assert.equal(failedAt, expected, 'refused at the expected place');
        return { refusedAt: failedAt };
      });

    for (const file of nativeOnlyTests)
      step(name, `native: ${file}`, () => nodeTests([`tests/backend/${file}`], 720, {
        OPENCODE_BINARY: probeCli, EVIDENCE: path.join(work, `evidence-${name}`), ACTIVATION_COMPANION_ENTRY: path.join(clone, 'build/companion/index.js'),
        PROGRESS_RESUME_PHASE: 'regression',
        // The other profiles need a desktop session or a third-party plugin; see docs/compatibility.md.
        SUBAGENT_ACTIVITY_PHASE: 'regression', SUBAGENT_ACTIVITY_PROFILES: 'builtin', SUBAGENT_ACTIVITY_BACKEND_ONLY: '1',
      }, native.get(name)));

    /** Only a real file at its own place: a link could make this copy something of the account's into the results. */
    const keep = (picture: string, folder: string) => {
      mkdirSync(folder, { recursive: true });
      if (existsSync(picture) && lstatSync(picture).isFile() && realpathSync(picture) === path.join(realpathSync(work), path.relative(work, picture))) copyFileSync(picture, path.join(folder, path.basename(picture)));
    };
    if (beads) step(name, `Beads issues in the browser: update from ${previousVersion}, approve, read`, () => {
      const output = path.join(work, `beads-${name}`), file = path.join(given, 'beads.json'), outcome = path.join(work, `beads-${name}.json`);
      writeFileSync(file, JSON.stringify({ hostModule, opencode, hostVersion: pair.openchamber.version, opencodeVersion: pair.opencode.version, repository: clone,
        candidateBranch: 'host-candidate', previousBranch: 'host-previous', candidateVersion: version, previousVersion, chromium: browserProgram!, artifacts: output, bd } satisfies BeadsIssuesOptions));
      const result = runOffline(offline, node('tests/fixtures/beads-issues-host.ts', file, outcome), { cwd: clone, timeout: 900_000, capture: true });
      if (pictures && existsSync(output)) for (const picture of readdirSync(output)) if (/^[\w-]+\.png$/.test(picture)) keep(path.join(output, picture), path.join(pictures, `beads-${name}`));
      if (!existsSync(outcome)) throw new Error(result.signal ? 'stopped after 900s' : `no result, exit ${result.status}`);
      const { pass, failedAt, failure, checks, seen } = JSON.parse(readFileSync(outcome, 'utf8'));
      assert.ok(pass, `${failedAt}: ${failure}`);
      return { checks: checks.length, bd: seen.bd, approval: seen.approval };
    });
    if (pictures) {
      const output = path.join(work, `pictures-${name}`);
      let taken: Record<string, string> = {};
      step(name, 'pictures: install, approve and configure in the browser', () => {
        const result = runOffline(offline, node('tests/fixtures/managed-companion-host.ts', '--pictures', '--host-module', hostModule, '--opencode-binary', opencode,
          '--chromium', browserProgram!, '--artifacts', output), { cwd: clone, timeout: 400_000, env, capture: true });
        for (const surface of surfaces) for (const theme of themes) keep(path.join(output, `${surface}-${theme}.png`), pictures);
        const file = path.join(output, 'results.json');
        assert.ok(existsSync(file), result.signal ? 'stopped after 400s' : `no result, exit ${result.status}`);
        const { phase, failure, pictures: results } = JSON.parse(readFileSync(file, 'utf8'));
        assert.ok(results, `${phase}: ${failure}`);
        taken = results;
      });
      for (const surface of surfaces) for (const theme of themes)
        step(name, `pictures: ${{ status: 'Work Status section', panel: 'side panel', page: 'full-page board' }[surface]}, ${theme}`, () => {
          const picture = `${surface}-${theme}`;
          assert.equal(taken[picture] ?? 'not taken', 'taken');
          assert.ok(existsSync(path.join(pictures, `${picture}.png`)), 'no picture file');
        });
    }
  }
} catch (error) {
  failedPreparation = error instanceof Error ? error.message : 'Preparation failed';
  console.error(failedPreparation);
} finally {
  for (const folder of [work, given]) rmSync(folder, { recursive: true, force: true });
}

const pass = !failedPreparation && steps.length > 0 && steps.every(entry => entry.pass);
// Results hold versions, step names and short outcomes only, so they can be published.
const summary = { pass, partial: !!only, revision: tested, version, updatedFrom: previousVersion, node: process.version,
  pairs: Object.fromEntries(pairs.map(name => [name, { openchamber: releases[name]!.openchamber.version, opencode: releases[name]!.opencode.version }])),
  ...(failedPreparation ? { failedPreparation: true } : {}), steps };
if (flags.has('--summary')) writeFileSync(flags.get('--summary')!, JSON.stringify(summary, null, 2) + '\n');
const table = ['| Host | Check | Result | Seconds |', '| --- | --- | --- | --- |', ...steps.map(entry => `| ${entry.pair} | ${entry.name} | ${entry.pass ? 'passed' : '**FAILED**'} | ${entry.seconds} |`)].join('\n');
console.log(`\n${table}\n\n${pass ? 'Passed' : 'FAILED'}${summary.partial ? ' (partial run, not a full rehearsal)' : ''}: ${version || 'unknown version'} at ${tested || 'unknown revision'}`);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## Host release rehearsal: ${pass ? 'passed' : 'FAILED'}\n\nAgent Progress ${version} at \`${tested}\`\n\n${table}\n`);
process.exit(pass ? 0 : 1);
