import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { isMarkdownDocument, parseDocumentMarkdown, webDocumentUrl, withoutMarkup } from '../../ui/shared/document-markdown.ts';
import { buildIndex, domOffsets, findOffsets, foldText, type Segment, type TextIndex } from '../../ui/shared/document-find.ts';

test('only the final Markdown suffix selects formatted document reading', () => {
  for (const path of ['/fixture/plan.md', 'C:\\fixture\\plan.MD']) assert.equal(isMarkdownDocument(path), true);
  for (const path of [undefined, '/fixture/.md/plan', '/fixture/plan.md.txt', '/fixture/plan']) assert.equal(isMarkdownDocument(path), false);
});

test('a link reference used many times stays a link to the end of a long document', () => {
  const uses = 3_000;
  const text = `[guide]: https://document.invalid/${'x'.repeat(100)}\n\n${'[the guide][guide] '.repeat(uses)}\n`;
  const inline = parseDocumentMarkdown(text)!.flatMap(token => token.children ?? []);
  assert.equal(inline.filter(token => token.type === 'link_open').length, uses);
  assert.ok(!inline.some(token => token.type === 'text' && token.content.includes('[')));
});

test('block and inline tokens share a fresh budget for each document', () => {
  const headings = '# Task\n\n'.repeat(9_000);
  const inline = '**Ready** '.repeat(6_000);
  assert.ok(parseDocumentMarkdown(headings));
  assert.ok(parseDocumentMarkdown(inline));
  assert.equal(parseDocumentMarkdown(headings + inline), null);
  assert.equal(parseDocumentMarkdown('# Next document')?.[0].tag, 'h1');
});

test('a near-limit real guide still parses as formatted Markdown', () => {
  const bytes = readFileSync(new URL('../../docs/contracts.md', import.meta.url)).subarray(0, 256 * 1024);
  assert.ok(bytes.length >= 200 * 1024);
  const text = new TextDecoder().decode(bytes, { stream: true });
  const tokens = parseDocumentMarkdown(text);
  assert.ok(tokens);
  assert.equal(tokens[0].type, 'heading_open');
  assert.ok(tokens.some(token => token.type === 'list_item_open'));
});

test('only explicit absolute web destinations are normalized for navigation', () => {
  assert.equal(webDocumentUrl('HTTP://example.invalid'), 'http://example.invalid/');
  assert.equal(webDocumentUrl('https://example.invalid/notes#next'), 'https://example.invalid/notes#next');
  for (const url of ['/notes', 'notes.md', '#next', '//example.invalid', 'https:notes', 'https:///notes', 'https://', 'https://[notes]', 'mailto:notes@example.invalid', 'file:///fixture/notes.md']) {
    assert.equal(webDocumentUrl(url), null, url);
  }
});

test('web destinations work in browsers without URL.parse', () => {
  const descriptor = Object.getOwnPropertyDescriptor(URL, 'parse');
  Reflect.deleteProperty(URL, 'parse');
  try {
    assert.equal(webDocumentUrl('https://example.invalid/notes'), 'https://example.invalid/notes');
    assert.equal(webDocumentUrl('https://[invalid'), null);
  } finally {
    if (descriptor) Object.defineProperty(URL, 'parse', descriptor);
  }
});

test('web destinations reject oversized and userinfo URLs', () => {
  const prefix = 'https://example.invalid/';
  const atLimit = prefix + 'x'.repeat(2048 - prefix.length);
  assert.equal(webDocumentUrl(atLimit), atLimit);
  assert.equal(webDocumentUrl(atLimit + 'x'), null);
  assert.equal(webDocumentUrl('https://example.invalid@other.invalid/'), null);
  assert.equal(webDocumentUrl('https://:pass@other.invalid/'), null);
});

