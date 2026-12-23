// What comes next, as small cards in the row under a map: Project plans fills it from a plan's files, and a reported plan has it
// where there is no timeline to draw. Titles and lines are text that others wrote: they are only ever put in as text.
import { el, testid } from './components.ts';
import { SHORT_TEXT } from './dependency-map-copy.ts';
import type { InterfaceLanguage } from './i18n.ts';
import { itemNeedsYou, type ItemView, type PlanDetail, type PlanView } from './model.ts';
import { statusMark } from './primitives.ts';
import { listOf } from './project-plans-copy.ts';
import { blockBar, tickList, type TickLine } from './project-plans-visuals.ts';
import { readiness } from './readiness.ts';

export interface NextCard {
  /** Of the task it stands for: what its title opens. */
  key: string;
  heading: string;
  /** The heading calls for a person. */
  tone?: 'person' | null;
  mark: HTMLElement;
  title: string; full: string;
  lines: readonly TickLine[]; more: number;
  /** Steps the file only counts. */
  bar?: { done: number; total: number } | null;
  /** One short line where there are no steps to show. */
  note?: string | null;
  /** "Do this", and the place for what came of it. */
  draft?: { button: HTMLElement; result: HTMLElement } | null;
  open(): void;
}
export function nextCard(card: NextCard, locale: InterfaceLanguage, id = 'tool-next'): HTMLElement {
  const box = testid(el('section', 'ap-tp-next'), id), head = el('div', 'ap-tp-next-head'), title = testid(el('button', 'ap-tp-next-title', card.title), `${id}-open`);
  box.setAttribute('aria-label', listOf([card.heading, card.full], locale));
  box.dataset.focusKey = card.key;
  if (card.tone) box.dataset.tone = card.tone;
  title.type = 'button';
  title.title = card.full;
  title.dataset.focusKey = `next-${card.key}`;
  title.addEventListener('click', card.open);
  head.append(card.mark, title);
  box.append(el('p', 'ap-tp-next-h', card.heading), head);
  if (card.draft) { head.append(card.draft.button); box.append(card.draft.result); }
  if (card.lines.length) box.append(tickList(card.lines, card.more, locale));
  else if (card.bar && card.bar.total > 0) { const line = el('div', 'ap-tp-next-bar'); line.append(blockBar(card.bar), el('span', 'ap-tp-count', `${card.bar.done}/${card.bar.total}`)); box.append(line); }
  else if (card.note) box.append(el('p', 'ap-tp-card-line', card.note));
  return box;
}

const ROW: Record<InterfaceLanguage, { now: string; next: string; label: string }> = {
  en: { now: 'Now', next: 'Next', label: 'Now and next' },
  ru: { now: 'Сейчас', next: 'Дальше', label: 'Сейчас и дальше' },
  'zh-CN': { now: '当前', next: '下一项', label: '当前与下一项' },
};
/**
 * A reported plan's row where its timeline has nothing to draw: one task that is blocked, one in progress and one that can start,
 * then more of them, three in all. Null when none is.
 * `own`: the plan belongs to the connected OpenCode, so its blockers may name the reader.
 */
export function nowNext(o: { plan: PlanView; detail: PlanDetail | null; own: boolean; locale: InterfaceLanguage; pick(id: string): void }): HTMLElement | null {
  const { plan, detail, locale } = o, t = ROW[locale];
  if (!detail || plan.lifecycle !== 'active') return null;
  const ready = readiness(plan, { state: 'ready', value: detail }), of = (status: ItemView['status']) => detail.items.filter(i => i.kind === 'task' && i.status === status);
  const asks = (item: ItemView) => o.own && itemNeedsYou(plan, item);
  const blocked = of('blocked').sort((a, b) => Number(asks(b)) - Number(asks(a))), kinds = [blocked, of('working'), ready.state === 'ready' ? ready.groups.ready.map(entry => entry.item) : []];
  const firsts = kinds.map(items => items.slice(0, 1)), room = 3 - firsts.flat().length, chosen = new Set([...firsts.flat(), ...kinds.flatMap(items => items.slice(1)).slice(0, room)]);
  if (!chosen.size) return null;
  const row = testid(el('section', 'ap-next-row'), 'plan-next'), inner = el('div', 'ap-next-row-in');
  row.dataset.quiet = ''; row.setAttribute('aria-label', t.label);
  for (const [k, items] of kinds.entries()) for (const item of items) if (chosen.has(item)) {
    const person = k === 0 && asks(item);
    inner.append(nextCard({
      key: item.id, heading: k === 0 ? person ? SHORT_TEXT[locale].needsYou : SHORT_TEXT[locale].blocked : k === 1 ? t.now : t.next, tone: person ? 'person' : null,
      mark: statusMark(k === 0 ? 'blocked' : k === 1 ? 'working' : 'ready', { decorative: true }), title: item.title, full: item.title, lines: [], more: 0, open: () => o.pick(item.id),
    }, locale, 'plan-next-card'));
  }
  row.append(inner);
  return row;
}

export const NEXT_CARDS_CSS = `
.ap-tp-next{display:flex;flex-direction:column;gap:9px;box-sizing:border-box;min-width:0;min-height:0;padding:12px 14px;border:1px solid var(--oc-border);border-radius:10px;background:var(--oc-elevated,var(--oc-bg));overflow:auto}
.ap-tp-next-h{margin:0;font-size:11.5px;font-weight:600;color:var(--oc-primary-text,var(--oc-muted))}
.ap-tp-next[data-tone="person"] .ap-tp-next-h{color:var(--oc-warning-text,var(--oc-warning))}
.ap-tp-next-head{display:flex;align-items:flex-start;gap:9px;min-width:0}
.ap-tp-next-head>:is(.ap-mark,.ap-ring){margin-top:1px}
.ap-tp-next-head>.ap-drafts{flex:none;margin:-3px 0}
.ap button.ap-tp-next-title{flex:1 1 auto;min-width:0;margin:0;padding:0;border:0;background:none;color:inherit;font:inherit;font-size:13.5px;font-weight:600;line-height:1.35;text-align:start;cursor:pointer;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;overflow-wrap:anywhere}
.ap button.ap-tp-next-title:hover{text-decoration:underline;text-underline-offset:3px}
.ap button.ap-tp-next-title:focus-visible{outline:2px solid var(--oc-focus);outline-offset:2px;border-radius:4px}
.ap-tp-next>p{margin:0}
/* The quiet row: as high as its titles. */
.ap-next-row{container:ap-next/inline-size;min-width:0}
.ap-next-row-in{display:grid;grid-auto-flow:column;grid-auto-columns:minmax(0,1fr);gap:12px;min-width:0}
.ap-next-row .ap-tp-next{gap:5px;padding:9px 13px 10px;border-radius:12px;background:color-mix(in srgb,var(--oc-fg) 3%,var(--oc-bg))}
.ap-next-row .ap-tp-next:not([data-tone]) .ap-tp-next-h{color:var(--oc-muted)}
.ap .ap-next-row button.ap-tp-next-title{font-size:13px;font-weight:500}
@container ap-next (max-width:560px){.ap-next-row-in{gap:8px}.ap-next-row .ap-tp-next:nth-of-type(n+3){display:none}}
@container ap-next (max-width:380px){.ap-next-row-in{grid-auto-flow:row}}
`;
