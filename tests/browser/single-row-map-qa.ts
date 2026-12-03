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
  await run(`window.frame('${frame}').style.height='844px'`);
  await click(hook('plan-view-list') + ' button');
  await wait('!' + node(hook('map-world')));
  await click(hook('plan-view-map') + ' button');
  const viewport = hook('map-viewport');
  const card = (id: string) => hook('map-card-' + id);
  const world = node(hook('map-world'));
  await wait(node(hook('map-region')) + "?.dataset.pointer==='coarse' && " + node(hook('map-card-who-B')) + '?.textContent');
  await wait(node(card('B')) + '.getBoundingClientRect().width === 220');
  const geometry = async () => guest(`(()=>{
    const box = ${node(viewport)}.getBoundingClientRect();
    const cards = [...d.querySelectorAll('.ap-map-card')].map(e => e.getBoundingClientRect());
    const edges = [...d.querySelectorAll('.ap-map-edge')];
    const aligned = edges.every(edge => {
      const start = edge.getPointAtLength(0).matrixTransform(edge.getScreenCTM());
      const end = edge.getPointAtLength(edge.getTotalLength()).matrixTransform(edge.getScreenCTM());
      const bounds = id => d.querySelector('[data-testid="map-card-'+id+'"]').getBoundingClientRect();
      const from = bounds(edge.dataset.from), to = bounds(edge.dataset.to);
      return Math.abs(start.y - (from.top+from.height/2)) < 1 && Math.abs(end.y - (to.top+to.height/2)) < 1
        && Math.abs(start.x - from.right) < 2 && Math.abs(end.x - to.left) < 2;
    });
    return { height:box.height, above:Math.min(...cards.map(r=>r.top))-box.top,
      below:box.bottom-Math.max(...cards.map(r=>r.bottom)), rows:new Set(cards.map(r=>r.top)).size,
      visible:cards.filter(r=>r.left>=box.left && r.right<=box.right).length, width:cards[0].width,
      revision:${node(hook('map-region'))}.dataset.revision, edges:edges.length, aligned };
  })()`);
  const capture = async (stage: string) => {
    const dir = process.env.MAP_ROW_ARTIFACTS;
    if (!dir) return;
    await mkdir(dir, {recursive:true});
    await guest(`${node(viewport)}.scrollIntoView({block:'center'})`);
    await writeFile(join(dir, frame + '-' + stage + '.png'), await screenshot('.ap-map-stage'));
  };
  const opening = await geometry();
  await capture('opening');
  assert.equal(opening.rows, 1);
  assert.equal(opening.edges, 3);
  assert.ok(opening.aligned, JSON.stringify(opening));
  assert.equal(opening.width, 220);
  assert.ok(opening.above >= 44 && opening.below >= 44, JSON.stringify(opening));
  await click(card('B'));
  await wait(node(card('B')) + "?.getAttribute('aria-current')==='true'");
  await guest(`${node(viewport)}.scrollIntoView({block:'center'})`);
  const scrollTop = await guest('d.scrollingElement.scrollTop');
  // Start each gesture in the background below the cards.
  const x = () => guest(`new w.DOMMatrix(w.getComputedStyle(${world}).transform).e`);
  const panY = 1 - opening.below / (2 * opening.height);
  for (let i = 0; i < 3; i++) {
    const onBackground = await guest(`(()=>{
      const view = ${node(viewport)}, r = view.getBoundingClientRect();
      const hit = d.elementFromPoint(r.left + .88*r.width, r.top + ${panY}*r.height);
      return view.contains(hit) && !hit?.closest('.ap-map-card');
    })()`);
    assert.ok(onBackground);
    const before = await x();
    await swipe(viewport, .88, .12, panY);
    await wait(`new w.DOMMatrix(w.getComputedStyle(${world}).transform).e < ${before - 200}`);
  }
  assert.equal(await guest('d.scrollingElement.scrollTop'), scrollTop);
  const lastInView = await guest(`(()=>{const r=${node(card('L'))}.getBoundingClientRect(),v=${node(viewport)}.getBoundingClientRect();
    return r.left+r.width/2>=v.left && r.left+r.width/2<=v.right})()`);
  assert.ok(lastInView);
  await click(card('L'));
  await wait(node(card('L')) + "?.getAttribute('aria-current')==='true'");
  await click(hook('map-fit-all'));
  await wait(node(card('B')) + '.getBoundingClientRect().width < 220');
  const fit = await geometry();
  assert.equal(fit.visible, 4);
  assert.ok(fit.above >= 44 && fit.below >= 44, JSON.stringify(fit));
  assert.ok(fit.aligned);
  await capture('fit');
  console.log(frame, {opening, fit});
  if (frame === 'panel') {
    fx.reportMap('P-map', { op:'revise', items:[...chain, { id:'extra', title:'Check spelling', kind:'task', dependencies:['B'] }] });
    await wait(node(card('extra')));
    const multi = await geometry();
    assert.equal(multi.rows, 2);
    assert.equal(multi.height, 257);
    fx.reportMap('P-map', { op:'revise', items:[chain[0]] });
    await wait('!' + node(card('extra')) + ' && !' + node(card('C')) + ' && ' + node(card('B')));
    await click(hook('map-fit-all'));
    await wait(node(card('B')) + '.getBoundingClientRect().width === 220');
    const lone = await geometry();
    assert.ok(lone.above >= 44 && lone.below >= 44, JSON.stringify(lone));
    await click(hook('map-zoom-in'));
    await wait(node(card('B')) + '.getBoundingClientRect().width > 220');
  }
}, { width:390, touch:true });
