// Board library controls styles, appended after style.ts: the list header row with its Plans menu,
// the narrow chooser beside it, Select mode's bar and the Hide quiet row inside Filters.
export const BOARD_CSS = `
.ap-plan-list-head{align-items:center;gap:4px 8px}
.ap-plan-list-head>.ap-more{margin-inline-start:auto;flex:none}
.ap-plan-list-head>.ap-selection-bar{order:3;flex:1 1 100%}
.ap-plan-list-head .ap-region-h{flex:0 1 auto;min-width:0}
.ap-filters-quiet{display:flex;align-items:center;min-width:0}
.ap-filters-quiet .ap-quiet-check{min-width:0;overflow-wrap:anywhere}
@media(min-width:820px){
/* The open menu hangs below the header row; a short list must not clip it or scroll for it. */
.ap-plan-list:has(.ap-more-popup:not([hidden])){overflow:visible}
}
@media(max-width:819px){
/* Chooser (title), the list's own active count and the Plans menu share one row. */
.ap-plan-list-head>.ap-board-picker{display:flex;flex:1 1 8rem;min-width:0;max-width:100%;margin-inline-start:0}
.ap-board.ap-has-chooser:not(.ap-selecting) .ap-plan-list-head .ap-list-name,.ap-board.ap-has-chooser:not(.ap-selecting) .ap-plan-list-head .ap-list-sep{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
.ap-board.ap-has-chooser:not(.ap-selecting) .ap-plan-list-head .ap-region-h{flex:none;padding-inline:0;font-weight:500;color:var(--oc-muted);white-space:nowrap}
/* The chooser shows the title, so the plan header's own title line is visually hidden but stays the focus target. */
.ap-board.ap-has-chooser .ap-plan-lead{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
.ap-board.ap-selecting .ap-plan-list-head>.ap-board-picker{display:none}
}
`;
