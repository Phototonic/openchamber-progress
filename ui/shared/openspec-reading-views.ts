// Slot: List, Document and History for a change. Read-only throughout: a task's mark mirrors its file and cannot be
// ticked, a document is inert text, and what agents sent is kept apart from the files as updates from agents. The words,
// the stylesheet text and the renderers are this module's own; it reads only what its slot hands it.
import { mountSelect, mountSpinner } from '@openchamber/sdk/ui';
import type { ChangeReading as Reading, DocumentEntry, IncompleteReason, LinkedPlan, PlanRef, TaskEvidence, TaskRow } from '../../shared/openspec.ts';
import { button, documentView, el, shellCopy, testid } from './components.ts';
import { isMarkdownDocument, parseDocumentMarkdown, renderDocumentMarkdown } from './document-markdown.ts';
import { absoluteTime, relativeAge } from './format.ts';
import type { InterfaceLanguage } from './i18n.ts';
import { EMPTY_LIVE, sessionLabel } from './live.ts';
import { lifecycleLabel, statusLabel } from './model.ts';
import { documentChoices, evidenceByTask, groupTasks, labelFor, taskKey, type DocumentChoice, type EvidenceView } from './openspec.ts';
import type { OpenSpecCalls, ReadingViewsModule, ReadingViewSlot } from './openspec-shell.ts';
import { icon } from './primitives.ts';

// ---------------------------------------------------------------------------------------------
// Words. The first block is the approved table, verbatim; the second covers states it has no line for.
// ---------------------------------------------------------------------------------------------

