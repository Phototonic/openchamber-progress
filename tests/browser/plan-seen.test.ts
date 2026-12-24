// What this device last read of each plan kept in files: which earlier reading a new one is compared with, what is said to be done
// since, and the one record that is kept of it. Synthetic plans and storage only.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bounded, freshTasks, joined, listed, PlanSeen, PLAN_SEEN_LIMITS as L, PLAN_SEEN_RECORD, planSeenId, savedEntries, seenRecord, touched, type SeenEntries, type SeenEntry, type SeenReading } from '../../ui/shared/plan-seen.ts';
import type { DeviceStorageValue } from '../../ui/shared/device-choice.ts';

const MIN = 60_000, DAY = 86_400_000, NOON = Date.parse('2027-05-01T12:00:00Z');
type Task = readonly [key: string, state: string];
const tasks = (states: string, name = (n: number) => `key-of-task-${n}`): Task[] => [...states].map((state, n) => [name(n + 1), ({ x: 'done', o: 'open', s: 'stopped', u: 'unknown' } as Record<string, string>)[state]!]);
/** `states`: x done, o open, s stopped, u not tracked. */
function read(at: number, states: string | readonly Task[], over: Partial<SeenReading> = {}): SeenReading {
  const list = typeof states === 'string' ? tasks(states) : states, of = (state: string) => list.filter(task => task[1] === state).length;
  return { at, complete: true, counts: { total: list.length, done: of('done'), unknown: of('unknown') }, items: list.map(([key, state]) => ({ key, state })), ...over };
}
const counts = (at: number, states: string): SeenReading => read(at, states, { items: null });
const said = (entry: SeenEntry | undefined, reading: SeenReading) => { const found = freshTasks(entry, reading); return found && [found.n, found.at, [...found.keys].map(key => key.split('-').at(-1)).join()]; };
/** The entry after these readings of the open plan. */
const after = (...readings: SeenReading[]) => readings.reduce<SeenEntry | undefined>((entry, reading) => touched(entry, reading), undefined)!;

test('a first reading says nothing, a later one says how many tasks more are done, which, and since when', () => {
  assert.equal(said(undefined, read(NOON, 'xoo')), null);
  const entry = after(read(NOON, 'xooso'));
  assert.equal(said(entry, read(NOON, 'xooso')), null, 'the same reading is not later than itself');
  assert.equal(said(entry, read(NOON + MIN, 'xooso')), null, 'nothing was done');
  assert.deepEqual(said(entry, read(NOON + MIN, 'xxoxo')), [2, NOON, '2,4'], 'one that was stopped counts like one that was open');
});

test('readings without a longer pause keep one starting point; after a pause the last reading is the new one', () => {
  const yesterday = after(read(NOON - DAY, 'xoooo')), first = read(NOON, 'xxooo');
  assert.deepEqual(said(yesterday, first), [1, NOON - DAY, '2']);
  let entry = touched(yesterday, first)!;
  assert.deepEqual(said(entry, first), [1, NOON - DAY, '2'], 'the reading itself does not take its marks away');
  // Read again and again in one sitting, longer than the pause as a whole.
  for (let n = 1; n <= 4; n++) entry = touched(entry, read(NOON + n * 20 * MIN, 'xxooo'))!;
  assert.deepEqual(said(entry, read(NOON + 90 * MIN, 'xxxoo')), [2, NOON - DAY, '2,3']);
  const at = NOON + 80 * MIN;
  assert.deepEqual(said(entry, read(at + L.pauseMs, 'xxxoo')), [2, NOON - DAY, '2,3'], 'a pause of just the limit');
  assert.deepEqual(said(entry, read(at + L.pauseMs + 1, 'xxxoo')), [1, at, '3'], 'and one that is longer');
  entry = touched(entry, read(at + L.pauseMs + 1, 'xxxoo'))!;
  assert.deepEqual([entry.base.at, entry.last.at], [at, at + L.pauseMs + 1]);
});

test('fewer tasks done, and as many as before, say nothing', () => {
  const entry = after(read(NOON, 'xxoo'));
  assert.equal(said(entry, read(NOON + MIN, 'xooo')), null, 'a tick was taken back');
  assert.equal(said(entry, read(NOON + MIN, 'xoxo')), null, 'one ticked, one taken back');
});

