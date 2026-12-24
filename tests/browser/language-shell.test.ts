import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createContext, runInContext } from 'node:vm';
import { languageShellHtml } from './interface-language-fixture.ts';

test('the synthetic host offers its controls only when every frame is in the page, however the page arrives', () => {
  // Read the page the way a browser does when it comes in parts: scripts run and frames appear one after the other.
  const frames: string[] = [], messaged: string[] = [];
  let listening = false;
  const contentWindow = (surface: string) => ({ postMessage: () => { messaged.push(surface); } });
  const window = createContext({
    location: { origin: 'http://127.0.0.1' }, addEventListener: () => { listening = true; },
    document: { querySelector: (selector: string) => {
      const surface = /iframe\[data-surface="(\w+)"\]/.exec(selector)?.[1];
      return surface && frames.includes(surface) ? { contentWindow: contentWindow(surface) } : null;
    } },
  });
  runInContext('globalThis.window=globalThis', window);
  const offered: number[] = [];
  for (const [part, script, surface] of languageShellHtml.matchAll(/<script>([\s\S]*?)<\/script>|<iframe data-surface="(\w+)"/gi)) {
    if (surface) { assert.ok(listening, `the host listens before ${part} can call it`); frames.push(surface); } else runInContext(script!, window);
    if (runInContext('!!window.qa', window)) offered.push(frames.length);
  }
  assert.deepEqual(frames, ['panel', 'status', 'page']);
  assert.deepEqual(offered, [3], 'a driver that sees window.qa can reach all three frames');
  runInContext(`window.qa.context('session-main');window.qa.ready()`, window);
  assert.deepEqual(messaged, [...frames, ...frames]);
});
