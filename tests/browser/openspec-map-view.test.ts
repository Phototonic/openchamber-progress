// Map for an OpenSpec change: the cards of its documents and task groups, arrows, words and the line of what comes next from the
// pinned command replies (proposal only, custom schema with long names, a skipped artifact), the unknown states, and that every card's text fits its card at
// rail and phone widths in English, Russian and Simplified Chinese. Plan maps keep their own tools and two-line titles.
// The rendered part needs CHROMIUM_PATH (a headless Chromium); without it that part is skipped, the rest always runs.
// Synthetic names only.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { ChangeCardIds, changeMap, changeMapCards, mapViewStrings, prerequisiteLine, unknownText, unlockLine } from '../../ui/shared/openspec-map-view.ts';
import { changeParts, projectArtifacts } from '../../ui/shared/openspec.ts';
import { artifactName } from '../../ui/shared/openspec-pages.ts';
import { MAP_CSS } from '../../ui/shared/dependency-map-style.ts';
import { DependencyMapLayout } from '../../ui/shared/dependency-map-layout.ts';
import { suppliedGraphItems } from '../../ui/shared/dependency-map-supplied-frame.ts';
import { GRAPH_LIMITS } from '../../shared/plan-graph.ts';
import type { Artifact, TaskRow, ArtifactStatus, ChangeIdentity, ChangeReading, Completeness, TaskCounts } from '../../shared/openspec.ts';
import type { InterfaceLanguage } from '../../ui/shared/i18n.ts';
import { STATUS_MAP_RUNTIME } from './dependency-map-final-qa.ts';
import { internalCopy } from './interface-copy.ts';

const LANGUAGES: InterfaceLanguage[] = ['en', 'ru', 'zh-CN'];
const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const complete: Completeness = { complete: true, reasons: [] };
const identity = (name: string): ChangeIdentity => ({ origin: { kind: 'worktree' }, name, archive: null });

// --- readings from the pinned command replies --------------------------------------------------------------------

interface Pin { applyRequires: string[]; artifacts: { id: string; status: ArtifactStatus; requires: string[]; missingDeps?: string[] }[] }
const pin = (path: string): Pin => JSON.parse(read(`tests/fixtures/openspec/pins/2.3.0/${path}`)).stdout;
const art = (id: string, requires: string[], status: ArtifactStatus, missing: string[] = []): Artifact => ({ id, requires, status, missing });
const tracked = (checked: number, total: number): TaskCounts => ({ tracking: 'tracked', checked, total, exact: true });
const notWritten: TaskCounts = { tracking: 'not-written', checked: 0, total: null, exact: true };
/** A task file with as many tasks as are counted, three below each heading, ticked from the top. */
const GROUP_NAMES = ['1. Export core', '2. Export dialog', '3. Documentation', '4. Release'];
const rowsFor = (counts: TaskCounts): TaskRow[] => counts.tracking !== 'tracked' || counts.total === null ? [] : Array.from({ length: counts.total }, (_, n) => ({
  number: n + 1, text: `Task ${n + 1}`, textTruncated: false, checked: n < counts.checked, file: 'tasks.md', line: n + 3, heading: GROUP_NAMES[Math.floor(n / 3)]!,
}));
/** A reading as the service builds it from a status reply: the apply step still misses what is neither written nor skipped. */
function reading(name: string, artifacts: Artifact[] | null, applyRequires: string[], taskCounts: TaskCounts, extra: Partial<ChangeReading> = {}): ChangeReading {
  const settled = new Set((artifacts ?? []).filter(a => a.status === 'done' || a.status === 'skipped').map(a => a.id));
  return {
    identity: identity(name), artifacts, applyRequires, applyMissing: applyRequires.filter(id => !settled.has(id)), taskCounts, tasks: rowsFor(taskCounts), taskFiles: [{ file: 'tasks.md', state: taskCounts.tracking === 'tracked' ? 'read' : 'not-written' }], documents: [], gaps: [], ...extra,
  } as unknown as ChangeReading;
}
const fromPin = (path: string, name: string, tasks: TaskCounts) => {
  const p = pin(path);
  return reading(name, p.artifacts.map(a => art(a.id, a.requires, a.status, a.missingDeps ?? [])), p.applyRequires, tasks);
};
const proposalOnly = () => fromPin('basic/status-change-outline-only.json', 'outline-only', notWritten);
const customSchema = () => fromPin('custom-schema/status-change-add-export.json', 'add-export', tracked(2, 5));
const skippedSpecs = () => fromPin('skipped-specs/status-change-trim-notes.json', 'trim-notes', tracked(1, 4));
const LONG = 'detailed-interface-sketch-with-all-states';
/** One prerequisite still missing: a short name (named) and a long one (counted once measured). */
const oneMissing = () => reading('one-missing', [
  art('proposal', [], 'done'), art('design', ['proposal'], 'ready'), art(LONG, ['proposal'], 'ready'),
  art('tasks', ['design'], 'blocked', ['design']), art('release-notes', [LONG], 'blocked', [LONG]),
], ['tasks', 'release-notes'], notWritten);

/** A custom schema whose last artifact needs more prerequisites than a plan task may have: valid, and drawn whole. */
const WIDE = GRAPH_LIMITS.dependencies + 1;
const PARTS = Array.from({ length: WIDE }, (_, n) => `part-${String(n + 1).padStart(2, '0')}`);
const wideSchema = () => reading('wide-schema', [
  ...PARTS.map((id, n) => art(id, [], n % 2 ? 'ready' : 'done')),
  art('bundle', PARTS, 'blocked', PARTS.filter((_, n) => n % 2)),
], [...PARTS, 'bundle'], notWritten);

