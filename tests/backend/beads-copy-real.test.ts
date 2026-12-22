import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createBeadsCopies, type BeadsCopy } from '../../service/beads-copy.ts';
import { createBeadsStores, type FoundBeadsStore } from '../../service/beads-store.ts';
import { BEADS_COMMANDS, BEADS_ENVIRONMENT, BEADS_RUN_FOLDER, BEADS_SCHEMA_MIGRATION, isBeadsRelease, type BeadsCommand } from '../../shared/beads.ts';
import { RUNTIME_FOLDER } from '../../shared/openspec.ts';
import { snapshot } from './beads-fixture.ts';

// Opt-in: real stores and the real `bd`, to prove that a private copy answers as the store itself does.
//
//   AP_BEADS_REAL_DIRS      folders that each hold one `bd` (`bd.exe` on Windows) of a tested release, joined with the
//                           system's path delimiter. Not set: this file is skipped.
//   AP_BEADS_REAL_REQUIRED  `1` makes a missing command a failure instead of a skip.
//
// Every store is made here, in a temporary folder with a disposable home and metrics off. Run it offline.

const dirs = (process.env.AP_BEADS_REAL_DIRS ?? '').split(path.delimiter).filter(Boolean);
const skip = dirs.length === 0 && process.env.AP_BEADS_REAL_REQUIRED !== '1' ? 'AP_BEADS_REAL_DIRS is not set (no installed command to run)' : false;
const scratch = skip ? '' : mkdtempSync(path.join(realpathSync.native(tmpdir()), 'beads-real-'));
after(() => { if (scratch) rmSync(scratch, { recursive: true, force: true }); });
const READS = ['list', 'ready', 'blocked', 'statuses'] as const satisfies readonly BeadsCommand[];

test('at least one command is installed when it is required', { skip }, () => assert.ok(dirs.length > 0));

