// The reading facade and the strict request parser of the four OpenSpec read routes.
//
// This module is the trust boundary of the feature: a guest names a directory and the service answers with
// facts read from that directory's `openspec` folder. It opens no file itself and starts no process: files are
// read through the confined reader's root objects, the file route and the command route are injected, and
// nothing here imports a file-system, path or process module. A reply never holds a path the service resolved:
// the root is the opaque token, files are named by their path inside the change or the OpenSpec folder.
//
// Every request is: shape check, `open` afresh, token check, membership of the named change in the service's own
// listing, the read (on its own timer), a last `stillCurrent` check, then assembly within the reply budget.
import {
  ARCHIVE_DATE_PREFIX, BUDGETED_CHANGE_LISTS, OPENSPEC_LIMITS, TEXT_CAPS, archiveChangeName, blockedTaskCounts, capText, cleanReadingText as cleanText, isArtifactId, isChangeIdentity, isEntryName,
  INCOMPLETE_REASONS, PLAIN_VERSION_MAX_CHARS, ROUTE_REASONS, VERSION_CHECK_FAILURES, isOpenSpecFactOnlyReason, isOpenSpecName, isPlainVersion, isRelativePath, isRootToken, isStage, isTestedRelease, isVersionCheckFailure, jsonBytes, stageOf, takeWithinBudget,
  type Artifact, type ArtifactCounts, type ChangeIdentity, type ChangeReading, type ChangeReply, type ChangeRequest, type ChangeSummary,
  type ChangesReply, type ChangesRequest, type CommandApply, type CommandResult, type CommandStatus, type Completeness, type ConfinedRoot,
  type DocumentEntry, type DocumentReply, type DocumentRequest, type EvidenceReply, type EvidenceRequest, type FacadeResult, type Gap,
  type IncompleteReason, type OpenSpecDependencies, type ReadingFacade, type ReasonCode, type RefusalCode, type RootState, type RouteInfo,
  type RouteReason, type ServiceOnlyStore, type StoreList, type TaskCounts, type TaskFile, type TaskRow, type VersionCheckFailure,
} from '../shared/openspec.ts';
import { identifier } from '../shared/progress.ts';
import { LIST_CURSOR_MAX, activePlaceOf, byArchiveDate, isListCursor, recentPage, type ActivePlace } from './openspec-files.ts';
import { checkChangeFiles, checkRootFiles, type ChangeCheck } from './openspec-precheck.ts';
import { confineToFolder } from './openspec-root.ts';

// ---------------------------------------------------------------------------------------------
// Names and text
// ---------------------------------------------------------------------------------------------

/** Control, line-separator and direction-changing characters: never part of an identity, an id or interface text. */
const UNSAFE_TEXT = /[\u0000-\u001f\u007f-\u009f\u2028\u2029\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/;
/** A folder entry name that may become an identity: the contract's entry rule, plus no control or direction character. */
export const isSafeEntryName = (value: unknown): value is string => isEntryName(value) && !UNSAFE_TEXT.test(value);
/** An opaque id or cursor handed through: bounded, nothing that could carry a line break. */
const isOpaque = (value: unknown, max: number): value is string => typeof value === 'string' && value.length >= 1 && value.length <= max && !UNSAFE_TEXT.test(value);

/** Names of the four routes, for the request parser. */
export type OpenSpecRouteName = 'changes' | 'change' | 'document' | 'evidence';

// ---------------------------------------------------------------------------------------------
// Strict request parsing
// ---------------------------------------------------------------------------------------------

const isPlain = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value) && [Object.prototype, null].includes(Object.getPrototypeOf(value));
/** The object has every required key and no key that is not listed. */
const hasKeys = (value: Record<string, unknown>, required: readonly string[], optional: readonly string[] = []): boolean => {
  const keys = Object.keys(value);
  return required.every(key => keys.includes(key)) && keys.every(key => required.includes(key) || optional.includes(key));
};
const isDirectoryText = (value: unknown): value is string => typeof value === 'string' && value.length >= 1 && value.length <= OPENSPEC_LIMITS.directoryChars;

function parseIdentity(value: unknown): ChangeIdentity | null {
  if (!isPlain(value) || !hasKeys(value, ['origin', 'name', 'archive'])) return null;
  const origin = value.origin;
  if (!isPlain(origin)) return null;
  if (origin.kind === 'worktree' ? !hasKeys(origin, ['kind']) : !(origin.kind === 'store' && hasKeys(origin, ['kind', 'storeId']))) return null;
  if (!isChangeIdentity(value)) return null;
  // Names that could never be in the service's own listing are refused here, so none reaches a comparison or a command.
  if (!isSafeEntryName(value.name) || (value.archive !== null && !isSafeEntryName(value.archive))) return null;
  return value.origin.kind === 'store'
    ? { origin: { kind: 'store', storeId: value.origin.storeId }, name: value.name, archive: value.archive }
    : { origin: { kind: 'worktree' }, name: value.name, archive: value.archive };
}

/** A cursor handed back from a reply: bounded text. Its meaning is the facade's (command route) or the file route's. `undefined` is a bad cursor. */
const parseCursor = (value: unknown): string | null | undefined => (value === undefined ? null : isOpaque(value, CURSOR_MAX) ? value : undefined);

/**
 * Turn a parsed JSON body into a request, or null when it is not exactly the route's shape. Unknown keys are refused
 * at every level. Whether a directory is usable is the confined reader's decision, not this function's.
 */
export function parseOpenSpecRequest(route: 'changes', body: unknown): ChangesRequest | null;
export function parseOpenSpecRequest(route: 'change', body: unknown): ChangeRequest | null;
export function parseOpenSpecRequest(route: 'document', body: unknown): DocumentRequest | null;
export function parseOpenSpecRequest(route: 'evidence', body: unknown): EvidenceRequest | null;
export function parseOpenSpecRequest(route: OpenSpecRouteName, body: unknown): ChangesRequest | ChangeRequest | DocumentRequest | EvidenceRequest | null;
export function parseOpenSpecRequest(route: OpenSpecRouteName, body: unknown): ChangesRequest | ChangeRequest | DocumentRequest | EvidenceRequest | null {
  if (!isPlain(body) || !isDirectoryText(body.directory)) return null;
  const directory = body.directory;
  if (route === 'changes') {
    if (!hasKeys(body, ['directory'], ['store', 'archived', 'cursor', 'named'])) return null;
    if ('store' in body && !isOpenSpecName(body.store)) return null;
    if ('archived' in body && typeof body.archived !== 'boolean') return null;
    const cursor = 'cursor' in body ? parseCursor(body.cursor) : null;
    if (cursor === undefined) return null;
    // A name asks for one short reply of its own: it is not a filter of a list, so it goes with neither the archive nor a continuation.
    if ('named' in body && (!isSafeEntryName(body.named) || 'archived' in body || 'cursor' in body)) return null;
    return {
      directory, ...('store' in body ? { store: body.store as string } : {}), ...('archived' in body ? { archived: body.archived as boolean } : {}),
      ...(cursor !== null ? { cursor } : {}), ...('named' in body ? { named: body.named as string } : {}),
    };
  }
  const shape = route === 'change' ? { required: ['directory', 'token', 'identity'], optional: [] as string[] }
    : route === 'document' ? { required: ['directory', 'token', 'identity', 'document'], optional: ['cursor'] }
      : { required: ['directory', 'token', 'identity', 'storeId', 'binding'], optional: [] as string[] };
  if (!hasKeys(body, shape.required, shape.optional) || !isRootToken(body.token)) return null;
  const identity = parseIdentity(body.identity);
  if (identity === null) return null;
  const base = { directory, token: body.token, identity };
  if (route === 'change') return base;
  if (route === 'document') {
    if (!isOpaque(body.document, 256)) return null;
    const cursor = 'cursor' in body ? parseCursor(body.cursor) : null;
    if (cursor === undefined) return null;
    return { ...base, document: body.document, ...(cursor !== null ? { cursor } : {}) };
  }
  const binding = body.binding;
  if (!identifier(body.storeId) || !isPlain(binding) || !hasKeys(binding, ['sourceId', 'verified'])) return null;
  if (!(binding.sourceId === null || identifier(binding.sourceId)) || typeof binding.verified !== 'boolean') return null;
  return { ...base, storeId: body.storeId, binding: { sourceId: binding.sourceId, verified: binding.verified } };
}

// ---------------------------------------------------------------------------------------------
// Completeness, readings and replies
// ---------------------------------------------------------------------------------------------

function completenessOf(...parts: readonly (readonly ReasonCode[] | Completeness)[]): Completeness {
  const reasons: ReasonCode[] = [];
  let complete = true;
  for (const part of parts) {
    const list = Array.isArray(part) ? part as readonly ReasonCode[] : (part as Completeness).reasons;
    if (!Array.isArray(part) && !(part as Completeness).complete) complete = false;
    for (const reason of list) if (!reasons.includes(reason)) reasons.push(reason);
  }
  if (reasons.some(reason => !isOpenSpecFactOnlyReason(reason))) complete = false;
  return { complete, reasons };
}

/** The route of a read that did not look at a command: none supplied, or no usable root to run one for. */
const fileRoute = (reason: RouteReason, version?: unknown): RouteInfo => ({
  kind: 'file', reason, version: reason === 'version-not-tested' && isPlainVersion(version) ? version : null, limitedToDefaultSchema: true,
});

