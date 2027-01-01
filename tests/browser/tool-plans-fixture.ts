// Synthetic plans of the planning tools that keep them in files, as the service would send them: every reply passes the
// contract's own strict parser. `openspecWorld` holds the few OpenSpec replies a list and its changes need. No file, no service.
import {
  parseProjectPlanDocumentReply, parseProjectPlanDocumentRequest, parseProjectPlanListReply, parseProjectPlanListRequest, parseProjectPlanReply, parseProjectPlanRequest, projectPlanKey, PROJECT_PLAN_ROUTES,
  type ProjectPlanGap, type ProjectPlanItem, type ProjectPlanReading, type ProjectPlanSummary, type ProjectPlanTool,
} from '../../shared/project-plans.ts';

const AT = Date.parse('2027-05-01T09:00:00Z');
type Answer = { status: number; body: string };
const answer = (body: unknown): Answer => ({ status: 200, body: JSON.stringify(body) });
const refuse = (status: number, error: string): Answer => ({ status, body: JSON.stringify({ error }) });
function checked<T>(value: T | null): T { if (value === null) throw new Error('Synthetic plan data is refused by the contract'); return value; }

/** One item. Its key is its label unless told otherwise; `waits` are keys. */
export function item(label: string | null, title: string, over: Partial<ProjectPlanItem> = {}): ProjectPlanItem {
  const steps = over.steps ?? [];
  return {
    key: over.key ?? label ?? title, label, title, kind: 'task', group: null, state: 'open', evidence: 'checkbox', steps, stepsTotal: steps.length, stepsDone: steps.filter(step => step.done).length,
    parallel: false, story: null, wave: null, waits: [], unresolved: [], waitText: null, details: [], ...over,
  };
}
const step = (text: string, done: boolean | null, person = false) => ({ text, done, person });

type PlanOver = Partial<Omit<ProjectPlanReading, 'id' | 'title' | 'documents'>> & { documents?: string[] };
/** One plan, counted from its items as the service counts them. */
export function filePlanOf(tool: ProjectPlanTool, path: string, title: string, items: ProjectPlanItem[], over: PlanOver = {}): ProjectPlanReading {
  const { documents = [path], ...rest } = over;
  const of = (state: ProjectPlanItem['state']) => items.filter(at => at.state === state).length;
  return {
    id: { tool, path }, title, counts: { total: items.length, done: of('done'), stopped: of('stopped'), unknown: of('unknown') }, work: null, current: false, sessions: [], verification: null, changedAt: AT, complete: true, note: false,
    goal: null, pass: null, dependsOn: null, openspec: null, groups: [], items, documents: documents.map((name, at) => ({ id: `d${(at + 1).toString(16)}`, path: name })), gaps: [], ...rest,
  };
}
const summaryOf = ({ goal: _g, pass: _s, dependsOn: _d, openspec: _o, groups: _r, items: _i, documents: _c, gaps: _p, ...summary }: ProjectPlanReading): ProjectPlanSummary => summary;

