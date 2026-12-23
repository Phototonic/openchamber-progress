// The frame's Beads reading: which epic is open, what was read of it, and the parts the surfaces paint. Beside the plan
// reading and the OpenSpec one, keyed and retired like the latter; it writes nothing anywhere and has no storage handle.
//
// Reads happen only when the reader opens the list or an epic, or refreshes. What was read stays on screen while it is read
// again, so a Refresh moves nothing; it is dropped as soon as it can no longer be shown to be this project's.
import { beadsEnabled, beadsIssueKey, beadsStoreKey, type BeadsGraphReply, type BeadsReason, type BeadsRootsReply, type BeadsStore, type BeadsStoreId } from '../../shared/beads.ts';
import { BeadsKeys, beadsTree, nodeName, type BeadsTree } from './beads.ts';
import { bsay, failureText, problemsOf } from './beads-copy.ts';
import { issueDrafts } from './beads-draft.ts';
import { epicsView, EPICS_VIEW_CSS } from './beads-epics-view.ts';
import { listView, LIST_VIEW_CSS } from './beads-list-view.ts';
import { mapView, BEADS_MAP_CSS } from './beads-map-view.ts';
import { DETAILS_CSS } from './beads-details.ts';
import { composeDraft, type DraftCalls } from './compose-draft.ts';
import type { InterfaceLanguage } from './i18n.ts';
import { ReadingGate, type ReadingContext, type RetireReason } from './openspec.ts';
import { listedFolder, type Placement, type WorkspaceEntry } from './openspec-shell.ts';
import { surfaceViewSwitch } from './plan-header.ts';
import { readBeadsGraph, readBeadsRoots, type BeadsFailureReason, type BeadsRead, type ServiceHost } from './source.ts';

export type { Placement } from './openspec-shell.ts';
export type BeadsViewName = 'map' | 'list';

/** What was last read of one thing, kept while it is read again and after a read that failed. */
export interface Held<T> { reply: T | null; at: number; busy: boolean; failed: BeadsFailureReason | null }
const unread = <T>(): Held<T> => ({ reply: null, at: 0, busy: true, failed: null });

export interface EpicScope {
  /** The host's name of the folder read. */
  label: string;
  /** Not known to be a project's own folder: a linked worktree, also one the host no longer lists. */
  worktree: boolean;
  directory: string | null;
  unavailable: 'not-known' | 'removed' | null;
  /** The board's choice; on the rail the folder is the session's. */
  options: readonly WorkspaceEntry[] | null;
  choose(directory: string): void;
}
export interface EpicReading {
  /** Account, store and exact issue: what a view keeps of one epic never meets another's. */
  readonly key: string;
  readonly id: string;
  /** Its title as last read. */
  readonly name: string;
  readonly read: Held<BeadsGraphReply>;
  /** What is shown, read at `treeAt`: the last reading that could be shown, null when there is none or it is this project's no more. */
  readonly tree: BeadsTree | null;
  readonly treeAt: number;
  /** The list was read in full and does not hold this id. */
  readonly gone: boolean;
  /** The selected issue left the epic with the last reading. */
  readonly lost: boolean;
  readonly view: BeadsViewName;
  /** The one selected issue, the same in Map and List. */
  readonly selected: string | null;
}
export interface BeadsCalls extends DraftCalls {
  back(): void;
  /** Back to the list of epics from an open one. */
  epics(): void;
  /** Read the open epic, or the list, once more. */
  refresh(): void;
  refreshList(): void;
  choose(id: string, name: string): void;
  openFinished(): void;
  setView(view: BeadsViewName): void;
  /** `quiet`: the caller repaints its own part. `focus`: move focus to the issue once painted. */
  select(id: string | null, how?: { quiet?: boolean; focus?: boolean }): void;
}
export interface BeadsSlot {
  readonly locale: InterfaceLanguage;
  readonly placement: Placement;
  readonly calls: BeadsCalls;
  readonly scope: EpicScope;
  readonly epics: Held<BeadsRootsReply>;
  /** Finished epics, read only once opened. */
  readonly finished: Held<BeadsRootsReply> | null;
  readonly epic: EpicReading | null;
  /** Why the reader is back on the list. */
  readonly replaced: boolean;
}
export interface EpicSlot extends BeadsSlot { readonly epic: EpicReading }
/** What a view may hold between paints. `sync` runs before every paint, with the epic when this view shows it. */
export interface BeadsViewModule {
  render(slot: EpicSlot): HTMLElement;
  sync?(epic: EpicReading | null): void;
  refreshed?(): void;
  retire?(): void;
}

