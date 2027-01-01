// What the plan files of Spec Kit, Superpowers, Oh My OpenAgent, OmO-Slim and GSD are said to mean on screen. The files are not
// reports: a task is done or not done, never ready or in progress, and an order, group, wave or mark is never a prerequisite.
import { PLAN_PLACES, SUPERPOWERS_ELSEWHERE, type ProjectPlanDocument, type ProjectPlanGap, type ProjectPlanItem, type ProjectPlanReading, type ProjectPlanSummary, type ProjectPlanTool } from '../../shared/project-plans.ts';
import type { InterfaceLanguage } from './i18n.ts';
import { labelFor } from './openspec.ts';
import type { MarkStatus } from './primitives.ts';
import { listOf, namesOf, psay } from './project-plans-copy.ts';
import { MINI_MAX, type MiniTask } from './project-plans-visuals.ts';

export type FilePlanView = 'map' | 'list' | 'document';

/** Everything is done and no other work stands beside it, or the tool itself ended the plan. One whose verification asks for more is not over. */
export function isFinished(plan: Pick<ProjectPlanSummary, 'counts' | 'unread' | 'work' | 'verification'>): boolean {
  if (plan.verification === 'gaps' || plan.verification === 'person') return false;
  return plan.work === 'completed' || plan.work === 'abandoned' || (!plan.unread && plan.counts.total > 0 && plan.counts.done === plan.counts.total);
}
/** No task of it has a state in its files. */
export const isUntracked = (plan: Pick<ProjectPlanSummary, 'counts'>): boolean => plan.counts.total > 0 && plan.counts.unknown === plan.counts.total;

/** Said when the item the reader had open is not in a newer reading. A progress file that is written over drops a lane for any reason, and may still name one that is not shown. */
export const goneText = (plan: Pick<ProjectPlanReading, 'pass'>, locale: InterfaceLanguage): string => psay(plan.pass ? 'entryGone' : 'selectedGone', locale);

/** The one short word of a plan: what asks for attention first, then what the tool recorded. */
export function planWord(plan: ProjectPlanSummary, locale: InterfaceLanguage): string | null {
  const over = isFinished(plan);
  if (plan.verification === 'gaps') return psay('wordGaps', locale);
  if (plan.verification === 'person') return psay('wordPerson', locale);
  if (plan.work === 'abandoned') return psay('wordAbandoned', locale);
  if (plan.work === 'paused' && !over) return psay('wordPaused', locale);
  if (plan.current && !over) return psay('wordCurrent', locale);
  // "Completed" by the tool while its own checkboxes disagree is worth a word; beside a full count it is not.
  if (plan.work === 'completed') return plan.counts.done < plan.counts.total ? psay('wordCompleted', locale) : null;
  if (plan.counts.stopped > 0) return psay('wordStopped', locale, { n: plan.counts.stopped });
  if (plan.work === 'active' && !over) return psay('wordStarted', locale);
  return isUntracked(plan) ? psay('wordUntracked', locale) : null;
}
/** The word says something that the bar and its count do not. That a plan was begun, or is the tool's current one, is only spoken. */
export const wordShown = (plan: ProjectPlanSummary): boolean => plan.verification === 'gaps' || plan.verification === 'person' || plan.work === 'abandoned' || (!isFinished(plan) && plan.work === 'paused') || (plan.work === 'completed' && plan.counts.done < plan.counts.total) || (!plan.current && plan.counts.stopped > 0) || (!plan.current && isUntracked(plan));
export const wordStatus = (plan: ProjectPlanSummary): string => plan.verification === 'gaps' || plan.verification === 'person' ? 'blocked' : 'idle';

/** The tool whose folder holds this file, or null: a cause without a file speaks for none. `plans` are those of the same reply. */
export function toolOfFile(file: string | null, plans: readonly Pick<ProjectPlanSummary, 'id'>[] = []): ProjectPlanTool | null {
  if (file === null) return null;
  const under = (folder: string) => file === folder || file.startsWith(`${folder}/`);
  // A feature of Spec Kit may be called `plans`: then the folder and the files each feature has are its own.
  if (/^specs\/plans(?:\/(?:spec|plan|tasks)\.md)?$/.test(file) && plans.some(({ id }) => id.tool === 'speckit' && id.path === 'specs/plans') && !plans.some(({ id }) => id.tool === 'superpowers' && id.path === file)) return 'speckit';
  // Otherwise `specs/plans` is a place of Superpowers in the folder of another tool. `docs` and the project folder, where only names count, belong to nobody.
  const place = [...SUPERPOWERS_ELSEWHERE.filter(at => !at.named), ...PLAN_PLACES].find(at => under(at.folder));
  if (place) return place.tool;
  return under('.specify') ? 'speckit' : under('.superpowers') ? 'superpowers' : under('.omo') || under('.sisyphus') ? 'omo' : under('.slim') ? 'slim' : under('.planning') ? 'gsd' : null;
}
/** The files that were not read, each once. A bound that was reached names a folder that was not looked through to its end: that is no unread file. */
export const unreadGaps = (gaps: readonly ProjectPlanGap[]): ProjectPlanGap[] => [...new Map(gaps.filter(gap => gap.file !== null && gap.reason !== 'bound-reached').map(gap => [gap.file, gap])).values()];
/** One such file, with the reason where it helps the reader. */
export function gapText(gap: ProjectPlanGap, locale: InterfaceLanguage): string {
  const why = gap.reason === 'file-linked' ? 'gapLinked' : gap.reason === 'file-oversized' ? 'gapOversized' : gap.reason === 'file-not-text' ? 'gapNotText' : null, file = cleanName(gap.file ?? '', 512);
  return why ? psay('gapFile', locale, { file, why: psay(why, locale) }) : file;
}

