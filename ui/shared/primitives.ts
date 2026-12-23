// Presentation primitives shared by the three surfaces (docs/ui/shared.md Shared primitives): status
// marks, state chips, the segmented progress bar, the ⓘ info disclosure, the ⋯ plan-actions menu
// and compact warnings. Presentation only: no reads, timers, storage or reading state. Every
// string lands through textContent; colours come from host tokens in style.ts.
// Kept apart from components.ts so a guest (or a test supplement) can mount a primitive without
// the whole plan view; it depends only on the SDK kit.
import { mountMenu, type MenuHandle, type MenuItem } from '@openchamber/sdk/ui';
import { resolveLanguage, type InterfaceLanguage } from './i18n.ts';

const SVG = 'http://www.w3.org/2000/svg';

function node<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = ''): HTMLElementTagNameMap[K] {
  const n = document.createElement(tag);
  if (className) n.className = className;
  if (text) n.textContent = text;
  return n;
}

/** One SVG shape: [element, attributes]. `cut` parts are drawn in the background colour. */
type Part = [tag: 'circle' | 'path', attrs: Record<string, string | number>, role?: 'cut' | 'core'];

const RING: Part = ['circle', { cx: 8, cy: 8, r: 6.2, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.6 }];
const DISC: Part = ['circle', { cx: 8, cy: 8, r: 7, fill: 'currentColor' }];
const LINE = { fill: 'none', stroke: 'currentColor', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' } as const;

/**
 * Task and readiness states a mark can show. Recorded statuses keep their own names; `ready` and
 * `waiting` are the readiness classes of an active plan's pending task (recorded prerequisites only).
 * `unknown` is a state that was asked for and could not be told.
 */
export type MarkStatus = 'pending' | 'working' | 'blocked' | 'done' | 'skipped' | 'ready' | 'waiting' | 'unknown';

/** One distinct shape per state, so colour is never the only difference. */
const MARK_SHAPES: Record<MarkStatus, Part[]> = {
  done: [DISC, ['path', { d: 'M4.9 8.3l2.1 2.1 4.1-4.5', ...LINE, 'stroke-width': 1.8 }, 'cut']],
  working: [RING, ['circle', { cx: 8, cy: 8, r: 3, fill: 'currentColor' }, 'core']],
  blocked: [DISC, ['path', { d: 'M8 4.2v4.5', ...LINE, 'stroke-width': 2 }, 'cut'], ['circle', { cx: 8, cy: 11.5, r: 1.15, fill: 'currentColor' }, 'cut']],
  pending: [RING],
  skipped: [['circle', { cx: 8, cy: 8, r: 6.2, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.6, 'stroke-dasharray': '2.4 2' }], ['path', { d: 'M5.2 8h5.6', ...LINE, 'stroke-width': 1.6 }]],
  ready: [RING, ['path', { d: 'M6.7 5.3v5.4L10.8 8z', fill: 'currentColor' }]],
  waiting: [RING, ['path', { d: 'M8 5.1V8l1.9 1.3', ...LINE, 'stroke-width': 1.4 }]],
  unknown: [['circle', { cx: 8, cy: 8, r: 6.2, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.6, 'stroke-dasharray': '2.4 2' }], ['path', { d: 'M6.4 6.5a1.6 1.6 0 1 1 2.4 1.4c-.5.3-.8.6-.8 1.1', ...LINE, 'stroke-width': 1.3 }], ['circle', { cx: 8, cy: 10.9, r: 0.8, fill: 'currentColor' }]],
};

/**
 * Spoken name of a mark that has no adjacent equivalent text. A task is "In progress", never
 * "Running": only sessions and sub-agents are observed running.
 */
export const MARK_LABEL: Record<MarkStatus, string> = {
  pending: 'Pending',
  working: 'In progress',
  blocked: 'Blocked',
  done: 'Done',
  skipped: 'Skipped',
  ready: 'Ready to start',
  waiting: 'Waiting on earlier tasks',
  unknown: 'Unknown',
};
const LABELS: Record<InterfaceLanguage, { marks: Record<MarkStatus, string>; actions: string }> = {
  en: { marks: MARK_LABEL, actions: 'Plan actions' },
  ru: { marks: { pending: 'Не начата', working: 'В работе', blocked: 'Заблокирована', done: 'Выполнена', skipped: 'Пропущена', ready: 'Готова к началу', waiting: 'Ждёт предыдущие задачи', unknown: 'Неизвестно' }, actions: 'Действия с планом' },
  'zh-CN': { marks: { pending: '未开始', working: '进行中', blocked: '受阻', done: '已完成', skipped: '已跳过', ready: '已就绪', waiting: '等待前置任务', unknown: '未知' }, actions: '计划操作' },
};

/** Plain interface icons (never status). Decorative unless given a name. */
export type IconName = 'info' | 'more' | 'settings' | 'chevron-down' | 'close' | 'warning' | 'copy' | 'external' | 'filter' | 'issue' | 'change' | 'plan' | 'folder' | 'plug' | 'record' | 'pause';

const ICON_SHAPES: Record<IconName, Part[]> = {
  info: [['circle', { cx: 8, cy: 8, r: 6.3, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.4 }], ['path', { d: 'M8 7.3v3.6', ...LINE, 'stroke-width': 1.6 }], ['circle', { cx: 8, cy: 5.1, r: 0.95, fill: 'currentColor' }]],
  more: [['circle', { cx: 3.5, cy: 8, r: 1.3, fill: 'currentColor' }], ['circle', { cx: 8, cy: 8, r: 1.3, fill: 'currentColor' }], ['circle', { cx: 12.5, cy: 8, r: 1.3, fill: 'currentColor' }]],
  settings: [['path', { d: 'M6.5 2h3l.5 2 1 .6 2-.6 1.5 2.6L13 8l.1 1.2 1.4 1.3-1.5 2.6-2-.6-1 .6-.5 2h-3L6 13l-1-.5-2 .6-1.5-2.6L3 9.2 3 8 1.5 6.6 3 4l2 .6L6 4z', ...LINE, 'stroke-width': 1.2 }], ['circle', { cx: 8, cy: 8.5, r: 2, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.3 }]],
  'chevron-down': [['path', { d: 'M4.5 6.2 8 9.8l3.5-3.6', ...LINE, 'stroke-width': 1.6 }]],
  close: [['path', { d: 'm4 4 8 8M12 4l-8 8', ...LINE, 'stroke-width': 1.6 }]],
  warning: [['path', { d: 'M8 2.4 14.2 13H1.8z', ...LINE, 'stroke-width': 1.4 }], ['path', { d: 'M8 6.4v3', ...LINE, 'stroke-width': 1.6 }], ['circle', { cx: 8, cy: 11.2, r: 0.9, fill: 'currentColor' }]],
  filter: [['path', { d: 'M2.5 4.5h11M4.5 8h7M6.5 11.5h3', ...LINE, 'stroke-width': 1.6 }]],
  copy: [['path', { d: 'M5.5 5.5h8v8h-8z', ...LINE, 'stroke-width': 1.4 }], ['path', { d: 'M10.5 3.6V2.3H2.5v8.2h1.4', ...LINE, 'stroke-width': 1.4 }]],
  external: [['path', { d: 'M9 2.8h4.2V7M13 3 7.6 8.4M11.5 9.6v2.6a1 1 0 0 1-1 1H3.8a1 1 0 0 1-1-1V5.5a1 1 0 0 1 1-1h2.6', ...LINE, 'stroke-width': 1.4 }]],
  // Setup screens.
  plan: [['path', { d: 'm2.2 4.3 1.2 1.2 2-2.3M2.2 11l1.2 1.2 2-2.3M8 4.4h5.8M8 11.1h5.8', ...LINE, 'stroke-width': 1.5 }]],
  folder: [['path', { d: 'M2 4.6a1.2 1.2 0 0 1 1.2-1.2h2.9l1.5 1.7h5.2A1.2 1.2 0 0 1 14 6.3v5.1a1.2 1.2 0 0 1-1.2 1.2H3.2A1.2 1.2 0 0 1 2 11.4z', ...LINE, 'stroke-width': 1.4 }]],
  plug: [['path', { d: 'M5.9 2.2v3M10.1 2.2v3M4 5.2h8v2.3a4 4 0 0 1-8 0zM8 11.5v2.4', ...LINE, 'stroke-width': 1.4 }]],
  record: [['circle', { cx: 8, cy: 8, r: 5.8, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.4 }], ['circle', { cx: 8, cy: 8, r: 2.5, fill: 'currentColor' }]],
  pause: [['path', { d: 'M5.9 4v8M10.1 4v8', ...LINE, 'stroke-width': 1.8 }]],
  // Linked-work kind cues: an issue ring, and a change (pull, merge or change request) glyph.
  issue: [['circle', { cx: 8, cy: 8, r: 5.6, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.4 }], ['circle', { cx: 8, cy: 8, r: 1.5, fill: 'currentColor' }]],
  change: [['circle', { cx: 4.5, cy: 3.8, r: 1.6, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.3 }], ['circle', { cx: 4.5, cy: 12.2, r: 1.6, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.3 }], ['circle', { cx: 11.5, cy: 12.2, r: 1.6, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.3 }], ['path', { d: 'M4.5 5.4v5.2M11.5 10.6V6.8a2 2 0 0 0-2-2H7.6M9 3.2 7.4 4.8 9 6.4', ...LINE, 'stroke-width': 1.3 }]],
};

/** A decorative inline SVG: hidden from accessibility, never focusable. */
function svg(parts: Part[], className: string) {
  const s = document.createElementNS(SVG, 'svg');
  s.setAttribute('class', className);
  s.setAttribute('viewBox', '0 0 16 16');
  s.setAttribute('aria-hidden', 'true');
  s.setAttribute('focusable', 'false');
  for (const [tag, attrs, role] of parts) {
    const p = document.createElementNS(SVG, tag);
    for (const [k, v] of Object.entries(attrs)) p.setAttribute(k, String(v));
    if (role) p.setAttribute('class', `ap-mark-${role}`);
    s.append(p);
  }
  return s;
}

export interface MarkOptions {
  locale?: string;
  /** Spoken name; defaults to MARK_LABEL. Ignored when decorative. */
  label?: string;
  /** True when adjacent text already says the status: the mark is then hidden from accessibility. */
  decorative?: boolean;
  /** Extra class names on the root (for example `ap-glyph` for existing row hooks). */
  className?: string;
}

/**
 * Status mark: `<span data-testid="status-mark" data-status>` around a decorative SVG. Named
 * (`role="img"`) unless `decorative`; never a tab stop.
 */
export function statusMark(status: MarkStatus, options: MarkOptions = {}): HTMLSpanElement {
  const root = node('span', `ap-mark${options.className ? ` ${options.className}` : ''}`);
  root.dataset.testid = 'status-mark';
  root.dataset.status = status;
  if (options.decorative) root.setAttribute('aria-hidden', 'true');
  else {
    root.setAttribute('role', 'img');
    root.setAttribute('aria-label', options.label ?? LABELS[resolveLanguage('auto', options.locale ?? 'en')].marks[status]);
  }
  root.append(svg(MARK_SHAPES[status], 'ap-mark-svg'));
  return root;
}

/** Interface icon (not a status). Decorative unless `label` is given. */
export function icon(name: IconName, label?: string): HTMLSpanElement {
  const root = node('span', 'ap-icon');
  root.dataset.icon = name;
  if (label) { root.setAttribute('role', 'img'); root.setAttribute('aria-label', label); }
  else root.setAttribute('aria-hidden', 'true');
  root.append(svg(ICON_SHAPES[name], 'ap-icon-svg'));
  return root;
}

export interface StateChipOptions {
  locale?: string;
  /** The state this chip counts; also its mark. */
  state: MarkStatus;
  /** Whole-plan count; a zero chip is not drawn. */
  count: number;
  /** State word shown after the count, e.g. "Needs you". */
  label: string;
  /** Interactive chips only: whether this state is the current filter. */
  pressed?: boolean;
  /** Present → a native toggle button (Enter/Space/click activate once). Absent → informational text. */
  onToggle?: () => void;
}

/**
 * One state count. Interactive: the root is a native `<button aria-pressed>` whose name is its
 * visible text ("1 Needs you"). Informational: a plain `<span>` with no role or tab stop.
 * Returns null for a zero count: zero chips are absent, not hidden.
 */
export function stateChip(options: StateChipOptions): HTMLButtonElement | HTMLSpanElement | null {
  const count = Math.max(0, Math.trunc(options.count));
  if (!Number.isFinite(count) || count === 0) return null;
  const root = options.onToggle ? node('button', 'ap-state-chip') : node('span', 'ap-state-chip');
  root.dataset.testid = 'state-chip';
  root.dataset.state = options.state;
  root.dataset.count = String(count);
  const locale = resolveLanguage('auto', options.locale ?? 'en');
  root.append(statusMark(options.state, { decorative: true, locale }), node('b', 'ap-state-chip-n', new Intl.NumberFormat(locale, { useGrouping: locale !== 'en' }).format(count)), node('span', 'ap-state-chip-label', options.label));
  if (root instanceof HTMLButtonElement) {
    root.type = 'button';
    root.setAttribute('aria-pressed', String(Boolean(options.pressed)));
    const run = options.onToggle!;
    root.addEventListener('click', () => run());
  }
  return root;
}

export interface BarCounts { done: number; total: number; working: number; blocked: number }

/**
 * The segmented progress bar: done, reported working and blocked over the task total; the track is
 * the rest. Decorative segments carry `data-status` for tests; the bar's accessible name is the
 * caller's summary sentence. Static widths, never animated. Null when there is nothing to divide
 * (no zero-denominator percentage).
 */
export function segmentedBar(counts: BarCounts, label: string): HTMLDivElement | null {
  const total = Number.isFinite(counts.total) ? counts.total : 0;
  if (total <= 0) return null;
  const bar = node('div', 'ap-seg');
  bar.dataset.testid = 'progress-bar';
  bar.setAttribute('role', 'img');
  bar.setAttribute('aria-label', label);
  for (const [k, n] of [['done', counts.done], ['working', counts.working], ['blocked', counts.blocked]] as const) {
    if (!(n > 0)) continue;
    const seg = node('i');
    seg.dataset.k = k;
    seg.dataset.status = k;
    seg.setAttribute('aria-hidden', 'true');
    seg.style.width = `${(Math.min(n, total) / total) * 100}%`;
    bar.append(seg);
  }
  return bar;
}

let infoCount = 0;

export interface InfoOptions {
  /** Contextual accessible name of the trigger, e.g. "About readiness". */
  label: string;
  /** Explanation; strings become paragraphs. Literal text only. */
  content: string | string[] | Node;
  /**
   * Initial state, for an owner that keeps it across a repaint of the same reading. Content opened
   * before the root is attached is positioned once it is attached (within about a second; a later
   * `open()` positions it again).
   */
  open?: boolean;
  /** Called after a user action opens or closes it. */
  onToggle?: (open: boolean) => void;
}

export interface InfoHandle {
  root: HTMLSpanElement;
  trigger: HTMLButtonElement;
  content: HTMLDivElement;
  isOpen: () => boolean;
  open: () => void;
  close: () => void;
  /** Closes and removes every listener; the root stays wherever the owner put it. */
  dispose: () => void;
}

/**
 * The ⓘ info disclosure for generic caveats (never warnings, which stay visible). A native button
 * opens it on keyboard focus (without moving focus) or click; the content follows the trigger in
 * Tab order, so its controls are reachable. Escape closes and keeps focus on the trigger without
 * reopening it; focus leaving or an outside press dismisses. Not a dialog: no focus trap. Not a
 * host popup: no `aria-haspopup`, so it never defers the frame's repaint.
 */
export function infoDisclosure(options: InfoOptions): InfoHandle {
  const id = `ap-info-${infoCount += 1}`;
  const root = node('span', 'ap-info');
  root.dataset.testid = 'info-disclosure';
  const trigger = node('button', 'ap-info-btn');
  trigger.type = 'button';
  trigger.dataset.testid = 'info-trigger';
  trigger.setAttribute('aria-label', options.label);
  trigger.setAttribute('aria-controls', id);
  trigger.setAttribute('aria-expanded', 'false');
  // The explanation is also the trigger's description, so it is spoken on focus.
  trigger.setAttribute('aria-describedby', id);
  trigger.append(icon('info'));
  const content = node('div', 'ap-info-content');
  content.id = id;
  content.dataset.testid = 'info-content';
  content.hidden = true;
  // Pressing on the text (to select or copy it) keeps focus inside, so it stays open.
  content.tabIndex = -1;
  const body = options.content;
  if (typeof body === 'string' || Array.isArray(body)) for (const p of typeof body === 'string' ? [body] : body) content.append(node('p', '', p));
  else content.append(body);
  root.append(trigger, content);

  let isOpen = false;
  let disposed = false;
  // A pointer press focuses the trigger first; its click (not that focus) decides.
  let pressing = false;
  // After Escape the trigger keeps focus; that is not a fresh focus, so it must not reopen.
  let quiet = false;

  const onOutside = (event: Event) => {
    if (!root.isConnected) { setOpen(false, false); return; }
    if (event.target instanceof Node && root.contains(event.target)) return;
    setOpen(false, true);
  };
  const place = () => {
    content.style.removeProperty('--ap-info-shift');
    const r = content.getBoundingClientRect();
    const max = document.documentElement.clientWidth - 8;
    const shift = r.right > max ? Math.max(8 - r.left, max - r.right) : r.left < 8 ? 8 - r.left : 0;
    if (shift) content.style.setProperty('--ap-info-shift', `${Math.round(shift)}px`);
  };
  // Opened before the owner attached the root (a restored-open repaint): place it once it is in
  // the document. A short, bounded frame wait; nothing keeps running for a root never attached.
  let pending = 0;
  const unschedule = () => { if (pending) cancelAnimationFrame(pending); pending = 0; };
  const placeWhenAttached = () => {
    if (root.isConnected) { unschedule(); place(); return; }
    if (pending) return;
    let frames = 0;
    const step = () => {
      pending = 0;
      if (disposed || !isOpen) return;
      if (root.isConnected) place();
      else if (++frames < 60) pending = requestAnimationFrame(step);
    };
    pending = requestAnimationFrame(step);
  };
  const onResize = () => { if (isOpen && !disposed) placeWhenAttached(); };
  function setOpen(next: boolean, user: boolean) {
    if (disposed || next === isOpen) return;
    isOpen = next;
    content.hidden = !next;
    trigger.setAttribute('aria-expanded', String(next));
    root.toggleAttribute('data-open', next);
    if (next) {
      document.addEventListener('pointerdown', onOutside, true);
      // The frame can narrow while an explanation stays open: re-place it on every resize.
      addEventListener('resize', onResize);
      placeWhenAttached();
    } else {
      document.removeEventListener('pointerdown', onOutside, true);
      removeEventListener('resize', onResize);
      unschedule();
    }
    if (user) options.onToggle?.(next);
  }

  trigger.addEventListener('pointerdown', () => { pressing = true; });
  trigger.addEventListener('focus', () => {
    if (pressing || quiet) return;
    setOpen(true, true);
  });
  trigger.addEventListener('blur', () => { quiet = false; pressing = false; });
  trigger.addEventListener('click', () => {
    pressing = false;
    quiet = false;
    setOpen(!isOpen, true);
  });
  root.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !isOpen) return;
    event.preventDefault();
    event.stopPropagation();
    quiet = true;
    setOpen(false, true);
    if (document.activeElement !== trigger) trigger.focus({ preventScroll: true });
  });
  root.addEventListener('focusout', (event) => {
    if (!isOpen) return;
    const next = (event as FocusEvent).relatedTarget;
    if (next instanceof Node && root.contains(next)) return;
    setOpen(false, true);
  });
  if (options.open) setOpen(true, false);

  return {
    root, trigger, content,
    isOpen: () => isOpen,
    // Already open (for example restored open, then attached late): position it again.
    open: () => { if (isOpen && !disposed) placeWhenAttached(); else setOpen(true, false); },
    close: () => setOpen(false, false),
    dispose: () => { setOpen(false, false); disposed = true; },
  };
}

