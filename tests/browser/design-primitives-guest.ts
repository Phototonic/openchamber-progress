// Supplemental test guest only: mounts the real primitives and real guest stylesheet.
import { CSS } from '../../ui/shared/style.ts';
import { icon, infoDisclosure, moreMenu, planActions, segmentedBar, stateChip, statusMark } from '../../ui/shared/primitives.ts';
import { bindOverlayEntry, createOverlayOwner, dialogPanel, sheetPanel, type OverlayToken } from '../../ui/shared/overlay.ts';
import { OVERLAY_CSS } from '../../ui/shared/overlay-style.ts';
import { BOARD_CSS } from '../../ui/shared/board-style.ts';
import { INBOX_CSS } from '../../ui/shared/inbox-style.ts';
import { INTENT_CSS } from '../../ui/shared/intent.ts';
import { COUNT_CSS } from '../../ui/shared/incomplete-counts-view.ts';
import { planDetail } from '../../ui/shared/plan-detail.ts';
import { beginInfoPaint, commitInfoPaint, info as paintedInfo, retireReadingUi } from '../../ui/shared/reading-ui.ts';
import { EMPTY_LIVE } from '../../ui/shared/live.ts';
import type { PlanDetail, PlanView } from '../../ui/shared/model.ts';
// Live window/document listeners, so retirement checks can prove nothing leaks.
const live: [EventTarget, string, unknown, boolean][] = [];
const capture = (o: unknown) => (typeof o === 'boolean' ? o : !!(o as AddEventListenerOptions | undefined)?.capture);
const at = (t: EventTarget, type: string, fn: unknown, o: unknown) => live.findIndex((l) => l[0] === t && l[1] === type && l[2] === fn && l[3] === capture(o));
const addListener = EventTarget.prototype.addEventListener, removeListener = EventTarget.prototype.removeEventListener;
EventTarget.prototype.addEventListener = function (this: EventTarget, type: string, fn: any, o?: any) { if ((this === window || this === document) && fn && at(this, type, fn, o) < 0) live.push([this, type, fn, capture(o)]); return addListener.call(this, type, fn, o); };
EventTarget.prototype.removeEventListener = function (this: EventTarget, type: string, fn: any, o?: any) { const i = at(this, type, fn, o); if (i >= 0) live.splice(i, 1); return removeListener.call(this, type, fn, o); };
// Window has its own event methods: include global resize listeners as well as document listeners.
const windowAdd = window.addEventListener, windowRemove = window.removeEventListener;
window.addEventListener = function (type: string, fn: any, o?: any) { if (fn && at(window, type, fn, o) < 0) live.push([window, type, fn, capture(o)]); return windowAdd.call(window, type, fn, o); } as typeof window.addEventListener;
window.removeEventListener = function (type: string, fn: any, o?: any) { const i = at(window, type, fn, o); if (i >= 0) live.splice(i, 1); return windowRemove.call(window, type, fn, o); } as typeof window.removeEventListener;
const style = document.createElement('style'); // The guest's own composition (ui/shared/app.ts): later sheets follow style.ts in the same order.
style.textContent = CSS + INBOX_CSS + INTENT_CSS + COUNT_CSS + OVERLAY_CSS + BOARD_CSS; document.head.append(style);
const root = document.getElementById('root')!;
root.style.padding = '16px';
const outside = document.createElement('button'); outside.id = 'outside'; outside.textContent = 'Outside'; root.append(outside);
const link = document.createElement('a'); link.href = '#help'; link.textContent = 'Read fixture explanation';
const info = infoDisclosure({ label: 'About fixture readiness', content: link }); root.append(info.root);
let toggles = 0, pressed = false;
const chipMount = document.createElement('div'); root.append(chipMount);
const renderChip = () => {
  const chip = stateChip({ state: 'blocked', count: 1, label: 'Needs you', pressed, onToggle: () => { toggles++; pressed = !pressed; chip!.setAttribute('aria-pressed', String(pressed)); } });
  chipMount.replaceChildren(chip!);
};
renderChip();
root.append(stateChip({ state: 'done', count: 3, label: 'Done' })!);
const marks = document.createElement('div'); marks.id = 'marks';
for (const status of ['pending', 'working', 'blocked', 'done', 'skipped', 'ready', 'waiting'] as const) marks.append(statusMark(status));
root.append(marks, statusMark('working', { decorative: true, className: 'decorative' }), icon('info', 'Fixture information'), icon('close'));
root.append(segmentedBar({ done: 3, total: 8, working: 2, blocked: 1 }, '3 of 8 done; 2 reported working; 1 blocked; 2 pending')!);
let selected = '';
const makeMenu = () => planActions({ items: [{ id: 'details', label: 'Details' }, { id: 'document', label: 'Plan document' }], onSelect: id => { selected = id; } });
let menu = makeMenu();
root.append(menu.root);
// A right-edge disclosure restored open by a repaint: built detached with open:true, then attached.
const edge = document.createElement('div'); edge.id = 'edge'; edge.style.display = 'flex'; edge.style.justifyContent = 'flex-end';
let edgeInfo: ReturnType<typeof infoDisclosure> | null = null;
let paintedRoot: HTMLElement | null = null, paintData = 0;
const retiredContent: WeakRef<Element>[] = [];
const mountLazyRows = () => {
  retireReadingUi();
  const plan: PlanView = {
    key: 'fixture/lazy', id: 'lazy', sourceId: 'fixture', ownerSessionId: 'fixture-session', directory: '/fixture/lazy',
    title: 'Lazy facts fixture', revision: 1, structuralRevision: 1, lifecycle: 'active', reportedAt: '2026-01-01T00:00:00Z',
    counts: { done: 0, total: 2, remaining: 2, skipped: 0 }, working: [],
    document: { state: 'unbound', checklistSynchronized: false, currentFile: 'unavailable' },
  };
  const detail: PlanDetail = { key: plan.key, revision: 1, contributions: [], links: [], items: [
    { id: 'A', title: 'Prepare fixture', kind: 'task', status: 'pending' },
    { id: 'B', title: 'Verify fixture', kind: 'task', status: 'pending', dependencies: ['A'] },
  ] };
  const next = document.createElement('div'); next.id = 'lazy-plan'; beginInfoPaint(next);
  next.append(planDetail(plan, { locale: 'en', now: Date.now(), mono: performance.now(), live: EMPTY_LIVE, boundSource: 'fixture', unverifiedSources: new Set(), view: { fresh: true, captureEnabled: true } },
    { detail: { state: 'ready', value: detail }, document: { get: () => null, request() {} } }, { document: 'omit' }));
  root.replaceChildren(next); commitInfoPaint(next);
};
const repaintInfo = () => {
  if (paintedRoot) retiredContent.push(new WeakRef(paintedRoot.querySelector('[data-testid="info-content"]')!));
  const next = document.createElement('div'); next.id = 'painted-info';
  beginInfoPaint(next);
  next.append(paintedInfo('fixture-counts', 'About painted counts', `Reported count ${++paintData}`));
  const after = document.createElement('button'); after.textContent = 'After explanation'; next.append(after);
  if (paintedRoot) paintedRoot.replaceWith(next); else root.append(next);
  commitInfoPaint(next); paintedRoot = next;
};
const restoreEdge = () => {
  edgeInfo?.dispose();
  edgeInfo = infoDisclosure({ open: true, label: 'About edge readiness', content: ['Based on recorded prerequisites only. Other prerequisites may not be recorded, so a task shown as ready may still wait on something.'] });
  edgeInfo.root.dataset.edge = '';
  if (!edge.isConnected) root.append(edge);
  edge.replaceChildren(edgeInfo.root);
};
// Menus and overlays as a frame uses them: the menus persist and are re-mounted into every paint,
// the whole painted root is replaced on every paint, and an owner keyed by the reading holds the
// open dialog or sheet. `frameRestore` adds the frame's own focus restoration by test ID.
const overlays = (() => {
  const host = document.createElement('div'); host.id = 'overlay-host'; host.style.minHeight = '380px';
  let reading = 'plan-a', paints = 0, frameRestore = false;
  let held: OverlayToken | null = null;
  const picked: string[] = [], late: string[] = [];
  const language = { preference: 'auto', supported: true, pending: false, choose: (v: string) => { picked.push(`language:${v}`); } };
  const owner = createOverlayOwner({ repaint: () => paint(), root: () => host, fallback: 'fx-unrelated' });
  type ToolsMode = 'rows' | 'leaf' | 'gone';
  /** The checked row's description; undefined removes it again. */
  let quietNote: string | undefined;
  const settingsItems = (tools: ToolsMode) => [
    { id: 'language', label: 'Language ›' }, { id: 'setup', label: 'Setup' },
    ...(tools === 'rows' ? [{ id: 'tools', label: 'Tools', value: '1', items: [{ id: 'tools-a', label: 'Tool A' }, { id: 'tools-b', label: 'Tool B' }] }] : tools === 'leaf' ? [{ id: 'tools', label: 'Tools' }] : []),
  ];
  const moreItems = (tools: ToolsMode) => [
    { id: 'copy', label: 'Copy update' },
    { id: 'sessions', label: 'Sessions', value: '3' },
    { separator: true as const },
    { id: 'quiet-plan-filter', label: 'Hide quiet plans', checked: true, value: 'On', description: quietNote },
    { id: 'show-closed', label: 'Show closed plans', checked: true },
    { id: 'settings', label: 'Settings', items: settingsItems(tools) },
    { separator: true as const },
    { id: 'finish-cancelled', label: 'Finish as cancelled', destructive: true },
  ];
  const moreOptions = (tools: ToolsMode) => ({
    label: 'More', items: moreItems(tools), languageLabel: 'Language', automatic: 'Automatic', unsupported: 'Unsupported', language,
    onSelect: (id: string) => { picked.push(id); if (id === 'copy') owner.open({ id: 'summary', kind: 'dialog', opener: 'more-trigger' }); },
  });
  const plansOptions = (text: string, align?: 'start') => ({ identity: 'plans', label: `${text} menu`, triggerText: text, align, items: [{ id: 'select', label: 'Select plans' }, { id: 'insights', label: 'Insights', value: '2' }], onSelect: (id: string) => { picked.push(`plans:${id}`); } });
  let more = moreMenu(moreOptions('rows')), plans = moreMenu(plansOptions('Plans', 'start'));
  const line = (n: number) => { const p = document.createElement('p'); p.textContent = `Synthetic line ${n}: a progress update line long enough to wrap on a narrow frame.`; return p; };
  const button = (testid: string, text: string) => { const b = document.createElement('button'); b.type = 'button'; b.dataset.testid = testid; b.textContent = text; return b; };
  const paint = () => {
    paints += 1;
    owner.setReading(reading);
    const wasTestid = (document.activeElement as HTMLElement | null)?.closest?.('[data-testid]')?.getAttribute('data-testid') ?? null;
    const next = document.createElement('div'); next.id = 'overlay-frame';
    const bar = document.createElement('div'); bar.style.cssText = 'display:flex;gap:8px;align-items:flex-start;justify-content:space-between';
    plans.mount(bar); more.mount(bar);
    const entry = button('fx-sheet-entry', 'Needs you'); bindOverlayEntry(owner, entry, { id: 'sheet', kind: 'sheet' });
    const marker = document.createElement('p'); marker.dataset.testid = 'fx-reading'; marker.textContent = reading;
    next.append(bar, entry, button('fx-unrelated', 'Unrelated control'), marker);
    const field = document.createElement('input'); field.dataset.testid = 'summary-field'; field.setAttribute('aria-label', 'Escape-handling field');
    field.addEventListener('keydown', e => { if (e.key === 'Escape') e.preventDefault(); });
    const dialog = dialogPanel(owner, { id: 'summary', title: 'Progress update', closeLabel: 'Close', level: 2, testIds: { close: 'summary-close' }, body: [field, ...Array.from({ length: 40 }, (_, i) => line(i)), button('summary-copy', 'Copy')] });
    const sheet = sheetPanel(owner, { id: 'sheet', title: 'Needs you', closeLabel: 'Close', body: Array.from({ length: 40 }, (_, i) => { const row = button(`fx-row-${i}`, `Waiting item ${i}`); row.style.cssText = 'display:block;width:100%;margin:0 0 4px'; return row; }) });
    if (dialog) next.append(dialog);
    if (sheet) next.append(sheet);
    host.replaceChildren(next);
    more.refresh(); plans.refresh();
    if (frameRestore && wasTestid && (!document.activeElement || document.activeElement === document.body)) host.querySelector<HTMLElement>(`[data-testid="${wasTestid}"]`)?.focus({ preventScroll: true });
    owner.commit(host);
  };
  return {
    mount() { more.dispose(); plans.dispose(); more = moreMenu(moreOptions('rows')); plans = moreMenu(plansOptions('Plans', 'start')); reading = 'plan-a'; root.replaceChildren(host); paint(); },
    unmount() { more.dispose(); plans.dispose(); owner.close(); host.remove(); root.replaceChildren(outside); },
    repaint: paint,
    setReading(key: string) { reading = key; paint(); },
    setFrameRestore(v: boolean) { frameRestore = v; },
    dropTools(mode: ToolsMode) { more.setOptions(moreOptions(mode)); more.refresh(); },
    describe(text: string | undefined) { quietNote = text; more.setOptions(moreOptions('rows')); more.refresh(); },
    /** A language change: the same menu repainted with new visible text and no popup alignment. */
    retextPlans(text: string, align?: 'start') { plans.setOptions(plansOptions(text, align)); },
    /** A paint that throws part-way, then a good one: the menu must still treat focus leaving as leaving. */
    breakRefresh() {
      const bad = moreOptions('rows');
      bad.items = [{ id: 'copy', get label(): string { throw new Error('synthetic paint failure'); } } as never];
      more.setOptions(bad);
      try { more.refresh(); } catch { /* expected */ }
      more.setOptions(moreOptions('rows'));
    },
    /** The overlay is open as a dialog but a paint asks for it as a sheet: report what the console saw. */
    kindMismatch() {
      const seen: string[] = []; const was = console.error;
      console.error = (...args: unknown[]) => { seen.push(args.join(' ')); };
      let drawn: boolean;
      try { drawn = sheetPanel(owner, { id: 'summary', title: 'x', closeLabel: 'Close', body: [] }) !== null; } finally { console.error = was; }
      return { seen, drawn };
    },
    openOrphan() { owner.open({ id: 'summary', kind: 'dialog', opener: 'fx-not-painted' }); },
    closeLate() { owner.close('summary'); },
    holdReply() { held = owner.open({ id: 'summary', kind: 'dialog', opener: 'more-trigger' }); },
    releaseReply() { late.push(owner.live(held) ? 'live' : 'dead'); },
    get paints() { return paints; }, get picked() { return picked; }, get late() { return late; },
    state() { const s = owner.current(); return s ? { id: s.id, kind: s.kind, scroll: s.scroll, inside: s.inside } : null; },
  };
})();
Object.assign(window, { primitiveFixture: {
  zeroChip: stateChip({ state: 'done', count: 0, label: 'Done' }) === null,
  zeroBar: segmentedBar({ done: 0, total: 0, working: 0, blocked: 0 }, 'No tasks') === null,
  get toggles() { return toggles; }, get selected() { return selected; },
  get listeners() { return live.length; },
  overlays,
  restoreEdge,
  repaintInfo,
  get retainedContent() { return retiredContent.filter(r => r.deref()).length; },
  retirePaintedInfo() { retireReadingUi(); },
  mountLazyRows,
  clearEdge() { edgeInfo?.dispose(); edgeInfo = null; edge.remove(); },
  /** Retire the menu while it is open and mount its replacement in the same place (a repaint). */
  remountMenu() { const next = makeMenu(); menu.root.before(next.root); menu.dispose(); menu.root.remove(); menu = next; },
  dispose() { info.dispose(); menu.dispose(); },
  retire() { info.dispose(); menu.dispose(); root.replaceChildren(outside); },
} });
