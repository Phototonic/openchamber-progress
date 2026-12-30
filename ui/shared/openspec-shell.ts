// The reader of OpenSpec, and the seam to its views. The shell of Project plans (project-plans-shell.ts) owns the entry, the
// folder choice, the list and which plan is open.
//
// Three things live here and nothing else:
// - the switch that builds this reader in, and the marker the built bundles carry;
// - `OpenSpecReading`: the list of changes and one change, keyed, retired with the replies still in flight whenever the
//   session, worktree, store, account or the host's workspace list changes, and never written anywhere (it has no storage
//   handle);
// - the slots the four view modules fill, with the fixed callbacks every slot gets. View modules import only
//   types from this file and never each other.
//
// With the switch off the frame builds no such reader and requests nothing of OpenSpec.
import { archiveChangeName, recordedTarget, type RecordedTarget } from '../../shared/openspec.ts';
import type { ChangeIdentity, ChangeReply, ChangesReply, ChangeSummary, Completeness, EvidenceReply, PlanRef, StoreList } from '../../shared/openspec.ts';
import type { Envelope } from '../../shared/progress.ts';
import { openSpecEnabled } from './adapter.ts';
import { surfaceViewSwitch, withViews } from './plan-header.ts';
import type { DetailView } from './default-view.ts';
import type { InterfaceLanguage } from './i18n.ts';
import type { PlanningTool } from './planning-tools.ts';
import type { PlanRow, ToolSection } from './project-plans-list.ts';
import type { SheetFolds, SheetMode } from './project-plans-pages.ts';
import type { MiniTask } from './project-plans-visuals.ts';
import { escapeCloses, type PlanFrame } from './project-plans-parts.ts';
import type { ToolReading } from './project-plans-reading.ts';
import { listedFolder, type Placement, type ScopeProblem, type WorkspaceEntry } from './project-plans-scope.ts';
import { changeKey, listKey, mergeChangePage, ReadingGate, type ReadingContext, type RetireReason } from './openspec.ts';
import {
  readOpenSpecChange, readOpenSpecChanges, readOpenSpecDocumentText, readOpenSpecEvidence,
  type OpenSpecDocumentText, type OpenSpecFailureReason, type OpenSpecRead, type ReadFailure, type ServiceHost,
} from './source.ts';
import type { CopyResult } from './clipboard.ts';
import { composeDraft, type DraftOutcome } from './compose-draft.ts';
import { drafts } from './openspec-drafts.ts';
import { boardView, BOARD_VIEW_CSS, identityId } from './openspec-board-view.ts';
import { mapView } from './openspec-map-view.ts';
import { readingViews, READING_VIEWS_CSS } from './openspec-reading-views.ts';

// ---------------------------------------------------------------------------------------------
// The switch. The boolean below and the
// marker the packaging check reads both follow it, so the built rail and board bundles say which
// way they were built (`agent-progress-openspec-entry=off` or `=on`).
// ---------------------------------------------------------------------------------------------

export const OPENSPEC_ENTRY_MARKER: string = 'agent-progress-openspec-entry=on';
/** True when the entry is built in. A method call, so a bundler keeps the marker literal instead of folding it away. */
export const OPENSPEC_ENTRY: boolean = OPENSPEC_ENTRY_MARKER.endsWith('=on');

/** What a surface answers when a plan is opened from a change. Anything but `opened` leaves the reading where it is. */
export type OpenPlanOutcome =
  /** The surface now shows the plan. */
  | 'opened'
  /** The plan is no longer recorded. */
  | 'gone'
  /** The plan could not be read now (the service did not answer, or answered for another store or source). */
  | 'unread'
  /** The surface does not list this plan and may not widen what it lists (the rail: another session's plan, or an archived one: it lists only the session's current plans). */
  | 'elsewhere'
  /** The surface lists it, but the reader's quiet-plans filter hides it. */
  | 'hidden';

const OPEN_FAILED = {
  en: {
    gone: 'That plan is no longer recorded, so it cannot be opened.',
    unread: 'That plan could not be read, so it was not opened. Try again.',
    elsewhere: 'This plan is not among this session’s current plans. Open it on the board.',
    hidden: 'This plan is hidden because it has had no reports for 7 days. Turn off “Hide plans with no reports for 7 days” to open it.',
  },
  ru: {
    gone: 'Этот план больше не записан, поэтому открыть его нельзя.',
    unread: 'Не удалось прочитать этот план, поэтому он не открыт. Повторите попытку.',
    elsewhere: 'Этого плана нет среди текущих планов этой сессии. Откройте его на доске.',
    hidden: 'Этот план скрыт: по нему нет отчётов 7 дней. Выключите «Скрывать планы без отчётов 7 дней», чтобы открыть его.',
  },
  'zh-CN': {
    gone: '该计划已不在记录中，无法打开。',
    unread: '无法读取该计划，因此未打开。请重试。',
    elsewhere: '此计划不在本会话的当前计划中。请在看板中打开。',
    hidden: '此计划已 7 天没有报告而被隐藏。关闭“隐藏 7 天没有报告的计划”后即可打开。',
  },
} satisfies Record<InterfaceLanguage, Record<Exclude<OpenPlanOutcome, 'opened'>, string>>;
/** Why a plan's change was not opened. */
const CHANGE_FAILED = {
  en: { gone: 'This plan’s OpenSpec change is no longer in the project.', unread: 'This plan’s OpenSpec change couldn’t be opened. Try again.' },
  ru: { gone: 'Изменения OpenSpec, к которому относится этот план, больше нет в проекте.', unread: 'Не удалось открыть изменение OpenSpec для этого плана. Попробуйте ещё раз.' },
  'zh-CN': { gone: '此计划对应的 OpenSpec 变更已不在项目中。', unread: '无法打开此计划对应的 OpenSpec 变更。请重试。' },
} satisfies Record<InterfaceLanguage, Record<'gone' | 'unread', string>>;
export const openPlanFailureText = (language: InterfaceLanguage, outcome: Exclude<OpenPlanOutcome, 'opened'>) => OPEN_FAILED[language][outcome];

