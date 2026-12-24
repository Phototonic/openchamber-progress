import { restoreHistoryMapFocus } from '../shared/history-map-reading.ts';
import { RECENT_SCOPES, startView } from '../shared/app.ts';
import type { ViewContext } from '../shared/view-context.ts';
import { RecentMemory } from '../shared/refresh.ts';
import { button, el, narrowSurface, testid, trustedSource } from '../shared/components.ts';
import { advancedDetails, emptyBlock, failureBlock, failureFacts, loadingBlock, quietNotice, deviceRecoveredNotice, recoveredHeading, recoveredNotice, readRecovery, retryRead, staleBlock, quietEmpty } from '../shared/notices.ts';
import { planDetail } from '../shared/plan-detail.ts';
import { planPane } from '../shared/plan-pane.ts';
import { planPicker } from '../shared/plan-header.ts';
import { peopleBlock } from '../shared/plan-links.ts';
import { ProgressShell } from '../shared/progress-shell.ts';
import { ReportingHealth } from '../shared/reporting-health.ts';
import { reportingHealthBlock } from '../shared/reporting-health-view.ts';
import { recovers } from '../shared/focus-handoff.ts';
import { Replies } from '../shared/needs-you-reply.ts';
import { NEEDS_YOU_SHEET } from '../shared/inbox.ts';
import { CompactInbox, railInbox, revealInboxTask, type FooterPart, type FooterRetry } from '../shared/inbox-view.ts';
import type { InboxRowView } from '../shared/model.ts';
import { lifecycleLabel, summarize, type PlanView } from '../shared/model.ts';
import { resolveLanguage, type InterfaceLanguage } from '../shared/i18n.ts';
import { contextListScope, contextScope, projectsFor } from '../shared/scope.ts';
import { initialSetupUi, reloadNote, retireSetupSteps, setupBlock, type SetupUi } from '../shared/setup.ts';
import { cleanupNotice } from '../shared/cleanup-view.ts';
import { censusFor, planFacts } from '../shared/census.ts';
import { railSubagents, runClaim, SUBAGENT_SHEET } from '../shared/census-view.ts';
import { planProject, sessionLabel } from '../shared/live.ts';
import { observedWaits } from '../shared/observed-waits.ts';
import { observedList } from '../shared/observed-waits-view.ts';
import type { RosterInput } from '../shared/subagents.ts';
import { railWorkflows, runName, WORKFLOW_ENTRY, WORKFLOW_SHEET } from '../shared/workflow-runs-view.ts';
import { createMapFrame } from '../shared/dependency-map-frame.ts';
import { missingMapPreviewFocus, preserveMapFocus } from '../shared/dependency-map-speech.ts';
import { warningLine } from '../shared/primitives.ts';
import { DefaultViewChoice, resolveDefaultView, viewReadingKey, type DetailView } from '../shared/default-view.ts';
import { CARD_COPY, cardProblem } from '../shared/plan-card.ts';
import { automaticPlanForChoices, railPlanKey as storeKey } from '../shared/plan-selection.ts';
import { admitsQuiet, quietDays, quietLabel } from '../shared/quiet-plans.ts';
import { returnSummaryBlock } from '../shared/return-summary-view.ts';
import { sessionPlanLink } from '../shared/session-plan-link.ts';
import type { OpenPlanOutcome } from '../shared/openspec-shell.ts';
import { RailDot, watchShown } from '../shared/rail-dot.ts';

const messages = {
  en: { heading: 'Agent progress', noSession: 'No session selected', openProgress: 'Open a session to see its progress.', setup: 'Agent Progress is not set up yet', connect: 'Connect it to OpenCode to start showing plans.', setUp: 'Set up', capture: 'Recording is off; new progress isn’t saved.', openPlan: 'Open a session to see its plan.', noPlan: 'No plan yet', appears: 'When an agent in this session shares its plan, it shows up here.', about: 'About this plan', contribution: (name: string) => `Helps with ${name}’s plan`, details: 'Details', truncated: 'Some counts may be incomplete.', watched: 'Live sessions watched', helping: 'helping · ' },
  ru: { heading: 'Прогресс агента', noSession: 'Сессия не выбрана', openProgress: 'Откройте сессию, чтобы увидеть её прогресс.', setup: 'Agent Progress ещё не настроен', connect: 'Подключите его к OpenCode, чтобы видеть планы.', setUp: 'Настроить', capture: 'Запись выключена; новый прогресс не сохраняется.', openPlan: 'Откройте сессию, чтобы увидеть её план.', noPlan: 'Плана пока нет', appears: 'Когда агент этой сессии поделится планом, он появится здесь.', about: 'Об этом плане', contribution: (name: string) => `Помогает с планом сессии ${name}`, details: 'Подробности', truncated: 'Некоторые числа могут быть неполными.', watched: 'Отслеживаемые живые сессии', helping: 'участие · ' },
  'zh-CN': { heading: '智能体进度', noSession: '未选择会话', openProgress: '打开会话以查看进度。', setup: '尚未设置 Agent Progress', connect: '连接 OpenCode 即可显示计划。', setUp: '开始设置', capture: '记录已关闭，新进度不会保存。', openPlan: '打开会话以查看计划。', noPlan: '还没有计划', appears: '此会话中的智能体分享计划后，就会显示在这里。', about: '关于此计划', contribution: (name: string) => `协助 ${name} 的计划`, details: '详情', truncated: '部分数量可能不完整。', watched: '正在查看的实时会话', helping: '协助 · ' },
} satisfies Record<InterfaceLanguage, Record<string, string | ((name: string) => string)>>;

