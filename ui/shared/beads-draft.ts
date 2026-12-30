// The draft of a ready issue: one fixed sentence that names the issue by its id and asks the agent to read it with bd first.
// It goes to the active chat's composer and is not sent; no issue is claimed, closed or edited.
//
// The id is the only thing from Beads in the sentence, and only an id of plain characters. Titles, descriptions and names are
// written by others and could carry instructions, so none of them, nor a path or a count, reaches a draft.
import type { BeadsNode } from './beads.ts';
import { bsay } from './beads-copy.ts';
import type { EpicSlot } from './beads-shell.ts';
import { el, testid } from './components.ts';
import { DraftRow } from './compose-draft.ts';
import type { InterfaceLanguage } from './i18n.ts';
import { psay } from './project-plans-copy.ts';

/**
 * An id a draft may carry, such as `app-a3f8` or its child `app-a3f8.1.2`. bd takes any text as an id, so one that could read
 * as an option of the command, end it, or break the sentence is refused.
 */
export const draftId = (id: string): boolean => /^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,62}[A-Za-z0-9])?$/.test(id);

/** The sentence for this issue, or null when no draft may be built from its id. */
export const issueDraftText = (id: string, locale: InterfaceLanguage): string | null => draftId(id) ? bsay('draftText', locale, { id }) : null;

const row = new DraftRow('beads-draft'), nextRows = [1, 2, 3].map(n => new DraftRow(`beads-next-draft-${n}`));

/** What an open issue offers: nothing unless bd says it is ready. List and Map show the same issue, so they share the result. */
function render(node: BeadsNode, slot: Pick<EpicSlot, 'locale' | 'calls'> & { epic: Pick<EpicSlot['epic'], 'key'> }): HTMLElement | null {
  if (node.readiness?.state !== 'ready') { row.forget(); return null; }
  const { locale } = slot, text = issueDraftText(node.id, locale), box = testid(el('div', 'ap-drafts'), 'beads-draft');
  if (text === null) { row.forget(); box.append(testid(el('p', 'ap-note ap-draft-why', bsay('noDraftId', locale)), 'beads-draft-none')); return box; }
  row.render(box, JSON.stringify([slot.epic.key, node.id]), locale, slot.calls, [{ id: 'beads-draft-prompt', label: psay('draftTask', locale), text }]);
  return box;
}

/** The same draft on the cards under the map: one for each ready issue among `nodes`, in their order. The first is the main one. */
function renderNext(nodes: readonly BeadsNode[], slot: Parameters<typeof render>[1]): ({ button: HTMLElement; result: HTMLElement } | null)[] {
  let main = true;
  return nextRows.map((held, i) => {
    const node = nodes[i], text = node?.readiness?.state === 'ready' ? issueDraftText(node.id, slot.locale) : null;
    if (!node || text === null) { held.forget(); return null; }
    const box = testid(el('div', 'ap-drafts'), `beads-next-draft-${i + 1}`), result = el('div', 'ap-tp-result');
    held.render(box, JSON.stringify([slot.epic.key, node.id]), slot.locale, slot.calls, [{ id: `beads-next-draft-${i + 1}-prompt`, label: psay('draftTask', slot.locale), text, main }], result);
    main = false;
    return { button: box, result };
  });
}

/** Leaving the epic forgets the result: an answer still on its way paints and says nothing. */
export const issueDrafts = { render, renderNext, /** The map is not shown. */ hideNext: () => { for (const held of nextRows) held.unmount(); }, retire: () => { for (const held of [row, ...nextRows]) held.forget(); } };
