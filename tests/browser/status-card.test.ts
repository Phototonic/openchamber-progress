import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as model from '../../ui/shared/model.ts';
import type { InterfaceLanguage } from '../../ui/shared/i18n.ts';
import { parsePlansPage } from '../../ui/shared/adapter.ts';
import * as planStatus from '../../ui/shared/plan-status.ts';
import * as childProgress from '../../ui/shared/child-plan-progress.ts';
import type { FakeElement } from './fake-page.ts';
import { loadSurface, viewContext } from './guest.ts';
import { at, plansPage, summary, S } from './fixtures.ts';

const plan = parsePlansPage(JSON.stringify(plansPage([summary('status', [
  { id: 'W', title: 'Build', kind: 'task', status: 'working' },
  { id: 'D', title: 'Prepare', kind: 'task', status: 'done' },
])]))).data[0];

function harness() {
  let options: any;
  const { page, hooks: spec } = loadSurface('status', { stubs: {
    '@openchamber/sdk/ui': real => ({ mountSelect(holder: FakeElement, given: unknown) { options = given; return real.mountSelect(holder, given); } }),
  }, state: { rosterFor: (v: any) => v.runs?.roster ?? null } });
  const opens: string[] = [];
  let invalidations = 0;
  const vc = viewContext({
    ui: spec.initialUi(), identity: 'test', session: { id: S.M }, directory: '/fixture/Alpha',
    read: { plans: [plan], binding: { verified: true }, captureEnabled: true, truncated: false },
    env: { now: Date.parse(at(0)), boundSource: plan.sourceId },
    host: { openSurface: async (surface: string) => { opens.push(surface); } },
    invalidate: () => { invalidations++; },
  });
  const paint = () => { const root = page.el('main'); page.body.replaceChildren(root); spec.paint(root, vc); return root as FakeElement; };
  return { vc, paint, opens, options: () => options, refresh: () => spec.refreshed?.(vc), invalidations: () => invalidations };
}

test('unchanged successful refresh reevaluates the one-hour age boundary once', () => {
  const h = harness(), unchanged = h.vc.read;
  h.vc.env.now = Date.parse(plan.reportedAt) + 3_600_000;
  assert.equal(h.paint().hook('status-stale-time'), null);
  h.refresh();
  assert.equal(h.invalidations(), 0, 'the exact one-hour boundary is not old');
  h.vc.env.now++;
  h.refresh();
  assert.equal(h.invalidations(), 1, 'unchanged progress must invalidate when age visibility changes');
  assert.ok(h.paint().hook('status-stale-time'));
  h.refresh();
  assert.equal(h.invalidations(), 1, 'later unchanged polls do not keep repainting');
  assert.equal(h.vc.read, unchanged, 'the transition requires no changed progress data');
  h.vc.env.now--;
  h.refresh();
  assert.equal(h.invalidations(), 2, 'a clock correction also removes obsolete age visibility');
  assert.equal(h.paint().hook('status-stale-time'), null);
});

test('five compact rows retain whole-plan summary without old rows or fresh timestamps', () => {
  const h = harness(), root = h.paint();
  assert.equal(root.hook('counts')?.dataset.total, '2');
  assert.match(root.hook('progress-bar')!.getAttribute('aria-label')!, /1.*2.*remaining/i);
  assert.equal(root.hook('status-stale-time'), null);
  for (const id of ['current-work', 'more-plans', 'subagent-activity', 'state-chip', 'incomplete-counts']) assert.equal(root.hook(id), null);
  assert.equal(root.hook('status-activity'), null, 'no invented activity when every known count is zero');
});

