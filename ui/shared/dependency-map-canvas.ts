// The interactive canvas: its size, margins, pointer kind and link to the frame's controller.
import type { ViewContext } from './app.ts';
import { MAP_ZOOM, type MapInteractionEvent, type MapInteractionState } from './dependency-map-interaction.ts';
import type { MapLayout } from './dependency-map-layout.ts';

/** The frame's interaction controller, as the view sees it. The controller lives outside the root. */
export interface MapInteractionBinding {
  /** Live controller snapshot; read at paint and when applying commands. */
  state: () => MapInteractionState;
  /** Returns whether the event was handled (keys: only then is the default prevented). */
  dispatch: (event: MapInteractionEvent) => boolean;
  /** Focus entered (true) or left (false) the map or its view switch within this frame. */
  focusOwner: (owns: boolean) => void;
}
/** The host's pointer hint when it is one the phone layout accepts ('coarse' or 'fine'), else null.
 * Same rule as `applyDeviceHooks`, so the map and the root `data-device-pointer` hook always agree. */
export const pointerHint = (device: ViewContext<unknown>['device']): 'coarse' | 'fine' | null => {
  const hint: unknown = device?.pointer;
  return hint === 'coarse' || hint === 'fine' ? hint : null;
};
/** Controls on the canvas: a press on one is never a background press. */
export const MAP_CONTROL = 'button,a,select,input,textarea,summary';
/** Smallest rail canvas kept when the room above the footer bar is smaller still. */
const RAIL_MAP_FLOOR = 96;
export const MAP_FRAME_PADDING = 32;
export const railRoom = (occupied: string, footerFallback = '-100dvh') =>
  `100dvh - ${occupied} - var(--ap-rail-footer-height, ${footerFallback}) - var(--ap-keyboard-height, 0px)`;
/**
 * Height of the interactive canvas for its frame, pointer and laid-out content height (CSS length).
 * The rail has a host-sized viewport (only Work Status requests height sync). On the rail the canvas
 * also ends at or above the footer bar at scroll 0: the room is the frame height less the canvas's
 * document top (`--ap-map-top`, measured after each paint) and the measured bar
 * (`--ap-rail-footer-height`), never below a small floor. Without a bar, or until both are measured,
 * the room does not bind, so a short rail without a bar keeps the 320 px floor. The board is never
 * bounded by either. Its wide plan-only minimum is applied separately by the map container query.
 */
export function mapViewportHeight(frame: 'board' | 'rail', coarse: boolean, content: number): string {
  if (frame === 'board') return `min(${content}px, ${coarse ? '300px' : '64vh'})`;
  const room = `max(${RAIL_MAP_FLOOR}px, ${railRoom('var(--ap-map-top, -100dvh)')})`;
  // CSS clamp's minimum wins even when 60vh is below 320px on a short rail; the room still bounds it.
  return coarse ? `min(${content}px, 300px, ${room})` : `min(clamp(320px, ${content}px, 60vh), ${room})`;
}
/** The host's optional pointer hint wins, otherwise use the media query. Presentation only. */
export function mapCoarsePointer(device: ViewContext<unknown>['device'], media: ((query: string) => { matches: boolean }) | undefined = globalThis.matchMedia?.bind(globalThis)): boolean {
  const hint = pointerHint(device);
  if (hint) return hint === 'coarse';
  return !!media?.('(pointer: coarse)').matches;
}

export function singleRow(layout: MapLayout) {
  return layout.height === layout.metrics.height;
}

export function mapFitLimit(frame: 'board' | 'rail', layout: MapLayout, coarse = false) {
  // A short plan keeps its margin instead of being magnified to fill the canvas,
  // and a single touch row keeps its background pan area.
  return frame === 'board' || !coarse || singleRow(layout) ? MAP_ZOOM.fit : MAP_ZOOM.max;
}

/** Margin Fit all and the whole-plan opening leave around the cards; the desktop rail keeps a wider one. */
export function mapFrameInset(frame: 'board' | 'rail', coarse = false) {
  return frame === 'rail' && !coarse ? 32 : 16;
}
