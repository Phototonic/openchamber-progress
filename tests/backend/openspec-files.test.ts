import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, linkSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createConfinedReader } from '../../service/openspec-root.ts';
import {
  LIST_CURSOR_MAX, createFileRoute, fileRoute, headingsAt, isListCursor, parseTaskFile, parseTaskItems, parseTasks,
  recentPage,
} from '../../service/openspec-files.ts';
import {
  OPENSPEC_LIMITS, TESTED_RELEASES, TEXT_CAPS, findForbiddenKeys, isChangeIdentity, stageOf,
  type ChangeIdentity, type ConfinedRoot, type FileChangeFacts, type TaskRow,
} from '../../shared/openspec.ts';
import {
  PINS_DIR, applyCondition, canCreateLinks, canMakeUnreadable, copyRoot, pinFileName, rootPinSets, setFixedTimes, snapshotTree,
  type Condition, type PinFile, type RootCopy,
} from './openspec-fixture.ts';

// The file route reads OpenSpec changes from files through the confined reader. Its facts must equal the pinned replies
// of each tested release for every default-schema fixture; anything it cannot resolve is unknown, never guessed.

const scratch = mkdtempSync(path.join(realpathSync(tmpdir()), 'openspec-files-'));
after(() => rmSync(scratch, { recursive: true, force: true }));
let counter = 0;
const next = (): string => path.join(scratch, `case-${++counter}`);

const reader = createConfinedReader();
async function open(directory: string): Promise<ConfinedRoot> {
  const opened = await reader.open(directory);
  assert.equal(opened.state, 'ready');
  return (opened as { root: ConfinedRoot }).root;
}
const worktree = (name: string, archive: string | null = null): ChangeIdentity => ({ origin: { kind: 'worktree' }, name, archive });

/** A synthetic project: `files` are paths below its `openspec` folder, all last changed at one past time, so lists go by name. */
function project(files: Record<string, string | Uint8Array>): string {
  const dir = next();
  mkdirSync(path.join(dir, 'openspec'), { recursive: true });
  for (const [name, content] of Object.entries(files)) {
    const file = path.join(dir, 'openspec', name);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, content);
  }
  setFixedTimes(dir);
  return dir;
}
const fixture = (name: string, conditions: Condition[] = []): RootCopy => copyRoot(name, next(), conditions, 'root');

async function readOf(dir: string, name: string, archive: string | null = null): Promise<FileChangeFacts> {
  const facts = await fileRoute.readChange(await open(dir), worktree(name, archive));
  assert.ok(facts, `${name} should exist`);
  return facts;
}

const CORE = { 'proposal.md': '## Why\n\nSynthetic.\n', 'design.md': '## Context\n\nSynthetic.\n', 'specs/export/spec.md': '## Purpose\n\nSynthetic.\n', 'tasks.md': '## 1. Work\n\n- [x] 1.1 One\n- [ ] 1.2 Two\n' };
const changeFiles = (name: string, files: Record<string, string>): Record<string, string> => Object.fromEntries(Object.entries(files).map(([k, v]) => [`changes/${name}/${k}`, v]));

// ---------------------------------------------------------------------------------------------
// Parity with the pinned replies
// ---------------------------------------------------------------------------------------------

const readPin = (release: string, set: string, args: string[]): PinFile => JSON.parse(readFileSync(path.join(PINS_DIR, release, set, pinFileName(args)), 'utf8')) as PinFile;
const hasPin = (release: string, set: string, args: string[]): boolean => { try { readPin(release, set, args); return true; } catch { return false; } };

interface PinnedSet { release: string; set: string; root: string; defaultSchema: boolean }
const pinnedSets: PinnedSet[] = [];
for (const release of TESTED_RELEASES) {
  for (const set of rootPinSets().filter(s => s.conditions.length === 0)) {
    const all = readPin(release, set.name, ['status', '--all', '--json']).stdout as { changes: { schemaName: string }[] };
    pinnedSets.push({ release, set: set.name, root: set.root, defaultSchema: all.changes.length > 0 && all.changes.every(c => c.schemaName === 'spec-driven') });
  }
}

test('the pins cover both tested releases and the default-schema fixtures include every shape the route must match', () => {
  assert.deepEqual([...new Set(pinnedSets.map(s => s.release))].sort(), [...TESTED_RELEASES].sort());
  const names = pinnedSets.filter(s => s.defaultSchema && s.release === TESTED_RELEASES[0]).map(s => s.set);
  for (const needed of ['basic', 'skipped-specs', 'insert-before', 'insert-after', 'tasks-edge', 'worktree-a', 'worktree-b', 'odd-name']) assert.ok(names.includes(needed), needed);
  assert.deepEqual(pinnedSets.filter(s => !s.defaultSchema && s.release === TESTED_RELEASES[0]).map(s => s.set).sort(), ['canary', 'custom-schema', 'empty', 'no-tracking']);
});

for (const { release, set, root: source } of pinnedSets.filter(s => s.defaultSchema)) {
  test(`parity with ${release} for ${set}: artifacts, tasks, counts, stage, active listing`, async () => {
    const copy = fixture(source);
    try {
      const root = await open(copy.root);
      const list = readPin(release, set, ['list', '--json']).stdout as { changes: { name: string; completedTasks: number; totalTasks: number }[] };
      const all = (readPin(release, set, ['status', '--all', '--json']).stdout as { changes: { changeName: string; artifacts: unknown[] }[] }).changes;
      const listing = await fileRoute.listChanges(root, { archived: false, cursor: null });
      assert.deepEqual(listing.completeness, { complete: true, reasons: [] });
      assert.equal(listing.next, null);
      // Upstream orders by recency, the route by name: compare as sets, and compare each change in full.
      assert.deepEqual(listing.changes.map(c => c.identity.name).sort(), list.changes.map(c => c.name).sort());
      for (const row of list.changes) {
        const summary = listing.changes.find(c => c.identity.name === row.name)!;
        assert.equal(summary.tasks.tracking === 'not-written' ? 0 : summary.tasks.total, row.totalTasks, `${row.name} total`);
        assert.equal(summary.tasks.checked, row.completedTasks, `${row.name} checked`);
        assert.equal(summary.tasks.exact, true);
        const facts = await readOf(copy.root, row.name);
        assert.deepEqual(facts.reading.gaps, []);
        assert.deepEqual(facts.completeness, { complete: true, reasons: [] });
        assert.deepEqual(summary.gaps, []);
        const status = readPin(release, set, ['status', '--change', row.name, '--json']).stdout as { artifacts: { id: string; status: string; requires: string[]; missingDeps?: string[] }[]; applyRequires: string[] };
        const apply = readPin(release, set, ['instructions', 'apply', '--change', row.name, '--json']).stdout as {
          progress: { total: number; complete: number }; taskTrackingConfigured: boolean; missingArtifacts?: string[];
          tasks: { id: string; description: string; done: boolean; sourcePath: string; line: number }[];
        };
        // The all-status read and the single read agree with each other.
        assert.deepEqual(all.find(c => c.changeName === row.name)!.artifacts, status.artifacts);
        const reading = facts.reading;
        assert.equal(reading.schema.resolved, true);
        assert.deepEqual(reading.artifacts, status.artifacts.map(a => ({ id: a.id, requires: a.requires, status: a.status, missing: a.missingDeps ?? [] })));
        assert.deepEqual(reading.applyRequires, status.applyRequires);
        assert.deepEqual(reading.applyMissing, apply.missingArtifacts ?? []);
        const skipped = status.artifacts.filter(a => a.status === 'skipped').length;
        assert.deepEqual(reading.artifactCounts, { done: status.artifacts.filter(a => a.status === 'done').length, total: status.artifacts.length - skipped, skipped, exact: true });
        assert.deepEqual(summary.artifacts, reading.artifactCounts);
        assert.equal(apply.taskTrackingConfigured, true);
        assert.deepEqual(
          reading.tasks.map(t => ({ id: String(t.number), description: t.text, done: t.checked, line: t.line, file: t.file })),
          apply.tasks.map(t => ({ id: t.id, description: t.description, done: t.done, line: t.line, file: t.sourcePath.split(`/openspec/changes/${row.name}/`)[1] })),
        );
        if (reading.taskFiles[0]!.state === 'read') {
          assert.deepEqual(reading.taskCounts, { tracking: 'tracked', checked: apply.progress.complete, total: apply.progress.total, exact: true });
        } else {
          assert.equal(reading.taskFiles[0]!.state, 'not-written');
          assert.equal(apply.progress.total, 0);
          assert.deepEqual(reading.taskCounts, { tracking: 'not-written', checked: 0, total: null, exact: true });
        }
        const expected = stageOf({ archived: false, known: true, requiredArtifactMissing: (apply.missingArtifacts ?? []).length > 0, tasksTotal: apply.progress.total, tasksChecked: apply.progress.complete });
        assert.equal(reading.stage, expected, `${row.name} stage`);
        assert.equal(summary.stage, expected);
        assert.equal(findForbiddenKeys(reading).length, 0);
      }
    } finally { copy.remove(); }
  });
}

for (const release of TESTED_RELEASES) {
  test(`parity with ${release}: archived changes keep their counts and stay Archived`, async () => {
    const copy = fixture('basic');
    try {
      const root = await open(copy.root);
      const pinned = (readPin(release, 'basic', ['list', '--archived', '--json']).stdout as { changes: { name: string; completedTasks: number; totalTasks: number }[] }).changes;
      assert.ok(pinned.some(c => c.completedTasks < c.totalTasks), 'the corpus holds an archived change with unchecked tasks');
      const listing = await fileRoute.listChanges(root, { archived: true, cursor: null });
      assert.deepEqual(listing.changes.map(c => c.identity.archive).sort(), pinned.map(c => c.name).sort());
      for (const row of pinned) {
        const summary = listing.changes.find(c => c.identity.archive === row.name)!;
        assert.equal(summary.stage, 'archived');
        assert.deepEqual([summary.tasks.checked, summary.tasks.total, summary.tasks.exact], [row.completedTasks, row.totalTasks, true]);
        assert.ok(isChangeIdentity(summary.identity));
        const facts = await readOf(copy.root, summary.identity.name, row.name);
        assert.equal(facts.reading.stage, 'archived');
        assert.equal(facts.reading.taskCounts.checked, row.completedTasks);
        assert.equal(facts.reading.tasks.length, row.totalTasks);
        // The active listing never holds an archive entry, nor the archive folder.
        const active = await fileRoute.listChanges(root, { archived: false, cursor: null });
        assert.ok(!active.changes.some(c => c.identity.name === 'archive' || c.identity.archive !== null));
      }
    } finally { copy.remove(); }
  });
}

test('the two tested releases pin the same facts for every default-schema fixture', () => {
  const [a, b] = TESTED_RELEASES;
  for (const set of pinnedSets.filter(s => s.release === a && s.defaultSchema)) {
    for (const args of [['status', '--all', '--json'], ['list', '--json']]) {
      assert.deepEqual(readPin(b, set.set, args).stdout, readPin(a, set.set, args).stdout, `${set.set} ${args.join(' ')}`);
    }
    const names = (readPin(a, set.set, ['list', '--json']).stdout as { changes: { name: string }[] }).changes.map(c => c.name);
    for (const name of names) if (hasPin(a, set.set, ['instructions', 'apply', '--change', name, '--json'])) {
      assert.deepEqual(readPin(b, set.set, ['instructions', 'apply', '--change', name, '--json']).stdout, readPin(a, set.set, ['instructions', 'apply', '--change', name, '--json']).stdout);
    }
  }
});

// ---------------------------------------------------------------------------------------------
// Custom or unknown schemas: unknown, never guessed
// ---------------------------------------------------------------------------------------------

