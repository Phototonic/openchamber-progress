// Shared contract for reading OpenSpec changes (service and interface). Pure: no file system,
// process or Node import, so the interface may import it. It holds the vocabulary (limits, codes,
// rules, wire types) and the interfaces that fix who owns what; the owners live in service/.
import { LIMITS, type Envelope, type Lifecycle, type Status } from './progress.ts';

// ---------------------------------------------------------------------------------------------
// Limits, reply budget and text caps
// ---------------------------------------------------------------------------------------------

export const OPENSPEC_LIMITS = {
  /** One OpenSpec reply. Replies are assembled up to this and marked incomplete, never refused. */
  replyBytes: 512 * 1024,
  activeChangesPerPage: 8, archivedChangesPerPage: 50,
  filesPerChange: 200, tasksPerChange: 1000,
  /** Folder walks: entries visited and folder depth below the walked folder. */
  walkEntries: 2000, walkDepth: 8,
  /** The existing per-file document limit. */
  documentBytes: LIMITS.documentBytes,
  /** Directory text: the path limit of the platform helpers. */
  directoryChars: 4096, relativePathChars: 1024, entryNameChars: 255,
  commandDeadlineMs: 10_000, requestDeadlineMs: 15_000,
  commandOutputBytes: 4 * 1024 * 1024, concurrentCommands: 2,
  /** Entries of a change folder listed to find when it was last worked on. */
  workedOnEntries: 50,
  /** Bounded no-link reads that the command route needs outside a root. */
  manifestBytes: 64 * 1024, scriptHeadBytes: 256, executableHeadBytes: 64,
  /** Folders above a resolved entry script that may hold the package manifest. */
  manifestSearchFolders: 3,
} as const;
if (OPENSPEC_LIMITS.replyBytes >= LIMITS.responseBytes) throw new Error('OpenSpec reply budget must stay below the service reply limit');

/** Appended when a text field is shortened to its cap; counted inside the cap. */
export const TRUNCATION_MARK = '…';

/** Caps in UTF-16 code units. A shortened field is reported as shortened, never silently. */
export const TEXT_CAPS = {
  /** Interface label made from a name: cleaned, then shortened. */
  label: 80,
  artifactId: 128, heading: 256, taskText: 1024, filePath: OPENSPEC_LIMITS.relativePathChars,
  documentPage: 32 * 1024, schemaName: 128,
} as const;

export interface CappedText { text: string; truncated: boolean }

/** Shorten to at most `cap` code units with the mark; never splits a surrogate pair. */
export function capText(value: string, cap: number): CappedText {
  if (!Number.isSafeInteger(cap) || cap < 1) throw new RangeError('cap');
  if (value.length <= cap) return { text: value, truncated: false };
  let end = cap - TRUNCATION_MARK.length;
  if (end > 0 && /[\ud800-\udbff]/.test(value[end - 1]!)) end -= 1;
  return { text: value.slice(0, Math.max(0, end)) + TRUNCATION_MARK, truncated: true };
}

/** The text without the `marks` at its end. A pattern such as `/[-.]+$/` would start again at every mark of a long run elsewhere. */
export function trimTail(text: string, marks: string): string {
  let end = text.length;
  while (end > 0 && marks.includes(text[end - 1]!)) end--;
  return end === text.length ? text : text.slice(0, end);
}

const UNSAFE_READING_CHARS = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u2028\u2029\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g;

/** Replace unsafe display characters before capping; cleaning and cutting are independent losses. */
export function cleanReadingText(value: string, cap: number): CappedText & { altered: boolean } {
  const cleaned = value.replace(UNSAFE_READING_CHARS, ' ');
  return { ...capText(cleaned, cap), altered: cleaned !== value };
}

const encoder = new TextEncoder();
export const jsonBytes = (value: unknown): number => encoder.encode(JSON.stringify(value)).length;

/** Keep the longest prefix of `items` whose JSON fits in `limit` bytes after `baseBytes` of
 * fixed content (comma separators included). What does not fit is counted, not refused. */
export function takeWithinBudget<T>(items: readonly T[], baseBytes: number, limit: number = OPENSPEC_LIMITS.replyBytes): { items: T[]; omitted: number } {
  let used = baseBytes; const kept: T[] = [];
  for (const item of items) {
    const next = jsonBytes(item) + (kept.length ? 1 : 0);
    if (used + next > limit) break;
    used += next; kept.push(item);
  }
  return { items: kept, omitted: items.length - kept.length };
}

// ---------------------------------------------------------------------------------------------
// Names, text that is a path, versions, the tested releases
// ---------------------------------------------------------------------------------------------

/** Change names and store ids. ASCII only; this is also the Windows quoting guarantee for
 * command arguments and must not be loosened. */
export const NAME_PATTERN = /^[a-z0-9][a-z0-9._-]{0,63}$/;
export const isOpenSpecName = (value: unknown): value is string => typeof value === 'string' && NAME_PATTERN.test(value);
export const isArtifactId = (value: unknown): value is string => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(value);

/** A folder entry name as listed on disk (a change folder, an archive entry): any such name
 * may be listed and read through files, only a matching one may reach a command or a draft. */
export function isEntryName(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= OPENSPEC_LIMITS.entryNameChars
    && value !== '.' && value !== '..' && !/[\0/\\]/.test(value);
}

/** Absolute or drive-qualified or network/device text. Used on fields that must never hold a
 * path; free text (document pages, task text) is not checked with it. */
export const isAbsolutePathText = (value: string): boolean => /^(?:[\\/]|[A-Za-z]:)/.test(value);

/** A path below a confinement base: `/` separated, no `..`, `.` or empty segment, nothing
 * absolute, no NUL, no backslash or drive colon (ambiguous on Windows). Never touches the
 * file system. A folder whose name holds `:` or a backslash is therefore listed (its entry name is
 * valid) but its files are refused as `path-refused`; that is deliberate and not relaxed on POSIX. */
