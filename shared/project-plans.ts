// Shared contract for reading the plan files of other planning tools (service and interface): Spec Kit, Superpowers,
// Oh My OpenAgent, OmO-Slim and GSD Core. Pure: no file system or Node import, so the interface may import it. It holds the
// vocabulary (limits, identities, wire types) and the strict parsers of requests and replies. How each tool's files become
// this one shape is in service/project-plans-formats.ts; the rules in words are in docs/contracts.md, "Project plan reading".
import { LIMITS } from './progress.ts';
import { OPENSPEC_LIMITS, TEXT_CAPS, isEntryName, isOpenSpecName, isRelativePath } from './openspec.ts';
import { FILE_PLAN_TOOLS, isPlanningDirectory } from './planning-tools.ts';

export const PROJECT_PLAN_TOOLS = FILE_PLAN_TOOLS;
export type ProjectPlanTool = typeof PROJECT_PLAN_TOOLS[number];
export const isProjectPlanTool = (value: unknown): value is ProjectPlanTool => (PROJECT_PLAN_TOOLS as readonly unknown[]).includes(value);

export const PROJECT_PLAN_LIMITS = {
  /** One reply. A reading that does not fit loses its details first, then steps, then items, and says that it is incomplete. */
  replyBytes: 512 * 1024,
  documentBytes: LIMITS.documentBytes,
  /** Plans of one tool in the list, the last changed first. What is left out is counted. */
  plansPerTool: 40,
  /** Entries looked at in one folder. */
  folderEntries: 500,
  itemsPerPlan: 1000, stepsPerItem: 50, detailsPerItem: 8, waitsPerItem: 50, groupsPerPlan: 200,
  /** Files read for one plan: the plans, summaries and reports of a GSD phase are files of their own. */
  filesPerPlan: 120, documentsPerPlan: 130, sessionsPerPlan: 50, gaps: 50,
  directoryChars: OPENSPEC_LIMITS.directoryChars, requestDeadlineMs: 10_000,
} as const;
if (PROJECT_PLAN_LIMITS.replyBytes >= LIMITS.responseBytes) throw new Error('Project plan reply budget must stay below the service reply limit');

/** Caps in UTF-16 code units. Shortened text ends in the truncation mark. */
export const PROJECT_PLAN_TEXT = { title: 256, label: 64, group: 256, step: 512, detailName: 64, detail: 1024, wait: 256, goal: 1024, session: 128, key: 128 } as const;

export const PROJECT_PLAN_ROUTES = { list: '/v1/project-plans/list', plan: '/v1/project-plans/plan', document: '/v1/project-plans/document' } as const;
export type ProjectPlanRoute = keyof typeof PROJECT_PLAN_ROUTES;
/** Ready health advertises `{ projectPlans: 1 }`; protocol and schema stay 2. */
export const PROJECT_PLANS_HEALTH_FLAG = 'projectPlans' as const;
export const PROJECT_PLANS_FLAG_REVISION = 1 as const;
export const projectPlansEnabled = (health: { readonly projectPlans?: unknown } | null | undefined): boolean => health?.projectPlans === PROJECT_PLANS_FLAG_REVISION;
/** Ready health advertises `{ superpowersElsewhere: 1 }`: a list request and a planning-tools request may carry `elsewhere`. */
export const SUPERPOWERS_ELSEWHERE_HEALTH_FLAG = 'superpowersElsewhere' as const;
export const SUPERPOWERS_ELSEWHERE_FLAG_REVISION = 1 as const;
export const superpowersElsewhereEnabled = (health: { readonly superpowersElsewhere?: unknown } | null | undefined): boolean => health?.superpowersElsewhere === SUPERPOWERS_ELSEWHERE_FLAG_REVISION;

// ---------------------------------------------------------------------------------------------
// Identity
// ---------------------------------------------------------------------------------------------

/** A plan is its tool and the path of its file or folder below the project folder. The path must have the tool's own form, so no
 * request can name another file. */
