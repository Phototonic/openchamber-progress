import type { GuestTone } from '@openchamber/sdk';
import type { SessionPlanMarkPayload, SessionPlanMarkPresentation, SessionPlanMarkState } from './session-plan-marks-contract.ts';

/** Languages the mark tooltip is written in; the same set as the guests' interface languages. */
export type SessionPlanMarkLanguage = 'en' | 'ru' | 'zh-CN';

/**
 * Host icon (Remixicon name present in OpenChamber 2.8.2's guest icon set) and theme tone per reported state.
 * Each state has its own silhouette, so the mark never depends on colour alone. The shapes avoid the host's
 * own row indicators (shield, question, error-warning, circle, checkbox-circle, target, pushpin), and the
 * active-but-calm state stays neutral so it is not read as the host's live "running" blue.
 */
export const SESSION_PLAN_MARK_GLYPHS = Object.freeze({
  'needs-you': Object.freeze({ icon: 'user', tone: 'warning' }),
  blocked: Object.freeze({ icon: 'pause', tone: 'warning' }),
  'in-progress': Object.freeze({ icon: 'list-check-2', tone: 'neutral' }),
} satisfies Record<SessionPlanMarkState, Readonly<{ icon: string; tone: GuestTone }>>);

type Copy = Readonly<{ state: Record<SessionPlanMarkState, string>; counts: (done: number, total: number) => string; join: string }>;

// The host shows "<extension name>: <text>"; the text says the state comes from the plan's last report.
// State words match the guests' plan status word (`ui/shared/plan-status.ts`).
const COPY: Record<SessionPlanMarkLanguage, Copy> = {
  en: {
    state: { 'needs-you': 'Plan reported waiting for you', blocked: 'Plan reported blocked', 'in-progress': 'Plan reported in progress' },
    counts: (done, total) => `${done} of ${total} done`,
    join: ' · ',
  },
  ru: {
    state: { 'needs-you': 'По отчёту, план ждёт вашего ответа', blocked: 'По отчёту, план заблокирован', 'in-progress': 'По отчёту, план в работе' },
    counts: (done, total) => `выполнено ${done} из ${total}`,
    join: ' · ',
  },
  'zh-CN': {
    state: { 'needs-you': '据报告，计划等待你处理', blocked: '据报告，计划受阻', 'in-progress': '据报告，计划进行中' },
    counts: (done, total) => `已完成 ${done}/${total}`,
    join: ' · ',
  },
};

const count = (value: number): number | null => Number.isSafeInteger(value) && value >= 0 ? value : null;

/** The whole host payload for one mark: icon, tone and a short plain tooltip. Never a URL or plan/task text. */
export function sessionPlanMarkPayload({ state, counts }: SessionPlanMarkPresentation, language: SessionPlanMarkLanguage = 'en'): SessionPlanMarkPayload {
  const { icon, tone } = SESSION_PLAN_MARK_GLYPHS[state];
  const copy = COPY[language];
  const done = count(counts.done);
  const total = count(counts.total);
  // A zero or inconsistent count says nothing useful, so the tooltip keeps only the state.
  const text = total && done !== null && done <= total ? copy.state[state] + copy.join + copy.counts(done, total) : copy.state[state];
  return { icon, tone, text };
}
