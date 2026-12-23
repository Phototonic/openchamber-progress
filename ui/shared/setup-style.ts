// Setup-only presentation (docs/ui/setup.md Screens). Uses the shared tokens; injected once per frame.
export const SETUP_CSS = `
[data-testid="surface-panel-setup"]{align-self:center;inline-size:min(100%,640px);box-sizing:border-box;display:grid;grid-template-columns:auto minmax(0,1fr);align-items:center;gap:4px 6px;margin-block:8px 24px;padding:14px 22px 20px;border:1px solid var(--oc-border);border-radius:14px;background:var(--oc-elevated,var(--oc-bg))}
[data-testid="surface-panel-setup"]>.ap-h{margin:0;font-size:13px;color:var(--oc-muted)}
[data-testid="surface-panel-setup"]>.ap-setup{grid-column:1/-1;margin-block-start:10px}
.ap-setup{gap:16px;font-size:13px;line-height:1.5}
.ap-setup>*{max-inline-size:100%}
.ap-setup .ap-note{font-size:12.5px;line-height:1.5}
.ap-setup .ap-setup-card{gap:14px;padding:0;background:none;border-radius:0}
.ap-setup .ap-row{gap:8px}
.ap-setup-hero{display:flex;align-items:center;gap:14px;min-width:0}
.ap-setup-words{display:flex;flex-direction:column;gap:3px;min-width:0;overflow-wrap:anywhere}
.ap-setup-hero .ap-setup-title{margin:0;font-size:18px;font-weight:650;line-height:1.3;letter-spacing:-.01em}
.ap-setup-hero .ap-setup-title:focus{outline:none;box-shadow:0 0 0 2px var(--oc-focus);border-radius:4px}
.ap-setup-lead{color:var(--oc-muted);font-size:13px;line-height:1.5}
.ap-setup-badge{--tint:var(--oc-primary);display:grid;place-items:center;flex:none;inline-size:44px;block-size:44px;border-radius:12px;color:var(--tint);background:color-mix(in srgb,var(--tint) 13%,transparent)}
.ap-setup-hero[data-tone="success"] .ap-setup-badge{--tint:var(--oc-success)}
.ap-setup-hero[data-tone="warning"] .ap-setup-badge{--tint:var(--oc-warning)}
.ap-setup-hero[data-tone="quiet"] .ap-setup-badge{--tint:var(--oc-muted)}
.ap-setup-badge :is(.ap-icon,.ap-mark){inline-size:22px;block-size:22px;margin:0;color:inherit}
.ap-setup-badge .ap-mark .ap-mark-cut{stroke:var(--oc-elevated,var(--oc-bg))}
.ap-setup-adds,.ap-setup-groups{list-style:none;margin:0;padding:0}
.ap-setup-adds{border:1px solid var(--oc-border);border-radius:12px;overflow:hidden}
.ap-setup-adds>li{display:flex;gap:12px;padding:12px 14px}
.ap-setup-adds>li+li{border-top:1px solid var(--oc-border)}
.ap-setup-adds .ap-icon{inline-size:18px;block-size:18px;margin-block-start:1px;color:var(--oc-primary)}
.ap-setup-adds>li>div{min-width:0;overflow-wrap:anywhere}
.ap-setup-add-title{font-weight:600}
.ap-setup-status{display:flex;flex-direction:column;align-items:flex-start;gap:4px;padding:14px;border:1px solid var(--oc-border);border-radius:12px}
.ap-setup-status>.ap-row{margin-block-start:8px}
.ap-setup-status>.ap-row:first-child{margin-block-start:0}
.ap-setup-status>.ap-setup-recording{color:var(--oc-fg);font-size:14px;font-weight:600}
.ap-setup-status:is(.ap-setup-start,.ap-setup-plain){gap:8px;padding:0;border:0;border-radius:0}
.ap-setup-start>.ap-row{margin:0}
.ap-setup .oc-sdk-btn[data-variant="default"]{min-block-size:34px;padding-inline:16px;font-size:13px}
.ap-setup-recording{color:var(--oc-muted);font-size:12.5px}
.ap-setup-groups{display:flex;flex-direction:column;counter-reset:step}
.ap-setup-groups>li{position:relative;display:flex;gap:12px;padding-block:0 14px;min-width:0;counter-increment:step}
.ap-setup-groups>li:last-child{padding-block-end:0}
.ap-setup-groups>li:not(:last-child)::before{content:"";position:absolute;inset-block:24px 2px;inset-inline-start:10.5px;inline-size:1px;background:var(--oc-border)}
.ap-setup-group-sign{display:grid;place-items:center;flex:none;inline-size:22px;block-size:22px}
.ap-setup-group-sign:empty{border:1px solid var(--oc-border);border-radius:50%;box-sizing:border-box;color:var(--oc-muted);font-size:11.5px;font-weight:600;font-variant-numeric:tabular-nums}
.ap-setup-group-sign:empty::before{content:counter(step)}
.ap-setup-group-sign .ap-mark{inline-size:20px;block-size:20px;margin:0}
.ap-setup-group-sign .ap-mark .ap-mark-cut{stroke:var(--oc-elevated,var(--oc-bg))}
.ap-setup-group-words{display:flex;flex-direction:column;min-width:0;padding-block-start:1px;overflow-wrap:anywhere}
.ap-setup-groups>li[data-state="pending"] .ap-setup-group-sign:not(:empty)~.ap-setup-group-words{color:var(--oc-muted)}
.ap-setup-groups>li[aria-current="step"] .ap-setup-group-name{font-weight:600}
.ap-setup-group-folder{color:var(--oc-muted);font-family:var(--oc-mono);font-size:11.5px}
.ap-fresh-group-state{color:var(--oc-muted);font-size:12px}
.ap-setup [data-testid="setup-ack"]{padding:12px 14px;border:1px solid var(--oc-border);border-radius:12px}
.ap-setup-next{display:flex;flex-direction:column;gap:4px;padding:14px;border-radius:12px;background:color-mix(in srgb,var(--oc-primary) 7%,transparent)}
.ap-migration-step{overflow-wrap:anywhere}
.ap-migration .ap-facts{margin-top:0}
.ap-migration .ap-facts dd{overflow-wrap:anywhere}
.ap-migration-failure{display:flex;flex-direction:column;gap:3px;padding:10px 12px;border-radius:10px;background:color-mix(in srgb,var(--oc-warning) 10%,transparent)}
.ap-setup .ap-doc-warn{font-size:12.5px}
.ap-migration-where{overflow-wrap:anywhere;font-weight:600}
.ap-migration-code{font-family:var(--oc-mono);font-size:11px;white-space:nowrap}
.ap-migration-confirm{display:flex;flex-direction:column;gap:8px;padding:12px 14px;border:1px solid var(--oc-border);border-radius:12px;background:var(--oc-bg)}
.ap-migration-confirm .ap-setup-title{font-size:13px;margin:0}
.ap-migration .oc-sdk-banner{min-width:0}
.ap-fresh-plan{display:flex;flex-direction:column;gap:2px}
.ap-fresh-steps{list-style:decimal;margin:4px 0;padding-left:1.6em;font-size:12px;line-height:1.55;overflow-wrap:anywhere}
.ap-fresh-steps li{padding:3px 0 3px 4px}
.ap-fresh-steps li::marker{color:var(--oc-muted)}
.ap-setup-details{min-width:0;font-size:12px}
.ap-setup-details>summary{cursor:pointer;color:var(--oc-muted);padding:6px 0;overflow-wrap:anywhere}
.ap-setup-details>summary:hover{color:var(--oc-fg)}
.ap-setup-details>summary:focus-visible{outline:2px solid var(--oc-focus);outline-offset:2px}
.ap-setup-details[open]{display:flex;flex-direction:column;gap:8px}
.ap-setup-status-details{border-top:1px solid var(--oc-border);padding-block-start:6px}
.ap-setup-status-details>:not(summary){max-inline-size:72ch;overflow-wrap:anywhere}
.ap-setup-status-details[open]>p+p,.ap-setup-status-details[open]>p+.ap-setup-disclose{margin-block-start:6px}
@media(pointer:coarse){html:not([data-device-pointer="fine"]) .ap-setup-details>summary{padding-block:13px}}
.ap-setup .ap-setup-guidance{font-size:13px;max-inline-size:66ch}
.ap-setup-guide-link{display:inline-flex;align-items:center;align-self:flex-start;min-block-size:24px;font-size:12px;text-align:start}
@media(pointer:coarse){html:not([data-device-pointer="fine"]) .ap-setup-guide-link{min-block-size:44px}}
.ap-setup-folder-default{overflow-wrap:anywhere;margin-block-start:4px}
[data-testid="setup-folder-hint"]:not(:empty){margin-block-start:6px}
.ap-fresh-facts dd{overflow-wrap:anywhere}
.ap-storage{display:flex;flex-direction:column;align-items:flex-start;gap:8px;min-width:0;border-top:1px solid var(--oc-border);padding-top:14px}
.ap-storage>*{max-inline-size:min(66ch,100%);overflow-wrap:anywhere}
.ap-storage>.ap-cleanup-confirm,.ap-storage-backups{align-self:stretch}
.ap-storage-words{display:flex;flex-direction:column;gap:6px;font-size:13px}
.ap-storage-sub{font-size:13px;font-weight:600;margin:6px 0 0}
.ap-storage-backups{list-style:none;margin:0;padding:0}
.ap-storage-backups li{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:4px 12px;padding:6px 0;font-size:13px}
.ap-storage-backups li+li{border-top:1px solid var(--oc-border)}
.ap-storage [tabindex="-1"]:focus-visible{outline:2px solid var(--oc-focus);outline-offset:2px}
@media(max-width:480px){
[data-testid="surface-panel-setup"]{margin-block:0;padding:4px 0 12px;border:0;border-radius:0;background:none}
.ap-setup-hero{align-items:flex-start;gap:12px}
.ap-setup-hero .ap-setup-title{font-size:16px}
.ap-setup-badge{inline-size:36px;block-size:36px;border-radius:10px}
.ap-setup-badge :is(.ap-icon,.ap-mark){inline-size:19px;block-size:19px}
.ap-setup-badge .ap-mark .ap-mark-cut,.ap-setup-group-sign .ap-mark .ap-mark-cut{stroke:var(--oc-bg)}
}
@media(forced-colors:active){.ap-setup-badge{border:1px solid CanvasText}.ap-setup-next,.ap-migration-failure{border:1px solid CanvasText}}
`;
export function ensureSetupStyle() {
  if (typeof document === 'undefined' || document.getElementById('ap-setup-style')) return;
  const style = document.createElement('style');
  style.id = 'ap-setup-style';
  style.textContent = SETUP_CSS;
  document.head.append(style);
}