export const BEADS_CSS = `
.ap-beads{display:flex;flex-direction:column;gap:12px;min-width:0}
/* Back and the heading share a line: an epic's own heading follows. */
.ap-surface-panel[data-beads]{display:grid;grid-template-columns:auto minmax(0,1fr);align-items:center;column-gap:6px}
.ap-surface-panel[data-beads]>.ap-beads{grid-column:1/-1;margin-top:4px}
.ap-surface-panel[data-beads]>.ap-h{margin:0}
.ap-board.ap-beads-board>.ap-plan-list.ap-beads-column{display:flex;flex-direction:column;gap:12px;margin-inline:-6px;padding-inline:6px}
.ap-board.ap-beads-board .ap-beads-empty{min-height:8rem}
.ap-beads .ap-surface-view-switch{width:100%}
${EPICS_VIEW_CSS}${LIST_VIEW_CSS}${DETAILS_CSS}${BEADS_MAP_CSS}`;

export interface BeadsHooks {
  /** A proxy whose requests are refused once `current` is false. */
  service(current: () => boolean): ServiceHost;
  health(): { readonly beadsIssues?: unknown } | null;
  /** As for OpenSpec changes: the account, the rail's session and folder, and the host's settled workspace list (null while it loads). */
  context(): { account: string | null; session: string | null; directory: string | null; workspace: readonly WorkspaceEntry[] | null };
  changed(): void;
  announce(text: string): void;
  /** Host compose in append mode. */
  compose(text: string): Promise<void>;
  language(): InterfaceLanguage;
  wide?: { matches(): boolean; subscribe(listener: () => void): () => void };
  now?(): number;
  surface: 'panel' | 'page';
}

interface EpicState { key: string; id: string; name: string; store: BeadsStoreId; keys: BeadsKeys; read: Held<BeadsGraphReply>; tree: BeadsTree | null; treeAt: number; gone: boolean; lost: boolean; selected: string | null }

/** A refused store that says nothing about whose data it is: what was read stays, with the reason above it. */
const PASSING: ReadonlySet<BeadsReason> = new Set(['store-changing', 'copy-failed', 'version-check-failed']);
const rootsKey = (closed: boolean): string => JSON.stringify(['roots', closed]);
const stillOurs = (store: BeadsStore): boolean => store.state === 'ready' || (store.state === 'refused' && PASSING.has(store.reason));

export class BeadsReading {
  private readonly hooks: BeadsHooks;
  private readonly gate = new ReadingGate();
  private open = false;
  private directory: string | null = null;
  private frameDirectory: string | null = null;
  private settledWorkspace: readonly WorkspaceEntry[] = [];
  private scopeName = '';
  private scopeProblem: EpicScope['unavailable'] = null;
  private roots: Held<BeadsRootsReply> = unread();
  private finished: Held<BeadsRootsReply> | null = null;
  private epic: EpicState | null = null;
  private replaced = false;
  /** Kept while the reading is open, so the next epic opens in the view the reader left. */
  private view: BeadsViewName = 'map';
  /** Where focus goes after the next paint: the first of these that is painted. */
  private focus: string[] | null = null;
  private onBack: (() => void) | null = null;
  private disposed = false;
  private unsubscribe: (() => void) | null = null;
  private wasWide: boolean | null = null;
  /** Why readings were retired, oldest first. Held in memory for tests and never stored. */
  readonly retired: RetireReason[] = [];

  constructor(hooks: BeadsHooks) { this.hooks = hooks; }

