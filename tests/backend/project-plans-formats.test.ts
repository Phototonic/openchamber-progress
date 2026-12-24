import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  frontmatter, gsdRoadmapPhase, isGsdCurrent, namesSuperpowers, readGsdCurrent, readGsdPhase, readGsdRoadmap, readGsdVerification,
  readOmoPlan, readOmoWorks, readSlimPlan, readSlimProgress, readSlimRouter, readSpecKitCurrent, readSpecKitTasks, readSuperpowersPlan, type PlanContent,
} from '../../service/project-plans-formats.ts';
import { PROJECT_PLAN_LIMITS } from '../../shared/project-plans.ts';

// What each tool's plan text is read as. Every plan is synthetic and written in the tool's documented form.

/** Prerequisites by label, as a reader would see them. */
const waits = (plan: PlanContent) => Object.fromEntries(plan.items.filter(item => item.waits.length || item.unresolved.length || item.waitText !== null).map(item => [item.label, [...item.waits.map(key => plan.items.find(at => at.key === key)!.label), ...item.unresolved.map(id => `?${id}`), ...(item.waitText === null ? [] : [`"${item.waitText}"`])]]));
const brief = (plan: PlanContent) => plan.items.map(item => `${item.label ?? '-'} ${item.state} ${item.title}`);

test('Spec Kit: phases, stories and marks are facts beside a task, and only "depends on" makes a prerequisite', () => {
  const plan = readSpecKitTasks(`---
description: "Task list"
---
# Tasks: Photo albums

<!--
- [ ] T900 A sample inside a comment
-->
## Phase 1: Setup

- [x] T001 Create the project structure
- [X] T002 [P] Configure linting

## Phase 3: User Story 1 - Albums (Priority: P1)
### Tests for User Story 1
- [ ] T010 [P] [US1] Contract test in tests/album.test.ts
- [ ] T011 [US1] Album model in src/album.ts (depends on T001, T010)
  - [x] Fields
  - [ ] Relations
- [ ] T012 [US1] Album service, depends on T010-T011. Keep it small
- [ ] T013 [US1] Endpoint
  (depends on T012 being reviewed)
  - a note, not part of it
- [ ] T014 Release (depends on T099)

\`\`\`
- [ ] T500 an example in code
\`\`\`
`);
  assert.equal(plan.title, 'Photo albums');
  assert.deepEqual(brief(plan), ['T001 done Create the project structure', 'T002 done Configure linting', 'T010 open Contract test in tests/album.test.ts', 'T011 open Album model in src/album.ts',
    'T012 open Album service. Keep it small', 'T013 open Endpoint (depends on T012 being reviewed)', 'T014 open Release']);
  assert.deepEqual(plan.groups, ['Phase 1: Setup', 'Phase 3: User Story 1 - Albums (Priority: P1)']);
  assert.deepEqual(waits(plan), { T011: ['T001', 'T010'], T012: ['T010', 'T011'], T013: ['T012', '"T012 being reviewed"'], T014: ['?T099'] });
  const model = plan.items[3]!;
  assert.deepEqual([model.story, model.parallel, model.stepsDone, model.stepsTotal, plan.items[1]!.parallel], ['US1', false, 1, 2, true]);
  assert.deepEqual(plan.counts, { total: 7, done: 2, stopped: 0, unknown: 0 });
  assert.equal(readSpecKitCurrent('{"feature_directory":"specs/001-albums"}'), 'specs/001-albums');
  assert.equal(readSpecKitCurrent('not json'), null);
});

test('Spec Kit: a longer id is not taken for the task whose id it starts with', () => {
  assert.deepEqual(waits(readSpecKitTasks('- [ ] T001 a\n- [ ] T002 b (depends on T001.2)\n')), { T002: ['"T001.2"'] });
});