export interface ProjectPlanId { tool: ProjectPlanTool; path: string }

/** Where each tool keeps its plans: Markdown files, or one folder for each plan. */
export interface PlanPlace {
  tool: ProjectPlanTool;
  /** Below the project folder; empty for that folder itself. */
  folder: string;
  kind: 'file' | 'folder';
  /** The folder also holds files of others: only one that names the tool is its plan. */
  shared?: true;
  /** Only files with such a name. */
  named?: RegExp;
}
export const PLAN_PLACES: readonly PlanPlace[] = [
  { tool: 'speckit', folder: 'specs', kind: 'folder' },
  { tool: 'superpowers', folder: 'docs/superpowers/plans', kind: 'file' },
  // The default of older Superpowers releases. Other tools use that folder too, so a file there must name Superpowers itself.
  { tool: 'superpowers', folder: 'docs/plans', kind: 'file', shared: true },
  { tool: 'omo', folder: '.omo/plans', kind: 'file' },
  { tool: 'omo', folder: '.sisyphus/plans', kind: 'file' },
  { tool: 'slim', folder: '.slim/plans', kind: 'file' },
  { tool: 'slim', folder: '.slim/deepwork', kind: 'folder' },
  { tool: 'gsd', folder: '.planning/phases', kind: 'folder' },
];

/** Where projects also keep Superpowers plans, since its users may name a place of their own. Only the beginning of a file there
 * tells whether it is one. They are looked in only for a request that says `elsewhere`. */
export const SUPERPOWERS_ELSEWHERE: readonly PlanPlace[] = [
  { tool: 'superpowers', folder: 'plans', kind: 'file', shared: true },
  { tool: 'superpowers', folder: '.agents/plans', kind: 'file', shared: true },
  { tool: 'superpowers', folder: 'specs/plans', kind: 'file', shared: true },
  { tool: 'superpowers', folder: 'docs', kind: 'file', shared: true, named: /plan/i },
  { tool: 'superpowers', folder: '', kind: 'file', shared: true, named: /plan/i },
];

/** The place a path belongs to, or null. */
export function planPlaceOf(tool: unknown, path: unknown): PlanPlace | null {
  if (!isProjectPlanTool(tool) || !isRelativePath(path)) return null;
  const cut = path.lastIndexOf('/'), name = path.slice(cut + 1), folder = path.slice(0, Math.max(cut, 0));
  if (!isEntryName(name)) return null;
  const place = [...PLAN_PLACES, ...SUPERPOWERS_ELSEWHERE].find(at => at.tool === tool && at.folder === folder);
  return place !== undefined && (place.kind === 'folder' ? !name.startsWith('.') : /^[^.].*\.md$/i.test(name)) && (place.named?.test(name) ?? true) ? place : null;
}
export const isProjectPlanId = (value: unknown): value is ProjectPlanId =>
  isRec(value) && Object.keys(value).length === 2 && planPlaceOf(value.tool, value.path) !== null;
export const projectPlanKey = (id: ProjectPlanId): string => `${id.tool}:${id.path}`;

// ---------------------------------------------------------------------------------------------
// Readings
// ---------------------------------------------------------------------------------------------

/** What a file says of a task. `stopped` is a task its tool marks as blocked or halted; `unknown` when the file does not track it. */
export const PROJECT_ITEM_STATES = ['done', 'open', 'stopped', 'unknown'] as const;
export type ProjectItemState = typeof PROJECT_ITEM_STATES[number];
/** What the state was read from: a checkbox, the checkboxes of its steps, a written summary, a status column, or nothing. */
export const PROJECT_ITEM_EVIDENCE = ['checkbox', 'steps', 'summary', 'status', 'none'] as const;
export type ProjectItemEvidence = typeof PROJECT_ITEM_EVIDENCE[number];
export const PROJECT_ITEM_KINDS = ['task', 'plan', 'verification'] as const;
export type ProjectItemKind = typeof PROJECT_ITEM_KINDS[number];

