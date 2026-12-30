// View model for reading OpenSpec changes in the interface. Pure data: no strings, no DOM, no storage and no
// timers. It turns the adapter's checked replies into what the views draw (stage groups, artifact cards,
// grouped tasks, document choices, evidence per task) and holds the rules that must not drift between
// views: how a reading is keyed, when it is retired, how an upstream "blocked" artifact reads, how a hostile
// name is cleaned. Nothing here is ever written to device storage.
import {
  STAGES, STATE_REASONS, TEXT_CAPS, cleanLabel, identityKey, isOpenSpecFactOnlyReason,
  type ArtifactCounts, type ChangeIdentity, type ChangeReading, type ChangeSummary, type Completeness, type DocumentEntry, type EvidenceReply,
  type IncompleteReason, type ReasonCode, type Stage, type TaskCounts, type TaskEvidence, type TaskFile, type TaskRow,
} from '../../shared/openspec.ts';

// ---------------------------------------------------------------------------------------------
// Keys. Every key is a JSON tuple, so no component can run into its neighbour, and none is a name alone.
// ---------------------------------------------------------------------------------------------

/** The account and the directory a request named, exactly as the interface holds them. */
export interface ReadingScope { account: string; directory: string }

export const worktreeKey = (scope: ReadingScope): string => JSON.stringify(['worktree', scope.account, scope.directory]);
/** A registered store is read through a worktree's directory (the command is asked from it), so the directory belongs to the key. */
export const storeKey = (scope: ReadingScope, storeId: string): string => JSON.stringify(['store', scope.account, scope.directory, storeId]);
/** One list reading: the worktree or the store, active or archived changes. */
export const listKey = (scope: ReadingScope, storeId: string | null, archived: boolean): string => JSON.stringify(['list', scope.account, scope.directory, storeId, archived]);
/** One change: account, directory, origin (worktree or store id), name and archive entry. */
export const changeKey = (scope: ReadingScope, identity: ChangeIdentity): string => identityKey(scope, identity);
/** A task is placed by its file and line; its upstream number is a position that shifts and never identifies it. */
export const taskKey = (file: string, line: number): string => JSON.stringify([file, line]);

// ---------------------------------------------------------------------------------------------
// Retirement. A reading and the replies still in flight belong to one context; when any part of it
// changes they are all retired together. Held in memory only.
// ---------------------------------------------------------------------------------------------

export interface ReadingContext {
  account: string | null; session: string | null;
  /** The worktree directory the reading is for. */
  directory: string | null;
  /** The chosen registered store, or null for the worktree itself. */
  store: string | null;
  /** The host's current workspace list: the project roots and ready worktrees offered as directories. */
  workspace: readonly string[];
}
export type RetireReason = 'account' | 'session' | 'worktree' | 'store' | 'worktree-removed' | 'workspace';

const sameSet = (a: readonly string[], b: readonly string[]): boolean => {
  const left = new Set(a), right = new Set(b);
  return left.size === right.size && [...left].every(x => right.has(x));
};

/**
 * Why a reading held for `held` is no longer valid for `now`, or null. The first that applies, in this order:
 * account, session, worktree (another directory), store, worktree removed (the directory left the workspace list,
 * which the reader is told apart from an ordinary change) and any other change to the workspace list. The list is compared as a set:
 * the same directories in another order are the same list.
 */
export function retirementReason(held: ReadingContext, now: ReadingContext): RetireReason | null {
  if (held.account !== now.account) return 'account';
  if (held.session !== now.session) return 'session';
  if (held.directory !== now.directory) return 'worktree';
  if (held.store !== now.store) return 'store';
  if (now.directory !== null && held.workspace.includes(now.directory) && !now.workspace.includes(now.directory)) return 'worktree-removed';
  if (!sameSet(held.workspace, now.workspace)) return 'workspace';
  return null;
}

export interface ReadTicket {
  readonly key: string;
  /** False once the gate retired, or a newer read of the same key began. Pass it as the host's `isReadCurrent`. */
  live(): boolean;
}

/**
 * Holds the context of the open reading and hands a ticket to every read. A change of context clears every
 * live ticket at once; beginning a read of a key retires the older read of that key (Refresh while one is in flight).
 * A retired ticket's reply is dropped and nothing of it is painted.
 */
