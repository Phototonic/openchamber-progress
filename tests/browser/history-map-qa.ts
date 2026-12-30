import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { checkReadingSurfaces } from './reading-surface-fixture.ts';
import { FULL_HISTORY } from './plan-controls.ts';

const review = { id: 'review', kind: 'task', title: 'Review release notes', status: 'pending' };
const publish = { ...review, id: 'publish', title: 'Publish release notes' };
const gone = { ...review, id: 'gone', title: 'Retired check' };
const reused = { ...review, id: 'reused', title: 'Earlier check' };
let latestBoardRevision: number;
await checkReadingSurfaces(fx => {
  const write = (op: string, data: Record<string, unknown>) => fx.reportMap('P-map', { op, ...data });
  write('revise', { items: [review, publish, gone, reused] });
  write('change', { changes: [review, gone, reused].map(t => ({ id: t.id, status: 'blocked' })) });
  write('change', { changes: [{ id: review.id, status: 'working' }] });
  const items = [{ ...review, status: 'working' }, { ...publish, dependencies: [review.id] }];
  write('revise', { items });
  write('revise', { items: [...items, { ...reused, title: 'Replacement check' }] });
}, async ({ frame, run, guest, wait, click, key, hook, node, screenshot, enableTouch, tap, fx }) => {
  if (frame === 'panel') await enableTouch();
  // A settled map is not read again, and it may settle before History opens: reload with its reads failing.
  await guest('w.__before=true');
  await run(`qa.fail=[{frame:'${frame}',path:'/v1/plan-graph'}];qa.show(['${frame}'],${frame === 'panel' ? 360 : 1200});qa.reload('${frame}')`);
  await wait('!w.__before && d.body != null');
  if (frame === 'page') await click('[data-testid="plan-row-P-map"][data-source="source-alpha"]');
  const history = hook('plan-view-history') + ' button';
  await click(history);
  await wait(FULL_HISTORY);
  // The board updates the shared plan before the rail becomes visible again.
  if (frame === 'panel') await wait(node(hook('revision-' + latestBoardRevision)));
  const picker = node(hook('task-history-select'));
  await wait(picker);
  await guest(`(()=>{const s=${picker};s.value='review';s.dispatchEvent(new w.Event('change'));return true})()`);
  const blocked = '[data-testid^="history-map-report-"]';
  await wait(node(blocked));
  const origin = await guest(node(blocked) + '.dataset.testid');
  const checkReturn = async (id: string) => {
    await wait('d.activeElement === ' + node(hook(id)));
    assert.equal(await guest(node(history) + ".getAttribute('aria-pressed')"), 'true');
  };
  const selected = (id: string) => node(hook('map-card-' + id)) + "?.getAttribute('aria-current') === 'true'";
  await guest(node(hook(origin)) + '.focus()');
  await key('Enter');
  await wait(node(hook(origin)) + "?.parentElement.textContent.includes('could not be verified')");
  await run('qa.fail=[]');
  await checkReturn(origin);
  await guest(node(hook(origin)) + '.focus()');
  await key('Enter');
  await wait(selected('review'));
  await wait('d.activeElement === ' + node(hook('map-card-review')));
  await wait(node(hook('history-map-context')) + "?.textContent.includes('current dependencies at revision')");
  assert.equal(await guest("d.querySelectorAll('.ap-map-edge[data-to=review]').length"), 0);
  await click(history);
  await checkReturn(origin);
  const latest = await guest("Math.max(...[...d.querySelectorAll('[data-testid^=inspect-revision-]')].map(e=>Number(e.dataset.testid.split('-').at(-1))))");
  const inspect = async (revision: number) => click(hook('inspect-revision-' + revision) + ' button');
  const blockedRevision = Number(origin.split('-')[3]) - 1; // origin is the newest (resumed) report
  const changed = blockedRevision + 2;
  await inspect(changed);
  const dependency = 'history-map-revision-' + changed + '-publish';
  if (frame === 'page') {
    await run("qa.holds=[{path:'/v1/history',frame:'page',tag:'lifetime'}]");
    await click(hook(dependency));
    await wait("w.parent.qa.held.some(h=>h.tag==='lifetime' && h.ready)");
    await guest(node(hook('inspect-revision-' + changed) + ' button') + '.focus()');
    await run("qa.release('lifetime')");
    await wait('!' + node(hook(dependency)) + "?.parentElement.textContent.includes('Checking task history')");
    assert.equal(await guest(node(history) + ".getAttribute('aria-pressed')"), 'true');
  }
  if (frame === 'panel') await tap(hook(dependency)); else await click(hook(dependency));
  await wait(selected('publish'));
  await wait("d.querySelector('.ap-map-edge[data-from=review][data-to=publish]')?.dataset.path === 'upstream'");
  const note = await guest(node(hook('history-map-context')) + '.textContent');
  assert.ok(note.includes('event at revision ' + changed) && note.includes('dependencies at revision ' + latest));
  if (frame === 'page' && process.env.HISTORY_MAP_SCREENSHOT) {
    const host = hook('map-host');
    await guest(node(host) + ".scrollIntoView({block:'start'})");
    await writeFile(process.env.HISTORY_MAP_SCREENSHOT, await screenshot(host));
  }
  await click(hook('history-map-back'));
  await checkReturn(dependency);
  await inspect(blockedRevision);
  const old = 'history-map-revision-' + (blockedRevision);
  await wait(node(hook(old + '-gone')) + "?.textContent.includes('no longer')");
  assert.equal(await guest(node(hook(old + '-gone')) + '.tagName'), 'SPAN');
  await click(hook(old + '-reused'));
  await wait(node(hook(old + '-reused')) + "?.parentElement.textContent.includes('no longer')");
  assert.equal(await guest(node(history) + ".getAttribute('aria-pressed')"), 'true');
  if (frame === 'page') {
    await run('qa.reviewCheckpoints=new Map()');
    await guest(node(hook('digest-mark-reviewed')) + '.focus()');
    await key('Enter');
    await wait(node(hook('change-digest')) + "?.dataset.review === 'saved' || " + node(hook('change-digest')) + "?.dataset.review === 'already'");
    fx.reportMap('P-map', { op: 'change', changes: [{ id: 'publish', status: 'blocked' }] });
    await wait(node(hook('digest-newer')));
    await click(hook('digest-refresh'));
    const entry = hook('digest-entry-publish');
    await click(entry + ' summary');
    const digest = 'history-map-digest-' + (latest + 1) + '-publish';
    await click(hook(digest));
    await wait(selected('publish'));
    await click(hook('history-map-back'));
    await checkReturn(digest);
    assert.equal(await guest(node(entry) + '.open'), true);
    await click(hook(digest));
    await wait(selected('publish'));
    await wait(node(hook('history-map-context')) + "?.textContent.includes('current dependencies at revision " + (latest + 1) + "')");
    fx.reportMap('P-map', { op: 'change', changes: [{ id: 'publish', status: 'working' }] });
    latestBoardRevision = latest + 2;
    await wait(node(hook('history-map-changed')) + "?.textContent.includes('recorded at revision " + (latest + 1) + "')");
    assert.equal(await guest(node(history) + ".getAttribute('aria-pressed')"), 'true');
  }
});
