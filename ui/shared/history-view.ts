// Who reported what, and when: report wording, plan activity and the list of revisions.
import type { HistoryMapLink } from './history-map-reading.ts';
import { lifecycleLabel, type DigestEvents, type ReadingState, type HistoryEntry, type PlanActivityView, type PlanView } from './model.ts';
import { revisionCountText, scopeChart } from './scope-chart.ts';
import type { Handoff, Loadable } from './view-context.ts';
import type { InterfaceLanguage } from './i18n.ts';
import type { SessionLabel } from './live.ts';
import { cancelCopy } from './plan-user-cancel.ts';
import { age, button, el, recordedLabel, testid, type Env } from './components.ts';
import { recovers } from './focus-handoff.ts';
import { loadingBlock, partRecovery, partState } from './notices.ts';
import { copyTemplate, say, type CopyKey } from './view-copy.ts';

function revisionNumber(n: number, locale: InterfaceLanguage) {
  return el('span', 'ap-history-rev', say('Revision {n}', locale, { n: String(n) }));
}
function revisionTime(iso: string, env: Env, absolute = false) {
  const time = age(iso, env);
  if (absolute) { delete time.dataset.age; time.textContent = time.title; }
  return time;
}
function userCancellation(locale: InterfaceLanguage) { return el('span', 'ap-muted', cancelCopy(locale).history); }
export type ReportParts = (string | HTMLElement)[];
export const reportName = (name: string) => el('bdi', 'ap-report-name', name);
/** Place name nodes in translated order; their literal text stays in textContent. */
export const reportParts = (key: CopyKey, locale: InterfaceLanguage, values: Record<string, ReportParts>): ReportParts =>
  copyTemplate(key, locale).split(/\{(\w+)\}/g).flatMap((part, index) => index % 2 ? values[part]! : part ? [part] : []);

/** The task rail's short report value: the reporting session, or "<reporter>, relayed for <credited session>" for a parent relay. Activity rows and blocker-detail lines use `shortReportPhrase` instead. */
export function railReport(mode: string, reporter: string, attributed: string, label: SessionLabel, locale: InterfaceLanguage) {
  const name = reportName(label(reporter));
  return mode === 'parent-relay' ? reportParts('{reporter}, relayed for {attributed}', locale,
    { reporter: [name], attributed: [reportName(label(attributed, 'accusative'))] }) : [name];
}
/** The short reporter phrase of a blocker-detail line and an Activity row: "via <reporter> for <credited session>" for a parent relay, "from <reporter>" otherwise. */
export function shortReportPhrase(mode: string, reporter: string, attributed: string, label: SessionLabel, locale: InterfaceLanguage) {
  const relay = mode === 'parent-relay';
  return reportParts(relay ? 'via {reporter} for {attributed}' : 'from {reporter}', locale, {
    reporter: [reportName(label(reporter, relay ? 'accusative' : 'genitive'))], attributed: relay ? [reportName(label(attributed, 'accusative'))] : [],
  });
}
export function reportPhrase(mode: string, reporter: string, attributed: string, label: SessionLabel, locale: InterfaceLanguage) {
  const relay = mode === 'parent-relay';
  return reportParts(relay ? 'reported by {reporter} for {attributed}' : 'reported directly by {reporter}', locale, {
    reporter: [reportName(label(reporter, relay ? 'instrumental' : 'genitive'))], attributed: relay ? [reportName(label(attributed, 'accusative'))] : [],
  });
}

const ACTIVITY_EN = {
  title: 'Activity', older: 'Older updates', newer: 'Newer updates', coordinator: 'Coordinator', child: 'Sub-agent',
  loading: 'Loading activity…', failed: 'Activity is unavailable.', noIds: 'No task IDs reported',
  unavailable: 'Report details unavailable', newReports: 'New updates are available. Close and reopen Activity to see them.',
  showIds: 'Show task IDs', taskIds: (ids: string) => `Task IDs: ${ids}`, range: (newest: number, oldest: number) => `Showing updates ${oldest}–${newest}`,
};
const ACTIVITY_COPY: Record<InterfaceLanguage, typeof ACTIVITY_EN> = {
  en: ACTIVITY_EN,
  ru: {
    title: 'Активность', older: 'Более ранние обновления', newer: 'Более поздние обновления', coordinator: 'Координатор', child: 'Субагент',
    loading: 'Загрузка обновлений…', failed: 'Не удалось загрузить обновления.', noIds: 'Идентификаторы задач не указаны',
    unavailable: 'Сведения об отчёте недоступны', newReports: 'Есть новые обновления. Закройте и снова откройте раздел «Активность», чтобы увидеть их.',
    showIds: 'Показать идентификаторы задач', taskIds: ids => `Идентификаторы задач: ${ids}`, range: (newest, oldest) => `Показаны обновления ${oldest}–${newest}`,
  },
  'zh-CN': {
    title: '活动', older: '较早的更新', newer: '较新的更新', coordinator: '协调者', child: '子代理',
    loading: '正在加载活动…', failed: '无法加载活动。', noIds: '未报告任务 ID',
    unavailable: '报告详情不可用', newReports: '有新的更新。请关闭并重新打开“活动”查看。',
    showIds: '显示任务 ID', taskIds: ids => `任务 ID：${ids}`, range: (newest, oldest) => `显示第 ${oldest}–${newest} 次更新`,
  },
};