export class ReadingGate {
  private context: ReadingContext | null;
  private sequence = 0;
  private latest = new Map<string, number>();
  constructor(initial: ReadingContext | null = null) { this.context = initial ? snapshot(initial) : null; }

  /** The current context, or null before the first one. */
  get current(): ReadingContext | null { return this.context; }

  /** Offer the context as it is now. Returns why the held readings were retired, or null when they stand. */
  observe(now: ReadingContext): RetireReason | null {
    const held = this.context;
    const reason = held ? retirementReason(held, now) : null;
    this.context = snapshot(now);
    if (reason) this.retire();
    return reason;
  }

  /** Retire everything in flight without changing the context (closing the reading). */
  retire(): void { this.latest.clear(); }

  begin(key: string): ReadTicket {
    const sequence = ++this.sequence;
    this.latest.set(key, sequence);
    return { key, live: () => this.latest.get(key) === sequence };
  }
}

const snapshot = (c: ReadingContext): ReadingContext => ({ ...c, workspace: [...c.workspace] });

// ---------------------------------------------------------------------------------------------
// Labels. A folder name can hold anything; the label is for display only.
// ---------------------------------------------------------------------------------------------

export interface Label {
  text: string;
  /** Cleaned and cut to the cap; the full wording stays available to the accessible name. */
  shortened: boolean;
  /** Characters were removed or changed (control, direction, private-use, lone surrogates; white space collapsed). */
  altered: boolean;
}

/**
 * The cleaned, shortened label of a name: control and format characters (direction marks and overrides included),
 * line and paragraph separators, private-use characters and lone surrogates removed; white space collapsed; at least
 * one visible character. Built on the shared cleaning so the service and the interface agree.
 */
export function labelFor(name: string, cap: number = TEXT_CAPS.label): Label {
  const prepared = name.replace(/[\p{Cs}\p{Co}]/gu, ' ');
  const whole = cleanLabel(prepared, Number.MAX_SAFE_INTEGER);
  const shown = cleanLabel(prepared, cap);
  return { text: shown.text, shortened: shown.truncated, altered: whole.text !== name };
}

// ---------------------------------------------------------------------------------------------
// The two counts. Never combined; a count affected by unknown coverage stays a lower bound.
// ---------------------------------------------------------------------------------------------

export type ArtifactProgress = { kind: 'unknown' } | { kind: 'counted'; done: number; total: number; skipped: number; lowerBound: boolean };
export type TaskProgress =
  | { kind: 'counted'; checked: number; total: number }
  /** Some file was not read: this many are checked at least, with no total and no completion claim. */
  | { kind: 'lower-bound'; checked: number }
  | { kind: 'none' } | { kind: 'not-written' } | { kind: 'unknown' };

export function artifactProgress(counts: ArtifactCounts | null): ArtifactProgress {
  return counts ? { kind: 'counted', done: counts.done, total: counts.total, skipped: counts.skipped, lowerBound: !counts.exact } : { kind: 'unknown' };
}

export function taskProgress(counts: TaskCounts): TaskProgress {
  switch (counts.tracking) {
    case 'none': return { kind: 'none' };
    case 'not-written': return { kind: 'not-written' };
    case 'unknown': return { kind: 'unknown' };
    default: return counts.exact && counts.total !== null ? { kind: 'counted', checked: counts.checked, total: counts.total } : { kind: 'lower-bound', checked: counts.checked };
  }
}

/** The unchecked tasks of a fully read task file; null when the tasks are not all known. An archived change with some says so. */
export function uncheckedTasks(counts: TaskCounts): number | null {
  return counts.tracking === 'tracked' && counts.exact && counts.total !== null ? counts.total - counts.checked : null;
}

// ---------------------------------------------------------------------------------------------
// The stage board
// ---------------------------------------------------------------------------------------------

export interface StageGroup {
  stage: Stage | 'unknown';
  changes: ChangeSummary[];
  /** Null for Archived until its list was read: the board does not claim a count it has not read. */
  count: number | null;
}

/**
 * The five stages in their fixed order, then the unknown-stage group only when something is in it. Rows keep the
 * service's order. Archived is closed until the reader opens it, so before `archivedRead` it has no count.
 */
