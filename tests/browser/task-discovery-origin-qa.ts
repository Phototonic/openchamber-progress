import { writeFile } from 'node:fs/promises';
import { checkReadingSurfaces } from './reading-surface-fixture.ts';

await checkReadingSurfaces(fx => {
  fx.reportMap('P-map', { op: 'revise', items: [
    { id: 'B', kind: 'task', title: 'Check installer' },
    { id: 'C', kind: 'task', title: 'Repair migration' },
  ] });
  fx.reportMap('P-map', { op: 'relate', item: 'C', action: 'set', relation: { kind: 'discovered-from', plan: 'P-map', item: 'B' } });
}, async ({ frame, guest, wait, click, hook, node, label, screenshot }) => {
  await click(hook('plan-view-list') + ' button');
  for (const [id, fact, title] of [['B', 'task-discoveries-B', 'Repair migration'], ['C', 'task-origin-C', 'Check installer']]) {
    const details = node(hook('item-toggle-' + id));
    await wait(details);
    if (!await guest(details + '.open')) await click(hook('item-toggle-' + id) + ' > summary');
    await wait(label(fact, title));
  }
  if (frame === 'page' && process.env.DISCOVERY_SCREENSHOT) {
    const row = hook('item-C');
    await guest(node(row) + ".scrollIntoView({block:'center'})");
    await writeFile(process.env.DISCOVERY_SCREENSHOT, await screenshot(row));
  }
});
