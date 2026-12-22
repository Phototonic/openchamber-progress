import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  ERROR_TEXT_BYTES, STARTABLE_PROGRAMS, STOP_LIMITS, createProcessRunner,
  type CommandFolder, type CommandSpec, type Prepared, type ProcessEvent, type ProcessRunnerOptions, type StartableProgram,
} from '../../service/command-process.ts';

// What the command runner offers a caller beyond OpenSpec's use of it. Its rules for starting, stopping and cleaning up are
// covered through OpenSpec by openspec-cli.test.ts. The program is the test's own `node` with a synthetic script.

const skip = process.platform === 'win32' ? 'the case needs POSIX process groups' : false;
const scratch = mkdtempSync(path.join(realpathSync(tmpdir()), 'command-process-'));
after(() => rmSync(scratch, { recursive: true, force: true }));
const script = path.join(scratch, 'tool.js');
writeFileSync(script, `
const [what, value] = process.argv.slice(2);
if (what === 'bytes') process.stdout.write(JSON.stringify('x'.repeat(Number(value) - 2)));
else if (what === 'wait') setTimeout(() => process.stdout.write('"done"'), Number(value));
else if (what === 'say') {
  // Pieces of error output, each written on its own, then the exit code; optionally a member that keeps the error output open.
  const { pieces, code, fill, hold } = JSON.parse(value);
  if (fill) require('node:fs').writeSync(2, 'x'.repeat(fill));
  if (hold) require('node:child_process').spawn(process.execPath, ['-e', 'setTimeout(() => {}, 30000)'], { stdio: ['ignore', 'ignore', 'inherit'] });
  const next = () => { const piece = pieces.shift(); if (piece === undefined) { if (code === 0) process.stdout.write('"fine"'); process.exitCode = code; if (hold) process.exit(code); return; } process.stderr.write(piece, () => setTimeout(next, 20)); };
  next();
} else process.stdout.write(JSON.stringify({ cwd: process.cwd(), env: process.env }));
`);

type Refusal = 'command-not-found' | 'store-refused';
interface Folder extends CommandFolder { home: string }
let counter = 0;

function rig(change: Partial<ProcessRunnerOptions<Refusal>> = {}) {
  const events: ProcessEvent[] = [];
  const folders: Folder[] = [];
  let released = 0;
  const runner = createProcessRunner<Refusal>({
    platform: 'posix', env: { PATH: '/usr/bin', LANG: 'C.UTF-8', HOME: '/home/synthetic', SECRET_TOKEN: 'not-for-children' },
    resolver: { resolve: async () => ({ ok: true, form: 'node-script', program: process.execPath, leadingArguments: [script], manifestVersion: null, fingerprint: 'f' }) },
    programs: ['node'], passed: ['LANG'], switches: { SAMPLE_QUIET: '1' }, reportsError: () => false,
    limits: { ...STOP_LIMITS, deadlineMs: 10_000, outputBytes: 1000, concurrent: 1 },
    resolvePath: async file => file, observe: event => events.push(event), ...change,
  });
  const acquire = async (): Promise<{ ok: true; run: Folder }> => {
    const directory = path.join(scratch, `run-${++counter}`);
    mkdirSync(directory);
    const run: Folder = {
      directory, home: path.join(directory, 'home'), unchanged: async () => true,
      release: async () => { released++; rmSync(directory, { recursive: true }); return { removed: true, diagnostic: null }; },
    };
    folders.push(run);
    return { ok: true, run };
  };
  const prepared = async (): Promise<Prepared> => {
    const result = await runner.prepare([]);
    assert.ok(result.ok, JSON.stringify(result));
    return result.value;
  };
  const run = async <Reason extends string = never>(args: string[], more: Partial<CommandSpec<Folder, unknown, Refusal, Reason>> = {}) =>
    runner.execute<Folder, unknown, Reason>({ prepared: await prepared(), args, acquire, map: async value => ({ ok: true, value }), ...more });
  return { runner, events, folders, run, prepared, released: () => released };
}

