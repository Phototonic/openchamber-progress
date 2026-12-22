import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { HOST_READ_PAGES, hostReadProblem, listKnowledge, listWorkflowRuns, openKnowledgePlan, openWorkflowRun, provenEmpty, readKnowledgePlan, watchKnowledge, watchWorkflowRuns } from '../../ui/shared/host-reads.ts';

const flush = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };
const failure = (code: string) => Object.assign(new Error('Synthetic host message'), { code });
const yes = () => true;

// The shapes a real OpenChamber 2.10.2 answers with, under synthetic names.
const A = 'path_synthetic_a', B = 'path_synthetic_b', PLAN = '1ddbc623-73f7-4e00-8750-0677255cdf61';
const plan = (id: string, over: object = {}) => ({ id, title: `Plan ${id}`, source: 'personal', createdAt: 1_797_924_367_408, progress: { done: 2, total: 4 }, sessionId: null, ...over });
const todo = (id: string, over: object = {}) => ({ id, text: `To-do ${id}`, completed: false, createdAt: 1_797_924_367_434, planId: PLAN, dependsOn: [] as string[], ...over });
const knowledge = (projectId: string, over: object = {}): any => ({ kind: 'knowledge', projectId, state: 'ready', plansTotal: 0, todosTotal: 0, complete: true, plans: [], todos: [], ...over });
const listed = (projectId: string, plans: object[], todos: object[] = [], over: object = {}) => knowledge(projectId, { plans, todos, plansTotal: plans.length, todosTotal: todos.length, ...over });
const agent = (index: number, over: object = {}) => ({ index, phase: 'Review', state: 'completed', sessionId: `ses_agent_${index}`, startedAt: 10, endedAt: 20, ...over });
const run = (id: string, over: object = {}) => ({ id, sessionId: 'ses_main', name: 'demo-review', description: 'Synthetic review', state: 'running', attempt: 1, createdAt: 5, startedAt: 6, endedAt: null, currentPhase: 'Review', phases: ['Review', 'Report'], agents: [agent(0)], agentsTotal: 1, ...over });
const runs = (sessionId: string, list: object[] = [], over: object = {}): any => ({ kind: 'workflow-runs', sessionId, state: 'ready', runs: list, runsTotal: list.length, complete: true, ...over });

/** Counts open subscriptions and lets a test answer registrations and push snapshots by hand. */
function fakeHost(options: { manual?: boolean } = {}) {
  const open = new Map<number, string>();
  const calls: { key: number; id: string; push: (s: any) => void; accept: () => void; refuse: (code: string) => void }[] = [];
  const h = { peak: 0, open, calls, projects: { state: 'ready', projects: [{ id: A }, { id: B }] } as any, runsAnswer: async (id: string): Promise<any> => runs(id, [], { state: 'unavailable', complete: false }), asked: 0 };
  const subscribe = (id: string, push: (s: any) => void) => new Promise<() => void>((resolve, reject) => {
    const key = calls.length;
    open.set(key, id); h.peak = Math.max(h.peak, open.size);
    const accept = () => resolve(() => { open.delete(key); });
    calls.push({ key, id, push, accept, refuse: code => { open.delete(key); reject(failure(code)); } });
    if (!options.manual) accept();
  });
  return Object.assign(h, { host: {
    onKnowledge: subscribe, onWorkflowRuns: subscribe,
    listProjects: async () => { h.asked++; return h.projects; },
    listWorkflowRuns: async (id: string) => { h.asked++; return h.runsAnswer(id); },
  } as any });
}

test('a watch holds one slot, ignores the previous project at once and releases on dispose', async () => {
  const h = fakeHost(); let changes = 0;
  const w = watchKnowledge(h.host, () => { changes++; });
  assert.deepEqual({ ...w.current }, { status: 'off', data: null });
  w.follow(A); assert.deepEqual({ ...w.current }, { status: 'loading', data: null }); await flush();
  h.calls[0]!.push(listed(A, [plan(PLAN)], [todo('t1'), todo('t2', { dependsOn: ['t1'] })]));
  assert.equal(w.current.status, 'ready'); assert.equal(w.current.data!.coverage, 'complete');
  assert.deepEqual(w.current.data!.todos[1]!.dependsOn, ['t1']);
  assert.ok(!JSON.stringify(w.current).includes(A), 'a reading never carries the project ID');
  const before = changes; w.follow(A); await flush();
  assert.equal(changes, before, 'the same project again changes nothing');

  w.follow(B); assert.deepEqual({ ...w.current }, { status: 'loading', data: null }, 'nothing of the previous project stays');
  h.calls[0]!.push(listed(A, [plan('late')]));
  assert.equal(w.current.data, null, 'a late snapshot of the previous project is ignored');
  await flush(); assert.deepEqual([...h.open.values()], [B]); assert.equal(h.peak, 1);

  w.follow(null); await flush(); assert.equal(w.current.status, 'off'); assert.equal(h.open.size, 0);
  w.follow(A); await flush(); w.dispose(); await flush();
  assert.equal(h.open.size, 0); assert.equal(h.peak, 1);
  const last = changes; h.calls.at(-1)!.push(listed(A, [plan(PLAN)])); w.follow(B); w.restart(); await flush();
  assert.equal(changes, last); assert.equal(h.open.size, 0);
});

