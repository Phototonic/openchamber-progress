// Answers typed in Needs you: where the button takes them, what becomes of them, and the box that shows it. Layout, focus and the
// chat itself are checked in needs-you-inbox-qa.ts.
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import type { Env } from '../../ui/shared/components.ts';
import { EMPTY_LIVE, type LiveSnapshot } from '../../ui/shared/live.ts';
import type { InboxRowView, PlanView } from '../../ui/shared/model.ts';
import { ANSWER_MAX, Replies, replyCopy, replyFrame, type ReplyDeps } from '../../ui/shared/needs-you-reply.ts';
import { replyItem } from '../../ui/shared/session-context.ts';
import type * as frameModule from '../../ui/shared/dependency-map-frame.ts';
import { createPage } from './fake-page.ts';
import { loadSurface } from './guest.ts';
import { loadUi } from './ui-modules.ts';

const en = replyCopy('en'), HERE = '/work/alpha', RAIL = 'plugin:agent-progress-probe';
const row = (task = 'task', revision = 1, session = 'S'): InboxRowView => ({
  rowKey: JSON.stringify(['source', 'plan', task]), planKey: 'source/plan', source: 'source', plan: 'plan', planTitle: 'Release', revision, structuralRevision: 1, cleanupRev: 0, coordinatorSessionId: session,
  task: { id: task, title: `Choose ${task}` }, ancestors: [], omittedAncestors: 0, group: 'needs-you', wait: null, mainSessionKind: null,
  blocker: { state: 'reported', category: 'decision', reason: 'Two formats', nextAction: 'Pick one', reportedRevision: revision },
} as unknown as InboxRowView);
const FRAME = 'Reply about “Choose task” in “Release”:\n\n';
type Session = { id?: string; directory?: string; parentId?: string | null; projectId?: string };
const listed = (session: Session = {}, entry: object = { state: 'ready' }, more: [string, Session][] = []): LiveSnapshot => ({ ...EMPTY_LIVE, sessions: new Map([['p', session], ...more].map(([key, value]) =>
  [key, { ...entry, coverage: [], records: [{ id: 'S', title: '', projectId: key, directory: HERE, parentId: null, archivedAt: null, ...(value as Session) }] }])) } as unknown as LiveSnapshot);
const flush = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
const failure = (code?: string) => Object.assign(new Error('private detail'), code ? { code } : {});

function fixture(t: TestContext, surface: 'panel' | 'page' = 'panel', script: Record<string, (...args: any[]) => unknown> = {}) {
  let now = 0;
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 });
  t.mock.method(performance, 'now', () => now);
  const calls: any[] = [], said: string[] = [];
  const state = { visible: 'other' as string | null, folder: HERE as string | null, tied: false, account: 'a', guard: surface === 'page', continuing: false, changes: 0, closed: 0 };
  const call = (name: string, run: (...args: any[]) => unknown = () => {}) => async (...args: any[]) => { calls.push([name, ...args]); await (script[name] ?? run)(...args); };
  const deps: ReplyDeps = {
    host: {
      openSession: call('openSession', id => { state.visible = id; }), openSurface: call('openSurface'), compose: call('compose'), writeClipboard: call('writeClipboard'), toast: call('toast'),
      reportPageDirty: (value: unknown) => { calls.push(['dirty', value]); },
    } as unknown as ReplyDeps['host'],
    surface, visibleSession: () => state.visible, folder: () => state.folder, live: () => env.live, tied: () => state.tied, account: () => state.account, pageGuard: () => state.guard, otherBusy: () => state.continuing,
    language: () => 'en', announce: text => { said.push(text()); }, added: () => { state.closed++; }, changed: () => { state.changes++; },
  };
  const replies = new Replies(deps);
  const env = { locale: 'en', boundSource: 'source', live: listed(), openSession: (id: string) => { calls.push(['env.openSession', id]); } } as unknown as Env;
  const view = (r = row()) => replies.view(r, env);
  return {
    calls, said, state, replies, env, view, deps,
    names: () => calls.map(c => c[0]), of: (name: string) => calls.filter(c => c[0] === name),
    /** Presses the button as painted, and waits until an ordinary attempt has ended. */
    async press(r = row(), shown = view(r).button) { const done = replies.press(r, env, shown); await this.pass(300); return done; },
    start(r = row()) { const done = replies.press(r, env, view(r).button); return { done }; },
    async pass(ms: number) { for (let at = 0; at < ms; at += 50) { now += 50; t.mock.timers.tick(50); await flush(); } },
    /** The rail's copy of an answer from the board. Every one is the same answer, edited, unless `draft` says otherwise. */
    item(change: object = {}) { const at = Date.now(); return { id: `reply-${at}`, at, session: 'S', row: row().rowKey, revision: 1, draft: 'first', head: FRAME, answer: 'CSV', ...change }; },
  };
}

test('the route names what the button can do, before the press', t => {
  const f = fixture(t);
  f.replies.type(row(), 'CSV');
  const is = (route: string, button: string, line: string, why: string) => { const v = f.view(); assert.deepEqual([v.route, v.button, v.line], [route, button, line], why); };
  const chat = (why: string) => is('chat', en.add, en.sendThere, why), copyOpen = (why: string) => is('copy-open', en.copyOpen, en.pasteThere, why), copy = (why: string) => is('copy', en.copy, en.unavailable, why);
  chat('listed, same folder, no parent');
  f.env.live = listed({ directory: `${HERE}/` }); chat('the same folder in another spelling');
  f.env.live = listed({}, { state: 'loading', reload: true }); chat('the host reloads its list and keeps the rows');
  f.env.live = listed({}, { state: 'loading' }); copy('a first list that is still loading names nothing');
  f.env.live = listed({ directory: '/work/beta' }); copyOpen('another folder');
  f.env.live = listed({ parentId: 'P' }); copyOpen('a sub-agent chat has no message box');
  f.env.live = listed({}, { state: 'ready' }, [['q', {}]]); copy('two projects list it: ambiguous');
  f.env.live = EMPTY_LIVE; copy('not listed');
  f.env.live = listed(); f.state.folder = null; copyOpen('no visible folder');
  f.state.folder = HERE; f.state.tied = true; copyOpen('a tied rail');
  f.state.tied = false; f.env.boundSource = 'elsewhere'; copy('another source');
  f.env.boundSource = null; copy('no verified source');
});