test('a command may name its own reply limit, and the runner\'s own still holds for the others', { skip }, async () => {
  const { run, runner, folders, released } = rig();
  const limits = { outputBytes: 16 * 1024 * 1024 };
  for (const size of [5 * 1024 * 1024, limits.outputBytes]) {
    const large = await run(['bytes', String(size)], { limits });
    assert.equal(large.kind, 'ok');
    assert.equal((large as { value: string }).value.length, size - 2);
  }
  assert.deepEqual(await run(['bytes', String(limits.outputBytes + 1)], { limits }), { kind: 'failed', reason: 'output-too-large' });
  assert.equal((await run(['bytes', '1000'])).kind, 'ok');
  assert.deepEqual(await run(['bytes', '1001']), { kind: 'failed', reason: 'output-too-large' });
  await runner.drain();
  assert.equal(released(), folders.length);
});

test('a command may name its own deadline, shorter or longer than the runner\'s', { skip }, async () => {
  const short = rig();
  assert.deepEqual(await short.run(['wait', '5000'], { limits: { deadlineMs: 100 } }), { kind: 'failed', reason: 'command-timed-out' });
  await short.runner.drain();
  assert.deepEqual(short.events.filter(event => event.kind === 'stop'), [{ kind: 'stop', how: 'group', cause: 'deadline' }]);
  assert.equal(short.released(), 1);
  const long = rig({ limits: { ...STOP_LIMITS, deadlineMs: 50, outputBytes: 1000, concurrent: 1 } });
  assert.deepEqual(await long.run(['wait', '300'], { limits: { deadlineMs: 10_000 } }), { kind: 'ok', value: 'done' });
});

test('the environment is the allowlist, the switches and the values that depend on the folder, and nothing else', { skip }, async () => {
  const { run, folders } = rig();
  const result = await run(['show'], { environment: folder => ({ HOME: folder.home }) });
  assert.equal(result.kind, 'ok');
  const seen = (result as { value: { cwd: string; env: Record<string, string> } }).value;
  // macOS adds this one itself to every process.
  delete seen.env.__CF_USER_TEXT_ENCODING;
  assert.deepEqual(seen, { cwd: folders[0]!.directory, env: { LANG: 'C.UTF-8', PATH: '/usr/bin', SAMPLE_QUIET: '1', HOME: folders[0]!.home } });
  assert.equal(existsSync(folders[0]!.directory), false);
});

test('only a listed program the caller also named is prepared', async () => {
  const native = (program: string) => ({ resolve: async () => ({ ok: true as const, form: 'native' as const, program, leadingArguments: [], manifestVersion: null, fingerprint: 'f' }) });
  const refused = { ok: false, outcome: { kind: 'unsupported', reason: 'form-not-supported' } };
  assert.deepEqual(await rig({ resolver: native('/usr/bin/openspec') }).runner.prepare([]), refused, 'listed, but not this caller\'s');
  assert.equal((await rig({ resolver: native('/usr/bin/openspec'), programs: ['openspec'] }).runner.prepare([])).ok, true);
  assert.deepEqual(await rig({ resolver: native('/usr/bin/sh'), programs: ['sh' as StartableProgram] }).runner.prepare([]), refused, 'named by the caller, but not listed');
  assert.ok(!(STARTABLE_PROGRAMS as readonly string[]).includes('sh'));
});

test('a command that this runner did not prepare is not started', { skip }, async () => {
  const spawned: string[] = [];
  const spawn = (program: string): never => { spawned.push(program); throw new Error('started'); };
  const { run, prepared } = rig({ spawn });
  const own = await prepared();
  for (const foreign of [{ ...own, program: '/bin/sh' }, { ...own }, await rig().prepared()]) await assert.rejects(run([], { prepared: foreign }), TypeError);
  assert.deepEqual(spawned, []);
  assert.throws(() => { (own as { program: string }).program = '/bin/sh'; }, TypeError);
});