export function isRelativePath(value: unknown, maxChars: number = OPENSPEC_LIMITS.relativePathChars): value is string {
  if (typeof value !== 'string' || value.length === 0 || value.length > maxChars) return false;
  if (/[\0\\:]/.test(value) || value.startsWith('/')) return false;
  return value.split('/').every(part => part !== '' && part !== '.' && part !== '..');
}

/** Exactly this; prerelease and build suffixes are not plain. */
export const PLAIN_VERSION_PATTERN = /^\d+\.\d+\.\d+$/;
/** Three safe integers of up to 16 digits each, plus the two separators. */
export const PLAIN_VERSION_MAX_CHARS = 50;
export interface PlainVersion { major: number; minor: number; patch: number }
export function parsePlainVersion(value: unknown): PlainVersion | null {
  if (typeof value !== 'string' || value.length > PLAIN_VERSION_MAX_CHARS || !PLAIN_VERSION_PATTERN.test(value)) return null;
  const [major, minor, patch] = value.split('.').map(Number) as [number, number, number];
  return [major, minor, patch].every(Number.isSafeInteger) ? { major, minor, patch } : null;
}
export const isPlainVersion = (value: unknown): value is string => parsePlainVersion(value) !== null;

/** The command route is used only for these exact releases. A release enters only after the reply
 * comparison and the canary passed against it; the lock folders of the native job and the guides name
 * the same releases. A patch release not listed (2.2.1) is not tested: it reads through files. */
export const TESTED_RELEASES = ['2.2.0', '2.3.0'] as const;
export type TestedRelease = typeof TESTED_RELEASES[number];
/** A plain version that is exactly one of the tested releases. Prerelease and build suffixes, other
 * patches, other minors, other majors and text that is not a version are all out. */
export function isTestedRelease(value: unknown): value is TestedRelease {
  return parsePlainVersion(value) !== null && (TESTED_RELEASES as readonly unknown[]).includes(value);
}

// ---------------------------------------------------------------------------------------------
// Reason codes and refusals
// ---------------------------------------------------------------------------------------------

/** Why the file route is used instead of the command. */
export const ROUTE_REASONS = [
  'command-not-found', 'command-disabled', 'form-not-supported', 'version-not-tested', 'version-not-plain',
  'version-mismatch', 'version-check-failed', 'link-not-created', 'runtime-folder-unusable', 'runtime-folder-in-root',
] as const;
/** The fixed reasons a completed version probe may contribute to incomplete coverage. */
export const VERSION_CHECK_FAILURES = ['command-failed', 'command-timed-out', 'output-too-large', 'reply-unusable'] as const;
export type VersionCheckFailure = typeof VERSION_CHECK_FAILURES[number];
export const isVersionCheckFailure = (value: unknown): value is VersionCheckFailure =>
  (VERSION_CHECK_FAILURES as readonly unknown[]).includes(value);
/** Why part of a reading is missing, unknown or lower-bounded. */
export const INCOMPLETE_REASONS = [
  ...VERSION_CHECK_FAILURES, 'request-timed-out',
  'file-unreadable', 'file-oversized', 'file-not-text', 'file-linked', 'path-refused',
  'schema-unresolved', 'schema-not-default', 'bound-reached', 'budget-reached',
] as const;
/** Facts about a root, a store or a link between plans and changes, stated beside a reading. */
export const STATE_REASONS = [
  'no-openspec-folder', 'openspec-folder-unusable', 'store-not-registered', 'stores-need-command',
  'archived-from-files', 'recorded-path-ambiguous', 'moved-with-archive', 'source-unverified', 'store-unavailable',
] as const;
export type RouteReason = typeof ROUTE_REASONS[number];
export type IncompleteReason = typeof INCOMPLETE_REASONS[number];
export type StateReason = typeof STATE_REASONS[number];
/** `conflict` is also a refusal code: a stale root token, or a root that changed during a read. */
export const REASON_CODES = [...ROUTE_REASONS, ...INCOMPLETE_REASONS, ...STATE_REASONS, 'conflict'] as const;
export type ReasonCode = typeof REASON_CODES[number];

/** Reasons that state a fact beside a reading without reducing its coverage. */
const FACT_ONLY_REASONS: ReadonlySet<ReasonCode> = new Set(['archived-from-files', 'moved-with-archive', 'stores-need-command', 'recorded-path-ambiguous', 'source-unverified']);
export const isOpenSpecFactOnlyReason = (reason: ReasonCode): boolean => FACT_ONLY_REASONS.has(reason);
export const isReasonCode = (value: unknown): value is ReasonCode => (REASON_CODES as readonly unknown[]).includes(value);

/** Fixed failure codes of the four routes; never upstream's or the system's message. `binding` and
 * `source-unverified` are the evidence route's, as the other bound reads answer them. */
export const REFUSAL_CODES = ['invalid', 'unauthorized', 'not-found', 'wrong-method', 'conflict', 'busy', 'unavailable', 'binding', 'source-unverified'] as const;
export type RefusalCode = typeof REFUSAL_CODES[number];

/** A gap in a reading: a reason, and the file when one, as a path below the OpenSpec folder (`changes/add-export/tasks.md`). Other paths in a reading are relative to the change folder. */
export interface Gap { reason: ReasonCode; file?: string }
export interface Completeness { complete: boolean; reasons: ReasonCode[] }

// ---------------------------------------------------------------------------------------------
// Stage rule
// ---------------------------------------------------------------------------------------------

export const STAGES = ['planning', 'ready', 'in-progress', 'complete', 'archived'] as const;
export type Stage = typeof STAGES[number];
export type StageOrUnknown = Stage | 'unknown';
export const isStage = (value: unknown): value is Stage => (STAGES as readonly unknown[]).includes(value);