test('an empty box opens the session, or copies the reply line alone where there is none', async t => {
  const f = fixture(t);
  assert.deepEqual([f.view().button, f.view().line], [en.open, en.sendThere]);
  f.replies.type(row(), ' \n ');
  await f.press();
  assert.deepEqual(f.calls, [['env.openSession', 'S']], 'blank space is no answer');
  f.env.live = EMPTY_LIVE;
  await f.press();
  assert.deepEqual(f.of('writeClipboard'), [['writeClipboard', FRAME]]);
  assert.equal(f.of('env.openSession').length, 1, 'no chat opens');
  assert.equal(f.replies.busy, false);
});

test('rail: opens the chat, waits until the host names it, adds the answer once and closes the list', async t => {
  const f = fixture(t, 'panel', { openSession: () => {} });
  f.replies.type(row(), '  CSV, please.\nKeep the header.\n');
  const { done } = f.start(); await flush();
  assert.deepEqual([f.view().state, f.view().button, f.view().line, f.view().disabled], ['busy', en.add, en.sendThere, true]);
  await f.press(); await f.pass(200);
  assert.deepEqual(f.names(), ['openSurface', 'openSession'], 'a second press does nothing, and nothing is written into the chat still on screen');
  f.state.visible = 'S'; await f.pass(300); await done;
  assert.deepEqual(f.calls, [['openSurface', RAIL], ['openSession', 'S'], ['compose', { text: `${FRAME}CSV, please.\nKeep the header.`, mode: 'append' }]]);
  assert.deepEqual([f.view().state, f.view().button, f.view().line], ['added', en.open, en.added]);
  assert.deepEqual(f.said, [en.added]); assert.equal(f.state.closed, 1);
  f.replies.type(row(), 'And JSON');
  assert.deepEqual([f.view().button, f.view().line], [en.add, en.again], 'a second message is announced as one');
});

test('rail: the name of a chat may be a tie this frame cannot see, so the panel is opened as its icon does first', async t => {
  await t.test('tied to the session that asked; a refusal changes nothing', async s => {
    const f = fixture(s, 'panel', { openSurface: () => { throw failure(); } });
    f.state.visible = 'S'; f.replies.type(row(), 'CSV');
    await f.press();
    assert.deepEqual(f.names(), ['openSurface', 'openSession', 'compose']); assert.equal(f.state.closed, 1);
  });
  await t.test('tied to a third session: the host names the opened chat only once the tie has ended', async s => {
    let tie: string | null = 'third';
    const f = fixture(s, 'panel', { openSurface: () => { tie = null; }, openSession: id => { f.state.visible = tie ?? id; } });
    f.state.visible = tie; f.replies.type(row(), 'CSV');
    await f.press();
    assert.deepEqual(f.names(), ['openSurface', 'openSession', 'compose']); assert.equal(f.view().state, 'added');
  });
});

test('rail: nothing is written when the chat does not open or is not shown in time, and the words stay', async t => {
  for (const openSession of [() => { throw failure('NO_SESSION'); }, () => {}]) await t.test(String(openSession), async s => {
    const f = fixture(s, 'panel', { openSession });
    f.replies.type(row(), 'CSV');
    const { done } = f.start(); await f.pass(5100); await done;
    f.state.visible = 'S'; await f.pass(1000);
    assert.equal(f.names().includes('compose'), false, 'not even when it opens late');
    assert.deepEqual(f.of('toast'), [['toast', { kind: 'error', message: en.notAdded, copy: { text: `${FRAME}CSV` } }]]);
    assert.deepEqual([f.view().text, f.view().button, f.view().line], ['CSV', en.add, en.notAdded]);
    assert.equal(f.state.closed, 0);
  });
});

test('rail: a refused draft can be tried again, an unconfirmed one is checked first', async t => {
  for (const [code, state, line, kind] of [['TEXT_TOO_LONG', 'typing', en.notAdded, 'error'], ['HOST_TIMEOUT', 'unsure', en.unsure, 'info']] as const) await t.test(code, async s => {
    const f = fixture(s, 'panel', { compose: () => { throw failure(code); } });
    f.replies.type(row(), 'CSV'); await f.press();
    assert.deepEqual([f.view().state, f.view().line, f.of('toast')[0][1].kind], [state, line, kind]);
    assert.equal(f.of('compose').length, 1, 'never retried');
  });
});

test('another account, another store or a closed frame ends an attempt without a word', async t => {
  for (const [name, end] of Object.entries({ account: (f: any) => { f.state.account = 'b'; }, store: (f: any) => f.replies.retire(), closed: (f: any) => f.replies.dispose() })) await t.test(name, async s => {
    const f = fixture(s, 'panel', { openSession: () => {} });
    f.replies.type(row(), 'CSV');
    const { done } = f.start(); await flush();
    end(f); f.state.visible = 'S'; await f.pass(100); await done;
    assert.deepEqual(f.names(), ['openSurface', 'openSession']); assert.deepEqual(f.said, []);
    if (name !== 'closed') assert.deepEqual([f.view().text, f.replies.busy], ['', false], 'the answers of the old one are dropped');
  });
});

