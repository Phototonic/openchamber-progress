// Project plans: one place for the plans a project keeps in its planning tools. This shell owns the entry, the folder, the one
// list, Refresh, the way back and which plan is open. What a plan is, how it is read and what its detail shows belongs to the
// reader of its tool: OpenSpec changes (openspec-shell.ts), Beads epics (beads-shell.ts) and plans kept in files
// (project-plans-files.ts). Nearly every project uses one tool, so no tool has a place of its own: every plan is the same card.
//
// Nothing here writes a file. One thing is kept beyond the frame: what was last read of each plan kept in files, as counts, times and
// scrambled ids in one device record (plan-seen.ts). Reads happen when the reader opens the list or a plan, or refreshes; the list then
// reads the first few plans, and those whose cards come into view, once and one after another, for their small maps.
import type { Envelope } from '../../shared/progress.ts';
import { BeadsReading } from './beads-shell.ts';
import type { CopyResult } from './clipboard.ts';
import type { DeviceStorage } from './device-choice.ts';
import { COMPOSE_DRAFT_CSS } from './compose-draft.ts';
import type { InterfaceLanguage } from './i18n.ts';
import type { RetireReason } from './openspec.ts';
import { OPENSPEC_CSS, OPENSPEC_ENTRY, OpenSpecReading, type OpenPlanOutcome, type PlanChange } from './openspec-shell.ts';
import type { PlanRef } from '../../shared/openspec.ts';
import { directoryKey } from './path.ts';
import { PlanSeen } from './plan-seen.ts';
import { TOOL_NAMES, TOOLS_BY_NAME, type PlanningTool, type PlanningTools } from './planning-tools.ts';
import { colon, nameList, psay, sentences } from './project-plans-copy.ts';
import { FilePlansReading } from './project-plans-files.ts';
import { orderedCards, PLAN_LIST_CSS, PLAN_RANK, rowKey, toolPlanList, type PlanCard, type ScopeChoice, type ToolSection } from './project-plans-list.ts';
import { PLAN_PAGES_CSS } from './project-plans-pages.ts';
import { note, PLAN_PARTS_CSS, type PlanFrame } from './project-plans-parts.ts';
import type { ToolReading } from './project-plans-reading.ts';
import { ReadingScope, type FrameContext, type Placement } from './project-plans-scope.ts';
import { PLAN_VISUALS_CSS } from './project-plans-visuals.ts';
import type { ServiceHost } from './source.ts';

export interface ToolPlansHooks {
  surface: 'panel' | 'page';
  /** Which tools the settings offer, and which the folder is known to use. */
  tools: PlanningTools;
  /** A proxy whose requests are refused once `current` is false. */
  service(current: () => boolean): ServiceHost;
  /** The latest health reply: each reader exists only when it advertises its reading. */
  health(): { readonly openspecChanges?: unknown; readonly beadsIssues?: unknown; readonly projectPlans?: unknown } | null;
  /** The frame's account, the selected session and folder on the rail (null on the board), and the host's settled workspace list. */
  context(): FrameContext;
  /** The observed progress store and source binding that agents' updates on a change are asked under, or null while the plans are not read. */
  evidenceSource(): { storeId: string; binding: Envelope['sourceBinding'] } | null;
  /** Host compose in append mode. */
  compose(text: string): Promise<void>;
  copyText(text: string): Promise<CopyResult>;
  /** The frame's own way to open a link (the host opens it; a refusal is toasted). */
  openUrl(url: string): void;
  /** A session id as the live snapshot titles it, else its short label. */
  sessionLabel(id: string): string;
  /** Something painted changed. */
  changed(): void;
  /** Say this once to assistive technology. */
  announce(text: string): void;
  /** Say this once to everyone: in the status line and where it can be seen. */
  notify(text: string): void;
  language(): InterfaceLanguage;
  /** Whether the board is at or above the browse breakpoint. Absent on the rail. */
  wide?: { matches(): boolean; subscribe(listener: () => void): () => void };
  /** Where the device record is kept, while the host advertises device storage. Absent: this frame's memory only. */
  device?: { readonly storage: DeviceStorage; supported(): boolean };
  now?(): number;
}

/**
 * The two columns of the wide board with a plan open; elsewhere `column` is null and the detail holds whichever part is shown.
 * `corner`: on the rail, the list's ⓘ and Refresh, for the line that already holds the switch and More.
 */