// ---------------------------------------------------------------------------------------------
// What the slots receive
// ---------------------------------------------------------------------------------------------

export type Read<T> =
  | { state: 'loading' }
  | { state: 'ready'; value: T; at: number }
  | { state: 'failed'; reason: OpenSpecFailureReason; failure: ReadFailure };

/** The fixed callbacks every slot receives. No slot gets anything that reads or writes elsewhere. */
export interface OpenSpecCalls {
  /**
   * Show this plan in the plan reading, leaving OpenSpec once the surface has opened it. A plan the surface cannot open
   * leaves the reading where it is and is said once.
   */
  openPlan(plan: PlanRef): void;
  /** Return to the plan this change was opened from, which the surface still has selected. */
  backToPlan(): void;
  /** Read the open change once more. */
  refresh(): void;
  /** Open a link through the host. The view decides which links are active: only http and https. */
  openUrl(url: string): void;
  /** A reporter session's title from the host's live list, or the short label of its id when the host has none. */
  sessionLabel(id: string): string;
  /** Say something once to assistive technology, through the frame's own status line. Views keep none of their own. */
  announce(text: string): void;
  /** Append a draft to the active chat composer. Never sends. The shell does not retry, and an uncertain result is not an answer. */
  composeDraft(text: string): Promise<DraftOutcome>;
  /** Copy a draft the host refused. */
  copyText(text: string): Promise<CopyResult>;
}

/** What the list of changes is scoped to. */
export interface ScopeFacts {
  directory: string | null;
  /** The registered repository it shows, or null for the folder's own changes. */
  store: string | null;
}

export interface ListPage {
  /** The first reply: route, root state and stores. */
  reply: ChangesReply;
  changes: ChangeSummary[];
  /** A continuation to read, or null. */
  next: string | null;
  /** A continuation is being read, or failed. */
  more: 'idle' | 'loading' | { failed: ReadFailure };
  /** The root token this page's changes are read under. */
  token: string | null;
  stores: StoreList;
}
export interface StageReading {
  active: Read<ListPage>;
  /** Archived reads only once opened. */
  archived: Read<ListPage> | null;
  /** The last page of each that was read, shown while it is read again and after a reading that failed. */
  held: HeldPages;
  /** Why the reader is back on the list: a refused or conflicting read of a change. */
  returned: { reason: OpenSpecFailureReason } | null;
  more(archived: boolean): void;
}
type ReadyPage = Extract<Read<ListPage>, { state: 'ready' }>;
interface HeldPages { active: ReadyPage | null; archived: ReadyPage | null }

export interface DocumentAccess {
  /** The document the reader chose, or null for the default. */
  selected: string | null;
  /** Show this document, from wherever its page stands. */
  select(id: string): void;
  /** A task document as sections or as its text, and the sections the reader opened or folded. */
  mode: SheetMode;
  setMode(mode: SheetMode): void;
  folds: SheetFolds;
  /** Read state of one document, or null before it was asked for. */
  text(id: string): Read<OpenSpecDocumentText> | null;
  request(id: string): void;
}
export interface ChangeReading {
  /** Qualified by account, folder and the change's own identity, so view-local state of one worktree never meets another's. */
  scopeKey: string;
  identity: ChangeIdentity;
  change: Read<ChangeReply>;
  /** Its own read: a refusal here never hides the change's own facts. */
  evidence: Read<EvidenceReply>;
  view: DetailView;
  setView(view: DetailView): void;
  /** List's filter: unfinished tasks only. Held in memory for this reading, never stored. */
  unfinished: boolean;
  setUnfinished(unfinished: boolean): void;
  /** The Map's selected card: an artifact or a task group. `quiet`: the map repaints its own part. */
  selected: string | null;
  select(card: string | null, quiet?: boolean): void;
  /** The groups the reader opened or folded in the List. */
  groups: SheetFolds;
  documents: DocumentAccess;
}

export interface SlotBase {
  readonly locale: InterfaceLanguage;
  readonly placement: Placement;
  readonly calls: OpenSpecCalls;
}
export interface ChangesSlot {
  readonly locale: InterfaceLanguage;
  readonly stage: StageReading;
  /** The one row of Explore and Propose, from the drafts slot. */
  readonly drafts: () => HTMLElement | null;
  /** The small maps read for the cards of this list, by the row's key. */
  readonly drawings: ReadonlyMap<string, readonly MiniTask[] | null>;
}
/** `button` is null where no draft may be built; `result` then says why. */
export interface ChangeDrafts { button: HTMLElement | null; result: HTMLElement; lines: readonly string[] }
export interface ChangeHeaderSlot extends SlotBase {
  readonly scope: ScopeFacts;
  readonly stage: StageReading;
  readonly change: ChangeReading;
  /** This change was opened from a plan the surface has kept: its header offers the way back. Never on the rail, whose plan header stays. */
  readonly fromPlan: boolean;
  readonly frame: PlanFrame;
  /** Apply and Archive, from the drafts slot. */
  readonly actions: ChangeDrafts | null;
}
export interface MapSlot extends SlotBase { readonly change: ChangeReading; /** The switch of the change's views, for the map's toolbar. */ readonly viewSwitch?: HTMLElement }
export interface ReadingViewSlot extends SlotBase { readonly change: ChangeReading }
export interface DraftsSlot extends SlotBase { readonly scope: ScopeFacts }

/**
 * Optional hooks a view module may take, so view-local state (a map frame, a focus) needs nothing from the shell itself.
 * `sync` runs before every pass that paints, with the change reading when this module's view is the one shown, else null.
 */
export interface ViewLifecycle {
  sync?(change: ChangeReading | null): void;
  /** After the frame attached its paint. */
  afterPaint?(root: HTMLElement): void;
  /** The list or the open change was read again. */
  refreshed?(): void;
  /** The reading ended or was retired: held readings are no longer current. */
  retire?(reason: 'close' | 'retire' | 'dispose'): void;
}