  /** The entry is offered: the service advertises Beads reading. */
  get available(): boolean { return !this.disposed && beadsEnabled(this.hooks.health()); }
  get checked(): boolean { return this.open; }
  get epicOpen(): boolean { return this.open && this.epic !== null; }
  get placement(): Placement { return this.hooks.surface === 'panel' ? 'rail' : this.hooks.wide?.matches() === false ? 'board-narrow' : 'board'; }
  entryText(locale: InterfaceLanguage) { return { entry: bsay('entry', locale), hint: bsay('entryHint', locale) }; }
  attach(surface: { back?(): void }): void { this.onBack = surface.back ?? null; }

  // -- context ----------------------------------------------------------------------------------

  /** The host's list as it last settled: while it loads, no folder is known to be gone. */
  private workspace(): readonly WorkspaceEntry[] { return this.settledWorkspace = this.hooks.context().workspace ?? this.settledWorkspace; }
  private readingContext(): ReadingContext {
    const { account, session } = this.hooks.context();
    return { account, session, directory: this.directory, store: null, workspace: this.workspace().map(entry => entry.directory) };
  }
  /** Only a folder the host lists is read, in the host's own spelling. */
  private settleScope(): void {
    const entry = this.directory !== null ? listedFolder(this.workspace(), this.directory) : undefined;
    this.scopeProblem = entry ? null : 'not-known';
    if (entry) { this.directory = entry.directory; this.scopeName = entry.name; }
    // Held under that spelling, so the next observation is not mistaken for a move.
    this.gate.observe(this.readingContext());
  }

  /**
   * Offer the frame's context as it is now: on every paint, and before a reply is accepted. Another account or session closes
   * the reading; another folder or workspace list drops what was read and reads the list again; a folder the host stopped
   * listing says so and reads nothing.
   */
  observe(): RetireReason | null {
    if (this.disposed || !this.open) return null;
    if (!this.available) { this.close(); return null; }
    const reason = this.gate.observe(this.readingContext());
    if (reason === 'account' || reason === 'session') { this.retired.push(reason); this.close(); return reason; }
    const { directory } = this.hooks.context();
    const moved = this.hooks.surface === 'panel' && directory !== this.frameDirectory;
    if (!moved && !reason) return null;
    const why = moved ? 'worktree' : reason!;
    this.retired.push(why);
    this.drop();
    if (moved) { this.frameDirectory = this.directory = directory; this.settleScope(); }
    else if (why === 'worktree-removed') this.scopeProblem = 'removed';
    else if (this.scopeProblem !== 'removed') this.settleScope();
    if (this.scopeProblem === null) this.readRoots(false);
    this.hooks.changed();
    return why;
  }

  /** Forget what was read and drop every reply still on its way. */
  private drop(): void {
    this.gate.retire();
    this.roots = unread(); this.finished = null; this.epic = null; this.replaced = false; this.focus = null;
    for (const module of [listView, mapView, issueDrafts]) module.retire?.();
  }

  /** The folder the board starts on: the one the host lists that is this directory, else the first it lists. */
  defaultDirectory(directory: string | null): string | null {
    const workspace = this.workspace();
    return (directory !== null ? listedFolder(workspace, directory) : undefined)?.directory ?? workspace[0]?.directory ?? null;
  }

  // -- opening and closing ----------------------------------------------------------------------

  /** Show the list of epics of `directory`; with an epic open this returns to the list. */
  show(directory: string | null): void {
    if (!this.available) return;
    if (this.open) { this.showEpics(); return; }
    this.frameDirectory = this.hooks.context().directory;
    this.directory = directory;
    this.settleScope();
    this.open = true;
    this.view = 'map';
    if (this.scopeProblem === null) this.readRoots(false);
    this.hooks.changed();
  }
  close(): void {
    if (!this.open) return;
    this.open = false;
    this.drop();
    this.directory = null; this.scopeProblem = null;
    this.unwatch();
    this.hooks.changed();
  }
  /** The frame's caches were reset (another account, store or binding). */
  retire(): void { this.close(); }
  dispose(): void { this.disposed = true; this.open = false; this.drop(); this.unwatch(); }

