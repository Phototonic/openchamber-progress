// The reader of the five planning tools that keep their plans in files. It reads their list, one plan and its documents through
// the service, and hands the shell a section for each tool and the detail of the open plan. It writes no file. Of what was read only
// counts, times and scrambled ids are kept for the next visit (plan-seen.ts).
//
// Reads happen only when the reader opens the list, a plan or a document, or refreshes. What was read stays on screen while it is
// read again, so a Refresh moves nothing; it is dropped as soon as it can no longer be shown to be this project's.
import { PROJECT_PLAN_LIMITS, PROJECT_PLAN_TOOLS, projectPlanKey, projectPlansEnabled, superpowersElsewhereEnabled, type ProjectPlanId, type ProjectPlanListReply, type ProjectPlanReading, type ProjectPlanReply, type ProjectPlanSummary, type ProjectPlanTool } from '../../shared/project-plans.ts';
import type { CopyResult } from './clipboard.ts';
import { composeDraft, type DraftCalls } from './compose-draft.ts';
import type { InterfaceLanguage } from './i18n.ts';
import type { RetireReason } from './openspec.ts';
import { TOOL_NAMES, type PlanningTool } from './planning-tools.ts';
import type { FreshTasks, PlanSeen, SeenReading } from './plan-seen.ts';
import { filePlanView } from './project-plans-file-view.ts';
import { freshWords, psay, readFailureText, sentences, type FreshWords } from './project-plans-copy.ts';
import { PLAN_RANK, type PlanRow, type ToolSection } from './project-plans-list.ts';
import { cleanName, filePlan, goneText, isFinished, isUntracked, miniOfPlan, planWord, toolOfFile, unreadFiles, unreadGaps, wordShown, type FilePlan, type FilePlanView } from './project-plans-model.ts';
import { note, type PlanFrame } from './project-plans-parts.ts';
import type { ToolReading } from './project-plans-reading.ts';
import { ReadingScope, settled, unread, type FrameContext, type Held } from './project-plans-scope.ts';
import type { SheetMode } from './project-plans-pages.ts';
import type { MiniTask } from './project-plans-visuals.ts';
import { readProjectPlan, readProjectPlanDocument, readProjectPlans, type PlanRead, type ProjectPlanDocumentText, type ServiceHost } from './source.ts';

/** What is held of the open plan. Views read it and never keep it. */
export interface FilePlanState {
  readonly key: string;
  readonly id: ProjectPlanId;
  /** Its title as last read. */
  title: string;
  read: Held<ProjectPlanReply>;
  /** What is shown, read at `planAt`; null when there is none. */
  plan: FilePlan | null;
  planAt: number;
  /** It was read, and its file or folder is not there. */
  gone: boolean;
  /** The selected item left the plan with the last reading. */
  lost: boolean;
  /** Null until the reader chooses: the map, or the document of a plan without tasks. */
  view: FilePlanView | null;
  unfinished: boolean;
  /** The key of the one selected item, the same in Map and List. */
  selected: string | null;
  /** Map-local ids, kept while the plan is open. */
  readonly cards: Map<string, string>;
  /** The chosen document, and what was read of each. */
  document: string | null;
  readonly documents: Map<string, Held<ProjectPlanDocumentText>>;
  /** The task document as sections or as its text, and the sections the reader opened or folded. */
  mode: SheetMode;
  readonly folds: Map<string, boolean>;
}
export interface FilePlanCalls extends DraftCalls {
  refresh(): void;
  setView(view: FilePlanView): void;
  setUnfinished(unfinished: boolean): void;
  /** `quiet`: the caller repaints its own part. `focus`: move focus to the item once painted. */
  select(key: string | null, how?: { quiet?: boolean; focus?: boolean }): void;
  /** Show a document, from wherever its page stands. */
  chooseDocument(id: string): void;
  setMode(mode: SheetMode): void;
  readDocument(id: string): void;
  openUrl(url: string): void;
  /** Opens the OpenSpec change of this name, or null when the folder's list does not have it. */
  openspec(name: string): (() => void) | null;
}
export interface FilePlanSlot { readonly locale: InterfaceLanguage; readonly frame: PlanFrame; readonly state: FilePlanState; readonly calls: FilePlanCalls;
  /** What was done since the earlier reading this one is compared with, and the tasks that are known to be. Null when nothing was, or nothing can be compared. */
  readonly fresh: { readonly words: FreshWords; readonly keys: ReadonlySet<string> } | null;
}