const t = (en: string, ru: string, zh: string) => ({ en, ru, 'zh-CN': zh });
export const readingViewsStrings = {
  // List
  noTaskFile: t('No task file is written yet.', 'Файл задач ещё не написан.', '尚未编写任务文件。'),
  noTracking: t('This change’s schema has no task list.', 'В схеме этого изменения нет списка задач.', '此变更的架构没有任务列表。'),
  fileUnread: t('{path} could not be read: it is larger than 256 KB.', 'Не удалось прочитать {path}: файл больше 256 КБ.', '无法读取 {path}：文件超过 256 KB。'),
  checked: t('Checked', 'Отмечено', '已勾选'),
  unchecked: t('Not checked', 'Не отмечено', '未勾选'),
  agentLine: t('Agents: {status} · {who} · {age}', 'От агентов: {status} · {who} · {age}', '智能体：{status} · {who} · {age}'),
  applyAllChecked: t('Every task is checked.', 'Все задачи отмечены.', '所有任务均已勾选。'),
  // Document
  docProposal: t('Proposal', 'Предложение', '提案'),
  docDesign: t('Design', 'Дизайн', '设计'),
  docSpec: t('Spec change: {cap}', 'Изменение спецификации: {cap}', '规范变更：{cap}'),
  docTasks: t('Tasks: {path}', 'Задачи: {path}', '任务：{path}'),
  docNotWritten: t('{doc} · not written yet', '{doc} · ещё не написан', '{doc} · 尚未编写'),
  docNotRead: t('{doc} · not read, larger than 256 KB', '{doc} · не прочитан, больше 256 КБ', '{doc} · 未读取，超过 256 KB'),
  docChooser: t('Document', 'Документ', '文档'),
  // History
  historyFiles: t('This view does not show the history of the files themselves.', 'История самих файлов здесь не показана.', '此处不显示文件本身的历史。'),
  linkedPlans: t('Plans for this change', 'Планы для этого изменения', '此变更的计划'),
  openPlan: t('Open plan', 'Открыть план', '打开计划'),
  unmatched: t('Agent updates that match no task', 'Обновления агентов без подходящей задачи', '未对应任何任务的智能体更新'),
  unattached: t('Plans that may belong here', 'Планы, которые могут относиться сюда', '可能属于此处的计划'),
  unattachedWhy: t('An archived change has the same name, so this plan is shown under both.', 'В архиве есть изменение с тем же именем, поэтому план показан в обоих.', '已归档的变更中有同名变更，因此此计划在两处都显示。'),
  movedWithArchive: t('Moved with the archive', 'Перенесён вместе с архивом', '已随归档移动'),
  evidenceUnavailable: t('Updates from agents could not be read.', 'Не удалось прочитать обновления от агентов.', '无法读取智能体的更新。'),
  evidenceIncomplete: t('Some plans may be missing here.', 'Здесь могут быть показаны не все планы.', '此处可能缺少部分计划。'),
  readFailed: t('OpenSpec changes could not be read.', 'Не удалось прочитать изменения OpenSpec.', '无法读取 OpenSpec 变更。'),
  tryAgain: t('Try again', 'Повторить', '重试'),

  // Lines the table does not hold.
  tasksUnknown: t('The tasks of this change are not known.', 'Задачи этого изменения неизвестны.', '此变更的任务未知。'),
  fileNotReadPlain: t('{path} could not be read.', 'Не удалось прочитать {path}.', '无法读取 {path}。'),
  fileNotWritten: t('{path} is not written yet.', '{path} ещё не написан.', '{path} 尚未编写。'),
  agentAssigned: t('assigned to {who}', 'назначена: {who}', '分配给 {who}'),
  docNotReadPlain: t('{doc} · not read', '{doc} · не прочитан', '{doc} · 未读取'),
  noDocuments: t('This change has no documents yet.', 'В этом изменении пока нет документов.', '此变更还没有文档。'),
  docLoading: t('Reading the document…', 'Чтение документа…', '正在读取文档…'),
  docFailed: t('This document could not be read.', 'Не удалось прочитать этот документ.', '无法读取此文档。'),
  docPartial: t('Only the first part of this document is shown.', 'Показана только первая часть документа.', '仅显示此文档的前一部分。'),
  changeLoading: t('Reading the change…', 'Чтение изменения…', '正在读取变更…'),
  evidenceLoading: t('Reading updates from agents…', 'Чтение обновлений от агентов…', '正在读取智能体的更新…'),
  evidenceUnverified: t('This progress service is not connected to a verified OpenCode setup.', 'Эта служба прогресса не подключена к проверенной настройке OpenCode.', '此进度服务未连接到经过验证的 OpenCode 设置。'),
  noLinkedPlans: t('No plan from agents names the documents of this change.', 'Ни один план от агентов не указывает на документы этого изменения.', '没有来自智能体的计划指向此变更的文档。'),
  planUpdated: t('updated {age}', 'обновлён {age}', '更新于 {age}'),
} as const;
type Key = keyof typeof readingViewsStrings;
const say = (key: Key, locale: InterfaceLanguage, vars: Record<string, string | number> = {}) =>
  readingViewsStrings[key][locale].replace(/\{(\w+)\}/g, (whole, name: string) => (name in vars ? String(vars[name]) : whole));

// ---------------------------------------------------------------------------------------------
// Calls and state the shell is gaining: a host link opener, a session's name, and List's unfinished-only choice
// held with the reading (the shell then puts the existing toggle in the view row). Until the shell offers them,
// links are shown as text, a session is named by its short id, and List draws the same toggle itself.
// ---------------------------------------------------------------------------------------------

type Change = ReadingViewSlot['change'];
type Calls = OpenSpecCalls & { openUrl?(url: string): void; sessionLabel?(id: string): string };
type HeldChange = Change & { unfinished?: boolean; setUnfinished?(value: boolean): void };

const openUrlOf = (slot: ReadingViewSlot): ((url: string) => void) | undefined => {
  const calls = slot.calls as Calls;
  return typeof calls.openUrl === 'function' ? url => calls.openUrl!(url) : undefined;
};
const sessionName = (slot: ReadingViewSlot, id: string) => (slot.calls as Calls).sessionLabel?.(id) ?? sessionLabel(id, EMPTY_LIVE, slot.locale);

