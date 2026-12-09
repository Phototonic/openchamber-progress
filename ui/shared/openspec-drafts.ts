// Slot: the workflow drafts. The seam's placeholder: it offers none yet. A real version builds a sentence and hands it to
// `slot.calls.composeDraft`, the only way a view reaches the host.
import type { DraftsModule } from './openspec-shell.ts';

export const draftsStrings = {} as const;
export const DRAFTS_CSS = '';

export const drafts: DraftsModule = { renderDrafts() { return null; } };