export function groupByStage(changes: readonly ChangeSummary[], archivedRead: boolean): StageGroup[] {
  const groups: StageGroup[] = STAGES.map(stage => {
    const rows = changes.filter(c => c.stage === stage);
    return { stage, changes: rows, count: stage === 'archived' && !archivedRead ? null : rows.length };
  });
  const unknown = changes.filter(c => c.stage === 'unknown');
  return unknown.length ? [...groups, { stage: 'unknown', changes: unknown, count: unknown.length }] : groups;
}

/** Continuation: a later page joins the held list by full identity, so a change seen twice is held once (the later reading wins its place). */
export function mergeChangePage(held: readonly ChangeSummary[], page: readonly ChangeSummary[]): ChangeSummary[] {
  const merged = [...held];
  const at = new Map(merged.map((c, i) => [JSON.stringify(c.identity), i] as const));
  for (const change of page) {
    const key = JSON.stringify(change.identity);
    const index = at.get(key);
    if (index === undefined) { at.set(key, merged.length); merged.push(change); } else merged[index] = change;
  }
  return merged;
}

// ---------------------------------------------------------------------------------------------
// Artifact projection for Map
// ---------------------------------------------------------------------------------------------

/** There is no blocked here: upstream "blocked" is `waiting` on earlier artifacts, which is not the product's Blocked state. */
export type CardState = 'done' | 'ready' | 'waiting' | 'skipped';
export interface ArtifactCard { id: string; label: Label; state: CardState; requires: string[]; /** Prerequisites still to be written (neither done nor skipped); empty unless waiting. */ waitingOn: string[] }
export interface ApplyCard { state: 'ready' | 'waiting'; requires: string[]; waitingOn: string[]; tasks: TaskProgress }
/** `met` when the earlier artifact is done or skipped: a skipped one does not make its dependents wait. */
export interface ArtifactEdge { from: string; to: string; met: boolean }
export interface ApplyEdge { from: string; met: boolean }
/** Items for the existing readiness derivation. The statuses a card can have map onto pending, done and skipped only. */
export interface ProjectedItem { id: string; kind: 'task'; status: 'pending' | 'done' | 'skipped'; dependencies: string[] }

export type ArtifactProjection =
  | { known: false; reason: ReasonCode }
  | {
    known: true; cards: ArtifactCard[]; apply: ApplyCard; edges: ArtifactEdge[]; applyEdges: ApplyEdge[];
    /** Artifacts that can be written now, in schema order. */
    writableNow: string[];
    /** Waiting artifacts that become writable once everything in `writableNow` is written. */
    unlockedByWriting: string[];
    /** The apply step's missing artifacts are all in `writableNow`. */
    applyUnlocked: boolean;
    items: ProjectedItem[];
  };

/** Whether a list holds every artifact its counts say the change has (skipped ones are counted apart). */
function artifactListAddsUp(artifacts: ChangeReading['artifacts'] & object, counts: ArtifactCounts): boolean {
  const skipped = artifacts.filter(a => a.status === 'skipped').length;
  return counts.skipped === skipped && counts.done === artifacts.filter(a => a.status === 'done').length && counts.total === artifacts.length - skipped;
}

const SCHEMA_REASONS: readonly ReasonCode[] = ['schema-unresolved', 'schema-not-default'];

export const applyListsOmitted = (reading: Pick<ChangeReading, 'omittedLists'>): boolean =>
  reading.omittedLists?.some(key => key === 'applyRequires' || key === 'applyMissing') === true;

export const taskListsOmitted = (reading: Pick<ChangeReading, 'omittedLists'>): boolean =>
  reading.omittedLists?.some(key => key === 'tasks' || key === 'taskFiles') === true;

/** Draws nothing invented: an unresolved schema gives `known: false` with the reason, never a default graph. The reason is the
 * schema's own when a gap or the completeness names it, else the first reason that says a part is missing (a fact about a root or
 * a link does not explain a missing graph), else `schema-unresolved`. */
