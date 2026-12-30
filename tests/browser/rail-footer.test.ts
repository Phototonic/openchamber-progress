// The rail footer's two entries and their sheets, and the board's one sub-agent line, on the
// fake page (docs/ui/rail.md, Rail footer bar). Rendered behaviour (stickiness, insets, focus in a real
// browser) is checked by the rendered drivers named there.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DEVICE_VIEW_KEY, DeviceViewState } from '../../ui/shared/device-view-state.ts';
import type { LanguageStorageValue } from '../../ui/shared/language.ts';
import type { FakeElement } from './fake-page.ts';
import { loadSurface } from './guest.ts';

// The rail's modules, and the board's sub-agent line beside them.
const { page, internals: view } = loadSurface('panel');
const censusFor = (roster: unknown) => { view.rosterFor = () => roster; return view; };

const owner = (reading = 'reading-a') => { const o = view.createOverlayOwner({ focus: () => true }); o.setReading(reading); return o; };
const row = (title: string, plan = 'plan-a') => ({ rowKey: title, planKey: `source/${plan}`, plan, source: 'source', planTitle: 'Plan', coordinatorSessionId: 'S',
  task: { id: title, title }, blocker: { state: 'absent' }, revision: 1, group: 'needs-you',
  wait: { kind: 'exact', since: '2026-01-01T00:00:00Z', elapsedAtRead: 60_000, receivedAt: 0 } });
const model = (rows: any[], extra: Record<string, unknown> = {}) => ({ availability: 'ready', needsYou: rows, alsoBlocked: [], counts: { needsYou: rows.length, alsoBlocked: 0 }, complete: true, captureEnabled: true, ...extra });
function railInbox(panel: any, o: any, options: Record<string, unknown> = {}, locale = 'en') {
  return view.railInbox(panel, { locale, mono: 0 }, {
    open() {}, focus() {}, changed() {}, state: options.state ?? new view.CompactInbox(), keys: new Set(['source/plan-a']), scopeComplete: true,
    identity: o.reading, stale: null, overlay: o, ...options,
  });
}

test('the rail Needs you entry follows the inbox rail rule and shows no number at zero', () => {
  const o = owner();
  assert.equal(railInbox({ model: model([]), storeId: 'store' }, o), null, 'complete empty read in scope and elsewhere: no entry');
  for (const locale of ['en', 'ru', 'zh-CN']) {
    const incomplete = railInbox({ model: model([], { complete: false }), storeId: 'store' }, o, {}, locale)!;
    assert.ok(incomplete.group.hook('needs-you-toggle'), `${locale}: an incomplete zero keeps the entry`);
    assert.equal(incomplete.group.hook('needs-you-count'), null, `${locale}: with no number or badge`);
    assert.doesNotMatch(incomplete.group.textContent, /\d/);
  }
  const other = railInbox({ model: model([row('Elsewhere', 'plan-b')]), storeId: 'store' }, o)!;
  assert.ok(other, 'items in other plans keep the entry');
  assert.equal(other.group.hook('needs-you-count'), null, 'without a number for this session');
  const stale = railInbox({ model: model([]), storeId: 'store' }, o, { stale: 1000, retry() {} })!;
  assert.ok(stale, 'a stale read keeps the entry');
  const positive = railInbox({ model: model([row('First'), row('Second')], { complete: false }), storeId: 'store' }, o)!;
  assert.equal(positive.group.hook('needs-you-count')!.textContent, '2+');
  assert.equal(positive.group.dataset.testid, 'needs-you-inbox');
});

test('the rail and board Needs you badges localize lower bounds but retain numeric attributes', () => {
  const panel = { model: model(Array.from({ length: 1000 }, (_, i) => row(`Task ${i + 1}`)), { complete: false }), storeId: 'store' };
  for (const [locale, shown] of [['ru', '1\u00a0000+'], ['en', '1000+']]) {
    const o = owner();
    const triggerMount = page.el('div');
    view.inboxSection(panel, { locale, mono: 0 }, {
      open() {}, focus() {}, changed() {}, state: new view.CompactInbox(), keys: new Set(['source/plan-a']),
      scopeComplete: true, identity: o.reading, stale: null, triggerMount,
    });
    for (const badge of [railInbox(panel, o, {}, locale)!.group.hook('needs-you-count'), triggerMount.hook('needs-you-count')]) {
      assert.equal(badge?.textContent, shown);
      assert.equal(badge?.dataset.count, '1000');
      assert.equal(badge?.dataset.exact, 'false');
    }
  }
});