/** Each view module fills its slots and brings its own strings and stylesheet text. */
export interface BoardViewModule extends ViewLifecycle {
  /** Said when the list could not be read. */
  listFailed(locale: InterfaceLanguage): string;
  changesSection(slot: ChangesSlot): ToolSection;
  /** The row of the open change, as last read. */
  changeRow(change: ChangeReading, stage: StageReading, locale: InterfaceLanguage): PlanRow;
  renderChangeHeader(slot: ChangeHeaderSlot): HTMLElement;
}
export interface MapViewModule extends ViewLifecycle {
  renderMap(slot: MapSlot): HTMLElement;
  /** Closes the details open on the map. False when none are. */
  close(): boolean;
  /** What the small map of a change draws, or null when its artifacts are not known. */
  drawing(reply: ChangeReply): MiniTask[] | null;
}
export interface ReadingViewsModule extends ViewLifecycle {
  renderList(slot: ReadingViewSlot): HTMLElement;
  renderDocument(slot: ReadingViewSlot): HTMLElement;
  renderHistory(slot: ReadingViewSlot): HTMLElement;
}
export interface DraftsModule extends ViewLifecycle {
  renderDrafts(slot: DraftsSlot): HTMLElement;
  changeDrafts(slot: DraftsSlot, change: ChangeReading): ChangeDrafts | null;
}

/** The stylesheet text of the views, appended to the frame's stylesheet. */
export const OPENSPEC_CSS = `\n.ap-openspec{display:flex;flex-direction:column;gap:12px;min-width:0}` + BOARD_VIEW_CSS + READING_VIEWS_CSS;

// ---------------------------------------------------------------------------------------------
// The reading
// ---------------------------------------------------------------------------------------------

export type Shown = 'none' | 'stage' | 'change';

export interface OpenSpecHooks {
  /** A proxy whose requests are refused once `current` is false. */
  service(current: () => boolean): ServiceHost;
  /** The latest health reply; the entry exists only when it advertises OpenSpec reading. */
  health(): { readonly openspecChanges?: unknown } | null;
  /**
   * The frame's account, the selected session (null on the board), the frame's own directory (the rail's folder, which the host
   * can change or fill in without changing the session) and the host's workspace list right now.
   */
  context(): { account: string | null; session: string | null; directory: string | null; workspace: readonly WorkspaceEntry[] | null };
  /** The observed progress store and source binding evidence is asked under, or null while the plans are not read. */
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
  /** Say this once to everyone: in the status line and where it can be seen. Used for what a press of a button could not do. */
  notify(text: string): void;
  /** The interface language; English when absent. */
  language?(): InterfaceLanguage;
  now?(): number;
  /** The rail's directory is the session's own, the board's is the reader's choice. */
  surface: 'panel' | 'page';
}

const CARD = 'card';
interface ListState {
  active: Read<ListPage>;
  archived: Read<ListPage> | null;
  held: HeldPages;
  returned: { reason: OpenSpecFailureReason } | null;
}
const newList = (held: HeldPages = { active: null, archived: null }): ListState => ({ active: { state: 'loading' }, archived: null, held, returned: null });
interface ChangeState {
  key: string;
  identity: ChangeIdentity;
  token: string | null;
  change: Read<ChangeReply>;
  evidence: Read<EvidenceReply>;
  view: DetailView;
  unfinished: boolean;
  selectedDocument: string | null;
  documents: Map<string, Read<OpenSpecDocumentText>>;
  selected: string | null;
  mode: SheetMode;
  /** Opened or folded by the reader: sections of the task document, and groups of the List. */
  sections: Map<string, boolean>;
  groups: Map<string, boolean>;
  /** Moves on Refresh: a document reply of an older generation is dropped. */
  generation: number;
}

/** The refusals that take the reader back to the list; every other failure of a change read is shown where it is. */
const STAGE_REFUSALS: ReadonlySet<OpenSpecFailureReason> = new Set(['conflict', 'not-found', 'invalid', 'unsupported']);
const failedRead = (read: Extract<OpenSpecRead<unknown>, { ok: false }>): Read<never> => ({ state: 'failed', reason: read.reason, failure: read.failure });

/** The change a plan's recorded document belongs to: a folder the host lists, and what the path names in it. */
export interface PlanChange { directory: string; name: string; target: RecordedTarget }
/** Of the changes with this name: the archived one the path names, else the active one, else the one archived last. */
function planChangeRow(target: RecordedTarget, rows: readonly ChangeSummary[]): ChangeSummary | null {
  if (target.kind === 'archive') return rows.find(row => row.identity.archive === target.entry) ?? null;
  // The service names the active one first, then the archived ones, the newest archive date first.
  return rows.find(row => row.identity.name === target.name) ?? null;
}

export class OpenSpecReading implements ToolReading {
  readonly tools: readonly PlanningTool[] = ['openspec'];
  private readonly hooks: OpenSpecHooks;
  private readonly gate = new ReadingGate();
  private shownKind: Shown = 'none';
  private directory: string | null = null;
  private store: string | null = null;
  /** The frame's directory as it was when the rail's reading began or last moved. */
  private frameDirectory: string | null = null;
  private settledWorkspace: readonly WorkspaceEntry[] = [];
  private leaveReading: (() => void) | null = null;
  private scopeProblem: ScopeProblem = null;
  private list: ListState | null = null;
  private change: ChangeState | null = null;
  private openPlan: ((plan: PlanRef) => OpenPlanOutcome | Promise<OpenPlanOutcome>) | null = null;
  /** The latest request to open a plan; an answer to an older one, or one that arrives after the reading closed, is dropped. */
  private opening = 0;
  /** The plan whose change is being looked for, until it is found, refused or no longer wanted. */
  private seeking: { plan: string; live(): boolean } | null = null;
  /** The list is read once the change opened from a plan was. */
  private listWaits = false;
  /** The plan the open change was opened from. */
  private origin: { plan: string; change: ChangeState } | null = null;
  /** Moves on every time the reading is dropped (closed, retired or disposed). */
  private lifetime = 0;
  private disposed = false;
  /** The change being read for its card, until it answered: the service reads one thing of a root at a time, so every other read waits for it. */
  private cardRead: Promise<unknown> | null = null;
  /** The list read on its way, and the folder or repository it reads. */
  private listRead: { root: string; key: string; done: Promise<void> } | null = null;
  /** What was read for the cards of this list. Asked once each, whatever came of it. */
  private readonly drawings = new Map<string, readonly MiniTask[] | null>();
  private readonly drawingAsked = new Set<string>();
  /** Why readings were retired, oldest first. Held in memory for tests and never stored. */
  readonly retired: RetireReason[] = [];

