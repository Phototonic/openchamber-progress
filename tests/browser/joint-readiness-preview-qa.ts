import { writeFile } from 'node:fs/promises';
import { checkReadingSurfaces } from './reading-surface-fixture.ts';

const items = [
  { id: 'B', kind: 'task', title: 'Code review', status: 'working' },
  { id: 'C', kind: 'task', title: 'Migration test' },
  { id: 'D', kind: 'task', title: 'Deploy', dependencies: ['B', 'C'] },
  { id: 'F', kind: 'task', title: 'Prepare release notes', status: 'blocked', dependencies: ['B'] },
  { id: 'I', kind: 'task', title: 'Check documentation' },
];

await checkReadingSurfaces(fx => {
  fx.reportMap('P-map', { op: 'revise', items });
  fx.reportMap('external-review', { op: 'start', title: 'External check', items: [{ id: 'check', kind: 'task', title: 'Verify', status: 'working' }] });
  fx.reportMap('P-map', { op: 'relate', item: 'F', action: 'set', relation: { kind: 'requires', plan: 'external-review', item: 'check', targetRev: 1 } });
}, async ({ frame, fx, run, guest, wait, click, hook, node, screenshot }) => {
  if (frame === 'panel') {
    fx.reportMap('P-map', { op: 'revise', items: items.map(i => i.id === 'I' ? { ...i, title: 'documentation'.repeat(12) } : i) });
    await run("qa.show(['panel'],360)");
  }
  const toggle = hook('preview-toggle') + ' button';
  const option = node(hook('preview-item-C'));
  await click(hook('plan-view-list') + ' button');
  if (frame === 'panel') await wait(node(hook('item-I')) + "?.textContent.includes('documentationdocumentation')");
  await click(toggle);
  await click(hook('preview-item-B'));
  const result = node('.ap-completion-preview [role=status]');
  await wait(result + "?.textContent.includes('None')");
  await guest(option + '.focus()');
  await click(hook('preview-item-C'));
  await wait(result + "?.textContent.includes('Deploy')");
  await wait('d.activeElement === ' + option);
  if (frame === 'page') await wait(node('.ap-completion-preview') + ".textContent.includes('Already ready · Check documentation')");
  if (frame === 'panel') {
    await wait(node('.ap-preview-options') + ".textContent.includes('documentationdocumentation')");
    await wait("d.querySelector('.ap-preview-options').getBoundingClientRect().right <= w.innerWidth && d.querySelector('.ap-preview-options').scrollWidth <= d.querySelector('.ap-preview-options').clientWidth + 1");
  }
  if (frame === 'page' && process.env.PREVIEW_SCREENSHOT) {
    await guest("d.querySelector('.ap-completion-preview').scrollIntoView({block:'center'})");
    await writeFile(process.env.PREVIEW_SCREENSHOT, await screenshot('.ap-completion-preview'));
  }
  if (frame === 'page') fx.reportMap('external-review', { op: 'change', changes: [{ id: 'check', status: 'done' }] });
  else fx.reportMap('P-map', { op: 'change', changes: [{ id: 'C', status: 'working' }] });
  await wait('!' + option);
  await wait('d.activeElement === ' + node(toggle));
  if (frame === 'panel') {
    await click(toggle);
    await guest(option + '.focus()');
    await run("qa.partialPreviewRelations='panel'");
    fx.reportMap('P-map', { op: 'change', changes: [{ id: 'C', status: 'done' }] });
    await wait(node(hook('preview-unavailable')));
    await wait('!' + node(toggle) + ' && !' + result);
    await wait("d.activeElement.matches('.ap-tasks-h')");
  }
});