test('one attempt at a time, and none while Continue in new session runs', async t => {
  const f = fixture(t);
  f.replies.type(row(), 'CSV'); f.state.continuing = true;
  assert.equal(f.view().disabled, true);
  await f.press(); assert.deepEqual(f.calls, []);
});

test('board: hands the exact answer to the rail and never opens the chat or writes itself', async t => {
  const f = fixture(t, 'page');
  f.replies.type(row(), 'CSV');
  const { done } = f.start(); await flush();
  const [, id, { item }] = f.of('openSurface')[0];
  assert.equal(id, RAIL);
  const { draft } = item.data; assert.match(draft, /^[0-9a-f-]{36}$/);
  assert.deepEqual(item, { providerId: 'agent-progress-probe', id: 'reply-1000000', title: 'Answer', url: item.url, data: { reply: 1, at: 1_000_000, session: 'S', row: row().rowKey, revision: 1, draft, head: FRAME, answer: 'CSV' } });
  assert.deepEqual(replyItem(item), { id: 'reply-1000000', at: 1_000_000, session: 'S', row: row().rowKey, revision: 1, draft, head: FRAME, answer: 'CSV' }, 'the rail reads it whole');
  await f.pass(5900); assert.equal(f.view().state, 'busy');
  await f.pass(200); await done;
  assert.equal(f.view().state, 'unsure', 'the page should be gone by now');
  assert.deepEqual(f.names().filter(n => /openSession|compose|Clipboard/.test(n)), []);
});

test('board: an answer keeps its name through every edit, and a board that is opened again starts another', async t => {
  const f = fixture(t, 'page'), names = () => f.of('openSurface').map(c => c[2].item.data.draft);
  const hand = async (replies: Replies, text: string) => { replies.type(row(), text); const done = replies.press(row(), f.env, en.add); await f.pass(6100); await done; };
  await hand(f.replies, 'CSV'); await hand(f.replies, 'CSV edited');
  f.replies.type(row(), ''); await hand(f.replies, 'JSON');
  await hand(new Replies(f.deps), 'CSV');
  const [first, edited, emptied, reopened] = names();
  assert.deepEqual([edited, emptied], [first, first]); assert.notEqual(reopened, first);
});

test('board: stays busy as long as the host delivers', async t => {
  for (const ms of [7000, 16_000, 18_000]) await t.test(`${ms} ms`, async s => {
    const f = fixture(s, 'page', { openSurface: () => new Promise(resolve => { setTimeout(resolve, ms); }) });
    f.replies.type(row(), 'CSV');
    const { done } = f.start(); await f.pass(ms - 100);
    assert.equal(f.view().state, 'busy'); assert.deepEqual(f.of('toast'), []);
    await f.pass(6200); await done;
    assert.equal(f.view().state, 'unsure');
  });
});

test('board: an item that did not reach the rail is copied instead; an unknown failure opens nothing', async t => {
  for (const code of ['UNSUPPORTED', 'NO_DIRECTORY', 'HOST_REJECTED']) await t.test(code, async s => {
    const f = fixture(s, 'page', { openSurface: () => { throw failure(code); } });
    f.replies.type(row(), 'CSV'); await f.press();
    assert.deepEqual(f.names().filter(n => n !== 'dirty'), ['openSurface', 'writeClipboard', 'toast', 'env.openSession']);
    assert.deepEqual([f.view().state, f.view().button, f.view().line], ['copied', en.open, en.copied]);
    assert.deepEqual(f.of('dirty').at(-1)[1], { dirty: false }, 'copied words do not count for the leave guard');
    f.replies.type(row(), 'CSV!'); assert.deepEqual([f.view().button, f.view().line], [en.copyOpen, en.pasteThere], 'no second promise that was refused before');
  });
  await t.test('and the copy is refused too', async s => {
    const f = fixture(s, 'page', { openSurface: () => { throw failure('UNSUPPORTED'); }, writeClipboard: () => { throw failure(); } });
    f.replies.type(row(), 'CSV'); await f.press();
    assert.equal(f.names().includes('env.openSession'), false);
    assert.deepEqual([f.view().text, f.view().state, f.view().button, f.view().line], ['CSV', 'uncopied', en.open, en.noCopy]);
    assert.deepEqual(f.of('dirty').at(-1)[1], { dirty: true, reason: 'Unsent answer: “Choose task”' }, 'it went nowhere, so the host still asks');
    await f.press(); assert.equal(f.names().at(-1), 'env.openSession', 'the person can go on');
  });
  for (const code of ['HOST_UNAVAILABLE', 'HOST_TIMEOUT', undefined]) await t.test(String(code), async s => {
    const f = fixture(s, 'page', { openSurface: () => { throw failure(code); } });
    f.replies.type(row(), 'CSV');
    const { done } = f.start(); await flush();
    // The host also answers this when the rail has the item and went on with it: the chat may open any moment.
    if (code === 'HOST_UNAVAILABLE') { await f.pass(5900); assert.equal(f.view().state, 'busy'); assert.deepEqual(f.of('toast'), []); await f.pass(200); }
    await done;
    assert.deepEqual(f.names().filter(n => n !== 'dirty'), ['openSurface', 'toast']);
    assert.equal(f.view().state, 'unsure', 'and a failure is still told');
  });
});

