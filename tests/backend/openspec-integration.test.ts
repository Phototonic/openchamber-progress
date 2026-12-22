import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createProgressServer } from '../../service/server.ts';
import { SetupController } from '../../service/setup-controller.ts';
import { createConfinedReader } from '../../service/openspec-root.ts';
import { createFileRoute } from '../../service/openspec-files.ts';
import { createEvidenceLookup } from '../../service/openspec-evidence.ts';
import { createCommandRunner } from '../../service/openspec-cli.ts';
import { createRunFolders } from '../../service/openspec-runfolder.ts';
import { digest, Store } from '../../shared/store.ts';
import type { Actor, Capture, ItemInput, Source } from '../../shared/progress.ts';
import {
  NAME_PATTERN, OPENSPEC_FLAG_REVISION, OPENSPEC_HEALTH_FLAG, OPENSPEC_ROUTES, RUNTIME_FOLDER, RUN_FOLDER_CLEAR_AFTER_MS, findForbiddenKeys,
  type ChangeIdentity, type ChangeReading, type ChangeSummary, type CommandRoute, type EvidenceReply, type OpenSpecDependencies, type TaskCounts,
} from '../../shared/openspec.ts';
import { createFixtureBinding } from '../fixtures/managed.ts';
import {
  PINS_DIR, ROOTS_DIR, STORES_DIR, STORE_ID, canMakeUnreadable, copyRoot, installStandin, readRecords, rootPinSets, snapshotTree, testedReleases,
  type InvocationRecord, type RootCopy, type StandinInstall,
} from './openspec-fixture.ts';

// The OpenSpec read routes proven together over real HTTP: the confined reader, the file route and the evidence lookup as the service
// wires them, and the command route through the recording stand-in. The last route tests start the service entry itself.
// Synthetic names and roots only; every service runs on a temporary state base and a disposable
// data home, never a real profile.

const posix = process.platform !== 'win32';
const skipWindows = posix ? false : 'the case needs a POSIX file system and the stand-in script form of the command';
const TOKEN = 'synthetic-openspec-integration-token';
const scratch = realpathSync(mkdtempSync(path.join(tmpdir(), 'openspec-integration-')));
after(() => { rmSync(scratch, { recursive: true, force: true }); });
let counter = 0;
const unique = (prefix: string): string => path.join(scratch, `${prefix}-${++counter}`);
const RELEASES = testedReleases();

// What the committed fixtures looked like before any case ran: nothing below may change a byte, a name or a time of them.
const committedBefore = { roots: snapshotTree(ROOTS_DIR), stores: snapshotTree(STORES_DIR) };

// ---------------------------------------------------------------------------------------------
// The in-process harness: the same four dependencies the service entry wires, plus the command route over the stand-in
// ---------------------------------------------------------------------------------------------

interface Wire { status: number; body: any }
interface Service {
  post(route: keyof typeof OPENSPEC_ROUTES, body: unknown): Promise<Wire>;
  get(route: string): Promise<Wire>;
  raw(route: string, init?: { method?: string; body?: string }): Promise<Wire>;
  close(): Promise<void>;
}
const seen: string[] = [];

