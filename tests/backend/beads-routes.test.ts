import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createBeadsCommands, type BeadsCheck, type BeadsFolderSource, type BeadsRead } from '../../service/beads-cli.ts';
import { createBeadsCopies, nodeBeadsCopyFs, type BeadsCopyResult } from '../../service/beads-copy.ts';
import { createBeadsLog, formatBeadsDiagnostic } from '../../service/beads-diagnostics.ts';
import type { BeadsReading } from '../../service/beads-model.ts';
import { BEADS_READINGS_KEPT, createBeadsService, type BeadsService, type BeadsServiceParts } from '../../service/beads-read.ts';
import { createBeadsStores, type BeadsStoreSearch, type FoundBeadsStore } from '../../service/beads-store.ts';
import { createProgressServer } from '../../service/server.ts';
import {
  BEADS_FLAG_REVISION, BEADS_FORBIDDEN_REPLY_KEYS, BEADS_HEALTH_FLAG, BEADS_ROUTES, BEADS_RUN_FOLDER, parseBdBlocked, parseBdList, parseBdReady, parseBdStatuses, parseBeadsGraphReply, parseBeadsRootsReply,
  type BdReads, type BeadsReason, type BeadsStoreId, type BeadsStoreReason,
} from '../../shared/beads.ts';
import { RUNTIME_FOLDER, type RuntimeEnvironment } from '../../shared/openspec.ts';
import { Store } from '../../shared/store.ts';
import { createFixtureBinding } from '../fixtures/managed.ts';
import { DATA_FILES, METADATA, TABLE, plantStore, nomsOf, snapshot } from './beads-fixture.ts';
import { installBd, type BdRecord } from './beads-standin.ts';

// The two Beads routes over real HTTP: first with stand-ins for the store, the copies and the commands, then with the real
// finder and copies on synthetic stores, and last the service entry itself. No real `bd` runs here, see beads-routes-real.test.ts.

const skipWindows = process.platform === 'win32' ? 'the case needs a POSIX file system' : false;
const TOKEN = 'synthetic-beads-routes-token';
const scratch = mkdtempSync(path.join(realpathSync(tmpdir()), 'beads-routes-'));
after(() => rmSync(scratch, { recursive: true, force: true }));
let counter = 0;
const folder = (name: string): string => { const dir = path.join(scratch, `${name}-${++counter}`); mkdirSync(dir, { mode: 0o700 }); return dir; };
const tick = (ms = 5): Promise<void> => new Promise(resolve => setTimeout(resolve, ms));
function gate() { let open!: () => void; const opened = new Promise<void>(resolve => { open = resolve; }); return { opened, open }; }
async function eventually(what: string, holds: () => boolean): Promise<void> {
  for (const end = Date.now() + 5000; !holds();) { assert.ok(Date.now() < end, what); await tick(); }
}

const fixture = (name: string): string => readFileSync(new URL(`../fixtures/beads/relationships/${name}.json`, import.meta.url), 'utf8');
function value<T>(result: { ok: true; value: T } | { ok: false; reason: string }): T { assert.ok(result.ok, JSON.stringify(result)); return result.value; }
const READS: BdReads = { issues: value(parseBdList(fixture('list'))), ready: value(parseBdReady(fixture('ready'))), blocked: value(parseBdBlocked(fixture('blocked'))), statuses: value(parseBdStatuses(fixture('statuses'))) };
const WHOLE: BeadsReading = { reads: READS, reasons: [] };
const ROOT = 'tb-epic';
/** One root whose title says which store it came from. */
function titled(title: string): BeadsReading {
  const issue = READS.issues.find(entry => entry.facts.id === ROOT)!;
  return { reads: { ...READS, issues: [{ ...issue, typeName: 'epic', parents: [], links: [], facts: { ...issue.facts, title: { text: title } } }] }, reasons: [] };
}

// ---------------------------------------------------------------------------------------------
// Stand-ins
// ---------------------------------------------------------------------------------------------

const idOf = (letter = 'A'): BeadsStoreId => ({ token: letter.repeat(43), projectId: 'tb', database: 'tb' });
/** A store that rests, unless the test changes its fields. */
interface Shown { mark: string; markRefused: BeadsStoreReason | 'conflict' | null; current: boolean }
function fakeStore(shown: Shown, letter = 'A'): FoundBeadsStore {
  const id = idOf(letter);
  return {
    id, location: 'project', folders: ['/workspace/sample', '/workspace/main'],
    matches: other => JSON.stringify(other) === JSON.stringify(id),
    stillCurrent: async () => shown.current,
    mark: async () => shown.markRefused === null ? { ok: true, mark: shown.mark } : { ok: false, reason: shown.markRefused },
    contents: async () => { throw new Error('not used'); }, open: async () => { throw new Error('not used'); },
  };
}
const okCheck = (fingerprint = 'program'): BeadsCheck => ({ kind: 'ok', bd: { version: '1.4.2', prepared: { program: 'bd', leading: [], env: {}, resolved: { fingerprint } as never } } });