test('a task that was reworded or renumbered counts but is not named, and neither is one of several that are written alike', () => {
  const entry = after(read(NOON, [['a', 'open'], ['b', 'open'], ['c', 'open']]));
  assert.deepEqual(said(entry, read(NOON + MIN, [['a', 'done'], ['other', 'done'], ['c', 'open']])), [2, NOON, 'a']);
  const alike: Task[] = [['a', 'open'], ['a.2', 'open'], ['b.7', 'open']], twin = after(read(NOON, alike));
  assert.deepEqual(said(twin, read(NOON + MIN, alike.map(([key]) => [key, 'done'] as const))), [3, NOON, 'b.7'], 'only a key beside its first is one of several');
  assert.equal(twin.last.open!.length, 8);
  // It was one alone, and has a second now: which of them was meant is not known.
  assert.deepEqual(said(entry, read(NOON + MIN, [['a', 'done'], ['a.2', 'open'], ['b', 'open'], ['c', 'open']])), [1, NOON, '']);
});

test('a reading that is cut, or has a task the file does not track, is neither compared nor remembered', () => {
  const entry = after(read(NOON, 'xooo'));
  for (const [why, reading] of [['cut', read(NOON + MIN, 'xxoo', { complete: false })], ['one not tracked', read(NOON + MIN, 'xxou')], ['a run whose lanes nobody tracks', read(NOON + MIN, 'uuuu')], ['no tasks', read(NOON + MIN, '')]] as const) {
    assert.equal(said(entry, reading), null, why);
    assert.equal(touched(entry, reading), entry, why);
    assert.equal(touched(undefined, reading), undefined, why);
    assert.equal(listed(new Map(), [['0'.repeat(16), reading]]).size, 0, why);
  }
});

test('a clock that went backwards compares nothing and starts anew', () => {
  const entry = after(read(NOON, 'xooo'));
  assert.equal(said(entry, read(NOON - MIN, 'xxoo')), null);
  const again = touched(entry, read(NOON - DAY, 'xxoo'))!;
  assert.deepEqual([again.base.at, again.last.at], [NOON - DAY, NOON - DAY]);
  assert.deepEqual(said(again, read(NOON - DAY + MIN, 'xxxo')), [1, NOON - DAY, '3']);
});

test('the list gives a plan without an entry its counts, moves none, and leaves room for each plan it holds', () => {
  const opened = after(read(NOON - DAY, 'xoo')), held: SeenEntries = new Map([['a', opened]]);
  const both = listed(held, [['a', counts(NOON, 'xxx')], ['b', counts(NOON, 'xoo')]]);
  assert.equal(both.get('a'), opened);
  assert.deepEqual([both.get('b')!.last.done, both.get('b')!.last.open], [1, null]);
  assert.deepEqual(said(both.get('b'), counts(NOON + 9 * DAY, 'xxx')), [2, NOON, ''], 'it stays until the plan is opened');
  const again = listed(both, [['a', counts(NOON + DAY, 'xxx')], ['b', counts(NOON + DAY, 'xxx')]]);
  assert.equal(again, both, 'nothing to add');
  // More plans than are kept: those that have a place keep it, reading after reading.
  const many = Array.from({ length: L.plans + 30 }, (_, n) => [`plan-${n}`, counts(NOON, 'xo')] as const), full = listed(new Map(), many);
  assert.equal(full.size, L.plans);
  assert.equal(listed(full, many), full);
});

test('the first reading of the plan itself takes the place of the list’s counts, so that its tasks are named too', () => {
  const entry = listed(new Map(), [['a', counts(NOON, 'xooo')]]).get('a')!, open = touched(entry, read(NOON + MIN, 'xooo'))!;
  assert.deepEqual(said(open, read(NOON + 9 * MIN, 'xxoo')), [1, NOON + MIN, '2']);
  // Something was done in between: the earlier count is worth more than the names.
  const late = touched(entry, read(NOON + MIN, 'xxoo'))!;
  assert.deepEqual(said(late, read(NOON + MIN, 'xxoo')), [1, NOON, '']);
});

