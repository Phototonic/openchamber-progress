// Temporary measurements for the Windows runner: synthetic stores, and only counts, times, fixed names and codes are printed.
import { execFile, spawn } from 'node:child_process';
import { closeSync, existsSync, lstatSync, mkdirSync, openSync, readSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createBeadsCopies } from '../../service/beads-copy.ts';
import { createBeadsStores } from '../../service/beads-store.ts';
import { nodeDialect, type FsDialect } from '../../service/openspec-root.ts';
import { BEADS_ENVIRONMENT, isBeadsStoreFileName } from '../../shared/beads.ts';
import { nomsOf } from './beads-fixture.ts';
import { initialized, program, runtimeIn, unique, userIn } from './beads-real.ts';

const say = (what: string, value: unknown): void => console.log(`PROBE ${what} ${JSON.stringify(value)}`);
const wait = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));
const section = async (name: string, act: () => Promise<void>): Promise<void> => {
  const start = Date.now();
  try { await act(); } catch (error) { say(`${name} threw`, [(error as Error).name, (error as { code?: string }).code ?? null]); }
  say(`${name} took ms`, Date.now() - start);
};
const why = (text: string): string => /Access is denied/.test(text) ? (/error renaming file store manifest/.test(text) ? 'manifest-rename-denied' : 'access-denied') : /being used by another/.test(text) ? 'in-use' : 'other';
const runBd = (args: readonly string[], cwd: string, env: Record<string, string>) => new Promise<{ ok: boolean; ms: number; why: string | null }>(resolve => {
  const start = Date.now();
  execFile(program('1.4.2'), [...args], { cwd, env, maxBuffer: 1 << 26, windowsHide: true }, (error, _out, err) => resolve({ ok: error === null, ms: Date.now() - start, why: error === null ? null : why(err) }));
});
const environment = () => ({ ...userIn(unique('home')), ...BEADS_ENVIRONMENT });
const summary = (values: number[]) => { const s = [...values].sort((a, b) => a - b), at = (q: number) => Number((s[Math.min(s.length - 1, Math.floor(s.length * q))] ?? 0).toFixed(2)); return { n: s.length, median: at(0.5), p99: at(0.99), max: at(1) }; };

await section('which files', async () => {
  const project = initialized('1.4.2', 'demo'), env = environment(), beads = path.join(project, '.beads'), noms = nomsOf(project);
  const visitor = unique('visitor');
  await runBd(['create', '--title', 'First'], project, env);
  const redirected = path.join(visitor, '.beads'); mkdirSync(redirected); writeFileSync(path.join(redirected, 'redirect'), `${beads}\n`);
  const kinds: Record<string, () => string[]> = {
    nothing: () => [], manifest: () => [path.join(noms, 'manifest')], 'oldgen manifest': () => [path.join(noms, 'oldgen', 'manifest')], journal: () => [path.join(noms, 'v'.repeat(32))],
    tables: () => ['', 'oldgen'].flatMap(where => readdirSync(path.join(noms, where)).filter(name => isBeadsStoreFileName(name) && name !== 'manifest' && !/^v+$/.test(name)).map(name => path.join(noms, where, name))),
    metadata: () => [path.join(beads, 'metadata.json')], redirect: () => [path.join(redirected, 'redirect')],
  };
  // The first gc makes the old generation and its files.
  say('which files first gc', await runBd(['gc', '--force'], project, env));
  for (let round = 0; round < 2; round++) for (const [kind, files] of Object.entries(kinds)) for (const command of ['create', 'gc']) {
    await runBd(['create', '--title', 'Between'], project, env);
    const held = files().filter(existsSync).map(file => openSync(file, 'r'));
    const reply = await runBd(command === 'gc' ? ['gc', '--force'] : ['create', '--title', 'Held'], kind === 'redirect' ? visitor : project, env);
    for (const fd of held) closeSync(fd);
    say('which files', { kind, command, held: held.length, ...reply });
  }
});

