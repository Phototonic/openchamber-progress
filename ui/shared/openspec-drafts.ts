// Slot: the workflow drafts. Explore and Propose are the stage board's one row of draft buttons; Apply and Archive sit in
// an open change's header. Activating one builds a fixed sentence and hands it to `slot.calls.composeDraft`, the only way
// a view reaches the host (compose in append mode). Nothing is sent, started, generated or written.
//
// A draft names the upstream workflow skill and, for Apply and Archive, the change and its registered repository, and
// only when both match the shared name pattern. Nothing else from a reading ever reaches a draft: no file content, task
// text, path or count. The result is shown under the row and said once through the frame's status line: added, not
// added with the same text to copy, or not known (no retry). Below that, what keeps Apply back and what Archive would
// leave unchecked.
import { isOpenSpecName, type ChangeIdentity, type StageOrUnknown, type TaskCounts } from '../../shared/openspec.ts';
import { button, el, PHONE_LAYOUT_HOOKS, testid } from './components.ts';
import type { InterfaceLanguage } from './i18n.ts';
import { applyListsOmitted, labelFor, uncheckedTasks } from './openspec.ts';
import type { ChangeReading, DraftOutcome, DraftsModule, DraftsSlot } from './openspec-shell.ts';

// ---------------------------------------------------------------------------------------------
// Words: the approved table in English, Russian and Simplified Chinese. Skill names, change names and repository ids are
// literal and put in by value; every template is a plain sentence, never a slash command.
// ---------------------------------------------------------------------------------------------

