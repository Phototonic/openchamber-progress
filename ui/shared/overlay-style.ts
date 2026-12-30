// Styles for the surface menu's drill-in rows, trailing values and text trigger, and for the
// painted non-modal dialog and sheet (overlay.ts). Appended after style.ts. Colours come only from
// host tokens; nothing here animates; coarse pointers get 44px targets from the shared device hook
// or the pointer media query. The menu rows keep the `.ap-more-row` class, so the shared 44px and
// forced-colour rules in style.ts still apply to them.
export const OVERLAY_CSS = `
.ap-more-row[data-value],.ap-more-row[data-drill=""]{display:flex;align-items:baseline}
/* A flex row would drop the checkmark's trailing space; keep it so a checked row with a value matches a plain one */
.ap-more-row[data-value]::before{white-space:pre}
.ap-more-row[data-value] .ap-more-label{min-width:0;overflow-wrap:anywhere}
.ap-more-row[data-value][data-drill=""] .ap-more-label{min-width:min-content;overflow-wrap:normal}
.ap-more-value{margin-inline-start:auto;padding-inline-start:12px;flex:none;color:var(--oc-muted);font-variant-numeric:tabular-nums}
/* A long choice takes a second line before the name beside it is broken */
.ap-more-row[data-value][data-drill=""] .ap-more-value{flex:0 1 auto;text-align:end}
.ap-more-row[data-drill=""]::after{content:'›';flex:none;padding-inline-start:12px;color:var(--oc-muted)}
.ap-more-row[data-drill=""]:not([data-value])::after{margin-inline-start:auto}
.ap-more-popup[data-align="start"]{right:auto;left:0}
.ap-more .ap-actions-btn.ap-more-text{gap:6px;padding-inline:10px;font:inherit}
.ap-more-trigger-text{white-space:nowrap}
.ap-more-heading{margin:0;padding:8px 12px 2px;font-size:12px;font-weight:600;color:var(--oc-muted)}
.ap-overlay{display:flex;flex-direction:column;min-width:0;min-height:0;box-sizing:border-box;background:var(--oc-elevated,var(--oc-bg));color:var(--oc-fg);border:1px solid var(--oc-border);border-radius:8px;overflow:hidden}
.ap-dialog{max-height:min(70vh,34rem)}
.ap-sheet{max-height:min(60vh,28rem);box-shadow:0 -4px 16px color-mix(in srgb,var(--oc-fg) 10%,transparent)}
.ap-overlay-head{display:flex;align-items:center;justify-content:space-between;gap:8px;flex:none;padding:6px 6px 6px 12px;border-bottom:1px solid var(--oc-border)}
.ap-overlay-title{margin:0;min-width:0;font-size:13px;font-weight:600;line-height:1.3;overflow-wrap:anywhere}
.ap-overlay-title:focus{outline:none}
.ap-overlay-title:focus-visible{outline:2px solid var(--oc-focus,var(--oc-info));outline-offset:2px;border-radius:2px}
.ap-overlay-close{flex:none;min-height:28px;padding:4px 10px;border:1px solid var(--oc-border);border-radius:6px;background:transparent;color:var(--oc-fg);font:inherit;cursor:pointer}
.ap-overlay-close:hover{background:var(--oc-hover)}
.ap-overlay-close:focus-visible{outline:2px solid var(--oc-focus,var(--oc-info));outline-offset:2px}
.ap-overlay-body{flex:1 1 auto;min-height:0;overflow:auto;overscroll-behavior:contain;padding:10px 12px;overflow-wrap:anywhere}
@media(pointer:coarse){.ap-overlay-close{min-height:44px;min-width:44px}}
[data-device-pointer="coarse"] .ap-overlay-close{min-height:44px;min-width:44px}
@media(forced-colors:active){
.ap-overlay,.ap-overlay-close{border-color:CanvasText}
.ap-overlay-title:focus-visible,.ap-overlay-close:focus-visible{outline:2px solid Highlight}
}
`;
