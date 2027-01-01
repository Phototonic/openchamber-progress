// The project plan reading: which plans of Spec Kit, Superpowers, Oh My OpenAgent, OmO-Slim and GSD Core a folder has, one plan
// in full, and the text of one of its documents. It opens regular text files below the project folder through the confined
// reader of service/openspec-root.ts, follows no link, starts no process, writes nothing and keeps nothing between requests.
// What the text means is decided in service/project-plans-formats.ts. The rules in words are in docs/contracts.md, "Project plan reading".
import { createHash } from 'node:crypto';
import { TEXT_CAPS, cleanLabel, isRelativePath, jsonBytes, takeWithinBudget, trimTail, type FolderEntry } from '../shared/openspec.ts';
import {
  PLAN_PLACES, PROJECT_PLAN_CURSOR, PROJECT_PLAN_GAPS, PROJECT_PLAN_LIMITS as L, PROJECT_PLAN_TEXT as T, SUPERPOWERS_ELSEWHERE, planPlaceOf, projectPlanKey,
  type PlanPlace, type ProjectPlanDocumentReply, type ProjectPlanDocumentRequest, type ProjectPlanGap, type ProjectPlanGapReason, type ProjectPlanId,
  type ProjectPlanListReply, type ProjectPlanListRequest, type ProjectPlanReading, type ProjectPlanReply, type ProjectPlanRequest, type ProjectPlanSummary, type ProjectPlanTool,
} from '../shared/project-plans.ts';
import { canonicalFolder } from './beads-store.ts';
import { isRelativeFor, listFolder, locate, nodeDialect, pathOf, readConfined, samePath, type FsDialect } from './openspec-root.ts';
import {
  gsdFiles, gsdPhase, gsdRoadmapPhase, gsdSummaries, isGsdCurrent, isPlainText, isSlimFinished, readGsdCurrent, readGsdPhase, readGsdRoadmap,
  readGsdVerification, readOmoPlan, readOmoWorks, readSlimPlan, readSlimProgress, readSlimRouter, readSpecKitCurrent, readSpecKitTasks, readSuperpowersLedger,
  readSuperpowersPlan, type GsdPhase, type OmoWork, type PlanContent, type SuperpowersLedger,
} from './project-plans-formats.ts';
import { decodePlanText } from './project-plans-text.ts';
import { beginsAsPlan, findSuperpowersPlans, isPlanOf } from './superpowers-places.ts';

export interface ProjectPlansOptions { dialect?: FsDialect; requestDeadlineMs?: number }
export type ProjectPlansRefusal = 'not-found' | 'busy' | 'unavailable';
export type ProjectPlansResult<R> = { ok: true; reply: R } | { ok: false; code: ProjectPlansRefusal };
export interface ProjectPlans {
  list(request: ProjectPlanListRequest): Promise<ProjectPlansResult<ProjectPlanListReply>>;
  plan(request: ProjectPlanRequest): Promise<ProjectPlansResult<ProjectPlanReply>>;
  document(request: ProjectPlanDocumentRequest): Promise<ProjectPlansResult<ProjectPlanDocumentReply>>;
}

/** Requests read at once; one more is refused as busy. */
const TOGETHER = 4;
/** What one request may read, all its files together. */
const REQUEST_FILES = 1500, REQUEST_BYTES = 48 * 1024 * 1024;
/** Run records of Superpowers read in one request. */
const LEDGERS = 100;
/** Beginnings of possible Superpowers plans read for one list, beside the files above. */
const HEADS = 200;
const EMPTY: PlanContent = { title: null, goal: null, dependsOn: null, openspec: null, groups: [], items: [], counts: { total: 0, done: 0, stopped: 0, unknown: 0 }, complete: true };
const documentId = (path: string): string => `d${createHash('sha256').update(path).digest('hex').slice(0, 16)}`;
const nameOf = (path: string): string => path.slice(path.lastIndexOf('/') + 1);
/** A link counts too: it is never followed, but reading it says why, where leaving it out would hide it. */
const isMarkdown = (entry: FolderEntry): boolean => (entry.kind === 'file' || entry.kind === 'link') && /^[^.].*\.md$/i.test(entry.name);