test('a registration the host answers late is released, and only the newest project registers after it', async () => {
  const h = fakeHost({ manual: true }); const w = watchKnowledge(h.host, () => {});
  w.follow(A); await flush(); w.follow(B); w.follow(A); w.follow(B); await flush();
  assert.equal(h.calls.length, 1, 'the next registration waits for the slot');
  h.calls[0]!.accept(); await flush();
  assert.deepEqual(h.calls.map(c => c.id), [A, B]); assert.equal(h.peak, 1);
  w.dispose(); h.calls[1]!.accept(); await flush(); assert.equal(h.open.size, 0);
});

test('restart keeps the last data as not current, and a failed read keeps it too', async () => {
  const h = fakeHost(); const w = watchKnowledge(h.host, () => {});
  w.follow(A); await flush(); h.calls[0]!.push(listed(A, [plan(PLAN)]));
  w.restart(); assert.equal(w.current.status, 'loading'); assert.equal(w.current.data!.plans.length, 1);
  await flush(); assert.equal(h.peak, 1);
  h.calls[1]!.push(knowledge(A, { state: 'loading', complete: false }));
  assert.equal(w.current.status, 'loading'); assert.equal(w.current.data!.plans.length, 1);
  h.calls[1]!.push(listed(A, [plan('kept')], [], { state: 'error', complete: false }));
  assert.equal(w.current.status, 'failed'); assert.equal(w.current.data!.plans[0]!.id, 'kept', 'the host kept newer data');
  h.calls[1]!.push(knowledge(A, { state: 'error', complete: false })); await flush();
  assert.equal(w.current.status, 'failed'); assert.equal(w.current.data!.plans[0]!.id, 'kept');
  assert.equal(h.open.size, 1, 'a failure of a registered project keeps the subscription');
  h.calls[1]!.push(listed(A, [])); assert.ok(provenEmpty(w.current));
});

test('a removed project is told apart from a failed read and gives its slot back', async () => {
  const h = fakeHost(); const w = watchKnowledge(h.host, () => {});
  w.follow(A); await flush(); h.calls[0]!.push(listed(A, [plan(PLAN)]));
  h.projects = { state: 'loading', projects: [] };
  h.calls[0]!.push(knowledge(A, { state: 'error', complete: false })); await flush();
  assert.equal(w.current.status, 'failed', 'an unread project list proves nothing');
  h.projects = { state: 'ready', projects: [{ id: B }] };
  h.calls[0]!.push(knowledge(A, { state: 'error', complete: false })); await flush();
  assert.deepEqual({ ...w.current }, { status: 'missing', data: null }); assert.equal(h.open.size, 0);
  w.restart(); await flush(); h.calls[1]!.push(listed(A, [plan(PLAN)]));
  assert.equal(w.current.status, 'ready', 'the project came back');
});

test('workflows switched off, no runs and a removed session are three different readings', async () => {
  const h = fakeHost(); const w = watchWorkflowRuns(h.host, () => {});
  w.follow('ses_main'); await flush();
  h.calls[0]!.push(runs('ses_main', [], { state: 'unavailable', complete: false })); await flush();
  assert.deepEqual({ ...w.current }, { status: 'unavailable', data: null }); assert.ok(!provenEmpty(w.current));
  assert.equal(h.open.size, 1, 'the subscription stays, so switching workflows on is seen');
  h.calls[0]!.push(runs('ses_main')); assert.ok(provenEmpty(w.current));
  h.calls[0]!.push(runs('ses_main', [run('wf_1')])); assert.equal(w.current.data!.runs[0]!.name, 'demo-review');
  assert.ok(!('sessionId' in w.current.data!.runs[0]!));
  h.runsAnswer = async () => { throw failure('NOT_FOUND'); };
  h.calls[0]!.push(runs('ses_main', [], { state: 'unavailable', complete: false })); await flush();
  assert.deepEqual({ ...w.current }, { status: 'missing', data: null }); assert.equal(h.open.size, 0);
});

