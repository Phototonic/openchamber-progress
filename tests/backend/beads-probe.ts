// Temporary measurements for the Windows runner. Synthetic stores only.
import { execFile, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { closeSync, cpSync, existsSync, fstatSync, lstatSync, openSync, readFileSync, readdirSync, rmSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createBeadsCopies } from '../../service/beads-copy.ts';
import { createBeadsStores } from '../../service/beads-store.ts';
import { BEADS_COMMANDS, BEADS_ENVIRONMENT, type BeadsCommand } from '../../shared/beads.ts';
import { nomsOf } from './beads-fixture.ts';
import { inProject, initialized, program, runtimeIn, unique, userIn } from './beads-real.ts';

const say = (what: string, value: unknown): void => console.log(`PROBE ${what} ${typeof value === 'string' ? value : JSON.stringify(value)}`);
const wait = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));
const section = async (name: string, act: () => Promise<void>): Promise<void> => {
  const start = Date.now();
  try { await act(); } catch (error) { say(`${name} threw`, String((error as Error).stack).slice(0, 1500)); }
  say(`${name} took`, `${Date.now() - start} ms`);
};
const statOf = (file: string) => { const s = lstatSync(file, { bigint: true }); return `${s.size}:${s.ino}:c${s.ctimeNs}:m${s.mtimeNs}`; };
const handleStat = (file: string) => { const fd = openSync(file, 'r'); try { const s = fstatSync(fd, { bigint: true }); return `${s.size}:${s.ino}:c${s.ctimeNs}:m${s.mtimeNs}`; } finally { closeSync(fd); } };
const sha = (file: string) => createHash('sha256').update(readFileSync(file)).digest('hex').slice(0, 12);

interface Reply { ok: boolean; code: unknown; ms: number; out: string; err: string }
const runBd = (release: string, args: readonly string[], cwd: string, env: Record<string, string>) => new Promise<Reply>(resolve => {
  const start = Date.now();
  execFile(program(release), [...args], { cwd, env, maxBuffer: 1 << 26, windowsHide: true }, (error, out, err) => resolve({ ok: error === null, code: error?.code ?? 0, ms: Date.now() - start, out, err: err.slice(-1500) }));
});
const listing = (folder: string): string[] => readdirSync(folder, { recursive: true, encoding: 'utf8' }).flatMap(name => { const file = path.join(folder, name), s = lstatSync(file); return s.isFile() ? [`${name}|${s.size}|${sha(file)}`] : []; });

await section('stat', async () => {
  const folder = unique('stat');
  for (const [mode, code] of [
    ['in place', "fs.writeSync(fd,'zzzz',10)"], ['append', "fs.writeSync(fd,'tail',4096)"],
  ] as const) {
    const file = path.join(folder, mode.replace(' ', '')); writeFileSync(file, Buffer.alloc(4096));
    await wait(50);
    say(`stat ${mode} before`, [statOf(file), handleStat(file)]);
    const child = spawn(process.execPath, ['-e', `const fs=require('fs');const fd=fs.openSync(process.argv[1],'r+');const step=[()=>{${code}},()=>fs.fsyncSync(fd),()=>{fs.writeSync(fd,'yyyy',20)},()=>fs.closeSync(fd)];process.stdin.on('data',()=>{const s=step.shift();s();process.stdout.write('k')});process.stdout.write('k')`, file], { stdio: ['pipe', 'pipe', 'inherit'] });
    const next = () => new Promise<void>(resolve => child.stdout.once('data', () => resolve()));
    await next();
    for (const step of ['written', 'synced', 'written again', 'closed']) {
      const done = next(); child.stdin.write('x'); await done;
      const now = [statOf(file), handleStat(file)]; await wait(300);
      say(`stat ${mode} ${step}`, [...now, statOf(file), sha(file)]);
    }
    child.stdin.end();
  }
});

const environmentOf = (release: string, base: Record<string, string> = {}) => ({ ...userIn(unique('home')), ...BEADS_ENVIRONMENT, ...base });
const NAMES: BeadsCommand[] = ['list', 'ready', 'blocked', 'statuses'];
const setup = async (release: string) => {
  const project = initialized(release, 'demo'), state = unique('state'), bd = inProject(project, release);
  for (let n = 1; n <= 4; n++) bd(['create', '--id', `demo-${n}`, '--title', `Task ${n}`]);
  const left: string[] = [];
  const copies = createBeadsCopies({ environment: runtimeIn(state), observe: event => { if (event.kind === 'left') left.push(event.diagnostic); } });
  const search = await createBeadsStores().find({ directory: project });
  if (search.state !== 'ready') throw new Error(JSON.stringify(search));
  return { project, state, bd, copies, store: search.store, left };
};