export interface FilePlansHooks {
  /** A proxy whose requests are refused once `current` is false. */
  service(current: () => boolean): ServiceHost;
  health(): { readonly projectPlans?: unknown; readonly superpowersElsewhere?: unknown } | null;
  context(): FrameContext;
  changed(): void;
  announce(text: string): void;
  /** Host compose in append mode. */
  compose(text: string): Promise<void>;
  copyText(text: string): Promise<CopyResult>;
  openUrl(url: string): void;
  openspec(name: string): (() => void) | null;
  language(): InterfaceLanguage;
  /** The tools whose plans the list holds now: no other is asked for. */
  wanted(): readonly PlanningTool[];
  /** What was last read of each plan here. */
  seen: PlanSeen;
  now?(): number;
  surface: 'panel' | 'page';
}

const LIST = 'list', CARD = 'card';

export class FilePlansReading implements ToolReading {
  readonly tools: readonly PlanningTool[] = PROJECT_PLAN_TOOLS;
  private readonly hooks: FilePlansHooks;
  readonly scope: ReadingScope;
  private open = false;
  private list: Held<ProjectPlanListReply> = unread();
  /** The tools the last read of the list asked for, and those that the shown reply is about. */
  private asked: readonly ProjectPlanTool[] = [];
  private held: readonly ProjectPlanTool[] = [];
  private plan: FilePlanState | null = null;
  private focus: string | null = null;
  /** What was read for the cards of this list: a plan's newer summary and its small map. Asked once each, whatever came of it. */
  private readonly drawn = new Map<string, { summary: ProjectPlanSummary; at: number; drawing: readonly MiniTask[] | null }>();
  private readonly drawingAsked = new Set<string>();
  private drawingNow: string | null = null;
  /** The unasked reading of the open plan has more done than the one before. */
  private unsaid = false;
  private disposed = false;

  constructor(hooks: FilePlansHooks) { this.hooks = hooks; this.scope = new ReadingScope(hooks.surface, () => hooks.context()); }

  get available(): boolean { return !this.disposed && projectPlansEnabled(this.hooks.health()); }
  get checked(): boolean { return this.open; }
  get listBusy(): boolean { return this.open && this.list.busy; }
  get planBusy(): boolean { return this.plan?.read.busy === true; }
  get cardBusy(): boolean { return this.drawingNow !== null; }
  get cardsAsked(): number { return this.drawingAsked.size; }
  get opened(): { tool: PlanningTool; key: string; row: PlanRow } | null {
    const { plan } = this;
    if (!this.open || !plan) return null;
    const listed = plan.plan?.reading ?? this.list.reply?.plans.find(at => projectPlanKey(at.id) === plan.key);
    return { tool: plan.id.tool, key: plan.key, row: listed ? this.row(listed, this.hooks.language(), plan.plan ? plan.planAt : this.list.at) : { key: plan.key, title: plan.title, word: null, count: null, rank: PLAN_RANK.untouched } };
  }

  observe(): RetireReason | null {
    if (this.disposed || !this.open) return null;
    if (!this.available) { this.close(); return null; }
    const why = this.scope.observe();
    if (why === 'account' || why === 'session') { this.close(); return why; }
    if (why === null) return null;
    this.drop();
    if (this.scope.problem === null) this.readList();
    this.hooks.changed();
    return why;
  }
  private drop(): void { this.scope.gate.retire(); this.list = unread(); this.asked = this.held = []; this.plan = null; this.focus = null; this.dropCards(); filePlanView.retire(); }
  private dropCards(): void { this.scope.gate.begin(CARD); this.drawingNow = null; this.drawn.clear(); this.drawingAsked.clear(); }