/** Every part answers well until told otherwise; `log` holds the calls in order. */
function parts(over: { find?: () => Promise<BeadsStoreSearch>; check?: () => Promise<BeadsCheck>; copy?: (signal: AbortSignal) => Promise<BeadsCopyResult>; read?: (signal: AbortSignal) => Promise<BeadsRead> } = {}) {
  const log: string[] = [], shown: Shown = { mark: 'one', markRefused: null, current: true };
  const seen: { excluded?: readonly string[]; blankSignal?: unknown } = {};
  let copies = 0, most = 0;
  const count = (name: string): number => log.filter(entry => entry === name).length;
  const run: BeadsServiceParts = {
    stores: { find: async () => { log.push('find'); return over.find ? over.find() : { state: 'ready', store: fakeStore(shown) }; } },
    commands: {
      check: async ({ excluded, blank }) => { log.push('check'); seen.excluded = excluded; await blank(); return over.check ? over.check() : okCheck(); },
      read: async ({ signal }) => { log.push('read'); return over.read ? over.read(signal) : { kind: 'read', reading: WHOLE }; },
      shutdown: async () => { log.push('commands down'); },
    },
    copies: {
      blank: async (_store, signal) => { seen.blankSignal = signal; return { ok: false, reason: 'copy-failed' }; },
      copy: async (_store, signal) => {
        log.push('copy');
        if (over.copy) return over.copy(signal!);
        copies++; most = Math.max(most, copies);
        return { ok: true, copy: { mark: shown.mark, acquire: async () => ({ ok: false, reason: 'copy-failed' }), release: async () => { log.push('release'); copies--; return { removed: true, diagnostic: null }; } } };
      },
      shutdown: async () => { log.push('copies down'); },
    },
  };
  return { run, log, shown, seen, count, left: () => copies, most: () => most };
}
/** Settles only when the signal ends it, as a command or a copy does. */
const endless = (signal: AbortSignal): Promise<BeadsRead> => new Promise(resolve => {
  const end = (): void => resolve({ kind: 'read', reading: { reads: null, reasons: ['request-timed-out'] } });
  if (signal.aborted) end(); else signal.addEventListener('abort', end, { once: true });
});

// ---------------------------------------------------------------------------------------------
// The service
// ---------------------------------------------------------------------------------------------

interface Wire { status: number; body: any; text: string; headers: Headers }
interface Harness { base: string; raw(route: string, init: { method?: string; body?: BodyInit; signal?: AbortSignal }): Promise<Wire>; roots(body?: object, signal?: AbortSignal): Promise<Wire>; graph(body?: object): Promise<Wire> }
const DIRECTORY = '/workspace/sample';
async function withRoutes(beads: BeadsService | undefined, run: (h: Harness) => Promise<void>): Promise<void> {
  const store = new Store(path.join(scratch, `store-${++counter}.sqlite`), { create: true });
  const server = createProgressServer(store, TOKEN, undefined, undefined, undefined, undefined, undefined, undefined, beads);
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const raw: Harness['raw'] = async (route, init) => {
    const response = await fetch(base + route, { method: 'POST', ...init, headers: { authorization: `Bearer ${TOKEN}` } });
    const text = await response.text();
    let body: unknown = null; try { body = JSON.parse(text); } catch { /* not json */ }
    return { status: response.status, body, text, headers: response.headers };
  };
  try {
    await run({
      base, raw,
      roots: (body = {}, signal) => raw(BEADS_ROUTES.roots, { body: JSON.stringify({ directory: DIRECTORY, ...body }), signal }),
      graph: (body = {}) => raw(BEADS_ROUTES.graph, { body: JSON.stringify({ directory: DIRECTORY, store: idOf(), root: ROOT, ...body }) }),
    });
  } finally { server.closeAllConnections(); server.close(); await once(server, 'close'); store.close(); }
}
const rootsOf = (reply: Wire) => { assert.equal(reply.status, 200, reply.text); return value(parseBeadsRootsReply(reply.text)); };
const graphOf = (reply: Wire, store = idOf()) => { assert.equal(reply.status, 200, reply.text); return value(parseBeadsGraphReply(reply.text, { directory: DIRECTORY, store, root: ROOT })); };
const refusal = (reply: Wire): [number, unknown] => [reply.status, reply.body];

test('both routes need the bearer, POST, no query and a strict body, and answer fixed codes only', async () => {
  const { run, log } = parts();
  await withRoutes(createBeadsService(run), async h => {
    for (const route of Object.values(BEADS_ROUTES)) {
      for (const headers of [undefined, { authorization: 'Bearer wrong' }]) {
        const reply = await fetch(h.base + route, { method: 'POST', body: '{}', headers });
        assert.deepEqual([reply.status, await reply.json()], [401, { error: 'unauthorized' }]);
      }
      for (const method of ['GET', 'PUT', 'DELETE']) assert.deepEqual(refusal(await h.raw(route, { method })), [405, { error: 'wrong-method' }]);
      assert.deepEqual(refusal(await h.raw(`${route}?directory=/x`, { body: '{}' })), [400, { error: 'invalid' }]);
      const good = route === BEADS_ROUTES.roots ? { directory: DIRECTORY } : { directory: DIRECTORY, store: idOf(), root: ROOT };
      const bad: unknown[] = [
        {}, [], null, 'text', { ...good, extra: 1 }, { ...good, directory: 5 }, { ...good, directory: '' }, { ...good, listed: 'x' }, { ...good, listed: [1] }, { ...good, listed: Array(65).fill('/workspace/other') },
        ...(route === BEADS_ROUTES.roots ? [{ ...good, closed: 'yes' }, { ...good, root: ROOT }] : [{ ...good, root: '' }, { ...good, store: { ...idOf(), path: '/x' } }, { ...good, store: { ...idOf(), token: 'short' } }, { ...good, closed: true }, { directory: DIRECTORY, root: ROOT }]),
      ];
      for (const body of bad) assert.deepEqual(refusal(await h.raw(route, { body: JSON.stringify(body) })), [400, { error: 'invalid' }], JSON.stringify(body)?.slice(0, 90));
      for (const body of ['{', '', new Uint8Array([0x7b, 0xff, 0x7d]), JSON.stringify({ ...good, listed: ['x'.repeat(20_000)] })]) assert.deepEqual(refusal(await h.raw(route, { body: body as BodyInit })), [400, { error: 'invalid' }]);
      const { port } = new URL(h.base);
      const foreign = await new Promise<number>((resolve, reject) => http.request({ host: '127.0.0.1', port, method: 'POST', path: `http://service.example${route}`, headers: { authorization: `Bearer ${TOKEN}` } }, res => { res.resume(); resolve(res.statusCode!); }).on('error', reject).end('{}'));
      assert.equal(foreign, 404);
    }
    assert.deepEqual(log, [], 'nothing was looked up for a request that is refused');
    const reply = await h.roots();
    assert.deepEqual([reply.headers.get('cache-control'), reply.headers.get('x-content-type-options')], ['no-store', 'nosniff']);
  });
});

