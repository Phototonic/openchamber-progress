// Read-only proof projection over this frame's accepted picture and EXISTING run visit, and its words.
// No retained attribution, requests, roster caps, task-execution inference or layout inputs.
import type { RunRequest } from '../../shared/subagent-runs.ts';
import type { AssignmentBindingView, ContributionView } from './model.ts';
import type { MapSnapshot } from './dependency-map.ts';
import { currentFor, type Census } from './census.ts';
import type { RunsPanel } from './runs.ts';
import { latestChildRuns, runActivity } from './subagents.ts';
import { mapNumber } from './dependency-map-copy.ts';
import type { InterfaceLanguage } from './i18n.ts';
import type { SessionLabel } from './live.ts';

export interface MapTaskAttribution {
  /** Adapter-validated provenance, rechecked against the displayed revision/owner/assignee. */
  readonly assignment: Readonly<AssignmentBindingView> | null;
  readonly recordedAssignee: string | null;
  /** Explicit task links, never inferred assignments (including a link matching the assignee). */
  readonly links: readonly string[];
  readonly reporter: string | null;
  readonly reports: readonly Readonly<ContributionView>[];
  readonly assignmentReason: 'verified' | 'provenance-unavailable' | 'no-assignee-recorded';
  /** Means ONLY the assigned session is running, never that this task is executing. */
  readonly live: { readonly proven: true; readonly runId: string; readonly kind: 'active' | 'waiting' }
    | { readonly proven: false; readonly reason: 'no-verified-assignment' | 'picture-not-current' | 'run-scope-unavailable' | 'latest-child-not-proven' | 'session-not-running' };
}
export interface MapAttributionInput {
  snapshot: MapSnapshot;
  /** Exact claim of this surface's existing visit; rail root stays the selected session. */
  request: RunRequest;
  runs: RunsPanel | null;
  census: Census;
  liveSeq: number;
}

export function mapAttribution(v: MapAttributionInput): ReadonlyMap<string, MapTaskAttribution> {
  const result = new Map<string, MapTaskAttribution>(), picture = v.snapshot.picture;
  if (!picture) return result;
  const { plan, detail, snapshot } = picture.detail, q = v.request, read = v.runs?.read;
  const identity = snapshot?.identity;
  const verified = !!identity && identity.binding.verified && identity.binding.sourceId === plan.sourceId;
  const scope = verified && q.storeId === identity!.storeId && q.source === plan.sourceId && q.plan === plan.id
    && q.binding.verified && q.binding.sourceId === identity!.binding.sourceId && q.cleanupRev === (plan.cleanup?.revision ?? 0)
    && q.view === 'useful' && v.runs?.state === 'ready' && v.runs.failure === null && read?.availability === 'ready'
    && read.storeId === q.storeId && read.source === q.source && read.root === q.root && read.plan === q.plan
    && read.cleanupRev === q.cleanupRev && read.view === q.view && read.sourceBinding.verified === q.binding.verified
    && read.sourceBinding.sourceId === q.binding.sourceId;
  const rows = scope ? [...v.runs!.featured, ...v.runs!.more] : [];
  const latest = latestChildRuns(rows);
  const host = currentFor(v.census) && v.census.state === 'ready' && v.census.rootId === q.root
    ? new Map(v.census.rows.map(r => [r.id, r])) : new Map();
  for (const item of detail.items) {
    if (item.kind !== 'task') continue;
    const b = item.delegation;
    const assignment = verified && b && b.validAtRevision === plan.revision && b.boundRevision <= b.validAtRevision
      && b.coordinatorSessionId === plan.ownerSessionId && b.childSessionId === item.assigneeSessionId ? b : null;
    let live: MapTaskAttribution['live'];
    if (!assignment) live = { proven: false, reason: 'no-verified-assignment' };
    else if (!v.snapshot.current) live = { proven: false, reason: 'picture-not-current' };
    else if (!scope) live = { proven: false, reason: 'run-scope-unavailable' };
    else {
      const row = latest.get(assignment.childSessionId);
      if (!row || row.source !== plan.sourceId) live = { proven: false, reason: 'latest-child-not-proven' };
      else {
        const { ran, now } = runActivity(row, host.get(assignment.childSessionId) ?? null, v.runs!.baselines, v.liveSeq);
        const kind = now?.kind ?? ran.kind;
        live = kind === 'active' || kind === 'waiting' ? { proven: true, runId: row.id, kind } : { proven: false, reason: 'session-not-running' };
      }
    }
    result.set(item.id, {
      assignment, recordedAssignee: item.assigneeSessionId ?? null,
      links: detail.links.filter(l => l.itemIds.includes(item.id)).map(l => l.sessionId),
      reporter: item.reporterSessionId ?? null, reports: detail.contributions.filter(c => c.itemIds.includes(item.id)),
      assignmentReason: assignment ? 'verified' : item.assigneeSessionId ? 'provenance-unavailable' : 'no-assignee-recorded', live,
    });
  }
  return result;
}