/**
 * Plans whose Activity rows show their task IDs. A choice of this visit only: nothing stores it, a
 * closed section forgets it, and it survives repaints and a change of language while the section is open.
 */
const activityIds = new Set<string>();

/** Focus rests on the status line while the updates are read again, then goes to the section's own heading control. */
const ACTIVITY_RECOVERY: Handoff = {
  ...partRecovery,
  waiting: root => root.querySelector<HTMLElement>('[data-testid="activity-status"][data-loading="true"]'),
  heading: root => root.querySelector('[data-testid="activity-status"][data-loading="true"]') ? null : root.querySelector<HTMLElement>('[data-testid="activity-toggle"]'),
};

export function planActivityBlock(plan: PlanView, view: PlanActivityView, env: Env) {
  const { locale } = env, t = ACTIVITY_COPY[locale], state = view.value;
  const expanded = state.state !== 'closed';
  if (!expanded) activityIds.delete(plan.key);
  const section = testid(el('section', 'ap-activity ap-section'), 'plan-activity');
  const heading = el('h3', 'ap-h');
  const toggle = testid(el('button', 'ap-activity-toggle', t.title), 'activity-toggle');
  toggle.type = 'button';
  toggle.setAttribute('aria-expanded', String(expanded));
  toggle.setAttribute('aria-controls', 'ap-activity-body');
  toggle.addEventListener('click', () => view.act(expanded ? 'close' : 'open'));
  heading.append(toggle);
  const body = el('div', 'ap-activity-body');
  body.id = 'ap-activity-body';
  body.hidden = !expanded;
  section.append(heading, body);
  if (!expanded) return section;

  const status = el('p', 'ap-note', state.state === 'loading' ? t.loading : state.state === 'failure' ? t.failed
    : t.range(state.through, state.rows.at(-1)!.revision));
  status.id = 'ap-activity-status';
  status.dataset.testid = 'activity-status';
  status.dataset.loading = String(state.state === 'loading');
  status.setAttribute('role', 'status');
  body.append(status);
  if (plan.revision > state.pin) body.append(el('p', 'ap-note', t.newReports));
  const controls = el('div', 'ap-activity-controls');
  const pageButton = (action: 'newer' | 'older', name: string, enabled: boolean) => {
    const b = testid(el('button', 'ap-activity-button', name), `activity-${action}`);
    b.type = 'button';
    b.setAttribute('aria-disabled', String(!enabled));
    b.setAttribute('aria-describedby', status.id);
    // Keep keyboard focus at the same control as its page is replaced, including
    // at the first/last page where the control becomes unavailable.
    b.addEventListener('click', () => { if (enabled) view.act(action); });
    controls.append(b);
  };
  pageButton('newer', t.newer, state.state === 'ready' && state.through < state.pin);
  pageButton('older', t.older, state.state === 'ready' && state.nextThrough !== null);
  if (state.state === 'failure') {
    const retry = testid(el('button', 'ap-activity-button', say('Try again', locale)), 'activity-retry');
    retry.type = 'button';
    retry.addEventListener('click', () => view.act('retry'));
    controls.append(recovers(retry, ACTIVITY_RECOVERY));
  }
  body.append(controls);
  if (state.state === 'ready') {
    const rows = el('ul', 'ap-history');
    const label = recordedLabel(plan, env);
    const fill = () => {
      const ids = activityIds.has(plan.key);
      rows.replaceChildren();
      for (const row of state.rows) {
        const li = testid(el('li', 'ap-history-row'), `activity-revision-${row.revision}`);
        li.append(revisionNumber(row.revision, locale), revisionTime(row.reportedAt, env, true));
        if (row.kind === 'user') li.append(userCancellation(locale));
        else if (row.kind === 'unavailable') li.append(el('span', 'ap-muted', t.unavailable));
        else {
          const who = row.reporterSessionId === plan.ownerSessionId ? t.coordinator : t.child;
          const phrase = el('span', 'ap-activity-report');
          phrase.append(`${who} · `, ...shortReportPhrase(row.mode, row.reporterSessionId, row.attributedSessionId, label, locale));
          li.append(phrase);
          // Identifiers stay out of the row (and out of the page) until the section's one control shows them.
          if (ids) li.append(el('span', 'ap-activity-report ap-muted', row.itemIds.length ? t.taskIds(row.itemIds.join(', ')) : t.noIds));
        }
        rows.append(li);
      }
    };
    const idsToggle = testid(el('button', 'ap-activity-button', t.showIds), 'activity-task-ids');
    idsToggle.type = 'button';
    idsToggle.setAttribute('aria-pressed', String(activityIds.has(plan.key)));
    idsToggle.addEventListener('click', () => {
      if (activityIds.delete(plan.key)) idsToggle.setAttribute('aria-pressed', 'false');
      else { activityIds.add(plan.key); idsToggle.setAttribute('aria-pressed', 'true'); }
      fill();
    });
    controls.append(idsToggle);
    fill();
    body.append(rows);
  }
  return section;
}

