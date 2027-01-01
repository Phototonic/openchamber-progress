import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  frontmatter, gsdPhase, gsdRoadmapPhase, isGsdCurrent, isPlainText, isSlimFinished, isSuperpowersPlan, namesSuperpowers, readGsdCurrent, readGsdPhase, readGsdRoadmap,
  readGsdVerification, readOmoPlan, readOmoWorks, readSlimPlan, readSlimProgress, readSlimRouter, readSpecKitCurrent, readSpecKitTasks, readSuperpowersLedger,
  readSuperpowersPlan, type PlanContent,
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

test('Superpowers: the header of a plan is known in every wording it has had, and naming another skill is no header', () => {
  for (const header of ['**For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans', '**For agentic workers:** REQUIRED: Use superpowers:subagent-driven-development (if subagents are available)', '**For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended)']) assert.equal(isSuperpowersPlan(`# Search Implementation Plan\n\n> ${header}\n`), true, header);
  for (const text of ['Written with superpowers:writing-plans', 'mysuperpowers:executing-plans', 'superpowers: executing-plans', 'executing-plans', `${'x'.repeat(4096)} superpowers:executing-plans`]) assert.equal(isSuperpowersPlan(text), false, text.slice(-60));
});

/** Tasks 1 to 3 with two steps each; `ticks` has the marks of the six boxes. */
const TASKS = (ticks = '      ') => `# Search Implementation Plan\n\n## Global Constraints\nKeep it small.\n\n${[1, 2, 3].map(n => `### Task ${n}: Part ${n}\n- [${ticks[n * 2 - 2]}] **Step 1**\n- [${ticks[n * 2 - 1]}] **Step 2**\n`).join('\n')}`;
/** State, evidence and the state of each step. */
const progress = (plan: PlanContent) => plan.items.map(item => `${item.label} ${item.state} ${item.evidence} ${item.steps.map(step => step.done === null ? '-' : step.done ? 'x' : 'o').join('')}`.trim());
const ledger = (lines: string, plan = 'docs/superpowers/plans/a.md') => readSuperpowersLedger(`# SDD ledger — plan: ${plan}\n${lines}`)!;

test('Superpowers: empty boxes alone say nothing of the progress, and one ticked step shows that boxes are kept', () => {
  const none = readSuperpowersPlan(TASKS());
  assert.deepEqual([progress(none), none.counts], [['1 unknown none --', '2 unknown none --', '3 unknown none --'], { total: 3, done: 0, stopped: 0, unknown: 3 }]);
  assert.deepEqual([none.items[0]!.stepsTotal, none.items[0]!.stepsDone], [2, 0], 'its steps are still counted');
  assert.deepEqual(progress(readSuperpowersPlan(TASKS('xxx   '))), ['1 done steps xx', '2 open steps xo', '3 open steps oo']);
  // A list that is no task's says nothing of the tasks, and a plan of loose boxes is as far as its boxes.
  assert.deepEqual(progress(readSuperpowersPlan(`${TASKS()}\n## Self-Review\n- [x] Every requirement has a task\n`)), ['1 unknown none --', '2 unknown none --', '3 unknown none --']);
  assert.deepEqual(brief(readSuperpowersPlan('# Notes\n## To do\n- [ ] One\n- [ ] Two\n')), ['- open One', '- open Two']);
});

test('Superpowers: the record of a run names its plan first, and only its lines about complete tasks count', () => {
  const read = readSuperpowersLedger(`# SDD ledger — plan: docs/superpowers/plans/a b.md\r
Preflight: Task 9: complete is no line of its own
Task 1: complete (commits 1a2b3c4..5d6e7f8, review clean)\r
- Task 2: complete (commits 5d6e7f8..9a0b1c2, 2 parked)
* Task F3.1: complete
Task 4: fix round 2 (commits 9a0b1c2..3d4e5f6)
Task 5: completed by hand
Task 6: not complete
task 7: complete
Task 8 : complete
Ruling: Task 3: complete once its test passes
`);
  assert.deepEqual([read?.plan, [...read!.done]], ['docs/superpowers/plans/a b.md', ['1', '2', 'f3.1']]);
  for (const text of ['', '# SDD ledger — plan:', '# SDD ledger — plan:   \nTask 1: complete', '# Progress\nTask 1: complete', '\n# SDD ledger — plan: a.md\nTask 1: complete', 'Task 1: complete\n# SDD ledger — plan: a.md']) assert.equal(readSuperpowersLedger(text), null, JSON.stringify(text));
});

test('Superpowers: with a record of its run a task is done when that or all its boxes say so, and never both done and untouched', () => {
  assert.deepEqual(progress(readSuperpowersPlan(TASKS(), ledger('Task 1: complete (commits a..b, review clean)\nTask 2: complete (commits b..c, 1 parked)\nTask 3: fix round 1'))), ['1 done status --', '2 done status --', '3 open status --']);
  assert.deepEqual(progress(readSuperpowersPlan(TASKS(), ledger(''))), ['1 open status --', '2 open status --', '3 open status --'], 'a run that has completed nothing is still a record');
  assert.deepEqual(progress(readSuperpowersPlan(TASKS('xxx   '), ledger('Task 3: complete'))), ['1 done steps xx', '2 open status xo', '3 done status --']);
  assert.deepEqual(progress(readSuperpowersPlan(TASKS('  x   '), ledger('Task 2: complete'))), ['1 open status oo', '2 done status --', '3 open status oo'], 'one box ticked by hand makes no half of a complete task');
  assert.deepEqual(progress(readSuperpowersPlan('### Task F1: No steps\n### Task 2: None either\n', ledger('Task f1: complete'))), ['F1 done status', '2 open status']);
  // A line cannot say which of two tasks with one id it means: their own boxes can.
  const twice = (ticks: string) => progress(readSuperpowersPlan(`### Task 1: a\n- [${ticks[0]}] s\n### Task 1: b\n- [${ticks[1]}] s\n- [${ticks[2]}] s\n### Task 2: c\n- [ ] s\n`, ledger('Task 1: complete')));
  assert.deepEqual(twice('   '), ['1 unknown none -', '1 unknown none --', '2 open status -']);
  assert.deepEqual(twice('xx '), ['1 done steps x', '1 open steps xo', '2 open status o']);
  assert.deepEqual(twice(' x '), ['1 unknown none -', '1 open steps xo', '2 open status o']);
});

test('Superpowers: the sections of a plan’s header are no groups of its tasks', () => {
  const groups = (text: string) => { const plan = readSuperpowersPlan(text); return [plan.groups, plan.items.map(item => item.group)]; };
  assert.deepEqual(groups(TASKS()), [[], [null, null, null]]);
  const task = (n: number) => `### Task ${n}: a\n- [ ] s\n`;
  assert.deepEqual(groups(`## Review Focus\n${task(1)}## Chunk 1: Index\n### Notes\n${task(2)}## Phase: Later\n${task(3)}## Partial work\n${task(4)}`), [['Chunk 1: Index', 'Phase: Later'], [null, 0, 1, null]]);
  assert.deepEqual(groups('## Global Constraints\n- [ ] One\n## Later\n- [ ] Two\n'), [['Global Constraints', 'Later'], [0, 1]], 'loose boxes stay below their headings');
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
  // The table may name a task in the other form; the form that a task has itself comes first.
  assert.deepEqual(waits(readOmoPlan('## TODOs\n- [ ] 1. a\n- [ ] 2. b\n- [ ] 3. c\n\n## Order\n| Task | Depends On |\n|--|--|\n| T2 | T1 |\n| T3 | 1, T2 |\n')), { 2: ['1'], 3: ['1', '2'] });
  assert.deepEqual(waits(readOmoPlan('## TODOs\n- [ ] T1. a\n- [ ] T2. b\n\n## Order\n| Task | Depends On |\n|--|--|\n| 2 | 1 |\n')), { T2: ['T1'] });
  assert.deepEqual(waits(readOmoPlan('## TODOs\n- [ ] 1. a\n- [ ] 2. b\n- [ ] T2. c\n\n## Order\n| Task | Depends On |\n|--|--|\n| T2 | 1 |\n')), { T2: ['1'] });
  const prose = readOmoPlan('## TODOs\n- [ ] 1. a\n- [ ] 2. b\n  What to do: Show Blocked By: 1 in the example\n- [ ] 3. c\n  **Parallelization**: Can Parallel: YES | Wave 2 | Blocks: none | Blocked By: 1\n');
  assert.deepEqual([waits(prose), prose.items[1]!.details, prose.items[2]!.parallel, prose.items[2]!.wave], [{ 3: ['1'] }, [{ name: 'What to do', text: 'Show Blocked By: 1 in the example' }], true, 2]);
  // Without the sections, or with nothing counted in them, every box at the margin is a task.
  assert.deepEqual(brief(readOmoPlan('# x\n- [ ] one\n  - [ ] inner\n* [x] two\n')), ['- open one', '- done two']);
  assert.deepEqual(brief(readOmoPlan('## TODOs\n- [ ] no number\n')), ['- open no number']);
});

test('Oh My OpenAgent: a field whose name the template explains in brackets is a field of its own', () => {
  const [task] = readOmoPlan(`## TODOs
- [ ] 1. Invoice model
  Acceptance criteria (agent-executable): npm test
  QA scenarios (name the exact tool + invocation; time and failures driven through a fake clock or an injected fault, never a real wait or outage): happy and failure,
  evidence in a file
  Commit: Y | feat(billing): add the model
`).items;
  assert.deepEqual(task!.details, [{ name: 'Acceptance criteria', text: 'npm test' }, { name: 'QA scenarios', text: 'happy and failure, evidence in a file' }, { name: 'Commit', text: 'Y | feat(billing): add the model' }]);
  // A sentence that is as long, without the brackets, is still no name.
  assert.deepEqual(readOmoPlan(`## TODOs\n- [ ] 1. a\n  Do: b\n  ${'Many words '.repeat(12)}: c\n`).items[0]!.details.map(at => at.name), ['Do']);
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
  assert.deepEqual([readOmoWorks('[1]'), readOmoWorks('{'), readOmoWorks('{}')], [null, null, []]);
});

test('Oh My OpenAgent: a wave, a count and what a task blocks are no prerequisites', () => {
  const omo = (needs: string) => { const { 9: found } = waits(readOmoPlan(`## TODOs\n${[1, 2, 3, 4, 5, 6, 7, 8].map(n => `- [ ] ${n}. t${n}\n`).join('')}- [ ] 9. x\n  ${needs}\n`)) as Record<string, string[] | undefined>; return found ?? []; };
  for (const [text, found] of [
    ['Wave 1', ['"Wave 1"']], ['all of Wave 3', ['"all of Wave 3"']], ['Waves 1-2', ['"Waves 1-2"']], ['Waves 1, 2 and 3', ['"Waves 1, 2 and 3"']], ['Phase 2', ['"Phase 2"']], ['all 8 tasks', ['"all 8 tasks"']],
    ['Wave 1 (todos 1, 2)', ['1', '2', '"Wave 1 (todos 1, 2)"']], ['Wave 1 (1-3)', ['1', '2', '3', '"Wave 1 (1-3)"']], ['Wave 1 (Tasks: 1, 2)', ['1', '2', '"Wave 1 (Tasks: 1, 2)"']], ['2, 3 tasks', ['2', '3']], ['1, 2, and 3 tasks', ['1', '2', '3']], ['1 or 2 tasks', ['1', '2', '"1 or 2 tasks"']], ['Task 4 items', ['4', '"Task 4 items"']], ['#1 and #2 tasks', ['1', '2']], ['1 and 3 others', ['1', '"1 and 3 others"']], ['Wave 1 — 1, 2, 3', ['1', '2', '3', '"Wave 1 — 1, 2, 3"']], ['Wave 1 – 1-3', ['1', '2', '3', '"Wave 1 – 1-3"']], ['Wave 1 - 2', ['"Wave 1 - 2"']], ['3 that blocks UI work, and 4', ['3', '4', '"3 that blocks UI work, and 4"']], ['1, blocks both 2 and 3', ['1', '"1, blocks both 2 and 3"']], ['Wave 1 (8 tasks)', ['"Wave 1 (8 tasks)"']], ['Wave 1 (except 3)', ['"Wave 1 (except 3)"']],
    ['Wave 1, 5', ['5', '"Wave 1, 5"']], ['5 and Wave 1', ['5', '"5 and Wave 1"']], ['1, 2 (Wave 1)', ['1', '2']], ['1 (failed twice), 2', ['1', '2']],
    ['2; Blocks: 5', ['2', '"2; Blocks: 5"']], ['2, blocks 5', ['2', '"2, blocks 5"']], ['2, can run in parallel with 3', ['2', '"2, can run in parallel with 3"']], ['1, not 3', ['1', '"1, not 3"']], ['1, not 3 or 4', ['1', '"1, not 3 or 4"']], ['1, not `3`', ['1', '"1, not `3`"']], ['1, not "3"', ['1', '"1, not "3""']], ['1, not #3', ['1', '"1, not #3"']], ['1, not task `3` or `4`', ['1', '"1, not task `3` or `4`"']], ['1, not `3`-`5`', ['1', '"1, not `3`-`5`"']], ['1, not [3, 4]', ['1', '"1, not [3, 4]"']], ['not `3` but `1`, 2', ['1', '2', '"not `3` but `1`, 2"']], ['Wave `1`', ['"Wave `1`"']], ['Waves `1` and `2`', ['"Waves `1` and `2`"']],
    ['not 3 but 1, 2', ['1', '2', '"not 3 but 1, 2"']], ['all except 3-4', ['"all except 3-4"']], ['Cannot start without 1, 2', ['1', '2', '"Cannot start without 1, 2"']],
    ['Waves 1, 2, and 3', ['"Waves 1, 2, and 3"']], ['Waves 1 through 3', ['"Waves 1 through 3"']], ['Wave 1–2', ['"Wave 1–2"']], ['Wave 1 and 2', ['"Wave 1 and 2"']], ['Wave 1 & 2', ['"Wave 1 & 2"']], ['Waves 1/2', ['"Waves 1/2"']], ['Waves 1 or 2', ['"Waves 1 or 2"']], ['Wave 1 tasks (1, 2, 3)', ['1', '2', '3', '"Wave 1 tasks (1, 2, 3)"']],
    ['Can run in parallel after Task 1', ['1', '"Can run in parallel after Task 1"']], ['blocking tasks 1, 2', ['1', '2', '"blocking tasks 1, 2"']], ['2, blocking 5', ['2', '"2, blocking 5"']], ['none; blocks 5', ['"none; blocks 5"']],
    ['the building blocks from 4', ['4', '"the building blocks from 4"']], ['tasks 1, 2 and 3', ['1', '2', '3']], ['None', []],
  ] as const) assert.deepEqual(omo(`Blocked By: ${text}`), found, text);
  assert.deepEqual(omo('Parallelization: Wave 2, Blocked By: 2, Blocks: 5'), ['2', '"2, Blocks: 5"']);
  const wave = (...lines: string[]) => readOmoPlan(`## TODOs\n- [ ] 1. a\n${lines.map(line => `  - ${line}\n`).join('')}`).items[0]!.wave;
  assert.deepEqual([wave('Parallel Group: Wave 1 (with Task 2)', 'Blocks: Wave 2 tasks'), wave('Parallel Group: Wave 2', 'Blocked By: Wave 1'), wave('Parallelization: Wave 3 | Blocked by: Wave 2 | Blocks: Wave 4'), wave('Blocks: Wave 2')], [1, 2, 3, null]);
});

