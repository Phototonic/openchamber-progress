// Slot: Map for a change. One card per artifact and one for the apply step, an arrow from every prerequisite, the
// status of each card in words, and one line that says what can be written now and what that unlocks.
//
// This module holds the words, the card facts and the line; it draws no map itself. The map is drawn by the existing
// dependency-map renderer, which registers itself here (`registerChangeMap`). That renderer is part of the rail and
// board bundles only, so this slot, which every surface links through the shell, keeps the map code out of Work Status.
import { button, el, testid } from './components.ts';
import { recovers } from './focus-handoff.ts';
import { loadingBlock } from './notices.ts';
import type { InterfaceLanguage } from './i18n.ts';
import { labelFor, projectArtifacts, type ArtifactCard, type ArtifactProjection } from './openspec.ts';
import { openSpecRecovery } from './openspec-recovery.ts';
import type { MapSlot, MapViewModule, Placement } from './openspec-shell.ts';
import type { ChangeReading, Completeness, ReasonCode } from '../../shared/openspec.ts';

const t = (en: string, ru: string, zh: string) => ({ en, ru, 'zh-CN': zh });

/** The Map's words. The card, apply and unlock strings are the approved ones; the rest name the map's own controls for artifacts. */
export const mapViewStrings = {
  cardWritten: t('Written', 'Написано', '已写好'),
  cardReady: t('Can be written now', 'Можно писать', '现在可以编写'),
  cardWaiting: t('Waiting', 'Ждёт', '等待中'),
  cardSkipped: t('Skipped', 'Пропущено', '已跳过'),
  cardAfter: t('After: {list}', 'После: {list}', '前置：{list}'),
  cardAfterMany: t('After {n} artifacts', 'После {n} артефактов', '前置：{n} 个工件'),
  /** Russian only: a count ending in 1 (not 11) takes the singular, as in "После 21 артефакта". */
  cardAfterManyOne: t('After {n} artifacts', 'После {n} артефакта', '前置：{n} 个工件'),
  cardAfterOneCount: t('After 1 artifact', 'После 1 артефакта', '前置：1 个工件'),
  applyTitle: t('Apply tasks', 'Выполнение задач', '执行任务'),
  applyCount: t('{d}/{t} tasks done', 'выполнено задач: {d}/{t}', '已完成任务 {d}/{t}'),
  applyCountLower: t('{d}+ tasks done', 'выполнено задач: {d}+', '已完成任务 {d}+'),
  noTasksYet: t('no tasks yet', 'задач пока нет', '暂无任务'),
  noTaskTracking: t('no task list', 'без списка задач', '无任务列表'),
  tasksNotKnown: t('tasks not known', 'задачи неизвестны', '任务未知'),
  unlockBoth: t('Can be written now: {ready}. Writing both unlocks {next}.', 'Сейчас можно писать: {ready}. Когда будут оба, откроется {next}.', '现在可以编写：{ready}。两者写好后即可编写 {next}。'),
  unlockOne: t('Can be written now: {ready}. Writing it unlocks {next}.', 'Сейчас можно писать: {ready}. После него откроется {next}.', '现在可以编写：{ready}。写好后即可编写 {next}。'),
  unlockAll: t('Can be written now: {ready}. Writing all of them unlocks {next}.', 'Сейчас можно писать: {ready}. Когда будут все, откроется {next}.', '现在可以编写：{ready}。全部写好后即可编写 {next}。'),
  writableOnly: t('Can be written now: {ready}.', 'Сейчас можно писать: {ready}.', '现在可以编写：{ready}。'),
  unlockApply: t('Every artifact is written. Tasks can be worked on.', 'Все артефакты написаны. Можно выполнять задачи.', '所有工件均已写好，可以开始执行任务。'),
  artifactsUnknown: t('The artifacts are not known: this change uses a schema that could not be read.', 'Артефакты неизвестны: не удалось прочитать схему этого изменения.', '工件未知：无法读取此变更使用的架构。'),
  mapTooLarge: t('This change is too large to draw on the Map. List shows its tasks.', 'Изменение слишком велико для карты. Его задачи показаны в списке.', '此变更过大，无法在地图上绘制。可在列表中查看其任务。'),
  artifactsUnread: t('The artifacts are not known: they could not be read.', 'Артефакты неизвестны: их не удалось прочитать.', '工件未知：无法读取。'),
  tryAgain: t('Try again', 'Повторить', '重试'),
  artifactMap: t('Artifact map', 'Карта артефактов', '工件依赖图'),
  fitOne: t('Fit 1 artifact', 'Вместить всё: 1 артефакт', '全部适配：1 个工件'),
  fitMany: t('Fit all {count}', 'Вместить всё: {count}', '全部适配：{count}'),
  helpTitle: t('Map help', 'Справка по карте', '依赖图帮助'),
  helpArrows: t('Arrows run from a prerequisite to what needs it. Dash: skipped · Faint: written.', 'Стрелка ведёт от нужного артефакта к тому, что от него зависит. Пунктир: пропущен · Бледная: написан.', '箭头从前置工件指向依赖它的项。虚线：已跳过 · 淡色：已写好。'),
  description: t('Use arrow keys to move between cards. Open Map help for all map keys.', 'Перемещайтесь между карточками клавишами стрелок. Все клавиши перечислены в справке по карте.', '使用方向键浏览卡片。打开依赖图帮助可查看全部按键。'),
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

/** Marks the map already has: a written artifact reads as done, an apply step with some tasks done as working. */
export type ChangeCardMark = 'done' | 'ready' | 'waiting' | 'skipped' | 'working';
export interface ChangeMapCard {
  /** A map-local id (`artifact-<n>` or `apply`): never the artifact's own name, which may hold any character. */
  id: string;
  kind: 'artifact' | 'apply';
  /** The cleaned, shortened name shown on the card. */
  title: string;
  mark: ChangeCardMark;
  word: string;
  /**
   * The prerequisite line of a card that still waits: `named` when exactly one prerequisite is missing (shown only when it
   * fits the line), else null; `counted` is the count, shown otherwise. Null for a card that does not wait.
   */
  after: { named: string | null; counted: string } | null;
  /** The accessible name: full name, status and every prerequisite it still waits for. */
  name: string;
  /** Map-local ids of every prerequisite: one arrow each, written, skipped or not. */
  requires: string[];
  /** Done or skipped: arrows from it are quiet, and a skipped card's are dashed. */
  settled: boolean;
  skipped: boolean;
}
export interface ChangeMapCopy {
  /** The canvas's name. */
  map: string;
  /** The region's name: the change and its artifact count. */
  region: string;
  /** Fit's accessible name and tooltip, with the number of artifacts. */
  fit: string;
  helpTitle: string;
  arrows: string;
  description: string;
  /** Spoken after Focus current work, and when a focused card left the map. */
  focused: string;
  moved: string;
}
export interface ChangeMapModel {
  /** One change's map: the interaction state (pan, zoom, selection) is kept while this stays the same. */
  key: string;
  language: InterfaceLanguage;
  frame: 'board' | 'rail';
  cards: ChangeMapCard[];
  /** Cards that can be worked on now: the opening view and Focus current work frame them. */
  current: string[];
  copy: ChangeMapCopy;
}
/** The map a surface draws for a change, and what it holds between paints (pan, zoom, selection, focus). */
export interface ChangeMapRenderer {
  /** Draws the map, or returns null when the graph cannot be laid out (it is then said to be unknown). */
  draw(model: ChangeMapModel): HTMLElement | null;
  /** The Map is no longer shown (another view, the stage board, a plan): it leaves, keeping its pan, zoom and selection. */
  hide(): void;
  /** The reading ended or was retired: everything held is forgotten. */
  forget(): void;
  /** The change is read again: a focused card gets focus back when the reply is drawn. */
  refreshed(): void;
}

let renderer: ChangeMapRenderer | null = null;
/** The dependency-map renderer registers itself on the surfaces that carry it. */
export function registerChangeMap(next: ChangeMapRenderer): void { renderer = next; }

// ---------------------------------------------------------------------------------------------
// Card facts, the prerequisite line and the unlock line (pure)
// ---------------------------------------------------------------------------------------------

/** The full cleaned name, for accessible names: nothing cut, nothing in it that could reorder the text. */
const fullName = (id: string) => labelFor(id, Number.MAX_SAFE_INTEGER).text;
const shownName = (id: string) => labelFor(id).text;

/** The prerequisite line of a card that still waits for `missing` (artifact ids, in the reading's order). */
export function prerequisiteLine(missing: readonly string[], language: InterfaceLanguage): ChangeMapCard['after'] {
  if (missing.length === 0) return null;
  // A name the label cap already cut does not fit by definition: only a whole name is named.
  if (missing.length === 1) { const label = labelFor(missing[0]!); return { named: label.shortened ? null : say('cardAfter', language, { list: label.text }), counted: say('cardAfterOneCount', language) }; }
  const n = missing.length, singular = language === 'ru' && n % 10 === 1 && n % 100 !== 11;
  return { named: null, counted: say(singular ? 'cardAfterManyOne' : 'cardAfterMany', language, { n }) };
}

type KnownProjection = Extract<ArtifactProjection, { known: true }>;

/** The one line above the map: what can be written now and what writing it unlocks; null when nothing can be written and something still waits. */
export function unlockLine(projection: KnownProjection, language: InterfaceLanguage): string | null {
  const ready = projection.writableNow, tasks = projection.apply.tasks;
  if (ready.length === 0) {
    // With every task already checked there is nothing left to work on: the line does not invite it.
    const finished = tasks.kind === 'counted' && tasks.total > 0 && tasks.checked === tasks.total;
    return !finished && projection.cards.every(c => c.state === 'done' || c.state === 'skipped') && projection.apply.state === 'ready' ? say('unlockApply', language) : null;
  }
  const next = [...projection.unlockedByWriting.map(shownName), ...(projection.applyUnlocked ? [say('applyTitle', language)] : [])];
  const vars = { ready: listOf(ready.map(shownName), language), next: listOf(next, language) };
  if (next.length === 0) return say('writableOnly', language, vars);
  return say(ready.length === 1 ? 'unlockOne' : ready.length === 2 ? 'unlockBoth' : 'unlockAll', language, vars);
}

const SCHEMA_REASONS: readonly ReasonCode[] = ['schema-unresolved', 'schema-not-default'];
/** Why no graph is drawn, in one sentence: the schema, or the artifacts themselves, could not be read. */
export function unknownText(reason: ReasonCode | null, language: InterfaceLanguage): string {
  if (reason === 'budget-reached') return say('mapTooLarge', language);
  return say(reason && SCHEMA_REASONS.includes(reason) ? 'artifactsUnknown' : 'artifactsUnread', language);
}

/**
 * Map-local card ids for one change, kept across its readings. An artifact keeps its id while it stays in the change, and
 * an id is never given to another artifact: a Refresh that adds, removes or reorders artifacts keeps the selection and
 * focus on the same artifact, and a removed artifact's selection goes with it. The id is never the artifact's own name,
 * which may hold any character. Only the artifacts of the latest reading are remembered.
 */
export class ChangeCardIds {
  private names = new Map<string, string>();
  private next = 0;
  readonly scope: string;
  constructor(scope = '') { this.scope = scope; }
  assign(names: readonly string[]): ReadonlyMap<string, string> {
    const kept = new Map<string, string>();
    for (const name of names) if (!kept.has(name)) kept.set(name, this.names.get(name) ?? `artifact-${this.next++}`);
    return this.names = kept;
  }
}

const CARD_WORD = { done: 'cardWritten', ready: 'cardReady', waiting: 'cardWaiting', skipped: 'cardSkipped' } as const;

/**
 * The map's cards from a projection. A card's line and accessible name state only what it still waits for (a written or
 * skipped prerequisite is neither counted nor named); its arrows come from every prerequisite.
 */
export function changeMapCards(projection: KnownProjection, language: InterfaceLanguage, cardIds: ChangeCardIds = new ChangeCardIds()): { cards: ChangeMapCard[]; current: string[] } {
  const local = cardIds.assign(projection.cards.map(card => card.id));
  const settled = new Set(projection.cards.filter(c => c.state === 'done' || c.state === 'skipped').map(c => c.id));
  // Still missing: what the reading says the card waits for, less anything written or skipped. A waiting card whose reading
  // names nothing falls back to its prerequisites that are not settled.
  const stillMissing = (waitingOn: readonly string[], requires: readonly string[]) => (waitingOn.length ? waitingOn : requires).filter(id => !settled.has(id));
  const ids = (requires: readonly string[]) => [...new Set(requires.flatMap(id => { const mapped = local.get(id); return mapped ? [mapped] : []; }))];
  const named = (word: string, missing: readonly string[]) => missing.length ? [word, say('cardAfter', language, { list: listOf(missing.map(fullName), language) })] : [word];
  const cards = projection.cards.map((card: ArtifactCard): ChangeMapCard => {
    const missing = card.state === 'waiting' ? stillMissing(card.waitingOn, card.requires) : [];
    const word = say(CARD_WORD[card.state], language);
    return {
      id: local.get(card.id)!, kind: 'artifact', title: card.label.text, mark: card.state, word,
      after: prerequisiteLine(missing, language),
      name: sentences([fullName(card.id), ...named(word, missing)], language),
      requires: ids(card.requires), settled: settled.has(card.id), skipped: card.state === 'skipped',
    };
  });
  const apply = projection.apply, applyMissing = apply.state === 'waiting' ? stillMissing(apply.waitingOn, apply.requires) : [];
  const tasks = apply.tasks;
  const applyWord = apply.state === 'waiting' ? say('cardWaiting', language)
    : tasks.kind === 'counted' ? say('applyCount', language, { d: tasks.checked, t: tasks.total })
    : tasks.kind === 'lower-bound' ? say('applyCountLower', language, { d: tasks.checked })
    : say(tasks.kind === 'none' ? 'noTaskTracking' : tasks.kind === 'not-written' ? 'noTasksYet' : 'tasksNotKnown', language);
  const applyMark: ChangeCardMark = apply.state === 'waiting' ? 'waiting'
    : tasks.kind === 'counted' && tasks.total > 0 && tasks.checked === tasks.total ? 'done'
    : (tasks.kind === 'counted' || tasks.kind === 'lower-bound') && tasks.checked > 0 ? 'working' : 'ready';
  const title = say('applyTitle', language);
  cards.push({
    id: 'apply', kind: 'apply', title, mark: applyMark, word: applyWord,
    after: prerequisiteLine(applyMissing, language),
    name: sentences([title, ...named(applyWord, applyMissing)], language),
    requires: ids(apply.requires), settled: false, skipped: false,
  });
  const current = [...projection.writableNow.map(id => local.get(id)!), ...(applyMark === 'ready' || applyMark === 'working' ? ['apply'] : [])];
  return { cards, current };
}

export type ChangeMapReading =
  | { known: false; text: string }
  | { known: true; model: ChangeMapModel; unlock: string | null };

/** Everything the slot shows for one reading, without drawing it. */
/** `scopeKey`: the shell's key of this change in its account and folder; the map's pan, zoom and selection belong to it.
 * `ids`: the change's card ids across its readings (fresh when omitted). */
export function changeMap(reading: ChangeReading, completeness: Completeness, language: InterfaceLanguage, placement: Placement, scopeKey: string = JSON.stringify(reading.identity), ids: ChangeCardIds = new ChangeCardIds(scopeKey)): ChangeMapReading {
  const projection = projectArtifacts(reading, completeness);
  if (!projection.known) {
    const reason = projection.reason === 'budget-reached' && reading.artifacts === null ? null : projection.reason;
    return { known: false, text: unknownText(reason, language) };
  }
  // Every prerequisite (and anything a card waits for) must be an artifact of this reading. One that is not cannot be
  // drawn, and dropping its arrow would show a card waiting on nothing: the artifacts are then not known.
  const listed = new Set(projection.cards.map(card => card.id));
  const resolves = (names: readonly string[]) => names.every(name => listed.has(name));
  if (![...projection.cards, projection.apply].every(card => resolves(card.requires) && resolves(card.waitingOn))) return { known: false, text: unknownText(null, language) };
  const { cards, current } = changeMapCards(projection, language, ids);
  const artifacts = projection.cards.length;
  const copy: ChangeMapCopy = {
    map: say('artifactMap', language),
    region: sentences([fullName(reading.identity.name), ARTIFACTS[language](artifacts)], language),
    fit: artifacts === 1 ? say('fitOne', language) : say('fitMany', language, { count: ARTIFACTS[language](artifacts) }),
    helpTitle: say('helpTitle', language), arrows: say('helpArrows', language), description: say('description', language),
    focused: say('focused', language), moved: say('moved', language),
  };
  return {
    known: true, unlock: unlockLine(projection, language),
    model: { key: JSON.stringify(['openspec-map', scopeKey]), language, frame: placement === 'rail' ? 'rail' : 'board', cards, current, copy },
  };
}

// ---------------------------------------------------------------------------------------------
// The slot
// ---------------------------------------------------------------------------------------------

export const MAP_VIEW_CSS = `
.ap-openspec-map{display:flex;flex-direction:column;gap:8px;min-width:0}
.ap-openspec-map-unlock{margin:0;overflow-wrap:anywhere}
`;

// The shown change's card ids: kept with the frame's pan, zoom and selection under the same key, replaced with them when
// another change is drawn, and dropped with them on retire.
let cardIds: ChangeCardIds | null = null;
const cardIdsFor = (scope: string) => cardIds?.scope === scope ? cardIds : (cardIds = new ChangeCardIds(scope));

export const mapView: MapViewModule = {
  // Called before every paint: null whenever this change's Map is not the view shown.
  sync(change) { if (!change) renderer?.hide(); },
  refreshed() { renderer?.refreshed(); },
  retire() { cardIds = null; renderer?.forget(); },
  renderMap(slot: MapSlot) {
    const { locale } = slot;
    const section = testid(el('section', 'ap-openspec-map'), 'openspec-map');
    const note = (text: string) => { section.append(testid(el('p', 'ap-note', text), 'openspec-map-unknown')); return section; };
    const read = slot.change.change;
    if (read.state === 'loading') { section.append(loadingBlock(locale)); return section; }
    if (read.state === 'failed') { note(unknownText(null, locale)); recovers(button(section, 'openspec-map-retry', say('tryAgain', locale), slot.calls.refresh, 'ghost'), openSpecRecovery('[data-testid="openspec-map"] [data-testid="state-loading"]', 'openspec-change-name')); return section; }
    const map = changeMap(read.value.reading, read.value.completeness, locale, slot.placement, slot.change.scopeKey, cardIdsFor(slot.change.scopeKey));
    if (!map.known) return note(map.text);
    if (map.unlock) section.append(testid(el('p', 'ap-note ap-openspec-map-unlock', map.unlock), 'openspec-map-unlock'));
    const drawn = renderer?.draw(map.model) ?? null;
    if (!drawn) return note(unknownText(null, locale));
    section.append(drawn);
    return section;
  },
};
