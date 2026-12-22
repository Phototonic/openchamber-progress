// Shared contract for reading Beads issues (service and interface). Pure: no file system, process
// or Node import, so the interface may import it. It holds the vocabulary (limits, codes, wire
// types), the strict parsers for `bd` replies and for the service's own requests and replies, and
// the one rule that turns bd's answers into a state with its reason. The rules in words are in
// docs/contracts.md. Nothing here calculates readiness: bd says ready, or the state is something else.
import { LIMITS } from './progress.ts';
import {
  OPENSPEC_LIMITS, cleanLabel, cleanReadingText, isAbsolutePathText, isPlainVersion, isRootToken, jsonBytes, parsePlainVersion,
  type CappedText, type RootToken,
} from './openspec.ts';

// ---------------------------------------------------------------------------------------------
// Limits, commands, tested releases
// ---------------------------------------------------------------------------------------------

export const BEADS_LIMITS = {
  /** One Beads reply. A reply that does not fit is withheld and says so; a graph is never cut. */
  replyBytes: 512 * 1024,
  /** One private copy of a store: its bytes, its files and how often a changing store is tried again. */
  copyBytes: 256 * 1024 * 1024, copyFiles: 4096, copyAttempts: 5,
  issuesPerStore: 10_000,
  /** Cards of one opened root: the root, its descendants and the outside blockers shown with them. */
  issuesPerRoot: 500,
  rootsPerReply: 500,
  commandOutputBytes: 16 * 1024 * 1024, commandDeadlineMs: 10_000, requestDeadlineMs: 20_000,
  /** The project's own small files, read by the confined reader and never given to bd. */
  metadataBytes: 64 * 1024, redirectBytes: 4096,
  /** Other folders the host lists, sent with a request so that a store in one of them may be read. */
  listedDirectories: 64, directoryChars: OPENSPEC_LIMITS.directoryChars,
  /** Characters (code points) of an issue id: bd's own column width. */
  idChars: 255,
  labelsPerIssue: 20, waitsPerIssue: 50,
} as const;
if (BEADS_LIMITS.replyBytes >= LIMITS.responseBytes) throw new Error('Beads reply budget must stay below the service reply limit');

/** Caps in UTF-16 code units. Shortened text is marked, never silently cut. */
export const BEADS_TEXT_CAPS = { title: 256, status: 64, type: 64, assignee: 128, label: 64, linkType: 64, gate: 64 } as const;

/** Exactly these releases. A release enters only after the reply tests passed against it. */
export const BEADS_TESTED_RELEASES = ['1.4.0', '1.4.1', '1.4.2'] as const;
export type BeadsRelease = typeof BEADS_TESTED_RELEASES[number];
export const isBeadsRelease = (value: unknown): value is BeadsRelease =>
  parsePlainVersion(value) !== null && (BEADS_TESTED_RELEASES as readonly unknown[]).includes(value);
/** The store schema all tested releases share (`latest_schema_migration`). */
export const BEADS_SCHEMA_MIGRATION = 74;

/** Everything bd is ever asked, word for word. Nothing from a project or a request is added. */
export const BEADS_COMMANDS = {
  version: ['version', '--json'],
  list: ['--readonly', 'list', '--all', '--limit', '0', '--include-gates', '--brief', '--json'],
  ready: ['--readonly', 'ready', '--limit', '0', '--brief', '--json'],
  blocked: ['--readonly', 'blocked', '--json'],
  statuses: ['--readonly', 'statuses', '--json'],
} as const;
export type BeadsCommand = keyof typeof BEADS_COMMANDS;
/** Fixed switches of the environment built for bd. Folders (HOME, BEADS_DIR, temporary files) are the runner's. */
export const BEADS_ENVIRONMENT = {
  BD_JSON_ENVELOPE: '1', BEADS_MAX_ROWS: '0', BD_DISABLE_METRICS: '1', BD_DISABLE_EVENT_FLUSH: '1',
  DOLT_DISABLE_EVENT_FLUSH: '1', DO_NOT_TRACK: '1', NO_COLOR: '1',
} as const;

/**
 * The private copy (service only). It lies under the service runtime folder of shared/openspec.ts, in a
 * parent of its own, so the OpenSpec run folders and their clearing rules never meet it.
 */
export const BEADS_RUN_FOLDER = {
  parentName: 'beads-runs', storeName: 'store', homeName: 'home', workName: 'work', temporaryName: 'tmp',
  /** A leftover copy is touched only when older than this. */
  clearAfterMs: BEADS_LIMITS.requestDeadlineMs + 60_000,
} as const;
/** The only names copied from `noms` and `noms/oldgen`: the manifest, table files, archives and the journal (32 characters). */
export const isBeadsStoreFileName = (name: unknown): name is string => typeof name === 'string' && /^(?:manifest|[0-9a-v]{32}(?:\.darc)?)$/.test(name);
/** What macOS leaves in a folder: Finder's settings, and the attributes of a file on a volume that cannot hold them. */
export const isMacStrayFileName = (name: unknown): name is string => typeof name === 'string' && /^(?:\.DS_Store|\._[^/\\\x00-\x1f]{1,253})$/.test(name);
/** Known names that are left behind: the lock, the rebuildable journal index, what a killed bd leaves and what macOS adds. Any other name is `store-layout-unknown`. */
export const isBeadsSkippedFileName = (name: unknown): name is string => isMacStrayFileName(name) || (typeof name === 'string' && /^(?:LOCK|journal\.idx|nbs_[a-z]{1,16}_\d{1,20})$/.test(name));

// ---------------------------------------------------------------------------------------------
// Reasons and refusals. Fixed codes, never bd's or the system's message (those carry paths).
// ---------------------------------------------------------------------------------------------

/** Why no store was read. `store-too-large` and `store-too-many-files` are the copy limits. */
export const BEADS_STORE_REASONS = [
  'beads-folder-unusable', 'metadata-unusable', 'store-not-embedded', 'database-name-refused', 'store-not-created',
  'redirect-unusable', 'store-outside-projects', 'store-linked', 'store-layout-unknown', 'store-unreadable',
  'store-too-large', 'store-too-many-files', 'store-changing',
  'runtime-folder-unusable', 'runtime-folder-in-root', 'copy-failed',
] as const;
/** Why bd was not used on the copy. */
export const BEADS_COMMAND_REASONS = [
  'command-not-found', 'form-not-supported', 'version-not-tested', 'version-not-plain', 'version-check-failed', 'schema-not-tested',
] as const;
/** Why a read of the copy gave no usable answer. */
export const BEADS_READ_REASONS = [
  'command-failed', 'command-timed-out', 'output-too-large', 'reply-unusable', 'reply-shortened', 'request-timed-out', 'too-many-issues',
  /** The store was made by another bd and that bd would have to migrate it. This extension never does. */
  'store-schema-mismatch',
] as const;
/** Limits of one reply: the graph is withheld whole, because a cut graph draws wrong arrows. */
export const BEADS_REPLY_REASONS = ['root-too-large', 'reply-too-large'] as const;
/** Something is not listed, yet every state that is shown stands. */
export const BEADS_COVERAGE_REASONS = ['too-many-roots', 'parent-cycle', 'statuses-unread'] as const;
export const BEADS_REASONS = [...BEADS_STORE_REASONS, ...BEADS_COMMAND_REASONS, ...BEADS_READ_REASONS, ...BEADS_REPLY_REASONS, ...BEADS_COVERAGE_REASONS] as const;
export type BeadsStoreReason = typeof BEADS_STORE_REASONS[number];
export type BeadsCommandReason = typeof BEADS_COMMAND_REASONS[number];
export type BeadsReadReason = typeof BEADS_READ_REASONS[number];
export type BeadsReason = typeof BEADS_REASONS[number];
export const isBeadsReason = (value: unknown): value is BeadsReason => (BEADS_REASONS as readonly unknown[]).includes(value);
/** The limit a reason stands for, so a reader can be told which one and how much. */
export const BEADS_LIMIT_OF: Partial<Record<BeadsReason, keyof typeof BEADS_LIMITS>> = {
  'store-too-large': 'copyBytes', 'store-too-many-files': 'copyFiles', 'store-changing': 'copyAttempts',
  'command-timed-out': 'commandDeadlineMs', 'output-too-large': 'commandOutputBytes', 'request-timed-out': 'requestDeadlineMs',
  'too-many-issues': 'issuesPerStore', 'root-too-large': 'issuesPerRoot', 'reply-too-large': 'replyBytes', 'too-many-roots': 'rootsPerReply',
};