/** One-off text of a session action whose context is being checked. */
const ACTION_CONTEXT_TEXT = {
  en: { checking: 'Checking the selected session’s location and access…', invalid: 'This Progress action has no valid session context.', unavailable: 'The selected session is unavailable here. Its current location and access could not be verified.' },
  ru: { checking: 'Проверка расположения и доступа выбранной сессии…', invalid: 'У этого действия нет допустимого контекста сессии.', unavailable: 'Выбранная сессия здесь недоступна. Не удалось подтвердить её текущее расположение и доступ.' },
  'zh-CN': { checking: '正在检查所选会话的位置和访问权限…', invalid: '此“进度”操作没有有效的会话上下文。', unavailable: '所选会话在此处不可用，无法验证其当前位置和访问权限。' },
} satisfies Record<InterfaceLanguage, { checking: string; invalid: string; unavailable: string }>;
const ACTION_READ_REFUSED = {
  en: 'The selected session’s complete progress and OpenCode setup could not be verified.',
  ru: 'Не удалось подтвердить полный отчёт о прогрессе выбранной сессии и его установку OpenCode.',
  'zh-CN': '无法验证所选会话的完整进度及其 OpenCode 配置。',
} satisfies Record<InterfaceLanguage, string>;
const MENTION_UNAVAILABLE = {
  en: { text: "This plan isn't available right now.", retry: 'Try again' },
  ru: { text: 'Сейчас этот план недоступен.', retry: 'Попробовать снова' },
  'zh-CN': { text: '此计划暂不可用。', retry: '重试' },
} satisfies Record<InterfaceLanguage, Record<'text' | 'retry', string>>;

/**
 * `presentation`: Plan view in this frame only; never stored.
 */
type Ui = { selected: string | null; setup: SetupUi; presentation: DetailView };
// Recent sessions' chosen plan, so a remembered session repaints with its own selection at once
// (host storage stays the durable copy and is still read on every switch).
const recentSelection = new RecentMemory<string>(RECENT_SCOPES);
let contextSession: string | null | undefined;
let contextAuthority = '';
let contextAction = false;
let selectionGeneration = 0;
/** A stored choice that arrived while the plan picker was open: applied once the picker closes, unless retired. */
let restoredChoice: { key: string; generation: number } | null = null;
/** The rail hosts the full map itself (the host can't open the board from here). View as list stays in this frame. */
const viewChoice = new DefaultViewChoice();
const chooseView = (vc: ViewContext<Ui>, mode: DetailView) => { const plan = current(vc); if (plan && vc.session) viewChoice.choose(viewReadingKey(vc, `rail:${vc.session.id}`, plan), mode); vc.setUi({ presentation: mode }); };
// A sheet lies over the details of the task: it closes when the reader chooses one on the map, whose card keeps the focus.
const railMap = createMapFrame<Ui>('rail', (vc) => chooseView(vc, 'list'), vc => { if (vc.overlay.current()?.kind === 'sheet') vc.overlay.close(undefined, false); });
const shell = new ProgressShell();
const compactInbox = new CompactInbox();
let frame: ViewContext<Ui> | null = null;
// The mark on the closed panel's icon. Only this frame writes it: the host keeps one number for the whole extension.
const railDot = new RailDot({ setBadge: count => frame!.host.setBadge(count) });
const unwatchShown = watchShown(railDot);
const markIcon = (vc: ViewContext<Ui>, inbox = vc.inbox) => railDot.update(JSON.stringify([vc.ctx.connection?.account ?? '', vc.identity]), inbox);
const reporting = new ReportingHealth({ service: current => frame!.service(current), visible: () => document.visibilityState !== 'hidden', changed: () => frame?.invalidate(), copyText: text => frame!.copyText(text) });
/** The session has shown no plan so far, so its first one replaces nothing. Plans that are only hidden do count. */
function awaitingPlans(vc: ViewContext<Ui>, plan: PlanView | null) {
  if (plan) return false;
  const scope = contextScope(vc.read?.plans ?? [], vc.session?.id, vc.directory);
  return scope.kind === 'none' || !scope.plans.length;
}
function surface(root: HTMLElement, vc: ViewContext<Ui>, plan: PlanView | null, pick?: HTMLElement | null) {
  const claim = () => reporting.claim({ key: JSON.stringify([vc.identity, vc.session?.id, plan?.key, plan?.revision, vc.read?.captureEnabled, !!vc.failure]), read: vc.read, plan, stale: !!vc.failure, counts: vc.countFacts });
  // The chooser line: the plan chooser and the shell's one More menu, which holds the plan's
  // actions, Hide quiet plans and Settings and stays with or without a plan.
  const bar = el('div', 'ap-rail-bar');
  const chooser = el('div', 'ap-rail-chooser');
  if (pick) chooser.append(pick);
  bar.append(chooser);
  // After the hidden heading of the surface, so that the plan's name, state and count are read in a row.
  const lead = root.firstElementChild;
  if (lead?.tagName === 'H1') lead.after(bar); else root.prepend(bar);
  const notice = quietNotice(vc); if (notice) bar.after(notice);
  // A plan opened from an OpenSpec change is the rail's selection when this session lists it.
  vc.toolPlans?.attach({ openPlan: ref => openPlanFromOpenSpec(vc, ref) });
  const from = originSession(vc), origin = from && sessionPlanLink(vc, from.id, originProject(vc));
  // Without a reported plan there is no header to hold it: the line stands on its own under the bar.
  if (origin && !plan) (notice ?? bar).after(origin);
  return shell.paint(root, vc, plan, {
    railActions: chooser, origin: plan ? origin : null, awaiting: awaitingPlans(vc, plan),
    openPanel: kind => {
      if (kind === 'setup') vc.requestSetup();
      if (kind === 'troubleshooting') { const p = claim(); if (!p.open) p.toggle(); else p.refresh(); }
    },
    closePanel: kind => { if (kind === 'setup') retireSetupSteps(); if (kind === 'tool-plans') vc.toolPlans?.close(); },
    renderPanel: kind => {
      if (kind === 'setup') return setupBlock(vc, { showPlans: () => { vc.handoff({ heading: recoveredHeading }); shell.showView(vc); } });
      if (kind === 'tool-plans') {
        const parts = vc.toolPlans?.render(resolveLanguage('auto', vc.env.locale));
        if (parts?.corner) chooser.querySelector('[data-testid="reading-switch"]')?.after(parts.corner);
        return parts?.detail ?? el('div');
      }
      if (kind === 'troubleshooting') {
        const p = claim(); if (!p.open) p.toggle();
        const content = advancedDetails(vc, plan, [[messages[resolveLanguage('auto', vc.env.locale)].watched, String(vc.sessionSubscriptions)], ...failureFacts(vc.failure, vc.env.locale)]);
        return reportingHealthBlock(p, vc.env.locale, content);
      }
      const detail = plan ? vc.detail(plan) : null;
      return plan ? peopleBlock(plan, detail?.state === 'ready' ? detail.value : null, vc.env) : el('div');
    },
  });
}
/** Setup not done: say so and offer one Set up action that opens Setup, a status read only (no setup mutation).
 * Not painted while Setup is open: Setup then says it. */
