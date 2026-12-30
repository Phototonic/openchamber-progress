// One quiet line, "Latest: edit · src/pages/home.tsx", for a session whose assignment or run is already proven and
// running. Whoever proves it makes the line; this file only words the host's current reading of that one session.
// It changes with every tool call, so between paints only its text changes (docs/ui/shared.md, Repainting).
import type { Env } from './components.ts';
import type { InterfaceLanguage } from './i18n.ts';
import { sessionsCurrent, sessionTool, type LiveSnapshot, type SessionSource, type SessionTool } from './live.ts';

/** What that session reports now, or null: not running, not in a complete current snapshot, or without a call. */
export function latestCall(source: SessionSource, live: LiveSnapshot): SessionTool | null {
  const stream = live.sessions.get(source.project);
  if (!stream || !sessionsCurrent(stream)) return null;
  const records = stream.records.filter(record => record.id === source.session);
  return records.length === 1 && records[0]!.archivedAt === null ? sessionTool(records[0]!) : null;
}

const WORD: Record<InterfaceLanguage, { label: string; before: string }> = {
  en: { label: 'Latest', before: 'Latest: ' }, ru: { label: 'Последнее', before: 'Последнее: ' }, 'zh-CN': { label: '最近', before: '最近：' },
};

const node = (tag: string, className: string, text = '') => { const n = document.createElement(tag); n.className = className; n.textContent = text; return n; };

/** The call's words. The path is cut on its left, so the file name stays readable; the title and the text itself are whole. */
function callNode(before = '') {
  const line = node('span', 'ap-latest'), call = node('span', 'ap-latest-call', before), target = node('span', 'ap-latest-target'), path = node('bdi', 'ap-latest-path');
  path.dir = 'ltr';
  call.append(node('bdi', 'ap-latest-name'), node('span', 'ap-latest-sep'));
  target.append(path);
  line.append(call, target);
  return line;
}

const put = (holder: HTMLElement, name: string, text: string) => {
  const part = holder.querySelector<HTMLElement>(`.ap-latest-${name}`)!;
  if (part.textContent !== text) part.textContent = text;
};
function write(holder: HTMLElement, call: SessionTool | null) {
  const target = call?.target ?? '';
  put(holder, 'name', call?.name ?? ''); put(holder, 'sep', target ? ' · ' : ''); put(holder, 'path', target);
  const line = holder.querySelector<HTMLElement>('.ap-latest')!;
  if (!target) line.removeAttribute('title');
  else if (line.title !== target) line.title = target;
}

/** Makes `holder` the line of one session: hidden until that session reports a call. */
function bind<T extends HTMLElement>(holder: T, source: SessionSource, env: Env) {
  holder.dataset.latestProject = source.project; holder.dataset.latestSession = source.session;
  const call = env.latestCall?.(source) ?? null;
  holder.hidden = !call;
  write(holder, call);
  return holder;
}

/** The line on its own, below `lead` where nothing near it names the session. */
export function latestLine(source: SessionSource, env: Env, lead = '') {
  const holder = node('div', 'ap-latest-line');
  if (lead) holder.append(node('p', 'ap-latest-lead', lead));
  holder.append(callNode(WORD[env.locale].before));
  return bind(holder, source, env);
}

/**
 * The line inside a row or card that is itself a control. A screen reader takes the control's name from its content and
 * may read a focused one again whenever that changes, so the line stays out of the name; the opened facts say it.
 */
export function latestRowLine(source: SessionSource, env: Env) {
  const line = callNode(WORD[env.locale].before);
  line.classList.add('ap-latest-row');
  line.setAttribute('aria-hidden', 'true');
  const holder = node('span', 'ap-latest-line');
  holder.append(line);
  return bind(holder, source, env);
}

/** The same reading as one term and value of an opened row's or card's facts. */
export function latestFact(source: SessionSource, env: Env) {
  const pair = node('div', ''), value = document.createElement('dd');
  value.append(callNode());
  pair.append(node('dt', '', WORD[env.locale].label), value);
  return bind(pair, source, env);
}

/**
 * Writes the current readings into the lines already on screen. A reading that is gone leaves its line blank at the same
 * height until the next paint takes it out, so nothing moves. True when a paint is needed: a line needs room that is not
 * there yet, or the reader is selecting its text, which a write would lose.
 */
export function refreshLatestCalls(root: ParentNode, live: LiveSnapshot): boolean {
  let paint = false;
  for (const holder of root.querySelectorAll<HTMLElement>('[data-latest-session]')) {
    const call = latestCall({ project: holder.dataset.latestProject!, session: holder.dataset.latestSession! }, live);
    if (holder.hidden) { if (call) paint = true; continue; }
    if (call && holder.querySelector('.ap-latest-path')!.textContent === (call.target ?? '') && holder.querySelector('.ap-latest-name')!.textContent === call.name) continue;
    const selection = document.getSelection?.();
    if (call && selection && !selection.isCollapsed && selection.rangeCount > 0 && selection.getRangeAt(0).intersectsNode(holder)) { paint = true; continue; }
    write(holder, call);
    holder.toggleAttribute('data-blank', !call);
  }
  return paint;
}
