// Completion preview: which tasks would become ready if chosen tasks finished. Nothing is recorded.
import { canAssumeCompletion, completionOutcomes } from './completion-preview.ts';
import type { InterfaceLanguage } from './i18n.ts';
import { deriveDependencies, type DerivedTask } from './dependency-derivation.ts';
import { readiness } from './readiness.ts';
import type { PlanDetail, PlanView } from './model.ts';
import { button, el, testid, type Env } from './components.ts';
import type { Paint } from './reading-ui.ts';

const completionWords = {
  en: ['Preview task completions', 'Assume these tasks finish', 'Would become ready', 'None'],
  ru: ['Предпросмотр завершения задач', 'Если завершить эти задачи', 'Станут готовы', 'Нет'],
  'zh-CN': ['预览任务完成后的变化', '假设这些任务已完成', '将就绪的任务', '无'],
} as const;

export function appendCompletionResults(box: HTMLElement, outcomes: ReturnType<typeof completionOutcomes>, titleOf: (id: string) => string, language: InterfaceLanguage) {
  const words = completionWords[language];
  const result = outcomes.ready.map(titleOf);
  const output = el('p', 'ap-note', `${words[2]} · ${result.join(', ') || words[3]}`);
  output.setAttribute('role', 'status');
  const labels = {
    en: ['Already ready', 'Still waiting', 'Reported blocked', 'Prerequisite unknown'],
    ru: ['Уже готовы', 'Ещё ожидают', 'Сообщено о блокировке', 'Условие неизвестно'],
    'zh-CN': ['已就绪', '仍在等待', '已报告受阻', '前置条件未知'],
  }[language];
  box.append(output, el('p', 'ap-note', labels[0] + ' · ' + (outcomes.already.map(titleOf).join(', ') || words[3])));
  if (outcomes.waiting.size) {
    box.append(el('h4', 'ap-h', labels[1]));
    const list = el('ul');
    for (const [id, fact] of outcomes.waiting) {
      const reasons = fact.prerequisites.map(pr => 'plan' in pr && pr.plan ? pr.plan + '/' + pr.id : titleOf(pr.id));
      if (fact.blocked) reasons.push(labels[2]);
      if (fact.incomplete) reasons.push(labels[3]);
      list.append(el('li', '', titleOf(id) + ' · ' + reasons.join(', ')));
    }
    box.append(list);
  }
}

/**
 * What List offers for the completion preview of a reading, the one gate that List and the More
 * menu share: nothing (the plan cannot be previewed), the preview-unavailable note (the recorded
 * prerequisites do not cover the plan) or the preview itself, keyed by the relations token.
 */
export type CompletionOffer = { state: 'none' } | { state: 'unavailable' } | { state: 'available'; token: string };
export const NO_OFFER: CompletionOffer = { state: 'none' };
const derivedTasks = new WeakMap<PlanDetail, { key: string; tasks: ReadonlyMap<string, DerivedTask> | null }>();
/** The derived prerequisite facts of a complete detail, or null when it gives no valid guidance. */
export function dependencyTasksOf(plan: PlanView, detail: PlanDetail) {
  const key = `${plan.cleanup?.state === 'archived'}|${plan.lifecycle}`;
  const known = derivedTasks.get(detail);
  if (known?.key === key) return known.tasks;
  const guidance = readiness(plan, { state: 'ready', value: detail }).state === 'ready';
  const derived = guidance && plan.cleanup?.state !== 'archived' ? deriveDependencies(detail.items, detail.relations) : null;
  const tasks = derived?.state === 'valid' ? derived.tasks : null;
  derivedTasks.set(detail, { key, tasks });
  return tasks;
}
export function completionOffer(env: Env, reading: unknown, detail: PlanDetail, tasks: ReadonlyMap<string, DerivedTask> | null): CompletionOffer {
  const relations = detail.relations;
  if (!reading || !tasks || !env.view.fresh || !relations) return NO_OFFER;
  if ([...tasks].filter(([, t]) => canAssumeCompletion(t.status)).length < 2) return NO_OFFER;
  return relations.coverage === 'complete' ? { state: 'available', token: relations.token } : { state: 'unavailable' };
}

export function completionPreview(p: Paint) {
  const { reading, dependencyTasks: tasks } = p;
  const offer = completionOffer(p.env, reading, p.detail, tasks);
  if (offer.state === 'none') return null;
  if (offer.state === 'unavailable') {
    const unavailable = {
      en: 'Completion preview unavailable because prerequisite coverage is incomplete.',
      ru: 'Предпросмотр завершения недоступен: данные о зависимостях неполны.',
      'zh-CN': '前置条件信息不完整，暂时无法预览任务完成后的变化。',
    }[p.env.locale];
    const note = testid(el('p', 'ap-note', unavailable), 'preview-unavailable');
    note.tabIndex = -1;
    return note;
  }
  const candidates = [...tasks!].filter(([, t]) => canAssumeCompletion(t.status));
  const words = completionWords[p.env.locale];
  const state = reading!.preview;
  // The More menu opens it; while it is open this toggle is the control that closes it.
  if (!state || state.revision !== p.plan.revision || state.token !== offer.token) return null;
  const box = el('section', 'ap-section ap-completion-preview');
  const set = (selected: string[]) => reading!.set({ preview: { revision: p.plan.revision, token: offer.token, selected } });
  const toggle = button(box, 'preview-toggle', words[0], () => reading!.set({ preview: null }), 'ghost');
  toggle.querySelector('button')?.setAttribute('aria-expanded', 'true');
  const selected = new Set(state.selected);
  const field = el('fieldset', 'ap-preview-options');
  field.append(el('legend', '', words[1]));
  for (const [id] of candidates) {
    const label = el('label');
    const input = document.createElement('input');
    input.type = 'checkbox'; input.checked = selected.has(id); input.dataset.testid = `preview-item-${id}`;
    input.onchange = () => { if (input.checked) selected.add(id); else selected.delete(id); set([...selected]); };
    label.append(input, el('span', '', p.byId.get(id)!.title)); field.append(label);
  }
  const outcomes = completionOutcomes(tasks!, selected);
  box.append(field);
  appendCompletionResults(box, outcomes, id => p.byId.get(id)?.title ?? id, p.env.locale);
  return box;
}