test('document Find matches literal text case-insensitively without overlap or regex', () => {
  assert.deepEqual(findOffsets(foldText('Review the DRAFT. review the draft'), foldText('review the draft')), [0, 18]);
  assert.deepEqual(findOffsets('aaaa', 'aa'), [0, 2]);
  assert.deepEqual(findOffsets('- [x] a.*b', '[x]'), [2]);
  assert.deepEqual(findOffsets('abc', '.*'), []);
  assert.deepEqual(findOffsets('abc', ''), []);
  // Folding keeps every offset, including characters whose lower case is longer.
  for (const text of ['İstanbul ÇAY', 'ΣΊΣΥΦΟΣ', 'a😀B']) assert.equal(foldText(text).length, text.length);
  assert.deepEqual(findOffsets(foldText('İx İX'), foldText('x')), [1, 4]);
});

const prose = (text: string, block: unknown = 1, broken = false): Segment => ({ text, prose: true, block, broken });
const matches = (index: TextIndex, query: string) => {
  const q = foldText(query);
  return findOffsets(index.text, q).map(at => domOffsets(index, at, at + q.length));
};

test('document Find searches prose with its displayed, collapsed whitespace and maps back to DOM offsets', () => {
  // `Review  the draft` shows as "Review the draft".
  let index = buildIndex([prose('Review  the draft')]);
  assert.equal(index.text, 'review the draft');
  assert.deepEqual(matches(index, 'review the draft'), [[0, 0, 0, 17]]);
  assert.deepEqual(matches(index, 'the draft'), [[0, 8, 0, 17]]);
  // Whitespace split across inline elements, a soft break and indentation.
  index = buildIndex([prose('Review '), prose(' the'), prose('\n   draft  ')]);
  assert.equal(index.text, 'review the draft');
  assert.deepEqual(matches(index, 'the draft'), [[1, 1, 2, 9]]);
  // A no-break space is shown as a space but never collapsed away.
  assert.equal(buildIndex([prose('a  b')]).text, 'a  b');
  // Leading and trailing block whitespace is not shown; separate blocks never join.
  assert.equal(buildIndex([prose('  one  ', 1), prose('two', 2)]).text, 'one\ntwo');
  // Code blocks and literal captures keep their whitespace exactly.
  index = buildIndex([{ text: 'a  b\n\tc', prose: false, block: 1, broken: false }]);
  assert.equal(index.text, 'a  b\n\tc');
  assert.deepEqual(matches(index, 'a  b'), [[0, 0, 0, 4]]);
  assert.deepEqual(matches(index, 'a b'), []);
});

test('document Find folds case per character, independent of neighbouring letters and formatting', () => {
  // Greek final sigma: toLowerCase picks σ or ς from the surrounding letters.
  for (const [text, query] of [['ΟΣΑ', 'ΟΣ'], ['ΟΣΑ', 'οσα'], ['ΟΔΟΣ', 'οδοσ'], ['οδος', 'ΟΔΟΣ']]) {
    assert.equal(findOffsets(foldText(text!), foldText(query!)).length, 1, `${query} in ${text}`);
  }
  // **ΟΣ**Α και ΟΣΑ: the first match is split across an emphasis boundary.
  const index = buildIndex([prose('ΟΣ'), prose('Α και ΟΣΑ')]);
  assert.deepEqual(matches(index, 'οσα'), [[0, 0, 1, 1], [1, 6, 1, 9]]);
  assert.deepEqual(matches(index, 'ΟΣ'), [[0, 0, 0, 2], [1, 6, 1, 8]]);
  // A length-changing lower case (İ → i̇) folds to one character, keeping offsets.
  assert.deepEqual(findOffsets(foldText('İstanbul'), foldText('istanbul')), [0]);
});

test('an unchanged document is parsed once across repaints, and only a few texts are kept', () => {
  const first = parseDocumentMarkdown('# Same');
  assert.equal(parseDocumentMarkdown('# Same'), first);
  for (const n of [1, 2, 3]) parseDocumentMarkdown(`# Other ${n}`);
  assert.notEqual(parseDocumentMarkdown('# Same'), first);
  assert.deepEqual(parseDocumentMarkdown('# Same')?.map(t => t.type), first?.map(t => t.type));
});