async function serve(deps: OpenSpecDependencies | undefined, store: Store, setup?: SetupController): Promise<Service> {
  const server = createProgressServer(store, TOKEN, undefined, setup, undefined, undefined, deps);
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const raw: Service['raw'] = async (route, init = {}) => {
    const response = await fetch(base + route, { method: init.method ?? 'POST', body: init.body, headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' } });
    const text = await response.text(); seen.push(text);
    let body: unknown = null; try { body = JSON.parse(text); } catch { /* not json */ }
    return { status: response.status, body };
  };
  return {
    raw,
    post: (route, body) => raw(OPENSPEC_ROUTES[route], { body: JSON.stringify(body) }),
    get: async route => { const reply = await raw(route, { method: 'GET' }); seen.pop(); return reply; },
    async close() { server.close(); await once(server, 'close'); },
  };
}

const alpha: Source = { id: 'source-alpha', configRoot: '/fixture/alpha/config', dataRoot: '/fixture/alpha/data', verified: true };

interface Harness {
  dir: string; install: StandinInstall; stateBase: string; dataHome: string; storeFile: string;
  store: Store;
  /** The file route alone (as the entry wires it), and the file route with the command route injected. */
  files: Service; commands: Service;
  addRoot(set: string, options?: { name?: string; conditions?: Parameters<typeof copyRoot>[2] }): RootCopy;
  addStore(id: string, root: string): void;
  records(): InvocationRecord[];
  /** Close both services and the Store, then open all three again from the same Store file. */
  reopen(): Promise<void>;
  close(): Promise<void>;
}

async function startHarness(release: string): Promise<Harness> {
  const dir = unique('h');
  const record = path.join(dir, 'record.jsonl');
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  // The stand-in also reports whether the file named like a start-up file sat in its working directory.
  const install = installStandin({ prefix: path.join(dir, 'prefix'), record, release, variant: 'loads-workdir-file' });
  const stateBase = path.join(dir, 'state');
  const dataHome = path.join(dir, 'data');
  mkdirSync(stateBase, { mode: 0o700 });
  for (const sub of ['home', 'config', 'data', 'tmp']) mkdirSync(path.join(dir, sub));
  mkdirSync(path.join(dir, 'store'), { mode: 0o700 });
  const env: Record<string, string> = {
    PATH: [install.searchDir, path.dirname(process.execPath)].join(':'), HOME: path.join(dir, 'home'), XDG_CONFIG_HOME: path.join(dir, 'config'),
    XDG_DATA_HOME: dataHome, XDG_STATE_HOME: stateBase, LANG: 'C.UTF-8', TMPDIR: path.join(dir, 'tmp'), NODE_OPTIONS: '--no-warnings',
  };
  const reader = createConfinedReader();
  const command: CommandRoute = createCommandRunner({
    runFolders: createRunFolders({ environment: { platform: 'posix', xdgStateHome: stateBase, home: path.join(dir, 'home'), protectedFolders: [] } }),
    env, reader,
  });
  const storeFile = path.join(dir, 'store', 'progress.sqlite');
  const first = new Store(storeFile, { create: true });
  first.registerSource(alpha); first.bindReads(alpha.id, true);
  const config = (): any => JSON.parse(readFileSync(install.configPath, 'utf8'));
  const write = (value: unknown): void => writeFileSync(install.configPath, `${JSON.stringify(value)}\n`);
  const open = async (store: Store) => {
    // The Store is taken for each lookup, as the entry does: a reopened Store is the one the next request reads.
    const wired: OpenSpecDependencies = { reader, files: createFileRoute(), command: null, evidence: createEvidenceLookup({ store: () => self.store }) };
    self.store = store;
    self.files = await serve(wired, store);
    self.commands = await serve({ ...wired, command }, store);
  };
  const self = {
    dir, install, stateBase, dataHome, storeFile,
    addRoot(set, opts = {}) {
      const known = rootPinSets().find(candidate => candidate.name === set);
      const copy = copyRoot(known?.root ?? set, path.join(dir, 'roots'), opts.conditions ?? known?.conditions ?? [], opts.name ?? set);
      const c = config(); c.roots[copy.realRoot] = set; write(c);
      return copy;
    },
    addStore(id, root) { const c = config(); c.stores[id] = { root }; write(c); },
    records: () => readRecords(record),
    async reopen() { await self.files.close(); await self.commands.close(); self.store.close(); const next = new Store(storeFile); next.bindReads(alpha.id, true); await open(next); },
    async close() { await self.files.close(); await self.commands.close(); self.store.close(); },
  } as Harness;
  await open(first);
  return self;
}

const worktree = (name: string, archive: string | null = null): ChangeIdentity => ({ origin: { kind: 'worktree' }, name, archive });
const inStore = (storeId: string, name: string): ChangeIdentity => ({ origin: { kind: 'store', storeId }, name, archive: null });
const bodyOf = (dir: string, token: string, identity: ChangeIdentity) => ({ directory: dir, token, identity });

interface Listing { route: any; root: { state: string; token: string | null }; stores: any; changes: ChangeSummary[]; next: string | null; completeness: { complete: boolean; reasons: string[] } }
interface Reading { route: any; reading: ChangeReading; completeness: { complete: boolean; reasons: string[] } }
async function listing(service: Service, dir: string, extra: object = {}): Promise<Listing> {
  const reply = await service.post('changes', { directory: dir, ...extra });
  assert.equal(reply.status, 200, JSON.stringify(reply.body));
  return reply.body;
}
async function reading(service: Service, dir: string, token: string, identity: ChangeIdentity): Promise<Reading> {
  const reply = await service.post('change', bodyOf(dir, token, identity));
  assert.equal(reply.status, 200, JSON.stringify(reply.body));
  return reply.body;
}

/** One pinned reply of a release: the independent source of what a read must say. */
const pin = (release: string, set: string, file: string): { exitCode: number; stdout: any } => JSON.parse(readFileSync(path.join(PINS_DIR, release, set, file), 'utf8'));
const pinnedApply = (release: string, set: string, name: string, suffix = ''): any | null => {
  const file = `instructions-apply-change-${name}${suffix}.json`;
  return existsSync(path.join(PINS_DIR, release, set, file)) ? pin(release, set, file).stdout : null;
};
/** The counts a pinned apply reply gives, written from the pin and not from the product's mapping. */
function expectedCounts(apply: any): TaskCounts {
  if (!apply.taskTrackingConfigured) return { tracking: 'none', checked: 0, total: null, exact: true };
  if (apply.state === 'blocked' && apply.progress.total === 0) return { tracking: 'not-written', checked: 0, total: null, exact: true };
  return { tracking: 'tracked', checked: apply.progress.complete, total: apply.progress.total, exact: true };
}
const sameCounts = (counts: TaskCounts, expected: TaskCounts, message: string): void => assert.deepEqual(counts, expected, message);

const byName = (changes: readonly ChangeSummary[]): string[] => changes.map(change => change.identity.name).sort();
const unchanged = (copy: RootCopy, before: Map<string, string>): void => assert.deepEqual(snapshotTree(copy.root), before, 'no byte, name or time of the root changed');

// ---------------------------------------------------------------------------------------------
// Everything one root shows, through one service
// ---------------------------------------------------------------------------------------------

interface Everything { list: Listing; archived: Listing; readings: Map<string, Reading> }
async function readEverything(service: Service, dir: string): Promise<Everything> {
  const list = await listing(service, dir);
  const archived = await listing(service, dir, { archived: true });
  assert.equal(list.next, null); assert.equal(archived.next, null);
  assert.equal(list.root.state, 'ready'); assert.ok(list.root.token);
  const token = list.root.token!;
  const readings = new Map<string, Reading>();
  for (const row of [...list.changes, ...archived.changes]) {
    const read = await reading(service, dir, token, row.identity);
    readings.set(row.identity.archive ?? row.identity.name, read);
    // Every listed document reads over the document route, with the path the reading names and some text.
    for (const doc of read.reading.documents) {
      if (doc.state !== 'listed') continue;
      const page = await service.post('document', { ...bodyOf(dir, token, row.identity), document: doc.id });
      assert.equal(page.status, 200, `${row.identity.name} ${doc.path}: ${JSON.stringify(page.body)}`);
      assert.equal(page.body.path, doc.path);
      assert.ok(typeof page.body.text === 'string' && page.body.text.length > 0, `${doc.path} has text`);
    }
  }
  return { list, archived, readings };
}

// ---------------------------------------------------------------------------------------------
// What the entry wires
// ---------------------------------------------------------------------------------------------

test('the service entry hands over the reader, the file route, the command runner and the evidence lookup, and starts nothing itself', () => {
  const source = readFileSync(new URL('../../service/main.ts', import.meta.url), 'utf8');
  const imports = [...source.matchAll(/from\s+['"]([^'"]+)['"]/g)].map(match => match[1]!);
  for (const wired of ['./openspec-root.ts', './openspec-files.ts', './openspec-evidence.ts', './openspec-cli.ts', './openspec-runfolder.ts']) assert.ok(imports.includes(wired), wired);
  // The resolver is the runner's own; the entry never reaches for it, nor for a process interface.
  assert.ok(!imports.includes('./openspec-resolve.ts'));
  assert.match(source, /reader:confinedReader,files:fileRoute,command,/);
  assert.doesNotMatch(source, /command:\s*null/);
  // The run folders are placed outside the binding folder and the progress store, read when a command is about to start.
  assert.doesNotMatch(source, /protectedFolders:\s*\[\s*\]/);
  assert.match(source, /get protectedFolders\(\)\{/);
  assert.ok(!/\bspawn|child_process|mkdir/.test(source), 'the entry itself starts and creates nothing');
});

// ---------------------------------------------------------------------------------------------
// Every corpus root, both routes
// ---------------------------------------------------------------------------------------------

type Edge = (c: { file: Everything; cmd: Everything; copy: RootCopy; release: string }) => void;
const row = (list: Listing, name: string): ChangeSummary => { const found = list.changes.find(change => change.identity.name === name); assert.ok(found, `${name} is listed`); return found; };
const openOf = (everything: Everything, name: string): ChangeReading => everything.readings.get(name)!.reading;

/** What is special about each corpus root, stated once per root. A root with no entry here fails, so a new root is not skipped silently. */
const EDGE: Record<string, Edge> = {
  basic: ({ file, cmd, release }) => {
    assert.deepEqual(byName(cmd.list.changes), ['add-export', 'outline-only', 'trim-notes']);
    // A change with a proposal and no task file is not written, never a count of nothing.
    assert.equal(row(cmd.list, 'outline-only').tasks.tracking, 'not-written');
    // Archived changes are listed and read through files whichever route the listing took, and keep their unfinished work.
    const archived = pin(release, 'basic', 'list-archived.json').stdout.changes as { name: string; completedTasks: number; totalTasks: number }[];
    assert.deepEqual(cmd.archived.changes.map(change => change.identity.archive).sort(), archived.map(entry => entry.name).sort());
    for (const entry of archived) {
      for (const [everything, kind] of [[cmd, 'command'], [file, 'file']] as const) {
        const read = everything.readings.get(entry.name)!;
        assert.deepEqual([read.reading.taskCounts.checked, read.reading.taskCounts.total, read.reading.taskCounts.exact], [entry.completedTasks, entry.totalTasks, true], `${entry.name} ${kind}`);
      }
      assert.ok(cmd.readings.get(entry.name)!.completeness.reasons.includes('archived-from-files'));
    }
  },
  canary: ({ file, cmd }) => {
    assert.equal(cmd.list.route.kind, 'command');
    // The file route knows the default schema only: it says so and claims nothing.
    assert.deepEqual([file.list.changes[0]!.stage, file.list.changes[0]!.tasks.tracking], ['unknown', 'unknown']);
  },
  'custom-schema': ({ file, cmd }) => {
    // Globbed task files: the command route reads all three, the file route claims nothing.
    assert.equal(openOf(cmd, 'add-export').taskFiles.length, 3);
    assert.ok(openOf(cmd, 'add-export').taskFiles.every(task => task.state === 'read'));
    assert.equal(file.list.changes[0]!.tasks.tracking, 'unknown');
  },
  'custom-schema+unreadable': ({ cmd }) => {
    // A task file that cannot be read: counts are a lower bound and never exact, the stage is not claimed, and the reason is named.
    const read = openOf(cmd, 'add-export');
    assert.deepEqual([read.taskCounts.tracking, read.taskCounts.exact, read.taskCounts.total], ['tracked', false, null]);
    assert.equal(read.stage, 'unknown');
    assert.ok(read.taskFiles.some(task => task.state === 'not-read'));
    assert.ok(cmd.readings.get('add-export')!.completeness.reasons.includes('file-unreadable'));
  },
  empty: ({ file, cmd }) => { assert.deepEqual([file.list.changes, cmd.list.changes, file.archived.changes, cmd.archived.changes], [[], [], [], []]); },
  'insert-after': ({ cmd }) => { assert.equal(openOf(cmd, 'add-export').tasks.length, 4); },
  'insert-before': ({ cmd }) => { assert.equal(openOf(cmd, 'add-export').tasks.length, 3); },
  'no-tracking': ({ cmd }) => {
    // A schema with no task tracking: not an empty list, and not complete either.
    assert.equal(row(cmd.list, 'add-export').tasks.tracking, 'none');
    assert.notEqual(row(cmd.list, 'add-export').stage, 'complete');
  },
  'odd-name': ({ file, cmd }) => {
    // A name outside the name pattern is listed and read through files, and the command never receives it.
    for (const everything of [file, cmd]) {
      assert.equal(row(everything.list, 'Notes_Cleanup').nameValid, false);
      assert.equal(openOf(everything, 'Notes_Cleanup').nameValid, false);
      assert.equal(row(everything.list, 'add-export').nameValid, true);
    }
    assert.equal(cmd.readings.get('Notes_Cleanup')!.route.kind, 'command');
  },
  'skipped-specs': ({ cmd }) => { assert.equal(openOf(cmd, 'trim-notes').artifactCounts?.skipped, 1); },
  'tasks-edge': ({ file, cmd }) => {
    // The count is the command's own progress (an empty checkbox counts and is not listed), never the number of listed tasks.
    const read = openOf(cmd, 'add-export');
    assert.equal(read.taskCounts.total, 12);
    assert.equal(read.tasks.length, 11);
    assert.equal(openOf(file, 'add-export').taskCounts.total, 12);
  },
  'workdir-file': () => { /* the working-directory rule is asserted for every root from the stand-in's records below */ },
  'worktree-a': ({ cmd }) => { assert.deepEqual(openOf(cmd, 'add-export').documents.map(doc => doc.kind).includes('design'), true); },
  'worktree-b': ({ cmd }) => { assert.deepEqual(openOf(cmd, 'add-export').documents.map(doc => doc.kind).includes('design'), false); },
};

for (const release of RELEASES) {
  test(`every corpus root reads over HTTP through the file route and the command route (release ${release})`, { skip: skipWindows }, async () => {
    const h = await startHarness(release);
    const copies = new Map<string, { copy: RootCopy; before: Map<string, string> }>();
    try {
      const sets = rootPinSets();
      assert.deepEqual(Object.keys(EDGE).sort(), sets.map(set => set.name).sort(), 'every corpus root states its edge case');
      for (const set of sets) {
        if (set.conditions.some(condition => condition.kind === 'unreadable') && !canMakeUnreadable()) continue;
        const copy = h.addRoot(set.name);
        const before = snapshotTree(copy.root);
        copies.set(set.name, { copy, before });
        const file = await readEverything(h.files, copy.root);
        const cmd = await readEverything(h.commands, copy.root);

        // Routes are stated: the file route as wired says why, the injected command route says nothing but its version.
        assert.deepEqual([file.list.route.kind, file.list.route.reason, file.list.stores.reason], ['file', 'command-disabled', 'stores-need-command']);
        assert.deepEqual([cmd.list.route.kind, cmd.list.route.reason, cmd.list.route.version], ['command', null, release]);
        assert.deepEqual(byName(file.list.changes), byName(cmd.list.changes), 'both routes list the same changes');

        for (const change of cmd.list.changes) {
          const name = change.identity.name;
          const apply = isValidName(name) ? pinnedApply(release, set.name, name) : null;
          const read = openOf(cmd, name);
          if (set.name === 'custom-schema+unreadable') continue;
          if (apply) {
            sameCounts(change.tasks, expectedCounts(apply), `${set.name}/${name} listed through the command`);
            sameCounts(read.taskCounts, expectedCounts(apply), `${set.name}/${name} read through the command`);
          }
          // The file route agrees wherever it can speak at all; where it cannot (another schema) it claims nothing.
          const filed = row(file.list, name);
          if (file.list.completeness.reasons.includes('schema-not-default')) {
            assert.deepEqual([filed.tasks.tracking, filed.tasks.exact, filed.stage], ['unknown', false, 'unknown'], `${set.name}/${name} file route claims nothing`);
          } else if (apply) {
            sameCounts(filed.tasks, expectedCounts(apply), `${set.name}/${name} through files`);
            sameCounts(openOf(file, name).taskCounts, expectedCounts(apply), `${set.name}/${name} read through files`);
          }
        }
        EDGE[set.name]!({ file, cmd, copy, release });
        unchanged(copy, before);
      }

      // The command was started only from run folders: never in a root, never with a root's start-up file in its working directory,
      // and only with names the pattern allows.
      const records = h.records();
      assert.ok(records.length > 20, 'the command route was really used');
      const rootDirs = [...copies.values()].map(entry => entry.copy.realRoot);
      for (const record of records) {
        assert.ok(rootDirs.every(root => record.cwd !== root && !record.cwd.startsWith(root + path.sep)), `a command ran in ${path.basename(record.cwd)}`);
        assert.ok(record.cwd.startsWith(path.join(h.stateBase, 'agent-progress-runtime') + path.sep), 'the working directory is a run folder');
        assert.equal(record.workdirFileLoaded, null, 'nothing was found in the working directory');
        const changeArg = record.argv.indexOf('--change');
        if (changeArg >= 0) assert.match(record.argv[changeArg + 1]!, NAME_PATTERN);
        assert.ok(!record.argv.some(arg => /^\d{4}-\d\d-\d\d-/.test(arg) || arg.includes('Notes_Cleanup')), 'no archived or non-matching name is an argument');
        assert.equal(record.env.XDG_DATA_HOME, h.dataHome, 'the command saw the disposable data home');
      }
      assert.deepEqual(readdirSync(path.join(h.stateBase, 'agent-progress-runtime', 'runs')), [], 'every run folder was removed');
      for (const { copy, before } of copies.values()) unchanged(copy, before);
    } finally { await h.close(); }
  });
}
function isValidName(name: string): boolean { return NAME_PATTERN.test(name); }

// ---------------------------------------------------------------------------------------------
// Two simultaneous changes, and the same name in two worktrees
// ---------------------------------------------------------------------------------------------

test('two changes in flight at once keep their own counts, tasks and documents, on both routes', { skip: skipWindows }, async () => {
  const h = await startHarness(RELEASES[0]!);
  try {
    const copy = h.addRoot('basic'); const before = snapshotTree(copy.root);
    for (const service of [h.files, h.commands]) {
      const list = await listing(service, copy.root);
      const token = list.root.token!;
      assert.deepEqual(byName(list.changes).filter(name => name !== 'outline-only'), ['add-export', 'trim-notes'], 'both are active together');
      const [one, two] = [await reading(service, copy.root, token, worktree('add-export')), await reading(service, copy.root, token, worktree('trim-notes'))];
      assert.deepEqual([one.reading.taskCounts.checked, one.reading.taskCounts.total, one.reading.stage], [2, 4, 'in-progress']);
      assert.deepEqual([two.reading.taskCounts.checked, two.reading.taskCounts.total, two.reading.stage], [2, 2, 'complete']);
      assert.ok(one.reading.tasks.some(task => /export command/.test(task.text)) && !one.reading.tasks.some(task => /trailing spaces/.test(task.text)));
      assert.ok(two.reading.tasks.some(task => /trailing spaces/.test(task.text)) && !two.reading.tasks.some(task => /export command/.test(task.text)));
      const ids = [...one.reading.documents, ...two.reading.documents].map(doc => doc.id);
      assert.equal(new Set(ids).size, ids.length, 'document ids are never shared between changes');
      // A document id of one change is not a document of the other.
      const crossed = await service.post('document', { ...bodyOf(copy.root, token, worktree('trim-notes')), document: one.reading.documents[0]!.id });
      assert.equal(crossed.status, 404); assert.deepEqual(crossed.body, { error: 'not-found' });
    }
    // Simultaneous requests. Reads of files never wait for each other; a second, different command read of one root is refused as busy,
    // and the same read made again afterwards gives the same reading.
    const token = (await listing(h.files, copy.root)).root.token!;
    const both = await Promise.all(['add-export', 'trim-notes'].map(name => h.files.post('change', bodyOf(copy.root, token, worktree(name)))));
    assert.deepEqual(both.map(reply => reply.status), [200, 200]);
    const raced = await Promise.all(['add-export', 'trim-notes'].map(name => h.commands.post('change', bodyOf(copy.root, token, worktree(name)))));
    for (const reply of raced) assert.ok(reply.status === 200 || (reply.status === 503 && reply.body.error === 'busy'), JSON.stringify(reply));
    assert.ok(raced.some(reply => reply.status === 200));
    for (const [index, name] of (['add-export', 'trim-notes'] as const).entries()) {
      const again = await reading(h.commands, copy.root, token, worktree(name));
      if (raced[index]!.status === 200) assert.deepEqual(again, raced[index]!.body);
      assert.deepEqual([again.reading.taskCounts.total, again.route.kind], [name === 'add-export' ? 4 : 2, 'command']);
    }
    unchanged(copy, before);
  } finally { await h.close(); }
});

test('the same change name in two worktrees is two changes: own token, own reading, never mixed', { skip: skipWindows }, async () => {
  const h = await startHarness(RELEASES[0]!);
  try {
    const a = h.addRoot('worktree-a'); const b = h.addRoot('worktree-b');
    const [beforeA, beforeB] = [snapshotTree(a.root), snapshotTree(b.root)];
    for (const service of [h.files, h.commands]) {
      const [listA, listB] = [await listing(service, a.root), await listing(service, b.root)];
      assert.notEqual(listA.root.token, listB.root.token);
      const [readA, readB] = [await reading(service, a.root, listA.root.token!, worktree('add-export')), await reading(service, b.root, listB.root.token!, worktree('add-export'))];
      assert.deepEqual(readA.reading.identity, readB.reading.identity, 'the identity alone cannot tell them apart');
      assert.deepEqual([readA.reading.taskCounts.checked, readA.reading.taskCounts.total], [1, 2]);
      assert.deepEqual([readB.reading.taskCounts.checked, readB.reading.taskCounts.total], [0, 1]);
      assert.ok(readA.reading.documents.some(doc => doc.kind === 'design') && !readB.reading.documents.some(doc => doc.kind === 'design'));
      // A token is only good for the directory it was read from.
      for (const [directory, token] of [[a.root, listB.root.token!], [b.root, listA.root.token!]] as const) {
        const mixed = await service.post('change', bodyOf(directory, token, worktree('add-export')));
        assert.deepEqual([mixed.status, mixed.body], [409, { error: 'conflict' }]);
      }
    }
    // Both at once, through the command route, on different roots.
    const [tokenA, tokenB] = [(await listing(h.commands, a.root)).root.token!, (await listing(h.commands, b.root)).root.token!];
    const [x, y] = await Promise.all([h.commands.post('change', bodyOf(a.root, tokenA, worktree('add-export'))), h.commands.post('change', bodyOf(b.root, tokenB, worktree('add-export')))]);
    assert.deepEqual([x.status, y.status], [200, 200]);
    assert.deepEqual([x.body.reading.taskCounts.total, y.body.reading.taskCounts.total], [2, 1]);
    unchanged(a, beforeA); unchanged(b, beforeB);
  } finally { await h.close(); }
});

// ---------------------------------------------------------------------------------------------
// A store from a disposable data home
// ---------------------------------------------------------------------------------------------

test('a registered store is read through the command route from a disposable data home, apart from a worktree change of the same name', { skip: skipWindows }, async () => {
  const h = await startHarness(RELEASES[0]!);
  try {
    const copy = h.addRoot('basic'); const before = snapshotTree(copy.root);
    const store = copyRoot(path.join(STORES_DIR, STORE_ID), path.join(h.dataHome, 'openspec-stores'));
    const storeBefore = snapshotTree(store.root);
    h.addStore(STORE_ID, store.realRoot);
    const list = await listing(h.commands, copy.root);
    assert.deepEqual(list.stores, { state: 'listed', stores: [{ id: STORE_ID }] });
    const listed = await listing(h.commands, copy.root, { store: STORE_ID });
    assert.deepEqual(byName(listed.changes), ['add-export', 'share-templates']);
    assert.notEqual(listed.root.token, list.root.token, 'a store has the token of its own root');
    const apply = pinnedApply(RELEASES[0]!, `store-${STORE_ID}`, 'add-export', `-store-${STORE_ID}`);
    assert.ok(apply);
    const mine = await reading(h.commands, copy.root, listed.root.token!, inStore(STORE_ID, 'add-export'));
    sameCounts(mine.reading.taskCounts, expectedCounts(apply), 'the store change');
    assert.deepEqual(mine.reading.identity, inStore(STORE_ID, 'add-export'));
    const page = await h.commands.post('document', { ...bodyOf(copy.root, listed.root.token!, inStore(STORE_ID, 'add-export')), document: mine.reading.documents[0]!.id });
    assert.equal(page.status, 200); assert.ok(page.body.text.length > 0);
    // The worktree's change of the same name is another change with its own counts.
    const own = await reading(h.commands, copy.root, list.root.token!, worktree('add-export'));
    assert.notDeepEqual([own.reading.taskCounts.total], [mine.reading.taskCounts.total]);
    // Tokens are not interchangeable between a store and the worktree.
    const crossed = await h.commands.post('change', bodyOf(copy.root, list.root.token!, inStore(STORE_ID, 'add-export')));
    assert.deepEqual([crossed.status, crossed.body], [409, { error: 'conflict' }]);
    // The file route as wired has no stores: nothing is listed from one, and a store identity is a conflict, not a guess.
    assert.equal((await listing(h.files, copy.root)).stores.state, 'unavailable');
    assert.equal((await h.files.post('change', bodyOf(copy.root, listed.root.token!, inStore(STORE_ID, 'add-export')))).status, 409);
    // Every command ran with the disposable data home, and nothing was written to either root.
    for (const record of h.records()) assert.equal(record.env.XDG_DATA_HOME, h.dataHome);
    unchanged(copy, before); unchanged(store, storeBefore);
  } finally { await h.close(); }
});

// ---------------------------------------------------------------------------------------------
// Evidence across archive and reopening
// ---------------------------------------------------------------------------------------------

const item = (id: string, title: string, status: ItemInput['status'] = 'pending'): ItemInput => ({ id, title, kind: 'task', status });

test('reported evidence follows a change through archive, a move back, a finished plan reopened and a reload, and changes no count', { skip: skipWindows }, async () => {
  const h = await startHarness(RELEASES[0]!);
  try {
    const copy = h.addRoot('basic', { name: 'evidence-root' });
    const openspec = path.join(copy.root, 'openspec', 'changes');
    const archivedAs = '2026-03-04-add-export';
    const actor: Actor = { sourceId: alpha.id, sessionId: 'session-one', agent: 'build', directory: copy.realRoot, projectId: 'project-sample', parentId: null, ancestry: [], verifiedSource: true };
    const recorded = path.join(copy.realRoot, 'openspec', 'changes', 'add-export', 'tasks.md');
    const capture: Capture = { state: 'captured', path: recorded, canonicalPath: recorded, text: 'plan', hash: digest('plan'), checkedAt: '2026-01-01T00:00:00.000Z' };
    let oid = 0;
    const act = (plan: string, request: Record<string, unknown>) => h.store.apply({ plan, oid: `o${++oid}`, rev: h.store.get(alpha.id, plan)!.revision, ...request } as never, actor, captures.get(plan));
    const trimmed = path.join(copy.realRoot, 'openspec', 'changes', 'trim-notes', 'tasks.md');
    const captures = new Map<string, Capture>([
      ['P-one', capture],
      ['P-two', { ...capture, path: trimmed, canonicalPath: trimmed }],
    ]);
    h.store.apply({
      op: 'start', plan: 'P-one', oid: `o${++oid}`, rev: 0, title: 'Export plan', source: recorded,
      items: [item('a', 'Add the export command', 'done'), item('b', 'Write the output file', 'working'), item('c', 'Report errors'), item('d', 'A task the change does not have')],
    }, actor, capture);
    // A second plan, for the other change, whose work is all done: the one that is finished and reopened.
    h.store.apply({
      op: 'start', plan: 'P-two', oid: `o${++oid}`, rev: 0, title: 'Trim plan', source: trimmed,
      items: [item('a', 'Trim trailing spaces', 'done'), item('b', 'Keep blank lines', 'done')],
    }, actor, captures.get('P-two'));
    const storeId = h.store.search().storeId;
    const binding = { sourceId: alpha.id, verified: true };

    const evidence = async (service: Service, identity: ChangeIdentity): Promise<EvidenceReply> => {
      const list = await listing(service, copy.root, identity.archive === null ? {} : { archived: true });
      const reply = await service.post('evidence', { ...bodyOf(copy.root, list.root.token!, identity), storeId, binding });
      assert.equal(reply.status, 200, JSON.stringify(reply.body));
      return reply.body;
    };
    const lifecycles = (r: EvidenceReply) => r.plans.map(plan => [plan.plan.plan, plan.lifecycle, plan.movedWithArchive]);
    const countsOf = async (service: Service, identity: ChangeIdentity) => (await reading(service, copy.root, (await listing(service, copy.root, identity.archive === null ? {} : { archived: true })).root.token!, identity)).reading.taskCounts;
    const countsBefore = await countsOf(h.commands, worktree('add-export'));

    // 1. Active: the plan is linked and its reported tasks sit on the right source lines, by unique text.
    for (const service of [h.commands, h.files]) {
      const active = await evidence(service, worktree('add-export'));
      assert.deepEqual(lifecycles(active), [['P-one', 'active', false]]);
      assert.deepEqual(active.matched.map(match => [match.task.line, match.status]).sort(), [[3, 'done'], [4, 'working'], [5, 'pending']]);
      assert.deepEqual(active.unmatched.map(row => row.status), ['pending'], 'a reported task with no source line is listed apart');
      assert.deepEqual(lifecycles(await evidence(service, worktree('trim-notes'))), [['P-two', 'active', false]], 'each change sees only its own plan');
    }

    // 2. A finished plan, reopened: the link stays on the same change and on no other.
    act('P-two', { op: 'finish', outcome: 'finished' });
    assert.deepEqual(lifecycles(await evidence(h.commands, worktree('trim-notes'))), [['P-two', 'finished', false]]);
    act('P-two', { op: 'revise', title: 'Continued', reopen: true });
    assert.deepEqual(lifecycles(await evidence(h.commands, worktree('trim-notes'))), [['P-two', 'active', false]]);
    assert.deepEqual(lifecycles(await evidence(h.commands, worktree('add-export'))), [['P-one', 'active', false]]);

    // 3. Archived with unfinished work: the plan follows the one entry, its unfinished tasks still shown.
    renameSync(path.join(openspec, 'add-export'), path.join(openspec, 'archive', archivedAs));
    const moved = await evidence(h.commands, worktree('add-export', archivedAs));
    assert.deepEqual(lifecycles(moved), [['P-one', 'active', true]]);
    assert.deepEqual(moved.matched.map(match => match.status).sort(), ['done', 'pending', 'working']);
    const gone = await h.commands.post('change', bodyOf(copy.root, (await listing(h.commands, copy.root)).root.token!, worktree('add-export')));
    assert.deepEqual([gone.status, gone.body], [404, { error: 'not-found' }], 'the active change no longer exists');
    assert.deepEqual(lifecycles(await evidence(h.commands, worktree('trim-notes'))), [['P-two', 'active', false]], 'not on another change meanwhile');

    // 4. Moved back: the active change finds it again, and no entry is followed.
    renameSync(path.join(openspec, 'archive', archivedAs), path.join(openspec, 'add-export'));
    assert.deepEqual(lifecycles(await evidence(h.commands, worktree('add-export'))), [['P-one', 'active', false]]);

    // 5. A reload: the Store and both services opened again from the same file say the same thing.
    const first = await evidence(h.commands, worktree('add-export'));
    await h.reopen();
    assert.deepEqual(await evidence(h.commands, worktree('add-export')), first);
    assert.deepEqual(await evidence(h.files, worktree('add-export')), first);

    // Evidence is a report beside the reading: no count and no stage moved.
    assert.deepEqual(await countsOf(h.commands, worktree('add-export')), countsBefore);
  } finally { await h.close(); }
});

// ---------------------------------------------------------------------------------------------
// A task file the confined reader refuses
// ---------------------------------------------------------------------------------------------

test('a task file behind a link is not shown as complete from the command\'s reply: the reading says so', { skip: skipWindows }, async () => {
  const h = await startHarness(RELEASES[0]!);
  try {
    // The command follows links inside `openspec`, so its reply for `trim-notes` says every task is done; the confined reader refuses the link.
    const copy = h.addRoot('basic', { name: 'linked-tasks' });
    const file = path.join(copy.root, 'openspec', 'changes', 'trim-notes', 'tasks.md');
    rmSync(file); symlinkSync('proposal.md', file);
    const before = snapshotTree(copy.root);
    const list = await listing(h.commands, copy.root);
    const read = await reading(h.commands, copy.root, list.root.token!, worktree('trim-notes'));
    assert.deepEqual(read.reading.taskFiles, [{ file: 'tasks.md', state: 'not-read', reason: 'file-linked' }]);
    assert.deepEqual([read.reading.taskCounts.tracking, read.reading.taskCounts.exact, read.reading.taskCounts.total], ['tracked', false, null]);
    assert.equal(read.reading.stage, 'unknown');
    assert.deepEqual(read.completeness, { complete: false, reasons: ['file-linked'] });
    // The file route refuses it as well.
    const filed = await reading(h.files, copy.root, list.root.token!, worktree('trim-notes'));
    assert.notEqual(filed.reading.stage, 'complete');
    assert.ok(filed.completeness.reasons.includes('file-linked'));
    unchanged(copy, before);
  } finally { await h.close(); }
});

test('a task file behind a link is not shown as complete in the listing either', { skip: skipWindows }, async () => {
  const h = await startHarness(RELEASES[0]!);
  try {
    const copy = h.addRoot('basic', { name: 'linked-listing' });
    const file = path.join(copy.root, 'openspec', 'changes', 'trim-notes', 'tasks.md');
    rmSync(file); symlinkSync('proposal.md', file);
    const list = await listing(h.commands, copy.root);
    const summary = list.changes.find(change => change.identity.name === 'trim-notes')!;
    assert.notEqual(summary.stage, 'complete');
    assert.equal(summary.tasks.exact, false);
    assert.ok(summary.gaps.length > 0 || !list.completeness.complete);
  } finally { await h.close(); }
});

test('the started command never reads a root or a change whose own files the service refuses', { skip: skipWindows }, async () => {
  for (const release of RELEASES) {
    const h = await startHarness(release);
    try {
      const rootReads = (): string[] => h.records().map(record => record.argv.join(' ')).filter(line => !line.startsWith('version') && !line.startsWith('store'));
      const copy = h.addRoot('basic', { name: 'one-linked-change' });
      const file = path.join(copy.root, 'openspec', 'changes', 'trim-notes', 'tasks.md');
      rmSync(file); symlinkSync(path.join(copy.root, 'openspec', 'config.yaml'), file);
      const list = await listing(h.commands, copy.root);
      assert.deepEqual(byName(list.changes), ['add-export', 'outline-only', 'trim-notes']);
      sameCounts(row(list, 'add-export').tasks, expectedCounts(pinnedApply(release, 'basic', 'add-export')), 'a change beside it is read through the command');
      assert.deepEqual(row(list, 'add-export').gaps, []);
      assert.deepEqual(row(list, 'trim-notes').gaps.map(gap => [gap.reason, gap.file]), [['file-linked', 'changes/trim-notes/tasks.md']]);
      assert.deepEqual(rootReads().sort(), ['add-export', 'outline-only'].flatMap(name => [`instructions apply --change ${name} --json`, `status --change ${name} --json`]).sort());
      const linked = h.addRoot('basic', { name: 'linked-settings' });
      const settings = path.join(linked.root, 'openspec', 'config.yaml');
      renameSync(settings, path.join(linked.root, 'settings.yaml')); symlinkSync('../settings.yaml', settings);
      const before = rootReads().length;
      const filed = await listing(h.commands, linked.root);
      assert.deepEqual(byName(filed.changes), ['add-export', 'outline-only', 'trim-notes']);
      assert.ok(filed.completeness.reasons.includes('file-linked'));
      assert.ok((await reading(h.commands, linked.root, filed.root.token!, worktree('add-export'))).completeness.reasons.includes('file-linked'));
      assert.equal(rootReads().length, before, 'no command that reads the root was started');
    } finally { await h.close(); }
  }
});

// ---------------------------------------------------------------------------------------------
// A custom schema's files are documents of the change
// ---------------------------------------------------------------------------------------------

const BACKGROUND = 'background-and-motivation-for-the-whole-change';
const SKETCH = 'detailed-interface-sketch-with-all-states';

test('a custom schema read through the command lists the files it reports and the task files it tracks, and every one of them reads', { skip: skipWindows }, async () => {
  for (const release of RELEASES) {
    const h = await startHarness(release);
    try {
      const copy = h.addRoot('custom-schema', { name: 'custom-documents' });
      const before = snapshotTree(copy.root);
      const list = await listing(h.commands, copy.root);
      const token = list.root.token!;
      const read = await reading(h.commands, copy.root, token, worktree('add-export'));
      const documents = read.reading.documents.map(doc => [doc.path, doc.kind, doc.artifact, doc.state]);
      assert.deepEqual(documents, [
        ['background.md', 'artifact', BACKGROUND, 'listed'],
        ['sketch.md', 'artifact', SKETCH, 'listed'],
        ['tasks/01-core.md', 'tasks', null, 'listed'],
        ['tasks/02-interface.md', 'tasks', null, 'listed'],
        ['tasks/03-docs.md', 'tasks', null, 'listed'],
        // The artifact the command reports without a file is a document not written yet.
        ['release-notes.md', 'artifact', 'release-notes-draft', 'not-written'],
      ], release);
      assert.deepEqual(read.completeness, { complete: true, reasons: [] });
      for (const doc of read.reading.documents.filter(d => d.state === 'listed')) {
        const page = await h.commands.post('document', { ...bodyOf(copy.root, token, worktree('add-export')), document: doc.id });
        assert.equal(page.status, 200, doc.path);
        assert.equal(page.body.path, doc.path);
        assert.equal(page.body.text, readFileSync(path.join(copy.root, 'openspec', 'changes', 'add-export', doc.path), 'utf8'), doc.path);
      }
      unchanged(copy, before);
    } finally { await h.close(); }
  }
});

test('a file the command reports that the files do not show is a stated gap, never a complete reading with fewer documents', { skip: skipWindows }, async () => {
  const h = await startHarness(RELEASES[0]!);
  try {
    // The command's pinned reply still names `sketch.md`; the file is gone, so the reading cannot show it.
    const copy = h.addRoot('custom-schema', { name: 'custom-vanished' });
    rmSync(path.join(copy.root, 'openspec', 'changes', 'add-export', 'sketch.md'));
    const list = await listing(h.commands, copy.root);
    const read = await reading(h.commands, copy.root, list.root.token!, worktree('add-export'));
    assert.deepEqual(read.reading.documents.map(doc => doc.path), ['background.md', 'tasks/01-core.md', 'tasks/02-interface.md', 'tasks/03-docs.md', 'release-notes.md']);
    assert.equal(read.completeness.complete, false);
    assert.ok(read.reading.gaps.some(gap => gap.file === 'changes/add-export/sketch.md'), JSON.stringify(read.reading.gaps));
  } finally { await h.close(); }
});

test('a custom schema file behind a link is listed as not read, and the reading is not complete', { skip: skipWindows }, async () => {
  const h = await startHarness(RELEASES[0]!);
  try {
    const copy = h.addRoot('custom-schema', { name: 'custom-linked' });
    const file = path.join(copy.root, 'openspec', 'changes', 'add-export', 'sketch.md');
    rmSync(file); symlinkSync('background.md', file);
    const list = await listing(h.commands, copy.root);
    const token = list.root.token!;
    const read = await reading(h.commands, copy.root, token, worktree('add-export'));
    const sketch = read.reading.documents.find(doc => doc.path === 'sketch.md');
    assert.deepEqual([sketch?.state, sketch?.reason], ['not-read', 'file-linked']);
    assert.ok(read.completeness.reasons.includes('file-linked'));
    const page = await h.commands.post('document', { ...bodyOf(copy.root, token, worktree('add-export')), document: sketch!.id });
    assert.equal(page.status, 200);
    assert.equal(page.body.text, '');
    assert.deepEqual(page.body.completeness, { complete: false, reasons: ['file-linked'] });
  } finally { await h.close(); }
});

test('a custom schema read through files alone lists only the default names and never claims to be complete', { skip: skipWindows }, async () => {
  const h = await startHarness(RELEASES[0]!);
  try {
    const copy = h.addRoot('custom-schema', { name: 'custom-files' });
    const list = await listing(h.files, copy.root);
    const read = await reading(h.files, copy.root, list.root.token!, worktree('add-export'));
    assert.equal(read.route.kind, 'file');
    assert.equal(read.route.limitedToDefaultSchema, true);
    // background.md, sketch.md and tasks/*.md exist and are outside the default layout: the reading says it cannot place them.
    assert.deepEqual(read.reading.documents, []);
    assert.equal(read.completeness.complete, false);
    assert.ok(read.completeness.reasons.includes('schema-not-default'));
    assert.equal(list.changes.find(change => change.identity.name === 'add-export')!.stage, 'unknown');
  } finally { await h.close(); }
});

test('a tracked task file the reading could not read is listed as not read, never as a document that reads', { skip: skipWindows || !canMakeUnreadable() }, async () => {
  const h = await startHarness(RELEASES[0]!);
  try {
    const copy = h.addRoot('custom-schema+unreadable');
    const list = await listing(h.commands, copy.root);
    const read = await reading(h.commands, copy.root, list.root.token!, worktree('add-export'));
    const unread = read.reading.taskFiles.filter(file => file.state === 'not-read').map(file => file.file);
    assert.ok(unread.length > 0);
    for (const file of unread) {
      const doc = read.reading.documents.find(d => d.path === file)!;
      assert.deepEqual([doc.kind, doc.state, typeof doc.reason], ['tasks', 'not-read', 'string'], file);
    }
    assert.ok(read.reading.documents.filter(d => d.state === 'listed').every(d => !unread.includes(d.path)));
  } finally { await h.close(); }
});

// ---------------------------------------------------------------------------------------------
// No flag without the dependency
// ---------------------------------------------------------------------------------------------

test('the flag and the routes exist only with the dependencies, and only on a ready service', { skip: skipWindows }, async () => {
  const h = await startHarness(RELEASES[0]!);
  const store = new Store(path.join(h.dir, 'store', 'plain.sqlite'), { create: true });
  const without = await serve(undefined, store);
  try {
    const bare = await without.get('/health');
    assert.equal(bare.status, 200); assert.equal(bare.body.ready, true);
    assert.equal(OPENSPEC_HEALTH_FLAG in bare.body, false);
    const copy = h.addRoot('basic');
    // Without the dependencies a route of the family is an unknown path like any other: same answer, no reading.
    const unknown = await without.raw('/v1/openspec/nothing', { body: JSON.stringify({ directory: copy.root }) });
    for (const route of Object.values(OPENSPEC_ROUTES)) {
      const reply = await without.raw(route, { body: JSON.stringify({ directory: copy.root }) });
      assert.deepEqual(reply, unknown, `${route} is not served`);
      assert.notEqual(reply.status, 200);
    }
    // With them, a ready service advertises the flag; the file-route-only service as wired and the one with a command route alike.
    for (const service of [h.files, h.commands]) assert.equal((await service.get('/health')).body[OPENSPEC_HEALTH_FLAG], OPENSPEC_FLAG_REVISION);
  } finally { await without.close(); store.close(); await h.close(); }

  // A service that is not ready never advertises it, whatever it was given.
  const root = mkdtempSync(path.join(scratch, 'unconfigured-'));
  const env = { PATH: process.env.PATH ?? '/usr/bin:/bin', HOME: path.join(root, 'home'), XDG_CONFIG_HOME: path.join(root, 'config'), XDG_DATA_HOME: path.join(root, 'data') };
  const setup = new SetupController({ env }, () => ({ plugin: '//', guidance: 'g', removal: '//', version: '0.0.0' }));
  const wired: OpenSpecDependencies = { reader: createConfinedReader(), files: createFileRoute(), command: null, evidence: null };
  const unready = await serve(wired, undefined as never, setup);
  try {
    const health = await unready.get('/health');
    assert.equal(health.status, 200); assert.equal(health.body.ready, false);
    assert.equal(OPENSPEC_HEALTH_FLAG in health.body, false);
  } finally { await unready.close(); setup.close(); }
});

// ---------------------------------------------------------------------------------------------
// The service entry itself: ready health, the routes over files where no command is installed, no process, no runtime folder
// ---------------------------------------------------------------------------------------------

/** A hook for `NODE_OPTIONS` that appends one line per child-process start and per folder creation, in every thread and child. */
const OBSERVER = `
import cp from 'node:child_process';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { isMainThread } from 'node:worker_threads';
const log = process.env.OBSERVER_LOG;
const append = fs.appendFileSync.bind(fs);
const where = isMainThread ? 'main' : 'worker';
const note = line => { try { append(log, line + '\\n'); } catch { /* the log is best effort */ } };
for (const name of ['spawn', 'spawnSync', 'exec', 'execSync', 'execFile', 'execFileSync', 'fork']) {
  const original = cp[name];
  cp[name] = function (...args) { note('process ' + name + ' ' + where + ' ' + String(args[0])); return original.apply(this, args); };
}
for (const [host, names] of [[fs, ['mkdir', 'mkdirSync', 'mkdtemp', 'mkdtempSync']], [fs.promises, ['mkdir', 'mkdtemp']]]) {
  for (const name of names) {
    const original = host[name];
    host[name] = function (...args) { note('folder ' + name + ' ' + where + ' ' + String(args[0])); return original.apply(this, args); };
  }
}
syncBuiltinESMExports();
`;

async function freePort(): Promise<number> {
  const reservation = createServer(); reservation.listen(0, '127.0.0.1'); await once(reservation, 'listening');
  const port = (reservation.address() as { port: number }).port;
  await new Promise<void>(resolve => reservation.close(() => resolve()));
  return port;
}
const sleep = (ms: number): Promise<void> => new Promise(resolve => setTimeout(resolve, ms));

test('the hook that watches for started processes and created folders sees them in the main thread and in a worker', { skip: skipWindows }, async () => {
  const dir = unique('observer-control');
  mkdirSync(dir);
  const observer = path.join(dir, 'observer.mjs'); const log = path.join(dir, 'log.txt');
  writeFileSync(observer, OBSERVER);
  const code = [
    "import cp from 'node:child_process'; import fs from 'node:fs'; import { Worker } from 'node:worker_threads';",
    "cp.spawnSync('true'); fs.mkdirSync(process.env.CONTROL_FOLDER);",
    "const worker = new Worker(\"import cp from 'node:child_process'; cp.spawnSync('true');\", { eval: true });",
    "await new Promise(resolve => worker.on('exit', resolve));",
  ].join('\n');
  const run = spawnSync(process.execPath, ['--input-type=module', '--eval', code], {
    env: { PATH: process.env.PATH, NODE_OPTIONS: `--import=${pathToFileURL(observer).href}`, OBSERVER_LOG: log, CONTROL_FOLDER: path.join(dir, 'made') }, encoding: 'utf8',
  });
  assert.equal(run.status, 0, run.stderr);
  const lines = readFileSync(log, 'utf8').split('\n').filter(Boolean);
  assert.ok(lines.some(line => line.startsWith('process spawnSync main')), lines.join('\n'));
  assert.ok(lines.some(line => line.startsWith('process spawnSync worker')), lines.join('\n'));
  assert.ok(lines.some(line => line.startsWith('folder mkdirSync main')), lines.join('\n'));
});

function directoryNames(roots: readonly string[]): string[] {
  const out: string[] = [];
  const visit = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) { out.push(path.join(dir, entry.name)); visit(path.join(dir, entry.name)); }
    }
  };
  for (const root of roots) visit(root);
  return out.sort();
}

