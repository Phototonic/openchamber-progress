// What the Map, the List and the Document of an open change share: the names of its documents and task groups, and its documents as
// pages. The views never import each other.
import type { ChangeReading as Reading } from '../../shared/openspec.ts';
import type { InterfaceLanguage } from './i18n.ts';
import { changeParts, documentChoices, labelFor, type ChangePart, type DocumentChoice } from './openspec.ts';
import { psay } from './project-plans-copy.ts';
import type { PlanPage } from './project-plans-pages.ts';
import { taskLines, type TickLine } from './project-plans-visuals.ts';

const t = (en: string, ru: string, zh: string) => ({ en, ru, 'zh-CN': zh });
export const changePageStrings = {
  docProposal: t('Proposal', 'Предложение', '提案'),
  docDesign: t('Design', 'Дизайн', '设计'),
  docSpecs: t('Specs', 'Спецификации', '规范'),
  docTasksShort: t('Tasks', 'Задачи', '任务'),
  docSpec: t('Spec change: {cap}', 'Изменение спецификации: {cap}', '规范变更：{cap}'),
  docTasks: t('Tasks: {path}', 'Задачи: {path}', '任务：{path}'),
  notRead: t('not read', 'не прочитан', '未读取'),
} as const;
const say = (key: keyof typeof changePageStrings, locale: InterfaceLanguage, vars: Record<string, string> = {}) =>
  changePageStrings[key][locale].replace(/\{(\w+)\}/g, (whole, name: string) => vars[name] ?? whole);

/** Literal text from a file or an agent, with control and direction characters removed and nothing shortened. */
export const literal = (text: string): string => labelFor(text, Number.MAX_SAFE_INTEGER).text;

const ARTIFACTS = { proposal: 'docProposal', specs: 'docSpecs', design: 'docDesign', tasks: 'docTasksShort' } as const;
/** An artifact by the name of its document where OpenSpec's own schema has it, else by the id its schema gives it. */
export const artifactName = (id: string, locale: InterfaceLanguage): string => Object.hasOwn(ARTIFACTS, id) ? say(ARTIFACTS[id as keyof typeof ARTIFACTS], locale) : literal(id);

/** A group by its heading, or by its file where it has none. */
export const partTitle = (part: Pick<ChangePart, 'heading' | 'file'>, locale: InterfaceLanguage): string =>
  part.heading !== null && literal(part.heading) || (/^tasks\.md$/i.test(part.file) ? say('docTasksShort', locale) : literal(part.file));
export const partLines = (part: Pick<ChangePart, 'tasks'>): TickLine[] => part.tasks.map(task => {
  const text = literal(task.text);
  return { text: task.textTruncated && !text.endsWith('…') ? `${text}…` : text, done: task.checked };
});
export const isPartDone = (part: Pick<ChangePart, 'tasks' | 'done'>): boolean => part.done === part.tasks.length;

/** The whole name of a document. */
export function documentLabel(choice: DocumentChoice, all: readonly DocumentChoice[], locale: InterfaceLanguage): string {
  if (choice.unnamed) return artifactName(choice.path, locale);
  const path = literal(choice.path);
  switch (choice.kind) {
    case 'proposal': return say('docProposal', locale);
    case 'design': return say('docDesign', locale);
    case 'spec': return say('docSpec', locale, { cap: choice.name.text });
    case 'tasks': return say('docTasks', locale, { path });
    // A custom schema's artifact is named by its id; one with several files names each by its path too.
    default: return all.filter(c => c.kind === 'artifact' && c.name.text === choice.name.text).length > 1 ? `${choice.name.text} · ${path}` : choice.name.text;
  }
}
const shortLabel = (choice: DocumentChoice, all: readonly DocumentChoice[], locale: InterfaceLanguage) =>
  choice.unnamed ? artifactName(choice.path, locale) : choice.kind === 'spec' ? choice.name.text : choice.kind === 'tasks' && all.filter(c => c.kind === 'tasks').length === 1 ? say('docTasksShort', locale)
    : choice.kind === 'tasks' ? literal(choice.path) : documentLabel(choice, all, locale);

/** The groups of one task document, or none where not every task of the change is known. */
export const partsOf = (choice: Pick<DocumentChoice, 'path' | 'state'>, parts: readonly ChangePart[] | null): ChangePart[] => choice.state === 'listed' ? (parts ?? []).filter(part => part.file === choice.path) : [];
/** The documents of a change in their order: a page each, written or not. */
export function changePages(reading: Reading, locale: InterfaceLanguage): PlanPage[] {
  const choices = documentChoices(reading.documents, reading.artifacts), parts = changeParts(reading);
  return choices.map((choice): PlanPage => {
    const mine = partsOf(choice, parts), total = mine.reduce((sum, part) => sum + part.tasks.length, 0), done = mine.reduce((sum, part) => sum + part.done, 0), written = choice.state !== 'not-written';
    return {
      id: choice.id, name: shortLabel(choice, choices, locale), full: documentLabel(choice, choices, locale), written, corner: choice.state === 'listed' && (total > 0 ? done === total : choice.kind !== 'tasks'),
      lines: total > 0 ? taskLines(mine.map(part => ({ steps: partLines(part) }))) : null, count: total > 0 ? { done, total } : null,
      state: choice.state === 'listed' ? psay('written', locale) : written ? say('notRead', locale) : psay('notWritten', locale),
    };
  });
}