/** Why bd's answer for one issue is not repeated as ready or waiting. */
export const BEADS_UNKNOWN_REASONS = [
  /** The reads are not whole; the reply's completeness names the cause. */
  'not-read',
  'conditional-link', 'wake-date-passed', 'blocker-in-other-project', 'blocker-not-listed',
  /** bd's answers do not fit together: ready beside an open blocker, or blocked by nothing the list explains. */
  'ready-contradicted', 'blocked-contradicted',
  'status-unknown', 'unexplained',
] as const;
export type BeadsUnknownReason = typeof BEADS_UNKNOWN_REASONS[number];

/** Fixed failure codes of the two routes. */
export const BEADS_REFUSAL_CODES = ['invalid', 'unauthorized', 'not-found', 'wrong-method', 'conflict', 'busy', 'unavailable'] as const;
export type BeadsRefusalCode = typeof BEADS_REFUSAL_CODES[number];

/** Complete exactly when no reason is given. */
export interface BeadsCompleteness { complete: boolean; reasons: BeadsReason[] }
export function beadsCompleteness(reasons: Iterable<BeadsReason> = []): BeadsCompleteness {
  const unique = [...new Set(reasons)];
  return { complete: unique.length === 0, reasons: unique };
}
/** With any of these reasons no readiness is shown, not even part of it. */
export const withdrawsReadiness = (reason: BeadsReason): boolean => !(BEADS_COVERAGE_REASONS as readonly BeadsReason[]).includes(reason);

// ---------------------------------------------------------------------------------------------
// Identity
// ---------------------------------------------------------------------------------------------

/**
 * A store: the service's opaque token for this folder in this service run, the project id and the
 * database name. Clones share a project id, so without the token two clones would look like one store.
 */
export interface BeadsStoreId { token: RootToken; projectId: string; database: string }
export const isBeadsProjectId = (value: unknown): value is string => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(value);
/** Also a folder name of the copy, so nothing a file system reads in a special way. */
export const isBeadsDatabaseName = (value: unknown): value is string =>
  typeof value === 'string' && /^[A-Za-z0-9_][A-Za-z0-9_-]{0,63}$/.test(value) && !/^(?:con|prn|aux|nul|com\d|lpt\d)$/i.test(value);
export function isBeadsStoreId(value: unknown): value is BeadsStoreId {
  return isRec(value) && isRootToken(value.token) && isBeadsProjectId(value.projectId) && isBeadsDatabaseName(value.database);
}

/**
 * An issue id is exact text: 1 to 255 characters, well formed. bd accepts ids such as `--json` or
 * ones with spaces and control characters, so an id is never an argument, a path, an object key or
 * something to show as it is: use `beadsIdLabel` for the eye and the exact id for every comparison.
 */
export function isBeadsIssueId(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= BEADS_LIMITS.idChars * 2
    && !/\p{Cs}/u.test(value) && (value.length <= BEADS_LIMITS.idChars || [...value].length <= BEADS_LIMITS.idChars);
}
export const beadsIdLabel = (id: string): CappedText => cleanLabel(id);
/** `external:<project>:<capability>`: a reference into another project, never an issue of this store. */
export const isOtherProjectRef = (id: string): boolean => id.startsWith('external:');

/** Stable key for selections, held readings and late-reply guards. A renamed issue is another issue. */
export const beadsStoreKey = (account: string, store: BeadsStoreId): string => JSON.stringify([account, store.token, store.projectId, store.database]);
export const beadsIssueKey = (account: string, store: BeadsStoreId, id: string): string => JSON.stringify([account, store.token, store.projectId, store.database, id]);

// ---------------------------------------------------------------------------------------------
// Issues and links
// ---------------------------------------------------------------------------------------------

/** Text from bd, cleaned and capped the way OpenSpec text is. The marks are present only when true. */
export interface BeadsText { text: string; shortened?: true; altered?: true }
export function beadsText(value: string, cap: number): BeadsText {
  const { text, truncated, altered } = cleanReadingText(value, cap);
  return { text, ...(truncated ? { shortened: true as const } : {}), ...(altered ? { altered: true as const } : {}) };
}

export const BEADS_GATE_KINDS = ['human', 'timer', 'other'] as const;
export type BeadsGateKind = typeof BEADS_GATE_KINDS[number];
/** `awaits` is bd's own name of the condition (`gh:pr`, say); `expiresAt` is set for a timer only. */
export interface BeadsGate { kind: BeadsGateKind; awaits: BeadsText | null; expiresAt: string | null }

/** What bd records about one issue, in bd's own words. None of it is plan progress. */
export interface BeadsIssueFacts {
  id: string; title: BeadsText;
  /** bd's status and type names, custom ones included. */
  status: BeadsText; type: BeadsText;
  /** bd's number, 0 is the most urgent. */
  priority: number;
  /** A name in Beads. It is never an OpenChamber session. */
  assignee: BeadsText | null;
  labels: BeadsText[]; labelsOmitted: number;
  parent: string | null;
  createdAt: string; updatedAt: string; closedAt: string | null; deferUntil: string | null;
  gate: BeadsGate | null;
}

/** `blocks`, `conditional` and `waits-for` can hold an issue back; `parent` nests; `other` never blocks. */
export const BEADS_LINK_ROLES = ['blocks', 'conditional', 'waits-for', 'parent', 'other'] as const;
export type BeadsLinkRole = typeof BEADS_LINK_ROLES[number];
const LINK_ROLES: ReadonlyMap<string, BeadsLinkRole> = new Map<string, BeadsLinkRole>([
  ['blocks', 'blocks'], ['conditional-blocks', 'conditional'], ['waits-for', 'waits-for'], ['parent-child', 'parent'],
]);
const CHILDREN = ['all', 'any'] as const;
export type BeadsChildren = typeof CHILDREN[number];
/** `from` depends on `to`. `children` is set for `waits-for` only: which children of `to` must close. */
export interface BeadsLinkFacts { from: string; to: string; role: BeadsLinkRole; type: BeadsText; children: BeadsChildren | null }