export interface StageFacts {
  archived: boolean;
  /** False when a needed fact is unknown: schema unresolved, a tracked file unread, reply unusable. */
  known: boolean;
  /** An artifact the apply step requires is missing and not skipped. */
  requiredArtifactMissing: boolean;
  /** Tracked tasks; zero with no tracking or an empty task file. */
  tasksTotal: number; tasksChecked: number;
}

/** The one fixed rule, in table order: 1 archived, 2 unknown, 3 planning, 4 complete, 5 in progress,
 * 6 ready. Counts that contradict each other are an unknown fact, not a guess. */
export function stageOf(facts: StageFacts): StageOrUnknown {
  if (facts.archived) return 'archived';
  const counts = [facts.tasksTotal, facts.tasksChecked];
  if (!facts.known || !counts.every(n => Number.isSafeInteger(n) && n >= 0) || facts.tasksChecked > facts.tasksTotal) return 'unknown';
  if (facts.requiredArtifactMissing) return 'planning';
  if (facts.tasksTotal > 0 && facts.tasksChecked === facts.tasksTotal) return 'complete';
  if (facts.tasksChecked > 0) return 'in-progress';
  return 'ready';
}

// ---------------------------------------------------------------------------------------------
// Identity
// ---------------------------------------------------------------------------------------------

/** The root token: opaque, keyed, valid for one service run. It reveals no path. */
export type RootToken = string;
export const ROOT_TOKEN_PATTERN = /^[A-Za-z0-9_-]{16,128}$/;
export const isRootToken = (value: unknown): value is RootToken => typeof value === 'string' && ROOT_TOKEN_PATTERN.test(value);

export type ChangeOrigin = { kind: 'worktree' } | { kind: 'store'; storeId: string };
/**
 * A change is its origin, root, name and archive entry. On the wire the root is the directory the
 * request itself named (bound by the root token), so the wire identity is the rest. `name` is exact
 * folder-entry text (a name outside the pattern is file route only); `archive` is the folder name
 * under `changes/archive/`, or null when active.
 */
export interface ChangeIdentity { origin: ChangeOrigin; name: string; archive: string | null }

export const ARCHIVE_DATE_PREFIX = /^\d{4}-\d{2}-\d{2}-/;
/** The change name of an archive entry: the entry without its leading date. Null when nothing is left. */
export function archiveChangeName(entry: string): string | null {
  const name = entry.replace(ARCHIVE_DATE_PREFIX, '');
  return name.length > 0 ? name : null;
}

export function isChangeIdentity(value: unknown): value is ChangeIdentity {
  if (!value || typeof value !== 'object') return false;
  const { origin, name, archive } = value as Partial<ChangeIdentity>;
  const originOk = !!origin && typeof origin === 'object' && (origin.kind === 'worktree' || (origin.kind === 'store' && isOpenSpecName(origin.storeId)));
  if (!originOk || !isEntryName(name)) return false;
  if (archive === null) return true;
  return isEntryName(archive) && archiveChangeName(archive) === name;
}

/** Stable key for selections, held readings and late-reply guards. `scope` is the account and the
 * directory the request named, exactly as the interface holds them; a name never keys alone. */
export function identityKey(scope: { account: string; directory: string }, identity: ChangeIdentity): string {
  return JSON.stringify([scope.account, scope.directory, identity.origin.kind === 'store' ? identity.origin.storeId : null, identity.name, identity.archive]);
}
export const sameIdentity = (a: ChangeIdentity, b: ChangeIdentity): boolean => identityKey({ account: '', directory: '' }, a) === identityKey({ account: '', directory: '' }, b);

/** The cleaned, shortened label for a name that may be hostile: control and format (direction)
 * characters and line or paragraph separators removed, white space collapsed. Display only. */
export function cleanLabel(name: string, cap: number = TEXT_CAPS.label): CappedText {
  const cleaned = name.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, ' ').replace(/\s+/g, ' ').trim();
  return capText(cleaned.length > 0 ? cleaned : '?', cap);
}

// ---------------------------------------------------------------------------------------------
// Reading types (shared by the file route, the command route's mapping and the wire)
// ---------------------------------------------------------------------------------------------

export type RouteKind = 'command' | 'file';
/**
 * The route and why. `reason` is set only on the file route. `version` is the plain version the command reported
 * and is never other text: it is set on the command route, and on the file route only when the reason is
 * `version-not-tested`; otherwise null. A command that was used and failed is still
 * `kind: 'command'` (reason null): the failure is in `completeness`, and `limitedToDefaultSchema` is true when file
 * facts are shown beside it, so the route line can say that the command failed. Before route selection,
 * `version-check-failed` instead names the limited file route and carries a version-check failure in completeness.
 */
export interface RouteInfo { kind: RouteKind; reason: RouteReason | null; version: string | null; limitedToDefaultSchema: boolean }
/** The rules above, as a check for the service's own replies and the interface's adapter. */
export function isValidRouteInfo(route: RouteInfo): boolean {
  if (route.version !== null && !isPlainVersion(route.version)) return false;
  if (route.kind === 'command') return route.reason === null && route.version !== null;
  if (route.reason === null || !(ROUTE_REASONS as readonly string[]).includes(route.reason)) return false;
  if (route.reason === 'version-check-failed') return route.version === null && route.limitedToDefaultSchema;
  return route.reason === 'version-not-tested' || route.version === null;
}

export function hasValidRouteCoverage(route: RouteInfo, completeness: Completeness): boolean {
  return route.reason !== 'version-check-failed'
    || (!completeness.complete && completeness.reasons.some(isVersionCheckFailure));
}

export type ArtifactStatus = 'done' | 'ready' | 'blocked' | 'skipped';
export interface Artifact { id: string; requires: string[]; status: ArtifactStatus; missing: string[] }
export interface ArtifactCounts { done: number; total: number; skipped: number; exact: boolean }