test('Oh My OpenAgent: a row of the dependency table counts for every task it names', () => {
  const table = (rows: string) => waits(readOmoPlan(`## TODOs\n${[1, 2, 3, 4, 5].map(n => `- [ ] ${n}. t${n}\n`).join('')}- [ ] 6. t6\n  Blocked By: none\n\n## Final Verification Wave\n- [ ] F1. a\n- [ ] F2. b\n- [ ] F3. c\n\n## Order\n| Todo | Depends on |\n|--|--|\n${rows}`));
  assert.deepEqual(table('| 4, 5 | 1, 2 |\n| F1-F3 | 1-5 |\n'), { 4: ['1', '2'], 5: ['1', '2'], F1: ['1', '2', '3', '4', '5'], F2: ['1', '2', '3', '4', '5'], F3: ['1', '2', '3', '4', '5'] });
  assert.deepEqual(table('| `2` | 1 |\n| [3] | 1 |\n| #4 | 1 |\n| **5** | 1 |\n'), { 2: ['1'], 3: ['1'], 4: ['1'], 5: ['1'] });
  assert.deepEqual(table('| 2. Mail to 3 people | 1 |\n| Task 4: Export | 1 |\n| Wave 1 | 1 |\n| Tasks 5 and 6 | 1 |\n'), { 2: ['1'], 4: ['1'], 5: ['1'] }, 'a name after the id names no other task, and what a task says itself wins');
  assert.deepEqual(table('| 2, 3 | 1 |\n| 3 | 2 |\n| 4 | - |\n| 4-5 | 1 |\n'), { 2: ['1'], 3: ['2'], 5: ['1'] }, 'a row of its own says more');
  // A summary by wave above the matrix takes nothing from it.
  assert.deepEqual(table('| 2, 3 | Wave 1 |\n| 4 | Wave 2 |\n| 5 | Wave 2 |\n\n| Task | Depends On |\n|--|--|\n| 3 | 1, 2 |\n| 4 | 3 |\n'), { 2: ['"Wave 1"'], 3: ['1', '2'], 4: ['3'], 5: ['"Wave 2"'] });
});

test('OmO-Slim: the ids of the table come before any word that is looked for', () => {
  const slim = (ids: string[], needs: string, head = '| Unit | Outcome | Prerequisites |', cell = (id: string) => `| ${id} | x |`) => (waits(readSlimPlan(`${head}\n|--|--|--|\n${ids.map(id => `${cell(id)} - |`).join('\n')}\n${cell('99')} ${needs} |\n`)) as Record<string, string[]>)['99'] ?? [];
  for (const [ids, needs] of [[['schema', 'block-storage'], 'schema, block-storage'], [['Block 1', 'Block 2'], 'Block 1, Block 2'], [['blocks', 'api'], 'blocks, api'], [['Enable auth', 'auth'], 'Enable auth'], [['net', 'blocking-io', 'unblock-ui'], 'net, blocking-io and unblock-ui'], [['Phase 1', 'Phase 2'], 'Phase 1, Phase 2'], [['not-found', 'x1'], 'not-found, x1']] as const)
    assert.deepEqual(slim([...ids], needs), needs.split(/, | and /), needs);
  assert.deepEqual(slim(['Group 1', '1.2'], 'Group 1 tasks, 1.2 tasks'), ['Group 1', '1.2']);
  assert.deepEqual(slim(['schema', 'block-storage'], 'schema; blocks block-storage'), ['schema', '"schema; blocks block-storage"']);
  // A table that has no other name column numbers its phases: the number after the word is the id of a row.
  const phases = '| # | Phase | Prerequisites |';
  assert.deepEqual(slim(['1', '2'], 'Phase 1, Phase 2', phases), ['1', '2', '"Phase 1, Phase 2"']);
  assert.deepEqual(slim(['1', '2'], 'Phases 1 and 2', phases), ['1', '2', '"Phases 1 and 2"']);
  assert.deepEqual(slim(['1', '2'], 'Wave 1', phases), ['"Wave 1"']);
  assert.deepEqual(slim(['1', '2'], 'Phase 1'), ['"Phase 1"']);
});

test('Spec Kit: a denied dependency is none, and what else a task says about others neither', () => {
  const kit = (text: string) => { const plan = readSpecKitTasks(`- [ ] T001 a\n- [ ] T002 b\n- [ ] T003 ${text}\n- [ ] T004 d\n`); return [plan.items[2]!.title, (waits(plan) as Record<string, string[]>).T003 ?? []]; };
  for (const text of ['Cache (does not depend on T001)', 'Cache (no longer depends on T001)', 'Cache does not depend on T001', "Cache doesn't depend on T001", 'Cache, does not directly depend on T001', 'Cache (nothing depends on T001)'])
    assert.deepEqual(kit(text), [text, []]);
  assert.deepEqual(kit('Cache (does not depend on T001; depends on T002)'), ['Cache (does not depend on T001)', ['T002']]);
  assert.deepEqual(kit('Note it, depends on T001'), ['Note it', ['T001']]);
  for (const text of ['Add email column NOT NULL', 'Create index if not exists', 'Ensure None values']) assert.deepEqual(kit(`${text} depends on T001`), [text, ['T001']]);
  for (const [text, found] of [
    ['(depends on T002; blocks T004)', ['T002', '"T002; blocks T004"']], ['(depends on T002, blocks T004)', ['T002', '"T002, blocks T004"']], ['(depends on T001 and blocks T004)', ['T001', '"T001 and blocks T004"']],
    ['(depends on: none; blocks T004)', ['"none; blocks T004"']], ['(depends on T002, can run in parallel with T004)', ['T002', '"T002, can run in parallel with T004"']], ['(depends on T001, required by T004)', ['T001', '"T001, required by T004"']],
    ['(depends on T001, not t002 or T003)', ['T001', '"T001, not t002 or T003"']], ['(depends on T001 and t002)', ['T001', '"T001 and t002"']],
    ['(depends on blocking tasks T001-T002)', ['T001', 'T002', '"blocking tasks T001-T002"']], ['(depends on T001 and the blocking task T002)', ['T001', 'T002', '"T001 and the blocking task T002"']],
    ['(depends on Phase 2)', ['"Phase 2"']], ['(depends on T001, T002)', ['T001', 'T002']],
  ] as const) assert.deepEqual(kit(`Cache ${text}`), [found.some(at => at.startsWith('"')) ? `Cache ${text}` : 'Cache', found], text);
});

test('a comment that is opened only inside inline code hides nothing', () => {
  const states = (text: string) => brief(readSpecKitTasks(text));
  assert.deepEqual(states('- [x] T1 Treat an unclosed `<!--` as text\n- [ ] T2 b\n'), ['T1 done Treat an unclosed `<!--` as text', 'T2 open b']);
  assert.deepEqual(states('- [x] T1 a ``<!-- ` `` b <!-- c\n- [ ] T2 b\n-->\n- [ ] T3 c\n'), ['T1 done a ``<!-- ` `` b', 'T3 open c'], 'the one after the code does');
  assert.deepEqual(states('- [x] T1 a <!-- old ` --> b <!-- ` c\n- [ ] T2 b\n-->\n- [ ] T3 c\n'), ['T1 done a b', 'T3 open c'], 'backticks in two comments begin no code');
  assert.deepEqual(states('- [ ] T1 a \\` <!-- b \\`\n- [x] T2 b\n-->\n- [ ] T3 c\n'), ['T1 open a \\`', 'T3 open c'], 'a backtick after a backslash begins no code');
  assert.deepEqual(states('- [ ] T1 a \\\\`<!--` b\n- [ ] T2 `<!-- \\` c\n- [ ] T3 \\``<!--` d\n'), ['T1 open a \\\\`<!--` b', 'T2 open `<!-- \\` c', 'T3 open \\``<!--` d']);
  assert.deepEqual(states('- [x] T1 a <!-- ` --> `<!--` b\n- [ ] T2 b\n'), ['T1 done a `<!--` b', 'T2 open b']);
  assert.deepEqual(states('- [x] T1 a <!-- `b` -->c ` <!-- d\n- [ ] T2 b\n'), ['T1 done a c `'], 'an unpaired backtick begins no code');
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
  // A status that takes something back is not done; what only proves it is.
  const said = (status: string) => readSlimPlan(`| Unit | Outcome | Prerequisites | Status |\n|--|--|--|--|\n| U1 | a | none | ${status} |\n`).items[0]!.state;
  for (const status of ['done', 'Done.', 'Completed', '**complete**', '✅', '✅ Done', '✅ Completed', '[x]', 'x', 'yes', 'done (2026-12-20)', 'done (PR 34)', 'done (PR 2/2)', 'merged, PR 2 of 2', 'done — PR 34', 'merged in pull request 34', 'done (2026-12-20T12:30:00Z)', 'Done 2026-12-20T12:30:00.123Z', 'completed 2026-12-20 12:00 UTC', 'Merged on 2026-12-20T12:30+02:00', 'done and verified', 'merged (#12)', 'Merged in PR #12', 'done, commit `4f2a9c1`', 'done 5/5', 'completed 5 of 5', 'done (100%)']) assert.equal(said(status), 'done', status);
  for (const status of ['completed except the export', 'completed 3 of 5 steps', 'done 3/5', 'done (PR 2/3)', 'done, tests pending', 'passed 2 of 3', '✅ partly', 'done?? not sure', 'merged, not deployed', 'complete: no', 'done (90%)', 'done 2026-12-20, export missing', 'done until 2026-12-20T12:30:00Z', 'doneness', 'xyz']) assert.equal(said(status), 'unknown', status);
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
  for (const [status, state] of [['completed', 'completed'], ['`completed`', 'completed'], ['completed 2027-01-01, all lanes accepted', 'completed'], ['completed pass 1', 'other'], ['completed except the export', 'other']]) assert.equal(readSlimRouter(`status: ${status}\nslug: albums\n`)!.state, state, status);
});

test('OmO-Slim: a column that says what a task requires is its prerequisites under every name, and only ids of the table become arrows', () => {
  const slim = (needs: string, rows: string[], first = 'Unit') => waits(readSlimPlan(`| ${first} | ${needs} | Writes |\n|--|--|--|\n${rows.map((cell, n) => `| U${n + 1} | ${cell} | src |`).join('\n')}\n`));
  for (const name of ['Requires', 'requires', 'Require', 'Requires (concrete reason)', 'Requires → output', 'Requires -> output', 'Requires => output', 'Concrete requires', 'Hard requires', 'Requires first', 'Requires tasks', 'Requires: unit', 'Requires / writes', 'Needs', 'Needs first', 'Depends on'])
    assert.deepEqual(slim(name, ['none', 'U1']), { U2: ['U1'] }, name);
  // A question about the task, or what comes after it, is no prerequisite.
  for (const name of ['Requires review', 'Requires approval?', 'Required', 'Requires / unblocks', 'Requirements', 'Releases', 'Required output']) assert.equal(readSlimPlan(`| Unit | ${name} |\n|--|--|\n| U1 | U2 |\n| U2 | yes |\n`).items.length, 0, name);
  // What stands after the arrow comes of the task, and may be another's.
  assert.deepEqual(slim('Requires → releases', ['None → contract for U3', 'U1 → U4', 'U1, U2 → joined build; U4 may start', 'U3 → preview; U2 → history']), { U2: ['U1'], U3: ['U1', 'U2'], U4: ['U3', 'U2'] });
  const arrow = readSlimPlan('| Unit | Requires → output |\n|--|--|\n| U1 | none → store |\n| U2 | U1 store → queue |\n| U3 | none |\n');
  assert.deepEqual([waits(arrow), arrow.items.map(at => at.details)], [{ U2: ['U1', '"U1 store"'] }, [[{ name: 'Requires → output', text: 'none → store' }], [{ name: 'Requires → output', text: 'U1 store → queue' }], []]], 'and is told in the details');
  // Mixed with other words: known ids are found, others of the same form are said, and nothing else is one.
  assert.deepEqual(slim('Requires', ['none', 'U1 types, `src/u1.ts` v3; frozen 30 days', 'U1+U2 and U9', 'signed approval', 'None for the draft; U2 for acceptance', 'U1; no code dependency on U2, independent of U3', 'U1 while U2 is built']),
    { U2: ['U1', '"U1 types, `src/u1.ts` v3; frozen 30 days"'], U3: ['U1', 'U2', '?U9'], U4: ['"signed approval"'], U5: ['"None for the draft; U2 for acceptance"'], U6: ['U1', '"U1; no code dependency on U2, independent of U3"'], U7: ['U1', '"U1 while U2 is built"'] });
});

test('OmO-Slim: a short id in capitals before the name of a task is its id, where every row has its own', () => {
  const plan = readSlimPlan(`| ID / lane | Requires → output | Scope |
|--|--|--|
| K · types | None → types | a |
| A / tables | K's types → tables | b |
| U-sound · 9.1 | K, A → sound | c |
| OR — order | a new table or K → list | d |
| J · 4.1–4.2 | K–A → release | e |
`);
  assert.deepEqual(plan.items.map(at => [at.label, at.title]), [['K', 'types'], ['A', 'tables'], ['U-sound', '9.1'], ['OR', 'order'], ['J', '4.1–4.2']]);
  // `a` and `or` in a sentence are words, not the tasks A and OR.
  assert.deepEqual(waits(plan), { A: ['K', '"K\'s types"'], 'U-sound': ['K', 'A'], OR: ['K', '"a new table or K"'], J: ['K', 'A', '"K–A"'] });
  assert.deepEqual(waits(readSlimPlan('| Unit | Requires |\n|--|--|\n| A · a | - |\n| B · b | - |\n| C · c | - |\n| J · j | A–C |\n')), { J: ['A', 'B', 'C'] });
  // The same letters twice are no ids: the whole cell is.
  assert.deepEqual(readSlimPlan('| Unit | Needs |\n|--|--|\n| UI · panel | - |\n| UI · page | UI · panel |\n').items.map(at => at.label), ['UI · panel', 'UI · page']);
  // Numbers after the id are no name while the table has one, and are kept.
  const titled = readSlimPlan('| Unit | Outcome | Needs |\n|--|--|--|\n| A · 1.1 | Store | - |\n').items[0]!;
  assert.deepEqual([titled.label, titled.title, titled.details], ['A', 'Store', [{ name: 'Unit', text: 'A · 1.1' }]]);
});