test('a plan with more than 200 open tasks is kept with its counts alone, and still counted', () => {
  assert.equal(after(read(NOON, 'o'.repeat(L.openTasks))).last.open!.length, 8 * L.openTasks);
  const entry = after(read(NOON, 'o'.repeat(L.openTasks + 1)));
  assert.equal(entry.last.open, null);
  assert.deepEqual(said(entry, read(NOON + MIN, `x${'o'.repeat(L.openTasks)}`)), [1, NOON, '']);
});

const id = (n: number) => n.toString(16).padStart(16, '0');
test('the record keeps 120 plans and 32 KiB: the oldest lose their tasks first, then their place', () => {
  const small = bounded(new Map(Array.from({ length: L.plans + 5 }, (_, n) => [id(n), after(read(NOON + n, 'xo'))])));
  assert.equal(small.size, L.plans);
  assert.deepEqual([[...small.keys()][0], small.has(id(5)), small.has(id(4))], [id(L.plans + 4), true, false], 'the newest first');
  const large = bounded(new Map(Array.from({ length: L.plans }, (_, n) => [id(n), after(read(NOON + n, 'o'.repeat(40)))]))), bytes = JSON.stringify(seenRecord(large)).length;
  assert.equal(large.size, L.plans, 'none is dropped while counts alone fit');
  assert.ok(bytes <= L.bytes && bytes > L.bytes - 700, `${bytes}`);
  const known = [...large.values()].map(entry => entry.last.open !== null), first = known.indexOf(false);
  assert.ok(first > 20 && known.every((open, n) => open === n < first), 'the newest keep their tasks');
  const huge = Number.MAX_SAFE_INTEGER, widest = { at: huge, done: huge, total: huge, open: null };
  assert.ok(JSON.stringify(seenRecord(new Map(Array.from({ length: L.plans }, (_, n) => [id(n), { base: widest, last: widest }])))).length < L.bytes, 'counts alone always fit');
});

test('another account, folder, tool or path is another plan, and the end of a folder’s name is not', () => {
  const plan = { tool: 'speckit', path: 'specs/001-one' }, one = planSeenId('a', '/fixture/one', plan);
  assert.match(one, /^[0-9a-f]{16}$/);
  assert.equal(planSeenId('a', '/fixture/one/', plan), one);
  assert.equal(planSeenId('', '/fixture/one', plan), planSeenId(null, '/fixture/one', plan));
  assert.equal(new Set([one, planSeenId('b', '/fixture/one', plan), planSeenId(null, '/fixture/one', plan), planSeenId('a', '/fixture/two', plan), planSeenId('a', '/fixture/one', { ...plan, tool: 'gsd' }), planSeenId('a', '/fixture/one', { ...plan, path: 'specs/002-two' })]).size, 6);
});

const good = () => ({ v: 1, plans: [[id(1), [NOON - DAY, 1, 3, 'aaaaaaaabbbbbbbb'], [NOON, 2, 3, null]]] });
test('a record is read exactly or not at all; what is too old or lies in the future is left out', () => {
  assert.deepEqual(seenRecord(savedEntries(good(), NOON)), good());
  assert.equal(savedEntries(undefined, NOON).size, 0);
  const at = (change: (row: any[], record: any) => void) => { const record = good(); change(record.plans[0]!, record); return record; };
  for (const [why, value] of Object.entries({
    null: null, text: 'x', list: [], 'a later version': { ...good(), v: 2 }, 'another field': { ...good(), more: 1 }, 'no plans': { v: 1 }, 'too many plans': { v: 1, plans: Array.from({ length: L.plans + 1 }, (_, n) => [id(n), ...good().plans[0]!.slice(1)]) },
    'a plan twice': at((row, record) => record.plans.push(row)), 'a readable id': at(row => { row[0] = 'specs/001-one'; }), 'a point too short': at(row => { row[1] = [NOON, 1, 3]; }), 'more done than there are': at(row => { row[2] = [NOON, 4, 3, null]; }),
    'half a code': at(row => { row[1] = [NOON, 1, 3, 'aaaa']; }), 'readable tasks': at(row => { row[1] = [NOON, 1, 3, 'Write it']; }), 'a time that is none': at(row => { row[1] = [-1, 1, 3, null]; }), 'a start after the end': at(row => { row[1] = [NOON + 1, 1, 3, null]; }),
  })) assert.throws(() => savedEntries(value, NOON + DAY), why);
  assert.equal(savedEntries(good(), NOON + L.unusedMs).size, 1);
  assert.equal(savedEntries(good(), NOON + L.unusedMs + 1).size, 0, 'not opened for 90 days');
  assert.equal(savedEntries(good(), NOON - 1).size, 0, 'written by a clock that was ahead');
});