test('failed and stale reads keep their line and Retry at the bar while the sheet is closed', () => {
  const o = owner();
  let retried = 0;
  for (const [panel, stale, line] of [
    [{ model: { ...model([]), availability: 'invalid' }, storeId: 'store' }, null, 'needs-you-unavailable'],
    [{ model: model([row('First')]), storeId: 'store' }, 1000, 'needs-you-stale'],
  ] as const) {
    const part = railInbox(panel, o, { stale, retry: () => retried++ })!;
    assert.equal(o.current(), null);
    assert.equal(part.group.hook('needs-you-sheet'), null, 'the sheet is closed');
    const alert = part.alerts.find((a: FakeElement) => a.hook(line));
    assert.ok(alert, `${line} is at the bar`);
    alert!.hook('needs-you-retry')!.querySelector('button')!.click();
  }
  assert.equal(retried, 2);
});

test('the entry opens its sheet; one overlay at a time, also against the summary dialog', () => {
  const o = owner();
  o.open({ id: 'summary', kind: 'dialog', opener: 'more-trigger' });
  const panel = { model: model([row('First')]), storeId: 'store' };
  let part = railInbox(panel, o)!;
  const entry = part.group.hook('needs-you-toggle')!;
  assert.equal(entry.getAttribute('aria-expanded'), 'false');
  assert.equal(entry.getAttribute('aria-controls'), view.overlayDomId('needs-you'));
  entry.click();
  assert.equal(o.isOpen('summary'), false, 'opening a sheet closes the summary dialog');
  assert.equal(o.isOpen('needs-you'), true);
  part = railInbox(panel, o)!;
  assert.equal(part.group.hook('needs-you-toggle')!.getAttribute('aria-expanded'), 'true');
  const sheet = part.group.hook('needs-you-sheet')!;
  assert.ok(sheet, 'the sheet paints inside the entry group');
  assert.equal(sheet.getAttribute('role'), 'region');
  assert.equal(sheet.hook('needs-you-heading')!.textContent, 'Needs you');
  assert.ok(sheet.hook('needs-you-content')!.hook('needs-you-row'), 'the same list');
  assert.ok(sheet.hook('needs-you-longest'), 'the oldest known wait leads the sheet');
  assert.ok(part.group.hook('needs-you-toggle')!.querySelector('time') || part.group.hook('needs-you-toggle')!.textContent.includes('longest known wait'), 'and stays in the entry name');
  // A sub-agent entry replaces it, and the summary dialog replaces that in turn.
  const roster = { featured: [], earlier: [], earlierTotal: 0, summary: [{ kind: 'running', count: 1, partial: false, text: '1 running' }], livePartial: false, recorded: true, soFar: false, notes: [], canPage: false };
  const sub = censusFor(roster).railSubagents({ surface: 'panel', plan: { sourceId: 'source', id: 'plan-a' }, currentSession: 'S', env: { locale: 'en' }, runs: null }, o);
  sub.group.hook('subagent-entry')!.click();
  assert.equal(o.isOpen('subagents'), true);
  assert.equal(o.isOpen('needs-you'), false);
  assert.equal(railInbox(panel, o)!.group.hook('needs-you-sheet'), null);
  o.open({ id: 'summary', kind: 'dialog', opener: 'more-trigger' });
  assert.equal(o.isOpen('subagents'), false, 'the summary dialog closes an open sheet');
  // Activating the entry again closes it.
  const again = railInbox(panel, o)!.group.hook('needs-you-toggle')!;
  again.click(); assert.equal(o.isOpen('needs-you'), true);
  railInbox(panel, o)!.group.hook('needs-you-toggle')!.click(); assert.equal(o.current(), null);
});