test('Superpowers: a task is as far as its steps, and one without steps is not known', () => {
  const text = `# Search Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan.

**Goal:** Find notes by their words.

## Chunk 1: Index

### Task 1: Build the index
**Files:**
- Create: \`src/index.ts\`
- Test: \`tests/index.test.ts\`

- [x] **Step 1: Write the failing test**
\`\`\`ts
// - [ ] not a step
### Task 9: not a task
\`\`\`
- [x] **Step 2: Make it pass**

### Task 2: Query it
- [x] **Step 1: Test**
- [ ] **Step 2: Code**

### Task F3: Tidy up
Just prose.
`;
  const plan = readSuperpowersPlan(text);
  assert.deepEqual([plan.title, plan.goal, plan.groups], ['Search', 'Find notes by their words.', ['Chunk 1: Index']]);
  assert.deepEqual(brief(plan), ['1 done Build the index', '2 open Query it', 'F3 unknown Tidy up']);
  assert.deepEqual(plan.items[0]!.details, [{ name: 'Files', text: 'Create: `src/index.ts`; Test: `tests/index.test.ts`' }]);
  assert.deepEqual(plan.items[1]!.steps, [{ text: 'Step 1: Test', done: true, person: false }, { text: 'Step 2: Code', done: false, person: false }]);
  assert.deepEqual(waits(plan), {});
  assert.equal(namesSuperpowers(text), true);
  assert.equal(namesSuperpowers('# A plan of my own\n- [ ] one'), false);
});

const OMO = `# billing - Work Plan
## TL;DR (For humans)
**What you'll get:** Invoices by email.

## Execution strategy
### Dependency matrix
| Todo | Writes (files) | Depends on (reason) | Blocks |
| --- | --- | --- | --- |
| 1 | a.ts | - | 2, 3 |
| 3 | c.ts | 1 (reads its 2 types) | F1 |

## Todos
- [x] 1. Invoice model
  What to do / Must NOT do: Add the model
  and its migration.
  Parallelization: Wave 1 | Blocked by: none | Blocks: 2
  Acceptance criteria (agent-executable): npm test
- [ ] 2. Mail it
  Parallelization: Wave 2 | Blocked by: 1 | Blocks: F1
  - [x] template
- [~] 3. Export
- [ ] Notes without a number

## Final verification wave
- [ ] F1. Plan compliance audit

## Success criteria
- [ ] Not a task
`;
test('a box marked [~] is stopped, not open, for a task that is only a box', () => {
  for (const plan of [readSpecKitTasks('- [~] T001 Blocked\n- [ ] T002 b\n'), readSuperpowersPlan('- [~] Blocked\n- [ ] b\n')]) {
    assert.deepEqual([plan.items.map(item => item.state), plan.counts], [['stopped', 'open'], { total: 2, done: 0, stopped: 1, unknown: 0 }]);
  }
});