export interface ToolPlansParts { column: HTMLElement | null; detail: HTMLElement; corner: HTMLElement | null }

export const TOOL_PLANS_CSS = PLAN_VISUALS_CSS + PLAN_LIST_CSS + PLAN_PARTS_CSS + PLAN_PAGES_CSS + COMPOSE_DRAFT_CSS + OPENSPEC_CSS;
const TITLE = '.ap-tp-head .ap-plan-title';
const cardOf = (tool: PlanningTool, key: string) => `[data-testid="tool-plans-row"][data-focus-key="${CSS.escape(rowKey(tool, key))}"]`;
/** So many of the first unfinished plans are read for the small maps on their cards, wherever the reader has scrolled to. */
export const CARD_DRAWINGS = 6;
/** For cards further down no plan is read once so many were, until the list is read again. */
export const CARD_READS = 48;
/** The room kept between the open plan's card and the edge of its column, in CSS px. */
const CARD_EDGE = 12;

export class ToolPlans {
  private readonly hooks: ToolPlansHooks;
  /** Null when the entry is built out (`OPENSPEC_ENTRY`). */
  readonly openspec: OpenSpecReading | null;
  readonly beads: BeadsReading;
  readonly files: FilePlansReading;
  private readonly readers: readonly ToolReading[];
  /** What was last read of each plan kept in files. It stays when Project plans is left. */
  private readonly seen: PlanSeen;
  readonly scope: ReadingScope;
  /** A registered OpenSpec repository the board shows instead of the folder's own plans. */
  private store: string | null = null;
  /** The repositories OpenSpec listed last for each folder: they stay choosable while one of them is shown or read again. */
  private readonly stores = new Map<string, readonly string[]>();
  /** The fold of finished plans is open. */
  private folded = false;
  /** The fold of plans that are only a text is open. */
  private unfolded = false;
  /** The frame's folder when the list was opened. */
  private from: string | null = null;
  /** Project plans was just opened: the only unfinished plan, or the only one recorded for this session, is shown at once. Any move of the reader's ends it. */
  private arriving = false;
  /**
   * Where the reader was when they went over to the agents' plans: the folder, the plan if one was open, and whether the finished
   * plans were unfolded, which some tools list only then. The switch leads back there. Only the place is kept, in this frame; everything is read again.
   */
  private left: { account: string | null; session: string | null; directory: string; plan: { tool: PlanningTool; key: string } | null; folded: boolean; unfolded: boolean } | null = null;
  /** Whose reading this is: the account and, on the rail, the session it was opened in. */
  private at: { account: string | null; session: string | null } = { account: null, session: null };
  /** The plan that was left, until its list has been read again. */
  private returning: { tool: PlanningTool; key: string } | null = null;
  /** The cards of the last paint, and whether all of the list had been read then. */
  private painted: { cards: readonly PlanCard[]; whole: boolean } = { cards: [], whole: false };
  private open = false;
  /** Moves on whenever the reading is left or its folder changes. */
  private lifetime = 0;
  /** Where focus goes after the next paint: the first of these that is painted. */
  private focus: string[] | null = null;
  /** A plan took the whole board's place: its head is brought into view after the next paint, wherever the cards were scrolled to. */
  private showHead = false;
  /** The open plan whose card was brought into view in the column of cards, how far that scrolled it, and whether it is done with. */
  private marked: { plan: string; top: number; settled: boolean } | null = null;
  /** The reader pressed Refresh beside the list, and what came of it was not said yet. */
  private asked = false;
  private batching = 0;
  private touched = false;
  private disposed = false;
  private unsubscribe: (() => void) | null = null;
  private wasWide: boolean | null = null;
  /** What the frame painted last while the list is open, and the look at its cards that a scroll, a resize or being seen again has asked for. */
  private shown: HTMLElement | null = null;
  private look: number | null = null;

