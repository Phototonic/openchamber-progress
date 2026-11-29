import type { InterfaceLanguage } from './i18n.ts';
import { scopeInbox, type InboxPanel } from './inbox.ts';
import { summarize, type PlanDetail, type PlanView } from './model.ts';
import { quietDays } from './quiet-plans.ts';

export type PlanStatus = 'done' | 'failed' | 'cancelled' | 'waiting-for-you' | 'blocked' | 'idle' | 'in-progress';

export interface PlanStatusEvidence {
  now: number;
  /** The frame's current store/binding inbox, before device hiding or session scoping. */
  inbox?: Pick<InboxPanel, 'model' | 'device' | 'storeId'> | null;
  /** A complete read from the frame's current store/binding; use that reply's cleanup revision. */
  detail?: { value: PlanDetail; cleanupRev: number } | null;
}

/** Interpret the displayed report, independent of live activity and of count qualifications. */
export function planStatus(plan: PlanView | null, { now, inbox, detail }: PlanStatusEvidence): PlanStatus | null {
  if (!plan) return null;
  if (plan.lifecycle === 'completed') return 'done';
  if (plan.lifecycle !== 'active') return plan.lifecycle;

  const cleanupRev = plan.cleanup?.revision ?? 0;
  if (inbox?.model.availability === 'ready') {
    const { model } = scopeInbox(inbox.model, new Set([plan.key]), true, inbox.device, inbox.storeId);
    if (model.needsYou.slice(0, model.counts.needsYou).some(row => row.revision === plan.revision && row.cleanupRev === cleanupRev)) {
      return 'waiting-for-you';
    }
  }

  if (detail?.value.key === plan.key && detail.value.revision === plan.revision && detail.cleanupRev === cleanupRev) {
    // Count the complete detail as a whole, not a filtered view or a list-level fallback.
    const { blocked, remaining } = summarize(null, detail.value);
    if (remaining > 0 && blocked === remaining) return 'blocked';
  }

  return quietDays(plan, now) === null ? 'in-progress' : 'idle';
}

const LABELS = {
  en: { done: 'Done', failed: 'Failed', cancelled: 'Cancelled', 'waiting-for-you': 'Waiting for you', blocked: 'Blocked', idle: 'Idle', 'in-progress': 'In progress' },
  ru: { done: 'Выполнено', failed: 'Ошибка', cancelled: 'Отменён', 'waiting-for-you': 'Ждёт вашего ответа', blocked: 'Заблокирован', idle: 'Без отчётов', 'in-progress': 'В работе' },
  'zh-CN': { done: '已完成', failed: '失败', cancelled: '已取消', 'waiting-for-you': '等待你处理', blocked: '受阻', idle: '无报告', 'in-progress': '进行中' },
} satisfies Record<InterfaceLanguage, Record<PlanStatus, string>>;

export const planStatusLabel = (status: PlanStatus, locale: InterfaceLanguage): string => LABELS[locale][status];