const known = (r: ChangeReading) => { const p = projectArtifacts(r, complete); assert.ok(p.known); return p; };
const cardsOf = (r: ChangeReading, language: InterfaceLanguage = 'en') => changeMapCards(known(r), changeParts(r), language).cards;
const byTitle = (r: ChangeReading, title: string, language: InterfaceLanguage = 'en') => cardsOf(r, language).find(c => c.title === title)!;

// --- words ---------------------------------------------------------------------------------------------------------

test('the approved card and unlock words are used as approved in all three languages', () => {
  const approved: Partial<Record<keyof typeof mapViewStrings, [string, string, string]>> = {
    cardWritten: ['Written', 'Написано', '已写好'],
    cardReady: ['Can be written now', 'Можно писать', '现在可以编写'],
    cardWaiting: ['Waiting', 'Ждёт', '等待中'],
    cardSkipped: ['Skipped', 'Пропущено', '已跳过'],
    cardAfter: ['After: {list}', 'После: {list}', '前置：{list}'],
    cardAfterMany: ['After {n} artifacts', 'После {n} артефактов', '前置：{n} 个工件'],
    cardAfterOneCount: ['After 1 artifact', 'После 1 артефакта', '前置：1 个工件'],
    applyTitle: ['Apply tasks', 'Выполнение задач', '执行任务'],
    unlockBoth: ['Can be written now: {ready}. Writing both unlocks {next}.', 'Сейчас можно писать: {ready}. Когда будут оба, откроется {next}.', '现在可以编写：{ready}。两者写好后即可编写 {next}。'],
    unlockOne: ['Can be written now: {ready}. Writing it unlocks {next}.', 'Сейчас можно писать: {ready}. После него откроется {next}.', '现在可以编写：{ready}。写好后即可编写 {next}。'],
    artifactsUnknown: ['The artifacts are not known: this change uses a schema that could not be read.', 'Артефакты неизвестны: не удалось прочитать схему этого изменения.', '工件未知：无法读取此变更使用的架构。'],
    mapTooLarge: ['This change is too large to draw on the Map. List shows its tasks.', 'Изменение слишком велико для карты. Его задачи показаны в списке.', '此变更过大，无法绘制依赖图。可在列表中查看其任务。'],
    tasksNotKnown: ['tasks not known', 'задачи неизвестны', '任务未知'],
  };
  for (const [key, [en, ru, zh]] of Object.entries(approved)) assert.deepEqual(mapViewStrings[key as keyof typeof mapViewStrings], { en, ru, 'zh-CN': zh }, key);
});

test('every word the Map shows is plain: no internal terms, in any language', () => {
  const texts = Object.values(mapViewStrings).flatMap(entry => Object.values(entry));
  for (const r of [proposalOnly(), customSchema(), skippedSpecs(), oneMissing()]) for (const language of LANGUAGES) {
    const map = changeMap(r, complete, language, 'rail');
    assert.ok(map.known);
    texts.push(unlockLine(map.projection, language) ?? '', ...Object.values(map.model.copy), ...map.model.cards.flatMap(c => [c.title, c.word, c.keyWord, c.name, c.after?.named ?? '', c.after?.counted ?? '']));
  }
  for (const text of texts) {
    assert.deepEqual(internalCopy(text), [], text);
    assert.doesNotMatch(text, /\b(?:store|coverage|source|reported|at least)\b/iu, text);
  }
});

// --- cards, arrows and the unlock line from the pinned replies ---------------------------------------------------

test('proposal only: specs and design can be written, tasks waits on both, and the line says writing both unlocks tasks', () => {
  const r = proposalOnly(), cards = cardsOf(r);
  assert.deepEqual(cards.map(c => [c.id, c.kind, c.title, c.mark, c.word, c.outside ?? false]), [
    ['card-0', 'artifact', 'Proposal', 'done', 'Written', false], ['card-1', 'artifact', 'Specs', 'ready', 'Can be written now', true],
    ['card-2', 'artifact', 'Design', 'ready', 'Can be written now', true], ['card-3', 'artifact', 'Tasks', 'waiting', 'Waiting', true],
  ], 'an unwritten document looks unwritten, and no group stands for tasks nobody wrote');
  const tasks = cards[3]!;
  // Two prerequisites still missing: a count on the card, both arrows, both names in its accessible name.
  assert.deepEqual(tasks.after, { named: null, counted: 'After 2 artifacts' });
  assert.deepEqual(tasks.requires, ['card-1', 'card-2']);
  assert.equal(tasks.name, 'Tasks. Waiting. After: Specs, Design.');
  assert.equal(unlockLine(known(r), 'en'), 'Can be written now: Specs, Design. Writing both unlocks Tasks.');
  assert.equal(unlockLine(known(r), 'ru'), 'Сейчас можно писать: Спецификации, Дизайн. Когда будут оба, откроется Задачи.');
  assert.equal(unlockLine(known(r), 'zh-CN'), '现在可以编写：规范、设计。两者写好后即可编写 任务。');
  assert.equal(cardsOf(r, 'ru')[3]!.after!.counted, 'После 2 артефактов');
  assert.equal(cardsOf(r, 'zh-CN')[3]!.name, '任务。等待中。前置：规范、设计。');
});

