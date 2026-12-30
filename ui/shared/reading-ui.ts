// State of the plan reading a frame shows, kept in this frame only: open explanations and the open plan
// panel. Every repaint reads it back; retiring the reading clears it.
import type { AssignmentLine } from './assignment-state.ts';
import type { ReadingView } from './view-context.ts';
import type { DerivedTask } from './dependency-derivation.ts';
import type { SessionLabel } from './live.ts';
import type { ReadinessEntry } from './readiness.ts';
import type { ItemView, ParticipantFilter, ParticipantIndex, PlanDetail, PlanView } from './model.ts';
import { infoDisclosure, type InfoHandle } from './primitives.ts';
import type { ProgressProjection } from './progress-projection.ts';
import type { CurrentIntent } from './intent.ts';
import { button, el, testid, type Env } from './components.ts';
import { say } from './view-copy.ts';

/** The participant filter of one paint, with the plan's recorded relationships. */
export interface Attribution { filter: ParticipantFilter; index: ParticipantIndex }

/** One painted plan detail: everything a row, chip or panel needs, computed once per paint. */
export interface Paint {
  taskHistory?: (id: string) => void;
  plan: PlanView;
  detail: PlanDetail;
  env: Env;
  proj: ProgressProjection;
  reading: ReadingView | null;
  compareSession: string | null;
  byId: Map<string, ItemView>;
  entries: Map<string, ReadinessEntry>;
  /** Unlocks next per task; only for an active plan with valid recorded dependencies. */
  dependencyTasks: ReadonlyMap<string, DerivedTask> | null;
  assignmentLines: ReadonlyMap<string, AssignmentLine>;
  /** The longest reported time of a done or working task, which the bars of the rows compare with; 0 without any. */
  longest: number;
  discoveries: ReadonlyMap<string, string[]>;
  who: Attribution | null;
  label: SessionLabel;
  trusted: boolean;
  /** Waiting-delegation notes of this paint (intent.ts); display only. Absent: none. */
  intent?: CurrentIntent;
}

/** Frame-local, never stored: which ⓘ explanations and which plan panel is open. */
const openInfo = new Set<string>();
// Handles belong to a DOM paint, not to its persistent open-state key. Keep the
// current owner after commit too: task facts can create explanations on toggle.
let infoPaint: HTMLElement | null = null;
const infoHandles = new Map<HTMLElement | null, Set<InfoHandle>>();
export function beginInfoPaint(root: HTMLElement) { infoPaint = root; infoHandles.set(root, new Set()); }
/** Called after replacement, before focus restoration. Disposing is not a user close. */
export function commitInfoPaint(root: HTMLElement) {
  for (const [owner, handles] of infoHandles) if (owner !== root) {
    for (const handle of handles) handle.dispose();
    infoHandles.delete(owner);
  }
}
/** Release an in-place subtree before removing it; open-state keys remain reading-local. */
export function disposeInfoWithin(root: HTMLElement) {
  for (const handles of infoHandles.values()) for (const handle of handles) {
    if (!root.contains(handle.root)) continue;
    handle.dispose();
    handles.delete(handle);
  }
}
type PanelKind = 'task-view' | 'document' | 'sessions';
export let panel: { plan: string; kind: PanelKind } | null = null;
let readingEpoch = 0;
/** Called by the reading owner, including transitions that never paint a plan detail. */
export function retireReadingUi() {
  readingEpoch++;
  for (const handles of infoHandles.values()) for (const handle of handles) handle.dispose();
  infoHandles.clear();
  infoPaint = null;
  openInfo.clear();
  panel = null;
}
/** An open plan panel belongs to its plan: painting another plan closes it. */
export function closeOtherPanel(plan: PlanView) { if (panel && panel.plan !== plan.key) panel = null; }

/** An ⓘ explanation whose open state survives this frame's repaints (same key), never stored. */
export function info(key: string, label: string, content: string | string[] | Node) {
  const epoch = readingEpoch;
  const owner = infoPaint;
  const h = infoDisclosure({ label, content, open: openInfo.has(key), onToggle: (open) => { if (epoch !== readingEpoch || owner !== infoPaint) return; if (open) openInfo.add(key); else openInfo.delete(key); } });
  h.root.dataset.info = key;
  let handles = infoHandles.get(infoPaint);
  if (!handles) infoHandles.set(infoPaint, handles = new Set());
  handles.add(h);
  return h.root;
}

/** Repaint this reading, then run `then` once on the new root. */
const repaint = (p: Paint, then?: (root: HTMLElement) => void) => p.reading?.set({}, then);
export const articleIn = (root: HTMLElement, plan: PlanView) => [...root.querySelectorAll<HTMLElement>('article.ap-plan[data-reading]')].find((a) => a.dataset.testid === `plan-${plan.id}` && a.dataset.source === plan.sourceId) ?? null;
const focusIn = (plan: PlanView, selector: string) => (root: HTMLElement) => articleIn(root, plan)?.querySelector<HTMLElement>(selector)?.focus({ preventScroll: true });

/** Escape closes a plan panel (focus returns to ⋯), unless a popup inside it already used the key. */
export function escapeCloses(box: HTMLElement, p: Paint) {
  box.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); closePanel(p); } });
}

export function closePanel(p: Paint) {
  if (!p.reading?.current()) return;
  panel = null;
  repaint(p, focusIn(p.plan, '[data-testid="plan-actions"] button'));
}
export function openPanel(p: Paint, kind: PanelKind) {
  if (!p.reading?.current()) return;
  panel = { plan: p.plan.key, kind };
  repaint(p, focusIn(p.plan, `[data-testid="plan-panel-${kind}"] .ap-panel-h, [data-testid="task-view-heading"]`));
}

/** A plan panel opened from ⋯: a labelled region with a heading focus target and Close. */
export function plainPanel(p: Paint, kind: PanelKind, title: string, content: HTMLElement) {
  const box = testid(el('section', 'ap-panel'), `plan-panel-${kind}`);
  box.setAttribute('aria-label', title);
  const head = el('div', 'ap-panel-head');
  const h = el('h3', 'ap-h ap-panel-h', title);
  h.tabIndex = -1;
  head.append(h);
  button(head, `plan-panel-${kind}-close`, say('Close', p.env.locale), () => closePanel(p), 'ghost');
  box.append(head, content);
  escapeCloses(box, p);
  return box;
}
