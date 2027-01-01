// The drafts of a plan kept in files: one fixed sentence that names the plan by its path, and for one task its id too. It goes to
// the active chat's composer and is not sent; no file is written and no task is claimed or ticked.
//
// The path and the id are the only things from the project in the sentence, and only when made of plain characters. Titles, steps
// and headings are written by others and could carry instructions, so none of them, nor the tool's name or a count, reaches a draft.
import type { ProjectPlanItem, ProjectPlanReading } from '../../shared/project-plans.ts';
import type { InterfaceLanguage } from './i18n.ts';
import { psay } from './project-plans-copy.ts';
import { isFinished } from './project-plans-model.ts';

/** Letters, digits, `.`, `_`, `-` and `/`: nothing that ends the sentence, leaves its quotes or reads as an option. */
export const draftPath = (path: string): boolean => path.length <= 200 && /^[A-Za-z0-9._][A-Za-z0-9._/-]*$/.test(path) && !path.split('/').includes('..');
/** An id such as `T012`, `2` or `01-02`. */
export const draftItemId = (id: string): boolean => /^[A-Za-z0-9](?:[A-Za-z0-9._/-]{0,62}[A-Za-z0-9])?$/.test(id);

/** `text` is what the host is given; `why` says that no draft may be built. Null when there is nothing to do, also because the tool closed the plan. */
export type PlanDraft = { text: string } | { why: string } | null;

export function planDraft(plan: Pick<ProjectPlanReading, 'id' | 'counts' | 'complete' | 'work' | 'verification'>, locale: InterfaceLanguage): PlanDraft {
  if (isFinished(plan) || plan.complete && plan.counts.total > 0 && plan.counts.done === plan.counts.total) return null;
  return draftPath(plan.id.path) ? { text: psay('draftPlanText', locale, { path: plan.id.path }) } : { why: psay('noDraftPath', locale) };
}
/** For one task that is not done. An id that names two tasks names none. A lane or a pass is no task to be given to a chat. */
export function itemDraft(plan: Pick<ProjectPlanReading, 'id' | 'items' | 'pass' | 'counts' | 'complete' | 'work' | 'verification'>, item: ProjectPlanItem, locale: InterfaceLanguage): PlanDraft {
  if (item.state === 'done' || plan.pass !== null || isFinished(plan)) return null;
  if (!draftPath(plan.id.path)) return { why: psay('noDraftPath', locale) };
  const { label } = item;
  if (label === null || !draftItemId(label) || plan.items.some(other => other !== item && other.label === label)) return { why: psay('noDraftId', locale) };
  return { text: psay('draftTaskText', locale, { path: plan.id.path, id: label }) };
}