export interface PlanActionsOptions {
  locale?: string;
  items: MenuItem[];
  onSelect: (id: string) => void;
  /** Accessible name of the ⋯ trigger. */
  label?: string;
}

export interface PlanActionsHandle {
  root: HTMLDivElement;
  menu: MenuHandle;
  /** The SDK's native trigger button (named, visibly ⋯). */
  trigger: HTMLButtonElement | null;
  dispose: () => void;
}

/**
 * The ⋯ plan-actions menu: the SDK menu (roles, arrows, Enter, Escape, return to the trigger),
 * with a visible ⋯ label and the accessible name "Plan actions". Items only open existing panes
 * or controls, which render outside the menu.
 */
export function planActions(options: PlanActionsOptions): PlanActionsHandle {
  const root = node('div', 'ap-actions');
  root.dataset.testid = 'plan-actions';
  const menu = mountMenu(root, { label: '⋯', variant: 'ghost', size: 'xs', items: options.items, onSelect: options.onSelect });
  const trigger = root.querySelector<HTMLButtonElement>('button');
  trigger?.setAttribute('aria-label', options.label ?? LABELS[resolveLanguage('auto', options.locale ?? 'en')].actions);
  trigger?.classList.add('ap-actions-btn');
  return { root, menu, trigger, dispose: () => menu.dispose() };
}