// ---------------------------------------------------------------------------------------------
// State of one issue
// ---------------------------------------------------------------------------------------------

/** Categories bd gives its states. A category this contract does not know reads as `unspecified`. */
export const BEADS_STATUS_CATEGORIES = ['active', 'wip', 'frozen', 'done', 'unspecified'] as const;
export type BeadsStatusCategory = typeof BEADS_STATUS_CATEGORIES[number];

/**
 * Why an issue waits. `through` is null when the cause is the issue's own, otherwise the ancestor that
 * carries it. `parent`: bd says the parent holds it back and the list does not show why.
 */
export type BeadsWait =
  | { kind: 'blocker'; issue: string; through: string | null }
  /** `expired`: a timer that ran out still blocks until bd's own gate check runs. */
  | { kind: 'gate'; issue: string; gate: BeadsGateKind; expired: boolean; through: string | null }
  | { kind: 'children'; issue: string; children: BeadsChildren; through: string | null }
  | { kind: 'other-project'; issue: string; through: string | null }
  | { kind: 'deferred'; until: string | null; through: string | null }
  | { kind: 'parent'; through: string };

export type BeadsReadiness =
  /** bd lists it as ready and nothing in the list speaks against it. */
  | { state: 'ready' }
  | { state: 'waiting'; waits: BeadsWait[]; waitsOmitted: number }
  | { state: 'in-progress' }
  | { state: 'closed' }
  /** A status bd never offers as ready (`blocked`, `hooked`, `pinned`, custom ones); its name says which. */
  | { state: 'held'; category: BeadsStatusCategory }
  /** A type bd never offers as work (a gate, a molecule) or an issue pinned as context. */
  | { state: 'not-offered' }
  /** `issue` is the blocker concerned, `through` the ancestor that carries the doubt. */
  | { state: 'unknown'; reason: BeadsUnknownReason; issue: string | null; through: string | null };

/** Types that `bd ready` leaves out in every tested release. */
export const BEADS_TYPES_NOT_OFFERED: ReadonlySet<string> = new Set(['gate', 'molecule', 'merge-request', 'rig', 'agent', 'role', 'message']);

// ---------------------------------------------------------------------------------------------
// Wire: two POST routes. Requests name folders; replies never carry one.
// ---------------------------------------------------------------------------------------------

export const BEADS_ROUTES = { roots: '/v1/beads/roots', graph: '/v1/beads/graph' } as const;
/** Ready health advertises `{ beadsIssues: 1 }`; protocol and schema stay 2. */
export const BEADS_HEALTH_FLAG = 'beadsIssues' as const;
export const BEADS_FLAG_REVISION = 1 as const;
export const beadsEnabled = (health: { readonly beadsIssues?: unknown } | null | undefined): boolean => health?.beadsIssues === BEADS_FLAG_REVISION;

/** `listed`: the other folders the host lists now; a store outside `directory` is read only in one of them. */
export interface BeadsRootsRequest { directory: string; listed?: string[]; /** Closed roots instead of the others. */ closed?: boolean }
export interface BeadsGraphRequest { directory: string; listed?: string[]; store: BeadsStoreId; root: string }

/** Where the store lies, without its path. */
export const BEADS_LOCATIONS = ['project', 'main-checkout', 'listed-folder'] as const;
export type BeadsLocation = typeof BEADS_LOCATIONS[number];
export type BeadsStore =
  | { state: 'ready'; id: BeadsStoreId; location: BeadsLocation; version: BeadsRelease }
  /** No `.beads` folder: a statement about the project, not a failure. */
  | { state: 'none' }
  /** `version` is the plain version that was found, with `version-not-tested` only. */
  | { state: 'refused'; reason: BeadsStoreReason | BeadsCommandReason; version: string | null };

/** `outside`: not below the opened root, shown because it blocks something that is. */
export interface BeadsIssue extends BeadsIssueFacts { outside: boolean; readiness: BeadsReadiness }
/** An issue without a parent that is an epic or has children. The counts cover its descendants, not itself. */
export interface BeadsRoot { issue: BeadsIssue; descendants: number; closed: number; /** Null when readiness was withdrawn. */ ready: number | null }
export interface BeadsRootsReply {
  store: BeadsStore; roots: BeadsRoot[];
  /** Issues without a parent and without children that are no epic: they belong to no root. Null when the list was not read. */
  loose: number | null;
  completeness: BeadsCompleteness;
}

/** `outside` with a blocking role has its issue in the graph; the last two have none and are named by their id. */
export const BEADS_LINK_TARGETS = ['inside', 'outside', 'not-listed', 'other-project'] as const;
export type BeadsLinkTarget = typeof BEADS_LINK_TARGETS[number];
export interface BeadsLink extends BeadsLinkFacts { target: BeadsLinkTarget }
export interface BeadsGraph { root: string; issues: BeadsIssue[]; links: BeadsLink[] }
export type BeadsGraphResult =
  | { state: 'read'; graph: BeadsGraph }
  /** The whole list was read and does not hold this id (deleted, renamed or never there). Never beside a reason that withdraws readiness. */
  | { state: 'root-not-listed' }
  /** Not read, or withheld at a limit: completeness says which. */
  | { state: 'not-read' };
export interface BeadsGraphReply { store: BeadsStore; result: BeadsGraphResult; completeness: BeadsCompleteness }
export interface BeadsReplies { roots: BeadsRootsReply; graph: BeadsGraphReply }

/** Names that would carry a resolved path, beside the shared list in shared/openspec.ts. */
export const BEADS_FORBIDDEN_REPLY_KEYS = ['directory', 'listed', 'storePath', 'copyPath', 'beadsDir', 'databasePath', 'redirect'] as const;

export type BeadsResult<T, R extends string = 'invalid'> = { ok: true; value: T } | { ok: false; reason: R };

// ---------------------------------------------------------------------------------------------
// Parsing helpers. A parser rebuilds its value field by field; unknown fields are ignored, never copied.
// ---------------------------------------------------------------------------------------------

type Rec = Record<string, unknown>;
class Unusable extends Error {}
function need(condition: unknown): asserts condition { if (!condition) throw new Unusable('unusable'); }
function isRec(value: unknown): value is Rec { return typeof value === 'object' && value !== null && !Array.isArray(value); }
const isCount = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0;
const isOneOf = <T extends string>(list: readonly T[], value: unknown): value is T => (list as readonly unknown[]).includes(value);
const absent = (value: unknown): value is undefined | null => value === undefined || value === null;

/** Everything a hostile text can cause here (bad JSON, wrong shapes, nesting too deep) ends as one refusal. */
function attempt<T, R extends string>(reason: R, build: () => T): BeadsResult<T, R> {
  try { return { ok: true, value: build() }; } catch { return { ok: false, reason }; }
}

