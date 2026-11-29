// Reported durations in the guest (openspec show-reported-durations §3): capability gate, first-page
// opt-in, validation, joining to complete detail, and the fixed localized labels. Rendered rail/board
// behaviour: reported-durations-qa.ts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { GuestRequest, GuestRequestResult } from '@openchamber/sdk';
import { parseHealth, parseReportedDurations } from '../../ui/shared/adapter.ts';
import { readDetail } from '../../ui/shared/source.ts';
import { doneSpanLabel, planSpanLabel } from '../../ui/shared/reported-durations-view.ts';
import type { Item } from '../../shared/progress.ts';
import type { PlanDetail } from '../../ui/shared/model.ts';
import { HEALTH, SRC, planPage, summary } from './fixtures.ts';
import { REPORTED_DURATION_DETAIL } from '../fixtures/reported-durations.ts';

const ITEMS: Item[] = [
  { id: 'known', title: 'Known', kind: 'task', status: 'done' },
  { id: 'short', title: 'Short', kind: 'task', status: 'done' },
  { id: 'unknown', title: 'Unknown', kind: 'task', status: 'done' },
  { id: 'open', title: 'Reopened', kind: 'task', status: 'working' },
  { id: 'skip', title: 'Skipped', kind: 'task', status: 'skipped' },
];
const PROJECTION = { planMs: 480_000, doneMs: { known: 480_000, short: 30_000, open: 60_000, skip: 60_000, gone: 60_000 } };

type Reply = (q: GuestRequest) => unknown;
function host(reply: Reply, log: GuestRequest[] = []) {
  return { serviceRequest: async (q: GuestRequest): Promise<GuestRequestResult> => { log.push(q); return { status: 200, body: JSON.stringify(reply(q)) } as GuestRequestResult; } };
}
/** Two detail pages; the projection is attached only where the caller's reply puts it. */
function paged(revision: number, projection: unknown, onFirst: (q: GuestRequest) => boolean = (q) => q.query?.reportedDurations === '1') {
  const plan = summary('P-d', ITEMS, { revision });
  return (q: GuestRequest) => q.query?.cursor
    ? planPage(plan, ITEMS.slice(3), [])
    : { ...planPage(plan, ITEMS.slice(0, 3), [], { items: 'next', contributions: null }), ...(onFirst(q) ? { reportedDurations: projection } : {}) };
}
const flags = (log: GuestRequest[]) => log.map((q) => `${q.query?.cursor ? 'next' : 'first'}:${q.query?.reportedDurations ?? '-'}`);

test('only ready health with the exact numeric capability enables the request', () => {
  assert.equal(parseHealth(JSON.stringify({ ...HEALTH, reportedDurations: 1 })).reportedDurations, 1);
  for (const value of [undefined, null, true, 0, 2, '1', {}]) assert.equal(parseHealth(JSON.stringify({ ...HEALTH, reportedDurations: value })).reportedDurations, undefined, String(value));
  assert.equal(parseHealth(JSON.stringify({ ...HEALTH, ready: false, reportedDurations: 1 })).reportedDurations, undefined);
});

test('invalid values read as unknown without spoiling independent figures', () => {
  for (const bad of [undefined, null, [], 'x', { planMs: 1 }, { planMs: 1, doneMs: [] }]) assert.equal(parseReportedDurations(bad), null, JSON.stringify(bad));
  const mixed = parseReportedDurations(JSON.parse('{"planMs":0,"doneMs":{"a":1,"b":0,"c":-5,"d":1.5,"e":"60000","f":9007199254740992,"g":null,"__proto__":60000,"":5}}'));
  assert.ok(mixed);
  assert.equal(mixed.planMs, null);
  assert.deepEqual([...mixed.doneMs], [['a', 1], ['__proto__', 60_000]]);
  for (const planMs of [-1, 1.5, '480000', Number.MAX_SAFE_INTEGER + 1, null]) assert.equal(parseReportedDurations({ planMs, doneMs: { a: 1 } })?.planMs, null);
  assert.equal(parseReportedDurations({ planMs: 480_000, doneMs: {} })?.planMs, 480_000);
  const many = Object.fromEntries(Array.from({ length: 1001 }, (_, i) => [`t${i}`, 1]));
  assert.equal(parseReportedDurations({ planMs: 1, doneMs: many }), null);
});

test('the frozen fixture decodes to the 8-minute example and unknown rows', () => {
  const v = parseReportedDurations(REPORTED_DURATION_DETAIL.reportedDurations);
  assert.equal(v?.planMs, 480_000);
  assert.equal(v?.doneMs.get('known-done'), 480_000);
  assert.equal(v?.doneMs.has('unknown-done'), false);
});

