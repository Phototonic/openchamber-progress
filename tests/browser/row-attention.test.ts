import test from 'node:test';
import assert from 'node:assert/strict';
import type { InboxModel } from '../../ui/shared/inbox.ts';
import { loadSurface, viewContext } from './guest.ts';

const model = { availability: 'ready', needsYou: [], alsoBlocked: [], counts: { needsYou: 1, alsoBlocked: 0 }, complete: true } as unknown as InboxModel;
const plan = { key: 's/p', revision: 1 };
const part = { needsYou: [], alsoBlocked: [], hidden: [], counts: { needsYou: 1, alsoBlocked: 0 } };

function attention(failure: unknown) {
  const frame = viewContext({ inbox: { model, device: undefined, storeId: '' }, failure });
  return loadSurface('page', { state: { frame, rowInbox: new Map([['s/p', part]]) } }).internals.rowAttention(plan);
}

test('a board row count is exact only while the read is fresh', () => {
  assert.deepEqual(attention(null), { count: 1, complete: true });
  // After a failed refresh the retained count stays qualified, like the selected plan's inbox.
  assert.deepEqual(attention({ kind: 'unavailable' }), { count: 1, complete: false });
});
