// Guest side of the turn observation (docs/contracts.md "Turn observation", docs/ui/plan-header.md): reply
// validation against each enclosing row, localized copy, pin checks, and the board-search selection
// holder driven by the production SearchController over a REAL in-process service and Store.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { test, type TestContext } from 'node:test';
import type { GuestRequest } from '@openchamber/sdk';
import { parsePlanPage, parsePlansPage, parseSearchState } from '../../ui/shared/adapter.ts';
import { parseTurnObservation, sameTurnObservation, turnObservationFor, turnObservationText, type TurnObservationPin } from '../../ui/shared/turn-observation.ts';
import { SearchController, type SearchCriteria } from '../../ui/shared/search.ts';
import { EMPTY_LIVE } from '../../ui/shared/live.ts';
import { ALL } from '../../ui/shared/scope.ts';
import { TurnObservations } from '../../service/turn-observations.ts';
import { Store } from '../../shared/store.ts';
import type { ItemInput } from '../../shared/progress.ts';
import { productionFixture } from '../fixtures/production.ts';
import { startTurnEventService } from '../fixtures/turn-event-service.ts';
import { TURN_OBSERVATION_READS as reads } from '../fixtures/turn-observation.ts';

const shown = reads.shown.list.data[0].turnObservation!;
const pin: TurnObservationPin = { storeId: shown.storeId, binding: { sourceId: shown.source, verified: true }, source: shown.source, plan: shown.plan, revision: shown.revision, cleanupRev: shown.cleanupRev };

test('an annotation is kept only when every pin agrees with its row and reply', () => {
  assert.deepEqual(parseTurnObservation(shown, pin), { kind: 'turn-finished', role: 'main', count: 3, revision: 4, cleanupRev: 2 });
  for (const [what, value, at] of [
    ['other store', { ...shown, storeId: 'store-other' }, pin],
    ['other plan', { ...shown, plan: 'plan-other' }, pin],
    ['other source', { ...shown, source: 'source-other' }, pin],
    ['older revision', { ...shown, revision: 3 }, pin],
    ['other cleanup generation', { ...shown, cleanupRev: 1 }, pin],
    ['zero', { ...shown, workingTaskCount: 0 }, pin],
    ['over the plan bound', { ...shown, workingTaskCount: 1001 }, pin],
    ['fraction', { ...shown, workingTaskCount: 1.5 }, pin],
    ['unknown kind', { ...shown, kind: 'turn-started' }, pin],
    ['unknown role', { ...shown, role: 'other' }, pin],
    ['extra field', { ...shown, error: 'detail' }, pin],
    ['missing field', (({ role: _role, ...rest }) => rest)(shown), pin],
    ['null', null, pin],
    ['unverified binding', shown, { ...pin, binding: { sourceId: shown.source, verified: false } }],
    ['binding to another source', shown, { ...pin, binding: { sourceId: 'source-other', verified: true } }],
    ['missing plan', shown, { ...pin, revision: null }],
  ] as const) assert.equal(parseTurnObservation(value, at), undefined, what);
});

test('list rows and search-state rows carry it; detail pages and broken annotations do not fail the read', () => {
  assert.equal(parsePlansPage(JSON.stringify(reads.shown.list)).data[0].turnObservation?.count, 3);
  assert.equal(parsePlansPage(JSON.stringify(reads.childFailed.list)).data[0].turnObservation?.role, 'subagent');
  for (const stage of [reads.absent, reads.cleared]) assert.equal(Object.hasOwn(parsePlansPage(JSON.stringify(stage.list)).data[0], 'turnObservation'), false);
  // The selected-plan note follows the current list or freshness row, never a cached detail page.
  assert.equal(Object.hasOwn(parsePlanPage(JSON.stringify(reads.shown.detail)).plan, 'turnObservation'), false);
  const keys = [{ source: shown.source, plan: shown.plan }];
  assert.equal(parseSearchState(JSON.stringify(reads.shown.searchState), shown.storeId, keys).data[0].turnObservation?.count, 3);
  assert.equal(Object.hasOwn(parseSearchState(JSON.stringify(reads.cleared.searchState), shown.storeId, keys).data[0], 'turnObservation'), false);
  const broken = structuredClone(reads.shown);
  broken.list.data[0].turnObservation!.revision = 3;
  (broken.searchState.data[0] as { cleanup: unknown }).cleanup = { state: 'archived', revision: 2 };
  assert.equal(parsePlansPage(JSON.stringify(broken.list)).data[0].turnObservation, undefined);
  assert.equal(parsePlansPage(JSON.stringify(broken.list)).data[0].revision, 4);
  assert.equal(parseSearchState(JSON.stringify(broken.searchState), shown.storeId, keys).data[0].turnObservation, undefined);
  const unbound = structuredClone(reads.shown.list);
  unbound.sourceBinding = { sourceId: null, verified: false };
  assert.equal(parsePlansPage(JSON.stringify(unbound)).data[0].turnObservation, undefined);
});