test('OmO-Slim: boxes with a number are tasks, with their fields, their steps and what they name as prerequisites', () => {
  const plan = readSlimPlan(`# Albums
## Goal
Share them.

## Work

### Phase 1: Base

- [x] **1. Store the albums**
  - **Objective:** One table.
  - **Dependencies:** none.
  - [x] Write the migration
  - [ ] **1.1 Check** it
- [ ] **2. Share an album
  with a link**
  - **Change:** Links that end,
    and a page for them.
    - the page
  - **Dependencies:** 1 for the table; no code dependency on 3, see §3.

### Phase 2: Finish

* [~] **Task 3: Export**

  Dependencies: 1-2
* [X] **4.** Release
  Depends on: 1,
  3 and 9
`);
  assert.deepEqual(brief(plan), ['1 done Store the albums', '2 open Share an album with a link', '3 stopped Export', '4 done Release']);
  assert.deepEqual(waits(plan), { 2: ['1', '"1 for the table; no code dependency on 3, see §3."'], 3: ['1', '2'], 4: ['1', '3', '?9'] });
  assert.deepEqual([plan.groups, plan.items.map(at => at.group), plan.complete], [['Phase 1: Base', 'Phase 2: Finish'], [0, 0, 1, 1], true]);
  assert.deepEqual(plan.items[0]!.steps.map(at => [at.text, at.done]), [['Write the migration', true], ['1.1 Check it', false]]);
  assert.deepEqual(plan.items.slice(0, 2).map(at => at.details), [[{ name: 'Objective', text: 'One table.' }], [{ name: 'Change', text: 'Links that end, and a page for them.; the page' }]]);
  assert.ok(plan.items.every(at => at.evidence === 'checkbox'));
  // A list of several lines names them too.
  assert.deepEqual(waits(readSlimPlan('- [ ] **1. a**\n- [ ] **2. b**\n- [ ] **3. c**\n  - **Requires:**\n    - 1\n    - 2\n')), { 3: ['1', '2'] });
  // Boxes without such a number are no tasks. Beside tasks, they may be: then not all was read.
  for (const box of ['- [ ] Buy milk', '- [ ] **Ship it**', '- [ ] 1. Ship it', '- [ ] **3 retries on failure**', '- [ ] **1.**', '**1. Ship it**']) assert.equal(readSlimPlan(`# A\n${box}\n`).items.length, 0, box);
  const beside = readSlimPlan('- [x] **1. a**\n\n## Checks\n- [ ] Run the suite\n');
  assert.deepEqual([brief(beside), beside.complete], [['1 done a'], false]);
  // A number that belongs to another word is no task, whatever the numbers of the tasks are. The wording stays.
  const named = (text: string) => (waits(readSlimPlan(`- [ ] **1. a**\n- [ ] **2. b**\n- [ ] **3. c**\n- [ ] **4. d**\n  - **Dependencies:** ${text}\n`)) as Record<string, string[]>)[4] ?? [];
  for (const text of ['Python 3, Postgres 2', 'React 2 or 3', '`zod@3`', 'node >= 2', 'HTTP/2', 'step 2 of the release', 'version 2 of the API', 'the 3 exporters', 'approval by 2 people', '3 reviewers', 'Phases 1 and 2']) assert.deepEqual(named(text), [`"${text}"`], text);
  for (const [text, found] of [['React 3 and Task 1', ['1']], ['after 1', ['1']], ['Tasks 1, 2 and #3', ['1', '2', '3']], ['not started until 2', ['2']], ['1 for the table, 3 for Node 2', ['1', '3']]] as const) assert.deepEqual(named(text).filter(at => !at.startsWith('"')), [...found], text);
  assert.deepEqual(waits(readSlimPlan('| # | Outcome | Requires |\n|--|--|--|\n| 1 | a | none |\n| 2 | b | Node 1 |\n| 3 | c | the types of 1 |\n')), { 2: ['"Node 1"'], 3: ['1', '"the types of 1"'] });
  // Words that say what the number is for, and not whose it is, leave it a task.
  for (const text of ['blocked by 1, 2', 'Blocked by tasks 1 and 2', 'gated by 1 and 2', 'Behind 1 and 2', 'Finish 1 and 2 first', 'Following 1, then 2', 'pending 1, 2', 'awaiting 1 and 2', 'once 1 and 2 are merged', 'if 1 and 2 land', 'completed 1, 2', 'either 1 or 2', 'builds upon 1 and 2', 'Hard 1; soft 2', 'All 1-2 complete', 'just 1, ideally 2', 'Milestone 1, part 2', 'Step 1, step 2', 'nach 1 und 2', 'No. 1, no. 2', 'prerequisites 1, 2', 'output of 1, results from 2', 'после 1 и 2', 'зависит от 1, 2', '依赖 1、2', '等待 1, 2 and Python 3'])
    assert.deepEqual(named(text).filter(at => !at.startsWith('"')), ['1', '2'], text);
  for (const text of ['approved by 2 people', 'approved by 2 teams', 'openssl 2', '2 Reviewers', 'approval by 2 reviewer to proceed', 'approval by 2 reviewer and sign-off', 'approval by 2 People', '2 Teams and 2 owners', '2 Users must agree', '2 reviewers of the team', 'steps 1 and 2 of the release', 'at least 2 users', 'node 2', 'by version 2', 'blocked by Node 2', 'using React 2', 'within 2 days', 'after Python 2 to 3']) assert.deepEqual(named(text), [`"${text}"`], text);
  // A name of the plan with a number of its own is no such word, with or without a reason after it.
  for (const text of ['Schema 1', 'Schema 1 for types', 'the types of schema 1, Node 2']) assert.deepEqual((waits(readSlimPlan(`| Task | Needs |\n|--|--|\n| Schema 1 | none |\n| 2 | - |\n| 3 | ${text} |\n`)) as Record<string, string[]>)[3]?.filter(at => !at.startsWith('"')), ['Schema 1'], text);
  // Where a table names prerequisites, it says which tasks there are.
  assert.deepEqual(brief(readSlimPlan('| Unit | Needs |\n|--|--|\n| U1 | - |\n\n- [x] **1. a**\n')), ['U1 unknown U1']);
});

test('OmO-Slim: a table of tasks with a status needs no prerequisites, and no other table is taken for one', () => {
  const plan = readSlimPlan(`# Albums
## Map
| Component | Expected outcome | Status | Evidence |
|--|--|--|--|
| A Store | Albums are kept | Done | a.txt |
| B Share | Links end | In progress | b.txt |
| C Ship | Released | Specified | |

## Later
| Component | Expected outcome | Status | Evidence |
|--|--|--|--|
| D Export | A file | Blocked | |
`);
  assert.deepEqual([brief(plan), waits(plan), plan.groups], [['A Store done Albums are kept', 'B Share open Links end', 'C Ship unknown Released', 'D Export stopped A file'], {}, ['Map', 'Later']]);
  const table = (head: string, row: string, heading = '') => readSlimPlan(`# A\n${heading}\n| ${head} |\n|${'--|'.repeat(head.split('|').length)}\n| ${row} |\n`).items.length;
  for (const [head, row] of [['Task | Status', 'Write | done'], ['Task | Owner | State', 'Write | me | open'], ['ID | Task | Status', '1 | Write | later'], ['Work unit | Done', 'Write | yes']] as const) assert.equal(table(head, row), 1, head);
  for (const [head, row] of [
    ['ID | Risk | Status', 'R1 | Leak | open'], ['ID | Description | Status', 'R1 | Leak | open'], ['ID | Decision | Outcome | Status', 'D1 | Keep | x | done'], ['ID | Title | Severity | Status', 'F1 | Leak | high | open'], ['ID | Option | Status', 'O1 | Keep | open'],
    ['Component | Status', 'API | up'], ['Component | Status | Evidence', 'API | done | a.txt'], ['Component | File | Outcome | Status', 'API | a.ts | x | done'], ['File | Outcome | Status', 'a.ts | x | done'], ['Evidence | Result | Status', 'a.txt | ok | passed'], ['Check | Outcome | Status', 'types | ok | passed'],
    ['ID | Check | Result | Status', 'C1 | types | ok | passed'], ['ID | Test | Outcome | Status', '1 | login | ok | passed'], ['ID | Requirement | Title | Status', 'R1 | x | y | open'], ['Component | Version | Result | Status', 'API | 2 | ok | done'],
    ['# | Status | Gap', '1 | open | x'], ['Task | Status', 'Write | 95 %'], ['Task | Outcome', 'Write | text'], ['Task | Outcome | Status | Done', 'Write | text | open | no'], ['Status | Task', 'open | Write'],
  ] as const) assert.equal(table(head, row), 0, head);
  for (const heading of ['## Risks', '## Open questions', '## Decisions', '## Files', '## History', '## Evidence', '## Verification', '## Test cases', '## Acceptance criteria', '## Requirements', '## References', '## Blockers']) assert.equal(table('ID | Outcome | Status', '1 | x | open', heading), 0, heading);
  for (const heading of ['## Tasks and acceptance criteria', '## Implementation and tests']) assert.equal(table('ID | Outcome | Status', '1 | x | open', heading), 1, heading);
  // A table with other columns is something else, and is not added to the first.
  assert.equal(readSlimPlan('| Task | Status |\n|--|--|\n| a | open |\n\n| ID | Outcome | Status |\n|--|--|--|\n| 1 | b | open |\n').items.length, 1);
});

test('a text without tasks is no more than that only while it has no box and states nothing of how far it is', () => {
  for (const text of ['# Notes\n\nProse.\n', '# API\n\n## Answers\nStatus: 404\n\n| Status | Meaning |\n|--|--|\n| 404 | gone |\n', '# A\nThe status is unknown.\n', '# A\n## Status codes\n', '# A\n## State\nA store.\n', '# A\n- [1] a source\n- [x](a.md)\n', '# A\n## Phase 1: only\n', '# A\n## Task 1: only\n', '# A\n## 404. Status codes\n', '# A\n## B\n**Status:** `404`\n', '# A\n\n| ID | Decision | Status |\n|--|--|--|\n| 1 | a | kept |\n', '# A\n## Fields\n| Field | Meaning |\n|--|--|\n| Status | the answer |\n', '# A\n## B\n| Status | Draft | Ready |\n|--|--|--|\n| seen by | us | all |\n', '```\nstatus: draft\n- [ ] a\n```\n', '']) assert.equal(isPlainText(text), true, text);
  for (const text of ['**Status:** Draft', '> **Status**: ready', '- Status: done', '---\nstatus: draft\n---\n# A', '# A\n\n| Status | Draft |\n|--|--|\n', '# A\nImplementation status: open', '# A\n## Status\nDraft', '# A\n## Notes\n### Current status: open', '# A\n## B\n- [ ] c', '# A\n## B\n1. [ ] c', '# A\n- [-] c', '# A\n## Overview\n**Status:** In progress', '# A\n## Overview\n| Status | Draft |\n|--|--|\n', '# A\n## Overview\n| Owner | us |\n|--|--|\n| **Status** | **Active** |\n', '**State:** open', '# A\n**Статус:** черновик', '# A\n状态：草稿', '# A\n## Phase 1: a\n## Phase 2: b', '# A\n\n| Component | Status |\n|--|--|\n| API | half |\n',
    '# A\n## B\n**Status:** **In progress**', '# A\n## B\n**Status**: _in progress_', '# A\n## B\n- Status: `in progress`', '# A\n## B\nStatus: ✅ Complete', '# A\n## B\n| Owner | me |\n|--|--|\n| Status | 🟢 Active |\n', '# A\n## 2. Status\nMerged.', '# A\n## Status (2026-12-30)\nMerged.', '# A\nStatus: ✅', '# A\n## B\nStatus: ✅', '# A\n### Task 1: a\n### Task 2: b', '# A\n## Step 1\n## Step 2', '# A\n\n| Phase | Status |\n|--|--|\n| 1 Store | done |\n']) assert.equal(isPlainText(text), false, text);
});

