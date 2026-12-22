import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { frameVisible } from './frame-visible.ts';
import { managedBrowser } from './managed-companion-qa.ts';

type Box = { left: number; top: number; right: number; bottom: number };
/** The parts of a page the check reads: a window, one frame, the boxes around it, and what covers the frame. */
function visible(frame: Box, options: { window?: [number, number]; around?: (Box & { overflow: string })[]; cover?: Box; hidden?: boolean } = {}): boolean {
  const { window: [width, height] = [390, 1000], around = [], cover, hidden = false } = options;
  const element = (box: Box, parentElement: object | null, overflow = 'visible') => ({ box, overflow, parentElement, getBoundingClientRect: () => box, checkVisibility: () => !hidden });
  const parent = around.toReversed().reduce<object | null>((outer, box) => element(box, outer, box.overflow), null), target = element(frame, parent);
  const inside = (box: Box, x: number, y: number) => x >= box.left && x < box.right && y >= box.top && y < box.bottom;
  const page = {
    innerWidth: width, innerHeight: height, getComputedStyle: (box: { overflow: string }) => box,
    document: { elementFromPoint: (x: number, y: number) => !inside({ left: 0, top: 0, right: width, bottom: height }, x, y) ? null
      : cover && inside(cover, x, y) || around.some(box => box.overflow !== 'visible' && !inside(box, x, y)) || !inside(frame, x, y) ? {} : target },
  };
  // The host page gets the source text and nothing else, so run exactly that.
  return new Function(...Object.keys(page), `return ${frameVisible}`)(...Object.values(page)).call(target);
}

const panel = { left: 288, top: 89, right: 594, bottom: 992 }, window: Box = { left: 0, top: 0, right: 390, bottom: 1000 };

test('a frame in plain sight is visible', () => {
  assert.equal(visible({ left: 0, top: 0, right: 300, bottom: 900 }), true);
});

test('a panel the host cuts off at a narrow window is visible although its middle is off screen', () => {
  assert.equal(visible(panel), true);
  // As measured in OpenChamber 2.8.2: the column that holds the panel ends before the window does.
  assert.equal(visible(panel, { around: [{ left: 288, top: 48, right: 594, bottom: 992, overflow: 'hidden' }, { left: 280, top: 48, right: 346, bottom: 1000, overflow: 'clip' }],
    cover: { left: 346, top: 0, right: 390, bottom: 1000 } }), true);
});

test('a frame that is off screen, clipped away, covered or hidden is not visible', () => {
  for (const box of [{ left: 390, right: 696 }, { left: -306, right: 0 }]) assert.equal(visible({ ...panel, ...box }), false);
  assert.equal(visible({ ...panel, top: 1000, bottom: 1900 }), false);
  assert.equal(visible(panel, { around: [{ ...window, right: 288, overflow: 'hidden' }] }), false);
  assert.equal(visible(panel, { around: [{ ...window, right: 288, overflow: 'visible' }] }), true);
  assert.equal(visible(panel, { cover: window }), false);
  assert.equal(visible(panel, { hidden: true }), false);
  assert.equal(visible({ ...panel, right: panel.left }), false);
});

const chromium = process.env.CHROMIUM_PATH;
test('rendered: the driver finds a guest in both host layouts while it is on screen, and only then', { skip: chromium ? false : 'set CHROMIUM_PATH', timeout: 120_000 }, async t => {
  const guest = '<!doctype html><body style="margin:0"><button data-surface="panel" style="position:absolute;left:10px;top:20px;width:60px;height:30px" onclick="this.dataset.clicked=1">Guest</button>';
  const attribute = (html: string) => html.replaceAll('&', '&amp;').replaceAll('"', '&quot;');
  // OpenChamber 2.10.2 and later wrap the guest's frame in a sandboxed document of its own.
  const shell = '<!doctype html><style>body{margin:0}iframe{display:block;width:100vw;height:100vh;border:0}</style><iframe sandbox="allow-scripts" src="GUEST"></iframe>';
  const server = createServer((request, response) => {
    response.setHeader('content-type', 'text/html');
    if (request.url === '/guest') return response.end(guest);
    const source = request.url === '/nested' ? `srcdoc="${attribute(shell.replace('GUEST', `http://${request.headers.host}/guest`))}"` : 'src="/guest"';
    response.end(`<!doctype html><body style="margin:0"><div id="column" style="position:absolute;left:40px;top:50px;width:400px;height:500px;overflow:hidden">
      <iframe sandbox="allow-scripts" ${source} style="border:0;width:400px;height:500px"></iframe></div><div id="cover" hidden style="position:absolute;inset:0;background:white"></div>`);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.close(); server.closeAllConnections(); });
  for (const layout of ['direct', 'nested']) {
    const root = mkdtempSync(path.join(tmpdir(), 'frame-visible-'));
    const browser = await managedBrowser({ chromium: chromium!, root, artifacts: root, url: `http://127.0.0.1:${(server.address() as { port: number }).port}/${layout}` });
    try {
      const { wait, evaluate, guestContext, guestClick } = browser.nativeControls;
      await wait(() => guestContext('panel'), Boolean, `${layout}: guest found`);
      const together = await Promise.all([0, 1, 2, 3, 4, 5].map(async later => {
        while (later-- > 0) await evaluate('0');
        return guestContext('panel');
      }));
      assert.deepEqual(together.map(Boolean), Array(6).fill(true), `${layout}: searches that overlap do not disturb each other`);
      await guestClick('panel', '[data-surface]');
      assert.equal(await browser.guest('panel', 'document.querySelector("[data-surface]").dataset.clicked'), '1', `${layout}: a click reaches the guest where it is`);
      const shown = async (change: string) => {
        await evaluate(`(()=>{const column=document.getElementById('column'),cover=document.getElementById('cover');${change};return new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))})()`);
        const found = await guestContext('panel') !== null;
        await evaluate(`(()=>{const column=document.getElementById('column');column.style.left='40px';column.style.width='400px';document.getElementById('cover').hidden=true})()`);
        return found;
      };
      assert.equal(await shown('column.style.left=innerWidth-60+"px"'), true, `${layout}: cut off by the window`);
      assert.equal(await shown('column.style.width="60px"'), true, `${layout}: cut off by its column`);
      assert.equal(await shown('column.style.left=innerWidth+10+"px"'), false, `${layout}: off screen`);
      assert.equal(await shown('column.style.width="0"'), false, `${layout}: clipped away`);
      assert.equal(await shown('cover.hidden=false'), false, `${layout}: covered`);
      assert.equal(await shown(''), true, `${layout}: back in sight`);
      const waiting = browser.guest('panel', 'new Promise(() => {})');
      await new Promise(done => setTimeout(done, 200));
      await evaluate(`document.querySelector('iframe').remove()`);
      assert.equal(await waiting, null, `${layout}: a question to a guest that goes away ends`);
      assert.equal(await guestContext('panel'), null, `${layout}: removed`);
    } finally { await browser.stop(); rmSync(root, { recursive: true, force: true }); }
  }
});
