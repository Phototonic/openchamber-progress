// Rendered proof of the OpenSpec change views: the list, the change header, Map, List, Document and History on the
// rail and the board, in English, Russian and Simplified Chinese, over the synthetic fixture corpus and over this
// repository's own `openspec/changes`.
//
//   flow       the fixture corpus through the recording stand-in command and through the file route: two changes at once,
//              the same change name in two worktrees, an inserted task, an archived change with unfinished work, a plan
//              finished and reopened, a reload, and idle traffic with a change open and closed.
//   fit        measured fit at 390, 375 and 320 CSS pixels (list, header, Map with long artifact names), keyboard
//              order, accessible names, the plain-wording rule, coarse-pointer targets, forced colours, reduced motion.
//   partial    just the budget-limited reading from flow, with dark rail and light board captures.
//   retries    a refused part read again by keyboard: where focus rests, returns after another failure and lands.
//   rehearsal  this repository's own changes through the file route, and (opt-in) through each tested release installed
//              from its lock folder; the repository's files must be unchanged afterwards and no run folder left behind.
//
// Synthetic SDK host + the service as the entry wires it + fresh Chromium, all on disposable folders and a disposable
// state base. No native host, live profile or model. Nothing here writes to the repository.
//
// Usage: node --experimental-strip-types tests/browser/openspec-changes-qa.ts --artifacts <dir> --chromium <path>
//          [--source] [--only flow|fit|partial|retries|switch|rehearsal]
// Opt-in: AP_OPENSPEC_REAL_ROOT=<folder holding one lock-installed prefix per tested release, named by the release>
// adds the real command to the rehearsal (for each release that has a prefix there; none may be missing).
import type nodeAssert from 'node:assert/strict';
import { once } from 'node:events';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Server } from 'node:http';
import { createProgressServer } from '../../service/server.ts';
import { createConfinedReader } from '../../service/openspec-root.ts';
import { createFileRoute } from '../../service/openspec-files.ts';
import { createEvidenceLookup } from '../../service/openspec-evidence.ts';
import { COMMANDS, createCommandRunner, type CommandRunner } from '../../service/openspec-cli.ts';
import { createRunFolders, runtimeEnvironmentFromProcess } from '../../service/openspec-runfolder.ts';
import { protectedFolders } from '../../service/openspec-protected.ts';
import { digest, Store } from '../../shared/store.ts';
import type { ChangeReply } from '../../shared/openspec.ts';
import type { Actor, Capture, ItemInput } from '../../shared/progress.ts';
import { javascriptLiteral as js } from '../../shared/javascript-literal.ts';
import { countedAssertions } from './counted-assert.ts';
import { internalCopy } from './interface-copy.ts';
import { startLanguageFixture } from './interface-language-fixture.ts';
import { chromiumPath, launchChromium } from './phone-cdp.ts';
import {
  copyRoot, disposableEnv, installStandin, prefixLayout, readRecords, realSearchPath, snapshotTree, testedReleases,
  type RootCopy, type StandinInstall, type StandinVariant,
} from '../backend/openspec-fixture.ts';

const option = (name: string) => { const i = process.argv.indexOf(name); return i < 0 ? undefined : process.argv[i + 1]; };
const artifacts = option('--artifacts') ?? '';
if (!artifacts) throw Error('Pass --artifacts <dir>');
mkdirSync(artifacts, { recursive: true });
const only = option('--only');
if (only !== undefined && !['flow', 'fit', 'partial', 'retries', 'switch', 'rehearsal'].includes(only)) throw Error('--only takes flow, fit, partial, retries, switch or rehearsal');
const wants = (part: string) => only === undefined || only === part;
if (process.platform === 'win32') throw Error('This driver runs on Linux and macOS: the stand-in command is a script behind a link.');

const counted = countedAssertions();
const assert: typeof nodeAssert = counted.assert;
const count = counted.count;
// The wording scan must be able to fail: it finds internal words in English, Russian and Chinese.
assert.ok(internalCopy('Reported by the sources').length > 0 && internalCopy('Автор по отчёту').length > 0 && internalCopy('采集来源').length > 0, 'the wording scan finds internal words');
const repoRoot = realpathSync(fileURLToPath(new URL('../../', import.meta.url)));
const realInstalls = process.env.AP_OPENSPEC_REAL_ROOT;

type Locale = 'en' | 'ru' | 'zh-CN';
type Placement = 'rail' | 'board' | 'board-narrow';
interface Case { placement: Placement; width: number; coarse: boolean }
const surfaceOf = (placement: Placement) => (placement === 'rail' ? 'panel' : 'page');
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

// ---------------------------------------------------------------------------------------------
// The backend: the confined reader, the file route, the evidence lookup and (per route) a command runner, wired as the
// service entry wires them, on a temporary state base. Several services share one Store; a route is chosen per case.
// ---------------------------------------------------------------------------------------------

const TOKEN = 'fixture-only';
const alpha = { id: 'source-alpha', configRoot: '/fixture/alpha/config', dataRoot: '/fixture/alpha/data', verified: true };
const RELEASES = testedReleases();
const LATEST = RELEASES.at(-1)!;

interface RouteService { key: string; base: string; server: Server; command: CommandRunner | null; stateBase: string | null }

async function startBackend() {
  const scratch = realpathSync(mkdtempSync(join(tmpdir(), 'openspec-qa-')));
  const store = new Store(join(scratch, 'progress.sqlite'), { create: true });
  store.registerSource(alpha); store.bindReads(alpha.id, true);
  const reader = createConfinedReader();
  const evidence = createEvidenceLookup({ store: () => store });
  const routes = new Map<string, RouteService>();
  const installs: StandinInstall[] = [];
  const roots: RootCopy[] = [];
  let envCount = 0;

  async function serve(key: string, command: CommandRunner | null, stateBase: string | null) {
    const server = createProgressServer(store, TOKEN, undefined, undefined, undefined, undefined, { reader, files: createFileRoute(), command, evidence });
    server.listen(0, '127.0.0.1'); await once(server, 'listening');
    routes.set(key, { key, base: `http://127.0.0.1:${(server.address() as { port: number }).port}`, server, command, stateBase });
  }
  /** A disposable environment (home, configuration, data, state) and a runner whose run folders sit under its state folder. */
  function runner(searchDirs: readonly string[], wiring: 'plain' | 'entry' = 'plain') {
    const env = disposableEnv(join(scratch, `env-${++envCount}`), searchDirs);
    const environment = wiring === 'entry'
      ? { ...runtimeEnvironmentFromProcess([], env), get protectedFolders() { return protectedFolders(env); } }
      : { platform: 'posix' as const, xdgStateHome: env.XDG_STATE_HOME, home: env.HOME, protectedFolders: [] };
    return { command: createCommandRunner({ runFolders: createRunFolders({ environment }), env, reader }), stateBase: env.XDG_STATE_HOME! };
  }
  function standin(key: string, release: string, reportedVersion?: string, variant?: StandinVariant, packageVersion = reportedVersion) {
    const record = join(scratch, `${key}-record.jsonl`);
    const install = installStandin({ prefix: join(scratch, `prefix-${key}`), record, release, reportedVersion, packageVersion, variant });
    installs.push(install);
    return { install, record };
  }
  const nodeDir = dirname(process.execPath);

  await serve('files', null, null);
  const main = standin('standin', LATEST);
  const mainRunner = runner([main.install.searchDir, nodeDir]);
  await serve('standin', mainRunner.command, mainRunner.stateBase);
  if (wants('flow')) {
    const failed = standin('version-failed', LATEST, undefined, 'fail');
    const failedRunner = runner([failed.install.searchDir, nodeDir]);
    await serve('version-failed', failedRunner.command, failedRunner.stateBase);
  }
  // A command that is not on the search path, and one whose release is not tested: the route line says why files were read.
  const missing = runner([nodeDir]);
  await serve('notfound', missing.command, missing.stateBase);
  const untested = standin('untested', LATEST, '2.9.0');
  const untestedRunner = runner([untested.install.searchDir, nodeDir]);
  await serve('untested', untestedRunner.command, untestedRunner.stateBase);
  const untestedReport = standin('untested-report', LATEST, '2.9.0', undefined, LATEST);
  const untestedReportRunner = runner([untestedReport.install.searchDir, nodeDir]);
  await serve('untested-report', untestedReportRunner.command, untestedReportRunner.stateBase);
  const mismatch = standin('version-mismatch', LATEST, RELEASES[0], undefined, LATEST);
  const mismatchRunner = runner([mismatch.install.searchDir, nodeDir]);
  await serve('version-mismatch', mismatchRunner.command, mismatchRunner.stateBase);

  const realReleases: string[] = [];
  if (realInstalls !== undefined) {
    for (const release of RELEASES) {
      const layout = prefixLayout(join(realInstalls, release));
      if (!existsSync(layout.command)) throw Error(`AP_OPENSPEC_REAL_ROOT has no installation for ${release}`);
      const real = runner(realSearchPath(layout), 'entry');
      await serve(`real-${release}`, real.command, real.stateBase);
      realReleases.push(release);
    }
  }

  const registerRoot = (copy: RootCopy, set: string) => {
    for (const install of installs) {
      const config = JSON.parse(readFileSync(install.configPath, 'utf8')) as { roots: Record<string, string> };
      config.roots[copy.realRoot] = set;
      writeFileSync(install.configPath, `${JSON.stringify(config)}\n`);
    }
  };
  return {
    scratch, store, routes, realReleases, standinRecord: main.record, mainRunner,
    untestedManifestRecord: untested.record, untestedReportRecord: untestedReport.record, mismatchRecord: mismatch.record,
    addRoot(source: string, name: string, set = source): RootCopy {
      const copy = copyRoot(source, join(scratch, 'roots'), [], name);
      roots.push(copy); registerRoot(copy, set);
      return copy;
    },
    /** Which pinned replies the stand-in plays for a copied root (the files under it are the caller's to keep in step). */
    pinSet: registerRoot,
    invocations: () => readRecords(main.record).length,
    async stop() {
      for (const route of routes.values()) { await route.command?.shutdown(); route.server.close(); }
      store.close();
      rmSync(scratch, { recursive: true, force: true });
    },
  };
}

// ---------------------------------------------------------------------------------------------
// Seeded plans: reports whose recorded document is a change's task file, so that History and the agents' lines have evidence.
// ---------------------------------------------------------------------------------------------

function seeder(store: Store) {
  let oid = 0;
  const captures = new Map<string, Capture>();
  const actors = new Map<string, Actor>();
  /** The cleanup generation of each plan archived or restored here: each cleanup is one step. */
  const generations = new Map<string, number>();
  const task = (id: string, title: string, status: ItemInput['status'] = 'pending'): ItemInput => ({ id, title, kind: 'task', status });
  return {
    task,
    start(plan: string, session: string, root: RootCopy, change: string, title: string, items: ItemInput[], file = 'tasks.md') {
      const actor: Actor = { sourceId: alpha.id, sessionId: session, agent: 'build', directory: root.realRoot, projectId: 'project-sample', parentId: null, ancestry: [], verifiedSource: true };
      const recorded = join(root.realRoot, 'openspec', 'changes', change, file);
      const capture: Capture = { state: 'captured', path: recorded, canonicalPath: recorded, text: 'plan', hash: digest('plan'), checkedAt: '2026-01-01T00:00:00.000Z' };
      actors.set(plan, actor); captures.set(plan, capture);
      store.apply({ op: 'start', plan, oid: `o${++oid}`, rev: 0, title, source: recorded, items } as never, actor, capture);
    },
    /** Archive or restore a plan, as the board's cleanup does: the plan stays recorded and linked, but leaves Current plans. */
    cleanup(plan: string, action: 'archive' | 'restore') {
      const current = store.get(alpha.id, plan)!;
      const { storeId } = store.list();
      const generation = generations.get(plan) ?? 0;
      store.cleanup(action, { storeId, source: alpha.id, plan, rev: current.revision, cleanupRev: generation, oid: `c${++oid}` });
      generations.set(plan, generation + 1);
    },
    act(plan: string, request: Record<string, unknown>) {
      store.apply({ plan, oid: `o${++oid}`, rev: store.get(alpha.id, plan)!.revision, ...request } as never, actors.get(plan)!, captures.get(plan));
    },
  };
}

// ---------------------------------------------------------------------------------------------
// Facts read from disk at run time (the weekly run targets a branch where changes come and go).
// ---------------------------------------------------------------------------------------------

const taskCounts = (file: string) => {
  const lines = existsSync(file) ? readFileSync(file, 'utf8').split('\n') : [];
  const boxes = lines.filter((line) => /^\s*- \[[ xX]\]/.test(line));
  return { total: boxes.length, checked: boxes.filter((line) => /^\s*- \[[xX]\]/.test(line)).length };
};
const changeNames = (root: string) => {
  const dir = join(root, 'openspec', 'changes');
  return existsSync(dir) ? readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory() && e.name !== 'archive' && !e.name.startsWith('.')).map((e) => e.name).sort() : [];
};
const archivedNames = (root: string) => {
  const dir = join(root, 'openspec', 'changes', 'archive');
  return existsSync(dir) ? readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name).sort() : [];
};

// ---------------------------------------------------------------------------------------------

const checks: string[] = [];
const measurements: Record<string, unknown>[] = [];
const timings: Record<string, unknown>[] = [];
let phase = 'startup';
let backend: Awaited<ReturnType<typeof startBackend>> | undefined;
let shell: Awaited<ReturnType<typeof startLanguageFixture>> | undefined;
let browser: Awaited<ReturnType<typeof launchChromium>> | undefined;
let currentRoute = 'files';
let repoBefore: { tree: Map<string, string>; status: string } | undefined;
const repoStatus = () => {
  const result = spawnSync('git', ['status', '--porcelain'], { cwd: repoRoot, encoding: 'utf8', timeout: 30_000 });
  return result.error || result.status !== 0 ? 'git-unavailable' : result.stdout;
};
const repoSnapshot = () => ({ tree: snapshotTree(join(repoRoot, 'openspec')), status: repoStatus() });