test('OmO-Slim: what a table or a sentence adds never hides the tasks that were named plainly', () => {
  const table = (...rows: string[]) => `# P\n\n${[rows[0]!, rows[0]!.replace(/[^|]+/g, '--'), ...rows.slice(1)].join('\n')}\n`, tasks = (text: string) => { const plan = readSlimPlan(text); return [plan.items.map(at => at.title), waits(plan), plan.counts.done, plan.complete]; };
  // `Requires` may be what a part runs on: a plainer column, or a table that has one, goes first.
  assert.deepEqual(tasks(table('| ID | Task | Requires | Blocked by | Status |', '| T1 | Store | Postgres 16 | - | done |', '| T2 | Auth | SMTP key | T1 | open |')), [['Store', 'Auth'], { T2: ['T1'] }, 1, true]);
  assert.deepEqual(tasks(`## Environment\n| Component | Requires |\n|--|--|\n| Service | Node 22 |\n\n## Units\n${table('| Unit | Outcome | Depends on | Status |', '| U1 | Store | none | done |', '| U2 | Queue | U1 | open |')}`), [['Store', 'Queue'], { U2: ['U1'] }, 1, true]);
  // A table of steps calls its rows so.
  assert.deepEqual(waits(readSlimPlan(table('| # | Step | Depends on | Status |', '| 1 | Store | - | done |', '| 2 | Auth | Step 1 | open |', '| 3 | UI | Steps 1-2, Node 2 | open |'))), { 2: ['1', '"Step 1"'], 3: ['1', '2', '"Steps 1-2, Node 2"'] });
  for (const head of ['Step (what)', 'Outcome', 'Build step']) assert.deepEqual(waits(readSlimPlan(table(`| # | ${head} | Depends on |`, '| 1 | Store | - |', '| 2 | Auth | Step 1 |', '| 3 | UI | Steps 1 & 2 |'))), { 2: ['1', '"Step 1"'], 3: ['1', '2', '"Steps 1 & 2"'] }, head);
  // A row named by its id and its title, and a phase that only groups.
  assert.deepEqual(waits(readSlimPlan(table('| ID | Title | Depends on |', '| 1 | User model | none |', '| 2 | Review UI | 1 User model |', '| 3 | Login | 1 User model, 2 Review UI |', '| 4 | Members list | 2 Review UI |', '| 5 | Chat | 4 Members list |', '| 6 | Review and merge | - |', '| 7 | Ship | 6 Review and merge |'))), { 2: ['1', '"1 User model"'], 3: ['1', '2', '"1 User model, 2 Review UI"'], 4: ['2', '"2 Review UI"'], 5: ['4', '"4 Members list"'], 7: ['6', '"6 Review and merge"'] });
  assert.deepEqual(waits(readSlimPlan(table('| # | Phase | Work | Depends on |', '| 1 | 1 | Store | - |', '| 2 | 2 | Auth | Phase 1 |'))), { 2: ['"Phase 1"'] });
  // What the parts run on is no table of tasks beside boxes, or alone.
  const runs = '## Environment\n| Component | Requires |\n|--|--|\n| Service | Node 22 |\n\n';
  // What names the tasks themselves is one, whatever it requires.
  assert.deepEqual(tasks(table('| Task | Requires |', '| Store | none |', '| Auth | none |')), [['Store', 'Auth'], {}, 0, true]);
  // The one table there is stands beside nothing.
  for (const rows of [['| 1 | none | done |', '| 2 | 1 | done |'], ['| 1 | none | done |', '| 2 | none | done |']]) assert.deepEqual(tasks(table('| Task | Requires | Status |', ...rows)).slice(2), [2, true]);
  assert.deepEqual(tasks(`${table('| Task | Requires | Status |', '| 1 | none | done |', '| 2 | 1 | done |')}\n- [ ] **3. More**\n`).slice(2), [2, false]);
  assert.deepEqual([tasks(`${runs}## Tasks\n- [x] **1. Store**\n- [ ] **2. Queue**\n`), tasks(runs)], [[['Store', 'Queue'], {}, 1, true], [[], {}, 0, true]]);
  // A count that only begins like the title of a row is a count, and a long cell full of them is read at once.
  assert.deepEqual(waits(readSlimPlan(table('| # | Title | Depends on |', '| 1 | Store | - |', '| 2 | Review | 1 |', '| 3 | Ship | approved by 2 reviewers |', '| 4 | Tell | 2 Review |'))), { 2: ['1'], 3: ['"approved by 2 reviewers"'], 4: ['2', '"2 Review"'] });
  const started = performance.now(); readSlimPlan(table('| # | Title | Depends on |', `| 1 | Users${' and more'.repeat(50)} | - |`, `| 2 | Ship | ${'1 Users '.repeat(30_000)} |`)); assert.ok(performance.now() - started < 1500);
  // A line break in a cell parts two references.
  for (const cell of ['1,<br>2', '1<br>2', '1 (types)<br>2 (routes)', '1<br/>2', 'React 2<br>1, 2']) assert.deepEqual((waits(readSlimPlan(table('| # | Title | Depends on |', '| 1 | Store | - |', '| 2 | Routes | - |', `| 3 | UI | ${cell} |`))) as Record<string, string[]>)[3]!.filter(at => !at.startsWith('"')), ['1', '2'], cell);
  // `Phase 1` is row 1 where each row is a phase with a name.
  for (const head of ['Work', 'Work items', 'Deliverables', 'Outcomes', 'Result']) assert.deepEqual(Object.entries(waits(readSlimPlan(table(`| # | Phase | ${head} | Depends on |`, '| 1 | Foundation | Create the store | none |', '| 2 | Auth | Login | Phase 1 |', '| 3 | UI | Pages | Phases 1-2 |')))).map(([at, list]) => [at, (list as string[]).filter(text => !text.startsWith('"'))]), [['2', ['1']], ['3', ['1', '2']]], head);
  // After the word for a task, or with its title, a number names it, whatever is counted in other places.
  const calendar = (cell: string) => ((waits(readSlimPlan(table('| # | Title | Depends on |', '| 1 | Store | - |', '| 2 | Weeks view | - |', `| 3 | Ship | ${cell} |`))) as Record<string, string[]>)[3] ?? []).filter(at => !at.startsWith('"'));
  for (const cell of ['Task 2 review', 'after Task 2 approval', 'Task 2 review must pass', '#2 review', '2 Weeks view', 'Verify 2 first', 'Integrate 2', 'Review 2 first', 'Aufgabe 2', 'Schritt 2', 'Tarea 2', 'Étape 2']) assert.deepEqual(calendar(cell), ['2'], cell);
  for (const cell of ['Store 1, 2 Weeks view', 'Task 1, Task 2 review', 'Tasks 1–2 review']) assert.deepEqual(calendar(cell), ['1', '2'], cell);
  for (const cell of ['within 2 weeks', '2 weeks', 'Python 2', 'Task 1, 2 reviewers', 'approval by 2 reviewers']) assert.deepEqual(calendar(cell), cell.startsWith('Task 1') ? ['1'] : [], cell);
  // A whole title before the number, a list before a review, a version before a row, and other languages.
  const named = (cell: string) => ((waits(readSlimPlan(table('| # | Title | Depends on |', '| 1 | Auth API | - |', '| 2 | Login page | - |', '| 3 | Logs | - |', `| 4 | Ship | ${cell} |`))) as Record<string, string[]>)[4] ?? []).filter(at => !at.startsWith('"'));
  for (const cell of ['Auth API 1, Login page 2', 'Tasks 1 and 2 review', 'Tasks 1, 2 review', 'Tasks 1 & 2 reviews', 'Task 1 and 2 review', '1–2 review', 'React 19 and 1, 2', 'To-dos 1, 2', 'Nach 1, 2', 'Benötigt 1, 2', 'Après 1, 2', 'Tarefas 1, 2', 'Attività 1, 2', 'Taken 1, 2']) assert.deepEqual(named(cell), ['1', '2'], cell);
  // A gap in the numbers makes no row of a version.
  for (const cell of ['Python 2 or 3', 'Python 2 and 3', 'Python 2 / 3', 'Python 9 or 3']) assert.deepEqual(readSlimPlan(table('| # | Title | Depends on |', '| 1 | Store | - |', '| 3 | Logs | - |', `| 4 | Ship | ${cell} |`)).items[2]!.waits, [], cell);
  for (const [cell, found] of [['after 2 review', ['2']], ['Node 22 and 1', ['1']], ['Node 22 / 1', ['1']], ['Task 2, 1 approval', ['2']], ['Task 1, 2 approvals', ['1']], ['React 2 or 3', []], ['Node 22 and 2 workers', []], ['Vue 2 and 3', []], ['Erst 2', ['2']], ['Python 2.7 and 3', []], ['Public API 1', []], ['1 review', []]] as const) assert.deepEqual(named(cell), found, cell);
  // A column after the names tells something else of the rows, and is no name of them.
  assert.deepEqual(waits(readSlimPlan(table('| # | Title | Python version | Depends on |', '| 1 | Store | 3.12 | - |', '| 2 | Pages | 3.13 | Python 1 |', '| 3 | Links | 3.13 | Title 1 |'))), { 2: ['"Python 1"'], 3: ['1', '"Title 1"'] });
  // A result or a size is no name of a part that has one. Without another name, what is said is taken.
  assert.deepEqual(readSlimPlan(table('| Component | Depends on | Status | Result |', '| Auth service | none | done | 14/14 tests pass |', '| Settings page | Auth service | pending | — |', '| U3 | - | pending | TBD |', '| U4 | - | pending | Links end |')).items.map(at => at.title), ['Auth service', 'Settings page', 'U3', 'U4']);
  assert.deepEqual(waits(readSlimPlan(table('| Component | Work | Depends on |', '| db | tables | none |', '| ui | pages | DB (tables) |', '| qa | suite | UI pages, DB tables |'))), { ui: ['db'], qa: ['ui', 'db', '"UI pages, DB tables"'] });
});

test('OmO-Slim: a plan with work that was not read is not complete', () => {
  const done = '| Task | Status |\n|--|--|\n| Schema | Done |\n| Storage | Done |\n', whole = (text: string) => { const plan = readSlimPlan(text); assert.equal(plan.unread ?? false, !plan.complete); return [plan.counts.done, plan.counts.total, plan.complete]; };
  assert.deepEqual(whole(`# A\n## Done so far\n${done}`), [2, 2, true]);
  for (const rest of ['- [ ] Add the queue', '1. [ ] Queue', '| Task | Owner | Status |\n|--|--|--|\n| Queue | us | Not started |', '| Task | Status |\n|--|--|\n| Queue | under way |', '| Task | Requires |\n|--|--|\n| Queue | none |']) assert.deepEqual(whole(`# A\n## Done so far\n${done}\n## Remaining\n${rest}\n`), [2, 2, false], rest);
  // So is one whose table names prerequisites, once its own tasks are done and something else is open.
  const linked = (state: string) => `| # | Task | Depends on | Status |\n|--|--|--|--|\n| 1 | Schema | - | Done |\n| 2 | Storage | 1 | ${state} |\n`;
  for (const rest of ['- [ ] Add the queue', '1. [ ] Queue', '- [ ] **1. Queue**', '| ID | Task | Status |\n|--|--|--|\n| 1 | Queue | Not started |', '| Task | Status |\n|--|--|\n| Queue | under way |']) {
    assert.deepEqual(whole(`# A\n${linked('Done')}\n## Remaining\n${rest}\n`), [2, 2, false], rest);
    assert.deepEqual(whole(`# A\n${linked('In progress')}\n## Remaining\n${rest}\n`), [1, 2, true], rest);
  }
  for (const rest of ['- [x] Checked by us', '- [x] **3. Read**', '- [ ] **2. Storage**', '| Task | Status |\n|--|--|\n| Queue | Done |\n| Storage | open |']) assert.deepEqual(whole(`# A\n${linked('Done')}\n## Also\n${rest}\n`), [2, 2, true], rest);
  // What is finished as well leaves nothing open.
  for (const rest of ['- [x] Tests pass', '1. [x] Tests pass', '| Task | Owner | Status |\n|--|--|--|\n| Queue | us | Done |']) assert.deepEqual(whole(`# A\n## Done so far\n${done}\n## Acceptance\n${rest}\n`), [2, 2, true], rest);
  assert.deepEqual(whole('# A\n- [x] **1. Store**\n- [x] **2. Queue**\n\n## Acceptance criteria\n- [x] Tests pass\n\n| ID | Task | Status |\n|--|--|--|\n| 1 | Store | Done |\n'), [2, 2, true]);
  assert.deepEqual(whole('# A\n- [x] **1. Store**\n- [x] **2. Queue**\n\n## Acceptance criteria\n- [ ] Tests pass\n'), [2, 2, false]);
  // A table that names the known tasks by their numbers only is about them.
  for (const rest of ['| Task | Depends on | Reason |\n|--|--|--|\n| 1 | - | |\n| 2 | 1 | token |', '| Task | Reviewer | Status |\n|--|--|--|\n| Task 1 | us | Approved |\n| #2 | us | Open |', '| Task | Reviewer | Status |\n|--|--|--|\n| Task 1: Schema | us | Open |', '- [-] Dropped']) assert.deepEqual(whole(`# A\n${linked('Done')}\n## Also\n${rest}\n`), [2, 2, true], rest);
  // Blocked is not finished.
  for (const rest of ['- [~] Export', '1. [~] Export', '| ID | Task | Status |\n|--|--|--|\n| 3 | Export | Blocked |']) for (const tasks of [done, linked('Done')]) assert.deepEqual(whole(`# A\n## Done so far\n${tasks}\n## Remaining\n${rest}\n`), [2, 2, false], rest);
  assert.deepEqual(whole(`# A\n## Done so far\n${linked('Done')}\n## Remaining\n- [~] **3. Export**\n`), [2, 2, false]);
  // Two ids are two tasks, whatever their titles; one id, or a title where only one of the two has an id, is the same.
  const units = (...rows: string[]) => `# A\n## Units\n| Unit | Outcome | Status |\n|--|--|--|\n| U1 | Tests | Done |\n\n## More\n| Unit | Outcome | Owner | Status |\n|--|--|--|--|\n${rows.join('\n')}\n`;
  assert.deepEqual([whole(units('| U2 | Tests | us | Open |')), whole(units('| U1 | Tests again | us | Open |')), whole(units('| U2 | Tests | us | Done |'))].map(([, , complete]) => complete), [false, true, true]);
  // A table of something else, or of what the known tasks run on, takes nothing away.
  assert.deepEqual(whole(`# A\n## Work\n${done}\n## Setup\n| Task | Requires |\n|--|--|\n| Schema | Node 22 |\n| Storage | none |\n`), [2, 2, true]);
  assert.deepEqual(whole(`# A\n## Work\n${done}\n## Risks\n| ID | Risk | Status |\n|--|--|--|\n| 1 | a | open |\n`), [2, 2, true]);
  assert.deepEqual(whole(`# A\n## Work\n${done}\n## Setup\n| Component | Requires | Status |\n|--|--|--|\n| Service | Node 22 | ready |\n`), [2, 2, true]);
  assert.deepEqual(whole('# A\n- [x] **1. Read**\n\n## Units\n| Unit | Outcome | Status |\n|--|--|--|\n| U1 | Store | open |\n'), [1, 1, false]);
});

/** A Deepwork file as its pass and the titles of its items. Whatever it says, no item of it is ever done. */
const deepwork = (text: string) => {
  const plan = readSlimProgress(text);
  assert.deepEqual([plan.counts.done, plan.counts.stopped, plan.counts.unknown], [0, 0, plan.counts.total]);
  for (const item of plan.items) assert.deepEqual([item.kind, item.state, item.evidence, item.waits, item.steps, item.parallel, item.group], ['task', 'unknown', 'none', [], [], false, null]);
  return { pass: plan.pass!, items: plan.items.map(item => item.label === null ? item.title : `${item.label} | ${item.title}`), details: plan.items.map(item => item.details), goal: plan.goal, keys: plan.items.map(item => item.key) };
};

