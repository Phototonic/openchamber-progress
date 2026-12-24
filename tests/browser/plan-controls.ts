/** Where rendered drivers find controls that stand behind another one. The expressions run in a guest, with its document as `d`. */

/** The trigger of the plan's More menu and one of its rows; Archive, Restore and Delete permanently are among them. */
export const MORE = '[data-testid="more-trigger"]';
export const moreRow = (id: string) => `[data-testid="${id.startsWith('cleanup-') ? id : `more-${id}`}"]`;
/** The menu is open and this row can be chosen. */
export const rowReady = (id: string) => `(n=>!!n&&!n.disabled&&n.getClientRects().length>0)(d.querySelector('${moreRow(id)}'))`;

/** True once History shows its full record. Under the timeline the record is folded; asking opens it. */
export const FULL_HISTORY = `(()=>{const t=d.querySelector('[data-testid="history-more-toggle"]');if(t?.getAttribute('aria-expanded')==='false')t.click();return t?t.getAttribute('aria-expanded')==='true':!!d.querySelector('[data-reading-mode="history"]')})()`;