test('Oh My OpenAgent: its own rules say which boxes count, and a named blocker comes from the task or the table', () => {
  const plan = readOmoPlan(OMO);
  assert.deepEqual([plan.title, plan.goal], ['billing', 'Invoices by email.']);
  assert.deepEqual(brief(plan), ['1 done Invoice model', '2 open Mail it', '3 stopped Export', 'F1 open Plan compliance audit']);
  assert.deepEqual(plan.items.map(item => [item.kind, item.wave]), [['task', 1], ['task', 2], ['task', null], ['verification', null]]);
  assert.deepEqual(waits(plan), { 2: ['1'], 3: ['1'] });
  assert.deepEqual(plan.items[0]!.details, [{ name: 'What to do / Must NOT do', text: 'Add the model and its migration.' }, { name: 'Acceptance criteria', text: 'npm test' }]);
  assert.deepEqual(plan.items[1]!.steps.map(step => step.done), [true]);
  assert.deepEqual(plan.counts, { total: 4, done: 1, stopped: 1, unknown: 0 });
  // Published plans also write it as nested lists, and T1 for task 1.
  const nested = readOmoPlan('## TODOs\n- [ ] 1. a\n  **What to do**:\n  - Add: x\n  **Parallelization**:\n  - **Can Run In Parallel**: YES\n  - **Parallel Group**: Wave 3\n  - **Blocks**: 2\n  - **Blocked By**: None (can start immediately)\n- [ ] 2. b\n  - **Blocked By**: Task T1\n');
  assert.deepEqual([waits(nested), nested.items[0]!.parallel, nested.items[0]!.wave, nested.items[0]!.details], [{ 2: ['1'] }, true, 3, [{ name: 'What to do', text: '- Add: x' }]]);
  // The table fills in for a task that does not say, never for one that says it waits for nothing.
  assert.deepEqual(waits(readOmoPlan('## TODOs\n- [ ] 1. a\n- [ ] 2. b\n  Blocked By: none\n- [ ] 3. c\n- [ ] 4. d\n  Blocked By: <tasks>\n\n## Order\n| Task | Depends On |\n|--|--|\n| 2 | 1 |\n| 3 | 1 |\n| 4 | 1 |\n')), { 3: ['1'], 4: ['1'] });
  // Words of an instruction are not a field.
  const prose = readOmoPlan('## TODOs\n- [ ] 1. a\n- [ ] 2. b\n  What to do: Show Blocked By: 1 in the example\n- [ ] 3. c\n  **Parallelization**: Can Parallel: YES | Wave 2 | Blocks: none | Blocked By: 1\n');
  assert.deepEqual([waits(prose), prose.items[1]!.details, prose.items[2]!.parallel, prose.items[2]!.wave], [{ 3: ['1'] }, [{ name: 'What to do', text: 'Show Blocked By: 1 in the example' }], true, 2]);
  // Without the sections, or with nothing counted in them, every box at the margin is a task.
  assert.deepEqual(brief(readOmoPlan('# x\n- [ ] one\n  - [ ] inner\n* [x] two\n')), ['- open one', '- done two']);
  assert.deepEqual(brief(readOmoPlan('## TODOs\n- [ ] no number\n')), ['- open no number']);
});

test('Oh My OpenAgent: recorded works, in the newest and the older form', () => {
  const works = readOmoWorks(JSON.stringify({ schema_version: 2, active_work_id: 'b', active_plan: '/p/.omo/plans/b.md', session_ids: [], plan_name: 'b', works: {
    a: { active_plan: '/p/.omo/plans/a.md', status: 'completed', session_ids: ['opencode:ses_abc', 'ses_def', 'codex:1', '../x'], worktree_path: '/other' },
    b: { active_plan: '/p/.omo/plans/b.md', status: 'odd', session_ids: ['ses_abc'] }, c: { plan_name: 'no path' }, d: 7 } }));
  assert.deepEqual(works, [
    { plan: '/p/.omo/plans/a.md', state: 'completed', sessions: ['ses_abc', 'ses_def'], worktree: '/other', current: false },
    { plan: '/p/.omo/plans/b.md', state: 'other', sessions: ['ses_abc'], worktree: null, current: true },
  ]);
  assert.deepEqual(readOmoWorks('{"active_plan":".omo/plans/a.md","session_ids":["ses_a"]}'), [{ plan: '.omo/plans/a.md', state: 'active', sessions: ['ses_a'], worktree: null, current: true }]);
  assert.deepEqual([readOmoWorks('[1]'), readOmoWorks('{'), readOmoWorks('{}')], [[], [], []]);
});