  constructor(hooks: ToolPlansHooks) {
    this.hooks = hooks;
    this.scope = new ReadingScope(hooks.surface, () => hooks.context());
    const shared = {
      surface: hooks.surface, service: hooks.service, health: () => hooks.health(), context: () => hooks.context(), changed: () => this.changed(), announce: (text: string) => hooks.announce(text),
      compose: (text: string) => hooks.compose(text), copyText: (text: string) => hooks.copyText(text), openUrl: (url: string) => hooks.openUrl(url), language: () => hooks.language(), ...(hooks.now ? { now: () => hooks.now!() } : {}),
    };
    this.openspec = OPENSPEC_ENTRY ? new OpenSpecReading({ ...shared, evidenceSource: () => hooks.evidenceSource(), sessionLabel: id => hooks.sessionLabel(id), notify: text => hooks.notify(text) }) : null;
    this.beads = new BeadsReading(shared);
    this.seen = new PlanSeen({ storage: hooks.device?.storage ?? null, supported: () => hooks.device?.supported() === true, changed: () => { if (this.open) this.changed(); }, now: () => (hooks.now ?? Date.now)() });
    this.files = new FilePlansReading({ ...shared, seen: this.seen, openspec: name => this.openspecLink(name), wanted: () => this.listed() });
    this.readers = [...(this.openspec ? [this.openspec] : []), this.beads, this.files];
  }

  // -- state the surfaces read ------------------------------------------------------------------

  private readerOf(tool: PlanningTool): ToolReading | undefined { return this.readers.find(reader => reader.tools.includes(tool)); }
  /** The service can read this tool's plans and the settings do not hide it. */
  private readable(tool: PlanningTool): boolean { return this.reads(tool) && this.hooks.tools.choice(tool).value !== 'hide'; }
  /** The service can read this tool's plans: its setting has something to decide. */
  reads(tool: PlanningTool): boolean { return !this.disposed && this.readerOf(tool)?.available === true; }
  /** The one entry is offered: some tool is available and its setting offers it. */
  get offered(): boolean { return TOOLS_BY_NAME.some(tool => this.readable(tool) && this.hooks.tools.offered(tool)); }
  /** A plan may lead to the OpenSpec change it follows. */
  get linksToChanges(): boolean { return this.readable('openspec'); }
  /** What the menus' checked entry says. */
  get checked(): boolean { return this.open; }
  /**
   * Which reading this is: it moves on whenever the reading is left, so a surface that began something while one was shown can
   * tell, when it finishes, that the reader has since left it, even if Project plans was opened again.
   */
  get epoch(): number { return this.lifetime; }
  get planOpen(): boolean { return this.opened !== null; }
  private get opened() { for (const reader of this.readers) if (reader.opened) return { reader, ...reader.opened }; return null; }
  get placement(): Placement { return this.hooks.surface === 'panel' ? 'rail' : this.hooks.wide?.matches() === false ? 'board-narrow' : 'board'; }
  entryText(locale: InterfaceLanguage) { return { entry: psay('entry', locale), hint: psay('entryHint', locale) }; }

  /** The surface says how a plan is opened from a change. */
  attach(surface: { openPlan(plan: PlanRef): OpenPlanOutcome | Promise<OpenPlanOutcome> }): void {
    this.openspec?.attach({ openPlan: surface.openPlan, close: () => this.close() });
  }

  private changed(): void { if (this.batching) this.touched = true; else this.hooks.changed(); }
  /** Several readers move at once: one paint. */
  private batch(run: () => void): void {
    this.batching++;
    try { run(); } finally { this.batching--; }
    if (!this.batching && this.touched) { this.touched = false; this.hooks.changed(); }
  }

  // -- context ----------------------------------------------------------------------------------

  /**
   * Offer the frame's context as it is now, on every paint. Another account or session closes the reading. Another folder on the
   * rail, or a host that lists other folders, drops what was read: every reader sees to its own replies and reads again.
   */
  observe(): RetireReason | null {
    if (this.disposed) return null;
    this.openspec?.observe();
    if (!this.open) return null;
    if (!this.readers.some(reader => reader.available)) { this.close(); return null; }
    const waited = this.scope.problem === 'waiting';
    const why = this.scope.observe();
    // A board opened before the host had listed any folder starts as soon as it has.
    if (why === 'workspace' && this.scope.directory === null) this.scope.begin(this.startingFolder(this.from));
    if (why === 'account' || why === 'session') { this.close(); return why; }
    if (why) { this.lifetime++; this.focus = null; this.asked = false; this.arriving &&= waited; if (!this.arriving) this.returning = null; if (why === 'worktree') { this.store = null; this.folded = this.unfolded = false; } }
    for (const reader of this.readers) reader.observe();
    this.ensure();
    this.settleRefresh();
    this.arrive();
    return why;
  }

