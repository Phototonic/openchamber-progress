// Run after build:all with CHROMIUM set. BOARD_LAYOUT_ARTIFACTS optionally captures the two views.
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { checkReadingSurfaces } from './reading-surface-fixture.ts';

await checkReadingSurfaces(fx => {
  const titles = ['Draft notes', 'Check links', 'Review changes', 'Prepare package', 'Publish notes'];
  fx.reportMap('P-map', { op: 'revise', title: 'Publish release notes', items: titles.map((title, i) => ({
    id: String(i + 1), title, kind: 'task', status: i === 0 ? 'working' : 'pending',
    dependencies: i ? [String(i)] : [],
  })) });
}, async ({ frame, run, wait, click, hook, node, guest, screenshot }) => {
  if (frame !== 'page') return;
  await run("window.frame('page').parentElement.style.flex = 'none'");
  await wait('w.innerWidth === 2160');
  const bounds = async (selector: string) => guest(node(selector) + '.getBoundingClientRect().toJSON()');
  const card = hook('map-card-1');
  const viewport = hook('map-viewport');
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
      await wait(node(card) + '?.getBoundingClientRect().width > 0');
      await wait(node(hook('map-card-5')));
      if (edgesByTab.length > 1) await click(hook('map-fit-all'));
      await guest('new Promise(resolve => w.requestAnimationFrame(() => w.requestAnimationFrame(resolve)))');
      const box = await bounds(viewport), task = await bounds(card);
      margins.push([task.top - box.top, box.bottom - task.bottom]);
    }
    if (process.env.BOARD_LAYOUT_ARTIFACTS && (tab === 'map' || tab === 'list')) {
      await writeFile(process.env.BOARD_LAYOUT_ARTIFACTS + '/' + tab + '.png', await screenshot('.ap-detail'));
    }
  }
  console.log({edgesByTab, margins});
  assert.ok(edgesByTab[0][1] - edgesByTab[0][0] > 1120, 'exercise the wide detail column');
  for (const edges of edgesByTab) assert.deepEqual(edges, edgesByTab[0], 'tab switch moved the detail edges');
  for (const [above, below] of margins) assert.ok(Math.min(above, below) >= 44, 'single-row opening and Fit need space to pan');
}, { width: 2160 });
