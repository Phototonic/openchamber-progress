import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CSS } from '../../ui/shared/style.ts';
import { INBOX_CSS } from '../../ui/shared/inbox-style.ts';
import { INTENT_CSS } from '../../ui/shared/intent.ts';
import { COUNT_CSS } from '../../ui/shared/incomplete-counts-view.ts';
import { OVERLAY_CSS } from '../../ui/shared/overlay-style.ts';
import { BOARD_CSS } from '../../ui/shared/board-style.ts';
import { MAP_CSS } from '../../ui/shared/dependency-map-style.ts';
import { SETUP_CSS } from '../../ui/shared/setup-style.ts';

/**
 * Brace depth at the end, the lowest depth seen and where it first went negative (comments and quoted strings
 * skipped). An unterminated comment or string is reported, not silently treated as the end of the sheet.
 */
function braceDepth(css: string) {
  let depth = 0, lowest = 0, negativeAt = -1, quote = '', unterminated = '';
  for (let i = 0; i < css.length; i++) {
    const c = css[i]!;
    if (quote) { if (c === '\\') i++; else if (c === quote) quote = ''; continue; }
    if (c === '/' && css[i + 1] === '*') {
      const end = css.indexOf('*/', i + 2);
      if (end < 0) { unterminated = `comment opened at ${i}`; break; }
      i = end + 1; continue;
    }
    if (c === '"' || c === "'") { quote = c; continue; }
    if (c === '{') depth++;
    else if (c === '}') { depth--; if (depth < lowest) { lowest = depth; if (negativeAt < 0) negativeAt = i; } }
  }
  if (quote) unterminated = `string ${quote} never closed`;
  return { depth, lowest, negativeAt, unterminated };
}

const excerpt = (css: string, at: number) => at < 0 ? '' : JSON.stringify(css.slice(Math.max(0, at - 80), at + 1));

// The shell mounts CSS + INBOX_CSS + INTENT_CSS + COUNT_CSS + OVERLAY_CSS + BOARD_CSS as one <style> (ui/shared/app.ts);
// an unmatched closing brace there is folded by the browser into the next rule's selector and silently drops that rule.
const sheets: Record<string, string> = {
  'style.ts CSS': CSS,
  'inbox-style.ts INBOX_CSS': INBOX_CSS,
  'intent.ts INTENT_CSS': INTENT_CSS,
  'incomplete-counts-view.ts COUNT_CSS': COUNT_CSS,
  'overlay-style.ts OVERLAY_CSS': OVERLAY_CSS,
  'board-style.ts BOARD_CSS': BOARD_CSS,
  'dependency-map-style.ts MAP_CSS': MAP_CSS,
  'setup-style.ts SETUP_CSS': SETUP_CSS,
  'composed shell stylesheet (app.ts)': CSS + INBOX_CSS + INTENT_CSS + COUNT_CSS + OVERLAY_CSS + BOARD_CSS,
};

for (const [name, css] of Object.entries(sheets)) {
  test(`${name} has balanced braces and never closes more than it opened`, () => {
    const r = braceDepth(css);
    assert.equal(r.unterminated, '', `the scan could not finish: ${r.unterminated}`);
    assert.equal(r.lowest, 0, `a closing brace has no opener near ${excerpt(css, r.negativeAt)}`);
    assert.equal(r.depth, 0, `${Math.abs(r.depth)} ${r.depth > 0 ? 'unclosed opening' : 'unmatched closing'} brace(s)`);
  });
}

test('the scan reports an unterminated comment or string instead of ending quietly', () => {
  assert.notEqual(braceDepth('a{color:red} /* open').unterminated, '');
  assert.notEqual(braceDepth('a{content:"open}').unterminated, '');
  assert.equal(braceDepth('a{content:"}"} /* } */').unterminated, '');
  assert.equal(braceDepth('a{content:"}"} /* } */').depth, 0);
});
