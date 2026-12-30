// The frame around a plan reading: its header, Settings and More menus, summary dialog and temporary panels.
import type { Handoff, SummaryMode, SummaryView, ViewContext } from './view-context.ts';
import { languageMessages, resolveLanguage, type InterfaceLanguage } from './i18n.ts';
import { coverageFor } from './live.ts';
import { participants, showsLiveness, summarize, type PlanView } from './model.ts';
import { dialogPanel, type OverlayOwner } from './overlay.ts';
import { moreMenu, warningBadge, type MoreMenuItem, type MoreRow } from './primitives.ts';
import { CheckpointStore } from './change-digest-checkpoint.ts';
import { cancelCopy } from './plan-user-cancel.ts';
import { cleanupActions, cleanupConfirmation } from './cleanup-view.ts';
import type { DetailView } from './default-view.ts';
import { planStatus, planStatusLabel, type PlanStatus } from './plan-status.ts';
import { planSpanLabel } from './reported-durations-view.ts';
import { turnObservationFor, turnObservationText, type TurnObservationView } from './turn-observation.ts';
import { completionOffer, dependencyTasksOf, NO_OFFER, type CompletionOffer } from './completion-view.ts';
import { age, button, el, markLineStarts, quietAge, testid } from './components.ts';
import { recovers } from './focus-handoff.ts';
import { quietAbout } from './notices.ts';
import { planHeader, planLocation, planStatusLine, progressLine, readingSwitch, shellCopy, surfaceViewSwitch, type ListFilter, type ProgressFacts, type ProgressLine } from './plan-header.ts';
import { PlanReplay } from './plan-replay.ts';
import { linkedWorkChips, navButton } from './plan-links.ts';
import { displayCount, say } from './view-copy.ts';
import { planningToolsCopy, TOOL_CHOICES, TOOL_NAMES, TOOLS_BY_NAME } from './planning-tools.ts';

export type SurfacePanel = 'sessions' | 'setup' | 'troubleshooting' | 'tool-plans';
/** Every panel but Sessions, which is the plan's own, has a subject of its own: the plan is then only its place (docs/ui/plan-header.md). */
const ownSubject = (panel: SurfacePanel | null) => panel !== null && panel !== 'sessions';
const MORE_TRIGGER = 'more-trigger';
const SUMMARY_DIALOG = 'summary';

/** The language list's one status line: saving, a failed read or write, or a saved choice. */
function languageStatusOf<U>(vc: ViewContext<U>) {
  const lm = languageMessages(resolveLanguage('auto', vc.env.locale));
  return vc.language.pending ? lm.saving : vc.language.writeError ? lm.saveFailed : vc.language.readError ? lm.readFailed : vc.language.saveStatus === 'saved' ? lm.saved : '';
}

/** The Settings rows, the same on the board's gear and in the rail's More. `runs` gets what the choices of a planning tool do. */
function settingsRows<U>(vc: ViewContext<U>, runs: Map<string, () => void>): MoreMenuItem[] {
  const t = shellCopy(vc.env.locale), language = resolveLanguage('auto', vc.env.locale), tools = vc.planningTools;
  const items: MoreMenuItem[] = [{ id: 'language', label: t.language }];
  const settable = tools && vc.toolPlans ? TOOLS_BY_NAME.filter(tool => vc.toolPlans!.reads(tool)) : [];
  if (tools && settable.length) {
    const words = planningToolsCopy(language), rows: MoreMenuItem[] = [];
    for (const tool of settable) {
      const { value, supported, pending } = tools.choice(tool), name = TOOL_NAMES[tool];
      rows.push({ id: `planning-${tool}`, label: name, value: words[value], items: TOOL_CHOICES.map(choice => {
        const id = `planning-${tool}-${choice}`;
        runs.set(id, () => tools.choose(tool, choice));
        return { id, label: words[choice], name: `${words[choice]}: ${name}`, checked: value === choice, radio: true, disabled: !supported || pending };
      }) });
    }
    rows.push({ separator: true }, { kind: 'note', text: words.about });
    if (!tools.choice(settable[0]!).supported) rows.push({ kind: 'note', text: words.unsupported });
    const status = tools.status(language);
    if (status) rows.push({ kind: 'status', text: status });
    items.push({ id: 'planning-tools', label: words.title, items: rows });
  }
  return [...items, { id: 'setup', label: t.setup }, { id: 'troubleshooting', label: t.troubleshooting }];
}
/**
 * The row of Project plans in one menu. It is there when a tool can be read and is used here, always shown or open. While the
 * menu is open the row does not come or go with a late answer: it would move the others from under a finger.
 */
