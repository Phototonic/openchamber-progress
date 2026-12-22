import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  BEADS_RUNNER_LIMITS, BEADS_WINDOWS_PASSED, SCHEMA_MISMATCH_TEXT, createBeadsCommands, createBeadsResolver, judgeBdVersion,
  type BeadsCheck, type BeadsCommandFolder, type BeadsCommands, type BeadsCommandsOptions, type BeadsEvent, type BeadsFolderSource, type CheckedBd, type MakeBlankFolder,
} from '../../service/beads-cli.ts';
import { BEADS_COMMANDS, BEADS_ENVIRONMENT, BEADS_LIMITS } from '../../shared/beads.ts';
import type { ChildLike, SpawnOptions } from '../../service/command-process.ts';

// The Beads commands with a recording stand-in for `bd`: a script of that name, started for real, that answers with the
// recorded replies or as the test tells it. The real program is covered by beads-cli-real.test.ts.

const skip = process.platform === 'win32' ? 'the stand-in is a POSIX script' : false;
const scratch = mkdtempSync(path.join(realpathSync(tmpdir()), 'beads-cli-'));
after(() => rmSync(scratch, { recursive: true, force: true }));
let counter = 0;
const unique = (prefix: string): string => { const folder = path.join(scratch, `${prefix}-${++counter}`); mkdirSync(folder); return folder; };
const fixture = (name: string): string => readFileSync(new URL(`../fixtures/beads/relationships/${name}.json`, import.meta.url), 'utf8');
const never = (): AbortSignal => new AbortController().signal;

/** How the stand-in answers one command: the recorded reply unless said otherwise. */
interface Answer { out?: string; bytes?: number; err?: string; code?: number; waitMs?: number }
type Answers = Partial<Record<keyof typeof BEADS_COMMANDS, Answer>>;
interface Record_ { args: string[]; env: Record<string, string>; cwd: string; at: 'start' | 'end' }

function standin(answers: Answers = {}) {
  const folder = unique('bin'), program = path.join(folder, 'bd'), log = path.join(folder, 'log');
  const tell = (next: Answers): void => writeFileSync(path.join(folder, 'answers.json'), JSON.stringify(next));
  for (const name of Object.keys(BEADS_COMMANDS)) writeFileSync(path.join(folder, `${name}.json`), fixture(name));
  writeFileSync(log, '');
  tell(answers);
  writeFileSync(program, `#!${process.execPath}
const fs = require('node:fs'), path = require('node:path');
const args = process.argv.slice(2), name = args.find(arg => !arg.startsWith('-'));
const note = at => fs.appendFileSync(path.join(__dirname, 'log'), JSON.stringify({ args, env: process.env, cwd: process.cwd(), at }) + '\\n');
const { out, bytes, err, code = 0, waitMs = 0 } = JSON.parse(fs.readFileSync(path.join(__dirname, 'answers.json'), 'utf8'))[name] ?? {};
note('start');
setTimeout(() => {
  if (err) fs.writeSync(2, err);
  const text = bytes ? 'x'.repeat(bytes) : out ?? (code ? '' : fs.readFileSync(path.join(__dirname, name + '.json'), 'utf8'));
  process.stdout.write(text, () => { note('end'); process.exitCode = code; });
}, waitMs);
`);
  chmodSync(program, 0o700);
  const records = (): Record_[] => readFileSync(log, 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line) as Record_);
  const started = (): string[] => records().filter(record => record.at === 'start').map(record => record.args.find(arg => !arg.startsWith('-'))!);
  return { program, tell, records, started };
}

/** A stand-in for the copy unit: one private folder, with what was taken and given back. */
function source(over: Partial<Pick<BeadsCommandFolder, 'unchanged'>> = {}) {
  const base = unique('run');
  const folders = Object.fromEntries(['store', 'home', 'work', 'tmp'].map(name => { const dir = path.join(base, name); mkdirSync(dir); return [name, dir]; })) as Record<'store' | 'home' | 'work' | 'tmp', string>;
  const counts = { acquired: 0, released: 0, held: 0, most: 0, made: 0, dropped: 0 };
  const folder: BeadsFolderSource = {
    acquire: async () => {
      counts.acquired += 1; counts.held += 1; counts.most = Math.max(counts.most, counts.held);
      return { ok: true, run: {
        directory: folders.work, environment: { HOME: folders.home, BEADS_DIR: folders.store, TMPDIR: folders.tmp }, unchanged: async () => true,
        release: async exited => { assert.equal(exited, true); counts.released += 1; counts.held -= 1; return { removed: true, diagnostic: null }; }, ...over,
      } };
    },
  };
  const blank: MakeBlankFolder = async () => { counts.made += 1; return { ok: true, folder: { ...folder, release: async () => { counts.dropped += 1; } } }; };
  return { folder, folders, counts, blank };
}