test('an archived change has nothing left to write: a document without a file is only not written', () => {
  const r = proposalOnly(), archived = { ...r, identity: { ...r.identity, archive: '2026-01-02-add-export' } } as ChangeReading;
  const map = changeMap(archived, complete, 'en', 'rail');
  assert.ok(map.known);
  assert.deepEqual(map.model.cards.map(c => [c.title, c.mark, c.word, c.after]), [['Proposal', 'done', 'Written', null], ['Specs', 'pending', 'Not written', null], ['Design', 'pending', 'Not written', null], ['Tasks', 'pending', 'Not written', null]]);
  assert.equal(map.model.cards[3]!.name, 'Tasks. Not written.');
});

test('custom schema: long names keep their full wording in the accessible name, and the task groups come after what the schema asks for before them', () => {
  const r = customSchema(), cards = cardsOf(r);
  assert.deepEqual(cards.map(c => [c.kind, c.mark]), [['artifact', 'done'], ['artifact', 'done'], ['artifact', 'done'], ['artifact', 'ready'], ['part', 'pending'], ['part', 'pending']]);
  assert.deepEqual(cards.map(c => c.requires), [[], ['card-0'], ['card-1'], ['card-2'], ['card-2'], ['card-2']], 'one group is never said to come after the other');
  assert.ok(cards.every(c => c.after === null), 'nothing waits');
  assert.equal(cards[1]!.name, `${LONG}. Written.`);
  assert.deepEqual([cards[4]!.number, cards[4]!.title, cards[4]!.word, cards[4]!.ticks], [1, 'Export core', '1 left', { done: 2, total: 3 }]);
  assert.equal(cards[4]!.name, '1. Export core. 2 of 3 done.');
  assert.doesNotMatch(cards.slice(4).map(c => `${c.word} ${c.name}`).join(' '), /ready|started|progress/i, 'a file says nothing of work that runs');
  assert.equal(byTitle(r, 'Export core', 'ru').word, 'осталось: 1');
  assert.equal(unlockLine(known(r), 'en'), 'Can be written now: release-notes-draft.');
  const map = changeMap(r, complete, 'en', 'rail');
  assert.ok(map.known);
  assert.deepEqual(map.model.current, ['card-3', 'card-4', 'card-5']);
  assert.match(map.model.copy.arrows, /not a prerequisite/);
});

test('a group of tasks waits while what the schema asks for is missing; done is done; tasks not all known are one card without a count', () => {
  const documents = [art('proposal', [], 'done'), art('design', ['proposal'], 'ready')];
  const waiting = cardsOf(reading('early', documents, ['design'], tracked(3, 5))).filter(c => c.kind === 'part');
  assert.deepEqual(waiting.map(c => [c.mark, c.word, c.after?.named ?? null]), [['done', 'Done', null], ['waiting', 'Waiting', 'After: Design']]);
  assert.deepEqual(waiting.map(c => c.settled), [true, false]);
  const lower: TaskCounts = { tracking: 'tracked', checked: 2, total: null, exact: false }, loose = cardsOf(reading('cut', documents, ['proposal'], lower)).filter(c => c.kind === 'part');
  assert.deepEqual(loose.map(c => [c.title, c.word, c.mark, c.ticks]), [['Apply tasks', '2+ tasks done', 'unknown', undefined]]);
  assert.equal(cardsOf(reading('none', documents, ['proposal'], { tracking: 'none', checked: 0, total: null, exact: true })).length, 2, 'no list of tasks, no card for one');
});

test('a wide schema is drawn: an artifact may need more prerequisites than a plan task, and every one is an arrow; plans keep their limit', () => {
  const map = changeMap(wideSchema(), complete, 'en', 'rail');
  assert.ok(map.known);
  const bundle = map.model.cards.find(c => c.title === 'bundle')!;
  assert.equal(bundle.requires.length, WIDE);
  const items = map.model.cards.map(c => ({ id: c.id, kind: 'task' as const, status: 'pending' as const, parentId: null, dependencies: c.requires }));
  const metrics = { width: 220, height: 100, columnGap: 70, rowGap: 25 };
  const layout = new DependencyMapLayout().compute(items, metrics, 600, suppliedGraphItems);
  assert.equal(layout.edges.filter(([, to]) => to === bundle.id).length, WIDE, 'one arrow per prerequisite');
  assert.equal(layout.positions.size, map.model.cards.length);
  assert.throws(() => new DependencyMapLayout().compute(items, metrics, 600), 'a plan graph keeps its per-task limit');
  // Still refused: a prerequisite that is not a card, a repeated card, and a cycle.
  const one = (dependencies: string[]) => ({ id: 'a', kind: 'task' as const, status: 'pending' as const, parentId: null, dependencies });
  assert.throws(() => suppliedGraphItems([one(['missing'])]));
  assert.throws(() => suppliedGraphItems([one([]), one([])]));
  assert.throws(() => new DependencyMapLayout().compute([one(['b']), { ...one(['a']), id: 'b' }], metrics, 600, suppliedGraphItems));
});