const t = (en: string, ru: string, zh: string) => ({ en, ru, 'zh-CN': zh });
export const draftsStrings = {
  explore: t('Explore', 'Исследовать', '探索'),
  propose: t('Propose', 'Предложить', '提议'),
  apply: t('Apply', 'Выполнить', '执行'),
  archive: t('Archive', 'Архивировать', '归档'),
  draftHint: t('Adds a draft to the active chat. Nothing is sent.', 'Добавляет черновик в текущий чат. Ничего не отправляется.', '向当前聊天添加草稿，不会发送。'),
  applyNeedsTasks: t('Write tasks first; then the change can be applied.', 'Сначала напишите tasks, затем изменение можно выполнять.', '请先编写 tasks，然后才能执行此变更。'),
  applyUnknown: t('Not all Apply prerequisites are shown.', 'Показаны не все условия для выполнения.', '未显示执行变更所需的全部前置条件。'),
  applyAllChecked: t('Every task is checked.', 'Все задачи отмечены.', '所有任务均已勾选。'),
  archiveUnchecked: t('Tasks still unchecked: {n}.', 'Ещё не отмечено задач: {n}.', '仍有 {n} 项任务未勾选。'),
  archiveUnknown: t('Whether every task is checked is not known.', 'Неизвестно, все ли задачи отмечены.', '无法确定是否所有任务都已勾选。'),
  noDraftName: t('No drafts for this change: its folder name has characters a draft cannot carry.', 'Черновики для этого изменения недоступны: в имени папки есть недопустимые символы.', '此变更不提供草稿：其文件夹名称包含草稿无法使用的字符。'),
  draftAdded: t('Draft added to the active chat. It was not sent.', 'Черновик добавлен в текущий чат и не отправлен.', '草稿已添加到当前聊天，尚未发送。'),
  draftFailed: t('The draft could not be added because no chat is open. Copy it instead:', 'Не удалось добавить черновик: нет открытого чата. Скопируйте его:', '没有打开的聊天，无法添加草稿。可复制以下文本：'),
  draftUncertain: t('It is not clear whether the draft was added. Check the active chat before trying again.', 'Неясно, добавлен ли черновик. Проверьте текущий чат, прежде чем повторять.', '无法确定草稿是否已添加。请先检查当前聊天，再决定是否重试。'),
  copy: t('Copy', 'Копировать', '复制'),
  tplExplore: t('Use the openspec-explore skill to think through an idea with me before we propose an OpenSpec change.', 'Используй навык openspec-explore, чтобы обсудить со мной идею до того, как предлагать изменение OpenSpec.', '请使用 openspec-explore 技能，在提出 OpenSpec 变更之前先和我一起梳理想法。'),
  tplPropose: t('Use the openspec-propose skill to propose a new OpenSpec change.', 'Используй навык openspec-propose, чтобы предложить новое изменение OpenSpec.', '请使用 openspec-propose 技能提出一个新的 OpenSpec 变更。'),
  tplApply: t('Use the openspec-apply-change skill to work on the tasks of the OpenSpec change {name}.', 'Используй навык openspec-apply-change, чтобы выполнить задачи изменения OpenSpec {name}.', '请使用 openspec-apply-change 技能完成 OpenSpec 变更 {name} 的任务。'),
  tplArchive: t('Use the openspec-archive-change skill to archive the OpenSpec change {name}.', 'Используй навык openspec-archive-change, чтобы архивировать изменение OpenSpec {name}.', '请使用 openspec-archive-change 技能归档 OpenSpec 变更 {name}。'),
  tplRepo: t(' It is in the registered OpenSpec repository {id}.', ' Оно находится в зарегистрированном репозитории OpenSpec {id}.', '该变更位于已注册的 OpenSpec 仓库 {id} 中。'),
  // Not in the approved table. Apply waiting on artifacts other than tasks (a custom schema), named literally; and the
  // Copy button's result, in the words the frame's other copy previews already use.
  applyNeedsFirst: t('Write {names} first; then the change can be applied.', 'Сначала напишите {names}, затем изменение можно выполнять.', '请先编写 {names}，然后才能执行此变更。'),
  copied: t('Copied.', 'Скопировано.', '已复制。'),
  copyFailed: t('Clipboard unavailable. Select and copy the text above.', 'Буфер обмена недоступен. Выделите и скопируйте текст выше.', '剪贴板不可用，请选择并复制上方文本。'),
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
// What the reader asked for, held across paints. The frame repaints from scratch, so the result of a draft lives here,
// keyed by the row it belongs to, and the row painted last is patched in place when the host answers.
// ---------------------------------------------------------------------------------------------

type Where = DraftsSlot['where'];
interface Held {
  where: Where; key: string; token: number; action: DraftAction;
  /** Exactly the text handed to the host: the copy fallback shows this, never a rebuilt one. */
  text: string;
  outcome: 'pending' | DraftOutcome;
  copy: 'idle' | 'pending' | 'copied' | 'failed';
  /** The frame's status line, and the language the draft was asked in: each outcome is said there once. */
  announce: (text: string) => void; locale: InterfaceLanguage;
}
interface Mounted { key: string; locale: InterfaceLanguage; box: HTMLElement; result: HTMLElement; buttons: HTMLButtonElement[] }

const held = new Map<Where, Held>();
const mounted = new Map<Where, Mounted>();
/** The last read facts of each change, so a change read again keeps its row, its result and the focus on it. */
const lastFacts = new Map<string, DraftFacts>();
let tokens = 0, ids = 0;
const nextId = (part: string) => `ap-os-draft-${part}-${++ids}`;

/** The one place a result is said to assistive technology: once, through the frame's status line, when it happens. Paints only show it. */
function sayResult(h: Held, text: string) { h.announce(text); }
const outcomeText = (outcome: Held['outcome'] | undefined, locale: InterfaceLanguage) =>
  outcome === 'added' ? say('draftAdded', locale) : outcome === 'refused' ? say('draftFailed', locale) : outcome === 'uncertain' ? say('draftUncertain', locale) : '';

/** The held result of this row, or null; a result held for another row (another scope or change) is dropped. */
function heldFor(where: Where, key: string): Held | null {
  const h = held.get(where);
  if (h && h.key !== key) { held.delete(where); return null; }
  return h ?? null;
}
const live = (h: Held) => { const m = mounted.get(h.where); return m && m.key === h.key && m.box.isConnected ? m : null; };

function setBusy(m: Mounted | null, busy: boolean) {
  if (!m) return;
  if (busy) m.box.setAttribute('aria-busy', 'true'); else m.box.removeAttribute('aria-busy');
  for (const b of m.buttons) { if (busy) b.setAttribute('aria-disabled', 'true'); else b.removeAttribute('aria-disabled'); }
}

function activate(slot: DraftsSlot, where: Where, key: string, action: DraftAction, text: string) {
  // One draft at a time per row; an answer that is not known is never followed by another call on its own.
  if (heldFor(where, key)?.outcome === 'pending') return;
  const h: Held = { where, key, token: ++tokens, action, text, outcome: 'pending', copy: 'idle', announce: slot.calls.announce, locale: slot.locale };
  held.set(where, h);
  const m = live(h);
  if (m) { paintResult(m.result, h, m.locale); setBusy(m, true); }
  let answer: Promise<DraftOutcome>;
  try { answer = slot.calls.composeDraft(text); } catch { answer = Promise.resolve('uncertain'); }
  void answer.then(outcome => outcome, () => 'uncertain' as const).then(outcome => {
    if (held.get(where)?.token !== h.token) return;
    h.outcome = outcome;
    const at = live(h);
    if (at) { paintResult(at.result, h, at.locale); setBusy(at, false); }
    sayResult(h, outcomeText(outcome, at?.locale ?? h.locale));
  });
}

function copyDraft(h: Held) {
  if (h.copy === 'pending' || held.get(h.where) !== h) return;
  h.copy = 'pending';
  const finish = (ok: boolean) => {
    if (held.get(h.where) !== h) return;
    h.copy = ok ? 'copied' : 'failed';
    const m = live(h);
    sayResult(h, say(ok ? 'copied' : 'copyFailed', m?.locale ?? h.locale));
    if (!m) return;
    // Only the status text changes, in place: the Copy button keeps focus, or on failure the text takes it, selected.
    const status = m.result.querySelector<HTMLElement>('[data-testid="openspec-draft-copy-status"]');
    if (status) status.textContent = say(ok ? 'copied' : 'copyFailed', m.locale);
    if (!ok) {
      const area = m.result.querySelector<HTMLTextAreaElement>('textarea');
      area?.focus(); area?.select();
    }
  };
  try {
    const clipboard = globalThis.navigator?.clipboard;
    if (!clipboard?.writeText) { finish(false); return; }
    void clipboard.writeText(h.text).then(() => finish(true), () => finish(false));
  } catch { finish(false); }
}

/** The result under the row: one visible notice, and with a refusal the same text and Copy. The notice node is kept so it changes in place. */
function paintResult(region: HTMLElement, h: Held | null, locale: InterfaceLanguage) {
  let notice = region.querySelector<HTMLElement>('[data-testid="openspec-draft-notice"]');
  if (!notice) {
    notice = testid(el('p', 'ap-note ap-os-draft-notice'), 'openspec-draft-notice');
    notice.id = nextId('notice');
    region.append(notice);
  }
  for (const child of [...region.children]) if (child !== notice) child.remove();
  const outcome = h?.outcome;
  const shown = outcomeText(outcome, locale);
  if (notice.textContent !== shown) notice.textContent = shown;
  region.dataset.state = outcome ?? 'none';
  if (!h || outcome !== 'refused') return;
  const area = testid(el('textarea', 'ap-summary-text ap-os-draft-text'), 'openspec-draft-text');
  // The whole sentence shows: the box takes its content's height where the browser can, else a line per 28 characters,
  // what a 320 px rail fits.
  area.readOnly = true; area.value = h.text; area.rows = Math.min(10, Math.max(3, Math.ceil(h.text.length / 28))); area.spellcheck = false;
  area.setAttribute('aria-labelledby', notice.id);
  const row = el('div', 'ap-row ap-os-draft-copy');
  button(row, 'openspec-draft-copy', say('copy', locale), () => copyDraft(h), 'outline');
  const status = testid(el('span', 'ap-note ap-os-draft-copied'), 'openspec-draft-copy-status');
  status.textContent = h.copy === 'copied' ? say('copied', locale) : h.copy === 'failed' ? say('copyFailed', locale) : '';
  row.append(status);
  region.append(area, row);
}

// ---------------------------------------------------------------------------------------------
// The slot
// ---------------------------------------------------------------------------------------------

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
  const p = testid(el('p', 'ap-note ap-os-draft-why', text), id);
  p.id = nextId('why');
  return p;
}

