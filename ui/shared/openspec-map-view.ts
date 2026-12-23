// Slot: Map for a change. One card for each document its schema asks for and one for each group of its tasks, with its ticks. An
// arrow runs only where the schema records what comes first; a document that is not written yet looks and reads so. Under the
// map stand the documents as pages and what comes next.
//
// This module holds the words and the card facts; it draws no map itself. The map is drawn by the existing
// dependency-map renderer, which registers itself here (`registerChangeMap`). That renderer is part of the rail and
// board bundles only, so this slot, which every surface links through the shell, keeps the map code out of Work Status.
import { button, el, testid } from './components.ts';
import { recovers } from './focus-handoff.ts';
import { loadingBlock } from './notices.ts';
import type { InterfaceLanguage } from './i18n.ts';
import { changeParts, documentChoices, labelFor, projectArtifacts, type ArtifactCard, type ArtifactProjection, type ChangePart } from './openspec.ts';
import { artifactName, changePages, documentLabel, isPartDone, partLines, partTitle } from './openspec-pages.ts';
import { openSpecRecovery } from './openspec-recovery.ts';
import type { MapSlot, MapViewModule } from './openspec-shell.ts';
import { statusMark } from './primitives.ts';
import { psay } from './project-plans-copy.ts';
import type { NextCard } from './next-cards.ts';
import { planStrip } from './project-plans-pages.ts';
import { linkSection, type LinkLine } from './project-plans-parts.ts';
import { groupMark, MINI_MAX, tickList, type MiniTask } from './project-plans-visuals.ts';
import type { Placement } from './project-plans-scope.ts';
import type { SuppliedMapCard, SuppliedMapCopy, SuppliedMapModel, SuppliedMapRenderer } from './dependency-map-supplied.ts';
import type { ChangeReading, ChangeReply, Completeness, ReasonCode } from '../../shared/openspec.ts';

const t = (en: string, ru: string, zh: string) => ({ en, ru, 'zh-CN': zh });

/** The Map's words. The card, apply and unlock strings are the approved ones; the rest name the map's own controls for artifacts. */
export const mapViewStrings = {
  cardWritten: t('Written', 'Написано', '已写好'),
  cardNever: t('Not written', 'Не написано', '未编写'),
  cardReady: t('Can be written now', 'Можно писать', '现在可以编写'),
  cardWaiting: t('Waiting', 'Ждёт', '等待中'),
  cardSkipped: t('Skipped', 'Пропущено', '已跳过'),
  cardAfter: t('After: {list}', 'После: {list}', '前置：{list}'),
  cardAfterMany: t('After {n} artifacts', 'После {n} артефактов', '前置：{n} 个工件'),
  /** Russian only: a count ending in 1 (not 11) takes the singular, as in "После 21 артефакта". */
  cardAfterManyOne: t('After {n} artifacts', 'После {n} артефакта', '前置：{n} 个工件'),
  cardAfterOneCount: t('After 1 artifact', 'После 1 артефакта', '前置：1 个工件'),
  applyTitle: t('Apply tasks', 'Выполнение задач', '执行任务'),
  partLeft: t('{n} left', 'осталось: {n}', '剩余 {n} 项'),
  partDone: t('Done', 'Готово', '已完成'),
  applyCountLower: t('{d}+ tasks done', 'выполнено задач: {d}+', '已完成任务 {d}+'),
  tasksNotKnown: t('tasks not known', 'задачи неизвестны', '任务未知'),
  unlockBoth: t('Can be written now: {ready}. Writing both unlocks {next}.', 'Сейчас можно писать: {ready}. Когда будут оба, откроется {next}.', '现在可以编写：{ready}。两者写好后即可编写 {next}。'),
  unlockOne: t('Can be written now: {ready}. Writing it unlocks {next}.', 'Сейчас можно писать: {ready}. После него откроется {next}.', '现在可以编写：{ready}。写好后即可编写 {next}。'),
  unlockAll: t('Can be written now: {ready}. Writing all of them unlocks {next}.', 'Сейчас можно писать: {ready}. Когда будут все, откроется {next}.', '现在可以编写：{ready}。全部写好后即可编写 {next}。'),
  writableOnly: t('Can be written now: {ready}.', 'Сейчас можно писать: {ready}.', '现在可以编写：{ready}。'),
  artifactsUnknown: t('The artifacts are not known: this change uses a schema that could not be read.', 'Артефакты неизвестны: не удалось прочитать схему этого изменения.', '工件未知：无法读取此变更使用的架构。'),
  mapTooLarge: t('This change is too large to draw on the Map. List shows its tasks.', 'Изменение слишком велико для карты. Его задачи показаны в списке.', '此变更过大，无法绘制依赖图。可在列表中查看其任务。'),
  artifactsUnread: t('The artifacts are not known: they could not be read.', 'Артефакты неизвестны: их не удалось прочитать.', '工件未知：无法读取。'),
  tryAgain: t('Try again', 'Повторить', '重试'),
  artifactMap: t('Artifact map', 'Карта артефактов', '工件依赖图'),
  fit: t('Show the whole change', 'Показать всё изменение', '显示整个变更'),
  helpTitle: t('Map help', 'Справка по карте', '依赖图帮助'),
  helpArrows: t('Arrows run from a document to what needs it, as the schema of this change records it. The order of the task groups is the order in the file, not a prerequisite. Dash: skipped · Green: written.', 'Стрелка ведёт от документа к тому, для чего он нужен, как это записано в схеме изменения. Группы задач стоят по порядку в файле, это не условие. Пунктирная стрелка: документ пропущен · Зелёная: документ написан.', '箭头从文档指向依赖它的内容，依据此变更的架构记录。任务组按文件中的顺序排列，并非前置条件。虚线：已跳过 · 绿色：已写好。'),
  sectionAfter: t('After', 'После', '前置'),
  sectionUnlocks: t('Needed for', 'Нужен для', '供以下内容使用'),
  selected: t('Selected card', 'Выбранная карточка', '所选卡片'),
  close: t('Close details', 'Закрыть сведения', '关闭详情'),
  description: t('Use the arrow keys to move between cards, Enter to open one and Escape to close it.', 'Клавиши со стрелками перемещают между карточками, Enter открывает карточку, Escape закрывает её.', '使用方向键在卡片间移动，按 Enter 打开，按 Escape 关闭。'),
  focused: t('Focused current work.', 'Показана текущая работа.', '已聚焦当前工作。'),
  moved: t('That card is no longer on the map. Moved to the next card.', 'Этой карточки больше нет на карте. Фокус перенесён на следующую.', '该卡片已不在此图中，已移至下一张卡片。'),
} as const;