const MAX_GAPS = 4;
/** Distinct gaps with only relative file names, at most `MAX_GAPS`, so a page of summaries always fits the reply budget. */
function gapsOf(gaps: readonly Gap[]): Gap[] {
  const seen = new Set<string>();
  const out: Gap[] = [];
  for (const gap of gaps) {
    const file = gap.file !== undefined && isRelativePath(gap.file) ? gap.file : undefined;
    const key = `${gap.reason}\0${file ?? ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(file === undefined ? { reason: gap.reason } : { reason: gap.reason, file });
  }
  return out.length > MAX_GAPS ? [...out.slice(0, MAX_GAPS - 1), { reason: 'bound-reached' }] : out;
}

/** A command is never started once the request's own timer has ended. The caller's reply was already chosen; this only stops the work. */
function live(signal: AbortSignal): void { if (signal.aborted) throw new Refusal('unavailable'); }

class Refusal extends Error {
  readonly code: RefusalCode;
  constructor(code: RefusalCode) { super(code); this.code = code; }
}
const refuse = (code: RefusalCode): never => { throw new Refusal(code); };

const folderOf = (identity: ChangeIdentity): string => (identity.archive === null ? `changes/${identity.name}` : `changes/archive/${identity.archive}`);

/** The reading of a change whose facts could not be read at all: unknown stage (archived stays archived), the reasons stated. */
function emptyReading(identity: ChangeIdentity, reasons: readonly ReasonCode[]): ChangeReading {
  return {
    identity, nameValid: isOpenSpecName(identity.name), stage: identity.archive === null ? 'unknown' : 'archived',
    taskCounts: { tracking: 'unknown', checked: 0, total: null, exact: false },
    schema: { name: null, resolved: false }, artifacts: null, artifactCounts: null, applyRequires: [], applyMissing: [],
    taskFiles: [], tasks: [], documents: [], gaps: gapsOf(reasons.map(reason => ({ reason }))),
  };
}

const summaryOf = (reading: ChangeReading): ChangeSummary => ({
  identity: reading.identity, nameValid: reading.nameValid, stage: reading.stage,
  artifacts: reading.artifactCounts, tasks: reading.taskCounts, gaps: gapsOf(reading.gaps),
});

// ---------------------------------------------------------------------------------------------
// Mapping what the command reports into a reading
// ---------------------------------------------------------------------------------------------

const ARTIFACT_STATUSES: readonly string[] = ['done', 'ready', 'blocked', 'skipped'];

function mapArtifacts(status: CommandStatus): { artifacts: Artifact[]; counts: ArtifactCounts; applyRequires: string[]; applyMissing: string[] } | null {
  const ids = new Set<string>();
  const artifacts: Artifact[] = [];
  for (const a of status.artifacts) {
    if (!isArtifactId(a.id) || ids.has(a.id) || !ARTIFACT_STATUSES.includes(a.status)) return null;
    if (![...a.requires, ...a.missing].every(isArtifactId)) return null;
    ids.add(a.id);
    artifacts.push({ id: a.id, requires: [...a.requires], status: a.status, missing: [...a.missing] });
  }
  if (!status.applyRequires.every(isArtifactId)) return null;
  const skipped = artifacts.filter(a => a.status === 'skipped').length;
  const counts: ArtifactCounts = { done: artifacts.filter(a => a.status === 'done').length, total: artifacts.length - skipped, skipped, exact: true };
  const applyRequires = [...status.applyRequires];
  // An artifact the apply step requires is missing unless it is done or skipped; an unknown id counts as missing.
  const applyMissing = applyRequires.filter(id => !artifacts.some(a => a.id === id && (a.status === 'done' || a.status === 'skipped')));
  return { artifacts, counts, applyRequires, applyMissing };
}

interface MappedTasks { counts: TaskCounts; files: TaskFile[]; gaps: Gap[]; rows: TaskRow[] }

/** Counts come from the apply reply's progress, never from the number of listed tasks. Files are change-relative; gaps name them below the OpenSpec folder. */
function mapTasks(apply: CommandApply, folder: string, status: CommandStatus | null): MappedTasks {
  const gaps: Gap[] = [];
  const files: TaskFile[] = [];
  const unavailable = new Set(apply.unavailableFiles.filter(file => isRelativePath(file)));
  for (const file of [...new Set([...apply.trackedFiles, ...unavailable])]) {
    if (!isRelativePath(file)) { gaps.push({ reason: 'path-refused' }); continue; }
    if (unavailable.has(file)) { files.push({ file, state: 'not-read', reason: 'file-unreadable' }); gaps.push({ reason: 'file-unreadable', file: `${folder}/${file}` }); }
    else files.push({ file, state: 'read' });
  }
  const rows: TaskRow[] = [];
  for (const t of apply.tasks) {
    if (!isRelativePath(t.file) || !Number.isSafeInteger(t.line) || t.line < 1 || !Number.isSafeInteger(t.number)) { gaps.push({ reason: 'path-refused' }); continue; }
    if (rows.length >= OPENSPEC_LIMITS.tasksPerChange) { gaps.push({ reason: 'bound-reached' }); break; }
    const text = cleanText(t.text, TEXT_CAPS.taskText);
    rows.push({
      number: t.number, text: text.text, textTruncated: text.truncated || t.textTruncated === true,
      checked: t.checked === true, file: t.file, line: t.line, heading: null,
      ...(text.altered || t.lossy === true ? { lossy: true } : {}),
    });
  }
  const { total, complete } = apply.progress;
  const countsOk = Number.isSafeInteger(total) && Number.isSafeInteger(complete) && total >= 0 && complete >= 0 && complete <= total;
  const unread = files.some(f => f.state !== 'read');
  let counts: TaskCounts;
  if (!apply.taskTrackingConfigured) counts = { tracking: 'none', checked: 0, total: null, exact: true };
  else if (!countsOk) { counts = { tracking: 'unknown', checked: 0, total: null, exact: false }; gaps.push({ reason: 'reply-unusable' }); }
  else if (unread) counts = { tracking: 'tracked', checked: complete, total: null, exact: false };
  else counts = blockedTaskCounts(apply, status) ?? { tracking: 'tracked', checked: complete, total, exact: true };
  return { counts, files, gaps, rows };
}

/** The stage of a reading by the one fixed rule; a fact that is not known makes it unknown. */
function stageFor(reading: Pick<ChangeReading, 'artifacts' | 'applyMissing' | 'taskCounts' | 'schema'> & { archived?: boolean }): ChangeReading['stage'] {
  const counts = reading.taskCounts;
  return stageOf({
    archived: reading.archived === true, known: reading.schema.resolved && reading.artifacts !== null && counts.tracking !== 'unknown' && counts.exact,
    requiredArtifactMissing: reading.applyMissing.length > 0, tasksTotal: counts.total ?? 0, tasksChecked: counts.checked,
  });
}

/** The reading of a change from the command's `status` and apply replies, before headings and documents are added. */
function mapCommandReading(identity: ChangeIdentity, status: CommandStatus | null, apply: CommandApply | null, extra: readonly Gap[] = []): ChangeReading {
  const gaps: Gap[] = [...extra];
  const artifacts = status === null ? null : mapArtifacts(status);
  if (artifacts === null && status !== null) gaps.push({ reason: 'reply-unusable' });
  if (status === null && extra.length === 0) gaps.push({ reason: 'reply-unusable' });
  const tasks = apply === null ? null : mapTasks(apply, folderOf(identity), status);
  if (tasks) gaps.push(...tasks.gaps);
  // A schema the command did not name (or named in a form that is no name) leaves the artifacts' meaning unknown: stage unknown, and said.
  const schemaResolved = status !== null && status.schema != null && isArtifactId(status.schema);
  if (status !== null && !schemaResolved) gaps.push({ reason: 'schema-unresolved' });
  const partial = {
    archived: identity.archive !== null, schema: { name: schemaResolved ? status!.schema : null, resolved: schemaResolved }, artifacts: artifacts?.artifacts ?? null, applyMissing: artifacts?.applyMissing ?? [],
    taskCounts: tasks?.counts ?? { tracking: 'unknown' as const, checked: 0, total: null, exact: false },
  };
  return {
    identity, nameValid: isOpenSpecName(identity.name), stage: stageFor(partial), taskCounts: partial.taskCounts,
    schema: partial.schema,
    artifacts: partial.artifacts, artifactCounts: artifacts?.counts ?? null,
    applyRequires: artifacts?.applyRequires ?? [], applyMissing: partial.applyMissing,
    taskFiles: tasks?.files ?? [], tasks: tasks?.rows ?? [], documents: [], gaps,
  };
}

// ---------------------------------------------------------------------------------------------
// Cursors of the command route's own paging
// ---------------------------------------------------------------------------------------------

/**
 * The command route orders its pages by the same rule as the file route, so its continuations hold the same place under a prefix of their
 * own. A file listing shown because the command's own files were refused, or because the command failed, goes on under the command's
 * form: the next request makes the check and tries the command again, and continues at the same place whichever way it is then answered.
 */
const COMMAND_CURSOR = 'c1.';
const listCursorOf = (cursor: string): string => `c:${cursor.slice(COMMAND_CURSOR.length)}`;
function parseCommandCursor(cursor: string | null): { ok: true; after: ActivePlace | null } | { ok: false } {
  if (cursor === null) return { ok: true, after: null };
  const after = cursor.startsWith(COMMAND_CURSOR) ? activePlaceOf(listCursorOf(cursor)) : null;
  return after !== null && isSafeEntryName(after.name) ? { ok: true, after } : { ok: false };
}
/** Null for a place no command page could go on from. */
function commandCursorOf(listCursor: string): string | null {
  const cursor = COMMAND_CURSOR + listCursor.slice(2);
  return listCursor.startsWith('c:') && parseCommandCursor(cursor).ok ? cursor : null;
}
/**
 * A file continuation after a failed probe or a command refusal during listing. It holds the reason and, only for a
 * `version-not-tested`, may include that version before the file cursor. Unversioned continuations are unchanged.
 */
const FALLBACK_CURSOR = 'f1.';
const fallbackCursor = (reason: RouteReason | VersionCheckFailure, inner: string, version: string | null = null): string =>
  `${FALLBACK_CURSOR}${reason}.${version === null ? '' : `${version}.`}${inner}`;
/** The longest continuation a request may carry: the file route's own (`LIST_CURSOR_MAX`) inside the longest fallback wrapping; the command's is shorter. */
const CURSOR_MAX = FALLBACK_CURSOR.length + Math.max(...[...ROUTE_REASONS, ...VERSION_CHECK_FAILURES].map(reason => reason.length)) + 1 + PLAIN_VERSION_MAX_CHARS + 1 + LIST_CURSOR_MAX;
function parseFallbackCursor(cursor: string): { reason: RouteReason | VersionCheckFailure; inner: string; version: string | null } | null {
  if (!cursor.startsWith(FALLBACK_CURSOR)) return null;
  const rest = cursor.slice(FALLBACK_CURSOR.length);
  const dot = rest.indexOf('.');
  if (dot < 1) return null;
  const reason = rest.slice(0, dot);
  const payload = rest.slice(dot + 1);
  if (isVersionCheckFailure(reason)) return { reason, inner: payload, version: null };
  if (reason === 'version-check-failed' || !(ROUTE_REASONS as readonly string[]).includes(reason)) return null;
  const separator = payload.lastIndexOf('.');
  if (separator === -1) return { reason: reason as RouteReason, inner: payload, version: null };
  const version = payload.slice(0, separator);
  if (reason !== 'version-not-tested' || !isPlainVersion(version)) return null;
  return { reason, inner: payload.slice(separator + 1), version };
}

// ---------------------------------------------------------------------------------------------
// The facade
// ---------------------------------------------------------------------------------------------

export interface FacadeOptions {
  /** One request's own timer. */
  requestDeadlineMs?: number;
  /** The reply budget in bytes. */
  replyBytes?: number;
}

interface Scope { root: ConfinedRoot; store: string | null }
interface Loaded { route: RouteInfo; reading: ChangeReading; completeness: Completeness; scope: Scope | null }
type Listed = { names: string[]; complete: boolean } | { unreadable: IncompleteReason };
type Failed = Extract<CommandResult<unknown>, { ok: false }>;

export function createReadingFacade(deps: OpenSpecDependencies, options: FacadeOptions = {}): ReadingFacade {
  const deadlineMs = options.requestDeadlineMs ?? OPENSPEC_LIMITS.requestDeadlineMs;
  const budget = options.replyBytes ?? OPENSPEC_LIMITS.replyBytes;
  const { reader, files, command, evidence } = deps;

  // One command read per root at a time: an identical request joins it, any other is refused as busy.
  const flights = new Map<string, { key: string; promise: Promise<unknown> }>();

  /** Run `work` under the request's own timer. `onTimeout` builds what is known when the timer ends first. */
  function bounded<T>(work: (signal: AbortSignal) => Promise<T>, onTimeout: () => T, ms: number = deadlineMs): Promise<T> {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const ended = new Promise<T>((resolve, reject) => {
      timer = setTimeout(() => { controller.abort(); try { resolve(onTimeout()); } catch (error) { reject(error); } }, ms);
    });
    const running = work(controller.signal);
    running.catch(() => undefined);
    return Promise.race([running, ended]).finally(() => clearTimeout(timer));
  }

  function execute<T>(rootId: string, key: string, work: (signal: AbortSignal) => Promise<T>, onTimeout: () => T): Promise<T> {
    // Without a command route nothing is started and reads are bounded by the reader's own limits.
    if (command === null) return bounded(work, onTimeout);
    const held = flights.get(rootId);
    if (held) return held.key === key ? held.promise as Promise<T> : Promise.reject(new Refusal('busy'));
    const entry = { key, promise: undefined as unknown as Promise<unknown> };
    entry.promise = bounded(work, onTimeout).finally(() => { if (flights.get(rootId) === entry) flights.delete(rootId); });
    flights.set(rootId, entry);
    return entry.promise as Promise<T>;
  }

  async function guard<T>(run: () => Promise<T>): Promise<FacadeResult<T>> {
    try { return { ok: true, reply: await run() }; }
    catch (error) { return { ok: false, code: error instanceof Refusal ? error.code : 'unavailable' }; }
  }

  // --- roots -------------------------------------------------------------------------------

  type Opened = { state: 'ready'; root: ConfinedRoot } | { state: Exclude<RootState, 'ready'> };
  async function open(directory: string): Promise<Opened> {
    const opened = await reader.open(directory);
    if (opened.state === 'invalid') return refuse('invalid');
    return opened.state === 'ready' ? { state: 'ready', root: opened.root } : { state: opened.state };
  }
  /** A request that carries a token needs the root it was read from: anything else is a conflict. */
  async function openForToken(directory: string): Promise<ConfinedRoot> {
    const opened = await open(directory);
    return opened.state === 'ready' ? opened.root : refuse('conflict');
  }
  async function current(...roots: readonly ConfinedRoot[]): Promise<void> {
    for (const root of roots) if (!(await root.stillCurrent())) refuse('conflict');
  }

  /** Registered stores of a worktree through the command route, each with its validated root. */
  async function storesOf(root: ConfinedRoot, signal: AbortSignal): Promise<{ list: ServiceOnlyStore[] } | { reason: ReasonCode }> {
    if (command === null) return { reason: 'stores-need-command' };
    live(signal);
    const result = await command.stores(root, signal);
    if (result.ok) return { list: result.value.filter(store => isOpenSpecName(store.id)) };
    if (result.outcome === 'conflict') return refuse('conflict');
    return { reason: result.outcome === 'failed' ? result.reason : 'stores-need-command' };
  }

  /** The root a change identity is read from: the worktree's, or a registered store's, looked up again by id. */
  async function scopeOf(root: ConfinedRoot, identity: ChangeIdentity, token: string, signal: AbortSignal): Promise<Scope> {
    const { origin } = identity;
    if (origin.kind === 'worktree') return root.matches(token) ? { root, store: null } : refuse('conflict');
    const stores = await storesOf(root, signal);
    if ('reason' in stores) return refuse('conflict');
    const entry = stores.list.find(store => store.id === origin.storeId);
    if (!entry || entry.root.state !== 'ready' || !entry.root.root.matches(token)) return refuse('conflict');
    return { root: entry.root.root, store: origin.storeId };
  }

  // --- the service's own listings ------------------------------------------------------------

  /**
   * Directory names below `changes` (active) or `changes/archive`, as the confined reader lists them. A folder whose name is never
   * passed on leaves the listing incomplete: it cannot be checked, and the command would still read it.
   */
  async function listNames(root: ConfinedRoot, archived: boolean): Promise<Listed> {
    const listed = await root.list(archived ? 'changes/archive' : 'changes');
    if (listed.state === 'missing') return { names: [], complete: true };
    if (listed.state === 'not-read') return { unreadable: listed.reason };
    const folders = listed.entries.filter(entry => entry.kind === 'directory' && (archived || entry.name !== 'archive')).map(entry => entry.name);
    const names = folders.filter(isSafeEntryName);
    return { names, complete: listed.complete && names.length === folders.length };
  }

  // --- route -------------------------------------------------------------------------------

  type RouteChoice = { use: 'command' | 'file'; route: RouteInfo; failure?: VersionCheckFailure };
  type ChosenRoute = Pick<RouteChoice, 'failure'> & { route: RouteInfo | null };
  const failedVersionRoute = (failure: VersionCheckFailure): RouteChoice =>
    ({ use: 'file', route: fileRoute('version-check-failed'), failure });
  async function chooseRoute(root: ConfinedRoot, signal: AbortSignal): Promise<RouteChoice> {
    if (command === null) return { use: 'file', route: fileRoute('command-disabled') };
    live(signal);
    const probed = await command.probe(root, signal);
    if (probed.ok) {
      // The version goes into a reply: it is stated only when it is a plain version of a tested release, whatever the runner handed over.
      const version = probed.value.version;
      if (!isPlainVersion(version)) return { use: 'file', route: fileRoute('version-not-plain') };
      if (!isTestedRelease(version)) return { use: 'file', route: fileRoute('version-not-tested', version) };
      return { use: 'command', route: { kind: 'command', reason: null, version, limitedToDefaultSchema: false } };
    }
    if (probed.outcome === 'conflict') return refuse('conflict');
    if (probed.outcome === 'failed') {
      if (!isVersionCheckFailure(probed.reason)) return refuse('unavailable');
      live(signal);
      await current(root);
      live(signal);
      return failedVersionRoute(probed.reason);
    }
    return { use: 'file', route: fileRoute(probed.reason, probed.version) };
  }

  // --- sanitising what the file route returns -----------------------------------------------

  const DOCUMENT_KINDS: readonly string[] = ['proposal', 'design', 'spec', 'tasks', 'artifact'];
  const DOCUMENT_STATES: readonly string[] = ['listed', 'not-written', 'not-read'];
  const isCount = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

  /** The summary of a file-route listing with each field copied by name: nothing the dependency adds travels on. */
  function cleanSummary(identity: ChangeIdentity, summary: ChangeSummary): ChangeSummary {
    const artifacts = summary.artifacts;
    const tasks = summary.tasks;
    return {
      identity, nameValid: isOpenSpecName(identity.name), stage: summary.stage === 'unknown' || isStage(summary.stage) ? summary.stage : 'unknown',
      artifacts: artifacts !== null && isCount(artifacts.done) && isCount(artifacts.total) && isCount(artifacts.skipped)
        ? { done: artifacts.done, total: artifacts.total, skipped: artifacts.skipped, exact: artifacts.exact === true } : null,
      tasks: cleanCounts(tasks), gaps: gapsOf(summary.gaps),
    };
  }
  /** The three shapes of the task counts, plus a read file; anything else (or a total that is not a count) is unknown, never a claim. */
  function cleanCounts(counts: TaskCounts): TaskCounts {
    const unknown: TaskCounts = { tracking: 'unknown', checked: 0, total: null, exact: false };
    if (!['tracked', 'none', 'not-written', 'unknown'].includes(counts.tracking)) return unknown;
    if (!isCount(counts.checked) || !(counts.total === null || isCount(counts.total))) return unknown;
    // A lower bound is never exact: a total that is not known cannot be an exact count, except where no file is written.
    const exact = counts.exact === true && (counts.total !== null || counts.tracking === 'not-written' || counts.tracking === 'none');
    return { tracking: counts.tracking, checked: counts.checked, total: counts.total, exact };
  }

  function cleanReading(identity: ChangeIdentity, reading: ChangeReading, extra: readonly Gap[]): ChangeReading {
    const gaps: Gap[] = [...reading.gaps, ...extra];
    const tasks: TaskRow[] = [];
    for (const task of reading.tasks) {
      if (!isRelativePath(task.file) || !isCount(task.number) || !isCount(task.line)) { gaps.push({ reason: 'path-refused' }); continue; }
      if (tasks.length >= OPENSPEC_LIMITS.tasksPerChange) { gaps.push({ reason: 'bound-reached' }); break; }
      const text = cleanText(task.text, TEXT_CAPS.taskText);
      const heading = task.heading === null ? null : cleanText(task.heading, TEXT_CAPS.heading).text;
      tasks.push({
        number: task.number, text: text.text, textTruncated: task.textTruncated === true || text.truncated,
        checked: task.checked === true, file: task.file, line: task.line, heading,
        ...(text.altered || task.lossy === true ? { lossy: true } : {}),
      });
    }
    const documents: DocumentEntry[] = [];
    for (const doc of reading.documents) {
      if (!isRelativePath(doc.path) || !isOpaque(doc.id, 256) || !DOCUMENT_KINDS.includes(doc.kind) || !DOCUMENT_STATES.includes(doc.state)) { gaps.push({ reason: 'path-refused' }); continue; }
      if (documents.length >= OPENSPEC_LIMITS.filesPerChange) { gaps.push({ reason: 'bound-reached' }); break; }
      documents.push({
        id: doc.id, path: doc.path, kind: doc.kind, state: doc.state,
        capability: doc.capability === null ? null : cleanText(doc.capability, TEXT_CAPS.artifactId).text,
        artifact: doc.artifact === null ? null : cleanText(doc.artifact, TEXT_CAPS.artifactId).text,
        ...(doc.reason !== undefined ? { reason: doc.reason } : {}),
      });
    }
    const taskFiles: TaskFile[] = [];
    for (const file of reading.taskFiles) {
      if (!isRelativePath(file.file)) { gaps.push({ reason: 'path-refused' }); continue; }
      taskFiles.push(file.reason !== undefined ? { file: file.file, state: file.state, reason: file.reason } : { file: file.file, state: file.state });
    }
    const artifacts = reading.artifacts === null ? null : reading.artifacts.filter(a => isArtifactId(a.id)).map(a => ({ id: a.id, requires: a.requires.filter(isArtifactId), status: a.status, missing: a.missing.filter(isArtifactId) }));
    const counts = reading.artifactCounts;
    return {
      identity, nameValid: isOpenSpecName(identity.name), stage: reading.stage === 'unknown' || isStage(reading.stage) ? reading.stage : 'unknown',
      taskCounts: cleanCounts(reading.taskCounts),
      schema: { name: reading.schema.name === null ? null : cleanText(reading.schema.name, TEXT_CAPS.schemaName).text, resolved: reading.schema.resolved === true },
      artifacts, artifactCounts: counts !== null && isCount(counts.done) && isCount(counts.total) && isCount(counts.skipped) ? { done: counts.done, total: counts.total, skipped: counts.skipped, exact: counts.exact === true } : null,
      applyRequires: reading.applyRequires.filter(isArtifactId), applyMissing: reading.applyMissing.filter(isArtifactId),
      taskFiles, tasks, documents, gaps: gapsOf(gaps),
    };
  }

  // --- reading one change ------------------------------------------------------------------

  /** Headings and task-file states for a command reading, read through the confined reader and parsed by the file route's pure parser. */
  async function enrich(scope: Scope, identity: ChangeIdentity, reading: ChangeReading, progress: { total: number; complete: number }, signal: AbortSignal): Promise<ChangeReading> {
    const folder = folderOf(identity);
    const view = confineToFolder(scope.root, folder);
    const taskFiles: TaskFile[] = [];
    const gaps: Gap[] = reading.gaps.filter(gap => !(gap.reason === 'file-unreadable' && gap.file !== undefined));
    const tasks = reading.tasks.map(task => ({ ...task }));
    const allNames = [...new Set([...reading.taskFiles.map(file => file.file), ...tasks.map(task => task.file)])];
    const names = allNames.slice(0, OPENSPEC_LIMITS.filesPerChange);
    // Files past the read limit are not opened and not dropped silently: the cut is a stated bound, and a file the command
    // already reported as unavailable beyond it still keeps the counts from being exact.
    const beyond = allNames.slice(OPENSPEC_LIMITS.filesPerChange);
    if (beyond.length > 0) gaps.push({ reason: 'bound-reached' });
    const unreadBeyond = beyond.some(file => reading.taskFiles.some(f => f.file === file && f.state === 'not-read'));
    let cut = false;
    for (const file of names) {
      if (signal.aborted) { gaps.push({ reason: 'request-timed-out' }); cut = true; break; }
      const reported = reading.taskFiles.find(f => f.file === file);
      const read = await view.read(`${folder}/${file}`);
      if (read.state === 'read') {
        const rows = tasks.filter(task => task.file === file);
        const headings = files.headingsAt(read.text, rows.map(task => task.line));
        rows.forEach((row, index) => { const h = headings[index]; row.heading = typeof h === 'string' ? cleanText(h, TEXT_CAPS.heading).text : null; });
        if (reported?.state === 'not-read') { taskFiles.push({ file, state: 'not-read', reason: reported.reason ?? 'file-unreadable' }); gaps.push({ reason: 'file-unreadable', file: `${folder}/${file}` }); }
        else taskFiles.push({ file, state: 'read' });
      } else if (read.state === 'missing') {
        taskFiles.push({ file, state: 'not-written' });
      } else {
        taskFiles.push({ file, state: 'not-read', reason: read.reason });
        gaps.push({ reason: read.reason, file: `${folder}/${file}` });
      }
    }
    // A tracked file that is not there yet is not a file that could not be read: counts are exact again, and say so.
    let taskCounts = reading.taskCounts;
    if (taskCounts.tracking === 'tracked' && !taskCounts.exact && !unreadBeyond && taskFiles.length > 0 && taskFiles.every(file => file.state !== 'not-read')) {
      taskCounts = taskFiles.every(file => file.state === 'not-written')
        ? { tracking: 'not-written', checked: 0, total: null, exact: true }
        : { tracking: 'tracked', checked: progress.complete, total: progress.total, exact: true };
    }
    // Exact counts never sit beside a file that was not read, whoever found that out: the command's own progress cannot vouch for it.
    if (taskCounts.tracking === 'tracked' && taskFiles.some(file => file.state === 'not-read')) {
      taskCounts = { tracking: 'tracked', checked: taskCounts.checked, total: null, exact: false };
    }
    // A check the request's own timer cut short has not vouched for the files it did not reach: no exact count, no stage claimed.
    if (cut && taskCounts.tracking === 'tracked') taskCounts = { tracking: 'tracked', checked: taskCounts.checked, total: null, exact: false };
    const next = { ...reading, taskFiles, tasks, taskCounts, gaps: gapsOf(gaps) };
    return { ...next, stage: stageFor({ ...next, archived: reading.identity.archive !== null }) };
  }

  /** The reasons of a file-route reading that belong to its walk of the change's files; the schema facts of the file route do not apply to a command reading. */
  const WALK_REASONS: readonly ReasonCode[] = ['file-linked', 'bound-reached', 'path-refused', 'file-not-text', 'file-oversized', 'file-unreadable'];

  /** The schema whose layout the file route knows; any other name (or none) means the command's own files are the layout. */
  const DEFAULT_SCHEMA = 'spec-driven';
  /** A path the default layout names: `proposal.md`, `design.md`, `tasks.md`, or a Markdown file below `specs/`. */
  const isDefaultLayout = (file: string): boolean => ['proposal.md', 'design.md', 'tasks.md'].includes(file) || (file.startsWith('specs/') && file.endsWith('.md'));
  /** An output path that names one file (no pattern, no hidden segment): the only kind that can be shown as a document not written yet. */
  const isPlainOutput = (file: string): boolean => isRelativePath(file) && !/[*?[\]{}!]/.test(file) && !file.split('/').some(part => part.startsWith('.'));

  /**
   * Documents are listed by the file route, which mints and resolves their ids; a command reading borrows that list and the gaps of its walk.
   * Where the command names a schema other than the default, or reports a file outside the default layout, the route also lists the files
   * the default layout does not name, still walked through the confined reader inside the change folder, and the artifacts that have no
   * file yet. The command's own facts are carried onto them: a file an artifact reports is named by that artifact, a tracked task file is a
   * task file (and not read when the reading could not read it), and a reported file that the list does not hold is a stated gap, never a
   * reading that is complete with fewer documents than the command named.
   */
  async function documentsOf(scope: Scope, identity: ChangeIdentity, command: { status: CommandStatus; taskFiles: readonly TaskFile[] }): Promise<{ documents: DocumentEntry[]; gaps: Gap[] }> {
    try {
      const tracked = new Map(command.taskFiles.map(file => [file.file, file] as const));
      const artifactOf = new Map<string, string>();
      for (const artifact of command.status.artifacts) for (const file of artifact.files) if (!artifactOf.has(file)) artifactOf.set(file, artifact.id);
      const reported = new Set<string>([...artifactOf.keys(), ...tracked.keys()]);
      const custom = command.status.schema !== DEFAULT_SCHEMA || [...reported].some(file => !isDefaultLayout(file));
      const unwritten = custom
        ? command.status.artifacts.filter(a => a.status !== 'skipped' && a.files.length === 0 && isPlainOutput(a.outputPattern)).map(a => ({ path: a.outputPattern, artifact: a.id }))
        : [];
      const facts = await files.readChange(scope.root, identity, { otherFiles: custom, unwritten });
      // The change was listed a moment ago: it being gone now is a read that cannot be trusted, not an empty list of documents.
      if (facts === null) return { documents: [], gaps: [{ reason: 'file-unreadable' }] };
      const cleaned = cleanReading(identity, facts.reading, []);
      const gaps: Gap[] = cleaned.gaps.filter(gap => WALK_REASONS.includes(gap.reason));
      for (const reason of facts.completeness.reasons) if (WALK_REASONS.includes(reason) && !gaps.some(gap => gap.reason === reason)) gaps.push({ reason });

      const documents = cleaned.documents.map((doc): DocumentEntry => {
        if (doc.kind !== 'artifact' || doc.state === 'not-written') return doc;
        const task = tracked.get(doc.path);
        if (task !== undefined) {
          const unread = task.state === 'not-read' && doc.state === 'listed';
          return { ...doc, kind: 'tasks', artifact: null, ...(unread ? { state: 'not-read' as const, reason: task.reason ?? 'file-unreadable' } : {}) };
        }
        const named = artifactOf.get(doc.path);
        return named !== undefined && isArtifactId(named) ? { ...doc, artifact: named } : doc;
      });
      // What the command reports must be in the list. A cut list already says so, and nothing is added to a statement that is made.
      if (custom && !gaps.some(gap => gap.reason === 'bound-reached')) {
        const listed = new Set(documents.map(doc => doc.path));
        const folder = folderOf(identity);
        for (const file of [...reported].filter(f => tracked.get(f)?.state !== 'not-written').sort()) {
          if (!listed.has(file) && isRelativePath(file) && !gaps.some(gap => gap.file === `${folder}/${file}`)) gaps.push({ reason: 'file-unreadable', file: `${folder}/${file}` });
        }
      }
      return { documents, gaps };
    } catch { return { documents: [], gaps: [{ reason: 'file-unreadable' }] }; }
  }

  /** `listed`: for a row of a list, whose request has chosen its route already and which shows no documents. */
  async function loadChange(root: ConfinedRoot, scope: Scope, identity: ChangeIdentity, signal: AbortSignal, acc: ChosenRoute, listed?: RouteChoice): Promise<Loaded> {
    const archived = identity.archive !== null;
    // The route comes first, so that every early answer states the route the read really had.
    const choice = listed ?? await chooseRoute(root, signal);
    if (choice.failure && scope.store !== null) return refuse('conflict');
    acc.route = choice.route;
    acc.failure = choice.failure;
    let route = choice.route;
    const extra: ReasonCode[] = choice.failure ? [choice.failure] : [];
    const onDisk = await listNames(scope.root, archived);
    if ('unreadable' in onDisk) return { route, reading: emptyReading(identity, [onDisk.unreadable]), completeness: completenessOf(extra, [onDisk.unreadable]), scope };
    if (!onDisk.names.includes(archived ? identity.archive! : identity.name)) return refuse('not-found');

    if (choice.use === 'command' && !archived && isOpenSpecName(identity.name)) {
      const readScope = { root: scope.root, store: scope.store, signal };
      // The command reads some files by itself: none is started for a change unless those files are ones the service would read.
      const refused = await checkRootFiles(reader, scope.root, scope.store) ?? (await checkChangeFiles(reader, scope.root, identity.name)).refused;
      live(signal);
      if (refused) {
        const facts = await files.readChange(scope.root, identity);
        if (facts === null) return refuse('not-found');
        const reading = cleanReading(identity, facts.reading, [refused]);
        return { route: { ...route, limitedToDefaultSchema: true }, reading, completeness: completenessOf(facts.completeness, [refused.reason], reading.gaps.map(gap => gap.reason)), scope };
      }
      const status = await command!.status(readScope, identity.name);
      if (status.ok) live(signal);
      const apply = status.ok ? await command!.apply(readScope, identity.name) : status;
      if (status.ok && apply.ok) {
        let reading = mapCommandReading(identity, status.value, apply.value);
        reading = await enrich(scope, identity, reading, apply.value.progress, signal);
        const docs = listed ? { documents: [], gaps: [] } : await documentsOf(scope, identity, { status: status.value, taskFiles: reading.taskFiles });
        reading = { ...reading, documents: docs.documents, gaps: gapsOf([...reading.gaps, ...docs.gaps]) };
        return { route, reading, completeness: completenessOf(reading.gaps.map(gap => gap.reason)), scope };
      }
      const failure = (status.ok ? apply : status) as Failed;
      if (failure.outcome === 'conflict') return refuse('conflict');
      if (failure.outcome === 'unsupported') route = acc.route = fileRoute(failure.reason, failure.version);
      else {
        // The command was used and failed: still the command route, never a complete file reading in its place.
        route = { ...route, limitedToDefaultSchema: true };
        const facts = await files.readChange(scope.root, identity);
        if (facts === null) return refuse('not-found');
        const reading = cleanReading(identity, facts.reading, [{ reason: failure.reason }]);
        return { route, reading, completeness: completenessOf(facts.completeness, [failure.reason]), scope };
      }
    }

    // File route: the route's own choice, an archived change, or a name the command never receives.
    if (choice.failure) live(signal);
    const facts = await files.readChange(scope.root, identity);
    if (facts === null) return refuse('not-found');
    if (route.kind === 'command') { route = { ...route, limitedToDefaultSchema: true }; if (archived) extra.push('archived-from-files'); }
    const reading = cleanReading(identity, facts.reading, []);
    return { route, reading, completeness: completenessOf(facts.completeness, extra, reading.gaps.map(gap => gap.reason)), scope };
  }

  // --- assembling replies within the budget ---------------------------------------------------

  function fitChange(loaded: Loaded): ChangeReply {
    const slack = 96;
    const full = loaded.reading;
    const probe = completenessOf(loaded.completeness, ['budget-reached']);
    const fits = (reading: ChangeReading, completeness: Completeness): boolean => jsonBytes({ route: loaded.route, reading, completeness }) <= budget;
    if (fits(full, loaded.completeness)) return { route: loaded.route, reading: full, completeness: loaded.completeness };
    const withOmissions = (reading: ChangeReading): ChangeReading => {
      const omittedLists = BUDGETED_CHANGE_LISTS.filter(key => (reading[key]?.length ?? 0) < (full[key]?.length ?? 0));
      return omittedLists.length > 0 ? { ...reading, omittedLists } : reading;
    };
    // Everything but the tasks and documents is the shell. Halve its largest list until the shell fits.
    let head: ChangeReading = { ...full, tasks: [], documents: [] };
    const shellBytes = (reading: ChangeReading): number => jsonBytes({ route: loaded.route, reading: withOmissions(reading), completeness: probe }) + slack;
    const lists = ['applyRequires', 'applyMissing', 'taskFiles', 'artifacts'] as const;
    while (shellBytes(head) > budget) {
      let largest: typeof lists[number] | null = null;
      let largestBytes = 0;
      for (const key of lists) {
        const list = head[key];
        if (list === null || list.length === 0) continue;
        const bytes = jsonBytes(list);
        if (bytes > largestBytes) { largest = key; largestBytes = bytes; }
      }
      if (largest === null) break;
      const list = head[largest]!;
      head = { ...head, [largest]: list.slice(0, Math.floor(list.length / 2)) };
      if (largest === 'applyRequires') {
        const requires = new Set(head.applyRequires);
        head.applyMissing = head.applyMissing.filter(id => requires.has(id));
      }
    }
    const docs = takeWithinBudget(full.documents, shellBytes(head), budget);
    const rest = takeWithinBudget(full.tasks, shellBytes(head) + jsonBytes(docs.items), budget);
    let reading = withOmissions({ ...head, tasks: rest.items, documents: docs.items });
    // Last resort for anything still too large (long gap lists, for one): keep the facts, drop the lists. The reply that goes out
    // is always measured, never assumed to fit.
    if (!fits(reading, probe)) {
      reading = withOmissions({ ...full, tasks: [], documents: [], artifacts: full.artifacts === null ? null : [], taskFiles: [], applyRequires: [], applyMissing: [], gaps: full.gaps.slice(0, 1) });
    }
    return { route: loaded.route, reading, completeness: probe };
  }

  /** `resumeAfter` makes a continuation from the last summary kept; only the command route's own paging can do that. */
  function fitChanges(base: Omit<ChangesReply, 'changes'>, changes: ChangeSummary[], resumeAfter?: (last: ChangeSummary) => string | null): ChangesReply {
    // The store list is bounded like everything else: at most half the budget, the rest is for the changes.
    let head = base;
    let storesCut = false;
    if (head.stores.state === 'listed') {
      const kept = takeWithinBudget(head.stores.stores, jsonBytes({ ...head, stores: { state: 'listed', stores: [] }, changes: [] }) + 96, Math.floor(budget / 2));
      if (kept.omitted > 0) { head = { ...head, stores: { state: 'listed', stores: kept.items } }; storesCut = true; }
    }
    const withMark = (part: Omit<ChangesReply, 'changes'>, marked: boolean): Omit<ChangesReply, 'changes'> => (marked ? { ...part, completeness: completenessOf(part.completeness, ['budget-reached']) } : part);
    const kept = takeWithinBudget(changes, jsonBytes({ ...withMark(head, storesCut), changes: [] }) + 96, budget);
    // What does not fit is counted, not refused. A file-route continuation would skip it, so none is offered; the command route's own
    // paging continues after the last summary that was kept.
    const last = kept.items[kept.items.length - 1];
    const next = kept.omitted === 0 ? head.next : resumeAfter && last !== undefined ? resumeAfter(last) : null;
    let reply: ChangesReply = { ...withMark(head, storesCut || kept.omitted > 0), next, changes: kept.items };
    // The reply that goes out is measured, never assumed to fit: the changes go first, then the store list.
    if (jsonBytes(reply) > budget) reply = { ...reply, changes: [], next: null, completeness: completenessOf(reply.completeness, ['budget-reached']) };
    if (jsonBytes(reply) > budget && reply.stores.state === 'listed') reply = { ...reply, stores: { state: 'listed', stores: [] } };
    return reply;
  }

  // --- changes -----------------------------------------------------------------------------

  const originFor = (scope: Scope): ChangeIdentity['origin'] => (scope.store === null ? { kind: 'worktree' } : { kind: 'store', storeId: scope.store });

  /** Summaries from the file route for one root, sanitised. */
  async function fileSummaries(scope: Scope, archived: boolean, cursor: string | null): Promise<{ summaries: ChangeSummary[]; after: Map<ChangeSummary, string>; next: string | null; reasons: ReasonCode[] }> {
    // A continuation the file route did not give (or one for the other listing) is refused here, not answered with a page from the start.
    if (cursor !== null && (!isListCursor(cursor) || cursor[0] !== (archived ? 'a' : 'c'))) return refuse('invalid');
    const listing = await files.listChanges(scope.root, { archived, cursor });
    const reasons: ReasonCode[] = [...listing.completeness.reasons];
    if (!listing.completeness.complete && reasons.length === 0) reasons.push('bound-reached');
    const summaries: ChangeSummary[] = [];
    const after = new Map<ChangeSummary, string>();
    // A page never holds more than the contract allows, whatever the file route hands over; the surplus is a stated bound, not a silent cut.
    const cap = archived ? OPENSPEC_LIMITS.archivedChangesPerPage : OPENSPEC_LIMITS.activeChangesPerPage;
    const surplus = listing.changes.length > cap;
    if (surplus) reasons.push('bound-reached');
    for (const [index, summary] of (surplus ? listing.changes.slice(0, cap) : listing.changes).entries()) {
      const { name, archive } = summary.identity;
      const identity: ChangeIdentity = { origin: originFor(scope), name, archive };
      if (!isChangeIdentity(identity) || !isSafeEntryName(name) || (archive !== null && !isSafeEntryName(archive)) || (archive !== null) !== archived) { reasons.push('path-refused'); continue; }
      const clean = cleanSummary(identity, summary);
      summaries.push(clean);
      const place = listing.after?.[index];
      if (isListCursor(place)) after.set(clean, place);
      // A summary that is itself partial makes the page partial.
      for (const gap of clean.gaps) reasons.push(gap.reason);
    }
    const next = !surplus && listing.next !== null && isOpaque(listing.next, LIST_CURSOR_MAX) ? listing.next : null;
    return { summaries, after, next, reasons };
  }

  type Page = { ok: true; next: string | null; reasons: ReasonCode[] } | { ok: false; result: Failed } | { ok: false; refused: Gap } | { ok: false; badCursor: true };
  /** How far a page of the command route has come: the continuation after the last change it dealt with, and whether changes follow it. */
  interface Progress { after: string; more: boolean }
  type Row = { summary: ChangeSummary } | { gone: true } | { conflict: Failed };
  /** Changes of a page read at the same time: as many as the runner has places for. */
  const ROWS_AT_ONCE = OPENSPEC_LIMITS.concurrentCommands;

  /**
   * One page of active changes through the command. `list` and `status --all` read the files of every change, so they are run only when the
   * files of every change passed the check. Otherwise the service's own listing gives the names and each change of the page is asked for by
   * itself: a change that did not pass is read through the files, and no other change loses the command for it.
   */
  async function commandPage(scope: Scope, cursor: string | null, signal: AbortSignal, out: ChangeSummary[], places: Map<ChangeSummary, string>, progressed: (progress: Progress) => void): Promise<Page> {
    const parsed = parseCommandCursor(cursor);
    if (!parsed.ok) return { ok: false, badCursor: true };
    const readScope = { root: scope.root, store: scope.store, signal };
    const refusedRoot = await checkRootFiles(reader, scope.root, scope.store);
    if (refusedRoot) return { ok: false, refused: refusedRoot };
    live(signal);
    const onDisk = await listNames(scope.root, false);
    // Without the service's own listing no change can be checked and no name confirmed, so no command is started.
    if ('unreadable' in onDisk) return { ok: true, next: null, reasons: [onDisk.unreadable] };
    const reasons: ReasonCode[] = [];
    // A listing cut at the reader's bound may hold more names than it shows: the page says so, as the file route's listing does.
    if (!onDisk.complete) reasons.push('bound-reached');
    const checks = new Map<string, Promise<ChangeCheck>>();
    const checkOf = (name: string): Promise<ChangeCheck> => {
      const held = checks.get(name) ?? checkChangeFiles(reader, scope.root, name);
      checks.set(name, held);
      return held;
    };
    // A folder the listing leaves out (past its bound, or by its name) is one the command would still read.
    let sweep = onDisk.complete;
    for (const name of onDisk.names) {
      if (!sweep) break;
      live(signal);
      const check = await checkOf(name);
      sweep = check.refused === null && !check.linked;
    }
    let names = onDisk.names;
    let statuses: CommandStatus[] | null = null;
    if (sweep) {
      live(signal);
      const list = await command!.list(readScope, false);
      if (!list.ok) return { ok: false, result: list };
      live(signal);
      const all = await command!.statusAll(readScope);
      if (!all.ok) return { ok: false, result: all };
      statuses = all.value;
      const known = new Set(onDisk.names);
      // Only names the service's own listing holds go on.
      names = [...new Set(list.value.map(row => row.name))]
        .filter(name => { const ok = isSafeEntryName(name) && known.has(name); if (!ok) reasons.push('reply-unusable'); return ok; });
    }
    // The command's order is replaced by the service's own, the same on both routes.
    const page = await recentPage(scope.root, names, parsed.after, () => live(signal));
    // Every name passed `isSafeEntryName`, so the place after it is one the command route accepts back.
    const slice = page.rows.map(row => ({ name: row.name, after: commandCursorOf(row.after)! }));

    const readRow = async (name: string): Promise<Row> => {
      const identity: ChangeIdentity = { origin: originFor(scope), name, archive: null };
      const { refused } = await checkOf(name);
      if (refused || !isOpenSpecName(name)) {
        // Not for the command to read, or never a command argument: this one is read through the files.
        const facts = await files.readChange(scope.root, identity);
        return facts === null ? { gone: true } : { summary: summaryOf(cleanReading(identity, facts.reading, refused ? [refused] : [])) };
      }
      const gapOf = (failed: Failed): Gap => ({ reason: failed.outcome === 'failed' ? failed.reason : 'reply-unusable' });
      let status = statuses?.find(entry => entry.name === name) ?? null;
      if (statuses === null) {
        live(signal);
        const asked = await command!.status(readScope, name);
        if (!asked.ok) return asked.outcome === 'conflict' ? { conflict: asked } : { summary: summaryOf(mapCommandReading(identity, null, null, [gapOf(asked)])) };
        status = asked.value;
      }
      live(signal);
      const applied = await command!.apply(readScope, name);
      if (!applied.ok && applied.outcome === 'conflict') return { conflict: applied };
      let mapped = mapCommandReading(identity, status, applied.ok ? applied.value : null, applied.ok ? [] : [gapOf(applied)]);
      // The command follows links and reads what the confined reader refuses: a row is never more complete than the files the service itself can read.
      if (applied.ok) mapped = await enrich(scope, identity, mapped, applied.value.progress, signal);
      return { summary: summaryOf(mapped) };
    };

    for (let at = 0; at < slice.length; at += ROWS_AT_ONCE) {
      live(signal);
      const together = slice.slice(at, at + ROWS_AT_ONCE);
      const running = together.map(row => readRow(row.name));
      const ended = Promise.allSettled(running);
      try {
        // Taken in the page's order, each as soon as it is there: a timer that ends in between keeps those before it.
        for (const [index, { after }] of together.entries()) {
          const row = await running[index]!;
          live(signal);
          if ('conflict' in row) return { ok: false, result: row.conflict };
          if ('gone' in row) reasons.push('reply-unusable');
          else {
            out.push(row.summary); places.set(row.summary, after);
            // One change whose apply failed, or whose files were not all read, makes the page incomplete.
            for (const gap of row.summary.gaps) reasons.push(gap.reason);
          }
          progressed({ after, more: page.more || at + index + 1 < slice.length });
        }
      } finally { await ended; }
    }
    return { ok: true, next: page.more ? slice[slice.length - 1]?.after ?? null : null, reasons };
  }

  /**
   * The changes of one name in this root: the active one, then archived ones, newest first, at most a page. It costs the read of those
   * changes: the active one is read and checked like a single change, so no command that reads every change is run for it.
   */
  async function namedPage(root: ConfinedRoot, scope: Scope, named: string, choice: RouteChoice, signal: AbortSignal, acc: ChosenRoute, out: ChangeSummary[]): Promise<{ route: RouteInfo; completeness: Completeness }> {
    let route = choice.route;
    const reasons: ReasonCode[] = choice.failure ? [choice.failure] : [];
    const parts: Completeness[] = [];
    const foldersOf = async (archived: boolean): Promise<string[]> => {
      const listed = await scope.root.list(archived ? 'changes/archive' : 'changes');
      if (listed.state === 'missing') return [];
      if (listed.state === 'not-read') { reasons.push(listed.reason); return []; }
      const own = listed.entries.filter(({ name }) => isSafeEntryName(name) && (archived ? !name.startsWith('.') && archiveChangeName(name) === named : name === named && name !== 'archive'));
      if (own.some(entry => entry.kind === 'link')) reasons.push('file-linked');
      const found = own.filter(entry => entry.kind === 'directory').map(entry => entry.name);
      // A listing that left entries out may have left one of this name out; the one active change of a name is found or not.
      if (!listed.complete && (archived || found.length === 0)) reasons.push('bound-reached');
      return found;
    };
    if ((await foldersOf(false)).length > 0) {
      try {
        const loaded = await loadChange(root, scope, { origin: originFor(scope), name: named, archive: null }, signal, acc, choice);
        live(signal);
        route = loaded.route;
        parts.push(loaded.completeness);
        out.push(summaryOf(loaded.reading));
      } catch (error) {
        // Gone since it was listed, most likely into the archive, which is listed next.
        if (!(error instanceof Refusal) || error.code !== 'not-found') throw error;
      }
    }
    const entries = (await foldersOf(true)).sort(byArchiveDate);
    const room = OPENSPEC_LIMITS.activeChangesPerPage - out.length;
    if (entries.length > room) reasons.push('bound-reached');
    for (const archive of entries.slice(0, room)) {
      live(signal);
      const identity: ChangeIdentity = { origin: originFor(scope), name: named, archive };
      const facts = await files.readChange(scope.root, identity);
      live(signal);
      if (facts === null) { reasons.push('path-refused'); continue; }
      const summary = summaryOf(cleanReading(identity, facts.reading, []));
      out.push(summary);
      reasons.push(...summary.gaps.map(gap => gap.reason));
      if (route.kind === 'command') { route = { ...route, limitedToDefaultSchema: true }; reasons.push('archived-from-files'); }
    }
    return { route, completeness: completenessOf(reasons, ...parts) };
  }

  async function doChanges(request: ChangesRequest): Promise<ChangesReply> {
    const opened = await open(request.directory);
    if (opened.state !== 'ready') {
      const reason: ReasonCode = opened.state;
      return {
        route: fileRoute('command-disabled'), root: { state: opened.state, token: null },
        stores: { state: 'unavailable', reason }, changes: [], next: null, completeness: completenessOf([reason]),
      };
    }
    const root = opened.root;
    const archived = request.archived === true;
    const cursor = request.cursor ?? null;
    const acc: ChosenRoute & { stores: StoreList | null; summaries: ChangeSummary[]; scope: Scope | null; progress: Progress | null } = { route: null, stores: null, summaries: [], scope: null, progress: null };
    const places = new Map<ChangeSummary, string>();
    const afterSummary = (last: ChangeSummary): string | null => places.get(last) ?? null;
    // A page the timer cut goes on after the last change it dealt with. One that got to none has no place to go on from: it is only incomplete.
    const timedOut = (): ChangesReply => fitChanges({
      route: acc.route ?? fileRoute('command-disabled'), root: { state: 'ready', token: acc.scope?.root.token ?? root.token },
      stores: acc.stores ?? { state: 'unavailable', reason: 'request-timed-out' }, next: acc.progress?.more ? acc.progress.after : null,
      completeness: completenessOf(acc.failure ? [acc.failure, 'request-timed-out'] : ['request-timed-out'], acc.summaries.flatMap(summary => summary.gaps.map(gap => gap.reason))),
    }, acc.summaries, acc.progress ? afterSummary : undefined);

    const key = JSON.stringify(['changes', root.token, request.store ?? null, archived, cursor, request.named ?? null]);
    const run = async (signal: AbortSignal): Promise<ChangesReply> => {
      const resumed = cursor !== null ? parseFallbackCursor(cursor) : null;
      if (cursor !== null && cursor.startsWith(FALLBACK_CURSOR) && resumed === null) return refuse('invalid');
      const resumedFailure = isVersionCheckFailure(resumed?.reason) ? resumed.reason : null;
      if (resumedFailure && request.store !== undefined) return refuse('conflict');
      const choice = resumedFailure ? failedVersionRoute(resumedFailure) : await chooseRoute(root, signal);
      acc.route = choice.route;
      acc.failure = choice.failure;
      let route = choice.route;
      let stores: StoreList = { state: 'unavailable', reason: choice.failure ?? 'stores-need-command' };
      let scope: Scope = { root, store: null };
      let rootToken: string = root.token;
      const reasons: ReasonCode[] = choice.failure ? [choice.failure] : [];

      if (choice.use === 'command') {
        const found = await storesOf(root, signal);
        stores = 'list' in found ? { state: 'listed', stores: found.list.map(store => ({ id: store.id })) } : { state: 'unavailable', reason: found.reason };
        acc.stores = stores;
        if (request.store !== undefined) {
          const entry = 'list' in found ? found.list.find(store => store.id === request.store) : undefined;
          if (!entry) return fitChanges({ route, root: { state: 'ready', token: null }, stores, next: null, completeness: completenessOf(['list' in found ? 'store-not-registered' : 'store-unavailable']) }, []);
          if (entry.root.state !== 'ready') return fitChanges({ route, root: { state: entry.root.state === 'invalid' ? 'openspec-folder-unusable' : entry.root.state, token: null }, stores, next: null, completeness: completenessOf(['store-unavailable']) }, []);
          scope = { root: entry.root.root, store: entry.id };
          rootToken = scope.root.token;
        }
      } else {
        acc.stores = stores;
        if (request.store !== undefined) return fitChanges({ route, root: { state: 'ready', token: null }, stores, next: null, completeness: completenessOf(choice.failure ? reasons : ['stores-need-command']) }, []);
      }
      acc.scope = scope;

      if (request.named !== undefined) {
        const page = await namedPage(root, scope, request.named, choice, signal, acc, acc.summaries);
        return fitChanges({ route: page.route, root: { state: 'ready', token: rootToken }, stores, next: null, completeness: page.completeness }, acc.summaries);
      }

      let next: string | null = null;
      let pagedByCommand = false;
      /** A file listing that stands beside the command goes on in the command's form, so the next page tries the command again. */
      const commandPlaces = (listing: { after: Map<ChangeSummary, string>; next: string | null }): void => {
        for (const [summary, after] of listing.after) { const place = commandCursorOf(after); if (place !== null) places.set(summary, place); }
        next = listing.next === null ? null : commandCursorOf(listing.next);
        if (listing.next !== null && next === null) reasons.push('bound-reached');
        pagedByCommand = true;
      };
      if (resumed !== null && !isVersionCheckFailure(resumed.reason)) {
        // The previous page was a file listing in place of the command: it goes on as one, under the route line it had.
        route = acc.route = fileRoute(resumed.reason, resumed.version);
        const listing = await fileSummaries(scope, archived, resumed.inner);
        acc.summaries.push(...listing.summaries); reasons.push(...listing.reasons);
        next = listing.next === null ? null : fallbackCursor(resumed.reason, listing.next, route.version);
      } else if (choice.use === 'command' && !archived) {
        if (cursor !== null && !cursor.startsWith(COMMAND_CURSOR)) return refuse('conflict');
        const page = await commandPage(scope, cursor, signal, acc.summaries, places, progress => { acc.progress = progress; });
        if ('badCursor' in page) return refuse('conflict');
        if (page.ok) { next = page.next; reasons.push(...page.reasons); pagedByCommand = true; }
        else if ('refused' in page) {
          // No command was started for this root: its changes are shown from the files, limited to the default schema and never as complete.
          route = { ...route, limitedToDefaultSchema: true };
          const listing = await fileSummaries(scope, false, cursor === null ? null : listCursorOf(cursor));
          acc.summaries.push(...listing.summaries); reasons.push(page.refused.reason, ...listing.reasons);
          commandPlaces(listing);
        }
        else if (page.result.outcome === 'conflict') return refuse('conflict');
        else {
          // Became unusable mid-read: the file route answers, with that reason. Or the command was used and failed: the files are
          // shown beside it, limited to the default schema and never as complete. Either way they start where this page was to start.
          acc.summaries.length = 0;
          acc.progress = null;
          if (page.result.outcome === 'unsupported') route = acc.route = fileRoute(page.result.reason, page.result.version);
          const fallback = await fileSummaries(scope, false, cursor === null ? null : listCursorOf(cursor));
          acc.summaries.push(...fallback.summaries); reasons.push(...fallback.reasons);
          if (page.result.outcome === 'unsupported') { next = fallback.next === null ? null : fallbackCursor(page.result.reason, fallback.next, route.version); }
          else { route = { ...route, limitedToDefaultSchema: true }; reasons.push(page.result.reason); commandPlaces(fallback); }
        }
      } else {
        if (cursor !== null && cursor.startsWith(COMMAND_CURSOR)) return refuse('conflict');
        if (choice.failure) live(signal);
        const listing = await fileSummaries(scope, archived, resumedFailure ? resumed!.inner : cursor);
        acc.summaries.push(...listing.summaries); next = listing.next; reasons.push(...listing.reasons);
        if (choice.failure && next !== null) next = fallbackCursor(choice.failure, next);
        if (choice.use === 'command') { route = { ...route, limitedToDefaultSchema: true }; reasons.push('archived-from-files'); }
      }
      return fitChanges({ route, root: { state: 'ready', token: rootToken }, stores, next, completeness: completenessOf(reasons) }, acc.summaries, pagedByCommand ? afterSummary : undefined);
    };
    // The scope the read selected travels with its reply, so a request that joined the shared read checks the same store root.
    const shared = await execute(root.facts.canonicalPath, key, async signal => { const reply = await run(signal); return { reply, scope: acc.scope }; }, () => ({ reply: timedOut(), scope: acc.scope }));
    await current(root, ...(shared.scope && shared.scope.root !== root ? [shared.scope.root] : []));
    return shared.reply;
  }

  // --- change ------------------------------------------------------------------------------

  async function loadFor(request: ChangeRequest): Promise<{ root: ConfinedRoot; loaded: Loaded }> {
    const root = await openForToken(request.directory);
    // A stale token never waits for, joins or is refused as busy by a read that holds a valid one.
    if (request.identity.origin.kind === 'worktree' && !root.matches(request.token)) return refuse('conflict');
    const acc: ChosenRoute = { route: null };
    // The identity decides the key, so a change read and an evidence read of the same change share one command read.
    const loaded = await execute(root.facts.canonicalPath, JSON.stringify(['change', request.identity, request.token]), async signal => {
      const scope = await scopeOf(root, request.identity, request.token, signal);
      return loadChange(root, scope, request.identity, signal, acc);
    // The timer can end before a route was chosen: then the route is the one of a read that looked at no command.
    }, () => ({ route: acc.route ?? fileRoute('command-disabled'), reading: emptyReading(request.identity, ['request-timed-out']), completeness: completenessOf(acc.failure ? [acc.failure, 'request-timed-out'] : ['request-timed-out']), scope: null }));
    return { root, loaded };
  }

  async function doChange(request: ChangeRequest): Promise<ChangeReply> {
    const { root, loaded } = await loadFor(request);
    const reply = fitChange(loaded);
    await current(root, ...(loaded.scope && loaded.scope.root !== root ? [loaded.scope.root] : []));
    return reply;
  }

  // --- document ----------------------------------------------------------------------------

  async function doDocument(request: DocumentRequest): Promise<DocumentReply> {
    const root = await openForToken(request.directory);
    if (request.identity.origin.kind === 'worktree' && !root.matches(request.token)) return refuse('conflict');
    const run = async (signal: AbortSignal): Promise<DocumentReply | null> => {
      const scope = await scopeOf(root, request.identity, request.token, signal);
      const archived = request.identity.archive !== null;
      const listed = await listNames(scope.root, archived);
      if ('unreadable' in listed) return refuse('unavailable');
      if (!listed.names.includes(archived ? request.identity.archive! : request.identity.name)) return refuse('not-found');
      const read = await files.readDocumentDetailed(scope.root, request.identity, request.document, request.cursor ?? null, { otherFiles: true });
      if (read.state === 'unknown') return refuse('not-found');
      if (read.state === 'not-read') {
        // Listed and not readable (linked, oversized, not text, unreadable): the reply says so, with the reason, and carries no text.
        if (!(INCOMPLETE_REASONS as readonly unknown[]).includes(read.reason)) return refuse('unavailable');
        const entry = await files.readChange(scope.root, request.identity, { otherFiles: true });
        const listedAs = entry === null ? undefined : entry.reading.documents.find(doc => doc.id === request.document);
        if (listedAs === undefined || !isRelativePath(listedAs.path)) return refuse('not-found');
        await current(scope.root);
        return { id: request.document, path: listedAs.path, text: '', next: null, shortened: false, completeness: completenessOf([read.reason]) };
      }
      if (read.state !== 'page') return refuse('unavailable');
      const page = read.page;
      if (!isRelativePath(page.path) || !isOpaque(page.id, 256)) return refuse('unavailable');
      const text = page.text.length > TEXT_CAPS.documentPage ? capText(page.text, TEXT_CAPS.documentPage) : { text: page.text, truncated: false };
      const next = page.next !== null && isOpaque(page.next, 1024) ? page.next : null;
      await current(scope.root);
      return { id: page.id, path: page.path, text: text.text, next, shortened: page.shortened || text.truncated };
    };
    // Documents come from files only. A store identity needs the store list first, which is a command run and holds the root's one read slot.
    const reply = request.identity.origin.kind === 'store'
      ? await execute(root.facts.canonicalPath, JSON.stringify(['document', request.token, request.identity, request.document, request.cursor ?? null]), run, () => null)
      : await bounded(run, () => null);
    if (reply === null) return refuse('unavailable');
    await current(root);
    return reply;
  }

  // --- evidence ----------------------------------------------------------------------------

  async function doEvidence(request: EvidenceRequest): Promise<EvidenceReply> {
    const unavailable = (reason: ReasonCode): EvidenceReply => ({ available: false, reason, plans: [], matched: [], unmatched: [], unattached: [], completeness: completenessOf([reason]) });
    if (evidence === null) {
      // Nothing can be linked, so no command is run for it; a stale token is still a conflict.
      const opened = await openForToken(request.directory);
      if (request.identity.origin.kind === 'worktree' && !opened.matches(request.token)) return refuse('conflict');
      return unavailable('store-unavailable');
    }
    // One request has one timer: what the change read used is not available again to the listings, the lookup and the assembly.
    const startedAt = Date.now();
    const { root, loaded } = await loadFor({ directory: request.directory, token: request.token, identity: request.identity });
    const { scope, reading } = loaded;
    if (scope === null) return unavailable('request-timed-out');
    const remaining = deadlineMs - (Date.now() - startedAt);
    if (remaining <= 0) return unavailable('request-timed-out');
    return bounded(async signal => {
      // The link table is only correct when the listings are complete and the task list is whole; anything less is downgraded.
      const active = await listNames(scope.root, false);
      const archivedEntries = await listNames(scope.root, true);
      const gaps: ReasonCode[] = [];
      const activeComplete = 'names' in active && active.complete;
      const archivedComplete = 'names' in archivedEntries && archivedEntries.complete;
      if (!activeComplete) gaps.push('names' in active ? 'bound-reached' : active.unreadable);
      if (!archivedComplete) gaps.push('names' in archivedEntries ? 'bound-reached' : archivedEntries.unreadable);
      // The task list is whole only when the whole reading is: any gap the reading carries, whatever its reason, withholds the tasks.
      const tasksComplete = loaded.completeness.complete && reading.taskCounts.exact && reading.taskCounts.tracking !== 'unknown'
        && reading.taskFiles.every(file => file.state !== 'not-read') && reading.tasks.every(task => !task.textTruncated && !task.lossy);
      if (!tasksComplete) {
        const cause = loaded.completeness.reasons.find(reason => !isOpenSpecFactOnlyReason(reason)) ?? reading.taskFiles.find(file => file.state === 'not-read')?.reason;
        gaps.push(cause ?? 'bound-reached');
      }


      if (signal.aborted) return unavailable('request-timed-out');
      const result = await evidence.lookup({
        root: scope.root, identity: request.identity, storeId: request.storeId, binding: request.binding, tasksComplete,
        ...(scope.store === null ? { worktreeDirectory: request.directory } : {}),
        // With the tasks not all read, nothing is matched by text: a repeated task in an unread file would make a wrong match look unique.
        tasks: tasksComplete ? reading.tasks.map(task => ({ file: task.file, line: task.line, text: task.text })) : [],
        activeNames: 'names' in active ? active.names : [],
        archivedNames: 'names' in archivedEntries ? archivedEntries.names.filter(name => ARCHIVE_DATE_PREFIX.test(name) && archiveChangeName(name) !== null) : [],
      });
      if (!result.ok) return refuse(result.code);
      let reply = result.reply;
      if (gaps.length > 0) {
        // A listing that is not complete cannot rule out another owner of a name: links inferred from the listings are not kept.
        const dropped = new Set<string>();
        const key = (plan: { source: string; plan: string }) => `${plan.source}\0${plan.plan}`;
        const plans = reply.plans.filter(link => {
          const inferred = (link.movedWithArchive && !(activeComplete && archivedComplete)) || (request.identity.archive === null && !archivedComplete);
          if (inferred) dropped.add(key(link.plan));
          return !inferred;
        });
        reply = {
          ...reply, plans,
          matched: reply.matched.filter(match => !dropped.has(key(match.plan))),
          unmatched: reply.unmatched.filter(row => !dropped.has(key(row.plan))),
        };
      }
      // Each matched task is copied by field: the reading it names is checked by its text, which is capped and cleaned like every task text.
    reply = {
      ...reply,
      matched: reply.matched.map(match => ({ ...match, task: { file: match.task.file, line: match.task.line, text: cleanText(typeof match.task.text === 'string' ? match.task.text : '', TEXT_CAPS.taskText).text } })),
      completeness: completenessOf(reply.completeness, gaps),
    };
      if (jsonBytes(reply) > budget) {
        const unmatched = takeWithinBudget(reply.unmatched, jsonBytes({ ...reply, unmatched: [] }) + 96, budget);
        reply = { ...reply, unmatched: unmatched.items, completeness: completenessOf(reply.completeness, ['budget-reached']) };
      }
      await current(root, ...(scope.root !== root ? [scope.root] : []));
      return reply;
    }, () => unavailable('request-timed-out'), remaining);
  }

  return {
    changes: request => guard(() => doChanges(request)),
    change: request => guard(() => doChange(request)),
    document: request => guard(() => doDocument(request)),
    evidence: request => guard(() => doEvidence(request)),
  };
}
