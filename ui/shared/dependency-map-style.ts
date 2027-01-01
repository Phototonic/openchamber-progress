// Map-only guest CSS, injected by dependency-map-view.ts once per document. Kept out of the shared
// stylesheet so Work Status, which never mounts the map, ships no map code.
// Colours come only from host tokens; the shared stylesheet's reduced-motion and hidden-frame rules
// (!important, style.ts) still stop every map animation, so it never sets !important itself.
/** Container width from which the details sit beside the strip, and selecting never moves anything. */
export const MAP_WIDE = 760;
/** Height of the row under the canvas: fixed in a wide frame, the most in a narrow one. A short frame gives the map its share. */
const MAP_UNDER = 'clamp(150px,28dvh,226px)', MAP_UNDER_NARROW = 'clamp(150px,25dvh,320px)', MAP_ASK = 'clamp(190px,29dvh,380px)';
export const MAP_CSS = `
/* Dependency map (one renderer for board and rail). A card's and an arrow's colours, borders and strength cross over
   when its state or the selection changes, so a plan played back over time reads calmly; panning, zooming, layout and
   focus rings apply instantly. What keeps moving is only reported work: the arrows into a task being worked on and that
   task's mark, under the map region's own gate (see Arrow state below). Reduced motion stops both (style.ts).
   A state is always a distinct mark shape with words in the card's name; colour only reinforces it. Card places come
   inline from the full-plan layout, so filters hide cards in place and a state never changes a card's size. */
.ap-map{container:ap-map/inline-size;display:flex;flex-direction:column;gap:12px;min-width:0}
.ap-map-head{display:flex;flex-direction:column;gap:8px;min-width:0}
.ap-map-head[hidden]{display:none}
.ap-map-top{display:flex;flex-wrap:wrap;align-items:flex-start;justify-content:space-between;gap:8px 16px;min-width:0}
.ap-map-titles{display:flex;flex-direction:column;gap:3px;flex:1 1 16rem;min-width:0}
.ap-map-titles .ap-plan-title{overflow-wrap:anywhere}
.ap-map-actions{display:flex;flex-wrap:wrap;gap:6px;flex:none;max-width:100%}
.ap-map .oc-sdk-btn:focus-visible{outline:2px solid var(--oc-focus);outline-offset:-2px}
.ap-map-notice{min-width:0;font-size:12px}
.ap-map-notice-row{display:flex;flex-wrap:wrap;align-items:center;gap:6px 12px;min-width:0}
.ap-map-notice-row>p{flex:1 1 18rem;min-width:0}
.ap-map-notice[data-tone="quiet"]{padding:6px 10px;border-left:3px solid var(--oc-info);border-radius:4px;background:color-mix(in srgb,var(--oc-info) 7%,transparent)}
.ap-map-notice[data-floating]{position:absolute;z-index:2;left:8px;bottom:8px;max-width:calc(100% - 16px);box-sizing:border-box;padding:4px 10px;border:1px solid var(--oc-border);border-left:3px solid var(--oc-info);border-radius:6px;background:var(--oc-bg)}
.ap-map-notice[data-floating] .ap-map-notice-row>p{flex:0 1 auto}
.ap-map-notice[data-tone="warning"]{padding:8px 12px;border-left:3px solid var(--oc-warning);border-radius:4px;background:color-mix(in srgb,var(--oc-warning) 9%,transparent)}
.ap-map-notice[data-tone="neutral"]{padding:12px 14px;border-radius:var(--oc-radius,10px);background:var(--oc-muted-surface)}
.ap-map-context{font-size:12px;color:var(--oc-muted);max-width:86ch}
.ap-map-context strong{color:var(--oc-fg);font-weight:600}
.ap-map-controls{display:flex;flex-wrap:wrap;align-items:center;gap:8px 16px;min-width:0;padding-top:10px;border-top:1px solid var(--oc-border)}
.ap-map-field{display:inline-flex;align-items:center;gap:6px;min-width:0;max-width:100%;font-size:12px}
.ap-map-field-label{flex:none;color:var(--oc-muted)}
.ap-map-select{min-width:0;max-width:min(20rem,100%);height:26px;padding:0 4px 0 7px;border:1px solid var(--oc-border);border-radius:6px;background:var(--oc-bg);color:var(--oc-fg);font:inherit;font-size:12px;text-overflow:ellipsis;cursor:pointer}
.ap-map-select:hover{border-color:color-mix(in srgb,var(--oc-fg) 35%,var(--oc-bg))}
.ap-map-select:focus-visible{outline:2px solid var(--oc-focus);outline-offset:1px}
.ap-map-hidden{flex:1 1 14rem;min-width:0;font-size:11.5px;color:var(--oc-muted);font-variant-numeric:tabular-nums}
/* Pressed-button pair: map Show all / Unfinished (the list's look) */
.ap-map-pair{display:flex;flex-wrap:wrap;gap:4px;min-width:0}
.ap-map-pair [aria-pressed="true"]{font-weight:600}
.ap-map-pair .oc-sdk-btn:focus-visible{outline:2px solid var(--oc-focus);outline-offset:1px}
.ap-map-body{display:grid;grid-template-columns:minmax(0,1fr);gap:12px;align-items:start;min-width:0}
.ap-map-stage{position:relative;display:flex;flex-direction:column;gap:6px;min-width:0}
/* Under the canvas: the owner's strip, with the selected task's details beside it in a row of fixed height, so
   selecting never moves anything. In a narrow frame the details take the strip's place. */
.ap-map-under{display:grid;grid-template-columns:minmax(0,1fr);gap:12px;min-width:0}
.ap-map-under[hidden]{display:none}
.ap-map-strip{min-width:0;box-sizing:border-box}
/* A low row that only says what is next gives its place to the details. */
.ap-map-under[data-quiet][data-details]>.ap-map-strip{display:none}
@container ap-map (max-width:${MAP_WIDE-1}px){
  .ap-map .ap-map-under[data-details]>.ap-map-strip{display:none}
  /* The lanes scroll inside, so the whole strip stands above the footer bar. On touch the page scrolls to them. */
  .ap-map:not([data-pointer="coarse"]) .ap-map-under:not([data-details])>.ap-map-strip:has(>.ap-strip){display:flex;flex-direction:column;max-height:${MAP_UNDER_NARROW}}
  .ap-map:not([data-pointer="coarse"]) .ap-map-strip>.ap-strip{flex:0 1 auto;height:auto;min-height:0}
  /* A supplied card's details have the height that the canvas leaves to the strip, so they end inside the frame and scroll there. */
  .ap-map[data-kind]:not([data-pointer="coarse"]) .ap-map-under>.ap-map-inspector{max-height:var(--ap-map-kept,${MAP_UNDER_NARROW})}
  /* A request with its answer box has one height, so that the box stands above the footer bar and typing moves nothing. */
  .ap-map:not([data-pointer="coarse"]) .ap-map-under:has(.ap-map-ask)>.ap-map-inspector{height:${MAP_ASK};max-height:none}
}
@container ap-map (min-width:${MAP_WIDE}px){
  .ap-map-under{--ap-map-row:${MAP_UNDER};height:var(--ap-map-row)}
  .ap-map[data-pointer="coarse"] .ap-map-under{--ap-map-row:226px}
  .ap-map-under[data-quiet]:not([data-details]){height:auto}
  .ap-map-under[data-details]:not([data-quiet]):has(>.ap-map-strip){grid-template-columns:minmax(0,36%) minmax(0,1fr)}
  .ap-map-under>:is(.ap-map-strip,.ap-map-inspector){box-sizing:border-box;height:var(--ap-map-row);max-height:none;overflow:auto}
  .ap-map-under[data-quiet]>.ap-map-strip{height:auto;overflow:visible}
}
.ap-map-inspector:focus{outline:none}
.ap-map-inspector:focus-visible{outline:2px solid var(--oc-focus);outline-offset:-2px}
/* Text that goes on below the edge of a card's details fades there; at its end the fade lies on the empty edge. An answer box below its request stands on that edge itself; one beside the request has the fade behind it. */
.ap-map:is([data-kind],:not([data-pointer="coarse"])) .ap-map-inspector:not(:has(.ap-reply))::after{content:'';position:sticky;bottom:-12px;z-index:1;flex:none;height:30px;margin:-9px 0 -12px;background:linear-gradient(transparent,var(--oc-bg) 85%);pointer-events:none}
@container ap-map (min-width:530px){.ap-map:not([data-pointer="coarse"]) .ap-map-inspector:has(.ap-reply)::after{content:'';position:sticky;bottom:-12px;z-index:0;flex:none;height:30px;margin:-9px 0 -12px;background:linear-gradient(transparent,var(--oc-bg) 85%);pointer-events:none}}
.ap-map-inspector-head{display:flex;align-items:flex-start;gap:9px;min-width:0}
.ap-map-inspector-head>.ap-map-inspector-title{flex:1 1 8rem;margin:0}
/* So narrow that the title would break inside words beside the button: it takes a line of its own. */
@container ap-map (max-width:260px){.ap-map-inspector-head{flex-wrap:wrap}.ap-map-inspector-head>.ap-map-inspector-title{order:1;flex-basis:100%}.ap-map-inspector-head>.ap-map-inspector-actions{margin-left:auto}}
.ap-map-inspector-actions{display:flex;flex-wrap:wrap;justify-content:flex-end;gap:4px;min-width:0}
.ap-map-inspector-actions:empty{display:none}
.ap-map-viewport{position:relative;min-width:0;min-height:0;max-height:64vh;overflow:auto;border:1px solid var(--oc-border);border-radius:12px;background-color:color-mix(in srgb,var(--oc-fg) 2%,var(--oc-bg));background-image:radial-gradient(circle at 1px 1px,color-mix(in srgb,var(--oc-fg) 11%,transparent) 1px,transparent 1.5px);background-size:22px 22px;background-attachment:local}
.ap-map[data-frame="rail"] .ap-map-viewport{max-height:300px}
.ap-map-world{position:relative}
/* Interactive canvas: a fixed-height clipped viewport; the world is transformed, never scrolled */
.ap-map-viewport[data-interactive]{height:340px;max-height:none;overflow:hidden;overflow:clip;cursor:grab;touch-action:none;user-select:none;-webkit-user-select:none;-webkit-touch-callout:none;overscroll-behavior:contain}
.ap-map[data-frame="rail"] .ap-map-viewport[data-interactive]{max-height:none}
/* As tall as the room there is for the canvas; a small plan's canvas is lower. Only measured. */
.ap-map-room{position:absolute;left:0;top:0;width:0;visibility:hidden;pointer-events:none}
/* Touch: the interactive canvas owns its gestures (touch-action:none): one finger pans, two pinch the
   map's own zoom (dependency-map-interaction.ts MAP_TOUCH); mouse, pen, wheel and keys are unchanged.
   The page scrolls from everything around the canvas, so on a coarse pointer the canvas is held to
   about half the frame height (mapRoomHeight), leaving the header, toolbar and details as scroll handles. */
/* Coarse pointer (the host's device hint, else the pointer media query; presentation only): every map
   control is at least 44 x 44 CSS px. Cards are already larger than that at the readable zoom. */
.ap-map[data-pointer="coarse"] .ap-map-tool{min-width:44px;height:auto;min-height:44px}
.ap-map[data-pointer="coarse"] .oc-sdk-btn{min-width:44px;min-height:44px}
.ap-map[data-pointer="coarse"] .ap-map-select{height:44px;font-size:16px}
.ap-map[data-pointer="coarse"] :is(.ap-map-help-trigger,.ap-map-groups>summary,.ap-map-preview-results>summary){box-sizing:border-box;min-height:44px;padding-block:12px}
.ap-map[data-pointer="coarse"] .ap-map-rel-item{min-height:44px;align-items:center}
.ap-map-viewport[data-dragging]{cursor:grabbing}
/* Edge fade: cut-off content fades over 36 CSS px at an edge, only while content continues past it
   (data-fade-*, set by the view). The mask is on the untransformed layer inside the viewport, so the
   frame's border and corners and the toolbar are never faded. An edge clears while a focused or
   selected card is in its strip. A map with supplied states opens on whole cards, some of them near an edge, and has a
   narrower fade that leaves their text alone. Forced colours show cut-off cards at full contrast.
   The widths are not inherited: a fade that comes or goes restyles the layer, not every card on it. */
.ap-map-layer{position:absolute;inset:0}
@property --ap-fade-start{syntax:"<length>";inherits:false;initial-value:0px}
@property --ap-fade-end{syntax:"<length>";inherits:false;initial-value:0px}
@property --ap-fade-top{syntax:"<length>";inherits:false;initial-value:0px}
@property --ap-fade-bottom{syntax:"<length>";inherits:false;initial-value:0px}
.ap-map-layer{--ap-fade-start:0px;--ap-fade-end:0px;--ap-fade-top:0px;--ap-fade-bottom:0px}
.ap-map-viewport[data-fade-left]>.ap-map-layer{--ap-fade-start:36px}
.ap-map[data-kind] .ap-map-viewport[data-fade-left]>.ap-map-layer{--ap-fade-start:10px}
.ap-map-viewport[data-fade-right]>.ap-map-layer{--ap-fade-end:36px}
.ap-map[data-kind] .ap-map-viewport[data-fade-right]>.ap-map-layer{--ap-fade-end:10px}
.ap-map-viewport[data-fade-top]>.ap-map-layer{--ap-fade-top:36px}
.ap-map[data-kind] .ap-map-viewport[data-fade-top]>.ap-map-layer{--ap-fade-top:10px}
.ap-map-viewport[data-fade-bottom]>.ap-map-layer{--ap-fade-bottom:36px}
.ap-map[data-kind] .ap-map-viewport[data-fade-bottom]>.ap-map-layer{--ap-fade-bottom:10px}
.ap-map-viewport:is([data-fade-left],[data-fade-right],[data-fade-top],[data-fade-bottom])>.ap-map-layer{mask-image:linear-gradient(to right,transparent 0,#000 var(--ap-fade-start),#000 calc(100% - var(--ap-fade-end)),transparent 100%),linear-gradient(to bottom,transparent 0,#000 var(--ap-fade-top),#000 calc(100% - var(--ap-fade-bottom)),transparent 100%);mask-composite:intersect}
@media (forced-colors:active){.ap-map-viewport>.ap-map-layer.ap-map-layer{mask-image:none}}
.ap-map-viewport[data-interactive] .ap-map-world{position:absolute;left:0;top:0;transform-origin:0 0}
.ap-map-viewport[data-interactive]:focus-visible{outline:2px solid var(--oc-focus);outline-offset:-3px}
.ap-map-toolbar{position:relative;display:flex;flex-wrap:wrap;align-items:center;gap:6px 10px;min-width:0}
/* The view switch, the key and the tools share one row where there is room; the tools take a second one otherwise. */
.ap[data-surface] .ap-map .ap-map-toolbar>.ap-surface-view-switch{flex:0 1 auto;width:auto;margin-right:auto}
.ap-map-toolbar>[data-testid="plan-view"] .oc-sdk-btn{padding-inline:6px}
.ap-map-key{display:none}
@container ap-map (min-width:${MAP_WIDE}px){
  .ap-map-key{display:flex;flex:1 1 0;flex-wrap:wrap;justify-content:flex-end;gap:0 14px;min-width:0;height:28px;overflow:hidden;font-size:12px;line-height:28px;color:var(--oc-muted)}
  .ap-map-key>span{display:flex;align-items:center;gap:5px;white-space:nowrap}
  .ap[data-surface] .ap-map .ap-map-toolbar>.ap-surface-view-switch{margin-right:0}
}
.ap-map-filter-line{display:flex;flex-wrap:wrap;align-items:center;gap:4px 8px;font-size:12px;color:var(--oc-muted)}
.ap-map-tool-set{display:flex;flex-wrap:wrap;align-items:center;gap:2px;min-width:0;max-width:100%}
.ap-map-toolbar>.ap-map-tool-set{margin-left:auto}
.ap-map-tool{display:inline-flex;align-items:center;justify-content:center;gap:5px;min-width:28px;height:28px;padding:0 6px;border:1px solid var(--oc-border);border-radius:6px;background:var(--oc-bg);color:var(--oc-fg);font:inherit;font-size:12px;line-height:1;white-space:nowrap;cursor:pointer}
.ap-map-tool:hover{background:var(--oc-hover,color-mix(in srgb,var(--oc-fg) 6%,var(--oc-bg)))}
.ap-map-tool:active{background:color-mix(in srgb,var(--oc-fg) 10%,var(--oc-bg))}
.ap-map-tool[aria-pressed="true"]{border-color:currentColor;background:var(--oc-muted-surface);box-shadow:inset 0 0 0 1px currentColor;font-weight:600}
.ap-map-tool:focus{outline:none}
.ap-map-tool:focus-visible{outline:2px solid var(--oc-focus);outline-offset:1px}
.ap-map-icon{flex:none;width:14px;height:14px;fill:none;stroke:currentColor;stroke-width:1.6;stroke-linecap:round;stroke-linejoin:round}
.ap-map-zoom{position:absolute;z-index:4;right:8px;top:calc(100% + 6px);padding:4px 8px;border-radius:4px;background:var(--oc-bg);color:var(--oc-fg);font-size:11.5px;font-variant-numeric:tabular-nums;pointer-events:none}
.ap-map-zoom[hidden]{display:none}
.ap-map-help{min-width:0;font-size:12px;color:var(--oc-muted)}
.ap-map-help-trigger{position:relative;display:flex;align-items:center;justify-content:center;box-sizing:border-box;cursor:pointer;width:28px;height:28px;border:1px solid var(--oc-border);border-radius:6px;background:var(--oc-bg);color:var(--oc-fg);font-weight:600;list-style:none}
.ap-map-help-trigger::-webkit-details-marker{display:none}
.ap-map-toolbar :is(.ap-map-tool,.ap-map-help-trigger){border-color:transparent;background:transparent}
.ap-map-toolbar :is(.ap-map-tool,.ap-map-help-trigger):hover,.ap-map-help[open]>.ap-map-help-trigger{background:var(--oc-hover,var(--oc-muted-surface))}
.ap-map-toolbar .ap-map-tool[aria-pressed="true"]{border-color:currentColor;background:var(--oc-muted-surface)}
.ap-map-help-trigger[data-filtered]::after{content:"";position:absolute;top:2px;right:2px;width:5px;height:5px;border-radius:50%;background:var(--oc-primary)}
.ap-map-help[open]>.ap-map-help-body{position:absolute;z-index:6;top:calc(100% + 4px);right:0;box-sizing:border-box;width:min(34rem,100%);max-height:min(65vh,32rem);overflow:auto;overscroll-behavior:contain;padding:12px;border:1px solid var(--oc-border);border-radius:6px;background:var(--oc-bg);box-shadow:0 6px 18px color-mix(in srgb,var(--oc-fg) 14%,transparent)}
.ap-map-help-body .ap-map-controls{padding-top:0;border:0;align-items:flex-start}
.ap-map[data-pointer="coarse"] .ap-map-help-trigger{width:44px;height:44px;min-width:44px;padding:0}
.ap-map-inspector{max-height:max(340px,60dvh);overflow:auto;overscroll-behavior:contain}
.ap-map-inspector[hidden]{display:none}
.ap-map-help-trigger:focus-visible{outline:2px solid var(--oc-focus);outline-offset:2px}
.ap-map-help-body{display:flex;flex-direction:column;gap:4px;padding:8px 0}
.ap-map-help:not([open])>.ap-map-help-body{display:none}
@container ap-map (max-width:283px){.ap-map-tool-set{gap:0}}
.ap-map-help strong{color:var(--oc-fg);font-weight:600}
.ap-map-keys{line-height:1.5}
.ap-map-help kbd{display:inline-block;min-width:1.6em;padding:0 5px;border:1px solid var(--oc-border);border-bottom-width:2px;border-radius:4px;background:var(--oc-bg);color:var(--oc-fg);font:inherit;font-size:11px;line-height:1.5;text-align:center}
.ap-map-edges{position:absolute;left:0;top:0;overflow:visible;pointer-events:none}
.ap-map-edge{fill:none;stroke:color-mix(in srgb,var(--oc-fg) 40%,var(--oc-bg));stroke-width:2;stroke-linecap:round;transition:stroke .3s,opacity .2s}
.ap-map[data-compact] .ap-map-edge{stroke-width:1.7}
.ap-map-edge[data-tone="quiet"]{stroke:color-mix(in srgb,var(--oc-success) 48%,var(--oc-bg))}
.ap-map-edge[data-skipped]{stroke-dasharray:5 5}
.ap-map-edge[data-arrow-style="conditional"]{stroke-dasharray:9 5}
.ap-map-edge[data-arrow-style="children"]{stroke-width:2.25;stroke-dasharray:.1 5}
.ap-map-legend{display:flex;flex-wrap:wrap;gap:2px 16px;margin:0;padding:0;list-style:none;font-size:11.5px;color:var(--oc-muted)}
.ap-map-legend>li{display:inline-flex;align-items:center;gap:6px;min-width:0}
.ap-map-legend-line{flex:none;width:28px;height:8px}
.ap-map-arrowhead{fill:none;stroke-width:1.9;stroke-linecap:round;stroke-linejoin:round}
.ap-map-marker-open .ap-map-arrowhead{stroke:color-mix(in srgb,var(--oc-fg) 48%,var(--oc-bg))}
.ap-map-marker-quiet .ap-map-arrowhead{stroke:color-mix(in srgb,var(--oc-success) 60%,var(--oc-bg))}
/* A card: the title over its whole width, on up to three lines, then one line at the bottom with the state's mark before it. The state tints the card and its border. */
.ap-map-card{--ap-map-tone:var(--oc-border);position:absolute;box-sizing:border-box;display:grid;grid-template-columns:20px minmax(0,1fr);grid-template-rows:minmax(0,1fr) auto;gap:6px 9px;margin:0;padding:12px 15px 10px;border:1.5px solid var(--ap-map-tone);border-radius:12px;background:var(--oc-bg);color:var(--oc-fg);font:inherit;text-align:start;cursor:pointer;overflow:hidden;transition:background-color .3s,border-color .3s,opacity .2s}
.ap-map-card:hover{box-shadow:0 0 0 3px color-mix(in srgb,var(--oc-fg) 12%,transparent)}
.ap-map-card:focus{outline:none}
.ap-map-card:focus-visible{outline:2px solid var(--oc-focus);outline-offset:2px}
.ap-map-card>.ap-map-mark{grid-area:2/1;align-self:center;width:20px;height:20px}
.ap-map-card-title{grid-area:1/1/2/-1;align-self:start;box-sizing:border-box;margin-top:-1px;max-height:calc(3lh + 2px);font-size:13.5px;font-weight:620;line-height:17.5px;overflow:hidden;overflow-wrap:anywhere;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:3;padding-top:2px}
.ap-map-card>.ap-map-card-status{grid-area:2/2;font-size:12.5px}
.ap-map-card[data-mark="working"]{--ap-map-tone:var(--oc-info);background:color-mix(in srgb,var(--oc-info) 14%,var(--oc-bg))}
.ap-map-card[data-mark="blocked"]{--ap-map-tone:var(--oc-warning);background:color-mix(in srgb,var(--oc-warning) 14%,var(--oc-bg))}
.ap-map-card[data-mark="done"]{--ap-map-tone:color-mix(in srgb,var(--oc-success) 48%,var(--oc-bg));background:color-mix(in srgb,var(--oc-success) 11%,var(--oc-bg))}
.ap-map-card[data-mark="ready"]{--ap-map-tone:var(--oc-success)}
.ap-map-card:is([data-mark="waiting"],[data-mark="waiting-skipped"],[data-mark="pending"],[data-mark="unknown"],[data-mark="skipped"]){--ap-map-tone:color-mix(in srgb,var(--oc-muted) 45%,var(--oc-bg));color:color-mix(in srgb,var(--oc-fg) 80%,var(--oc-bg))}
.ap-map-card:is([data-mark="waiting"],[data-mark="waiting-skipped"],[data-mark="skipped"],[data-outside]){border-style:dashed}
.ap-map-card[data-outside]{background:color-mix(in srgb,var(--oc-fg) 3%,var(--oc-bg))}
.ap-map-card[aria-current="true"]{box-shadow:0 0 0 3px var(--oc-primary)}
/* Compact cards: the same parts, smaller. */
.ap-map[data-compact] .ap-map-card{grid-template-columns:16px minmax(0,1fr);gap:3px 6px;padding:8px 10px 7px;border-radius:10px}
.ap-map[data-compact] .ap-map-card>.ap-map-mark{width:15px;height:15px}
.ap-map[data-compact] .ap-map-card-title{font-size:12.5px;line-height:15.5px;margin-top:-2px}
.ap-map[data-compact] .ap-map-card>.ap-map-card-status{gap:5px;font-size:11.5px;line-height:17px;min-height:17px}
/* Zoom-safe rings: inside the transformed world, one screen pixel is 1px / zoom (capped). */
.ap-map-viewport[data-interactive] .ap-map-world{--ap-map-px:max(1px,min(calc(1px / var(--ap-map-zoom,1)),14px))}
.ap-map-viewport[data-interactive] .ap-map-card:focus-visible{outline-width:calc(2 * var(--ap-map-px));outline-offset:calc(2 * var(--ap-map-px))}
.ap-map-viewport[data-interactive] .ap-map-card[aria-current="true"]{box-shadow:0 0 0 calc(3 * var(--ap-map-px)) var(--oc-primary)}
/* Selection chain: what the selected task waits on and what waits on it keep their colours, an accent border and accent
   arrows; the rest recedes. Which side a card is on is where it stands, and its name says so. */
.ap-map[data-highlight] .ap-map-card:not([aria-current="true"]):not([data-related]){opacity:.34}
.ap-map[data-highlight] .ap-map-edge:not([data-path]){opacity:.28}
.ap-map-card[data-related]{border-color:var(--oc-primary)}
/* Around the card, not in it: a wider border would push the title into the last line on a map that is zoomed out. */
.ap-map-viewport[data-interactive] .ap-map-card[data-related]{box-shadow:0 0 0 calc(1.5 * (var(--ap-map-px) - 1px)) var(--oc-primary)}
.ap-map-viewport[data-interactive] .ap-map-card[data-related]:hover{box-shadow:0 0 0 calc(1.5 * (var(--ap-map-px) - 1px)) var(--oc-primary),0 0 0 calc(1.5 * (var(--ap-map-px) - 1px) + 3px) color-mix(in srgb,var(--oc-fg) 12%,transparent)}
.ap-map-card-rel{position:absolute;z-index:1;transform:translateX(-100%);padding:0 6px;border:1px solid currentColor;border-radius:4px;background:var(--oc-bg);font-size:10px;font-weight:600;letter-spacing:.02em;line-height:14px;white-space:nowrap;pointer-events:none;color:var(--oc-primary-text,var(--oc-primary))}
.ap-map-preview-bar{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:4px 8px;flex-wrap:wrap}
.ap-map-preview-results{padding:4px 8px;overflow-wrap:anywhere}
.ap-map-preview-results summary{cursor:pointer}
.ap-map-card-rel[data-preview="assumed"]{border-style:dashed}
.ap-map-card-rel[data-preview="ready"]{background:var(--oc-primary);color:var(--oc-primary-foreground,var(--oc-bg))}
.ap-map-card-rel[data-preview="remaining"]{border-width:2px}
.ap-map-edge[data-preview="assumed"]{stroke:var(--oc-primary);stroke-width:2.5;stroke-dasharray:6 3}
.ap-map-edge[data-preview="remaining"]{stroke:var(--oc-warning);stroke-width:2.5}
.ap-map-edge[data-path]{stroke:var(--oc-primary);stroke-width:3;opacity:1}
.ap-map-marker-path .ap-map-arrowhead{stroke:var(--oc-primary)}
/* Arrow state (eligible pictures only: active, unarchived, current; dependency-map-drawing.ts arrowCue).
   Working: blue dashes that run into the task being worked on. Blocked: a static warning line with a stop bar just
   before the head. Selection keeps chain colour and width; the dashes and the bar keep the state's shape. */
.ap-map-edge[data-arrow="working"]{stroke:color-mix(in srgb,var(--oc-info) 38%,var(--oc-bg))}
.ap-map-edge[data-arrow="blocked"]{stroke:var(--oc-warning)}
.ap-map-edge[data-arrow="working"][data-path]{stroke:color-mix(in srgb,var(--oc-primary) 40%,var(--oc-bg))}
.ap-map-edge[data-arrow="blocked"][data-path]{stroke:var(--oc-primary)}
.ap-map-bead{fill:none;stroke:var(--oc-info);stroke-width:2.4;stroke-linecap:round;stroke-dasharray:7 6;pointer-events:none}
.ap-map-bead[data-chain]{stroke:var(--oc-primary);stroke-width:3}
.ap-map[data-highlight] .ap-map-bead:not([data-chain]){opacity:.28}
.ap-map-marker-working .ap-map-arrowhead{stroke:var(--oc-info)}
.ap-map-marker-blocked .ap-map-arrowhead{stroke:var(--oc-warning)}
.ap-map-marker-blocked-path .ap-map-arrowhead{stroke:var(--oc-primary)}
.ap-map-stopbar{fill:var(--oc-warning)}
/* At an earlier time nothing moves: the arrow into the work of that time is a whole blue line. */
.ap-map[data-moment] .ap-map-bead{display:none}
.ap-map-edge[data-absent]{opacity:.22}
/* While a replay plays, each change is pointed at once: a ring that opens and fades on the card, and a light along the arrows
   a finished task opens. Two names for one ring, so that a card that changes twice in a row starts again. */
.ap-map-card[data-changed="1"]{animation:ap-map-ring .6s ease-out}
.ap-map-card[data-changed="2"]{animation:ap-map-ring-again .6s ease-out}
@keyframes ap-map-ring{from{outline:2px solid var(--ap-map-tone);outline-offset:0}to{outline:2px solid transparent;outline-offset:9px}}
@keyframes ap-map-ring-again{from{outline:2px solid var(--ap-map-tone);outline-offset:0}to{outline:2px solid transparent;outline-offset:9px}}
.ap-map-light{fill:none;stroke:var(--oc-success);stroke-width:4;stroke-linecap:round;stroke-dasharray:18 200;stroke-dashoffset:18;opacity:0;animation:ap-map-light .7s ease-in-out;pointer-events:none}
@keyframes ap-map-light{0%{stroke-dashoffset:18;opacity:0}15%,80%{opacity:.9}100%{stroke-dashoffset:-100;opacity:0}}
.ap-map[data-moment] .ap-map-edge[data-arrow="working"]:not([data-path]){stroke:var(--oc-info)}
.ap-map[data-moment] .ap-map-edge[data-arrow="working"][data-path]{stroke:var(--oc-primary)}
/* Motion, only under the region's [data-motion="on"] (permission + cost bounds, dependency-map-canvas.ts applyMotion) and on
   the shared 2.4 s reported-work phase (app.ts): the dashes run three lengths a cycle, and the working card's ring turns
   once. Steady loops, never a fill or a percentage. */
[data-motion="on"] .ap-map-flows .ap-map-bead{animation:ap-map-flow 2.4s linear infinite}
@keyframes ap-map-flow{from{stroke-dashoffset:0}to{stroke-dashoffset:-39}}
.ap-map-card>.ap-map-mark[data-mark="working"] circle:first-child{stroke-dasharray:29 9.96;transform-origin:50% 50%}
[data-motion="on"] .ap-map-card>.ap-map-mark[data-mark="working"] circle:first-child{animation:ap-map-turn 2.4s linear infinite}
.ap-map[data-highlight] .ap-map-card:not([aria-current="true"]):not([data-related])>.ap-map-mark circle:first-child{animation:none}
@keyframes ap-map-turn{to{transform:rotate(360deg)}}
.ap-map-card-status{display:flex;align-items:center;gap:7px;min-width:0;font-size:11.5px;line-height:19px;min-height:20px}
.ap-map-card-word{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:color-mix(in srgb,var(--oc-muted) 80%,var(--oc-fg))}
:is(.ap-map-card,.ap-map-card-status)[data-mark="working"] :is(.ap-map-card-word,.ap-map-card-time){color:var(--oc-info-text);font-weight:600}
:is(.ap-map-card,.ap-map-card-status)[data-mark="ready"] .ap-map-card-word{color:var(--oc-success-text,var(--oc-success));font-weight:600}
:is(.ap-map-card,.ap-map-card-status)[data-mark="blocked"] .ap-map-card-word{color:var(--oc-warning-text,var(--oc-warning));font-weight:600}
.ap-map-card-time.ap-map-card-time{flex:none;font-size:inherit;color:color-mix(in srgb,var(--oc-muted) 80%,var(--oc-fg));font-variant-numeric:tabular-nums;white-space:nowrap}
.ap-map-card[data-mark="blocked"] .ap-map-card-status>.ap-map-who-badge{margin-left:auto}
/* A mark, a badge and a word on one line: tight enough that "Needs you" is never cut. */
.ap-map-card .ap-map-card-status[data-who]{gap:4px;margin-inline:-3px;letter-spacing:-.015em}
.ap-map[data-compact] .ap-map-card .ap-map-card-status[data-who]{gap:3px;margin-inline:-2px -4px;letter-spacing:-.025em}
.ap-map-card-child{min-width:0;margin-left:auto;padding:0 7px;border-radius:999px;background:color-mix(in srgb,var(--oc-fg) 9%,transparent);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:11px;line-height:17px;font-variant-numeric:tabular-nums}
/* Who: a letter on a tone of its own, turned from the host's accent so it stays in the theme. The letter keeps the text colour. */
.ap-map-who-badge{--ap-who:var(--oc-primary);position:relative;flex:none;display:inline-grid;place-items:center;width:19px;height:19px;border-radius:50%;background:color-mix(in srgb,var(--ap-who) 34%,var(--oc-bg));color:var(--oc-fg);font-size:10.5px;font-weight:700;line-height:1}
@supports (color:oklch(from red l c h)){
  .ap-map-who-badge[data-tone="0"]{--ap-who:oklch(from var(--oc-primary) l max(c,.11) h)}
  .ap-map-who-badge[data-tone="1"]{--ap-who:oklch(from var(--oc-primary) l max(c,.11) calc(h + 45))}
  .ap-map-who-badge[data-tone="2"]{--ap-who:oklch(from var(--oc-primary) l max(c,.11) calc(h + 90))}
  .ap-map-who-badge[data-tone="3"]{--ap-who:oklch(from var(--oc-primary) l max(c,.11) calc(h + 135))}
  .ap-map-who-badge[data-tone="4"]{--ap-who:oklch(from var(--oc-primary) l max(c,.11) calc(h + 180))}
  .ap-map-who-badge[data-tone="5"]{--ap-who:oklch(from var(--oc-primary) l max(c,.11) calc(h + 225))}
  .ap-map-who-badge[data-tone="6"]{--ap-who:oklch(from var(--oc-primary) l max(c,.11) calc(h + 270))}
  .ap-map-who-badge[data-tone="7"]{--ap-who:oklch(from var(--oc-primary) l max(c,.11) calc(h + 315))}
}
.ap-map[data-compact] .ap-map-who-badge{width:15px;height:15px;font-size:9px}
.ap-map-who-badge>.ap-map-live-mark{position:absolute;right:-3px;bottom:-2px;margin:0;box-shadow:0 0 0 1.5px var(--oc-bg)}
.ap-map-live-mark{display:inline-block;width:8px;height:8px;margin:0 4px 0 1px;border-radius:2px;background:var(--oc-info);vertical-align:0;forced-color-adjust:none}
.ap-map-live-mark[data-live="waiting"]{background:var(--oc-bg);border:1.5px solid var(--oc-warning)}
.ap-map-who-live{display:inline-flex;align-items:center;gap:2px;font-weight:600;color:var(--oc-info-text)}
.ap-map-who-live[data-live="waiting"]{color:var(--oc-warning-text,var(--oc-warning))}
.ap-map-empty{position:absolute;inset:0;z-index:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;padding:16px;text-align:center;font-size:12.5px;color:var(--oc-muted);pointer-events:none}
.ap-map-empty>*{pointer-events:auto}
/* The plan at an earlier time: a task that was not in it yet is faint, with a plain ring. */
.ap-map-card[data-absent]{opacity:.4;border-style:dashed}
.ap-map-card-number{color:var(--oc-muted);font-weight:600}
/* Over the card's corner, so no card changes its size. */
.ap-map-fresh{flex:none;width:7px;height:7px;border-radius:50%;background:var(--oc-success)}
.ap-map-card>.ap-map-fresh{position:absolute;top:4px;inset-inline-end:4px}
.ap-map[data-compact] .ap-map-card>.ap-map-fresh{top:2.5px;inset-inline-end:2.5px;width:6px;height:6px}
.ap-map-ticks{display:flex;flex:1 1 auto;align-items:center;gap:3px;min-width:0;color:color-mix(in srgb,var(--oc-muted) 80%,var(--oc-fg));font-variant-numeric:tabular-nums}
.ap-map-ticks[data-plain]{flex:none;margin-left:auto}
.ap-map-ticks>i{flex:none;box-sizing:border-box;width:10px;height:10px;border:1.5px solid color-mix(in srgb,var(--oc-muted) 60%,var(--oc-bg));border-radius:3px;transition:background-color .3s,border-color .3s}
/* A selection on a map with supplied states changes its cards in place, at once: fading hundreds of them costs more than drawing them. */
.ap-map[data-kind] :is(.ap-map-card,.ap-map-edge,.ap-map-ticks>i){transition:none}
.ap-map-ticks>i.ap-on{border-color:var(--oc-success);background:var(--oc-success)}
.ap-map-ticks>.ap-map-ticks-bar{flex:1 1 auto;width:auto;max-width:110px;height:7px;border:0;border-radius:4px;background:linear-gradient(to right,var(--oc-success) calc(var(--ap-part) * 100%),color-mix(in srgb,var(--oc-muted) 35%,var(--oc-bg)) 0)}
.ap-map-ticks-count{margin-left:auto}
.ap-map[data-compact] .ap-map-ticks>i{display:none}
/* Status marks have the plugin's shared shapes (primitives.ts, style.ts). A part-ticked card fills a piece of its ring. */
.ap-map-mark{width:16px;height:16px}
.ap-map-mark[data-mark="waiting-skipped"] circle:first-child{stroke-dasharray:2.4 2}
.ap-map-mark-part{fill:none;stroke:var(--oc-success);stroke-width:2.4}
/* Positioned so screen-reader-only text inside scrolls with the panel, never stretching the page. */
.ap-map-inspector{position:relative;display:flex;flex-direction:column;gap:9px;min-width:0;box-sizing:border-box;padding:12px 14px;border:1px solid var(--oc-border);border-radius:12px;background:var(--oc-bg)}
/* It scrolls: a line that takes two rows in a longer language keeps both. */
.ap-map-inspector>*{flex-shrink:0}
.ap-map-inspector[data-selected=""]{align-items:center;justify-content:center;border-style:dashed;background:none;text-align:center}
.ap-map-inspector .ap-map-card-status{gap:4px 10px;flex-wrap:wrap;font-size:12.5px}
.ap-map-inspector-head>.ap-map-mark{width:20px;height:20px}
.ap-map-inspector-title{font-size:14.5px;font-weight:620;line-height:20px;overflow-wrap:anywhere}
.ap-map-inspector-who{display:inline-flex;align-items:center;gap:6px;min-width:0;overflow-wrap:anywhere}
.ap-map-tag{padding:0 7px;border:1px solid var(--oc-border);border-radius:999px;font-size:11px;font-weight:500;color:var(--oc-muted)}
.ap-map-inspector .ap-latest-line{font-size:12px}
.ap-map-inspector .ap-latest-lead{margin:0;color:var(--oc-fg);overflow-wrap:anywhere}
.ap-map-facts{display:grid;grid-template-columns:max-content minmax(0,1fr);gap:3px 12px;font-size:12px;min-width:0}
.ap-map-facts>div{display:contents}
/* The request and the box that answers it, side by side where there is room. */
/* The box stays at the edge of the details while a long request scrolls behind it. */
.ap-map-ask{display:flex;flex-wrap:wrap;align-items:flex-start;gap:9px 16px;min-width:0}
.ap-map-ask>.ap-map-facts{flex:1 1 230px;grid-template-columns:fit-content(5.6rem) minmax(0,1fr)}
.ap-map-ask>.ap-reply{position:sticky;bottom:8px;z-index:1;flex:1 1 250px;width:auto;margin-block:0;box-shadow:0 0 0 1px var(--oc-bg),0 -14px 12px -4px var(--oc-bg),0 7px 0 2px var(--oc-bg)}
.ap-map-facts dt{color:var(--oc-muted)}
.ap-map-facts dd{min-width:0;overflow-wrap:anywhere;white-space:pre-line}
/* Beside the timeline the two have little width: each label over its words. */
@container ap-map (min-width:${MAP_WIDE}px) and (max-width:959px){.ap-map-ask>.ap-map-facts{flex-basis:170px;grid-template-columns:minmax(0,1fr);gap:1px}.ap-map-ask dd{margin:0 0 4px}.ap-map-ask>.ap-reply{flex-basis:200px}}
/* Very narrow map (a 360 px rail at 400% zoom): labels stack above values, help phrases wrap */
@container ap-map (max-width:240px){.ap-map-facts{grid-template-columns:minmax(0,1fr)}.ap-map-facts dd{margin-bottom:4px}}
.ap-map-rel{display:flex;align-items:flex-start;gap:5px 8px;min-width:0}
.ap-map-rel-h{flex:none;margin:0;font-size:12px;font-weight:500;line-height:26px;color:var(--oc-muted)}
/* Its words begin where the lines above begin: the button's own padding is taken back. */
.ap-map-preview-start{align-self:flex-start;margin:0 0 0 -9px}
@container ap-map (max-width:319px){.ap-map-rel{flex-wrap:wrap}}
.ap-map-rel-list{display:flex;flex-wrap:wrap;gap:5px;min-width:0;margin:0;padding:0;list-style:none}
.ap-map-rel-list>li{display:flex;min-width:0;max-width:100%}
.ap-map-rel-item{display:inline-flex;align-items:center;gap:6px;min-width:0;max-width:34rem;margin:0;padding:3px 10px 3px 5px;border:1px solid var(--oc-border);border-radius:999px;background:none;color:var(--oc-fg);font:inherit;font-size:12px;line-height:18px;text-align:start}
.ap-map-rel-item[data-hidden]{border-style:dashed}
button.ap-map-rel-item{cursor:pointer}
button.ap-map-rel-item:hover{border-color:color-mix(in srgb,var(--oc-fg) 38%,var(--oc-bg));background:var(--oc-hover)}
.ap-map-rel-item:focus-visible{outline:2px solid var(--oc-focus);outline-offset:1px}
.ap-map-rel-title{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ap-map-rel li[data-unlocks]>.ap-map-rel-item{border-color:var(--oc-success)}
.ap-map-groups{padding-top:8px;border-top:1px solid var(--oc-border);font-size:12px}
.ap-map-groups>summary{cursor:pointer;width:fit-content;max-width:100%;min-height:24px;font-weight:600}
.ap-map-group-list{display:flex;flex-direction:column;gap:6px;margin:8px 0}
.ap-map-group-list li{display:flex;flex-direction:column;gap:1px;min-width:0;padding-left:10px;border-left:2px solid var(--oc-border)}
.ap-map-group-name{font-weight:500;overflow-wrap:anywhere}
@media(forced-colors:active){
.ap-map-toolbar :is(.ap-map-help-trigger,.ap-map-tool){border-color:ButtonText}
.ap-map-toolbar .ap-map-tool[aria-pressed="true"]{border:2px solid Highlight;color:Highlight}
.ap-map-viewport{background:Canvas;border-color:CanvasText}
.ap-map-card,.ap-map-card[data-mark]{border-color:CanvasText;background:Canvas;color:CanvasText;box-shadow:none}
.ap-map :is(.ap-map-card,.ap-map-card-status) :is(.ap-map-card-word,.ap-map-card-title,.ap-map-card-time,.ap-map-card-number,.ap-map-ticks){color:CanvasText}
.ap-map-who-badge{border:1px solid CanvasText;background:Canvas;color:CanvasText}
.ap-map-ticks>i{border-color:CanvasText;forced-color-adjust:none}
.ap-map-ticks>i.ap-on{border-color:CanvasText;background:CanvasText}
.ap-map-ticks>.ap-map-ticks-bar{border:1px solid CanvasText;background:linear-gradient(to right,CanvasText calc(var(--ap-part) * 100%),Canvas 0)}
.ap-map-fresh{forced-color-adjust:none;background:CanvasText}
.ap-map-mark-part{stroke:CanvasText;stroke-width:3.4}
/* There are no shadows here, so the chain is told by wider borders. Those take their room from the card's padding, never from its text. */
.ap-map-card[data-mark][aria-current="true"]{--ap-map-wide:min(calc(3 * var(--ap-map-px,1px)),8px);border:var(--ap-map-wide) solid Highlight;background:Canvas;box-shadow:none}
.ap-map-card[data-mark]:is([aria-current="true"],[data-related]){padding:calc(13.5px - var(--ap-map-wide)) calc(16.5px - var(--ap-map-wide)) calc(11.5px - var(--ap-map-wide))}
.ap-map[data-compact] .ap-map-card[data-mark]:is([aria-current="true"],[data-related]){padding:calc(9.5px - var(--ap-map-wide)) calc(11.5px - var(--ap-map-wide)) calc(8.5px - var(--ap-map-wide))}
.ap-map-card:focus-visible,.ap-map-rel-item:focus-visible,.ap-map-select:focus-visible,.ap-map-tool:focus-visible,.ap-map-viewport[data-interactive]:focus-visible{outline:2px solid CanvasText;outline-offset:2px}
.ap-map-viewport[data-interactive] .ap-map-card:focus-visible{outline:calc(3 * var(--ap-map-px)) solid CanvasText;outline-offset:calc(2 * var(--ap-map-px))}
.ap-map-viewport .ap-map-card[data-mark][data-related]{--ap-map-wide:min(calc(2.5 * var(--ap-map-px,1px)),8px);border-color:Highlight;border-width:var(--ap-map-wide)}
.ap-map-card-rel{color:CanvasText;border-color:CanvasText}
.ap-map-inspector{border:2px solid CanvasText;background:Canvas}
.ap-map-close{border:1px solid ButtonText;background:ButtonFace;color:ButtonText}
.ap-map .ap-map-edge[data-path]{stroke:Highlight;stroke-width:3}
.ap-map .ap-map-marker-path .ap-map-arrowhead{stroke:Highlight}
.ap-map-edge,.ap-map-edge[data-tone="quiet"]{stroke:CanvasText}
.ap-map-arrowhead,.ap-map-marker-open .ap-map-arrowhead,.ap-map-marker-quiet .ap-map-arrowhead{stroke:CanvasText}
/* Arrow state without colour: dashes into work, a thicker blocked line with its bar, dashes for skipped;
   chain lines, beads and heads in Highlight. */
.ap-map .ap-map-edge[data-arrow="working"]:not([data-path]){stroke:CanvasText;stroke-width:1}
.ap-map .ap-map-edge[data-arrow="working"][data-path]{stroke:Highlight;stroke-width:1.5}
.ap-map .ap-map-edge[data-arrow="blocked"]:not([data-path]){stroke:CanvasText;stroke-width:2.5}
.ap-map .ap-map-bead{stroke:CanvasText}
.ap-map .ap-map-bead[data-chain]{stroke:Highlight}
.ap-map :is(.ap-map-marker-working,.ap-map-marker-blocked) .ap-map-arrowhead{stroke:CanvasText}
.ap-map .ap-map-marker-blocked-path .ap-map-arrowhead{stroke:Highlight}
.ap-map .ap-map-stopbar{fill:CanvasText}
.ap-map-tag{border:1px solid CanvasText}
.ap-map-notice:is([data-tone="quiet"],[data-tone="warning"]){border-left-color:CanvasText}
.ap-map .ap-map-who-live{color:CanvasText}
.ap-map-live-mark{background:CanvasText}
.ap-map-live-mark[data-live="waiting"]{background:Canvas;border-color:CanvasText}
}
`;