/** Artifact counts with their noun: English one/other, Russian one/few/many, Chinese with its measure word. */
const ARTIFACTS: Record<InterfaceLanguage, (n: number) => string> = {
  en: n => `${n} ${n === 1 ? 'artifact' : 'artifacts'}`,
  ru: n => `${n} ${russianForm(n, 'артефакт', 'артефакта', 'артефактов')}`,
  'zh-CN': n => `${n} 个工件`,
};
function russianForm(n: number, one: string, few: string, many: string) {
  const ten = n % 10, hundred = n % 100;
  return ten === 1 && hundred !== 11 ? one : ten >= 2 && ten <= 4 && (hundred < 12 || hundred > 14) ? few : many;
}
const say = (key: keyof typeof mapViewStrings, language: InterfaceLanguage, vars: Record<string, string | number> = {}) =>
  mapViewStrings[key][language].replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k] ?? `{${k}}`));
const listOf = (names: readonly string[], language: InterfaceLanguage) => names.join(language === 'zh-CN' ? '、' : ', ');
/** Parts joined into sentences; each ends once (a part that already ends a sentence is not ended again). */
const sentences = (parts: readonly string[], language: InterfaceLanguage) => {
  const end = language === 'zh-CN' ? '。' : '.';
  return parts.filter(Boolean).map(p => /[.!?。！？]$/u.test(p) ? p : p + end).join(language === 'zh-CN' ? '' : ' ');
};

// ---------------------------------------------------------------------------------------------
// What the renderer draws
// ---------------------------------------------------------------------------------------------

/** Marks the map already has: a written artifact reads as done. A group of tasks is done or not: its file says nothing of work that runs. */
export type ChangeCardMark = 'done' | 'ready' | 'waiting' | 'skipped' | 'pending' | 'unknown';
/** One card per artifact and one per task group (`card-<n>`). A written or skipped artifact is settled. */
export type ChangeMapCard = SuppliedMapCard & { kind: 'artifact' | 'part'; mark: ChangeCardMark };
export type ChangeMapModel = Omit<SuppliedMapModel, 'cards'> & { cards: ChangeMapCard[] };