  private showEpics(): void {
    if (!this.epic) return;
    const { id } = this.epic;
    this.closeEpic();
    this.focus = [`[data-testid="beads-epic-row"][data-focus-key="${CSS.escape(id)}"]`, '[data-testid="beads-heading"]', '[data-testid="surface-panel-heading"]'];
    this.hooks.changed();
  }
  private closeEpic(): void {
    if (this.epic) this.gate.begin(this.epic.key); // its reply, if one is on its way, is late now
    this.epic = null;
    for (const module of [listView, mapView, issueDrafts]) module.retire?.();
  }

  // -- reads ------------------------------------------------------------------------------------

  private now(): number { return (this.hooks.now ?? Date.now)(); }
  private request() { return { directory: this.directory!, listed: this.workspace().map(entry => entry.directory) }; }
  /** Run one read; its reply counts only while its ticket stands in the context as it is when it arrives. */
  private read<T>(key: string, send: (host: ServiceHost) => Promise<BeadsRead<T>>, done: (result: BeadsRead<T>) => void): void {
    const ticket = this.gate.begin(key);
    void send(this.hooks.service(ticket.live)).then(result => {
      if (this.disposed) return;
      this.observe();
      if (!ticket.live()) return;
      done(result);
      this.hooks.changed();
    });
  }
  private settle<T>(held: Held<T>, result: BeadsRead<T>): Held<T> {
    return result.ok ? { reply: result.reply, at: this.now(), busy: false, failed: null } : { ...held, busy: false, failed: result.reason };
  }

  private readRoots(closed: boolean, asked = false): void {
    if (this.directory === null || this.scopeProblem !== null) return;
    if (closed) this.finished = { ...this.finished ?? unread<BeadsRootsReply>(), busy: true }; else this.roots = { ...this.roots, busy: true };
    this.read(rootsKey(closed), host => readBeadsRoots(host, this.hooks.health(), { ...this.request(), ...(closed ? { closed: true } : {}) }), result => {
      const store = result.ok ? result.reply.store : null;
      if (closed) {
        this.finished = this.settle(this.finished!, result);
        // Finished epics of another store than the list: the list is the older reading.
        if (!this.roots.busy && this.apart(this.roots.reply?.store, store)) this.readRoots(false);
        return;
      }
      this.roots = this.settle(this.roots, result);
      if (!result.ok && this.apart(this.roots.reply?.store, this.finished?.reply?.store ?? null)) this.roots = { ...this.roots, reply: null };
      if (this.finished && store) {
        if (!stillOurs(store)) { this.gate.begin(rootsKey(true)); this.finished = null; }
        else if (this.apart(this.finished.reply?.store, store)) { this.finished = null; this.readRoots(true); }
      }
      // The epic beside the list was read from a store that is not this project's any more.
      if (this.epic && store && (store.state === 'ready' ? !this.sameStore(store.id) : !stillOurs(store))) { this.closeEpic(); this.replaced = store.state === 'ready'; }
      if (asked) this.report(result, result.ok ? result.reply : null);
    });
  }
  private account(): string { return this.hooks.context().account ?? ''; }
  /** Two readings of two different stores. A refused or missing store is not told apart here. */
  private apart(a: BeadsStore | null | undefined, b: BeadsStore | null): boolean { return a?.state === 'ready' && b?.state === 'ready' && beadsStoreKey('', a.id) !== beadsStoreKey('', b.id); }
  private sameStore(id: BeadsStoreId): boolean { return !!this.epic && beadsStoreKey('', this.epic.store) === beadsStoreKey('', id); }

