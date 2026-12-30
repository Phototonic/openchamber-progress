// The reader of Beads: the epics of a folder, the one that is open and what was read of it. The shell of Project plans
// (project-plans-shell.ts) owns the folder, the list and which plan is open; this reader writes nothing anywhere.
//
// Reads happen only when the reader opens the list or an epic, or refreshes. What was read stays on screen while it is read
// again, so a Refresh moves nothing; it is dropped as soon as it can no longer be shown to be this project's.
import { beadsEnabled, beadsIssueKey, beadsStoreKey, type BeadsGraphReply, type BeadsReason, type BeadsRootsReply, type BeadsStore, type BeadsStoreId } from '../../shared/beads.ts';
import { BeadsKeys, beadsTree, nodeName, type BeadsTree } from './beads.ts';
import { bsay, failureText, problemsOf } from './beads-copy.ts';
import { issueDrafts } from './beads-draft.ts';
import { epicRow, epicsSection, renderEpicHeader } from './beads-epics-view.ts';
import { listView } from './beads-list-view.ts';
import { mapView } from './beads-map-view.ts';
import type { CopyResult } from './clipboard.ts';
import { composeDraft, type DraftCalls } from './compose-draft.ts';
import type { InterfaceLanguage } from './i18n.ts';
import type { RetireReason } from './openspec.ts';
import { surfaceViewSwitch, withViews } from './plan-header.ts';
import type { PlanningTool } from './planning-tools.ts';
import { PLAN_RANK, type PlanRow, type ToolSection } from './project-plans-list.ts';
import { escapeCloses, type PlanFrame } from './project-plans-parts.ts';
import type { ToolReading } from './project-plans-reading.ts';
import { ReadingScope, settled, unread, type FrameContext, type Held } from './project-plans-scope.ts';
import { readBeadsGraph, readBeadsRoots, type BeadsRead, type ServiceHost } from './source.ts';

export type BeadsViewName = 'map' | 'list';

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
  /** Read the open epic once more. */
  refresh(): void;
  setView(view: BeadsViewName): void;
  /** `quiet`: the caller repaints its own part. `focus`: move focus to the issue once painted. */
  select(id: string | null, how?: { quiet?: boolean; focus?: boolean }): void;
}
export interface EpicSlot {
  readonly locale: InterfaceLanguage;
  readonly frame: PlanFrame;
  readonly calls: BeadsCalls;
  readonly epics: Held<BeadsRootsReply>;
  readonly epic: EpicReading;
  /** The switch of the epic's views, for the map's toolbar. */
  readonly viewSwitch?: HTMLElement;
}
/** What a view may hold between paints. `sync` runs before every paint, with the epic when this view shows it. */
export interface BeadsViewModule {
  render(slot: EpicSlot): HTMLElement;
  sync?(epic: EpicReading | null): void;
  refreshed?(): void;
  retire?(): void;
  /** Closes the details open on its map. False when none are. */
  close?(): boolean;
}

export interface BeadsHooks {
  /** A proxy whose requests are refused once `current` is false. */
  service(current: () => boolean): ServiceHost;
  health(): { readonly beadsIssues?: unknown } | null;
  /** As for OpenSpec changes: the account, the rail's session and folder, and the host's settled workspace list (null while it loads). */
  context(): FrameContext;
  changed(): void;
  announce(text: string): void;
  /** Host compose in append mode. */
  compose(text: string): Promise<void>;
  copyText(text: string): Promise<CopyResult>;
  language(): InterfaceLanguage;
  now?(): number;
  surface: 'panel' | 'page';
}

interface EpicState { key: string; id: string; name: string; store: BeadsStoreId; keys: BeadsKeys; read: Held<BeadsGraphReply>; tree: BeadsTree | null; treeAt: number; gone: boolean; lost: boolean; selected: string | null }

/** A refused store that says nothing about whose data it is: what was read stays, with the reason above it. */
const PASSING: ReadonlySet<BeadsReason> = new Set(['store-changing', 'copy-failed', 'version-check-failed']);
const CARD = 'card';
const rootsKey = (closed: boolean): string => JSON.stringify(['roots', closed]);
const stillOurs = (store: BeadsStore): boolean => store.state === 'ready' || (store.state === 'refused' && PASSING.has(store.reason));

