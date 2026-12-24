import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { GUEST_CLIPBOARD_TEXT_MAX } from '@openchamber/sdk';
import { copyText } from '../../ui/shared/clipboard.ts';

test('the host is given the exact text once, and only its answer confirms the copy', async () => {
  const given: string[] = [], host = (answer: () => Promise<void>) => ({ writeClipboard: (text: string) => { given.push(text); return answer(); } });
  const text = '  «Ready»\n\t完成 ';
  assert.equal(await copyText(host(async () => {}), text), 'copied');
  let confirm!: () => void, result: string | undefined;
  const held = copyText(host(() => new Promise(resolve => { confirm = resolve; })), text).then(value => { result = value; });
  await new Promise(resolve => setImmediate(resolve)); assert.equal(result, undefined);
  confirm(); await held; assert.equal(result, 'copied');
  assert.equal(await copyText(host(async () => { throw new Error('HOST_TIMEOUT'); }), text), 'refused');
  assert.equal(await copyText(host(() => { throw new Error('closed'); }), text), 'refused');
  assert.deepEqual(given, [text, text, text, text]);
});

test('a text over the limit is not cut and not asked for', async () => {
  const given: number[] = [], host = { writeClipboard: async (text: string) => { given.push(text.length); } };
  assert.equal(await copyText(host, 'x'.repeat(GUEST_CLIPBOARD_TEXT_MAX)), 'copied');
  assert.equal(await copyText(host, 'x'.repeat(GUEST_CLIPBOARD_TEXT_MAX + 1)), 'too-long');
  assert.deepEqual(given, [GUEST_CLIPBOARD_TEXT_MAX]);
});

test('nothing in the interface copies past the host: the browser refuses that in the real frames', () => {
  const root = new URL('../../', import.meta.url);
  const files = ['ui', 'background', 'shared'].flatMap(folder => readdirSync(new URL(folder, root), { recursive: true, encoding: 'utf8' }).filter(name => name.endsWith('.ts')).map(name => `${folder}/${name}`));
  assert.ok(files.includes('ui/shared/clipboard.ts') && files.includes('background/main.ts'));
  const found = (pattern: RegExp) => files.filter(file => pattern.test(readFileSync(new URL(file, root), 'utf8')));
  assert.deepEqual(found(/navigator\s*\??\.\s*clipboard|execCommand|ClipboardItem/), []);
  assert.deepEqual(found(/\.writeClipboard\b/), ['ui/shared/clipboard.ts']);
});
