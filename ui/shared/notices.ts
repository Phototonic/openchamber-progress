// What a surface says instead of, or about, a plan: loading, failed, stale and empty states, the quiet
// plans notice, and the diagnostics under Troubleshooting.
import { mountBanner, mountEmpty, mountSpinner } from '@openchamber/sdk/ui';
import type { Handoff, Loadable, ViewContext } from './view-context.ts';
import { resolveLanguage, type InterfaceLanguage } from './i18n.ts';
import { absoluteTime, clockTime } from './format.ts';
import { attention, type Attention, type InvalidReason } from './readiness.ts';
import { ALL_PARTICIPANTS, type PlanView, type StoreRead } from './model.ts';
import { warningLine } from './primitives.ts';
import { progressProjection } from './progress-projection.ts';
import type { ReadFailure } from './source.ts';
import { quietCopy } from './quiet-plans.ts';
import { button, el, recordedLabel, testid, type Env } from './components.ts';
import type { Paint } from './reading-ui.ts';
import { say, type CopyKey } from './view-copy.ts';
import { recovers } from './focus-handoff.ts';

export function quietNotice<U>(vc: ViewContext<U>) {
  const t = quietCopy(vc.env.locale), q = vc.quiet;
  // Without device storage the switch itself says the choice is frame-local (quietCheck).
  const text = q.saving ? t.saving : q.error ? t[q.error] : '';
  if (!text) return null;
  const box = testid(el('div', 'ap-note'), 'quiet-filter-note');
  const status = el('span', '', text); status.setAttribute('role', 'status'); box.append(status);
  if (q.error === 'read' && !q.saving) recovers(button(box, 'quiet-filter-retry', t.retry, q.retry, 'ghost'), { heading: recoveredHeading, notice: deviceRecoveredNotice(vc) });
  return box;
}

export function quietEmpty<U>(vc: ViewContext<U>) {
  const t = quietCopy(vc.env.locale);
  const box = testid(el('div', 'ap-panel'), 'quiet-plans-empty');
  box.append(el('p', '', t.empty));
  button(box, 'quiet-show-all', t.show, () => { void vc.quiet.choose(false); }, 'outline', vc.quiet.saving);
  return box;
}

/**
 * The seven-day rule, plus the frame-local caveat when the host has no device storage. The tooltip
 * shows it to pointer users; a hidden description (not the name) carries it to assistive technology.
 */
export function quietAbout<U>(vc: ViewContext<U>) {
  const t = quietCopy(vc.env.locale);
  const stop = resolveLanguage('auto', vc.env.locale) === 'zh-CN' ? '。' : '. ';
  return vc.quiet.supported ? t.filter : `${t.filter}${stop}${t.unsupported}`;
}

export function quietCheck<U>(vc: ViewContext<U>) {
  const label = el('label', 'ap-quiet-check');
  const control = testid(el('input', 'ap-sr'), 'quiet-plan-filter');
  control.type = 'checkbox'; control.checked = vc.quiet.hide; control.disabled = vc.quiet.saving;
  control.setAttribute('role', 'switch');
  const about = quietAbout(vc);
  label.title = about;
  const description = testid(el('span', '', about), 'quiet-plan-filter-description');
  description.id = 'ap-quiet-description'; description.hidden = true;
  control.setAttribute('aria-describedby', description.id);
  control.addEventListener('change', () => { const choice = control.checked; control.checked = vc.quiet.hide; void vc.quiet.choose(choice); });
  const track = el('span', 'ap-quiet-track'); track.setAttribute('aria-hidden', 'true');
  const short = { en: 'Hide quiet', ru: 'Скрыть без отчётов', 'zh-CN': '隐藏久未更新' }[resolveLanguage('auto', vc.env.locale)];
  label.append(control, track, el('span', '', short), description);
  return label;
}

