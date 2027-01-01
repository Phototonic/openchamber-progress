// What the files of the five file-based tools are said to mean: words, counts, prerequisites, groups, the map's arrows, and the
// drafts that may leave for the composer. Synthetic plans only.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readSuperpowersLedger, readSuperpowersPlan } from '../../service/project-plans-formats.ts';
import { PROJECT_PLAN_TOOLS } from '../../shared/project-plans.ts';
import { internalCopy } from './interface-copy.ts';
import { deepworkPlans, filePlanOf, item, samplePlans } from './tool-plans-fixture.ts';
import { loadUi } from './ui-modules.ts';

const LANGUAGES = ['en', 'ru', 'zh-CN'] as const;
const { internalsOf } = loadUi('ui/shared/project-plans-shell.ts');
const model = internalsOf('ui/shared/project-plans-model.ts'), drafts = internalsOf('ui/shared/project-plans-draft.ts');
const { nameList, projectPlansStrings, psay } = internalsOf('ui/shared/project-plans-copy.ts'), { filePlanMap } = internalsOf('ui/shared/project-plans-file-view.ts');
const { TOOL_NAMES, TOOLS_BY_NAME } = internalsOf('ui/shared/planning-tools.ts');
const plain = (value: unknown) => JSON.parse(JSON.stringify(value));
const planOf = (title: string) => samplePlans().find(plan => plan.title === title)!;
const FOLDER = 'specs/001-one', A = (over = {}) => item('T1', 'First', over), B = (over = {}) => item('T2', 'Second', { waits: ['T1'], ...over });

test('every sentence exists in three languages, names its values, and tool names are never translated', () => {
  for (const [key, value] of Object.entries(projectPlansStrings) as [string, Record<string, string>][]) {
    const slots = (text: string) => [...text.matchAll(/\{\w+\}/g)].map(m => m[0]).sort();
    for (const l of LANGUAGES) {
      assert.ok(value[l]?.trim(), `${key} ${l}`);
      assert.deepEqual(slots(value[l]!), slots(value.en!), `${key} ${l}`);
      assert.deepEqual(internalCopy(value[l]!, ['OpenSpec', 'OpenChamber', 'Beads']), [], `${key} ${l}`);
    }
  }
  assert.deepEqual(TOOLS_BY_NAME.map((tool: string) => TOOL_NAMES[tool]), ['Beads', 'GSD', 'Oh My OpenAgent', 'OmO-Slim', 'OpenSpec', 'Spec Kit', 'Superpowers']);
});

test('no word for a file’s own state says that work is ready or running', () => {
  for (const [key, value] of Object.entries(projectPlansStrings) as [string, Record<string, string>][]) if (!key.startsWith('draft')) assert.doesNotMatch(value.en!, /\bready\b|\brunning now\b|in progress/i, key);
  assert.equal(psay('stateOpen', 'en'), 'Not done');
});

test('the one word of a plan: what asks for attention first, then what the tool recorded', () => {
  const word = (over: object, items = [A(), B()]) => model.planWord(filePlanOf('gsd', FOLDER, 'P', items, over), 'en');
  assert.equal(word({}), null);
  assert.equal(word({ current: true, verification: 'gaps' }), 'Verification found gaps');
  assert.equal(word({ verification: 'person', work: 'completed' }), 'Verification needs a person');
  assert.equal(word({ work: 'paused', current: true }), 'Paused');
  assert.equal(word({ work: 'active', current: true }), 'Current');
  assert.equal(word({ work: 'active' }), 'Started');
  assert.equal(word({ work: 'completed' }), 'Marked as completed', 'its own checkboxes say otherwise');
  assert.equal(word({ work: 'completed' }, [A({ state: 'done' })]), null, 'a full count says it already');
  assert.equal(word({ work: 'abandoned', current: true }), 'Abandoned');
  assert.equal(word({}, [A({ state: 'stopped' }), B()]), '1 stopped');
  assert.equal(word({}, [A({ state: 'unknown' })]), 'Progress not tracked');
  assert.equal(word({ current: true }, [A({ state: 'done' })]), null, 'a finished plan is not the current one');
});

test('a plan is finished when everything is done or its tool ended it, unless its verification asks for more', () => {
  const over = (items: ReturnType<typeof item>[], rest = {}) => model.isFinished(filePlanOf('gsd', FOLDER, 'P', items, rest));
  const done = [A({ state: 'done' })];
  assert.deepEqual([over(done), over([A()]), over([]), over(done, { verification: 'gaps' }), over(done, { verification: 'person' }), over(done, { verification: 'passed' }), over([A()], { work: 'abandoned' }), over([A()], { work: 'completed' })],
    [true, false, false, false, false, true, true, true]);
});