test('absent support sends no option and keeps ordinary detail readable with unknown figures', async () => {
  const log: GuestRequest[] = [];
  const r = await readDetail(host(paged(2, PROJECTION, () => true), log), { sourceId: SRC, id: 'P-d' }, () => 0, undefined, false, false);
  assert.deepEqual(flags(log), ['first:-', 'next:-']);
  assert.ok(r.ok);
  // Even if a reply carried a projection it was not asked for, it is not adopted.
  assert.equal(r.detail.reportedDurations, undefined);
  assert.equal(r.detail.items.length, ITEMS.length);
  const plan = planSpanLabel({ lifecycle: 'completed', revision: 2 }, r.detail, 'en');
  assert.equal(plan?.dataset.duration, 'unknown');
  assert.equal(plan?.textContent, 'Run time unknown');
  assert.equal(doneSpanLabel(ITEMS[0], r.detail, 'en')?.textContent, 'Reported time unknown');
});

test('supported reads ask on the first page only and join spans to current done tasks', async () => {
  const log: GuestRequest[] = [];
  const r = await readDetail(host(paged(2, PROJECTION), log), { sourceId: SRC, id: 'P-d' }, () => 0, undefined, false, true);
  assert.deepEqual(flags(log), ['first:1', 'next:-']);
  assert.ok(r.ok);
  const d = r.detail.reportedDurations;
  assert.equal(d?.planMs, 480_000);
  // A reopened (working), skipped or removed task can never carry a completion span.
  assert.deepEqual([...d!.doneMs], [['known', 480_000], ['short', 30_000]]);
  // A ready reply without the projection still reads, with every figure unknown.
  const bare = await readDetail(host(paged(2, PROJECTION, () => false)), { sourceId: SRC, id: 'P-d' }, () => 0, undefined, false, true);
  assert.ok(bare.ok);
  assert.equal(bare.detail.reportedDurations, undefined);
  // A continuation-page projection is never adopted.
  const late = await readDetail(host((q) => q.query?.cursor ? { ...paged(2, null)(q), reportedDurations: PROJECTION } : paged(2, null, () => false)(q)), { sourceId: SRC, id: 'P-d' }, () => 0, undefined, false, true);
  assert.ok(late.ok);
  assert.equal(late.detail.reportedDurations, undefined);
});

test('a revision restart cannot attach the earlier reply’s spans to the new reading', async () => {
  let firstPages = 0;
  const log: GuestRequest[] = [];
  const r = await readDetail(host((q) => {
    if (!q.query?.cursor) firstPages++;
    // Reading 1 starts at revision 2 with spans, its continuation sees revision 3: restart.
    // Reading 2 is complete at revision 3, where the service could prove nothing.
    if (firstPages === 1) return paged(q.query?.cursor ? 3 : 2, PROJECTION)(q);
    return paged(3, { planMs: null, doneMs: {} })(q);
  }, log), { sourceId: SRC, id: 'P-d' }, () => 0, undefined, false, true);
  assert.ok(r.ok);
  assert.equal(r.restarts, 1);
  assert.deepEqual(flags(log), ['first:1', 'next:-', 'first:1', 'next:-']);
  assert.equal(r.detail.revision, 3);
  assert.equal(r.detail.reportedDurations?.planMs, null);
  assert.equal(r.detail.reportedDurations?.doneMs.size, 0);
});

// ---- Labels: a minimal element stand-in; the view only creates, fills and annotates nodes ----

class Node0 {
  dataset: Record<string, string> = {}; className = ''; title = ''; dateTime = ''; children: (Node0 | string)[] = [];
  readonly tagName: string;
  constructor(tagName: string) { this.tagName = tagName; }
  append(...n: (Node0 | string)[]) { this.children.push(...n); }
  get textContent(): string { return this.children.map((c) => typeof c === 'string' ? c : c.textContent).join(''); }
  set textContent(v: string) { this.children = [v]; }
}
(globalThis as { document?: unknown }).document = { createElement: (tag: string) => new Node0(tag.toUpperCase()) };

const detail = (d?: PlanDetail['reportedDurations'], revision = 4) => ({ revision, reportedDurations: d });
const KNOWN = detail({ planMs: 480_000, doneMs: new Map([['known', 480_000], ['short', 30_000]]) });