function renderDrafts(slot: DraftsSlot): HTMLElement | null {
  const { locale, where } = slot;
  let key: string;
  const actions: { action: DraftAction; text: string; describedBy?: string }[] = [];
  const lines: HTMLElement[] = [];
  const box = testid(el('div', 'ap-os-drafts'), `openspec-drafts-${where}`);
  box.dataset.where = where;
  if (where === 'stage') {
    key = JSON.stringify(['stage', slot.scope.directory, slot.scope.store]);
    for (const action of ['explore', 'propose'] as const) actions.push({ action, text: draftText(action, locale)! });
  } else {
    const change = slot.change;
    if (!change || change.identity.archive !== null) { mounted.delete(where); return null; }
    key = change.scopeKey;
    // A name a draft cannot carry: say so, and build nothing from it.
    if (!draftNames(change.identity)) {
      mounted.delete(where); held.delete(where);
      box.append(line('openspec-drafts-name', say('noDraftName', locale)));
      return box;
    }
    const facts = factsOf(change);
    if (!facts || facts.stage === 'archived') { mounted.delete(where); return null; }
    const can = availability(facts, locale);
    const applyLine = can.applyWhy ? line('openspec-draft-apply-why', can.applyWhy) : null;
    const archiveLine = can.archiveWhy ? line('openspec-draft-archive-why', can.archiveWhy) : null;
    if (can.apply) actions.push({ action: 'apply', text: draftText('apply', locale, change.identity)! });
    if (can.archive) actions.push({ action: 'archive', text: draftText('archive', locale, change.identity)!, describedBy: archiveLine?.id });
    if (applyLine) lines.push(applyLine);
    if (archiveLine) lines.push(archiveLine);
  }
  const hint = el('span', 'ap-sr', say('draftHint', locale));
  hint.id = nextId('hint');
  const row = testid(el('div', 'ap-row ap-os-draft-row'), 'openspec-draft-row');
  const buttons: HTMLButtonElement[] = [];
  for (const a of actions) {
    const holder = button(row, ACTION_ID[a.action], say(a.action, locale), () => activate(slot, where, key, a.action, a.text), 'outline');
    const b = holder.querySelector('button');
    if (b) {
      b.setAttribute('aria-describedby', [hint.id, a.describedBy].filter(Boolean).join(' '));
      b.title = say('draftHint', locale);
      buttons.push(b);
    }
  }
  const result = testid(el('div', 'ap-os-draft-result'), 'openspec-draft-result');
  const h = heldFor(where, key);
  paintResult(result, h, locale);
  box.append(row, hint, result, ...lines);
  const m: Mounted = { key, locale, box, result, buttons };
  mounted.set(where, m);
  if (h?.outcome === 'pending') setBusy(m, true);
  return box;
}