test('a change of reading closes the sheet, and resets its scope and its opened item', () => {
  const o = owner('reading-a'), state = new view.CompactInbox();
  const panel = { model: model([row('First', 'plan-b')]), storeId: 'store' };
  let part = railInbox(panel, o, { state })!;
  part.group.hook('needs-you-toggle')!.click();
  part = railInbox(panel, o, { state })!;
  part.group.hook('needs-you-other-plans')!.querySelector('button')!.click();
  assert.equal(state.all, true, 'widened to All plans');
  state.opened = 'First';
  part = railInbox(panel, o, { state })!;
  assert.ok(part.group.hook('needs-you-sheet'), 'a repaint of the same reading keeps the sheet and its scope');
  assert.equal(state.all, true);
  assert.equal(o.setReading('reading-b'), true, 'another plan, session or account closes the sheet');
  part = railInbox(panel, o, { state, identity: o.reading })!;
  assert.equal(part.group.hook('needs-you-sheet'), null);
  assert.equal(part.group.hook('needs-you-toggle')!.getAttribute('aria-expanded'), 'false');
  assert.equal(state.all, false, 'the scope choice belongs to the old reading');
  assert.equal(state.opened, null, 'an opened item belongs to the old reading');
});

test('reload restores no rail expansion and never writes the stored rail value', async () => {
  let stored: LanguageStorageValue | undefined = { v: 1, hidden: [], expanded: { panel: true, page: true }, dismissed: {} };
  let sets = 0;
  const storage = { get: async (key: string) => key === DEVICE_VIEW_KEY ? structuredClone(stored) : undefined, set: async (_key: string, value: LanguageStorageValue) => { sets++; stored = structuredClone(value); } };
  const device = new DeviceViewState(storage, () => {});
  await device.refresh(true);
  assert.equal(device.expanded('panel'), true, 'an earlier version saved the rail open');
  const o = owner();
  const panel = { model: model([row('First')]), storeId: 'store', device };
  let part = railInbox(panel, o)!;
  assert.equal(part.group.hook('needs-you-toggle')!.getAttribute('aria-expanded'), 'false', 'the footer starts closed');
  assert.equal(part.group.hook('needs-you-sheet'), null);
  part.group.hook('needs-you-toggle')!.click();
  part = railInbox(panel, o)!;
  assert.ok(part.group.hook('needs-you-sheet'));
  part.group.hook('needs-you-toggle')!.click();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(sets, 0, 'opening and closing the sheet writes nothing');
  // A write that shares the record (Hide) keeps the earlier rail value as found.
  assert.equal(await device.hide(JSON.stringify(['store', 'source', 'plan-a', 'First', 1])), true);
  assert.equal(sets, 1);
  assert.deepEqual((stored as any).expanded, { panel: true, page: true });
  assert.equal(DEVICE_VIEW_KEY, 'progress-view.v1');
});

test('sub-agent entry words: noun on the first part, plural forms, plus marks and never "0+"', () => {
  const { subagentEntryText } = censusFor(null);
  const part = (kind: string, count: number, partial = false) => ({ kind, count, partial, text: `${count}${partial ? '+' : ''} ${kind}` });
  const words = (summary: any[], language: string, live = false) => [...subagentEntryText(summary, live, language)].map((p: any) => p.text);
  assert.deepEqual(words([], 'en'), ['Nothing running now']);
  assert.deepEqual(words([], 'en', true), ['None seen running']);
  assert.deepEqual(words([part('finished', 4)], 'ru'), ['Сейчас ничего не выполняется'], 'history alone opens records but states nothing running');
  assert.deepEqual(words([], 'zh-CN', true), ['未见运行中的']);
  for (const language of ['en', 'ru', 'zh-CN']) for (const live of [false, true]) assert.doesNotMatch(words([], language, live).join(), /0\+/);
  assert.deepEqual(words([part('running', 1)], 'en'), ['1 sub-agent running']);
  assert.deepEqual(words([part('waiting', 1, true), part('running', 2)], 'en'), ['2 sub-agents running'], 'Needs you counts the one that waits');
  assert.deepEqual(words([part('waiting', 1), part('failed', 1), part('interrupted', 1)], 'en'), ['1 sub-agent failed', '1 interrupted']);
  assert.deepEqual(['en', 'zh-CN'].map(language => words([part('waiting', 1, true)], language)), [['1+ sub-agents waiting'], ['1+ 个子智能体等待中']], 'alone it is said');
  assert.deepEqual(words([part('running', 1)], 'ru'), ['1 субагент выполняется']);
  assert.deepEqual(words([part('running', 3)], 'ru'), ['3 субагента выполняются']);
  assert.deepEqual(words([part('running', 5)], 'ru'), ['5 субагентов выполняются']);
  assert.deepEqual(words([part('running', 21)], 'ru'), ['21 субагент выполняется']);
  assert.deepEqual(words([part('failed', 2, true)], 'ru'), ['2+ субагентов с ошибкой']);
  assert.deepEqual(words([part('waiting', 1)], 'ru'), ['1 субагент ожидает']);
  assert.deepEqual(words([part('waiting', 1, true)], 'ru'), ['1+ субагентов ожидают']);
  assert.deepEqual(words([part('interrupted', 4)], 'ru'), ['4 субагента прерваны']);
  assert.deepEqual(words([part('running', 2)], 'zh-CN'), ['2 个子智能体运行中']);
  assert.deepEqual(words([part('failed', 1), part('interrupted', 1)], 'zh-CN'), ['1 个子智能体失败', '1 interrupted']);
});