for (const [index, dir] of (skip ? [] : dirs).entries()) test(`a private copy answers as the store does (command ${index + 1})`, { timeout: 180_000 }, async t => {
  const command = path.join(dir, process.platform === 'win32' ? 'bd.exe' : 'bd');
  const root = path.join(scratch, String(index));
  const home = path.join(root, 'home'), project = path.join(root, 'project'), state = path.join(root, 'state'), neutral = path.join(root, 'neutral');
  for (const folder of [home, project, state, neutral]) mkdirSync(folder, { recursive: true, mode: 0o700 });
  const system = Object.fromEntries(['PATH', 'SystemRoot', 'ComSpec'].flatMap(name => process.env[name] === undefined ? [] : [[name, process.env[name]!]]));
  const bd = (args: readonly string[], cwd: string, environment: Record<string, string>) => new Promise<string>((resolve, reject) => {
    execFile(command, [...args], { cwd, env: { ...system, HOME: home, USERPROFILE: home, TMPDIR: neutral, TEMP: neutral, TMP: neutral, ...BEADS_ENVIRONMENT, ...environment }, maxBuffer: 64 * 1024 * 1024, windowsHide: true },
      (error, stdout, stderr) => error ? reject(new Error(`bd ${args[0]} failed: ${stderr.length} bytes of error output`)) : resolve(stdout));
  });
  const inProject = (...args: string[]) => bd(args, project, {});
  const titles = (reply: string): string[] => (JSON.parse(reply) as { data: { title: string }[] }).data.map(row => row.title).sort();

  const environment = process.platform === 'win32' ? { platform: 'windows' as const, localAppData: state, protectedFolders: [] } : { platform: 'posix' as const, xdgStateHome: state, protectedFolders: [] };
  const left: string[] = [];
  const copies = createBeadsCopies({ environment, observe: event => { if (event.kind === 'left') left.push(event.diagnostic); } });
  const stores = createBeadsStores();
  const found = async (): Promise<FoundBeadsStore> => { const search = await stores.find({ directory: project }); assert.ok(search.state === 'ready', JSON.stringify(search)); return search.store; };
  /** The replies from a private copy, all commands at once in it. */
  const read = async (copy: BeadsCopy, commands: readonly BeadsCommand[]): Promise<string[]> => {
    try {
      return await Promise.all(commands.map(async name => {
        const use = await copy.acquire();
        assert.ok(use.ok);
        try { return await bd(BEADS_COMMANDS[name], use.run.directory, use.run.environment); } finally { await use.run.release(true); }
      }));
    } finally { await copy.release(); }
  };

  await inProject('init', '--prefix', 'demo', '--non-interactive', '--skip-hooks');
  for (let n = 1; n <= 4; n++) await inProject('create', '--id', `demo-${n}`, '--title', `Task ${n}`);
  await inProject('dep', 'add', 'demo-2', 'demo-1');

  const store = await found();
  const blank = await copies.blank(store);
  assert.ok(blank.ok);
  const use = await blank.folder.acquire();
  assert.ok(use.ok);
  const version = JSON.parse(await bd(BEADS_COMMANDS.version, use.run.directory, use.run.environment)).data;
  assert.ok(isBeadsRelease(version.version));
  // 1.4.0 does not say which schema it has.
  if (version.version !== '1.4.0') assert.equal(version.latest_schema_migration, BEADS_SCHEMA_MIGRATION);
  await use.run.release(true);
  assert.deepEqual(await blank.folder.release(), { removed: true, diagnostic: null });

  /** An idle store: read from a private copy, then directly, in a second full copy because a direct read rewrites files. */
  const compare = async (what: string): Promise<void> => {
    const before = snapshot(path.join(project, '.beads'));
    const mark = await store.mark();
    const copy = await copies.copy(store);
    assert.ok(copy.ok, JSON.stringify(copy));
    assert.deepEqual(mark, { ok: true, mark: copy.copy.mark });
    const replies = await read(copy.copy, READS);
    assert.deepEqual(snapshot(path.join(project, '.beads')), before, `${what}: the source is unchanged`);
    assert.deepEqual(await store.mark(), mark);
    const direct = path.join(root, `direct-${what}`);
    cpSync(path.join(project, '.beads'), direct, { recursive: true });
    for (const [n, name] of READS.entries()) assert.equal(replies[n], await bd(BEADS_COMMANDS[name], neutral, { BEADS_DIR: direct }), `${what}: ${name}`);
  };
  await compare('new');

  // Copies while another program writes: each must hold the issues of one moment, so 1 to some number without a gap.
  let writing = true;
  const writes = (async () => { for (let n = 5; n <= 24; n++) await inProject('create', '--id', `demo-${n}`, '--title', `Task ${n}`); })().finally(() => { writing = false; });
  let good = 0, changing = 0, highest = 0;
  while (writing) {
    const copy = await copies.copy(store);
    if (!copy.ok) { assert.equal(copy.reason, 'store-changing'); changing++; continue; }
    const [list] = await read(copy.copy, ['list']);
    const count = titles(list!).length;
    assert.deepEqual(titles(list!), Array.from({ length: count }, (_, n) => `Task ${n + 1}`).sort());
    assert.ok(count >= highest, 'a later copy is not older');
    highest = count;
    good++;
  }
  await writes;
  assert.ok(good >= 5 && good > changing, `${good} good, ${changing} changing`);
  assert.ok(highest > 4, 'copies were made during the writes');
  await compare('written');

  // `bd gc` moves everything into new files.
  let collecting = true;
  const collect = inProject('gc', '--force').finally(() => { collecting = false; });
  let during = 0;
  while (collecting) {
    const copy = await copies.copy(store);
    if (!copy.ok) { assert.equal(copy.reason, 'store-changing'); continue; }
    assert.equal(titles((await read(copy.copy, ['list']))[0]!).length, 24);
    during++;
  }
  await collect;
  await compare('collected');

  await copies.shutdown();
  assert.deepEqual(left, []);
  const runs = path.join(state, RUNTIME_FOLDER.name, BEADS_RUN_FOLDER.parentName);
  assert.equal(existsSync(runs), true);
  assert.deepEqual(readdirSync(runs), []);
  t.diagnostic(`bd ${version.version}: ${good} copies during 20 writes (${changing} given up), ${during} during gc`);
});
