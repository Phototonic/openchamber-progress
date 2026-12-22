// Supplemental fixture guest only (return-summary-view-qa.ts): mounts the real "Since you last
// looked" presentation and the real guest stylesheet over the frozen `awayViews` fixtures, in a
// 390 px rail column and a 190 px Work Status card, in three languages. It is not the panel or
// Work Status wiring: the stand-in panel below only models the owner's view transitions so focus,
// Escape and Retry can be exercised with real input.
import { applyHostReady } from '@openchamber/sdk/ui';
import type { Handoff } from '../../ui/shared/view-context.ts';
import type { InterfaceLanguage } from '../../ui/shared/i18n.ts';
import type { ReturnSummaryActivation, ReturnSummaryPanel, ReturnSummaryView } from '../../ui/shared/return-summary-contract.ts';
import { returnSummaryBlock } from '../../ui/shared/return-summary-view.ts';
import { CSS } from '../../ui/shared/style.ts';
import { awayContent, awayViews } from './return-summary-fixture.ts';

const LIGHT = { background: '#fafafa', elevated: '#ffffff', foreground: '#202124', muted: '#64676e', subtle: '#74777e', border: '#dedfe3', hover: '#f0f1f3', selection: '#e7eefb', focus: '#376bc4', primary: '#316ac3', mutedSurface: '#f3f4f6', elevatedForeground: '#202124', active: '#e7e9ed', selectionForeground: '#173964', primaryForeground: '#ffffff', primaryText: '#24579e', successText: '#237044', warningText: '#855900', errorText: '#ad3030', infoText: '#24579e', success: '#27824d', warning: '#a66c00', error: '#c23d3d', info: '#316ac3', font: 'system-ui, sans-serif', mono: 'monospace', radius: '6px' };
const DARK = { ...LIGHT, background: '#191b20', elevated: '#24272e', foreground: '#e6e8ee', muted: '#a4a9b4', subtle: '#9298a4', border: '#414650', hover: '#343944', selection: '#293d60', focus: '#90b8ff', primary: '#83aff7', mutedSurface: '#24272e', elevatedForeground: '#e6e8ee', active: '#3b4350', selectionForeground: '#e0ebff', primaryText: '#a6c7ff', successText: '#86dca3', warningText: '#e8c372', errorText: '#ff9e9e', infoText: '#a6c7ff', success: '#6fc58c', warning: '#d9b367', error: '#ee8989', info: '#83aff7' };

const params = new URLSearchParams(location.search);
const mode = params.get('theme') === 'dark' ? 'dark' : 'light';
applyHostReady({ theme: { mode, tokens: mode === 'dark' ? DARK : LIGHT } as never, surface: 'panel' as never }, document.documentElement);
const style = document.createElement('style');
style.textContent = `${CSS}
body{padding:16px}
.qa-grid{display:flex;gap:24px;align-items:flex-start}
.qa-col{display:flex;flex-direction:column;gap:6px;flex:none}
.qa-col>.ap{border:1px solid var(--oc-border);border-radius:8px;gap:10px;padding:12px}
.qa-cap{font:11px monospace;color:var(--oc-muted)}`;
document.head.append(style);

const LANGUAGES: InterfaceLanguage[] = ['en', 'ru', 'zh-CN'];
const pending: ReturnSummaryView = { state: 'details', content: awayContent, save: 'pending' };
const SAMPLES: [string, ReturnSummaryView][] = [
  ['complete', awayViews.complete], ['partial', awayViews.partial], ['details · saving', pending],
  ['details · saved', awayViews.twoReaders], ['details · failed save (partial)', awayViews.failedSave], ['first visit (hidden)', awayViews.firstOrigin],
];
const inert: Omit<ReturnSummaryPanel, 'view'> = { openDetails: () => {}, closeDetails: () => {}, retrySave: () => {} };
const titles = { panel: 'Release checklist', status: 'Release checklist' };