test('the note belongs only to an active visible plan at the same pin', () => {
  const o = parseTurnObservation(shown, pin)!;
  const plan = { lifecycle: 'active', revision: 4, cleanup: { state: 'visible', revision: 2 } };
  assert.equal(turnObservationFor(plan, o), o);
  assert.equal(turnObservationFor({ ...plan, revision: 5 }, o), null);
  assert.equal(turnObservationFor({ ...plan, cleanup: { state: 'visible', revision: 3 } }, o), null);
  assert.equal(turnObservationFor({ ...plan, cleanup: { state: 'archived', revision: 2 } }, o), null);
  assert.equal(turnObservationFor({ ...plan, lifecycle: 'completed' }, o), null);
  assert.equal(turnObservationFor(plan, null), null);
  assert.ok(sameTurnObservation(o, { ...o }) && sameTurnObservation(null, undefined) && !sameTurnObservation(o, { ...o, count: 2 }) && !sameTurnObservation(o, null));
});

test('one quiet localized sentence: observed turn, then reported state, with plural counts', () => {
  const t = (kind: 'turn-finished' | 'turn-failed', role: 'main' | 'subagent', count: number, language: 'en' | 'ru' | 'zh-CN') => turnObservationText({ kind, role, count }, language);
  assert.equal(t('turn-finished', 'main', 3, 'en'), 'Turn ended; 3 tasks still marked working');
  assert.equal(t('turn-finished', 'main', 1, 'en'), 'Turn ended; 1 task still marked working');
  assert.equal(t('turn-failed', 'main', 2, 'en'), 'Turn failed; 2 tasks still marked working');
  assert.equal(t('turn-failed', 'subagent', 1, 'en'), 'Sub-agent turn failed; 1 task still marked working');
  assert.equal(t('turn-finished', 'subagent', 4, 'en'), 'Sub-agent turn ended; 4 tasks still marked working');
  assert.equal(t('turn-finished', 'main', 1, 'ru'), 'Ход завершён; 1 задача всё ещё отмечена как «в работе»');
  assert.equal(t('turn-finished', 'main', 3, 'ru'), 'Ход завершён; 3 задачи всё ещё отмечены как «в работе»');
  assert.equal(t('turn-failed', 'subagent', 5, 'ru'), 'Ход субагента завершился с ошибкой; 5 задач всё ещё отмечены как «в работе»');
  assert.equal(t('turn-finished', 'main', 21, 'ru'), 'Ход завершён; 21 задача всё ещё отмечена как «в работе»');
  assert.equal(t('turn-finished', 'main', 3, 'zh-CN'), '轮次结束；仍有 3 个任务标记为进行中');
  assert.equal(t('turn-failed', 'subagent', 1, 'zh-CN'), '子智能体轮次失败；仍有 1 个任务标记为进行中');
  for (const language of ['en', 'ru', 'zh-CN'] as const) {
    const text = t('turn-failed', 'main', 1000, language);
    assert.doesNotMatch(text, /stuck|idle|dead|завис|卡住/iu);
  }
});