test('the words of a planning file go without its header block and the tags around its parts', () => {
  const file = ['---', 'wave: 1', 'depends_on: []', '---', '<objective>', 'Scaffold the app', '</objective>', '', '<task type="auto">', '  <name>Task 1: Start</name>', '  <action>Use `<name>` here', 'and give <count> items</action>', '</task>', '', 'Run `add <file>`', 'and <file>', '```html', '<objective>', '```', ''].join('\n');
  assert.equal(withoutMarkup(file), ['', 'Scaffold the app', '', '', '', '\nTask 1: Start\n', '\nUse `<name>` here', 'and give <count> items\n', '', '', 'Run `add <file>`', 'and <file>', '```html', '<objective>', '```', ''].join('\n'));
  assert.equal(withoutMarkup('<tasks>\n<task><name>Write the form</name></task>\n<task><name>Check it</name></task>\n</tasks>'), '\n\nWrite the form\n\n\nCheck it\n\n');
  // A rule at the top is not a header block, and a file without either is untouched.
  for (const same of ['---\nWords\n---\nMore', '# Title\n\n- a < b\n- <T> and <br>\n', '---\nname: open']) assert.equal(withoutMarkup(same), same);
  assert.equal(withoutMarkup('---\r\nstatus: complete\r\n---\r\n# Done\r\n'), '# Done\r\n');
  assert.equal(withoutMarkup('---\nphase: 01-setup\nrequires: []\n# What it needs\n"tech stack":\n  added: [vite]\nfiles:\n- a.ts\n-  b.ts\ntags: [\n  a,\n]\n\nnote: |\n  Some words\n---\n# Done\n'), '# Done\n');
  // Two rules around somebody's words are no header, whatever one of the lines looks like.
  for (const same of ['---\n\n# Proposal\n\nWarning: this drops the users table.\n\n## Why\nBecause.\n\n---\n\n## What\nrest\n', '---\n# Overview\n\nSee https://x.invalid\nGoal: ship\n\n---\n', '---\nWarning: this drops the table.\nIt cannot be undone.\n---\nMore'])
    assert.equal(withoutMarkup(same), same);
  const long = '---\n' + 'a: b\n'.repeat(50_000), before = performance.now();
  assert.equal(withoutMarkup(long), long); assert.ok(performance.now() - before < 1000);
});

test('a tag in the words of a line keeps both halves, and its line the indentation', () => {
  for (const same of ['Press the key called <kbd>Enter</kbd>', '- <b>Bold item</b>', '- parent\n  - child <i>x</i>', 'x<sup>2</sup>', '<b>Bold</b> and more', 'See <a>\nthe page</a>', 'Use `<b>` and `</b>`',
    '<b>Bold</b> then <i>x</i>']) assert.equal(withoutMarkup(same), same);
  // The part's own tags go, the words' own stay.
  assert.equal(withoutMarkup('<action>\n- parent\n    - press <kbd>Enter</kbd></action>'), '\n- parent\n    - press <kbd>Enter</kbd>\n');
  assert.equal(withoutMarkup('<action>Use `<action>` and <b>this</b></action>'), '\nUse `<action>` and <b>this</b>\n');
  // One half in the words of a line: the other half stays with it.
  assert.equal(withoutMarkup('Then <note>\nread this\n</note>'), 'Then <note>\nread this\n</note>');
});

test('a line of nothing but tags takes time in step with its length', () => {
  const time = (line: string) => { const from = performance.now(); withoutMarkup(line); return performance.now() - from; };
  for (const [name, one] of [['closing', '</a>'], ['pairs', '<a></a>'], ['opening', '<a>'], ['ticks', '`<a>`'], ['spaces', '<a> </a> '], ['unfinished', '<a ']] as const) for (const line of [one.repeat(240_000 / one.length), '<a>' + one.repeat(240_000 / one.length)]) assert.ok(time(line) < 1000, name);
});
