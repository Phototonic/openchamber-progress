// Board library controls styles, appended after style.ts: the list header row with its Plans menu,
// the narrow chooser beside it, Select mode's bar and the Hide quiet row inside Filters.
export const BOARD_CSS = `
.ap-plan-list-head{align-items:center;gap:4px 8px}
.ap-plan-list-head>.ap-more{margin-inline-start:auto;flex:none}
.ap-plan-list-head>.ap-reading-switch{order:0;margin-inline-start:0}
.ap-plan-list-head>.ap-reading-switch~:is(.ap-region-h,.ap-board-picker,.ap-insights-head){flex:1 1 100%}
.ap-insights-head{justify-content:space-between;gap:8px;min-width:0}
.ap-plan-list-head>.ap-selection-bar{order:3;flex:1 1 100%}
.ap-plan-list-head .ap-region-h{flex:0 1 auto;min-width:0}
.ap-filters-quiet{display:flex;align-items:center;min-width:0}
.ap-filters-quiet .ap-quiet-check{min-width:0;overflow-wrap:anywhere}
.ap-board-project-head{display:flex;align-items:baseline;gap:4px 12px;padding:0 8px 2px}
.ap-board-project-head>.ap-h{flex:1 1 auto;min-width:0;overflow-wrap:anywhere}
.ap-board-project-head>.ap-link{flex:none;color:var(--oc-muted)}
.ap-board-project-head>:is(.ap-link:hover,[aria-current]){color:var(--oc-fg)}
.ap-board-project-head:has([aria-current]){padding-block:6px;border-radius:var(--oc-radius,8px);background:var(--oc-hover)}
.ap-board-project-head:has([aria-current])>.ap-h{color:var(--oc-fg)}
@media(forced-colors:active){.ap-board-project-head:has([aria-current]){outline:1px solid Highlight}}
.ap-plan-list .ap-knowledge-entry{display:none}
.ap-knowledge{gap:14px;container-type:inline-size}
.ap-knowledge-head{gap:6px 10px}
.ap-knowledge-head>.ap-region-h{margin-inline-start:-4px}
.ap-knowledge-tools{display:flex;align-items:center;justify-content:space-between;gap:8px;flex:1 1 16rem;min-width:0}
.ap-knowledge-tools>[data-testid="project-plans-back"]{flex:none}
.ap-knowledge-project{min-width:0;max-width:min(24rem,100%)}
.ap-knowledge-parts{display:grid;grid-template-columns:minmax(0,1fr);gap:20px 32px;align-items:start}
@container(min-width:640px){.ap-knowledge-parts:has(>:nth-child(2)){grid-template-columns:minmax(0,1fr) minmax(0,1fr)}}
.ap-knowledge h3{font-size:13px;color:var(--oc-fg)}
.ap-knowledge-group{margin:4px 0 0;font-size:11.5px;font-weight:600;color:var(--oc-muted)}
.ap-knowledge-group>.ap-fold-toggle{padding-inline-start:0}
.ap-knowledge-list{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:2px;min-width:0}
.ap-knowledge-item{display:flex;align-items:flex-start;gap:10px;min-width:0;padding:5px 0}
.ap-knowledge-plan{align-items:baseline}
.ap-knowledge-item:focus{outline:2px solid var(--oc-focus);outline-offset:2px;border-radius:4px}
.ap-knowledge-item>.ap-mark{margin-top:1px}
.ap-knowledge-main{display:flex;flex-direction:column;align-items:flex-start;gap:2px;flex:1 1 auto;min-width:0;overflow-wrap:anywhere}
.ap-knowledge-main>.ap-mini-bar{width:100%}
.ap-knowledge-main>.ap-link{max-width:100%;text-align:start}
:is(.ap-knowledge-text,.ap-knowledge-main>.ap-knowledge-title){font-size:13px}
.ap-knowledge-count{flex:none;color:var(--oc-muted);font-size:12px;font-variant-numeric:tabular-nums}
.ap-knowledge-cluster{padding-top:4px}
.ap-board.ap-today-board{grid-template-columns:minmax(0,1fr)}
.ap-today .ap-surface-view-switch{flex:none}
.ap-today .ap-fold-toggle{text-align:start}
.ap-today-summary{margin:0;font-size:14px;line-height:1.45;color:var(--oc-fg);overflow-wrap:anywhere}
.ap-today-now{display:flex;flex-direction:column;gap:20px;min-width:0}
.ap-today :is(h2,h3)>.ap-note{font-weight:400}
.ap-today-empty{margin:0;font-size:12.5px}
.ap-today-plan{display:flex;flex-direction:column;align-items:stretch;gap:2px;min-width:0;padding:4px 0 8px}
.ap-today-plan>.ap-link{align-self:flex-start}
.ap-today-plan-head{display:flex;flex-wrap:wrap;align-items:baseline;gap:2px 10px;min-width:0;overflow-wrap:anywhere}
.ap-today-title{font-size:13px;font-weight:600;text-align:start;overflow-wrap:anywhere}
.ap-today .ap-knowledge-main>.ap-link{font-size:13px;text-decoration:none}
.ap-today .ap-knowledge-main>.ap-link:hover{text-decoration:underline}
.ap-today-closed{font-size:11.5px;color:var(--oc-fg)}
.ap-today-tag{padding:0 6px;border:1px solid var(--oc-border);border-radius:999px;font-size:11px;color:var(--oc-muted)}
.ap-today-facts>*{min-width:0;overflow-wrap:anywhere}
.ap-today-facts .ap-inbox-cat{display:inline;padding:0;background:none;font-size:inherit;color:inherit;vertical-align:baseline}
.ap-today-reason{margin:0;font-size:12.5px;color:var(--oc-fg);overflow-wrap:anywhere}
@media(pointer:coarse){
.ap-today .ap-fold-toggle{min-height:44px}
/* A target of 44px around the title's own line, so the mark and the time stay level with it. */
.ap-today .ap-link{position:relative;min-height:44px;margin-block:-13px}
.ap-today .ap-knowledge-item{padding-block:13px}
.ap-today .ap-today-plan{padding-block:14px 0}
.ap-today .ap-today-plan>.ap-link{margin-block:0}
}
@media(min-width:820px){
/* The open menu hangs below the header row; a short list must not clip it or scroll for it. */
.ap-plan-list:has(.ap-more-popup:not([hidden])){overflow:visible}
}
@media(max-width:819px){
.ap-board.ap-has-chooser:not(.ap-selecting) .ap-knowledge-entry{display:block;margin-block:-8px}
/* Chooser (title), the list's own active count and the Plans menu share one row. */
.ap-plan-list-head>.ap-board-picker{display:flex;flex:1 1 8rem;min-width:0;max-width:100%;margin-inline-start:0}
.ap-board.ap-has-chooser:not(.ap-selecting) .ap-plan-list-head .ap-list-name,.ap-board.ap-has-chooser:not(.ap-selecting) .ap-plan-list-head .ap-list-sep{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
.ap-board.ap-has-chooser:not(.ap-selecting) .ap-plan-list-head .ap-region-h{flex:none;padding-inline:0;font-weight:500;color:var(--oc-muted);white-space:nowrap}
/* The chooser shows the title, so the plan header's own title line is visually hidden but stays the focus target. */
.ap-board.ap-has-chooser .ap-plan-lead{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
.ap-board.ap-selecting .ap-plan-list-head>.ap-board-picker{display:none}
}
`;