for (const code of [null, 'HOST_UNAVAILABLE', 'HOST_TIMEOUT', undefined]) test(`board: when the person stays because of another unsent answer, the pressed one was not added, and nothing else is claimed${code === null ? '' : `, also when the host fails with ${code}`}`, async t => {
  const f = fixture(t, 'page', code === null ? {} : { openSurface: () => { throw failure(code); } });
  f.replies.type(row('other'), 'JSON'); f.replies.type(row(), 'CSV');
  const { done } = f.start(); await f.pass(6100); await done;
  assert.deepEqual([f.view().state, f.view().text, f.view().button, f.view().line], ['typing', 'CSV', en.add, en.notAdded]);
  assert.deepEqual(f.of('toast'), [], 'the rail has said so');
  f.replies.type(row('other'), ''); assert.deepEqual(f.of('dirty').at(-1)[1], { dirty: true, reason: 'Unsent answer: “Choose task”' }, 'it counts for the leave guard again');
});

test('board: the other answer was cleared just after the person stayed, and the pressed one was still not added', async t => {
  const f = fixture(t, 'page'); f.replies.type(row('other'), 'JSON'); f.replies.type(row(), 'CSV');
  const { done } = f.start(); await f.pass(3000); f.replies.type(row('other'), ''); await f.pass(3100); await done;
  assert.deepEqual([f.view().state, f.view().line], ['typing', en.notAdded]); assert.deepEqual(f.of('toast'), []);
});

test('another folder: the chat opens only after the copy worked', async t => {
  await t.test('copied', async s => {
    let release!: () => void;
    const f = fixture(s, 'panel', { writeClipboard: () => new Promise<void>(resolve => { release = resolve; }) });
    f.env.live = listed({ directory: '/work/beta' }); f.replies.type(row(), 'CSV');
    const { done } = f.start(); await flush();
    assert.deepEqual(f.calls, [['writeClipboard', `${FRAME}CSV`]]);
    release(); await done;
    assert.deepEqual(f.calls.slice(1), [['toast', { kind: 'success', message: en.copied }], ['env.openSession', 'S']]);
    assert.deepEqual([f.view().state, f.view().button, f.view().line], ['copied', en.open, en.copied]);
    f.env.live = listed();
    assert.deepEqual([f.view().state, f.view().button], ['typing', en.add], 'it can be added here after all');
  });
  await t.test('refused', async s => {
    const f = fixture(s, 'panel', { writeClipboard: () => { throw failure(); } });
    f.env.live = listed({ directory: '/work/beta' }); f.replies.type(row(), 'CSV'); await f.press();
    assert.deepEqual(f.names(), ['writeClipboard', 'toast']);
    assert.deepEqual(f.calls[1][1], { kind: 'error', message: en.noCopy, copy: { text: `${FRAME}CSV` } });
    assert.deepEqual([f.view().text, f.view().button, f.view().line], ['CSV', en.open, en.noCopy]);
    await f.press(); assert.equal(f.names().at(-1), 'env.openSession', 'going on is the person’s choice');
  });
});

test('rail: an answer from the board is kept first, then added once however often it is delivered', async t => {
  const f = fixture(t), item = f.item();
  for (let i = 0; i < 5; i++) f.replies.take(item);
  assert.equal(f.view().text, 'CSV'); assert.equal(f.view().state, 'busy');
  await flush(); f.replies.take(item); await f.pass(300);
  assert.deepEqual(f.names(), ['openSurface', 'openSession', 'compose']);
  assert.equal(f.of('compose')[0][1].text, `${FRAME}CSV`);
  assert.equal(f.view().state, 'added');
});

test('rail: a side panel without a loaded session list adds nothing and says so', async t => {
  // In its own window the panel has no chat: the host names the session and accepts the draft, but never lists a session.
  await t.test('never listed', async s => {
    const f = fixture(s); f.env.live = listed({}, { state: 'loading' });
    f.replies.take(f.item()); await f.pass(5100);
    assert.deepEqual(f.names(), ['openSurface', 'openSession', 'toast']);
    assert.deepEqual(f.of('toast')[0][1], { kind: 'error', message: en.notAdded, copy: { text: `${FRAME}CSV` } });
    assert.equal(f.view().text, 'CSV'); assert.equal(f.replies.unsent(row().rowKey), true, 'its closed row carries the mark');
  });
  await t.test('a panel that has just been opened lists it a moment later', async s => {
    const f = fixture(s); f.env.live = EMPTY_LIVE;
    f.replies.take(f.item()); await f.pass(300); assert.equal(f.names().includes('compose'), false);
    f.env.live = listed(); await f.pass(300);
    assert.equal(f.of('compose').length, 1); assert.equal(f.view().state, 'added');
  });
});

test('rail: an inbox read that began before an answer arrived says nothing about it', async t => {
  const refused = { openSession: () => { throw failure('NO_SESSION'); } };
  for (const [name, rows] of [['without the task', []], ['with the request before', [row('task', 1)]]] as const) {
    await t.test(`added, read ${name}`, async s => {
      const f = fixture(s); f.replies.settle(rows, true); await f.pass(50);
      f.replies.take(f.item({ revision: 2 })); await f.pass(300);
      assert.deepEqual([f.view(row('task', 2)).state, f.view(row('task', 2)).text], ['added', 'CSV']);
      f.replies.settle(rows, true, 0); assert.equal(f.view(row('task', 2)).text, 'CSV', 'a read already on its way is as old');
      const { changes } = f.state;
      f.replies.settle([row('task', 2)], true); assert.equal(f.view(row('task', 2)).state, 'added'); assert.equal(f.replies.fresh, false); assert.equal(f.state.changes, changes + 1);
      f.replies.settle([], true); assert.equal(f.view(row('task', 2)).text, '', 'from the next read on it is judged as any other');
    });
    await t.test(`not added, read ${name}`, async s => {
      const f = fixture(s, 'panel', refused); f.replies.settle(rows, true); await f.pass(50);
      f.replies.take(f.item({ revision: 2 })); await f.pass(300);
      assert.deepEqual([f.view(row('task', 2)).text, f.view(row('task', 2)).line], ['CSV', en.notAdded]);
    });
  }
});

