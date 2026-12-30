// The rules `openspec validate --specs --strict` puts on the requirements of a main spec, checked
// without the program: it is no dependency of this repository.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const ROOT = new URL('../../openspec/specs/', import.meta.url);
const MAX_TEXT = 500;

/** Every problem of one spec. A requirement's text runs from its title to its first scenario, blank lines dropped. */
function specProblems(name: string, source: string): string[] {
  const problems: string[] = [];
  const requirements = source.replaceAll('\r\n', '\n').split(/^### Requirement: /m).slice(1);
  if (!requirements.length) problems.push(`${name}: no requirement`);
  const seen = new Set<string>();
  for (const block of requirements) {
    const [first = '', ...lines] = block.split('\n');
    const title = first.trim();
    const end = lines.findIndex(line => /^#{1,4} /.test(line));
    const text = lines.slice(0, end < 0 ? undefined : end).filter(line => line.trim()).join('\n').trim();
    if (seen.has(title)) problems.push(`${name}: "${title}" stands twice`);
    seen.add(title);
    if (text.length > MAX_TEXT) problems.push(`${name}: "${title}" has ${text.length} characters before its first scenario; split it so that none has more than ${MAX_TEXT}`);
    if (!/\b(?:SHALL|MUST)\b/.test(text)) problems.push(`${name}: "${title}" has no SHALL or MUST`);
    if (!lines.some(line => line.startsWith('#### Scenario: '))) problems.push(`${name}: "${title}" has no scenario`);
  }
  return problems;
}

test('every main spec requirement states a rule of at most 500 characters, once, with a scenario', () => {
  const names = readdirSync(ROOT, { withFileTypes: true }).filter(entry => entry.isDirectory()).map(entry => entry.name).sort();
  assert.ok(names.length > 0);
  assert.deepEqual(names.flatMap(name => specProblems(name, readFileSync(new URL(`${name}/spec.md`, ROOT), 'utf8'))), []);
});

test('the check reports all problems of a spec at once', () => {
  const scenario = '\n#### Scenario: Used\n- **WHEN** it is used\n- **THEN** it SHALL work\n';
  const rule = (length: number) => 'It SHALL work. '.padEnd(length, 'x');
  const spec = (...requirements: string[]) => `# x\n\n## Requirements\n\n${requirements.map(text => `### Requirement: ${text}`).join('\n')}`;
  assert.deepEqual(specProblems('x', spec(`Longest\n\n${rule(500)}\n${scenario}`)), []);
  // Blank lines between paragraphs do not count, one line break does.
  assert.deepEqual(specProblems('x', spec(`Paragraphs\n\n${rule(250)}\n\n${rule(249)}\n${scenario}`)), []);
  assert.deepEqual(specProblems('x', spec(`Paragraphs\n\n${rule(250)}\n\n${rule(249)}\n${scenario}`).replaceAll('\n', '\r\n')), []);
  const problems = specProblems('x', spec(`Long\n\n${rule(501)}\n${scenario}`, `Weak\n\nIt works.\n${scenario}`,
    `Bare\n\n${rule(20)}\n`, `Weak\n\n${rule(20)}\n${scenario}`));
  assert.equal(problems.length, 4, problems.join('\n'));
  assert.match(problems[0], /^x: "Long" has 501 characters/);
  assert.deepEqual(problems.slice(1), ['x: "Weak" has no SHALL or MUST', 'x: "Bare" has no scenario', 'x: "Weak" stands twice']);
  assert.deepEqual(specProblems('x', '# x\n'), ['x: no requirement']);
});