export type TaskTracking = 'tracked' | 'none' | 'not-written' | 'unknown';
/**
 * The counts of the task file, in one of three shapes that both routes give alike:
 * - not written (`tracking: 'not-written'`): the default schema's task file is known to be absent; `checked: 0`, `total: null`, `exact: true`.
 * - tracked but not read (`tracking: 'tracked'`): the file exists and could not be read (linked, oversized, not text, unreadable, or gone during the read); `checked: 0`, `total: null`, `exact: false`. A lower bound, no completion claim.
 * - unknown (`tracking: 'unknown'`): the schema is not the default, or the file could not be told from a differently cased name; `checked: 0`, `total: null`, `exact: false`.
 * A read file is `tracking: 'tracked'` with the counted `checked` and `total` and `exact: true`. The file route never gives `none`.
 * `total` is null (and `exact` false) when a tracked file was not read.
 */
export interface TaskCounts { tracking: TaskTracking; checked: number; total: number | null; exact: boolean }

/** Paths in a reading are relative to the change folder; a document entry's `path` too. */
export interface TaskRow {
  number: number; text: string;
  /** A length cut only. Older services also set this for cleaning. */
  textTruncated: boolean;
  /** Unsafe characters in the source text were replaced. Omitted by older services. */
  lossy?: boolean;
  checked: boolean; file: string; line: number; heading: string | null;
}
export interface TaskFile { file: string; state: 'read' | 'not-written' | 'not-read'; reason?: IncompleteReason }

export type DocumentKind = 'proposal' | 'design' | 'spec' | 'tasks' | 'artifact';
/** `id` is opaque and resolved by the service against the change's own list. */
/** `capability` names a spec delta's capability; `artifact` is the artifact id for `kind: 'artifact'` (custom schemas list documents by artifact), null otherwise. */
export interface DocumentEntry { id: string; path: string; kind: DocumentKind; capability: string | null; artifact: string | null; state: 'listed' | 'not-written' | 'not-read'; reason?: IncompleteReason }

export interface ChangeSummary {
  identity: ChangeIdentity;
  /** Whether the name matches the pattern: only then can it reach a command or a draft. */
  nameValid: boolean;
  stage: StageOrUnknown;
  artifacts: ArtifactCounts | null;
  tasks: TaskCounts;
  gaps: Gap[];
}

export const BUDGETED_CHANGE_LISTS = ['applyRequires', 'applyMissing', 'taskFiles', 'artifacts', 'documents', 'tasks'] as const;
export type BudgetedChangeList = typeof BUDGETED_CHANGE_LISTS[number];

export interface ChangeReading extends Omit<ChangeSummary, 'artifacts' | 'tasks'> {
  /** The counts of the summary; `tasks` below lists the rows. */
  taskCounts: TaskCounts;
  schema: { name: string | null; resolved: boolean };
  artifacts: Artifact[] | null; artifactCounts: ArtifactCounts | null;
  applyRequires: string[]; applyMissing: string[];
  taskFiles: TaskFile[]; tasks: TaskRow[]; documents: DocumentEntry[];
  /** Which lists lost entries to this reply's byte budget. Only with incomplete `budget-reached` coverage. */
  omittedLists?: BudgetedChangeList[];
}

export interface RegisteredStore { id: string }
export type StoreList = { state: 'listed'; stores: RegisteredStore[] } | { state: 'unavailable'; reason: ReasonCode };
export type RootState = 'ready' | 'no-openspec-folder' | 'openspec-folder-unusable';

// ---------------------------------------------------------------------------------------------
// Wire: four POST routes. Requests name the directory; replies never carry one.
// ---------------------------------------------------------------------------------------------

export const OPENSPEC_ROUTES = {
  changes: '/v1/openspec/changes', change: '/v1/openspec/change', document: '/v1/openspec/document', evidence: '/v1/openspec/evidence',
} as const;
/** Ready health advertises `{ openspecChanges: 1 }`; protocol and schema stay 2. */
export const OPENSPEC_HEALTH_FLAG = 'openspecChanges' as const;
export const OPENSPEC_FLAG_REVISION = 1 as const;

export interface RootBinding { directory: string; token: RootToken }
/** `named` asks for the changes of one name only (active, then archived, in one reply without a continuation); never with `archived` or `cursor`. */
export interface ChangesRequest { directory: string; store?: string; archived?: boolean; cursor?: string; named?: string }
export interface ChangesReply {
  route: RouteInfo; root: { state: RootState; token: RootToken | null };
  stores: StoreList; changes: ChangeSummary[];
  /** Null when everything fits and nothing more exists; a page that may be continued otherwise. */
  next: string | null; completeness: Completeness;
}
export interface ChangeRequest extends RootBinding { identity: ChangeIdentity }
export interface ChangeReply { route: RouteInfo; reading: ChangeReading; completeness: Completeness }
export interface DocumentRequest extends ChangeRequest { document: string; cursor?: string }
export interface DocumentReply {
  id: string; path: string; text: string; next: string | null; shortened: boolean;
  /** Present only when a listed document was not read (linked, oversized, not text, unreadable): `text` is then empty, never a page, and the reason is here. */
  completeness?: Completeness;
}
export interface EvidenceRequest extends ChangeRequest { storeId: string; binding: Envelope['sourceBinding'] }

