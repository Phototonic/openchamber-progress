// Slot: the workflow drafts. Explore and Propose are one row of draft buttons beside the list of changes; Apply and Archive sit in
// an open change's header. Activating one builds a fixed sentence and hands it to `slot.calls.composeDraft`, the only way
// a view reaches the host (compose in append mode). Nothing is sent, started, generated or written.
//
// A draft names the upstream workflow skill and, for Apply and Archive, the change and its registered repository, and
// only when both match the shared name pattern. Nothing else from a reading ever reaches a draft: no file content, task
// text, path or count. The row and what came of a draft are `compose-draft.ts`'s. Below them, what keeps Apply back and what
// Archive would leave unchecked.
import { isOpenSpecName, type ChangeIdentity, type StageOrUnknown, type TaskCounts } from '../../shared/openspec.ts';
import { el, testid } from './components.ts';
import { composeDraftStrings, draftElementId, DraftRow, type DraftButton } from './compose-draft.ts';
import type { InterfaceLanguage } from './i18n.ts';
import { applyListsOmitted, labelFor, uncheckedTasks } from './openspec.ts';
import type { ChangeReading, DraftsModule, DraftsSlot } from './openspec-shell.ts';

// ---------------------------------------------------------------------------------------------
// Words: the approved table in English, Russian and Simplified Chinese. Skill names, change names and repository ids are
// literal and put in by value; every template is a plain sentence, never a slash command.
// ---------------------------------------------------------------------------------------------

const t = (en: string, ru: string, zh: string) => ({ en, ru, 'zh-CN': zh });
export const draftsStrings = {
  ...composeDraftStrings,
  explore: t('Explore', 'Исследовать', '探索'),
  propose: t('Propose', 'Предложить', '提议'),
  apply: t('Apply', 'Выполнить', '执行'),
  archive: t('Archive', 'Архивировать', '归档'),
  applyNeedsTasks: t('Write tasks first; then the change can be applied.', 'Сначала напишите tasks, затем изменение можно выполнять.', '请先编写 tasks，然后才能执行此变更。'),
  applyUnknown: t('Not all Apply prerequisites are shown.', 'Показаны не все условия для выполнения.', '未显示执行变更所需的全部前置条件。'),
  applyAllChecked: t('Every task is checked.', 'Все задачи отмечены.', '所有任务均已勾选。'),
  archiveUnchecked: t('Tasks still unchecked: {n}.', 'Ещё не отмечено задач: {n}.', '仍有 {n} 项任务未勾选。'),
  archiveUnknown: t('Whether every task is checked is not known.', 'Неизвестно, все ли задачи отмечены.', '无法确定是否所有任务都已勾选。'),
  noDraftName: t('No drafts for this change: its folder name has characters a draft cannot carry.', 'Черновики для этого изменения недоступны: в имени папки есть недопустимые символы.', '此变更不提供草稿：其文件夹名称包含草稿无法使用的字符。'),
  tplExplore: t('Use the openspec-explore skill to think through an idea with me before we propose an OpenSpec change.', 'Используй навык openspec-explore, чтобы обсудить со мной идею до того, как предлагать изменение OpenSpec.', '请使用 openspec-explore 技能，在提出 OpenSpec 变更之前先和我一起梳理想法。'),
  tplPropose: t('Use the openspec-propose skill to propose a new OpenSpec change.', 'Используй навык openspec-propose, чтобы предложить новое изменение OpenSpec.', '请使用 openspec-propose 技能提出一个新的 OpenSpec 变更。'),
  tplApply: t('Use the openspec-apply-change skill to work on the tasks of the OpenSpec change {name}.', 'Используй навык openspec-apply-change, чтобы выполнить задачи изменения OpenSpec {name}.', '请使用 openspec-apply-change 技能完成 OpenSpec 变更 {name} 的任务。'),
  tplArchive: t('Use the openspec-archive-change skill to archive the OpenSpec change {name}.', 'Используй навык openspec-archive-change, чтобы архивировать изменение OpenSpec {name}.', '请使用 openspec-archive-change 技能归档 OpenSpec 变更 {name}。'),
  tplRepo: t(' It is in the registered OpenSpec repository {id}.', ' Оно находится в зарегистрированном репозитории OpenSpec {id}.', '该变更位于已注册的 OpenSpec 仓库 {id} 中。'),
  // Not in the approved table. Apply waiting on artifacts other than tasks (a custom schema), named literally.
  applyNeedsFirst: t('Write {names} first; then the change can be applied.', 'Сначала напишите {names}, затем изменение можно выполнять.', '请先编写 {names}，然后才能执行此变更。'),
} as const;
type Key = keyof typeof draftsStrings;
/** Fills `{name}`-style holes by plain splitting, so no value is ever read as a replacement pattern. */
const say = (key: Key, locale: InterfaceLanguage, vars: Record<string, string | number> = {}) =>
  Object.entries(vars).reduce<string>((text, [k, v]) => text.split(`{${k}}`).join(String(v)), draftsStrings[key][locale]);