test('an empty but recorded sub-agent entry still opens its records, and a failed run read stays at the bar', () => {
  const idle = { key: 'C1', depth: 1, sessionId: 'C1', title: 'Title C1', agent: 'general', openable: false, ran: { kind: 'idle', chip: 'idle', label: 'Idle', time: null, duration: null }, now: null };
  for (const livePartial of [false, true]) {
    const roster = { featured: [idle], earlier: [], earlierTotal: 0, summary: [], livePartial, recorded: true, soFar: false, notes: [{ kind: 'runs-error' }], canPage: false };
    const o = owner();
    const input = { surface: 'panel', plan: { sourceId: 'source', id: 'plan-a' }, currentSession: 'S', env: { locale: 'en' }, runs: { retryRead() {} } };
    let part = censusFor(roster).railSubagents(input, o);
    const entry = part.group.hook('subagent-entry');
    assert.equal(entry.textContent, `Sub-agents: ${livePartial ? 'None seen running' : 'Nothing running now'}`, 'the noun is in the name');
    assert.equal(part.group.dataset.testid, 'subagent-activity');
    assert.ok(part.alerts.some((a: FakeElement) => a.hook('subagent-retry-read')), 'Retry at the bar');
    entry.click();
    part = censusFor(roster).railSubagents(input, o);
    const sheet = part.group.hook('subagent-sheet');
    assert.ok(sheet.hook('subagent-row-C1'), 'the records open in the sheet');
    assert.equal(sheet.hook('observed-more'), null, 'a host-listed idle child is a card, never in the finished and unknown group');
    assert.equal(sheet.hook('subagent-retry-read'), null, 'the Retry is not duplicated inside the sheet');
  }
});

test('the board sub-agent line is one line that expands in place, with failed reads outside it', () => {
  const running = { key: 'C1', depth: 1, sessionId: 'C1', title: 'Title C1', agent: 'general', openable: false, ran: { kind: 'active', chip: 'running', label: 'Running', time: null, duration: null }, now: null };
  const roster = { featured: [running], earlier: [], earlierTotal: 0, summary: [{ kind: 'running', count: 1, partial: false, text: '1 running' }], livePartial: false, recorded: true, soFar: false, notes: [{ kind: 'runs-error' }], canPage: false };
  const section = censusFor(roster).subagentLine({ surface: 'page', plan: { sourceId: 'source', id: 'plan-a' }, currentSession: null, env: { locale: 'en' }, runs: { retryRead() {} } });
  assert.equal(section.dataset.testid, 'subagent-activity');
  const line = section.hook('subagent-line');
  assert.equal(line.tagName, 'DETAILS');
  assert.equal(line.open, false, 'closed until the reader expands it');
  const summary = line.children[0] as FakeElement;
  assert.equal(summary.tagName, 'SUMMARY');
  assert.equal(summary.textContent, 'Sub-agents1 running');
  assert.equal(summary.hook('subagent-count')!.tagName, 'SPAN', 'phrasing content only inside the summary');
  assert.ok(line.hook('subagent-row-C1'), 'the same cards inside the line');
  assert.equal(line.hook('subagent-retry-read'), null);
  assert.ok(section.hook('subagent-retry-read'), 'failed read and Retry visible without expanding');
});

