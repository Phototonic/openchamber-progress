import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ItemView, PlanDetail, PlanView } from '../../ui/shared/model.ts';
import type * as cards from '../../ui/shared/next-cards.ts';
import { createPage, type FakeElement } from './fake-page.ts';
import { loadUi } from './ui-modules.ts';

type Task = [id: string, status: ItemView['status'], needs?: string[], asks?: boolean];
/** The row over these tasks: heading, title and tone of each card. */
function row(tasks: Task[], over: { lifecycle?: string; own?: boolean; locale?: 'en' | 'ru' | 'zh-CN'; detail?: null } = {}) {
  const page = createPage(), picked: string[] = [], { nowNext } = loadUi('ui/shared/next-cards.ts', { page }).exports as typeof cards;
  const plan = { key: 'k', revision: 3, lifecycle: over.lifecycle ?? 'active', ownerSessionId: 'main', mainSessionKind: 'top-level' } as unknown as PlanView;
  const items = tasks.map(([id, status, dependencies = [], asks]) => ({ id, title: `Task ${id}`, kind: 'task', status, dependencies,
    ...(status === 'blocked' ? { reportedBlocker: { state: 'reported', category: asks ? 'decision' : 'dependency', reason: 'r', nextAction: 'n', reporterSessionId: 'main' } } : {}) }));
  const detail = { key: 'k', revision: 3, items, contributions: [], links: [], relations: { state: 'complete', coverage: 'complete', prerequisites: [], dependents: [] } } as unknown as PlanDetail;
  const root = nowNext({ plan, detail: over.detail === null ? null : detail, own: over.own ?? true, locale: over.locale ?? 'en', pick: id => { picked.push(id); } }) as unknown as FakeElement | null;
  return { root, picked, cards: root && [...root.querySelectorAll('.ap-tp-next')].map(n => [n.querySelector('.ap-tp-next-h')!.textContent, n.querySelector('.ap-tp-next-title')!.textContent, n.dataset.tone ?? null]) };
}

test('without a timeline the row says what is under way and what can start, one of each kind first', () => {
  assert.deepEqual(row([['a', 'done'], ['b', 'working', ['a']], ['c', 'pending', ['b']], ['d', 'pending', ['a']]]).cards, [['Now', 'Task b', null], ['Next', 'Task d', null]], 'c still waits');
  assert.deepEqual(row([['a', 'working'], ['b', 'working'], ['c', 'working'], ['d', 'pending']]).cards, [['Now', 'Task a', null], ['Now', 'Task b', null], ['Next', 'Task d', null]], 'three cards at most, and every kind has one');
  assert.deepEqual(row([['a', 'blocked'], ['b', 'blocked', [], true], ['c', 'working'], ['d', 'pending']]).cards, [['Needs you', 'Task b', 'person'], ['Now', 'Task c', null], ['Next', 'Task d', null]]);
  assert.deepEqual(row([['b', 'blocked', [], true]], { own: false }).cards, [['Blocked', 'Task b', null]], 'a plan of another OpenCode never says whose turn it is');
  assert.deepEqual(row([['a', 'working'], ['b', 'pending']], { locale: 'ru' }).cards!.map(c => c[0]), ['Сейчас', 'Дальше']);
  assert.deepEqual(row([['a', 'working'], ['b', 'pending']], { locale: 'zh-CN' }).cards!.map(c => c[0]), ['当前', '下一项']);
});

test('the row is not there when it has nothing to say, and a card opens its task', () => {
  assert.equal(row([['a', 'done'], ['b', 'skipped']]).root, null);
  assert.equal(row([['a', 'working']], { lifecycle: 'finished' }).root, null, 'a closed plan has no next');
  assert.equal(row([['a', 'working']], { detail: null }).root, null, 'nothing is said before the tasks are known');
  const { root, picked } = row([['a', 'working']]);
  (root!.querySelector('.ap-tp-next-title') as unknown as HTMLElement).click();
  assert.deepEqual(picked, ['a']);
});