// ---------------------------------------------------------------------------------------------
// The drafts themselves
// ---------------------------------------------------------------------------------------------

export type DraftAction = 'explore' | 'propose' | 'apply' | 'archive';
const TEMPLATE: Record<DraftAction, Key> = { explore: 'tplExplore', propose: 'tplPropose', apply: 'tplApply', archive: 'tplArchive' };

/**
 * The names a draft may carry for this change: its name and its registered repository's id, each only when it matches
 * the shared name pattern (so no line break, direction-changing character or markup can be among them). Null otherwise.
 */
export function draftNames(identity: ChangeIdentity): { name: string; repository: string | null } | null {
  if (!isOpenSpecName(identity.name)) return null;
  if (identity.origin.kind === 'store') return isOpenSpecName(identity.origin.storeId) ? { name: identity.name, repository: identity.origin.storeId } : null;
  return identity.origin.kind === 'worktree' ? { name: identity.name, repository: null } : null;
}

/**
 * The one fixed sentence for an action in the interface language. Explore and Propose take no change; Apply and Archive
 * take only the validated names of an active change. Null when no draft may be built. Its length depends only on the
 * template and the names.
 */
export function draftText(action: DraftAction, locale: InterfaceLanguage, identity: ChangeIdentity | null = null): string | null {
  if (action === 'explore' || action === 'propose') return say(TEMPLATE[action], locale);
  if (!identity || identity.archive !== null) return null;
  const names = draftNames(identity);
  if (!names) return null;
  const text = say(TEMPLATE[action], locale, { name: names.name });
  return names.repository === null ? text : text + say('tplRepo', locale, { id: names.repository });
}

/** What a change's reading says about Apply and Archive. Only facts, never text from its files. */
export interface DraftFacts { stage: StageOrUnknown; applyMissing: readonly string[]; tasks: TaskCounts; applyListsOmitted?: boolean }
export interface Availability {
  apply: boolean;
  /** Why Apply is not offered, or null. */
  applyWhy: string | null;
  archive: boolean;
  /** Archive's description: unchecked tasks, or tasks not all known; null for neither. */
  archiveWhy: string | null;
}
const listJoin = (locale: InterfaceLanguage) => locale === 'zh-CN' ? '、' : ', ';

/** Apply needs every artifact the apply step requires and tasks not all checked; Archive is for any active change. */
export function availability(facts: DraftFacts, locale: InterfaceLanguage): Availability {
  if (facts.stage === 'archived') return { apply: false, applyWhy: null, archive: false, archiveWhy: null };
  const { tasks } = facts;
  const unchecked = uncheckedTasks(tasks);
  const allChecked = unchecked === 0 && (tasks.total ?? 0) > 0;
  // A task file known not to be written keeps Apply back even when the reading lists nothing missing (artifacts not known).
  const missing = tasks.tracking === 'not-written' && !facts.applyMissing.includes('tasks') ? [...facts.applyMissing, 'tasks'] : facts.applyMissing;
  const applyWhy = facts.applyListsOmitted ? say('applyUnknown', locale) : missing.length
    ? missing.length === 1 && missing[0] === 'tasks' ? say('applyNeedsTasks', locale) : say('applyNeedsFirst', locale, { names: missing.map(m => labelFor(m).text).join(listJoin(locale)) })
    : allChecked ? say('applyAllChecked', locale) : null;
  const notAllKnown = tasks.tracking === 'unknown' || (tasks.tracking === 'tracked' && unchecked === null);
  const archiveWhy = unchecked !== null && unchecked > 0 ? say('archiveUnchecked', locale, { n: unchecked }) : notAllKnown ? say('archiveUnknown', locale) : null;
  return { apply: applyWhy === null, applyWhy, archive: true, archiveWhy };
}