test('skipped artifact: says skipped, its arrow stays (quiet and dashed), and nothing waits on it', () => {
  const r = skippedSpecs(), cards = cardsOf(r);
  const specs = cards.find(c => c.title === 'Specs')!, tasks = cards.find(c => c.title === 'Tasks')!;
  assert.deepEqual([specs.mark, specs.word, specs.settled, specs.skipped], ['skipped', 'Skipped', true, true]);
  assert.equal(tasks.mark, 'done');
  assert.ok(tasks.requires.includes(specs.id), 'the arrow from a skipped prerequisite is still drawn');
  assert.equal(specs.outside, undefined, 'and it is not drawn as one that is missing');
  assert.equal(unlockLine(known(r), 'en'), null, 'nothing is left to write');
  // A task list fully checked does not hide an artifact that can still be written.
  assert.equal(unlockLine(known(fromPin('custom-schema/status-change-add-export.json', 'add-export', tracked(5, 5))), 'en'), 'Can be written now: release-notes-draft.');
  // Waiting on design alone: the skipped one is neither counted nor named.
  const waiting = reading('trim-notes', [art('proposal', [], 'done'), art('specs', ['proposal'], 'skipped'), art('design', ['proposal'], 'ready'), art('tasks', ['specs', 'design'], 'blocked', ['specs', 'design'])], ['tasks'], notWritten);
  const card = byTitle(waiting, 'Tasks');
  assert.deepEqual(card.after, { named: 'After: Design', counted: 'After 1 artifact' });
  assert.equal(card.name, 'Tasks. Waiting. After: Design.');
  assert.equal(card.requires.length, 2, 'arrows come from every prerequisite');
});

/** One change read again with its artifacts reshaped: the first reading, one without proposal, one without design. */
const reshaped = {
  three: () => reading('reshaped', [art('proposal', [], 'done'), art('design', ['proposal'], 'ready'), art('tasks', ['design'], 'blocked', ['design'])], ['tasks'], notWritten),
  withoutProposal: () => reading('reshaped', [art('design', [], 'ready'), art('tasks', ['design'], 'blocked', ['design'])], ['tasks'], notWritten),
  withoutDesign: () => reading('reshaped', [art('proposal', [], 'done'), art('tasks', ['proposal'], 'ready')], ['tasks'], notWritten),
};

test('card ids follow the artifact across readings: kept while it stays, never given to another artifact, never its name', () => {
  const ids = new ChangeCardIds('scope');
  const idsOf = (r: ChangeReading) => Object.fromEntries(changeMapCards(known(r), changeParts(r), 'en', ids).cards.map(c => [c.title, c.id]));
  assert.deepEqual(idsOf(reshaped.three()), { Proposal: 'card-0', Design: 'card-1', Tasks: 'card-2' });
  assert.deepEqual(idsOf(reshaped.withoutProposal()), { Design: 'card-1', Tasks: 'card-2' }, 'a removed artifact leaves the others their ids');
  assert.deepEqual(idsOf(reshaped.withoutDesign()), { Proposal: 'card-3', Tasks: 'card-2' }, 'ids are never reused');
  const arrows = changeMapCards(known(reshaped.withoutDesign()), null, 'en', ids).cards.find(c => c.title === 'Tasks')!.requires;
  assert.deepEqual(arrows, ['card-3'], 'arrows use the same ids');
  // Without a change's ids, a reading numbers its cards afresh.
  assert.deepEqual(cardsOf(reshaped.withoutProposal()).map(c => c.id), ['card-0', 'card-1']);
  // A group keeps its card while its heading stays, whatever is ticked in it or added before it.
  const groups = new ChangeCardIds('scope'), of = (tasks: TaskRow[]) => { const r = reading('groups', [], [], { tracking: 'tracked', checked: tasks.filter(t => t.checked).length, total: tasks.length, exact: true }, { tasks }); return Object.fromEntries(changeMapCards(known(r), changeParts(r), 'en', groups).cards.map(c => [c.title, c.id])); };
  const at = (heading: string, line: number, checked = false): TaskRow => ({ number: line, text: `Task ${line}`, textTruncated: false, checked, file: 'tasks.md', line, heading });
  assert.deepEqual(of([at('Core', 3), at('Dialog', 6)]), { Core: 'card-0', Dialog: 'card-1' });
  assert.deepEqual(of([at('Plan', 3), at('Core', 6, true), at('Dialog', 9)]), { Plan: 'card-2', Core: 'card-0', Dialog: 'card-1' });
});

test('the prerequisite line: one missing is named when whole, otherwise a count with the right plural', () => {
  assert.equal(prerequisiteLine([], 'en'), null);
  assert.deepEqual(prerequisiteLine(['design'], 'en'), { named: 'After: Design', counted: 'After 1 artifact' });
  assert.deepEqual(prerequisiteLine(['a', 'b'], 'en'), { named: null, counted: 'After 2 artifacts' });
  assert.equal(prerequisiteLine(Array.from({ length: 21 }, (_, n) => `a${n}`), 'ru')!.counted, 'После 21 артефакта');
  assert.equal(prerequisiteLine(Array.from({ length: 11 }, (_, n) => `a${n}`), 'ru')!.counted, 'После 11 артефактов');
  assert.equal(prerequisiteLine(['a', 'b', 'c'], 'zh-CN')!.counted, '前置：3 个工件');
  // A name the label cap already cut is never named.
  assert.equal(prerequisiteLine(['x'.repeat(120)], 'en')!.named, null);
  assert.equal(byTitle(oneMissing(), 'release-notes').after!.named, `After: ${LONG}`, 'whether it fits is measured on the card');
});

test('names are cleaned: a direction override in an artifact name never reaches a card or its accessible name', () => {
  const r = reading('odd', [art('proposal', [], 'done'), art('spe‮cs', ['proposal'], 'blocked', ['proposal'])], ['spe‮cs'], notWritten);
  for (const card of cardsOf(r)) assert.doesNotMatch(`${card.title}${card.name}${card.after?.named ?? ''}`, /‮/u);
});

