import assert from 'node:assert/strict';
import test from 'node:test';
import { parsePlansPage } from '../../ui/shared/adapter.ts';
import type { Env } from '../../ui/shared/components.ts';
import type * as history from '../../ui/shared/history-view.ts';
import { EMPTY_LIVE } from '../../ui/shared/live.ts';
import type { InterfaceLanguage } from '../../ui/shared/i18n.ts';
import type { PlanActivityAction } from '../../ui/shared/model.ts';
import type { FakeElement } from './fake-page.ts';
import { loadUi } from './ui-modules.ts';
import { P1, plansPage } from './fixtures.ts';

const view = loadUi('ui/shared/history-view.ts').exports as typeof history;
const plan = { ...parsePlansPage(JSON.stringify(plansPage([P1]))).data[0], revision: 24 };
const time = '2026-04-22T00:00:00.000Z';
const env = (locale: InterfaceLanguage): Env => ({
  locale, now: Date.parse(time), mono: 0, live: EMPTY_LIVE, boundSource: null, unverifiedSources: new Set(),
  view: { fresh: true, captureEnabled: true }, openSession() {},
});
const asElement = (n: HTMLElement) => n as unknown as FakeElement;

test('the disclosure is collapsed by default; pending arrows do not dispatch and retry is explicit', () => {
  const actions: PlanActivityAction[] = [];
  const act = (action: PlanActivityAction) => actions.push(action);
  const paint = (value: Parameters<typeof view.planActivityBlock>[1]['value']) => asElement(view.planActivityBlock(plan, { act, value }, env('en')));
  const closed = paint({ state: 'closed' }), toggle = closed.hook('activity-toggle')!;
  assert.equal(toggle.tagName, 'BUTTON');
  assert.equal(toggle.getAttribute('aria-expanded'), 'false');
  assert.equal(closed.hook('activity-older'), null);
  assert.deepEqual(actions, []);
  toggle.click();
  const loading = paint({ state: 'loading', through: 23, pin: 23 });
  assert.equal(loading.hook('activity-toggle')?.getAttribute('aria-expanded'), 'true');
  assert.equal(loading.hook('activity-older')?.getAttribute('aria-disabled'), 'true');
  loading.hook('activity-older')!.click();
  loading.hook('activity-toggle')!.click();
  const failed = paint({ state: 'failure', through: 23, pin: 23 });
  assert.match(failed.textContent, /Activity is unavailable/);
  failed.hook('activity-retry')!.click();
  assert.deepEqual(actions, ['open', 'close', 'retry']);
});

test('rendered rows use History cancellation, literal stored task IDs and localized attribution', () => {
  for (const [locale, title, role, child, cancellation, unavailable, noIds] of [
    ['en', 'Activity', 'Coordinator', 'Sub-agent', 'Cancelled by user', 'Report details unavailable', 'No task IDs reported'],
    ['ru', 'Активность', 'Координатор', 'Субагент', 'Отменён пользователем', 'Сведения об отчёте недоступны', 'Идентификаторы задач не указаны'],
    ['zh-CN', '活动', '协调者', '子代理', '由用户取消', '报告详情不可用', '未报告任务 ID'],
  ] as const) {
    view.planActivityBlock(plan, { act() {}, value: { state: 'closed' } }, env(locale)); // a closed section forgets the ID choice
    const a = asElement(view.planActivityBlock(plan, {
      value: { state: 'ready', pin: 24, through: 4, nextThrough: null, rows: [
        { kind: 'report', revision: 4, reportedAt: time, mode: 'parent-relay', reporterSessionId: plan.ownerSessionId, attributedSessionId: 'saved-child', itemIds: ['removed-task', 'another-task'] },
        { kind: 'report', revision: 3, reportedAt: time, mode: 'direct', reporterSessionId: 'second-child', attributedSessionId: 'second-child', itemIds: [] },
        { kind: 'unavailable', revision: 2, reportedAt: time },
        { kind: 'user', revision: 1, reportedAt: time },
      ] }, act() {},
    }, env(locale)));
    assert.equal(a.hook('activity-toggle')?.textContent, title);
    // Identifiers stay out of every row until the section's one control shows them.
    assert.ok(!a.textContent.includes('removed-task') && !a.textContent.includes(noIds), 'no task ID before the control');
    a.hook('activity-task-ids')!.click();
    const relay = a.hook('activity-revision-4')!, direct = a.hook('activity-revision-3')!, missing = a.hook('activity-revision-2')!, user = a.hook('activity-revision-1')!;
    assert.ok(relay.textContent.includes(role) && relay.textContent.includes('removed-task, another-task'));
    assert.ok(direct.textContent.includes(child) && direct.textContent.includes(noIds));
    // One short phrase after the role and no "Reported by" label: "from <reporter>", or "via <reporter> for <credited session>" for a relay.
    const report = (row: FakeElement) => row.children.find(n => n.textContent.includes(' · '))?.textContent ?? '';
    const [fromRow, viaRow, old] = {
      en: [/^Sub-agent · from \S.*$/, /^Coordinator · via \S.* for \S.*$/, /Reported by|relayed for|directly/],
      ru: [/^Субагент · от сессии \S.*$/, /^Координатор · через сессию \S.* за \S.*$/, /Автор отчёта|передано за|напрямую/],
      'zh-CN': [/^子代理 · 来自 \S.*$/, /^协调者 · 经 \S.* 代 \S.* 报告$/, /报告者|转述|直接报告/],
    }[locale];
    assert.match(report(direct), fromRow);
    assert.match(report(relay), viaRow);
    assert.doesNotMatch(direct.textContent + relay.textContent, old);
    assert.equal(missing.children.at(-1)?.textContent, unavailable);
    assert.equal(user.children.at(-1)?.textContent, cancellation);
    assert.equal(user.children.find(n => n.tagName === 'TIME')?.dateTime, time);
    assert.equal(user.children.length, 3);
    assert.equal(missing.children.length, 3);
    const h = asElement(view.historyBlock(plan, { state: 'ready', value: { truncated: false,
      entries: [{ revision: 1, structuralRevision: 1, lifecycle: 'cancelled', actor: 'user', reportedAt: time }],
    } }, env(locale)));
    assert.ok(h.hook('revision-1')?.textContent.includes(cancellation));
  }
});