  constructor(hooks: OpenSpecHooks) { this.hooks = hooks; }

  // -- state the surfaces read ------------------------------------------------------------------

  /** The entry is offered: the service advertises OpenSpec reading. */
  get available(): boolean { return !this.disposed && openSpecEnabled(this.hooks.health()); }
  get shown(): Shown { return this.shownKind; }
  /** It holds, or is reading, the changes of a folder. */
  get checked(): boolean { return this.shownKind !== 'none'; }
  /**
   * Which reading this is: it moves on whenever the reading is closed or retired, so a surface that began something while one
   * reading was shown can tell, when it finishes, that the reader has since left it, even if OpenSpec was opened again.
   */
  get epoch(): number { return this.lifetime; }
  get changeOpen(): boolean { return this.shownKind === 'change'; }
  get scopeDirectory(): string | null { return this.directory; }
  get listBusy(): boolean { return this.checked && this.scopeProblem === null && (this.list?.active.state === 'loading' || this.list?.archived?.state === 'loading'); }
  get planBusy(): boolean { return this.change?.change.state === 'loading'; }
  get cardBusy(): boolean { return this.cardRead !== null; }
  get cardsAsked(): number { return this.drawingAsked.size; }
  get opened(): { tool: PlanningTool; key: string; row: PlanRow } | null {
    const change = this.shownKind === 'change' ? this.changeReading() : null;
    if (!change) return null;
    const row = boardView.changeRow(change, this.stageReading(), this.hooks.language?.() ?? 'en');
    return { tool: 'openspec', key: row.key, row };
  }
  /** The registered repositories the command listed, or null while that is not known. */
  get stores(): readonly string[] | null {
    const read = this.list?.active.state === 'ready' ? this.list.active : this.list?.held.active;
    return read?.value.stores.state === 'listed' ? read.value.stores.stores.map(store => store.id) : null;
  }

  /** The surface says how a plan is opened from here, and the shell how the whole reading is left once it is. */
  attach(surface: { openPlan(plan: PlanRef): OpenPlanOutcome | Promise<OpenPlanOutcome>; close?(): void }): void { this.openPlan = surface.openPlan; this.leaveReading = surface.close ?? null; }
  private finish(): void { if (this.leaveReading) this.leaveReading(); else this.close(); }

  /**
   * The surface decides whether the plan can be shown, and may have to read it first. The reading stays open meanwhile and
   * closes only when the plan is open: a plan that cannot be opened is said, never swallowed with the reading.
   */
  private openLinkedPlan(plan: PlanRef): void {
    const surface = this.openPlan;
    if (!surface) { this.finish(); return; }
    const turn = ++this.opening;
    const settle = (outcome: OpenPlanOutcome) => {
      if (turn !== this.opening || this.disposed || this.shownKind === 'none') return;
      if (outcome === 'opened') { this.finish(); return; }
      this.hooks.notify(openPlanFailureText(this.hooks.language?.() ?? 'en', outcome));
    };
    let answer: OpenPlanOutcome | Promise<OpenPlanOutcome>;
    try { answer = surface(plan); } catch { answer = 'unread'; }
    if (typeof answer === 'string') settle(answer);
    else answer.then(settle, () => settle('unread'));
  }

  // -- from a plan ------------------------------------------------------------------------------

  /** The change this recorded document path lies in, by its text alone, or null when it is in none of the folders the host lists. */
  changeOf(path: string | undefined): PlanChange | null {
    if (!path) return null;
    for (const { directory } of this.workspace()) {
      const target = recordedTarget(path, directory);
      const name = target && (target.kind === 'active' ? target.name : archiveChangeName(target.entry));
      if (target && name) return { directory, name: target.kind === 'active' ? name : target.entry, target };
    }
    return null;
  }
  /** This plan's change is being looked for. */
  seekingFor(plan: string): boolean { return this.seeking?.plan === plan && this.seeking.live(); }
  /** The reader chose something else: a change still being looked for must not replace it. */
  stopSeeking(): void { if (this.seeking) { this.seeking = null; this.hooks.changed(); } }
  /** This plan's change is the one open. */
  openFor(plan: string): boolean { return this.origin !== null && this.origin.plan === plan && this.origin.change === this.change; }

  /**
   * Open the change a plan follows. It is found by name first, so a change that was archived since is found too, and what is shown
   * stays until then: a change that is gone or cannot be read is said once and moves nothing. `still` says whether the surface still
   * shows that plan; `opened` runs before the paint that shows the change.
   */
  openPlanChange(plan: string, change: PlanChange, still: () => boolean, opened?: () => void): void {
    if (this.disposed || !this.available || this.seekingFor(plan) || this.openFor(plan)) return;
    const { account, session } = this.hooks.context(), epoch = this.lifetime;
    const seeking = { plan, live: () => {
      const now = this.hooks.context();
      return this.seeking === seeking && !this.disposed && this.lifetime === epoch && now.account === account && now.session === session && still();
    } };
    this.seeking = seeking;
    const named = change.target.kind === 'active' ? change.target.name : archiveChangeName(change.target.entry)!;
    void this.send(() => readOpenSpecChanges(this.hooks.service(seeking.live), this.hooks.health(), { directory: change.directory, named })).then(result => {
      if (!seeking.live()) return;
      this.seeking = null;
      const row = result.ok ? planChangeRow(change.target, result.reply.changes) : null;
      if (!row || !result.ok || result.reply.root.token === null) {
        this.hooks.notify(CHANGE_FAILED[this.hooks.language?.() ?? 'en'][result.ok && result.reply.completeness.complete ? 'gone' : 'unread']);
        this.hooks.changed();
        return;
      }
      if (this.shownKind !== 'none') this.drop('retire');
      // The service reads one thing of a root at a time: the change the reader asked for goes first, its list after it.
      this.begin(change.directory, true);
      if (this.scopeProblem === null) {
        this.openChange(row.identity, result.reply.root.token);
        this.origin = { plan, change: this.change! };
      }
      opened?.();
      this.hooks.changed();
    });
    this.hooks.changed();
  }

