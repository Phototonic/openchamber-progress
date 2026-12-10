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

// What changed from the previous retained row, as a signed figure each (no word changes with the number).
const change = {
  en: (counted: string, done: string) => [`${counted} counted`, `${done} completed`],
  ru: (counted: string, done: string) => [`учтено ${counted}`, `выполнено ${done}`],
  'zh-CN': (counted: string, done: string) => [`计入 ${counted}`, `完成 ${done}`],
} as const;
const signed = (n: number) => (n > 0 ? '+' : '\u2212') + Math.abs(n);

/**
 * How one revision row shows its counts. The totals are shown in full on the oldest shown row and on
 * a row with no comparable earlier one (a missing revision between them, or no counts before it);
 * otherwise only what changed, and nothing when neither count did. `full` is every row's totals, which
 * assistive technology reads whichever way the row looks. `index` is a position in ascending order.
 */
export function revisionCountText(entries: readonly HistoryEntry[], index: number, locale: InterfaceLanguage) {
  const entry = entries[index], previous = entries[index - 1];
  const full = revisionCounts(entry, locale);
  if (!entry.counts) return { mode: 'none' as const, full, visible: '' };
  if (!previous?.counts || previous.revision + 1 !== entry.revision) return { mode: 'full' as const, full, visible: full };
  const counted = entry.counts.total - previous.counts.total, done = entry.counts.done - previous.counts.done;
  if (!counted && !done) return { mode: 'unchanged' as const, full, visible: '' };
  const parts = change[locale](signed(counted), signed(done));
  return { mode: 'changed' as const, full, visible: [counted ? parts[0] : '', done ? parts[1] : ''].filter(Boolean).join(' · ') };
}

/** Text equivalents are the revision rows directly below the plot. */
export function scopeChart(entries: readonly HistoryEntry[], locale: InterfaceLanguage, inspect?: (revision: number) => void) {
  const first = entries[0], last = entries.at(-1);
  if (!last || !entries.some(entry => entry.counts)) return null;
  const peak = Math.max(1, ...entries.map(entry => entry.counts?.total ?? 0));
  const figure = document.createElement('figure');
  const caption = document.createElement('figcaption');
  const [title, scope, done] = labels[locale];
  figure.className = 'ap-scope-chart';
  caption.append(title);
  const legend = document.createElement('div');
  legend.className = 'ap-scope-legend';
  for (const [key, label] of [['total', scope], ['done', done]]) {
    const entry = document.createElement('span');
    entry.className = 'ap-scope-' + key;
    entry.textContent = label;
    legend.append(entry);
  }
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 320 88');
  svg.setAttribute('aria-hidden', 'true');
  const span = last.revision - first.revision;
  const x = (revision: number) => span ? 28 + 284 * (revision - first.revision) / span : 170;
  const y = (count: number) => 65 - 56 * count / peak;
  const axisLabel = (text: string, at: number, top: number, anchor: string) => {
    const label = document.createElementNS(ns, 'text');
    label.setAttribute('x', String(at)); label.setAttribute('y', String(top));
    label.setAttribute('text-anchor', anchor);
    label.textContent = text;
    svg.append(label);
  };
  for (const count of [0, peak]) {
    axisLabel(String(count), 23, y(count) + 3, 'end');
    const line = document.createElementNS(ns, 'line');
    line.setAttribute('x1', '28'); line.setAttribute('x2', '312');
    line.setAttribute('y1', String(y(count))); line.setAttribute('y2', String(y(count)));
    svg.append(line);
  }
  axisLabel('r' + first.revision, x(first.revision), 82, span ? 'start' : 'middle');
  if (span) axisLabel('r' + last.revision, x(last.revision), 82, 'end');
  for (const key of ['total', 'done'] as const) {
    const group = document.createElementNS(ns, 'g');
    group.setAttribute('class', 'ap-scope-' + key);
    const path = document.createElementNS(ns, 'path');
    const parts: string[] = [];
    group.append(path);
    for (const [i, entry] of entries.entries()) {
      if (!entry.counts) continue;
      const previous = entries[i - 1], next = entries[i + 1];
      const connected = previous?.counts && previous.revision + 1 === entry.revision;
      const px = x(entry.revision), py = y(entry.counts[key]);
      parts.push(`${connected ? 'L' : 'M'}${px} ${py}`);
      if (entries.length <= 24 || (!connected && !(next?.counts && next.revision === entry.revision + 1))) {
        const dot = document.createElementNS(ns, 'circle');
        dot.setAttribute('cx', String(px)); dot.setAttribute('cy', String(py));
        dot.setAttribute('r', key === 'total' ? '2.8' : '1.7');
        group.append(dot);
      }
    }
    path.setAttribute('d', parts.join(' '));
    svg.append(group);
  }
  const width = 284 / Math.max(1, span);
  for (const entry of entries) {
    if (!entry.counts) continue;
    const target = document.createElementNS(ns, 'rect');
    const left = Math.max(24, x(entry.revision) - width / 2);
    const right = Math.min(316, x(entry.revision) + width / 2);
    target.setAttribute('x', String(left)); target.setAttribute('width', String(right - left));
    target.setAttribute('height', '70'); target.setAttribute('fill', 'transparent');
    const hint = document.createElementNS(ns, 'title');
    hint.textContent = 'r' + entry.revision + ' · ' + entry.reportedAt + ' · ' + revisionCounts(entry, locale);
    target.append(hint);
    if (inspect) {
      target.style.cursor = 'pointer';
      target.onclick = () => inspect(entry.revision);
    }
    svg.append(target);
  }
  figure.append(caption, legend, svg);
  return figure;
}