for (const release of TESTED_RELEASES) {
  for (const set of ['custom-schema', 'no-tracking', 'canary']) {
    test(`a custom schema fixture (${set}, pinned by ${release} as known to the command) is unknown on the file route`, async () => {
      const copy = fixture(set);
      try {
        const pinned = (readPin(release, set, ['status', '--all', '--json']).stdout as { changes: { schemaName: string }[] }).changes[0]!;
        assert.notEqual(pinned.schemaName, 'spec-driven');
        const root = await open(copy.root);
        const summary = (await fileRoute.listChanges(root, { archived: false, cursor: null })).changes[0]!;
        const reading = (await readOf(copy.root, 'add-export')).reading;
        for (const s of [summary, reading]) {
          assert.equal(s.stage, 'unknown');
          assert.deepEqual(s.gaps, [{ reason: 'schema-not-default' }]);
        }
        assert.equal(summary.artifacts, null);
        assert.equal(reading.artifacts, null);
        assert.equal(reading.artifactCounts, null);
        assert.deepEqual(reading.schema, { name: pinned.schemaName, resolved: false });
        assert.deepEqual(reading.taskCounts, { tracking: 'unknown', checked: 0, total: null, exact: false });
        assert.deepEqual(reading.tasks, []);
        assert.deepEqual(reading.taskFiles, []);
        assert.deepEqual(reading.applyRequires, []);
      } finally { copy.remove(); }
    });
  }
}

test('a file outside the default layout beside a change that resolves as default is a stated gap: the file route cannot see an override that owns it', async () => {
  const dir = project(changeFiles('add-export', { ...CORE, 'background.md': 'x\n', 'research/notes.md': 'x\n', '.openspec.yaml': 'schema: spec-driven\n', '.scratch': 'x\n' }));
  const { reading, completeness } = await readOf(dir, 'add-export');
  assert.deepEqual(reading.gaps, [{ reason: 'schema-unresolved', file: 'changes/add-export/background.md' }, { reason: 'schema-unresolved', file: 'changes/add-export/research' }]);
  assert.deepEqual(completeness, { complete: false, reasons: ['schema-unresolved'] });
  // The default layout itself is read as before.
  assert.deepEqual(reading.documents.map(d => d.path), ['proposal.md', 'specs/export/spec.md', 'design.md', 'tasks.md']);
  assert.equal(reading.taskCounts.exact, true);
  // A change with only the default layout stays complete.
  const plain = await readOf(project(changeFiles('add-export', { ...CORE, '.openspec.yaml': 'schema: spec-driven\n' })), 'add-export');
  assert.deepEqual(plain.completeness, { complete: true, reasons: [] });
});

test('with otherFiles the files outside the default layout are listed inside the change folder only, and each one reads through its id', async () => {
  const dir = project({
    'config.yaml': 'schema: notes-flow\n',
    ...changeFiles('add-export', {
      'proposal.md': 'x\n', 'specs/export/spec.md': 'x\n', 'background.md': 'background\n', 'tasks/02-b.md': 'two\n', 'tasks/01-a.md': 'one\n',
      'nested/deep/notes.txt': 'notes\n', '.hidden.md': 'h\n', '.openspec.yaml': 'schema: notes-flow\n', 'tasks/.draft.md': 'd\n',
    }),
    ...changeFiles('other', { 'proposal.md': 'x\n', 'elsewhere.md': 'other change\n' }),
  });
  const root = await open(dir);
  // The default reading of the file route does not list them, as before.
  const plain = (await fileRoute.readChange(root, worktree('add-export')))!;
  assert.deepEqual(plain.reading.documents.map(d => d.path), ['proposal.md', 'specs/export/spec.md']);
  const facts = (await fileRoute.readChange(root, worktree('add-export'), { otherFiles: true }))!;
  assert.deepEqual(facts.reading.documents.map(d => [d.path, d.kind, d.artifact, d.state]), [
    ['proposal.md', 'proposal', null, 'listed'], ['specs/export/spec.md', 'spec', null, 'listed'],
    ['background.md', 'artifact', null, 'listed'], ['nested/deep/notes.txt', 'artifact', null, 'listed'], ['tasks/01-a.md', 'artifact', null, 'listed'], ['tasks/02-b.md', 'artifact', null, 'listed'],
  ]);
  for (const doc of facts.reading.documents) {
    const page = await fileRoute.readDocument(root, worktree('add-export'), doc.id, null, { otherFiles: true });
    assert.equal(page!.text, readFileSync(path.join(dir, 'openspec', 'changes', 'add-export', doc.path), 'utf8'));
    // Without the option an id of an extra file is not resolved: ids come from the listing that was asked for.
    if (doc.kind === 'artifact') assert.equal(await fileRoute.readDocument(root, worktree('add-export'), doc.id, null), null, doc.path);
  }
  // Another change's file is not this change's document, whatever its id.
  const other = (await fileRoute.readChange(root, worktree('other'), { otherFiles: true }))!.reading.documents.find(d => d.path === 'elsewhere.md')!;
  assert.equal(await fileRoute.readDocument(root, worktree('add-export'), other.id, null, { otherFiles: true }), null);
});

test('with otherFiles a linked file is listed as not read, a cut walk says so, and the number of documents stays bounded', async () => {
  const dir = project({ 'config.yaml': 'schema: notes-flow\n', ...changeFiles('add-export', { 'proposal.md': 'x\n', 'real.md': 'x\n', 'target.md': 'x\n' }) });
  const folder = path.join(dir, 'openspec', 'changes', 'add-export');
  symlinkSync(path.join(folder, 'target.md'), path.join(folder, 'linked.md'));
  const root = await open(dir);
  const facts = (await fileRoute.readChange(root, worktree('add-export'), { otherFiles: true }))!;
  const linked = facts.reading.documents.find(d => d.path === 'linked.md')!;
  assert.deepEqual([linked.kind, linked.state, linked.reason], ['artifact', 'not-read', 'file-linked']);
  assert.ok(facts.completeness.reasons.includes('file-linked'));
  assert.deepEqual(await fileRoute.readDocumentDetailed(root, worktree('add-export'), linked.id, null, { otherFiles: true }), { state: 'not-read', reason: 'file-linked' });

  const many = project({ 'config.yaml': 'schema: notes-flow\n', ...changeFiles('add-export', { 'proposal.md': 'x\n', ...Object.fromEntries(Array.from({ length: 230 }, (_, i) => [`out/f${String(i).padStart(3, '0')}.md`, 'x\n'])) }) });
  const big = (await fileRoute.readChange(await open(many), worktree('add-export'), { otherFiles: true }))!;
  assert.equal(big.reading.documents.length, 200);
  assert.equal(big.reading.documents[0]!.path, 'proposal.md');
  assert.ok(big.completeness.reasons.includes('bound-reached'));
});

test('documents that exist under the default names are still listed for a custom schema, and tasks.md is not parsed as tracked', async () => {
  const dir = project({
    'config.yaml': 'schema: notes-flow\n',
    ...changeFiles('add-export', { 'proposal.md': 'x\n', 'design.md': 'x\n', 'tasks.md': '- [x] one\n', 'specs/export/spec.md': 'x\n', 'background.md': 'x\n' }),
  });
  const { reading, completeness } = await readOf(dir, 'add-export');
  assert.equal(reading.stage, 'unknown');
  assert.deepEqual(reading.documents.map(d => [d.path, d.kind, d.capability, d.state]), [
    ['proposal.md', 'proposal', null, 'listed'], ['specs/export/spec.md', 'spec', 'export', 'listed'], ['design.md', 'design', null, 'listed'], ['tasks.md', 'tasks', null, 'listed'],
  ]);
  assert.deepEqual(reading.tasks, []);
  assert.equal(reading.taskCounts.tracking, 'unknown');
  assert.deepEqual(completeness, { complete: false, reasons: ['schema-not-default'] });
});

test('every way the schema can be named or overridden other than the plain default makes the reading unknown', async () => {
  const cases: [string, Record<string, string>, string][] = [
    ['configuration names another schema', { 'config.yaml': 'schema: other-flow\n' }, 'schema-not-default'],
    ['configuration names another schema in the second file name', { 'config.yml': 'schema: other-flow\n' }, 'schema-not-default'],
    ['metadata names another schema', { 'changes/x/.openspec.yaml': 'schema: other-flow\n' }, 'schema-not-default'],
    ['metadata says default but the configuration names another', { 'config.yaml': 'schema: other-flow\n', 'changes/x/.openspec.yaml': 'schema: spec-driven\n' }, 'schema-not-default'],
    ['a project folder overrides the default name', { 'schemas/spec-driven/schema.yaml': 'name: spec-driven\n' }, 'schema-not-default'],
    ['metadata without a schema line', { 'changes/x/.openspec.yaml': 'created: 2026-01-01\n' }, 'schema-unresolved'],
    ['metadata schema in a quoted-key form', { 'changes/x/.openspec.yaml': '"schema": spec-driven\n' }, 'schema-unresolved'],
    ['metadata schema written twice', { 'changes/x/.openspec.yaml': 'schema: spec-driven\nschema: spec-driven\n' }, 'schema-unresolved'],
    ['metadata schema in flow form', { 'changes/x/.openspec.yaml': '{schema: spec-driven}\n' }, 'schema-unresolved'],
    ['metadata schema with an empty value', { 'changes/x/.openspec.yaml': 'schema:\n' }, 'schema-unresolved'],
    ['metadata schema as a block scalar', { 'changes/x/.openspec.yaml': 'schema: >\n  spec-driven\n' }, 'schema-unresolved'],
    ['configuration schema in a form it does not recognise', { 'config.yaml': 'schema : spec-driven\n' }, 'schema-unresolved'],
    ['configuration whose mapping is indented as a whole', { 'config.yaml': '  schema: other-flow\n' }, 'schema-unresolved'],
    ['configuration with a document marker then an indented mapping', { 'config.yaml': '---\n  schema: custom-flow\n' }, 'schema-unresolved'],
    ['configuration whose mapping is indented after a comment', { 'config.yaml': '# note\n  schema: spec-driven\n' }, 'schema-unresolved'],
    ['configuration schema continued on an indented line', { 'config.yaml': 'schema: spec-driven\n  other-flow\n' }, 'schema-unresolved'],
    ['metadata schema continued on an indented line', { 'changes/x/.openspec.yaml': 'schema: spec-driven\n  other-flow\n' }, 'schema-unresolved'],
    ['metadata skip marker continued on an indented line', { 'changes/x/.openspec.yaml': 'schema: spec-driven\nskip_specs: true\n  false\n' }, 'schema-unresolved'],
    ['skip marker that is not exactly true or false', { 'changes/x/.openspec.yaml': 'schema: spec-driven\nskip_specs: yes\n' }, 'schema-unresolved'],
    ['skip marker written as a quoted word', { 'changes/x/.openspec.yaml': 'schema: spec-driven\nskip_specs: "true"\n' }, 'schema-unresolved'],
    ['skip marker in a form it does not recognise', { 'changes/x/.openspec.yaml': 'schema: spec-driven\n"skip_specs": true\n' }, 'schema-unresolved'],
  ];
  for (const [label, extra, reason] of cases) {
    const dir = project({ ...changeFiles('x', CORE), ...extra });
    const { reading } = await readOf(dir, 'x');
    assert.equal(reading.stage, 'unknown', label);
    assert.equal(reading.artifacts, null, label);
    assert.equal(reading.schema.resolved, false, label);
    assert.ok(reading.gaps.some(g => g.reason === reason), `${label}: ${JSON.stringify(reading.gaps)}`);
  }
});

test('plain default forms are recognised: bare, quoted, comments, a leading document marker, the second configuration name', async () => {
  const forms: Record<string, string>[] = [
    { 'config.yaml': 'schema: spec-driven\n' }, { 'config.yaml': 'schema: "spec-driven"\n' }, { 'config.yaml': "schema: 'spec-driven'  # the default\n" },
    { 'config.yaml': '---\n# note\nschema: spec-driven\ncontext: |\n  schema: ignored-text\nrules:\n  proposal:\n    - Keep it short\n' },
    { 'config.yml': 'schema: spec-driven\r\n' }, {},
    { 'changes/x/.openspec.yaml': 'schema: spec-driven\ncreated: 2026-01-01\nskip_specs: false\r\n' },
  ];
  for (const extra of forms) {
    const { reading } = await readOf(project({ ...changeFiles('x', CORE), ...extra }), 'x');
    assert.equal(reading.schema.resolved, true, JSON.stringify(extra));
    assert.equal(reading.stage, 'in-progress');
  }
});

// ---------------------------------------------------------------------------------------------
// Artifacts, skipped specs, stages
// ---------------------------------------------------------------------------------------------