let renderer: SuppliedMapRenderer | null = null;
/** The dependency-map renderer registers itself on the surfaces that carry it. */
export function registerChangeMap(next: SuppliedMapRenderer): void { renderer = next; }

// ---------------------------------------------------------------------------------------------
// Card facts, the prerequisite line and the unlock line (pure)
// ---------------------------------------------------------------------------------------------

const shorten = (text: string) => labelFor(text).text;

/** The prerequisite line of a card that still waits for `missing` (artifact ids, in the reading's order). */
export function prerequisiteLine(missing: readonly string[], language: InterfaceLanguage): ChangeMapCard['after'] {
  if (missing.length === 0) return null;
  // A name the label cap already cut does not fit by definition: only a whole name is named.
  if (missing.length === 1) { const label = labelFor(artifactName(missing[0]!, language)); return { named: label.shortened ? null : say('cardAfter', language, { list: label.text }), counted: say('cardAfterOneCount', language) }; }
  const n = missing.length, singular = language === 'ru' && n % 10 === 1 && n % 100 !== 11;
  return { named: null, counted: say(singular ? 'cardAfterManyOne' : 'cardAfterMany', language, { n }) };
}

type KnownProjection = Extract<ArtifactProjection, { known: true }>;

/** Said of the next document: what can be written now and what writing it unlocks; null when nothing can be written. */
export function unlockLine(projection: KnownProjection, language: InterfaceLanguage): string | null {
  const ready = projection.writableNow;
  if (ready.length === 0) return null;
  const next = [...projection.unlockedByWriting.map(id => shorten(artifactName(id, language))), ...(projection.applyUnlocked ? [say('applyTitle', language)] : [])];
  const vars = { ready: listOf(ready.map(id => shorten(artifactName(id, language))), language), next: listOf(next, language) };
  if (next.length === 0) return say('writableOnly', language, vars);
  return say(ready.length === 1 ? 'unlockOne' : ready.length === 2 ? 'unlockBoth' : 'unlockAll', language, vars);
}

const SCHEMA_REASONS: readonly ReasonCode[] = ['schema-unresolved', 'schema-not-default'];
/** Why no graph is drawn, in one sentence: the schema, or the artifacts themselves, could not be read. */
export function unknownText(reason: ReasonCode | null, language: InterfaceLanguage): string {
  if (reason === 'budget-reached') return say('mapTooLarge', language);
  return say(reason && SCHEMA_REASONS.includes(reason) ? 'artifactsUnknown' : 'artifactsUnread', language);
}

/** What a card stands for. Held as the selection, so it survives a reading that renumbers the cards. */
const artifactKey = (id: string) => JSON.stringify(['artifact', id]), partKey = (id: string) => JSON.stringify(['part', id]);
/**
 * Map-local card ids for one change, kept across its readings. A card keeps its id while what it stands for stays in the change,
 * and an id is never given to another one: a Refresh that adds, removes or reorders cards keeps the selection and focus, and what
 * is gone takes its selection with it. The id is never the thing's own name, which may hold any character.
 */
export class ChangeCardIds {
  private names = new Map<string, string>();
  private next = 0;
  readonly scope: string;
  constructor(scope = '') { this.scope = scope; }
  assign(names: readonly string[]): ReadonlyMap<string, string> {
    const kept = new Map<string, string>();
    for (const name of names) if (!kept.has(name)) kept.set(name, this.names.get(name) ?? `card-${this.next++}`);
    return this.names = kept;
  }
}

const CARD_WORD = { done: 'cardWritten', ready: 'cardReady', waiting: 'cardWaiting', skipped: 'cardSkipped' } as const;

/** Tasks that are known, but not in groups: a lower bound, or nothing at all of them. One card stands for them. */
const LOOSE = 'tasks';
/**
 * The map's cards from a projection and the change's task groups. A card's line and accessible name state only what it still waits
 * for (a written or skipped prerequisite is neither counted nor named); its arrows come from every prerequisite. A group comes
 * after what the schema asks for before the tasks, and after nothing where it records nothing.
 */