test('Deepwork: a page of prose names its passes and the next step; which of two passes is current is not guessed', () => {
  const read = deepwork('status: active\nPass 1: Sketch — a thin path from end to end.\nPass 2: Structure — every flow keeps real data.\nNext: run the gate of the pass.\nKnown issues: the import is slow.\n');
  assert.deepEqual(read.pass, { name: null, goal: null, next: 'run the gate of the pass.' });
  assert.deepEqual(read.items, ['Pass 1 | Sketch', 'Pass 2 | Structure'], 'without lanes the passes are the items');
  assert.deepEqual(read.details[0], [{ name: 'Pass', text: 'Pass 1: Sketch — a thin path from end to end.' }]);
  // One pass alone is no picture, but it is the one the file is about.
  const one = deepwork('status: active\nPass 2: Structure\nPass goal: every flow keeps real data\nNext step: look at the import\n  and at the export\n');
  assert.deepEqual([one.pass, one.items], [{ name: 'Pass 2: Structure', goal: 'every flow keeps real data', next: 'look at the import and at the export' }, []]);
  assert.deepEqual(deepwork('Just some notes.\n').pass, { name: null, goal: null, next: null });
  const passes = deepwork('Pass 1: Store albums and\ntheir links\nPass 2: Share albums\n');
  assert.deepEqual([passes.items, passes.details[0]], [['Pass 1 | Store albums and their links', 'Pass 2 | Share albums'], [{ name: 'Pass', text: 'Pass 1: Store albums and their links' }]], 'a title takes the line that it goes on in');
});

test('Deepwork: the pass that is stated comes first, then the one the status names', () => {
  const two = 'Pass 1: Sketch\nPass 2: Structure\nPass 1 goal: a thin path\nPass 2 goal: real data\n';
  assert.deepEqual(deepwork(`status: active, pass 2 of 3\n${two}`).pass, { name: 'Pass 2: Structure', goal: 'real data', next: null });
  assert.deepEqual(deepwork(`status: pass 1 accepted, pass 2 running\n${two}`).pass, { name: null, goal: null, next: null }, 'a status that names two says nothing');
  assert.deepEqual(deepwork(`status: active, pass 2\nCurrent pass: 1\n${two}`).pass, { name: 'Pass 1: Sketch', goal: 'a thin path', next: null });
  assert.equal(deepwork('Current pass: Structure and names\nCurrent pass: Another\n').pass.name, 'Structure and names', 'the first value counts');
  assert.equal(deepwork('This text ends with the word\npass: — and goes on\n').pass.name, null, 'a wrapped sentence is no field');
  assert.equal(deepwork('status: active, pass 3\n').pass.name, 'Pass 3');
  // What constraints, decisions and known issues say of a pass is not where it is named.
  assert.deepEqual(deepwork('Pass 2: Structure\n\n## Known issues\n1. Pass 1 left the import slow\n2. Lane A: the old one\n\nDecisions:\n- Pass 3 waits for a person\n').pass.name, 'Pass 2: Structure');
});

test('Deepwork: headings hold values, a goal belongs to the pass it stands under, and a box or a word of success changes nothing', () => {
  const read = deepwork(`# Photo albums

## Goal
Albums for everyone

## Pass 1 — Sketch
Goal: a thin path
### Lanes
- [x] Old lane: accepted

## Pass 2 — Structure
Goal: real data in every flow

### Lanes
- [x] Lane A (@fixer): API — done, accepted, 42 tests pass
- [ ] Lane B (@designer): Settings
  scope: src/ui
  status: running

## Current pass
Pass 2

## Next step
Look at both lanes.

## References
- docs/architecture.md
`);
  assert.deepEqual([read.goal, read.pass], ['Albums for everyone', { name: 'Pass 2 — Structure', goal: 'real data in every flow', next: 'Look at both lanes.' }]);
  assert.deepEqual(read.items, ['Lane A (@fixer): API', 'Lane B (@designer): Settings'], 'a lane of a pass that is not the current one is left out');
  assert.deepEqual(read.details[1], [{ name: 'Lanes', text: 'Lane B (@designer): Settings; scope: src/ui; status: running' }]);
});

test('Deepwork: lanes stand below their label, on lines of their own, or on one line', () => {
  const below = deepwork('Running lanes (one line each):\n- **@fixer API wiring**: src/api (running)\n- @designer: Settings screen, running\n\nnot a lane\nReferences:\n- docs/a.md\n');
  assert.deepEqual([below.items, below.details[0]], [['@fixer API wiring', '@designer: Settings screen'], [{ name: 'Running lanes', text: '@fixer API wiring: src/api (running)' }]]);
  assert.deepEqual(deepwork('Lanes:\nImport of old albums\nExport, 3 of 5 files\nNext: a gate\n').items, ['Import of old albums', 'Export']);
  assert.deepEqual(deepwork('Lanes:\nThree are open:\n- Import\n- Export\nThey meet at the gate.\n').items, ['Import', 'Export'], 'the sentences around the list are none');
  assert.deepEqual(deepwork('status: active\nLane A: Import, done\n- Lane 1 (@fixer): Export (3/5)\nLane changes: none\n').items, ['Lane A: Import', 'Lane 1 (@fixer): Export']);
  assert.deepEqual(deepwork('Lanes: import of old albums, with names (@fixer); settings (@designer, running)\n').items, ['import of old albums, with names (@fixer)', 'settings (@designer)'], 'only a semicolon separates');
  assert.deepEqual(deepwork('Lanes:\n- Import\n\nLane A: Export\n').items, ['Import'], 'the first form that is there counts');
  assert.deepEqual(deepwork('Lanes:\n| Lane | Scope |\n|--|--|\n| A | src |\n').items, [], 'no tables');
  for (const none of ['Running lanes: none', 'Lanes: n/a', 'Active lanes:\n- none, waiting for the gate', '## Lanes\n\nNo running lanes.', 'Lanes: none\nLane A: the last one, accepted', 'Lanes: 2']) assert.deepEqual(deepwork(`Pass 1: Sketch\n${none}\n`).items, [], none);
});

test('Deepwork: a lane keeps its key while only its state is written anew', () => {
  const keys = (states: string[]) => states.map(state => deepwork(state).keys.join());
  for (const forms of [
    ['running', 'running now', 'in review now', 'done, accepted', 'in review', '(running)', '(done, 42 tests pass)', '— accepted', ''].map(state => `Lanes:\n- [${state === 'done, accepted' ? 'x' : ' '}] Lane A (@fixer): Import of albums ${state}\n  scope: ${state || 'src'}\n`),
    ['running', 'done: 3 files', 'not started yet', 'is still running'].map(state => `Lanes:\n- @fixer Import — ${state}\n`),
    ['Pass 1: Sketch\nPass 2: Structure', 'Pass 1: Sketch — accepted\nPass 2: Structure (running)'],
  ]) assert.equal(new Set(keys(forms)).size, 1, JSON.stringify(forms.map(form => deepwork(form).items)));
  assert.notEqual(...keys(['Lanes:\n- Import: running', 'Lanes:\n- Export: running']) as [string, string]);
  assert.deepEqual(deepwork('Lanes:\n- Import running now\n- Import it all\n').items, ['Import', 'Import it all'], 'without a state before it, such a word is the name\u2019s');
});

test('Deepwork: a status between two passes, or of one that is over, does not say which is current', () => {
  const two = 'Pass 1: Sketch\nPass 2: Structure\n### Pass 2 lanes\n- Import\n';
  for (const status of ['between pass 1 and 2', 'pass 1-2', 'pass 1 → 2', 'active — pass 1 accepted', 'pass 1 is complete, committed', 'active after pass 1']) {
    const read = deepwork(`status: ${status}\n${two}`);
    assert.deepEqual([read.pass.name, read.items], [null, ['Import']], status);
  }
  for (const status of ['pass 2/3', 'pass 2 (running)', 'pass 2 — 3 lanes running', 'pass 2, 1 of 2 lanes accepted']) assert.equal(deepwork(`status: ${status}\n${two}`).pass.name, 'Pass 2: Structure', status);
  assert.equal(deepwork('status: pass 1 done\nPass 1: Sketch\n').pass.name, 'Pass 1: Sketch', 'the only one there is');
  assert.equal(deepwork('Current pass: none\nPass 1: Sketch\n').pass.name, null, 'the file says that there is none');
});

test('Deepwork: a next step, goal or pass that is broken at the end of a line is read on, and only where nothing else is likely', () => {
  const next = (text: string) => deepwork(text).pass.next;
  assert.equal(next('**Next step:** Accept lane B, then run the whole suite\nand ask for a review before going on.\n'), 'Accept lane B, then run the whole suite and ask for a review before going on.');
  assert.equal(next('## Next step\n\nAccept lane B, then run the\nwhole suite (on both\nsystems) and end the pass.\n\nmore text'), 'Accept lane B, then run the whole suite (on both systems) and end the pass.');
  assert.equal(next('Next steps:\n- Accept lane B, then run the\nwhole suite\n- Ship\n'), 'Accept lane B, then run the whole suite');
  assert.equal(next('Next: accept the importer after its fixtures pass on every system\ntogether'), 'accept the importer after its fixtures pass on every system together', 'a line that was full');
  const both = deepwork('Goal: Albums that can be shared with\neveryone\nPass 2: Store the albums and\ntheir links\nPass goal: No album is lost when the\nlink ends\nNext: Ship\n');
  assert.deepEqual([both.goal, both.pass], ['Albums that can be shared with everyone', { name: 'Pass 2: Store the albums and their links', goal: 'No album is lost when the link ends', next: 'Ship' }]);
  // Every line is a statement of its own.
  for (const after of ['Run the suite', 'owner: me', 'and the owner: me', 'tests are green', '- and then more', '1. and then', '| and | then |', '## and then', '[ ] and then', 'lane A is done', 'pass 1 was accepted', 'lane B: import', 'blocked - by review', '`and` is a word', '@oracle reviews', '\nand then more', 'status: open', 'risks: none'])
    assert.equal(next(`Next: Accept lane B\n${after}\n`), 'Accept lane B', after);
  for (const end of ['.', ':', '!', '?', '.)', '.**', '…']) assert.equal(next(`Next: Accept lane B, then run the whole suite on both${end}\nand then more\n`)!.includes('and then'), false, end);
  // What is joined is not read again as something else, and the lines after it are as before.
  const page = deepwork('Status: open\nPass 1: Store\nNext: Accept lane B and then\nrun the suite\nLanes:\n- Import\n- Export\n');
  assert.deepEqual([page.pass.next, page.items], ['Accept lane B and then run the suite', ['Import', 'Export']]);
});

test('Deepwork: the points of notes are neither fields nor passes nor lanes of the plan', () => {
  const noted = deepwork('## Known issues\n- Current pass: 9\n- Next step: repair the old export\n- Goal: none of ours\n\n## Pass 1\n## Pass 2\n');
  assert.deepEqual([noted.goal, noted.pass], [null, { name: null, goal: null, next: null }]);
  const label = deepwork('Pass 2: Structure\nDecisions:\n- Next step: ask first\n  Lane A: old\nNext step: run the gate\n');
  assert.deepEqual([label.pass, label.items], [{ name: 'Pass 2: Structure', goal: null, next: 'run the gate' }, []]);
  // Where every field is a point of one list, the next point is not the note's own.
  assert.deepEqual(deepwork('- Constraints: offline only\n  - Next step: not this\n- Current pass: 2\n- Next step: run the gate\n').pass, { name: 'Pass 2', goal: null, next: 'run the gate' });
  assert.deepEqual(deepwork('## Decisions\n- one\nLanes:\n- Import\n').items, ['Import'], 'a label of the plan ends them');
  for (const notes of ['Decisions:\n\n- Next step: ask first\n', '- Decisions: none\n\n  - Next step: ask first\n', 'Decisions:\n- one\n\n- Next step: ask first\n']) assert.equal(deepwork(`${notes}\nPass 2: Structure\n`).pass.next, null, notes);
  assert.equal(deepwork('Decisions: none\n\n- Next step: run the gate\n').pass.next, 'run the gate', 'a list after a note that is complete is another one');
});

test('Deepwork: a long line of lanes loses none of them', () => {
  assert.deepEqual(deepwork(`Lanes: Import: ${'word '.repeat(1000)}; Export\n`).items, ['Import', 'Export']);
  const many = readSlimProgress(`Lanes: ${Array.from({ length: 3000 }, (_, n) => `Import ${n}`).join('; ')}\n`);
  assert.deepEqual([many.items.length, many.counts.total, many.complete], [1000, 3000, false]);
  // However they are spread, no more than four times the limit are kept, and the reading says that it is not whole.
  for (const spread of [`Lanes: ${Array.from({ length: 900 }, (_, n) => `a${n}x`).join(';')}\n`.repeat(20), `Lanes:\n${Array.from({ length: 18_000 }, (_, n) => `- a${n}x`).join('\n')}\n`]) {
    const kept = readSlimProgress(spread);
    assert.deepEqual([kept.items.length, kept.counts.total, kept.complete], [1000, 4000, false]);
  }
});

test('Deepwork: a status that a pass is over makes it no current one, however it is put', () => {
  const two = 'Pass 1: Sketch\nPass 2: Structure\n';
  for (const over of ['is now completed', 'has now been completed', 'is already done', 'was accepted', 'is all done']) assert.equal(deepwork(`status: pass 1 ${over}\n${two}`).pass.name, null, over);
  for (const on of ['is now running', 'is not yet completed', 'has now started']) assert.equal(deepwork(`status: pass 1 ${on}\n${two}`).pass.name, 'Pass 1: Sketch', on);
});

test('Deepwork: a number beside the label says which pass is the current one', () => {
  const two = '\n## Pass 1: Sketch\nGoal: a path\nLanes:\n- Import\n\n## Pass 2: Structure\nGoal: real data\nLanes:\n- Export\n';
  for (const label of ['Current pass (2 of 3): Structure', 'Current pass (pass 2): Structure', 'Current pass (2/3) - Structure', '**Current pass (2)**: Structure']) {
    const { pass, items } = deepwork(`${label}\n${two}`);
    assert.deepEqual([pass.name, pass.goal, items], ['Structure', 'real data', ['Export']], label);
  }
  // Words beside the label that are no such number, and a second pass, leave it open.
  for (const label of ['Current pass (2 lanes): Structure', 'Current pass (2 of 3): Pass 1']) assert.deepEqual(deepwork(`${label}\n${two}`).items, ['Import', 'Export'], label);
});

test('Deepwork: a ticked step is skipped, whatever it begins with', () => {
  for (const ticked of ['- [x] Next step: check the albums', '- [x] Goal: check the albums', '- ~~Next: check the albums~~']) assert.deepEqual(deepwork(`## Next steps\n${ticked}\n- [ ] Run the gate\n`).pass, { name: null, goal: null, next: 'Run the gate' }, ticked);
});

test('Deepwork: while the current pass is unknown, each pass tells of its own lanes', () => {
  assert.deepEqual(deepwork('## Pass 1: Sketch\nLanes: none\n## Pass 2: Structure\n### Lane A: Export\n').items, ['Lane A: Export']);
  assert.deepEqual(deepwork('## Pass 1: Sketch\nLanes:\n- Import\n\n## Pass 2: Structure\n### Lane A: Export\n').items, ['Import', 'Lane A: Export'], 'each in its own form');
  assert.deepEqual(deepwork('Lanes: none\n\n## Pass 1: Sketch\n## Pass 2: Structure\n### Lane A: Export\n').items, ['Pass 1 | Sketch', 'Pass 2 | Structure'], 'what is said of the plan holds for all');
});

