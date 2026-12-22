// "Since you last looked" line and its in-place details for the rail and Work Status (docs/ui/document-history.md).
// Presentation only: one ReturnSummaryPanel in, DOM out. All reading, acknowledgement and storage
// authority stays with the return-summary owner; titles land through textContent. No animation,
// timer or live region here (an owner with a persistent announcer can speak `returnSummaryOutcome`).
import { mountButton } from '@openchamber/sdk/ui';
import type { Handoff } from './view-context.ts';
import { rangeText } from './change-digest-view.ts';
import { el, testid } from './components.ts';
import { formatCount } from './format.ts';
import type { InterfaceLanguage } from './i18n.ts';
import { icon, statusMark, warningLine } from './primitives.ts';
import type { ReturnSummaryContent, ReturnSummaryCounts, ReturnSummaryPanel, ReturnSummaryPlan, ReturnSummaryView } from './return-summary-contract.ts';

interface Copy {
  /** Joins the nonzero parts and the time phrase into the one visible line. */
  line: (parts: string[]) => string;
  completions: (n: number, shown: string) => string;
  blockers: (n: number, shown: string) => string;
  region: string;
  partial: string;
  perChange: string;
  pending: string;
  saved: string;
  failed: string;
  retry: string;
  close: string;
}

// Keep the number with its count label (U+00A0), e.g. "1 blocked" or "заблокировано — 1".
const NB = ' ';
const enCount = (one: string, many: string) => (n: number, shown: string) => `${shown}${NB}${n === 1 ? one : many}`;
const COPY: Record<InterfaceLanguage, Copy> = {
  en: {
    line: (parts) => `${parts.join(', ')} since you last looked`,
    completions: enCount('task done', 'tasks done'), blockers: (_n, shown) => `${shown}${NB}blocked`,
    region: 'Changes since you last looked',
    partial: 'Counts may be higher: not every change could be compared.',
    perChange: 'Counted per recorded change, not per task.',
    pending: 'Marking these as seen…',
    saved: 'Marked as seen on this device.',
    failed: 'Couldn’t mark all of these as seen; they may show again.',
    retry: 'Try again', close: 'Close',
  },
  // Russian counts use "label — N", which needs no plural forms and reads as a tally of changes.
  ru: {
    line: (parts) => `Пока вас не было: ${parts.join(', ')}`,
    completions: (_n, shown) => `выполнено${NB}—${NB}${shown}`, blockers: (_n, shown) => `заблокировано${NB}—${NB}${shown}`,
    region: 'Изменения, пока вас не было',
    partial: 'Чисел может быть больше: не всё удалось сравнить.',
    perChange: 'Подсчёт по записанным изменениям, а не по задачам.',
    pending: 'Отмечаем как просмотренное…',
    saved: 'Отмечено как просмотренное на этом устройстве.',
    failed: 'Не всё отмечено как просмотренное; изменения могут вернуться.',
    retry: 'Повторить', close: 'Закрыть',
  },
  'zh-CN': {
    line: (parts) => `自上次查看以来：${parts.join('，')}`,
    completions: (_n, shown) => `已完成${NB}${shown}${NB}项`, blockers: (_n, shown) => `受阻${NB}${shown}${NB}项`,
    region: '上次查看以来的变更',
    partial: '实际数量可能更多：部分变更无法比较。',
    perChange: '按记录的每次变更计数，而非按任务计数。',
    pending: '正在标记为已查看…',
    saved: '已在此设备上标记为已查看。',
    failed: '部分变更未能标记为已查看，之后可能再次显示。',
    retry: '重试', close: '关闭',
  },
};

/** Nonzero parts only; a partial count is a lower bound and keeps the product's `+`. */
function parts(counts: ReturnSummaryCounts, partial: boolean, language: InterfaceLanguage) {
  const copy = COPY[language];
  const shown = (n: number) => `${formatCount(n, language)}${partial ? '+' : ''}`;
  const out: { kind: 'completed' | 'blocked'; text: string }[] = [];
  if (counts.completed > 0) out.push({ kind: 'completed', text: copy.completions(counts.completed, shown(counts.completed)) });
  if (counts.blocked > 0) out.push({ kind: 'blocked', text: copy.blockers(counts.blocked, shown(counts.blocked)) });
  return out;
}

/**
 * The one visible line, or null when there is nothing positive to say. Empty or unknown
 * comparisons never become "0" or an all-clear: the owner sends `hidden`, and this returns null.
 */
export function returnSummaryLine(content: ReturnSummaryContent, language: InterfaceLanguage): string | null {
  const p = parts(content.counts, content.partial, language);
  return p.length ? COPY[language].line(p.map((x) => x.text)) : null;
}

/** One short outcome for an owner's persistent announcer (spoken once per change), or null. */
export function returnSummaryOutcome(view: ReturnSummaryView, language: InterfaceLanguage): string | null {
  if (view.state !== 'details') return null;
  const copy = COPY[language];
  return view.save === 'failed' ? copy.failed : view.save === 'saved' ? copy.saved : null;
}

export interface ReturnSummaryOptions {
  language: InterfaceLanguage;
  /**
   * The frame's one-shot focus hand-off (ViewContext.handoff). Closing asks for the line when it
   * is still painted, otherwise `fallback`; Retry asks for Close once its own button is gone.
   */
  handoff: (h: Handoff) => void;
  /** A surviving focus target when the line itself is gone after closing (for example the plan title). */
  fallback: (root: HTMLElement) => HTMLElement | null;
}

