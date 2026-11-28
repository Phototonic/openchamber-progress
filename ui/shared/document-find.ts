// Find inside the open Document reader (docs/ui.md, Surfaces → Plan document).
// Searches the text the reader shows in its ready `document-text` body: formatted Markdown,
// a literal capture or the literal fallback. Case-insensitive, literal, non-overlapping; no
// regular expressions. Highlights are painted as ranges over the existing safe rendering
// (CSS Custom Highlight API, or an inert overlay where that is unavailable), so the body's
// elements, links, checklist marks and copied text stay as rendered. Find never reads,
// requests or writes anything; its query and position belong to one open reading.
import { formatCount } from './format.ts';
import type { InterfaceLanguage } from './i18n.ts';

const COPY: Record<InterfaceLanguage, { find: string; hint: string; previous: string; next: string; none: string; at: (i: string, n: string) => string }> = {
  en: { find: 'Find in document', hint: 'Find', previous: 'Previous match', next: 'Next match', none: 'No matches', at: (i, n) => `Match ${i} of ${n}` },
  ru: { find: 'Найти в документе', hint: 'Найти', previous: 'Предыдущее совпадение', next: 'Следующее совпадение', none: 'Совпадений нет', at: (i, n) => `Совпадение ${i} из ${n}` },
  'zh-CN': { find: '在文档中查找', hint: '查找', previous: '上一个匹配项', next: '下一个匹配项', none: '无匹配项', at: (i, n) => `第 ${i} 个匹配项，共 ${n} 个` },
};

/** Lower-cases text without changing any UTF-16 offset, so matches map back onto DOM text. */
export function foldText(text: string) {
  const lower = text.toLowerCase();
  if (lower.length === text.length) return lower;
  const out: string[] = [];
  for (const c of text) { const l = c.toLowerCase(); out.push(l.length === c.length ? l : c); }
  return out.join('');
}

/** Start offsets of every literal, non-overlapping occurrence of `query` (both already folded). */
export function findOffsets(haystack: string, query: string): number[] {
  const out: number[] = [];
  if (!query) return out;
  for (let at = haystack.indexOf(query); at >= 0; at = haystack.indexOf(query, at + query.length)) out.push(at);
  return out;
}

/** Displayed text of a body in reading order, with the DOM text node each part came from. */
type TextIndex = { text: string; nodes: Text[]; starts: number[] };
// Text in different blocks or table cells is never joined into one match.
const BLOCK = 'p,li,h1,h2,h3,h4,h5,h6,th,td,tr,table,pre,blockquote,ul,ol,div';
const LAYER = 'ap-find-layer';

function indexBody(body: HTMLElement): TextIndex {
  const nodes: Text[] = [], starts: number[] = [], parts: string[] = [];
  const literal = body.tagName === 'PRE';
  const walker = body.ownerDocument.createTreeWalker(body, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
    acceptNode: n => (n as Element).classList?.contains(LAYER) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT,
  });
  let length = 0, block: Element | null = null, broken = false;
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (n.nodeType === Node.ELEMENT_NODE) { if ((n as Element).tagName === 'BR') broken = true; continue; }
    const text = n as Text;
    const parent = text.parentElement;
    if (!parent) continue;
    const owner = literal ? body : parent.closest(BLOCK);
    if (nodes.length && (owner !== block || broken)) { parts.push('\n'); length++; }
    block = owner; broken = false;
    let folded = foldText(text.data);
    // Formatted prose shows a soft line break as a space.
    if (!literal && !parent.closest('pre')) folded = folded.replace(/[\n\r\t]/g, ' ');
    nodes.push(text); starts.push(length); parts.push(folded); length += folded.length;
  }
  return { text: parts.join(''), nodes, starts };
}

/** The text node and offset holding a haystack offset; an end offset prefers the earlier node. */
function locate(index: TextIndex, offset: number, end: boolean): [Text, number] {
  let lo = 0, hi = index.starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (end ? index.starts[mid]! < offset : index.starts[mid]! <= offset) lo = mid; else hi = mid - 1;
  }
  return [index.nodes[lo]!, offset - index.starts[lo]!];
}

type Visit = { key: string; bodyKey: string | undefined; open: boolean; query: string; active: number; box: HTMLElement | null; repaint: (() => void) | null };
/** The one open reader's Find, per guest frame. Retired with its reading. */
let visit: Visit | null = null;
const watched = new WeakSet<Window>();