function id(value: unknown): string { need(isBeadsIssueId(value)); return value; }
function list(value: unknown, max: number): unknown[] { need(Array.isArray(value) && value.length <= max); return value; }
function oneOf<T extends string>(options: readonly T[], value: unknown): T { need(isOneOf(options, value)); return value; }
const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/;
function time(value: unknown): string {
  need(typeof value === 'string' && value.length <= 40 && ISO_TIME.test(value));
  const at = Date.parse(value); need(Number.isFinite(at));
  return new Date(at).toISOString();
}
const timeOrNull = (value: unknown): string | null => absent(value) ? null : time(value);

// ---------------------------------------------------------------------------------------------
// The store's metadata file
// ---------------------------------------------------------------------------------------------

/** `.beads/metadata.json` as the service reads it itself. bd never sees this file, only a rebuilt one. */
export function parseBeadsMetadata(text: string): BeadsResult<{ projectId: string; database: string }, 'metadata-unusable' | 'store-not-embedded' | 'database-name-refused'> {
  const parsed = attempt('metadata-unusable', () => { need(text.length <= BEADS_LIMITS.metadataBytes); const v: unknown = JSON.parse(text); need(isRec(v)); return v; });
  if (!parsed.ok) return parsed;
  const { backend, dolt_mode: mode, dolt_database: database, project_id: projectId } = parsed.value;
  if (backend !== 'dolt' || mode !== 'embedded') return { ok: false, reason: 'store-not-embedded' };
  if (!isBeadsDatabaseName(database)) return { ok: false, reason: 'database-name-refused' };
  if (!isBeadsProjectId(projectId)) return { ok: false, reason: 'metadata-unusable' };
  return { ok: true, value: { projectId, database } };
}

// ---------------------------------------------------------------------------------------------
// bd's replies. One bad row makes the reply unusable: a list that silently lacks an issue would turn
// a blocker into nothing.
// ---------------------------------------------------------------------------------------------

export type BdReplyReason = Extract<BeadsReadReason, 'command-failed' | 'output-too-large' | 'reply-unusable' | 'reply-shortened' | 'too-many-issues'>;
export type BdReply<T> = BeadsResult<T, BdReplyReason>;

export interface BdLink extends BeadsLinkFacts { /** The spawner itself must close too. */ alsoBlocks: boolean }
/** One row of the list. `statusName` and `typeName` are bd's exact names, for comparison and never for display. */
export interface BdIssue { facts: BeadsIssueFacts; statusName: string; typeName: string; pinned: boolean; parents: string[]; links: BdLink[] }
export type BdStatuses = ReadonlyMap<string, BeadsStatusCategory>;

const encoder = new TextEncoder();
const overBytes = (text: string, limit: number): boolean => text.length > limit || (text.length * 3 > limit && encoder.encode(text).length > limit);

/** `{schema_version: 1, data, pagination?}`; a bare array means our switch was ignored and is not trusted. */
function bdData(text: string): BdReply<unknown> {
  if (overBytes(text, BEADS_LIMITS.commandOutputBytes)) return { ok: false, reason: 'output-too-large' };
  const parsed = attempt('reply-unusable', () => { const v: unknown = JSON.parse(text); need(isRec(v) && v.schema_version === 1 && Object.hasOwn(v, 'data')); return v; });
  if (!parsed.ok) return parsed;
  const { data, pagination } = parsed.value;
  if (isRec(data) && Object.hasOwn(data, 'error')) return { ok: false, reason: 'command-failed' };
  if (pagination !== undefined && !(isRec(pagination) && pagination.truncated !== true && pagination.returned === pagination.total)) return { ok: false, reason: 'reply-shortened' };
  return { ok: true, value: data };
}

function bdRows<T>(text: string, build: (rows: Rec[]) => T): BdReply<T> {
  const data = bdData(text);
  if (!data.ok) return data;
  if (Array.isArray(data.value) && data.value.length > BEADS_LIMITS.issuesPerStore) return { ok: false, reason: 'too-many-issues' };
  return attempt('reply-unusable', () => {
    const rows = list(data.value, BEADS_LIMITS.issuesPerStore).map(row => { need(isRec(row)); return row; });
    need(new Set(rows.map(row => id(row.id))).size === rows.length);
    return build(rows);
  });
}

/** `schemaMigration` is null when `bd` does not name it, as 1.4.0 does not. */
export function parseBdVersion(text: string): BdReply<{ version: string; schemaMigration: number | null }> {
  const data = bdData(text);
  if (!data.ok) return data;
  return attempt('reply-unusable', () => {
    need(isRec(data.value));
    const { version, latest_schema_migration: schemaMigration } = data.value;
    need(typeof version === 'string' && version.length <= 128);
    if (schemaMigration === undefined) return { version, schemaMigration: null };
    need(isCount(schemaMigration));
    return { version, schemaMigration };
  });
}
/** Whether this bd may read a copy, and the refusal otherwise. */
export function checkBdVersion(reply: BdReply<{ version: string; schemaMigration: number | null }>): { ok: true; version: BeadsRelease } | { ok: false; reason: BeadsCommandReason; version: string | null } {
  if (!reply.ok) return { ok: false, reason: 'version-check-failed', version: null };
  const { version, schemaMigration } = reply.value;
  if (!isPlainVersion(version)) return { ok: false, reason: 'version-not-plain', version: null };
  if (!isBeadsRelease(version)) return { ok: false, reason: 'version-not-tested', version };
  // Only 1.4.0 leaves its schema out; the later releases name it, so a missing one there is not the tested program.
  if (schemaMigration === null && version !== '1.4.0') return { ok: false, reason: 'version-check-failed', version: null };
  return schemaMigration === null || schemaMigration === BEADS_SCHEMA_MIGRATION ? { ok: true, version } : { ok: false, reason: 'schema-not-tested', version: null };
}

function bdName(value: unknown): string { need(typeof value === 'string' && value.length > 0 && value.length <= 1024); return value; }
function bdText(value: unknown, cap: number): BeadsText | null { need(absent(value) || typeof value === 'string'); return absent(value) || value === '' ? null : beadsText(value, cap); }

/** bd's own reading of the link metadata: anything it cannot read means all children. */
function waitsForMeta(value: unknown): { children: BeadsChildren; alsoBlocks: boolean } {
  need(absent(value) || typeof value === 'string');
  const meta = attempt('invalid', () => JSON.parse(value ?? '{}') as unknown);
  const fields: Rec = meta.ok && isRec(meta.value) ? meta.value : {};
  return { children: fields.gate === 'any-children' ? 'any' : 'all', alsoBlocks: fields.also_blocks === true || fields.also_blocks === 'true' };
}

function bdLink(from: string, value: unknown, seen: Set<string>): BdLink {
  need(isRec(value) && value.issue_id === from);
  const name = bdName(value.type), key = JSON.stringify([name, value.depends_on_id]);
  need(!seen.has(key));
  seen.add(key);
  const role = LINK_ROLES.get(name) ?? 'other';
  const waits = role === 'waits-for' ? waitsForMeta(value.metadata) : null;
  return { from, to: id(value.depends_on_id), role, type: beadsText(name, BEADS_TEXT_CAPS.linkType), children: waits?.children ?? null, alsoBlocks: waits?.alsoBlocks ?? false };
}