/** Plain loading/error line for an on-demand part of a view. */
export function partState(id: string, what: string, value: Loadable<unknown> | null, retry?: () => void, locale: InterfaceLanguage = 'en', recovered: Handoff = partRecovery) {
  const slot = testid(el('div', 'ap-row ap-note'), id);
  slot.setAttribute('role', 'status');
  if (!value || value.state === 'loading') {
    mountSpinner(slot, { size: 'sm', label: say('Loading {what}', locale, { what }) });
  } else if (value.state === 'error') {
    slot.append(el('span', '', say('{what} could not be loaded. {failure}.', locale, { what: `${what[0].toUpperCase()}${what.slice(1)}`, failure: failureCopy(value.failure.kind, locale).title })));
    if (retry) {
      const b = el('button', 'ap-link', say('Try again', locale));
      b.type = 'button';
      b.addEventListener('click', retry);
      // The part's own line stays while it is read again: only its content is a recovery.
      slot.append(recovers(b, readAgain(id, recovered)));
    }
  }
  return slot;
}

/** What an empty Needs you may claim: only a current read with capture on is "no reported blockers". */
const NEEDS_YOU_EMPTY: Record<Extract<Attention, { state: 'ready' }>['qualifier'], CopyKey> = {
  current: 'No reported blockers.',
  stale: 'No reported blockers in the last successful read. This may be out of date.',
  'capture-off': 'No reported blockers were recorded. Capture is off, so newer reports aren’t recorded.',
};
const INVALID_COPY: Record<InvalidReason, CopyKey> = {
  'duplicate-id': 'two tasks share an ID',
  'self-dependency': 'a task lists itself as a prerequisite',
  cycle: 'some tasks list each other as prerequisites',
};

/** Concrete qualifications, always visible as compact lines (never behind ⓘ). */
function qualifiers(p: Pick<Paint, 'proj' | 'plan' | 'env'>) {
  const box = testid(el('div', 'ap-quals'), 'progress-qualifiers');
  const r = p.proj.readiness;
  box.dataset.readiness = r.state;
  if (r.state === 'invalid') { box.dataset.reason = r.reason; box.append(testid(warningLine(say('Readiness is unavailable for this report: {reason}. The tasks are shown as reported.', p.env.locale, { reason: say(INVALID_COPY[r.reason], p.env.locale) })), 'readiness-invalid')); }
  if (r.state !== 'ready') return box;
  const a = attention(r, p.env.view) as Extract<Attention, { state: 'ready' }>;
  box.dataset.qualifier = a.qualifier;
  if (!p.env.view.fresh) { box.dataset.stale = 'true'; box.append(testid(warningLine(say('Last reported readiness. It may be out of date and isn’t a current recommendation.', p.env.locale)), 'readiness-stale')); }
  if (!a.rows.length && a.qualifier !== 'current') box.append(testid(warningLine(say(NEEDS_YOU_EMPTY[a.qualifier], p.env.locale)), 'needs-you-empty'));
  else if (a.rows.length && a.qualifier === 'capture-off') box.append(testid(warningLine(say('Capture is off: these are the last reported blockers, not current guidance.', p.env.locale)), 'needs-you-qualifier'));
  if (r.incomplete) box.append(testid(warningLine(say('Some recorded prerequisites aren’t in this plan, so the tasks that need them can’t be shown as ready.', p.env.locale)), 'readiness-incomplete'));
  return box;
}

const DIAGNOSTIC_TEXT: Record<string, CopyKey> = {
  'capture-disabled': 'Capture is turned off; no new reports are recorded.',
  'source-unverified': 'Some recorded sources are not verified.',
  'host-source-binding-unverified': 'This service is not bound to a verified OpenCode setup.',
  'historical-capture': 'Showing an earlier document capture.',
};