test('an item waits only for named prerequisites that are not done, and nothing is said when all are', () => {
  const line = (items: ReturnType<typeof item>[], at: number) => { const plan = model.filePlan(filePlanOf('speckit', FOLDER, 'P', items)); return model.waitsLine(plan.reading.items[at], plan, 'en'); };
  assert.equal(line([A(), B()], 1), 'Waits for T1');
  assert.equal(line([A({ state: 'stopped' }), B()], 1), 'Waits for T1');
  assert.equal(line([A({ state: 'done' }), B()], 1), null);
  assert.equal(line([A({ state: 'unknown' }), B()], 1), 'Comes after T1', 'what the file does not track is not called waiting');
  assert.equal(line([A(), B({ state: 'done' })], 1), null);
  assert.equal(line([A(), B({ waits: ['T1', 'T1'] })], 1), 'Waits for T1');
  // Marks are not prerequisites.
  assert.equal(line([A(), item('T3', 'Third', { wave: 2, group: null, parallel: true, story: 'US1', unresolved: ['T9'], waitText: 'the first one' })], 1), null);
  const many = Array.from({ length: 7 }, (_, n) => item(`N${n}`, `Item ${n}`));
  assert.equal(line([...many, item('Z', 'Last', { waits: many.map(at => at.key) })], 7), 'Waits for N0, N1, N2, N3 and 3 more');
  // Chinese has a mark of its own between names; clauses keep the comma.
  const both = model.filePlan(filePlanOf('speckit', FOLDER, 'P', [A(), B(), item('T3', 'Third', { waits: ['T1', 'T2'] })]));
  assert.equal(model.waitsLine(both.reading.items[2], both, 'zh-CN'), psay('waitsFor', 'zh-CN', { list: 'T1、T2' }));
  assert.equal(nameList(['a', 'b'], 'ru'), 'a, b');
});

test('steps without a checkbox are counted, and steps left out of a large reply still count', () => {
  const steps = (over: object) => model.stepsText(A(over), 'en');
  assert.equal(steps({ steps: [{ text: 'a', done: true, person: false }, { text: 'b', done: false, person: false }] }), 'steps 1/2');
  assert.equal(steps({ steps: [{ text: 'a', done: null, person: false }] }), 'steps: 1');
  assert.equal(steps({ steps: [], stepsTotal: 9, stepsDone: 4 }), 'steps 4/9');
  // Without the list, only the source of the task's state tells whether its steps are ticked.
  for (const evidence of ['steps', 'checkbox']) assert.equal(steps({ steps: [], stepsTotal: 9, evidence }), 'steps 0/9');
  for (const evidence of ['status', 'summary', 'none']) assert.equal(steps({ steps: [], stepsTotal: 9, evidence }), 'steps: 9');
  const done = A({ state: 'done', steps: [], stepsTotal: 9, evidence: 'status' });
  assert.equal(model.stepsBar(done), null, 'a done task has no empty bar');
  assert.deepEqual(plain(model.taskParts(filePlanOf('superpowers', FOLDER, 'P', [done]))).map((part: any) => [part.done, part.total]), [[1, 1]], 'and keeps its stamp');
});

test('groups keep the file’s order, what has none comes last, and a group counts only what the file tracks', () => {
  const groups = plain(model.itemGroups(filePlanOf('speckit', FOLDER, 'P', [item('X', 'Loose'), item('B1', 'Later', { group: 1, state: 'unknown' }), item('A1', 'Earlier', { group: 0, state: 'done' })], { groups: ['One', 'Two'] })));
  assert.deepEqual(groups.map((g: any) => [g.name, g.items.length, g.done, g.tracked]), [['One', 1, 1, true], ['Two', 1, 0, false], [null, 1, 0, true]]);
});

