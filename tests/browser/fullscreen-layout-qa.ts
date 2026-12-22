// Run after build:all with CHROMIUM set. BOARD_LAYOUT_ARTIFACTS optionally captures the page and rail.
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { javascriptLiteral } from '../../shared/javascript-literal.ts';
import { checkReadingSurfaces } from './reading-surface-fixture.ts';

type Fixture = Parameters<Parameters<typeof checkReadingSurfaces>[0]>[0];
const titles = ['Draft notes', 'Check links', 'Review changes', 'Prepare package', 'Publish notes'];
const setRows = (fx: Fixture, rows: number) => fx.reportMap('P-map', {
  op: 'revise', title: 'Publish release notes', items: [
    ...titles.map((title, i) => ({
      id: String(i + 1), title, kind: 'task', status: i === 0 ? 'working' : 'pending',
      dependencies: i ? [String(i)] : [],
    })),
    ...Array.from({ length: rows - 1 }, (_, i) => ({
      id: `review-${i + 1}`, title: `Review section ${i + 1}`, kind: 'task', status: 'pending', dependencies: ['1'],
    })),
  ],
});
const heights: Record<string, number> = {};
let rowFloor = 0;
await checkReadingSurfaces(fx => setRows(fx, 1), async ({ frame, fx, run, wait, click, hook, node, guest, screenshot, key, enableTouch, consoleErrors }) => {
  const card = hook('map-card-1'), viewport = hook('map-viewport'), region = hook('map-region');
  const mapButton = hook('plan-view-map') + ' button';
  const bounds = async (selector: string) => guest(node(selector) + '.getBoundingClientRect().toJSON()');
  const settle = () => guest('new Promise(resolve => w.requestAnimationFrame(() => w.requestAnimationFrame(resolve)))');
  const ready = (rows: number) => wait(`${node(region)}?.dataset.current === 'true' && d.querySelectorAll('.ap-map-card').length === ${titles.length + rows - 1}`);
  const measure = async (name: string) => { await settle(); heights[name] = (await bounds(viewport)).height; };
  const capture = async (name: string) => {
    if (process.env.BOARD_LAYOUT_ARTIFACTS) {
      await writeFile(join(process.env.BOARD_LAYOUT_ARTIFACTS, `${name}.png`), await screenshot(null));
    }
  };
  if (frame === 'panel') {
    await run("qa.show(['panel'], 390); window.frame('panel').style.height = '900px'");
    await click(mapButton);
    await ready(1);
    await measure('rail');
    await capture('rail-light');
    assert.deepEqual(consoleErrors, [], 'unexpected browser errors');
    return;
  }
  await run("window.frame('page').parentElement.style.flex = 'none'");
  const resize = async (width: number, height: number) => {
    await run(`qa.show(['page'],${width}); window.frame('page').style.height = '${height}px'`);
    await wait(`w.innerWidth === ${width} && w.innerHeight === ${height}`);
    await settle();
  };
  await resize(2160, 900);
  const tabs = ['map', 'list', 'document', 'history', 'map'];
  const edgesByTab = [];
  const margins = [];
  for (const tab of tabs) {
    const button = hook('plan-view-' + tab) + ' button';
    await click(button);
    await wait(node(button) + '?.getAttribute("aria-pressed") === "true"');
    const detail = await bounds('.ap-detail');
    edgesByTab.push([detail.left, detail.right]);
    if (tab === 'map') {
      await ready(1);
      if (edgesByTab.length > 1) {
        await guest(node(hook('map-fit-all')) + '.focus()');
        await key('Enter');
      }
      await settle();
      const box = await bounds(viewport), task = await bounds(card);
      margins.push([task.top - box.top, box.bottom - task.bottom]);
      assert.ok(task.height <= await guest(node(card) + '.offsetHeight') + 1, 'opening and Fit must not magnify the cards');
    }
  }
  console.log({edgesByTab, margins});
  assert.ok(edgesByTab[0][1] - edgesByTab[0][0] > 1120, 'exercise the wide detail column');
  for (const edges of edgesByTab) assert.deepEqual(edges, edgesByTab[0], 'tab switch moved the detail edges');
  for (const [above, below] of margins) assert.ok(Math.min(above, below) >= 44, 'single-row opening and Fit need space to pan');

  await measure('wide');
  await capture('page-light');
  const background = 'w.getComputedStyle(d.body).backgroundColor';
  const light = await guest(background);
  await run("qa.theme('dark')");
  await wait(`${background} !== ${javascriptLiteral(light)}`);
  await ready(1);
  await capture('page-dark');
  await run("qa.theme('light')");
  await wait(`${background} === ${javascriptLiteral(light)}`);

  await resize(2160, 600);
  await measure('shortWide');
  await resize(2160, 480);
  await measure('scrollRoom');
  await resize(650, 900);
  await measure('narrow');
  await resize(2160, 900);
  await measure('wideAgain');
  await enableTouch();
  await click(hook('plan-view-list') + ' button');
  await click(mapButton);
  await wait(`${node(region)}?.dataset.pointer === 'coarse'`);
  await ready(1);
  await measure('coarseWide');
  await enableTouch(false);
  await click(hook('plan-view-list') + ' button');
  await click(mapButton);
  await wait(`${node(region)}?.dataset.pointer !== 'coarse' && ${node(viewport)}`);

  setRows(fx, 2);
  await ready(2);
  await measure('twoRows');
  rowFloor = await guest(`(() => {
    const a = ${node(hook('map-card-2'))}, b = ${node(hook('map-card-review-1'))};
    const rowPitch = Math.abs(Number(a.dataset.y) - Number(b.dataset.y));
    if (!rowPitch) throw Error('Expected two different card rows in column 2');
    return a.offsetHeight + 3 * rowPitch + 32;
  })()`);
  await resize(2160, 1200);
  setRows(fx, 6);
  await ready(6);
  await measure('taller');
  await resize(2160, 900);
  await measure('capped');
  setRows(fx, 1);
  await ready(1);
  await click(`${hook('plan-row-P-map-empty')}[data-source="source-alpha"]`);
  await click(mapButton);
  await wait(`${node(region)}?.dataset.current === 'true' && ${node(viewport)}?.hasAttribute('data-map-empty-target')`);
  await measure('empty');
}, { width: 2160 });

console.log({ rowFloor, heights });
for (const name of ['wide', 'shortWide', 'wideAgain', 'twoRows']) {
  assert.ok(heights[name] >= rowFloor + 2, `${name} needs four full-size rows, gaps, framing room and canvas borders`);
}
assert.ok(heights.scrollRoom <= 480 - 88 && heights.scrollRoom > heights.narrow, 'the wide-board floor leaves page-scroll room on a short viewport');
assert.ok(heights.taller > heights.wide && heights.taller < 0.64 * 1200, 'taller content grows before it hits the cap');
assert.ok(Math.abs(heights.capped - 0.64 * 900) <= 1 && heights.taller > heights.capped, 'taller content still honours the board cap');
assert.ok(heights.narrow < rowFloor && heights.narrow >= 100, 'narrow fine-pointer board stays content-sized');
assert.ok(heights.coarseWide <= 300, 'wide coarse-pointer board keeps its touch cap');
assert.ok(heights.rail >= 320 && heights.rail < rowFloor, 'fine-pointer rail keeps its own sizing');
assert.ok(heights.empty > 0 && heights.empty <= heights.narrow, 'an empty plan keeps a compact canvas');
