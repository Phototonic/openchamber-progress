// What a plan's map says before anything is drawn: the view's input, and the facts, filters, counts, selection chain and
// completion preview read from its one consistent picture. No DOM beyond the focus a preview change asks for.
import type { ReadingView } from './view-context.ts';
import { childTaskProgress, type ChildNeedsYou } from './child-plan-progress.ts';
import { canAssumeCompletion, completionOutcomes } from './completion-preview.ts';
import { attributionCopy, type MapAttributionCopy, type MapTaskAttribution } from './dependency-map-attribution.ts';
import type { MapInteractionBinding } from './dependency-map-canvas.ts';
import { COPY, INCOMPLETE_PREREQUISITES, MARK_TEXT, PREVIEW_COPY, type Mark } from './dependency-map-copy.ts';
import type { MapLayout } from './dependency-map-layout.ts';
import type { MapPicture, MapSnapshot } from './dependency-map.ts';
import type { InterfaceLanguage } from './i18n.ts';
import { EMPTY_LIVE, sessionLabel, type SessionLabel } from './live.ts';
import { itemNeedsYou, statusMatch, type ItemView, type StatusFilter } from './model.ts';

/**
 * The plan as it was reported at an earlier time. Cards and arrows take these statuses in place: the layout, pan, zoom and
 * selection stay. `undefined`: the task was not in the plan yet.
 */
export interface MapMoment {
  statusOf(id: string): ItemView['status'] | undefined;
  /** The time, in the reader's language. */
  label: string;
}

export interface DependencyMapViewInput extends MapSnapshot {
  /** Shown under the canvas, beside the selected task's details. */
  strip?: HTMLElement | null;
  /** Null or absent: the plan as it is now. */
  moment?: MapMoment | null;
  reading?: ReadingView;
  assignmentLine?: (id: string) => string | null;
  /** The selected task's proven running session: its latest tool call, or null. Only the details show it, never a card. */
  latest?: (id: string) => HTMLElement | null;
  /** Created by the shell for this paint, mounted here rather than moved after attachment. */
  viewSwitch?: HTMLElement;
  /** Existing source/host navigation gate; called only for a proven running assignee. */
  sessionAction?: (sessionId: string) => HTMLElement | null;
  language?: InterfaceLanguage;
  childNeedsYou?: ChildNeedsYou;
  /** Frame-local, revision-bound assignment/link/report and live-session proof; never layout input.
   * Absent (map or task entry): provenance/activity unavailable, never “unassigned”. Only a proven
   * live entry on a current picture permits the session-only “Assigned session active now”. */
  attribution?: ReadonlyMap<string, MapTaskAttribution>;
  /** Source-safe session label (`recordedLabel(plan, env)`): host titles only for the verified bound
   * source. Absent: plain recorded labels (“Session …”) for every session. */
  label?: SessionLabel;
  frame: 'board' | 'rail';
  /** Geometry is computed by the frame owner from the FULL picture, never by the view. */
  layout: MapLayout | null;
  facts: MapPicture['facts'] | null;
  status: StatusFilter;
  /** null = all groups; '' = no recorded group; otherwise a recorded group subtree. */
  group: string | null;
  selected: string | null;
  onSelect: (id: string) => void;
  onStatus: (value: StatusFilter) => void;
  onGroup: (id: string | null) => void;
  onRetry: () => void;
  onList: (selected: string | null) => void;
  /**
   * Optional: usable canvas width (CSS px inside the map viewport, excluding world padding), reported
   * when it first becomes known and whenever it changes. Edgeless row packing should use it instead of
   * the frame width; connected layouts ignore it. Never called for status-only repaints.
   */
  onCanvasWidth?: (width: number) => void;
  /** S3 interaction. Absent: the read-only S2 presentation (native scroll, every card a Tab stop). */
  interaction?: MapInteractionBinding;
  /**
   * Affirmative permission for working-arrow motion from the frame owner (`mapMotionPermitted`):
   * Map shown in a visible frame, an eligible current picture, and the reported-work gate
   * (`showsLiveness`). Absent or false: beads stay stationary. Read-only previews never pass it.
   */
  motion?: boolean;
  /**
   * Coarse primary pointer (`mapCoarsePointer`: the host's optional device hint, else the
   * `(pointer: coarse)` media query). Presentation only: 44 px controls, touch help wording and the
   * region's `data-pointer`. Touch gestures follow each event's own pointer type, never this flag.
   */
  coarse?: boolean;
}