test('a file that was not read is told to the tool whose folder holds it, or to none', () => {
  const tool = (file: string | null) => model.toolOfFile(file);
  assert.deepEqual(['specs/001/tasks.md', '.specify/feature.json', 'docs/superpowers/plans/a.md', '.superpowers/sdd/a/progress.md', '.superpowers/sdd', '.omo/boulder.json', '.sisyphus/plans/a.md', '.slim/plans/a.md', '.planning/STATE.md', 'README.md', 'specs-old/a.md', null].map(tool),
    ['speckit', 'speckit', 'superpowers', 'superpowers', 'superpowers', 'omo', 'omo', 'slim', 'gsd', null, null, null]);
  // The other places of Superpowers too, also the one inside Spec Kit's folder; `docs` and the project folder are nobody's.
  assert.deepEqual(['plans', 'plans/a.md', '.agents/plans', 'specs/plans', 'specs/plans/a.md', 'specs/plans-later/tasks.md', 'docs', 'docs/plan.md', 'PLAN.md'].map(tool), ['superpowers', 'superpowers', 'superpowers', 'superpowers', 'superpowers', 'speckit', null, null, null]);
  // Unless the reply has a feature of Spec Kit with that name: then its folder and its own files are not Superpowers'.
  const feature = { id: { tool: 'speckit', path: 'specs/plans' } }, plan = { id: { tool: 'superpowers', path: 'specs/plans/plan.md' } }, owner = (file: string, ...plans: unknown[]) => model.toolOfFile(file, plans);
  assert.deepEqual([owner('specs/plans/tasks.md', feature), owner('specs/plans', feature), owner('specs/plans/a.md', feature), owner('specs/plans/plan.md', feature, plan), owner('specs/plans/tasks.md', plan)], ['speckit', 'speckit', 'superpowers', 'superpowers', 'superpowers']);
});

test('a file that was not read comes once, with the reason that helps; a bound names a folder and no file', () => {
  const gaps = [{ reason: 'file-linked', file: 'docs/a.md' }, { reason: 'file-linked', file: 'docs/a.md' }, { reason: 'bound-reached', file: 'docs/plans' }, { reason: 'request-timed-out', file: null }, { reason: 'file-unreadable', file: 'docs/b.md' }];
  assert.deepEqual(model.unreadGaps(gaps).map((gap: unknown) => model.gapText(gap, 'en')), ['docs/a.md: a link, and links are not followed', 'docs/b.md']);
});

test('the map has an arrow for each named prerequisite and for nothing else', () => {
  const draw = (plan: ReturnType<typeof filePlanOf>, selected: string | null = null) => {
    const read = model.filePlan(plan), cards = new Map(plan.items.map((at, n) => [at.key, `i${n + 1}`]));
    return filePlanMap({ locale: 'en', frame: { placement: 'rail' }, calls: {}, state: { key: 'k', id: plan.id, title: plan.title, plan: read, selected, cards } });
  };
  const share = draw(planOf('Share an album')), named = Object.fromEntries(share.cards.map((card: any) => [card.title.split(' ')[0], card]));
  const arrows = (card: any) => card.requires.map((id: string) => share.cards.find((at: any) => at.id === id).title.split(' ')[0]);
  assert.deepEqual(share.cards.map(arrows), [[], [], ['T002'], ['T010'], ['T010', 'T011'], ['T011']], 'not from parallel marks, stories, order, unresolved names or text');
  assert.deepEqual([named.T001.mark, named.T010.mark, named.T011.mark], ['done', 'pending', 'waiting']);
  assert.deepEqual([named.T010.word, named.T011.word], ['Not done', 'Waits for 1']);
  assert.deepEqual([named.T001.keyWord, named.T010.keyWord, named.T011.keyWord], ['Done', 'Not done', 'After another task'], 'the key says no more than the file');
  assert.match(named.T012.name, /^T012 Show who can open the album\. Not done\. Waits for T010, T011\./);
  assert.deepEqual(plain(share.current), [named.T010.id], 'it opens on what is not done and waits for nothing');
  const sync = draw(planOf('Sync'));
  assert.deepEqual(sync.cards.map((card: any) => [card.mark, card.word]), [['unknown', 'Not tracked'], ['unknown', 'Not tracked'], ['unknown', 'Not tracked']]);
  assert.match(sync.copy.region, /Progress not tracked/);
  // The ids a card has in the page are its own: nothing of the file enters a selector.
  assert.ok(share.cards.every((card: any) => /^i\d+$/.test(card.id)));
});

