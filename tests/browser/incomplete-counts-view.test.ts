import test from 'node:test';
import assert from 'node:assert/strict';
import * as counts from '../../ui/shared/incomplete-counts.ts';
import { DeviceViewState } from '../../ui/shared/device-view-state.ts';
import type { FakeElement } from './fake-page.ts';
import { loadUi } from './ui-modules.ts';
import type { LanguageStorageValue } from '../../ui/shared/language.ts';

const load = (file: string) => { const { page, internals } = loadUi(`ui/shared/${file}.ts`); return { page, internals }; };

test('Retry targets the failed source, independently of normal Load more priority', () => {
  const { page, internals: { IncompleteCounts } } = load('incomplete-counts-view');
  for (const failure of ['page', 'history', 'recovery', 'inbox']) {
    const calls: string[] = [];
    const root = page.el('div');
    const runs = {
      read: { readAt: 1000, capture: {}, recovery: { state: failure === 'recovery' ? 'failed' : 'partial', reason: 'budget' } },
      pageError: failure === 'page', historyRequestFailed: failure === 'history', hasMore: true,
      loadMore: () => calls.push('page'), retryHistory: () => calls.push('history'),
    };
    const inbox = { model: { moreFailed: failure === 'inbox', canContinue: true },
      more: () => calls.push('inbox-more'), retry: () => calls.push('inbox-retry') };
    new IncompleteCounts(() => {}).paint(root, {
      facts: { ...counts.emptyCountFacts(), reasons: ['history-not-loaded'] }, store: 'example', surface: 'panel',
      device: null, runs, inbox, locale: 'en', lastGoodAt: null, refresh: 1,
    });
    root.hook('incomplete-counts-retry')!.click();
    assert.deepEqual(calls, [failure === 'page' ? 'page' : failure === 'inbox' ? 'inbox-retry' : 'history'], failure);
  }
});

test('the retry stays in place, busy, while it reads, and goes only once that worked', () => {
  const { page, internals: { IncompleteCounts } } = load('incomplete-counts-view');
  const calls: string[] = [], counter = new IncompleteCounts(() => {});
  const paint = (state: object, store = 'example') => {
    const root = page.el('div');
    counter.paint(root, { facts: { ...counts.emptyCountFacts(), reasons: ['history-not-loaded'] }, store, surface: 'panel', device: null,
      runs: { read: { readAt: 1000, capture: {}, recovery: { state: 'partial' } }, hasMore: true, loadMore: () => calls.push('page'), ...state },
      inbox: null, locale: 'en', lastGoodAt: null, refresh: 1 });
    return root.hook('incomplete-counts-retry');
  };
  paint({ pageError: true })!.click();
  const busy = paint({ paging: true });
  assert.equal(busy?.getAttribute('aria-disabled'), 'true');
  busy!.click();
  assert.deepEqual(calls, ['page'], 'a second press while it reads asks nothing');
  assert.equal(paint({ pageError: true })?.getAttribute('aria-disabled'), null, 'refused again: ready to press');
  paint({ pageError: true })!.click();
  assert.equal(paint({ paging: true }, 'another'), null, 'another store shows nothing of it');
  assert.equal(paint({ paging: true }), null);
  paint({ pageError: true })!.click(); paint({ paging: true });
  assert.equal(paint({}), null, 'read: the retry is gone');
  assert.equal(paint({ paging: true }), null, 'an ordinary Load more shows no retry');
});

test('an empty finished and unknown group with a continuation never labels zero with a plus', () => {
  const { page, internals: { groupNode } } = load('census-view');
  for (const locale of ['en', 'ru', 'zh-CN']) {
    const roster = { earlier: [], earlierTotal: 0, canPage: true, recorded: true, notes: [{ kind: 'history-partial' }], featured: [] };
    const runs = { continuation: true, showMore() {} };
    const node = groupNode(roster, { surface: 'panel', env: { locale }, runs }, []);
    assert.ok(node);
    assert.doesNotMatch(node.textContent, /\b0\+/);
  }
});

