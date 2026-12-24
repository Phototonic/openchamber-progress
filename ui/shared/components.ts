// DOM building blocks shared by the three surfaces. Every string lands through textContent.
import { mountButton } from '@openchamber/sdk/ui';
import type { InterfaceLanguage } from './i18n.ts';
import { absoluteTime, elapsedText, relativeAge } from './format.ts';
import { EMPTY_LIVE, sessionLabel, type LiveSnapshot, type SessionLabel, type SessionSource, type SessionTool } from './live.ts';
import { elapsedAt, type ItemView, type PlanDetail, type PlanView } from './model.ts';
import { statusMark } from './primitives.ts';
import type { DeviceView } from './model.ts';
import type { Replies } from './needs-you-reply.ts';
import { quietDays, quietLabel } from './quiet-plans.ts';
import type { ChildNeedsYou } from './child-plan-progress.ts';
import { say } from './view-copy.ts';

/** `applyDeviceHooks` (phone-layout.ts) applies these to the document element from the host's ready
 * device hints; CSS remains responsive without hints.
 * Content/map owners consume the same attributes/variables, never introduce another layout owner.
 */
export const PHONE_LAYOUT_HOOKS = Object.freeze({
  formFactor: 'data-device-form-factor', pointer: 'data-device-pointer',
  safeTop: '--ap-safe-top', safeRight: '--ap-safe-right', safeBottom: '--ap-safe-bottom',
  safeLeft: '--ap-safe-left', keyboard: '--ap-keyboard-height',
});
export const ATTENTION_HOOKS = Object.freeze({
  inbox: 'needs-you-inbox', count: 'needs-you-count', alsoBlocked: 'also-blocked', pending: 'delegation-pending', refused: 'delegation-refused',
});

export interface Env {
  device?: DeviceView;
  locale: InterfaceLanguage;
  now: number;
  /** Monotonic time of this paint (performance.now), for elapsed labels. */
  mono: number;
  live: LiveSnapshot;
  /** The service's verified source binding, or null. Navigation requires a match. */
  boundSource: string | null;
  /** Recorded sources the store does not mark verified; their plans show an unverified identity. */
  unverifiedSources: ReadonlySet<string>;
  /** Citation readings show descriptive labels instead of internal identifiers. */
  hideIdentifiers?: boolean;
  /** The last read succeeded and capture is on; together with an active plan this gates motion. */
  view: { fresh: boolean; captureEnabled: boolean };
  childNeedsYou?: ChildNeedsYou;
  /** What a proven running session's latest tool call is right now, not as of this paint (latest-call.ts). Absent: no line. */
  latestCall?: (source: SessionSource) => SessionTool | null;
  openSession?: (sessionId: string) => void;
  /** Answers typed in Needs you; absent where the frame offers none. */
  reply?: Replies;
  openDocumentUrl?: (url: string) => void;
  /** For explicit activation of an admitted live session link. */
  openLinkedWorkUrl?: (url: string) => void;
}

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = ''): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

export const testid = <T extends HTMLElement>(node: T, id: string) => { node.dataset.testid = id; return node; };

export function age(iso: string, env: Env, prefix = '', compact = false) {
  const t = el('time');
  t.dateTime = iso;
  t.dataset.age = prefix;
  if (compact) t.dataset.ageCompact = '';
  t.title = absoluteTime(iso, env.locale);
  t.textContent = `${prefix}${relativeAge(iso, env.now, env.locale, compact ? 'narrow' : 'long')}`;
  return t;
}

export function quietAge(plan: Pick<PlanView, 'lifecycle' | 'reportedAt'>, env: Env) {
  const days = quietDays(plan, env.now);
  if (days === null) return null;
  const node = testid(el('time', 'ap-note', quietLabel(days, env.locale)), 'quiet-plan-age');
  node.dateTime = plan.reportedAt;
  node.title = absoluteTime(plan.reportedAt, env.locale);
  return node;
}

export const elapsedLabelText = (kind: string | undefined, ms: number, locale = 'en') => {
  const text = elapsedText(ms, locale);
  return text === null ? say('time unknown', locale) : kind === 'lower-bound' ? `${text}+` : text;
};

/**
 * How long a working task has been reported in progress, for the Now callout and Work Status.
 * Only for a working task of an active plan whose reply carried timing; a missing entry says the
 * start is unknown instead of showing zero. Ticks in place (refreshLabels).
 */
export function elapsedLabel(plan: PlanView, item: ItemView, detail: PlanDetail, env: Env) {
  if (plan.lifecycle !== 'active' || item.kind !== 'task' || item.status !== 'working' || !detail.timing) return null;
  const a = detail.timing[item.id];
  const t = testid(el('time', 'ap-elapsed'), `elapsed-${item.id}`);
  if (!a) {
    t.dataset.kind = 'unknown';
    t.dataset.elapsedUnknown = 'working';
    t.textContent = say('time unknown', env.locale);
    t.title = say('The progress service could not tell when this task was reported in progress.', env.locale);
    return t;
  }
  t.dateTime = a.since;
  t.dataset.kind = a.kind;
  t.dataset.elapsed = String(a.elapsedAtRead);
  t.dataset.received = String(a.receivedAt);
  const at = absoluteTime(a.since, env.locale);
  t.title = say(a.kind === 'exact' ? 'Reported in progress at {at}' : 'Observed in progress by {at}; start unknown', env.locale, { at });
  t.textContent = elapsedLabelText(a.kind, elapsedAt(a, env.mono), env.locale);
  return t;
}