/** What one request reads. It stops at the request's limits and its deadline, and says so once. */
class Reading {
  readonly d: FsDialect; readonly base: string; readonly asked: string;
  readonly gaps: ProjectPlanGap[] = [];
  private files = 0; private bytes = 0;
  /** Nothing is read after this moment, so that the reply still goes out in time. */
  readonly until: number;
  /** When the newest file read since this was last cleared changed. */
  changedAt: number | null = null;
  constructor(d: FsDialect, base: string, asked: string, until: number) { this.d = d; this.base = base; this.asked = asked; this.until = until; }

  gap(reason: ProjectPlanGapReason, file: string | null): void {
    if (this.gaps.length < L.gaps && !this.gaps.some(gap => gap.reason === reason && gap.file === file)) this.gaps.push({ reason, file: file !== null && isRelativePath(file) ? file : null });
  }
  get over(): boolean {
    if (Date.now() >= this.until) { this.gap('request-timed-out', null); return true; }
    if (this.files >= REQUEST_FILES || this.bytes >= REQUEST_BYTES) { this.gap('budget-reached', null); return true; }
    return false;
  }
  private refused(reason: string, file: string): null { this.gap(PROJECT_PLAN_GAPS.find(known => known === reason) ?? 'file-unreadable', file); return null; }

  /** The text of a file below the folder: null when it is missing or could not be read, which leaves a gap. */
  async text(file: string): Promise<string | null> {
    if (this.over) return null;
    if (!isRelativeFor(this.d.flavor, file)) return this.refused('path-refused', file);
    this.files++;
    const got = await readConfined(this.d, this.base, file.split('/'), L.documentBytes, 'whole', stat => { this.changedAt = Math.max(this.changedAt ?? 0, Math.max(0, Math.floor(stat.modifiedMs))); });
    if (got.state === 'missing') return null;
    if (got.state === 'refused') return this.refused(got.reason, file);
    this.bytes += got.bytes.length;
    return decodePlanText(got.bytes) ?? this.refused('file-not-text', file);
  }
  /** One of these, or something below it, could not be read: what it may say is not known. */
  missed(paths: readonly string[]): boolean { return this.gaps.length >= L.gaps || this.gaps.some(({ file }) => file === null || paths.some(path => file === path || file.startsWith(`${path}/`))); }
  /** The entries of a folder, or null when there is none. */
  async folder(path: string): Promise<FolderEntry[] | null> {
    const found = await locate(this.d, this.base, path.split('/'), 'directory');
    if (!found.ok) { if ('reason' in found.failure) this.refused(found.failure.reason, path); return null; }
    const listed = await listFolder(this.d, found.target, found.stats[found.stats.length - 1]!, L.folderEntries);
    if (!listed.ok) { if ('reason' in listed.failure) this.refused(listed.failure.reason, path); return null; }
    if (!listed.complete) this.gap('bound-reached', path);
    if (listed.unsafeNames) this.gap('path-refused', path);
    return listed.entries;
  }
  /** When an entry last changed, for the order in which plans are read. */
  async modified(path: string): Promise<number> {
    const found = await locate(this.d, this.base, path.split('/'), null).catch(() => null);
    return found?.ok ? Math.max(0, Math.floor(found.stats[found.stats.length - 1]!.modifiedMs)) : 0;
  }
  /** The Markdown files of a folder, to find the order of the plans only: it is not reported when some or all of them cannot be seen. */
  async markdownIn(path: string): Promise<string[]> {
    const found = await locate(this.d, this.base, path.split('/'), 'directory').catch(() => null);
    const listed = found?.ok ? await listFolder(this.d, found.target, found.stats[found.stats.length - 1]!, L.folderEntries) : null;
    return listed?.ok ? listed.entries.filter(isMarkdown).map(entry => entry.name) : [];
  }
  /**
   * When the files of a plan that is a folder last changed; the folder's own time stays as it was when one is edited.
   * Null when it has none of the tool's files. What cannot be looked at is not reported here: reading the plan does that.
   */
  async modifiedFolder(tool: ProjectPlanTool, path: string): Promise<number | null> {
    let names = tool === 'speckit' ? ['spec.md', 'plan.md', 'tasks.md'] : ['progress.md'];
    if (tool === 'gsd') {
      const files = await this.markdownIn(path), { plan, summary, verification } = gsdFiles(nameOf(path), files), forms = [plan, summary, verification];
      names = files.filter(name => forms.some(form => form.test(name))).slice(0, L.filesPerPlan);
    }
    let at = 0;
    for (const name of names) at = Math.max(at, await this.modified(`${path}/${name}`));
    return at || null;
  }
  /** A path a tool wrote down, as a path below this folder. Null for one that leads elsewhere, or is longer than any folder's may be: normalising takes more than its length. */
  below(text: string): string | null {
    if (text.length > L.directoryChars) return null;
    const P = pathOf(this.d.flavor), full = trimTail(P.normalize(P.isAbsolute(text) ? text : P.join(this.base, text)), '\\/');
    for (const root of [this.base, trimTail(P.normalize(this.asked), '\\/')]) {
      if (full.length > root.length + 1 && samePath(this.d.flavor, full.slice(0, root.length), root) && full[root.length] === P.sep) {
        const relative = full.slice(root.length + 1).split(P.sep).join('/');
        return isRelativePath(relative) ? relative : null;
      }
    }
    return null;
  }
  isBase(text: string): boolean {
    if (text.length > L.directoryChars) return false;
    const P = pathOf(this.d.flavor), full = trimTail(P.normalize(text), '\\/');
    return samePath(this.d.flavor, full, this.base) || samePath(this.d.flavor, full, trimTail(P.normalize(this.asked), '\\/'));
  }
}