/** How many files were not read, then each of them with the reason. */
export const unreadFiles = (files: readonly ProjectPlanGap[], locale: InterfaceLanguage): string[] => files.length ? [psay('notRead', locale, { n: files.length }), ...files.map(gap => gapText(gap, locale))] : [];

/** An open plan's items by key, with what names what. */
export interface FilePlan {
  readonly reading: ProjectPlanReading;
  readonly byKey: ReadonlyMap<string, ProjectPlanItem>;
  /** Any item names a prerequisite in this plan. */
  readonly linked: boolean;
  /** The items that name this one. */
  holds(key: string): readonly ProjectPlanItem[];
}
export function filePlan(reading: ProjectPlanReading): FilePlan {
  const byKey = new Map(reading.items.map(item => [item.key, item])), holds = new Map<string, ProjectPlanItem[]>();
  for (const item of reading.items) for (const key of new Set(item.waits)) { const list = holds.get(key); if (list) list.push(item); else holds.set(key, [item]); }
  return { reading, byKey, linked: reading.items.some(item => item.waits.length > 0), holds: key => holds.get(key) ?? [] };
}

/** A name for display: control and direction characters removed. */
export const cleanName = (text: string, cap = 256): string => labelFor(text, cap).text;
/** The id a file gives an item, else its title. */
export const shortName = (item: ProjectPlanItem): string => item.label !== null ? cleanName(item.label) : cleanName(item.title, 60);
export const fullName = (item: ProjectPlanItem): string => item.label !== null ? `${cleanName(item.label)}${/^\d+$/.test(item.label) ? '.' : ''} ${cleanName(item.title)}` : cleanName(item.title);

export const markOfItem = (item: ProjectPlanItem): MarkStatus => item.state === 'done' ? 'done' : item.state === 'stopped' ? 'blocked' : item.state === 'unknown' ? 'unknown' : 'pending';
export const stateText = (item: ProjectPlanItem, locale: InterfaceLanguage): string => psay(item.state === 'done' ? 'stateDone' : item.state === 'open' ? 'stateOpen' : item.state === 'stopped' ? 'stateStopped' : 'stateUnknown', locale);

/** Where its state was read, or null when it has none. Superpowers has no states in the plan itself: they are in the record of its run. */
export function evidenceText(item: ProjectPlanItem, tool: ProjectPlanTool, locale: InterfaceLanguage): string | null {
  const from = { checkbox: 'fromCheckbox', steps: 'fromSteps', summary: 'fromSummary', status: tool === 'superpowers' ? 'fromRecord' : 'fromStatus', none: null } as const, key = from[item.evidence];
  return key && psay(key, locale);
}

/**
 * What an item still comes after: the named prerequisites that are not done, or, when the file does not track the ones that are
 * left, that it only comes after them. Null when it is done itself or nothing is left.
 */
export function openWaits(item: ProjectPlanItem, plan: FilePlan): { sure: boolean; items: ProjectPlanItem[] } | null {
  if (item.state === 'done') return null;
  const named = [...new Set(item.waits)].flatMap(key => plan.byKey.get(key) ?? []), left = named.filter(at => at.state === 'open' || at.state === 'stopped');
  if (left.length) return { sure: true, items: left };
  const unknown = named.filter(at => at.state === 'unknown');
  return unknown.length ? { sure: false, items: unknown } : null;
}
export function waitsLine(item: ProjectPlanItem, plan: FilePlan, locale: InterfaceLanguage, max = 4): string | null {
  const waits = openWaits(item, plan);
  return waits && psay(waits.sure ? 'waitsFor' : 'comesAfter', locale, { list: namesOf(waits.items.map(shortName), locale, max) });
}
/** Steps without a checkbox are counted, never called done or not done. */
export const stepsTracked = (item: ProjectPlanItem): boolean => item.stepsDone > 0 || (item.steps.length ? item.steps.some(step => step.done !== null) : item.stepsTotal === 0 || item.evidence === 'steps' || item.evidence === 'checkbox');
export const stepsText = (item: ProjectPlanItem, locale: InterfaceLanguage): string =>
  stepsTracked(item) ? psay('stepsCount', locale, { d: item.stepsDone, t: item.stepsTotal }) : psay('stepsPlain', locale, { n: item.stepsTotal });