test('without the service there are no routes and no flag', async () => {
  await withRoutes(undefined, async h => {
    assert.equal(BEADS_HEALTH_FLAG in (await h.raw('/health', { method: 'GET' })).body, false);
    assert.notEqual((await h.roots()).status, 200);
    assert.notEqual((await h.graph()).status, 200);
  });
  await withRoutes(createBeadsService(parts().run), async h => {
    const { body } = await h.raw('/health', { method: 'GET' });
    assert.deepEqual([body[BEADS_HEALTH_FLAG], body.protocolVersion, body.schemaVersion], [BEADS_FLAG_REVISION, 2, 2]);
  });
});

test('a request finds the store, checks bd, copies, reads, lets go and looks once more before it answers', async () => {
  const p = parts();
  await withRoutes(createBeadsService(p.run), async h => {
    const reply = await h.roots(), roots = rootsOf(reply);
    assert.deepEqual(p.log, ['find', 'check', 'copy', 'read', 'release']);
    assert.deepEqual(p.seen, { excluded: ['/workspace/sample', '/workspace/main'], blankSignal: undefined });
    assert.deepEqual([roots.store, roots.completeness.complete], [{ state: 'ready', id: idOf(), location: 'project', version: '1.4.2' }, true]);
    assert.ok(roots.roots.some(row => row.issue.id === ROOT));
    for (const word of ['/workspace', ...BEADS_FORBIDDEN_REPLY_KEYS.map(key => `"${key}"`)]) assert.ok(!reply.text.includes(word), word);
    const graph = graphOf(await h.graph());
    assert.equal(graph.result.state, 'read');
    assert.equal(graphOf(await h.graph({ root: ROOT })).store.state, 'ready');
    assert.equal(value(parseBeadsGraphReply((await h.graph({ root: 'tb-nowhere' })).text, { directory: DIRECTORY, store: idOf(), root: 'tb-nowhere' })).result.state, 'root-not-listed');
    assert.ok(rootsOf(await h.roots({ closed: true })).roots.every(row => row.issue.readiness.state === 'closed'));
  });
});

test('each refusal on the way is told by its fixed reason, and nothing later starts', async () => {
  type Case = [string, Parameters<typeof parts>[0], { state: 'none' } | { state: 'refused'; reason: BeadsReason; version: string | null }, string[], Partial<Shown>?];
  const cases: Case[] = [
    ['no .beads', { find: async () => ({ state: 'none' }) }, { state: 'none' }, ['find']],
    ['a refused folder', { find: async () => ({ state: 'refused', reason: 'store-linked' }) }, { state: 'refused', reason: 'store-linked', version: null }, ['find']],
    ['no bd', { check: async () => ({ kind: 'refused', reason: 'command-not-found', version: null }) }, { state: 'refused', reason: 'command-not-found', version: null }, ['find', 'check']],
    ['another bd', { check: async () => ({ kind: 'refused', reason: 'version-not-tested', version: '1.3.4' }) }, { state: 'refused', reason: 'version-not-tested', version: '1.3.4' }, ['find', 'check']],
    ['no data', {}, { state: 'refused', reason: 'store-not-created', version: null }, ['find', 'check'], { markRefused: 'store-not-created' }],
    ['a full disk', { copy: async () => ({ ok: false, reason: 'copy-failed' }) }, { state: 'refused', reason: 'copy-failed', version: null }, ['find', 'check', 'copy']],
    ['a copy that is gone', { read: async () => ({ kind: 'refused', reason: 'copy-failed' }) }, { state: 'refused', reason: 'copy-failed', version: null }, ['find', 'check', 'copy', 'read', 'release']],
  ];
  for (const [what, over, store, log, shown] of cases) {
    for (const route of ['roots', 'graph'] as const) {
      const p = parts(over);
      Object.assign(p.shown, shown);
      await withRoutes(createBeadsService(p.run), async h => {
        const reply = await h[route](), read = route === 'roots' ? rootsOf(reply) : graphOf(reply);
        assert.deepEqual(read.store, store, what);
        assert.deepEqual(read.completeness.reasons, store.state === 'refused' ? [store.reason] : [], what);
        assert.deepEqual(p.log, log, what);
      });
    }
  }
});