function rig(answers: Answers = {}, options: BeadsCommandsOptions = {}) {
  const bd = standin(answers), events: BeadsEvent[] = [];
  let fingerprint = 'first';
  const commands = createBeadsCommands({
    env: { PATH: '/usr/bin', HOME: '/home/synthetic', LANG: 'xx_XX.UTF-8', BEADS_DIR: '/planted', BD_ACTOR: 'planted', BEADS_DOLT_SERVER_HOST: 'planted', NODE_OPTIONS: '--planted', SECRET_TOKEN: 'planted' },
    resolver: { resolve: async () => ({ ok: true, form: 'native', program: bd.program, leadingArguments: [], manifestVersion: null, fingerprint }) },
    resolvePath: async file => file, observe: event => events.push(event), ...options,
  });
  const check = (signal = never(), blank = source().blank) => commands.check({ excluded: [], blank, signal });
  return { bd, commands, events, check, replaced: () => { fingerprint = `next-${++counter}`; } };
}
function okBd(result: BeadsCheck): CheckedBd { assert.equal(result.kind, 'ok', JSON.stringify(result)); return (result as Extract<BeadsCheck, { kind: 'ok' }>).bd; }
/** The check and then the reads of one copy. */
async function readWith(commands: BeadsCommands, check: () => Promise<BeadsCheck>, copy = source(), signal = never()) {
  const result = await commands.read({ bd: okBd(await check()), copy: copy.folder, signal });
  await commands.drain();
  assert.equal(copy.counts.released, copy.counts.acquired, 'every folder went back');
  return result;
}
const reasonsOf = (result: Awaited<ReturnType<BeadsCommands['read']>>): readonly string[] => { assert.equal(result.kind, 'read'); return (result as Extract<typeof result, { kind: 'read' }>).reading.reasons; };

test('the five commands, word for word, in a closed environment and the private folders only', { skip }, async () => {
  const { bd, commands, check } = rig();
  const empty = source(), copy = source();
  const checked = okBd(await check(never(), empty.blank));
  assert.equal(checked.version, '1.4.2');
  const result = await commands.read({ bd: checked, copy: copy.folder, signal: never() });
  assert.deepEqual(reasonsOf(result), []);
  const { reads } = (result as Extract<typeof result, { kind: 'read' }>).reading;
  assert.deepEqual([reads!.issues.length > 50, reads!.ready!.size > 5, reads!.blocked!.size > 5, reads!.statuses!.get('review')], [true, true, true, 'wip']);

  const starts = bd.records().filter(record => record.at === 'start');
  assert.deepEqual(starts.map(record => record.args), [BEADS_COMMANDS.version, BEADS_COMMANDS.list, BEADS_COMMANDS.ready, BEADS_COMMANDS.blocked, BEADS_COMMANDS.statuses]);
  starts.forEach((record, index) => {
    const { folders } = index === 0 ? empty : copy;
    // macOS adds this one itself to every process.
    delete record.env.__CF_USER_TEXT_ENCODING;
    assert.deepEqual(record.env, { ...BEADS_ENVIRONMENT, PATH: '/usr/bin', BEADS_DIR: folders.store, HOME: folders.home, TMPDIR: folders.tmp });
    assert.equal(record.cwd, folders.work);
  });
  await commands.drain();
  assert.deepEqual([copy.counts.acquired, copy.counts.released, copy.counts.most], [4, 4, 1], 'the reads of one copy never overlap');
});

test('the limits are the contract\'s', () => {
  assert.deepEqual([BEADS_RUNNER_LIMITS.deadlineMs, BEADS_RUNNER_LIMITS.outputBytes, BEADS_RUNNER_LIMITS.concurrent], [BEADS_LIMITS.commandDeadlineMs, BEADS_LIMITS.commandOutputBytes, 2]);
});

