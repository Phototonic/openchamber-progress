import { test } from 'node:test';
import assert from 'node:assert/strict';
import { directoryMatch, directoryMatchParameters, OPEN_SPEC_CANDIDATE_LIMITS, type Store } from '../../shared/store.ts';
import type { PlanState } from '../../shared/progress.ts';
import { productionFixture } from '../fixtures/production.ts';

type Session = { source: string; id: string; directory?: string };
type Plan = { source: string; id: string; directory: string; session: string; links: string[]; contributors: (string | undefined)[]; archived: boolean };
type Library = { sessions: Session[]; plans: Plan[] };

const byKey = (a: { source: string; id: string }, b: { source: string; id: string }) => a.source < b.source ? -1 : a.source > b.source ? 1 : a.id < b.id ? -1 : 1;
const spelling = (value: string, native: boolean) => native ? value.replaceAll('\\', '/').replace(/^[a-z]:/i, drive => drive.toUpperCase()) : value;
/** Plain reference for the SQL filter: direct directory, coordinator, links, contributions, one source at a time. */
function expected({ sessions, plans }: Library, directory: string, native: boolean) {
  return plans.filter(p => spelling(p.directory, native) === directory || [p.session, ...p.links, ...p.contributors].some(id =>
    sessions.some(s => s.source === p.source && s.id === id && s.directory !== undefined && spelling(s.directory, native) === directory))).toSorted(byKey);
}
const names = (plans: { source?: string; sourceId?: string; id: string }[]) => plans.map(p => `${p.source ?? p.sourceId}/${p.id}`);

function insert(store: Store, { sessions, plans }: Library) {
  const { db } = store;
  const run = (table: string, ...values: (string | number)[]) => db.prepare(`INSERT INTO ${table} VALUES(${values.map(() => '?').join(',')})`).run(...values);
  const at = '2026-01-01T00:00:00.000Z';
  db.exec('BEGIN');
  for (const s of sessions) run('sessions', s.source, s.id, JSON.stringify({ sourceId: s.source, sessionId: s.id, agent: 'build', ...(s.directory === undefined ? {} : { directory: s.directory }), parentId: null, ancestry: [], verifiedSource: true }));
  for (const p of plans) {
    const revision = Math.max(1, p.contributors.length);
    const snapshot = JSON.stringify({ id: p.id, sourceId: p.source, title: p.id, sessionId: p.session, revision, structuralRevision: 1, lifecycle: 'finished', reportedAt: at,
      directory: p.directory, items: [], links: p.links.map(sessionId => ({ sessionId, itemIds: [] })), boundCanonicalPath: '/synthetic/tasks.md',
      document: { state: 'captured', checklistSynchronized: false, currentFile: 'not-rechecked', captureId: 1, canonicalPath: '/synthetic/tasks.md' } } satisfies PlanState & { boundCanonicalPath: string });
    run('plans', p.source, p.id, revision, snapshot);
    p.contributors.forEach((attributedSessionId, i) => {
      run('revisions', p.source, p.id, i + 1, snapshot, '{}');
      run('contributions', p.source, p.id, i + 1, JSON.stringify({ revision: i + 1, reporterSessionId: 'reporter', attributedSessionId, mode: 'direct', itemIds: [], reportedAt: at }));
    });
  }
  db.exec('COMMIT');
}
/** Two registered sources, and archived plans through the real cleanup path. */
function fixture(library: Library) {
  const f = productionFixture();
  f.store.registerSource({ id: 'source-other', configRoot: `${f.root}/other-config`, dataRoot: `${f.root}/other-data`, verified: true });
  insert(f.store, library);
  const { storeId } = f.store.list();
  for (const p of library.plans) if (p.archived) f.store.cleanup('archive', { storeId, source: p.source, plan: p.id, rev: Math.max(1, p.contributors.length), cleanupRev: 0, oid: `archive-${p.id}` });
  return f;
}
function pages(store: Store, options: Parameters<Store['list']>[0], limit: number) {
  const out: string[] = [];
  for (let cursor: number | null = 0; cursor !== null;) {
    const page = store.list({ ...options, limit, cursor });
    assert(page.data.length <= limit);
    out.push(...names(page.data));
    assert.equal(page.nextCursor, page.nextCursor === null ? null : String(cursor + limit));
    cursor = page.nextCursor === null ? null : Number(page.nextCursor);
  }
  return out;
}
const plan = (id: string, over: Partial<Plan> = {}): Plan => ({ source: 'source-fixture', id, directory: '/synthetic/elsewhere', session: 'nobody', links: [], contributors: [], archived: false, ...over });