  show(directory: string | null): void {
    if (!this.available || this.open) return;
    this.scope.begin(directory);
    this.open = true;
    if (this.scope.problem === null) this.readList();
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
    if (!this.plan) return;
    this.closePlan();
    this.hooks.changed();
  }
  private closePlan(): void {
    const { plan } = this;
    if (!plan) return;
    this.scope.gate.begin(plan.key); // its reply, if one is on its way, is late now
    for (const id of plan.documents.keys()) this.scope.gate.begin(documentKey(plan, id));
    this.plan = null;
    filePlanView.retire();
  }

  // -- reads ------------------------------------------------------------------------------------

  private now(): number { return (this.hooks.now ?? Date.now)(); }
  /** Run one read; its reply counts only while its ticket stands in the context as it is when it arrives. */
  private read<T>(key: string, send: (host: ServiceHost) => Promise<PlanRead<T>>, done: (result: PlanRead<T>) => void): void {
    const ticket = this.scope.gate.begin(key);
    void send(this.hooks.service(ticket.live)).then(result => {
      if (this.disposed) return;
      this.observe();
      if (!ticket.live()) return;
      done(result);
      this.hooks.changed();
    });
  }
  private readList(): void {
    const directory = this.scope.directory;
    if (directory === null || this.scope.problem !== null) return;
    const tools = this.wanted();
    if (!tools.length) { this.list = { ...this.list, busy: false }; return; }
    this.asked = tools;
    this.list = { ...this.list, busy: true };
    this.hooks.seen.load();
    // A service that does not know the key refuses the request.
    const elsewhere = tools.includes('superpowers') && superpowersElsewhereEnabled(this.hooks.health()) ? { elsewhere: true as const } : {};
    this.read(LIST, host => readProjectPlans(host, this.hooks.health(), { directory, tools, ...elsewhere }), result => {
      this.list = settled(this.list, result, this.now());
      // The small maps belong to the list they were read for.
      if (!result.ok) return;
      this.held = tools; this.dropCards();
      this.hooks.seen.listed(result.reply.plans.map(plan => [this.seenId(plan.id), seenReading(plan, this.list.at)] as const));
    });
  }
  private wanted(): ProjectPlanTool[] { const wanted = this.hooks.wanted(); return PROJECT_PLAN_TOOLS.filter(tool => wanted.includes(tool)); }
  widen(): void { if (this.open && this.wanted().some(tool => !this.asked.includes(tool))) this.readList(); }
  readCard(_tool: PlanningTool, key: string): boolean {
    const directory = this.scope.directory, listed = this.list.reply?.plans.find(at => projectPlanKey(at.id) === key);
    if (!this.open || directory === null || this.scope.problem !== null || !listed || this.drawingNow !== null || this.drawingAsked.has(key)) return false;
    this.drawingAsked.add(key);
    this.drawingNow = key;
    this.read(CARD, host => readProjectPlan(host, this.hooks.health(), { directory, id: listed.id }), result => {
      this.drawingNow = null;
      if (result.ok && result.reply.plan) this.drawn.set(key, { summary: result.reply.plan, at: this.now(), drawing: miniOfPlan(filePlan(result.reply.plan)) });
    });
    return true;
  }
  /** Of the folder that is read now. */
  private seenId(id: ProjectPlanId): string { return this.hooks.seen.id(this.hooks.context().account, this.scope.directory!, id); }
  /** What the open plan has done since the earlier reading. The card of a plan has its own reading, and so its own number. */
  private freshOf(plan: FilePlanState): FreshTasks | null { return plan.plan && this.hooks.seen.fresh(this.seenId(plan.id), seenReading(plan.plan.reading, plan.planAt, true)); }
  private wordsOf(fresh: FreshTasks | null, locale: InterfaceLanguage): FreshWords | null { return fresh && freshWords(fresh, this.now(), locale); }
  news(locale: InterfaceLanguage): string | null {
    const { plan, unsaid } = this;
    this.unsaid = false;
    return unsaid && plan ? this.wordsOf(this.freshOf(plan), locale)?.more ?? null : null;
  }
  private readPlan(plan: FilePlanState, asked = false): void {
    const directory = this.scope.directory!;
    this.unsaid = false;
    plan.read = { ...plan.read, busy: true };
    this.read(plan.key, host => readProjectPlan(host, this.hooks.health(), { directory, id: plan.id }), result => {
      if (this.plan !== plan) return;
      plan.read = settled(plan.read, result, this.now());
      const before = plan.plan ? this.freshOf(plan) : undefined;
      if (result.ok) this.accept(plan, result.reply);
      const now = this.freshOf(plan);
      // Only what this reading brought: a number that stood there already was read with the plan.
      this.unsaid = result.ok && before !== undefined && now !== null && (before === null || now.at !== before.at || now.n > before.n);
      if (!asked) return;
      const locale = this.hooks.language(), more = this.news(locale), say = (text: string) => this.hooks.announce(more ? sentences([text, more], locale) : text);
      say(!result.ok ? readFailureText(result.reason, 'plan', locale) : plan.lost && plan.plan ? goneText(plan.plan.reading, locale) : psay(plan.gone ? 'planGone' : plan.plan?.reading.complete === false ? 'incomplete' : 'planRefreshed', locale));
    });
  }
  private accept(plan: FilePlanState, reply: ProjectPlanReply): void {
    if (!reply.plan) {
      plan.plan = null; plan.selected = null; plan.gone = true;
      // The list still offers what is gone.
      this.readList();
      return;
    }
    plan.plan = filePlan(reply.plan);
    plan.planAt = plan.read.at;
    this.hooks.seen.touch(this.seenId(plan.id), seenReading(reply.plan, plan.planAt, true));
    plan.title = cleanName(reply.plan.title);
    plan.gone = false;
    plan.lost = plan.selected !== null && !plan.plan.byKey.has(plan.selected);
    if (plan.lost) plan.selected = null;
    for (const item of reply.plan.items) if (!plan.cards.has(item.key)) plan.cards.set(item.key, `i${plan.cards.size + 1}`);
    if (plan.document !== null && !reply.plan.documents.some(at => at.id === plan.document)) plan.document = null;
  }
  private readDocument(plan: FilePlanState, id: string): void {
    const directory = this.scope.directory;
    if (directory === null || this.scope.problem !== null) return;
    plan.documents.set(id, { ...plan.documents.get(id) ?? unread<ProjectPlanDocumentText>(), busy: true });
    this.read(documentKey(plan, id), host => readProjectPlanDocument(host, this.hooks.health(), { directory, id: plan.id, document: id }), result => {
      if (this.plan === plan) plan.documents.set(id, settled(plan.documents.get(id)!, result, this.now()));
    });
  }

