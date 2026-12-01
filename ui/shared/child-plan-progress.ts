import type { ChildPlanFact, ChildPlanRollup } from '../../shared/plan-relations.ts';
import { formatCount } from './format.ts';
import type { InterfaceLanguage } from './i18n.ts';
import { hiddenItemKey } from './device-view-state.ts';
import type { InboxPanel } from './inbox.ts';

const COPY = {
  en: { child: 'Child plan', children: 'Child plans', unknown: 'Progress unknown', partial: 'Partial', needs: 'Needs you', blocked: 'Blocked' },
  ru: { child: 'Дочерний план', children: 'Дочерние планы', unknown: 'Ход работы неизвестен', partial: 'Неполные данные', needs: 'Нужно ваше участие', blocked: 'Заблокировано' },
  'zh-CN': { child: '子计划', children: '子计划', unknown: '进度未知', partial: '信息不全', needs: '需要你处理', blocked: '受阻' },
} satisfies Record<InterfaceLanguage, Record<string, string>>;

export type ChildNeedsYou = (source: string, child: ChildPlanFact) => boolean;
const pin = (source: string, plan: string, revision: number, cleanupRev: number) => `${source}/${plan}/${revision}/${cleanupRev}`;

/** Reflect only a current, already-counted, non-hidden inbox request, never create one. */
export function childAttention(inbox: Pick<InboxPanel, 'model' | 'device' | 'storeId'> | null): ChildNeedsYou | undefined {
  if (inbox?.model.availability !== 'ready') return undefined;
  const current = new Set(inbox.model.needsYou.slice(0, inbox.model.counts.needsYou)
    .filter(row => !inbox.device?.hidden(hiddenItemKey(inbox.storeId ?? '', row)))
    .map(row => pin(row.source, row.plan, row.revision, row.cleanupRev)));
  return (source, { plan, observed }) => !!observed?.blocked &&
    current.has(pin(source, plan, observed.revision, observed.cleanupRev));
}

function progress(facts: readonly ChildPlanFact[], partial: boolean, source: string, locale: InterfaceLanguage, needsYou?: ChildNeedsYou) {
  const c = COPY[locale];
  const observed = facts.flatMap(f => f.observed ? [f.observed] : []);
  if (!observed.length) return c.unknown;
  const [done, total] = observed.reduce(([d, t], f) => [d + f.done, t + f.total], [0, 0]);
  const attention = facts.some(f => needsYou?.(source, f)) ? c.needs : observed.some(f => f.blocked) ? c.blocked : '';
  return [`${formatCount(done, locale)}/${formatCount(total, locale)}`, partial ? c.partial : '', attention].filter(Boolean).join(' · ');
}

export function childTaskProgress(fact: ChildPlanFact, source: string, locale: InterfaceLanguage, needsYou?: ChildNeedsYou) {
  return { label: COPY[locale].child, value: progress([fact], false, source, locale, needsYou) };
}

export function childRollupText(rollup: ChildPlanRollup | undefined, source: string, locale: InterfaceLanguage, needsYou?: ChildNeedsYou) {
  if (!rollup) return '';
  return `${COPY[locale].children}: ${progress(rollup.plans, rollup.coverage === 'partial', source, locale, needsYou)}`;
}