export interface FilePlansOptions { texts?: Record<string, string>; gaps?: ProjectPlanGap[]; hidden?: number; tools?: ProjectPlanTool[] }
/** The answers of the three routes over these plans. */
export function filePlansWorld(plans: ProjectPlanReading[], options: FilePlansOptions = {}) {
  const { texts = {}, gaps = [], hidden = 0, tools = [...new Set(plans.map(plan => plan.id.tool))] } = options;
  return {
    answer(path: string, body: string): Answer {
      const raw: unknown = JSON.parse(body);
      if (path === PROJECT_PLAN_ROUTES.list) {
        const asked = parseProjectPlanListRequest(raw);
        if (!asked) return refuse(400, 'invalid');
        const of = (tool: ProjectPlanReading['id']['tool']) => !asked.tools || asked.tools.includes(tool);
        const reply = { tools: tools.filter(of), plans: plans.filter(plan => of(plan.id.tool)).map(summaryOf), hidden, gaps }; checked(parseProjectPlanListReply(reply)); return answer(reply);
      }
      const planOf = (id: ProjectPlanReading['id']) => plans.find(at => projectPlanKey(at.id) === projectPlanKey(id)) ?? null;
      if (path === PROJECT_PLAN_ROUTES.plan) {
        const request = parseProjectPlanRequest(raw);
        if (!request) return refuse(400, 'invalid');
        const reply = { plan: planOf(request.id) };
        checked(parseProjectPlanReply(reply, request));
        return answer(reply);
      }
      const request = parseProjectPlanDocumentRequest(raw);
      if (!request) return refuse(400, 'invalid');
      const plan = planOf(request.id);
      const document = plan?.documents.find(at => at.id === request.document), name = document?.path;
      const reply = { page: document && name ? { document: document.id, path: name, text: texts[name] ?? `# ${name}\n`, next: null } : null, reason: null };
      checked(parseProjectPlanDocumentReply(reply, request));
      return answer(reply);
    },
  };
}
export type FilePlansWorld = ReturnType<typeof filePlansWorld>;