test('no more than two commands run at once, over all requests', { skip }, async () => {
  const slow = { waitMs: 60 };
  const { bd, commands, check } = rig({ list: slow, ready: slow, blocked: slow, statuses: slow });
  const checked = okBd(await check());
  const results = await Promise.all([1, 2, 3, 4].map(() => commands.read({ bd: checked, copy: source().folder, signal: never() })));
  for (const result of results) assert.deepEqual(reasonsOf(result), []);
  let running = 0, most = 0;
  for (const { at } of bd.records()) { running += at === 'start' ? 1 : -1; most = Math.max(most, running); }
  assert.equal(most, 2);
});

test('only the tested releases with the tested schema; the verdict is kept per program file', { skip }, async () => {
  const reply = (data: unknown): Answers => ({ version: { out: JSON.stringify({ schema_version: 1, data }) } });
  const cases: [Answers, object][] = [
    [reply({ version: '1.4.0', latest_schema_migration: 74 }), { kind: 'ok' }],
    [reply({ version: '1.4.3', latest_schema_migration: 74 }), { kind: 'refused', reason: 'version-not-tested', version: '1.4.3' }],
    [reply({ version: '1.3.4', latest_schema_migration: 66 }), { kind: 'refused', reason: 'version-not-tested', version: '1.3.4' }],
    [reply({ version: 'dev /secret/path', latest_schema_migration: 74 }), { kind: 'refused', reason: 'version-not-plain', version: null }],
    [reply({ version: '1.4.2', latest_schema_migration: 75 }), { kind: 'refused', reason: 'schema-not-tested', version: null }],
  ];
  const { bd, check, replaced } = rig();
  for (const [answers, expected] of cases) {
    bd.tell(answers); replaced();
    for (let again = 0; again < 2; again += 1) {
      const { bd: checked, ...result } = await check() as Extract<BeadsCheck, { kind: 'ok' }>;
      assert.deepEqual(result, expected);
      if (result.kind === 'ok') assert.equal(checked.version, '1.4.0');
    }
  }
  assert.equal(bd.started().length, cases.length, 'asked once per program file');
});

test('1.4.0 and older name no schema: 1.4.0 is used, an older one is named, and a later one must say it', () => {
  const judge = (data: unknown, schema_version = 1) => judgeBdVersion(JSON.stringify({ schema_version, data }));
  const failed = { ok: false, reason: 'version-check-failed', version: null };
  // As the official 1.4.0 answers.
  assert.deepEqual(judge({ branch: 'HEAD', build: '98652e20e', commit: '98652e20e06d6e1f5d20c54533dd5640119f6bc2', version: '1.4.0' }), { ok: true, version: '1.4.0' });
  assert.deepEqual(judge({ version: '1.3.4' }), { ok: false, reason: 'version-not-tested', version: '1.3.4' });
  assert.deepEqual(judge({ version: 'dev' }), { ok: false, reason: 'version-not-plain', version: null });
  for (const data of [{ version: '1.4.1' }, { version: '1.4.2' }, { version: '1.4.0', latest_schema_migration: null }, { version: '1.4.0', latest_schema_migration: '74' }, { version: '1.4.0', error: 'x' }, { version: 14 }, ['1.4.0'], null]) assert.deepEqual(judge(data), failed, JSON.stringify(data));
  assert.deepEqual(judge({ version: '1.4.0' }, 2), failed);
  assert.deepEqual(judge({ version: '1.4.0', latest_schema_migration: 73 }), { ok: false, reason: 'schema-not-tested', version: null });
});

test('a version check that fails is remembered for a short time only, without bd\'s words', { skip }, async t => {
  const { bd, check, events } = rig();
  let now = 1000;
  t.mock.method(performance, 'now', () => now);
  const failed = { kind: 'refused', reason: 'version-check-failed', version: null };
  for (const answer of [{ out: 'not json' }, { out: '[]' }, { code: 1, err: 'Error: /secret/path', out: '{"error":"/secret/path"}' }, { out: '{"schema_version":1,"data":{"version":7}}' }]) {
    bd.tell({ version: answer });
    const before = bd.started().length;
    assert.deepEqual(await check(), failed);
    assert.deepEqual(await check(), failed);
    assert.equal(bd.started().length, before + 1);
    now += 31_000;
  }
  bd.tell({});
  assert.equal((await check()).kind, 'ok');
  assert.equal(events.filter(event => event.kind === 'version-check-failed').length, 4);
  assert.ok(!JSON.stringify(events).includes('secret'));
});