await section('tolerance', async () => {
  const project = initialized('1.4.2', 'demo'), env = environment(), manifest = path.join(nomsOf(project), 'manifest');
  for (const hold of [0, 1, 5, 20, 100, 500, 2000]) {
    // Half of the time open, from another process, so that this one's own work does not matter.
    const holder = hold === 0 ? null : spawn(process.execPath, ['-e', `const fs=require('fs');const nap=ms=>Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,ms);for(;;){try{const fd=fs.openSync(process.argv[1],'r');nap(${hold});fs.closeSync(fd)}catch{}nap(${hold})}`, manifest], { stdio: 'ignore' });
    await wait(300);
    const replies = [];
    for (let n = 0; n < 10; n++) replies.push(await runBd(['create', '--title', `Hold ${n}`], project, env));
    holder?.kill('SIGKILL');
    say('tolerance', { hold, failed: replies.filter(reply => !reply.ok).length, why: [...new Set(replies.map(reply => reply.why))], ms: summary(replies.map(reply => reply.ms)) });
  }
});

await section('lock', async () => {
  const project = initialized('1.4.2', 'demo'), beads = path.join(project, '.beads');
  const look = () => [path.join(project, '.beads.gate.lock'), path.join(beads, 'embeddeddolt.gate.lock'), path.join(beads, 'embeddeddolt', '.lock'), path.join(nomsOf(project), 'LOCK')].map(file => {
    try { const fd = openSync(file, 'r'); try { return `${path.basename(file)}:${lstatSync(file).size}:read ${readSync(fd, Buffer.alloc(8), 0, 8, 0)}`; } finally { closeSync(fd); } } catch (error) { return `${path.basename(file)}:${(error as { code: string }).code}`; }
  });
  say('lock idle', look());
  const child = spawn(program('1.4.2'), ['batch'], { cwd: project, env: environment(), stdio: ['pipe', 'ignore', 'ignore'], windowsHide: true });
  const exited = new Promise(resolve => child.on('exit', resolve));
  for (const ms of [150, 300, 3000]) { await wait(ms); say('lock while bd waits', look()); }
  child.stdin.end(); await exited;
});

await section('stress', async () => {
  for (const copying of [0, 1, 2]) {
    const project = initialized('1.4.2', 'demo'), env = environment();
    const open: number[] = [], real = nodeDialect();
    const dialect: FsDialect = { ...real, open: async file => {
      if (path.basename(file) !== 'manifest') return real.open(file);
      const start = performance.now(), handle = await real.open(file); let done = false;
      return { stat: () => handle.stat(), read: (buffer, position) => handle.read(buffer, position), path: () => handle.path(), close: async () => { await handle.close(); if (!done) { done = true; open.push(performance.now() - start); } } };
    } };
    const search = await createBeadsStores({ dialect }).find({ directory: project });
    if (search.state !== 'ready') throw new Error('not ready');
    const copies = createBeadsCopies({ environment: runtimeIn(unique('state')) });
    let busy = true; const outcomes: Record<string, number> = {};
    const count = (name: string): void => { outcomes[name] = (outcomes[name] ?? 0) + 1; };
    const loops = Array.from({ length: copying }, async () => { while (busy) { const copy = await copies.copy(search.store); if (copy.ok) { count('copied'); await copy.copy.release(); } else count(copy.reason); } });
    const failed: Record<string, number> = {}, times: number[] = [];
    const writes = copying === 0 ? 150 : 300;
    for (let n = 0; n < writes; n++) {
      const args = n % 10 === 9 ? ['gc', '--force'] : ['create', '--title', `Write ${n}`];
      const reply = await runBd(args, project, env); times.push(reply.ms);
      if (!reply.ok) failed[`${args[0]} ${reply.why}`] = (failed[`${args[0]} ${reply.why}`] ?? 0) + 1;
    }
    busy = false; await Promise.all(loops); await copies.shutdown();
    say('stress', { loops: copying, writes, failed, bdMs: summary(times), copies: outcomes, manifestOpenMs: summary(open) });
  }
});