/**
 * One row of a surface menu. Rows are native buttons with roving focus and type-ahead.
 * - `checked` makes it a checkbox row (`menuitemcheckbox`).
 * - `value` is trailing text after the label (a count, or a state such as On); it is part of the
 *   row's accessible name and never of its type-ahead text.
 * - `description` is the row's tooltip and accessible description (see `MoreRow.description`).
 * - `items` makes it a drill-in: choosing it (or ArrowRight) replaces the list with `items`, behind
 *   a back row (`<id>-back`, also ArrowLeft) that returns to the parent with focus on this row.
 *   Drill-ins nest. The legacy `language` row with no `items` opens the built-in language list.
 * Row ids must be unique across every level of one menu; `onSelect` receives the id of a leaf row.
 */
export interface MoreRow {
  id: string;
  label: string;
  checked?: boolean;
  /** With `checked`: one of several that exclude each other (`menuitemradio`). `name` is its accessible name, which begins with the label. */
  radio?: boolean;
  name?: string;
  disabled?: boolean;
  destructive?: boolean;
  value?: string;
  /** Test ID of the row. Defaults to `<identity>-<id>`, or to the bare id of a checked row. */
  testId?: string;
  items?: MoreMenuItem[];
  /** Accessible name of a drill-in's list; defaults to the row's label. */
  title?: string;
  /**
   * A sentence that qualifies the row: its tooltip, and its accessible description through a hidden
   * node after the row (`<test ID>-description`). The name stays the label.
   */
  description?: string;
}
/** Words between the rows: the heading of the rows below it, or a sentence. `status` announces its changes. */
export interface MoreText { text: string; kind: 'heading' | 'note' | 'status' }
export type MoreMenuItem = MenuItem | MoreRow | MoreText;

