import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EMPTY_LIVE, type LiveSnapshot } from '../../ui/shared/live.ts';
import { arrangeRuns, missingRuns, phaseOf, WorkflowRuns } from '../../ui/shared/workflow-runs.ts';

const flush = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };
const failure = (code: string) => Object.assign(new Error('Synthetic host message'), { code });
const run = (id: string, state = 'running', over: object = {}): any => ({ id, sessionId: 'M', name: id, description: '', state, attempt: 1, createdAt: 5, startedAt: 6, endedAt: ['running', 'waiting', 'awaiting-approval'].includes(state) ? null : 20, currentPhase: 'Review', phases: ['Review', 'Report'], agents: [], agentsTotal: 0, ...over });
const live = (...ids: string[]) => ({ ...EMPTY_LIVE, sessions: new Map([['alpha', { records: ids.map(id => ({ id })) }]]) }) as unknown as LiveSnapshot;

function start(answers: Record<string, any[] | string>) {
  const open: string[] = [], asked: string[] = [], opens: { id: string; settle: (code?: string) => void }[] = [];
  let changes = 0;
  const host: any = {
    onWorkflowRuns: async (id: string, push: (s: any) => void) => {
      asked.push(id);
      const answer = answers[id]!;
      if (typeof answer === 'string') throw failure(answer);
      open.push(id);
      queueMicrotask(() => push({ kind: 'workflow-runs', sessionId: id, state: 'ready', runs: answer, runsTotal: answer.length, complete: true }));
      return () => { open.splice(open.indexOf(id), 1); };
    },
    listWorkflowRuns: async () => { throw failure('NOT_FOUND'); },
    openWorkflowRun: (_: string, id: string) => new Promise<void>((resolve, reject) => opens.push({ id, settle: code => code ? reject(failure(code)) : resolve() })),
  };
  return { runs: new WorkflowRuns(host, () => { changes++; }), open, asked, opens, answers, changes: () => changes };
}

test('waiting, then running, then the run that ended last; the rest is folded', () => {
  const list = [run('a', 'completed', { endedAt: 90 }), run('b', 'waiting'), run('c', 'failed'), run('d'), run('e', 'declined', { endedAt: null, createdAt: 80 }), run('f', 'awaiting-approval'), run('g')];
  const { shown, earlier } = arrangeRuns(list);
  assert.deepEqual([shown, earlier].map(l => l.map(r => r.id)), [['f', 'b', 'g', 'd', 'a'], ['e', 'c']]);
  assert.deepEqual(arrangeRuns([]), { shown: [], earlier: [] });
});

test('a phase number needs one place in a list that is not cut', () => {
  assert.deepEqual(phaseOf(run('a')), { name: 'Review', number: 1, of: 2 });
  assert.equal(phaseOf(run('a', 'completed')), null);
  assert.equal(phaseOf(run('a', 'running', { currentPhase: null })), null);
  for (const phases of [[], ['Review'], ['Review', 'Review'], ['Other', 'Report'], ['Review', ...Array.from({ length: 99 }, (_, i) => `P${i}`)]]) assert.equal(phaseOf(run('a', 'failed', { phases }))!.number, null);
});

test('what a list lacks is counted only when it can be', () => {
  assert.equal(missingRuns({ runs: [1], runsTotal: 1, coverage: 'complete' }), null);
  assert.deepEqual(missingRuns({ runs: [1], runsTotal: 3, coverage: 'partial' }), { kind: 'counted', shown: 1, total: 3 });
  assert.deepEqual(missingRuns({ runs: [1], runsTotal: 1, coverage: 'unproven' }), { kind: 'unknown' });
});

test('only a session with runs has a panel, and a restart registers for the session that is painted next', async () => {
  const h = start({ M: [run('a')], B: [], X: 'NOT_GRANTED' });
  h.runs.follow('M', EMPTY_LIVE); assert.equal(h.changes(), 0, 'following asks for no paint of its own'); assert.equal(h.runs.panel(), null);
  await flush(); assert.equal(h.runs.panel()!.sessionId, 'M');
  const old = h.runs.panel()!;
  h.runs.restart(); h.runs.follow('B', EMPTY_LIVE); await flush();
  assert.deepEqual(h.asked, ['M', 'B'], 'the old session is not asked again');
  assert.equal(h.runs.panel(), null); assert.deepEqual(h.open, ['B']);
  old.open('a', () => assert.fail('a control of the old session does nothing')); assert.equal(h.opens.length, 0);
  h.runs.restart(); h.runs.follow('B', EMPTY_LIVE); await flush(); assert.deepEqual(h.asked, ['M', 'B', 'B']);
  h.runs.follow('X', EMPTY_LIVE); await flush(); assert.equal(h.runs.panel(), null); assert.deepEqual(h.open, []);
  h.runs.follow('M', EMPTY_LIVE); await flush(); h.runs.dispose(); await flush(); assert.deepEqual(h.open, []);
});