/** What a tool keeps once for all its plans, read once in a request. */
class Around {
  private readonly held = new Map<string, Promise<unknown>>();
  private readonly r: Reading;
  constructor(r: Reading) { this.r = r; }
  private once<V>(key: string, read: () => Promise<V>): Promise<V> { let held = this.held.get(key) as Promise<V> | undefined; if (!held) this.held.set(key, held = read()); return held; }
  /** Read beside a plan: when it changed says nothing about the plan. */
  private async aside<V>(read: () => Promise<V>): Promise<V> { const was = this.r.changedAt; try { return await read(); } finally { this.r.changedAt = was; } }

  specKitCurrent = (): Promise<string | null> => this.once('speckit', () => this.aside(async () => {
    const named = readSpecKitCurrent(await this.r.text('.specify/feature.json') ?? '');
    return named === null ? null : this.r.below(named);
  }));
  /** What Superpowers recorded of its runs in this folder, by plan. A run in another worktree keeps its record there. */
  superpowersLedgers = (): Promise<Map<string, SuperpowersLedger>> => this.once('superpowers', () => this.aside(async () => {
    const home = '.superpowers/sdd', found = new Map<string, SuperpowersLedger>(), entries = await this.r.folder(home) ?? [];
    for (const entry of entries) if (entry.kind === 'link') this.r.gap('file-linked', `${home}/${entry.name}`);
    // They have the names of their plans, which start with a date: the last ones are the newest.
    const runs = entries.filter(entry => entry.kind === 'directory');
    if (runs.length > LEDGERS) this.r.gap('bound-reached', home);
    for (const { name } of runs.slice(-LEDGERS)) {
      if (this.r.over) break;
      const ledger = readSuperpowersLedger(await this.r.text(`${home}/${name}/progress.md`) ?? ''), plan = ledger && this.r.below(ledger.plan);
      if (!ledger || !plan) continue;
      // Two records of one plan are one. The ids go into the set that is there: a new one for each record would copy all before it.
      const held = found.get(plan);
      if (!held) found.set(plan, ledger);
      else for (const id of ledger.done) if (held.done.size < L.itemsPerPlan) held.done.add(id); else if (!held.done.has(id)) { held.cut = true; break; }
      if (ledger.cut) found.get(plan)!.cut = true;
    }
    if ([...found.values()].some(ledger => ledger.cut)) this.r.gap('bound-reached', home);
    return found;
  }));
  /** What both records say. `whole` is false when one that is there makes no sense: it may name any plan. */
  omoWorks = (): Promise<{ works: (OmoWork & { file: string })[]; whole: boolean }> => this.once('omo', () => this.aside(async () => {
    const read = [];
    for (const file of ['.sisyphus/boulder.json', '.omo/boulder.json']) { const text = await this.r.text(file); read.push(text === null ? [] : readOmoWorks(text)); }
    const works = read.flatMap(found => found ?? []).flatMap(work => {
      // Work done in another worktree says nothing about this one's copy of the plan.
      const file = work.worktree !== null && !this.r.isBase(work.worktree) ? null : this.r.below(work.plan);
      return file === null ? [] : [{ ...work, file }];
    });
    return { works, whole: !read.includes(null) };
  }));
  /** The heads of OmO-Slim's runs, and the names of their folders, one of which may have no head. `whole` is false when a head that is there may be missing. */
  slimRouters = () => this.once('slim', () => this.aside(async () => {
    const home = '.slim/deepwork', heads = [], entries = await this.r.folder(home);
    let whole = entries !== null && this.r.gaps.length < L.gaps && !this.r.gaps.some(gap => gap.file === home);
    for (const entry of (entries ?? []).filter(isMarkdown)) {
      const text = this.r.over ? null : await this.r.text(`${home}/${entry.name}`);
      if (text === null) { whole = false; if (this.r.over) break; continue; }
      const head = readSlimRouter(text), session = entry.name.replace(/\.md$/i, '');
      if (head) heads.push({ ...head, session: /^ses_[A-Za-z0-9]{1,100}$/.test(session) ? session : null });
    }
    return { heads, whole, names: new Set((entries ?? []).flatMap(entry => entry.kind === 'file' ? [] : [entry.name])) };
  }));
  gsdRoadmap = (): Promise<Map<string, GsdPhase> | null> => this.once('roadmap', () => this.aside(async () => { const text = await this.r.text('.planning/ROADMAP.md'); return text === null ? null : readGsdRoadmap(text); }));
  gsdCurrent = (): Promise<string | null> => this.once('state', () => this.aside(async () => { const text = await this.r.text('.planning/STATE.md'); return text === null ? null : readGsdCurrent(text); }));
}