test('lanes and passes stand beside each other: no arrow, no number, no draft, and nothing of them is done', () => {
  const [albums, several, calendar, drafts_] = deepworkPlans() as [any, any, any, any], opened: string[] = [];
  const draw = (plan: any, locale = 'en') => filePlanMap({ locale, frame: { placement: 'rail' }, calls: { chooseDocument: (id: string) => opened.push(id) }, state: { key: 'k', id: plan.id, title: plan.title, plan: model.filePlan(plan), selected: null, cards: new Map(plan.items.map((at: any, n: number) => [at.key, `i${n + 1}`])) } });
  for (const plan of [albums, several, calendar]) {
    const map = draw(plan);
    assert.deepEqual(map.cards.map((card: any) => [card.requires.length, 'number' in card, card.mark, card.word, card.settled]), plan.items.map(() => [0, false, 'unknown', 'Not tracked', false]), plan.title);
    assert.equal(map.copy.arrows, psay('helpLanes', 'en'));
    for (const at of plan.items) assert.equal(drafts.itemDraft(plan, at, 'en'), null);
    assert.ok(drafts.planDraft(plan, 'en').text, 'the plan itself can be continued');
  }
  // A plan of tasks without prerequisites keeps its numbers.
  assert.equal(draw(filePlanOf('superpowers', 'docs/superpowers/plans/a.md', 'A', [item(null, 'One')])).cards[0].number, 1);

  const strip = (plan: any, locale = 'en') => { const node = draw(plan, locale).strip; return (node?.hooks('tool-next') ?? []).map((card: any) => [card.querySelector('.ap-tp-next-h').textContent, card.querySelector('.ap-tp-next-title').textContent, card.querySelector('.ap-tp-card-line')?.textContent ?? null, card.querySelectorAll('button').length]); };
  assert.deepEqual(strip(albums), [['This pass', albums.pass.name, albums.pass.goal, 1], ['Next step', albums.pass.next, null, 1]], 'no button beside the title');
  assert.deepEqual(strip(several), [['Next step', several.pass.next, null, 1]], 'beside the pages there is room for one');
  assert.deepEqual(strip({ ...several, pass: { ...several.pass, next: null } }), [['This pass', 'Pass 1', null, 1]]);
  assert.deepEqual(strip({ ...albums, pass: { name: null, goal: 'Real data', next: null } }), [['This pass', 'Real data', null, 1]], 'the goal stands for a name that is not known');
  assert.deepEqual(strip({ ...albums, pass: { name: null, goal: null, next: null } }), []);
  for (const plan of [albums, several]) assert.deepEqual(strip({ ...plan, work: 'completed', current: false }), [], 'nothing comes next once it is finished');
  for (const l of LANGUAGES) assert.deepEqual(strip(albums, l).map((card: any) => card[0]), [psay('thisPass', l), psay('nextStep', l)]);
  // A `tasks.md` beside the progress file is not where the lanes come from: it is never shown as made of them.
  assert.equal(model.taskDocument({ ...albums, documents: [...albums.documents, { id: 'd9', path: `${albums.id.path}/tasks.md` }] }), null);
  draw(albums).strip.hooks('tool-next-open').forEach((title: any) => title.click());
  assert.deepEqual(opened, ['d1', 'd1'], 'both lead to the progress file');
  assert.equal(drafts_.items.length, 0);
});

test('a draft is one fixed sentence that carries the plan’s path and a task’s id, and nothing else of the project', () => {
  for (const l of LANGUAGES) {
    const plan = planOf('Share an album'), task = plan.items.find(at => at.label === 'T011')!;
    assert.equal(drafts.planDraft(plan, l).text, psay('draftPlanText', l, { path: 'specs/002-share' }));
    assert.equal(drafts.itemDraft(plan, task, l).text, psay('draftTaskText', l, { path: 'specs/002-share', id: 'T011' }));
    assert.ok(!drafts.itemDraft(plan, task, l).text.includes(task.title));
  }
  assert.equal(drafts.planDraft(planOf('Share an album'), 'en').text, 'Read the plan at `specs/002-share`, then continue with its unfinished tasks.');
  assert.equal(drafts.planDraft(planOf('Albums'), 'en'), null, 'nothing is left to do');
  // A limit or a gap elsewhere takes nothing from a plan whose tasks are all done; work beside them does.
  assert.equal(drafts.planDraft({ ...planOf('Albums'), complete: false }, 'en'), null);
  assert.ok(drafts.planDraft({ ...planOf('Albums'), complete: false, unread: true }, 'en').text);
  assert.equal(drafts.itemDraft(planOf('Share an album'), planOf('Share an album').items[0], 'en'), null);
  assert.ok(drafts.planDraft(planOf('Sync'), 'en').text, 'a plan whose progress is not tracked can be continued');
});

