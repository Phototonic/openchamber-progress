// Dependency map renderer (Designer-owned). Shared by the board and the right rail.
// Every recorded string lands through textContent. Geometry comes from the frame owner's full-plan
// layout and is never recomputed or filtered here: filters only hide cards/arrows in place.
// With an interaction binding (S3) the canvas is a pan/zoom viewport with one roving card Tab stop,
// scoped keys, a viewport toolbar, background-drag/wheel panning, relation highlights and one
// persistent per-frame live region. Without one it stays the S2 read-only, natively scrolled view.
// This module is what a frame uses: it holds the last input and hands each paint to the plan drawing or the one with supplied states.
// The canvas (dependency-map-canvas.ts) keeps everything that outlives a paint.
import { createMapCanvas, type MapMeasure } from './dependency-map-canvas.ts';
import { paintSupplied, type SuppliedMapInput } from './dependency-map-supplied.ts';
import type { MapInteractionCommand } from './dependency-map-interaction.ts';
import { createPlanPaint } from './dependency-map-plan.ts';
import type { DependencyMapViewInput, MapMoment } from './dependency-map-reading.ts';
import { MAP_CSS } from './dependency-map-style.ts';

export interface DependencyMapView {
  /** One paint into a (possibly new) host. State/geometry remain frame-owned, not DOM-owned. */
  render: (host: HTMLElement, input: DependencyMapViewInput) => void;
  /** One paint of a map with supplied states into a (possibly new) host; `update` and `mount` repaint whichever was given last. */
  renderSupplied: (host: HTMLElement, input: SuppliedMapInput) => void;
  /** Shows the controller's selection on the painted supplied map, without a paint. False: none is painted. */
  reselect: () => boolean;
  /** Rebind after root replacement (paints with the last input). */
  mount: (host: HTMLElement) => void;
  update: (input: DependencyMapViewInput) => void;
  /** Apply an action-local controller command: viewport, focus, capture or announcement. */
  command: (command: MapInteractionCommand) => void;
  /** Retire delivered and pending speech without removing the persistent live region. */
  clearAnnouncements: () => void;
  /** Close and retire the frame-local help disclosure. */
  clearHelp: () => void;
  /** Hidden, left or disposed: revoke the stored and painted arrow-motion permission in place
   * (no repaint). Only a later paint with fresh permission can restore it. */
  revokeMotion: () => void;
  /** Puts the painted plan at an earlier time (null: now) without a paint. False: no plan's map is painted. */
  showMoment: (moment: MapMoment | null) => boolean;
  /** The painted canvas and the height left for it; null while it is not on screen. */
  measure: () => MapMeasure | null;
  dispose: () => void;
}
/** QA vocabulary: map-region data-{state,current,revision,tasks,edges,highlight}; map-card-ID
 * data-{task,x,y,status,readiness,unlocks,related}; SVG paths data-{from,to,path}, marker-end;
 * map-{state,viewport,world,inspector,group,status,list,retry,help}; toolbar map-{zoom-in,
 * zoom-out,zoom-level,fit-all,focus-current,pan-left,pan-right,pan-up,pan-down}; one per-frame
 * map-announcer outside the root; plan-view, plan-view-{list,map}. Attribution (S4): card
 * data-{attribution,live}, map-card-who-ID, map-card-live-ID; inspector map-attribution
 * data-{assignment,live} with map-attribution-live, present only for proven session activity.
 * Under the canvas: map-under, with the owner's strip and map-inspector (hidden without a selection) with map-inspector-close.
 * No data-reading article.
 * These describe semantic facts, not styling or incidental DOM nesting.
 */

/**
 * Map CSS lives only with the map (Work Status, which never mounts it, ships none). One
 * `<style data-map-style>` per document in `<head>`, after the shared sheet and outside every
 * repainted root, so remounts and root replacement neither duplicate nor drop it.
 */
function ensureMapStyle(doc: Document) {
  if (doc.head.querySelector('style[data-map-style]')) return;
  const style = doc.createElement('style');
  style.dataset.mapStyle = '';
  style.textContent = MAP_CSS;
  doc.head.append(style);
}

export function createDependencyMapView(): DependencyMapView {
  let host: HTMLElement | null = null, input: DependencyMapViewInput | null = null;
  // A map with supplied states (`renderSupplied`) paints through the same view; only one of the two inputs is held at a time.
  let supplied: SuppliedMapInput | null = null, select: (() => void) | null = null;
  const canvas = createMapCanvas({
    binding: () => input?.interaction ?? supplied?.interaction ?? null,
    language: () => (input ?? supplied)?.language ?? 'en',
    // Such a map words its own announcements (artifacts or issues, not tasks).
    ownWords: () => !!supplied,
  });
  const plan = createPlanPaint(canvas);
  function paint() {
    plan.release(); select = null;
    canvas.beginPaint(input || supplied ? host : null);
    if (!host) return;
    if (supplied) select = paintSupplied(canvas, host, supplied);
    else if (input) plan.paint(host, input);
  }

  return {
    render(next, nextInput) { ensureMapStyle(next.ownerDocument); host = next; input = nextInput; supplied = null; paint(); },
    renderSupplied(next, nextInput) { ensureMapStyle(next.ownerDocument); host = next; input = null; supplied = nextInput; paint(); },
    reselect() { select?.(); return !!select; },
    mount(next) { ensureMapStyle(next.ownerDocument); host = next; paint(); },
    update(next) { input = next; supplied = null; paint(); },
    command: canvas.command,
    measure: canvas.measure,
    clearAnnouncements: canvas.clearAnnouncements,
    clearHelp: canvas.clearHelp,
    revokeMotion() {
      if (input?.motion) input = { ...input, motion: false };
      canvas.revokeMotion();
    },
    showMoment(moment) {
      if (!input || !plan.showMoment(moment, input.motion === true)) return false;
      input = { ...input, moment };
      return true;
    },
    dispose() {
      plan.release(); canvas.dispose();
      host = null; input = null; supplied = select = null;
    },
  };
}
