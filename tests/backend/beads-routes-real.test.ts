import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { createBeadsCommands, type BeadsEvent } from '../../service/beads-cli.ts';
import { createBeadsCopies, type BeadsCopyEvent } from '../../service/beads-copy.ts';
import { createBeadsService } from '../../service/beads-read.ts';
import { createBeadsStores } from '../../service/beads-store.ts';
import { createProgressServer } from '../../service/server.ts';
import { BEADS_ROUTES, BEADS_RUN_FOLDER, BEADS_TESTED_RELEASES, parseBdReady, parseBeadsGraphReply, parseBeadsRootsReply, type BeadsGraphReply, type BeadsRootsReply } from '../../shared/beads.ts';
import { RUNTIME_FOLDER } from '../../shared/openspec.ts';
import { Store } from '../../shared/store.ts';
import { snapshot } from './beads-fixture.ts';
import { inProject, initialized, program, runtimeIn, seeded, skip, unique, userIn } from './beads-real.ts';

// Opt-in (see beads-real.ts): the two routes over HTTP with every real part and the official `bd` programs.

const TOKEN = 'synthetic-beads-real-token';
function value<T>(result: { ok: true; value: T } | { ok: false; reason: string }): T { assert.ok(result.ok, JSON.stringify(result)); return result.value; }

test('every tested release through the routes: the source keeps every name, size, content and time, and no copy is left', { skip }, async t => {
  // Made once, because no reading changes it.
  const project = await seeded('1.4.2');
  for (const release of BEADS_TESTED_RELEASES) await t.test(release, () => throughRoutes(release, project));
});

async function throughRoutes(release: string, project: string): Promise<void> {
  const other = initialized('1.4.2', 'other');
  // The user of the service: nothing `bd` keeps for a user may land here.
  const person = unique('person');
  for (const folder of ['Roaming', 'Local']) mkdirSync(path.join(person, 'AppData', folder), { recursive: true });
  const state = unique('state'), store = new Store(path.join(unique('progress'), 'progress.sqlite'), { create: true });
  const events: (BeadsEvent | BeadsCopyEvent)[] = [], observe = (event: BeadsEvent | BeadsCopyEvent): void => { events.push(event); };
  const beads = createBeadsService({
    stores: createBeadsStores(), copies: createBeadsCopies({ environment: runtimeIn(state), observe }),
    commands: createBeadsCommands({ env: { ...userIn(person), PATH: path.dirname(program(release)) }, observe }),
  });
  const server = createProgressServer(store, TOKEN, undefined, undefined, undefined, undefined, undefined, undefined, beads);
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  const post = async (route: string, body: object): Promise<string> => {
    const reply = await fetch(`http://127.0.0.1:${(server.address() as { port: number }).port}${route}`, { method: 'POST', headers: { authorization: `Bearer ${TOKEN}` }, body: JSON.stringify(body) });
    const text = await reply.text();
    assert.equal(reply.status, 200, text);
    assert.ok(!text.includes(JSON.stringify(path.dirname(project)).slice(1, -1)));
    return text;
  };
  const roots = async (directory: string, closed = false): Promise<BeadsRootsReply> => value(parseBeadsRootsReply(await post(BEADS_ROUTES.roots, { directory, closed })));
  /** Commands that ran, told by the folders given back: one each. */
  const commands = (): number => events.filter(event => event.kind === 'release').length;
  try {
    const before = [project, other, person].map(snapshot);
    const [open, closed, second] = await Promise.all([roots(project), roots(project, true), roots(other)]);
    assert.ok(open.store.state === 'ready' && second.store.state === 'ready');
    assert.deepEqual([open.store.version, open.store.location, open.completeness, closed.completeness.complete], [release, 'project', { complete: true, reasons: [] }, true]);
    assert.deepEqual([open.roots.map(row => row.issue.id).sort(), second.roots, second.loose], [['tb-epic', 'tb-near'], [], 0]);
    assert.equal(commands(), 9, 'one version check and four reads for each of the two stores');

    const request = { directory: project, store: open.store.id, root: 'tb-epic' };
    const graph: BeadsGraphReply = value(parseBeadsGraphReply(await post(BEADS_ROUTES.graph, request), request));
    assert.ok(graph.result.state === 'read' && graph.completeness.complete);
    const recorded = value(parseBdReady(readFileSync(new URL('../fixtures/beads/relationships/ready.json', import.meta.url), 'utf8')));
    const ready = graph.result.graph.issues.filter(issue => issue.readiness.state === 'ready').map(issue => issue.id);
    assert.ok(ready.length > 3 && ready.every(id => recorded.has(id)), 'nothing is ready that bd does not call ready');
    assert.equal(commands(), 9, 'an unchanged store is not read again');
    assert.deepEqual([project, other, person].map(snapshot), before);

    inProject(other, '1.4.2')(['create', '--title', 'Written later', '--quiet']);
    const written = snapshot(other);
    assert.equal((await roots(other)).loose, 1);
    assert.equal(commands(), 13);
    assert.deepEqual([project, other, person].map(snapshot), [before[0], written, before[2]]);

    const runs = path.join(state, RUNTIME_FOLDER.name, BEADS_RUN_FOLDER.parentName);
    assert.ok(existsSync(runs));
    assert.deepEqual(readdirSync(runs), []);
    assert.deepEqual(events.filter(event => event.kind !== 'release' && event.kind !== 'cleared'), []);
  } finally {
    await beads.shutdown();
    server.closeAllConnections(); server.close(); await once(server, 'close'); store.close();
  }
}
