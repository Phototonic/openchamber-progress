import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createBeadsCommands, type BeadsEvent, type BeadsFolderSource, type BeadsRead } from '../../service/beads-cli.ts';
import { beadsGraphReply, beadsRootsReply } from '../../service/beads-model.ts';
import {
  BEADS_TESTED_RELEASES, classifyBeads, isBeadsStoreFileName, parseBdBlocked, parseBdList, parseBdReady, parseBdStatuses, parseBeadsGraphReply, parseBeadsMetadata, parseBeadsRootsReply,
  type BdReads, type BeadsReadiness, type BeadsStore,
} from '../../shared/beads.ts';

// Opt-in: the official `bd` programs, through the service's own resolver, runner, parsers and model.
//
//   AP_BEADS_REAL_ROOT  a folder that holds one program per release (`<root>/<release>/bd`). Not set: this file is skipped.
//                       When set, every tested release must be there. `1.3.4`, if present, makes the store of another schema.
//
// bd runs with a disposable home and metrics off, on a store that tests/fixtures/beads/seed.sh makes for this test, and it
// reads a throwaway copy of that. Run the file without a network all the same (`unshare --net` or the like).

const root = process.env.AP_BEADS_REAL_ROOT;
const skip = root === undefined ? 'AP_BEADS_REAL_ROOT is not set (no real bd to run)' : process.platform !== 'linux' ? 'seed.sh needs bash and GNU date' : false;
const program = (release: string): string => path.join(root!, release, 'bd');
const skipOld = skip || (existsSync(program('1.3.4')) ? false : '1.3.4 is not in AP_BEADS_REAL_ROOT');
const scratch = skip ? '' : mkdtempSync(path.join(realpathSync(tmpdir()), 'beads-real-'));
after(() => { if (scratch) rmSync(scratch, { recursive: true, force: true }); });
let counter = 0;
const unique = (prefix: string): string => { const folder = path.join(scratch, `${prefix}-${++counter}`); mkdirSync(folder, { mode: 0o700 }); return folder; };
const quiet = { BD_DISABLE_METRICS: '1', BD_DISABLE_EVENT_FLUSH: '1', DOLT_DISABLE_EVENT_FLUSH: '1', DO_NOT_TRACK: '1', GIT_CONFIG_NOSYSTEM: '1' };

/** A new project folder with a store made by `release`. */
function seeded(release: string, command: string, args: string[]): string {
  const project = unique('project'), home = unique('home');
  writeFileSync(path.join(home, '.gitconfig'), '[user]\n name = Synthetic\n email = synthetic@example.invalid\n');
  const run = spawnSync(command, args, { cwd: project, env: { ...quiet, HOME: home, TMPDIR: home, PATH: '/usr/bin:/bin', BD: program(release) }, encoding: 'utf8', timeout: 100_000 });
  assert.equal(run.status, 0, run.stderr);
  return project;
}

/** A stand-in for the copy unit: known store files, a rebuilt metadata file, and the four folders. */
function privateFolder(project: string | null): { base: string; folder: BeadsFolderSource & { release(): Promise<void> } } {
  const base = unique('run');
  const [store, home, work, temporary] = ['store', 'home', 'work', 'tmp'].map(name => { const folder = path.join(base, name); mkdirSync(folder, { mode: 0o700 }); return folder; }) as [string, string, string, string];
  if (project !== null) {
    const beads = path.join(project, '.beads');
    const metadata = parseBeadsMetadata(readFileSync(path.join(beads, 'metadata.json'), 'utf8'));
    assert.ok(metadata.ok);
    const { database, projectId } = metadata.value;
    writeFileSync(path.join(store, 'metadata.json'), JSON.stringify({ database: 'dolt', backend: 'dolt', dolt_mode: 'embedded', dolt_database: database, project_id: projectId }), { mode: 0o600 });
    writeFileSync(path.join(store, 'config.yaml'), '', { mode: 0o600 });
    const from = path.join(beads, 'embeddeddolt', database, '.dolt'), to = path.join(store, 'embeddeddolt', database, '.dolt');
    for (const folder of ['noms', 'noms/oldgen']) {
      mkdirSync(path.join(to, folder), { recursive: true, mode: 0o700 });
      if (existsSync(path.join(from, folder))) for (const name of readdirSync(path.join(from, folder)).filter(isBeadsStoreFileName)) copyFileSync(path.join(from, folder, name), path.join(to, folder, name));
    }
    writeFileSync(path.join(to, 'repo_state.json'), JSON.stringify({ head: 'refs/heads/main', remotes: {}, backups: {}, branches: {} }), { mode: 0o600 });
  }
  const run = { directory: work, environment: { HOME: home, BEADS_DIR: store, TMPDIR: temporary }, unchanged: async () => true, release: async () => ({ removed: false, diagnostic: null }) };
  return { base, folder: { acquire: async () => ({ ok: true, run }), release: async () => undefined } };
}

