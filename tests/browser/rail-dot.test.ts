// The mark on the closed panel's icon: which items count as new, and when the host is told.
// The panel's own frame tells it: rail-dot-panel.test.ts. The rendered closed layouts and the other frames: needs-you-inbox-qa.ts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RailDot, watchShown } from '../../ui/shared/rail-dot.ts';
import { DeviceViewState, hiddenItemKey } from '../../ui/shared/device-view-state.ts';
import { InboxController, type InboxModel, type InboxPanel } from '../../ui/shared/inbox.ts';
import type { InboxRowView, InboxWindowView } from '../../ui/shared/model.ts';
import type { LanguageStorageValue } from '../../ui/shared/language.ts';

const OWNER = 'account|store|source', STORE = 'store-example';
/** `details`: the revision at which the main session reported the current request. */
const row = (task: string, details = 1, revision = details): InboxRowView => ({
  source: 'source-example', plan: 'plan-alpha', planKey: 'source-example/plan-alpha', rowKey: `plan-alpha/${task}`, revision, task: { id: task },
  blocker: { state: 'reported', category: 'decision', reportedRevision: details },
}) as unknown as InboxRowView;
const panel = (rows: InboxRowView[], model: Partial<InboxModel> = {}, device?: DeviceViewState): InboxPanel => ({
  storeId: STORE, device,
  model: { availability: 'ready', needsYou: rows, alsoBlocked: [], canContinue: false, loadingMore: false, rechecking: false, moreFailed: null, complete: true, gapped: false, skipped: 0, ...model } as InboxModel,
}) as InboxPanel;
function fixture() {
  const calls: (number | null)[] = [];
  let answer: () => Promise<void> = async () => {};
  const dot = new RailDot({ setBadge: count => { calls.push(count); return answer(); } });
  return { dot, calls, answers: (next: () => Promise<void>) => { answer = next; },
    read: (rows: InboxRowView[], model?: Partial<InboxModel>, device?: DeviceViewState) => dot.update(OWNER, panel(rows, model, device)),
    /** The panel shows `rows` and is then closed. */
    closedOn(rows: InboxRowView[]) { dot.update(OWNER, panel(rows)); dot.setShown(false); } };
}
/** A settled reading that lacks `n` unreadable plans. */
const gaps = (n = 1): Partial<InboxModel> => ({ complete: false, gapped: true, skipped: n });
const settle = () => new Promise(resolve => setImmediate(resolve));

test('what waits at the first reading is the baseline, whether the panel is open or was closed before it', () => {
  for (const shown of [true, false]) {
    const f = fixture();
    f.dot.setShown(shown);
    f.read([row('a'), row('b')]); f.read([row('a'), row('b')]);
    assert.deepEqual(f.calls, [], `shown ${shown}`);
  }
});

test('an open panel never marks its own icon', () => {
  const f = fixture();
  f.read([]); f.read([row('a')]);
  f.dot.setShown(false); f.read([row('a')]);
  assert.deepEqual(f.calls, [], 'the item was read while the panel was open');
});

test('each item that is new since the panel closed counts once, and an unchanged number is not sent again', () => {
  const f = fixture(); f.closedOn([row('a')]);
  f.read([row('a'), row('b')]); f.read([row('b'), row('a')]);
  assert.deepEqual(f.calls, [1]);
  f.read([row('a'), row('b'), row('c')]);
  assert.deepEqual(f.calls, [1, 2]);
});

test('a resolved item lowers the number, and the last one clears it', () => {
  const f = fixture(); f.closedOn([row('a')]);
  f.read([row('a'), row('b'), row('c')]); f.read([row('b')]);
  assert.deepEqual(f.calls, [2, 1]);
  f.read([]);
  assert.deepEqual(f.calls, [2, 1, null]);
});

test('new details of a seen item count, an unrelated report of its plan does not', () => {
  const f = fixture(); f.closedOn([row('a', 1)]);
  f.read([row('a', 1, 5)]);
  assert.deepEqual(f.calls, []);
  f.read([row('a', 6)]);
  assert.deepEqual(f.calls, [1]);
});