  /** Whether this folder's plans of a tool are read: unless it is hidden, or Automatic and known not to be used here. */
  private wanted(tool: PlanningTool): boolean {
    if (!this.readable(tool)) return false;
    const { directory } = this.scope;
    return this.hooks.tools.choice(tool).value === 'show' || directory === null || this.hooks.tools.uses(tool, directory) !== false;
  }
  /** The tools whose plans the list holds. A registered repository belongs to OpenSpec alone. */
  private listed(): PlanningTool[] { return TOOLS_BY_NAME.filter(tool => this.wanted(tool) && (this.store === null || tool === 'openspec')); }
  /** Start the readers whose list is wanted now: a tool can become wanted while the list is open. */
  private ensure(): void {
    // A change opened from a plan is read first; the other tools follow when their list can be seen.
    if (this.scope.problem !== null || (this.placement !== 'board' && this.planOpen)) return;
    // While the host lists its folders again a reader that starts now could not tell that this one is listed.
    if (this.hooks.context().workspace === null) return;
    for (const tool of this.listed()) {
      const reader = this.readerOf(tool)!;
      if (!reader.checked) reader.show(this.scope.directory); else reader.widen?.();
      if (this.folded) reader.openFold?.();
    }
  }

  /**
   * The plan the reader had left opens as soon as its list has it again. Else, once every list was read whole, one plan is opened
   * as if the reader had chosen it: the only unfinished one, or of several the only one whose tool recorded this session for it.
   */
  private arrive(): void {
    if (!this.arriving) return;
    if (this.scope.problem === 'waiting') return;
    if (this.planOpen || this.scope.problem !== null) { this.arriving = false; return; }
    const { shown, pending, notes, unread } = this.sections(this.hooks.language()), back = this.returning;
    if (back && shown.some(({ tool, rows, fold }) => tool === back.tool && [...rows, ...fold?.rows ?? []].some(row => row.key === back.key))) { this.reach(back.tool, back.key); return; }
    if (this.busy()) return;
    if (pending || shown.some(section => section.state === 'reading')) return;
    this.arriving = false;
    // A plan that is gone leaves the reader at the list, as they would have been.
    if (back) { this.returning = null; return; }
    // Where a tool failed, or something may be missing, there may be others: the list says so.
    if (notes.length || unread.length || shown.some(section => section.state === 'failed' || section.openEnded || section.notes.length || section.unread.length)) return;
    // A text beside a plan is not another one to choose from.
    const all = orderedCards(shown).filter(({ row }) => row.rank !== PLAN_RANK.over), plans = all.filter(({ row }) => !row.note), left = plans.length ? plans : all, found = left.length === 1 ? left : left.filter(({ row }) => row.mine);
    if (found.length === 1) this.reach(found[0]!.tool, found[0]!.row.key);
  }
  /** Opens a plan that the reader did not press just now: focus follows only from what this replaces. */
  private reach(tool: PlanningTool, key: string): void {
    const active = document.activeElement, elsewhere = active !== null && active !== document.body && (!!active.closest('.ap-reading-switch') || !active.closest('[data-testid="tool-plans-listing"],[data-testid="surface-panel-heading"]'));
    this.pick(tool, key);
    if (elsewhere) this.focus = null;
  }

  // -- opening and closing ----------------------------------------------------------------------

  /** The folder to start on: the session's on the rail. On the board the frame's own, unless it uses no tool while another listed one does. */
  private startingFolder(directory: string | null): string | null {
    if (this.hooks.surface === 'panel') return directory;
    return this.hooks.tools.startingFolder(TOOLS_BY_NAME.filter(tool => this.readerOf(tool)?.available), this.scope.startOn(directory));
  }

