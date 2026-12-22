// Board library controls styles, appended after style.ts: the list header row with its Plans menu,
// the narrow chooser beside it, Select mode's bar and the Hide quiet row inside Filters.
export const BOARD_CSS = `
.ap-plan-list-head{align-items:center;gap:4px 8px}
.ap-plan-list-head>.ap-more{margin-inline-start:auto;flex:none}
.ap-plan-list-head>.ap-selection-bar{order:3;flex:1 1 100%}
.ap-plan-list-head .ap-region-h{flex:0 1 auto;min-width:0}
.ap-filters-quiet{display:flex;align-items:center;min-width:0}
.ap-filters-quiet .ap-quiet-check{min-width:0;overflow-wrap:anywhere}
.ap-knowledge{gap:14px;container-type:inline-size}
.ap-knowledge-head>[data-testid="project-plans-back"]{margin-inline-start:auto}
.ap-knowledge-project{max-width:24rem}
.ap-knowledge h3{font-size:13px;color:var(--oc-fg)}
.ap-knowledge-group{margin:4px 0 0;font-size:11.5px;font-weight:600;color:var(--oc-muted)}
.ap-knowledge-group>.ap-fold-toggle{padding-inline-start:0}
.ap-knowledge-list{list-style:none;margin:0;padding:0;display:flex;flex-direction:column}
.ap-knowledge-list>li{display:flex;flex-wrap:wrap;align-items:baseline;gap:2px 12px;min-width:0;padding:6px 0;border-bottom:1px solid var(--oc-border)}
.ap-knowledge-list>li:last-child{border-bottom:0}
.ap-knowledge-list>li:focus{outline:2px solid var(--oc-focus);outline-offset:2px;border-radius:4px}
.ap-knowledge-text{flex:1 1 100%;font-size:13px}
.ap-knowledge-list :is(.ap-knowledge-text,.ap-note,.ap-knowledge-title){min-width:0;max-width:100%;overflow-wrap:anywhere}
.ap-knowledge-title{font-size:13px;text-align:start}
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
