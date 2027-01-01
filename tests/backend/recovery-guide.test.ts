/** The SQL that docs/setup.md gives to people with damaged progress data, against the Store as it is now. */
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import type { Actor } from '../../shared/progress.ts';
import { Store } from '../../shared/store.ts';
import { createFixtureBinding } from '../fixtures/managed.ts';

const guide = readFileSync(new URL('../../docs/setup.md', import.meta.url), 'utf8');
const cleanUp = [...guide.matchAll(/^ *sqlite3 recovered\.sqlite "(DELETE FROM [^"]+)"$/gm)].map(line => line[1]!);

test('after the recovery steps of the setup guide a plan that could not be saved can be reported again', () => {
  const root = mkdtempSync(join(tmpdir(), 'recovery-guide-'));
  try {
    const { binding } = createFixtureBinding(root), source = binding.source.id;
    const actor: Actor = { sourceId: source, sessionId: 'ses-main', agent: 'build', directory: `${root}/project`, projectId: 'project', parentId: null, ancestry: [], verifiedSource: true };
    const item = (id: string) => ({ id, title: `Synthetic ${id}`, kind: 'task' as const, status: 'pending' as const });
    const start = (plan: string) => ({ op: 'start' as const, plan, oid: 'start-1', rev: 0, title: `Plan ${plan}`, items: [item('a')] });
    const stage = (chunk: number) => ({ op: 'stage' as const, plan: 'staged', rev: 0, oid: `stage-${chunk}`, upload: 'upload', chunk, items: [item(`s${chunk}`)] });
    let store = new Store(binding.database);
    for (const plan of ['saved', 'lost']) {
      store.apply(start(plan), actor);
      store.apply({ op: 'change', plan, oid: 'change-1', rev: 1, changes: [{ id: 'a', status: 'working' }] }, actor);
    }
    store.apply(stage(0), actor);
    store.close();

    // What SQLite's recovery leaves when the page with this plan's row was damaged.
    const recovered = new DatabaseSync(binding.database);
    recovered.exec("PRAGMA foreign_keys=OFF; DELETE FROM plans WHERE id='lost'");
    assert.equal(cleanUp.length, 3);
    for (const sql of cleanUp) recovered.exec(sql);
    assert.deepEqual(recovered.prepare('PRAGMA foreign_key_check').all(), []);
    recovered.close();

    store = new Store(binding.database);
    try {
      // The same words with the same operation ID: an old receipt would answer them without recording anything.
      store.apply(start('lost'), actor);
      assert.equal(store.detail(source, 'lost').plan.revision, 1);
      store.apply({ op: 'change', plan: 'saved', oid: 'change-2', rev: 2, changes: [{ id: 'a', status: 'done' }] }, actor);
      assert.equal(store.history(source, 'saved', 0, 7).data.length, 3);
      // An unfinished upload goes on, also with its last part sent again.
      for (const chunk of [0, 1]) assert.equal(store.apply(stage(chunk), actor).staged, chunk);
    } finally { store.close(); }
  } finally { rmSync(root, { recursive: true, force: true }); }
});