export class BeadsReading implements ToolReading {
  readonly tools: readonly PlanningTool[] = ['beads'];
  private readonly hooks: BeadsHooks;
  readonly scope: ReadingScope;
  private open = false;
  private roots: Held<BeadsRootsReply> = unread();
  /** Finished epics, read only once opened. */
  private finished: Held<BeadsRootsReply> | null = null;
  private epic: EpicState | null = null;
  /** Why the reader is back on the list. */
  private replaced = false;
  /** Kept while the reading is open, so the next epic opens in the view the reader left. */
  private view: BeadsViewName = 'map';
  /** The issue that focus goes to with the next paint. */
  private focus: string | null = null;
  /** What was read for the cards of this list, by the epic's id; null where nothing could be. Asked once each. */
  private readonly trees = new Map<string, BeadsTree | null>();
  private readonly treeAsked = new Set<string>();
  private treeNow: string | null = null;
  private disposed = false;

  constructor(hooks: BeadsHooks) { this.hooks = hooks; this.scope = new ReadingScope(hooks.surface, () => hooks.context()); }

  get available(): boolean { return !this.disposed && beadsEnabled(this.hooks.health()); }
  get checked(): boolean { return this.open; }
  get listBusy(): boolean { return this.open && (this.roots.busy || this.finished?.busy === true); }
  get planBusy(): boolean { return this.epic?.read.busy === true; }
  get cardBusy(): boolean { return this.treeNow !== null; }
  get cardsAsked(): number { return this.treeAsked.size; }
  get retired(): readonly RetireReason[] { return this.scope.retired; }
  get opened(): { tool: PlanningTool; key: string; row: PlanRow } | null {
    const { epic } = this;
    if (!this.open || !epic) return null;
    const root = this.listed(epic.id)?.root;
    return { tool: 'beads', key: epic.id, row: root ? { ...epicRow(root, this.hooks.language()), title: epic.name } : { key: epic.id, title: epic.name, word: null, count: null, rank: PLAN_RANK.untouched } };
  }

  // -- context ----------------------------------------------------------------------------------

  /**
   * Offer the frame's context as it is now: on every paint, and before a reply is accepted. Another account or session closes
   * the reading; another folder or workspace list drops what was read and reads the list again; a folder the host stopped
   * listing says so and reads nothing.
   */
  observe(): RetireReason | null {
    if (this.disposed || !this.open) return null;
    if (!this.available) { this.close(); return null; }
    const why = this.scope.observe();
    if (why === 'account' || why === 'session') { this.close(); return why; }
    if (why === null) return null;
    this.drop();
    if (this.scope.problem === null) this.readRoots(false);
    this.hooks.changed();
    return why;
  }

  /** Forget what was read and drop every reply still on its way. */
  private drop(): void {
    this.scope.gate.retire();
    this.roots = unread(); this.finished = null; this.epic = null; this.replaced = false; this.focus = null;
    this.dropCards();
    for (const module of [listView, mapView, issueDrafts]) module.retire?.();
  }

  // -- opening and closing ----------------------------------------------------------------------

  /** Read the epics of `directory`. */
  show(directory: string | null): void {
    if (!this.available || this.open) return;
    this.scope.begin(directory);
    this.open = true;
    this.view = 'map';
    if (this.scope.problem === null) this.readRoots(false);
    this.hooks.changed();
  }
  close(): void {
    if (!this.open) return;
    this.open = false;
    this.drop();
    this.scope.end();
    this.hooks.changed();
  }
  retire(): void { this.close(); }
  dispose(): void { this.disposed = true; this.open = false; this.drop(); }
  leave(): void {
    if (!this.epic) return;
    this.closeEpic();
    this.hooks.changed();
  }
  private closeEpic(): void {
    if (this.epic) this.scope.gate.begin(this.epic.key); // its reply, if one is on its way, is late now
    this.epic = null;
    for (const module of [listView, mapView, issueDrafts]) module.retire?.();
  }

  // -- reads ------------------------------------------------------------------------------------

