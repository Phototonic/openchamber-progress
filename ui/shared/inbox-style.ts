// Needs you inbox styles, appended after style.ts (owned by the phone layout lane). Colours come
// only from host tokens. Coarse pointers get 44px targets from the shared device hook or the
// pointer media query; nothing here depends on hover.
export const INBOX_CSS = `
.ap-inbox.ap-inbox-compact{padding:8px 10px;background:transparent;gap:4px}
.ap-inbox-compact[hidden],.ap-inbox-compact [hidden]{display:none!important}
.ap-inbox-toggle{display:flex;align-items:center;gap:8px;min-height:28px;width:100%;border:0;background:none;padding:0;color:var(--oc-fg);font:inherit;text-align:start;cursor:pointer}
.ap-inbox-toggle:before{content:"›";font-size:16px;color:var(--oc-muted)}
.ap-inbox-toggle[aria-expanded="true"]:before{transform:rotate(90deg)}
.ap-inbox-toggle:focus-visible{outline:2px solid var(--oc-focus,var(--oc-info));outline-offset:2px;border-radius:4px}
.ap-inbox-content{display:flex;flex-direction:column;gap:6px;min-width:0}
.ap-inbox-compact .ap-inbox-list{display:flex;gap:0;align-items:stretch}
.ap-inbox-compact .ap-inbox-row{border:0;border-radius:8px;background:transparent;margin-inline:-8px;padding:0 8px}
.ap-inbox-compact .ap-inbox-open{display:flex;flex-direction:row;align-items:baseline;gap:8px;width:100%;min-height:28px;padding:4px 0}
.ap-inbox-compact .ap-inbox-task{font-size:12.5px;font-weight:500;flex:1}
.ap-inbox-compact .ap-inbox-plan{max-width:42%;text-align:end}
.ap-inbox-line-meta{display:inline-flex;gap:6px;align-items:baseline;flex:none;font-size:11.5px;color:var(--oc-muted)}
.ap-inbox-line-meta .ap-inbox-cat{align-self:baseline;font-size:inherit;background:none;padding:0}
@media(max-width:480px){.ap-inbox-compact .ap-inbox-open{flex-wrap:wrap}.ap-inbox-compact .ap-inbox-task{flex-basis:55%}.ap-inbox-line-meta{flex:0 1 auto;flex-wrap:wrap;justify-content:flex-end;min-width:0;max-width:100%;margin-inline-start:auto}.ap-inbox-compact .ap-inbox-plan{max-width:none;text-align:start}}
.ap-inbox-compact .ap-inbox-facts{padding:6px 8px 10px;border-inline-start:2px solid var(--oc-border);margin-bottom:6px;font-size:12px}
.ap-inbox-compact .ap-inbox-facts .ap-inbox-plan{max-width:none;text-align:start}
.ap-inbox-quote{margin:0;white-space:pre-wrap;overflow-wrap:anywhere}
.ap-inbox-actions{flex-wrap:wrap;gap:6px}
.ap-inbox-scopes [aria-pressed="true"]{background:var(--oc-hover);color:var(--oc-fg);font-weight:600}
.ap-inbox-hidden-row{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:12px;overflow-wrap:anywhere}
.ap-reply{display:flex;flex-direction:column;gap:4px;box-sizing:border-box;width:100%;max-width:640px;min-width:0;margin-block:4px 2px;padding:7px 6px 6px 10px;border:1px solid var(--oc-border);border-radius:var(--oc-radius,10px);background:var(--oc-bg)}
.ap-reply:has(.ap-reply-field:focus){outline:2px solid var(--oc-focus,var(--oc-info));outline-offset:-1px}
.ap-reply-field{--lines:6;display:block;box-sizing:border-box;width:100%;min-height:1.45em;max-height:calc(var(--lines) * 1.45em);margin:0;padding:0;border:0;outline:0;resize:none;overflow-y:auto;overscroll-behavior:contain;field-sizing:content;background:transparent;color:var(--oc-fg);font:inherit;font-size:12.5px;line-height:1.45;overflow-wrap:anywhere}
.ap-reply-field::placeholder{color:var(--oc-muted);opacity:1}
.ap-reply-foot{display:flex;flex-wrap:wrap;align-items:center;justify-content:flex-end;gap:4px 8px;min-width:0}
.ap-reply-line{flex:1 1 11rem;min-width:0;margin:0;overflow-wrap:anywhere}
.ap-reply button[aria-disabled="true"]{opacity:.55;cursor:default}
.ap-reply-mark{color:var(--oc-warning-text,var(--oc-warning))}
/* In the side panel's sheet the box stays at the edge while a long request scrolls behind it, where the sheet has room for both.
   It stands in the sheet's lower padding (8px). The few pixels left under it are painted, no more than its own margin, so Hide stays whole. */
@media(min-height:560px){.ap-footer-sheet .ap-reply{position:sticky;bottom:-6px;z-index:1;margin-bottom:6px;box-shadow:0 -14px 12px -4px var(--oc-elevated,var(--oc-bg)),0 6px 0 0 var(--oc-elevated,var(--oc-bg))}.ap-footer-sheet .ap-inbox-row:has(.ap-reply):hover{background:transparent}}
@media(pointer:coarse){html:not([data-device-pointer="fine"]) .ap-reply-field{--lines:3;font-size:16px}}
[data-device-pointer="coarse"] .ap-reply-field{--lines:3;font-size:16px}
@media(forced-colors:active){.ap-reply{border-color:CanvasText}.ap-reply:has(.ap-reply-field:focus){outline-color:Highlight}}
@media(pointer:coarse){.ap-inbox-compact :is(.ap-inbox-toggle,.ap-inbox-open,button){min-height:44px}}
[data-device-pointer="coarse"] .ap-inbox-compact :is(.ap-inbox-toggle,.ap-inbox-open,button){min-height:44px}
.ap-inbox{display:flex;flex-direction:column;gap:8px;min-width:0;padding:12px;border:1px solid var(--oc-border);border-radius:var(--oc-radius,10px);background:color-mix(in srgb,var(--oc-warning) 4%,var(--oc-bg))}
.ap-inbox[data-availability]:not([data-availability="ready"]){background:transparent;padding:10px 12px}
.ap-inbox-head{display:flex;align-items:center;gap:8px;min-width:0}
.ap-inbox-count{display:inline-flex;align-items:center;justify-content:center;min-width:22px;height:20px;padding:0 7px;border-radius:999px;font-size:12px;font-weight:600;font-variant-numeric:tabular-nums;background:color-mix(in srgb,var(--oc-fg) 8%,transparent);color:var(--oc-muted)}
.ap-inbox-count[data-tone="attention"]{background:color-mix(in srgb,var(--oc-warning) 22%,transparent);color:var(--oc-warning-text,var(--oc-fg))}
.ap-inbox-scope{flex:none}
.ap-inbox-notes{display:flex;flex-direction:column;gap:4px}
.ap-inbox-empty{font-size:12.5px;color:var(--oc-fg)}
.ap-inbox-empty[data-complete="false"]{color:var(--oc-muted)}
.ap-inbox-list{display:flex;flex-direction:column;gap:2px;min-width:0}
.ap-inbox-row{display:flex;flex-direction:column;gap:4px;min-width:0;padding:8px 10px;border-radius:8px;border-left:3px solid color-mix(in srgb,var(--oc-warning) 55%,transparent);background:var(--oc-bg);cursor:pointer}
.ap-inbox-row[data-group="also-blocked"]{border-left-color:var(--oc-border)}
.ap-inbox-row:hover{background:var(--oc-hover)}
.ap-inbox-open{display:flex;flex-direction:column;align-items:flex-start;gap:1px;min-width:0;max-width:100%;padding:2px 0;border:0;background:none;color:var(--oc-fg);text-align:start;cursor:pointer;font:inherit}
.ap-inbox-open:focus-visible{outline:2px solid var(--oc-focus,var(--oc-info));outline-offset:2px;border-radius:4px}
.ap-inbox-task{font-weight:600;line-height:1.35;overflow-wrap:anywhere}
.ap-inbox-open:hover .ap-inbox-task{text-decoration:underline;text-underline-offset:2px}
.ap-inbox-plan{font-size:11.5px;color:var(--oc-muted);overflow-wrap:anywhere}
.ap-inbox-facts{display:flex;flex-direction:column;gap:4px;min-width:0;cursor:auto}
.ap-inbox-cat{align-self:center;margin:0}
.ap-inbox-cat:is([data-category="absent"],[data-category="invalid"],[data-category="unknown"],[data-category="unclassified"]){background:color-mix(in srgb,var(--oc-fg) 7%,transparent);color:var(--oc-muted)}
.ap-inbox-wait{font-variant-numeric:tabular-nums}
.ap-inbox-wait .ap-elapsed{color:var(--oc-fg);font-size:inherit;white-space:normal}
@media(pointer:coarse){.ap-inbox-open{min-height:44px}}
[data-device-pointer="coarse"] .ap-inbox-open{min-height:44px}
@media(min-width:760px){.ap-inbox-list{display:grid;grid-template-columns:repeat(auto-fill,minmax(320px,1fr));gap:8px;align-items:start}}
.ap-inbox-group{margin:4px 0 0;font-size:11.5px;font-weight:600}
.ap-inbox-compact .ap-inbox-seen{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:0 10px;align-items:center;padding:4px 8px;cursor:auto}
.ap-inbox-compact .ap-inbox-seen:hover{background:transparent}
.ap-inbox-seen .ap-inbox-task{font-size:12.5px;font-weight:500}
.ap-inbox-seen-meta{grid-column:1;min-width:0;font-size:11.5px;color:var(--oc-muted);overflow-wrap:anywhere}
.ap-inbox-seen-ask{color:var(--oc-warning-text,var(--oc-warning))}
.ap-inbox-seen>.ap-sub-open{grid-column:2;grid-row:1/span 2;white-space:nowrap}
.ap-inbox-seen>.ap-wf-refused{grid-column:1/-1}
@media(max-width:480px){.ap-inbox{padding:10px}.ap-inbox-row{padding:8px}}
@media(forced-colors:active){.ap-inbox,.ap-inbox-row{border-color:CanvasText}.ap-inbox-count{forced-color-adjust:none;background:CanvasText;color:Canvas}}
`;