test('proposal only: proposal done, specs and design ready, tasks blocked on both, the apply step misses tasks', async () => {
  const { reading } = await readOf(project(changeFiles('x', { 'proposal.md': 'x\n' })), 'x');
  assert.deepEqual(reading.artifacts!.map(a => [a.id, a.status, a.missing]), [['proposal', 'done', []], ['specs', 'ready', []], ['design', 'ready', []], ['tasks', 'blocked', ['specs', 'design']]]);
  assert.deepEqual(reading.applyMissing, ['tasks']);
  assert.equal(reading.stage, 'planning');
  assert.deepEqual(reading.taskCounts, { tracking: 'not-written', checked: 0, total: null, exact: true });
  assert.deepEqual(reading.taskFiles, [{ file: 'tasks.md', state: 'not-written' }]);
  assert.deepEqual(reading.documents.map(d => [d.path, d.state]), [['proposal.md', 'listed'], ['tasks.md', 'not-written']]);
});

test('a skipped specs artifact is neither done nor missing, satisfies what depends on it and is counted apart', async () => {
  const dir = project({ ...changeFiles('x', { 'proposal.md': 'x\n', 'design.md': 'x\n', '.openspec.yaml': 'schema: spec-driven\nskip_specs: true\n' }) });
  const { reading } = await readOf(dir, 'x');
  assert.deepEqual(reading.artifacts!.map(a => [a.id, a.status, a.missing]), [['proposal', 'done', []], ['specs', 'skipped', []], ['design', 'done', []], ['tasks', 'ready', []]]);
  assert.deepEqual(reading.artifactCounts, { done: 2, total: 3, skipped: 1, exact: true });
  assert.equal(reading.stage, 'planning');
});

test('the skip marker does not skip specs that exist, and without the marker the missing specs block tasks', async () => {
  const withSpec = await readOf(project(changeFiles('x', { 'proposal.md': 'x\n', 'specs/a/spec.md': 'x\n', '.openspec.yaml': 'schema: spec-driven\nskip_specs: true\n' })), 'x');
  assert.equal(withSpec.reading.artifacts!.find(a => a.id === 'specs')!.status, 'done');
  const without = await readOf(project(changeFiles('x', { 'proposal.md': 'x\n', 'design.md': 'x\n', '.openspec.yaml': 'schema: spec-driven\nskip_specs: false\n' })), 'x');
  assert.deepEqual(without.reading.artifacts!.map(a => a.status), ['done', 'ready', 'done', 'blocked']);
});

test('an artifact whose output exists is done even while a prerequisite is missing', async () => {
  const { reading } = await readOf(project(changeFiles('x', { 'proposal.md': 'x\n', 'tasks.md': '- [ ] one\n' })), 'x');
  assert.deepEqual(reading.artifacts!.map(a => a.status), ['done', 'ready', 'ready', 'done']);
  assert.deepEqual(reading.applyMissing, []);
  assert.equal(reading.stage, 'ready');
});

test('specs that are a file instead of a folder leave the artifacts unknown (the command fails on such a change)', async () => {
  const { reading } = await readOf(project(changeFiles('x', { 'proposal.md': 'x\n', 'design.md': 'x\n', 'tasks.md': '- [ ] a\n', specs: 'not a folder\n' })), 'x');
  assert.equal(reading.artifacts, null);
  assert.equal(reading.stage, 'unknown');
  assert.deepEqual(reading.gaps, [{ reason: 'file-unreadable', file: 'changes/x/specs' }]);
  assert.deepEqual(reading.documents.map(d => d.path), ['proposal.md', 'design.md', 'tasks.md']);
});

// Checked against a real command of the first tested release (not pinned): dot names under specs are not matched, a file
// directly under specs and a deep one both are, skipped specs that exist are done, metadata without a schema fails, a
// task file that is a folder is missing.
test('specs are decided by a regular markdown file under specs, not by folders, dot names or other files', async () => {
  const none = await readOf(project(changeFiles('x', { 'proposal.md': 'x\n', 'specs/a/.hidden.md': 'x\n', 'specs/.dot/b.md': 'x\n', 'specs/c/notes.txt': 'x\n' })), 'x');
  assert.equal(none.reading.artifacts!.find(a => a.id === 'specs')!.status, 'ready');
  const deep = await readOf(project(changeFiles('x', { 'proposal.md': 'x\n', 'specs/a/b/c.md': 'x\n', 'specs/top.md': 'x\n' })), 'x');
  assert.equal(deep.reading.artifacts!.find(a => a.id === 'specs')!.status, 'done');
  assert.deepEqual(deep.reading.documents.filter(d => d.kind === 'spec').map(d => [d.path, d.capability]), [['specs/a/b/c.md', 'a/b'], ['specs/top.md', null]]);
});

test('a task inserted before others in the fixtures keeps each task text and checked state; later numbers move by one', async () => {
  const outline = (text: string): string => text.replace(/^\d+(?:\.\d+)*\s+/, '');
  const read = async (set: string): Promise<TaskRow[]> => {
    const copy = fixture(set);
    try { return (await readOf(copy.root, 'add-export')).reading.tasks; } finally { copy.remove(); }
  };
  const before = await read('insert-before');
  const after = await read('insert-after');
  assert.equal(after.length, before.length + 1);
  const inserted = after.find(t => !before.some(b => outline(b.text) === outline(t.text)))!;
  assert.equal(outline(inserted.text), 'Inserted step');
  assert.equal(inserted.checked, false);
  for (const old of before) {
    const now = after.find(t => outline(t.text) === outline(old.text));
    assert.ok(now, old.text);
    assert.equal(now.checked, old.checked, `${outline(old.text)} keeps its checked state`);
    assert.equal(now.number, old.number + (old.number >= inserted.number ? 1 : 0), `${outline(old.text)} number`);
    assert.equal(now.line, old.line + (old.line >= inserted.line ? 1 : 0));
  }
});

test('stages: planning, ready, in progress, complete, and ready without tasks', async () => {
  const stage = async (tasks: string | null): Promise<string> => (await readOf(project(changeFiles('x', { ...CORE, ...(tasks === null ? {} : { 'tasks.md': tasks }) })), 'x')).reading.stage;
  assert.equal(await stage('- [ ] a\n- [ ] b\n'), 'ready');
  assert.equal(await stage('- [x] a\n- [ ] b\n'), 'in-progress');
  assert.equal(await stage('- [x] a\n- [x] b\n'), 'complete');
  assert.equal(await stage('Only prose here.\n'), 'ready');
  assert.equal(await stage(''), 'ready');
  const missing = Object.fromEntries(Object.entries(CORE).filter(([k]) => k !== 'tasks.md'));
  assert.equal((await readOf(project(changeFiles('x', missing)), 'x')).reading.stage, 'planning');
});

test('an archived change with unchecked tasks stays Archived, whatever else is unknown', async () => {
  const dir = project({
    'config.yaml': 'schema: other-flow\n',
    ...changeFiles('archive/2026-01-05-old-thing', { 'proposal.md': 'x\n', 'tasks.md': '- [x] a\n- [ ] b\n- [ ] c\n- [ ] d\n' }),
  });
  const facts = await readOf(dir, 'old-thing', '2026-01-05-old-thing');
  assert.equal(facts.reading.stage, 'archived');
  assert.equal(facts.reading.artifacts, null);
  assert.ok(facts.reading.gaps.some(g => g.reason === 'schema-not-default'));
  const listing = await fileRoute.listChanges(await open(dir), { archived: true, cursor: null });
  assert.equal(listing.changes[0]!.stage, 'archived');
  // The tasks were not parsed for an unknown schema, so the count is stated as unknown rather than guessed.
  assert.equal(listing.changes[0]!.tasks.tracking, 'unknown');
});

test('an archived default-schema change reports its three unchecked tasks and the same name can be active and archived', async () => {
  const dir = project({
    ...changeFiles('add-export', CORE),
    ...changeFiles('archive/2026-01-05-add-export', { 'proposal.md': 'x\n', 'tasks.md': '- [x] old\n- [ ] a\n- [ ] b\n- [ ] c\n' }),
  });
  const archived = (await readOf(dir, 'add-export', '2026-01-05-add-export')).reading;
  assert.equal(archived.stage, 'archived');
  assert.deepEqual([archived.taskCounts.checked, archived.taskCounts.total], [1, 4]);
  assert.deepEqual(archived.tasks.map(t => t.text), ['old', 'a', 'b', 'c']);
  const active = (await readOf(dir, 'add-export')).reading;
  assert.equal(active.stage, 'in-progress');
  assert.deepEqual(active.tasks.map(t => t.text), ['1.1 One', '1.2 Two']);
});

// ---------------------------------------------------------------------------------------------
// Identity
// ---------------------------------------------------------------------------------------------

test('identities that name nothing give null: unknown change, the archive folder, a mismatched or malformed identity', async () => {
  const dir = project({ ...changeFiles('x', CORE), ...changeFiles('archive/2026-01-05-y', { 'proposal.md': 'x\n' }) });
  const root = await open(dir);
  for (const identity of [worktree('missing'), worktree('archive'), worktree('y', '2026-01-05-other'), worktree('x', '2026-01-05-y'), worktree('y'), { origin: { kind: 'worktree' }, name: '../x', archive: null }, { origin: { kind: 'worktree' }, name: 'x' }] as ChangeIdentity[]) {
    assert.equal(await fileRoute.readChange(root, identity), null, JSON.stringify(identity));
  }
  assert.notEqual(await fileRoute.readChange(root, worktree('y', '2026-01-05-y')), null);
});

test('a name that cannot be written as a path is listed and read as not read, never refused as a whole', async () => {
  const dir = project(changeFiles('a:b', { 'proposal.md': 'x\n' }));
  const listing = await fileRoute.listChanges(await open(dir), { archived: false, cursor: null });
  assert.equal(listing.changes.length, 1);
  assert.equal(listing.changes[0]!.nameValid, false);
  assert.equal(listing.changes[0]!.stage, 'unknown');
  assert.deepEqual(listing.changes[0]!.gaps, [{ reason: 'path-refused' }]);
});

// ---------------------------------------------------------------------------------------------
// Files that cannot be read
// ---------------------------------------------------------------------------------------------

const linksOk = canCreateLinks();

type Damage = { name: string; reason: string; apply(root: string, file: string): void; skip?: string | false };
const damages: Damage[] = [
  { name: 'unreadable', reason: 'file-unreadable', apply: (root, file) => applyCondition({ root, outside: `${root}-outside` }, { kind: 'unreadable', file }), skip: canMakeUnreadable() ? false : 'a mode of zero does not stop this process (root or Windows)' },
  { name: 'oversized', reason: 'file-oversized', apply: (root, file) => applyCondition({ root, outside: `${root}-outside` }, { kind: 'oversized', file }) },
  { name: 'non-text', reason: 'file-not-text', apply: (root, file) => applyCondition({ root, outside: `${root}-outside` }, { kind: 'non-text', file }) },
  {
    name: 'linked', reason: 'file-linked', skip: linksOk ? false : 'this process cannot create links',
    apply: (root, file) => {
      const target = path.join(`${root}-outside`, 'target.md');
      mkdirSync(path.dirname(target), { recursive: true });
      writeFileSync(target, '- [x] outside task\n');
      const at = path.join(root, file);
      rmSync(at);
      symlinkSync(target, at);
    },
  },
];

