/** A private managed Store with every kind of record, for the compaction tests. Also the process those tests kill. */
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs, { writeSync } from 'node:fs';
import type { DatabaseSync } from 'node:sqlite';
import { setImmediate as turn } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { compactStore } from '../../service/compact-store.ts';
import type { Actor } from '../../shared/progress.ts';
import { digest, Store } from '../../shared/store.ts';
import { createFixtureBinding } from './managed.ts';

export const COMPACTION_PROCESS = fileURLToPath(import.meta.url);
const BIG = 'P-000', LIVE = 'P-live', BIG_REVISIONS = 60;

/** `documents` captured texts of about 200 KB each decide the size. Half of the plans are deleted at the end. */
export function storageFixture(root: string, documents = 40) {
  const { env, binding } = createFixtureBinding(root), source = binding.source.id;
  const store = new Store(binding.database), directory = `${root}/project`;
  store.bindReads(source, true); store.installDelegationControl(); store.installSubagentRuns();
  const actor: Actor = { sourceId: source, sessionId: 'ses-main', agent: 'build', directory, projectId: 'project', parentId: null, ancestry: [], verifiedSource: true };
  const storeId = store.list().storeId, seed = 1_800_000_000_000;
  const capture = (n: number, lines = 2000) => {
    const text = `# Synthetic plan ${n}\n${Array.from({ length: lines }, (_, i) => `- [ ] Synthetic line ${n}.${i} ${'·'.repeat(35)}`).join('\n')}\n`;
    return { state: 'captured' as const, path: `${directory}/plan.md`, canonicalPath: `${directory}/plan.md`, text, hash: digest(text), checkedAt: new Date(seed + n).toISOString() };
  };
  const items = ['a', 'b', 'c'].map(id => ({ id, title: `Synthetic task ${id}`, kind: 'task' as const, status: 'pending' as const }));
  const start = (plan: string, n: number) => store.apply({ op: 'start', plan, oid: 'start', rev: 0, title: `Synthetic ${plan}`, source: 'plan.md', items }, actor, capture(n));
  const change = (plan: string, rev: number, n: number, lines?: number) => store.apply({ op: 'change', plan, oid: `change-${rev}`, rev, changes: [{ id: 'abc'[rev % 3]!, status: rev % 2 ? 'working' : 'done' }] }, actor, capture(n, lines));
  let n = 0;
  start(BIG, n++);
  for (let rev = 1; rev < BIG_REVISIONS; rev++) change(BIG, rev, 1000 + rev, 10);
  const plans: string[] = [];
  for (; n < documents; n++) {
    const plan = `P-${String(n).padStart(3, '0')}`; plans.push(plan);
    start(plan, n); change(plan, 1, n);
    store.apply({ op: 'finish', plan, oid: 'finish', rev: 2, outcome: 'cancelled' }, actor, capture(n));
  }
  start(LIVE, 1);
  store.apply({ op: 'relate', plan: LIVE, oid: 'relate', rev: 1, item: 'a', action: 'set', relation: { kind: 'requires', plan: BIG, item: 'a', targetRev: BIG_REVISIONS } }, actor, capture(1));
  store.apply({ op: 'relate', plan: LIVE, oid: 'discovered', rev: 2, item: 'b', action: 'set', relation: { kind: 'discovered-from', plan: LIVE, item: 'a' } }, actor, capture(1));
  store.declareDelegation({ op: 'delegate', plan: LIVE, oid: 'declare', rev: 3, assign: ['c'], label: 'lint' }, actor);
  for (const chunk of [0, 1]) store.apply({ op: 'stage', plan: 'P-staged', rev: 0, oid: `stage-${chunk}`, upload: 'upload', chunk, items: [{ id: `s${chunk}`, title: 'Staged', kind: 'task', status: 'pending' }] }, actor);
  for (let i = 0; i < 4; i++) {
    const child = { ...actor, sessionId: `ses-child-${i}`, parentId: actor.sessionId, ancestry: [actor.sessionId] };
    const key = { source, parent: actor.sessionId, message: `message-${i}`, call: `call-${i}` };
    store.beforeRun(key, actor, 'subagent', { agent: 'explorer', description: `Synthetic ${i}` }, seed + i * 1000);
    store.observeExecution({ source, child: child.sessionId, id: `event-${i}`, sequence: 1, at: seed + i * 1000 + 1, state: 'running', errorType: null, interruptionReason: null });
    store.afterRun(key, store.runControl().generation, child, 'returned');
    store.requestRunReconciliation({ storeId, binding: { sourceId: source, verified: true }, source, root: child.sessionId });
  }
  store.observeLoaded(source, binding.installId, 'f'.repeat(64));
  // Leaves free pages, the guards, one archived plan and one real clean-up backup.
  for (const [i, plan] of plans.entries()) if (i % 2 === 0) store.cleanup('delete', { storeId, source, plan, rev: 3, cleanupRev: 0, oid: 'delete', confirmed: true });
  store.cleanup('archive', { storeId, source, plan: plans[1]!, rev: 3, cleanupRev: 0, oid: 'archive' });
  store.close();
  return { root, env, binding, database: binding.database, storeId, source, actor, plans, capture };
}