test('an item hidden on this device does not count, and showing a seen one again is not new', async () => {
  let value: LanguageStorageValue | undefined;
  const storage = { async get() { return structuredClone(value); }, async set(_key: string, next: LanguageStorageValue) { value = structuredClone(next); } };
  const device = new DeviceViewState(storage, () => {});
  await device.refresh(true);
  await device.hide(hiddenItemKey(STORE, row('a')));
  const f = fixture();
  f.read([row('a')], {}, device); f.dot.setShown(false);
  await device.unhide(hiddenItemKey(STORE, row('a')));
  f.read([row('a')], {}, device);
  assert.deepEqual(f.calls, []);
  f.read([row('a'), row('b')], {}, device);
  await device.hide(hiddenItemKey(STORE, row('b')));
  f.read([row('a'), row('b')], {}, device);
  assert.deepEqual(f.calls, [1, null]);
  // The saved choices cannot be read: the hidden item must not come back as a new one.
  storage.get = async () => { throw Error('refused'); };
  await device.refresh(true);
  assert.equal(device.error, 'read');
  f.read([row('a'), row('b')], {}, device);
  assert.deepEqual(f.calls, [1, null]);
});

test('a reading that is unavailable or not settled changes nothing', () => {
  const f = fixture(); f.closedOn([row('a')]);
  f.read([row('a'), row('b')]);
  const unsettled: Partial<InboxModel>[] = [{ availability: 'unsupported' }, { availability: 'missing' }, { canContinue: true }, { loadingMore: true }, { rechecking: true }, { moreFailed: { kind: 'busy' } as never }];
  for (const model of unsettled) for (const rows of [[], [row('a'), row('b'), row('c')]]) f.read(rows, model);
  f.dot.update(OWNER, null);
  assert.deepEqual(f.calls, [1]);
  f.read([row('b')], gaps());
  assert.deepEqual(f.calls, [1], 'one unreadable plan does not stop the mark');
});

test('an item whose plan could not be read while the panel was open is not new later', () => {
  const f = fixture();
  f.read([row('a'), row('b')]); f.read([row('a')], gaps());
  f.dot.setShown(false); f.read([row('a'), row('b')]);
  assert.deepEqual(f.calls, []);
  // The same for a look at the panel that only gets such a reading, or none before it closes.
  for (const closeFirst of [false, true]) {
    f.dot.setShown(true);
    if (closeFirst) f.dot.setShown(false);
    f.read([row('a')], gaps()); f.dot.setShown(false); f.read([row('a'), row('b')]);
    assert.deepEqual(f.calls, [], `closed first ${closeFirst}`);
  }
  f.read([row('a'), row('b'), row('c')]);
  assert.deepEqual(f.calls, [1]);
  // The item the dot announced is seen on opening, though its plan is unreadable at the next reading.
  f.dot.setShown(true); f.read([row('a')], gaps()); f.dot.setShown(false); f.read([row('a'), row('b'), row('c')]);
  assert.deepEqual(f.calls, [1, null]);
  // A complete reading does replace what was seen.
  f.dot.setShown(true); f.read([row('a')]); f.dot.setShown(false); f.read([row('a'), row('b')]);
  assert.deepEqual(f.calls, [1, null, 1]);
});

test('a reading with unreadable plans adds items, and lowers the number only when no more plans became unreadable', () => {
  const f = fixture(); f.closedOn([]);
  f.read([row('a'), row('b')], gaps());
  f.read([row('a')], gaps());
  assert.deepEqual(f.calls, [2, 1], 'b was answered: its plan could be read before, and the same number cannot be read now');
  f.read([], gaps(2));
  f.read([row('c')], gaps(2));
  assert.deepEqual(f.calls, [2, 1, 2], 'the plan of a may be the second one: it stays, and c is added');
  f.read([row('c')], gaps());
  assert.deepEqual(f.calls, [2, 1, 2, 1]);
  f.read([row('a'), row('c')]); f.read([]);
  assert.deepEqual(f.calls, [2, 1, 2, 1, 2, null], 'never seen, so new again, and a complete reading clears');
  // Opened while the plan of a marked item cannot be read: the person did not see it.
  f.read([row('a')]); f.read([], gaps()); f.dot.setShown(true); f.read([], gaps()); f.dot.setShown(false);
  f.read([row('a')]);
  assert.deepEqual(f.calls.slice(6), [1, null, 1]);
});

