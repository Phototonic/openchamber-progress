// The Insights page: measurements of the closed plans the board shows, six at a time.
import { readPlanInsights } from '../shared/source.ts';
import type { ViewContext } from '../shared/view-context.ts';
import { button, el, testid } from '../shared/components.ts';
import { recovers } from '../shared/focus-handoff.ts';
import { loadingBlock, recoveredNotice } from '../shared/notices.ts';
import { elapsedText } from '../shared/format.ts';
import type { PlanView } from '../shared/model.ts';
import { derivedBoard, ownerOf, type Ui } from './board-state.ts';
import { TODAY_COPY } from './today-copy.ts';

export function showingInsights(vc: ViewContext<Ui>) {
  return !!vc.read && vc.health?.planInsights === 1 && vc.ui.insightsPage != null && !vc.ui.search;
}

type Insight = Awaited<ReturnType<typeof readPlanInsights>>;
let insightPage: { key: string; invalidate: () => void; rows?: (Insight | null)[] } | null = null;
let insightBatchPending = false;
export function retireInsights() { insightPage = null; }
export const insightLabels = {
  en: { title: 'Insights', plan: 'Plan', span: 'Reported span', blocked: 'Blocked task time', covered: 'Covered revisions only', coverage: 'Revision coverage', unknown: 'Unknown', previous: 'Previous', next: 'Next', empty: 'No closed plans in this view.', partial: 'Only the loaded plans are shown.', zero: '0 min', failed: 'Couldn’t load measurements.', retry: 'Retry measurements' },
  ru: { title: 'Аналитика', plan: 'План', span: 'Длительность по отчётам', blocked: 'Время блокировки задач', covered: 'Только охваченные версии', coverage: 'Охваченные версии', unknown: 'Неизвестно', previous: 'Назад', next: 'Далее', empty: 'В этом списке нет закрытых планов.', partial: 'Показаны только загруженные планы.', zero: '0 мин', failed: 'Не удалось загрузить показатели.', retry: 'Повторить загрузку' },
  'zh-CN': { title: '分析', plan: '计划', span: '报告时长', blocked: '任务受阻时间', covered: '仅限已覆盖的修订', coverage: '修订覆盖范围', unknown: '未知', previous: '上一页', next: '下一页', empty: '此视图中没有已关闭的计划。', partial: '仅显示已加载的计划。', zero: '0 分钟', failed: '无法加载指标。', retry: '重新加载指标' },
};

/** `lead`: the library's header row around the heading and the way back, if it has one. `open`: shows a plan's History. `leave`: goes back to the plans. */
export function insightsPage(vc: ViewContext<Ui>, lead: (...parts: HTMLElement[]) => HTMLElement | null, open: (plan: PlanView) => void, leave: () => void) {
  const words = insightLabels[vc.env.locale], read = vc.read!;
  const plans = derivedBoard(vc).plans.filter(p => p.lifecycle !== 'active');
  const offset = Math.min(vc.ui.insightsPage ?? 0, Math.max(0, Math.floor((plans.length - 1) / 6) * 6));
  const page = plans.slice(offset, offset + 6);
  const requests = page.map(p => ({ storeId: read.storeId, binding: read.binding, source: p.sourceId, plan: p.id, through: p.revision, cleanupRev: p.cleanup?.revision ?? 0 }));
  const key = JSON.stringify([ownerOf(vc), requests, offset, vc.ui.archived, vc.ui.filters]);
  if (insightPage?.key !== key) insightPage = { key, invalidate: vc.invalidate };
  // The host cannot abort sent requests. Keep a single six-plan batch across visits and
  // let the latest visible page start its batch on the first paint after that batch settles.
  if (!insightBatchPending && !insightPage.rows) {
    const claim = insightPage;
    const current = () => insightPage === claim;
    insightBatchPending = true;
    void Promise.all(requests.map(r => readPlanInsights(vc.service(current), r).catch(() => null))).then(rows => {
      insightBatchPending = false;
      if (current()) claim.rows = rows;
      insightPage?.invalidate();
    });
  }
  const section = testid(el('section', 'ap-section ap-insights'), 'insights-page');
  const heading = testid(el('h2', '', words.title), 'insights-heading');
  heading.tabIndex = -1;
  const back = el('div');
  button(back, 'insights-back', TODAY_COPY[vc.env.locale].back, leave, 'ghost');
  const head = lead(heading, back);
  section.append(...(head ? [head] : [heading, back]));
  if (read.truncated) section.append(el('p', 'ap-note', words.partial));
  if (!page.length) section.append(el('p', 'ap-note', words.empty));
  else if (!insightPage.rows) section.append(loadingBlock(vc.env.locale));
  else {
    const amount = (ms: number | null) => ms === null ? words.unknown : ms === 0 ? words.zero : elapsedText(ms, vc.env.locale) ?? words.unknown;
    const table = el('table', 'ap-insights-table');
    table.setAttribute('aria-label', words.title);
    // Explicit roles keep the table structure when narrow layouts restyle its boxes.
    table.setAttribute('role', 'table');
    const header = table.createTHead().insertRow();
    header.setAttribute('role', 'row');
    const metrics = [words.span, words.blocked, words.coverage];
    for (const label of [words.plan, ...metrics]) {
      const heading = el('th', '', label);
      heading.scope = 'col';
      heading.setAttribute('role', 'columnheader');
      header.append(heading);
    }
    const body = table.createTBody();
    for (const [i, p] of page.entries()) {
      const row = body.insertRow();
      row.setAttribute('role', 'row');
      const planName = el('th');
      planName.scope = 'row';
      planName.setAttribute('role', 'rowheader');
      row.append(planName);
      button(planName, 'insight-plan-' + p.id, p.title, () => open(p), 'ghost');
      const result = insightPage.rows[i];
      if (!result) {
        const message = row.insertCell();
        message.colSpan = metrics.length;
        message.className = 'ap-note';
        message.setAttribute('role', 'cell');
        message.textContent = words.failed;
        continue;
      }
      const values = [amount(result.spanMs), amount(result.blockedMs), result.oldest === null ? words.unknown : 'r' + result.oldest + '–r' + p.revision];
      for (const [column, value] of values.entries()) {
        const cell = row.insertCell();
        cell.setAttribute('role', 'cell');
        const label = el('span', 'ap-insight-label', metrics[column]);
        label.setAttribute('aria-hidden', 'true');
        const measure = el('span', 'ap-insight-value', value);
        if (column === 1 && result.oldest !== null && result.oldest > 1) measure.append(el('small', '', words.covered));
        cell.append(label, measure);
      }
    }
    section.append(table);
  }
  const controls = el('div', 'ap-row');
  if (insightPage.rows?.includes(null)) recovers(button(controls, 'insights-retry', words.retry, () => { insightPage = null; vc.invalidate(); }, 'outline'), {
    waiting: root => root.querySelector<HTMLElement>('.ap-insights [data-testid="state-loading"]'),
    heading: root => root.querySelector('.ap-insights [data-testid="state-loading"]') ? null : root.querySelector<HTMLElement>('[data-testid="insights-heading"]'),
    notice: recoveredNotice(vc),
  });
  // The first and the last page take one of the two away: focus goes on to the other.
  if (offset) recovers(button(controls, 'insights-previous', words.previous, () => vc.setUi({ insightsPage: offset - 6 }), 'outline'), { to: 'insights-next' });
  if (offset + 6 < plans.length) recovers(button(controls, 'insights-next', words.next, () => vc.setUi({ insightsPage: offset + 6 }), 'outline'), { to: 'insights-previous' });
  section.append(controls);
  return section;
}