const criteria = (q: string): SearchCriteria => ({ q, source: ALL, lifecycle: ALL, status: ALL, project: ALL, worktree: ALL, session: ALL, archived: false, labels: {} });
const work: ItemInput[] = [
  { id: 'group', title: 'Export group', kind: 'group' },
  ...['one', 'two', 'three'].map(id => ({ id, title: `Export ${id}`, kind: 'task', status: 'working' }) as const),
];

/** Real in-process service and Store behind the production SearchController, searched for `q`. */
async function searchSetup(t: TestContext, q: string) {
  const f = productionFixture();
  f.store.bindReads(f.source.id, true);
  // Recording-generation proof the service pins observations to (as in the backend suite).
  f.store.installSubagentRuns();
  const cacheDir = `${f.root}/guest-data`;
  mkdirSync(cacheDir, { mode: 0o700 });
  const reader = new Store(f.store.file);
  reader.bindReads(f.source.id, true);
  let clock = Date.now() + 60_000;
  const observations = new TurnObservations(cacheDir, () => clock);
  const service = await startTurnEventService(e => observations.observe(reader, e), reader, observations);
  t.after(async () => { try { await service.stop(); } finally { reader.close(); f.cleanup(); } });
  f.store.apply({ op: 'start', oid: 'start', plan: 'export', rev: 0, title: 'Export pipeline', items: work }, f.actor);
  f.store.apply({ op: 'start', oid: 'start-other', plan: 'other', rev: 0, title: 'Export notes', items: work }, f.actor);
  let n = 0;
  const send = async (type: string) => {
    const reply = await service.request(JSON.stringify({ v: 1, requestId: `delivery-${++n}`, event: { id: `event-${n}`, type, at: ++clock,
      session: { id: f.actor.sessionId, parentId: null }, project: { directory: f.actor.directory }, linked: [] } }));
    assert.equal(reply.status, 200);
  };
  let failNext = false;
  // Labelled seam: hold the next search-state reply after the service has answered it.
  let hold: { reached: () => void; release: Promise<void> } | null = null;
  const host = {
    async serviceRequest(q: GuestRequest) {
      if (failNext && q.path === '/v1/search-state') { failNext = false; return { status: 503, body: JSON.stringify({ error: 'busy' }) }; }
      const query = q.query ? `?${new URLSearchParams(q.query as Record<string, string>)}` : '';
      const reply = await service.request(q.body, { method: q.method, path: q.path + query });
      const answered = { status: reply.status, body: await reply.text() };
      if (hold && q.path === '/v1/search-state') { const h = hold; hold = null; h.reached(); await h.release; }
      return answered;
    },
  };
  let changes = 0;
  const c = new SearchController({ service: () => host, changed: () => { changes++; }, visible: () => true });
  const storeId = f.store.list().storeId;
  c.submit('turn', criteria(q), { storeId, binding: { sourceId: f.source.id, verified: true } }, EMPTY_LIVE);
  for (const end = Date.now() + 5_000; !c.view() || c.view()!.busy; ) { assert.ok(Date.now() < end, 'search finished'); await new Promise(r => setTimeout(r, 10)); }
  /** Hold the next search-state reply; resolves `reached` once the service answered, `release()` delivers it. */
  const holdNext = () => {
    let reached!: () => void, release!: () => void;
    const answered = new Promise<void>(r => { reached = r; });
    hold = { reached, release: new Promise<void>(r => { release = r; }) };
    return { answered, release };
  };
  return { f, c, host, send, storeId, holdNext, get changes() { return changes; }, failNext: () => { failNext = true; } };
}