/** The unfinished-only choice while the shell does not hold it: per change, in memory only, never stored. */
const localFilter = new Map<string, boolean>();
function unfinishedFilter(change: Change, repaint: () => void): { unfinished: boolean; set(value: boolean): void; own: boolean } {
  const held = change as HeldChange;
  if (typeof held.setUnfinished === 'function') return { unfinished: held.unfinished === true, set: v => held.setUnfinished!(v), own: false };
  const key = JSON.stringify(change.identity);
  return {
    unfinished: localFilter.get(key) === true, own: true,
    set: value => { if (localFilter.size >= 64 && !localFilter.has(key)) localFilter.clear(); localFilter.set(key, value); repaint(); },
  };
}

// ---------------------------------------------------------------------------------------------
// Shared pieces
// ---------------------------------------------------------------------------------------------

const section = (id: string, view: string) => {
  const box = testid(el('section', 'ap-openspec-reading'), id);
  box.dataset.view = view;
  return box;
};

/** Literal text from a file or an agent, with control and direction characters removed and nothing shortened. */
const literal = (text: string) => labelFor(text, Number.MAX_SAFE_INTEGER).text;

function busy(id: string, label: string) {
  const box = testid(el('div', 'ap-row ap-note'), id);
  box.setAttribute('role', 'status');
  mountSpinner(box, { size: 'sm', label });
  return box;
}

function failedLine(id: string, text: string, locale: InterfaceLanguage, retry: () => void) {
  const box = testid(el('div', 'ap-os-failed'), id);
  box.setAttribute('role', 'status');
  box.append(el('p', '', text));
  button(box, `${id}-retry`, say('tryAgain', locale), retry, 'outline');
  return box;
}

/** The change's own facts, or the line that stands in for them while they are read again. */
function withReading(slot: ReadingViewSlot, box: HTMLElement, draw: (reading: Reading) => void): HTMLElement {
  const read = slot.change.change;
  if (read.state === 'loading') box.append(busy('openspec-change-loading', say('changeLoading', slot.locale)));
  else if (read.state === 'failed') box.append(failedLine('openspec-change-failed', say('readFailed', slot.locale), slot.locale, slot.calls.refresh));
  else draw(read.value.reading);
  return box;
}

/** Evidence exactly as the data layer attached it, or nothing while it is not read, unavailable or failed. */
function evidenceOf(slot: ReadingViewSlot, reading: Reading): EvidenceView | null {
  const read = slot.change.evidence;
  if (read.state !== 'ready' || !read.value.available) return null;
  return evidenceByTask(reading, read.value);
}

/** A time. Exact, it ticks with the frame's labels; a lower bound carries the plus mark and keeps its painted text. */
function timeNode(iso: string, exact: boolean, locale: InterfaceLanguage) {
  const node = el('time', 'ap-os-time');
  node.dateTime = iso;
  node.title = absoluteTime(iso, locale);
  const text = relativeAge(iso, Date.now(), locale);
  if (exact) { node.dataset.age = ''; node.textContent = text; } else { node.dataset.lowerBound = ''; node.textContent = text.replace(/\d+/, '$&+'); }
  return node;
}

/** A sentence with one element where the text holds the place mark. */
const MARK = '\u0000';
function withNode(text: string, node: Node): (string | Node)[] {
  const [before, after = ''] = text.split(MARK);
  return [before!, node, after].filter(part => part !== '');
}

/** "Action: name" for an accessible name, with the colon of the language. */
const named = (what: string, name: string, locale: InterfaceLanguage) => `${what}${locale === 'zh-CN' ? '：' : ': '}${name}`;

const fileReason = (path: string, reason: IncompleteReason | undefined, locale: InterfaceLanguage) =>
  reason === 'file-oversized' ? say('fileUnread', locale, { path }) : say('fileNotReadPlain', locale, { path });