export interface ProjectPlanStep { text: string; /** Null when the step has no checkbox. */ done: boolean | null; /** A step where a person decides or checks. */ person: boolean }
/** A named part of the source, in the source's own words (a table column, for example). */
export interface ProjectPlanDetail { name: string; text: string }
export interface ProjectPlanItem {
  /** Unique in the plan. It depends on the title too, so an id used again for other work is another item. */
  key: string;
  /** The tool's own id (`T012`, `2`, `01-02`), or null. */
  label: string | null;
  title: string;
  kind: ProjectItemKind;
  /** Place in `groups`, or null. */
  group: number | null;
  state: ProjectItemState; evidence: ProjectItemEvidence;
  /** At most `stepsPerItem`; the two counts are of all. */
  steps: ProjectPlanStep[]; stepsTotal: number; stepsDone: number;
  /** Marked by the source as safe to do beside others. It is never an arrow. */
  parallel: boolean;
  story: string | null; wave: number | null;
  /** Keys of the items the source names as prerequisites, each written out by its id. */
  waits: string[];
  /** Ids the source names that are not, or not clearly, in this plan. */
  unresolved: string[];
  /** The source's wording of a prerequisite that is not only ids. */
  waitText: string | null;
  details: ProjectPlanDetail[];
}
/** The id stands for the path, so it stays the same while other documents come and go. */
export interface ProjectPlanDocument { id: string; /** Below the project folder. */ path: string }

export const PROJECT_WORK_STATES = ['active', 'paused', 'completed', 'abandoned', 'other'] as const;
export type ProjectWorkState = typeof PROJECT_WORK_STATES[number];
export const PROJECT_VERIFICATIONS = ['passed', 'gaps', 'person', 'other', 'none'] as const;
export type ProjectVerification = typeof PROJECT_VERIFICATIONS[number];

export interface ProjectPlanCounts { total: number; done: number; stopped: number; /** Items whose state the file does not track. */ unknown: number }
export interface ProjectPlanSummary {
  id: ProjectPlanId; title: string;
  counts: ProjectPlanCounts;
  /** The tool's own record of work on this plan, never a statement about a running session. */
  work: ProjectWorkState | null;
  /** The tool names this plan as its current one. */
  current: boolean;
  /** OpenCode sessions the tool recorded for it. */
  sessions: string[];
  /** GSD only: what the phase's verification report says; `none` when there is no report. */
  verification: ProjectVerification | null;
  /** When its files last changed, in milliseconds. It only orders the list. */
  changedAt: number | null;
  /** False when something of it could not be read or was left out. */
  complete: boolean;
  /** Only a text: one file, read to its end, in which no task was found, that states no status and that its tool has no record of work on. False from a service that does not send it. */
  note: boolean;
  /** Other open tasks or boxes stand beside what was read, so that everything that was read is done does not say that the plan is. Left out when there are none. */
  unread?: true;
}
export const PROJECT_PLAN_GAPS = ['file-unreadable', 'file-oversized', 'file-not-text', 'file-linked', 'path-refused', 'bound-reached', 'budget-reached', 'request-timed-out'] as const;
export type ProjectPlanGapReason = typeof PROJECT_PLAN_GAPS[number];
/** `file` is a path below the project folder. */
export interface ProjectPlanGap { reason: ProjectPlanGapReason; file: string | null }

/** What a Deepwork progress file says of its current pass, in its own words. Each is null when the file does not say it clearly. */
export interface ProjectPlanPass { name: string | null; goal: string | null; next: string | null }

export interface ProjectPlanReading extends ProjectPlanSummary {
  goal: string | null;
  /** Null for every other kind of plan, and from a service that does not send it. Then the items are lanes or passes, whose state nobody tracks. */
  pass: ProjectPlanPass | null;
  /** What the source says the whole plan depends on, in its own words. */
  dependsOn: string | null;
  /** The OpenSpec change the plan names, when it names exactly one. */
  openspec: string | null;
  groups: string[];
  items: ProjectPlanItem[];
  documents: ProjectPlanDocument[];
  gaps: ProjectPlanGap[];
}