test('requests share one version check, and each ends on its own signal', { skip }, async () => {
  const { bd, check } = rig({ version: { waitMs: 250 } });
  const gone = new AbortController();
  const own = source(), other = source();
  const [first, second] = [check(gone.signal, own.blank), check(never(), other.blank)];
  setTimeout(() => gone.abort(), 50);
  assert.deepEqual(await first, { kind: 'ended' });
  assert.equal((await second).kind, 'ok');
  assert.deepEqual(await check(AbortSignal.abort()), { kind: 'ended' });
  assert.deepEqual(bd.started(), ['version']);
  await check(never(), other.blank);
  assert.deepEqual([own.counts.made, own.counts.dropped, other.counts.made], [1, 1, 0], 'one blank folder, given back, and none for a known version');
});

test('a waiting request checks again when only the first one\'s folder failed', { skip }, async () => {
  const { check } = rig();
  const [first, second] = await Promise.all([check(never(), async () => ({ ok: false, reason: 'runtime-folder-in-root' })), check()]);
  assert.deepEqual([first.kind, second.kind], ['refused', 'ok']);
});

test('a folder that is refused or replaced ends the check and the read as such', { skip }, async () => {
  const { commands, check, bd } = rig();
  const refused: BeadsFolderSource = { acquire: async () => ({ ok: false, reason: 'copy-failed' }) };
  assert.deepEqual(await check(never(), async () => ({ ok: false, reason: 'conflict' })), { kind: 'conflict' });
  assert.deepEqual(await check(never(), async () => ({ ok: false, reason: 'request-timed-out' })), { kind: 'ended' });
  assert.deepEqual(await check(never(), async () => ({ ok: true, folder: { ...refused, release: async () => undefined } })), { kind: 'refused', reason: 'copy-failed', version: null });
  assert.deepEqual(await check(never(), async () => ({ ok: false, reason: 'runtime-folder-unusable' })), { kind: 'refused', reason: 'runtime-folder-unusable', version: null });
  assert.deepEqual(await check(never(), source({ unchanged: async () => false }).blank), { kind: 'conflict' });
  const checked = okBd(await check());
  const before = bd.started().length;
  assert.deepEqual(await commands.read({ bd: checked, copy: refused, signal: never() }), { kind: 'refused', reason: 'copy-failed' });
  assert.equal(bd.started().length, before);
  assert.deepEqual(await commands.read({ bd: checked, copy: source({ unchanged: async () => false }).folder, signal: never() }), { kind: 'conflict' });
  assert.deepEqual(bd.started().slice(before), ['list'], 'and nothing further is started');
});

test('a store of another schema is named, not tried again and never quoted', { skip }, async () => {
  const mismatch = { code: 1, err: `Error: failed to open database: ${SCHEMA_MISMATCH_TEXT}66, binary expects v74; run bd in /secret/path` };
  const { bd, commands, check, events } = rig({ list: mismatch });
  const result = await readWith(commands, check);
  assert.deepEqual(result, { kind: 'read', reading: { reads: null, reasons: ['store-schema-mismatch'] } });
  assert.deepEqual(bd.started(), ['version', 'list']);
  assert.ok(!JSON.stringify([result, events]).includes('secret'));
  // Another error with the same exit code is not mistaken for it; the runner's one quick second start applies.
  bd.tell({ list: { code: 1, err: 'Error: schema version is fine' } });
  assert.deepEqual(reasonsOf(await readWith(commands, check)), ['command-failed']);
  assert.deepEqual(bd.started().slice(2), ['list', 'list']);
});

