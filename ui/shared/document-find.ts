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

/**
 * Context-free case folding that keeps every UTF-16 offset, so matches map back onto DOM text and
 * the result never depends on neighbouring text or on where inline formatting splits it.
 * `toLowerCase` is per character except Greek final sigma, so ς is folded to σ afterwards; a
 * character whose lower case is longer (İ → i̇) folds to that lower case's first character.
 */
export function foldText(text: string) {
  let lower = text.toLowerCase();
  if (lower.length !== text.length) {
    const out: string[] = [];
    for (const c of text) {
      const l = c.toLowerCase(), first = String.fromCodePoint(l.codePointAt(0)!);
      out.push(l.length === c.length ? l : first.length === c.length ? first : c);
    }
    lower = out.join('');
  }
  return lower.includes('ς') ? lower.replace(/ς/g, 'σ') : lower;
}

/** Start offsets of every literal, non-overlapping occurrence of `query` (both already folded). */
export function findOffsets(haystack: string, query: string): number[] {
  const out: number[] = [];
  if (!query) return out;
  for (let at = haystack.indexOf(query); at >= 0; at = haystack.indexOf(query, at + query.length)) out.push(at);
  return out;
}

/**
 * One DOM text node's contribution, in reading order. `prose` text is shown with collapsed
 * whitespace; other text (literal captures, code blocks) keeps it. `block` is the owning block or
 * table cell; `broken` marks a hard line break before the text.
 */
export type Segment = { text: string; prose: boolean; block: unknown; broken: boolean };
/**
 * Displayed, folded text of a body. Indexed part `k` came from `segments[k]`, starts at `starts[k]`
 * and, when `maps[k]` is set, its character `i` is that segment's DOM offset `maps[k][i]`.
 */
export type TextIndex = { text: string; segments: number[]; starts: number[]; maps: (Int32Array | null)[] };

export function buildIndex(segments: Segment[]): TextIndex {
  const parts: string[] = [], segs: number[] = [], starts: number[] = [], maps: (Int32Array | null)[] = [];
  let length = 0, block: unknown;
  // Prose shows each whitespace run, also across inline elements, as one space and none at the
  // start or end of a line: `skip` drops whitespace after a shown space or at a block start, and
  // `trailing` marks a shown space as the last character, removed when its block ends.
  let skip = true, trailing = false;
  const trim = () => {
    if (!trailing) return;
    trailing = false;
    const k = segs.length - 1, last = parts.length - 1;
    parts[last] = parts[last]!.slice(0, -1); length--;
    if (maps[k]) maps[k] = maps[k]!.subarray(0, -1);
    if (!parts[last]) { parts.pop(); segs.pop(); starts.pop(); maps.pop(); }
  };
  for (const [s, seg] of segments.entries()) {
    if (seg.block !== block || seg.broken) {
      trim();
      if (segs.length) { parts.push('\n'); length++; }
      skip = true;
    }
    block = seg.block;
    const folded = foldText(seg.text);
    let text = folded, map: Int32Array | null = null;
    if (seg.prose) {
      const chars: string[] = [], offsets: number[] = [];
      let dropped = false;
      for (let i = 0; i < folded.length; i++) {
        const c = folded[i]!;
        if (c === ' ' || c === '\n' || c === '\t' || c === '\r' || c === '\f') {
          if (skip) { dropped = true; continue; }
          chars.push(' '); offsets.push(i); skip = trailing = true;
        } else {
          // A no-break space is shown as a space but never collapsed.
          chars.push(c === ' ' ? ' ' : c); offsets.push(i); skip = trailing = false;
        }
      }
      text = chars.join('');
      if (dropped) map = Int32Array.from(offsets);
    } else if (folded) skip = trailing = false;
    if (!text) continue;
    segs.push(s); starts.push(length); maps.push(map); parts.push(text); length += text.length;
  }
  trim();
  return { text: parts.join(''), segments: segs, starts, maps };
}

/** The indexed part holding a haystack offset; an end offset prefers the earlier part. */
function part(index: TextIndex, offset: number, end: boolean) {
  let lo = 0, hi = index.starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (end ? index.starts[mid]! < offset : index.starts[mid]! <= offset) lo = mid; else hi = mid - 1;
  }
  return lo;
}