/** An item's own ticked steps, or null when it has none or the file does not tick them. */
export const stepsBar = (item: ProjectPlanItem): { done: number; total: number } | null => item.stepsTotal > 0 && stepsTracked(item) ? { done: item.stepsDone, total: item.stepsTotal } : null;
/** The marks a file gives an item beside its state. Words only: none of them says what comes first. `drawn`: its ticks are shown beside it. */
export function marksLine(item: ProjectPlanItem, locale: InterfaceLanguage, drawn = false): string | null {
  return listOf([
    item.stepsTotal > 0 && item.state !== 'done' && !(drawn && stepsTracked(item)) ? stepsText(item, locale) : '',
    item.story !== null ? psay('story', locale, { name: cleanName(item.story) }) : '',
    item.wave !== null ? psay('wave', locale, { n: item.wave }) : '',
    item.parallel ? psay('parallel', locale) : '',
  ].filter(Boolean), locale) || null;
}

export interface ItemGroup { index: number | null; name: string | null; items: ProjectPlanItem[]; done: number; /** Every item has a state. */ tracked: boolean }
/** The items under the headings of their file, in its order; what has no heading comes last. */
export function itemGroups(reading: ProjectPlanReading): ItemGroup[] {
  const groups = new Map<number | null, ProjectPlanItem[]>();
  for (const item of reading.items) { const list = groups.get(item.group); if (list) list.push(item); else groups.set(item.group, [item]); }
  return [...groups].sort(([a], [b]) => (a ?? Infinity) - (b ?? Infinity)).map(([index, items]) => ({
    index, name: index === null ? null : cleanName(reading.groups[index] ?? ''), items, done: items.filter(item => item.state === 'done').length, tracked: items.every(item => item.state !== 'unknown'),
  }));
}

/** A path below the plan's own folder, or the whole of it for a document kept elsewhere. */
export function documentName(path: string, planPath: string): string {
  return cleanName(path.startsWith(`${planPath}/`) ? path.slice(planPath.length + 1) : path);
}

/** The first tasks that are left, by the order of the file: those that name no open prerequisite come first. Never one whose state the file does not say. */
export function nextItems(plan: FilePlan, max: number): ProjectPlanItem[] {
  const left = plan.reading.items.filter(item => item.state === 'open'), free = left.filter(item => !openWaits(item, plan));
  return (free.length ? free : left).slice(0, max);
}
/** The document that holds the plan's tasks: its one file, or `tasks.md` in its folder. Null where the tasks come from several files. */
export function taskDocument(reading: ProjectPlanReading): ProjectPlanDocument | null {
  // Lanes come from a page of prose: no document of a Deepwork run is made of them.
  if (reading.pass !== null) return null;
  return reading.documents.find(at => at.path === reading.id.path) ?? reading.documents.find(at => at.path === `${reading.id.path}/tasks.md`) ?? null;
}
/** The parts of a task document: its headings with their tasks, or, where tasks have steps of their own, each task with its steps. */
export interface TaskPart { id: string; title: string; done: number; total: number | null; lines: { text: string; done: boolean | null; person: boolean }[]; more: number }
export function taskParts(reading: ProjectPlanReading): TaskPart[] {
  if (reading.items.some(item => item.stepsTotal > 0)) return reading.items.map(item => {
    const bar = stepsBar(item), whole = item.state === 'done';
    return {
      id: item.key, title: fullName(item), done: bar ? bar.done : whole ? 1 : 0, total: bar ? bar.total : !whole && (item.stepsTotal > 0 || item.state === 'unknown') ? null : 1,
      lines: item.steps.map(step => ({ text: cleanName(step.text, 512), done: step.done, person: step.person })), more: Math.max(0, item.stepsTotal - item.steps.length),
    };
  });
  return itemGroups(reading).map(group => ({
    id: `group-${group.index ?? 'none'}`, title: group.name ?? '', done: group.done, total: group.tracked ? group.items.length : null,
    lines: group.items.map(item => ({ text: fullName(item), done: item.state === 'unknown' ? null : item.state === 'done', person: false })), more: 0,
  }));
}
/** The small map of a plan: its tasks, or its groups when there are too many tasks to draw. Null when neither can be drawn. */
export function miniOfPlan(plan: FilePlan): MiniTask[] | null {
  const { items } = plan.reading, groups = items.length > MINI_MAX ? itemGroups(plan.reading) : [];
  if (groups.length > 1) return groups.length <= MINI_MAX ? groups.map((group, i) => ({ id: `g${i}`, dependencies: [], mark: group.done === group.items.length ? 'done' : 'open', part: group.done / group.items.length })) : null;
  if (!items.length || items.length > MINI_MAX) return null;
  const ids = new Map(items.map((item, i) => [item.key, `i${i}`]));
  return items.map(item => {
    const bar = stepsBar(item);
    return { id: ids.get(item.key)!, dependencies: [...new Set(item.waits)].flatMap(key => ids.get(key) ?? []), mark: item.state === 'done' ? 'done' : item.state === 'stopped' ? 'blocked' : 'open', ...(bar ? { part: bar.done / bar.total } : {}) };
  });
}