function setupNeeded(vc: ViewContext<Ui>, t: (typeof messages)[InterfaceLanguage]) {
  const open = shell.panelOpener(vc, 'setup', () => vc.requestSetup());
  return emptyBlock('setup-needed', t.setup, t.connect, true, { label: t.setUp, onClick: open });
}
/**
 * The painted bar's height as `--ap-rail-footer-height` on the document, so an open sheet above it
 * never reaches past the top of the rail (a tall bar: alerts, wrapped entries, the keyboard up), and
 * the open sheet's as `--ap-rail-sheet-height`, so a revealed task or a focused control is scrolled
 * into the space above the sheet rather than behind it.
 */
const FOOTER_VARS = { bar: '--ap-rail-footer-height', sheet: '--ap-rail-sheet-height' } as const;
const footerHeight = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver((entries) => {
  // A replaced bar or sheet reports 0 as it leaves; track the ones now shown instead.
  if (!trackedFooter.bar?.isConnected || (trackedFooter.sheet && !trackedFooter.sheet.isConnected)) { trackFooter(); return; }
  for (const kind of ['bar', 'sheet'] as const) {
    const node = trackedFooter[kind], box = node && entries.find(e => e.target === node);
    if (!node || !box) continue;
    const height = Math.ceil(box.borderBoxSize?.[0]?.blockSize ?? node.offsetHeight);
    // 0 only while the frame is hidden: keep the last real height (or the stylesheet's estimate).
    if (height > 0) document.documentElement.style.setProperty(FOOTER_VARS[kind], `${height}px`);
  }
});
let trackedFooter: { bar: HTMLElement | null; sheet: HTMLElement | null } = { bar: null, sheet: null };
let footerWatch = false;
/** Observe the bar and open sheet that are actually in the document (border box: the bar's bottom padding holds the safe area). */
function trackFooter() {
  if (!footerHeight) return;
  const bar = document.querySelector<HTMLElement>('main > [data-testid="rail-footer"]');
  const sheet = bar?.querySelector<HTMLElement>('.ap-footer-sheet') ?? null;
  if (bar === trackedFooter.bar && sheet === trackedFooter.sheet) return;
  footerHeight.disconnect();
  trackedFooter = { bar, sheet };
  const root = document.documentElement.style;
  if (bar) footerHeight.observe(bar, { box: 'border-box' }); else root.removeProperty(FOOTER_VARS.bar);
  if (sheet) footerHeight.observe(sheet, { box: 'border-box' }); else root.removeProperty(FOOTER_VARS.sheet);
}
/** After the paint is attached (a microtask; a frame later as well, in case it was attached later). */
function watchFooter() {
  if (!footerHeight || footerWatch) return;
  footerWatch = true;
  queueMicrotask(() => { footerWatch = false; trackFooter(); });
  requestAnimationFrame(trackFooter);
}
/**
 * Tab and Shift+Tab scroll the page before focus lands. The bar and its sheet are sticky and always
 * on screen, but they sit inside the page's bottom scroll padding (kept for the reading), so the
 * browser would scroll the reading on every step. Focus that lands in the bar puts the page back
 * where the key found it; the sheet body's own scroll still reveals its row. Programmatic focus
 * already passes preventScroll.
 */
if (typeof document !== 'undefined') {
  let tabScroll: number | null = null;
  document.addEventListener('keydown', (e) => { if (e.key === 'Tab') tabScroll = document.scrollingElement?.scrollTop ?? null; }, true);
  document.addEventListener('keyup', (e) => { if (e.key === 'Tab') tabScroll = null; }, true);
  document.addEventListener('focusin', (e) => {
    const page = document.scrollingElement, from = tabScroll;
    if (from === null || !page || !(e.target instanceof Element) || !e.target.closest('.ap-rail-footer')) return;
    if (page.scrollTop !== from) page.scrollTop = from;
  }, true);
}
/**
 * The rail footer bar, or null when neither entry has anything to show or reach. Failed and stale
 * lines with their retries sit above the entries, outside any sheet. A sheet whose entry is not
 * painted closes: a surface panel is open, there is no read, or the entry's presence rule says
 * there is nothing to show. `pending` names sheets whose entry is only waiting for a first read in
 * the same reading (a new run visit); those stay open. Nothing about a sheet is stored.
 */