test('OmO-Slim: units come from the table that has prerequisites, by their exact ids', () => {
  const plan = readSlimPlan(`# Sync engine
**Goal:** Offline first. See openspec/changes/offline-sync/proposal.md.

| Risk | Answer |
|---|---|
| a | b |

## Units
| Unit | Outcome | Prerequisites | Write scope | Status |
| --- | --- | --- | --- | --- |
| **U1** | Store | none | \`src/a\\|b.ts\` | done |
| U2 | Queue | U1 | src/q.ts | in progress |
| U10 | Merge | U1, U2; schema frozen | src/m.ts | blocked |
| U11 | Ship | U10 + U99 | | |
`);
  assert.deepEqual([plan.title, plan.goal, plan.openspec], ['Sync engine', 'Offline first. See openspec/changes/offline-sync/proposal.md.', 'offline-sync']);
  assert.deepEqual(brief(plan), ['U1 done Store', 'U2 open Queue', 'U10 stopped Merge', 'U11 unknown Ship']);
  assert.deepEqual(waits(plan), { U2: ['U1'], U10: ['U1', 'U2', '"U1, U2; schema frozen"'], U11: ['U10', '?U99'] });
  assert.deepEqual(plan.items[0]!.details, [{ name: 'Write scope', text: '`src/a|b.ts`' }, { name: 'Status', text: 'done' }]);
  // An id is taken as a whole: U1.3 is not U1.
  const dotted = readSlimPlan('| Unit | Outcome | Prerequisites |\n|--|--|--|\n| U1 | a | none |\n| U2 | b | U1.3 |\n| U3.1 | c | U1. |\n| U4 | d | U3.1, U1 |\n');
  assert.deepEqual(waits(dotted), { U2: ['?U1.3'], 'U3.1': ['U1'], U4: ['U3.1', 'U1'] });
  // An id of the table's form that it does not have is unresolved; a number in a sentence is not an id.
  const slim = (rows: string) => waits(readSlimPlan(`| Unit | Outcome | Prerequisites |\n|--|--|--|\n${rows}`));
  assert.deepEqual(slim('| 1 | a | none |\n| 2 | b | 3 |\n| 4 | c | 1-2 |\n| 5 | d | 1; frozen for 30 days |\n'), { 2: ['?3'], 4: ['1', '2'], 5: ['1', '"1; frozen for 30 days"'] });
  assert.deepEqual(slim('| U1.1 | a | none |\n| U1.2 | b | U1.3 |\n'), { 'U1.2': ['?U1.3'] });
  const hash = readSlimPlan('| # | Outcome | Prerequisites |\n|--|--|--|\n| 1 | Store | none |\n| 2 | Queue | 1 |\n');
  assert.deepEqual([hash.items.map(item => item.title), hash.items[1]!.waits], [['Store', 'Queue'], [hash.items[0]!.key]]);
  assert.deepEqual(readSlimPlan('# Notes\n\nProse only.\n').counts, { total: 0, done: 0, stopped: 0, unknown: 0 });
  assert.deepEqual(readSlimRouter('status: active\nslug: sync-engine\n'), { slug: 'sync-engine', state: 'active' });
  assert.equal(readSlimRouter('status: active\n'), null);
});

test('OmO-Slim: a first cell that is a whole text is not looked for in the other rows', () => {
  const table = (first: string) => `| Unit | Prerequisites |\n|---|---|\n| ${first} | U1 |\n| U1 | none |\n| Write the page | Read the page |\n| Read the page | none |\n`;
  for (const words of [20, 60, 20_000]) {
    const plan = readSlimPlan(table('some words '.repeat(words)));
    assert.equal(plan.items.length, 4, `${words} words`);
    assert.deepEqual([plan.items[0]!.waits, plan.items[2]!.waits], [[plan.items[1]!.key], [plan.items[3]!.key]], 'the ids are found as before');
  }
});