export class ToolPlansRow {
  private shown: boolean | null = null;
  private late = false;
  offered<U>(vc: ViewContext<U>, menuOpen: boolean): boolean {
    const now = !!vc.toolPlans && (vc.toolPlans.checked || vc.toolPlans.offered);
    if (menuOpen && this.shown !== null && this.shown !== now) { this.late = true; return this.shown; }
    return this.shown = now;
  }
  /** For the menu's `onClose`: paints the row that waited. */
  closed<U>(vc: ViewContext<U>): void { if (this.late) { this.late = false; vc.invalidate(); } }
}

/** One frame's plan header, Settings and More menus, and temporary panels. */
export class ProgressShell {
  private readonly toolRow = new ToolPlansRow();
  private key = '';
  private panel: SurfacePanel | null = null;
  private closePanel: ((kind: SurfacePanel) => void) | undefined;
  private setPanel(panel: SurfacePanel | null) {
    const previous = this.panel;
    this.panel = panel;
    if (previous && previous !== panel) this.closePanel?.(previous);
  }
  /** The part of the reading key that is not the plan: what Project plans lives and dies with. */
  private base = '';
  /** Nothing was read yet, or nothing is recorded: the reading so far, whose Setup or Troubleshooting outlives the first plan. */
  private awaited: { context: string; store: string } | null = null;
  private menu: ReturnType<typeof moreMenu> | null = null;
  private settings: ReturnType<typeof moreMenu> | null = null;
  private focus: 'heading' | 'switch' | 'more' | 'settings' | 'document' | 'document-heading' | null = null;
  /** Preview completions was chosen: the unavailable note, if that is what List shows, takes focus once. */
  private noteFocus = false;
  private previousView: Exclude<DetailView, 'document'> = 'list';
  /** The board paints a Settings gear of its own; the rail's Settings is an entry of More. */
  private board = false;
  /** The control that opened the panel shown, which Back and Escape return focus to. */
  private opener: 'more' | 'settings' | 'switch' = 'settings';
  /** This paint's view change, as the segments use it: More switches to List through it. */
  private go: ((view: DetailView) => void) | null = null;
  private review: { key: string; revision: number | null } | null = null;
  private newHistory = false;
  /** The timeline strip under this frame's map and its replay (docs/ui/map.md). */
  readonly replay = new PlanReplay();
  /** This paint's progress line, with the facts of the report on screen. */
  progress: { line: ProgressLine; facts: ProgressFacts } | null = null;
  /** Shows another state in this paint's status pill; null puts back the plan's own. */
  pill: ((status: PlanStatus | null) => void) | null = null;
  /** Shows a task the reader chose in the progress line; set by the view painted below it. */
  pickTask: ((id: string) => void) | null = null;
  reset(keepSetup = false, keepReading = false, keepPanel = false) {
    // Same-reading data refreshes (including capture changes) keep Setup usable.
    // Reconcile still closes Setup and More if the account, authority or selection changes.
    // Project plans belongs to the session and the worktree, not to the plan, so a refresh or a plan appearing keeps it too:
    // the reading ends only when its own context does.
    const keepChanges = this.panel === 'tool-plans' && (keepSetup || keepReading);
    if (keepSetup && this.panel === 'setup') this.closePanel?.('setup');
    else if (!keepChanges && !keepPanel) { this.setPanel(null); this.closePanel = undefined; }
    if (!keepSetup) { this.key = ''; this.menu?.dispose(); this.menu = null; this.settings?.dispose(); this.settings = null; }
    this.review = null; this.newHistory = false; if (!keepPanel) this.focus = null; this.previousView = 'list'; this.go = null;
  }
  /** The board's History has updates the reader has not looked through. */
  get unseenHistory() { return this.newHistory; }
  get activePanel() { return this.panel; }
  /** An action that opens a surface panel for this reading, as the Settings menu does; it does nothing once the reading changes. */
  panelOpener<U>(vc: ViewContext<U>, kind: SurfacePanel, openPanel?: (kind: SurfacePanel) => void) {
    const key = this.key, from = this.board ? 'settings' : 'more';
    return () => this.open(vc, kind, key, openPanel, from);
  }
  /** Reconcile selection before callers decide which view is active, not only during paint. */
  reconcile<U>(vc: ViewContext<U>, plan: PlanView | null, options: { board?: boolean; scope?: string; awaiting?: boolean } = {}) {
    const base = JSON.stringify([vc.ctx.connection?.account, vc.identity, options.board ? null : vc.session?.id, options.scope]);
    const key = JSON.stringify([vc.ctx.connection?.account, vc.identity, options.board ? null : vc.session?.id, options.scope, plan?.key]);
    // The first list, or the first plan where there was none, takes nothing away from Setup or Troubleshooting.
    const context = JSON.stringify([vc.ctx.connection?.account, options.board ? null : [vc.session?.id, vc.directory], options.scope]), store = vc.identity;
    const lasting = this.panel === 'setup' || this.panel === 'troubleshooting';
    if (key !== this.key) {
      const arrived = lasting && this.awaited?.context === context && (!this.awaited.store || this.awaited.store === store);
      this.reset(false, base === this.base, arrived); this.key = key; this.base = base;
      // The rail's folder is not in the key: without a plan to replace, its change alone ends the panel here.
    } else if (lasting && this.awaited && this.awaited.context !== context) this.setPanel(null);
    this.awaited = options.awaiting ? { context, store } : null;
    this.board = !!options.board;
    // The reading the overlays belong to: a change of it closes whatever is open (docs/ui/shared.md Overlays).
    vc.overlay.setReading(this.key);
  }
  showView<U>(vc: ViewContext<U>) { this.setPanel(null); vc.setUi({}); }
  visit(view: DetailView, next: DetailView) {
    if (next === 'document' && view !== 'document') {
      this.previousView = view;
      this.focus = 'document-heading';
    }
  }
  documentBack(change: (view: DetailView) => void) {
    return () => { this.focus = 'document'; change(this.previousView); };
  }
  switchView(view: DetailView, change: (view: DetailView) => void, locale: string, filter?: ListFilter, document = true) {
    const key = this.key;
    const go = (next: DetailView) => { if (this.key === key) { this.visit(view, next); change(next); } };
    this.go = go;
    return surfaceViewSwitch(view, go, locale, this.newHistory, filter, { document });
  }
  reviewedThrough(revision: number | null) { if (this.review && revision !== null) this.review.revision = revision; }
  /** Called after root replacement, not before (focus must land on a connected control). */
  afterPaint(root: HTMLElement) {
    this.replay.endPaint();
    if (this.menu && !root.contains(this.menu.root)) { this.menu.dispose(); this.menu = null; }
    if (this.settings && !root.contains(this.settings.root)) { this.settings.dispose(); this.settings = null; }
    this.menu?.refresh();
    this.settings?.refresh();
    if (this.noteFocus) {
      this.noteFocus = false;
      root.querySelector<HTMLElement>('[data-testid="preview-unavailable"]')?.focus({ preventScroll: true });
    }
    const target = this.focus && {
      heading: '[data-testid="surface-panel-heading"]', switch: '[data-testid="reading-switch"] button[aria-pressed="true"]', more: '[data-testid="more-trigger"]', settings: '[data-testid="settings-trigger"]',
      document: '[data-testid="plan-view-document"] button', 'document-heading': '[data-testid="document-heading"]',
    }[this.focus];
    this.focus = null;
    // Document has no segment once the plan has no document: the view that is shown takes the focus.
    if (target) (root.querySelector<HTMLElement>(target) ?? (target.includes('plan-view-document') ? root.querySelector<HTMLElement>('[data-testid="plan-view"] button[aria-pressed="true"]') : null))?.focus({ preventScroll: true });
  }
  private open<U>(vc: ViewContext<U>, kind: SurfacePanel, key: string, openPanel: ((kind: SurfacePanel) => void) | undefined, from: 'more' | 'settings') {
    if (this.key !== key) return;
    // One overlay at a time: a temporary panel replaces the summary dialog. The panel takes focus.
    vc.overlay.close(SUMMARY_DIALOG, false);
    this.opener = kind === 'sessions' ? 'more' : from;
    this.setPanel(kind); this.focus = 'heading'; openPanel?.(kind); vc.setUi({});
  }
  /**
   * The rail's Project plans: the list of the session's folder as a temporary panel, or, with a plan open, back to that list. Focus
   * goes to the switch at its top, which leads back; Escape returns to More, as for Sessions.
   */
  private openToolPlans<U>(vc: ViewContext<U>, key: string) {
    const reading = vc.toolPlans;
    if (this.key !== key || !reading) return;
    vc.overlay.close(SUMMARY_DIALOG, false);
    this.opener = 'more';
    // The reading is shown before the panel is, so the panel's own close (a replaced panel) retires it.
    reading.show(vc.directory);
    this.setPanel('tool-plans'); this.focus = 'switch'; vc.setUi({});
  }
  /** On the rail the header goes on the name's own line, before More: state, chips and switch stand beside the name while they fit. */
  private placeHead(root: HTMLElement, head: HTMLElement, line?: HTMLElement) {
    if (!line) root.append(head);
    else if (this.menu?.root.parentElement === line) this.menu.root.before(head);
    else line.append(head);
  }
  /**
   * The way to the OpenSpec change this plan follows, and back (docs/ui/openspec.md From a plan), or null. The rail also offers it for
   * a plan that follows none, and where there is no plan, while More offers Project plans: it then opens the list. On the rail it
   * stands at the top of that panel too and is its way back; on the board the change's own header paints that, and the list of
   * plans has its own switch. Focus stays on it. While another panel is open it shows neither, and Plan leads back.
   */
  private readingSwitch<U>(vc: ViewContext<U>, plan: PlanView | null, options: { railActions?: HTMLElement; archived?: boolean }, key: string): HTMLElement | null {
    const reading = vc.toolPlans, rail = !!options.railActions;
    if (!reading) return null;
    const open = rail && this.panel === 'tool-plans', followed = plan && reading.changeOf(plan.document.path);
    // With the list or another plan open the switch says where the reader is, not where the plan's change would be.
    const change = followed && (!open || reading.openFor(plan.key)) ? followed : null;
    const shown = open ? 'other' : ownSubject(this.panel) ? null : 'plan';
    if (!change && !open && !(rail && this.toolRow.offered(vc, !!this.menu?.isOpen()))) return null;
    const show = () => {
      vc.overlay.close(SUMMARY_DIALOG, false);
      if (!rail) return;
      this.opener = 'switch';
      // The control moves to the panel's own line; focus goes with it, unless the reader has moved on while the change was found.
      if (document.activeElement?.closest('[data-testid="reading-switch"]')) this.focus = 'switch';
      this.setPanel('tool-plans');
    };
    return readingSwitch({
      shown, change: change?.name ?? null, busy: !!plan && reading.seekingFor(plan.key),
      plan: () => { if (this.key !== key || shown === 'plan') return; if (open) this.focus = 'switch'; this.setPanel(null); vc.setUi({}); },
      other: () => {
        if (this.key !== key) return;
        if (change) reading.openPlanChange(plan!.key, change, () => this.key === key, show);
        else if (!open) { reading.show(vc.directory); show(); vc.setUi({}); }
      },
    }, resolveLanguage('auto', vc.env.locale));
  }
  /** Copy update, Handoff note or Copy steps: the controller loads it; the dialog draws it for this reading. */
  private openSummary<U>(vc: ViewContext<U>, plan: PlanView, summary: SummaryView, mode: SummaryMode, key: string) {
    if (this.key !== key) return;
    // The view of this paint may be stale (a background poll moved the reading on): try the fresh one
    // once. If that refuses too, nothing opens and focus stays on More; never a blank dialog.
    if (!summary.open(mode, MORE_TRIGGER) && !vc.summary(plan)?.open(mode, MORE_TRIGGER)) return;
    // One overlay at a time: the dialog replaces an open temporary panel, whose teardown runs. The
    // dialog heading takes focus as on any summary open, so no panel focus is left pending.
    this.setPanel(null); this.focus = null;
    vc.overlay.open({ id: SUMMARY_DIALOG, kind: 'dialog', opener: MORE_TRIGGER });
  }
  /**
   * The summary dialog of this paint, or null. The controller holds the preview and the owner holds
   * the dialog's open state; they agree here. A dialog the owner has closed (Close, Escape, a change
   * of reading) retires the controller's preview, and a preview the controller no longer holds closes
   * the dialog without moving focus.
   */
  private summaryDialog<U>(vc: ViewContext<U>, summary: SummaryView | null, t: ReturnType<typeof shellCopy>) {
    const overlay = vc.overlay, state = summary?.preview ?? null;
    // The controller no longer holds a preview: the dialog goes, and the owner's own rules decide about focus.
    if (!summary || !state) { if (overlay.isOpen(SUMMARY_DIALOG)) overlay.close(SUMMARY_DIALOG, true); return null; }
    // The owner has no dialog open: retire the preview silently (no focus move, no extra paint).
    if (!overlay.isOpen(SUMMARY_DIALOG)) { summary.retire(); return null; }
    // The dialog's Close and Escape close the owner's state only; the controller's preview goes with it,
    // silently, because the owner returns focus under its own rules.
    const owner: OverlayOwner = { ...overlay, close: (id, returnFocus) => { summary.retire(); return overlay.close(id, returnFocus); } };
    return dialogPanel(owner, {
      id: SUMMARY_DIALOG, title: { progress: t.progressTitle, handoff: t.handoffNote, steps: t.stepsTitle }[state.mode], closeLabel: say('Close', vc.env.locale),
      body: summaryBody(summary, state, vc.env.locale),
      testIds: { root: 'summary-preview', heading: 'summary-heading', close: 'summary-close', body: 'summary-body' },
      className: 'ap-summary',
    });
  }
  /** Shows List, as choosing its segment does, with the completion preview open when it can be. */
  private previewCompletions<U>(vc: ViewContext<U>, plan: PlanView, offer: CompletionOffer, key: string) {
    if (this.key !== key) return;
    // Already on List, or the offer changed between click and paint: the unavailable note, when it is
    // the result, takes focus so the choice is never a silent no-op. A preview that opens keeps More.
    this.noteFocus = true;
    if (offer.state === 'available' && vc.reading) {
      const saved = vc.reading.current()?.preview;
      if (saved?.revision !== plan.revision || saved.token !== offer.token) vc.reading.set({ preview: { revision: plan.revision, token: offer.token, selected: [] } });
    }
    this.setPanel(null);
    if (this.go) this.go('list'); else vc.setUi({});
  }
  settingsButton<U>(vc: ViewContext<U>, openPanel?: (kind: SurfacePanel) => void) {
    const t = shellCopy(vc.env.locale), key = this.key;
    const languageStatus = languageStatusOf(vc), runs = new Map<string, () => void>();
    const options = {
      label: t.settings, settings: true, onOpen: () => this.menu?.close(),
      items: settingsRows(vc, runs),
      onSelect: (id: string) => { if (id === 'setup' || id === 'troubleshooting') this.open(vc, id, key, openPanel, 'settings'); else runs.get(id)?.(); },
      languageLabel: t.language, automatic: t.automatic, unsupported: t.unsupported, languageStatus, language: vc.language,
    };
    const settings = this.settings ??= moreMenu(options);
    settings.setOptions(options);
    const holder = testid(el('div', 'ap-actions-hold'), 'surface-settings');
    settings.mount(holder);
    return holder;
  }
  paint<U>(root: HTMLElement, vc: ViewContext<U>, plan: PlanView | null, options: {
    board?: boolean; scope?: string; picker?: HTMLElement | null;
    /** Nothing was read yet, or nothing is recorded: for the rail, in its session. */
    awaiting?: boolean;
    /** Board Archived plans: a historical reading keeps its lifecycle badge and no state word. */
    archived?: boolean;
    /** Rail only: its More (with Hide quiet plans and Settings, also without a plan) goes into `railActions`. */
    railActions?: HTMLElement;
    /** Rail only: runs when Setup or Troubleshooting is chosen from Settings, after the panel opens. */
    openPanel?: (kind: SurfacePanel) => void;
    /** Board search: the selection's own freshness observation. Otherwise the current list row's. */
    turn?: TurnObservationView | null;
    /** The OpenChamber plans the session came from (session-plan-link.ts): the last fact of the meta line. */
    origin?: HTMLElement | null;
    renderPanel: (kind: SurfacePanel) => HTMLElement;
    closePanel?: (kind: SurfacePanel) => void;
  }) {
    this.reconcile(vc, plan, options);
    this.closePanel = options.closePanel;
    this.replay.beginPaint(); this.progress = null; this.pickTask = null; this.pill = null;
    const key = this.key;
    const t = shellCopy(vc.env.locale);
    // Project plans: only on the rail. A panel whose reading is gone closes.
    const toolPlans = options.railActions ? vc.toolPlans : null;
    if (this.panel === 'tool-plans' && !toolPlans?.checked) this.setPanel(null);
    // With one of them open the reported plan's own rows, its summary dialog and its cancellation are absent; its title and More stay.
    const planRows = !!plan && !toolPlans?.planOpen;
    const detail = plan ? vc.detail(plan) : null;
    const cancellation = planRows ? vc.cancelPlan(plan) : null;
    const ready = detail?.state === 'ready' && detail.value.revision === plan?.revision ? detail.value : null;
    const rail = !!options.railActions;
    const items: MoreMenuItem[] = [], runs = new Map<string, () => void>();
    const add = (id: string, label: string, run: () => void, extra: Partial<MoreRow> = {}) => { items.push({ id, label, ...extra }); runs.set(id, run); };
    const separate = () => { if (items.length && !('separator' in items[items.length - 1]!)) items.push({ separator: true }); };
    const summary = planRows ? vc.summary(plan) : null;
    if (planRows) {
      const closed = plan.lifecycle !== 'active', hasSteps = !plan.counts || plan.counts.total + plan.counts.skipped > 0;
      if (summary) {
        add('summary-progress', t.copyUpdate, () => this.openSummary(vc, plan, summary, 'progress', key));
        add('summary-handoff', t.handoffNote, () => this.openSummary(vc, plan, summary, 'handoff', key));
        // A closed plan can be the start of another one: its steps, without its progress.
        if (closed && hasSteps) add('summary-steps', t.copySteps, () => this.openSummary(vc, plan, summary, 'steps', key));
      }
      const next = rail && (!closed || hasSteps) ? vc.continueSession?.(plan) : null;
      if (next && closed) add('steps-session', t.stepsAgain, next.run, { disabled: next.disabled, description: t.stepsAbout });
      else if (next) add('continue-session', t.continueSession, next.run, { disabled: next.disabled, description: t.continueAbout });
      const offer = ready ? completionOffer(vc.env, vc.reading, ready, dependencyTasksOf(plan, ready)) : NO_OFFER;
      if (offer.state !== 'none') add('preview-completions', t.previewCompletions, () => this.previewCompletions(vc, plan, offer, key));
      const count = participants(plan, ready).length;
      add('sessions', t.sessions, () => this.open(vc, 'sessions', key, undefined, 'more'), count > 1 ? { value: displayCount(count, vc.env.locale) } : {});
    }
    // After Sessions and before the separator when a plan shows its rows; first, then a separator, when it does not.
    if (toolPlans && this.toolRow.offered(vc, !!this.menu?.isOpen())) {
      const text = toolPlans.entryText(resolveLanguage('auto', vc.env.locale));
      add('tool-plans', text.entry, () => this.openToolPlans(vc, key), { description: text.hint });
    }
    if (rail) {
      // The quiet choice and Settings belong to the rail's More, with or without a plan.
      separate();
      add('quiet-plan-filter', t.hideQuiet, () => { void vc.quiet.choose(!vc.quiet.hide); }, { checked: vc.quiet.hide, disabled: vc.quiet.saving, description: quietAbout(vc) });
      const panel = (kind: 'setup' | 'troubleshooting') => runs.set(kind, () => this.open(vc, kind, key, options.openPanel, 'more'));
      panel('setup'); panel('troubleshooting');
      items.push({ id: 'settings', label: t.settings, items: settingsRows(vc, runs) });
    }
    if (cancellation?.eligible && !cancellation.confirmation) { if (rail) separate(); add('finish-cancelled', cancelCopy(vc.env.locale).action, cancellation.open); }
    // A closed plan's Archive and Delete: the plan's own actions, last, and absent while another subject is open under its title.
    const cleanup = plan && planRows && !ownSubject(this.panel) ? cleanupActions(vc, plan) : [];
    if (cleanup.length) separate();
    for (const { id, label, run, ...extra } of cleanup) add(id, label, run, { testId: id, ...extra });
    const reviewKey = options.board && plan && vc.read && vc.ctx.features?.deviceStorage === true ? JSON.stringify([key, vc.read.storeId, vc.read.binding, vc.refreshSerial]) : null;
    if (reviewKey && this.review?.key !== reviewKey) {
      this.review = { key: reviewKey, revision: this.review?.revision ?? null };
      const identity = { integrationAccount: vc.ctx.connection?.account || null, storeId: vc.read!.storeId, binding: vc.read!.binding, source: plan!.sourceId, plan: plan!.id };
      void new CheckpointStore(vc.storage, () => vc.ctx.features?.deviceStorage === true).read(identity).then(saved => {
        if (this.key !== key || this.review?.key !== reviewKey) return;
        const revision = saved.state === 'saved' ? saved.revision : null;
        if (this.review.revision !== revision) { this.review.revision = revision; vc.setUi({}); }
      });
    }
    this.newHistory = !!(plan && reviewKey && this.review?.revision != null && this.review.revision < plan.revision);
    const holder = testid(el('div', 'ap-actions-hold'), 'surface-more');
    if (plan || rail) {
      const languageStatus = rail ? languageStatusOf(vc) : '';
      const menuOptions: Parameters<typeof moreMenu>[0] = { label: t.more, items, onOpen: () => this.settings?.close(), onClose: () => this.toolRow.closed(vc), onSelect: id => runs.get(id)?.(), languageLabel: t.language, automatic: t.automatic, unsupported: t.unsupported, languageStatus, language: vc.language };
      const menu = this.menu ??= moreMenu(menuOptions);
      menu.setOptions(menuOptions);
      menu.mount(options.railActions ?? holder);
    }
    const context = ownSubject(this.panel);
    const back = () => { if (this.key !== key) return; this.setPanel(null); this.focus = this.opener; vc.setUi({}); };
    const escapes = (part: HTMLElement) => part.addEventListener('keydown', e => { if (e.key === 'Escape' && !e.defaultPrevented && !(e.target as Element).closest('[role="menu"],[role="listbox"]')) { e.preventDefault(); back(); } });
    // The rail's own Project plans, or no plan to head: the switch takes the title's place on the chooser line (docs/ui/project-plans.md).
    if (rail && (this.panel === 'tool-plans' || (!plan && !this.panel && vc.read))) {
      const change = this.readingSwitch(vc, plan, options, key), line = options.railActions!;
      if (change) {
        for (const child of [...line.children]) if (child !== this.menu?.root) child.remove();
        line.dataset.switch = '';
        line.prepend(change);
        if (this.panel) escapes(change);
      }
    }
    if (this.panel === 'tool-plans') { /* Its plans have titles of their own: the reported plan's would be read as theirs. */ }
    else if (plan && context) {
      const change = this.readingSwitch(vc, plan, options, key);
      // The switch keeps the place it has at the end of the plan's state line.
      const lead = change ? el('div', 'ap-plan-status-line') : null;
      if (change) lead!.append(change);
      const head = planHeader(plan, vc.env, 'h2', { picker: options.picker, actions: options.railActions ? null : holder, lead, titleSlot: options.railActions ?? null, context });
      head.dataset.testid = 'surface-header';
      if (head.childElementCount) this.placeHead(root, head, options.railActions);
    } else if (plan) {
      const language = resolveLanguage('auto', vc.env.locale);
      const s = summarize(plan, ready);
      // The report's state for this plan only (docs/ui/plan-header.md Plan status word): never the session or
      // board inbox count, live activity or a reply cached for another plan/cleanup generation.
      const owner = vc.detailPlan(plan);
      const status = options.archived ? null : planStatus(plan, {
        now: vc.env.now, inbox: vc.inbox,
        detail: detail?.state === 'ready' && owner ? { value: detail.value, cleanupRev: owner.cleanup?.revision ?? 0 } : null,
      });
      // Rail: the linked chips share the headline line (label, count, chips); board: the meta line.
      const linked = linkedWorkChips(plan, vc.env);
      const lead = status ? planStatusLine(status, language, options.railActions ? linked : null) : null;
      const word = lead?.querySelector<HTMLElement>('[data-testid="state-word"]');
      if (status && word) this.pill = shown => { word.textContent = planStatusLabel(shown ?? status, language); word.dataset.status = shown ?? status; };
      const head = planHeader(plan, vc.env, 'h2', { picker: options.picker, actions: options.railActions ? null : holder, lead, titleSlot: options.railActions ?? null });
      head.dataset.testid = 'surface-header';
      // Rail has no location row. Board keeps location and the gated main-session action.
      const meta = head.querySelector<HTMLElement>('.ap-meta')!;
      meta.replaceChildren();
      if (options.board) {
        meta.append(el('span', '', planLocation(plan, vc.live, vc.env.boundSource, vc.env.locale)), el('span', '', say('Main session', vc.env.locale)));
        const nav = navButton(plan, plan.ownerSessionId, coverageFor(plan.ownerSessionId, plan.directory, vc.live), vc.env); if (nav) meta.append(nav);
      }
      const quiet = quietAge(plan, vc.env);
      if (quiet) meta.append(quiet);
      else if (plan.lifecycle === 'active' && vc.env.now - Date.parse(plan.reportedAt) > 3_600_000) meta.append(age(plan.reportedAt, vc.env, say('Updated ', vc.env.locale)));
      const span = planSpanLabel(plan, ready, vc.env.locale);
      if (span) meta.append(span);
      // A closed plan's span arrives with its task detail: its line is held while detail loads, so
      // the header keeps its height. A failed read releases it (no blank line is left behind).
      else if (plan.lifecycle !== 'active' && !ready && detail?.state !== 'error') meta.dataset.reserve = '';
      if (plan.sourceId !== vc.env.boundSource) meta.append(warningBadge(say('From another OpenCode setup', vc.env.locale), 'info'));
      if (vc.env.unverifiedSources.has(plan.sourceId)) meta.append(warningBadge(say('OpenCode install not connected', vc.env.locale)));
      if (linked && !(lead && options.railActions)) meta.append(linked);
      if (options.origin) meta.append(options.origin);
      const reading = this.readingSwitch(vc, plan, options, key);
      if (reading) (lead ?? head).append(reading);
      markLineStarts(meta);
      // Turn observation (docs/ui/plan-header.md): only for a current successful reading with recording on.
      const turn = !vc.failure && vc.read?.captureEnabled !== false ? turnObservationFor(plan, options.turn === undefined ? plan.turnObservation : options.turn) : null;
      if (turn) head.append(testid(el('p', 'ap-note ap-turn-note', turnObservationText(turn, vc.env.locale)), 'turn-observation'));
      this.placeHead(root, head, options.railActions);
      // The header's only count, and the bar beside it. The bar's name states every per-state count (not started once
      // detail is known; the progress denominator already excludes skipped tasks).
      const facts: ProgressFacts = { summary: s, pending: ready ? Math.max(0, s.total - s.done - s.working - s.blocked) : null,
        tasks: ready ? ready.items.filter(i => i.kind === 'task').map(({ id, title, status }) => ({ id, title, status })) : null };
      const line = progressLine(facts, language, this.panel ? null : id => this.pickTask?.(id));
      if (showsLiveness(plan.lifecycle, s, vc.env.view)) line.root.dataset.motion = 'on';
      this.progress = { line, facts };
      root.append(testid(line.root, 'plan-progress'));
    }
    // With a panel open none is painted, and the one still held is retired here.
    const dialog = plan && this.summaryDialog(vc, summary, t);
    if (dialog) root.append(dialog);
    const confirmation = cancellation?.confirmation;
    if (confirmation) {
      const copy = cancelCopy(vc.env.locale);
      const box = testid(el('section', 'ap-panel'), 'plan-cancel-confirmation');
      const heading = el('h3', 'ap-h', copy.heading(confirmation.title));
      heading.id = 'ap-plan-cancel-heading';
      box.setAttribute('aria-labelledby', heading.id);
      box.append(heading, el('p', '', copy.explain));
      const actions = el('div', 'ap-row');
      button(actions, 'plan-cancel-keep', copy.keep, confirmation.keep, 'outline', confirmation.pending);
      button(actions, 'plan-cancel-confirm', copy.action, () => { void confirmation.confirm(); }, 'destructive', confirmation.pending);
      box.append(actions);
      if (confirmation.pending) {
        const status = el('p', 'ap-note', copy.pending);
        status.setAttribute('role', 'status'); box.append(status);
      }
      box.addEventListener('keydown', e => {
        if (e.key === 'Escape' && !confirmation.pending) { e.preventDefault(); e.stopPropagation(); confirmation.keep(); }
      });
      root.append(box);
    }
    const deletion = plan && cleanupConfirmation(vc, plan);
    if (deletion) root.append(deletion);
    if (!this.panel) return false;
    const kind = this.panel;
    const box = testid(el('section', 'ap-panel ap-surface-panel'), `surface-panel-${kind}`);
    const panelName = kind === 'tool-plans' ? vc.toolPlans?.entryText(resolveLanguage('auto', vc.env.locale)).entry ?? '' : t[kind];
    if (kind === 'tool-plans') box.dataset.toolPlans = '';
    box.setAttribute('aria-label', panelName);
    // The switch above it leads back from Project plans, and its pressed half says the heading.
    if (kind !== 'tool-plans') button(box, 'surface-panel-back', t.back, back, 'ghost');
    const h = testid(el('h2', kind === 'tool-plans' ? 'ap-h ap-sr' : 'ap-h', panelName), 'surface-panel-heading'); h.tabIndex = -1;
    box.append(h, options.renderPanel(kind));
    escapes(box);
    root.append(box);
    return true;
  }
}