test('compact child totals qualify partial coverage and reflect only the visible inbox request', () => {
  const h = harness();
  const child = { plan:'tracking',observed:{ done:2,total:3,revision:2,cleanupRev:0,blocked:true } };
  const other = { plan:'verify',observed:{ done:1,total:2,revision:1,cleanupRev:0,blocked:false } };
  h.vc.read.plans = [{ ...plan,childPlans:{ coverage:'partial',plans:[child,other,{ plan:'absent',observed:null }] } }];
  const request = { source:plan.sourceId, plan:child.plan, planKey:`${plan.sourceId}/${child.plan}`, revision:2, cleanupRev:0,
    task:{ id:'review' }, blocker:{ state:'reported',reportedRevision:1 } };
  let hidden = false;
  h.vc.inbox = {
    model:{ availability:'ready',needsYou:[request],alsoBlocked:[],counts:{ needsYou:1,alsoBlocked:0 },complete:true },
    device:{ hidden:() => hidden },storeId:'store',
  };
  const paint = () => {
    h.vc.env.childNeedsYou = childProgress.childAttention(h.vc.inbox);
    return h.paint();
  };
  const root = paint();
  assert.equal(root.hook('status-child-plans')?.textContent,'Child plans: 3/5 · Partial · Needs you');
  assert.equal(root.hook('state-word')?.dataset.status,'in-progress');
  assert.equal(root.hook('counts')?.dataset.total,'2');
  assert.equal(root.hook('needs-you-count'),null,'no extra in-scope count from the parent');
  request.revision--;
  assert.equal(paint().hook('status-child-plans')?.textContent,'Child plans: 3/5 · Partial · Blocked');
  request.revision++;
  hidden = true;
  assert.equal(paint().hook('status-child-plans')?.textContent,'Child plans: 3/5 · Partial · Blocked');
});

test('only active reports older than one hour show time; recording off takes its place', () => {
  const h = harness();
  h.vc.env.now = Date.parse(plan.reportedAt) + 3_600_000;
  assert.equal(h.paint().hook('status-stale-time'), null, 'one-hour boundary');
  h.vc.env.now++;
  assert.ok(h.paint().hook('status-stale-time'));
  h.vc.read.captureEnabled = false;
  const off = h.paint();
  assert.ok(off.hook('capture-off')); assert.equal(off.hook('status-stale-time'), null);
  for (const lifecycle of ['completed', 'cancelled', 'failed']) {
    h.vc.read.plans = [{ ...plan, lifecycle }];
    h.vc.read.captureEnabled = true;
    const root = h.paint();
    assert.equal(root.hook('status-stale-time'), null);
    const word = root.hook('state-word')!;
    assert.equal(word.textContent, ({ completed: 'Done', cancelled: 'Cancelled', failed: 'Failed' } as Record<string, string>)[lifecycle]);
    assert.equal(word.parentElement, root.hook('counts')!.parentElement, 'the outcome leads the count on its row');
    assert.equal(root.hook('status-activity'), null, 'the outcome is not repeated as activity');
    for (const label of new Set([word.textContent, model.lifecycleLabel(lifecycle as model.PlanView['lifecycle'], 'en')])) {
      assert.equal(root.textContent.split(label).length - 1, label === word.textContent ? 1 : 0, `${label} shown once at most`);
    }
  }
});

