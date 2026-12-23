import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inboxCopy } from '../../ui/shared/inbox-view.ts';
import { replyCopy } from '../../ui/shared/needs-you-reply.ts';
import { tidyCopy } from '../../ui/shared/cleanup.ts';
import { internalCopy } from './interface-copy.ts';

test('Needs you labels and uncertain counts follow the guide in all three languages', () => {
  for (const [locale, why, ask] of [
    ['en', 'Why', 'Asks you to'], ['ru', 'Почему', 'Что нужно сделать'], ['zh-CN', '原因', '需要你做的事'],
  ]) {
    const c = inboxCopy(locale);
    assert.equal(c.reason, why);
    assert.equal(c.next, ask);
    for (const n of [1, 2, 5, 1000]) {
      assert.deepEqual(internalCopy(c.also(n, false)), []);
    }
    // The answer is added to a message box and never sent: no words may say that it was.
    const words = Object.values(replyCopy(locale)).map(word => typeof word === 'string' ? word : word('1', '1')).join('\n');
    assert.doesNotMatch(words.replace(/Unsent|Неотправленный|未发送/g, ''), /\bsent\b|answered|this chat|отправлено|已发送|已回复/i);
  }
  assert.match(replyCopy('en').added, /message box.*Press Send there/);
  assert.match(replyCopy('en').copied, /copied.*Paste it/);
});

test('Tidy names the confirmed count and does not repeat totals after complete success', () => {
  const en = tidyCopy('en');
  assert.equal(en.heading(4), '4 closed plans here.');
  assert.equal(en.confirm(4), 'Archive 4 plans');
  assert.equal(en.result(4, 4, false), '4 plans archived.');
  assert.match(en.result(0, 4, false), /0 of 4.*4 skipped/);
  assert.equal(tidyCopy('ru').heading(1), 'Здесь 1 закрытый план.');
  assert.equal(tidyCopy('ru').heading(2), 'Здесь 2 закрытых плана.');
  assert.equal(tidyCopy('ru').heading(5), 'Здесь 5 закрытых планов.');
  assert.equal(tidyCopy('zh-CN').confirm(4), '归档 4 个计划');
});