test('the service entry answers the routes over files when no command is installed, and starts no process and creates no runtime folder', { skip: skipWindows }, async () => {
  mkdirSync('/tmp/opencode', { recursive: true });
  const root = mkdtempSync('/tmp/opencode/openspec-integration-');
  const { env, binding } = createFixtureBinding(root);
  const copy = copyRoot('basic', path.join(root, 'roots'));
  const recorded = path.join(copy.realRoot, 'openspec', 'changes', 'add-export', 'tasks.md');
  // One reported plan whose recorded document is the change's task file, seeded before the service starts.
  const actor: Actor = { sourceId: binding.source.id, sessionId: 'session-one', agent: 'build', directory: copy.realRoot, projectId: 'project-sample', parentId: null, ancestry: [], verifiedSource: true };
  const seeding = new Store(binding.database);
  try {
    seeding.apply({
      op: 'start', plan: 'P-one', oid: 'seed-1', rev: 0, title: 'Export plan', source: recorded,
      items: [item('a', 'Add the export command', 'done'), item('b', 'Write the output file', 'done'), item('c', 'Report errors')],
    }, actor, { state: 'captured', path: recorded, canonicalPath: recorded, text: 'plan', hash: digest('plan'), checkedAt: '2026-01-01T00:00:00.000Z' });
  } finally { seeding.close(); }

  // The stand-in is installed but not on the search path, which holds one empty folder: the command is not found, so the read
  // answers through files and nothing is started. (The wired command route over the stand-in is proved in windows-no-process.)
  const record = path.join(root, 'standin-record.jsonl');
  installStandin({ prefix: path.join(root, 'prefix'), record, release: RELEASES[0]! });
  const emptyBin = path.join(root, 'empty-bin'); mkdirSync(emptyBin);
  const observer = path.join(root, 'observer.mjs'); const log = path.join(root, 'observer-log.txt');
  writeFileSync(observer, OBSERVER);
  const port = await freePort();
  const entry = fileURLPath('../../service/main.ts');
  const child: ChildProcess = spawn(process.execPath, ['--experimental-strip-types', '--no-warnings', entry], {
    env: {
      ...env, PATH: emptyBin, OPENCHAMBER_SERVICE_PORT: String(port), OPENCHAMBER_SERVICE_TOKEN: TOKEN,
      NODE_OPTIONS: `--import=${pathToFileURL(observer).href}`, OBSERVER_LOG: log,
    }, stdio: 'ignore',
  });
  let exited = false; child.once('exit', () => { exited = true; });
  const request = async (route: string, body?: unknown): Promise<Wire> => {
    const response = await fetch(`http://127.0.0.1:${port}${route}`, {
      method: body === undefined ? 'GET' : 'POST', headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(8000),
    });
    const text = await response.text(); if (body !== undefined) seen.push(text);
    return { status: response.status, body: JSON.parse(text) };
  };
  try {
    // Ready: the service answers health, then the first store request makes it ready.
    let health: Wire | undefined;
    for (const deadline = Date.now() + 15_000; Date.now() < deadline;) {
      assert.equal(exited, false, 'the service stayed up');
      try { await request('/v1/plans'); health = await request('/health'); if (health.body.ready === true) break; } catch { /* not listening yet */ }
      await sleep(50);
    }
    assert.equal(health?.body.ready, true, 'the service became ready');
    assert.equal(health!.body[OPENSPEC_HEALTH_FLAG], OPENSPEC_FLAG_REVISION, 'ready health advertises the flag');
    const plans = (await request('/v1/plans')).body;
    const storeId: string = plans.storeId; const binder = plans.sourceBinding;

    const quiet = [env.HOME!, env.XDG_CONFIG_HOME!, env.XDG_DATA_HOME!, env.XDG_STATE_HOME!, env.XDG_CACHE_HOME!, env.XDG_RUNTIME_DIR!, env.TMPDIR!];
    const foldersBefore = directoryNames(quiet);

    // Reader and file route: the change listing, a change and a document, over files only.
    const before = snapshotTree(copy.root);
    const list = await request(OPENSPEC_ROUTES.changes, { directory: copy.root });
    assert.equal(list.status, 200, JSON.stringify(list.body));
    assert.deepEqual([list.body.route.kind, list.body.route.reason, list.body.stores.reason], ['file', 'command-not-found', 'stores-need-command']);
    assert.deepEqual(byName(list.body.changes), ['add-export', 'outline-only', 'trim-notes']);
    const token = list.body.root.token as string;
    const change = await request(OPENSPEC_ROUTES.change, bodyOf(copy.root, token, worktree('add-export')));
    assert.deepEqual([change.status, change.body.reading.taskCounts.checked, change.body.reading.taskCounts.total], [200, 2, 4]);
    const doc = change.body.reading.documents.find((entry: { kind: string }) => entry.kind === 'proposal');
    const page = await request(OPENSPEC_ROUTES.document, { ...bodyOf(copy.root, token, worktree('add-export')), document: doc.id });
    assert.deepEqual([page.status, page.body.path], [200, doc.path]); assert.ok(page.body.text.length > 0);
    // Evidence: the lookup reads the service's own Store (taken for the request) and links the seeded plan.
    const evidence = await request(OPENSPEC_ROUTES.evidence, { ...bodyOf(copy.root, token, worktree('add-export')), storeId, binding: binder });
    assert.equal(evidence.status, 200, JSON.stringify(evidence.body));
    assert.equal(evidence.body.available, true, JSON.stringify(evidence.body));
    assert.deepEqual(evidence.body.plans.map((plan: { plan: { plan: string } }) => plan.plan.plan), ['P-one']);
    assert.deepEqual(evidence.body.matched.map((match: { task: { line: number } }) => match.task.line).sort(), [3, 4, 5]);
    // The other routes of the service still answer beside them.
    assert.equal((await request('/v1/setup')).status, 200);
    assert.equal((await request('/health')).body[OPENSPEC_HEALTH_FLAG], OPENSPEC_FLAG_REVISION);

    assert.deepEqual(snapshotTree(copy.root), before, 'the root is unchanged');
    // Nothing was started and no folder was made: not by a process call in any thread, not by a runtime folder anywhere, and the stand-in saw no call.
    const lines = existsSync(log) ? readFileSync(log, 'utf8').split('\n').filter(Boolean) : [];
    assert.deepEqual(lines.filter(line => line.startsWith('process ')), [], 'no process was started');
    assert.deepEqual(lines.filter(line => line.includes('agent-progress-runtime')), [], 'no runtime folder was made');
    assert.equal(existsSync(record), false, 'the command was never started');
    assert.deepEqual(directoryNames(quiet), foldersBefore, 'no folder appeared under the state, data, cache or home folders');
    assert.ok(!directoryNames(quiet).some(folder => folder.includes('agent-progress-runtime')));
  } finally {
    if (!exited) {
      const done = once(child, 'exit'); child.kill('SIGTERM');
      const timer = setTimeout(() => child.kill('SIGKILL'), 3000);
      try { await done; } finally { clearTimeout(timer); }
    }
    copy.remove(); rmSync(root, { recursive: true, force: true });
  }
});

