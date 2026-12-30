// Sub-agents and workflow runs that wait, in the Needs you list and its one count (docs/ui/needs-you.md, Waits OpenChamber shows).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EMPTY_LIVE, type LiveSession, type LiveSnapshot } from '../../ui/shared/live.ts';
import { censusFor, planFacts } from '../../ui/shared/census.ts';
import { needsYouTotal } from '../../ui/shared/inbox.ts';
import { agentsMayMiss, observedWaits } from '../../ui/shared/observed-waits.ts';
import type { PlanDetail, PlanView } from '../../ui/shared/model.ts';
import type { RosterInput } from '../../ui/shared/subagents.ts';
import type { FakeElement } from './fake-page.ts';
import { loadSurface } from './guest.ts';

const directory = '/fixture/Alpha', plan = { id: 'plan-a', key: 'source/plan-a', sourceId: 'source', revision: 3 } as PlanView;
const session = (id: string, parentId: string | null, activity: LiveSession['activity'] = 'idle', createdAt = 0): LiveSession =>
  ({ id, title: `Title ${id}`, projectId: 'alpha', directory, parentId, archivedAt: null, worktree: null, activity, outcome: null, createdAt });
const live = (records: LiveSession[], coverage: 'ready' | 'loading' | 'error' = 'ready'): LiveSnapshot => ({ ...EMPTY_LIVE, projectsState: 'ready', projects: [{ id: 'alpha', name: 'Alpha', directory }],
  sessions: new Map([['alpha', { state: 'ready', records, coverage: [{ directory, state: coverage }] }]]) });
const task = (id: string, assigneeSessionId: string, status = 'working') => ({ kind: 'task', id, title: `Task ${id}`, status, assigneeSessionId });
const roster = (snapshot: LiveSnapshot, items: object[] = []): RosterInput => ({
  surface: 'panel', plan, facts: planFacts(plan, { state: 'ready', value: { revision: 3, items } as unknown as PlanDetail }, 'source'),
  census: censusFor('M', directory, snapshot), runs: null, verified: true, currentSession: 'M',
});
const run = (id: string, state: string, agents: string[] = []): any => ({ id, sessionId: 'M', name: id, description: '', state, attempt: 1, createdAt: 5, startedAt: 6, endedAt: null, currentPhase: 'Review', phases: ['Review', 'Report'],
  agentsTotal: agents.length, agents: agents.map((sessionId, index) => ({ index, sessionId })) });
const panel = (runs: any[], extra: object = {}): any => ({ sessionId: 'M', data: { runs, runsTotal: runs.length, coverage: 'complete' }, outdated: false, opening: null, refused: null, open() {},
  runOf: (id: string) => runs.find(r => r.agents.some((a: any) => a.sessionId === id)) ?? null, ...extra });
const none = { panel: null, mayMiss: false };
const root = session('M', null);

test('waiting sub-agents keep the host\'s order, say what they ask, and name only recorded unfinished tasks', () => {
  const snapshot = live([root, session('new', 'M', 'waiting-question', 9), session('old', 'M', 'waiting-permission', 2), session('deep', 'old', 'waiting-question', 5), session('busy', 'M', 'running', 1)]);
  const waits = observedWaits(roster(snapshot, [task('a', 'old'), task('b', 'old', 'done'), task('c', 'old', 'blocked'), task('d', 'busy')]), none, 'en');
  assert.deepEqual(waits.agents.map(a => [a.sessionId, a.asks, a.tasks, a.openable]), [['old', 'permission', ['Task a', 'Task c'], true], ['deep', 'question', [], true], ['new', 'question', [], true]]);
  assert.deepEqual([waits.count, waits.partial], [3, false]);
  assert.equal(observedWaits(null, none, 'en').count, 0, 'no plan of this installation in scope: no sub-agents');
});

test('runs that wait stay oldest first, and one wait is never two rows', () => {
  const snapshot = live([root, session('asks', 'M', 'waiting-question')]);
  const runs = [run('first', 'waiting', ['asks']), run('second', 'awaiting-approval'), run('third', 'running'), run('fourth', 'waiting', ['elsewhere'])];
  const waits = observedWaits(roster(snapshot), { panel: panel(runs), mayMiss: false }, 'en');
  assert.deepEqual(waits.runs.map(r => r.id), ['second', 'fourth'], 'the run whose own agent asks is told by that agent');
  assert.deepEqual(waits.agents.map(a => [a.sessionId, a.run?.id]), [['asks', 'first']]);
  assert.equal(waits.count, 3);
  assert.deepEqual(observedWaits(null, { panel: panel(runs), mayMiss: false }, 'en').runs.map(r => r.id), ['first', 'second', 'fourth']);
});

test('a source counts as incomplete only while it is read and may lack a wait', () => {
  const partial = (snapshot: LiveSnapshot) => { const r = roster(snapshot); return [agentsMayMiss(r.census, null), observedWaits(r, none, 'en').partial]; };
  assert.deepEqual(partial(live([root])), [false, false]);
  assert.deepEqual(partial(live([root], 'error')), [true, true], 'a directory could not be read');
  assert.deepEqual(partial({ ...EMPTY_LIVE, projectsState: 'loading' }), [true, true]);
  assert.deepEqual(partial({ ...EMPTY_LIVE, projectsState: 'error' }), [false, false], 'refused');
  assert.deepEqual(partial(live([session('other', null)])), [false, false], 'a session the host does not list');
  assert.deepEqual(partial({ ...live([root]), capped: ['alpha'] }), [true, true], 'a project beyond the watched ones');
  assert.equal(observedWaits(null, { panel: null, mayMiss: true }, 'en').partial, true, 'an incomplete list of runs, also an empty one');
});