type Beside = Partial<Pick<ProjectPlanSummary, 'work' | 'current' | 'sessions' | 'verification'>>;
interface Found { content: PlanContent; beside: Beside; documents: string[]; /** Files belonging to the plan were left out. */ cut?: boolean; /** It is only a text (`ProjectPlanSummary.note`). */ note?: boolean }

/** Where a tool keeps what it knows of work on a plan that is one file. */
const RECORDS: Partial<Record<ProjectPlanTool, readonly string[]>> = { superpowers: ['.superpowers/sdd'], omo: ['.omo/boulder.json', '.sisyphus/boulder.json'], slim: ['.slim/deepwork'] };
/** Read one plan. Null when it is not there, or is not this tool's. `full` also looks for its other documents. */
async function readPlan(r: Reading, around: Around, id: ProjectPlanId, place: PlanPlace, full: boolean): Promise<Found | null> {
  const { path } = id;
  if (place.kind === 'file') {
    // Any file may be in one of these places. Without the tool's header the answer is the one for a file that is not there, whatever else is wrong with it.
    if (full && SUPERPOWERS_ELSEWHERE.includes(place) && !await beginsAsPlan(r.d, r.base, path, place)) return null;
    const before = r.gaps.length, text = await r.text(path);
    // In a folder other tools use too, a file that cannot be read may be anyone's: the list has the gap, not a plan.
    if (text === null) return r.gaps.length > before && (full || !place.shared) ? { content: { ...EMPTY, complete: false }, beside: {}, documents: [path] } : null;
    /** One rule for every tool: a file that was read to its end, has no task, says nothing of its state and is in no record of its tool. */
    const isNote = (content: PlanContent, recorded: boolean): boolean => content.counts.total === 0 && content.complete && !recorded && isPlainText(text) && !r.missed(RECORDS[place.tool] ?? []);
    if (place.tool === 'superpowers') {
      if (place.shared && !isPlanOf(place, text)) return null;
      const spec = /^[ \t]*\*\*Spec:?\*\*:?[ \t]*`?([^`\s]+\.md)`?[ \t]*$/m.exec(text)?.[1], design = spec === undefined ? null : r.below(spec);
      const ledger = (await around.superpowersLedgers()).get(path), content = readSuperpowersPlan(text, ledger);
      return { content, note: isNote(content, ledger !== undefined), beside: {}, documents: design?.startsWith('docs/') && design !== path ? [path, design] : [path] };
    }
    if (place.tool === 'slim') {
      const content = readSlimPlan(text), slug = nameOf(path).replace(/\.md$/i, '');
      // A run of that name works on this plan. Its records are read only where that matters.
      const runs = content.counts.total === 0 ? await around.slimRouters() : null;
      return { content, note: runs !== null && isNote(content, runs.names.has(slug) || runs.heads.some(head => head.slug === slug)), beside: {}, documents: [path] };
    }
    const record = await around.omoWorks(), works = record.works.filter(work => work.file === path), last = works.find(work => work.current) ?? works[works.length - 1], notes: string[] = [];
    if (full) {
      const root = path.slice(0, path.indexOf('/')), slug = nameOf(path).replace(/\.md$/i, '');
      if ((await r.folder(`${root}/drafts`))?.some(entry => isMarkdown(entry) && entry.name === `${slug}.md`)) notes.push(`${root}/drafts/${slug}.md`);
      for (const entry of (await r.folder(`${root}/notepads/${slug}`) ?? []).filter(isMarkdown)) notes.push(`${root}/notepads/${slug}/${entry.name}`);
    }
    const content = readOmoPlan(text);
    return {
      content, note: record.whole && isNote(content, last !== undefined), documents: [path, ...notes],
      beside: last ? { work: last.state, current: last.current && last.state !== 'completed' && last.state !== 'abandoned', sessions: [...new Set(works.flatMap(work => work.sessions))].slice(-L.sessionsPerPlan) } : {},
    };
  }

  const entries = await r.folder(path);
  if (entries === null) return null;
  const files = entries.filter(isMarkdown).map(entry => entry.name), listed = files.map(name => `${path}/${name}`);
  if (place.tool === 'speckit') {
    if (!['spec.md', 'plan.md', 'tasks.md'].some(name => files.includes(name))) return null;
    if (full) for (const inner of ['checklists', 'contracts']) {
      const kind = entries.find(entry => entry.name === inner)?.kind;
      if (kind === 'link') r.gap('file-linked', `${path}/${inner}`);
      if (kind === 'directory') for (const entry of (await r.folder(`${path}/${inner}`) ?? []).filter(isMarkdown)) listed.push(`${path}/${inner}/${entry.name}`);
    }
    const before = r.gaps.length, text = files.includes('tasks.md') ? await r.text(`${path}/tasks.md`) : null, order = ['spec.md', 'plan.md', 'tasks.md'].map(name => `${path}/${name}`);
    return {
      content: text === null ? { ...EMPTY, complete: r.gaps.length === before } : readSpecKitTasks(text), beside: { current: await around.specKitCurrent() === path },
      documents: [...order.filter(name => listed.includes(name)), ...listed.filter(name => !order.includes(name))],
    };
  }
  if (place.tool === 'slim') {
    const before = r.gaps.length, text = files.includes('progress.md') ? await r.text(`${path}/progress.md`) : null;
    if (text === null && r.gaps.length === before) return null;
    const routers = await around.slimRouters(), heads = routers.heads.filter(head => head.slug === nameOf(path)), active = heads.find(head => head.state === 'active') ?? heads[0];
    // The head decides; a finished run may have none left, and then its progress file says so itself. One that was not read may say otherwise.
    const work = active?.state ?? (routers.whole && text !== null && isSlimFinished(text) ? 'completed' : null), first = `${path}/progress.md`;
    return { content: text === null ? { ...EMPTY, complete: false } : readSlimProgress(text), beside: { work, current: active?.state === 'active', sessions: heads.flatMap(head => head.session ?? []).slice(-L.sessionsPerPlan) }, documents: [first, ...listed.filter(name => name !== first)] };
  }

  const folder = nameOf(path);
  if (gsdPhase(folder) === null) return null;
  const forms = gsdFiles(folder, files), plans = files.filter(name => forms.plan.test(name)), summaryFor = gsdSummaries(forms, files);
  const taken = plans.slice(0, Math.floor(L.filesPerPlan / 2));
  if (taken.length < plans.length) r.gap('bound-reached', path);
  const phase = gsdRoadmapPhase(await around.gsdRoadmap(), folder), read = [];
  const before = r.gaps.length;
  for (const name of taken) {
    const summary = summaryFor(name);
    read.push({ id: forms.plan.exec(name)![1]!, text: await r.text(`${path}/${name}`), summary: summary && { text: await r.text(`${path}/${summary.file}`), own: summary.own } });
  }
  // It may be there with the project's code and without it.
  const report = files.filter(name => forms.verification.test(name)).sort((a, b) => a.length - b.length)[0], said = report === undefined ? null : await r.text(`${path}/${report}`);
  const left = plans.slice(taken.length), content = readGsdPhase(read, phase, left.map(name => forms.plan.exec(name)![1]!)), cut = taken.length < plans.length || r.gaps.length > before;
  // Plans past the limit still count: one without a summary was not carried out, and what the summary of another says is not known.
  // They are counted by their names alone, so one of them that is superseded still counts.
  const unknown = left.filter(name => summaryFor(name) !== null).length;
  const counts = { ...content.counts, total: content.counts.total + left.length, unknown: content.counts.unknown + unknown };
  return {
    content: { ...content, counts, title: content.title ?? folder }, beside: { current: isGsdCurrent(await around.gsdCurrent(), folder), verification: report === undefined ? 'none' : said === null ? 'other' : readGsdVerification(said) },
    documents: listed, cut,
  };
}

/** One plan that cannot be made out is a gap of its own and takes no other with it, neither of its tool nor of another. */
async function planOf(...asked: Parameters<typeof readPlan>): Promise<Found | null> {
  const [r, , { path }, place, full] = asked;
  try { return await readPlan(...asked); } catch {
    r.gap('file-unreadable', path);
    return full || !place.shared ? { content: { ...EMPTY, complete: false }, beside: {}, documents: place.kind === 'file' ? [path] : [] } : null;
  }
}

function summaryOf(id: ProjectPlanId, found: Found, changedAt: number | null): ProjectPlanSummary {
  const { content, beside } = found;
  return {
    id, title: content.title ?? cleanLabel(nameOf(id.path).replace(/\.md$/i, ''), T.title).text, counts: content.counts, work: beside.work ?? null, current: beside.current ?? false,
    sessions: beside.sessions ?? [], verification: beside.verification ?? null, changedAt, complete: content.complete && !found.cut, note: found.note === true, ...(content.unread ? { unread: true as const } : {}),
  };
}
const documentsOf = (found: Found) => [...new Set(found.documents)].filter(path => isRelativePath(path)).slice(0, L.documentsPerPlan).map(path => ({ id: documentId(path), path }));

/** Fit one reading in a reply: details go first, then steps, then the last items. */
function fitted(reading: ProjectPlanReading): ProjectPlanReading {
  if (jsonBytes(reading) <= L.replyBytes) return reading;
  let less: ProjectPlanReading = { ...reading, complete: false, gaps: [...reading.gaps.slice(0, L.gaps - 1), { reason: 'budget-reached', file: null }], items: reading.items.map(item => ({ ...item, details: [] })) };
  if (jsonBytes(less) > L.replyBytes) less = { ...less, items: less.items.map(item => ({ ...item, steps: [] })) };
  if (jsonBytes(less) > L.replyBytes) {
    const items = takeWithinBudget(less.items, jsonBytes({ ...less, items: [] }), L.replyBytes).items, keys = new Set(items.map(item => item.key));
    less = { ...less, items: items.map(item => ({ ...item, waits: item.waits.filter(key => keys.has(key)) })) };
  }
  return less;
}

export function createProjectPlans(options: ProjectPlansOptions = {}): ProjectPlans {
  const d = options.dialect ?? nodeDialect(), deadlineMs = options.requestDeadlineMs ?? L.requestDeadlineMs;
  let running = 0;

  async function run<R>(directory: string, work: (r: Reading, around: Around) => Promise<R>): Promise<ProjectPlansResult<R>> {
    if (running >= TOGETHER) return { ok: false, code: 'busy' };
    running++;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const until = Date.now() + deadlineMs * 0.8;
    const reading = (async (): Promise<ProjectPlansResult<R>> => {
      const base = await canonicalFolder(d, directory);
      if (base === null) return { ok: false, code: 'not-found' };
      const r = new Reading(d, base, directory, until);
      return { ok: true, reply: await work(r, new Around(r)) };
    // A read that hangs keeps its place until the file system lets go of it.
    })().catch((): ProjectPlansResult<R> => ({ ok: false, code: 'unavailable' })).finally(() => { running--; });
    const late = new Promise<ProjectPlansResult<R>>(resolve => { timer = setTimeout(() => resolve({ ok: false, code: 'unavailable' }), deadlineMs); });
    try { return await Promise.race([reading, late]); } finally { clearTimeout(timer); }
  }

  async function list(r: Reading, around: Around, { tools: wanted, elsewhere }: ProjectPlanListRequest): Promise<ProjectPlanListReply> {
    // Finding the order may take a part of the time only; after it a folder's own time has to do.
    const rankUntil = Date.now() + deadlineMs / 4;
    const tools = new Set<ProjectPlanTool>(), plans: ProjectPlanSummary[] = [];
    /** Folders among the phases of GSD that have none of the forms of one. */
    const others: string[] = [];
    let hidden = 0;
    // `specs` is a common name: only a project set up for Spec Kit has the folder beside it.
    const specKit = (!wanted || wanted.includes('speckit')) && (await locate(d, r.base, ['.specify'], 'directory')).ok;
    for (const tool of [...new Set(PLAN_PLACES.map(place => place.tool))].filter(tool => !wanted || wanted.includes(tool))) {
      const candidates: { id: ProjectPlanId; place: PlanPlace; at: number; /** When its files changed; null when that is not known. */ files: number | null }[] = [];
      for (const place of PLAN_PLACES) {
        if (place.tool !== tool || (tool === 'speckit' && !specKit)) continue;
        const entries = await r.folder(place.folder);
        if (entries === null) continue;
        if (!place.shared) tools.add(tool);
        for (const entry of entries) {
          const id = { tool, path: `${place.folder}/${entry.name}` };
          if (entry.kind === (place.kind === 'file' ? 'file' : 'directory') && planPlaceOf(tool, id.path) === place && (tool !== 'gsd' || gsdPhase(entry.name) !== null)) {
            const files = place.kind === 'file' || Date.now() > rankUntil ? null : await r.modifiedFolder(tool, id.path);
            candidates.push({ id, place, at: files ?? await r.modified(id.path), files });
          } else if (tool === 'gsd' && entry.kind === 'directory' && planPlaceOf(tool, id.path) === place) others.push(id.path);
          else if (entry.kind === 'link' && (place.kind === 'folder' || isMarkdown(entry))) r.gap('file-linked', id.path);
        }
      }
      if (tool === 'superpowers' && elsewhere) {
        const { found, cut } = await findSuperpowersPlans(d, r.base, { heads: HEADS, until: Math.min(r.until, Date.now() + deadlineMs / 4) });
        for (const { path, place, at } of found) candidates.push({ id: { tool, path }, place, at, files: null });
        for (const folder of cut) r.gap('bound-reached', folder || null);
      }
      candidates.sort((a, b) => b.at - a.at || (a.id.path < b.id.path ? -1 : 1));
      let kept = 0;
      for (const { id, place, files } of candidates) {
        if (kept >= L.plansPerTool || r.over) {
          // Without reading it, not every entry is known to be a plan of the tool.
          if (tool === 'gsd' || files !== null || (place.kind === 'file' && !place.shared) || SUPERPOWERS_ELSEWHERE.includes(place)) hidden++; else r.gap('bound-reached', place.folder);
          continue;
        }
        r.changedAt = null;
        const found = await planOf(r, around, id, place, false);
        if (found === null) continue;
        kept++;
        tools.add(tool);
        const summary = summaryOf(id, found, files ?? r.changedAt);
        plans.push({ ...summary, sessions: summary.sessions.slice(-5) });
      }
    }
    // With a plan in it, such a folder is most likely a phase named in a way that is not read. Every other one is none of GSD's.
    // One that cannot be looked at, or not to its end, may have a plan: looking leaves that gap itself.
    for (const path of others) { if (r.over) break; if ((await r.folder(path))?.some(entry => isMarkdown(entry) && entry.name.endsWith('PLAN.md'))) r.gap('file-unreadable', path); }
    const order = (plan: ProjectPlanSummary) => PLAN_PLACES.findIndex(place => place.tool === plan.id.tool);
    plans.sort((a, b) => order(a) - order(b) || (b.changedAt ?? 0) - (a.changedAt ?? 0) || (projectPlanKey(a.id) < projectPlanKey(b.id) ? -1 : 1));
    return { tools: [...tools], plans, hidden, gaps: r.gaps };
  }

  /** The place of an id, when this folder is one the tool uses. */
  const placed = async (r: Reading, id: ProjectPlanId): Promise<PlanPlace | null> => {
    const place = planPlaceOf(id.tool, id.path);
    return place !== null && (id.tool !== 'speckit' || (await locate(d, r.base, ['.specify'], 'directory')).ok) ? place : null;
  };

  return {
    list: request => run(request.directory, (r, around) => list(r, around, request)),
    plan: ({ directory, id }) => run(directory, async (r, around) => {
      const place = await placed(r, id), found = place && await planOf(r, around, id, place, true);
      if (!found) return { plan: null };
      const read = r.changedAt, changedAt = place.kind === 'file' ? read : await r.modifiedFolder(id.tool, id.path) ?? read;
      const { content } = found, documents = documentsOf(found);
      if (documents.length < new Set(found.documents).size) r.gap('bound-reached', null);
      return { plan: fitted({ ...summaryOf(id, found, changedAt), complete: content.complete && !found.cut && r.gaps.length === 0, goal: content.goal, pass: content.pass ?? null, dependsOn: content.dependsOn, openspec: content.openspec, groups: content.groups, items: content.items, documents, gaps: r.gaps }) };
    }),
    document: ({ directory, id, document, cursor }) => run(directory, async (r, around) => {
      // The documents are found again for every page; an id is never turned into a path.
      const place = await placed(r, id), found = place && await planOf(r, around, id, place, true), wanted = found && documentsOf(found).find(at => at.id === document);
      if (!wanted) return { page: null, reason: null };
      const before = r.gaps.length, text = await r.text(wanted.path);
      if (text === null) return { page: null, reason: r.gaps.slice(before)[0]?.reason ?? r.gaps.find(gap => gap.file === wanted.path || gap.file === null)?.reason ?? null };
      // The file may have changed since the page before: then the offset stands for another place in another text.
      const mark = createHash('sha256').update(text).digest('hex').slice(0, 8), after = cursor === null ? null : PROJECT_PLAN_CURSOR.exec(cursor);
      if (cursor !== null && after?.[2] !== mark) return { page: null, reason: 'file-unreadable' };
      const splits = (at: number): boolean => at > 0 && at < text.length && /[\udc00-\udfff]/.test(text[at]!) && /[\ud800-\udbff]/.test(text[at - 1]!);
      let from = Math.min(Number(after?.[1] ?? 0), text.length);
      if (splits(from)) from--;
      let to = Math.min(text.length, from + TEXT_CAPS.documentPage);
      if (splits(to)) to--;
      return { page: { document, path: wanted.path, text: text.slice(from, to), next: to < text.length ? `p${to}~${mark}` : null }, reason: null };
    }),
  };
}