for (const release of ['1.4.2', '1.4.0']) {
  await section(`idle ${release}`, async () => {
    const { copies, store, left, project } = await setup(release);
    say(`idle ${release} source`, listing(path.join(project, '.beads')));
    for (const together of [true, false]) {
      const failures: Record<string, unknown>[] = []; let ran = 0, ms = 0;
      for (let n = 0; n < (together ? 20 : 12); n++) {
        const copy = await copies.copy(store);
        if (!copy.ok) { say(`idle ${release} copy`, copy); continue; }
        const use = await copy.copy.acquire(); if (!use.ok) continue;
        const one = (name: BeadsCommand) => runBd(release, BEADS_COMMANDS[name], use.run.directory, environmentOf(release, use.run.environment));
        const replies: Reply[] = together ? await Promise.all(NAMES.map(one)) : [];
        if (!together) for (const name of NAMES) replies.push(await one(name));
        for (const [k, reply] of replies.entries()) { ran++; ms += reply.ms; if (!reply.ok) failures.push({ n, name: NAMES[k], code: reply.code, ms: reply.ms, err: reply.err }); }
        await use.run.release(true); await copy.copy.release();
      }
      say(`idle ${release} ${together ? 'at once' : 'in turn'}`, { ran, failed: failures.length, mean: Math.round(ms / ran), left });
      for (const failure of failures.slice(0, 4)) say('  failure', failure);
    }
  });

  await section(`race ${release}`, async () => {
    const { project, copies, store, left } = await setup(release);
    for (const stage of ['writes', 'gc'] as const) {
      let busy = true, writerFailures = 0;
      const home = environmentOf(release);
      const writer = (async () => {
        for (let n = 0; n < (stage === 'gc' ? 5 : 60); n++) {
          const reply = await runBd(release, stage === 'gc' ? ['gc', '--force'] : ['create', '--title', `More ${n}`], project, home);
          if (!reply.ok) { writerFailures++; say(`race ${release} writer`, reply.err); }
        }
      })().finally(() => { busy = false; });
      const refused: Record<string, number> = {}; let good = 0, bad = 0, highest = 0, older = 0, ms = 0;
      const kept: { keep: string; files: string[]; first: Reply; again: Reply }[] = [];
      while (busy) {
        const start = Date.now(), copy = await copies.copy(store); ms += Date.now() - start;
        if (!copy.ok) { refused[copy.reason] = (refused[copy.reason] ?? 0) + 1; continue; }
        const use = await copy.copy.acquire(); if (!use.ok) continue;
        const keep = path.join(unique('keep'), 'store');
        cpSync(use.run.environment.BEADS_DIR!, keep, { recursive: true });
        const first = await runBd(release, BEADS_COMMANDS.list, use.run.directory, environmentOf(release, use.run.environment));
        if (first.ok) {
          good++; const count = JSON.parse(first.out).data.length; if (count < highest) older++; highest = Math.max(highest, count); rmSync(keep, { recursive: true });
        } else {
          bad++;
          const second = path.join(unique('again'), 'store'); cpSync(keep, second, { recursive: true });
          const again = await runBd(release, BEADS_COMMANDS.list, use.run.directory, environmentOf(release, { ...use.run.environment, BEADS_DIR: second }));
          kept.push({ keep, files: listing(keep), first, again });
        }
        await use.run.release(true); await copy.copy.release();
      }
      await writer;
      say(`race ${release} ${stage}`, { good, bad, refused, highest, older, writerFailures, left, copyMs: Math.round(ms / Math.max(1, good + bad)) });
      const live = path.join(nomsOf(project), 'v'.repeat(32)), journal = existsSync(live) ? readFileSync(live) : Buffer.alloc(0);
      say(`race ${release} ${stage} source`, listing(nomsOf(project)));
      for (const { keep, files, first, again } of kept.slice(0, 5)) {
        const file = path.join(keep, 'embeddeddolt', 'demo', '.dolt', 'noms', 'v'.repeat(32));
        const mine = existsSync(file) ? readFileSync(file) : Buffer.alloc(0);
        let at = 0; while (at < mine.length && at < journal.length && mine[at] === journal[at]) at++;
        say('  failure', { code: first.code, ms: first.ms, err: first.err, againOk: again.ok, againErr: again.err.slice(-400), files, sameUntil: at, size: mine.length, sourceSize: journal.length,
          manifest: readFileSync(path.join(path.dirname(file), 'manifest'), 'utf8') });
      }
    }
  });
}

await section('held', async () => {
  const { copies, store, left } = await setup('1.4.2');
  for (const settle of [0, 8000]) {
    const copy = await copies.copy(store); if (!copy.ok) continue;
    const use = await copy.copy.acquire(); if (!use.ok) continue;
    const beads = use.run.environment.BEADS_DIR!, run = path.dirname(beads);
    const child = spawn(program('1.4.2'), ['batch'], { cwd: use.run.directory, env: environmentOf('1.4.2', use.run.environment), stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    let text = ''; child.stdout.on('data', d => { text += d; }); child.stderr.on('data', d => { text += d; });
    const exited = new Promise<void>(resolve => child.on('exit', (code, signal) => { text += ` exit ${code} ${signal}`; resolve(); }));
    const start = Date.now();
    while (!existsSync(path.join(beads, 'embeddeddolt.gate.lock')) && Date.now() - start < 20_000) await wait(5);
    say(`held ${settle}`, { lockAfter: Date.now() - start });
    await wait(settle);
    say(`held ${settle} before`, { alive: child.exitCode === null, text, files: readdirSync(run, { recursive: true }).length });
    if (settle > 0) {
      const codes: string[] = [];
      const names = readdirSync(run, { recursive: true, encoding: 'utf8' }).sort((a, b) => b.length - a.length);
      for (const name of names) { const file = path.join(run, name); try { if (lstatSync(file).isDirectory()) rmdirSync(file); else unlinkSync(file); codes.push(`${name}:gone`); } catch (error) { codes.push(`${name}:${(error as { code: string }).code}`); } }
      say(`held ${settle} one by one`, codes);
    }
    await use.run.release(true);
    say(`held ${settle} release`, [await copy.copy.release(), left, existsSync(run)]);
    await wait(500);
    say(`held ${settle} after`, { alive: child.exitCode === null, run: existsSync(run) });
    child.stdin.end(); await Promise.race([exited, wait(15_000)]); if (child.exitCode === null) child.kill('SIGKILL');
    say(`held ${settle} text`, text.slice(0, 2500));
  }
  await copies.shutdown();
});