/**
 * Map-only attribution words (stricter than the list): “Assigned to” needs the verified, revision-
 * current delegation; links and an unverified recorded assignee are named as such; a missing
 * projection is “unavailable”, never “unassigned”. Live words are about the assigned SESSION only
 * and appear only with proof on a current picture. Pure: no DOM, so the copy is checkable alone.
 */
export type MapAttributionKind = 'assigned' | 'recorded' | 'linked' | 'none' | 'unavailable';
export interface MapAttributionCopy {
  kind: MapAttributionKind;
  /** Compact card line, or null when the card shows nothing (no assignee/link, or unavailable). */
  card: string | null;
  /** The verified assigned session's label, which ends `card` (where the live mark sits). */
  session: string | null;
  /** Inspector Assignment value and its explanation. */
  assignment: string;
  assignmentNote: string | null;
  links: string[];
  reports: string[];
  /** Proven session activity on a current picture only. */
  live: { kind: 'active' | 'waiting'; text: string } | null;
  activity: string;
  activityNote: string | null;
}
export const LIVE_HEDGE = 'Session activity only: the assigned session is active in this view’s run records, which doesn’t show that it is working on this task.';
const ATTRIBUTION_EN = {
  unavailable: 'Unavailable in this view', unavailableNote: 'Assignment provenance couldn’t be checked for this picture. That doesn’t mean the task is unassigned.',
  notShown: 'Not shown', activityUnavailable: 'Session activity isn’t available in this view.',
  more: (n: string) => ` and ${n} more`, assigned: (name: string) => `Assigned to ${name}`,
  unverified: (name: string) => `Unverified assignee · ${name}`, linkedCard: (name: string, more: string) => `Linked to ${name}${more} · no verified delegation`,
  recorded: (name: string) => `Recorded assignee ${name} · delegation provenance unavailable`, noAssignee: 'No assignee recorded',
  verified: (r: number) => `Verified delegation, current for revision ${r}.`,
  unverifiedNote: 'No verified delegation is recorded for this revision, so the map doesn’t say Assigned. That doesn’t mean the task is unassigned.',
  linksNote: 'Only session links name this task. A link is not an assignment.', linked: (name: string) => `Linked to ${name}`, unverifiedLink: (name: string) => `Linked to ${name} · no verified delegation`,
  relay: (reporter: string, attributed: string) => `Reported by ${reporter} for ${attributed}`, direct: (reporter: string) => `Reported directly by ${reporter}`,
  reports: (text: string, n: string) => `${text} · ${n} reports`, lastReporter: (name: string) => `Last reported by ${name} · report mode unavailable`,
  active: 'Assigned session active now', waiting: 'Assigned session waiting for input now', hedge: LIVE_HEDGE,
  historical: (r: number) => `Hidden while the map shows revision ${r} as last reported.`,
  assignmentOnly: 'Shown only for a verified assignment.', runsUnavailable: 'This view’s run records aren’t available.', latestUnproven: 'This view’s run records don’t confirm the assigned session’s latest run.', inactive: 'The assigned session’s latest recorded run isn’t active now.',
};
const ATTRIBUTION_RU: typeof ATTRIBUTION_EN = {
  unavailable: 'Недоступно в этом представлении', unavailableNote: 'Происхождение назначения для этой картины проверить не удалось. Это не означает, что задача никому не назначена.',
  notShown: 'Не показано', activityUnavailable: 'Активность сессии недоступна в этом представлении.',
  more: n => ` и ещё ${n}`, assigned: name => `Назначено: ${name}`,
  unverified: name => `Непроверенный исполнитель · ${name}`, linkedCard: (name, more) => `Связь с ${name}${more} · без подтверждённого делегирования`,
  recorded: name => `Записанный исполнитель ${name} · происхождение делегирования недоступно`, noAssignee: 'Исполнитель не записан',
  verified: r => `Подтверждённое делегирование, актуальное для редакции ${r}.`,
  unverifiedNote: 'Для этой редакции не записано подтверждённое делегирование, поэтому карта не говорит «Назначено». Это не означает, что задача никому не назначена.',
  linksNote: 'Задачу называют только связи с сессиями. Связь — не назначение.', linked: name => `Связь с ${name}`, unverifiedLink: name => `Связь с ${name} · без подтверждённого делегирования`,
  relay: (reporter, attributed) => `Сообщено из ${reporter} от имени ${attributed}`, direct: reporter => `Сообщено напрямую из ${reporter}`,
  reports: (text, n) => `${text} · отчётов: ${n}`, lastReporter: name => `Последний отчёт из ${name} · режим отчёта недоступен`,
  active: 'Назначенная сессия сейчас активна', waiting: 'Назначенная сессия сейчас ожидает ввода', hedge: 'Только активность сессии: назначенная сессия активна по записям запусков этого представления. Это не показывает, что она работает над этой задачей.',
  historical: r => `Скрыто, пока карта показывает редакцию ${r} по последнему отчёту.`,
  assignmentOnly: 'Показано только при подтверждённом назначении.', runsUnavailable: 'Записи запусков этого представления недоступны.', latestUnproven: 'Записи запусков этого представления не подтверждают последний запуск назначенной сессии.', inactive: 'Последний записанный запуск назначенной сессии сейчас не активен.',
};
const ATTRIBUTION_ZH: typeof ATTRIBUTION_EN = {
  unavailable: '此视图中不可用', unavailableNote: '无法核验此依赖图的分配来源。这不表示任务未分配。',
  notShown: '未显示', activityUnavailable: '此视图中无法获取会话活动。',
  more: n => `，另有 ${n} 个`, assigned: name => `已分配给 ${name}`,
  unverified: name => `未验证的受派人 · ${name}`, linkedCard: (name, more) => `关联至 ${name}${more} · 无已验证的委派`,
  recorded: name => `已记录的受派人 ${name} · 委派来源不可用`, noAssignee: '未记录受派人',
  verified: r => `已验证的委派，适用于修订 ${r}。`,
  unverifiedNote: '此修订没有已记录的已验证委派，因此依赖图不称为已分配。这不表示任务未分配。',
  linksNote: '只有会话链接提及此任务。链接不等于分配。', linked: name => `关联至 ${name}`, unverifiedLink: name => `关联至 ${name} · 无已验证的委派`,
  relay: (reporter, attributed) => `${reporter} 代 ${attributed} 报告`, direct: reporter => `${reporter} 直接报告`,
  reports: (text, n) => `${text} · ${n} 条报告`, lastReporter: name => `最近由 ${name} 报告 · 报告方式不可用`,
  active: '受派会话当前活跃', waiting: '受派会话当前等待输入', hedge: '仅表示会话活动：此视图的运行记录显示受派会话活跃，但不能证明它正在处理此任务。',
  historical: r => `依赖图显示上次报告的修订 ${r} 时隐藏。`,
  assignmentOnly: '仅对已验证的分配显示。', runsUnavailable: '此视图的运行记录不可用。', latestUnproven: '此视图的运行记录未确认受派会话的最新运行。', inactive: '受派会话最近记录的运行当前并不活跃。',
};
const ATTRIBUTION: Record<InterfaceLanguage, typeof ATTRIBUTION_EN> = { en: ATTRIBUTION_EN, ru: ATTRIBUTION_RU, 'zh-CN': ATTRIBUTION_ZH };
export function attributionCopy(a: MapTaskAttribution | undefined, current: boolean, revision: number, label: SessionLabel, language: InterfaceLanguage = 'en'): MapAttributionCopy {
  const c = ATTRIBUTION[language];
  if (!a) return {
    kind: 'unavailable', card: null, session: null, assignment: c.unavailable,
    assignmentNote: c.unavailableNote,
    links: [], reports: [], live: null, activity: c.notShown, activityNote: c.activityUnavailable,
  };
  const verified = a.assignment;
  const kind: MapAttributionKind = verified ? 'assigned' : a.recordedAssignee ? 'recorded' : a.links.length ? 'linked' : 'none';
  const more = (n: number) => n > 1 ? c.more(mapNumber(n - 1, language)) : '';
  const card = kind === 'assigned' ? c.assigned(label(verified!.childSessionId))
    // Qualifier first: a truncated card line must still never read as a verified assignment.
    : kind === 'recorded' ? c.unverified(label(a.recordedAssignee!))
    : kind === 'linked' ? c.linkedCard(label(a.links[0], 'instrumental'), more(a.links.length)) : null;
  const assignment = kind === 'assigned' ? c.assigned(label(verified!.childSessionId))
    : kind === 'recorded' ? c.recorded(label(a.recordedAssignee!)) : c.noAssignee;
  const assignmentNote = kind === 'assigned' ? c.verified(verified!.validAtRevision)
    : kind === 'recorded' ? c.unverifiedNote : kind === 'linked' ? c.linksNote : null;
  const links = a.links.map(id => verified && id === verified.childSessionId ? c.linked(label(id, 'instrumental')) : c.unverifiedLink(label(id, 'instrumental')));
  // One line per distinct reporting identity (mode, reporter, attributed session); repeats by the
  // same identity are counted. Grouping uses session IDs, never display text: two sessions with the
  // same title or a colliding short-ID fallback stay separate lines.
  const lines = new Map<string, { text: string; n: number }>();
  for (const r of a.reports) {
    const relay = r.mode === 'parent-relay';
    const key = JSON.stringify([relay ? 'relay' : 'direct', r.reporterSessionId, relay ? r.attributedSessionId : null]);
    const reporter = label(r.reporterSessionId, 'genitive');
    const text = relay ? c.relay(reporter, label(r.attributedSessionId, 'genitive')) : c.direct(reporter);
    const line = lines.get(key); if (line) line.n++; else lines.set(key, { text, n: 1 });
  }
  const reports = [...lines.values()].map(({ text, n }) => n > 1 ? c.reports(text, mapNumber(n, language)) : text);
  if (!reports.length && a.reporter) reports.push(c.lastReporter(label(a.reporter, 'genitive')));
  const proven = a.live.proven && current && !!verified ? a.live : null;
  const live = proven ? proven.kind === 'active'
    ? { kind: 'active' as const, text: c.active }
    : { kind: 'waiting' as const, text: c.waiting } : null;
  const reason = a.live.proven ? 'picture-not-current' : a.live.reason;
  const activityNote = live ? c.hedge : !current || reason === 'picture-not-current' ? c.historical(revision)
    : reason === 'no-verified-assignment' ? c.assignmentOnly
    : reason === 'run-scope-unavailable' ? c.runsUnavailable
    : reason === 'latest-child-not-proven' ? c.latestUnproven : c.inactive;
  return { kind, card, session: verified ? label(verified.childSessionId) : null, assignment, assignmentNote, links, reports, live, activity: live ? live.text : c.notShown, activityNote };
}