test('Deepwork: a state of several words is no part of a name', () => {
  for (const state of ['done and accepted', 'done, reviewed and accepted', 'in review and on hold', 'done & merged', 'done/accepted', 'blocked/in review', 'now running and not yet accepted']) assert.deepEqual(deepwork(`Lanes:\n- Lane A: Import ${state}\n- Export ${state}\n`).items, ['Lane A: Import', 'Export'], state);
  assert.deepEqual(deepwork('Lanes:\n- Search and import running\n- Import/export running\n').items, ['Search and import', 'Import/export']);
});

test('Deepwork: words that there are no lanes are no lane', () => {
  for (const none of ['None right now.', 'none at the moment', 'None in flight', '(none)', '_none_', 'No lanes are running', 'nothing running right now', 'None — waiting for the gate', 'All three lanes accepted.', 'all accepted'])
    for (const text of [`Running lanes: ${none}`, `Running lanes:\n- ${none}`, `## Running lanes\n\n${none}`]) assert.deepEqual(deepwork(`${text}\n`).items, [], text);
  assert.deepEqual(deepwork('Lanes:\n- Non-blocking import: running\n- Nothing jumps while saving\n').items, ['Non-blocking import', 'Nothing jumps while saving']);
});

test('Deepwork: a list with blank lines between its items is read whole, and what stands below a lane is the lane\u2019s own', () => {
  assert.deepEqual(deepwork('Lanes:\n- Import\n- Export\n\n- Names\nNext: gate\n').items, ['Import', 'Export', 'Names'], 'wherever the first blank line is');
  const point = deepwork('- Lane A: Import\n\n  Next step: add import tests\n\n- Lane B: Export\n\nNext step: run the pass gate\n');
  assert.deepEqual([point.items, point.details[0]![0]!.text, point.pass.next], [['Lane A: Import', 'Lane B: Export'], 'Lane A: Import; Next step: add import tests', 'run the pass gate']);
  assert.deepEqual(deepwork('- Goal: Albums\n\n  for everyone\n- Next step: a\n\n  b\n\nc\n').pass.next, 'a b', 'the same holds for a field');
  assert.deepEqual(deepwork('Lane A: Import\n\n  Next step: run the gate\n').pass.next, 'run the gate', 'but not for a line that is no point');
  const loose = deepwork('## Running lanes\n\n- Import: running\n\n  scope: src/import\n  next: more tests\n\n- Export\n\n- Names\n\nNext: the gate\n- not a lane\n');
  assert.deepEqual([loose.items, loose.pass.next, loose.details[0]![0]!.text], [['Import', 'Export', 'Names'], 'the gate', 'Import: running; scope: src/import; next: more tests']);
  const heads = deepwork('status: active, pass 2\n## Lanes\n### Lane A: Import\nGoal: old albums\nNext: more tests\n\nCurrent pass: 9\n### Lane B: Export\nStatus: done\n## Next step\nRun the gate\n## Goal\nAlbums for everyone\n');
  assert.deepEqual([heads.items, heads.goal, heads.pass], [['Lane A: Import', 'Lane B: Export'], 'Albums for everyone', { name: 'Pass 2', goal: null, next: 'Run the gate' }]);
  assert.equal(heads.details[0]![0]!.text, 'Lane A: Import; Goal: old albums; Next: more tests; Current pass: 9');
  // The label may name the pass: that is no name of the pass, and the lanes of another one are left out.
  const named = deepwork('Current pass: 2\nPass 1 lanes:\n- Old\nPass 2 running lanes:\n- Import\n');
  assert.deepEqual([named.pass.name, named.items], ['Pass 2', ['Import']]);
});

test('Deepwork: what stands below a point ends with it', () => {
  // The lanes of one pass end where the next pass begins, however deep their list stood.
  for (const lanes of [['Lanes:', '  - '], ['Lanes:', '- '], ['- Lanes:', '  - ']]) for (const blank of ['', '\n']) {
    const own = (name: string) => `  ${lanes[0]}\n${blank}  ${lanes[1]}${name}\n${blank}`, read = deepwork(`Current pass: 2\n- Pass 1: Sketch\n${own('Import')}- Pass 2: Structure\n${own('Export')}`);
    assert.deepEqual([read.pass.name, read.items], ['Pass 2: Structure', ['Export']], JSON.stringify([lanes, blank]));
  }
  assert.deepEqual(deepwork('- Lanes:\n  - Import\n  - Export\n- Outcome: open\n').items, ['Import', 'Export'], 'a point beside the label is no lane');
  assert.deepEqual(deepwork('Lanes:\n- Import\n- Export\n\n1. Run the gate\n2. Merge\n').items, ['Import', 'Export'], 'a numbered list is another list');
  assert.deepEqual(deepwork('Lanes:\n- Import\nFinished work:\n- Names\n').items, ['Import'], 'so is one below another label');
  // What a point says of itself is not said of the plan.
  assert.equal(deepwork('- Album import\n  - Next step: write tests\n- Next step: run the gate\n').pass.next, 'run the gate');
  assert.deepEqual(deepwork('- Current pass: Pass 2: Structure\n  - Goal: real data\n- Goal: Albums for everyone\n').goal, 'Albums for everyone');
  assert.equal(deepwork('- Progress\n  - Current pass: 2\n\n## Pass 1: Sketch\n').pass.name, null, 'but it tells that the only pass is not known to be the current one');
});

test('Deepwork: the value of the current pass is no pass of its own, wherever it stands', () => {
  const heads = '## Pass 1: Sketch\n## Pass 2: Structure\n', right = deepwork(`Current pass: 2\n\n${heads}`);
  assert.deepEqual([right.pass.name, right.items], ['Pass 2: Structure', ['Pass 1 | Sketch', 'Pass 2 | Structure']]);
  for (const label of ['## Current pass', 'Current pass:', '**Current pass**']) for (const value of ['Pass 2', '2', '**Pass 2**', '- Pass 2', 'Pass 2: Structure']) {
    const read = deepwork(`${label}\n${value}\n\n${heads}`);
    assert.deepEqual([read.pass.name, read.items, read.keys], ['Pass 2: Structure', right.items, right.keys], `${label} ${value}`);
  }
  assert.deepEqual(deepwork(`## Current pass\n### Pass 2\n\n${heads}`).keys, right.keys);
  // Where nothing else names it, what stands below the value is still read.
  const alone = deepwork('## Current pass\nPass 2: Structure\nGoal: real data\n- Lane A: Import\n\n## Goal\nAlbums for everyone\n');
  assert.deepEqual([alone.pass, alone.items, alone.goal], [{ name: 'Pass 2: Structure', goal: 'real data', next: null }, ['Lane A: Import'], 'Albums for everyone']);
});

test('Deepwork: the next step is the first that is still to be done, and its list names no lanes or passes', () => {
  assert.equal(deepwork('## Next steps\n- [x] Run the gate\n- [ ] Merge the lanes\n').pass.next, 'Merge the lanes');
  assert.equal(deepwork('## Next steps\n- [x] Run the gate\n').pass.next, null);
  for (const steps of ['Next steps:\n- Run the gate\n- Lane C: start the names\n- Pass 3: Polish\n', '- Next step: Run the gate\n  - Lane A: review it\n  - Pass 3: Polish\n', '## Next step\nRun the gate\n\nLane A: read its tests\n']) {
    const read = deepwork(`Pass 2: Structure\n\n${steps}`);
    assert.deepEqual([read.pass.name, read.pass.next, read.items], ['Pass 2: Structure', 'Run the gate', []], steps);
  }
  assert.equal(deepwork('Next step:\n\nVerification:\n- unit tests\n').pass.next, null, 'another label is no value');
  assert.deepEqual(deepwork('Next steps:\n- Run the gate\n\nLane A: Import\n').items, ['Lane A: Import'], 'a line after the list is not in it');
});

test('Deepwork: notes stay notes under every name and in every form', () => {
  const below = '- Next step: ask first\n- Lane A: the old one\n- Current pass: 7\n';
  for (const name of ['Constraints/decisions', 'Known issues / blockers', 'Decisions and constraints', 'Key decisions', 'Open questions', 'Risks', 'Pass 2 decisions', 'Notes'])
    for (const label of [`${name}:`, `**${name}:**`, `__${name}__:`, `## ${name}`, `**${name}**`]) {
      const read = deepwork(`Pass 2: Structure\n\n${label}\n${below}`);
      assert.deepEqual([read.pass, read.items], [{ name: 'Pass 2: Structure', goal: null, next: null }, []], label);
    }
  // A paragraph or a heading below them is theirs too; a label of the plan beside them is not.
  for (const notes of ['## Known issues\n\nLane A: the import is slow\n', 'Known issues:\nLane A: the import is slow\n', '## Decisions\n### Lane Z: the old import\nIt was dropped.\n### Pass 1: Sketch\n- Next step: ask\n']) {
    const read = deepwork(`Current pass: 2\n\n${notes}\nNext step: run the gate\n`);
    assert.deepEqual([read.pass, read.items], [{ name: 'Pass 2', goal: null, next: 'run the gate' }, []], notes);
  }
  assert.equal(deepwork('Decisions: keep the names\n\n  - Next step: ask first\n').pass.next, null);
  const other = deepwork('Current pass: 1\n\n## Next pass\nGoal: real data\nLanes: Names; Dates\nNext step: draw\n\n## History\nNext step: sketch\n');
  assert.deepEqual([other.pass, other.items], [{ name: 'Pass 1', goal: null, next: null }, []], 'another time is not now');
  assert.deepEqual(deepwork('# Release notes\n\nLanes: Import; Export\n').items, ['Import', 'Export'], 'the title is no label');
});

test('Deepwork: a sentence or a count beside the lanes is no lane, and a lane after it is not lost', () => {
  for (const text of ['## Lanes\n\nTwo run since this morning.\n\n- Import\n- Export\n', '## Lanes\nBoth run now\n- Import\n- Export\n', 'Lanes: both running\n- Import\n- Export\n', '- Lanes: 2 running\n  - Import\n  - Export\n', 'Lanes:\n- Import\nand its names\n- Export\n', 'Lanes: Import; Export\n', 'Lanes: Import;\n  Export\n', 'Lanes:\n\n- Running:\n\n  - Import\n\n- Waiting:\n\n  - Export\n'])
    assert.deepEqual(deepwork(text).items, ['Import', 'Export'], text);
  for (const none of ['3 of 5 done', '2/3 accepted', 'two running', '2 lanes running', 'waiting for the gate', 'TBD']) assert.deepEqual(deepwork(`Lanes: ${none}\n`).items, [], none);
  assert.deepEqual(deepwork('## Lanes\n\nThey all wait for the gate.\n').items, []);
  assert.deepEqual(deepwork('Lanes:\nImport\nExport\n**Next step**\nRun the gate\n').items, ['Import', 'Export']);
  assert.deepEqual(deepwork('Lanes: Import; Export of\n  albums; Names\n').items, ['Import', 'Export of albums', 'Names']);
  // A list after a paragraph may go on with the lanes or not: it is left out, and the reading does not count as whole.
  const unsure = readSlimProgress('## Lanes\n\n- Import\n\nBoth wait.\n\n- Export\n');
  assert.deepEqual([unsure.items.map(item => item.title), unsure.complete], [['Import'], false]);
});

test('Deepwork: lanes with a letter are each read once', () => {
  for (const label of ['Lanes:\n', '## Lanes\n\n', '']) assert.deepEqual(deepwork(`${label}Lane A: Import\n\nLane B: Export\n\nNext step: run\n`).items, ['Lane A: Import', 'Lane B: Export'], label);
  assert.deepEqual(deepwork('\u2705 Lane A: Import\nLane B: Export\n').items, ['Lane A: Import', 'Lane B: Export'], 'a sign before it');
  assert.deepEqual(deepwork('Lane A: Import\nLane B: Export\n\n## Log\n- Lane A: started at noon\n- Lane A: 12 tests pass\n').items, ['Lane A: Import', 'Lane B: Export'], 'told of again');
  const heads = deepwork('### Lane A\nNext step: write tests\n### Lane B (@fixer)\nGoal: its own\n');
  assert.deepEqual([heads.items, heads.pass.next, heads.goal], [['Lane A', 'Lane B (@fixer)'], null, null], 'a heading may be the name alone');
});

test('Deepwork: a field that each pass or lane repeats is its own', () => {
  const passes = 'Pass 1: Sketch\nGoal: a thin path\nNext step: none left\nLanes: Old\n\nPass 2: Structure\nGoal: real data\nNext step: run the gate\nLanes: New\n';
  const read = deepwork(`Status: pass 2\n${passes}`);
  assert.deepEqual([read.pass, read.items], [{ name: 'Pass 2: Structure', goal: 'real data', next: 'run the gate' }, ['New']]);
  assert.deepEqual(deepwork(passes).pass, { name: null, goal: null, next: null }, 'and which pass is current is not guessed');
  assert.equal(deepwork('Lane A: Import\nNext step: write tests\n\nLane B: Export\nNext step: draw\n').pass.next, null);
  assert.equal(deepwork('## Import\nNext step: write tests\n\n## Export\nNext step: draw\n').pass.next, null);
  assert.equal(deepwork('Pass 1: Sketch\nLane A: Import\nNext step: run the gate\n').pass.next, 'run the gate', 'one alone is the plan\u2019s');
  assert.deepEqual(deepwork('Current pass: 2\nLanes (pass 1):\n- Old\n\nLanes (pass 2):\n- New\n').items, ['New']);
});

test('Deepwork: a pass that is over, only spoken of, or said in another way is not taken for the current one', () => {
  const two = 'Pass 1: Sketch\nPass 2: Structure\n';
  for (const status of ['completed pass 1', 'done with pass 1', 'waiting before pass 1', 'pass 1 (Sketch) accepted', 'pass 1 \u2705', 'passes 1 and 2 accepted']) assert.equal(deepwork(`status: ${status}\n${two}`).pass.name, null, status);
  assert.equal(deepwork(`status: pass 2 (Structure) running\n${two}`).pass.name, 'Pass 2: Structure');
  assert.equal(deepwork('The gate of\npass 2 waits for a person.\n').pass.name, null, 'a wrapped sentence names no pass');
  assert.equal(deepwork('## Pass 1: Sketch\n\nPass 2 has begun.\n').pass.name, null);
  assert.deepEqual(deepwork('- Pass 1: Sketch\n- \u{1f504} Pass 2: Structure\n').items, ['Pass 1 | Sketch', 'Pass 2 | Structure']);
  for (const [said, name] of [['Current pass (2 of 3): Structure', 'Structure'], ['## Current pass \u2014 Pass 2: Structure', 'Pass 2: Structure'], ['current_pass: 2', 'Pass 2']]) assert.equal(deepwork(`${said}\n\n## Pass 1: Sketch\n`).pass.name, name, said);
  const both = deepwork(`Current pass: pass 1 accepted, pass 2 starting\n${two}Pass 1 goal: a thin path\n`);
  assert.deepEqual(both.pass, { name: 'pass 1 accepted, pass 2 starting', goal: null, next: null }, 'the words are the file\u2019s; whose goal it is stays open');
});