test('a section of idle-only rows still leads with the nothing-running words on the board', () => {
  // Task-linked host children that are idle (complete coverage) or whose current activity is
  // unavailable (incomplete coverage), with no recorded runs: rows but no count part at all.
  const idle = { key: 'C1', depth: 1, sessionId: 'C1', title: 'Title C1', agent: 'general', openable: false,
    ran: { kind: 'idle', chip: 'idle', label: 'Idle', time: null, duration: null }, now: null };
  const unavailable = { ...idle, ran: { ...idle.ran, kind: 'unknown', chip: 'unknown', label: 'Current activity unavailable' } };
  for (const [row, livePartial, words] of [[idle, false, 'Nothing running now'], [unavailable, true, 'None seen running']] as const) {
    const roster = { featured: [row], earlier: [], earlierTotal: 0, summary: [], livePartial, recorded: false, soFar: false,
      hostTruncated: false, notes: [], canPage: false };
    const { internals } = load('census-view');
    internals.rosterFor = () => roster;
    const section = internals.subagentLine({ surface: 'page', plan: { sourceId: 'example', id: 'plan' }, currentSession: 'A', env: { locale: 'en' }, runs: null });
    const label = `${livePartial ? 'incomplete' : 'complete'} coverage`;
    assert.ok(section, label);
    const line = section.querySelector('.ap-sub-line-summary')?.hook('subagent-count');
    assert.ok(line, `${label}: the lead line exists`);
    assert.deepEqual(line.children.map((n: FakeElement) => [n.dataset.kind, n.textContent]), [['none', words]], label);
    assert.ok(section.hook('subagent-row-C1'), `${label}: the idle row is a card`);
    assert.equal(section.hook('observed-more'), null, `${label}: a host-listed child is never in the finished and unknown group`);
    assert.equal(section.hook('subagent-count-more'), null, `${label}: no empty group summary`);
  }
});

test('collapsed board inbox retains its count and region and rebuilds cards from the latest reading on reopen', () => {
  const { page, internals: { inboxSection, CompactInbox } } = load('inbox-view');
  const row = (title: string) => ({ rowKey: title, planKey: 'p', plan: 'p', planTitle: 'Plan',
    task: { id: title, title }, blocker: { state: 'absent' }, revision: 1 });
  const state = new CompactInbox();
  let rows = [row('First request')], busy = false;
  const paint = () => {
    const triggerMount = page.el('div');
    const panel = { model: { availability: 'ready', needsYou: rows, alsoBlocked: [], counts: { needsYou: rows.length, alsoBlocked: 0 },
      complete: true, loadingMore: busy } };
    const box = inboxSection(panel, { locale: 'en' }, { surface: 'page', state, identity: 'reading', stale: null,
      keys: new Set(), scopeComplete: true, plans: [], triggerMount, changed() {} });
    const toggle = triggerMount.hook('needs-you-toggle')!;
    assert.equal(toggle.getAttribute('aria-controls'), box.id);
    return { box, toggle, count: triggerMount.hook('needs-you-count')!, click: () => toggle.click() };
  };
  let view = paint();
  assert.equal(view.toggle.getAttribute('aria-expanded'), 'false');
  assert.ok(view.box.hidden);
  assert.equal(view.box.childElementCount, 0);
  assert.equal(view.count.textContent, '1');
  view.click();
  view = paint();
  assert.equal(view.toggle.getAttribute('aria-expanded'), 'true');
  assert.ok(view.box.hook('needs-you-open-First request'));
  view.click();
  rows = [row('New request'), row('Another request')]; busy = true;
  view = paint();
  assert.equal(view.box.childElementCount, 0);
  assert.equal(view.count.textContent, '2');
  assert.equal(view.count.getAttribute('aria-busy'), 'true');
  view.click();
  view = paint();
  assert.ok(view.box.hook('needs-you-open-New request'));
  assert.ok(view.box.hook('needs-you-open-Another request'));
  assert.equal(view.box.hook('needs-you-open-First request'), null);
});

// The rail entry and its retained other-blocked rows: rail-footer.test.ts.
test('board Needs you entry shows no number or badge for a zero, complete or incomplete, and keeps positive states', () => {
  const { page, internals: { inboxSection, CompactInbox } } = load('inbox-view');
  const row = (title: string) => ({ rowKey: title, planKey: 'p', plan: 'p', planTitle: 'Plan',
    task: { id: title, title }, blocker: { state: 'absent' }, revision: 1 });
  const paint = (surface: 'page' | 'panel', rows: any[], complete: boolean, locale = 'en') => {
    const triggerMount = page.el('div');
    const panel = { model: { availability: 'ready', needsYou: rows, alsoBlocked: [], counts: { needsYou: rows.length, alsoBlocked: 0 }, complete }, storeId: 'example' };
    const box = inboxSection(panel, { locale }, { surface, state: new CompactInbox(), identity: 'reading', stale: null,
      keys: new Set(['p']), scopeComplete: true, plans: [], triggerMount, changed() {} });
    return { box, mount: triggerMount, count: triggerMount.hook('needs-you-count') };
  };
  for (const locale of ['en', 'ru', 'zh-CN']) {
    for (const complete of [true, false]) {
      const view = paint('page', [], complete, locale);
      assert.equal(view.count, null, `board ${locale} ${complete ? 'complete' : 'incomplete'} zero has no badge`);
      assert.doesNotMatch(view.mount.textContent, /\b0\+?/);
      assert.ok(view.mount.hook('needs-you-toggle'), 'the entry itself stays reachable');
    }
  }
  const exact = paint('page', [row('First request')], true).count!;
  assert.equal(exact.textContent, '1'); assert.equal(exact.dataset.exact, 'true');
  const plus = paint('page', [row('First request')], false).count!;
  assert.equal(plus.textContent, '1+'); assert.equal(plus.dataset.exact, 'false');
});