  // -- context ----------------------------------------------------------------------------------

  /**
   * The host's list as it last settled. While the host reloads its projects or worktrees (a session or folder switch restarts it)
   * the list is not known to have lost anything, so the last settled one stands: a folder is judged gone only against a settled list.
   */
  private workspace(): readonly WorkspaceEntry[] {
    const now = this.hooks.context().workspace;
    if (now) this.settledWorkspace = now;
    return this.settledWorkspace;
  }

  private readingContext(): ReadingContext {
    const c = this.hooks.context();
    return { account: c.account, session: c.session, directory: this.directory, store: this.store, workspace: this.workspace().map(w => w.directory) };
  }

  /**
   * Offer the frame's context as it is now. Called on every paint and again before every reply is accepted, so a
   * context change retires in-flight replies at once instead of at the next paint. An account or session change
   * closes the reading; a change of the host's list, of the worktree or of the store retires it and reads the stage
   * board of the scope again; the worktree leaving the list says so and reads nothing.
   */
  observe(): RetireReason | null {
    if (this.disposed || this.shownKind === 'none') return null;
    // A service that no longer advertises OpenSpec reading takes the entry, and so the reading, away.
    if (!this.available) { this.close(); return null; }
    const ctx = this.hooks.context();
    const reason = this.gate.observe(this.readingContext());
    // A different session or account is a different reading altogether, whatever else moved with it.
    if (reason === 'account' || reason === 'session') { this.retired.push(reason); this.close(); return reason; }
    // The rail reads the frame's own directory: the host can move or fill it in without changing the session.
    if (this.hooks.surface === 'panel' && ctx.directory !== this.frameDirectory) {
      this.frameDirectory = ctx.directory;
      this.retired.push('worktree');
      this.drop('retire');
      this.directory = ctx.directory;
      this.store = null;
      this.scopeProblem = null;
      this.settleScope();
      this.shownKind = 'stage';
      if (this.scopeProblem === null) this.readList(false);
      this.hooks.changed();
      return 'worktree';
    }
    if (!reason) return null;
    this.retired.push(reason);
    this.drop('retire');
    this.shownKind = 'stage';
    // A folder the host stopped listing stays gone, even if it is listed again, until the reader chooses again.
    if (reason === 'worktree-removed') this.scopeProblem = 'removed';
    else if (this.scopeProblem !== 'removed') { this.settleScope(); if (this.scopeProblem === null) this.readList(false); }
    this.hooks.changed();
    return reason;
  }

  /** Forget what was read, without changing what is shown. */
  private drop(reason: 'close' | 'retire' | 'dispose'): void {
    this.opening++;
    this.lifetime++;
    this.gate.retire();
    this.list = null;
    this.change = null;
    this.origin = null;
    this.seeking = null;
    this.listWaits = false;
    this.dropCards();
    for (const module of this.modules()) module.retire?.(reason);
  }

  private modules(): ViewLifecycle[] { return [boardView, mapView, readingViews, drafts]; }

  /** The directory a request names is the host's own spelling of a listed folder; anything else is not known and reads nothing. */
  private resolveScope(): void {
    const entry = this.directory !== null ? listedFolder(this.workspace(), this.directory) : undefined;
    if (!entry) { this.scopeProblem = 'not-known'; return; }
    this.directory = entry.directory;
    this.scopeProblem = null;
  }

  /** Resolve the folder, then hold the context under that spelling, so the next observation is not mistaken for a move. */
  private settleScope(): void {
    this.resolveScope();
    this.gate.observe(this.readingContext());
  }

  // -- opening and closing ----------------------------------------------------------------------

  /**
   * Read the changes of `directory`: the session's folder on the rail, the reader's choice on the board. It must be one the host
   * lists, exactly, or nothing is requested.
   */
  show(directory: string | null): void {
    if (this.disposed || !this.available) return;
    this.stopSeeking();
    if (this.shownKind !== 'none') return;
    this.begin(directory);
    this.hooks.changed();
  }
  /** Close the open change and keep the list. */
  leave(): void {
    this.stopSeeking();
    if (this.shownKind !== 'change') return;
    this.opening++; // a plan still being read for this change is not wanted any more
    this.change = null; this.origin = null;
    this.shownKind = 'stage';
    this.readWaitingList();
    this.hooks.changed();
  }
  private begin(directory: string | null, listLater = false): void {
    this.frameDirectory = this.hooks.context().directory;
    this.directory = directory;
    this.store = null;
    this.scopeProblem = null;
    this.settleScope();
    this.shownKind = 'stage';
    if (this.scopeProblem !== null) return;
    if (listLater) { this.list = newList(); this.listWaits = true; }
    else this.readList(false);
  }
  /** Read the list that waited for a change to be read first. */
  private readWaitingList(): void {
    if (!this.listWaits) return;
    this.listWaits = false;
    if (this.list?.active.state === 'loading') this.readList(false);
  }

  /** Back to plans. Everything in flight is retired. Nothing of the plan reading was touched, so it is as it was left. */
  close(): void {
    if (this.shownKind === 'none' && !this.list && !this.change) return;
    this.shownKind = 'none';
    this.drop('close');
    this.directory = null; this.store = null; this.scopeProblem = null;
    this.hooks.changed();
  }

  /** A cache reset of the frame (account, store or binding change): everything in flight is retired and the reading closes. */
  retire(): void { this.close(); }

  dispose(): void {
    this.disposed = true;
    this.drop('dispose');
    this.shownKind = 'none';
  }

  // -- reads ------------------------------------------------------------------------------------

