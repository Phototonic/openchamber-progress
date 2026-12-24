// The file route: reads OpenSpec changes straight from their files when the command route is not used.
//
// It applies the default schema only, writes nothing, and opens nothing itself: every read, listing and walk
// goes through a `ConfinedRoot` from the confined reader, whose limits and refusals (unreadable, oversized,
// not text, linked, path refused) are carried into the reading as "not read" parts, never as a failed change.
// This module imports no file-system or process module; the source scan in its test keeps it so.
//
// The task and heading parser is pure (text in, rows out) and is exported for the reading facade, which applies
// it to tasks the command route reports. The task rule is settled by parity with the pinned replies of each tested
// release; the corners the pins do not reach follow the behaviour of a real command on the same text, recorded as
// cases in this module's test.
import { createHash } from 'node:crypto';
import {
  ARCHIVE_DATE_PREFIX, OPENSPEC_LIMITS, TEXT_CAPS, archiveChangeName, capText, cleanReadingText, isChangeIdentity, isOpenSpecName, isRelativePath, stageOf,
  type Artifact, type ArtifactCounts, type ChangeIdentity, type ChangeReading, type ChangeSummary, type Completeness,
  type ChangeReadOptions, type ConfinedRoot, type DocumentEntry, type DocumentRead, type FileChangeFacts, type FileListing, type FileRoute,
  type FolderEntry, type Gap, type IncompleteReason, type ReasonCode, type TaskCounts, type TaskFile, type TaskRow,
} from '../shared/openspec.ts';

// ---------------------------------------------------------------------------------------------
// Task parsing (pure)
// ---------------------------------------------------------------------------------------------

const WHITESPACE = /\s/;
const isSpace = (ch: string | undefined): boolean => ch !== undefined && WHITESPACE.test(ch);
function skipSpace(line: string, from: number): number {
  let i = from;
  while (i < line.length && WHITESPACE.test(line[i]!)) i++;
  return i;
}
/** The text of a task stops at a carriage return and at the two Unicode line separators. */
const isTextEnd = (ch: string): boolean => ch === '\r' || ch === ' ' || ch === ' ';

interface TaskLine { checked: boolean; text: string }

// Provenance: the task-checkbox rule below follows the behaviour of OpenSpec's own task parser (MIT licence, Fission AI).
// It was written independently, as a scan, and verified against the output of the command and the pinned replies; no upstream
// text is copied.
/**
 * A task line: optional indentation, a list marker (a hyphen, asterisk or plus sign, or one to nine digits and a dot or
 * a parenthesis), optional space, a bracket pair holding at most one character that is not a space or a closing
 * bracket (any other content is not a task), then the text. The pair is refused when a `(` or `[` follows it directly,
 * so a link or reference is not a checkbox, unless the bracket holds only space (then it still is one).
 * Written as a scan, not one pattern: a long run of blanks cannot make it slow.
 */
function matchTaskLine(line: string): TaskLine | null {
  let i = skipSpace(line, 0);
  const first = line[i];
  if (first === '-' || first === '*' || first === '+') i += 1;
  else {
    let digits = 0;
    while (line[i + digits] !== undefined && line[i + digits]! >= '0' && line[i + digits]! <= '9') digits++;
    const after = line[i + digits];
    if (digits < 1 || digits > 9 || (after !== '.' && after !== ')')) return null;
    i += digits + 1;
  }
  i = skipSpace(line, i);
  if (line[i] !== '[') return null;
  i += 1;
  let mark = '';
  let end = -1;
  // Space, at most one mark character, space, a closing bracket not followed by `(` or `[`.
  let j = skipSpace(line, i);
  if (j < line.length && line[j] !== ']' && !isSpace(line[j])) { mark = line[j]!; j += 1; j = skipSpace(line, j); }
  if (line[j] === ']' && line[j + 1] !== '(' && line[j + 1] !== '[') end = j + 1;
  else {
    mark = '';
    // Space only inside the brackets always makes a checkbox, even before a link.
    const k = skipSpace(line, i);
    if (k > i && line[k] === ']') end = k + 1;
  }
  if (end < 0) return null;
  const start = skipSpace(line, end);
  let stop = start;
  while (stop < line.length && !isTextEnd(line[stop]!)) stop++;
  return { checked: mark.toLowerCase() === 'x', text: line.slice(start, stop).trim() };
}

/** A line that ends the text of the task above it: blank, heading, fence, quote, comment or declaration, a line of `=`
 * or `-` only, a thematic break, or another list item. Anything else continues the text. */
function endsTaskText(line: string): boolean {
  const t = line.trim();
  if (t === '') return true;
  if (/^#{1,6}(?:\s|$)/.test(t)) return true;
  if (t.startsWith('```') || t.startsWith('~~~') || t[0] === '>' || /^<[!?]/.test(t)) return true;
  if (/^=+$/.test(t) || /^-+$/.test(t)) return true;
  const c = t[0]!;
  if (c === '-' || c === '*' || c === '_') {
    let count = 0, only = true;
    for (const ch of t) { if (ch === c) count++; else if (!isSpace(ch)) { only = false; break; } }
    if (only && count >= 3) return true;
  }
  return /^(?:[-*+]|\d{1,9}[.)])(?:\s|$)/.test(t);
}

/** A trailing odd run of backslashes is a hard break: it is dropped when the next line is joined. */
function dropHardBreak(text: string): string {
  let n = 0;
  while (n < text.length && text[text.length - 1 - n] === '\\') n++;
  return n % 2 === 1 ? text.slice(0, -1).trimEnd() : text;
}

export interface TaskItem { checked: boolean; text: string; /** 1-based line of the checkbox. */ line: number }

/** Every checkbox item of a text, in order, including those whose text is empty. Lines are split on `\n` only. */
export function parseTaskItems(text: string): TaskItem[] {
  const items: TaskItem[] = [];
  let current: TaskItem | undefined;
  // The fragments of the open item, joined once when the item ends so that long continuations stay linear.
  let fragments: string[] = [];
  const close = (): void => {
    if (current) current.text = fragments.join(' ');
    current = undefined;
  };
  const lines = text.split('\n');
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index]!;
    const match = matchTaskLine(line);
    if (match) {
      close();
      current = { checked: match.checked, text: match.text, line: index + 1 };
      fragments = [match.text];
      items.push(current);
    } else if (current && !endsTaskText(line)) {
      const head = dropHardBreak(fragments[fragments.length - 1]!);
      if (head) fragments[fragments.length - 1] = head;
      else fragments.pop();
      fragments.push(line.trim());
    } else close();
  }
  close();
  return items;
}

