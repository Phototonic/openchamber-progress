import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  STARTABLE_PROGRAMS, STOP_LIMITS, createProcessRunner,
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
else process.stdout.write(JSON.stringify({ cwd: process.cwd(), env: process.env }));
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
  const run = async (args: string[], more: Partial<CommandSpec<Folder, unknown, Refusal>> = {}) =>
    runner.execute<Folder, unknown>({ prepared: await prepared(), args, acquire, map: async value => ({ ok: true, value }), ...more });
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
