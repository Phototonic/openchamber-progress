// The one stylesheet seam of the OpenSpec reading. Each view module brings its own CSS text (named beside its renderer);
// this file holds only what the shell itself lays out: the temporary panel's frame and the board's two columns.
// The view switch's buttons shrink to their words here, so the shared 44 px coarse-pointer minimum is restated after it.
export const OPENSPEC_SHELL_CSS = `
.ap-openspec{display:flex;flex-direction:column;gap:12px;min-width:0}
.ap-surface-panel[data-openspec] .ap-openspec{margin-top:4px}
.ap-board.ap-openspec-board>.ap-plan-list.ap-openspec-column{display:flex;flex-direction:column;gap:12px}
.ap-board.ap-openspec-board .ap-openspec-empty{min-height:8rem}
.ap[data-surface] .ap-openspec .ap-surface-view-switch{display:flex;flex-wrap:wrap;width:100%}
.ap[data-surface] .ap-openspec .ap-surface-view-switch .oc-sdk-btn[data-size]{flex:1 1 auto;width:auto;min-width:0;padding-inline:6px;overflow-wrap:normal;word-break:normal;hyphens:manual}
@media(pointer:coarse){.ap[data-surface] .ap-openspec .ap-surface-view-switch .oc-sdk-btn[data-size]{min-width:44px}}
[data-device-pointer="coarse"] .ap[data-surface] .ap-openspec .ap-surface-view-switch .oc-sdk-btn[data-size]{min-width:44px}
`;