test('unknown artifacts: a schema that could not be read says so and why; any other gap says they could not be read; no graph is drawn', () => {
  const schema = reading('custom', null, ['tasks'], notWritten, { gaps: [{ reason: 'schema-unresolved' }] as ChangeReading['gaps'] });
  const map = changeMap(schema, { complete: false, reasons: ['schema-unresolved'] }, 'en', 'rail');
  assert.deepEqual(map, { known: false, text: 'The artifacts are not known: this change uses a schema that could not be read.' });
  assert.equal(unknownText('budget-reached', 'ru'), 'Изменение слишком велико для карты. Его задачи показаны в списке.');
  assert.equal(unknownText(null, 'zh-CN'), '工件未知：无法读取。');
});

test('a prerequisite that is not an artifact of the reading makes the artifacts not known, never a map with its arrow dropped', () => {
  const unread = 'The artifacts are not known: they could not be read.';
  const listed = [art('proposal', [], 'done'), art('design', ['proposal'], 'ready')];
  assert.ok(changeMap(reading('whole', listed, ['design'], notWritten), complete, 'en', 'rail').known, 'every prerequisite listed: drawn');
  // The apply step waits on an artifact the reading does not list: a waiting Apply card with no arrow in.
  assert.deepEqual(changeMap(reading('apply-unlisted', listed, ['design', 'notes'], notWritten), complete, 'en', 'rail'), { known: false, text: unread });
  // An artifact needs one the reading does not list.
  const needs = [...listed, art('tasks', ['design', 'notes'], 'blocked', ['design', 'notes'])];
  assert.deepEqual(changeMap(reading('artifact-unlisted', needs, ['tasks'], notWritten), complete, 'en', 'rail'), { known: false, text: unread });
});

// --- plan maps keep their own presentation, and Work Status keeps no map code -------------------------------------

test('every card title keeps two lines, and the plan paint never takes the attributes of a change card', () => {
  assert.doesNotMatch(MAP_CSS, /line-clamp:\s*[3-9]/u);
  assert.match(MAP_CSS, /\.ap-map-card-title\{[^}]*-webkit-line-clamp:2/u, 'two lines');
  const plan = read('ui/shared/dependency-map-plan.ts');
  assert.ok(plan.length > 1000);
  assert.doesNotMatch(plan, /\bcard:\s|data-card|data-after/u, 'the plan paint sets neither attribute');
});

test('Work Status links the Map slot without any map code', () => {
  assert.equal(STATUS_MAP_RUNTIME.test(read('ui/shared/openspec-map-view.ts')), false);
});

// --- rendered: cards fit, arrows drawn, tools, focus ----------------------------------------------------------------