function railFooter(vc: ViewContext<Ui>, parts: FooterPart[], pending: readonly string[] = []) {
  watchFooter();
  const open = vc.overlay.current();
  if (open?.kind === 'sheet' && !parts.some(p => p.id === open.id) && !pending.includes(open.id)) {
    const id = open.id;
    // After this paint: the owner repaints, and focus that was inside goes back to the entry or its fallback.
    queueMicrotask(() => { if (vc.overlay.current()?.id === id) vc.overlay.close(id, true); });
  }
  if (!parts.length) return null;
  const bar = testid(el('footer', 'ap-rail-footer'), 'rail-footer');
  const alerts = parts.flatMap(p => p.alerts);
  if (alerts.length) {
    const box = testid(el('div', 'ap-footer-alerts'), 'rail-footer-alerts');
    box.append(...alerts);
    bar.append(box);
  }
  const entries = el('div', 'ap-footer-entries');
  entries.append(...parts.map(p => p.group));
  bar.append(entries);
  return bar;
}

const RETRY_COPY = {
  en: { busy: 'Trying again…', failed: 'Retry failed.' },
  ru: { busy: 'Пробуем снова…', failed: 'Повторная попытка не удалась.' },
  'zh-CN': { busy: '正在重试…', failed: '重试失败。' },
} satisfies Record<InterfaceLanguage, { busy: string; failed: string }>;

type RetryAttempt = { state: 'busy' | 'failed' | 'settled'; reason: string };
let footerVisit: { reading: string | null; attempts: Map<string, RetryAttempt> } | null = null;
function retireFooter() { footerVisit = null; compactInbox.hideAttempt = null; }
function leaveFooter(vc: ViewContext<Ui>) { retireFooter(); railFooter(vc, []); }

function footerRetry(vc: ViewContext<Ui>, visit: NonNullable<typeof footerVisit>, entry: string, seen: Set<string>): FooterRetry {
  const current = () => footerVisit === visit && !shell.activePanel && vc.currentContext();
  const copy = RETRY_COPY[resolveLanguage('auto', vc.env.locale)];
  return (control, reason, request) => {
    const key = control.closest<HTMLElement>('[data-testid]')!.dataset.testid!;
    seen.add(key);
    const landing = {
      current, heading: (root: HTMLElement) => root.querySelector<HTMLElement>(`[data-testid="${entry}"]`) ?? recoveredHeading(root),
      notice: key === 'needs-you-device-retry' ? deviceRecoveredNotice(vc) : recoveredNotice(vc),
    };
    recovers(control, landing);
    const last = visit.attempts.get(key);
    if (last) last.reason = reason.textContent ?? '';
    if (last?.state === 'busy') {
      control.textContent = copy.busy;
      control.setAttribute('aria-busy', 'true');
      control.setAttribute('aria-disabled', 'true');
    } else if (last?.state === 'failed') {
      (control.closest<HTMLElement>('[data-testid]') ?? control).after(testid(el('span', 'ap-note', copy.failed), 'footer-retry-failed'));
    }
    control.addEventListener('click', () => {
      if (!current() || visit.attempts.get(key)?.state === 'busy') return;
      const attempt: RetryAttempt = { state: 'busy', reason: reason.textContent ?? '' };
      visit.attempts.set(key, attempt);
      if (document.activeElement === control) vc.handoff({ ...landing, current: () => current() && attempt.state !== 'failed', quiet: true });
      vc.setUi({});
      const settle = (ok: boolean | null) => {
        if (!current() || visit.attempts.get(key) !== attempt) return;
        attempt.state = ok === true ? 'settled' : 'failed';
        if (ok === null) visit.attempts.delete(key);
        else vc.announce(locale => {
          if (!ok) return `${RETRY_COPY[locale].failed} ${attempt.reason}`;
          return landing.notice(landing.heading(document.body) ?? document.body, locale);
        }, current);
        vc.setUi({});
      };
      void request().then(settle, () => settle(null));
    });
  };
}
const listSwitch = (root: HTMLElement) => root.querySelector<HTMLElement>('[data-testid="plan-view-list"] button');
const openInbox = (vc: ViewContext<Ui>, row: InboxRowView) => {
  revealInboxTask(vc.reading, current(vc), row, id => railMap.revealTask(id));
};