test('after a read that failed nothing further starts, and what was read before stays without readiness', { skip }, async () => {
  const { bd, commands, check } = rig();
  const cases: [Answers, string, string[], boolean][] = [
    [{ list: { out: 'half {' } }, 'reply-unusable', ['list'], false],
    [{ list: { out: '[]' } }, 'reply-unusable', ['list'], false],
    [{ list: { bytes: BEADS_LIMITS.commandOutputBytes + 1 } }, 'output-too-large', ['list'], false],
    [{ list: { code: 2, out: '{"error":"row limit"}' } }, 'command-failed', ['list'], false],
    [{ list: { out: JSON.stringify({ schema_version: 1, data: Array.from({ length: BEADS_LIMITS.issuesPerStore + 1 }, () => 0) }) } }, 'too-many-issues', ['list'], false],
    [{ ready: { out: '{"schema_version":1,"data":[],"pagination":{"returned":1,"total":2,"truncated":true}}' } }, 'reply-shortened', ['list', 'ready'], true],
    [{ blocked: { out: '{"schema_version":1,"data":{"error":"/secret/path"}}' } }, 'command-failed', ['list', 'ready', 'blocked'], true],
    [{ statuses: { out: '{}' } }, 'statuses-unread', ['list', 'ready', 'blocked', 'statuses'], true],
  ];
  await check();
  for (const [answers, reason, started, listed] of cases) {
    bd.tell(answers);
    const before = bd.started().length;
    const result = await readWith(commands, check);
    assert.deepEqual(reasonsOf(result), [reason]);
    assert.deepEqual(bd.started().slice(before), started, reason);
    const { reads } = (result as Extract<typeof result, { kind: 'read' }>).reading;
    assert.equal(reads !== null, listed);
    if (reads) assert.deepEqual([reads.ready !== null, reads.blocked !== null, reads.statuses !== null], [reason !== 'reply-shortened', reason === 'statuses-unread', false]);
  }
});

test('a slow command, the request limit and a cancelled request each have their reason and start nothing further', { skip }, async () => {
  const slow = rig({ ready: { waitMs: 5000 } }, { limits: { deadlineMs: 400 } });
  assert.deepEqual(reasonsOf(await readWith(slow.commands, slow.check)), ['command-timed-out']);
  assert.deepEqual(slow.bd.started(), ['version', 'list', 'ready']);

  const spent = rig({ list: { waitMs: 5000 } }, { requestDeadlineMs: 300 });
  assert.deepEqual(reasonsOf(await readWith(spent.commands, spent.check)), ['request-timed-out']);
  assert.deepEqual(spent.bd.started(), ['version', 'list']);

  const gone = rig({ list: { waitMs: 5000 } }), end = new AbortController();
  const bd = okBd(await gone.check());
  setTimeout(() => end.abort(), 200);
  const begin = performance.now();
  assert.deepEqual(reasonsOf(await gone.commands.read({ bd, copy: source().folder, signal: end.signal })), ['request-timed-out']);
  assert.ok(performance.now() - begin < 2000);
  const before = gone.bd.started();
  assert.deepEqual(reasonsOf(await gone.commands.read({ bd, copy: source().folder, signal: end.signal })), ['request-timed-out']);
  await gone.commands.drain();
  assert.deepEqual(gone.bd.started(), before);
});

test('the end of the service stops a running read and starts nothing more', { skip }, async () => {
  const { bd, commands, check } = rig({ list: { waitMs: 20_000 } });
  const copy = source(), checked = okBd(await check());
  const read = commands.read({ bd: checked, copy: copy.folder, signal: never() });
  while (!bd.started().includes('list')) await new Promise(resolve => setTimeout(resolve, 20));
  await commands.shutdown();
  assert.equal(reasonsOf(await read).length, 1);
  assert.deepEqual([copy.counts.acquired, copy.counts.held], [1, 0]);
  assert.deepEqual(await check(), { kind: 'ended' });
  assert.deepEqual(bd.started(), ['version', 'list']);
});

