// Builds the synthetic store behind relationships/*.json. Run it only with a disposable home and an empty working folder,
// offline, never in a real project:
//   BD=/path/to/bd-1.4.2 node --experimental-strip-types seed.ts
// See README.md for what each issue stands for and for the reads that follow.
import { spawnSync } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

export async function seedRelationships(run: (args: string[]) => void): Promise<void> {
  const bd = (...args: string[]): void => run(args);
  const add = (name: string, parent: string | null, ...flags: string[]): void => {
    bd('create', '--id', `tb-${name}`, '--title', `Task ${name}`, ...flags);
    if (parent !== null) bd('update', `tb-${name}`, '--parent', `tb-${parent}`);
  };
  const needs = (name: string, target: string, type = 'blocks'): void => bd('dep', 'add', `tb-${name}`, target, '-t', type);

  bd('init', '--prefix', 'tb', '--non-interactive');
  bd('config', 'set', 'status.custom', 'triage:active,review:wip,parked:frozen,shipped:done');
  add('epic', null, '-t', 'epic', '-p', '1'); add('outside', null, '-p', '0'); add('near', null, '-t', 'epic'); add('lone', null);
  add('a', 'epic', '-p', '1', '-l', 'api,core', '-a', 'alice'); add('b', 'epic'); add('two', 'epic'); needs('two', 'tb-a'); needs('two', 'tb-b');
  add('reopened', 'epic'); add('after-reopened', 'epic'); needs('after-reopened', 'tb-reopened'); bd('close', 'tb-reopened'); bd('reopen', 'tb-reopened');
  add('done', 'epic'); add('after-done', 'epic'); needs('after-done', 'tb-done'); bd('close', 'tb-done');
  add('needs-outside', 'epic'); needs('needs-outside', 'tb-outside');
  add('sub', 'epic', '-t', 'epic'); needs('sub', 'tb-outside'); add('sub-child', 'sub'); add('sub-deep', 'sub-child');
  add('rel', 'epic'); needs('rel', 'tb-a', 'related'); needs('rel', 'tb-outside', 'discovered-from');
  add('rlt', 'epic'); bd('dep', 'relate', 'tb-rlt', 'tb-b'); add('trk', 'epic'); needs('trk', 'tb-a', 'tracks');
  add('spawn', 'epic'); add('sp1', 'spawn'); add('sp2', 'spawn');
  add('wait-all', 'epic', '--waits-for', 'tb-spawn'); add('wait-any', 'epic', '--waits-for', 'tb-spawn', '--waits-for-gate', 'any-children');
  add('spawn2', 'epic'); add('s21', 'spawn2'); add('s22', 'spawn2');
  add('wait-any2', 'epic', '--waits-for', 'tb-spawn2', '--waits-for-gate', 'any-children'); add('wait-all2', 'epic', '--waits-for', 'tb-spawn2'); bd('close', 'tb-s21');
  add('spawn3', 'epic'); add('s31', 'spawn3'); add('wait-all3', 'epic', '--waits-for', 'tb-spawn3'); bd('close', 'tb-s31');
  add('cond', 'epic'); needs('cond', 'tb-a', 'conditional-blocks'); add('cond2', 'epic'); needs('cond2', 'tb-done', 'conditional-blocks');
  add('claimed', 'epic'); bd('update', 'tb-claimed', '--claim'); add('after-claimed', 'epic'); needs('after-claimed', 'tb-claimed');
  add('deferred', 'epic'); bd('defer', 'tb-deferred'); add('deferred-date', 'epic'); bd('defer', 'tb-deferred-date', '--until', '2099-01-01'); add('past', 'epic');
  add('late', 'epic', '-t', 'epic'); add('late-child', 'late'); add('late-deep', 'late-child'); bd('defer', 'tb-late', '--until', '2099-01-01');
  add('human', 'epic'); bd('gate', 'create', '--type=human', '--blocks', 'tb-human', '--title', 'Approve');
  add('timer', 'epic'); bd('gate', 'create', '--type=timer', '--timeout=1s', '--blocks', 'tb-timer', '--title', 'Timer');
  add('timer2', 'epic'); bd('gate', 'create', '--type=timer', '--timeout=900000h', '--blocks', 'tb-timer2', '--title', 'Long');
  add('pin', 'epic'); add('after-pin', 'epic'); needs('after-pin', 'tb-pin'); bd('update', 'tb-pin', '-s', 'pinned');
  for (const state of ['blocked', 'hooked', 'review', 'parked', 'triage', 'shipped']) { add(`st-${state}`, 'epic'); bd('update', `tb-st-${state}`, '-s', state); }
  add('after-shipped', 'epic'); needs('after-shipped', 'tb-st-shipped');
  add('ext', 'epic'); needs('ext', 'external:other:cap'); add('miss', 'epic'); needs('miss', 'zz-123');
  add('extp', 'epic'); needs('extp', 'external:other:cap'); add('extp-child', 'extp');
  add('missp', 'epic'); needs('missp', 'zz-9'); add('missp-child', 'missp');
  add('gone', 'epic'); add('after-gone', 'epic'); needs('after-gone', 'tb-gone'); bd('delete', 'tb-gone', '--force');
  add('mol', 'epic', '-t', 'molecule');
  add('wblk', 'epic'); needs('wblk', 'tb-a'); bd('update', 'tb-wblk', '-s', 'in_progress');
  // Last: any later normal command would wake it, so only the --readonly reads may follow.
  bd('defer', 'tb-past', '--until', new Date(Date.now() + 3000).toISOString().replace(/\.\d+Z$/, 'Z'));
  await sleep(4000);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const quiet = { BD_DISABLE_METRICS: '1', BD_DISABLE_EVENT_FLUSH: '1', DOLT_DISABLE_EVENT_FLUSH: '1', DO_NOT_TRACK: '1' };
  await seedRelationships(args => {
    const { status } = spawnSync(process.env.BD!, args, { env: { ...process.env, ...quiet }, stdio: ['ignore', 'ignore', 'inherit'] });
    if (status !== 0) throw new Error(`bd ${args[0]} failed`);
  });
}