const MAX_TIME_MS = 8.64e15;
function bdGate(row: Rec, createdAt: string): BeadsGate {
  const awaits = bdText(row.await_type, BEADS_TEXT_CAPS.gate);
  const kind: BeadsGateKind = row.await_type === 'human' || row.await_type === 'timer' ? row.await_type : 'other';
  // bd gives a length of time in nanoseconds; above 2^53 the last digits are lost, which is far below a second.
  need(absent(row.timeout) || (typeof row.timeout === 'number' && Number.isFinite(row.timeout) && row.timeout >= 0));
  const ends = kind === 'timer' && row.timeout ? Date.parse(createdAt) + Math.round((row.timeout as number) / 1e6) : null;
  return { kind, awaits, expiresAt: ends !== null && ends <= MAX_TIME_MS ? new Date(ends).toISOString() : null };
}

function bdIssue(row: Rec): BdIssue {
  const own = id(row.id);
  const statusName = bdName(row.status), typeName = bdName(row.issue_type);
  need(typeof row.title === 'string' && isCount(row.priority) && row.priority <= 99 && (absent(row.pinned) || typeof row.pinned === 'boolean'));
  const labels = absent(row.labels) ? [] : list(row.labels, BEADS_LIMITS.issuesPerStore).map(label => { need(typeof label === 'string'); return label; });
  const seen = new Set<string>();
  const links = absent(row.dependencies) ? [] : list(row.dependencies, BEADS_LIMITS.issuesPerStore * 2).map(link => bdLink(own, link, seen));
  const parents = links.filter(link => link.role === 'parent').map(link => link.to);
  need(absent(row.parent) || typeof row.parent === 'string');
  const createdAt = time(row.created_at);
  return {
    statusName, typeName, pinned: row.pinned === true, parents, links,
    facts: {
      id: own, title: beadsText(row.title, BEADS_TEXT_CAPS.title),
      status: beadsText(statusName, BEADS_TEXT_CAPS.status), type: beadsText(typeName, BEADS_TEXT_CAPS.type),
      priority: row.priority, assignee: bdText(row.assignee, BEADS_TEXT_CAPS.assignee),
      labels: labels.slice(0, BEADS_LIMITS.labelsPerIssue).map(label => beadsText(label, BEADS_TEXT_CAPS.label)),
      labelsOmitted: Math.max(0, labels.length - BEADS_LIMITS.labelsPerIssue),
      // The links decide the nesting; bd's `parent` only says which of several to show.
      parent: parents.find(parent => parent === row.parent) ?? parents[0] ?? null,
      createdAt, updatedAt: time(row.updated_at), closedAt: timeOrNull(row.closed_at), deferUntil: timeOrNull(row.defer_until),
      gate: typeName === 'gate' ? bdGate(row, createdAt) : null,
    },
  };
}

/** `bd list`: every issue bd lists, in bd's order. */
export const parseBdList = (text: string): BdReply<BdIssue[]> => bdRows(text, rows => rows.map(bdIssue));
/** `bd ready`: the ids bd calls ready. */
export const parseBdReady = (text: string): BdReply<Set<string>> => bdRows(text, rows => new Set(rows.map(row => id(row.id))));
/** `bd blocked`: per blocked id, what bd says blocks it (a parent's id when the block is inherited). */
export const parseBdBlocked = (text: string): BdReply<Map<string, string[]>> => bdRows(text, rows => new Map(rows.map(row => {
  const by = list(row.blocked_by, BEADS_LIMITS.issuesPerStore).map(id);
  need(by.length > 0 && row.blocked_by_count === by.length);
  return [id(row.id), [...new Set(by)]] as const;
})));

const BUILT_IN_STATUSES: BdStatuses = new Map<string, BeadsStatusCategory>([
  ['open', 'active'], ['in_progress', 'wip'], ['blocked', 'wip'], ['hooked', 'wip'], ['deferred', 'frozen'], ['pinned', 'frozen'], ['closed', 'done'],
]);
/** `bd statuses`: name to category. A project's own state cannot redefine a built-in one. */
export function parseBdStatuses(text: string): BdReply<BdStatuses> {
  const data = bdData(text);
  if (!data.ok) return data;
  return attempt('reply-unusable', () => {
    need(isRec(data.value) && Array.isArray(data.value.built_in_statuses));
    const names = new Map<string, BeadsStatusCategory>();
    for (const row of absent(data.value.custom_statuses) ? [] : list(data.value.custom_statuses, 1000)) {
      need(isRec(row) && typeof row.category === 'string');
      names.set(bdName(row.name), isOneOf(BEADS_STATUS_CATEGORIES, row.category) ? row.category : 'unspecified');
    }
    for (const [name, category] of BUILT_IN_STATUSES) names.set(name, category);
    return names;
  });
}

// ---------------------------------------------------------------------------------------------
// From bd's answers to one state per issue
// ---------------------------------------------------------------------------------------------

/** The parsed replies of one copy. Null: that read failed. Without `ready` or `blocked` no readiness is given. */
export interface BdReads {
  issues: readonly BdIssue[];
  ready: ReadonlySet<string> | null;
  blocked: ReadonlyMap<string, readonly string[]> | null;
  /** Without it, a project's own state names have no category. */
  statuses: BdStatuses | null;
}

/** The two states bd treats as out of the way. */
const settled = (issue: BdIssue): boolean => issue.statusName === 'closed' || issue.statusName === 'pinned';
const holds = (link: BdLink): boolean => link.role === 'blocks' || link.role === 'conditional' || link.role === 'waits-for';

type Doubt = { reason: BeadsUnknownReason; issue: string | null };
const DOUBT_ORDER: readonly BeadsUnknownReason[] = ['conditional-link', 'blocker-in-other-project', 'blocker-not-listed', 'ready-contradicted'];

/**
 * One state with its reason for every issue. `ready` appears only where bd said ready; the links are used
 * to doubt that answer or to explain a wait, never to make an issue ready. `now` is a time after the
 * reads ended, so a date bd still saw ahead can only have passed since.
 */