  private readEpic(epic: EpicState, asked = false): void {
    epic.read = { ...epic.read, busy: true };
    this.read(epic.key, host => readBeadsGraph(host, this.hooks.health(), { ...this.request(), store: epic.store, root: epic.id }), result => {
      if (this.epic !== epic) return;
      if (!result.ok && result.reason === 'conflict') {
        // Another store answers for this folder now: nothing read before is this project's.
        this.closeEpic();
        this.finished = null;
        this.replaced = true;
        this.roots = unread();
        this.readRoots(false);
        this.hooks.announce(bsay('replaced', this.hooks.language()));
        return;
      }
      epic.read = this.settle(epic.read, result);
      if (result.ok) this.accept(epic, result.reply);
      if (asked) this.report(result, result.ok ? result.reply : null, epic);
    });
  }
  private accept(epic: EpicState, reply: BeadsGraphReply): void {
    if (reply.result.state === 'read') {
      const was = epic.selected === null ? undefined : epic.tree?.byId.get(epic.selected);
      epic.tree = beadsTree(reply.result.graph, epic.keys);
      epic.treeAt = epic.read.at;
      epic.name = nodeName(epic.tree.root);
      epic.gone = false;
      // A link may still name an id that Beads no longer lists: the issue that was open is gone all the same.
      const now = was && epic.tree.byId.get(was.id);
      epic.lost = !!was && (!now || (now.missing !== null && was.missing === null));
      if (epic.lost) epic.selected = null;
    } else if (reply.result.state === 'root-not-listed') {
      epic.tree = null; epic.selected = null; epic.gone = true;
      // The list still offers what is gone.
      this.readRoots(false);
    } else if (!stillOurs(reply.store)) { epic.tree = null; epic.selected = null; }
  }
  /** Say once what came of a Refresh the reader asked for. */
  private report(result: BeadsRead<unknown>, reply: BeadsRootsReply | BeadsGraphReply | null, epic?: EpicState): void {
    const locale = this.hooks.language();
    const problem = reply && problemsOf(reply.completeness.reasons, reply.store, locale)[0];
    this.hooks.announce(!result.ok ? failureText(result.reason, locale) : problem ? problem.text
      : bsay(reply?.store.state === 'none' ? 'none' : epic?.gone ? 'rootGone' : epic?.lost ? 'selectedGone' : 'refreshed', locale));
  }

  /** On the wide board one Refresh, beside the list, reads the list and the open epic. */
  refresh(): void { if (this.epic && this.placement !== 'board') this.reread(() => { this.readEpic(this.epic!, true); mapView.refreshed?.(); }); else this.refreshList(); }
  refreshList(): void { this.reread(() => { 
      const beside = this.placement === 'board' ? this.epic : null;
      this.replaced = false;
      this.readRoots(false, !beside);
      if (this.finished) this.readRoots(true);
      if (beside) { this.readEpic(beside, true); mapView.refreshed?.(); }
    }); }
  private reread(run: () => void): void {
    if (this.disposed || !this.open || this.scopeProblem === 'removed') return;
    if (this.scopeProblem !== null) this.settleScope();
    if (this.scopeProblem === null) run();
    this.hooks.changed();
  }

  private choose(id: string, name: string): void {
    const listed = [this.roots, this.finished].map(held => held?.reply).find(reply => reply?.roots.some(root => root.issue.id === id));
    if (!listed || listed.store.state !== 'ready') return;
    if (this.epic?.id !== id) {
      this.closeEpic();
      this.replaced = false;
      const { id: store } = listed.store;
      const key = beadsIssueKey(this.account(), store, id);
      this.epic = { key, id, name, store, keys: new BeadsKeys(key), read: unread(), tree: null, treeAt: 0, gone: false, lost: false, selected: null };
      this.readEpic(this.epic);
      if (this.placement !== 'board') this.focus = ['[data-testid="beads-chooser"] .oc-sdk-trigger', '[data-testid="beads-epic-name"]'];
    }
    this.hooks.changed();
  }
  /** The board's own choice of folder. What was read belongs to the one it was read for. */
  private chooseScope(directory: string): void {
    if (this.hooks.surface === 'panel' || !listedFolder(this.workspace(), directory)) return;
    this.drop();
    this.directory = directory;
    this.settleScope();
    this.readRoots(false);
    this.hooks.changed();
  }
  private select(id: string | null, how: { quiet?: boolean; focus?: boolean } = {}): void {
    const epic = this.epic;
    if (!epic || (id !== null && !epic.tree?.byId.has(id))) return;
    epic.selected = id;
    epic.lost = false;
    if (how.focus && id !== null) this.focus = [`[data-testid="beads-row"][data-focus-key="${epic.tree!.byId.get(id)!.key}"]`];
    if (!how.quiet) this.hooks.changed();
  }