test('each association alone selects a plan, and another source with equal ids does not', () => {
  const here = '/synthetic/here', source = 'source-fixture', other = 'source-other';
  const library: Library = {
    sessions: [{ source, id: 'here', directory: here }, { source, id: 'away', directory: '/synthetic/away' }, { source, id: 'bare' },
      { source: other, id: 'here', directory: '/synthetic/away' }, { source: other, id: 'away', directory: here }],
    plans: [plan('direct', { directory: here }), plan('coordinator', { session: 'here' }), plan('linked', { links: ['away', 'here'] }), plan('contributed', { contributors: ['away', 'here'] }),
      plan('unrelated', { session: 'away', links: ['away'], contributors: ['away', undefined] }), plan('unknown-sessions', { session: 'bare', links: ['missing'], contributors: ['missing'] }),
      plan('coordinator', { source: other, session: 'here' }), plan('linked', { source: other, links: ['here'] }), plan('contributed', { source: other, contributors: ['here'] }), plan('swapped', { source: other, session: 'away' })],
  };
  const f = fixture(library);
  try {
    const rows = ['source-fixture/contributed', 'source-fixture/coordinator', 'source-fixture/direct', 'source-fixture/linked', 'source-other/swapped'];
    assert.deepEqual(names(expected(library, here, false)), rows);
    assert.deepEqual(pages(f.store, { directory: here }, 50), rows);
    assert.deepEqual(pages(f.store, { directory: here, source: other }, 50), ['source-other/swapped']);
    assert.deepEqual(pages(f.store, { directory: here, session: 'here' }, 50), ['source-fixture/contributed', 'source-fixture/coordinator', 'source-fixture/linked']);
    assert.deepEqual(pages(f.store, { directory: '/synthetic/here/' }, 50), []);
  } finally { f.cleanup(); }
});

test('varied libraries match a plain reference in order, paging, archive state and Windows spelling', () => {
  // Small fixed generator: failures repeat, and every association is sparse enough to matter alone.
  let state = 20260101;
  const random = (n: number) => { state = (Math.imul(state, 1103515245) + 12345) >>> 0; return (state >>> 8) % n; };
  const spellings = ['C:\\Work\\Alpha', 'c:\\Work\\Alpha', 'c:/Work/Alpha', 'C:/Work\\Alpha', 'C:/work/Alpha', 'D:/Work/Alpha', '/work/alpha', '/work\\alpha', 'cc:/Work/Alpha', ''];
  for (let round = 0; round < 6; round++) {
    const sources = ['source-fixture', 'source-other'];
    const sessions = sources.flatMap(source => Array.from({ length: 12 }, (_, i): Session => ({ source, id: `s${i}`, ...(random(8) ? { directory: spellings[random(spellings.length)]! } : {}) })).filter(() => random(6)));
    // s12 and s13 never have a row: a plan may name a session that was not recorded.
    const session = () => `s${random(14)}`;
    const plans = sources.flatMap(source => Array.from({ length: 20 }, (_, i): Plan => ({ source, id: `p${i}`, directory: random(4) ? '/none' : spellings[random(spellings.length)]!, session: random(3) ? 's13' : session(),
      links: Array.from({ length: random(3) }, session), contributors: Array.from({ length: random(4) }, () => random(6) ? session() : undefined), archived: random(4) === 0 })));
    const library = { sessions, plans }, f = fixture(library);
    try {
      for (const native of [false, true]) {
        const select = f.store.db.prepare(`SELECT source,id FROM plans WHERE ${directoryMatch(native)} ORDER BY source,id`);
        for (const value of spellings) {
          const directory = spelling(value, native);
          assert.deepEqual(names(select.all(...directoryMatchParameters(directory, directory)) as { source: string; id: string }[]), names(expected(library, directory, native)), `round ${round}, ${native ? 'Windows' : 'plain'} ${directory}`);
          // Two directories: a plan matching either one, once.
          const second = spelling(spellings[random(spellings.length)]!, native);
          const either = new Set([...names(expected(library, directory, native)), ...names(expected(library, second, native))]);
          assert.deepEqual(names(select.all(...directoryMatchParameters(directory, second)) as { source: string; id: string }[]), names(plans.toSorted(byKey)).filter(name => either.has(name)));
        }
      }
      const native = process.platform === 'win32';
      for (const value of spellings) for (const archived of [undefined, 'exclude', 'only'] as const) {
        const reference = names(expected(library, spelling(value, native), native).filter(p => p.archived === (archived === 'only')));
        for (const limit of [1, 3, 50]) assert.deepEqual(pages(f.store, { directory: value, archived }, limit), reference);
      }
    } finally { f.cleanup(); }
  }
});

test('directory reads look sessions up by primary key from the plan, never by scanning a directory', t => {
  const f = fixture({ sessions: [], plans: [] });
  try {
    f.store.bindReads(f.source.id, true);
    const { storeId, sourceBinding } = f.store.list();
    const { db } = f.store, statements: string[] = [], prepare = db.prepare.bind(db);
    t.mock.method(db, 'prepare', (sql: string) => { statements.push(sql); return prepare(sql); });
    f.store.list({ directory: '/synthetic/here' });
    f.store.openSpecCandidates({ storeId, binding: sourceBinding, directories: ['/synthetic/here', '/synthetic/there'], pageSize: OPEN_SPEC_CANDIDATE_LIMITS.pageSize, firstPassPages: 1, secondPassPages: 1 });
    t.mock.restoreAll();
    const filters = [...statements.filter(sql => sql.includes('FROM sessions s')), ...[false, true].map(native => `SELECT id FROM plans WHERE ${directoryMatch(native)}`)];
    assert.equal(filters.length, 4);
    for (const sql of filters) {
      const steps = db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all().map(r => String(r.detail));
      const sessions = steps.filter(step => /^(SCAN|SEARCH) (s|sessions)\b/.test(step));
      assert.equal(sessions.length, 3, steps.join('\n'));
      for (const step of sessions) assert.match(step, /^SEARCH s USING INDEX \S+ \(source=\? AND id=\?\)/);
      for (const step of steps.filter(value => /^(SCAN|SEARCH) c\b/.test(value))) assert.match(step, /^SEARCH c USING INDEX \S+ \(source=\? AND plan=\?\)/);
    }
  } finally { f.cleanup(); }
});
