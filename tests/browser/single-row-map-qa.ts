// Run with Node's TypeScript support. Set CHROMIUM to the browser and optionally
// MAP_ROW_ARTIFACTS to a directory for synthetic opening and Fit all screenshots.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { checkReadingSurfaces } from './reading-surface-fixture.ts';

const chain = [
  { id: 'B', title: 'Prepare release notes', status: 'working' },
  { id: 'C', title: 'Review the draft', dependencies: ['B'] },
  { id: 'I', title: 'Check the links', dependencies: ['C'] },
  { id: 'L', title: 'Publish the notes', dependencies: ['I'] },
].map(item => ({ ...item, kind: 'task' }));

await checkReadingSurfaces(fx => {
  fx.reportMap('P-map', { op: 'revise', title: 'Release notes', items: chain });
}, async ({ frame, fx, run, guest, wait, click, hook, node, screenshot, swipe }) => {
  const viewport = hook('map-viewport'), world = node(hook('map-world')), card = (id: string) => hook('map-card-' + id);
  const size = async (width: number, height: number) => {
    await run(`qa.show(['${frame}'],${width});window.frame('${frame}').style.height='${height}px'`);
    await wait(`w.innerWidth===${width}&&w.innerHeight===${height}`);
  };
  await size(390, 844);
  await click(hook('plan-view-list') + ' button');
  await wait('!' + world);
  await click(hook('plan-view-map') + ' button');
  await wait(node(hook('map-region')) + "?.dataset.pointer==='coarse' && " + node(hook('map-card-who-B')) + '?.textContent');
  const geometry = async () => guest(`(()=>{
    const box = ${node(viewport)}.getBoundingClientRect();
    const cards = [...d.querySelectorAll('.ap-map-card')].map(e => e.getBoundingClientRect());
    const down = new Set(cards.map(r=>Math.round(r.left))).size === 1 && cards.length > 1;
    const edges = [...d.querySelectorAll('.ap-map-edge')];
    const aligned = edges.every(edge => {
      const start = edge.getPointAtLength(0).matrixTransform(edge.getScreenCTM());
      const end = edge.getPointAtLength(edge.getTotalLength()).matrixTransform(edge.getScreenCTM());
      const bounds = id => d.querySelector('[data-testid="map-card-'+id+'"]').getBoundingClientRect();
      const from = bounds(edge.dataset.from), to = bounds(edge.dataset.to);
      return down ? Math.abs(start.x - (from.left+from.width/2)) < 1 && Math.abs(end.x - (to.left+to.width/2)) < 1
          && Math.abs(start.y - from.bottom) < 2 && Math.abs(end.y - to.top) < 2
        : Math.abs(start.y - (from.top+from.height/2)) < 1 && Math.abs(end.y - (to.top+to.height/2)) < 1
          && Math.abs(start.x - from.right) < 2 && Math.abs(end.x - to.left) < 2;
    });
    const zoom = new w.DOMMatrix(w.getComputedStyle(${world}).transform).a, title = d.querySelector('.ap-map-card-title');
    return { height:box.height, above:Math.min(...cards.map(r=>r.top))-box.top, below:box.bottom-Math.max(...cards.map(r=>r.bottom)),
      before:Math.min(...cards.map(r=>r.left))-box.left, after:box.right-Math.max(...cards.map(r=>r.right)),
      rows:new Set(cards.map(r=>Math.round(r.top))).size, columns:new Set(cards.map(r=>Math.round(r.left))).size,
      visible:cards.filter(r=>r.left>=box.left && r.right<=box.right && r.top>=box.top && r.bottom<=box.bottom).length,
      text:parseFloat(w.getComputedStyle(title).fontSize)*zoom, edges:edges.length, aligned };
  })()`);
  const capture = async (stage: string) => {
    const dir = process.env.MAP_ROW_ARTIFACTS;
    if (!dir) return;
    await mkdir(dir, {recursive:true});
    await guest(`${node(viewport)}.scrollIntoView({block:'center'})`);
    await writeFile(join(dir, frame + '-' + stage + '.png'), await screenshot('.ap-map-stage'));
  };
  const at = (axis: 'e' | 'f') => guest(`new w.DOMMatrix(w.getComputedStyle(${world}).transform).${axis}`);
  /** One finger on the background pans the map and leaves the page where it is. */
  const pans = async (x: number, y: number) => {
    await guest(`${node(viewport)}.scrollIntoView({block:'center'})`);
    const top = await guest('d.scrollingElement.scrollTop');
    assert.ok(await guest(`(()=>{const view=${node(viewport)},r=view.getBoundingClientRect(),hit=d.elementFromPoint(r.left+${x}*r.width,r.top+${y}*r.height);return view.contains(hit)&&!hit?.closest('.ap-map-card')})()`), 'background under the finger');
    const before = await at('e');
    await swipe(viewport, x, x > .5 ? .5 : x + .4, y);
    await wait(`Math.abs(new w.DOMMatrix(w.getComputedStyle(${world}).transform).e - ${before}) > 20`);
    assert.equal(await guest('d.scrollingElement.scrollTop'), top);
  };

  // A tall phone shows the chain from top to bottom: all of it, at a size to read, with background beside it for a finger.
  await wait(`(()=>{const cards=[...d.querySelectorAll('.ap-map-card')].map(e=>Math.round(e.getBoundingClientRect().left));return cards.length===4&&new Set(cards).size===1})()`);
  const opening = await geometry();
  await capture('opening');
  assert.deepEqual([opening.columns, opening.rows, opening.edges, opening.visible], [1, 4, 3, 4], JSON.stringify(opening));
  assert.ok(opening.aligned, JSON.stringify(opening));
  assert.ok(opening.text >= 11, JSON.stringify(opening));
  assert.ok(opening.before >= 44 && opening.after >= 44, JSON.stringify(opening));
  await click(card('B'));
  await wait(node(card('B')) + "?.getAttribute('aria-current')==='true'");
  await pans(1 - opening.after / (2 * 358), .5);
  await click(hook('map-fit-all'));
  await wait(`Math.abs(${node(card('B'))}.getBoundingClientRect().left-${node(viewport)}.getBoundingClientRect().left-${opening.before})<2`);

  // Turned on its side, the same chain is one row, with background above and below it.
  await size(844, 390);
  await wait(`new Set([...d.querySelectorAll('.ap-map-card')].map(e=>Math.round(e.getBoundingClientRect().top))).size===1`);
  // A canvas this wide has full cards, which are read at their own size; Fit shows all four, smaller.
  const zoom = `new w.DOMMatrix(w.getComputedStyle(${world}).transform).a`;
  await click(hook('map-focus-current'));
  await wait(`${zoom} >= .9`);
  const near = await geometry();
  await capture('row-opening');
  assert.ok(near.text >= 11 && near.visible >= 2, JSON.stringify(near));
  await click(hook('map-fit-all'));
  await wait(`${zoom} < .9`);
  const row = await geometry();
  await capture('row');
  assert.deepEqual([row.rows, row.columns, row.edges, row.visible], [1, 4, 3, 4], JSON.stringify(row));
  assert.ok(row.aligned && row.text < near.text, JSON.stringify(row));
  assert.ok(row.above >= 40 && row.below >= 40, JSON.stringify(row));
  await pans(.88, 1 - row.below / (2 * row.height));
  console.log(frame, { opening, near, row });

  if (frame === 'panel') {
    await size(390, 844);
    fx.reportMap('P-map', { op:'revise', items:[chain[0]] });
    await wait('!' + node(card('C')) + ' && ' + node(card('B')));
    await click(hook('map-fit-all'));
    const lone = await geometry();
    assert.ok(lone.above >= 44 && lone.below >= 44 && lone.visible === 1, JSON.stringify(lone));
    const width = await guest(`${node(card('B'))}.getBoundingClientRect().width`);
    await click(hook('map-zoom-in'));
    await wait(node(card('B')) + `.getBoundingClientRect().width > ${width}`);
  }
}, { width:390, touch:true });