const WIRE_LIFECYCLE = { active: 'active', finished: 'completed', cancelled: 'cancelled', failed: 'failed' } as const;

// ---------------------------------------------------------------------------------------------
// List
// ---------------------------------------------------------------------------------------------

function agentLine(slot: ReadingViewSlot, evidence: TaskEvidence) {
  const { locale } = slot;
  const line = testid(el('p', 'ap-note ap-os-agent'), 'openspec-agent-line');
  const at = evidence.since ?? (evidence.blocker ? { at: evidence.blocker.reportedAt, exact: true } : null);
  const who = evidence.reporter !== null ? sessionName(slot, evidence.reporter) : '';
  // The template keeps its order in every language; a part that is absent takes its separator with it.
  const text = say('agentLine', locale, { status: statusLabel(evidence.status, locale), who, age: MARK })
    .split(' · ').filter(part => part.trim() !== '' && (part !== MARK || at !== null)).join(' · ');
  line.append(...(at ? withNode(text, timeNode(at.at, at.exact, locale)) : [text]));
  if (evidence.assignee !== null) line.append(` · ${say('agentAssigned', locale, { who: sessionName(slot, evidence.assignee) })}`);
  if (evidence.blocker?.reason) line.append(' · ', el('span', 'ap-os-agent-reason', literal(evidence.blocker.reason)));
  return line;
}

function taskRow(slot: ReadingViewSlot, row: TaskRow, evidence: TaskEvidence[] | undefined) {
  const { locale } = slot;
  const item = testid(el('li', 'ap-trow-li'), `openspec-task-${row.number}`);
  item.dataset.status = row.checked ? 'done' : 'pending';
  item.dataset.key = taskKey(row.file, row.line);
  const wrap = el('div', 'ap-trow'), line = el('div', 'ap-trow-line');
  const mark = document.createElement('input');
  mark.type = 'checkbox'; mark.disabled = true; mark.checked = row.checked;
  mark.className = 'ap-os-mark';
  mark.setAttribute('aria-label', say(row.checked ? 'checked' : 'unchecked', locale));
  const text = literal(row.text);
  line.append(mark, el('span', 'ap-os-num', String(row.number)), el('span', 'ap-trow-title', row.textTruncated && !text.endsWith('…') ? `${text}…` : text));
  wrap.append(line);
  for (const one of evidence ?? []) wrap.append(agentLine(slot, one));
  item.append(wrap);
  return item;
}

function drawTasks(slot: ReadingViewSlot, box: HTMLElement, reading: Reading, unfinished: boolean) {
  const { locale } = slot;
  const list = groupTasks(reading, { unfinishedOnly: unfinished });
  if (list.state !== 'tasks') {
    const key: Key = list.state === 'no-tracking' ? 'noTracking' : list.state === 'not-written' ? 'noTaskFile' : 'tasksUnknown';
    box.append(testid(el('p', 'ap-note', say(key, locale)), `openspec-no-tasks-${list.state}`));
    return;
  }
  const evidence = evidenceOf(slot, reading);
  let shown = 0;
  for (const group of list.groups) {
    const file = literal(group.file);
    const holder = testid(el('div', 'ap-os-file'), `openspec-file-${group.file}`);
    if (list.showFiles) holder.append(el('h3', 'ap-h ap-os-file-h', file));
    if (group.state === 'not-read') holder.append(testid(el('p', 'ap-note', fileReason(file, group.reason, locale)), 'openspec-unread-file'));
    else if (group.state === 'not-written') holder.append(testid(el('p', 'ap-note', say('fileNotWritten', locale, { path: file })), 'openspec-unwritten-file'));
    const ul = el('ul', 'ap-os-tasks');
    if (list.showFiles) ul.setAttribute('aria-label', file);
    for (const part of group.sections) {
      const li = el('li', 'ap-pgroup');
      const inner = el('div', 'ap-pgroup-box');
      const heading = part.heading !== null ? literal(part.heading) : null;
      if (heading) inner.append(el('h4', 'ap-pgroup-h', heading));
      const rows = el('ul', 'ap-pgroup-rows');
      if (heading) rows.setAttribute('aria-label', heading);
      for (const row of part.tasks) { rows.append(taskRow(slot, row, evidence?.byTask.get(taskKey(row.file, row.line)))); shown++; }
      inner.append(rows); li.append(inner); ul.append(li);
    }
    if (ul.childElementCount) holder.append(ul);
    box.append(holder);
  }
  if (unfinished && shown === 0 && reading.tasks.length > 0) box.append(testid(el('p', 'ap-note', say('applyAllChecked', locale)), 'openspec-all-checked'));
}