/** Leaving or retiring the reading forgets every result: an answer still on its way paints nothing. */
function retire() { held.clear(); mounted.clear(); lastFacts.clear(); }

// ---------------------------------------------------------------------------------------------
// Stylesheet text: one wrapping row of two buttons, the result and its copy text under it. 44 px targets on a coarse pointer.
// ---------------------------------------------------------------------------------------------

const coarse = (prefix: string) => `${prefix} .ap-os-drafts .oc-sdk-btn{min-height:44px;min-width:44px}`;
export const DRAFTS_CSS = `
.ap-os-drafts{display:flex;flex-direction:column;align-items:stretch;gap:6px;min-width:0}
.ap-os-drafts>p,.ap-os-draft-result>p{margin:0}
.ap-os-draft-row{gap:8px}
.ap-os-draft-result{display:flex;flex-direction:column;gap:6px;min-width:0}
.ap-os-draft-result[data-state="none"],.ap-os-draft-result[data-state="pending"]{margin-top:-6px}
.ap-os-draft-result>.ap-os-draft-notice{color:var(--oc-fg)}
.ap-os-draft-notice,.ap-os-draft-why{overflow-wrap:anywhere}
.ap-os-draft-text{box-sizing:border-box;resize:none;field-sizing:content;min-height:0}
.ap-os-draft-copy{gap:8px}
@media(pointer:coarse){${coarse(`html:not([${PHONE_LAYOUT_HOOKS.pointer}="fine"])`)}}
${coarse(`html[${PHONE_LAYOUT_HOOKS.pointer}="coarse"]`)}
`;

export const drafts: DraftsModule = { renderDrafts, retire };