/** Diagnostics live here, collapsed, after the progress story. */
export function detailsBlock(read: StoreRead | null, plan: PlanView | null, extra: [string, string][], env: Env) {
  const d = testid(el('details', 'ap-details'), 'details');
  d.append(el('summary', '', say('Details', env.locale)));
  const facts = el('dl', 'ap-facts');
  const add = (k: string, v: string, mono = false) => facts.append(el('dt', '', k), el('dd', mono ? 'ap-mono' : '', v));
  if (plan) {
    add(say('Plan', env.locale), plan.id, true);
    add(say('Revision', env.locale), say('{revision} (structure {structure})', env.locale, { revision: String(plan.revision), structure: String(plan.structuralRevision) }));
    add(say('Reported', env.locale), absoluteTime(plan.reportedAt, env.locale));
    if (plan.directory) add(say('Last reported location', env.locale), plan.directory, true);
    add(say('Main session', env.locale), plan.ownerSessionId, true);
    add(say('Plan source', env.locale), plan.sourceId, true);
    if (plan.document.path) add(say('Document source', env.locale), plan.document.path, true);
    add(say('Document state', env.locale), `${plan.document.state}${plan.document.checklistSynchronized ? say(', task list confirmed', env.locale) : ''}`);
    if (plan.document.captureId !== undefined) add(say('Document capture', env.locale), `#${plan.document.captureId}${plan.document.hash ? ` · ${plan.document.hash}` : ''}`, true);
    if (plan.document.checkedAt) add(say('Document checked', env.locale), absoluteTime(plan.document.checkedAt, env.locale));
  }
  if (read) {
    add(say('Store', env.locale), read.storeId, true);
    add(say('Bound source', env.locale), read.binding.sourceId ? `${read.binding.sourceId}${say(read.binding.verified ? ' (verified)' : ' (not verified)', env.locale)}` : say('None', env.locale), true);
    for (const s of read.sources) add(say('Recorded source', env.locale), `${s.id}${say(s.verified ? ' (verified)' : ' (not verified)', env.locale)}`, true);
    add(say('Capture', env.locale), say(read.captureEnabled ? 'On' : 'Off', env.locale));
    add(say('Coverage', env.locale), read.coverage);
  }
  for (const [k, v] of extra) add(k, v);
  d.append(facts);
  if (read?.diagnostics.length) {
    const ul = el('ul');
    for (const line of read.diagnostics) ul.append(el('li', '', DIAGNOSTIC_TEXT[line] ? say(DIAGNOSTIC_TEXT[line], env.locale) : line));
    d.append(ul);
  }
  return d;
}

/** Content of Troubleshooting's single Advanced details fold, not another disclosure.
 * Keeps every former Details fact and the complete held report provenance; no new reads. */
export function advancedDetails<U>(vc: ViewContext<U>, plan: PlanView | null, extra: [string, string][]) {
  const legacy = detailsBlock(vc.read, plan, extra, vc.env);
  const body = el('div'); body.append(...[...legacy.children].slice(1));
  if (vc.read?.truncated) body.append(el('p', 'ap-note', `${say('Coverage', vc.env.locale)}: truncated`));
  const value = plan ? vc.detail(plan) : null;
  if (!plan || value?.state !== 'ready' || value.value.revision !== plan.revision) return body;
  const detail = value.value;
  const proj = progressProjection(plan, detail, vc.reading ?? { status: 'all', participant: ALL_PARTICIPANTS, cursor: { working: null, blocked: null } });
  if (proj) body.append(qualifiers({ proj, plan, env: vc.env }));
  const facts = testid(el('dl', 'ap-facts'), 'advanced-report-authorship');
  const add = (label: string, value: string) => facts.append(el('dt', '', label), el('dd', '', value));
  const label = recordedLabel(plan, vc.env);
  for (const item of detail.items) {
    if (item.assigneeSessionId) add(item.title, `${say('Assignee', vc.env.locale)}: ${label(item.assigneeSessionId)}`);
    if (item.delegation) {
      const b = item.delegation;
      add(item.title, `${label(b.coordinatorSessionId)} → ${label(b.childSessionId)} · ${say('Revision', vc.env.locale)}: ${b.boundRevision}–${b.validAtRevision}`);
    }
    for (const link of detail.links.filter(link => link.itemIds.includes(item.id))) add(item.title, `${say('Linked to ', vc.env.locale)}${label(link.sessionId, 'instrumental')}`);
    if (item.reporterSessionId) add(item.title, `${say('Reported', vc.env.locale)}: ${label(item.reporterSessionId)}`);
    const b = item.reportedBlocker;
    if (b?.state === 'reported') add(item.title, `${say('Details', vc.env.locale)}: ${label(b.reporterSessionId)} · ${b.mode} · ${label(b.attributedSessionId)}`);
  }
  for (const report of detail.contributions) add(say('Reported', vc.env.locale), `${label(report.reporterSessionId)} · ${report.mode} · ${label(report.attributedSessionId)} · ${report.itemIds.join(', ')} · ${report.revision}${report.reportedAt ? ` · ${absoluteTime(report.reportedAt, vc.env.locale)}` : ''}`);
  body.append(facts);
  return body;
}