/** The existing List toggle: the same name, mark and pressed state as a plan's. */
function filterToggle(locale: InterfaceLanguage, filter: { unfinished: boolean; set(value: boolean): void }) {
  const name = shellCopy(locale).unfinishedOnly;
  const b = testid(el('button', 'ap-view-filter'), 'list-filter-unfinished');
  b.type = 'button';
  b.setAttribute('aria-pressed', String(filter.unfinished));
  b.setAttribute('aria-label', name);
  b.title = name;
  b.append(icon('filter'));
  b.addEventListener('click', () => filter.set(!filter.unfinished));
  return b;
}

function renderList(slot: ReadingViewSlot): HTMLElement {
  const box = section('openspec-list', 'list');
  const paint = (focusToggle: boolean) => {
    box.replaceChildren();
    const filter = unfinishedFilter(slot.change, () => paint(true));
    withReading(slot, box, reading => {
      if (filter.own) {
        const bar = el('div', 'ap-os-filter-row');
        const toggle = filterToggle(slot.locale, filter);
        bar.append(toggle); box.append(bar);
        if (focusToggle) toggle.focus();
      }
      drawTasks(slot, box, reading, filter.unfinished);
    });
  };
  paint(false);
  return box;
}

// ---------------------------------------------------------------------------------------------
// Document
// ---------------------------------------------------------------------------------------------

function choiceLabel(choice: DocumentChoice, all: readonly DocumentChoice[], locale: InterfaceLanguage) {
  const path = literal(choice.path);
  const doc = choice.kind === 'proposal' ? say('docProposal', locale)
    : choice.kind === 'design' ? say('docDesign', locale)
      : choice.kind === 'spec' ? say('docSpec', locale, { cap: choice.name.text })
        : choice.kind === 'tasks' ? say('docTasks', locale, { path })
          // A custom schema's artifact is named by its id; one with several files names each by its path too.
          : all.filter(c => c.kind === 'artifact' && c.name.text === choice.name.text).length > 1 ? `${choice.name.text} · ${path}` : choice.name.text;
  if (choice.state === 'not-written') return say('docNotWritten', locale, { doc });
  if (choice.state === 'not-read') return say(choice.reason === 'file-oversized' ? 'docNotRead' : 'docNotReadPlain', locale, { doc });
  return doc;
}