// Right rail: the selected session's plan, progress first; diagnostics collapsed at the end.
startView<Ui>({
  surface: 'panel',
  maxSessionSubscriptions: 4,
  initialUi: () => ({ selected: null, setup: initialSetupUi(), presentation: 'list' }),
  // Source-wide Needs you rows with waiting times, on the ordinary list read.
  needsYou: 'rows',
  reply: deps => new Replies(deps),
  prepareUi: (vc) => {
    const restored = restoredChoice; restoredChoice = null;
    if (restored) queueMicrotask(() => { if (restored.generation === selectionGeneration) vc.setUi({ selected: restored.key }); });
    const plan = current(vc), scope = `rail:${vc.session?.id ?? ''}`;
    const settling = plan ? viewChoice.identify(viewReadingKey(vc, scope, plan)).pending : false;
    let decision = resolveDefaultView(viewChoice, vc, scope, plan);
    if (plan && settling && !decision.pending && !decision.explicit && decision.view === 'map' && narrowSurface()) decision = viewChoice.choose(viewReadingKey(vc, scope, plan), 'list');
    const presentation = decision.view;
    return vc.ui.presentation === presentation ? null : { presentation };
  },
  // Under a plan that another session or setup leads, the selected session's runs would look like that plan's: they stay away.
  workflowSession: vc => {
    if (vc.mentionReading || vc.progressContext || !vc.session) return null;
    const plan = current(vc);
    return !plan || plan.ownerSessionId === vc.session.id && trustedSource(plan, vc.env) ? vc.session.id : null;
  },
  actionPlan: current,
  forgetPlans: (keys, ui, vc) => {
    selectionGeneration++;
    recentSelection.deleteWhere((key, session) => {
      if (!keys.has(key)) return false;
      void vc.storage.delete(storeKey(session)).catch(() => {});
      return true;
    });
    if (keys.has(ui.selected ?? '') && vc.session) void vc.storage.delete(storeKey(vc.session.id)).catch(() => {});
    return keys.has(ui.selected ?? '') ? { selected: null } : {};
  },
  scope: ({ session, directory }) => contextListScope(session?.id, directory),
  cardPlan: (vc, id) => {
    const source = vc.read?.binding.sourceId, scope = contextScope(vc.read?.plans ?? [], vc.session?.id, vc.directory);
    const plan = source && scope.kind !== 'none' ? visibleChoices(scope.plans, vc).find(p => p.id === id && p.sourceId === source) : null;
    return plan ? () => { shell.showView(vc); choosePlan(vc, plan.key); } : null;
  },
  choiceLeft: (vc) => {
    const scope = contextScope(vc.read?.plans ?? [], vc.session?.id, vc.directory);
    return scope.kind === 'none' || !visibleChoices(scope.plans, vc).some(p => p.key === vc.ui.selected);
  },
  // The selected session's own project first: its sub-agents need no reported plan to be listed.
  wantProjects: ({ read, live, directory, session }) => {
    if (!read) return [];
    const own = session ? planProject(session.id, directory ?? '', live) : undefined;
    return [...new Set([...(own ? [own.id] : []), ...projectsFor(read.plans, live, directory)])];
  },
  wantKnowledge: originProject,
  wantDetails: (vc) => { const p = current(vc); return p ? [p] : []; },
  // Task reading belongs to the selected session's view of the plan: another session (even of the
  // same plan) or plan starts at Show all again; nothing about it is stored.
  reading: (vc) => {
    if (vc.mentionReading?.state === 'ready') return { plan: vc.mentionReading.value.plan.key, scope: 'mention' };
    const p = current(vc); return p && vc.session ? { plan: p.key, scope: `rail:${vc.session.id}` } : null;
  },
  // An unsettled map re-pins its graph on the existing refresh cadence (no extra poller), while a map is shown.
  // The mark on the closed panel's icon is decided from the same reading.
  get refreshed() {
    const map = railMap.refreshed;
    return (vc: ViewContext<Ui>) => { map?.(vc); markIcon(vc); };
  },
  // A list in several windows with an unreadable plan is settled only here: each refresh starts to check it again.
  inboxMoved: (vc) => markIcon(vc),
  retire: (reason) => {
    // Cache invalidation also runs on a refresh within the same reading. The
    // footer's reading key and context guard, not that reset, own its actions.
    if (reason !== 'reset') retireFooter();
    if (reason === 'hidden') shell.replay.retire(); else { viewChoice.reset(); shell.reset(reason === 'reset'); if (reason === 'dispose') { shell.replay.leave(); unwatchShown(); } }
    reporting.retire();
    railMap.retire(reason);
  },
  afterPaint: (root, vc) => {
    shell.afterPaint(root);
    restoreHistoryMapFocus(root, vc.reading);
    railMap.afterPaint(root, vc, current(vc), listSwitch);
  },
  missingFocus: missingMapPreviewFocus,
  preserveFocus: preserveMapFocus,
  // The chosen plan is remembered per session, so reopening the panel keeps it.
  onContext: (vc) => {
    markIcon(vc, null); // the previous account's mark goes now: the next read may fail
    if (vc.mentionReading) { contextSession = undefined; return; }
    const id = vc.session?.id ?? null;
    if (contextAction !== !!vc.progressAction) { contextSession = undefined; contextAction = !!vc.progressAction; }
    if (contextAuthority !== vc.identity) { recentSelection.clear(); contextSession = undefined; contextAuthority = vc.identity; }
    if (id === contextSession) return; // another step of the same switch keeps the selection
    contextSession = id;
    const generation = ++selectionGeneration;
    // A new rail reading (also A → B → A, or none) starts on List with no map or task-target state.
    railMap.resetReading();
    viewChoice.reset();
    vc.setUi({ selected: id ? recentSelection.get(id) ?? null : null, presentation: 'list' });
    if (!id) return;
    void vc.storage.get(storeKey(id)).then((v) => {
      if (typeof v !== 'string' || generation !== selectionGeneration) return;
      recentSelection.set(id, v);
      // Repainting for it would close a picker the reader just opened and lose their place in it. A
      // background change waits for an open picker (startView), and `prepareUi` then applies the choice.
      if (document.querySelector('[data-testid="plan-selector"] [aria-expanded="true"]')) { restoredChoice = { key: v, generation }; vc.invalidate(); return; }
      // The context snapshot may predate the reset above. The generation, not that snapshot,
      // tells us whether this restore can still apply.
      vc.setUi({ selected: v });
    }).catch(() => {});
  },
  paint(root, vc) {
    frame = vc;
    const { read, failure, env } = vc;
    const language = resolveLanguage('auto', env.locale), t = messages[language];
    if (vc.mentionReading) {
      root.append(el('h1', 'ap-sr', t.heading));
      // A card whose plan cannot be opened says it in one sentence, with the way back below it.
      const problem = vc.fromCard && vc.mentionReading.state === 'error' ? cardProblem(vc.mentionReading.failure, language) : null;
      if (!problem) root.append(pinnedScope(vc, language));
      if (vc.mentionReading.state === 'ready') {
        const { plan, detail, snapshot, sourceVerified } = vc.mentionReading.value;
        const binding = snapshot?.identity.binding;
        const readingEnv = { ...env, hideIdentifiers: true, openSession: undefined, boundSource: binding?.verified ? binding.sourceId : null,
          unverifiedSources: new Set(sourceVerified ? [] : [plan.sourceId]),
          view: { fresh: !failure, captureEnabled: snapshot?.captureEnabled ?? false } };
        const article = planDetail(plan, readingEnv, { detail: { state: 'ready', value: detail },
          document: { get: () => null, request() {} } }, { document: 'omit', reading: vc.reading });
        article.dataset.mentionPlan = '';
        if (failure && vc.lastGoodAt) root.append(staleBlock(failure, vc.lastGoodAt, env.locale, retryRead(vc)));
        root.append(article);
      } else if (vc.mentionReading.state === 'loading') root.append(loadingBlock(env.locale));
      else {
        const unavailable = testid(el('p', 'ap-note', problem || MENTION_UNAVAILABLE[language].text), 'mention-plan-unavailable');
        unavailable.setAttribute('role', 'status');
        root.append(unavailable);
        if (problem) root.append(resetAction(vc, language, el('div', 'ap-row')));
        else recovers(button(root, 'mention-plan-retry', MENTION_UNAVAILABLE[language].retry, retryRead(vc)), readRecovery);
      }
      leaveFooter(vc);
      return;
    }
    // Map work belongs to the selected session's reading of its plan, and runs only while Map is shown.
    const scope = contextScope(read?.plans ?? [], vc.session?.id, vc.directory);
    const choices = scope.kind === 'none' ? [] : visibleChoices(scope.plans, vc);
    const shown = shownPlan(choices, vc.ui.selected), session = vc.session?.id;
    shell.reconcile(vc, shown, { awaiting: awaitingPlans(vc, shown) });
    if (footerVisit?.reading !== vc.overlay.reading) footerVisit = { reading: vc.overlay.reading, attempts: new Map() };
    const mapShown = vc.ui.presentation === 'map' && !!shown && !!session && !shell.activePanel;
    railMap.sync(vc, shown && session ? shown : null, `rail:${session}`, mapShown);
    root.append(el('h1', 'ap-sr', t.heading));
    if (vc.progressAction) root.append(pinnedScope(vc, language));
    if (vc.progressContext) {
      const text = ACTION_CONTEXT_TEXT[language];
      const state = testid(el('p', 'ap-note', text[vc.progressContext]), 'session-action-context');
      state.setAttribute('role', 'status');
      root.append(state);
      if (failure) root.append(failureBlock(failure, retryRead(vc), env.locale, true));
      surface(root, vc, null);
      leaveFooter(vc);
      return;
    }
    const notice = cleanupNotice(vc); if (notice) root.append(notice);
    if (!read) {
      if (vc.progressAction && failure?.code === 'ACTION_CONTEXT') root.append(testid(el('p', 'ap-note', ACTION_READ_REFUSED[language]), 'session-action-read-refused'));
      // Setup comes before a session: without it there is nothing a session could show.
      if (!vc.session?.id && (failure || !vc.health || vc.health.ready)) root.append(emptyBlock('unscoped-state', t.noSession, t.openProgress));
      if (failure) root.append(failureBlock(failure, retryRead(vc), env.locale, true));
      else if (vc.health && !vc.health.ready) {
        if (shell.activePanel !== 'setup') root.append(setupNeeded(vc, t));
      } else if (vc.session?.id) root.append(loadingBlock(env.locale));
      surface(root, vc, null);
      // No read, no entries: an open sheet closes rather than staying open unpainted.
      leaveFooter(vc);
      return;
    }
    if (failure && vc.lastGoodAt) root.append(staleBlock(failure, vc.lastGoodAt, env.locale, retryRead(vc)));
    const reload = reloadNote(vc);
    if (reload) root.append(reload);
    if (!read.captureEnabled) root.append(testid(warningLine(t.capture), 'capture-off'));
    // One run visit of the selected session, shared by its separate roster and the map's cards (never widened).
    const verified = !!shown && !!session && read.binding.verified && shown.sourceId === env.boundSource;
    const runRequest = shown && session ? runClaim(read, session, shown) : null;
    const runs = runRequest && verified ? vc.runs(runRequest) : null;
    if (scope.kind === 'none') {
      if (surface(root, vc, null)) { leaveFooter(vc); return; }
      root.append(emptyBlock('unscoped-state', t.noSession, t.openPlan));
    } else if (!choices.length) {
      if (surface(root, vc, null)) { leaveFooter(vc); return; }
      root.append(scope.plans.length ? quietEmpty(vc) : emptyBlock('empty-state', t.noPlan, t.appears));
    } else {
      const generation = selectionGeneration;
      const plan = shown;
      // The title is the picker (several plans): built fresh each paint, so it carries this paint's choice guard.
      const choose = plan && choices.length > 1 ? (standalone = false) => picker(choices, plan, scope.kind === 'session' ? scope.sessionId : null, standalone, (key) => {
        if (generation === selectionGeneration) choosePlan(vc, key);
      }, language, env.now) : null;
      // Plan view: List / Map, first (also with one plan), like the board's tabs above its detail.
      // D8 wiring (S2-H): the pressed view comes from the frame's default-view decision, and this
      // activation records the explicit choice (including re-pressing the provisional List).
      if (surface(root, vc, plan, choose?.(true) ?? null)) { leaveFooter(vc); return; }
      const summary = vc.returnSummary(choices);
      const returnBlock = summary && returnSummaryBlock(summary, {
        language, handoff: vc.handoff, fallback: root => root.querySelector('[data-testid="plan-title"]'),
      });
      if (returnBlock) root.append(returnBlock);
      if (plan) planPane(root, vc, plan, {
        view: vc.ui.presentation, choose: view => chooseView(vc, view),
        pending: viewChoice.current.pending, shell, map: railMap, mapShown, switchable: !!session, scope: `rail:${session}`,
        answering: () => vc.overlay.isOpen(NEEDS_YOU_SHEET) ? compactInbox.opened : null,
        compareSession: scope.kind === 'session' ? scope.sessionId : null,
        runs: runRequest ? { request: runRequest.request, panel: runs } : null,
        census: () => censusFor(session!, vc.directory, vc.live),
      });
    }
    // The footer bar: sub-agents of the selected session (only with a plan in scope) and the
    // session-scoped Needs you, each opening its list in a sheet. Surface chrome, not reading content:
    // the frame mounts the incomplete-count indicator before it (app.ts).
    const parts: FooterPart[] = [];
    const visit = footerVisit ??= { reading: vc.overlay.reading, attempts: new Map() };
    const retries = new Set<string>();
    const { workflows } = vc;
    let subagents: ReadonlySet<string> = new Set();
    const roster: RosterInput | null = shown && session && verified ? {
      surface: 'panel', plan: shown, census: censusFor(session, vc.directory, vc.live), facts: planFacts(shown, vc.detail(shown), env.boundSource),
      runs, verified: true, currentSession: session, liveSeq: vc.live.seq,
    } : null;
    if (roster) {
      const sub = railSubagents({
        ...roster, surface: 'panel', env,
        workflow: workflows ? { nameOf: id => { const run = workflows.runOf(id); return run && runName(run, env.locale); }, show: () => { vc.overlay.open({ id: WORKFLOW_SHEET, kind: 'sheet', opener: 'subagent-entry' }); } } : undefined,
      }, vc.overlay, footerRetry(vc, visit, 'subagent-entry', retries));
      if (sub) { parts.push(sub); subagents = sub.sessions; }
    }
    const runActions = { announce: (text: (language: InterfaceLanguage) => string) => vc.announce(text, vc.currentContext), offerSession: !!vc.progressAction };
    if (workflows) parts.push(railWorkflows(workflows, env, vc.overlay, {
      subagents, showSubagents: () => { vc.overlay.open({ id: SUBAGENT_SHEET, kind: 'sheet', opener: WORKFLOW_ENTRY }); }, ...runActions,
    }));
    const waits = observedWaits(roster, { panel: workflows, mayMiss: vc.workflowsMayMiss }, language);
    // Needs-you owner: scoped, compact rows. Its state belongs to this reading: a change of plan,
    // session or account starts it again and retires replies still in flight.
    const inbox = vc.inbox && railInbox(vc.inbox, env, {
      observed: observedList(waits, 'panel', env, workflows, runActions),
      open: row => openInbox(vc, row), stale: failure && vc.lastGoodAt ? vc.lastGoodAt : null,
      state: compactInbox, keys: new Set(session ? read.plans.map(p => p.key) : []), scopeComplete: !read.truncated,
      identity: vc.overlay.reading ?? JSON.stringify([vc.identity, session]), shownPlan: shown?.key, changed: () => vc.setUi({}), retry: vc.retry,
      focus: hook => vc.handoff({ to: hook }), overlay: vc.overlay,
      retryFeedback: footerRetry(vc, visit, 'needs-you-toggle', retries), retryProgress: vc.retryInbox,
      hideFeedback: { current: () => footerVisit === visit && vc.currentContext() && !shell.activePanel, handoff: vc.handoff, announce: vc.announce },
    });
    if (inbox) parts.push(inbox);
    for (const [key, action] of visit.attempts) if (action.state !== 'busy' && !retries.has(key)) visit.attempts.delete(key);
    const bar = railFooter(vc, parts, runs?.state === 'loading' ? [SUBAGENT_SHEET] : []);
    if (bar) root.append(bar);
  },
});

