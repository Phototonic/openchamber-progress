import type { HistoryEntry } from './model.ts';
import type { InterfaceLanguage } from './i18n.ts';

const labels = {
  en: ['Scope and completions', 'Counted tasks', 'Completed tasks'],
  ru: ['Объём плана и завершённые задачи', 'Учтённые задачи', 'Завершённые задачи'],
  'zh-CN': ['计划范围与完成情况', '计入的任务', '已完成任务'],
} as const;

export function revisionCounts(entry: HistoryEntry, locale: InterfaceLanguage) {
  const [, scope, done] = labels[locale];
  return entry.counts ? `${scope} · ${entry.counts.total} / ${done} · ${entry.counts.done}` : '';
}

/** Text equivalents are the revision rows directly below the plot. */
export function scopeChart(entries: readonly HistoryEntry[], locale: InterfaceLanguage, inspect?: (revision: number) => void) {
  const first = entries[0], last = entries.at(-1);
  if (!last || !entries.some(entry => entry.counts)) return null;
  const peak = Math.max(1, ...entries.map(entry => entry.counts?.total ?? 0));
  const figure = document.createElement('figure');
  const caption = document.createElement('figcaption');
  const [title, scope, done] = labels[locale];
  caption.textContent = `${title} · ┄ ${scope} · ━ ${done}`;
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 300 66');
  svg.setAttribute('aria-hidden', 'true');
  svg.style.cssText = 'display:block;width:100%;max-height:8rem';
  for (const key of ['total', 'done'] as const) {
    const path = document.createElementNS(ns, 'path');
    let previous = -1;
    const parts: string[] = [];
    for (const entry of entries) {
      if (!entry.counts) continue;
      const x = 3 + 294 * (entry.revision - first.revision) / Math.max(1, last.revision - first.revision);
      const y = 62 - 58 * entry.counts[key] / peak;
      parts.push(`${entry.revision === previous + 1 ? 'L' : 'M'}${x} ${y} l0.1 0`);
      previous = entry.revision;
    }
    path.setAttribute('d', parts.join(' '));
    path.setAttribute('fill', 'none');
    path.setAttribute('stroke', 'currentColor');
    path.setAttribute('stroke-width', key === 'total' ? '2' : '1.5');
    if (key === 'total') path.setAttribute('stroke-dasharray', '4 3');
    svg.append(path);
  }
  if (inspect) for (const entry of entries) {
    if (!entry.counts) continue;
    const x = 3 + 294 * (entry.revision - first.revision) / Math.max(1, last.revision - first.revision);
    const target = document.createElementNS(ns, 'rect');
    const width = 294 / Math.max(1, last.revision - first.revision + 1);
    target.setAttribute('x', String(x - width / 2)); target.setAttribute('width', String(width));
    target.setAttribute('height', '66'); target.setAttribute('fill', 'transparent');
    const hint = document.createElementNS(ns, 'title');
    hint.textContent = 'r' + entry.revision + ' · ' + entry.reportedAt + ' · ' + revisionCounts(entry, locale);
    target.append(hint); target.style.cursor = 'pointer'; target.onclick = () => inspect(entry.revision);
    svg.append(target);
  }
  figure.append(caption, svg);
  return figure;
}
