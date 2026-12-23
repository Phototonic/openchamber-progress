import MarkdownIt, { type Env, type StateBlock, type StateInline, type Token } from 'markdown-it';
import type { InterfaceLanguage } from './i18n.ts';
import { RecentMemory } from './refresh.ts';
import { webDocumentUrl } from './web-url.ts';

export { webDocumentUrl };

const markdown = new MarkdownIt({ html: false, linkify: false });
// Keep destinations as data until the DOM renderer decides whether to offer navigation.
// This also lets images with disallowed sources contribute their alt text.
markdown.validateLink = () => true;
markdown.normalizeLink = url => url;

// Count before allocation: a single table rule can emit many tokens before it returns.
// Block, inline and nested image parses share the same per-document environment.
// Leave headroom above a capture-limit plan with headings, checklists and ordinary tables.
const maxTokens = 48_000;
const remainingTokens = Symbol('document token budget');
const budgetExceeded = new Error('Document Markdown token budget exceeded');
function spendToken(env: Env) {
  const remaining = env[remainingTokens] as number;
  if (remaining <= 0) throw budgetExceeded;
  env[remainingTokens] = remaining - 1;
}
markdown.block.State = class extends markdown.block.State {
  override push(...args: Parameters<StateBlock['push']>) {
    spendToken(this.env);
    return super.push(...args);
  }
};
markdown.inline.State = class extends markdown.inline.State {
  override push(...args: Parameters<StateInline['push']>) {
    spendToken(this.env);
    return super.push(...args);
  }
  override pushPending() {
    spendToken(this.env);
    return super.pushPending();
  }
};

export const isMarkdownDocument = (path: string | undefined) => path?.slice(-3).toLowerCase() === '.md';

/**
 * The words of a planning tool's file, without what is written for programs: the YAML block it opens with, and the tags that
 * stand around its parts. Only a tag that is opened and closed in the file counts, and only at the start of a line, or closing
 * at its end: `<name>` in a sentence is somebody's words. Code blocks stay as they are.
 */