  /** Show the list, starting on the frame's `directory`; with a plan open this returns to the list. */
  show(directory: string | null): void {
    if (this.disposed || !this.readers.some(reader => reader.available)) return;
    // The reader chose for themselves: a plan's change still being looked for must not replace it.
    this.openspec?.stopSeeking();
    if (this.open) { this.showList(); return; }
    this.batch(() => {
      this.from = directory;
      const { account, session } = this.hooks.context(), start = this.startingFolder(directory), { left } = this;
      this.at = { account, session };
      const kept = left && left.account === account && left.session === session && (this.hooks.surface === 'panel' ? start !== null && directoryKey(start) === directoryKey(left.directory) : this.scope.workspace().some(entry => entry.directory === left.directory)) ? left : null;
      this.scope.begin(kept ? kept.directory : start);
      this.open = true;
      this.returning = kept?.plan ?? null;
      this.folded = kept?.folded ?? false;
      this.unfolded = kept?.unfolded ?? false;
      this.arriving = !kept || kept.plan !== null;
      this.ensure();
      this.changed();
    });
  }
  /** Back to the list from an open plan. */
  showList(): void {
    const { opened } = this;
    if (!opened) return;
    this.arriving = false; this.returning = null;
    this.batch(() => {
      for (const reader of this.readers) reader.leave();
      this.focus = [cardOf(opened.tool, opened.key), '[data-testid="tool-plans-heading"]', '[data-testid="surface-panel-heading"]'];
      this.changed();
    });
  }
  /** Back to the agents' plans. Everything in flight is retired. Nothing of the plan reading was touched, so it is as it was left. */
  close(): void {
    this.openspec?.stopSeeking();
    if (!this.open) return;
    const { opened } = this, { directory } = this.scope;
    const over = opened !== null && this.sections(this.hooks.language()).shown.some(({ tool, fold }) => tool === opened.tool && fold?.rows.some(row => row.key === opened.key));
    this.left = this.store !== null || directory === null || this.scope.problem !== null ? null
      : { account: this.at.account, session: this.at.session, directory, plan: opened ? { tool: opened.tool, key: opened.key } : this.returning, folded: this.folded || over, unfolded: this.unfolded };
    this.batch(() => {
      this.open = false;
      this.reset();
      this.scope.end();
      this.changed();
    });
    this.unwatch();
  }
  private reset(): void {
    this.lifetime++;
    this.store = null; this.focus = null; this.asked = false; this.arriving = false; this.returning = null; this.folded = this.unfolded = false;
    this.painted = { cards: [], whole: false };
    for (const reader of this.readers) reader.close();
  }
  /** The frame's caches were reset (another account, store or binding). */
  retire(): void { this.close(); this.left = null; this.stores.clear(); }
  dispose(): void { this.disposed = true; this.open = false; this.lifetime++; this.seen.dispose(); for (const reader of this.readers) reader.dispose(); this.unwatch(); }

  /** Open a listed plan. Whatever else is open is left. */
  private pick(tool: PlanningTool, key: string): void {
    const reader = this.readerOf(tool);
    if (!reader) return;
    this.arriving = false; this.returning = null;
    const whole = this.placement === 'board' && !this.planOpen;
    this.batch(() => {
      if (!reader.openRow(tool, key)) return;
      for (const other of this.readers) if (other !== reader) other.leave();
      // Its card is there when the reader comes back from it, however it was opened.
      if (reader.sections(this.hooks.language()).some(section => section.tool === tool && section.rows.some(row => row.key === key && row.note))) this.unfolded = true;
      // From the cards over the whole board, focus goes with the chosen card into the column beside its plan.
      this.focus = this.placement !== 'board' ? [TITLE] : whole ? [cardOf(tool, key)] : null;
      this.showHead = whole;
      this.changed();
    });
  }
  /** The board's own choice: another folder, or one of OpenSpec's registered repositories. */
  private chooseScope(id: string): void {
    const choice = this.scopeChoices()?.find(option => option.id === id);
    if (!choice) return;
    const { directory, store } = choice;
    this.batch(() => {
      this.reset();
      this.store = store;
      this.scope.begin(directory);
      if (store !== null) this.openspec?.chooseScope({ directory, store });
      this.ensure();
      this.changed();
    });
  }

  // -- from a plan ------------------------------------------------------------------------------

