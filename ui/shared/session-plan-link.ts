// "From plan: …": the OpenChamber plans a session was started from, and opening one in OpenChamber's own panel.
import type { ViewContext } from './view-context.ts';
import { el, testid } from './components.ts';
import type { KnowledgePlan, OpenResult } from './host-reads.ts';
import { formatCount } from './format.ts';
import type { InterfaceLanguage } from './i18n.ts';
import { projectFor } from './live.ts';
import { plansOfSession } from './project-knowledge.ts';

const LINK_COPY = {
  en: {
    one: 'From plan:', many: 'From plans:', untitled: 'Untitled plan', more: (n: string) => `+${n} more`, less: 'Show less', open: (title: string) => `Open in OpenChamber: ${title}`,
    gone: 'That plan no longer exists.', elsewhere: 'Open a session in that project first.', kept: 'OpenChamber didn’t open the plan.', failed: 'The plan couldn’t be opened. Try again.',
  },
  ru: {
    one: 'Из плана:', many: 'Из планов:', untitled: 'План без названия', more: (n: string) => `ещё ${n}`, less: 'Свернуть', open: (title: string) => `Открыть в OpenChamber: ${title}`,
    gone: 'Этого плана больше нет.', elsewhere: 'Сначала откройте сессию в том проекте.', kept: 'OpenChamber не открыл план.', failed: 'Не удалось открыть план. Попробуйте снова.',
  },
  'zh-CN': {
    one: '来自计划：', many: '来自计划：', untitled: '未命名计划', more: (n: string) => `还有 ${n} 个`, less: '收起', open: (title: string) => `在 OpenChamber 中打开：${title}`,
    gone: '该计划已不存在。', elsewhere: '请先打开该项目中的会话。', kept: 'OpenChamber 未打开该计划。', failed: '无法打开该计划，请重试。',
  },
} satisfies Record<InterfaceLanguage, Record<string, string | ((value: string) => string)>>;

/** A plan's title as shown and spoken. */
export const planName = (plan: Pick<KnowledgePlan, 'title'>, locale: InterfaceLanguage) => plan.title.trim() || LINK_COPY[locale].untitled;
export const openPlanHint = (title: string, locale: InterfaceLanguage) => LINK_COPY[locale].open(title);

/** Why the host did not open a plan, in one sentence. `here`: the plan's project is the one the host shows. */
export function planOpenProblem(result: Exclude<OpenResult, 'opened'>, here: boolean, locale: InterfaceLanguage) {
  const t = LINK_COPY[locale];
  if (result === 'missing') return t.gone;
  if (result === 'no-chat') return t.elsewhere;
  return result === 'refused' ? here ? t.kept : t.elsewhere : t.failed;
}

let opening = false;
/** Opens the plan in OpenChamber's Project knowledge, which takes the place of the rail. A refusal is said once. */
export function openPlan<U>(vc: ViewContext<U>, projectId: string, planId: string) {
  if (opening || !vc.knowledge || !vc.currentContext()) return;
  opening = true;
  const here = !!vc.directory && projectFor(vc.directory, vc.live)?.id === projectId;
  void vc.knowledge.open(projectId, planId).then(result => {
    opening = false;
    if (result === 'opened' || !vc.currentContext()) return;
    vc.announce(locale => planOpenProblem(result, here, locale), () => true);
    void vc.host.toast({ kind: 'error', message: planOpenProblem(result, here, vc.env.locale) }).catch(() => {});
  });
}

/** The session whose whole list is open; frame-local. */
let expanded: string | null = null;

/** The session's plans on one quiet line, or null when none is known: a missing link proves nothing, so nothing is said. */
export function sessionPlanLink<U>(vc: ViewContext<U>, session: string, projectId: string | null): HTMLElement | null {
  if (projectId === null || !vc.knowledge) return null;
  const plans = plansOfSession(vc.knowledge.of(projectId), session);
  if (!plans.length) return null;
  const locale = vc.env.locale, t = LINK_COPY[locale];
  const line = testid(el('span', 'ap-origin'), 'session-plans');
  const folded = plans.length > 1 && expanded !== session;
  const label = el('span', 'ap-origin-label', plans.length > 1 && !folded ? t.many : t.one);
  line.toggleAttribute('data-folded', folded);
  line.setAttribute('role', 'group');
  label.id = 'ap-session-plans';
  line.setAttribute('aria-labelledby', label.id);
  line.append(label);
  for (const plan of folded ? plans.slice(0, 1) : plans) {
    const title = planName(plan, locale);
    const link = testid(el('button', 'ap-link ap-origin-plan'), 'session-plan');
    // Its own box: the touch layout makes the button a flex box, which cuts text without an ellipsis.
    link.append(el('span', '', title));
    link.type = 'button';
    link.dataset.focusKey = plan.id;
    link.title = t.open(title);
    link.addEventListener('click', () => openPlan(vc, projectId, plan.id));
    line.append(link);
  }
  if (plans.length > 1) {
    const toggle = testid(el('button', 'ap-link ap-origin-more', folded ? t.more(formatCount(plans.length - 1, locale)) : t.less), 'session-plans-more');
    toggle.type = 'button';
    toggle.setAttribute('aria-expanded', String(!folded));
    toggle.addEventListener('click', () => { expanded = folded ? session : null; vc.setUi({}); });
    line.append(toggle);
  }
  return line;
}

export const SESSION_PLAN_CSS = `
.ap-origin{display:inline-flex;flex-wrap:wrap;align-items:baseline;gap:2px 8px;min-width:0;max-width:100%;color:var(--oc-muted);font-size:11.5px}
.ap-origin-label,.ap-origin-more{flex:none;white-space:nowrap}
/* One line while folded: the title gives way, never the label or the count. */
.ap-origin[data-folded]{flex-wrap:nowrap}
.ap[data-surface="panel"] .ap-meta:has(>.ap-origin){margin-block:6px 5px}
.ap[data-surface="panel"]>.ap-origin{margin-block:2px 4px}
.ap-origin-plan{min-width:0;max-width:min(36ch,100%)}
.ap-origin-plan>span{display:block;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;text-decoration:inherit}
.ap-origin .ap-link:focus-visible{outline:2px solid var(--oc-focus);outline-offset:1px;box-shadow:none}
`;
