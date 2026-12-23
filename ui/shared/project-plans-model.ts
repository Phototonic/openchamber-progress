// What the plan files of Spec Kit, Superpowers, Oh My OpenAgent, OmO-Slim and GSD are said to mean on screen. The files are not
// reports: a task is done or not done, never ready or in progress, and an order, group, wave or mark is never a prerequisite.
import { PLAN_PLACES, type ProjectPlanGap, type ProjectPlanItem, type ProjectPlanReading, type ProjectPlanSummary, type ProjectPlanTool } from '../../shared/project-plans.ts';
import type { InterfaceLanguage } from './i18n.ts';
import { labelFor } from './openspec.ts';
import type { MarkStatus } from './primitives.ts';
import { listOf, namesOf, psay } from './project-plans-copy.ts';

export type FilePlanView = 'map' | 'list' | 'document';

/** Everything is done, or the tool itself ended the plan. One whose verification asks for more is not over. */
export function isFinished(plan: Pick<ProjectPlanSummary, 'counts' | 'work' | 'verification'>): boolean {
  if (plan.verification === 'gaps' || plan.verification === 'person') return false;
  return plan.work === 'completed' || plan.work === 'abandoned' || (plan.counts.total > 0 && plan.counts.done === plan.counts.total);
}
/** No task of it has a state in its files. */
export const isUntracked = (plan: Pick<ProjectPlanSummary, 'counts'>): boolean => plan.counts.total > 0 && plan.counts.unknown === plan.counts.total;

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
export const wordStatus = (plan: ProjectPlanSummary): string => plan.verification === 'gaps' || plan.verification === 'person' ? 'blocked' : 'idle';

/** The tool whose folder holds this file, or null: a cause without a file speaks for none. */
export function toolOfFile(file: string | null): ProjectPlanTool | null {
  if (file === null) return null;
  const under = (folder: string) => file === folder || file.startsWith(`${folder}/`);
  const place = PLAN_PLACES.find(at => under(at.folder));
  if (place) return place.tool;
  return under('.specify') ? 'speckit' : under('.omo') || under('.sisyphus') ? 'omo' : under('.slim') ? 'slim' : under('.planning') ? 'gsd' : null;
}
/** The files that were not read, each once. A bound that was reached names a folder that was not looked through to its end: that is no unread file. */
export const unreadGaps = (gaps: readonly ProjectPlanGap[]): ProjectPlanGap[] => [...new Map(gaps.filter(gap => gap.file !== null && gap.reason !== 'bound-reached').map(gap => [gap.file, gap])).values()];
/** One such file, with the reason where it helps the reader. */
export function gapText(gap: ProjectPlanGap, locale: InterfaceLanguage): string {
  const why = gap.reason === 'file-linked' ? 'gapLinked' : gap.reason === 'file-oversized' ? 'gapOversized' : gap.reason === 'file-not-text' ? 'gapNotText' : null, file = cleanName(gap.file ?? '', 512);
  return why ? psay('gapFile', locale, { file, why: psay(why, locale) }) : file;
}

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
export const fullName = (item: ProjectPlanItem): string => item.label !== null ? `${cleanName(item.label)} ${cleanName(item.title)}` : cleanName(item.title);

export const markOfItem = (item: ProjectPlanItem): MarkStatus => item.state === 'done' ? 'done' : item.state === 'stopped' ? 'blocked' : item.state === 'unknown' ? 'unknown' : 'pending';
export const stateText = (item: ProjectPlanItem, locale: InterfaceLanguage): string => psay(item.state === 'done' ? 'stateDone' : item.state === 'open' ? 'stateOpen' : item.state === 'stopped' ? 'stateStopped' : 'stateUnknown', locale);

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
export const stepsTracked = (item: ProjectPlanItem): boolean => item.stepsDone > 0 || !item.steps.length || item.steps.some(step => step.done !== null);
export const stepsText = (item: ProjectPlanItem, locale: InterfaceLanguage): string =>
  stepsTracked(item) ? psay('stepsCount', locale, { d: item.stepsDone, t: item.stepsTotal }) : psay('stepsPlain', locale, { n: item.stepsTotal });
/** The marks a file gives an item beside its state. Words only: none of them says what comes first. */
export function marksLine(item: ProjectPlanItem, locale: InterfaceLanguage): string | null {
  return listOf([
    item.stepsTotal > 0 && item.state !== 'done' ? stepsText(item, locale) : '',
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