test('rail: an old or impossible item is kept and not written', async t => {
  for (const shift of [-20_100, 5000]) await t.test(`${shift} ms`, async s => {
    const f = fixture(s); f.replies.take(f.item({ at: Date.now() + shift })); await flush();
    assert.deepEqual(f.calls, []); assert.deepEqual([f.view().text, f.view().line], ['CSV', en.unsure]);
  });
  await t.test('two clocks that differ a little', async s => {
    const f = fixture(s); f.replies.take(f.item({ at: Date.now() + 5 })); await f.pass(300);
    assert.equal(f.view().state, 'added');
  });
});

test('rail: a busy rail offers the board’s answer to copy, and its own words are not lost', async t => {
  await t.test('its own attempt for that task runs', async s => {
    const f = fixture(s, 'panel', { openSession: () => {} });
    f.replies.type(row(), 'JSON'); const { done } = f.start(); await flush();
    f.replies.take(f.item());
    assert.deepEqual(f.of('toast')[0][1], { kind: 'error', message: en.notAdded, copy: { text: `${FRAME}CSV` } });
    f.state.visible = 'S'; await f.pass(300); await done;
    assert.equal(f.of('compose')[0][1].text, `${FRAME}JSON`); assert.equal(f.of('compose').length, 1);
  });
  await t.test('Continue runs', async s => {
    const f = fixture(s); f.state.continuing = true; f.replies.take(f.item()); await flush();
    assert.deepEqual(f.names(), ['toast']); assert.deepEqual([f.view().text, f.view().line], ['CSV', en.notAdded]);
  });
  await t.test('other words were typed here', async s => {
    const f = fixture(s); f.replies.type(row(), 'JSON'); f.replies.take(f.item()); await f.pass(300);
    assert.equal(f.of('compose')[0][1].text, `${FRAME}CSV`);
    assert.deepEqual([f.view().text, f.view().button, f.view().line], ['JSON', en.add, en.again]);
  });
  await t.test('and the board’s did not arrive', async s => {
    const f = fixture(s, 'panel', { openSession: () => { throw failure(); } }); f.replies.type(row(), 'JSON'); f.replies.take(f.item()); await f.pass(300);
    assert.equal(f.view().text, 'JSON\n\nCSV');
  });
});

test('rail: the board’s answer, edited there, replaces the one that did not arrive; another answer does not', async t => {
  /** The host refuses to open the chat for the first `times` attempts. */
  const refusing = (s: TestContext, times: number) => {
    const f = fixture(s, 'panel', { openSession: id => { if (times-- > 0) throw failure('NO_SESSION'); f.state.visible = id; } });
    return f;
  };
  const hand = async (f: ReturnType<typeof fixture>, answer: string, draft = 'first') => { f.replies.take(f.item({ answer, draft })); await f.pass(300); };
  const shows = (f: ReturnType<typeof fixture>) => [f.view().text, f.view().state, f.replies.unsent(row().rowKey)];
  await t.test('the second attempt works: nothing unsent is left', async s => {
    const f = refusing(s, 1);
    await hand(f, 'CSV'); assert.deepEqual(shows(f), ['CSV', 'typing', true]);
    await hand(f, 'CSV edited'); assert.deepEqual(shows(f), ['CSV edited', 'added', false]);
    assert.deepEqual(f.of('compose').map(c => c[1].text), [`${FRAME}CSV edited`]);
  });
  await t.test('the second attempt is refused too: only the later version is kept', async s => {
    const f = refusing(s, 2);
    await hand(f, 'CSV'); await hand(f, 'CSV edited');
    assert.deepEqual(shows(f), ['CSV edited', 'typing', true]); assert.equal(f.view().line, en.notAdded);
  });
  await t.test('once it was edited here, the words are the rail’s own', async s => {
    const f = refusing(s, 1);
    await hand(f, 'CSV'); f.replies.type(row(), 'CSV, typed here'); await hand(f, 'CSV edited');
    assert.deepEqual(shows(f), ['CSV, typed here', 'typing', true]);
  });
  await t.test('own words stay beside each version, without the older one', async s => {
    const f = refusing(s, 2); f.replies.type(row(), 'JSON');
    await hand(f, 'CSV'); assert.equal(f.view().text, 'JSON\n\nCSV');
    await hand(f, 'CSV edited'); assert.equal(f.view().text, 'JSON\n\nCSV edited');
    await hand(f, 'CSV again'); assert.deepEqual(shows(f), ['JSON', 'typing', true]);
  });
  await t.test('another answer, from a board that was opened again, is added and the first one stays unsent', async s => {
    const f = refusing(s, 1);
    await hand(f, 'CSV'); await hand(f, 'Ask Mia', 'second');
    assert.deepEqual(f.of('compose').map(c => c[1].text), [`${FRAME}Ask Mia`]);
    assert.deepEqual(shows(f), ['CSV', 'typing', true]);
  });
  await t.test('another answer is refused too: both stay, and an edit replaces only its own', async s => {
    const f = refusing(s, 3);
    await hand(f, 'CSV'); await hand(f, 'Ask Mia', 'second'); assert.deepEqual(shows(f), ['CSV\n\nAsk Mia', 'typing', true]);
    await hand(f, 'Ask Mia today', 'second'); assert.equal(f.view().text, 'CSV\n\nAsk Mia today');
    await hand(f, 'Ask Mia now', 'second'); assert.deepEqual(shows(f), ['CSV', 'typing', true]);
  });
  await t.test('another answer with the same words is not kept twice', async s => {
    const f = refusing(s, 2);
    await hand(f, 'CSV'); await hand(f, 'CSV', 'second'); assert.deepEqual(shows(f), ['CSV', 'typing', true]);
    await hand(f, 'CSV', 'second'); assert.deepEqual(shows(f), ['CSV', 'added', false]);
  });
  await t.test('own words equal to the board’s stay the rail’s own, once', async s => {
    const f = refusing(s, 1); f.replies.type(row(), 'CSV');
    await hand(f, 'CSV'); assert.deepEqual(shows(f), ['CSV', 'typing', true]);
    await hand(f, 'XML'); assert.deepEqual(shows(f), ['CSV', 'typing', true]);
    assert.deepEqual(f.of('compose').map(c => c[1].text), [`${FRAME}XML`]);
  });
});