test('GSD: a plan is done once its summary is there, and its result is a separate matter', () => {
  const roadmap = readGsdRoadmap(`# Roadmap
## Phase Details
### Phase 1: Foundation
**Goal**: A running app
**Depends on**: Nothing (first phase)
- [x] 01-01: Scaffold the app
### Phase 2.1: Hotfix (INSERTED)
**Goal**: [What this phase delivers]
**Depends on**: Phase 1
- [ ] 02.1-01: Patch
`);
  const plan = (extra: string) => `---\nphase: 01-foundation\nplan: 02\nwave: 2   # computed\n${extra}files_modified:\n  - src/a.ts\n  - "src/b.ts"\nmust_haves:\n  truths: []\n---\n<objective>\nAdd accounts.\n\nPurpose: x\n</objective>\n<tasks><task type="auto">\n<name>Task 1: Table</name></task>\n<task type="checkpoint:human-verify" gate="blocking"><what-built>Sign-in</what-built></task></tasks>`;
  const phase = readGsdPhase([
    { id: '01-01', text: plan(''), summary: { text: '---\nstatus: complete\n---\n' } }, { id: '01-02', text: plan('depends_on: ["01-01"]\n'), summary: { text: '---\nstatus: halted\n---' } },
    { id: '01-03', text: plan('depends_on:\n  - 01-02-PLAN.md\n  - 00-01\n'), summary: null }, { id: '01-04', text: null, summary: { text: null } },
  ], gsdRoadmapPhase(roadmap, '01-foundation'));
  assert.deepEqual([phase.title, phase.goal, phase.dependsOn], ['Phase 1: Foundation', 'A running app', null]);
  assert.deepEqual(brief(phase), ['01-01 done Scaffold the app', '01-02 stopped Add accounts.', '01-03 open Add accounts.', '01-04 unknown 01-04']);
  assert.deepEqual(waits(phase), { '01-02': ['01-01'], '01-03': ['01-02', '?00-01'] });
  assert.deepEqual([phase.items[0]!.wave, phase.items[0]!.steps, phase.items[0]!.details], [2, [{ text: 'Table', done: null, person: false }, { text: 'Sign-in', done: null, person: true }], [{ name: 'Files', text: 'src/a.ts; src/b.ts' }]]);
  // A plan may name another of its phase by the number alone, and the options of a decision have names too.
  const local = (needs: string, body = '') => `---\ndepends_on: ${needs}\n---\n<tasks>${body}</tasks>`;
  const choice = '<task type="checkpoint:decision" gate="blocking"><decision>Choose database</decision><options><option id="a"><name>Postgres</name></option><option id="b"><name>SQLite</name></option></options></task>';
  const short = readGsdPhase([{ id: '03-01', text: local('[]', choice), summary: null }, { id: '03-02', text: local('["01"]'), summary: null }, { id: '03-03', text: local('["2", "03-01", "09"]'), summary: null }], null);
  assert.deepEqual(waits(short), { '03-02': ['03-01'], '03-03': ['03-02', '03-01', '?03-09'] });
  assert.deepEqual(short.items[0]!.steps, [{ text: 'Choose database', done: null, person: true }]);
  const inserted = gsdRoadmapPhase(roadmap, '02.1-hotfix')!;
  assert.deepEqual([inserted.goal, inserted.dependsOn], [null, 'Phase 1']);
  assert.deepEqual(['passed', 'gaps_found', 'human_needed', 'odd'].map(status => readGsdVerification(`---\nstatus: ${status}\n---\n`)), ['passed', 'gaps', 'person', 'other']);
  assert.equal(isGsdCurrent(readGsdCurrent('# State\n\nPhase: 2.1 of 4 (Hotfix)\n'), '02.1-hotfix'), true);
  assert.equal(isGsdCurrent(readGsdCurrent('---\ncurrent_phase: 01\n---\n'), '01-foundation'), true);
  assert.equal(frontmatter('---\nstatus: passed\nno end').size, 0);
});

test('an id given twice is no prerequisite, a task never waits for itself, and every item has a key of its own', () => {
  const plan = readSpecKitTasks('- [ ] T001 a\n- [ ] T001 a\n- [ ] T002 b (depends on T001, T002)\n- [x] T003 c (depends on none)\n');
  assert.deepEqual(waits(plan), { T002: ['?T001', '?T002'] });
  assert.equal(new Set(plan.items.map(item => item.key)).size, 4);
  // The same id with other work is another item, and ticking a box does not make one.
  const key = (text: string) => readSpecKitTasks(text).items[0]!.key;
  assert.equal(key('- [ ] T001 a'), key('- [x] T001 a'));
  assert.notEqual(key('- [ ] T001 a'), key('- [ ] T001 b'));
});