export function withoutMarkup(text: string): string {
  const body = text.replace(/^\uFEFF?---[ \t]*\r?\n(?:(?!---[ \t]*(?:\r?\n|$)).*\r?\n)*?---[ \t]*(?:\r?\n|$)/, head => /^[\w-]+[ \t]*:/m.test(head) ? '' : head);
  const lines = body.split('\n'), code: boolean[] = [], opened = new Set<string>(), closed = new Set<string>();
  let fence = '';
  for (const line of lines) {
    const mark = /^\s*(`{3,}|~{3,})(.*)$/.exec(line);
    code.push(!!fence || !!mark);
    if (mark && !fence) fence = mark[1]!;
    else if (mark && mark[1]!.startsWith(fence) && !mark[2]!.trim()) fence = '';
    if (!code.at(-1)) for (const [, end, name] of line.matchAll(/<(\/?)([a-z][\w-]*)(?: [^<>]*)?>/g)) (end ? closed : opened).add(name!);
  }
  const strip = (all: string, name: string) => opened.has(name) && closed.has(name) ? '' : all;
  return lines.map((line, n) => {
    if (code[n] || !line.includes('<')) return line;
    const whole = line.trim();
    let words = whole, last = '', first = '';
    // Parts on one line stand in one another. What a tag begins or ends is a paragraph of its own.
    do { last = words; words = words.replace(/<\/([a-z][\w-]*)>$/, strip).trimEnd(); } while (words !== last);
    const ends = words !== whole;
    first = words;
    do { last = words; words = words.replace(/^<\/?([a-z][\w-]*)(?: [^<>]*)?>/, strip).trimStart(); } while (words !== last);
    if (!ends && words === first) return line;
    return words && (words !== first ? '\n' : '') + words + (ends ? '\n' : '');
  }).join('\n');
}

/** Every repaint draws the open document again: keep the last few parsed texts. Rendering only reads the tokens. */
const parsed = new RecentMemory<{ tokens: Token[] | null }>(3);

export function parseDocumentMarkdown(text: string): Token[] | null {
  const hit = parsed.get(text);
  if (hit) return hit.tokens;
  let tokens: Token[] | null = null;
  try {
    tokens = markdown.parse(text, { [remainingTokens]: maxTokens });
  } catch (error) {
    if (error !== budgetExceeded) throw error;
  }
  parsed.set(text, { tokens });
  return tokens;
}

const tags = new Set([
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'blockquote', 'ul', 'ol', 'li', 'em', 'strong', 's',
  'table', 'thead', 'tbody', 'tr', 'th', 'td',
]);
const checkLabels = {
  en: 'Checklist mark', ru: 'Отметка в документе', 'zh-CN': '清单标记',
};

function alternateText(tokens: Token[] | null): string {
  return tokens?.map(token => token.type === 'image' ? alternateText(token.children)
    : token.type === 'softbreak' || token.type === 'hardbreak' ? '\n'
      : token.type === 'text' || token.type === 'code_inline' ? token.content : '').join('') ?? '';
}

function linkNode(url: string, open: (url: string) => void) {
  const link = document.createElement('a');
  // The guest sandbox cannot open tabs; only explicit activation asks the host to navigate.
  link.setAttribute('role', 'link');
  link.title = url;
  link.tabIndex = 0;
  link.addEventListener('click', event => { if (event.isTrusted && event.button === 0) open(url); });
  link.addEventListener('keydown', event => {
    if (event.isTrusted && event.key === 'Enter' && !event.repeat) { event.preventDefault(); open(url); }
  });
  return link;
}

type LinkActions = { open: (url: string) => void; resolve: (destination: string) => string | null };

function appendTokens(root: HTMLElement, tokens: Token[], locale: InterfaceLanguage, links?: LinkActions, skip = 0) {
  const stack = [root];
  for (const [index, token] of tokens.entries()) {
    const parent = stack.at(-1)!;
    if (token.nesting === -1) { stack.pop(); continue; }
    if (token.nesting === 1) {
      const destination = token.type === 'link_open' ? links?.resolve(String(token.attrGet('href') ?? '')) : null;
      const node = destination && links ? linkNode(destination, links.open)
        : !token.hidden && tags.has(token.tag) ? document.createElement(token.tag) : null;
      if (node) {
        if (token.type === 'ordered_list_open') {
          const start = String(token.attrGet('start') ?? '');
          if (/^\d{1,9}$/.test(start)) node.setAttribute('start', start);
        }
        if (token.type === 'table_open') {
          const scroll = document.createElement('div');
          scroll.className = 'ap-doc-table';
          scroll.tabIndex = 0;
          scroll.setAttribute('role', 'group');
          scroll.setAttribute('aria-label', { en: 'Scrollable table', ru: 'Прокручиваемая таблица', 'zh-CN': '可滚动表格' }[locale]);
          scroll.append(node); parent.append(scroll);
        } else parent.append(node);
      }
      stack.push(node ?? parent);
      continue;
    }
    switch (token.type) {
      case 'inline': {
        const children = token.children ?? [];
        const marker = tokens[index - 2]?.type === 'list_item_open'
          && tokens[index - 1]?.type === 'paragraph_open'
          && /^\[([ xX])\][ \t]+/.exec(token.content);
        const first = children[0];
        if (marker && first?.type === 'text' && first.content.startsWith(marker[0])) {
          const check = document.createElement('input');
          check.type = 'checkbox';
          check.disabled = true;
          check.checked = marker[1].toLowerCase() === 'x';
          check.setAttribute('aria-label', checkLabels[locale]);
          parent.closest('li')?.classList.add('ap-doc-task');
          parent.append(check);
          appendTokens(parent, children, locale, links, marker[0].length);
        } else appendTokens(parent, children, locale, links);
        break;
      }
      case 'text': parent.append(token.content.slice(index === 0 ? skip : 0)); break;
      case 'image': parent.append(alternateText(token.children)); break;
      case 'softbreak': parent.append('\n'); break;
      case 'hardbreak': parent.append(document.createElement('br')); break;
      case 'hr': parent.append(document.createElement('hr')); break;
      case 'code_inline':
      case 'fence':
      case 'code_block': {
        const code = document.createElement('code');
        code.textContent = token.content;
        if (token.type === 'code_inline') parent.append(code);
        else { const pre = document.createElement('pre'); pre.append(code); parent.append(pre); }
        break;
      }
    }
  }
}

export function renderDocumentMarkdown(root: HTMLElement, tokens: Token[], locale: InterfaceLanguage, open?: (url: string) => void) {
  const resolved = new Map<string, string | null>();
  const links = open && { open, resolve(destination: string) {
    const cached = resolved.get(destination);
    if (cached !== undefined) return cached;
    const url = webDocumentUrl(destination);
    resolved.set(destination, url);
    return url;
  } };
  appendTokens(root, tokens, locale, links);
}