export interface TaskFileParse {
  /** The listed tasks: those with text, numbered from `firstNumber`, at most as many as one change may carry. */
  tasks: TaskRow[];
  /** Every checkbox of the text, empty ones included: the counts. Never the length of `tasks`. */
  total: number; checked: number;
  /** False when more tasks than the limit were found and the rest is not listed. */
  complete: boolean;
}

/** Parse the text of one task file. `file` is the path below the change folder, and `firstNumber` continues the numbering of earlier files. */
export function parseTaskFile(text: string, file: string, firstNumber = 1): TaskFileParse {
  if (!Number.isSafeInteger(firstNumber) || firstNumber < 1) throw new RangeError('firstNumber');
  const items = parseTaskItems(text);
  const listed = items.filter(item => item.text !== '');
  const room = Math.max(0, OPENSPEC_LIMITS.tasksPerChange - (firstNumber - 1));
  const kept = listed.slice(0, room);
  const headings = headingsAt(text, kept.map(item => item.line));
  const tasks = kept.map((item, index): TaskRow => {
    const text = cleanReadingText(item.text, TEXT_CAPS.taskText);
    return {
      number: firstNumber + index, text: text.text, textTruncated: text.truncated, checked: item.checked, file, line: item.line,
      heading: headings[index] ?? null, ...(text.altered ? { lossy: true } : {}),
    };
  });
  return { tasks, total: items.length, checked: items.filter(item => item.checked).length, complete: kept.length === listed.length };
}

/** The tasks of a text for the reading facade; see `parseTaskFile` for the counts. */
export function parseTasks(text: string, file: string, firstNumber = 1): { tasks: TaskRow[]; complete: boolean } {
  const { tasks, complete } = parseTaskFile(text, file, firstNumber);
  return { tasks, complete };
}

/** Heading text: closing marks removed, control, format and line-separator characters turned to spaces, white space collapsed, capped. */
function headingText(raw: string): string | null {
  let content = raw.trim();
  let end = content.length;
  while (end > 0 && content[end - 1] === '#') end--;
  if (end === 0) content = '';
  else if (end < content.length && (content[end - 1] === ' ' || content[end - 1] === '\t')) content = content.slice(0, end).trimEnd();
  const cleaned = content.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, ' ').replace(/\s+/g, ' ').trim();
  return cleaned === '' ? null : capText(cleaned, TEXT_CAPS.heading).text;
}

/**
 * The nearest heading above each 1-based line, or null. A heading is a line of one to six `#` marks, indented by at most
 * three spaces, followed by a space, a tab or the end of the line, outside a fenced block; a heading without text is
 * ignored. A task inside a fence is still a task, but a `#` line inside a fence is code, not a heading.
 */
export function headingsAt(text: string, lines: readonly number[]): (string | null)[] {
  const all = text.split('\n');
  const before: (string | null)[] = new Array(all.length + 1).fill(null);
  let current: string | null = null;
  let fence: { char: string; length: number } | null = null;
  for (let n = 1; n <= all.length; n++) {
    before[n] = current;
    const line = all[n - 1]!.endsWith('\r') ? all[n - 1]!.slice(0, -1) : all[n - 1]!;
    let indent = 0;
    while (indent < line.length && line[indent] === ' ') indent++;
    if (indent > 3) continue;
    const rest = line.slice(indent);
    const mark = rest[0];
    if (mark === '`' || mark === '~') {
      let run = 0;
      while (rest[run] === mark) run++;
      if (run >= 3) {
        const info = rest.slice(run);
        if (fence === null) { if (mark === '~' || !info.includes('`')) fence = { char: mark, length: run }; }
        else if (fence.char === mark && run >= fence.length && info.trim() === '') fence = null;
        continue;
      }
    }
    if (fence !== null || mark !== '#') continue;
    let hashes = 0;
    while (rest[hashes] === '#') hashes++;
    if (hashes > 6) continue;
    const next = rest[hashes];
    if (next !== undefined && next !== ' ' && next !== '\t') continue;
    const heading = headingText(rest.slice(hashes));
    if (heading !== null) current = heading;
  }
  return lines.map(n => (Number.isInteger(n) && n >= 1 && n <= all.length ? before[n]! : null));
}

// ---------------------------------------------------------------------------------------------
// The two facts read from YAML without a parser
// ---------------------------------------------------------------------------------------------

const DEFAULT_SCHEMA = 'spec-driven';
type KeyValue = { value: string; quoted: boolean } | 'unrecognised';