  /**
   * Send a read of the reader's, after the one for a card or a list that is still on its way: beside it the service would refuse
   * this one as busy. The same list asked for again needs no wait: the service answers both from one read.
   */
  private send<T>(read: () => Promise<T>, list?: string): Promise<T> {
    const root = JSON.stringify([this.directory, this.store]), held = this.listRead;
    const waits = [this.cardRead, held && held.root === root && held.key !== list ? held.done : null].filter(at => at !== null);
    const sent = waits.length ? Promise.all(waits).then(read) : read();
    if (list !== undefined) {
      const mine = { root, key: list, done: sent.then(() => {}, () => {}).then(() => { if (this.listRead === mine) this.listRead = null; }) };
      this.listRead = mine;
    }
    return sent;
  }
  /** The small maps belong to the list they were read for. */
  private dropCards(): void { this.gate.begin(CARD); this.drawings.clear(); this.drawingAsked.clear(); }
  readCard(_tool: PlanningTool, key: string): boolean {
    if (this.disposed || this.directory === null || this.scopeProblem !== null || this.cardRead || this.drawingAsked.has(key)) return false;
    const listed = this.listed(key), reading = this.pages().some(page => page.more === 'loading') || [...this.change?.documents.values() ?? []].some(read => read.state === 'loading');
    if (!listed || listed.token === null || reading) return false;
    this.drawingAsked.add(key);
    const ticket = this.gate.begin(CARD), request = { directory: this.directory, token: listed.token, identity: listed.change.identity };
    const read = readOpenSpecChange(this.hooks.service(ticket.live), this.hooks.health(), request).then(result => {
      if (this.cardRead === read) this.cardRead = null;
      if (!this.accept(ticket)) return;
      if (result.ok) this.drawings.set(key, mapView.drawing(result.reply));
      this.hooks.changed();
    });
    this.cardRead = read;
    return true;
  }

  private scope() { return { account: this.hooks.context().account ?? '', directory: this.directory ?? '' }; }
  private now() { return (this.hooks.now ?? Date.now)(); }

  /** Whether a reply for `ticket` may still be used: the context is observed first, so a change retires it. */
  private accept(ticket: { live(): boolean }): boolean {
    if (this.disposed) return false;
    this.observe();
    return ticket.live();
  }

  private page(archived: boolean): Read<ListPage> | null { return (archived ? this.list?.archived : this.list?.active) ?? null; }
  private setPage(archived: boolean, read: Read<ListPage>): void {
    if (!this.list) return;
    if (archived) this.list.archived = read; else this.list.active = read;
    if (read.state === 'ready') this.list.held[archived ? 'archived' : 'active'] = read;
  }

  private readList(archived: boolean, cursor?: string): void {
    if (this.directory === null || this.scopeProblem !== null) return;
    const directory = this.directory, store = this.store;
    const ticket = this.gate.begin(listKey(this.scope(), store, archived));
    this.list ??= newList();
    const held = this.page(archived);
    if (cursor === undefined) this.setPage(archived, { state: 'loading' });
    else if (held?.state === 'ready') this.setPage(archived, { ...held, value: { ...held.value, more: 'loading' } });
    const request = { directory, ...(store !== null ? { store } : {}), ...(archived ? { archived: true } : {}), ...(cursor !== undefined ? { cursor } : {}) };
    void this.send(() => readOpenSpecChanges(this.hooks.service(ticket.live), this.hooks.health(), request), JSON.stringify(request)).then(result => {
      if (!this.accept(ticket) || !this.list) return;
      if (!result.ok) {
        if (cursor !== undefined && held?.state === 'ready') this.setPage(archived, { ...held, value: { ...held.value, more: { failed: result.failure } } });
        else this.setPage(archived, failedRead(result));
      } else {
        const reply = result.reply;
        const previous = cursor !== undefined && held?.state === 'ready' ? held.value : null;
        if (!previous && !archived) this.dropCards();
        const changes = previous ? mergeChangePage(previous.changes, reply.changes) : [...reply.changes];
        // The held reply stands for the whole listing; its completeness gathers every page's, so a later page cut short says so.
        const merged = previous ? { ...previous.reply, completeness: mergeCompleteness(previous.reply.completeness, reply.completeness) } : reply;
        this.setPage(archived, { state: 'ready', at: this.now(), value: { reply: merged, changes, next: reply.next, more: 'idle', token: reply.root.token, stores: previous?.stores ?? reply.stores } });
      }
      this.hooks.changed();
    });
  }

  /** Open a listed change: its facts and its evidence are two reads, and the second never blocks the first. */
  openRow(_tool: PlanningTool, key: string): boolean {
    if (this.disposed || this.directory === null || this.scopeProblem !== null || !this.list) return false;
    const listed = this.listed(key);
    if (!listed || listed.token === null) return false;
    if (this.change && identityId(this.change.identity) === key) return true;
    this.openChange(listed.change.identity, listed.token);
    this.hooks.changed();
    return true;
  }
  /** The key of the listed active change with this name, or null. */
  rowNamed(name: string): string | null {
    const change = this.pages().flatMap(page => page.changes).find(at => at.identity.name === name && at.identity.archive === null);
    return change ? identityId(change.identity) : null;
  }
  private pages(): ListPage[] {
    const { list } = this;
    if (!list) return [];
    return [list.active.state === 'ready' ? list.active : list.held.active, list.archived?.state === 'ready' ? list.archived : list.held.archived].flatMap(read => read ? [read.value] : []);
  }
  private openChange(identity: ChangeIdentity, token: string): void {
    this.change = { key: changeKey(this.scope(), identity), identity, token, change: { state: 'loading' }, evidence: { state: 'loading' }, view: 'map', unfinished: false, selectedDocument: null, documents: new Map(), selected: null, mode: 'sections', sections: new Map(), groups: new Map(), generation: 0 };
    this.shownKind = 'change';
    this.seeking = null;
    if (this.list) this.list.returned = null;
    this.readChange(this.change);
  }