test('Deepwork: a lane that is a line of text keeps the list and the text below it', () => {
  const own = (n: number) => `- Scope: src/${n}\n- Next step: write test ${n}\n`;
  for (const name of [(n: string) => `**${n}** (@fixer)`, (n: string) => `**${n}** \u2014 running`, (n: string) => `${n} (@fixer): running`, (n: string) => `Lane ${n[0]}: ${n}`, (n: string) => `**Lane ${n[0]}: ${n}**`]) for (const label of ['## Lanes\n\n', 'Lanes:\n', '**Lanes:**\n\n']) for (const blank of ['', '\n']) {
    const text = `Current pass: 2\n\n${label}${name('Import')}\n${blank}${own(1)}\n${name('Export')}\n${blank}${own(2)}`, read = deepwork(`${text}\n## Next step\nRun the gate\n`);
    assert.deepEqual([read.items.map(item => /Import|Export/.exec(item)?.[0]), read.pass.next], [['Import', 'Export'], 'Run the gate'], text);
    assert.equal(deepwork(text).pass.next, null, 'the step of a lane is not the plan\u2019s');
  }
  assert.deepEqual(deepwork('Lane A: Import\n- Next step: write tests\n\nNext step: run the gate\n').pass.next, 'run the gate', 'without a label too');
  const told = deepwork('## Lanes\n\n**Import** (@fixer)\n\nIt reads the old format.\nNext step: write tests\n\n**Export** (@fixer)\n\nNext step: draw\n');
  assert.deepEqual([told.items, told.pass.next], [['Import (@fixer)', 'Export (@fixer)'], null]);
  assert.deepEqual(deepwork('Lanes:\nLane A: Import\nLane B: Export\nBoth wait for the gate.\n').items, ['Lane A: Import', 'Lane B: Export'], 'a sentence after them is none');
  assert.deepEqual(deepwork('## Lanes\nLane A: Import\n- Lane B: Export\n').items, ['Lane A: Import', 'Lane B: Export'], 'nor is a lane lost before a point');
  // The same holds for the list directly below the line of a pass.
  assert.deepEqual(deepwork('Current pass: 3\n\nPass 2: Structure\n- Goal: real data\n- Next step: draw\nPass 3: Polish\n').pass, { name: 'Pass 3: Polish', goal: null, next: null });
});

test('Deepwork: lanes divided by their state are all read, and what may be more lanes is not passed over in silence', () => {
  for (const [running, done] of [['Running:', 'Done:'], ['**Running**', '**Done**'], ['**In progress (1):**', '**Done:**'], ['### Running', '### Done, accepted']])
    for (const list of ['- ', '']) assert.deepEqual(deepwork(`## Lanes\n\n${running}\n${list}Import (@fixer)\n\n${done}\n${list}Export (@fixer)\n`).items, ['Import (@fixer)', 'Export (@fixer)'], running);
  const whole = (text: string) => { const plan = readSlimProgress(text); return [plan.items.map(item => item.title), plan.pass!.next, plan.complete]; };
  for (const other of ['Done:', 'Gate:', '### Finished']) assert.deepEqual(whole(`## Lanes\n- Import\n\n${other}\n- Export\n`), [['Import'], null, false], other);
  assert.deepEqual(whole('## Lanes\n\n### Import\nNext step: write tests\n\n### Export\n- Next step: draw\n'), [[], null, false], 'headings that are not understood');
  assert.deepEqual(whole('## Lanes\n### First\n- Lane A: Import\n### Second\n- Lane B: Export\n'), [['Lane A: Import', 'Lane B: Export'], null, true]);
  assert.deepEqual(whole('Lanes:\n- Lane A: Import\n\nLane B: Export\n'), [['Lane A: Import'], null, false], 'another letter is another lane');
  assert.deepEqual(whole('Lanes:\n- Import\n* * *\nNext step: draw\n'), [['Import'], 'draw', true], 'a line across the page is no lane');
});

test('Deepwork: one line of lanes keeps its names beside what is told of them', () => {
  assert.deepEqual(deepwork('Lanes: A - Import; B - Export\n\nGate:\n- Lane A: 12 tests pass\n').items, ['A - Import', 'B - Export']);
  assert.deepEqual(deepwork('Lanes: see below; two agents\nLane A: Import\nLane B: Export\n').items, ['Lane A: Import', 'Lane B: Export'], 'unless it only leads to them');
  assert.deepEqual(deepwork('Lanes: Import (names; dates); Export\n').items, ['Import (names, dates)', 'Export'], 'a semicolon in brackets separates none');
});

test('Deepwork: the form of a page does not change what it says', () => {
  const page = '# Albums\n\n**Status:** active\n\n**Current pass:**\n\n- Pass 2\n\n**Known issues:**\n\n- Lane Z: slow\n    - Next step: ask\n\n**Lanes:**\n\n- **Lane A:** Import\n\n    - next step: write tests\n\n- **Lane B:** Export\n\n**Pass 1:** Sketch\n**Pass 2:** Structure\n\n**Next step:** run the gate\n';
  const right = readSlimProgress(page);
  assert.deepEqual([right.pass, right.items.map(item => item.title)], [{ name: 'Pass 2: Structure', goal: null, next: 'run the gate' }, ['Lane A: Import', 'Lane B: Export']]);
  for (const [form, text] of Object.entries({ plain: page.replaceAll('**', ''), underscores: page.replaceAll('**', '__'), returns: page.replaceAll('\n', '\r\n'), tabs: page.replaceAll('    ', '\t'), stars: page.replaceAll('- ', '* '), dense: page.replace(/:\*\*\n\n/g, ':**\n').replace(/\n\n(?= *- )/g, '\n'), 'more blank lines': page.replaceAll('\n\n', '\n\n\n') }))
    assert.deepEqual(readSlimProgress(text), right, form);
});

test('Deepwork: what is kept of a file does not grow with its lines', () => {
  const size = PROJECT_PLAN_LIMITS.documentBytes, lines = (row: (n: number) => string) => { let text = ''; for (let n = 0; text.length < size; n++) text += row(n); return text; };
  const { push } = Array.prototype, { set } = Map.prototype;
  for (const [shape, text] of Object.entries({ 'next steps': lines(() => 'Next:a\n'), goals: lines(() => 'Goal:a\n'), statuses: lines(() => 'Status:\n'), 'goals of passes': lines(n => `Pass ${n % 1000} goal:a\n`), passes: lines(n => `Pass ${n % 1000}\n`), 'passes in passes': lines(n => n % 20 ? `${n % 2 ? `Pass ${(n * 7) % 1000}` : 'Goal:a'}\n` : `## Pass ${(n / 20) % 1000}\n`), points: lines(() => '- a\n'), 'deeper lines': `Next: a\n${lines(() => ' b\n')}`, lanes: lines(n => `Lanes: a${n}x;b\n`) })) {
    let most = 0;
    // Besides the lines themselves, which every reader has, nothing is gathered past the limit.
    Array.prototype.push = function (...added: unknown[]) { if (!(added[0] instanceof Object && 'heading' in added[0])) most = Math.max(most, this.length + added.length); return push.apply(this, added); };
    Map.prototype.set = function (key, value) { set.call(this, key, value); most = Math.max(most, this.size); return this; };
    let plan: PlanContent;
    try { plan = readSlimProgress(text); } finally { Array.prototype.push = push; Map.prototype.set = set; }
    assert.ok(most <= 4 * PROJECT_PLAN_LIMITS.itemsPerPlan, `${shape}: ${most} kept`);
    assert.ok([plan.pass!.name, plan.pass!.goal, plan.pass!.next, plan.goal].every(said => said === null || said.length <= 1024), shape);
  }
});

