import { test } from 'node:test';
import assert from 'node:assert/strict';
import { composeWhenVisible, createContinueSession } from '../../ui/shared/continue-session.ts';

function fixture(options: { start?: () => Promise<any>; follows?: string | null; compose?: () => Promise<void>; unlink?: () => Promise<void> } = {}) {
  const calls: any[] = [], state = { visible: 'old' as string | null, account: 'a', changes: 0 };
  const continuing = createContinueSession({
    host: {
      startSession: async (request: any) => { calls.push(['start', request]); const reply = await (options.start?.() ?? { sessionId: 'new' }); if (options.follows !== null) state.visible = options.follows ?? 'new'; return reply; },
      compose: async (request: any) => { calls.push(['compose', state.visible, request]); await options.compose?.(); },
      sessionUnlink: async (request: any) => { calls.push(['unlink', request]); await options.unlink?.(); },
      toast: async (request: any) => { calls.push(['toast', request.kind, request.message]); },
    } as any,
    visibleSession: () => state.visible, account: () => state.account, language: () => 'en', changed: () => { state.changes++; },
  });
  return { calls, state, continuing, names: () => calls.map(call => call[0]) };
}

test('starts one session without a message, then drafts the handoff there and removes the link', async () => {
  const f = fixture();
  await f.continuing.start('Release notes', 'HANDOFF');
  assert.deepEqual(f.names(), ['start', 'compose', 'unlink']);
  const request = f.calls[0][1];
  assert.equal(request.navigation, 'open'); assert.equal(request.title, 'Release notes');
  assert.equal('text' in request, false, 'a text would be sent as the first message');
  assert.deepEqual(f.calls[1], ['compose', 'new', { text: 'HANDOFF', mode: 'append' }]);
  assert.deepEqual(f.calls[2][1], { url: request.url, sessionId: 'new' });
  assert.equal(f.continuing.busy, false); assert.equal(f.state.changes, 2);
});

test('never writes into another chat: without the new session on screen it says so instead', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let now = 0; t.mock.method(performance, 'now', () => now);
  const f = fixture({ follows: null });
  const done = f.continuing.start('Release notes', 'HANDOFF');
  for (let i = 0; i < 120; i++) { await Promise.resolve(); await Promise.resolve(); now += 50; t.mock.timers.tick(50); }
  await done;
  assert.deepEqual(f.names(), ['start', 'toast', 'unlink']);
  assert.match(f.calls[1][2], /without the handoff/);
});

test('a second press while one is running starts nothing', async () => {
  let release!: () => void;
  const f = fixture({ start: () => new Promise(resolve => { release = () => resolve({ sessionId: 'new' }); }) });
  const first = f.continuing.start('Release notes', 'HANDOFF');
  assert.equal(f.continuing.busy, true);
  await f.continuing.start('Release notes', 'HANDOFF');
  release(); await first;
  assert.equal(f.names().filter(name => name === 'start').length, 1);
});

for (const [name, code, text] of [['a refusal', 'NOT_GRANTED', /could not be started/], ['no answer in time', 'HOST_TIMEOUT', /did not confirm/], ['an unknown failure', undefined, /did not confirm/]] as const)
  test(`${name} drafts nothing and is not retried`, async () => {
    const f = fixture({ start: async () => { throw Object.assign(new Error('private detail'), code ? { code } : {}); } });
    await f.continuing.start('Release notes', 'HANDOFF');
    assert.deepEqual(f.names(), ['start', 'toast']);
    assert.match(f.calls[1][2], text); assert.doesNotMatch(f.calls[1][2], /private/);
  });

test('a refused draft is said once, and a link that stays is not an error', async () => {
  const f = fixture({ compose: async () => { throw new Error('refused'); }, unlink: async () => { throw new Error('refused'); } });
  await f.continuing.start('Release notes', 'HANDOFF');
  assert.deepEqual(f.names(), ['start', 'compose', 'toast', 'unlink']);
});

test('another account or a closed frame ends the attempt before the draft', async () => {
  const account = fixture({ start: async () => { account.state.account = 'b'; return { sessionId: 'new' }; } });
  await account.continuing.start('Release notes', 'HANDOFF');
  assert.equal(account.names().includes('compose'), false);
  const closed = fixture({ start: async () => { closed.continuing.dispose(); return { sessionId: 'new' }; } });
  await closed.continuing.start('Release notes', 'HANDOFF');
  assert.deepEqual(closed.names(), ['start']);
});

test('without a text that fits nothing is started', async () => {
  const f = fixture();
  await f.continuing.start('Release notes', null);
  assert.deepEqual(f.names(), ['toast']);
});

test('the steps of a closed plan go the same way, under their own name and with their own way out', async () => {
  const f = fixture({ compose: async () => { throw new Error('refused'); } });
  await f.continuing.start('Release notes', 'STEPS', 'steps');
  assert.deepEqual(f.names(), ['start', 'compose', 'toast', 'unlink']);
  assert.equal(f.calls[0][1].id, 'Again:'); assert.equal(f.calls[1][2].text, 'STEPS');
  assert.match(f.calls[2][2], /without the steps.*Copy steps/);
});

test('the shared last step writes once into the named chat, or says that nothing was written', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let now = 0; t.mock.method(performance, 'now', () => now);
  const run = async (visible: (ms: number) => string | null, current: (ms: number) => boolean = () => true, compose = async () => {}) => {
    const drafts: unknown[] = [], start = now;
    const done = composeWhenVisible({ host: { compose: async (request: unknown) => { drafts.push(request); await compose(); } } as any, visibleSession: () => visible(now - start) }, 'S', 'TEXT', () => current(now - start));
    for (let i = 0; i < 110; i++) { await Promise.resolve(); now += 50; t.mock.timers.tick(50); }
    return [await done, drafts];
  };
  const draft = [{ text: 'TEXT', mode: 'append' }];
  assert.deepEqual(await run(() => 'S'), ['added', draft]);
  assert.deepEqual(await run(ms => ms > 300 ? 'S' : 'other'), ['added', draft]);
  assert.deepEqual(await run(() => 'other'), ['refused', []]);
  // OpenChamber selects the text of a message box shortly after its chat opens: a draft added before that would be selected with it.
  assert.deepEqual(await run(() => 'S', ms => ms < 200), ['refused', []], 'it waits a moment first');
  assert.deepEqual(await run(ms => ms < 200 ? 'S' : 'other'), ['refused', []], 'and looks again after that');
  assert.deepEqual(await run(ms => ms > 300 ? 'S' : 'other', ms => ms < 200), ['refused', []]);
  assert.deepEqual(await run(() => 'S', undefined, async () => { throw Object.assign(new Error(), { code: 'HOST_TIMEOUT' }); }), ['uncertain', draft]);
});