export function projectArtifacts(reading: Pick<ChangeReading, 'artifacts' | 'applyRequires' | 'applyMissing' | 'taskCounts' | 'gaps' | 'omittedLists'> & Partial<Pick<ChangeReading, 'artifactCounts'>>, completeness?: Completeness): ArtifactProjection {
  const artifacts = reading.artifacts;
  if (applyListsOmitted(reading) || reading.omittedLists?.includes('artifacts')) return { known: false, reason: 'budget-reached' };
  // A list the service cut to fit its reply is a piece of the graph, not the graph: its cards, edges and "ready" marks would be
  // wrong (a prerequisite may be missing from it), so nothing is drawn from it.
  if (artifacts !== null && !completeness?.complete && completeness?.reasons.includes('budget-reached') && reading.artifactCounts && !artifactListAddsUp(artifacts, reading.artifactCounts)) {
    return { known: false, reason: 'budget-reached' };
  }
  // An empty list beside apply requirements is the last-resort shortened reply: the graph was dropped, not empty.
  if (artifacts === null || (artifacts.length === 0 && reading.applyRequires.length > 0)) {
    const reasons = [...reading.gaps.map(g => g.reason), ...(completeness?.reasons ?? [])];
    const reason = reasons.find(r => SCHEMA_REASONS.includes(r)) ?? reasons.find(r => !(STATE_REASONS as readonly ReasonCode[]).includes(r));
    return { known: false, reason: reason ?? 'schema-unresolved' };
  }
  const settled = new Set(artifacts.filter(a => a.status === 'done' || a.status === 'skipped').map(a => a.id));
  const cards = artifacts.map((a): ArtifactCard => ({
    id: a.id, label: labelFor(a.id), requires: [...a.requires],
    state: a.status === 'blocked' ? 'waiting' : a.status,
    waitingOn: a.status === 'blocked' ? [...a.missing] : [],
  }));
  const edges = artifacts.flatMap(a => a.requires.map((from): ArtifactEdge => ({ from, to: a.id, met: settled.has(from) })));
  const applyWaiting = [...reading.applyMissing];
  const apply: ApplyCard = { state: applyWaiting.length > 0 ? 'waiting' : 'ready', requires: [...reading.applyRequires], waitingOn: applyWaiting, tasks: taskProgress(reading.taskCounts) };
  const writableNow = cards.filter(c => c.state === 'ready').map(c => c.id);
  const writable = new Set(writableNow);
  const skipped = new Set(cards.filter(c => c.state === 'skipped').map(c => c.id));
  return {
    known: true, cards, apply, edges,
    applyEdges: reading.applyRequires.map(from => ({ from, met: settled.has(from) })),
    writableNow,
    unlockedByWriting: cards.filter(c => c.state === 'waiting' && c.waitingOn.length > 0 && c.waitingOn.every(id => writable.has(id))).map(c => c.id),
    applyUnlocked: applyWaiting.length > 0 && applyWaiting.every(id => writable.has(id)),
    // A skipped prerequisite is satisfied, so it is left out here: the readiness derivation would otherwise treat the dependent as skipped too.
    items: cards.map((c): ProjectedItem => ({ id: c.id, kind: 'task', status: c.state === 'done' ? 'done' : c.state === 'skipped' ? 'skipped' : 'pending', dependencies: c.requires.filter(id => !skipped.has(id)) })),
  };
}

// ---------------------------------------------------------------------------------------------
// Tasks for List
// ---------------------------------------------------------------------------------------------

export interface TaskSection { heading: string | null; tasks: TaskRow[] }
export interface TaskGroup { file: string; state: TaskFile['state'] | 'unknown'; reason?: IncompleteReason; sections: TaskSection[] }
export interface TaskList {
  /** Files are shown as groups only when there is more than one. */
  showFiles: boolean;
  groups: TaskGroup[];
  /** `tasks` when the schema tracks a task file; the other three say, in one line, why there is nothing to list. */
  state: 'tasks' | 'no-tracking' | 'not-written' | 'unknown';
}

/**
 * Tasks under their file and then their heading, in the service's order. A file that was not written or not read keeps its place,
 * with its reason, and the other files' tasks stay. Rows are placed by file and line, never by number. With `unfinishedOnly`
 * the checked tasks and any section left empty drop out; the file groups stay.
 */