test('a store that is not the one named, or was replaced at any step, is a conflict without any data', async () => {
  const named = parts();
  await withRoutes(createBeadsService(named.run), async h => {
    for (const store of [idOf('B'), { ...idOf(), projectId: 'other' }, { ...idOf(), database: 'other' }]) assert.deepEqual(refusal(await h.graph({ store })), [409, { error: 'conflict' }]);
    assert.deepEqual(named.log, ['find', 'find', 'find'], 'nothing is read for a store that was not named');
  });
  const steps: [Parameters<typeof parts>[0], Partial<Shown>][] = [
    [{ check: async () => ({ kind: 'conflict' }) }, {}], [{}, { markRefused: 'conflict' }], [{ copy: async () => ({ ok: false, reason: 'conflict' }) }, {}],
    [{ read: async () => ({ kind: 'conflict' }) }, {}], [{}, { current: false }],
  ];
  for (const [over, shown] of steps) {
    const p = parts(over);
    Object.assign(p.shown, shown);
    await withRoutes(createBeadsService(p.run), async h => {
      assert.deepEqual(refusal(await h.roots()), [409, { error: 'conflict' }]);
      assert.deepEqual(refusal(await h.graph()), [409, { error: 'conflict' }]);
      assert.equal(p.left(), 0);
    });
  }
  // A reading that is already kept is not given out either once the store behind the directory is another one.
  const kept = parts();
  await withRoutes(createBeadsService(kept.run), async h => {
    rootsOf(await h.roots());
    kept.shown.current = false;
    assert.deepEqual(refusal(await h.roots()), [409, { error: 'conflict' }]);
  });
});

test('an unusable directory is invalid, an ended check and any thrown error are unavailable, and no text gets out', async () => {
  const secret = 'secret /workspace/sample/.beads';
  const broken = async (): Promise<never> => { throw new Error(secret); };
  const cases: [Parameters<typeof parts>[0], number, string][] = [
    [{ find: async () => ({ state: 'invalid' }) }, 400, 'invalid'], [{ check: async () => ({ kind: 'ended' }) }, 503, 'unavailable'],
    [{ find: broken }, 503, 'unavailable'], [{ check: broken }, 503, 'unavailable'], [{ copy: broken }, 503, 'unavailable'], [{ read: broken }, 503, 'unavailable'],
  ];
  for (const [over, status, error] of cases) {
    const p = parts(over);
    await withRoutes(createBeadsService(p.run), async h => {
      assert.deepEqual(refusal(await h.roots()), [status, { error }]);
      assert.deepEqual(refusal(await h.graph()), [status, { error }]);
    });
    assert.equal(p.left(), 0, 'a copy is let go whatever happened');
  }
});

// ---------------------------------------------------------------------------------------------
// Sharing, keeping and ending
// ---------------------------------------------------------------------------------------------

test('requests that see the same moment of a store share one copy; a written store gets its own', async () => {
  const hold = gate();
  const p = parts({ read: async () => { await hold.opened; return { kind: 'read', reading: WHOLE }; } });
  await withRoutes(createBeadsService(p.run), async h => {
    const first = [h.roots(), h.roots({ closed: true }), h.graph()];
    await eventually('all three wait', () => p.count('check') === 3 && p.count('read') === 1);
    await tick(20);
    p.shown.mark = 'two';
    const later = h.roots();
    await eventually('the later one reads for itself', () => p.count('read') === 2);
    hold.open();
    for (const reply of await Promise.all([...first, later])) assert.equal(reply.status, 200);
    assert.deepEqual([p.count('copy'), p.count('read'), p.left()], [2, 2, 0]);
  });
});

test('a reading is kept while the mark and the program stay the same, and only when it is whole', async () => {
  let program = 'first', reading: BeadsReading = { ...WHOLE, reasons: ['statuses-unread'] };
  const p = parts({ check: async () => okCheck(program), read: async () => ({ kind: 'read', reading }) });
  await withRoutes(createBeadsService(p.run), async h => {
    const reads = async (): Promise<number> => { rootsOf(await h.roots()); return p.count('read'); };
    assert.deepEqual([await reads(), await reads()], [1, 2], 'an incomplete reading is read again');
    reading = WHOLE;
    assert.deepEqual([await reads(), await reads()], [3, 3]);
    assert.equal(graphOf(await h.graph()).result.state, 'read');
    assert.equal(p.count('read'), 3, 'both routes use it');
    p.shown.mark = 'two';
    assert.deepEqual([await reads(), await reads()], [4, 4]);
    program = 'second';
    assert.deepEqual([await reads(), await reads()], [5, 5]);
  });
});

test('the reading is kept under the mark of what was copied, not of what the request saw first', async () => {
  const p = parts({ copy: async () => { p.shown.mark = 'moved'; return { ok: true, copy: { mark: 'moved', acquire: async () => ({ ok: false, reason: 'copy-failed' }), release: async () => ({ removed: true, diagnostic: null }) } }; } });
  const service = createBeadsService(p.run);
  await service.roots({ directory: DIRECTORY });
  await service.roots({ directory: DIRECTORY });
  assert.equal(p.count('read'), 1);
});

test('only the stores looked at last are kept', async () => {
  let letter = 'A';
  const shown: Shown = { mark: 'one', markRefused: null, current: true };
  const p = parts({ find: async () => ({ state: 'ready', store: fakeStore(shown, letter) }) });
  const service = createBeadsService(p.run);
  const look = async (which: string): Promise<number> => { letter = which; assert.ok((await service.roots({ directory: DIRECTORY })).ok); return p.count('read'); };
  const letters = [...'ABCDEFGH'].slice(0, BEADS_READINGS_KEPT);
  for (const which of letters) await look(which);
  assert.equal(await look('A'), BEADS_READINGS_KEPT, 'all of them are kept');
  assert.equal(await look('Z'), BEADS_READINGS_KEPT + 1);
  assert.equal(await look('A'), BEADS_READINGS_KEPT + 1, 'the one used last stays');
  assert.equal(await look('B'), BEADS_READINGS_KEPT + 2, 'the oldest went');
});

