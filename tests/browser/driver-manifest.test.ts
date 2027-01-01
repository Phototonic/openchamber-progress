// Keeps the rendered-driver manifest complete, and checks the runner around it without a browser.
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { command, run, select, shard } from '../../scripts/browser-drivers.ts';
import { DRIVERS, HELPERS, REAL_HOST, type BrowserDriver } from './driver-manifest.ts';

const directory = fileURLToPath(new URL('.', import.meta.url));
const files = readdirSync(directory).filter(name => name.endsWith('-qa.ts')).sort();

test('every -qa.ts file is a listed driver, a helper or a real-host driver, and only one of them', () => {
  const roles = new Map<string, string[]>();
  const add = (file: string, role: string) => roles.set(file, [...roles.get(file) ?? [], role]);
  for (const file of new Set(DRIVERS.map(d => d.file))) add(file, 'driver');
  for (const file of HELPERS) add(file, 'helper');
  for (const name of Object.keys(REAL_HOST)) add(`${name}-qa.ts`, 'real host');
  assert.deepEqual(files.filter(file => !roles.has(file)), [], 'add these to tests/browser/driver-manifest.ts');
  assert.deepEqual([...roles.keys()].filter(file => !files.includes(file)), [], 'listed but missing');
  assert.deepEqual([...roles].filter(([, r]) => r.length > 1), []);
});

test('a helper is imported by another file and takes no command line of its own', () => {
  const sources = readdirSync(directory).filter(name => name.endsWith('.ts') && !name.startsWith('driver-manifest')).map(name => [name, readFileSync(join(directory, name), 'utf8')] as const);
  for (const helper of HELPERS) {
    assert.ok(sources.some(([name, text]) => name !== helper && !name.endsWith('.test.ts') && text.includes(`'./${helper}'`)), `${helper} has no importer`);
    assert.doesNotMatch(sources.find(([name]) => name === helper)![1], /'--(?:artifacts|chromium)'/, `${helper} reads driver options, so list it as a driver`);
  }
});

test('ids are unique and every entry has a plausible length', () => {
  assert.equal(new Set(DRIVERS.map(d => d.id)).size, DRIVERS.length);
  for (const d of DRIVERS) assert.ok(/^[a-z0-9-]+$/.test(d.id) && d.seconds > 0 && d.timeout > d.seconds, d.id);
});

test('shards cover every driver once and are balanced', () => {
  for (const count of [1, 2, 4, 5, DRIVERS.length + 1]) {
    const parts = Array.from({ length: count }, (_, i) => shard(DRIVERS, i + 1, count));
    assert.deepEqual(parts.flat().map(d => d.id).sort(), DRIVERS.map(d => d.id).sort());
    const lengths = parts.map(part => part.reduce((n, d) => n + d.seconds, 0));
    assert.ok(Math.max(...lengths) - Math.min(...lengths) <= Math.max(...DRIVERS.map(d => d.seconds)));
  }
  for (const [index, count] of [[0, 2], [3, 2], [1, 0], [1.5, 2]]) assert.throws(() => shard(DRIVERS, index, count));
});

test('--only takes known ids and explains a driver that needs a real host', () => {
  assert.deepEqual(select(DRIVERS, 'history-map,history').map(d => d.id), ['history', 'history-map']);
  assert.equal(select(DRIVERS, undefined), DRIVERS);
  assert.throws(() => select(DRIVERS, 'nope'), /Unknown driver "nope"/);
  assert.throws(() => select(DRIVERS, 'plan-composer'), /needs a real host/);
});

test('the artifact folder reaches a driver through its options and its environment', () => {
  const { args, env } = command({ id: 'x', file: 'x-qa.ts', args: ['--source'], env: { SHOT: '{artifacts}/a.png' }, seconds: 1, timeout: 2 }, '/chrome', '/out/x');
  assert.deepEqual(args.slice(-5), ['--chromium', '/chrome', '--artifacts', '/out/x', '--source']);
  const { FONTCONFIG_FILE: fonts, ...rest } = env;
  assert.deepEqual(rest, { CHROMIUM_PATH: '/chrome', CHROMIUM: '/chrome', SHOT: '/out/x/a.png' });
  assert.equal(fonts, fileURLToPath(new URL('fonts.conf', import.meta.url)));
});