test('a slow answer about a removed session cannot replace what arrived since', async () => {
  const h = fakeHost(); const w = watchWorkflowRuns(h.host, () => {});
  let refuse!: (e: Error) => void; h.runsAnswer = () => new Promise((_, reject) => { refuse = reject; });
  w.follow('ses_main'); await flush();
  h.calls[0]!.push(runs('ses_main', [], { state: 'unavailable', complete: false })); await flush();
  h.calls[0]!.push(runs('ses_main', [run('wf_1')])); refuse(failure('NOT_FOUND')); await flush();
  assert.equal(w.current.status, 'ready'); assert.equal(h.open.size, 1);
});

test('refused registrations name the reason without the host message', async () => {
  for (const [code, status] of [['NOT_GRANTED', 'not-approved'], ['UNSUPPORTED', 'unsupported'], ['NOT_FOUND', 'missing'], ['HOST_REJECTED', 'failed'], ['HOST_TIMEOUT', 'failed']] as const) {
    const h = fakeHost({ manual: true }); const w = watchWorkflowRuns(h.host, () => {});
    w.follow('ses_main'); await flush(); h.calls[0]!.refuse(code); await flush();
    assert.deepEqual({ ...w.current }, { status, data: null }, code); assert.equal(h.open.size, 0);
  }
  assert.equal(hostReadProblem(new Error('no code')), 'failed'); assert.equal(hostReadProblem(undefined), 'failed');
});

test('coverage separates missing entries from entries the host cannot vouch for', async () => {
  const one = async (snapshot: any) => (await listKnowledge({ listKnowledge: async () => snapshot } as any, A, yes))!;
  assert.equal((await one(listed(A, [plan(PLAN)]))).data!.coverage, 'complete');
  const unreadableFolder = await one(listed(A, [], [], { complete: false }));
  assert.equal(unreadableFolder.data!.coverage, 'unproven'); assert.ok(!provenEmpty(unreadableFolder));
  const malformed = await one(listed(A, [plan(PLAN), plan('', {}), { id: 'x', title: 7 }], [todo('t', { completed: 'yes' })]));
  assert.equal(malformed.data!.coverage, 'partial'); assert.deepEqual(malformed.data!.plans.map(p => p.id), [PLAN]);
  const odd = await one(listed(A, [plan(PLAN, { title: 'x'.repeat(5000), progress: { done: 5, total: 2 } })]));
  assert.equal(odd.data!.plans[0]!.progress, null); assert.equal(odd.data!.plans[0]!.title.length, 300);
  const manyAgents = (await listWorkflowRuns({ listWorkflowRuns: async () => runs('ses_main', [run('wf_1', { agentsTotal: 120 })], { complete: false }) } as any, 'ses_main', yes))!;
  assert.equal(manyAgents.data!.coverage, 'unproven'); assert.equal(manyAgents.data!.runs[0]!.agentsTotal, 120);
});

test('full reads join pages, bound them and say when a list is incomplete', async () => {
  const all = (n: number) => Array.from({ length: n }, (_, i) => plan(`p${i}`));
  const pager = (counts: number[]) => { const offsets: number[] = []; return { offsets, listKnowledge: async (id: string, o: any = {}) => {
    const at = o.plansOffset ?? 0, n = counts[Math.min(offsets.length, counts.length - 1)]!; offsets.push(at);
    return knowledge(id, { plans: all(n).slice(at, at + 200), plansTotal: n, todosTotal: 1, todos: at ? [] : [todo('t')], complete: false });
  } } as any; };
  const steady = pager([205]); const both = (await listKnowledge(steady, A, yes))!;
  assert.deepEqual(steady.offsets, [0, 200]); assert.equal(both.data!.plans.length, 205); assert.equal(both.data!.todos.length, 1);
  assert.equal(both.data!.coverage, 'unproven');
  const moving = (await listKnowledge(pager([205, 206]), A, yes))!;
  assert.equal(moving.data!.coverage, 'partial'); assert.equal(moving.data!.plans.length, 200);
  const huge = pager([5000]); const bounded = (await listKnowledge(huge, A, yes))!;
  assert.equal(huge.offsets.length, HOST_READ_PAGES); assert.equal(bounded.data!.plans.length, HOST_READ_PAGES * 200); assert.equal(bounded.data!.coverage, 'partial');

  const history = Array.from({ length: 130 }, (_, i) => run(`wf_${i}`));
  const paged = (await listWorkflowRuns({ listWorkflowRuns: async (id: string, o: any = {}) => {
    const end = 130 - (o.runsOffset ?? 0); return runs(id, history.slice(Math.max(0, end - 100), end), { runsTotal: 130, complete: false });
  } } as any, 'ses_main', yes))!;
  assert.deepEqual(paged.data!.runs.map(r => r.id), history.map(r => r.id), 'creation order across pages');
});