function documentBody(slot: ReadingViewSlot, choice: DocumentChoice, label: string) {
  const { locale } = slot, access = slot.change.documents;
  const wrap = testid(el('section', 'ap-doc'), 'openspec-document-body');
  wrap.dataset.captureName = label;
  wrap.dataset.state = choice.state;
  if (!choice.selectable) { wrap.append(testid(el('p', 'ap-note', label), 'openspec-document-state')); return wrap; }
  const read = access.text(choice.id);
  // Asked for once; a failed read is asked for again only by Try again, so a paint never loops on a failure.
  if (read === null) access.request(choice.id);
  if (read === null || read.state === 'loading') { wrap.append(busy('openspec-document-loading', say('docLoading', locale))); return wrap; }
  if (read.state === 'failed') { wrap.append(failedLine('openspec-document-failed', say('docFailed', locale), locale, () => access.request(choice.id))); return wrap; }
  const doc = read.value;
  if (doc.notRead) {
    const reason: Key = doc.notRead.reasons.includes('file-oversized') ? 'docNotRead' : 'docNotReadPlain';
    wrap.append(testid(el('p', 'ap-note', say(reason, locale, { doc: label })), 'openspec-document-state'));
    return wrap;
  }
  if (!doc.complete || doc.shortened) wrap.append(testid(el('p', 'ap-doc-warn', say('docPartial', locale)), 'openspec-document-partial'));
  // Find keeps its query only within one document of one change as read at one time.
  wrap.dataset.findKey = JSON.stringify([slot.change.identity, choice.id, read.at]);
  const tokens = isMarkdownDocument(doc.path) ? parseDocumentMarkdown(doc.text) : null;
  const body = testid(tokens ? el('div', 'ap-doc-markdown') : el('pre', 'ap-os-plain'), 'document-text');
  body.tabIndex = 0;
  body.dataset.scrollKey = `openspec-doc-${wrap.dataset.findKey}`;
  if (tokens) renderDocumentMarkdown(body, tokens, locale, openUrlOf(slot));
  else body.textContent = doc.text;
  wrap.append(body);
  return wrap;
}

function renderDocument(slot: ReadingViewSlot): HTMLElement {
  const box = section('openspec-document', 'document');
  return withReading(slot, box, reading => {
    const { locale } = slot, access = slot.change.documents;
    const choices = documentChoices(reading.documents);
    if (!choices.length) { box.append(testid(el('p', 'ap-note', say('noDocuments', locale)), 'openspec-no-documents')); return; }
    const chosen = choices.find(c => c.id === access.selected) ?? choices.find(c => c.selectable) ?? choices[0]!;
    const labels = new Map(choices.map(c => [c.id, choiceLabel(c, choices, locale)] as const));
    const label = labels.get(chosen.id)!;
    const view = documentView(box, locale, () => slot.change.setView('map'), documentBody(slot, chosen, label));
    // The chooser names the document; the heading stays for assistive technology.
    const heading = view.querySelector<HTMLElement>('[data-testid="document-heading"]');
    heading?.classList.add('ap-sr');
    const picker = testid(el('div', 'ap-picker ap-title-picker ap-os-doc-chooser'), 'openspec-doc-chooser');
    mountSelect(picker, { label: say('docChooser', locale), value: chosen.id, options: choices.map(c => ({ id: c.id, label: labels.get(c.id)! })), onChange: id => { if (id !== chosen.id) access.select(id); } });
    const trigger = picker.querySelector<HTMLElement>('.oc-sdk-trigger');
    if (trigger) { trigger.removeAttribute('aria-labelledby'); trigger.setAttribute('aria-label', named(say('docChooser', locale), label, locale)); trigger.title = label; }
    if (heading) heading.after(picker); else view.prepend(picker);
    box.append(view);
  });
}

// ---------------------------------------------------------------------------------------------
// History
// ---------------------------------------------------------------------------------------------

function list(id: string, title: string, rows: HTMLElement[]) {
  const group = testid(el('div', 'ap-pgroup ap-os-history-list'), id);
  const inner = el('div', 'ap-pgroup-box');
  const ul = el('ul', 'ap-pgroup-rows');
  ul.setAttribute('aria-label', title);
  ul.append(...rows);
  inner.append(el('h4', 'ap-pgroup-h', title), ul); group.append(inner);
  return group;
}

function plainRow(id: string, title: string, notes: (string | Node)[], end?: HTMLElement) {
  const li = testid(el('li', 'ap-trow-li'), id);
  const wrap = el('div', 'ap-trow'), line = el('div', 'ap-trow-line');
  line.append(el('span', 'ap-trow-title', title));
  if (end) { const holder = el('span', 'ap-trow-end'); holder.append(end); line.append(holder); }
  wrap.append(line);
  if (notes.length) { const note = el('p', 'ap-note'); note.append(...notes); wrap.append(note); }
  li.append(wrap);
  return li;
}