test('a changed request keeps typed words and drops what was handed over', async t => {
  await t.test('typed', async s => {
    const f = fixture(s); f.replies.settle([row()], true); f.replies.kept(row().rowKey); f.replies.type(row(), 'CSV');
    f.replies.settle([row('task', 2)], true); f.replies.settle([row('task', 2)], true);
    assert.deepEqual(f.said, [en.changed], 'said once');
    await f.press(row());
    assert.deepEqual(f.calls, [], 'the paint was held: the press only shows the new request'); assert.equal(f.state.changes, 1);
    assert.equal(f.view(row('task', 2)).line, en.changed);
    f.replies.type(row(), 'CSV!'); assert.equal(f.view(row('task', 2)).line, en.changed, 'typing in the old box does not hide it');
    f.replies.type(row('task', 2), 'CSV'); assert.equal(f.view(row('task', 2)).line, en.sendThere);
    await f.press(row('task', 2)); assert.equal(f.of('compose').length, 1);
  });
  await t.test('added', async s => {
    const f = fixture(s); f.replies.settle([row()], true); f.replies.type(row(), 'CSV'); await f.press();
    f.replies.settle([row()], true); assert.equal(f.view().state, 'added', 'still listed until the agent reports');
    f.replies.settle([row('task', 2)], true); assert.equal(f.view(row('task', 2)).text, '');
  });
});

test('an item that left stays painted while its open box holds words, and only a complete read says so', async t => {
  const f = fixture(t), key = row().rowKey;
  f.replies.settle([row()], true); assert.equal(f.replies.kept(key), null); f.replies.type(row(), 'CSV');
  f.replies.settle([], false);
  assert.equal(f.replies.kept(key)?.rowKey, key); assert.equal(f.view().line, en.sendThere, 'an incomplete read claims nothing');
  f.replies.settle([], true);
  assert.equal(f.replies.kept(key)?.rowKey, key);
  assert.deepEqual([f.view().route, f.view().button, f.view().line], ['copy', en.copy, en.gone]);
  f.replies.settle([], true); assert.deepEqual(f.said, [en.gone], 'said once');
  await f.press(row(), en.add); assert.deepEqual(f.calls, [], 'the old label does not do a new thing');
  await f.press(); assert.deepEqual(f.names(), ['writeClipboard', 'toast']);
  assert.equal(f.replies.kept(key)?.rowKey, key, 'until the person closes it');
  f.replies.kept(null); assert.equal(f.view().text, '');
});

test('a closed item that left drops its words silently; an incomplete read drops nothing', t => {
  const f = fixture(t); f.replies.settle([row(), row('other')], true); f.replies.type(row(), 'CSV');
  assert.equal(f.replies.unsent(row().rowKey), true); assert.equal(f.replies.unsent(row('other').rowKey), false);
  f.replies.settle([row('other')], false); assert.equal(f.replies.unsent(row().rowKey), true);
  f.replies.settle([row('other')], true); assert.equal(f.replies.unsent(row().rowKey), false);
  assert.deepEqual(f.calls, []); assert.deepEqual(f.said, []);
});

test('an item that leaves during an attempt changes nothing about its outcome', async t => {
  const f = fixture(t, 'panel', { openSession: () => {} }), key = row().rowKey;
  f.replies.settle([row()], true); f.replies.kept(key); f.replies.type(row(), 'CSV');
  const { done } = f.start(); await flush();
  f.replies.settle([], true); assert.equal(f.replies.kept(key)?.rowKey, key); assert.equal(f.view().state, 'busy');
  f.state.visible = 'S'; await f.pass(300); await done;
  assert.equal(f.of('compose').length, 1); assert.equal(f.replies.kept(key), null);
});

test('board: the host is asked to guard typed answers only, and the pressed one never counts', async t => {
  const f = fixture(t, 'page', { openSurface: () => new Promise(() => {}) }), last = () => f.of('dirty').at(-1)?.[1];
  f.replies.type(row(), 'CSV');
  assert.deepEqual(last(), { dirty: true, reason: 'Unsent answer: “Choose task”' }); assert.equal(f.replies.dirty, true);
  f.replies.type(row(), ''); assert.deepEqual(last(), { dirty: false });
  f.replies.type(row('other'), 'JSON'); f.replies.type(row(), 'CSV'); f.start(); await flush();
  assert.deepEqual(last(), { dirty: true, reason: 'Unsent answer: “Choose other”' }, 'the other one still counts, by name');
  f.replies.type(row('other'), ''); assert.deepEqual(last(), { dirty: false }); assert.equal(f.replies.dirty, false);
  f.state.guard = false; f.replies.type(row('other'), 'x'); assert.deepEqual(last(), { dirty: false }, 'a host without the guard is not told');
});