const chromium = process.env.CHROMIUM_PATH;
const ENTRY = `
import { mapView } from ${JSON.stringify(fileURLToPath(new URL('../../ui/shared/openspec-map-view.ts', import.meta.url)))};
import { createMapFrame } from ${JSON.stringify(fileURLToPath(new URL('../../ui/shared/dependency-map-frame.ts', import.meta.url)))};
import { createDependencyMapView } from ${JSON.stringify(fileURLToPath(new URL('../../ui/shared/dependency-map-view.ts', import.meta.url)))};
import { DependencyMapLayout } from ${JSON.stringify(fileURLToPath(new URL('../../ui/shared/dependency-map-layout.ts', import.meta.url)))};
// The production path: a surface's plan map frame registers the change map renderer.
createMapFrame('rail', () => {});
const frames = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 30))));
function measure(root) {
  return [...root.querySelectorAll('.ap-map-card')].map(card => {
    const style = getComputedStyle(card), title = card.querySelector('.ap-map-card-title'), word = card.querySelector('.ap-map-card-word');
    const after = card.querySelector('.ap-map-card-prerequisite'), line = parseFloat(getComputedStyle(title).lineHeight);
    const bottom = Math.max(...[...card.children].map(k => k.offsetTop + k.offsetHeight));
    return {
      id: card.dataset.task, card: card.dataset.card ?? null, label: card.getAttribute('aria-label'), title: title.textContent,
      titleLines: Math.round(title.clientHeight / line), overflow: bottom - (card.clientHeight - parseFloat(style.paddingBottom)),
      wordFits: !word || word.scrollWidth <= word.clientWidth, after: after ? after.textContent : null, afterFits: after ? after.scrollWidth <= after.clientWidth : true,
      box: [card.offsetLeft, card.offsetTop, card.offsetWidth, card.offsetHeight],
    };
  });
}
/** What the shell holds as selected, by change. */
const chosen = new Map();
globalThis.qa = {
  async change(spec) {
    document.documentElement.lang = spec.locale;
    if (spec.coarse) document.documentElement.dataset.devicePointer = 'coarse'; else delete document.documentElement.dataset.devicePointer;
    const root = document.getElementById('root');
    root.style.width = spec.width + 'px';
    const scopeKey = spec.scopeKey ?? JSON.stringify([spec.locale, spec.width, spec.reading.identity.name]);
    const read = spec.loading ? { state: 'loading' } : { state: 'ready', value: { reading: spec.reading, completeness: { complete: true, reasons: [] } }, at: 0 };
    const slot = { locale: spec.locale, placement: spec.placement, calls: { refresh() {}, announce() {} }, change: {
      scopeKey, identity: spec.reading.identity, change: read, selected: chosen.get(scopeKey) ?? null, documents: { select() {} },
      select(key, quiet) { chosen.set(scopeKey, key); if (!quiet) void globalThis.qa.change(spec); },
    } };
    mapView.sync({ scopeKey });
    root.replaceChildren(mapView.renderMap(slot));
    await frames(); await frames();
    const map = root.querySelector('[data-testid="map-region"]');
    return {
      cards: measure(root), next: [...root.querySelectorAll('.ap-map-strip [data-testid="tool-next"]')].map(at => at.getAttribute('aria-label')),
      edges: [...root.querySelectorAll('path.ap-map-edge')].map(p => [p.dataset.from, p.dataset.to, p.dataset.tone, p.dataset.skipped ?? null]),
      follow: !!root.querySelector('[data-testid="map-follow-working"]'),
      fit: (b => b && [b.getAttribute('aria-label'), b.title])(root.querySelector('[data-testid="map-fit-all"]')),
      compact: map?.dataset.compact === '', region: map?.getAttribute('aria-label') ?? null, viewport: map?.querySelector('[data-testid="map-viewport"]')?.clientWidth ?? 0,
    };
  },
  async plan(title) {
    const root = document.getElementById('root');
    root.style.width = '600px';
    const layout = new DependencyMapLayout().compute([{ id: 't1', kind: 'task', status: 'pending', parentId: null, dependencies: [] }], { width: 220, height: 100, columnGap: 70, rowGap: 25 }, 600);
    const items = [{ id: 't1', title, kind: 'task', status: 'pending', dependencies: [] }];
    const host = document.createElement('div'); root.replaceChildren(host);
    createDependencyMapView().render(host, {
      state: 'ready', current: true, frame: 'board', layout, facts: null, status: 'all', group: null, selected: null, language: 'en',
      picture: { detail: { plan: { key: 's/p', id: 'p', sourceId: 's', title: 'Plan', lifecycle: 'active', revision: 1, counts: {} }, detail: { items, relations: null } }, graph: { revision: 1 } },
      onSelect() {}, onStatus() {}, onGroup() {}, onRetry() {}, onList() {},
    });
    await frames();
    return measure(root);
  },
  // The shell's lifecycle hooks: another view shown, the reading retired, the change read again.
  hide: () => { mapView.sync(null); document.getElementById('root').replaceChildren(); },
  retire: () => { mapView.retire('close'); chosen.clear(); },
  refreshed: () => mapView.refreshed(),
  // The canvas is resized: the map repaints in place and focus stays on the same card or tool.
  async resize(width) {
    const before = document.activeElement;
    document.getElementById('root').style.width = width + 'px';
    await frames(); await frames();
    return { replaced: !!before && !before.isConnected, focus: globalThis.qa.focus() };
  },
  focus: () => { const a = document.activeElement; return a ? (a.dataset.task ?? a.dataset.testid ?? a.tagName) : null; },
  point: id => { const r = document.querySelector('.ap-map-card[data-task="' + id + '"]').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; },
  selected: () => document.querySelector('.ap-map-card[aria-current="true"]')?.dataset.task ?? null,
  title: id => document.querySelector('.ap-map-card[data-task="' + id + '"] .ap-map-card-title')?.textContent ?? null,
  idOf: title => [...document.querySelectorAll('.ap-map-card')].find(c => c.querySelector('.ap-map-card-title')?.textContent === title)?.dataset.task ?? null,
  announced: () => document.querySelector('[data-testid="map-announcer"]')?.textContent ?? '',
};
const style = document.createElement('style');
style.textContent = 'body{margin:0;font:13px/1.4 system-ui,sans-serif;--oc-border:#ccc;--oc-bg:#fff;--oc-fg:#111;--oc-muted:#555}';
document.head.append(style);
`;