  /** The change this recorded document path lies in, or null when it is in none of the folders the host lists. */
  changeOf(path: string | undefined): PlanChange | null { return this.linksToChanges ? this.openspec!.changeOf(path) : null; }
  /** This plan's change is being looked for. */
  seekingFor(plan: string): boolean { return this.openspec?.seekingFor(plan) === true; }
  /** This plan's change is the one open. */
  openFor(plan: string): boolean { return this.open && this.openspec?.openFor(plan) === true; }
  /** Open the change a plan follows. What is shown stays until it was found; then its folder becomes the one shown. */
  openPlanChange(plan: string, change: PlanChange, still: () => boolean, opened?: () => void): void {
    if (!this.linksToChanges) return;
    this.openspec!.openPlanChange(plan, change, still, () => {
      const stays = this.open && this.store === null && this.scope.directory !== null && directoryKey(this.scope.directory) === directoryKey(change.directory);
      for (const reader of this.readers) if (reader !== this.openspec) { if (stays) reader.leave(); else reader.close(); }
      if (!stays) { this.lifetime++; this.store = null; this.folded = this.unfolded = false; this.scope.begin(change.directory); this.open = true; const { account, session } = this.hooks.context(); this.at = { account, session }; }
      this.focus = null; this.asked = false; this.arriving = false; this.returning = null;
      opened?.();
    });
  }
  /** The OpenSpec change a plan names, when this folder's list has it. */
  private openspecLink(name: string): (() => void) | null {
    const key = this.linksToChanges ? this.openspec!.rowNamed(name) : null;
    return key === null ? null : () => this.pick('openspec', key);
  }

  // -- Refresh ----------------------------------------------------------------------------------

  /** The one Refresh beside the list reads every tool again, and the plan open beside it. */
  refreshList(): void {
    this.batch(() => {
      if (this.scope.problem === 'not-known') this.scope.settle();
      this.hooks.tools.recheck();
      this.asked = true; this.arriving = false; this.returning = null;
      for (const reader of this.readers) if (reader.checked) reader.refreshList();
      // A change has a Refresh of its own beside what its command said.
      const { opened } = this;
      if (opened && opened.reader !== this.openspec && this.placement === 'board') opened.reader.refreshPlan(false);
      this.changed();
    });
  }
  private busy(): boolean {
    if (this.scope.problem === 'waiting') return true;
    const readers = new Set(this.listed().map(tool => this.readerOf(tool)!));
    return [...readers].some(reader => reader.listBusy) || (this.placement === 'board' && this.opened !== null && this.opened.reader !== this.openspec && this.opened.reader.planBusy);
  }
  /** Say once what came of a Refresh, when the last tool has answered. */
  private settleRefresh(): void {
    if (!this.asked || this.busy()) return;
    this.asked = false;
    const locale = this.hooks.language(), problem = this.readers.filter(reader => reader.checked).map(reader => reader.listProblem(locale)).find(text => text !== null);
    const text = problem ?? psay('refreshed', locale), news = this.opened?.reader.news?.(locale) ?? null;
    this.hooks.announce(news === null ? text : sentences([text, news], locale));
  }

  // -- painting ---------------------------------------------------------------------------------

  /** A scroll or another size of the frame brings other cards into view, and a frame seen again goes on where it stopped: one look for each animation frame. */
  private readonly moved = (): void => { this.look ??= requestAnimationFrame(() => { this.look = null; if (this.open && this.shown) this.drawCards(this.shown); }); };
  private watch(): void {
    document.addEventListener('scroll', this.moved, { capture: true, passive: true });
    window.addEventListener('resize', this.moved, { passive: true });
    document.addEventListener('visibilitychange', this.moved);
    const wide = this.hooks.wide;
    if (this.unsubscribe || !wide) return;
    this.wasWide = wide.matches();
    this.unsubscribe = wide.subscribe(() => { const now = wide.matches(); if (now !== this.wasWide) { this.wasWide = now; if (this.open) this.hooks.changed(); } });
  }
  private unwatch(): void {
    this.unsubscribe?.(); this.unsubscribe = null; this.wasWide = null;
    document.removeEventListener('scroll', this.moved, { capture: true });
    window.removeEventListener('resize', this.moved);
    document.removeEventListener('visibilitychange', this.moved);
    if (this.look !== null) cancelAnimationFrame(this.look);
    this.look = this.shown = null;
  }

  private scopeChoices(): (ScopeChoice & { directory: string; store: string | null })[] | null {
    if (this.hooks.surface === 'panel') return null;
    const { directory } = this.scope, found = this.openspec?.stores ?? null;
    if (directory !== null && found) this.stores.set(directoryKey(directory), found);
    const repositories = directory !== null && this.readable('openspec') ? this.stores.get(directoryKey(directory)) ?? [] : [];
    return [
      ...this.scope.workspace().map(entry => ({ id: JSON.stringify(['directory', entry.directory]), kind: entry.kind, label: entry.name, directory: entry.directory, store: null })),
      ...repositories.map(store => ({ id: JSON.stringify(['store', directory, store]), kind: 'repository' as const, label: store, directory: directory!, store })),
    ];
  }