export const FAILURE_COPY: Record<ReadFailure['kind'], { title: string; body: string }> = {
  'not-approved': { title: 'Progress needs permission', body: 'Allow this extension in Settings → Extensions to show agent progress.' },
  paused: { title: 'Progress is paused', body: 'This extension is paused in Settings → Extensions.' },
  disconnected: { title: 'Lost connection to OpenChamber', body: 'Progress will update again when the connection returns.' },
  unavailable: { title: 'Progress is not responding', body: 'Try again in a moment.' },
  busy: { title: 'Progress is busy', body: 'Try again shortly.' },
  damaged: { title: 'Progress data is damaged', body: 'Nothing was reset; follow the setup guide to recover it.' },
  incompatible: { title: 'Progress data needs an update', body: 'Update Agent Progress in OpenChamber.' },
  invalid: { title: 'Progress could not be read', body: 'The progress service sent a reply this view could not use.' },
  'not-found': { title: 'That plan is no longer available', body: 'Choose another plan.' },
  'setup-lost': { title: 'Progress setup can’t be read right now', body: 'Check Setup; nothing was changed or deleted.' },
  'setup-refused': { title: 'Progress couldn’t verify this setup', body: 'Open Settings → Setup to see what needs attention.' },
};
const FAILURES: Record<InterfaceLanguage, typeof FAILURE_COPY> = {
  en: FAILURE_COPY,
  ru: {
    'not-approved': { title: 'Прогрессу нужно разрешение', body: 'Разрешите это расширение в Settings → Extensions, чтобы показать прогресс агентов.' },
    paused: { title: 'Прогресс приостановлен', body: 'Это расширение приостановлено в Settings → Extensions.' },
    disconnected: { title: 'Соединение с OpenChamber потеряно', body: 'Прогресс снова начнёт обновляться после восстановления соединения.' },
    unavailable: { title: 'Прогресс не отвечает', body: 'Повторите попытку чуть позже.' },
    busy: { title: 'Прогресс занят', body: 'Повторите попытку чуть позже.' },
    damaged: { title: 'Данные прогресса повреждены', body: 'Ничего не сброшено; следуйте руководству по восстановлению.' },
    incompatible: { title: 'Данные прогресса требуют обновления', body: 'Обновите Agent Progress в OpenChamber.' },
    invalid: { title: 'Не удалось прочитать прогресс', body: 'Сервис прогресса прислал ответ, который это представление не смогло использовать.' },
    'not-found': { title: 'Этот план больше недоступен', body: 'Выберите другой план.' },
    'setup-lost': { title: 'Сейчас не удаётся прочитать настройки прогресса', body: 'Проверьте настройку; ничего не изменено и не удалено.' },
    'setup-refused': { title: 'Не удалось проверить настройку прогресса', body: 'Откройте «Настройки» → «Настройка», чтобы узнать причину.' },
  },
  'zh-CN': {
    'not-approved': { title: '进度需要权限', body: '请在设置 → 扩展中允许此扩展，以显示智能体进度。' },
    paused: { title: '进度已暂停', body: '此扩展已在设置 → 扩展中暂停。' },
    disconnected: { title: '与 OpenChamber 的连接已断开', body: '连接恢复后进度会再次更新。' },
    unavailable: { title: '进度未响应', body: '请稍后重试。' },
    busy: { title: '进度正忙', body: '请稍后重试。' },
    damaged: { title: '进度数据已损坏', body: '未重置任何内容，请按照设置指南恢复。' },
    incompatible: { title: '进度数据需要更新', body: '请在 OpenChamber 中更新 Agent Progress。' },
    invalid: { title: '无法读取进度', body: '进度服务返回了此视图无法使用的响应。' },
    'not-found': { title: '该计划已不再可用', body: '请选择其他计划。' },
    'setup-lost': { title: '暂时无法读取进度设置', body: '请检查设置，未更改或删除任何内容。' },
    'setup-refused': { title: '无法验证进度设置', body: '请打开「设置」→「初始设置」查看原因。' },
  },
};
export const failureCopy = (kind: ReadFailure['kind'], locale: InterfaceLanguage = 'en') => FAILURES[locale][kind];