export interface MoreMenuOptions {
  /** Accessible name of the trigger and of the root list. */
  label: string;
  /** Legacy switch: the Settings menu. Names the default identity `settings` and the gear icon. */
  settings?: boolean;
  /**
   * Caller-supplied identity, so a further instance has its own test IDs: `<identity>-menu`,
   * `<identity>-trigger`, `<identity>-popup` and `<identity>-<row id>` rows. The default is
   * `settings` or `more`; their rows keep the legacy `more-<row id>` IDs.
   */
  identity?: string;
  /** Trigger glyph; defaults to the gear for Settings and the ⋯ otherwise. */
  icon?: IconName;
  /** Visible trigger text (with a chevron) instead of the glyph. `label` should begin with it. */
  triggerText?: string;
  /** Which edge of the trigger the popup lines up with; `end` (the default) opens leftwards. */
  align?: 'start' | 'end';
  items: MoreMenuItem[];
  onSelect: (id: string) => void;
  onOpen?: () => void;
  /** After the menu was closed, whatever closed it. */
  onClose?: () => void;
  /** Built-in language list, reached by a `language` row with no `items`. Omit for a plain menu. */
  languageLabel?: string; automatic?: string; unsupported?: string; languageStatus?: string;
  language?: { preference: string; supported: boolean; pending: boolean; choose: (value: 'auto' | 'en' | 'ru' | 'zh-CN') => void };
}