export function historyBlock(plan: PlanView, value: Loadable<{ entries: HistoryEntry[]; gap?: boolean; truncated: boolean }> | null, env: Env, retry?: () => void,
  point?: { mapLink?: HistoryMapLink; inspect: (rev: number) => void; describe: (events: DigestEvents) => string; selected?: ReadingState['revisionDetail'] }) {
  const section = testid(el('section', 'ap-section'), `history-${plan.id}`);
  section.append(el('h3', 'ap-h', say('Revisions', env.locale)));
  if (!value || value.state !== 'ready') { section.append(partState('history-loading', say('history', env.locale), value, retry, env.locale)); return section; }
  const ul = el('ul', 'ap-history');
  const entries = value.value.entries;
  const labels = {
    en: ['Recorded revisions are missing in this interval.', 'Inspect revision', 'Change details unavailable', 'No task changes recorded', 'Partial change details', 'Initial revision. No earlier report to compare.', 'Earlier revision unavailable for comparison.'],
    ru: ['В интервале отсутствуют некоторые ревизии.', 'Посмотреть ревизию', 'Данные об изменениях недоступны', 'Изменения задач не зафиксированы', 'Неполные данные об изменениях', 'Первая ревизия. Предыдущего отчёта для сравнения нет.', 'Предыдущая ревизия недоступна для сравнения.'],
    'zh-CN': ['此区间缺少部分修订记录。', '查看修订', '变更详情不可用', '没有记录到任务变更', '变更详情不完整', '这是首次修订，没有更早的报告可供比较。', '无法获取较早的修订以进行比较。'],
  }[env.locale];
  if (value.value.gap) section.append(el('p', 'ap-note', labels[0]));
  const chart = scopeChart(entries, env.locale, point?.inspect);
  if (chart) section.append(chart);
  const kind = (i: number) => say(entries[i].revision === 1 ? 'plan reported' : i === 0 || entries[i-1].revision + 1 !== entries[i].revision ? 'progress update' : entries[i].structuralRevision !== entries[i - 1].structuralRevision ? 'tasks revised' : entries[i].lifecycle !== entries[i - 1].lifecycle ? 'outcome reported' : 'progress update', env.locale);
  for (let i = entries.length - 1; i >= 0; i--) {
    const e = entries[i];
    const li = testid(el('li', 'ap-history-row'), `revision-${e.revision}`);
    li.append(revisionNumber(e.revision, env.locale), e.actor === 'user' ? userCancellation(env.locale) : el('span', 'ap-muted', kind(i)));
    if (e.lifecycle !== 'active' && e.actor !== 'user') li.append(el('span', 'ap-muted', lifecycleLabel(e.lifecycle, env.locale)));
    const counts = revisionCountText(entries, i, env.locale);
    const shown = counts.visible ? testid(el('span', 'ap-muted ap-history-counts', counts.visible), `revision-row-counts-${e.revision}`) : null;
    // A short change reads beside the revision; the full totals follow the time and wrap beneath it.
    if (shown && counts.mode === 'changed') li.append(shown);
    li.append(revisionTime(e.reportedAt, env));
    if (shown && counts.mode === 'full') li.append(shown);
    // A row that shows only its change, or nothing, still states both totals to assistive technology.
    if (counts.mode === 'changed' || counts.mode === 'unchanged') li.append(testid(el('span', 'ap-sr', counts.full), `revision-row-totals-${e.revision}`));
    if (point && e.counts) {
      button(li, 'inspect-revision-' + e.revision, labels[1] + ' ' + e.revision, () => point.inspect(e.revision), 'ghost');
      if (point.selected?.revision === e.revision) {
        const result = point.selected.result;
        const box = el('div', 'ap-note');
        if (result === 'loading') box.append(loadingBlock(env.locale));
        else if (result === 'unavailable' || result.availability === 'target-unavailable') box.textContent = labels[2];
        else if (result.availability === 'initial') box.textContent = labels[5];
        else if (result.availability === 'baseline-unavailable') box.textContent = labels[6];
        else {
          if (!result.complete || result.details.truncated) box.append(labels[4]);
          if (result.complete && !result.tasks.length) box.append(labels[3]);
          for (const task of result.tasks) {
            const row = el('p', '', task.title + ' · ' + point.describe(task.occurrences));
            const reference = task.references.find(ref => ref.to === e.revision);
            if (reference) point.mapLink?.(row, 'revision', task.id, e.revision, reference);
            box.append(row);
          }
        }
        li.append(box);
      }
    }
    ul.append(li);
  }
  section.append(ul);
  if (value.value.truncated) section.append(el('p', 'ap-note', say('Only the first {n} revisions are shown.', env.locale, { n: entries.length })));
  return section;
}