export function classifyBeads(reads: BdReads, now: number): Map<string, BeadsReadiness> {
  const { issues, ready, blocked, statuses } = reads;
  const states = new Map<string, BeadsReadiness>();
  const unknown = (reason: BeadsUnknownReason, issue: string | null = null, through: string | null = null): BeadsReadiness => ({ state: 'unknown', reason, issue, through });
  if (!ready || !blocked) {
    for (const issue of issues) states.set(issue.facts.id, unknown('not-read'));
    return states;
  }
  const byId = new Map(issues.map(issue => [issue.facts.id, issue] as const));
  const children = new Map<string, BdIssue[]>();
  for (const issue of issues) for (const parent of issue.parents) {
    const known = children.get(parent);
    if (known) known.push(issue); else children.set(parent, [issue]);
  }
  /** Whether a spawner still has an open child, and whether one has closed. */
  const below = new Map([...children].map(([parent, rows]) => [parent, { open: rows.some(row => !settled(row)), closed: rows.some(row => row.statusName === 'closed') }] as const));
  /** An issue's holding links by their target; a plain `blocks` explains more than another link to the same issue. */
  const holding = new Map(issues.map(issue => {
    const links = new Map<string, BdLink>();
    for (const link of issue.links) if (holds(link) && (link.role === 'blocks' || !links.has(link.to))) links.set(link.to, link);
    return [issue.facts.id, links] as const;
  }));
  const ahead = (issue: BdIssue | undefined): boolean => !!issue && issue.facts.deferUntil !== null && Date.parse(issue.facts.deferUntil) > now;

  /** A `waits-for` link is about the spawner's children, whatever became of the spawner itself. */
  const childrenHold = (link: BdLink): boolean => {
    const spawned = below.get(link.to);
    return !!spawned?.open && !(link.children === 'any' && spawned.closed);
  };
  /** Whether a link would hold its issue back as the list shows it. Used against a "ready" only. */
  const stillHolds = (link: BdLink, target: BdIssue): boolean =>
    link.role === 'waits-for' ? childrenHold(link) || (link.alsoBlocks && !settled(target)) : !settled(target);
  const ownDoubt = (issue: BdIssue): Doubt | null => {
    let worst: Doubt | null = null;
    for (const link of issue.links) {
      if (!holds(link)) continue;
      const target = byId.get(link.to);
      const reason: BeadsUnknownReason | null = link.role === 'conditional' ? 'conditional-link'
        : isOtherProjectRef(link.to) ? 'blocker-in-other-project'
        : !target ? 'blocker-not-listed'
        : stillHolds(link, target) ? 'ready-contradicted' : null;
      if (reason && (!worst || DOUBT_ORDER.indexOf(reason) < DOUBT_ORDER.indexOf(worst.reason))) worst = { reason, issue: link.to };
    }
    return worst;
  };

  // A block reaches every open descendant, so a doubt about an ancestor is a doubt about them. Breadth first
  // from all of them at once: each descendant gets the nearest, and a circle of parents ends.
  const doubts = new Map<string, Doubt>();
  for (const issue of issues) {
    if (settled(issue)) continue;
    const doubt = ownDoubt(issue) ?? (blocked.has(issue.facts.id) ? { reason: 'ready-contradicted' as const, issue: null } : null);
    if (doubt) doubts.set(issue.facts.id, doubt);
  }
  const inherited = new Map<string, Doubt & { through: string }>();
  const queue = [...doubts].map(([from, doubt]) => ({ at: from, doubt: { ...doubt, through: from } }));
  for (let i = 0; i < queue.length; i += 1) {
    const { at, doubt } = queue[i]!;
    for (const child of children.get(at) ?? []) {
      if (settled(child) || inherited.has(child.facts.id)) continue;
      inherited.set(child.facts.id, doubt);
      queue.push({ at: child.facts.id, doubt });
    }
  }

  /**
   * What holds an issue back by its own links: those bd names in `blocked_by`, and more. bd does not name a
   * closed or pinned spawner whose children are still open, so those come from the links; and it names an
   * open spawner even when nothing waits there. That one is `idle`: kept only when nothing else explains the block.
   */
  interface OwnCauses { waits: BeadsWait[]; idle: BeadsWait[]; contradicted: string | null }
  const causes = new Map<string, OwnCauses>();
  const ownCauses = (issue: BdIssue): OwnCauses => {
    const own = issue.facts.id, held = causes.get(own);
    if (held) return held;
    const found: OwnCauses = { waits: [], idle: [], contradicted: null };
    const links = holding.get(own)!, by = blocked.get(own) ?? [], named = new Set(by), through = null;
    const spawner = (link: BdLink): BeadsWait => ({ kind: 'children', issue: link.to, children: link.children ?? 'all', through });
    for (const blocker of by) {
      const link = links.get(blocker), target = byId.get(blocker);
      if (!link) { if (!issue.parents.includes(blocker)) found.contradicted ??= blocker; }
      else if (isOtherProjectRef(blocker)) found.waits.push({ kind: 'other-project', issue: blocker, through });
      else if (link.role === 'waits-for') {
        const blocks = link.alsoBlocks && !!target && !settled(target), children = childrenHold(link);
        if (blocks) found.waits.push({ kind: 'blocker', issue: blocker, through });
        if (children) found.waits.push(spawner(link));
        if (!blocks && !children) found.idle.push(spawner(link));
      } else if (target && settled(target)) found.contradicted ??= blocker;
      else if (target?.facts.gate) {
        const { kind, expiresAt } = target.facts.gate;
        found.waits.push({ kind: 'gate', issue: blocker, gate: kind, expired: expiresAt !== null && Date.parse(expiresAt) <= now, through });
      } else found.waits.push({ kind: 'blocker', issue: blocker, through });
    }
    // Only for an issue bd does not call ready: this explains its answer and never replaces it.
    if (!ready.has(own) && !settled(issue)) for (const link of links.values()) {
      if (link.role === 'waits-for' && !named.has(link.to) && childrenHold(link)) found.waits.push(spawner(link));
    }
    causes.set(own, found);
    return found;
  };
  const heldBack = (issue: BdIssue): boolean => blocked.has(issue.facts.id) || ownCauses(issue).waits.length > 0;

  // bd names the parent when a block is inherited. Follow its own answers up to the ancestor with a cause of its own.
  const carriers = new Map<string, BdIssue | null>();
  const carrierOf = (start: BdIssue): BdIssue | null => {
    const path = new Set<string>();
    let at = start, found: BdIssue | null = null;
    for (;;) {
      const id = at.facts.id, held = carriers.get(id);
      if (held !== undefined) { found = held; break; }
      if (path.has(id)) break;
      path.add(id);
      const own = ownCauses(at);
      if (own.waits.length > 0 || own.contradicted !== null) { found = at; break; }
      const named = (blocked.get(id) ?? []).find(blocker => at.parents.includes(blocker));
      const above = (named !== undefined ? [named] : own.idle.length > 0 ? at.parents : []).map(parent => byId.get(parent)).find(parent => parent && heldBack(parent));
      if (!above) { if (own.idle.length > 0) found = at; break; }
      at = above;
    }
    for (const step of path) carriers.set(step, found);
    return found;
  };

  /** The answer for everything one carrier holds back, itself (`through` null) or what lies below it. */
  const explained = new Map<string, BeadsWait[] | BeadsReadiness>();
  const explain = (carrier: BdIssue, through: string | null): BeadsWait[] | BeadsReadiness => {
    const key = JSON.stringify([carrier.facts.id, through]), held = explained.get(key);
    if (held) return held;
    const own = ownCauses(carrier), waits = (own.waits.length > 0 ? own.waits : own.idle).map(wait => ({ ...wait, through }) as BeadsWait);
    const conditional = carrier.links.find(link => link.role === 'conditional');
    // Whether another project's work is done cannot be seen from here, so on its own it proves nothing.
    const foreign = own.waits.find(wait => wait.kind === 'other-project');
    const answer = conditional ? unknown('conditional-link', conditional.to, through)
      : own.contradicted !== null ? unknown('blocked-contradicted', own.contradicted, through)
      : foreign?.kind === 'other-project' && own.waits.every(wait => wait.kind === 'other-project') ? unknown('blocker-in-other-project', foreign.issue, through)
      : waits;
    explained.set(key, answer);
    return answer;
  };
  const blockedState = (issue: BdIssue): BeadsWait[] | BeadsReadiness => {
    const carrier = carrierOf(issue);
    if (carrier) return explain(carrier, carrier === issue ? null : carrier.facts.id);
    if (ownCauses(issue).idle.length > 0) return explain(issue, null);
    const parent = blocked.get(issue.facts.id)!.find(blocker => issue.parents.includes(blocker))!;
    const listed = byId.get(parent);
    return listed && !heldBack(listed) ? unknown('blocked-contradicted', parent) : [{ kind: 'parent', through: parent }];
  };
  const waiting = (waits: BeadsWait[]): BeadsReadiness =>
    ({ state: 'waiting', waits: waits.slice(0, BEADS_LIMITS.waitsPerIssue), waitsOmitted: Math.max(0, waits.length - BEADS_LIMITS.waitsPerIssue) });

  const stateOf = (issue: BdIssue): BeadsReadiness => {
    const { id: own, deferUntil } = issue.facts;
    if (issue.statusName === 'closed') return { state: 'closed' };
    if (issue.statusName === 'in_progress') return { state: 'in-progress' };
    if (issue.pinned || BEADS_TYPES_NOT_OFFERED.has(issue.typeName)) return { state: 'not-offered' };
    if (issue.statusName === 'deferred') {
      if (deferUntil !== null && !ahead(issue)) return unknown('wake-date-passed');
      const others = heldBack(issue) ? blockedState(issue) : [];
      return waiting([{ kind: 'deferred', until: deferUntil, through: null }, ...(Array.isArray(others) ? others : [])]);
    }
    const isReady = ready.has(own), isBlocked = heldBack(issue);
    const category = BUILT_IN_STATUSES.get(issue.statusName) ?? statuses?.get(issue.statusName);
    if (category !== undefined && category !== 'active') return isReady ? unknown('ready-contradicted') : { state: 'held', category };
    if (category === undefined && !isReady) return unknown('status-unknown');

    const conditional = issue.links.find(link => link.role === 'conditional');
    if (conditional) return unknown('conditional-link', conditional.to);
    const late = issue.parents.map(parent => byId.get(parent)).find(ahead);
    const dates: BeadsWait[] = [
      ...(ahead(issue) ? [{ kind: 'deferred' as const, until: deferUntil, through: null }] : []),
      ...(late ? [{ kind: 'deferred' as const, until: late.facts.deferUntil, through: late.facts.id }] : []),
    ];
    if (isReady) {
      if (isBlocked || dates.length > 0) return unknown('ready-contradicted');
      const doubt = doubts.get(own);
      if (doubt) return unknown(doubt.reason, doubt.issue);
      const above = inherited.get(own);
      return above ? unknown(above.reason, above.issue, above.through) : { state: 'ready' };
    }
    if (isBlocked) {
      const waits = blockedState(issue);
      return Array.isArray(waits) ? waiting([...waits, ...dates]) : waits;
    }
    if (dates.length > 0) return waiting(dates);
    return unknown(deferUntil !== null ? 'wake-date-passed' : 'unexplained');
  };
  for (const issue of issues) states.set(issue.facts.id, stateOf(issue));
  return states;
}