export interface PlanRef { source: string; plan: string }
/** `reportedAt` is the plan's last report time, as `PlanSummary.reportedAt`. */
export interface LinkedPlan { plan: PlanRef; title: string; lifecycle: Lifecycle; reportedAt: string; archived: boolean; movedWithArchive: boolean }
export interface UnattachedPlan { plan: PlanRef; title: string; reason: 'recorded-path-ambiguous' }
export interface TaskRef { file: string; line: number }
/** Reported facts for one matched task. They never change a checkbox, a count or a stage. */
export interface TaskEvidence {
  /** `text` is the matched task's source text (capped with `TEXT_CAPS.taskText`), so a reader holding another reading can check it is the same task before attaching this. */
  task: TaskRef & { text: string }; plan: PlanRef; status: Status;
  /** The reporting session, for "who reported it and when". */
  reporter: string | null;
  since: { at: string; exact: boolean } | null; assignee: string | null;
  blocker: { reason: string | null; reportedAt: string } | null;
}
export interface UnmatchedReportedTask { plan: PlanRef; title: string; status: Status }
export interface EvidenceReply {
  available: boolean; reason: ReasonCode | null;
  plans: LinkedPlan[]; matched: TaskEvidence[]; unmatched: UnmatchedReportedTask[]; unattached: UnattachedPlan[];
  completeness: Completeness;
}

export type OpenSpecRequest = ChangesRequest | ChangeRequest | DocumentRequest | EvidenceRequest;
/** Every reply type. The structural test walks this: none may carry a canonical path. */
export interface OpenSpecReplies { changes: ChangesReply; change: ChangeReply; document: DocumentReply; evidence: EvidenceReply }

// Type-level guard: which property names a wire type can reach, and whether any is a path.
type KeysOf<T> = T extends readonly (infer U)[] ? KeysOf<U>
  : T extends object ? { [K in keyof T & string]-?: K | KeysOf<T[K]> }[keyof T & string] : never;
export type WireKeys<T> = KeysOf<T>;
/** Names that would carry a path the service resolved. Requests may hold `directory` (the text the
 * caller itself named); replies may not. */
export const FORBIDDEN_WIRE_KEYS = ['canonicalPath', 'realPath', 'resolvedPath', 'absolutePath', 'confinementBase', 'rootPath', 'runFolder', 'linkPath', 'linkSpellings'] as const;
export const FORBIDDEN_REPLY_KEYS = [...FORBIDDEN_WIRE_KEYS, 'directory'] as const;
export type ForbiddenWireKey = typeof FORBIDDEN_WIRE_KEYS[number];
export type ForbiddenReplyKey = typeof FORBIDDEN_REPLY_KEYS[number];
/** `true` when no property reachable from T has a forbidden name. */
export type WireHasNoCanonicalPath<T, F extends string = ForbiddenWireKey> = [Extract<WireKeys<T>, F>] extends [never] ? true : false;
/** Runtime counterpart for tests and the service's own replies: the forbidden key names found, if any. */
export function findForbiddenKeys(value: unknown, forbidden: readonly string[] = FORBIDDEN_REPLY_KEYS, depth = 0): string[] {
  if (depth > 32 || !value || typeof value !== 'object') return [];
  if (Array.isArray(value)) return value.flatMap(item => findForbiddenKeys(item, forbidden, depth + 1));
  return Object.entries(value).flatMap(([key, child]) => [...(forbidden.includes(key) ? [key] : []), ...findForbiddenKeys(child, forbidden, depth + 1)]);
}

// ---------------------------------------------------------------------------------------------
// Service-only facts. These types hold canonical paths. They are never serialised, never put on
// the wire and never given to the interface; `OpenSpecReplies` must not reach them.
// ---------------------------------------------------------------------------------------------

export interface ServiceOnlyRootFacts {
  /** The resolved root directory. */
  readonly canonicalPath: string;
  /** The resolved root plus `openspec`: the one confinement base. */
  readonly confinementBase: string;
}

// ---------------------------------------------------------------------------------------------
// Interfaces: who owns what. Every owner named here is the only one for its duty.
// ---------------------------------------------------------------------------------------------

/** Why a file was not read. `missing` is not a gap: the file is simply not there. */
export type FileRead =
  | { state: 'read'; text: string; bytes: number }
  | { state: 'missing' }
  | { state: 'not-read'; reason: IncompleteReason };

export interface FolderEntry { name: string; kind: 'file' | 'directory' | 'link' | 'other' }
export interface WalkBounds { entries: number; depth: number }
/** `skipped` lists links and other entries that were not followed; `complete` is false at a bound. */
export interface Walk { files: string[]; skipped: { path: string; reason: IncompleteReason }[]; complete: boolean }

/** A validated root: a real `openspec` directory directly inside the named directory. */
export interface ConfinedRoot {
  readonly token: RootToken;
  /** Service-only. Never serialised. */
  readonly facts: ServiceOnlyRootFacts;
  /** Whether `token` is the token this root yields now (same folder, same identity). */
  matches(token: string): boolean;
  /** Re-identify the root's `openspec` folder (after a command). False when it is no longer the folder the read started with. */
  stillCurrent(): Promise<boolean>;
  /** Read one regular text file by its path below the `openspec` folder; an absolute path or `..` is refused without touching the file system. */
  read(relative: string, limitBytes?: number): Promise<FileRead>;
  /** A folder's entries by name, at most `entries` of them (never more than `walkEntries`); `complete` is false when it holds more. */
  list(relative: string, entries?: number): Promise<{ state: 'listed'; entries: FolderEntry[]; complete: boolean } | { state: 'missing' } | { state: 'not-read'; reason: IncompleteReason }>;
  walk(relative: string, bounds?: WalkBounds): Promise<Walk>;
  /**
   * The newest modification time (milliseconds) of a folder and the regular files directly in it; null when it cannot be told.
   * At most `workedOnEntries` entries are listed; `files` are names looked at even when that bound left them out. Nothing is opened
   * but the folder's own listing, no link is followed and nothing below is looked at.
   */
  modifiedAt(folder: string, files?: readonly string[]): Promise<number | null>;
}

