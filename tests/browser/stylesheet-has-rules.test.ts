import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Chromium keeps one record of what every `:has()` rule may restyle. A rule whose subject names no tag, class, id or
 * attribute (`.a:has(.b)>:not(.c)`, `.a:has(.b)>*`) turns that record into "the whole subtree", so any text or element
 * change anywhere in the frame styles every element again: about 9,000 of them on a large map, several times per press.
 */
function broadHasSelectors(css: string): string[] {
  const broad: string[] = [];
  for (const [, prelude] of css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{/g)) {
    if (prelude!.trim().startsWith('@')) continue;
    for (const selector of split(prelude!, /,/)) {
      if (!selector.includes(':has(')) continue;
      const parts = split(selector.trim(), /[\s>+~]/).filter(Boolean), subject = parts.at(-1)!;
      // `:has()` in the subject itself is keyed by the rest of that compound. Pseudo-class arguments name nothing.
      let named = subject;
      while (/\([^()]*\)/.test(named)) named = named.replace(/::?[\w-]+\([^()]*\)|\([^()]*\)/g, '');
      if (!/^[a-z]|[.#[]/i.test(named.replace(/::?[\w-]+/g, ''))) broad.push(selector.trim());
    }
  }
  return broad;
}
/** Splits at a separator outside parentheses and brackets. */
function split(text: string, at: RegExp): string[] {
  const out = ['']; let depth = 0;
  for (const c of text) {
    if (c === '(' || c === '[') depth++;
    else if (c === ')' || c === ']') depth--;
    if (!depth && at.test(c)) out.push(''); else out[out.length - 1] += c;
  }
  return out;
}

test('the check finds a :has() rule whose subject names nothing, and no other', () => {
  for (const css of ['.a:has(.b)>:not(.c,.d){x:y}', '.a:has(.b) *{x:y}', '@media(min-width:1px){.a{x:y}.a:has(.b)>:first-child{x:y}}', '.z,.a:has(.b)>*{x:y}']) assert.equal(broadHasSelectors(css).length, 1, css);
  for (const css of ['.a:has(.b)>.c{x:y}', '.a:has(.b){x:y}', 'body:has(.b)>.c{x:y}', '.a:has(.b)>[data-c]:not(.d){x:y}', '.a:has(>:nth-child(2)){x:y}', '.a>:not(.b){x:y}', '.a [role="x"]:not(:has([y="1"])){x:y}', '/* .a:has(.b)>* */.a{x:y}']) assert.deepEqual(broadHasSelectors(css), [], css);
});

test('no :has() rule of the interface makes every change restyle the whole frame', () => {
  const root = 'ui/shared';
  let seen = 0;
  for (const name of readdirSync(root).filter(n => n.endsWith('.ts'))) {
    const text = readFileSync(join(root, name), 'utf8');
    for (const [, sheet] of text.matchAll(/_?CSS = `([\s\S]*?)`;/g)) {
      const css = sheet!.replace(/\$\{[^{}]*\}/g, '0');
      seen += css.split(':has(').length - 1;
      assert.deepEqual(broadHasSelectors(css), [], name);
    }
  }
  assert.ok(seen >= 20, `the scan reads the sheets that use :has(); found ${seen}`);
});