test('long and hostile text stays bounded and quick', () => {
  const many = readSpecKitTasks(Array.from({ length: 1200 }, (_, n) => `- [x] T${n + 1} x`).join('\n'));
  assert.deepEqual([many.items.length, many.counts.total, many.counts.done, many.complete], [1000, 1200, 1200, false]);
  assert.equal(readSpecKitTasks('- [ ] T001 a\u202e\u0007 **b**\u2028c').items[0]!.title, 'a b c');
  const started = performance.now();
  for (const text of ['- [ ] T1 ' + 'depends on '.repeat(20_000), '<!--'.repeat(60_000), '| '.repeat(120_000) + '\n' + '|-'.repeat(120_000), '**'.repeat(120_000) + ':', '# ' + '#'.repeat(200_000) + ' x', ' '.repeat(250_000) + 'x',
    '- [ ] 1. a\n  ' + 'A '.repeat(100_000), '- [ ] 1. a\n  Blocked by: ' + '1-'.repeat(100_000), '- [ ] T1 a (depends on ' + 'T1 to '.repeat(40_000) + ')', '<task '.repeat(40_000), '[P] '.repeat(60_000), '---\n' + 'a: "'.repeat(60_000), '### Phase 1' + ' '.repeat(200_000) + 'x',
    '\n'.repeat(250_000) + 'x', '| ID | Needs |\n|--|--|\n' + Array.from({ length: 4000 }, (_, n) => `| U${n} | U${n + 1} |`).join('\n')]) {
    for (const read of [readSpecKitTasks, readSuperpowersPlan, readOmoPlan, readSlimPlan, readSlimRouter, readGsdRoadmap, readGsdVerification]) read(text);
    readGsdPhase([{ id: '01-01', text, summary: { text } }], null);
  }
  assert.ok(performance.now() - started < 4000, `${Math.round(performance.now() - started)} ms`);
});

test('the work on a hostile text grows with its length alone', () => {
  // The largest file that is read, spent on one trick each. A reader that starts again inside a run needs many seconds for one of them.
  const size = PROJECT_PLAN_LIMITS.documentBytes - 4096, run = (part: string, share = 1) => part.repeat(Math.floor(size * share / part.length)), rows = (count: number, row: (n: number) => string) => Array.from({ length: count }, (_, n) => row(n)).join('\n');
  const hostile: Record<string, string> = {
    'spaces in a value': `---\nphase: a${run(' ')}b\nstatus: a b\n---\n`, 'tabs in a value': `---\nstatus: a${run('\t')}b\n---\n`, 'spaces in a list': `---\ndepends_on: [a${run(' ')}b]\n---\n`,
    'an entry with a separator': `---\nk:\n-${run(' ')}x\u2028y\n---\n`, 'a key with a separator': `---\nk:${run(' ')}x\u2028y\n---\n`, 'a key with a return': `---\nk:${run(' ')}x\ry\n---\n`,
    'many prerequisites of a phase': `---\ndepends_on: [${run('1,')}]\n---\n`, 'dashes after a change name': `openspec/changes/a${run('-')}_`, 'dots after a change name': `openspec/changes/a${run('.-')}_`,
    'comments in comments': run('<!', 0.3) + run('---->', 0.6), 'spaces after depends on': `- [ ] T001 a (depends on${run(' ')}x`, 'lines of blanks after depends on': `- [ ] T001 a (depends on\n${run(' \t')}b`,
    'ranges without end': `- [ ] T001 a (depends on ${rows(18_000, n => `T${100 + n * 51}-T${150 + n * 51},`).replaceAll('\n', '')})`, 'a table beside many tasks': `## TODOs\n${rows(9000, n => `- [ ] ${n + 1} a`)}\n\n|id|blocked by|\n|-|-|\n${rows(14_000, () => '|99999|1|')}`,
    'a wide table': `|id|needs|${'a|'.repeat(40_000)}\n|-|-|${'-|'.repeat(40_000)}\n${rows(11_000, n => `|${n}|`)}`, 'names of several words': `|unit|needs|\n|-|-|\n${rows(13_000, n => `|z ${String(n).padStart(5, '0')}|z z z z|`)}`,
    'numbers in a sentence': `|unit|needs|\n|-|-|\n${rows(9000, n => `|${n}|a|`)}\n|x|see ${rows(25_000, String).replaceAll('\n', ' ')}|`,
  };
  for (const [trick, text] of Object.entries(hostile)) for (const read of [readSpecKitTasks, readSuperpowersPlan, readOmoPlan, readSlimPlan, readSlimProgress, readSlimRouter, readGsdRoadmap, readGsdCurrent, readGsdVerification,
    (at: string) => readGsdPhase([{ id: '01-01', text: at, summary: { text: at } }, ...Array.from({ length: 59 }, (_, n) => ({ id: `01-${n + 2}`, text: '', summary: null }))], null)]) {
    const started = performance.now();
    read(text);
    const took = Math.round(performance.now() - started);
    assert.ok(took < 3000, `${trick}: ${read.name || 'readGsdPhase'} took ${took} ms`);
  }
});