test('a kept reading answers for the time of the request, not for the time it was read', async () => {
  const later = READS.issues.find(issue => issue.facts.id === 'tb-deferred-date')!;
  const reading: BeadsReading = { reads: { ...READS, issues: [later] }, reasons: [] };
  let now = Date.parse('2027-06-01T00:00:00Z');
  const p = parts({ read: async () => ({ kind: 'read', reading }) });
  const service = createBeadsService(p.run, { now: () => now });
  const state = async (): Promise<unknown> => { const result = await service.graph({ directory: DIRECTORY, store: idOf(), root: later.facts.id }); assert.ok(result.ok && result.reply.result.state === 'read'); return result.reply.result.graph.issues[0]!.readiness; };
  assert.equal((await state() as { state: string }).state, 'waiting');
  now = Date.parse('2099-06-01T00:00:00Z');
  assert.deepEqual(await state(), { state: 'unknown', reason: 'wake-date-passed', issue: null, through: null });
  assert.equal(p.count('read'), 1);
});

test('a request that runs out of time is unavailable before bd is known and an unread store after it', async () => {
  const slow = parts({ find: () => new Promise(() => undefined) }), late = parts({ read: endless });
  await withRoutes(createBeadsService(slow.run, { requestDeadlineMs: 40 }), async h => assert.deepEqual(refusal(await h.roots()), [503, { error: 'unavailable' }]));
  await withRoutes(createBeadsService(late.run, { requestDeadlineMs: 400 }), async h => {
    const roots = rootsOf(await h.roots());
    assert.deepEqual([roots.store.state, roots.roots, roots.loose, roots.completeness.reasons], ['ready', [], null, ['request-timed-out']]);
    const graph = graphOf(await h.graph());
    assert.deepEqual([graph.result.state, graph.completeness.reasons], ['not-read', ['request-timed-out']]);
  });
  await eventually('the copies are let go', () => late.left() === 0);
});

test('a client that disconnects ends its own wait only; the last one to leave ends the read and its copy', async () => {
  let ended = 0;
  const hold = gate();
  const p = parts({ read: signal => { signal.addEventListener('abort', () => { ended++; }); return Promise.race([endless(signal), hold.opened.then((): BeadsRead => ({ kind: 'read', reading: WHOLE }))]); } });
  await withRoutes(createBeadsService(p.run), async h => {
    const leaving = new AbortController(), other = new AbortController();
    const left = h.roots({}, leaving.signal).catch(() => 'left'), stays = h.roots();
    await eventually('both wait', () => p.count('check') === 2 && p.count('read') === 1);
    await tick(20);
    leaving.abort();
    assert.equal(await left, 'left');
    await tick(40);
    assert.deepEqual([ended, p.left()], [0, 1]);
    hold.open();
    rootsOf(await stays);
    p.shown.mark = 'two';
    ended = 0;
  });
  const alone = parts({ read: signal => { signal.addEventListener('abort', () => { ended++; }); return endless(signal); } });
  await withRoutes(createBeadsService(alone.run), async h => {
    const leaving = new AbortController();
    const left = h.roots({}, leaving.signal).catch(() => 'left');
    await eventually('it reads', () => alone.count('read') === 1);
    leaving.abort();
    assert.equal(await left, 'left');
    await eventually('the read ended and the copy went', () => ended === 1 && alone.left() === 0);
    const next = h.roots({}, AbortSignal.timeout(200)).catch(() => 'left');
    await eventually('a new request does not join the ended read', () => alone.count('read') === 2);
    await next;
  });
});

test('a read that others began and that ran out of time is begun again for who still has time', async () => {
  let n = 0;
  const p = parts({ read: signal => ++n === 1 ? endless(signal) : Promise.resolve({ kind: 'read', reading: WHOLE }) });
  const service = createBeadsService(p.run, { requestDeadlineMs: 1000 });
  const first = service.roots({ directory: DIRECTORY });
  await tick(500);
  const second = await service.roots({ directory: DIRECTORY });
  const one = await first;
  assert.ok(one.ok && second.ok);
  assert.deepEqual([one.reply.completeness.reasons, second.reply.completeness.reasons, n], [['request-timed-out'], [], 2]);
});

test('the end of the service ends every request, the commands before the copies, and nothing starts after it', async () => {
  const p = parts({ read: endless });
  const service = createBeadsService(p.run);
  await withRoutes(service, async h => {
    const waiting = [h.roots(), h.graph()];
    await eventually('they wait', () => p.count('read') === 1);
    await service.shutdown();
    for (const reply of await Promise.all(waiting)) assert.deepEqual(refusal(reply), [503, { error: 'unavailable' }]);
    assert.deepEqual([p.log.indexOf('commands down') < p.log.indexOf('copies down'), p.left()], [true, 0]);
    const before = p.count('copy');
    assert.deepEqual(refusal(await h.roots()), [503, { error: 'unavailable' }]);
    assert.equal(p.count('copy'), before);
  });
});

// ---------------------------------------------------------------------------------------------
// With real stores and copies
// ---------------------------------------------------------------------------------------------

const environment = (base: string): RuntimeEnvironment => ({ platform: 'posix', xdgStateHome: base, protectedFolders: [] });
const runNames = (base: string): string[] => { const runs = path.join(base, RUNTIME_FOLDER.name, BEADS_RUN_FOLDER.parentName); return existsSync(runs) ? readdirSync(runs) : []; };
const project = (projectId = METADATA.project_id): string => { const dir = folder('project'); plantStore(dir, { metadata: { ...METADATA, project_id: projectId } }); return dir; };
/** What the copy holds is the reading: its project id is the title of the only root. */
async function readCopy(copy: BeadsFolderSource): Promise<BeadsRead> {
  const use = await copy.acquire();
  if (!use.ok) return { kind: 'refused', reason: use.reason };
  try {
    const beads = use.run.environment.BEADS_DIR!;
    assert.equal(readFileSync(path.join(beads, 'embeddeddolt', 'demo', '.dolt', 'noms', TABLE), 'utf8'), DATA_FILES[TABLE]);
    return await use.run.unchanged() ? { kind: 'read', reading: titled(JSON.parse(readFileSync(path.join(beads, 'metadata.json'), 'utf8')).project_id) } : { kind: 'conflict' };
  } finally { await use.run.release(true); }
}
function real(options: { check?: () => Promise<BeadsCheck>; read?: typeof readCopy; fs?: Parameters<typeof createBeadsCopies>[0]['fs'] } = {}) {
  const base = folder('state');
  const service = createBeadsService({
    stores: createBeadsStores(), copies: createBeadsCopies({ environment: environment(base), fs: options.fs }),
    commands: { check: async () => options.check ? options.check() : okCheck(), read: ({ copy }) => (options.read ?? readCopy)(copy), shutdown: async () => undefined },
  });
  return { base, service };
}