/** At least one plan of each of the five tools, with everything a reader can meet in one. */
export function samplePlans(): ProjectPlanReading[] {
  return [
    filePlanOf('speckit', 'specs/002-share', 'Share an album', [
      item('T001', 'Create the sharing module', { state: 'done', group: 0 }),
      item('T002', 'Add the share table', { state: 'done', group: 0, parallel: true }),
      item('T010', 'Write the link model in src/links.ts', { group: 1, story: 'US1', parallel: true, waits: ['T002'], details: [{ name: 'File', text: 'src/links.ts' }] }),
      item('T011', 'Serve a shared album', { group: 1, story: 'US1', waits: ['T010'] }),
      item('T012', 'Show who can open the album', { group: 1, story: 'US1', waits: ['T010', 'T011'], unresolved: ['T099'] }),
      item('T020', 'Let the owner take a link back', { group: 2, story: 'US2', waits: ['T011'], waitText: 'after the first release' }),
    ], { current: true, goal: 'People can open an album without an account.', openspec: 'add-export', groups: ['Phase 1: Setup', 'Phase 2: User Story 1 (P1)', 'Phase 3: User Story 2 (P2)'], documents: ['specs/002-share/tasks.md', 'specs/002-share/plan.md', 'specs/002-share/spec.md', 'specs/002-share/contracts/api.md'] }),
    filePlanOf('speckit', 'specs/001-albums', 'Albums', [item('T001', 'Create the album', { state: 'done' }), item('T002', 'List the albums', { state: 'done' })], { documents: ['specs/001-albums/tasks.md'] }),
    filePlanOf('superpowers', 'docs/superpowers/plans/2027-04-01-search.md', 'Search', [
      item('1', 'Index the notes', { state: 'done', evidence: 'steps', steps: [step('Write the failing test', true), step('Build the index', true)] }),
      item('2', 'Answer a query', { evidence: 'steps', steps: [step('Write the failing test', true), step('Rank the results', false), step('Commit', false)], details: [{ name: 'Files', text: 'Modify: src/search.ts' }] }),
      item('3', 'Show the results', { evidence: 'steps', steps: [step('Write the failing test', false), step('Draw the list', false)] }),
    ], { goal: 'Find any note in a moment.', documents: ['docs/superpowers/plans/2027-04-01-search.md', 'docs/superpowers/specs/search.md'] }),
    filePlanOf('omo', '.omo/plans/billing.md', 'Billing', [
      item('1', 'Model an invoice', { state: 'done', group: 0, wave: 1 }),
      item('2', 'Send an invoice by mail', { group: 0, wave: 2, waits: ['1'], details: [{ name: 'Acceptance', text: 'An invoice reaches the inbox.' }] }),
      item('3', 'Remind of an unpaid invoice', { group: 0, wave: 3, waits: ['2'] }),
      item('F1', 'Check the whole plan', { kind: 'verification', group: 1, waits: ['2', '3'] }),
    ], { work: 'paused', current: true, sessions: ['ses_one', 'ses_two'], groups: ['TODOs', 'Final Verification Wave'], documents: ['.omo/plans/billing.md', '.omo/notepads/billing/learnings.md'] }),
    filePlanOf('slim', '.slim/plans/sync.md', 'Sync', [
      item('U1', 'Keep changes on the device', { state: 'unknown', evidence: 'none' }),
      item('U2', 'Send the kept changes', { state: 'unknown', evidence: 'none', waits: ['U1'] }),
      item('U3', 'Settle two changes to one note', { state: 'unknown', evidence: 'none', waits: ['U2'] }),
    ], { documents: ['.slim/plans/sync.md'] }),
    filePlanOf('gsd', '.planning/phases/01-base', 'Phase 1: Base', [
      item('01-01', 'Scaffold the app', { kind: 'plan', state: 'done', evidence: 'summary', wave: 1 }),
      item('01-02', 'Add the first screen', { kind: 'plan', state: 'done', evidence: 'summary', wave: 2, waits: ['01-01'] }),
    ], { verification: 'gaps', goal: 'It runs.', documents: ['.planning/phases/01-base/01-01-PLAN.md', '.planning/phases/01-base/01-02-PLAN.md', '.planning/phases/01-base/01-VERIFICATION.md'] }),
    filePlanOf('gsd', '.planning/phases/02-accounts', 'Phase 2: Accounts', [
      item('02-01', 'Sign in', { kind: 'plan', evidence: 'summary', wave: 1, steps: [step('Write the form', null), step('Look at the form on a phone', null, true)] }),
      item('02-02', 'Reset a password', { kind: 'plan', evidence: 'summary', wave: 2, waits: ['02-01'] }),
      item('02-03', 'Settle the wording', { kind: 'plan', state: 'stopped', evidence: 'summary', wave: 2 }),
    ], { current: true, dependsOn: 'Phase 1', documents: ['.planning/phases/02-accounts/02-01-PLAN.md', '.planning/phases/02-accounts/02-CONTEXT.md'] }),
  ];
}
/** Runs of OmO-Slim's Deepwork: with lanes, with lanes and several documents, with passes alone, and with nothing but a pass. */
export function deepworkPlans(): ProjectPlanReading[] {
  const at = (slug: string, title: string, items: ProjectPlanItem[], over: PlanOver) => filePlanOf('slim', `.slim/deepwork/${slug}`, title, items, { work: 'active', current: true, documents: [`.slim/deepwork/${slug}/progress.md`], ...over });
  const lane = (title: string, text: string) => item(null, title, { state: 'unknown', evidence: 'none', details: [{ name: 'Running lanes', text }] }), pass = (n: number, title: string) => item(`Pass ${n}`, title, { state: 'unknown', evidence: 'none', details: [{ name: 'Pass', text: `Pass ${n}: ${title}` }] });
  const lanes = [
    lane('@fixer Import of old albums', '@fixer Import of old albums: src/import, running, 3 of 5 files'), lane('@designer: Settings screen', '@designer: Settings screen — done, accepted'), lane('Lane C: Names of shared albums', 'Lane C: Names of shared albums (waiting for the import)'),
  ];
  return [
    at('albums', 'Photo albums', lanes, { pass: { name: 'Pass 2: Structure — every flow keeps real data', goal: 'An album survives a restart, and a shared one opens on another device.', next: 'Bring both lanes together, then run the gate of pass 2.' } }),
    at('reading-list', 'Reading list', lanes.slice(0, 2), { pass: { name: 'Pass 1', goal: null, next: 'Look at the empty list on a phone.' }, documents: ['progress.md', 'decisions.md', 'notes.md'].map(name => `.slim/deepwork/reading-list/${name}`) }),
    at('calendar', 'Calendar', [pass(1, 'Sketch'), pass(2, 'Structure'), pass(3, 'Polish')], { pass: { name: null, goal: null, next: 'Run the gate of the pass.' } }),
    at('drafts', 'Kept drafts', [], { pass: { name: 'Pass 3: Polish', goal: 'Nothing jumps while a draft is saved.', next: 'Ask for a last look.' } }),
  ];
}
/** Seven tasks in five steps, the first of them without an arrow. */
export const independentPlan = (): ProjectPlanReading => filePlanOf('speckit', 'specs/004-reminders', 'Reminders', [
  item('T1', 'Choose the wording of a reminder'),
  item('T2', 'Store when a note is due', { state: 'done' }),
  item('T3', 'Find the notes that are due', { waits: ['T2'] }),
  item('T4', 'Show a reminder in the app', { waits: ['T3'] }),
  item('T5', 'Send a reminder by mail', { waits: ['T3'] }),
  item('T6', 'Put a reminder off until later', { waits: ['T4'] }),
  item('T7', 'Test both ways end to end', { waits: ['T5', 'T6'] }),
], { documents: ['specs/004-reminders/tasks.md'] });
export const SAMPLE_TEXTS: Record<string, string> = {
  '.slim/deepwork/drafts/progress.md': 'status: active\nPass 3: Polish\nPass goal: Nothing jumps while a draft is saved.\nNext step: Ask for a last look.\nRunning lanes: none\nConstraints: nothing leaves the device.\n',
  'specs/002-share/spec.md': '# Share an album\n\nA person can open a shared album **without an account**.\n\n- One link for each album\n- The owner can take it back\n',
};
export const sampleWorld = (options: FilePlansOptions = {}) => filePlansWorld(samplePlans(), { texts: SAMPLE_TEXTS, ...options });