test('rendered: every card fits its text at rail 900, 390 and 320 and phone 375 in three languages, with the arrows, tools and focus a change map has', { skip: chromium ? false : 'CHROMIUM_PATH is not set' }, async () => {
  const { launchChromium } = await import('./phone-cdp.ts');
  const base = process.platform === 'win32' ? tmpdir() : '/tmp/opencode';
  mkdirSync(base, { recursive: true });
  const scratch = mkdtempSync(join(base, 'openspec-map-'));
  const browser = await launchChromium(chromium!);
  try {
    const home = join(scratch, 'home'); mkdirSync(home);
    const entry = join(scratch, 'entry.ts'), bundle = join(scratch, 'entry.js'), page = join(scratch, 'index.html');
    writeFileSync(entry, ENTRY);
    const built = spawnSync('bun', ['run', 'bundle:guest', entry, bundle], {
      cwd: fileURLToPath(new URL('../../', import.meta.url)), env: { PATH: process.env.PATH, HOME: home, TMPDIR: scratch }, encoding: 'utf8', timeout: 120_000, maxBuffer: 4 * 1024 * 1024,
    });
    assert.equal(built.status, 0, built.error?.message ?? built.stderr);
    writeFileSync(page, '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script src="entry.js"></script></body></html>');
    const cdp = browser.page;
    await cdp.send('Runtime.enable'); await cdp.send('Page.enable');
    const evaluate = async <T>(expression: string): Promise<T> => {
      const result = await cdp.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
      return result.result.value as T;
    };
    const viewport = (width: number, mobile: boolean) => cdp.send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile });
    await viewport(390, false);
    const loaded = cdp.once('Page.loadEventFired');
    await cdp.send('Page.navigate', { url: pathToFileURL(page).href });
    await loaded;

    type Result = { cards: { id: string; card: string | null; label: string; title: string; titleLines: number; overflow: number; wordFits: boolean; after: string | null; afterFits: boolean; box: number[] }[]; next: string[]; edges: [string, string, string, string | null][]; follow: boolean; fit: [string, string] | null; region: string | null; compact: boolean; viewport: number };
    const frames = [{ width: 900, placement: 'rail', coarse: false }, { width: 390, placement: 'rail', coarse: false }, { width: 320, placement: 'rail', coarse: false }, { width: 375, placement: 'board-narrow', coarse: true }] as const;
    let compact = 0;
    const scenarios = { proposalOnly, customSchema, skippedSpecs, oneMissing, wideSchema };
    for (const frame of frames) for (const locale of LANGUAGES) for (const [name, make] of Object.entries(scenarios)) {
      await viewport(frame.width, frame.coarse);
      const r = make(), where = `${name} ${locale} ${frame.width}`;
      const got = await evaluate<Result>(`qa.change(${JSON.stringify({ reading: r, locale, width: frame.width, placement: frame.placement, coarse: frame.coarse })})`);
      const expected = changeMap(r, complete, locale, frame.placement);
      assert.ok(expected.known);
      assert.equal(got.cards.length, expected.model.cards.length, where);
      assert.equal(got.next.length, 1, `${where}: what comes next stands under the map`);
      assert.equal(got.follow, false, `${where}: no Follow work`);
      assert.deepEqual(got.fit, [expected.model.copy.fit, expected.model.copy.fit], `${where}: Fit is named`);
      assert.equal(got.region, expected.model.copy.region, where);
      // One arrow per prerequisite; quiet once it is written, dashed for a skipped one.
      const arrows = expected.model.cards.flatMap(c => c.requires.map(from => {
        const p = expected.model.cards.find(x => x.id === from)!;
        return [from, c.id, p.settled && !p.skipped ? 'quiet' : 'open', p.skipped ? 'true' : null];
      }));
      assert.deepEqual([...got.edges].sort(), [...arrows].sort(), `${where}: arrows`);
      for (const card of got.cards) {
        const model: (typeof expected.model.cards)[number] = expected.model.cards.find(c => c.id === card.id)!;
        const at = `${where} ${card.id}`;
        assert.equal(card.label, model.name, `${at}: full text in the accessible name`);
        assert.ok(card.overflow <= 1, `${at}: content ends ${card.overflow}px past the card's content box`);
        // Under a title of two lines a compact card has one line for the state: the name and the details have all of it.
        assert.ok(card.wordFits || got.compact && model.wraps && card.titleLines === 2, `${at}: status words fit`);
        assert.ok(card.afterFits, `${at}: prerequisite line fits (${card.after})`);
        assert.ok(card.titleLines <= 2, `${at}: ${card.titleLines} title lines`);
        assert.ok(model.after && !got.compact ? [model.after.named, model.after.counted].includes(card.after) : card.after === null, `${at}: named or counted (${card.after})`);
      }
      for (const [n, a] of got.cards.entries()) for (const b of got.cards.slice(n + 1)) {
        const apart = a.box[0]! + a.box[2]! <= b.box[0]! || b.box[0]! + b.box[2]! <= a.box[0]! || a.box[1]! + a.box[3]! <= b.box[1]! || b.box[1]! + b.box[3]! <= a.box[1]!;
        assert.ok(apart, `${where}: ${a.id} and ${b.id} overlap`);
      }
      // A compact card leaves the line to its name and details, which say it in full.
      if (got.compact) { compact++; continue; }
      if (name === 'proposalOnly') assert.equal(got.cards.find(c => c.id === 'card-3')!.after, expected.model.cards[3]!.after!.counted, `${where}: two missing is a count`);
      if (name === 'oneMissing') {
        const short = got.cards.find(c => c.title === artifactName('tasks', locale))!, long = got.cards.find(c => c.title === 'release-notes')!;
        assert.equal(short.after, prerequisiteLine(['design'], locale)!.named, `${where}: a short name is named`);
        assert.equal(long.after, prerequisiteLine([LONG], locale)!.counted, `${where}: a long name that does not fit is counted`);
      }
    }

    assert.ok(compact > 0 && compact < frames.length * LANGUAGES.length * Object.keys(scenarios).length, 'both sizes of card were seen');

    // A plan card keeps two title lines, whatever its title.
    const plan = await evaluate<Result['cards']>(`qa.plan(${JSON.stringify('A plan task whose title is long enough to need many lines on any card of this width at all')})`);
    assert.equal(plan[0]!.card, null);
    assert.equal(plan[0]!.titleLines, 2, 'plan card title clamp');

    // Focus survives a selection's repaint: a click, Enter on the focused card, and an arrow move.
    await viewport(390, false);
    const r = proposalOnly();
    await evaluate(`qa.change(${JSON.stringify({ reading: r, locale: 'en', width: 390, placement: 'rail', coarse: false })})`);
    const [x, y] = await evaluate<[number, number]>(`qa.point('card-1')`);
    for (const type of ['mousePressed', 'mouseReleased']) await cdp.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
    await evaluate('new Promise(r => setTimeout(r, 80))');
    assert.equal(await evaluate('qa.selected()'), 'card-1');
    assert.equal(await evaluate('qa.focus()'), 'card-1', 'click keeps focus on the card');
    for (const type of ['keyDown', 'keyUp']) await cdp.send('Input.dispatchKeyEvent', { type, key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 });
    await evaluate('new Promise(r => setTimeout(r, 80))');
    const moved = await evaluate<string>('qa.focus()');
    assert.notEqual(moved, 'card-1');
    assert.equal(await evaluate('qa.selected()'), moved, 'arrow move selects and focuses the same card');
    assert.match(await evaluate<string>('qa.announced()'), /^$|Waiting|Can be written now|Written/u);
    for (const type of ['keyDown', 'keyUp']) await cdp.send('Input.dispatchKeyEvent', { type, key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await evaluate('new Promise(r => setTimeout(r, 80))');
    assert.equal(await evaluate('qa.selected()'), null);
    assert.equal(await evaluate('qa.focus()'), moved, 'clearing keeps focus on the card');

    // Pan, zoom and selection belong to one change in one worktree: the same change elsewhere starts afresh.
    const here = { reading: r, locale: 'en', width: 390, placement: 'rail', coarse: false, scopeKey: 'worktree-a' };
    const there = { ...here, scopeKey: 'worktree-b' };
    await evaluate(`qa.change(${JSON.stringify(here)})`);
    const [cx, cy] = await evaluate<[number, number]>(`qa.point('card-2')`);
    for (const type of ['mousePressed', 'mouseReleased']) await cdp.send('Input.dispatchMouseEvent', { type, x: cx, y: cy, button: 'left', clickCount: 1 });
    await evaluate('new Promise(r => setTimeout(r, 80))');
    assert.equal(await evaluate('qa.selected()'), 'card-2');
    // Another view shown and back: the map left and returns as it was.
    await evaluate('qa.hide()');
    await evaluate(`qa.change(${JSON.stringify(here)})`);
    assert.equal(await evaluate('qa.selected()'), 'card-2', 'leaving the Map keeps its selection');
    await evaluate(`qa.change(${JSON.stringify(there)})`);
    assert.equal(await evaluate('qa.selected()'), null, 'another worktree does not share the selection');
    // A retired reading forgets everything.
    await evaluate(`qa.change(${JSON.stringify(here)})`);
    await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: cx, y: cy, button: 'left', clickCount: 1 });
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: cx, y: cy, button: 'left', clickCount: 1 });
    await evaluate('new Promise(r => setTimeout(r, 80))');
    assert.equal(await evaluate('qa.selected()'), 'card-2');
    await evaluate('qa.retire()');
    await evaluate(`qa.change(${JSON.stringify(here)})`);
    assert.equal(await evaluate('qa.selected()'), null, 'a retired reading starts afresh');
    // Refresh: the focused card is focused again once the reply is drawn.
    await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: cx, y: cy, button: 'left', clickCount: 1 });
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: cx, y: cy, button: 'left', clickCount: 1 });
    await evaluate('new Promise(r => setTimeout(r, 80))');
    assert.equal(await evaluate('qa.focus()'), 'card-2');
    await evaluate('qa.refreshed()');
    await evaluate(`qa.change(${JSON.stringify({ ...here, loading: true })})`);
    assert.notEqual(await evaluate('qa.focus()'), 'card-2', 'the loading paint has no cards');
    await evaluate(`qa.change(${JSON.stringify(here)})`);
    assert.equal(await evaluate('qa.focus()'), 'card-2', 'focus returns to the card after Refresh');
    assert.equal(await evaluate('qa.selected()'), 'card-2', 'and the selection is kept');
    // A resized canvas repaints the map in place: focus stays on the card, then on a tool.
    assert.deepEqual(await evaluate('qa.resize(340)'), { replaced: true, focus: 'card-2' }, 'a resize keeps focus on the card');
    await evaluate(`document.querySelector('[data-testid="map-fit-all"]').focus()`);
    assert.deepEqual(await evaluate('qa.resize(390)'), { replaced: true, focus: 'map-fit-all' }, 'a resize keeps focus on the tool');

    // A Refresh that reshapes the artifacts keeps the selection and focus on the same artifact. One that removes the
    // selected artifact retires its selection, and never moves it to whichever artifact now stands in its place.
    const reshape = (r: ChangeReading) => evaluate(`qa.change(${JSON.stringify({ reading: r, locale: 'en', width: 390, placement: 'rail', coarse: false, scopeKey: 'reshaped' })})`);
    await reshape(reshaped.three());
    const design = await evaluate<string>(`qa.idOf('Design')`);
    const [dx, dy] = await evaluate<[number, number]>(`qa.point(${JSON.stringify(design)})`);
    for (const type of ['mousePressed', 'mouseReleased']) await cdp.send('Input.dispatchMouseEvent', { type, x: dx, y: dy, button: 'left', clickCount: 1 });
    await evaluate('new Promise(r => setTimeout(r, 80))');
    assert.equal(await evaluate(`qa.title(qa.selected())`), 'Design');
    await evaluate('qa.refreshed()');
    await reshape(reshaped.withoutProposal());
    assert.equal(await evaluate(`qa.title(qa.selected())`), 'Design', 'design is still selected once proposal is gone');
    assert.equal(await evaluate(`qa.title(qa.focus())`), 'Design', 'and still focused');
    await evaluate('qa.refreshed()');
    await reshape(reshaped.withoutDesign());
    assert.equal(await evaluate(`qa.idOf('Design')`), null);
    assert.equal(await evaluate('qa.selected()'), null, 'a document that is gone takes its selection with it, as in every other project plan');
    assert.equal(await evaluate(`qa.title(qa.focus())`), 'Tasks', 'focus goes to the next card, not to the one in its old place');
    assert.deepEqual(cdp.errors, []);
  } finally {
    await browser.stop();
    rmSync(scratch, { recursive: true, force: true });
  }
});