test('what a frame read before it knew the record follows the record', () => {
  const saved = after(read(NOON - 2 * DAY, 'xooo'), read(NOON - DAY, 'xxoo')), early = after(read(NOON, 'xxxo'), read(NOON + MIN, 'xxxx'));
  assert.deepEqual(said(joined(saved, early), read(NOON + MIN, 'xxxx')), [2, NOON - DAY, '3,4']);
  // The same sitting, begun in another frame.
  const other = after(read(NOON - DAY, 'xooo'), read(NOON - MIN, 'xxoo'));
  assert.deepEqual(said(joined(other, early), read(NOON + MIN, 'xxxx')), [3, NOON - DAY, '2,3,4']);
  // Another frame read it since; and a list's counts are worth less than what was kept.
  assert.equal(joined(early, saved), early);
  assert.equal(joined(saved, listed(new Map(), [['a', counts(NOON, 'xxxx')]]).get('a')), saved);
  // Its own entry, saved before: nothing is taken for a first reading.
  const next = touched(early, read(NOON + DAY, 'xxxx'))!;
  assert.equal(joined(early, next), next);
});

test('a frame that knows the record keeps the start of its new sitting, also when the reading it starts from was not worth writing', () => {
  const yesterday = after(read(NOON - DAY, 'xooo')), written = joined(yesterday, touched(yesterday, read(NOON, 'xxxo')))!;
  const again = touched(written, read(NOON + 4 * MIN, 'xxxo')), next = touched(again, read(NOON + 40 * MIN, 'xxxx'))!;
  assert.deepEqual(said(joined(written, next), read(NOON + 40 * MIN, 'xxxx')), [1, NOON + 4 * MIN, '4']);
  // A first reading is one only until the record was read.
  assert.deepEqual([after(read(NOON, 'xo')).first, joined(undefined, after(read(NOON, 'xo')))!.first], [true, undefined]);
});

/** A device that several frames share. `mode` is what it answers. */
function device(initial?: unknown) {
  const at = { value: initial as DeviceStorageValue | undefined, gets: 0, sets: 0, supported: true, mode: 'ok' as 'ok' | 'no-get' | 'no-set', now: NOON, changed: 0, held: null as (() => void)[] | null };
  const storage = {
    async get(key: string, options: { scope: 'device' }) { assert.deepEqual([key, options], [PLAN_SEEN_RECORD, { scope: 'device' }]); at.gets++; if (at.held) await new Promise<void>(go => at.held!.push(go)); if (at.mode === 'no-get') throw Error('refused'); return structuredClone(at.value); },
    async set(key: string, value: DeviceStorageValue, options: { scope: 'device' }) { assert.deepEqual([key, options], [PLAN_SEEN_RECORD, { scope: 'device' }]); at.sets++; if (at.mode === 'no-set') throw Error('full'); at.value = structuredClone(value); },
  };
  const frame = (withStorage = true) => new PlanSeen({ storage: withStorage ? storage : null, supported: () => at.supported, changed: () => { at.changed++; }, now: () => at.now });
  return { at, frame };
}
const settle = async () => { for (let i = 0; i < 10; i++) await new Promise<void>(resolve => setImmediate(resolve)); };
const PLAN = { tool: 'speckit', path: 'specs/001-secret-plan' }, FOLDER = '/fixture/secret-folder';
const of = (seen: PlanSeen, reading: SeenReading, account: string | null = 'secret-account') => { const found = seen.fresh(seen.id(account, FOLDER, PLAN), reading); return found && [found.n, found.at, [...found.keys].length]; };