const TOKEN = 'sample-root-token-0001', DONE = { complete: true, reasons: [] };
const identity = (name: string, archive: string | null = null) => ({ origin: { kind: 'worktree' }, name, archive });
const summary = (name: string, stage: string, checkedTasks: number, total: number, artifacts = 4) => ({
  identity: identity(name), nameValid: true, stage, artifacts: { done: artifacts, total: 4, skipped: 0, exact: true }, tasks: { tracking: 'tracked', checked: checkedTasks, total, exact: true }, gaps: [],
});
/** The task groups of each change, a heading with its tasks and how many of them are ticked. */
const GROUPS: Record<string, [string, string[], number][]> = {
  'add-export': [['1. Export core', ['Write the exporter', 'Keep the order of the notes', 'Test an empty notebook'], 3], ['2. Export dialog', ['Add the button', 'Choose where to save', 'Show progress', 'Say when it is done'], 1], ['3. Documentation', ['Describe the format', 'Add a screenshot'], 0]],
  'tidy-settings': [['Settings', ['Group the switches', 'Remove the old page'], 2]],
};
const DOCUMENTS = [['proposal', 'proposal.md', 'proposal'], ['specs', 'specs/export/spec.md', 'spec'], ['design', 'design.md', 'design'], ['tasks', 'tasks.md', 'tasks']] as const;
/** One change that is being worked on, one whose documents are still being written, and one archived, read from files. */
export function openspecWorld(over: { stores?: string[]; none?: boolean; /** Only the change that is being worked on. */ single?: boolean; complete?: boolean } = {}) {
  const route = { kind: 'file', reason: 'command-not-found', version: null, limitedToDefaultSchema: true };
  const groupsOf = (name: string) => (GROUPS[name] ?? []).map(([heading, tasks, done]) => ({ heading, tasks, done: over.complete ? tasks.length : done }));
  const counted = (name: string) => groupsOf(name).reduce(([done, total], group) => [done + group.done, total + group.tasks.length], [0, 0]) as [number, number];
  const planning = { ...summary('trim-notes', 'planning', 0, 0, 1), tasks: { tracking: 'not-written', checked: 0, total: null, exact: true } };
  const changes = [summary('add-export', over.complete ? 'complete' : 'in-progress', ...counted('add-export')), ...(over.single ? [] : [planning])];
  const archived = { ...summary('tidy-settings', 'in-progress', 2, 2), identity: identity('tidy-settings', '2027-01-10-tidy-settings'), stage: 'archived' };
  return {
    answer(path: string, body: string): Answer {
      const request = JSON.parse(body) as { archived?: boolean; named?: string; store?: string; identity?: { name: string }; document?: string };
      // A registered repository holds changes of the same names, as its own.
      const own = <T extends { identity: object }>(at: T): T => request.store === undefined ? at : { ...at, identity: { ...at.identity, origin: { kind: 'store', storeId: request.store } } };
      const stores = { state: 'listed', stores: (over.stores ?? []).map(id => ({ id })) };
      if (path === '/v1/openspec/changes') {
        if (over.none) return answer({ route, root: { state: 'no-openspec-folder', token: null }, stores, changes: [], next: null, completeness: DONE });
        const named = request.named === undefined ? changes : changes.filter(at => at.identity.name === request.named);
        return answer({ route, root: { state: 'ready', token: TOKEN }, stores, changes: (request.archived ? [archived] : named).map(own), next: null, completeness: DONE });
      }
      if (path === '/v1/openspec/evidence') return answer({ available: true, reason: null, plans: [], matched: [], unmatched: [], unattached: [], completeness: DONE });
      if (path === '/v1/openspec/document') {
        const file = DOCUMENTS.find(([id]) => `doc-${id}` === request.document)?.[1];
        const lines = file === 'tasks.md' ? groupsOf(request.identity?.name ?? '').flatMap(group => [`## ${group.heading}`, '', ...group.tasks.map((text, at) => `- [${at < group.done ? 'x' : ' '}] ${text}`), '']) : ['# Export notes', '', 'People can take their notes **with them**.', '', '- One file for each notebook', '- Nothing is sent anywhere'];
        return file ? answer({ id: request.document, path: file, text: `${lines.join('\n')}\n`, next: null, shortened: false }) : refuse(404, 'not-found');
      }
      if (path !== '/v1/openspec/change') return refuse(404, 'not-found');
      const found = own([...changes, archived].find(at => at.identity.name === request.identity?.name)!), written = found.artifacts.done;
      const status = (at: number, missing: string[]) => ({ status: at < written ? 'done' : missing.length ? 'blocked' : 'ready', missing: at < written ? [] : missing });
      const needs: [string, string[]][] = [['proposal', []], ['specs', ['proposal']], ['design', ['proposal']], ['tasks', ['specs', 'design']]], open = needs.slice(written).map(([id]) => id);
      let line = 0, number = 0;
      return answer({ route, completeness: DONE, reading: {
        identity: found.identity, nameValid: true, stage: found.stage, gaps: [], taskCounts: found.tasks, schema: { name: 'spec-driven', resolved: true },
        artifacts: needs.map(([id, requires], at) => ({ id, requires, ...status(at, requires.filter(name => open.includes(name))) })), artifactCounts: found.artifacts, applyRequires: ['tasks'], applyMissing: open.includes('tasks') ? ['tasks'] : [],
        taskFiles: [{ file: 'tasks.md', state: written === 4 ? 'read' : 'not-written' }],
        tasks: written === 4 ? groupsOf(found.identity.name).flatMap(({ heading, tasks, done }) => { line += 2; return tasks.map((text, at) => ({ number: ++number, text, textTruncated: false, checked: at < done, file: 'tasks.md', line: ++line, heading })); }) : [],
        documents: DOCUMENTS.map(([id, file, kind], at) => ({ id: `doc-${id}`, path: file, kind, capability: kind === 'spec' ? 'export' : null, artifact: null, state: at < written ? 'listed' : 'not-written' })),
      } });
    },
  };
}
export type OpenSpecWorld = ReturnType<typeof openspecWorld>;