/** `tools`: only these are looked for. Without it, all of them are. `elsewhere`: Superpowers plans in `SUPERPOWERS_ELSEWHERE` too. An
 * interface that does not know those places refuses a reply that names one, so only a request that asks for them gets them. */
export interface ProjectPlanListRequest { directory: string; tools?: ProjectPlanTool[]; elsewhere?: true }
export interface ProjectPlanRequest { directory: string; id: ProjectPlanId }
export interface ProjectPlanDocumentRequest { directory: string; id: ProjectPlanId; document: string; cursor: string | null }
/** `tools` are those with a plan folder here. `hidden` counts plans that were found but are not listed. */
export interface ProjectPlanListReply { tools: ProjectPlanTool[]; plans: ProjectPlanSummary[]; hidden: number; gaps: ProjectPlanGap[] }
/** `plan` is null when the file or folder is gone. */
export interface ProjectPlanReply { plan: ProjectPlanReading | null }
/** Neither a page nor a reason: the plan has no such document any more. A later page of a file that has changed since is not read
 * (`file-unreadable`), so that no text is ever put together from two versions. */
export interface ProjectPlanDocumentReply { page: { document: string; path: string; text: string; next: string | null } | null; reason: ProjectPlanGapReason | null }

// ---------------------------------------------------------------------------------------------
// Parsing
// ---------------------------------------------------------------------------------------------

function isRec(value: unknown): value is Record<string, unknown> { return typeof value === 'object' && value !== null && !Array.isArray(value); }
const DOCUMENT_ID = /^d[0-9a-f]{1,16}$/;
/** Where the next page starts, and the first eight characters of the SHA-256 of the text it is a page of. */
export const PROJECT_PLAN_CURSOR = /^p(\d{1,9})~([0-9a-f]{8})$/;
const requestKeys = (body: unknown, keys: readonly string[]): body is Record<string, unknown> =>
  isRec(body) && Object.keys(body).every(key => keys.includes(key)) && isPlanningDirectory(body.directory);

export function parseProjectPlanListRequest(body: unknown): ProjectPlanListRequest | null {
  if (!requestKeys(body, ['directory', 'tools', 'elsewhere']) || (body.elsewhere !== undefined && body.elsewhere !== true)) return null;
  const { tools } = body, request: ProjectPlanListRequest = { directory: body.directory as string, ...(body.elsewhere ? { elsewhere: true } : {}) };
  if (tools === undefined) return request;
  return Array.isArray(tools) && tools.length > 0 && tools.every(isProjectPlanTool) && new Set(tools).size === tools.length ? { ...request, tools } : null;
}
export function parseProjectPlanRequest(body: unknown): ProjectPlanRequest | null {
  return requestKeys(body, ['directory', 'id']) && isProjectPlanId(body.id) ? { directory: body.directory as string, id: { tool: body.id.tool, path: body.id.path } } : null;
}
export function parseProjectPlanDocumentRequest(body: unknown): ProjectPlanDocumentRequest | null {
  if (!requestKeys(body, ['directory', 'id', 'document', 'cursor']) || !isProjectPlanId(body.id)) return null;
  const { document, cursor = null } = body;
  if (typeof document !== 'string' || !DOCUMENT_ID.test(document) || (cursor !== null && (typeof cursor !== 'string' || !PROJECT_PLAN_CURSOR.test(cursor)))) return null;
  return { directory: body.directory as string, id: { tool: body.id.tool, path: body.id.path }, document, cursor };
}