test('a new account, store or binding ends the runs read before, and a reply to them, for the same session too', async () => {
  const h = start({ M: [run('old')] });
  h.runs.follow('M', EMPTY_LIVE); await flush();
  let done = 0; h.runs.panel()!.open('old', () => { done++; });
  const before = h.changes(); h.answers.M = [run('new')]; h.runs.reset();
  assert.equal(h.runs.panel(), null, 'gone at once'); assert.equal(h.changes(), before + 1, 'and repainted');
  h.opens[0]!.settle('NOT_FOUND'); await flush(); assert.equal(done, 0);
  h.runs.follow('M', EMPTY_LIVE); await flush();
  assert.deepEqual(h.runs.panel()!.data.runs.map(r => r.id), ['new']); assert.equal(h.runs.panel()!.refused, null);
  assert.deepEqual(h.open, ['M']); assert.deepEqual(h.asked, ['M', 'M']);
  h.runs.dispose(); await flush(); assert.deepEqual(h.open, []);
});

test('a session the host does not know is asked again once each time it is listed', async () => {
  const h = start({ M: 'NOT_FOUND' });
  const paint = async (l: LiveSnapshot) => { h.runs.follow('M', l); await flush(); };
  await paint(live()); await paint(live()); assert.equal(h.asked.length, 1);
  await paint(live('M')); await paint(live('M')); await paint(live('M')); assert.equal(h.asked.length, 2);
  await paint(live()); h.answers.M = [run('a')]; await paint(live('M')); assert.equal(h.asked.length, 3); assert.ok(h.runs.panel());
});

test('a failed read is tried again when the frame is shown, a refused one is not', async () => {
  const h = start({ M: 'HOST_REJECTED' });
  h.runs.follow('M', EMPTY_LIVE); await flush();
  h.runs.visible(); await flush(); assert.deepEqual(h.asked, ['M', 'M']);
  h.answers.B = 'NOT_GRANTED'; h.runs.follow('B', EMPTY_LIVE); await flush(); h.runs.visible(); await flush(); assert.deepEqual(h.asked, ['M', 'M', 'B']);
});

test('only what can look different is reported: a restart on an unchanged, failing or refusing host repaints nothing', async () => {
  const h = start({ M: [run('a')], B: [], X: 'NOT_GRANTED' });
  const again = async (id: string) => { const before = h.changes(); h.runs.follow(id, EMPTY_LIVE); await flush(); h.runs.restart(); h.runs.follow(id, EMPTY_LIVE); await flush(); return h.changes() - before; };
  assert.equal(await again('M'), 1, 'the runs that arrived, once');
  h.answers.M = 'HOST_REJECTED'; assert.equal(await again('M'), 1); assert.equal(h.runs.panel()!.outdated, true);
  h.runs.visible(); assert.equal(h.runs.panel()!.outdated, true, 'asking again does not make the list current'); await flush();
  assert.equal(await again('M'), 0);
  h.answers.M = [run('a')]; assert.equal(await again('M'), 1); assert.equal(h.runs.panel()!.outdated, false);
  assert.equal(await again('B'), 0); assert.equal(await again('X'), 0);
});

test('opening runs once at a time; a refusal stays with its run and a late one is dropped', async () => {
  const h = start({ M: [run('a'), run('b')], B: [run('c')] }), heard: string[] = [];
  h.runs.follow('M', EMPTY_LIVE); await flush();
  h.runs.panel()!.open('a', r => heard.push(r)); h.runs.panel()!.open('b', r => heard.push(r));
  assert.deepEqual(h.opens.map(o => o.id), ['a']); assert.equal(h.runs.panel()!.opening, 'a');
  h.opens[0]!.settle('HOST_REJECTED'); await flush();
  assert.deepEqual(h.runs.panel()!.refused, { runId: 'a', result: 'refused' }); assert.equal(h.runs.panel()!.opening, null);
  h.runs.panel()!.open('b', r => heard.push(r)); assert.equal(h.runs.panel()!.refused, null);
  h.opens[1]!.settle(); await flush(); assert.equal(h.runs.panel()!.refused, null); assert.deepEqual(heard, ['refused']);
  h.runs.panel()!.open('a', r => heard.push(r)); h.runs.follow('B', EMPTY_LIVE); h.opens[2]!.settle('UNSUPPORTED'); await flush();
  assert.equal(h.runs.panel()!.refused, null); assert.deepEqual(heard, ['refused']);
});

test('an agent session finds its run by exact ID only', async () => {
  const agent = (sessionId: string | null) => ({ index: 0, phase: null, state: 'running', sessionId, startedAt: 1, endedAt: null });
  const h = start({ M: [run('a', 'running', { agents: [agent('C1')], agentsTotal: 1 }), run('C2', 'running', { agents: [agent(null)], agentsTotal: 1 })] });
  h.runs.follow('M', EMPTY_LIVE); await flush();
  const { runOf } = h.runs.panel()!;
  assert.deepEqual([runOf('C1')?.id, runOf('C2'), runOf('c1')], ['a', null, null]);
});