test('the word reads the featured plan, not the session Needs you count', () => {
  const h = harness();
  const a = { ...plan, lifecycle: 'active' as const, working: [] }, b = { ...a, key: `${plan.sourceId}/b`, id: 'b', title: 'Plan B' };
  h.vc.read.plans = [a, b];
  const request = {
    rowKey: `${a.key}/review`, planKey: a.key, plan: a.id, source: a.sourceId, planTitle: a.title, revision: a.revision, structuralRevision: a.structuralRevision,
    cleanupRev: 0, coordinatorSessionId: S.M, mainSessionKind: 'top-level', task: { id: 'review', title: 'Review' }, ancestors: [], omittedAncestors: 0, wait: null,
    group: 'needs-you', blocker: { state: 'reported', category: 'review', reporterSessionId: S.M, reportedRevision: a.revision, reason: null, nextAction: null },
  };
  let hidden = false;
  h.vc.inbox = {
    model: { availability: 'ready', needsYou: [request], alsoBlocked: [], counts: { needsYou: 1, alsoBlocked: 0 }, complete: true },
    device: { hidden: () => hidden }, storeId: 'store',
  };
  const choose = (key: string) => { h.paint(); h.options().onChange(key); return h.paint(); };
  const words = (root: FakeElement) => ({ word: root.hook('state-word')?.textContent, total: root.hook('counts')?.dataset.total, needs: root.hook('needs-you-count')?.dataset.count });
  assert.deepEqual(words(choose(a.key)), { word: 'Waiting for you', total: '2', needs: '1' });
  assert.deepEqual(words(choose(b.key)), { word: 'In progress', total: '2', needs: '1' }, 'the session count stays while B has no request');
  // Hidden on this device: A's request no longer waits, but its task stays blocked in matching detail.
  hidden = true;
  h.vc.detail = (p: model.PlanView) => ({ state: 'ready', value: { key: p.key, revision: p.revision, contributions: [], links: [], items: [
    { kind: 'task', id: 'D', title: 'Prepare', status: 'done' }, { kind: 'task', id: 'review', title: 'Review', status: 'blocked' },
  ] } });
  h.vc.detailPlan = (p: model.PlanView) => p;
  assert.deepEqual(words(choose(a.key)), { word: 'Blocked', total: '2', needs: undefined });
  for (const locale of ['ru', 'zh-CN']) {
    h.vc.env.locale = locale;
    assert.equal(h.paint().hook('state-word')!.textContent, planStatus.planStatusLabel('blocked', locale as InterfaceLanguage));
  }
});

test('an unchanged successful refresh turns In progress into Idle at seven days, once', () => {
  const h = harness();
  h.vc.env.now = Date.parse(plan.reportedAt) + 7 * 86_400_000 - 1;
  assert.equal(h.paint().hook('state-word')!.dataset.status, 'in-progress');
  h.refresh();
  assert.equal(h.invalidations(), 0);
  h.vc.env.now++;
  h.refresh();
  assert.equal(h.invalidations(), 1, 'crossing seven days repaints without a new report');
  assert.equal(h.paint().hook('state-word')!.dataset.status, 'idle');
  h.refresh();
  assert.equal(h.invalidations(), 1, 'later unchanged polls do not keep repainting');
});

/** The host lists the selected session and one child of it. */
const listed = (activity: string) => ({ projectsState: 'ready', projects: [{ id: 'alpha', name: 'Alpha', directory: '/fixture/Alpha' }], worktrees: new Map(), capped: [], seq: 0,
  sessions: new Map([['alpha', { state: 'ready', coverage: [{ directory: '/fixture/Alpha', state: 'ready' }], records: [S.M, 'child'].map((id, i) => (
    { id, title: id, projectId: 'alpha', directory: '/fixture/Alpha', parentId: i ? S.M : null, archivedAt: null, worktree: null, activity: i ? activity : 'idle', outcome: null })) }]]) });
const request = (id: string, planKey = plan.key) => ({ planKey, source: plan.sourceId, plan: plan.id, task: { id }, blocker: { state: 'reported', reportedRevision: 1 } });