test('what readings with unreadable plans could not confirm is remembered up to a limit, the newest first', () => {
  const f = fixture(), items = (from: number, to: number) => Array.from({ length: to - from }, (_, n) => row(`t${from + n}`));
  for (let n = 0; n < 1500; n += 100) f.read(items(n, n + 100), gaps());
  f.dot.setShown(false);
  f.read(items(400, 1500), gaps());
  assert.deepEqual(f.calls, [], 'the last reading and the 1000 items before it');
  f.read(items(300, 1500), gaps());
  assert.deepEqual(f.calls, [100]);
});

test('rows of later windows are not taken for new', () => {
  const window = (tasks: string[], nextCursor: string | null) => ({ storeId: STORE, sourceId: 'source-example', captureEnabled: true, timing: true, counts: { needsYou: 2, alsoBlocked: 0 }, nextCursor,
    rows: tasks.map(task => ({ ...row(task), group: 'needs-you', mainSessionKind: 'top-level', coordinatorSessionId: 's', blocker: { state: 'reported', category: 'decision', reporterSessionId: 's', reportedRevision: 1 } })),
    coverage: { complete: !nextCursor, exhausted: !nextCursor, gapped: false } }) as unknown as InboxWindowView;
  const inbox = new InboxController({ service: () => ({ serviceRequest: () => new Promise(() => {}) }) as never, visible: () => true, changed: () => {} });
  const f = fixture();
  inbox.adopt(OWNER, { state: 'ready', window: window(['a'], 'next') });
  f.dot.setShown(false);
  f.dot.update(OWNER, inbox.panel());
  inbox.more(); // still loading
  f.dot.update(OWNER, inbox.panel());
  inbox.adopt(OWNER, { state: 'ready', window: window(['a', 'b'], null) });
  assert.equal(inbox.model()!.needsYou.length, 2);
  f.dot.update(OWNER, inbox.panel());
  assert.deepEqual(f.calls, [], 'the first settled reading is the baseline');
  f.read([row('a'), row('b'), row('c')]);
  assert.deepEqual(f.calls, [1]);
});

test('reopening clears the mark and starts over', () => {
  const f = fixture(); f.closedOn([]);
  f.read([row('a')]);
  f.dot.setShown(true);
  assert.deepEqual(f.calls, [1, null]);
  f.read([row('a')]); f.dot.setShown(false); f.read([row('a')]);
  assert.deepEqual(f.calls, [1, null]);
  f.read([row('a'), row('b')]);
  assert.deepEqual(f.calls, [1, null, 1]);
  // Closed again before a reading: the next one says what was seen.
  f.dot.setShown(true); f.dot.setShown(false); f.read([row('a'), row('b'), row('c')]);
  assert.deepEqual(f.calls, [1, null, 1, null]);
});

test('an open panel that is said to be shown again forgets nothing', () => {
  const f = fixture(); f.read([row('a')]);
  f.dot.setShown(true); f.dot.setShown(false);
  f.read([row('a'), row('b')]);
  assert.deepEqual(f.calls, [1], 'an item that arrives right after closing is still new');
});

test('an item with a newer report counts once, also while another plan is unreadable', () => {
  const f = fixture(); f.closedOn([]);
  f.read([row('a')]);
  f.read([row('a', 2)], gaps());
  assert.deepEqual(f.calls, [1], 'the earlier report of the same task is gone');
  f.read([], gaps());
  assert.deepEqual(f.calls, [1, null], 'answered');
});