test('the record survives a reload, is shared by the frames, and belongs to one account', async () => {
  const d = device(), rail = d.frame(), key = rail.id('secret-account', FOLDER, PLAN);
  rail.load(); rail.touch(key, read(NOON, 'xooo')); await settle();
  d.at.now = NOON + DAY;
  const reloaded = d.frame(), later = read(NOON + DAY, 'xxxo');
  assert.equal(of(reloaded, later), null, 'nothing is known before the record is read');
  reloaded.load(); await settle();
  assert.equal(d.at.changed, 1, 'and it says once that there is something to paint');
  assert.deepEqual(of(reloaded, later), [2, NOON, 2]);
  assert.equal(of(reloaded, later, 'another'), null);
  reloaded.touch(key, later); await settle();
  // The other frame learns of it with its next list, and compares with the same earlier reading.
  rail.load(); await settle();
  assert.deepEqual(of(rail, later), [2, NOON, 2]);
  d.at.now = NOON + 2 * DAY;
  assert.equal(of(rail, read(d.at.now, 'xxxo')), null, 'opened in the board, read in the rail');
});

test('nothing readable is in the record, however the service spells its keys', async () => {
  const d = device(), seen = d.frame();
  seen.touch(seen.id('secret-account', FOLDER, PLAN), read(NOON, tasks('oos', n => ['Write the secret letter', 'T002', 'restore-offline-mode-x'][n - 1]!))); await settle();
  const text = JSON.stringify(d.at.value);
  assert.match(text, /^\{"v":1,"plans":\[\["[0-9a-f]{16}",\[\d+,0,3,"[0-9a-f]{24}"\],\[\d+,0,3,"[0-9a-f]{24}"\]\]\]\}$/);
  assert.doesNotMatch(text, /secret|fixture|speckit|specs|T002|offline|Write/i);
});

test('it is written only when something was done, or the saved reading is older than five minutes', async () => {
  const d = device(), seen = d.frame(), key = seen.id(null, FOLDER, PLAN), at = async (ms: number, states: string) => { d.at.now = NOON + ms; seen.touch(key, read(d.at.now, states)); await settle(); return d.at.sets; };
  assert.equal(await at(0, 'xoo'), 1);
  assert.equal(await at(MIN, 'xoo'), 1);
  assert.equal(await at(L.rewriteMs, 'xoo'), 1);
  assert.equal(await at(L.rewriteMs + 1, 'xoo'), 2);
  assert.equal(await at(L.rewriteMs + 2, 'xxo'), 3);
  assert.equal(await at(L.rewriteMs + 3, 'xoxo'), 4, 'the same number done, but other tasks');
  const gets = d.at.gets;
  seen.load(); await settle();
  assert.deepEqual([d.at.gets, d.at.sets], [gets + 1, 4], 'reading alone writes nothing');
  assert.equal(seen.listed([[key, counts(NOON, 'xoo')]]), undefined); await settle();
  assert.equal(d.at.sets, 4, 'and neither does a list that adds nothing');
});

test('without device storage nothing is asked of the host, and the frame remembers by itself', async () => {
  for (const [supported, withStorage] of [[false, true], [true, false]] as const) {
    const d = device(), seen = d.frame(withStorage);
    d.at.supported = supported;
    seen.load(); seen.touch(seen.id('secret-account', FOLDER, PLAN), read(NOON, 'xoo')); await settle();
    assert.deepEqual(of(seen, read(NOON + MIN, 'xxo')), [1, NOON, 1]);
    assert.deepEqual([d.at.gets, d.at.sets, d.at.changed], [0, 0, 0]);
  }
});

test('a record that cannot be read is never written over, and a write that fails is kept in the frame until the next one', async () => {
  for (const [value, mode] of [[{ v: 2, plans: [] }, 'ok'], [good(), 'no-get']] as const) {
    const d = device(value), seen = d.frame();
    d.at.mode = mode;
    seen.load(); seen.touch(seen.id('secret-account', FOLDER, PLAN), read(NOON, 'xoo')); await settle();
    assert.equal(d.at.sets, 0);
    assert.deepEqual(d.at.value, value);
    assert.deepEqual(of(seen, read(NOON + MIN, 'xxo')), [1, NOON, 1], 'the frame still knows');
  }
  const d = device(), seen = d.frame(), key = seen.id('secret-account', FOLDER, PLAN);
  d.at.mode = 'no-set';
  seen.touch(key, read(NOON, 'xoo')); await settle();
  assert.deepEqual([d.at.sets, d.at.value], [1, undefined], 'tried once');
  assert.deepEqual(of(seen, read(NOON + MIN, 'xxo')), [1, NOON, 1]);
  d.at.mode = 'ok'; d.at.now = NOON + MIN;
  seen.load(); await settle();
  assert.equal(savedEntries(d.at.value, d.at.now).get(key)!.last.at, NOON);
});