export function changeMapCards(projection: KnownProjection, parts: readonly ChangePart[] | null, language: InterfaceLanguage, cardIds: ChangeCardIds = new ChangeCardIds(), archived = false): { cards: ChangeMapCard[]; current: string[]; keys: ReadonlyMap<string, string> } {
  const { apply } = projection, loose = parts === null && (apply.tasks.kind === 'lower-bound' || apply.tasks.kind === 'unknown');
  const keys = cardIds.assign([...projection.cards.map(card => artifactKey(card.id)), ...(parts ?? []).map(part => partKey(part.id)), ...(loose ? [partKey(LOOSE)] : [])]);
  const settled = new Set(projection.cards.filter(c => c.state === 'done' || c.state === 'skipped').map(c => c.id));
  // Still missing: what the reading says the card waits for, less anything written or skipped. A waiting card whose reading
  // names nothing falls back to its prerequisites that are not settled.
  const stillMissing = (waitingOn: readonly string[], requires: readonly string[]) => (waitingOn.length ? waitingOn : requires).filter(id => !settled.has(id));
  const ids = (requires: readonly string[]) => [...new Set(requires.flatMap(id => keys.get(artifactKey(id)) ?? []))];
  const named = (word: string, missing: readonly string[]) => missing.length ? [word, say('cardAfter', language, { list: listOf(missing.map(id => artifactName(id, language)), language) })] : [word];
  // In an archived change nothing is still to be written: a document without a file was left out.
  // The one name of ours that is wider than a small card says where it may break.
  const cards = projection.cards.map((card: ArtifactCard): ChangeMapCard => {
    const never = archived && !settled.has(card.id), missing = card.state === 'waiting' && !never ? stillMissing(card.waitingOn, card.requires) : [], word = say(never ? 'cardNever' : CARD_WORD[card.state], language), name = artifactName(card.id, language);
    return {
      id: keys.get(artifactKey(card.id))!, kind: 'artifact', title: shorten(name).replace(/^Спецификации$/, 'Специфи\u00adкации'), mark: never ? 'pending' : card.state, word, keyWord: word,
      after: prerequisiteLine(missing, language), name: sentences([name, ...named(word, missing)], language),
      requires: ids(card.requires), settled: settled.has(card.id), skipped: card.state === 'skipped', wraps: card.state === 'ready' && !never, ...(settled.has(card.id) ? {} : { outside: true }),
    };
  });
  const waits = apply.state === 'waiting', missing = waits ? stillMissing(apply.waitingOn, apply.requires) : [], open: string[] = [];
  const add = (key: string, title: string, o: Pick<ChangeMapCard, 'mark' | 'word' | 'keyWord'> & { said: string; ticks?: { done: number; total: number } }) => {
    const id = keys.get(key)!, done = o.mark === 'done', left = waits && !done;
    if (!done && !waits) open.push(id);
    // The heading's own number stands apart: a small card leaves it out, so the words do not break after it.
    const [, digits, words] = /^([1-9]\d{0,3})\.\s+(\S.*)$/s.exec(title) ?? [];
    cards.push({
      id, kind: 'part', title: shorten(words ?? title), ...(digits ? { number: Number(digits) } : {}), mark: left ? 'waiting' : o.mark, word: left ? say('cardWaiting', language) : o.word, keyWord: left ? say('cardWaiting', language) : o.keyWord, after: left ? prerequisiteLine(missing, language) : null,
      name: sentences([title, o.said, ...(left ? named(say('cardWaiting', language), missing) : [])], language),
      requires: ids(apply.requires), settled: done, skipped: false, ...(o.ticks ? { ticks: o.ticks } : {}),
    });
  };
  for (const part of parts ?? []) {
    const total = part.tasks.length, done = isPartDone(part);
    add(partKey(part.id), partTitle(part, language), { mark: done ? 'done' : 'pending', word: done ? say('partDone', language) : say('partLeft', language, { n: total - part.done }), keyWord: done ? say('partDone', language) : psay('stateOpen', language), said: psay('counted', language, { d: part.done, t: total }), ticks: { done: part.done, total } });
  }
  if (loose) {
    const word = apply.tasks.kind === 'lower-bound' ? say('applyCountLower', language, { d: apply.tasks.checked }) : say('tasksNotKnown', language);
    add(partKey(LOOSE), say('applyTitle', language), { mark: 'unknown', word, keyWord: word, said: word });
  }
  return { cards, current: [...projection.writableNow.map(id => keys.get(artifactKey(id))!), ...open], keys };
}

export type ChangeMapReading =
  | { known: false; text: string }
  | { known: true; model: ChangeMapModel; projection: KnownProjection; parts: readonly ChangePart[] | null; /** Card ids by what they stand for. */ keys: ReadonlyMap<string, string> };