test('retained other-blocked rows with no count-authoritative rows keep the rail entry and their access, not a zero count', () => {
  for (const locale of ['en', 'ru', 'zh-CN']) {
    const o = owner();
    o.open({ id: 'needs-you', kind: 'sheet', opener: 'needs-you-toggle' });
    const panel = { model: { availability: 'ready', needsYou: [], alsoBlocked: [{ planKey: 'other' }], counts: { needsYou: 0, alsoBlocked: 0 }, complete: false }, storeId: 'store' };
    const part = railInbox(panel, o, { keys: new Set(['other']) }, locale)!;
    assert.ok(part, `${locale}: the entry stays`);
    assert.equal(part.group.hook('needs-you-count'), null);
    assert.ok(part.group.hook('also-blocked'), 'retained blocked work stays reachable in the sheet');
    assert.doesNotMatch(part.group.textContent, /\b0\+/);
  }
});

test('an opened item carries one answer box; its words stay when the item leaves, and a closed row shows that they are unsent', async () => {
  const o = owner(), state = new view.CompactInbox(), said: string[] = [], focused: string[] = [];
  const replies = new view.Replies({ host: {}, surface: 'panel', visibleSession: () => null, folder: () => null, tied: () => false, account: () => '', pageGuard: () => false, otherBusy: () => false, language: () => 'en', announce: (text: () => string) => said.push(text()), added() {}, changed() {} });
  let rows = [row('First'), row('Second'), row('Third')];
  const paint = () => {
    replies.settle(rows, true);
    return view.railInbox({ model: model(rows), storeId: 'store', device: { canHide: true, hidden: () => false } }, { locale: 'en', mono: 0, live: { sessions: new Map() }, boundSource: 'source', reply: replies }, {
      open() {}, focus: (hook: string) => focused.push(hook), changed() {}, state, keys: new Set(['source/plan-a']), scopeComplete: true, identity: o.reading, stale: null, overlay: o })?.group as FakeElement | undefined;
  };
  const shown = (group = paint()) => group!.querySelectorAll('[data-testid="needs-you-row"]').map(n => n.dataset.task);
  paint()!.hook('needs-you-toggle')!.click();
  assert.equal(paint()!.querySelectorAll('textarea').length, 0, 'no box while nothing is opened');
  state.opened = 'Second';
  assert.equal(paint()!.querySelectorAll('textarea').length, 1, 'one box at most');
  replies.type(rows[1], 'CSV');
  state.opened = 'First';
  let second = paint()!.querySelectorAll('[data-testid="needs-you-row"]')[1]!;
  assert.equal(second.hook('needs-you-reply-mark')!.textContent, 'Unsent answer'); assert.equal(second.hook('needs-you-category'), null);
  state.opened = 'Second';
  second = paint()!.querySelectorAll('[data-testid="needs-you-row"]')[1]!;
  assert.equal(second.hook('needs-you-reply-mark'), null); assert.ok(second.hook('needs-you-category')); assert.ok(second.hook('needs-you-hide'));
  rows = [rows[0], rows[2]];
  const group = paint()!;
  assert.deepEqual(shown(group), ['First', 'Second', 'Third'], 'it stays in its place');
  assert.equal(group.hook('needs-you-count')!.dataset.count, '2', 'uncounted');
  second = group.querySelectorAll('[data-testid="needs-you-row"]')[1]!;
  assert.equal(second.hook('needs-you-hide'), null); assert.equal(second.hook('needs-you-wait'), null);
  assert.equal(second.hook('needs-you-reply-line')!.textContent, 'That no longer waits for you'); assert.equal(second.querySelector('textarea')!.value, 'CSV');
  rows = [];
  assert.deepEqual(shown(), ['Second'], 'also when nothing else is left'); assert.equal(paint()!.hook('needs-you-empty'), null);
  second = paint()!.querySelector('[data-testid="needs-you-row"]')!;
  second.fire('keydown', { key: 'Escape' });
  assert.deepEqual(focused, ['needs-you-heading']); assert.equal(paint(), undefined, 'closing it ends it');
});