function commandsOf(release: string) {
  const events: BeadsEvent[] = [];
  return { commands: createBeadsCommands({ env: { PATH: path.dirname(program(release)) }, observe: event => events.push(event) }), events };
}
async function readStore(release: string, project: string) {
  const { commands, events } = commandsOf(release), signal = new AbortController().signal;
  const blank = privateFolder(null);
  const checked = await commands.check({ excluded: [project], blank: async () => ({ ok: true, folder: blank.folder }), signal });
  assert.equal(checked.kind, 'ok', JSON.stringify(checked));
  const { bd } = checked as Extract<typeof checked, { kind: 'ok' }>;
  assert.equal(bd.version, release);
  assert.deepEqual(readdirSync(path.join(blank.base, 'store')), [], 'the version check makes no store');
  const copy = privateFolder(project);
  const result = await commands.read({ bd, copy: copy.folder, signal });
  await commands.drain();
  assert.deepEqual([readdirSync(copy.base).sort(), readdirSync(path.join(copy.base, 'work'))], [['home', 'store', 'tmp', 'work'], []]);
  return { result, events };
}
const readingOf = (result: BeadsRead) => { assert.equal(result.kind, 'read'); return (result as Extract<BeadsRead, { kind: 'read' }>).reading; };

const fixture = (name: string): string => readFileSync(new URL(`../fixtures/beads/relationships/${name}.json`, import.meta.url), 'utf8');
function value<T>(result: { ok: true; value: T } | { ok: false; reason: string }): T { assert.ok(result.ok, JSON.stringify(result)); return result.value; }
/** The states by id, for comparing two stores: a gate is named by its title, because its id is random, and dates, which follow the time zone of the machine that made the store, are left out. */
function statesOf(reads: BdReads, now: number): Record<string, BeadsReadiness> {
  const gates = new Map(reads.issues.filter(issue => issue.facts.gate).map(issue => [issue.facts.id, `gate:${issue.facts.title.text}`] as const));
  const plain = (_key: string, item: unknown): unknown => (typeof item !== 'string' ? item : /^\d{4}-\d\d-\d\dT/.test(item) ? 'date' : gates.get(item) ?? item);
  return Object.fromEntries(JSON.parse(JSON.stringify([...classifyBeads(reads, now)]), plain) as [string, BeadsReadiness][]);
}

test('every tested release reads the seeded store alike, and as the recorded replies say', { skip }, async t => {
  const project = seeded('1.4.2', 'bash', [fileURLToPath(new URL('../fixtures/beads/seed.sh', import.meta.url))]);
  const recorded: BdReads = { issues: value(parseBdList(fixture('list'))), ready: value(parseBdReady(fixture('ready'))), blocked: value(parseBdBlocked(fixture('blocked'))), statuses: value(parseBdStatuses(fixture('statuses'))) };
  const expected = statesOf(recorded, Date.parse('2027-06-01T00:00:00Z'));
  for (const release of BEADS_TESTED_RELEASES) {
    await t.test(release, async () => {
      const { result, events } = await readStore(release, project);
      const reading = readingOf(result), now = Date.now();
      assert.deepEqual(reading.reasons, []);
      assert.deepEqual(events.filter(event => event.kind !== 'release'), []);
      assert.deepEqual(statesOf(reading.reads!, now), expected);

      const store: Extract<BeadsStore, { state: 'ready' }> = { state: 'ready', id: { token: 'A'.repeat(43), projectId: 'tb', database: 'tb' }, location: 'project', version: release };
      const roots = beadsRootsReply(store, reading, { closed: false }, now), graph = beadsGraphReply(store, reading, 'tb-epic', now);
      assert.deepEqual(value(parseBeadsRootsReply(JSON.stringify(roots))), roots);
      assert.deepEqual(value(parseBeadsGraphReply(JSON.stringify(graph), { directory: '/workspace/sample', store: store.id, root: 'tb-epic' })), graph);
      assert.deepEqual([roots.roots.map(row => row.issue.id).sort(), graph.result.state, graph.completeness.complete], [['tb-epic', 'tb-near'], 'read', true]);
    });
  }
});

test('a store of an older bd is a schema mismatch for every tested release, and is not tried again', { skip: skipOld }, async () => {
  const project = seeded('1.3.4', program('1.3.4'), ['init', '--prefix', 'old', '--non-interactive']);
  for (const release of BEADS_TESTED_RELEASES) {
    const { result, events } = await readStore(release, project);
    assert.deepEqual(readingOf(result), { reads: null, reasons: ['store-schema-mismatch'] }, release);
    assert.deepEqual(events.map(event => event.kind), ['release', 'failed', 'release']);
  }
});

test('another release is not used and is named', { skip: skipOld }, async () => {
  const { commands } = commandsOf('1.3.4');
  assert.deepEqual(await commands.check({ excluded: [], blank: async () => ({ ok: true, folder: privateFolder(null).folder }), signal: new AbortController().signal }), { kind: 'refused', reason: 'version-not-tested', version: '1.3.4' });
});