const DETAILS_ID = 'ap-return-details';
const NOTE_ID = 'ap-return-partial';

/** Kit button whose activation keeps its trusted flag for the owner's activation rule. */
function kitButton(parent: HTMLElement, id: string, label: string, run: (event: MouseEvent) => void, variant: 'outline' | 'ghost' = 'outline') {
  const holder = testid(el('span'), id);
  mountButton(holder, { label, variant, size: 'xs', onClick: () => {} });
  const b = holder.querySelector('button')!;
  b.addEventListener('click', run);
  parent.append(holder);
  return b;
}

function planRow(plan: ReturnSummaryPlan, language: InterfaceLanguage) {
  const li = testid(el('li', 'ap-return-plan'), 'return-summary-plan');
  li.dataset.key = plan.key;
  li.dataset.partial = String(plan.partial);
  const title = el('span', 'ap-return-plan-title', plan.title);
  title.title = plan.title;
  const counts = el('span', 'ap-return-plan-counts');
  for (const part of parts(plan.counts, plan.partial, language)) {
    const n = el('span', 'ap-return-count');
    n.dataset.kind = part.kind;
    // Words carry the meaning; the mark only reinforces it.
    n.append(statusMark(part.kind === 'completed' ? 'done' : 'blocked', { decorative: true }), el('span', '', part.text));
    counts.append(n);
  }
  // Compared updates only: (coverageFrom, to], the same wording as History.
  const range = el('span', 'ap-return-range', rangeText(Math.min(plan.coverageFrom + 1, plan.to), plan.to, language));
  // A partial plan's counts keep their `+`; the one qualification sits at the top of the details.
  li.append(title, counts, range);
  return li;
}

/**
 * The line (a native disclosure button) and, in `details`, its bounded panel directly below it.
 * Returns null for `hidden` and for content with no positive count, so the owner paints nothing.
 * Hooks: `return-summary` (root, data-state/data-save/data-partial), `return-summary-line`,
 * `return-summary-details`, `return-summary-plan`, `return-summary-save`, `return-summary-retry`,
 * `return-summary-close`.
 */
export function returnSummaryBlock(panel: ReturnSummaryPanel, options: ReturnSummaryOptions): HTMLElement | null {
  const view = panel.view;
  if (view.state === 'hidden') return null;
  const { language } = options;
  const copy = COPY[language];
  const text = returnSummaryLine(view.content, language);
  if (!text) return null;
  const open = view.state === 'details';
  const root = testid(el('div', 'ap-return'), 'return-summary');
  root.dataset.state = view.state;
  root.dataset.partial = String(view.content.partial);
  if (open) root.dataset.save = view.save;
  // No landmark for one line: only the open details are a named group.

  const close = () => {
    options.handoff({ to: 'return-summary-line', heading: options.fallback });
    panel.closeDetails();
  };

  const line = testid(el('button', 'ap-return-line'), 'return-summary-line');
  line.type = 'button';
  line.setAttribute('aria-expanded', String(open));
  if (open) line.setAttribute('aria-controls', DETAILS_ID);
  line.append(icon('change'), el('span', 'ap-return-text', text), icon('chevron-down'));
  if (view.content.partial) {
    line.setAttribute('aria-describedby', NOTE_ID);
    const note = el('span', 'ap-sr', copy.partial);
    note.id = NOTE_ID;
    root.append(note);
  }
  line.addEventListener('click', (event) => {
    if (open) close();
    else panel.openDetails({ isTrusted: event.isTrusted });
  });
  root.prepend(line);
  if (!open) return root;

  const details = testid(el('div', 'ap-return-details'), 'return-summary-details');
  details.id = DETAILS_ID;
  details.setAttribute('role', 'group');
  details.setAttribute('aria-label', copy.region);
  if (view.content.partial) details.append(warningLine(copy.partial, 'neutral'));
  const list = el('ul', 'ap-return-plans');
  for (const plan of view.content.plans) if (plan.counts.completed + plan.counts.blocked > 0) list.append(planRow(plan, language));
  details.append(list, el('p', 'ap-note ap-return-per-change', copy.perChange));

  const save = testid(view.save === 'failed' ? warningLine(copy.failed, 'error') : el('p', 'ap-note', view.save === 'saved' ? copy.saved : copy.pending), 'return-summary-save');
  save.dataset.save = view.save;
  details.append(save);

  const actions = el('div', 'ap-row ap-return-actions');
  if (view.save === 'failed') {
    kitButton(actions, 'return-summary-retry', copy.retry, (event) => {
      // Retry replaces itself with the saving state; Close is the next control.
      options.handoff({ to: 'return-summary-close' });
      panel.retrySave({ isTrusted: event.isTrusted });
    });
  }
  kitButton(actions, 'return-summary-close', copy.close, () => close(), 'ghost');
  details.append(actions);
  // A non-modal disclosure: Escape anywhere inside closes it, as the ⓘ explanations do.
  root.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || event.defaultPrevented) return;
    event.preventDefault();
    close();
  });
  root.append(details);
  return root;
}