/** Every row of every table with its row number, in the order an unordered read gives it, and the whole schema.
 * VACUUM writes tables, then indexes, then triggers. The order of triggers matters, because they run in it. */
export function contents(db: DatabaseSync) {
  const schema = db.prepare("SELECT type,name,tbl_name,sql FROM sqlite_master ORDER BY type,CASE WHEN type='index' THEN name END,rowid").all();
  const tables = schema.filter(s => s.type === 'table').map(s => {
    const name = String(s.name), numbered = !/WITHOUT ROWID/i.test(String(s.sql));
    const read = (order: string) => digest(JSON.stringify(db.prepare(`SELECT ${numbered ? 'rowid AS row_number,' : ''}* FROM "${name}"${order}`).all()));
    return { name, numbered, rows: Number(db.prepare(`SELECT count(*) AS n FROM "${name}"`).get()!.n), natural: read(''), byNumber: numbered ? read(' ORDER BY rowid') : null };
  });
  return { schema, tables, version: db.prepare('PRAGMA user_version').get() };
}

type Cursors = { list: string; history: string; captures: string | null; report: string | null; search: string | null };
/** What people read, page by page. Passing the cursors of an earlier reading continues it instead of starting again. */
export function readings(f: { database: string; storeId: string; source: string; plans: string[] }, held?: Cursors) {
  const store = new Store(f.database, { readOnly: true });
  try {
    store.bindReads(f.source, true);
    const { storeId, source } = f, binding = { sourceId: source, verified: true }, big = { storeId, binding, source, plan: BIG, cleanupRev: 0 };
    const first = { list: store.list({ limit: 3 }), history: store.history(source, BIG, 0, 7, true), captures: store.documentCaptures(big),
      report: store.taskReportHistory(source, BIG, 'a', BIG_REVISIONS), search: store.search({ q: 'Synthetic', limit: 2 }) };
    const cursors: Cursors = held ?? { list: first.list.nextCursor!, history: first.history.nextCursor!, captures: first.captures.nextCursor, report: first.report.nextCursor, search: first.search.nextCursor };
    const next = { list: store.list({ limit: 3, cursor: Number(cursors.list) }), history: store.history(source, BIG, Number(cursors.history), 7, true),
      captures: cursors.captures ? store.documentCaptures(big, cursors.captures) : null,
      report: cursors.report ? store.taskReportHistory(source, BIG, 'a', BIG_REVISIONS, cursors.report) : null,
      search: cursors.search ? store.search({ q: 'Synthetic', limit: 2, cursor: cursors.search }) : null };
    const documents = store.db.prepare('SELECT id,plan FROM captures ORDER BY id').all().filter(c => c.plan === BIG).map(c => digest(JSON.stringify(store.document(source, BIG, 0, Number(c.id)))));
    const all = { first, next, documents, detail: [BIG, LIVE, f.plans[1]!, f.plans[3]!].map(plan => store.detail(source, plan, 0, true)),
      archived: store.list({ archived: 'only' }), graph: store.planGraph({ storeId, binding, source, plan: LIVE, revision: 3, cleanupRev: 0 }),
      runs: store.subagentRuns({ storeId, binding, source, root: 'ses-main', plan: LIVE, cleanupRev: 0, view: 'useful' }, 1_800_000_100_000),
      refusals: store.delegationRefusals(source, 'ses-main'), recovery: store.pendingRunRecoveryAt(source, `${f.database}`, 2), loaded: store.loadedFingerprint(source, 'fixture-install') };
    return { cursors, text: JSON.stringify(all, (key, value) => key === 'readAt' ? undefined : value) };
  } finally { store.close(); }
}

/** Runs a compaction in its own process and kills it as soon as `reached` says so. */
export async function killAt(database: string, storeId: string, reached: (seen: { output: string; journal: number; written: boolean; hadJournal: boolean }) => boolean) {
  const journal = `${database}-journal`, start = fs.lstatSync(database, { bigint: true }).mtimeNs;
  const child = spawn(process.execPath, ['--no-warnings', '--experimental-strip-types', COMPACTION_PROCESS, 'compact', database, storeId], { stdio: ['ignore', 'pipe', 'inherit'] });
  const exited = once(child, 'exit');
  let output = '', hadJournal = false;
  child.stdout.on('data', data => { output += data; });
  while (child.exitCode === null) {
    const size = fs.lstatSync(journal, { throwIfNoEntry: false })?.size ?? 0;
    hadJournal ||= size > 0;
    if (reached({ output, journal: size, written: fs.lstatSync(database, { bigint: true }).mtimeNs !== start, hadJournal })) { child.kill('SIGKILL'); break; }
    await turn();
  }
  await exited;
  return { killed: child.signalCode === 'SIGKILL', output, hot: (fs.lstatSync(journal, { throwIfNoEntry: false })?.size ?? 0) > 0 };
}

if (process.argv[2] === 'compact') {
  // Written before the synchronous rewrite, so the parent knows how far this process is.
  writeSync(1, 'checking\n');
  const result = compactStore(process.argv[3]!, process.argv[4]!, () => { writeSync(1, 'compacting\n'); });
  writeSync(1, `${JSON.stringify(result)}\n`);
}