test('projects with different stores at once each get their own, two copies at a time', { skip: skipWindows }, async () => {
  let now = 0, most = 0;
  const { base, service } = real({ read: async copy => { now++; most = Math.max(most, now, runNames(base).length); await tick(20); try { return await readCopy(copy); } finally { now--; } } });
  const dirs = ['one', 'two', 'three', 'four', 'five'].map(name => [name, project(name)] as const);
  const before = dirs.map(([, dir]) => snapshot(dir));
  await withRoutes(service, async h => {
    const replies = await Promise.all(dirs.flatMap(([name, directory]) => [h.roots({ directory }).then(reply => [name, reply] as const), h.roots({ directory }).then(reply => [name, reply] as const)]));
    const ids = new Map<string, BeadsStoreId>();
    for (const [name, reply] of replies) {
      const roots = rootsOf(reply);
      assert.ok(roots.store.state === 'ready');
      assert.deepEqual([roots.store.id.projectId, roots.roots.map(row => row.issue.title.text)], [name, [name]]);
      ids.set(name, roots.store.id);
      assert.ok(!reply.text.includes(scratch));
    }
    assert.equal(most, 2);
    assert.deepEqual(runNames(base), []);
    // One project's store never answers for the other's directory.
    assert.deepEqual(refusal(await h.graph({ directory: dirs[0]![1], store: ids.get('two') })), [409, { error: 'conflict' }]);
    assert.equal(graphOf(await h.graph({ directory: dirs[1]![1], store: ids.get('two') }), ids.get('two')).result.state, 'read');
  });
  assert.deepEqual(dirs.map(([, dir]) => snapshot(dir)), before);
});

test('commands never overlap in one copy, however many requests share it', { skip: skipWindows, timeout: 30_000 }, async () => {
  const bd = installBd(folder('bin'), Object.fromEntries(['version', 'list', 'ready', 'blocked', 'statuses'].map(name => [name, { waitMs: 60 }])));
  const commands = createBeadsCommands({
    env: { PATH: '/usr/bin' }, resolvePath: async file => file,
    resolver: { resolve: async () => ({ ok: true, form: 'native', program: bd.program, leadingArguments: [], manifestVersion: null, fingerprint: 'one' }) },
  });
  const service = createBeadsService({ stores: createBeadsStores(), copies: createBeadsCopies({ environment: environment(folder('state')) }), commands });
  const dirs = [project('one'), project('two')];
  await withRoutes(service, async h => {
    for (const reply of await Promise.all(dirs.flatMap(directory => [h.roots({ directory }), h.roots({ directory, closed: true }), h.roots({ directory })]))) assert.equal(rootsOf(reply).completeness.complete, true);
  });
  // Every copy has a working folder of its own.
  const inCopy = new Map<string, BdRecord[]>();
  for (const record of bd.records()) inCopy.set(record.cwd, [...inCopy.get(record.cwd) ?? [], record]);
  assert.deepEqual([...inCopy.values()].map(records => records.length).sort(), [2, 8, 8], 'one version check, and four reads for each store');
  for (const records of inCopy.values()) records.forEach((record, n) => {
    assert.equal(record.at, n % 2 === 0 ? 'start' : 'end');
    if (n % 2 === 1) assert.deepEqual(record.args, records[n - 1]!.args);
  });
});

test('a store that is replaced between the check, the copy and the read is a conflict', { skip: skipWindows }, async () => {
  const replace = (dir: string): void => { renameSync(path.join(dir, '.beads'), path.join(dir, `old-${++counter}`)); plantStore(dir, { metadata: { ...METADATA, project_id: 'another' } }); };
  let dir = '';
  const rigs = [
    real({ check: async () => { replace(dir); return okCheck(); } }),
    real({ read: async copy => { replace(dir); return readCopy(copy); } }),
    real({ read: async copy => { const result = await readCopy(copy); replace(dir); return result; } }),
  ];
  for (const { base, service } of rigs) {
    dir = project('first');
    await withRoutes(service, async h => assert.deepEqual(refusal(await h.roots({ directory: dir })), [409, { error: 'conflict' }]));
    assert.deepEqual(runNames(base), []);
  }
});

test('a store that is written to is read again', { skip: skipWindows }, async () => {
  let reads = 0;
  const { service } = real({ read: async copy => { reads++; return readCopy(copy); } });
  const dir = project();
  await withRoutes(service, async h => {
    for (let n = 0; n < 2; n++) rootsOf(await h.roots({ directory: dir }));
    assert.equal(reads, 1);
    appendFileSync(path.join(nomsOf(dir), 'v'.repeat(32)), ' and more');
    for (let n = 0; n < 2; n++) rootsOf(await h.roots({ directory: dir }));
    assert.equal(reads, 2);
  });
});