export function loadingBlock(locale: InterfaceLanguage = 'en') {
  const slot = testid(el('div', 'ap-row'), 'state-loading');
  slot.setAttribute('role', 'status');
  mountSpinner(slot, { label: say('Loading progress', locale) });
  return slot;
}

/**
 * Owning section heading of a recovered read (docs/ui/shared.md Repainting): the board's list heading, the
 * read plan's title, Work Status's featured plan, else the empty or unscoped state.
 */
export const recoveredHeading = (root: HTMLElement) => root.querySelector<HTMLElement>('[data-testid="plan-list-heading"], [data-testid="plan-title"], [data-testid="status-plan-title"], [data-testid="empty-state"], [data-testid="unscoped-state"], [data-testid="setup-needed"], [data-testid="setup-status-heading"]');
/** Try again on a failed or stale read: the banner leaves on success, so focus goes to the owning heading once. */
/** The outcome a successful Try again announces where focus lands ("Progress loaded again", or Setup). */
export const recoveredNotice = (vc: { env?: Pick<Env, 'locale'> }, locale: InterfaceLanguage = 'en') => (h: HTMLElement, currentLocale: InterfaceLanguage = (vc.env?.locale as InterfaceLanguage | undefined) ?? locale) =>
  // A service that answers but is not set up recovers into its setup state, not into progress.
  say(/^setup-/.test(h.dataset.testid ?? '') ? 'Setup is needed' : 'Progress loaded again', currentLocale);
/** The device-store retry's outcome: saved choices, not progress, came back. */
export const deviceRecoveredNotice = (vc: { env?: Pick<Env, 'locale'> }) => (_h: HTMLElement, currentLocale: InterfaceLanguage = (vc.env?.locale as InterfaceLanguage | undefined) ?? 'en') =>
  say('Choices on this device are available again', currentLocale);
/** Setup's one heading: its status, or the step card that takes the screen. */
export const setupHeading = (root: HTMLElement) => root.querySelector<HTMLElement>('[data-testid="setup-migration-heading"]') ?? root.querySelector<HTMLElement>('[data-testid="setup-status-heading"]');
export const setupRecovery: Handoff = { heading: setupHeading,
  notice: (_h, locale = 'en') => say('Setup status is available again', locale) };