test('a board search selection follows its own freshness row: shown, then cleared by a same-session start at the same revision', async t => {
  const h = await searchSetup(t, 'Export pipeline');
  const { f, c, host, send } = h;
  const key = `${f.source.id}/export`;
  assert.ok(c.view()!.page.hits.some(h => h.plan.key === key));
  c.select(key);
  assert.equal(c.selectedTurn(key), null, 'a search hit never supplies the note');

  await send('turn-finished');
  let before = h.changes;
  assert.equal((await c.revalidate(host)).state, 'fresh');
  assert.deepEqual(c.selectedTurn(key), { kind: 'turn-finished', role: 'main', count: 3, revision: 1, cleanupRev: 0 });
  assert.ok(h.changes > before, 'a newly present annotation repaints at the same revision');

  // A failed freshness read is not evidence either way; the surface hides the note while it fails.
  h.failNext();
  assert.equal((await c.revalidate(host)).state, 'failed');
  assert.equal(c.selectedTurn(key)?.count, 3);

  before = h.changes;
  assert.equal((await c.revalidate(host)).state, 'fresh');
  assert.equal(h.changes, before, 'an unchanged annotation leaves the DOM alone');

  await send('turn-started');
  before = h.changes;
  assert.equal((await c.revalidate(host)).state, 'fresh');
  assert.equal(c.selectedTurn(key), null);
  assert.ok(h.changes > before, 'removal at the same revision repaints');
  assert.equal(c.selectedPlan()?.revision, 1);

  // A later report moves the revision; the old end cannot qualify it.
  await send('turn-finished');
  assert.equal((await c.revalidate(host)).state, 'fresh');
  assert.equal(c.selectedTurn(key)?.count, 3);
  f.store.apply({ op: 'change', oid: 'report', plan: 'export', rev: 1, changes: [{ id: 'one', status: 'done' }] }, f.actor);
  assert.equal((await c.revalidate(host)).state, 'fresh');
  assert.equal(c.selectedTurn(key), null);
  assert.equal(c.selectedPlan()?.revision, 2);

  // Changing the selection never carries a note across plans.
  await send('turn-finished');
  assert.equal((await c.revalidate(host)).state, 'fresh');
  assert.equal(c.selectedTurn(key)?.count, 2);
  c.select(null);
  assert.equal(c.selectedTurn(key), null);
  c.select(key);
  assert.equal(c.selectedTurn(key), null, 'reselecting waits for its own freshness row');
  c.dispose();
});

/** A → B → A while a freshness reply asked for the first A selection is still in flight. */
async function reselectDuring(h: Awaited<ReturnType<typeof searchSetup>>, a: string, b: string) {
  const held = h.holdNext();
  const poll = h.c.revalidate(h.host);
  await held.answered;
  h.c.select(b); h.c.select(a);
  held.release();
  assert.equal((await poll).state, 'fresh');
}

test('a late freshness reply never sets the note on a later selection, even of the same plan', async t => {
  const h = await searchSetup(t, 'Export');
  const a = `${h.f.source.id}/export`, b = `${h.f.source.id}/other`;
  assert.ok([a, b].every(k => h.c.view()!.page.hits.some(hit => hit.plan.key === k)));
  h.c.select(a);
  await h.send('turn-finished');
  await reselectDuring(h, a, b);
  assert.equal(h.c.selectedTurn(a), null, 'no note without a freshness read for this selection');
  // The new selection's own read decides.
  assert.equal((await h.c.revalidate(h.host)).state, 'fresh');
  assert.equal(h.c.selectedTurn(a)?.count, 3);
});

test('a late freshness reply never moves a later selection of the same plan', async t => {
  const h = await searchSetup(t, 'Export');
  const a = `${h.f.source.id}/export`, b = `${h.f.source.id}/other`;
  h.c.select(a);
  h.f.store.apply({ op: 'change', oid: 'report', plan: 'export', rev: 1, changes: [{ id: 'one', status: 'done' }] }, h.f.actor);
  await h.send('turn-finished');
  await reselectDuring(h, a, b);
  assert.equal(h.c.selectedPlan()?.revision, 1, 'the reselected plan keeps its hit metadata until its own read');
  assert.equal(h.c.selectedTurn(a), null);
  assert.equal((await h.c.revalidate(h.host)).state, 'fresh');
  assert.equal(h.c.selectedPlan()?.revision, 2);
  assert.equal(h.c.selectedTurn(a)?.count, 2);
});