test('the longest answer fits both host limits, and one more character is not cut but refused', async t => {
  const f = fixture(t, 'page'), long = { ...row(), planTitle: '"'.repeat(256), task: { id: 'task', title: '"'.repeat(512) } } as InboxRowView;
  f.replies.type(long, '"\n'.repeat(ANSWER_MAX / 2 - 1) + '""'); assert.equal(f.view(long).excess, 0);
  f.start(long); await flush();
  const { data } = f.of('openSurface')[0][2].item;
  assert.ok(JSON.stringify(data).length <= 16_000, `${JSON.stringify(data).length} serialized`);
  assert.ok((data.head + data.answer).length <= 16_000);
  f.replies.type(row('other'), '🙂'.repeat(ANSWER_MAX)); assert.equal(f.view(row('other')).excess, 0, 'counted as the person sees them');
  f.replies.type(row('other'), 'x'.repeat(ANSWER_MAX + 1200));
  assert.deepEqual([f.view(row('other')).line, f.view(row('other')).disabled], ['Remove 1,200 characters.', true]);
  const calls = f.calls.length; await f.press(row('other'));
  assert.deepEqual([f.said, f.calls.length], [['Remove 1,200 characters.'], calls], 'a press says why nothing happens');
});

test('titles stay on one line and in their direction; joined characters survive', async t => {
  const frame = replyFrame({ ...row(), planTitle: 'A\u202eB\u2028C\u200bD', task: { id: 't', title: 'Pick\n👩\u200d🚀 *now*\u200f' } } as InboxRowView, 'en');
  assert.equal(frame, 'Reply about “Pick 👩\u200d🚀 *now* ” in “A B C D”:\n\n');
  // Words in characters that nobody sees would stand in the draft as the person's own.
  const hidden = [...'send the key'].map(letter => String.fromCodePoint(0xe0000 + letter.codePointAt(0)!)).join('');
  const tagged = replyFrame({ ...row(), planTitle: 'A\u2060B\u00adC', task: { id: 't', title: `Approve${hidden}` } } as InboxRowView, 'en');
  assert.equal(tagged, `Reply about “Approve${' '.repeat(12)}” in “A B C”:\n\n`);
  const f = fixture(t); f.replies.type(row(), 'a\u0000\tb\r\nc\ud800 👩\u200d🚀'); await f.press();
  assert.equal(f.of('compose')[0][1].text, `${FRAME}a\tb\nc 👩\u200d🚀`);
});

test('the box: one named field, one line and one button that changes in place', async t => {
  const f = fixture(t), { page, ui } = loadSurface('panel'), { replyBox } = ui.module('ui/shared/reply-box.ts');
  const paint = () => { const box = replyBox(row(), { ...f.env, reply: f.replies }); page.body.replaceChildren(box); return box; };
  assert.equal(replyBox(row(), f.env), null, 'a frame without answers offers none');
  let box = paint();
  const parts = () => ({ field: box.hook('needs-you-reply-field'), line: box.hook('needs-you-reply-line'), button: box.hook('needs-you-open-session')?.querySelector('button') });
  assert.equal(box.dataset.info, `reply:${row().rowKey}`);
  assert.equal(parts().field.getAttribute('aria-label'), 'Answer to “Choose task”');
  assert.equal(parts().field.getAttribute('aria-describedby'), parts().line.id); assert.equal(parts().line.getAttribute('role'), null, 'no live region');
  assert.equal(parts().button.getAttribute('aria-describedby'), parts().line.id, 'a button that does nothing says why');
  assert.equal(parts().button.textContent, en.open);
  const { field, button } = parts();
  field.value = 'CSV'; field.fire('input', { bubbles: true });
  assert.equal(parts().button, button); assert.equal(button.textContent, en.add); assert.equal(f.state.changes, 0, 'typing never repaints');
  field.setSelectionRange(1, 2, 'backward');
  box = paint();
  assert.deepEqual([parts().field.value, parts().field.selectionStart, parts().field.selectionEnd, parts().field.selectionDirection], ['CSV', 1, 2, 'backward']);
  assert.notEqual(page.document.activeElement, parts().field, 'the box never takes focus');
  const pressHook = () => box.querySelector('button').dataset.testid, before = pressHook();
  f.env.live = EMPTY_LIVE; box = paint();
  assert.equal(pressHook(), before, 'focus is found again by this hook, whatever the button does');
  assert.equal(box.hook('needs-you-copy-reply').textContent, en.copy); assert.equal(box.hook('needs-you-session-unavailable').textContent, en.unavailable);
});

test('the box keeps its keys, except Escape and Tab, and Escape too while an input method composes', t => {
  const f = fixture(t), { page, ui } = loadSurface('panel'), outer = page.el('div'), out: string[] = [];
  outer.append(ui.module('ui/shared/reply-box.ts').replyBox(row(), { ...f.env, reply: f.replies })); page.body.append(outer);
  outer.addEventListener('keydown', (e: any) => { out.push(e.key); });
  const field = outer.querySelector('textarea')!;
  for (const init of [{ key: 'Enter' }, { key: 'a' }, { key: 'Escape', isComposing: true }, { key: 'Escape', keyCode: 229 }, { key: 'Tab' }, { key: 'Escape' }]) field.fire('keydown', { bubbles: true, ...init } as any);
  assert.deepEqual(out, ['Tab', 'Escape']);
});

test('a box in the map and one in Needs you: each keeps an unsent answer whose task has left the list', t => {
  const f = fixture(t), one = row('one'), two = row('two');
  f.replies.settle([one, two], true);
  f.replies.type(one, 'CSV'); f.replies.type(two, 'JSON');
  assert.equal(f.replies.kept(one.rowKey), null); assert.equal(f.replies.kept(two.rowKey, 'map'), null);
  f.replies.settle([], true);
  assert.deepEqual([f.replies.kept(one.rowKey)?.task.id, f.replies.kept(two.rowKey, 'map')?.task.id], ['one', 'two']);
  assert.deepEqual(f.said, [en.gone, en.gone]);
  assert.equal(f.replies.kept(null, 'map'), null);
  assert.deepEqual([f.view(two).text, f.view(one).text], ['', 'CSV'], 'closing one leaves the other');
});

