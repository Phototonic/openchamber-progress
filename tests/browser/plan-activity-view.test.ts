import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { parsePlansPage } from '../../ui/shared/adapter.ts';
import type * as components from '../../ui/shared/components.ts';
import { EMPTY_LIVE } from '../../ui/shared/live.ts';
import type { InterfaceLanguage } from '../../ui/shared/i18n.ts';
import type { PlanActivityAction } from '../../ui/shared/model.ts';
import { P1, plansPage } from './fixtures.ts';

class Element {
  readonly tagName: string;
  constructor(tagName: string) { this.tagName = tagName; }
  dataset: Record<string, string> = {};
  attributes: Record<string, string> = {};
  #textContent = '';
  get textContent(): string { return this.#textContent + this.children.map(c => c.textContent).join(''); }
  set textContent(text: string) { this.#textContent = text; this.children = []; }
  hidden = false;
  dateTime = '';
  title = '';
  children: Element[] = [];
  listeners: Record<string, () => void> = {};
  append(...children: (Element | string)[]) {
    for (const child of children) {
      if (typeof child !== 'string') this.children.push(child);
      else {
        const text = new Element('#text');
        text.textContent = child;
        this.children.push(text);
      }
    }
  }
  replaceChildren(...children: Element[]) { this.children = children; }
  setAttribute(k: string, v: string) { this.attributes[k] = v; }
  addEventListener(k: string, fn: () => void) { this.listeners[k] = fn; }
  focus() {}
  find(id: string): Element | undefined {
    return this.dataset.testid === id ? this : this.children.map(c => c.find(id)).find(Boolean);
  }
  get text(): string { return [this.#textContent, ...this.children.map(c => c.text)].filter(Boolean).join(' '); }
}

const url = new URL('../../ui/shared/components.ts', import.meta.url);
const modules = createRequire(url);
const output = ts.transpileModule(readFileSync(url, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const view = {} as typeof components;
runInNewContext(output, {
  exports: view, document: { createElement: (tag: string) => new Element(tag) },
  require: (name: string) => name === '@openchamber/sdk/ui' || name === './primitives.ts' ? {} : modules(name),
});
const plan = { ...parsePlansPage(JSON.stringify(plansPage([P1]))).data[0], revision: 24 };
const time = '2026-04-22T00:00:00.000Z';
const env = (locale: InterfaceLanguage): components.Env => ({
  locale, now: Date.parse(time), mono: 0, live: EMPTY_LIVE, boundSource: null, unverifiedSources: new Set(),
  view: { fresh: true, captureEnabled: true }, openSession() {},
});
const asElement = (n: HTMLElement) => n as unknown as Element;

test('the disclosure is collapsed by default; pending arrows do not dispatch and retry is explicit', () => {
  const actions: PlanActivityAction[] = [];
  const act = (action: PlanActivityAction) => actions.push(action);
  const paint = (value: Parameters<typeof view.planActivityBlock>[1]['value']) => asElement(view.planActivityBlock(plan, { act, value }, env('en')));
  const closed = paint({ state: 'closed' }), toggle = closed.find('activity-toggle')!;
  assert.equal(toggle.tagName, 'button');
  assert.equal(toggle.attributes['aria-expanded'], 'false');
  assert.equal(closed.find('activity-older'), undefined);
  assert.deepEqual(actions, []);
  toggle.listeners.click();
  const loading = paint({ state: 'loading', through: 23, pin: 23 });
  assert.equal(loading.find('activity-toggle')?.attributes['aria-expanded'], 'true');
  assert.equal(loading.find('activity-older')?.attributes['aria-disabled'], 'true');
  loading.find('activity-older')!.listeners.click();
  loading.find('activity-toggle')!.listeners.click();
  const failed = paint({ state: 'failure', through: 23, pin: 23 });
  assert.match(failed.text, /Activity is unavailable/);
  failed.find('activity-retry')!.listeners.click();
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
    assert.equal(a.find('activity-toggle')?.text, title);
    // Identifiers stay out of every row until the section's one control shows them.
    assert.ok(!a.text.includes('removed-task') && !a.text.includes(noIds), 'no task ID before the control');
    a.find('activity-task-ids')!.listeners.click();
    const relay = a.find('activity-revision-4')!, direct = a.find('activity-revision-3')!, missing = a.find('activity-revision-2')!, user = a.find('activity-revision-1')!;
    assert.ok(relay.text.includes(role) && relay.text.includes('removed-task, another-task'));
    assert.ok(direct.text.includes(child) && direct.text.includes(noIds));
    // One short phrase after the role and no "Reported by" label: "from <reporter>", or "via <reporter> for <credited session>" for a relay.
    const report = (row: Element) => row.children.find(n => n.textContent.includes(' · '))?.textContent ?? '';
    const [fromRow, viaRow, old] = {
      en: [/^Sub-agent · from \S.*$/, /^Coordinator · via \S.* for \S.*$/, /Reported by|relayed for|directly/],
      ru: [/^Субагент · от сессии \S.*$/, /^Координатор · через сессию \S.* за \S.*$/, /Автор отчёта|передано за|напрямую/],
      'zh-CN': [/^子代理 · 来自 \S.*$/, /^协调者 · 经 \S.* 代 \S.* 报告$/, /报告者|转述|直接报告/],
    }[locale];
    assert.match(report(direct), fromRow);
    assert.match(report(relay), viaRow);
    assert.doesNotMatch(direct.text + relay.text, old);
    assert.equal(missing.children.at(-1)?.text, unavailable);
    assert.equal(user.children.at(-1)?.text, cancellation);
    assert.equal(user.children.find(n => n.tagName === 'time')?.dateTime, time);
    assert.equal(user.children.length, 3);
    assert.equal(missing.children.length, 3);
    const h = asElement(view.historyBlock(plan, { state: 'ready', value: { truncated: false,
      entries: [{ revision: 1, structuralRevision: 1, lifecycle: 'cancelled', actor: 'user', reportedAt: time }],
    } }, env(locale)));
    assert.ok(h.find('revision-1')?.text.includes(cancellation));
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
    const control = first.find('activity-task-ids')!;
    assert.equal(control.tagName, 'button');
    assert.equal(control.text, name);
    assert.equal(control.attributes['aria-pressed'], 'false');
    for (const id of ['alpha-task', 'beta-task']) assert.ok(!first.text.includes(id), `${locale}: ${id} hidden by default`);
    assert.ok(!first.text.includes(noIds), `${locale}: the no-ID line is also an identifier line`);
    control.listeners.click();
    assert.equal(control.attributes['aria-pressed'], 'true');
    assert.ok(first.find('activity-revision-2')!.text.includes(taskIds));
    assert.ok(first.find('activity-revision-1')!.text.includes(noIds));
    // A repaint (new nodes, even in another language) keeps the visit's choice.
    const again = asElement(view.planActivityBlock(plan, ready(), env(locale)));
    assert.equal(again.find('activity-task-ids')!.attributes['aria-pressed'], 'true');
    assert.ok(again.find('activity-revision-2')!.text.includes(taskIds));
    again.find('activity-task-ids')!.listeners.click();
    assert.ok(!again.text.includes('alpha-task'));
    assert.equal(again.find('activity-task-ids')!.attributes['aria-pressed'], 'false');
    // Showing them again and then closing the section forgets the choice.
    again.find('activity-task-ids')!.listeners.click();
    assert.equal(asElement(view.planActivityBlock(plan, { act() {}, value: { state: 'closed' } }, env(locale))).find('activity-task-ids'), undefined);
    assert.equal(asElement(view.planActivityBlock(plan, ready(), env(locale))).find('activity-task-ids')!.attributes['aria-pressed'], 'false');
  }
});

test('the control is offered only once rows are shown, never while loading or failed', () => {
  for (const value of [{ state: 'loading', through: 23, pin: 23 }, { state: 'failure', through: 23, pin: 23 }] as const) {
    assert.equal(asElement(view.planActivityBlock(plan, { act() {}, value }, env('en'))).find('activity-task-ids'), undefined);
  }
});