/** `invalid` is a malformed directory (relative, network or device form, NUL, over the path limit), decided before the file system is touched; the facade answers it as an `invalid` refusal. Nothing is thrown. */
export type OpenRoot =
  | { state: 'ready'; root: ConfinedRoot }
  | { state: 'invalid' | 'no-openspec-folder' | 'openspec-folder-unusable' };

export interface BoundedReadRequest {
  /** An absolute folder the caller names; shape-checked, never a root. */
  base: string;
  /** Below the base, relative, no `..`; no link along the way. */
  relative: string;
  limitBytes: number;
  /** `whole` refuses a file larger than the limit; `head` returns its first bytes. */
  mode: 'whole' | 'head';
}
export type BoundedRead =
  | { state: 'read'; bytes: Uint8Array; truncated: boolean }
  | { state: 'missing' }
  | { state: 'refused'; reason: IncompleteReason };
export type Inspected = { kind: 'file' | 'directory' | 'link' | 'other' | 'missing'; size: number | null; changedMs: number | null };

/**
 * The confined reader (service/openspec-root.ts): the only code that opens a file for reading. Resolving a path
 * (`realpath`) and looking at an entry (`lstat`) open nothing, so the resolution and runner modules may call them
 * themselves, outside the reader; they still read file content only through `readBounded`.
 */
export interface ConfinedReader {
  /** Validate a named directory and require a real `openspec` folder directly inside it. */
  open(directory: string): Promise<OpenRoot>;
  /** The bounded, no-link read under a base the caller names: package manifest, first line of a script, leading bytes of an executable. */
  readBounded(request: BoundedReadRequest): Promise<BoundedRead>;
  /** Look at one entry below a base without following links or opening it. */
  inspect(base: string, relative: string): Promise<Inspected>;
}

/** Pure, shared by the file route and the facade (which applies it to the command route's tasks). */
export interface TaskParser {
  parseTasks(text: string, file: string, firstNumber?: number): { tasks: TaskRow[]; complete: boolean };
  /** The nearest heading above each 1-based line, or null. */
  headingsAt(text: string, lines: readonly number[]): (string | null)[];
}

/** `after`: beside each change, the continuation that goes on after it, so a page cut to the reply budget can be continued. */
export interface FileListing { changes: ChangeSummary[]; next: string | null; completeness: Completeness; after?: readonly string[] }
export interface FileChangeFacts { reading: ChangeReading; completeness: Completeness }
export interface DocumentPage { id: string; path: string; text: string; next: string | null; shortened: boolean }
/** What opening a document gives, with the reason a listed document cannot be read (which a page or null cannot carry). */
export type DocumentRead =
  | { state: 'page'; page: DocumentPage }
  | { state: 'not-read'; reason: IncompleteReason }
  /** No such change, an id the change's own listing does not hold, or an unusable continuation. */
  | { state: 'unknown' };
/** The file route (service/openspec-files.ts): default-schema rules, archived changes, documents. */
/**
 * `otherFiles`: also list the files of the change folder that the default layout does not name (as `artifact` documents, bounded
 * and confined like the rest), for a schema the file route cannot see but the command reported. The listing then also resolves their ids.
 * `unwritten`: artifacts the command reports without a file, each by a plain change-relative path; the ones whose file is not there are
 * listed as `not-written` documents of that artifact.
 */
export interface ChangeReadOptions { otherFiles?: boolean; unwritten?: readonly { path: string; artifact: string }[] }

export interface FileRoute extends TaskParser {
  listChanges(root: ConfinedRoot, options: { archived: boolean; cursor: string | null }): Promise<FileListing>;
  readChange(root: ConfinedRoot, identity: ChangeIdentity, options?: ChangeReadOptions): Promise<FileChangeFacts | null>;
  readDocument(root: ConfinedRoot, identity: ChangeIdentity, documentId: string, cursor: string | null, options?: ChangeReadOptions): Promise<DocumentPage | null>;
  /** `readDocument` with the reason an unreadable, oversized or non-text document was not read. */
  readDocumentDetailed(root: ConfinedRoot, identity: ChangeIdentity, documentId: string, cursor: string | null, options?: ChangeReadOptions): Promise<DocumentRead>;
}

// --- Command route -----------------------------------------------------------------------------

export type ResolvedForm = 'native' | 'node-script';
export interface ResolveInput {
  platform: 'posix' | 'windows'; searchPath: string; extensions: readonly string[];
  /** Resolved root directories the command, its package and the search entries must lie outside of. */
  excludedRoots: readonly string[];
}
/** An optional plain version from a refused manifest or version report, never command output. */
export interface CommandRefusal { reason: RouteReason; version?: string }
export type ResolvedCommand =
  | { ok: true; form: ResolvedForm; /** Full path of the program to start. */ program: string; /** Leading arguments: the entry script for `node-script`. */ leadingArguments: string[]; manifestVersion: string | null; /** Changes when the file changes; the version report is remembered per fingerprint. */ fingerprint: string }
  | ({ ok: false } & CommandRefusal);
/** Command resolution (service/openspec-resolve.ts). Starts nothing; opens files only through the confined reader. */
export interface CommandResolver { resolve(input: ResolveInput): Promise<ResolvedCommand> }

export const RUN_FOLDER_DIAGNOSTICS = ['not-exited', 'entry-not-run-link', 'extra-entries', 'name-not-pattern', 'entry-busy', 'link-not-removed'] as const;
export type RunFolderDiagnostic = typeof RUN_FOLDER_DIAGNOSTICS[number];