for (const damage of damages) {
  test(`${damage.name} tasks.md: the tasks are not read, counts are lower bounds, the stage is unknown, nothing else fails`, { skip: damage.skip }, async () => {
    const copy = fixture('basic');
    try {
      damage.apply(copy.root, 'openspec/changes/add-export/tasks.md');
      const root = await open(copy.root);
      const listing = await fileRoute.listChanges(root, { archived: false, cursor: null });
      // The other changes of the root are untouched by the damage.
      assert.deepEqual(listing.changes.map(c => [c.identity.name, c.stage]), [['add-export', 'unknown'], ['outline-only', 'planning'], ['trim-notes', 'complete']]);
      const { reading, completeness } = await readOf(copy.root, 'add-export');
      assert.deepEqual(reading.gaps, [{ reason: damage.reason, file: 'changes/add-export/tasks.md' }]);
      assert.deepEqual(completeness, { complete: false, reasons: [damage.reason] });
      assert.deepEqual(reading.taskCounts, { tracking: 'tracked', checked: 0, total: null, exact: false });
      assert.deepEqual(reading.taskFiles, [{ file: 'tasks.md', state: 'not-read', reason: damage.reason }]);
      assert.deepEqual(reading.tasks, []);
      assert.equal(reading.stage, 'unknown');
      // A link cannot say whether the artifact exists; the other damage leaves the file present.
      assert.equal(reading.artifacts === null, damage.name === 'linked');
      assert.deepEqual(reading.documents.find(d => d.path === 'tasks.md'), { id: reading.documents.find(d => d.path === 'tasks.md')!.id, path: 'tasks.md', kind: 'tasks', capability: null, artifact: null, state: 'not-read', reason: damage.reason });
      assert.equal(reading.documents.length, 4);
    } finally { copy.remove(); }
  });

  test(`${damage.name} spec document: listed, and its reason is given when it is opened; the rest of the change is read`, { skip: damage.skip }, async () => {
    const copy = fixture('basic');
    try {
      damage.apply(copy.root, 'openspec/changes/add-export/specs/export/spec.md');
      const root = await open(copy.root);
      const { reading, completeness } = await readOf(copy.root, 'add-export');
      const doc = reading.documents.find(d => d.kind === 'spec')!;
      assert.equal(reading.tasks.length, 4);
      if (damage.name === 'linked') {
        assert.deepEqual(completeness, { complete: false, reasons: ['file-linked'] });
        assert.deepEqual(reading.gaps, [{ reason: 'file-linked', file: 'changes/add-export/specs/export/spec.md' }]);
        // A link is known from the walk, before anything is opened.
        assert.equal(doc.state, 'not-read');
        assert.equal(doc.reason, 'file-linked');
        assert.equal(reading.artifacts, null, 'a linked output cannot decide whether the artifact exists');
        assert.equal(reading.stage, 'unknown');
      } else {
        assert.equal(doc.state, 'listed');
        // The file is only opened on request, so the listing names no gap.
        assert.deepEqual(completeness, { complete: true, reasons: [] });
        assert.equal(reading.stage, 'in-progress');
        assert.equal(await fileRoute.readDocument(root, worktree('add-export'), doc.id, null), null);
        assert.deepEqual(await fileRoute.readDocumentDetailed(root, worktree('add-export'), doc.id, null), { state: 'not-read', reason: damage.reason });
        // The other documents still open.
        const proposal = reading.documents.find(d => d.kind === 'proposal')!;
        assert.equal((await fileRoute.readDocument(root, worktree('add-export'), proposal.id, null))!.path, 'proposal.md');
      }
    } finally { copy.remove(); }
  });

  test(`${damage.name} proposal.md and metadata files do not fail the change as a whole`, { skip: damage.skip }, async () => {
    const copy = fixture('skipped-specs');
    try {
      damage.apply(copy.root, 'openspec/changes/trim-notes/.openspec.yaml');
      damage.apply(copy.root, 'openspec/changes/trim-notes/proposal.md');
      const { reading, completeness } = await readOf(copy.root, 'trim-notes');
      // The proposal is only looked at for its name, except that a link is seen at once.
      const expected = [{ reason: damage.reason, file: 'changes/trim-notes/.openspec.yaml' }, ...(damage.name === 'linked' ? [{ reason: 'file-linked', file: 'changes/trim-notes/proposal.md' }] : [])];
      assert.deepEqual(reading.gaps, expected);
      assert.deepEqual(completeness, { complete: false, reasons: [damage.reason] });
      assert.equal(reading.stage, 'unknown');
      assert.equal(reading.artifacts, null);
      // The documents are still listed and the tasks are not claimed.
      assert.deepEqual(reading.documents.map(d => d.path), ['proposal.md', 'design.md', 'tasks.md']);
      assert.deepEqual(reading.tasks, []);
    } finally { copy.remove(); }
  });
}

test('an unreadable task file of a change that otherwise reads as complete is not shown as complete', { skip: damages[0]!.skip }, async () => {
  const copy = fixture('basic');
  try {
    damages[0]!.apply(copy.root, 'openspec/changes/trim-notes/tasks.md');
    const { reading } = await readOf(copy.root, 'trim-notes');
    assert.equal(reading.taskCounts.exact, false);
    assert.equal(reading.taskCounts.total, null);
    assert.notEqual(reading.stage, 'complete');
  } finally { copy.remove(); }
});

test('a linked proposal, design or specs folder leaves the artifacts unknown, with the link named', { skip: linksOk ? false : 'this process cannot create links' }, async () => {
  for (const name of ['proposal.md', 'design.md']) {
    const dir = project(changeFiles('x', CORE));
    const file = path.join(dir, 'openspec', 'changes', 'x', name);
    const target = path.join(dir, 'target.md');
    writeFileSync(target, 'x\n');
    rmSync(file);
    symlinkSync(target, file);
    const { reading } = await readOf(dir, 'x');
    assert.equal(reading.artifacts, null, name);
    assert.equal(reading.stage, 'unknown', name);
    assert.deepEqual(reading.gaps, [{ reason: 'file-linked', file: `changes/x/${name}` }]);
    assert.equal(reading.documents.find(d => d.path === name)!.state, 'not-read');
    assert.equal(reading.tasks.length, 2, 'the tasks are still read');
  }
  const dir = project(changeFiles('x', { 'proposal.md': 'x\n', 'design.md': 'x\n', 'tasks.md': '- [ ] a\n' }));
  mkdirSync(path.join(dir, 'real-specs', 'a'), { recursive: true });
  writeFileSync(path.join(dir, 'real-specs', 'a', 'spec.md'), 'x\n');
  symlinkSync(path.join(dir, 'real-specs'), path.join(dir, 'openspec', 'changes', 'x', 'specs'));
  const { reading } = await readOf(dir, 'x');
  assert.equal(reading.artifacts, null);
  assert.deepEqual(reading.gaps, [{ reason: 'file-linked', file: 'changes/x/specs' }]);
  assert.ok(!JSON.stringify(reading).includes('real-specs'));
});

test('links inside a change are not followed and none of their content is returned', { skip: linksOk ? false : 'this process cannot create links' }, async () => {
  const copy = fixture('basic', [{ kind: 'links', change: 'add-export' }]);
  try {
    const root = await open(copy.root);
    const { reading } = await readOf(copy.root, 'add-export');
    assert.equal(reading.stage, 'in-progress');
    assert.deepEqual(reading.gaps, []);
    const text = JSON.stringify(reading);
    assert.ok(!text.includes('linked-note') && !text.includes('outside-note') && !text.includes('Synthetic file outside the root'));
    const facts = await fileRoute.listChanges(root, { archived: false, cursor: null });
    assert.equal(facts.changes.length, 3);
    // A linked change folder is not listed, and the listing says a link was not followed.
    symlinkSync(path.join(copy.root, 'openspec', 'changes', 'trim-notes'), path.join(copy.root, 'openspec', 'changes', 'linked-change'));
    const again = await fileRoute.listChanges(await open(copy.root), { archived: false, cursor: null });
    assert.deepEqual(again.changes.map(c => c.identity.name), ['add-export', 'outline-only', 'trim-notes']);
    assert.deepEqual(again.completeness, { complete: false, reasons: ['file-linked'] });
    const folderRead = await fileRoute.readChange(await open(copy.root), worktree('linked-change'));
    assert.equal(folderRead!.reading.stage, 'unknown');
    assert.deepEqual(folderRead!.reading.gaps, [{ reason: 'file-linked', file: 'changes/linked-change' }]);
  } finally { copy.remove(); }
});

test('an oversized or unreadable configuration file leaves every change unknown with the reason, not failed', async () => {
  const dir = project({ ...changeFiles('x', CORE), 'config.yaml': 'schema: spec-driven\n' + `# ${'x'.repeat(300 * 1024)}\n` });
  const listing = await fileRoute.listChanges(await open(dir), { archived: false, cursor: null });
  assert.deepEqual(listing.changes[0]!.gaps, [{ reason: 'file-oversized', file: 'config.yaml' }]);
  assert.equal(listing.changes[0]!.stage, 'unknown');
  const nonText = project({ ...changeFiles('x', CORE), 'config.yaml': new Uint8Array([0xff, 0xfe, 0x00]) });
  assert.deepEqual((await readOf(nonText, 'x')).reading.gaps, [{ reason: 'file-not-text', file: 'config.yaml' }]);
});

test('an unreadable configuration file leaves the change unknown with the reason', { skip: canMakeUnreadable() ? false : 'a mode of zero does not stop this process (root or Windows)' }, async () => {
  const dir = project({ ...changeFiles('x', CORE), 'config.yaml': 'schema: spec-driven\n' });
  applyCondition({ root: dir, outside: `${dir}-outside` }, { kind: 'unreadable', file: 'openspec/config.yaml' });
  const { reading, completeness } = await readOf(dir, 'x');
  assert.deepEqual(reading.gaps, [{ reason: 'file-unreadable', file: 'config.yaml' }]);
  assert.deepEqual(completeness, { complete: false, reasons: ['file-unreadable'] });
  assert.equal(reading.stage, 'unknown');
  assert.equal(reading.artifacts, null);
});

test('a specs walk that stops at its bound leaves the specs unknown, not missing', async () => {
  // Fewer entries than the walk bound would be read completely; more than it allows stops the walk.
  const files: Record<string, string> = { ...changeFiles('x', { 'proposal.md': 'x\n', 'design.md': 'x\n', 'tasks.md': '- [ ] a\n' }) };
  const dir = project(files);
  const specs = path.join(dir, 'openspec', 'changes', 'x', 'specs');
  mkdirSync(specs, { recursive: true });
  for (let i = 0; i < OPENSPEC_LIMITS.walkEntries + 5; i++) writeFileSync(path.join(specs, `n${i}.txt`), '');
  const { reading, completeness } = await readOf(dir, 'x');
  assert.equal(reading.artifacts, null);
  assert.equal(reading.stage, 'unknown');
  assert.ok(completeness.reasons.includes('bound-reached'));
});

test('a change folder whose listing stops at the bound still finds the task file by its own path, and never calls it not written without looking', async () => {
  for (const withTasks of [true, false]) {
    const files = { 'proposal.md': 'x\n', 'design.md': 'x\n', 'specs/export/spec.md': 'x\n', ...(withTasks ? { 'tasks.md': '- [x] a\n- [ ] b\n' } : {}) };
    const dir = project(changeFiles('x', files));
    const folder = path.join(dir, 'openspec', 'changes', 'x');
    for (let i = 0; i < OPENSPEC_LIMITS.walkEntries + 5; i++) writeFileSync(path.join(folder, `f${String(i).padStart(4, '0')}.txt`), '');
    // Which entries a stopped listing keeps depends on the file system, so the listing is also given with the named files left out.
    const real = await open(dir);
    const left: ConfinedRoot = Object.create(real, {
      list: {
        value: async (relative: string) => {
          const listed = await real.list(relative);
          return relative === 'changes/x' && listed.state === 'listed'
            ? { ...listed, entries: listed.entries.filter(e => !['tasks.md', 'proposal.md', 'design.md'].includes(e.name)), complete: false }
            : listed;
        },
      },
    });
    for (const root of [real, left]) {
      const { reading, completeness } = (await fileRoute.readChange(root, worktree('x')))!;
      if (withTasks) {
        assert.deepEqual(reading.taskCounts, { tracking: 'tracked', checked: 1, total: 2, exact: true });
        assert.deepEqual(reading.taskFiles, [{ file: 'tasks.md', state: 'read' }]);
        assert.deepEqual(reading.tasks.map(t => t.text), ['a', 'b']);
        assert.ok(reading.documents.some(d => d.kind === 'tasks' && d.state === 'listed'));
      } else {
        assert.deepEqual(reading.taskCounts, { tracking: 'not-written', checked: 0, total: null, exact: true });
        assert.deepEqual(reading.taskFiles, [{ file: 'tasks.md', state: 'not-written' }]);
      }
      assert.ok(completeness.reasons.includes('bound-reached'));
      assert.equal(completeness.complete, false);
    }
  }
});