/**
 * Re-labels every age and elapsed time in place without repainting the view; text changes only
 * when the label differs. Elapsed time comes from each label's anchor, not from counted ticks.
 */
export function refreshLabels(root: ParentNode, locale: string, now = Date.now(), mono = performance.now()) {
  // Only time text moves here. Activity and run state never change from elapsed time: no label
  // expires, so a steady Running row stays Running until the host reports something else.
  for (const t of root.querySelectorAll<HTMLTimeElement>('time[data-age]')) {
    const text = `${t.dataset.age ?? ''}${relativeAge(t.dateTime, now, locale, t.dataset.ageCompact !== undefined ? 'narrow' : 'long')}`;
    if (t.textContent !== text) t.textContent = text;
    t.title = absoluteTime(t.dateTime, locale);
  }
  for (const t of root.querySelectorAll<HTMLTimeElement>('time[data-elapsed]')) {
    const text = elapsedLabelText(t.dataset.kind, Number(t.dataset.elapsed) + Math.max(0, mono - Number(t.dataset.received)), locale);
    if (t.textContent !== text) t.textContent = text;
    if (t.dataset.untitled !== undefined) continue;
    const at = absoluteTime(t.dateTime, locale);
    t.title = say(t.dataset.blockedTime !== undefined
      ? t.dataset.kind === 'exact' ? 'Reported blocked at {at}. Counts reported status, not activity.' : 'Already reported blocked at {at}; the start is earlier and unknown.'
      : t.dataset.kind === 'exact' ? 'Reported in progress at {at}' : 'Observed in progress by {at}; start unknown', locale, { at });
  }
  for (const t of root.querySelectorAll<HTMLElement>('[data-elapsed-unknown]')) {
    const kind = t.dataset.elapsedUnknown;
    t.textContent = say(kind === 'working' ? 'time unknown' : kind === 'unknown' ? 'Unknown' : 'Unavailable', locale);
    t.title = say(kind === 'working' ? 'The progress service could not tell when this task was reported in progress.'
      : kind === 'unknown' ? 'The progress service couldn’t tell when this task was reported blocked.' : 'This progress service doesn’t report waiting times.', locale);
  }
}

/**
 * A task's status mark (primitives.ts), named for assistive technology. Keeps the `ap-glyph` row
 * hook; a working task is "Reported working", never "Running".
 */
export function glyph(status: ItemView['status'], locale = 'en') {
  return statusMark(status, { className: 'ap-glyph', locale });
}

export function chip(state: string, tone: 'info' | 'warning' | 'neutral', name?: string) {
  const c = el('span', 'ap-chip');
  const dot = el('span', 'ap-dot');
  dot.dataset.tone = tone;
  dot.setAttribute('aria-hidden', 'true');
  c.append(dot);
  if (name) c.append(el('b', '', name), el('span', 'ap-chip-state', state));
  else c.append(el('b', '', state));
  return c;
}

/**
 * Host session titles and live state belong only to plans of the verified bound source; a foreign
 * or unverified plan's same-ID session must not borrow them (Readiness, Task view, rows, Sessions).
 */
export const trustedSource = (plan: PlanView, env: Env) => env.boundSource !== null && plan.sourceId === env.boundSource;

/**
 * Wrapped meta lines never start with a separator: each item that begins a line (after layout,
 * before paint) carries `data-line-start`, which drops its "·". The mark is drawn in the gap, out of
 * flow, so marking never changes where a line wraps. Without ResizeObserver every mark stays.
 */
export function markLineStarts(meta: HTMLElement) {
  if (typeof ResizeObserver !== 'function') return;
  const mark = () => {
    let bottom = -Infinity;
    for (const item of Array.from(meta.children) as HTMLElement[]) {
      const r = item.getBoundingClientRect();
      if (!r.width && !r.height) continue;
      // Items of one line overlap vertically (centred); the next line starts below the last bottom.
      const start = r.top >= bottom - 1;
      bottom = start ? r.bottom : Math.max(bottom, r.bottom);
      item.toggleAttribute('data-line-start', start);
    }
  };
  // A repaint replaces the header; the replaced line's observer stops once it has left the page.
  let attached = false;
  const observer = new ResizeObserver(() => { if (meta.isConnected) { attached = true; mark(); } else if (attached) observer.disconnect(); });
  observer.observe(meta);
  for (const item of Array.from(meta.children)) observer.observe(item);
}
/** Hidden same-origin fixture/host frames can report a provisional 300 px viewport.
 * Do not turn that unallocated size into a latched choice. Cross-origin guests have no
 * frameElement and use their ordinary allocated viewport. */
export function narrowSurface() {
  return window.innerWidth > 0 && window.innerWidth < 320 && window.frameElement?.getBoundingClientRect().width !== 0;
}

/**
 * Session names from the current host only for a plan of the verified bound source; a foreign or
 * unverified same-ID session keeps a plain recorded-session label.
 */
export function recordedLabel(plan: PlanView, env: Env): SessionLabel {
  const live = trustedSource(plan, env) ? env.live : EMPTY_LIVE;
  return (id, grammar) => sessionLabel(id, live, env.locale, grammar, env.hideIdentifiers);
}

export function button(parent: Element, id: string, label: string, onClick: () => void, variant: 'ghost' | 'outline' | 'secondary' | 'default' | 'destructive' = 'outline', disabled = false) {
  const holder = testid(el('span'), id);
  mountButton(holder, { label, variant, size: variant === 'default' || variant === 'destructive' ? 'sm' : 'xs', onClick, disabled });
  parent.append(holder);
  return holder;
}
