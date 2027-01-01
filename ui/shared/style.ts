// Guest CSS. Colours come only from host tokens written by applyHostReady.
import { PHONE_CSS } from './phone-layout.ts';

export const CSS = `
*{box-sizing:border-box}
html,body{margin:0;background:var(--oc-bg);color:var(--oc-fg);font-family:var(--oc-font);font-size:13px;line-height:1.45}
body{overflow-wrap:break-word}
[data-oc-theme="dark"]{color-scheme:dark}[data-oc-theme="light"]{color-scheme:light}
h1,h2,h3,h4,p,ul,ol,dl,dd{margin:0}ul,ol{padding:0;list-style:none}
button{font:inherit}
.ap-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
.ap{display:flex;flex-direction:column;gap:16px;padding:14px 14px 16px;min-width:0}
.ap-muted{color:var(--oc-muted)}
/* A session's latest tool call (latest-call.ts): one line of fixed height, because its text changes often. The path runs
   right to left only so that it is cut on its left; the path itself is isolated and reads left to right. */
.ap-latest-line{min-width:0;font-size:11.5px;line-height:1.4;color:var(--oc-muted)}
.ap-latest{display:flex;min-width:0;min-height:1lh;white-space:pre}
.ap-latest-call{flex:none;max-width:65%;overflow:hidden;text-overflow:ellipsis}
.ap-latest-target{flex:0 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;direction:rtl;text-align:left}
[data-latest-session][hidden]{display:none!important}
[data-latest-session][data-blank]{visibility:hidden}
.ap-small{font-size:11px}
.ap-row{display:flex;align-items:center;flex-wrap:wrap;gap:6px 8px;min-width:0}
.ap-between{justify-content:space-between}
.ap-grow{flex:1 1 auto;min-width:0}
.ap-capture{display:flex;flex-direction:column;gap:12px;border-top:1px solid var(--oc-border);padding-top:16px;min-width:0}
.ap-capture-controls,.ap-capture-metadata{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
.ap-capture-metadata>div{display:flex;flex-direction:column;gap:4px;min-width:0}
.ap-capture-path{font-family:monospace;overflow-wrap:anywhere}
.ap-capture-diff{border:1px solid var(--oc-border);border-radius:6px;overflow:hidden;min-width:0}
.ap-capture-line{display:grid;grid-template-columns:13ch minmax(0,1fr);gap:8px;padding:4px 8px;border-left:3px solid transparent;color:var(--oc-fg);font-family:monospace}
.ap-capture-added{border-left-color:var(--oc-success);background:color-mix(in srgb,var(--oc-success) 9%,var(--oc-bg))}
.ap-capture-removed{border-left-color:var(--oc-warning);background:color-mix(in srgb,var(--oc-warning) 9%,var(--oc-bg))}
.ap-capture-number{font-family:monospace;white-space:pre;text-align:right}
.ap-capture-text{font-family:monospace;white-space:pre-wrap;overflow-wrap:anywhere;min-width:0}
.ap-capture-ending{grid-column:2;font-size:11px}
.ap-capture-context{padding:6px 10px;background:var(--oc-hover);font-size:11px}
@media(max-width:600px){.ap-capture-controls,.ap-capture-metadata{grid-template-columns:minmax(0,1fr)}}
@media(forced-colors:active){.ap-capture-diff{border-color:CanvasText}.ap-capture-added,.ap-capture-removed{border-left-color:CanvasText}}

/* Secondary reporting diagnostics: compact observations, optional explanations. */
.ap-health{display:flex;flex-direction:column;gap:10px;max-width:520px;min-width:0}
.ap-health-grid{border:1px solid var(--oc-border);border-radius:8px;overflow:hidden;background:var(--oc-bg)}
.ap-health-row{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.2fr);align-items:center;gap:12px;padding:8px 12px}
.ap-health-row+.ap-health-row{border-top:1px solid var(--oc-border)}
.ap-health-row dt{color:var(--oc-muted);font-size:12px}
.ap-health-status{display:flex;align-items:center;gap:8px;font-size:12px;font-weight:500}
.ap-health-mark{display:inline-flex;align-items:center;justify-content:center;flex:0 0 18px;width:18px;height:18px;border:1px solid currentColor;border-radius:50%;font-size:11px}
.ap-health-status[data-tone=good] .ap-health-mark{color:var(--oc-success-text,var(--oc-fg))}
.ap-health-status[data-tone=attention] .ap-health-mark{color:var(--oc-warning-text,var(--oc-fg))}
.ap-health-status[data-tone=neutral] .ap-health-mark{color:var(--oc-muted)}
.ap-health-details{border-top:1px solid var(--oc-border);padding-top:8px}
.ap-health-details summary{font-size:12px;min-height:28px}
.ap-health-details[open]>:not(summary){margin-top:8px}
.ap-health-explanations dt{font-weight:600;margin-top:10px}
.ap-health-explanations dd{font-size:12px;color:var(--oc-muted);margin-top:3px}
.ap-health :is(summary,textarea,button):focus-visible{outline:2px solid var(--oc-focus,var(--oc-info));outline-offset:3px}

/* The summary dialog (a painted, non-modal overlay): selectable text, no automatic clipboard write. */
.ap-summary{min-width:0}
.ap-summary .ap-overlay-body{display:flex;flex-direction:column;gap:10px}
.ap-summary-preview{display:flex;flex-direction:column;gap:10px;padding:12px;min-width:0;border-radius:var(--oc-radius,10px);background:var(--oc-muted-surface)}
.ap-summary-label{display:flex;flex-direction:column;gap:6px;min-width:0;font-size:12px}
.ap-summary-status{margin:0}
.ap-summary-status:empty{display:block;min-height:0}
.ap-summary-text{display:block;width:100%;min-width:0;max-width:100%;resize:vertical;padding:9px;border:1px solid var(--oc-border);border-radius:6px;background:var(--oc-bg);color:var(--oc-fg);font-family:var(--oc-font-mono,monospace);font-size:12px;line-height:1.5;white-space:pre-wrap;overflow-wrap:anywhere}
.ap-summary button{max-width:100%;white-space:normal;min-height:28px}
.ap-summary :is(button,textarea):focus-visible{outline:2px solid var(--oc-info);outline-offset:2px}
/* The dialog's Markdown is a quiet read-only code panel, not a form field: no border, a subdued surface, wrapped monospace lines. Forced colours get an edge back. */
.ap-summary .ap-summary-text{padding:10px 12px;border:0;background:var(--oc-muted-surface,var(--oc-hover));resize:none}
@media(forced-colors:active){.ap-summary .ap-summary-text{border:1px solid CanvasText}}

/* Plan header and progress story */
.ap-plan{display:flex;flex-direction:column;gap:14px;min-width:0}
.ap-plan-head{display:flex;flex-direction:column;gap:4px}
.ap-plan-title{font-size:15px;font-weight:600;letter-spacing:-.01em;line-height:1.3}
/* Meta facts wrap as whole items. The "·" between two items sits in the gap, out of flow, so the
   item that starts a wrapped line (data-line-start, components.ts) drops it without moving the wrap. */
.ap-meta{display:flex;flex-wrap:wrap;align-items:center;gap:2px 16px;color:var(--oc-muted);font-size:11.5px}
.ap-meta>*{position:relative;max-width:100%}
.ap-meta>*+*::before{content:"·";position:absolute;inset-inline-start:-10px;top:50%;translate:0 -50%;line-height:1;color:var(--oc-muted);pointer-events:none}
/* A control's own ::before would be read as part of its name ("· Refresh"): its separator gets empty alternative text. */
.ap-meta>*+:is(button,a)::before{content:"·";content:"·"/""}
.ap-meta>[data-line-start]::before{content:none}
.ap-meta:empty:not([data-reserve]){display:none}
.ap-meta[data-reserve]{min-block-size:1lh}
.ap-progress{display:flex;flex-direction:column;gap:8px}
.ap-fraction{display:flex;align-items:baseline;gap:6px;flex-wrap:wrap}
.ap-fraction strong{font-size:24px;font-weight:600;letter-spacing:-.03em;font-variant-numeric:tabular-nums;line-height:1}
.ap-fraction span{color:var(--oc-muted)}
/* The plan as blocks (progress-bar.ts): one per task, or one part per status where blocks would be too small. Solid fills
   are what was reported; the rest is a faint block and a skipped task a hollow one, so neither reads as done. */
.ap-seg{display:flex;gap:2px;height:6px;min-width:0}
.ap-seg>*{display:block;box-sizing:border-box;flex:1 1 0;min-width:3px;height:100%;margin:0;padding:0;border:0;border-radius:var(--ap-seg-radius,2px);background:var(--ap-groove,color-mix(in srgb,var(--oc-fg) 15%,transparent))}
:is(.ap-seg,.ap-wall)>[data-k="done"]{background:var(--oc-success)}
:is(.ap-seg,.ap-wall)>[data-k="working"]{background:var(--oc-info)}
:is(.ap-seg,.ap-wall)>[data-k="blocked"]{background:var(--oc-warning)}
:is(.ap-seg,.ap-wall)>[data-k="unknown"]{background:none;box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--oc-fg) 30%,var(--oc-bg))}
.ap-seg>[data-k="skipped"]{background:none;border:1px dashed color-mix(in srgb,var(--oc-muted) 75%,transparent)}
/* Forced colours: solid, highlight, hatched, outlined and dashed */
@media(forced-colors:active){:is(.ap-seg,.ap-wall){forced-color-adjust:none}:is(.ap-seg,.ap-wall)>*{border:1px solid CanvasText;background:Canvas}:is(.ap-seg,.ap-wall)>[data-k="done"]{background:CanvasText}:is(.ap-seg,.ap-wall)>[data-k="working"]{background:Highlight}:is(.ap-seg,.ap-wall)>[data-k="blocked"]{background:repeating-linear-gradient(45deg,CanvasText 0 2px,Canvas 2px 4px)}:is(.ap-seg,.ap-wall)>[data-k="unknown"]{border-style:dashed;box-shadow:none}.ap-seg>[data-k="skipped"]{border-style:dashed;border-color:GrayText;background:Canvas}}

/* Reported in-progress work: readable blue status text. Motion only under [data-motion="on"]
   (active plan, working tasks, fresh read, capture on), on one shared 2.4 s phase (app.ts alignMotion).
   Decorative only: the bar width, counts and text never change with it.
   Text pulse: the text keeps the host's readable info-text colour; an identical overlay fades in
   towards the foreground, so every phase has at least the token's own contrast. */
.ap-working-text{color:var(--oc-info-text)}
[data-motion="on"] .ap-working-text{position:relative;display:inline-block;white-space:nowrap}
[data-motion="on"] .ap-working-text::after{content:attr(data-text) / "";position:absolute;inset:0;color:color-mix(in srgb,var(--oc-info-text) 55%,var(--oc-fg));opacity:0;animation:ap-text-pulse 2.4s ease-in-out infinite}
[data-motion="on"]:not([data-moment]) .ap-seg>[data-k="working"]{position:relative;overflow:hidden}
[data-motion="on"]:not([data-moment]) .ap-seg>[data-k="working"]::after{content:"";position:absolute;inset:0;background:linear-gradient(90deg,transparent,color-mix(in srgb,var(--oc-bg) 55%,transparent),transparent);transform:translateX(-100%);animation:ap-sheen 2.4s ease-in-out infinite}
[data-motion="on"] :is([data-testid="progress-group-now"],[data-testid="current-work"]) .ap-mark[data-status="working"] .ap-mark-core{transform-box:fill-box;transform-origin:center;animation:ap-dot-pulse 2.4s ease-in-out infinite}
@keyframes ap-text-pulse{0%,100%{opacity:0}50%{opacity:.9}}
@keyframes ap-sheen{0%{transform:translateX(-100%)}65%,100%{transform:translateX(100%)}}
@keyframes ap-dot-pulse{0%,100%{opacity:1;transform:scale(1)}50%{opacity:.45;transform:scale(.7)}}
[data-ap-hidden] *,[data-ap-hidden] *::before,[data-ap-hidden] *::after{animation:none!important}

.ap-elapsed{color:var(--oc-info-text);font-size:11.5px;font-variant-numeric:tabular-nums;white-space:nowrap}
.ap-elapsed[data-kind="unknown"]{color:var(--oc-muted)}

/* Section heading */
.ap-h{font-size:11px;font-weight:600;color:var(--oc-muted)}
.ap-section{display:flex;flex-direction:column;gap:8px;min-width:0}

/* Item hierarchy */
.ap-items{display:flex;flex-direction:column}
.ap-items ul{display:flex;flex-direction:column}
.ap-group{border-radius:8px}
.ap-group>summary{list-style:none;cursor:pointer;display:flex;align-items:center;gap:8px;padding:6px 0 4px;font-weight:600}
.ap-group>summary::-webkit-details-marker{display:none}
.ap-group>summary::before{content:"";width:6px;height:6px;margin:0 6px 0 4px;border-right:1.5px solid var(--oc-muted);border-bottom:1.5px solid var(--oc-muted);transform:rotate(-45deg);transition:transform .12s}
.ap-group[open]>summary::before{transform:rotate(45deg)}
.ap-group>summary .ap-count{margin-left:auto;font-weight:400;font-size:11.5px;color:var(--oc-muted);font-variant-numeric:tabular-nums}
.ap-group>ul{margin-left:8px;padding-left:12px;border-left:1px solid var(--oc-border)}
summary:focus-visible,.ap-link:focus-visible,pre:focus-visible,.ap-tasks-h:focus-visible{outline:none;box-shadow:0 0 0 2px var(--oc-focus);border-radius:4px}
.ap-doc-markdown:focus-visible,.ap-doc-markdown a:focus-visible{outline:2px solid var(--oc-focus);outline-offset:-2px}
.ap-tasks-h:focus{outline:none}
/* Owning headings: programmatic focus targets of a hand-off (never Tab stops). The plan's and the setup's titles show it always, the heading of a region not after a press of the mouse. */
.ap-region-h{margin:0;padding:2px 4px;font-size:13px;font-weight:600;color:var(--oc-fg);border-radius:4px}
.ap-region-h:focus{outline:none}
.ap-region-h:focus-visible{box-shadow:inset 0 0 0 2px var(--oc-focus)}
:is([data-testid="plan-title"],[data-testid="status-plan-title"],[data-testid="setup-status-heading"],[data-testid="setup-needed"],[data-testid="empty-state"],[data-testid="unscoped-state"]):focus{outline:none;box-shadow:0 0 0 2px var(--oc-focus);border-radius:4px}
.ap-handoff-notice{margin:0}
/* Apply both theme colors at once. The kit's button transition can leave light text
   on a light surface (or dark text on a dark one) while the rest of the guest switches. */
:root .oc-sdk-btn{transition:none}
/* Use readable muted text for disabled or busy footer alerts in light mode only;
   keep the kit's half opacity in dark mode. Forced colours use GrayText below. */
@media(forced-colors:none){
:root[data-oc-theme="light"] .ap-footer-alerts .oc-sdk-btn:is(:disabled,[aria-disabled="true"]){color:var(--oc-muted);opacity:1}
}
/* SDK widgets mark focus only with the hover tint (or not at all): the app adds a focus-token ring */
.ap .oc-sdk-btn:focus-visible{outline:2px solid var(--oc-focus);outline-offset:-2px}
.ap-plan-list [role="listbox"]:focus-visible [role="option"][data-active="true"]{box-shadow:inset 0 0 0 2px var(--oc-focus)}
.ap-plan-list [role="listbox"]:focus-visible:not(:has([role="option"][data-active="true"])){outline:2px solid var(--oc-focus);outline-offset:-2px;border-radius:8px}
:is(.ap-focus,.ap-focus-empty,.ap-setup,[data-testid="open-detail"],[data-testid="setup-needed"],[data-testid="stale-banner"],[data-testid^="state-"]) .oc-sdk-btn:focus-visible,.ap-picker .oc-sdk-trigger:focus-visible{outline:2px solid var(--oc-focus);outline-offset:-2px}
.ap-group>summary{flex-wrap:wrap;row-gap:2px}
.ap-group>summary .ap-grow{flex:1 1 0}
.ap-branch{display:flex;flex-wrap:wrap;gap:0 8px;width:100%;padding-left:24px;font-weight:400;font-size:11.5px;color:var(--oc-muted)}
.ap-branch>*+*::before{content:"·";margin-right:8px}
.ap-branch [data-k="working"]{color:var(--oc-info-text)}
.ap-branch [data-k="blocked"]{color:var(--oc-warning-text,var(--oc-warning))}
.ap-branch [data-k="lead"]+*::before{content:none}
.ap-context{font-weight:400;font-size:11px;color:var(--oc-muted)}
.ap-items li[hidden]{display:none!important}

/* Task view controls: one wrapping group at the Tasks heading; native buttons, ordinary tab order */
.ap-focus{display:flex;flex-direction:column;gap:6px;min-width:0}
.ap-focus-bar{display:flex;flex-wrap:wrap;align-items:center;gap:6px 14px;min-width:0}
.ap-focus-set{display:flex;flex-wrap:wrap;gap:4px;min-width:0}
.ap-focus-notice:empty{display:none}
.ap-focus-participant{min-width:0;max-width:100%}
.ap-focus-participant .oc-sdk-select{flex-direction:row;align-items:center;gap:6px;min-width:0}
.ap-focus-participant .oc-sdk-field-label{flex:none;white-space:nowrap}
.ap-focus-participant .oc-sdk-trigger{min-width:0;max-width:min(16rem,100%);height:24px;padding:0 8px}
.ap-focus-participant .oc-sdk-trigger:focus-visible{outline:2px solid var(--oc-focus);outline-offset:-2px}
.ap-focus-participant .oc-sdk-popup{width:min(22rem,calc(100vw - 16px));max-height:min(320px,calc(100vh - 40px))}
.ap-focus-participant .oc-sdk-option-label{white-space:normal;overflow-wrap:anywhere}
.ap-focus-participant .oc-sdk-option-hint{flex:0 1 auto;max-width:45%;white-space:normal}
/* Why a row matches the participant filter: recorded relationships, never inferred ownership */
.ap-reasons{display:flex;flex-wrap:wrap;gap:0 8px;font-weight:400;font-size:11.5px;color:var(--oc-muted)}
.ap-group>summary .ap-reasons{width:100%;padding-left:24px}
.ap-reasons>*+*::before{content:"·";margin-right:8px}
.ap-focus-empty{display:flex;flex-direction:column;align-items:flex-start;gap:6px;padding:10px 12px;border-radius:var(--oc-radius,10px);background:var(--oc-muted-surface)}
/* Canonical task rows are navigation targets (tabindex -1): ring for keyboard focus or a readiness jump */
.ap-items li:focus{outline:none}
.ap-items li:focus-visible,.ap-items li[data-nav-target]:focus{outline:none;box-shadow:0 0 0 2px var(--oc-focus);border-radius:4px}

.ap-ready-link{overflow-wrap:anywhere;text-align:left;font-size:inherit}
.ap-ready-who b{font-weight:500;color:var(--oc-fg)}
/* A session link is softer than a recorded assignment: muted name, never the assignee styling */
.ap-ready-links{display:flex;flex-direction:column;gap:2px}
.ap-ready-links .ap-ready-who b{color:inherit}
.ap-ready-none{font-size:11.5px;color:var(--oc-muted)}
.ap-ready-deps{display:flex;flex-direction:column;gap:2px;font-size:11.5px}
.ap-ready-dep{display:flex;flex-wrap:wrap;align-items:baseline;gap:2px 6px;min-width:0}
.ap-ready-dep .ap-glyph{width:12px;height:12px;font-size:8px;align-self:center;margin-top:0}
.ap-ready-ref{overflow-wrap:anywhere;font-family:var(--oc-mono);font-size:11px}
span.ap-ready-ref{font-family:inherit;font-size:inherit}
.ap-ny-cat{align-self:start;margin-top:1px;padding:0 7px;border:1px solid transparent;border-radius:999px;font-size:11px;font-weight:500;line-height:17px;white-space:nowrap;background:color-mix(in srgb,var(--oc-warning) 16%,transparent);color:var(--oc-warning-text,var(--oc-fg))}
.ap-ny-cat:is([data-category="unknown"],[data-category="unclassified"]){background:color-mix(in srgb,var(--oc-fg) 7%,transparent);color:var(--oc-muted)}
@media(forced-colors:active){.ap-ny-cat{border-color:CanvasText}}

/* Shared primitives (primitives.ts, docs/ui/shared.md Shared primitives). Host tokens only. Orange
   (warning/primary in many themes) is kept for Blocked, primary actions and focus, never for
   selection, links or decoration. */
/* Status marks: inline SVG, one shape per state + a spoken name (or adjacent words), never colour alone */
.ap-mark{display:inline-grid;place-items:center;flex:none;width:16px;height:16px;color:color-mix(in srgb,var(--oc-muted) 85%,transparent)}
.ap-mark-svg,.ap-icon-svg{display:block;width:100%;height:100%;overflow:visible}
.ap-mark:is([data-status="done"],[data-status="ready"]){color:var(--oc-success)}
.ap-mark[data-status="working"]{color:var(--oc-info)}
.ap-mark[data-status="blocked"]{color:var(--oc-warning)}
.ap-mark[data-status="skipped"]{color:var(--oc-muted)}
.ap-mark .ap-mark-cut{stroke:var(--oc-bg)}
.ap-mark circle.ap-mark-cut{fill:var(--oc-bg);stroke:none}
.ap-glyph{margin-top:1px}
/* A mark has no text baseline: in baseline-aligned rows it centres on the first line instead of lifting it */
.ap-status-row>.ap-mark{align-self:center;margin-top:0}
.ap-icon{display:inline-grid;place-items:center;flex:none;width:16px;height:16px}
@media(forced-colors:active){.ap-mark,.ap-icon{forced-color-adjust:none}.ap-mark[data-status],.ap-icon[data-icon]{color:CanvasText}.ap-mark .ap-mark-cut{stroke:Canvas}.ap-mark circle.ap-mark-cut{fill:Canvas}}

/* State chips: legend and (as toggle buttons) filter. Selection is neutral, not orange. */
.ap-state-chip{display:inline-flex;align-items:center;gap:6px;max-width:100%;min-height:26px;padding:2px 10px 2px 7px;border:1px solid var(--oc-border);border-radius:999px;background:transparent;color:var(--oc-muted);font:inherit;font-size:12px;line-height:1.3;font-variant-numeric:tabular-nums;text-align:start}
.ap-state-chip .ap-mark{width:14px;height:14px}
.ap-state-chip-n{color:var(--oc-fg);font-weight:600}
.ap-state-chip-label{min-width:0;overflow-wrap:anywhere}
button.ap-state-chip{cursor:pointer}
button.ap-state-chip:hover{background:var(--oc-hover);border-color:color-mix(in srgb,var(--oc-fg) 22%,var(--oc-border))}
button.ap-state-chip[aria-pressed="true"]{background:var(--oc-selection,var(--oc-hover));border-color:color-mix(in srgb,var(--oc-fg) 55%,var(--oc-border));color:var(--oc-selection-fg,var(--oc-fg))}
button.ap-state-chip[aria-pressed="true"] .ap-state-chip-label{font-weight:500}
button.ap-state-chip:focus-visible{outline:2px solid var(--oc-focus);outline-offset:1px}
@media(forced-colors:active){.ap-state-chip{border-color:CanvasText}button.ap-state-chip[aria-pressed="true"]{border:2px solid Highlight;padding:1px 9px 1px 6px}}

/* ⓘ info disclosure: generic explanations only; opens on focus or click, never hover alone */
.ap-info{position:relative;display:inline-flex;vertical-align:middle;flex:none}
.ap-info-btn{display:inline-grid;place-items:center;width:24px;height:24px;padding:0;border:0;border-radius:6px;background:none;color:var(--oc-muted);cursor:pointer}
.ap-info-btn .ap-icon{width:15px;height:15px}
.ap-info-btn:hover,.ap-info[data-open]>.ap-info-btn{background:var(--oc-hover);color:var(--oc-fg)}
.ap-info-btn:focus-visible{outline:2px solid var(--oc-focus);outline-offset:1px}
.ap-info-content{position:absolute;z-index:20;top:calc(100% + 4px);left:0;transform:translateX(var(--ap-info-shift,0px));width:max-content;max-width:min(20rem,calc(100vw - 16px));padding:10px 12px;border:1px solid var(--oc-border);border-radius:var(--oc-radius,10px);background:var(--oc-elevated,var(--oc-bg));color:var(--oc-elevated-fg,var(--oc-fg));box-shadow:0 8px 24px color-mix(in srgb,var(--oc-fg) 14%,transparent);font-size:12px;font-weight:400;line-height:1.5;letter-spacing:normal;text-transform:none;text-align:start;white-space:normal;overflow-wrap:anywhere}
.ap-info-content[hidden]{display:none}
.ap-info-content:focus{outline:none}
.ap-info-content p+p{margin-top:6px}
@media(forced-colors:active){.ap-info-content{border-color:CanvasText}}

/* ⋯ plan actions: the SDK menu with a visible ⋯ and a spoken "Plan actions" */
.ap-actions{display:inline-flex;flex:none}
/* The kit's own size rules load later; the extra class keeps a readable, foreground ⋯ */
.ap-actions .oc-sdk-btn.ap-actions-btn{min-width:28px;height:26px;padding:0 6px;color:var(--oc-fg);font-size:18px;font-weight:700;line-height:1}
.ap-actions .oc-sdk-btn:focus-visible{outline:2px solid var(--oc-focus);outline-offset:1px}
.ap-actions .oc-sdk-popup{min-width:min(13rem,calc(100vw - 16px))!important;max-width:calc(100vw - 16px);max-height:min(560px,calc(100vh - 16px))}
.ap-actions .oc-sdk-option-label{white-space:normal;overflow-wrap:anywhere}

/* Compact warnings: always visible, wrap rather than clip; words carry the meaning */
.ap-warn{display:flex;align-items:flex-start;gap:6px;min-width:0;font-size:11.5px;line-height:1.45;color:var(--oc-fg)}
.ap-warn>.ap-icon{width:14px;height:14px;margin-top:1px;color:var(--oc-warning-text,var(--oc-warning))}
.ap-warn[data-tone="error"]>.ap-icon{color:var(--oc-error-text,var(--oc-error))}
.ap-warn[data-tone="info"]>.ap-icon{color:var(--oc-info-text)}
.ap-warn[data-tone="neutral"]>.ap-icon{color:var(--oc-muted)}
.ap-warn-text{min-width:0;overflow-wrap:anywhere}
.ap-warn-badge{display:inline-flex;align-items:center;max-width:100%;padding:0 6px;border-radius:5px;font-size:11px;font-weight:500;line-height:18px;overflow-wrap:anywhere;background:color-mix(in srgb,var(--oc-warning) 14%,transparent);color:var(--oc-warning-text,var(--oc-fg))}
.ap-warn-badge[data-tone="error"]{background:color-mix(in srgb,var(--oc-error) 14%,transparent);color:var(--oc-error-text,var(--oc-fg))}
.ap-warn-badge[data-tone="info"]{background:color-mix(in srgb,var(--oc-info) 14%,transparent);color:var(--oc-info-text)}
.ap-warn-badge[data-tone="neutral"]{background:var(--oc-muted-surface);color:var(--oc-muted)}
@media(forced-colors:active){.ap-warn-badge{border:1px solid CanvasText}.ap-warn[data-tone]>.ap-icon{color:CanvasText}}

/* Session chips */
/* When name and state don't fit on one line, the state wraps below instead of squeezing the name */
.ap-chip{display:inline-flex;flex-wrap:wrap;align-items:center;gap:0 6px;min-width:0;max-width:100%}
.ap-chip>b{font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ap-chip-state{color:var(--oc-muted)}
.ap-chip-state::before{content:"· "}
.ap-dot{width:7px;height:7px;border-radius:50%;flex:none;background:color-mix(in srgb,var(--oc-muted) 55%,transparent)}
.ap-dot[data-tone="info"]{background:var(--oc-info)}
.ap-dot[data-tone="warning"]{background:var(--oc-warning)}
.ap-people{display:flex;flex-direction:column;gap:6px}
.ap-person{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:2px 10px;align-items:center}
.ap-person .ap-small{grid-column:1/-1}
/* Ordinary links are text, not alarms: foreground with a dotted underline that turns solid on hover
   (orange is the warning/primary colour in several host themes) */
.ap-link{background:none;border:0;padding:0;color:var(--oc-fg);cursor:pointer;font-size:11.5px;text-decoration:underline dotted;text-decoration-color:color-mix(in srgb,currentColor 55%,transparent);text-underline-offset:2px}
.ap-link:hover{text-decoration-style:solid}

/* Sub-agents: one card per sub-agent (title, one chip, one line beneath); an opened card keeps Run
   (host facts), Says (child-reported) and Task (plan task status) apart. Static (no motion): a run is
   not reported work. Lineage is the visible "from {parent}" plus aria-level, never indentation; each
   state has its own mark shape and word, colour only reinforces it. */
/* The page detail pane stacks without gaps: set the section apart from the recorded plan. */
.ap-detail>.ap-census{margin-top:18px;padding-top:14px;border-top:1px solid var(--oc-border)}
.ap-census-head{display:flex;align-items:baseline;justify-content:space-between;gap:8px;min-width:0}
.ap-sub-summary{display:flex;flex-wrap:wrap;gap:2px 12px;margin:0;font-size:12px;font-variant-numeric:tabular-nums;min-width:0}
.ap-sub-part{display:inline-flex;align-items:center;white-space:nowrap}
.ap-sub-part .ap-obs-mark{margin-right:5px}
:is(.ap-sub-part[data-kind="running"],.ap-sub-chip[data-state="running"]) .ap-obs-mark{border-color:var(--oc-info);background:radial-gradient(circle,var(--oc-info) 0 2.5px,transparent 3px)}
.ap-sub-part[data-kind="waiting"]{color:var(--oc-warning-text,var(--oc-warning));font-weight:600}
:is(.ap-sub-part[data-kind="waiting"],.ap-sub-chip[data-state="waiting"]) .ap-obs-mark{border-radius:1px;transform:rotate(45deg) scale(.85);border-color:var(--oc-warning)}
/* The one call for attention is Needs you: a closed entry or line only says that something waits. */
:is(.ap-sub-entry,.ap-sub-line>summary) .ap-sub-part[data-kind="waiting"]{color:inherit;font-weight:inherit}
:is(.ap-sub-entry,.ap-sub-line>summary) .ap-sub-part[data-kind="waiting"] .ap-obs-mark{border-color:color-mix(in srgb,var(--oc-muted) 80%,transparent)}
:is(.ap-sub-part[data-kind="finished"],.ap-sub-chip[data-state="finished"]) .ap-obs-mark{background:color-mix(in srgb,var(--oc-muted) 70%,transparent);border-color:transparent}
:is(.ap-sub-part[data-kind="failed"],.ap-sub-chip[data-state="failed"]) .ap-obs-mark{border-radius:2px;border-color:var(--oc-error);background:var(--oc-error)}
:is(.ap-sub-part[data-kind="interrupted"],.ap-sub-chip[data-state="interrupted"]) .ap-obs-mark{border-radius:2px;border-color:var(--oc-warning)}
:is(.ap-sub-part[data-kind="unknown"],.ap-sub-chip[data-state="unknown"],.ap-sub-chip:is([data-state="unconfirmed"],[data-state="replaced"])) .ap-obs-mark{border-style:dashed}
.ap-sub-part[data-kind="unknown"]{color:var(--oc-muted)}
.ap-sub-part[data-kind="none"]{color:var(--oc-muted)}
/* One card per sub-agent; finished and unknown records are divided rows in the quiet group's one
   container. The chip drops under the title only when the card is too narrow for both. */
.ap-sub-cards,.ap-sub-quiet{display:flex;flex-direction:column;gap:6px;min-width:0;margin:0;padding:0;list-style:none;container-type:inline-size}
.ap-sub-card{position:relative;min-width:0;border:1px solid var(--oc-border);border-radius:8px;background:var(--oc-elevated,var(--oc-bg))}
.ap-footer-sheet .ap-sub-card{background:var(--oc-bg)}
.ap-sub-card[data-chip="waiting"]{box-shadow:inset 3px 0 0 var(--oc-warning)}
.ap-sub-card[data-chip="failed"]{box-shadow:inset 3px 0 0 var(--oc-error)}
.ap-sub-card-line{display:grid;grid-template-columns:14px minmax(0,1fr) auto;column-gap:8px;row-gap:1px;align-items:baseline;padding:7px 10px;border-radius:7px;list-style:none;cursor:pointer}
.ap-sub-card-line::-webkit-details-marker{display:none}
.ap-sub-card-line:hover{background:var(--oc-hover)}
.ap-sub-card-line>.ap-icon{grid-column:1;grid-row:1;align-self:center;width:14px;height:14px;color:var(--oc-muted);transform:rotate(-90deg)}
.ap-sub-card-x[open]>.ap-sub-card-line>.ap-icon{transform:none}
.ap-sub-card-title{grid-column:2;grid-row:1;min-width:0;font-weight:600;overflow-wrap:anywhere;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden}
.ap-sub-card-x[open] .ap-sub-card-title{display:block;-webkit-line-clamp:none;overflow:visible}
.ap-sub-chip{grid-column:3;grid-row:1;justify-self:end;display:inline-flex;align-items:center;padding:0 8px 0 7px;border:1px solid var(--oc-border);border-radius:999px;font-size:11.5px;font-weight:500;line-height:19px;white-space:nowrap;color:var(--oc-muted);background:transparent}
.ap-sub-chip .ap-obs-mark{width:8px;height:8px;margin-right:5px}
/* Spoken, never shown: zero-size inline text keeps the comma joined to the word before it. */
.ap-sub-sr-comma{font-size:0;line-height:0;user-select:none}
.ap-sub-chip[data-state="waiting"]{color:var(--oc-warning-text,var(--oc-warning));background:color-mix(in srgb,var(--oc-warning) 13%,transparent);border-color:color-mix(in srgb,var(--oc-warning) 40%,transparent);font-weight:600}
.ap-sub-chip[data-state="running"]{color:var(--oc-info-text,var(--oc-info));background:color-mix(in srgb,var(--oc-info) 11%,transparent);border-color:color-mix(in srgb,var(--oc-info) 30%,transparent)}
.ap-sub-chip[data-state="failed"]{color:var(--oc-error-text,var(--oc-error));background:color-mix(in srgb,var(--oc-error) 11%,transparent);border-color:color-mix(in srgb,var(--oc-error) 35%,transparent);font-weight:600}
.ap-sub-chip[data-state="interrupted"]{color:var(--oc-fg);border-color:color-mix(in srgb,var(--oc-warning) 45%,transparent)}
.ap-sub-chip:is([data-state="unknown"],[data-state="unconfirmed"],[data-state="replaced"]){border-style:dashed}
.ap-sub-card-meta{grid-column:2/4;grid-row:2;min-width:0;font-size:11.5px;color:var(--oc-muted)}
/* Each item wraps whole and keeps its trailing separator, so no line starts with one. */
.ap-sub-meta-item{display:inline-block;max-width:100%;overflow-wrap:anywhere}
.ap-sub-card-line>.ap-latest-line{grid-column:2/4;grid-row:3}
.ap-sub-card-body{display:flex;flex-direction:column;gap:8px;min-width:0;margin:0 10px 0 32px;padding:7px 0 9px;border-top:1px solid color-mix(in srgb,var(--oc-border) 70%,transparent)}
.ap-sub-facts{display:grid;grid-template-columns:max-content minmax(0,1fr);gap:3px 12px;margin:0;font-size:12px;min-width:0}
.ap-sub-facts>div{display:contents}
.ap-sub-facts dt{color:var(--oc-muted)}
.ap-sub-facts dd{margin:0;min-width:0;overflow-wrap:anywhere}
.ap-sub-nolink{margin:0;font-size:12px;color:var(--oc-muted)}
.ap-sub-card-actions{display:flex;justify-content:flex-end}
.ap-sub-open{min-height:26px;padding:1px 12px;border:1px solid var(--oc-border);border-radius:6px;background:transparent;color:var(--oc-primary-text,var(--oc-primary));font:inherit;font-size:12px;cursor:pointer}
.ap-sub-open:hover{background:var(--oc-hover)}
.ap-sub-group{min-width:0}
.ap-sub-group-line{display:flex;align-items:center;flex-wrap:nowrap;gap:2px 8px;width:fit-content;max-width:100%;min-height:30px;padding:3px 10px 3px 4px;border-radius:6px;list-style:none;cursor:pointer;font-size:12px;color:var(--oc-muted)}
.ap-sub-group-line::-webkit-details-marker{display:none}
.ap-sub-group-line>.ap-icon{flex:none;width:14px;height:14px;transform:rotate(-90deg)}
.ap-sub-group[open]>.ap-sub-group-line>.ap-icon{transform:none}
.ap-sub-group-line:hover{color:var(--oc-fg)}
.ap-sub-group-line .ap-sub-part{color:inherit;font-weight:400;white-space:normal;overflow-wrap:break-word}
.ap-census .ap-sub-group-line>.ap-sub-summary{flex:0 1 auto;min-width:0}
.ap-sub-quiet{gap:0;margin-top:4px;border:1px solid var(--oc-border);border-radius:8px;overflow:hidden}
.ap-sub-quiet>.ap-sub-card{border:0;border-radius:0;background:transparent;box-shadow:none}
.ap-sub-quiet>.ap-sub-card+.ap-sub-card{border-top:1px solid color-mix(in srgb,var(--oc-border) 70%,transparent)}
.ap-sub-quiet>.ap-sub-card>.ap-sub-card-x>.ap-sub-card-line{border-radius:0}
.ap-sub-quiet .ap-sub-card-title{font-weight:500}
.ap-sub-group>.ap-sub-page{margin:6px 0 2px 10px}
/* The rail sheet: tighter cards, so an open sheet shows more than a few. */
.ap-footer-sheet .ap-sub-cards{gap:4px}
.ap-footer-sheet .ap-sub-card-line{column-gap:6px;padding:5px 8px}
.ap-footer-sheet .ap-sub-card-body{gap:6px;margin:0 8px 0 28px;padding:6px 0 7px}
/* Too narrow for title and chip side by side: the chip moves under the title, still on one line, and
   may use the chevron's column too (a 200% zoom of a narrow rail leaves about 120 px). */
@container (max-width:240px){.ap-sub-card-line,.ap-footer-sheet .ap-sub-card-line{grid-template-columns:14px minmax(0,1fr);column-gap:6px;padding-left:6px;padding-right:6px}.ap-sub-chip{grid-column:1/-1;grid-row:2;justify-self:start;margin:2px 0;padding:0 6px 0 5px}.ap-sub-card-meta{grid-column:1/-1;grid-row:3}.ap-sub-card-line>.ap-latest-line{grid-column:1/-1;grid-row:4}.ap-sub-card-body,.ap-footer-sheet .ap-sub-card-body{margin-left:6px;margin-right:6px}.ap-sub-facts{grid-template-columns:minmax(0,1fr);row-gap:0}.ap-sub-facts>div+div>dt{margin-top:4px}}
@media(pointer:coarse){html:not([data-device-pointer="fine"]) :is(.ap-sub-card-line,.ap-sub-group-line,.ap-sub-open){min-height:44px}html:not([data-device-pointer="fine"]) .ap-sub-card-line{align-content:center}html:not([data-device-pointer="fine"]) .ap-sub-open{min-width:44px}}
html[data-device-pointer="coarse"] :is(.ap-sub-card-line,.ap-sub-group-line,.ap-sub-open){min-height:44px}
html[data-device-pointer="coarse"] .ap-sub-open{min-width:44px}
html[data-device-pointer="coarse"] .ap-sub-card-line{align-content:center}
@media(forced-colors:active){.ap-sub-card,.ap-sub-quiet,.ap-sub-chip,.ap-sub-open{border-color:CanvasText}.ap-sub-card:is([data-chip="waiting"],[data-chip="failed"]){border-left-width:4px}}
.ap-claim q{quotes:"“" "”";overflow-wrap:anywhere}
.ap-claim q::before{content:open-quote}.ap-claim q::after{content:close-quote}
.ap-claim time{color:var(--oc-muted)}
.ap-sub-page{margin:4px 0 2px;font-size:11.5px}
.ap-sub-page[aria-disabled="true"]{color:var(--oc-muted);cursor:default;text-decoration:none}
.ap-sub-notes{display:flex;flex-direction:column;gap:3px;margin:0;padding:0 0 0 14px;font-size:11.5px;color:var(--oc-muted)}
.ap-sub-notes .ap-link{font-size:11.5px}
/* Rail footer bar (sub-agents and Needs you): last in the rail root, sticky to the frame's bottom
   edge above the inset and keyboard, taking its own height so the content above can scroll clear of
   it. A rail with the bar fills the frame, so the bar (and a sheet anchored above it) starts at the
   bottom edge even under a short plan. Its margin cancels the root's bottom padding except the
   keyboard, so at the end of the reading the bar rests on the keyboard edge without covering the
   last content. The rail map leaves room for it (dependency-map-canvas.ts, mapViewportHeight). */
.ap[data-surface="panel"]:has(>.ap-rail-footer){min-block-size:100dvh}
.ap-rail-footer{position:sticky;bottom:var(--ap-keyboard-height,0px);z-index:10;display:flex;flex-direction:column;gap:6px;min-width:0;margin-top:auto;margin-inline:calc(-1 * max(14px,var(--ap-safe-left,env(safe-area-inset-left,0px)))) calc(-1 * max(14px,var(--ap-safe-right,env(safe-area-inset-right,0px))));margin-bottom:calc(-16px - var(--ap-safe-bottom,env(safe-area-inset-bottom,0px)));padding:8px max(14px,var(--ap-safe-right,env(safe-area-inset-right,0px))) calc(8px + var(--ap-safe-bottom,env(safe-area-inset-bottom,0px))) max(14px,var(--ap-safe-left,env(safe-area-inset-left,0px)));background:var(--oc-bg);border-top:1px solid var(--oc-border)}
.ap-footer-alerts{display:flex;flex-direction:column;gap:4px;min-width:0}
.ap-footer-alert{display:flex;flex-wrap:wrap;align-items:center;gap:2px 8px;min-width:0;font-size:12px}
.ap-footer-alert>.ap-sub-notes{padding:0}
.ap-footer-entries{display:flex;flex-wrap:wrap;align-items:stretch;gap:6px 8px;min-width:0}
.ap-footer-part{display:flex;min-width:0;max-width:100%}
.ap-footer-entry{display:inline-flex;align-items:center;flex-wrap:wrap;gap:2px 10px;max-width:100%;min-height:32px;padding:4px 10px;border:1px solid var(--oc-border);border-radius:8px;background:transparent;color:var(--oc-fg);font:inherit;font-size:12px;line-height:1.35;text-align:start;cursor:pointer}
.ap-footer-entry:hover{background:var(--oc-hover)}
.ap-footer-entry[aria-expanded="true"]{background:var(--oc-hover);border-color:color-mix(in srgb,var(--oc-fg) 30%,var(--oc-border))}
.ap-footer-entry:focus-visible{outline:2px solid var(--oc-focus,var(--oc-info));outline-offset:2px}
.ap-footer-label{font-weight:600}
.ap-sub-entry .ap-sub-part{white-space:normal;overflow-wrap:anywhere}
.ap-rail-footer .ap-footer-sheet{position:absolute;left:max(8px,var(--ap-safe-left,env(safe-area-inset-left,0px)));right:max(8px,var(--ap-safe-right,env(safe-area-inset-right,0px)));bottom:calc(100% + 6px);--ap-sheet-room:calc(100dvh - var(--ap-keyboard-height,0px) - var(--ap-rail-footer-height,calc((100dvh - var(--ap-keyboard-height,0px)) * .5)) - 6px - max(8px,var(--ap-safe-top,0px)));max-height:min(28rem,calc((100dvh - var(--ap-keyboard-height,0px) - var(--ap-safe-bottom,env(safe-area-inset-bottom,0px))) * .6),var(--ap-sheet-room))}
/* On a phone the keyboard leaves little room: while an answer box is open the sheet may take all that is free above the bar.
   Not only while its field has focus: a tap on any control takes the focus first, and the control would move away before the click. */
@media(pointer:coarse){html:not([data-device-pointer="fine"]) .ap-rail-footer .ap-footer-sheet:has(.ap-reply){max-height:var(--ap-sheet-room)}}
[data-device-pointer="coarse"] .ap-rail-footer .ap-footer-sheet:has(.ap-reply){max-height:var(--ap-sheet-room)}
/* The page behind an open sheet ends at the sheet: no line of it shows between the sheet and the bar. */
.ap-rail-footer:has(.ap-footer-sheet)::before{content:'';position:absolute;z-index:-1;inset-inline:0;bottom:calc(100% + 1px);height:18px;background:var(--oc-bg)}
.ap-footer-sheet.ap-census{display:flex;gap:0}
.ap-footer-sheet .ap-overlay-body{display:flex;flex-direction:column;gap:8px}
.ap-footer-sheet .ap-census-head{flex-wrap:wrap;align-items:flex-start}
.ap-footer-sheet .ap-census-head>.ap-sub-summary{flex:1 1 auto}
.ap-footer-sheet .ap-census-head>.ap-info{margin-left:auto}
/* Announcers the frame keeps in the body must not add a pixel of scroll under a page that fills it */
body>.ap-sr{top:0}
@media(pointer:coarse){html:not([data-device-pointer="fine"]) .ap-footer-entry{min-height:44px}}
html[data-device-pointer="coarse"] .ap-footer-entry{min-height:44px}
/* Keyboard focus is scrolled clear of the bar, not behind it: the keyboard plus the measured bar
   (its border box already holds the bottom safe area), with an estimate until it is measured */
html:not([data-oc-surface="status"]):has(.ap-rail-footer){scroll-padding-bottom:min(calc(var(--ap-keyboard-height,0px) + var(--ap-rail-footer-height,calc(var(--ap-safe-bottom,env(safe-area-inset-bottom,0px)) + 4.5rem)) + 8px),calc(100dvh - 48px))}
/* With a sheet open, a reveal or a focused control lands above the sheet too. Both paddings are
   capped so a short frame (landscape, keyboard up, sheet open) keeps 48 px to scroll targets into. */
html:not([data-oc-surface="status"]):has(.ap-rail-footer .ap-footer-sheet){scroll-padding-bottom:min(calc(var(--ap-keyboard-height,0px) + var(--ap-rail-footer-height,calc(var(--ap-safe-bottom,env(safe-area-inset-bottom,0px)) + 4.5rem)) + var(--ap-rail-sheet-height,0px) + 14px),calc(100dvh - 48px))}
@media(forced-colors:active){.ap-rail-footer{border-top-color:CanvasText}.ap-footer-entry{border-color:CanvasText}.ap-footer-entry[aria-expanded="true"]{border-color:Highlight}.ap-footer-entry:focus-visible{outline-color:Highlight}}
/* While the map shows an earlier time, what is only known about now stands back; it is still there to use. */
.ap[data-past] :is(.ap-footer-entry:not([aria-expanded="true"]),.ap-inbox-toggle:not([aria-expanded="true"]),.ap-sub-line:not([open])>summary,.ap-turn-note):not(:hover,:focus-visible){opacity:.7}
.ap :is(.ap-footer-entry,.ap-inbox-toggle,.ap-sub-line>summary){transition:opacity .2s}
/* Board: one sub-agent line under the plan that expands in place */
.ap-sub-line>summary{display:flex;align-items:baseline;flex-wrap:wrap;gap:2px 12px;min-height:28px;padding:2px 0;cursor:pointer;list-style:none}
.ap-sub-line>summary::-webkit-details-marker{display:none}
.ap-sub-line>summary::before{content:'›';flex:none;width:10px;color:var(--oc-muted);font-size:15px;line-height:1;text-align:center;transform-origin:50% 58%}
.ap-sub-line[open]>summary::before{transform:rotate(90deg)}
.ap-sub-line>summary:focus-visible{outline:2px solid var(--oc-focus,var(--oc-info));outline-offset:2px;border-radius:4px}
.ap-sub-line-title{flex:none}
.ap-sub-line-body{display:flex;flex-direction:column;gap:6px;padding:6px 0 0 18px;min-width:0}
.ap-sub-line-about{display:flex;justify-content:flex-end}
@media(pointer:coarse){html:not([data-device-pointer="fine"]) .ap-sub-line>summary{min-height:44px;align-items:center}}
html[data-device-pointer="coarse"] .ap-sub-line>summary{min-height:44px;align-items:center}
/* Inline prose, so a long stale line wraps like a sentence instead of stacking separators. */
.ap-obs{display:inline;min-width:0}
.ap-obs-last:empty{display:none}
.ap-obs time,.ap-obs-last{color:var(--oc-muted)}
/* An age moves to the next line as one unit ("· 2 minutes ago") instead of leaving "ago" alone;
   only a line narrower than the age itself (200% zoom) wraps inside it. */
.ap-census time{display:inline-block;max-width:100%}
.ap-obs-mark{display:inline-block;flex:none;vertical-align:-1px;margin-right:6px;width:9px;height:9px;border-radius:50%;border:1.5px solid color-mix(in srgb,var(--oc-muted) 80%,transparent)}
.ap-census :is(button,summary):focus-visible{outline:none;box-shadow:0 0 0 2px var(--oc-focus);border-radius:4px}
/* A card line's ring is inset: the quiet group clips its rows to its rounded border. Forced colours
   drop box shadows, so the card line, group line and Open get a system outline there. */
.ap-census .ap-sub-card-line:focus-visible{box-shadow:inset 0 0 0 2px var(--oc-focus);border-radius:7px}
.ap-census .ap-sub-quiet .ap-sub-card-line:focus-visible{border-radius:0}
@media(forced-colors:active){.ap-census :is(.ap-sub-card-line,.ap-sub-group-line,.ap-sub-open):focus-visible{outline:2px solid Highlight;outline-offset:-2px}}
/* Forced colours: marks keep a visible system-colour shape; the word carries the state. */
@media(forced-colors:active){.ap-obs-mark{forced-color-adjust:none;border-color:CanvasText!important;background:Canvas!important}:is(.ap-sub-part[data-kind="running"],.ap-sub-chip[data-state="running"]) .ap-obs-mark{background:radial-gradient(circle,CanvasText 0 2px,Canvas 2.5px)!important}:is(.ap-sub-part[data-kind="failed"],.ap-sub-chip[data-state="failed"],.ap-sub-part[data-kind="finished"],.ap-sub-chip[data-state="finished"]) .ap-obs-mark{background:CanvasText!important}}


/* Plan selector */
.ap-picker .oc-sdk-select{width:100%}

/* Document */
.ap-doc{display:flex;flex-direction:column;gap:6px}
.ap-doc>summary,.ap-doc-title{cursor:pointer;width:fit-content;font-weight:600;font-size:12px}
.ap-doc-title{cursor:default}
.ap-doc [data-testid=document-text]{margin:6px 0 2px;padding:12px;border-radius:8px;background:var(--oc-muted-surface);overflow-wrap:anywhere;max-height:420px;overflow:auto;min-width:0}
.ap-doc pre{font:11.5px/1.6 var(--oc-mono);white-space:pre-wrap;tab-size:2}
.ap-doc-markdown{line-height:1.6}
.ap-doc-markdown > :first-child{margin-top:0}
.ap-doc-markdown > :last-child{margin-bottom:0}
.ap-doc-markdown :is(p,ul,ol,blockquote,pre,table){margin-block:0.55em}
.ap-doc-markdown :is(h1,h2,h3,h4,h5,h6){font-weight:700;line-height:1.3;margin-block:0.8em 0.35em}
.ap-doc-markdown h1{font-size:1.45em}
.ap-doc-markdown h2{font-size:1.25em}
.ap-doc-markdown :is(ul,ol){padding-inline-start:1.5em}
.ap-doc-markdown ul{list-style:disc}
.ap-doc-markdown ol{list-style:decimal}
.ap-doc-markdown .ap-doc-task{list-style:none}
.ap-doc-task input{margin:0 0.45em 0 0;vertical-align:middle;opacity:1}
.ap-doc-markdown code{font-family:var(--oc-mono)}
.ap-doc-markdown blockquote{margin-inline:0;border-inline-start:2px solid var(--oc-border);padding-inline-start:0.75em}
.ap-doc-markdown :is(th,td){padding:0.2em 0.4em;border:1px solid var(--oc-border)}
.ap-doc-markdown a{color:var(--oc-primary-text,var(--oc-fg));text-decoration:underline;cursor:pointer}
.ap-note{font-size:11.5px;color:var(--oc-muted)}
.ap-turn-note{margin:0;overflow-wrap:anywhere}
.ap-empty{padding:28px 0 12px}

/* Document / capture states */
.ap-doc-warn{font-size:11.5px;color:var(--oc-warning-text,var(--oc-warning));line-height:1.45}
.ap-doc-body{display:flex;flex-direction:column;gap:4px}

/* History */
/* "Since you last reviewed" (page History). Static: no animation or transition; classification is
   always spelled out in text, colour only reinforces it. Everything wraps at 360px / 200% reflow. */
.ap-digest{gap:10px;padding:12px;border-radius:var(--oc-radius,10px);background:var(--oc-muted-surface)}
.ap-digest p,.ap-digest li{min-width:0;overflow-wrap:anywhere}
.ap-digest-h{font-size:12px;font-weight:600}
.ap-digest-coverage{display:flex;flex-direction:column;gap:2px;font-size:12.5px}
.ap-digest-warn{font-size:12px;color:var(--oc-warning-text,var(--oc-warning))}
.ap-digest-notice{font-size:12px;padding:6px 8px;border-left:3px solid var(--oc-info);background:color-mix(in srgb,var(--oc-info) 8%,transparent);border-radius:4px}
.ap-digest-fraction{font-size:13px;font-weight:600;font-variant-numeric:tabular-nums}
.ap-digest-causes{display:flex;flex-direction:column;gap:2px;font-size:12px}
.ap-digest-events{display:flex;flex-wrap:wrap;gap:4px 14px;font-size:12px;font-variant-numeric:tabular-nums}
.ap-digest-group{display:flex;flex-direction:column;gap:6px;min-width:0}
.ap-digest-tasks{display:flex;flex-direction:column;gap:8px}
.ap-digest-task{display:flex;flex-direction:column;gap:3px;padding:8px;border-radius:6px;background:var(--oc-bg);border:1px solid var(--oc-border)}
.ap-digest-task[data-present="false"]{border-style:dashed}
.ap-digest-line{display:flex;flex-wrap:wrap;align-items:flex-start;gap:4px 8px;min-width:0}
.ap-digest-title{flex:1 1 12em;min-width:0;font-weight:500}
.ap-digest-facets{font-size:12px}
.ap-digest-entry summary{cursor:pointer;font-size:11.5px;color:var(--oc-muted);width:fit-content;max-width:100%}
.ap-digest-refs{display:flex;flex-direction:column;gap:4px;margin-top:4px;padding-left:2px;font-size:11.5px}
.ap-digest-refs time{color:var(--oc-muted)}
.ap-digest-task>.ap-link{align-self:flex-start;text-align:start}
.ap-digest-actions button{max-width:100%;white-space:normal;min-height:28px}
:is(.ap-digest,.ap-capture) [aria-disabled="true"]{opacity:.55;cursor:not-allowed}
.ap-digest button:focus-visible{outline:2px solid var(--oc-focus);outline-offset:2px}
/* "Since you last looked" (rail and Work Status): one quiet line that opens in place. Static; the
   line and its details share one muted card, and words carry every count. */
.ap-return{display:flex;flex-direction:column;min-width:0;border-radius:var(--oc-radius,10px);background:var(--oc-muted-surface)}
.ap-return-line{display:flex;align-items:flex-start;gap:6px;width:100%;min-width:0;min-height:28px;margin:0;padding:5px 8px;border:0;border-radius:inherit;background:none;color:var(--oc-fg);font-size:12px;line-height:1.45;text-align:start;cursor:pointer}
.ap-return-line:hover{background:var(--oc-hover)}
.ap-return-line:focus-visible{outline:2px solid var(--oc-focus);outline-offset:-2px}
.ap-return-line>.ap-icon{width:14px;height:14px;margin-top:2px;color:var(--oc-info-text,var(--oc-info))}
.ap-return-line>.ap-icon:last-child{color:var(--oc-muted)}
.ap-return-line[aria-expanded="true"]>.ap-icon:last-child{transform:rotate(180deg)}
.ap-return-line[aria-expanded="true"]{border-bottom-left-radius:0;border-bottom-right-radius:0}
.ap-return-text{flex:1 1 auto;min-width:0;font-weight:500;overflow-wrap:anywhere}
.ap-return-details{display:flex;flex-direction:column;gap:8px;min-width:0;padding:8px 8px 8px 28px;border-top:1px solid var(--oc-border)}
.ap-return-plans{display:flex;flex-direction:column;gap:8px;min-width:0}
.ap-return-plan{display:flex;flex-direction:column;gap:2px;min-width:0}
.ap-return-plan-title{font-size:12px;font-weight:600;line-height:1.35;overflow-wrap:anywhere}
.ap-return-plan-counts{display:flex;flex-wrap:wrap;gap:2px 10px;font-size:12px;font-variant-numeric:tabular-nums}
.ap-return-count{display:inline-flex;align-items:center;gap:4px;min-width:0}
.ap-return-count>.ap-mark{width:12px;height:12px}
.ap-return-range{font-size:11px;color:var(--oc-muted)}
.ap-return-details .ap-note,.ap-return-details .ap-warn{overflow-wrap:anywhere}
.ap-return-actions{gap:6px}
.ap-return-actions button{max-width:100%;white-space:normal;min-height:28px}
.ap-return button:focus-visible{outline:2px solid var(--oc-focus);outline-offset:-2px}
/* Work Status keeps the card short: no leading icon, update ranges or per-change note (the rail shows them). */
.ap[data-surface="status"] :is(.ap-return-line>.ap-icon:first-child,.ap-return-range,.ap-return-per-change){display:none}
.ap[data-surface="status"] .ap-return{margin-bottom:4px;border-radius:8px;background:color-mix(in srgb,var(--oc-fg) 5%,transparent)}
.ap[data-surface="status"] .ap-return-line{padding:5px 6px;font-size:calc(12rem/14);line-height:calc(16rem/14)}
.ap[data-surface="status"] .ap-return-text{font-weight:400}
.ap[data-surface="status"] .ap-return-details{gap:6px;padding:6px}
.ap[data-surface="status"] :is(.ap-return-plan-title,.ap-return-plan-counts){font-size:calc(12rem/14);line-height:calc(16rem/14)}
.ap[data-surface="status"] .ap-return-plan-title{font-weight:400}
.ap[data-surface="status"] .ap-return-plan-title{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden}
@media(pointer:coarse){html:not([data-device-pointer="fine"]) :is(.ap-return-line,.ap-return-actions button){min-height:44px}html:not([data-device-pointer="fine"]) .ap-return-line{align-items:center}html:not([data-device-pointer="fine"]) .ap-return-line>.ap-icon{margin-top:0}}
@media(forced-colors:active){.ap-return{border:1px solid CanvasText}.ap-return-line>.ap-icon{color:CanvasText}.ap-return-details{border-top-color:CanvasText}}
.ap-scope-chart{margin:8px 0 14px;padding:10px 12px;border:1px solid var(--oc-border);border-radius:6px;max-width:34rem}
.ap-scope-chart figcaption{font-weight:600}
.ap-scope-legend{display:flex;flex-wrap:wrap;gap:4px 14px;color:var(--oc-muted);font-size:11px;margin-block:4px}
.ap-scope-legend span::before{content:"";display:inline-block;vertical-align:middle;width:16px;margin-inline-end:5px;border-top:2px solid currentColor}
.ap-scope-legend .ap-scope-total::before{border-top-style:dashed}
.ap-scope-chart svg{display:block;width:100%;overflow:visible}
.ap-scope-chart svg text{fill:var(--oc-muted);font-size:8px;font-variant-numeric:tabular-nums}
.ap-scope-chart svg line{stroke:var(--oc-border);stroke-width:0.7}
.ap-scope-chart .ap-scope-done{color:var(--oc-primary)}
.ap-scope-chart svg path{fill:none;stroke:currentColor;stroke-width:1.6}
.ap-scope-chart .ap-scope-total path{stroke-dasharray:4 3}
.ap-scope-chart circle{stroke:currentColor;stroke-width:1;fill:var(--oc-bg)}
.ap-scope-chart .ap-scope-done circle{fill:currentColor}
.ap-history{display:flex;flex-direction:column}
.ap-history-row{display:flex;flex-wrap:wrap;gap:2px 10px;align-items:baseline;padding:6px 0;border-bottom:1px solid var(--oc-border);font-size:12px}
.ap-history-rev{font-weight:600;font-variant-numeric:tabular-nums}
.ap-history-row time{margin-left:auto;color:var(--oc-muted);font-size:11.5px}
.ap-activity{margin-block-start:12px;border-block-start:1px solid var(--oc-border);padding-block-start:8px}
.ap-activity-toggle,.ap-activity-button{min-height:28px;max-width:100%;font:inherit;color:inherit;background:transparent;border:1px solid transparent;border-radius:5px;text-align:start;cursor:pointer}
.ap-activity-toggle{display:inline-flex;align-items:center;gap:8px;padding:2px 6px}
.ap-activity-toggle::before{content:"";flex:none;width:6px;height:6px;border-inline-end:1.5px solid currentColor;border-block-end:1.5px solid currentColor;transform:rotate(-45deg)}
.ap-activity-toggle[aria-expanded="true"]::before{transform:rotate(45deg)}
.ap-activity-body:not([hidden]){display:flex;flex-direction:column;gap:6px}
.ap-insights{display:grid;gap:10px;min-width:0;container-type:inline-size}
.ap-insights h2{margin:0;font-size:16px}
.ap-insights-table{width:100%;border-collapse:collapse;table-layout:fixed;text-align:start}
.ap-insights-table th,.ap-insights-table td{text-align:start;vertical-align:top;overflow-wrap:anywhere;padding:9px 8px;border-bottom:1px solid var(--oc-border)}
.ap-insights-table thead th{font-size:12px;font-weight:600;color:var(--oc-muted)}
.ap-insights-table thead th:first-child{width:36%}
.ap-insights-table .oc-sdk-btn[data-size]{max-width:100%;height:auto;min-height:28px;padding:3px 0;font:inherit;font-weight:600;color:var(--oc-primary-text);white-space:normal;overflow-wrap:anywhere;text-align:start;justify-content:flex-start}
@media(pointer:coarse){.ap-insights-table .oc-sdk-btn[data-size]{min-height:44px}}
.ap-insight-value{font-variant-numeric:tabular-nums}
.ap-insight-value small{display:block;color:var(--oc-muted)}
.ap-insight-label{display:none}
@container (max-width:600px){
  .ap-insights-table,.ap-insights-table tbody,.ap-insights-table tr{display:block}
  .ap-insights-table thead{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
  .ap-insights-table tbody tr{padding-block:8px;border-bottom:1px solid var(--oc-border)}
  .ap-insights-table tbody th,.ap-insights-table td{display:block;border:0;padding:3px 0}
  .ap-insights-table td:not([colspan]){display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);column-gap:12px}
  .ap-insight-label{display:block;color:var(--oc-muted)}
}
.ap-history-map-context{display:flex;align-items:center;flex-wrap:wrap;gap:4px 10px;padding-block:4px}
.ap-task-report-row>.ap-activity-button{justify-self:start}
.ap-history-row p>.ap-activity-button,.ap-digest-refs .ap-activity-button{margin-inline-start:6px}
@media(pointer:coarse){.ap-history-map-context button,.ap-digest-refs .ap-activity-button,.ap-history-row p>.ap-activity-button{min-height:44px}}
.ap-task-history label{display:grid;gap:4px;min-width:0}
.ap-task-history select{width:100%;min-width:0;max-width:100%;box-sizing:border-box;font:inherit;color:var(--oc-fg);background:var(--oc-bg);border:1px solid var(--oc-border);border-radius:4px;padding:5px}
.ap-task-report-row{display:grid;grid-template-columns:minmax(0,1fr);gap:2px;overflow-wrap:anywhere;padding:6px 0;border-bottom:1px solid var(--oc-border)}
.ap-task-report-row>strong{font-size:13px;font-weight:600}
.ap-task-report-meta{color:var(--oc-muted);font-size:12px;line-height:1.4}
.ap-task-report-meta .ap-history-rev{font-weight:inherit}
.ap-activity-controls{display:flex;flex-wrap:wrap;gap:6px}
.ap-activity-button{padding:2px 8px;border-color:var(--oc-border);font-size:12px}
.ap-activity-button[aria-disabled="true"]{color:var(--oc-muted);cursor:default}
.ap-activity button:focus-visible{outline:2px solid var(--oc-focus);outline-offset:2px}
.ap-activity button:not([aria-disabled="true"]):hover{background:var(--oc-hover)}
.ap-activity .ap-history-row{overflow-wrap:anywhere}
.ap-activity .ap-history-row>span:not(:first-child){flex-basis:100%}
@media(pointer:coarse){.ap-activity button{min-height:44px}}

/* Setup */
.ap-section[data-testid="setup-needed"]>p:first-child{font-size:14px;font-weight:600}
.ap-setup{display:flex;flex-direction:column;gap:12px;min-width:0}
.ap-setup-title{font-size:14px;font-weight:600}
.ap-setup-card{display:flex;flex-direction:column;gap:10px;padding:14px;border-radius:var(--oc-radius,10px);background:var(--oc-muted-surface)}
.ap-setup-form{display:flex;flex-direction:column;gap:10px}
.ap-setup-facts{margin-top:0}
.ap-setup-disclose{display:flex;flex-direction:column;gap:6px;font-size:11.5px;color:var(--oc-muted);border-left:2px solid var(--oc-border);padding-left:10px}
.ap-footer{display:flex;flex-direction:column;gap:8px}
.ap-footer>.ap-details+.ap-details{border-top:0;padding-top:0}

/* Quiet diagnostics */
.ap-cleanup{display:flex;flex-direction:column;gap:6px;min-width:0}
.ap-cleanup:empty{display:none}
/* Its empty live region alone is no row: it would leave a second gap under the head. */
.ap-cleanup:has(>.ap-note:empty:only-child){position:absolute}
.ap-cleanup-confirm{display:flex;flex-direction:column;gap:10px;padding:12px;background:var(--oc-muted-surface);border:1px solid var(--oc-border);border-radius:var(--oc-radius,10px)}
.ap-cleanup-confirm h3{font-size:13px}
.ap-cleanup-title{font-weight:600;overflow-wrap:anywhere}
.ap-cleanup-error{padding:10px 12px;border-left:2px solid var(--oc-warning);color:var(--oc-warning-text,var(--oc-warning));background:var(--oc-muted-surface);border-radius:4px}
.ap-cleanup button:focus-visible,[data-testid="cleanup-modes"] button:focus-visible{outline:2px solid var(--oc-focus);outline-offset:-2px}
.ap-details{border-top:1px solid var(--oc-border);padding-top:8px;font-size:11.5px;color:var(--oc-muted)}
:is(.ap-details,.ap-setup-details,.ap-health-details)>summary{display:flex;align-items:center;gap:8px;width:fit-content;cursor:pointer;list-style:none}
:is(.ap-details,.ap-setup-details,.ap-health-details)>summary::-webkit-details-marker{display:none}
:is(.ap-details,.ap-setup-details,.ap-health-details)>summary::before{content:"";flex:none;width:5px;height:5px;margin-inline-start:2px;border-right:1.5px solid currentColor;border-bottom:1.5px solid currentColor;transform:rotate(-45deg)}
:is(.ap-details,.ap-setup-details,.ap-health-details)[open]>summary::before{transform:rotate(45deg)}
.ap-completion-preview{min-inline-size:0;overflow-wrap:anywhere}
.ap-preview-options{min-inline-size:0;margin:6px 0;padding:6px 10px;border:1px solid var(--oc-border);border-radius:6px}
.ap-preview-options legend{color:var(--oc-muted);padding-inline:4px}
.ap-preview-options label{display:flex;align-items:baseline;gap:7px;padding-block:3px}
.ap-preview-options input{flex:none;margin:0}
.ap-facts{display:grid;grid-template-columns:max-content minmax(0,1fr);gap:3px 12px;margin-top:8px}
.ap-facts dt{color:var(--oc-muted)}
.ap-facts dd{color:var(--oc-fg);min-width:0;overflow-wrap:anywhere}
.ap-facts .ap-mono{font-family:inherit;font-size:11px}
.ap-details ul{margin-top:6px;display:flex;flex-direction:column;gap:2px}

/* Calm progress (rail and board Progress): one header, one bar, state chips, one grouped list.
   Every task appears once; details open in the row. Host tokens only; orange stays for Blocked,
   primary and focus. No motion beyond the existing reported-progress gate. */
.ap-plan{gap:12px}
.ap-plan-head{gap:3px}
/* Board header line: title (or the narrow board's chooser), state pill and count, then More at the
   end. A long title shortens with an ellipsis (full text in the heading's name and tooltip); only a
   frame too narrow for a few letters of it beside the rest wraps the line, never mid-word. */
.ap-plan-top{display:flex;flex-wrap:wrap;align-items:center;gap:4px 8px;min-width:0}
.ap-plan-lead{flex:0 1 auto;display:flex;align-items:center;gap:0 6px;min-width:min(6rem,100%);max-width:100%}
.ap-plan-lead .ap-plan-title{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
/* Work Status's clickable title (ui/status/main.ts) keeps its pointer. */
.ap-plan-title-pick{cursor:pointer}
.ap-plan-top>.ap-plan-status-line{flex:none;max-width:100%}
.ap-plan-top>.ap-info,.ap-plan-top>.ap-actions,.ap-actions-hold{flex:none}
/* Rail: the title shares the chooser line with Settings and More when there is a single plan. */
.ap-plan-title-line{flex:0 1 auto;max-width:100%;min-width:0;margin:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:15px}
.ap-actions-hold{display:inline-flex}
.ap-actions-hold:empty{display:none}
.ap-meta>.ap-warn-badge::before{content:none}
/* Host-linked work of the plan's main session: quiet outlined chips on the meta line. The kind
   cue is a muted glyph; long titles shorten visually and keep their full text in the name. */
.ap-work-links{display:inline-flex;flex-wrap:wrap;align-items:center;gap:4px 6px;min-width:0;max-width:100%}
/* The button is the hit area (44 px tall on coarse pointers, phone-layout.ts); the visible chip is
   its face, the same 22 px pill for every link and for the overflow control at every pointer. */
.ap-work-link{display:inline-flex;align-items:center;min-width:0;max-width:min(30ch,100%);padding:0;border:0;border-radius:9999px;background:transparent;color:var(--oc-fg);font-size:11.5px;line-height:1.3;cursor:pointer}
.ap-work-link-face{display:inline-flex;align-items:center;gap:4px;min-width:0;max-width:100%;min-height:22px;padding:1px 8px 1px 5px;border:1px solid var(--oc-border);border-radius:9999px}
.ap-work-link{-webkit-tap-highlight-color:transparent}
.ap-work-link:is(:hover,:active)>.ap-work-link-face{background:var(--oc-hover)}
.ap-work-link:focus-visible{outline:none}
.ap-work-link:focus-visible>.ap-work-link-face{outline:2px solid var(--oc-focus);outline-offset:1px}
.ap-work-link-face>.ap-icon{width:13px;height:13px;color:var(--oc-muted)}
.ap-work-link-title{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
@media(forced-colors:active){.ap-work-link-face{border-color:ButtonText;color:ButtonText}.ap-work-link:focus-visible>.ap-work-link-face{outline-color:Highlight}}
/* One row: the group takes the meta line's remaining room (or its own line) and never wraps;
   chips that do not fit are hidden and listed in the single overflow menu. */
.ap-work-links[data-fit]{display:flex;flex:1 1 min(18rem,100%);flex-wrap:nowrap}
.ap-work-links[data-fit]>*,.ap-work-links-label{flex:none;white-space:nowrap}
.ap-work-link[hidden],.ap-work-links-menu[hidden]{display:none}
.ap-work-links-menu{position:relative;display:inline-flex}
.ap-work-links-more{font-variant-numeric:tabular-nums}
.ap-work-links-more>.ap-work-link-face{padding:1px 8px}
.ap-work-links-more[aria-expanded="true"]>.ap-work-link-face{background:var(--oc-hover)}
.ap-work-links-popup{left:0;right:auto;color:var(--oc-fg);font-size:13px;white-space:normal}
.ap-work-links-row{display:flex;align-items:flex-start;gap:6px;color:var(--oc-fg)}
.ap-work-links-row>.ap-icon{flex:none;width:13px;height:13px;margin-top:3px;color:var(--oc-muted)}
.ap-work-links-row>.ap-work-link-title{white-space:normal;overflow-wrap:anywhere}
/* Title-picker: the SDK select, drawn as a quiet "⌄ 1 of 3" beside the title (its name says which
   plan). Work Status keeps this look; the rail and board plan chooser overrides it below. */
.ap-title-picker{display:inline-flex;min-width:0}
.ap-title-picker .oc-sdk-select{display:inline-flex;width:auto}
.ap-title-picker .oc-sdk-field-label,.ap-title-picker .oc-sdk-trigger-value{display:none}
.ap-title-picker .oc-sdk-trigger{display:inline-flex;align-items:center;gap:3px;width:auto;min-width:0;height:24px;padding:0 6px;border:0;border-radius:6px;background:transparent;box-shadow:none;color:var(--oc-muted);font-size:11.5px;font-variant-numeric:tabular-nums}
.ap-title-picker .oc-sdk-trigger:hover{background:var(--oc-hover);color:var(--oc-fg)}
.ap-title-picker .oc-sdk-trigger:focus-visible{outline:2px solid var(--oc-focus);outline-offset:0}
.ap-title-picker .oc-sdk-trigger-chevron{order:-1}
/* Rail and board plan chooser: the plan's title with a trailing chevron. The title shortens on one
   line; the trigger's tooltip and name keep it in full (the name also states the position). */
.ap-plan-picker{display:flex;max-width:calc(100% + 6px);margin-inline-start:-6px}
.ap-plan-picker .oc-sdk-select{display:flex;min-width:0;max-width:100%}
.ap-plan-picker .oc-sdk-trigger{gap:4px;max-width:100%;height:auto;min-height:28px;padding:2px 6px;color:var(--oc-fg);font-size:15px;font-weight:600;font-variant-numeric:normal;letter-spacing:-.01em;line-height:1.3;text-align:start;white-space:nowrap}
.ap-plan-picker .oc-sdk-trigger-value{display:block;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ap-plan-picker .oc-sdk-trigger-chevron{order:0;flex:none;color:var(--oc-muted)}
.ap-title-picker .oc-sdk-popup{width:min(22rem,calc(100vw - 16px));max-height:min(320px,calc(100vh - 40px))}
.ap-title-picker .oc-sdk-option-label{white-space:normal;overflow-wrap:anywhere}
.ap-title-picker .oc-sdk-option-hint{flex:0 1 auto;max-width:45%;white-space:normal}
/* The count and the bar on one line: the header's one figure, large enough to read at a glance */
.ap-progress-line{flex-direction:row;flex-wrap:nowrap;align-items:center;gap:14px}
.ap-progress-line .ap-fraction{flex:none;align-items:baseline;gap:0;white-space:nowrap}
.ap-progress-line .ap-fraction strong{font-size:26px;font-weight:700}
.ap-fraction-total{color:var(--oc-muted);font-size:15px;font-weight:600;font-variant-numeric:tabular-nums}
.ap-progress-line .ap-seg{--ap-seg-radius:4px;flex:1 1 48px;gap:3px;height:16px}
.ap-progress-line .ap-seg[role="group"]{height:32px;margin-block:-8px;padding-block:8px;box-sizing:border-box;cursor:pointer}
.ap-seg>button{cursor:pointer;transition:transform .12s}
.ap-seg>button:is(:hover,[aria-pressed="true"]){transform:scaleY(1.35)}
.ap-seg>button:focus-visible{outline:2px solid var(--oc-focus);outline-offset:2px}
@media(pointer:coarse){html:not([data-device-pointer="fine"]) .ap-progress-line .ap-seg[role="group"]{height:44px;margin-block:-14px;padding-block:14px}}
@media(prefers-reduced-motion:reduce){.ap-seg>button{transition:none}}
/* The selected plan's state as a text pill (a quiet tint behind words that read without it). On the rail the linked
   chips follow it; they give way to their "more" control before anything else is clipped, and drop to a line of their
   own only when even that control has no room. Work Status keeps its own word. */
.ap-plan-status-line{display:flex;flex-wrap:wrap;align-items:center;gap:4px 6px;margin:0;min-width:0;font-size:13px;line-height:1.35}
.ap-plan-status{flex:0 1 auto;min-width:0;padding:1px 8px;border-radius:9999px;background:color-mix(in srgb,var(--oc-fg) 8%,transparent);color:var(--oc-fg);font-size:11.5px;font-weight:500;line-height:18px;overflow-wrap:anywhere}
.ap-plan-status[data-status="waiting-for-you"],.ap-plan-status[data-status="blocked"]{background:color-mix(in srgb,var(--oc-warning) 16%,transparent);color:var(--oc-warning-text,var(--oc-fg))}
.ap-plan-status[data-status="in-progress"]{background:color-mix(in srgb,var(--oc-info) 14%,transparent);color:var(--oc-info-text,var(--oc-fg))}
.ap-plan-status[data-status="done"]{background:color-mix(in srgb,var(--oc-success) 14%,transparent);color:var(--oc-success-text,var(--oc-fg))}
.ap-plan-status[data-status="failed"]{background:color-mix(in srgb,var(--oc-error) 14%,transparent);color:var(--oc-error-text,var(--oc-fg))}
.ap-plan-status-line>.ap-work-links[data-fit]{order:1;flex:1 1 0;min-width:min(6rem,100%)}
@media(forced-colors:active){.ap-plan-status{border:1px solid CanvasText;background:none;color:CanvasText}}
/* Every task done (skipped tasks are not done): the kit's finished caption, a done mark and the
   count in the readable success colour. Decorative; the count's words already say it. */
.ap-done-mark{width:14px;height:14px;align-self:center;margin-right:5px}
[data-all-done] :is(strong,.ap-fraction-total,.ap-muted){color:var(--oc-success-text,var(--oc-fg))}
.ap-chip-row{display:flex;flex-wrap:wrap;align-items:center;gap:6px;min-width:0}
.ap-quals{display:flex;flex-direction:column;gap:4px;min-width:0}
.ap-quals:empty{display:none}
/* Task list */
.ap-tasks{position:relative;gap:4px}
/* Tasks heading: a programmatic focus fallback only; it shows itself while it has focus */
.ap-tasks-h{font-size:11px;font-weight:600;color:var(--oc-muted);width:fit-content;padding:0 4px}
.ap-tasks-h:not(:focus){position:absolute;width:1px;height:1px;padding:0;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
.ap-tasks-h:focus{box-shadow:0 0 0 2px var(--oc-focus);border-radius:4px}
.ap-filter-line{display:flex;flex-wrap:wrap;align-items:center;gap:2px 10px;min-width:0;padding:4px 4px 4px 10px;border-radius:8px;background:var(--oc-muted-surface);font-size:12px}
.ap-filter-line:empty{display:none}
.ap-filter-line>*+span::before{content:"·";margin-right:10px;color:var(--oc-muted)}
.ap-filter-text{font-weight:500;overflow-wrap:anywhere}
.ap-filter-line .oc-sdk-btn:focus-visible{outline:2px solid var(--oc-focus);outline-offset:-2px}
.ap-pgroup+.ap-pgroup{margin-top:8px}
.ap-pgroup-box{display:flex;flex-direction:column;min-width:0}
.ap-pgroup-h{font-size:11px;font-weight:600;color:var(--oc-muted);padding:2px 0}
.ap-pgroup-rows{display:flex;flex-direction:column}
.ap-fold>summary{list-style:none;cursor:pointer;display:inline-flex;align-items:center;gap:6px;width:fit-content;min-height:28px;padding:0 6px;margin-left:-6px;border-radius:6px;font-size:12.5px;font-weight:500;letter-spacing:0;text-transform:none}
.ap-fold>summary::-webkit-details-marker{display:none}
.ap-fold>summary:hover{background:var(--oc-hover);color:var(--oc-fg)}
.ap-fold>summary .ap-icon{width:14px;height:14px;transform:rotate(-90deg)}
.ap-fold[open]>summary .ap-icon{transform:none}
.ap-fold>summary:focus-visible{outline:none;box-shadow:0 0 0 2px var(--oc-focus)}
/* A row of the OpenSpec and Beads readings: mark, title and its end; the plan's own rows follow */
.ap-trow-li{min-width:0}
/* A long title keeps its line; its time/wait wraps below, right-aligned, instead of squeezing it */
.ap-trow>summary.ap-trow-line{display:flex;flex-wrap:wrap;align-items:center;column-gap:9px;row-gap:0;min-height:32px;margin:0 -6px;padding:4px 6px;border-radius:6px;font-weight:400}
.ap-trow>summary.ap-trow-line::before{content:none}
.ap-trow>summary.ap-trow-line{cursor:pointer}
.ap-trow>summary.ap-trow-line:hover{background:var(--oc-hover)}
.ap-trow-line>.ap-mark{margin-top:0}
.ap-trow-title{flex:1 1 10rem;min-width:0;line-height:1.4;overflow-wrap:anywhere}
/* The opened facts say it, with a name for assistive technology. */
.ap-sub-card-x[open]>summary>.ap-latest-line{display:none}
.ap-trow-line>.ap-context{flex:none}
.ap-trow-li[data-status="skipped"] .ap-trow-title{color:var(--oc-muted);text-decoration:line-through;text-decoration-color:color-mix(in srgb,var(--oc-muted) 60%,transparent)}
.ap-trow-li[data-status="done"]>.ap-trow>summary .ap-trow-title{color:var(--oc-muted)}
.ap-trow-end{flex:0 1 auto;margin-left:auto;display:inline-flex;align-items:center;gap:6px;min-width:0}
.ap-trow-meta{display:inline-flex;flex-wrap:wrap;justify-content:flex-end;align-items:center;gap:2px 6px;min-width:0;font-size:11.5px;color:var(--oc-muted);font-variant-numeric:tabular-nums}
/* 400% reflow: a long reported time may wrap rather than widen the page */
.ap-trow-meta .ap-elapsed,.ap-trow-meta>*{white-space:normal;overflow-wrap:anywhere;text-align:end}
/* A reported wait is a duration, not reported work: not the working blue */
.ap-trow-meta .ap-elapsed:not([data-testid^="elapsed-"]){color:var(--oc-muted)}
.ap-trow-ready{color:var(--oc-success-text,var(--oc-success))}
.ap-trow-meta .ap-ny-cat{align-self:center;margin-top:0}
/* One task per row: mark, title, a bar that compares its reported time, that time or its state, and who has it. The whole
   row opens its facts in place. */
.ap-items{container:ap-items/inline-size}
.ap-tasks :is(.ap-pgroup-rows,.ap-tree){gap:4px}
.ap-tasks .ap-tree{display:flex;flex-direction:column}
.ap-tasks .ap-trow-li{min-width:0}
.ap-tasks .ap-trow{border:1px solid transparent;border-radius:10px;background:color-mix(in srgb,var(--oc-fg) 3.5%,transparent)}
.ap-tasks .ap-trow[open]{border-color:var(--oc-border)}
.ap-tasks .ap-trow>summary.ap-trow-line{display:grid;grid-template-columns:18px minmax(0,1.4fr) minmax(48px,1fr) minmax(64px,max-content) 20px;align-items:center;column-gap:12px;min-height:38px;box-sizing:border-box;margin:0;padding:7px 12px;border-radius:9px;font-weight:400;cursor:pointer}
.ap-tasks [data-times="none"] .ap-trow>summary.ap-trow-line{grid-template-columns:18px minmax(0,1fr) max-content 20px}
.ap-tasks [data-times="none"] .ap-trow-bar{display:none}
.ap-tasks .ap-trow>summary.ap-trow-line::before{content:none}
.ap-tasks .ap-trow>summary.ap-trow-line:hover{background:var(--oc-hover)}
.ap-tasks .ap-trow-line>.ap-mark{margin-top:0;width:18px;height:18px}
.ap-tasks .ap-trow-main{display:flex;flex-direction:column;gap:2px;min-width:0}
.ap-tasks .ap-trow-title{flex:none;min-width:0;font-weight:500;line-height:1.4;overflow-wrap:anywhere}
.ap-tasks .ap-trow-main>.ap-intent{padding-inline-start:0}
.ap-tasks .ap-trow-li[data-status="skipped"] .ap-trow-title{color:var(--oc-muted);text-decoration:line-through;text-decoration-color:color-mix(in srgb,var(--oc-muted) 60%,transparent)}
.ap-tasks .ap-trow-li:is([data-state="waiting"],[data-state="pending"]) .ap-trow-title{color:var(--oc-muted)}
.ap-tasks .ap-trow-bar{display:block;height:8px;border-radius:4px;background:color-mix(in srgb,var(--oc-fg) 9%,transparent);overflow:hidden}
.ap-tasks .ap-trow-bar>i{display:block;height:100%;border-radius:4px}
.ap-tasks .ap-trow-bar>[data-k="done"]{background:var(--oc-success)}
.ap-tasks .ap-trow-bar>[data-k="working"]{background:var(--oc-info)}
.ap-tasks .ap-trow-bar>[data-k="blocked"]{background:repeating-linear-gradient(115deg,var(--oc-warning) 0 6px,color-mix(in srgb,var(--oc-warning) 55%,var(--oc-bg)) 6px 10px)}
.ap-tasks .ap-trow-meta{display:block;grid-column:-3;justify-self:end;min-width:0;font-size:12px;color:var(--oc-muted);font-variant-numeric:tabular-nums;text-align:end}
/* 400% reflow: a long reported time may wrap rather than widen the page */
.ap-tasks .ap-trow-meta .ap-elapsed,.ap-tasks .ap-trow-meta>*{white-space:normal;overflow-wrap:anywhere;text-align:end}
/* A reported wait is a duration, not reported work: not the working blue */
.ap-tasks .ap-trow-meta .ap-elapsed:not([data-testid^="elapsed-"]){color:var(--oc-muted)}
.ap-tasks .ap-trow-ready{color:var(--oc-success-text,var(--oc-success))}
/* Whose task it is: a letter on a quiet tint of its own; the tooltip and the opened row name them */
.ap-tasks .ap-trow-who{grid-column:-2;display:grid;place-items:center;width:20px;height:20px;border-radius:50%;background:color-mix(in srgb,var(--ap-who,var(--oc-muted)) 26%,var(--oc-bg));color:var(--oc-fg);font-size:10.5px;font-weight:700;line-height:1}
.ap-tasks .ap-trow-who .ap-icon{width:12px;height:12px;color:var(--oc-muted)}
.ap-tasks .ap-trow-who[data-tone="1"]{--ap-who:var(--oc-info)}
.ap-tasks .ap-trow-who[data-tone="2"]{--ap-who:var(--oc-primary)}
.ap-tasks .ap-trow-who[data-tone="3"]{--ap-who:var(--oc-success)}
.ap-tasks .ap-trow-who[data-tone="4"]{--ap-who:var(--oc-warning)}
@container ap-items (max-width:520px){
  .ap-tasks .ap-trow>summary.ap-trow-line,.ap-tasks [data-times="none"] .ap-trow>summary.ap-trow-line{grid-template-columns:18px minmax(0,1fr) fit-content(45%) 20px;row-gap:6px;column-gap:10px;padding:8px 10px}
  .ap-tasks .ap-trow-bar{grid-area:2/2/3/3;height:5px}
  .ap-tasks .ap-trow-meta{grid-row:1/span 2;min-width:52px}.ap-tasks .ap-trow-who{grid-row:1/span 2}
  .ap-tasks .ap-trow-bar:empty{display:none}
}
@container ap-items (max-width:220px){.ap-tasks .ap-trow>summary.ap-trow-line{grid-template-columns:18px minmax(0,1fr) 20px}.ap-tasks .ap-trow-meta{grid-area:3/2/4/3;justify-self:start;text-align:start}}
@media(pointer:coarse){html:not([data-device-pointer="fine"]) .ap-tasks .ap-trow>summary.ap-trow-line{min-height:48px}html:not([data-device-pointer="fine"]) .ap-trow-report>summary{min-height:44px}}
html[data-device-pointer="coarse"] .ap-trow-report>summary{min-height:44px}
@media(forced-colors:active){.ap-tasks .ap-trow{border-color:CanvasText}.ap-tasks .ap-trow-bar{forced-color-adjust:none;border:1px solid CanvasText;background:Canvas}.ap-tasks .ap-trow-bar>[data-k="done"]{background:CanvasText}.ap-tasks .ap-trow-bar>[data-k="working"]{background:Highlight}.ap-tasks .ap-trow-bar>[data-k="blocked"]{background:repeating-linear-gradient(90deg,CanvasText 0 4px,Canvas 4px 6px)}.ap-tasks .ap-trow-who{border:1px solid CanvasText}}
.ap-trow-body{display:flex;flex-direction:column;gap:10px;padding:4px 14px 12px 42px;min-width:0}
.ap-trow-body:empty{display:none}
.ap-trow>.ap-tree{margin:0 8px 8px 20px}
.ap-trow-report>summary{display:inline-flex;align-items:center;gap:4px;width:fit-content;min-height:24px;list-style:none;font-size:11.5px;color:var(--oc-muted);cursor:pointer;border-radius:4px}
.ap-trow-report>summary::-webkit-details-marker{display:none}
.ap-trow-report>summary:hover{color:var(--oc-fg)}
.ap-trow-report>summary:focus-visible{outline:2px solid var(--oc-focus);outline-offset:2px}
.ap-trow-report>summary .ap-icon{width:12px;height:12px;transform:rotate(-90deg)}
.ap-trow-report[open]>summary .ap-icon{transform:none}
.ap-trow-report[open]>summary{margin-bottom:6px}
.ap-rfacts{display:grid;grid-template-columns:max-content minmax(0,1fr);gap:4px 12px;font-size:12px;min-width:0}
.ap-rfacts>div{display:contents}
.ap-rfacts dt{color:var(--oc-muted)}
.ap-rfacts dd{margin:0;min-width:0;overflow-wrap:anywhere;white-space:pre-line}
.ap-rfacts>p{grid-column:1/-1}
.ap-rfacts .ap-ny-unknown{color:var(--oc-muted);font-style:italic}
.ap-rfacts .ap-elapsed{color:var(--oc-fg);font-size:12px;white-space:normal}
.ap-rfacts .ap-elapsed[data-kind="unknown"]{color:var(--oc-muted);font-style:italic}
/* Tasks a row names: a mark and a title each */
.ap-rfacts .ap-ready-deps{flex-direction:row;flex-wrap:wrap;gap:6px;font-size:12px}
.ap-rfacts .ap-ready-dep{display:inline-flex;align-items:center;gap:6px;max-width:100%;box-sizing:border-box;padding:3px 10px 3px 8px;border:1px solid var(--oc-border);border-radius:14px;background:var(--oc-bg)}
.ap-rfacts .ap-ready-dep>.ap-glyph{flex:none;width:13px;height:13px;margin:0}
.ap-rfacts .ap-ready-link{color:inherit;text-decoration:none}
.ap-rfacts .ap-ready-link:hover{text-decoration:underline}
.ap-rfacts .ap-ready-who{white-space:normal}
.ap-rfacts-term{display:inline-flex;flex-wrap:wrap;align-items:center;gap:2px}
.ap-rfacts-term .ap-info-btn{width:20px;height:20px}
.ap-rfacts-lines{display:flex;flex-direction:column;gap:2px}
.ap-report-name{display:inline-block;max-inline-size:100%;vertical-align:top;overflow-wrap:anywhere}
.ap-rfacts .ap-reasons{font-size:12px}
@media(max-width:300px){.ap-rfacts,.ap-facts{grid-template-columns:minmax(0,1fr)}.ap-rfacts dd{margin-bottom:4px}.ap-trow-body{padding-inline:10px}}
/* Plan order: the recorded hierarchy, indented under its groups */
.ap-tree{display:flex;flex-direction:column;margin-left:8px;padding-left:12px;border-left:1px solid var(--oc-border)}
.ap-tgroup>summary{font-weight:600}
/* Plan panels opened from ⋯ (Task view, Plan document, Sessions) */
.ap-panel{display:flex;flex-direction:column;gap:8px;min-width:0;padding:10px 12px;border-radius:var(--oc-radius,10px);background:var(--oc-muted-surface)}
.ap-panel-head{display:flex;align-items:center;justify-content:space-between;gap:8px;min-width:0}
.ap-panel-h:focus{outline:none;box-shadow:0 0 0 2px var(--oc-focus);border-radius:4px}
.ap-panel .oc-sdk-btn:focus-visible{outline:2px solid var(--oc-focus);outline-offset:-2px}
.ap-panel .ap-doc [data-testid=document-text]{background:var(--oc-bg)}
/* One compact session row; the Sessions panel holds every participant */
.ap-sessions{flex-direction:row;flex-wrap:wrap;align-items:center;gap:4px 12px;padding-top:10px;border-top:1px solid var(--oc-border)}
.ap-sessions .ap-people{flex:1 1 14rem;min-width:0}
.ap-sessions .ap-person .ap-small{display:none}
.ap-sessions-more{font-size:12px;color:var(--oc-muted)}
.ap-sessions-more:hover{color:var(--oc-fg)}
.ap-link:focus-visible{box-shadow:0 0 0 2px var(--oc-focus)}
/* Calm roster (rail and board): cards by state, finished and unknown records in the quiet group */
.ap-census-calm{gap:6px}
.ap-census-calm .ap-sub-summary{flex:1 1 auto}
.ap-warn-list{display:flex;flex-direction:column;gap:3px;padding:0}
.ap-warn-list>li{display:flex;flex-wrap:wrap;align-items:baseline;gap:2px 8px}

/* Status section */
/* Work Status is auto-height inside the sidebar: the host owns gutters and scrolling. */
html[data-oc-surface="status"]{scrollbar-gutter:auto}
/* The section sits on a surface the host paints (a card in newer versions), so it adds no background of its own. */
html[data-oc-surface="status"],html[data-oc-surface="status"] body{background:transparent}
/* Sizes follow the host's own Work Status rows. The frame's rem is the host's 14px text step, so
   N px in the host is Nrem/14 here and follows the reader's interface size. */
.ap[data-surface="status"]{--ap-row:calc(26rem/14);--ap-line:calc(18rem/14);--ap-text:calc(13rem/14);--ap-note:calc(11rem/14);--ap-note-line:calc(16rem/14);padding:0;gap:0;font-size:var(--ap-text);line-height:var(--ap-line)}
.ap-status-plan{display:flex;flex-direction:column;min-width:0}
/* The title takes two lines at most beside the position picker. */
.ap-status-head{display:flex;align-items:flex-start;gap:6px;min-width:0}
.ap-status-title{flex:1;min-width:0;margin:calc((var(--ap-row,26px) - var(--ap-line,18px))/2) 0;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;overflow-wrap:anywhere}
.ap-status-pick{flex:none}
/* A 24 x 24 px target (WCAG 2.2 target size). */
.ap-status-pick .oc-sdk-trigger{height:var(--ap-row,26px);min-width:24px;padding:0 4px;font-size:inherit}
/* A wrapped title can put the trigger midway down a short auto-height frame. Keep the
   fixed popup inside that frame even when neither side of the trigger has enough room. */
.ap-status-pick .oc-sdk-popup{top:8px!important;max-height:calc(100vh - 16px)}
.ap[data-surface="status"] .oc-sdk-option-label{font-size:var(--ap-text)}
.ap[data-surface="status"] .oc-sdk-option-hint{font-size:var(--ap-note)}
/* The state word and fraction lead the row; the bar keeps a visible minimum and a long
   translated word wraps inside the row instead of adding one. */
.ap-status-progress{flex-direction:row;align-items:center;gap:8px;min-height:var(--ap-row)}
.ap-status-counts{display:flex;flex:0 1 auto;flex-wrap:wrap;align-items:center;gap:0 8px;min-width:0}
.ap-status-word{min-width:0;color:var(--oc-muted);overflow-wrap:anywhere}
.ap-status-fraction{font-variant-numeric:tabular-nums}
.ap-status-fraction strong{font-weight:inherit}
.ap-status-fraction:not([data-total="0"]){white-space:nowrap}
.ap-status-fraction:not([data-total="0"],[data-all-done]) .ap-muted{color:inherit}
.ap-status-fraction .ap-done-mark{width:12px;height:12px;margin-right:4px;vertical-align:-2px}
.ap-child-progress{min-width:0;overflow-wrap:anywhere;color:var(--oc-muted);font-size:var(--ap-note);line-height:var(--ap-note-line);font-variant-numeric:tabular-nums}
/* The host's meter: a 4px groove, a step of the text colour. */
.ap-status-progress{--ap-groove:color-mix(in srgb,var(--oc-fg) 8%,transparent)}
[data-oc-theme="dark"] .ap-status-progress{--ap-groove:color-mix(in srgb,var(--oc-fg) 14%,transparent)}
.ap-status-progress>.ap-seg{flex:1;min-width:28px;height:5px}
.ap-status-row{display:flex;align-items:baseline;gap:8px;min-width:0}
.ap-status-row .ap-grow{min-width:0;overflow-wrap:anywhere}
.ap-status-activity{padding:calc((var(--ap-row) - var(--ap-line))/2) 0;color:var(--oc-muted);overflow-wrap:anywhere}
.ap-status-activity .ap-link{margin:-3px 0;padding:3px 0;font:inherit;text-decoration-style:solid}
.ap[data-surface="status"] :is(.ap-note,[data-testid="status-stale-time"]){margin:0 0 4px;color:var(--oc-muted);font-size:var(--ap-note);line-height:var(--ap-note-line)}
/* The host's row action: a quiet 18px pill. The clear border above and below makes it a 24px target. */
.ap[data-surface="status"] .oc-sdk-btn[data-size]{height:auto;min-height:24px;padding:1px 6px;border:0 solid transparent;border-width:3px 0;border-radius:9999px;background:var(--oc-hover) padding-box;box-shadow:none;color:var(--oc-muted);font-size:var(--ap-note);line-height:var(--ap-note-line);white-space:normal;text-align:start}
.ap[data-surface="status"] .oc-sdk-btn[data-size]:hover{color:var(--oc-fg)}
.ap[data-surface="status"] [data-testid="stale-banner"]{display:flex;flex-wrap:wrap;align-items:center;gap:0 6px}
@media(pointer:coarse){.ap[data-surface="status"] .oc-sdk-btn[data-size]{min-height:36px;border-width:6px 0}.ap[data-surface="status"] .ap-return-actions .oc-sdk-btn[data-size]{min-height:44px;border-width:10px 0}}
@media(forced-colors:active){.ap-status-progress>.ap-seg{height:6px}.ap[data-surface="status"] :is(.oc-sdk-btn,.ap-return-actions .oc-sdk-btn)[data-size]{border-width:1px}}
/* No plan, no session or setup: a title row, its note and its action. */
.ap[data-surface="status"] .ap-section{gap:0}
.ap[data-surface="status"] .ap-section>p:first-child{margin:calc((var(--ap-row) - var(--ap-line))/2) 0}
/* A notice with its action, like the host's callout. */
.ap[data-surface="status"] .oc-sdk-banner{gap:4px 8px;margin-bottom:4px;padding:6px 8px;border:0}
.ap[data-surface="status"] .oc-sdk-banner-title{font-size:var(--ap-text);line-height:var(--ap-line)}
.ap[data-surface="status"] .oc-sdk-banner-body{font-size:var(--ap-note);line-height:var(--ap-note-line)}
/* Page */
/* Each plan view fills the same detail column. */
.ap[data-surface="page"]{padding:18px 22px 22px;gap:18px;max-width:2400px;margin:0 auto}
.ap-filters{display:flex;flex-wrap:wrap;gap:8px 12px;align-items:flex-end}
.ap-filters>div{min-width:150px;flex:1 1 150px;max-width:260px}
.ap-board{display:grid;grid-template-columns:minmax(0,1fr);gap:18px;align-items:start}
.ap-selection-bar{flex-wrap:wrap;gap:6px}
.ap-selection-row{display:flex;align-items:center;gap:10px;width:100%;min-height:44px;padding:10px 8px;border:0;border-radius:8px;background:transparent;color:inherit;font:inherit;text-align:start;overflow-wrap:anywhere;cursor:pointer}
.ap-selection-row:hover{background:var(--oc-hover)}
.ap-selection-row[aria-pressed="true"],.ap-hit-plan[aria-pressed="true"]{background:var(--oc-hover);box-shadow:inset 0 0 0 2px var(--oc-primary)}
.ap-selection-row:focus-visible{outline:2px solid var(--oc-focus);outline-offset:-2px}
.ap-selection-mark{flex:none;width:18px;height:18px;border:1px solid var(--oc-border);border-radius:4px;text-align:center;line-height:16px}
@media(max-width:819px){.ap-board.ap-selecting>.ap-plan-list>.ap-board-project{display:flex}.ap-board.ap-selecting>.ap-detail{display:none}.ap-selecting .ap-hit-plan{min-height:44px}}
.ap-plan-list{display:flex;flex-direction:column;gap:12px;min-width:0}
.ap-plan-list .oc-sdk-row{min-height:52px}
.ap-detail{min-width:0;padding:16px;border-radius:var(--oc-radius,12px);background:color-mix(in srgb,var(--oc-fg) 3%,transparent)}

/* Board search: labelled form, explicit scope, removable chips, grouped hits. No motion. */
.ap-search-area{display:flex;flex-direction:column;gap:8px;min-width:0}
.ap-search{display:flex;flex-direction:column;gap:6px;min-width:0}
.ap-search-row{display:flex;flex-wrap:wrap;gap:8px 12px;align-items:flex-end;min-width:0}
.ap-search-field{display:flex;flex-direction:column;gap:4px;flex:2 1 280px;min-width:0}
.ap-search-label{font-size:12px;font-weight:600}
.ap-search-help{max-width:72ch}
.ap-search-scope{color:var(--oc-fg)}
.ap-search-chips{display:flex;flex-wrap:wrap;align-items:center;gap:6px 8px;min-width:0}
.ap-chip-list{display:flex;flex-wrap:wrap;gap:6px;min-width:0}
.ap-chip-remove{display:inline-flex;align-items:center;gap:6px;max-width:100%;padding:2px 8px;border:1px solid var(--oc-border);border-radius:999px;background:var(--oc-muted-surface);color:var(--oc-fg);font-size:11.5px;text-align:start;cursor:pointer;overflow-wrap:anywhere}
.ap-chip-remove:hover{border-color:var(--oc-muted)}
[data-available="false"]>.ap-chip-remove{border-style:dashed;color:var(--oc-warning-text,var(--oc-warning))}
.ap-chip-x{font-size:13px;line-height:1;color:var(--oc-muted)}
.ap-search-counts{display:flex;flex-direction:column;gap:2px}
.ap-search-found{font-weight:600;font-variant-numeric:tabular-nums}
.ap-search-coverage{display:flex;flex-direction:column;gap:2px}
.ap-search-actions{padding-top:2px}
.ap-search-blocked{display:flex;flex-direction:column;gap:8px}
.ap-hit-group{display:flex;flex-direction:column;gap:2px;min-width:0;padding-top:8px;border-top:1px solid var(--oc-border)}
.ap-hit-group[data-changed]{opacity:.85}
.ap-hit{display:flex;flex-direction:column;gap:2px;width:100%;min-width:0;padding:5px 6px;border:0;border-radius:6px;background:none;color:var(--oc-fg);text-align:start;cursor:pointer}
.ap-hit:hover{background:var(--oc-muted-surface)}
.ap-hit[aria-current="true"]{background:color-mix(in srgb,var(--oc-primary,var(--oc-info)) 12%,transparent)}
.ap-hit-plan .ap-hit-title{font-weight:600}
.ap-hit-meta,.ap-hit-note,.ap-hit-context{font-size:11.5px;color:var(--oc-muted);overflow-wrap:anywhere}
.ap-hit-note{color:var(--oc-fg)}
.ap-hit-tasks{display:flex;flex-direction:column;padding-left:10px}
.ap-hit-line{display:grid;grid-template-columns:18px minmax(0,1fr);gap:8px;align-items:start;min-width:0}
.ap-hit-line .ap-glyph{margin-top:1px}
.ap-hit-body{display:flex;flex-direction:column;gap:2px;min-width:0}
.ap-hit-head{display:flex;flex-wrap:wrap;align-items:baseline;gap:2px 8px;min-width:0}
.ap-hit-title{overflow-wrap:anywhere;min-width:0}
.ap-hit-id{font-family:var(--oc-font-mono,monospace);font-size:11px;color:var(--oc-muted);overflow-wrap:anywhere}
.ap-hit:focus-visible,.ap-chip-remove:focus-visible,.ap-search :is(button,input):focus-visible,.ap-search .oc-sdk-trigger:focus-visible,.ap-search-area button:focus-visible{outline:2px solid var(--oc-focus);outline-offset:-2px}
/* Board bar: Current / Archived, one search field and Filters; everything else waits in Filters.
   Concrete states (problem, pending edit, chips, outcome, warnings) stay visible below it. */
.ap-board-bar-wrap{display:flex;flex-direction:column;gap:6px;min-width:0}
.ap-board-bar{display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px;min-width:0}
.ap-board-bar>[data-testid="cleanup-modes"]{flex:none;gap:2px}
.ap-board-bar .ap-search{flex:1 1 22rem;min-width:0}
.ap-board-bar .ap-search-row{position:relative;flex-wrap:wrap;align-items:center;gap:6px 10px}
.ap-board-bar .ap-search-field{flex:1 1 13rem;min-width:0}
.ap-filters-owner{flex:none}
.ap-filters-trigger{display:inline-flex;align-items:center;gap:6px;height:32px;padding:0 10px;border:1px solid var(--oc-border);border-radius:calc(var(--oc-radius,9px) - 2px);background:var(--oc-bg);color:var(--oc-fg);font:inherit;font-size:12.5px;white-space:nowrap;cursor:pointer}
.ap-filters-trigger:hover{background:var(--oc-hover)}
.ap-filters-trigger[aria-expanded="true"]{background:var(--oc-selection,var(--oc-hover))}
.ap-filters-trigger:focus-visible{outline:2px solid var(--oc-focus);outline-offset:1px}
.ap-filters-trigger .ap-icon{width:15px;height:15px;color:var(--oc-muted)}
.ap-filters-count{min-width:18px;height:18px;padding:0 5px;border:1px solid var(--oc-border);border-radius:999px;background:var(--oc-muted-surface);font-size:11px;font-weight:600;line-height:16px;text-align:center;font-variant-numeric:tabular-nums}
/* A nonmodal panel under the bar, across its width on a narrow board */
.ap-filters-panel{position:absolute;z-index:30;top:calc(100% + 6px);right:0;width:min(44rem,100%);display:flex;flex-direction:column;gap:10px;padding:12px 14px;border:1px solid var(--oc-border);border-radius:var(--oc-radius,10px);background:var(--oc-elevated,var(--oc-bg));color:var(--oc-elevated-fg,var(--oc-fg));box-shadow:0 12px 32px color-mix(in srgb,var(--oc-fg) 16%,transparent);text-align:start}
.ap-filters-panel[hidden]{display:none}
.ap-filters-head{display:flex;align-items:center;justify-content:space-between;gap:8px}
.ap-filters-h{margin:0;padding:0 2px;font-size:13px;font-weight:600;border-radius:4px}
.ap-filters-h:focus{outline:none}.ap-filters-h:focus-visible{box-shadow:0 0 0 2px var(--oc-focus)}
.ap-filters-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(12rem,100%),1fr));gap:10px 12px;min-width:0}
.ap-filters-grid>[data-testid="filters"]{grid-column:1/-1;display:grid;grid-template-columns:subgrid;gap:inherit}
.ap-filters-panel .ap-filters>div{min-width:0;max-width:none}
.ap-filters-panel .oc-sdk-select,.ap-filters-panel .oc-sdk-trigger{width:100%;min-width:0}
.ap-filters-panel .oc-sdk-popup{max-width:calc(100vw - 16px)}
.ap-filters-panel .ap-search-help,.ap-filters-panel .ap-search-scope{max-width:none}
.ap-filters-foot{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px 12px;padding-top:10px;border-top:1px solid var(--oc-border)}
.ap-filters-foot>.ap-note{flex:1 1 16rem}
.ap-filters-panel :is(button,.oc-sdk-trigger):focus-visible{outline:2px solid var(--oc-focus);outline-offset:-2px}
@media(forced-colors:active){.ap-filters-panel,.ap-filters-trigger{border-color:CanvasText}}
.ap-search-strip{display:flex;flex-direction:column;gap:6px;min-width:0}
/* Plan list: project groups of calm rows (mark, title, done/total, mini bar); Finished folds */
.ap-board-project{gap:2px}
.ap-board-project>.ap-h{padding:0 8px 2px}
.ap-plan-list .oc-sdk-row{min-height:44px;gap:10px}
.ap-plan-list .oc-sdk-row-title{white-space:normal;overflow-wrap:anywhere}
.ap-plan-mark{width:15px;height:15px}
.ap-plan-mark[data-plan="failed"]{color:var(--oc-error)}
.ap-mini-bar{height:6px;margin-top:6px;max-width:20rem}
.ap-fold-toggle{display:inline-flex;align-items:center;gap:6px;width:fit-content;min-height:30px;padding:0 8px;border:0;border-radius:6px;background:none;color:var(--oc-muted);font:inherit;font-size:12.5px;cursor:pointer}
.ap-fold-toggle:hover{background:var(--oc-hover);color:var(--oc-fg)}
.ap-fold-toggle:focus-visible{outline:2px solid var(--oc-focus);outline-offset:-2px}
.ap-fold-toggle .ap-icon{width:14px;height:14px;transform:rotate(-90deg)}
.ap-fold-toggle[aria-expanded="true"] .ap-icon{transform:none}
.ap-board-fold[hidden]{display:none}
@media(forced-colors:active){.ap-fold-toggle{border:1px solid CanvasText}}
/* The list ends where the window does under the page's header, so that a long one never makes the page scroll beside a map that fits. */
@media(min-width:820px){.ap-board{grid-template-columns:minmax(260px,340px) minmax(0,1fr)}.ap-plan-list{position:sticky;top:12px;max-height:calc(100vh - 90px);overflow:auto}}
@media(prefers-reduced-motion:reduce){*,*::before,*::after{animation:none!important;transition:none!important}}
${PHONE_CSS}
/* Surface shell: one menu and one view switch, independent of the Map/List owner. */
.ap-more{position:relative;flex:none}
.ap-more button{color:var(--oc-fg);font:inherit}
.ap-more .ap-actions-btn{display:inline-flex;align-items:center;justify-content:center;min-width:32px;min-height:32px;padding:6px;border:0;border-radius:4px;background:transparent;cursor:pointer}
.ap-more .ap-actions-btn:is(:hover,[aria-expanded="true"]){background:var(--oc-hover)}
.ap-more-popup[hidden]{display:none}
.ap-more-popup{position:absolute;z-index:100;right:0;top:calc(100% + 4px);display:flex;flex-direction:column;width:max-content;min-width:min(220px,calc(100vw - 40px));max-width:min(300px,calc(100vw - 40px));max-height:min(640px,70vh);overflow:auto;padding:6px;background:var(--oc-elevated,var(--oc-bg));border:1px solid var(--oc-border);border-radius:8px;box-shadow:0 8px 24px color-mix(in srgb,var(--oc-fg) 12%,transparent)}
.ap-more-row{border:0;border-radius:4px;background:none;text-align:start;padding:8px 12px;min-height:36px;white-space:normal;cursor:pointer}
/* Pointer hover and pointer-opened focus take the hover fill; only keyboard focus adds the ring */
.ap-more-row:hover,.ap-more-row:focus{background:var(--oc-hover);outline:none}
.ap-more-row:focus-visible{outline:2px solid var(--oc-focus);outline-offset:-2px}
.ap-more-row:disabled{opacity:.55;cursor:default}
.ap-more-row[data-destructive]{color:var(--oc-error-text,var(--oc-error))}
.ap-more-row[aria-checked="true"]::before{content:'✓ ' / '';color:var(--oc-primary-text,var(--oc-primary))}
.ap-more-separator{height:1px;background:var(--oc-border);margin:5px 4px}
.ap-more-popup .ap-note{padding:8px 12px;max-width:28ch}
.ap-library-title{font-size:16px;font-weight:600}
.ap-library-filters,.ap-library-actions,.ap-rail-chooser{display:flex;align-items:center;gap:6px 10px}
.ap-library-filters{flex-wrap:wrap;min-width:0}
.ap-rail-bar{display:grid;grid-template-columns:minmax(0,1fr);gap:2px}
.ap-rail-chooser{flex-wrap:wrap}
/* One line for the name, the state, the linked work and the switch while they fit; else the name has its line and the rest
   the next one. More keeps its corner. What is said about the plan (age, origin, a note) takes whole lines under them. */
.ap-rail-chooser:not([data-switch]){--ap-rail-line:32px;--ap-rail-more:calc(var(--ap-rail-line) + 10px);gap:2px 10px;position:relative;box-sizing:border-box;min-height:var(--ap-rail-line);padding-inline-end:var(--ap-rail-more)}
.ap-rail-chooser>.ap-plan-title-line{line-height:var(--ap-rail-line)}
.ap-rail-chooser:not([data-switch])>.ap-more{position:absolute;inset-inline-end:0;top:0}
.ap-rail-chooser>.ap-picker{flex:0 1 auto;min-width:0}
.ap-rail-chooser>.ap-plan-head,.ap-rail-chooser .ap-plan-status-line{display:contents}
.ap-rail-chooser>.ap-plan-head>:is(.ap-meta,.ap-turn-note){order:4;min-width:0;flex:0 0 calc(100% + var(--ap-rail-more));box-sizing:border-box;margin-inline-end:calc(-1*var(--ap-rail-more))}
.ap-rail-chooser .ap-plan-status-line>.ap-reading-switch{margin-inline-start:0}
.ap-rail-chooser :is(.oc-sdk-select,.oc-sdk-trigger){max-width:100%}
.ap-rail-chooser .oc-sdk-trigger{height:auto;min-height:var(--ap-rail-line,28px);text-align:start}
.ap-library-actions{margin-inline-start:auto}
.ap-library-actions .ap-inbox-toggle{width:auto;min-height:32px;padding:0 8px;border-radius:calc(var(--oc-radius,9px) - 2px);white-space:nowrap}
.ap-library-actions .ap-inbox-toggle:hover{background:var(--oc-hover)}
.ap-plan-list-head{justify-content:space-between;flex-wrap:wrap}
/* Text starts on the project labels' and plan marks' edge */
.ap-plan-list-head .ap-region-h{padding-inline:8px;font-size:13px;font-weight:600;color:var(--oc-fg)}
/* Shell buttons share one text size and the kit's control corner, whatever their kit size */
:is(.ap-plan-top>[data-testid="surface-more"],.ap-plan-list-head,.ap-document-heading,[data-testid="cleanup-modes"]) .oc-sdk-btn[data-size]{font-size:12px;border-radius:calc(var(--oc-radius,9px) - 2px)}
.ap[data-surface="panel"]{gap:10px}
.ap-detail>.ap-plan-head,.ap-detail>.ap-progress-line{margin-block-end:8px}
/* A phone on its side: the map needs the height more than the head does. */
@media (min-width:600px) and (max-height:480px){
  .ap[data-surface="panel"]{gap:6px}
  .ap[data-surface="panel"]>.ap-progress-line{height:22px}
  .ap[data-surface="panel"]>.ap-progress-line .ap-fraction strong{font-size:18px;line-height:20px}
}
.ap-plan-top>[data-testid="surface-more"]{gap:2px;flex-wrap:wrap;justify-content:flex-end;max-width:100%;margin-inline-start:auto}
.ap-plan-top>[data-testid="surface-more"] button:focus-visible{outline:2px solid var(--oc-focus);outline-offset:-2px}
.ap-plan-top .ap-plan-title{font-size:16px;line-height:1.3}
/* One segmented control, drawn like the kit's tracked tabs: a faint track, the chosen view raised */
.ap-surface-view-switch .oc-sdk-btn[data-size]{position:relative;white-space:nowrap;min-height:28px;height:auto;border-radius:calc(var(--oc-radius,9px) - 2px);color:var(--oc-muted);font-size:12px}
.ap-surface-view-switch .oc-sdk-btn:hover{color:var(--oc-fg)}
.ap-surface-view-switch .oc-sdk-btn[aria-pressed="true"]{background:var(--oc-sdk-raised-bg,var(--oc-bg));border-color:var(--oc-border);box-shadow:var(--oc-sdk-raised-lift,none);color:var(--oc-fg);font-weight:600}
.ap[data-surface="panel"] .ap-surface-view-switch:not(.ap-reading-switch){width:100%}
.ap-reading-switch{order:3;flex:none;flex-wrap:nowrap;margin-inline-start:auto;padding:1px}
.ap-plan-top .ap-reading-switch{margin-inline-start:0}
.ap-reading-switch .oc-sdk-btn[data-size]{min-height:22px;padding-block:0;padding-inline:8px;font-size:11.5px}
/* Share spare rail width, but wrap whole buttons before squeezing any label. */
.ap[data-surface="panel"] .ap-surface-view-switch>span{flex:1 0 auto}
.ap[data-surface="panel"] .ap-surface-view-switch .oc-sdk-btn{width:100%;padding-inline:4px}
.ap[data-surface="panel"] .ap-map-toolbar{flex-wrap:wrap}
.ap[data-surface="panel"] .ap-map-toolbar>.ap-surface-view-switch{flex-basis:100%}
/* Reuse the wide Map toolbar on a landscape touch rail with a footer. Keep controls in
   their existing order and let them wrap when labels or safe areas take the spare width. */
@media (orientation:landscape){
  @container ap-map (min-width:620px){
    .ap[data-surface="panel"]:has(>.ap-rail-footer) .ap-map[data-pointer="coarse"] .ap-map-toolbar{display:flex;padding-block:2px}
    .ap[data-surface="panel"]:has(>.ap-rail-footer) .ap-map[data-pointer="coarse"] .ap-map-toolbar>.ap-surface-view-switch{width:max-content;max-width:100%;flex:1 0 auto}
  }
}
.ap-quiet-check{display:inline-flex;align-items:center;gap:5px;min-height:32px;font-size:12px;color:var(--oc-fg);cursor:pointer}
.ap-quiet-check:has(:focus-visible){outline:2px solid var(--oc-focus);outline-offset:2px;border-radius:4px}
.ap-quiet-track{display:flex;align-items:center;flex:none;width:26px;height:15px;border:1px solid var(--oc-border);border-radius:999px;padding:2px;color:var(--oc-muted)}
.ap-quiet-track::before{content:'';width:9px;height:9px;border:1px solid currentColor;border-radius:50%;background:currentColor}
.ap-quiet-check input:checked+.ap-quiet-track{justify-content:flex-end;color:var(--oc-primary);border-color:currentColor}
.ap-document-heading{display:flex;align-items:center;flex-wrap:wrap;gap:6px 8px}
.ap-document-heading .ap-doc-title{flex:1 1 6rem;min-width:0;overflow-wrap:anywhere;font-size:13px}
/* Find (document-find.ts): the open field shares the line when it fits and wraps below otherwise;
   the saved name then shortens visually and keeps its full text for assistive technology. */
.ap-document-heading[data-find-open] .ap-doc-title{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;overflow-wrap:normal}
.ap-find-toggle,.ap-find-step{display:inline-grid;place-items:center;flex:none;width:28px;height:28px;padding:0;border:1px solid transparent;border-radius:calc(var(--oc-radius,9px) - 2px);background:none;color:var(--oc-muted);cursor:pointer}
.ap-find-toggle svg,.ap-find-step svg{width:15px;height:15px}
.ap-find-toggle:hover,.ap-find-step:hover:not(:disabled){background:var(--oc-hover);color:var(--oc-fg)}
.ap-find-toggle[aria-expanded="true"]{background:var(--oc-hover);border-color:var(--oc-border);color:var(--oc-fg)}
.ap-find-step:disabled{opacity:.45;cursor:default}
:is(.ap-find-toggle,.ap-find-step):focus-visible{outline:2px solid var(--oc-focus);outline-offset:1px}
.ap-find{display:flex;align-items:center;gap:4px;flex:1 1 15rem;min-width:0;max-width:24rem}
.ap-find[hidden]{display:none}
.ap-find .ap-find-input{flex:1 1 6rem;width:auto;min-width:0;height:28px;padding-block:0;font-size:12px}
.ap-find-count{flex:none;min-width:3.2em;font-size:11.5px;color:var(--oc-muted);font-variant-numeric:tabular-nums;text-align:center;white-space:nowrap}
.ap-find-count[data-state="none"]{color:var(--oc-warning-text,var(--oc-warning))}
.ap-document-view [data-testid=document-text]{position:relative}
::highlight(ap-find){background-color:color-mix(in srgb,var(--oc-warning) 32%,transparent);color:inherit}
::highlight(ap-find-active){background-color:var(--oc-primary);color:var(--oc-primary-fg,var(--oc-bg))}
.ap-find-layer{position:absolute;top:0;left:0;width:0;height:0;pointer-events:none;user-select:none}
.ap-find-layer>span{position:absolute;border-radius:2px;background:color-mix(in srgb,var(--oc-warning) 32%,transparent)}
.ap-find-layer>span[data-active]{background:color-mix(in srgb,var(--oc-primary) 40%,transparent);box-shadow:inset 0 -2px var(--oc-primary)}
@media(pointer:coarse){html:not([data-device-pointer="fine"]) :is(.ap-find-toggle,.ap-find-step){width:44px;height:44px}}
html[data-device-pointer="coarse"] :is(.ap-find-toggle,.ap-find-step){width:44px;height:44px}
@media(forced-colors:active){::highlight(ap-find){background-color:Mark;color:MarkText}::highlight(ap-find-active){background-color:Highlight;color:HighlightText}.ap-find-toggle[aria-expanded="true"]{border-color:Highlight}.ap-find-layer>span{outline:1px solid Mark}.ap-find-layer>span[data-active]{outline:2px solid Highlight}}
.ap-document-view,.ap-document-view>.ap-doc,.ap-document-view .ap-doc-body{display:flex;flex:1 1 auto;min-height:0;min-width:0;flex-direction:column;gap:6px}
.ap-document-view .ap-doc-facts{display:flex;gap:2px 10px;flex-wrap:wrap;margin:0}
.ap-document-view .ap-doc-facts>*+*::before{content:'·';margin-inline-end:6px}
.ap-document-view [data-testid=document-text]{max-height:none;min-height:min(9rem,45dvh);flex:1 1 0;overscroll-behavior:contain}
.ap-doc-table{overflow-x:auto;max-width:100%}
.ap-doc-table:focus-visible{outline:2px solid var(--oc-focus);outline-offset:-2px}
.ap-doc-table table{border-collapse:collapse}
.ap-doc-table :is(th,td){min-width:min(8rem,50vw)}
.ap:is([data-surface="panel"][data-reading-mode="document"],[data-surface="page"]:has(.ap-document-view)){min-block-size:100dvh;block-size:calc(100dvh - var(--ap-keyboard-height,0px))}
.ap[data-surface="page"]:has(.ap-document-view)>.ap-board{flex:1 1 auto;min-height:0}
/* That board may be shorter than the plan list, which must stay inside it so nothing after the
   board (the incomplete-counts note) is drawn over the list: beside the document the list
   scrolls within the row; narrow Select hides the document, so the page flows normally there */
@media(min-width:820px){.ap[data-surface="page"]:has(.ap-document-view)>.ap-board{grid-template-rows:minmax(0,1fr)}.ap[data-surface="page"]:has(.ap-document-view)>.ap-board>.ap-plan-list{max-height:100%}}
@media(max-width:819px){.ap[data-surface="page"]:has(>.ap-board.ap-selecting){min-block-size:0;block-size:auto}.ap[data-surface="page"]>.ap-board.ap-selecting{flex:none;grid-template-rows:none}}
.ap-detail:has(.ap-document-view){display:flex;flex-direction:column;align-self:stretch;min-height:0;gap:6px}
/* These two hold everywhere and matter only where a document bounds the height. Asking :has() here, with a subject
   that names nothing, made every text change restyle the whole frame (stylesheet-has-rules.test.ts). */
.ap-detail>:not(.ap-document-view){flex-shrink:0}
.ap>:not(.ap-board,.ap-document-view){flex-shrink:0}
/* Back and the panel's name share a line; the name is the main heading of what is open. */
.ap-surface-panel{display:grid;grid-template-columns:auto minmax(0,1fr);align-items:center;gap:14px 6px}
.ap-surface-panel>.ap-h{margin:0;text-transform:none;letter-spacing:0;font-size:16px;color:var(--oc-fg)}
.ap-surface-panel>.ap-h~*{grid-column:1/-1;min-width:0}
/* Above such a panel the plan's title only says where one is. */
:is(.ap-plan-head,.ap-rail-chooser)[data-context] :is(.ap-plan-title,.ap-plan-picker .oc-sdk-trigger){color:var(--oc-muted);font-weight:500}
.ap-surface-view-switch{display:flex;flex-wrap:wrap;gap:2px;align-items:center;width:fit-content;max-width:100%;padding:2px;border-radius:var(--oc-radius,9px);background:color-mix(in srgb,var(--oc-fg) 4%,transparent)}
.ap-detail>.ap-surface-view-switch{margin-block-end:6px}
.ap-surface-view-switch button:focus-visible,.ap-more .ap-actions-btn:focus-visible{outline:2px solid var(--oc-focus);outline-offset:2px}
.ap-history-dot{display:block;width:6px;height:6px;border-radius:50%;background:var(--oc-primary);position:absolute;right:3px;top:3px}
/* List's one filter sits after the last view segment; it is a toggle, not a view. The switch asks for 270px so the toggle shares its row only where every view label stays on one line, and drops to its own line below that. */
.ap-view-row{display:flex;flex-wrap:wrap;align-items:center;gap:4px;min-width:0;max-width:100%}
/* As wide as in the map's toolbar, so that a choice stays in its place from view to view and while the map loads. */
.ap[data-surface] .ap-view-row>.ap-surface-view-switch{flex:0 1 auto;width:auto;min-width:0}
.ap[data-surface="panel"]>.ap-surface-view-switch:not(.ap-reading-switch),.ap[data-surface="panel"] .ap-map>.ap-surface-view-switch:not(.ap-reading-switch){width:fit-content}
.ap[data-surface="page"] .ap-detail [data-testid="plan-view"] .oc-sdk-btn[data-size]{padding-inline:6px}
.ap-detail>.ap-view-row{margin-block-end:6px}
.ap-view-filter{flex:none;margin-inline-start:auto;display:inline-flex;align-items:center;justify-content:center;width:32px;height:32px;padding:0;border:1px solid transparent;border-radius:calc(var(--oc-radius,9px) - 2px);background:transparent;color:var(--oc-muted);cursor:pointer}
.ap-view-filter .ap-icon{width:16px;height:16px}
.ap-view-filter:hover{background:var(--oc-hover);color:var(--oc-fg)}
.ap-view-filter[aria-pressed="true"],.ap-activity-button[aria-pressed="true"]{border-color:color-mix(in srgb,var(--oc-primary) 55%,transparent);background:color-mix(in srgb,var(--oc-primary) 14%,transparent);color:var(--oc-primary-text,var(--oc-fg))}
.ap-view-filter:focus-visible{outline:2px solid var(--oc-focus);outline-offset:2px}
.ap-board-picker{display:none}
/* The shell supplies the plan header, counts and single view switch. The map owner retains
   its region label and unavailable/error states; its controls are simplified separately. */
.ap-map-host .ap-map[data-tasks]:not([data-tasks="0"]) .ap-map-top,
.ap-map-host .ap-map-summary{display:none}
@media(min-width:820px){.ap-board{grid-template-columns:minmax(260px,300px) minmax(0,1fr)}}
@media(max-width:819px){.ap-board-picker{display:block}.ap-board>.ap-plan-list>.ap-board-project{display:none}.ap-board:has(.ap-document-view){grid-template-rows:auto minmax(0,1fr)}}
@media(max-width:500px){.ap-board-bar .ap-search-field,.ap-library-title{flex-basis:100%}.ap-library-actions{gap:2px}.ap-more-popup{max-width:min(232px,calc(100vw - 40px))}}
@media(max-width:320px){.ap-library-actions{justify-content:flex-end;flex:1 1 auto}.ap-board-bar .ap-search-row{gap:4px}.ap-filters-trigger{padding-inline:6px}}
@media(pointer:coarse){.ap-more-row,.ap-more .ap-actions-btn,.ap-quiet-check,.ap-library-actions .ap-inbox-toggle,.ap-surface-view-switch .oc-sdk-btn,.ap-view-filter,.ap-plan-top>[data-testid="surface-more"] .oc-sdk-btn{min-height:44px;min-width:44px}}
[data-device-pointer="coarse"] :is(.ap-more-row,.ap-more .ap-actions-btn,.ap-quiet-check,.ap-library-actions .ap-inbox-toggle,.ap-surface-view-switch .oc-sdk-btn,.ap-view-filter,.ap-plan-top>[data-testid="surface-more"] .oc-sdk-btn){min-height:44px;min-width:44px}
@media(forced-colors:active){
:root[data-oc-theme] .oc-sdk-btn:is(:disabled,[aria-disabled="true"]){color:GrayText;opacity:1}
.ap-more-popup,.ap-more .ap-actions-btn,.ap-surface-view-switch .oc-sdk-btn,.ap-view-filter{border:1px solid ButtonText}
.ap-view-filter[aria-pressed="true"],.ap-activity-button[aria-pressed="true"]{border-color:Highlight;outline:1px solid Highlight;outline-offset:-2px;forced-color-adjust:none;background:Canvas;color:Highlight}
.ap-view-filter:focus-visible{outline:2px solid Highlight;outline-offset:2px}
.ap-surface-view-switch .oc-sdk-btn[aria-pressed="true"],.ap-more-row[aria-checked="true"]{border-color:Highlight;outline:1px solid Highlight;outline-offset:-2px}
.ap-more-row:focus,.ap-more .ap-actions-btn:focus-visible,.ap-surface-view-switch button:focus-visible,.ap-doc-table:focus-visible,.ap-plan-top>[data-testid="surface-more"] button:focus-visible{outline:2px solid Highlight;outline-offset:2px}
.ap-history-dot{forced-color-adjust:none;background:Highlight}
.ap-quiet-track{border-color:ButtonText}
.ap-quiet-check input:checked+.ap-quiet-track{border-color:Highlight;color:Highlight}
.ap-quiet-check:has(:focus-visible){outline-color:Highlight}
/* Fills vanish here: keep the field edges and the chosen plan visible */
.ap .oc-sdk-input{outline:1px solid CanvasText;outline-offset:-1px}
.ap .oc-sdk-input:focus{outline:2px solid Highlight;outline-offset:-2px}
.ap-plan-list .oc-sdk-row[aria-selected="true"],.ap-selection-row[aria-pressed="true"],.ap-hit-plan[aria-pressed="true"]{outline:2px solid Highlight;outline-offset:-2px}
}`;
