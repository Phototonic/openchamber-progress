import { checkReadingSurfaces } from './reading-surface-fixture.ts';

await checkReadingSurfaces(fx => {
  fx.reportMap('external-review', { op: 'start', title: 'External check', items: [{ id: 'check', kind: 'task', title: 'Verify', status: 'working' }] });
  fx.reportMap('P-map', { op: 'relate', item: 'F', action: 'set', relation: { kind: 'requires', plan: 'external-review', item: 'check', targetRev: 1 } });
}, async ({ frame, fx, wait, click, hook, node }) => {
  await click(hook('plan-view-list') + ' button');
  await click(hook('preview-toggle') + ' button');
  await click(hook('preview-item-B')); await click(hook('preview-item-C'));
  await wait("d.querySelector('.ap-tasks [role=status]') && [...d.querySelectorAll('.ap-tasks [role=status]')].some(n=>n.textContent.includes('Join both unfinished branches'))");
  if (frame === 'page') fx.reportMap('external-review', { op: 'change', changes: [{ id:'check', status:'done' }] });
  else fx.reportMap('P-map', { op:'change',changes:[{id:'C',status:'working'}] });
  await wait('!' + node(hook('preview-item-C')));
});