test('more spec files than a change may list: the list stops at the bound, is marked incomplete, and specs is still done', async () => {
  const dir = project(changeFiles('x', { 'proposal.md': 'x\n', 'design.md': 'x\n', 'tasks.md': '- [ ] a\n' }));
  const specs = path.join(dir, 'openspec', 'changes', 'x', 'specs');
  mkdirSync(specs, { recursive: true });
  for (let i = 0; i < OPENSPEC_LIMITS.filesPerChange + 10; i++) writeFileSync(path.join(specs, `s${String(i).padStart(3, '0')}.md`), 'x\n');
  const { reading, completeness } = await readOf(dir, 'x');
  assert.equal(reading.documents.length, OPENSPEC_LIMITS.filesPerChange);
  assert.deepEqual(completeness, { complete: false, reasons: ['bound-reached'] });
  assert.equal(reading.artifacts!.find(a => a.id === 'specs')!.status, 'done');
});

// ---------------------------------------------------------------------------------------------
// Nothing is written
// ---------------------------------------------------------------------------------------------

test('reading every fixture root by every operation leaves bytes, names and times unchanged', async () => {
  for (const set of rootPinSets().filter(s => s.conditions.length === 0)) {
    const copy = fixture(set.root);
    try {
      const before = snapshotTree(copy.root);
      const root = await open(copy.root);
      for (const archived of [false, true]) {
        const listing = await fileRoute.listChanges(root, { archived, cursor: null });
        for (const summary of listing.changes) {
          const facts = await fileRoute.readChange(root, summary.identity);
          assert.ok(facts);
          for (const doc of facts.reading.documents) await fileRoute.readDocumentDetailed(root, summary.identity, doc.id, null);
        }
      }
      assert.deepEqual([...snapshotTree(copy.root)], [...before], set.name);
    } finally { copy.remove(); }
  }
});