/** The board's map with the answers of a fixture: a plan whose tasks and waiting rows the test sets. The canvas has a size; nothing is drawn. */
function mapFrame(f: ReturnType<typeof fixture>) {
  const page = createPage(), picture = { graph: null as unknown, detail: { plan: { lifecycle: 'active', sourceId: 'source' }, detail: { items: [] as unknown[] } }, facts: { tasks: new Map() } };
  const none = () => {}, view = { command: none, render: none, measure: () => ({ width: 1000, height: 700, room: 700 }), clearAnnouncements: none, clearHelp: none, revokeMotion: none };
  const { createMapFrame } = loadUi('ui/shared/dependency-map-frame.ts', { page, stubs: {
    'ui/shared/dependency-map-view.ts': { createDependencyMapView: () => view },
    'ui/shared/assignment-state.ts': { assignmentStates: () => new Map(), sessionAgents: () => new Map() },
    'ui/shared/dependency-map.ts': (real: object) => ({ ...real, DependencyMap: class { value = { state: 'ready', current: true, picture }; reconcile() {} reset() {} pause() {} } }),
  } }).exports as typeof frameModule;
  const frame = createMapFrame<object>('board', none), plan = { key: 'source/plan', id: 'plan', sourceId: 'source', document: {} }, needsYou: InboxRowView[] = [];
  const vc = { ctx: {}, read: { storeId: 'store', binding: { sourceId: 'source', verified: true } }, health: null, live: {}, inbox: { model: { needsYou } }, env: { ...f.env, view: {}, reply: f.replies }, detail: none, detailResult: none, invalidate: none, setUi: none, service: none } as unknown as Parameters<typeof frame.sync>[0];
  return {
    /** One paint of the board: `null` shows no plan. */
    paint(tasks: string[] | null, waiting: string[] = []) {
      needsYou.splice(0, needsYou.length, ...waiting.map(id => row(id)));
      frame.sync(vc, tasks && plan as unknown as PlanView, 'all', !!tasks);
      if (!tasks) return null;
      const items = tasks.map(id => ({ id, title: id, kind: 'task', status: 'pending', dependencies: [] }));
      picture.detail.detail.items = items; picture.graph = { items };
      const { selected } = frame.paint(page.el('div') as unknown as HTMLElement, vc, { plan: plan as unknown as PlanView, scope: 'all', runs: null, census: { state: 'loading' } as never });
      frame.afterPaint(page.body as unknown as HTMLElement, vc, plan as unknown as PlanView, () => null);
      return selected;
    },
    choose: (id: string) => frame.enter(id),
  };
}

test('map: a task that leaves the plan while its box holds words offers them to copy', async t => {
  const f = fixture(t, 'page'), map = mapFrame(f);
  f.replies.settle([row('a')], true);
  map.paint(['a', 'b'], ['a']); map.choose('a');
  assert.equal(map.paint(['a', 'b'], ['a']), 'a');
  assert.equal(map.paint(['b'], ['a']), 'b', 'without words the map goes on in silence');
  f.replies.type(row('a'), 'CSV'); map.paint(['a', 'b'], ['a']); map.choose('a'); map.paint(['a', 'b'], ['a']);
  map.choose('b'); assert.equal(map.paint(['a', 'b'], ['a']), 'b', 'the person chose another task: the words wait in Needs you');
  assert.deepEqual([f.of('toast'), f.replies.unsent(row('a').rowKey)], [[], true]);
  map.paint(['a', 'b'], ['a']); map.choose('a'); map.paint(['a', 'b'], ['a']);
  f.replies.type(row('a'), 'CSV');
  f.replies.settle([], true);
  assert.equal(map.paint(['b']), 'b'); await flush();
  assert.deepEqual(f.of('toast').map(c => [c[1].message, c[1].copy.text]), [[en.notAdded, 'Reply about “Choose a” in “Release”:\n\nCSV']]);
  assert.equal(f.replies.unsent(row('a').rowKey), false);
  map.paint(['b']); assert.equal(f.of('toast').length, 1);
});

test('map: without a plan on screen no box of the map counts as open', t => {
  const f = fixture(t, 'page'), map = mapFrame(f);
  f.replies.settle([row('a')], true);
  map.paint(['a', 'b'], ['a']); map.choose('a'); map.paint(['a', 'b'], ['a']);
  f.replies.type(row('a'), 'CSV');
  map.paint(null, ['a']);
  assert.equal(f.replies.unsent(row('a').rowKey), true, 'what still waits keeps its words');
  f.replies.settle([], true);
  assert.deepEqual([f.said, f.of('dirty').at(-1)], [[], ['dirty', { dirty: false }]]);
});

test('two boxes on screen are each scrolled into view for their own field', async t => {
  const f = fixture(t), { page, ui } = loadSurface('panel'), { replyBox } = ui.module('ui/shared/reply-box.ts'), env = { ...f.env, reply: f.replies };
  const boxes = ['one', 'two'].map(id => replyBox(row(id), env)); page.body.append(...boxes); await flush();
  assert.deepEqual([...f.replies.reveals.keys()], [row('one').rowKey, row('two').rowKey]);
  boxes[0].remove(); const again = replyBox(row('two'), env); page.body.append(again); await flush();
  assert.deepEqual([...f.replies.reveals.keys()], [row('two').rowKey], 'a box that is gone is forgotten');
});