// ---------------------------------------------------------------------------------------------
// Requests, as the service reads them: unknown keys refused at every level
// ---------------------------------------------------------------------------------------------

function onlyKeys(value: unknown, keys: readonly string[]): Rec { need(isRec(value) && Object.keys(value).every(key => keys.includes(key))); return value; }
function directory(value: unknown): string {
  need(typeof value === 'string' && value.length > 0 && value.length <= BEADS_LIMITS.directoryChars && !value.includes('\0') && isAbsolutePathText(value));
  return value;
}
function folders(body: Rec): { directory: string; listed?: string[] } {
  return { directory: directory(body.directory), ...(body.listed === undefined ? {} : { listed: list(body.listed, BEADS_LIMITS.listedDirectories).map(directory) }) };
}
function storeId(value: unknown): BeadsStoreId { need(isBeadsStoreId(value)); return { token: value.token, projectId: value.projectId, database: value.database }; }

/** Both take the parsed JSON body; the 16 KiB request limit is the server's. */
export const parseBeadsRootsRequest = (body: unknown): BeadsResult<BeadsRootsRequest> => attempt('invalid', () => {
  const v = onlyKeys(body, ['directory', 'listed', 'closed']);
  need(v.closed === undefined || typeof v.closed === 'boolean');
  return { ...folders(v), ...(v.closed === undefined ? {} : { closed: v.closed }) };
});
export const parseBeadsGraphRequest = (body: unknown): BeadsResult<BeadsGraphRequest> => attempt('invalid', () => {
  const v = onlyKeys(body, ['directory', 'listed', 'store', 'root']);
  return { ...folders(v), store: storeId(onlyKeys(v.store, ['token', 'projectId', 'database'])), root: id(v.root) };
});

// ---------------------------------------------------------------------------------------------
// Replies, as the interface reads them (and as the service may check its own)
// ---------------------------------------------------------------------------------------------

function text(value: unknown, cap: number): BeadsText {
  need(isRec(value) && typeof value.text === 'string' && value.text.length <= cap);
  need((value.shortened === undefined || value.shortened === true) && (value.altered === undefined || value.altered === true));
  // The service cleaned it already; text that still changes was not cleaned by this contract.
  need(cleanReadingText(value.text, cap).text === value.text);
  return { text: value.text, ...(value.shortened ? { shortened: true as const } : {}), ...(value.altered ? { altered: true as const } : {}) };
}
const idOrNull = (value: unknown): string | null => value === null ? null : id(value);
const wireTimeOrNull = (value: unknown): string | null => value === null ? null : time(value);
function flag(value: unknown): boolean { need(typeof value === 'boolean'); return value; }
function count(value: unknown): number { need(isCount(value)); return value; }