test('a refused folder starts nothing, keeps the caller\'s reason and frees the slot; so does one that throws', { skip }, async () => {
  const { run, events } = rig();
  assert.deepEqual(await run(['show'], { acquire: async () => ({ ok: false, reason: 'store-refused' }) }), { kind: 'unsupported', reason: 'store-refused' });
  assert.deepEqual(await run(['show'], { acquire: async () => { throw new Error('synthetic'); } }), { kind: 'failed', reason: 'command-failed' });
  assert.deepEqual(events, [{ kind: 'failed', detail: 'start', exitCode: null, elapsedMs: 0, stdoutBytes: 0 }]);
  assert.equal((await run(['show'], { limits: { outputBytes: 100_000 } })).kind, 'ok');
});

test('a caller may name one failure by a fixed text on the error output; nothing of the output comes back and it is not tried again', { skip }, async () => {
  const errorText = { text: 'the fixed text', reason: 'known-failure' as const };
  const { run, runner, events, folders, released } = rig();
  const say = async (told: object, more: object = { errorText }) => {
    events.length = 0;
    const outcome = await run<'known-failure'>(['say', JSON.stringify({ pieces: [], code: 1, ...told })], more);
    await runner.drain();
    return { outcome, starts: 1 + events.filter(event => event.kind === 'retry').length };
  };
  const known = { outcome: { kind: 'failed', reason: 'known-failure' }, starts: 1 }, plain = { outcome: { kind: 'failed', reason: 'command-failed' }, starts: 2 };
  assert.deepEqual(await say({ pieces: ['Error: /secret/path: the fixed text: more\n'] }), known);
  assert.ok(!JSON.stringify(events).includes('secret'));
  assert.deepEqual(await say({ pieces: ['é the fix', 'ed te', 'xt'] }), known, 'split over writes, after a character of two bytes');
  assert.deepEqual(await say({ pieces: ['the fixed te', 'the fixed'] }), plain);
  assert.deepEqual(await say({ pieces: ['the fixed text'], code: 0 }), { outcome: { kind: 'ok', value: 'fine' }, starts: 1 }, 'a command that succeeds is not judged by its warnings');
  assert.deepEqual(await say({ pieces: ['the fixed text'] }, {}), plain, 'not asked for, not looked at');
  // More than a pipe holds: the command still ends, and only the first part is searched.
  assert.deepEqual(await say({ fill: ERROR_TEXT_BYTES * 4, pieces: ['the fixed text'] }), plain);
  assert.deepEqual(await say({ fill: ERROR_TEXT_BYTES - 14, pieces: ['the fixed text'] }), known);
  assert.equal(released(), folders.length);
});

test('the error output is connected only for a caller that names a text, and a member that holds it open is ended', { skip }, async () => {
  const stdio: unknown[] = [];
  const spawn: ProcessRunnerOptions<Refusal>['spawn'] = (_program, _args, options) => { stdio.push(options.stdio); throw new Error('not started'); };
  const watched = rig({ spawn });
  await watched.run(['show']);
  await watched.run<'known'>(['show'], { errorText: { text: 'x', reason: 'known' } });
  assert.deepEqual(stdio, [['ignore', 'pipe', 'ignore'], ['ignore', 'pipe', 'pipe']]);

  const { run, runner, events, released } = rig();
  const begin = performance.now();
  assert.deepEqual(await run<'known'>(['say', JSON.stringify({ pieces: [], code: 0, hold: true })], { errorText: { text: 'x', reason: 'known' }, limits: { deadlineMs: 700 } }), { kind: 'failed', reason: 'command-timed-out' });
  await runner.drain();
  assert.ok(performance.now() - begin < 10_000);
  assert.deepEqual(events.filter(event => event.kind === 'stop'), [{ kind: 'stop', how: 'group', cause: 'deadline' }]);
  assert.equal(released(), 1);
});

test('a caller may read the output itself, and a reading that throws makes the reply unusable', { skip }, async () => {
  const { run } = rig();
  assert.deepEqual(await run(['bytes', '6'], { parse: text => ({ text }) }), { kind: 'ok', value: { text: '"xxxx"' } });
  assert.deepEqual(await run(['bytes', '6'], { parse: () => { throw new Error('synthetic'); } }), { kind: 'failed', reason: 'reply-unusable' });
});