  /** What the list shows of each tool, and what holds for none in particular. A tool this folder does not use has none, unless it is always shown. */
  private sections(locale: InterfaceLanguage): { shown: ToolSection[]; pending: boolean; notes: HTMLElement[]; unread: readonly string[] } {
    const { directory } = this.scope, listed = new Set(this.listed()), open = this.opened?.tool;
    const read = new Map(this.readers.filter(reader => reader.checked).flatMap(reader => reader.sections(locale)).map(section => [section.tool, section]));
    const shown: ToolSection[] = [];
    let pending = false;
    for (const tool of TOOLS_BY_NAME) {
      const section = read.get(tool);
      if (!section || (!listed.has(tool) && tool !== open)) continue;
      const always = this.hooks.tools.choice(tool).value === 'show', used = directory !== null && this.hooks.tools.uses(tool, directory) === true;
      const files = this.files.tools.includes(tool);
      if (section.state === 'none' ? always : section.state === 'read' || always || used || (section.state === 'failed' && !files)) shown.push(section);
      else if (section.state === 'reading') pending = true;
    }
    const asked = this.store === null && this.files.checked && this.files.tools.some(tool => listed.has(tool)), failed = asked ? this.files.listProblem(locale) : null;
    // The plans of the tools that keep files are read together: one line for all of them. It names those known to be used here,
    // unless they are all there is; a first read that failed says nothing about which they are.
    const known = shown.filter(section => this.files.tools.includes(section.tool)), names = known.length < shown.length ? known.map(section => TOOL_NAMES[section.tool]) : [];
    const notes = failed === null ? [] : [note('tool-plans-failed', names.length ? colon(nameList(names, locale), failed, locale) : failed)];
    const unread = asked ? this.files.unread(locale) : [];
    return { shown, pending, notes, unread };
  }

  /** What the open reading draws, or null when nothing is shown. `lead`: the board's way back to agents' plans, first in whatever is shown. */
  render(locale: InterfaceLanguage, lead: HTMLElement | null = null): ToolPlansParts | null {
    if (!this.open) return null;
    this.watch();
    for (const reader of this.readers) reader.beforePaint?.();
    const { placement, opened } = this, { shown, pending, notes, unread } = this.sections(locale), all = orderedCards(shown), cards = all.filter(({ row }) => !row.note), texts = all.filter(({ row }) => row.note);
    this.painted = { cards, whole: !pending && !shown.some(section => section.state === 'reading') };
    const part = (kind: string, ...children: HTMLElement[]) => {
      const box = document.createElement('div');
      box.className = 'ap-tool-plans';
      box.dataset.testid = `tool-plans-${kind}`;
      box.dataset.placement = placement;
      box.append(...children);
      return box;
    };
    const corner = placement === 'rail' && !opened ? document.createElement('div') : null;
    if (corner) corner.className = 'ap-tool-plans ap-tp-line-corner';
    const list = () => {
      const { directory, problem } = this.scope, options = this.scopeChoices();
      return part('listing', toolPlanList({
        placement, beside: placement === 'board' && opened !== null, sections: shown, cards, texts, pending, notes, unread, busy: this.busy(), asked: this.asked, foldOpen: this.folded, textsOpen: this.unfolded, drawn: CARD_DRAWINGS, open: opened && { tool: opened.tool, key: opened.key },
        scope: {
          problem, options, value: directory === null ? null : JSON.stringify(this.store === null ? ['directory', directory] : ['store', directory, this.store]),
          label: this.store ?? this.scope.label, kind: this.store !== null ? 'repository' : this.scope.worktree ? 'worktree' : 'project',
        },
      }, {
        refresh: () => this.refreshList(), scope: id => this.chooseScope(id), pick: (tool, key) => this.pick(tool, key),
        fold: open => { this.folded = open; this.arriving = false; this.returning = null; if (open) for (const tool of this.listed()) this.readerOf(tool)?.openFold?.(); },
        foldTexts: open => { this.unfolded = open; this.arriving = false; this.returning = null; },
      }, locale, { lead, corner }));
    };
    const detail = opened ? (() => {
      const frame: PlanFrame = { placement, all: () => this.showList() }, box = part('plan');
      if (placement === 'board-narrow' && lead) box.append(lead);
      box.append(opened.reader.renderPlan(locale, frame));
      return box;
    })() : null;
    // With nothing open the cards have the whole board; beside an open plan they are its column.
    return detail && placement === 'board' ? { column: list(), detail, corner } : { column: null, detail: detail ?? list(), corner };
  }

