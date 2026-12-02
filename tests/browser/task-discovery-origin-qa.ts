import { checkReadingSurfaces } from './reading-surface-fixture.ts';

await checkReadingSurfaces(fx => {
  fx.reportMap('P-map', { op: 'relate', item: 'C', action: 'set', relation: { kind: 'discovered-from', plan: 'P-map', item: 'B' } });
}, async ({ guest, wait, click, hook, node, label }) => {
  await click(hook('plan-view-list') + ' button');
  for (const [id, text] of [['B','Work discovered'],['C','Discovered while working on']]) {
    const details = node(hook('item-toggle-' + id));
    await wait(details);
    if (!await guest(details + '.open')) await click(hook('item-toggle-' + id) + ' > summary');
    await wait(label('item-' + id, text));
  }
});
