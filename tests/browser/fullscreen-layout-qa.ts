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
const heights: Record<string, number> = {}, spare: Record<string, number> = {}, room: Record<string, number> = {};
await checkReadingSurfaces(fx => setRows(fx, 1), async ({ frame, fx, run, wait, click, hook, node, guest, screenshot, key, enableTouch, consoleErrors }) => {
  const card = hook('map-card-1'), viewport = hook('map-viewport'), region = hook('map-region');
  const mapButton = hook('plan-view-map') + ' button';
  const bounds = async (selector: string) => guest(node(selector) + '.getBoundingClientRect().toJSON()');
  const settle = () => guest('new Promise(resolve => w.requestAnimationFrame(() => w.requestAnimationFrame(resolve)))');
  const ready = (rows: number) => wait(`${node(region)}?.dataset.current === 'true' && d.querySelectorAll('.ap-map-card').length === ${titles.length + rows - 1}`);
  const measure = async (name: string) => {
    await settle();
    heights[name] = (await bounds(viewport)).height;
    // How far the row under the canvas ends from the frame's end: negative means the page scrolls.
    spare[name] = await guest(`w.innerHeight - w.scrollY - ${node('.ap-map-under')}.getBoundingClientRect().bottom`);
    // In a narrow frame a selected task's details take the place of the strip.
    room[name] = await guest(`w.innerHeight - w.scrollY - ${node(viewport)}.getBoundingClientRect().bottom`);
  };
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
  const tabs = ['map', 'list', 'history', 'map'];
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
      assert.ok(task.height <= 1.25 * await guest(node(card) + '.offsetHeight') + 1, 'opening and Fit enlarge the cards to 125% at most');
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

console.log({ heights, spare, room });
// With a mouse the canvas takes the height that is left, whatever the plan's size, and the row under it ends near the frame's end.
for (const name of ['wideAgain', 'twoRows', 'capped']) assert.equal(heights[name], heights.wide, `${name}: the canvas does not follow the plan's size`);
for (const name of ['wide', 'taller']) assert.ok(spare[name] >= 0 && spare[name] <= 96, `${name}: the page is used to its end, without a page scroll`);
assert.ok(Math.abs(heights.taller - heights.wide - 300) <= 1, 'a frame 300 px taller has a canvas 300 px taller');
for (const name of ['shortWide', 'scrollRoom']) assert.equal(heights[name], 180, `${name}: a short frame keeps a usable canvas`);
assert.ok(spare.scrollRoom < 0, 'and scrolls');
for (const name of ['narrow', 'rail']) assert.ok(heights[name] >= 320 && spare[name] >= 0 && room[name] >= 190, `${name}: a selected task's details have room below the canvas`);
assert.ok(heights.coarseWide <= Math.min(480, .56 * 900), 'a touch canvas keeps the page as scroll handles');
assert.ok(heights.empty <= 180, 'an empty plan has a low canvas');