/**
 * Everything the slot shows for one reading, without drawing it. `scopeKey`: the shell's key of this change in its account and
 * folder; the map's pan and zoom belong to it. `ids`: the change's card ids across its readings (fresh when omitted).
 */
export function changeMap(reading: ChangeReading, completeness: Completeness, language: InterfaceLanguage, placement: Placement, scopeKey: string = JSON.stringify(reading.identity), ids: ChangeCardIds = new ChangeCardIds(scopeKey)): ChangeMapReading {
  const projection = projectArtifacts(reading, completeness);
  if (!projection.known) {
    const reason = projection.reason === 'budget-reached' && reading.artifacts === null ? null : projection.reason;
    return { known: false, text: unknownText(reason, language) };
  }
  if (!resolves(projection)) return { known: false, text: unknownText(null, language) };
  const parts = changeParts(reading), { cards, current, keys } = changeMapCards(projection, parts, language, ids, reading.identity.archive !== null);
  const artifacts = projection.cards.length, tasks = projection.apply.tasks;
  const copy: SuppliedMapCopy = {
    map: say('artifactMap', language),
    region: sentences([labelFor(reading.identity.name, Number.MAX_SAFE_INTEGER).text, ARTIFACTS[language](artifacts), ...(tasks.kind === 'counted' ? [psay('counted', language, { d: tasks.checked, t: tasks.total })] : [])], language),
    fit: say('fit', language),
    helpTitle: say('helpTitle', language), arrows: say('helpArrows', language), description: say('description', language),
    focused: say('focused', language), moved: say('moved', language),
  };
  return {
    known: true, projection, parts, keys,
    model: { key: JSON.stringify(['openspec-map', scopeKey]), kind: 'change', language, frame: placement === 'rail' ? 'rail' : 'board', cards, current, copy, packUnlinked: true },
  };
}
/**
 * Every prerequisite (and anything a card waits for) must be an artifact of this reading. One that is not cannot be drawn, and
 * dropping its arrow would show a card waiting on nothing: the artifacts are then not known.
 */
function resolves(projection: KnownProjection): boolean {
  const listed = new Set(projection.cards.map(card => card.id));
  return [...projection.cards, projection.apply].every(card => [...card.requires, ...card.waitingOn].every(name => listed.has(name)));
}

/** The small map of a change: its documents and, after them, its task groups. */
function drawing(reply: ChangeReply): MiniTask[] | null {
  const map = changeMap(reply.reading, reply.completeness, 'en', 'rail');
  if (!map.known || !map.model.cards.length || map.model.cards.length > MINI_MAX) return null;
  return map.model.cards.map(card => ({ id: card.id, dependencies: card.requires, mark: card.settled ? 'done' : 'open', ...(card.ticks ? { part: card.ticks.done / card.ticks.total } : {}) }));
}

// ---------------------------------------------------------------------------------------------
// The selected card, and what stands under the map
// ---------------------------------------------------------------------------------------------

