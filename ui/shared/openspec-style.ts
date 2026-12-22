// The one stylesheet seam of the OpenSpec reading. Each view module brings its own CSS text (named beside its renderer);
// this file holds only what the shell itself lays out: the temporary panel's frame and the board's two columns.
export const OPENSPEC_SHELL_CSS = `
.ap-openspec{display:flex;flex-direction:column;gap:12px;min-width:0}
.ap-surface-panel[data-openspec] .ap-openspec{margin-top:4px}
.ap-board.ap-openspec-board>.ap-plan-list.ap-openspec-column{display:flex;flex-direction:column;gap:12px;margin-inline:-6px;padding-inline:6px}
.ap-board.ap-openspec-board .ap-openspec-empty{min-height:8rem}
.ap-openspec .ap-surface-view-switch:not(.ap-reading-switch){width:100%}
`;