test('bd is used as a native program only: on the search path, or inside its npm package, never through a script', { skip }, async () => {
  const elf = Buffer.concat([Buffer.from([0x7f, 0x45, 0x4c, 0x46]), Buffer.alloc(60)]);
  const executable = (file: string, content: Buffer | string): void => { mkdirSync(path.dirname(file), { recursive: true }); writeFileSync(file, content); chmodSync(file, 0o755); };
  const resolve = (searchPath: string, excludedRoots: string[] = []) => createBeadsResolver().resolve({ platform: 'posix', searchPath, extensions: [], excludedRoots });

  const native = unique('native'); executable(path.join(native, 'bd'), elf);
  const found = await resolve(native);
  assert.ok(found.ok);
  assert.deepEqual([found.form, found.program, found.leadingArguments], ['native', path.join(native, 'bd'), []]);
  assert.deepEqual(await resolve(native, [native]), { ok: false, reason: 'command-not-found' });

  const npm = (version: string): string => {
    const prefix = unique('npm'), pkg = path.join(prefix, 'lib', 'node_modules', '@beads', 'bd');
    executable(path.join(pkg, 'bin', 'bd.js'), '#!/usr/bin/env node\n'); executable(path.join(pkg, 'bin', 'bd'), elf);
    writeFileSync(path.join(pkg, 'package.json'), JSON.stringify({ name: '@beads/bd', version, bin: { bd: 'bin/bd.js' } }));
    mkdirSync(path.join(prefix, 'bin')); symlinkSync(path.join(pkg, 'bin', 'bd.js'), path.join(prefix, 'bin', 'bd'));
    return prefix;
  };
  const packaged = npm('1.4.1'), inside = await resolve(path.join(packaged, 'bin'));
  assert.ok(inside.ok);
  assert.deepEqual([inside.form, inside.program, inside.manifestVersion], ['native', path.join(packaged, 'lib/node_modules/@beads/bd/bin/bd'), '1.4.1']);
  assert.deepEqual(await resolve(path.join(npm('1.3.4'), 'bin')), { ok: false, reason: 'version-not-tested', version: '1.3.4' });

  const script = unique('script'); executable(path.join(script, 'bd'), '#!/bin/sh\nexit 0\n');
  assert.deepEqual(await resolve(script), { ok: false, reason: 'form-not-supported' });

  // The same refusals through the commands: nothing is started, and only an untested version is named.
  const refusals: [Awaited<ReturnType<NonNullable<BeadsCommandsOptions['resolver']>['resolve']>>, BeadsCheck][] = [
    [{ ok: false, reason: 'command-not-found' }, { kind: 'refused', reason: 'command-not-found', version: null }],
    [{ ok: false, reason: 'version-not-tested', version: '1.3.4' }, { kind: 'refused', reason: 'version-not-tested', version: '1.3.4' }],
    [{ ok: true, form: 'node-script', program: process.execPath, leadingArguments: ['/x/bd.js'], manifestVersion: null, fingerprint: 'f' }, { kind: 'refused', reason: 'form-not-supported', version: null }],
  ];
  for (const [resolved, expected] of refusals) {
    const { check } = rig({}, { resolver: { resolve: async () => resolved }, spawn: () => { throw new Error('started'); } });
    assert.deepEqual(await check(), expected);
  }
});

test('Windows: the environment holds the private folders and what the system needs, and nothing of the user\'s', async () => {
  const seen: { program: string; args: readonly string[]; options: SpawnOptions }[] = [];
  const spawn = (program: string, args: readonly string[], options: SpawnOptions): ChildLike => { seen.push({ program, args, options }); throw new Error('recorded'); };
  const commands = createBeadsCommands({
    platform: 'windows', spawn, resolvePath: async file => file,
    env: { Path: 'C:\\bin', SystemRoot: 'C:\\Windows', USERPROFILE: 'C:\\Users\\synthetic', APPDATA: 'C:\\planted', BEADS_DIR: 'C:\\planted', windir: 'C:\\Windows' },
    resolver: { resolve: async () => ({ ok: true, form: 'native', program: 'C:\\bin\\bd.exe', leadingArguments: [], manifestVersion: null, fingerprint: 'f' }) },
  });
  const environment = { BEADS_DIR: 'C:\\r\\store', HOME: 'C:\\r\\home', USERPROFILE: 'C:\\r\\home', TEMP: 'C:\\r\\tmp', TMP: 'C:\\r\\tmp' };
  const run = { directory: 'C:\\r\\work', environment, unchanged: async () => true, release: async () => ({ removed: true, diagnostic: null }) };
  const result = await commands.check({ excluded: [], blank: async () => ({ ok: true, folder: { acquire: async () => ({ ok: true, run }), release: async () => undefined } }), signal: never() });
  assert.deepEqual(result, { kind: 'refused', reason: 'version-check-failed', version: null });
  assert.equal(seen.length, 1);
  const { program, args, options } = seen[0]!;
  assert.deepEqual([program, args, options.cwd, options.shell], ['C:\\bin\\bd.exe', BEADS_COMMANDS.version, 'C:\\r\\work', false]);
  assert.deepEqual(options.env, {
    ...BEADS_ENVIRONMENT, ...environment, Path: 'C:\\bin', SystemRoot: 'C:\\Windows', windir: 'C:\\Windows',
  });
  assert.deepEqual([...BEADS_WINDOWS_PASSED], ['SystemRoot', 'SystemDrive', 'windir']);
  assert.equal(existsSync('C:\\r'), false);
});