/** Thrown inside the reply parsers only; the exported ones answer null. */
class Unusable extends Error {}
const need = (condition: boolean): void => { if (!condition) throw new Unusable(); };
const rec = (value: unknown, keys: readonly string[]): Record<string, unknown> => { need(isRec(value)); const r = value as Record<string, unknown>; need(keys.every(key => key in r)); return r; };
const text = (value: unknown, cap: number): string => { need(typeof value === 'string' && value.length <= cap); return value as string; };
const orNull = <T>(value: unknown, read: (value: unknown) => T): T | null => value === null ? null : read(value);
const flag = (value: unknown): boolean => { need(typeof value === 'boolean'); return value as boolean; };
const count = (value: unknown, max = Number.MAX_SAFE_INTEGER): number => { need(Number.isSafeInteger(value) && (value as number) >= 0 && (value as number) <= max); return value as number; };
const word = <T extends string>(value: unknown, words: readonly T[]): T => { need((words as readonly unknown[]).includes(value)); return value as T; };
const rows = <T>(value: unknown, max: number, read: (value: unknown) => T): T[] => { need(Array.isArray(value) && value.length <= max); return (value as unknown[]).map(entry => read(entry)); };
const attempt = <T>(read: () => T): T | null => { try { return read(); } catch (error) { if (error instanceof Unusable) return null; throw error; } };

function summaryOf(value: unknown): ProjectPlanSummary {
  const r = rec(value, ['id', 'title', 'counts', 'work', 'current', 'sessions', 'verification', 'changedAt', 'complete']), c = rec(r.counts, ['total', 'done', 'stopped', 'unknown']);
  need(isProjectPlanId(r.id));
  const id = r.id as ProjectPlanId;
  const counts = { total: count(c.total), done: count(c.done), stopped: count(c.stopped), unknown: count(c.unknown) };
  need(counts.done + counts.stopped + counts.unknown <= counts.total);
  return {
    id: { tool: id.tool, path: id.path }, title: text(r.title, PROJECT_PLAN_TEXT.title), counts, work: orNull(r.work, v => word(v, PROJECT_WORK_STATES)), current: flag(r.current),
    sessions: rows(r.sessions, PROJECT_PLAN_LIMITS.sessionsPerPlan, v => text(v, PROJECT_PLAN_TEXT.session)), verification: orNull(r.verification, v => word(v, PROJECT_VERIFICATIONS)),
    changedAt: orNull(r.changedAt, v => count(v)), complete: flag(r.complete), note: r.note !== undefined && flag(r.note), ...(r.unread !== undefined && flag(r.unread) ? { unread: true as const } : {}),
  };
}
const relative = (value: unknown): string => { need(isRelativePath(value)); return value as string; };
const gapsOf = (value: unknown): ProjectPlanGap[] => rows(value, PROJECT_PLAN_LIMITS.gaps, v => { const r = rec(v, ['reason', 'file']); return { reason: word(r.reason, PROJECT_PLAN_GAPS), file: orNull(r.file, relative) }; });

function itemOf(value: unknown, groups: number): ProjectPlanItem {
  const r = rec(value, ['key', 'label', 'title', 'kind', 'group', 'state', 'evidence', 'steps', 'stepsTotal', 'stepsDone', 'parallel', 'story', 'wave', 'waits', 'unresolved', 'waitText', 'details']);
  const label = (v: unknown): string => text(v, PROJECT_PLAN_TEXT.label), key = (v: unknown): string => text(v, PROJECT_PLAN_TEXT.key), waits = PROJECT_PLAN_LIMITS.waitsPerItem;
  const item: ProjectPlanItem = {
    key: key(r.key), label: orNull(r.label, label), title: text(r.title, PROJECT_PLAN_TEXT.title), kind: word(r.kind, PROJECT_ITEM_KINDS),
    group: orNull(r.group, v => count(v, groups - 1)), state: word(r.state, PROJECT_ITEM_STATES), evidence: word(r.evidence, PROJECT_ITEM_EVIDENCE),
    steps: rows(r.steps, PROJECT_PLAN_LIMITS.stepsPerItem, v => { const s = rec(v, ['text', 'done', 'person']); return { text: text(s.text, PROJECT_PLAN_TEXT.step), done: orNull(s.done, flag), person: flag(s.person) }; }),
    stepsTotal: count(r.stepsTotal), stepsDone: count(r.stepsDone), parallel: flag(r.parallel), story: orNull(r.story, label), wave: orNull(r.wave, v => count(v)),
    waits: rows(r.waits, waits, key), unresolved: rows(r.unresolved, waits, label), waitText: orNull(r.waitText, v => text(v, PROJECT_PLAN_TEXT.wait)),
    details: rows(r.details, PROJECT_PLAN_LIMITS.detailsPerItem, v => { const d = rec(v, ['name', 'text']); return { name: text(d.name, PROJECT_PLAN_TEXT.detailName), text: text(d.text, PROJECT_PLAN_TEXT.detail) }; }),
  };
  need(item.key.length > 0 && item.stepsDone <= item.stepsTotal && item.steps.length <= item.stepsTotal);
  return item;
}

