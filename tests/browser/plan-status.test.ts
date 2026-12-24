import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DeviceViewState, hiddenItemKey } from '../../ui/shared/device-view-state.ts';
import type { InboxModel } from '../../ui/shared/inbox.ts';
import type { InboxRowView, ItemStatus, PlanView } from '../../ui/shared/model.ts';
import { planStatus, planStatusLabel, type PlanStatus, type PlanStatusEvidence } from '../../ui/shared/plan-status.ts';

const at = Date.parse('2026-01-01T00:00:00.000Z');
const day = 86_400_000;
const today = at + 1000;
const week = at + 7 * day;
const plan: PlanView = {
  key: 'source/a', sourceId: 'source', id: 'a', title: 'Plan A', ownerSessionId: 'main',
  lifecycle: 'active', revision: 7, structuralRevision: 2, reportedAt: new Date(at).toISOString(),
  cleanup: { state: 'visible', revision: 3 }, directory: '', counts: null, working: [],
  document: { state: 'unbound', currentFile: '', checklistSynchronized: false },
};
const planB: PlanView = { ...plan, key: 'source/b', id: 'b', title: 'Plan B' };
const detail = (...statuses: ItemStatus[]): NonNullable<PlanStatusEvidence['detail']> => ({
  cleanupRev: 3, value: {
    key: plan.key, revision: 7, contributions: [], links: [],
    items: statuses.map((status, i) => ({ kind: 'task', id: `task-${i}`, title: `Task ${i}`, status })),
  },
});
const row: InboxRowView = {
  rowKey: 'source/a/task-0', planKey: plan.key, plan: plan.id, source: plan.sourceId, planTitle: plan.title,
  revision: 7, structuralRevision: 2, cleanupRev: 3, coordinatorSessionId: 'main', mainSessionKind: 'top-level',
  task: { id: 'task-0', title: 'Task 0' }, ancestors: [], omittedAncestors: 0, wait: null, group: 'needs-you',
  blocker: { state: 'reported', category: 'review', reporterSessionId: 'main', reportedRevision: 7, reason: null, nextAction: null },
};
const rowB = { ...row, rowKey: 'source/b/task-0', planKey: planB.key, plan: planB.id, planTitle: planB.title };
function inbox(needsYou: InboxRowView[], counted = needsYou.length) {
  const model: InboxModel = {
    availability: 'ready', needsYou, alsoBlocked: [], counts: { needsYou: counted, alsoBlocked: 0 }, complete: false,
    gapped: false, skipped: 0, captureEnabled: true, timing: false, canContinue: true, loadingMore: false, moreFailed: null,
    restarted: false, expanded: false, rechecking: counted < needsYou.length,
  };
  return { model, storeId: 'store' };
}