test('comments, name endings, ranges and values are read as before whatever stands around them', () => {
  assert.deepEqual(brief(readSpecKitTasks('- [ ] T1 a <!-- b --> c <!-- d -->e\n<!-- x\n- [ ] T2 y\n--> - [ ] T3 z')), ['T1 open a c e', 'T3 open z']);
  assert.deepEqual(['a-b.', 'a-b--', 'archive/2026-01-02-a-b..'].map(name => readSpecKitTasks(`- [ ] T1 see openspec/changes/${name}`).openspec), ['a-b', 'a-b', 'a-b']);
  assert.deepEqual([...frontmatter('---\na: x  # why\nb: x#y\nc: "x # y"  # z\nd: [1, 2 # no]\ne:\n  - 01-02\t# w\n---\n')], [['a', 'x'], ['b', 'x#y'], ['c', 'x # y'], ['d', ['1', '2']], ['e', ['01-02']]]);
  // A blank clause names nothing, and a range beyond the limit of one text stays as it is written.
  assert.deepEqual(waits(readSpecKitTasks('- [ ] T1 a\n- [ ] T2 b (depends on )')), {});
  const ranges = readSpecKitTasks(`- [ ] T1 a (depends on ${Array.from({ length: 40 }, (_, n) => `T${100 + n * 50}-T${149 + n * 50}`).join(', ')})`);
  assert.deepEqual([ranges.complete, ranges.items[0]!.unresolved.length, ranges.items[0]!.waitText?.startsWith('T100-T149, T150')], [false, PROJECT_PLAN_LIMITS.waitsPerItem, true]);
  // A name past the limit is no pattern of its own, but the rows still count and the plan says that it is not whole.
  const units = readSlimPlan(`|unit|needs|\n|-|-|\n${Array.from({ length: PROJECT_PLAN_LIMITS.itemsPerPlan + 5 }, (_, n) => `|part ${n}|${n ? `part ${n - 1}` : ''}|`).join('\n')}`);
  assert.deepEqual([units.items.length, units.counts.total, units.complete, units.items.at(-1)!.waits], [PROJECT_PLAN_LIMITS.itemsPerPlan, PROJECT_PLAN_LIMITS.itemsPerPlan + 5, false, [units.items.at(-2)!.key]]);
});

test('what the limits leave out is said, and still counts against an id given twice', () => {
  const rows = Array.from({ length: PROJECT_PLAN_LIMITS.itemsPerPlan - 2 }, (_, n) => `- [ ] T${n + 10} x\n`).join('');
  const plan = readSpecKitTasks(`- [ ] T1 a\n- [ ] T2 b (depends on T1)\n${rows}- [ ] T1 again\n`);
  assert.deepEqual([plan.items.length, plan.complete, waits(plan)], [PROJECT_PLAN_LIMITS.itemsPerPlan, false, { T2: ['?T1'] }]);
  const detailed = (count: number) => readOmoPlan(`## TODOs\n- [ ] 1. a\n${Array.from({ length: count }, (_, n) => `  **Part ${String.fromCharCode(65 + n)}**: text\n`).join('')}`);
  const most = PROJECT_PLAN_LIMITS.detailsPerItem;
  assert.deepEqual([detailed(most), detailed(most + 1)].map(at => [at.items[0]!.details.length, at.complete]), [[most, true], [most, false]]);
});