/** The one open menu popup of this document: opening another instance closes it. */
let openMenu: { close: () => void } | null = null;

/**
 * Surface-owned menu: the ⋯ More menu, the Settings gear and any further instance. Native rows,
 * roving focus, type-ahead, nested drill-in lists, trailing values and the radio language list.
 * At most one popup is open across all instances. It owns no reads or persistence; the caller
 * supplies the device-language controller when it wants the language list.
 */
export function moreMenu(options: MoreMenuOptions) {
  const identity = () => options.identity ?? (options.settings ? 'settings' : 'more');
  // Rows keep `more-<id>` for the two legacy menus; a caller-supplied identity names its own.
  const rowPrefix = () => options.identity ?? 'more';
  const root = node('div', 'ap-more');
  // Keep the old focus seam for summary and cleanup controllers.
  const holder = node('div');
  const trigger = node('button', 'ap-actions-btn');
  trigger.type = 'button';
  trigger.setAttribute('aria-haspopup', 'menu');
  trigger.setAttribute('aria-expanded', 'false');
  const popup = node('div', 'ap-more-popup');
  popup.setAttribute('role', 'menu');
  popup.hidden = true;
  let triggerKey = '';
  /** Applies the options that name and dress the menu; runs at construction and on every setOptions. */
  const identify = () => {
    root.dataset.testid = `${identity()}-menu`;
    trigger.dataset.testid = `${identity()}-trigger`;
    popup.dataset.testid = `${identity()}-popup`;
    trigger.setAttribute('aria-label', options.label);
    // The trigger's visible text or glyph can change with the interface language; rebuild it only
    // when it did, so a focused trigger is not churned on every paint.
    const key = JSON.stringify([options.triggerText ?? null, options.icon ?? null, !!options.settings]);
    if (key !== triggerKey) {
      triggerKey = key;
      trigger.classList.toggle('ap-more-text', !!options.triggerText);
      if (options.triggerText) trigger.replaceChildren(node('span', 'ap-more-trigger-text', options.triggerText), icon('chevron-down'));
      else trigger.replaceChildren(icon(options.icon ?? (options.settings ? 'settings' : 'more')));
    }
    if (options.align === 'start') popup.dataset.align = 'start'; else delete popup.dataset.align;
  };
  identify();
  holder.append(trigger, popup); root.append(holder);
  /** Row ids from the root list down to the open drill-in; empty at the root. */
  let path: string[] = [];
  let prefix = '', typedAt = 0, painting = false, disposed = false;
  let movedFocus: Element | null = null;
  let rendered = new Map<string, HTMLElement>();
  const rows = () => [...popup.querySelectorAll<HTMLButtonElement>('[role^="menuitem"]:not(:disabled)')];
  const rove = (row: HTMLButtonElement | undefined) => {
    for (const b of popup.querySelectorAll('button')) b.tabIndex = b === row ? 0 : -1;
  };
  const focus = (index: number) => { const all = rows(); if (!all.length) return; const row = all[(index + all.length) % all.length]; rove(row); row.focus(); };
  const focusId = (id: string) => focus(Math.max(0, rows().findIndex(r => r.dataset.menuId === id)));
  const labelOf = (row: HTMLElement) => row.firstElementChild?.classList.contains('ap-more-label') ? row.firstElementChild.textContent ?? '' : row.textContent ?? '';
  const isDrill = (item: MoreMenuItem) => 'id' in item && (!!(item as MoreRow).items || (item.id === 'language' && !!options.language));
  type Level = { title: string; items: MoreMenuItem[] | null };
  const child = (level: Level, id: string): Level | null => {
    const item = level.items?.find((i): i is MoreRow => 'id' in i && i.id === id);
    if (!item || !isDrill(item)) return null;
    return item.items ? { title: item.title ?? item.label, items: item.items } : { title: options.languageLabel ?? item.label, items: null };
  };
  /** The list shown at `path`; a path whose row vanished is cut back to the nearest surviving list. */
  const resolve = (): Level[] => {
    const levels: Level[] = [{ title: options.label, items: options.items }];
    const kept: string[] = [];
    for (const id of path) {
      const next = child(levels[levels.length - 1]!, id);
      if (!next) break;
      kept.push(id); levels.push(next);
    }
    path = kept;
    return levels;
  };
  const self = { close: () => close() };
  const close = (restore = false) => {
    const wasOpen = !popup.hidden;
    movedFocus = null;
    popup.hidden = true; trigger.setAttribute('aria-expanded', 'false');
    document.removeEventListener('pointerdown', outside, true);
    if (openMenu === self) openMenu = null;
    if (restore) trigger.focus({ preventScroll: true });
    if (wasOpen) options.onClose?.();
  };
  const outside = (e: Event) => { if (!(e.target instanceof Node) || !root.contains(e.target)) close(); };
  const back = () => { const from = path.pop(); paint(); if (from) focusId(from); };
  const enter = (id: string) => { path.push(id); paint(); focus(0); };
  type RowOptions = { disabled?: boolean; checked?: boolean; role?: string; destructive?: boolean; value?: string; testId?: string; name?: string; drill?: boolean; generic?: boolean; description?: string };
  const paint = () => {
    // Removing or disabling a row can fire focusout synchronously. Neither
    // internal list navigation nor a paint counts as leaving the menu, and a paint that throws
    // must not leave the guard on.
    painting = true;
    try { paintRows(); } finally { painting = false; }
  };
  const paintRows = () => {
    const levels = resolve(), level = levels[levels.length - 1]!;
    popup.setAttribute('aria-label', level.title);
    const next = new Map<string, HTMLElement>();
    const row = (id: string, label: string, run: () => void, o: RowOptions = {}) => {
      const key = `row:${id}`;
      const role = o.role ?? 'menuitem';
      const b = (rendered.get(key) as HTMLButtonElement | undefined) ?? node('button', 'ap-more-row');
      if (o.value) {
        let name = b.children[0], value = b.children[1];
        if (!name?.classList.contains('ap-more-label') || b.children.length !== 2) {
          b.textContent = '';
          name = node('span', 'ap-more-label'); value = node('span', 'ap-more-value');
          b.append(name, value);
        }
        if (name.textContent !== label) name.textContent = label;
        if (value!.textContent !== o.value) value!.textContent = o.value;
      } else if (b.firstElementChild || b.textContent !== label) b.textContent = label;
      b.toggleAttribute('data-value', !!o.value);
      b.type = 'button';
      b.dataset.menuId = id; b.dataset.testid = o.testId ?? (role === 'menuitemcheckbox' ? id : `${rowPrefix()}-${id}`);
      // Disabling the active row can defer the browser's blur until after
      // this paint. Release it under the guard before disabling it instead.
      if (o.disabled && b === document.activeElement) b.blur();
      b.disabled = !!o.disabled; b.setAttribute('role', role);
      if (o.name) b.setAttribute('aria-label', o.name); else b.removeAttribute('aria-label');
      if (o.checked === undefined) b.removeAttribute('aria-checked');
      else b.setAttribute('aria-checked', String(o.checked));
      if (o.drill) b.setAttribute('aria-haspopup', 'menu'); else b.removeAttribute('aria-haspopup');
      // Every drill-in row is marked; the built-in language row says so, because its label already
      // carries its own › and must not get a second cue.
      if (o.drill) b.setAttribute('data-drill', o.generic ? '' : 'language'); else b.removeAttribute('data-drill');
      b.toggleAttribute('data-destructive', !!o.destructive);
      b.onclick = () => { if (!popup.hidden && rendered.get(key) === b) run(); };
      next.set(key, b);
      // The qualifying sentence is a hidden node after its row, so the row's name stays its label.
      const about = rendered.get(`desc:${id}`) ?? node('span');
      if (o.description) {
        b.title = o.description;
        about.hidden = true; about.id = `ap-menu-${identity()}-desc-${id}`;
        about.dataset.testid = `${b.dataset.testid}-description`;
        if (about.textContent !== o.description) about.textContent = o.description;
        b.setAttribute('aria-describedby', about.id);
        next.set(`desc:${id}`, about);
      } else { b.removeAttribute('title'); b.removeAttribute('aria-describedby'); }
    };
    const note = (key: string, text: string) => {
      const p = rendered.get(key) ?? node('p', 'ap-note');
      if (key === 'status') p.setAttribute('role', 'status');
      if (p.textContent !== text) p.textContent = text;
      next.set(key, p);
    };
    if (path.length) row(`${path[path.length - 1]}-back`, '‹ ' + levels[levels.length - 2]!.title, back);
    if (level.items === null) {
      const lang = options.language!;
      for (const [id, label] of [['auto', options.automatic ?? ''], ['en', 'English'], ['ru', 'Русский'], ['zh-CN', '简体中文']] as const) {
        row(`language-${id}`, label, () => { close(true); lang.choose(id); }, { disabled: !lang.supported || lang.pending, checked: lang.preference === id, role: 'menuitemradio' });
      }
      if (!lang.supported && options.unsupported) note('unsupported', options.unsupported);
      if (options.languageStatus) note('status', options.languageStatus);
    } else {
      let separator = 0, text = 0;
      for (const item of level.items) {
        if ('separator' in item) {
          const key = `separator:${separator++}`;
          const line = rendered.get(key) ?? node('div', 'ap-more-separator');
          line.setAttribute('role', 'separator'); next.set(key, line);
          continue;
        }
        if ('kind' in item) {
          if (item.kind === 'status') note('status', item.text);
          else {
            const key = `text:${text++}`;
            note(key, item.text);
            next.get(key)!.className = item.kind === 'heading' ? 'ap-more-heading' : 'ap-note';
          }
          continue;
        }
        const more = item as MoreRow;
        const drill = isDrill(more);
        row(item.id, item.label, () => {
          if (drill) enter(item.id);
          else { close(true); options.onSelect(item.id); }
        }, { disabled: item.disabled, checked: more.checked, role: more.checked === undefined ? 'menuitem' : more.radio ? 'menuitemradio' : 'menuitemcheckbox', name: more.name, destructive: item.destructive, value: more.value, testId: more.testId, drill, generic: !!more.items, description: more.description });
      }
    }
    for (const [key, stale] of rendered) if (!next.has(key)) stale.remove();
    let cursor = popup.firstChild;
    for (const kept of next.values()) {
      if (kept === cursor) cursor = cursor.nextSibling;
      else popup.insertBefore(kept, cursor);
    }
    rendered = next;
  };
  const open = (last = false) => {
    if (disposed) return;
    if (openMenu && openMenu !== self) openMenu.close();
    openMenu = self;
    options.onOpen?.(); path = []; prefix = ''; paint(); popup.hidden = false; trigger.setAttribute('aria-expanded', 'true'); document.addEventListener('pointerdown', outside, true); focus(last ? rows().length - 1 : 0);
  };
  trigger.addEventListener('click', () => popup.hidden ? open() : close());
  trigger.addEventListener('keydown', e => { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); open(e.key === 'ArrowUp'); } });
  root.addEventListener('focusout', e => { if (painting || (e.relatedTarget instanceof Node && root.contains(e.relatedTarget))) return; close(); });
  popup.addEventListener('keydown', e => {
    const all = rows(), index = all.indexOf(document.activeElement as HTMLButtonElement);
    if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) { e.preventDefault(); focus(e.key === 'Home' ? 0 : e.key === 'End' ? all.length - 1 : index + (e.key === 'ArrowDown' ? 1 : -1)); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(true); }
    else if (e.key === 'ArrowLeft' && path.length) { e.preventDefault(); back(); }
    else if (e.key === 'ArrowRight' && all[index]?.getAttribute('aria-haspopup') === 'menu') { e.preventDefault(); all[index]!.click(); }
    else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey && e.key !== ' ') {
      e.preventDefault(); const now = performance.now(); prefix = (now - typedAt > 700 ? '' : prefix) + e.key.toLocaleLowerCase(); typedAt = now;
      const ordered = [...all.slice(index + 1), ...all.slice(0, index + 1)];
      const match = ordered.find(r => labelOf(r).toLocaleLowerCase().startsWith(prefix));
      if (match) focus(all.indexOf(match));
    }
  });
  return {
    root,
    close,
    isOpen: () => !popup.hidden,
    setOptions(next: MoreMenuOptions) {
      options = next;
      identify();
    },
    mount(parent: HTMLElement) {
      // The shell is built off-document. Preserve the menu across this internal
      // move and let the frame's normal focus restoration run after connection.
      const active = document.activeElement;
      movedFocus = root.contains(active) ? active : null;
      painting = true;
      try { parent.append(root); } finally { painting = false; }
    },
    refresh() {
      const active = document.activeElement;
      const ownsFocus = document.hasFocus();
      const focused = root.contains(active) ? active : active === document.body ? movedFocus : null;
      movedFocus = null;
      if (popup.hidden) return;
      const previous = focused ?? popup.querySelector('[tabindex="0"]');
      const before = [...path];
      paint();
      const enabled = rows();
      // A list that vanished while its parent survives hands focus back to the row that opened it,
      // as the back row would have.
      const openerId = path.length < before.length ? before[path.length] : undefined;
      const opener = openerId === undefined ? undefined : enabled.find(row => row.dataset.menuId === openerId);
      const target = enabled.find(row => row === previous) ?? opener ?? enabled[0];
      rove(target);
      const landing = focused === trigger ? trigger : target;
      if (focused && landing && ownsFocus && document.activeElement !== landing) landing.focus({ preventScroll: true });
    },
    dispose() { close(); disposed = true; },
  };
}

/** `neutral`: a muted ⓘ mark, for a qualification that is routine rather than a warning. */
export type WarningTone = 'warning' | 'error' | 'info' | 'neutral';

/**
 * A compact, always-visible qualification line (stale, capture off, partial coverage, read
 * failure). Words carry the meaning; the mark and tone only reinforce it. It may wrap; never clipped.
 */
export function warningLine(text: string, tone: WarningTone = 'warning', tag: 'p' | 'div' | 'span' = 'p'): HTMLElement {
  const line = node(tag, 'ap-warn');
  line.dataset.tone = tone;
  line.append(icon(tone === 'info' || tone === 'neutral' ? 'info' : 'warning'), node('span', 'ap-warn-text', text));
  return line;
}

/** A short inline warning badge beside a title or row (e.g. "Unverified setup"). */
export function warningBadge(text: string, tone: WarningTone = 'warning'): HTMLSpanElement {
  const badge = node('span', 'ap-warn-badge', text);
  badge.dataset.tone = tone;
  return badge;
}