function planRow(slot: ReadingViewSlot, id: string, title: string, plan: PlanRef, notes: (string | Node)[]) {
  const name = literal(title);
  const open = testid(el('button', 'ap-link', say('openPlan', slot.locale)), `${id}-open`);
  open.type = 'button';
  open.setAttribute('aria-label', named(say('openPlan', slot.locale), name, slot.locale));
  open.addEventListener('click', () => slot.calls.openPlan(plan));
  return plainRow(id, name, notes, open);
}

function linkedNotes(plan: LinkedPlan, locale: InterfaceLanguage): (string | Node)[] {
  const lifecycle = WIRE_LIFECYCLE[plan.lifecycle as keyof typeof WIRE_LIFECYCLE];
  const notes: (string | Node)[] = [];
  if (lifecycle) notes.push(`${lifecycleLabel(lifecycle, locale)} · `);
  notes.push(...withNode(say('planUpdated', locale, { age: MARK }), timeNode(plan.reportedAt, true, locale)));
  if (plan.movedWithArchive) notes.push(` · ${say('movedWithArchive', locale)}`);
  return notes;
}

/** Reasons saying the progress service is not tied to a verified setup: a refused read, or a reply without evidence. Any other gives no reason, and none is ever shown as a code. */
const UNVERIFIED = new Set(['source-unverified', 'binding']);

function renderHistory(slot: ReadingViewSlot): HTMLElement {
  const box = section('openspec-history', 'history');
  const { locale } = slot;
  box.append(testid(el('p', 'ap-note', say('historyFiles', locale)), 'openspec-history-files'));
  const read = slot.change.evidence;
  if (read.state === 'loading') { box.append(busy('openspec-evidence-loading', say('evidenceLoading', locale))); return box; }
  if (read.state === 'failed' || !read.value.available) {
    const code: string | null = read.state === 'failed' ? read.reason : read.value.reason;
    const holder = testid(el('div', 'ap-os-failed'), 'openspec-evidence-unavailable');
    holder.setAttribute('role', 'status');
    holder.append(el('p', '', say('evidenceUnavailable', locale)));
    if (code !== null && UNVERIFIED.has(code)) holder.append(testid(el('p', 'ap-note', say('evidenceUnverified', locale)), 'openspec-evidence-why'));
    button(holder, 'openspec-evidence-retry', say('tryAgain', locale), slot.calls.refresh, 'outline');
    box.append(holder);
    return box;
  }
  const evidence = read.value;
  const reading = slot.change.change.state === 'ready' ? slot.change.change.value.reading : null;
  // A match this reading cannot confirm (the file changed, or its text is not unique) is listed as matching no task.
  const stale = reading ? evidenceByTask(reading, evidence).stale : [];

  const plans = evidence.plans.map((p, i) => planRow(slot, `openspec-linked-${i}`, p.title, p.plan, linkedNotes(p, locale)));
  if (plans.length) box.append(list('openspec-linked-plans', say('linkedPlans', locale), plans));
  else box.append(testid(el('p', 'ap-note', say('noLinkedPlans', locale)), 'openspec-no-linked-plans'));

  const unmatched = [...evidence.unmatched.map(u => ({ title: u.title, status: u.status })), ...stale.map(s => ({ title: s.task.text, status: s.status }))]
    .map((u, i) => plainRow(`openspec-unmatched-${i}`, literal(u.title), [statusLabel(u.status, locale)]));
  if (unmatched.length) box.append(list('openspec-unmatched', say('unmatched', locale), unmatched));

  const unattached = evidence.unattached.map((p, i) => planRow(slot, `openspec-unattached-${i}`, p.title, p.plan, [say('unattachedWhy', locale)]));
  if (unattached.length) box.append(list('openspec-unattached', say('unattached', locale), unattached));

  if (!evidence.completeness.complete) box.append(testid(el('p', 'ap-note', say('evidenceIncomplete', locale)), 'openspec-evidence-incomplete'));
  return box;
}

