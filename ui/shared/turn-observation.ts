// Turn observation (docs/contracts.md "Turn observation"): an optional, response-only note that the
// host saw a turn end while tasks were still reported working. It is evidence about one exact
// reading, never a report, task status or session state. Anything doubtful reads as absent.
import { LIMITS } from '../../shared/progress.ts';
import { formatCount } from './format.ts';
import type { InterfaceLanguage } from './i18n.ts';

export interface TurnObservationView {
  kind: 'turn-finished' | 'turn-failed';
  role: 'main' | 'subagent';
  count: number;
  /** The reading it belongs to: shown only while the painted plan is at this exact pin. */
  revision: number;
  cleanupRev: number;
}

/** What the enclosing reply and row say; the annotation must agree with all of it. */
export interface TurnObservationPin {
  storeId: string;
  binding: { sourceId: string | null; verified: boolean };
  source: string;
  plan: string;
  revision: number | null;
  cleanupRev: number;
}

const KEYS = ['storeId', 'source', 'plan', 'revision', 'cleanupRev', 'kind', 'role', 'workingTaskCount'];
const isRec = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const safe = (v: unknown, min: number): v is number => Number.isSafeInteger(v) && (v as number) >= min;

/**
 * Validate one optional annotation against its enclosing row. Returns undefined when absent or
 * unusable; an unreadable annotation never fails the otherwise valid read that carries it.
 */
export function parseTurnObservation(v: unknown, pin: TurnObservationPin): TurnObservationView | undefined {
  if (!isRec(v)) return undefined;
  const keys = Object.keys(v);
  if (keys.length !== KEYS.length || !KEYS.every(k => Object.hasOwn(v, k))) return undefined;
  const ok = pin.binding.verified && pin.binding.sourceId === pin.source
    && v.storeId === pin.storeId && v.source === pin.source && v.plan === pin.plan
    && safe(v.revision, 1) && v.revision === pin.revision && safe(v.cleanupRev, 0) && v.cleanupRev === pin.cleanupRev
    && (v.kind === 'turn-finished' || v.kind === 'turn-failed') && (v.role === 'main' || v.role === 'subagent')
    && safe(v.workingTaskCount, 1) && v.workingTaskCount <= LIMITS.planItems;
  return ok ? { kind: v.kind as TurnObservationView['kind'], role: v.role as TurnObservationView['role'], count: v.workingTaskCount as number, revision: v.revision as number, cleanupRev: v.cleanupRev as number } : undefined;
}

export const sameTurnObservation = (a: TurnObservationView | null | undefined, b: TurnObservationView | null | undefined) =>
  (a ?? null) === (b ?? null) || (!!a && !!b && a.kind === b.kind && a.role === b.role && a.count === b.count && a.revision === b.revision && a.cleanupRev === b.cleanupRev);

/** Whether a held observation still describes the plan painted now (same pin, active, visible). */
export function turnObservationFor(plan: { lifecycle: string; revision: number; cleanup?: { state: string; revision: number } }, observation: TurnObservationView | null | undefined) {
  if (!observation || plan.lifecycle !== 'active' || (plan.cleanup?.state ?? 'visible') !== 'visible') return null;
  return observation.revision === plan.revision && observation.cleanupRev === (plan.cleanup?.revision ?? 0) ? observation : null;
}

// "Turn ended" is an observed past event; "still marked working" is the report. Never "stuck",
// "idle", "dead" or "failed tasks".
const LEAD: Record<InterfaceLanguage, Record<TurnObservationView['role'], Record<TurnObservationView['kind'], string>>> = {
  en: { main: { 'turn-finished': 'Turn ended', 'turn-failed': 'Turn failed' }, subagent: { 'turn-finished': 'Sub-agent turn ended', 'turn-failed': 'Sub-agent turn failed' } },
  ru: { main: { 'turn-finished': 'Ход завершён', 'turn-failed': 'Ход завершился с ошибкой' }, subagent: { 'turn-finished': 'Ход субагента завершён', 'turn-failed': 'Ход субагента завершился с ошибкой' } },
  'zh-CN': { main: { 'turn-finished': '轮次结束', 'turn-failed': '轮次失败' }, subagent: { 'turn-finished': '子智能体轮次结束', 'turn-failed': '子智能体轮次失败' } },
};

function rest(n: number, language: InterfaceLanguage) {
  const form = new Intl.PluralRules(language).select(n);
  if (language === 'ru') {
    const count = formatCount(n, 'ru');
    return form === 'one' ? `${count} задача всё ещё отмечена как «в работе»` : form === 'few' ? `${count} задачи всё ещё отмечены как «в работе»` : `${count} задач всё ещё отмечены как «в работе»`;
  }
  if (language === 'zh-CN') return `仍有 ${formatCount(n, 'zh-CN')} 个任务标记为进行中`;
  return `${n} ${form === 'one' ? 'task' : 'tasks'} still marked working`;
}

/** One quiet sentence, e.g. "Turn ended; 3 tasks still marked working". */
export function turnObservationText(o: Pick<TurnObservationView, 'kind' | 'role' | 'count'>, language: InterfaceLanguage) {
  return `${LEAD[language][o.role][o.kind]}${language === 'zh-CN' ? '；' : '; '}${rest(o.count, language)}`;
}