const scopeCopy = {
  en: { label: 'Progress for selected session', mention: 'This plan was opened from a mention.', reset: 'Show current session', done: 'Showing the current session', held: 'To follow the active chat, close and reopen this panel.' },
  ru: { label: 'Прогресс выбранной сессии', mention: 'Этот план открыт из упоминания.', reset: 'Показать текущую сессию', done: 'Показана текущая сессия', held: 'Чтобы видеть текущий чат, закройте и снова откройте панель.' },
  'zh-CN': { label: '所选会话的进度', mention: '此计划是从提及中打开的。', reset: '显示当前会话', done: '正在显示当前会话', held: '要跟随当前聊天，请关闭并重新打开此面板。' },
} satisfies Record<InterfaceLanguage, Record<string, string>>;

/**
 * The pinned scope of an action or citation, with its explicit local way back (also while the target is
 * checking, unavailable or invalid). Focus that was on the reset goes to the resulting state's heading, or to
 * the way out when the host kept the pin; only the first says that the current session is shown.
 */
function pinnedScope(vc: ViewContext<Ui>, language: InterfaceLanguage) {
  const copy = scopeCopy[language];
  const line = testid(el('div', 'ap-row ap-note'), vc.mentionReading ? 'mention-plan-scope' : 'session-action-scope');
  if (vc.mentionReading) line.append(el('span', '', vc.fromCard ? CARD_COPY[language].scope : copy.mention));
  else if (vc.session) line.append(el('span', '', `${copy.label}: ${sessionLabel(vc.session.id, vc.live, language)}`));
  return resetAction(vc, language, line);
}