test('the end of the service in the middle of a copy leaves no folder', { skip: skipWindows }, async () => {
  const reached = gate(), go = gate(), system = nodeBeadsCopyFs();
  const { base, service } = real({ fs: { ...system, create: async file => { if (file.endsWith(TABLE)) { reached.open(); await go.opened; } return system.create(file); } } });
  const dir = project();
  await withRoutes(service, async h => {
    const waiting = h.roots({ directory: dir });
    await reached.opened;
    assert.equal(runNames(base).length, 1);
    const down = service.shutdown();
    assert.deepEqual(refusal(await waiting), [503, { error: 'unavailable' }]);
    go.open();
    await down;
    assert.deepEqual(runNames(base), []);
  });
});

// ---------------------------------------------------------------------------------------------
// The log
// ---------------------------------------------------------------------------------------------

test('the log holds fixed codes and counts, and what repeats only once', () => {
  assert.equal(formatBeadsDiagnostic({ kind: 'failed', detail: 'exit', exitCode: 1, elapsedMs: 5, stdoutBytes: 0 }), null);
  const lines: string[] = [], log = createBeadsLog(line => lines.push(line));
  log({ kind: 'cleared', result: { state: 'examined', cleared: 2, left: [{ name: 'private-name', diagnostic: 'name-not-pattern' }, { name: 'other-name', diagnostic: 'name-not-pattern' }] } });
  for (let n = 0; n < 3; n++) log({ kind: 'left', diagnostic: 'entry-busy' });
  log({ kind: 'version-check-failed' });
  assert.deepEqual(lines, ['{"kind":"copies-cleared","state":"examined","cleared":2,"retained":{"name-not-pattern":2}}', '{"kind":"copy-left","diagnostic":"entry-busy"}', '{"kind":"version-check-failed"}']);
});

// ---------------------------------------------------------------------------------------------
// The service entry
// ---------------------------------------------------------------------------------------------

/** Notes every started process, every made folder and every look at a `.beads` path, in the main thread. */
const OBSERVER = `
import cp from 'node:child_process';
import fs from 'node:fs';
import { registerHooks, syncBuiltinESMExports } from 'node:module';
const append = fs.appendFileSync.bind(fs), note = line => append(process.env.OBSERVER_LOG, line + '\\n');
for (const name of ['spawn', 'spawnSync', 'exec', 'execSync', 'execFile', 'execFileSync', 'fork']) { const own = cp[name]; cp[name] = function (...args) { note('process ' + args[0]); return own.apply(this, args); }; }
for (const host of [fs, fs.promises]) for (const name of Object.keys(host)) {
  const own = host[name];
  if (typeof own !== 'function' || !/^(?:mkdir|open|opendir|readdir|lstat|stat|realpath|access|readFile)/.test(name)) continue;
  host[name] = Object.assign(function (...args) { const file = String(args[0]); if (name.startsWith('mkdir') || file.includes('.beads')) note(name + ' ' + file); return own.apply(this, args); }, own);
}
syncBuiltinESMExports();
const { STAND_IN: program } = process.env;
if (program) registerHooks({ load(url, context, next) {
  const loaded = next(url, context);
  if (!url.endsWith('/service/main.ts')) return loaded;
  const source = String(loaded.source), built = 'createBeadsCommands({observe})';
  if (!source.includes(built)) throw new Error('the entry changed');
  return { ...loaded, source: source.replace(built, 'createBeadsCommands({observe,resolver:{resolve:async()=>({ok:true,form:"native",program:' + JSON.stringify(program) + ',leadingArguments:[],manifestVersion:null,fingerprint:"stand-in"})}})') };
} });
`;