test('another account or store clears the mark and starts over, also without a reading', () => {
  const f = fixture(); f.closedOn([]);
  f.read([row('a')]);
  f.dot.update('other|store|source', null);
  assert.deepEqual(f.calls, [1, null]);
  f.dot.update('other|store|source', panel([row('b')]));
  assert.deepEqual(f.calls, [1, null]);
  f.dot.update('other|store|source', panel([row('b'), row('c')]));
  assert.deepEqual(f.calls, [1, null, 1]);
});

test('a refused number is sent again with the next reading and never throws', async () => {
  for (const refuse of [async () => { throw Error('refused'); }, () => { throw Error('no such method'); }]) {
    const f = fixture(); f.closedOn([]);
    f.answers(refuse);
    f.read([row('a')]); await settle(); f.read([row('a')]); await settle();
    assert.deepEqual(f.calls, [1, 1]);
    f.answers(async () => {});
    f.read([row('a')]); await settle(); f.read([row('a')]);
    assert.deepEqual(f.calls, [1, 1, 1]);
    f.answers(refuse); f.dot.setShown(true); await settle();
    f.answers(async () => {}); f.read([row('a')]); await settle(); f.read([row('a')]);
    assert.deepEqual(f.calls, [1, 1, 1, null, null], 'a refused clearing too');
  }
  // A late refusal of an earlier number does not touch the one that followed.
  const f = fixture(); f.closedOn([]);
  let reject!: (error: Error) => void;
  f.answers(() => new Promise((_, no) => { reject = no; }));
  f.read([row('a')]);
  f.answers(async () => {});
  f.read([row('a'), row('b')]); reject(Error('late')); await settle(); f.read([row('a'), row('b')]);
  assert.deepEqual(f.calls, [1, 2]);
});

test('the number stops at 999', () => {
  const f = fixture(); f.closedOn([]);
  const many = Array.from({ length: 1200 }, (_, n) => row(`t${n}`));
  f.read(many); f.read(many.slice(1));
  assert.deepEqual(f.calls, [999]);
});

test('only a panel that is cut off in width counts as closed', () => {
  const said: boolean[] = [], page: object[] = [];
  let report!: (entries: { isIntersecting: boolean; intersectionRatio: number; isVisible?: boolean }[]) => void, threshold: number | undefined, observed: unknown = null;
  const globals = globalThis as Record<string, unknown>, before = { IntersectionObserver: globals.IntersectionObserver, document: globals.document };
  const dot = { setShown: (shown: boolean) => { said.push(shown); } };
  try {
    globals.document = { createElement: () => { const node = { style: {}, setAttribute() {}, remove: () => { page.splice(page.indexOf(node), 1); } }; return node; }, documentElement: { append: (node: object) => { page.push(node); } } };
    delete globals.IntersectionObserver;
    watchShown(dot)();
    assert.deepEqual([said, page], [[], []], 'without an observer the panel never counts as closed');
    globals.IntersectionObserver = class { constructor(listener: typeof report, options: { threshold: number }) { report = listener; threshold = options.threshold; } observe(node: unknown) { observed = node; } disconnect() { observed = null; } };
    const stop = watchShown(dot);
    assert.equal(observed, page[0]);
    report([{ isIntersecting: true, intersectionRatio: 1 }, { isIntersecting: false, intersectionRatio: 0 }]);
    report([{ isIntersecting: true, intersectionRatio: 1 }]);
    // Closed beside an open Work Status: that much of its transparent frame is still in the window.
    assert.ok(threshold! > .5);
    report([{ isIntersecting: true, intersectionRatio: .5 }]);
    // What the browser says of an open panel in the host, because the resize handle lies over its edge.
    report([{ isIntersecting: true, intersectionRatio: 1, isVisible: false }]);
    assert.deepEqual(said, [false, true, false, true]);
    stop();
    assert.deepEqual([observed, page], [null, []]);
  } finally {
    for (const [name, value] of Object.entries(before)) if (value === undefined) delete globals[name]; else globals[name] = value;
  }
});