function wireWait(value: unknown): BeadsWait {
  need(isRec(value));
  if (value.kind === 'parent') return { kind: 'parent', through: id(value.through) };
  const through = idOrNull(value.through);
  switch (value.kind) {
    case 'blocker': case 'other-project': return { kind: value.kind, issue: id(value.issue), through };
    case 'gate': return { kind: 'gate', issue: id(value.issue), gate: oneOf(BEADS_GATE_KINDS, value.gate), expired: flag(value.expired), through };
    case 'children': return { kind: 'children', issue: id(value.issue), children: oneOf(CHILDREN, value.children), through };
    case 'deferred': return { kind: 'deferred', until: wireTimeOrNull(value.until), through };
    default: throw new Unusable('wait');
  }
}
function wireReadiness(value: unknown): BeadsReadiness {
  need(isRec(value));
  switch (value.state) {
    case 'ready': case 'in-progress': case 'closed': case 'not-offered': return { state: value.state };
    case 'held': return { state: 'held', category: oneOf(BEADS_STATUS_CATEGORIES, value.category) };
    case 'waiting': {
      const waits = list(value.waits, BEADS_LIMITS.waitsPerIssue).map(wireWait);
      need(waits.length > 0);
      return { state: 'waiting', waits, waitsOmitted: count(value.waitsOmitted) };
    }
    case 'unknown': return { state: 'unknown', reason: oneOf(BEADS_UNKNOWN_REASONS, value.reason), issue: idOrNull(value.issue), through: idOrNull(value.through) };
    default: throw new Unusable('state');
  }
}
function wireIssue(value: unknown): BeadsIssue {
  need(isRec(value) && isCount(value.priority) && value.priority <= 99);
  const { gate } = value;
  need(gate === null || isRec(gate));
  return {
    id: id(value.id), title: text(value.title, BEADS_TEXT_CAPS.title), status: text(value.status, BEADS_TEXT_CAPS.status), type: text(value.type, BEADS_TEXT_CAPS.type),
    priority: value.priority, assignee: value.assignee === null ? null : text(value.assignee, BEADS_TEXT_CAPS.assignee),
    labels: list(value.labels, BEADS_LIMITS.labelsPerIssue).map(label => text(label, BEADS_TEXT_CAPS.label)), labelsOmitted: count(value.labelsOmitted),
    parent: idOrNull(value.parent),
    createdAt: time(value.createdAt), updatedAt: time(value.updatedAt), closedAt: wireTimeOrNull(value.closedAt), deferUntil: wireTimeOrNull(value.deferUntil),
    gate: gate && { kind: oneOf(BEADS_GATE_KINDS, gate.kind), awaits: gate.awaits === null ? null : text(gate.awaits, BEADS_TEXT_CAPS.gate), expiresAt: wireTimeOrNull(gate.expiresAt) },
    outside: flag(value.outside), readiness: wireReadiness(value.readiness),
  };
}
function wireCompleteness(value: unknown): BeadsCompleteness {
  need(isRec(value));
  const reasons = list(value.reasons, BEADS_REASONS.length).map(reason => oneOf(BEADS_REASONS, reason));
  need(new Set(reasons).size === reasons.length && flag(value.complete) === (reasons.length === 0));
  return { complete: reasons.length === 0, reasons };
}
function wireStore(value: unknown, completeness: BeadsCompleteness): BeadsStore {
  need(isRec(value));
  if (value.state === 'none') { need(completeness.complete); return { state: 'none' }; }
  if (value.state === 'refused') {
    const reason = oneOf([...BEADS_STORE_REASONS, ...BEADS_COMMAND_REASONS], value.reason);
    need(completeness.reasons.includes(reason));
    need(reason === 'version-not-tested' ? isPlainVersion(value.version) && !isBeadsRelease(value.version) : value.version === null);
    return { state: 'refused', reason, version: value.version as string | null };
  }
  need(value.state === 'ready' && isBeadsRelease(value.version));
  need(!completeness.reasons.some(reason => isOneOf(BEADS_STORE_REASONS, reason) || isOneOf(BEADS_COMMAND_REASONS, reason)));
  return { state: 'ready', id: storeId(value.id), location: oneOf(BEADS_LOCATIONS, value.location), version: value.version };
}
/** With a read that failed, a state other than unknown would be a claim the reads cannot carry. */
function readinessAgrees(issues: readonly BeadsIssue[], completeness: BeadsCompleteness): boolean {
  return !completeness.reasons.some(withdrawsReadiness) || issues.every(issue => issue.readiness.state === 'unknown');
}
function wireBody(body: string): Rec {
  need(!overBytes(body, BEADS_LIMITS.replyBytes));
  const value: unknown = JSON.parse(body);
  need(isRec(value));
  return value;
}

export const parseBeadsRootsReply = (body: string): BeadsResult<BeadsRootsReply> => attempt('invalid', () => {
  const v = wireBody(body);
  const completeness = wireCompleteness(v.completeness);
  const store = wireStore(v.store, completeness);
  const roots = list(v.roots, BEADS_LIMITS.rootsPerReply).map((row): BeadsRoot => {
    need(isRec(row));
    const root = { issue: wireIssue(row.issue), descendants: count(row.descendants), closed: count(row.closed), ready: row.ready === null ? null : count(row.ready) };
    need(!root.issue.outside && root.closed + (root.ready ?? 0) <= root.descendants && (root.ready === null) === completeness.reasons.some(withdrawsReadiness));
    return root;
  });
  const loose = v.loose === null ? null : count(v.loose);
  need(new Set(roots.map(root => root.issue.id)).size === roots.length && readinessAgrees(roots.map(root => root.issue), completeness));
  need(store.state === 'ready' ? loose !== null || (roots.length === 0 && !completeness.complete) : roots.length === 0 && loose === null);
  return { store, roots, loose, completeness };
});

function wireGraph(value: unknown, root: string): BeadsGraph {
  need(isRec(value) && value.root === root);
  const issues = list(value.issues, BEADS_LIMITS.issuesPerRoot).map(wireIssue);
  const byId = new Map(issues.map(issue => [issue.id, issue] as const));
  need(byId.size === issues.length && byId.get(root)?.outside === false);
  const links = list(value.links, BEADS_LIMITS.issuesPerStore).map((link): BeadsLink => {
    need(isRec(link));
    const role = oneOf(BEADS_LINK_ROLES, link.role), target = oneOf(BEADS_LINK_TARGETS, link.target);
    const from = id(link.from), to = id(link.to), at = byId.get(to);
    need(byId.has(from) && (role === 'waits-for') === (link.children !== null));
    // A blocker outside the root is always drawn; one that is not listed never is.
    if (target === 'inside') need(at?.outside === false);
    else if (target === 'outside') need(at ? at.outside : role === 'parent' || role === 'other');
    else need(!at && (target === 'other-project') === isOtherProjectRef(to));
    return { from, to, role, type: text(link.type, BEADS_TEXT_CAPS.linkType), children: link.children === null ? null : oneOf(CHILDREN, link.children), target };
  });
  // Two custom types may read alike once cleaned; a second arrow of one kind between two issues is a fault.
  const arrows = links.filter(link => link.role !== 'other');
  need(new Set(arrows.map(link => JSON.stringify([link.from, link.to, link.role]))).size === arrows.length);
  return { root, issues, links };
}

/** Checked against its request, so a late or foreign reply cannot pass for this one. */
export const parseBeadsGraphReply = (body: string, request: BeadsGraphRequest): BeadsResult<BeadsGraphReply> => attempt('invalid', () => {
  const v = wireBody(body);
  const completeness = wireCompleteness(v.completeness);
  const store = wireStore(v.store, completeness);
  need(store.state !== 'ready' || beadsStoreKey('', store.id) === beadsStoreKey('', request.store));
  need(isRec(v.result));
  let result: BeadsGraphResult;
  if (v.result.state === 'read') {
    const graph = wireGraph(v.result.graph, request.root);
    need(store.state === 'ready' && readinessAgrees(graph.issues, completeness) && !completeness.reasons.some(reason => isOneOf(BEADS_REPLY_REASONS, reason)));
    result = { state: 'read', graph };
  } else if (v.result.state === 'root-not-listed') {
    // An id that is missing from a list that was not whole proves nothing.
    need(store.state === 'ready' && !completeness.reasons.some(withdrawsReadiness));
    result = { state: 'root-not-listed' };
  } else {
    need(v.result.state === 'not-read' && (store.state === 'none' || !completeness.complete));
    result = { state: 'not-read' };
  }
  return { store, result, completeness };
});

/** For the service: whether a reply fits its budget. One that does not is withheld with `reply-too-large`. */
export const beadsReplyFits = (reply: BeadsRootsReply | BeadsGraphReply): boolean => jsonBytes(reply) <= BEADS_LIMITS.replyBytes;