  refreshList(): void { this.reread(() => this.readList()); }
  refreshPlan(asked: boolean): void {
    this.reread(() => {
      const { plan } = this;
      if (!plan) return;
      this.readPlan(plan, asked);
      // A document on screen is read again; any other when it is chosen again, and a reply still on its way for it is late now.
      for (const id of [...plan.documents.keys()]) if (id === plan.document && plan.view === 'document') this.readDocument(plan, id); else { this.scope.gate.begin(documentKey(plan, id)); plan.documents.delete(id); }
      filePlanView.refreshed();
    });
  }
  private reread(run: () => void): void {
    if (this.disposed || !this.open || this.scope.problem === 'removed') return;
    if (this.scope.problem !== null) this.scope.settle();
    if (this.scope.problem === null) run();
    this.hooks.changed();
  }

  openRow(_tool: PlanningTool, key: string): boolean {
    const listed = this.list.reply?.plans.find(at => projectPlanKey(at.id) === key);
    if (!this.open || !listed) return false;
    if (this.plan?.key === key) return true;
    this.closePlan();
    this.plan = { key, id: listed.id, title: cleanName(listed.title), read: unread(), plan: null, planAt: 0, gone: false, lost: false, view: null, unfinished: false, selected: null, cards: new Map(), document: null, documents: new Map(), mode: 'sections', folds: new Map() };
    this.readPlan(this.plan);
    this.hooks.changed();
    return true;
  }