  /**
   * With the list painted, read the next plan a card can draw: one of the first, else one whose picture is in the frame or up to
   * half a frame below it. One at a time, never beside another read of the reader's, and not while no one sees the frame. What was
   * read once is not asked for again until the list is, so a repaint reads nothing.
   */
  private drawCards(root: HTMLElement): void {
    if (document.visibilityState === 'hidden' || this.scope.problem !== null || this.arriving || !this.painted.whole || (this.placement !== 'board' && this.planOpen)) return;
    if (this.busy() || this.readers.some(reader => reader.cardBusy || reader.planBusy)) return;
    const { cards } = this.painted, lacks = ({ row }: PlanCard) => row.draws === true && row.drawing === undefined, read = ({ tool, row }: PlanCard) => this.readerOf(tool)?.readCard(tool, row.key) === true;
    if (cards.slice(0, CARD_DRAWINGS).some(card => lacks(card) && read(card)) || this.readers.reduce((sum, reader) => sum + reader.cardsAsked, 0) >= CARD_READS) return;
    const further = new Map(cards.slice(CARD_DRAWINGS).filter(lacks).map(card => [rowKey(card.tool, card.row.key), card]));
    if (!further.size) return;
    for (const picture of root.querySelectorAll<HTMLElement>('[data-testid="tool-plans-cards"] .ap-tp-thumb[data-counted]')) {
      const card = further.get(picture.closest<HTMLElement>('[data-testid="tool-plans-row"]')?.dataset.focusKey ?? '');
      // Where cards stand in one column those further down have no picture, so nothing is read for them.
      const at = card && picture.getClientRects()[0];
      if (at && at.bottom > 0 && at.top < innerHeight * 1.5 && read(card)) return;
    }
  }

  /**
   * Beside an open plan its card is in view: once when the plan opens or the column comes back, and again only while the list is
   * still being read and the reader has not scrolled it. Nothing but the column scrolls, and focus stays.
   */
  private revealCard(root: HTMLElement): void {
    const { opened } = this, column = this.open && opened ? root.querySelector<HTMLElement>('.ap-tool-plans-column') : null;
    if (!column || !opened) { this.marked = null; return; }
    // The switch and the folder stay at the column's top: a card, or a control under focus, has the room below them.
    const lead = column.querySelector<HTMLElement>('.ap-tp-list-top')?.offsetHeight ?? 0;
    column.style.scrollPaddingTop = `${lead + CARD_EDGE}px`;
    const plan = rowKey(opened.tool, opened.key);
    if (this.marked?.plan !== plan) this.marked = { plan, top: column.scrollTop, settled: false };
    const { marked } = this;
    if (marked.settled) return;
    if (Math.abs(column.scrollTop - marked.top) > 1) { marked.settled = true; return; }
    const card = column.querySelector<HTMLElement>(cardOf(opened.tool, opened.key));
    if (card) {
      const at = card.getBoundingClientRect(), box = column.getBoundingClientRect(), top = Math.max(box.top, 0) + Math.max(lead, CARD_EDGE), bottom = Math.min(box.bottom, innerHeight) - CARD_EDGE;
      const by = at.top < top || at.height > bottom - top ? at.top - top : Math.max(0, at.bottom - bottom);
      if (by) column.scrollTop += by;
    }
    marked.top = column.scrollTop;
    marked.settled = this.painted.whole;
  }

  /** The frame attached its paint: a move of the reader's puts focus where it led. */
  afterPaint(root: HTMLElement): void {
    const wanted = this.focus, { showHead } = this;
    this.focus = null; this.showHead = false;
    this.revealCard(root);
    if (!this.open) return;
    this.shown = root;
    this.drawCards(root);
    for (const reader of this.readers) if (reader.afterPaint(root)) return;
    for (const selector of wanted ?? []) {
      const found = root.querySelector<HTMLElement>(selector);
      if (found) { found.focus(); break; }
    }
    if (showHead) root.querySelector<HTMLElement>(TITLE)?.scrollIntoView({ block: 'nearest' });
  }
}
