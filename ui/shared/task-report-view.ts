import type { ReadingView } from './app.ts';
import type { InterfaceLanguage } from './i18n.ts';
import { statusLabel, type PlanDetail, type TaskReportWindow } from './model.ts';
import { absoluteTime } from './format.ts';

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
  load: TaskLoader) {
  const words = {
    en: ['Task report history', 'Choose a task', 'Loading…', 'History unavailable', 'Older history is unavailable', 'Added', 'Reported by', 'on behalf of', 'No task reports in this window', 'Retry'],
    ru: ['История отчётов по задаче', 'Выберите задачу', 'Загрузка…', 'История недоступна', 'Более ранняя история недоступна', 'Добавлена', 'Автор отчёта', 'от имени', 'В этом интервале нет отчётов по задаче', 'Повторить'],
    'zh-CN': ['任务报告历史', '选择任务', '加载中…', '历史记录不可用', '更早的历史记录不可用', '已添加', '报告者', '代表', '此范围内没有任务报告', '重试'],
  }[locale];
  const section = document.createElement('section'); section.className = 'ap-section'; section.dataset.testid = 'task-report-panel';
  const label = document.createElement('label'); label.textContent = words[0];
  const select = document.createElement('select'); select.dataset.testid = 'task-history-select';
  select.append(new Option(words[1], ''));
  for (const item of detail.items) if (item.kind === 'task') select.append(new Option(item.title, item.id));
  const saved = reading.taskHistory?.scope === scope ? reading.taskHistory : null;
  select.value = saved?.item ?? '';
  const change = () => {
    const item = select.value;
    if (!item) { reading.set({ taskHistory: null }); return; }
    openTaskReport(reading, scope, item, load);
  };
  select.onchange = change; label.append(select); section.append(label);
  if (!saved) return section;
  const panel = document.createElement('div'); panel.setAttribute('aria-live', 'polite'); section.append(panel);
  const result = saved.result;
  if (typeof result === 'string') {
    panel.textContent = result === 'loading' ? words[2] : words[3];
    if (result === 'unavailable') {
      const retry = document.createElement('button'); retry.textContent = words[9]; retry.onclick = () => openTaskReport(reading, scope, saved.item, load, saved.cursor); panel.append(retry);
    }
    return section;
  }
  const list = document.createElement('ul');
  for (const row of result.rows) {
    const li = document.createElement('li');
    const facts = [`r${row.revision}`, absoluteTime(row.reportedAt, locale)];
    if (row.added) facts.push(words[5]);
    const status = statusLabel(row.status, locale);
    facts.push(row.before && row.before !== row.status ? `${statusLabel(row.before, locale)} → ${status}` : status);
    if (row.reason) facts.push(row.reason);
    if (row.report) facts.push(`${words[6]} ${row.report.reporterSessionId}` + (row.report.mode === 'parent-relay' ? ` ${words[7]} ${row.report.attributedSessionId}` : ''));
    li.textContent = facts.join(' · '); list.append(li);
  }
  if (!result.rows.length) panel.append(words[8]);
  panel.append(list);
  if (result.nextCursor) {
    const older = document.createElement('button'); older.type = 'button';
    older.textContent = { en: 'Older reports', ru: 'Более ранние отчёты', 'zh-CN': '更早的报告' }[locale];
    older.onclick = () => openTaskReport(reading, scope, saved.item, load, result.nextCursor!);
    panel.append(older);
  } else if (!result.complete) panel.append(`${words[4]} (r${result.oldest})`);
  if (saved.cursor) {
    const newest = document.createElement('button'); newest.type = 'button';
    newest.textContent = { en: 'Latest reports', ru: 'Последние отчёты', 'zh-CN': '最新报告' }[locale];
    newest.onclick = change; panel.append(newest);
  }
  return section;
}