/** DOM segment and offset of a match's start and (exclusive) end. */
export function domOffsets(index: TextIndex, start: number, end: number): [number, number, number, number] {
  const a = part(index, start, false), b = part(index, end, true);
  const la = start - index.starts[a]!, lb = end - index.starts[b]!;
  const ma = index.maps[a], mb = index.maps[b];
  return [index.segments[a]!, ma ? ma[la]! : la, index.segments[b]!, mb ? mb[lb - 1]! + 1 : lb];
}

// Text in different blocks or table cells is never joined into one match.
const BLOCK = 'p,li,h1,h2,h3,h4,h5,h6,th,td,tr,table,pre,blockquote,ul,ol,div';
const LAYER = 'ap-find-layer';

/**
 * The index plus, per segment: its DOM text node, its table scroller and table row (if any), and
 * the last segment of its table cell (itself outside tables). A cell's segments are consecutive.
 */
type BodyIndex = TextIndex & { nodes: Text[]; tables: (HTMLElement | null)[]; rows: (HTMLElement | null)[]; cellEnds: number[] };
function indexBody(body: HTMLElement): BodyIndex {
  const nodes: Text[] = [], tables: (HTMLElement | null)[] = [], rows: (HTMLElement | null)[] = [], cells: (Element | null)[] = [], segments: Segment[] = [];
  const literal = body.tagName === 'PRE';
  const walker = body.ownerDocument.createTreeWalker(body, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
    acceptNode: n => (n as Element).classList?.contains(LAYER) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT,
  });
  let broken = false;
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (n.nodeType === Node.ELEMENT_NODE) { if ((n as Element).tagName === 'BR') broken = true; continue; }
    const text = n as Text;
    const parent = text.parentElement;
    if (!parent) continue;
    segments.push({ text: text.data, prose: !literal && !parent.closest('pre'), block: literal ? body : parent.closest(BLOCK), broken });
    const table = literal ? null : parent.closest<HTMLElement>('.ap-doc-table');
    nodes.push(text); tables.push(table); broken = false;
    rows.push(table && parent.closest<HTMLElement>('tr')); cells.push(table && parent.closest('td,th'));
  }
  const cellEnds: number[] = new Array(nodes.length);
  for (let s = nodes.length - 1; s >= 0; s--) cellEnds[s] = cells[s] && cells[s] === cells[s + 1] ? cellEnds[s + 1]! : s;
  return { ...buildIndex(segments), nodes, tables, rows, cellEnds };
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

  let index: BodyIndex | null = null;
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
    const [a, ao, b, bo] = domOffsets(index!, hits[i]!, hits[i]! + length);
    range.setStart(index!.nodes[a]!, ao); range.setEnd(index!.nodes[b]!, bo);
    return range;
  };
  /** The segment where a hit starts, and its table scroller and row, if any. */
  const segmentOf = (i: number) => domOffsets(index!, hits[i]!, hits[i]!)[0];
  const tableOf = (i: number) => index!.tables[segmentOf(i)] ?? null;
  const rowOf = (i: number) => index!.rows[segmentOf(i)] ?? null;
  /** The first hit after hit `i`'s table cell (hits are in reading order, a cell's are consecutive). */
  const cellEnd = (i: number) => {
    const last = index!.cellEnds[segmentOf(i)]!;
    let lo = i + 1, hi = hits.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (segmentOf(mid) <= last) lo = mid + 1; else hi = mid; }
    return lo;
  };
  /** The visible vertical band of the body. */
  const band = () => { const b = body!.getBoundingClientRect(); return [Math.max(b.top, 0), Math.min(b.bottom, win.innerHeight)] as const; };
  /**
   * First hit whose block is not above the visible band. Blocks and table rows follow each other
   * down the page in reading order, but within a row a cell's lower text precedes the next cell's
   * upper text, so a table row is one block here and `scan` searches each of its cells.
   */
  const firstVisible = () => {
    const [top] = band();
    let lo = 0, hi = hits.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if ((rowOf(mid) ?? rangeAt(mid)).getBoundingClientRect().bottom < top) lo = mid + 1; else hi = mid; }
    return lo;
  };
  /**
   * Visits hits whose own text is in the visible band, in reading order, until `each` returns true
   * or no later block can be in view. Each cell of a row in view is searched from its first visible
   * hit, so hits above the band cost no probes. At most 2,000 range measurements. Returns the
   * first hit seen below the band, or -1.
   */
  const scan = (each: (i: number, range: Range, table: HTMLElement | null, rect: DOMRect) => boolean | void) => {
    const [top, bottom] = band();
    let probes = 0, below = -1;
    const rect = (i: number) => { probes++; const range = rangeAt(i); return [range, range.getBoundingClientRect()] as const; };
    for (let i = firstVisible(); i < hits.length && probes < 2000;) {
      const row = rowOf(i);
      if (!row) {
        const [range, r] = rect(i);
        if (r.top > bottom) { below = i; break; }
        if (r.bottom >= top && each(i, range, null, r)) return below;
        i++;
        continue;
      }
      if (row.getBoundingClientRect().top > bottom) { if (below < 0) below = i; break; }
      // Within one cell the text runs down the page.
      const end = cellEnd(i), table = tableOf(i)!, t = table.getBoundingClientRect();
      let lo = i, hi = end;
      while (lo < hi && probes < 2000) { const mid = (lo + hi) >> 1; if (rect(mid)[1].bottom < top) lo = mid + 1; else hi = mid; }
      for (let j = lo; j < end && probes < 2000; j++) {
        const [range, r] = rect(j);
        if (r.top > bottom) { if (below < 0) below = j; break; }
        if (r.right >= t.left && r.left <= t.right && each(j, range, table, r)) return below;
      }
      i = end;
    }
    return below;
  };
  /** Distance from the body's edges inside which `reveal` leaves a hit where it is. */
  const comfort = () => Math.min(40, body!.clientHeight / 4);
  /**
   * Where typing starts: the first hit comfortably in view (so revealing it does not scroll), else
   * the first partly in view, else the first below the view (or the last).
   */
  const startHit = () => {
    const b = body!.getBoundingClientRect(), margin = comfort();
    let found = -1, partial = -1;
    const below = scan((i, _range, _table, r) => {
      if (r.top >= b.top + margin && r.bottom <= b.bottom - margin) { found = i; return true; }
      if (partial < 0) partial = i;
    });
    return found >= 0 ? found : partial >= 0 ? partial : below >= 0 ? below : Math.min(firstVisible(), hits.length - 1);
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
    const inView: { range: Range; table: HTMLElement | null }[] = [];
    scan((i, range, table) => { if (i !== v.active) inView.push({ range, table }); return inView.length >= 400; });
    const active = v.active >= 0 ? { range: rangeAt(v.active), table: tableOf(v.active) } : null;
    const api = highlights(win);
    if (api) {
      api.registry.set('ap-find', new api.Highlight(...inView.map(h => h.range)));
      const current = new api.Highlight(...(active ? [active.range] : []));
      current.priority = 1;
      api.registry.set('ap-find-active', current);
      return;
    }
    // Older engines: inert, empty boxes behind nothing to copy or activate.
    let layer = body.querySelector<HTMLElement>(`:scope>.${LAYER}`);
    if (!layer) { layer = document.createElement('div'); layer.className = LAYER; layer.setAttribute('aria-hidden', 'true'); body.append(layer); }
    const origin = body.getBoundingClientRect();
    const boxes: HTMLElement[] = [];
    const draw = ({ range, table }: { range: Range; table: HTMLElement | null }, current: boolean) => {
      // The layer sits outside table scrollers: clip to the scroller's visible box, or a cell
      // scrolled out of view would draw past the table and widen the body.
      const t = table?.getBoundingClientRect();
      const clip = t && { left: t.left + table!.clientLeft, top: t.top + table!.clientTop, right: t.left + table!.clientLeft + table!.clientWidth, bottom: t.top + table!.clientTop + table!.clientHeight };
      for (const r of range.getClientRects()) {
        const left = clip ? Math.max(r.left, clip.left) : r.left, right = clip ? Math.min(r.right, clip.right) : r.right;
        const top = clip ? Math.max(r.top, clip.top) : r.top, bottom = clip ? Math.min(r.bottom, clip.bottom) : r.bottom;
        if (right <= left || bottom <= top) continue;
        const s = document.createElement('span');
        if (current) s.dataset.active = '';
        s.style.cssText = `left:${left - origin.left + body.scrollLeft - body.clientLeft}px;top:${top - origin.top + body.scrollTop - body.clientTop}px;width:${right - left}px;height:${bottom - top}px`;
        boxes.push(s);
      }
    };
    for (const h of inView) draw(h, false);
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
    const margin = comfort();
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
    if (hits.length) v.active = startHit();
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