/** The service runtime folder is new product state, created lazily by the first command read only. */
export const RUNTIME_FOLDER = {
  name: 'agent-progress-runtime', runsName: 'runs', linkName: 'openspec',
  /** Run folders are named by 16 random bytes in lower-case hexadecimal. */
  namePattern: /^[0-9a-f]{32}$/, nameBytes: 16,
  /** Added to the longest request budget before a leftover may be cleared. */
  clearMarginMs: 60_000,
} as const;
/** A leftover run folder is touched only when older than this. */
export const RUN_FOLDER_CLEAR_AFTER_MS = OPENSPEC_LIMITS.requestDeadlineMs + RUNTIME_FOLDER.clearMarginMs;
export const isRunFolderName = (value: unknown): value is string => typeof value === 'string' && RUNTIME_FOLDER.namePattern.test(value);

/** The environment run folders are placed from (injected, so tests use a temporary state base). */
export interface RuntimeEnvironment {
  platform: 'posix' | 'windows'; xdgStateHome?: string; home?: string; localAppData?: string;
  /** Resolved folders the runtime folder must lie outside of: the managed binding folder and the progress store. */
  protectedFolders: readonly string[];
}
export interface RunFolder {
  /** Service-only: the resolved run folder, the command's working directory. */
  readonly directory: string;
  /** Service-only: spellings of the link inside the run folder (as created, as resolved; on Windows both resolved forms). Empty when no link. */
  readonly linkSpellings: readonly string[];
  /** Remove the link (if this run created it) and the folder, only when the command has exited. Never recursive. */
  release(commandExited: boolean): Promise<{ removed: boolean; diagnostic: RunFolderDiagnostic | null }>;
}
export type RunFolderAcquire =
  | { ok: true; run: RunFolder }
  | { ok: false; reason: Extract<RouteReason, 'runtime-folder-unusable' | 'runtime-folder-in-root' | 'link-not-created'> };
export interface RunFolderClearResult {
  /** An explicit clear never creates a missing folder. A refused location or failed listing is unexamined, not empty. */
  state: 'absent' | 'unexamined' | 'examined' | 'capped';
  cleared: number;
  /** Internal entry names for the run-folder owner and its callers, not for logs or guest replies. */
  left: { name: string; diagnostic: RunFolderDiagnostic }[];
}
/** Run folders (service/openspec-runfolder.ts): the only code that creates or removes them. Starts nothing. */
export interface RunFolders {
  /**
   * `link` null gives an empty run folder (version report, store list, store reads); a root gives one holding only a link
   * to its `openspec` folder. `readFor` is always the root the read is for (for a store read, the store's root; for a
   * version report or store list, the worktree root of the request), so the runtime-folder-in-root check never lacks one.
   * Clears old leftovers before the first command of a service run.
   */
  acquire(target: { link: ConfinedRoot | null; readFor: ConfinedRoot }): Promise<RunFolderAcquire>;
  clearLeftovers(): Promise<RunFolderClearResult>;
}

/**
 * What the runner returns: mapped, validated, with every reported path reduced to the change folder. The command reports
 * the same files in several spellings (the run folder's link form for the planning home and edit roots, the real folder
 * for `changeRoot`, `changeDir`, output paths, context files and task sources); the runner accepts each only by the
 * rules for reported paths and gives back change-relative text. Fields the service does not use stay out of these types.
 */
export interface CommandListRow { name: string; tasks: { checked: number; total: number } | null }
/** An artifact with its output: `outputPattern` as the schema names it (relative, may be a glob such as `specs/**\/*.md`) and the files that exist, change-relative. */
export interface CommandArtifact extends Artifact { outputPattern: string; files: string[] }
export interface CommandStatus { name: string; schema: string | null; artifacts: CommandArtifact[]; applyRequires: string[] }
/** `ready`, `blocked` and `all_done` are the values seen; any other makes the reply unusable. */
export type ApplyState = 'ready' | 'blocked' | 'all_done';
export interface CommandApply {
  name: string; taskTrackingConfigured: boolean; state: ApplyState;
  /** The reported counts. They can exceed what `tasks` lists: an empty checkbox counts toward `total` but is not listed. Counts are never derived from `tasks.length`. */
  progress: { total: number; complete: number };
  /** Change-relative task files the reply shows as tracked: files holding listed tasks, those unavailable, and the tracked context files. */
  trackedFiles: string[];
  /** Tracked files that could not be read, change-relative; their reason text is dropped (it holds an absolute path). */
  unavailableFiles: string[];
  tasks: (Pick<TaskRow, 'number' | 'text' | 'checked' | 'file' | 'line' | 'lossy'> & { textTruncated?: boolean })[];
}

/** A blocked apply with no tracked file can also mean a written file with no listed tasks.
 * Only actual status evidence that every required artifact has no output proves not written. */
export function blockedTaskCounts(
  apply: Pick<CommandApply, 'state' | 'trackedFiles'>,
  status?: Pick<CommandStatus, 'artifacts' | 'applyRequires'> | null,
): TaskCounts | null {
  if (apply.state !== 'blocked' || apply.trackedFiles.length > 0) return null;
  if (status && status.applyRequires.length > 0 && status.applyRequires.every(id =>
    status.artifacts.find(artifact => artifact.id === id)?.files.length === 0)) {
    return { tracking: 'not-written', checked: 0, total: null, exact: true };
  }
  return { tracking: 'tracked', checked: 0, total: null, exact: false };
}
/**
 * A registered store as the service holds it: its id (the only part on the wire) and the root the command reported
 * for it, already validated by the confined reader (`open`), so it has its own confinement base and token. The reported
 * path stays inside this entry; `RegisteredStore` never carries it.
 */
export interface ServiceOnlyStore { id: string; root: OpenRoot }
export const toRegisteredStore = (store: ServiceOnlyStore): RegisteredStore => ({ id: store.id });
/**
 * What one command read is about. For the worktree, `root` is the worktree's root and `store` is null. For a store read,
 * `store` is the store id and `root` is that store's own validated root (from `ServiceOnlyStore`), never the worktree's (the command reports `source: store` with the store's own folder as `root.path`, not the run folder):
 * the reported-root check, heading enrichment and document reads all use it. On the wire a selected store's
 * `ChangesReply.root.token` and later `ChangeRequest.token` are that store root's token; `directory` stays the directory
 * the request named, and the service looks the store up again by id (store list) to resolve it.
 */