test('one exchange with the storage at a time, and what is read meanwhile goes with the next', async () => {
  const d = device(good()), seen = d.frame(), key = seen.id('secret-account', FOLDER, PLAN);
  d.at.held = []; d.at.now = NOON + MIN;
  seen.load(); seen.load(); seen.touch(key, read(NOON, 'xoo')); seen.touch(key, read(NOON + MIN, 'xxo')); await settle();
  assert.equal(d.at.gets, 1);
  const held = d.at.held; d.at.held = null; held.forEach(go => go()); await settle();
  const saved = savedEntries(d.at.value, d.at.now);
  assert.deepEqual([saved.size, saved.get(key)!.last.done, saved.has(id(1))], [2, 2, true], 'the plans of other frames stay');
  assert.deepEqual([d.at.gets, d.at.sets], [2, 1]);
  // The page is gone: a late answer paints nothing.
  const gone = d.frame(); d.at.held = []; d.at.changed = 0;
  gone.load(); await settle(); gone.dispose(); d.at.held.forEach(go => go()); await settle();
  assert.equal(d.at.changed, 0);
});

test('marks that are gone at the next visit do not come back with the record', async () => {
  const d = device(), seen = d.frame(), key = seen.id('secret-account', FOLDER, PLAN), at = async (ms: number, states: string) => { d.at.now = NOON + ms; const reading = read(d.at.now, states); seen.touch(key, reading); const before = of(seen, reading); await settle(); assert.deepEqual(of(seen, reading), before, 'the exchange changes nothing that is said'); return before; };
  assert.equal(await at(-DAY, 'xooo'), null);
  assert.deepEqual(await at(0, 'xxxo'), [2, NOON - DAY, 2]);
  assert.deepEqual(await at(4 * MIN, 'xxxo'), [2, NOON - DAY, 2], 'nothing new and soon after, so it is not written');
  d.at.changed = 0;
  assert.equal(await at(40 * MIN, 'xxxo'), null);
  assert.deepEqual(await at(41 * MIN, 'xxxx'), [1, NOON + 4 * MIN, 1]);
  assert.equal(d.at.changed, 0);
});

test('a frame that stays open for more than 90 days forgets like the record does', async () => {
  for (const withStorage of [true, false]) {
    const d = device(), seen = d.frame(withStorage), key = seen.id('secret-account', FOLDER, PLAN), other = id(7);
    seen.touch(key, read(NOON, 'xooo')); await settle();
    d.at.now = NOON + L.unusedMs;
    assert.deepEqual(of(seen, read(d.at.now, 'xxoo')), [1, NOON, 1], 'the last moment');
    d.at.now++;
    assert.equal(of(seen, read(d.at.now, 'xxoo')), null, 'nothing old is compared');
    // Another plan is read: the old one is not written back.
    seen.listed([[other, counts(d.at.now, 'xo')]]); await settle();
    if (withStorage) assert.deepEqual([...savedEntries(d.at.value, NOON).keys(), ...(d.at.value as { plans: unknown[][] }).plans.map(row => row[0])], [other]);
    // Opened again, it begins anew.
    seen.touch(key, read(d.at.now, 'xxoo')); await settle();
    assert.equal(of(seen, read(d.at.now, 'xxoo')), null);
    d.at.now += MIN;
    assert.deepEqual(of(seen, read(d.at.now, 'xxxo')), [1, d.at.now - MIN, 1]);
  }
});

test('two frames that write over each other still say what is true', async () => {
  const d = device(), rail = d.frame(), board = d.frame(), key = rail.id(null, FOLDER, PLAN);
  rail.touch(key, read(NOON, 'xooo')); board.touch(key, read(NOON + 1, 'xooo')); d.at.now = NOON + 1; await settle();
  const saved = savedEntries(d.at.value, d.at.now).get(key)!;
  const found = freshTasks(saved, read(NOON + DAY, 'xxoo'))!;
  assert.ok(found.n === 1 && [NOON, NOON + 1].includes(found.at));
});