  // -- the list ---------------------------------------------------------------------------------

  private row(plan: ProjectPlanSummary, locale: InterfaceLanguage, at = this.list.at): PlanRow {
    const key = projectPlanKey(plan.id), card = this.drawn.get(key), now = card?.summary ?? plan;
    const note = plan.note && now.note, title = cleanName(plan.title), { total, done, stopped, unknown } = now.counts, counted = total > 0 && !isUntracked(now), asks = plan.verification === 'person' ? PLAN_RANK.person : plan.verification === 'gaps' ? PLAN_RANK.problems : null;
    return {
      key, title, word: planWord(now, locale), shown: wordShown(now) && now.verification !== 'person', count: counted ? { done, total } : null, fresh: this.wordsOf(this.hooks.seen.fresh(this.seenId(plan.id), seenReading(now, card?.at ?? at)), locale), parts: { stopped, unknown }, person: now.verification === 'person',
      ...(counted || isUntracked(now) || note ? {} : { noCount: psay('noTasksShort', locale) }),
      rank: asks ?? (plan.counts.total === 0 ? PLAN_RANK.noTasks : plan.counts.done > 0 || plan.current || plan.work === 'active' ? PLAN_RANK.started : PLAN_RANK.untouched),
      note, mine: plan.current && plan.sessions.some(id => id === this.hooks.context().session),
      draws: plan.counts.total > 0, ...(card ? { drawing: card.drawing } : {}),
    };
  }
  listProblem(locale: InterfaceLanguage): string | null { return this.list.failed ? readFailureText(this.list.failed, 'list', locale) : null; }

  /** A failed read is the shell's to say, once: the plans of all these tools are read together. */
  sections(locale: InterfaceLanguage): ToolSection[] {
    const { reply, busy, at, failed } = this.list;
    return PROJECT_PLAN_TOOLS.map((tool): ToolSection => {
      const base = { tool, busy, at: reply ? at : 0, how: null, rows: [], fold: null, notes: [], unread: [], empty: null };
      // The shown reply may be older than the wish for this tool's plans.
      if (!reply || (!this.held.includes(tool) && this.asked.includes(tool))) return { ...base, at: 0, state: failed ? 'failed' : 'reading' };
      const plans = reply.plans.filter(plan => plan.id.tool === tool), gaps = reply.gaps.filter(gap => toolOfFile(gap.file, reply.plans) === tool), files = unreadGaps(gaps);
      if (!plans.length && !gaps.length && !reply.tools.includes(tool)) return { ...base, state: 'none', empty: psay('noneOf', locale, { tool: TOOL_NAMES[tool] }) };
      const over = plans.filter(isFinished), rows = plans.filter(plan => !isFinished(plan)).map(plan => this.row(plan, locale)), hidden = this.hiddenIn(tool);
      return {
        ...base, state: 'read', how: psay('byFiles', locale), rows,
        unread: [...unreadFiles(files, locale), ...(gaps.some(gap => gap.reason === 'bound-reached') || (files.length === 0 && plans.some(plan => !plan.complete)) ? [psay('mayBeIncomplete', locale)] : [])],
        empty: rows.length ? null : over.length ? psay('noOpen', locale) : gaps.length ? null : psay('noneOf', locale, { tool: TOOL_NAMES[tool] }),
        facts: hidden ? [psay('hidden', locale, { n: hidden })] : [], openEnded: hidden > 0,
        fold: over.length ? { read: true, busy: false, rows: over.map(plan => this.row(plan, locale)), notes: [], empty: null } : null,
      };
    });
  }
  /** Tools whose list is full: only there can plans have been left out. */
  private full(): ProjectPlanTool[] { const plans = this.list.reply?.plans ?? []; return PROJECT_PLAN_TOOLS.filter(tool => plans.filter(plan => plan.id.tool === tool).length >= PROJECT_PLAN_LIMITS.plansPerTool); }
  private hiddenIn(tool: ProjectPlanTool): number { const full = this.full(); return full.length === 1 && full[0] === tool ? this.list.reply!.hidden : 0; }
  /** What was not read, or not listed, and belongs to no single tool. */
  unread(locale: InterfaceLanguage): string[] {
    const { reply } = this.list;
    if (!reply) return [];
    const loose = reply.gaps.filter(gap => toolOfFile(gap.file) === null), files = unreadGaps(loose);
    return [
      ...(reply.hidden > 0 && this.full().length !== 1 ? [psay('hidden', locale, { n: reply.hidden })] : []),
      ...(files.length ? unreadFiles(files, locale) : loose.length ? [psay('mayBeIncomplete', locale)] : []),
    ];
  }

