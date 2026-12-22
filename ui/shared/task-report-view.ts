import type { HistoryMapLink } from './history-map-reading.ts';
import type { ReadingView } from './view-context.ts';
import type { InterfaceLanguage } from './i18n.ts';
import { statusLabel, type PlanDetail, type TaskReportWindow } from './model.ts';
import { el, testid } from './components.ts';
import { recovers } from './focus-handoff.ts';
import { readAgain } from './notices.ts';
import { reportPhrase } from './history-view.ts';
import { absoluteTime } from './format.ts';
import type { SessionLabel } from './live.ts';

/** Older and Latest reports replace the window they stand in: the same control, else the retry, else the task picker follows. */
const PAGED = readAgain('task-history-loading', { heading: root => root.querySelector<HTMLElement>('[data-testid="task-history-retry"]') ?? root.querySelector<HTMLElement>('[data-testid="task-history-select"]') });

type TaskLoader = (item: string, current: () => boolean, cursor?: string) => Promise<TaskReportWindow>;

export function openTaskReport(reading: ReadingView, scope: string, item: string, load: TaskLoader, cursor?: string) {
  const claim = { scope, item, result: 'loading' as const, cursor };
  reading.set({ taskHistory: claim });
  const current = () => reading.current()?.taskHistory === claim;
  void load(item, current, cursor).then(result => {
    if (current()) reading.set({ taskHistory: { ...claim, result } });
  }, () => {
    if (current()) reading.set({ taskHistory: { ...claim, result: 'unavailable' } });
  });
}

export function taskReportView(detail: PlanDetail, reading: ReadingView, scope: string, locale: InterfaceLanguage,
  sessionLabel: SessionLabel, load: TaskLoader, mapLink?: HistoryMapLink) {
  const words = {
    en: { title: 'Task report history', choose: 'Choose a task', loading: 'Loading…', failed: 'History unavailable', partial: 'Older history is unavailable', added: 'Added', reported: 'Reported', revision: (n: number) => `Revision ${n}`, empty: 'No task reports or changes recorded in this window', unknown: 'Some revisions have no reporter details. Reports naming this task may be missing.', retry: 'Retry', latest: 'Latest reports', older: 'Older reports' },
    ru: { title: 'История отчётов по задаче', choose: 'Выберите задачу', loading: 'Загрузка…', failed: 'История недоступна', partial: 'Более ранняя история недоступна', added: 'Добавлена', reported: 'Статус по отчёту', revision: (n: number) => `Ревизия ${n}`, empty: 'В этом интервале нет записанных отчётов или изменений задачи', unknown: 'Для некоторых версий нет сведений об авторе отчёта. Отчёты с упоминанием задачи могут отсутствовать.', retry: 'Повторить', latest: 'Последние отчёты', older: 'Более ранние отчёты' },
    'zh-CN': { title: '任务报告历史', choose: '选择任务', loading: '加载中…', failed: '历史记录不可用', partial: '更早的历史记录不可用', added: '已添加', reported: '报告状态', revision: (n: number) => `修订 ${n}`, empty: '此范围内没有记录任务报告或变更', unknown: '部分修订缺少报告者信息，可能遗漏提及此任务的报告。', retry: '重试', latest: '最新报告', older: '更早的报告' },
  }[locale];
  const section = el('section', 'ap-section ap-activity ap-task-history');
  section.dataset.testid = 'task-report-panel';
  const label = el('label', 'ap-h', words.title);
  const select = el('select');
  select.dataset.testid = 'task-history-select';
  select.append(new Option(words.choose, ''));
  for (const item of detail.items) if (item.kind === 'task') select.append(new Option(item.title, item.id));
  const saved = reading.taskHistory?.scope === scope ? reading.taskHistory : null;
  select.value = saved?.item ?? '';
  select.onchange = () => {
    if (select.value) openTaskReport(reading, scope, select.value, load);
    else reading.set({ taskHistory: null });
  };
  label.append(select);
  section.append(label);
  if (!saved) return section;
  const panel = el('div');
  panel.setAttribute('aria-live', 'polite');
  section.append(panel);
  const controls = el('div', 'ap-activity-controls');
  const action = (title: string, cursor?: string) => {
    const button = el('button', 'ap-activity-button', title);
    button.type = 'button';
    button.onclick = () => openTaskReport(reading, scope, saved.item, load, cursor);
    controls.append(button);
    return button;
  };
  const result = saved.result;
  if (typeof result === 'string') {
    if (result === 'loading') panel.append(testid(el('p', 'ap-note', words.loading), 'task-history-loading'));
    else {
      panel.append(el('p', 'ap-note', words.failed));
      recovers(testid(action(words.retry, saved.cursor), 'task-history-retry'), readAgain('task-history-loading'));
    }
  } else {
    const list = el('ul', 'ap-history');
    for (const row of result.rows) {
      const li = el('li', 'ap-task-report-row');
      const time = el('time', '', absoluteTime(row.reportedAt, locale));
      time.dateTime = row.reportedAt;
      const status = statusLabel(row.status, locale);
      let event = words.reported + ' · ' + status;
      if (row.added) event = words.added + ' · ' + status;
      else if (row.before && row.before !== row.status) event = statusLabel(row.before, locale) + ' → ' + status;
      li.append(el('strong', '', event));
      if (row.reason) li.append(el('span', '', row.reason));
      const meta = el('div', 'ap-task-report-meta');
      meta.append(el('span', 'ap-history-rev', words.revision(row.revision)), ' · ', time);
      if (row.report) meta.append(' · ', ...reportPhrase(row.report.mode, row.report.reporterSessionId, row.report.attributedSessionId, sessionLabel, locale));
      li.append(meta);
      if (row.status === 'blocked' || row.before === 'blocked') mapLink?.(li, 'report', saved.item, row.revision);
      list.append(li);
    }
    if (result.rows.length) panel.append(list);
    else if (!result.missingAttribution) panel.append(el('p', 'ap-note', words.empty));
    if (result.missingAttribution) panel.append(el('p', 'ap-note', words.unknown));
    if (result.nextCursor) recovers(testid(action(words.older, result.nextCursor), 'task-history-older'), PAGED);
    else if (!result.complete) panel.append(el('p', 'ap-note', words.partial + ' (r' + result.oldest + ')'));
  }
  if (saved.cursor && result !== 'loading') recovers(testid(action(words.latest), 'task-history-latest'), PAGED);
  panel.append(controls);
  return section;
}