test('Deepwork: a finished run is known by the first line of its file alone', () => {
  for (const text of ['status: completed\nOutcome: shipped\n', '\n- **Status:** `completed`\n', 'Status: Completed, 2027-01-01\n', 'status: completed (all lanes accepted)\n']) assert.equal(isSlimFinished(text), true, text);
  for (const text of ['status: active\n', 'status: complete\n', 'status: completed pass 1, pass 2 is next\n', 'status: completed 3 of 5 lanes\n', 'status: completed except the export\n', 'status: completed, waiting for review\n', 'status: completed-with-issues\n', `status: completed${' '.repeat(190)}except the export\n`, 'Outcome: shipped\nstatus: completed\n', `${' '.repeat(200)}status: completed\n`]) assert.equal(isSlimFinished(text), false, text);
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

test('GSD: a plan that could not be finished is stopped, and one that another took over is not counted', () => {
  const plan = (id: string, more = '', status: string | null = null) => ({ id, text: `---\n${more}---\n`, summary: status === null ? null : { text: `---\nstatus: ${status}\n---\n` } });
  const phase = readGsdPhase([
    plan('01-01', '', 'complete'), plan('01-02', '', 'blocked  # no access'), plan('01-03', '', '"Halted"'),
    plan('01-04', 'status: superseded\n'), plan('01-05', 'status: Superseded # by 01-06\n', 'complete'), plan('01-06', 'depends_on: [01-04, "05", 01-01]\n'),
  ], null);
  assert.deepEqual(brief(phase), ['01-01 done 01-01', '01-02 stopped 01-02', '01-03 stopped 01-03', '01-06 open 01-06']);
  assert.deepEqual([phase.counts, phase.items[1]!.evidence], [{ total: 4, done: 1, stopped: 2, unknown: 0 }, 'summary']);
  assert.deepEqual(waits(phase), { '01-06': ['01-01', '?01-04', '?01-05'] });
});

test('GSD: a phase is a number, with a letter or the project’s code where it has them', () => {
  assert.deepEqual(['03-post-feed', 'CK-03-post-feed', '12A-hotfix', '12a', 'MY_APP2-02.1-x', '01-24-hour-clock'].map(gsdPhase), ['03', '03', '12A', '12a', '02.1', '01']);
  assert.deepEqual(['notes-2-x', 'Notes-2-x', 'archive', 'CK-notes', '12AB-x', 'CK.01-03-x', '_A-1'].map(gsdPhase), Array(7).fill(null));
  const roadmap = readGsdRoadmap(`# Roadmap
### Phase 1: Clock
- [ ] 01-01: Hands
### Phase 3: Post feed
### Phase 12: Later
### Phase 12A: Hotfix
- [ ] 12A-01-PLAN.md — Patch the login
### Phase 26 (Cluster B): Export
**Goal**: A file
### Phase CK-27: Import
### Phase 28 – Share
### Phase 29—Print
### Phase 2-01: Foundation
**Goal**: Not of phase 2
### Phase 30-31: Both
### Phase pre-32: Not a code
`);
  assert.deepEqual([...roadmap].map(([key, phase]) => [key, phase.title]), [['1', 'Phase 1: Clock'], ['3', 'Phase 3: Post feed'], ['12', 'Phase 12: Later'], ['12A', 'Phase 12A: Hotfix'], ['26', 'Phase 26: Export'], ['27', 'Phase 27: Import'], ['28', 'Phase 28: Share'], ['29', 'Phase 29: Print']]);
  assert.equal(roadmap.get('26')!.goal, 'A file');
  const title = (folder: string) => gsdRoadmapPhase(roadmap, folder)?.title ?? null;
  assert.deepEqual(['CK-03-post-feed', '12a-hotfix', '012A-hotfix', '01-24-hour-clock', '02-more'].map(title), ['Phase 3: Post feed', 'Phase 12A: Hotfix', 'Phase 12A: Hotfix', 'Phase 1: Clock', null]);
  assert.deepEqual(brief(readGsdPhase([{ id: '12a-01', text: '', summary: null }], gsdRoadmapPhase(roadmap, '12a-hotfix'))), ['12a-01 open Patch the login']);
  const current = (text: string, folder: string) => isGsdCurrent(readGsdCurrent(text), folder);
  assert.deepEqual([current('---\ncurrent_phase: "12A"\n---\n', '12a-hotfix'), current('Phase: 12A of 14 (Hotfix)\n', '12-later'), current('**Current Phase:** CK-03\n', 'CK-03-post-feed'), current('Phase: 3 of 14\n', '03-post-feed')], [true, false, true, true]);
  // `2-01` is phase 1 of milestone 2. It is not phase 2, and no later line is taken in its place.
  for (const text of ['---\ncurrent_phase: 2-01\n---\nPhase: 2 of 4\n', '---\ncurrent_phase: "GSD-02-01"\n---\n', 'Phase: 2-01 (Foundation)\n\n## Before\nPhase: 2 of 4\n', 'Phase: 2.1-01\n']) assert.equal(readGsdCurrent(text), null, text);
  assert.deepEqual(['Phase: 2-foundation\n', 'Phase: 2 - 24-hour clock\n', 'Phase: 12 — COMPLETE\n'].map(readGsdCurrent), ['2', '2', '12']);
  // The first number of these is a milestone. Which one is the phase is not said, so none is taken for it.
  for (const folder of ['GSD-03-04-01-zeta', 'GSD-03-04-zeta', 'GSD-03-04', 'GSD-03-04.1-zeta', 'GSD-03-04A-zeta', 'GSD-03-04a-zeta', 'GSD-03-04a']) assert.deepEqual([gsdPhase(folder) !== null, title(folder), current('Phase: 3 of 14\n', folder)], [true, null, false], folder);
});

test('GSD: a prerequisite may have the name of the plan after its id', () => {
  const plan = (id: string, needs = '') => ({ id, text: `---\ndepends_on: [${needs}]\n---\n`, summary: null });
  assert.deepEqual(waits(readGsdPhase([plan('01-01'), plan('01-02', '01-01-auth-hardening, 00-03-setup'), plan('01-03', '01-02-24-hour-clock-PLAN.md, 1'), plan('01-04', 'CK-01-03, 01-foundation')], null)),
    { '01-02': ['01-01', '?00-03'], '01-03': ['01-02', '01-01'], '01-04': ['01-03', '?01-foundation'] });
  assert.deepEqual(waits(readGsdPhase([plan('12A-01'), plan('12A-02', '12a-01-login')], null)), { '12A-02': ['12A-01'] });
  // With a milestone in front the id has three numbers, and one that is not there is not cut to look like another.
  assert.deepEqual(waits(readGsdPhase([plan('02-04-01'), plan('02-04-02', '02-04-01-auth, 02-04-07-gone')], null)), { '02-04-02': ['02-04-01', '?02-04-07-gone'] });
});

test('GSD: a summary that fits several plans with one id finishes none of them', () => {
  const plan = (text: string, summary: { text: string; own?: boolean } | null) => ({ id: '02-05', text, summary }), done = '---\nstatus: complete\n---\n';
  const states = (...plans: ReturnType<typeof plan>[]) => brief(readGsdPhase(plans, null));
  assert.deepEqual(states(plan('# One', { text: done, own: true }), plan('# Two', { text: done, own: false }), plan('# Three', null)), ['02-05 done One', '02-05 unknown Two', '02-05 open Three']);
  // A superseded plan is no plan of the phase any more, so the summary is that of the one that is left.
  assert.deepEqual(states(plan('---\nstatus: superseded\n---\n# One', { text: done, own: false }), plan('# Two', { text: done, own: false })), ['02-05 done Two']);
});

test('GSD: a comment in the block at the start is no title', () => {
  const title = (text: string) => readGsdPhase([{ id: '01-01', text, summary: null }], null).items[0]!.title;
  assert.equal(title('---\n# Written by the planner\nwave: 1\n---\n\n# Plan 01-01: Accounts\n'), 'Accounts');
  assert.equal(title('---\r\n# Written by the planner\r\nwave: 1\r\n---\r\nText\r\n'), '01-01');
  assert.equal(title('# Accounts\n\n---\n# Later\n---\n'), 'Accounts');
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
  const lanes = readSlimProgress(`Next: ${'word '.repeat(1000)}\nLanes:\n${Array.from({ length: 1200 }, (_, n) => `- Import ${n}\u202e: ${'x'.repeat(n === 0 ? 5000 : 1)}`).join('\n')}`);
  assert.deepEqual([lanes.items.length, lanes.counts.unknown, lanes.complete, lanes.items[0]!.title, lanes.items[0]!.details[0]!.text.length, lanes.pass!.next!.length], [1000, 1200, false, 'Import 0', 1024, 1024]);
  const started = performance.now();
  for (const text of ['- [ ] T1 ' + 'depends on '.repeat(20_000), '<!--'.repeat(60_000), '| '.repeat(120_000) + '\n' + '|-'.repeat(120_000), '**'.repeat(120_000) + ':', '# ' + '#'.repeat(200_000) + ' x', ' '.repeat(250_000) + 'x',
    '- [ ] 1. a\n  ' + 'A '.repeat(100_000), '- [ ] 1. a\n  Blocked by: ' + '1-'.repeat(100_000), '- [ ] T1 a (depends on ' + 'T1 to '.repeat(40_000) + ')', '<task '.repeat(40_000), '[P] '.repeat(60_000), '---\n' + 'a: "'.repeat(60_000), '### Phase 1' + ' '.repeat(200_000) + 'x',
    '\n'.repeat(250_000) + 'x', '| ID | Needs |\n|--|--|\n' + Array.from({ length: 4000 }, (_, n) => `| U${n} | U${n + 1} |`).join('\n')]) {
    for (const read of [readSpecKitTasks, readSuperpowersPlan, readOmoPlan, readSlimPlan, readSlimProgress, readSlimRouter, readGsdRoadmap, readGsdVerification, readSuperpowersLedger]) read(text);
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
    'a phase with a long code': `### Phase ${run('A_')}-1: x\nPhase: ${run('A_', 0.4)}-1`, 'a phase of many parts': `### Phase 1${run('.1')}-`, 'a phase of many digits': `### Phase ${run('1')}-1: x`, 'a phase of noughts': `### Phase ${run('0')}: x`, 'a phase of nought parts': `### Phase 0${run('.0')}: x`,
    'marks before a phase': `### ${run('*-')}Phas`, 'spaces before a tag': `### Phase 1${run(' ', 0.4)}(${run(' ', 0.4)}): x`, 'tags without end': `### Phase 1${run(' (')}`, 'spaces after a dash': `### Phase 1 -${run(' ')}1`,
    'a plan row without end': `### Phase 1: x\n- [ ] 01${run('.1')}-`, 'the current phase in noughts': `---\ncurrent_phase: ${run('0')}\n---\n`, 'the current phase in parts': `---\ncurrent_phase: CK-1${run('.1')}x\n---\n`, 'many current phases': run('Phase: A-\n'),
    'a prerequisite of many numbers': `---\ndepends_on: [01${run('-01')}x]\n---\n`, 'a prerequisite of many parts': `---\ndepends_on: [01${run('.1')}]\n---\n`, 'a prerequisite with a long code': `---\ndepends_on: [${run('A')}]\n---\n`, 'prerequisites with names': `---\ndepends_on: [${run('01-01-a,')}]\n---\n`,
    'comments in the first block': `---\n${run('# a\n')}---\n# `, 'a first block without end': `---\n${run('# \n')}`, 'marks after the first block': `---\n---\n${run('# \t')}`, 'plans without end': `# ${run('Plan ')}`,
    'a field name in brackets': `## TODOs\n- [ ] 1. a\n  A (${run('a')}): b`, 'brackets in a field name': `## TODOs\n- [ ] 1. a\n  A${run('(')}: b`, 'many field names in brackets': `## TODOs\n- [ ] 1. a\n${run(`  A${'a'.repeat(79)}(${'b'.repeat(300)}\n`)}`, 'spaces in a field name': `## TODOs\n- [ ] 1. a\n  A${run(' ')}()`,
    'a lane of many states': `Lanes:\n- a${run(' done')}`, 'a lane of many links': `Lanes:\n- a${run(' is')} done`, 'a lane of many pieces': `Lanes: ${run('a, ')}`, 'a lane of many names': `Lanes:\n- ${run('@a: ')}`, 'a lane of open brackets': `Lane A (${run('(')}: x`, 'many lanes on one line': `Lanes: ${run('a;')}`, 'many lanes': `Lanes:\n${run('- a\n')}`,
    'many lines of a lane': `Lanes:\n- a\n${run('  b\n')}`, 'many lines of a pass': `Pass 1: a\n${run(' b\n')}`, 'many passes': rows(9000, n => `Pass ${n % 1000}: x\nGoal: y\nPass ${n % 1000} goal: z`), 'many next steps': run('Next: a\n'), 'many labels': run('Lanes:\n'), 'many lanes with blank lines': `Lanes:\n${run('- a\n\n')}`, 'many lines below a heading': `# Lane A: x\n${run('b\n')}`, 'a status of many joined passes': `status: ${run('pass 1 and ')}`, 'no lanes at length': `Lanes: no ${run('a')}`, 'no lanes in many words': `Lanes: ${run('no a a ')}`, 'a status of many passes': `status: ${run('pass 1 ')}`, 'spaces before a status': `${run(' ')}status: completed`,
    'a run record of one long id': `# SDD ledger — plan: a\nTask ${run('1.')}: complete`, 'a run record of spaces': `# SDD ledger — plan:${run(' ')}\u2028x`, 'a run record of many tasks': `# SDD ledger — plan: a\n${rows(12_000, n => `Task ${n}: complete`)}`,
    'many tasks of one id': run('## Task 1\n- [x] a\n'), 'spaces after a group': `## Phase${run(' ')}-`,
    'many waves': `## TODOs\n- [ ] 1. a\n  Blocked by: ${run('Wave 1, ')}`, 'waves of many numbers': `## TODOs\n- [ ] 1. a\n  Blocked by: Waves ${run('1, ')}x`, 'waves with brackets': `## TODOs\n- [ ] 1. a\n  Blocked by: ${run('Wave 1 (2) ')}`,
    'many quotes after a denial': `## TODOs\n- [ ] 1. a\n  Blocked by: ${run('not `\'[')}`, 'many brackets': `## TODOs\n- [ ] 1. a\n  Blocked by: not ${run('[')}`, 'one long denial in code': `## TODOs\n- [ ] 1. a\n  Blocked by: not ${run('`1` or ')}`, 'waves in code': `## TODOs\n- [ ] 1. a\n  Blocked by: Waves ${run('`1`, ')}`,
    'many denials of ids': `## TODOs\n- [ ] 1. a\n  Blocked by: ${run('not 1 or ')}`, 'one long denial': `## TODOs\n- [ ] 1. a\n  Blocked by: not ${run('1 or ')}`, 'wave ranges': `## TODOs\n- [ ] 1. a\n  Blocked by: Wave ${run('1-')}`, 'backticks of many lengths': `- [ ] T001 ${Array.from({ length: 600 }, (_, n) => '`'.repeat(n + 1)).join(' ')}${run('<!-- a -->', 0.6)}`,
    'stars after blocks': `- [ ] T001 a (depends on x blocks${run('*')}y)`, 'many blocks': `- [ ] T001 a (depends on ${run('x blocks ')})`, 'colons after blocks': `- [ ] T001 a (depends on x blocks${run(' :')}y)`, 'words before depends': `- [ ] T001 a not ${run('a')} depends on T001`,
    'many denials': `- [ ] T001 a ${run('not depends on ')}`, 'spaces before depends': `- [ ] T001 a not${run(' ')}depends on T001`, 'code without end': `- [ ] T001 <!-- a --> ${run('` `` ')}<!--`, 'comments in code': `- [ ] T001 ${run('`<!--` ')}`, 'comments beside code': `- [ ] T001 ${run('`a`<!---->')}`,
    'backslashes before backticks': `- [ ] T001 ${run('\\', 0.5)}${run('\\` ', 0.4)}<!-- a -->`, 'backticks before a comment': `- [ ] T001 ${run('` ')}<!-- a -->`, 'long names and empty cells': `|unit|outcome|needs|\n|-|-|-|\n${rows(1000, n => `|${'a'.repeat(230)} ${n.toString(36)}q|o|${n % 2 ? '-' : 'x'}|`)}`, 'names of many forms': `|unit|outcome|needs|\n|-|-|-|\n${rows(1000, n => `|w${n.toString(36).replace(/\d/g, at => 'qrstuvwxyz'[Number(at)]!)}1${'|x'.repeat(2)}|`)}`,
    'rows for ever the same tasks': `## TODOs\n${rows(500, n => `- [ ] ${n + 1}. a`)}\n\n|id|blocked by|\n|-|-|\n${rows(4000, () => '|1-50, 51-100, 101-150, 151-200, 201-250, 251-300|a|')}`,
    'rows for many tasks': `## TODOs\n${rows(500, n => `- [ ] ${n + 1} a`)}\n\n|id|blocked by|\n|-|-|\n${rows(9000, () => '|1-50, 51-100, 101-150|1|')}`,
    'stars after a number': `- [ ] **1.${run('**')}`, 'spaces after a number': `- [ ] **1.${run(' ')}\u2028`, 'many boxes with a number': rows(9000, n => `- [ ] **${n}. a**\n  Requires: 1`), 'a box that never ends': `- [ ] **1. a\n${run('b\n')}`, 'a field that never ends': `- [ ] **1. a**\n  **Requires:** 1\n${run('    1\n')}`,
    'many arrows': `|unit|requires → output|\n|-|-|\n|1|${run('1 → 1;')}|`, 'many denials of a dependency': `|unit|requires|\n|-|-|\n|1|${run('no code ')}|`, 'many status tables': run('|task|status|\n|-|-|\n|a|open|\n\n'), 'a wide status table': `|task|status|${'a|'.repeat(40_000)}\n|-|-|${'-|'.repeat(40_000)}\n${rows(11_000, n => `|${n}|open|`)}`, 'lines of a next step': `Next: a and\n${run('b and\n')}`, 'one long line after a next step': `Next: a and\nb${run(' b')}`, 'spaces before a stated status': `${run(' ')}x`,
    'numbers in a sentence': `|unit|needs|\n|-|-|\n${rows(9000, n => `|${n}|a|`)}\n|x|see ${rows(25_000, String).replaceAll('\n', ' ')}|`,
  };
  for (const [trick, text] of Object.entries(hostile)) for (const read of [readSpecKitTasks, readSuperpowersPlan, readOmoPlan, readSlimPlan, readSlimProgress, isSlimFinished, isPlainText, readSlimRouter, readGsdRoadmap, readGsdCurrent, readGsdVerification, gsdPhase, readSuperpowersLedger,
    (at: string) => readGsdPhase([{ id: '01-01', text: at, summary: { text: at } }, ...Array.from({ length: 59 }, (_, n) => ({ id: `01-${n + 2}`, text: '', summary: null }))], null)]) {
    const started = performance.now();
    read(text);
    const took = Math.round(performance.now() - started);
    assert.ok(took < 3000, `${trick}: ${read.name || 'readGsdPhase'} took ${took} ms`);
  }
});

test('a table for as many tasks as a plan can hold is read to its end', () => {
  const count = PROJECT_PLAN_LIMITS.itemsPerPlan, each = (line: (n: number) => string) => Array.from({ length: count }, (_, n) => line(n + 1)).join('\n');
  // Twice, as in a plan that repeats its table: the first says it.
  const table = (needs: (n: number) => string) => `\n\n| Task | Blocked By |\n|--|--|\n${each(n => `| ${n} | ${needs(n)} |`)}\n`;
  const found = waits(readOmoPlan(`## TODOs\n${each(n => `- [ ] ${n}. a`)}${table(n => n > 1 ? String(n - 1) : '-')}${table(n => n > 1 ? '1' : '-')}`)) as Record<string, string[]>;
  assert.deepEqual([Object.keys(found).length, found['2'], found[String(count)]], [count - 1, ['1'], [String(count - 1)]]);
  // Rows that say the same again keep no later row from being read. Where a limit does, the plan says that it is not complete.
  const again = (rows: number) => readOmoPlan(`## TODOs\n${each(n => `- [ ] ${n}. a`)}\n\n| Task | Blocked By |\n|--|--|\n${'| 1-50 | - |\n'.repeat(rows)}| ${count} | 7 |\n`);
  // What was read before the limit stays.
  const early = readOmoPlan(`## TODOs\n${each(n => `- [ ] ${n}. a`)}\n\n| Task | Blocked By |\n|--|--|\n| 2 | 1 |\n${'| 1-50 | - |\n'.repeat(2100)}`);
  assert.deepEqual([waits(early)['2'], early.complete], [['1'], false]);
  assert.deepEqual([again(1900), again(2100)].map(plan => [waits(plan)[String(count)], plan.complete]), [[['7'], true], [undefined, false]]);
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