export interface ReadScope { root: ConfinedRoot; store: string | null; /** Aborts when the request's own timer ends; the runner stops its command and reports `command-timed-out`. */ signal: AbortSignal }
export type CommandResult<T> =
  | { ok: true; value: T }
  /** The command cannot be used: the file route answers, with this reason. */
  | ({ ok: false; outcome: 'unsupported' } & CommandRefusal)
  /** The command was used and failed: the reading is incomplete, never replaced by a file reading presented as complete. */
  | { ok: false; outcome: 'failed'; reason: IncompleteReason }
  | { ok: false; outcome: 'conflict' };
/**
 * The command runner and mapping (service/openspec-cli.ts): the one module that refers to a process-starting
 * interface. Each method runs one fixed command in a run folder of its own. It never receives an archived name.
 * An error reported inside a JSON reply (`status` entries of severity `error`, exit code 1, as for an unknown change) is a
 * failed command (`command-failed`), never a parse of whatever else the reply holds.
 */
export interface CommandRoute {
  /** Resolve, check the form and version (remembered per executable file). `root` is the root being read: search-path entries inside it are excluded. */
  probe(root: ConfinedRoot, signal?: AbortSignal): Promise<CommandResult<{ version: string }>>;
  /** Runs the store list in an empty run folder and opens each reported root through the confined reader; a store whose id does not match the name pattern is dropped. */
  /** `signal` is the request's own timer: when it aborts, the command is stopped and its slot freed, as for the reads below. */
  stores(root: ConfinedRoot, signal?: AbortSignal): Promise<CommandResult<ServiceOnlyStore[]>>;
  list(scope: ReadScope, archived: boolean): Promise<CommandResult<CommandListRow[]>>;
  statusAll(scope: ReadScope): Promise<CommandResult<CommandStatus[]>>;
  status(scope: ReadScope, name: string): Promise<CommandResult<CommandStatus>>;
  apply(scope: ReadScope, name: string): Promise<CommandResult<CommandApply>>;
}

// --- Evidence and the facade -------------------------------------------------------------------

/** Evidence lookup (service/openspec-evidence.ts): existing Store reads only; nothing opened or resolved. Answers the binding and unverified-source refusals as `{ ok: false, code }`; it does not throw them. */
export interface EvidenceLookup {
  lookup(request: {
    root: ConfinedRoot; identity: ChangeIdentity; storeId: string; binding: Envelope['sourceBinding'];
    /** Validated request spelling, only for worktree directory priority. */
    worktreeDirectory?: string;
    tasks: readonly (TaskRef & { text: string })[]; tasksComplete: boolean;
    archivedNames: readonly string[]; activeNames: readonly string[];
  }): Promise<FacadeResult<EvidenceReply>>;
}

export type FacadeResult<T> = { ok: true; reply: T } | { ok: false; code: RefusalCode };
/** What the service gives the reading facade. The flag is advertised only when these are supplied; the command route and evidence may be absent. */
export interface OpenSpecDependencies {
  reader: ConfinedReader; files: FileRoute; command: CommandRoute | null; evidence: EvidenceLookup | null;
}
/**
 * The reading facade (service/openspec-read.ts): chooses the route and states it with its reason, applies
 * heading enrichment to the command route's tasks, sends every archived detail to the file route, shares or
 * refuses concurrent reads of one root, ends each request on its own timer, answers a changed root as
 * `conflict`, and assembles every reply within the reply budget (incomplete, never refused as too large).
 */
export interface ReadingFacade {
  changes(request: ChangesRequest): Promise<FacadeResult<ChangesReply>>;
  change(request: ChangeRequest): Promise<FacadeResult<ChangeReply>>;
  document(request: DocumentRequest): Promise<FacadeResult<DocumentReply>>;
  evidence(request: EvidenceRequest): Promise<FacadeResult<EvidenceReply>>;
}

// ---------------------------------------------------------------------------------------------
// The change a recorded document belongs to
// ---------------------------------------------------------------------------------------------

/** A recorded path as text: Windows-shaped text (drive or UNC) gets `/` separators and an upper-case drive letter; nothing else changes and no case is ever folded. */
function spelled(text: string): string | null {
  if (typeof text !== 'string' || text.length === 0 || text.includes('\0')) return null;
  if (/^[A-Za-z]:[\\/]/.test(text) || text.startsWith('\\\\')) return text.replaceAll('\\', '/').replace(/^[a-z]:/, drive => drive.toUpperCase());
  return text.startsWith('/') ? text : null;
}

export type RecordedTarget =
  | { kind: 'active'; name: string }
  | { kind: 'archive'; entry: string };

/**
 * What a recorded document path names inside the root, by text alone: a file inside
 * `<root>/openspec/changes/<name>/` or `<root>/openspec/changes/archive/<entry>/`. Dot, empty and
 * parent segments, a path that is the folder itself, and a path outside the root name nothing.
 */
export function recordedTarget(recorded: string, rootPath: string): RecordedTarget | null {
  const base = spelled(rootPath); const path = spelled(recorded);
  if (base === null || path === null) return null;
  const prefix = `${base.endsWith('/') ? base : `${base}/`}openspec/changes/`;
  if (!path.startsWith(prefix)) return null;
  const segments = path.slice(prefix.length).split('/');
  if (segments.some(segment => segment === '' || segment === '.' || segment === '..')) return null;
  if (segments[0] === 'archive') return segments.length >= 3 ? { kind: 'archive', entry: segments[1]! } : null;
  return segments.length >= 2 ? { kind: 'active', name: segments[0]! } : null;
}