test('the scheduled workflow installs the fonts that the drivers prefer', () => {
  const families = [...readFileSync(new URL('fonts.conf', import.meta.url), 'utf8').matchAll(/<edit name="family"[^>]*>(.*?)<\/edit>/g)].map(edit => [...edit[1].matchAll(/<string>([^<]+)<\/string>/g)].map(name => name[1]));
  assert.deepEqual(families, [['Noto Sans', 'Noto Sans CJK SC'], ['Noto Sans', 'Noto Sans CJK SC']]);
  const workflow = readFileSync(new URL('../../.github/workflows/browser-drivers.yml', import.meta.url), 'utf8');
  assert.match(workflow, /apt-get install .*fonts-noto-core fonts-noto-cjk/);
  for (const family of families[0]) assert.ok(workflow.includes(`'${family}'`), `${family} is checked after the install`);
});

test('the scheduled workflow runs every shard', () => {
  const workflow = readFileSync(new URL('../../.github/workflows/browser-drivers.yml', import.meta.url), 'utf8');
  const shards = /^ +shard: \[([\d, ]+)\]$/m.exec(workflow)?.[1].split(',').map(Number);
  assert.ok(shards);
  assert.deepEqual(shards, shards.map((_, i) => i + 1));
  assert.ok(workflow.includes('--shard "${{ matrix.shard }}/${{ strategy.job-total }}"'));
  assert.doesNotMatch(workflow, /\.log/, 'whole logs stay out of public artifacts; the runner prints a short excerpt');
});

/** Runs the stand-in driver. */
const stand = async (mode: 'fail' | 'leave' | 'abandon' | 'hang' | 'grow', timeout = 20, memory?: number) => {
  const root = mkdtempSync(join(tmpdir(), 'driver-runner-'));
  const driver: BrowserDriver = { id: 'stand-in', file: '../fixtures/driver-stand-in.ts', env: { DRIVER_STAND_IN: mode }, seconds: 1, timeout };
  try { return { ...await run(driver, process.execPath, root, memory), text: readFileSync(join(root, 'stand-in', 'driver.log'), 'utf8') }; }
  finally { rmSync(root, { recursive: true, force: true }); }
};
const running = (pid: string) => existsSync(`/proc/${pid}`) && !/^State:\s+Z/m.test(readFileSync(`/proc/${pid}/status`, 'utf8'));

test('the runner reports a failing driver and keeps its output', async () => {
  const outcome = await stand('fail');
  assert.deepEqual([outcome.passed, outcome.detail, outcome.text], [false, 'exit 3', 'said this\n']);
});

test('the runner stops what a driver leaves behind, in its own session or not', { skip: process.platform !== 'linux' && 'process tracking reads /proc' }, async () => {
  const passed = await stand('leave');
  assert.deepEqual([passed.passed, passed.detail], [true, 'stopped 1 leftover process']);
  assert.equal(running(passed.text.trim()), false);
  const abandoned = await stand('abandon');
  assert.deepEqual([abandoned.passed, abandoned.detail], [true, 'stopped 1 leftover process']);
  assert.equal(running(abandoned.text.trim()), false);
  const expired = await stand('hang', 2);
  assert.deepEqual([expired.passed, expired.detail], [false, 'timed out after 2 s']);
  assert.equal(running(expired.text.trim()), false);
});

test('the runner stops a driver that uses too much memory', { skip: process.platform !== 'linux' && 'process tracking reads /proc' }, async () => {
  const outcome = await stand('grow', 20, 250 * 1024 ** 2);
  assert.deepEqual([outcome.passed, outcome.detail, outcome.text], [false, 'used more than 250 MB', '']);
  assert.ok(outcome.seconds < 10);
});
