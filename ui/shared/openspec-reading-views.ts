// Slot: List, Document and History for a change. The seam's placeholders: they draw nothing yet.
import { el, testid } from './components.ts';
import type { ReadingViewsModule } from './openspec-shell.ts';

export const readingViewsStrings = {} as const;
export const READING_VIEWS_CSS = '';

const section = (id: string) => testid(el('section', 'ap-openspec-reading'), id);
export const readingViews: ReadingViewsModule = {
  renderList() { return section('openspec-list'); },
  renderDocument() { return section('openspec-document'); },
  renderHistory() { return section('openspec-history'); },
};
