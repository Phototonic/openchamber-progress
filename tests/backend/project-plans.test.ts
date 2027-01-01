import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { linkSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { nodeDialect } from '../../service/openspec-root.ts';
import { createPlanningToolsCheck } from '../../service/planning-tools.ts';
import { createProjectPlans } from '../../service/project-plans.ts';
import { decodePlanText } from '../../service/project-plans-text.ts';
import { createProgressServer } from '../../service/server.ts';
import { jsonBytes } from '../../shared/openspec.ts';
import { FILE_PLAN_TOOLS } from '../../shared/planning-tools.ts';
import {
  PROJECT_PLAN_LIMITS, PROJECT_PLAN_ROUTES, isProjectPlanId, parseProjectPlanDocumentReply, parseProjectPlanDocumentRequest, parseProjectPlanListReply, parseProjectPlanListRequest, parseProjectPlanReply, parseProjectPlanRequest, projectPlansEnabled, superpowersElsewhereEnabled,
  type ProjectPlanId, type ProjectPlanListRequest, type ProjectPlanReading, type ProjectPlanTool,
} from '../../shared/project-plans.ts';
import { Store } from '../../shared/store.ts';
import { readProjectPlanDocument, type ServiceHost } from '../../ui/shared/source.ts';
import { snapshot, watchedDialect } from './beads-fixture.ts';

// The plan files of five tools, read from synthetic folders. No tool is installed or started.

const skipWindows = process.platform === 'win32' ? 'the case needs a POSIX file system' : false;
const scratch = mkdtempSync(path.join(realpathSync(tmpdir()), 'project-plans-'));
after(() => rmSync(scratch, { recursive: true, force: true }));
let counter = 0;
/** A folder with these files; the order of the names is the order in which they changed. */
function folder(files: Record<string, string>): string {
  const dir = path.join(scratch, `project-${++counter}`);
  mkdirSync(dir);
  Object.entries(files).forEach(([name, text], n) => { const file = path.join(dir, name); mkdirSync(path.dirname(file), { recursive: true }); writeFileSync(file, text); utimesSync(file, 1_700_000_000 + n, 1_700_000_000 + n); });
  return dir;
}
const plans = createProjectPlans();
async function list(directory: string, reader = plans, more: Partial<ProjectPlanListRequest> = {}) {
  const result = await reader.list({ directory, ...more });
  assert.ok(result.ok);
  const reply = parseProjectPlanListReply(JSON.parse(JSON.stringify(result.reply)));
  assert.deepEqual(reply, result.reply, 'the reply is one the interface accepts');
  return result.reply;
}
async function read(directory: string, id: ProjectPlanId, reader = plans): Promise<ProjectPlanReading | null> {
  const result = await reader.plan({ directory, id });
  assert.ok(result.ok);
  assert.deepEqual(parseProjectPlanReply(JSON.parse(JSON.stringify(result.reply)), { directory, id }), result.reply, 'the reply is one the interface accepts');
  return result.reply.plan;
}
async function document(directory: string, id: ProjectPlanId, wanted: string, cursor: string | null = null) {
  const result = await plans.document({ directory, id, document: wanted, cursor });
  assert.ok(result.ok);
  assert.deepEqual(parseProjectPlanDocumentReply(JSON.parse(JSON.stringify(result.reply)), { directory, id, document: wanted, cursor }), result.reply);
  return result.reply;
}

const SUPERPOWERS = '# Search Implementation Plan\n> Use superpowers:executing-plans\n\n**Goal:** Find notes.\n**Spec:** docs/superpowers/specs/search.md\n### Task 1: Index\n- [x] **Step 1**\n### Task 2: Query\n- [ ] **Step 1**\n';
const EVERYTHING = {
  '.specify/feature.json': '{"feature_directory":"specs/002-share"}',
  'specs/001-albums/spec.md': '# Spec', 'specs/001-albums/tasks.md': '# Tasks: Albums\n- [x] T001 a\n- [ ] T002 b (depends on T001)\n', 'specs/001-albums/contracts/api.md': '# API',
  'specs/002-share/plan.md': '# Plan', 'specs/notes/readme.md': 'not a feature',
  'docs/superpowers/specs/search.md': '# Design', 'docs/superpowers/plans/2026-01-01-search.md': SUPERPOWERS,
  'docs/plans/old.md': SUPERPOWERS, 'docs/plans/mine.md': '# Mine\n- [ ] private\n',
  '.omo/plans/billing.md': '# billing\n## TODOs\n- [x] 1. Model\n- [ ] 2. Mail\n  Blocked by: 1\n', '.omo/notepads/billing/learnings.md': '# Learnings', '.omo/plans/idle.md': '# idle\n- [ ] one\n',
  '.slim/plans/sync.md': '# Sync\n| Unit | Outcome | Prerequisites |\n|--|--|--|\n| U1 | Store | none |\n| U2 | Queue | U1 |\n',
  '.slim/deepwork/ses_deep.md': 'status: active\nslug: tidy\n', '.slim/deepwork/tidy/progress.md': '# Tidy up\nGoal: fewer files\n',
  '.planning/ROADMAP.md': '### Phase 1: Base\n**Goal**: It runs\n### Phase 2: More\n**Depends on**: Phase 1\n', '.planning/STATE.md': 'Phase: 2 of 2\n',
  '.planning/phases/01-base/01-01-PLAN.md': '---\nwave: 1\ndepends_on: []\n---\n<objective>\nScaffold\n</objective>', '.planning/phases/01-base/01-01-SUMMARY.md': '---\nstatus: complete\n---\n',
  '.planning/phases/01-base/01-RESEARCH-SUMMARY.md': 'not a plan', '.planning/phases/01-base/01-VERIFICATION.md': '---\nstatus: gaps_found\n---\n', '.planning/phases/02-more/02-CONTEXT.md': '# Context',
};
function everything(): string {
  const dir = folder(EVERYTHING);
  writeFileSync(path.join(dir, '.omo/boulder.json'), JSON.stringify({ active_work_id: 'a', works: {
    a: { active_plan: path.join(dir, '.omo/plans/billing.md'), status: 'paused', session_ids: ['opencode:ses_one'] },
    b: { active_plan: path.join(dir, '.omo/plans/idle.md'), status: 'active', session_ids: ['ses_two'], worktree_path: path.join(scratch, 'elsewhere') } } }));
  return dir;
}

test('every tool’s plans are listed in one shape, with what its own files say of them', { skip: skipWindows }, async () => {
  const dir = everything(), before = snapshot(dir), reply = await list(dir);
  assert.deepEqual(reply.tools.toSorted(), [...FILE_PLAN_TOOLS].toSorted());
  assert.deepEqual(reply.plans.map(plan => [plan.id.tool, plan.id.path, plan.title, `${plan.counts.done}/${plan.counts.total}`, plan.current, plan.work, plan.verification, plan.sessions.join()]).toSorted(), [
    ['gsd', '.planning/phases/01-base', 'Phase 1: Base', '1/1', false, null, 'gaps', ''],
    ['gsd', '.planning/phases/02-more', 'Phase 2: More', '0/0', true, null, 'none', ''],
    ['omo', '.omo/plans/billing.md', 'billing', '1/2', true, 'paused', null, 'ses_one'],
    ['omo', '.omo/plans/idle.md', 'idle', '0/1', false, null, null, ''],
    ['slim', '.slim/deepwork/tidy', 'Tidy up', '0/0', true, 'active', null, 'ses_deep'],
    ['slim', '.slim/plans/sync.md', 'Sync', '0/2', false, null, null, ''],
    ['speckit', 'specs/001-albums', 'Albums', '1/2', false, null, null, ''],
    ['speckit', 'specs/002-share', '002-share', '0/0', true, null, null, ''],
    ['superpowers', 'docs/plans/old.md', 'Search', '1/2', false, null, null, ''],
    ['superpowers', 'docs/superpowers/plans/2026-01-01-search.md', 'Search', '1/2', false, null, null, ''],
  ]);
  assert.deepEqual([reply.hidden, reply.gaps, reply.plans.every(plan => plan.complete)], [0, [], true]);
  assert.ok(reply.plans.every(plan => plan.changedAt === null || Math.abs(plan.changedAt / 1000 - 1_700_000_000) < 100 || plan.id.path.endsWith('002-share') || plan.id.path.endsWith('02-more')));
  assert.deepEqual(snapshot(dir), before, 'nothing is written');
  // No path of this machine leaves the service.
  assert.equal(JSON.stringify(reply).includes(scratch), false);
});

test('one plan has its items, documents and links; a document is found by its place in the listing alone', { skip: skipWindows }, async () => {
  const dir = everything();
  const paths = async (tool: ProjectPlanTool, at: string) => (await read(dir, { tool, path: at }))?.documents.map(doc => doc.path);
  const albums = (await read(dir, { tool: 'speckit', path: 'specs/001-albums' }))!;
  assert.deepEqual([albums.items[1]!.waits, albums.complete], [[albums.items[0]!.key], true]);
  assert.deepEqual(albums.documents.map(doc => doc.path), ['specs/001-albums/spec.md', 'specs/001-albums/tasks.md', 'specs/001-albums/contracts/api.md']);
  assert.deepEqual(await paths('superpowers', 'docs/superpowers/plans/2026-01-01-search.md'), ['docs/superpowers/plans/2026-01-01-search.md', 'docs/superpowers/specs/search.md']);
  assert.deepEqual(await paths('omo', '.omo/plans/billing.md'), ['.omo/plans/billing.md', '.omo/notepads/billing/learnings.md']);
  const phase = (await read(dir, { tool: 'gsd', path: '.planning/phases/02-more' }))!;
  assert.deepEqual([phase.dependsOn, phase.items, phase.documents.length], ['Phase 1', [], 1]);
  const id: ProjectPlanId = { tool: 'speckit', path: 'specs/001-albums' };
  assert.deepEqual(await document(dir, id, albums.documents[2]!.id), { page: { document: albums.documents[2]!.id, path: 'specs/001-albums/contracts/api.md', text: '# API', next: null }, reason: null });
  assert.deepEqual(await document(dir, id, 'd0'), { page: null, reason: null });
  assert.equal(await read(dir, { tool: 'speckit', path: 'specs/009-gone' }), null);
});

test('a long document comes in pages that never split a character', { skip: skipWindows }, async () => {
  const text = `# x\n- [ ] a\n${'😀'.repeat(40_000)}`, dir = folder({ '.omo/plans/long.md': text }), id: ProjectPlanId = { tool: 'omo', path: '.omo/plans/long.md' };
  const wanted = (await read(dir, id))!.documents[0]!.id;
  let whole = '', cursor: string | null = null, pages = 0;
  do { const { page } = await document(dir, id, wanted, cursor); assert.equal(Buffer.from(page!.text).toString(), page!.text); whole += page!.text; cursor = page!.next; pages++; } while (cursor !== null);
  assert.deepEqual([whole === text, pages > 1], [true, true]);
});

test('the pages of a document are of one text: a file that changes in between is read again from its start', { skip: skipWindows }, async () => {
  const at = '.omo/plans/long.md', id: ProjectPlanId = { tool: 'omo', path: at }, lines = Array.from({ length: 3000 }, (_, n) => `- [ ] ${n + 1}. step ${n + 1}`).join('\n'), changed = `# New\n\nA line above.\n${lines}`, dir = folder({ [at]: lines });
  const wanted = (await read(dir, id))!.documents[0]!.id, first = (await document(dir, id, wanted)).page!;
  writeFileSync(path.join(dir, at), changed);
  assert.deepEqual(await document(dir, id, wanted, first.next), { page: null, reason: 'file-unreadable' }, 'an offset into the text as it was is no place in this one');
  // The interface puts the pages together. `edits` are the texts written before its second, third, … request.
  const joined = async (edits: string[]) => {
    writeFileSync(path.join(dir, at), lines);
    let sent = 0;
    const host = { isReadCurrent: () => true, serviceRequest: async (request: { body?: string }) => {
      if (sent++ && edits.length) writeFileSync(path.join(dir, at), edits.shift()!);
      const result = await plans.document(parseProjectPlanDocumentRequest(JSON.parse(request.body!))!);
      assert.ok(result.ok);
      return { status: 200, body: JSON.stringify(result.reply) };
    } } as unknown as ServiceHost;
    const got = await readProjectPlanDocument(host, { projectPlans: 1 }, { directory: dir, id, document: wanted });
    assert.ok(got.ok);
    return got.reply;
  };
  assert.deepEqual(await joined([]), { path: at, text: lines, complete: true, reason: null });
  assert.deepEqual(await joined([changed]), { path: at, text: changed, complete: true, reason: null });
  // One that keeps changing is not chased: the beginning that was read last, marked as not whole.
  const endless = await joined(Array.from({ length: 9 }, (_, n) => `${n}\n${lines}`));
  assert.deepEqual([endless.complete, endless.reason, `2\n${lines}`.startsWith(endless.text!) || `1\n${lines}`.startsWith(endless.text!)], [false, 'file-unreadable', true]);
});

test('a path that a tool wrote down is judged quickly, whatever it is', { skip: skipWindows }, async () => {
  const slashes = `a${'\\'.repeat(120_000)}b`, up = '../'.repeat(83_000), back = `${'b'.repeat(125_000)}${'/b/..'.repeat(25_000)}`;
  for (const [shape, hostile] of Object.entries({ slashes, up, back })) {
    const dir = folder({
      '.specify/feature.json': JSON.stringify({ feature_directory: hostile }), 'specs/001-a/tasks.md': '- [ ] T001 a',
      'docs/superpowers/plans/a.md': `**Spec:** ${hostile}.md\n### Task 1: a\n- [ ] b\n`, '.omo/plans/a.md': '- [ ] a',
      '.omo/boulder.json': JSON.stringify({ active_plan: '.omo/plans/a.md', worktree_path: hostile }), '.sisyphus/boulder.json': JSON.stringify({ active_plan: hostile }),
      '.planning/phases/01-a/01-01-PLAN.md': `---\nphase: a${' '.repeat(250_000)}b\n---\n`,
    }), started = performance.now(), reply = await list(dir), ms = Math.round(performance.now() - started);
    assert.deepEqual([reply.plans.length, reply.gaps], [4, []], shape);
    assert.ok(ms < 1000, `${shape}: ${ms} ms`);
  }
});

test('in the folder other tools use too, a file that cannot be read is a gap and not a plan', { skip: skipWindows }, async () => {
  const outside = folder({ 'note.md': SUPERPOWERS }), dir = folder({ 'docs/plans/roadmap.md': 'x'.repeat(PROJECT_PLAN_LIMITS.documentBytes + 1), 'docs/plans/binary.md': 'a\0b', 'docs/plans/plain.md': '# Mine' });
  linkSync(path.join(outside, 'note.md'), path.join(dir, 'docs/plans/note.md'));
  symlinkSync(path.join(outside, 'note.md'), path.join(dir, 'docs/plans/linked.md'));
  symlinkSync(path.join(outside, 'note.md'), path.join(dir, 'docs/plans/logo.png'));
  const reply = await list(dir);
  assert.deepEqual([reply.tools, reply.plans, reply.hidden], [[], [], 0]);
  assert.deepEqual(reply.gaps.map(gap => `${gap.reason} ${gap.file}`).toSorted(), ['file-linked docs/plans/linked.md', 'file-not-text docs/plans/binary.md', 'file-oversized docs/plans/roadmap.md', 'file-unreadable docs/plans/note.md']);
  // A plan that is open and can no longer be read is not said to be gone.
  assert.equal((await read(dir, { tool: 'superpowers', path: 'docs/plans/roadmap.md' }))!.complete, false);
});

test('a plan that cannot be made out is a gap of its own, and every other plan is still there', { skip: skipWindows }, async () => {
  const odd = '.slim/plans/odd.md', dir = folder({ 'docs/superpowers/plans/good.md': SUPERPOWERS, '.slim/plans/a.md': '# A\n| Unit | Prerequisites |\n|---|---|\n| U1 | none |\n', [odd]: `# Odd\n| Unit | Prerequisites |\n|---|---|\n| ${'some words '.repeat(20_000)} | U1 |\n` });
  const all = await list(dir);
  assert.deepEqual([all.plans.map(plan => plan.id.path).sort(), all.gaps], [['.slim/plans/a.md', odd, 'docs/superpowers/plans/good.md'], []], 'a very long first cell is no fault');
  // Whatever goes wrong inside one plan stays there.
  const failing = createProjectPlans({ dialect: watchedDialect({ open: async (file, real) => { const handle = await real(); return file.endsWith('odd.md') ? { path: () => handle.path(), stat: () => handle.stat(), read: (into, at) => handle.read(into, at), close: async () => { await handle.close(); throw new Error('a fault nobody expects'); } } : handle; } }) });
  const listed = await list(dir, failing);
  assert.deepEqual([listed.plans.map(plan => [plan.id.path, plan.complete]).sort(), listed.gaps], [[['.slim/plans/a.md', true], [odd, false], ['docs/superpowers/plans/good.md', true]], [{ reason: 'file-unreadable', file: odd }]]);
  const one = await read(dir, { tool: 'slim', path: odd }, failing);
  assert.deepEqual([one?.complete, one?.items, one?.gaps, one?.documents.map(at => at.path)], [false, [], [{ reason: 'file-unreadable', file: odd }], [odd]]);
});

test('a list of some tools looks for nothing of the others', { skip: skipWindows }, async () => {
  const dir = folder(EVERYTHING), watched = watchedDialect(), result = await createProjectPlans({ dialect: watched }).list({ directory: dir, tools: ['superpowers', 'gsd'] });
  assert.ok(result.ok);
  assert.deepEqual([[...result.reply.tools].sort(), [...new Set(result.reply.plans.map(plan => plan.id.tool))].sort()], [['gsd', 'superpowers'], ['gsd', 'superpowers']]);
  assert.deepEqual(watched.touched.filter(file => /(?:^|[\\/])(?:\.slim|\.omo|\.sisyphus|\.specify|specs)(?:[\\/]|$)/.test(path.relative(dir, file)) && !path.relative(dir, file).startsWith('docs')), []);
});

test('Superpowers: the record of a run says which tasks of its own plan are done, and of no other', { skip: skipWindows }, async () => {
  const plan = (title: string) => `# ${title} Implementation Plan\n### Task 1: One\n- [ ] **Step 1**\n### Task 2: Two\n- [ ] **Step 1**\n`, home = '.superpowers/sdd', at = (name: string) => `docs/superpowers/plans/${name}.md`;
  const dir = folder({
    [`${home}/a/progress.md`]: `# SDD ledger — plan: ${at('a')}\nTask 1: complete (commits a..b, review clean)\n`, [`${home}/a/task-1-report.md`]: '# Report', [`${home}/started/notes.md`]: 'no record yet',
    [`${home}/gone/progress.md`]: `# SDD ledger — plan: ${at('gone')}\nTask 1: complete\nTask 2: complete\n`, [`${home}/mine/progress.md`]: 'Task 1: complete\n', [`${home}/progress.md`]: `# SDD ledger — plan: ${at('c')}\nTask 1: complete\n`,
    [at('a')]: plan('A'), [at('b')]: plan('B'), [at('c')]: plan('C'),
  });
  mkdirSync(path.join(dir, home, 'b')); writeFileSync(path.join(dir, home, 'b/progress.md'), `# SDD ledger — plan: ${path.join(dir, at('b'))}\nTask 1: complete\nTask 2: complete (1 parked)\n`);
  mkdirSync(path.join(dir, home, 'c')); writeFileSync(path.join(dir, home, 'c/progress.md'), `# SDD ledger — plan: ${path.join(scratch, 'elsewhere', at('c'))}\nTask 1: complete\n`);
  const before = snapshot(dir), reply = await list(dir);
  assert.deepEqual(reply.plans.map(found => [found.title, found.counts]).toSorted(), [
    ['A', { total: 2, done: 1, stopped: 0, unknown: 0 }], ['B', { total: 2, done: 2, stopped: 0, unknown: 0 }], ['C', { total: 2, done: 0, stopped: 0, unknown: 2 }],
  ]);
  assert.deepEqual([reply.gaps, reply.plans.find(found => found.title === 'A')!.changedAt], [[], 1_700_000_006_000], 'a missing record is no gap, and one that changes is no change of the plan');
  const one = (await read(dir, { tool: 'superpowers', path: at('a') }))!;
  assert.deepEqual([one.items.map(item => [item.state, item.evidence, item.steps[0]!.done]), one.complete, one.documents.map(doc => doc.path)], [[['done', 'status', null], ['open', 'status', null]], true, [at('a')]]);
  assert.deepEqual(snapshot(dir), before, 'nothing is written');
  // Nor is any of it opened for the plans of another tool, or where the project has no plan of this one.
  mkdirSync(path.join(dir, '.omo/plans'), { recursive: true }); writeFileSync(path.join(dir, '.omo/plans/x.md'), '- [ ] x');
  const watched = watchedDialect(), others = await createProjectPlans({ dialect: watched }).list({ directory: dir, tools: ['omo', 'slim', 'speckit', 'gsd'] });
  assert.ok(others.ok && others.reply.plans.length === 1);
  const none = folder({ [`${home}/a/progress.md`]: 'x', 'docs/plans/mine.md': '# Mine\n- [ ] a\n' });
  assert.ok((await createProjectPlans({ dialect: watched }).list({ directory: none })).ok);
  assert.deepEqual(watched.touched.filter(file => file.includes('.superpowers')), []);
});

test('Superpowers: a record that is a link is not followed, and too many are not all read', { skip: skipWindows }, async () => {
  const at = 'docs/superpowers/plans/a.md', plan = '### Task 1: One\n- [ ] s\n', record = `# SDD ledger — plan: ${at}\nTask 1: complete\n`, home = '.superpowers/sdd';
  const outside = folder({ 'run/progress.md': record }), dir = folder({ [at]: plan, [`${home}/a/notes.md`]: '' });
  symlinkSync(path.join(outside, 'run/progress.md'), path.join(dir, home, 'a/progress.md'));
  symlinkSync(path.join(outside, 'run'), path.join(dir, home, 'b'));
  const dialect = watchedDialect(), reader = createProjectPlans({ dialect }), reply = await list(dir, reader), files = [`${home}/a/progress.md`, `${home}/b`];
  assert.deepEqual([reply.plans.map(found => found.counts), reply.gaps.map(gap => `${gap.reason} ${gap.file}`).toSorted()], [[{ total: 1, done: 0, stopped: 0, unknown: 1 }], files.map(file => `file-linked ${file}`)]);
  assert.ok(dialect.opened.every(name => !name.startsWith(outside)), 'nothing outside the folder is opened');
  const one = (await read(dir, { tool: 'superpowers', path: at }, reader))!;
  assert.deepEqual([one.items[0]!.state, one.complete], ['unknown', false]);
  const linked = folder({ [at]: plan, 'elsewhere/sdd/a/progress.md': record });
  symlinkSync(path.join(linked, 'elsewhere'), path.join(linked, '.superpowers'));
  const whole = await list(linked);
  assert.deepEqual([whole.plans[0]!.counts.unknown, whole.gaps], [1, [{ reason: 'file-linked', file: home }]]);
  // The names start with a date, so the newest records are the last ones.
  const many = folder({ [at]: plan, ...Object.fromEntries(Array.from({ length: 101 }, (_, n) => [`${home}/r${String(n).padStart(3, '0')}/progress.md`, n === 100 ? record : 'x'])) }), watched = watchedDialect(), most = await list(many, createProjectPlans({ dialect: watched }));
  assert.deepEqual([most.plans[0]!.counts.done, most.gaps, watched.opened.filter(file => file.endsWith('progress.md')).length], [1, [{ reason: 'bound-reached', file: home }], 100]);
});

test('Superpowers: the records of one plan are taken together, however many ids they name', { skip: skipWindows }, async () => {
  const at = 'docs/superpowers/plans/a.md', home = '.superpowers/sdd', first = `# SDD ledger — plan: ${at}\n`, plan = '### Task 1: One\n- [ ] s\n### Task 2: Two\n- [ ] s\n### Task 3: Three\n- [ ] s\n';
  const two = await list(folder({ [at]: plan, [`${home}/a/progress.md`]: `${first}Task 1: complete\n`, [`${home}/a-plans/progress.md`]: `${first}Task 2: complete\n` }));
  assert.deepEqual([two.plans[0]!.counts, two.gaps], [{ total: 3, done: 2, stopped: 0, unknown: 0 }, []]);
  // As many records as are read, each as large as a file may be and with ids of its own: the request must still end in its time.
  const full = (n: number) => first + Array.from({ length: 12_000 }, (_, line) => `Task ${(n * 12_000 + line + 10).toString(36)}: complete`).join('\n');
  const many = await list(folder({ [at]: plan, ...Object.fromEntries(Array.from({ length: 100 }, (_, n) => [`${home}/r${n}/progress.md`, full(n)])) }));
  assert.deepEqual([many.plans.length, many.gaps], [1, [{ reason: 'bound-reached', file: home }]], 'no more ids are kept than a plan may have tasks');
  // What was left out may be about any task that the kept part does not name.
  const cut = await list(folder({ [at]: plan, [`${home}/a/progress.md`]: `${first}Task 1: complete\n`, [`${home}/b/progress.md`]: full(1) }));
  assert.deepEqual([cut.plans[0]!.counts, cut.gaps], [{ total: 3, done: 1, stopped: 0, unknown: 2 }, [{ reason: 'bound-reached', file: home }]]);
});

test('only a tool’s own plan files can be asked for', { skip: skipWindows }, async () => {
  const good: [string, string][] = [['speckit', 'specs/001-a'], ['omo', '.omo/plans/a.md'], ['omo', '.sisyphus/plans/a.md'], ['slim', '.slim/deepwork/a'], ['gsd', '.planning/phases/01-a'], ['superpowers', 'docs/plans/a.md'],
    ['superpowers', 'plans/a.md'], ['superpowers', '.agents/plans/a.md'], ['superpowers', 'specs/plans/a.md'], ['superpowers', 'docs/The-Plan.MD'], ['superpowers', 'PLAN.md']];
  for (const [tool, at] of good) assert.ok(isProjectPlanId({ tool, path: at }), at);
  for (const [tool, at] of [['speckit', 'specs/../.env'], ['speckit', 'specs'], ['speckit', '/specs/a'], ['speckit', 'specs/.git'], ['omo', '.omo/plans/a.json'], ['omo', '.omo/plans/.md'], ['omo', '.omo/plans/x/a.md'], ['omo', 'specs/a'], ['slim', '.slim/plans/a'], ['openspec', 'specs/a'],
    ['omo', '.omo\\plans\\a.md'], ['gsd', '.planning/phases/a:b'],
    // Nor does one of the places of Superpowers open the folders in it, other names, dotfiles, or the way out.
    ['superpowers', 'docs/notes.md'], ['superpowers', 'README.md'], ['superpowers', 'plan'], ['superpowers', 'PLAN.txt'], ['superpowers', '.plan.md'], ['superpowers', 'plans/.a.md'], ['superpowers', 'plans/old/a.md'], ['superpowers', 'docs/x/plan.md'],
    ['superpowers', '.agents/plan.md'], ['superpowers', 'src/plan.md'], ['superpowers', '../plan.md'], ['superpowers', '/plan.md'], ['superpowers', './plan.md'], ['superpowers', 'plans/../plan.md'], ['superpowers', '/plans/a.md'], ['superpowers', 'plans'], ['omo', 'plans/a.md'], ['speckit', 'PLAN.md'],
    // A name in the project folder is not the folder it begins like.
    ['speckit', 'specsx'], ['slim', '.slim/deepworkx']] as const) assert.equal(isProjectPlanId({ tool, path: at }), false, at);
  // A folder that is not Spec Kit's, and a plan in the shared folder that is not Superpowers', are not read by asking either.
  const dir = folder({ 'specs/001-a/tasks.md': '- [ ] T001 a', 'docs/plans/mine.md': '# Mine\n- [ ] private\n' });
  assert.deepEqual([await list(dir), await read(dir, { tool: 'speckit', path: 'specs/001-a' }), await read(dir, { tool: 'superpowers', path: 'docs/plans/mine.md' })], [{ tools: [], plans: [], hidden: 0, gaps: [] }, null, null]);
});

/** One plan in each of the places, with its folder's own name in the title. */
const ELSEWHERE = { 'plans/2026-01-02-a.md': 'A', '.agents/plans/b.md': 'B', 'specs/plans/c.md': 'C', 'docs/plan-d.md': 'D', 'MASTERPLAN.md': 'E' };
const headed = (title: string) => `# ${title} Implementation Plan\n> REQUIRED SUB-SKILL: Use superpowers:executing-plans\n### Task 1: One\n- [x] a\n### Task 2: Two\n- [ ] b\n`;
const elsewhere = (extra: Record<string, string> = {}) => folder({ ...Object.fromEntries(Object.entries(ELSEWHERE).map(([name, title]) => [name, headed(title)])), ...extra });

test('Superpowers plans in the other usual places are listed for a request that asks for them, and for no other', { skip: skipWindows }, async () => {
  const dir = elsewhere({ 'docs/plans/f.md': headed('F') }), all = await list(dir, plans, { elsewhere: true });
  assert.deepEqual(all.plans.map(plan => [plan.id.path, plan.title, plan.counts.done, plan.counts.total, plan.complete]), [['docs/plans/f.md', 'F', 1, 2, true], ...Object.entries(ELSEWHERE).reverse().map(([name, title]) => [name, title, 1, 2, true])], 'the last changed first');
  assert.deepEqual([all.tools, all.hidden, all.gaps], [['superpowers'], 0, []]);
  const plain = await list(dir);
  assert.deepEqual([plain.plans.map(plan => plan.id.path), plain.tools, plain.hidden, plain.gaps], [['docs/plans/f.md'], ['superpowers'], 0, []]);
  assert.deepEqual((await list(dir, plans, { elsewhere: true, tools: ['omo'] })).plans, [], 'the key asks for Superpowers only where it is asked for');
  // Each opens like any other plan, with the record of its run.
  mkdirSync(path.join(dir, '.superpowers/sdd/e'), { recursive: true }); writeFileSync(path.join(dir, '.superpowers/sdd/e/progress.md'), '# SDD ledger — plan: MASTERPLAN.md\nTask 2: complete\n');
  for (const name of Object.keys(ELSEWHERE)) {
    const id: ProjectPlanId = { tool: 'superpowers', path: name }, one = (await read(dir, id))!;
    assert.deepEqual([one.items.map(item => item.state), one.documents.map(at => at.path), one.complete], [['done', name === 'MASTERPLAN.md' ? 'done' : 'open'], [name], true], name);
    assert.match((await document(dir, id, one.documents[0]!.id)).page!.text, /superpowers:executing-plans/);
  }
});

test('a file in one of those places that does not begin as a plan of Superpowers is as good as not there', { skip: skipWindows }, async () => {
  const mine = '# Mine\nWritten with superpowers:writing-plans\n- [ ] private\n', others = Object.fromEntries(Object.keys(ELSEWHERE).map(name => [name, mine]));
  const dir = folder({ ...others, 'plans/big.md': `# Mine\n${'x'.repeat(PROJECT_PLAN_LIMITS.documentBytes)}`, 'plans/binary.md': `a\0${headed('Binary')}`, 'docs/notes.md': headed('Notes'), 'README.md': headed('Readme'), 'plans/old/plan.md': headed('Old'), 'PACKAGE.md': headed('Package'), 'package.json': '{}' });
  writeFileSync(path.join(dir, 'plans/latin.md'), Buffer.concat([Buffer.alloc(200, 0xe9), Buffer.from(headed('Latin'))]));
  const dialect = watchedDialect(), reader = createProjectPlans({ dialect });
  assert.deepEqual(await list(dir, reader, { elsewhere: true }), { tools: [], plans: [], hidden: 0, gaps: [] });
  assert.deepEqual(dialect.opened.map(file => path.relative(dir, file)).toSorted(), [...Object.keys(others), 'plans/big.md', 'plans/binary.md', 'plans/latin.md'].toSorted(), 'nothing is opened that does not have a name of a plan');
  const omo = { tool: 'omo', path: '.omo/plans/gone.md' } as const, asked = 'd0123456789abcdef';
  const nothing = [await read(dir, omo), await document(dir, omo, asked)];
  assert.deepEqual(nothing, [null, { page: null, reason: null }]);
  for (const name of [...Object.keys(others), 'plans/big.md', 'plans/binary.md', 'plans/latin.md', 'plans/gone.md']) {
    const id: ProjectPlanId = { tool: 'superpowers', path: name }, own = `d${createHash('sha256').update(name).digest('hex').slice(0, 16)}`;
    assert.deepEqual([await read(dir, id), await document(dir, id, own)], nothing, name);
  }
});

test('one that is a plan and cannot be read whole is a gap in the list, and open it is incomplete', { skip: skipWindows }, async () => {
  const dir = folder({ 'plans/big.md': headed('Big') + 'x'.repeat(PROJECT_PLAN_LIMITS.documentBytes), 'plans/good.md': headed('Good') }), reply = await list(dir, plans, { elsewhere: true });
  assert.deepEqual([reply.plans.map(plan => plan.id.path), reply.gaps], [['plans/good.md'], [{ reason: 'file-oversized', file: 'plans/big.md' }]]);
  assert.equal((await read(dir, { tool: 'superpowers', path: 'plans/big.md' }))!.complete, false);
});

test('a byte of an older encoding is read as its sign, and a file that is no text is still refused', { skip: skipWindows }, async () => {
  const utf = (text: string) => Buffer.from(text), dash = Buffer.from([0x96]), quote = Buffer.from([0x92]), rows = '| Unit | Needs |\n|--|--|\n| U1 | - |\n| U2 | U1 |\n';
  const dir = folder({ '.slim/plans/nul.md': 'a\0b', '.slim/plans/good.md': `# Good – it’s\n${rows}` }), put = (name: string, ...parts: Uint8Array[]) => writeFileSync(path.join(dir, '.slim/plans', name), Buffer.concat(parts));
  put('stray.md', utf('# Good '), dash, utf(' it'), quote, utf(`s\n${rows}計🧭`));
  put('nul-and-stray.md', utf('# A '), dash, Buffer.from([0]), utf(rows));
  put('cyrillic.md', Buffer.from([0xcf, 0xeb, 0xe0, 0xed, 0x20, 0xf0, 0xe0, 0xe1, 0xee, 0xf2, 0xfb]));
  put('packed.md', createHash('sha512').update('a').digest().map(byte => byte || 1));
  put('full.md', dash, utf('x'.repeat(PROJECT_PLAN_LIMITS.documentBytes - 1)));
  put('over.md', dash, utf('x'.repeat(PROJECT_PLAN_LIMITS.documentBytes)));
  const reply = await list(dir);
  assert.deepEqual(reply.gaps.map(gap => `${gap.reason} ${gap.file}`).toSorted(), ['file-not-text .slim/plans/cyrillic.md', 'file-not-text .slim/plans/nul-and-stray.md', 'file-not-text .slim/plans/nul.md', 'file-not-text .slim/plans/packed.md', 'file-oversized .slim/plans/over.md']);
  const [stray, good] = [await read(dir, { tool: 'slim', path: '.slim/plans/stray.md' }), await read(dir, { tool: 'slim', path: '.slim/plans/good.md' })];
  assert.deepEqual([stray!.title, stray!.complete, stray!.items], [good!.title, true, good!.items]);
  const page = await document(dir, stray!.id, stray!.documents[0]!.id);
  assert.equal(page.page!.text, `# Good – it’s\n${rows}計🧭`);
  // The mark of a page is of the text that is shown, so a long one is still read to its end.
  put('long.md', utf('a'), dash, utf('b'.repeat(200_000)), dash, utf('c'));
  const id: ProjectPlanId = { tool: 'slim', path: '.slim/plans/long.md' }, wanted = (await read(dir, id))!.documents[0]!.id;
  let whole = '', cursor: string | null = null;
  do { const { page } = await document(dir, id, wanted, cursor); whole += page!.text; cursor = page!.next; } while (cursor !== null);
  assert.equal(whole, `a–${'b'.repeat(200_000)}–c`);
  // In the shared places a plan is known by its beginning, also with such a byte in it.
  const shared = folder({});
  mkdirSync(path.join(shared, 'plans'));
  writeFileSync(path.join(shared, 'plans/a.md'), Buffer.concat([utf(headed('Shared')), dash]));
  assert.deepEqual((await list(shared, plans, { elsewhere: true })).plans.map(plan => plan.title), ['Shared']);
});

test('every form of UTF-8 is kept as it is beside a stray byte, and only what is none of them is read as another sign', () => {
  const bytes = (...at: number[]) => Uint8Array.from(at), long = new TextEncoder().encode('x'.repeat(200)), after = (...at: number[]) => decodePlanText(Uint8Array.from([...long, ...at]))?.slice(200);
  assert.equal(after(0x96, ...new TextEncoder().encode('é計🧭\ufeff\ufffd')), '–é計🧭\ufeff\ufffd');
  assert.equal(decodePlanText(bytes(0xef, 0xbb, 0xbf, 0x61)), 'a');
  assert.equal(decodePlanText(Uint8Array.from([0xef, 0xbb, 0xbf, ...long, 0x93, 0x94])), `${'x'.repeat(200)}“”`);
  for (const [at, text] of [[[0xc0, 0xaf], 'À¯'], [[0xe0, 0x80, 0xaf], 'à€¯'], [[0xed, 0xa0, 0x80], 'í\u00a0€'], [[0xf4, 0x90, 0x80, 0x80], 'ô\ufffd€€'], [[0xf5, 0x41], 'õA'], [[0xe8, 0xa8], 'è¨'], [[0xe9, 0x41], 'éA'], [[0x81, 0x80], '\ufffd€']] as const) assert.equal(after(...at), text, at.join(' '));
  for (const size of [1, 2, 3]) assert.equal(decodePlanText(Uint8Array.from([...long, ...[0xf0, 0x9f, 0xa7].slice(0, size)]), true), 'x'.repeat(200), 'the cut went through the last one');
  const controls = Array<number>(200).fill(1);
  assert.deepEqual([decodePlanText(bytes(...controls, 0x96)), decodePlanText(Uint8Array.from([...long, 1, 2, 0x96]))], [null, `${'x'.repeat(200)}\u0001\u0002–`], 'one stray byte among control characters is no text');
  assert.deepEqual([decodePlanText(bytes()), decodePlanText(bytes(0xe9)), decodePlanText(bytes(0xff, 0xfe)), decodePlanText(bytes(0x61, 0))], ['', 'é', null, null]);
});

test('a file without tasks is only a text when it was read whole, says nothing of its state and its tool has no record of it', { skip: skipWindows }, async () => {
  const notes = async (files: Record<string, string>) => Object.fromEntries((await list(folder(files))).plans.map(plan => [plan.id.path, plan.note]));
  const prose = '# Brief\n\nProse.\n', head = 'For agents: superpowers:executing-plans\n';
  assert.deepEqual(await notes({ '.slim/plans/a.md': prose, '.slim/plans/b.md': '# B\n**Status:** approved\n', '.slim/plans/c.md': '# C\n- [ ] a\n', '.slim/plans/d.md': '| Unit | Needs |\n|--|--|\n| U1 | - |\n', '.slim/plans/e.md': 'a\0', '.omo/plans/f.md': prose, 'docs/superpowers/plans/g.md': head + prose }),
    { '.slim/plans/a.md': true, '.slim/plans/b.md': false, '.slim/plans/c.md': false, '.slim/plans/d.md': false, '.slim/plans/e.md': false, '.omo/plans/f.md': true, 'docs/superpowers/plans/g.md': true });
  // A record of work on it, and one that cannot be read and may be about it.
  for (const [name, record, value] of [
    ['.omo/plans/a.md', '.omo/boulder.json', JSON.stringify({ active_plan: '.omo/plans/a.md', started_at: 'x', session_ids: [] })], ['.omo/plans/a.md', '.omo/boulder.json', '\0'],
    // Half of it is written, or it is no record at all.
    ['.omo/plans/a.md', '.omo/boulder.json', '{"active_plan":".omo/pla'], ['.omo/plans/a.md', '.sisyphus/boulder.json', ''], ['.omo/plans/a.md', '.omo/boulder.json', '[1]'],
    ['.slim/plans/a.md', '.slim/deepwork/ses_1.md', 'status: active\nslug: a\n'], ['.slim/plans/a.md', '.slim/deepwork/ses_1.md', '\0'], ['.slim/plans/a.md', '.slim/deepwork/a/progress.md', 'Status: active\n'],
    ['docs/superpowers/plans/a.md', '.superpowers/sdd/a/progress.md', '# SDD ledger — plan: docs/superpowers/plans/a.md\n'], ['docs/superpowers/plans/a.md', '.superpowers/sdd/a/progress.md', '\0'],
  ] as const) assert.equal((await notes({ [name]: name.startsWith('docs') ? head + prose : prose, [record]: value }))[name], false, `${record} ${JSON.stringify(value)}`);
  assert.equal((await notes({ '.omo/plans/a.md': prose, '.omo/boulder.json': '{}' }))['.omo/plans/a.md'], true, 'a record that names no plan');
  // What is a folder has its own stages: a feature, a phase or a run without tasks is not only a text.
  assert.deepEqual(await notes({ '.specify/x': '', 'specs/001-a/spec.md': prose, '.planning/phases/01-a/01-CONTEXT.md': prose, '.slim/deepwork/a/progress.md': prose }), { 'specs/001-a': false, '.slim/deepwork/a': false, '.planning/phases/01-a': false });
  const dir = folder({ '.slim/plans/a.md': prose }), plan = await read(dir, { tool: 'slim', path: '.slim/plans/a.md' });
  assert.equal(plan!.note, true);
  // Boxes that no task holds are said in the list and in the reply; without them the field is not there.
  const both = folder({ '.slim/plans/a.md': '# A\n- [x] **1. a**\n\n- [ ] b\n', '.slim/plans/b.md': '# B\n- [x] **1. a**\n' });
  assert.deepEqual((await list(both)).plans.map(at => [at.id.path, at.unread, at.complete] as const).toSorted((a, b) => a[0] < b[0] ? -1 : 1), [['.slim/plans/a.md', true, false], ['.slim/plans/b.md', undefined, true]]);
  const beside = await read(both, { tool: 'slim', path: '.slim/plans/a.md' });
  assert.deepEqual(parseProjectPlanReply({ plan: beside }, { directory: both, id: beside!.id })!.plan, beside);
  // An older service does not say it.
  const { note: _note, ...older } = plan!;
  assert.equal(parseProjectPlanReply({ plan: older }, { directory: dir, id: plan!.id })!.plan!.note, false);
  assert.equal(parseProjectPlanReply({ plan: { ...older, note: 'yes' } }, { directory: dir, id: plan!.id }), null);
});

test('links in those places are not followed and leave no gap, whatever they are', { skip: skipWindows }, async () => {
  const outside = elsewhere(), dir = folder({ 'specs/plans/own.md': headed('Own') });
  for (const name of ['plans', '.agents', 'docs']) symlinkSync(path.join(outside, name), path.join(dir, name));
  symlinkSync(path.join(outside, 'MASTERPLAN.md'), path.join(dir, 'PLAN.md')); linkSync(path.join(outside, 'MASTERPLAN.md'), path.join(dir, 'plan-hard.md')); symlinkSync(path.join(outside, 'specs/plans/c.md'), path.join(dir, 'specs/plans/c.md'));
  const dialect = watchedDialect(), reader = createProjectPlans({ dialect }), reply = await list(dir, reader, { elsewhere: true });
  // `docs` holds the places of Superpowers itself too: that link is told, as it always was.
  assert.deepEqual([reply.plans.map(plan => plan.id.path), reply.gaps.filter(gap => !gap.file!.startsWith('docs/'))], [['specs/plans/own.md'], []]);
  for (const name of ['plans/2026-01-02-a.md', '.agents/plans/b.md', 'specs/plans/c.md', 'docs/plan-d.md', 'PLAN.md', 'plan-hard.md']) assert.equal(await read(dir, { tool: 'superpowers', path: name }, reader), null, name);
  assert.ok(dialect.opened.every(name => name.startsWith(dir)), 'nothing outside the folder is opened');
});

test('a character that the end of the beginning goes through does not hide a plan', { skip: skipWindows }, async () => {
  const head = headed('Long'), size = Buffer.byteLength(head);
  for (const [character, bytes] of [['é', 2], ['計', 3], ['🧭', 4]] as const) for (let before = 1; before < bytes; before++) {
    const dir = folder({ 'plans/a.md': `${head}${'x'.repeat(4096 - size - before)}${character}\n` });
    assert.deepEqual((await list(dir, plans, { elsewhere: true })).plans.map(plan => plan.title), ['Long'], `${character} after ${before}`);
  }
});

test('beginnings are read up to a bound, and the list says where it stopped', { skip: skipWindows }, async () => {
  const many = (count: number, text: string) => Object.fromEntries(Array.from({ length: count }, (_, n) => [`plans/2026-${String(n).padStart(3, '0')}.md`, text]));
  const dir = folder({ ...many(201, '# Mine'), 'plans/2025-old.md': headed('Old'), 'plans/2027-new.md': headed('New'), 'PLAN.md': headed('Root') });
  const watched = watchedDialect(), reply = await list(dir, createProjectPlans({ dialect: watched }), { elsewhere: true });
  assert.deepEqual([reply.plans.map(plan => plan.title), reply.gaps], [['New'], [{ reason: 'bound-reached', file: 'plans' }, { reason: 'bound-reached', file: null }]], 'the last names first, and the project folder has no name');
  assert.equal(watched.opened.length, 201, '200 beginnings, and the plan');
  // What was found is a plan, so what does not fit in the list is counted.
  const full = await list(folder(many(PROJECT_PLAN_LIMITS.plansPerTool + 2, headed('One'))), plans, { elsewhere: true });
  assert.deepEqual([full.plans.length, full.hidden, full.gaps], [PROJECT_PLAN_LIMITS.plansPerTool, 2, []]);
  const crowded = await list(folder(Object.fromEntries(Array.from({ length: PROJECT_PLAN_LIMITS.folderEntries + 1 }, (_, n) => [`docs/${n}.txt`, '']))), plans, { elsewhere: true });
  assert.deepEqual(crowded, { tools: [], plans: [], hidden: 0, gaps: [{ reason: 'bound-reached', file: 'docs' }] });
});

test('the look into those places ends with the time of the request, so that what was read still goes out', { skip: skipWindows }, async () => {
  const dir = folder({ '.specify/feature.json': '{}', 'specs/001-a/tasks.md': '- [ ] T001 a\n', ...Object.fromEntries(Array.from({ length: 30 }, (_, n) => [`plans/${n}.md`, '# Mine'])) });
  // Spec Kit's file takes the time of the reading; a quarter of the request's time on top of that would be past its end.
  const slow = watchedDialect({ open: async (file, real) => { await new Promise(resolve => setTimeout(resolve, file.endsWith('tasks.md') ? 1_700 : file.includes('/plans/') ? 40 : 0)); return real(); } });
  const reply = await list(dir, createProjectPlans({ dialect: slow, requestDeadlineMs: 2_000 }), { elsewhere: true, tools: ['speckit', 'superpowers'] });
  assert.deepEqual([reply.plans.map(plan => plan.id.path), reply.gaps.some(gap => gap.reason === 'bound-reached' && gap.file === 'plans')], [['specs/001-a'], true]);
});

test('a file there that does not open costs neither the list nor the next one', { skip: skipWindows }, async () => {
  const dir = folder({ '.omo/plans/a.md': '- [ ] a', '.agents/plans/b.md': headed('B'), 'plans/1-later.md': headed('Later'), 'plans/2-stuck.md': headed('Stuck'), 'plans/3-first.md': headed('First') });
  let letGo = () => {};
  const held = new Promise<void>(resolve => { letGo = resolve; }), dialect = watchedDialect({ open: async (file, real) => { if (file.endsWith('stuck.md')) await held; return real(); } });
  const reader = createProjectPlans({ dialect, requestDeadlineMs: 800 }), titles = (reply: Awaited<ReturnType<typeof list>>) => reply.plans.map(plan => plan.title).sort(), stuck = () => dialect.opened.filter(file => file.endsWith('stuck.md')).length;
  const cut = ['plans', '.agents/plans', 'specs/plans', 'docs', null].map(file => ({ reason: 'bound-reached', file }));
  const reply = await list(dir, reader, { elsewhere: true });
  assert.deepEqual([titles(reply), reply.gaps], [['First', 'a'], cut], 'what was found before it still goes out');
  // More than one request may hold: none of them waits for the same file again.
  for (let n = 0; n < 6; n++) assert.deepEqual(titles(await list(dir, reader, { elsewhere: true })), ['a']);
  assert.equal(stuck(), 1);
  assert.deepEqual(titles(await list(folder({ 'plans/c.md': headed('C') }), reader, { elsewhere: true })), ['C'], 'another project is searched all the same');
  letGo();
  await new Promise(resolve => setTimeout(resolve, 50));
  assert.deepEqual([titles(await list(dir, reader, { elsewhere: true })), stuck() > 1], [['B', 'First', 'Later', 'Stuck', 'a'], true], 'once it has opened, all are there');
});

test('no link is followed, and what could not be read is said', { skip: skipWindows }, async () => {
  const outside = folder({ 'secret.md': '# Secret\n- [ ] key', 'plans/secret.md': '# Secret\n- [ ] key', 'phase/01-01-PLAN.md': 'secret' });
  const dir = folder({ '.omo/plans/real.md': '- [ ] a', '.omo/plans/big.md': `- [ ] a${'x'.repeat(PROJECT_PLAN_LIMITS.documentBytes)}`, '.omo/plans/binary.md': 'a\0b', '.planning/phases/01-a/x.md': '' });
  symlinkSync(path.join(outside, 'secret.md'), path.join(dir, '.omo/plans/linked.md'));
  linkSync(path.join(outside, 'secret.md'), path.join(dir, '.omo/plans/hard.md'));
  symlinkSync(path.join(outside, 'phase'), path.join(dir, '.planning/phases/02-b'));
  mkdirSync(path.join(dir, '.slim')); symlinkSync(path.join(outside, 'plans'), path.join(dir, '.slim/plans'));
  writeFileSync(path.join(dir, '.omo/boulder.json'), JSON.stringify({ active_plan: path.join(outside, 'secret.md'), session_ids: [] }));
  const dialect = watchedDialect(), reader = createProjectPlans({ dialect }), reply = await list(dir, reader);
  assert.deepEqual(reply.gaps.map(gap => `${gap.reason} ${gap.file}`).toSorted(), ['file-linked .omo/plans/linked.md', 'file-linked .planning/phases/02-b', 'file-linked .slim/plans', 'file-not-text .omo/plans/binary.md', 'file-oversized .omo/plans/big.md', 'file-unreadable .omo/plans/hard.md']);
  assert.deepEqual(reply.plans.filter(plan => plan.complete).map(plan => plan.id.path).toSorted(), ['.omo/plans/real.md', '.planning/phases/01-a']);
  assert.equal(JSON.stringify(reply).includes('Secret'), false);
  assert.ok(dialect.opened.every(name => name.startsWith(dir) || !name.startsWith(scratch)), 'nothing outside the folder is opened');
  const linked = await read(dir, { tool: 'omo', path: '.omo/plans/linked.md' }, reader);
  assert.deepEqual([linked!.items, linked!.complete, linked!.gaps[0]!.reason], [[], false, 'file-linked']);
});

test('many plans and large plans stay within their limits and say what is missing', { skip: skipWindows }, async () => {
  const text = Array.from({ length: 1000 }, (_, n) => `- [ ] ${n + 1}. ${'字'.repeat(60)}\n  References: ${'字'.repeat(20)}\n  - [ ] step`).join('\n').slice(0, 85_000);
  const dir = folder(Object.fromEntries(Array.from({ length: 45 }, (_, n) => [`.omo/plans/p${n}.md`, n === 44 ? text : '- [x] a'])));
  const reply = await list(dir);
  assert.deepEqual([reply.plans.length, reply.hidden, reply.plans[0]!.id.path], [40, 5, '.omo/plans/p44.md'], 'the ones changed last stay');
  const plan = await read(dir, { tool: 'omo', path: '.omo/plans/p44.md' });
  assert.ok(jsonBytes(plan) <= PROJECT_PLAN_LIMITS.replyBytes);
});

test('a file system that hangs is not waited for, and does not let requests pile up', async () => {
  const real = nodeDialect(); let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  const reader = createProjectPlans({ dialect: { ...real, realpath: async file => { await held; return real.realpath(file); } }, requestDeadlineMs: 40 });
  const answers = await Promise.all(Array.from({ length: 5 }, () => reader.list({ directory: scratch })));
  assert.deepEqual(answers.map(answer => answer.ok ? 'ok' : answer.code), ['unavailable', 'unavailable', 'unavailable', 'unavailable', 'busy']);
  release(); await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal((await reader.list({ directory: scratch })).ok, true);
  assert.deepEqual(await reader.list({ directory: path.join(scratch, 'missing') }), { ok: false, code: 'not-found' });
});

test('Deepwork: the progress file is read as pass, next step and lanes and comes first; every other plan has no pass', { skip: skipWindows }, async () => {
  const at = '.slim/deepwork/albums', dir = folder({ ...EVERYTHING, [`${at}/a-note.md`]: '# Note\n', [`${at}/progress.md`]: 'status: active, pass 2\nPass 2: Structure\nNext step: run the gate\nLanes:\n- [x] Import: done, accepted\n- Export: running\n' });
  const plan = (await read(dir, { tool: 'slim', path: at }))!;
  assert.deepEqual([plan.pass, plan.items.map(item => item.title), plan.counts], [{ name: 'Pass 2: Structure', goal: null, next: 'run the gate' }, ['Import', 'Export'], { total: 2, done: 0, stopped: 0, unknown: 2 }]);
  assert.deepEqual(plan.documents.map(doc => doc.path), [`${at}/progress.md`, `${at}/a-note.md`]);
  assert.deepEqual((await read(dir, { tool: 'slim', path: '.slim/deepwork/tidy' }))!.pass, { name: null, goal: null, next: null }, 'the goal of the whole plan is not that of a pass');
  for (const { id } of (await list(dir)).plans) if (!id.path.startsWith('.slim/deepwork/')) assert.equal((await read(dir, id))!.pass, null, id.path);
  assert.ok((await list(dir)).plans.every(listed => !('pass' in listed)), 'the list has none');
});

test('Deepwork: a finished run is known without its head; with one, the head decides', { skip: skipWindows }, async () => {
  const work = async (progress: string, head?: string) => { const plan = (await read(folder({ '.slim/deepwork/albums/progress.md': progress, ...(head ? { '.slim/deepwork/ses_one.md': `status: ${head}\nslug: albums\n` } : {}) }), { tool: 'slim', path: '.slim/deepwork/albums' }))!; return [plan.work, plan.current]; };
  assert.deepEqual(await work('status: completed\nOutcome: shipped.\n'), ['completed', false]);
  assert.deepEqual(await work('status: active\nNext: more\n'), [null, false], 'an open one may be old');
  assert.deepEqual(await work('status: completed\n', 'active'), ['active', true]);
  assert.deepEqual(await work('status: active\n', 'completed'), ['completed', false]);
  // A head that cannot be read may be the one that says the run goes on.
  const dir = folder({ '.slim/deepwork/albums/progress.md': 'status: completed\n', '.slim/deepwork/notes.md': 'no head\n' }), id: ProjectPlanId = { tool: 'slim', path: '.slim/deepwork/albums' };
  assert.equal((await read(dir, id))!.work, 'completed');
  symlinkSync(path.join(dir, 'elsewhere.md'), path.join(dir, '.slim/deepwork/ses_one.md'));
  const unsure = (await read(dir, id))!;
  assert.deepEqual([unsure.work, unsure.complete, (await list(dir)).plans[0]!.work], [null, false, null]);
});

test('a reply may have no pass, as from an older service; one that has it is checked', { skip: skipWindows }, async () => {
  const id: ProjectPlanId = { tool: 'slim', path: '.slim/deepwork/tidy' }, directory = folder(EVERYTHING), plan = (await read(directory, id))!;
  const parsed = (over: object) => parseProjectPlanReply({ plan: { ...plan, ...over } }, { directory, id });
  const { pass: _pass, ...older } = plan;
  assert.deepEqual(parseProjectPlanReply({ plan: older }, { directory, id })!.plan, { ...plan, pass: null });
  const pass = { name: 'Pass 2', goal: null, next: 'x'.repeat(1024) };
  assert.deepEqual([parsed({ pass })!.plan!.pass, parsed({ pass: null })!.plan!.pass], [pass, null]);
  for (const wrong of [{ ...pass, next: 'x'.repeat(1025) }, { ...pass, name: 2 }, { name: null, goal: null }, 'Pass 2', []]) assert.equal(parsed({ pass: wrong }), null, JSON.stringify(wrong).slice(0, 60));
});

test('requests are strict', () => {
  const id = { tool: 'omo', path: '.omo/plans/a.md' }, directory = '/p';
  assert.deepEqual(parseProjectPlanListRequest({ directory }), { directory });
  assert.deepEqual(parseProjectPlanListRequest({ directory, tools: ['omo', 'gsd'] }), { directory, tools: ['omo', 'gsd'] });
  for (const tools of [[], ['openspec'], ['omo', 'omo'], 'omo', null]) assert.equal(parseProjectPlanListRequest({ directory, tools }), null);
  assert.deepEqual(parseProjectPlanRequest({ directory, id }), { directory, id });
  assert.deepEqual(parseProjectPlanDocumentRequest({ directory, id, document: 'd1' }), { directory, id, document: 'd1', cursor: null });
  for (const body of [null, [], {}, { directory: 'p' }, { directory: '/p', extra: 1 }]) assert.equal(parseProjectPlanListRequest(body), null);
  for (const wrong of [{ tool: 'omo' }, { ...id, more: 1 }, { ...id, path: '../a.md' }]) assert.equal(parseProjectPlanRequest({ directory, id: wrong }), null);
  for (const wrong of [{ document: '../x' }, { document: 'd1', cursor: '5' }, { document: 'd1', cursor: 'p-1' }]) assert.equal(parseProjectPlanDocumentRequest({ directory, id, ...wrong }), null);
});

test('the routes are bounded POSTs with fixed refusals, and Automatic sees each tool by its folder', { skip: skipWindows }, async t => {
  const store = new Store(path.join(scratch, 'store.sqlite'), { create: true });
  const serve = async (...with_: [ReturnType<typeof createProjectPlans>?]) => { const server = createProgressServer(store, 'fixture-only', undefined, undefined, undefined, undefined, undefined, undefined, undefined, createPlanningToolsCheck(), ...with_); server.listen(0, '127.0.0.1'); await once(server, 'listening'); t.after(async () => { server.closeAllConnections(); server.close(); await once(server, 'close'); }); return `http://127.0.0.1:${(server.address() as { port: number }).port}`; };
  t.after(() => store.close());
  const at = await serve(plans), headers = { authorization: 'Bearer fixture-only' }, dir = everything();
  const post = async (base: string, route: string, body: unknown, init: RequestInit = {}) => { const answer = await fetch(`${base}${route}`, { method: 'POST', headers, body: typeof body === 'string' ? body : JSON.stringify(body), ...init }); return [answer.status, await answer.json()] as [number, any]; };
  const health = await (await fetch(`${at}/health`, { headers })).json();
  assert.deepEqual([projectPlansEnabled(health), superpowersElsewhereEnabled(health)], [true, true]);
  const [status, listed] = await post(at, PROJECT_PLAN_ROUTES.list, { directory: dir });
  assert.deepEqual([status, parseProjectPlanListReply(listed)?.plans.length], [200, 10]);
  const id = { tool: 'omo', path: '.omo/plans/billing.md' }, [, one] = await post(at, PROJECT_PLAN_ROUTES.plan, { directory: dir, id });
  assert.equal((await post(at, PROJECT_PLAN_ROUTES.document, { directory: dir, id, document: one.plan.documents[0].id }))[1].page.path, id.path);
  assert.deepEqual(await post(at, PROJECT_PLAN_ROUTES.plan, { directory: dir, id: { tool: 'omo', path: '../a.md' } }), [400, { error: 'invalid' }]);
  writeFileSync(path.join(dir, 'PLAN.md'), headed('Root'));
  assert.deepEqual([(await post(at, PROJECT_PLAN_ROUTES.list, { directory: dir }))[1].plans.length, (await post(at, PROJECT_PLAN_ROUTES.list, { directory: dir, elsewhere: true }))[1].plans.length], [10, 11]);
  assert.deepEqual(await post(at, PROJECT_PLAN_ROUTES.list, { directory: dir, elsewhere: false }), [400, { error: 'invalid' }]);
  assert.deepEqual(await post(at, PROJECT_PLAN_ROUTES.list, '{'), [400, { error: 'invalid' }]);
  assert.deepEqual(await post(at, `${PROJECT_PLAN_ROUTES.list}?directory=x`, { directory: dir }), [400, { error: 'invalid' }]);
  assert.deepEqual(await post(at, PROJECT_PLAN_ROUTES.list, undefined, { method: 'GET', body: undefined }), [405, { error: 'wrong-method' }]);
  assert.deepEqual(await post(at, PROJECT_PLAN_ROUTES.list, { directory: path.join(scratch, 'missing') }), [404, { error: 'not-found' }]);
  assert.deepEqual(await post(at, '/v1/planning-tools', { directories: [dir, scratch], tools: FILE_PLAN_TOOLS }), [200, { used: Object.fromEntries(FILE_PLAN_TOOLS.map(tool => [tool, [0]])) }]);
  // Without the reading there is no route and no flag.
  const without = await serve();
  const less = await (await fetch(`${without}/health`, { headers })).json();
  assert.deepEqual([projectPlansEnabled(less), superpowersElsewhereEnabled(less)], [false, false]);
  assert.notEqual((await post(without, PROJECT_PLAN_ROUTES.list, { directory: dir }))[0], 200);
});

test('the plans that are listed first are those whose files changed last, not whose folder did', async () => {
  const many = PROJECT_PLAN_LIMITS.plansPerTool + 1, number = (n: number) => String(n + 1).padStart(3, '0');
  for (const [tool, plan, extra] of [
    ['speckit', (n: number) => [`specs/${number(n)}-a`, 'tasks.md'], { '.specify/feature.json': '{}' }],
    ['gsd', (n: number) => [`.planning/phases/${number(n)}-a`, `${number(n)}-01-PLAN.md`], {}],
  ] as const) {
    const all = Array.from({ length: many }, (_, n) => plan(n)), dir = folder({ ...extra, ...Object.fromEntries(all.map(at => [at.join('/'), '- [ ] T001 a\n'])) });
    // The folder made first is the oldest one; then only its file is edited.
    all.forEach(([name], n) => utimesSync(path.join(dir, name!), 1_700_000_000 + n, 1_700_000_000 + n));
    utimesSync(path.join(dir, ...all[0]!), 1_700_009_999, 1_700_009_999);
    const reply = await list(dir);
    assert.deepEqual([reply.plans.length, reply.hidden, reply.plans[0]!.id], [many - 1, 1, { tool, path: all[0]![0] }]);
    assert.ok(!reply.plans.some(at => at.id.path === all[1]![0]), 'the oldest of the others is left out');
  }
});

test('a GSD phase with more plans than are read still counts all of them, so it is not taken for done', async () => {
  const most = PROJECT_PLAN_LIMITS.filesPerPlan / 2, id = (n: number) => `01-${String(n + 1).padStart(3, '0')}`, files: Record<string, string> = {};
  // The two past the limit: one was not carried out, one has a summary that is not read.
  for (let n = 0; n < most + 2; n++) { files[`.planning/phases/01-a/${id(n)}-PLAN.md`] = `# Plan ${n + 1}`; if (n !== most) files[`.planning/phases/01-a/${id(n)}-SUMMARY.md`] = 'done'; }
  const dir = folder(files), listed = (await list(dir)).plans[0]!, phase = (await read(dir, listed.id))!;
  for (const plan of [listed, phase]) assert.deepEqual([plan.counts, plan.complete], [{ total: most + 2, done: most, stopped: 0, unknown: 1 }, false]);
  assert.equal(phase.items.length, most);
});

test('GSD: a summary that may belong to a plan past the limit finishes none', async () => {
  const most = PROJECT_PLAN_LIMITS.filesPerPlan / 2, files: Record<string, string> = { '.planning/phases/01-a/01-900-SUMMARY.md': 'done', '.planning/phases/01-a/01-900-a-PLAN.md': '# Read', '.planning/phases/01-a/01-900-b-PLAN.md': '# Not read' };
  for (let n = 1; n < most; n++) files[`.planning/phases/01-a/01-${String(n).padStart(3, '0')}-PLAN.md`] = `# Plan ${n}`;
  const phase = (await read(folder(files), { tool: 'gsd', path: '.planning/phases/01-a' }))!;
  assert.deepEqual([phase.items.length, phase.items.at(-1)!.title, phase.items.at(-1)!.state], [most, 'Read', 'unknown']);
  assert.deepEqual(phase.counts, { total: most + 1, done: 0, stopped: 0, unknown: 2 });
});

test('GSD: a phase is found by its number whatever stands around it, and its files with it', async () => {
  const done = '---\nstatus: complete\n---\n', dir = folder({
    '.planning/ROADMAP.md': '### Phase 1: Clock\n### Phase 3: Post feed\n### Phase 12: Later\n### Phase 12A: Hotfix\n', '.planning/STATE.md': '---\ncurrent_phase: 12A\n---\n',
    '.planning/phases/CK-03-post-feed/03-01-PLAN.md': '# Feed', '.planning/phases/CK-03-post-feed/CK-03-02-paging-PLAN.md': '---\ndepends_on: [03-01-feed]\n---\n# Paging', '.planning/phases/CK-03-post-feed/CK-03-02-SUMMARY.md': done, '.planning/phases/CK-03-post-feed/CK-03-VERIFICATION.md': '---\nstatus: passed\n---\n',
    '.planning/phases/12A-hotfix/12A-01-PLAN.md': '# Patch', '.planning/phases/12A-hotfix/12A-01-SUMMARY.md': done, '.planning/phases/12A-hotfix/12a-VERIFICATION.md': '---\nstatus: gaps_found\n---\n',
    '.planning/phases/01-24-hour-clock/01-01-plan.md': '# Hands', '.planning/phases/notes-2-x/02-CONTEXT.md': '# Not a phase',
    // Its two plans have an id each, so the summary of one does not finish the other.
    '.planning/phases/GSD-03-04-zeta/03-04-01-PLAN.md': '# One', '.planning/phases/GSD-03-04-zeta/03-04-01-SUMMARY.md': done, '.planning/phases/GSD-03-04-zeta/03-04-02-two-PLAN.md': '---\ndepends_on: ["01"]\n---\n# Two',
    '.planning/phases/GSD-03-04-zeta/03-04-01-VERIFICATION.md': done, '.planning/phases/GSD-03-04-zeta/03-04-VERIFICATION.md': '---\nstatus: human_needed\n---\n',
  }), reply = await list(dir);
  assert.deepEqual(reply.plans.map(plan => [plan.id.path.slice('.planning/phases/'.length), plan.title, `${plan.counts.done}/${plan.counts.total}`, plan.current, plan.verification]).toSorted(), [
    ['01-24-hour-clock', 'Phase 1: Clock', '0/1', false, 'none'],
    ['12A-hotfix', 'Phase 12A: Hotfix', '1/1', true, 'gaps'],
    ['CK-03-post-feed', 'Phase 3: Post feed', '1/2', false, 'passed'],
    ['GSD-03-04-zeta', 'GSD-03-04-zeta', '1/2', false, 'person'],
  ]);
  assert.deepEqual([reply.hidden, reply.gaps], [0, []]);
  const shape = (plan: ProjectPlanReading | null) => plan!.items.map(item => [item.label, item.title, item.state, item.waits.map(key => plan!.items.find(at => at.key === key)!.label).join()]);
  assert.deepEqual(shape(await read(dir, { tool: 'gsd', path: '.planning/phases/CK-03-post-feed' })), [['03-01', 'Feed', 'open', ''], ['03-02', 'Paging', 'done', '03-01']]);
  assert.deepEqual(shape(await read(dir, { tool: 'gsd', path: '.planning/phases/GSD-03-04-zeta' })), [['03-04-01', 'One', 'done', ''], ['03-04-02', 'Two', 'open', '03-04-01']]);
});

/** The phases of a folder by name: what is done, the title and the report of each. */
async function phases(files: Record<string, string>): Promise<Record<string, string>> {
  const reply = await list(folder(Object.fromEntries(Object.entries(files).map(([name, text]) => [`.planning/${name}`, text]))));
  assert.deepEqual([reply.hidden, reply.gaps], [0, []]);
  return Object.fromEntries(reply.plans.map(plan => [plan.id.path.slice('.planning/phases/'.length), `${plan.counts.done}/${plan.counts.total}${plan.counts.unknown ? ` ?${plan.counts.unknown}` : ''} ${plan.verification} ${plan.title}`]));
}
const report = (status: string) => `---\nstatus: ${status}\n---\n`;

test('GSD: only the report of the phase itself says whether its result holds', async () => {
  const passed = report('passed'), person = report('human_needed'), plan = '# Plan';
  assert.deepEqual(await phases({
    // With the project's code, the name of the phase's own report is longer than that of one plan.
    'phases/GSD-03-04-both/03-04-01-PLAN.md': plan, 'phases/GSD-03-04-both/03-04-01-VERIFICATION.md': passed, 'phases/GSD-03-04-both/GSD-03-04-VERIFICATION.md': person,
    'phases/GSD-03-05-plan/03-05-01-PLAN.md': plan, 'phases/GSD-03-05-plan/03-05-01-VERIFICATION.md': passed,
    'phases/GSD-03-06-other/03-06-01-PLAN.md': plan, 'phases/GSD-03-06-other/03-VERIFICATION.md': passed, 'phases/GSD-03-06-other/03-05-VERIFICATION.md': passed,
    'phases/GSD-3-07A-zeros/03-07a-01-PLAN.md': plan, 'phases/GSD-3-07A-zeros/03-07a-VERIFICATION.md': person,
    // The 24 is in the name of phase 3 here, which only the numbers of its plans tell.
    'phases/CK-03-24-hour-clock/03-01-PLAN.md': plan, 'phases/CK-03-24-hour-clock/03-24-PLAN.md': plan, 'phases/CK-03-24-hour-clock/03-24-VERIFICATION.md': passed,
    'phases/CK-04-24-hour-clock/04-01-PLAN.md': plan, 'phases/CK-04-24-hour-clock/04-24-VERIFICATION.md': passed, 'phases/CK-04-24-hour-clock/CK-04-VERIFICATION.md': person,
    'phases/01-plan/01-02-PLAN.md': plan, 'phases/01-plan/01-02-VERIFICATION.md': passed,
    'phases/02-other/02-01-PLAN.md': plan, 'phases/02-other/01-VERIFICATION.md': passed, 'phases/02-other/02.1-VERIFICATION.md': passed,
    'phases/02.1-inserted/02.1-01-PLAN.md': plan, 'phases/02.1-inserted/02-VERIFICATION.md': passed, 'phases/02.1-inserted/02.1-VERIFICATION.md': person,
    'phases/5-short/05-01-PLAN.md': plan, 'phases/5-short/05-VERIFICATION.md': passed,
  }), {
    'GSD-03-04-both': '0/1 person GSD-03-04-both', 'GSD-03-05-plan': '0/1 none GSD-03-05-plan', 'GSD-03-06-other': '0/1 none GSD-03-06-other', 'GSD-3-07A-zeros': '0/1 person GSD-3-07A-zeros',
    'CK-03-24-hour-clock': '0/2 none CK-03-24-hour-clock', 'CK-04-24-hour-clock': '0/1 person CK-04-24-hour-clock',
    '01-plan': '0/1 none 01-plan', '02-other': '0/1 none 02-other', '02.1-inserted': '0/1 person 02.1-inserted', '5-short': '0/1 passed 5-short',
  });
});

test('GSD: a phase with a milestone may have its letter in either case, and each of its plans an id of its own', async () => {
  const files = (letter: string) => ({
    'ROADMAP.md': '### Phase 3: Not this one\n', 'STATE.md': 'Phase: 3 of 4\n', [`phases/GSD-03-04${letter}-zeta/03-04${letter}-01-PLAN.md`]: '# One', [`phases/GSD-03-04${letter}-zeta/03-04${letter}-01-SUMMARY.md`]: report('complete'), [`phases/GSD-03-04${letter}-zeta/03-04${letter}-02-PLAN.md`]: '# Two',
  });
  for (const letter of ['a', 'A']) assert.deepEqual(await phases(files(letter)), { [`GSD-03-04${letter}-zeta`]: `1/2 none GSD-03-04${letter}-zeta` });
  // The code of the project stays in capitals.
  assert.deepEqual(await phases({ 'phases/01-a/01-01-PLAN.md': '# One', 'phases/gsd-03-04a-zeta/notes.md': '# Notes' }), { '01-a': '0/1 none 01-a' });
});

test('GSD: one summary never finishes two plans, whatever their files are called', async () => {
  const done = report('complete'), plan = '# Plan';
  assert.deepEqual(await phases({
    // Without the project's code a milestone cannot be told from phase 2, and every plan has the id 02-05.
    'phases/02-05-name/02-05-01-PLAN.md': plan, 'phases/02-05-name/02-05-01-SUMMARY.md': done, 'phases/02-05-name/02-05-02-PLAN.md': plan,
    'phases/02-06-named/02-06-01-setup-PLAN.md': plan, 'phases/02-06-named/02-06-01-SUMMARY.md': done, 'phases/02-06-named/02-06-02-mail-PLAN.md': plan,
    // This summary may be about either of the two.
    'phases/CK-03-feed/03-01-a-PLAN.md': plan, 'phases/CK-03-feed/03-01-b-PLAN.md': plan, 'phases/CK-03-feed/03-01-SUMMARY.md': done,
    'phases/CK-04-code/CK-04-01-PLAN.md': plan, 'phases/CK-04-code/04-01-setup-SUMMARY.md': done, 'phases/CK-04-code/04-02-mail-PLAN.md': plan, 'phases/CK-04-code/CK-04-02-SUMMARY.md': done,
    // A summary of the whole phase is none of its only plan.
    'phases/GSD-03-04-zeta/03-04-01-PLAN.md': plan, 'phases/GSD-03-04-zeta/03-04-SUMMARY.md': done,
  }), {
    '02-05-name': '1/2 none 02-05-name', '02-06-named': '1/2 none 02-06-named', 'CK-03-feed': '0/2 ?2 none CK-03-feed', 'CK-04-code': '2/2 none CK-04-code', 'GSD-03-04-zeta': '0/1 none GSD-03-04-zeta',
  });
});

test('GSD: a superseded plan is left out of the count of its phase and stays one of its documents', async () => {
  const at = '.planning/phases/01-a', dir = folder({ [`${at}/01-01-PLAN.md`]: '# One', [`${at}/01-01-SUMMARY.md`]: 'done', [`${at}/01-02-PLAN.md`]: '---\nstatus: superseded\n---\n# Two', [`${at}/01-03-PLAN.md`]: '---\ndepends_on: [01-02]\n---\n# Three', [`${at}/01-03-SUMMARY.md`]: '---\nstatus: blocked\n---\n' });
  const listed = (await list(dir)).plans[0]!, phase = (await read(dir, listed.id))!;
  for (const plan of [listed, phase]) assert.deepEqual([plan.counts, plan.complete], [{ total: 2, done: 1, stopped: 1, unknown: 0 }, true]);
  assert.deepEqual(phase.items.map(item => [item.label, item.state, item.unresolved]), [['01-01', 'done', []], ['01-03', 'stopped', ['01-02']]]);
  assert.ok(phase.documents.some(doc => doc.path === `${at}/01-02-PLAN.md`));
});

test('GSD: a folder of phases that is not recognised is said only when it has a plan', { skip: skipWindows }, async () => {
  const dir = folder({
    '.planning/phases/01-a/01-01-PLAN.md': '# One', '.planning/phases/GSD.01-03-b/03-01-PLAN.md': '# Two', '.planning/phases/billing/PLAN.md': '# Three',
    '.planning/phases/notes-2-x/notes.md': '# Notes', '.planning/phases/archive/01-old/01-01-PLAN.md': '# Old', '.planning/phases/.cache/PLAN.md': '# Hidden', '.planning/phases/odd.PLAN.md': '# A file',
  }), reply = await list(dir);
  assert.deepEqual([reply.plans.map(plan => plan.id.path), reply.hidden], [['.planning/phases/01-a'], 0]);
  assert.deepEqual(reply.gaps, [{ reason: 'file-unreadable', file: '.planning/phases/GSD.01-03-b' }, { reason: 'file-unreadable', file: '.planning/phases/billing' }]);
});

test('GSD: a folder of phases that is not recognised and cannot be looked at to its end is said', { skip: skipWindows }, async () => {
  const many = Object.fromEntries(Array.from({ length: PROJECT_PLAN_LIMITS.folderEntries }, (_, n) => [`.planning/phases/billing/${n}.txt`, '']));
  const dir = folder({ '.planning/phases/01-a/01-01-PLAN.md': '# One', '.planning/phases/billing/PLAN.md': '# Two', ...many, '.planning/phases/locked/PLAN.md': '# Three', '.planning/phases/notes/notes.md': '# Notes' });
  const dialect = watchedDialect({
    entries: (directory, real) => {
      if (path.basename(directory) === 'locked') throw Object.assign(new Error('refused'), { code: 'EACCES' });
      // Folders have no order of their own: here the plan comes after all that is looked at.
      return path.basename(directory) !== 'billing' ? real() : (async function* () { const last = []; for await (const entry of real()) if (entry.name === 'PLAN.md') last.push(entry); else yield entry; yield* last; })();
    },
  });
  const reply = await list(dir, createProjectPlans({ dialect }));
  assert.deepEqual(reply.plans.map(plan => plan.id.path), ['.planning/phases/01-a']);
  assert.deepEqual(reply.gaps, [{ reason: 'bound-reached', file: '.planning/phases/billing' }, { reason: 'file-unreadable', file: '.planning/phases/locked' }]);
});

test('a linked file inside a plan is not followed and not taken for a missing one', { skip: skipWindows }, async () => {
  const outside = folder({ 'tasks.md': '- [x] T001 secret\n', 'done.md': '---\nstatus: complete\n---\n', 'progress.md': '# secret\n' });
  const dir = folder({ '.specify/feature.json': '{}', 'specs/001-a/spec.md': '# Spec', '.planning/phases/01-a/01-01-PLAN.md': '<objective>\nBuild\n</objective>', '.slim/deepwork/tidy/notes.md': '# Notes' });
  symlinkSync(path.join(outside, 'tasks.md'), path.join(dir, 'specs/001-a/tasks.md'));
  symlinkSync(outside, path.join(dir, 'specs/001-a/checklists'));
  symlinkSync(path.join(outside, 'done.md'), path.join(dir, '.planning/phases/01-a/01-01-SUMMARY.md'));
  symlinkSync(path.join(outside, 'progress.md'), path.join(dir, '.slim/deepwork/tidy/progress.md'));
  const reply = await list(dir);
  assert.deepEqual(reply.plans.map(plan => [plan.id.tool, plan.complete, plan.counts.done]), [['speckit', false, 0], ['slim', false, 0], ['gsd', false, 0]]);
  assert.ok(!JSON.stringify(reply).includes('secret'));
  const feature = await read(dir, { tool: 'speckit', path: 'specs/001-a' }), phase = await read(dir, { tool: 'gsd', path: '.planning/phases/01-a' });
  assert.deepEqual([feature!.items, feature!.complete, feature!.gaps.map(gap => `${gap.reason} ${gap.file}`).toSorted()], [[], false, ['file-linked specs/001-a/checklists', 'file-linked specs/001-a/tasks.md']]);
  assert.deepEqual([phase!.items[0]!.state, phase!.complete, phase!.gaps[0]], ['unknown', false, { reason: 'file-linked', file: '.planning/phases/01-a/01-01-SUMMARY.md' }]);
  const tasks = feature!.documents.find(at => at.path === 'specs/001-a/tasks.md')!;
  assert.deepEqual(await document(dir, { tool: 'speckit', path: 'specs/001-a' }, tasks.id), { page: null, reason: 'file-linked' });
});

test('a plan is as new as its newest file, whichever that is, in the list and when it is opened', async () => {
  const dir = folder({ '.specify/feature.json': '{}', 'specs/001-a/tasks.md': '- [ ] T001 a\n', 'specs/002-b/tasks.md': '- [ ] T001 b\n', 'specs/003-c/plan.md': '# Plan', 'specs/001-a/spec.md': '# Spec' });
  const reply = await list(dir);
  assert.deepEqual(reply.plans.map(plan => [plan.id.path, plan.changedAt]), [['specs/001-a', 1_700_000_004_000], ['specs/003-c', 1_700_000_003_000], ['specs/002-b', 1_700_000_002_000]]);
  assert.equal((await read(dir, { tool: 'speckit', path: 'specs/001-a' }))!.changedAt, 1_700_000_004_000);
});

test('only what is known to be a plan is counted as hidden', async () => {
  const many = PROJECT_PLAN_LIMITS.plansPerTool, plan = '> Use superpowers:executing-plans\n### Task 1: a\n- [ ] a\n';
  const of = (place: string, count: number) => Object.fromEntries(Array.from({ length: count }, (_, n) => [`${place}/${n}.md`, plan]));
  const shared = await list(folder({ 'docs/plans/mine.md': '# Mine\n', ...of('docs/plans', many) }));
  assert.deepEqual([shared.plans.length, shared.hidden, shared.gaps], [many, 0, [{ reason: 'bound-reached', file: 'docs/plans' }]]);
  const own = await list(folder(of('docs/superpowers/plans', many + 2)));
  assert.deepEqual([own.plans.length, own.hidden, own.gaps], [many, 2, []]);
});