test('running is a roster fact, not a task-working count, and a sub-agent that waits is in the one Needs you count', () => {
  const h = harness();
  const child = { sessionId: 'child', title: 'child', ran: { kind: 'waiting' }, now: null, accepted: null, openable: true };
  const roster = { featured: [child], earlier: [], livePartial: false, summary: [
    { kind: 'waiting', text: '1 waiting for you' }, { kind: 'running', text: '2+ running' }, { kind: 'finished', text: '9 finished' },
  ] };
  h.vc.live = listed('waiting-question');
  h.vc.runs = () => ({ roster });
  h.vc.inbox = { model: { availability: 'ready', needsYou: [request('visible')], alsoBlocked: [], counts: { needsYou: 1, alsoBlocked: 0 }, complete: true }, storeId: 'store' };
  assert.equal(h.paint().hook('status-activity')!.textContent, '2+ running · 2 needs you');
  roster.livePartial = true;
  assert.equal(h.paint().hook('needs-you-count')!.textContent, '2+ needs you', 'either source can make it a lower bound');
  h.vc.inbox.model = { ...h.vc.inbox.model, availability: 'invalid', needsYou: [], counts: { needsYou: 0, alsoBlocked: 0 } };
  roster.livePartial = false;
  const root = h.paint();
  assert.equal(root.hook('needs-you-count')!.textContent, '1+ needs you', 'a failed plan check hides no wait');
  assert.ok(root.hook('status-inbox-error'));
});

test('Needs you is scoped across session plans and hidden before counting; zero has no badge', () => {
  const h = harness();
  h.vc.live = listed('idle');
  const row = request;
  h.vc.inbox = {
    model: { availability: 'ready', needsYou: [row('visible'), row('hidden'), row('foreign', 'other/key')], alsoBlocked: [], counts: { needsYou: 3, alsoBlocked: 0 }, complete: true },
    device: { hidden: (key: string) => key.includes('"hidden"') }, storeId: 'store',
  };
  let root = h.paint();
  assert.equal(root.hook('needs-you-count')!.dataset.count, '1');
  assert.equal(root.hook('needs-you-count')!.textContent, '1 needs you');
  root.querySelector('[data-testid="needs-you-count"]')!.click(); assert.equal(h.opens.length, 1);
  h.vc.inbox.model.needsYou = [];
  h.vc.inbox.model.counts.needsYou = 0; h.vc.inbox.model.complete = false;
  root = h.paint();
  for (const locale of ['en', 'ru', 'zh-CN']) {
    h.vc.env.locale = locale;
    for (const complete of [false, true]) {
      h.vc.inbox.model.complete = complete;
      root = h.paint();
      assert.equal(root.hook('needs-you-count'), null);
      assert.doesNotMatch(root.textContent, /\b0\+/);
    }
  }
});

test('every removed-pager error has a visible non-dismissible home, including closed plans', () => {
  const h = harness();
  h.vc.read.plans = [{ ...plan, lifecycle: 'completed' }];
  h.vc.detail = () => ({ state: 'error' });
  h.vc.runs = () => ({ state: 'error', pageError: true, historyRequestFailed: true });
  h.vc.inbox = { model: { availability: 'invalid', needsYou: [], alsoBlocked: [], counts: { needsYou: 0, alsoBlocked: 0 }, moreFailed: {} } };
  h.vc.failure = { kind: 'unavailable' };
  for (const locale of ['en', 'ru', 'zh-CN']) {
    h.vc.env.locale = locale;
    const root = h.paint();
    for (const id of ['stale-banner', 'status-retry', 'status-detail-unavailable', 'status-inbox-error', 'status-inbox-page-error', 'status-runs-error', 'subagent-page-error', 'status-history-error']) assert.ok(root.hook(id), `${locale}: ${id}`);
    assert.equal(root.hook('needs-you-count'), null);
    assert.ok(root.hook('open-detail'));
  }
});

test('position picker keeps Automatic first and every full title; no more-plans control', () => {
  const h = harness();
  h.vc.read.plans.push({ ...plan, key: 'other/full-title', title: 'A long literal plan title', id: 'other' });
  h.vc.read.truncated = true;
  const root = h.paint();
  assert.equal(h.options().options[0].id, 'automatic');
  assert.ok(h.options().options.some((p: any) => p.label === 'A long literal plan title'));
  const trigger = root.hook('status-plan-selector')!.querySelector('.oc-sdk-trigger')!;
  assert.match(trigger.getAttribute('aria-label')!, /\/2\+$/);
  assert.match(trigger.textContent, /^\d\/2\+/);
  assert.equal(root.hook('more-plans'), null);
});