test('a plan its tool closed is not continued, whatever its boxes say', () => {
  const plan = planOf('Share an album'), open = plan.items.find(at => at.label === 'T011')!, [albums] = deepworkPlans() as [any];
  for (const work of ['completed', 'abandoned']) {
    assert.deepEqual([drafts.planDraft({ ...plan, work }, 'en'), drafts.itemDraft({ ...plan, work }, open, 'en'), drafts.planDraft({ ...albums, work }, 'en')], [null, null, null], work);
    assert.ok(drafts.planDraft({ ...plan, work, verification: 'gaps' }, 'en').text, 'one whose verification asks for more is not over');
  }
  assert.ok(drafts.planDraft({ ...plan, work: 'paused' }, 'en').text);
});

test('a path or an id with anything but plain characters never enters a draft', () => {
  for (const path of ['specs/001 one', 'specs/`x`', 'specs/a"b', 'specs/a\nb', 'specs/проект', '../specs/a', 'specs/../../a', '/etc/a', '-rf', 'specs/a$(b)', 'specs/a;b', '', 'a'.repeat(201)]) {
    assert.equal(drafts.draftPath(path), false, JSON.stringify(path));
    const plan = { ...filePlanOf('speckit', FOLDER, 'P', [A()]), id: { tool: 'speckit', path } };
    assert.deepEqual([drafts.planDraft(plan, 'en').text, drafts.itemDraft(plan, plan.items[0], 'en').text], [undefined, undefined]);
  }
  for (const path of ['specs/001-one', '.omo/plans/a.md', '.planning/phases/01-base', 'docs/superpowers/plans/2027-01-01-a_b.md']) assert.equal(drafts.draftPath(path), true, path);
  for (const id of ['T1`', 'T 1', '--json', '-x', 'T1.', 'a\nb', '', 'ü1', 'T'.repeat(65)]) assert.equal(drafts.draftItemId(id), false, JSON.stringify(id));
  for (const id of ['T012', '2', '01-02', 'F1', '1.2', 'a']) assert.equal(drafts.draftItemId(id), true, id);
  // A task without an id of its own, or with one that two tasks have, has a reason instead.
  const twice = filePlanOf('omo', '.omo/plans/a.md', 'P', [item('1', 'One', { key: 'a' }), item('1', 'Another', { key: 'b' }), item(null, 'Unnamed')]);
  for (const at of twice.items) assert.equal(drafts.itemDraft(twice, at, 'en').why, psay('noDraftId', 'en'));
});

test('a plan that nothing records the progress of has no count of done tasks, no next task, and can be continued', () => {
  const text = '# Help pages Implementation Plan\n### Task 1: Write the page\n- [ ] **Step 1**\n- [ ] **Step 2**\n### Task 2: Take the pictures\n- [ ] **Step 1**\n', at = 'docs/superpowers/plans/2027-05-01-help.md';
  const view = (reading: ReturnType<typeof readSuperpowersPlan>) => {
    const plan = { ...filePlanOf('superpowers', at, 'Help pages', reading.items), counts: reading.counts }, file = model.filePlan(plan), cards = new Map(plan.items.map((item, n) => [item.key, `i${n + 1}`]));
    const map = filePlanMap({ locale: 'en', frame: { placement: 'rail' }, calls: {}, state: { key: 'k', id: plan.id, title: plan.title, plan: file, selected: null, cards } });
    return plain({ word: model.planWord(plan, 'en'), shown: model.wordShown(plan), finished: model.isFinished(plan), region: map.copy.region, cards: map.cards.map((card: any) => [card.mark, card.word, card.ticks ?? null]), lines: plan.items.map(item => model.marksLine(item, 'en')), from: plan.items.map(item => model.evidenceText(item, 'superpowers', 'en')), parts: model.taskParts(plan).map((part: any) => [part.done, part.total]), next: model.nextItems(file, 3).map((item: any) => item.label), drafts: [drafts.planDraft(plan, 'en')?.text, ...plan.items.map(item => drafts.itemDraft(plan, item, 'en')?.text)].map(text => text !== undefined) });
  };
  const untracked = view(readSuperpowersPlan(text));
  assert.match(untracked.region, /Progress not tracked/); assert.doesNotMatch(untracked.region, /0/);
  assert.deepEqual({ ...untracked, region: '' }, { word: 'Progress not tracked', shown: true, finished: false, region: '', cards: [['unknown', 'Not tracked', null], ['unknown', 'Not tracked', null]], lines: ['steps: 2', 'steps: 1'], from: [null, null], parts: [[0, null], [0, null]], next: [], drafts: [true, true, true] });
  // Once a run is recorded, its tasks have a state and what is left comes next.
  const run = view(readSuperpowersPlan(text, readSuperpowersLedger(`# SDD ledger — plan: ${at}\nTask 1: complete\n`)));
  assert.deepEqual({ ...run, region: '' }, { word: null, shown: false, finished: false, region: '', cards: [['done', 'Done', null], ['pending', 'Not done', null]], lines: [null, 'steps: 1'], from: ['the record of the run', 'the record of the run'], parts: [[1, 1], [0, null]], next: ['2'], drafts: [true, false, true] });
});