type KnownMap = Extract<ChangeMapReading, { known: true }>;
/** An artifact's documents, and what comes before and after it; a group's tasks with their boxes. */
function details(id: string, map: KnownMap, slot: MapSlot, reading: ChangeReading, jump: (id: string) => void): HTMLElement {
  const { locale } = slot, { cards } = map.model, card = cards.find(at => at.id === id)!, box = el('div', 'ap-tp-selected'), line = el('p', 'ap-tp-state'), key = [...map.keys].find(([, at]) => at === id)![0];
  line.append(card.mark === 'pending' && card.ticks ? groupMark(card.ticks.done, card.ticks.total) : statusMark(card.mark, { decorative: true }), el('span', '', card.ticks ? psay('counted', locale, { d: card.ticks.done, t: card.ticks.total }) : card.word));
  const part = map.parts?.find(at => partKey(at.id) === key), artifact = map.projection.cards.find(at => artifactKey(at.id) === key);
  box.append(el('p', 'ap-map-inspector-title', part ? partTitle(part, locale) : artifact ? artifactName(artifact.id, locale) : card.title), line);
  if (part) box.append(tickList(partLines(part), 0, locale));
  if (artifact) {
    const choices = documentChoices(reading.documents), mine = choices.filter(choice => choice.artifact === artifact.id && choice.selectable);
    for (const choice of mine) {
      const open = testid(el('button', 'ap-link', documentLabel(choice, choices, locale)), 'openspec-map-document');
      open.type = 'button';
      open.addEventListener('click', () => slot.change.documents.select(choice.id));
      box.append(open);
    }
  }
  const link = (at: ChangeMapCard): LinkLine => ({ text: at.title, notes: [at.word], to: { id: `openspec-jump-${at.id}`, mark: at.mark, jump: () => jump(at.id) } });
  const after = linkSection('openspec-map-after', say('sectionAfter', locale), cards.filter(at => card.requires.includes(at.id)).map(link), locale);
  const before = linkSection('openspec-map-unlocks', say('sectionUnlocks', locale), cards.filter(at => at.requires.includes(id)).map(link), locale);
  box.append(...[after, before].filter((at): at is HTMLElement => at !== null));
  return box;
}
/** The documents as pages, and the next thing by what the schema records and the order of the task file: a document to write, else the first group that is not done. */
function strip(map: KnownMap, slot: MapSlot, reading: ChangeReading): HTMLElement | null {
  const { locale } = slot, { projection, parts } = map, next: NextCard[] = [], open = (key: string) => () => { if (!renderer?.open(map.keys.get(key)!)) slot.change.select(key); };
  const part = projection.apply.state === 'ready' ? parts?.find(at => !isPartDone(at)) : undefined, artifact = projection.writableNow[0];
  // An archived change has nothing left to be done.
  if (reading.identity.archive === null) {
    if (part) next.push({ key: partKey(part.id), heading: psay('next', locale), mark: groupMark(part.done, part.tasks.length), title: partTitle(part, locale), full: partTitle(part, locale), lines: partLines(part), more: 0, draft: null, open: open(partKey(part.id)) });
    else if (artifact !== undefined) { const name = artifactName(artifact, locale); next.push({ key: artifactKey(artifact), heading: psay('next', locale), mark: statusMark('ready', { decorative: true }), title: name, full: name, lines: [], more: 0, note: unlockLine(projection, locale), draft: null, open: open(artifactKey(artifact)) }); }
  }
  return planStrip({ pages: changePages(reading, locale), openPage: slot.change.documents.select, next }, locale);
}

// ---------------------------------------------------------------------------------------------
// The slot
// ---------------------------------------------------------------------------------------------

// The shown change's card ids: kept with the frame's pan, zoom and selection under the same key, replaced with them when
// another change is drawn, and dropped with them on retire.
let cardIds: ChangeCardIds | null = null;
const cardIdsFor = (scope: string) => cardIds?.scope === scope ? cardIds : (cardIds = new ChangeCardIds(scope));

export const mapView: MapViewModule = {
  // Called before every paint: null whenever this change's Map is not the view shown.
  sync(change) { if (!change) renderer?.hide(); },
  refreshed() { renderer?.refreshed(); },
  retire() { cardIds = null; renderer?.forget(); },
  close: () => renderer?.close() ?? false,
  drawing,
  renderMap(slot: MapSlot) {
    const { locale } = slot;
    const section = testid(el('section', 'ap-tp-map'), 'openspec-map');
    const note = (text: string) => { section.append(slot.viewSwitch, testid(el('p', 'ap-note', text), 'openspec-map-unknown')); return section; };
    const read = slot.change.change;
    if (read.state === 'loading') { section.append(slot.viewSwitch, loadingBlock(locale)); return section; }
    if (read.state === 'failed') { note(unknownText(null, locale)); recovers(button(section, 'openspec-map-retry', say('tryAgain', locale), slot.calls.refresh, 'ghost'), openSpecRecovery('[data-testid="openspec-map"] [data-testid="state-loading"]', 'openspec-change-name')); return section; }
    const map = changeMap(read.value.reading, read.value.completeness, locale, slot.placement, slot.change.scopeKey, cardIdsFor(slot.change.scopeKey));
    if (!map.known) return note(map.text);
    const { reading } = read.value, { change } = slot, keyOf = (id: string) => [...map.keys].find(([, at]) => at === id)?.[0] ?? null;
    const drawn = renderer?.draw({
      ...map.model, viewSwitch: slot.viewSwitch, strip: strip(map, slot, reading),
      selection: {
        id: change.selected === null ? null : map.keys.get(change.selected) ?? null, changed: id => change.select(id === null ? null : keyOf(id), true),
        title: say('selected', locale), close: say('close', locale), body: (id, jump) => details(id, map, slot, reading, jump),
      },
    }) ?? null;
    if (!drawn) return note(unknownText(null, locale));
    section.append(drawn);
    return section;
  },
};