export function groupTasks(reading: Pick<ChangeReading, 'tasks' | 'taskFiles' | 'taskCounts' | 'omittedLists'>, options: { unfinishedOnly?: boolean } = {}): TaskList {
  const order = reading.taskFiles.map(f => f.file);
  const filesCut = reading.omittedLists?.includes('taskFiles') === true;
  for (const row of reading.tasks) {
    if (!order.includes(row.file) && !(filesCut && options.unfinishedOnly && row.checked)) order.push(row.file);
  }
  const groups = order.map((file): TaskGroup => {
    const info = reading.taskFiles.find(f => f.file === file);
    const sections: TaskSection[] = [];
    for (const row of reading.tasks) {
      if (row.file !== file || (options.unfinishedOnly && row.checked)) continue;
      const last = sections[sections.length - 1];
      if (last && last.heading === row.heading) last.tasks.push(row); else sections.push({ heading: row.heading, tasks: [row] });
    }
    return { file, state: info?.state ?? (filesCut ? 'unknown' : 'read'), ...(info?.reason ? { reason: info.reason } : {}), sections };
  });
  const tracking = reading.taskCounts.tracking;
  const noRowsKnown = groups.length === 0 && (tracking === 'unknown' || taskListsOmitted(reading));
  return {
    showFiles: groups.length > 1 || filesCut,
    groups, state: tracking === 'none' ? 'no-tracking' : tracking === 'not-written' ? 'not-written' : noRowsKnown ? 'unknown' : 'tasks',
  };
}

/** One task group of a change: a heading of its task file with the tasks under it. */
export interface ChangePart { /** File, heading and which of several equal headings. */ id: string; file: string; heading: string | null; tasks: TaskRow[]; done: number }
/** The groups in the order of the files, or null unless every task is known: a group that may have more tasks has no honest count. */
export function changeParts(reading: Pick<ChangeReading, 'tasks' | 'taskFiles' | 'taskCounts' | 'omittedLists'>): ChangePart[] | null {
  const progress = taskProgress(reading.taskCounts);
  if (progress.kind !== 'counted' || progress.total === 0 || progress.total !== reading.tasks.length || taskListsOmitted(reading)) return null;
  const seen = new Map<string, number>();
  return groupTasks(reading).groups.flatMap(group => group.sections.map((section): ChangePart => {
    const name = JSON.stringify([group.file, section.heading]), nth = seen.get(name) ?? 0;
    seen.set(name, nth + 1);
    return { id: JSON.stringify([group.file, section.heading, nth]), file: group.file, heading: section.heading, tasks: section.tasks, done: section.tasks.filter(task => task.checked).length };
  }));
}

// ---------------------------------------------------------------------------------------------
// Documents for the reader
// ---------------------------------------------------------------------------------------------

export interface DocumentChoice {
  id: string; path: string; kind: DocumentEntry['kind'];
  /** What names it in the chooser: the capability of a spec delta, the artifact of a custom schema's file, else its path. Cleaned. */
  name: Label;
  state: DocumentEntry['state']; reason?: IncompleteReason;
  /** Only a listed document can be opened; the others say why they cannot. */
  selectable: boolean;
  /** The artifact it belongs to, where that is known. */
  artifact: string | null;
  /** An artifact without a file and without a path: it goes by the artifact's name. */
  unnamed?: true;
}
const ARTIFACT_OF: Partial<Record<DocumentEntry['kind'], string>> = { proposal: 'proposal', design: 'design', spec: 'specs', tasks: 'tasks' };

const KIND_OF: Partial<Record<string, DocumentEntry['kind']>> = { proposal: 'proposal', design: 'design', specs: 'spec', tasks: 'tasks' };
const KIND_ORDER: Record<DocumentEntry['kind'], number> = { proposal: 0, spec: 1, design: 2, tasks: 3, artifact: 4 };

/**
 * The documents in their order. `artifacts`: what the schema asks for. One that is known to have no file yet and is not in the
 * list is a choice too, as it is a card of the map; `unnamed` because no path is known for it.
 */
