import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile, spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { closeSync, cpSync, existsSync, mkdirSync, openSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createBeadsCopies, type BeadsCopy } from '../../service/beads-copy.ts';
import { createBeadsStores, type FoundBeadsStore } from '../../service/beads-store.ts';
import { BEADS_COMMANDS, BEADS_ENVIRONMENT, BEADS_RUN_FOLDER, BEADS_SCHEMA_MIGRATION, BEADS_TESTED_RELEASES, type BeadsCommand } from '../../shared/beads.ts';
import { RUNTIME_FOLDER } from '../../shared/openspec.ts';
import { nomsOf, snapshot } from './beads-fixture.ts';
import { foldersIn, inProject, initialized, program, runtimeIn, skip, unique, userIn, withoutPaths } from './beads-real.ts';

// Opt-in (see beads-real.ts): real stores and the real `bd`, to prove that a private copy answers as the store itself does,
// and that nothing of it stays.

const windows = process.platform === 'win32';
const READS = ['list', 'ready', 'blocked', 'statuses'] as const satisfies readonly BeadsCommand[];

const runsIn = (state: string): string[] => readdirSync(path.join(state, RUNTIME_FOLDER.name, BEADS_RUN_FOLDER.parentName));

for (const release of BEADS_TESTED_RELEASES) test(`a private copy answers as the store does (${release})`, { skip, timeout: 300_000 }, async t => {
  const command = program(release);
  const root = unique('copy');
  const home = path.join(root, 'home'), project = path.join(root, 'project'), state = path.join(root, 'state'), neutral = path.join(root, 'neutral');
  for (const folder of [home, project, state, neutral]) mkdirSync(folder, { recursive: true, mode: 0o700 });
  const bd = (args: readonly string[], cwd: string, environment: Record<string, string>) => new Promise<string>((resolve, reject) => {
    execFile(command, [...args], { cwd, env: { ...userIn(home), ...BEADS_ENVIRONMENT, ...environment }, maxBuffer: 64 * 1024 * 1024, windowsHide: true },
      (error, stdout, stderr) => error ? reject(new Error(`bd ${args.join(' ')} failed (${stage}): ${withoutPaths(stderr.slice(-4000))}`)) : resolve(stdout));
  });
  /** Named in a failure. */
  let stage = 'made';
  const inProject = (...args: string[]) => bd(args, project, {});
  const titles = (reply: string): string[] => (JSON.parse(reply) as { data: { title: string }[] }).data.map(row => row.title).sort();

  const left: string[] = [];
  const copies = createBeadsCopies({ environment: runtimeIn(state), observe: event => { if (event.kind === 'left') left.push(event.diagnostic); } });
  const stores = createBeadsStores();
  const found = async (): Promise<FoundBeadsStore> => { const search = await stores.find({ directory: project }); assert.ok(search.state === 'ready', JSON.stringify(search)); return search.store; };
  /** Folders that `bd` made in the homes of its copies. One that the removal does not know would keep the copy. */
  const homes = new Set<string>();
  /** The replies from a private copy, one command after the other, as the service does it: see "Commands and versions" in docs/contracts.md. */
  const read = async (copy: BeadsCopy, commands: readonly BeadsCommand[]): Promise<string[]> => {
    try {
      const replies: string[] = [];
      for (const name of commands) {
        const use = await copy.acquire();
        assert.ok(use.ok);
        try { replies.push(await bd(BEADS_COMMANDS[name], use.run.directory, use.run.environment)); } finally { for (const folder of foldersIn(use.run.environment.HOME!)) homes.add(folder); await use.run.release(true); }
      }
      return replies;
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
  assert.equal(version.version, release);
  // 1.4.0 does not say which schema it has.
  if (release !== '1.4.0') assert.equal(version.latest_schema_migration, BEADS_SCHEMA_MIGRATION);
  await use.run.release(true);
  assert.deepEqual(await blank.folder.release(), { removed: true, diagnostic: null });

  /** An idle store: read from a private copy, then directly, in a second full copy because a direct read rewrites files. */
  const compare = async (what: string): Promise<void> => {
    stage = `${what}, copy`;
    const before = snapshot(path.join(project, '.beads'));
    const mark = await store.mark();
    const copy = await copies.copy(store);
    assert.ok(copy.ok, JSON.stringify(copy));
    assert.deepEqual(mark, { ok: true, mark: copy.copy.mark });
    const replies = await read(copy.copy, READS);
    assert.deepEqual(snapshot(path.join(project, '.beads')), before, `${what}: the source is unchanged`);
    assert.deepEqual(await store.mark(), mark);
    stage = `${what}, direct`;
    const direct = path.join(root, `direct-${what}`);
    cpSync(path.join(project, '.beads'), direct, { recursive: true });
    for (const [n, name] of READS.entries()) assert.equal(replies[n], await bd(BEADS_COMMANDS[name], neutral, { BEADS_DIR: direct }), `${what}: ${name}`);
  };
  await compare('new');

  // Copies while another program writes: each must hold the issues of one moment, so 1 to some number without a gap.
  stage = 'during writes';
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
  stage = 'during gc';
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
  t.diagnostic(`bd ${release} made in its home: ${[...homes].sort().join(', ')}`);
  assert.deepEqual([left, runsIn(state)], [[], []]);
  t.diagnostic(`bd ${release}: ${good} copies during 20 writes (${changing} given up), ${during} during gc`);
});

test('a project and a runtime folder named through a link are the same store, and files that macOS leaves are never copied', { skip: skip || (windows ? 'a link on the way is refused on Windows' : false) }, async () => {
  const folder = unique('linked'), project = initialized('1.4.2', 'demo');
  inProject(project, '1.4.2')(['create', '--title', 'Kept', '--quiet']);
  // macOS names its own temporary folder this way: `/var` leads to `/private/var`.
  const mac = process.platform === 'darwin';
  if (mac) assert.match(folder, /^\/private\/var\//); else symlinkSync(path.dirname(folder), path.join(folder, 'link'));
  const named = (real: string): string => mac ? real.replace(/^\/private/, '') : path.join(folder, 'link', path.basename(real));
  const state = path.join(folder, 'state');
  mkdirSync(state, { mode: 0o700 });
  const copies = createBeadsCopies({ environment: runtimeIn(mac ? named(state) : path.join(folder, 'link', path.basename(folder), 'state')) });
  const stores = createBeadsStores();
  const direct = await stores.find({ directory: project }), search = await stores.find({ directory: named(project) });
  assert.ok(direct.state === 'ready' && search.state === 'ready', JSON.stringify([direct, search]));
  assert.deepEqual(search.store.id, direct.store.id);

  const before = snapshot(project);
  const copy = await copies.copy(search.store);
  assert.ok(copy.ok, JSON.stringify(copy));
  const use = await copy.copy.acquire();
  assert.ok(use.ok);
  // What macOS puts beside each file on a volume that cannot hold its attributes, and Finder in a folder it shows.
  const inside = use.run.environment.BEADS_DIR!;
  for (const where of [inside, use.run.environment.HOME!, use.run.directory]) for (const name of ['._manifest', '.DS_Store']) writeFileSync(path.join(where, name), 'synthetic');
  await use.run.release(true);
  assert.deepEqual([await copy.copy.release(), runsIn(state)], [{ removed: true, diagnostic: null }, []]);
  assert.deepEqual(snapshot(project), before);

  // In the store itself they are passed over: the same mark, and a copy without them.
  for (const name of ['._manifest', '.DS_Store']) for (const where of ['', 'oldgen']) writeFileSync(path.join(nomsOf(project), where, name), 'synthetic');
  const strewn = snapshot(project);
  const clean = await copies.copy(search.store);
  assert.ok(clean.ok, JSON.stringify(clean));
  assert.equal(clean.copy.mark, copy.copy.mark);
  const reading = await clean.copy.acquire();
  assert.ok(reading.ok);
  assert.deepEqual(readdirSync(reading.run.environment.BEADS_DIR!, { recursive: true, encoding: 'utf8' }).filter(name => /^\./.test(path.basename(name)) && path.basename(name) !== '.dolt'), []);
  const listed = spawnSync(program('1.4.2'), BEADS_COMMANDS.list, { cwd: reading.run.directory, env: { ...userIn(folder), ...BEADS_ENVIRONMENT, ...reading.run.environment }, encoding: 'utf8', timeout: 60_000 });
  assert.equal(listed.status, 0);
  assert.deepEqual((JSON.parse(listed.stdout) as { data: { title: string }[] }).data.map(row => row.title), ['Kept']);
  await reading.run.release(true);
  assert.deepEqual(await clean.copy.release(), { removed: true, diagnostic: null });
  assert.deepEqual(snapshot(project), strewn);
  await copies.shutdown();
  assert.deepEqual(runsIn(state), []);
});

test('a manifest that stays open keeps bd from writing on Windows, and only there', { skip }, () => {
  // Why the service reads that file and closes it at once: `bd` replaces it by a rename.
  const project = initialized('1.4.2', 'demo'), held = openSync(path.join(nomsOf(project), 'manifest'), 'r');
  const create = (): number | null => spawnSync(program('1.4.2'), ['create', '--title', 'One'], { cwd: project, env: { ...userIn(unique('home')), ...BEADS_ENVIRONMENT }, stdio: 'ignore', timeout: 60_000, windowsHide: true }).status;
  try { assert.equal(create() === 0, !windows); } finally { closeSync(held); }
  assert.equal(create(), 0);
});

test('files as the service opens them for a copy do not keep bd from writing or collecting', { skip }, async () => {
  const project = initialized('1.4.2', 'demo'), bd = inProject(project, '1.4.2');
  const search = await createBeadsStores().find({ directory: project });
  assert.ok(search.state === 'ready', JSON.stringify(search));
  for (const args of [['create', '--title', 'One'], ['gc', '--force'], ['create', '--title', 'Two'], ['gc', '--force'], ['create', '--title', 'Three']]) {
    const contents = await search.store.contents();
    assert.ok(contents.state === 'listed' && contents.files.length > 1, JSON.stringify(contents.state));
    const opened = await Promise.all(contents.files.map(file => search.store.open(file)));
    try {
      assert.ok(opened.every(file => file.state === 'open'));
      bd(args);
    } finally { for (const file of opened) if (file.state === 'open') await file.handle.close(); }
    const after = await search.store.contents();
    assert.ok(after.state === 'listed' && after.mark !== contents.mark, args[0]);
  }
});

test('a copy that a scanner or bd still holds is reported, and removed once it is let go', { skip: skip || (windows ? false : 'only Windows refuses to remove a file in use') }, async t => {
  const project = initialized('1.4.2', 'demo'), state = unique('state');
  const left: string[] = [];
  const copies = createBeadsCopies({ environment: runtimeIn(state), observe: event => { if (event.kind === 'left') left.push(event.diagnostic); } });
  const search = await createBeadsStores().find({ directory: project });
  assert.ok(search.state === 'ready', JSON.stringify(search));
  const before = snapshot(project);
  /** Starts a program that says a word once it holds something, and lets go when its input ends. */
  const holder = async (command: string, args: readonly string[], options: { cwd: string; env: Record<string, string> }, ready: (child: ReturnType<typeof spawn>) => Promise<unknown>) => {
    const child = spawn(command, args, { ...options, stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
    const exited = once(child, 'exit');
    t.after(() => { if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL'); });
    await ready(child);
    return async () => { child.stdin!.end(); await exited; };
  };
  const holds: Record<string, (directory: string, environment: Readonly<Record<string, string>>) => Promise<() => Promise<void>>> = {
    // Opened without any sharing, as a scanner may do.
    scanner: (_directory, environment) => holder('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
      "$ErrorActionPreference = 'Stop'; $f = [IO.File]::Open($env:AP_HELD, 'Open', 'Read', 'None'); [Console]::Out.WriteLine('held'); [void][Console]::In.ReadToEnd(); $f.Dispose()"],
    { cwd: state, env: { ...userIn(unique('scanner')), AP_HELD: path.join(environment.BEADS_DIR!, 'metadata.json') } }, child => once(child.stdout!, 'data')),
    // `bd batch` opens the store and waits for its input. Its first lock comes long before that, and a store that goes while
    // it is being opened ends it, so it has to have settled: nothing in the copy has changed for two seconds.
    bd: (directory, environment) => holder(program('1.4.2'), ['batch'], { cwd: directory, env: { ...userIn(environment.HOME!), ...BEADS_ENVIRONMENT, ...environment } }, async child => {
      const lock = path.join(environment.BEADS_DIR!, 'embeddeddolt', 'demo', '.dolt', 'noms', 'LOCK');
      const look = (): string => existsSync(lock) ? readdirSync(path.dirname(environment.BEADS_DIR!), { recursive: true, encoding: 'utf8' }).sort().join() : '';
      let last = '', quiet = 0;
      for (let n = 0; n < 300 && quiet < 20; n++) {
        await new Promise(resolve => setTimeout(resolve, 100));
        const now = look();
        quiet = now !== '' && now === last ? quiet + 1 : 0;
        last = now;
      }
      assert.deepEqual([quiet, child.exitCode], [20, null], 'bd holds the copy');
    }),
  };
  for (const [name, hold] of Object.entries(holds)) {
    const copy = await copies.copy(search.store);
    assert.ok(copy.ok, JSON.stringify(copy));
    const use = await copy.copy.acquire();
    assert.ok(use.ok);
    const letGo = await hold(use.run.directory, use.run.environment);
    await use.run.release(true);
    assert.deepEqual([await copy.copy.release(), runsIn(state).length], [{ removed: false, diagnostic: 'entry-busy' }, 1], name);
    // The next request finds it busy still, and goes on with a folder of its own.
    const next = await copies.blank(search.store);
    assert.ok(next.ok);
    assert.equal(runsIn(state).length, 2, name);
    await letGo();
    await next.folder.release();
    const last = await copies.blank(search.store);
    assert.ok(last.ok);
    assert.equal(runsIn(state).length, 1, `${name}: the held copy is gone`);
    await last.folder.release();
  }
  await copies.shutdown();
  assert.deepEqual([runsIn(state), [...new Set(left)]], [[], ['entry-busy']]);
  assert.deepEqual(snapshot(project), before);
});