test('the module opens nothing itself: it imports no file-system, process or network module and calls no write', () => {
  const source = readFileSync(new URL('../../service/openspec-files.ts', import.meta.url), 'utf8');
  const imports = [...source.matchAll(/^import[^;]*from\s+'([^']+)'/gms)].map(m => m[1]);
  assert.deepEqual(imports.sort(), ['../shared/openspec.ts', 'node:crypto']);
  assert.doesNotMatch(source, /\brequire\s*\(|\bimport\s*\(|process\.|child_process|writeFile|appendFile|mkdir|rmdir|unlink|rename|createWriteStream|\bfetch\s*\(/);
});

// ---------------------------------------------------------------------------------------------
// Listing, paging, documents
// ---------------------------------------------------------------------------------------------

test('active changes of one time are listed eight to a page in name order with a continuation that skips and repeats none', async () => {
  const names = Array.from({ length: 19 }, (_, i) => `change-${String(i).padStart(2, '0')}`);
  const dir = project(Object.assign({}, ...names.map(n => changeFiles(n, { 'proposal.md': 'x\n' }))));
  const root = await open(dir);
  const seen: string[] = [];
  let cursor: string | null = null;
  let pages = 0;
  do {
    const page = await fileRoute.listChanges(root, { archived: false, cursor });
    assert.ok(page.changes.length <= OPENSPEC_LIMITS.activeChangesPerPage);
    seen.push(...page.changes.map(c => c.identity.name));
    if (page.next !== null) { assert.ok(isListCursor(page.next)); assert.equal(page.changes.length, OPENSPEC_LIMITS.activeChangesPerPage); }
    cursor = page.next;
    pages++;
  } while (cursor !== null);
  assert.equal(pages, 3);
  assert.deepEqual(seen, names);
});

/** Set the time of a change's own folder and of files in it, `minutes` after a fixed past moment. */
const PAST = 1_790_000_000;
function worked(dir: string, name: string, minutes: number, files: readonly string[] = ['proposal.md'], folderMinutes = minutes): void {
  const folder = path.join(dir, 'openspec/changes', name);
  // What is below `specs/` is as old as it can be, unless a test says otherwise.
  if (existsSync(path.join(folder, 'specs'))) for (const entry of ['', ...readdirSync(path.join(folder, 'specs'), { recursive: true, encoding: 'utf8' })]) utimesSync(path.join(folder, 'specs', entry), PAST, PAST);
  for (const file of files) utimesSync(path.join(folder, file), PAST + minutes * 60, PAST + minutes * 60);
  utimesSync(folder, PAST + folderMinutes * 60, PAST + folderMinutes * 60);
}
const namesOf = (listing: { changes: { identity: ChangeIdentity }[] }): string[] => listing.changes.map(c => c.identity.name);
async function allPages(root: ConfinedRoot, between: (page: number) => void = () => undefined): Promise<string[][]> {
  const pages: string[][] = [];
  let cursor: string | null = null;
  do {
    const listing = await fileRoute.listChanges(root, { archived: false, cursor });
    assert.deepEqual(listing.completeness, { complete: true, reasons: [] });
    pages.push(namesOf(listing));
    assert.notEqual(listing.next, cursor === null ? '' : cursor);
    cursor = listing.next;
    between(pages.length);
    assert.ok(pages.length < 20, 'the pages end');
  } while (cursor !== null);
  return pages;
}

test('the change last worked on is listed first: the newest of its folder, its specs and the files directly in each, by the minute, the name breaking ties', async () => {
  const names = ['a-old', 'b-tie', 'c-tie', 'd-folder', 'e-tasks', 'f-spec', 'g-spec-folder', 'h-deeper'];
  const dir = project(Object.assign({}, ...names.map(n => changeFiles(n, CORE))));
  for (const name of names) worked(dir, name, 0, ['proposal.md', 'design.md', 'tasks.md']);
  worked(dir, 'b-tie', 10); worked(dir, 'c-tie', 10);
  // Later within the same minute is no reason to change places.
  utimesSync(path.join(dir, 'openspec/changes/c-tie/proposal.md'), PAST + 600 + 15, PAST + 600 + 15);
  worked(dir, 'd-folder', 0, ['proposal.md'], 20);
  worked(dir, 'e-tasks', 30, ['tasks.md'], 0);
  utimesSync(path.join(dir, 'openspec/changes/f-spec/specs/export/spec.md'), PAST + 6000, PAST + 6000);
  utimesSync(path.join(dir, 'openspec/changes/g-spec-folder/specs'), PAST + 5000, PAST + 5000);
  // Nothing further down is looked at.
  mkdirSync(path.join(dir, 'openspec/changes/h-deeper/specs/export/more'));
  writeFileSync(path.join(dir, 'openspec/changes/h-deeper/specs/export/more/spec.md'), 'just now\n');
  utimesSync(path.join(dir, 'openspec/changes/h-deeper/specs/export'), PAST, PAST);
  const root = await open(dir);
  assert.deepEqual(namesOf(await fileRoute.listChanges(root, { archived: false, cursor: null })), ['f-spec', 'g-spec-folder', 'e-tasks', 'd-folder', 'b-tie', 'c-tie', 'a-old', 'h-deeper']);
});

test('no more than fifty entries of a change\'s specs are listed to tell when it was worked on', async () => {
  const dir = project(changeFiles('many', Object.assign({ 'proposal.md': 'x\n' }, ...Array.from({ length: 60 }, (_, i) => ({ [`specs/s${i}/spec.md`]: 'x\n' })))));
  const real = await open(dir), specs = 'changes/many/specs';
  const bounded = await real.list(specs, 50), whole = await real.list(specs);
  assert.ok(bounded.state === 'listed' && bounded.entries.length === 50 && !bounded.complete);
  assert.ok(whole.state === 'listed' && whole.entries.length === 60 && whole.complete);
  const asked: (number | undefined)[] = [];
  const root: ConfinedRoot = Object.create(real, { list: { value: (relative: string, entries?: number) => { if (relative === specs) asked.push(entries); return real.list(relative, entries); } } });
  await recentPage(root, ['many'], null);
  assert.deepEqual(asked, [50]);
});

test('a time in the future counts as now, and one that cannot be told puts the change last without failing the list', async () => {
  const names = ['a-unknown', 'b-old', 'c-future', 'd-unknown'];
  const dir = project(Object.assign({}, ...names.map(n => changeFiles(n, CORE))));
  worked(dir, 'b-old', 1); worked(dir, 'c-future', 60 * 24 * 365 * 20);
  const real = await open(dir);
  const root: ConfinedRoot = Object.create(real, { modifiedAt: { value: async (folder: string, files?: readonly string[]) => folder.endsWith('unknown') ? null : real.modifiedAt(folder, files) } });
  const listing = await fileRoute.listChanges(root, { archived: false, cursor: null });
  assert.deepEqual(namesOf(listing), ['c-future', 'b-old', 'a-unknown', 'd-unknown']);
  assert.deepEqual(listing.completeness, { complete: true, reasons: [] });
});

test('a linked file or a second name of a file gives a change no time', { skip: linksOk ? false : 'this process cannot create links' }, async () => {
  const names = ['a-plain', 'b-link', 'c-hard'];
  const dir = project(Object.assign({}, ...names.map(n => changeFiles(n, { 'proposal.md': 'x\n' }))));
  writeFileSync(path.join(dir, 'outside.md'), 'new\n');
  symlinkSync(path.join(dir, 'outside.md'), path.join(dir, 'openspec/changes/b-link/notes.md'));
  linkSync(path.join(dir, 'outside.md'), path.join(dir, 'openspec/changes/c-hard/notes.md'));
  worked(dir, 'a-plain', 1); worked(dir, 'b-link', 0); worked(dir, 'c-hard', 0);
  assert.deepEqual(namesOf(await fileRoute.listChanges(await open(dir), { archived: false, cursor: null })), ['a-plain', 'b-link', 'c-hard']);
});

test('changes edited between two pages are shown after the others, and none is lost', async () => {
  const names = Array.from({ length: 30 }, (_, i) => `change-${String(i).padStart(2, '0')}`);
  const dir = project(Object.assign({}, ...names.map(n => changeFiles(n, { 'proposal.md': 'x\n' }))));
  names.forEach((name, i) => worked(dir, name, 100 - i));
  const root = await open(dir);
  const edit = (name: string) => writeFileSync(path.join(dir, 'openspec/changes', name, 'proposal.md'), 'edited\n');
  assert.deepEqual((await allPages(root)).flat(), names, 'nothing is repeated while nothing is edited');
  const change = (...numbers: number[]) => numbers.map(i => names[i]!);
  const pages = await allPages(root, page => {
    // One already shown, the first of the next page, and others further on, the last of them on the last page.
    if (page === 1) change(2, 8, 10, 11, 12, 13, 14, 25).forEach(edit);
    // While the edited ones are gone through: one of them again, and two that were shown.
    if (page === 3) change(25, 1, 9).forEach(edit);
  });
  assert.deepEqual(pages, [
    change(0, 1, 2, 3, 4, 5, 6, 7), change(9, 15, 16, 17, 18, 19, 20, 21), change(22, 23, 24, 26, 27, 28, 29, 2), change(8, 9, 10, 11, 12, 13, 14, 25),
  ]);
  assert.deepEqual(new Set(pages.flat()), new Set(names));
});

test('changes written while the list is first read are repeated after the others rather than lost', async () => {
  const names = Array.from({ length: 20 }, (_, i) => `change-${String(i).padStart(2, '0')}`);
  const dir = project(Object.assign({}, ...names.map(n => changeFiles(n, { 'proposal.md': 'x\n' }))));
  for (const name of names) writeFileSync(path.join(dir, 'openspec/changes', name, 'proposal.md'), 'just now\n');
  const seen = (await allPages(await open(dir))).flat();
  assert.deepEqual([...new Set(seen)], names);
});

test('archived changes are listed by the newest archive date, then by name, with undated entries last', async () => {
  const dir = project(Object.assign({}, ...['2026-01-05-b', '2026-01-05-a', '2025-12-31-z', 'undated', '2026-02-01-c'].map(n => changeFiles(`archive/${n}`, { 'proposal.md': 'x\n' }))));
  const listing = await fileRoute.listChanges(await open(dir), { archived: true, cursor: null });
  assert.deepEqual(listing.changes.map(c => c.identity.archive), ['2026-02-01-c', '2026-01-05-a', '2026-01-05-b', '2025-12-31-z', 'undated']);
});

test('archived changes are listed fifty to a page, and a continuation of the other kind or a forged one yields nothing, marked incomplete', async () => {
  const entries = Array.from({ length: 52 }, (_, i) => `2026-01-01-item-${String(i).padStart(2, '0')}`);
  const dir = project(Object.assign({}, ...entries.map(n => changeFiles(`archive/${n}`, { 'proposal.md': 'x\n' }))));
  const root = await open(dir);
  const first = await fileRoute.listChanges(root, { archived: true, cursor: null });
  assert.equal(first.changes.length, OPENSPEC_LIMITS.archivedChangesPerPage);
  assert.notEqual(first.next, null);
  const second = await fileRoute.listChanges(root, { archived: true, cursor: first.next });
  assert.deepEqual([...first.changes, ...second.changes].map(c => c.identity.archive), entries);
  assert.equal(second.next, null);
  const unusable = { changes: [], next: null, completeness: { complete: false, reasons: ['bound-reached'] } };
  assert.deepEqual(await fileRoute.listChanges(root, { archived: false, cursor: first.next }), unusable);
  for (const cursor of ['c:Zm9v', 'c:1~1~Zm9v', 'a:!!', 'x', 'a:' + 'A'.repeat(600), '', 'a:']) {
    assert.deepEqual(await fileRoute.listChanges(root, { archived: true, cursor }), unusable, cursor);
  }
  assert.equal(isListCursor(first.next), true);
  assert.equal(isListCursor('a:!!'), false);
  assert.equal(isListCursor(7), false);
  // Active changes do not appear in the archive listing and the reverse.
  assert.deepEqual((await fileRoute.listChanges(root, { archived: false, cursor: null })).changes, []);
});

test('a root without a changes folder lists nothing and says nothing is missing; a dated entry with no name is not listed and says so', async () => {
  const empty = await fileRoute.listChanges(await open(project({ 'config.yaml': 'schema: spec-driven\n' })), { archived: false, cursor: null });
  assert.deepEqual(empty, { changes: [], next: null, completeness: { complete: true, reasons: [] } });
  const dir = project(changeFiles('archive/2026-01-05-', { 'proposal.md': 'x\n' }));
  const listing = await fileRoute.listChanges(await open(dir), { archived: true, cursor: null });
  assert.deepEqual(listing.changes, []);
  assert.deepEqual(listing.completeness, { complete: false, reasons: ['path-refused'] });
});

test('documents are listed by artifact and capability under opaque ids, and a page can be read, in pieces that join to the whole text', async () => {
  const long = `${'0123456789abcdef'.repeat(1024)}\n`.repeat(5) + '😀'.repeat(20000);
  const dir = project(changeFiles('add-export', { ...CORE, 'proposal.md': long, 'specs/a/spec.md': 'alpha\n', 'specs/b/spec.md': 'beta\n' }));
  const root = await open(dir);
  const { reading } = (await fileRoute.readChange(root, worktree('add-export')))!;
  assert.deepEqual(reading.documents.map(d => [d.kind, d.path, d.capability, d.state]), [
    ['proposal', 'proposal.md', null, 'listed'], ['spec', 'specs/a/spec.md', 'a', 'listed'], ['spec', 'specs/b/spec.md', 'b', 'listed'], ['spec', 'specs/export/spec.md', 'export', 'listed'],
    ['design', 'design.md', null, 'listed'], ['tasks', 'tasks.md', null, 'listed'],
  ]);
  for (const d of reading.documents) {
    assert.match(d.id, /^d[A-Za-z0-9_-]{22}$/);
    assert.ok(!d.id.includes(d.path) && !d.id.toLowerCase().includes('proposal') && !d.id.includes(dir));
  }
  assert.equal(new Set(reading.documents.map(d => d.id)).size, reading.documents.length);
  const proposal = reading.documents[0]!;
  let text = '';
  let cursor: string | null = null;
  let pages = 0;
  do {
    const page: Awaited<ReturnType<typeof fileRoute.readDocument>> = await fileRoute.readDocument(root, worktree('add-export'), proposal.id, cursor);
    assert.ok(page);
    assert.equal(page.path, 'proposal.md');
    assert.equal(page.id, proposal.id);
    assert.ok(page.text.length <= TEXT_CAPS.documentPage);
    assert.doesNotMatch(page.text, /^[\udc00-\udfff]|[\ud800-\udbff]$/, 'a page never splits a surrogate pair');
    text += page.text;
    cursor = page.next;
    pages++;
  } while (cursor !== null);
  assert.equal(text, long);
  assert.ok(pages > 2);
  assert.equal(findForbiddenKeys(reading).length, 0);
  assert.ok(!JSON.stringify(reading).includes(dir));
});

test('an id resolves only against the change it was listed for, and unknown, foreign and malformed ids and continuations give null', async () => {
  const dir = project({ ...changeFiles('one', CORE), ...changeFiles('two', { 'proposal.md': 'two\n' }) });
  const root = await open(dir);
  const one = (await fileRoute.readChange(root, worktree('one')))!.reading.documents;
  const two = (await fileRoute.readChange(root, worktree('two')))!.reading.documents;
  const proposalOne = one.find(d => d.kind === 'proposal')!;
  const proposalTwo = two.find(d => d.kind === 'proposal')!;
  assert.notEqual(proposalOne.id, proposalTwo.id, 'the same file name in two changes has two ids');
  assert.equal((await fileRoute.readDocument(root, worktree('two'), proposalTwo.id, null))!.text, 'two\n');
  for (const id of [proposalOne.id.replace(/.$/, c => (c === 'A' ? 'B' : 'A')), 'd' + 'A'.repeat(22), 'tasks.md', '../x', '', 'proposal.md']) {
    assert.equal(await fileRoute.readDocument(root, worktree('two'), id, null), null, id);
  }
  assert.equal(await fileRoute.readDocument(root, worktree('two'), proposalOne.id, null), null, 'an id of another change');
  assert.equal(await fileRoute.readDocument(root, worktree('missing'), proposalOne.id, null), null);
  for (const cursor of ['x', '-1', 'p', 'p1e3', 'p9999999999', '0']) assert.equal(await fileRoute.readDocument(root, worktree('one'), proposalOne.id, cursor), null, cursor);
  const beyond = await fileRoute.readDocument(root, worktree('one'), proposalOne.id, 'p999999');
  assert.deepEqual([beyond!.text, beyond!.next], ['', null]);
  // A not-written task file is listed as such but has nothing to open.
  const bare = await open(project(changeFiles('x', { 'proposal.md': 'x\n' })));
  const notWritten = (await fileRoute.readChange(bare, worktree('x')))!.reading.documents.find(d => d.state === 'not-written')!;
  assert.equal(await fileRoute.readDocument(bare, worktree('x'), notWritten.id, null), null);
});

test('a page of a document that changed since the page before is not read, and an offset without a mark still is', async () => {
  const text = `${'line of text\n'.repeat(6000)}`, dir = project(changeFiles('one', { ...CORE, 'proposal.md': text })), root = await open(dir), id = (await fileRoute.readChange(root, worktree('one')))!.reading.documents[0]!.id;
  const first = (await fileRoute.readDocument(root, worktree('one'), id, null))!;
  assert.match(first.next!, /^p\d{1,9}~[0-9a-f]{8}$/);
  assert.equal((await fileRoute.readDocument(root, worktree('one'), id, first.next))!.text, text.slice(first.text.length, first.text.length * 2));
  writeFileSync(path.join(dir, 'openspec', 'changes', 'one', 'proposal.md'), `A new line.\n${text}`);
  assert.deepEqual(await fileRoute.readDocumentDetailed(root, worktree('one'), id, first.next), { state: 'not-read', reason: 'file-unreadable' });
  // The form of releases before the mark.
  assert.equal((await fileRoute.readDocument(root, worktree('one'), id, 'p12'))!.text.startsWith('line of text\n'), true);
});

test('hostile task, metadata and configuration files are read in time that grows with their length alone', async () => {
  const blanks = ' '.repeat(250_000);
  for (const [name, text] of Object.entries({
    blanks: `schema: a${blanks}b\n`, separator: `schema: a${blanks}\u2028#\n`, quote: `schema: "${'a'.repeat(250_000)}\n`, word: `schema: ${'a'.repeat(250_000)}!\n`, keys: 'a:\n'.repeat(80_000), marks: `# a${' #'.repeat(120_000)}x\n- [ ] a\n`,
    slashes: `- [ ] a\n${'\\\n'.repeat(120_000)}`, digits: `${'1'.repeat(250_000)}. [ ] a\n`, boxes: '- [ ] a\n'.repeat(30_000), fences: '```\n'.repeat(60_000),
  })) {
    const root = await open(project({ 'config.yaml': text, ...changeFiles('one', { ...CORE, '.openspec.yaml': text, 'tasks.md': text }) })), started = performance.now();
    assert.ok(await fileRoute.readChange(root, worktree('one')));
    const parsed = parseTaskFile(text, 'tasks.md');
    headingsAt(text, parsed.tasks.map(task => task.line));
    assert.ok(performance.now() - started < 3000, `${name}: ${Math.round(performance.now() - started)} ms`);
  }
});

test('no reply of the route carries an absolute path or a forbidden key', async () => {
  for (const set of ['basic', 'custom-schema', 'tasks-edge']) {
    const copy = fixture(set);
    try {
      const root = await open(copy.root);
      const listing = await fileRoute.listChanges(root, { archived: false, cursor: null });
      const replies: unknown[] = [listing];
      for (const c of listing.changes) replies.push(await fileRoute.readChange(root, c.identity));
      for (const reply of replies) {
        const text = JSON.stringify(reply);
        assert.deepEqual(findForbiddenKeys(reply), []);
        assert.ok(!text.includes(copy.root) && !text.includes(copy.realRoot), set);
        assert.doesNotMatch(text, /"(?:\/|[A-Za-z]:\\)[^"]*"/, 'no string value is an absolute path');
      }
    } finally { copy.remove(); }
  }
});

test('the route object is stateless and a second instance behaves the same', async t => {
  const copy = fixture('basic');
  try {
    // A continuation holds the second of its reading: both readings have to be of the same one.
    t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
    const root = await open(copy.root);
    const a = await fileRoute.listChanges(root, { archived: false, cursor: null });
    const b = await createFileRoute().listChanges(root, { archived: false, cursor: null });
    assert.deepEqual(a, b);
  } finally { copy.remove(); }
});

// ---------------------------------------------------------------------------------------------
// The task parser (pure)
// ---------------------------------------------------------------------------------------------

// Each case below was also run through a real command of a tested release; the expectations are its replies.
interface ParserCase { name: string; text: string; total: number; checked: number; rows: [string, boolean, number][] }
const PARSER_CASES: ParserCase[] = [
  { name: "nospace", text: "-[ ] a\n- [] b\n- [x]c\n- [ ]\td\n- [ ]   e   f  \n", total: 5, checked: 1, rows: [["a", false, 1], ["b", false, 2], ["c", true, 3], ["d", false, 4], ["e   f", false, 5]] },
  { name: "indent", text: "\t- [ ] tab\n    - [ ] four\n   - [ ] three\n  - [x] two\n     - [ ] five\n", total: 5, checked: 1, rows: [["tab", false, 1], ["four", false, 2], ["three", false, 3], ["two", true, 4], ["five", false, 5]] },
  { name: "crlf", text: "- [ ] one\r\n- [x] two\r\n  wrapped\r\n", total: 2, checked: 1, rows: [["one", false, 1], ["two wrapped", true, 2]] },
  { name: "wrap", text: "- [ ] a\n  b\nc lazy\n\n  d after blank\n- [ ] e\n## H\n  f\n", total: 2, checked: 0, rows: [["a b c lazy", false, 1], ["e", false, 6]] },
  { name: "wrap2", text: "- [ ] a\n  - plain nested\n  text\n- [ ] b\n> quote\n- [ ] c\n```\nfence\n- [ ] d\n```\n", total: 4, checked: 0, rows: [["a", false, 1], ["b", false, 4], ["c", false, 6], ["d", false, 9]] },
  { name: "nums", text: "1. [ ] a\n10. [x] b\n1) [ ] c\n1.[ ] d\na. [ ] e\n- [ ] [ ] f\n- [ ] **bold** `code` [link](x)\n", total: 6, checked: 1, rows: [["a", false, 1], ["b", true, 2], ["c", false, 3], ["d a. [ ] e", false, 4], ["[ ] f", false, 6], ["**bold** `code` [link](x)", false, 7]] },
  { name: "empties", text: "- [ ]\n- [x]\n- [ ]  \n- [ ] \n  later text\n- [x] \n", total: 5, checked: 2, rows: [["later text", false, 4]] },
  { name: "brackets", text: "- [X] up\n- [-] dash\n- [~] tilde\n- [ x] sp\n- [x ] sp2\n- [xx] two\n", total: 5, checked: 3, rows: [["up", true, 1], ["dash", false, 2], ["tilde", false, 3], ["sp", true, 4], ["sp2", true, 5]] },
  { name: "stops", text: "- [ ] a\n- plain\n- [ ] b\n* star\n- [ ] c\n+ plus\n- [ ] d\n1. num\n- [ ] e\n2) paren\n- [ ] f\n# head\n- [ ] g\n#nospace\n- [ ] h\n---\n- [ ] i\n***\n- [ ] j\n===\n", total: 10, checked: 0, rows: [["a", false, 1], ["b", false, 3], ["c", false, 5], ["d", false, 7], ["e", false, 9], ["f", false, 11], ["g #nospace", false, 13], ["h", false, 15], ["i", false, 17], ["j", false, 19]] },
  { name: "stops2", text: "- [ ] a\n> q\n- [ ] b\n|x|y|\n- [ ] c\n<div>\n- [ ] d\n    indented code\n- [ ] e\n~~~\n- [ ] f\n    four\n- [ ] g\n\ttab\n- [ ] h\n   three\n", total: 8, checked: 0, rows: [["a", false, 1], ["b |x|y|", false, 3], ["c <div>", false, 5], ["d indented code", false, 7], ["e", false, 9], ["f four", false, 11], ["g tab", false, 13], ["h three", false, 15]] },
  { name: "markers", text: "-[ ] a\n+[ ] b\n*[ ] c\n1.[ ] d\n1)[ ] e\n10.[ ] f\n-- [ ] g\n- - [ ] h\n[ ] i\n- [ ] j\n-\t[ ] k\n1a. [ ] l\n  \n", total: 8, checked: 0, rows: [["a", false, 1], ["b", false, 2], ["c", false, 3], ["d", false, 4], ["e", false, 5], ["f -- [ ] g", false, 6], ["j", false, 10], ["k 1a. [ ] l", false, 11]] },
  { name: "brk", text: "- [ab] a\n- [  ] b\n- [ - ] c\n- [!] d\n- [ x x] e\n- [\t] f\n- [x][y] g\n- [ X ] h\n- [  x  ] i\n- [xy] j\n- [x] k\n", total: 7, checked: 3, rows: [["b", false, 2], ["c", false, 3], ["d", false, 4], ["f", false, 6], ["h", true, 8], ["i", true, 9], ["k", true, 11]] },
  { name: "textform", text: "- [x]   spaced    inner   \n- [ ] a b\n- [ ] trailing  \n- [ ] tabs\there\n- [ ] 😀 emoji\n- [ ] a  \n  b  \n   c\n", total: 6, checked: 1, rows: [["spaced    inner", true, 1], ["a b", false, 2], ["trailing", false, 3], ["tabs\there", false, 4], ["😀 emoji", false, 5], ["a b c", false, 6]] },
  { name: "fenced", text: "```\n- [ ] in fence\n```\n- [ ] after\n~~~\n- [x] tilde fence\n~~~\n    - [ ] code-indent four\n", total: 4, checked: 1, rows: [["in fence", false, 2], ["after", false, 4], ["tilde fence", true, 6], ["code-indent four", false, 8]] },
  { name: "hard", text: "- [ ] a \\\n  b\n- [ ] c \\\\\n  d\n- [ ] e\\\\\\\n  f\n- [ ] \\\n  g\n", total: 4, checked: 0, rows: [["a b", false, 1], ["c \\\\ d", false, 3], ["e\\\\ f", false, 5], ["g", false, 7]] },
  { name: "links", text: "- [ ](x) link\n- [ ][y] ref\n- [x](z) t\n- [][y] none\n- [x][y] none2\n- [ x ](q) spaced\n- [ ] [a](b)\n", total: 3, checked: 0, rows: [["(x) link", false, 1], ["[y] ref", false, 2], ["[a](b)", false, 7]] },
  { name: "seps", text: "- [ ] a b\n- [ ] c\n- [ ] d\re\n", total: 3, checked: 0, rows: [["a", false, 1], ["c", false, 2], ["d", false, 3]] },
  { name: "bom", text: "﻿- [ ] bom\n- [ ] next\n", total: 2, checked: 0, rows: [["bom", false, 1], ["next", false, 2]] },
  { name: "deep", text: "1. [ ] a\n  2) [x] b\n\t* [ ] c\n   + [X] d\n123456789. [ ] nine\n1234567890. [ ] ten\n", total: 5, checked: 2, rows: [["a", false, 1], ["b", true, 2], ["c", false, 3], ["d", true, 4], ["nine 1234567890. [ ] ten", false, 5]] },
  { name: "mixed", text: "- [ ] a\n___\n- [ ] b\n * * *\n- [ ] c\n- - -\n- [ ] d\n--\n- [ ] e\ntext\n=\n- [ ] f\n<!-- c -->\n- [ ] g\n<?x\n- [ ] h\n<p>\n", total: 8, checked: 0, rows: [["a", false, 1], ["b", false, 3], ["c", false, 5], ["d", false, 7], ["e text", false, 9], ["f", false, 12], ["g", false, 14], ["h <p>", false, 16]] },
];

for (const c of PARSER_CASES) {
  test(`task parser, ${c.name}: rows, lines, checked marks and both counts`, () => {
    const parsed = parseTaskFile(c.text, 'tasks.md');
    assert.deepEqual(parsed.tasks.map(t => [t.text, t.checked, t.line]), c.rows);
    assert.deepEqual(parsed.tasks.map(t => t.number), c.rows.map((_, i) => i + 1));
    assert.equal(parsed.total, c.total);
    assert.equal(parsed.checked, c.checked);
    assert.equal(parsed.complete, true);
    assert.equal(parseTasks(c.text, 'tasks.md').tasks.length, c.rows.length);
  });
}

test('empty checkboxes count toward both counts but are neither listed nor numbered; counts are never the row count', () => {
  const parsed = parseTaskFile('- [ ]\n- [x]\n- [ ] real\n- [x] \n', 'tasks.md');
  assert.deepEqual([parsed.total, parsed.checked, parsed.tasks.length], [4, 2, 1]);
  assert.deepEqual(parsed.tasks.map(t => t.number), [1]);
  assert.equal(parseTaskItems('- [ ]\n').length, 1);
});

test('a task inserted before others keeps its own text and checked state; only numbers and lines move', () => {
  const before = parseTasks('## 1. A\n- [x] first\n- [ ] second\n- [x] third\n', 'tasks.md').tasks;
  const after = parseTasks('## 1. A\n- [x] first\n- [ ] inserted\n- [ ] second\n- [x] third\n', 'tasks.md').tasks;
  const key = (t: TaskRow): string => t.text;
  for (const old of before) {
    const now = after.find(t => key(t) === key(old))!;
    assert.equal(now.checked, old.checked, old.text);
    if (old.text === 'first') assert.equal(now.number, old.number);
    else { assert.equal(now.number, old.number + 1, old.text); assert.equal(now.line, old.line + 1); }
  }
  assert.deepEqual(after.map(t => t.number), [1, 2, 3, 4]);
});

test('numbers continue from the first number given, and the number of tasks of a change is bounded', () => {
  const text = Array.from({ length: OPENSPEC_LIMITS.tasksPerChange + 50 }, (_, i) => `- [ ] task ${i}`).join('\n');
  const all = parseTaskFile(text, 'tasks.md');
  assert.equal(all.tasks.length, OPENSPEC_LIMITS.tasksPerChange);
  assert.equal(all.complete, false);
  assert.equal(all.total, OPENSPEC_LIMITS.tasksPerChange + 50, 'the counts stay exact past the list bound');
  const later = parseTaskFile('- [ ] a\n- [ ] b\n- [ ] c\n', 'tasks/two.md', OPENSPEC_LIMITS.tasksPerChange - 1);
  assert.deepEqual(later.tasks.map(t => t.number), [OPENSPEC_LIMITS.tasksPerChange - 1, OPENSPEC_LIMITS.tasksPerChange]);
  assert.equal(later.complete, false);
  assert.deepEqual(later.tasks.map(t => t.file), ['tasks/two.md', 'tasks/two.md']);
  assert.throws(() => parseTaskFile('', 'tasks.md', 0), RangeError);
  assert.equal(parseTaskFile('- [ ] a\n', 'tasks.md', OPENSPEC_LIMITS.tasksPerChange + 5).tasks.length, 0);
});

test('task text is capped and marked as shortened', () => {
  const long = 'x'.repeat(TEXT_CAPS.taskText + 50);
  const [row] = parseTasks(`- [ ] ${long}\n- [ ] short\n`, 'tasks.md').tasks;
  assert.equal(row!.text.length, TEXT_CAPS.taskText);
  assert.equal(row!.textTruncated, true);
  assert.ok(row!.text.endsWith('…'));
  assert.equal(parseTasks('- [ ] short\n', 'tasks.md').tasks[0]!.textTruncated, false);
});

test('a backslash at the end of a line is a hard break that is dropped when the next line is joined; an even run is kept', () => {
  assert.deepEqual(parseTasks('- [ ] a \\\n  b\n- [ ] c \\\\\n  d\n', 'tasks.md').tasks.map(t => t.text), ['a b', 'c \\\\ d']);
});

test('a link or reference is not a checkbox, but a blank bracket before a link is', () => {
  const rows = parseTasks('- [ ](x) link\n- [x](z) t\n- [x][y] no\n- [][y] no\n- [ ] [a](b)\n', 'tasks.md').tasks;
  assert.deepEqual(rows.map(t => [t.text, t.checked]), [['(x) link', false], ['[a](b)', false]]);
});

test('the text of a task stops at a carriage return or a line separator, and white space is collapsed only at the ends', () => {
  assert.deepEqual(parseTasks('- [ ] a b\n- [ ]   inner   gap  \n', 'tasks.md').tasks.map(t => t.text), ['a', 'inner   gap']);
});

test('a task file with a very large number of continuation lines is parsed in linear time, with the same text', () => {
  const started = Date.now();
  const long = `- [ ] head\n${'word \\\n'.repeat(30_000)}tail\n`;
  const [one] = parseTaskItems(long);
  assert.equal(one!.text, `head ${'word '.repeat(29_999)}word tail`);
  const many = Array.from({ length: 6000 }, (_, i) => `- [ ] task ${i}\n  second\n  third\n`).join('');
  const parsed = parseTaskFile(many, 'tasks.md');
  assert.equal(parsed.total, 6000);
  assert.equal(parseTaskItems(many)[5999]!.text, 'task 5999 second third');
  assert.ok(Buffer.byteLength(long) + Buffer.byteLength(many) > 200_000);
  assert.ok(Date.now() - started < 1000, `took ${Date.now() - started} ms`);
});

test('a name of the longest accepted width ends a page and its continuation is accepted by the route that made it', async () => {
  // Windows accepts 255 UTF-16 units, which a Linux folder cannot hold, so the listing is given by a stand-in for the root.
  const wide = `2026-01-01-${'\u754c'.repeat(200)}`;
  const names = [...Array.from({ length: OPENSPEC_LIMITS.archivedChangesPerPage - 1 }, (_, i) => `2027-01-01-a${String(i).padStart(2, '0')}`), wide, '2025-01-01-z'];
  const real = await open(project({ 'config.yaml': 'schema: spec-driven\n' }));
  const stand: ConfinedRoot = Object.create(real, {
    list: {
      value: async (relative: string) => relative === 'changes/archive'
        ? { state: 'listed', entries: names.map(name => ({ name, kind: 'directory' })), complete: true }
        : { state: 'listed', entries: [{ name: 'proposal.md', kind: 'file' }], complete: true },
    },
    read: { value: async () => ({ state: 'missing' }) },
    walk: { value: async () => ({ files: [], skipped: [], complete: true }) },
  });
  const first = await fileRoute.listChanges(stand, { archived: true, cursor: null });
  assert.equal(first.changes.length, OPENSPEC_LIMITS.archivedChangesPerPage);
  assert.equal(first.changes.at(-1)!.identity.archive, wide);
  assert.ok(first.next !== null && first.next.length > 513);
  assert.equal(isListCursor(first.next), true);
  const second = await fileRoute.listChanges(stand, { archived: true, cursor: first.next });
  assert.deepEqual(second.changes.map(c => c.identity.archive), ['2025-01-01-z']);
  assert.equal(second.next, null);
  // The widest name that can be accepted fits too, and a longer cursor does not.
  const widest = '\u754c'.repeat(OPENSPEC_LIMITS.entryNameChars);
  assert.equal(isListCursor(`c:99999999999~9999999999~${Buffer.from(widest, 'utf8').toString('base64url')}`), true);
  assert.equal(`c:99999999999~9999999999~${Buffer.from(widest, 'utf8').toString('base64url')}`.length, LIST_CURSOR_MAX);
  assert.equal(isListCursor(`c:1~1~${Buffer.from(`${widest}\u754c`, 'utf8').toString('base64url')}`), false);
});

test('a very long line of blanks or brackets is scanned in linear time', () => {
  const started = Date.now();
  for (const line of [`- [${' '.repeat(200_000)}x`, `- [${' '.repeat(200_000)}`, `${' '.repeat(200_000)}-`, `- [x]${' '.repeat(200_000)}`, `-${'-'.repeat(200_000)}x`, `${'- '.repeat(100_000)}x`]) {
    parseTaskItems(`- [ ] a\n${line}\n${line}\n`);
    headingsAt(`${line}\n`, [1]);
  }
  assert.ok(Date.now() - started < 5000, `took ${Date.now() - started} ms`);
});

test('headings: the nearest heading above each task, with levels, closing marks, fences and indented code', () => {
  const text = [
    '# Top #', '', '- [ ] under top', '## 1. Wrapped and   nested ##', '- [x] under one', '```sh', '# a comment in code', '- [ ] in fence', '```', '- [ ] after fence',
    '    ## indented code', '- [ ] still one', '   ### Three spaces', '- [ ] under three', '', '####### seven', '- [ ] still three', '', '#nospace', '- [ ] still three again', '##', '- [ ] empty heading ignored',
    '~~~', '## tilde', '~~~', '- [ ] after tilde', '## Closing sequence \\#', '- [ ] last',
  ].join('\n');
  const rows = parseTasks(text, 'tasks.md').tasks;
  assert.deepEqual(rows.map(t => [t.text, t.heading]), [
    ['under top', 'Top'], ['under one', '1. Wrapped and nested'], ['in fence', '1. Wrapped and nested'], ['after fence', '1. Wrapped and nested'], ['still one', '1. Wrapped and nested'],
    ['under three', 'Three spaces'], ['still three', 'Three spaces'], ['still three again', 'Three spaces'], ['empty heading ignored', 'Three spaces'],
    ['after tilde', 'Three spaces'], ['last', 'Closing sequence \\#'],
  ]);
  assert.equal(rows.find(t => t.text === 'in fence')!.checked, false, 'a task inside a fence is still a task');
});

test('headingsAt answers null before any heading, for lines outside the text, and for every requested line', () => {
  const text = 'preface\r\n# One\r\ntext\r\n## Two\r\n';
  assert.deepEqual(headingsAt(text, [1, 2, 3, 4, 5, 99, 0, -1, 1.5]), [null, null, 'One', 'One', 'Two', null, null, null, null]);
  assert.deepEqual(headingsAt('', [1]), [null]);
  assert.deepEqual(headingsAt(text, []), []);
});

test('heading text is cleaned of control and direction characters and capped', () => {
  const [row] = parseTasks(`# Evil‮ name\u0007 ${'y'.repeat(400)}\n- [ ] a\n`, 'tasks.md').tasks;
  assert.ok(row!.heading!.length <= TEXT_CAPS.heading);
  assert.doesNotMatch(row!.heading!, /[‮\u0007]/);
  assert.ok(row!.heading!.startsWith('Evil name '));
});

test('rows hold change-relative file names and nothing absolute', () => {
  const [row] = parseTasks('- [ ] a\n', 'tasks/01-core.md').tasks;
  assert.equal(row!.file, 'tasks/01-core.md');
});

// ---------------------------------------------------------------------------------------------
// Names that differ only by case, a change that is gone, a read that races, the schemas folder
// ---------------------------------------------------------------------------------------------

const without = (files: Record<string, string>, name: string): Record<string, string> => Object.fromEntries(Object.entries(files).filter(([k]) => k !== name && !k.startsWith(`${name}/`)));

test('a name that differs only by case from a default name is neither present nor absent: the artifacts and stage are unknown', async () => {
  const variants: [string, Record<string, string>, string, Record<string, string>][] = [
    ['proposal', { ...without(CORE, 'proposal.md'), 'Proposal.md': 'x\n' }, 'changes/x/Proposal.md', {}],
    ['design', { ...without(CORE, 'design.md'), 'DESIGN.md': 'x\n' }, 'changes/x/DESIGN.md', {}],
    ['tasks', { ...without(CORE, 'tasks.md'), 'Tasks.md': '- [x] a\n' }, 'changes/x/Tasks.md', {}],
    ['specs', { ...without(CORE, 'specs'), 'Specs/export/spec.md': 'x\n' }, 'changes/x/Specs', {}],
    ['metadata', { ...CORE, '.OpenSpec.yaml': 'schema: spec-driven\n' }, 'changes/x/.OpenSpec.yaml', {}],
    ['configuration', CORE, 'Config.yaml', { 'Config.yaml': 'schema: spec-driven\n' }],
    ['schema override folder', CORE, 'schemas', { 'schemas/Spec-Driven/schema.yaml': 'name: spec-driven\n' }],
  ];
  for (const [label, files, file, outside] of variants) {
    const dir = project({ ...changeFiles('x', files), ...outside });
    const { reading, completeness } = await readOf(dir, 'x');
    assert.deepEqual(reading.gaps, [{ reason: 'schema-unresolved', file }], label);
    assert.deepEqual(completeness, { complete: false, reasons: ['schema-unresolved'] }, label);
    assert.equal(reading.stage, 'unknown', label);
    assert.equal(reading.artifacts, null, label);
    assert.equal(reading.artifactCounts, null, label);
    if (label === 'tasks') {
      assert.deepEqual(reading.taskCounts, { tracking: 'unknown', checked: 0, total: null, exact: false });
      assert.deepEqual(reading.taskFiles, []);
      assert.deepEqual(reading.tasks, []);
    }
    const listing = await fileRoute.listChanges(await open(dir), { archived: false, cursor: null });
    assert.equal(listing.changes[0]!.stage, 'unknown', label);
  }
  // The exact names still read as before when no variant is around.
  assert.equal((await readOf(project(changeFiles('x', CORE)), 'x')).reading.stage, 'in-progress');
});

test('a change that is listed but cannot be read is reported, not dropped without a word', { skip: process.platform === 'win32' ? 'a backslash is not a name on Windows' : false }, async () => {
  const dir = project({ ...changeFiles('good', CORE), ...changeFiles('bad\\name', { 'proposal.md': 'x\n' }) });
  const listing = await fileRoute.listChanges(await open(dir), { archived: false, cursor: null });
  assert.deepEqual(listing.changes.map(c => c.identity.name), ['good']);
  assert.equal(listing.completeness.complete, false);
  assert.ok(listing.completeness.reasons.includes('path-refused'), JSON.stringify(listing.completeness));
});

test('a task file that is listed and then gone is not read: the counts are a lower bound and nothing says not written', async () => {
  const dir = project(changeFiles('x', CORE));
  const real = await open(dir);
  const raced: ConfinedRoot = Object.create(real, {
    read: { value: async (relative: string, limit?: number) => (relative === 'changes/x/tasks.md' ? { state: 'missing' } : real.read(relative, limit)) },
  });
  const { reading, completeness } = (await fileRoute.readChange(raced, worktree('x')))!;
  assert.deepEqual(reading.taskCounts, { tracking: 'tracked', checked: 0, total: null, exact: false });
  assert.deepEqual(reading.taskFiles, [{ file: 'tasks.md', state: 'not-read', reason: 'file-unreadable' }]);
  assert.equal(reading.documents.find(d => d.kind === 'tasks')!.state, 'not-read');
  assert.deepEqual(reading.gaps, [{ reason: 'file-unreadable', file: 'changes/x/tasks.md' }]);
  assert.deepEqual(completeness, { complete: false, reasons: ['file-unreadable'] });
  assert.equal(reading.stage, 'unknown');
});

test('a linked schemas folder leaves the schema unresolved', { skip: linksOk ? false : 'this process cannot create links' }, async () => {
  const dir = project(changeFiles('x', CORE));
  const elsewhere = path.join(dir, 'elsewhere');
  mkdirSync(elsewhere, { recursive: true });
  symlinkSync(elsewhere, path.join(dir, 'openspec', 'schemas'));
  const { reading } = await readOf(dir, 'x');
  assert.deepEqual(reading.gaps, [{ reason: 'file-linked', file: 'schemas' }]);
  assert.equal(reading.stage, 'unknown');
  assert.equal(reading.artifacts, null);
});

test('a schemas folder listed only in part leaves the schema unresolved', async () => {
  const dir = project(changeFiles('x', CORE));
  const schemas = path.join(dir, 'openspec', 'schemas');
  mkdirSync(schemas, { recursive: true });
  for (let i = 0; i < OPENSPEC_LIMITS.walkEntries + 5; i++) writeFileSync(path.join(schemas, `f${String(i).padStart(4, '0')}.txt`), '');
  const { reading, completeness } = await readOf(dir, 'x');
  assert.deepEqual(reading.gaps, [{ reason: 'bound-reached', file: 'schemas' }]);
  assert.deepEqual(completeness, { complete: false, reasons: ['bound-reached'] });
  assert.equal(reading.stage, 'unknown');
  assert.equal(reading.artifacts, null);
});

test('a document that the listing already shows as not read gives its reason when opened', async () => {
  const dir = project(changeFiles('x', { ...CORE, 'tasks.md': `- [ ] a\n# ${'x'.repeat(300 * 1024)}\n` }));
  const root = await open(dir);
  const { reading } = (await fileRoute.readChange(root, worktree('x')))!;
  const tasks = reading.documents.find(d => d.kind === 'tasks')!;
  assert.equal(tasks.state, 'not-read');
  assert.equal(tasks.reason, 'file-oversized');
  assert.deepEqual(await fileRoute.readDocumentDetailed(root, worktree('x'), tasks.id, null), { state: 'not-read', reason: 'file-oversized' });
  assert.equal(await fileRoute.readDocument(root, worktree('x'), tasks.id, null), null);
});

test('an archived change with the default schema and an unread task file stays Archived, with the counts a lower bound', async () => {
  const dir = project(changeFiles('archive/2026-01-01-x', { ...CORE, 'tasks.md': `- [ ] a\n# ${'x'.repeat(300 * 1024)}\n` }));
  const { reading, completeness } = await readOf(dir, 'x', '2026-01-01-x');
  assert.equal(reading.stage, 'archived');
  assert.deepEqual(reading.taskCounts, { tracking: 'tracked', checked: 0, total: null, exact: false });
  assert.deepEqual(reading.taskFiles, [{ file: 'tasks.md', state: 'not-read', reason: 'file-oversized' }]);
  assert.deepEqual(reading.gaps, [{ reason: 'file-oversized', file: 'changes/archive/2026-01-01-x/tasks.md' }]);
  assert.deepEqual(completeness, { complete: false, reasons: ['file-oversized'] });
});

test('many spec files never push the design and task entries off the list', async () => {
  const specs = Object.fromEntries(Array.from({ length: OPENSPEC_LIMITS.filesPerChange + 20 }, (_, i) => [`specs/s${String(i).padStart(3, '0')}/spec.md`, 'x\n']));
  const dir = project(changeFiles('x', { ...without(CORE, 'specs'), ...specs }));
  const { reading, completeness } = await readOf(dir, 'x');
  assert.equal(reading.documents.length, OPENSPEC_LIMITS.filesPerChange);
  assert.deepEqual(reading.documents.map(d => d.kind).filter(k => k !== 'spec'), ['proposal', 'design', 'tasks']);
  assert.equal(reading.documents.at(-1)!.kind, 'tasks');
  assert.deepEqual(completeness, { complete: false, reasons: ['bound-reached'] });
});