  // -- the open plan ----------------------------------------------------------------------------

  renderPlan(locale: InterfaceLanguage, frame: PlanFrame): HTMLElement {
    const plan = this.plan!, when = (run: () => void) => { if (this.plan === plan) run(); };
    const fresh = this.freshOf(plan), words = this.wordsOf(fresh, locale);
    return filePlanView.render({
      locale, frame, state: plan, fresh: fresh && words && { words, keys: fresh.keys },
      calls: {
        announce: text => { if (!this.disposed) this.hooks.announce(text); }, composeDraft: text => composeDraft(this.hooks.compose, text), copyText: text => this.hooks.copyText(text),
        refresh: () => this.refreshPlan(true),
        setView: view => when(() => { if (plan.view !== view) { plan.view = view; this.hooks.changed(); } }),
        setUnfinished: unfinished => when(() => { plan.unfinished = unfinished; this.hooks.changed(); }),
        select: (key, how = {}) => when(() => {
          if (key !== null && !plan.plan?.byKey.has(key)) return;
          plan.selected = key; plan.lost = false;
          if (how.focus && key !== null) this.focus = key;
          if (!how.quiet) this.hooks.changed();
        }),
        chooseDocument: id => when(() => { plan.document = id; plan.view = 'document'; this.hooks.changed(); }),
        setMode: mode => when(() => { plan.mode = mode; this.hooks.changed(); }),
        readDocument: id => when(() => { this.readDocument(plan, id); this.hooks.changed(); }),
        openUrl: url => this.hooks.openUrl(url), openspec: name => this.hooks.openspec(name),
      },
    });
  }
  beforePaint(): void { filePlanView.sync(this.open ? this.plan : null); }
  /** The frame attached its paint: a link to another item puts focus on it. */
  afterPaint(root: HTMLElement): boolean {
    const key = this.focus;
    this.focus = null;
    const row = key === null ? null : root.querySelector<HTMLElement>(`[data-testid="tool-item"][data-focus-key="${CSS.escape(key)}"]`);
    row?.focus();
    return !!row;
  }
}
/** A plan's reading as it is compared with an earlier one. Its tasks are known only when the plan itself was read. */
const seenReading = (plan: ProjectPlanSummary | ProjectPlanReading, at: number, whole = false): SeenReading => ({ at, complete: plan.complete, counts: plan.counts, items: whole && 'items' in plan ? plan.items : null });
const documentKey = (plan: FilePlanState, id: string) => JSON.stringify([plan.key, id]);