test('the samples hold a plan of each tool', () => {
  assert.deepEqual(new Set(samplePlans().map(plan => plan.id.tool)), new Set(PROJECT_PLAN_TOOLS));
});

test('what was done since names the earlier reading’s time in every language: the clock on the same day, else the day too', () => {
  const { freshWords } = internalsOf('ui/shared/project-plans-copy.ts'), { sinceTime } = internalsOf('ui/shared/format.ts');
  const then = new Date(2027, 4, 1, 14, 5).getTime(), late = new Date(2027, 4, 1, 23, 59).getTime(), next = new Date(2027, 4, 2, 0, 1).getTime();
  const words = (now: number) => Object.fromEntries(LANGUAGES.map(l => { const { more, short, count, task } = freshWords({ n: 2, at: then }, now, l); return [l, [more, short, count, task].map(said => said.replace(/\s/g, ' '))]; }));
  assert.deepEqual(plain(words(late)), {
    en: ['2 more done since 2:05 PM', '+2 since 2:05 PM', '+2', 'Done since 2:05 PM'],
    ru: ['С 14:05 выполнено ещё: 2', '+2 с 14:05', '+2', 'Выполнено с 14:05'],
    'zh-CN': ['自 14:05 以来又完成 2 项', '自 14:05 +2', '+2', '14:05 之后完成'],
  });
  for (const l of LANGUAGES) {
    const said = sinceTime(then, next, l).replace(/\s/g, ' ');
    assert.match(said, /5/); assert.match(said, l === 'en' ? /^May 1, 2:05 PM$/ : l === 'ru' ? /^1 мая.*14:05$/ : /^5月1日 14:05$/);
    assert.notEqual(psay('freshHow', l), l === 'en' ? '' : psay('freshHow', 'en'));
  }
});

test('a card of the map has the words of its dot only where the task is known to be newly done, and says so in its name', () => {
  const plan = filePlanOf('speckit', FOLDER, 'P', [A({ state: 'done' }), B({ state: 'done' }), item('T3', 'Third')]), read = model.filePlan(plan), cards = new Map(plan.items.map((at, n) => [at.key, `i${n + 1}`]));
  const draw = (fresh: unknown) => filePlanMap({ locale: 'en', frame: { placement: 'rail' }, calls: {}, fresh, state: { key: 'k', id: plan.id, title: plan.title, plan: read, selected: null, cards } }).cards;
  const marked = draw({ keys: new Set(['T2']), words: { task: 'Done since 2:05 PM' } });
  assert.deepEqual(marked.map((card: any) => card.fresh ?? null), [null, 'Done since 2:05 PM', null]);
  assert.deepEqual(marked.map((card: any) => card.name), ['T1 First. Done.', 'T2 Second. Done since 2:05 PM.', 'T3 Third. Not done.']);
  assert.deepEqual(marked.map((card: any) => [card.word, card.keyWord]), draw(null).map((card: any) => [card.word, card.keyWord]), 'what is seen on the card stays');
  assert.ok(draw(null).every((card: any) => !('fresh' in card)));
});

test('the map’s key explains the dot only while a card has one', () => {
  const { mapKey } = loadUi('ui/shared/dependency-map-drawing.ts').exports;
  const key = (fresh?: string) => mapKey([['done', 'Done']], fresh).children.map((row: any) => [row.textContent, !!row.querySelector('.ap-map-fresh')]);
  assert.deepEqual(plain(key()), [['Done', false]]);
  assert.deepEqual(plain(key('Done since 2:05 PM')), [['Done', false], ['Done since 2:05 PM', true]]);
});