const KEY_LINE = /^([A-Za-z0-9_][A-Za-z0-9_.-]*):(?:[ \t]+([^\n]*))?$/;
const BARE_VALUE = /^([A-Za-z0-9._-]+)(?:[ \t]+#[^\n]*)?$/;
const QUOTED_VALUE = /^(["'])([A-Za-z0-9._-]+)\1(?:[ \t]+#[^\n]*)?$/;

/**
 * Reads the wanted top-level keys by exact line form only: `key: value` with a bare or quoted word, an optional trailing
 * comment, nothing indented. A wanted key written any other way or written twice is `unrecognised`; so is every wanted key
 * when any top-level line is not a plain key, a comment, a sequence item or a leading `---`, or when the first content
 * line is indented (the whole mapping may then be indented): nothing is guessed from such a file.
 */
function scanTopLevelKeys(text: string, wanted: readonly string[]): Map<string, KeyValue> {
  const keys = new Map<string, KeyValue>();
  let structured = true;
  let significant = 0;
  // A real top-level entry has been seen: the document marker does not count.
  let entry = false;
  // The wanted key whose value may go on over the following indented lines (YAML folds them into one value).
  let open: string | null = null;
  for (const raw of text.split('\n')) {
    const line = raw.endsWith('\r') ? raw.slice(0, -1) : raw;
    if (line.trim() === '' || line[0] === '#') continue;
    if (line[0] === ' ' || line[0] === '\t') {
      // An indented line before any plain top-level line: the mapping itself may be indented, so its keys are not seen.
      if (!entry && !line.trim().startsWith('#')) structured = false;
      // A continuation line: the value is more than the first line shows, so it is not one this reading understands.
      if (open !== null && !line.trim().startsWith('#')) keys.set(open, 'unrecognised');
      continue;
    }
    open = null;
    significant++;
    if (line === '---' || (line.startsWith('--- ') && line.slice(4).trim() === '')) { if (significant !== 1) structured = false; continue; }
    entry = true;
    if (line.startsWith('- ') || line === '-') continue;
    const match = KEY_LINE.exec(line);
    if (!match) { structured = false; continue; }
    const key = match[1]!;
    if (!wanted.includes(key)) continue;
    if (keys.has(key)) { keys.set(key, 'unrecognised'); continue; }
    const rest = (match[2] ?? '').trim();
    const bare = BARE_VALUE.exec(rest);
    const quoted = bare ? null : QUOTED_VALUE.exec(rest);
    keys.set(key, bare ? { value: bare[1]!, quoted: false } : quoted ? { value: quoted[2]!, quoted: true } : 'unrecognised');
    open = key;
  }
  if (!structured) for (const key of wanted) keys.set(key, 'unrecognised');
  return keys;
}

// ---------------------------------------------------------------------------------------------
// Schema resolution
// ---------------------------------------------------------------------------------------------

interface RootSchemaFacts {
  config: { state: 'none' } | { state: 'named'; name: string } | { state: 'unresolved'; reason: IncompleteReason; file: string };
  override: { state: 'none' } | { state: 'present' } | { state: 'unresolved'; reason: IncompleteReason };
}

/** The worktree-wide facts: the configuration's schema name and whether a project folder overrides the default's name. */
async function loadRootSchemaFacts(root: ConfinedRoot): Promise<RootSchemaFacts> {
  let config: RootSchemaFacts['config'] = { state: 'none' };
  let found = false;
  for (const file of ['config.yaml', 'config.yml']) {
    const read = await root.read(file);
    if (read.state === 'missing') continue;
    found = true;
    if (read.state === 'not-read') config = { state: 'unresolved', reason: read.reason, file };
    else {
      const schema = scanTopLevelKeys(read.text, ['schema']).get('schema');
      config = schema === undefined ? { state: 'none' }
        : schema === 'unrecognised' ? { state: 'unresolved', reason: 'schema-unresolved', file }
        : { state: 'named', name: schema.value };
    }
    break;
  }
  if (!found) {
    // No exact configuration file: one that differs only by case would be read on a case-insensitive file system.
    const top = await root.list('');
    if (top.state === 'listed') {
      const variant = caseVariantOf(top.entries.map(e => e.name), 'config.yaml') ?? caseVariantOf(top.entries.map(e => e.name), 'config.yml');
      if (variant !== undefined) config = { state: 'unresolved', reason: 'schema-unresolved', file: variant };
    }
  }
  let override: RootSchemaFacts['override'] = { state: 'none' };
  const schemas = await root.list('schemas');
  if (schemas.state === 'not-read') override = { state: 'unresolved', reason: schemas.reason };
  else if (schemas.state === 'listed') {
    const named = schemas.entries.some(entry => entry.name === DEFAULT_SCHEMA && (entry.kind === 'directory' || entry.kind === 'link'));
    const variant = schemas.entries.some(entry => entry.name !== DEFAULT_SCHEMA && entry.name.toLowerCase() === DEFAULT_SCHEMA && (entry.kind === 'directory' || entry.kind === 'link'));
    override = named ? { state: 'present' }
      : variant ? { state: 'unresolved', reason: 'schema-unresolved' }
      : schemas.complete ? { state: 'none' } : { state: 'unresolved', reason: 'bound-reached' };
  }
  return { config, override };
}

type SchemaResolution =
  | { kind: 'default'; skipSpecs: boolean }
  | { kind: 'other'; name: string | null; reason: IncompleteReason; file?: string };

/**
 * Metadata and configuration must both be readable and name the default schema (or name none); a change's metadata must
 * name a schema, as the command requires, and its skip marker must be exactly `true` or `false`. A project folder named
 * like the default schema overrides it. Anything else is not the default: the artifacts and the stage are unknown.
 */
async function resolveSchema(root: ConfinedRoot, folder: string, facts: RootSchemaFacts, names: readonly string[]): Promise<SchemaResolution> {
  const metaFile = `${folder}/.openspec.yaml`;
  const meta = await root.read(metaFile);
  if (meta.state === 'missing') {
    const variant = caseVariantOf(names, '.openspec.yaml');
    if (variant !== undefined) return { kind: 'other', name: null, reason: 'schema-unresolved', file: `${folder}/${variant}` };
  }
  let skipSpecs = false;
  let metaName: string | null = null;
  if (meta.state === 'not-read') return { kind: 'other', name: null, reason: meta.reason, file: metaFile };
  if (meta.state === 'read') {
    const keys = scanTopLevelKeys(meta.text, ['schema', 'skip_specs']);
    const schema = keys.get('schema');
    if (schema === undefined || schema === 'unrecognised') return { kind: 'other', name: null, reason: 'schema-unresolved', file: metaFile };
    metaName = schema.value;
    const skip = keys.get('skip_specs');
    if (skip === 'unrecognised' || (skip !== undefined && (skip.quoted || (skip.value !== 'true' && skip.value !== 'false')))) {
      return { kind: 'other', name: capText(metaName, TEXT_CAPS.schemaName).text, reason: 'schema-unresolved', file: metaFile };
    }
    skipSpecs = skip?.value === 'true';
  }
  if (facts.config.state === 'unresolved') return { kind: 'other', name: null, reason: facts.config.reason, file: facts.config.file };
  const named = [metaName, facts.config.state === 'named' ? facts.config.name : null].filter((n): n is string => n !== null);
  const other = named.find(n => n !== DEFAULT_SCHEMA);
  if (other !== undefined) return { kind: 'other', name: capText(other, TEXT_CAPS.schemaName).text, reason: 'schema-not-default' };
  if (facts.override.state === 'present') return { kind: 'other', name: DEFAULT_SCHEMA, reason: 'schema-not-default', file: `schemas/${DEFAULT_SCHEMA}` };
  if (facts.override.state === 'unresolved') return { kind: 'other', name: DEFAULT_SCHEMA, reason: facts.override.reason, file: 'schemas' };
  return { kind: 'default', skipSpecs };
}

// ---------------------------------------------------------------------------------------------
// Reading one change
// ---------------------------------------------------------------------------------------------

const ARTIFACTS: readonly { id: string; requires: readonly string[] }[] = [
  { id: 'proposal', requires: [] },
  { id: 'specs', requires: ['proposal'] },
  { id: 'design', requires: ['proposal'] },
  { id: 'tasks', requires: ['specs', 'design'] },
];
const APPLY_REQUIRES = ['tasks'] as const;
const TASK_FILE = 'tasks.md';

const gapOf = (reason: ReasonCode, file: string): Gap => (isRelativePath(file) ? { reason, file } : { reason });

function completenessOf(gaps: readonly Gap[], extra: readonly ReasonCode[] = []): Completeness {
  const reasons = [...new Set([...gaps.map(g => g.reason), ...extra])];
  return { complete: reasons.length === 0, reasons };
}

const folderOf = (identity: ChangeIdentity): string => (identity.archive === null ? `changes/${identity.name}` : `changes/archive/${identity.archive}`);

/** An id that names a document of one change; resolved only by looking it up in that change's own fresh listing. */
function documentId(folder: string, path: string): string {
  return `d${createHash('sha256').update(`${folder}\0${path}`).digest('base64url').slice(0, 22)}`;
}
const DOCUMENT_ID = /^d[A-Za-z0-9_-]{22}$/;

/** `variant`: no entry has the exact name but one differs only by case, which a case-insensitive file system would match. */
type Presence = 'file' | 'absent' | 'linked' | 'variant';

/** The entry whose name equals `name` ignoring case but not exactly, if any. */
function caseVariantOf(names: Iterable<string>, name: string): string | undefined {
  const lower = name.toLowerCase();
  for (const candidate of names) if (candidate !== name && candidate.toLowerCase() === lower) return candidate;
  return undefined;
}

interface ChangeLayout {
  entries: Map<string, FolderEntry['kind']>;
  /** False when the folder listing left entries out: an absent name may then be present. */
  complete: boolean;
  specs: { files: string[]; blocked: { reason: IncompleteReason; path: string }[]; complete: boolean; linked: boolean; variant: string | null };
}

const isSpecMarkdown = (relative: string): boolean => {
  const parts = relative.split('/');
  return parts.every(part => !part.startsWith('.')) && parts[parts.length - 1]!.endsWith('.md');
};

async function readLayout(root: ConfinedRoot, folder: string, top: { entries: FolderEntry[]; complete: boolean }): Promise<ChangeLayout> {
  const entries = new Map(top.entries.map(e => [e.name, e.kind] as const));
  const specs: ChangeLayout['specs'] = { files: [], blocked: [], complete: true, linked: false, variant: null };
  const kind = entries.get('specs');
  if (kind === undefined) specs.variant = caseVariantOf(entries.keys(), 'specs') ?? null;
  if (kind === 'link') specs.linked = true;
  // A file or device where the folder belongs: the command fails on it, so what the artifact is cannot be said.
  else if (kind === 'file' || kind === 'other') specs.blocked.push({ reason: 'file-unreadable', path: `${folder}/specs` });
  else if (kind === 'directory') {
    const walk = await root.walk(`${folder}/specs`);
    const prefix = `${folder}/specs/`;
    for (const file of walk.files) if (file.startsWith(prefix) && isSpecMarkdown(file.slice(prefix.length))) specs.files.push(file.slice(folder.length + 1));
    for (const skip of walk.skipped) {
      const inside = skip.path.startsWith(prefix) ? skip.path.slice(prefix.length) : '';
      // A name with a dot segment is never matched by the schema's pattern; anything else might be.
      if (inside === '' || !inside.split('/').some(part => part.startsWith('.'))) specs.blocked.push({ reason: skip.reason, path: skip.path });
    }
    specs.complete = walk.complete;
  }
  return { entries, complete: top.complete, specs };
}

function presenceOf(layout: ChangeLayout, name: string): Presence {
  const kind = layout.entries.get(name);
  if (kind === undefined && caseVariantOf(layout.entries.keys(), name) !== undefined) return 'variant';
  return kind === 'file' ? 'file' : kind === 'link' ? 'linked' : 'absent';
}

function capabilityOf(path: string): string | null {
  const parts = path.split('/').slice(1, -1);
  return parts.length === 0 ? null : parts.join('/');
}

interface ChangeContext { root: ConfinedRoot; facts: Promise<RootSchemaFacts> | null }
const rootFacts = (ctx: ChangeContext): Promise<RootSchemaFacts> => (ctx.facts ??= loadRootSchemaFacts(ctx.root));

function emptyReading(identity: ChangeIdentity, gaps: Gap[], stage: ChangeReading['stage']): ChangeReading {
  return {
    identity, nameValid: isOpenSpecName(identity.name), stage, gaps,
    taskCounts: { tracking: 'unknown', checked: 0, total: null, exact: false },
    schema: { name: null, resolved: false }, artifacts: null, artifactCounts: null, applyRequires: [], applyMissing: [],
    taskFiles: [], tasks: [], documents: [],
  };
}

async function readChangeFacts(ctx: ChangeContext, identity: ChangeIdentity, options: ChangeReadOptions = {}): Promise<FileChangeFacts | null> {
  if (!isChangeIdentity(identity)) return null;
  const archived = identity.archive !== null;
  // `archive` is the folder that holds archived changes, never a change.
  if (!archived && identity.name === 'archive') return null;
  const { root } = ctx;
  const folder = folderOf(identity);
  const top = await root.list(folder);
  if (top.state === 'missing') return null;
  if (top.state === 'not-read') {
    const gaps = [gapOf(top.reason, folder)];
    return { reading: emptyReading(identity, gaps, archived ? 'archived' : 'unknown'), completeness: completenessOf(gaps) };
  }
  const gaps: Gap[] = [];
  const note = (reason: ReasonCode, file?: string): void => {
    const gap: Gap = file === undefined ? { reason } : gapOf(reason, file);
    if (!gaps.some(g => g.reason === gap.reason && g.file === gap.file)) gaps.push(gap);
  };
  const extra: ReasonCode[] = [];
  const layout = await readLayout(root, folder, top);
  const schema = await resolveSchema(root, folder, await rootFacts(ctx), top.entries.map(e => e.name));
  const isDefault = schema.kind === 'default';
  if (schema.kind === 'other') note(schema.reason, schema.file);

  // Documents under the default names, listed whatever the schema.
  const documents: DocumentEntry[] = [];
  const addDocument = (path: string, kind: DocumentEntry['kind'], capability: string | null, state: DocumentEntry['state'], reason?: IncompleteReason, artifact: string | null = null): void => {
    if (documents.length >= OPENSPEC_LIMITS.filesPerChange) { if (!extra.includes('bound-reached')) extra.push('bound-reached'); return; }
    const entry: DocumentEntry = { id: documentId(folder, path), path, kind, capability, artifact, state };
    if (reason !== undefined) entry.reason = reason;
    documents.push(entry);
  };
  // A listing that left entries out cannot show a name to be absent: the fixed path is looked at directly.
  const resolved = new Set<string>();
  const presenceFor = async (name: string): Promise<Presence> => {
    const presence = presenceOf(layout, name);
    if (presence !== 'absent' || layout.complete) return presence;
    const direct = await root.read(`${folder}/${name}`);
    if (direct.state === 'missing') { resolved.add(name); return 'absent'; }
    if (direct.state === 'not-read' && direct.reason === 'file-linked') return 'linked';
    return 'file';
  };
  const presences = { proposal: await presenceFor('proposal.md'), design: await presenceFor('design.md'), tasks: await presenceFor(TASK_FILE) };
  const single = (path: string, kind: 'proposal' | 'design', presence: Presence): Presence => {
    if (presence === 'file') addDocument(path, kind, null, 'listed');
    else if (presence === 'linked') { addDocument(path, kind, null, 'not-read', 'file-linked'); note('file-linked', `${folder}/${path}`); }
    return presence;
  };
  // A name that differs only by case may or may not be the file on this file system: what it is cannot be said.
  for (const [name, presence] of [['proposal.md', presences.proposal], ['design.md', presences.design], [TASK_FILE, presences.tasks]] as const) {
    const variant = presence === 'variant' ? caseVariantOf(layout.entries.keys(), name) : undefined;
    if (variant !== undefined) note('schema-unresolved', `${folder}/${variant}`);
  }
  if (layout.specs.variant !== null) note('schema-unresolved', `${folder}/${layout.specs.variant}`);
  // The default layout is `proposal.md`, `design.md`, `tasks.md` and `specs/`. A file beside them is an output of some schema this route
  // cannot see (a user-level one, say): the reading says it cannot place it, and never claims to be complete beside it.
  if (isDefault) {
    for (const entry of top.entries) {
      // A link is not followed and shows nothing, as everywhere else in the reading.
      if (entry.kind !== 'file' && entry.kind !== 'directory') continue;
      if (entry.name.startsWith('.') || ['proposal.md', 'design.md', TASK_FILE, 'specs'].includes(entry.name)) continue;
      note('schema-unresolved', `${folder}/${entry.name}`);
    }
  }
  const proposal = single('proposal.md', 'proposal', presences.proposal);
  // The design and task entries are kept a place of their own, so that many specs never push them off the list.
  const reserved = (presences.design === 'file' || presences.design === 'linked' ? 1 : 0)
    + (schema.kind === 'default' || presences.tasks === 'file' || presences.tasks === 'linked' ? 1 : 0);
  const addSpec = (path: string, capability: string | null, state: DocumentEntry['state'], reason?: IncompleteReason): void => {
    if (documents.length >= OPENSPEC_LIMITS.filesPerChange - reserved) { if (!extra.includes('bound-reached')) extra.push('bound-reached'); return; }
    addDocument(path, 'spec', capability, state, reason);
  };
  for (const path of layout.specs.files) addSpec(path, capabilityOf(path), 'listed');
  for (const blocked of layout.specs.blocked) {
    const path = blocked.path.slice(folder.length + 1);
    if (blocked.reason !== 'bound-reached' && path.startsWith('specs/') && isSpecMarkdown(path.slice('specs/'.length))) addSpec(path, capabilityOf(path), 'not-read', blocked.reason);
    note(blocked.reason, blocked.path);
  }
  if (layout.specs.linked) { addSpec('specs', null, 'not-read', 'file-linked'); note('file-linked', `${folder}/specs`); }
  if (!layout.specs.complete) note('bound-reached');
  if (!layout.complete) note('bound-reached');
  const design = single('design.md', 'design', presences.design);
  const tasksPresence = presences.tasks;

  // The tracked task file. Only the default schema tracks one that is known.
  let taskCounts: TaskCounts = { tracking: 'unknown', checked: 0, total: null, exact: false };
  const taskFiles: TaskFile[] = [];
  let tasks: TaskRow[] = [];
  const notWritten = (): void => {
    taskFiles.push({ file: TASK_FILE, state: 'not-written' });
    taskCounts = { tracking: 'not-written', checked: 0, total: null, exact: true };
  };
  const unread = (reason: IncompleteReason): void => {
    taskFiles.push({ file: TASK_FILE, state: 'not-read', reason });
    taskCounts = { tracking: 'tracked', checked: 0, total: null, exact: false };
  };
  if (tasksPresence === 'variant') {
    // Neither read nor called not written: the counts stay unknown.
  } else if (tasksPresence === 'linked') {
    addDocument(TASK_FILE, 'tasks', null, 'not-read', 'file-linked');
    if (isDefault) unread('file-linked');
    note('file-linked', `${folder}/${TASK_FILE}`);
  } else if (!isDefault) {
    if (tasksPresence === 'file') addDocument(TASK_FILE, 'tasks', null, 'listed');
  } else if (tasksPresence === 'file') {
    const read = await root.read(`${folder}/${TASK_FILE}`);
    if (read.state === 'read') {
      addDocument(TASK_FILE, 'tasks', null, 'listed');
      const parsed = parseTaskFile(read.text, TASK_FILE);
      tasks = parsed.tasks;
      taskFiles.push({ file: TASK_FILE, state: 'read' });
      taskCounts = { tracking: 'tracked', checked: parsed.checked, total: parsed.total, exact: true };
      if (!parsed.complete) extra.push('bound-reached');
    } else if (read.state === 'not-read') {
      addDocument(TASK_FILE, 'tasks', null, 'not-read', read.reason);
      unread(read.reason);
      note(read.reason, `${folder}/${TASK_FILE}`);
    } else {
      // Listed, then gone: the file changed during the read, so nothing is claimed about it.
      addDocument(TASK_FILE, 'tasks', null, 'not-read', 'file-unreadable');
      unread('file-unreadable');
      note('file-unreadable', `${folder}/${TASK_FILE}`);
    }
  } else {
    addDocument(TASK_FILE, 'tasks', null, 'not-written');
    notWritten();
  }

  // Files the default layout does not name, only where the command has told the reading that the schema is not the default's.
  // They are walked inside the change folder through the confined reader, within its bounds; `specs/` is the walk above, and a
  // name with a dot segment is never an artifact output.
  if (options.otherFiles === true) {
    const walk = await root.walk(folder);
    const defaults = new Set(['proposal.md', 'design.md', TASK_FILE]);
    const prefix = `${folder}/`;
    const inside = (file: string): string | null => {
      if (!file.startsWith(prefix)) return null;
      const relative = file.slice(prefix.length);
      const parts = relative.split('/');
      if (parts.some(part => part.startsWith('.')) || defaults.has(relative) || parts[0] === 'specs') return null;
      return relative;
    };
    for (const file of [...walk.files].sort(byCodeUnit)) {
      const relative = inside(file);
      if (relative !== null) addDocument(relative, 'artifact', null, 'listed');
    }
    for (const skip of walk.skipped) {
      const relative = inside(skip.path);
      if (relative === null) continue;
      // A linked or unreadable file is a document that could not be read; a folder or a path the walk could not address is only a gap.
      if (skip.reason === 'file-linked' || skip.reason === 'file-unreadable' || skip.reason === 'file-oversized' || skip.reason === 'file-not-text') addDocument(relative, 'artifact', null, 'not-read', skip.reason);
      note(skip.reason, skip.path);
    }
    if (!walk.complete) note('bound-reached');
    // An artifact the command reports without a file is a document not written yet, unless a file of that name is there after all.
    for (const wanted of options.unwritten ?? []) {
      if (!isRelativePath(wanted.path) || documents.some(doc => doc.path === wanted.path)) continue;
      addDocument(wanted.path, 'artifact', null, 'not-written', undefined, wanted.artifact);
    }
  }

  // Artifacts: only for the default schema and only when every output could be looked at.
  let artifacts: Artifact[] | null = null;
  let artifactCounts: ArtifactCounts | null = null;
  let applyMissing: string[] = [];
  let artifactsKnown = false;
  if (isDefault) {
    let undecided = false;
    // An absent name proves nothing when the folder listing left entries out.
    const exists = (presence: Presence, name: string): boolean | null => {
      if (presence === 'file') return true;
      if (presence === 'linked' || presence === 'variant') return null;
      if (!layout.complete && !resolved.has(name)) { undecided = true; return null; }
      return false;
    };
    const specsFound = layout.specs.files.length > 0;
    const specsKind = layout.entries.get('specs');
    let specs: boolean | null;
    if (specsFound) specs = true;
    else if (layout.specs.linked || layout.specs.blocked.length > 0 || !layout.specs.complete || layout.specs.variant !== null) specs = null;
    else if (specsKind === undefined && !layout.complete) { undecided = true; specs = null; }
    else specs = false;
    const outputs: Record<string, boolean | null> = { proposal: exists(proposal, 'proposal.md'), specs, design: exists(design, 'design.md'), tasks: exists(tasksPresence, TASK_FILE) };
    if (undecided) note('bound-reached');
    artifactsKnown = Object.values(outputs).every(v => v !== null);
    if (artifactsKnown) {
      const skipped = new Set<string>();
      if (schema.kind === 'default' && schema.skipSpecs && outputs.specs === false) skipped.add('specs');
      const satisfied = (id: string): boolean => outputs[id] === true || skipped.has(id);
      artifacts = ARTIFACTS.map((a): Artifact => {
        const missing = a.requires.filter(r => !satisfied(r));
        const status = skipped.has(a.id) ? 'skipped' : outputs[a.id] === true ? 'done' : missing.length === 0 ? 'ready' : 'blocked';
        return { id: a.id, requires: [...a.requires], status, missing: status === 'blocked' ? missing : [] };
      });
      const skippedCount = artifacts.filter(a => a.status === 'skipped').length;
      artifactCounts = { done: artifacts.filter(a => a.status === 'done').length, total: artifacts.length - skippedCount, skipped: skippedCount, exact: true };
      applyMissing = APPLY_REQUIRES.filter(id => !satisfied(id));
    }
  }

  const tasksKnown = isDefault && (taskCounts.tracking === 'not-written' || (taskCounts.tracking === 'tracked' && taskCounts.exact));
  const stage = stageOf({
    archived, known: artifactsKnown && tasksKnown, requiredArtifactMissing: applyMissing.length > 0,
    tasksTotal: taskCounts.total ?? 0, tasksChecked: taskCounts.checked,
  });
  const reading: ChangeReading = {
    identity, nameValid: isOpenSpecName(identity.name), stage, gaps,
    taskCounts,
    schema: isDefault ? { name: DEFAULT_SCHEMA, resolved: true } : { name: schema.kind === 'other' ? schema.name : null, resolved: false },
    artifacts, artifactCounts,
    applyRequires: isDefault ? [...APPLY_REQUIRES] : [], applyMissing,
    taskFiles, tasks, documents,
  };
  return { reading, completeness: completenessOf(gaps, extra) };
}

// ---------------------------------------------------------------------------------------------
// Listing
// ---------------------------------------------------------------------------------------------

// The longest accepted name is `entryNameChars` UTF-16 units of up to 3 UTF-8 bytes each, then base64url without padding.
const CURSOR_NAME_MAX = Math.ceil((OPENSPEC_LIMITS.entryNameChars * 3 * 4) / 3);
const ARCHIVE_CURSOR = new RegExp(`^a:([A-Za-z0-9_-]{1,${CURSOR_NAME_MAX}})$`);
const ACTIVE_CURSOR = new RegExp(`^c:(\\d{1,11})~(\\d{0,10})~([A-Za-z0-9_-]{1,${CURSOR_NAME_MAX}})$`);
/** The longest continuation of a listing: `c:`, the two times with their separators, and a longest name. */
export const LIST_CURSOR_MAX = 2 + 11 + 1 + 10 + 1 + CURSOR_NAME_MAX;

const encodeName = (name: string): string => Buffer.from(name, 'utf8').toString('base64url');
function decodeName(encoded: string): string | null {
  const name = Buffer.from(encoded, 'base64url').toString('utf8');
  return encodeName(name) === encoded && name.length > 0 && name.length <= OPENSPEC_LIMITS.entryNameChars ? name : null;
}

/**
 * Where a page of active changes ended. `since` (seconds) is when the first page was read, less a margin for coarse file times;
 * `minute` is the time the last row was sorted by, or null once the rows changed since then are being gone through by name.
 */
export interface ActivePlace { since: number; minute: number | null; name: string }
const activeCursor = (place: ActivePlace): string => `c:${place.since}~${place.minute ?? ''}~${encodeName(place.name)}`;
/** The place an active continuation names, or null when the text is not exactly one the listing gives. */
export function activePlaceOf(cursor: string): ActivePlace | null {
  const match = ACTIVE_CURSOR.exec(cursor);
  const name = match ? decodeName(match[3]!) : null;
  if (!match || name === null) return null;
  const place: ActivePlace = { since: Number(match[1]), minute: match[2] === '' ? null : Number(match[2]), name };
  return activeCursor(place) === cursor ? place : null;
}
const archiveCursor = (entry: string): string => `a:${encodeName(entry)}`;
function archiveEntryOf(cursor: string): string | null {
  const match = ARCHIVE_CURSOR.exec(cursor);
  return match ? decodeName(match[1]!) : null;
}
/** Whether a text can be a continuation of a listing, so the facade may refuse anything else as invalid. */
export const isListCursor = (value: unknown): value is string => typeof value === 'string' && (activePlaceOf(value) !== null || archiveEntryOf(value) !== null);

const byCodeUnit = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

const archiveDate = (entry: string): string => ARCHIVE_DATE_PREFIX.exec(entry)?.[0] ?? '';
/** Archived changes: the newest archive date first, the name within a date; an entry without a date is last. */
export const byArchiveDate = (a: string, b: string): number => byCodeUnit(archiveDate(b), archiveDate(a)) || byCodeUnit(a, b);

/** File times can be up to this much older than the moment of the write (coarse clocks, two-second file systems). */
const TIME_MARGIN_S = 2;
/** Folders whose times are looked up together. */
const TIMES_AT_ONCE = 16;
/** Files that show work on a change, looked at even in a folder too full to be listed whole. */
const WORK_FILES = ['tasks.md', 'proposal.md', 'design.md'];
/** Folders below `specs/` that are looked at for one change. */
const SPEC_FOLDERS = 20;
/** When a change was last worked on: its folder and the files in it, then `specs/` and the folders directly in that. */
async function workedOn(root: ConfinedRoot, name: string): Promise<number | null> {
  const folder = `changes/${name}`, newest = await root.modifiedAt(folder, WORK_FILES);
  if (newest === null) return null;
  const specs = await root.list(`${folder}/specs`, OPENSPEC_LIMITS.workedOnEntries);
  if (specs.state !== 'listed') return newest;
  const inside = specs.entries.filter(entry => entry.kind === 'directory').map(entry => entry.name).sort(byCodeUnit).slice(0, SPEC_FOLDERS);
  let time = Math.max(newest, await root.modifiedAt(`${folder}/specs`) ?? 0);
  for (const spec of inside) time = Math.max(time, await root.modifiedAt(`${folder}/specs/${spec}`, ['spec.md']) ?? 0);
  return time;
}

export interface ActivePage { rows: { name: string; /** The continuation that goes on after this row. */ after: string }[]; more: boolean }
/**
 * One page of the active changes `names`, the one last worked on first. Times are compared by the minute, so that the changes of a fresh
 * clone or worktree keep their name order; a change whose time cannot be told is last. The order can move between two pages. A change
 * edited after the first page was read is therefore taken out of the later pages and shown after all others, by name: it may be shown
 * twice, and none is passed over. `before` runs ahead of each group of lookups and may throw to stop them.
 */
export async function recentPage(root: ConfinedRoot, names: readonly string[], after: ActivePlace | null, before: () => void = () => undefined): Promise<ActivePage> {
  const now = Math.floor(Date.now() / 1000);
  const since = after?.since ?? now - TIME_MARGIN_S;
  const main: { name: string; minute: number }[] = [];
  const changed: string[] = [];
  for (let at = 0; at < names.length; at += TIMES_AT_ONCE) {
    before();
    const together = names.slice(at, at + TIMES_AT_ONCE);
    const times = await Promise.all(together.map(name => workedOn(root, name)));
    for (const [index, name] of together.entries()) {
      const seconds = Math.max(0, Math.floor((times[index] ?? 0) / 1000));
      if (after !== null && seconds >= since) changed.push(name);
      // A time in the future is not one of work done: it counts as now.
      else main.push({ name, minute: Math.floor(Math.min(seconds, now) / 60) });
    }
  }
  const order = (a: { name: string; minute: number }, b: { name: string; minute: number }): number => b.minute - a.minute || byCodeUnit(a.name, b.name);
  const rest = after === null ? main : after.minute === null ? [] : main.filter(row => order(row, { name: after.name, minute: after.minute! }) > 0);
  const again = after?.minute === null ? changed.filter(name => byCodeUnit(name, after.name) > 0) : changed;
  const all: ActivePlace[] = [...rest.sort(order).map(row => ({ since, ...row })), ...again.sort(byCodeUnit).map(name => ({ since, minute: null, name }))];
  const page = all.slice(0, OPENSPEC_LIMITS.activeChangesPerPage);
  return { rows: page.map(place => ({ name: place.name, after: activeCursor(place) })), more: all.length > page.length };
}

function summaryOf(reading: ChangeReading): ChangeSummary {
  return { identity: reading.identity, nameValid: reading.nameValid, stage: reading.stage, artifacts: reading.artifactCounts, tasks: reading.taskCounts, gaps: reading.gaps };
}

/**
 * One page of the active changes (`recentPage`) or of the archive (`byArchiveDate`). The completeness of the listing covers the listing itself (entries left
 * out, links not followed); what a change could not read is in that change's own gaps.
 */
async function listChanges(root: ConfinedRoot, options: { archived: boolean; cursor: string | null }): Promise<FileListing> {
  const archived = options.archived;
  const parent = archived ? 'changes/archive' : 'changes';
  const activeAfter = !archived && options.cursor !== null ? activePlaceOf(options.cursor) : null;
  const archivedAfter = archived && options.cursor !== null ? archiveEntryOf(options.cursor) : null;
  // An unusable continuation yields nothing, marked incomplete, rather than a page from the start.
  if (options.cursor !== null && activeAfter === null && archivedAfter === null) return { changes: [], next: null, completeness: { complete: false, reasons: ['bound-reached'] } };
  const listing = await root.list(parent);
  if (listing.state === 'missing') return { changes: [], next: null, completeness: { complete: true, reasons: [] } };
  if (listing.state === 'not-read') return { changes: [], next: null, completeness: { complete: false, reasons: [listing.reason] } };
  const reasons: ReasonCode[] = [];
  if (!listing.complete) reasons.push('bound-reached');
  const candidates: { entry: string; name: string }[] = [];
  for (const entry of listing.entries) {
    if (!archived && entry.name === 'archive') continue;
    if (archived && entry.name.startsWith('.')) continue;
    if (entry.kind === 'link') { if (!reasons.includes('file-linked')) reasons.push('file-linked'); continue; }
    if (entry.kind !== 'directory') continue;
    // An archive entry is its date and its change name; one with nothing after the date has no change to name.
    const name = archived ? archiveChangeName(entry.name) : entry.name;
    if (name === null) { if (!reasons.includes('path-refused')) reasons.push('path-refused'); continue; }
    candidates.push({ entry: entry.name, name });
  }
  let page: { entry: string; name: string; after: string }[];
  let more: boolean;
  if (archived) {
    const rest = candidates.filter(c => archivedAfter === null || byArchiveDate(c.entry, archivedAfter) > 0).sort((a, b) => byArchiveDate(a.entry, b.entry));
    page = rest.slice(0, OPENSPEC_LIMITS.archivedChangesPerPage).map(c => ({ ...c, after: archiveCursor(c.entry) }));
    more = rest.length > page.length;
  } else {
    const recent = await recentPage(root, candidates.map(c => c.name), activeAfter);
    page = recent.rows.map(row => ({ entry: row.name, name: row.name, after: row.after }));
    more = recent.more;
  }
  const ctx: ChangeContext = { root, facts: null };
  const changes: ChangeSummary[] = [];
  const after: string[] = [];
  for (const { entry, name, after: place } of page) {
    const identity: ChangeIdentity = { origin: { kind: 'worktree' }, name, archive: archived ? entry : null };
    const facts = await readChangeFacts(ctx, identity);
    if (facts !== null) { changes.push(summaryOf(facts.reading)); after.push(place); }
    // A change that was listed and is not there to read (or whose name cannot be one) is not dropped without a word.
    else if (!reasons.includes('path-refused')) reasons.push('path-refused');
  }
  const next = more ? page[page.length - 1]?.after ?? null : null;
  return { changes, next, after, completeness: { complete: reasons.length === 0, reasons } };
}

// ---------------------------------------------------------------------------------------------
// Documents
// ---------------------------------------------------------------------------------------------

/** Where the next page starts, and a mark of the text it is a page of. Releases before 2.0 gave the offset alone. */
const PAGE_CURSOR = /^p(\d{1,9})(?:~([0-9a-f]{8}))?$/;

async function readDocumentDetailed(root: ConfinedRoot, identity: ChangeIdentity, id: string, cursor: string | null, options: ChangeReadOptions = {}): Promise<DocumentRead> {
  if (typeof id !== 'string' || !DOCUMENT_ID.test(id)) return { state: 'unknown' };
  let offset = 0, marked: string | undefined;
  if (cursor !== null) {
    const match = typeof cursor === 'string' ? PAGE_CURSOR.exec(cursor) : null;
    if (!match) return { state: 'unknown' };
    offset = Number(match[1]); marked = match[2];
  }
  // The listing is rebuilt on every call; an id is never decoded into a path.
  const facts = await readChangeFacts({ root, facts: null }, identity, options);
  const entry = facts?.reading.documents.find(d => d.id === id);
  if (!facts || !entry) return { state: 'unknown' };
  if (entry.state === 'not-read') return { state: 'not-read', reason: entry.reason ?? 'file-unreadable' };
  if (entry.state !== 'listed') return { state: 'unknown' };
  const read = await root.read(`${folderOf(identity)}/${entry.path}`);
  if (read.state === 'missing') return { state: 'unknown' };
  if (read.state === 'not-read') return { state: 'not-read', reason: read.reason };
  const text = read.text;
  // The file changed since the page before: the offset stands for another place now, and a page from there would be put together
  // with the earlier ones as if it were one text.
  const mark = createHash('sha256').update(text).digest('hex').slice(0, 8);
  if (marked !== undefined && marked !== mark) return { state: 'not-read', reason: 'file-unreadable' };
  const splitsPair = (i: number): boolean => i > 0 && i < text.length && text.charCodeAt(i) >= 0xdc00 && text.charCodeAt(i) <= 0xdfff && text.charCodeAt(i - 1) >= 0xd800 && text.charCodeAt(i - 1) <= 0xdbff;
  let start = Math.min(offset, text.length);
  if (splitsPair(start)) start -= 1;
  let end = Math.min(text.length, start + TEXT_CAPS.documentPage);
  if (end < text.length && splitsPair(end)) end -= 1;
  return { state: 'page', page: { id, path: entry.path, text: text.slice(start, end), next: end < text.length ? `p${end}~${mark}` : null, shortened: false } };
}

// ---------------------------------------------------------------------------------------------
// The route
// ---------------------------------------------------------------------------------------------

export function createFileRoute(): FileRoute {
  return {
    parseTasks, headingsAt,
    listChanges,
    readChange: (root, identity, options) => readChangeFacts({ root, facts: null }, identity, options),
    async readDocument(root, identity, id, cursor, options) {
      const read = await readDocumentDetailed(root, identity, id, cursor, options);
      return read.state === 'page' ? read.page : null;
    },
    readDocumentDetailed,
  };
}

/** The route holds no state: one instance serves every root. */
export const fileRoute: FileRoute = createFileRoute();