test('the service entry logs first-command cleanup and refusals without disclosing local names', { skip: skipWindows, timeout: 30_000 }, async () => {
  mkdirSync('/tmp/opencode', { recursive: true });
  const fixture = mkdtempSync('/tmp/opencode/openspec-observer-');
  const { env } = createFixtureBinding(fixture);
  const copy = copyRoot('basic', path.join(fixture, 'roots'));
  const before = snapshotTree(copy.root);
  const record = path.join(fixture, 'standin-record.jsonl');
  const install = installStandin({ prefix: path.join(fixture, 'prefix'), record, release: RELEASES[0]!, roots: { [copy.realRoot]: 'basic' } });

  const runs = path.join(env.XDG_STATE_HOME!, RUNTIME_FOLDER.name, RUNTIME_FOLDER.runsName);
  mkdirSync(runs, { recursive: true, mode: 0o700 });
  const old = path.join(runs, 'a'.repeat(RUNTIME_FOLDER.nameBytes * 2));
  const retained = path.join(runs, 'synthetic-retained-name');
  const past = new Date(Date.now() - RUN_FOLDER_CLEAR_AFTER_MS - 60_000);
  for (const dir of [old, retained]) { mkdirSync(dir); utimesSync(dir, past, past); }
  chmodSync(runs, 0o720);

  const port = await freePort();
  const child = spawn(process.execPath, ['--experimental-strip-types', '--no-warnings', fileURLPath('../../service/main.ts')], {
    env: {
      ...env, PATH: [install.searchDir, path.dirname(process.execPath)].join(path.delimiter),
      OPENCHAMBER_SERVICE_PORT: String(port), OPENCHAMBER_SERVICE_TOKEN: TOKEN,
    },
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  let stderr = '';
  child.stderr.setEncoding('utf8').on('data', chunk => { stderr += chunk; });
  const closed = once(child, 'close');
  const request = (route: string, body?: unknown) => fetch(`http://127.0.0.1:${port}${route}`, {
    method: body === undefined ? 'GET' : 'POST', headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(8000),
  });
  const list = async () => {
    const reply = await request(OPENSPEC_ROUTES.changes, { directory: copy.root });
    const text = await reply.text();
    assert.equal(reply.status, 200, text);
    assert.ok(!text.includes('run-folder-clear') && !text.includes('run-folder-acquire-refused'));
    return JSON.parse(text).route;
  };
  try {
    let ready = false;
    for (const deadline = Date.now() + 8000; !ready && Date.now() < deadline;) {
      assert.equal(child.exitCode, null, 'the service stayed up');
      try { ready = (await request('/health')).ok; } catch { /* not listening yet */ }
      if (!ready) await sleep(25);
    }
    assert.ok(ready);
    const refused = await list();
    assert.deepEqual([refused.kind, refused.reason], ['file', 'runtime-folder-unusable']);
    const refusedAgain = await list();
    assert.deepEqual([refusedAgain.kind, refusedAgain.reason], ['file', 'runtime-folder-unusable']);
    assert.equal(existsSync(record), false);
    assert.equal(existsSync(old), true);
    chmodSync(runs, 0o700);
    const reads = await Promise.all([list(), list()]);
    assert.deepEqual(reads.map(route => route.kind), ['command', 'command']);
    assert.equal(existsSync(old), false);
    assert.equal(existsSync(retained), true);
    assert.deepEqual(snapshotTree(copy.root), before);
  } finally {
    child.kill('SIGTERM');
    const timer = setTimeout(() => child.kill('SIGKILL'), 3000);
    try { await closed; } finally { clearTimeout(timer); rmSync(fixture, { recursive: true, force: true }); }
  }
  const prefix = 'agent-progress-openspec ';
  const events = stderr.split('\n').filter(line => line.startsWith(prefix)).map(line => JSON.parse(line.slice(prefix.length)));
  assert.deepEqual(events, [
    { kind: 'run-folder-clear', state: 'unexamined', cleared: 0, retained: {} },
    { kind: 'run-folder-acquire-refused', reason: 'runtime-folder-unusable' },
    { kind: 'run-folder-clear', state: 'examined', cleared: 1, retained: { 'name-not-pattern': 1 } },
  ]);
  assert.ok(!stderr.includes(fixture) && !stderr.includes(path.basename(old)) && !stderr.includes(path.basename(retained)));
});

function fileURLPath(relative: string): string { return new URL(relative, import.meta.url).pathname; }

// ---------------------------------------------------------------------------------------------
// The committed fixtures
// ---------------------------------------------------------------------------------------------

test('the committed fixture roots and stores are unchanged in bytes, names and times after every case', () => {
  assert.deepEqual(snapshotTree(ROOTS_DIR), committedBefore.roots);
  assert.deepEqual(snapshotTree(STORES_DIR), committedBefore.stores);
});

after(() => { /* no reply of this file carries a forbidden key or names a scratch folder */
  for (const text of seen) {
    assert.ok(!text.includes(scratch), 'a reply names the scratch folder');
    try { assert.deepEqual(findForbiddenKeys(JSON.parse(text)), []); } catch (error) { if (!(error instanceof SyntaxError)) throw error; }
  }
});