test('closed-plan, sub-minute and unknown figures in each language, fixed and never zero', () => {
  const cases = {
    en: { closed: 'Ran for 8 min between reports', short: 'Reported time: <1 min', unknown: 'Reported time unknown', plan: 'Run time unknown' },
    ru: { closed: 'Длился 8 мин по отчётам', short: 'Время по отчётам: <1 мин', unknown: 'По отчётам время неизвестно', plan: 'Длительность неизвестна' },
    'zh-CN': { closed: '按报告历时 8 分钟', short: '报告用时：<1 分钟', unknown: '报告用时未知', plan: '历时未知' },
  };
  for (const [locale, want] of Object.entries(cases)) {
    const closed = planSpanLabel({ lifecycle: 'completed', revision: 4 }, KNOWN, locale)!;
    assert.equal(closed.textContent, want.closed);
    assert.equal(closed.tagName, 'TIME');
    assert.equal((closed as HTMLTimeElement).dateTime, 'PT480S');
    // An active plan gets no header figure, known or unknown; its Done rows keep theirs.
    assert.equal(planSpanLabel({ lifecycle: 'active', revision: 4 }, KNOWN, locale), null);
    assert.equal(planSpanLabel({ lifecycle: 'active', revision: 4 }, detail({ planMs: null, doneMs: new Map() }), locale), null);
    assert.equal(doneSpanLabel(ITEMS[1], KNOWN, locale)!.textContent, want.short);
    const unknown = doneSpanLabel(ITEMS[2], KNOWN, locale)!;
    assert.equal(unknown.textContent, want.unknown);
    assert.equal(unknown.dataset.duration, 'unknown');
    assert.equal(planSpanLabel({ lifecycle: 'completed', revision: 4 }, detail({ planMs: null, doneMs: new Map() }), locale)!.textContent, want.plan);
    // Same value, only the words change: the label ticker hooks (data-elapsed/-age/-elapsed-unknown) are absent.
    for (const node of [closed, unknown, doneSpanLabel(ITEMS[0], KNOWN, locale)!]) {
      assert.deepEqual(Object.keys(node.dataset).filter((k) => k.startsWith('elapsed') || k === 'age' || k === 'received'), []);
    }
  }
  assert.equal(doneSpanLabel(ITEMS[0], KNOWN, 'en')!.dataset.duration, '480000');
});

test('machine-readable durations keep exact milliseconds, never zero, exponent or float noise', () => {
  const cases: [number, string][] = [
    [1, 'PT0.001S'], [500, 'PT0.5S'], [1_000, 'PT1S'], [1_001, 'PT1.001S'], [1_234, 'PT1.234S'], [30_000, 'PT30S'], [480_000, 'PT480S'],
    // Large safe integers stay exact; plain `ms / 1000` would print 9007199254740.99 and 9007199254740.002 here.
    [Number.MAX_SAFE_INTEGER, 'PT9007199254740.991S'], [9_007_199_254_740_001, 'PT9007199254740.001S'],
  ];
  for (const [ms, iso] of cases) {
    const row = doneSpanLabel(ITEMS[0], detail({ planMs: ms, doneMs: new Map([['known', ms]]) }), 'en') as unknown as HTMLTimeElement;
    const plan = planSpanLabel({ lifecycle: 'completed', revision: 4 }, detail({ planMs: ms, doneMs: new Map() }), 'en') as unknown as HTMLTimeElement;
    for (const node of [row, plan]) {
      assert.equal(node.dateTime, iso, String(ms));
      assert.match(node.dateTime, /^PT(0|[1-9]\d*)(\.\d{1,3})?S$/);
      assert.equal(node.dataset.duration, String(ms));
    }
  }
  // A sub-second span: visible "<1 min", a positive machine value, never PT0S.
  const sub = doneSpanLabel(ITEMS[0], detail({ planMs: null, doneMs: new Map([['known', 500]]) }), 'en') as unknown as HTMLTimeElement;
  assert.equal(sub.textContent, 'Reported time: <1 min');
  assert.notEqual(sub.dateTime, 'PT0S');
});

test('figures need complete detail at the plan revision, and only done task rows get one', () => {
  assert.equal(planSpanLabel({ lifecycle: 'completed', revision: 5 }, KNOWN, 'en'), null);
  assert.equal(planSpanLabel({ lifecycle: 'completed', revision: 4 }, null, 'en'), null);
  assert.equal(doneSpanLabel(ITEMS[3], KNOWN, 'en'), null);
  assert.equal(doneSpanLabel(ITEMS[4], KNOWN, 'en'), null);
  assert.equal(doneSpanLabel({ id: 'g', kind: 'group', status: 'done' }, KNOWN, 'en'), null);
});