/** Everything the drawing and the inspector read, from one input and its picture. */
export function readPlanMap(v: DependencyMapViewInput, p: MapPicture, layout: MapLayout | null) {
  const language = v.language ?? 'en', c = COPY[language], marks = MARK_TEXT[language];
  const plan = p.detail.plan, items = p.detail.detail.items;
  const byId = new Map(items.map(i => [i.id, i]));
  const tasks = items.filter(i => i.kind === 'task'), groups = items.filter(i => i.kind === 'group');
  const bound = p.detail.snapshot?.identity.binding;
  const needsYou = (item: ItemView) => plan.lifecycle === 'active' && v.current && bound?.verified && bound.sourceId === plan.sourceId && itemNeedsYou(plan, item);
  const stateWord = (item: ItemView, kind: Mark) => needsYou(item) ? c.needsYou : marks[kind];
  const facts = v.facts?.tasks;
  const childRows = new Map(p.detail.detail.relations?.children?.rows.map(r => [r.item, r]));
  const childProgress = (id: string) => {
    const child = childRows.get(id);
    return child && childTaskProgress(v.current ? child : { ...child, observed: null }, plan.sourceId, language, v.childNeedsYou);
  };
  const active = plan.lifecycle === 'active' && plan.cleanup?.state !== 'archived';
  const guidance = active && v.current;
  const ancestors = (id: string) => {
    const out: ItemView[] = []; const seen = new Set<string>([id]);
    for (let i = byId.get(id); i?.parentId && !seen.has(i.parentId);) { seen.add(i.parentId); i = byId.get(i.parentId); if (i) out.unshift(i); }
    return out;
  };
  const groupPath = (id: string) => ancestors(id).filter(g => g.kind === 'group').map(g => g.title);
  const groupIds = new Set(groups.map(g => g.id));
  const groupGone = v.group !== null && v.group !== '' && !groupIds.has(v.group);
  const inGroup = (id: string) => {
    if (v.group === null) return true;
    const chain = ancestors(id).filter(g => g.kind === 'group');
    return v.group === '' ? chain.length === 0 : chain.some(g => g.id === v.group);
  };
  const match = statusMatch(v.status);
  const visible = new Set(tasks.filter(i => (!match || match(i)) && inGroup(i.id)).map(i => i.id));
  const edges = layout?.edges ?? [];
  const shownEdges = edges.filter(([a, b]) => visible.has(a) && visible.has(b));
  const hiddenTasks = (layout?.order.length ?? tasks.length) - [...visible].filter(id => layout?.positions.has(id) ?? true).length;
  const hiddenEdges = edges.length - shownEdges.length;
  // Direct counts per task, and relationships of a shown task whose other end the filters hide.
  const inCount = new Map<string, number>(), outCount = new Map<string, number>(), hiddenRelCount = new Map<string, number>();
  const bump = (m: Map<string, number>, k: string) => m.set(k, (m.get(k) ?? 0) + 1);
  for (const [a, z] of edges) { bump(outCount, a); bump(inCount, z); if (visible.has(a) !== visible.has(z)) bump(hiddenRelCount, visible.has(a) ? a : z); }
  const relations = p.detail.detail.relations;
  const reading = v.reading;
  const previewAvailable = guidance && reading && facts && relations?.coverage === 'complete'
    && tasks.filter(i => canAssumeCompletion(i.status)).length >= 2;
  const saved = reading?.preview;
  const assumed = previewAvailable && saved?.revision === plan.revision && saved.token === relations.token
    ? new Set(saved.selected) : null;
  const outcomes = assumed && facts ? completionOutcomes(facts, assumed) : null;
  const newlyReady = new Set(outcomes?.ready);
  const remaining = new Set<string>();
  for (const wait of outcomes?.waiting.values() ?? []) {
    for (const pr of wait.prerequisites) if (pr.kind === 'task' && !pr.plan) remaining.add(pr.id);
  }
  const previewCopy = PREVIEW_COPY[language];
  const exitPreview = () => reading?.set({ preview: null }, root => {
    const target = root.querySelector<HTMLElement>('.ap-map-card[tabindex="0"]') ?? root.querySelector<HTMLElement>('[data-testid="map-preview-start"] button');
    target?.focus({ preventScroll: true });
  });
  const setAssumed = (ids: string[], focusCard = false) => {
    if (!previewAvailable) return;
    reading.set({ preview: { revision: plan.revision, token: relations.token, selected: ids } }, focusCard
      ? root => root.querySelector<HTMLElement>('.ap-map-card[tabindex="0"]')?.focus({ preventScroll: true }) : undefined);
  };
  const externalPrereqs = relations?.requires ?? [];
  const externalDependents = relations?.requiredBy ?? [];
  const hasExternal = externalPrereqs.length > 0;
  const unknownLabel = { en: 'Unknown', ru: 'Неизвестно', 'zh-CN': '未知' }[language];
  const incompleteLabel = INCOMPLETE_PREREQUISITES[language];
  const externalKey = (endpoint: { plan: string; item: string }) => `${plan.sourceId}/${endpoint.plan}/${endpoint.item}`;
  const anyRecorded = hasExternal || items.some(i => i.dependencies?.length);
  const groupOwned = groups.filter(g => g.dependencies?.length);
  const unlocking = (id: string) => guidance && byId.get(id)?.status !== 'skipped' ? [...facts?.get(id)?.unlocksNext ?? []] : [];
  const externalUnlocking = (id: string) => guidance && byId.get(id)?.status !== 'skipped' ? facts?.get(id)?.externalUnlocks?.map(externalKey) ?? [] : [];
  const titleOf = (id: string) => byId.get(id)?.title ?? id;
  const sessionName: SessionLabel = v.label ?? ((sid, grammar) => sessionLabel(sid, EMPTY_LIVE, language, grammar));
  const copies = new Map<string, MapAttributionCopy>();
  const attributionOf = (id: string) => {
    let c = copies.get(id);
    if (!c) copies.set(id, c = attributionCopy(v.attribution?.get(id), v.current, p.graph.revision, sessionName, language));
    return c;
  };
  const selected = v.selected && byId.get(v.selected)?.kind === 'task' ? byId.get(v.selected)! : null;
  // Upstream/downstream emphasis: fresh on-demand closure walks for the selection only.
  const upstreamSet = !assumed && selected && layout ? v.facts?.upstream(selected.id) ?? null : null;
  const downstreamSet = !assumed && selected && layout ? v.facts?.downstream(selected.id) ?? null : null;
  const related = (id: string) => upstreamSet?.has(id) ? 'upstream' : downstreamSet?.has(id) ? 'downstream' : null;
  const highlight = !assumed && !!selected && visible.has(selected.id);
  return {
    v, layout, language, c, marks, plan, byId, tasks, groups, needsYou, stateWord, facts, childProgress, guidance,
    ancestors, groupPath, groupGone, inGroup, match, visible, edges, shownEdges, hiddenTasks, hiddenEdges, inCount,
    outCount, hiddenRelCount, relations, reading, previewAvailable, assumed, outcomes, newlyReady, remaining,
    previewCopy, exitPreview, setAssumed, externalPrereqs, externalDependents, hasExternal, unknownLabel,
    incompleteLabel, externalKey, anyRecorded, groupOwned, unlocking, externalUnlocking, titleOf, attributionOf,
    selected, upstreamSet, downstreamSet, related, highlight,
  };
}
export type PlanMapReading = ReturnType<typeof readPlanMap>;
