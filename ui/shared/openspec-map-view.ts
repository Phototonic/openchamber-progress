// Slot: Map for a change. The seam's placeholder: it draws nothing yet.
import { el, testid } from './components.ts';
import type { MapSlot, MapViewModule } from './openspec-shell.ts';

export const mapViewStrings = {} as const;
export const MAP_VIEW_CSS = '';

export const mapView: MapViewModule = {
  renderMap(_slot: MapSlot) { return testid(el('section', 'ap-openspec-map'), 'openspec-map'); },
};
