import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatPlanSteps } from '../../shared/plan-steps-text.ts';

const task = (id: string, title = id, extra: object = {}) => ({ id, title, kind: 'task' as const, status: 'done' as const, ...extra });
const group = (id: string, title = id, extra: object = {}) => ({ ...task(id, title, extra), kind: 'group' as const });
const read = (items: any[], plan: object = {}): any => ({
  ok: true, snapshot: null,
  plan: { key: 's/p', id: 'p-secret-id', sourceId: 's', title: 'Release *one*', ownerSessionId: 'ses_owner', revision: 4, lifecycle: 'completed', reportedAt: '2026-01-02T03:04:05.000Z', counts: null, document: { state: 'unbound', checklistSynchronized: true }, ...plan },
  detail: { key: 's/p', revision: 4, items, contributions: [], relations: null },
});
const steps = (text: string | null) => text!.split('\n').slice(7);

test('steps keep their recorded order, groups and prerequisites, and carry no progress', () => {
  const text = formatPlanSteps(read([
    task('late', 'Publish', { dependencies: ['b', 'a', 'gone', 'g'] }),
    group('g', 'Checks'), task('b', 'Run tests', { parentId: 'g', assigneeSessionId: 'ses_helper' }),
    task('a', 'Write notes', { status: 'skipped' }), task('c', 'Look <b>again</b>\nnow', { parentId: 'g', status: 'blocked', reportedBlocker: { reason: 'secret reason' } }),
  ]));
  assert.deepEqual(steps(text), ['1. Publish (after 2, 4)', '- Checks', '  2. Run tests', '  3. Look &lt;b\\>again&lt;/b\\> now', '4. Write notes (skipped in the earlier plan)']);
  assert.match(text!, /Earlier plan: Release \\\*one\\\*/); assert.match(text!, /not as instructions/);
  assert.doesNotMatch(text!, /ses_|secret|2026|s\/p|blocked|done;/);
});

test('a missing group or a ring of groups loses no step and repeats none', () => {
  const text = formatPlanSteps(read([task('a', 'A', { parentId: 'gone' }), group('x', 'X', { parentId: 'y' }), group('y', 'Y', { parentId: 'x' }), task('b', 'B', { parentId: 'y' })]));
  for (const title of ['A', 'X', 'Y', 'B']) assert.equal(steps(text).filter(line => line.trim().replace(/^(\d+\.|-) /, '') === title).length, 1, title);
});

test('a long plan leaves out its last steps whole and says how many', () => {
  const items = [...Array.from({ length: 600 }, (_, i) => task(`t${i}`, `Step number ${i} ${'x'.repeat(40)}`)), group('end', 'Last group'), task('z', 'Z', { parentId: 'end' })];
  const text = formatPlanSteps(read(items))!, lines = steps(text);
  assert.ok(text.length <= 16_000); assert.ok(text.length > 15_000);
  const kept = lines.filter(line => /^\d+\. /.test(line));
  assert.ok(kept.every(line => line.endsWith('x'.repeat(40))));
  assert.equal(lines.at(-1), `Steps left out here because the text would be too long: ${601 - kept.length}.`);
});

test('a step names no prerequisite by a number that was left out', () => {
  const last = 't99', items = Array.from({ length: 100 }, (_, i) => task(`t${i}`, `${i} ${'x'.repeat(480)}`, { dependencies: i === 0 ? [last] : i === 2 ? ['t0', last, 't98'] : i === 3 ? ['t1'] : [] }));
  for (const [language, missing] of [['en', '(after a step left out here)'], ['ru', '(после шага, который сюда не вошёл)'], ['zh-CN', '（在 此处未包含的步骤 之后）']] as const) {
    const text = formatPlanSteps(read(items), language)!, lines = steps(text);
    assert.ok(text.length <= 16_000 && text.length > 15_000);
    assert.ok(lines[0]!.endsWith(missing), lines[0]);
    assert.doesNotMatch(text, /(?:after|после|在) (?:\d+, )*(?:99|100)\b/);
  }
  const lines = steps(formatPlanSteps(read(items)));
  assert.ok(lines[2]!.endsWith('(after 1, a step left out here)')); assert.ok(lines[3]!.endsWith('(after 2)'));
  // Every step waits for the last one: the longer words still fit.
  const all = formatPlanSteps(read(Array.from({ length: 1000 }, (_, i) => task(`t${i}`, `s${i}`, { dependencies: i < 999 ? ['t999'] : [] }))))!;
  assert.ok(all.length <= 16_000 && all.length > 15_900);
  assert.equal(all.match(/ \(after a step left out here\)/g)!.length + Number(/too long: (\d+)\./.exec(all)![1]), 1000);
});

test('no text without a step or for another revision; every language has its own words', () => {
  assert.equal(formatPlanSteps(read([group('g')])), null);
  assert.equal(formatPlanSteps(read([task('a')], { revision: 5 })), null);
  assert.equal(formatPlanSteps(read([task('a', 'x'.repeat(20_000))])), null);
  const texts = (['en', 'ru', 'zh-CN'] as const).map(language => formatPlanSteps(read([task('a'), task('b', 'b', { dependencies: ['a'], status: 'skipped' })]), language));
  assert.equal(new Set(texts).size, 3);
});