  // -- painting ---------------------------------------------------------------------------------

  private watch(): void {
    const wide = this.hooks.wide;
    if (this.unsubscribe || !wide) return;
    this.wasWide = wide.matches();
    this.unsubscribe = wide.subscribe(() => { const now = wide.matches(); if (now !== this.wasWide) { this.wasWide = now; if (this.open) this.hooks.changed(); } });
  }
  private unwatch(): void { this.unsubscribe?.(); this.unsubscribe = null; this.wasWide = null; }

  private slot(locale: InterfaceLanguage): BeadsSlot {
    const epic = this.epic, entry = this.directory !== null ? listedFolder(this.workspace(), this.directory) : undefined;
    return {
      locale, placement: this.placement, epics: this.roots, finished: this.finished, replaced: this.replaced,
      scope: {
        directory: this.directory, unavailable: this.scopeProblem, options: this.hooks.surface === 'panel' ? null : this.workspace(), choose: directory => this.chooseScope(directory),
        label: entry?.name ?? this.scopeName, worktree: entry?.kind !== 'project',
      },
      epic: epic && { ...epic, view: this.view },
      calls: {
        announce: text => { if (!this.disposed) this.hooks.announce(text); }, composeDraft: text => composeDraft(this.hooks.compose, text),
        back: () => { this.close(); this.onBack?.(); },
        epics: () => this.showEpics(), refresh: () => this.refresh(), refreshList: () => this.refreshList(),
        choose: (id, name) => this.choose(id, name),
        openFinished: () => { if (!this.finished) { this.readRoots(true); this.hooks.changed(); } },
        setView: view => { if (this.view !== view) { this.view = view; this.hooks.changed(); } },
        select: (id, how) => { if (this.epic === epic) this.select(id, how); },
      },
    };
  }

  /** The two columns of the wide board; elsewhere `column` is null and the detail holds whichever part is shown. */
  render(locale: InterfaceLanguage): { column: HTMLElement | null; detail: HTMLElement } | null {
    if (!this.open) return null;
    this.watch();
    const slot = this.slot(locale), epic = slot.epic;
    mapView.sync?.(epic?.view === 'map' ? epic : null);
    listView.sync?.(epic?.view === 'list' ? epic : null);
    const part = (kind: string, ...children: HTMLElement[]) => {
      const box = document.createElement('div');
      box.className = 'ap-beads';
      box.dataset.testid = `beads-${kind}`;
      box.dataset.placement = slot.placement;
      box.append(...children);
      return box;
    };
    const list = () => part('epics', epicsView.renderEpics(slot));
    const detail = epic ? (() => {
      const shown: EpicSlot = { ...slot, epic }, header = epicsView.renderHeader(shown);
      if (!epic.tree) return part('epic', header);
      return part('epic', header,
        surfaceViewSwitch(epic.view, view => slot.calls.setView(view === 'map' ? 'map' : 'list'), locale, false, undefined, { modes: ['map', 'list'], label: bsay('epicView', locale) }),
        (epic.view === 'map' ? mapView : listView).render(shown));
    })() : null;
    if (slot.placement !== 'board') return { column: null, detail: detail ?? list() };
    // Without a store that was read there is no epic to choose; while it is being read there may be one.
    const choosable = !slot.scope.unavailable && (this.roots.reply ? this.roots.reply.store.state === 'ready' : !this.roots.failed);
    const empty = () => { const box = part('empty', ...(choosable ? [epicsView.renderEmpty(locale)] : [])); box.classList.add('ap-beads-empty'); return box; };
    return { column: list(), detail: detail ?? empty() };
  }

  /** The frame attached its paint: a move of the reader's puts focus where it led. */
  afterPaint(root: HTMLElement): void {
    const wanted = this.focus;
    this.focus = null;
    if (!this.open || !wanted) return;
    for (const selector of wanted) {
      const found = root.querySelector<HTMLElement>(selector);
      if (found) { found.focus(); return; }
    }
  }
}