/** The service entry in a process of its own. `standIn` puts the scripted `bd` in the place of the one the service would find on its search path, which holds none. */
async function entry(standIn: boolean) {
  mkdirSync('/tmp/opencode', { recursive: true });
  const root = mkdtempSync('/tmp/opencode/beads-routes-');
  const { env } = createFixtureBinding(root);
  const bin = path.join(root, 'bin'), dir = path.join(root, 'sample');
  for (const made of [bin, dir]) mkdirSync(made);
  const bd = installBd(bin);
  plantStore(dir);
  const observer = path.join(root, 'observer.mjs'), log = path.join(root, 'observer-log.txt');
  writeFileSync(observer, OBSERVER); writeFileSync(log, '');
  const reservation = createServer(); reservation.listen(0, '127.0.0.1'); await once(reservation, 'listening');
  const { port } = reservation.address() as { port: number };
  reservation.close(); await once(reservation, 'close');
  const child = spawn(process.execPath, ['--experimental-strip-types', '--no-warnings', path.resolve(import.meta.dirname, '../../service/main.ts')], {
    env: { ...env, PATH: path.join(root, 'none'), OPENCHAMBER_SERVICE_PORT: String(port), OPENCHAMBER_SERVICE_TOKEN: TOKEN, NODE_OPTIONS: `--import=${pathToFileURL(observer).href}`, OBSERVER_LOG: log, ...(standIn ? { STAND_IN: bd.program } : {}) },
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  let stderr = '';
  child.stderr.setEncoding('utf8').on('data', chunk => { stderr += chunk; });
  const closed = once(child, 'close');
  const request = async (route: string, body?: unknown) => {
    const response = await fetch(`http://127.0.0.1:${port}${route}`, { method: body === undefined ? 'GET' : 'POST', headers: { authorization: `Bearer ${TOKEN}` }, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(8000) });
    const text = await response.text();
    return { status: response.status, body: JSON.parse(text), text };
  };
  const stop = async (): Promise<number> => {
    const began = Date.now(), timer = setTimeout(() => child.kill('SIGKILL'), 6000);
    child.kill('SIGTERM');
    try { await closed; } finally { clearTimeout(timer); }
    return Date.now() - began;
  };
  const clean = async (): Promise<void> => { if (child.exitCode === null && child.signalCode === null) await stop(); rmSync(root, { recursive: true, force: true }); };
  try {
    let ready = false;
    for (const end = Date.now() + 15_000; !ready;) {
      assert.ok(Date.now() < end && child.exitCode === null, `the service starts: ${stderr}`);
      try { await request('/v1/plans'); ready = (await request('/health')).body.ready === true; } catch { /* not listening yet */ }
      if (!ready) await tick(50);
    }
  } catch (error) { await clean(); throw error; }
  return { root, env, dir, bd, child, request, stop, clean, stderr: () => stderr, observed: () => readFileSync(log, 'utf8').split('\n').filter(Boolean) };
}

test('the manifest declares `bd` beside what the OpenSpec reads need', () => {
  const manifest = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
  assert.deepEqual(manifest.openchamber.contributes.service.permissions, { exec: ['openspec', 'bd', 'node', 'taskkill'] });
});

test('nothing happens before a Beads view asks, and a project without `.beads` or a machine without `bd` costs a look and no process, folder or word', { skip: skipWindows, timeout: 40_000 }, async () => {
  const s = await entry(false);
  const started = (): string[] => s.observed().filter(line => line.startsWith('process ') || line.includes(RUNTIME_FOLDER.name));
  const looked = (): string[] => s.observed().filter(line => line.includes('.beads'));
  try {
    // A person who never opens Beads issues: what the interface reads anyway.
    for (const route of ['/health', '/v1/plans', '/v1/setup']) assert.equal((await s.request(route)).status, 200, route);
    assert.equal((await s.request('/health')).body[BEADS_HEALTH_FLAG], BEADS_FLAG_REVISION);
    assert.deepEqual([started(), looked()], [[], []]);

    const plain = path.join(s.root, 'plain'); mkdirSync(plain);
    const began = performance.now(), none = await s.request(BEADS_ROUTES.roots, { directory: plain }), took = performance.now() - began;
    assert.deepEqual(none.body, { store: { state: 'none' }, roots: [], loose: null, completeness: { complete: true, reasons: [] } });
    assert.ok(took < 1000, `${took} ms`);
    assert.deepEqual(started(), []);
    // Only its own `.beads` was looked for, once, and nothing above the project.
    assert.ok(looked().length > 0 && looked().every(line => line.includes(path.join(realpathSync(plain), '.beads'))), JSON.stringify(looked()));

    const missing = await s.request(BEADS_ROUTES.roots, { directory: s.dir });
    assert.deepEqual([missing.status, missing.body.store], [200, { state: 'refused', reason: 'command-not-found', version: null }]);
    assert.deepEqual(started(), []);
    assert.deepEqual(s.bd.records(), []);
    assert.equal(existsSync(path.join(s.env.XDG_STATE_HOME!, RUNTIME_FOLDER.name)), false);
    assert.equal(s.stderr(), '');
  } finally { await s.clean(); }
});

test('the service clears old copies with the first request, answers, and ends in the middle of a read without a trace', { skip: skipWindows, timeout: 60_000 }, async () => {
  const s = await entry(true);
  try {
    const runs = path.join(s.env.XDG_STATE_HOME!, RUNTIME_FOLDER.name, BEADS_RUN_FOLDER.parentName), old = path.join(runs, 'a'.repeat(32));
    mkdirSync(old, { recursive: true, mode: 0o700 });
    const past = new Date(Date.now() - BEADS_RUN_FOLDER.clearAfterMs - 60_000);
    utimesSync(old, past, past);
    const before = snapshot(s.dir);
    assert.ok(!s.observed().some(line => line.includes('.beads')));
    assert.equal((await s.request('/health')).body[BEADS_HEALTH_FLAG], BEADS_FLAG_REVISION);
    assert.equal(existsSync(old), true, 'nothing is cleared before Beads is used');
    const reply = await s.request(BEADS_ROUTES.roots, { directory: s.dir });
    const roots = rootsOf({ ...reply, headers: new Headers() });
    assert.deepEqual([roots.store.state, roots.completeness.complete, s.bd.started()], ['ready', true, ['version', 'list', 'ready', 'blocked', 'statuses']]);
    assert.deepEqual(readdirSync(runs), []);
    assert.ok(!reply.text.includes(s.root));
    assert.deepEqual(snapshot(s.dir), before);
    // The control of the case above: what it says did not happen is noticed when it does.
    for (const word of ['process ', '.beads', RUNTIME_FOLDER.name]) assert.ok(s.observed().some(line => line.includes(word)), word);

    s.bd.tell({ list: { waitMs: 20_000 } });
    appendFileSync(path.join(nomsOf(s.dir), 'manifest'), ' ');
    const written = snapshot(s.dir);
    const waiting = s.request(BEADS_ROUTES.roots, { directory: s.dir }).catch(() => null);
    await eventually('the list is running', () => s.bd.started().filter(name => name === 'list').length === 2);
    assert.equal(readdirSync(runs).length, 1);
    const took = await s.stop();
    assert.deepEqual([s.child.exitCode, readdirSync(runs)], [0, []]);
    assert.ok(took < 4000, `${took} ms`);
    const answer = await waiting;
    if (answer !== null) assert.deepEqual([answer.status, answer.body], [503, { error: 'unavailable' }]);
    assert.deepEqual(snapshot(s.dir), written);
    assert.deepEqual(s.stderr().split('\n').filter(line => line.startsWith('agent-progress-beads')), ['agent-progress-beads {"kind":"copies-cleared","state":"examined","cleared":1,"retained":{}}']);
    assert.ok(!s.stderr().includes(s.root));
  } finally { await s.clean(); }
});
