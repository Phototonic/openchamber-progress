import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { productionFixture } from '../fixtures/production.ts';

const rule = JSON.parse(readFileSync('package.json', 'utf8')).openchamber.contributes.tools[0] as { subtitle: string; card: { label: string; title: string; open: { item: string } } };
const card = rule.card;
/** The host's rule: a template with no value at all is missing; a card needs its label or its title before Open shows. */
const fill = (template: string, output: Record<string, unknown>) => {
  let found = false;
  const text = template.replace(/\{output\.(\w+)\}/g, (_, name: string) => {
    const value = output[name];
    if (value === undefined || value === null || typeof value === 'object' || value === '') return '';
    found = true; return String(value);
  });
  return found ? text : null;
};
const drawn = (output: object) => {
  const values = output as Record<string, unknown>, label = fill(card.label, values), title = fill(card.title, values);
  return label === null && title === null ? null : { label, title, open: fill(card.open.item, values) };
};
/** The host's rule for the row itself: missing values are empty, and an empty line is not drawn. */
const subtitle = (output: object) => rule.subtitle.replace(/\{output\.(\w+)\}/g, (_, name: string) => String((output as Record<string, unknown>)[name] ?? '')).trim();
const task = (id: string, status = 'pending') => ({ id, title: id, kind: 'task', status });

test('a saved report returns the plan title and count its card shows, fixed for a repeated call', () => {
  const f = productionFixture();
  try {
    const { store: s, actor: a } = f;
    const change = { op: 'change', plan: 'notes', oid: 'c1', rev: 1, changes: [{ id: 'b', status: 'done' }] };
    s.apply({ op: 'start', plan: 'notes', oid: 's', rev: 0, title: 'Release notes', items: [task('a', 'done'), task('b'), task('c', 'skipped')] }, a);
    const first = s.apply(change, a);
    assert.deepEqual(first, { plan: 'notes', rev: 2, structuralRev: 1, changed: ['b'], title: 'Release notes', done: '2/2' });
    assert.deepEqual(drawn(first), { label: '2/2 done', title: 'Release notes', open: 'notes 2' });
    assert.equal(subtitle(first), 'Release notes 2/2', 'the closed row names the plan too');
    s.apply({ op: 'revise', plan: 'notes', oid: 'r', rev: 2, title: 'Renamed', items: [task('a'), task('b')] }, a);
    assert.deepEqual(s.apply(change, a), first, 'a later rename or count never rewrites an earlier answer');
  } finally { f.cleanup(); }
});

test('a report saved before the card existed replays as it was, without a card', () => {
  const f = productionFixture();
  try {
    const { store: s, actor: a } = f;
    const start = { op: 'start', plan: 'old', oid: 's', rev: 0, title: 'Old', items: [task('a')] };
    s.apply(start, a);
    const old = { plan: 'old', rev: 1, structuralRev: 1 };
    s.db.prepare('UPDATE receipts SET receipt=? WHERE plan=?').run(JSON.stringify(old), 'old');
    assert.deepEqual(s.apply(start, a), old);
    assert.equal(drawn(old), null);
  } finally { f.cleanup(); }
});

test('the title is one short line and never half a character; a plan without tasks has no count', () => {
  const f = productionFixture();
  try {
    const { store: s, actor: a } = f;
    const title = (plan: string, value: string, items = [task('a')]) => s.apply({ op: 'start', plan, oid: plan, rev: 0, title: value, items }, a);
    assert.equal(title('lines', ' Two\n\tlines ').title, 'Two lines');
    const long = title('long', `${'x'.repeat(78)}🌱 and more`).title!;
    assert.equal(long, `${'x'.repeat(78)}…`);
    assert.doesNotMatch(long, /[\ud800-\udfff]/u);
    const empty = title('empty', 'Only a group', [{ id: 'g', title: 'g', kind: 'group', status: 'pending' }]);
    assert.equal('done' in empty, false);
    assert.deepEqual(drawn(empty), { label: null, title: 'Only a group', open: 'empty 1' });
  } finally { f.cleanup(); }
});

test('answers that are not a saved report draw no card, so no Open button without a plan', () => {
  const f = productionFixture();
  try {
    const { store: s, actor: a } = f;
    const staged = s.apply({ op: 'stage', plan: 'big', oid: 'g', rev: 0, upload: 'u', chunk: 0, items: [task('a')] }, a);
    assert.deepEqual(staged, { plan: 'big', rev: 0, structuralRev: 0, staged: 0 });
    s.apply({ op: 'commit', plan: 'big', oid: 'k', rev: 0, upload: 'u', chunks: 1, title: 'Big' }, a);
    const page = s.detail(a.sourceId, 'big', 0);
    const read = { plan: 'big', rev: 1, structuralRev: 1, lifecycle: 'active', counts: page.plan.counts, documentState: 'unbound', detailPageSize: 20 };
    const handoff = { runId: 'run', outcome: 'done', taskReceipt: { plan: 'big', rev: 2, structuralRev: 1, changed: ['a'] } };
    for (const output of [staged, read, page, handoff, { plan: 'big', rev: 1, delegation: { state: 'pending' } }, { error: 'conflict', rev: 1 }, { error: 'invalid', hint: 'text' }])
      {
      assert.equal(drawn(output), null, JSON.stringify(output).slice(0, 80));
      assert.equal(subtitle(output), '', 'the closed row is as before');
    }
    assert.equal(Array.isArray((page as unknown as { items: unknown }).items), false, 'a paged read is not drawn as a list of cards');
  } finally { f.cleanup(); }
});