test('one total: exact only while both sources are, and never a zero', () => {
  const inbox = (needsYou: number, complete = true, availability = 'ready'): any => ({ availability, complete, counts: { needsYou, alsoBlocked: 0 } });
  const total = (m: any, count = 0, partial = false) => { const t = needsYouTotal(m, { count, partial }); return t && `${t.n}${t.exact ? '' : '+'}`; };
  assert.deepEqual([total(inbox(2), 1), total(inbox(2, false), 1), total(inbox(2), 1, true), total(inbox(2), 0, true)], ['3', '3+', '3+', '2+']);
  assert.deepEqual([total(inbox(0), 0, true), total(inbox(0, false)), total(null)], [null, null, null]);
  assert.equal(total(inbox(2, true, 'invalid'), 1), '1+', 'held rows of a failed check are not counted');
  assert.equal(needsYouTotal(inbox(2), null)!.exact, true);
});

const { internals: view } = loadSurface('panel');
const inboxModel = (extra: object = {}) => ({ availability: 'ready', needsYou: [], alsoBlocked: [], counts: { needsYou: 0, alsoBlocked: 0 }, complete: true, captureEnabled: true, ...extra });
const reported = { rowKey: 'r', planKey: 'source/plan-a', plan: 'plan-a', source: 'source', planTitle: 'Plan', coordinatorSessionId: 'M', task: { id: 't', title: 'Pick a photo' }, blocker: { state: 'absent' }, revision: 1, group: 'needs-you', wait: null };
function rail(locale: string, model: object, waits: ReturnType<typeof observedWaits>, workflows: any = null, stale: number | null = null) {
  const opened: string[] = [], overlay = view.createOverlayOwner({ focus: () => true }); overlay.setReading('reading');
  overlay.open({ id: 'needs-you', kind: 'sheet', opener: 'needs-you-toggle' });
  const env = { locale, mono: 0, now: 10, live: EMPTY_LIVE, boundSource: 'source', openSession: (id: string) => { opened.push(id); } };
  const part = view.railInbox({ model, storeId: 'store' }, env, { open() {}, focus() {}, changed() {}, plans: [], state: new view.CompactInbox(), keys: new Set(['source/plan-a']), scopeComplete: true, identity: 'reading', stale, overlay,
    observed: view.observedList(waits, 'panel', env, workflows, { announce() {}, offerSession: false }) });
  return { part, group: part?.group as FakeElement, opened };
}

test('the list keeps reported tasks and observed waits apart, and only reported ones can be hidden', () => {
  const snapshot = live([root, session('asks', 'M', 'waiting-permission')]), workflows = panel([run('plan-the-launch', 'waiting')]);
  const waits = observedWaits(roster(snapshot, [task('a', 'asks')]), { panel: workflows, mayMiss: false }, 'en');
  const { group, opened } = rail('en', inboxModel({ needsYou: [reported], counts: { needsYou: 1, alsoBlocked: 0 } }), waits, workflows);
  assert.equal(group.hook('needs-you-count')!.textContent, '3');
  assert.equal(group.hook('needs-you-reported-heading')!.textContent, 'Reported in plans');
  assert.equal(group.hook('needs-you-observed-heading')!.textContent, 'This session, as shown by OpenChamber');
  const rows = [...group.querySelectorAll('[data-testid="needs-you-observed-row"]')];
  assert.deepEqual(rows.map(r => r.querySelector('.ap-inbox-seen-meta')!.textContent.trim()), ['Sub-agent · Permission · Task: Task a', 'Workflow · Needs your answer · Phase 1 of 2: Review']);
  for (const r of rows) assert.deepEqual([r.querySelector('[data-testid="needs-you-hide"]'), r.querySelector('time')], [null, null]);
  const open = group.hook('needs-you-open-agent-asks')!;
  assert.deepEqual([open.textContent, open.getAttribute('aria-label')], ['Open session', 'Open session Title asks']);
  open.click(); assert.deepEqual(opened, ['asks']);
  assert.equal(group.hook('needs-you-run-open-plan-the-launch')!.getAttribute('aria-label'), 'Open plan-the-launch in Workflows');
  assert.equal(group.hook('needs-you-observed-partial'), null);
});

test('observed waits alone keep the entry; an incomplete zero of theirs does not', () => {
  const quiet = observedWaits(roster(live([root], 'error')), none, 'en'), waits = observedWaits(roster(live([root, session('asks', 'M', 'waiting-question')])), none, 'en');
  assert.equal(rail('en', inboxModel(), quiet).part, null);
  for (const locale of ['en', 'ru', 'zh-CN']) {
    const { group } = rail(locale, inboxModel(), waits);
    assert.equal(group.hook('needs-you-count')!.textContent, '1');
    assert.deepEqual([group.hook('needs-you-empty'), group.hook('needs-you-reported-heading')], [null, null]);
  }
  const unavailable = rail('en', inboxModel({ availability: 'invalid' }), waits);
  assert.equal(unavailable.group.hook('needs-you-count')!.textContent, '1+');
  assert.ok(unavailable.group.hook('needs-you-observed-row')); assert.equal(unavailable.part.alerts.length, 1);
  assert.equal(rail('en', inboxModel({ needsYou: [reported], counts: { needsYou: 1, alsoBlocked: 0 } }), quiet).group.hook('needs-you-observed-partial')!.textContent, 'Some waits may be missing.');
  assert.equal(rail('en', inboxModel(), quiet, null, 5).group.hook('needs-you-empty')!.textContent, 'Nothing found yet that needs you');
});