function resetAction(vc: ViewContext<Ui>, language: InterfaceLanguage, line: HTMLElement) {
  const copy = scopeCopy[language];
  if (vc.progressReset) {
    const reset = vc.progressReset;
    button(line, 'session-action-reset', copy.reset, () => {
      vc.handoff({
        heading: (root) => root.querySelector<HTMLElement>('[data-testid="session-action-held"]') ?? recoveredHeading(root) ?? root.querySelector<HTMLElement>('[role="alert"] button'),
        notice: (heading, locale = language) => heading?.dataset.testid === 'session-action-held' ? '' : scopeCopy[locale].done,
      });
      reset();
    }, 'ghost');
  } else if (vc.progressHeld) {
    const held = testid(el('span', '', copy.held), 'session-action-held');
    held.tabIndex = -1;
    held.setAttribute('role', 'status');
    line.append(held);
  }
  return line;
}

/** An explicit choice, remembered for this session; it also retires a pending preference restore. */
function choosePlan(vc: ViewContext<Ui>, key: string) {
  selectionGeneration++;
  vc.setUi({ selected: key });
  if (vc.session) { recentSelection.set(vc.session.id, key); void vc.storage.set(storeKey(vc.session.id), key).catch(() => {}); }
}

/**
 * The session **From plan** speaks for: the shown plan's main session, which need not be the selected one, else the selected
 * one. None while a plan is read by its own address, for a clicked session still being checked, or for another setup's plan.
 */