test('removed count controls capture scope from the painted main, not its mount', () => {
  const { page, internals: { coverageFocus, coverageLanding } } = load('app');
  const mount = page.el('div'), main = page.el('main'), dismiss = page.el('button');
  main.dataset.countScope = 'same-reading'; dismiss.dataset.testid = 'incomplete-counts-dismiss';
  main.append(dismiss); mount.append(main);
  const from = coverageFocus(mount, dismiss);
  assert.equal(from?.scope, 'same-reading');
  const next = page.el('main'), menu = page.el('button');
  next.dataset.countScope = 'same-reading'; menu.dataset.testid = 'more-trigger'; next.append(menu);
  assert.equal(coverageLanding(next, from), menu);
  next.dataset.countScope = 'other-reading';
  assert.equal(coverageLanding(next, from), null);
  assert.equal(coverageFocus(mount, page.el('button')), null, 'external focus is never moved');
});

test('dismissal survives reload without removing access to the remaining inbox window', async () => {
  const { page, internals: { IncompleteCounts } } = load('incomplete-counts-view');
  let stored: LanguageStorageValue | undefined, loaded = false;
  const storage = { get: async () => stored, set: async (_key: string, value: LanguageStorageValue) => { stored = value; } };
  const device = new DeviceViewState(storage, () => {}); await device.refresh(true);
  const facts = { ...counts.emptyCountFacts(), reasons: ['plans-not-checked'] };
  const options = { facts, store: 'example', surface: 'panel', device, runs: null, locale: 'en', lastGoodAt: null, refresh: 1,
    inbox: { model: { canContinue: true }, more: () => { loaded = true; } } };
  const view = new IncompleteCounts(() => {}), root = page.el('div');
  view.paint(root, options);
  root.hook('incomplete-counts-dismiss')!.click();
  for (let i = 0; i < 8; i++) await new Promise<void>(resolve => setImmediate(resolve));
  const reloadedDevice = new DeviceViewState(storage, () => {}); await reloadedDevice.refresh(true);
  const identity = counts.countReasonIdentity('example', facts as counts.CountFacts);
  assert(reloadedDevice.dismissed('panel', identity));
  const reloaded = new IncompleteCounts(() => {}), after = page.el('div');
  reloaded.paint(after, { ...options, device: reloadedDevice });
  assert.equal(after.hook('incomplete-counts'), null, 'the note stays dismissed');
  assert(after.hook('incomplete-counts-reopen'), 'a quiet keyboard-focusable disclosure still reaches continuation');
  after.hook('incomplete-counts-reopen')!.click();
  assert.equal(loaded, false, 'reopening the disclosure does not read a window');
  const expanded = page.el('div'); reloaded.paint(expanded, { ...options, device: reloadedDevice });
  assert.equal(expanded.hook('incomplete-counts-toggle')!.getAttribute('aria-expanded'), 'true');
  expanded.hook('incomplete-counts-more')!.click();
  assert(loaded);
  assert(reloadedDevice.dismissed('panel', identity), 'explicit reopening does not erase the saved dismissal');
});

/** One indicator over successive paints, as the frame drives it. Without a state the first read of runs is under way. */
function painter() {
  const { page, internals: { IncompleteCounts } } = load('incomplete-counts-view');
  const { internals: focus } = loadUi('ui/shared/focus-targets.ts', { page });
  const counter = new IncompleteCounts(() => {});
  let refresh = 0;
  const paint = (reasons: string[], state: object = {}, store = 'example', extra: object = {}) => {
    const root = page.el('main');
    counter.paint(root, { facts: { ...counts.emptyCountFacts(), reasons }, store, surface: 'panel', device: null, inbox: null, locale: 'en', lastGoodAt: null, refresh: ++refresh,
      runs: { read: null, state: 'loading', reconciling: false, hasMore: false, ...state }, ...extra });
    page.document.body.replaceChildren(root, ...page.document.body.querySelectorAll('.ap-sr'));
    page.flushFrames();
    return root;
  };
  /** Every announcement so far, in order. */
  const announced = () => page.spoken('[data-testid="incomplete-counts-announcer"]');
  return { focus, paint, announced };
}
const answered = { state: 'ready', read: { readAt: 1000, capture: {}, recovery: { state: 'complete' } } };
const unasked = { state: 'ready', read: { readAt: 1000, capture: {}, recovery: { state: 'not-requested' } } };

