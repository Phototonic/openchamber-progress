import { writeFile } from 'node:fs/promises';
import { javascriptLiteral } from '../../shared/javascript-literal.ts';
import { checkReadingSurfaces } from './reading-surface-fixture.ts';

const items = [
  { id: 'B', kind: 'task', title: 'Code review', status: 'working' },
  { id: 'C', kind: 'task', title: 'Migration test' },
  { id: 'D', kind: 'task', title: 'Deploy', dependencies: ['B', 'C'] },
  { id: 'next', kind: 'task', title: 'Packaging', dependencies: ['D'] },
  { id: 'F', kind: 'task', title: 'Prepare release notes', status: 'blocked', dependencies: ['B'] },
  { id: 'I', kind: 'task', title: 'Check documentation' },
];

await checkReadingSurfaces(fx => {
  fx.reportMap('P-map', { op: 'revise', items });
  fx.reportMap('external-review', { op: 'start', title: 'External check', items: [{ id: 'check', kind: 'task', title: 'Verify', status: 'working' }] });
  fx.reportMap('P-map', { op: 'relate', item: 'F', action: 'set', relation: { kind: 'requires', plan: 'external-review', item: 'check', targetRev: 1 } });
}, async ({ frame, fx, run, guest, wait, click, key, enableTouch, hook, node, screenshot }) => {
  if (frame === 'panel') {
    await enableTouch();
    fx.reportMap('P-map', { op: 'revise', items: items.map(i => i.id === 'I' ? { ...i, title: 'documentation'.repeat(12) } : i) });
    await run("qa.show(['panel'],360)");
  }
  // Preview completions is a row of More; List shows the toggle only while the preview is open, as its close control.
  const toggle = hook('preview-toggle') + ' button';
  const previewFromMore = async () => {
    await click(hook('more-trigger'));
    await click(hook('more-preview-completions'));
    await wait(node(list) + "?.getAttribute('aria-pressed') === 'true'");
  };
  const option = node(hook('preview-item-C'));
  await click(hook('plan-view-list') + ' button');
  if (frame === 'panel') await wait(node(hook('item-I')) + "?.textContent.includes('documentationdocumentation')");
  const card = (id: string) => node(hook('map-card-' + id));
  const edge = (from: string, to: string) => node(`.ap-map-edge[data-from="${from}"][data-to="${to}"]`);
  const map = hook('plan-view-map') + ' button', list = hook('plan-view-list') + ' button';
  await click(map);
  await click(hook('map-card-B'));
  const start = hook('map-preview-start') + ' button';
  if (frame === 'panel') {
    await wait(node(hook('map-region')) + "?.dataset.pointer === 'coarse'");
    await wait(node(start) + '?.getBoundingClientRect().height >= 44');
  }
  await click(start);
  await wait(card('B') + "?.getAttribute('aria-pressed') === 'true'");
  await wait(edge('B','D') + "?.dataset.preview === 'assumed' && " + edge('C','D') + "?.dataset.preview === 'remaining'");
  await wait(card('C') + "?.dataset.preview === 'remaining'");
  if (frame === 'panel') {
    for (const selector of [hook('map-preview-exit') + ' button', hook('map-preview-results') + ' summary']) {
      await wait(node(selector) + '?.getBoundingClientRect().height >= 44');
    }
  }
  await click(hook('map-help-trigger'));
  await wait(node(hook('map-help')) + '?.open');
  await wait(node(hook('map-arrow-key')) + "?.textContent.includes('Dashed arrows show assumed prerequisites')");
  await wait(node('.ap-map-keys') + "?.textContent.includes('Esc exits preview')");
  await click(hook('map-help-trigger'));
  await wait(node(hook('map-preview-results')) + "?.textContent.includes('Deploy · Migration test')");
  await guest(card('C') + '.focus()');
  await key('Enter');
  await wait(card('D') + "?.dataset.preview === 'ready' && !" + card('next') + '?.dataset.preview');
  await wait(node(hook('map-preview-results')) + "?.textContent.includes('Prepare release notes · external-review/check, Reported blocked')");
  await wait(card('B') + "?.dataset.status === 'working' && " + card('C') + "?.dataset.status === 'pending'");
  if (frame === 'page' && process.env.MAP_PREVIEW_SCREENSHOT) {
    await click(hook('map-fit-all'));
    await guest("d.querySelector('.ap-map-stage').scrollIntoView({block:'center'})");
    await writeFile(process.env.MAP_PREVIEW_SCREENSHOT, await screenshot('.ap-map-stage'));
  }
  // Both surfaces use the same assumptions, including when switching in place.
  const mapResult = await guest(node(hook('map-preview-results') + ' [role=status]') + '.textContent');
  await click(list);
  await wait(node('.ap-completion-preview [role=status]') + '?.textContent === ' + javascriptLiteral(mapResult));
  await click(map);
  await wait(card('C') + "?.getAttribute('aria-pressed') === 'true'");
  await click(hook('map-card-C'));
  await wait(card('C') + "?.getAttribute('aria-pressed') === 'false'");
  await guest(card('C') + '.focus()');
  await key('Escape');
  await wait('!' + node(hook('map-preview')) + ' && ' + node(start));
  await wait(node(hook('map-arrow-key')) + "?.textContent.includes('Grey dashes: skipped')");
  // Chosen from the dependency map: More switches to List with the preview open.
  await previewFromMore();
  await wait(node(toggle) + "?.getAttribute('aria-expanded') === 'true'");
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
  await wait('!' + node(toggle) + " && d.activeElement.matches('.ap-tasks-h')");
  // Start again from the current map. A change in another plan can invalidate the
  // result without changing this plan's revision. A local revision must do so too.
  await click(map);
  await click(hook('map-card-B'));
  await click(start);
  await wait(card('B') + "?.getAttribute('aria-pressed') === 'true'");
  const focusBeforeRefresh = frame === 'page' ? hook('map-preview-results') + ' summary' : hook('map-preview-exit') + ' button';
  await guest(node(focusBeforeRefresh) + '.focus()');
  await wait('d.activeElement === ' + node(focusBeforeRefresh));
  const mapRevision = await guest(node(hook('map-region')) + '.dataset.revision');
  if (frame === 'page') fx.reportMap('external-review', { op: 'change', changes: [{ id: 'check', status: 'working' }] });
  else fx.reportMap('P-map', { op: 'change', changes: [{ id: 'B', status: 'pending' }] });
  await wait('!' + node(hook('map-preview')) + ' && ' + node(start));
  await wait("d.activeElement.matches('.ap-map-card') && d.activeElement.tabIndex === 0 || d.activeElement.closest('[data-testid=plan-view-map]')");
  if (frame === 'page') await wait(node(hook('map-region')) + '.dataset.revision === ' + javascriptLiteral(mapRevision));
  await click(list);
  await wait('!' + node(toggle));
  // List's toggle is the close control: it closes the preview and focus stays on a real control.
  await previewFromMore();
  await wait(node(hook('preview-item-C')));
  // Close it the way a keyboard user does: the toggle holds focus, so when it leaves, the frame's
  // fallback moves focus to the Tasks heading (a scripted click would leave focus on More).
  await guest(node(toggle) + '.focus()');
  await wait('d.activeElement === ' + node(toggle));
  await key('Enter');
  await wait('!' + node(toggle) + ' && !' + node(hook('preview-item-C')));
  await wait("d.activeElement.matches('.ap-tasks-h')");
  {
    await previewFromMore();
    await guest(option + '.focus()');
    await run('qa.partialPreviewRelations=' + javascriptLiteral(frame));
    fx.reportMap('P-map', { op: 'change', changes: [{ id: 'C', status: 'done' }] });
    await wait(node(hook('preview-unavailable')));
    await wait('!' + node(toggle) + ' && !' + result);
    await wait("d.activeElement.matches('.ap-tasks-h')");
    // With incomplete coverage More still offers the preview and List answers with the unavailable note.
    await previewFromMore();
    await wait(node(hook('preview-unavailable')) + ' && !' + node(toggle));
    // The fixture is shared with the next surface: put the recorded state back.
    await run('qa.partialPreviewRelations=null');
    if (frame === 'page') fx.reportMap('P-map', { op: 'change', changes: [{ id: 'C', status: 'pending' }] });
  }
});