function originSession(vc: ViewContext<Ui>) {
  if (!vc.read || !vc.session || vc.mentionReading || vc.progressContext) return null;
  const plan = current(vc);
  if (!plan || plan.ownerSessionId === vc.session.id && trustedSource(plan, vc.env)) return { id: vc.session.id, directory: vc.directory ?? '' };
  return trustedSource(plan, vc.env) ? { id: plan.ownerSessionId, directory: plan.directory } : null;
}
function originProject(vc: ViewContext<Ui>) {
  const from = originSession(vc);
  return from && vc.knowledge ? vc.knowledge.projectOf(from.id, from.directory, vc.live) : null;
}

const visibleChoices = (plans: PlanView[], vc: ViewContext<Ui>) =>
  plans.filter(p => admitsQuiet(p, vc.quiet.hide, vc.env.now));
const shownPlan = (choices: PlanView[], selected: Ui['selected']) =>
  choices.find(p => p.key === selected) ?? automaticPlanForChoices(choices);

/**
 * A plan chosen from an OpenSpec change is the rail's selection when the rail lists it for this session. The rail shows the
 * selected session's own plans and never widens that (another session's plan, or an archived one, is the board's to show), so any
 * other plan is not opened and the answer says why, which keeps the reader in the change.
 */
function openPlanFromOpenSpec(vc: ViewContext<Ui>, ref: { source: string; plan: string }): OpenPlanOutcome {
  if (!vc.read) return 'unread';
  const key = `${ref.source}/${ref.plan}`;
  const scope = contextScope(vc.read.plans, vc.session?.id, vc.directory);
  if (scope.kind === 'none') return 'elsewhere';
  if (visibleChoices(scope.plans, vc).some(p => p.key === key)) { vc.setUi({ selected: key, presentation: 'list' }); return 'opened'; }
  return scope.plans.some(p => p.key === key) ? 'hidden' : 'elsewhere';
}

function current(vc: ViewContext<Ui>) {
  if (!vc.read) return null;
  const scope = contextScope(vc.read.plans, vc.session?.id, vc.directory);
  return scope.kind === 'none' ? null : shownPlan(visibleChoices(scope.plans, vc), vc.ui.selected);
}

/** The title-picker: every scoped plan with its done/total or lifecycle, and the helping role. */
function picker(plans: PlanView[], current: PlanView, sessionId: string | null, standalone: boolean, onChange: (key: string) => void, language: InterfaceLanguage, now: number) {
  return planPicker({
    title: current.title, index: plans.indexOf(current) + 1, count: plans.length, incomplete: frame?.read?.truncated, value: current.key, standalone, locale: language,
    options: plans.map((p) => {
      const s = summarize(p);
      const role = sessionId && p.ownerSessionId !== sessionId ? messages[language].helping : '';
      const days = quietDays(p, now);
      return { id: p.key, label: p.title, hint: `${role}${p.lifecycle === 'active' ? (s.total ? `${s.done}/${s.total}` : '—') : lifecycleLabel(p.lifecycle, language)}${days === null ? '' : ` · ${quietLabel(days, language)}`}` };
    }),
    onChange,
  });
}