  /** A listed change with the root token of its page: the page that is read, or the one shown while it is read again. */
  private listed(key: string): { change: ChangeSummary; token: string | null } | null {
    for (const page of this.pages()) { const change = page.changes.find(at => identityId(at.identity) === key); if (change) return { change, token: page.token }; }
    return null;
  }

  /**
   * A refused or conflicting read returns the reader to the list with the reason, whatever read it was. The list a
   * conflict read again replaces the held one; the change and its token are dropped.
   */
  private returnToStage(result: { reason: OpenSpecFailureReason; list?: { ok: true; reply: ChangesReply } | { ok: false } | null }): void {
    if (this.list) {
      if (result.reason === 'conflict' && result.list?.ok) {
        const reply = result.list.reply;
        // A page still on its way was asked of the root that moved: its reply must never overwrite the recovered list or bring back the old token.
        this.gate.retire();
        this.dropCards();
        this.list.held = { active: null, archived: null };
        this.setPage(false, { state: 'ready', at: this.now(), value: { reply, changes: [...reply.changes], next: reply.next, more: 'idle', token: reply.root.token, stores: reply.stores } });
        this.list.archived = null;
      }
      this.list.returned = { reason: result.reason };
    }
    this.change = null;
    this.shownKind = 'stage';
  }

  private readChange(held: ChangeState): void {
    if (this.directory === null || held.token === null) return;
    const { identity, token } = held, directory = this.directory;
    const ticket = this.gate.begin(held.key);
    void this.send(() => readOpenSpecChange(this.hooks.service(ticket.live), this.hooks.health(), { directory, token, identity })).then(result => {
      if (!this.accept(ticket) || this.change !== held) return;
      if (!result.ok && STAGE_REFUSALS.has(result.reason)) this.returnToStage(result);
      else if (!result.ok) held.change = failedRead(result); // a busy service, a failed or malformed read: said in place, nothing taken away
      else { held.change = { state: 'ready', value: result.reply, at: this.now() }; if (this.list) this.list.returned = null; }
      this.readWaitingList();
      this.hooks.changed();
    });
    this.readEvidence(held);
  }

  private readEvidence(held: ChangeState): void {
    if (this.directory === null || held.token === null) return;
    const source = this.hooks.evidenceSource();
    if (!source) {
      held.evidence = { state: 'failed', reason: 'unsupported', failure: { kind: 'unavailable', code: 'NO_STORE', message: 'No progress store is read.' } };
      return;
    }
    held.evidence = { state: 'loading' };
    const ticket = this.gate.begin(JSON.stringify(['evidence', held.key]));
    const request = { directory: this.directory, token: held.token, identity: held.identity, storeId: source.storeId, binding: source.binding };
    void this.send(() => readOpenSpecEvidence(this.hooks.service(ticket.live), this.hooks.health(), request)).then(result => {
      if (!this.accept(ticket) || this.change !== held) return;
      held.evidence = result.ok ? { state: 'ready', value: result.reply, at: this.now() } : failedRead(result);
      this.hooks.changed();
    });
  }

  private requestDocument(held: ChangeState, id: string): void {
    if (this.directory === null || held.token === null) return;
    const existing = held.documents.get(id);
    if (existing && existing.state !== 'failed') return;
    held.documents.set(id, { state: 'loading' });
    // Asked for the first time from a paint, which shows it being read; asked for again by Try again.
    if (existing) this.hooks.changed();
    const generation = held.generation;
    const ticket = this.gate.begin(JSON.stringify(['document', held.key, id]));
    const { token, identity } = held, directory = this.directory;
    void this.send(() => readOpenSpecDocumentText(this.hooks.service(ticket.live), this.hooks.health(), { directory, token, identity, document: id })).then(result => {
      if (!this.accept(ticket) || this.change !== held || held.generation !== generation) return;
      // The root moved under the open change: its token is stale, so it is dropped with the rest of the change.
      if (!result.ok && result.reason === 'conflict') { this.returnToStage(result); this.hooks.changed(); return; }
      held.documents.set(id, result.ok ? { state: 'ready', value: result.reply, at: this.now() } : failedRead(result));
      this.hooks.changed();
    });
  }

  /** Read the open change with its evidence once more. An open document is read again when asked for. */
  refreshPlan(): void {
    this.reread(() => {
      const { change } = this;
      if (!change) return;
      change.change = { state: 'loading' };
      change.documents = new Map();
      change.generation++;
      this.readChange(change);
    });
  }
  /** Read the list again; an open change keeps its reading. */
  refreshList(): void { this.reread(() => this.rereadList()); }
  private reread(run: () => void): void {
    if (this.disposed || this.shownKind === 'none') return;
    if (this.scopeProblem !== null && this.scopeProblem !== 'removed') this.settleScope();
    if (this.scopeProblem === null) { run(); for (const module of this.modules()) module.refreshed?.(); }
    this.hooks.changed();
  }

  /**
   * Read the list from its first page, and Archived again if it was opened. Beginning each read under its list key
   * retires any list read still in flight (a page or a continuation), so its late reply is dropped; the open change's
   * reads have their own keys and stand.
   */
  private rereadList(): void {
    const archivedOpen = !!this.list?.archived;
    this.list = newList(this.list?.held);
    this.listWaits = false;
    this.readList(false);
    if (archivedOpen) this.readList(true);
  }

  /** The reader's own choice of what is listed: another folder or a registered repository. Retires what was read. */
  chooseScope(option: { directory: string; store: string | null }): void {
    if (!this.available || this.hooks.surface === 'panel') return;
    const entry = listedFolder(this.workspace(), option.directory);
    if (!entry) return;
    this.frameDirectory = this.hooks.context().directory;
    this.directory = entry.directory;
    this.store = option.store;
    this.scopeProblem = null;
    // What was read belongs to the folder or repository it was read for: retire it, then read the new one.
    this.drop('retire');
    const reason = this.gate.observe(this.readingContext());
    if (reason) this.retired.push(reason);
    this.shownKind = 'stage';
    this.readList(false);
    this.hooks.changed();
  }