test('a first read under way draws and announces nothing; a complete answer leaves it that way', () => {
  const { paint, announced } = painter();
  const root = paint(['runs-unavailable', 'host-not-checked']);
  assert.equal(root.childElementCount, 0, 'no line, and no space kept for one');
  assert.deepEqual(announced(), []);
  assert.equal(paint(['history-not-loaded'], { ...unasked, reconciling: true }).childElementCount, 0, 'nor while the first history request runs');
  assert.equal(paint([], answered).childElementCount, 0);
  assert.deepEqual(announced(), []);
});

test('a first read answered with a gap shows the line and announces it once', () => {
  const { paint, announced } = painter();
  // The reasons are the same before and after the answer: being held back must not count as being announced.
  paint(['history-not-loaded']);
  assert.deepEqual(announced(), []);
  const root = paint(['history-not-loaded'], answered);
  assert.ok(root.hook('incomplete-counts'));
  assert.deepEqual(announced(), ['Counts may be incomplete.']);
  assert.ok(paint(['history-not-loaded'], answered).hook('incomplete-counts'));
  assert.deepEqual(announced(), ['Counts may be incomplete.'], 'a further paint does not repeat it');
});

test('a line that stands stays while history is requested, and Load more keeps its focus', () => {
  const { paint, focus } = painter();
  let asked = 0;
  const partial = { state: 'ready', read: { readAt: 1000, capture: {}, recovery: { state: 'partial' } }, retryHistory: () => { asked++; } };
  const before = paint(['history-not-loaded'], partial);
  before.hook('incomplete-counts-toggle')!.click();
  const more = before.hook('incomplete-counts-more')!;
  more.focus(); more.click();
  assert.equal(asked, 1);
  const key = focus.focusKey(before);
  const during = paint(['history-not-loaded'], { ...partial, reconciling: true });
  const busy = during.hook('incomplete-counts-more');
  assert.equal(busy?.getAttribute('aria-disabled'), 'true');
  assert.equal(focus.focusOwner(during, key), busy, 'the focus has a control to return to');
  assert.ok(paint(['history-not-loaded'], { ...partial, reconciling: true }).hook('incomplete-counts'), 'and in every paint until it ends');
  assert.equal(paint([], answered).hook('incomplete-counts'), null);
  assert.equal(paint(['history-not-loaded'], { ...unasked, reconciling: true }).hook('incomplete-counts'), null, 'once it is gone, the next read shows none');
});

test('the session list alone does not hold the line back', () => {
  const { paint, announced } = painter();
  assert.ok(paint(['host-not-checked'], answered).hook('incomplete-counts'));
  assert.deepEqual(announced(), ['Counts may be incomplete.']);
});

test('another store starts afresh, and coming back is a new start too', () => {
  const { paint } = painter();
  assert.ok(paint(['history-not-loaded'], answered, 'one').hook('incomplete-counts'));
  assert.equal(paint(['runs-unavailable'], {}, 'two').childElementCount, 0);
  assert.equal(paint(['runs-unavailable'], {}, 'one').childElementCount, 0);
  assert.ok(paint(['runs-unavailable'], { state: 'error' }, 'one').hook('incomplete-counts'));
});

test('a failed read keeps its own line while another is under way, and a failed first read shows the indicator', () => {
  const { paint, announced } = painter();
  const root = paint(['runs-unavailable', 'plans-not-checked'], {}, 'example', { inbox: { model: { moreFailed: true, canContinue: true }, retry() {}, more() {} } });
  assert.ok(root.hook('incomplete-counts-load-error'));
  assert.ok(root.hook('incomplete-counts-retry'));
  assert.equal(root.hook('incomplete-counts'), null);
  assert.ok(paint(['runs-unavailable'], { state: 'error' }).hook('incomplete-counts'));
  assert.deepEqual(announced(), ['Counts may be incomplete.']);
});

test('a dismissed note keeps its quiet Load more for after the first read, then through later ones', () => {
  const { paint } = painter();
  const dismissed = { device: { dismissed: () => true }, inbox: { model: { canContinue: true }, more() {} } };
  assert.equal(paint(['plans-not-checked'], {}, 'example', dismissed).childElementCount, 0);
  assert.ok(paint(['plans-not-checked'], answered, 'example', dismissed).hook('incomplete-counts-reopen'));
  assert.ok(paint(['plans-not-checked'], { ...answered, reconciling: true }, 'example', dismissed).hook('incomplete-counts-reopen'));
});