// ---------------------------------------------------------------------------------------------
// Stylesheet: every rule is held under this module's own section class.
// ---------------------------------------------------------------------------------------------

export const READING_VIEWS_CSS = `
.ap-openspec-reading{display:flex;flex-direction:column;gap:4px;min-width:0}
.ap-openspec-reading .ap-trow>.ap-trow-line{display:flex;flex-wrap:wrap;align-items:center;column-gap:9px;min-height:32px;margin:0 -6px;padding:4px 6px;border-radius:6px}
.ap-openspec-reading .ap-os-mark{margin:0;flex:none;inline-size:14px;block-size:14px}
.ap-openspec-reading .ap-os-num{flex:none;min-width:2.2em;color:var(--oc-muted);font-variant-numeric:tabular-nums;font-size:12px}
.ap-openspec-reading .ap-trow .ap-note{margin:0 0 4px;overflow-wrap:anywhere}
.ap-openspec-reading .ap-os-tasks{list-style:none;margin:0;padding:0}
.ap-openspec-reading .ap-os-file-h{margin:8px 0 2px;font-size:12px;overflow-wrap:anywhere}
.ap-openspec-reading .ap-os-filter-row{display:flex;justify-content:flex-end}
.ap-openspec-reading .ap-os-failed{display:flex;flex-direction:column;align-items:flex-start;gap:6px}
.ap-openspec-reading .ap-os-failed>p{margin:0}
.ap-openspec-reading .ap-os-doc-chooser{flex:1 1 6rem;min-width:0;max-width:100%}
.ap-openspec-reading .ap-os-doc-chooser .oc-sdk-select{max-width:100%;min-width:0}
.ap-openspec-reading .ap-os-doc-chooser .oc-sdk-trigger{max-width:100%;color:var(--oc-fg);font-size:13px;font-weight:600}
.ap-openspec-reading .ap-os-doc-chooser .oc-sdk-trigger-value{display:block;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ap-openspec-reading .ap-os-doc-chooser .oc-sdk-trigger-chevron{order:0;flex:none}
@media(pointer:coarse){.ap-openspec-reading .ap-os-doc-chooser .oc-sdk-trigger,.ap-openspec-reading .ap-trow-end .ap-link{min-height:44px;min-width:44px}}
[data-device-pointer="coarse"] .ap-openspec-reading .ap-os-doc-chooser .oc-sdk-trigger,[data-device-pointer="coarse"] .ap-openspec-reading .ap-trow-end .ap-link{min-height:44px;min-width:44px}
@media(forced-colors:active){.ap-openspec-reading .ap-os-doc-chooser .oc-sdk-trigger{border:1px solid ButtonText}}
.ap-openspec-reading .ap-os-plain{white-space:pre-wrap;overflow-wrap:anywhere}
.ap-openspec-reading .ap-document-view,.ap-openspec-reading .ap-document-view>.ap-doc{flex:none}
.ap-openspec-reading .ap-document-view [data-testid=document-text]{flex:none;min-height:0;max-height:none}
.ap-openspec-reading .ap-os-history-list{margin-top:8px}
`;

export const readingViews: ReadingViewsModule = { renderList, renderDocument, renderHistory };

/** The chooser's entries for a reading's documents, in its order and words. */
export const documentLabels = (documents: readonly DocumentEntry[], locale: InterfaceLanguage) => {
  const choices = documentChoices(documents);
  return choices.map(c => ({ id: c.id, label: choiceLabel(c, choices, locale), selectable: c.selectable }));
};