test('task IDs show only after the section control, as a choice of this visit that a closed section forgets', () => {
  const ready = (): Parameters<typeof view.planActivityBlock>[1] => ({ act() {}, value: { state: 'ready', pin: 24, through: 2, nextThrough: null, rows: [
    { kind: 'report', revision: 2, reportedAt: time, mode: 'direct', reporterSessionId: 'first-child', attributedSessionId: 'first-child', itemIds: ['alpha-task', 'beta-task'] },
    { kind: 'report', revision: 1, reportedAt: time, mode: 'direct', reporterSessionId: 'first-child', attributedSessionId: 'first-child', itemIds: [] },
  ] } });
  for (const [locale, name, taskIds, noIds] of [
    ['en', 'Show task IDs', 'Task IDs: alpha-task, beta-task', 'No task IDs reported'],
    ['ru', 'Показать идентификаторы задач', 'Идентификаторы задач: alpha-task, beta-task', 'Идентификаторы задач не указаны'],
    ['zh-CN', '显示任务 ID', '任务 ID：alpha-task, beta-task', '未报告任务 ID'],
  ] as const) {
    view.planActivityBlock(plan, { act() {}, value: { state: 'closed' } }, env(locale));
    const first = asElement(view.planActivityBlock(plan, ready(), env(locale)));
    const control = first.hook('activity-task-ids')!;
    assert.equal(control.tagName, 'BUTTON');
    assert.equal(control.textContent, name);
    assert.equal(control.getAttribute('aria-pressed'), 'false');
    for (const id of ['alpha-task', 'beta-task']) assert.ok(!first.textContent.includes(id), `${locale}: ${id} hidden by default`);
    assert.ok(!first.textContent.includes(noIds), `${locale}: the no-ID line is also an identifier line`);
    control.click();
    assert.equal(control.getAttribute('aria-pressed'), 'true');
    assert.ok(first.hook('activity-revision-2')!.textContent.includes(taskIds));
    assert.ok(first.hook('activity-revision-1')!.textContent.includes(noIds));
    // A repaint (new nodes, even in another language) keeps the visit's choice.
    const again = asElement(view.planActivityBlock(plan, ready(), env(locale)));
    assert.equal(again.hook('activity-task-ids')!.getAttribute('aria-pressed'), 'true');
    assert.ok(again.hook('activity-revision-2')!.textContent.includes(taskIds));
    again.hook('activity-task-ids')!.click();
    assert.ok(!again.textContent.includes('alpha-task'));
    assert.equal(again.hook('activity-task-ids')!.getAttribute('aria-pressed'), 'false');
    // Showing them again and then closing the section forgets the choice.
    again.hook('activity-task-ids')!.click();
    assert.equal(asElement(view.planActivityBlock(plan, { act() {}, value: { state: 'closed' } }, env(locale))).hook('activity-task-ids'), null);
    assert.equal(asElement(view.planActivityBlock(plan, ready(), env(locale))).hook('activity-task-ids')!.getAttribute('aria-pressed'), 'false');
  }
});

test('the control is offered only once rows are shown, never while loading or failed', () => {
  for (const value of [{ state: 'loading', through: 23, pin: 23 }, { state: 'failure', through: 23, pin: 23 }] as const) {
    assert.equal(asElement(view.planActivityBlock(plan, { act() {}, value }, env('en'))).hook('activity-task-ids'), null);
  }
});