export function documentChoices(documents: readonly DocumentEntry[], artifacts: ChangeReading['artifacts'] = null): DocumentChoice[] {
  const listed = documents
    .map((d, index) => {
      const choice: DocumentChoice = {
        id: d.id, path: d.path, kind: d.kind, state: d.state, ...(d.reason ? { reason: d.reason } : {}), selectable: d.state === 'listed', artifact: d.artifact ?? ARTIFACT_OF[d.kind] ?? null,
        name: labelFor(d.kind === 'spec' && d.capability !== null ? d.capability : d.kind === 'artifact' && d.artifact !== null ? d.artifact : d.path),
      };
      return { choice, index };
    });
  const has = new Set(listed.map(({ choice }) => choice.artifact));
  const unwritten = (artifacts ?? []).filter(a => (a.status === 'ready' || a.status === 'blocked') && !has.has(a.id)).map((a, index) => ({
    choice: { id: `unwritten:${a.id}`, path: a.id, kind: KIND_OF[a.id] ?? 'artifact', name: labelFor(a.id), state: 'not-written', selectable: false, artifact: a.id, unnamed: true } satisfies DocumentChoice, index: listed.length + index,
  }));
  return [...listed, ...unwritten]
    .sort((a, b) => KIND_ORDER[a.choice.kind] - KIND_ORDER[b.choice.kind] || (a.choice.kind === 'spec' || a.choice.kind === 'artifact' ? a.choice.name.text.localeCompare(b.choice.name.text, 'en') : 0) || a.index - b.index)
    .map(x => x.choice);
}

// ---------------------------------------------------------------------------------------------
// Evidence, kept apart from the facts of the files
// ---------------------------------------------------------------------------------------------

export interface EvidenceView {
  /** Matched evidence by task position, one entry per reporting plan (two plans may report the same task). It never changes a mark, a count or a stage. */
  byTask: Map<string, TaskEvidence[]>;
  /** Matches that cannot be shown on a task of this reading: nothing at that position, other text there, or the text is not unique in the reading (the file changed between the two reads, or the reading cannot tell the task apart). They are shown on no task. */
  stale: TaskEvidence[];
  /** Service matches the guest cannot check against an incomplete task set; not evidence of a mismatch. */
  unconfirmed: { reason: 'budget-reached' | 'incomplete-tasks'; matches: readonly TaskEvidence[] } | null;
}

/**
 * The service's normalisation of task text for matching, kept in step with `normaliseTaskText` in service/openspec-evidence.ts
 * (a test holds the two equal): compatibility form, case, collapsed white space, one leading outline number removed. Empty means unmatchable.
 */
export function normaliseTaskText(text: string): string {
  const folded = text.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
  return folded.replace(/^(?:\d+(?:\.\d+)+\.?|\d+[.)])\s+/, '').trim();
}

/**
 * Attaches each match to a task only when this reading's row at the match's file and line holds exactly the matched text, and that
 * text (normalised as the service matches) belongs to no other row of the reading. Evidence is read separately from the change, so a
 * position alone could land on another task after an edit: anything else goes to `stale`.
 */
export function evidenceByTask(reading: Pick<ChangeReading, 'tasks' | 'omittedLists'>, evidence: Pick<EvidenceReply, 'available' | 'matched'>, completeness?: Completeness): EvidenceView {
  const view: EvidenceView = { byTask: new Map(), stale: [], unconfirmed: null };
  if (!evidence.available) return view;
  // The evidence and the displayed tasks are separate reads. A unique visible row is not proof of uniqueness in a partial source set.
  const budgetCut = taskListsOmitted(reading) || (reading.omittedLists === undefined && completeness?.reasons.includes('budget-reached'));
  const incomplete = completeness?.complete === false
    && (reading.omittedLists === undefined || completeness.reasons.some(r => r !== 'budget-reached' && !isOpenSpecFactOnlyReason(r)));
  if (budgetCut || incomplete || reading.tasks.some(t => t.lossy || t.textTruncated)) {
    if (evidence.matched.length > 0) view.unconfirmed = { reason: budgetCut ? 'budget-reached' : 'incomplete-tasks', matches: evidence.matched };
    return view;
  }
  const at = new Map(reading.tasks.map(t => [taskKey(t.file, t.line), t] as const));
  const perText = new Map<string, number>();
  for (const t of reading.tasks) { const n = normaliseTaskText(t.text); perText.set(n, (perText.get(n) ?? 0) + 1); }
  for (const m of evidence.matched) {
    const key = taskKey(m.task.file, m.task.line);
    const row = at.get(key);
    const unique = row !== undefined && (() => { const n = normaliseTaskText(row.text); return n !== '' && perText.get(n) === 1; })();
    if (!row || row.text !== m.task.text || !unique) view.stale.push(m);
    else if (view.byTask.has(key)) view.byTask.get(key)!.push(m);
    else view.byTask.set(key, [m]);
  }
  return view;
}