const blocked = detail('blocked', 'done', 'skipped');
const evidence = { now: week, inbox: inbox([row]), detail: blocked };
const cases: [name: string, plan: PlanView | null, evidence: PlanStatusEvidence, expected: PlanStatus | null][] = [
  ['no readable plan has no state', null, evidence, null],
  ['completed outranks inbox, blocked work and age', { ...plan, lifecycle: 'completed' }, evidence, 'done'],
  ['failed outranks inbox, blocked work and age', { ...plan, lifecycle: 'failed' }, evidence, 'failed'],
  ['cancelled outranks inbox, blocked work and age', { ...plan, lifecycle: 'cancelled' }, evidence, 'cancelled'],
  ['active all-done work is not a finished outcome', plan, { now: today, detail: detail('done') }, 'in-progress'],
  ['pending-only work is in progress', plan, { now: today, detail: detail('pending') }, 'in-progress'],
  ['an incomplete inbox with a current request outranks blocked and idle', plan, evidence, 'waiting-for-you'],
  ['a current request does not require task detail', plan, { now: today, inbox: inbox([row]) }, 'waiting-for-you'],
  ['a request on another plan in the same session does not count', planB, { now: today, inbox: inbox([row]) }, 'in-progress'],
  ['the same plan ID from another source does not count', plan, { now: today, inbox: inbox([{ ...row, planKey: 'other/a', source: 'other' }]) }, 'in-progress'],
  ['a display-only retained request does not count', plan, { now: today, inbox: inbox([rowB, row], 1), detail: blocked }, 'blocked'],
  ['a current request remains countable during recheck', plan, { now: today, inbox: inbox([row, rowB], 1) }, 'waiting-for-you'],
  ['a previous report revision does not count', plan, { now: today, inbox: inbox([{ ...row, revision: 6 }]) }, 'in-progress'],
  ['a previous cleanup revision does not count', plan, { now: today, inbox: inbox([{ ...row, cleanupRev: 2 }]) }, 'in-progress'],
  ['a mismatched row does not mask a current row', plan, { now: today, inbox: inbox([{ ...row, revision: 6 }, { ...row, task: { id: 'other-task', title: 'Other task' } }]) }, 'waiting-for-you'],
  ['all remaining tasks blocked outranks idle; done and skipped tasks do not count as remaining', plan, { now: week, detail: blocked }, 'blocked'],
  ['blocked and working tasks do not make the plan blocked', plan, { now: today, detail: detail('blocked', 'working') }, 'in-progress'],
  ['blocked and pending tasks do not make the plan blocked', plan, { now: today, detail: detail('blocked', 'pending') }, 'in-progress'],
  ['no remaining tasks cannot establish blocked', plan, { now: today, detail: detail('skipped') }, 'in-progress'],
  ['list counts without detail cannot establish blocked', { ...plan, counts: { done: 0, remaining: 1, total: 1, skipped: 0 } }, { now: today }, 'in-progress'],
  ['detail from a previous report revision cannot establish blocked', plan, { now: today, detail: { ...blocked, value: { ...blocked.value, revision: 6 } } }, 'in-progress'],
  ['detail from a previous cleanup revision cannot establish blocked', plan, { now: week, detail: { ...blocked, cleanupRev: 2 } }, 'idle'],
  ['detail for the same local ID in another source cannot establish blocked', plan, { now: today, detail: { ...blocked, value: { ...blocked.value, key: 'other/a' } } }, 'in-progress'],
  ['one hour since report does not establish idle', plan, { now: at + day / 24 }, 'in-progress'],
  ['one millisecond below seven days is not idle', plan, { now: week - 1 }, 'in-progress'],
  ['exactly seven elapsed days is idle even with reported working tasks', plan, { now: week, detail: detail('working') }, 'idle'],
  ['a newer report removes idle', { ...plan, reportedAt: new Date(at + day).toISOString() }, { now: week }, 'in-progress'],
  ['invalid report time does not establish idle', { ...plan, reportedAt: '2026-01-01' }, { now: week }, 'in-progress'],
  ['future report time does not establish idle', { ...plan, reportedAt: new Date(week + 1).toISOString() }, { now: week }, 'in-progress'],
];
for (const [name, displayed, facts, expected] of cases) {
  test(name, () => assert.equal(planStatus(displayed, facts), expected));
}

test('device hiding retires that request, not its blocked work or another store’s request', async () => {
  const device = new DeviceViewState({ get: async () => undefined, set: async () => {} }, () => {});
  await device.refresh(true);
  const input = { ...evidence, inbox: { ...evidence.inbox, device } };
  assert.equal(planStatus(plan, input), 'waiting-for-you');
  await device.hide(hiddenItemKey('store', row));
  assert.equal(planStatus(plan, input), 'blocked');
  assert.equal(planStatus(plan, { ...input, inbox: { ...input.inbox, storeId: 'other-store' } }), 'waiting-for-you');
});

test('every state has a label in each supported language', () => {
  const english = {
    done: 'Done', failed: 'Failed', cancelled: 'Cancelled', 'waiting-for-you': 'Waiting for you',
    blocked: 'Blocked', idle: 'Idle', 'in-progress': 'In progress',
  } satisfies Record<PlanStatus, string>;
  for (const state of Object.keys(english) as PlanStatus[]) {
    assert.equal(planStatusLabel(state, 'en'), english[state]);
    assert.match(planStatusLabel(state, 'ru'), /\p{Script=Cyrillic}/u);
    assert.match(planStatusLabel(state, 'zh-CN'), /\p{Script=Han}/u);
  }
});