  private now(): number { return (this.hooks.now ?? Date.now)(); }
  private request() { return { directory: this.scope.directory!, listed: this.scope.workspace().map(entry => entry.directory) }; }
  /** Run one read; its reply counts only while its ticket stands in the context as it is when it arrives. */
  private read<T>(key: string, send: (host: ServiceHost) => Promise<BeadsRead<T>>, done: (result: BeadsRead<T>) => void): void {
    const ticket = this.scope.gate.begin(key);
    void send(this.hooks.service(ticket.live)).then(result => {
      if (this.disposed) return;
      this.observe();
      if (!ticket.live()) return;
      done(result);
      this.hooks.changed();
    });
  }

  private dropCards(): void { this.scope.gate.begin(CARD); this.treeNow = null; this.trees.clear(); this.treeAsked.clear(); }
  /**
   * Read an epic's issues for its card. Only after a list that was read whole: the service then answers from what it kept of that
   * reading and starts no further `bd`, unless the project's Beads data changed since.
   */
  readCard(_tool: PlanningTool, id: string): boolean {
    const { reply } = this.roots, root = reply?.roots.find(at => at.issue.id === id);
    if (!this.open || this.scope.directory === null || this.scope.problem !== null || this.listBusy || !root || reply!.store.state !== 'ready' || !reply!.completeness.complete || this.treeNow !== null || this.treeAsked.has(id)) return false;
    const { id: store } = reply!.store;
    this.treeAsked.add(id);
    this.treeNow = id;
    this.read(CARD, host => readBeadsGraph(host, this.hooks.health(), { ...this.request(), store, root: id }), result => {
      this.treeNow = null;
      if (result.ok) this.trees.set(id, result.reply.result.state === 'read' ? beadsTree(result.reply.result.graph) : null);
    });
    return true;
  }