/** The text is read again in its open dialog: focus rests on the status line, then goes to the dialog's heading. */
const SUMMARY_RECOVERY: Handoff = {
  waiting: root => root.querySelector<HTMLElement>('[data-testid="summary-status"]'),
  heading: root => root.querySelector('[data-testid="summary-text"]') ? root.querySelector<HTMLElement>('[data-overlay-heading]') : null,
};

/**
 * The body of the summary dialog, opened from More (Copy update, Handoff note). Plain selectable
 * Markdown; async state and all action authority stay in the controller. The dialog's own Close
 * button is in its heading row. No sentence restates a control: the status line speaks only of
 * loading, failure and copying.
 */
function summaryBody(view: SummaryView, state: NonNullable<SummaryView['preview']>, locale: InterfaceLanguage) {
  const action = (parent: HTMLElement, id: string, label: string, run: () => void, disabled = false) => {
    const holder = button(parent, id, label, run, 'outline', disabled);
    // Hooks and focus belong to the native control, not the kit's wrapper.
    delete holder.dataset.testid;
    const control = holder.querySelector('button');
    if (control) control.dataset.testid = id;
    return control;
  };
  const out: HTMLElement[] = [];
  const status = testid(el('p', 'ap-note ap-summary-status', state.status || state.message), 'summary-status');
  // Settled copy feedback is announced by the frame, not by each replacement of this line.
  if (!state.status || state.copying) {
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');
    status.setAttribute('aria-atomic', 'true');
  }
  out.push(status);
  if (state.status && state.message) out.push(el('p', 'ap-note', state.message));
  if (state.text !== null) {
    const text = testid(el('textarea', 'ap-summary-text'), 'summary-text');
    text.setAttribute('aria-label', say('Markdown preview (read-only)', locale));
    text.readOnly = true; text.value = state.text; text.rows = 12; text.spellcheck = false;
    text.dataset.generation = String(state.generation);
    out.push(text);
  }
  const controls = el('div', 'ap-row');
  action(controls, 'summary-copy', say('Copy Markdown', locale), view.copy, state.text === null || state.copying);
  if (state.canRetry) { const retry = action(controls, 'summary-retry', say('Retry', locale), view.retry); if (retry) recovers(retry, SUMMARY_RECOVERY); }
  if (state.canSummaryOnly) action(controls, 'summary-only', say('Preview summary only', locale), view.summaryOnly);
  out.push(controls);
  return out;
}