test('a later page that fails keeps the first as partial; a lost permission or project does not', async () => {
  const second = (outcome: () => Promise<any>) => { let n = 0; return listKnowledge({ listKnowledge: async (id: string) => n++ ? outcome() : knowledge(id, { plans: Array.from({ length: 200 }, (_, i) => plan(`p${i}`)), plansTotal: 300, complete: false }) } as any, A, yes); };
  const kept = (await second(async () => { throw failure('HOST_UNAVAILABLE'); }))!;
  assert.equal(kept.status, 'failed', 'the reader of a full list can keep that one and ask again'); assert.equal(kept.data!.coverage, 'partial');
  assert.deepEqual(await second(async () => { throw failure('NOT_GRANTED'); }), { status: 'not-approved', data: null });
  assert.deepEqual(await second(async () => { throw failure('NOT_FOUND'); }), { status: 'missing', data: null });
});

test('one-off reads give nothing once the project on screen changed', async () => {
  let current = true, answer!: (v: any) => void;
  const host = { listKnowledge: () => new Promise(r => { answer = r; }), readKnowledgePlan: () => new Promise(r => { answer = r; }) } as any;
  const list = listKnowledge(host, A, () => current); await flush(); current = false; answer(listed(A, [plan(PLAN)]));
  assert.equal(await list, null);
  current = true; const text = readKnowledgePlan(host, A, PLAN, () => current); current = false; answer({ id: PLAN, title: 'T', body: 'b' });
  assert.equal(await text, null);
});

test('plan text and opening report plain outcomes', async () => {
  const read = (f: () => Promise<any>) => readKnowledgePlan({ readKnowledgePlan: f } as any, A, PLAN, yes);
  assert.deepEqual(await read(async () => ({ id: PLAN, title: 'Release plan', body: '- [x] First' })), { status: 'ready', title: 'Release plan', body: '- [x] First' });
  assert.deepEqual(await read(async () => { throw failure('FILE_TOO_LARGE'); }), { status: 'too-large' });
  assert.deepEqual(await read(async () => { throw failure('NOT_FOUND'); }), { status: 'missing' });
  const opened = (code?: string) => async () => { if (code) throw failure(code); };
  for (const [code, result] of [[undefined, 'opened'], ['HOST_REJECTED', 'refused'], ['NO_DIRECTORY', 'no-chat'], ['NOT_FOUND', 'missing'], ['UNSUPPORTED', 'unsupported'], ['NOT_GRANTED', 'not-approved'], ['HOST_TIMEOUT', 'failed']] as const) {
    assert.equal(await openKnowledgePlan({ openKnowledgePlan: opened(code) } as any, A, PLAN), result);
    assert.equal(await openWorkflowRun({ openWorkflowRun: opened(code) } as any, 'ses_main', 'wf_1'), result);
  }
});

// Recorded from a real OpenChamber 2.10.2 with synthetic projects and a scripted provider; IDs and paths are replaced.
const recorded = (name: string) => JSON.parse(readFileSync(new URL(`../fixtures/host-reads/${name}.json`, import.meta.url), 'utf8'));

test('snapshots recorded from a real host are read whole and unchanged', async () => {
  const knowledgeSample = recorded('knowledge-mixed'), runsSample = recorded('workflows-main');
  const k = (await listKnowledge({ listKnowledge: async () => knowledgeSample } as any, knowledgeSample.projectId, yes))!;
  assert.equal(k.data!.coverage, 'complete');
  assert.deepEqual([k.data!.plans, k.data!.todos], [knowledgeSample.plans, knowledgeSample.todos]);
  const r = (await listWorkflowRuns({ listWorkflowRuns: async () => runsSample } as any, runsSample.sessionId, yes))!;
  assert.equal(r.data!.coverage, 'complete');
  assert.deepEqual(r.data!.runs, runsSample.runs.map(({ sessionId, ...rest }: any) => rest));
  assert.ok(!JSON.stringify([k, r]).includes(knowledgeSample.projectId));
});