  /** Archived changes are read once their fold is opened. */
  openFold(): void {
    if (!this.list || this.list.archived) return;
    this.readList(true);
    this.hooks.changed();
  }

  private morePage(archived: boolean): void {
    const read = this.page(archived);
    if (read?.state !== 'ready' || read.value.next === null || read.value.more === 'loading') return;
    this.readList(archived, read.value.next);
    this.hooks.changed();
  }

  // -- the slots --------------------------------------------------------------------------------

  private calls(): OpenSpecCalls {
    return {
      openPlan: plan => this.openLinkedPlan(plan),
      openUrl: url => { this.hooks.openUrl(url); },
      sessionLabel: id => this.hooks.sessionLabel(id),
      announce: text => { if (!this.disposed) this.hooks.announce(text); },
      backToPlan: () => this.finish(),
      refresh: () => this.refreshPlan(),
      composeDraft: text => composeDraft(this.hooks.compose, text),
      copyText: text => this.hooks.copyText(text),
    };
  }

  private scopeFacts(): ScopeFacts { return { directory: this.directory, store: this.store }; }

  private stageReading(): StageReading {
    const list = this.list;
    return { active: list?.active ?? { state: 'loading' }, archived: list?.archived ?? null, held: list?.held ?? { active: null, archived: null }, returned: list?.returned ?? null, more: archived => this.morePage(archived) };
  }

  private changeReading(): ChangeReading | null {
    const held = this.change;
    if (!held) return null;
    const own = () => this.change === held && !this.disposed;
    return {
      scopeKey: held.key, identity: held.identity, change: held.change, evidence: held.evidence, view: held.view,
      setView: view => { if (own() && held.view !== view) { held.view = view; this.hooks.changed(); } },
      unfinished: held.unfinished,
      setUnfinished: unfinished => { if (own() && held.unfinished !== unfinished) { held.unfinished = unfinished; this.hooks.changed(); } },
      selected: held.selected,
      select: (card, quiet) => { if (own() && held.selected !== card) { held.selected = card; if (!quiet) this.hooks.changed(); } },
      groups: { get: id => held.groups.get(id), set: (id, open) => { if (own() && held.groups.get(id) !== open) { held.groups.set(id, open); this.hooks.changed(); } } },
      documents: {
        selected: held.selectedDocument,
        select: id => { if (own()) { held.selectedDocument = id; held.view = 'document'; this.hooks.changed(); } },
        mode: held.mode, setMode: mode => { if (own()) { held.mode = mode; this.hooks.changed(); } },
        folds: { get: id => held.sections.get(id), set: (id, open) => { held.sections.set(id, open); } },
        text: id => held.documents.get(id) ?? null,
        request: id => { if (own()) this.requestDocument(held, id); },
      },
    };
  }

  listProblem(locale: InterfaceLanguage): string | null { return this.list?.active.state === 'failed' ? boardView.listFailed(locale) : null; }
  sections(locale: InterfaceLanguage): ToolSection[] {
    const base = { locale, placement: 'rail' as const, calls: this.calls() };
    return [boardView.changesSection({ locale, stage: this.stageReading(), drawings: this.drawings, drafts: () => drafts.renderDrafts({ ...base, scope: this.scopeFacts() }) })];
  }

  /** The open change: its header, the switch of its views and the one that is shown. The views never see anything but their slots. */
  renderPlan(locale: InterfaceLanguage, frame: PlanFrame): HTMLElement {
    const change = this.changeReading()!, base = { locale, placement: frame.placement, calls: this.calls() }, scope = this.scopeFacts(), slot: ReadingViewSlot = { ...base, change };
    const box = document.createElement('div');
    box.className = 'ap-openspec';
    box.dataset.testid = 'openspec-change';
    box.dataset.placement = frame.placement;
    const views = surfaceViewSwitch(change.view, view => change.setView(view), locale, false, change.view === 'list' ? { unfinished: change.unfinished, set: change.setUnfinished } : undefined);
    box.append(
      boardView.renderChangeHeader({ ...base, frame, scope, stage: this.stageReading(), change, fromPlan: frame.placement !== 'rail' && this.origin !== null && this.origin.change === this.change, actions: drafts.changeDrafts({ ...base, scope }, change) }),
      ...withViews(views, change.view === 'map' ? mapView.renderMap({ ...slot, viewSwitch: views })
        : change.view === 'list' ? readingViews.renderList(slot)
        : change.view === 'document' ? readingViews.renderDocument(slot) : readingViews.renderHistory(slot)));
    escapeCloses(box, () => change.view === 'map' && mapView.close());
    return box;
  }
  beforePaint(): void {
    const shown = this.shownKind === 'change' ? this.changeReading() : null;
    boardView.sync?.(shown); drafts.sync?.(shown);
    mapView.sync?.(shown?.view === 'map' ? shown : null);
    readingViews.sync?.(shown && shown.view !== 'map' ? shown : null);
  }

  /** The frame attached its paint: each view may settle what it holds in the document. */
  afterPaint(root: HTMLElement): boolean {
    if (this.shownKind !== 'none') for (const module of this.modules()) module.afterPaint?.(root);
    return false;
  }
}

/** The completeness of pages read one after another: incomplete when any page is, with the reasons of every page. */
function mergeCompleteness(held: Completeness, page: Completeness): Completeness {
  const reasons = [...held.reasons];
  for (const reason of page.reasons) if (!reasons.includes(reason)) reasons.push(reason);
  return { complete: held.complete && page.complete, reasons };
}

/**
 * An incomplete zero in the rail footer or the board's top bar: the Needs you entry is painted with no number while the
 * count behind it may be low. That is the one case where the indicator is shown beside Project plans.
 */
export function incompleteZeroShown(root: ParentNode, inbox: { model: { availability: string; complete: boolean } } | null, truncated: boolean): boolean {
  if (!inbox || inbox.model.availability !== 'ready' || (inbox.model.complete && !truncated)) return false;
  const toggle = root.querySelector('[data-testid="needs-you-toggle"]');
  return !!toggle && !toggle.querySelector('.ap-inbox-count');
}