export const parseProjectPlanListReply = (value: unknown): ProjectPlanListReply | null => attempt(() => {
  const r = rec(value, ['tools', 'plans', 'hidden', 'gaps']);
  const plans = rows(r.plans, PROJECT_PLAN_LIMITS.plansPerTool * PROJECT_PLAN_TOOLS.length, summaryOf);
  need(new Set(plans.map(plan => projectPlanKey(plan.id))).size === plans.length);
  return { tools: rows(r.tools, PROJECT_PLAN_TOOLS.length, v => word(v, PROJECT_PLAN_TOOLS)), plans, hidden: count(r.hidden), gaps: gapsOf(r.gaps) };
});

export const parseProjectPlanReply = (value: unknown, request: ProjectPlanRequest): ProjectPlanReply | null => attempt(() => {
  const r = rec(value, ['plan']);
  if (r.plan === null) return { plan: null };
  const p = rec(r.plan, ['goal', 'dependsOn', 'openspec', 'groups', 'items', 'documents', 'gaps']), summary = summaryOf(p);
  need(projectPlanKey(summary.id) === projectPlanKey(request.id));
  const groups = rows(p.groups, PROJECT_PLAN_LIMITS.groupsPerPlan, v => text(v, PROJECT_PLAN_TEXT.group));
  const items = rows(p.items, PROJECT_PLAN_LIMITS.itemsPerPlan, v => itemOf(v, groups.length)), keys = new Set(items.map(item => item.key));
  need(keys.size === items.length && items.every(item => item.waits.every(key => key !== item.key && keys.has(key))));
  const prose = (v: unknown): string => text(v, PROJECT_PLAN_TEXT.goal);
  return { plan: {
    ...summary, goal: orNull(p.goal, prose),
    pass: p.pass === undefined ? null : orNull(p.pass, v => { const at = rec(v, ['name', 'goal', 'next']); return { name: orNull(at.name, prose), goal: orNull(at.goal, prose), next: orNull(at.next, prose) }; }),
    dependsOn: orNull(p.dependsOn, prose), openspec: orNull(p.openspec, v => { need(isOpenSpecName(v)); return v as string; }), groups, items,
    documents: rows(p.documents, PROJECT_PLAN_LIMITS.documentsPerPlan, v => { const d = rec(v, ['id', 'path']), id = text(d.id, 17); need(DOCUMENT_ID.test(id)); return { id, path: relative(d.path) }; }),
    gaps: gapsOf(p.gaps),
  } };
});

export const parseProjectPlanDocumentReply = (value: unknown, request: ProjectPlanDocumentRequest): ProjectPlanDocumentReply | null => attempt(() => {
  const r = rec(value, ['page', 'reason']);
  const page = orNull(r.page, v => {
    const p = rec(v, ['document', 'path', 'text', 'next']);
    need(p.document === request.document);
    return { document: request.document, path: relative(p.path), text: text(p.text, TEXT_CAPS.documentPage), next: orNull(p.next, n => { const next = text(n, 19); need(PROJECT_PLAN_CURSOR.test(next)); return next; }) };
  });
  return { page, reason: orNull(r.reason, v => word(v, PROJECT_PLAN_GAPS)) };
});