// ---------------------------------------------------------------------------------------------
// The slot
// ---------------------------------------------------------------------------------------------

/** One row beside the list and one in the change's header, each with its own last result. */
const rows = { stage: new DraftRow('openspec-draft'), change: new DraftRow('openspec-draft') };
/** The last read facts of each change, so a change read again keeps its row, its result and the focus on it. */
const lastFacts = new Map<string, DraftFacts>();
const ACTION_ID: Record<DraftAction, string> = { explore: 'openspec-draft-explore', propose: 'openspec-draft-propose', apply: 'openspec-draft-apply', archive: 'openspec-draft-archive' };

function factsOf(change: ChangeReading): DraftFacts | null {
  const read = change.change;
  if (read.state === 'ready') {
    const { reading, completeness } = read.value;
    const legacyApplyUnknown = reading.omittedLists === undefined && completeness.reasons.includes('budget-reached')
      && (reading.stage === 'planning' || reading.stage === 'unknown');
    const facts: DraftFacts = {
      stage: reading.stage, applyMissing: reading.applyMissing, tasks: reading.taskCounts,
      applyListsOmitted: applyListsOmitted(reading) || legacyApplyUnknown,
    };
    lastFacts.set(change.scopeKey, facts);
    return facts;
  }
  return lastFacts.get(change.scopeKey) ?? null;
}

function line(id: string, text: string) {
  const p = testid(el('p', 'ap-note ap-draft-why', text), id);
  p.id = draftElementId('why');
  return p;
}

function renderDrafts(slot: DraftsSlot): HTMLElement | null {
  const { locale, where } = slot, row = rows[where];
  let key: string;
  const actions: DraftButton[] = [];
  const offer = (action: DraftAction, text: string, describedBy?: string) => { actions.push({ id: ACTION_ID[action], label: say(action, locale), text, describedBy }); };
  const lines: HTMLElement[] = [];
  const box = testid(el('div', 'ap-drafts'), `openspec-drafts-${where}`);
  box.dataset.where = where;
  if (where === 'stage') {
    key = JSON.stringify(['stage', slot.scope.directory, slot.scope.store]);
    for (const action of ['explore', 'propose'] as const) offer(action, draftText(action, locale)!);
  } else {
    const change = slot.change;
    if (!change || change.identity.archive !== null) { row.unmount(); return null; }
    key = change.scopeKey;
    // A name a draft cannot carry: say so, and build nothing from it.
    if (!draftNames(change.identity)) {
      row.forget();
      box.append(line('openspec-drafts-name', say('noDraftName', locale)));
      return box;
    }
    const facts = factsOf(change);
    if (!facts || facts.stage === 'archived') { row.unmount(); return null; }
    const can = availability(facts, locale);
    const applyLine = can.applyWhy ? line('openspec-draft-apply-why', can.applyWhy) : null;
    const archiveLine = can.archiveWhy ? line('openspec-draft-archive-why', can.archiveWhy) : null;
    if (can.apply) offer('apply', draftText('apply', locale, change.identity)!);
    if (can.archive) offer('archive', draftText('archive', locale, change.identity)!, archiveLine?.id);
    if (applyLine) lines.push(applyLine);
    if (archiveLine) lines.push(archiveLine);
  }
  row.render(box, key, locale, slot.calls, actions);
  box.append(...lines);
  return box;
}

/** Leaving or retiring the reading forgets every result: an answer still on its way paints nothing. */
function retire() { rows.stage.forget(); rows.change.forget(); lastFacts.clear(); }

export const drafts: DraftsModule = { renderDrafts, retire };