  private readRoots(closed: boolean): void {
    if (this.scope.directory === null || this.scope.problem !== null) return;
    if (closed) this.finished = { ...this.finished ?? unread<BeadsRootsReply>(), busy: true }; else this.roots = { ...this.roots, busy: true };
    this.read(rootsKey(closed), host => readBeadsRoots(host, this.hooks.health(), { ...this.request(), ...(closed ? { closed: true } : {}) }), result => {
      const store = result.ok ? result.reply.store : null;
      if (closed) {
        this.finished = settled(this.finished!, result, this.now());
        // Finished epics of another store than the list: the list is the older reading.
        if (!this.roots.busy && this.apart(this.roots.reply?.store, store)) this.readRoots(false);
        return;
      }
      this.roots = settled(this.roots, result, this.now());
      if (result.ok) this.dropCards();
      if (!result.ok && this.apart(this.roots.reply?.store, this.finished?.reply?.store ?? null)) this.roots = { ...this.roots, reply: null };
      if (this.finished && store) {
        if (!stillOurs(store)) { this.scope.gate.begin(rootsKey(true)); this.finished = null; }
        else if (this.apart(this.finished.reply?.store, store)) { this.finished = null; this.readRoots(true); }
      }
      // The epic beside the list was read from a store that is not this project's any more.
      if (this.epic && store && (store.state === 'ready' ? !this.sameStore(store.id) : !stillOurs(store))) { this.closeEpic(); this.replaced = store.state === 'ready'; }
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
      epic.read = settled(epic.read, result, this.now());
      if (result.ok) this.accept(epic, result.reply);
      if (!asked) return;
      const locale = this.hooks.language(), problem = result.ok ? problemsOf(result.reply.completeness.reasons, result.reply.store, locale)[0] : undefined;
      this.hooks.announce(!result.ok ? failureText(result.reason, locale) : problem ? problem.text
        : bsay(result.reply.store.state === 'none' ? 'none' : epic.gone ? 'rootGone' : epic.lost ? 'selectedGone' : 'refreshed', locale));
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

  refreshList(): void { this.reread(() => { this.replaced = false; this.readRoots(false); if (this.finished) this.readRoots(true); }); }
  refreshPlan(asked: boolean): void { this.reread(() => { if (this.epic) { this.readEpic(this.epic, asked); mapView.refreshed?.(); } }); }
  private reread(run: () => void): void {
    if (this.disposed || !this.open || this.scope.problem === 'removed') return;
    if (this.scope.problem !== null) this.scope.settle();
    if (this.scope.problem === null) run();
    this.hooks.changed();
  }
  openFold(): void { if (this.open && !this.finished) { this.readRoots(true); this.hooks.changed(); } }

  private listed(id: string) {
    for (const reply of [this.roots.reply, this.finished?.reply]) { const root = reply?.roots.find(at => at.issue.id === id); if (root) return { root, store: reply!.store }; }
    return null;
  }
  openRow(_tool: PlanningTool, id: string): boolean {
    const listed = this.listed(id);
    if (!this.open || !listed || listed.store.state !== 'ready') return false;
    if (this.epic?.id === id) return true;
    this.closeEpic();
    this.replaced = false;
    const { id: store } = listed.store, key = beadsIssueKey(this.account(), store, id);
    this.epic = { key, id, name: epicRow(listed.root, this.hooks.language()).title, store, keys: new BeadsKeys(key), read: unread(), tree: null, treeAt: 0, gone: false, lost: false, selected: null };
    this.readEpic(this.epic);
    this.hooks.changed();
    return true;
  }
  private select(id: string | null, how: { quiet?: boolean; focus?: boolean } = {}): void {
    const epic = this.epic;
    if (!epic || (id !== null && !epic.tree?.byId.has(id))) return;
    epic.selected = id;
    epic.lost = false;
    if (how.focus && id !== null) this.focus = epic.tree!.byId.get(id)!.key;
    if (!how.quiet) this.hooks.changed();
  }

  // -- painting ---------------------------------------------------------------------------------

  listProblem(locale: InterfaceLanguage): string | null {
    const { failed, reply } = this.roots;
    return failed ? failureText(failed, locale) : reply ? problemsOf(reply.completeness.reasons, reply.store, locale)[0]?.text ?? null : null;
  }
  sections(locale: InterfaceLanguage): ToolSection[] { return [epicsSection({ roots: this.roots, finished: this.finished, replaced: this.replaced, trees: this.trees }, locale)]; }

  renderPlan(locale: InterfaceLanguage, frame: PlanFrame): HTMLElement {
    const state = this.epic!, epic: EpicReading = { ...state, view: this.view };
    const slot: EpicSlot = {
      locale, frame, epics: this.roots, epic,
      calls: {
        announce: text => { if (!this.disposed) this.hooks.announce(text); }, composeDraft: text => composeDraft(this.hooks.compose, text),
        copyText: text => this.hooks.copyText(text),
        refresh: () => this.refreshPlan(true),
        setView: view => { if (this.view !== view) { this.view = view; this.hooks.changed(); } },
        select: (id, how) => { if (this.epic === state) this.select(id, how); },
      },
    };
    const box = document.createElement('div');
    box.className = 'ap-tp-plan';
    box.dataset.testid = 'beads-epic';
    box.append(renderEpicHeader(slot));
    if (epic.tree) {
      const views = surfaceViewSwitch(epic.view, view => slot.calls.setView(view === 'map' ? 'map' : 'list'), locale, false, undefined, { modes: ['map', 'list'], label: bsay('epicView', locale) });
      box.append(...withViews(views, (epic.view === 'map' ? mapView : listView).render({ ...slot, viewSwitch: views })));
    }
    escapeCloses(box, () => epic.view === 'map' && mapView.close?.());
    return box;
  }
  beforePaint(): void {
    const epic = this.open && this.epic ? { ...this.epic, view: this.view } : null;
    mapView.sync?.(epic?.view === 'map' ? epic : null);
    listView.sync?.(epic?.view === 'list' ? epic : null);
  }
  /** The frame attached its paint: a link to another issue puts focus on it. */
  afterPaint(root: HTMLElement): boolean {
    const key = this.focus;
    this.focus = null;
    const row = key === null ? null : root.querySelector<HTMLElement>(`[data-testid="beads-row"][data-focus-key="${CSS.escape(key)}"]`);
    row?.focus();
    return !!row;
  }
}