/** Where a recovered list read leaves focus, whether Try again or an ordinary refresh brought it back. */
export const readRecovery: Handoff = { heading: recoveredHeading, notice: recoveredNotice({}) };
/** Where a recovered part of a plan leaves focus: the plan's title. */
export const partRecovery: Handoff = { heading: root => root.querySelector<HTMLElement>('[data-testid="plan-title"]') ?? recoveredHeading(root), notice: recoveredNotice({}) };
/** `recovered` for a part that is read again: focus rests on its line `loading` and goes on once that line is gone. */
export const readAgain = (loading: string, recovered: Handoff = partRecovery): Handoff => {
  const line = (root: HTMLElement) => root.querySelector<HTMLElement>(`[data-testid="${loading}"]`);
  return { ...recovered, waiting: line, heading: root => line(root) ? null : recovered.heading!(root) };
};
export const retryRead = (vc: { handoff: (h: { heading: (root: HTMLElement) => HTMLElement | null; notice: (heading: HTMLElement, locale?: InterfaceLanguage) => string }) => void; retry: () => void; env?: Pick<Env, 'locale'> }, locale: InterfaceLanguage = 'en') => () => {
  vc.handoff({ heading: recoveredHeading, notice: recoveredNotice(vc, locale) });
  vc.retry();
};

/** The rail has no Settings gear: it reaches Setup through More → Settings. */
const RAIL_SETUP_REFUSED: Record<InterfaceLanguage, string> = {
  en: 'Open More → Settings → Setup to see what needs attention.',
  ru: 'Откройте «Ещё» → «Настройки» → «Настройка», чтобы узнать причину.',
  'zh-CN': '请打开「更多」→「设置」→「初始设置」查看原因。',
};
export function failureBlock(failure: ReadFailure, onRetry?: () => void, locale: InterfaceLanguage = 'en', rail = false) {
  const slot = testid(el('div'), `state-${failure.kind}`);
  slot.setAttribute('role', 'alert');
  const copy = failureCopy(failure.kind, locale);
  const body = rail && failure.kind === 'setup-refused' ? RAIL_SETUP_REFUSED[locale] : copy.body;
  mountBanner(slot, { tone: failure.kind === 'disconnected' || failure.kind === 'paused' || failure.kind === 'busy' ? 'warning' : 'error', title: copy.title, body, action: onRetry ? { label: say('Try again', locale), onClick: onRetry } : undefined });
  return recovers(slot, readRecovery);
}

/** Last good data stays visible, plainly marked as not current. */
export function staleBlock(failure: ReadFailure, lastGoodAt: number, locale: InterfaceLanguage, onRetry: () => void) {
  const slot = testid(el('div'), 'stale-banner');
  slot.setAttribute('role', 'status');
  mountBanner(slot, { tone: 'warning', title: say('Showing progress from {time}', locale, { time: clockTime(lastGoodAt, locale) }), body: say('{failure}. This may be out of date.', locale, { failure: failureCopy(failure.kind, locale).title }), action: { label: say('Try again', locale), onClick: onRetry } });
  return recovers(slot, readRecovery);
}

/** Authoritative empty or unscoped state; compact for Work Status, centered kit empty elsewhere. */
export function emptyBlock(id: string, title: string, body: string, compact = false, action?: { label: string; onClick: () => void }) {
  const box = testid(el('div', compact ? 'ap-section' : 'ap-empty'), id);
  box.setAttribute('role', 'status');
  box.tabIndex = -1; // a recovered read's owning section when no plan is shown (docs/ui/shared.md Repainting)
  box.dataset.handoffName = title;
  if (compact) {
    box.append(el('p', '', title), el('p', 'ap-note', body));
    if (action) button(box, `${id}-action`, action.label, action.onClick, id === 'setup-needed' ? 'default' : 'ghost');
  } else {
    mountEmpty(box, { title, body, action });
    // The SDK's centered action carries no hook of its own; give it the one the compact form uses.
    box.querySelector('.oc-sdk-empty-action:not([hidden])')?.setAttribute('data-testid', `${id}-action`);
  }
  return box;
}

export const failureFacts = (failure: ReadFailure | null, locale: InterfaceLanguage = 'en'): [string, string][] => (failure ? [[say('Last refresh error', locale), `${failure.code}: ${failureCopy(failure.kind, locale).title}`]] : []);