function surface(kind: 'panel' | 'status', width: number) {
  const root = document.createElement('div');
  root.className = 'ap';
  root.dataset.surface = kind;
  root.style.width = `${width}px`;
  const title = document.createElement('span');
  title.className = kind === 'status' ? 'ap-status-title' : 'ap-plan-title';
  title.dataset.testid = kind === 'status' ? 'status-plan-title' : 'plan-title';
  title.tabIndex = -1;
  title.textContent = titles[kind];
  root.append(title);
  return root;
}

// Gallery: every fixture state, per surface width and language.
for (const [kind, width] of [['panel', 390], ['status', 190]] as const) {
  const grid = document.createElement('div');
  grid.className = 'qa-grid';
  grid.dataset.gallery = kind;
  for (const language of LANGUAGES) {
    const col = document.createElement('div');
    col.className = 'qa-col';
    col.dataset.language = language;
    for (const [name, view] of SAMPLES) {
      const cap = document.createElement('div');
      cap.className = 'qa-cap';
      cap.textContent = `${language} · ${name}`;
      const host = surface(kind, width);
      host.dataset.sample = name;
      const block = returnSummaryBlock({ ...inert, view }, { language, handoff: () => {}, fallback: (r) => r.querySelector('[tabindex="-1"]') });
      if (block) host.append(block);
      col.append(cap, host);
    }
    grid.append(col);
  }
  document.body.append(grid);
}

// Live stand-in: summary → details (saving) → failed/saved, Retry, Close and Escape.
const calls: { action: string; trusted?: boolean }[] = [];
let view: ReturnSummaryView = awayViews.complete;
let handoff: Handoff | null = null;
const live = surface('panel', 390);
live.id = 'live';
const after = document.createElement('button');
after.type = 'button';
after.textContent = 'Open progress';
after.dataset.testid = 'open-detail';
document.body.prepend(live);
function paint() {
  const focusedHook = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>('[data-testid]')?.dataset.testid ?? null;
  live.replaceChildren(live.firstElementChild!);
  const panel: ReturnSummaryPanel = {
    view,
    openDetails: (a: ReturnSummaryActivation) => { calls.push({ action: 'open', trusted: a.isTrusted }); if (a.isTrusted && view.state === 'summary') set({ state: 'details', content: view.content, save: 'pending' }); },
    closeDetails: () => { calls.push({ action: 'close' }); if (view.state === 'details') set(view.save === 'saved' ? { state: 'hidden' } : { state: 'summary', content: view.content }); },
    retrySave: (a: ReturnSummaryActivation) => { calls.push({ action: 'retry', trusted: a.isTrusted }); if (a.isTrusted && view.state === 'details') set({ ...view, save: 'pending' }); },
  };
  const block = returnSummaryBlock(panel, { language: 'en', handoff: (h) => { handoff = h; }, fallback: (r) => r.querySelector('[data-testid="plan-title"]') });
  if (block) live.append(block);
  live.append(after);
  // Minimal stand-in for the frame's one-shot hand-off: the target once painted, else the fallback.
  const h = handoff as Handoff | null;
  const lost = !document.activeElement || document.activeElement === document.body;
  if (h && lost) {
    const to = h.to ? live.querySelector<HTMLElement>(`[data-testid="${h.to}"]`) : null;
    const target = to ? (to.matches('button') ? to : to.querySelector('button')) : h.heading?.(live) ?? null;
    target?.focus();
    handoff = null;
  } else if (lost && focusedHook) {
    // The frame's ordinary restoration of an unchanged control by its hook.
    const again = live.querySelector<HTMLElement>(`[data-testid="${focusedHook}"]`);
    (again?.matches('button') ? again : again?.querySelector('button'))?.focus();
  }
}
function set(next: ReturnSummaryView) { view = next; queueMicrotask(paint); }
paint();
Object.assign(window, { awayQa: { calls, set: (name: keyof typeof awayViews | 'pending') => set(name === 'pending' ? pending : awayViews[name]), save: (outcome: 'saved' | 'failed') => { if (view.state === 'details') set({ ...view, save: outcome }); }, view: () => view } });