try {
  backend = await startBackend();
  const world = backend;
  const plans = seeder(world.store);

  // ---- corpus roots and the plans reported against them
  const main = world.addRoot('basic', 'sample-main');
  const wtA = world.addRoot('worktree-a', 'tree-a');
  const wtB = world.addRoot('worktree-b', 'tree-b');
  const inserted = world.addRoot('insert-before', 'tree-inserted');
  const longNames = world.addRoot('basic', 'tree-long', 'basic');
  const custom = world.addRoot('custom-schema', 'tree-custom');
  const LONG_CHANGES = ['export-every-report-to-a-shared-folder-and-keep-the-history', 'rewrite-the-onboarding-guide-for-the-new-contributors-in-three-steps'];
  for (const name of LONG_CHANGES) {
    const folder = join(longNames.root, 'openspec', 'changes', name);
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, 'proposal.md'), '## Why\n\nA synthetic change with a long name.\n');
    writeFileSync(join(folder, 'tasks.md'), '## 1. Work\n\n- [x] 1.1 A step with a rather long description that has to wrap in a narrow column without being cut\n- [ ] 1.2 Another step\n');
  }
  const SESSION = 'session-main';
  plans.start('P-export', SESSION, main, 'add-export', 'Export plan', [plans.task('a', 'Add the export command', 'done'), plans.task('b', 'Write the output file', 'working'), plans.task('c', 'Report errors'), plans.task('d', 'A task the change does not have')]);
  plans.start('P-trim', SESSION, main, 'trim-notes', 'Trim plan', [plans.task('a', 'Trim trailing spaces', 'done'), plans.task('b', 'Keep blank lines', 'done')]);
  plans.start('P-tree-a', SESSION, wtA, 'add-export', 'Plan in tree A', [plans.task('a', 'Alpha tree step', 'working')]);
  plans.start('P-tree-b', SESSION, wtB, 'add-export', 'Plan in tree B', [plans.task('a', 'Beta tree step', 'working')]);
  plans.start('P-inserted', SESSION, inserted, 'add-export', 'Plan with a moving task', [plans.task('a', 'Third step', 'working')]);

  /** A plan the board's list read leaves out, as a plan beyond the loaded plans or outside the filters would be. */
  let hideFromList: string | null = null;
  let partialChange = false;
  let legacyVersionFailure = false;
  /** One part's reads are refused, and held until `release` is called. */
  let part: { matches: (path: string, body: string) => boolean; refused: boolean; held: Promise<void> } | null = null;
  /** Lists end with Show more: the last change waits behind a cursor. The real pages need more changes than a reader could follow here. */
  let shortPages = false;
  const LAST_PAGE = 'last-page';
  const EVERY_PLAN = '*';
  const service = (async (q) => {
    const broken = part?.matches(q.path, String(q.body ?? '')) ? part : null;
    if (broken) {
      await broken.held;
      if (broken.refused) return { status: 503, body: '{"error":"unavailable"}' };
    }
    const route = world.routes.get(currentRoute === 'untested-legacy' ? 'untested' : currentRoute)!;
    const url = new URL(q.path, route.base);
    if (q.query) url.search = new URLSearchParams(q.query).toString();
    const { cursor, ...whole } = shortPages && q.path === '/v1/openspec/changes' ? JSON.parse(String(q.body)) : {} as { cursor?: string };
    const res = await fetch(url, { method: q.method, body: q.method === 'GET' ? undefined : cursor === LAST_PAGE ? JSON.stringify(whole) : q.body, headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' }, signal: AbortSignal.timeout(60_000) });
    const body = await res.text();
    // Reproduce the old service's bare refusal for the before image, using the same root and guest.
    if (legacyVersionFailure && q.path === '/v1/openspec/changes') return { status: 503, body: '{"error":"unavailable"}' };
    if (currentRoute === 'untested-legacy' && res.ok && ['/v1/openspec/changes', '/v1/openspec/change'].includes(q.path)) {
      // Older services kept the reason but did not send the version number.
      const reply = JSON.parse(body);
      assert.equal(reply.route.reason, 'version-not-tested');
      return { status: res.status, body: JSON.stringify({ ...reply, route: { ...reply.route, version: null } }) };
    }
    if (partialChange && q.path === '/v1/openspec/change' && res.ok) {
      // A reduced wire fixture, not a second budget assembler. The authenticated route tests exercise actual byte cuts.
      const reply = JSON.parse(body) as ChangeReply;
      if (reply.reading.identity.name === 'add-export') {
        const { reading } = reply;
        // Only cut lists: stage and counts remain the same as the real list and detail reads.
        reading.artifacts = reading.artifacts!.slice(0, -1);
        reading.applyRequires = [];
        reading.taskFiles = [];
        const [cleaned, cut] = reading.tasks;
        reading.tasks = [
          { ...cleaned!, text: 'Review export settings', lossy: true, textTruncated: false },
          { ...cut!, text: 'Verify the exported results', textTruncated: true },
        ];
        reading.omittedLists = ['artifacts', 'applyRequires', 'taskFiles', 'tasks'];
        reply.completeness = { complete: false, reasons: ['budget-reached'] };
        return { status: res.status, body: JSON.stringify(reply) };
      }
    }
    if (shortPages && q.path === '/v1/openspec/changes' && res.ok) {
      const reply = JSON.parse(body) as { changes: unknown[]; next: string | null };
      const last = cursor === LAST_PAGE;
      return { status: res.status, body: JSON.stringify({ ...reply, changes: last ? reply.changes.slice(-1) : reply.changes.slice(0, -1), next: last ? null : LAST_PAGE }) };
    }
    if (hideFromList && q.path === '/v1/plans' && res.ok) {
      const reply = JSON.parse(body) as { data?: { id: string }[] };
      if (Array.isArray(reply.data)) return { status: res.status, body: JSON.stringify({ ...reply, data: reply.data.filter((row) => hideFromList !== EVERY_PLAN && row.id !== hideFromList) }) };
    }
    return { status: res.status, body };
  }) as NonNullable<Parameters<typeof startLanguageFixture>[0]>['service'];
  shell = await startLanguageFixture({ source: process.argv.includes('--source'), service });
  browser = await launchChromium(chromiumPath(option('--chromium')));
  const c = browser.page;
  await c.send('Runtime.enable'); await c.send('Page.enable'); await c.send('Accessibility.enable');
  await c.send('Emulation.setFocusEmulationEnabled', { enabled: true });

  // ---- driving the page
  async function evaluate<T = unknown>(expression: string): Promise<T> {
    const r = await c.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw Error(`${r.exceptionDetails.exception?.description ?? r.exceptionDetails.text} in ${expression.replace(/\s+/g, ' ').slice(0, 200)}`);
    return r.result.value as T;
  }
  let surface = 'panel', placement = 'rail' as Placement, touch = false, locale = 'en' as Locale;
  const guest = <T = unknown>(body: string) => evaluate<T>(`(()=>{const w=frame(${js(surface)}).contentWindow,d=w.document;${body}})()`);
  const hook = (id: string) => `[data-testid="${id}"]`;
  const by = (selector: string) => `d.querySelector(${js(selector)})`;
  let LONG_WAIT = 25_000;
  async function holds(condition: string, ms: number) {
    return evaluate<boolean>(`(async()=>{const end=performance.now()+${ms};while(performance.now()<end){try{const w=frame(${js(surface)}).contentWindow,d=w.document;if(${condition})return true}catch{}await new Promise(r=>setTimeout(r,25))}return false})()`);
  }
  async function wait(condition: string, what = condition, ms = LONG_WAIT) {
    const ok = await holds(condition, ms);
    assert.ok(ok, `${phase}: ${what}${ok ? '' : ` · ${await evaluate(`(()=>{try{return JSON.stringify(frame(${js(surface)}).contentDocument.body.innerText.slice(0,300))}catch(e){return String(e)}})()`)}`}`);
  }
  const exists = (selector: string, ms = LONG_WAIT) => wait(`!!${by(selector)}`, `${selector} is there`, ms);
  const gone = (selector: string) => wait(`!${by(selector)}`, `${selector} is gone`);
  const text = (selector: string) => guest<string | null>(`return ${by(selector)}?.innerText??null`);
  const present = (selector: string) => guest<boolean>(`return !!${by(selector)}`);
  const KEYS: Record<string, { key: string; code: string; vk: number; text?: string }> = {
    Enter: { key: 'Enter', code: 'Enter', vk: 13, text: '\r' }, Tab: { key: 'Tab', code: 'Tab', vk: 9 }, Escape: { key: 'Escape', code: 'Escape', vk: 27 },
    ArrowDown: { key: 'ArrowDown', code: 'ArrowDown', vk: 40 }, Home: { key: 'Home', code: 'Home', vk: 36 }, Space: { key: ' ', code: 'Space', vk: 32 },
  };
  async function press(name: keyof typeof KEYS, times = 1, shift = false) {
    const k = KEYS[name];
    for (let i = 0; i < times; i++) {
      const down = { key: k.key, code: k.code, windowsVirtualKeyCode: k.vk, modifiers: shift ? 8 : 0, ...(k.text ? { text: k.text } : {}) };
      await c.send('Input.dispatchKeyEvent', { type: 'keyDown', ...down });
      await c.send('Input.dispatchKeyEvent', { type: 'keyUp', ...down, text: undefined });
    }
  }
  async function point(selector: string): Promise<[number, number]> {
    await exists(selector);
    return guest<[number, number]>(`const n=${by(selector)};n.scrollIntoView({block:'center'});const r=n.getBoundingClientRect(),o=w.frameElement.getBoundingClientRect();return [o.x+r.x+r.width/2,o.y+r.y+r.height/2]`);
  }
  /** A press that lands while the frame repaints can be lost: with `until`, it is repeated until its effect shows. */
  async function click(selector: string, until?: string) {
    for (let attempt = 0; attempt < (until ? 4 : 1); attempt++) {
      const [x, y] = await point(selector);
      if (touch) {
        await c.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
        await c.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      } else for (const type of ['mousePressed', 'mouseReleased']) await c.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
      if (!until || await holds(until, 2500)) return;
    }
    throw Error(`${phase}: ${selector} did not respond`);
  }
  /** Choose an option of an SDK select by a part of its text. */
  async function pick(holder: string, part: string) {
    await click(`${holder} button`);
    await exists('.oc-sdk-popup [role="listbox"]');
    const index = await guest<number>(`return [...d.querySelectorAll('.oc-sdk-popup [role="option"]')].findIndex(o=>o.textContent.includes(${js(part)}))`);
    assert.ok(index >= 0, `${phase}: option "${part}" in ${holder}`);
    await press('Home'); await press('ArrowDown', index); await press('Enter');
    await gone('.oc-sdk-popup [role="listbox"]');
  }
  const requests = () => evaluate<{ method: string; path: string; surface: string }[]>(`qa.requests.map(q=>({method:q.method,path:q.path,surface:q.surface}))`);
  const openspecRequests = async (from = 0) => (await requests()).slice(from).filter((q) => q.path.startsWith('/v1/openspec/'));

  const WORKSPACE: { projects: { id: string; name: string; directory: string }[]; worktrees: Record<string, { directory: string; name: string; branch: string; status: 'ready' }[]>; /** Projects whose worktrees the host cannot list. */ failed?: string[] } = { projects: [], worktrees: {} };
  /** A fresh page on a surface: the synthetic host lists these folders, the session is at `directory`. */
  async function fresh(cs: Case, options: { locale?: Locale; directory: string; dark?: boolean; session?: string | null } ) {
    placement = cs.placement; surface = surfaceOf(cs.placement); touch = cs.coarse; locale = options.locale ?? 'en';
    await c.send('Emulation.setDeviceMetricsOverride', { width: cs.width, height: 844, deviceScaleFactor: 1, mobile: cs.coarse });
    await c.send('Emulation.setTouchEmulationEnabled', { enabled: cs.coarse });
    await evaluate(`window.__previous=true`);
    await c.send('Page.navigate', { url: `http://127.0.0.1:${shell!.port}/` });
    const all = WORKSPACE.projects.map((p) => p.directory).concat(Object.values(WORKSPACE.worktrees).flat().map((w) => w.directory));
    await evaluate(`(async()=>{while(window.__previous||!window.qa||!frame(${js(surface)}))await new Promise(r=>requestAnimationFrame(r));
      document.querySelector('#outside').hidden=true;document.querySelectorAll('section').forEach(n=>n.style.margin='0');
      const W=${js(WORKSPACE)};
      qa.workspace=q=>q.kind==='projects'?{kind:'projects',state:'ready',projects:W.projects}:q.kind==='worktrees'?{kind:'worktrees',projectId:q.projectId,state:W.failed?.includes(q.projectId)?'error':'ready',worktrees:W.worktrees[q.projectId]||[]}:{kind:'sessions',projectId:q.projectId,state:'ready',coverage:${js(all)}.map(directory=>({directory,state:'ready'})),sessions:[]};
      ${options.session === null ? '' : `qa.context(${js(options.session ?? SESSION)});`}${options.dark ? 'qa.dark();' : ''}
      qa.ready(undefined,{locale:${js(locale)},directory:${js(options.directory)},device:{formFactor:${js(cs.coarse ? 'phone' : 'desktop')},pointer:${js(cs.coarse ? 'coarse' : 'fine')}}});
      qa.show(${js(surface)},${cs.width});return true})()`);
    await exists(hook(placement === 'rail' ? 'more-trigger' : 'plans-switch-tool-plans'));
  }
  /** Switch the shown folder: the rail follows its session's folder, the board its scope choice. */
  async function moveTo(directory: string, boardLabel: string, name: string) {
    if (placement === 'rail') await evaluate(`qa.ready('panel',{directory:${js(directory)}})`);
    else { await guest(`${by(hook('tool-plans-list'))}.left=true;return 1`); await pick(hook('tool-plans-scope'), boardLabel); }
    await wait(`!!${by(hook('tool-plans-list'))}&&!${by(hook('tool-plans-list'))}.left&&((${by(hook('tool-plans-corner-about'))}?.textContent||'')+(${by(hook('tool-plans-scope'))}?.innerText||'')).includes(${js(name)})&&${stageReady}`, `${name} was read`);
  }

  // ---- OpenSpec in Project plans
  const ROW = '[data-testid="tool-plans-row"][data-tool="openspec"]', FOLD = hook('tool-plans-fold'), FOLD_TOGGLE = hook('tool-plans-fold-toggle');
  const stageReady = `(!!${by(ROW)}||!!${by(hook('tool-plans-empty'))}||!!${by(hook('openspec-failed'))}||!!${by(hook('tool-plans-unavailable'))})&&!${by(`${hook('tool-plans-refresh')}[aria-busy="true"]`)}`;
  async function openEntry() {
    const begin = Date.now();
    if (placement === 'rail') { await click(hook('more-trigger'), `!!${by(hook('more-tool-plans'))}`); await click(hook('more-tool-plans')); }
    else await click(`${hook('plans-switch-tool-plans')} button`);
    await wait(`!!${by(hook('openspec-change'))}||(!!${by(hook('tool-plans-list'))}&&${stageReady})`, 'the list was read');
    const ms = Date.now() - begin;
    // The only unfinished change is opened by itself: these checks start from the list.
    await sleep(60);
    if (placement !== 'board' && await present(hook('openspec-change'))) await backToList();
    await wait(stageReady, 'the list is shown');
    return ms;
  }
  /** The small maps of the first cards were read: nothing more is read by itself. */
  async function drawn() {
    for (let last = -1, same = 0; same < 4;) { const now = (await openspecRequests()).length; same = now === last ? same + 1 : 0; last = now; await sleep(120); }
  }
  const rows = () => guest<{ name: string; text: string; current: boolean }[]>(`return [...d.querySelectorAll(${js(ROW)})].map(n=>({name:n.getAttribute('aria-label')||'',text:n.innerText.replace(/\\s+/g,' ').trim(),current:n.getAttribute('aria-current')==='true'}))`);
  const rowFor = async (name: string) => { const row = (await rows()).find((r) => r.text.startsWith(name)); assert.ok(row, `${phase}: a row for ${name} in ${JSON.stringify((await rows()).map((r) => r.text))}`); return row!; };
  /** What the ⓘ of the list or of an open change holds. It is part of the page while it is closed. */
  const about = async (corner: string) => (await guest<string>(`return [...${by(hook(`${corner}-about`))}?.querySelectorAll('p,dt,dd')??[]].filter(n=>!n.querySelector('p,dd')).map(n=>n.textContent).join(' | ')`)).replace(/\s+/g, ' ').trim();
  const header = async () => ({ name: await text(hook('openspec-change-name')), shown: ((await text(hook('openspec-change-counts'))) ?? '').split('\n')[0]!, chip: ((await text(hook('openspec-stage-chip'))) ?? ''), facts: await about('openspec-change-corner') });
  /** How the changes were read, behind the list's ⓘ. */
  const stageRoute = async () => (await about('tool-plans-corner')).split(' | ').find(line => /^OpenSpec(: |：)/.test(line))?.replace(/^OpenSpec(: |：)/, '').replace(/[.。]$/, '') ?? '';
  async function openFromBoard(name: string) {
    const index = (await rows()).findIndex((r) => r.text.startsWith(name));
    assert.ok(index >= 0, `${phase}: a row for ${name} in ${JSON.stringify((await rows()).map((r) => r.text))}`);
    await guest(`d.querySelectorAll(${js(ROW)})[${index}].scrollIntoView({block:'center'})`);
    const [x, y] = await guest<[number, number]>(`const r=d.querySelectorAll(${js(ROW)})[${index}].getBoundingClientRect(),o=w.frameElement.getBoundingClientRect();return [o.x+r.x+r.width/2,o.y+r.y+r.height/2]`);
    if (touch) { await c.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] }); await c.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); }
    else for (const type of ['mousePressed', 'mouseReleased']) await c.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
    await wait(`(${by(hook('openspec-change-name'))}?.innerText||'').startsWith(${js(name)})`, `${name} is open`);
    await wait(`!${by(hook('openspec-change-loading'))}`, `${name} was read`);
  }
  /** Another change of the same worktree: its card beside it on the wide board, back in the list elsewhere. */
  async function chooseChange(name: string) {
    if (placement === 'board') await openFromBoard(name);
    else {
      await backToList();
      await openFromBoard(name);
    }
  }
  async function view(name: 'map' | 'list' | 'document' | 'history') {
    await click(`${hook(`plan-view-${name}`)} button`, `!!${by(`${hook(`plan-view-${name}`)} button[aria-pressed="true"]`)}`);
    await exists(hook(`openspec-${name === 'map' ? 'map' : name}`));
  }
  /** Back to the list from a change: All project plans on the rail and the narrow board; the wide board shows it beside the change. */
  async function backToList() {
    if (placement === 'board') return;
    await click(hook('tool-plans-all'), `!!${by(hook('tool-plans-list'))}`);
    await gone(hook('openspec-change'));
  }
  async function leave() {
    // From the list, so that the next opening starts there too: the switch leads back to the plan that was open.
    if (await present(hook('openspec-change'))) { await click(hook('tool-plans-all'), `!!${by(hook('tool-plans-list'))}`); await gone(hook('openspec-change')); }
    await click(`${hook(placement === 'rail' ? 'reading-switch-plan' : 'plans-switch-plan')} button`, `!${by(hook('tool-plans-list'))}`);
    await gone(hook('tool-plans-list'));
    await gone(hook('openspec-change'));
  }
  /** The card of a task group. */
  const PART_CARD = '.ap-map-card[data-card="part"]';
  const refreshChange = async () => {
    await click(hook('openspec-change-refresh'));
    await sleep(150);
    await wait(`${by(hook('openspec-change-refresh'))}?.getAttribute('aria-busy')!=='true'&&!${by(hook('openspec-change-loading'))}`, 'the change was read again');
  };
  /** Every task of the open change: its groups are opened first. */
  const listRows = async () => {
    await wait(`d.querySelectorAll('[data-testid^="openspec-task-"],[data-testid="openspec-group"]').length>0||!!${by('[data-testid^="openspec-no-tasks-"]')}`, 'the task list is painted');
    const closed = `${hook('openspec-group')}[aria-expanded="false"]`;
    for (let left = await guest<number>(`return d.querySelectorAll(${js(closed)}).length`); left > 0; left--) {
      await guest(`${by(closed)}.click();return 1`);
      await wait(`d.querySelectorAll(${js(closed)}).length<${left}`, 'a group is open');
    }
    return guest<string[]>(`return [...d.querySelectorAll('[data-testid^="openspec-task-"]')].map(n=>n.innerText.replace(/\\s+/g,' ').trim())`);
  };
  const agentLines = () => guest<string[]>(`return [...d.querySelectorAll('[data-testid="openspec-agent-line"]')].map(n=>n.innerText.replace(/\\s+/g,' ').trim())`);
  const linkedPlans = async () => {
    await wait(`!${by(hook('openspec-evidence-loading'))}`, 'the agents’ reports were read');
    return guest<string[]>(`return [...d.querySelectorAll('[data-testid^="openspec-linked-"]:not([data-testid$="-open"]):not([data-testid="openspec-linked-plans"])')].map(n=>n.innerText.replace(/\\s+/g,' ').trim())`);
  };

  // ============================== flow ==============================
  const FLOW_CASES: Case[] = [
    { placement: 'rail', width: 390, coarse: false },
    { placement: 'board', width: 1280, coarse: false },
    { placement: 'board-narrow', width: 375, coarse: true },
  ];
  WORKSPACE.projects = [{ id: 'sample', name: 'Sample', directory: main.realRoot }];
  WORKSPACE.worktrees = {};

  if (wants('flow') && !option('--case')) {
    const copy = {
      untested: {
        en: 'openspec 2.9.0 is not supported yet',
        ru: 'openspec 2.9.0 пока не поддерживается',
        'zh-CN': '暂不支持 openspec 2.9.0',
      },
      'version-mismatch': {
        en: 'openspec and its package give different version numbers',
        ru: 'openspec и его пакет указывают разные версии',
        'zh-CN': 'openspec 报告的版本与安装包中的版本不一致',
      },
      'untested-legacy': {
        en: 'this openspec version is not supported',
        ru: 'эта версия openspec не поддерживается',
        'zh-CN': '不支持此 openspec 版本',
      },
    } as const;
    const beforeErrors = c.errors.length;
    async function shot(name: string) {
      const image = await c.send('Page.captureScreenshot', { format: 'png' });
      writeFileSync(join(artifacts, `${name}.png`), Buffer.from(image.data, 'base64'));
    }
    async function checkVersionLines(expected: string, railShot?: string) {
      for (const where of ['stage', 'change']) {
        if (where === 'change') await openFromBoard('add-export');
        await wait(`(${by(hook(where === 'stage' ? 'tool-plans-corner-about' : 'openspec-change-corner-about'))}?.textContent||'').includes(${js(expected)})`, `localized reason on ${where}`);
        if (railShot !== undefined) {
          await exists(hook(where === 'stage' ? 'tool-plans-refresh' : 'openspec-change-refresh'));
          await shot(`${railShot}-${where}`);
        }
      }
    }
    for (const route of ['untested', 'version-mismatch', 'untested-legacy'] as const) {
      currentRoute = route;
      const name = route === 'untested' ? 'unsupported-version' : route === 'untested-legacy' ? 'unsupported-version-unknown' : route;
      for (const lang of ['en', 'ru', 'zh-CN'] as const) for (const theme of ['light', 'dark'] as const) {
        phase = `flow ${name} ${lang} ${theme}`;
        const options = { directory: main.realRoot, locale: lang, dark: theme === 'dark' };
        await fresh(FLOW_CASES[1]!, options);
        await openEntry();
        await checkVersionLines(copy[route][lang]);
        await shot(`${name}-${lang}-${theme}`);
        if (route === 'version-mismatch' && lang === 'ru') {
          await fresh(FLOW_CASES[0]!, options);
          await openEntry();
          await checkVersionLines(copy[route][lang], `${name}-rail-${lang}-${theme}`);
        }
        checks.push(`${phase}: stage and change explain the refusal`);
      }
    }
    assert.deepEqual(readRecords(world.untestedManifestRecord), [], 'an untested manifest never starts the command');
    assert.deepEqual(readRecords(world.mismatchRecord).map(record => record.argv), [COMMANDS.version()], 'a mismatch starts only the version check');
    phase = 'flow unsupported report narrow board';
    currentRoute = 'untested-report';
    await fresh(FLOW_CASES[2]!, { directory: main.realRoot });
    await openEntry();
    await checkVersionLines(copy.untested.en);
    assert.deepEqual(readRecords(world.untestedReportRecord).map(record => record.argv), [COMMANDS.version()], 'the untested report starts only the version check');
    assert.deepEqual(c.errors.slice(beforeErrors), [], 'no runtime exceptions or console errors in the unsupported-version cases');
    checks.push(`${phase}: stage and change name the untested release after one probe`);
  }

  if (wants('flow') && !option('--case')) {
    const copy = {
      en: ['the openspec version check failed', 'the reading is incomplete', 'Refresh'],
      ru: ['не удалось проверить версию openspec', 'данные прочитаны не полностью', 'Обновить'],
      'zh-CN': ['openspec 版本检查失败', '读取结果不完整', '刷新'],
    } as const;
    const beforeErrors = c.errors.length;
    for (const lang of ['en', 'ru', 'zh-CN'] as const) for (const theme of ['light', 'dark'] as const) {
      phase = `flow version check ${lang} ${theme}`;
      const shot = async (state: string) => {
        const image = await c.send('Page.captureScreenshot', { format: 'png' });
        writeFileSync(join(artifacts, `version-check-${state}-${lang}-${theme}.png`), Buffer.from(image.data, 'base64'));
      };
      currentRoute = 'version-failed';
      const options = { directory: main.realRoot, locale: lang, dark: theme === 'dark' };
      try {
        legacyVersionFailure = true;
        await fresh(FLOW_CASES[1]!, options);
        await openEntry();
        await exists(hook('openspec-failed'));
        assert.equal(await stageRoute(), '', `${phase}: nothing was read, so nothing is said of it`);
        await shot('before');
      } finally { legacyVersionFailure = false; }
      await fresh(FLOW_CASES[1]!, options);
      await openEntry();
      const [reason, coverage, refresh] = copy[lang];
      for (const where of ['stage', 'change']) {
        if (where === 'change') await openFromBoard('add-export');
        const corner = where === 'stage' ? 'tool-plans-corner' : 'openspec-change-corner';
        await wait(`(${by(hook(`${corner}-about`))}?.textContent||'').toLocaleLowerCase().includes(${js(reason.toLocaleLowerCase())})`, `the reason is behind the ⓘ on ${where}`);
        const line = (await about(corner)).toLocaleLowerCase();
        assert.ok(line.includes(reason.toLocaleLowerCase()) && line.includes(coverage.toLocaleLowerCase()), `${phase}: reason and coverage on ${where}: ${line}`);
        assert.equal(await present(`${hook(corner)} [data-unread]`), true, `${phase}: the ⓘ is marked, so it is seen that something is missing`);
        if (where === 'stage' || placement !== 'board') assert.equal(await guest<string | null>(`return ${by(hook(where === 'stage' ? 'tool-plans-refresh' : 'openspec-change-refresh'))}?.getAttribute('aria-label')??null`), refresh);
      }
      await shot('after');
      if (lang === 'en' && theme === 'light') {
        currentRoute = 'standin';
        for (const where of ['stage', 'change']) {
          const expected = `Read by openspec ${LATEST}`;
          if (where === 'change') await click(hook('openspec-change-refresh'), `(${by(hook('openspec-change-corner-about'))}?.textContent||'').includes(${js(expected)})`);
          else { await click(hook('tool-plans-refresh'), `(${by(hook('tool-plans-corner-about'))}?.textContent||'').includes(${js(expected)})&&${stageReady}`); assert.equal(await stageRoute(), expected); }
          assert.equal(await present(`${hook(where === 'stage' ? 'tool-plans-corner' : 'openspec-change-corner')} [data-unread]`), false, `${phase}: and the mark is gone`);
        }
      }
      checks.push(`${phase}: legacy refusal and limited reading, both route lines show the localized cause and Refresh`);
    }
    phase = 'flow version check narrow board';
    currentRoute = 'version-failed';
    await fresh(FLOW_CASES[2]!, { directory: main.realRoot, locale: 'ru', dark: true });
    await openEntry();
    await openFromBoard('add-export');
    await wait(`(${by(hook('openspec-change-corner-about'))}?.textContent||'').includes(${js(copy.ru[0])})`, 'the reason is behind the ⓘ');
    assert.equal(await guest<string>(`return ${by(hook('openspec-change-refresh'))}.getAttribute('aria-label')`), copy.ru[2]);
    assert.deepEqual(c.errors.slice(beforeErrors), [], 'no runtime exceptions or console errors in the version-check cases');
    checks.push(`${phase}: the reason and Refresh remain visible`);
  }

  if ((wants('flow') || wants('partial')) && !option('--case')) {
    for (const cs of FLOW_CASES.slice(0, 2)) {
      phase = `flow incomplete ${cs.placement}`;
      currentRoute = 'files';
      const theme = cs.placement === 'rail' ? 'dark' : 'light';
      const shot = async (state: string) => {
        const image = await c.send('Page.captureScreenshot', { format: 'png' });
        writeFileSync(join(artifacts, `${state}-${cs.placement}-${theme}.png`), Buffer.from(image.data, 'base64'));
      };
      try {
        partialChange = true;
        await fresh(cs, { directory: main.realRoot, dark: theme === 'dark' });
        await openEntry();
        const summary = await rowFor('add-export');
        await openFromBoard('add-export');
        await view('list');
        const shown = await listRows();
        assert.deepEqual(shown.map(row => row.trim().split(/(?=Review|Verify)/).at(-1)), ['Review export settings', 'Verify the exported results…']);
        const detail = await header();
        assert.match(detail.facts, /The list may be incomplete\./);
        assert.equal(await present(`${hook('openspec-change-corner')} [data-unread]`), true, `${phase}: and the ⓘ is marked`);
        assert.match(detail.facts, /In progress.*4\/4 artifacts.*2\/4 tasks/);
        assert.equal(detail.shown, '2/4');
        assert.match(summary.text, /^add-export 2\/4$/, 'the card and the open change show the same full count');
        assert.equal(await present(hook('openspec-draft-apply')), false);
        assert.equal(await present(hook('openspec-draft-archive')), true);
        assert.ok(await guest<boolean>(`return !!d.querySelector('[data-testid^="openspec-file-"] h3')`), 'the retained rows still name their source file');
        assert.equal((await agentLines()).length, 0);
        await shot('partial-list');
        await view('map');
        await exists(hook('openspec-map-unknown'));
        assert.equal(await text(hook('openspec-map-unknown')), 'This change is too large to draw on the Map. List shows its tasks.');
        assert.equal(await present('.ap-map-card'), false);
        await shot('partial-map');
        await view('history');
        await exists(hook('openspec-evidence-tasks-incomplete'));
        assert.match((await linkedPlans()).join(' '), /Export plan/);
        assert.match(await text(hook('openspec-unmatched-0')) ?? '', /A task the change does not have/);
        assert.equal(await present(hook('openspec-unmatched-1')), false);
        await shot('partial-history');
        checks.push(`${phase}: consistent full counts beside a bounded List, specific Map budget note, no Apply draft and no false mismatches in History`);
      } finally { partialChange = false; }
    }
  }
  if (wants('flow')) {
    for (const route of ['files', 'standin'] as const) for (const cs of FLOW_CASES) {
      const label = `${route === 'files' ? 'files' : 'command'} ${cs.placement} ${cs.width}`;
      phase = `flow ${label}`;
      if (option('--case') && !label.includes(option('--case')!)) continue;
      currentRoute = route;
      const before = world.invocations();
      await fresh(cs, { directory: main.realRoot });
      const entryAt = (await requests()).length;

      // The list: two changes at once, in stage order, each row its own stage and count, and the route proven by its words and by the stand-in.
      const ms = await openEntry();
      timings.push({ phase, stageBoardMs: ms });
      assert.deepEqual((await rows()).map((row) => row.text), ['add-export 2/4', 'outline-only Still being written', 'trim-notes 2/2'], `${phase}: what is under way first, what only has to be put away last`);
      assert.match((await rowFor('outline-only')).name, /Still being written, Planning/);
      assert.deepEqual([await present('.ap-tool-plans h3'), await present('.ap-tp-card-tool')], [false, false], `${phase}: one tool has no heading and is not named on its cards`);
      assert.equal(await stageRoute(), route === 'files' ? 'Files read directly, standard layout only' : `Read by openspec ${LATEST}`, `${phase}: how it was read`);
      assert.equal(world.invocations() > before, route === 'standin', `${phase}: the stand-in ${route === 'standin' ? 'ran' : 'did not run'}`);
      assert.equal(await present('.ap-tool-plans-column'), false, `${phase}: with nothing open the cards have the whole width`);
      assert.equal((await openspecRequests(entryAt)).every((q) => q.method === 'POST'), true);

      // Archived: closed until opened, then read once; the change with unfinished work says so, from its files on either route.
      await drawn();
      const beforeArchive = world.invocations();
      assert.equal(await present(hook('openspec-archived-more')), false);
      await click(FOLD_TOGGLE, `${by(FOLD)}?.open===true`);
      await wait(`d.querySelectorAll(${js(`${FOLD} ${ROW}`)}).length>=2`, 'archived rows');
      const archivedRows = await guest<string[]>(`return [...d.querySelectorAll(${js(`${FOLD} ${ROW}`)})].map(n=>n.innerText.replace(/\\s+/g,' ').trim())`);
      const retire = archivedRows.find((r) => r.includes('retire-old-format'))!, typo = archivedRows.find((r) => r.includes('fix-typo'))!;
      assert.match(retire, / 1\/3$/); assert.match(typo, /(\d+)\/\1$/);
      const listed = readRecords(world.standinRecord).slice(beforeArchive).map((r) => r.argv.join(' '));
      assert.ok(listed.every((a) => /^(store list|list)\b/.test(a)), `${phase}: the archived list asks only for lists: ${JSON.stringify(listed)}`);
      await drawn();
      const afterList = world.invocations();
      await openFromBoard('2026-01-10-retire-old-format');
      // The card's facts stand in until the change is read, and they cannot say yet how it was.
      await wait(`(${by(hook('openspec-change-corner-about'))}?.textContent||'').includes('iles read directly')`, 'the archived change is read');
      const archivedHeader = await header();
      assert.equal(archivedHeader.chip, 'Archived'); assert.equal(archivedHeader.shown, '1/3'); assert.match(archivedHeader.facts, /1\/3 tasks.*2 tasks unchecked/);
      // On the command route the archived entry says its files were read on purpose; the file route never tried the command.
      assert.ok(archivedHeader.facts.includes(route === 'standin' ? 'Archived change: its files read directly, standard layout only' : 'Files read directly, standard layout only'), archivedHeader.facts);
      assert.equal(await present(hook('openspec-draft-apply')) || await present(hook('openspec-draft-archive')), false, `${phase}: no Apply or Archive for an archived change`);
      await view('list');
      assert.equal((await listRows()).length, 3);
      assert.equal(world.invocations(), afterList, `${phase}: opening an archived change starts nothing`);

      // Two changes open one after the other, each with its own reading and its own agents.
      await backToList();
      await openFromBoard('add-export');
      await view('list');
      const first = await listRows();
      assert.equal(first.length, 4, `${phase}: add-export lists its four tasks ${JSON.stringify(first)}`);
      const open = await header();
      assert.match(open.facts, /In progress.*4\/4 artifacts.*2\/4 tasks/);
      assert.deepEqual([open.shown, open.chip], ['2/4', ''], `${phase}: the count and its bar say that it is under way`);
      await wait(`d.querySelectorAll('[data-testid="openspec-agent-line"]').length>=3`, 'the agents’ lines are painted');
      assert.ok((await agentLines()).length >= 3, `${phase}: the agents' lines under the matching tasks ${JSON.stringify(await agentLines())}`);
      await view('history');
      const exportPlans = await linkedPlans();
      assert.equal(exportPlans.length, 1); assert.match(exportPlans[0], /Export plan/);
      assert.match(await text(hook('openspec-unmatched')) ?? '', /A task the change does not have/, `${phase}: the unmatched report is kept apart`);
      await chooseChange('trim-notes');
      await view('list');
      assert.equal((await listRows()).length, 2);
      await view('history');
      const trimPlans = await linkedPlans();
      assert.equal(trimPlans.length, 1); assert.match(trimPlans[0], /Trim plan/);
      assert.doesNotMatch(trimPlans.join(' '), /Export plan/, `${phase}: each change sees only its own plan`);
      await chooseChange('add-export');
      await view('history');
      assert.match((await linkedPlans()).join(' '), /Export plan/);
      assert.doesNotMatch((await linkedPlans()).join(' '), /Trim plan/);

      // A plan finished and reopened: History stays on the right change.
      await chooseChange('trim-notes');
      await view('history');
      const stateBefore = (await linkedPlans())[0];
      plans.act('P-trim', { op: 'finish', outcome: 'finished' });
      await refreshChange();
      await wait(`d.querySelector('[data-testid="openspec-linked-0"]')?.innerText.replace(/\\s+/g,' ')!==${js(stateBefore)}`, 'the finished plan reads differently');
      const finished = (await linkedPlans())[0];
      assert.notEqual(finished, stateBefore);
      plans.act('P-trim', { op: 'revise', title: 'Trim plan', reopen: true });
      await refreshChange();
      await sleep(1500);
      await wait(`d.querySelector('[data-testid="openspec-linked-0"]')?.innerText.replace(/\\s+/g,' ')===${js(stateBefore)}`, 'the reopened plan reads as before');
      await chooseChange('add-export');
      await view('history');
      assert.doesNotMatch((await linkedPlans()).join(' '), /Trim plan/, `${phase}: the reopened plan did not move to another change`);
      // Leaving and coming back: the same plan under the same change.
      await leave();
      await openEntry();
      await openFromBoard('trim-notes');
      await view('history');
      assert.match((await linkedPlans()).join(' '), /Trim plan/);
      checks.push(`${phase}: the list, two changes, archived, reopening`);

      // A linked plan that has since been archived: Open plan shows it in Archived plans on the board. The rail lists only the
      // session's current plans, so it says why and keeps the reader in the change instead of closing it with nothing opened.
      plans.act('P-trim', { op: 'finish', outcome: 'finished' });
      plans.cleanup('P-trim', 'archive');
      await refreshChange();
      await wait(`d.querySelectorAll('[data-testid^="openspec-linked-"]').length>0`, 'the archived plan is still linked');
      assert.match((await linkedPlans()).join(' '), /Trim plan/, `${phase}: an archived plan stays linked`);
      // The surface's own list must have moved on first, as it does at its next poll: the plan is no longer one of its current plans.
      for (let i = 0; i < 3; i++) { await evaluate(`qa.tick(${js(surface)})`); await sleep(1200); }
      await click(hook('openspec-linked-0-open'));
      if (placement === 'rail') {
        await wait(`[...d.querySelectorAll('[role="status"]')].some(n=>/not among this session/.test(n.textContent||''))`, 'the rail says why the plan was not opened');
        assert.ok(await present(hook('openspec-change')), `${phase}: the rail stays in the change`);
        checks.push(`${phase}: Open plan on an archived plan stays in place and says why`);
      } else {
        await wait(`${by('[data-testid="cleanup-archived"] button')}?.getAttribute('aria-pressed')==='true'`, 'the board moved to Archived plans');
        await wait(`/Trim plan/.test(d.querySelector('[data-testid="plan-detail"]')?.innerText||'')`, 'the archived plan is shown');
        assert.equal(await present(hook('openspec-change')), false, `${phase}: OpenSpec was left once the plan was open`);
        assert.equal(await present(hook('tool-plans-list')), false);
        checks.push(`${phase}: Open plan on an archived plan shows it in Archived plans`);
      }
      plans.cleanup('P-trim', 'restore');
      plans.act('P-trim', { op: 'revise', title: 'Trim plan', reopen: true });

      // A plan the list does not hold, in the mode it is in: it is shown as the selection, and the narrow board (whose rows are
      // hidden) keeps a chooser that lists it and the other plans, so the reader can still pick another.
      if (placement !== 'rail') {
        await fresh(cs, { directory: main.realRoot });
        await openEntry();
        await openFromBoard('trim-notes');
        await view('history');
        await linkedPlans();
        hideFromList = 'P-trim';
        try {
          for (let i = 0; i < 3; i++) { await evaluate(`qa.tick(${js(surface)})`); await sleep(1200); }
          await click(hook('openspec-linked-0-open'));
          await wait(`/Trim plan/.test(d.querySelector('[data-testid="plan-detail"]')?.innerText||'')`, 'the plan outside the list is shown');
          assert.equal(await present(hook('openspec-change')), false, `${phase}: OpenSpec was left once the plan was open`);
          assert.equal(await guest<string>(`return d.querySelector('[data-testid="cleanup-visible"] button')?.getAttribute('aria-pressed')`), 'true', `${phase}: the mode is unchanged`);
          assert.equal(await guest<boolean>(`return !!d.querySelector('[data-testid="plan-row-P-trim"]')`), false, `${phase}: the list does not hold it`);
          const chooser = await guest<{ visible: boolean; label: string } | null>(`const n=d.querySelector('.ap-board-picker .oc-sdk-trigger');return n?{visible:!!n.offsetParent,label:n.getAttribute('aria-label')||''}:null`);
          if (placement === 'board-narrow') {
            assert.ok(chooser?.visible, `${phase}: the narrow board offers its chooser ${JSON.stringify(chooser)}`);
            assert.match(chooser!.label, /Trim plan/);
            assert.equal(await guest<boolean>(`const r=d.querySelector('[data-testid="board-project"]');return !r||getComputedStyle(r).display==='none'`), true, `${phase}: the rows are hidden, so the chooser is the way to another plan`);
            await click('.ap-board-picker .oc-sdk-trigger');
            await wait(`document.querySelectorAll('[role="option"]').length>1||d.querySelectorAll('[role="option"]').length>1`, 'the chooser lists the other plans');
          }
          checks.push(`${phase}: Open plan on a plan outside the list shows it and keeps the way to other plans`);
        } finally { hideFromList = null; }

        // The loaded list is empty altogether (a plan recorded since it was read, or an empty list adopted from cache): the plan
        // opened from the change is shown, not "No plans recorded here".
        await fresh(cs, { directory: main.realRoot });
        await openEntry();
        await openFromBoard('trim-notes');
        await view('history');
        await linkedPlans();
        hideFromList = EVERY_PLAN;
        try {
          for (let i = 0; i < 3; i++) { await evaluate(`qa.tick(${js(surface)})`); await sleep(1200); }
          await click(hook('openspec-linked-0-open'));
          await wait(`/Trim plan/.test(d.querySelector('[data-testid="plan-detail"]')?.innerText||'')`, 'the plan is shown although the list is empty');
          assert.equal(await present(hook('empty-state')), false, `${phase}: the empty state is not painted over the opened plan`);
          assert.equal(await present(hook('openspec-change')), false, `${phase}: OpenSpec was left once the plan was open`);
          checks.push(`${phase}: Open plan with an empty list shows the plan`);
        } finally { hideFromList = null; }
      }
    }

    // The same change name in two worktrees, an inserted task, a reload, and idle traffic with a change open and closed.
    const ALLOWED_IDLE = new Set(['GET /health', 'GET /v1/plans', 'GET /v1/plan', 'GET /v1/setup']);
    async function idleWindow(): Promise<string[]> {
      await sleep(1500);
      const mark = (await requests()).length;
      for (let i = 0; i < 3; i++) { await evaluate(`qa.tick(${js(surface)})`); await sleep(1200); }
      const seen = (await requests()).slice(mark).filter((q) => q.surface === surface);
      assert.equal(seen.filter((q) => q.path.startsWith('/v1/openspec/')).length, 0, `${phase}: an idle window reads no OpenSpec route`);
      assert.deepEqual(seen.map((q) => `${q.method} ${q.path}`).filter((s) => !ALLOWED_IDLE.has(s)), [], `${phase}: only the existing polling`);
      return [...new Set(seen.map((q) => `${q.method} ${q.path}`))].sort();
    }
    for (const route of ['files', 'standin'] as const) for (const cs of FLOW_CASES) {
      const label = `${route === 'files' ? 'files' : 'command'} ${cs.placement} ${cs.width}`;
      if (option('--case') && !label.includes(option('--case')!)) continue;
      currentRoute = route;

      phase = `worktrees ${label}`;
      // The host cannot list the worktrees of another project: that costs these folders nothing.
      WORKSPACE.projects = [{ id: 'sample', name: 'Tree A', directory: wtA.realRoot }, { id: 'broken', name: 'Broken', directory: '/fixture/broken' }];
      WORKSPACE.failed = ['broken'];
      WORKSPACE.worktrees = { sample: [{ directory: wtB.realRoot, name: 'Tree B', branch: 'tree-b', status: 'ready' }] };
      await fresh(cs, { directory: wtA.realRoot });
      const closed = await idleWindow();
      await openEntry();
      assert.match((await rowFor('add-export')).text, / 1\/2$/);
      await openFromBoard('add-export');
      await view('list');
      assert.equal((await listRows()).length, 2);
      await view('map');
      await exists(PART_CARD);
      const cardWords = () => guest<string[]>(`return [...d.querySelectorAll('.ap-map-card')].map(n=>n.innerText.replace(/\\s+/g,' ').trim())`);
      const wordsA = await cardWords();
      await guest(`${by(PART_CARD)}.click()`);
      await wait(`d.querySelectorAll('.ap-map-card[data-related]').length>0`, 'a selected card marks what it needs');
      const selectedA = await guest<number>(`return d.querySelectorAll('.ap-map-card[data-related]').length`);
      await view('history');
      assert.match((await linkedPlans()).join(' '), /Plan in tree A/);
      assert.doesNotMatch((await linkedPlans()).join(' '), /Plan in tree B/);
      const openA = await idleWindow();
      assert.deepEqual(openA.filter((s) => !closed.includes(s)), [], `${phase}: a change open adds no request kind to the idle window`);
      await backToList();
      await moveTo(wtB.realRoot, 'Tree B', 'Tree B');
      assert.match((await rowFor('add-export')).text, / 0\/1$/, `${phase}: the same name in another worktree is its own change`);
      await openFromBoard('add-export');
      await view('list');
      assert.equal((await listRows()).length, 1);
      await view('map');
      await exists(PART_CARD);
      assert.equal(await guest<number>(`return d.querySelectorAll('.ap-map-card[data-related]').length`), 0, `${phase}: the other worktree starts with nothing selected (the first had ${selectedA} marked)`);
      assert.notDeepEqual(await cardWords(), wordsA, `${phase}: the other worktree has its own artifacts`);
      await view('history');
      assert.match((await linkedPlans()).join(' '), /Plan in tree B/);
      assert.doesNotMatch((await linkedPlans()).join(' '), /Plan in tree A/);
      checks.push(`${phase}: same name in two worktrees`);

      phase = `inserted task ${label}`;
      WORKSPACE.failed = [];
      WORKSPACE.projects = [{ id: 'sample', name: 'Tree I', directory: inserted.realRoot }];
      WORKSPACE.worktrees = {};
      world.pinSet(inserted, 'insert-before');
      await fresh(cs, { directory: inserted.realRoot });
      await openEntry();
      await openFromBoard('add-export');
      await view('list'); await listRows();
      const taskBox = () => guest<{ text: string; agent: boolean }[]>(`return [...d.querySelectorAll('[data-testid^="openspec-task-"]')].map(n=>({text:n.querySelector('.ap-tick-text').innerText.replace(/\\s+/g,' ').trim(),agent:!!n.querySelector('[data-testid="openspec-agent-line"]')}))`);
      await wait(`d.querySelectorAll('[data-testid="openspec-agent-line"]').length===1`, 'the report attaches to its task');
      const beforeInsert = await taskBox();
      assert.equal(beforeInsert.length, 3);
      assert.deepEqual(beforeInsert.filter((t) => t.agent).map((t) => /Third step/.test(t.text)), [true]);
      const filesNow = join(inserted.root, 'openspec', 'changes', 'add-export', 'tasks.md');
      writeFileSync(filesNow, readFileSync(join(repoRoot, 'tests', 'fixtures', 'openspec', 'roots', 'insert-after', 'openspec', 'changes', 'add-export', 'tasks.md'), 'utf8'));
      world.pinSet(inserted, 'insert-after');
      await refreshChange();
      await wait(`d.querySelectorAll('[data-testid^="openspec-task-"]').length===4`, 'the inserted task is listed');
      const afterInsert = await taskBox();
      assert.deepEqual(afterInsert.filter((t) => t.agent).map((t) => /Third step/.test(t.text)), [true], `${phase}: the report stays on its own task, not on the inserted one`);
      assert.match(afterInsert[1].text, /Inserted step/); assert.equal(afterInsert[1].agent, false);
      assert.notEqual(afterInsert[3].text, beforeInsert[2].text, `${phase}: the numbers moved`);
      assert.match(afterInsert[3].text, /Third step/);
      writeFileSync(filesNow, readFileSync(join(repoRoot, 'tests', 'fixtures', 'openspec', 'roots', 'insert-before', 'openspec', 'changes', 'add-export', 'tasks.md'), 'utf8'));
      world.pinSet(inserted, 'insert-before');
      checks.push(`${phase}: task inserted before a checked task`);

      phase = `reload ${label}`;
      WORKSPACE.projects = [{ id: 'sample', name: 'Sample', directory: main.realRoot }];
      WORKSPACE.worktrees = {};
      await fresh(cs, { directory: main.realRoot });
      await openEntry();
      await openFromBoard('add-export');
      await view('list');
      const mark = (await requests()).length;
      await evaluate(`qa.reload(${js(surface)})`);
      await sleep(800);
      await exists(hook(placement === 'rail' ? 'more-trigger' : 'plans-switch-tool-plans'));
      await sleep(1500);
      assert.equal(await present(hook('tool-plans-list')) || await present(hook('openspec-change')), false, `${phase}: a reload ends the reading`);
      assert.equal((await openspecRequests(mark)).length, 0, `${phase}: nothing is read until the entry is chosen`);
      const stored = await evaluate<string>(`JSON.stringify(qa.storageLog.filter(l=>l.op==='set'))`);
      assert.doesNotMatch(stored, /openspec/i, `${phase}: nothing about OpenSpec is stored on the device`);
      await openEntry();
      await openFromBoard('add-export');
      assert.ok(await present(hook('openspec-map')), `${phase}: a change opens in Map again`);
      await idleWindow();
      checks.push(`${phase}: reload`);
    }
  }

  // ============================== fit ==============================
  // Everything the readers see is measured: no box leaves the frame, no text is cut inside its own box (one shortened on purpose has the whole of it in its tooltip), no page-wide sideways scroll.
  const fitOf = (selector: string, inside = true) => guest<{ page: boolean; clipped: string[] }>(`const out=[],vw=w.innerWidth;
    for(const n of d.querySelectorAll(${js(selector)})){const r=n.getBoundingClientRect();if(r.width<=1||r.height<=1)continue;const cs=w.getComputedStyle(n);if(cs.visibility==='hidden'||cs.display==='none')continue;
      const id=String(n.dataset.testid||n.className||n.tagName).slice(0,48);
      if(${inside}&&(r.right>vw+1||r.left<-1))out.push(id+' outside '+Math.round(r.left)+'..'+Math.round(r.right)+' of '+vw);
      if(/(hidden|clip)/.test(cs.overflowX)&&n.clientWidth>0&&n.scrollWidth>n.clientWidth+1&&cs.textOverflow!=='ellipsis')out.push(id+' cut '+n.scrollWidth+'>'+n.clientWidth);
      if(n.clientHeight>0&&n.scrollHeight>n.clientHeight+1&&/(hidden|clip)/.test(cs.overflowY)&&!(cs.webkitLineClamp!=='none'&&n.closest('[title]')))out.push(id+' cut-y '+n.scrollHeight+'>'+n.clientHeight)}
    return {page:d.documentElement.scrollWidth<=vw+1&&d.body.scrollWidth<=vw+1,clipped:out}`);
  const linesOf = (selector: string) => guest<number[]>(`return [...d.querySelectorAll(${js(selector)})].filter(n=>n.getClientRects().length).map(n=>{const tops=new Set(),walk=d.createTreeWalker(n,4);for(let t=walk.nextNode();t;t=walk.nextNode()){const r=d.createRange();r.selectNodeContents(t);for(const q of r.getClientRects())if(q.width>0)tops.add(Math.round(q.top))}return tops.size})`);
  const viewButtons = '[data-testid="plan-view"] button';
  async function viewLabelsFit(selected: string) {
    assert.deepEqual(await linesOf(viewButtons), [1, 1, 1, 1], `${phase}: all view labels stay on one line with ${selected} selected`);
    const clipped = await guest<string[]>(`return [...d.querySelectorAll(${js(viewButtons)})].filter(b=>{
      const box=b.getBoundingClientRect(),range=d.createRange();range.selectNodeContents(b);
      return box.left<-1||box.right>w.innerWidth+1||[...range.getClientRects()].some(r=>r.width>0&&(r.left<box.left-1||r.right>box.right+1));
    }).map(b=>b.textContent)`);
    assert.deepEqual(clipped, [], `${phase}: view labels fit their buttons with ${selected} selected`);
  }
  const STAGE_SELECTORS = '[data-testid="tool-plans-list"], [data-testid="tool-plans-list"] *';
  const HEADER_SELECTORS = '[data-testid="openspec-change-header"], [data-testid="openspec-change-header"] *, [data-testid="plan-view-row"], [data-testid="plan-view-row"] *, [data-testid="openspec-drafts-change"] *';
  const settled = async () => { await wait(`!${by(hook('openspec-change-loading'))}`, 'the change was read'); await sleep(250); };

  /** The words of the OpenSpec parts of the page that belong to the extension: no document body, and the reader's own names are passed as literals. */
  const wordsShown = () => guest<string>(`const root=d.querySelector('[data-testid="tool-plans-list"],[data-testid="openspec-change"],[data-testid="surface-panel-tool-plans"]')||d.body;
    const skip=[...root.querySelectorAll('[data-testid="openspec-document-body"]')];const parts=[];const walk=d.createTreeWalker(root,4);
    for(let t=walk.nextNode();t;t=walk.nextNode())if(!skip.some(s=>s.contains(t)))parts.push(t.textContent);
    return parts.join(' ')`);
  const literalsOf = (): string[] => {
    const out = new Set<string>(['openspec', 'OpenSpec', 'tasks.md', 'proposal.md', 'design.md', 'Notes_Cleanup']);
    for (const root of [main, wtA, wtB, inserted, longNames, custom]) {
      for (const name of [...changeNames(root.root), ...archivedNames(root.root)]) {
        out.add(name);
        const tasks = join(root.root, 'openspec', 'changes', name, 'tasks.md');
        if (existsSync(tasks)) for (const line of readFileSync(tasks, 'utf8').split('\n')) { const m = line.match(/^\s*- \[[ xX]\] (?:\d+(?:\.\d+)* )?(.*)$/); if (m) out.add(m[1]); else if (line.startsWith('## ')) out.add(line.slice(3)); }
      }
    }
    for (const m of readFileSync(join(custom.root, 'openspec', 'schemas', 'notes-flow', 'schema.yaml'), 'utf8').matchAll(/- id: (\S+)/g)) out.add(m[1]);
    for (const title of ['Export plan', 'Trim plan', 'Plan in tree A', 'Plan in tree B', 'Plan with a moving task', 'Add the export command', 'Write the output file', 'Report errors', 'A task the change does not have', 'Sample', 'Tree long', 'Tree custom', 'Tree A', 'Tree B']) out.add(title);
    return [...out];
  };
  const copyChecked: string[] = [];
  async function copyScan(what: string) {
    const found = internalCopy(await wordsShown(), literalsOf());
    assert.deepEqual(found, [], `${phase}: plain wording in ${what}`);
    copyChecked.push(`${phase} ${what}`);
  }

  const FIT_CASES: Case[] = [
    { placement: 'rail', width: 390, coarse: false }, { placement: 'rail', width: 375, coarse: true },
    { placement: 'rail', width: 320, coarse: false }, { placement: 'rail', width: 320, coarse: true },
    { placement: 'board', width: 1280, coarse: false }, { placement: 'board-narrow', width: 390, coarse: true },
    { placement: 'board-narrow', width: 375, coarse: true }, { placement: 'board-narrow', width: 320, coarse: true },
  ];
  /** Interactive parts that a coarse pointer must be able to hit: 44 CSS pixels each way. */
  const targetsOf = () => guest<{ id: string; w: number; h: number }[]>(`const sel='button,summary,a[href],select,[role="button"],[role="combobox"],input:not([disabled]):not([type="hidden"])';
    return [...d.querySelectorAll('[data-testid="surface-panel-tool-plans"] :is('+sel+'),[data-testid="tool-plans-listing"] :is('+sel+'),[data-testid="openspec-change"] :is('+sel+')')]
      .filter(n=>n.getClientRects().length&&!n.closest('[hidden]')&&!n.closest('[data-testid^="map-"]:not([data-testid="map-toolbar"]):not([data-testid^="map-zoom"]):not([data-testid="map-fit-all"]):not([data-testid="map-focus-current"]):not([data-testid="map-help"])')&&!n.closest('.ap-map-viewport'))
      .map(n=>{const r=n.getBoundingClientRect();return {id:(n.closest('[data-testid]')?.dataset.testid||n.tagName)+(n.textContent?':'+n.textContent.trim().slice(0,20):''),w:Math.round(r.width),h:Math.round(r.height)}})`);

  // ============================== switch ==============================
  // Between a plan and the change it follows: one control in one place, there and back, with the focus on it.
  if (only === 'switch') {
    const segment = (id: 'plan' | 'openspec') => `${hook(`reading-switch-${id}`)} button`;
    const pressed = (id: 'plan' | 'openspec') => `${by(segment(id))}?.getAttribute('aria-pressed')==='true'`;
    const focused = (id: 'plan' | 'openspec') => `d.activeElement===${by(segment(id))}`;
    /** The switch's own box: whole, inside the frame, and as large as a finger needs where one is used. */
    const fits = async (where: string) => {
      const box = await guest<{ left: number; right: number; width: number; height: number; page: number; scroll: number; cut: boolean }>(`const n=${by(hook('reading-switch'))},r=n.getBoundingClientRect(),b=[...n.querySelectorAll('button')];
        return {left:r.left,right:r.right,width:Math.min(...b.map(x=>x.getBoundingClientRect().width)),height:Math.min(...b.map(x=>x.getBoundingClientRect().height)),page:d.documentElement.clientWidth,scroll:d.documentElement.scrollWidth,cut:b.some(x=>x.scrollWidth>x.clientWidth+1)}`);
      assert.ok(box.left >= 0 && box.right <= box.page && box.scroll <= box.page && !box.cut, `${phase}: ${where} ${JSON.stringify(box)}`);
      if (touch) assert.ok(box.width >= 44 && box.height >= 44, `${phase}: ${where} touch ${JSON.stringify(box)}`);
    };
    const shot = async (state: string) => {
      const image = await c.send('Page.captureScreenshot', { format: 'png' });
      writeFileSync(join(artifacts, `switch-${state}.png`), Buffer.from(image.data, 'base64'));
    };
    const showPlan = async (id: string, title: string) => {
      if (placement === 'rail') { if (!(await text(hook('plan-selector')))?.includes(title)) await pick(hook('plan-selector'), title); }
      else if (placement === 'board') await click(hook(`plan-row-${id}`));
      else await pick(hook('plan-selector'), title);
      await wait(`(${by(hook('plan-title'))}?.textContent||'')===${js(title)}`, `${title} is shown`);
    };
    const SWITCH_CASES: (Case & { route: 'files' | 'standin'; locale: Locale; dark: boolean })[] = [
      { placement: 'rail', width: 390, coarse: false, route: 'files', locale: 'en', dark: true },
      { placement: 'rail', width: 280, coarse: false, route: 'standin', locale: 'ru', dark: false },
      { placement: 'rail', width: 375, coarse: true, route: 'files', locale: 'zh-CN', dark: true },
      { placement: 'board', width: 1280, coarse: false, route: 'standin', locale: 'en', dark: true },
      { placement: 'board-narrow', width: 375, coarse: true, route: 'files', locale: 'ru', dark: false },
    ];
    for (const cs of SWITCH_CASES) {
      const label = `${cs.placement}-${cs.width}-${cs.locale}`;
      phase = `switch ${label}`;
      currentRoute = cs.route;
      await fresh(cs, { directory: main.realRoot, locale: cs.locale, dark: cs.dark });
      await showPlan('P-trim', 'Trim plan');
      await exists(hook('reading-switch'));
      assert.equal(await guest<boolean>(`return ${pressed('plan')}`), true);
      await fits('plan');
      await shot(`${label}-plan`);

      await click(segment('openspec'));
      await exists(hook('openspec-change'));
      await wait(`!${by(hook('openspec-change-loading'))}&&(${by(hook('openspec-change-name'))}?.textContent||'')==='trim-notes'`, 'the plan\'s own change is open');
      assert.equal(await guest<boolean>(`return ${pressed('openspec')}`), true);
      await wait(focused('openspec'), 'focus stays on the switch');
      await exists(hook('openspec-map'));
      for (const bad of ['openspec-change-failed', 'openspec-map-unknown', 'openspec-failed']) assert.equal(await present(hook(bad)), false, `${phase}: ${bad}`);
      if (placement === 'board') await wait(stageReady, 'the list beside it was read');
      else await exists(hook('tool-plans-all'));
      await fits('change');
      // One reading at a time: the plan's state, count and bar are gone, and on the rail its title, whose line the switch takes.
      for (const id of ['state-word', 'plan-progress']) assert.equal(await present(hook(id)), false, `${phase}: ${id} does not stand over the change`);
      if (placement === 'rail') {
        assert.equal(await present(hook('plan-title')), false, `${phase}: the plan's title does not stand over the change`);
        const line = await guest<{ apart: number; gap: number }>(`const at=${by(hook('reading-switch'))}.getBoundingClientRect(),more=${by(hook('more-trigger'))}.getBoundingClientRect(),head=${by(hook('openspec-change-name'))}.getBoundingClientRect();return {apart:Math.abs((at.top+at.bottom)-(more.top+more.bottom))/2,gap:head.top-Math.max(at.bottom,more.bottom)}`);
        assert.ok(line.apart <= 2 && line.gap >= 0 && line.gap <= 40, `${phase}: the switch, More and then the change, without an empty line ${JSON.stringify(line)}`);
      }
      await shot(`${label}-change`);

      await click(segment('plan'));
      await gone(hook('openspec-change'));
      assert.equal(await text(hook('plan-title')) !== null, true);
      assert.equal(await guest<string>(`return ${by(hook('plan-title'))}.textContent`), 'Trim plan', `${phase}: the same plan`);
      await wait(`${pressed('plan')}&&${focused('plan')}`, 'the plan is back, with focus on the switch');
      assert.equal(await present(hook('state-word')), true, `${phase}: and says its state`);
      checks.push(`${phase}: to the plan's change and back`);
    }

    // The change was archived after the plan's last report: it is found under its new name, and the plan is untouched.
    phase = 'switch archived since';
    currentRoute = 'files';
    const from = join(main.root, 'openspec', 'changes', 'trim-notes'), to = join(main.root, 'openspec', 'changes', 'archive', '2026-02-03-trim-notes');
    renameSync(from, to);
    try {
      await fresh(SWITCH_CASES[0]!, { directory: main.realRoot });
      await showPlan('P-trim', 'Trim plan');
      await click(segment('openspec'));
      await wait(`(${by(hook('openspec-change-name'))}?.textContent||'')==='2026-02-03-trim-notes'`, 'the archived change is open');
      checks.push(`${phase}: found in the archive`);
      renameSync(to, join(main.root, 'gone'));
      await fresh(SWITCH_CASES[3]!, { directory: main.realRoot });
      await showPlan('P-trim', 'Trim plan');
      await click(segment('openspec'));
      await wait(`[...d.querySelectorAll('[role="status"]')].some(n=>/no longer in the project/.test(n.textContent||''))`, 'the reader is told');
      assert.equal(await guest<string>(`return ${by(hook('plan-title'))}.textContent`), 'Trim plan', `${phase}: the plan stays`);
      checks.push(`${phase}: a change that is gone is said, and the plan stays`);
    } finally { renameSync(existsSync(to) ? to : join(main.root, 'gone'), from); }
    assert.deepEqual(c.errors, [], 'no browser errors during the switch checks');
  }

  if (wants('fit')) {
    const fitGroup: Record<string, unknown> = {};
    WORKSPACE.projects = [{ id: 'sample', name: 'Tree long', directory: longNames.realRoot }];
    WORKSPACE.worktrees = { sample: [{ directory: custom.realRoot, name: 'Tree custom', branch: 'tree-custom', status: 'ready' }] };
    for (const cs of FIT_CASES) for (const loc of ['en', 'ru', 'zh-CN'] as const) {
      phase = `fit ${cs.placement} ${cs.width}${cs.coarse ? ' touch' : ''} ${loc}`;
      if (option('--case') && !phase.includes(option('--case')!)) continue;
      currentRoute = 'files';
      const checkFilterFocus = cs.placement === 'rail' && cs.width === 390 && loc === 'en';
      await fresh(cs, { directory: longNames.realRoot, locale: loc, ...(checkFilterFocus ? { session: null } : {}) });
      await openEntry();
      // The list: long names, Archived closed then opened.
      assert.deepEqual(await fitOf(STAGE_SELECTORS), { page: true, clipped: [] }, `${phase}: the list fits`);
      await copyScan('the list');
      await click(FOLD_TOGGLE, `${by(FOLD)}?.open===true`);
      await wait(`d.querySelectorAll(${js(`${FOLD} ${ROW}`)}).length>=2`, 'archived rows');
      assert.deepEqual(await fitOf(STAGE_SELECTORS), { page: true, clipped: [] }, `${phase}: the list with Archived fits`);
      await copyScan('the list with Archived');
      const rowHeights = await guest<number[]>(`return [...d.querySelectorAll(${js(ROW)})].map(n=>Math.round(n.getBoundingClientRect().height))`);
      // A header: the long name is cut for the eye and whole in the tooltip and the accessible name.
      await openFromBoard(LONG_CHANGES[0]);
      await settled();
      // The highlight of a row reaches past its text: the wide board's column, which scrolls, must not cut it.
      if (cs.placement === 'board') assert.deepEqual(await fitOf(STAGE_SELECTORS), { page: true, clipped: [] }, `${phase}: the cards beside the plan fit`);
      if (cs.placement === 'board') assert.deepEqual(await guest<string[]>(`const z=n=>n.getBoundingClientRect(),c=d.querySelector('.ap-tool-plans-column'),b=z(c);return [...d.querySelectorAll(${js(ROW)})].filter(n=>z(n).left<b.left-.5||z(n).right>b.left+c.clientWidth+.5).map(n=>n.textContent.slice(0,40))`), [], `${phase}: a row's highlight is whole`);
      const headerFit = await fitOf(HEADER_SELECTORS);
      assert.deepEqual(headerFit, { page: true, clipped: [] }, `${phase}: header fits`);
      await copyScan('the header');
      const title = await guest<string>(`return ${by(hook('openspec-change-name'))}.title||${by(hook('openspec-change-name'))}.innerText`);
      assert.ok(title.includes(LONG_CHANGES[0]), `${phase}: the whole name is in the tooltip or accessible name: ${title}`);
      await view('list'); await listRows();
      if (checkFilterFocus) {
        const filter = by(hook('list-filter-unfinished'));
        await guest(`${filter}.focus()`);
        await press('Enter');
        await wait(`${filter}?.getAttribute('aria-pressed')==='true'`, 'Unfinished toggled by keyboard');
        assert.ok(await guest(`return d.hasFocus() && d.activeElement === ${filter}`), 'OpenSpec List keeps focus on Unfinished without a plan in scope');
        await press('Enter');
        await wait(`${filter}?.getAttribute('aria-pressed')==='false'`, 'Unfinished toggled off');
      }
      await viewLabelsFit('List');
      assert.deepEqual(await fitOf('[data-testid="openspec-list"], [data-testid="openspec-list"] *'), { page: true, clipped: [] }, `${phase}: List fits`);
      await copyScan('List');
      await view('history'); await linkedPlans();
      await viewLabelsFit('History');
      assert.deepEqual(await fitOf('[data-testid="openspec-history"], [data-testid="openspec-history"] *'), { page: true, clipped: [] }, `${phase}: History fits`);
      await copyScan('History');
      await view('document');
      await wait(`!!${by(hook('tool-document-sheet'))}||!!${by(hook('openspec-document-body'))}||!!${by(hook('openspec-document-state'))}||!!${by(hook('openspec-document-failed'))}`, 'a document is shown');
      if (cs.placement === 'rail' && cs.width === 320 && !cs.coarse) {
        const png = await c.send('Page.captureScreenshot', { format: 'png' });
        writeFileSync(join(artifacts, `document-switch-${loc}.png`), Buffer.from(png.data, 'base64'));
      }
      await viewLabelsFit('Document');
      assert.deepEqual(await fitOf('[data-testid="openspec-document"] :not([data-testid="openspec-document-body"]):not([data-testid="openspec-document-body"] *):not(.ap-tp-page-row *):not(.ap-tp-page-rail *)'), { page: true, clipped: [] }, `${phase}: Document fits`);
      await copyScan('Document');

      // Map: long artifact names on a worktree read through the command (a custom schema), cards keep their text inside.
      currentRoute = 'standin';
      await backToList();
      await moveTo(custom.realRoot, 'Tree custom', 'Tree custom');
      await openFromBoard('add-export');
      await settled();
      await view('map');
      await exists(PART_CARD);
      await viewLabelsFit('Map');
      if (cs.placement === 'board' && loc === 'en') {
        const size = await guest<{ width: number; height: number; content: number; page: number; frame: number }>(`
          const region = ${by(hook('map-region'))}, viewport = ${by(hook('map-viewport'))};
          const cards = [...region.querySelectorAll('.ap-map-card')].map(card => card.getBoundingClientRect()), box = viewport.getBoundingClientRect();
          return { width: region.clientWidth, height: box.height, content: Math.max(...cards.map(r => r.bottom)) - Math.min(...cards.map(r => r.top)), page: d.scrollingElement.scrollHeight, frame: w.innerHeight };
        `);
        console.log('wide change map', JSON.stringify(size));
        assert.ok(size.width >= 760 && size.height >= Math.max(278, Math.min(size.content, 400)), `${phase}: wide change map takes the height that is left ${JSON.stringify(size)}`);
      }
      const mapHeader = await fitOf(HEADER_SELECTORS);
      assert.deepEqual(mapHeader, { page: true, clipped: [] }, `${phase}: header over a long-named change fits`);
      const cards = await fitOf('.ap-map-card, .ap-map-card *', false);
      assert.deepEqual(cards, { page: true, clipped: [] }, `${phase}: Map cards keep their text`);
      // Lines the reader sees: the title is shortened after the second, with the whole of it on hover and in the card's name.
      const titleLines = await guest<number[]>(`return [...d.querySelectorAll('.ap-map-card-title')].map(n => { const s = w.getComputedStyle(n); return Math.round((n.clientHeight - parseFloat(s.paddingTop)) / parseFloat(s.lineHeight)); })`);
      assert.ok(titleLines.length === await guest<number>(`return d.querySelectorAll('.ap-map-card').length`) && titleLines.length > 4 && titleLines.every((n) => n >= 1 && n <= 2), `${phase}: card titles on at most two lines ${JSON.stringify(titleLines)}`);
      assert.deepEqual(await fitOf('[data-testid="map-toolbar"], [data-testid="map-toolbar"] *, [data-testid="tool-plan-strip"], [data-testid="tool-plan-strip"] :not(.ap-tp-page-row *)'), { page: true, clipped: [] }, `${phase}: Map toolbar and what stands under the map fit`);
      await copyScan('Map');
      if (cs.coarse) {
        assert.deepEqual((await targetsOf()).filter((t) => t.w < 44 || t.h < 44), [], `${phase}: coarse-pointer targets of 44 px or more`);
      }
      measurements.push({ phase, rowHeights, titleLines, header: headerFit.clipped.length, cards: cards.clipped.length });
      checks.push(`${phase}: fit`);
    }

    // Keyboard order and accessible names, and the colour and motion settings, on the corpus through the command.
    WORKSPACE.projects = [{ id: 'sample', name: 'Sample', directory: main.realRoot }];
    WORKSPACE.worktrees = {};
    const focusOrder = async (start: string, steps: number) => {
      await guest(`${by(start)}.focus()`);
      const seen: string[] = [];
      for (let i = 0; i < steps; i++) {
        await press('Tab');
        seen.push(await guest<string>(`const a=d.activeElement;const h=a?.closest('[data-testid]');return a&&a!==d.body?(h?.dataset.testid||a.tagName)+(h?.dataset.testid==='tool-plans-row'?':'+a.innerText.trim().split('\\n')[0]:''):'body'`));
      }
      return seen;
    };
    const axNames = async () => {
      const frames = await c.send('Page.getFrameTree');
      const frameId = frames.frameTree.childFrames.find((entry: { frame: { url: string; id: string } }) => entry.frame.url.endsWith(`/ui/${surface}/index.html`)).frame.id;
      const nodes = (await c.send('Accessibility.getFullAXTree', { frameId })).nodes as { ignored?: boolean; role?: { value: string }; name?: { value: string } }[];
      const named = nodes.filter((n) => !n.ignored).map((n) => ({ role: n.role?.value ?? '', name: String(n.name?.value ?? '') }));
      // A drawn separator is decoration: it is never part of a control's name.
      assert.deepEqual(named.filter((n) => NAMED.has(n.role) && /^\s*[·•]/.test(n.name)), [], `${phase}: no control's name starts with a drawn separator`);
      return named;
    };
    const NAMED = new Set(['button', 'link', 'combobox', 'checkbox', 'textbox', 'listbox', 'switch', 'tab', 'menuitem', 'menuitemcheckbox', 'menuitemradio']);
    for (const cs of FLOW_CASES) {
      phase = `keyboard ${cs.placement} ${cs.width}`;
      if (option('--case') && !phase.includes(option('--case')!)) continue;
      currentRoute = 'standin';
      await fresh(cs, { directory: main.realRoot });
      await openEntry();
      // The list: how it was read and Refresh, a card for each change, the drafts for a new one, then the finished ones.
      const stageOrder = await focusOrder(`${hook(placement === 'rail' ? 'reading-switch-tool-plans' : 'plans-switch-tool-plans')} button`, placement === 'rail' ? 9 : 8);
      const expectedStage = ['info-trigger', 'tool-plans-refresh', ...(placement === 'rail' ? ['more-trigger'] : []), 'tool-plans-row:add-export', 'tool-plans-row:outline-only', 'tool-plans-row:trim-notes', 'openspec-draft-explore', 'openspec-draft-propose', 'tool-plans-fold-toggle'];
      assert.deepEqual(stageOrder, expectedStage, `${phase}: list order ${JSON.stringify(stageOrder)}`);
      let names = await axNames();
      for (const [role, pattern] of [['button', /^Explore an idea$/], ['button', /^Propose a change$/], ['button', /^Refresh$/], ['button', /^add-export\. 2 of 4 done, In progress/], ['button', /^outline-only\. .*Planning/], ['button', /^Plan$/]] as const) {
        assert.ok(names.some((n) => n.role === role && pattern.test(n.name.replace(/\s+/g, ' '))), `${phase}: a ${role} named ${pattern} in ${JSON.stringify(names.filter((n) => n.role === 'button').map((n) => n.name))}`);
      }
      assert.deepEqual(names.filter((n) => NAMED.has(n.role) && n.name.trim() === ''), [], `${phase}: every control has a name`);
      // Change: the way back, Continue in chat, Archive, the corner and the view switch, in that order, then Map.
      await openFromBoard('add-export');
      await settled();
      await exists(PART_CARD);
      const start = `${hook(placement === 'rail' ? 'reading-switch-tool-plans' : 'plans-switch-tool-plans')} button`;
      const changeOrder = await focusOrder(start, placement === 'board' ? 20 : 14);
      const at = (id: string) => changeOrder.findIndex((s) => s === id || s.startsWith(`${id}:`));
      const sequence = ['tool-plans-all', 'openspec-draft-apply', 'openspec-draft-archive', 'openspec-change-refresh', 'plan-view-map', 'plan-view-list', 'plan-view-document', 'plan-view-history'];
      const indexes = sequence.map(at);
      assert.ok(indexes.every((v, i) => v >= 0 && (i === 0 || v > indexes[i - 1])), `${phase}: change order ${JSON.stringify(changeOrder)} → ${JSON.stringify(indexes)}`);
      names = await axNames();
      for (const [role, pattern] of [['button', /^Continue in chat$/], ['button', /^Archive$/], ['button', /^Map$/], ['button', /^History$/], ['button', /^Proposal\. Written/], ['button', /\. 0 of 1 done\.|\. \d of \d done\./], ['button', /^All project plans$/]] as const) {
        assert.ok(names.some((n) => n.role === role && pattern.test(n.name.replace(/\s+/g, ' '))), `${phase}: a ${role} named ${pattern} in ${JSON.stringify(names.filter((n) => n.role === 'button').map((n) => n.name))}`);
      }
      assert.deepEqual(names.filter((n) => NAMED.has(n.role) && n.name.trim() === ''), [], `${phase}: every control of a change has a name`);
      checks.push(`${phase}: keyboard order and names`);
    }

    // Forced colours and reduced motion.
    for (const cs of FLOW_CASES.filter((entry) => entry.placement !== 'board-narrow')) {
      phase = `colours and motion ${cs.placement} ${cs.width}`;
      if (option('--case') && !phase.includes(option('--case')!)) continue;
      currentRoute = 'standin';
      await fresh(cs, { directory: main.realRoot });
      await c.send('Emulation.setEmulatedMedia', { features: [{ name: 'forced-colors', value: 'active' }, { name: 'prefers-reduced-motion', value: 'reduce' }] });
      try {
        await openEntry();
        await openFromBoard('add-export');
        await settled();
        const media = await guest<{ forced: boolean; reduced: boolean }>(`return {forced:w.matchMedia('(forced-colors: active)').matches,reduced:w.matchMedia('(prefers-reduced-motion: reduce)').matches}`);
        assert.deepEqual(media, { forced: true, reduced: true });
        const look = await guest<any>(`const cs=n=>w.getComputedStyle(n);const blocks=[...d.querySelectorAll('[data-testid="openspec-change-header"] .ap-blocks>i')];const card=d.querySelector('.ap-map-card[data-card="part"]');
          return {bar:[...new Set(blocks.map(n=>[cs(n).borderTopStyle,cs(n).borderTopWidth,cs(n).backgroundColor].join(' ')))],card:{style:cs(card).borderTopStyle,width:parseFloat(cs(card).borderTopWidth)},
            running:d.getAnimations().filter(a=>a.playState==='running').length,
            durations:[...d.querySelectorAll('[data-testid="openspec-change"] button,[data-testid="surface-panel-tool-plans"] button,.ap-map-card')].map(n=>cs(n).transitionDuration+'/'+cs(n).animationName).filter((v,i,a)=>a.indexOf(v)===i)}`);
        assert.equal(look.bar.length, 2, `${phase}: done and open blocks differ in forced colours ${JSON.stringify(look)}`);
        assert.ok(look.card.style !== 'none' && look.card.width >= 1, `${phase}: a Map card keeps a border in forced colours ${JSON.stringify(look)}`);
        assert.equal(look.running, 0, `${phase}: nothing animates with reduced motion`);
        assert.ok(look.durations.every((v: string) => /^0s\/none$/.test(v)), `${phase}: no transition or animation ${JSON.stringify(look.durations)}`);
        // The change in focus is visible: Tab to a stage row on the board that shows one, and a card by keyboard.
        await guest(`${by(PART_CARD)}.focus()`);
        const ring = await guest<{ style: string; width: number }>(`const n=${by(PART_CARD)};const s=w.getComputedStyle(n);return {style:s.outlineStyle,width:parseFloat(s.outlineWidth)}`);
        assert.ok(ring.style !== 'none' || ring.width > 0, `${phase}: the focused card has an outline ${JSON.stringify(ring)}`);
        if (cs.placement === 'board') {
          const current = await guest<{ style: string; width: number }>(`const n=d.querySelector('[data-testid="tool-plans-row"][aria-current="true"]');const s=w.getComputedStyle(n);return {style:s.outlineStyle,width:parseFloat(s.outlineWidth)}`);
          assert.ok(current.style !== 'none' && current.width >= 2, `${phase}: the open change keeps a visible mark ${JSON.stringify(current)}`);
        }
        measurements.push({ phase, look });
        checks.push(`${phase}: forced colours, reduced motion`);
      } finally {
        await c.send('Emulation.setEmulatedMedia', { features: [{ name: 'forced-colors', value: 'none' }, { name: 'prefers-reduced-motion', value: 'no-preference' }] });
      }
    }
  }

  // ============================== rehearsal ==============================
  // Try again on a refused part, by keyboard: focus stays with that part while it is read, returns to the retry when the
  // read is refused again, and goes on to the part's heading, said once, when it succeeds.
  if (wants('retries') && !option('--case')) {
    WORKSPACE.projects = [{ id: 'sample', name: 'Sample', directory: main.realRoot }];
    WORKSPACE.worktrees = {};
    const change = async (view_?: 'map' | 'list' | 'document' | 'history') => { await openEntry(); await openFromBoard('add-export'); if (view_) await view(view_); };
    const PARTS: { id: string; retry: string; resting: string; heading: string | null; matches: (path: string, body: string) => boolean; open: () => Promise<unknown>; before?: () => Promise<unknown>; paged?: boolean }[] = [
      { id: 'more', retry: 'openspec-more-retry', resting: 'state-loading', heading: null, paged: true, matches: (path, body) => path === '/v1/openspec/changes' && /"cursor"/.test(body) && !/"archived":true/.test(body),
        open: async () => { await openEntry(); await click(`${hook('openspec-more')} button`); } },
      { id: 'archived more', retry: 'openspec-archived-more-retry', resting: 'state-loading', heading: 'tool-plans-fold-toggle', paged: true, matches: (path, body) => path === '/v1/openspec/changes' && /"cursor"/.test(body) && /"archived":true/.test(body),
        open: async () => { await openEntry(); await click(FOLD_TOGGLE); await click(`${hook('openspec-archived-more')} button`); } },
      { id: 'map', retry: 'openspec-map-retry', resting: 'state-loading', heading: 'openspec-change-name', matches: path => path === '/v1/openspec/change', open: () => change('map') },
      { id: 'tasks', retry: 'openspec-change-failed-retry', resting: 'openspec-change-loading', heading: 'openspec-change-name', matches: path => path === '/v1/openspec/change', open: () => change('list') },
      { id: 'document', retry: 'openspec-document-failed-retry', resting: 'openspec-document-loading', heading: 'openspec-change-name', matches: path => path === '/v1/openspec/document', open: async () => { await change('document'); await click(hook('tool-document-page')); } },
      { id: 'history', retry: 'openspec-evidence-retry', resting: 'openspec-evidence-loading', heading: 'openspec-change-name', matches: path => path === '/v1/openspec/evidence', open: () => change('history') },
    ];
    // The list has no retry of its own: Refresh stays where it is, with the reason under it, and keeps the focus.
    for (const cs of FLOW_CASES) {
      phase = `retry list ${cs.placement}`;
      currentRoute = 'files';
      const matches = (path: string) => path === '/v1/openspec/changes';
      try {
        part = { matches, refused: true, held: Promise.resolve() };
        await fresh(cs, { directory: main.realRoot });
        await openEntry();
        await exists(hook('openspec-failed'));
        await guest(`${by(hook('tool-plans-refresh'))}.focus()`);
        for (const refused of [true, false]) {
          part = { matches, refused, held: Promise.resolve() };
          await press('Enter');
          await sleep(200);
          await wait(stageReady, 'the list was read again');
          assert.equal(await present(hook('openspec-failed')), refused, phase);
          assert.equal(await guest<boolean>(`return d.activeElement===${by(hook('tool-plans-refresh'))}`), true, `${phase}: focus stays on Refresh`);
        }
        assert.equal((await rows()).length, 3, phase);
        checks.push(`${phase}: Refresh is the retry`);
      } finally { part = null; }
    }
    const missed: string[] = [];
    for (const cs of FLOW_CASES) for (const p of PARTS) {
      phase = `retry ${p.id} ${cs.placement}`;
      currentRoute = 'files';
      const heading = p.heading ?? (cs.placement === 'rail' ? 'surface-panel-heading' : 'tool-plans-heading');
      const focused = () => guest<string>(`const a=d.activeElement;return a.closest('[data-testid]')?.dataset.testid??a.tagName`);
      const expect = async (id: string, when: string) => { await sleep(150); const at = await focused(); if (at !== id) missed.push(`${phase}: ${when}, focus is on ${at}, not ${id}`); };
      let release = () => {};
      const hold = (refused: boolean) => { part = { matches: p.matches, refused, held: new Promise(resolve => { release = resolve; }) }; };
      try {
        part = { matches: p.matches, refused: true, held: Promise.resolve() };
        shortPages = !!p.paged;
        await fresh(cs, { directory: main.realRoot });
        await p.open();
        await exists(`${hook(p.retry)} button`);
        await guest(`${by(`${hook(p.retry)} button`)}.focus()`);
        for (const refused of [true, false]) {
          hold(refused);
          if (!refused) await guest(`${by(`${hook(p.retry)} button`)}.focus()`);
          await press('Enter');
          await wait(`!${by(hook(p.retry))}`, 'the part is read again');
          await expect(p.resting, 'while it is read');
          // A repaint of the same reading (here a language change and back) leaves it there. A tick would end the held read too.
          for (const next of ['ru', 'en']) {
            await guest(`${by(hook(p.resting))}.painted=true`);
            await evaluate(`qa.ready(${js(surface)},{locale:${js(next)}})`);
            await wait(`${by(hook(p.resting))}?.painted!==true`, 'painted again');
          }
          await expect(p.resting, 'after a repaint while it is read');
          release();
          if (refused) { await exists(hook(p.retry)); await expect(p.retry, 'after it is refused again'); }
          else { await gone(hook(p.resting)); await expect(heading, 'after it is read'); }
        }
        const said = await text(hook('focus-handoff-notice'));
        if (!said?.startsWith('OpenSpec changes read again, so focus moved to ')) missed.push(`${phase}: the move is said: ${said}`);
        // A reader who moves on while it is read keeps their place.
        if (cs.placement === 'rail' && p.id === 'history') {
          hold(true); await click(hook('openspec-change-refresh')); release(); await exists(`${hook(p.retry)} button`);
          await guest(`${by(`${hook(p.retry)} button`)}.focus()`);
          hold(false); await press('Enter'); await exists(hook(p.resting));
          await guest(`${by(`${hook('plan-view-list')} button`)}.focus()`);
          release(); await gone(hook(p.resting)); await expect('plan-view-list', 'after the reader moved on');
        }
        if (!missed.some(m => m.startsWith(`${phase}:`))) checks.push(`${phase}: focus rests, returns and lands`);
      } finally { release(); part = null; shortPages = false; }
    }
    assert.deepEqual(missed, []);
  }

  // This repository's own changes, read as the service reads a worktree: through the file route always, and (opt-in) through each
  // tested release installed from its lock folder. Nothing may change in the repository, and no run folder may stay behind.
  const runFoldersLeft = (stateBase: string): string[] => {
    const found: string[] = [];
    const visit = (dir: string) => {
      if (!existsSync(dir)) return;
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (/^[0-9a-f]{32}$/.test(entry.name)) found.push(relative(stateBase, join(dir, entry.name)).split(sep).join('/'));
        else if (entry.isDirectory()) visit(join(dir, entry.name));
      }
    };
    visit(stateBase);
    return found;
  };
  const rehearsal: Record<string, unknown>[] = [];
  if (wants('rehearsal')) {
    repoBefore = repoSnapshot();
    const treeHash = (tree: Map<string, string>) => createHash('sha256').update(JSON.stringify([...tree])).digest('hex');
    WORKSPACE.projects = [{ id: 'sample-repo', name: 'sample-repo', directory: repoRoot }];
    WORKSPACE.worktrees = {};
    const active = changeNames(repoRoot), archived = archivedNames(repoRoot);
    const perPage = { active: 8, archived: 50 };
    const routes = ['files', ...world.realReleases.map((release) => `real-${release}`)];
    for (const route of routes) for (const cs of [FLOW_CASES[0], FLOW_CASES[1]]) {
      const label = `${route === 'files' ? 'files' : `openspec ${route.slice(5)}`} ${cs.placement} ${cs.width}`;
      phase = `rehearsal ${label}`;
      if (option('--case') && !label.includes(option('--case')!)) continue;
      currentRoute = route;
      LONG_WAIT = route === 'files' ? 25_000 : 120_000;
      await fresh(cs, { directory: repoRoot });
      const ms = await openEntry();
      timings.push({ phase, stageBoardMs: ms, activeChanges: active.length });
      const expectedRoute = route === 'files' ? 'Files read directly, standard layout only' : `Read by openspec ${route.slice(5)}`;
      assert.equal(await stageRoute(), expectedRoute, `${phase}: route line`);
      const shown = await rows();
      if (active.length === 0) {
        assert.equal(await text(hook('tool-plans-empty')), 'This folder uses OpenSpec but has no changes yet.');
      } else {
        const stageRows = await guest<string[]>(`return [...d.querySelectorAll(${js(ROW)})].filter(n=>!n.closest(${js(FOLD)})).map(n=>n.innerText.replace(/\\s+/g,' ').trim())`);
        assert.equal(stageRows.length, Math.min(perPage.active, active.length), `${phase}: one row for each active change (${stageRows.length} of ${active.length})`);
        for (const rowText of stageRows) {
          const name = active.find((n) => rowText.startsWith(`${n} `) || rowText === n);
          assert.ok(name, `${phase}: the row names an active change: ${rowText}`);
          const dir = join(repoRoot, 'openspec', 'changes', name!);
          const tasks = taskCounts(join(dir, 'tasks.md'));
          assert.ok(tasks.total === 0 ? !/\d+\/\d+/.test(rowText) : rowText.includes(` ${tasks.checked}/${tasks.total}`), `${phase}: ${name} tasks ${tasks.checked}/${tasks.total}: ${rowText}`);
        }
      }
      if (archived.length) {
        await click(FOLD_TOGGLE, `${by(FOLD)}?.open===true`);
        await wait(`d.querySelectorAll(${js(`${FOLD} ${ROW}`)}).length>0`, 'archived rows', LONG_WAIT);
        const count = await guest<number>(`return d.querySelectorAll(${js(`${FOLD} ${ROW}`)}).length`);
        assert.equal(count, Math.min(perPage.archived, archived.length), `${phase}: one row for each archived change (page of ${perPage.archived})`);
      }
      if (active.length) {
        const target = active.includes('follow-openspec-changes') ? 'follow-openspec-changes' : active[0];
        await openFromBoard(target);
        await settled();
        const dir = join(repoRoot, 'openspec', 'changes', target);
        for (const bad of ['openspec-change-failed', 'openspec-returned', 'openspec-failed']) assert.equal(await present(hook(bad)), false, `${phase}: no ${bad}`);
        await view('map');
        await exists(PART_CARD);
        assert.equal(await present(hook('openspec-map-unknown')), false, `${phase}: the Map knows its artifacts`);
        assert.equal(await guest<number>(`return d.querySelectorAll('.ap-map-card[data-card="artifact"]').length`), 4, `${phase}: four documents, and the task groups after them`);
        await view('list');
        const tasks = taskCounts(join(dir, 'tasks.md'));
        if (tasks.total > 0) assert.equal((await listRows()).length, Math.min(1000, tasks.total), `${phase}: every task of ${target} is listed`);
        await view('document');
        await click(hook('tool-document-page'));
        await wait(`(!${by(hook('openspec-document-loading'))}&&(${by(hook('openspec-document-body'))}?.innerText||'').length>20)||!!${by(hook('openspec-document-failed'))}`, 'a document is read', LONG_WAIT);
        assert.equal(await present(hook('openspec-document-failed')), false, `${phase}: the document was read`);
        // A run of plain words from the proposal's own text: the preview shows the file, not a summary of it.
        const proposal = readFileSync(join(dir, 'proposal.md'), 'utf8').split('\n').filter((line) => /^[A-Za-z]/.test(line)).map((line) => line.match(/\b[A-Za-z]{4,} [a-z]{3,} [a-z]{3,}\b/)?.[0]).find(Boolean);
        if (proposal) assert.ok((await text(hook('openspec-document-body')) ?? '').replace(/\s+/g, ' ').includes(proposal), `${phase}: the proposal's own text is shown (${proposal})`);
        await view('history');
        await wait(`!${by(hook('openspec-evidence-loading'))}`, 'the reports were read', LONG_WAIT);
        assert.equal(await present(hook('openspec-evidence-unavailable')), false, `${phase}: the reports were readable`);
      }
      rehearsal.push({ phase, stageBoardMs: ms, active: active.length, archived: archived.length });
      checks.push(`${phase}: this repository's changes`);
    }
    LONG_WAIT = 25_000;
    // Afterwards: nothing in the repository moved, and every command folder is gone.
    for (const route of world.routes.values()) await route.command?.shutdown();
    const left = [...world.routes.values()].flatMap((r) => (r.stateBase ? runFoldersLeft(r.stateBase) : []));
    assert.deepEqual(left, [], 'no run folder is left behind');
    const repoAfter = repoSnapshot();
    assert.deepEqual([...repoAfter.tree], [...repoBefore.tree], 'the repository\'s OpenSpec files keep their bytes, sizes and times');
    assert.equal(repoAfter.status, repoBefore.status, 'git status is as it was');
    measurements.push({ phase: 'rehearsal', openspecFilesHash: treeHash(repoAfter.tree).slice(0, 16), gitStatusWasClean: repoBefore.status === '', releases: world.realReleases });
    checks.push('rehearsal: repository unchanged, no run folder left');
  }

  if (only === 'fit') assert.deepEqual(c.errors, [], 'no browser errors during rendered fit and interaction checks');
  writeFileSync(join(artifacts, 'openspec-changes-results.json'), `${JSON.stringify({
    chromium: browser.version, assertions: count(), checks, timings, measurements, rehearsal,
    plainWording: copyChecked.length, realCommand: world.realReleases.length ? world.realReleases : 'not run (AP_OPENSPEC_REAL_ROOT not set)',
  }, null, 2)}\n`);
  console.log(`OpenSpec changes rendered QA passed (${checks.length} cases, ${count()} assertions${world.realReleases.length ? `, real command ${world.realReleases.join(' and ')}` : ', real command not run'}).`);
} catch (error) {
  console.error(`OpenSpec rendered QA phase: ${phase}`);
  throw error;
} finally {
  await browser?.stop();
  await shell?.stop();
  await backend?.stop();
}