type HighlightGlobals = { CSS?: { highlights?: Map<string, unknown> }; Highlight?: new (...ranges: Range[]) => { priority: number } };
const highlights = (win: Window) => {
  const g = win as unknown as HighlightGlobals;
  return g.CSS?.highlights && typeof g.Highlight === 'function' ? { registry: g.CSS.highlights, Highlight: g.Highlight } : null;
};

function clearPaint(doc: Document) {
  const api = doc.defaultView && highlights(doc.defaultView);
  api?.registry.delete('ap-find'); api?.registry.delete('ap-find-active');
  for (const layer of doc.querySelectorAll(`.${LAYER}`)) layer.remove();
}

const SVG = 'http://www.w3.org/2000/svg';
function glyph(d: string) {
  const s = document.createElementNS(SVG, 'svg');
  s.setAttribute('viewBox', '0 0 16 16'); s.setAttribute('aria-hidden', 'true'); s.setAttribute('focusable', 'false');
  const p = document.createElementNS(SVG, 'path');
  for (const [k, v] of Object.entries({ d, fill: 'none', stroke: 'currentColor', 'stroke-width': '1.6', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' })) p.setAttribute(k, v);
  s.append(p);
  return s;
}
function control<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, id: string) {
  const node = document.createElement(tag);
  node.className = className;
  node.dataset.testid = id;
  return node;
}

/**
 * Adds Find to a Document header. `block` is the document part (`documentBlock`): its
 * `data-find-key` names the reading (plan and capture) while its body is ready or being read.
 * `exclude` (the board comparison) keeps its own keys. Find first appears with a ready body;
 * a reload of the same reading (a progress-only revision) keeps an open Find and its field,
 * with no count until the body is back. Missing text and a new reading have no Find state.
 */
export function documentFind(box: HTMLElement, head: HTMLElement, block: HTMLElement, language: InterfaceLanguage, exclude?: HTMLElement) {
  const doc = box.ownerDocument, win = doc.defaultView!;
  const body = block.querySelector<HTMLElement>('[data-testid="document-text"]');
  const key = block.dataset.findKey;
  const bodyKey = body?.dataset.scrollKey;
  const previous = visit;
  // The previous paint's reader is still connected while this paint is built: only an
  // uninterrupted Document view of the same plan and capture keeps the query and position.
  const kept = !!(previous && key && previous.key === key && previous.box?.isConnected && !(bodyKey && previous.bodyKey && previous.bodyKey !== bodyKey));
  const oldField = kept ? previous!.box!.querySelector<HTMLInputElement>('.ap-find-input') : null;
  const caret = oldField && oldField === doc.activeElement ? { start: oldField.selectionStart, end: oldField.selectionEnd, direction: oldField.selectionDirection ?? undefined } : null;
  // Ranges of the replaced body are repainted against this paint's body below.
  clearPaint(doc);
  if (!key || (!body && !kept)) { visit = null; return; }
  const v: Visit = kept ? previous! : { key, bodyKey: undefined, open: false, query: '', active: -1, box: null, repaint: null };
  v.box = box;
  v.bodyKey = bodyKey ?? v.bodyKey;
  visit = v;
  const t = COPY[language];

  const toggle = control('button', 'ap-find-toggle', 'doc-find-toggle');
  toggle.type = 'button';
  toggle.title = t.find;
  toggle.setAttribute('aria-label', t.find);
  toggle.setAttribute('aria-controls', 'ap-document-find');
  toggle.append(glyph('M7 12A5 5 0 1 0 7 2a5 5 0 0 0 0 10zM10.6 10.6 14 14'));
  const bar = control('div', 'ap-find', 'doc-find');
  bar.id = 'ap-document-find';
  bar.setAttribute('role', 'search');
  bar.setAttribute('aria-label', t.find);
  const field = control('input', 'oc-sdk-input ap-find-input', 'doc-find-field');
  field.type = 'text';
  field.autocomplete = 'off';
  field.spellcheck = false;
  field.maxLength = 256;
  field.enterKeyHint = 'search';
  field.setAttribute('role', 'searchbox');
  field.setAttribute('aria-label', t.find);
  field.placeholder = t.hint;
  field.value = v.query;
  // The frame restores focus to this field by its hook; it keeps this selection when focused.
  if (caret) field.setSelectionRange(caret.start, caret.end, caret.direction);
  const count = control('span', 'ap-find-count', 'doc-find-count');
  count.setAttribute('role', 'status');
  count.setAttribute('aria-atomic', 'true');
  const shown = document.createElement('span'); shown.setAttribute('aria-hidden', 'true');
  const spoken = document.createElement('span'); spoken.className = 'ap-sr';
  count.append(shown, spoken);
  const step = (id: string, label: string, d: string) => {
    const b = control('button', 'ap-find-step', id);
    b.type = 'button'; b.title = label;
    b.setAttribute('aria-label', label);
    b.append(glyph(d));
    return b;
  };
  const prev = step('doc-find-previous', t.previous, 'M4.5 9.8 8 6.2l3.5 3.6');
  const next = step('doc-find-next', t.next, 'M4.5 6.2 8 9.8l3.5-3.6');
  bar.append(field, count, prev, next);
  head.append(toggle, bar);

  let index: TextIndex | null = null;
  let hits: number[] = [];
  let length = 0;
  const search = () => {
    const query = foldText(v.query);
    if (query && !index && body) index = indexBody(body);
    hits = index ? findOffsets(index.text, query) : [];
    length = query.length;
    // A reload of the same reading keeps the current occurrence for when the body is back.
    if (!body) return;
    if (v.active >= hits.length) v.active = hits.length - 1;
    if (hits.length && v.active < 0) v.active = 0;
    if (!hits.length) v.active = -1;
  };
  const rangeAt = (i: number) => {
    const range = doc.createRange();
    const [a, ao] = locate(index!, hits[i]!, false), [b, bo] = locate(index!, hits[i]! + length, true);
    range.setStart(a, ao); range.setEnd(b, bo);
    return range;
  };
  /** First hit whose text is not above the visible part of the body. */
  const firstVisible = () => {
    const top = Math.max(body!.getBoundingClientRect().top, 0);
    let lo = 0, hi = hits.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (rangeAt(mid).getBoundingClientRect().bottom < top) lo = mid + 1; else hi = mid; }
    return lo;
  };
  const sync = () => {
    toggle.setAttribute('aria-expanded', String(v.open));
    bar.hidden = !v.open;
    if (v.open) head.dataset.findOpen = ''; else delete head.dataset.findOpen;
    const n = hits.length;
    // While the same reading reloads there is no result yet, not zero results.
    shown.textContent = body ? `${formatCount(v.active + 1, language)}/${formatCount(n, language)}` : '';
    spoken.textContent = !v.query || !body ? '' : n ? t.at(formatCount(v.active + 1, language), formatCount(n, language)) : t.none;
    count.dataset.state = !body ? 'pending' : !v.query ? 'empty' : n ? 'found' : 'none';
    prev.disabled = next.disabled = n === 0;
  };
  /** Paints the hits in the reading viewport (bounded) plus the active one. Never scrolls. */
  const paint = () => {
    if (!box.isConnected || visit !== v) return;
    if (!v.open || !hits.length || !body) { clearPaint(doc); return; }
    const frame = body.getBoundingClientRect();
    const bottom = Math.min(frame.bottom, win.innerHeight);
    const ranges: Range[] = [];
    for (let i = firstVisible(); i < hits.length && ranges.length < 400; i++) {
      if (i === v.active) continue;
      const r = rangeAt(i);
      if (r.getBoundingClientRect().top > bottom) break;
      ranges.push(r);
    }
    const active = v.active >= 0 ? rangeAt(v.active) : null;
    const api = highlights(win);
    if (api) {
      api.registry.set('ap-find', new api.Highlight(...ranges));
      const current = new api.Highlight(...(active ? [active] : []));
      current.priority = 1;
      api.registry.set('ap-find-active', current);
      return;
    }
    // Older engines: inert, empty boxes behind nothing to copy or activate.
    let layer = body.querySelector<HTMLElement>(`:scope>.${LAYER}`);
    if (!layer) { layer = document.createElement('div'); layer.className = LAYER; layer.setAttribute('aria-hidden', 'true'); body.append(layer); }
    const origin = body.getBoundingClientRect();
    const boxes: HTMLElement[] = [];
    const draw = (range: Range, current: boolean) => {
      for (const r of range.getClientRects()) {
        const s = document.createElement('span');
        if (current) s.dataset.active = '';
        s.style.cssText = `left:${r.left - origin.left + body.scrollLeft - body.clientLeft}px;top:${r.top - origin.top + body.scrollTop - body.clientTop}px;width:${r.width}px;height:${r.height}px`;
        boxes.push(s);
      }
    };
    for (const r of ranges) draw(r, false);
    if (active) draw(active, true);
    layer.replaceChildren(...boxes);
  };
  let queued = false;
  const schedule = () => {
    if (queued || !v.open || !hits.length) return;
    queued = true;
    win.requestAnimationFrame(() => { queued = false; paint(); });
  };
  v.repaint = schedule;
  /** Brings the active hit into view: its table scroller, then the body, then the page if needed. */
  const reveal = () => {
    if (v.active < 0 || !body) return;
    const range = rangeAt(v.active);
    const table = (range.startContainer.parentElement)?.closest<HTMLElement>('.ap-doc-table');
    if (table && body.contains(table)) {
      const r = range.getBoundingClientRect(), b = table.getBoundingClientRect();
      if (r.left < b.left || r.right > b.right) table.scrollLeft += r.left - b.left - (b.width - r.width) / 2;
    }
    let r = range.getBoundingClientRect();
    const b = body.getBoundingClientRect();
    const margin = Math.min(40, body.clientHeight / 4);
    if (r.top < b.top + margin || r.bottom > b.bottom - margin) body.scrollTop += r.top - b.top - body.clientHeight / 3;
    r = range.getBoundingClientRect();
    const page = doc.scrollingElement;
    if (page && (r.top < 0 || r.bottom > win.innerHeight)) page.scrollTop += r.top - win.innerHeight / 3;
  };
  const move = (by: number) => {
    if (!hits.length) return;
    v.active = (v.active + by + hits.length) % hits.length;
    sync(); reveal(); paint();
  };
  const open = () => {
    v.open = true;
    search(); sync();
    field.focus({ preventScroll: true }); field.select();
    paint();
  };
  const close = () => {
    v.open = false;
    sync(); clearPaint(doc);
    toggle.focus({ preventScroll: true });
  };

  field.addEventListener('input', () => {
    v.query = field.value;
    v.active = -1;
    search();
    // Start from the reading position, not the top of the capture.
    if (hits.length) v.active = Math.min(firstVisible(), hits.length - 1);
    sync(); reveal(); paint();
  });
  field.addEventListener('keydown', event => {
    if (event.key !== 'Enter' || event.isComposing || event.keyCode === 229) return;
    event.preventDefault();
    move(event.shiftKey ? -1 : 1);
  });
  toggle.addEventListener('click', () => { if (v.open) close(); else open(); });
  prev.addEventListener('click', () => move(-1));
  next.addEventListener('click', () => move(1));
  // Reader-scoped keys: shortcuts elsewhere (host chat, plan list, comparison) are not ours.
  box.addEventListener('keydown', event => {
    if (event.defaultPrevented) return;
    if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'f') {
      if (exclude?.contains(event.target as Node)) return;
      event.preventDefault();
      open();
    } else if (event.key === 'Escape' && v.open && !(event.target as Element).closest?.('[role="menu"],[role="listbox"]')) {
      // Close Find first; the reader's Escape (Back) applies to the next press.
      event.preventDefault();
      close();
    }
  });
  body?.addEventListener('scroll', schedule, { passive: true, capture: true });
  if (!watched.has(win)) {
    watched.add(win);
    win.addEventListener('scroll', () => visit?.repaint?.(), { passive: true });
  }
  const resize = new win.ResizeObserver(() => {
    if (box.isConnected) { schedule(); return; }
    resize.disconnect();
    // Left Document: retire the visit unless a newer paint of the same reading took it over.
    if (visit === v && v.box === box) { clearPaint(doc); visit = null; }
  });
  resize.observe(box);

  if (v.open) search();
  sync();
  // After the frame mounts this paint and restores focus and the body's scroll position.
  queueMicrotask(() => {
    if (!box.isConnected || visit !== v) return;
    if (caret && doc.activeElement === field) field.setSelectionRange(caret.start, caret.end, caret.direction);
    paint();
  });
}
